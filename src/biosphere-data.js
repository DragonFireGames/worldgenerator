import { inferBodyPlanId,getBodyPlanDescription,normalizeBiologicalTraits } from "./biosphere-phenotypes.js";

const BIOSPHERE_SCHEMA_VERSION=13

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
function normalizeSpecies(species,preserveModelExtinction=true){
 const item=species&&typeof species==="object"?species:{};
 const id=String(item.id||makeId());
 const parents=Array.isArray(item.parentSpeciesIds)?item.parentSpeciesIds:
  (item.parentSpeciesId?[item.parentSpeciesId]:[]);
 const {populations:_obsoletePopulations, ...baseSpecies}=item;
 if(!preserveModelExtinction)delete baseSpecies.extinctionAgeMyr;
 return Object.assign({},baseSpecies,{
  id,
  name:String(item.name||item.evolutionaryId||makeEvolutionaryIdentifier(id)),
  localName:String(item.localName??(item.name&&!/^Species-/.test(item.name)&&item.name!=="Unnamed species"?item.name:"")),
  evolutionaryId:String(item.evolutionaryId||makeEvolutionaryIdentifier(id)),
  taxonomicGroup:String(item.taxonomicGroup||"animal"),

  biologicalTraits:normalizeBiologicalTraits(item.taxonomicGroup||"animal",item.biologicalTraits),

  baselineSpecies:item.baselineSpecies===true,
  civilizationBuilder:item.civilizationBuilder===true||String(item.civilizationBuilder).toLowerCase()==="true",
  domestication:normalizeDomestication(item.domestication),
  scientificName:String(item.scientificName||""),
  description:String(item.description||""),
  ecologicalRole:String(item.ecologicalRole||""),
  designConstraints:String(item.designConstraints||""),
  bodyPlanId:inferBodyPlanId(item),
  bodyPlan:String(item.bodyPlan||getBodyPlanDescription(inferBodyPlanId(item))),
  locomotion:String(item.locomotion||""),
  diet:String(item.diet||""),
  habitat:String(item.habitat||""),
  environmentalPreferences:normalizeEnvironmentalPreferences(item.environmentalPreferences),
  evolutionaryTraits:normalizeEvolutionaryTraits(item.evolutionaryTraits,normalizeEnvironmentalPreferences(item.environmentalPreferences)),
  evolutionaryTraitVariation:normalizeEvolutionaryTraitVariation(item.evolutionaryTraitVariation),
  parentSpeciesIds:parents.map(String).filter(Boolean),
  ancestryMode:String(item.ancestryMode||(
   parents.length&&item.originAgeMyr!=null&&item.domestication?.status!=="domesticated"&&
   !/inferred ancestral lineage|descendant lineage generated by spatial isolation/i.test(String(item.description||""))
    ?"explicit-descendant":"observed"
  )),
  originAgeMyr:parents.length&&item.originAgeMyr!=null?Math.max(0,Number(item.originAgeMyr)||0):null,
  extinctionAgeMyr:item.extinctionAgeMyr==null?null:Math.max(0,Number(item.extinctionAgeMyr)||0)
 });
}
function normalizeExtinctionEvent(event,maxTimeMyr=Infinity){
 const item=event&&typeof event==="object"?event:{};
 const age=Number(item.ageMyr),severity=Number(item.severity);
 return{
  id:String(item.id||makeId()),
  name:String(item.name||"Mass extinction event").trim()||"Mass extinction event",
  ageMyr:Number.isFinite(age)?Math.max(0,Math.min(maxTimeMyr,age)):0,
  severity:Number.isFinite(severity)?Math.max(.05,Math.min(.95,severity)):.5,
  description:String(item.description||""),
  createdAt:String(item.createdAt||new Date().toISOString())
 };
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

export function createBaselineSpeciesRecords(){
 const definitions=[
  {localName:"Primitive land crawler",taxonomicGroup:"animal",bodyPlanId:"hydrostatic-segmented",diet:"Detritivore and generalist feeder",habitat:"Moist terrestrial soils, leaf litter and shallow freshwater margins",ecologicalRole:"Foundational terrestrial consumer",environmentalPreferences:{surface:"land",temperatureC:{min:-5,max:35},precipitationMmYr:{min:250,max:3500}},evolutionaryTraits:{bodyMassKg:.035,temperatureOptimumC:18,temperatureBreadthC:18,dispersalKmPerMyr:180,growthRatePerMyr:.48},biologicalTraits:{thermoregulation:"ectothermic",reproductionMode:"egg-laying"}},
  {localName:"Primitive marine grazer",taxonomicGroup:"animal",bodyPlanId:"mollusc-muscular-foot",diet:"Algae and microbial films",habitat:"Shallow coastal seafloor and illuminated marine shelves",ecologicalRole:"Foundational marine grazer",environmentalPreferences:{surface:"ocean",temperatureC:{min:-2,max:30}},evolutionaryTraits:{bodyMassKg:.025,temperatureOptimumC:16,temperatureBreadthC:15,dispersalKmPerMyr:220,growthRatePerMyr:.42},biologicalTraits:{thermoregulation:"ectothermic",reproductionMode:"egg-laying"}},
  {localName:"Primitive marine filter-feeder",taxonomicGroup:"animal",bodyPlanId:"radial-soft-bodied",diet:"Suspended particles and plankton",habitat:"Coastal waters and productive marine shelves",ecologicalRole:"Low-trophic-level filter feeder",environmentalPreferences:{surface:"ocean",temperatureC:{min:-2,max:32}},evolutionaryTraits:{bodyMassKg:.012,temperatureOptimumC:14,temperatureBreadthC:18,dispersalKmPerMyr:350,growthRatePerMyr:.58},biologicalTraits:{thermoregulation:"ectothermic",reproductionMode:"egg-laying"}},
  {localName:"Primitive land arthropod",taxonomicGroup:"animal",bodyPlanId:"arthropod-hexapod",diet:"Detritivore and small invertebrate feeder",habitat:"Terrestrial litter, low vegetation and damp soils",ecologicalRole:"Small terrestrial consumer",environmentalPreferences:{surface:"land",temperatureC:{min:-10,max:38},precipitationMmYr:{min:100,max:4000}},evolutionaryTraits:{bodyMassKg:.0015,temperatureOptimumC:20,temperatureBreadthC:20,dispersalKmPerMyr:420,growthRatePerMyr:.72},biologicalTraits:{thermoregulation:"ectothermic",reproductionMode:"egg-laying"}},
  {localName:"Primitive aquatic hunter",taxonomicGroup:"animal",bodyPlanId:"vertebrate-finned",diet:"Small animals and plankton",habitat:"Freshwater and coastal marine waters",ecologicalRole:"Foundational aquatic predator",environmentalPreferences:{surface:"ocean",temperatureC:{min:0,max:32}},evolutionaryTraits:{bodyMassKg:.18,temperatureOptimumC:17,temperatureBreadthC:16,dispersalKmPerMyr:500,growthRatePerMyr:.3,huntingEfficiency:1.15},biologicalTraits:{thermoregulation:"ectothermic",reproductionMode:"egg-laying"}},
  {localName:"Primitive land photosynthesizer",taxonomicGroup:"plant",bodyPlanId:"modular-plant",diet:"Photosynthetic primary producer",habitat:"Moist lowland ground cover and shallow soils",ecologicalRole:"Foundational terrestrial primary producer",environmentalPreferences:{surface:"land",temperatureC:{min:-8,max:34},precipitationMmYr:{min:200,max:4500}},evolutionaryTraits:{bodyMassKg:.08,temperatureOptimumC:17,temperatureBreadthC:17,dispersalKmPerMyr:90,growthRatePerMyr:.5},biologicalTraits:{reproductionMode:"spores"}},
  {localName:"Primitive marine photosynthesizer",taxonomicGroup:"microbe",bodyPlanId:"unicellular",diet:"Photosynthetic primary producer",habitat:"Sunlit surface waters",ecologicalRole:"Foundational marine primary producer",environmentalPreferences:{surface:"ocean",temperatureC:{min:-2,max:34}},evolutionaryTraits:{bodyMassKg:.000001,temperatureOptimumC:18,temperatureBreadthC:20,dispersalKmPerMyr:1800,growthRatePerMyr:.8},biologicalTraits:{reproductionMode:"binary-fission"}}
 ];
 return definitions.map(definition=>Object.assign(createSpeciesRecord(definition),{baselineSpecies:true,originAgeMyr:null}));
}

export function createBiosphere(planetId){
 const now=new Date().toISOString();
 return{
  schemaVersion:BIOSPHERE_SCHEMA_VERSION,
  planetId,
  createdAt:now,
  updatedAt:now,
  species:createBaselineSpeciesRecords(),
  baselineSpeciesSeeded:true,
  relationships:[] ,
  evolutionConstraints:[],
  extinctionEvents:[],
  evolutionarySimulations:[],
  activeEvolutionSimulationId:null,
  evolutionaryHistoryStale:false
 };
}
export function normalizeBiosphere(saved,planetId){
 const base=createBiosphere(planetId);
 if(!saved||typeof saved!=="object")return base;
 const {ecosystems:_legacyEcosystems,evolutionaryEvents:_legacyEvents,...cleanSaved}=saved;
 const preserveModelExtinction=Number(saved.schemaVersion)>=11;
 const normalized=Object.assign(base,cleanSaved,{
  baselineSpeciesSeeded:saved.baselineSpeciesSeeded===true,
  schemaVersion:BIOSPHERE_SCHEMA_VERSION,
  planetId,
  species:(Array.isArray(saved.species)?saved.species:[]).map(item=>normalizeSpecies(item,preserveModelExtinction)),
  relationships:(Array.isArray(saved.relationships)?saved.relationships:[]).filter(Boolean).map(relationship=>({
   id:String(relationship.id||makeId()),
   sourceSpeciesId:String(relationship.sourceSpeciesId||""),
   targetSpeciesId:String(relationship.targetSpeciesId||""),
   type:String(relationship.type||"interacts-with"),
   description:String(relationship.description||"")
  })),
  evolutionConstraints:(Array.isArray(saved.evolutionConstraints)?saved.evolutionConstraints:[]).map(normalizeEvolutionConstraint),
  extinctionEvents:(Array.isArray(saved.extinctionEvents)?saved.extinctionEvents:[]).filter(Boolean).map(item=>normalizeExtinctionEvent(item)),
  evolutionarySimulations:(Array.isArray(saved.evolutionarySimulations)?saved.evolutionarySimulations:[]).filter(item=>item&&typeof item==="object"&&["dated-pins-extinctions-v2","dated-pins-speciation-v3"].includes(item.modelVersion))
 });
 if(!normalized.baselineSpeciesSeeded){
  const existingNames=new Set(normalized.species.map(item=>String(item.localName||"").trim().toLowerCase()).filter(Boolean));
  for(const baseline of createBaselineSpeciesRecords()){
   if(!existingNames.has(String(baseline.localName||"").trim().toLowerCase()))normalized.species.push(baseline);
  }
  normalized.baselineSpeciesSeeded=true;
 }
 return normalized;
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
export function createExtinctionEvent(fields){
 const item=fields||{},severity=Number(item.severity);
 return normalizeExtinctionEvent({
  id:makeId(),
  name:item.name,
  ageMyr:item.ageMyr,
  severity:Number.isFinite(severity)?severity:.5,
  description:item.description,
  createdAt:new Date().toISOString()
 });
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

  biologicalTraits:normalizeBiologicalTraits(item.taxonomicGroup||"animal",item.biologicalTraits),

  baselineSpecies:item.baselineSpecies===true,
  civilizationBuilder:item.civilizationBuilder===true||String(item.civilizationBuilder).toLowerCase()==="true",
  domestication:normalizeDomestication(item.domestication),
  description:String(item.description||"").trim(),
  ecologicalRole:String(item.ecologicalRole||"").trim(),
  designConstraints:String(item.designConstraints||"").trim(),
  bodyPlanId:inferBodyPlanId(item),
  bodyPlan:String(item.bodyPlan||getBodyPlanDescription(inferBodyPlanId(item))).trim(),
  locomotion:String(item.locomotion||"").trim(),
  diet:String(item.diet||"").trim(),
  habitat:String(item.habitat||"").trim(),
  environmentalPreferences,
  evolutionaryTraits:normalizeEvolutionaryTraits(item.evolutionaryTraits,environmentalPreferences),
  evolutionaryTraitVariation:normalizeEvolutionaryTraitVariation(item.evolutionaryTraitVariation),
  parentSpeciesIds:item.parentSpeciesId?[String(item.parentSpeciesId)]:[],
  ancestryMode:String(item.ancestryMode||"observed"),
  originAgeMyr:item.originAgeMyr==null?null:Math.max(0,Number(item.originAgeMyr)||0),
  extinctionAgeMyr:null,
  createdAt:now,
  updatedAt:now
 };
}
export function speciesExistsAtAge(species,ageMyr){
 const age=Math.max(0,Number(ageMyr)||0);
 const origin=species?.originAgeMyr==null?null:Number(species.originAgeMyr);
 const extinction=species?.extinctionAgeMyr==null?null:Number(species.extinctionAgeMyr);
 if(origin!==null&&Number.isFinite(origin)&&age>origin+1e-6)return false;
 if(extinction!==null&&Number.isFinite(extinction)&&age<extinction-1e-6)return false;
 return true;
}