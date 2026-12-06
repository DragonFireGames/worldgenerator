import { decodePlanetCode, encodePlanetCode } from "../vendor/world-orogen/full/js/planet-code.js";
import { FinishService } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";

const finishService = new FinishService();
let generationWorker = null;
let latestWorld = null;
let latestSettings = null;
let activePromise = null;
let activeReject = null;
let generationStartedAt = 0;

function numericSeed(value){
 if(Number.isFinite(Number(value))&&String(value).trim()!=="")return Math.abs(Math.floor(Number(value)))%2147483646;
 let h=2166136261;
 for(const ch of String(value??"world-001")){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}
 return (h>>>0)%2147483646;
}
function climateOptions(settings) {
 return {
  greenhouseWm2: Number(settings.greenhouse)||0,
  precipScale: Math.max(0,1+0.5*(Number(settings.precipitationOffset)||0))
 };
}
function finishWidth(cells) {
 return Math.min(4096,Math.max(2048,2**Math.round(Math.log2(4*Math.sqrt(cells)))));
}
function stopWorker() {
 if(generationWorker){generationWorker.terminate();generationWorker=null;}
 finishService.cancel();
 if(activeReject){const reject=activeReject;activeReject=null;reject(new DOMException("Generation cancelled","AbortError"));}
 activePromise=null;
}
function runFinish(settings,hooks={}) {
 if(!latestWorld?.shared?.finish)throw new Error("There is no generated planet to finish.");
 const shared=latestWorld.shared,job=shared.finish,cells=shared.mesh.numCells,width=finishWidth(cells);
 hooks.progress?.({stage:"finish",message:"Starting full climate, geology and food calculation",progress:0});
 return finishService.finish({
  ...job,
  mesh:shared.mesh,
  cells,
  width,
  climateOptions:climateOptions(settings)
 },{
  keep:false,
  onStage:stage=>hooks.progress?.({stage:"finish",message:stage,progress:null}),
  onProgress:p=>hooks.progress?.({stage:"finish",message:"Finishing planet layers",progress:p})
 }).then(finished=>{
  return {world:latestWorld,finished,settings:{...settings},generationMs:performance.now()-generationStartedAt};
 });
}
function createWorker() {
 if(generationWorker)generationWorker.terminate();
 generationWorker=new Worker(new URL("../vendor/world-orogen/full/js/planet-worker.js",import.meta.url),{type:"module"});
 return generationWorker;
}
export function cancelGeneration() {
 stopWorker();
}
export function currentWorld() {
 return latestWorld;
}
export async function generatePlanet(settings,hooks={}) {
 stopWorker();
 latestSettings={...settings};
 generationStartedAt=performance.now();
 const worker=createWorker();
 return new Promise((resolve,reject)=>{
  activeReject=reject;
  activePromise={resolve,reject};
  worker.onmessage=async({data})=>{
   if(data.type==="progress"){
    hooks.progress?.({stage:"shape",message:data.label,progress:data.pct/100});
    return;
   }
   if(data.type==="error"){
    activeReject=null;activePromise=null;
    reject(new Error(data.message||"Planet generation failed."));
    return;
   }
   if(data.type!=="done"&&data.type!=="reapplyDone"&&data.type!=="editDone")return;
   if(!data.shared?.finish){
    activeReject=null;activePromise=null;
    reject(new Error("The Generate worker returned no finish data."));
    return;
   }
   latestWorld=data;
   worker.onmessage=null;
   worker.onerror=null;
   try{
    const result=await runFinish(latestSettings,hooks);
    activeReject=null;activePromise=null;
    resolve(result);
   }catch(error){
    activeReject=null;activePromise=null;
    reject(error);
   }
  };
  worker.onerror=event=>{
   activeReject=null;activePromise=null;
   reject(new Error(event.message||"Planet generation worker failed."));
  };
  worker.postMessage({cmd:"generate",...settings,seed:numericSeed(settings.seed)});
 });
}
export async function reapplyTerrain(settings,hooks={}) {
 if(!generationWorker||!latestWorld)throw new Error("Build a world before reapplying terrain sculpting.");
 latestSettings={...latestSettings,...settings};
 const worker=generationWorker;
 return new Promise((resolve,reject)=>{
  const handle=async({data})=>{
   if(data.type==="progress"){hooks.progress?.({stage:"sculpt",message:data.label,progress:data.pct/100});return;}
   if(data.type==="error"){worker.removeEventListener("message",handle);reject(new Error(data.message||"Terrain reapply failed."));return;}
   if(data.type!=="reapplyDone")return;
   worker.removeEventListener("message",handle);
   latestWorld=data;
   try{resolve(await runFinish(latestSettings,hooks));}catch(error){reject(error);}
  };
  worker.addEventListener("message",handle);
  worker.postMessage({cmd:"reapply",...latestSettings});
 });
}
export async function recomputeClimate(settings,hooks={}) {
 if(!latestWorld)throw new Error("Build a world before changing its climate.");
 latestSettings={...latestSettings,...settings};
 return runFinish(latestSettings,hooks);
}
export function lastSettings(){return latestSettings?{...latestSettings}:null;}

export function decodeWorldCode(code){return decodePlanetCode(code);}
export function encodeWorldCode(settings){return encodePlanetCode(numericSeed(settings.seed),settings.N,settings.jitter,settings.P,settings.numContinents,settings.nMag,settings.terrainWarp,settings.smoothing,settings.glacialErosion,settings.hydraulicErosion,settings.thermalErosion,settings.ridgeSharpening,0,settings.continentSizeVariety,settings.greenhouse,settings.precipitationOffset,settings.landCoverage);}

export function restoreOrogenWorld(result){
 if(!result||!result.world?.shared?.finish)throw new Error("Saved Orogen calculation is missing its source mesh.");
 latestWorld=result.world;latestSettings={...(result.settings||{})};generationStartedAt=performance.now();return true;
}
