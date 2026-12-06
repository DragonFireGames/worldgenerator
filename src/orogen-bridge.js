/* Thin main-thread bridge for the vendored World Orogen history worker. */
(function(){
 "use strict";
 let worker=null,ready=false,listener=null,requestId=0;
 let nextHeightmapId=0;
 const heightmapJobs=new Map();
 function stop(){
  if(worker){worker.terminate();worker=null;}
  ready=false;listener=null;requestId++;
  for(const job of heightmapJobs.values())job.reject(new DOMException("Tectonic history stopped","AbortError"));
  heightmapJobs.clear();
 }
 function start(options,onEvent){
  stop();
  if(typeof Worker==="undefined")return Promise.reject(new Error("Web Workers are unavailable."));
  worker=new Worker(new URL("./orogen-worker.js",import.meta.url),{type:"module"});
  listener=typeof onEvent==="function"?onEvent:()=>{};
  const current=++requestId;
  return new Promise((resolve,reject)=>{
   let settled=false;
   worker.onmessage=({data})=>{
    if(current!==requestId)return;
    if(data.type==="heightmap"||data.type==="heightmap-cancelled"||data.type==="heightmap-error"){
     const job=heightmapJobs.get(data.requestId);
     if(job){
      heightmapJobs.delete(data.requestId);
      if(data.type==="heightmap")job.resolve(data);
      else if(data.type==="heightmap-cancelled")job.resolve(null);
      else job.reject(new Error(data.message||"Could not export tectonic terrain."));
     }
     return;
    }
    if(data.type==="ready"){ready=true;settled=true;resolve(data);}
    else if(data.type==="error"){listener(data);if(!settled){settled=true;reject(new Error(data.message||"Tectonic history failed."));}}
    listener(data);
   };
   worker.onerror=event=>{
    if(current!==requestId)return;
    const error=new Error(event.message||"Tectonic history worker failed.");
    listener({type:"error",message:error.message});
    ready=false;
    for(const job of heightmapJobs.values())job.reject(error);
    heightmapJobs.clear();
    if(worker){worker.terminate();worker=null;}
    if(!settled){settled=true;reject(error);}
   };
   worker.postMessage({type:"build",...(options||{})});
  });
 }
 function render(options){
  if(!worker||!ready)throw new Error("The tectonic history is not ready.");
  worker.postMessage({type:"render",...(options||{})});
 }
 function heightmap(options){
  if(!worker||!ready)return Promise.reject(new Error("The tectonic history is not ready."));
  const id=++nextHeightmapId;
  return new Promise((resolve,reject)=>{
   heightmapJobs.set(id,{resolve,reject});
   worker.postMessage({type:"heightmap",requestId:id,...(options||{})});
  });
 }
 function isReady(){return ready;}
 globalThis.WorldOrogenBridge=Object.freeze({start,render,heightmap,stop,isReady});
 globalThis.dispatchEvent(new Event("world-orogen-ready"));
})();
