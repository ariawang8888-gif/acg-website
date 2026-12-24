'use strict';
// Timings for the same local test server, not real-user measurements.
// Each request has 200 ms latency and transfers at 150 kB/s, with a cached second visit.
const http=require('node:http'),fs=require('node:fs'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const engine=process.argv[2],pw=require('playwright');
const types={js:'text/javascript',html:'text/html; charset=utf-8',png:'image/png',webp:'image/webp',avif:'image/avif',jpg:'image/jpeg',css:'text/css'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const before=url.pathname.startsWith('/old/'),name=url.pathname.replace(/^\/(new|old)\//,'')||'index.html';
 const source=before&&name==='index.html'?'scripts/fixtures/previous.html':name;
 if(!/^(index.html|content.js|images\/[a-zA-Z0-9_.-]+)$/.test(name)||!fs.existsSync(source)){
  if(name==='fonts')return setTimeout(()=>res.writeHead(200,{'content-type':'text/css'}).end(''),200);
  return res.writeHead(404).end();
 }
 const ext=name.split('.').pop(),raw=fs.readFileSync(source);
 const headers={'Content-Type':types[ext],'Cache-Control':'public, max-age=600'};
 let data=raw;
 if(ext==='html'||ext==='js'){
  // No requests to external sites or live database.
  data=zlib.gzipSync(raw.toString().replaceAll('https://fonts.googleapis.com/css2','./fonts').replaceAll('https://fonts.gstatic.com','./fonts').replaceAll('https://fonts.googleapis.com','./fonts'));
  headers['Content-Encoding']='gzip';
  headers['Content-Security-Policy']="default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'none'";
 }
 headers['Content-Length']=data.length;
 let offset=0;
 setTimeout(()=>{
  if(res.destroyed)return;
  res.writeHead(200,headers);
  const pump=setInterval(()=>{
   if(res.destroyed){clearInterval(pump);return}
   res.write(data.subarray(offset,offset+3000));
   offset+=3000;
   if(offset>=data.length){clearInterval(pump);res.end()}
  },20);
 },200);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await pw[engine].launch();
 try{
  for(const width of [390,1440])for(const version of ['old','new']){
   const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:width===390?2:1,reducedMotion:'reduce'});
   const url='http://127.0.0.1:'+server.address().port+'/'+version+'/';
   for(const visit of ['first','repeat']){
    const page=await context.newPage();
    await page.goto(url,{waitUntil:'commit'});
    await page.waitForFunction(()=>document.querySelector('.brand img')&&document.querySelector('.hero-photos img'),null,{timeout:12000});
    const result=await page.evaluate(async()=>{
     const waitFor=async selector=>{
      let img=document.querySelector(selector);
      for(let i=0;i<4;i++){
       try{await img.decode();}catch{}
       await new Promise(r=>requestAnimationFrame(r));
       if(img.isConnected&&img.naturalWidth)return Math.round(performance.now());
       img=document.querySelector(selector);
      }
      throw Error('Could not decode '+selector);
     };
     const preview=getComputedStyle(document.querySelector('.hero-photos')).backgroundImage;
     const showPreview=async()=>{
       if(!preview.includes('data:image'))return null;
       const img=new Image();img.src=preview.split('"')[1]||preview.slice(4,-1);await img.decode();
       await new Promise(r=>requestAnimationFrame(r));
       return Math.round(performance.now());
     };
     const [logo,hero,embedded]=await Promise.all([waitFor('.brand img'),waitFor('.hero-photos img'),showPreview()]);
     return {logo,hero,embedded};
    });
    if(version==='new')assert(result.embedded>0);
    console.log('TIMING',engine,width,version,visit,JSON.stringify(result));
    await page.close();
   }
   await context.close();
  }
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
