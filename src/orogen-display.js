import { paintFinished } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../vendor/world-orogen/full/v2/js/evolution/looks.js";
import { finishedClimateColor, drawLegend as drawClimateLegend } from "../vendor/world-orogen/full/v2/js/evolution/climate-view.js";
import { finishedGeologyColor, geologyLegendHTML } from "../vendor/world-orogen/full/v2/js/evolution/geology-view.js";
import { finishedFarmingColor, farmingLegendHTML, farmOptions } from "../vendor/world-orogen/full/v2/js/evolution/farming-view.js";
import { prepareSatellite, satelliteReady } from "../vendor/world-orogen/full/v2/js/evolution/sat-style.js";
import { cloudFields, cloudStorms, cloudGrid, cloudOver } from "../vendor/world-orogen/full/v2/js/view/clouds.js";
import { plateColors, inspectColors } from "../vendor/world-orogen/full/js/generate-plates.js";
import { meshFromArrays } from "../vendor/world-orogen/full/v2/js/core/sim-mesh.js";
import { locate } from "../vendor/world-orogen/full/v2/js/core/mesh-locate.js";

const MAP_WIDTH=2048,MAP_HEIGHT=1024;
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
 let cloudOpacity=null;
 if(view==="satellite"&&options.clouds!==false){
  const fields=cloudFields(finished.climate,season),storms=cloudStorms(result.world.seed,finished.climate,season);
  const grid=cloudGrid(fields,storms,MAP_WIDTH);
  cloudOver(grid,pixels,MAP_WIDTH);
  cloudOpacity=new Uint8Array(grid.w*grid.h);
  for(let i=0;i<cloudOpacity.length;i++)cloudOpacity[i]=Math.round(255*Math.max(0,Math.min(1,grid.small[3*i])));
 }
 if(!legend&&view==="terrain")legend="Terrain · elevation, rivers, lakes and landform shading";
 if(view==="heightmap")legend="Heightmap · sea level black, land elevation 0–6 km in greyscale";
 return{pixels,width:MAP_WIDTH,height:MAP_HEIGHT,legend,layer,season,cloudOpacity,cloudWidth:cloudOpacity?MAP_WIDTH:0,cloudHeight:cloudOpacity?MAP_HEIGHT:0};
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
