const DEG=180/Math.PI;
const RAD=Math.PI/180;
const EARTH_RADIUS_KM=6371;
const TRAIT_KEYS=["temperatureOptimumC","logPrecipitationOptimum","temperatureBreadthC","logPrecipitationBreadth","logBodyMassKg","dispersalKmPerMyr","growthRatePerMyr","predatorResistance","foragingEfficiency","huntingEfficiency"];

function clamp(value,min,max){return Math.max(min,Math.min(max,value));}
function stableId(){return globalThis.crypto?.randomUUID?.()||("evo-"+Math.random().toString(36).slice(2));}
function makeRandom(seed){
 let state=2166136261;
 for(const char of String(seed??"world-evolution")){state^=char.charCodeAt(0);state=Math.imul(state,16777619);}
 let spare=null;
 const uniform=()=>{state+=0x6D2B79F5;let t=state;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
 return{
  uniform,
  normal(){
   if(spare!==null){const value=spare;spare=null;return value;}
   const u=Math.max(1e-12,uniform()),v=uniform(),m=Math.sqrt(-2*Math.log(u));
   spare=m*Math.sin(2*Math.PI*v);return m*Math.cos(2*Math.PI*v);
  }
 };
}
function frameAge(frame,maxTime){return Math.max(0,maxTime-(Number(frame.time)||0));}
function makeCells(mesh){
 const xyz=mesh?.xyz,n=Number(mesh?.numCells)||0;
 if(!xyz||!n||xyz.length<n*3)throw new Error("The saved surface mesh is missing valid cell coordinates.");
 const cells=new Array(n);
 for(let i=0;i<n;i++){
  const x=Number(xyz[i*3]),y=Number(xyz[i*3+1]),z=Number(xyz[i*3+2]);
  const length=Math.hypot(x,y,z)||1;
  cells[i]={i,x:x/length,y:y/length,z:z/length,lon:Math.atan2(y,x)*DEG,lat:Math.asin(clamp(z/length,-1,1))*DEG};
 }
 return cells;
}
function angularDistance(a,b){
 return Math.acos(clamp(a.x*b.x+a.y*b.y+a.z*b.z,-1,1));
}
function buildCellGraph(cells){
 const count=cells.length,spacing=Math.sqrt(4*Math.PI/count),binDeg=Math.max(.35,spacing*DEG*2.15);
 const nx=Math.max(1,Math.ceil(360/binDeg)),ny=Math.max(1,Math.ceil(180/binDeg));
 const bins=new Map(),binOf=new Int32Array(count*2);
 const key=(x,y)=>y*nx+x;
 for(const cell of cells){
  const bx=clamp(Math.floor((cell.lon+180)/360*nx),0,nx-1);
  const by=clamp(Math.floor((cell.lat+90)/180*ny),0,ny-1);
  binOf[cell.i*2]=bx;binOf[cell.i*2+1]=by;
  const k=key(bx,by);if(!bins.has(k))bins.set(k,[]);bins.get(k).push(cell.i);
 }
 const neighbors=new Array(count),distances=new Array(count),edgeLimit=spacing*2.05;
 for(const cell of cells){
  const bx=binOf[cell.i*2],by=binOf[cell.i*2+1],seen=new Set(),ids=[],dists=[];
  for(let dy=-1;dy<=1;dy++){
   const y=by+dy;if(y<0||y>=ny)continue;
   for(let dx=-1;dx<=1;dx++){
    const x=(bx+dx+nx)%nx;
    for(const candidate of bins.get(key(x,y))||[]){
     if(candidate===cell.i||seen.has(candidate))continue;
     const distance=angularDistance(cell,cells[candidate]);
     if(distance<=edgeLimit){seen.add(candidate);ids.push(candidate);dists.push(distance*EARTH_RADIUS_KM);}
    }
   }
  }
  neighbors[cell.i]=Int32Array.from(ids);distances[cell.i]=Float32Array.from(dists);
 }
 return{neighbors,distances,spacingRad:spacing,meanCellKm:spacing*EARTH_RADIUS_KM,bins,binOf,nx,ny,binDeg,cells};
}
function rotateByQuaternion(quaternion,vector,inverse=false){
 if(!quaternion||quaternion.length<4)return vector.slice();
 let [w,x,y,z]=quaternion;
 if(inverse){x=-x;y=-y;z=-z;}
 const [vx,vy,vz]=vector;
 const tx=2*(y*vz-z*vy),ty=2*(z*vx-x*vz),tz=2*(x*vy-y*vx);
 return[
  vx+w*tx+(y*tz-z*ty),
  vy+w*ty+(z*tx-x*tz),
  vz+w*tz+(x*ty-y*tx)
 ];
}
function plateRotationAt(frame,plateId){
 const plates=frame?.plateRotations;
 if(!Array.isArray(plates))return null;
 const direct=plates[plateId];
 if(direct&&Number(direct.id)===Number(plateId)&&direct.quat?.length>=4)return direct.quat;
 const found=plates.find(plate=>plate&&Number(plate.id)===Number(plateId));
 return found?.quat?.length>=4?found.quat:null;
}
function findNearestCell(vector,cells,graph,predicate=()=>true){
 const length=Math.hypot(vector[0],vector[1],vector[2])||1;
 const x=vector[0]/length,y=vector[1]/length,z=vector[2]/length;
 const lon=Math.atan2(y,x)*DEG,lat=Math.asin(clamp(z,-1,1))*DEG;
 const bx=clamp(Math.floor((lon+180)/360*graph.nx),0,graph.nx-1);
 const by=clamp(Math.floor((lat+90)/180*graph.ny),0,graph.ny-1);
 const cosLat=Math.max(.12,Math.cos(lat*RAD));
 const reachX=Math.min(graph.nx,Math.max(1,Math.ceil(graph.spacingRad*DEG*2.2/(360/graph.nx)/cosLat)+1));
 const reachY=Math.min(graph.ny,Math.max(1,Math.ceil(graph.spacingRad*DEG*2.2/(180/graph.ny))+1));
 const seen=new Set();let best=-1,bestDot=-Infinity;
 for(let dy=-reachY;dy<=reachY;dy++){
  const row=by+dy;if(row<0||row>=graph.ny)continue;
  for(let dx=-reachX;dx<=reachX;dx++){
   const column=(bx+dx+graph.nx)%graph.nx,key=row*graph.nx+column;
   if(seen.has(key))continue;seen.add(key);
   for(const id of graph.bins.get(key)||[]){
    if(!predicate(id))continue;
    const cell=cells[id],dot=cell.x*x+cell.y*y+cell.z*z;
    if(dot>bestDot){bestDot=dot;best=id;}
   }
  }
 }
 return best;
}
function transportOnMovingPlates(states,previousFrame,currentFrame,cells,graph){
 const previousOwner=previousFrame?.tectonicOwner,currentOwner=currentFrame?.tectonicOwner;
 const previousSurface=previousFrame?.surfaceType,currentSurface=currentFrame?.surfaceType;
 if(!previousOwner||!currentOwner||previousOwner.length<cells.length||currentOwner.length<cells.length||
    !Array.isArray(previousFrame.plateRotations)||!Array.isArray(currentFrame.plateRotations))return;
 for(const state of states){
  if(!state.active||state.pendingInitial)continue;
  const count=state.population.length;
  const nextPopulation=new Float32Array(count),incoming=new Float64Array(count);
  const traitSums=Object.fromEntries(TRAIT_KEYS.map(key=>[key,new Float64Array(count)]));
  const traitMoments=Object.fromEntries(TRAIT_KEYS.map(key=>[key,new Float64Array(count)]));
  for(let source=0;source<count;source++){
   const abundance=state.population[source];if(abundance<.0001)continue;
   let target=source;
   const wasLand=previousSurface?.[source]===1;
   const plateId=Number(previousOwner[source]);
   if(wasLand&&plateId>=0&&state.surfacePreference!=="ocean"){
    const oldQuat=plateRotationAt(previousFrame,plateId),newQuat=plateRotationAt(currentFrame,plateId);
    if(oldQuat&&newQuat){
     const local=rotateByQuaternion(oldQuat,[cells[source].x,cells[source].y,cells[source].z],true);
     const world=rotateByQuaternion(newQuat,local);
     const candidate=findNearestCell(world,cells,graph,id=>
      state.surfacePreference==="any"||currentSurface?.[id]===1
     );
     if(candidate>=0)target=candidate;
     else continue;
    }
   }
   nextPopulation[target]+=abundance;incoming[target]+=abundance;
   for(const key of TRAIT_KEYS){
    const mean=state.traits[key][source];
    traitSums[key][target]+=abundance*mean;
    traitMoments[key][target]+=abundance*(state.geneticVariance[key][source]+mean*mean);
   }
  }
  for(let target=0;target<count;target++){
   const abundance=nextPopulation[target];if(abundance<=0)continue;
   for(const key of TRAIT_KEYS){
    const mean=traitSums[key][target]/abundance;
    state.traits[key][target]=mean;
    state.geneticVariance[key][target]=clamp(
     traitMoments[key][target]/abundance-mean*mean,
     INITIAL_VARIANCE[key]*.03,INITIAL_VARIANCE[key]*16
    );
   }
  }
  state.population=nextPopulation;
 }
}
function prepareFrame(frame,count,surfacePreference){
 const temperature=frame?.temperatureDeciK,precipitation=frame?.precipitationMmYr,surface=frame?.surfaceType;
 if(!temperature||!precipitation||temperature.length<count||precipitation.length<count)
  throw new Error("A saved climate frame is incomplete (temperature or precipitation data is missing).");
 if(surfacePreference!=="any"&&(!surface||surface.length<count))
  throw new Error("Land/ocean evolution requires archived land/ocean classifications. Rebuild geological history to save them.");
 return{temperature,precipitation,surface};
}
function inferDiet(species){
 const value=String(species?.diet||"").toLowerCase();
 if(/carniv|predat|insectiv|pisciv|meat|flesh/.test(value))return"carnivore";
 if(/herbiv|plant.?eat|foliv|graze|browse/.test(value))return"herbivore";
 if(/omniv/.test(value))return"omnivore";
 if(/detrit|scaveng|decompos/.test(value))return"detritivore";
 if(/filter.?feed|plankton/.test(value))return"filter-feeder";
 return"generalist";
}
function seedTraits(species){
 const stored=species?.evolutionaryTraits||{},pref=species?.environmentalPreferences||{};
 const t=pref.temperatureC||{},r=pref.precipitationMmYr||{};
 const tmin=Number.isFinite(Number(t.min))&&t.min!==null?Number(t.min):null;
 const tmax=Number.isFinite(Number(t.max))&&t.max!==null?Number(t.max):null;
 const rmin=Number.isFinite(Number(r.min))&&r.min!==null?Number(r.min):null;
 const rmax=Number.isFinite(Number(r.max))&&r.max!==null?Number(r.max):null;
 const tempOpt=stored.temperatureOptimumC??(tmin!==null&&tmax!==null?(tmin+tmax)/2:tmin!==null?tmin+8:tmax!==null?tmax-8:15);
 const rainOpt=stored.precipitationOptimumMmYr??(rmin!==null&&rmax!==null?Math.sqrt(Math.max(1,rmin)*Math.max(1,rmax)):rmin!==null?rmin*2:rmax!==null?rmax/2:1000);
 const tempBreadth=stored.temperatureBreadthC??(tmin!==null&&tmax!==null?Math.max(2,(tmax-tmin)/2):12);
 const rainBreadth=stored.precipitationBreadthLog10??(rmin!==null&&rmax!==null?Math.max(.12,Math.log10(Math.max(1,rmax)/Math.max(1,rmin))/2):.55);
 const surface=String(pref.surface||"any");
 const bodyMass=Number(stored.bodyMassKg);
 const dispersal=Number(stored.dispersalKmPerMyr);
 const adaptation=Number(stored.adaptationRatePerMyr);
 const growth=Number(stored.growthRatePerMyr??species?.populations?.[0]?.ecology?.growthRatePerMyr);
 const resistance=Number(stored.predatorResistance);
 const foraging=Number(stored.foragingEfficiency);
 const hunting=Number(stored.huntingEfficiency);
 return{
  temperatureOptimumC:clamp(Number(tempOpt),-80,65),
  logPrecipitationOptimum:clamp(Math.log10(Math.max(1,Number(rainOpt))),0,4),
  temperatureBreadthC:clamp(Number(tempBreadth),1,35),
  logPrecipitationBreadth:clamp(Number(rainBreadth),.08,1.5),
  logBodyMassKg:clamp(Math.log10(Number.isFinite(bodyMass)&&bodyMass>0?bodyMass:10),-4,5),
  dispersalKmPerMyr:clamp(Number.isFinite(dispersal)&&dispersal>=0?dispersal:300,0,5000),
  growthRatePerMyr:clamp(Number.isFinite(growth)&&growth>0?growth:.35,.005,2),
  predatorResistance:clamp(Number.isFinite(resistance)?resistance:.25,0,1),
  foragingEfficiency:clamp(Number.isFinite(foraging)&&foraging>0?foraging:1,.3,2),
  huntingEfficiency:clamp(Number.isFinite(hunting)&&hunting>0?hunting:1,.3,2),
  adaptationRatePerMyr:clamp(Number.isFinite(adaptation)&&adaptation>0?adaptation:.035,.001,.5),
  surfacePreference:surface==="land"||surface==="ocean"?surface:"any",
  dietGuild:inferDiet(species)
 };
}
function makeTraitArrays(count,traits){
 const arrays={};
 for(const key of TRAIT_KEYS){arrays[key]=new Float32Array(count);arrays[key].fill(traits[key]);}
 return arrays;
}
const INITIAL_VARIANCE={
 temperatureOptimumC:.8,logPrecipitationOptimum:.012,temperatureBreadthC:.3,
 logPrecipitationBreadth:.008,logBodyMassKg:.025,dispersalKmPerMyr:25,
 growthRatePerMyr:.012,predatorResistance:.018,foragingEfficiency:.025,huntingEfficiency:.025
};
function makeVarianceArrays(count,stored={}){
 const arrays={};
 for(const key of TRAIT_KEYS){
  const fallback=INITIAL_VARIANCE[key]||.01;
  const value=Number(stored?.[key]);
  arrays[key]=new Float32Array(count);arrays[key].fill(Number.isFinite(value)?clamp(value,fallback*.03,fallback*16):fallback);
 }
 return arrays;
}
function traitAt(arrays,key,index){return arrays[key][index];}
function weightedTraits(arrays,population,indices){
 const sum=Object.fromEntries(TRAIT_KEYS.map(key=>[key,0]));
 let weight=0;
 for(const index of indices){
  const w=Math.max(0,population[index]);if(!w)continue;weight+=w;
  for(const key of TRAIT_KEYS)sum[key]+=arrays[key][index]*w;
 }
 if(!weight)return Object.fromEntries(TRAIT_KEYS.map(key=>[key,0]));
 for(const key of TRAIT_KEYS)sum[key]/=weight;
 return sum;
}
function countOccupied(population,threshold=.5){
 let count=0,total=0;
 for(const value of population){total+=value;if(value>=threshold)count++;}
 return{count,total};
}
function polygonFromCells(indices,cells){
 if(!indices.length)return[];
 let sx=0,sy=0;
 for(const id of indices){sx+=Math.cos(cells[id].lon*RAD);sy+=Math.sin(cells[id].lon*RAD);}
 const anchor=Math.atan2(sy,sx)*DEG;
 const points=indices.length>240?indices.filter((_,i)=>i%Math.ceil(indices.length/240)===0):indices;
 const sorted=points.map(id=>{
  const cell=cells[id];let lon=anchor+((cell.lon-anchor+540)%360)-180;
  return{lon,lat:cell.lat};
 }).sort((a,b)=>a.lon-b.lon||a.lat-b.lat);
 const cross=(o,a,b)=>(a.lon-o.lon)*(b.lat-o.lat)-(a.lat-o.lat)*(b.lon-o.lon);
 const lower=[],upper=[];
 for(const p of sorted){while(lower.length>=2&&cross(lower.at(-2),lower.at(-1),p)<=0)lower.pop();lower.push(p);}
 for(const p of sorted.slice().reverse()){while(upper.length>=2&&cross(upper.at(-2),upper.at(-1),p)<=0)upper.pop();upper.push(p);}
 return lower.slice(0,-1).concat(upper.slice(0,-1)).map(point=>({lon:((point.lon+180)%360+360)%360-180,lat:point.lat}));
}
function rangeAtAge(population,ageMyr,mode){
 const records=Array.isArray(population?.rangeHistory)?population.rangeHistory:[];
 if(!records.length)return Array.isArray(population?.range)?population.range:[];
 const ordered=records.slice().sort((a,b)=>Math.abs(Number(a.ageMyr)-ageMyr)-Math.abs(Number(b.ageMyr)-ageMyr));
 if(mode==="backward"){
  const exact=records.find(item=>Math.abs(Number(item.ageMyr)-ageMyr)<1e-4);
  return exact?.range||[];
 }
 const candidate=records.filter(item=>Number(item.ageMyr)>=ageMyr-1e-6).sort((a,b)=>Number(a.ageMyr)-Number(b.ageMyr))[0];
 return candidate?.range||ordered[0]?.range||[];
}
function preparePolygon(points){
 if(!Array.isArray(points)||points.length<3)return null;
 const result=[];let previous=Number(points[0]?.lon)||0;
 for(let i=0;i<points.length;i++){
  const point=points[i]||{};let lon=Number(point.lon),lat=Number(point.lat);
  if(!Number.isFinite(lon)||!Number.isFinite(lat))return null;
  if(i){while(lon-previous>180)lon-=360;while(lon-previous< -180)lon+=360;}
  result.push({lon,lat});previous=lon;
 }
 return result;
}
function pointInPolygon(cell,polygon){
 if(!polygon||polygon.length<3)return true;
 const reference=polygon[0].lon,x=reference+((cell.lon-reference+540)%360)-180;
 let inside=false;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[i],b=polygon[j];
  if((a.lat>cell.lat)!==(b.lat>cell.lat)&&x<(b.lon-a.lon)*(cell.lat-a.lat)/(b.lat-a.lat)+a.lon)inside=!inside;
 }
 return inside;
}
function frameSuitability(species,frame,cells){
 const preferences=species?.environmentalPreferences||{};
 const temperature=preferences.temperatureC||{},precipitation=preferences.precipitationMmYr||{};
 const surface=preferences.surface==="land"||preferences.surface==="ocean"?preferences.surface:"any";
 const env=prepareFrame(frame,cells.length,surface);
 const result=new Uint8Array(cells.length);
 for(const cell of cells){
  const temperatureC=env.temperature[cell.i]/10-273.15;
  const rain=Number(env.precipitation[cell.i]);
  const isLand=env.surface?Number(env.surface[cell.i])===1:true;
  if(surface==="land"&&!isLand)continue;
  if(surface==="ocean"&&isLand)continue;
  if(temperature.min!=null&&temperatureC<Number(temperature.min))continue;
  if(temperature.max!=null&&temperatureC>Number(temperature.max))continue;
  if(surface!=="ocean"&&precipitation.min!=null&&rain<Number(precipitation.min))continue;
  if(surface!=="ocean"&&precipitation.max!=null&&rain>Number(precipitation.max))continue;
  result[cell.i]=1;
 }
 return result;
}
function initialMask(species,cells,frame,age,mode){
 const populationRecords=(species.populations||[]).filter(Boolean),mask=new Uint8Array(cells.length);
 const suitable=frameSuitability(species,frame,cells);
 let hasRange=false;
 for(const population of populationRecords){
  const polygon=preparePolygon(rangeAtAge(population,age,mode));
  const records=population.rangeHistory||[];
  const hasRecord=mode==="backward"
   ?records.some(record=>Math.abs(Number(record.ageMyr)-age)<1e-4)
   :records.some(record=>Number(record.ageMyr)>=age-1e-6);
  if(polygon){
   hasRange=true;
   for(const cell of cells)if(suitable[cell.i]&&pointInPolygon(cell,polygon))mask[cell.i]=1;
  }else if(hasRecord||population.range?.length>=3)hasRange=true;
 }
 if(!hasRange)mask.set(suitable);
 return mask;
}
function makeLineage(species,cells,frame,age,mode,seededRandom){
 const traits=seedTraits(species),populations=(species.populations||[]).filter(Boolean);
 const defaults={initialSize:5000,carryingCapacity:100000,growthRatePerMyr:.35,declineRatePerMyr:.12};
 const totals={initialSize:0,carryingCapacity:0,growthWeighted:0,declineWeighted:0,weight:0};
 const state={
  id:stableId(),seedSpeciesId:species.id,name:species.localName||species.name||species.evolutionaryId||"Ancestral lineage",
  parentLineageId:null,parentSpeciesId:species.id,originAgeMyr:age,extinctionAgeMyr:null,
  species,dietGuild:traits.dietGuild,surfacePreference:traits.surfacePreference,
  ecology:{...defaults},population:new Float32Array(cells.length),
  traits:makeTraitArrays(cells.length,traits),geneticVariance:makeVarianceArrays(cells.length,species.evolutionaryTraitVariation),baseTraits:traits,
  isolation:new Map(),history:[],children:[],active:true,random:seededRandom,pendingInitial:false,
  adaptationRatePerMyr:traits.adaptationRatePerMyr
 };
 const fallbackMask=initialMask(species,cells,frame,age,mode);
 const fallbackCells=[];
 for(const cell of cells)if(fallbackMask[cell.i])fallbackCells.push(cell.i);
 const recordsFor=(population)=>{
  const records=population.rangeHistory||[];
  const explicit=mode==="backward"
   ?records.some(record=>Math.abs(Number(record.ageMyr)-age)<1e-4)
   :records.some(record=>Number(record.ageMyr)>=age-1e-6);
  const range=rangeAtAge(population,age,mode);
  const polygon=preparePolygon(range);
  return{explicit,polygon};
 };
 if(populations.length){
  for(const population of populations){
   const {explicit,polygon}=recordsFor(population);
   const indices=polygon?cells.filter(cell=>fallbackMask[cell.i]&&pointInPolygon(cell,polygon)).map(cell=>cell.i):explicit?[]:fallbackCells;
   if(!indices.length)continue;
   const ecology=population.ecology||{};
   const initial=Math.max(0,Number(ecology.initialSize)||defaults.initialSize);
   const capacity=Math.max(1,Number(ecology.carryingCapacity)||defaults.carryingCapacity);
   const growth=clamp(Number(ecology.growthRatePerMyr)||defaults.growthRatePerMyr,0,5);
   const decline=clamp(Number(ecology.declineRatePerMyr)||defaults.declineRatePerMyr,0,5);
   totals.initialSize+=initial;totals.carryingCapacity+=capacity;
   totals.growthWeighted+=growth*initial;totals.declineWeighted+=decline*initial;totals.weight+=initial;
   const perCell=initial/indices.length;
   for(const id of indices)state.population[id]+=perCell;
  }
 }else if(fallbackCells.length){
  totals.initialSize=defaults.initialSize;totals.carryingCapacity=defaults.carryingCapacity;
  totals.growthWeighted=defaults.growthRatePerMyr*defaults.initialSize;
  totals.declineWeighted=defaults.declineRatePerMyr*defaults.initialSize;
  totals.weight=defaults.initialSize;
  const perCell=defaults.initialSize/fallbackCells.length;
  for(const id of fallbackCells)state.population[id]=perCell;
 }
 if(totals.weight){
  state.ecology.initialSize=totals.initialSize;
  state.ecology.carryingCapacity=totals.carryingCapacity;
  state.ecology.growthRatePerMyr=totals.growthWeighted/totals.weight;
  state.ecology.declineRatePerMyr=totals.declineWeighted/totals.weight;
 }else state.pendingInitial=true;
 return state;
}
function getFitness(state,frame,cells,baseFitness){
 const env=prepareFrame(frame,cells.length,state.surfacePreference),fitness=baseFitness||new Float32Array(cells.length);
 const temperature=new Float32Array(cells.length),logRain=new Float32Array(cells.length),productivity=new Float32Array(cells.length);
 const isLandField=new Uint8Array(cells.length);
 const archivedProductivity=frame?.productivityFraction||null;
 for(let i=0;i<cells.length;i++){
  const t=env.temperature[i]/10-273.15,r=Math.max(0,Number(env.precipitation[i]));
  const logR=Math.log10(Math.max(1,r));
  temperature[i]=t;logRain[i]=logR;
  const isLand=env.surface?Number(env.surface[i])===1:true;
  isLandField[i]=isLand?1:0;
  if(state.surfacePreference==="land"&&!isLand){fitness[i]=0;continue;}
  if(state.surfacePreference==="ocean"&&isLand){fitness[i]=0;continue;}
  const tBreadth=Math.max(1,state.traits.temperatureBreadthC[i]);
  const rBreadth=Math.max(.08,state.traits.logPrecipitationBreadth[i]);
  const tz=(t-state.traits.temperatureOptimumC[i])/tBreadth;
  const rz=isLand?(logR-state.traits.logPrecipitationOptimum[i])/rBreadth:0;
  const tempFit=Math.exp(-.5*tz*tz),rainFit=isLand?Math.exp(-.5*rz*rz):1;
  const proxyResource=isLand
   ?clamp(.18+.82*Math.sqrt(r/(r+700))*Math.exp(-Math.max(0,Math.abs(t-19)-25)/34),.08,1)
   :.36+.28*clamp((t+2)/32,0,1);
  const archived=archivedProductivity&&Number(archivedProductivity[i]);
  const resource=Number.isFinite(archived)&&archived>=0?clamp(archived,0,1):proxyResource;
  const mass=state.traits.logBodyMassKg[i];
  const massLimit=Math.log10(Math.max(.1,resource*80));
  const massCost=Math.exp(-.018*Math.pow(Math.max(0,mass-massLimit),2));
  const breadthCost=1/(1+.012*tBreadth+(isLand?.1*rBreadth:0));
  const targetMass=clamp(Math.log10(Math.max(.05,resource*40))+.006*clamp(15-t,-30,30),-2,3);
  const massFit=Math.exp(-.5*Math.pow((mass-targetMass)/1.8,2));
  productivity[i]=resource;
  fitness[i]=clamp(tempFit*rainFit*massCost*breadthCost*massFit,0,1);
 }
 return{fitness,temperature,logRain,productivity,isLand:isLandField,environment:env};
}
function logistic(population,capacity,growth,interval){
 if(population<=0)return 0;
 if(capacity<=0||!Number.isFinite(capacity))return population;
 if(interval<=0||growth<=0)return Math.min(population,capacity);
 const decay=Math.exp(clamp(-growth*interval,-50,50));
 const denominator=1+(capacity/population-1)*decay;
 return clamp(capacity/Math.max(1e-12,denominator),0,1e18);
}
function meanForGroup(arrays,population,group){return weightedTraits(arrays,population,group);}
function traitDistance(a,b){
 const scales={temperatureOptimumC:8,logPrecipitationOptimum:.45,temperatureBreadthC:6,
  logPrecipitationBreadth:.3,logBodyMassKg:1,dispersalKmPerMyr:.7,growthRatePerMyr:.3,predatorResistance:.25,foragingEfficiency:.4,huntingEfficiency:.4};
 let sum=0,count=0;
 for(const key of TRAIT_KEYS){
  const scale=scales[key],av=key==="dispersalKmPerMyr"?Math.log1p(a[key]):a[key],bv=key==="dispersalKmPerMyr"?Math.log1p(b[key]):b[key];
  sum+=Math.pow((av-bv)/scale,2);count++;
 }
 return Math.sqrt(sum/count);
}
function connectedComponents(population,neighbors,minPopulation){
 const n=population.length,visited=new Uint8Array(n),groups=[],queue=new Int32Array(n);
 for(let i=0;i<n;i++){
  if(visited[i]||population[i]<minPopulation)continue;
  let head=0,tail=0;queue[tail++]=i;visited[i]=1;const group=[];
  while(head<tail){
   const id=queue[head++];group.push(id);
   for(const next of neighbors[id])if(!visited[next]&&population[next]>=minPopulation){
    visited[next]=1;queue[tail++]=next;
   }
  }
  groups.push(group);
 }
 return groups.sort((a,b)=>b.length-a.length);
}
function cloneComponent(parent,indices){
 const child=Object.assign({},parent,{
  id:stableId(),population:new Float32Array(parent.population.length),
  traits:Object.fromEntries(TRAIT_KEYS.map(key=>[key,new Float32Array(parent.population.length)])),
  geneticVariance:Object.fromEntries(TRAIT_KEYS.map(key=>[key,new Float32Array(parent.population.length)])),
  isolation:new Map(),history:[],children:[],active:true
 });
 const selected=new Uint8Array(parent.population.length);
 for(const id of indices){
  selected[id]=1;child.population[id]=parent.population[id];parent.population[id]=0;
  for(const key of TRAIT_KEYS){child.traits[key][id]=parent.traits[key][id];child.geneticVariance[key][id]=parent.geneticVariance[key][id];}
 }
 return child;
}
function seedTraitsFromArrays(state,indices){
 return weightedTraits(state.traits,state.population,indices);
}
function summarizeState(state,cells,age,fitness,graph){
 const indices=[],fitnessSum=0;let total=0,weightedFitness=0;
 for(let i=0;i<state.population.length;i++){
  const amount=state.population[i];if(amount<.5)continue;
  indices.push(i);total+=amount;
  weightedFitness+=amount*(fitness?.[i]??0);
 }
 const traitProfile=indices.length?weightedTraits(state.traits,state.population,indices):(state.baseTraits||state.history[state.history.length-1]?.traitProfile||{});
 if(indices.length)state.baseTraits=traitProfile;
 const components=indices.length?connectedComponents(state.population,graph.neighbors,.5):[];
 const rangeRegions=components.map(group=>{
  let regionalPopulation=0;for(const id of group)regionalPopulation+=state.population[id];
  return{occupiedCells:group.length,population:Math.round(regionalPopulation),range:polygonFromCells(group,cells)};
 }).filter(region=>region.range.length>=3);
 const traitVariation={};
 for(const key of TRAIT_KEYS){
  let variance=0;
  if(total>0)for(const id of indices){
   const difference=state.traits[key][id]-traitProfile[key];
   variance+=state.population[id]*(state.geneticVariance[key][id]+difference*difference);
  }
  traitVariation[key]=total>0?variance/total:(state.history[state.history.length-1]?.traitVariation?.[key]??INITIAL_VARIANCE[key]??.01);
 }
 return{
  ageMyr:age,population:Math.round(total),occupiedCells:indices.length,
  meanFitness:total?weightedFitness/total:0,traitProfile,traitVariation,rangeRegions,
  range:polygonFromCells(indices,cells)
 };
}
function buildGuildSnapshot(lineages){
 const guilds=new Map();
 for(const state of lineages){
  if(!state.active)continue;
  let guild=guilds.get(state.seedSpeciesId);
  if(!guild){
   const n=state.population.length;
   guild={abundance:new Float64Array(n),hunterMass:new Float64Array(n),huntingEfficiency:new Float32Array(n)};
   guilds.set(state.seedSpeciesId,guild);
  }
  for(let i=0;i<state.population.length;i++){
   const abundance=state.population[i];if(abundance<=0)continue;
   guild.abundance[i]+=abundance;
   guild.hunterMass[i]+=abundance*state.traits.huntingEfficiency[i];
  }
 }
 for(const guild of guilds.values())for(let i=0;i<guild.abundance.length;i++)
  guild.huntingEfficiency[i]=guild.abundance[i]>0?guild.hunterMass[i]/guild.abundance[i]:1;
 return guilds;
}
function relationshipEffects(state,guilds,relationships,cell,capacity){
 let food=1,predation=1,competition=1,mutualism=1,predatorPressure=0,preyAvailability=0,competitionPressure=0;
 for(const relation of relationships){
  const source=relation.sourceSpeciesId===state.seedSpeciesId;
  const target=relation.targetSpeciesId===state.seedSpeciesId;
  if(!source&&!target)continue;
  const partnerId=source?relation.targetSpeciesId:relation.sourceSpeciesId;
  const partner=guilds.get(partnerId),abundance=partner?.abundance[cell]||0;
  if(relation.type==="preys-on"&&source){
   const availability=abundance/(abundance+Math.max(1,capacity*.4));
   preyAvailability=1-(1-preyAvailability)*(1-availability);
   const hunt=clamp(state.traits.huntingEfficiency[cell],.3,2);
   food*=clamp((.08+.92*availability)*(.55+.55*hunt),.015,1.6);
  }else if(relation.type==="preys-on"&&target){
   const hunter=partner?.huntingEfficiency[cell]||1;
   const ownAbundance=guilds.get(state.seedSpeciesId)?.abundance[cell]||state.population[cell];
   const pressure=abundance/(abundance+Math.max(1,ownAbundance*1.5));
   predatorPressure=1-(1-predatorPressure)*(1-pressure);
   const defence=clamp(state.traits.predatorResistance[cell],0,1);
   predation*=clamp(1-.78*(1-defence)*pressure*clamp(.55+.55*hunter,.3,1.6),.08,1);
  }else if(relation.type==="parasitizes"&&source){
   const availability=abundance/(abundance+Math.max(1,capacity*.25));
   food*=.2+.8*availability;preyAvailability=Math.max(preyAvailability,availability*.7);
  }else if(relation.type==="parasitizes"&&target){
   const pressure=abundance/(abundance+Math.max(1,state.population[cell]));
   predatorPressure=1-(1-predatorPressure)*(1-pressure);
   predation*=clamp(1-.4*pressure,.25,1);
  }else if(relation.type==="competes-with"){
   const pressure=abundance/(abundance+Math.max(1,capacity));
   competitionPressure=1-(1-competitionPressure)*(1-pressure);
   competition*=1/(1+.55*pressure);
  }else if(["symbiotic-with","pollinates","hosts","depends-on"].includes(relation.type)){
   mutualism*=abundance>0?1.04:relation.type==="depends-on"?.25:1;
  }
 }
 return{food:clamp(food,.01,1.8),predation,competition,mutualism,
  predatorPressure,preyAvailability,competitionPressure};
}
function selectionAndMutation(state,environment,fitness,dt,parameters,rng,pressures){
 if(dt<=0)return;
 const sqrtDt=Math.sqrt(dt),mutation=parameters.mutationRate,strength=parameters.selectionStrength;
 const bounds={
  temperatureOptimumC:[-80,65],logPrecipitationOptimum:[0,4],temperatureBreadthC:[1,40],
  logPrecipitationBreadth:[.08,1.7],logBodyMassKg:[-4,5],dispersalKmPerMyr:[0,5000],
  growthRatePerMyr:[.005,2],predatorResistance:[0,1],foragingEfficiency:[.3,2],huntingEfficiency:[.3,2]
 };
 for(let i=0;i<state.population.length;i++){
  if(state.population[i]<.5||fitness.fitness[i]<.025)continue;
  const trait=state.traits,variance=state.geneticVariance;
  const tempBreadth=Math.max(1,trait.temperatureBreadthC[i]);
  const rainBreadth=Math.max(.08,trait.logPrecipitationBreadth[i]);
  const tempZ=(environment.temperature[i]-trait.temperatureOptimumC[i])/tempBreadth;
  const rainZ=(environment.logRain[i]-trait.logPrecipitationOptimum[i])/rainBreadth;
  const resource=environment.productivity[i];
  const targetMass=clamp(Math.log10(Math.max(.05,resource*40))+.006*clamp(15-environment.temperature[i],-30,30),-2,3);
  const predatorPressure=pressures.predatorPressure[i],preyAvailability=pressures.preyAvailability[i];
  const competitionPressure=pressures.competitionPressure[i];
  const gradients={
   temperatureOptimumC:(environment.temperature[i]-trait.temperatureOptimumC[i])/(tempBreadth*tempBreadth),
   logPrecipitationOptimum:environment.isLand[i]?(environment.logRain[i]-trait.logPrecipitationOptimum[i])/(rainBreadth*rainBreadth):0,
   temperatureBreadthC:(tempZ*tempZ-.65)/tempBreadth,
   logPrecipitationBreadth:environment.isLand[i]?(rainZ*rainZ-.4)/rainBreadth:0,
   logBodyMassKg:-(trait.logBodyMassKg[i]-targetMass)/3.24,
   growthRatePerMyr:.65*Math.max(0,1-state.population[i]/Math.max(1,pressures.capacity[i]))-.24*(trait.growthRatePerMyr[i]-.25),
   predatorResistance:predatorPressure*.95-.12*trait.predatorResistance[i],
   huntingEfficiency:preyAvailability*.9-.16*(trait.huntingEfficiency[i]-1),
   foragingEfficiency:clamp(1-resource,-.5,1)*.28-.12*(trait.foragingEfficiency[i]-1)-competitionPressure*.12,
   dispersalKmPerMyr:pressures.frontier[i]*.45-.06*Math.log1p(trait.dispersalKmPerMyr[i])
  };
  for(const key of TRAIT_KEYS){
   const [min,max]=bounds[key],g=clamp(gradients[key]||0,-3,3);
   const response=variance[key][i]*g*strength*state.adaptationRatePerMyr*dt;
   const sigma=mutation[key]||.01;
   const drift=rng.normal()*sigma*sqrtDt*.06;
   trait[key][i]=clamp(trait[key][i]+response+drift,min,max);
   const mutationInput=sigma*sigma*dt*.012;
   const selected=variance[key][i]*Math.min(.22,Math.abs(g)*strength*state.adaptationRatePerMyr*dt*.015);
   variance[key][i]=clamp(variance[key][i]+mutationInput-selected,INITIAL_VARIANCE[key]*.03,INITIAL_VARIANCE[key]*16);
  }
 }
}
function sampleLongRangeDestination(sourceIndex,maxDistance,fitness,cells,graph,rng){
 if(maxDistance<graph.meanCellKm*2)return null;
 const origin=cells[sourceIndex],lon=origin.lon*RAD,lat=origin.lat*RAD;
 const east=[-Math.sin(lon),Math.cos(lon),0];
 const north=[-Math.sin(lat)*Math.cos(lon),-Math.sin(lat)*Math.sin(lon),Math.cos(lat)];
 const maxAngle=Math.min(Math.PI,maxDistance/EARTH_RADIUS_KM);
 for(let attempt=0;attempt<4;attempt++){
  const angle=Math.acos(clamp(1-rng.uniform()*(1-Math.cos(maxAngle)),-1,1)),bearing=rng.uniform()*Math.PI*2;
  const tx=east[0]*Math.cos(bearing)+north[0]*Math.sin(bearing);
  const ty=east[1]*Math.cos(bearing)+north[1]*Math.sin(bearing);
  const tz=east[2]*Math.cos(bearing)+north[2]*Math.sin(bearing);
  const target=[origin.x*Math.cos(angle)+tx*Math.sin(angle),origin.y*Math.cos(angle)+ty*Math.sin(angle),origin.z*Math.cos(angle)+tz*Math.sin(angle)];
  const id=findNearestCell(target,cells,graph,candidate=>candidate!==sourceIndex&&fitness[candidate]>=.025);
  if(id<0)continue;
  const distance=angularDistance(origin,cells[id])*EARTH_RADIUS_KM;
  if(distance<graph.meanCellKm*1.4||distance>maxDistance+graph.meanCellKm*.8)continue;
  return{id,weight:fitness[id]*(.4+.6*distance/Math.max(1,maxDistance))};
 }
 return null;
}
function disperse(state,fitness,graph,dt,migrationRate,dispersalScale,rng,cells){
 if(dt<=0||migrationRate<=0)return;
 const changes=new Float64Array(state.population.length),incoming=new Float64Array(state.population.length);
 const incomingTraits=Object.fromEntries(TRAIT_KEYS.map(key=>[key,new Float64Array(state.population.length)]));
 const incomingMoments=Object.fromEntries(TRAIT_KEYS.map(key=>[key,new Float64Array(state.population.length)]));
 for(let i=0;i<state.population.length;i++){
  const amount=state.population[i];if(amount<1)continue;
  const neighbours=graph.neighbors[i],distances=graph.distances[i];
  const dispersal=state.traits.dispersalKmPerMyr[i]*dispersalScale*dt;
  let weight=0;const targets=[];
  for(let j=0;j<neighbours.length;j++){
   const distance=distances[j],id=neighbours[j];
   if(distance>dispersal+graph.meanCellKm*.15||fitness[id]<.025)continue;
   const w=fitness[id]*Math.max(.05,1-distance/Math.max(1,dispersal+graph.meanCellKm*.15));
   if(w>0){targets.push([id,w]);weight+=w;}
  }
  const jump=dispersal>graph.meanCellKm*2?sampleLongRangeDestination(i,dispersal,fitness,cells,graph,rng):null;
  if(!weight&&!jump)continue;
  const migration=clamp(1-Math.exp(-migrationRate*dt),0,.65)*
   clamp(dispersal/Math.max(1,graph.meanCellKm),0,1);
  const moved=amount*migration;if(moved<=0)continue;
  const jumpAmount=jump?moved*.02:0,localAmount=moved-jumpAmount;
  if(weight){
   changes[i]-=localAmount;
   for(const [id,w] of targets){
    const immigrants=localAmount*w/weight;changes[id]+=immigrants;incoming[id]+=immigrants;
    for(const key of TRAIT_KEYS){
     const mean=state.traits[key][i];
     incomingTraits[key][id]+=immigrants*mean;
     incomingMoments[key][id]+=immigrants*(state.geneticVariance[key][i]+mean*mean);
    }
   }
  }
  if(jump){
   changes[i]-=jumpAmount;changes[jump.id]+=jumpAmount;incoming[jump.id]+=jumpAmount;
   for(const key of TRAIT_KEYS){
    const mean=state.traits[key][i];
    incomingTraits[key][jump.id]+=jumpAmount*mean;
    incomingMoments[key][jump.id]+=jumpAmount*(state.geneticVariance[key][i]+mean*mean);
   }
  }
 }
 for(let i=0;i<state.population.length;i++){
  const old=state.population[i],next=Math.max(0,old+changes[i]);
  if(incoming[i]>0&&next>0){
   const resident=Math.max(0,old+changes[i]-incoming[i]);
   for(const key of TRAIT_KEYS){
    const mean=(state.traits[key][i]*resident+incomingTraits[key][i])/Math.max(1e-12,next);
    const second=(state.geneticVariance[key][i]+state.traits[key][i]*state.traits[key][i])*resident+incomingMoments[key][i];
    state.traits[key][i]=mean;
    state.geneticVariance[key][i]=clamp(second/Math.max(1e-12,next)-mean*mean,INITIAL_VARIANCE[key]*.03,INITIAL_VARIANCE[key]*16);
   }
  }
  state.population[i]=next;
 }
}
function applySelection(state,frameFitness,dt,parameters,guilds,relationships,rng,graph,cells){
 const n=state.population.length,pop=state.population,fitness=frameFitness.fitness,cap=state.ecology.carryingCapacity;
 const pressures={
  predatorPressure:new Float32Array(n),preyAvailability:new Float32Array(n),
  competitionPressure:new Float32Array(n),capacity:new Float32Array(n),frontier:new Float32Array(n)
 };
 for(let i=0;i<n;i++){
  const old=pop[i];
  const effects=relationshipEffects(state,guilds,relationships,i,cap/n);
  pressures.predatorPressure[i]=effects.predatorPressure;
  pressures.preyAvailability[i]=effects.preyAvailability;
  pressures.competitionPressure[i]=effects.competitionPressure;
  if(old<=0)continue;
  const fit=clamp(fitness[i]*effects.food*effects.predation*effects.competition*effects.mutualism,0,1);
  const reproductiveRate=state.traits.growthRatePerMyr[i];
  const lifeHistoryCost=1/(1+.12*Math.max(0,reproductiveRate-.5));
  const localCapacity=cap/n*frameFitness.productivity[i]*fit*lifeHistoryCost*clamp(state.traits.foragingEfficiency[i],.3,1.6);
  pressures.capacity[i]=localCapacity;
  let next=logistic(old,localCapacity,reproductiveRate*Math.max(.02,fit)*effects.food,dt);
  if(fit<.08)next=old*Math.exp(-state.ecology.declineRatePerMyr*dt*(.5+1-fit));
  else next*=Math.exp(-state.ecology.declineRatePerMyr*dt*Math.pow(1-fit,2)*.12);
  pop[i]=clamp(next,0,1e18);
  frameFitness.fitness[i]=fit;
 }
 for(let i=0;i<n;i++){
  if(pop[i]<.5)continue;
  const neighbors=graph.neighbors[i];let opportunity=0,total=0;
  for(const id of neighbors){
   if(pop[id]>=.5)continue;
   total++;
   if(fitness[id]>.12)opportunity+=fitness[id];
  }
  pressures.frontier[i]=total?clamp(opportunity/total,0,1):0;
 }
 selectionAndMutation(state,frameFitness,frameFitness,dt,parameters,rng,pressures);
 disperse(state,frameFitness.fitness,graph,dt,parameters.migrationRate,parameters.dispersalScale,rng,cells);
}
function splitDivergentPopulations(state,age,dt,graph,cells,parameters,lineageCount){
 const active=state.population.reduce((sum,value)=>sum+(value>=.5?1:0),0);
 if(active<8||dt<=0||lineageCount>=parameters.maxLineages)return[];
 const groups=connectedComponents(state.population,graph.neighbors,.5);
 if(groups.length<2){state.isolation.clear();return[];}
 const dominant=groups[0],dominantTraits=seedTraitsFromArrays(state,dominant);
 const children=[];
 for(const group of groups.slice(1)){
  if(lineageCount+children.length>=parameters.maxLineages)break;
  if(group.length<Math.max(4,Math.ceil(active*.025)))continue;
  const traits=seedTraitsFromArrays(state,group),distance=traitDistance(dominantTraits,traits),key=String(group[0]);
  const prior=state.isolation.get(key)||{duration:0,distance:0};
  prior.duration+=dt;prior.distance=distance;state.isolation.set(key,prior);
  if(distance<parameters.divergenceThreshold||prior.duration<parameters.speciationIsolationMyr)continue;
  const child=cloneComponent(state,group);
  child.name=state.name+" · divergent lineage";
  child.parentLineageId=state.id;child.parentSpeciesId=state.seedSpeciesId;
  child.originAgeMyr=age;child.isolation=new Map();child.children=[];
  child.history.push(summarizeState(child,cells,age,null,graph));
  children.push({state:child,event:{type:"speciation",ageMyr:age,parentLineageId:state.id,
   childLineageId:child.id,isolatedMyr:prior.duration,traitDistance:distance,traits}});
  state.isolation.delete(key);
 }
 const remaining=new Set(groups.slice(1).filter(group=>group.some(id=>state.population[id]>=.5)).map(group=>String(group[0])));
 for(const key of state.isolation.keys())if(!remaining.has(key))state.isolation.delete(key);
 return children;
}
function overlapEvidence(states){
 if(states.length<2)return null;
 const count=states[0].population.length,shared=[],participants=new Set();
 const roots=states.filter(state=>state.active);
 for(let i=0;i<count;i++){
  const hits=[];
  for(let rootIndex=0;rootIndex<roots.length;rootIndex++)if(roots[rootIndex].population[i]>=.5)hits.push(rootIndex);
  if(hits.length>=2){shared.push(i);for(const rootIndex of hits)participants.add(rootIndex);}
 }
 const contributing=[...participants].map(index=>roots[index]);
 if(shared.length<4||contributing.length<2)return null;
 return{cellIds:shared,states:contributing};
}
function inferCommonAncestor(states,cells,age){
 const overlap=overlapEvidence(states);if(!overlap)return null;
 const totalTrait=Object.fromEntries(TRAIT_KEYS.map(key=>[key,0]));
 const secondMoment=Object.fromEntries(TRAIT_KEYS.map(key=>[key,0]));
 let weight=0,population=0;
 for(const id of overlap.cellIds){
  let cellWeight=0;
  for(const root of overlap.states){
   const amount=root.population[id];if(amount<.5)continue;
   cellWeight+=amount;
   for(const key of TRAIT_KEYS){
    const mean=root.traits[key][id];
    totalTrait[key]+=mean*amount;
    secondMoment[key]+=(root.geneticVariance[key][id]+mean*mean)*amount;
   }
  }
  weight+=cellWeight;population+=cellWeight;
 }
 if(!weight)return null;
 const traitVariation={};
 for(const key of TRAIT_KEYS){
  totalTrait[key]/=weight;
  traitVariation[key]=Math.max(0,secondMoment[key]/weight-totalTrait[key]*totalTrait[key]);
 }
 const lineage={id:stableId(),seedSpeciesId:null,name:"Inferred common ancestor",parentLineageId:null,
  originAgeMyr:age,extinctionAgeMyr:null,traitProfile:totalTrait,traitVariation,
  children:overlap.states.map(state=>state.id),
  history:[{ageMyr:age,population:Math.round(population),occupiedCells:overlap.cellIds.length,meanFitness:null,
   traitProfile:totalTrait,traitVariation,rangeRegions:[{occupiedCells:overlap.cellIds.length,population:Math.round(population),range:polygonFromCells(overlap.cellIds,cells)}],range:polygonFromCells(overlap.cellIds,cells)}]};
 return{lineage,children:overlap.states.map(state=>state.id),sharedCells:overlap.cellIds.length};
}
function inferSingleAncestor(state){
 const viable=state.history.filter(frame=>frame.occupiedCells>=4&&frame.range?.length>=3);
 if(!viable.length)return null;
 const oldest=viable[viable.length-1];
 const traitProfile=oldest.traitProfile||state.baseTraits;
 const lineage={id:stableId(),seedSpeciesId:null,name:"Reconstructed ancestor",parentLineageId:null,
  originAgeMyr:oldest.ageMyr,extinctionAgeMyr:null,traitProfile,children:[state.id],
  history:[{...oldest,traitProfile,range:oldest.range}]};
 return{lineage,children:[state.id],sharedCells:oldest.occupiedCells};
}
function normalizedParameters(options){
 const source=options.parameters||{};
 const number=(value,fallback,min,max)=>{const n=Number(value);return Number.isFinite(n)?clamp(n,min,max):fallback;};
 const mutationMultiplier=number(source.mutationRate??1,1,.1,5);
 return{
  mutationRate:{
   temp:number(source.mutationTemp,.12,.001,4)*mutationMultiplier,
   rain:number(source.mutationRain,.012,.0001,.3)*mutationMultiplier,
   breadth:number(source.mutationBreadth,.025,.0001,.5)*mutationMultiplier,
   rainBreadth:number(source.mutationRainBreadth,.006,.0001,.2)*mutationMultiplier,
   mass:number(source.mutationMass,.012,.0001,.3)*mutationMultiplier,
   dispersal:number(source.mutationDispersal,.025,.0001,.5)*mutationMultiplier,
   growth:number(source.mutationGrowth,.012,.0001,.3)*mutationMultiplier,
   resistance:number(source.mutationResistance,.018,.0001,.3)*mutationMultiplier,
   foraging:number(source.mutationForaging,.018,.0001,.3)*mutationMultiplier,
   hunting:number(source.mutationHunting,.018,.0001,.3)*mutationMultiplier
  },
  migrationRate:clamp(Number(source.migrationRate??.025),0,1),
  dispersalScale:clamp(Number(source.dispersalScale??1),0,20),
  speciationIsolationMyr:number(source.speciationIsolationMyr,12,1,10000),
  divergenceThreshold:number(source.divergenceThreshold,.72,.1,3),
  selectionStrength:clamp(Number(source.selectionStrength??1),.05,5),
  maxLineages:number(source.maxLineages,32,1,128),
  randomSeed:String(source.randomSeed??"world-evolution"),
  mutationRateValue:mutationMultiplier
 };
}
export function runEvolutionSimulation(options={}){
 const mode=options.mode==="backward"?"backward":"forward";
 const seeds=Array.isArray(options.seeds)?options.seeds.filter(Boolean):[];
 if(!seeds.length)throw new Error("Select at least one starting species.");
 const climate=options.climate,frames=(climate?.frames||[]).slice().sort((a,b)=>Number(a.time)-Number(b.time));
 if(frames.length<2)throw new Error("At least two saved geological climate frames are required for evolution.");
 const cells=makeCells(options.mesh),maxTime=Math.max(0,Number(options.maxTimeMyr)||0);
 const graph=buildCellGraph(cells);
 const ordered=mode==="backward"?frames.slice().reverse():frames;
 const parameters=normalizedParameters(options),rng=makeRandom(parameters.randomSeed);
 const events=[],snapshots=[],states=[],allStates=[];
 const firstAge=frameAge(ordered[0],maxTime),lastAge=frameAge(ordered[ordered.length-1],maxTime);
 const firstFrame=ordered[0];
 for(const seed of seeds){
  const state=makeLineage(seed,cells,firstFrame,firstAge,mode,rng);
  if(mode==="forward"&&seed.originAgeMyr!=null&&Number(seed.originAgeMyr)<firstAge-1e-4){
   state.population.fill(0);state.pendingInitial=true;
  }
  states.push(state);allStates.push(state);
 }
 let inferredAncestor=null;
 let previousAge=firstAge;
 for(let step=0;step<ordered.length;step++){
  const frame=ordered[step],age=frameAge(frame,maxTime),dt=step?Math.abs(previousAge-age):0;
  previousAge=age;
  if(step>0)transportOnMovingPlates(states,ordered[step-1],frame,cells,graph);
  for(const state of states){
   if(!state.active)continue;
   if(mode==="forward"&&state.species.extinctionAgeMyr!=null&&age<Number(state.species.extinctionAgeMyr)-1e-6){
    state.active=false;state.extinctionAgeMyr=Number(state.species.extinctionAgeMyr);
    events.push({type:"extinction",ageMyr:state.extinctionAgeMyr,lineageId:state.id,population:0,recordedFromSpecies:true});
    continue;
   }
   if(state.pendingInitial&&(mode==="backward"||state.species.originAgeMyr==null||age<=Number(state.species.originAgeMyr)+1e-6)){
    const initial=makeLineage(state.species,cells,frame,age,mode,rng);
    state.population=initial.population;state.traits=initial.traits;
    state.geneticVariance=initial.geneticVariance;state.baseTraits=initial.baseTraits;state.pendingInitial=false;
   }
  }
  const guilds=buildGuildSnapshot(states);
  const preparedStates=new Map();
  for(const state of states)if(state.active&&!state.pendingInitial)
   preparedStates.set(state.id,getFitness(state,frame,cells));
  if(dt>0){
   for(const state of states){
    const prepared=preparedStates.get(state.id);
    if(state.active&&prepared)applySelection(state,prepared,dt,parameters,guilds,options.relationships||[],rng,graph,cells);
   }
  }
  for(const state of states){
   const prepared=preparedStates.get(state.id);
   if(!state.active||state.pendingInitial||!prepared)continue;
   const totals=countOccupied(state.population);
   if(mode==="forward"&&totals.total<.5){
    state.active=false;state.extinctionAgeMyr=age;
    events.push({type:"extinction",ageMyr:age,lineageId:state.id,population:0});
   }
   const summary=summarizeState(state,cells,age,prepared.fitness,graph);
   state.history.push(summary);
  }
  const newStates=[];
  for(const state of states){
   if(!state.active||state.pendingInitial)continue;
   const children=mode==="forward"?splitDivergentPopulations(state,age,dt,graph,cells,parameters,allStates.length+newStates.length):[];
   for(const child of children){
    state.children.push(child.state.id);newStates.push(child.state);allStates.push(child.state);
    events.push(child.event);
   }
  }
  if(newStates.length)states.push(...newStates);
  if(mode==="backward"){
   const roots=states.filter(state=>!state.parentLineageId&&state.seedSpeciesId&&state.active&&!state.pendingInitial);
   const evidence=roots.length>=2?inferCommonAncestor(roots,cells,age):roots.length===1?inferSingleAncestor(roots[0]):null;
   if(evidence){
    inferredAncestor={...evidence,ageMyr:age};
   }
  }
  snapshots.push({ageMyr:age,lineages:states.map(state=>{
   const totals=countOccupied(state.population);
   return{id:state.id,seedSpeciesId:state.seedSpeciesId,parentLineageId:state.parentLineageId,
    population:Math.round(totals.total),occupiedCells:totals.count,active:state.active};
  })});
 }
 let inferredLineage=null;
 if(mode==="backward"&&inferredAncestor){
  const lineage=inferredAncestor.lineage;
  const childStates=states.filter(state=>inferredAncestor.children.includes(state.id));
  lineage.children=childStates.map(state=>state.id);
  for(const child of childStates)child.parentLineageId=lineage.id;
  inferredLineage=lineage;
  events.push({type:lineage.name==="Inferred common ancestor"?"inferred-common-ancestor":"reconstructed-ancestor",ageMyr:inferredAncestor.ageMyr,lineageId:lineage.id,
   descendantLineageIds:lineage.children,sharedCells:inferredAncestor.sharedCells});
 }
 const lineages=allStates.map(state=>{
  const latest=state.history[state.history.length-1];
  return{
   id:state.id,seedSpeciesId:state.seedSpeciesId,name:state.name,parentLineageId:state.parentLineageId,
   parentSpeciesId:state.parentSpeciesId,originAgeMyr:state.originAgeMyr,extinctionAgeMyr:state.extinctionAgeMyr,
   dietGuild:state.dietGuild,surfacePreference:state.surfacePreference,traitProfile:latest?.traitProfile||seedTraits(state.species),
   history:state.history,children:state.children
  };
 });
 if(inferredLineage)lineages.push(inferredLineage);
 return{
  id:stableId(),mode,modelVersion:2,createdAt:new Date().toISOString(),
  startAgeMyr:firstAge,endAgeMyr:lastAge,seedSpeciesIds:seeds.map(item=>item.id),
  parameters:{...parameters,mutationRate:parameters.mutationRateValue,mutationComponents:parameters.mutationRate},
  cellCount:cells.length,frameCount:ordered.length,events,snapshots,lineages,
  notes:[
   "Forward runs model local populations, environment-dependent survival and reproduction, inherited trait variation, mutation, dispersal, competition, predation, adaptation, and isolation-driven speciation on the archived surface mesh.",
   "Cell occupancy is resolved on the geological mesh. Species range polygons are simplified display envelopes derived from occupied cells.",
   "Backward runs are retrodictive reconstructions. They use present distributions to search older habitats and trait space; they are not a time-reversed proof of a unique ancestor.",
   "Mutation and selection rates are explicit worldbuilding parameters. The paleoclimate archive is a simplified climate proxy, not a general-circulation model.",
   "Food-web effects are active only for relationships explicitly recorded between the starting species. Unlinked species are not assumed to be predator or prey."
  ]
 };
}
