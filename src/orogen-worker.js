import Delaunator from "https://cdn.jsdelivr.net/npm/delaunator@5.0.1/+esm";
import { setDelaunator } from "../vendor/world-orogen/js/sphere-mesh.js";
import { buildSimMesh, meshFromArrays, setPlanetRadiusKm } from "../vendor/world-orogen/v2/js/core/sim-mesh.js";
import { setTectonicPlanetRadiusKm } from "../vendor/world-orogen/v2/js/tectonics/config.js";
import { PackedFrame, packFrame } from "../vendor/world-orogen/v2/js/tectonics/frame-pack.js";
import { locate } from "../vendor/world-orogen/v2/js/core/mesh-locate.js";
import { createPhase, SATELLITE_CAPTURE_INTERVAL_MYR } from "../vendor/world-orogen/v2/js/app/phases/phase8a-terrain.js";
import { FinishService, DELAUNATOR_MODULE_URL } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { FRAME_FIELDS } from "../vendor/world-orogen/full/v2/js/terrain/terrain-pool.js";
import { GEO_FRAME_FIELDS, GEOLOGY_READS } from "../vendor/world-orogen/full/v2/js/tectonics/model/geology.js";
import { paintOrogenSatelliteInto } from "./orogen-satellite.js";
import { archivePaleoclimateFrame } from "./paleoclimate.js";

globalThis.__OROGEN_DISABLE_NESTED_WORKERS = true;
setDelaunator(Delaunator);

let phase = null, simMesh = null, building = false, renderToken = 0, activeSeed = 0;
let climateFrames = [], previewFrames = [], archivedViews = {}, activeInitialConditions = null;
// Each concurrent slot owns a separate FinishService worker: finish-worker keeps mutable mesh and pool state,
// so concurrent jobs must never share one service instance. Capture snapshots themselves are immutable frame records.
const SATELLITE_IMAGE_WIDTH = 2048, SATELLITE_IMAGE_HEIGHT = 1024;
const SATELLITE_HARDWARE_THREADS = Math.max(2,Number(globalThis.navigator?.hardwareConcurrency)||4);
const SATELLITE_LOW_MEMORY_DEVICE = Number(globalThis.navigator?.deviceMemory)>0&&Number(globalThis.navigator.deviceMemory)<=4;
const SATELLITE_RENDER_WORKERS = SATELLITE_HARDWARE_THREADS>=8&&!SATELLITE_LOW_MEMORY_DEVICE?2:1;
const SATELLITE_FINISH_POOL_SIZE = SATELLITE_HARDWARE_THREADS>=6&&!SATELLITE_LOW_MEMORY_DEVICE?2:1;
const SATELLITE_MAX_PENDING_FRAMES = SATELLITE_RENDER_WORKERS * 2 + 1;
const satelliteFinisherSlots = Array.from({length:SATELLITE_RENDER_WORKERS},()=>{
 const canvas=typeof OffscreenCanvas!=="undefined"?new OffscreenCanvas(SATELLITE_IMAGE_WIDTH,SATELLITE_IMAGE_HEIGHT):null;
 const context=canvas?.getContext("2d",{alpha:false})||null;
 return {
  finisher:new FinishService({delaunatorUrl:DELAUNATOR_MODULE_URL}),
  busy:false,canvas,context,canEncode:Boolean(context&&typeof canvas.convertToBlob==="function")
 };
});
const satelliteFinisherWaiters = [];
let satelliteCaptureInFlight = 0;
const satelliteCaptureCapacityWaiters = [];
let satelliteCaptureError = null;
const satelliteCaptureTasks = new Set();
let satellitePreviewPhase = "simulation", satellitePreviewTotal = 0, satelliteNextPreviewIndex = 0;
const satelliteReadyPreviews = new Map();
const SATELLITE_FINISH_CELLS = 160000;
const SATELLITE_RENDERER_ID = "orogen-finished-satellite-v1";
let satelliteArchiveCanvas = null, satelliteArchiveContext = null, satelliteArchiveCanEncode = false;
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
async function encodeArchivePixels(pixels,time,canvas,context,canEncode,width=512,height=256){
 const entry={time,width,height};
 if(canEncode){
  const image=context.createImageData(width,height);image.data.set(pixels);context.putImageData(image,0,0);
  try{entry.blob=await canvas.convertToBlob({type:"image/png"});}
  catch{entry.pixels=pixels;}
 }else entry.pixels=pixels;
 return entry;
}
function finishFramePayload(frame){
 const keys=[...new Set([...FRAME_FIELDS,...GEO_FRAME_FIELDS,...GEOLOGY_READS])];
 const payload={};
 for(const key of keys)if(frame[key]!==undefined)payload[key]=frame[key];
 if(!Array.isArray(frame.plates))throw new Error("The tectonic snapshot has no plate rotations for Orogen's finish pipeline.");
 payload.plates=frame.plates.map(plate=>plate&&{quat:plate.quat});
 return payload;
}
function finishClimateOptions(climate={}){
 const offset=Number(climate.precipitationOffset)||0;
 const tilt=Number(climate.axialTiltDeg);
 const options={
  greenhouseWm2:Number(climate.greenhouseWm2)||0,
  precipScale:Math.max(.1,Math.min(2,1+.5*offset))
 };
 if(Number.isFinite(tilt))options.tiltDeg=tilt;
 return options;
}
function beginSatellitePreviewSequence(phaseName,total){
 satellitePreviewPhase=phaseName;
 satellitePreviewTotal=total;
 satelliteNextPreviewIndex=0;
 satelliteReadyPreviews.clear();
}
// Finish workers can complete out of order; publish previews in the original geological sequence.
function publishSatellitePreview(index,pixels,time){
 satelliteReadyPreviews.set(index,{pixels,time});
 while(satelliteReadyPreviews.has(satelliteNextPreviewIndex)){
  const nextIndex=satelliteNextPreviewIndex;
  const next=satelliteReadyPreviews.get(nextIndex);
  satelliteReadyPreviews.delete(nextIndex);
  const display=next.pixels.slice();
  postMessage({type:"preview",phase:satellitePreviewPhase,index:nextIndex,total:satellitePreviewTotal,width:SATELLITE_IMAGE_WIDTH,height:SATELLITE_IMAGE_HEIGHT,pixels:display,time:next.time,layer:"Satellite"},[display.buffer]);
  satelliteNextPreviewIndex++;
 }
}
function acquireSatelliteFinisher(){
 const available=satelliteFinisherSlots.find(slot=>!slot.busy);
 if(available){available.busy=true;return Promise.resolve(available);}
 return new Promise((resolve,reject)=>satelliteFinisherWaiters.push({resolve,reject}));
}
function releaseSatelliteFinisher(slot){
 const waiter=satelliteFinisherWaiters.shift();
 if(waiter){waiter.resolve(slot);return;}
 slot.busy=false;
}
function reserveSatelliteCaptureCapacity(){
 if(satelliteCaptureError)return Promise.reject(satelliteCaptureError);
 if(satelliteCaptureInFlight<SATELLITE_MAX_PENDING_FRAMES){satelliteCaptureInFlight++;return Promise.resolve();}
 return new Promise((resolve,reject)=>satelliteCaptureCapacityWaiters.push({resolve,reject}));
}
function releaseSatelliteCaptureCapacity(){
 const waiter=satelliteCaptureCapacityWaiters.shift();
 if(waiter){waiter.resolve();return;}
 satelliteCaptureInFlight=Math.max(0,satelliteCaptureInFlight-1);
}
function failSatelliteCapturePipeline(error){
 satelliteCaptureError??=error;
 for(const waiter of satelliteCaptureCapacityWaiters.splice(0))waiter.reject(satelliteCaptureError);
}
function startSatelliteCapturePipeline(phaseName,total){
 if(satelliteCaptureTasks.size||satelliteCaptureInFlight)throw new Error("A previous Satellite capture pipeline is still active.");
 satelliteCaptureError=null;
 satelliteCaptureCapacityWaiters.length=0;
 beginSatellitePreviewSequence(phaseName,total);
}
// A small bounded queue lets tectonics run ahead without retaining an unbounded number of render jobs.
async function enqueueSatelliteCapture(frame,token){
 await reserveSatelliteCaptureCapacity();
 if(satelliteCaptureError||token!==renderToken){
  releaseSatelliteCaptureCapacity();
  throw satelliteCaptureError||new Error("Orogen generation was cancelled.");
 }
 const time=Number(frame.time)||0;
 const archiveIndex=previewFrames.length;
 previewFrames.push(null);
 let task;
 task=renderFinishedSatellite(frame,time).then(({pixels,archive})=>{
  if(token!==renderToken)throw new Error("Orogen generation was cancelled.");
  previewFrames[archiveIndex]=archive;
  publishSatellitePreview(archiveIndex,pixels,time);
 }).catch(error=>{
  failSatelliteCapturePipeline(error);
 }).finally(()=>{
  satelliteCaptureTasks.delete(task);
  releaseSatelliteCaptureCapacity();
 });
 satelliteCaptureTasks.add(task);
}
async function waitForSatelliteCaptures(token){
 await Promise.all([...satelliteCaptureTasks]);
 if(token!==renderToken)throw new Error("Orogen generation was cancelled.");
 if(satelliteCaptureError)throw satelliteCaptureError;
 if(previewFrames.some(frame=>!frame))throw new Error("Orogen did not finish every queued Satellite capture.");
}
function cancelSatelliteFinishers(message="Orogen Satellite rendering was cancelled."){
 const error=new DOMException(message,"AbortError");
 for(const waiter of satelliteFinisherWaiters.splice(0))waiter.reject(error);
 failSatelliteCapturePipeline(error);
 for(const slot of satelliteFinisherSlots)slot.finisher.cancel();
}
// Keep a slot until native painting and encoding finish; each slot has its own canvas as well as its own finisher.
async function renderFinishedSatellite(frame,time){
 const slot=await acquireSatelliteFinisher();
 try{
  const finished=await slot.finisher.finish({
   frame:finishFramePayload(frame),
   simMesh:{numCells:simMesh.numCells,xyz:simMesh.xyz,adjOffset:simMesh.adjOffset,adjList:simMesh.adjList},
   seed:activeSeed,
   cells:SATELLITE_FINISH_CELLS,
   width:SATELLITE_IMAGE_WIDTH,
   climateOptions:finishClimateOptions(activeInitialConditions?.climate||{}),
   poolSize:SATELLITE_FINISH_POOL_SIZE
  },{
   keep:true,
   onStage:stage=>reportProgress("Orogen Satellite · "+Math.round(time)+" Myr · "+stage+"…"),
   onProgress:share=>reportProgress("Orogen Satellite · "+Math.round(time)+" Myr · finishing image "+Math.round(share*100)+"%")
  });
  const image={data:new Uint8ClampedArray(SATELLITE_IMAGE_WIDTH*SATELLITE_IMAGE_HEIGHT*4)};
  await paintOrogenSatelliteInto(finished,{width:SATELLITE_IMAGE_WIDTH,image},{
   season:"year",
   budgetMs:18,
   onProgress:(share,message)=>reportProgress("Orogen Satellite · "+Math.round(time)+" Myr · "+message+" "+Math.round(share*100)+"%")
  });
  const pixels=new Uint8Array(image.data);
  const archive=await encodeArchivePixels(pixels,time,slot.canvas,slot.context,slot.canEncode,SATELLITE_IMAGE_WIDTH,SATELLITE_IMAGE_HEIGHT);
  return {pixels,archive};
 }finally{
  releaseSatelliteFinisher(slot);
 }
}
function selectArchiveFrames(frames,intervalMyr=SATELLITE_CAPTURE_INTERVAL_MYR){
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
async function rebuildSatelliteArchive(frames=phase?.historyFrames||[],options={}){
 frames=selectArchiveFrames(frames,SATELLITE_CAPTURE_INTERVAL_MYR);
 previewFrames=Array(frames.length).fill(null);
 const showPreview=options.showPreview!==false;
 const token=renderToken,total=frames.length;
 beginSatellitePreviewSequence("archive",total);
 let nextIndex=0,firstError=null;
 async function renderNext(){
  while(!firstError){
   const index=nextIndex++;
   if(index>=total)return;
   const frame=frames[index],time=Number(frame.time)||0;
   try{
    const {pixels,archive}=await renderFinishedSatellite(frame,time);
    if(token!==renderToken)throw new Error("Satellite archive generation was cancelled.");
    previewFrames[index]=archive;
    if(showPreview)publishSatellitePreview(index,pixels,time);
    if(index%5===0){
     reportProgress((showPreview?"Rebuilding Orogen Satellite archive · ":"Updating saved Orogen Satellite archive · ")+Math.round((index+1)/Math.max(1,total)*100)+"%");
    }
   }catch(error){
    firstError??=error;
    throw error;
   }
  }
 }
 const workers=Array.from({length:Math.min(SATELLITE_RENDER_WORKERS,total)},()=>renderNext());
 const results=await Promise.allSettled(workers);
 const failed=results.find(result=>result.status==="rejected");
 if(failed)throw failed.reason;
 if(token!==renderToken)throw new Error("Satellite archive generation was cancelled.");
 if(previewFrames.some(frame=>!frame))throw new Error("Orogen did not finish every rebuilt Satellite frame.");
}
async function buildViewArchives(token=renderToken){
 archivedViews={terrain:[],plates:[]};
 const canvas=typeof OffscreenCanvas!=="undefined"?new OffscreenCanvas(512,256):null;
 const context=canvas?.getContext("2d",{alpha:false})||null;
 const canEncode=Boolean(context&&typeof canvas.convertToBlob==="function");
 const frames=selectArchiveFrames(phase?.historyFrames||[],SATELLITE_CAPTURE_INTERVAL_MYR);
 const terrainLayer=phase.layers.find(layer=>layer.label==="Terrain");
 if(!terrainLayer)throw new Error("The geological history has no terrain view to archive.");
 if(previewFrames.length!==frames.length)throw new Error("Orogen produced "+previewFrames.length+" in-simulation Satellite frames; expected "+frames.length+".");
 // Satellite frames are already encoded (or retained as their original pixels) by their render slot.
 // Do not resize, recompress, or render them again during archive construction.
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
  if(token!==renderToken)throw new Error("View archive generation was cancelled.");
  if(index%5===0){
   reportProgress("Archiving geological views · "+Math.round((index+1)/Math.max(1,frames.length)*100)+"%");
   await new Promise(resolve=>setTimeout(resolve,0));
  }
 }
}
async function build(data) {
 if(building)throw new Error("A tectonic history is already building.");
 building=true;phase=null;renderToken++;const buildToken=renderToken;activeSeed=hashSeed(data.seed);
 climateFrames=[];previewFrames=[];archivedViews={};activeInitialConditions=data.initialConditions||{};
 const durationMyr=Math.max(100,Math.min(1000,Number(data.durationMyr)||300));
 const simCells=SIM_QUALITY.has(Number(data.simCells))?Number(data.simCells):20000;
 const terrainCells=TERRAIN_QUALITY.has(Number(data.terrainCells))?Number(data.terrainCells):160000;
 try {
  reportProgress("Building spherical simulation mesh…");
  const radiusKm=Number(activeInitialConditions?.body?.radiusKm)||6371;
  setPlanetRadiusKm(radiusKm);setTectonicPlanetRadiusKm(radiusKm);
  simMesh=buildSimMesh(simCells,12345);
  const climateForcing=activeInitialConditions.climate||{};
  satelliteArchiveCanvas=typeof OffscreenCanvas!=="undefined"?new OffscreenCanvas(SATELLITE_IMAGE_WIDTH,SATELLITE_IMAGE_HEIGHT):null;
  satelliteArchiveContext=satelliteArchiveCanvas?.getContext("2d",{alpha:false})||null;
  satelliteArchiveCanEncode=Boolean(satelliteArchiveContext&&typeof satelliteArchiveCanvas.convertToBlob==="function");
  startSatelliteCapturePipeline("simulation",Math.floor(durationMyr/SATELLITE_CAPTURE_INTERVAL_MYR)+1);
  const current=await createPhase(simMesh,activeSeed,{scene:"cycle",cells:terrainCells,lengthMyr:durationMyr,initialConditions:activeInitialConditions.tectonics||{}},{
   progress:reportProgress,
   onFrame(frame,index){
    reportProgress("Tectonic history · "+Math.round(frame.time)+" Myr");
    try{climateFrames.push(archivePaleoclimateFrame(frame,simMesh,climateForcing));}
    catch(error){postMessage({type:"warning",message:"Paleoclimate archive failed at "+Math.round(frame.time)+" Myr: "+error.message});}
   },
   async onSatelliteFrame({frame,index}){
    const time=Number(frame.time)||0;
    reportProgress("Queuing Orogen Satellite at "+Math.round(time)+" Myr…");
    await enqueueSatelliteCapture(frame,buildToken);
   }
  });
  if(buildToken!==renderToken)throw new Error("Orogen generation was cancelled.");
  phase=current;
  await waitForSatelliteCaptures(buildToken);
  reportProgress("Saving Orogen Satellite frames and archiving other geological views…");
  await buildViewArchives(buildToken);
  if(buildToken!==renderToken)throw new Error("Orogen generation was cancelled.");
  const layers=["Satellite",...current.layers.map(layer=>layer.label)];
  if(!layers.includes("Plates"))layers.push("Plates");
  postMessage({type:"ready",maxTime:current.maxTime,timeStep:current.timeStep,initialTime:current.initialTime,layers,simCells,terrainCells,summary:current.summary,restored:false});
 } finally {
  cancelSatelliteFinishers();
  await Promise.allSettled([...satelliteCaptureTasks]);
  satelliteArchiveCanvas=null;satelliteArchiveContext=null;satelliteArchiveCanEncode=false;
  building=false;
 }
}
async function restore(data) {
 if(building)throw new Error("A tectonic history is already building.");
 building=true;phase=null;renderToken++;const restoreToken=renderToken;activeSeed=hashSeed(data.seed);
 climateFrames=[];previewFrames=[];archivedViews={};activeInitialConditions=data.history?.initialConditions||null;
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
  if(restoreToken!==renderToken)throw new Error("Orogen restore was cancelled.");
  phase=current;
  const climateRebuilt=!climateFrames.length||climateFrames.some(frame=>
   !frame.surfaceType||frame.surfaceType.length<simMesh.numCells||
   !frame.tectonicOwner||frame.tectonicOwner.length<simMesh.numCells||
   !Array.isArray(frame.plateRotations)||
   !frame.elevationMeters||frame.elevationMeters.length<simMesh.numCells||
   !frame.ruggednessMeters||frame.ruggednessMeters.length<simMesh.numCells
  );
  if(climateRebuilt){
   reportProgress("Rebuilding the saved paleoclimate archive…");
   climateFrames=current.historyFrames.map(frame=>archivePaleoclimateFrame(frame,simMesh,activeInitialConditions?.climate||{}));
  }
  const satelliteRebuilt=!Array.isArray(saved.satellite?.frames)||saved.satellite.frames.length===0;
  if(satelliteRebuilt){
   reportProgress("Building missing 10-million-year Orogen Satellite archive…");
   await rebuildSatelliteArchive(current.historyFrames,{showPreview:false});
  }
  if(restoreToken!==renderToken)throw new Error("Orogen restore was cancelled.");
  const archivesUpdated=satelliteRebuilt||archivedViewsDecimated||climateRebuilt;
  const layers=["Satellite",...current.layers.map(layer=>layer.label)];
  if(!layers.includes("Plates"))layers.push("Plates");
  postMessage({type:"ready",maxTime:current.maxTime,timeStep:current.timeStep,initialTime:current.initialTime,layers,simCells,terrainCells,summary:current.summary,restored:true,satelliteRebuilt,climateRebuilt,archivesUpdated});
 } finally {
  cancelSatelliteFinishers();
  await Promise.allSettled([...satelliteCaptureTasks]);
  building=false;
 }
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
   formatVersion:4,model:"latitudinal-energy-balance-proxy-v1",
   terrainModel:"orogen-cell-elevation-proxy-v1",
   grid:{kind:"tectonic-simulation-mesh",cells:simMesh.numCells},
   units:{temperature:"0.1 K",precipitation:"mm/year",surfaceType:"0 = ocean; 1 = land",elevation:"metres above sea level, cell-scale Orogen proxy",ruggedness:"metres of accumulated ridge-crest relief, proxy",icePotential:"boolean",weatheringPotential:"0–255"},
   forcing:activeInitialConditions?.climate||{},frames:climateFrames
  },
  archiveIntervalMyr:SATELLITE_CAPTURE_INTERVAL_MYR,
  satellite:{
   formatVersion:5,renderer:SATELLITE_RENDERER_ID,intervalMyr:SATELLITE_CAPTURE_INTERVAL_MYR,capture:"during-simulation",projection:"equirectangular",width:SATELLITE_IMAGE_WIDTH,height:SATELLITE_IMAGE_HEIGHT,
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
  else if(data.type==="cancel"){renderToken++;cancelSatelliteFinishers();}
 }catch(error){
  if(data.type==="heightmap")postMessage({type:"heightmap-error",requestId:data.requestId,message:error&&error.message?error.message:String(error)});
  else if(data.type==="render"&&data.requestId)postMessage({type:"surface-render-error",requestId:data.requestId,message:error&&error.message?error.message:String(error)});
  else postMessage({type:"error",message:error&&error.message?error.message:String(error),stack:error&&error.stack?String(error.stack):""});
 }
};
