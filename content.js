// The public key identifies the project. Supabase Auth and database policies gate all staff operations.
window.ACGConfig = Object.freeze({
  base: 'https://ztiysecahdoiovrgwnjc.supabase.co',
  key: 'sb_publishable_edJoUPAGj5unYmPr6ZdLgw_IO_AR5ZF'
});
(() => {
  if (!document.getElementById('main-content')) return;
  const {base, key} = window.ACGConfig;
  const preview = window !== parent && window.frameElement?.id==='frame' && new URLSearchParams(location.search).get('studio') === '1';
  const original = new Map(projects.map(p=>[p.id,{name:p.name,address:projectAddress(p)}]));
  let state = {}, draftURLs = {}, fields = [], positions = [], ready = false, editing = false;
  const value = k => typeof state.texts?.[k] === 'string' ? state.texts[k] : undefined;
  const media = file => typeof file==='string' && /^[0-9a-f-]{36}\.webp$/.test(file)
    ? (draftURLs[file] || base+'/storage/v1/object/public/acg-public/'+file) : '';
  const routes = ['home','about','contact','projects',...projects.map(p=>'project/'+p.id)];
  const current = () => {
    const route=location.hash.slice(1);
    if (routes.includes(route)) return route;
    if (route.startsWith('about/')) return 'about';
    if (route.startsWith('projects/')) return 'projects';
    return 'home';
  };
  const el = selector => document.querySelector(selector);
  function prepare(data, urls={}) {
    state=data||{};
    draftURLs=urls;
    for(const p of projects) p.name=value(p.id+'.name')||original.get(p.id).name;
    ready=true;
  }
  function apply(){
    if (!ready) return;
    const route=current();
    const query = s => [...document.querySelectorAll(s)];
    fields=[]; positions=[];
    function field(node,id,label,group,opts={}){
      if (!node) return;
      // Split headings contain text siblings. Only wrap these while editing.
      if (editing && node.nodeType===3) {
        const wrapper=document.createElement('acg-copy');
        node.replaceWith(wrapper);wrapper.append(node);node=wrapper;
      }
      const k = opts.shared ? id : id+'.'+language;
      const fallback = opts.original ?? node.textContent;
      const paint = opts.paint || (v=>{node.textContent=v; node.style.whiteSpace='pre-line'});
      const override=value(k);
      if (override !== undefined) paint(override);
      if (!preview) return;
      fields.push({type:'text',key:k,label,group,original:fallback,long:opts.long??(node.tagName==='P'||fallback.length>85),shared:!!opts.shared,node,inlineOnly:!!opts.inlineOnly});
      (node.nodeType===3 ? node.parentElement : node).dataset.edit=k;
    }
    function image(node,id,label,group,src,paint){
      if (!node) return;
      const file=media(state.images?.[id]);
      if (file) {
        // A published or draft replacement must win over the default mobile source.
        if(id==='hero0')node.closest('picture')?.querySelectorAll('source').forEach(source=>source.remove());
        if(paint) paint(file);
        else {
          if(node.hasAttribute('data-src')) node.dataset.src=file;
          if(node.hasAttribute('src') || !node.hasAttribute('data-src')) node.src=file;
        }
      }
      if (!preview) return;
      fields.push({type:'image',key:id,label,group,original:src||node.getAttribute('data-src')||node.getAttribute('src'),node});
      node.dataset.media=id;
    }
    function bg(selector,id,label,src,gradient){
      const node=el(selector);
      image(node,id,label,'背景图片','./images/'+src+'.webp',v=>{
        if (gradient) node.style.backgroundImage=gradient+',url("'+v+'")';
        else node.style.setProperty('--project-image','url("'+v+'")');
      });
    }
    function position(selector,name,label){
      const node=el(selector);
      if (node) positions.push({node,name,label});
    }
    function simple(selector,id,label,group,opts){field(el(selector),id,label,group,opts)}
    function split(selector,id,group){
      const h=el(selector);
      if(!h) return;
      [...h.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim()||n.tagName==='SPAN').forEach((n,i)=>
        field(n,id+i,'标题第 '+(i+1)+' 行',group,{paint:v=>{n.textContent=v}}));
    }
    function linkLabel(selector,id,label){
      const link=el(selector);
      const text=link&&[...link.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
      if(text)field(text,id,label,'按钮文字',{paint:v=>{text.textContent=v+' '}});
    }
    if (route==='home'){
      linkLabel('.hero .btn','hero.action','首页项目按钮');
      position('.hero','hero','首页轮播');position('.services','business','主营业务');
      position('.featured','portfolio','住宅项目');
      simple('.hero .eyebrow','hero.top','引导文字','首页轮播');
      split('.hero h1','hero.title','首页轮播');
      simple('.hero p','hero.caption','副标题','首页轮播');
      query('.hero-photos img').forEach((n,i)=>image(n,'hero'+i,'轮播图 '+(i+1),'首页轮播'));
      split('.services .intro h2','intro.title','主营业务');
      simple('.services .intro p','intro.text','业务简介','主营业务');
      simple('.featured h2','feature.title','栏目标题','住宅项目');
    }
    if(route==='about'){
      position('.about-hero','hero','页首');position('.about-overview','overview','公司简介');
      position('.about-awards','awards','奖项与行业标识');position('.about-capabilities','capabilities','核心业务能力');
      simple('.about-hero h1','about.hero','页面标题','公司简介');
      simple('#about-company','about.company','公司名称','公司简介');
      query('.about-columns p').forEach((n,i)=>field(n,'about.p'+i,'简介段落 '+(i+1),'公司简介'));
      simple('#about-awards-title','awards','奖项标题','奖项与业务');
      simple('#about-capabilities','capabilities','业务标题','奖项与业务');
      bg('.about-hero','about-bg','关于我们 · 页首','5-macmurray-road','linear-gradient(90deg,#192833f2,#19283371)');
      query('.about-awards img').forEach((n,i)=>image(n,'mark'+i,n.alt,'奖项与行业标识'));
    }
    if(route==='home'||route==='about'){
      query('.service, .about-capability-grid article').forEach((n,i)=>{
        const group='业务 '+(i+1)+' · 首页和关于我们';
        field(n.querySelector('h3'),'service'+i+'.title','业务名称',group);
        field(n.querySelector('p'),'service'+i+'.body','业务介绍',group);
      });
      position('.founders','founders','创始人');
      simple('#founders-title','founders.title','标题','创始人 · 两页共用');
      simple('.founders-heading p','founders.intro','创始人简介','创始人 · 两页共用');
      for(const id of ['nick','jason']){
        const sel='.founder-'+id, name=id==='nick'?'Nick Zha':'Jason Tang';
        simple(sel+' h3',id+'.name','姓名',name,{shared:true});
        simple(sel+' .founder-name p',id+'.role','职位',name,{long:false});
        query(sel+' .founder-bio p').forEach((n,i)=>field(n,id+'.p'+i,'个人简介 '+(i+1),name));
        image(el(sel+' img'),id+'.portrait',name,'创始人 · 两页共用');
        bg(sel,id+'.bg',name+' · 背景',id==='nick'?'54-taharoto-road':'5-macmurray-road');
      }
    }
    if(route==='projects'){
      position('.title','heading','项目标题');position('main > .section','cards','项目列表');
      simple('.title h1','projects.heading','标题','项目列表');
      simple('.title p','projects.intro','简介','项目列表');
    }
    if(route.startsWith('project/')){
      const id=route.split('/')[1], p=projects.find(p=>p.id===id);
      const def=original.get(id);
      position('.project-detail','intro','项目概览');position('.project-info','details','详情及地图');position('main > section:nth-child(3)','more','相关项目');
      linkLabel('.project-copy .btn',id+'.action','联系按钮');
      simple('#project-details-heading',id+'.detailsHeading','详情标题','项目详情');
      simple('#project-location-heading',id+'.locationHeading','位置标题','项目详情');
      simple('#other-projects-heading',id+'.relatedHeading','相关项目标题','项目详情');
      simple('.project-copy h1',id+'.name','项目名称','项目概览',{original:def.name,shared:true});
      simple('.project-overview-address',id+'.address','完整地址（同步更新地图及列表）','项目概览',{original:def.address,shared:true,long:false});
      simple('.project-copy p:not(.project-overview-address)',id+'.summary','摘要','项目概览');
      query('.project-detail-text p').forEach((n,i)=>field(n,id+'.p'+i,'正文段落 '+(i+1),'项目详情'));
      const coverKey=id+'.cover';
      if(preview) fields.push({key:coverKey,type:'image',label:'项目列表封面',group:'项目封面',original:'./images/'+p.image+'.webp',node:el('.project-detail')});
      const gallery=el('.gallery-main');
      const thumbs=query('[data-photo]');
      (thumbs.length?thumbs:[gallery]).forEach((btn,i)=>{
        if(!btn)return;
        const img=btn.querySelector('img');
        image(img,id+'.photo'+i,i?'图 '+(i+1):'图 1 · 详情首图','项目相册',img.getAttribute('src'),v=>{
          btn.dataset.photo=v; img.src=v;
          if(i===0){gallery.href=v; gallery.querySelector('img').src=v}
        });
      });
      if(preview&&gallery)gallery.dataset.media=id+'.photo0';
    }
    query('.card').forEach(card=>{
      const id=card.hash.split('/')[1],p=projects.find(p=>p.id===id);
      if(!p) return;
      card.querySelector('strong').textContent=p.name;
      card.querySelector('.card-address').textContent=projectDisplayAddress(p);
      const photo=card.querySelector('img'), url=media(state.images?.[id+'.cover']);
      if(photo&&url){ if(photo.hasAttribute('data-src'))photo.dataset.src=url; if(photo.hasAttribute('src'))photo.src=url; }
      if(photo)photo.alt=p.name;
      if(preview){
        card.dataset.open='project/'+id;
        if(editing){
          field(card.querySelector('strong'),id+'.name','项目名称','项目卡片',{original:original.get(id).name,shared:true,inlineOnly:true});
          if(photo)photo.dataset.cover=id;
          card.querySelector('.card-address').dataset.address=id;
        }
      }
    });
    if(route==='contact'){
      position('.contact','contact','联系表单');position('.office-map','map','办公室地图');
      split('.contact-heading','contact.title','联系我们');
      simple('.contact-grid > div > p','contact.intro','简介','联系我们');
      simple('.contact-grid h2','contact.general','联系标题','联系我们');
      linkLabel('.office-map .btn','office.action','获取路线按钮');
      simple('#office-map-title','contact.map','地图标题','联系我们');
      bg('.contact','contact.bg','联系我们 · 背景','54-taharoto-road','linear-gradient(90deg,#202627ed,#202627c7)');
    }
    // Shared navigation labels stay consistent across the header and the footer.
    for(const [key,label] of [['home','首页'],['projects','项目'],['about','关于我们'],['contact','联系我们']]){
      const selector=key==='contact'?'.header-contact':'#navigation > a[href="#'+key+'"],.nav-trigger > a[href="#'+key+'"]';
      const nav=el(selector),footer=el('.footer-links-column a[href="#'+key+'"]');
      const nodes=[nav,footer,el('#submenu-'+key+' .nav-panel-title')].filter(Boolean);
      if(!nav)continue;
      field(nav,'menu.'+key,label,'全站导航',{paint:v=>nodes.forEach(node=>node.textContent=v)});
      if(editing)nodes.forEach(node=>node.dataset.edit='menu.'+key+'.'+language);
    }
    simple('.footer-links-column a[href="#about/capabilities"]','footer.services','服务链接','全站页脚');
    image(el('.brand img'),'brand','ACG 标志','全站共用');
    query('.nav-photo-link img').forEach((n,i)=>image(n,'nav'+i,i?'商业项目导航图':'住宅项目导航图','全站共用'));
    simple('#footer-links','footer.links','导航标题','全站页脚');
    simple('#footer-contact','footer.contact','联系标题','全站页脚');
    simple('#footer-language','footer.language','语言标题','全站页脚');
    simple('#footer-about','footer.title','栏目标题','全站页脚');
    query('#footer section[aria-labelledby="footer-about"] p').forEach((n,i)=>field(n,'footer.p'+i,'正文段落 '+(i+1),'全站页脚'));
    simple('#footer address p','office','办公地址','全站页脚',{shared:true,paint:v=>{
      el('#footer address p').textContent=v;
      if(route==='contact'){
        el('.office-map-header p').textContent=v;
        const dest=encodeURIComponent(v+', New Zealand');
        el('.office-map-header a').href='https://www.google.com/maps/dir/?api=1&destination='+dest;
        el('.office-map iframe').src='https://maps.google.com/maps?q='+dest+'&z=15&hl='+t('en','zh-CN')+'&output=embed';
      }
    }});
    simple('#footer a[href^="tel:"]','phone','联系电话','全站页脚',{shared:true,paint:v=>{
      query('address a[href^="tel:"]').forEach(a=>{a.textContent=v;a.href='tel:'+v.replace(/[^0-9+]/g,'')});
    }});
    if(editing){
      for(const [selector,k] of [['.office-map-header p','office'],['.contact address a[href^="tel:"]','phone'],['.project-address p',route.split('/')[1]+'.address']]){
        const other=el(selector);
        if(other)other.dataset.edit=k;
      }
    }
    const sections=Array.isArray(state.sections)?state.sections:[];
    for(const slot of positions){
      let cursor=slot.node;
      for(const block of sections.filter(x=>x?.route===route&&x.after===slot.name)){
        const title=block.title?.[language]||'', body=block.body?.[language]||'';
        const src=media(block.image);
        if(!title&&!body&&!src&&!editing) continue;
        const section=document.createElement('section');
        section.className='section cms-section'+(block.dark?' cms-dark':'')+(block.flip?' cms-flip':'');
        const wrap=document.createElement('div');wrap.className='wrap cms-inner';
        if(src){
          const img=document.createElement('img');img.src=src;img.alt=title;img.loading='lazy';wrap.append(img);
        }
        if(title||body||editing){
          const box=document.createElement('div');
          if(title||editing){
            const h=document.createElement('h2');h.textContent=title;if(editing)h.dataset.part='title';box.append(h);
          }
          if(body||editing){const p=document.createElement('p');p.textContent=body;if(editing)p.dataset.part='body';box.append(p)}
          wrap.append(box);
        }
        section.append(wrap);cursor.after(section);cursor=section;
        if(preview)section.dataset.block=block.id;
      }
    }
    if(preview) query('main iframe').forEach(n=>n.style.pointerEvents='none');
  }
  function search(entries){
    for(const route of routes){
      const id=route.split('/')[1];
      const entry=entries.find(row=>row[2]==='#'+route);
      const belongs=k=>route==='about'?/^(about|service|nick|jason|founders|awards|capabilities)/.test(k)
        : route==='home'?/^(intro|hero|feature|service|footer)/.test(k)
        : id?k.startsWith(id+'.'):k.startsWith(route+'.');
      const copy=Object.entries(state.texts||{}).filter(([k])=>belongs(k)).map(([,v])=>v);
      if(entry)entry[3]+=' '+copy.join(' ');
      for(const b of state.sections||[]){
        if(b?.route!==route)continue;
        const title=b.title?.en||b.title?.zh;
        if(title) entries.push([b.title?.en||title,b.title?.zh||title,'#'+route,[b.body?.en,b.body?.zh].join(' ')]);
      }
    }
  }
  window.ACGContent={apply,search,address:id=>value(id+'.address')};
  if(preview){
    document.body.classList.add('studio-preview');
    const api=window.ACGContent;
    api.catalog=projects.map(({id,name,cat})=>({id,name,cat}));
    api.version=2;
    api.show=(data,urls,route,lang,reset,editMode=true)=>{
      editing=editMode;
      document.body.classList.toggle('is-editing',editing);
      document.body.classList.toggle('studio-preview',editing);
      const top=reset?0:window.scrollY;
      const allowed=routes.includes(route)||['projects/commercial','projects/residential','projects/all'].includes(route);
      history.replaceState(null,'','#'+(allowed?route:'home'));
      language=lang==='zh'?'zh':'en';
      prepare(data,urls);render();
      if(editing){clearInterval(galleryTimer);disposeScrollReveals()}
      window.scrollTo({top,behavior:'instant'});
      return {fields,positions};
    };
    api.focus=(key,scroll=true)=>{
      const f=fields.find(x=>x.key===key);
      let n=f?.node||[...document.querySelectorAll('[data-block]')].find(n=>n.dataset.block===key);
      if(!n)return;
      if(n.nodeType===3)n=n.parentElement;
      if(n.closest('.hero-photos')){
        n.closest('.hero-photos').querySelectorAll('img').forEach(img=>img.style.setProperty('opacity',img===n?'1':'0','important'));
        if(n.dataset.src){n.src=n.dataset.src;n.removeAttribute('data-src')}
        n=el('.hero');
      }else if(n.closest('[data-photo]')){
        const thumb=n.closest('[data-photo]');
        el('.gallery-main img').src=thumb.dataset.photo;
        el('.gallery-main').dataset.media=key;
        n=el('.gallery-main');
      }
      if(scroll)n.scrollIntoView({block:'center',behavior:'instant'});
      n.animate([{outline:'3px solid #b17240'},{outline:'3px solid transparent'}],{duration:1000});
    };
    document.addEventListener('click',e=>{
      if(api.visual)return;
      e.preventDefault();e.stopImmediatePropagation();
      const n=e.target.closest('[data-edit],[data-media],[data-block],[data-open],.hero,.gallery-thumbs button');
      if(!n)return;
      const k=n.dataset.edit||n.dataset.media||n.dataset.block||n.querySelector('img')?.dataset.media;
      api.pick?.(n.dataset.open,k||'hero0',!!n.dataset.block);
    },true);
    document.addEventListener('submit',e=>e.preventDefault(),true);
    window.frameElement?.dispatchEvent(new Event('acg-ready'));
    return;
  }
  // Render the static site first and leave it fully usable if the content service is offline.
  fetch(base+'/rest/v1/acg_live?select=content&id=eq.true',{headers:{apikey:key},cache:'no-store',signal:AbortSignal.timeout(9000)})
    .then(r=>r.ok?r.json():null).then(rows=>{
      const data=rows?.[0]?.content;
      if(!data||!(data.sections?.length||Object.keys(data.texts||{}).length||Object.keys(data.images||{}).length))return;
      prepare(data);
      const form=el('#enquiry');
      if(form?.dataset.sending==='true')return;
      const saved=form?new FormData(form):null,active=document.activeElement;
      const y=scrollY;
      render();
      if(saved){
        const next=el('#enquiry');
        for(const [name,v] of saved)next.elements[name].value=v;
        if(active?.name)next.elements[active.name]?.focus({preventScroll:true});
      }
      window.scrollTo({top:y,behavior:'instant'});
    }).catch(()=>{});
})();
