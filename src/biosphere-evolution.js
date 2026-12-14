const DEG=180/Math.PI;
const RAD=Math.PI/180;
function clamp(value,min,max){return Math.max(min,Math.min(max,value));}
function wrapLon(value){return ((value+180)%360+360)%360-180;}
function inside(point,polygon){
 if(!polygon||polygon.length<3)return true;
 let inside=false,reference=polygon[0].lon;
 const x=reference+((point.lon-reference+540)%360)-180;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[i],b=polygon[j];
  if((a.lat>point.lat)!==(b.lat>point.lat)&&x<(b.lon-a.lon)*(point.lat-a.lat)/(b.lat-a.lat)+a.lon)inside=!inside;
 }
 return inside;
}
function frameAge(frame,maxTime){return Math.max(0,maxTime-(Number(frame.time)||0));}
function makeCells(mesh){
 const xyz=mesh?.xyz,n=Number(mesh?.numCells)||0,out=[];
 if(!xyz||!n)return out;
 for(let i=0;i<n;i++){
  const x=Number(xyz[i*3]),y=Number(xyz[i*3+1]),z=Number(xyz[i*3+2]);
  out.push({i,lon:Math.atan2(y,x)*DEG,lat:Math.asin(clamp(z,-1,1))*DEG});
 }
 return out;
}
function frameSuitability(species,frame,cells,rangePolygon=null){
 const p=species.environmentalPreferences||{},t=p.temperatureC||{},r=p.precipitationMmYr||{};
 const surface=p.surface||"any",temp=frame.temperatureDeciK,rain=frame.precipitationMmYr,land=frame.surfaceType;
 const result=new Uint8Array(cells.length);
 if(!temp||!rain)return result;
 for(const cell of cells){
  if(rangePolygon&&!inside(cell,rangePolygon))continue;
  const c=temp[cell.i]/10-273.15,mm=Number(rain[cell.i]),isLand=Number(land?.[cell.i])===1;
  if((t.min==null||c>=Number(t.min))&&(t.max==null||c<=Number(t.max))&&
   (r.min==null||mm>=Number(r.min))&&(r.max==null||mm<=Number(r.max))&&
   (surface==="any"||(surface==="land"&&isLand)||(surface==="ocean"&&!isLand)))result[cell.i]=1;
 }
 return result;
}
function angularDistance(a,b){
 const p1=a.lat*RAD,p2=b.lat*RAD,dl=(a.lon-b.lon)*RAD;
 return Math.acos(clamp(Math.sin(p1)*Math.sin(p2)+Math.cos(p1)*Math.cos(p2)*Math.cos(dl),-1,1));
}
function buildSpatialIndex(cells,binDegrees){
 const bins=new Map();
 for(const cell of cells){
  const key=Math.floor((cell.lon+180)/binDegrees)+":"+Math.floor((cell.lat+90)/binDegrees);
  if(!bins.has(key))bins.set(key,[]);
  bins.get(key).push(cell.i);
 }
 return bins;
}
function nearbyCandidates(cell,bins,binDegrees){
 const bx=Math.floor((cell.lon+180)/binDegrees),by=Math.floor((cell.lat+90)/binDegrees),found=[];
 for(let y=by-1;y<=by+1;y++)for(let x=bx-1;x<=bx+1;x++)
  for(const id of bins.get(x+":"+y)||[])found.push(id);
 return found;
}
function connectedComponents(occupied,cells,bins,binDegrees,cellSpacingRad){
 const unseen=new Set();for(let i=0;i<occupied.length;i++)if(occupied[i])unseen.add(i);
 const groups=[];
 while(unseen.size){
  const start=unseen.values().next().value;unseen.delete(start);
  const group=[start],queue=[start];
  while(queue.length){
   const id=queue.pop(),cell=cells[id];
   for(const candidate of nearbyCandidates(cell,bins,binDegrees)){
    if(!unseen.has(candidate))continue;
    if(angularDistance(cell,cells[candidate])<=cellSpacingRad*1.8){
     unseen.delete(candidate);queue.push(candidate);group.push(candidate);
    }
   }
  }
  groups.push(group);
 }
 return groups.sort((a,b)=>b.length-a.length);
}
function polygonFromCells(ids,cells){
 if(!ids.length)return [];
 const sample=ids.length>180?ids.filter((_,i)=>i%Math.ceil(ids.length/180)===0):ids;
 const points=sample.map(id=>({lon:cells[id].lon,lat:cells[id].lat}));
 // This hull is a display envelope only; occupancy remains cell-based in the simulation record.
 const sorted=points.slice().sort((a,b)=>a.lon-b.lon||a.lat-b.lat);
 const cross=(o,a,b)=>(a.lon-o.lon)*(b.lat-o.lat)-(a.lat-o.lat)*(b.lon-o.lon);
 const lower=[],upper=[];
 for(const p of sorted){while(lower.length>=2&&cross(lower.at(-2),lower.at(-1),p)<=0)lower.pop();lower.push(p);}
 for(const p of sorted.slice().reverse()){while(upper.length>=2&&cross(upper.at(-2),upper.at(-1),p)<=0)upper.pop();upper.push(p);}
 return lower.slice(0,-1).concat(upper.slice(0,-1));
}
function initialOccupancy(species,population,cells,frame,ageMyr){
 const records=population?.rangeHistory||[];
 const selected=records.filter(item=>Number(item.ageMyr)>=Number(ageMyr)-1e-6).sort((a,b)=>Number(a.ageMyr)-Number(b.ageMyr))[0]||records.slice().sort((a,b)=>Math.abs(Number(a.ageMyr)-Number(ageMyr))-Math.abs(Number(b.ageMyr)-Number(ageMyr)))[0];
 const range=selected?.range?.length?selected.range:population?.range;
 const occupancy=new Uint8Array(cells.length);
 if(Array.isArray(range)&&range.length>=3){
  for(const cell of cells)if(inside(cell,range))occupancy[cell.i]=1;
 }else{
  const suitable=frameSuitability(species,frame,cells);
  occupancy.set(suitable);
 }
 return occupancy;
}
export function runEvolutionSimulation({mode="forward",seeds=[],climate,mesh,maxTimeMyr,dispersalKmPerMyr=8,speciationIsolationMyr=12,maxBranches=24}={}){
 const frames=(climate?.frames||[]).slice().sort((a,b)=>Number(a.time)-Number(b.time));
 const cells=makeCells(mesh),maxTime=Math.max(0,Number(maxTimeMyr)||0);
 if(!frames.length||!cells.length)throw new Error("Saved geological climate frames and mesh data are required.");
 if(!seeds.length)throw new Error("Select at least one starting species.");
 const ordered=mode==="backward"?frames.slice().reverse():frames;
 const first=ordered[0],last=ordered.at(-1);
 const firstAge=frameAge(first,maxTime),lastAge=frameAge(last,maxTime);
 const cellSpacing=Math.sqrt(4*Math.PI/cells.length),binDegrees=Math.max(1,cellSpacing*DEG*2);
 const bins=buildSpatialIndex(cells,binDegrees);
 const lineages=seeds.map(seed=>{
  const population=(seed.populations||[])[0]||null;
  return {id:crypto.randomUUID(),seedSpeciesId:seed.id,name:seed.localName||seed.name||seed.evolutionaryId,
   parentLineageId:null,originAgeMyr:firstAge,extinctionAgeMyr:null,occupancy:initialOccupancy(seed,population,cells,first,firstAge),
   species:seed,isolatedFrames:0,history:[],children:[]};
 });
 const events=[],snapshots=[];
 const count=mask=>{let n=0;for(const v of mask)if(v)n++;return n;};
 for(let step=0;step<ordered.length;step++){
  const frame=ordered[step],age=frameAge(frame,maxTime),dt=step?Math.abs(frameAge(ordered[step-1],maxTime)-age):0;
  const next=[];
  for(const lineage of lineages){
   if(lineage.extinctionAgeMyr!==null)continue;
   const suitable=frameSuitability(lineage.species,frame,cells);
   const previous=lineage.occupancy,expanded=new Uint8Array(previous.length);
   const maxDistance=Math.max(cellSpacing*1.25,Number(dispersalKmPerMyr)*1000*dt/6371000);
   for(let i=0;i<previous.length;i++)if(previous[i]&&suitable[i])expanded[i]=1;
   for(let i=0;i<previous.length;i++)if(suitable[i]&&!expanded[i]){
    const cell=cells[i];
    for(const sourceId of nearbyCandidates(cell,bins,binDegrees)){
     if(previous[sourceId]&&angularDistance(cell,cells[sourceId])<=maxDistance){expanded[i]=1;break;}
    }
   }
   const groups=connectedComponents(expanded,cells,bins,binDegrees,cellSpacing);
   const viable=groups.filter(group=>group.length>=Math.max(2,Math.ceil(cells.length*0.00008)));
   const major=viable[0]||[];
   lineage.occupancy=new Uint8Array(previous.length);for(const id of major)lineage.occupancy[id]=1;
   const occupied=count(lineage.occupancy);
   lineage.history.push({ageMyr:age,occupiedCells:occupied,range:polygonFromCells(major,cells),cellIds:major.slice()});
   if(occupied===0){lineage.extinctionAgeMyr=age;events.push({type:"extinction",ageMyr:age,lineageId:lineage.id});}
   const isolated=viable.slice(1);
   if(isolated.length&&step>0)lineage.isolatedFrames++;else lineage.isolatedFrames=0;
   if(lineage.isolatedFrames>=Math.max(1,Math.floor(Number(speciationIsolationMyr)/Math.max(1,dt)))&&lineages.length<maxBranches){
    const split=isolated[0];const childMask=new Uint8Array(previous.length);for(const id of split)childMask[id]=1;
    const child={id:crypto.randomUUID(),seedSpeciesId:lineage.seedSpeciesId,name:lineage.name+" · isolated lineage",
     parentLineageId:lineage.id,originAgeMyr:age,extinctionAgeMyr:null,occupancy:childMask,species:lineage.species,
     isolatedFrames:0,history:[{ageMyr:age,occupiedCells:split.length,range:polygonFromCells(split,cells),cellIds:split.slice()}],children:[]};
    lineage.children.push(child.id);next.push(child);lineage.isolatedFrames=0;
    events.push({type:"allopatric-split",ageMyr:age,parentLineageId:lineage.id,childLineageId:child.id,isolatedCells:split.length});
   }
  }
  if(next.length)lineages.push(...next);
  snapshots.push({ageMyr:age,lineages:lineages.map(item=>({id:item.id,occupiedCells:count(item.occupancy),parentLineageId:item.parentLineageId}))});
 }
 if(mode==="backward"&&lineages.length>=2){
  const roots=lineages.filter(item=>!item.parentLineageId&&item.seedSpeciesId);
  let common=null;
  const ageFrames=roots[0]?.history||[];
  for(const candidate of ageFrames){
   const sets=roots.map(root=>root.history.find(frame=>Math.abs(frame.ageMyr-candidate.ageMyr)<1e-4)?.cellIds||[]);
   if(sets.length<2||sets.some(set=>!set.length))continue;
   let shared=new Set(sets[0]);for(const set of sets.slice(1)){const current=new Set(set);shared=new Set([...shared].filter(id=>current.has(id)));}
   if(shared.size>=2){common={ageMyr:candidate.ageMyr,cellIds:[...shared]};break;}
  }
  if(common){
   const ancestor={id:crypto.randomUUID(),seedSpeciesId:null,name:"Inferred common ancestor",parentLineageId:null,
    originAgeMyr:common.ageMyr,extinctionAgeMyr:null,history:[{ageMyr:common.ageMyr,occupiedCells:common.cellIds.length,
    range:polygonFromCells(common.cellIds,cells),cellIds:common.cellIds}],children:roots.map(root=>root.id)};
   for(const root of roots)root.parentLineageId=ancestor.id;
   lineages.push(ancestor);
   events.push({type:"inferred-common-ancestor",ageMyr:common.ageMyr,lineageId:ancestor.id,descendantLineageIds:ancestor.children.slice()});
  }
 }
 return {id:crypto.randomUUID(),mode,createdAt:new Date().toISOString(),startAgeMyr:firstAge,endAgeMyr:lastAge,
  dispersalKmPerMyr:Number(dispersalKmPerMyr),speciationIsolationMyr:Number(speciationIsolationMyr),
  seedSpeciesIds:seeds.map(item=>item.id),events,snapshots,
  lineages:lineages.map(({id,seedSpeciesId,name,parentLineageId,originAgeMyr,extinctionAgeMyr,history,children})=>
   ({id,seedSpeciesId,name,parentLineageId,originAgeMyr,extinctionAgeMyr,history:history.map(({cellIds,...frame})=>frame),children})),
  notes:["Cell-based range and dispersal reconstruction across saved geological climate frames.",
   "Continental barriers are represented indirectly through land/ocean and climate suitability; ocean crossings depend on dispersal distance.",
   "Speciation is a heuristic triggered by persistent disconnected suitable regions, not a genetic or fully spatial population-genetics model.",
   "Backward runs reconstruct plausible ancestral occupancy from present-day ranges; they do not uniquely infer true ancestry."]};
}
