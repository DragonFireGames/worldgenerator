/* Application orchestration. Rendering, simulation, and persistence remain separate. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const state={world:null,system:null,selected:null,renderer:null};
const number=(value,digits=3)=>Number.isFinite(value)?Number(value).toLocaleString(undefined,{maximumFractionDigits:digits}):"—";
let toastTimer;
function escapeHTML(value){return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));}
function toast(message){$("toast").textContent=message;$("toast").classList.remove("hidden");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.add("hidden"),2600);}
function header(){
 $("export-project").disabled=!state.world;
 $("delete-project").disabled=!state.world;
}
async function refreshList(){
 const projects=await WorldStorage.listWorlds(),select=$("saved-projects");
 select.replaceChildren();
 if(!projects.length){select.add(new Option("No saved projects",""));$("open-project").disabled=true;return;}
 select.add(new Option("Select a saved project",""));
 projects.forEach(world=>select.add(new Option(world.name+" · "+new Date(world.updatedAt).toLocaleDateString(),world.id)));
 if(state.world)select.value=state.world.id;
 $("open-project").disabled=!select.value;
}
async function prepareWorld(){
 const name=$("project-name").value.trim()||"Untitled world",seed=$("seed").value.trim()||"world-001";
 state.world=state.world?await WorldStorage.updateWorld(state.world.id,{name,seed}):await WorldStorage.createWorld({name,seed});
 return state.world;
}
async function generate(){
 const button=$("generate");button.disabled=true;button.textContent="Generating…";
 try{
  const world=await prepareWorld();
  const system=WorldSimulation.generateSystem({seed:$("seed").value.trim()||"world-001",starClass:$("star-class").value,planetCount:Number($("planet-count").value),ageGyr:Number($("age").value)});
  await WorldStorage.saveCheckpoint(world.id,"system",system);
  state.world=await WorldStorage.getWorld(world.id);state.system=system;state.selected=null;
  await WorldStorage.setSetting("lastOpenedWorldId",world.id);
  state.renderer?.setSystem(system);$("setup-dropdown").open=false;
  render();await refreshList();toast("System generated and checkpoint saved.");
 }catch(error){console.error(error);toast(error.message||"Generation failed.");}
 finally{button.disabled=false;button.textContent="Generate system";}
}
function property(label,value){return'<div class="property"><span>'+escapeHTML(label)+'</span><span>'+escapeHTML(value)+'</span></div>';}
function renderInspector(){
 const planet=state.system&&state.system.planets.find(body=>body.id===state.selected);
 let moon=null,parentPlanet=null;
 if(!planet&&state.system)for(const parent of state.system.planets){const found=(parent.moons||[]).find(body=>body.id===state.selected);if(found){moon=found;parentPlanet=parent;break;}}
 const body=planet||moon,panel=$("planet-info");
 $("scene-workspace").classList.toggle("has-selection",Boolean(body));
 if(!body){panel.classList.add("hidden");return;}
 $("inspector-kind").textContent=(moon?"SELECTED MOON · ":"SELECTED BODY · ")+body.id.toUpperCase();
 $("inspector-title").textContent=body.name;
 $("inspector-subtitle").textContent=moon?body.classification+" · orbiting "+parentPlanet.name:planet.classification;
 const massLabel=moon&&body.massEarth<.000001?number(body.massKg,0)+" kg":number(body.massEarth,6)+" M⊕";
 const radiusLabel=moon&&body.radiusEarth<.01?number(body.radiusM/1000,2)+" km":number(body.radiusEarth,5)+" R⊕";
 let html='<section class="info-section"><h3>Physical properties</h3>'+
  property("Mass",massLabel)+
  property("Mean radius",radiusLabel)+
  property("Mean density",number(body.meanDensityKgM3,0)+" kg/m³")+
  property("Surface gravity",number(body.surfaceGravityMS2,3)+" m/s²");
 if(planet)html+=property("Equilibrium temperature",number(planet.equilibriumTemperatureK,0)+" K");
 html+='</section><section class="info-section"><h3>Orbital properties</h3>';
 if(moon){
  html+=property("Parent body",parentPlanet.name)+
   property("Orbital distance",number(moon.semiMajorAxisM/1000,0)+" km")+
   property("Orbital period",number(moon.orbitalPeriodDays,4)+" days")+
   property("Eccentricity",number(moon.eccentricity,5))+
   property("Inclination",number(moon.inclinationDeg,3)+"°")+
   property("Moon type",moon.moonType);
 }else{
  html+=property("Semi-major axis",number(planet.semiMajorAxisAU,6)+" AU")+
   property("Orbital period",number(planet.orbitalPeriodYears,5)+" yr")+
   property("Eccentricity",number(planet.eccentricity,5))+
   property("Inclination",number(planet.inclinationDeg,3)+"°")+
   property("Axial tilt",number(planet.axialTiltDeg,2)+"°")+
   property("Rotation period",number(planet.rotationPeriodHours,2)+" h")+
   property("Natural satellites",(planet.moons||[]).length);
  if(planet.rings)html+=property("Ring system",number(planet.rings.innerRadiusPlanetRadii,2)+"–"+number(planet.rings.outerRadiusPlanetRadii,2)+" planetary radii");
 }
 html+='</section><div class="dropdown-note">Physical sizes and orbital distances are stored at their generated scales.</div>';
 $("inspector").innerHTML=html;
 panel.classList.remove("hidden");
}
function handlePicked(id){state.selected=id;renderInspector();}
function render(){
 header();
 document.querySelector('[data-stage="system"]').classList.toggle("complete",Boolean(state.system));
 document.querySelector('[data-stage="system"] span small').textContent=state.system?"CHECKPOINT SAVED":"START HERE";
 renderInspector();
}
async function openProject(){
 const id=$("saved-projects").value;if(!id)return;
 try{
  const loaded=await WorldStorage.loadWorld(id);
  const checkpoint=loaded.checkpoints.filter(item=>item.stage==="system").sort((a,b)=>b.version-a.version)[0];
  state.world=loaded.world;state.system=checkpoint?checkpoint.data:null;state.selected=null;
  await WorldStorage.setSetting("lastOpenedWorldId",id);
  state.renderer?.setSystem(state.system);
  $("project-name").value=state.world.name;$("seed").value=state.world.seed;
  $("setup-dropdown").open=false;render();toast("Project loaded.");
 }catch(error){console.error(error);toast(error.message||"Could not open project.");}
}
function newProject(){
 state.world=null;state.system=null;state.selected=null;
 state.renderer?.setSystem(null);
 $("project-name").value="Untitled world";$("seed").value="world-"+Math.random().toString(36).slice(2,8);
 $("saved-projects").value="";$("setup-dropdown").open=true;render();
}
async function deleteCurrentWorld(){
 if(!state.world)return;
 const world=state.world;
 const confirmed=window.confirm('Delete "'+world.name+'" permanently? This will remove the saved world and all of its checkpoints and assets. This cannot be undone.');
 if(!confirmed)return;
 try{
  await WorldStorage.deleteWorld(world.id);
  if(await WorldStorage.getSetting("lastOpenedWorldId")===world.id)await WorldStorage.setSetting("lastOpenedWorldId",null);
  state.world=null;state.system=null;state.selected=null;
  state.renderer?.setSystem(null);
  $("project-name").value="Untitled world";
  $("seed").value="world-"+Math.random().toString(36).slice(2,8);
  $("saved-projects").value="";
  $("setup-dropdown").open=true;
  await refreshList();render();
  toast("World deleted.");
 }catch(error){console.error(error);toast(error.message||"Could not delete world.");}
}
async function exportProject(){
 if(!state.world)return;
 try{
  const loaded=await WorldStorage.loadWorld(state.world.id);
  const data={format:"world-generator-project",formatVersion:1,exportedAt:new Date().toISOString(),world:loaded.world,checkpoints:loaded.checkpoints};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
  anchor.href=url;anchor.download=(loaded.world.name||"world").replace(/[^a-z0-9-_]+/gi,"-")+".world.json";anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1200);toast("Project data exported.");
 }catch(error){console.error(error);toast(error.message||"Export failed.");}
}
function updateRanges(){$("planet-count-value").textContent=$("planet-count").value;$("age-value").textContent=Number($("age").value).toFixed(1)+" Gyr";}
async function start(){
 try{await WorldStorage.open();await refreshList();}
 catch(error){console.error(error);toast(error.message||"Local project storage is unavailable.");}
 try{
  state.renderer=await WorldRenderer.create($("solar-view"),message=>{$("renderer-status").textContent=message;},$("orbit-overlay"),handlePicked);
  $("renderer-message").classList.add("hidden");
 }catch(error){
  console.error(error);$("renderer-message").textContent=error.message||"WebGPU renderer initialization failed.";$("renderer-status").textContent="RENDERER UNAVAILABLE";
 }
 $("generate").addEventListener("click",generate);
 $("open-project").addEventListener("click",openProject);
 $("saved-projects").addEventListener("change",()=>$("open-project").disabled=!$("saved-projects").value);
 $("project-name").addEventListener("change",async()=>{
  const name=$("project-name").value.trim()||"Untitled world";$("project-name").value=name;
  if(!state.world)return;
  try{state.world=await WorldStorage.updateWorld(state.world.id,{name});await refreshList();header();toast("Project name saved.");}
  catch(error){console.error(error);toast(error.message||"Could not save project name.");}
 });
 $("new-project").addEventListener("click",newProject);
 $("delete-project").addEventListener("click",deleteCurrentWorld);
 $("export-project").addEventListener("click",exportProject);
 $("reset-view").addEventListener("click",()=>state.renderer?.focusSun());
 $("close-inspector").addEventListener("click",()=>state.renderer?.focusSun());
 $("atmosphere-preview").addEventListener("change",event=>state.renderer?.setAtmospherePreview(event.target.checked));
 $("skybox-file").addEventListener("change",async event=>{
  const file=event.target.files&&event.target.files[0];if(!file||!state.renderer)return;
  try{await state.renderer.loadEnvironment(file);}catch(error){console.error(error);toast(error.message||"Could not load skybox.");}
  event.target.value="";
 });
 $("planet-count").addEventListener("input",updateRanges);$("age").addEventListener("input",updateRanges);
 updateRanges();header();
 try{
  const projects=await WorldStorage.listWorlds();
  if(projects.length){
   const lastOpened=await WorldStorage.getSetting("lastOpenedWorldId");
   const preferred=projects.find(world=>world.id===lastOpened)||projects[0];
   $("saved-projects").value=preferred.id;
   $("open-project").disabled=false;
   await openProject();
  }
 }catch(error){console.error(error);toast(error.message||"Could not restore the last opened world.");}
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();
})();