'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const {base,key}=window.ACGConfig;
  const objects='/storage/v1/object/',auth='/auth/v1/',rest='/rest/v1/';
  const filePattern=/^[0-9a-f-]{36}\.webp$/;
  const frame=$('frame'),pane=$('fields');
  let session,refreshing,model,api,rev,live,previous,doc,dirty=false,busy=false;
  let route='home',lang='zh',tab='',timer,typing,serial=0,syncLabel='';
  const urls=Object.create(null);
  function el(tag,parent,txt,cls){
    const e=document.createElement(tag);
    if(txt!=null)e.textContent=txt;
    if(cls)e.className=cls;
    if(parent)parent.append(e);
    return e;
  }
  function button(parent,label,fn,cls){
    const b=el('button',parent,label,cls);
    b.type='button';b.onclick=fn;return b;
  }
  function option(parent,id,label){const o=el('option',parent,label);o.value=id;return o}
  function notice(msg){
    clearTimeout(timer);$('notice').textContent=msg;$('notice').hidden=false;
    timer=setTimeout(()=>$('notice').hidden=true,4800);
  }
  function choose(title,msg,options,changes=[]){
    const dialog=$('dialog'),actions=$('actions');
    const list=$('changes');list.replaceChildren();list.hidden=!changes.length;
    for(const {label,description,photo} of changes){
      const item=el('div',list);
      el('strong',item,label);el('span',item,description);
      if(filePattern.test(photo)){
        const img=el('img',item);
        img.src=urls[photo]||publicURL(photo);img.alt=label;
      }
    }
    list.scrollTop=0;
    $('heading').textContent=title;$('message').textContent=msg;actions.replaceChildren();
    actions.classList.toggle('stacked',options.length>1);dialog.returnValue='';
    button(actions,options.length?'取消':'关闭',()=>dialog.close(''));
    options.forEach(([label,id])=>button(actions,label,()=>dialog.close(id),options.length===1?'primary':''));
    dialog.showModal();
    return new Promise(resolve=>dialog.onclose=()=>resolve(dialog.returnValue));
  }
  function status(label){
    syncLabel=label;$('sync').dataset.dirty=String(dirty);$('sync').textContent=label;
  }
  function lock(flag){
    busy=flag;
    for(const id of ['more','enter','toggle'])$(id).disabled=flag;
    setButtons();
    for(const id of ['overview','editorTools','editorDesk'])$(id).inert=flag;
  }
  function updateSession(s){
    if(!s?.access_token||!s?.refresh_token)throw Error('账号或密码不正确，请重新输入。');
    session={access:s.access_token,refresh:s.refresh_token,until:Date.now()+s.expires_in*1000};
  }
  async function request(path,{method='GET',data,login=false,blob=false}={}){
    const headers={apikey:key};
    if(!login){
      if(!session)throw Error('请重新登录。');
      if(Date.now()+60000>=session.until){
        refreshing??=request(auth+'token?grant_type=refresh_token',{method:'POST',login:true,data:{refresh_token:session.refresh}})
          .then(updateSession).catch(()=>{throw Error('登录已过期。请重新登录后再继续。')}).finally(()=>refreshing=null);
        await refreshing;
      }
      headers.Authorization='Bearer '+session.access;
    }
    const options={method,headers,cache:'no-store',signal:AbortSignal.timeout(45000)};
    if(data instanceof Blob){
      headers['Content-Type']='image/webp';
      headers['x-upsert']='false';options.body=data;
    }else if(data!==undefined){
      headers['Content-Type']='application/json';options.body=JSON.stringify(data);
    }
    let r;
    try{r=await fetch(base+path,options)}catch{throw Error('网络连接失败，请检查网络后重试。')}
    if(!r.ok){
      if(r.status===429)throw Error('尝试次数过多，请稍后再试。');
      if(login)throw Error('邮箱或密码不正确，请重新输入。');
      if(r.status===401||r.status===403)throw Error('登录已失效或没有权限，请重新登录。');
      if(path.includes('acg_save')&&r.status===409)throw Error('其他同事已保存了新版本。请先复制你的修改，再从右上角菜单重新载入草稿。');
      const info=await r.json().catch(()=>({}));
      if(path.startsWith(objects)&&(['Duplicate','KeyAlreadyExists'].includes(info.error||info.code)||Number(info.statusCode)===409))throw Error('文件已存在');
      throw Error(path.startsWith(objects)?'图片传输未完成，请重试。':'未能完成操作，请稍后重试。');
    }
    if(blob)return r.blob();
    const body=await r.text();return body?JSON.parse(body):null;
  }
  function normal(data){
    return structuredClone({texts:data?.texts||{},images:data?.images||{},sections:data?.sections||[],pending:data?.pending||[]});
  }
  function publicURL(file){return base+objects+'public/acg-public/'+file}
  function files(data){
    return new Set([...Object.values(data.images),...data.sections.map(b=>b.image)].filter(n=>filePattern.test(n)));
  }
  function clearURLs(){
    for(const name of Object.keys(urls)){URL.revokeObjectURL(urls[name]);delete urls[name]}
  }
  function readDraft(name){return request(objects+'authenticated/acg-drafts/'+name,{blob:true})}
  async function load(){
    const [a,b]=await Promise.all([request(rest+'acg_studio?select=revision,draft,previous,saved_at&id=eq.true'),request(rest+'acg_live?select=content,published_at&id=eq.true')]);
    if(!a?.length||!b?.length)throw Error('此账号没有 ACG 工作台权限。');
    const draft=normal(a[0].draft),wanted=files(draft),fresh={};
    for(const name of draft.pending){
      if(!wanted.has(name))continue;
      fresh[name]=await readDraft(name);
    }
    clearURLs();
    for(const name of Object.keys(fresh))urls[name]=URL.createObjectURL(fresh[name]);
    doc=draft;live=normal(b[0].content);previous=a[0].previous;rev=a[0].revision;
    savedAt=a[0].saved_at;publishedAt=b[0].published_at;baseline();
  }
  // Keep a private working copy. Only the exact saved revision can be published.
  const tabs={pages:'页面管理',text:'文字编辑',image:'图片管理',sections:'板块管理',history:'版本管理'};
  const basePages=[['home','首页'],['about','关于我们'],['contact','联系我们'],['projects','项目列表']];
  const categories=[['residential','住宅项目'],['commercial','商业项目']];
  let category='',canvas,reading=false,saved,savedAt,publishedAt,last,groupId='',search='';
  let classic=false,formTab='text',filter='',hasOpened=false;
  const undoStack=[],redoStack=[];
  const compact=()=>window.matchMedia('(max-width:860px)').matches;
  function snapshot(data){
    const result=normal(data);
    const wanted=files(result);
    result.pending=[...new Set(result.pending.filter(f=>wanted.has(f)))];
    return result;
  }
  function comparable(data){
    const x=snapshot(data);
    // Sorting avoids spurious differences after a round trip through jsonb.
    return JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
      ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  }
  function same(a,b){return comparable(a)===comparable(b)}
  function dateLabel(stamp){
    return stamp?new Date(stamp).toLocaleString('zh-CN',{timeZone:'Pacific/Auckland',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'初始版本';
  }
  function setButtons(){
    $('save').disabled=busy||!dirty;
    $('publish').disabled=busy||dirty||!saved||same(saved,live);
    $('publish').title=dirty?'请先保存草稿':$('publish').disabled?'没有待发布的修改':'发布已保存的共享草稿';
    $('undo').disabled=busy||!undoStack.length;
    $('redo').disabled=busy||!redoStack.length;
  }
  function sync(){
    dirty=!same(doc,saved);
    const phase=dirty?'dirty':same(saved,live)?'live':'saved';
    $('sync').dataset.phase=phase;
    status(phase==='dirty'?'修改未保存':phase==='saved'?'草稿已保存 · 未发布':'与官网同步');
    setButtons();
  }
  function remember(group=''){
    const next=snapshot(doc);
    if(same(last,next))return;
    if(!group||group!==groupId){
      undoStack.push(last);if(undoStack.length>50)undoStack.shift();
    }
    redoStack.length=0;last=next;groupId=group;sync();
  }
  function baseline(){
    saved=snapshot(doc);last=snapshot(doc);groupId='';
    undoStack.length=0;redoStack.length=0;sync();
  }
  function undo(redo=false){
    if(busy||reading)return;
    canvas.finish();
    const source=redo?redoStack:undoStack,target=redo?undoStack:redoStack;
    if(!source.length)return;
    target.push(snapshot(doc));doc=source.pop();last=snapshot(doc);groupId='';
    sync();redraw();panel(false);
  }
  function instructions(field){
    const message=reading?'草稿预览 · 当前修改仅在工作台可见':field?
      field.label+(field.shared?' · 双语共用':'')+' · 按 Esc 取消':classic?
      '在左侧表单里修改内容，也可以点击预览中的文字或图片定位到对应栏目。':'点击页面文字直接编辑，点击图片替换。';
    $('instruction').textContent=message;
    $('context').classList.toggle('active',!!field);
    $('done').hidden=!field;
  }
  function redraw(reset=false){
    clearTimeout(typing);
    canvas.finish();
    const view=category?route+'/'+category:route;
    model=api.show(doc,urls,view,lang,reset,!reading);
    canvas.attach(model,!reading,classic);
    $('online').href='../#'+view;instructions();
  }
  function changed(focus,refresh=false){
    remember(refresh?'':'sidebar:'+focus);
    clearTimeout(typing);
    const draw=()=>{redraw();if(focus)canvas.focusItem(focus);if(refresh)panel(false)};
    if(refresh)draw();else typing=setTimeout(draw,280);
  }
  function labelFor(p){return doc.texts[p.id+'.name']||p.name}
  function fillRoutes(){
    const list=$('route');list.replaceChildren();
    for(const [id,title] of basePages)option(list,id,title);
    for(const [cat,title] of categories){
      const group=el('optgroup',list);group.label=title;
      api.catalog.filter(p=>p.cat===cat).forEach(p=>option(group,'project/'+p.id,labelFor(p)));
    }
    list.value=route;
  }
  function open(name,key){
    const [root,part]=name.split('/');
    if(!basePages.some(([id])=>id===root)&&!(root==='project'&&api.catalog.some(p=>p.id===part)))return;
    canvas.finish();groupId='';route=root==='project'?name:root;
    category=root==='projects'&&['residential','commercial'].includes(part)?part:'';
    hasOpened=true;layout(false);fillRoutes();redraw(true);select('');
    if(root==='about'&&part){
      const selector=part==='founders'?'.founders':'#about-capabilities';
      frame.contentWindow.document.querySelector(selector)?.scrollIntoView({block:'start'});
    }
    if(key&&!reading&&!classic)canvas.focusText(key);
  }
  function select(name){
    if(classic&&!reading){
      if(['text','image','sections'].includes(name))formTab=name;
      if(!name)name=formTab;
    }
    tab=name;
    $('closePanel').hidden=classic&&!reading&&name===formTab;
    for(const id of Object.keys(tabs))$(id).setAttribute('aria-pressed',String(id===tab));
    $('panel').hidden=!name;
    if(name){$('panelTitle').textContent=tabs[name];panel(true)}
    else pane.replaceChildren();
    fitPreview();
  }
  function showPanel(name,k){
    if(busy)return;
    select(name);
    const items=[...pane.querySelectorAll('[data-key]')].filter(e=>e.dataset.key===k);
    if(items.length){
      items[0].classList.add('selected');
      items[0].scrollIntoView({block:'nearest',behavior:'instant'});
      if(name==='image')canvas.focusItem(k);
      if(classic)items[0].querySelector('textarea,input:not([type=file]),button.upload')?.focus({preventScroll:true});
    }
  }
  function toggleReading(){switchMode(!reading,classic)}
  function fitPreview(){
    const width=frame.parentElement.clientWidth;
    if(!width)return;
    const zoom=frame.classList.contains('mobile')||compact()?1:Math.min(1,width/1180);
    frame.style.setProperty('zoom',zoom);
  }
  if('ResizeObserver' in window)new ResizeObserver(fitPreview).observe(frame.parentElement);
  function language(next){
    canvas.finish();groupId='';lang=next|| (lang==='zh'?'en':'zh');
    for(const l of ['zh','en'])$(l).setAttribute('aria-pressed',String(l===lang));
    redraw();panel(true);
  }
  function readField(f){
    if(f.block)return doc.sections.find(b=>b.id===f.block)[f.part][lang]||'';
    return doc.texts[f.key]??f.original;
  }
  function writeField(f,v){
    if(f.block)doc.sections.find(b=>b.id===f.block)[f.part][lang]=v;
    else if(v===f.original)delete doc.texts[f.key];
    else doc.texts[f.key]=v;
  }
  function inline(f,v){
    writeField(f,v);
    remember('inline:'+f.key);
    const item=[...pane.querySelectorAll('[data-key]')].find(n=>n.dataset.key===(f.block||f.key)&&(!f.block||n.dataset.part===f.part));
    if(item){
      const control=item.querySelector('input:not([type=file]),textarea');
      if(control)control.value=v;
      const reset=item.querySelector('button.link');if(reset)reset.disabled=!(f.key in doc.texts);
    }
  }
  function connect(){
    api=frame.contentWindow.ACGContent;
    if(!api?.show||api.version!==2)throw Error('预览版本未更新，请刷新工作台后重试。');
    canvas=window.createVisualEditor(frame,{
      read:readField,input:inline,
      begin(f){
        clearTimeout(typing);groupId='';instructions(f);
        if(compact()&&tab)select('');
      },
      end(f){
        groupId='';instructions();if(f.key.endsWith('.name'))fillRoutes();
        if(tab==='history'||tab==='pages')panel(false);
      },
      panel:showPanel,open,language,undo,save:()=>save(false),
      cover(id){open('project/'+id);showPanel('image',id+'.cover')},
      after:id=>doc.sections.find(b=>b.id===id)?.after,
      add:after=>addSection(after,true)
    });
    $('route').onchange=()=>open($('route').value);
    readLocation();
  }
  // Both editors and the overview use the same working document and saved revision.
  function layout(overview){
    if(!overview)thumbnails?.disconnect();
    $('overview').hidden=!overview;
    $('editorDesk').hidden=$('editorTools').hidden=overview;
    $('studio').classList.toggle('is-reading',reading);
    $('studio').classList.toggle('is-classic',classic&&!reading);
    $('visualMode').setAttribute('aria-pressed',String(!classic&&!reading));
    $('formMode').setAttribute('aria-pressed',String(classic&&!reading));
    $('toggle').setAttribute('aria-pressed',String(reading));
    $('toggleLabel').textContent=reading?'返回编辑':'预览草稿';
    const mode=reading?'preview':classic?'form':'edit';
    const view=route+(category?'/'+category:'');
    const fragment=overview?'#dashboard':'#'+mode+'/'+view;
    if(location.hash!==fragment)history.replaceState(null,'',fragment);
  }
  function switchMode(preview,useForm){
    if(busy)return;
    canvas.finish();groupId='';
    reading=preview;classic=useForm;
    layout(false);fillRoutes();redraw();select('');
  }
  function launch(page,mode){
    reading=mode==='preview';classic=mode==='form';
    formTab='text';open(page);
  }
  function dashboard(){
    canvas.finish();clearTimeout(typing);groupId='';
    layout(true);renderOverview();
  }
  function readLocation(){
    const [,mode,page]=location.hash.match(/^#(edit|form|preview)\/(.+)$/)||[];
    if(basePages.some(([id])=>page===id)||api.catalog.some(p=>page==='project/'+p.id)||
        categories.some(([cat])=>page==='projects/'+cat))launch(page,mode);
    else dashboard();
  }
  window.addEventListener('hashchange',()=>{
    if(!session||!canvas||$('studio').hidden)return;
    if(busy||$('dialog').open){layout(!$('overview').hidden);return}
    readLocation();
  });
  $('backToPages').onclick=dashboard;
  $('visualMode').onclick=()=>switchMode(false,false);
  $('formMode').onclick=()=>switchMode(false,true);
  $('resume').onclick=()=>{reading=false;open(route+(category?'/'+category:''))};

  function titleFor(page){
    const project=api.catalog.find(p=>page==='project/'+p.id);
    return project?labelFor(project):basePages.find(([id])=>page===id)?.[1]||'全站';
  }
  // Compare against the public snapshot, including earlier changes by other editors.
  function changeList(next){
    const rows=[];
    for(const bucket of ['texts','images']){
      const from=live[bucket],to=next[bucket];
      for(const key of new Set([...Object.keys(from),...Object.keys(to)])){
        if(from[key]===to[key])continue;
        const prefix=key.split('.')[0],project=api.catalog.find(p=>p.id===prefix);
        const page=project?'project/'+project.id:/^(hero|intro|feature)/.test(prefix)?'home':
          /^(about|awards|capabilities|mark)/.test(prefix)?'about':prefix==='projects'?'projects':
          /^(contact|office\.)/.test(key)?'contact':/^(nick|jason|founders|service)/.test(prefix)?'shared':'global';
        const area=page==='shared'?'首页和关于我们':page==='global'?'全站共用':titleFor(page);
        const image=bucket==='images',lang=key.endsWith('.zh')?'中文':key.endsWith('.en')?'英文':'双语';
        let detail=image?'图片':'文字';
        const photoNumber=key.match(/\.photo(\d+)$/),slide=key.match(/^hero(\d+)$/);
        if(slide)detail='轮播图 '+(+slide[1]+1);
        else if(photoNumber)detail='相册图 '+(+photoNumber[1]+1);
        else if(key.endsWith('.cover'))detail='项目封面';
        else if(key.endsWith('.portrait'))detail=prefix==='nick'?'Nick 头像':'Jason 头像';
        else if(key.endsWith('.bg')||key==='about-bg')detail='背景图';
        else if(key==='brand')detail='网站标志';
        else if(key.endsWith('.address'))detail='项目地址';
        else if(key.endsWith('.name'))detail='名称';
        const label=area+' · '+lang+' · '+detail;
        let description;
        if(image)description=to[key]?'替换图片':'恢复原图';
        else description=(from[key]??'原始文案')+' → '+(to[key]??'恢复原文');
        rows.push({page,label,description,photo:image?to[key]:null});
      }
    }
    const before=new Map(live.sections.map(b=>[b.id,b])),after=new Map(next.sections.map(b=>[b.id,b]));
    const predecessors=blocks=>{
      const seen=new Map(),prev=new Map();
      for(const b of blocks){
        if(!before.has(b.id)||!after.has(b.id))continue;
        const slot=b.route+'/'+b.after;
        prev.set(b.id,seen.get(slot));seen.set(slot,b.id);
      }
      return prev;
    };
    const a=predecessors(live.sections),b=predecessors(next.sections);
    for(const id of new Set([...before.keys(),...after.keys()])){
      const old=before.get(id),current=after.get(id),block=current||old;
      if(old&&current&&a.get(id)===b.get(id)&&same({sections:[old]},{sections:[current]}))continue;
      const action=!old?'新增板块':!current?'删除板块':'修改板块';
      rows.push({page:block.route,label:titleFor(block.route)+' · '+action,photo:block.image,
        description:[block.title.zh,block.body.zh,block.title.en,block.body.en].filter(Boolean).join('\n')||'图片板块'});
    }
    return rows;
  }
  $('review').onclick=()=>choose('与当前官网对比',dirty?'包含尚未保存的修改。保存草稿后才能发布。':'以下改动已保存为共享草稿，尚未发布。',[],changeList(doc));

  const pageArt={
    home:['hero0','acg-first-small'],
    about:['about-bg','5-macmurray-road'],
    contact:['contact.bg','54-taharoto-road'],
    projects:['r02.cover','244-246-victoria-avenue']
  };
  const thumbnails='IntersectionObserver' in window?new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting||!target.isConnected)continue;
      target.src=target.dataset.thumb;thumbnails.unobserve(target);
    }
  },{root:$('overview'),rootMargin:'200px'}):null;
  function thumbnail(parent,key,original){
    const name=doc.images[key],img=el('img',parent);
    img.alt='';img.loading='lazy';img.decoding='async';
    const src=filePattern.test(name)?urls[name]||publicURL(name):'../images/'+original+'.webp';
    if(thumbnails&&parent.classList.contains('project-row')){
      img.dataset.thumb=src;thumbnails.observe(img);
    }else img.src=src;
  }
  function actionsFor(parent,page){
    const bar=el('div',parent,null,'edit-actions');
    for(const [mode,label] of [['edit','可视化编辑'],['form','表单编辑'],['preview','预览']]){
      const btn=button(bar,label,()=>launch(page,mode));
      btn.title=label+' · '+titleFor(page);btn.setAttribute('aria-label',btn.title);
      btn.dataset.mode=mode;
    }
  }
  function renderOverview(){
    const changes=changeList(doc),affected=new Set(changes.map(x=>x.page));
    if(affected.has('shared')){affected.add('home');affected.add('about')}
    $('versionInfo').textContent='共享草稿第 '+rev+' 版 · '+dateLabel(savedAt)+'　'+(dirty?'有未保存的修改':changes.length?'草稿已保存，尚未发布':'与官网同步');
    $('review').disabled=!changes.length;
    $('review').textContent=changes.length?'核对改动 ('+changes.length+')':'核对改动';
    $('resume').hidden=!hasOpened;
    const pages=$('pageList');pages.replaceChildren();
    for(const [page,title] of basePages){
      const item=el('article',pages,null,'page-tile');item.dataset.page=page;
      thumbnail(item,...pageArt[page]);
      const name=el('h3',item,title);
      if(affected.has(page))el('small',name,'有改动');
      actionsFor(item,page);
    }
    const source=new Map(frame.contentWindow.PROJECTS.map(p=>[p.id,p]));
    const list=$('projectList'),search=$('searchProjects');
    const render=()=>{
      const q=search.value.trim().toLowerCase();thumbnails?.disconnect();list.replaceChildren();
      for(const p of api.catalog){
        if(filter&&filter!==p.cat)continue;
        const page='project/'+p.id,info=source.get(p.id),name=labelFor(p);
        const address=doc.texts[p.id+'.address']||info.en?.split('\n')[0]||'';
        if(q&&!(name+' '+address+' '+p.id).toLowerCase().includes(q))continue;
        const item=el('article',list,null,'project-row');item.dataset.page=page;
        thumbnail(item,p.id+'.cover',info.image);
        const meta=el('div',item,null,'project-meta');
        el('span',meta,categories.find(([cat])=>cat===p.cat)?.[1]);
        if(affected.has(page))el('small',meta,'有改动');
        el('h4',meta,name);
        actionsFor(item,page);
      }
      const count=list.childElementCount;
      $('resultCount').textContent=String(count);
      if(!count)el('p',list,'没有找到匹配的项目，请更换关键词或分类。','empty-list');
    };
    const buttons=[...$('filters').querySelectorAll('button')];
    for(const btn of buttons)btn.onclick=()=>{
      filter=btn.dataset.filter;
      for(const b of buttons)b.setAttribute('aria-pressed',String(b===btn));
      render();
    };
    search.oninput=render;render();
  }
  function pagesPanel(){
    const finder=el('input',pane);finder.type='search';finder.placeholder='搜索页面或项目名称';
    finder.setAttribute('aria-label','搜索页面或项目名称');finder.value=search;
    const list=el('div',pane);
    const display=()=>{
      search=finder.value;list.replaceChildren();
      const q=search.toLowerCase().trim();
      const parts=[['网站页面',basePages],...categories.map(([cat,title])=>[title,api.catalog.filter(p=>p.cat===cat).map(p=>['project/'+p.id,labelFor(p)])])];
      for(const [title,rows] of parts){
        const matches=rows.filter(([id,title])=>(title+' '+id).toLowerCase().includes(q));
        if(!matches.length)continue;
        el('h3',list,title+' · '+matches.length,'panel-label');
        for(const [id,label] of matches)button(list,label,()=>open(id),'page-link'+(route===id?' active':''));
      }
      if(!list.childElementCount)el('p',list,'没有匹配的页面。','panel-label');
    };
    finder.oninput=display;display();
  }
  function versionPanel(){
    group('共享草稿');
    el('p',pane,'版本 '+rev+' · '+dateLabel(savedAt),'hint');
    el('p',pane,'所有页面和语言共用一份草稿。保存后同事可以继续编辑，访客只能看到已发布的内容。','hint');
    button(pane,'重新载入共享草稿',()=>restore('reload'),'version-btn');
    group('已发布内容');
    el('p',pane,'最近发布 · '+dateLabel(publishedAt),'hint');
    button(pane,'载入当前官网内容',()=>restore('live'),'version-btn');
    if(previous)button(pane,'载入上一次发布的版本',()=>restore('previous'),'version-btn');
    el('p',pane,'载入只会改变编辑区。需要保存草稿并确认发布，才会更新官网。','hint');
  }
  function group(label){el('h2',pane,label)}
  function box(parent,k,label){
    const root=el('div',parent,null,'field');root.dataset.key=k;
    const row=el('div',root,null,'row'),lbl=el('label',row,label);lbl.htmlFor='input-'+(++serial);
    return {root,row,lbl};
  }
  function writing(parent,k,label,v,long,fn){
    const parts=box(parent,k,label);
    const control=el(long?'textarea':'input',parts.root);
    control.id=parts.lbl.htmlFor;control.value=v;control.maxLength=long?8000:240;
    if(long)control.rows=Math.min(10,Math.max(4,Math.ceil(v.length/(lang==='zh'?20:36))));
    control.oninput=()=>fn(control.value);
    control.onfocus=()=>{groupId='';canvas.focusItem(k)};
    return parts;
  }
  function encodeFallback(canvas){
    return new Promise((resolve,reject)=>{
      const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
      const worker=new Worker('./webp/encoder.js',{type:'module'});
      const timeout=setTimeout(()=>finish(null),45000);
      function finish(blob){
        worker.terminate();clearTimeout(timeout);
        if(blob?.type==='image/webp'&&blob.size)resolve(blob);
        else reject(Error('无法将图片转换为 WebP，请刷新后重试或选择其他图片。'));
      }
      worker.onerror=()=>finish(null);
      worker.onmessage=({data})=>finish(data);
      worker.postMessage(image,[image.data.buffer]);
    });
  }
  async function webp(file){
    if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>20*1024*1024)
      throw Error('请选择 20 MB 以内的 JPG、PNG 或 WebP 图片。');
    let img,url;
    const canvas=document.createElement('canvas');
    try{
      if(typeof createImageBitmap==='function')img=await createImageBitmap(file);
      else{
        img=new Image();url=URL.createObjectURL(file);img.src=url;await img.decode();
      }
      const scale=Math.min(1,2400/Math.max(img.width,img.height));
      canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    }catch{throw Error('无法读取这张图片，请换一张。')}
    finally{img?.close?.();if(url)URL.revokeObjectURL(url)}
    try{
      let blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.88));
      if(blob?.type!=='image/webp'||!blob.size)blob=await encodeFallback(canvas);
      if(blob.size>5242880)throw Error('转换后的图片超过 5 MB，请选择小一些的图片。');
      return blob;
    }finally{canvas.width=canvas.height=0}
  }
  function upload(parent,k,label,file,original,set){
    const {root,row,lbl}=box(parent,k,label);
    const input=el('input',root);input.type='file';input.hidden=true;input.id=lbl.htmlFor;input.accept='image/png,image/jpeg,image/webp';
    const pick=button(root,'',()=>input.click(),'upload');
    const src=file?(urls[file]||publicURL(file)):original;
    if(src){const img=el('img',pick);img.src=src;img.alt=label}
    el('span',pick,src?'替换图片':'上传图片');
    pick.onfocus=()=>canvas.focusItem(k);
    if(file)button(row,original?'恢复原图':'移除图片',()=>{set(null);changed(k,true)},'link');
    input.onchange=async()=>{
      if(!input.files.length||busy)return;
      const old=syncLabel;
      lock(true);status('正在上传图片…');
      try{
        const blob=await webp(input.files[0]),name=crypto.randomUUID()+'.webp';
        await request(objects+'acg-drafts/'+name,{method:'POST',data:blob});
        urls[name]=URL.createObjectURL(blob);doc.pending.push(name);set(name);changed(k,true);
        notice('图片已替换，请保存草稿。');
      }catch(e){status(old);notice(e.message)}
      finally{lock(false);input.value=''}
    };
  }
  function dropdown(root,label,v,options,fn){
    const part=box(root,'',label),s=el('select',part.root);s.id=part.lbl.htmlFor;
    for(const [id,name] of options)option(s,id,name);
    s.value=v;s.onchange=()=>fn(s.value);
  }
  function addSection(after,inline=false){
    const block={id:crypto.randomUUID(),route,after,title:{},body:{}};
    doc.sections.push(block);remember();redraw();
    if(inline&&!classic){
      select('');canvas.focusText(block.id+':title');
    }else{
      panel(false);
      const box=[...pane.querySelectorAll('[data-key]')].find(n=>n.dataset.key===block.id);
      box?.querySelector('input')?.focus();
    }
  }
  function sections(){
    const list=doc.sections.filter(b=>b.route===route);
    button(pane,'＋ 新增板块',()=>addSection(model.positions.at(-1).name),'primary').id='add';
    el('p',pane,'可添加文字、图片或图文组合。位置和图片由中英文页面共用，文字请分别填写。','hint');
    list.forEach((b,i)=>{
      group(b.title[lang]||'新板块 '+(i+1));
      const tools=el('div',pane,null,'section-tools');
      const peers=list.filter(x=>x.after===b.after),idx=peers.indexOf(b);
      for(const [label,step] of [['上移',-1],['下移',1]]){
        const other=peers[idx+step];
        if(other)button(tools,label,()=>{
          const a=doc.sections.indexOf(b),c=doc.sections.indexOf(other);
          [doc.sections[c],doc.sections[a]]=[b,other];changed(b.id,true);
        });
      }
      button(tools,'删除板块',async()=>{
        if(await choose('删除这个板块？','保存后将从共享草稿中移除，发布后才会从官网移除。',[['删除','delete']])){
          doc.sections.splice(doc.sections.indexOf(b),1);changed(null,true);
        }
      });
      dropdown(pane,'显示位置',b.after,model.positions.map(s=>[s.name,'在「'+s.label+'」之后']),v=>{b.after=v;changed(b.id,true)});
      for(const [prop,label] of [['title','板块标题'],['body','正文']]){
        writing(pane,b.id,label,b[prop][lang]||'',prop==='body',v=>{b[prop][lang]=v;changed(b.id)}).root.dataset.part=prop;
      }
      upload(pane,b.id,'配图（选填）',b.image,null,file=>{b.image=file;});
      dropdown(pane,'背景',b.dark?'1':'0',[['0','浅色'],['1','深蓝色']],v=>{b.dark=v==='1';changed(b.id,true)});
      if(b.image)dropdown(pane,'图片位置',b.flip?'1':'0',[['0','图片在左'],['1','图片在右']],v=>{b.flip=v==='1';changed(b.id,true)});
    });
  }
  function panel(reset){
    if(!tab)return;
    const y=reset?0:pane.scrollTop;pane.replaceChildren();serial=0;
    if(tab==='pages')pagesPanel();
    else if(tab==='history')versionPanel();
    else if(tab==='sections')sections();
    else{
      if(tab==='text')el('p',pane,classic?'逐项修改下方文字，预览会同步更新。':'可直接在页面里点击文字修改，也可以在这里逐项编辑。','hint');
      if(tab==='image')el('p',pane,'图片在中英文版共用。支持 20 MB 以内的 JPG、PNG 和 WebP，上传时会自动压缩。','hint');
      if(route==='projects'||(route==='home'&&tab==='image'))el('p',pane,'请在页面列表选择具体项目，修改项目名称、地址、封面和相册。','hint');
      let last;
      for(const f of model.fields.filter(f=>f.type===tab&&!f.inlineOnly)){
        if(last!==f.group){last=f.group;group(last)}
        const k=f.key;
        if(tab==='image'){
          upload(pane,k,f.label,doc.images[k],new URL(f.original,frame.src).href,file=>{if(file)doc.images[k]=file;else delete doc.images[k]});
        }else{
          const {row}=writing(pane,k,f.label+(f.shared?' · 双语共用':''),doc.texts[k]??f.original,f.long,v=>{
            if(v===f.original)delete doc.texts[k];else doc.texts[k]=v;
            resetBtn.disabled=!(k in doc.texts);changed(k);
          });
          const resetBtn=button(row,'恢复原文',()=>{delete doc.texts[k];changed(k,true)},'link');
          resetBtn.disabled=!(k in doc.texts);
        }
      }
    }
    pane.scrollTop=y;
  }
  function validate(){
    if(Object.values(doc.texts).some(v=>typeof v!=='string'||!v.trim()))throw Error('有文字栏为空，请补全或恢复原文。');
    if(Object.values(doc.texts).some(v=>v.length>8000))throw Error('有段落超过 8000 字，请缩短后再发布。');
    if(doc.texts.phone&&!/^[0-9+() -]{5,30}$/.test(doc.texts.phone))throw Error('请检查联系电话格式。');
    for(const b of doc.sections){
      if(!b.image&&![b.title.en,b.title.zh,b.body.en,b.body.zh].some(v=>v?.trim()))throw Error('请先填写或删除空白板块。');
    }
  }
  async function promote(name){
    const blob=await readDraft(name);
    try{await request(objects+'acg-public/'+name,{method:'POST',data:blob})}
    catch(e){
      if(e.message!=='文件已存在')throw e;
      // A previous attempt may have uploaded the object before the revision check failed.
      const existing=await request(objects+'authenticated/acg-public/'+name,{blob:true});
      if(existing.size!==blob.size)throw Error('图片版本冲突，请重新上传图片。');
    }
  }
  async function save(publish){
    if(busy||!canvas)return;
    canvas.finish();clearTimeout(typing);
    const label=syncLabel;
    try{
      if(publish&&dirty)throw Error('请先保存当前修改，再发布草稿。');
      if(!publish&&!dirty)return;
      if(publish){
        if(same(saved,live))return;
        validate();
        const changes=changeList(saved);
        if(!await choose('将已保存的草稿发布到官网？','共享草稿第 '+rev+' 版将整站发布，包含所有页面和语言的改动。请核对下方内容，确认后访客刷新即可看到更新。',[['确认发布','yes']],changes))return;
        if(dirty||!same(doc,saved))throw Error('草稿有新修改，请先保存。');
      }
      lock(true);status(publish?'正在发布…':'正在保存…');
      const changes=snapshot(publish?saved:doc),names=changes.pending;
      if(publish){
        // Check the saved revision before promoting any private draft images.
        const current=await request(rest+'acg_studio?select=revision&id=eq.true');
        if(current?.[0]?.revision!==rev)throw Error('其他同事已保存新草稿。请从「版本」重新载入，核对后再发布。');
        delete changes.pending;
        for(const name of names)await promote(name);
      }
      const next=await request(rest+'rpc/acg_save',{method:'POST',data:{expected:rev,changes,publish}});
      if(!Number.isInteger(next)||next!==rev+1)throw Error('版本未确认，请重新载入共享草稿。');
      rev=next;savedAt=new Date().toISOString();
      if(publish){
        previous=live;live=normal(changes);doc=normal(changes);publishedAt=savedAt;
        clearURLs();baseline();
        if(names.length)request(objects+'acg-drafts',{method:'DELETE',data:{prefixes:names}}).catch(()=>{});
      }else{
        saved=normal(changes);last=snapshot(doc);groupId='';sync();
      }
      if($('overview').hidden){fillRoutes();redraw();panel(false)}else renderOverview();
      notice(publish?'发布成功，官网已更新。':'共享草稿已保存，官网保持不变。');
    }catch(e){status(label);notice(e.message)}finally{lock(false)}
  }
  async function restore(action){
    if(!action||busy)return;
    if(dirty&&!await choose('放弃未保存的修改？','当前浏览器中尚未保存的修改将丢失。',[['继续','yes']]))return;
    lock(true);
    try{
      if(action==='exit'){
        try{await request(auth+'logout?scope=local',{method:'POST'})}catch{}
        session=null;dirty=false;clearURLs();location.replace(location.pathname);return;
      }
      if(action==='reload')await load();
      else{doc=normal(action==='live'?live:previous);remember()}
      if($('overview').hidden){fillRoutes();redraw();panel(true)}else renderOverview();
      notice(action==='reload'?'已载入共享草稿。':'已载入编辑区，官网保持不变。');
    }catch(e){notice(e.message)}finally{lock(false)}
  }
  async function more(){
    const action=await choose('版本和账号','info@nzacg.com\n共享草稿第 '+rev+' 版。',[['管理版本','history'],['退出登录','exit']]);
    if(action==='history'){
      if(!$('overview').hidden)open(route);
      select('history');
    }
    else if(action)await restore(action);
  }
  $('login').onsubmit=async e=>{
    e.preventDefault();
    if(busy)return;
    $('warning').textContent='';
    if(!isSecureContext||window!==top){$('warning').textContent='请在独立的 HTTPS 页面打开工作台。';return}
    lock(true);$('enter').textContent='正在登录…';
    try{
      const email=$('email').value.trim().toLowerCase(),password=$('password').value;
      $('password').value='';
      updateSession(await request(auth+'token?grant_type=password',{method:'POST',login:true,data:{email,password}}));
      await load();
      await new Promise((resolve,reject)=>{
        const ready=()=>{
          frame.removeEventListener('acg-ready',ready);
          frame.onload=null;clearTimeout(alarm);resolve();
        };
        const alarm=setTimeout(()=>{
          frame.removeEventListener('acg-ready',ready);
          frame.onload=null;reject(Error('预览加载超时，请重试。'));
        },30000);
        frame.addEventListener('acg-ready',ready);
        frame.onload=ready;
        frame.src='../index.html?studio=1&editor=fast6#home';
      });
      connect();$('entry').hidden=true;$('studio').hidden=false;fitPreview();
    }catch(e){session=null;$('warning').textContent=e.message}
    finally{lock(false);$('enter').textContent='登录'}
  };
  $('eye').onclick=()=>{
    const show=$('password').type==='password';
    $('password').type=show?'text':'password';$('eye').setAttribute('aria-label',show?'隐藏密码':'显示密码');$('eye').setAttribute('aria-pressed',show);
  };
  for(const id of ['zh','en'])$(id).onclick=()=>language(id);
  for(const id of Object.keys(tabs))$(id).onclick=()=>select(tab===id?'':id);
  for(const id of ['desktop','mobile'])$(id).onclick=()=>{
    frame.classList.toggle('mobile',id==='mobile');fitPreview();
    for(const mode of ['desktop','mobile'])$(mode).setAttribute('aria-pressed',String(id===mode));
  };
  $('closePanel').onclick=()=>select('');
  $('done').onmousedown=e=>e.preventDefault();
  $('done').onclick=()=>canvas.finish();
  $('undo').onclick=()=>undo(false);$('redo').onclick=()=>undo(true);
  $('toggle').onclick=toggleReading;
  $('save').onclick=()=>save(false);$('publish').onclick=()=>save(true);$('more').onclick=more;
  document.addEventListener('keydown',e=>{
    if(!canvas||busy||$('dialog').open)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save(false)}
    if(e.key==='Escape'&&tab)select('');
  });
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
  window.addEventListener('pageshow',e=>{if(e.persisted&&session)location.reload()});
})();
