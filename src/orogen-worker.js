import Delaunator from "https://cdn.jsdelivr.net/npm/delaunator@5.0.1/+esm";
import { setDelaunator } from "../vendor/world-orogen/js/sphere-mesh.js";
import { buildSimMesh, meshFromArrays, setPlanetRadiusKm } from "../vendor/world-orogen/v2/js/core/sim-mesh.js";
import { setTectonicPlanetRadiusKm } from "../vendor/world-orogen/v2/js/tectonics/config.js";
import { PackedFrame, packFrame } from "../vendor/world-orogen/v2/js/tectonics/frame-pack.js";
import { locate } from "../vendor/world-orogen/v2/js/core/mesh-locate.js";
import { createPhase } from "../vendor/world-orogen/v2/js/app/phases/phase8a-terrain.js";
import { CrustType } from "../vendor/world-orogen/v2/js/tectonics/model/crust.js";
import { archivePaleoclimateFrame } from "./paleoclimate.js";

globalThis.__OROGEN_DISABLE_NESTED_WORKERS = true;
setDelaunator(Delaunator);

let phase = null, simMesh = null, building = false, renderToken = 0, activeSeed = 0;
let climateFrames = [], previewFrames = [], liveSatelliteFrames = new Map(), archivedViews = {}, activeInitialConditions = null;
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
async function rasterize(mesh,rgb,width,height,token,notify=true) {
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
  if((y&15)===15){if(notify)postMessage({type:"render-progress",progress:(y+1)/height});await new Promise(resolve=>setTimeout(resolve,0));}
 }
 return token===renderToken?output:null;
}
function reportProgress(message){postMessage({type:"progress",message});}
async function encodeArchivePixels(pixels,time,canvas,context,canEncode){
 const entry={time,width:512,height:256};
 if(canEncode){
  const image=context.createImageData(512,256);image.data.set(pixels);context.putImageData(image,0,0);
  try{entry.blob=await canvas.convertToBlob({type:"image/webp",quality:.86});}
  catch{entry.pixels=pixels;}
 }else entry.pixels=pixels;
 return entry;
}
function selectArchiveFrames(frames,intervalMyr=10){
 const selected=[];
 let lastTime=-Infinity;
 for(const frame of frames||[]){
  const time=Number(frame?.time);
  if(!Number.isFinite(time))throw new Error("An archived geological frame has no valid timestamp.");
  if(!selected.length||time-lastTime>=intervalMyr-1e-6){
   selected.push(frame);
   lastTime=time;
  }
 }
 return selected;
}
async function buildSatelliteArchive(frames=phase?.historyFrames||[],options={}){
 previewFrames=[];
 frames=selectArchiveFrames(frames,10);
 const showPreview=options.showPreview!==false;
 const satelliteLayer=phase?.layers?.find(layer=>layer.label==="Satellite");
 const satelliteMesh=phase?.displayMesh;
 if(!satelliteLayer||typeof satelliteLayer.paint!=="function")throw new Error("Orogen's geological phase does not expose its native Satellite renderer.");
 if(!satelliteMesh?.numCells)throw new Error("Orogen's Satellite renderer has no display mesh.");
 const canvas=typeof OffscreenCanvas!=="undefined"?new OffscreenCanvas(512,256):null;
 const context=canvas?.getContext("2d",{alpha:false})||null;
 const canEncode=Boolean(context&&typeof canvas.convertToBlob==="function");
 const token=renderToken,total=frames.length;
 for(let index=0;index<total;index++){
  const frame=frames[index];
  await phase.prepare(frame,satelliteLayer);
  if(token!==renderToken)throw new Error("Satellite archive generation was cancelled.");
  const satelliteRgb=new Uint8Array(satelliteMesh.numCells*3);
  satelliteLayer.paint(frame,satelliteRgb);
  const satellitePixels=await rasterize(satelliteMesh,satelliteRgb,512,256,token,false);
  if(!satellitePixels||token!==renderToken)throw new Error("Satellite archive generation was cancelled.");
  // Both the planet preview and stored historical frame use Orogen's native
  // Satellite layer rather than the lightweight live-preview rasterizer.
  if(showPreview){
   const previewPixels=satellitePixels.slice();
   postMessage({
    type:"preview",phase:"archive",index,total,
    width:512,height:256,pixels:previewPixels,time:Number(frame.time)||0,layer:"Satellite"
   },[previewPixels.buffer]);
  }
  previewFrames.push(await encodeArchivePixels(satellitePixels,Number(frame.time)||0,canvas,context,canEncode));
  if(index%5===0){
   reportProgress((showPreview?"Archiving Orogen Satellite frames · ":"Updating saved Orogen Satellite archive · ")+Math.round((index+1)/Math.max(1,total)*100)+"%");
   await new Promise(resolve=>setTimeout(resolve,0));
  }
 }
}
async function buildViewArchives(){
 archivedViews={terrain:[],plates:[]};
 const canvas=typeof OffscreenCanvas!=="undefined"?new OffscreenCanvas(512,256):null;
 const context=canvas?.getContext("2d",{alpha:false})||null;
 const canEncode=Boolean(context&&typeof canvas.convertToBlob==="function");
 const frames=selectArchiveFrames(phase?.historyFrames||[],10);
 const terrainLayer=phase.layers.find(layer=>layer.label==="Terrain");
 if(!terrainLayer)throw new Error("The geological history has no terrain view to archive.");
 await buildSatelliteArchive(frames);
 const token=renderToken;
 for(let index=0;index<frames.length;index++){
  const frame=frames[index];
  // Terrain and plate archives already use Orogen's own layer data and raster paths.
  await phase.prepare(frame,terrainLayer);
  if(token!==renderToken)throw new Error("View archive generation was cancelled.");
  const terrainMesh=phase.displayMesh,terrainRgb=new Uint8Array(terrainMesh.numCells*3);
  terrainLayer.paint(frame,terrainRgb);
  const terrainPixels=await rasterize(terrainMesh,terrainRgb,512,256,token,false);
  if(!terrainPixels)throw new Error("Terrain view archive generation was cancelled.");
  archivedViews.terrain.push(await encodeArchivePixels(terrainPixels,Number(frame.time)||0,canvas,context,canEncode));
  const platePixels=plateRaster(frame,512,256);
  archivedViews.plates.push(await encodeArchivePixels(platePixels,Number(frame.time)||0,canvas,context,canEncode));
  if(index%5===0){
   reportProgress("Archiving geological views · "+Math.round((index+1)/Math.max(1,frames.length)*100)+"%");
   await new Promise(resolve=>setTimeout(resolve,0));
  }
 }
 liveSatelliteFrames.clear();
}
function satelliteRaster(frame,width,height,climate=null) {
 const n=width*height,out=new Uint8Array(n*4),cells=new Int32Array(3),weights=new Float32Array(3);
 const type=frame.type,formedAt=frame.formedAt,thick=frame.thickKm,oro=frame.oroWork;
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 for(let y=0;y<height;y++){
  const lat=PI/2-(y+.5)/height*PI,cl=Math.cos(lat),z=Math.sin(lat),absLat=Math.abs(lat*180/PI);
  for(let x=0;x<width;x++){
   const lon=(x+.5)/width*TAU-PI,dx=cl*Math.cos(lon),dy=cl*Math.sin(lon);
   locate(simMesh,dx,dy,z,cells,weights);
   let selected=weights[1]>weights[0]?1:0;if(weights[2]>weights[selected])selected=2;
   const cell=cells[selected],crust=type[cell],k=(y*width+x)*4;
   const age=formedAt?Math.max(0,frame.time-formedAt[cell]):0;
   const thickness=thick?Math.max(0,thick[cell]):0;
   const mountain=oro?Math.max(0,oro[cell]):0;
   const temperature=climate?.temperatureDeciK?climate.temperatureDeciK[cell]/10:288-24*Math.sin(lat)**2;
   const rain=climate?.precipitationMmYr?climate.precipitationMmYr[cell]:Math.max(0,260+1760*Math.cos(lat)**2);
   const ice=climate?.icePotential?climate.icePotential[cell]>0:temperature<273.15;
   let r=0,g=0,b=0;
   if(crust===CrustType.OCEAN){
    const depth=clamp(age/350,0,1);
    r=8+5*depth;g=43+19*depth;b=88+43*depth;
   }else{
    const relief=thickness*.035+mountain*.0015;
    if(ice||absLat>78){r=190;g=198;b=195;}
    else if(relief>2.2){const a=clamp((relief-2.2)/4,0,1);r=116+70*a;g=111+67*a;b=100+62*a;}
    else if(rain<220){r=174;g=143;b=93;}
    else if(temperature>291&&rain>1350){r=39;g=105;b=58;}
    else if(rain>850&&temperature>276){r=61;g=125;b=70;}
    else if(rain>430){r=117;g=133;b=75;}
    else if(absLat>45){r=117;g=119;b=91;}
    else{r=153;g=132;b=94;}
    if(crust===CrustType.CRATON){r*=.96;g*=.94;b*=.88;}
   }
   const texture=.93+.07*Math.sin(lon*37+Math.sin(lat*19))*Math.cos(lat*31-lon*7);
   const shade=clamp(.88+.12*Math.sin(lon+1.1)*Math.cos(lat-.5)+Math.min(.08,mountain*.00008),.68,1.03)*texture;
   out[k]=clamp(r*shade,0,255);out[k+1]=clamp(g*shade,0,255);out[k+2]=clamp(b*shade,0,255);out[k+3]=255;
  }
 }
 return out;
}
async function build(data) {
 if(building)throw new Error("A tectonic history is already building.");
 building=true;phase=null;renderToken++;activeSeed=hashSeed(data.seed);
 climateFrames=[];previewFrames=[];liveSatelliteFrames=new Map();archivedViews={};activeInitialConditions=data.initialConditions||{};
 const durationMyr=Math.max(100,Math.min(5000,Number(data.durationMyr)||1200));
 const simCells=SIM_QUALITY.has(Number(data.simCells))?Number(data.simCells):20000;
 const terrainCells=TERRAIN_QUALITY.has(Number(data.terrainCells))?Number(data.terrainCells):160000;
 try {
  reportProgress("Building spherical simulation mesh…");
  const radiusKm=Number(activeInitialConditions?.body?.radiusKm)||6371;
  setPlanetRadiusKm(radiusKm);setTectonicPlanetRadiusKm(radiusKm);
  simMesh=buildSimMesh(simCells,12345);
  const climateForcing=activeInitialConditions.climate||{};
  const current=await createPhase(simMesh,activeSeed,{scene:"cycle",cells:terrainCells,lengthMyr:durationMyr,initialConditions:activeInitialConditions.tectonics||{}},{
   progress:reportProgress,
   onFrame(frame,index){
    reportProgress("Tectonic history · "+Math.round(frame.time)+" Myr");
    try{climateFrames.push(archivePaleoclimateFrame(frame,simMesh,climateForcing));}
    catch(error){postMessage({type:"warning",message:"Paleoclimate archive failed at "+Math.round(frame.time)+" Myr: "+error.message});}
    if(index===0||index%5===0){
     try{
      const pixels=satelliteRaster(frame,512,256,climateFrames.at(-1)),display=pixels.slice();
      liveSatelliteFrames.set(index,pixels);
      postMessage({type:"preview",width:512,height:256,pixels:display,time:frame.time,layer:"Satellite"},[display.buffer]);
     }catch(error){postMessage({type:"warning",message:"Satellite preview failed: "+error.message});}
    }
   }
  });
  phase=current;
  reportProgress("Archiving satellite, terrain and plate views…");
  await buildViewArchives();
  const layers=current.layers.map(layer=>layer.label);
  if(!layers.includes("Plates"))layers.push("Plates");
  postMessage({type:"ready",maxTime:current.maxTime,timeStep:current.timeStep,initialTime:current.initialTime,layers,simCells,terrainCells,summary:current.summary,restored:false});
 } finally {building=false;}
}
async function restore(data) {
 if(building)throw new Error("A tectonic history is already building.");
 building=true;phase=null;renderToken++;activeSeed=hashSeed(data.seed);
 climateFrames=[];previewFrames=[];liveSatelliteFrames=new Map();archivedViews={};activeInitialConditions=data.history?.initialConditions||null;
 try {
  const saved=data.history;
  if(!saved?.mesh||!Array.isArray(saved.frames)||!saved.frames.length)throw new Error("The saved tectonic history is incomplete.");
  const radiusKm=Number(saved.initialConditions?.body?.radiusKm)||6371;
  setPlanetRadiusKm(radiusKm);setTectonicPlanetRadiusKm(radiusKm);
  const simCells=Number(saved.mesh.numCells)||Number(data.simCells)||20000;
  const terrainCells=TERRAIN_QUALITY.has(Number(data.terrainCells))?Number(data.terrainCells):160000;
  reportProgress("Restoring saved tectonic frames…");
  simMesh=meshFromArrays(saved.mesh);
  const frames=saved.frames.map(frame=>new PackedFrame(frame));
  climateFrames=saved.climate?.frames||[];
  previewFrames=saved.satellite?.frames||[];
  archivedViews=saved.views||{};
  let archivedViewsDecimated=false;
  for(const layerName of Object.keys(archivedViews)){
   const existingFrames=archivedViews[layerName];
   if(!Array.isArray(existingFrames))continue;
   const sampledFrames=selectArchiveFrames(existingFrames,10);
   if(sampledFrames.length!==existingFrames.length)archivedViewsDecimated=true;
   archivedViews[layerName]=sampledFrames;
  }
  const current=await createPhase(simMesh,activeSeed,{
   scene:"cycle",cells:terrainCells,lengthMyr:saved.maxTime,
   initialConditions:saved.initialConditions?.tectonics||{},
   historyFrames:frames,historySteps:saved.steps
  },{progress:reportProgress});
  phase=current;
  const satelliteRebuilt=saved.satellite?.renderer!=="orogen-phase-satellite-v2"||Number(saved.satellite?.intervalMyr)!==10;
  if(satelliteRebuilt){
   reportProgress("Rebuilding 10-million-year Orogen Satellite archive…");
   await buildSatelliteArchive(current.historyFrames,{showPreview:false});
  }
  const archivesUpdated=satelliteRebuilt||archivedViewsDecimated;
  const layers=current.layers.map(layer=>layer.label);
  if(!layers.includes("Plates"))layers.push("Plates");
  postMessage({type:"ready",maxTime:current.maxTime,timeStep:current.timeStep,initialTime:current.initialTime,layers,simCells,terrainCells,summary:current.summary,restored:true,satelliteRebuilt,archivesUpdated});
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
 const data={
  mesh,frames,steps:phase.historySteps||0,maxTime:phase.maxTime,timeStep:phase.timeStep,initialTime:phase.initialTime,
  initialConditions:activeInitialConditions,
  events:phase.historyFrames.at(-1)?.events||[],
  climate:{
   formatVersion:1,model:"latitudinal-energy-balance-proxy-v1",
   grid:{kind:"tectonic-simulation-mesh",cells:simMesh.numCells},
   units:{temperature:"0.1 K",precipitation:"mm/year",icePotential:"boolean",weatheringPotential:"0–255"},
   forcing:activeInitialConditions?.climate||{},frames:climateFrames
  },
  archiveIntervalMyr:10,
  satellite:{
   formatVersion:2,renderer:"orogen-phase-satellite-v2",intervalMyr:10,projection:"equirectangular",width:512,height:256,
   frames:previewFrames.map(frame=>frame.blob
    ? {time:frame.time,width:frame.width,height:frame.height,blob:frame.blob}
    : {time:frame.time,width:frame.width,height:frame.height,pixels:frame.pixels.slice()})
  },
  views:Object.fromEntries(Object.entries(archivedViews).map(([layer,frames])=>[layer,frames.map(frame=>frame.blob
   ? {time:frame.time,width:frame.width,height:frame.height,blob:frame.blob}
   : {time:frame.time,width:frame.width,height:frame.height,pixels:frame.pixels.slice()})]))
 };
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
async function decodeSatelliteFrame(frame){
 if(frame.pixels)return frame.pixels.slice();
 if(!frame.blob||typeof createImageBitmap!=="function"||typeof OffscreenCanvas==="undefined")throw new Error("Saved satellite frame cannot be decoded in this worker.");
 const bitmap=await createImageBitmap(frame.blob);
 try{
  const canvas=new OffscreenCanvas(frame.width,frame.height),context=canvas.getContext("2d",{willReadFrequently:true});
  context.drawImage(bitmap,0,0,frame.width,frame.height);
  return new Uint8Array(context.getImageData(0,0,frame.width,frame.height).data);
 }finally{bitmap.close();}
}
async function render(data) {
 if(!phase)throw new Error("Build the tectonic history first.");
 const token=++renderToken,width=Math.max(512,Math.min(4096,Number(data.width)||2048)),height=Math.max(256,Math.floor(width/2)),time=Math.max(0,Math.min(phase.maxTime,Number(data.time)||0)),layerName=String(data.layer||"Terrain");
 const frame=phase.frameAt(time);if(!frame)throw new Error("No recorded frame at "+time+" Myr.");
 if(layerName==="Satellite"&&previewFrames.length){
  let selected=previewFrames[0];
  for(const item of previewFrames)if(Math.abs(item.time-time)<Math.abs(selected.time-time))selected=item;
  const pixels=await decodeSatelliteFrame(selected);
  if(token!==renderToken)return;
  postMessage({type:data.requestId?"surface-render":"surface",requestId:data.requestId,width:selected.width,height:selected.height,pixels,time:selected.time,layer:"Satellite"},[pixels.buffer]);return;
 }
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
