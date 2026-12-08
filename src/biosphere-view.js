import { loadBiosphere } from "./biosphere-data.js";

const MAP_WIDTH=960,MAP_HEIGHT=480,HEIGHTMAP_WIDTH=512;
const PROJECTION={a1:1.340264,a2:-0.081106,a3:0.000893,a4:0.003796};
const X_MAX=2.70663,Y_MAX=1.31736;

function createElement(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text!==undefined)element.textContent=text;
 return element;
}
function formatGeologicTime(time){
 if(time>=1000)return (time/1000).toFixed(time>=10000?0:2)+" billion years ago";
 if(time>=1)return Math.round(time)+" million years ago";
 return Math.round(time*1000)+" thousand years ago";
}
function inverseEqualEarth(x,y){
 let theta=y;
 for(let i=0;i<6;i++){
  const t2=theta*theta,t6=t2*t2*t2,t8=t6*t2;
  const value=theta*(PROJECTION.a1+PROJECTION.a2*t2+PROJECTION.a3*t6+PROJECTION.a4*t8)-y;
  const derivative=PROJECTION.a1+3*PROJECTION.a2*t2+7*PROJECTION.a3*t6+9*PROJECTION.a4*t8;
  theta-=value/derivative;
 }
 const t2=theta*theta,t6=t2*t2*t2,t8=t6*t2;
 const denominator=3*(9*PROJECTION.a1*t8+7*PROJECTION.a2*t6+3*PROJECTION.a3*t2+PROJECTION.a1);
 const latitude=Math.asin(Math.max(-1,Math.min(1,2/Math.sqrt(3)*Math.sin(theta))));
 const longitude=x*denominator/(2*Math.sqrt(3)*Math.cos(theta));
 return {latitude,longitude};
}
function createProjectionLookup(){
 const lookup=new Int32Array(MAP_WIDTH*MAP_HEIGHT);
 for(let y=0;y<MAP_HEIGHT;y++)for(let x=0;x<MAP_WIDTH;x++){
  const px=((x+.5)/MAP_WIDTH*2-1)*X_MAX,py=(1-(y+.5)/MAP_HEIGHT*2)*Y_MAX;
  if(Math.abs(px)>X_MAX||Math.abs(py)>Y_MAX){lookup[y*MAP_WIDTH+x]=-1;continue;}
  const point=inverseEqualEarth(px,py);
  if(!Number.isFinite(point.longitude)||Math.abs(point.longitude)>Math.PI||Math.abs(point.latitude)>Math.PI/2){lookup[y*MAP_WIDTH+x]=-1;continue;}
  const sx=Math.min(HEIGHTMAP_WIDTH-1,Math.max(0,Math.floor((point.longitude/(Math.PI*2)+.5)*HEIGHTMAP_WIDTH)));
  const sy=Math.min(HEIGHTMAP_WIDTH/2-1,Math.max(0,Math.floor((.5-point.latitude/Math.PI)*HEIGHTMAP_WIDTH/2)));
  lookup[y*MAP_WIDTH+x]=sy*HEIGHTMAP_WIDTH+sx;
 }
 return lookup;
}
const projectionLookup=createProjectionLookup();
function terrainColour(height,shade){
 let r,g,b;
 if(height<-.2){const depth=Math.min(1,Math.abs(height)/8);r=7+8*depth;g=43+29*depth;b=75+48*depth;}
 else if(height<0){r=24;g=91;height=Math.max(-.2,height);b=112;}
 else if(height<.25){r=139;g=150;b=105;}
 else if(height<1){r=91;g=126;b=75;}
 else if(height<2.5){r=119;g=112;b=82;}
 else if(height<4){r=137;g=130;b=119;}
 else{r=205;g=210;b=207;}
 return [Math.max(0,Math.min(255,r*shade)),Math.max(0,Math.min(255,g*shade)),Math.max(0,Math.min(255,b*shade))];
}
function createMapBlob(heightKm){
 const width=HEIGHTMAP_WIDTH,height=HEIGHTMAP_WIDTH/2;
 const canvas=document.createElement("canvas");canvas.width=MAP_WIDTH;canvas.height=MAP_HEIGHT;
 const context=canvas.getContext("2d",{alpha:false}),image=context.createImageData(MAP_WIDTH,MAP_HEIGHT),pixels=image.data;
 for(let i=0;i<projectionLookup.length;i++){
  const source=projectionLookup[i],target=i*4;
  if(source<0){pixels[target]=8;pixels[target+1]=18;pixels[target+2]=25;pixels[target+3]=255;continue;}
  const elevation=heightKm[source],left=heightKm[source>0?source-1:source],right=heightKm[source<height*width-1?source+1:source];
  const north=heightKm[Math.max(0,source-width)],south=heightKm[Math.min(height*width-1,source+width)];
  const slope=Math.abs(right-left)+Math.abs(south-north);
  const [red,green,blue]=terrainColour(elevation,Math.max(.72,Math.min(1.22,1.08-slope*.045)));
  pixels[target]=red;pixels[target+1]=green;pixels[target+2]=blue;pixels[target+3]=255;
 }
 context.putImageData(image,0,0);
 return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not encode geological map snapshot.")),"image/webp",.88));
}
function makeButton(label,className){
 const button=createElement("button",className,label);button.type="button";return button;
}
async function buildAtlasFrames(world,planet,history,assets,status,onFrame){
 const seed=String(history.seed),maxTime=Number(history.maxTime||1200),step=Math.max(1,Number(history.timeStep||10));
 const cachePrefix=planet.id+"|"+seed+"|"+Number(history.simCells)+"|"+Number(history.terrainCells)+"|";
 const times=[];
 for(let time=maxTime;time>=-1e-6;time-=step)times.push(Math.max(0,Math.round(time*1000)/1000));
 if(times[times.length-1]!==0)times.push(0);
 const cache=new Map(assets.filter(asset=>asset.kind==="biosphere-geology"&&asset.name.startsWith(cachePrefix)).map(asset=>[Number(asset.name.slice(cachePrefix.length)),asset.blob]));
 const missing=times.filter(time=>!cache.has(time));
 if(missing.length){
  status.textContent="RESTORING GEOLOGICAL HISTORY · PREPARING "+missing.length+" MAPS";
  await WorldOrogenBridge.restore({seed,simCells:Number(history.simCells),terrainCells:Number(history.terrainCells)},history.data,()=>{});
  try{
   for(let index=0;index<missing.length;index++){
    const time=missing[index],sample=await WorldOrogenBridge.heightmap({time,width:HEIGHTMAP_WIDTH});
    if(!sample)throw new Error("Geological snapshot generation was cancelled.");
    const blob=await createMapBlob(sample.heightKm);
    const name=cachePrefix+time;
    await WorldStorage.saveAsset(world.id,"biosphere-geology",name,blob);
    cache.set(time,blob);
    status.textContent="PRE-RENDERING GEOLOGICAL HISTORY · "+Math.round((index+1)/missing.length*100)+"%";
   }
  }finally{WorldOrogenBridge.stop();}
 }
 return times.map(time=>({time,blob:cache.get(time)}));
}
export async function mountBiosphereView({root,world,planet,parent,onReturn}){
 if(!root||root.id!=="biosphere-view")throw new Error("The permanent biosphere workspace element is missing.");
 if(!world?.id||!planet?.id)throw new Error("A saved world and selected planet are required.");
 const biosphere=await loadBiosphere(world.id,planet.id);
 root.biosphereCleanup?.();
 const stageStates=Object.assign({},world.stageStates||{},{biosphere:"in-progress"});
 await WorldStorage.updateWorld(world.id,{currentStage:"biosphere",stageStates});
 root.replaceChildren();
 const header=createElement("header","biosphere-header");
 const back=makeButton("← Return to planet development","button quiet");
 back.addEventListener("click",()=>{pause();Promise.resolve(onReturn?.()).catch(error=>{console.error(error);});});
 const identity=createElement("div","biosphere-identity");
 identity.append(createElement("p","biosphere-eyebrow","WORLD GENERATOR · STAGE 03"),createElement("h1","",planet.name||"Unnamed world"));
 const subtitle=parent?planet.classification+" · moon of "+parent.name:((planet.habitabilityClass||planet.classification||"Planet")+" · "+Number(planet.semiMajorAxisAU||0).toFixed(3)+" AU");
 identity.append(createElement("p","biosphere-subtitle",subtitle));
 header.append(back,identity,createElement("span","biosphere-stage-label","BIOSPHERE"));
 const atlas=createElement("section","geological-atlas");
 const atlasTop=createElement("div","atlas-heading");
 const atlasTitle=createElement("div","");
 atlasTitle.append(createElement("p","biosphere-eyebrow","PLANETARY SURFACE · EQUAL EARTH PROJECTION"),createElement("h2","","Geological atlas"));
 const atlasStatus=createElement("span","atlas-status","CHECKING HISTORY");
 atlasTop.append(atlasTitle,atlasStatus);
 const mapFrame=createElement("div","atlas-map-frame");
 const map=createElement("img","atlas-map");map.alt="Equal Earth projection of the planet's geological surface";map.draggable=false;
 const mapOverlay=createElement("div","atlas-map-overlay","PREPARING PLANETARY MAP");
 mapFrame.append(map,mapOverlay);
 const timeline=createElement("div","atlas-timeline");
 const timelineHeader=createElement("div","atlas-timeline-header");
 const timeLabel=createElement("strong","atlas-time-label","Geological history");
 const timeValue=createElement("span","atlas-time-value","—");
 timelineHeader.append(timeLabel,timeValue);
 const slider=createElement("input","atlas-slider");slider.type="range";slider.min="0";slider.max="0";slider.step="1";slider.value="0";slider.disabled=true;slider.setAttribute("aria-label","Geological history timeline");
 const timelineEnds=createElement("div","atlas-timeline-ends");
 timelineEnds.append(createElement("span","","OLDEST"),createElement("span","","PRESENT"));
 const playback=createElement("div","atlas-playback");
 const play=makeButton("▶","atlas-control");play.setAttribute("aria-label","Play geological history");
 const previous=makeButton("−","atlas-control");previous.setAttribute("aria-label","Previous geological snapshot");
 const next=makeButton("+","atlas-control");next.setAttribute("aria-label","Next geological snapshot");
 const playbackHint=createElement("span","atlas-playback-hint","PRE-RENDERED SNAPSHOTS");
 playback.append(previous,play,next,playbackHint);
 timeline.append(timelineHeader,slider,timelineEnds,playback);
 atlas.append(atlasTop,mapFrame,timeline);
 const info=createElement("aside","atlas-info");
 info.append(createElement("p","biosphere-eyebrow","SELECTED GEOLOGICAL PERIOD"),createElement("h3","atlas-info-time","Waiting for history"),createElement("p","atlas-info-description","The atlas displays cached surface reconstructions. Scrubbing the timeline switches between pre-rendered maps without running the tectonic simulation."));
 const footer=createElement("footer","biosphere-footer","BIOSPHERE DATA · "+biosphere.lineages.length+" LINEAGES · "+biosphere.fossilRecord.length+" FOSSIL RECORDS");
 root.append(header,atlas,info,footer);
 let frames=[],objectUrl=null,playTimer=null;
 const setFrame=index=>{
  if(!frames.length)return;
  const selected=Math.max(0,Math.min(frames.length-1,index)),frame=frames[selected];
  slider.value=String(selected);
  if(objectUrl)URL.revokeObjectURL(objectUrl);
  objectUrl=URL.createObjectURL(frame.blob);map.src=objectUrl;
  timeValue.textContent=formatGeologicTime(frame.time);
  info.querySelector(".atlas-info-time").textContent=formatGeologicTime(frame.time);
  info.querySelector(".atlas-info-description").textContent="Cached geological reconstruction · "+Math.round(frame.time)+" Ma before present. The map is displayed in Equal Earth projection.";
 };
 const pause=()=>{if(playTimer!==null)clearInterval(playTimer);playTimer=null;play.textContent="▶";play.setAttribute("aria-label","Play geological history");};
 root.biosphereCleanup=()=>{pause();if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;};
 play.addEventListener("click",()=>{
  if(playTimer!==null){pause();return;}
  if(!frames.length)return;
  play.textContent="Ⅱ";play.setAttribute("aria-label","Pause geological history");
  playTimer=setInterval(()=>{const current=Number(slider.value);if(current>=frames.length-1){pause();return;}setFrame(current+1);},180);
 });
 previous.addEventListener("click",()=>{pause();setFrame(Number(slider.value)-1);});
 next.addEventListener("click",()=>{pause();setFrame(Number(slider.value)+1);});
 slider.addEventListener("input",()=>{pause();setFrame(Number(slider.value));});
 try{
  const planetState=world.planetStates?.[planet.id]||{};
  const historyMeta=planetState.tectonicHistory||(world.primaryPlanetId===planet.id?world.tectonicHistory:null);
  if(!historyMeta?.enabled){
   atlasStatus.textContent="TECTONIC HISTORY REQUIRED";
   mapOverlay.textContent="BUILD TECTONIC HISTORY IN PLANET DEVELOPMENT";
   info.querySelector(".atlas-info-description").textContent="This planet does not have a saved tectonic history yet. Return to Planet Development and generate its geological history to populate the atlas.";
  }else{
   const historyData=await WorldStorage.getPlanetHistory(world.id,planet.id);
   if(!historyData?.frames?.length)throw new Error("Saved tectonic history frames are missing. Rebuild tectonic history in Planet Development.");
   const assets=await WorldStorage.listAssets(world.id);
   frames=await buildAtlasFrames(world,planet,{...historyMeta,data:historyData},assets,atlasStatus);
   slider.max=String(frames.length-1);slider.disabled=false;
   mapOverlay.remove();
   atlasStatus.textContent=frames.length+" PRE-RENDERED MAPS";
   setFrame(frames.length-1);
  }
 }catch(error){
  atlasStatus.textContent="ATLAS GENERATION FAILED";
  mapOverlay.textContent=error.message||"Could not generate geological atlas.";
  mapOverlay.classList.add("atlas-error");
  console.error(error);
 }
 root.addEventListener("DOMNodeRemoved",pause,{once:true});
 return root;
}
