/* Application orchestration. Rendering, simulation, and persistence remain separate. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const state={world:null,system:null,selected:null,renderer:null,development:null};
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
  stopTectonicLoop();state.development=null;
  state.world=await WorldStorage.updateWorld(world.id,{primaryPlanetId:null,currentStage:"system",stageStates:Object.assign({},world.stageStates,{planet:"locked",biosphere:"locked",civilization:"locked",history:"locked"})});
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
 if(state.development||!body){panel.classList.add("hidden");return;}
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
 if(planet&&planet.isHabitableCandidate)html+='</section><section class="info-section"><h3>Worldbuilding</h3><button class="button primary wide" id="make-primary">Select as primary planet</button><p class="dropdown-note">Enter planet development to simulate its surface and atmosphere. Solar-system annotations will be hidden until you return.</p>';
 html+='</section><div class="dropdown-note">Physical sizes and orbital distances are stored at their generated scales.</div>';
 $("inspector").innerHTML=html;
 panel.classList.remove("hidden");
}
function handlePicked(id){state.selected=id;renderInspector();}
function render(){
 header();
 const inDevelopment=Boolean(state.development),systemStage=document.querySelector('[data-stage="system"]'),planetStage=document.querySelector('[data-stage="planet"]');
 $("scene-workspace").classList.toggle("has-development-mode",inDevelopment);
 $("setup-dropdown").classList.toggle("hidden",inDevelopment);
 $("planet-development").classList.toggle("hidden",!inDevelopment);
 if(inDevelopment){
  $("planet-development").open=true;
  const planet=state.system&&state.system.planets.find(body=>body.id===state.development.planetId);
  $("development-planet-name").textContent=planet?planet.name:"Primary planet";
  $("development-planet-meta").textContent=planet?planet.habitabilityClass+" · "+number(planet.semiMajorAxisAU,3)+" AU":"Planet development";
 }
 systemStage.classList.toggle("complete",Boolean(state.system));
 systemStage.classList.toggle("active",!inDevelopment);
 systemStage.querySelector("small").textContent=state.system?"CHECKPOINT SAVED":"START HERE";
 const completed=Boolean(state.development&&state.development.completed)||Boolean(state.world&&state.world.stageStates&&state.world.stageStates.planet==="complete");
 const ready=Boolean(state.world&&state.world.primaryPlanetId);
 planetStage.classList.toggle("active",inDevelopment);
 planetStage.classList.toggle("complete",completed);
 planetStage.classList.toggle("locked",!ready);
 planetStage.querySelector("small").textContent=inDevelopment?(completed?"COMPLETE":"IN PROGRESS"):completed?"COMPLETE":ready?"READY":"NOT STARTED";
 renderInspector();
 if(inDevelopment){applyDevelopmentSettings(state.development.settings);updateTectonicUi(state.development);}
}
async function openProject(){
 const id=$("saved-projects").value;if(!id)return;
 try{
  const loaded=await WorldStorage.loadWorld(id);
  const checkpoint=loaded.checkpoints.filter(item=>item.stage==="system").sort((a,b)=>b.version-a.version)[0];
  const planetCheckpoint=loaded.checkpoints.filter(item=>item.stage==="planet").sort((a,b)=>b.version-a.version)[0];
  state.world=loaded.world;state.system=checkpoint?checkpoint.data:null;state.selected=null;state.development=null;
  const primaryId=loaded.world.primaryPlanetId,primary=state.system&&state.system.planets.find(body=>body.id===primaryId&&body.isHabitableCandidate);
  if(primary&&loaded.world.currentStage==="planet"){
   const saved=loaded.world.stageStates&&loaded.world.stageStates.planet==="complete"&&planetCheckpoint&&planetCheckpoint.data&&planetCheckpoint.data.planetId===primaryId?planetCheckpoint.data:null;
   const settings=Object.assign(defaultDevelopmentSettings(),loaded.world.planetSettings||{},saved&&saved.settings||{});
   const restoredPixels=saved&&saved.pixels?new Uint8Array(saved.pixels):null;
   let restoredSimulation=null;
   try{if(saved&&saved.simulationState)restoredSimulation=WorldPlanetSimulation.restore(saved.simulationState,restoredPixels);}catch(error){console.warn("Could not restore the saved tectonic state.",error);}
   state.development={planetId:primaryId,settings,sim:restoredSimulation,running:false,completed:Boolean(saved&&saved.completed&&restoredPixels),frame:null,lastTimestamp:0,accumulator:0};
   state.selected=primaryId;
  }
  await WorldStorage.setSetting("lastOpenedWorldId",id);
  state.renderer?.setSystem(state.system);
  if(state.development&&state.renderer){
   state.renderer.beginPlanetDevelopment(primaryId,false);
   state.selected=primaryId;
   state.renderer.setPlanetAtmosphere(state.development.settings);
   const saved=loaded.world.stageStates&&loaded.world.stageStates.planet==="complete"&&planetCheckpoint&&planetCheckpoint.data&&planetCheckpoint.data.planetId===primaryId?planetCheckpoint.data:null;
   if(saved&&saved.completed&&saved.pixels)state.renderer.uploadPlanetSurface(saved.width||WorldPlanetSimulation.constants.width,saved.height||WorldPlanetSimulation.constants.height,new Uint8Array(saved.pixels),saved.seaLevelNormalized);
  }
  $("project-name").value=state.world.name;$("seed").value=state.world.seed;
  $("setup-dropdown").open=false;render();toast(state.development?"Planet development restored.":"Project loaded.");
 }catch(error){console.error(error);toast(error.message||"Could not open project.");}
}
function newProject(){
 stopTectonicLoop();state.development=null;state.world=null;state.system=null;state.selected=null;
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
  stopTectonicLoop();state.development=null;state.world=null;state.system=null;state.selected=null;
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

function defaultDevelopmentSettings(){return{plateCount:12,oceanCoverage:.71,durationMyr:250,speed:1,pressureBar:1,surfaceTemperatureK:288};}
function readDevelopmentSettings(){return{plateCount:Number($("plate-count").value),oceanCoverage:Number($("ocean-coverage").value)/100,durationMyr:Number($("tectonic-duration").value),speed:Number($("simulation-speed").value),pressureBar:Number($("atmosphere-pressure").value),surfaceTemperatureK:Number($("surface-temperature").value)};}
function applyDevelopmentSettings(settings){
 const v=Object.assign(defaultDevelopmentSettings(),settings||{});
 $("plate-count").value=String(v.plateCount);$("ocean-coverage").value=String(Math.round(v.oceanCoverage*100));$("tectonic-duration").value=String(v.durationMyr);$("simulation-speed").value=String(v.speed);$("atmosphere-pressure").value=String(v.pressureBar);$("surface-temperature").value=String(v.surfaceTemperatureK);
 $("ocean-coverage-value").textContent=Math.round(v.oceanCoverage*100)+"%";$("atmosphere-pressure-value").textContent=Number(v.pressureBar).toFixed(2)+" bar";$("surface-temperature-value").textContent=Math.round(v.surfaceTemperatureK)+" K";
}
function formatGeologicTime(myr){return myr>=1000?(myr/1000).toFixed(myr%1000===0?0:2)+" GYR":number(myr,0)+" MYR";}
function updateTectonicUi(development){
 if(!development)return;
 const sim=development.sim,progress=sim?sim.step/sim.totalSteps:development.completed?1:0,percent=Math.round(progress*100),fill=$("tectonic-progress-fill"),bar=$("tectonic-progress-fill").parentElement;
 fill.style.width=percent+"%";bar.setAttribute("aria-valuenow",String(percent));
 $("tectonic-percent").textContent=percent+"%";
 if(development.completed)$("tectonic-status").textContent="COMPLETE · "+formatGeologicTime(sim?sim.currentMyr:development.settings.durationMyr);
 else if(development.running)$("tectonic-status").textContent="PLATE MOTION · "+formatGeologicTime(sim?sim.currentMyr:0)+" / "+formatGeologicTime(sim?sim.durationMyr:development.settings.durationMyr);
 else if(sim&&sim.step>0)$("tectonic-status").textContent="PAUSED · "+formatGeologicTime(sim.currentMyr)+" / "+formatGeologicTime(sim.durationMyr);
 else $("tectonic-status").textContent="READY · INITIAL CONDITIONS NOT SIMULATED";
 $("start-tectonics").textContent=development.completed?"Run again":sim&&sim.step>0?"Resume simulation":"Start tectonic simulation";
 $("start-tectonics").disabled=Boolean(development.running);
 $("pause-tectonics").disabled=!development.running;
 $("reset-tectonics").disabled=!sim&&!development.completed;
 $("continue-tectonics").disabled=!sim;
 $("continue-tectonics").textContent=sim?"Continue +500 MYR · "+formatGeologicTime(sim.currentMyr):"Continue +500 MYR";
}
function stopTectonicLoop(){
 if(state.development&&state.development.frame)cancelAnimationFrame(state.development.frame);
 if(state.development)state.development.running=false;
}
async function selectPrimaryPlanet(id){
 const planet=state.system&&state.system.planets.find(body=>body.id===id);
 if(!planet||!planet.isHabitableCandidate||!state.world)return;
 stopTectonicLoop();
 applyDevelopmentSettings(state.world.planetSettings||defaultDevelopmentSettings());
 const settings=readDevelopmentSettings();
 state.development={planetId:id,settings,sim:null,running:false,completed:false,frame:null,lastTimestamp:0,accumulator:0};
 state.selected=id;
 try{
  const stageStates=Object.assign({},state.world.stageStates||{},{planet:"in-progress"});
  state.world=await WorldStorage.updateWorld(state.world.id,{primaryPlanetId:id,currentStage:"planet",stageStates,planetSettings:settings});
  state.renderer?.clearPlanetSurface();
  if(!state.renderer?.beginPlanetDevelopment(id)){state.development=null;render();toast("Could not focus the selected habitable planet.");return;}
  state.renderer.setPlanetAtmosphere(settings);
  applyDevelopmentSettings(settings);render();toast(planet.name+" selected as the primary world.");
 }catch(error){console.error(error);state.development=null;render();toast(error.message||"Could not select the primary planet.");}
}
async function saveCompletedPlanet(development){
 if(!state.world||!development||!development.sim)return;
 try{
  const sim=development.sim,data={planetId:development.planetId,settings:development.settings,completed:true,width:sim.width,height:sim.height,steps:sim.step,totalSteps:sim.totalSteps,durationMyr:sim.durationMyr,currentMyr:sim.currentMyr,seaLevelNormalized:sim.seaLevelNormalized,simulationState:WorldPlanetSimulation.snapshot(sim),completedAt:new Date().toISOString(),pixels:sim.pixels};
  await WorldStorage.saveCheckpoint(state.world.id,"planet",data);
  state.world=await WorldStorage.getWorld(state.world.id);render();toast("Tectonic surface checkpoint saved.");
 }catch(error){console.error(error);toast(error.message||"Could not save the planet checkpoint.");}
}
function tickTectonics(timestamp){
 const development=state.development;if(!development||!development.running||!development.sim)return;
 if(!development.lastTimestamp)development.lastTimestamp=timestamp;
 development.accumulator+=timestamp-development.lastTimestamp;development.lastTimestamp=timestamp;
 const interval=100/Math.max(1,Number($("simulation-speed").value)||1);let steps=0,result=null;
 while(development.accumulator>=interval&&steps<3&&development.sim.step<development.sim.totalSteps){
  development.accumulator-=interval;result=WorldPlanetSimulation.advance(development.sim);steps++;
  if(result.pixels)state.renderer?.uploadPlanetSurface(development.sim.width,development.sim.height,result.pixels,development.sim.seaLevelNormalized);
 }
 updateTectonicUi(development);
 if(result&&result.complete){
  development.running=false;development.completed=true;development.frame=null;updateTectonicUi(development);saveCompletedPlanet(development);return;
 }
 development.frame=requestAnimationFrame(tickTectonics);
}
async function startTectonics(){
 const development=state.development;if(!development)return;
 const planet=state.system&&state.system.planets.find(body=>body.id===development.planetId);if(!planet)return;
 if(!development.sim||development.sim.step>=development.sim.totalSteps){
  if(development.completed&&state.world){const stageStates=Object.assign({},state.world.stageStates||{},{planet:"in-progress"});state.world=await WorldStorage.updateWorld(state.world.id,{currentStage:"planet",stageStates});}
  development.settings=readDevelopmentSettings();
  development.sim=WorldPlanetSimulation.create(planet,Object.assign({},development.settings,{seed:state.system.seed}));
  development.completed=false;development.accumulator=0;development.lastTimestamp=0;
  state.renderer?.uploadPlanetSurface(development.sim.width,development.sim.height,development.sim.pixels,development.sim.seaLevelNormalized);
  state.renderer?.setPlanetAtmosphere(development.settings);
 }
 if(development.running)return;
 development.running=true;development.lastTimestamp=0;updateTectonicUi(development);
 development.frame=requestAnimationFrame(tickTectonics);
}
async function continueTectonics(){
 const development=state.development;if(!development||!development.sim)return;
 if(!development.running){development.settings=readDevelopmentSettings();}
 WorldPlanetSimulation.extend(development.sim,500);
 development.completed=false;
 if(state.world){const stageStates=Object.assign({},state.world.stageStates||{},{planet:"in-progress"});state.world=await WorldStorage.updateWorld(state.world.id,{currentStage:"planet",stageStates,planetSettings:development.settings});}
 development.running=true;development.lastTimestamp=0;updateTectonicUi(development);
 if(!development.frame)development.frame=requestAnimationFrame(tickTectonics);
 toast("Extended the tectonic timeline by 500 million years.");
}
function pauseTectonics(){
 const development=state.development;if(!development)return;
 stopTectonicLoop();development.lastTimestamp=0;updateTectonicUi(development);
}
async function resetTectonics(){
 const development=state.development;if(!development)return;
 pauseTectonics();development.sim=null;development.completed=false;state.renderer?.clearPlanetSurface();
 if(state.world){try{const stageStates=Object.assign({},state.world.stageStates||{},{planet:"in-progress"});state.world=await WorldStorage.updateWorld(state.world.id,{currentStage:"planet",stageStates});}catch(error){console.error(error);}}
 updateTectonicUi(development);render();
}
async function exitPlanetDevelopment(){
 const development=state.development;if(!development)return;
 stopTectonicLoop();state.development=null;state.selected=null;
 state.renderer?.endPlanetDevelopment();
 try{
  if(state.world){const stageStates=Object.assign({},state.world.stageStates||{},{planet:development.completed?"complete":"ready"});state.world=await WorldStorage.updateWorld(state.world.id,{currentStage:"system",stageStates,planetSettings:development.settings});}
 }catch(error){console.error(error);toast(error.message||"Could not save stage transition.");}
 render();toast("Returned to the solar system.");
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
 $("reset-view").addEventListener("click",()=>{if(state.development)exitPlanetDevelopment();else state.renderer?.focusSun();});
 $("close-inspector").addEventListener("click",()=>{if(state.development)exitPlanetDevelopment();else state.renderer?.focusSun();});
 $("atmosphere-preview").addEventListener("change",event=>state.renderer?.setAtmospherePreview(event.target.checked));
 $("inspector").addEventListener("click",event=>{const button=event.target.closest("#make-primary");if(button)selectPrimaryPlanet(state.selected);});
 $("start-tectonics").addEventListener("click",()=>startTectonics().catch(error=>{console.error(error);toast(error.message||"Could not start tectonic simulation.");}));
 $("pause-tectonics").addEventListener("click",pauseTectonics);
 $("continue-tectonics").addEventListener("click",()=>continueTectonics().catch(error=>{console.error(error);toast(error.message||"Could not extend the simulation.");}));
 $("reset-tectonics").addEventListener("click",resetTectonics);
 $("exit-development").addEventListener("click",exitPlanetDevelopment);
 $("ocean-coverage").addEventListener("input",()=>{ $("ocean-coverage-value").textContent=$("ocean-coverage").value+"%";if(state.development)state.development.settings.oceanCoverage=Number($("ocean-coverage").value)/100; });
 $("atmosphere-pressure").addEventListener("input",()=>{const value=Number($("atmosphere-pressure").value);$("atmosphere-pressure-value").textContent=value.toFixed(2)+" bar";if(state.development){state.development.settings.pressureBar=value;state.renderer?.setPlanetAtmosphere({pressureBar:value});}});
 $("surface-temperature").addEventListener("input",()=>{const value=Number($("surface-temperature").value);$("surface-temperature-value").textContent=value+" K";if(state.development)state.development.settings.surfaceTemperatureK=value;});
 $("plate-count").addEventListener("change",()=>{if(state.development)state.development.settings.plateCount=Number($("plate-count").value);});
 $("tectonic-duration").addEventListener("change",()=>{if(state.development)state.development.settings.durationMyr=Number($("tectonic-duration").value);});
 $("simulation-speed").addEventListener("change",()=>{if(state.development)state.development.settings.speed=Number($("simulation-speed").value);});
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