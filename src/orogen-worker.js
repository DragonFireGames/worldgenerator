import Delaunator from "https://cdn.jsdelivr.net/npm/delaunator@5.0.1/+esm";
import { setDelaunator } from "../vendor/world-orogen/js/sphere-mesh.js";
import { buildSimMesh, meshFromArrays } from "../vendor/world-orogen/v2/js/core/sim-mesh.js";
import { PackedFrame, packFrame } from "../vendor/world-orogen/v2/js/tectonics/frame-pack.js";
import { locate } from "../vendor/world-orogen/v2/js/core/mesh-locate.js";
import { createPhase } from "../vendor/world-orogen/v2/js/app/phases/phase8a-terrain.js";

globalThis.__OROGEN_DISABLE_NESTED_WORKERS = true;
setDelaunator(Delaunator);

let phase = null, simMesh = null, building = false, renderToken = 0, activeSeed = 0;
const PI = Math.PI, TAU = PI * 2;
const SIM_QUALITY = new Set([20000, 40000, 80000]);
const TERRAIN_QUALITY = new Set([160000, 640000, 2500000]);
function hashSeed(value) {
 let h=2166136261;
 for(const ch of String(value)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}
 return (h>>>0)%2147483646+1;
}
function colourForPlate(id) {
 if(id<0)return [8,27,52];
 let h=((id+1)*0.618033988749895)%1,s=.56,v=.88;
 const i=Math.floor(h*6),f=h*6-i,p=v*(1-s),q=v*(1-f*s),t=v*(1-(1-f)*s);
 const c=[[v,t,p],[q,v,p],[p,v,t],[p,q,v],[t,p,v],[v,p,q]][i%6];
 return c.map(x=>Math.round(x*255));
}
function plateRaster(frame,width,height) {
 const n=width*height,out=new Uint8Array(n*4),cells=new Int32Array(3),weights=new Float32Array(3),owner=frame.owner;
 for(let y=0;y<height;y++){
  const lat=PI/2-(y+.5)/height*PI,cl=Math.cos(lat),z=Math.sin(lat);
  for(let x=0;x<width;x++){
   const lon=(x+.5)/width*TAU-PI,dx=cl*Math.cos(lon),dy=cl*Math.sin(lon);
   locate(simMesh,dx,dy,z,cells,weights);
   let selected=0;if(weights[1]>weights[selected])selected=1;if(weights[2]>weights[selected])selected=2;
   const colour=colourForPlate(owner[cells[selected]]),k=(y*width+x)*4;
   out[k]=colour[0];out[k+1]=colour[1];out[k+2]=colour[2];out[k+3]=255;
  }
 }
 return out;
}
async function rasterize(mesh,rgb,width,height,token) {
 const output=new Uint8Array(width*height*4),cells=new Int32Array(3),weights=new Float32Array(3);
 for(let y=0;y<height;y++){
  if(token!==renderToken)return null;
  const lat=PI/2-(y+.5)/height*PI,cl=Math.cos(lat),z=Math.sin(lat),row=y*width*4;
  for(let x=0;x<width;x++){
   const lon=(x+.5)/width*TAU-PI,dx=cl*Math.cos(lon),dy=cl*Math.sin(lon);
   locate(mesh,dx,dy,z,cells,weights);
   const a=cells[0]*3,b=cells[1]*3,c=cells[2]*3,k=row+x*4;
   output[k]=Math.min(255,Math.round(rgb[a]*weights[0]+rgb[b]*weights[1]+rgb[c]*weights[2]));
   output[k+1]=Math.min(255,Math.round(rgb[a+1]*weights[0]+rgb[b+1]*weights[1]+rgb[c+1]*weights[2]));
   output[k+2]=Math.min(255,Math.round(rgb[a+2]*weights[0]+rgb[b+2]*weights[1]+rgb[c+2]*weights[2]));
   output[k+3]=255;
  }
  if((y&15)===15){postMessage({type:"render-progress",progress:(y+1)/height});await new Promise(resolve=>setTimeout(resolve,0));}
 }
 return token===renderToken?output:null;
}
function reportProgress(message){postMessage({type:"progress",message});}
async function build(data) {
 if(building)throw new Error("A tectonic history is already building.");
 building=true;phase=null;renderToken++;activeSeed=hashSeed(data.seed);
 const simCells=SIM_QUALITY.has(Number(data.simCells))?Number(data.simCells):20000;
 const terrainCells=TERRAIN_QUALITY.has(Number(data.terrainCells))?Number(data.terrainCells):160000;
 try {
  reportProgress("Building spherical simulation mesh…");
  simMesh=buildSimMesh(simCells,12345);
  const current=await createPhase(simMesh,activeSeed,{scene:"cycle",cells:terrainCells},{
   progress:reportProgress,
   onFrame(frame,index){
    reportProgress("Tectonic history · "+Math.round(frame.time)+" Myr");
    if(index===0||index%20===0){
     try{const pixels=plateRaster(frame,512,256);postMessage({type:"preview",width:512,height:256,pixels,time:frame.time},[pixels.buffer]);}catch(error){postMessage({type:"warning",message:"Plate preview failed: "+error.message});}
    }
   }
  });
  phase=current;
  const layers=current.layers.map(layer=>layer.label);
  if(!layers.includes("Plates"))layers.push("Plates");
  postMessage({type:"ready",maxTime:current.maxTime,timeStep:current.timeStep,initialTime:current.initialTime,layers,simCells,terrainCells,summary:current.summary,restored:false});
 } finally {building=false;}
}
async function restore(data) {
 if(building)throw new Error("A tectonic history is already building.");
 building=true;phase=null;renderToken++;activeSeed=hashSeed(data.seed);
 try {
  const saved=data.history;
  if(!saved?.mesh||!Array.isArray(saved.frames)||!saved.frames.length)throw new Error("The saved tectonic history is incomplete.");
  const simCells=Number(saved.mesh.numCells)||Number(data.simCells)||20000;
  const terrainCells=TERRAIN_QUALITY.has(Number(data.terrainCells))?Number(data.terrainCells):160000;
  reportProgress("Restoring saved tectonic frames…");
  simMesh=meshFromArrays(saved.mesh);
  const frames=saved.frames.map(frame=>new PackedFrame(frame));
  const current=await createPhase(simMesh,activeSeed,{
   scene:"cycle",cells:terrainCells,historyFrames:frames,historySteps:saved.steps
  },{progress:reportProgress});
  phase=current;
  const layers=current.layers.map(layer=>layer.label);
  if(!layers.includes("Plates"))layers.push("Plates");
  postMessage({type:"ready",maxTime:current.maxTime,timeStep:current.timeStep,initialTime:current.initialTime,layers,simCells,terrainCells,summary:current.summary,restored:true});
 } finally {building=false;}
}
function historySnapshot() {
 if(!phase?.historyFrames?.length||!simMesh)throw new Error("There is no completed tectonic history to save.");
 const frames=phase.historyFrames.map(frame=>{
  const packed=frame._packed
   ? {meta:Object.fromEntries(Object.keys(frame).map(key=>[key,frame[key]])),fields:frame._packed}
   : packFrame(frame).packed;
  return structuredClone(packed);
 });
 const mesh={numCells:simMesh.numCells,xyz:simMesh.xyz.slice(),adjOffset:simMesh.adjOffset.slice(),adjList:simMesh.adjList.slice()};
 const data={mesh,frames,steps:phase.historySteps||0,maxTime:phase.maxTime,timeStep:phase.timeStep,initialTime:phase.initialTime};
 const transfers=new Set();
 const visit=value=>{
  if(!value||typeof value!=="object")return;
  if(ArrayBuffer.isView(value)){transfers.add(value.buffer);return;}
  if(value instanceof ArrayBuffer){transfers.add(value);return;}
  for(const child of Object.values(value))visit(child);
 };
 visit(data);
 return {data,transfer:[...transfers]};
}
async function render(data) {
 if(!phase)throw new Error("Build the tectonic history first.");
 const token=++renderToken,width=Math.max(512,Math.min(4096,Number(data.width)||2048)),height=Math.max(256,Math.floor(width/2)),time=Math.max(0,Math.min(phase.maxTime,Number(data.time)||0)),layerName=String(data.layer||"Terrain");
 const frame=phase.frameAt(time);if(!frame)throw new Error("No recorded frame at "+time+" Myr.");
 if(layerName==="Plates"){
  const pixels=plateRaster(frame,width,height);
  if(token!==renderToken)return;
  postMessage({type:data.requestId?"surface-render":"surface",requestId:data.requestId,width,height,pixels,time,layer:layerName},[pixels.buffer]);return;
 }
 const layer=phase.layers.find(item=>item.label===layerName);
 if(!layer)throw new Error("Unknown Orogen view layer: "+layerName);
 reportProgress("Preparing "+layerName+" at "+Math.round(time)+" Myr…");
 await phase.prepare(frame,layer);
 if(token!==renderToken)return;
 const mesh=phase.displayMesh,rgb=new Uint8Array(mesh.numCells*3);
 layer.paint(frame,rgb);
 reportProgress("Projecting "+layerName+" onto the globe…");
 const pixels=await rasterize(mesh,rgb,width,height,token);
 if(!pixels||token!==renderToken)return;
 postMessage({type:data.requestId?"surface-render":"surface",requestId:data.requestId,width,height,pixels,time,layer:layerName},[pixels.buffer]);
}
async function exportHeightmap(data) {
 if(!phase)throw new Error("Build the tectonic history first.");
 const token=++renderToken,width=Math.max(512,Math.min(4096,Number(data.width)||2048)),height=Math.max(256,Math.floor(width/2));
 const time=Math.max(0,Math.min(phase.maxTime,Number(data.time)||0)),frame=phase.frameAt(time);
 if(!frame)throw new Error("No recorded frame at "+time+" Myr.");
 const terrainLayer=phase.layers.find(item=>item.label==="Terrain");
 if(!terrainLayer)throw new Error("The tectonic history has no terrain layer.");
 reportProgress("Sampling evolved terrain at "+Math.round(time)+" Myr…");
 await phase.prepare(frame,terrainLayer);
 if(token!==renderToken){postMessage({type:"heightmap-cancelled",requestId:data.requestId});return;}
 const heightKm=phase.heightmap(frame,width,height);
 if(token!==renderToken){postMessage({type:"heightmap-cancelled",requestId:data.requestId});return;}
 postMessage({type:"heightmap",requestId:data.requestId,width,height,time,heightKm},[heightKm.buffer]);
}
self.onmessage=async event=>{
 const data=event.data||{};
 try{
  if(data.type==="build"){await build(data);}
  else if(data.type==="restore"){await restore(data);}
  else if(data.type==="snapshot"){
   try{const saved=historySnapshot();postMessage({type:"history-snapshot",requestId:data.requestId,history:saved.data},saved.transfer);}
   catch(error){postMessage({type:"history-snapshot-error",requestId:data.requestId,message:error?.message||String(error)});}
  }
  else if(data.type==="render"){await render(data);}
  else if(data.type==="heightmap"){await exportHeightmap(data);}
  else if(data.type==="cancel"){renderToken++;if(building)close();}
 }catch(error){
  if(data.type==="heightmap")postMessage({type:"heightmap-error",requestId:data.requestId,message:error&&error.message?error.message:String(error)});
  else if(data.type==="render"&&data.requestId)postMessage({type:"surface-render-error",requestId:data.requestId,message:error&&error.message?error.message:String(error)});
  else postMessage({type:"error",message:error&&error.message?error.message:String(error),stack:error&&error.stack?String(error.stack):""});
 }
};
