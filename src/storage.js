/* IndexedDB persistence boundary. */
(function(){
"use strict";
const DB="WorldGenerator",VERSION=1;let opening=null;
function result(request){return new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||new Error("IndexedDB request failed."));});}
function open(){
 if(opening)return opening;
 opening=new Promise((resolve,reject)=>{
  if(!("indexedDB" in globalThis)){reject(new Error("IndexedDB is unavailable."));return;}
  const request=indexedDB.open(DB,VERSION);
  request.onupgradeneeded=()=>{
   const db=request.result;
   if(!db.objectStoreNames.contains("worlds"))db.createObjectStore("worlds",{keyPath:"id"});
   if(!db.objectStoreNames.contains("checkpoints")){const s=db.createObjectStore("checkpoints",{keyPath:"id"});s.createIndex("byWorld","worldId");s.createIndex("byWorldStage",["worldId","stage"]);}
   if(!db.objectStoreNames.contains("assets")){const s=db.createObjectStore("assets",{keyPath:"id"});s.createIndex("byWorld","worldId");}
   if(!db.objectStoreNames.contains("settings"))db.createObjectStore("settings",{keyPath:"key"});
  };
  request.onsuccess=()=>{request.result.onversionchange=()=>request.result.close();resolve(request.result);};
  request.onerror=()=>reject(request.error||new Error("Could not open database."));
  request.onblocked=()=>reject(new Error("Close other application tabs to complete the database upgrade."));
 }).catch(error=>{opening=null;throw error;});
 return opening;
}
async function createWorld(options){
 const db=await open(),now=new Date().toISOString(),o=options||{};
 const world={id:crypto.randomUUID(),name:String(o.name||"Untitled world").trim()||"Untitled world",seed:String(o.seed||"world-001"),schemaVersion:1,createdAt:now,updatedAt:now,currentStage:"metaphysics",metaphysics:String(o.metaphysics??""),metaphysicsImageSettings:Object.assign({prompt:"",negativePrompt:"",resolution:"512",guidance:"7.5",seed:""},o.metaphysicsImageSettings||{}),stageStates:{metaphysics:"in-progress",system:"locked",planet:"locked",resources:"locked",biosphere:"locked",civilization:"locked",history:"locked"}};
 await result(db.transaction("worlds","readwrite").objectStore("worlds").add(world));return world;
}
async function listWorlds(){const db=await open(),items=await result(db.transaction("worlds","readonly").objectStore("worlds").getAll());return items.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
async function getWorld(id){const db=await open();return result(db.transaction("worlds","readonly").objectStore("worlds").get(id));}
async function updateWorld(id,changes){
 const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction("worlds","readwrite"),store=tx.objectStore("worlds"),req=store.get(id);let updated=null;req.onsuccess=()=>{if(!req.result){tx.abort();return;}updated=Object.assign({},req.result,changes,{updatedAt:new Date().toISOString()});store.put(updated);};tx.oncomplete=()=>resolve(updated);tx.onerror=()=>reject(tx.error||new Error("Project update failed."));tx.onabort=()=>reject(tx.error||new Error("Project update aborted."));});
}
async function saveCheckpoint(worldId,stage,data){
 const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction(["worlds","checkpoints"],"readwrite"),worlds=tx.objectStore("worlds"),checkpoints=tx.objectStore("checkpoints");let saved=null,localError=null;
 worlds.get(worldId).onsuccess=event=>{const world=event.target.result;if(!world){localError=new Error("Project does not exist.");tx.abort();return;}
 checkpoints.index("byWorldStage").getAll([worldId,stage]).onsuccess=e=>{const prior=e.target.result||[],version=prior.reduce((n,item)=>Math.max(n,item.version||0),0)+1,now=new Date().toISOString();saved={id:crypto.randomUUID(),worldId,stage,version,createdAt:now,data};checkpoints.add(saved);world.updatedAt=now;world.currentStage=stage;world.stageStates[stage]="complete";worlds.put(world);};
 };
 tx.oncomplete=()=>resolve(saved);tx.onerror=()=>reject(localError||tx.error||new Error("Checkpoint transaction failed."));tx.onabort=()=>reject(localError||tx.error||new Error("Checkpoint transaction aborted."));
 });
}
async function saveSystemDraft(worldId,data){
 const db=await open();return new Promise((resolve,reject)=>{
  const tx=db.transaction(["worlds","checkpoints"],"readwrite"),worlds=tx.objectStore("worlds"),checkpoints=tx.objectStore("checkpoints");
  let saved=null,localError=null;
  worlds.get(worldId).onsuccess=event=>{
   const world=event.target.result;if(!world){localError=new Error("Project does not exist.");tx.abort();return;}
   checkpoints.index("byWorldStage").getAll([worldId,"system"]).onsuccess=e=>{
    const records=(e.target.result||[]).sort((a,b)=>(a.version||0)-(b.version||0)),now=new Date().toISOString();
    saved=records[records.length-1]||{id:crypto.randomUUID(),worldId,stage:"system",createdAt:now};
    saved.version=records.reduce((maximum,item)=>Math.max(maximum,Number(item.version)||0),0)+1;
    saved.data=data;saved.modifiedAt=now;checkpoints.put(saved);
    world.updatedAt=now;world.currentStage="system";world.stageStates=Object.assign({},world.stageStates,{system:"complete"});worlds.put(world);
   };
  };
  tx.oncomplete=()=>resolve(saved);
  tx.onerror=()=>reject(localError||tx.error||new Error("System changes could not be saved."));
  tx.onabort=()=>reject(localError||tx.error||new Error("System save was aborted."));
 });
}
async function loadWorld(id){const db=await open(),tx=db.transaction(["worlds","checkpoints"],"readonly"),wr=tx.objectStore("worlds").get(id),cr=tx.objectStore("checkpoints").index("byWorld").getAll(id),values=await Promise.all([result(wr),result(cr)]);if(!values[0])throw new Error("Project not found.");values[1].sort((a,b)=>a.createdAt.localeCompare(b.createdAt));return{world:values[0],checkpoints:values[1]};}
async function savePlanetHistory(worldId,planetId,data){
 const db=await open(),stage="planet-history:"+String(planetId);
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(["worlds","checkpoints"],"readwrite"),worlds=tx.objectStore("worlds"),checkpoints=tx.objectStore("checkpoints");
  let saved=null,localError=null;
  worlds.get(worldId).onsuccess=event=>{
   if(!event.target.result){localError=new Error("Project does not exist.");tx.abort();return;}
   checkpoints.index("byWorldStage").getAll([worldId,stage]).onsuccess=e=>{
    const prior=e.target.result||[],version=prior.reduce((n,item)=>Math.max(n,item.version||0),0)+1;
    for(const item of prior)checkpoints.delete(item.id);
    saved={id:crypto.randomUUID(),worldId,stage,version,createdAt:new Date().toISOString(),data};
    checkpoints.add(saved);
   };
  };
  tx.oncomplete=()=>resolve(saved);
  tx.onerror=()=>reject(localError||tx.error||new Error("Tectonic history save failed."));
  tx.onabort=()=>reject(localError||tx.error||new Error("Tectonic history save aborted."));
 });
}
async function getPlanetHistory(worldId,planetId){
 const db=await open(),stage="planet-history:"+String(planetId);
 const records=await result(db.transaction("checkpoints","readonly").objectStore("checkpoints").index("byWorldStage").getAll([worldId,stage]));
 records.sort((a,b)=>(b.version||0)-(a.version||0));
 return records[0]?.data||null;
}
async function savePlanetResources(worldId,planetId,data){
 const db=await open(),stage="resources";
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(["worlds","checkpoints"],"readwrite"),worlds=tx.objectStore("worlds"),checkpoints=tx.objectStore("checkpoints");
  let saved=null,localError=null;
  worlds.get(worldId).onsuccess=event=>{
   if(!event.target.result){localError=new Error("Project does not exist.");tx.abort();return;}
   checkpoints.index("byWorldStage").getAll([worldId,stage]).onsuccess=e=>{
    const records=(e.target.result||[]).filter(item=>item.data?.planetId===planetId);
    const version=records.reduce((n,item)=>Math.max(n,item.version||0),0)+1;
    for(const item of records)checkpoints.delete(item.id);
    saved={id:crypto.randomUUID(),worldId,stage,version,createdAt:new Date().toISOString(),data:Object.assign({},data,{planetId})};
    checkpoints.add(saved);
   };
  };
  tx.oncomplete=()=>resolve(saved);
  tx.onerror=()=>reject(localError||tx.error||new Error("Resources save failed."));
  tx.onabort=()=>reject(localError||tx.error||new Error("Resources save aborted."));
 });
}
async function getPlanetResources(worldId,planetId){
 const db=await open(),records=await result(db.transaction("checkpoints","readonly").objectStore("checkpoints").index("byWorldStage").getAll([worldId,"resources"]));
 records.sort((a,b)=>(b.version||0)-(a.version||0));
 return records.find(item=>item.data?.planetId===planetId)?.data||null;
}
async function savePlanetBiosphere(worldId,planetId,data){
 const db=await open(),stage="biosphere";
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(["worlds","checkpoints"],"readwrite"),worlds=tx.objectStore("worlds"),checkpoints=tx.objectStore("checkpoints");
  let saved=null,localError=null;
  worlds.get(worldId).onsuccess=event=>{
   if(!event.target.result){localError=new Error("Project does not exist.");tx.abort();return;}
   checkpoints.index("byWorldStage").getAll([worldId,stage]).onsuccess=e=>{
    const records=(e.target.result||[]).filter(item=>item.data?.planetId===planetId);
    const version=records.reduce((n,item)=>Math.max(n,item.version||0),0)+1;
    for(const item of records)checkpoints.delete(item.id);
    saved={id:crypto.randomUUID(),worldId,stage,version,createdAt:new Date().toISOString(),data:Object.assign({},data,{planetId})};
    checkpoints.add(saved);
   };
  };
  tx.oncomplete=()=>resolve(saved);
  tx.onerror=()=>reject(localError||tx.error||new Error("Biosphere save failed."));
  tx.onabort=()=>reject(localError||tx.error||new Error("Biosphere save aborted."));
 });
}
async function getPlanetBiosphere(worldId,planetId){
 const db=await open(),records=await result(db.transaction("checkpoints","readonly").objectStore("checkpoints").index("byWorldStage").getAll([worldId,"biosphere"]));
 records.sort((a,b)=>(b.version||0)-(a.version||0));
 return records.find(item=>item.data?.planetId===planetId)?.data||null;
}
async function saveAsset(worldId,kind,name,blob){const db=await open(),record={id:crypto.randomUUID(),worldId,kind,name,blob,createdAt:new Date().toISOString()};await result(db.transaction("assets","readwrite").objectStore("assets").add(record));return record;}
async function listAssets(worldId){const db=await open();return result(db.transaction("assets","readonly").objectStore("assets").index("byWorld").getAll(worldId));}
async function deleteAsset(id){const db=await open();await result(db.transaction("assets","readwrite").objectStore("assets").delete(id));}
async function setSetting(key,value){const db=await open();await result(db.transaction("settings","readwrite").objectStore("settings").put({key,value}));}
async function getSetting(key){const db=await open(),r=await result(db.transaction("settings","readonly").objectStore("settings").get(key));return r?r.value:undefined;}
async function deleteWorld(id){
 const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction(["worlds","checkpoints","assets"],"readwrite");tx.objectStore("worlds").delete(id);
 for(const name of ["checkpoints","assets"]){const store=tx.objectStore(name),cursor=store.index("byWorld").openKeyCursor(IDBKeyRange.only(id));cursor.onsuccess=()=>{const c=cursor.result;if(c){store.delete(c.primaryKey);c.continue();}};}
 tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error("Project deletion failed."));tx.onabort=()=>reject(tx.error||new Error("Project deletion aborted."));
 });
}
globalThis.WorldStorage=Object.freeze({open,createWorld,listWorlds,getWorld,updateWorld,saveCheckpoint,saveSystemDraft,loadWorld,savePlanetHistory,getPlanetHistory,savePlanetResources,getPlanetResources,savePlanetBiosphere,getPlanetBiosphere,saveAsset,listAssets,deleteAsset,setSetting,getSetting,deleteWorld});
})();