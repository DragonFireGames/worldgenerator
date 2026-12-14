const BIOSPHERE_SCHEMA_VERSION=8;

function makeId(){
 return crypto.randomUUID();
}
function codeToken(id,index){
 return String(id||makeId()).replace(/[^a-f0-9]/gi,"").toUpperCase().padEnd(12,"0").slice(index*4,index*4+4);
}
function makeEvolutionaryIdentifier(id,parent=null){
 const family=parent?.evolutionaryId?.split("-")?.[1]||codeToken(id,0);
 const lineage=parent?codeToken(parent.id,2):codeToken(id,1);
 return "Species-"+family+"-"+lineage+"-"+codeToken(id,2);
}
function normalizeRange(range){
 if(!Array.isArray(range))return [];
 return range.map(point=>({
  lon:Number(point?.lon),
  lat:Number(point?.lat)
 })).filter(point=>Number.isFinite(point.lon)&&Number.isFinite(point.lat)&&Math.abs(point.lat)<=90);
}
function normalizeRangeHistory(history,legacyRange){
 const records=Array.isArray(history)?history.filter(Boolean).map(record=>({
  id:String(record.id||makeId()),
  ageMyr:Math.max(0,Number(record.ageMyr)||0),
  range:normalizeRange(record.range),
  createdAt:String(record.createdAt||new Date().toISOString())
 })):[];
 if(!records.length&&legacyRange.length){
  records.push({id:makeId(),ageMyr:0,range:legacyRange,createdAt:new Date().toISOString(),migrated:true});
 }
 const byAge=new Map();
 for(const record of records)byAge.set(record.ageMyr,record);
 return Array.from(byAge.values()).sort((a,b)=>b.ageMyr-a.ageMyr);
}
function normalizePopulationEcology(value){
 const item=value&&typeof value==="object"?value:{};
 const number=(candidate,fallback,min,max)=>{
  const parsed=Number(candidate);
  return Number.isFinite(parsed)?Math.max(min,Math.min(max,parsed)):fallback;
 };
 return{
  initialSize:number(item.initialSize,5000,0,1e15),
  carryingCapacity:number(item.carryingCapacity,100000,1,1e15),
  growthRatePerMyr:number(item.growthRatePerMyr,0.35,0,10),
  declineRatePerMyr:number(item.declineRatePerMyr,0.12,0,10)
 };
}
function normalizePopulation(population,index){
 const item=population&&typeof population==="object"?population:{};
 const legacyRange=normalizeRange(item.range);
 return Object.assign({},item,{
  id:String(item.id||makeId()),
  name:String(item.name||"Population "+(index+1)),
  description:String(item.description||""),
  range:legacyRange,
  rangeHistory:normalizeRangeHistory(item.rangeHistory,legacyRange),
  ecology:normalizePopulationEcology(item.ecology),
  phenotypes:(Array.isArray(item.phenotypes)?item.phenotypes:[]).filter(Boolean).map(phenotype=>({
   id:String(phenotype.id||makeId()),
   name:String(phenotype.name||"Local phenotype"),
   description:String(phenotype.description||""),
   traits:Array.isArray(phenotype.traits)?phenotype.traits.map(String):[]
  }))
 });
}
function normalizeEnvironmentalPreferences(value){
 const item=value&&typeof value==="object"?value:{};
 const temperature=item.temperatureC&&typeof item.temperatureC==="object"?item.temperatureC:{};
 const precipitation=item.precipitationMmYr&&typeof item.precipitationMmYr==="object"?item.precipitationMmYr:{};
 const optionalNumber=value=>{
  if(value===null||value===undefined||String(value).trim()==="")return null;
  const number=Number(value);return Number.isFinite(number)?number:null;
 };
 return{
  temperatureC:{min:optionalNumber(temperature.min),max:optionalNumber(temperature.max)},
  precipitationMmYr:{min:optionalNumber(precipitation.min),max:optionalNumber(precipitation.max)},
  surface:["land","ocean"].includes(item.surface)?item.surface:"any"
 };
}
function normalizeEvolutionaryTraits(value,preferences={}){
 const item=value&&typeof value==="object"?value:{};
 const temperature=preferences.temperatureC||{},precipitation=preferences.precipitationMmYr||{};
 const tmin=temperature.min==null?null:Number(temperature.min),tmax=temperature.max==null?null:Number(temperature.max);
 const rmin=precipitation.min==null?null:Number(precipitation.min),rmax=precipitation.max==null?null:Number(precipitation.max);
 const finite=(candidate,fallback,min,max)=>{
  const number=Number(candidate);
  return Number.isFinite(number)?Math.max(min,Math.min(max,number)):fallback;
 };
 const temperatureOptimum=tmin!==null&&tmax!==null?(tmin+tmax)/2:tmin!==null?tmin+8:tmax!==null?tmax-8:15;
 const precipitationOptimum=rmin!==null&&rmax!==null?Math.sqrt(Math.max(1,rmin)*Math.max(1,rmax)):rmin!==null?rmin*2:rmax!==null?rmax/2:1000;
 return{
  temperatureOptimumC:finite(item.temperatureOptimumC,temperatureOptimum,-80,65),
  temperatureBreadthC:finite(item.temperatureBreadthC,tmin!==null&&tmax!==null?Math.max(2,(tmax-tmin)/2):12,1,40),
  precipitationOptimumMmYr:finite(item.precipitationOptimumMmYr,precipitationOptimum,1,10000),
  precipitationBreadthLog10:finite(item.precipitationBreadthLog10,rmin!==null&&rmax!==null?Math.max(.12,Math.log10(Math.max(1,rmax)/Math.max(1,rmin))/2):.55,.08,1.7),
  bodyMassKg:finite(item.bodyMassKg,10,.0001,1e6),
  dispersalKmPerMyr:finite(item.dispersalKmPerMyr,300,0,5000),
  growthRatePerMyr:finite(item.growthRatePerMyr,.35,.005,2),
  predatorResistance:finite(item.predatorResistance,.25,0,1),
  foragingEfficiency:finite(item.foragingEfficiency,1,.3,2),
  huntingEfficiency:finite(item.huntingEfficiency,1,.3,2),
  adaptationRatePerMyr:finite(item.adaptationRatePerMyr,.035,.001,.5)
 };
}
function normalizeEvolutionaryTraitVariation(value){
 const item=value&&typeof value==="object"?value:{};
 const defaults={
  temperatureOptimumC:.8,logPrecipitationOptimum:.012,temperatureBreadthC:.3,
  logPrecipitationBreadth:.008,logBodyMassKg:.025,dispersalKmPerMyr:25,
  growthRatePerMyr:.012,predatorResistance:.018,foragingEfficiency:.025,huntingEfficiency:.025
 };
 const output={};
 for(const [key,fallback] of Object.entries(defaults)){
  const number=Number(item[key]);
  output[key]=Number.isFinite(number)?Math.max(fallback*.03,Math.min(fallback*16,number)):fallback;
 }
 return output;
}
const DOMESTICATION_USES=new Set([
 "food","milk","eggs","wool-fiber","hide-leather","draft-labor","transport-pack",
 "riding","guarding","hunting","companionship","pest-control","manure","ritual-cultural"
]);
function normalizeDomestication(value){
 const item=value&&typeof value==="object"?value:{};
 const status=["domesticated","feral"].includes(item.status)?item.status:"wild";
 return{
  status,
  wildAncestorSpeciesId:item.wildAncestorSpeciesId?String(item.wildAncestorSpeciesId):null,
  domesticatedBySpeciesId:item.domesticatedBySpeciesId?String(item.domesticatedBySpeciesId):null,
  domesticationAgeMyr:item.domesticationAgeMyr==null?null:Math.max(0,Number(item.domesticationAgeMyr)||0),
  uses:Array.isArray(item.uses)?[...new Set(item.uses.map(String).filter(use=>DOMESTICATION_USES.has(use)))]:[],
  useDescription:String(item.useDescription||""),
  selectionGoals:Array.isArray(item.selectionGoals)?[...new Set(item.selectionGoals.map(String).filter(use=>DOMESTICATION_USES.has(use)))]:
   (Array.isArray(item.uses)?[...new Set(item.uses.map(String).filter(use=>DOMESTICATION_USES.has(use)))]:[]),
  generation:Math.max(0,Math.min(100,Math.floor(Number(item.generation)||0)))
 };
}
function normalizeSpecies(species){
 const item=species&&typeof species==="object"?species:{};
 const id=String(item.id||makeId());
 const parents=Array.isArray(item.parentSpeciesIds)?item.parentSpeciesIds:
  (item.parentSpeciesId?[item.parentSpeciesId]:[]);
 return Object.assign({},item,{
  id,
  name:String(item.name||item.evolutionaryId||makeEvolutionaryIdentifier(id)),
  localName:String(item.localName??(item.name&&!/^Species-/.test(item.name)&&item.name!=="Unnamed species"?item.name:"")),
  evolutionaryId:String(item.evolutionaryId||makeEvolutionaryIdentifier(id)),
  taxonomicGroup:String(item.taxonomicGroup||"animal"),
  civilizationBuilder:item.civilizationBuilder===true||String(item.civilizationBuilder).toLowerCase()==="true",
  domestication:normalizeDomestication(item.domestication),
  scientificName:String(item.scientificName||""),
  description:String(item.description||""),
  bodyPlan:String(item.bodyPlan||""),
  locomotion:String(item.locomotion||""),
  diet:String(item.diet||""),
  habitat:String(item.habitat||""),
  environmentalPreferences:normalizeEnvironmentalPreferences(item.environmentalPreferences),
  evolutionaryTraits:normalizeEvolutionaryTraits(item.evolutionaryTraits,normalizeEnvironmentalPreferences(item.environmentalPreferences)),
  evolutionaryTraitVariation:normalizeEvolutionaryTraitVariation(item.evolutionaryTraitVariation),
  parentSpeciesIds:parents.map(String).filter(Boolean),
  originAgeMyr:item.originAgeMyr==null?null:Math.max(0,Number(item.originAgeMyr)||0),
  extinctionAgeMyr:item.extinctionAgeMyr==null?null:Math.max(0,Number(item.extinctionAgeMyr)||0),
  populations:(Array.isArray(item.populations)?item.populations:[]).map(normalizePopulation)
 });
}
function normalizeEvolutionConstraint(constraint){
 const item=constraint&&typeof constraint==="object"?constraint:{};
 const type=item.type==="relatedness"?"relatedness":"occurrence";
 const base={id:String(item.id||makeId()),type,hard:item.hard!==false,createdAt:String(item.createdAt||new Date().toISOString())};
 if(type==="occurrence"){
  const age=Number(item.ageMyr),lon=Number(item.lon),lat=Number(item.lat);
  return Object.assign(base,{
   speciesId:String(item.speciesId||""),
   ageMyr:Number.isFinite(age)?Math.max(0,age):0,
   lon:Number.isFinite(lon)?((lon+180)%360+360)%360-180:0,
   lat:Number.isFinite(lat)?Math.max(-90,Math.min(90,lat)):0,
   abundance:item.abundance==null?null:Math.max(1,Number(item.abundance)||1),
   minimumPopulation:Math.max(1,Number(item.minimumPopulation)||100)
  });
 }
 const mrca=item.mrcaAgeMyr==null||String(item.mrcaAgeMyr).trim()===""?null:Number(item.mrcaAgeMyr);
 return Object.assign(base,{
  speciesAId:String(item.speciesAId||""),
  speciesBId:String(item.speciesBId||""),
  degree:item.degree==="distant"?"distant":"close",
  mrcaAgeMyr:Number.isFinite(mrca)&&mrca>=0?mrca:null,
  ancestorSpeciesId:item.ancestorSpeciesId?String(item.ancestorSpeciesId):null
 });
}
function normalizeEvolutionEvent(event){
 const item=event&&typeof event==="object"?event:{};
 return Object.assign({},item,{
  id:String(item.id||makeId()),
  type:String(item.type||"evolutionary-change"),
  ageMyr:Math.max(0,Number(item.ageMyr)||0),
  title:String(item.title||"Evolutionary event"),
  description:String(item.description||""),
  speciesIds:Array.isArray(item.speciesIds)?item.speciesIds.map(String):[],
  createdAt:String(item.createdAt||new Date().toISOString())
 });
}
export function createBiosphere(planetId){
 const now=new Date().toISOString();
 return{
  schemaVersion:BIOSPHERE_SCHEMA_VERSION,
  planetId,
  createdAt:now,
  updatedAt:now,
  species:[],
  ecosystems:[],
  relationships:[],
  evolutionaryEvents:[],
  evolutionConstraints:[],
  evolutionarySimulations:[]
 };
}
export function normalizeBiosphere(saved,planetId){
 const base=createBiosphere(planetId);
 if(!saved||typeof saved!=="object")return base;
 return Object.assign(base,saved,{
  schemaVersion:BIOSPHERE_SCHEMA_VERSION,
  planetId,
  species:(Array.isArray(saved.species)?saved.species:[]).map(normalizeSpecies),
  ecosystems:(Array.isArray(saved.ecosystems)?saved.ecosystems:[]).filter(Boolean).map(ecosystem=>({
   id:String(ecosystem.id||makeId()),
   name:String(ecosystem.name||"Unnamed ecosystem"),
   biome:String(ecosystem.biome||""),
   description:String(ecosystem.description||""),
   speciesIds:Array.isArray(ecosystem.speciesIds)?ecosystem.speciesIds.map(String):[]
  })),
  relationships:(Array.isArray(saved.relationships)?saved.relationships:[]).filter(Boolean).map(relationship=>({
   id:String(relationship.id||makeId()),
   sourceSpeciesId:String(relationship.sourceSpeciesId||""),
   targetSpeciesId:String(relationship.targetSpeciesId||""),
   type:String(relationship.type||"interacts-with"),
   description:String(relationship.description||"")
  })),
  evolutionaryEvents:(Array.isArray(saved.evolutionaryEvents)?saved.evolutionaryEvents:[]).map(normalizeEvolutionEvent),
  evolutionConstraints:(Array.isArray(saved.evolutionConstraints)?saved.evolutionConstraints:[]).map(normalizeEvolutionConstraint),
  evolutionarySimulations:(Array.isArray(saved.evolutionarySimulations)?saved.evolutionarySimulations:[]).filter(item=>item&&typeof item==="object")
 });
}
export async function loadBiosphere(worldId,planetId){
 const saved=await WorldStorage.getPlanetBiosphere(worldId,planetId);
 return normalizeBiosphere(saved,planetId);
}
export async function saveBiosphere(worldId,data){
 if(!worldId||!data?.planetId)throw new Error("A world and planet are required to save biosphere data.");
 data.schemaVersion=BIOSPHERE_SCHEMA_VERSION;
 data.updatedAt=new Date().toISOString();
 return WorldStorage.savePlanetBiosphere(worldId,data.planetId,data);
}
export function createSpeciesRecord(fields){
 const now=new Date().toISOString(),item=fields||{},id=makeId();
 const evolutionaryId=makeEvolutionaryIdentifier(id,item.parentSpecies||null);
 const environmentalPreferences=normalizeEnvironmentalPreferences(item.environmentalPreferences);
 return{
  id,
  name:evolutionaryId,
  localName:String(item.localName||"").trim(),
  evolutionaryId,
  scientificName:String(item.scientificName||"").trim(),
  taxonomicGroup:String(item.taxonomicGroup||"animal"),
  civilizationBuilder:item.civilizationBuilder===true||String(item.civilizationBuilder).toLowerCase()==="true",
  domestication:normalizeDomestication(item.domestication),
  description:String(item.description||"").trim(),
  bodyPlan:String(item.bodyPlan||"").trim(),
  locomotion:String(item.locomotion||"").trim(),
  diet:String(item.diet||"").trim(),
  habitat:String(item.habitat||"").trim(),
  environmentalPreferences,
  evolutionaryTraits:normalizeEvolutionaryTraits(item.evolutionaryTraits,environmentalPreferences),
  evolutionaryTraitVariation:normalizeEvolutionaryTraitVariation(item.evolutionaryTraitVariation),
  parentSpeciesIds:item.parentSpeciesId?[String(item.parentSpeciesId)]:[],
  originAgeMyr:item.originAgeMyr==null?null:Math.max(0,Number(item.originAgeMyr)||0),
  extinctionAgeMyr:null,
  populations:item.initialPopulation?[{
   id:makeId(),
   name:String(item.initialPopulation).trim(),
   description:"",
   range:[],
   rangeHistory:[],
   ecology:normalizePopulationEcology({}),
   phenotypes:[]
  }]:[],
  createdAt:now,
  updatedAt:now
 };
}
export function createPopulationRecord(name){
 return{
  id:makeId(),name:String(name||"New population").trim(),description:"",
  range:[],rangeHistory:[],phenotypes:[],
  ecology:normalizePopulationEcology({})
 };
}
export function createEvolutionEvent(fields){
 const item=fields||{};
 return normalizeEvolutionEvent({
  id:makeId(),
  type:item.type,
  ageMyr:item.ageMyr,
  title:item.title,
  description:item.description,
  speciesIds:item.speciesIds,
  createdAt:new Date().toISOString()
 });
}
export function populationRangeAtAge(population,ageMyr){
 const age=Math.max(0,Number(ageMyr)||0);
 const history=Array.isArray(population?.rangeHistory)?population.rangeHistory:[];
 let selected=null;
 for(const record of history){
  const recordAge=Math.max(0,Number(record.ageMyr)||0);
  if(recordAge+1e-6<age)continue;
  if(!selected||recordAge<selected.ageMyr)selected=record;
 }
 return selected;
}
export function setPopulationRangeAtAge(population,ageMyr,range){
 const age=Math.max(0,Number(ageMyr)||0);
 const normalized=normalizeRange(range);
 if(!Array.isArray(population.rangeHistory))population.rangeHistory=[];
 const existing=population.rangeHistory.findIndex(record=>Math.abs(Number(record.ageMyr)-age)<1e-5);
 const record={id:existing>=0?population.rangeHistory[existing].id:makeId(),ageMyr:age,range:normalized,createdAt:new Date().toISOString()};
 if(existing>=0)population.rangeHistory[existing]=record;else population.rangeHistory.push(record);
 population.rangeHistory.sort((a,b)=>Number(b.ageMyr)-Number(a.ageMyr));
 if(age<=1e-5)population.range=normalized;
 return record;
}
export function speciesExistsAtAge(species,ageMyr){
 const age=Math.max(0,Number(ageMyr)||0);
 const origin=species?.originAgeMyr==null?null:Number(species.originAgeMyr);
 const extinction=species?.extinctionAgeMyr==null?null:Number(species.extinctionAgeMyr);
 if(origin!==null&&Number.isFinite(origin)&&age>origin+1e-6)return false;
 if(extinction!==null&&Number.isFinite(extinction)&&age<extinction-1e-6)return false;
 return true;
}
export function createPhenotypeRecord(name,description,traits){
 return{id:makeId(),name:String(name||"Local phenotype").trim(),description:String(description||"").trim(),traits:Array.isArray(traits)?traits:[]};
}
