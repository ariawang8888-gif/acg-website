'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const engine=process.argv[2], pw=require('playwright');
const origin='https://acg.test';
const cases=[[320,645],[355,812],[390,844],[430,932],[768,1024],[900,900],[901,900],[980,800],[981,800],[1024,768],[1138,768],[1201,900],[1280,800],[1440,900],[2048,1000]];
async function check(browser,[width,height]){
 const context=await browser.newContext({viewport:{width,height},hasTouch:width<=768,isMobile:width<=768&&engine!=='firefox',deviceScaleFactor:width<=430?2:1,reducedMotion:width===768?'reduce':'no-preference'});
 const jsErrors=[],missing=[],hits=new Set();
 const site={content:{}},studio={revision:0,draft:{},previous:null},media=new Map();
 let uploads=0,published=0;
 // WebKit does not expose Blob request bodies through Playwright route.postDataBuffer.
 // Capture only the synthetic image upload bytes before fetch, for the same WebP validation.
 const payloads=new Map();
 if(engine==='webkit'){
  await context.exposeFunction('recordTestUpload',(path,bytes)=>payloads.set(path,Buffer.from(bytes))&&true);
  await context.addInitScript(()=>{
   const transport=window.fetch.bind(window);
   window.fetch=async(input,options)=>{
    if(options?.method==='POST'&&options.body instanceof Blob && new URL(input).pathname.startsWith('/storage/v1/object/')){
     await window.recordTestUpload(new URL(input).pathname,Array.from(new Uint8Array(await options.body.arrayBuffer())));
    }
    return transport(input,options);
   };
  });
 }
 const valid=()=>{assert.equal(published,0);assert.deepEqual(site.content,{})};
 context.on('page',p=>{p.on('pageerror',e=>jsErrors.push(e.message));p.setDefaultTimeout(8500)});
 // Let the browser resolve its own blob: previews. WebKit sends them through wildcard routes.
 await context.route(/^https?:/,async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  const reply=(json,status=200)=>route.fulfill({json,status,headers:{'access-control-allow-origin':'*'}});
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,DELETE,OPTIONS','access-control-allow-headers':'apikey,authorization,content-type,x-upsert,cache-control,pragma'}});
  if(url.origin===origin){
   const item='.'+p+(p.endsWith('/')?'index.html':'');
   if(!fs.existsSync(item)){if(p!=='/favicon.ico')missing.push(p);return route.fulfill({status:404})}
   hits.add(p);
   if(p.includes('first-')||p.endsWith('20261120-1.webp'))await new Promise(resolve=>setTimeout(resolve,750));
   return route.fulfill({path:item});
  }
  if(!url.hostname.endsWith('.supabase.co'))return route.fulfill({contentType:'text/html',body:''});
  if(p.includes('/acg_live'))return reply([site]);
  if(p.includes('/token'))return req.postDataJSON().password==='sample'?reply({access_token:'dummy',refresh_token:'dummy',expires_in:3600}):reply({},400);
  if(p.includes('/object/public/acg-public/'))return published?route.fulfill({body:media.get(p.split('/').pop()),contentType:'image/webp'}):reply({},404);
  if(req.headers().authorization!=='Bearer dummy')return reply({},401);
  if(p.includes('/acg_studio'))return reply([studio]);
  if(p.includes('/acg_save')){
   const d=req.postDataJSON();
   if(d.expected!==studio.revision)return reply({},409);
   studio.draft=d.changes;
   if(d.publish){published++;site.content=d.changes}
   return reply(++studio.revision);
  }
  if(p.includes('/object/')){
   const key=p.split('/').pop();
   if(req.method()==='POST'){
    const body=payloads.get(p)||req.postDataBuffer();
    if(!body||body.subarray(8,12).toString()!=='WEBP'||body.length<1000)return reply({},400);
    if(p.includes('/acg-public/')&&!body.equals(media.get(key)))return reply({},400);
    media.set(key,body);uploads++;return reply({});
   }
   if(req.method()==='GET')return route.fulfill({body:media.get(key),contentType:'image/webp'});
   return reply({});
  }
  return reply({},404);
 });
 const page=await context.newPage();
 let stage='home';
 const fits=async name=>{
  const over=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  assert(over<=2,name+' horizontal overflow '+over);
 };
 const checkCopy=async (root,selector,label)=>{
  const rows=await root.locator(selector).evaluateAll(nodes=>nodes.map(p=>{
   const style=getComputedStyle(p);
   const scroll=p.scrollWidth-p.clientWidth;
   // Editable text can include the trailing space after a wrap in scrollWidth.
   // Measure the ink-bearing characters separately from those spaces.
   let over=scroll;
   if(scroll>2&&p.childNodes.length===1&&p.firstChild.nodeType===3){
     const t=p.firstChild,box=p.getBoundingClientRect(),range=document.createRange();
     over=0;
     for(const match of t.data.matchAll(/\S+/gu)){
       range.setStart(t,match.index);range.setEnd(t,match.index+match[0].length);
       for(const r of range.getClientRects())over=Math.max(over,r.right-box.right,box.left-r.left);
     }
   }
   return [style.textAlign,style.textAlignLast,over,p.matches(':lang(zh)'),style.hyphens];
  }));
  assert(rows.length&&rows.every(([align,last,over,zh,hyphens])=>align===(zh?'justify':'left')&&last==='left'&&over<=2&&(zh||hyphens!=='auto')),label+' paragraph alignment at '+width+' '+JSON.stringify(rows));
 };
 const checkNavSize=async (root,view)=>{
  const metrics=await root.locator('#navigation').evaluate(nav=>{
    const sizes=selector=>[...nav.querySelectorAll(selector)].map(el=>getComputedStyle(el).fontSize);
    const options=[...nav.querySelectorAll('#submenu-language button')];
    return {main:sizes(':scope>a,.nav-trigger>a,.lang'),
      links:sizes('#submenu-about .nav-panel-links>a,.project-menu-index a'),
      languages:sizes('#submenu-language button'),
      fit:options.every(el=>el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1)};
  });
  const label=view+' '+width+' '+JSON.stringify(metrics);
  assert(metrics.main.length>=4&&metrics.links.length>=4&&metrics.languages.length===2&&metrics.fit,'language menu layout '+label);
  assert.equal(new Set([...metrics.main,...metrics.links,...metrics.languages]).size,1,'menu font sizes '+label);
  console.log('PASS menu sizes',label);
 };
 const checkHero=async (root,zh,view)=>{
  const hero=await root.locator('.hero h1').evaluate(h=>{
    const section=h.closest('.hero'),style=getComputedStyle(h),rect=h.getBoundingClientRect();
    const second=h.querySelector('span').getBoundingClientRect();
    const box=selector=>section.querySelector(selector).getBoundingClientRect();
    const caption=box('p'),button=box('.btn'),line=parseFloat(style.lineHeight);
    return {mobile:matchMedia('(max-width:760px)').matches,ratio:line/parseFloat(style.fontSize),
      lines:rect.height/line,secondLine:(second.top-rect.top)/line,overflow:h.scrollWidth-h.clientWidth,
      gaps:[rect.top-box('.eyebrow').bottom,caption.top-rect.bottom,button.top-caption.bottom,section.getBoundingClientRect().bottom-button.bottom]};
  });
  const label=view+' '+width+' '+(zh?'zh':'en')+' '+JSON.stringify(hero);
  assert(Math.abs(hero.ratio-(zh?(hero.mobile?1.24:1.2):1.01))<.01,'hero line height '+label);
  if(zh){
   assert(Math.abs(hero.lines-2)<.06&&Math.abs(hero.secondLine-1)<.06,'hero line breaks '+label);
   assert(hero.overflow<=2&&hero.gaps.every(gap=>gap>=10),'hero clearance '+label);
  }
  console.log('PASS hero',label);
 };
 const checkColumns=async (root,home)=>{
  // Read the settled layout after the section's existing reveal transitions.
  await root.locator(home?'.service-grid':'.about-capability-grid').evaluate(async el=>{
    await Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})));
  });
  const columns=await root.locator(home?'.service-grid .service':'.about-capability-grid article').evaluateAll(nodes=>nodes.map(n=>{
    const h=n.querySelector('h3'),p=n.querySelector('p'),r=n.getBoundingClientRect();
    const heading=h.getBoundingClientRect(),body=p.getBoundingClientRect();
    const icon=n.querySelector('svg')?.getBoundingClientRect(),style=getComputedStyle(h);
    return {top:heading.top-r.top,copy:body.top-r.top,x:body.left,right:body.right,aligned:style.textAlign,
      mid:(heading.top+heading.bottom)/2-r.top,lines:Math.round(heading.height/parseFloat(style.lineHeight)),
      offset:icon&&Math.abs(matchMedia('(min-width:901px)').matches?(icon.left+heading.right-body.left-body.right)/2:icon.left-body.left),
      iconOffset:icon&&Math.abs((icon.top+icon.bottom-heading.top-heading.bottom)/2),
      iconGap:icon&&heading.left-icon.right,size:parseFloat(style.fontSize),
      zh:h.matches(':lang(zh)'),wide:matchMedia('(min-width:901px)').matches,
      headingGap:body.top-heading.bottom,overflow:Math.max(h.scrollWidth-h.clientWidth,n.scrollWidth-n.clientWidth),stack:n.offsetTop};
  }));
  const same=key=>Math.max(...columns.map(c=>c[key]))-Math.min(...columns.map(c=>c[key]))<=1;
  assert(columns.length===3&&columns.every(c=>c.aligned==='left'&&c.overflow<=2&&c.headingGap>=7),'headings '+JSON.stringify(columns));
  if(home){
    assert(same('size')&&columns.every(c=>c.size>=14&&c.offset<=1&&c.iconOffset<=1&&c.iconGap>=6),'inline icon and title alignment '+JSON.stringify(columns));
    assert(columns.every(c=>c.lines>=1&&c.lines<=2)&&(columns[1].zh||columns[1].lines===2),'service lines '+JSON.stringify(columns));
    const intro=await root.locator('.service-grid .intro h2').evaluate(h=>{
      const s=getComputedStyle(h),r=h.getBoundingClientRect(),n=h.closest('.intro'),p=n.querySelector('p').getBoundingClientRect();
      return {lines:Math.round(r.height/parseFloat(s.lineHeight)),width:r.width,overflow:h.scrollWidth-h.clientWidth,
        bottom:n.getBoundingClientRect().bottom,titleLeft:r.left,titleBottom:r.bottom,
        copyTop:p.top,copyLeft:p.left,border:getComputedStyle(n).borderBottomWidth};
    });
    assert(intro.overflow<=1&&intro.lines<=2,'service introduction '+JSON.stringify(intro));
    if(columns[0].wide){
      assert(Math.abs(intro.copyLeft-intro.titleLeft)<=1&&intro.copyTop-intro.titleBottom>=14&&intro.border==='0px','connected introduction '+JSON.stringify(intro));
      const first=await root.locator('.service-grid .service').first().evaluate(n=>n.getBoundingClientRect());
      assert(first.top-intro.bottom>=24,'space below introduction');
      const sizes=columns.map(c=>c.right-c.x);
      assert(Math.max(...sizes)-Math.min(...sizes)<=1&&Math.min(...sizes)>210,'equal readable service widths '+JSON.stringify(sizes));
    }
    console.log('PASS service layout',width,columns[0].zh?'zh':'en',intro,columns.map(c=>[c.size,c.offset,c.iconOffset,c.iconGap]));
    console.log('PASS services',width,columns[1].zh?'zh':'en',columns.map(c=>c.lines),columns.map(c=>c.copy));
  }
  if(home?columns[0].wide:width>760){
    assert(same(home?'mid':'top')&&same('copy')&&same('stack'),'column alignment '+JSON.stringify(columns));
  }else{
    assert(same('x')&&same('right'),'stacked margins '+JSON.stringify(columns));
  }
  console.log('PASS columns',home?'home':'about',width,columns.map(c=>c.copy));
 };
 try{
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  const brand=page.locator('.brand img'),first=page.locator('.hero-photos picture img');
  await brand.evaluate(img=>img.decode());
  assert((await brand.getAttribute('src')).startsWith('data:image/webp'));
  assert(await page.locator('.hero-photos').evaluate(e=>getComputedStyle(e).backgroundImage.includes('data:image/webp')));
  await first.evaluate(img=>img.decode());
  assert(await first.evaluate(img=>getComputedStyle(img).opacity==='1'&&img.naturalWidth>0));
  const inline=await first.evaluate(img=>img.currentSrc.startsWith('data:image/avif;'));
  if (inline) assert.equal(await first.evaluate(img=>img.naturalWidth),1512);
  assert.equal(hits.has('/images/acg-first-portrait.webp'),!inline&&width<=520);
  assert.equal(hits.has('/images/home-carousel-refresh-20261120-1.webp'),!inline&&width>520);
  assert(!hits.has('/images/acg-first-wide.avif')&&!hits.has('/images/acg-first-portrait.avif'));
  assert(!hits.has('/content.js'));
  await fits('home');
  stage='language disclosure';
  const nav=page.locator('#navigation'), languageButton=nav.locator('.lang');
  const panel=nav.locator('#submenu-language');
  const showNav=async()=>{if(width<=980){await page.click('.menu');await page.waitForSelector('.nav.open')}};
  const spacing=async zh=>{
    await checkHero(page,zh,'site');
    await checkCopy(page,'.service-grid p,.founders-heading p,.founder-bio p,#footer section>p','home');
    await checkColumns(page,true);
    const edges=await page.locator('.service-grid .service p').first().evaluate(p=>{
      const measure=node=>{
        const range=document.createRange();
        range.selectNodeContents(node);
        const r=node.getBoundingClientRect(),lines=[];
        for(const rect of range.getClientRects()){
          if(rect.width<=1)continue;
          const prev=lines.at(-1);
          if(prev&&rect.left>prev.left&&Math.abs(rect.y-prev.y)<5)prev.right=Math.max(prev.right,rect.right);
          else lines.push({y:rect.y,left:rect.left,right:rect.right});
        }
        return {gaps:lines.slice(0,-1).map(l=>Math.round((r.right-l.right)*100)/100),lastInset:lines.at(-1).left-r.left};
      };
      const actual=measure(p);
      // English should have natural word spaces and an uneven right edge.
      if(!p.matches(':lang(zh)'))return actual;
      // A native, independent reference catches ragged lines even where a shaping
      // engine lays Han text on a fixed character grid instead of stretching it.
      const control=document.createElement('div'),s=getComputedStyle(p);
      control.textContent=p.textContent;
      control.style.cssText='all:initial;position:fixed;visibility:hidden;left:0;top:0;text-align:justify;text-align-last:left;text-justify:inter-character;overflow-wrap:anywhere;line-break:auto';
      for(const k of ['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','wordSpacing','lineHeight','width'])control.style[k]=s[k];
      document.body.appendChild(control);
      const expected=measure(control);
      control.remove();
      return {...actual,expected:expected.gaps,em:parseFloat(s.fontSize)};
    });
    assert(edges.gaps.length&&Math.abs(edges.lastInset)<=2,'line edges '+JSON.stringify(edges));
    if(zh){
      assert.equal(edges.gaps.length,edges.expected.length,'line count at '+width+' '+JSON.stringify(edges));
      assert(edges.gaps.every((gap,i)=>Math.abs(gap-edges.expected[i])<=1&&gap>=-2&&gap<=2*edges.em+.5),'Han line alignment '+JSON.stringify(edges));
    }else{
      assert(edges.gaps.every(gap=>gap>=-2)&&edges.gaps.some(gap=>gap>2),'English line alignment '+JSON.stringify(edges));
    }
    console.log('PASS bilingual copy',width,zh?'zh':'en',JSON.stringify(edges));
    const [top,bottom]=await page.locator('.services').evaluate(el=>{
      const style=getComputedStyle(el);
      return [parseFloat(style.paddingTop),parseFloat(style.paddingBottom)];
    });
    const range=(low,x,high)=>Math.max(low,Math.min(x,high));
    assert(Math.abs(top-range(28,width*.0375,48))<.2,'service padding top '+top);
    assert(Math.abs(bottom-(zh?(width<=760?26:32):range(24,width*.025,36)))<.2,'service padding bottom '+bottom);
    console.log('PASS spacing',width,zh?'zh':'en',top,bottom);
  };
  await spacing(false);
  stage='English content pages';
  await page.goto(origin+'/#about');
  await page.waitForSelector('.about-columns');
  await checkColumns(page,false);
  await checkCopy(page,'.about-columns p,.about-capability-grid p,.founder-bio p','English about');
  await page.goto(origin+'/#project/r06');
  await page.waitForSelector('.project-overview-address');
  await checkCopy(page,'.project-copy p:not(.project-overview-address),.project-detail-text p','English project');
  await fits('English project');
  await page.goto(origin+'/#home');
  await page.waitForSelector('.service-grid');
  stage='language disclosure';
  await showNav();
  assert.equal(await languageButton.textContent(),'Language');
  assert.equal(await panel.isVisible(),false);
  if(width>980)assert(await languageButton.evaluate(el=>el.getBoundingClientRect().right<=document.querySelector('.header-search').getBoundingClientRect().left),'header overlap');
  await languageButton.click();
  await panel.waitFor({state:'visible'});
  await checkNavSize(page,'en');
  assert.deepEqual(await panel.locator('button').allTextContents(),['English','简体中文']);
  assert.equal(await panel.locator('[aria-pressed=true]').textContent(),'English');
  assert(await panel.evaluate(el=>el.getBoundingClientRect().left>=0&&el.getBoundingClientRect().right<=innerWidth));
  await panel.locator('[data-language=zh]').click();
  await page.waitForSelector('html[lang=zh-Hans]');
  await spacing(true);
  assert.equal(await languageButton.getAttribute('aria-expanded'),'false');
  await showNav();
  assert.equal(await languageButton.textContent(),'语言');
  await languageButton.press('ArrowDown');
  await panel.waitFor({state:'visible'});
  await checkNavSize(page,'zh');
  assert.equal(await panel.locator('[aria-pressed=true]').textContent(),'简体中文');
  await page.keyboard.press('Escape');
  assert.equal(await panel.isVisible(),false);
  await languageButton.click();
  await panel.locator('[data-language=en]').click();
  await page.waitForSelector('html[lang=en-NZ]');
  await showNav();
  await languageButton.click();
  await panel.locator('[data-language=zh]').click();
  await page.waitForSelector('html[lang=zh-Hans]');
  assert.equal(await page.locator('#footer [data-language=zh]').getAttribute('aria-pressed'),'true');
  stage='project lookup';
  await page.click('.header-search');await page.fill('#site-search input','Taharoto');
  await page.click('#site-search a[href="#project/r06"]');
  await page.waitForSelector('.project-overview-address');await fits('project');
  await checkCopy(page,'.project-copy p:not(.project-overview-address),.project-detail-text p','project');
  await page.click('button[data-step="1"]');
  await page.waitForSelector('[data-photo]:nth-of-type(2)[aria-pressed=true]');
  for(const name of ['projects/residential','projects/commercial','about','contact']){
   stage=name;
   await page.goto(origin+'/#'+name);
   await page.waitForSelector(name.startsWith('projects')?'.grid .card':name==='about'?'.founder-profile':'#enquiry');
   await fits(name);
   if(name==='about'){
    await checkCopy(page,'.about-columns p,.about-capability-grid p,.founder-bio p',name);
    await checkColumns(page,false);
   }
   if(name==='contact')await checkCopy(page,'.contact-grid>div>p',name);
  }
  console.log('PASS public',engine,width,'brand, first picture, language, menu, search, projects, gallery, about, contact');
  stage='studio login';
  await page.goto(origin+'/admin/');await page.waitForSelector('#login');await fits('login');
  const building=page.locator('.building picture img');
  await building.evaluate(img=>img.decode());
  assert.equal(await building.evaluate(img=>img.currentSrc.startsWith('data:image/avif;')),inline);
  assert(!hits.has('/admin/studio.css')&&!hits.has('/admin/studio.js'));
  await page.fill('#email','studio@example.test');await page.fill('#password','sample');await page.click('#enter');
  await page.waitForSelector('#overview');await fits('overview');
  assert.equal(await page.locator('#projectList article').count(),36);
  await page.click('[data-page="home"] [data-mode="edit"]');
  const frame=page.frameLocator('#frame'),key='[data-edit="hero.title0.zh"]';
  stage='studio language';
  await frame.locator(key).waitFor({state:'attached'});
  // For a CSS-zoomed iframe calculate the screen point from its rendered size.
  // Validate what a user actually hits, then use the real mouse and check the language.
  const frameClick=async selector=>{
    const target=frame.locator(selector);
    await target.waitFor({state:'visible'});
    if(width<=860||width>=1360)return target.click();
    const host=await page.locator('#frame').boundingBox();
    const point=await target.evaluate(el=>{
      const r=el.getBoundingClientRect(), x=r.left+r.width/2,y=r.top+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('Covered frame control '+el.textContent);
      return {x:x/innerWidth,y:y/innerHeight};
    });
    await page.mouse.click(host.x+host.width*point.x,host.y+host.height*point.y);
  };
  for(const lang of ['en','zh']){
    assert.equal(await frame.locator('.lang').textContent(),lang==='en'?'语言':'Language');
    if(await frame.locator('.menu').isVisible())await frameClick('.menu');
    await frameClick('.lang');
    await frame.locator('#submenu-language').waitFor({state:'visible'});
    await checkNavSize(frame,'studio '+(lang==='en'?'zh':'en'));
    await frameClick('#submenu-language [data-language='+lang+']');
    await frame.locator('[data-edit="hero.title0.'+lang+'"]').waitFor({state:'attached'});
    await checkHero(frame,lang==='zh','studio');
    await checkColumns(frame,true);
    await checkCopy(frame,'.service-grid .service p,.founder-bio p,#footer section>p','visual editor '+lang);
  }
  stage='inline edit';await frame.locator(key).fill('草稿编辑');await page.click('#formMode');
  const inp=page.locator('#fields [data-key="hero.title0.zh"] input');
  assert.equal(await inp.inputValue(),'草稿编辑');await fits('form');await inp.fill('测试文案');
  await page.click('#visualMode');assert.equal(await frame.locator(key).textContent(),'测试文案');await fits('visual');
  stage='image';
  await page.click('#image');await page.locator('[data-key=hero0] input').setInputFiles('images/director-nick.jpg');
  await page.waitForSelector('[data-key=hero0] img[src^="blob:"]');
  assert.equal(await frame.locator('.hero-photos picture source').count(),0);
  await page.locator('[data-key=hero0] img').evaluate(img=>img.decode());
  assert.equal(await frame.locator('.hero-photos img').first().evaluate(async img=>{await img.decode();return img.naturalWidth}),640);
  stage='blocks';await page.click('#sections');await page.click('#add');
  await page.fill('#fields input:not([type=file])','测试板块');
  await page.click('#toggle');await frame.locator('.cms-section h2').waitFor();
  assert.equal(await frame.locator('[contenteditable]').count(),0);valid();
  stage='save';await page.click('#save');await page.waitForSelector('#publish:enabled');valid();
  await page.click('#publish');await page.click('#actions button:first-child');valid();
  assert.equal(uploads,1);assert.equal(studio.revision,1);
  await page.click('#publish');await page.click('#actions .primary');await page.waitForSelector('#sync[data-phase=live]');
  assert.equal(published,1);assert.equal(uploads,2);
  await page.goto(origin);await page.waitForSelector('.cms-section');
  assert((await page.locator('.hero h1').innerText()).includes('测试文案'));
  assert.equal(await page.locator('.hero-photos picture source').count(),0);
  assert.deepEqual(missing,[]);assert.deepEqual(jsErrors,[]);
  console.log('PASS studio',engine,width,'form, visual, uploads, section, preview, private drafts, explicit publication (mocks)');
 }catch(e){
  console.error('FAIL',engine,width,await page.locator('#notice').textContent({timeout:300}).catch(()=>null),stage,e.message.slice(0,1200),jsErrors.slice(0,2),missing.slice(0,2));
  process.exitCode=1;
 }finally{await context.close()}
}
(async()=>{
 const browser=await (['chrome','msedge'].includes(engine)?pw.chromium.launch({channel:engine}):pw[engine].launch());
 try{for(const size of cases)await check(browser,size)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
