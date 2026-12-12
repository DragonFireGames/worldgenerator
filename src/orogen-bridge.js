/* Thin main-thread bridge for the vendored World Orogen history worker. */
(function(){
 "use strict";
 let worker=null,ready=false,listener=null,requestId=0;
 let nextHeightmapId=0,nextSnapshotId=0,nextRenderId=0;
 const heightmapJobs=new Map(),snapshotJobs=new Map(),renderJobs=new Map();
 function stop(){
  if(worker){worker.terminate();worker=null;}
  ready=false;listener=null;requestId++;
  for(const job of heightmapJobs.values())job.reject(new DOMException("Tectonic history stopped","AbortError"));
  heightmapJobs.clear();
  for(const job of snapshotJobs.values())job.reject(new DOMException("Tectonic history stopped","AbortError"));
  snapshotJobs.clear();
  for(const job of renderJobs.values())job.reject(new DOMException("Tectonic history stopped","AbortError"));
  renderJobs.clear();
 }
 function collectTransferables(value,seen=new Set(),out=new Set()){
  if(!value||typeof value!=="object"||seen.has(value))return out;
  seen.add(value);
  if(ArrayBuffer.isView(value)){
   if(value.buffer instanceof ArrayBuffer)out.add(value.buffer);
   return out;
  }
  if(value instanceof ArrayBuffer){out.add(value);return out;}
  for(const child of Object.values(value))collectTransferables(child,seen,out);
  return out;
 }
 function launch(type,options,onEvent,history=null){
  stop();
  if(typeof Worker==="undefined")return Promise.reject(new Error("Web Workers are unavailable."));
  worker=new Worker(new URL("./orogen-worker.js?v=20261212-map-view-persistence-3",import.meta.url),{type:"module"});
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
    if(data.type==="surface-render"||data.type==="surface-render-error"){
     const job=renderJobs.get(data.requestId);
     if(job){renderJobs.delete(data.requestId);if(data.type==="surface-render")job.resolve(data);else job.reject(new Error(data.message||"Could not render Orogen surface."));}
     return;
    }
    if(data.type==="history-snapshot"||data.type==="history-snapshot-error"){
     const job=snapshotJobs.get(data.requestId);
     if(job){
      snapshotJobs.delete(data.requestId);
      if(data.type==="history-snapshot")job.resolve(data.history);
      else job.reject(new Error(data.message||"Could not save tectonic history."));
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
    for(const job of snapshotJobs.values())job.reject(error);
    snapshotJobs.clear();
    for(const job of renderJobs.values())job.reject(error);
    renderJobs.clear();
    if(worker){worker.terminate();worker=null;}
    if(!settled){settled=true;reject(error);}
   };
   const message=type==="restore"?{type, ...(options||{}), history}:{type, ...(options||{})};
   if(type==="restore")worker.postMessage(message,[...collectTransferables(history)]);
   else worker.postMessage(message);
  });
 }
 function start(options,onEvent){return launch("build",options,onEvent);}
 function restore(options,history,onEvent){return launch("restore",options,onEvent,history);}
 function snapshot(){
  if(!worker||!ready)return Promise.reject(new Error("The tectonic history is not ready."));
  const id=++nextSnapshotId;
  return new Promise((resolve,reject)=>{
   snapshotJobs.set(id,{resolve,reject});
   worker.postMessage({type:"snapshot",requestId:id});
  });
 }
 function render(options){
  if(!worker||!ready)return Promise.reject(new Error("The tectonic history is not ready."));
  const id=++nextRenderId;
  return new Promise((resolve,reject)=>{
   renderJobs.set(id,{resolve,reject});
   worker.postMessage({type:"render",...(options||{}),requestId:id});
  });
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
 globalThis.WorldOrogenBridge=Object.freeze({start,restore,snapshot,render,heightmap,stop,isReady});
 globalThis.dispatchEvent(new Event("world-orogen-ready"));
})();
