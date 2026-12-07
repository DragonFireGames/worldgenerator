const BIOSPHERE_SCHEMA_VERSION=1;
export async function loadBiosphere(worldId,planetId){
 const saved=await WorldStorage.getPlanetBiosphere(worldId,planetId);
 if(saved)return saved;
 return createBiosphere(planetId);
}
export function createBiosphere(planetId){
 return{
  schemaVersion:BIOSPHERE_SCHEMA_VERSION,
  planetId,
  createdAt:new Date().toISOString(),
  environment:{},
  lineages:[],
  fossilRecord:[],
  extinctionEvents:[]
 };
}
export async function saveBiosphere(worldId,data){
 if(!worldId||!data?.planetId)throw new Error("A world and planet are required to save biosphere data.");
 return WorldStorage.savePlanetBiosphere(worldId,data.planetId,data);
}
