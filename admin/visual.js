'use strict';
// Runs only in the signed-in studio. The iframe holds the same markup as the public site.
window.createVisualEditor = function(frame, hooks) {
  const win=frame.contentWindow, doc=win.document, api=win.ACGContent;
  const sheet=doc.createElement('link');
  sheet.rel='stylesheet';sheet.href='./admin/canvas.css?v=visual2';doc.head.append(sheet);
  api.visual=true;
  let active=null, edit=true, formMode=false, composing=false, fields=new Map(), heroIndex=0;
  const target=node=>node?.closest?.('[contenteditable][data-edit]');
  const byKey=k=>[...doc.querySelectorAll('[data-edit]')].filter(n=>n.dataset.edit===k);
  const plain=doc.createElement('div');
  try{plain.contentEditable='plaintext-only'}catch{}
  const mode=plain.contentEditable==='plaintext-only'?'plaintext-only':'true';
  function decorate(node, f){
    node.setAttribute('contenteditable',mode);
    node.setAttribute('role','textbox');
    node.setAttribute('aria-label',f.label);
    node.setAttribute('aria-multiline',String(f.long));
    node.setAttribute('spellcheck','false');
    node.setAttribute('autocapitalize','off');
    node.setAttribute('enterkeyhint',f.long?'enter':'done');
    node.closest('a')?.setAttribute('draggable','false');
  }
  function addButton(parent,label,action,cls){
    const b=doc.createElement('button');
    b.type='button';b.textContent=label;b.className=cls;b.dataset.studioAction=action;parent.append(b);
    return b;
  }
  function attach(model,editing,classic=false){
    edit=editing;formMode=editing&&classic;active=null;composing=false;heroIndex=0;
    fields=new Map(model.fields.filter(f=>f.type==='text').map(f=>[f.key,f]));
    doc.querySelectorAll('form').forEach(form=>form.inert=true);
    if(!edit||formMode)return;
    doc.querySelectorAll('[data-part]').forEach(n=>{
      const id=n.closest('[data-block]').dataset.block,part=n.dataset.part;
      n.dataset.edit=id+':'+part;
      n.dataset.placeholder=part==='title'?'点击添加标题':'点击输入正文';
      fields.set(n.dataset.edit,{key:n.dataset.edit,block:id,part,long:part==='body',label:part==='title'?'板块标题':'板块正文'});
    });
    doc.querySelectorAll('[data-edit]').forEach(n=>{
      const f=fields.get(n.dataset.edit);
      if(f)decorate(n,f);
    });
    for(const slot of model.positions){
      const wrap=doc.createElement('div');wrap.className='acg-insert';
      const blocks=[...doc.querySelectorAll('[data-block]')].filter(n=>hooks.after(n.dataset.block)===slot.name);
      (blocks.at(-1)||slot.node).after(wrap);
      const b=addButton(wrap,'＋','insert','acg-plus');
      b.title='在「'+slot.label+'」后添加板块';b.setAttribute('aria-label',b.title);b.dataset.after=slot.name;
    }
    doc.querySelectorAll('[data-block]').forEach(n=>{
      addButton(n,'板块设置','settings','acg-block-settings');
    });
    const hero=doc.querySelector('.hero');
    if(hero){
      const controls=doc.createElement('div');controls.className='acg-slides';
      const slides=model.fields.filter(f=>/^hero\d+$/.test(f.key));
      slides.forEach((f,i)=>{
        const b=addButton(controls,String(i+1),'slide','acg-slide');b.title=f.label;b.dataset.index=i;
        b.setAttribute('aria-pressed',String(i===0));
      });
      addButton(controls,'替换轮播图','hero','acg-change');hero.append(controls);
    }
  }
  function slide(i){
    heroIndex=i;
    doc.querySelectorAll('.acg-slide').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.index===i)));
    api.focus('hero'+i,false);
  }
  function begin(n){
    if(!n||active?.n===n||!edit)return;
    const f=fields.get(n.dataset.edit);
    if(!f)return;
    if(active)end();
    const initial=hooks.read(f);
    active={n,f,initial,touched:false};
    hooks.begin(f);
  }
  function sync(){
    if(!active||composing)return;
    const {n,f}=active;
    let v=(!n.childElementCount?n.textContent:n.innerText??n.textContent).replace(/\r\n?/g,'\n').replace(/\u00a0/g,' ');
    if(!f.long)v=v.replace(/\n+/g,' ');
    if(n.textContent===''&&!n.querySelector('img'))v='';
    active.touched=true;
    hooks.input(f,v);
    for(const peer of byKey(f.key))if(peer!==n)peer.textContent=v;
  }
  function end(cancel=false){
    if(!active)return;
    const {n,f,initial,touched}=active;
    if(composing){composing=false;sync()}
    if(cancel){hooks.input(f,initial);for(const peer of byKey(f.key))peer.textContent=initial}
    else if(touched){
      const v=hooks.read(f);
      n.textContent=v;
    }
    active=null;
    hooks.end(f);
  }
  function finish(cancel=false){
    if(!active)return;
    const n=active.n;end(cancel);n.blur();
  }
  function onInput(e){
    const n=target(e.target);
    if(!n||!edit)return;
    begin(n);
    if(!e.isComposing)sync();
  }
  doc.addEventListener('focusin',e=>{const n=target(e.target);if(n)begin(n)});
  doc.addEventListener('focusout',e=>{if(active&&e.target===active.n)end()});
  doc.addEventListener('compositionstart',e=>{if(target(e.target))composing=true});
  doc.addEventListener('compositionend',e=>{composing=false;onInput(e)});
  doc.addEventListener('input',onInput);
  doc.addEventListener('beforeinput',e=>{
    const n=target(e.target);if(!n)return;
    if(e.inputType?.startsWith('format')||e.inputType==='insertFromDrop')e.preventDefault();
    if(!fields.get(n.dataset.edit)?.long&&['insertParagraph','insertLineBreak'].includes(e.inputType)){
      e.preventDefault();finish();
    }
  });
  doc.addEventListener('drop',e=>e.preventDefault(),true);
  doc.addEventListener('paste',e=>{
    const n=target(e.target);if(!n||!edit)return;
    e.preventDefault();
    let v=e.clipboardData?.getData('text/plain');
    if(!v)return;
    begin(n);
    if(!active.f.long)v=v.replace(/[\r\n]+/g,' ');
    const selection=win.getSelection();
    if(!selection.rangeCount)return;
    const range=selection.getRangeAt(0);
    if(!n.contains(range.commonAncestorContainer))return;
    range.deleteContents();
    const text=doc.createTextNode(v);range.insertNode(text);range.setStartAfter(text);range.collapse(true);
    selection.removeAllRanges();selection.addRange(range);sync();
  });
  doc.addEventListener('keydown',e=>{
    if(e.isComposing||composing||e.keyCode===229)return;
    const mod=e.ctrlKey||e.metaKey;
    if(mod&&e.key.toLowerCase()==='s'){e.preventDefault();finish();hooks.save();return}
    if(active){
      if(e.key==='Escape'){e.preventDefault();finish(true)}
      else if(e.key==='Enter'&&(!active.f.long||mod)){e.preventDefault();finish()}
      return;
    }
    if(mod&&e.key.toLowerCase()==='z'){e.preventDefault();hooks.undo(e.shiftKey)}
  },true);
  doc.addEventListener('click',e=>{
    const n=e.target;
    if(!n.closest)return;
    const anchor=n.closest('a');
    if(anchor)e.preventDefault();
    if(edit&&target(n)){e.stopImmediatePropagation();begin(target(n));return}
    if(active)finish();
    if(formMode){
      const block=n.closest('[data-block]'),key=n.closest('[data-edit]')?.dataset.edit;
      if(block||fields.has(key)){
        e.preventDefault();e.stopImmediatePropagation();
        if(block)hooks.panel('sections',block.dataset.block);
        else{
          const project=n.closest('[data-open]')?.dataset.open;
          if(project&&fields.get(key).inlineOnly)hooks.open(project);
          hooks.panel('text',key);
        }
        return;
      }
    }
    const action=n.closest('[data-studio-action]');
    if(action){
      e.preventDefault();e.stopImmediatePropagation();
      switch(action.dataset.studioAction){
        case 'insert':hooks.add(action.dataset.after);break;
        case 'settings':hooks.panel('sections',action.closest('[data-block]').dataset.block);break;
        case 'slide':slide(Number(action.dataset.index));break;
        case 'hero':hooks.panel('image','hero'+heroIndex);break;
      }
      return;
    }
    if(n.closest('.menu,.nav-trigger button,.header-search,#site-search button'))return;
    if(n.closest('[data-step]')){
      if(!edit)return;
      e.stopImmediatePropagation();
      const choices=[...doc.querySelectorAll('[data-photo] img[data-media]')];
      const key=doc.querySelector('.gallery-main')?.dataset.media;
      const i=choices.findIndex(img=>img.dataset.media===key);
      const selected=choices[(i+Number(n.closest('[data-step]').dataset.step)+choices.length)%choices.length];
      if(selected)api.focus(selected.dataset.media,false);
      return;
    }
    e.stopImmediatePropagation();
    if(n.closest('.lang,[data-language]')){hooks.language(n.closest('[data-language]')?.dataset.language);return}
    if(edit){
      const block=n.closest('[data-block]');
      if(block){hooks.panel('sections',block.dataset.block);return}
      if(n.dataset.cover){hooks.cover(n.dataset.cover);return}
      if(n.dataset.address){
        const key=n.dataset.address+'.address';
        hooks.open('project/'+n.dataset.address,key);
        if(formMode)hooks.panel('text',key);
        return;
      }
      const media=n.closest('[data-media]')||n.closest('[data-photo]')?.querySelector('img');
      if(media?.dataset.media&&!n.closest('.btn,.card-action')){hooks.panel('image',media.dataset.media);return}
      if(n.closest('.hero')&&!anchor){hooks.panel('image','hero'+heroIndex);return}
    }
    if(!edit&&n.closest('[data-photo]')){n.closest('[data-photo]').onclick?.();return}
    const href=anchor?.getAttribute('href');
    if(href?.startsWith('#'))hooks.open(href.slice(1));
  },true);
  function focusText(key){
    const n=byKey(key)[0];if(!n)return;
    n.scrollIntoView({block:'center',behavior:'instant'});n.focus({preventScroll:true});
  }
  function focusItem(k){
    if(/^hero\d+$/.test(k))slide(+k.slice(4));
    api.focus(k);
  }
  return {attach,finish,focusText,focusItem};
};
