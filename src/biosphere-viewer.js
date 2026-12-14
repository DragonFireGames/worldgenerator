import {
 loadBiosphere,saveBiosphere,createSpeciesRecord,createPopulationRecord,createPhenotypeRecord,
 createEvolutionEvent,populationRangeAtAge,setPopulationRangeAtAge,speciesExistsAtAge
} from "./biosphere-data.js";
import { analyzeClimateTimeline,climateSummaryAtAge,potentialClimateHabitat } from "./biosphere-climate.js";
import { simulatePopulationHistory,summarizePopulationHistory } from "./biosphere-ecology.js";
import { getSpeciesTemplates } from "./biosphere-templates.js";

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
function isValidParent(data,speciesId,parentId){
 if(!parentId)return true;
 let current=parentId,seen=new Set();
 while(current&&!seen.has(current)){
  if(current===speciesId)return false;
  seen.add(current);
  const species=data.species.find(item=>item.id===current);
  current=species?.parentSpeciesIds?.[0]||null;
 }
 return true;
}

export async function mountBiospherePanels({
 rightPanel,bottomPanel,mapPane,mapCanvas,world,planet,mapOptions,onSelection,onRequestAge,onIntellectualSpeciesChange
}){
 if(!rightPanel||!bottomPanel||!mapPane||!mapCanvas)throw new Error("The Biosphere panels or shared map canvas are missing.");
 const data=await loadBiosphere(world.id,planet.id);
 let selectedSpeciesId=null,selectedEcosystemId=null,selectedPopulationId=null;
 let treeMode="species",editorMode=null,editingPhenotypePopulationId=null,editingPopulationEcologyId=null,editingEvolutionTraitsId=null,mapAge=0;
 let relationEditorOpen=false,rangeDrawing=null,destroyed=false,eventEditorOpen=false,editingDomesticationId=null;
 let constraintCapture=null,activeEvolutionResultId=null,evolutionOverlaySpeciesId=null;
 let mapView=Object.assign({projection:"equal-earth",centralMeridian:0,flipPoles:false},mapOptions||{});
 let saveQueue=Promise.resolve(),lastSaveError=null;
 let climateArchive=null,climateMesh=null,climateMaxTimeMyr=300,showPotentialHabitat=true;
 const climateTimelineCache=new Map(),potentialHabitatCache=new Map();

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
 const viewButton=action("Ecosystems","atlas-bio-header-button");
 const fitButton=action("Fit","atlas-bio-header-button atlas-bio-fit-button");
 const evolutionButton=action("Evolution","atlas-bio-header-button");
 headerActions.append(addButton,viewButton,evolutionButton,fitButton);
 if(treeClose)rightHeading.insertBefore(headerActions,treeClose);
 else rightHeading.append(headerActions);

 const overlay=element("canvas","atlas-bio-range-overlay");
 overlay.setAttribute("aria-hidden","true");
 mapPane.insertBefore(overlay,mapCanvas.nextSibling);
 const saveStatus=element("span","atlas-bio-save-status","Changes save to this world.");
 if(detailsTitle)detailsTitle.textContent="SPECIES DETAILS";
 if(bottomHeading)bottomHeading.append(saveStatus);

 let treeSvg=null,treeGroup=null,treeTransform={x:0,y:0,scale:1},treeDrag=null;
 let overlayObserver=null;

 function speciesById(id){return data.species.find(item=>item.id===id)||null;}
 function ecosystemById(id){return data.ecosystems.find(item=>item.id===id)||null;}
 function populationById(species,populationId){return species?.populations?.find(item=>item.id===populationId)||null;}
 function activeSpecies(){return speciesById(selectedSpeciesId);}
 function intellectualSpeciesAtAge(age=mapAge){return data.species.filter(item=>item.civilizationBuilder&&speciesExistsAtAge(item,age));}
 function save(){
  saveQueue=saveQueue.catch(()=>{}).then(()=>saveBiosphere(world.id,data)).then(()=>{
   lastSaveError=null;saveStatus.textContent="Saved";saveStatus.classList.remove("atlas-bio-save-error");
   onIntellectualSpeciesChange?.(data.species.some(item=>item.civilizationBuilder&&speciesExistsAtAge(item,0)));
  }).catch(error=>{
   lastSaveError=error;saveStatus.textContent="Save failed · "+(error.message||"Storage error");
   saveStatus.classList.add("atlas-bio-save-error");console.error("Could not save Biosphere data.",error);
  });
  return saveQueue;
 }
 function setDetailsTitle(value){if(detailsTitle)detailsTitle.textContent=value;}
 function clearRangeDrawing(){
  rangeDrawing=null;
  drawRangeOverlay();
  renderDetails();
 }
 function selectSpecies(id){
  if(!speciesById(id))return;
  onSelection?.();
  selectedSpeciesId=id;selectedEcosystemId=null;selectedPopulationId=null;showPotentialHabitat=true;
  editorMode=null;editingPhenotypePopulationId=null;editingPopulationEcologyId=null;editingEvolutionTraitsId=null;relationEditorOpen=false;eventEditorOpen=false;rangeDrawing=null;
  treeMode="species";
  renderTree();renderDetails();drawRangeOverlay();
 }
 function selectEcosystem(id){
  if(!ecosystemById(id))return;
  onSelection?.();
  selectedEcosystemId=id;selectedSpeciesId=null;selectedPopulationId=null;showPotentialHabitat=true;
  editorMode=null;editingPhenotypePopulationId=null;editingPopulationEcologyId=null;relationEditorOpen=false;eventEditorOpen=false;rangeDrawing=null;
  treeMode="ecosystems";
  renderEcosystems();renderDetails();drawRangeOverlay();
 }
 function setTreeTransform(){
  if(treeGroup)treeGroup.setAttribute("transform","translate("+treeTransform.x+" "+treeTransform.y+") scale("+treeTransform.scale+")");
 }
 function fitTree(){
  treeTransform={x:0,y:0,scale:1};setTreeTransform();
  treeBody.scrollTop=0;treeBody.scrollLeft=0;
 }
 function potentialHabitatFor(species,rangePolygon=null){
  if(!species||!climateArchive?.frames?.length||!climateMesh?.xyz)return null;
  const targetTime=Math.max(0,climateMaxTimeMyr-mapAge);
  let nearest=climateArchive.frames[0];
  for(const frame of climateArchive.frames){
   if(Math.abs(Number(frame.time||0)-targetTime)<Math.abs(Number(nearest.time||0)-targetTime))nearest=frame;
  }
  const signature=JSON.stringify(species.environmentalPreferences||{});
  const rangeSignature=rangePolygon?JSON.stringify(rangePolygon):"global";
  const key=species.id+"|"+String(nearest.time)+"|"+signature+"|"+species.originAgeMyr+"|"+species.extinctionAgeMyr+"|"+rangeSignature;
  if(potentialHabitatCache.has(key))return potentialHabitatCache.get(key);
  const habitat=potentialClimateHabitat(species,mapAge,climateArchive,climateMesh,climateMaxTimeMyr,rangePolygon);
  potentialHabitatCache.set(key,habitat);
  while(potentialHabitatCache.size>3)potentialHabitatCache.delete(potentialHabitatCache.keys().next().value);
  return habitat;
 }
 function drawPotentialHabitat(context,species,width,height,rangePolygon=null){
  if(!showPotentialHabitat||!species||!speciesExistsAtAge(species,mapAge))return null;
  const habitat=potentialHabitatFor(species,rangePolygon);
  if(!habitat||habitat.status!=="measured")return habitat;
  context.beginPath();
  for(const point of habitat.points){
   const projected=projectGeographic(point.lon,point.lat,width,height);
   if(!projected.inside)continue;
   context.moveTo(projected.x+2,projected.y);
   context.arc(projected.x,projected.y,2,0,Math.PI*2);
  }
  context.fillStyle="rgba(139,205,193,.68)";
  context.fill();
  return habitat;
 }
 function drawPolygonOutline(context,range,width,height){
  if(!Array.isArray(range)||range.length<3)return;
  const points=[];let previous=null;
  for(const point of range){
   let longitude=normalizeLongitude(point.lon-mapView.centralMeridian);
   if(previous!==null){
    while(longitude-previous>180)longitude-=360;
    while(longitude-previous< -180)longitude+=360;
   }
   points.push({lon:longitude+mapView.centralMeridian,lat:point.lat});previous=longitude;
  }
  context.save();
  context.setLineDash([5,4]);
  for(const offset of [-360,0,360]){
   const projected=points.map(point=>projectedPoint(point.lon+offset,point.lat,width,height,false));
   context.beginPath();
   projected.forEach((point,index)=>index?context.lineTo(point.x,point.y):context.moveTo(point.x,point.y));
   context.closePath();
   context.strokeStyle="#a9d8e4";context.lineWidth=1.7;context.stroke();
  }
  context.restore();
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
  if(!result||!climateMesh?.xyz)return;
  const targetSpeciesId=evolutionOverlaySpeciesId||selectedSpeciesId||
   (result.constraints||[]).find(item=>item.type==="occurrence")?.speciesId;
  if(!targetSpeciesId)return;
  const snapshot=evolutionSnapshotAtAge(result,mapAge);
  if(!snapshot)return;
  const records=(snapshot.lineages||[]).filter(item=>item.speciesId===targetSpeciesId&&item.cellPopulation?.values);
  if(!records.length)return;
  const count=Number(climateMesh.numCells)||0;
  if(!count||climateMesh.xyz.length<count*3)return;
  const abundance=new Float32Array(count);
  let maximum=0;
  for(const record of records){
   const packed=record.cellPopulation.values,scale=Number(record.cellPopulation.scale)||1;
   if(!packed||packed.length<count)continue;
   for(let i=0;i<count;i++){
    const value=packed[i]*scale;abundance[i]+=value;if(abundance[i]>maximum)maximum=abundance[i];
   }
  }
  if(maximum<=0)return;
  const angularCell=Math.sqrt(4*Math.PI/count);
  const radius=Math.clamp(angularCell*width/(4*Math.PI)*1.1,0.8,4.2);
  for(let i=0;i<count;i++){
   const value=abundance[i];if(value<0.5)continue;
   const offset=i*3,x=climateMesh.xyz[offset],y=climateMesh.xyz[offset+1],z=climateMesh.xyz[offset+2];
   const lon=Math.atan2(y,x)*180/Math.PI,lat=Math.asin(Math.clamp(z,-1,1))*180/Math.PI;
   const projected=projectGeographic(lon,lat,width,height);
   if(!projected.inside)continue;
   const intensity=Math.clamp(Math.log1p(value)/Math.log1p(maximum),0.08,1);
   context.beginPath();context.arc(projected.x,projected.y,radius,0,Math.PI*2);
   context.fillStyle="rgba(238,151,83,"+(0.10+0.76*intensity)+")";context.fill();
  }
 }
 function drawRangeOverlay(){
  if(destroyed)return;
  const bounds=mapCanvas.getBoundingClientRect();
  if(!bounds.width||!bounds.height)return;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  const width=Math.max(1,Math.round(bounds.width*ratio)),height=Math.max(1,Math.round(bounds.height*ratio));
  if(overlay.width!==width||overlay.height!==height){overlay.width=width;overlay.height=height;}
  const context=overlay.getContext("2d");
  context.setTransform(ratio,0,0,ratio,0,0);
  context.clearRect(0,0,bounds.width,bounds.height);
  drawEvolutionPopulation(context,bounds.width,bounds.height);
  const chosen=activeSpecies();
  const drawSpeciesRange=(species,population)=>{
   const record=populationRangeAtAge(population,mapAge);
   const range=record?.range||[];
   if(range.length<3)return;
   if(hasClimatePreferences(species)){
    drawPolygonOutline(context,range,bounds.width,bounds.height);
    if(climateArchive?.frames?.length&&climateMesh?.xyz)
     drawPotentialHabitat(context,species,bounds.width,bounds.height,range);
   }else{
    drawPolygon(context,range,bounds.width,bounds.height);
   }
  };
  if(chosen&&speciesExistsAtAge(chosen,mapAge)){
   for(const population of (chosen.populations||[]).filter(item=>!selectedPopulationId||item.id===selectedPopulationId)){
    drawSpeciesRange(chosen,population);
   }
   const selectedHasRange=(chosen.populations||[]).some(population=>
    (!selectedPopulationId||population.id===selectedPopulationId)&&
    Boolean(populationRangeAtAge(population,mapAge))
   );
   if(showPotentialHabitat&&!selectedHasRange){
    drawPotentialHabitat(context,chosen,bounds.width,bounds.height);
   }
  }else if(selectedEcosystemId){
   const ecosystem=ecosystemById(selectedEcosystemId);
   for(const id of ecosystem?.speciesIds||[]){
    const species=speciesById(id);
    if(!species||!speciesExistsAtAge(species,mapAge))continue;
    for(const population of species.populations||[])drawSpeciesRange(species,population);
   }
  }
  if(rangeDrawing?.points.length){
   const points=rangeDrawing.points.map(point=>projectGeographic(point.lon,point.lat,bounds.width,bounds.height)).filter(Boolean);
   if(points.length){
    context.beginPath();points.forEach((point,index)=>index?context.lineTo(point.x,point.y):context.moveTo(point.x,point.y));
    context.strokeStyle="#d5edf4";context.lineWidth=2;context.setLineDash([5,4]);context.stroke();context.setLineDash([]);
    for(const point of points){context.beginPath();context.arc(point.x,point.y,4,0,Math.PI*2);context.fillStyle="#e1f6fb";context.fill();}
   }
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
 function drawPolygon(context,range,width,height){
  if(range.length<3)return;
  const points=[];
  let previous=null;
  for(const point of range){
   let longitude=normalizeLongitude(point.lon-mapView.centralMeridian);
   if(previous!==null){
    while(longitude-previous>180)longitude-=360;
    while(longitude-previous< -180)longitude+=360;
   }
   points.push({lon:longitude+mapView.centralMeridian,lat:point.lat});previous=longitude;
  }
  for(const offset of [-360,0,360]){
   const projected=points.map(point=>projectedPoint(point.lon+offset,point.lat,width,height,false));
   context.beginPath();
   projected.forEach((point,index)=>index?context.lineTo(point.x,point.y):context.moveTo(point.x,point.y));
   context.closePath();
   context.fillStyle="rgba(126,190,207,.23)";
   context.strokeStyle="#a9d8e4";
   context.lineWidth=1.6;
   context.fill();context.stroke();
  }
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
 function handleMapClick(event){
  if(destroyed||(!rangeDrawing&&!constraintCapture))return;
  const point=screenToGeographic(event);
  if(!point)return;
  if(constraintCapture){
   const captured=constraintCapture;constraintCapture=null;
   if(Math.abs(mapAge-Number(captured.ageMyr))>1e-4){
    saveStatus.textContent="The geological date changed while the pin was being placed. No occurrence was recorded; arm the pin again at the intended date.";
    renderDetails();return;
   }
   const species=speciesById(captured.speciesId);
   if(!species){saveStatus.textContent="The selected species no longer exists.";renderDetails();return;}
   const constraint={
    id:crypto.randomUUID(),type:"occurrence",speciesId:species.id,
    ageMyr:Number(captured.ageMyr),lon:point.lon,lat:point.lat,
    minimumPopulation:Math.max(1,Number(captured.minimumPopulation)||100),
    hard:true,createdAt:new Date().toISOString()
   };
   data.evolutionConstraints=data.evolutionConstraints||[];
   data.evolutionConstraints.push(constraint);
   activeEvolutionResultId=null;evolutionOverlaySpeciesId=species.id;
   climateTimelineCache.clear();save();
   saveStatus.textContent="Occurrence constraint added · "+displaySpeciesName(species)+" at "+formatBioAge(mapAge)+".";
   renderDetails();renderTree();drawRangeOverlay();return;
  }
  if(Math.abs(mapAge-(rangeDrawing.ageMyr??mapAge))>1e-3){
   rangeDrawing=null;saveStatus.textContent="Range drawing cancelled because the geological time changed.";
   renderDetails();drawRangeOverlay();return;
  }
  const drawingSpecies=speciesById(rangeDrawing.speciesId);
  if(!drawingSpecies||!speciesExistsAtAge(drawingSpecies,mapAge)){
   saveStatus.textContent="This species does not exist in the selected geological era.";
   return;
  }
  rangeDrawing.points.push(point);
  drawRangeOverlay();renderDetails();
 }
 mapCanvas.addEventListener("click",handleMapClick);
 overlayObserver=new ResizeObserver(drawRangeOverlay);overlayObserver.observe(mapCanvas);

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
 function renderTree(){
  treeBody.replaceChildren();
  if(treeMode!=="species"){renderEcosystems();return;}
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
  // A blank origin date means the lineage predates the oldest archived frame.
  const firstAppearance=species=>species?.originAgeMyr==null?span:Math.clamp(Number(species.originAgeMyr),0,span);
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
   const exists=speciesExistsAtAge(species,mapAge);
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
    (species.civilizationBuilder?" · SAPIENT":"");
   node.append(meta);group.append(node);
   node.addEventListener("click",event=>{event.stopPropagation();selectSpecies(species.id);});
   node.addEventListener("keydown",event=>{
    if(event.key==="Enter"||event.key===" "){event.preventDefault();selectSpecies(species.id);}
   });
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
  if(treeMode!=="species"||!treeGroup)return;
  const span=Math.max(1,Number(climateMaxTimeMyr)||300);
  const currentY=48+(span-Math.clamp(mapAge,0,span))/span*(940-48);
  const currentMarker=treeGroup.querySelector("[data-current-age]");
  if(currentMarker)currentMarker.setAttribute("d","M 45 "+currentY+" H "+(Number(currentMarker.getAttribute("data-axis-end"))||704));
  for(const node of treeGroup.querySelectorAll("[data-species-id]")){
   const species=speciesById(node.dataset.speciesId);if(!species)continue;
   const exists=speciesExistsAtAge(species,mapAge);
   node.classList.toggle("inactive",!exists);
   const meta=node.querySelector(".atlas-bio-node-meta");if(!meta)continue;
   const temporalLabel=exists?"":(species.originAgeMyr!=null&&mapAge>species.originAgeMyr?"NOT YET EVOLVED":"EXTINCT");
   meta.textContent=temporalLabel||String(species.taxonomicGroup||"organism").toUpperCase()+
    (species.civilizationBuilder?" · SAPIENT":"")+" · "+(species.populations||[]).length+" POP.";
  }
 }
 function renderEcosystems(){
  treeBody.replaceChildren();
  if(!data.ecosystems.length){
   treeBody.append(emptyState("No ecosystems yet","Create a regional ecosystem and associate the species that belong to it.","Create ecosystem",()=>openEditor("ecosystem")));
   return;
  }
  const list=element("div","atlas-bio-ecosystem-list");
  for(const ecosystem of data.ecosystems){
   const row=action("","atlas-bio-ecosystem-row"+(ecosystem.id===selectedEcosystemId?" selected":""));
   row.append(element("strong","",ecosystem.name),element("span","",[(ecosystem.biome||"Unclassified"),(ecosystem.speciesIds||[]).length+" species"].join(" · ")));
   row.addEventListener("click",()=>selectEcosystem(ecosystem.id));
   list.append(row);
  }
  treeBody.append(list);
 }
 function populationHistoryFor(species,population){
  if(!climateArchive?.frames?.length||!climateMesh?.xyz)return[];
  const signature=JSON.stringify({
   ecology:population.ecology||{},preferences:species.environmentalPreferences||{},
   origin:species.originAgeMyr,extinction:species.extinctionAgeMyr,
   ranges:(population.rangeHistory||[]).map(record=>[record.ageMyr,record.range])
  });
  const key=species.id+"|"+population.id;
  const cached=climateTimelineCache.get(key+"|population");
  if(cached?.signature===signature)return cached.history;
  const history=simulatePopulationHistory(species,population,climateArchive,climateMesh,climateMaxTimeMyr,data.relationships,data.species);
  climateTimelineCache.set(key+"|population",{signature,history});
  return history;
 }
 function renderPopulationEcology(species,population){
  const section=element("section","atlas-bio-detail-section atlas-bio-population-history");
  section.dataset.populationId=population.id;
  section.append(labeledHeading("POPULATION ESTIMATE","Quick logistic scenario estimate; the Evolution simulator models dispersal and heritable change."));
  if(!climateArchive?.frames?.length||!climateMesh?.xyz){
   section.append(element("p","atlas-bio-muted","Population estimates require the saved geological climate archive."));
   return section;
  }
  const history=populationHistoryFor(species,population);
  if(!history.length){
   section.append(element("p","atlas-bio-muted","No population history could be calculated."));
   return section;
  }
  const current=climateSummaryAtAge(history,mapAge);
  const summary=element("div","atlas-bio-climate-summary");
  if(current?.status==="unmapped"){
   summary.textContent="No geographic range is recorded for this population at "+formatBioAge(mapAge)+".";
  }else if(current?.status==="not-yet-evolved"){
   summary.textContent="This species had not evolved by "+formatBioAge(mapAge)+".";
  }else if(current?.status==="species-extinct"){
   summary.textContent="This species is extinct by "+formatBioAge(mapAge)+".";
  }else if(current?.status==="climate-unavailable"){
   summary.textContent="The climate archive is incomplete at this era.";
  }else if(current?.status==="locally-extinct"){
   summary.append(element("strong","","0 individuals · local extinction"),element("span","","No automatic recolonization is assumed."));
  }else if(Number.isFinite(current?.population)){
   summary.append(
    element("strong","",current.population.toLocaleString()+" individuals"),
    element("span","",current.status==="viable"
     ?Math.round((current.suitabilityFraction||0)*100)+"% of the mapped envelope is suitable · "+((current.habitatAreaFraction||0)*100).toFixed(2)+"% of the planet"
     :"No suitable habitat; population is declining"),
    element("small","", "Estimated carrying capacity: "+(current.carryingCapacity||0).toLocaleString())
   );
  }else{
   summary.textContent="Population is unknown at the selected era.";
  }
  section.append(summary);

  const samples=history.filter(point=>Number.isFinite(point.population)&&point.status!=="not-yet-evolved"&&point.status!=="species-extinct");
  if(samples.length){
   const maximum=Math.max(1,...samples.map(point=>Math.max(point.population||0,point.carryingCapacity||0)));
   const scale=Math.log10(maximum+1)||1;
   const chart=element("div","atlas-bio-population-chart");
   const bars=element("div","atlas-bio-population-bars");
   for(const point of history){
    const active=current===point;
    const bar=action("","atlas-bio-population-bar"+(active?" current":"")+(point.status==="locally-extinct"?" extinct":"")+(point.status==="unsuitable"?" unsuitable":""));
    const fill=element("span","atlas-bio-population-bar-fill");
    const height=Number.isFinite(point.population)?Math.max(0,Math.log10(point.population+1)/scale*100):0;
    fill.style.height=height+"%";
    bar.append(fill);
    bar.title=formatBioAge(point.ageMyr)+" · "+(Number.isFinite(point.population)?point.population.toLocaleString()+" individuals":point.status);
    bar.disabled=typeof onRequestAge!=="function";
    bar.addEventListener("click",()=>onRequestAge?.(point.ageMyr));
    bars.append(bar);
   }
   chart.append(bars);
   const axis=element("div","atlas-bio-climate-axis");
   axis.append(element("span","","OLDEST"),element("span","","PRESENT"));
   chart.append(axis);section.append(chart);
  }
  const model=summarizePopulationHistory(history);
  if(model.peakPopulation!==null){
   section.append(element("p","atlas-bio-muted","Peak estimate: "+model.peakPopulation.toLocaleString()+" at "+formatBioAge(model.peakAgeMyr)+". Values use a logarithmic chart scale."));
  }
  const interactions=Number.isFinite(current?.interactionModifier)?current.interactionModifier:1;
  section.append(element("p","atlas-bio-muted","Ecological relationship modifier: ×"+interactions.toFixed(2)+". Interaction effects are simplified scenario adjustments, not a solved food web."));
  section.append(element("p","atlas-bio-muted","The estimate uses logistic growth toward a climate-limited carrying capacity and exponential decline without suitable habitat. A local extinction does not automatically reverse."));
  return section;
 }
 function renderPopulationEcologyEditor(population){
  const ecology=population.ecology||{initialSize:5000,carryingCapacity:100000,growthRatePerMyr:.35,declineRatePerMyr:.12};
  const section=element("section","atlas-bio-population-model-editor");
  section.append(labeledHeading("POPULATION MODEL","Rates are per million years. Carrying capacity assumes a planet-wide suitable range and scales with suitable area inside this envelope."));
  const values=[
   ["INITIAL POPULATION","initialSize",0,1e15,1],
   ["CARRYING CAPACITY","carryingCapacity",1,1e15,1],
   ["GROWTH RATE · /MYR","growthRatePerMyr",0,10,.01],
   ["DECLINE RATE · /MYR","declineRatePerMyr",0,10,.01]
  ];
  const grid=element("div","atlas-bio-preference-grid");
  for(const [label,key,min,max,step] of values){
   const control=input(ecology[key]??0,"number");control.min=String(min);control.max=String(max);control.step=String(step);
   control.addEventListener("change",()=>{
    const value=Number(control.value);
    if(!Number.isFinite(value)||value<min||value>max){control.setCustomValidity("Enter a value between "+min+" and "+max+".");control.reportValidity();return;}
    control.setCustomValidity("");
    population.ecology=Object.assign({},population.ecology||ecology,{[key]:value});
    climateTimelineCache.delete(speciesCacheKey(population));
    const owner=data.species.find(species=>(species.populations||[]).some(item=>item.id===population.id));
    save();
    if(owner)updatePopulationHistoryDisplays(owner);
   });
   grid.append(field(label,control));
  }
  section.append(grid);
  return section;
 }
 function speciesCacheKey(population){
  const owner=data.species.find(species=>(species.populations||[]).some(item=>item.id===population.id));
  return(owner?.id||"")+"|"+population.id+"|population";
 }
 function renderPopulation(species,population){
  const card=element("section","atlas-bio-population");
  card.dataset.populationId=population.id;
  const heading=element("div","atlas-bio-population-heading");
  const name=input(population.name);name.setAttribute("aria-label","Population name");
  name.addEventListener("change",()=>{population.name=name.value.trim()||"Unnamed population";save();renderTree();});
  const selectPopulation=action(selectedPopulationId===population.id?"Range selected":"Show range","atlas-bio-button atlas-bio-subtle");
  selectPopulation.addEventListener("click",()=>{
   selectedPopulationId=selectedPopulationId===population.id?null:population.id;
   selectPopulation.textContent=selectedPopulationId===population.id?"Range selected":"Show range";
   drawRangeOverlay();renderDetails();
  });
  const remove=action("×","atlas-bio-icon-button");remove.title="Remove population";
  remove.addEventListener("click",()=>{
   if(!window.confirm("Remove this population and its local phenotypes?"))return;
   species.populations=species.populations.filter(item=>item.id!==population.id);
   if(selectedPopulationId===population.id)selectedPopulationId=null;
   if(rangeDrawing?.populationId===population.id)rangeDrawing=null;
   save();renderDetails();drawRangeOverlay();
  });
  heading.append(name,selectPopulation,remove);card.append(heading);
  const description=textarea(population.description,2);description.placeholder="Population notes";
  description.addEventListener("change",()=>{population.description=description.value;save();});
  card.append(field("POPULATION NOTES",description));
  const rangeRow=element("div","atlas-bio-range-row");
  const drawing=rangeDrawing?.populationId===population.id;
  const activeRangeRecord=populationRangeAtAge(population,mapAge);
  const activeRange=activeRangeRecord?.range||[];
  const rangeCount=activeRange.length;
  const rangeHistoryCount=(population.rangeHistory||[]).length;
  const rangeLabel=element("span","atlas-bio-muted",drawing
   ?"Click the map to add points ("+rangeDrawing.points.length+")"
   :rangeCount>=3?rangeCount+" range points · "+rangeHistoryCount+" dated ranges"
   :activeRangeRecord?"No mapped range at "+formatBioAge(mapAge)
   :"No range recorded at "+formatBioAge(mapAge));
  rangeLabel.dataset.rangeSummary="true";
  const rangeButton=action(drawing?"Finish range":"Draw range","atlas-bio-button atlas-bio-secondary");
  rangeButton.dataset.rangeAction="true";
  rangeButton.disabled=!speciesExistsAtAge(species,mapAge);
  rangeButton.title=rangeButton.disabled?"This species did not exist during the selected geological era.":"Record this population's range at the selected geological age.";
  rangeButton.addEventListener("click",()=>{
   if(drawing){finishRange();return;}
   selectedPopulationId=population.id;
   rangeDrawing={speciesId:species.id,populationId:population.id,ageMyr:mapAge,points:[]};
   renderDetails();drawRangeOverlay();
  });
  rangeRow.append(rangeLabel,rangeButton);
  if(drawing){
   const cancel=action("Cancel","atlas-bio-button atlas-bio-subtle");
   cancel.addEventListener("click",clearRangeDrawing);rangeRow.append(cancel);
  }else if(activeRangeRecord){
   const clear=action("Clear at this age","atlas-bio-button atlas-bio-subtle");
   clear.dataset.rangeClear="true";
   clear.addEventListener("click",()=>{
    setPopulationRangeAtAge(population,mapAge,[]);
    selectedPopulationId=population.id;save();climateTimelineCache.clear();renderDetails();drawRangeOverlay();
   });
   rangeRow.append(clear);
  }
  card.append(rangeRow);
  const ecologyHeader=element("div","atlas-bio-subsection-heading");
  ecologyHeader.append(element("strong","","POPULATION ECOLOGY"));
  const ecologyToggle=action(editingPopulationEcologyId===population.id?"Hide settings":"Model settings","atlas-bio-button atlas-bio-subtle");
  ecologyToggle.addEventListener("click",()=>{
   editingPopulationEcologyId=editingPopulationEcologyId===population.id?null:population.id;
   renderDetails();
  });
  ecologyHeader.append(ecologyToggle);card.append(ecologyHeader);
  if(editingPopulationEcologyId===population.id)card.append(renderPopulationEcologyEditor(population));
  card.append(renderPopulationEcology(species,population));
  const phenotypeHeading=element("div","atlas-bio-subsection-heading");
  phenotypeHeading.append(element("strong","","LOCAL PHENOTYPES"));
  const addPhenotype=action("+ Variant","atlas-bio-button atlas-bio-subtle");
  addPhenotype.addEventListener("click",()=>{
   editingPhenotypePopulationId=editingPhenotypePopulationId===population.id?null:population.id;
   renderDetails();
  });
  phenotypeHeading.append(addPhenotype);card.append(phenotypeHeading);
  for(const phenotype of population.phenotypes||[]){
   const row=element("div","atlas-bio-phenotype-row");
   const details=element("div","atlas-bio-phenotype-copy");
   details.append(element("strong","",phenotype.name),element("span","",phenotype.description||"No description"));
   const removeVariant=action("×","atlas-bio-icon-button");removeVariant.title="Remove phenotype";
   removeVariant.addEventListener("click",()=>{
    population.phenotypes=population.phenotypes.filter(item=>item.id!==phenotype.id);
    save();renderDetails();
   });
   row.append(details,removeVariant);card.append(row);
  }
  if(editingPhenotypePopulationId===population.id){
   const form=element("form","atlas-bio-inline-form");
   const nameInput=input("");nameInput.placeholder="Phenotype name";nameInput.required=true;
   const descriptionInput=input("");descriptionInput.placeholder="Distinguishing traits";
   const saveVariant=action("Add variant","atlas-bio-button atlas-bio-primary");saveVariant.type="submit";
   const cancelVariant=action("Cancel","atlas-bio-button atlas-bio-subtle");
   cancelVariant.addEventListener("click",()=>{editingPhenotypePopulationId=null;renderDetails();});
   form.append(nameInput,descriptionInput,saveVariant,cancelVariant);
   form.addEventListener("submit",event=>{
    event.preventDefault();
    const nameValue=nameInput.value.trim();if(!nameValue)return;
    population.phenotypes=population.phenotypes||[];
    population.phenotypes.push(createPhenotypeRecord(nameValue,descriptionInput.value,descriptionInput.value.split(",").map(item=>item.trim()).filter(Boolean)));
    editingPhenotypePopulationId=null;save();renderDetails();
   });
   card.append(form);
  }
  return card;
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
 function climateTimelineFor(species,population){
  if(!climateArchive?.frames?.length||!climateMesh?.xyz)return[];
  const signature=JSON.stringify({
   preferences:species.environmentalPreferences||{},
   origin:species.originAgeMyr,extinction:species.extinctionAgeMyr,
   ranges:(population.rangeHistory||[]).map(record=>[record.ageMyr,record.range])
  });
  const cacheKey=species.id+"|"+population.id;
  const cached=climateTimelineCache.get(cacheKey);
  if(cached?.signature===signature)return cached.timeline;
  const timeline=analyzeClimateTimeline(species,population,climateArchive,climateMesh,climateMaxTimeMyr);
  climateTimelineCache.set(cacheKey,{signature,timeline});
  return timeline;
 }
 function renderClimateNiche(species){
  const section=element("section","atlas-bio-detail-section atlas-bio-climate-section");
  section.append(labeledHeading("CLIMATE NICHE","Compare preferred conditions with the saved climate through geological time."));
  if(!climateArchive?.frames?.length||!climateMesh?.xyz){
   section.append(element("p","atlas-bio-muted","No cell-level paleoclimate archive is available for this world. Rebuild its geological history to create one."));
   return section;
  }
  if(!hasClimatePreferences(species)){
   section.append(element("p","atlas-bio-muted","Set at least one temperature, rainfall, or surface preference above to calculate climate suitability."));
   return section;
  }
  const toggleHabitat=action(showPotentialHabitat?"Hide suitable habitat":"Show suitable habitat","atlas-bio-button atlas-bio-secondary");
  toggleHabitat.addEventListener("click",()=>{
   showPotentialHabitat=!showPotentialHabitat;
   drawRangeOverlay();
   section.replaceWith(renderClimateNiche(species));
  });
  section.append(toggleHabitat);
  if(showPotentialHabitat){
   const populations=species.populations||[];
   const population=populations.find(item=>item.id===selectedPopulationId)||populations[0];
   const record=population?populationRangeAtAge(population,mapAge):null;
   const habitat=potentialHabitatFor(species,record?record.range:null);
   const note=element("p","atlas-bio-muted");
   if(habitat?.status==="measured"){
    note.textContent=habitat.suitableCells.toLocaleString()+" of "+habitat.totalCells.toLocaleString()+
     " climate-grid cells inside "+(habitat.rangeRestricted?"the drawn population range":"the planet")+
     " meet these preferences ("+habitat.percent.toFixed(1)+"%) at "+formatBioAge(mapAge)+". Suitable cells are highlighted.";
   }else{
    note.textContent=habitat?.status==="absent"?"This species did not exist during the selected era.":
     habitat?.status==="surface-unavailable"?"This climate archive has no land/ocean classification for the selected era.":
     habitat?.status==="no-preferences"?"Set a climate preference to show potential habitat.":
     "Potential habitat is unavailable for the selected era.";
   }
   section.append(note);
  }
  if(!species.populations?.length){
   section.append(element("p","atlas-bio-muted","Add a population and draw a dated geographic range to compare observed distribution with climate fit."));
   return section;
  }
  const populations=species.populations;
  let population=populations.find(item=>item.id===selectedPopulationId)||populations[0];
  if(populations.length>1){
   const choice=select(population.id,populations.map(item=>[item.id,item.name]));
   choice.addEventListener("change",()=>{selectedPopulationId=choice.value;renderDetails();});
   section.append(field("POPULATION",choice));
  }
  const timeline=climateTimelineFor(species,population);
  const current=climateSummaryAtAge(timeline,mapAge);
  const summary=element("div","atlas-bio-climate-summary");
  if(!current){
   summary.textContent="No matching climate frame is available.";
  }else if(current.status==="absent"){
   summary.textContent="This species did not exist "+formatBioAge(mapAge)+".";
  }else if(current.status==="no-range"){
   summary.textContent="No population range is recorded at "+formatBioAge(mapAge)+".";
  }else if(current.status==="no-preferences"){
   summary.textContent="No climate preferences have been set.";
  }else if(current.status==="surface-unavailable"){
   summary.textContent="This archive has no land/ocean mask. Set Surface to Land or ocean, or rebuild geological history to save that classification.";
  }else if(current.status==="climate-unavailable"){
   summary.textContent="The selected climate frame is incomplete and cannot be compared.";
  }else if(current.status==="range-off-grid"){
   summary.textContent="The recorded range is smaller than the climate grid cells at this resolution.";
  }else if(current.status==="measured"){
   summary.append(
    element("strong","",current.percent.toFixed(0)+"% suitable"),
    element("span","",current.suitableCells.toLocaleString()+" of "+current.totalCells.toLocaleString()+" sampled range cells"),
    element("small","", "Range mean: "+current.meanTemperatureC.toFixed(1)+" °C · "+Math.round(current.meanPrecipitationMmYr).toLocaleString()+" mm/year")
   );
  }else{
   summary.textContent="The recorded range does not overlap the climate mesh at this resolution.";
  }
  section.append(summary);
  const chart=element("div","atlas-bio-climate-chart");
  const bars=element("div","atlas-bio-climate-bars");
  let measured=0;
  for(const point of timeline){
   const isCurrent=current&&point===current;
   const bar=action("","atlas-bio-climate-bar"+(isCurrent?" current":"")+(point.status==="measured"?"":" unavailable"));
   const fill=element("span","atlas-bio-climate-bar-fill");
   fill.style.height=(point.status==="measured"?Math.max(2,point.percent):0)+"%";
   bar.append(fill);
   bar.title=point.status==="measured"
    ?formatBioAge(point.ageMyr)+" · "+point.percent.toFixed(0)+"% suitable"
    :formatBioAge(point.ageMyr)+" · "+({
      absent:"species absent", "no-range":"no range recorded",
      "no-preferences":"no climate preferences", "surface-unavailable":"no surface classification",
      "climate-unavailable":"climate data unavailable", "range-off-grid":"range below grid resolution"
     }[point.status]||"no climate match");
   bar.disabled=typeof onRequestAge!=="function";
   bar.addEventListener("click",()=>onRequestAge?.(point.ageMyr));
   bars.append(bar);
   if(point.status==="measured")measured++;
  }
  chart.append(bars);
  const axis=element("div","atlas-bio-climate-axis");
  axis.append(element("span","","OLDEST"),element("span","","PRESENT"));
  chart.append(axis);
  section.append(chart);
  section.append(element("p","atlas-bio-muted",measured+" dated climate samples · click a bar to jump to that era. Population pressure is estimated separately from this climate fit."));
  return section;
 }
 function hasClimatePreferences(species){
  const preferences=species.environmentalPreferences||{};
  const temperature=preferences.temperatureC||{},precipitation=preferences.precipitationMmYr||{};
  return temperature.min!=null||temperature.max!=null||precipitation.min!=null||
   precipitation.max!=null||preferences.surface==="land"||preferences.surface==="ocean";
 }
 function renderEvolutionaryHistory(species){
  const section=element("section","atlas-bio-detail-section atlas-bio-evolution-section");
  section.append(labeledHeading("EVOLUTIONARY HISTORY","Dated appearances, adaptations, migrations and extinctions."));
  const events=(data.evolutionaryEvents||[]).filter(item=>(item.speciesIds||[]).includes(species.id))
   .sort((a,b)=>Number(b.ageMyr)-Number(a.ageMyr));
  if(!events.length)section.append(element("p","atlas-bio-muted","No evolutionary events recorded."));
  for(const eventRecord of events){
   const row=element("div","atlas-bio-evolution-event");
   const copy=element("div","atlas-bio-evolution-copy");
   copy.append(element("strong","",eventRecord.title||eventRecord.type),element("span","",eventRecord.type+" · "+formatBioAge(eventRecord.ageMyr)));
   if(eventRecord.description)copy.append(element("small","",eventRecord.description));
   const remove=action("×","atlas-bio-icon-button");remove.title="Remove event";
   remove.addEventListener("click",()=>{data.evolutionaryEvents=data.evolutionaryEvents.filter(item=>item.id!==eventRecord.id);save();renderDetails();});
   row.append(copy,remove);section.append(row);
  }
  const toggle=action(eventEditorOpen?"Cancel":"Add event","atlas-bio-button atlas-bio-subtle");
  toggle.addEventListener("click",()=>{eventEditorOpen=!eventEditorOpen;renderDetails();});
  section.append(toggle);
  if(eventEditorOpen){
   const form=element("form","atlas-bio-inline-form atlas-bio-event-form");
   const type=select("adaptation",[
    ["first-appearance","First appearance"],["speciation","Speciation"],["adaptation","Adaptation"],
    ["migration","Migration"],["hybridization","Hybridization"],["extinction","Extinction"]
   ]);
   const age=input(mapAge,"number");age.min="0";age.max=String(climateMaxTimeMyr);age.step="1";
   const title=input("");title.placeholder="Event title";title.required=true;
   const description=input("");description.placeholder="What changed?";
   const submit=action("Record event","atlas-bio-button atlas-bio-primary");submit.type="submit";
   form.append(field("EVENT",type),field("AGE · MYR AGO",age),title,description,submit);
   form.addEventListener("submit",event=>{
    event.preventDefault();
    const eventAge=Number(age.value);
    if(!Number.isFinite(eventAge)||eventAge<0||eventAge>climateMaxTimeMyr){age.setCustomValidity("Choose an age within the geological history.");age.reportValidity();return;}
    if(type.value==="first-appearance"&&species.extinctionAgeMyr!=null&&eventAge<species.extinctionAgeMyr){
     age.setCustomValidity("First appearance must be older than extinction.");age.reportValidity();return;
    }
    if(type.value==="extinction"&&species.originAgeMyr!=null&&eventAge>species.originAgeMyr){
     age.setCustomValidity("Extinction cannot predate the first appearance.");age.reportValidity();return;
    }
    age.setCustomValidity("");
    data.evolutionaryEvents.push(createEvolutionEvent({type:type.value,ageMyr:eventAge,title:title.value.trim(),description:description.value,speciesIds:[species.id]}));
    if(type.value==="first-appearance")species.originAgeMyr=eventAge;
    if(type.value==="extinction")species.extinctionAgeMyr=eventAge;
    eventEditorOpen=false;climateTimelineCache.clear();save();renderTree();renderDetails();drawRangeOverlay();
   });
   section.append(form);
  }
  return section;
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
   species.evolutionaryTraits=next;editingEvolutionTraitsId=null;save();renderDetails();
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
 function evolutionaryRangeCentroid(range){
  let x=0,y=0,z=0,count=0;
  for(const point of range||[]){
   const lon=Number(point.lon)*Math.PI/180,lat=Number(point.lat)*Math.PI/180;
   x+=Math.cos(lat)*Math.cos(lon);y+=Math.cos(lat)*Math.sin(lon);z+=Math.sin(lat);count++;
  }
  if(!count)return null;
  const length=Math.hypot(x,y,z)||1;
  return{x:x/length,y:y/length,z:z/length};
 }
 function evolutionaryCentroidDistance(a,b){
  return Math.acos(Math.max(-1,Math.min(1,a.x*b.x+a.y*b.y+a.z*b.z)));
 }
 function buildEvolutionRangeTracks(history){
  const ordered=(history||[]).slice().sort((a,b)=>Number(b.ageMyr)-Number(a.ageMyr));
  const tracks=[];
  for(const frame of ordered){
   const regions=(Array.isArray(frame.rangeRegions)&&frame.rangeRegions.length
    ?frame.rangeRegions.map(region=>({range:region.range||[],population:Number(region.population)||0,occupiedCells:Number(region.occupiedCells)||0}))
    :frame.range?.length?[{range:frame.range,population:Number(frame.population)||0,occupiedCells:Number(frame.occupiedCells)||0}]:[]);
   const used=new Set();
   for(const region of regions){
    if(region.range.length<3)continue;
    const centroid=evolutionaryRangeCentroid(region.range);
    let best=null,bestDistance=Math.PI;
    for(const track of tracks){
     if(used.has(track.id)||!track.centroid)continue;
     const distance=evolutionaryCentroidDistance(centroid,track.centroid);
     if(distance<bestDistance){best=track;bestDistance=distance;}
    }
    if(!best||bestDistance>1.2){
     best={id:crypto.randomUUID(),centroid,history:[],rangeHistory:[]};
     tracks.push(best);
    }
    used.add(best.id);best.centroid=centroid;
    best.history.push({ageMyr:Number(frame.ageMyr)||0,population:region.population,occupiedCells:region.occupiedCells,range:region.range});
    best.rangeHistory.push({id:crypto.randomUUID(),ageMyr:Number(frame.ageMyr)||0,range:region.range,createdAt:new Date().toISOString()});
   }
   for(const track of tracks)if(!used.has(track.id)){
    track.history.push({ageMyr:Number(frame.ageMyr)||0,population:0,occupiedCells:0,range:[]});
    track.rangeHistory.push({id:crypto.randomUUID(),ageMyr:Number(frame.ageMyr)||0,range:[],createdAt:new Date().toISOString()});
   }
  }
  return tracks.filter(track=>track.rangeHistory.some(record=>record.range.length>=3)).map(track=>{
   track.rangeHistory.sort((a,b)=>b.ageMyr-a.ageMyr);
   track.range=track.rangeHistory.find(record=>record.ageMyr<=1e-5)?.range||
    track.rangeHistory[track.rangeHistory.length-1]?.range||[];
   return track;
  });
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
  function renderSpeciesDetails(species){
  setDetailsTitle("SPECIES DETAILS");
  const form=element("form","atlas-bio-form");
  const name=makeFormField("LOCAL NAME",species.localName||"");name.control.placeholder="Leave blank to use the evolutionary identifier";
  const scientific=makeFormField("SCIENTIFIC NAME",species.scientificName);
  const group=field("ORGANISM GROUP",select(species.taxonomicGroup,[
   ["animal","Animal"],["plant","Plant"],["fungus","Fungus"],["microbe","Microbe"],["other","Other"]
  ]));
  const civilizationBuilder=input("","checkbox");civilizationBuilder.checked=Boolean(species.civilizationBuilder);
  const civilizationField=field("INTELLECTUAL · CIVILIZATION BUILDER",civilizationBuilder);
  const civilizationNote=element("small","atlas-bio-muted","A sapient species capable of language, cumulative culture, tool use and organized civilization.");
  const description=makeFormField("DESCRIPTION",species.description,"textarea",3);
  const bodyPlan=makeFormField("BODY PLAN",species.bodyPlan);
  const locomotion=makeFormField("LOCOMOTION",species.locomotion);
  const diet=makeFormField("DIET",species.diet);
  const habitat=makeFormField("HABITAT",species.habitat);
  const originAge=input(species.originAgeMyr??"","number");originAge.min="0";originAge.max=String(climateMaxTimeMyr);originAge.step="1";
  originAge.placeholder="Older than record";
  const extinctionAge=input(species.extinctionAgeMyr??"","number");extinctionAge.min="0";extinctionAge.max=String(climateMaxTimeMyr);extinctionAge.step="1";
  extinctionAge.placeholder="Still extant";
  const temporalGrid=element("div","atlas-bio-preference-grid");
  temporalGrid.append(field("FIRST APPEARANCE · MYR AGO",originAge),field("EXTINCTION · MYR AGO",extinctionAge));
  const preferences=climatePreferenceEditor(species.environmentalPreferences);
  const parents=[["","No known ancestor"],...data.species.filter(item=>item.id!==species.id&&isValidParent(data,species.id,item.id)).map(item=>[item.id,displaySpeciesName(item)])];
  const parent=field("ANCESTOR",select(species.parentSpeciesIds?.[0]||"",parents));
  form.append(
   name.wrapper,scientific.wrapper,group,civilizationField,civilizationNote,description.wrapper,
   bodyPlan.wrapper,locomotion.wrapper,diet.wrapper,habitat.wrapper,
   labeledHeading("GEOLOGICAL LIFESPAN","Leave first appearance blank if it predates the archive; leave extinction blank if still extant."),
   temporalGrid,labeledHeading("CLIMATE PREFERENCES","Conditions this species can tolerate; blank limits are unrestricted."),preferences.wrapper,parent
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
   species.bodyPlan=bodyPlan.control.value;
   species.locomotion=locomotion.control.value;
   species.diet=diet.control.value;
   species.habitat=habitat.control.value;
   const originValue=originAge.value.trim()===""?null:Number(originAge.value);
   const extinctionValue=extinctionAge.value.trim()===""?null:Number(extinctionAge.value);
   if((originValue!==null&&(!Number.isFinite(originValue)||originValue<0||originValue>climateMaxTimeMyr))||
      (extinctionValue!==null&&(!Number.isFinite(extinctionValue)||extinctionValue<0||extinctionValue>climateMaxTimeMyr))){
    saveStatus.textContent="Species ages must fall within the geological history.";return;
   }
   if(originValue!==null&&extinctionValue!==null&&originValue<extinctionValue){
    saveStatus.textContent="First appearance must be older than or equal to extinction.";return;
   }
   const climatePreferences=preferences.read();
   const {temperatureC,precipitationMmYr}=climatePreferences;
   if((temperatureC.min!==null&&temperatureC.max!==null&&temperatureC.min>temperatureC.max)||
      (precipitationMmYr.min!==null&&precipitationMmYr.max!==null&&precipitationMmYr.min>precipitationMmYr.max)||
      [temperatureC.min,temperatureC.max,precipitationMmYr.min,precipitationMmYr.max].some(value=>value!==null&&!Number.isFinite(value))||
      (precipitationMmYr.min!==null&&precipitationMmYr.min<0)||(precipitationMmYr.max!==null&&precipitationMmYr.max<0)){
    saveStatus.textContent="Climate preference ranges are invalid. Check each minimum and maximum.";return;
   }
   species.environmentalPreferences=climatePreferences;
   species.originAgeMyr=originValue;species.extinctionAgeMyr=extinctionValue;
   const parentId=parent.querySelector("select").value;
   species.parentSpeciesIds=parentId&&isValidParent(data,species.id,parentId)?[parentId]:[];
   species.updatedAt=new Date().toISOString();
   climateTimelineCache.clear();save();renderTree();renderDetails();drawRangeOverlay();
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
      bodyPlan:species.bodyPlan,locomotion:species.locomotion,diet:species.diet,habitat:species.habitat,
      parentSpeciesId:species.id,parentSpecies:species,originAgeMyr:mapAge,
      environmentalPreferences:species.environmentalPreferences,
      evolutionaryTraits:Object.assign({},species.evolutionaryTraits),
      initialPopulation:"Managed domestic stock",
      domestication:{status:"domesticated",wildAncestorSpeciesId:species.id,domesticatedBySpeciesId:domesticatingSpecies.id,
       domesticationAgeMyr:mapAge,uses,selectionGoals:uses,useDescription:explanation,generation:1}
     });
     data.species.push(domesticSpecies);
     data.relationships.push({id:crypto.randomUUID(),sourceSpeciesId:domesticatingSpecies.id,targetSpeciesId:domesticSpecies.id,type:"domesticates",description:explanation});
     data.evolutionaryEvents.push(createEvolutionEvent({
      type:"domestication",ageMyr:mapAge,title:displaySpeciesName(domesticSpecies)+" domesticated",
      description:displaySpeciesName(domesticatingSpecies)+" begins deliberately managing and selecting "+displaySpeciesName(species)+
       " for "+uses.map(key=>useOptions.find(option=>option[0]===key)?.[1]||key).join(", ").toLowerCase()+". "+explanation,
      speciesIds:[species.id,domesticSpecies.id,domesticatingSpecies.id]
     }));
     selectedSpeciesId=domesticSpecies.id;selectedPopulationId=domesticSpecies.populations[0]?.id||null;
     editingDomesticationId=null;save();renderTree();renderDetails();drawRangeOverlay();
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

  const populationsSection=element("section","atlas-bio-detail-section");
  populationsSection.append(labeledHeading("POPULATIONS","Each dated polygon is a maximum geographic envelope. Actual habitat is clipped to the cells that meet this species' climate preferences."));
  for(const population of species.populations||[])populationsSection.append(renderPopulation(species,population));
  const addPopulation=action("+ Add population","atlas-bio-button atlas-bio-secondary");
  addPopulation.addEventListener("click",()=>{
   const population=createPopulationRecord("Population "+((species.populations||[]).length+1));
   species.populations=species.populations||[];species.populations.push(population);
   selectedPopulationId=population.id;save();renderDetails();
  });
  populationsSection.append(addPopulation);detailsBody.append(populationsSection);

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
   remove.addEventListener("click",()=>{data.relationships=data.relationships.filter(item=>item.id!==relationship.id);climateTimelineCache.clear();save();renderDetails();});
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
     relationEditorOpen=false;climateTimelineCache.clear();save();renderDetails();
    });
    relationshipSection.append(relationshipForm);
   }
  }
  detailsBody.append(relationshipSection);
  detailsBody.append(renderClimateNiche(species),renderEvolutionaryHistory(species));
  const removeSpecies=action("Delete species","atlas-bio-button atlas-bio-danger");
  removeSpecies.addEventListener("click",()=>{
   if(!window.confirm("Delete "+displaySpeciesName(species)+"? Relationships and ecosystem memberships referencing it will also be removed."))return;
   data.species=data.species.filter(item=>item.id!==species.id);
   for(const item of data.species)item.parentSpeciesIds=(item.parentSpeciesIds||[]).filter(id=>id!==species.id);
   data.relationships=data.relationships.filter(item=>item.sourceSpeciesId!==species.id&&item.targetSpeciesId!==species.id);
   for(const ecosystem of data.ecosystems)ecosystem.speciesIds=(ecosystem.speciesIds||[]).filter(id=>id!==species.id);
   selectedSpeciesId=null;selectedPopulationId=null;rangeDrawing=null;save();renderAll();
  });
  detailsBody.append(removeSpecies);
 }
 function renderEcosystemDetails(ecosystem){
  setDetailsTitle("ECOSYSTEM DETAILS");
  const form=element("form","atlas-bio-form");
  const name=makeFormField("NAME",ecosystem.name);name.control.required=true;
  const biome=makeFormField("BIOME",ecosystem.biome);
  const description=makeFormField("DESCRIPTION",ecosystem.description,"textarea",4);
  form.append(name.wrapper,biome.wrapper,description.wrapper,labeledHeading("SPECIES","Select the organisms present in this ecosystem."));
  const membership=element("div","atlas-bio-membership-list");
  for(const species of data.species){
   const label=element("label","atlas-bio-membership");
   const checkbox=input("", "checkbox");checkbox.checked=(ecosystem.speciesIds||[]).includes(species.id);
   checkbox.addEventListener("change",()=>{
    const ids=new Set(ecosystem.speciesIds||[]);
    if(checkbox.checked)ids.add(species.id);else ids.delete(species.id);
    ecosystem.speciesIds=Array.from(ids);save();
   });
   label.append(checkbox,element("span","",displaySpeciesName(species)),element("small","",species.taxonomicGroup));
   membership.append(label);
  }
  if(!data.species.length)membership.append(element("p","atlas-bio-muted","Create species before assigning them to an ecosystem."));
  form.append(membership);
  const saveButton=action("Save changes","atlas-bio-button atlas-bio-primary");saveButton.type="submit";form.append(saveButton);
  form.addEventListener("submit",event=>{
   event.preventDefault();
   ecosystem.name=name.control.value.trim()||"Unnamed ecosystem";
   ecosystem.biome=biome.control.value.trim();
   ecosystem.description=description.control.value;
   save();renderEcosystems();renderDetails();
  });
  const remove=action("Delete ecosystem","atlas-bio-button atlas-bio-danger");
  remove.addEventListener("click",()=>{
   if(!window.confirm("Delete "+ecosystem.name+"?"))return;
   data.ecosystems=data.ecosystems.filter(item=>item.id!==ecosystem.id);
   selectedEcosystemId=null;save();renderAll();
  });
  detailsBody.append(form,remove);
 }
 function renderSpeciesCreateForm(){
  setDetailsTitle("NEW SPECIES");
  const form=element("form","atlas-bio-form");
  const templates=getSpeciesTemplates();
  const templateSelect=element("select","atlas-bio-input");
  templateSelect.append(new Option("Choose an Earth or fantasy template…",""));
  for(const setting of ["Earth","Fantasy"]){
   const groupOptions=templates.filter(template=>template.setting===setting);
   if(!groupOptions.length)continue;
   const group=element("optgroup","");group.label=setting+" templates";
   for(const template of groupOptions)group.append(new Option(template.localName+" · "+(template.civilizationBuilder?"intellectual":"wildlife"),template.id));
   templateSelect.append(group);
  }
  const templateStatus=element("small","atlas-bio-muted","Templates create editable starting species; draw their geographic range after creation.");
  const loadTemplate=action("Load template","atlas-bio-button atlas-bio-secondary");
  const templateSection=element("section","atlas-bio-create-tools");
  templateSection.append(labeledHeading("SPECIES TEMPLATES","Earth starting fauna and fantasy organisms."),field("TEMPLATE",templateSelect),loadTemplate,templateStatus);

  const aiPrompt=textarea("",3);aiPrompt.placeholder="Describe the organism: anatomy, ecology, behavior, environment, diet, intelligence and any unusual adaptations…";
  const aiStatus=element("small","atlas-bio-muted",window.__generateTextAvailable?"AI generation is available; generated fields will be filled in for review.":"No generateText provider is connected in this runtime.");
  const generate=action("Generate species with AI","atlas-bio-button atlas-bio-secondary");
  generate.disabled=!window.__generateTextAvailable||typeof window.generateText!=="function";
  const aiSection=element("section","atlas-bio-create-tools");
  aiSection.append(labeledHeading("AI SPECIES GENERATION","Describe a creature and have the model fill its species record."),field("PROMPT",aiPrompt),generate,aiStatus);

  const name=makeFormField("LOCAL NAME","");name.control.placeholder="Optional; blank uses the evolutionary identifier";
  const scientific=makeFormField("SCIENTIFIC NAME","");
  const group=field("ORGANISM GROUP",select("animal",[
   ["animal","Animal"],["plant","Plant"],["fungus","Fungus"],["microbe","Microbe"],["other","Other"]
  ]));
  const civilizationBuilder=input("","checkbox");civilizationBuilder.checked=false;
  const intellectualField=field("INTELLECTUAL · CIVILIZATION BUILDER",civilizationBuilder);
  const intellectualNote=element("small","atlas-bio-muted","Enable for a sapient species capable of language, cumulative culture and organized civilization.");
  const description=makeFormField("DESCRIPTION","","textarea",4);
  const bodyPlan=makeFormField("BODY PLAN","");
  const locomotion=makeFormField("LOCOMOTION","");
  const diet=makeFormField("DIET","");
  const habitat=makeFormField("HABITAT","");
  const originAge=input(mapAge,"number");originAge.min="0";originAge.max=String(climateMaxTimeMyr);originAge.step="1";
  const preferences=climatePreferenceEditor({surface:"land"});
  const ancestor=field("ANCESTOR",select("",[["","No known ancestor"],...data.species.map(item=>[item.id,displaySpeciesName(item)])]));
  const population=makeFormField("INITIAL POPULATION","");
  population.control.placeholder="Initial population";
  form.append(
   templateSection,aiSection,
   name.wrapper,scientific.wrapper,group,intellectualField,intellectualNote,description.wrapper,
   bodyPlan.wrapper,locomotion.wrapper,diet.wrapper,habitat.wrapper,
   field("FIRST APPEARANCE · MYR AGO",originAge),
   labeledHeading("CLIMATE PREFERENCES","Leave blank for unrestricted temperatures and rainfall."),preferences.wrapper,
   ancestor,population.wrapper
  );
  function applySpeciesDraft(draft){
   const value=draft&&typeof draft==="object"?draft:{};
   name.control.value=String(value.localName??value.name??"");
   scientific.control.value=String(value.scientificName??"");
   const taxonomicGroup=["animal","plant","fungus","microbe","other"].includes(value.taxonomicGroup)?value.taxonomicGroup:"animal";
   group.querySelector("select").value=taxonomicGroup;
   civilizationBuilder.checked=value.civilizationBuilder===true||String(value.civilizationBuilder??value.intellectualSpecies??"").toLowerCase()==="true";
   description.control.value=String(value.description??"");
   bodyPlan.control.value=String(value.bodyPlan??"");
   locomotion.control.value=String(value.locomotion??"");
   diet.control.value=String(value.diet??"");
   habitat.control.value=String(value.habitat??"");
   const preferencesValue=value.environmentalPreferences||{};
   preferences.set({
    temperatureC:preferencesValue.temperatureC||{},
    precipitationMmYr:preferencesValue.precipitationMmYr||{},
    surface:preferencesValue.surface||"land"
   });
   if(value.originAgeMyr!==undefined&&value.originAgeMyr!==null&&Number.isFinite(Number(value.originAgeMyr)))
    originAge.value=String(Math.max(0,Math.min(climateMaxTimeMyr,Number(value.originAgeMyr))));
   if(value.initialPopulation!==undefined)population.control.value=String(value.initialPopulation||"");
   const traits=value.evolutionaryTraits||{};
   const traitKeys=["temperatureOptimumC","temperatureBreadthC","precipitationOptimumMmYr","precipitationBreadthLog10","bodyMassKg","dispersalKmPerMyr","growthRatePerMyr","predatorResistance","foragingEfficiency","huntingEfficiency","adaptationRatePerMyr"];
   const cleaned={};
   for(const key of traitKeys)if(Number.isFinite(Number(traits[key])))cleaned[key]=Number(traits[key]);
   form.dataset.generatedTraits=JSON.stringify(cleaned);
  }
  loadTemplate.addEventListener("click",()=>{
   const template=templates.find(item=>item.id===templateSelect.value);
   if(!template){templateStatus.textContent="Choose a template first.";return;}
   applySpeciesDraft(template);
   templateStatus.textContent=template.localName+" loaded. Review its description, ecological preferences and traits before creating it.";
  });
  function parseGeneratedResult(result){
   if(result&&typeof result==="object"&&!Array.isArray(result)){
    if(result.species&&typeof result.species==="object")return result.species;
    if(result.localName||result.description||result.evolutionaryTraits)return result;
   }
   let textValue=typeof result==="string"?result:
    typeof result?.text==="string"?result.text:
    typeof result?.output_text==="string"?result.output_text:
    typeof result?.generatedText==="string"?result.generatedText:
    typeof result?.content==="string"?result.content:
    Array.isArray(result?.content)?result.content.map(part=>part?.text||"").join("\n"):"";
   textValue=String(textValue||"").trim().replace(/^\x60{3}(?:json)?\s*/i,"").replace(/\s*\x60{3}$/,"");
   const first=textValue.indexOf("{"),last=textValue.lastIndexOf("}");
   if(first<0||last<=first)throw new Error("The model did not return a JSON species record.");
   return JSON.parse(textValue.slice(first,last+1));
  }
  generate.addEventListener("click",async()=>{
   const prompt=aiPrompt.value.trim();
   if(!prompt){aiStatus.textContent="Describe the organism first.";return;}
   if(!window.__generateTextAvailable||typeof window.generateText!=="function"){
    aiStatus.textContent="The generateText provider is unavailable. Connect it in the hosting environment first.";return;
   }
   generate.disabled=true;generate.textContent="Generating…";aiStatus.textContent="Generating a structured species record…";
   try{
    const instruction=[
     "Create one biologically coherent species record for a planetary biosphere simulator.",
     "Return only a valid JSON object. Do not wrap it in Markdown or add commentary.",
     "Use exactly these fields: localName, scientificName, taxonomicGroup, civilizationBuilder, description, bodyPlan, locomotion, diet, habitat, initialPopulation, environmentalPreferences, evolutionaryTraits.",
     "taxonomicGroup must be animal, plant, fungus, microbe or other. civilizationBuilder must be a boolean and true only for a sapient species capable of language, cumulative culture, tool use and organized civilization.",
     "environmentalPreferences must contain temperatureC {min,max}, precipitationMmYr {min,max}, and surface (land, ocean or any). Use Celsius and mm/year; use null for genuinely unrestricted limits.",
     "evolutionaryTraits must contain temperatureOptimumC, temperatureBreadthC, precipitationOptimumMmYr, precipitationBreadthLog10, bodyMassKg, dispersalKmPerMyr, growthRatePerMyr, predatorResistance, foragingEfficiency, huntingEfficiency and adaptationRatePerMyr.",
     "Keep traits numerically plausible and internally consistent with anatomy and lifestyle. Do not give an animal human-level intellect unless the prompt explicitly asks for a sapient civilization builder.",
     "Description should cover identifying anatomy, ecology, behavior, diet and habitat. initialPopulation is an optional short label for the starting population (not a numerical count). Do not invent geographic ranges; those are authored separately."
    ].join("\n");
    let callbackText="";
    const generated=await window.generateText({
     instruction,
     startWith:"Species concept from the user:\n"+prompt+"\n\nReturn the completed species record as JSON.",
     stopSequences:[],
     hideStartWith:true,
     endButtons:"none",
     onStart(data){if(typeof data==="string")callbackText=data;else if(typeof data?.text==="string")callbackText=data.text;},
     onChunk(data){aiStatus.textContent="Generating species record…";if(typeof data==="string")callbackText+=data;else if(typeof data?.text==="string")callbackText+=data.text;},
     render(data){
      if(typeof data==="string"){callbackText=data;return data;}
      if(typeof data?.text==="string"){callbackText=data.text;return data.text;}
      return "";
     },
     onFinish(data){
      callbackText=typeof data==="string"?data:typeof data?.text==="string"?data.text:typeof data?.generatedText==="string"?data.generatedText:callbackText;
     }
    });
    let draft;
    try{draft=parseGeneratedResult(generated);}
    catch(error){
     if(!callbackText.trim())throw error;
     draft=parseGeneratedResult(callbackText);
    }
    applySpeciesDraft(draft);
    templateStatus.textContent="AI draft loaded.";
    aiStatus.textContent="Draft generated. Review all fields below; nothing is saved until you create the species.";
   }catch(error){
    aiStatus.textContent="Generation failed: "+(error?.message||"Could not parse the model response.");
   }finally{
    generate.disabled=!window.__generateTextAvailable||typeof window.generateText!=="function";
    generate.textContent="Generate species with AI";
   }
  });
  const actions=element("div","atlas-bio-form-actions");
  const create=action("Create species","atlas-bio-button atlas-bio-primary");create.type="submit";
  const cancel=action("Cancel","atlas-bio-button atlas-bio-subtle");
  cancel.addEventListener("click",()=>{editorMode=null;renderDetails();});
  actions.append(create,cancel);form.append(actions);
  form.addEventListener("submit",event=>{
   event.preventDefault();
   const firstAppearance=originAge.value.trim()===""?null:Number(originAge.value);
   if(firstAppearance!==null&&(!Number.isFinite(firstAppearance)||firstAppearance<0||firstAppearance>climateMaxTimeMyr)){
    saveStatus.textContent="First appearance must fall within this geological history.";return;
   }
   const climatePreferences=preferences.read();
   const {temperatureC,precipitationMmYr}=climatePreferences;
   if((temperatureC.min!==null&&temperatureC.max!==null&&temperatureC.min>temperatureC.max)||
      (precipitationMmYr.min!==null&&precipitationMmYr.max!==null&&precipitationMmYr.min>precipitationMmYr.max)||
      [temperatureC.min,temperatureC.max,precipitationMmYr.min,precipitationMmYr.max].some(value=>value!==null&&!Number.isFinite(value))||
      (precipitationMmYr.min!==null&&precipitationMmYr.min<0)||(precipitationMmYr.max!==null&&precipitationMmYr.max<0)){
    saveStatus.textContent="Climate preference ranges are invalid. Check each minimum and maximum.";return;
   }
   let evolutionaryTraits={};
   try{evolutionaryTraits=JSON.parse(form.dataset.generatedTraits||"{}");}catch{}
   const species=createSpeciesRecord({
    localName:name.control.value,
    scientificName:scientific.control.value,
    taxonomicGroup:group.querySelector("select").value,
    civilizationBuilder:civilizationBuilder.checked,
    description:description.control.value,
    bodyPlan:bodyPlan.control.value,
    locomotion:locomotion.control.value,
    diet:diet.control.value,
    habitat:habitat.control.value,
    parentSpeciesId:ancestor.querySelector("select").value,
    parentSpecies:speciesById(ancestor.querySelector("select").value),
    originAgeMyr:firstAppearance,
    environmentalPreferences:climatePreferences,
    evolutionaryTraits,
    initialPopulation:population.control.value.trim()
   });
   if(firstAppearance!==null){
    data.evolutionaryEvents.push(createEvolutionEvent({
     type:"first-appearance",ageMyr:firstAppearance,title:displaySpeciesName(species)+" first appears",
     description:"Recorded first appearance in the geological history.",speciesIds:[species.id]
    }));
   }
   data.species.push(species);selectedSpeciesId=species.id;selectedEcosystemId=null;selectedPopulationId=species.populations[0]?.id||null;showPotentialHabitat=true;
   editorMode=null;treeMode="species";climateTimelineCache.clear();save();renderAll();
  });
  detailsBody.append(form);
 }
 function renderEcosystemCreateForm(){
  setDetailsTitle("NEW ECOSYSTEM");
  const form=element("form","atlas-bio-form");
  const name=makeFormField("NAME","");name.control.placeholder="Ecosystem name";name.control.required=true;
  const biome=makeFormField("BIOME","");biome.control.placeholder="e.g. Temperate forest";
  const description=makeFormField("DESCRIPTION","","textarea",4);
  const selectedIds=new Set();
  const membership=element("div","atlas-bio-membership-list");
  for(const species of data.species){
   const label=element("label","atlas-bio-membership");
   const checkbox=input("","checkbox");
   checkbox.addEventListener("change",()=>checkbox.checked?selectedIds.add(species.id):selectedIds.delete(species.id));
   label.append(checkbox,element("span","",displaySpeciesName(species)),element("small","",species.taxonomicGroup));
   membership.append(label);
  }
  if(!data.species.length)membership.append(element("p","atlas-bio-muted","You can assign species after creating them."));
  const actions=element("div","atlas-bio-form-actions");
  const submit=action("Create ecosystem","atlas-bio-button atlas-bio-primary");submit.type="submit";
  const cancel=action("Cancel","atlas-bio-button atlas-bio-subtle");
  cancel.addEventListener("click",()=>{editorMode=null;renderDetails();});
  actions.append(submit,cancel);
  form.append(name.wrapper,biome.wrapper,description.wrapper,labeledHeading("SPECIES","Optional members"),membership,actions);
  form.addEventListener("submit",event=>{
   event.preventDefault();if(!name.control.value.trim())return;
   const ecosystem={id:crypto.randomUUID(),name:name.control.value.trim(),biome:biome.control.value.trim(),description:description.control.value,speciesIds:Array.from(selectedIds)};
   data.ecosystems.push(ecosystem);selectedEcosystemId=ecosystem.id;selectedSpeciesId=null;editorMode=null;treeMode="ecosystems";save();renderAll();
  });
  detailsBody.append(form);
 }
 function updatePopulationRangeDisplays(species){
  for(const population of species.populations||[]){
   const card=Array.from(detailsBody.querySelectorAll(".atlas-bio-population")).find(item=>item.dataset.populationId===population.id);
   if(!card)continue;
   const record=populationRangeAtAge(population,mapAge),count=record?.range?.length||0;
   const drawing=rangeDrawing?.populationId===population.id;
   const label=card.querySelector("[data-range-summary]");
   if(label)label.textContent=drawing
    ?"Click the map to add points ("+rangeDrawing.points.length+")"
    :count>=3?count+" range points · "+(population.rangeHistory||[]).length+" dated ranges"
    :record?"No mapped range at "+formatBioAge(mapAge)
    :"No range recorded at "+formatBioAge(mapAge);
   const draw=card.querySelector("[data-range-action]");
   if(draw){
    draw.textContent=drawing?"Finish range":"Draw range";
    draw.disabled=!speciesExistsAtAge(species,mapAge);
    draw.title=draw.disabled?"This species did not exist during the selected geological era.":"Record this population's range at the selected geological age.";
   }
   const row=card.querySelector(".atlas-bio-range-row");
   let clear=card.querySelector("[data-range-clear]");
   if(record&&!clear){
    clear=action("Clear at this age","atlas-bio-button atlas-bio-subtle");
    clear.dataset.rangeClear="true";
    clear.addEventListener("click",()=>{
     setPopulationRangeAtAge(population,mapAge,[]);
     selectedPopulationId=population.id;save();climateTimelineCache.clear();
     renderDetails();drawRangeOverlay();
    });
    row?.append(clear);
   }else if(!record&&clear)clear.remove();
  }
 }
 function updatePopulationHistoryDisplays(species){
  for(const section of Array.from(detailsBody.querySelectorAll(".atlas-bio-population-history"))){
   const population=(species.populations||[]).find(item=>item.id===section.dataset.populationId);
   if(population)section.replaceWith(renderPopulationEcology(species,population));
  }
 }
 function renderEvolutionSimulator(){
  setDetailsTitle("EVOLUTION RECONSTRUCTION");
  const section=element("section","atlas-bio-form atlas-bio-evolution-workspace");
  section.append(labeledHeading("RECONSTRUCT LIFE'S HISTORY",
   "Record where species existed and how they are related. The solver fills the unobserved population and lineage history between those constraints."));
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
  const occurrencePanel=element("section","atlas-bio-detail-section");
  occurrencePanel.append(labeledHeading("1 · WHERE AND WHEN?",
   "Move the geological timeline to a date, choose a species, then click its known location on the map."));
  const occurrenceSpecies=select(selectedSpeciesId&&speciesById(selectedSpeciesId)?selectedSpeciesId:data.species[0].id,speciesOptions);
  const minimum=input("100","number");minimum.min="1";minimum.step="1";
  const occurrenceControls=element("div","atlas-bio-preference-grid");
  occurrenceControls.append(field("SPECIES",occurrenceSpecies),field("MINIMUM POPULATION IF UNKNOWN",minimum));
  const pin=action(constraintCapture?"Click the map to place the pin":"＋ Add occurrence at "+formatBioAge(mapAge),"atlas-bio-button atlas-bio-primary");
  pin.disabled=Boolean(constraintCapture);
  pin.addEventListener("click",()=>{
   const selected=speciesById(occurrenceSpecies.value);
   if(!selected)return;
   constraintCapture={speciesId:selected.id,minimumPopulation:Math.max(1,Number(minimum.value)||100),ageMyr:mapAge};
   rangeDrawing=null;
   saveStatus.textContent="Click the map to record "+displaySpeciesName(selected)+" at "+formatBioAge(mapAge)+".";
   renderDetails();
  });
  const captureNote=element("p","atlas-bio-muted",constraintCapture
   ?"Click the map once to record the selected species at the current geological date."
   :"The map pin records longitude and latitude. It is resolved to the nearest geological simulation cell.");
  occurrencePanel.append(occurrenceControls,pin,captureNote);
  if(constraintCapture){
   const cancelPin=action("Cancel pin","atlas-bio-button atlas-bio-subtle");
   cancelPin.addEventListener("click",()=>{constraintCapture=null;renderDetails();});
   occurrencePanel.append(cancelPin);
  }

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
   activeEvolutionResultId=null;save();renderDetails();
  });
  relationshipPanel.append(relationshipGrid,addRelationship);

  const constraintPanel=element("section","atlas-bio-detail-section");
  constraintPanel.append(labeledHeading("CONSTRAINTS",data.evolutionConstraints.length+" recorded"));
  if(!data.evolutionConstraints.length)constraintPanel.append(element("p","atlas-bio-muted","No constraints yet. Add a dated map occurrence to begin."));
  for(const constraint of data.evolutionConstraints){
   const row=element("div","atlas-bio-evolution-event");
   const copy=element("div","atlas-bio-evolution-copy");
   if(constraint.type==="occurrence"){
    const species=speciesById(constraint.speciesId);
    copy.append(element("strong","",species?displaySpeciesName(species):"Missing species"));
    copy.append(element("span","",formatBioAge(constraint.ageMyr)+" · "+Number(constraint.lat).toFixed(2)+"°, "+Number(constraint.lon).toFixed(2)+"°"));
   }else{
    const a=speciesById(constraint.speciesAId),b=speciesById(constraint.speciesBId);
    copy.append(element("strong","",(a?displaySpeciesName(a):"Missing species")+" ↔ "+(b?displaySpeciesName(b):"Missing species")));
    copy.append(element("span","",constraint.degree==="distant"?"Distant relatives":"Close relatives / cousins"));
    if(constraint.mrcaAgeMyr!=null)copy.append(element("small","","Required common ancestor age: "+formatBioAge(constraint.mrcaAgeMyr)));
   }
   const remove=action("×","atlas-bio-icon-button");remove.title="Remove constraint";
   remove.addEventListener("click",()=>{
    data.evolutionConstraints=data.evolutionConstraints.filter(item=>item.id!==constraint.id);
    activeEvolutionResultId=null;save();renderDetails();drawRangeOverlay();
   });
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
   field("SELECTION STRENGTH",adaptation),field("ISOLATION TO SPECIATION · MYR",isolation),field("TRAIT DIVERGENCE",divergence));
  parameters.append(advancedSummary,element("p","atlas-bio-muted","Defaults are deliberately conservative. These controls alter the scenario; they are not measured biological constants."),advancedGrid);

  const run=action("Reconstruct evolutionary history","atlas-bio-button atlas-bio-primary");
  run.disabled=!data.evolutionConstraints.some(item=>item.type==="occurrence");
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
       civilizationBuilder:false,
       environmentalPreferences:{
        temperatureC:{min:Math.min(Number(a.environmentalPreferences?.temperatureC?.min??0),Number(b.environmentalPreferences?.temperatureC?.min??0)),
         max:Math.max(Number(a.environmentalPreferences?.temperatureC?.max??0),Number(b.environmentalPreferences?.temperatureC?.max??0))},
        precipitationMmYr:{min:Math.min(Number(a.environmentalPreferences?.precipitationMmYr?.min??0),Number(b.environmentalPreferences?.precipitationMmYr?.min??0)),
         max:Math.max(Number(a.environmentalPreferences?.precipitationMmYr?.max??0),Number(b.environmentalPreferences?.precipitationMmYr?.max??0))},
        surface:a.environmentalPreferences?.surface===b.environmentalPreferences?.surface?a.environmentalPreferences.surface:"any"
       },
       initialPopulation:"Inferred ancestral population",
       originAgeMyr:ancestor.ancestorStartAgeMyr
      });
      record.extinctionAgeMyr=ancestor.divergenceAgeMyr;
      data.species.push(record);
      if(constraint)constraint.ancestorSpeciesId=record.id;
      const sharedParent=(a.parentSpeciesIds||[]).find(id=>(b.parentSpeciesIds||[]).includes(id));
      if(ancestor.parentAncestorId&&ancestorRecords.has(ancestor.parentAncestorId))record.parentSpeciesIds=[ancestorRecords.get(ancestor.parentAncestorId).id];
      else if(sharedParent)record.parentSpeciesIds=[sharedParent];
      data.evolutionaryEvents.push(createEvolutionEvent({
       type:"inferred-common-ancestor",ageMyr:ancestor.divergenceAgeMyr,
       title:record.localName+" reconstructed",
       description:"Inserted to satisfy the specified "+ancestor.degree+" relationship between "+displaySpeciesName(a)+" and "+displaySpeciesName(b)+".",
       speciesIds:[record.id,a.id,b.id]
      }));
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
     if(nearest){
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
    let generatedIndex=1;
    for(const lineage of (result.lineages||[]).filter(item=>item.generated&&!item.inferred&&item.parentLineageId)){
     const parent=lineageToSpecies.get(lineage.parentLineageId)||speciesById(lineage.parentSpeciesId);
     if(!parent)continue;
     const last=lineage.history?.[lineage.history.length-1],profile=last?.traitProfile||{};
     const child=createSpeciesRecord({
      localName:displaySpeciesName(parent)+" descendant "+generatedIndex++,
      taxonomicGroup:parent.taxonomicGroup,
      description:"Descendant lineage generated by spatial isolation, local adaptation and population divergence in the evolutionary reconstruction.",
      bodyPlan:parent.bodyPlan,locomotion:parent.locomotion,diet:parent.diet,habitat:parent.habitat,
      civilizationBuilder:Boolean(parent.civilizationBuilder),
      parentSpeciesId:parent.id,parentSpecies:parent,
      environmentalPreferences:preferencesFromTraitProfile(profile,parent.environmentalPreferences?.surface||"any"),
      evolutionaryTraits:speciesTraitProfile(profile,parent.evolutionaryTraits||{}),
      initialPopulation:"Inferred descendant population",
      originAgeMyr:lineage.originAgeMyr
     });
     child.extinctionAgeMyr=lineage.extinctionAgeMyr??null;
     data.species.push(child);lineage.speciesId=child.id;lineageToSpecies.set(lineage.id,child);
     for(const snapshot of result.snapshots||[])for(const item of snapshot.lineages||[])if(item.lineageId===lineage.id)item.speciesId=child.id;
    }
    data.evolutionarySimulations=data.evolutionarySimulations||[];
    data.evolutionarySimulations.push(result);
    activeEvolutionResultId=result.id;
    evolutionOverlaySpeciesId=result.seedSpeciesIds?.includes(selectedSpeciesId)?selectedSpeciesId:(result.seedSpeciesIds?.[0]||null);
    save();renderTree();renderDetails();drawRangeOverlay();
    saveStatus.textContent="History reconstructed · "+result.lineages.length+" lineages · "+result.events.length+" demographic/evolutionary events · "+result.snapshots.length+" replay frames.";
   };
   worker.onerror=event=>{
    finish();run.disabled=false;run.textContent="Reconstruct evolutionary history";
    saveStatus.textContent="Evolution worker failed: "+(event.message||"Unknown worker error");
   };
   try{
    worker.postMessage({
     species:data.species,constraints:data.evolutionConstraints,relationships:data.relationships||[],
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

  section.append(occurrencePanel,relationshipPanel,constraintPanel,parameters,run);
  const previous=(data.evolutionarySimulations||[]).slice().reverse();
  if(previous.length){
   const results=element("section","atlas-bio-detail-section");
   results.append(labeledHeading("RECONSTRUCTIONS","Select a history to replay its population maps and lineage outcomes."));
   for(const result of previous.slice(0,6)){
    const row=element("div","atlas-bio-evolution-event");
    const copy=element("div","atlas-bio-evolution-copy");
    copy.append(element("strong","",formatBioAge(result.startAgeMyr)+" → "+formatBioAge(result.endAgeMyr)));
    copy.append(element("span","",(result.lineages||[]).length+" lineages · "+(result.events||[]).length+" events · "+(result.snapshots||[]).length+" map frames"));
    const show=action(activeEvolutionResultId===result.id?"Showing map":"Show population map","atlas-bio-button atlas-bio-secondary");
    show.addEventListener("click",()=>{
     activeEvolutionResultId=result.id;
     const occurrence=(result.constraints||[]).find(item=>item.type==="occurrence");
     evolutionOverlaySpeciesId=selectedSpeciesId||occurrence?.speciesId||null;
     renderDetails();drawRangeOverlay();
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
    renderDetails();drawRangeOverlay();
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
 function renderDetails(){
  detailsBody.replaceChildren();
  if(editorMode==="species"){renderSpeciesCreateForm();detailsBody.append(saveStatus);return;}
  if(editorMode==="ecosystem"){renderEcosystemCreateForm();detailsBody.append(saveStatus);return;}
  if(editorMode==="evolution"){renderEvolutionSimulator();detailsBody.append(saveStatus);return;}
  const species=activeSpecies();
  if(species){renderSpeciesDetails(species);detailsBody.append(saveStatus);return;}
  const ecosystem=ecosystemById(selectedEcosystemId);
  if(ecosystem){renderEcosystemDetails(ecosystem);detailsBody.append(saveStatus);return;}
  setDetailsTitle("SPECIES DETAILS");
  const empty=emptyState(
   "Select an organism",
   "Choose a species in the tree to inspect its description, populations, phenotypes, range and ecological relationships.",
   "Create species",
   ()=>openEditor("species")
  );
  detailsBody.append(empty);
  const counts=element("div","atlas-bio-counts");
  counts.append(
   element("span","",data.species.length+" species"),
   element("span","",data.species.reduce((sum,item)=>sum+(item.populations||[]).length,0)+" populations"),
   element("span","",data.ecosystems.length+" ecosystems")
  );
  detailsBody.append(counts,saveStatus);
 }
 function openEditor(type){onSelection?.();editorMode=type;selectedSpeciesId=null;selectedEcosystemId=null;selectedPopulationId=null;showPotentialHabitat=false;relationEditorOpen=false;eventEditorOpen=false;editingPhenotypePopulationId=null;rangeDrawing=null;renderTree();renderDetails();drawRangeOverlay();}
 function renderAll(){
  addButton.textContent=treeMode==="species"?"＋ Species":"＋ Ecosystem";
  viewButton.textContent=treeMode==="species"?"Ecosystems":"Species tree";
  if(treeTitle)treeTitle.textContent=treeMode==="species"?"SPECIES TREE":"ECOSYSTEMS";
  renderTree();renderDetails();drawRangeOverlay();
 }
 function finishRange(){
  if(!rangeDrawing)return;
  if(rangeDrawing.points.length<3){
   saveStatus.textContent="Add at least three map points to define a range.";
   return;
  }
  const species=speciesById(rangeDrawing.speciesId);
  const population=populationById(species,rangeDrawing.populationId);
  if(population){
   setPopulationRangeAtAge(population,rangeDrawing.ageMyr??mapAge,rangeDrawing.points);
   selectedSpeciesId=species.id;selectedPopulationId=population.id;
  }
  rangeDrawing=null;climateTimelineCache.clear();save();renderDetails();renderTree();drawRangeOverlay();
 }
 function openCreateFromHeader(){
  openEditor(treeMode==="species"?"species":"ecosystem");
 }
 addButton.addEventListener("click",openCreateFromHeader);
 viewButton.addEventListener("click",()=>{
  treeMode=treeMode==="species"?"ecosystems":"species";
  selectedSpeciesId=null;selectedEcosystemId=null;selectedPopulationId=null;editorMode=null;
  relationEditorOpen=false;eventEditorOpen=false;editingPhenotypePopulationId=null;editingPopulationEcologyId=null;rangeDrawing=null;
  renderAll();
 });
 fitButton.addEventListener("click",fitTree);
 evolutionButton.addEventListener("click",()=>{
  onSelection?.();editorMode="evolution";selectedEcosystemId=null;selectedPopulationId=null;
  relationEditorOpen=false;eventEditorOpen=false;editingPhenotypePopulationId=null;rangeDrawing=null;
  renderDetails();drawRangeOverlay();
 });
 function setMapOptions(next){
  mapView=Object.assign({},mapView,next||{});
  drawRangeOverlay();
 }
 function formatBioAge(age){
  const value=Math.max(0,Number(age)||0);
  if(value<1e-3)return "present day";
  return value>=1000?(value/1000).toFixed(value%1000===0?0:1)+" billion years ago":Math.round(value).toLocaleString()+" million years ago";
 }
 function setClimateHistory(climate,mesh,maxTimeMyr){
  climateArchive=climate||null;climateMesh=mesh||null;
  climateMaxTimeMyr=Math.max(0,Number(maxTimeMyr)||300);
  climateTimelineCache.clear();potentialHabitatCache.clear();
  renderDetails();
 }
 function setMapTime(age){
  const nextAge=Math.max(0,Number(age)||0);
  if(rangeDrawing&&Math.abs(nextAge-(rangeDrawing.ageMyr??mapAge))>1e-3){
   rangeDrawing=null;
   saveStatus.textContent="Range drawing cancelled because the geological time changed.";
  }
  if(constraintCapture&&Math.abs(nextAge-Number(constraintCapture.ageMyr))>1e-4){
   constraintCapture=null;
   saveStatus.textContent="Occurrence pin cancelled because the geological time changed.";
  }
  mapAge=nextAge;
  drawRangeOverlay();
  updateTreeTemporalState();
  const species=activeSpecies();
  if(species){
   updatePopulationRangeDisplays(species);
   const climateSection=detailsBody.querySelector(".atlas-bio-climate-section");
   if(climateSection)climateSection.replaceWith(renderClimateNiche(species));
   updatePopulationHistoryDisplays(species);
  }else if(!editorMode&&!relationEditorOpen&&!eventEditorOpen&&!editingPhenotypePopulationId)renderDetails();
 }
 renderAll();drawRangeOverlay();
 onIntellectualSpeciesChange?.(data.species.some(item=>item.civilizationBuilder&&speciesExistsAtAge(item,0)));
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
