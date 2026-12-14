import { loadBiosphere,saveBiosphere,createSpeciesRecord,createExtinctionEvent,speciesExistsAtAge } from "./biosphere-data.js";
import { hasPresentCivilizationSpecies, fingerprintGeologicalMesh, getActiveEvolutionSimulation } from "./biosphere-populations.js";
import { potentialClimateHabitat, findClimateHabitabilityWindows } from "./biosphere-climate.js";
import { getSpeciesTemplates } from "./biosphere-templates.js";
import { getBodyPlans,getBodyPlan,inferBodyPlanId,getBiologicalTraitSchema,normalizeBiologicalTraits } from "./biosphere-phenotypes.js";
import { MAGICAL_FIELD_DEFINITIONS } from "./magical-resources.js";

const SVG_NS="http://www.w3.org/2000/svg";
function element(tag,className,text){
 const node=document.createElement(tag);
 if(className)node.className=className;
 if(text!==undefined)node.textContent=text;
 return node;
}
function svgElement(tag,attributes){
 const node=document.createElementNS(SVG_NS,tag);
 for(const [key,value] of Object.entries(attributes||{}))node.setAttribute(key,String(value));
 return node;
}
function action(label,className){
 const node=element("button",className,label);
 node.type="button";
 return node;
}
function input(value,type="text"){
 const node=element("input","atlas-bio-input");
 node.type=type;node.value=value==null?"":String(value);
 return node;
}
function textarea(value,rows=3){
 const node=element("textarea","atlas-bio-input atlas-bio-textarea");
 node.rows=rows;node.value=value==null?"":String(value);
 return node;
}
function select(value,options){
 const node=element("select","atlas-bio-input");
 for(const [optionValue,label] of options){
  const option=element("option","",label);option.value=optionValue;node.append(option);
 }
 node.value=value;
 return node;
}
function field(label,control){
 const wrapper=element("label","atlas-bio-field");
 wrapper.append(element("span","atlas-bio-field-label",label),control);
 return wrapper;
}
function labeledHeading(label,description){
 const block=element("div","atlas-bio-section-heading");
 block.append(element("strong","",label));
 if(description)block.append(element("span","",description));
 return block;
}
function normalizeLongitude(value){
 let longitude=Number(value)||0;
 longitude=((longitude+180)%360+360)%360-180;
 return longitude;
}
function displaySpeciesName(species){
 return String(species?.localName||species?.name||species?.evolutionaryId||"Unnamed species");
}
function relationLabel(type){
 return({
  "preys-on":"Preys on",
  "competes-with":"Competes with",
  "symbiotic-with":"Symbiotic with",
  "pollinates":"Pollinates",
  "parasitizes":"Parasitizes",
  "hosts":"Hosts",
  "depends-on":"Depends on",
  "domesticates":"Domesticates"
 })[type]||"Interacts with";
}


export async function mountBiospherePanels({
 rightPanel,bottomPanel,mapPane,mapCanvas,world,planet,magicalConfiguration,mapOptions,onSelection,onRequestAge,onIntellectualSpeciesChange
}){
 if(!rightPanel||!bottomPanel||!mapPane||!mapCanvas)throw new Error("The Biosphere panels or shared map canvas are missing.");
 const data=await loadBiosphere(world.id,planet.id);
 let selectedSpeciesId=null,pendingAncestorSpeciesId=null;
 let editorMode=null,editingEvolutionTraitsId=null,mapAge=0;
 let relationEditorOpen=false,destroyed=false,editingDomesticationId=null;
 let constraintCapture=null,activeEvolutionResultId=data.evolutionaryHistoryStale?null:(data.activeEvolutionSimulationId||data.evolutionarySimulations?.at(-1)?.id||null),evolutionOverlaySpeciesId=null,habitatPreviewSpeciesId=null;
 let mapView=Object.assign({projection:"equal-earth",centralMeridian:0,flipPoles:false},mapOptions||{});
 let saveQueue=Promise.resolve(),lastSaveError=null;
 let climateArchive=null,climateMesh=null,climateMeshFingerprint=null,climateMaxTimeMyr=300,showPotentialHabitat=false;
 const potentialHabitatCache=new Map();
 const historicalHabitabilityCache=new Map();
 let biosphereFieldCanvas=null;

 const rightHeading=rightPanel.querySelector(".atlas-side-panel-heading");
 const treeTitle=rightHeading?.querySelector(".atlas-side-panel-title");
 const treeClose=rightHeading?.querySelector(".atlas-side-panel-close");
 const treeBody=rightPanel.querySelector(".atlas-side-panel-body");
 const bottomHeading=bottomPanel.querySelector(".atlas-side-panel-heading");
 const detailsTitle=bottomHeading?.querySelector(".atlas-side-panel-title");
 const detailsBody=bottomPanel.querySelector(".atlas-side-panel-body");
 if(!treeBody||!detailsBody)throw new Error("The Biosphere panel contents could not be initialized.");
 if(treeTitle)treeTitle.textContent="SPECIES TREE";
 if(detailsTitle)detailsTitle.textContent="SPECIES DETAILS";
 treeBody.classList.add("atlas-bio-tree-body");
 detailsBody.classList.add("atlas-bio-details-body");

 const headerActions=element("div","atlas-bio-header-actions");
 const addButton=action("＋ Species","atlas-bio-header-button");
 const extinctionButton=action("＋ Extinction","atlas-bio-header-button");
 const fitButton=action("Fit","atlas-bio-header-button atlas-bio-fit-button");
 const evolutionButton=action("Evolution","atlas-bio-header-button");
 headerActions.append(addButton,extinctionButton,evolutionButton,fitButton);
 if(treeClose)rightHeading.insertBefore(headerActions,treeClose);
 else rightHeading.append(headerActions);

 const overlay=element("canvas","atlas-bio-overlay");
 overlay.setAttribute("aria-hidden","true");
 mapPane.insertBefore(overlay,mapCanvas.nextSibling);
 const saveStatus=element("span","atlas-bio-save-status","Changes save to this world.");
 if(detailsTitle)detailsTitle.textContent="SPECIES DETAILS";
 if(bottomHeading)bottomHeading.append(saveStatus);

 let treeSvg=null,treeGroup=null,treeTransform={x:0,y:0,scale:1},treeDrag=null;
 let overlayObserver=null;

 function speciesById(id){return data.species.find(item=>item.id===id)||null;}
 function activeSpecies(){return speciesById(selectedSpeciesId);}
 function invalidateCurrentEvolutionSelection(){
  activeEvolutionResultId=null;
  data.activeEvolutionSimulationId=null;
  data.evolutionaryHistoryStale=true;
  for(const species of data.species)delete species.extinctionAgeMyr;
 }
 function applyReconstructionSpeciesExtinctions(result){
  for(const species of data.species){
   const records=(result.lineages||[]).filter(item=>item.speciesId===species.id&&!item.inferred);
   if(records.length&&records.every(item=>item.extinctionAgeMyr!=null&&Number.isFinite(Number(item.extinctionAgeMyr)))){
    species.extinctionAgeMyr=Math.min(...records.map(item=>Number(item.extinctionAgeMyr)));
   }else delete species.extinctionAgeMyr;
  }
 }
 function civilizationSpeciesReady(){return hasPresentCivilizationSpecies(data);}
 function intellectualSpeciesAtAge(age=mapAge){return data.species.filter(item=>item.civilizationBuilder&&speciesExistsAtAge(item,age));}
 function save(){
  saveQueue=saveQueue.catch(()=>{}).then(()=>saveBiosphere(world.id,data)).then(()=>{
   lastSaveError=null;saveStatus.textContent="Saved";saveStatus.classList.remove("atlas-bio-save-error");
   onIntellectualSpeciesChange?.(civilizationSpeciesReady());
  }).catch(error=>{
   lastSaveError=error;saveStatus.textContent="Save failed · "+(error.message||"Storage error");
   saveStatus.classList.add("atlas-bio-save-error");console.error("Could not save Biosphere data.",error);
  });
  return saveQueue;
 }
 function setDetailsTitle(value){if(detailsTitle)detailsTitle.textContent=value;}
 function selectSpecies(id){
  if(!speciesById(id))return;
  onSelection?.();
  selectedSpeciesId=id;editorMode=null;relationEditorOpen=false;constraintCapture=null;
  const result=activeEvolutionResult();
  evolutionOverlaySpeciesId=result?.lineages?.some(lineage=>lineage.speciesId===id)?id:null;
  habitatPreviewSpeciesId=null;showPotentialHabitat=false;editingEvolutionTraitsId=null;
  renderTree();renderDetails();drawBiosphereOverlay();
 }
 function setTreeTransform(){
  if(treeGroup)treeGroup.setAttribute("transform","translate("+treeTransform.x+" "+treeTransform.y+") scale("+treeTransform.scale+")");
 }
 function fitTree(){
  treeTransform={x:0,y:0,scale:1};setTreeTransform();
  treeBody.scrollTop=0;treeBody.scrollLeft=0;
 }
 function potentialHabitatFor(species){
  if(!species||!climateArchive?.frames?.length||!climateMesh?.xyz)return null;
  const targetTime=Math.max(0,climateMaxTimeMyr-mapAge);
  let nearest=climateArchive.frames[0];
  for(const frame of climateArchive.frames){
   if(Math.abs(Number(frame.time||0)-targetTime)<Math.abs(Number(nearest.time||0)-targetTime))nearest=frame;
  }
  const signature=JSON.stringify(species.environmentalPreferences||{});
  const key=species.id+"|"+String(nearest.time)+"|"+signature;
  if(potentialHabitatCache.has(key))return potentialHabitatCache.get(key);
  const habitat=potentialClimateHabitat(species,mapAge,climateArchive,climateMesh,climateMaxTimeMyr);
  potentialHabitatCache.set(key,habitat);
  while(potentialHabitatCache.size>5)potentialHabitatCache.delete(potentialHabitatCache.keys().next().value);
  return habitat;
 }
 function historicalHabitabilityFor(species){
  if(!species||!climateArchive?.frames?.length||!climateMesh?.xyz)return{status:"climate-unavailable",windows:[],sampledFrames:0};
  const signature=JSON.stringify(species.environmentalPreferences||{});
  const key=species.id+"|"+signature+"|"+String(climateMaxTimeMyr)+"|"+String(climateArchive.frames.length);
  if(historicalHabitabilityCache.has(key))return historicalHabitabilityCache.get(key);
  const result=findClimateHabitabilityWindows(species,climateArchive,climateMesh,climateMaxTimeMyr);
  historicalHabitabilityCache.set(key,result);
  while(historicalHabitabilityCache.size>30)historicalHabitabilityCache.delete(historicalHabitabilityCache.keys().next().value);
  return result;
 }
 function drawContinuousMeshField(context,values,width,height,color,maxAlpha,style={}){
  const count=Number(climateMesh?.numCells)||0;
  if(!count||!climateMesh?.xyz||!values||values.length<count)return;
  if(!biosphereFieldCanvas)biosphereFieldCanvas=document.createElement("canvas");
  const layer=biosphereFieldCanvas;
  if(layer.width!==Math.max(1,Math.ceil(width))||layer.height!==Math.max(1,Math.ceil(height))){
   layer.width=Math.max(1,Math.ceil(width));layer.height=Math.max(1,Math.ceil(height));
  }
  const field=layer.getContext("2d");
  field.clearRect(0,0,layer.width,layer.height);
  const cellRadius=Math.max(2,Math.min(12,Math.sqrt(4*Math.PI/count)*width/(2*Math.PI)*1.5));
  const radius=cellRadius*(style.radiusScale??1.65);
  const [red,green,blue]=color;
  for(let i=0;i<count;i++){
   const value=Number(values[i])||0;
   if(value<=0)continue;
   const offset=i*3;
   const lon=Math.atan2(climateMesh.xyz[offset+1],climateMesh.xyz[offset])*180/Math.PI;
   const lat=Math.asin(Math.max(-1,Math.min(1,climateMesh.xyz[offset+2])))*180/Math.PI;
   const point=projectGeographic(lon,lat,width,height);
   if(!point.inside)continue;
   const alpha=Math.max(0,Math.min(maxAlpha,value*maxAlpha));
   field.fillStyle="rgba("+red+","+green+","+blue+","+alpha+")";
   field.beginPath();field.arc(point.x,point.y,radius,0,Math.PI*2);field.fill();
  }
  const blur=Number(style.blur);
  context.save();
  if(blur>0)context.filter="blur("+Math.max(.5,Math.min(10,cellRadius*blur))+"px)";
  context.drawImage(layer,0,0,width,height);
  context.restore();
 }
 function drawPotentialHabitat(context,species,width,height){
  if(!showPotentialHabitat||!species)return null;
  const habitat=potentialHabitatFor(species);
  if(!habitat||habitat.status!=="measured")return habitat;
  const values=new Float32Array(Number(climateMesh?.numCells)||0);
  for(const cellId of habitat.suitableCellIds||[])if(cellId>=0&&cellId<values.length)values[cellId]=1;
  drawContinuousMeshField(context,values,width,height,[97,205,166],.13,{radiusScale:1.05,blur:0});
  return habitat;
 }
 function activeEvolutionResult(){
  return(data.evolutionarySimulations||[]).find(item=>item.id===activeEvolutionResultId)||null;
 }
 function evolutionSnapshotAtAge(result,age){
  const snapshots=result?.snapshots||[];if(!snapshots.length)return null;
  return snapshots.reduce((best,item)=>Math.abs(Number(item.ageMyr)-age)<Math.abs(Number(best.ageMyr)-age)?item:best,snapshots[0]);
 }
 function drawEvolutionPopulation(context,width,height){
  const result=activeEvolutionResult();
  if(!result||!climateMesh?.xyz||result.meshFingerprint!==climateMeshFingerprint)return;
  const targetSpeciesId=selectedSpeciesId||evolutionOverlaySpeciesId||
   (result.constraints||[]).find(item=>item.type==="occurrence")?.speciesId;
  if(!targetSpeciesId)return;
  const snapshot=evolutionSnapshotAtAge(result,mapAge);if(!snapshot)return;
  const records=(snapshot.lineages||[]).filter(item=>item.speciesId===targetSpeciesId&&item.cellPopulation?.values);
  if(!records.length)return;
  const count=Number(climateMesh.numCells)||0;
  if(!count||climateMesh.xyz.length<count*3)return;
  const abundance=new Float32Array(count);let maximum=0;
  let reconstructedOnly=true;
  for(const record of records){
   if(record.reconstruction!=="backcast")reconstructedOnly=false;
   const packed=record.cellPopulation.values,scale=Number(record.cellPopulation.scale)||1;
   if(!packed||packed.length<count)continue;
   for(let i=0;i<count;i++){const value=packed[i]*scale;abundance[i]+=value;if(value>maximum)maximum=value;}
  }
  if(maximum<=0)return;
  const intensity=new Float32Array(count);
  for(let i=0;i<count;i++)if(abundance[i]>0)intensity[i]=Math.max(.08,Math.min(1,Math.log1p(abundance[i])/Math.log1p(maximum)));
  // Keep the range legible without obscuring the underlying geological terrain.
  // Retrodictive backcasts are deliberately fainter than forward demographic output.
  drawContinuousMeshField(context,intensity,width,height,[237,146,79],reconstructedOnly?.22:.36,{radiusScale:1.12,blur:0});
 }
 function drawLocationPin(context,x,y,color="#e8c16d"){
  context.save();context.translate(x,y);
  context.beginPath();context.moveTo(0,9);context.bezierCurveTo(-2,4,-8,-1,-8,-6);
  context.arc(0,-6,8,Math.PI,0,false);context.bezierCurveTo(8,-1,2,4,0,9);
  context.closePath();context.fillStyle=color;context.fill();
  context.beginPath();context.arc(0,-6,2.5,0,Math.PI*2);context.fillStyle="#17242b";context.fill();
  context.restore();
 }
 function drawBiosphereOverlay(){
  if(destroyed)return;
  const bounds=mapCanvas.getBoundingClientRect();if(!bounds.width||!bounds.height)return;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  const width=Math.max(1,Math.round(bounds.width*ratio)),height=Math.max(1,Math.round(bounds.height*ratio));
  if(overlay.width!==width||overlay.height!==height){overlay.width=width;overlay.height=height;}
  const context=overlay.getContext("2d");
  context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,bounds.width,bounds.height);
  drawEvolutionPopulation(context,bounds.width,bounds.height);
  const previewSpecies=speciesById(habitatPreviewSpeciesId||constraintCapture?.speciesId);
  if(showPotentialHabitat&&previewSpecies)drawPotentialHabitat(context,previewSpecies,bounds.width,bounds.height);
  const pinSpeciesId=selectedSpeciesId||constraintCapture?.speciesId||null;
  const pinTolerance=Math.max(.002,climateMaxTimeMyr/Math.max(2,climateArchive?.frames?.length||2)*.16);
  for(const pin of data.evolutionConstraints||[]){
   if(pin.type!=="occurrence"||Math.abs(Number(pin.ageMyr)-mapAge)>pinTolerance)continue;
   if(pinSpeciesId&&pin.speciesId!==pinSpeciesId)continue;
   const projected=projectGeographic(Number(pin.lon),Number(pin.lat),bounds.width,bounds.height);
   if(projected.inside)drawLocationPin(context,projected.x,projected.y,pin.speciesId===selectedSpeciesId?"#f0c56e":"#8ec7d4");
  }
 }
 function projectedPoint(longitude,latitude,width,height,wrapLongitude=true){
  let lon=(longitude-mapView.centralMeridian)*Math.PI/180;
  if(wrapLongitude){
   while(lon>Math.PI)lon-=Math.PI*2;
   while(lon< -Math.PI)lon+=Math.PI*2;
  }
  let lat=(mapView.flipPoles?-latitude:latitude)*Math.PI/180;
  const aspect=width/height,mapAspect=mapView.projection==="equal-earth"?2.055:2;
  let px,py;
  if(mapView.projection==="equal-earth"){
   const theta=Math.asin(Math.sqrt(3)/2*Math.sin(lat));
   const t2=theta*theta,t6=t2*t2*t2,t8=t6*t2;
   const a1=1.340264,a2=-.081106,a3=.000893,a4=.003796;
   const denominator=3*(a1+3*a2*t2+7*a3*t6+9*a4*t8);
   px=(2*Math.sqrt(3)*Math.cos(theta)*lon/denominator)/2.70663;
   py=(theta*(a1+a2*t2+a3*t6+a4*t8))/1.31736;
  }else{
   px=lon/Math.PI;
   py=lat/(Math.PI/2);
  }
  const qx=aspect>mapAspect?px*mapAspect/aspect:px;
  const qy=aspect>mapAspect?py:py*aspect/mapAspect;
  return{x:(qx+1)*width/2,y:(1-qy)*height/2,inside:Math.abs(px)<=1.001&&Math.abs(py)<=1.001};
 }
 function projectGeographic(longitude,latitude,width,height){
  return projectedPoint(longitude,latitude,width,height);
 }
 function screenToGeographic(event){
  const bounds=mapCanvas.getBoundingClientRect(),aspect=bounds.width/bounds.height;
  let projectedX=(event.clientX-bounds.left)/bounds.width*2-1;
  let projectedY=1-(event.clientY-bounds.top)/bounds.height*2;
  const mapAspect=mapView.projection==="equal-earth"?2.055:2;
  if(aspect>mapAspect)projectedX*=aspect/mapAspect;
  else projectedY*=mapAspect/aspect;
  if(Math.abs(projectedX)>1||Math.abs(projectedY)>1)return null;
  let longitude,latitude;
  if(mapView.projection==="equal-earth"){
   const x=projectedX*2.70663,y=projectedY*1.31736;
   let theta=y;
   const a1=1.340264,a2=-.081106,a3=.000893,a4=.003796;
   for(let i=0;i<6;i++){
    const t2=theta*theta,t6=t2*t2*t2,t8=t6*t2;
    const value=theta*(a1+a2*t2+a3*t6+a4*t8)-y;
    const derivative=a1+3*a2*t2+7*a3*t6+9*a4*t8;
    theta-=value/derivative;
   }
   const t2=theta*theta,t6=t2*t2*t2,t8=t6*t2;
   const denominator=3*(a1+3*a2*t2+7*a3*t6+9*a4*t8);
   latitude=Math.asin(Math.max(-1,Math.min(1,2/Math.sqrt(3)*Math.sin(theta))));
   longitude=x*denominator/(2*Math.sqrt(3)*Math.cos(theta));
  }else{
   longitude=projectedX*Math.PI;
   latitude=projectedY*Math.PI/2;
  }
  if(!Number.isFinite(longitude)||!Number.isFinite(latitude))return null;
  let lon=longitude*180/Math.PI+mapView.centralMeridian;
  lon=normalizeLongitude(lon);
  let lat=latitude*180/Math.PI;
  if(mapView.flipPoles)lat=-lat;
  return{lon:Number(lon.toFixed(4)),lat:Number(lat.toFixed(4))};
 }
 function nearestClimateCell(point){
  const count=Number(climateMesh?.numCells)||0,xyz=climateMesh?.xyz;
  if(!count||!xyz||xyz.length<count*3)return -1;
  const lon=point.lon*Math.PI/180,lat=point.lat*Math.PI/180;
  const x=Math.cos(lat)*Math.cos(lon),y=Math.cos(lat)*Math.sin(lon),z=Math.sin(lat);
  let best=-1,bestDot=-Infinity;
  for(let i=0;i<count;i++){
   const dot=xyz[i*3]*x+xyz[i*3+1]*y+xyz[i*3+2]*z;
   if(dot>bestDot){bestDot=dot;best=i;}
  }
  return best;
 }
 function handleMapClick(event){
  if(destroyed||!constraintCapture)return;
  const bounds=mapCanvas.getBoundingClientRect();
  const clickX=event.clientX-bounds.left,clickY=event.clientY-bounds.top;
  const activeSpeciesId=constraintCapture.speciesId;
  const pinTolerance=Math.max(.002,climateMaxTimeMyr/Math.max(2,climateArchive?.frames?.length||2)*.16);
  const removablePin=(data.evolutionConstraints||[])
   .filter(item=>item.type==="occurrence"&&item.speciesId===activeSpeciesId&&Math.abs(Number(item.ageMyr)-mapAge)<=pinTolerance)
   .map(item=>({item,point:projectGeographic(Number(item.lon),Number(item.lat),bounds.width,bounds.height)}))
   .filter(entry=>entry.point.inside)
   .map(entry=>({...entry,distance:Math.hypot(entry.point.x-clickX,entry.point.y-clickY)}))
   .filter(entry=>entry.distance<=13)
   .sort((a,b)=>a.distance-b.distance)[0];
  if(removablePin){
   data.evolutionConstraints=data.evolutionConstraints.filter(item=>item.id!==removablePin.item.id);
   invalidateCurrentEvolutionSelection();evolutionOverlaySpeciesId=activeSpeciesId;
   potentialHabitatCache.clear();save();
   saveStatus.textContent="Location pin removed · "+displaySpeciesName(speciesById(activeSpeciesId))+".";
   renderDetails();renderTree();drawBiosphereOverlay();
   return;
  }
  const point=screenToGeographic(event);if(!point)return;
  const species=speciesById(constraintCapture.speciesId);
  if(!species){constraintCapture=null;saveStatus.textContent="The selected species no longer exists.";renderDetails();return;}
  if(hasClimatePreferences(species)){
   const habitat=potentialHabitatFor(species),cellId=nearestClimateCell(point);
   if(habitat?.status!=="measured"||!habitat.suitableCellIds?.includes(cellId)){
    saveStatus.textContent="That location is outside this species' climate preferences at "+formatBioAge(mapAge)+". Choose a highlighted area.";return;
   }
  }
  const duplicate=(data.evolutionConstraints||[]).some(item=>item.type==="occurrence"&&
   item.speciesId===species.id&&Math.abs(Number(item.ageMyr)-mapAge)<1e-5&&
   Math.abs(Number(item.lon)-point.lon)<1e-4&&Math.abs(Number(item.lat)-point.lat)<1e-4);
  if(duplicate){saveStatus.textContent="An occurrence pin already exists for this species at this location and date.";return;}
  data.evolutionConstraints=data.evolutionConstraints||[];
  data.evolutionConstraints.push({
   id:crypto.randomUUID(),type:"occurrence",speciesId:species.id,
   ageMyr:mapAge,lon:point.lon,lat:point.lat,hard:true,createdAt:new Date().toISOString()
  });
  habitatPreviewSpeciesId=species.id;showPotentialHabitat=true;
  invalidateCurrentEvolutionSelection();evolutionOverlaySpeciesId=species.id;potentialHabitatCache.clear();save();
  saveStatus.textContent="Location pin added · "+displaySpeciesName(species)+" at "+formatBioAge(mapAge)+".";
  renderDetails();renderTree();drawBiosphereOverlay();
 }
 mapCanvas.addEventListener("click",handleMapClick);
 overlayObserver=new ResizeObserver(drawBiosphereOverlay);overlayObserver.observe(mapCanvas);

 function emptyState(title,description,buttonLabel,callback){
  const box=element("div","atlas-bio-empty");
  box.append(element("strong","",title),element("p","",description));
  if(buttonLabel&&callback){const button=action(buttonLabel,"atlas-bio-button atlas-bio-primary");button.addEventListener("click",callback);box.append(button);}
  return box;
 }
 function makeFormField(label,value,tag="input",rows=3){
  const control=tag==="textarea"?textarea(value,rows):input(value);
  return{control,wrapper:field(label,control)};
 }
 function makeBodyPlanField(groupValue,selectedId){
  const control=element("select","atlas-bio-input");
  const summary=element("small","atlas-bio-muted");
  function refresh(group=groupValue,id=selectedId){
   const options=getBodyPlans(group);
   control.replaceChildren();
   for(const plan of options)control.append(new Option(plan.name,plan.id));
   const chosen=options.find(plan=>plan.id===id)||options[0]||null;
   control.value=chosen?.id||"";
   summary.textContent=chosen?chosen.architecture+" "+chosen.fixedFeatures:"No hardcoded body plan is available for this organism group.";
   selectedId=chosen?.id||"";
  }
  refresh(groupValue,selectedId);
  control.addEventListener("change",()=>{
   const plan=getBodyPlan(control.value);
   summary.textContent=plan?plan.architecture+" "+plan.fixedFeatures:"";
   selectedId=control.value;
  });
  return{control,wrapper:field("BODY PLAN",control),summary,refresh,value:()=>control.value,definition:()=>getBodyPlan(control.value)};
 }
 function buildPhenotypePrompt(species,values={}){
  const parentIds=Array.isArray(species.parentSpeciesIds)?species.parentSpeciesIds:[];
  const parents=parentIds.map(speciesById).filter(Boolean);
  const parentContext=parents.length?parents.map(parent=>[
   displaySpeciesName(parent),
   "Phenotype: "+(parent.description||"No phenotype description recorded."),
   "Body architecture: "+(getBodyPlan(parent.bodyPlanId)?.name||parent.bodyPlan||"unspecified"),
   parent.bodyPlan||"",
   "Locomotion: "+(parent.locomotion||"unspecified"),
   "Diet: "+(parent.diet||"unspecified"),
   "Habitat: "+(parent.habitat||"unspecified")
  ].filter(Boolean).join("\n")).join("\n\n"):"No direct ancestor is recorded. Use the selected hardcoded body architecture as the starting structure.";
  const plan=getBodyPlan(values.bodyPlanId||species.bodyPlanId)||getBodyPlan(inferBodyPlanId(species));
  const relationships=(data.relationships||[]).filter(item=>
   item.sourceSpeciesId===species.id||item.targetSpeciesId===species.id
  ).map(item=>{
   const outgoing=item.sourceSpeciesId===species.id;
   const other=speciesById(outgoing?item.targetSpeciesId:item.sourceSpeciesId);
   if(!other)return"";
   return relationLabel(item.type)+(outgoing?" this species → ":" this species ← ")+displaySpeciesName(other)+
    (other.description?"\nOther species phenotype: "+other.description:"")+
    (item.description?"\nRelationship notes: "+item.description:"");
  }).filter(Boolean);
  const magicRules=String(world?.metaphysics||"").trim();
  const enabledFields=(magicalConfiguration?.sources||[]).filter(item=>item.enabled!==false);
  const fieldContext=enabledFields.map(item=>{
   const definition=MAGICAL_FIELD_DEFINITIONS[item.type];
   return"- "+item.name+" · "+(definition?.name||item.type)+": "+(definition?.description||"No further field description is available.");
  });
  const materials=(magicalConfiguration?.materials||[]).map(item=>{
   const affinity=(item.sourceIds||[]).map(id=>(magicalConfiguration?.sources||[]).find(field=>field.id===id)?.name).filter(Boolean);
   return"- "+item.name+" ("+item.category+", "+item.formation+" formation)"+(affinity.length?"; associated fields: "+affinity.join(", "):"");
  });
  const environment=values.environmentalPreferences||species.environmentalPreferences||{};
  const range=(min,max,suffix)=>{
   if(min==null&&max==null)return"unrestricted";
   if(min==null)return"at most "+max+" "+suffix;
   if(max==null)return"at least "+min+" "+suffix;
   return min+" to "+max+" "+suffix;
  };
  return[
   "WORLD MAGIC SYSTEM AND METAPHYSICS",
   magicRules||"No written magic rules have been supplied. Do not invent magical rules or assume magic is present.",
   "",
   "MAGICAL GEOGRAPHY AND MATERIALS ALREADY CONFIGURED FOR THIS PLANET",
   fieldContext.length?fieldContext.join("\n"):"No enabled magical fields are configured.",
   materials.length?materials.join("\n"):"No magical materials are configured.",
   "These fields and materials describe the existing planetary magical environment. They do not define new spell rules. Follow the written metaphysics for what magic can do.",
   "",
   "BIOLOGICAL DESIGN TASK",
   "Species: "+displaySpeciesName(species),
   "Organism group: "+String(values.taxonomicGroup||species.taxonomicGroup||"animal"),
   "Hardcoded body architecture: "+(plan?.name||"unspecified"),
   plan?plan.architecture+" "+plan.fixedFeatures+" Variable features: "+plan.variableFeatures:"",
   "Ancestor species and inherited phenotype:",
   parentContext,
   "Ecological role: "+(values.ecologicalRole??species.ecologicalRole??"not specified"),
   "Diet: "+(values.diet??species.diet??"not specified"),
   "Habitat: "+(values.habitat??species.habitat??"not specified"),
   "Locomotion: "+(values.locomotion??species.locomotion??"not specified"),
   "Climate tolerance: temperature "+range(environment.temperatureC?.min,environment.temperatureC?.max,"°C")+
    "; annual precipitation "+range(environment.precipitationMmYr?.min,environment.precipitationMmYr?.max,"mm/year")+
    "; surface "+(environment.surface||"any"),
   "Size and other design constraints: "+(values.designConstraints??species.designConstraints??"none supplied"),
   "Existing ecological relationships:",
   relationships.length?relationships.join("\n\n"):"No ecological relationships have been recorded yet. Do not invent specific prey or partners.",
   "Dated occurrence evidence: "+((data.evolutionConstraints||[]).filter(item=>item.type==="occurrence"&&item.speciesId===species.id)
    .map(item=>formatBioAge(item.ageMyr)+" at "+Number(item.lat).toFixed(2)+"°, "+Number(item.lon).toFixed(2)+"°").join("; ")||"No occurrence pins recorded yet."),
   "",
   "DESIGN PRINCIPLES",
   "Make the minimum possible changes to the ancestor's phenotype while meeting the descendant's ecological requirements. Preserve the selected hardcoded body architecture. Do not invent a different limb arrangement, symmetry, skeleton, or body organization. Adapt proportions, limb lengths, size, muscle distribution, feeding structures, senses, covering, physiology, and behavior within that architecture.",
   "Some species in this universe evolve to use magic, but most do not. Magical adaptations should be uncommon and only included when a convincing ecological advantage exists and the established rules permit them. Do not invent new magical laws, powers, or materials.",
   "",
   "OUTPUT",
   "Write one coherent, detailed natural-language biological phenotype description for this species. Cover appearance, proportions, anatomy, locomotion, feeding and hunting adaptations, senses, defenses, physiology, behavior, and magical adaptations only if present. Explain how distinctive features serve its ecological role.",
   "The consumer is another AI that will portray this organism in an RPG setting. Give it concrete, observable visual and behavioral details, not game mechanics, lore, a scene, or an encounter.",
   "Return continuous descriptive prose only. Do not return JSON, tables, field labels, bullet-point stat blocks, numerical measurements, body-mass figures, or simulation parameters. Use qualitative descriptions of size and proportions.",
   values.currentDescription?.trim()?"Existing description to preserve and refine without contradicting: "+values.currentDescription.trim():"No phenotype description has been written yet."
  ].filter(Boolean).join("\n");
 }
 async function requestPhenotypeDescription(species,values){
  if(!window.__generateTextAvailable||typeof window.generateText!=="function")
   throw new Error("AI text generation is not imported. Write the phenotype description manually.");
  const prompt=buildPhenotypePrompt(species,values);
  let callbackText="";
  const generated=await window.generateText({
   instruction:"Continue the supplied biological design brief by writing only the phenotype description. This is text completion, not a conversation. Do not return structured data or discuss the prompt.",
   startWith:prompt+"\n\nPhenotype description:\n",
   stopSequences:[],hideStartWith:true,endButtons:"none",
   onStart(value){if(typeof value==="string")callbackText=value;else if(typeof value?.text==="string")callbackText=value.text;},
   onChunk(value){if(typeof value==="string")callbackText+=value;else if(typeof value?.text==="string")callbackText+=value.text;},
   render(value){
    if(typeof value==="string"){callbackText=value;return value;}
    if(typeof value?.text==="string"){callbackText=value.text;return value.text;}
    return"";
   },
   onFinish(value){
    if(typeof value==="string")callbackText=value;
    else if(typeof value?.text==="string")callbackText=value.text;
    else if(typeof value?.generatedText==="string")callbackText=value.generatedText;
   }
  });
  let result=typeof generated==="string"?generated:
   typeof generated?.text==="string"?generated.text:
   typeof generated?.output_text==="string"?generated.output_text:
   typeof generated?.generatedText==="string"?generated.generatedText:
   typeof generated?.content==="string"?generated.content:
   Array.isArray(generated?.content)?generated.content.map(part=>part?.text||"").join("\n"):"";
  if(!String(result||"").trim())result=callbackText;
  result=String(result||"").trim();
  if(result.startsWith(prompt))result=result.slice(prompt.length).trim();
  const marker=result.lastIndexOf("Phenotype description:");
  if(marker>=0)result=result.slice(marker+"Phenotype description:".length).trim();
  if(!result)throw new Error("The model returned an empty phenotype description.");
  if(/^\s*[\[{]/.test(result))throw new Error("The model returned structured data instead of descriptive prose. Try again or write the description manually.");
  return result;
 }

 function renderTree(){
  treeBody.replaceChildren();
   if(!data.species.length){
   treeBody.append(emptyState("No species yet","Create an organism to begin building its evolutionary tree.","Create species",()=>openEditor("species")));
   return;
  }
  const svg=svgElement("svg",{
   class:"atlas-bio-tree-svg",
   "aria-label":"Evolutionary lineage history, oldest at the top and present at the bottom",
   role:"group",preserveAspectRatio:"xMinYMin meet"
  });
  svg.setAttribute("tabindex","0");
  const group=svgElement("g",{});svg.append(group);treeBody.append(svg);treeSvg=svg;treeGroup=group;
  const byId=new Map(data.species.map(item=>[item.id,item]));
  const children=new Map(data.species.map(item=>[item.id,[]]));
  for(const species of data.species){
   for(const parentId of species.parentSpeciesIds||[]){
    if(children.has(parentId))children.get(parentId).push(species.id);
   }
  }

  const span=Math.max(1,Number(climateMaxTimeMyr)||300);
  const top=48,bottom=940,axisX=45,laneStart=88,laneSpacing=174,labelWidth=148;
  const yForAge=age=>top+(span-Math.clamp(Number(age)||0,0,span))/span*(bottom-top);
  // Pins are dated occurrences, not birth dates. A blank origin remains
  // open-ended across the archived history.
  const firstAppearance=species=>{
   if(species?.originAgeMyr==null)return span;
   const origin=Math.max(0,Math.min(span,Number(species.originAgeMyr)));
   const oldestPin=(data.evolutionConstraints||[]).filter(item=>item.type==="occurrence"&&item.speciesId===species?.id)
    .reduce((oldest,item)=>Math.max(oldest,Number(item.ageMyr)||0),0);
   return oldestPin>origin+1e-5?span:origin;
  };
  const positions=new Map(),visiting=new Set();let leaf=0;
  function place(id){
   if(positions.has(id))return positions.get(id).x;
   if(visiting.has(id))return laneStart+leaf++*laneSpacing;
   visiting.add(id);
   const childIds=(children.get(id)||[]).slice().sort((a,b)=>
    firstAppearance(byId.get(b))-firstAppearance(byId.get(a)));
   const childXs=childIds.map(place);
   const x=childXs.length?childXs.reduce((sum,value)=>sum+value,0)/childXs.length:laneStart+leaf++*laneSpacing;
   const species=byId.get(id);
   const birth=firstAppearance(species);
   const death=species?.extinctionAgeMyr==null?0:Math.clamp(Number(species.extinctionAgeMyr),0,span);
   positions.set(id,{x,birth,death,yBirth:yForAge(birth),yDeath:yForAge(death)});
   visiting.delete(id);return x;
  }
  const roots=data.species.filter(item=>!(item.parentSpeciesIds||[]).some(id=>byId.has(id)));
  roots.sort((a,b)=>firstAppearance(b)-firstAppearance(a)).forEach(item=>place(item.id));
  for(const species of data.species)if(!positions.has(species.id))place(species.id);

  const width=Math.max(720,laneStart+Math.max(1,leaf)*laneSpacing+labelWidth+26);
  const height=990;
  svg.setAttribute("viewBox","0 0 "+width+" "+height);
  svg.setAttribute("width",String(width));svg.setAttribute("height",String(height));
  svg.style.width=width+"px";svg.style.height=height+"px";
  const axisBottom=bottom+8;

  // Time runs down the vertical axis: deep past at the top, present at the bottom.
  group.append(svgElement("path",{
   d:"M "+axisX+" "+top+" V "+axisBottom,class:"atlas-bio-tree-axis"
  }));
  for(const fraction of [0,.25,.5,.75,1]){
   const y=top+(bottom-top)*fraction,age=span*(1-fraction);
   group.append(svgElement("path",{
    d:"M "+(axisX-4)+" "+y+" H "+(axisX+4),class:"atlas-bio-tree-tick"
   }));
   const label=age>=1000?(age/1000).toFixed(1)+" Ga":Math.round(age)+" Ma";
   const text=svgElement("text",{
    x:axisX-8,y:y+3,class:"atlas-bio-tree-axis-label","text-anchor":"end"
   });
   text.textContent=fraction===1?"Present":label;group.append(text);
  }
  // A movable horizontal guide keeps the tree aligned with the map's selected era.
  const ageMarker=svgElement("path",{
   d:"M "+axisX+" "+yForAge(mapAge)+" H "+(width-16),
   class:"atlas-bio-tree-current-age","data-current-age":"true"
  });
  ageMarker.setAttribute("data-axis-end",String(width-16));
  group.append(ageMarker);

  // Parent lifelines continue through time; each descendant branches sideways at its first appearance.
  for(const species of data.species){
   const child=positions.get(species.id);if(!child)continue;
   for(const parentId of species.parentSpeciesIds||[]){
    const parent=positions.get(parentId);if(!parent)continue;
    const branchAge=child.birth,branchY=yForAge(branchAge);
    const invalid=branchAge>parent.birth+1e-4||branchAge<parent.death-1e-4;
    const mid=(parent.x+child.x)/2;
    group.append(svgElement("path",{
     d:"M "+parent.x+" "+branchY+" C "+mid+" "+branchY+", "+mid+" "+branchY+", "+child.x+" "+branchY,
     class:"atlas-bio-tree-link"+(invalid?" inconsistent":"")
    }));
    group.append(svgElement("circle",{
     cx:parent.x,cy:branchY,r:2.8,class:"atlas-bio-tree-branch-point"
    }));
   }
  }

  for(const species of data.species){
   const pos=positions.get(species.id);if(!pos)continue;
   const exists=mapAge<=pos.birth+1e-5&&speciesExistsAtAge(species,mapAge);
   const node=svgElement("g",{
    class:"atlas-bio-tree-node"+(species.id===selectedSpeciesId?" selected":"")+(exists?"":" inactive"),
    "data-species-id":species.id,tabindex:"0",role:"button",
    "aria-label":"Select "+displaySpeciesName(species)
   });
   // The vertical stem is the species' lifespan; labels sit just below its first appearance.
   node.append(svgElement("path",{
    d:"M "+pos.x+" "+pos.yBirth+" V "+Math.max(pos.yBirth+5,pos.yDeath),
    class:"atlas-bio-life-line"
   }));
   node.append(svgElement("circle",{
    cx:pos.x,cy:pos.yBirth,r:3.2,class:"atlas-bio-tree-origin-point"
   }));
   for(const pin of (data.evolutionConstraints||[]).filter(item=>item.type==="occurrence"&&item.speciesId===species.id)){
    const pinY=yForAge(pin.ageMyr);
    if(pinY<pos.yBirth-1||pinY>pos.yDeath+1)continue;
    const marker=svgElement("circle",{cx:pos.x,cy:pinY,r:4.2,class:"atlas-bio-tree-pin"});
    const tooltip=svgElement("title",{});
    tooltip.textContent=formatBioAge(pin.ageMyr)+" · "+Number(pin.lat).toFixed(2)+"°, "+Number(pin.lon).toFixed(2)+"°";
    marker.append(tooltip);node.append(marker);
   }
   if(species.extinctionAgeMyr!=null){
    node.append(svgElement("path",{d:"M "+(pos.x-10)+" "+pos.yDeath+" H "+(pos.x+10),class:"atlas-bio-extinction-marker"}));
   }
   const labelY=Math.clamp(pos.yBirth+7,top+4,bottom-35);
   node.append(svgElement("rect",{
    x:pos.x+8,y:labelY,width:labelWidth,height:34,rx:3,class:"atlas-bio-node-shape"
   }));
   const name=svgElement("text",{
    x:pos.x+14,y:labelY+13,class:"atlas-bio-node-name"
   });
   name.textContent=displaySpeciesName(species);node.append(name);
   const meta=svgElement("text",{
    x:pos.x+14,y:labelY+25,class:"atlas-bio-node-meta"
   });
   meta.textContent=String(species.taxonomicGroup||"organism").toUpperCase()+
    (species.civilizationBuilder?" · SAPIENT":"")+" · "+(data.evolutionConstraints||[]).filter(item=>item.type==="occurrence"&&item.speciesId===species.id).length+" PINS";
   node.append(meta);group.append(node);
   node.addEventListener("click",event=>{event.stopPropagation();selectSpecies(species.id);});
   node.addEventListener("keydown",event=>{
    if(event.key==="Enter"||event.key===" "){event.preventDefault();selectSpecies(species.id);}
   });
  }
  for(const extinction of data.extinctionEvents||[]){
   const y=yForAge(extinction.ageMyr);
   const barrier=svgElement("path",{
    d:"M "+(axisX+4)+" "+y+" H "+(width-12),
    class:"atlas-bio-extinction-barrier",
    "data-extinction-event-id":extinction.id
   });
   const tooltip=svgElement("title",{});
   tooltip.textContent=(extinction.name||"Mass extinction event")+" · "+formatBioAge(extinction.ageMyr)+
    " · "+Math.round(Number(extinction.severity||.5)*100)+"% target lineage loss";
   barrier.append(tooltip);group.append(barrier);
   const label=svgElement("text",{
    x:axisX+12,y:y-5,class:"atlas-bio-extinction-barrier-label"
   });
   label.textContent=(extinction.name||"MASS EXTINCTION").toUpperCase()+
    " · "+Math.round(Number(extinction.severity||.5)*100)+"%";
   group.append(label);
  }
  setTreeTransform();

  const svgPointFromClient=(clientX,clientY)=>{
   const matrix=svg.getScreenCTM();
   if(matrix){
    const point=svg.createSVGPoint();point.x=clientX;point.y=clientY;
    return point.matrixTransform(matrix.inverse());
   }
   const rect=svg.getBoundingClientRect(),view=svg.viewBox.baseVal;
   const scale=Math.min(rect.width/view.width,rect.height/view.height);
   const offsetX=(rect.width-view.width*scale)/2,offsetY=(rect.height-view.height*scale)/2;
   return{x:(clientX-rect.left-offsetX)/scale,y:(clientY-rect.top-offsetY)/scale};
  };
  svg.addEventListener("wheel",event=>{
   event.preventDefault();
   const point=svgPointFromClient(event.clientX,event.clientY);
   const old=treeTransform.scale,next=Math.clamp(old*Math.exp(-event.deltaY*.0012),.3,4);
   const worldX=(point.x-treeTransform.x)/old,worldY=(point.y-treeTransform.y)/old;
   treeTransform.scale=next;treeTransform.x=point.x-worldX*next;
   treeTransform.y=point.y-worldY*next;setTreeTransform();
  },{passive:false});
  svg.addEventListener("pointerdown",event=>{
   if(event.button!==0||event.target.closest?.("[data-species-id]"))return;
   const point=svgPointFromClient(event.clientX,event.clientY);
   treeDrag={pointerId:event.pointerId,start:point,tx:treeTransform.x,ty:treeTransform.y};
   svg.setPointerCapture(event.pointerId);svg.classList.add("dragging");event.preventDefault();
  });
  svg.addEventListener("pointermove",event=>{
   if(!treeDrag||treeDrag.pointerId!==event.pointerId)return;
   const point=svgPointFromClient(event.clientX,event.clientY);
   treeTransform.x=treeDrag.tx+point.x-treeDrag.start.x;
   treeTransform.y=treeDrag.ty+point.y-treeDrag.start.y;setTreeTransform();
  });
  const endDrag=event=>{
   if(!treeDrag||event.pointerId!==treeDrag.pointerId)return;
   treeDrag=null;svg.classList.remove("dragging");
  };
  svg.addEventListener("pointerup",endDrag);svg.addEventListener("pointercancel",endDrag);
 }
 function updateTreeTemporalState(){
  if(!treeGroup)return;
  const span=Math.max(1,Number(climateMaxTimeMyr)||300);
  const currentY=48+(span-Math.clamp(mapAge,0,span))/span*(940-48);
  const currentMarker=treeGroup.querySelector("[data-current-age]");
  if(currentMarker)currentMarker.setAttribute("d","M 45 "+currentY+" H "+(Number(currentMarker.getAttribute("data-axis-end"))||704));
  for(const node of treeGroup.querySelectorAll("[data-species-id]")){
   const species=speciesById(node.dataset.speciesId);if(!species)continue;
   const pinAges=(data.evolutionConstraints||[]).filter(item=>item.type==="occurrence"&&item.speciesId===species.id).map(item=>Number(item.ageMyr)).filter(Number.isFinite);
   const oldestPinAge=pinAges.length?Math.max(...pinAges):null;
   const declaredOrigin=species.originAgeMyr==null?null:Number(species.originAgeMyr);
   const originOverriddenByPin=Number.isFinite(declaredOrigin)&&oldestPinAge!==null&&oldestPinAge>declaredOrigin+1e-5;
   const inferredOrigin=declaredOrigin===null||originOverriddenByPin?span:declaredOrigin;
   const exists=originOverriddenByPin
    ?(species.extinctionAgeMyr==null||mapAge>=Number(species.extinctionAgeMyr)-1e-5)
    :(mapAge<=inferredOrigin+1e-5&&speciesExistsAtAge(species,mapAge));
   node.classList.toggle("inactive",!exists);
   const meta=node.querySelector(".atlas-bio-node-meta");if(!meta)continue;
   const temporalLabel=exists?"":(mapAge>inferredOrigin?"NOT YET EVOLVED":"EXTINCT");
   meta.textContent=temporalLabel||String(species.taxonomicGroup||"organism").toUpperCase()+
    (species.civilizationBuilder?" · SAPIENT":"")+" · "+(data.evolutionConstraints||[]).filter(item=>item.type==="occurrence"&&item.speciesId===species.id).length+" PINS";
  }
 }
 function climatePreferenceEditor(preferences){
  const value=preferences||{},temperature=value.temperatureC||{},precipitation=value.precipitationMmYr||{};
  const controls={
   temperatureMin:input(temperature.min??"","number"),
   temperatureMax:input(temperature.max??"","number"),
   precipitationMin:input(precipitation.min??"","number"),
   precipitationMax:input(precipitation.max??"","number"),
   surface:select(value.surface||"any",[["any","Land or ocean"],["land","Land"],["ocean","Ocean"]])
  };
  controls.temperatureMin.step="0.5";controls.temperatureMax.step="0.5";
  controls.precipitationMin.min="0";controls.precipitationMax.min="0";
  controls.precipitationMin.step="10";controls.precipitationMax.step="10";
  const grid=element("div","atlas-bio-preference-grid");
  grid.append(
   field("MIN TEMP · °C",controls.temperatureMin),
   field("MAX TEMP · °C",controls.temperatureMax),
   field("MIN RAIN · MM/YR",controls.precipitationMin),
   field("MAX RAIN · MM/YR",controls.precipitationMax)
  );
  const wrapper=element("div","atlas-bio-preferences");
  wrapper.append(grid,field("SURFACE",controls.surface));
  return{
   wrapper,controls,
   set(next={}){
    controls.temperatureMin.value=next.temperatureC?.min??"";
    controls.temperatureMax.value=next.temperatureC?.max??"";
    controls.precipitationMin.value=next.precipitationMmYr?.min??"";
    controls.precipitationMax.value=next.precipitationMmYr?.max??"";
    controls.surface.value=["land","ocean"].includes(next.surface)?next.surface:"any";
   },
   read(){
    const readNumber=control=>control.value.trim()===""?null:Number(control.value);
    return{
     temperatureC:{min:readNumber(controls.temperatureMin),max:readNumber(controls.temperatureMax)},
     precipitationMmYr:{min:readNumber(controls.precipitationMin),max:readNumber(controls.precipitationMax)},
     surface:controls.surface.value
    };
   }
  };
 }
 function renderClimateNiche(species){
  const section=element("section","atlas-bio-detail-section atlas-bio-climate-section");
  section.append(labeledHeading("CLIMATE PREFERENCES","The highlighted map shows where this species could live under the archived climate at the selected geological date."));
  if(!climateArchive?.frames?.length||!climateMesh?.xyz){
   section.append(element("p","atlas-bio-muted","The saved geological climate archive is unavailable."));return section;
  }
  if(!hasClimatePreferences(species)){
   section.append(element("p","atlas-bio-muted","Set temperature, rainfall, or land/ocean preferences to calculate historically suitable periods."));return section;
  }

  const history=historicalHabitabilityFor(species);
  const periods=element("div","atlas-bio-habitability-periods");
  periods.append(element("div","atlas-bio-habitability-heading","HISTORICALLY SUITABLE PERIODS"));
  if(history.status!=="measured"){
   periods.append(element("p","atlas-bio-muted","Habitability could not be calculated from the available climate frames."));
  }else if(!history.windows.length){
   periods.append(element("p","atlas-bio-muted","No archived climate frame satisfies all of these preferences."));
  }else{
   periods.append(element("p","atlas-bio-muted",history.windows.length+" suitable period"+(history.windows.length===1?"":"s")+
    " found across "+history.sampledFrames+" archived climate frames. These are climate opportunities, not evidence of actual species presence."));
   for(const window of history.windows.slice().reverse()){
    const row=element("div","atlas-bio-habitability-period");
    const copy=element("div","atlas-bio-habitability-period-copy");
    const ageLabel=Math.abs(window.endAgeMyr-window.startAgeMyr)<1e-5
     ?"~"+formatBioAge(window.startAgeMyr)
     :formatBioAge(window.endAgeMyr)+" – "+formatBioAge(window.startAgeMyr);
    copy.append(element("strong","",ageLabel));
    copy.append(element("span","",window.sampleCount+" climate frame"+(window.sampleCount===1?"":"s")+" · up to "+window.maxPercent.toFixed(1)+"% of surface suitable"));
    const go=action("Go","atlas-bio-button atlas-bio-subtle");
    go.title="Select "+formatBioAge(window.representativeAgeMyr)+" on the geological timeline";
    go.addEventListener("click",()=>onRequestAge?.(window.representativeAgeMyr));
    row.append(copy,go);periods.append(row);
   }
  }
  section.append(periods);

  const armed=constraintCapture?.speciesId===species.id;
  const active=showPotentialHabitat&&habitatPreviewSpeciesId===species.id;
  const place=action(armed?"Cancel pin placement":"Place location pin","atlas-bio-button atlas-bio-primary");
  place.addEventListener("click",()=>{
   if(armed)constraintCapture=null;
   else{constraintCapture={speciesId:species.id};habitatPreviewSpeciesId=species.id;showPotentialHabitat=true;}
   renderDetails();drawBiosphereOverlay();
  });
  section.append(place);
  const status=element("p","atlas-bio-muted atlas-bio-climate-pin-status",
   armed?"Pin placement armed. Choose a historically suitable period above or scrub the geological timeline; then click a highlighted region on the map.":
   active?"Suitable climate is highlighted at "+formatBioAge(mapAge)+". Place a pin at this date or select another historical period above.":
   "Choose Place location pin to highlight suitable climate and start placing dated locations.");
  section.append(status);
  if(active&&!armed){
   const hide=action("Hide climate overlay","atlas-bio-button atlas-bio-subtle");
   hide.addEventListener("click",()=>{showPotentialHabitat=false;habitatPreviewSpeciesId=null;renderDetails();drawBiosphereOverlay();});
   section.append(hide);
  }
  return section;
 }
 function hasClimatePreferences(species){
  const preferences=species.environmentalPreferences||{};
  const temperature=preferences.temperatureC||{},precipitation=preferences.precipitationMmYr||{};
  return temperature.min!=null||temperature.max!=null||precipitation.min!=null||
   precipitation.max!=null||preferences.surface==="land"||preferences.surface==="ocean";
 }
function renderEvolutionaryTraitsEditor(species){
  const traits=species.evolutionaryTraits||{};
  const form=element("form","atlas-bio-detail-section atlas-bio-evolution-traits");
  form.append(labeledHeading("HERITABLE TRAITS","These values are inherited by descendants. Selection and mutation can change them over geological time."));
  const definitions=[
   ["temperatureOptimumC","TEMPERATURE OPTIMUM · °C",-80,65,.5],
   ["temperatureBreadthC","TEMPERATURE TOLERANCE · °C",1,40,.5],
   ["precipitationOptimumMmYr","RAINFALL OPTIMUM · MM/YR",1,10000,10],
   ["precipitationBreadthLog10","RAINFALL TOLERANCE · LOG10",.08,1.7,.01],
   ["bodyMassKg","BODY MASS · KG",.0001,1000000,.1],
   ["dispersalKmPerMyr","DISPERSAL · KM/MYR",0,5000,1],
   ["adaptationRatePerMyr","ADAPTATION RATE / MYR",.001,.5,.001],
   ["growthRatePerMyr","REPRODUCTIVE GROWTH / MYR",.005,2,.005],
   ["predatorResistance","PREDATOR RESISTANCE",0,1,.01],
   ["foragingEfficiency","FORAGING EFFICIENCY",.3,2,.01],
   ["huntingEfficiency","HUNTING EFFICIENCY",.3,2,.01]
  ];
  const controls={};
  const grid=element("div","atlas-bio-preference-grid");
  for(const [key,label,min,max,step] of definitions){
   const control=input(traits[key]??"","number");
   control.min=String(min);control.max=String(max);control.step=String(step);control.required=true;
   controls[key]=control;grid.append(field(label,control));
  }
  const saveButton=action("Save traits","atlas-bio-button atlas-bio-primary");saveButton.type="submit";
  const cancel=action("Cancel","atlas-bio-button atlas-bio-subtle");
  cancel.addEventListener("click",()=>{editingEvolutionTraitsId=null;renderDetails();});
  form.append(grid,element("p","atlas-bio-muted","Rainfall tolerance is the standard deviation in log10 precipitation. A larger breadth means a more generalist niche."),element("div","atlas-bio-form-actions"));
  form.lastChild.append(saveButton,cancel);
  form.addEventListener("submit",event=>{
   event.preventDefault();const next={};
   for(const [key,label,min,max] of definitions){
    const value=Number(controls[key].value);
    if(!Number.isFinite(value)||value<min||value>max){saveStatus.textContent=label+" is outside its allowed range.";return;}
    next[key]=value;
   }
   species.evolutionaryTraits=next;editingEvolutionTraitsId=null;invalidateCurrentEvolutionSelection();save();renderDetails();
  });
  return form;
 }
 function preferencesFromTraitProfile(profile,surface="any"){
  const traits=profile||{};
  const temp=Number(traits.temperatureOptimumC)||15;
  const tempBreadth=Math.max(1,Number(traits.temperatureBreadthC)||12);
  const rainOpt=Math.max(1,Math.pow(10,Number(traits.logPrecipitationOptimum)||3));
  const rainBreadth=Math.max(.08,Number(traits.logPrecipitationBreadth)||.55);
  return{
   temperatureC:{min:Math.max(-80,temp-2.5*tempBreadth),max:Math.min(65,temp+2.5*tempBreadth)},
   precipitationMmYr:{
    min:Math.max(0,Math.pow(10,Math.log10(rainOpt)-2*rainBreadth)),
    max:Math.min(100000,Math.pow(10,Math.log10(rainOpt)+2*rainBreadth))
   },
   surface
  };
 }
 function speciesTraitProfile(profile,fallback={}){
  const value=profile||{};
  return{
   temperatureOptimumC:Number(value.temperatureOptimumC),
   temperatureBreadthC:Number(value.temperatureBreadthC),
   precipitationOptimumMmYr:Math.pow(10,Number(value.logPrecipitationOptimum)),
   precipitationBreadthLog10:Number(value.logPrecipitationBreadth),
   bodyMassKg:Math.pow(10,Number(value.logBodyMassKg)),
   dispersalKmPerMyr:Number(value.dispersalKmPerMyr),
   adaptationRatePerMyr:Number(fallback.adaptationRatePerMyr)||.035,
   growthRatePerMyr:Number(value.growthRatePerMyr)||.35,
   predatorResistance:Number(value.predatorResistance??.25),
   foragingEfficiency:Number(value.foragingEfficiency)||1,
   huntingEfficiency:Number(value.huntingEfficiency)||1
  };
 }
   function renderOccurrenceConstraints(species){
  const section=element("section","atlas-bio-detail-section atlas-bio-occurrence-section");
  const pins=(data.evolutionConstraints||[]).filter(item=>item.type==="occurrence"&&item.speciesId===species.id).slice().sort((a,b)=>Number(b.ageMyr)-Number(a.ageMyr));
  section.append(labeledHeading("LOCATION PINS",pins.length+" dated map pin"+(pins.length===1?"":"s")+". The simulator infers the distribution between them."));
  if(!pins.length)section.append(element("p","atlas-bio-muted","No locations pinned. Highlight suitable climate, scrub to a geological date, then click the map."));
  for(const pin of pins){
   const row=element("div","atlas-bio-relationship-row");
   const copy=element("span","",formatBioAge(pin.ageMyr)+" · "+Number(pin.lat).toFixed(2)+"°, "+Number(pin.lon).toFixed(2)+"°");
   const jump=action("Go","atlas-bio-button atlas-bio-subtle");jump.addEventListener("click",()=>onRequestAge?.(Number(pin.ageMyr)));
   const remove=action("×","atlas-bio-icon-button");remove.title="Remove location pin";
   remove.addEventListener("click",()=>{data.evolutionConstraints=data.evolutionConstraints.filter(item=>item.id!==pin.id);invalidateCurrentEvolutionSelection();save();renderTree();renderDetails();drawBiosphereOverlay();});
   row.append(copy,jump,remove);section.append(row);
  }
  return section;
 }
function makeBiologicalTraitFields(group,initial={}){
 const wrapper=element("div","atlas-bio-preference-grid atlas-bio-biological-traits");let controls=[];
 const refresh=(nextGroup,values=initial)=>{wrapper.replaceChildren();controls=[];for(const definition of getBiologicalTraitSchema(nextGroup)){
  const control=select(values?.[definition.id]||definition.default,definition.options);controls.push([definition.id,control]);wrapper.append(field(definition.label,control));}};
 refresh(group,initial);
 return{wrapper,refresh(nextGroup,values){refresh(nextGroup,normalizeBiologicalTraits(nextGroup,values||this.read()));},
  read(){return Object.fromEntries(controls.map(([id,control])=>[id,control.value]));}};
}

function renderSpeciesDetails(species){
  setDetailsTitle("SPECIES DETAILS");
  const form=element("form","atlas-bio-form");
  const originalEvolutionInputs=JSON.stringify({
   taxonomicGroup:species.taxonomicGroup,diet:species.diet,biologicalTraits:species.biologicalTraits,
   environmentalPreferences:species.environmentalPreferences,
   evolutionaryTraits:species.evolutionaryTraits,
   evolutionaryTraitVariation:species.evolutionaryTraitVariation
  });
  const name=makeFormField("LOCAL NAME",species.localName||"");name.control.placeholder="Leave blank to use the evolutionary identifier";
  const scientific=makeFormField("SCIENTIFIC NAME",species.scientificName);
  const groupControl=select(species.taxonomicGroup,[
   ["animal","Animal"],["plant","Plant"],["fungus","Fungus"],["microbe","Microbe"],["other","Other"]
  ]);
  const group=field("ORGANISM GROUP",groupControl);
  const biological=makeBiologicalTraitFields(groupControl.value,species.biologicalTraits);
  const bodyPlan=makeBodyPlanField(groupControl.value,inferBodyPlanId(species));
  groupControl.addEventListener("change",()=>{bodyPlan.refresh(groupControl.value,bodyPlan.value());biological.refresh(groupControl.value);});
  const civilizationBuilder=input("","checkbox");civilizationBuilder.checked=Boolean(species.civilizationBuilder);
  const civilizationField=field("INTELLECTUAL · CIVILIZATION BUILDER",civilizationBuilder);
  const civilizationNote=element("small","atlas-bio-muted","A sapient species capable of language, cumulative culture, tool use and organized civilization.");
  const description=makeFormField("PHENOTYPE DESCRIPTION",species.description,"textarea",7);
  const descriptionTools=element("div","atlas-bio-description-tools");
  const generateDescription=action("Generate phenotype description","atlas-bio-button atlas-bio-secondary");
  generateDescription.disabled=!window.__generateTextAvailable||typeof window.generateText!=="function";
  const descriptionStatus=element("small","atlas-bio-muted",
   generateDescription.disabled
    ?"AI text generation is not imported. Leave this blank or write the description manually."
    :"Uses this species' ancestor, hardcoded body architecture, recorded ecological relationships, world magic rules, and planetary magical fields.");
  generateDescription.addEventListener("click",async()=>{
   generateDescription.disabled=true;generateDescription.textContent="Generating…";
   descriptionStatus.textContent="Writing a biological phenotype description…";
   try{
    description.control.value=await requestPhenotypeDescription(species,{
     taxonomicGroup:groupControl.value,bodyPlanId:bodyPlan.value(),
     ecologicalRole:role.control.value,designConstraints:designConstraints.control.value,
     locomotion:locomotion.control.value,diet:diet.control.value,habitat:habitat.control.value,
     environmentalPreferences:preferences.read(),currentDescription:description.control.value
    });
    descriptionStatus.textContent="Description generated. Review it and save the species record.";
   }catch(error){
    descriptionStatus.textContent="Generation failed: "+(error?.message||"Could not generate a phenotype description.");
   }finally{
    generateDescription.disabled=!window.__generateTextAvailable||typeof window.generateText!=="function";
    generateDescription.textContent="Generate phenotype description";
   }
  });
  descriptionTools.append(generateDescription,descriptionStatus);
  const role=makeFormField("ECOSYSTEM ROLE",species.ecologicalRole||"");
  const designConstraints=makeFormField("SIZE / DESIGN NOTES",species.designConstraints||"","textarea",2);
  const locomotion=makeFormField("LOCOMOTION",species.locomotion);
  const diet=makeFormField("DIET",species.diet);
  const habitat=makeFormField("HABITAT",species.habitat);
  const preferences=climatePreferenceEditor(species.environmentalPreferences);
  form.append(
   name.wrapper,scientific.wrapper,group,biological.wrapper,civilizationField,civilizationNote,
   bodyPlan.wrapper,bodyPlan.summary,description.wrapper,descriptionTools,
   role.wrapper,designConstraints.wrapper,locomotion.wrapper,diet.wrapper,habitat.wrapper,
   labeledHeading("CLIMATE PREFERENCES","Conditions this species can tolerate; blank limits are unrestricted."),preferences.wrapper
  );
  const saveSpecies=action("Save changes","atlas-bio-button atlas-bio-primary");saveSpecies.type="submit";
  form.append(saveSpecies);
  form.addEventListener("submit",event=>{
   event.preventDefault();
   species.localName=name.control.value.trim();
   species.name=species.evolutionaryId;
   species.scientificName=scientific.control.value.trim();
   species.taxonomicGroup=group.querySelector("select").value;
   species.civilizationBuilder=civilizationBuilder.checked;
   species.description=description.control.value;
   species.ecologicalRole=role.control.value.trim();
   species.designConstraints=designConstraints.control.value.trim();
   const selectedBodyPlan=bodyPlan.definition();
   if(!selectedBodyPlan){saveStatus.textContent="Choose a valid hardcoded body plan.";return;}
   species.bodyPlanId=selectedBodyPlan.id;
   species.bodyPlan=selectedBodyPlan.architecture+" "+selectedBodyPlan.fixedFeatures;
   species.locomotion=locomotion.control.value;
   species.diet=diet.control.value;
   species.habitat=habitat.control.value;
   const climatePreferences=preferences.read();
   const {temperatureC,precipitationMmYr}=climatePreferences;
   if((temperatureC.min!==null&&temperatureC.max!==null&&temperatureC.min>temperatureC.max)||
      (precipitationMmYr.min!==null&&precipitationMmYr.max!==null&&precipitationMmYr.min>precipitationMmYr.max)||
      [temperatureC.min,temperatureC.max,precipitationMmYr.min,precipitationMmYr.max].some(value=>value!==null&&!Number.isFinite(value))||
      (precipitationMmYr.min!==null&&precipitationMmYr.min<0)||(precipitationMmYr.max!==null&&precipitationMmYr.max<0)){
    saveStatus.textContent="Climate preference ranges are invalid. Check each minimum and maximum.";return;
   }
   species.environmentalPreferences=climatePreferences;potentialHabitatCache.clear();
   const nextEvolutionInputs=JSON.stringify({
    taxonomicGroup:species.taxonomicGroup,diet:species.diet,biologicalTraits:species.biologicalTraits,
    environmentalPreferences:species.environmentalPreferences,
    evolutionaryTraits:species.evolutionaryTraits,
    evolutionaryTraitVariation:species.evolutionaryTraitVariation
   });
   if(nextEvolutionInputs!==originalEvolutionInputs)invalidateCurrentEvolutionSelection();
   species.updatedAt=new Date().toISOString();
save();renderTree();renderDetails();drawBiosphereOverlay();
  });
  detailsBody.append(form);
  const domesticationSection=element("section","atlas-bio-detail-section atlas-bio-domestication-section");
  const domestication=species.domestication||{status:"wild",uses:[],useDescription:""};
  const useOptions=[
   ["food","Meat / food"],["milk","Milk"],["eggs","Eggs"],["wool-fiber","Wool / fiber"],
   ["hide-leather","Hide / leather"],["draft-labor","Draft / labor"],["transport-pack","Pack / transport"],
   ["riding","Riding"],["guarding","Guarding"],["hunting","Hunting"],["companionship","Companionship"],
   ["pest-control","Pest control"],["manure","Manure / fertilizer"],["ritual-cultural","Ritual / cultural use"]
  ];
  function makeDomesticationUseEditor(selected=[]){
   const chosen=new Set(selected);
   const grid=element("div","atlas-bio-domestication-uses");
   for(const [key,labelText] of useOptions){
    const check=input("", "checkbox");check.checked=chosen.has(key);check.value=key;
    const label=element("label","atlas-bio-domestication-use");
    label.append(check,element("span","",labelText));grid.append(label);
   }
   return{wrapper:grid,read:()=>Array.from(grid.querySelectorAll("input:checked")).map(control=>control.value)};
  }
  if(domestication.status==="domesticated"||domestication.status==="feral"){
   domesticationSection.append(labeledHeading("DOMESTICATED ANIMAL","Recorded domestication lineage and the practical roles this animal serves."));
   const wild=speciesById(domestication.wildAncestorSpeciesId);
   const domesticator=speciesById(domestication.domesticatedBySpeciesId);
   domesticationSection.append(element("p","atlas-bio-muted",
    "Wild progenitor: "+(wild?displaySpeciesName(wild):"Unknown")+" · Domesticating species: "+(domesticator?displaySpeciesName(domesticator):"Unknown")+
    " · "+(domestication.domesticationAgeMyr==null?"date unspecified":formatBioAge(domestication.domesticationAgeMyr))));
   const useLabels=useOptions.filter(([key])=>(domestication.uses||[]).includes(key)).map(([,labelText])=>labelText);
   domesticationSection.append(element("p","atlas-bio-domestication-summary",useLabels.length?useLabels.join(" · "):"No utilitarian roles recorded."));
   if(domestication.useDescription)domesticationSection.append(element("p","atlas-bio-muted",domestication.useDescription));
   const editUses=action(editingDomesticationId===species.id?"Cancel editing":"Edit uses","atlas-bio-button atlas-bio-subtle");
   editUses.addEventListener("click",()=>{editingDomesticationId=editingDomesticationId===species.id?null:species.id;renderDetails();});
   domesticationSection.append(editUses);
   if(editingDomesticationId===species.id){
    const useEditor=makeDomesticationUseEditor(domestication.uses||[]);
    const useDescription=textarea(domestication.useDescription||"",3);useDescription.placeholder="Describe what the animal provides, how it is managed, and who uses it.";
    const saveUses=action("Save animal uses","atlas-bio-button atlas-bio-primary");
    saveUses.addEventListener("click",()=>{
     const uses=useEditor.read();
     if(!uses.length||!useDescription.value.trim()){saveStatus.textContent="Choose at least one use and describe how the species is used.";return;}
     species.domestication.uses=uses;species.domestication.selectionGoals=uses.slice();species.domestication.useDescription=useDescription.value.trim();
     for(const relationship of data.relationships)if(relationship.type==="domesticates"&&relationship.targetSpeciesId===species.id&&relationship.sourceSpeciesId===domestication.domesticatedBySpeciesId)relationship.description=useDescription.value.trim();
     editingDomesticationId=null;save();renderDetails();
    });
    domesticationSection.append(useEditor.wrapper,field("UTILITARIAN DESCRIPTION",useDescription),saveUses);
   }
  }else if(species.taxonomicGroup==="animal"&&!species.civilizationBuilder){
   domesticationSection.append(labeledHeading("DOMESTICATION","Create a descendant stock species selected and managed by an intellectual species."));
   const descendants=data.species.filter(item=>item.domestication?.wildAncestorSpeciesId===species.id);
   if(descendants.length){
    for(const child of descendants){
     const row=element("div","atlas-bio-domestication-descendant");
     const copy=element("span","",displaySpeciesName(child)+" · "+(child.domestication.uses||[]).map(key=>useOptions.find(option=>option[0]===key)?.[1]||key).join(", "));
     const view=action("View","atlas-bio-button atlas-bio-subtle");view.addEventListener("click",()=>selectSpecies(child.id));
     row.append(copy,view);domesticationSection.append(row);
    }
   }else domesticationSection.append(element("p","atlas-bio-muted","No domesticated descendants recorded."));
   const intellectuals=intellectualSpeciesAtAge(mapAge);
   const domesticate=action("Domesticate this animal","atlas-bio-button atlas-bio-secondary");
   domesticate.disabled=!intellectuals.length;
   domesticate.title=intellectuals.length?"Create a selected descendant stock.":"A living intellectual species is required before domestication.";
   domesticate.addEventListener("click",()=>{
    if(!intellectuals.length)return;
    const suggestedNames={"Wild boar":"Pig","Wild horse":"Horse","Aurochs":"Cattle","Wild goat":"Goat","Mouflon":"Sheep","Red junglefowl":"Chicken","African wildcat":"Domestic cat","Gray wolf":"Dog","Wild Bactrian camel":"Camel","Asian elephant":"Working elephant"};
    const domesticName=input(suggestedNames[species.localName]||(species.localName?"Domestic "+species.localName:""));
    domesticName.placeholder="e.g. Pig, Horse, Sheep";
    const domesticator=select(intellectuals[0].id,intellectuals.map(item=>[item.id,displaySpeciesName(item)]));
    const useEditor=makeDomesticationUseEditor(["food"]);
    const useDescription=textarea("",3);useDescription.placeholder="Describe what this civilization uses the animal for and how it manages it.";
    const form=element("form","atlas-bio-inline-form atlas-bio-domestication-form");
    form.append(field("DOMESTICATED NAME",domesticName),field("DOMESTICATING SPECIES",domesticator),
     labeledHeading("SELECTION PURPOSES","Select all roles that apply."),useEditor.wrapper,field("UTILITARIAN DESCRIPTION",useDescription));
    const submit=action("Create domesticated species","atlas-bio-button atlas-bio-primary");submit.type="submit";
    form.append(submit);
    form.addEventListener("submit",event=>{
     event.preventDefault();
     const uses=useEditor.read(),explanation=useDescription.value.trim(),localName=domesticName.value.trim();
     const domesticatingSpecies=speciesById(domesticator.value);
     if(!localName||!uses.length||!explanation||!domesticatingSpecies||!domesticatingSpecies.civilizationBuilder||!speciesExistsAtAge(domesticatingSpecies,mapAge)){
      saveStatus.textContent="Provide a name, a living intellectual domesticator, at least one use and a practical description.";return;
     }
     const domesticSpecies=createSpeciesRecord({
      localName,taxonomicGroup:species.taxonomicGroup,
      description:"Domesticated descendant of "+displaySpeciesName(species)+". "+explanation,
      bodyPlanId:species.bodyPlanId,bodyPlan:species.bodyPlan,locomotion:species.locomotion,diet:species.diet,habitat:species.habitat,
      parentSpeciesId:species.id,parentSpecies:species,ancestryMode:"domestication",originAgeMyr:mapAge,
      environmentalPreferences:species.environmentalPreferences,
      evolutionaryTraits:Object.assign({},species.evolutionaryTraits),
      domestication:{status:"domesticated",wildAncestorSpeciesId:species.id,domesticatedBySpeciesId:domesticatingSpecies.id,
       domesticationAgeMyr:mapAge,uses,selectionGoals:uses,useDescription:explanation,generation:1}
     });
     data.species.push(domesticSpecies);
     data.relationships.push({id:crypto.randomUUID(),sourceSpeciesId:domesticatingSpecies.id,targetSpeciesId:domesticSpecies.id,type:"domesticates",description:explanation});
     selectedSpeciesId=domesticSpecies.id;
     editingDomesticationId=null;save();renderTree();renderDetails();drawBiosphereOverlay();
    });
    domesticationSection.append(form);
   });
   domesticationSection.append(domesticate);
   if(!intellectuals.length)domesticationSection.append(element("small","atlas-bio-muted","Add a civilization-building species that exists in this era to unlock domestication."));
  }
  if(species.civilizationBuilder){
   const built=data.species.filter(item=>item.domestication?.domesticatedBySpeciesId===species.id);
   if(built.length)domesticationSection.append(element("small","atlas-bio-muted","Domesticates "+built.length+" managed animal species."));
  }
  detailsBody.append(domesticationSection);
  const traitSection=element("section","atlas-bio-detail-section");
  const traitHeading=element("div","atlas-bio-subsection-heading");
  traitHeading.append(element("strong","","EVOLUTIONARY TRAITS"));
  const traitToggle=action(editingEvolutionTraitsId===species.id?"Hide traits":"Edit heritable traits","atlas-bio-button atlas-bio-subtle");
  traitToggle.addEventListener("click",()=>{editingEvolutionTraitsId=editingEvolutionTraitsId===species.id?null:species.id;renderDetails();});
  traitHeading.append(traitToggle);traitSection.append(traitHeading);
  if(editingEvolutionTraitsId===species.id)traitSection.append(renderEvolutionaryTraitsEditor(species));
  else traitSection.append(element("p","atlas-bio-muted",
   "Optimum "+Number(species.evolutionaryTraits?.temperatureOptimumC??15).toFixed(1)+" °C · "+
   Math.round(species.evolutionaryTraits?.precipitationOptimumMmYr??1000)+" mm/yr · "+
   Number(species.evolutionaryTraits?.bodyMassKg??10).toPrecision(3)+" kg · dispersal "+
   Math.round(species.evolutionaryTraits?.dispersalKmPerMyr??12)+" km/Myr."));
  detailsBody.append(traitSection);

  const relationshipSection=element("section","atlas-bio-detail-section");
  relationshipSection.append(labeledHeading("ECOLOGICAL RELATIONSHIPS","Food-web and other interactions."));
  const relationships=data.relationships.filter(item=>item.sourceSpeciesId===species.id||item.targetSpeciesId===species.id);
  if(!relationships.length)relationshipSection.append(element("p","atlas-bio-muted","No relationships recorded."));
  for(const relationship of relationships){
   const outgoing=relationship.sourceSpeciesId===species.id;
   const other=speciesById(outgoing?relationship.targetSpeciesId:relationship.sourceSpeciesId);
   const row=element("div","atlas-bio-relationship-row");
   const copy=element("span","",relationLabel(relationship.type)+(outgoing?" → ":" ← ")+(other?displaySpeciesName(other):"Missing species"));
   row.append(copy);
   const remove=action("×","atlas-bio-icon-button");remove.title="Remove relationship";
   remove.addEventListener("click",()=>{data.relationships=data.relationships.filter(item=>item.id!==relationship.id);save();renderDetails();});
   row.append(remove);relationshipSection.append(row);
  }
  const addRelationship=action(relationEditorOpen?"Cancel":"Add relationship","atlas-bio-button atlas-bio-subtle");
  addRelationship.addEventListener("click",()=>{relationEditorOpen=!relationEditorOpen;renderDetails();});
  relationshipSection.append(addRelationship);
  if(relationEditorOpen){
   const candidates=data.species.filter(item=>item.id!==species.id);
   if(!candidates.length)relationshipSection.append(element("p","atlas-bio-muted","Create another species before adding a relationship."));
   else{
    const relationshipForm=element("form","atlas-bio-inline-form");
    const target=select(candidates[0].id,candidates.map(item=>[item.id,displaySpeciesName(item)]));
    const type=select("preys-on",[
     ["preys-on","Preys on"],["competes-with","Competes with"],["symbiotic-with","Symbiotic with"],
     ["pollinates","Pollinates"],["parasitizes","Parasitizes"],["hosts","Hosts"],["depends-on","Depends on"],["domesticates","Domesticates"]
    ]);
    const note=input("");note.placeholder="Optional notes";
    const submit=action("Add","atlas-bio-button atlas-bio-primary");submit.type="submit";
    relationshipForm.append(field("SPECIES",target),field("RELATIONSHIP",type),note,submit);
    relationshipForm.addEventListener("submit",event=>{
     event.preventDefault();
     if(!target.value||!speciesById(target.value))return;
     data.relationships.push({id:crypto.randomUUID(),sourceSpeciesId:species.id,targetSpeciesId:target.value,type:type.value,description:note.value});
     relationEditorOpen=false;save();renderDetails();
    });
    relationshipSection.append(relationshipForm);
   }
  }
  detailsBody.append(relationshipSection);
  detailsBody.append(renderClimateNiche(species),renderOccurrenceConstraints(species));
  const createDescendant=action("＋ Create descendant","atlas-bio-button atlas-bio-secondary");
  const ancestorPins=(data.evolutionConstraints||[]).filter(item=>item.type==="occurrence"&&item.speciesId===species.id);
  const oldestAncestorPin=ancestorPins.length?Math.max(...ancestorPins.map(item=>Number(item.ageMyr))):NaN;
  const recordedAncestorOrigin=species.originAgeMyr==null?NaN:Number(species.originAgeMyr);
  const ancestorStartAge=Number.isFinite(recordedAncestorOrigin)
   ?Math.max(recordedAncestorOrigin,Number.isFinite(oldestAncestorPin)?oldestAncestorPin:recordedAncestorOrigin)
   :oldestAncestorPin;
  const hasModeledAncestorPopulation=["explicit-descendant","simulated-speciation","domestication"].includes(species.ancestryMode)
   ?Number.isFinite(recordedAncestorOrigin):ancestorPins.length>0;
  const canFoundDescendant=speciesExistsAtAge(species,mapAge)&&hasModeledAncestorPopulation&&
   Number.isFinite(ancestorStartAge)&&mapAge<=ancestorStartAge+1e-4;
  createDescendant.disabled=!canFoundDescendant;
  createDescendant.title=canFoundDescendant
   ?"Create a reproductively isolated descendant from this species' modeled population."
   :"A modeled ancestor population must exist at or before the selected geological date. Add an older occurrence pin or choose a younger divergence date.";
  createDescendant.addEventListener("click",()=>{
   if(!canFoundDescendant){saveStatus.textContent="The ancestor has no modeled population at "+formatBioAge(mapAge)+". Add an older occurrence or choose a younger divergence date.";return;}
   openEditor(species.id);
  });
  detailsBody.append(createDescendant);
  const removeSpecies=action("Delete species","atlas-bio-button atlas-bio-danger");
  removeSpecies.addEventListener("click",()=>{
   if(!window.confirm("Delete "+displaySpeciesName(species)+" and its location constraints?"))return;
   data.species=data.species.filter(item=>item.id!==species.id);
   for(const item of data.species)item.parentSpeciesIds=(item.parentSpeciesIds||[]).filter(id=>id!==species.id);
   data.relationships=data.relationships.filter(item=>item.sourceSpeciesId!==species.id&&item.targetSpeciesId!==species.id);
   data.evolutionConstraints=data.evolutionConstraints.filter(item=>item.speciesId!==species.id&&item.speciesAId!==species.id&&item.speciesBId!==species.id);selectedSpeciesId=null;constraintCapture=null;habitatPreviewSpeciesId=null;save();renderAll();
  });
  detailsBody.append(removeSpecies);
 }
 function renderSpeciesCreateForm(){
  const ancestor=speciesById(pendingAncestorSpeciesId);
  setDetailsTitle(ancestor?"NEW DESCENDANT":"NEW SPECIES");
  const form=element("form","atlas-bio-form");
  const templates=getSpeciesTemplates();
  const templateSelect=element("select","atlas-bio-input");
  templateSelect.append(new Option("Choose an Earth or fantasy template…",""));
  for(const setting of ["Earth","Fantasy"]){
   const groupOptions=templates.filter(template=>template.setting===setting);
   if(!groupOptions.length)continue;
   const optionGroup=element("optgroup","");optionGroup.label=setting+" templates";
   for(const template of groupOptions)optionGroup.append(new Option(template.localName+" · "+(template.civilizationBuilder?"intellectual":"wildlife"),template.id));
   templateSelect.append(optionGroup);
  }
  const templateStatus=element("small","atlas-bio-muted","Templates are starting examples. The body architecture is selected from the hardcoded phenotype catalogue.");
  const loadTemplate=action("Load template","atlas-bio-button atlas-bio-secondary");
  templateSelect.disabled=Boolean(ancestor);
  loadTemplate.disabled=Boolean(ancestor);
  const templateSection=element("section","atlas-bio-create-tools");
  templateSection.append(labeledHeading("STARTING ORGANISM","Choose an existing organism as a template, or inherit from the selected ancestor."),field("TEMPLATE",templateSelect),loadTemplate,templateStatus);

  const ancestorSection=element("section","atlas-bio-create-tools");
  if(ancestor){
   ancestorSection.append(
    labeledHeading("DESCENDANT LINEAGE","This creates an explicit parent → descendant relationship in the existing species tree."),
    element("strong","",displaySpeciesName(ancestor)),
    element("p","atlas-bio-muted","The descendant inherits its ancestor's hardcoded body architecture, organism group and quantitative starting traits. Its phenotype description is authored separately.")
   );
  }

  const name=makeFormField("LOCAL NAME","");name.control.placeholder="Optional; blank uses the evolutionary identifier";
  const scientific=makeFormField("SCIENTIFIC NAME","");
  const groupControl=select(ancestor?.taxonomicGroup||"animal",[
   ["animal","Animal"],["plant","Plant"],["fungus","Fungus"],["microbe","Microbe"],["other","Other"]
  ]);
  const group=field("ORGANISM GROUP",groupControl);
  const biological=makeBiologicalTraitFields(groupControl.value,ancestor?.biologicalTraits);
  const initialPlanId=ancestor?inferBodyPlanId(ancestor):"vertebrate-quadruped";
  const bodyPlan=makeBodyPlanField(groupControl.value,initialPlanId);
  groupControl.addEventListener("change",()=>{bodyPlan.refresh(groupControl.value,bodyPlan.value());biological.refresh(groupControl.value);});
  const civilizationBuilder=input("","checkbox");civilizationBuilder.checked=Boolean(ancestor?.civilizationBuilder);
  const intellectualField=field("INTELLECTUAL · CIVILIZATION BUILDER",civilizationBuilder);
  const intellectualNote=element("small","atlas-bio-muted","Enable for a sapient species capable of language, cumulative culture, tool use and organized civilization.");
  const role=makeFormField("ECOSYSTEM ROLE",ancestor?.ecologicalRole||"");
  role.control.placeholder="Predator, grazer, scavenger, parasite…";
  const designConstraints=makeFormField("SIZE / DESIGN NOTES","","textarea",2);
  designConstraints.control.placeholder="For example: relatively massive; unusually long forelimbs; mostly nocturnal…";
  const description=makeFormField("PHENOTYPE DESCRIPTION","","textarea",6);
  description.control.placeholder="Leave blank to write this manually later, or use the phenotype generator after recording ecological relationships.";
  const locomotion=makeFormField("LOCOMOTION",ancestor?.locomotion||"");
  const diet=makeFormField("DIET",ancestor?.diet||"");
  const habitat=makeFormField("HABITAT",ancestor?.habitat||"");
  const preferences=climatePreferenceEditor(ancestor?.environmentalPreferences||{surface:"land"});

  form.append(
   templateSection,ancestorSection,
   name.wrapper,scientific.wrapper,group,biological.wrapper,intellectualField,intellectualNote,
   bodyPlan.wrapper,bodyPlan.summary,role.wrapper,designConstraints.wrapper,
   description.wrapper,locomotion.wrapper,diet.wrapper,habitat.wrapper,
   labeledHeading("CLIMATE PREFERENCES","Conditions this species can tolerate; blank limits are unrestricted."),preferences.wrapper
  );
  if(ancestor){
   form.dataset.inheritedTraits=JSON.stringify(ancestor.evolutionaryTraits||{});
   form.dataset.inheritedVariation=JSON.stringify(ancestor.evolutionaryTraitVariation||{});
   form.dataset.templateId="";
   templateStatus.textContent="Starting from "+displaySpeciesName(ancestor)+". Change the ecological role and constraints; add prey and other relationships in the species detail panel after creation.";
  }

  loadTemplate.addEventListener("click",()=>{
   const template=templates.find(item=>item.id===templateSelect.value);
   if(!template){templateStatus.textContent="Choose a template first.";return;}
   pendingAncestorSpeciesId=null;
   name.control.value=String(template.localName||"");
   scientific.control.value=String(template.scientificName||"");
   groupControl.value=["animal","plant","fungus","microbe","other"].includes(template.taxonomicGroup)?template.taxonomicGroup:"animal";
   bodyPlan.refresh(groupControl.value,inferBodyPlanId({...template,templateId:template.id}));
  biological.refresh(groupControl.value,template.biologicalTraits);
   civilizationBuilder.checked=Boolean(template.civilizationBuilder);
   role.control.value="";
   description.control.value=String(template.description||"");
   locomotion.control.value=String(template.locomotion||"");
   diet.control.value=String(template.diet||"");
   habitat.control.value=String(template.habitat||"");
   preferences.set(template.environmentalPreferences||{});
   form.dataset.inheritedTraits=JSON.stringify(template.evolutionaryTraits||{});
   form.dataset.inheritedVariation=JSON.stringify(template.evolutionaryTraitVariation||{});
   form.dataset.templateId=template.id;
   templateStatus.textContent=template.localName+" loaded. Its starting phenotype is editable; the body architecture comes from the hardcoded catalogue.";
  });

  const actions=element("div","atlas-bio-form-actions");
  const create=action(ancestor?"Create descendant":"Create species","atlas-bio-button atlas-bio-primary");create.type="submit";
  const cancel=action("Cancel","atlas-bio-button atlas-bio-subtle");
  cancel.addEventListener("click",()=>{pendingAncestorSpeciesId=null;editorMode=null;renderDetails();});
  actions.append(create,cancel);form.append(actions);
  form.addEventListener("submit",event=>{
   event.preventDefault();
   const climatePreferences=preferences.read();
   const {temperatureC,precipitationMmYr}=climatePreferences;
   if((temperatureC.min!==null&&temperatureC.max!==null&&temperatureC.min>temperatureC.max)||
      (precipitationMmYr.min!==null&&precipitationMmYr.max!==null&&precipitationMmYr.min>precipitationMmYr.max)||
      [temperatureC.min,temperatureC.max,precipitationMmYr.min,precipitationMmYr.max].some(value=>value!==null&&!Number.isFinite(value))||
      (precipitationMmYr.min!==null&&precipitationMmYr.min<0)||(precipitationMmYr.max!==null&&precipitationMmYr.max<0)){
    saveStatus.textContent="Climate preference ranges are invalid. Check each minimum and maximum.";return;
   }
   const parent=speciesById(pendingAncestorSpeciesId);
   if(pendingAncestorSpeciesId&&!parent){
    saveStatus.textContent="The selected ancestor no longer exists. Reopen the descendant form from the species detail panel.";return;
   }
   const plan=bodyPlan.definition();
   if(!plan){saveStatus.textContent="Choose a valid hardcoded body plan before creating the species.";return;}
   let evolutionaryTraits={},evolutionaryTraitVariation={};
   try{evolutionaryTraits=JSON.parse(form.dataset.inheritedTraits||"{}");}catch{}
   try{evolutionaryTraitVariation=JSON.parse(form.dataset.inheritedVariation||"{}");}catch{}
   const species=createSpeciesRecord({
    localName:name.control.value,scientificName:scientific.control.value,
    taxonomicGroup:groupControl.value,biologicalTraits:normalizeBiologicalTraits(groupControl.value,biological.read()),civilizationBuilder:civilizationBuilder.checked,
    description:description.control.value,
    bodyPlanId:plan.id,bodyPlan:plan.architecture+" "+plan.fixedFeatures,
    locomotion:locomotion.control.value,diet:diet.control.value,habitat:habitat.control.value,
    ecologicalRole:role.control.value.trim(),designConstraints:designConstraints.control.value.trim(),
    environmentalPreferences:climatePreferences,evolutionaryTraits,evolutionaryTraitVariation,
    parentSpeciesId:parent?.id||null,parentSpecies:parent||null,
     ancestryMode:parent?"explicit-descendant":"observed",
     originAgeMyr:parent?mapAge:null
   });
   data.species.push(species);
   selectedSpeciesId=species.id;pendingAncestorSpeciesId=null;
   showPotentialHabitat=false;habitatPreviewSpeciesId=null;
   editorMode=null;save();renderAll();
  });
  detailsBody.append(form);
 }
 function renderEvolutionSimulator(){
  setDetailsTitle("EVOLUTION RECONSTRUCTION");
  const section=element("section","atlas-bio-form atlas-bio-evolution-workspace");
  section.append(labeledHeading("RECONSTRUCT LIFE'S HISTORY",
   "Dated map pins and ancestry constraints anchor a single inferred population history."));
  if(!climateArchive?.frames?.length||!climateMesh?.xyz){
   section.append(element("p","atlas-bio-muted","Generate and save geological climate history before reconstructing evolution."));
   detailsBody.append(section);return;
  }
  if(!data.species.length){
   section.append(emptyState("Create species first","Add the organisms you want to place into geological history. Then pin their occurrences on the map.","Create species",()=>openEditor("species")));
   detailsBody.append(section);return;
  }
  data.evolutionConstraints=data.evolutionConstraints||[];
  data.evolutionarySimulations=data.evolutionarySimulations||[];

  const speciesOptions=data.species.map(item=>[item.id,displaySpeciesName(item)]);
  const relationshipPanel=element("section","atlas-bio-detail-section");
  relationshipPanel.append(labeledHeading("2 · HOW ARE THEY RELATED?",
   "Specify shared ancestry. The solver inserts an inferred common ancestor at a plausible divergence date."));
  const speciesA=select(data.species[0].id,speciesOptions);
  const speciesB=select(data.species[Math.min(1,data.species.length-1)].id,speciesOptions);
  const degree=select("close",[["close","Close relatives / cousins"],["distant","Distant relatives"]]);
  const mrcaAge=input("","number");mrcaAge.min="0";mrcaAge.max=String(climateMaxTimeMyr);mrcaAge.step="0.1";mrcaAge.placeholder="Estimated MRCA age · optional";
  const relationshipGrid=element("div","atlas-bio-preference-grid");
  relationshipGrid.append(field("SPECIES A",speciesA),field("SPECIES B",speciesB),field("RELATIONSHIP",degree),field("COMMON ANCESTOR AGE · MA",mrcaAge));
  const addRelationship=action("＋ Add relationship constraint","atlas-bio-button atlas-bio-secondary");
  addRelationship.disabled=data.species.length<2;
  addRelationship.addEventListener("click",()=>{
   if(speciesA.value===speciesB.value){saveStatus.textContent="Choose two different species for a relationship constraint.";return;}
   const hasA=data.evolutionConstraints.some(item=>item.type==="occurrence"&&item.speciesId===speciesA.value);
   const hasB=data.evolutionConstraints.some(item=>item.type==="occurrence"&&item.speciesId===speciesB.value);
   if(!hasA||!hasB){saveStatus.textContent="Add at least one dated map occurrence for both species before relating them.";return;}
   const age=mrcaAge.value.trim()===""?null:Number(mrcaAge.value);
   if(age!==null&&(!Number.isFinite(age)||age<0||age>climateMaxTimeMyr)){saveStatus.textContent="The common-ancestor age must fall inside the geological archive.";return;}
   data.evolutionConstraints.push({
    id:crypto.randomUUID(),type:"relatedness",speciesAId:speciesA.value,speciesBId:speciesB.value,
    degree:degree.value,mrcaAgeMyr:age,hard:true,createdAt:new Date().toISOString()
   });
   invalidateCurrentEvolutionSelection();save();renderDetails();
  });
  relationshipPanel.append(relationshipGrid,addRelationship);

  const constraintPanel=element("section","atlas-bio-detail-section");
  constraintPanel.append(labeledHeading("CONSTRAINTS",data.evolutionConstraints.length+" recorded"));
  if(!data.evolutionConstraints.length)constraintPanel.append(element("p","atlas-bio-muted","No constraints yet. Add a dated map occurrence to begin."));
  for(const constraint of data.evolutionConstraints.filter(item=>item.type==="relatedness")){
   const row=element("div","atlas-bio-evolution-event");
   const copy=element("div","atlas-bio-evolution-copy");
   const a=speciesById(constraint.speciesAId),b=speciesById(constraint.speciesBId);
   copy.append(element("strong","",(a?displaySpeciesName(a):"Missing species")+" ↔ "+(b?displaySpeciesName(b):"Missing species")));
   copy.append(element("span","",constraint.degree==="distant"?"Distant relatives":"Close relatives / cousins"));
   if(constraint.mrcaAgeMyr!=null)copy.append(element("small","","Required common ancestor age: "+formatBioAge(constraint.mrcaAgeMyr)));
   const remove=action("×","atlas-bio-icon-button");remove.title="Remove relationship constraint";
   remove.addEventListener("click",()=>{data.evolutionConstraints=data.evolutionConstraints.filter(item=>item.id!==constraint.id);invalidateCurrentEvolutionSelection();save();renderDetails();});
   row.append(copy,remove);constraintPanel.append(row);
  }

  const parameters=element("details","atlas-bio-advanced-parameters");
  const advancedSummary=element("summary","","Advanced simulation assumptions");
  const migration=input("0.025","number");migration.min="0";migration.max="1";migration.step="0.005";
  const dispersal=input("1","number");dispersal.min="0";dispersal.max="20";dispersal.step="0.1";
  const adaptation=input("1","number");adaptation.min="0.05";adaptation.max="5";adaptation.step="0.05";
  const isolation=input("12","number");isolation.min="1";isolation.max=String(climateMaxTimeMyr);isolation.step="1";
  const divergence=input("0.72","number");divergence.min="0.1";divergence.max="3";divergence.step="0.05";
  const advancedGrid=element("div","atlas-bio-preference-grid");
  advancedGrid.append(field("MIGRATION RATE",migration),field("DISPERSAL SCALE",dispersal),
   field("SELECTION STRENGTH",adaptation),field("ISOLATION TO SPECIATION · MYR",isolation),field("PHENOTYPE DIVERGENCE · REPORT ONLY",divergence));
  parameters.append(advancedSummary,element("p","atlas-bio-muted","Defaults are deliberately conservative. Persistent geographic separation is the speciation proxy; phenotype divergence is diagnostic only. These controls alter the scenario, not measured biological constants."),advancedGrid);

  const run=action("Reconstruct evolutionary history","atlas-bio-button atlas-bio-primary");
  run.disabled=!data.evolutionConstraints.some(item=>item.type==="occurrence")&&!data.species.some(item=>item.baselineSpecies);
  run.addEventListener("click",()=>{
   const occurrenceSpecies=new Set(data.evolutionConstraints.filter(item=>item.type==="occurrence").map(item=>item.speciesId));
   const invalidRelation=data.evolutionConstraints.find(item=>item.type==="relatedness"&&
    (!occurrenceSpecies.has(item.speciesAId)||!occurrenceSpecies.has(item.speciesBId)));
   if(invalidRelation){saveStatus.textContent="Every species in a relatedness constraint needs its own dated occurrence.";return;}
   if(!occurrenceSpecies.size){saveStatus.textContent="Add at least one dated occurrence on the map.";return;}
   const numeric=[Number(migration.value),Number(dispersal.value),Number(adaptation.value),Number(isolation.value),Number(divergence.value)];
   if(numeric.some(value=>!Number.isFinite(value))){saveStatus.textContent="Check the advanced simulation assumptions.";return;}
   run.disabled=true;run.textContent="Reconstructing…";saveStatus.textContent="Building constrained ancestral populations and replayable demographic history…";
   let worker;
   try{worker=new Worker(new URL("./biosphere-evolution-worker.js",import.meta.url),{type:"module"});}
   catch(error){run.disabled=false;run.textContent="Reconstruct evolutionary history";saveStatus.textContent="Could not start the evolution worker: "+(error.message||"Worker unavailable.");return;}
   const finish=()=>{try{worker.terminate();}catch{}};
   worker.onmessage=event=>{
    finish();run.disabled=false;run.textContent="Reconstruct evolutionary history";
    if(!event.data?.ok){saveStatus.textContent="Reconstruction failed: "+(event.data?.error||"Unknown error");return;}
    const result=event.data.result;
    const ancestorRecords=new Map();
    for(const ancestor of (result.inferredAncestors||[]).slice().sort((a,b)=>b.divergenceAgeMyr-a.divergenceAgeMyr)){
     const constraint=data.evolutionConstraints.find(item=>item.id===ancestor.constraintId);
     let record=constraint?.ancestorSpeciesId?speciesById(constraint.ancestorSpeciesId):null;
     const a=speciesById(ancestor.speciesAId),b=speciesById(ancestor.speciesBId);
     if(!record&&a&&b){
      record=createSpeciesRecord({
       localName:"Common ancestor of "+displaySpeciesName(a)+" and "+displaySpeciesName(b),
       taxonomicGroup:a.taxonomicGroup===b.taxonomicGroup?a.taxonomicGroup:"other",
       description:"Inferred ancestral lineage required by a user-defined relatedness constraint. Its existence and divergence date are reconstructed, not directly observed.",
       civilizationBuilder:false,ancestryMode:"inferred-ancestor",
        bodyPlanId:a.bodyPlanId||inferBodyPlanId(a),bodyPlan:a.bodyPlan||"",
        environmentalPreferences:{
        temperatureC:{min:Math.min(Number(a.environmentalPreferences?.temperatureC?.min??0),Number(b.environmentalPreferences?.temperatureC?.min??0)),
         max:Math.max(Number(a.environmentalPreferences?.temperatureC?.max??0),Number(b.environmentalPreferences?.temperatureC?.max??0))},
        precipitationMmYr:{min:Math.min(Number(a.environmentalPreferences?.precipitationMmYr?.min??0),Number(b.environmentalPreferences?.precipitationMmYr?.min??0)),
         max:Math.max(Number(a.environmentalPreferences?.precipitationMmYr?.max??0),Number(b.environmentalPreferences?.precipitationMmYr?.max??0))},
        surface:a.environmentalPreferences?.surface===b.environmentalPreferences?.surface?a.environmentalPreferences.surface:"any"
       },
       originAgeMyr:ancestor.ancestorStartAgeMyr
      });
      record.extinctionAgeMyr=ancestor.divergenceAgeMyr;
      data.species.push(record);
      if(constraint)constraint.ancestorSpeciesId=record.id;
      const sharedParent=(a.parentSpeciesIds||[]).find(id=>(b.parentSpeciesIds||[]).includes(id));
      if(ancestor.parentAncestorId&&ancestorRecords.has(ancestor.parentAncestorId))record.parentSpeciesIds=[ancestorRecords.get(ancestor.parentAncestorId).id];
      else if(sharedParent)record.parentSpeciesIds=[sharedParent];
        }
     if(record){
      record.originAgeMyr=ancestor.ancestorStartAgeMyr;
      record.extinctionAgeMyr=ancestor.divergenceAgeMyr;
      ancestorRecords.set(ancestor.id,record);
      ancestor.speciesId=record.id;
     }
    }
    for(const ancestor of result.inferredAncestors||[]){
     const record=ancestorRecords.get(ancestor.id);
     if(!record)continue;
     const parent=ancestor.parentAncestorId?ancestorRecords.get(ancestor.parentAncestorId):null;
     if(parent)record.parentSpeciesIds=[parent.id];
    }
    for(const species of data.species){
     const relations=(result.inferredAncestors||[]).filter(item=>item.speciesAId===species.id||item.speciesBId===species.id)
      .sort((a,b)=>a.divergenceAgeMyr-b.divergenceAgeMyr);
     const nearest=relations[0]&&ancestorRecords.get(relations[0].id);
     if(nearest&&!(species.parentSpeciesIds||[]).length){
      species.parentSpeciesIds=[nearest.id];
      if(species.originAgeMyr==null)species.originAgeMyr=relations[0].divergenceAgeMyr;
     }
    }
    for(const lineage of result.lineages||[]){
     if(lineage.inferred||String(lineage.id).startsWith("ancestor:")){
      const ancestorId=String(lineage.id).replace(/^ancestor:/,"");
      const ancestor=(result.inferredAncestors||[]).find(item=>item.id===ancestorId);
      const record=ancestor&&ancestorRecords.get(ancestor.id);
      if(record)lineage.speciesId=record.id;
     }
    }
    for(const snapshot of result.snapshots||[]){
     for(const item of snapshot.lineages||[]){
      if(item.ancestorId){
       const record=ancestorRecords.get(item.ancestorId);
       if(record)item.speciesId=record.id;
      }
     }
    }
    const lineageToSpecies=new Map();
    for(const lineage of result.lineages||[]){
     if(!lineage.generated&&lineage.speciesId)lineageToSpecies.set(lineage.id,speciesById(lineage.speciesId));
    }
    // An older hard occurrence supersedes a conflicting recorded origin.
    // Retain the pin and leave first appearance unresolved unless ancestry
    // independently provides an earlier divergence date.
    for(const lineage of result.lineages||[]){
     if(!lineage.generated&&lineage.speciesId&&lineage.originOverriddenByOccurrence){
      const species=speciesById(lineage.speciesId);
      if(species)species.originAgeMyr=lineage.originAgeMyr??null;
     }
    }
    let generatedIndex=1;
    for(const lineage of (result.lineages||[]).filter(item=>item.generated&&!item.inferred&&item.parentLineageId)){
     const parent=lineageToSpecies.get(lineage.parentLineageId)||speciesById(lineage.parentSpeciesId);
     if(!parent)continue;
     const last=lineage.history?.[lineage.history.length-1],profile=last?.traitProfile||{};
     const child=createSpeciesRecord({
      localName:displaySpeciesName(parent)+" descendant "+generatedIndex++,
      taxonomicGroup:parent.taxonomicGroup,
      description:"Descendant lineage generated by spatial isolation, local adaptation and population divergence in the evolutionary reconstruction.",
      bodyPlanId:parent.bodyPlanId,bodyPlan:parent.bodyPlan,locomotion:parent.locomotion,diet:parent.diet,habitat:parent.habitat,
      biologicalTraits:parent.biologicalTraits,
      civilizationBuilder:Boolean(parent.civilizationBuilder),
      parentSpeciesId:parent.id,parentSpecies:parent,ancestryMode:"simulated-speciation",
      environmentalPreferences:preferencesFromTraitProfile(profile,parent.environmentalPreferences?.surface||"any"),
      evolutionaryTraits:speciesTraitProfile(profile,parent.evolutionaryTraits||{}),
      originAgeMyr:lineage.originAgeMyr
     });
     child.extinctionAgeMyr=lineage.extinctionAgeMyr??null;
     data.species.push(child);lineage.speciesId=child.id;lineageToSpecies.set(lineage.id,child);
     for(const snapshot of result.snapshots||[])for(const item of snapshot.lineages||[])if(item.lineageId===lineage.id)item.speciesId=child.id;
    }
    result.meshFingerprint=fingerprintGeologicalMesh(climateMesh);
    if(!result.meshFingerprint)throw new Error("The geological mesh could not be fingerprinted for this reconstruction.");
    applyReconstructionSpeciesExtinctions(result);
    data.evolutionarySimulations=data.evolutionarySimulations||[];
    data.evolutionarySimulations.push(result);
    activeEvolutionResultId=result.id;
    data.activeEvolutionSimulationId=result.id;
    data.evolutionaryHistoryStale=false;
    evolutionOverlaySpeciesId=result.seedSpeciesIds?.includes(selectedSpeciesId)?selectedSpeciesId:(result.seedSpeciesIds?.[0]||null);
    save();renderTree();renderDetails();drawBiosphereOverlay();
    for(const species of data.species)if(species.baselineSpecies&&species.originAgeMyr==null)species.originAgeMyr=result.startAgeMyr;
    saveStatus.textContent="History reconstructed · "+result.lineages.length+" lineages · "+(result.eventCounts?.speciation||0)+" speciation events · "+result.snapshots.length+" replay frames.";
   };
   worker.onerror=event=>{
    finish();run.disabled=false;run.textContent="Reconstruct evolutionary history";
    saveStatus.textContent="Evolution worker failed: "+(event.message||"Unknown worker error");
   };
   try{
    worker.postMessage({
     species:data.species,constraints:data.evolutionConstraints,relationships:data.relationships||[],
     extinctionEvents:data.extinctionEvents||[],
     climate:climateArchive,mesh:climateMesh,maxTimeMyr:climateMaxTimeMyr,
     planetRadiusKm:Number(planet?.body?.radiusKm||planet?.radiusKm||planet?.physical?.radiusKm)||6371,
     parameters:{
      migrationRate:numeric[0],dispersalScale:numeric[1],selectionStrength:numeric[2],
      speciationIsolationMyr:numeric[3],divergenceThreshold:numeric[4],
      randomSeed:"world-evolution-"+data.planetId
     }
    });
   }catch(error){
    finish();run.disabled=false;run.textContent="Reconstruct evolutionary history";
    saveStatus.textContent="Could not send the geological archive to the worker: "+(error.message||"Unknown error");
   }
  });

  section.append(relationshipPanel,constraintPanel,parameters,run);
  const previous=(data.evolutionarySimulations||[]).slice().reverse();
  if(previous.length){
   const results=element("section","atlas-bio-detail-section");
   results.append(labeledHeading("RECONSTRUCTIONS","Select a history to replay its population maps and lineage outcomes."));
   for(const result of previous.slice(0,6)){
    const row=element("div","atlas-bio-evolution-event");
    const copy=element("div","atlas-bio-evolution-copy");
    copy.append(element("strong","",formatBioAge(result.startAgeMyr)+" → "+formatBioAge(result.endAgeMyr)));
    copy.append(element("span","",(result.lineages||[]).length+" lineages · "+(result.eventCounts?.["mass-extinction"]||0)+" global extinction barriers · "+(result.snapshots||[]).length+" map frames"));
    const show=action(activeEvolutionResultId===result.id?"Showing map":"Show population map","atlas-bio-button atlas-bio-secondary");
    show.disabled=!climateMeshFingerprint||result.meshFingerprint!==climateMeshFingerprint;
    if(show.disabled)show.title="This reconstruction was made on a different or unrecorded geological mesh. Reconstruct it again to view or use it on the current planet.";
    show.addEventListener("click",()=>{
     activeEvolutionResultId=result.id;
     const occurrence=(result.constraints||[]).find(item=>item.type==="occurrence");
     evolutionOverlaySpeciesId=selectedSpeciesId||occurrence?.speciesId||null;
     renderDetails();drawBiosphereOverlay();
    });
    row.append(copy,show);results.append(row);
   }
   section.append(results);
  }
  const activeResult=activeEvolutionResult();
  if(activeResult){
   const speciesId=evolutionOverlaySpeciesId||selectedSpeciesId||activeResult.seedSpeciesIds?.[0];
   const species=speciesById(speciesId);
   const selector=select(speciesId||"",data.species.filter(item=>
    activeResult.lineages?.some(lineage=>lineage.speciesId===item.id)
   ).map(item=>[item.id,displaySpeciesName(item)]));
   selector.addEventListener("change",()=>{
    evolutionOverlaySpeciesId=selector.value;selectedSpeciesId=selector.value;
    renderDetails();drawBiosphereOverlay();
   });
   const inspector=element("section","atlas-bio-detail-section");
   inspector.append(labeledHeading("POPULATION HISTORY",species?displaySpeciesName(species):"Select a lineage"),
    field("MAP POPULATION",selector));
   const samples=(activeResult.snapshots||[]).map(snapshot=>({
    ageMyr:snapshot.ageMyr,
    population:(snapshot.lineages||[]).filter(item=>item.speciesId===speciesId)
     .reduce((sum,item)=>sum+Number(item.population||0),0)
   }));
   if(samples.length&&speciesId){
    const maximum=Math.max(1,...samples.map(item=>item.population));
    const chart=svgElement("svg",{viewBox:"0 0 320 100",class:"atlas-bio-evolution-population-chart","role":"img","aria-label":"Population abundance through geological time"});
    chart.append(svgElement("path",{d:"M 8 84 H 312",stroke:"currentColor","stroke-opacity":".2",fill:"none"}));
    const points=samples.map((item,index)=>{
     const x=8+(samples.length<=1?0:index/(samples.length-1)*304);
     const y=84-Math.log1p(item.population)/Math.log1p(maximum)*70;
     return x.toFixed(1)+","+y.toFixed(1);
    }).join(" ");
    chart.append(svgElement("polyline",{points,fill:"none",stroke:"#e99755","stroke-width":"2"}));
    inspector.append(chart,element("p","atlas-bio-muted","Population is the sum of modeled local abundance across the planet. The vertical scale is logarithmic."));
   }
   const report=(activeResult.constraintReport||[]);
   if(report.length){
    const details=element("details","atlas-bio-constraint-report");
    details.append(element("summary","","Constraint checks ("+report.length+")"));
    for(const item of report){
     details.append(element("p","atlas-bio-muted",(item.status||"checked").toUpperCase()+" · "+(item.message||"")));
    }
    inspector.append(details);
   }
   const note=element("p","atlas-bio-muted","Map shading shows modeled abundance. Older-than-observed distributions are low-confidence reconstructions; they are not fossil records.");
   inspector.append(note);section.append(inspector);
  }
  detailsBody.append(section);
 }
 function invalidateEvolutionaryHistory(){
  data.evolutionarySimulations=[];
  for(const species of data.species)delete species.extinctionAgeMyr;
  invalidateCurrentEvolutionSelection();evolutionOverlaySpeciesId=null;
 }
 function renderExtinctionEventsEditor(){
  setDetailsTitle("EXTINCTION EVENTS");
  const section=element("section","atlas-bio-form atlas-bio-extinction-events");
  section.append(labeledHeading("PLANET-WIDE EXTINCTION BARRIERS",
   "An extinction event is a dated global bottleneck, not the extinction date of one species."));
  section.append(element("p","atlas-bio-muted",
   "Drag the geological time slider on the map to the event's date, then add it here. The red line will cross the whole species tree."));
  const dateLabel=element("strong","atlas-bio-event-selected-date","Selected map date · "+formatBioAge(mapAge));
  const name=makeFormField("EVENT NAME","");
  name.control.placeholder="e.g. End-Permian extinction";
  const severity=input("50","range");
  severity.min="5";severity.max="95";severity.step="5";
  const severityOutput=element("span","atlas-bio-extinction-severity-value","50% lineage-loss target");
  severity.addEventListener("input",()=>{severityOutput.textContent=severity.value+"% lineage-loss target";});
  section.append(dateLabel,name.wrapper,field("BIODIVERSITY LOSS TARGET",severity),severityOutput);
  const add=action("Add extinction event at selected date","atlas-bio-button atlas-bio-primary");
  add.addEventListener("click",()=>{
   const age=Math.max(0,Math.min(climateMaxTimeMyr,Number(mapAge)||0));
   if((data.extinctionEvents||[]).some(item=>Math.abs(Number(item.ageMyr)-age)<1e-5)){
    saveStatus.textContent="An extinction event already exists at "+formatBioAge(age)+".";
    return;
   }
   const event=createExtinctionEvent({
    name:name.control.value.trim()||"Mass extinction event "+((data.extinctionEvents||[]).length+1),
    ageMyr:age,
    severity:Math.max(.05,Math.min(.95,Number(severity.value)/100))
   });
   data.extinctionEvents=data.extinctionEvents||[];
   data.extinctionEvents.push(event);
   data.extinctionEvents.sort((a,b)=>Number(b.ageMyr)-Number(a.ageMyr));
   invalidateEvolutionaryHistory();
   save();renderTree();renderDetails();drawBiosphereOverlay();
   saveStatus.textContent="Extinction barrier added · "+event.name+" · "+formatBioAge(event.ageMyr)+".";
  });
  section.append(add);
  const list=element("section","atlas-bio-detail-section atlas-bio-extinction-event-list");
  list.append(labeledHeading("RECORDED EVENTS",(data.extinctionEvents||[]).length+""));
  if(!(data.extinctionEvents||[]).length)list.append(element("p","atlas-bio-muted","No planet-wide extinction events recorded."));
  for(const event of (data.extinctionEvents||[]).slice().sort((a,b)=>Number(b.ageMyr)-Number(a.ageMyr))){
   const row=element("div","atlas-bio-evolution-event atlas-bio-extinction-event-row");
   const copy=element("div","atlas-bio-evolution-copy");
   copy.append(element("strong","",event.name));
   copy.append(element("span","",formatBioAge(event.ageMyr)+" · "+Math.round(Number(event.severity)*100)+"% lineage-loss target"));
   const go=action("Go","atlas-bio-button atlas-bio-subtle");
   go.addEventListener("click",()=>onRequestAge?.(Number(event.ageMyr)));
   const remove=action("×","atlas-bio-icon-button");remove.title="Remove extinction event";
   remove.addEventListener("click",()=>{
    data.extinctionEvents=data.extinctionEvents.filter(item=>item.id!==event.id);
    invalidateEvolutionaryHistory();save();renderTree();renderDetails();drawBiosphereOverlay();
   });
   row.append(copy,go,remove);list.append(row);
  }
  section.append(list);detailsBody.append(section);
 }
 function renderDetails(){
  detailsBody.replaceChildren();
  if(editorMode==="species"){renderSpeciesCreateForm();detailsBody.append(saveStatus);return;}
  if(editorMode==="extinction-events"){renderExtinctionEventsEditor();detailsBody.append(saveStatus);return;}
  if(editorMode==="evolution"){renderEvolutionSimulator();detailsBody.append(saveStatus);return;}
  const species=activeSpecies();
  if(species){renderSpeciesDetails(species);detailsBody.append(saveStatus);return;}
  setDetailsTitle("SPECIES DETAILS");
  const empty=emptyState(
   "Select an organism",
   "Choose a species to inspect its traits, climate preferences, dated pins, ancestry and extinction.",
   "Create species",
   ()=>openEditor("species")
  );
  detailsBody.append(empty);
  const counts=element("div","atlas-bio-counts");
  counts.append(
   element("span","",data.species.length+" species"),
   element("span","",(data.evolutionConstraints||[]).filter(item=>item.type==="occurrence").length+" location pins"),
   element("span","",(data.evolutionarySimulations||[]).length+" reconstructions")
  );
  detailsBody.append(counts,saveStatus);
 }
 function openEditor(ancestorSpeciesId=null){
  pendingAncestorSpeciesId=ancestorSpeciesId&&speciesById(ancestorSpeciesId)?ancestorSpeciesId:null;
  onSelection?.();editorMode="species";selectedSpeciesId=null;constraintCapture=null;
  habitatPreviewSpeciesId=null;showPotentialHabitat=false;relationEditorOpen=false;
  renderTree();renderDetails();drawBiosphereOverlay();
 }
 function renderAll(){
  addButton.textContent="＋ Species";
  extinctionButton.textContent="＋ Extinction";
  if(treeTitle)treeTitle.textContent="SPECIES TREE";
  renderTree();renderDetails();drawBiosphereOverlay();
 }
 function openCreateFromHeader(){openEditor();}
 addButton.addEventListener("click",openCreateFromHeader);
 extinctionButton.addEventListener("click",()=>{
  onSelection?.();editorMode="extinction-events";selectedSpeciesId=null;
  constraintCapture=null;habitatPreviewSpeciesId=null;showPotentialHabitat=false;
  renderDetails();drawBiosphereOverlay();
 });
 fitButton.addEventListener("click",fitTree);
 evolutionButton.addEventListener("click",()=>{
  onSelection?.();editorMode="evolution";constraintCapture=null;relationEditorOpen=false;
  renderDetails();drawBiosphereOverlay();
 });
 function setMapOptions(next){
  mapView=Object.assign({},mapView,next||{});
  drawBiosphereOverlay();
 }
 function formatBioAge(age){
  const value=Math.max(0,Number(age)||0);
  if(value<1e-3)return "present day";
  return value>=1000?(value/1000).toFixed(value%1000===0?0:1)+" billion years ago":Math.round(value).toLocaleString()+" million years ago";
 }
 function setClimateHistory(climate,mesh,maxTimeMyr){
  climateArchive=climate||null;climateMesh=mesh||null;
  climateMeshFingerprint=fingerprintGeologicalMesh(climateMesh);
  climateMaxTimeMyr=Math.max(0,Number(maxTimeMyr)||300);
  potentialHabitatCache.clear();historicalHabitabilityCache.clear();
  const activeSimulation=getActiveEvolutionSimulation(data);
  if(activeSimulation&&(!climateMeshFingerprint||activeSimulation.meshFingerprint!==climateMeshFingerprint)){
   invalidateCurrentEvolutionSelection();
   save();
  }
  if(activeEvolutionResult()?.meshFingerprint!==climateMeshFingerprint)activeEvolutionResultId=null;
  renderDetails();drawBiosphereOverlay();
 }
 function setMapTime(age){
  mapAge=Math.max(0,Number(age)||0);
  potentialHabitatCache.clear();
  drawBiosphereOverlay();
  updateTreeTemporalState();
  const species=activeSpecies();
  const climateSection=detailsBody.querySelector(".atlas-bio-climate-section");
  if(species&&climateSection)climateSection.replaceWith(renderClimateNiche(species));
  const status=detailsBody.querySelector(".atlas-bio-climate-pin-status");
  if(status&&constraintCapture)status.textContent="Pin placement armed · suitable climate has updated to "+formatBioAge(mapAge)+". Click the map to add this dated location.";
  else if(status&&habitatPreviewSpeciesId)status.textContent="Suitable climate is highlighted at "+formatBioAge(mapAge)+".";
  const eventDateLabel=detailsBody.querySelector(".atlas-bio-event-selected-date");
  if(eventDateLabel)eventDateLabel.textContent="Selected map date · "+formatBioAge(mapAge);
 }
 renderAll();drawBiosphereOverlay();
 onIntellectualSpeciesChange?.(civilizationSpeciesReady());
 return{
  setMapOptions,
  setMapTime,
  setClimateHistory,
  async flush(){await saveQueue;if(lastSaveError)throw lastSaveError;},
  async cleanup(){
   if(destroyed)return;
   destroyed=true;
   mapCanvas.removeEventListener("click",handleMapClick);
   overlayObserver?.disconnect();
   overlay.remove();
   await saveQueue;
   if(lastSaveError)throw lastSaveError;
  }
 };
}
