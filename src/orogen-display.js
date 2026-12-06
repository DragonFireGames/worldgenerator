import { paintFinished } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../vendor/world-orogen/full/v2/js/evolution/looks.js";
import { finishedClimateColor, drawLegend as drawClimateLegend } from "../vendor/world-orogen/full/v2/js/evolution/climate-view.js";
import { finishedGeologyColor, geologyLegendHTML } from "../vendor/world-orogen/full/v2/js/evolution/geology-view.js";
import { finishedFarmingColor, farmingLegendHTML, farmOptions } from "../vendor/world-orogen/full/v2/js/evolution/farming-view.js";
import { prepareSatellite, satelliteReady } from "../vendor/world-orogen/full/v2/js/evolution/sat-style.js";
import { plateColors, inspectColors } from "../vendor/world-orogen/full/js/generate-plates.js";
import { meshFromArrays } from "../vendor/world-orogen/full/v2/js/core/sim-mesh.js";
import { locate } from "../vendor/world-orogen/full/v2/js/core/mesh-locate.js";

const MAP_WIDTH=2048,MAP_HEIGHT=1024;

let cloudWorker = null, nextCloudJob = 1;
const cloudJobs = new Map(), cloudCaches = new WeakMap();
function getCloudWorker() {
 if(cloudWorker)return cloudWorker;
 cloudWorker=new Worker(new URL("./cloud-worker.js",import.meta.url),{type:"module"});
 cloudWorker.onmessage=({data})=>{
  const job=cloudJobs.get(data.id);if(!job)return;
  if(data.type==="progress"){job.onProgress?.(data.progress,data.message);return;}
  cloudJobs.delete(data.id);
  if(data.type==="error")job.reject(new Error(data.message||"Cloud volume generation failed."));
  else job.resolve({width:data.width,height:data.height,layers:data.layers,storms:data.storms});
 };
 cloudWorker.onerror=event=>{
  const error=new Error(event.message||"Cloud worker stopped unexpectedly.");
  for(const job of cloudJobs.values())job.reject(error);
  cloudJobs.clear();cloudWorker?.terminate();cloudWorker=null;
 };
 return cloudWorker;
}
function cloudClimatePayload(C,season){
 const take=(name,fallback=null)=>C[name]?.[season]??(fallback?C[fallback]?.[season]:null);
 const climate={
  P:take("P"),T:take("T"),Tsea:take("Tsea","T"),slp:take("slp"),
  u:take("u"),v:take("v"),upwelling:take("upwelling"),itcz:take("itcz"),
  sstAnom:take("sstAnom"),seaIce:take("seaIce"),sea: C.sea
 };
 if(!climate.P||!climate.T||!climate.slp||!climate.u||!climate.v||!climate.sea)
  throw new Error("The seasonal climate is missing fields needed for cloud circulation.");
 return climate;
}
function buildCloudLayers(result,season,onProgress){
 let bySeason=cloudCaches.get(result);if(!bySeason)cloudCaches.set(result,bySeason=new Map());
 if(bySeason.has(season))return bySeason.get(season);
 const C=result.finished.climate,climate=cloudClimatePayload(C,season),id=nextCloudJob++;
 const promise=new Promise((resolve,reject)=>{
  cloudJobs.set(id,{resolve,reject,onProgress});
  getCloudWorker().postMessage({id,seed:result.world.seed,season,climate});
 });
 bySeason.set(season,promise);
 promise.catch(()=>bySeason.delete(season));
 return promise;
}
const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,0));
function canvasTexture(width=MAP_WIDTH,height=MAP_HEIGHT){
 const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext("2d",{willReadFrequently:true});
 return{canvas,ctx,width,height,image:ctx.createImageData(width,height)};
}
async function readySatellite(fin,season,onProgress){
 const R=fin.climate?.raster;
 if(!R?.sat)throw new Error("The climate finish did not return satellite inputs.");
 let loops=0;
 while(!satelliteReady(R,season)){
  const done=prepareSatellite(R,season,fin.raster.heightM,fin.raster.w,fin.rivers,fin.raster.water,fin.raster,18);
  loops++;
  if(onProgress&&loops%8===0)onProgress(Math.min(.96,loops/80),"Styling seasonal satellite surface…");
  if(!done)await yieldUI();
  if(loops>5000)throw new Error("Satellite styling exceeded its processing limit.");
 }
}
function mapDirection(x,y,width,height){
 const lat=Math.PI/2-(y+.5)/height*Math.PI,lon=(x+.5)/width*Math.PI*2-Math.PI,c=Math.cos(lat);
 return[c*Math.cos(lon),c*Math.sin(lon),Math.sin(lat)];
}
function paintPlates(result,options){
 const shared=result.world.shared,m=meshFromArrays(shared.mesh),world={
  tMesh:m,r_plate:result.world.r_plate,plateIsOcean:new Set(result.world.plateIsOcean||[]),
  present:result.world.present,inspect:result.world.debugLayers
 };
 const inspect=options.inspect||"none",rgb=new Uint8Array(m.numCells*3);
 if(inspect!=="none"){
  if(!inspectColors(inspect,world,rgb,shared.shade))return{pixels:new Uint8Array(MAP_WIDTH*MAP_HEIGHT*4),width:MAP_WIDTH,height:MAP_HEIGHT,legend:"No data for this inspection layer."};
 }else{
  const colors=plateColors(world);rgb.set(colors);
 }
 const pixels=new Uint8Array(MAP_WIDTH*MAP_HEIGHT*4),cells=new Int32Array(3),weights=new Float32Array(3);
 for(let y=0;y<MAP_HEIGHT;y++){
  for(let x=0;x<MAP_WIDTH;x++){
   const dir=mapDirection(x,y,MAP_WIDTH,MAP_HEIGHT);locate(m,dir[0],dir[1],dir[2],cells,weights);
   const k=(y*MAP_WIDTH+x)*4,a=cells[0]*3,b=cells[1]*3,c=cells[2]*3;
   pixels[k]=Math.round(rgb[a]*weights[0]+rgb[b]*weights[1]+rgb[c]*weights[2]);
   pixels[k+1]=Math.round(rgb[a+1]*weights[0]+rgb[b+1]*weights[1]+rgb[c+1]*weights[2]);
   pixels[k+2]=Math.round(rgb[a+2]*weights[0]+rgb[b+2]*weights[1]+rgb[c+2]*weights[2]);
   pixels[k+3]=255;
  }
 }
 const count=world.present?.plates?.length||0,pieces=world.present?.regionPlate?.length?new Set(world.present.regionPlate).size:(result.world.plateSeeds||[]).length;
 return{pixels,width:MAP_WIDTH,height:MAP_HEIGHT,legend:inspect==="none"?`Plate identities · ${count} plates · ${pieces} plate pieces`:inspect};
}
export async function paintOrogenView(result,view,options={}){
 if(!result?.finished?.raster||!result?.finished?.climate)throw new Error("Planet layers have not finished computing.");
 const finished=result.finished,season=options.season||"year";
 let cloudPromise=null;
 if(view==="plates")return paintPlates(result,options);
 let layer="terrain",colorAt=null,legend="",lakes=false,palette="natural",shaded=true;
 if(view==="heightmap"){palette="heightmap";shaded=false;layer="heightmap";}
 else if(view==="satellite"){
  await readySatellite(finished,season,options.onProgress);
  layer="satellite";lakes=true;
  colorAt=finishedClimateColor("satellite",season,finished.climate,MAP_WIDTH,heightLutOf("natural"),finished);
  const temp=document.createElement("div");drawClimateLegend(temp,"satellite",season,finished.climate,null);legend=temp.innerHTML;
 }else if(view==="climate"){
  layer=options.climateLayer||"koppen";palette="natural";
  colorAt=finishedClimateColor(layer,season,finished.climate,MAP_WIDTH,heightLutOf(palette),finished);
  const temp=document.createElement("div");drawClimateLegend(temp,layer,season,finished.climate,null);legend=temp.innerHTML;
 }else if(view==="geology"){
  layer=options.geologyLayer||"geoRocks";lakes=true;
  colorAt=finishedGeologyColor(layer,MAP_WIDTH,finished);
  legend=geologyLegendHTML(layer,finished);
 }else if(view==="food"){
  layer=options.foodLayer||"farmLand";lakes=true;
  colorAt=finishedFarmingColor(layer,finished,MAP_WIDTH);
  legend=farmingLegendHTML(layer,finished);
 }else{
  layer="terrain";palette=options.palette||"natural";
  lakes=true;
 }
 const texture=canvasTexture(),lut=heightLutOf(palette);
 paintFinished(finished.raster,texture,lut,{
  lakes,shaded,exaggeration:20,colorAt,keep:false
 });
 texture.ctx.putImageData(texture.image,0,0);
 const pixels=new Uint8Array(texture.image.data);
 let cloudLayers=null,cloudWidth=0,cloudHeight=0;
 // Finish the surface raster first; then generate weather in its worker so these CPU-heavy
 // tasks do not compete with the main-thread satellite styling pass.
 if(view==="satellite"&&options.clouds!==false){
  cloudPromise=buildCloudLayers(result,season,options.onProgress);
  const clouds=await cloudPromise;
  cloudLayers=clouds.layers;cloudWidth=clouds.width;cloudHeight=clouds.height;
 }
 if(!legend&&view==="terrain")legend="Terrain · elevation, rivers, lakes and landform shading";
 if(view==="heightmap")legend="Heightmap · sea level black, land elevation 0–6 km in greyscale";
 return{pixels,width:MAP_WIDTH,height:MAP_HEIGHT,legend,layer,season,cloudLayers,cloudWidth,cloudHeight};
}
export function getOrogenStats(result){
 const shared=result?.world?.shared,finished=result?.finished;
 const cells=shared?.mesh?.numCells||0,present=result?.world?.present||{};
 const plates=present.plates?.length||0,pieces=result?.world?.plateSeeds?.length||0;
 return{
  regions:cells?cells.toLocaleString():"—",
  plates:plates?plates+" moving":"—",
  pieces:pieces?pieces.toLocaleString():"—",
  finish:finished?.stats||{},
  elapsed:result?.generationMs||0
 };
}
export function setFarmingTechniques(options={}){
 for(const key of ["flood","canal","terrace","raised","classes","watered"])
  if(key in options)farmOptions[key]=!!options[key];
}
export function farmingTechniques(){return{...farmOptions};}
