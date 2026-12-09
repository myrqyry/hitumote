/* global console, fetch, WebSocket, setTimeout, clearTimeout, process */
import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'noita-render-profile-'));
const portOverride = process.env.NOITA_PROFILE_PORT || '43209';
const url='http://127.0.0.1:'+portOverride+'/';
const backend=process.env.NOITA_PROFILE_BACKEND || 'default';
if (!['default','webgl'].includes(backend)) throw Error('NOITA_PROFILE_BACKEND must be default or webgl');
let server,chrome,ws;
try{
server=spawn('./node_modules/.bin/vite',['--host','127.0.0.1','--port',portOverride,'--strictPort'],{stdio:'ignore'});
let ready=false;for(let i=0;i<50;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{/* server or browser is still starting */}await pause(200);}
if(!ready)throw Error('Vite unavailable');
chrome=spawn(process.env.CHROMIUM_BIN || 'chromium',['--headless','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-first-run','--window-size=1280,800','--remote-debugging-port=0','--user-data-dir='+profile,url],{stdio:'ignore'});
let port;for(let i=0;i<50;i++){try{port=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{/* server or browser is still starting */}await pause(200);}
if(!port)throw Error('CDP unavailable');
const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();const tab=tabs.find(t=>t.type==='page'&&t.url===url)||tabs.find(t=>t.type==='page');if(!tab)throw Error('No page');
ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
let next=1;const call=(method,params={})=>new Promise((resolve,reject)=>{const id=next++;const timer=setTimeout(()=>reject(Error('CDP timeout '+method)),120000);const handler=e=>{const d=JSON.parse(e.data);if(d.id===id){clearTimeout(timer);ws.removeEventListener('message',handler);if(d.error)reject(Error(d.error.message));else resolve(d.result);}};ws.addEventListener('message',handler);ws.send(JSON.stringify({id,method,params}));});
const evaluate=async(expression,awaitPromise=false)=>{const r=await call('Runtime.evaluate',{expression,awaitPromise,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const exceptions=[];ws.addEventListener('message',e=>{const d=JSON.parse(e.data);if(d.method==='Runtime.exceptionThrown')exceptions.push(d.params.exceptionDetails.text+' '+(d.params.exceptionDetails.exception?.description||''));});
await call('Runtime.enable');
let visible=false;for(let i=0;i<80;i++){visible=await evaluate("!!window.__DEBUG__?.system && window.__DEBUG__.system.frameCount>1");if(visible)break;await pause(250);}if(!visible)throw Error('overlay not ready');
if(backend==='webgl'){
  await evaluate("localStorage.setItem('noita_overlay_settings',JSON.stringify({...window.__DEBUG__.settings,r3fPreferWebGPU:false}));true");
  await call('Page.reload');
  visible=false;
  for(let i=0;i<100;i++){
    try{visible=await evaluate("!!window.__DEBUG__?.system && window.__DEBUG__.system.frameCount>1 && window.__DEBUG__.settings.r3fPreferWebGPU===false");}catch{/* navigation in progress */}
    if(visible)break;
    await pause(250);
  }
  if(!visible)throw Error('WebGL preference did not take effect');
}

console.log('Actual overlay profile:',await evaluate(`(async()=>{
 const debug=window.__DEBUG__,system=debug.system,settings={...debug.settings,assemblyStyle:'instant',assemblyDuration:0,sustainDuration:60000,duplicateChargeEnabled:false};
 const proto=WebGL2RenderingContext.prototype,original=proto.bufferSubData;
 let bytes=0,calls=0,instanceCounts=[],matrixChecks=0,matrixErrors=0,expectedCount=0;
 const draw=proto.drawElementsInstanced;
 proto.drawElementsInstanced=function(mode,count,type,offset,instances){
   if(instances>0)instanceCounts.push(instances);
   return draw.apply(this,arguments);
 };
 proto.bufferSubData=function(target,offset,data,start=0,length=0){
   if(target===this.ARRAY_BUFFER&&ArrayBuffer.isView(data)){
     const elements=length||data.length-start;
     bytes+=elements*data.BYTES_PER_ELEMENT;calls++;
     // Sample the actual submitted matrices, not just the CPU-side attributes.
     if(expectedCount>0&&elements===expectedCount*16&&data instanceof Float32Array&&system.activeCount===expectedCount){
       const dim=debug.canvasSize;
       for(const i of [0,Math.floor(expectedCount/2),expectedCount-1]){
         const p=system.particles[system.activeIndices[i]];
         const scale=Math.fround(p.state==='fading'?1:(p.renderScale??1));
         const x=Math.fround(Math.floor(p.x)+0.5-dim.width/2);
         const y=Math.fround(dim.height/2-Math.floor(p.y)-0.5);
         const k=start+i*16;
         const expected=[scale,0,0,0,0,scale,0,0,0,0,1,0,x,y,0,1];
         matrixChecks++;
         if(expected.some((v,j)=>v!==data[k+j]))matrixErrors++;
       }
     }
   }
   return original.apply(this,arguments);
 };
 const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
 const results=[];
 try{
   for(const n of [400,4000,400]){
     system.clearActiveParticles();
     const w=40,h=n/w,dim=debug.canvasSize;
     if(h>=dim.height)throw Error('fixture exceeds simulation canvas '+JSON.stringify(dim));
     const map={width:w,height:h,isAnimated:false,particles:Array.from({length:n},(_,i)=>({localX:i%w,localY:Math.floor(i/w),color:i%2?'#aabbcc':'#ccaa99',alpha:1,material:'rock',variant:'default'}))};
     system.spawnFromMaterialMap(10,5,map,settings,'render-profile-'+n,false);
     for(let i=0;i<12;i++)await frame();
     if(system.activeCount!==n)throw Error('fixture count '+system.activeCount+' expected '+n);
     const staticUploads=[];
     for(let i=0;i<10;i++){bytes=0;calls=0;await frame();staticUploads.push(bytes);}
     if(staticUploads.some(v=>v!==0))throw Error('unchanged particles uploaded '+JSON.stringify(staticUploads));
     const timings=[],uploads=[],counts=[],draws=[];
     expectedCount=n;matrixChecks=0;matrixErrors=0;
     let prev=await frame();
     for(let i=0;i<30;i++){
       const p=system.particles[system.activeIndices[0]];
       p.x=p.tx=10+(i%2)*2;
       bytes=0;calls=0;instanceCounts=[];
       const now=await frame();
       timings.push(now-prev);prev=now;uploads.push(bytes);counts.push(calls);draws.push(instanceCounts.includes(n));
       if(system.activeCount!==n)throw Error('fixture expired');
     }
     const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
     if(matrixChecks<75||matrixErrors!==0)throw Error('matrix upload parity '+JSON.stringify({matrixChecks,matrixErrors,n}));
     expectedCount=0;
     if(draws.filter(Boolean).length<25)throw Error('missing actual instanced draw '+n);
     if(median(uploads)>n*64+4096)throw Error('upload exceeds active prefix '+median(uploads));
     results.push({n,staticUploadBytes:Math.max(...staticUploads),matrixChecks,matrixErrors,drawFrames:draws.filter(Boolean).length,capacity:system.maxParticles,dimensions:dim,frames:30,medianUploadBytes:median(uploads),medianUploadCalls:median(counts),medianFrameMs:median(timings),p95FrameMs:[...timings].sort((a,b)=>a-b)[28]});
   }
   system.clearActiveParticles();
   for(let i=0;i<6;i++)await frame();
   bytes=0;calls=0;instanceCounts=[];await frame();
   if(bytes!==0||instanceCounts.length!==0||system.activeCount!==0)throw Error('idle renderer still draws or uploads');
   const idle={bytes,calls};
   // Revive the previously invisible circle and effect layers after idle.
   const dim=debug.canvasSize;
   let circle;
   for(let i=0;i<3;i++){
     const x=dim.width/2+i*4,y=dim.height/2;
     circle=system.particles[system.spawn(x,y,x,y,'#ffffff',1,'rock','default','circle',settings)];
     circle.state='sustain';circle.timer=60000;
   }
   const effect=system.spawnEffect('shock_ring',dim.width/2,dim.height/2,'#ffffff',{effectIntensity:1,effectLifetime:5});
   if(!effect)throw Error('effect fixture missing');
   const reactivation=[];
   for(let i=0;i<15;i++){
     instanceCounts=[];bytes=0;calls=0;await frame();
     reactivation.push({draws:instanceCounts.slice(),bytes,calls,active:system.activeCount,shape:circle.shape,state:circle.state,alpha:circle.alpha,effects:system.reactionEffects.length});
     if(instanceCounts.includes(3)&&bytes>0&&bytes<=3*80+effect.particles.length*32+4096&&system.reactionEffects.length>0)break;
   }
   if(!instanceCounts.includes(3)||bytes<=0||!system.reactionEffects.length||bytes>3*80+effect.particles.length*32+4096)throw Error('circle/effect reactivation failed '+JSON.stringify(reactivation));
   return JSON.stringify({preference:debug.settings.r3fPreferWebGPU,gpuExposed:'gpu' in navigator,results,idle,reactivated:{circleDraw:instanceCounts.includes(3),effectPoints:effect.particles.length,bytes,calls}});
 }finally{proto.bufferSubData=original;proto.drawElementsInstanced=draw;system.clearActiveParticles();}
})()`,true));
console.log('Uncaught browser exceptions:',exceptions.length);
if(exceptions.length){console.log(exceptions.slice(0,4));process.exitCode=1;}
}catch(e){console.log('SMOKE FAILURE',String(e));process.exitCode=1;}
finally{ws?.close();chrome?.kill();server?.kill();await pause(600);await fs.rm(profile,{force:true,recursive:true,maxRetries:2,retryDelay:200});}
