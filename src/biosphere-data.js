const BIOSPHERE_SCHEMA_VERSION=2;

function makeId(){
 return crypto.randomUUID();
}
function normalizeRange(range){
 if(!Array.isArray(range))return [];
 return range.map(point=>({
  lon:Number(point?.lon),
  lat:Number(point?.lat)
 })).filter(point=>Number.isFinite(point.lon)&&Number.isFinite(point.lat)&&Math.abs(point.lat)<=90);
}
function normalizePopulation(population,index){
 const item=population&&typeof population==="object"?population:{};
 return Object.assign({},item,{
  id:String(item.id||makeId()),
  name:String(item.name||"Population "+(index+1)),
  description:String(item.description||""),
  range:normalizeRange(item.range),
  phenotypes:(Array.isArray(item.phenotypes)?item.phenotypes:[]).filter(Boolean).map(phenotype=>({
   id:String(phenotype.id||makeId()),
   name:String(phenotype.name||"Local phenotype"),
   description:String(phenotype.description||""),
   traits:Array.isArray(phenotype.traits)?phenotype.traits.map(String):[]
  }))
 });
}
function normalizeSpecies(species){
 const item=species&&typeof species==="object"?species:{};
 const parents=Array.isArray(item.parentSpeciesIds)?item.parentSpeciesIds:
  (item.parentSpeciesId?[item.parentSpeciesId]:[]);
 return Object.assign({},item,{
  id:String(item.id||makeId()),
  name:String(item.name||"Unnamed species"),
  taxonomicGroup:String(item.taxonomicGroup||"animal"),
  scientificName:String(item.scientificName||""),
  description:String(item.description||""),
  bodyPlan:String(item.bodyPlan||""),
  locomotion:String(item.locomotion||""),
  diet:String(item.diet||""),
  habitat:String(item.habitat||""),
  parentSpeciesIds:parents.map(String).filter(Boolean),
  populations:(Array.isArray(item.populations)?item.populations:[]).map(normalizePopulation)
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
  evolutionaryEvents:[]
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
  evolutionaryEvents:Array.isArray(saved.evolutionaryEvents)?saved.evolutionaryEvents:[]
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
 const now=new Date().toISOString(),item=fields||{};
 return{
  id:makeId(),
  name:String(item.name||"Unnamed species").trim(),
  scientificName:String(item.scientificName||"").trim(),
  taxonomicGroup:String(item.taxonomicGroup||"animal"),
  description:String(item.description||"").trim(),
  bodyPlan:String(item.bodyPlan||"").trim(),
  locomotion:String(item.locomotion||"").trim(),
  diet:String(item.diet||"").trim(),
  habitat:String(item.habitat||"").trim(),
  parentSpeciesIds:item.parentSpeciesId?[String(item.parentSpeciesId)]:[],
  populations:item.initialPopulation?[{
   id:makeId(),
   name:String(item.initialPopulation).trim(),
   description:"",
   range:[],
   phenotypes:[]
  }]:[],
  createdAt:now,
  updatedAt:now
 };
}
export function createPopulationRecord(name){
 return{id:makeId(),name:String(name||"New population").trim(),description:"",range:[],phenotypes:[]};
}
export function createPhenotypeRecord(name,description,traits){
 return{id:makeId(),name:String(name||"Local phenotype").trim(),description:String(description||"").trim(),traits:Array.isArray(traits)?traits:[]};
}
