'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
async function visit(browser,kind,width){
  // Anonymous cold visits only. No accounts, submissions or access to the editor.
  const phone=width<520;
  const ctx=await browser.newContext({viewport:{width,height:phone?844:900},isMobile:phone,deviceScaleFactor:phone?2:1,hasTouch:phone});
  try{
    const p=await ctx.newPage();
    const url='https://www.nzacg.co.nz/'+(kind==='login'?'admin/':'');
    const response=await p.goto(url,{waitUntil:'commit',timeout:45000});
    assert(response.ok(),String(response.status()));
    const selector=kind==='home'?'.hero-photos picture img':'.building picture img';
    const brand=kind==='home'?'.brand img':'.logo img';
    const times=await p.evaluate(async ({selector,brand})=>{
      function raf(){return new Promise(r=>requestAnimationFrame(r))}
      async function ready(sel){
        while(performance.now()<45000){
          const el=document.querySelector(sel);
          if(el?.complete&&el.naturalWidth&&el.getBoundingClientRect().width){
            try{await el.decode()}catch{await raf();continue}
            await raf();
            if(el.isConnected)return {ms:Math.round(performance.now()),width:el.naturalWidth,source:el.currentSrc.startsWith('data:')?'inline':new URL(el.currentSrc).pathname};
          }
          await raf();
        }
        throw Error('No decoded image for '+sel);
      }
      async function preview(){
        if(selector.startsWith('.building'))return ready('.building>img');
        while(performance.now()<15000){
          const el=document.querySelector('.hero-photos');
          const css=el&&getComputedStyle(el).backgroundImage;
          if(css&&css.includes('data:image/webp')){
            const out=new Image();out.src=css.split('"')[1];await out.decode();await raf();
            return {ms:Math.round(performance.now()),width:out.naturalWidth};
          }
          await raf();
        }
        throw Error('No preview');
      }
      const [logo,first,small]=await Promise.all([ready(brand),ready(selector),preview()]);
      return {logo,first,small};
    },{selector,brand});
    const loaded=await p.waitForLoadState('load',{timeout:20000}).then(()=>true,()=>false);
    const timing=await p.evaluate(()=>{
       const nav=performance.getEntriesByType('navigation')[0];
       return {response:Math.round(nav.responseStart),dom:Math.round(nav.domContentLoadedEventEnd),load:Math.round(nav.loadEventEnd),fp:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0)};
    });
    console.log('LIVE',kind,width,JSON.stringify({times,loaded,timing}));
    assert.equal(times.logo.source,'inline');
    assert(times.first.source.includes(phone?(kind==='home'?'first-portrait':'first-small'):'first-wide'));
  }finally{await ctx.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{for(const w of [390,1440])for(const kind of ['home','login'])await visit(browser,kind,w)}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
