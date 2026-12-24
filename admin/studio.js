'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const {base,key}=window.ACGConfig;
  const objects='/storage/v1/object/',auth='/auth/v1/',rest='/rest/v1/';
  const filePattern=/^[0-9a-f-]{36}\.webp$/;
  const frame=$('frame'),pane=$('fields');
  let session,refreshing,model,api,rev,live,previous,doc,dirty=false,busy=false;
  let route='home',lang='zh',tab='text',timer,typing,serial=0,syncLabel='';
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
  function choose(title,msg,options){
    const dialog=$('dialog'),actions=$('actions');
    $('heading').textContent=title;$('message').textContent=msg;actions.replaceChildren();
    actions.classList.toggle('stacked',options.length>1);dialog.returnValue='';
    button(actions,'取消',()=>dialog.close(''));
    options.forEach(([label,id])=>button(actions,label,()=>dialog.close(id),options.length===1?'primary':''));
    dialog.showModal();
    return new Promise(resolve=>dialog.onclose=()=>resolve(dialog.returnValue));
  }
  function status(label){
    syncLabel=label;$('sync').dataset.dirty=String(dirty);$('sync').textContent=label;
  }
  function lock(flag){
    busy=flag;
    for(const id of ['save','publish','more','enter','toggle'])$(id).disabled=flag;
    document.querySelector('.desk').inert=flag;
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
  function pending(){
    const wanted=files(doc);
    return [...new Set(doc.pending.filter(file=>wanted.has(file)))];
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
    dirty=false;status(a[0].saved_at===b[0].published_at?'与官网同步':'已载入共享草稿');
  }
  function redraw(reset=false){
    clearTimeout(typing);
    model=api.show(doc,urls,route,lang,reset);
    $('online').href='../#'+route;
  }
  function changed(focus,refresh=false){
    dirty=true;status('有未保存的修改');
    clearTimeout(typing);
    const draw=()=>{redraw();if(focus)api.focus(focus);if(refresh)panel(false)};
    if(refresh)draw();else typing=setTimeout(draw,360);
  }
  function open(routeName,selectTab='text'){
    route=routeName;$('route').value=route;
    redraw(true);select(selectTab);
  }
  function select(name){
    tab=name;
    for(const id of ['text','image','sections'])$(id).setAttribute('aria-pressed',id===tab);
    panel(true);
  }
  function smallPreview(show){
    $('studio').classList.toggle('show-preview',show);
    $('toggle').textContent=show?'返回编辑':'查看预览';
  }
  function fitPreview(){
    const container=frame.parentElement;
    if(!container.clientWidth)return;
    const zoom=frame.classList.contains('mobile')?1:Math.min(1,container.clientWidth/1280);
    frame.style.setProperty('zoom',zoom);
  }
  if('ResizeObserver' in window)new ResizeObserver(fitPreview).observe(frame.parentElement);
  function connect(){
    api=frame.contentWindow.ACGContent;
    if(!api?.show)throw Error('预览加载失败，请刷新重试。');
    const list=$('route');list.replaceChildren();
    for(const [id,title] of [['home','首页'],['about','关于我们'],['contact','联系我们'],['projects','项目列表']])option(list,id,title);
    for(const [cat,title] of [['residential','住宅项目'],['commercial','商业项目']]){
      const group=el('optgroup',list);group.label=title;
      api.catalog.filter(p=>p.cat===cat).forEach(p=>option(group,'project/'+p.id,p.name));
    }
    list.onchange=()=>open(list.value);
    api.pick=(next,k,block)=>{
      if(busy)return;
      smallPreview(false);
      if(next){open(next);return}
      const f=model.fields.find(x=>x.key===k);
      if(!block&&!f)return;
      select(block?'sections':f.type);
      const box=[...pane.querySelectorAll('[data-key]')].find(e=>e.dataset.key===k);
      box?.scrollIntoView({block:'nearest'});
      box?.querySelector('textarea,input:not([type=file]),button.upload')?.focus({preventScroll:true});
    };
    open('home');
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
    control.onfocus=()=>api.focus(k);
    return parts;
  }
  async function webp(file){
    if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>20*1024*1024)
      throw Error('请选择 20 MB 以内的 JPG、PNG 或 WebP 图片。');
    let img;
    try{img=await createImageBitmap(file)}catch{throw Error('无法读取这张图片，请换一张。')}
    const canvas=document.createElement('canvas'),scale=Math.min(1,2400/Math.max(img.width,img.height));
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);img.close();
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.88));
    if(blob?.type!=='image/webp'||blob.size>5242880)throw Error('图片转换失败，请用新版 Chrome 或 Edge 上传小一些的图片。');
    return blob;
  }
  function upload(parent,k,label,file,original,set){
    const {root,row,lbl}=box(parent,k,label);
    const input=el('input',root);input.type='file';input.hidden=true;input.id=lbl.htmlFor;input.accept='image/png,image/jpeg,image/webp';
    const pick=button(root,'',()=>input.click(),'upload');
    const src=file?(urls[file]||publicURL(file)):original;
    if(src){const img=el('img',pick);img.src=src;img.alt=label}
    el('span',pick,src?'替换图片':'上传图片');
    pick.onfocus=()=>api.focus(k);
    if(file)button(row,original?'恢复原图':'移除图片',()=>{set(null);changed(k,true)},'link');
    input.onchange=async()=>{
      if(!input.files.length||busy)return;
      const old=syncLabel;
      lock(true);status('正在上传图片…');
      try{
        const blob=await webp(input.files[0]),name=crypto.randomUUID()+'.webp';
        await request(objects+'acg-drafts/'+name,{method:'POST',data:blob});
        urls[name]=URL.createObjectURL(blob);doc.pending.push(name);set(name);changed(k,true);
        notice('图片已就绪，请保存草稿或发布。');
      }catch(e){status(old);notice(e.message)}
      finally{lock(false);input.value=''}
    };
  }
  function dropdown(root,label,v,options,fn){
    const part=box(root,'',label),s=el('select',part.root);s.id=part.lbl.htmlFor;
    for(const [id,name] of options)option(s,id,name);
    s.value=v;s.onchange=()=>fn(s.value);
  }
  function sections(){
    const list=doc.sections.filter(b=>b.route===route);
    button(pane,'＋ 新增板块',()=>{
      const block={id:crypto.randomUUID(),route,after:model.positions.at(-1).name,title:{},body:{}};
      doc.sections.push(block);changed(block.id,true);
      pane.querySelector('[data-key="'+block.id+'"] input')?.focus();
    },'primary').id='add';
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
        writing(pane,b.id,label,b[prop][lang]||'',prop==='body',v=>{b[prop][lang]=v;changed(b.id)});
      }
      upload(pane,b.id,'配图（选填）',b.image,null,file=>{b.image=file;});
      dropdown(pane,'背景',b.dark?'1':'0',[['0','浅色'],['1','深蓝色']],v=>{b.dark=v==='1';changed(b.id,true)});
      if(b.image)dropdown(pane,'图片位置',b.flip?'1':'0',[['0','图片在左'],['1','图片在右']],v=>{b.flip=v==='1';changed(b.id,true)});
    });
  }
  function panel(reset){
    const y=reset?0:pane.scrollTop;pane.replaceChildren();serial=0;
    if(tab==='sections')sections();
    else{
      if(tab==='image')el('p',pane,'图片在中英文版共用。支持 20 MB 以内的 JPG、PNG 和 WebP，上传时会自动压缩。','hint');
      if(route==='projects'||(route==='home'&&tab==='image'))el('p',pane,'要更换项目封面和相册，请从上方选择具体项目，或点选预览里的项目卡片。','hint');
      let last;
      for(const f of model.fields.filter(f=>f.type===tab)){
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
    if(Object.values(doc.texts).some(v=>!v.trim()))throw Error('有文字栏为空，请补全或恢复原文。');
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
    if(busy)return;
    const label=syncLabel;
    try{
      validate();
      if(publish&&!await choose('发布到 ACG 官网？','本次将发布共享草稿和你当前的修改，包含所有页面及中英文内容。发布后访客刷新页面即可看到。',[['确认发布','yes']]))return;
      lock(true);status(publish?'正在发布…':'正在保存…');
      const names=pending(),changes=normal(doc);
      if(publish){
        delete changes.pending;
        for(const name of names)await promote(name);
      }else changes.pending=names;
      const next=await request(rest+'rpc/acg_save',{method:'POST',data:{expected:rev,changes,publish}});
      if(!Number.isInteger(next)||next!==rev+1)throw Error('版本未确认，请重新载入共享草稿。');
      rev=next;doc=normal(changes);dirty=false;
      if(publish){
        previous=live;live=normal(doc);clearURLs();redraw();panel(false);
        if(names.length)request(objects+'acg-drafts',{method:'DELETE',data:{prefixes:names}}).catch(()=>{});
      }
      status(publish?'与官网同步':'共享草稿已保存');
      notice(publish?'发布成功，点击「查看官网」核对效果。':'草稿已保存，官网暂未更改。');
    }catch(e){status(label);notice(e.message)}finally{lock(false)}
  }
  async function more(){
    const options=[['重新载入共享草稿','reload'],['用当前官网内容重置编辑区','live']];
    if(previous)options.push(['将上一次发布的版本载入编辑区','previous']);
    options.push(['退出登录','exit']);
    const action=await choose('版本和账号','info@nzacg.com\n共享草稿版本 '+rev+'。载入其他版本后，需要再次发布才会改变官网。',options);
    if(!action)return;
    if(dirty&&!await choose('放弃未保存的修改？','当前浏览器中尚未保存的修改将丢失。',[['继续','yes']]))return;
    lock(true);
    try{
      if(action==='exit'){
        try{await request(auth+'logout?scope=local',{method:'POST'})}catch{}
        session=null;dirty=false;clearURLs();location.replace(location.pathname);return;
      }
      if(action==='reload')await load();
      else{doc=normal(action==='live'?live:previous);dirty=true;status('已载入，尚未保存')}
      redraw();panel(true);
    }catch(e){notice(e.message)}finally{lock(false)}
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
        frame.src='../index.html?studio=1#home';
      });
      connect();$('entry').hidden=true;$('studio').hidden=false;fitPreview();
    }catch(e){session=null;$('warning').textContent=e.message}
    finally{lock(false);$('enter').textContent='登录'}
  };
  $('eye').onclick=()=>{
    const show=$('password').type==='password';
    $('password').type=show?'text':'password';$('eye').setAttribute('aria-label',show?'隐藏密码':'显示密码');$('eye').setAttribute('aria-pressed',show);
  };
  for(const id of ['zh','en'])$(id).onclick=()=>{
    lang=id;for(const l of ['zh','en'])$(l).setAttribute('aria-pressed',l===lang);
    redraw();panel(true);
  };
  for(const id of ['text','image','sections'])$(id).onclick=()=>select(id);
  for(const id of ['desktop','mobile'])$(id).onclick=()=>{
    frame.classList.toggle('mobile',id==='mobile');fitPreview();
    for(const mode of ['desktop','mobile'])$(mode).setAttribute('aria-pressed',id===mode);
  };
  $('toggle').onclick=()=>{redraw();smallPreview(!$('studio').classList.contains('show-preview'))};
  $('save').onclick=()=>save(false);$('publish').onclick=()=>save(true);$('more').onclick=more;
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
  window.addEventListener('pageshow',e=>{if(e.persisted&&session)location.reload()});
})();
