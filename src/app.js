import { generatePlanet, reapplyTerrain as reapplyOrogenTerrain, recomputeClimate, decodeWorldCode, encodeWorldCode, cancelGeneration, restoreOrogenWorld, applyTectonicHeightmap } from "./orogen-services.js";
import { paintOrogenView, setFarmingTechniques } from "./orogen-display.js";
import { mountMapViewer } from "./map-viewer.js";
import * as SystemEditor from "./system-editor.js";
import { loadBiosphere } from "./biosphere-data.js";
import { hasPresentCivilizationSpecies } from "./biosphere-populations.js";
/* Application orchestration. Rendering, simulation, and persistence remain separate. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const state={world:null,system:null,selected:null,renderer:null,development:null,mapViewerActive:false,activeViewer:null,metaphysicsActive:true,editorHistory:null,projectLoading:false,projectLoadingProgress:0};
let worldLabelImageUrl=null;
let metaphysicsSaveTimer=null;
let metaphysicsSaveQueue=Promise.resolve();
const number=(value,digits=3)=>Number.isFinite(value)?Number(value).toLocaleString(undefined,{maximumFractionDigits:digits}):"—";
function formatSimulationTime(days){
 const value=Math.max(0,Number(days)||0);
 if(value<365.25)return"T+"+value.toFixed(value<10?2:1)+" d";
 const years=value/365.25;
 return"T+"+years.toFixed(years<10?2:1)+" yr";
}
function animationSpeedDaysPerSecond(){return Math.pow(10,Number($("animation-speed")?.value??-0.6));}
function updateAnimationSpeedLabel(){
 const output=$("animation-speed-value");if(!output)return;
 const speed=animationSpeedDaysPerSecond();
 output.textContent=(speed<1?speed.toFixed(2):speed<100?speed.toFixed(1):Math.round(speed).toLocaleString())+" days / sec";
}
function updateAnimationControls(){
 const button=$("animate-system"),speed=$("animation-speed"),rotation=$("object-rotation"),time=$("animation-time");
 if(!button)return;
 const available=Boolean(state.system)&&Boolean(state.renderer)&&!state.development,status=state.renderer?.animationStatus();
 button.disabled=!available;speed.disabled=!available;rotation.disabled=!available;
 const playing=Boolean(status?.playing);
 button.textContent=playing?"Pause":"Animate";button.setAttribute("aria-pressed",String(playing));
 if(rotation)rotation.checked=status?.objectRotation??true;
 if(time)time.textContent=formatSimulationTime(status?.elapsedDays||0);
 updateAnimationSpeedLabel();
}
let toastTimer;
function escapeHTML(value){return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));}
function toast(message){$("toast").textContent=message;$("toast").classList.remove("hidden");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.add("hidden"),2600);}
function updateProjectLoading(progress,message){
 if(!state.projectLoading)return;
 const value=Math.max(state.projectLoadingProgress,Math.max(0,Math.min(100,Number(progress)||0)));
 state.projectLoadingProgress=value;
 $("project-loading-status").textContent=message||"Restoring project…";
 $("project-loading-fill").style.width=value+"%";
 $("project-loading-progress").setAttribute("aria-valuenow",String(Math.round(value)));
 $("project-loading-percent").textContent=Math.round(value)+"%";
}
async function beginProjectLoading(message){
 const screen=$("project-loading-screen");
 state.projectLoading=true;state.projectLoadingProgress=0;
 screen.hidden=false;screen.setAttribute("aria-busy","true");
 updateProjectLoading(2,message||"Reading saved project…");
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
}
async function finishProjectLoading(success=true){
 if(!state.projectLoading)return;
 if(success)updateProjectLoading(100,"Project ready.");
 else $("project-loading-status").textContent="Loading could not be completed. Returning to the previous view…";
 state.projectLoading=false;
 $("project-loading-screen").setAttribute("aria-busy","false");
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 $("project-loading-screen").hidden=true;
}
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
function readMetaphysicsImageSettings(){
 return{
  prompt:$("world-label-image-prompt").value,
  negativePrompt:$("world-label-negative-prompt").value,
  resolution:$("world-label-resolution").value,
  guidance:$("world-label-guidance").value,
  seed:$("world-label-seed").value
 };
}
Math.clamp=(val,min,max)=>Math.min(Math.max(val,min),max);
window.wait=t=>new Promise(r=>setTimeout(r,t));
function restoreMetaphysicsImageSettings(world){
 const settings=world?.metaphysicsImageSettings||{};
 $("world-label-image-prompt").value=String(settings.prompt??"");
 $("world-label-negative-prompt").value=String(settings.negativePrompt??"");
 $("world-label-resolution").value=["512","712"].includes(String(settings.resolution))?String(settings.resolution):"512";
 $("world-label-guidance").value=String(Math.clamp(Math.floor(Number(settings.guidance??7)),Number($("world-label-guidance").min),Number($("world-label-guidance").max)));
 $("world-label-seed").value=settings.seed==null?"":String(settings.seed);
}
async function prepareWorld(){
 const name=$("project-name").value.trim()||"Untitled world",seed=$("seed").value.trim()||"world-001";
 const changes={name,seed,metaphysics:$("metaphysics-description").value,metaphysicsImageSettings:readMetaphysicsImageSettings()};
 state.world=state.world?await WorldStorage.updateWorld(state.world.id,changes):await WorldStorage.createWorld(changes);
 return state.world;
}
function scheduleMetaphysicsSave(){
 if(!state.metaphysicsActive)return;
 if(metaphysicsSaveTimer!==null)clearTimeout(metaphysicsSaveTimer);
 $("metaphysics-save-status").textContent="Unsaved changes…";
 metaphysicsSaveTimer=setTimeout(()=>{
  metaphysicsSaveTimer=null;
  saveMetaphysicsDraft().catch(error=>{
   console.error(error);
   $("metaphysics-save-status").textContent="Save failed: "+(error.message||"unknown error");
   toast(error.message||"Could not save metaphysics.");
  });
 },500);
}
function saveMetaphysicsDraft(){
 if(metaphysicsSaveTimer!==null){clearTimeout(metaphysicsSaveTimer);metaphysicsSaveTimer=null;}
 const previous=metaphysicsSaveQueue.catch(()=>{});
 const operation=previous.then(async()=>{
  const world=await prepareWorld();
  await refreshList();
  header();
  $("metaphysics-save-status").textContent="All changes saved to this project.";
  return world;
 });
 metaphysicsSaveQueue=operation;
 return operation;
}
async function flushMetaphysicsSave(){
 if(metaphysicsSaveTimer!==null)return saveMetaphysicsDraft();
 return metaphysicsSaveQueue;
}
function setWorldLabelImage(blob,name){
 const image=$("world-label-image"),empty=$("world-label-empty");
 if(worldLabelImageUrl){URL.revokeObjectURL(worldLabelImageUrl);worldLabelImageUrl=null;}
 if(!blob){image.removeAttribute("src");image.hidden=true;empty.hidden=false;return;}
 worldLabelImageUrl=URL.createObjectURL(blob);
 image.src=worldLabelImageUrl;image.alt=name?"World label image for "+name:"World label image";
 image.hidden=false;empty.hidden=true;
}
async function restoreWorldLabelImage(world){
 const assets=await WorldStorage.listAssets(world.id);
 const asset=assets.find(item=>item.id===world.labelImageAssetId&&item.kind==="world-label-image");
 setWorldLabelImage(asset?.blob||null,world.name);
 $("world-label-status").textContent=asset?"Saved world label image loaded.":"No world label image saved.";
}
async function makeSquareImageBlob(blob){
 if(!blob||!String(blob.type||"").startsWith("image/"))throw new Error("The selected file is not a supported image.");
 const bitmap=await createImageBitmap(blob);
 try{
  const side=Math.min(bitmap.width,bitmap.height),sourceX=Math.floor((bitmap.width-side)/2),sourceY=Math.floor((bitmap.height-side)/2);
  const canvas=document.createElement("canvas");canvas.width=side;canvas.height=side;
  const context=canvas.getContext("2d");
  if(!context)throw new Error("Could not prepare the square world label image.");
  context.drawImage(bitmap,sourceX,sourceY,side,side,0,0,side,side);
  return await canvasToImageBlob(canvas);
 }finally{bitmap.close?.();}
}
async function saveWorldLabelImage(blob,fileName){
 await flushMetaphysicsSave();
 if(!blob||!String(blob.type||"").startsWith("image/"))throw new Error("The selected file is not a supported image.");
 if(blob.size>12*1024*1024)throw new Error("World label images must be 12 MB or smaller.");
 blob=await makeSquareImageBlob(blob);
 const world=await prepareWorld(),previousAssetId=world.labelImageAssetId;
 const asset=await WorldStorage.saveAsset(world.id,"world-label-image",fileName||"World label image",blob);
 try{
  state.world=await WorldStorage.updateWorld(world.id,{labelImageAssetId:asset.id});
 }catch(error){
  await WorldStorage.deleteAsset(asset.id);
  throw error;
 }
 setWorldLabelImage(blob,state.world.name);
 let cleanupWarning="";
 if(previousAssetId){
  try{await WorldStorage.deleteAsset(previousAssetId);}
  catch(error){console.error(error);cleanupWarning=" The previous image could not be removed from storage.";}
 }
 await refreshList();
 $("world-label-status").textContent="World label image saved."+cleanupWarning;
}
function canvasToImageBlob(canvas){
 return new Promise((resolve,reject)=>{
  if(canvas&&typeof canvas.convertToBlob==="function"){canvas.convertToBlob({type:"image/png"}).then(resolve,reject);return;}
  if(!canvas||typeof canvas.toBlob!=="function"){reject(new Error("The image generator returned an unsupported canvas."));return;}
  canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not read the generated image canvas.")),"image/png");
 });
}
async function generateWorldLabel(){
 const button=$("generate-world-label"),status=$("world-label-status"),iframeArea=$("world-label-iframe"),seedField=$("world-label-seed");
 button.disabled=true;iframeArea.replaceChildren();iframeArea.hidden=true;status.textContent="Preparing image generation…";
 try{
  await saveMetaphysicsDraft();
  const prompt=$("world-label-image-prompt").value.trim();
  if(!prompt)throw new Error("Enter an image prompt before generating the world label.");
  const negativePrompt=$("world-label-negative-prompt").value.trim();
  const size=Number($("world-label-resolution").value);
  const guidanceField=$("world-label-guidance");
  const guidance=Math.clamp(Math.floor(Number(guidanceField.value)),Number(guidanceField.min),Number(guidanceField.max));
  const guidanceChanged=guidanceField.value!==String(guidance);
  const seedText=seedField.value.trim();
  const seed=seedText===""?crypto.getRandomValues(new Uint32Array(1))[0]:Number(seedText);
  if(![512,712].includes(size))throw new Error("Choose a 512×512 or 712×712 image.");
  if(!Number.isSafeInteger(seed)||seed<0)throw new Error("Seed must be a non-negative whole number.");
  guidanceField.value=String(guidance);
  seedField.value=String(seed);
  if(seedText===""||guidanceChanged)await saveMetaphysicsDraft();
  const options={prompt,negativePrompt,resolution:size+"x"+size,width:size,height:size,guidanceScale:guidance,seed};
  const pendingTask=window.generateImage(options);
  if(!pendingTask||typeof pendingTask.then!=="function")throw new Error("Image generation did not return a task. Check that the image-generation plugin is imported.");
  if(typeof pendingTask.iframeHtml==="string"&&pendingTask.iframeHtml){
   iframeArea.innerHTML=pendingTask.iframeHtml;
   iframeArea.hidden=false;
  }
  status.textContent="Generating "+size+"×"+size+" world label image…";
  const generated=await pendingTask;
  let blob=null;
  if(generated?.canvas)blob=await canvasToImageBlob(generated.canvas);
  else if(typeof generated?.dataUrl==="string"){
   const response=await fetch(generated.dataUrl);
   if(!response.ok)throw new Error("Could not retrieve the generated image.");
   blob=await response.blob();
  }
  if(!blob||!String(blob.type||"").startsWith("image/"))throw new Error("The image generator finished without returning a usable image.");
  blob=await makeSquareImageBlob(blob);
  setWorldLabelImage(blob,$("project-name").value.trim());
  status.textContent="Image generated. Saving to this world…";
  await saveWorldLabelImage(blob,"World label image");
 }finally{
  button.disabled=false;
  iframeArea.replaceChildren();iframeArea.hidden=true;
 }
}
async function elaborateMetaphysics(){
 const button=$("elaborate-metaphysics"),input=$("metaphysics-description"),status=$("metaphysics-ai-status"),output=$("metaphysics-ai-output");
 const startingText=input.value.trim();
 if(!startingText)throw new Error("Write a starting metaphysics description before asking the AI to elaborate it.");
 button.disabled=true;output.hidden=true;output.textContent="";status.textContent="Elaborating your metaphysics…";
 let callbackText="";
 try{
  const result=await window.generateText({
   instruction:"Elaborate the supplied metaphysics description into a clearer, more developed account of how this fictional world's reality works. Preserve the author's existing claims, concepts, constraints, terminology, and intent. Do not contradict the source or silently settle questions it leaves open. Develop implications that follow from the source, and distinguish any genuinely unresolved questions rather than inventing arbitrary rules. Return only the revised metaphysics description.",
   startWith:startingText,
   stopSequences:[],
   hideStartWith:false,
   endButtons:"none",
   onStart(data){if(typeof data==="string")callbackText=data;else if(typeof data?.text==="string")callbackText=data.text;},
   onChunk(data){status.textContent="Generating elaboration…";if(typeof data==="string")callbackText+=data;else if(typeof data?.text==="string")callbackText=data.text;},
   render(data){
    if(typeof data==="string"){callbackText=data;return data;}
    if(typeof data?.text==="string"){callbackText=data.text;return data.text;}
    return "";
   },
   onFinish(data){
    callbackText=typeof data==="string"?data:typeof data?.text==="string"?data.text:typeof data?.generatedText==="string"?data.generatedText:callbackText;
   }
  });
  const returnedText=typeof result==="string"?result:typeof result?.text==="string"?result.text:typeof result?.generatedText==="string"?result.generatedText:"";
  const expanded=(returnedText||callbackText).trim();
  if(!expanded||expanded===startingText)throw new Error("The text generator did not return an expanded description.");
  input.value=expanded;
  await saveMetaphysicsDraft();
  status.textContent="Metaphysics elaborated and saved. Review or edit the result before continuing.";
 }finally{
  button.disabled=false;
 }
}
async function continueToSolarSystem(){
 const button=$("continue-to-system");
 button.disabled=true;button.textContent="Saving…";
 try{
  await flushMetaphysicsSave();
  const world=await prepareWorld();
  const stageStates=Object.assign({},world.stageStates||{},{metaphysics:"complete"});
  state.world=await WorldStorage.updateWorld(world.id,{currentStage:"system",stageStates});
  state.metaphysicsActive=false;
  render();await refreshList();
  toast("Metaphysics saved. Continue by generating your solar system.");
 }catch(error){console.error(error);toast(error.message||"Could not save metaphysics.");}
 finally{button.disabled=false;button.textContent="Continue to Solar System";}
}
async function returnToMetaphysics(){
 const button=$("back-to-metaphysics");
 if(state.metaphysicsActive||state.development||state.mapViewerActive||!state.world)return;
 button.disabled=true;
 try{
  const world=await prepareWorld();
  const stageStates=Object.assign({},world.stageStates||{},{metaphysics:"complete"});
  state.world=await WorldStorage.updateWorld(world.id,{currentStage:"metaphysics",stageStates});
  if(state.renderer?.animationStatus().playing){
   state.renderer.setAnimationPlaying(false);
   updateAnimationControls();
  }
  state.metaphysicsActive=true;
  render();await refreshList();
  toast("Returned to metaphysics. Your solar system is preserved.");
 }catch(error){console.error(error);toast(error.message||"Could not return to metaphysics.");}
 finally{button.disabled=false;}
}
async function generate(){
 const button=$("generate");button.disabled=true;button.textContent="Generating…";
 try{
  const world=await prepareWorld();
  const controlValue=(id,fallback)=>$(id)?.value??fallback;
  const system=WorldSimulation.generateSystem({seed:controlValue("seed","world-001").trim()||"world-001",starClass:controlValue("star-class","random"),planetCount:Number(controlValue("planet-count",15)),ageGyr:Number(controlValue("age",4.6)),centralMode:controlValue("central-system-mode","random"),blackHoleMassSolar:Number(controlValue("black-hole-mass",8)),blackHoleSpin:Number(controlValue("black-hole-spin",0.7)),accessoryStars:[controlValue("accessory-star-one","none"),controlValue("accessory-star-two","none")],habitableWorldCount:Number(controlValue("habitable-world-count",1)),habitableMoonEnabled:Boolean($("habitable-moon-possibility")?.checked)});
  stopTectonicLoop();state.development=null;
  state.world=await WorldStorage.updateWorld(world.id,{primaryPlanetId:null,currentStage:"system",stageStates:Object.assign({},world.stageStates,{planet:"locked",resources:"locked",biosphere:"locked",civilization:"locked",history:"locked"})});
  await WorldStorage.saveCheckpoint(world.id,"system",system);
  state.world=await WorldStorage.getWorld(world.id);state.system=system;state.selected=null;state.editorHistory=null;
  await WorldStorage.setSetting("lastOpenedWorldId",world.id);
  state.renderer?.setSystem(system);$("setup-dropdown").open=false;
  render();await refreshList();toast("System generated and checkpoint saved.");
 }catch(error){console.error(error);toast(error.message||"Generation failed.");}
 finally{button.disabled=false;button.textContent="Generate system";}
}

function selectedHabitabilityInfo(key){
 const found=SystemEditor.findSystemObject(state.system,state.selected);
 return found?.body?.surfaceHabitability?.properties?.[key]||null;
}
function selectedHabitabilityTitle(key){
 const info=selectedHabitabilityInfo(key);
 if(key==="surfaceHabitability"){
  const found=SystemEditor.findSystemObject(state.system,state.selected);
  const assessment=found?.body?.surfaceHabitability;
  return assessment?.habitable?"All essential Earth-like surface checks pass.":(assessment?.reasons||[]).join(" ");
 }
 return info?.reason||"";
}
function property(label,value,key=null){
 const info=key?selectedHabitabilityInfo(key):null;
 const classes=info?.suitable?"habitability-good":"";
 const title=key?selectedHabitabilityTitle(key):"";
 return'<div class="property '+classes+'"'+(title?' title="'+escapeHTML(title)+'"':'')+'><span>'+escapeHTML(label)+'</span><span>'+escapeHTML(value)+'</span></div>';
}
function editableProperty(label,display,key,value,options={}){
 const issues=(state.validationIssues||[]).filter(item=>item.objectId===state.selected&&item.property===key);
 const stabilityIssues=issues.filter(item=>item.category==="stability");
 const severity=stabilityIssues.some(item=>item.severity==="error")?"invalid":stabilityIssues.some(item=>item.severity==="warning")?"questionable":"";
 const info=selectedHabitabilityInfo(key),habitabilityClass=info?.suitable?"habitability-good":"";
 const title=[issues.map(item=>item.message).join(" "),selectedHabitabilityTitle(key),"Click to edit"].filter(Boolean).join(" ");
 return'<div class="property editable-property '+severity+' '+habitabilityClass+'"><span>'+escapeHTML(label)+'</span><button type="button" class="property-value" data-edit-key="'+escapeHTML(key)+'" data-edit-type="'+escapeHTML(options.type||"number")+'" data-edit-value="'+escapeHTML(value)+'" data-edit-step="'+escapeHTML(options.step||"any")+'" data-edit-min="'+escapeHTML(options.min==null?"":options.min)+'" title="'+escapeHTML(title)+'">'+escapeHTML(display)+'</button></div>';
}
function editableChoiceProperty(label,display,key,value,choices){
 const issues=(state.validationIssues||[]).filter(item=>item.objectId===state.selected&&item.property===key);
 const stabilityIssues=issues.filter(item=>item.category==="stability");
 const severity=stabilityIssues.some(item=>item.severity==="error")?"invalid":stabilityIssues.some(item=>item.severity==="warning")?"questionable":"";
 const title=issues.map(item=>item.message).join(" ")||"Click to choose";
 const options=JSON.stringify(choices||[]);
 return'<div class="property editable-property '+severity+'"><span>'+escapeHTML(label)+'</span><button type="button" class="property-value" data-edit-choice-key="'+escapeHTML(key)+'" data-edit-choice-value="'+escapeHTML(value)+'" data-edit-choice-options="'+escapeHTML(options)+'" title="'+escapeHTML(title)+'">'+escapeHTML(display)+'</button></div>';
}
function beginInlineChoiceEdit(button){
 const select=document.createElement("select"),key=button.dataset.editChoiceKey,id=state.selected;
 select.className="property-edit-input";
 let choices=[];
 try{choices=JSON.parse(button.dataset.editChoiceOptions||"[]");}catch(error){choices=[];}
 for(const choice of choices){const option=document.createElement("option");option.value=choice.value;option.textContent=choice.label;select.append(option);}
 if(!choices.some(choice=>String(choice.value)===button.dataset.editChoiceValue)){
  const option=document.createElement("option");option.value=button.dataset.editChoiceValue;option.textContent=button.dataset.editChoiceValue;select.prepend(option);
 }
 select.value=button.dataset.editChoiceValue;
 let finished=false;
 const finish=async save=>{
  if(finished)return;finished=true;
  if(save&&select.value!==button.dataset.editChoiceValue)await applySystemPropertyEdit(id,key,select.value);
  else renderInspector();
 };
 select.addEventListener("change",()=>finish(true));
 select.addEventListener("keydown",event=>{if(event.key==="Escape"){event.preventDefault();finish(false);}});
 select.addEventListener("blur",()=>finish(false));
 button.replaceWith(select);select.focus();
}
function editableToggleProperty(label,display,key,value){
 const issues=(state.validationIssues||[]).filter(item=>item.objectId===state.selected&&item.property===key);
 const stabilityIssues=issues.filter(item=>item.category==="stability");
 const severity=stabilityIssues.some(item=>item.severity==="error")?"invalid":stabilityIssues.some(item=>item.severity==="warning")?"questionable":"";
 const title=issues.map(item=>item.message).join(" ")||"Click to toggle";
 return'<div class="property editable-property '+severity+'"><span>'+escapeHTML(label)+'</span><button type="button" class="property-value" data-edit-toggle-key="'+escapeHTML(key)+'" data-edit-toggle-value="'+(value?"true":"false")+'" title="'+escapeHTML(title)+'">'+escapeHTML(display)+'</button></div>';
}
function editorActions(kind,body){
 let actions='';
 if(kind==="star"&&SystemEditor.canAddPlanetAroundStar(state.system,body.id))actions+='<button type="button" data-editor-action="add-planet">+ Planet</button>';
 if(kind==="planet")actions+='<button type="button" data-editor-action="add-planet">+ Planet</button><button type="button" data-editor-action="add-moon">+ Moon</button><button type="button" data-editor-action="'+(body.rings?"remove-rings":"add-rings")+'">'+(body.rings?"− Rings":"+ Ring")+'</button><button type="button" class="danger" data-editor-action="remove-object">Remove</button>';
 if(kind==="moon")actions+='<button type="button" class="danger" data-editor-action="remove-object">Remove moon</button>';
 return actions?'<div class="system-editor-actions">'+actions+'</div>':'';
}


function beginInlinePropertyEdit(button){
 const input=document.createElement("input"),key=button.dataset.editKey,id=state.selected;
 input.type=button.dataset.editType||"number";input.className="property-edit-input";
 if(input.type==="number"){input.step=button.dataset.editStep||"any";if(button.dataset.editMin!=="")input.min=button.dataset.editMin;}
 input.value=button.dataset.editValue;
 input.setAttribute("aria-label","Edit "+(button.parentElement?.querySelector("span")?.textContent||"property"));
 let finished=false;
 const finish=async save=>{
  if(finished)return;finished=true;
  if(save&&input.value.trim()&&(input.type==="text"||Number.isFinite(Number(input.value))))await applySystemPropertyEdit(id,key,input.type==="text"?input.value:Number(input.value));
  else renderInspector();
 };
 input.addEventListener("keydown",event=>{
  if(event.key==="Enter"){event.preventDefault();finish(true);}
  else if(event.key==="Escape"){event.preventDefault();finish(false);}
 });
 input.addEventListener("blur",()=>finish(true));
 button.replaceWith(input);input.focus();input.select();
}
function systemEditHistory(){
 const key=(state.world?.id||"memory")+"|"+String(state.system?.seed||"");
 if(!state.editorHistory||state.editorHistory.key!==key)state.editorHistory={key,undo:[],redo:[]};
 return state.editorHistory;
}
function captureSystemEditSnapshot(){
 return{
  data:JSON.stringify(state.system),
  selected:state.selected,
  worldMeta:state.world?{
   primaryPlanetId:state.world.primaryPlanetId??null,
   currentStage:state.world.currentStage||"system",
   stageStates:JSON.parse(JSON.stringify(state.world.stageStates||{})),
   planetStates:JSON.parse(JSON.stringify(state.world.planetStates||{})),
   tectonicHistory:state.world.tectonicHistory?JSON.parse(JSON.stringify(state.world.tectonicHistory)):null
  }:null
 };
}
function recordSystemEdit(snapshot){
 const history=systemEditHistory();
 history.undo.push(snapshot);
 if(history.undo.length>20)history.undo.shift();
 history.redo=[];
}
async function restoreSystemEditSnapshot(snapshot){
 state.system=JSON.parse(snapshot.data);
 const found=SystemEditor.findSystemObject(state.system,snapshot.selected);
 state.selected=found?snapshot.selected:null;
 if(state.world&&snapshot.worldMeta){
  state.world=await WorldStorage.updateWorld(state.world.id,{
   primaryPlanetId:snapshot.worldMeta.primaryPlanetId,
   currentStage:snapshot.worldMeta.currentStage,
   stageStates:snapshot.worldMeta.stageStates,
   planetStates:snapshot.worldMeta.planetStates,
   tectonicHistory:snapshot.worldMeta.tectonicHistory
  });
 }
 await refreshEditedSystem(state.selected);
}
async function undoSystemEdit(){
 const history=systemEditHistory();
 if(!history.undo.length)return;
 const current=captureSystemEditSnapshot(),previous=history.undo.pop();
 history.redo.push(current);
 await restoreSystemEditSnapshot(previous);
}
async function redoSystemEdit(){
 const history=systemEditHistory();
 if(!history.redo.length)return;
 const current=captureSystemEditSnapshot(),next=history.redo.pop();
 history.undo.push(current);
 await restoreSystemEditSnapshot(next);
}
async function invalidatePrimaryWorldDevelopmentForEdit(id,key){
 if(!state.world?.primaryPlanetId||key==="name")return;
 const primary=SystemEditor.findSystemObject(state.system,state.world.primaryPlanetId);
 if(!primary)return;
 const hostBody=primary.kind==="moon"?primary.parent:primary.body;
 const affectsPrimary=id===primary.body.id||
  (primary.kind==="moon"&&id===primary.parent?.id)||
  (hostBody?.hostStarId&&id===hostBody.hostStarId);
 if(!affectsPrimary)return;
 const stageStates=Object.assign({},state.world.stageStates||{},{
  planet:"locked",resources:"locked",biosphere:"locked",civilization:"locked",history:"locked"
 });
 const planetStates=Object.assign({},state.world.planetStates||{});
 planetStates[state.world.primaryPlanetId]=Object.assign({},planetStates[state.world.primaryPlanetId]||{},{tectonicHistory:null});
 state.world=await WorldStorage.updateWorld(state.world.id,{
  currentStage:"system",stageStates,planetStates,tectonicHistory:null
 });
}
async function applySystemPropertyEdit(id,key,value){
 const before=captureSystemEditSnapshot();
 try{
  SystemEditor.updateProperty(state.system,id,key,value);
  recordSystemEdit(before);
  await invalidatePrimaryWorldDevelopmentForEdit(id,key);
  await refreshEditedSystem(id);
 }catch(error){renderInspector();toast(error.message||"Property could not be changed.");}
}
async function refreshEditedSystem(selectedId){
 const previousSelection=state.selected;
 state.selected=selectedId||null;
 if(state.renderer&&state.system){
  if(typeof state.renderer.updateSystem==="function")state.renderer.updateSystem(state.system);
  else state.renderer.setSystem(state.system);
  const selected=SystemEditor.findSystemObject(state.system,state.selected);
  if(state.selected!==previousSelection){
   if(selected?.kind==="star")state.renderer.focusStar(selected.body.id);
   else if(selected)state.renderer.focusPlanet(selected.body.id);
   else state.renderer.focusSun();
  }
 }
 if(state.world)try{await WorldStorage.saveSystemDraft(state.world.id,state.system);await refreshList();}
 catch(error){console.error(error);toast("The edit is active but could not be saved: "+(error.message||"storage error"));}
 render();
}
async function performSystemEditorAction(action){
 const systemAction=action==="add-circumsystem-planet";
 const found=systemAction?null:SystemEditor.findSystemObject(state.system,state.selected);
 if(!systemAction&&!found)return;
 const before=captureSystemEditSnapshot();
 let historyRecorded=false;
 try{
  let nextId=state.selected;
  if(systemAction)nextId=SystemEditor.createPlanet(state.system,"__circumsystem__").id;
  else if(action==="add-planet")nextId=SystemEditor.createPlanet(state.system,state.selected).id;
  else if(action==="add-moon")nextId=SystemEditor.createMoon(state.system,state.selected).id;
  else if(action==="add-rings")SystemEditor.createRingSystem(state.system,state.selected);
  else if(action==="remove-rings"){
   if(!window.confirm("Remove the ring system around this planet?"))return;
   SystemEditor.removeRingSystem(state.system,state.selected);
  }else if(action==="remove-object"){
   const name=found.body.name||found.kind;
   const extra=found.kind==="planet"&&(found.body.moons||[]).length?" Its moons will also be removed.":"";
   const pair=found.kind==="planet"&&found.body.mutualBinary?" Its mutual-binary companion will also be removed.":"";
   if(!window.confirm('Remove "'+name+'" from this system?'+extra+pair))return;
   const removed=SystemEditor.removeObject(state.system,state.selected);
   recordSystemEdit(before);historyRecorded=true;
   if(state.world?.primaryPlanetId&&removed.includes(state.world.primaryPlanetId)){
    const stageStates=Object.assign({},state.world.stageStates,{planet:"locked",resources:"locked",biosphere:"locked",civilization:"locked",history:"locked"});
    state.world=await WorldStorage.updateWorld(state.world.id,{primaryPlanetId:null,currentStage:"system",stageStates});
   }
   nextId=found.parent?.id||(found.kind==="planet"?(found.body.hostStarId||state.system.stars[0]?.id||null):null);
  }else return;
  if(!historyRecorded)recordSystemEdit(before);
  if(action==="add-rings"||action==="remove-rings")await invalidatePrimaryWorldDevelopmentForEdit(state.selected,"rings");
  await refreshEditedSystem(nextId);
 }catch(error){console.error(error);toast(error.message||"System object could not be changed.");}
}
const ATMOSPHERIC_GAS_CATALOG=[
 ["nitrogen","Nitrogen (N₂)"],["oxygen","Oxygen (O₂)"],["argon","Argon (Ar)"],
 ["carbonDioxide","Carbon dioxide (CO₂)"],["carbonMonoxide","Carbon monoxide (CO)"],
 ["waterVapor","Water vapor (H₂O)"],["methane","Methane (CH₄)"],
 ["hydrogen","Hydrogen (H₂)"],["helium","Helium (He)"],["neon","Neon (Ne)"],
 ["sulfurDioxide","Sulfur dioxide (SO₂)"],["ammonia","Ammonia (NH₃)"],
 ["hydrogenSulfide","Hydrogen sulfide (H₂S)"],["ozone","Ozone (O₃)"],
 ["sodium","Sodium vapor (Na)"],["potassium","Potassium vapor (K)"],
 ["siliconMonoxide","Silicon monoxide (SiO)"],["sulfuricAcidVapor","Sulfuric acid vapor (H₂SO₄)"],
 ["phosphine","Phosphine (PH₃)"],["chlorine","Chlorine (Cl₂)"],
 ["krypton","Krypton (Kr)"],["xenon","Xenon (Xe)"],["otherVolatiles","Other volatiles"]
];
const ATMOSPHERIC_GAS_LABELS=Object.fromEntries(ATMOSPHERIC_GAS_CATALOG);
function formatGasMixture(composition,separator=", "){
 return Object.entries(composition||{}).filter(([,fraction])=>Number.isFinite(Number(fraction))&&Number(fraction)>0).map(([gas,fraction])=>{
  const percent=Number(fraction)*100,digits=percent<0.01?4:percent<0.1?3:percent<1?2:1;
  return(ATMOSPHERIC_GAS_LABELS[gas]||gas)+" "+number(percent,digits)+"%";
 }).join(separator);
}
function findSystemBody(id){
 if(!state.system||!id)return null;
 for(const planet of state.system.planets){
  if(planet.id===id)return{body:planet,parent:null};
  const moon=(planet.moons||[]).find(item=>item.id===id);
  if(moon)return{body:moon,parent:planet};
 }
 return null;
}
function refreshSystemHabitabilityAssessments(){
 if(!state.system)return;
 for(const planet of state.system.planets||[]){
  planet.surfaceHabitability=SystemEditor.assessSurfaceHabitability(planet,null);
  for(const moon of planet.moons||[])moon.surfaceHabitability=SystemEditor.assessSurfaceHabitability(moon,planet);
 }
}
function findHabitableWorld(id){
 const found=findSystemBody(id);
 return found&&found.body.isHabitableCandidate?found.body:null;
}

function renderHierarchy(){
 const panel=$("hierarchy-dropdown"),root=$("system-hierarchy"),count=$("hierarchy-count");
 if(!panel||!root)return;
 if(!state.system||state.development){panel.classList.add("hidden");root.replaceChildren();if(count)count.textContent="";return;}
 panel.classList.remove("hidden");
 const planets=state.system.planets||[],stars=state.system.stars||[];
 if(count)count.textContent=stars.length+"★ · "+planets.length+" planets · "+planets.reduce((n,p)=>n+(p.moons||[]).length,0)+" moons";
 const issues=state.validationIssues||[];
 const renderItem=(body,kind,depth,actions=[])=>{
  const objectIssues=issues.filter(issue=>issue.objectId===body.id);
  const stabilityIssues=objectIssues.filter(issue=>issue.category==="stability");
  const invalid=stabilityIssues.some(issue=>issue.severity==="error");
  const questionable=stabilityIssues.some(issue=>issue.severity==="warning");
  const selected=state.selected===body.id;
  const issueTitle=objectIssues.map(issue=>issue.message).join(" ");
  const label=kind==="star"?(body.isBlackHole?"Black hole":body.name||"Star"):kind==="moon"?(body.name||"Moon"):(body.name||"Planet");
  const icon=kind==="star"?"★":kind==="moon"?"◦":"●";
  return'<div class="hierarchy-row depth-'+depth+(selected?" selected":"")+(body.surfaceHabitability?.habitable?" habitable":"")+(invalid?" invalid":questionable?" questionable":"")+'" data-hierarchy-id="'+escapeHTML(body.id)+'" data-hierarchy-kind="'+kind+'" title="'+escapeHTML(issueTitle)+'">'+
   '<button type="button" class="hierarchy-select" data-hierarchy-select title="'+escapeHTML(label)+'"><span class="hierarchy-glyph">'+icon+'</span><span class="hierarchy-name">'+escapeHTML(label)+'</span></button>'+
   actions.map(action=>'<button type="button" class="hierarchy-action '+(action.name==="remove-object"?"danger":"")+'" data-hierarchy-action="'+action.name+'" title="'+escapeHTML(action.title)+'">'+action.symbol+'</button>').join("")+
   '</div>';
 };
 let html="";
 const used=new Set();
 for(const star of stars){
  const canAdd=SystemEditor.canAddPlanetAroundStar(state.system,star.id);
  html+=renderItem(star,"star",0,canAdd?[{name:"add-planet",symbol:"+",title:"Add a planet around this star"}]:[]);
  let hosted=planets.filter(planet=>planet.hostStarId===star.id);
  if(stars.length===1)hosted=planets.filter(planet=>!planet.hostStarId);
  for(const planet of hosted){
   used.add(planet.id);
   html+=renderItem(planet,"planet",1,[{name:"add-moon",symbol:"+",title:"Add a moon"},{name:planet.rings?"remove-rings":"add-rings",symbol:planet.rings?"◌":"◎",title:planet.rings?"Remove ring system":"Add ring system"},{name:"remove-object",symbol:"×",title:"Remove planet"}]);
   for(const moon of planet.moons||[])html+=renderItem(moon,"moon",2,[{name:"remove-object",symbol:"×",title:"Remove moon"}]);
  }
 }
 const unassigned=planets.filter(planet=>!used.has(planet.id));
 if(unassigned.length||stars.length>1){
  html+='<div class="hierarchy-group-label hierarchy-group-action-row"><span>Circumsystem / barycentric</span><button type="button" class="hierarchy-action" data-hierarchy-id="__circumsystem__" data-hierarchy-kind="system" data-hierarchy-action="add-circumsystem-planet" title="Add a planet around the system barycentre">+</button></div>';
  for(const planet of unassigned){
   html+=renderItem(planet,"planet",1,[{name:"add-planet",symbol:"+",title:"Add another planet in this orbital domain"},{name:"add-moon",symbol:"＋",title:"Add a moon"},{name:planet.rings?"remove-rings":"add-rings",symbol:planet.rings?"◌":"◎",title:planet.rings?"Remove ring system":"Add ring system"},{name:"remove-object",symbol:"×",title:"Remove planet"}]);
   for(const moon of planet.moons||[])html+=renderItem(moon,"moon",2,[{name:"remove-object",symbol:"×",title:"Remove moon"}]);
  }
 }
 const history=systemEditHistory();
 const historyToolbar='<div class="hierarchy-toolbar"><button type="button" data-system-history="undo" title="Undo" '+(history.undo.length?"":"disabled")+' aria-label="Undo">↶</button><button type="button" data-system-history="redo" title="Redo" '+(history.redo.length?"":"disabled")+' aria-label="Redo">↷</button><span>UNDO / REDO</span></div>';
 root.innerHTML=historyToolbar+(html||'<div class="hierarchy-empty">No system objects.</div>');
}
function renderInspector(){
 refreshSystemHabitabilityAssessments();
 state.validationIssues=SystemEditor.validateSystem(state.system);
 const planet=state.system&&state.system.planets.find(body=>body.id===state.selected);
 let moon=null,parentPlanet=null;
 if(!planet&&state.system)for(const parent of state.system.planets){const found=(parent.moons||[]).find(body=>body.id===state.selected);if(found){moon=found;parentPlanet=parent;break;}}
 const star=state.system?.stars?.find(item=>item.id===state.selected),body=planet||moon,panel=$("planet-info");
 $("scene-workspace").classList.toggle("has-selection",Boolean(body||star));
 if(state.development||(!body&&!star)){panel.classList.add("hidden");return;}
 if(star){
  if(star.isBlackHole){
   $("inspector-kind").textContent="SELECTED BLACK HOLE · "+star.id.toUpperCase();
   $("inspector-title").textContent=star.name||"Stellar-mass black hole";
   $("inspector-subtitle").textContent=number(star.massSolar,2)+" M☉ · event horizon";
   $("inspector").innerHTML=editorActions("star",star)+'<section class="info-section"><h3>Black hole properties</h3>'+editableProperty("Name",star.name,"name",star.name,{type:"text"})+editableProperty("Mass",number(star.massSolar,3)+" M☉","massSolar",star.massSolar,{min:"0.000001"})+editableProperty("Spin",number(star.spinDimensionless||0,3),"spinDimensionless",star.spinDimensionless||0,{min:"-0.998",step:"0.001"})+property("Schwarzschild radius",number(star.radiusM/1000,2)+" km")+property("ISCO",number((state.system.blackHole?.iscoRadiusM||star.radiusM*3)/1000,2)+" km")+property("Accretion disk",number((state.system.blackHole?.accretionDisk?.innerRadiusM||star.radiusM*3)/1000,2)+"–"+number((state.system.blackHole?.accretionDisk?.outerRadiusM||star.radiusM*28)/1000,2)+" km")+property("Feeding state",state.system.blackHole?.feedingState||"dormant")+property("Accretion rate",number(state.system.blackHole?.accretionRateSolarPerYear||0,10)+" M☉/yr")+property("Eddington ratio",number(state.system.blackHole?.eddingtonRatio||0,4))+property("Donor",state.system.binary?.massTransfer?.donorType||"None")+property("Estimated donor phase",state.system.binary?.massTransfer?.expectedDurationYears?number(state.system.binary.massTransfer.expectedDurationYears/1e6,2)+" Myr":"—")+property("Lensing","Schwarzschild geodesics; Kerr spin affects disk ISCO")+'</section><button class="secondary-button" id="focus-barycenter" type="button">Zoom out to full system barycenter</button>';
  }else{
   $("inspector-kind").textContent="SELECTED STAR · "+star.id.toUpperCase();
   $("inspector-title").textContent=star.name;
   $("inspector-subtitle").textContent=(star.spectralType||star.stellarClass||"Star")+" · "+number(star.massSolar,3)+" M☉";
   $("inspector").innerHTML=editorActions("star",star)+'<section class="info-section"><h3>Stellar properties</h3>'+editableProperty("Name",star.name,"name",star.name,{type:"text"})+property("Spectral class",star.spectralType||"Unknown")+property("Stellar type",star.stellarClass||"Unknown")+editableProperty("Mass",number(star.massSolar,3)+" M☉","massSolar",star.massSolar,{min:"0.000001"})+editableProperty("Radius",number(star.radiusSolar,3)+" R☉","radiusSolar",star.radiusSolar,{min:"0.000001"})+editableProperty("Luminosity",number(star.luminositySolar,3)+" L☉","luminositySolar",star.luminositySolar,{min:"0",step:"any"})+editableProperty("Effective temperature",number(star.effectiveTemperatureK,0)+" K","effectiveTemperatureK",star.effectiveTemperatureK,{min:"1",step:"1"})+'</section><button class="secondary-button" id="focus-barycenter" type="button">Zoom out to full system barycenter</button>';
  }
  panel.classList.remove("hidden");
  $("focus-barycenter").addEventListener("click",()=>state.renderer?.focusSun());
  return;
 }
 $("inspector-kind").textContent=(moon?"SELECTED MOON · ":"SELECTED BODY · ")+body.id.toUpperCase();
 $("inspector-title").textContent=body.name;
 $("inspector-subtitle").textContent=moon?body.classification+" · orbiting "+parentPlanet.name:planet.isDwarfPlanet?"DWARF PLANET · "+planet.classification:(planet.analogue&&planet.analogue!==planet.classification?planet.analogue+" · "+planet.classification:planet.classification);
 const massKey=moon&&body.massEarth<.000001?"massKg":"massEarth",massValue=massKey==="massKg"?body.massKg:body.massEarth;
 const massLabel=massKey==="massKg"?number(body.massKg,0)+" kg":number(body.massEarth,6)+" M⊕";
 const radiusKey=moon&&body.radiusEarth<.01?"radiusKm":"radiusEarth",radiusValue=radiusKey==="radiusKm"?body.radiusM/1000:body.radiusEarth;
 const radiusLabel=radiusKey==="radiusKm"?number(body.radiusM/1000,2)+" km":number(body.radiusEarth,5)+" R⊕";
 let html=editorActions(moon?"moon":"planet",body)+'<section class="info-section"><h3>Physical properties</h3>'+
  editableProperty("Name",body.name,"name",body.name,{type:"text"})+
  editableProperty("Mass",massLabel,massKey,massValue,{min:"0.000000000001"})+
  editableProperty("Mean radius",radiusLabel,radiusKey,radiusValue,{min:"0.000001"})+
  property("Mean density",number(body.meanDensityKgM3,0)+" kg/m³","meanDensityKgM3")+
  property("Surface gravity",number(body.surfaceGravityMS2,3)+" m/s²","surfaceGravityMS2")+
  property("Surface habitability",body.surfaceHabitability?.habitable?"Earth-like surface conditions pass":"Does not pass all essential checks","surfaceHabitability");
 if(planet)html+=property("Equilibrium temperature",number(planet.equilibriumTemperatureK,0)+" K","equilibriumTemperatureK")+(planet.thermalRegime?property("Thermal regime",planet.thermalRegime):"")+(Number.isFinite(planet.incidentFluxEarth)?property("Incident stellar flux",number(planet.incidentFluxEarth,3)+" Earth flux","incidentFluxEarth"):"");
 if(moon&&Number.isFinite(moon.surfaceTemperatureK))html+=property("Surface temperature",number(moon.surfaceTemperatureK,0)+" K","surfaceTemperatureK");
 html+='</section><section class="info-section"><h3>Orbital properties</h3>';
 if(moon){
  html+=property("Parent body",parentPlanet.name)+
   editableProperty("Orbital distance",number(moon.semiMajorAxisM/1000,0)+" km","semiMajorAxisKm",moon.semiMajorAxisM/1000,{min:"0.001"})+
   property("Orbital period",number(moon.orbitalPeriodDays,4)+" days")+
   editableProperty("Rotation period",number(moon.rotationPeriodHours,2)+" h","rotationPeriodHours",moon.rotationPeriodHours)+
   editableToggleProperty("Tidal locking",moon.tidallyLocked?"Tidally locked · same hemisphere faces parent":"Independent rotation","tidallyLocked",Boolean(moon.tidallyLocked))+
   editableProperty("Eccentricity",number(moon.eccentricity,5),"eccentricity",moon.eccentricity,{min:"0"})+
   editableProperty("Inclination",number(moon.inclinationDeg,3)+"°","inclinationDeg",moon.inclinationDeg,{min:"0"})+
   editableProperty("Moon type",moon.moonType,"moonType",moon.moonType,{type:"text"})+(moon.satelliteRole?editableChoiceProperty("Satellite role",moon.satelliteRole==="major"?"Major moon":"Minor moonlet","satelliteRole",moon.satelliteRole,[{value:"major",label:"Major moon"},{value:"minor",label:"Minor moonlet"}]):"")+editableToggleProperty("Ring environment",moon.ringEmbedded?"Embedded within planetary rings":"Outside planetary rings","ringEmbedded",Boolean(moon.ringEmbedded))+(Number.isFinite(moon.atmospherePressureBar)&&moon.atmospherePressureBar>=0?editableProperty("Atmospheric pressure",number(moon.atmospherePressureBar,2)+" bar","surfacePressureBar",moon.atmospherePressureBar,{min:"0"}):"")+(moon.isBinaryCompanion?property("Parent–moon barycentre",moon.barycentreOutsideParent?"Outside the parent body":"Inside the parent body"):"");
 }else{
  html+=property("Orbit type",planet.orbitType||"single-star")+(planet.hostStarId?property("Host star",state.system.stars.find(star=>star.id===planet.hostStarId)?.name||planet.hostStarId):planet.orbitType==="P-type"?property("Host system","Binary barycentre"):"")+
   editableProperty("Semi-major axis",number(planet.semiMajorAxisAU,6)+" AU","semiMajorAxisAU",planet.semiMajorAxisAU,{min:"0.000000001"})+
   property("Orbital period",number(planet.orbitalPeriodYears,5)+" yr")+
   editableProperty("Eccentricity",number(planet.eccentricity,5),"eccentricity",planet.eccentricity,{min:"0"})+
   editableProperty("Inclination",number(planet.inclinationDeg,3)+"°","inclinationDeg",planet.inclinationDeg,{min:"0"})+
   editableProperty("Axial tilt",number(planet.axialTiltDeg,2)+"°","axialTiltDeg",planet.axialTiltDeg,{min:"0"})+
   editableProperty("Rotation period",number(planet.rotationPeriodHours,2)+" h","rotationPeriodHours",planet.rotationPeriodHours)+
   property("Natural satellites",(planet.moons||[]).length);
  if(planet.trojanOrbit){
   const trojan=planet.trojanOrbit,level=state.system.stellarHierarchy?.levels?.find(item=>item.id===trojan.levelId);
   const companion=state.system.stars.find(item=>item.id===trojan.companionStarId);
   const innerNames=(trojan.innerStarIds||level?.innerStarIds||[]).map(id=>state.system.stars.find(item=>item.id===id)?.name||id);
   const pairName=innerNames.join(" + ")+" / "+(companion?.name||trojan.companionStarId);
   html+=property("Lagrange point",trojan.point+" · triangular equilibrium")+
    property("Trojan pair",pairName)+
    property("Primary-to-secondary mass ratio",number(trojan.primaryToSecondaryMassRatio,2)+":1")+
    property("Stability criterion","Routh limit · μ < "+number(trojan.routhCriticalMu,5));
  }
  if(planet.rings){
   const ring=planet.rings,albedo=Array.isArray(ring.albedo)?ring.albedo:[.5,.5,.5];
   const ringInnerKm=Number.isFinite(ring.innerRadiusM)?ring.innerRadiusM/1000:(Number(ring.innerRadiusPlanetRadii)||0)*body.radiusM/1000;
   const ringOuterKm=Number.isFinite(ring.outerRadiusM)?ring.outerRadiusM/1000:(Number(ring.outerRadiusPlanetRadii)||0)*body.radiusM/1000;
   html+='<details class="composition-disclosure"><summary>Ring system · '+escapeHTML(ring.type||"planetary rings")+'</summary><div class="composition-disclosure-content">';
   html+=editableProperty("Ring type",ring.type||"planetary rings","rings.type",ring.type||"planetary rings",{type:"text"});
   html+=editableProperty("Composition",ring.composition||"Ice and dust","rings.composition",ring.composition||"Ice and dust",{type:"text"});
   html+=editableProperty("Inner edge",number(ringInnerKm,0)+" km","rings.innerRadiusKm",ringInnerKm,{min:"0.001"});
   html+=editableProperty("Outer edge",number(ringOuterKm,0)+" km","rings.outerRadiusKm",ringOuterKm,{min:"0.001"});
   html+=editableProperty("Optical depth",number(ring.opticalDepth,3),"rings.opticalDepth",ring.opticalDepth,{min:"0",step:"0.01"});
   html+=editableProperty("Opacity",number(ring.opacity,3),"rings.opacity",ring.opacity,{min:"0",step:"0.01"});
   html+=editableProperty("Inclination",number(ring.tiltDeg,2)+"°","rings.tiltDeg",ring.tiltDeg,{min:"0",step:"0.1"});
   html+=editableProperty("Red albedo",number(albedo[0],3),"rings.albedoR",albedo[0],{min:"0",step:"0.01"});
   html+=editableProperty("Green albedo",number(albedo[1],3),"rings.albedoG",albedo[1],{min:"0",step:"0.01"});
   html+=editableProperty("Blue albedo",number(albedo[2],3),"rings.albedoB",albedo[2],{min:"0",step:"0.01"});
   html+='</div></details>';
  }
 }
 if(planet?.mutualBinary){
  const companion=state.system.planets.find(item=>item.id===planet.mutualBinary.partnerId);
  html+=property("Mutual binary",planet.mutualBinary.type==="dwarf-planet-binary"?"Icy dwarf-planet pair":"Terrestrial double-planet pair")+
   property("Pair companion",companion?.name||planet.mutualBinary.partnerId)+
   property("Mutual orbital period",number(planet.mutualBinary.orbitalPeriodDays,3)+" days")+
   property("Barycentre",planet.mutualBinary.barycenterOutsidePrimary&&planet.mutualBinary.barycenterOutsideSecondary?"Outside both bodies":"Between / inside the pair");
 }
 if(planet?.isDwarfPlanet)html+=property("Body class","Dwarf planet")+(planet.subsurfaceOceanPossible?property("Subsurface ocean","Possible"):"");
 if(body?.surfacePalette){
  const p=body.surfacePalette;
  html+=property("Possible biosphere",p.lifeType)+property("Ocean colour",p.oceanType)+property("Land colour",p.landType)+property("Iron oxide proxy",number(p.ironOxideFraction*100,0)+"%");
  html+=property("Surface vegetation",number(p.vegetationCoverageFraction*100,0)+"% of visible land");
 }
 if(body&&body.composition){
  const c=body.composition,parts=[
   ["Iron-rich material","ironMassFraction",c.ironMassFraction],["Silicate material","silicateMassFraction",c.silicateMassFraction],
   ["Water and ices","waterMassFraction",c.waterMassFraction],["Carbon-rich material","carbonMassFraction",c.carbonMassFraction],
   ["Hydrogen / helium envelope","hydrogenHeliumMassFraction",c.hydrogenHeliumMassFraction]
  ];
  html+='</section><section class="info-section"><h3>Estimated composition</h3>';
  for(const [label,key,value] of parts)html+=editableProperty(label,number((Number(value)||0)*100,1)+"% of mass","composition."+key+"Percent",(Number(value)||0)*100,{min:"0",step:"0.1"});
  html+=property("Surface regime",(body.surfaceRegime||"unknown").replace(/-/g," "),"surfaceRegime");
  if(Number.isFinite(body.iceCoverageFraction))html+=editableProperty("Ice coverage",number(body.iceCoverageFraction*100,1)+"%","iceCoveragePercent",body.iceCoverageFraction*100,{min:"0",step:"0.1"});
  if(planet)html+=editableToggleProperty("Subsurface ocean",planet.subsurfaceOceanPossible?"Possible; not confirmed":"Not indicated","subsurfaceOceanPossible",Boolean(planet.subsurfaceOceanPossible));
  html+='</section><section class="info-section"><h3>Atmosphere</h3>';
  html+=property("Atmosphere type",(body.atmosphereRegime||"unknown").replace(/-/g," "));
  const atmosphereKind=moon?"moon":"planet",totalAtmospherePressure=SystemEditor.atmosphereTotalPressure(body,atmosphereKind);
  const atmosphereComposition=body.atmosphereComposition&&typeof body.atmosphereComposition==="object"?body.atmosphereComposition:{};
  if(totalAtmospherePressure==null){
   html+=property(moon?"Atmospheric pressure":"Surface pressure",moon?"No significant pressure defined":"No defined solid surface");
  }else if(moon){
   html+=property("Total atmospheric pressure",number(totalAtmospherePressure,6)+" bar");
  }else{
   html+=editableProperty("Total surface pressure",number(totalAtmospherePressure,6)+" bar","surfacePressureBar",totalAtmospherePressure,{min:"0",step:"any"});
  }
  const gasKeys=Object.keys(atmosphereComposition);
  const partialPressures=totalAtmospherePressure==null?null:SystemEditor.atmosphereGasPartialPressures(body,atmosphereKind);
  if(partialPressures)for(const gas of Object.keys(partialPressures))if(!gasKeys.includes(gas))gasKeys.push(gas);
  const mix=formatGasMixture(atmosphereComposition);
  const pressureSummary=totalAtmospherePressure==null?"relative composition":"Σ "+number(totalAtmospherePressure,5)+" bar";
  html+='<details class="composition-disclosure"><summary>Atmospheric gases · '+escapeHTML(mix||"No gases")+' · '+escapeHTML(pressureSummary)+'</summary><div class="composition-disclosure-content">';
  html+='<div class="dropdown-note">'+(totalAtmospherePressure==null?"No surface pressure is defined; gas proportions are normalized to 100%.":"Each gas has an independent partial pressure; total pressure is their sum.")+'</div>';
  if(!gasKeys.length)html+='<div class="dropdown-note">No gases recorded.</div>';
  for(const gas of gasKeys){
   const fraction=Math.max(0,Number(atmosphereComposition[gas])||0),label=ATMOSPHERIC_GAS_LABELS[gas]||gas;
   if(totalAtmospherePressure!=null){
    const partial=Math.max(0,Number(partialPressures?.[gas])||0);
    const percent=totalAtmospherePressure>0?partial/totalAtmospherePressure*100:fraction*100;
    html+='<div class="atmosphere-gas-row">'+editableProperty(label,number(partial,6)+" bar · "+number(percent,2)+"%","atmospherePartialPressureBar."+gas,partial,{min:"0",step:"any"})+'<button type="button" class="atmosphere-gas-remove" data-remove-atmosphere-gas="'+escapeHTML(gas)+'" title="Remove '+escapeHTML(label)+'" aria-label="Remove '+escapeHTML(label)+'">×</button></div>';
   }else{
    html+='<div class="atmosphere-gas-row">'+editableProperty(label,number(fraction*100,2)+"%","atmosphereComposition."+gas+"Percent",fraction*100,{min:"0",step:"0.01"})+'<button type="button" class="atmosphere-gas-remove" data-remove-atmosphere-gas="'+escapeHTML(gas)+'" title="Remove '+escapeHTML(label)+'" aria-label="Remove '+escapeHTML(label)+'">×</button></div>';
   }
  }
  const availableGases=ATMOSPHERIC_GAS_CATALOG.filter(([gas])=>!gasKeys.includes(gas));
  html+='<label class="atmosphere-add-gas"><span>ADD GAS</span><select data-atmosphere-add-gas><option value="">Choose gas…</option>';
  for(const [gas,label] of availableGases)html+='<option value="'+gas+'">'+escapeHTML(label)+'</option>';
  html+='</select></label>';
  html+='</div></details>';
  if(body.surfaceHabitability?.properties?.atmosphereBreathable?.applicable){
    const oxygenP=Number(body.oxygenPartialPressureBar??body.atmosphereOxygenPartialPressureBar);
    const nitrogenP=Number(body.nitrogenPartialPressureBar??body.atmosphereNitrogenPartialPressureBar);
    const inspiredO2=Number(body.inspiredOxygenPartialPressureBar??body.atmosphereInspiredOxygenPartialPressureBar);
    if(Number.isFinite(oxygenP))html+=property("Ambient O₂ partial pressure",number(oxygenP,3)+" bar","oxygenPartialPressureBar");
    if(Number.isFinite(inspiredO2))html+=property("Inspired O₂ partial pressure",number(inspiredO2,3)+" bar");
    if(Number.isFinite(nitrogenP))html+=property("N₂ partial pressure",number(nitrogenP,3)+" bar","nitrogenPartialPressureBar");
    html+=property("Breathability",body.surfaceHabitability?.criteria?.oxygenPartialPressure&&body.surfaceHabitability?.criteria?.nitrogenPartialPressure&&body.surfaceHabitability?.criteria?.surfacePressure?"Within Earth-like screening limits":"Outside Earth-like screening limits","atmosphereBreathable");
    if(body.oxygenEnriched)html+=property("Combustion risk","Oxygen-enriched atmosphere · fires ignite and spread more readily");
   }
 }
 if(body&&body.isHabitableCandidate)html+='</section><section class="info-section"><h3>Worldbuilding</h3><button class="button primary wide" id="make-primary">'+(moon?'Select as primary habitable moon':'Select as primary planet')+'</button><p class="dropdown-note">Enter world development to simulate its surface and atmosphere. Solar-system annotations will be hidden until you return.</p>';
 if(state.system.binary){html+=property("Stellar system",state.system.binary.label)+property("Binary separation",number(state.system.binary.semiMajorAxisAU,3)+" AU")+(planet&&Number.isFinite(planet.stabilityLimitAU)?property("Stability boundary",number(planet.stabilityLimitAU,3)+" AU"):"");}
 if(planet&&(planet.moons||[]).length){
  html+='</section><section class="info-section"><h3>Satellite system</h3>';
  for(const satellite of planet.moons){
   html+='<button class="secondary-button satellite-focus" type="button" data-satellite-id="'+satellite.id+'">'+satellite.name+' · '+(satellite.moonType||"moon")+' · '+number(satellite.semiMajorAxisM/1000,0)+' km</button>';
  }
 }
 html+='</section><div class="dropdown-note">Binary stability limits are empirical screening estimates, not long-term N-body integrations.</div>';
 $("inspector").innerHTML=html;
 panel.classList.remove("hidden");
}
function handlePicked(id){state.selected=id;renderInspector();renderHierarchy();}
function latestPlanetCheckpoints(checkpoints){
 const latest=new Map();
 for(const item of checkpoints||[]){
  const data=item?.data;
  if(item.stage!=="planet"||!data?.planetId||!data.result)continue;
  const prior=latest.get(data.planetId);
  if(!prior||Number(item.version||0)>Number(prior.version||0))latest.set(data.planetId,item);
 }
 return [...latest.values()];
}
async function restoreDevelopedPlanetSurfaces(checkpoints,onProgress=null){
 const saved=latestPlanetCheckpoints(checkpoints);
 if(!state.renderer||!saved.length){onProgress?.(1,0,saved.length);return 0;}
 let restored=0;
 for(let index=0;index<saved.length;index++){
  const checkpoint=saved[index],data=checkpoint.data;
  onProgress?.(index/saved.length,index,saved.length);
  try{
   const satellite=await paintOrogenView(data.result,"satellite",{
    season:"year",clouds:true
   });
   if(state.renderer?.cacheDevelopedPlanetSurface(
    data.planetId,satellite.width,satellite.height,satellite.pixels,
    satellite.cloudWidth,satellite.cloudHeight,satellite.cloudLayers
   ))restored++;
  }catch(error){console.warn("Could not restore developed surface for "+data.planetId,error);}
  onProgress?.((index+1)/saved.length,index+1,saved.length);
 }
 return restored;
}

function updatePlanetViewportFraming(){
 if(!state.renderer)return;
 const workspace=$("scene-workspace"),panel=$("planet-development");
 if(!workspace||!panel)return;
 let obstruction=0;
 if(state.development&&panel.open&&!panel.classList.contains("hidden")){
  const viewport=workspace.getBoundingClientRect(),overlay=panel.getBoundingClientRect();
  const centerY=viewport.top+viewport.height*.5;
  if(overlay.height>0&&overlay.top<centerY&&overlay.bottom>centerY){
   obstruction=Math.max(0,Math.min(viewport.right,overlay.right)-viewport.left);
  }
 }
 state.renderer.setViewportObstruction(obstruction);
}
function updatePipelineStages(){
 const metaphysicsStage=document.querySelector('[data-stage="metaphysics"]');
 const systemStage=document.querySelector('[data-stage="system"]');
 const metaphysicsComplete=state.world?.stageStates?.metaphysics==="complete"||Boolean(state.world&&state.world.currentStage!=="metaphysics");
 metaphysicsStage.classList.toggle("active",state.metaphysicsActive);
 metaphysicsStage.classList.toggle("complete",metaphysicsComplete);
 metaphysicsStage.classList.remove("locked");
 metaphysicsStage.querySelector("small").textContent=state.metaphysicsActive?"IN PROGRESS":metaphysicsComplete?"COMPLETE":"READY";
 const planetStage=document.querySelector('[data-stage="planet"]');
 const inDevelopment=Boolean(state.development),inMapViewer=state.mapViewerActive;
 systemStage.classList.toggle("complete",Boolean(state.system));
 systemStage.classList.toggle("locked",state.metaphysicsActive);
 systemStage.classList.toggle("active",!state.metaphysicsActive&&!inDevelopment&&!inMapViewer);
 systemStage.querySelector("small").textContent=state.system?"CHECKPOINT SAVED":"START HERE";
 const completed=Boolean(state.development&&(state.development.completed||state.development.orogenResult))||Boolean(state.world?.stageStates?.planet==="complete");
 const ready=Boolean(state.world&&state.world.primaryPlanetId);
 planetStage.classList.toggle("active",inDevelopment&&!inMapViewer);
 planetStage.classList.toggle("complete",completed);
 planetStage.classList.toggle("locked",!ready);
 planetStage.querySelector("small").textContent=inDevelopment?(completed?"COMPLETE":"IN PROGRESS"):completed?"COMPLETE":ready?"READY":"NOT STARTED";
 for(const stageName of ["resources","biosphere","civilization"]){
  const stage=document.querySelector('[data-stage="'+stageName+'"]');
  if(!stage)continue;
  const stageStatus=state.world?.stageStates?.[stageName];
  const civilizationReady=Boolean(state.development?.civilizationSpeciesReady);
  const locked=!completed||(stageName==="civilization"&&!civilizationReady);
  stage.classList.toggle("active",inMapViewer&&state.activeViewer===stageName);
  stage.classList.toggle("complete",stageStatus==="complete"&&!locked);
  stage.classList.toggle("locked",locked);
  stage.querySelector("small").textContent=inMapViewer&&state.activeViewer===stageName?"IN PROGRESS":
   stageName==="civilization"&&!civilizationReady&&completed?"ADD INTELLECTUAL SPECIES":
   stageStatus==="complete"?"COMPLETE":completed?"READY":"NOT STARTED";
 }
 const historyStage=document.querySelector('[data-stage="history"]');
 if(historyStage){
  historyStage.classList.toggle("locked",!completed);
  historyStage.querySelector("small").textContent=completed?"READY":"NOT STARTED";
 }
}
function render(){
 header();
 updatePipelineStages();
 $("metaphysics-viewer").hidden=!state.metaphysicsActive;
 $("scene-workspace").hidden=state.metaphysicsActive||state.mapViewerActive;
 $("map-viewer").hidden=!state.mapViewerActive;
 if(state.mapViewerActive||state.metaphysicsActive)return;
 const inDevelopment=Boolean(state.development);
 $("scene-workspace").classList.toggle("has-development-mode",inDevelopment);
 $("setup-dropdown").classList.toggle("hidden",inDevelopment);
 $("planet-development").classList.toggle("hidden",!inDevelopment);
 if(inDevelopment){
  $("planet-development").open=true;
  const selected=findSystemBody(state.development.planetId),planet=selected?.body,parent=selected?.parent;
  $("development-planet-name").textContent=planet?planet.name:"Primary world";
  $("development-planet-meta").textContent=parent?(planet.classification+" · moon of "+parent.name+" · "+number(planet.orbitalPeriodDays,3)+" day orbit"):planet?(planet.habitabilityClass+" · "+number(planet.semiMajorAxisAU,3)+" AU"):"World development";
 }
 renderInspector();
 renderHierarchy();
 if(inDevelopment){applyDevelopmentSettings(state.development.settings);updateInitializationSummary(state.development);updateTectonicUi(state.development);updateGenerationUi(state.development);}
 updateAnimationControls();
 updatePlanetViewportFraming();
}
async function leaveResourcesViewer(){
 const sceneWorkspace=$("scene-workspace"),mapViewer=$("map-viewer"),activeViewer=state.activeViewer;
 await mapViewer.mapViewerCleanup?.();
 mapViewer.hidden=true;
 sceneWorkspace.hidden=false;
 state.renderer?.setRenderingPaused(false);
 state.mapViewerActive=false;
 state.activeViewer=null;
 if(state.world){
  const stageStates=Object.assign({},state.world.stageStates||{});
  if(activeViewer)stageStates[activeViewer]="complete";
  state.world=await WorldStorage.updateWorld(state.world.id,{currentStage:"planet",stageStates});
 }
 render();
}
function hasCachedWorldForResources(development){
 const history=development?.tectonicHistory;
 return Boolean(development?.orogenResult&&history?.enabled&&history.ready&&history.persisted&&!history.missing&&!development.building&&!development.buildingWorld);
}
async function openMapViewer(mode){
 const development=state.development;
 if(!state.world||!hasCachedWorldForResources(development))throw new Error("The saved geological history and finished planet surface must be restored before opening this viewer.");
 const selected=findSystemBody(development.planetId);
 if(!selected)throw new Error("The developed planet could not be found in this system.");
 if(mode==="civilization"){
  const biosphere=await loadBiosphere(state.world.id,selected.body.id);
  const hasIntellectualSpecies=hasPresentCivilizationSpecies(biosphere);
  development.civilizationSpeciesReady=hasIntellectualSpecies;
  if(!hasIntellectualSpecies){
   const stageStates=Object.assign({},state.world.stageStates||{},{civilization:"locked"});
   state.world=await WorldStorage.updateWorld(state.world.id,{stageStates});
   render();toast("Run an evolutionary reconstruction that leaves at least one intellectual species alive at the present day before entering Civilization.");
   return openMapViewer("biosphere");
  }
 }
 if(state.mapViewerActive&&state.activeViewer===mode)return;
 const sceneWorkspace=$("scene-workspace"),mapViewer=$("map-viewer");
 const previousMode=state.activeViewer;
 state.renderer?.setRenderingPaused(true);
 sceneWorkspace.hidden=true;
 mapViewer.hidden=false;
 state.mapViewerActive=true;
 state.activeViewer=mode;
 const stageStates=Object.assign({},state.world.stageStates||{});
 if(previousMode&&previousMode!==mode)stageStates[previousMode]="complete";
 stageStates[mode]="in-progress";
 try{
  state.world=await WorldStorage.updateWorld(state.world.id,{currentStage:mode,stageStates});
  render();
  await mountMapViewer({root:mapViewer,world:state.world,planet:selected.body,parent:selected.parent,orogenResult:development.orogenResult,mode,onPrevious:()=>previousViewer(mode),onNext:()=>nextViewer(mode),onIntellectualSpeciesChange:ready=>{
   development.civilizationSpeciesReady=Boolean(ready);render();
  },onFarmingTechniquesChange:async options=>{
   development.settings.farmingTechniques=options;
   const latestWorld=await WorldStorage.getWorld(state.world.id);
   if(!latestWorld)throw new Error("The project could not be found while saving food-map settings.");
   const planetStates=Object.assign({},latestWorld.planetStates||{});
   planetStates[development.planetId]=Object.assign({},planetStates[development.planetId]||{},{settings:development.settings});
   Object.assign(state.world,await WorldStorage.updateWorld(latestWorld.id,{planetStates,planetSettings:development.settings}));
  }});
 }catch(error){
  mapViewer.hidden=true;
  sceneWorkspace.hidden=false;
  state.mapViewerActive=false;
  state.activeViewer=null;
  state.renderer?.setRenderingPaused(false);
  render();
  throw error;
 }
}
async function enterResourcesViewer(){return openMapViewer("resources");}
async function enterBiosphereViewer(){
 const development=state.development;
 if(state.world&&development?.planetId){
  const biosphere=await loadBiosphere(state.world.id,development.planetId);
  development.civilizationSpeciesReady=hasPresentCivilizationSpecies(biosphere);
 }
 return openMapViewer("biosphere");
}
async function enterCivilizationViewer(){await $("map-viewer").mapViewerFlush?.();return openMapViewer("civilization");}
async function previousViewer(mode){
 if(mode==="resources")return leaveResourcesViewer();
 if(mode==="biosphere")return enterResourcesViewer();
 if(mode==="civilization")return enterBiosphereViewer();
}
async function nextViewer(mode){
 if(mode==="resources")return enterBiosphereViewer();
 if(mode==="biosphere")return enterCivilizationViewer();
}

async function openProject(){
 const id=$("saved-projects").value;if(!id)return;
 await flushMetaphysicsSave();
 if(!state.projectLoading)await beginProjectLoading("Reading saved project and checkpoints…");
 else updateProjectLoading(8,"Reading saved project and checkpoints…");
 let loadSucceeded=false;
 try{
  const loaded=await WorldStorage.loadWorld(id);
  updateProjectLoading(13,"Preparing the saved world…");
  await $("map-viewer").mapViewerCleanup?.();
  $("map-viewer").hidden=true;state.mapViewerActive=false;state.activeViewer=null;state.renderer?.setRenderingPaused(false);
  const checkpoint=loaded.checkpoints.filter(item=>item.stage==="system").sort((a,b)=>b.version-a.version)[0];
  const planetCheckpoints=latestPlanetCheckpoints(loaded.checkpoints);
  state.metaphysicsActive=loaded.world.currentStage==="metaphysics";
  state.world=loaded.world;state.system=checkpoint?checkpoint.data:null;state.selected=null;state.development=null;state.editorHistory=null;
  state.renderer?.setSystem(state.system);
  render();
  $("metaphysics-description").value=loaded.world.metaphysics||"";
  restoreMetaphysicsImageSettings(loaded.world);
  $("metaphysics-save-status").textContent="Saved project settings loaded.";
  $("metaphysics-ai-output").textContent="";$("metaphysics-ai-output").hidden=true;
  updateProjectLoading(21,"Restoring the world label image…");
  await restoreWorldLabelImage(loaded.world);
  const primaryId=loaded.world.primaryPlanetId,primary=findHabitableWorld(primaryId);
  if(primary&&["planet","resources","biosphere","civilization"].includes(loaded.world.currentStage)){
   updateProjectLoading(29,"Reading saved planet and geological metadata…");
   const saved=planetCheckpoints.find(item=>item.data.planetId===primaryId)?.data||null;
   const planetState=loaded.world.planetStates?.[primaryId]||{};
   const settings=Object.assign(defaultDevelopmentSettingsFor(primaryId),planetState.settings||loaded.world.planetSettings||{},saved&&saved.settings||{});
   settings.seed=String(settings.seed??(String(state.system?.seed||loaded.world.seed||"world-001")+"|"+primaryId));
   const historyMetadata=planetState.tectonicHistory||saved?.tectonicHistory||(loaded.world.tectonicHistory||null);
   const history=await loadTectonicHistoryMetadata(loaded.world.id,primaryId,historyMetadata);
   state.development={planetId:primaryId,settings,orogenResult:saved&&saved.result||null,view:history&&history.view||saved&&saved.view||"satellite",tectonicHistory:history?{...history,ready:false}:null,buildingWorld:false,generationProgress:1,ready:false,completed:Boolean(history?.completed&&saved&&saved.result),building:false,playing:false,frame:null,lastTimestamp:0,accumulator:0,currentTime:0,maxTime:Number(history?.maxTime||settings.durationMyr||300),progress:0};
   state.selected=primaryId;
   if(settings.farmingTechniques)setFarmingTechniques(settings.farmingTechniques);
  }
  await WorldStorage.setSetting("lastOpenedWorldId",id);
  updateProjectLoading(43,"Restoring cached planet imagery…");
  await restoreDevelopedPlanetSurfaces(loaded.checkpoints,(progress,index,total)=>{
   updateProjectLoading(43+Math.min(1,progress)*19,"Restoring cached planet imagery… "+Math.round(progress*100)+"%");
  });
  updateProjectLoading(64,"Reconnecting the saved planet…");
  if(state.development&&state.renderer){
   state.renderer.beginPlanetDevelopment(primaryId,false);
   state.selected=primaryId;
   state.renderer.setPlanetAtmosphere(state.development.settings);
   state.renderer.clearPlanetSurface();
   if(state.development.orogenResult)restoreOrogenWorld(state.development.orogenResult);
  }
  $("project-name").value=state.world.name;$("seed").value=state.world.seed;
  $("setup-dropdown").open=false;render();
  if(state.development?.tectonicHistory?.enabled) {
   updateProjectLoading(69,"Restoring the geological simulation…");
   try{await restoreTectonicHistory(state.development);}
   catch(error){
    console.error(error);updateProjectLoading(92,"Opening project with incomplete geological restoration…");
    toast("Planet restored, but tectonic history could not be restored: "+(error.message||"worker unavailable"));
   }
  }
  updateProjectLoading(95,"Preparing the saved workspace…");
  if(["resources","biosphere","civilization"].includes(loaded.world.currentStage)&&hasCachedWorldForResources(state.development)){
   updateProjectLoading(97,"Restoring the saved map viewer…");
   await openMapViewer(loaded.world.currentStage);
  }
  toast(state.mapViewerActive
   ?({resources:"Resources viewer",biosphere:"Biosphere viewer",civilization:"Civilization viewer"}[state.activeViewer]+" restored.")
   :state.development?(state.development.orogenResult?"Planet development restored.":"Planet development ready."):"Project loaded.");
  loadSucceeded=true;
 }catch(error){console.error(error);toast(error.message||"Could not open project.");}
 finally{await finishProjectLoading(loadSucceeded);}
}
async function newProject(){
 await flushMetaphysicsSave();
 await $("map-viewer").mapViewerCleanup?.();
 $("map-viewer").hidden=true;$("scene-workspace").hidden=false;state.mapViewerActive=false;state.activeViewer=null;state.metaphysicsActive=true;state.renderer?.setRenderingPaused(false);
 $("metaphysics-description").value="";
 restoreMetaphysicsImageSettings(null);
 $("metaphysics-save-status").textContent="Changes will be saved automatically to this project.";
 $("metaphysics-ai-output").textContent="";$("metaphysics-ai-output").hidden=true;
 setWorldLabelImage(null);$("world-label-status").textContent="No world label image saved.";
 stopTectonicLoop();state.development=null;state.world=null;state.system=null;state.selected=null;state.editorHistory=null;
 state.renderer?.setSystem(null);
 $("project-name").value="Untitled world";$("seed").value="world-"+Math.random().toString(36).slice(2,8);
 $("saved-projects").value="";$("setup-dropdown").open=true;render();
}
async function deleteCurrentWorld(){
 if(!state.world)return;
 await flushMetaphysicsSave();
 $("map-viewer").hidden=true;$("scene-workspace").hidden=false;state.mapViewerActive=false;state.activeViewer=null;state.renderer?.setRenderingPaused(false);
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
function blobToDataUrl(blob){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(reader.error||new Error("Could not read a project image for export."));
  reader.readAsDataURL(blob);
 });
}
async function exportProject(){
 if(!state.world)return;
 try{
  await flushMetaphysicsSave();
  const loaded=await WorldStorage.loadWorld(state.world.id);
  const assets=await WorldStorage.listAssets(state.world.id);
  const exportedAssets=await Promise.all(assets.map(async asset=>Object.assign({},asset,{blob:await blobToDataUrl(asset.blob)})));
  const data={format:"world-generator-project",formatVersion:2,exportedAt:new Date().toISOString(),world:loaded.world,checkpoints:loaded.checkpoints,assets:exportedAssets};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
  anchor.href=url;anchor.download=(loaded.world.name||"world").replace(/[^a-z0-9-_]+/gi,"-")+".world.json";anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1200);toast("Project data exported.");
 }catch(error){console.error(error);toast(error.message||"Export failed.");}
}



function defaultDevelopmentSettings(){return{
 quality:"fast",speed:5,durationMyr:300,pressureBar:1,surfaceTemperatureK:288,
 N:204000,jitter:.75,P:80,numContinents:4,nMag:.40,continentSizeVariety:.35,landCoverage:.30,
 terrainWarp:.75,smoothing:.10,glacialErosion:.50,hydraulicErosion:.50,thermalErosion:.10,ridgeSharpening:.50,
 greenhouse:0,precipitationOffset:0
};}
function defaultDevelopmentSettingsFor(planetId){
 const settings=defaultDevelopmentSettings(),body=findSystemBody(planetId)?.body;
 if(!body)return settings;
 const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
 if(body.surfacePressureBar!=null&&Number.isFinite(Number(body.surfacePressureBar)))settings.pressureBar=clamp(Number(body.surfacePressureBar),0,1000);
 if(body.equilibriumTemperatureK!=null&&Number.isFinite(Number(body.equilibriumTemperatureK)))settings.surfaceTemperatureK=clamp(Number(body.equilibriumTemperatureK),20,1500);
 return settings;
}
function readDevelopmentSettings(){
 const d=state.development?.settings||defaultDevelopmentSettings(),v=id=>Number($(id).value);
 return{
  ...d,
   seed:$("surface-seed")?.value??d.seed,
  quality:$("orogen-quality")?.value||d.quality||"fast",
  speed:Number($("simulation-speed")?.value||d.speed||5),
  durationMyr:Number($("simulation-age")?.value||d.durationMyr||300),
  pressureBar:v("atmosphere-pressure"),surfaceTemperatureK:v("surface-temperature"),
  N:v("world-detail"),jitter:v("world-irregularity"),P:v("world-plates"),numContinents:v("world-continents"),
  nMag:v("world-roughness"),continentSizeVariety:v("world-variety"),landCoverage:v("world-land"),
  terrainWarp:v("terrain-warp"),smoothing:v("terrain-smoothing"),glacialErosion:v("terrain-glacial"),
  hydraulicErosion:v("terrain-hydraulic"),thermalErosion:v("terrain-thermal"),ridgeSharpening:v("terrain-ridges"),
  greenhouse:v("climate-greenhouse"),precipitationOffset:v("climate-precipitation")
 };
}
function applyDevelopmentSettings(settings){
 const v=Object.assign(defaultDevelopmentSettings(),settings||{}),put=(id,value)=>{const el=$(id);if(el)el.value=String(value);};
 put("orogen-quality",v.quality);put("simulation-speed",v.speed);put("simulation-age",v.durationMyr);
 put("surface-seed",v.seed??"");
 put("atmosphere-pressure",v.pressureBar);put("surface-temperature",v.surfaceTemperatureK);
 put("world-detail",v.N);put("world-irregularity",v.jitter);put("world-plates",v.P);put("world-continents",v.numContinents);
 put("world-roughness",v.nMag);put("world-variety",v.continentSizeVariety);put("world-land",v.landCoverage);
 put("terrain-warp",v.terrainWarp);put("terrain-smoothing",v.smoothing);put("terrain-glacial",v.glacialErosion);
 put("terrain-hydraulic",v.hydraulicErosion);put("terrain-thermal",v.thermalErosion);put("terrain-ridges",v.ridgeSharpening);
 put("climate-greenhouse",v.greenhouse);put("climate-precipitation",v.precipitationOffset);
 const labels={
  "world-detail":number(v.N,0),"world-irregularity":number(v.jitter,2),"world-plates":number(v.P,0),
  "world-continents":number(v.numContinents,0),"world-roughness":number(v.nMag,2),"world-variety":number(v.continentSizeVariety,2),
  "world-land":Math.round(v.landCoverage*100)+"%","terrain-warp":number(v.terrainWarp,2),
  "terrain-smoothing":number(v.smoothing,2),"terrain-glacial":number(v.glacialErosion,2),
  "terrain-hydraulic":number(v.hydraulicErosion,2),"terrain-thermal":number(v.thermalErosion,2),
  "terrain-ridges":number(v.ridgeSharpening,2),"atmosphere-pressure":number(v.pressureBar,2)+" bar",
  "surface-temperature":Math.round(v.surfaceTemperatureK)+" K",
  "climate-greenhouse":(v.greenhouse>0?"+":"")+number(v.greenhouse,1)+" W/m²",
  "climate-precipitation":(v.precipitationOffset>0?"+":"")+Math.round(v.precipitationOffset*100)+"%"
 };
 for(const [id,value] of Object.entries(labels)){const output=$(id+"-value");if(output)output.textContent=value;}
}
function updateGenerationUi(development){
 const progress=Math.round(Math.max(0,Math.min(1,development?.generationProgress||0))*100);
 const fill=$("generation-progress-fill"),bar=fill?.parentElement;
 if(fill)fill.style.width=progress+"%";
 if(bar)bar.setAttribute("aria-valuenow",String(progress));
 $("generation-percent").textContent=progress+"%";
 $("generation-status").textContent=development?.buildingWorld?(development.generationStatus||"BUILDING PRESENT-DAY SURFACE…"):
  development?.generationError?"ERROR · "+development.generationError:
  development?.orogenResult?"PRESENT-DAY SURFACE READY · "+number(development.orogenResult.world?.shared?.mesh?.numCells||0,0)+" REGIONS":
  "READY · INITIAL CONDITIONS CALCULATED";
 $("build-new-world").disabled=true;$("build-new-world").textContent="Created automatically";
 $("reapply-terrain").disabled=true;
 const finished=hasCachedWorldForResources(development);
 $("open-resources-viewer").hidden=!finished;
 $("open-resources-viewer").disabled=!finished;
 $("history-workspace")?.classList.toggle("hidden",!development||(!development.building&&!development.ready));
}
function formatGeologicTime(myr){return myr>=1000?(myr/1000).toFixed(myr%1000===0?0:2)+" Gyr":number(myr,0)+" Myr";}
function updateTectonicUi(development){
 if(!development)return;
 const percent=Math.round(Math.max(0,Math.min(1,development.progress||0))*100);
 $("tectonic-progress-fill").style.width=percent+"%";
 $("tectonic-progress-fill").parentElement.setAttribute("aria-valuenow",String(percent));
 $("tectonic-percent").textContent=percent+"%";
 $("tectonic-status").textContent=development.building?(development.status||"SIMULATING GEOLOGICAL HISTORY…"):
  development.tectonicHistory?.persistError?(development.status||"HISTORY BUILT IN MEMORY · SAVE FAILED"):
  development.tectonicHistory?.missing?"SAVED HISTORY MISSING · REBUILD REQUIRED":
  development.error?"ERROR · "+development.error:
  development.completed?"WORLD CREATED · GEOLOGICAL HISTORY SAVED":
  development.ready?"GEOLOGICAL HISTORY READY · FINALIZING SURFACE":"READY · WORLD NOT CREATED";
 $("start-tectonics").disabled=Boolean(development.building||development.buildingWorld);
 $("start-tectonics").textContent=hasCachedWorldForResources(development)?"Recreate World":"Create World";
 $("cancel-tectonics").disabled=!development.building;
 $("tectonic-layer").disabled=Boolean(development.buildingWorld)||(!development.ready&&!development.orogenResult);
 $("tectonic-time").disabled=!development.ready||Boolean(development.buildingWorld)||Boolean(development.building);
 $("play-tectonics").disabled=!development.ready||development.playing||Boolean(development.buildingWorld)||Boolean(development.building);
 $("pause-tectonics").disabled=!development.playing||Boolean(development.buildingWorld)||Boolean(development.building);
 const age=Math.max(0,(development.maxTime||development.settings?.durationMyr||300)-(development.currentTime??0));
 $("tectonic-time-label").textContent=formatGeologicTime(age);
 $("history-workspace")?.classList.toggle("hidden",!development.building&&!development.ready);
}
function stopTectonicLoop(stopWorker=true){
 if(state.development&&state.development.frame)cancelAnimationFrame(state.development.frame);
 if(state.development){state.development.frame=null;state.development.playing=false;}
 if(stopWorker&&globalThis.WorldOrogenBridge)globalThis.WorldOrogenBridge.stop();
}
async function selectPrimaryPlanet(id){
 const planet=findHabitableWorld(id);
 if(!planet||!state.world)return;
 stopTectonicLoop();
 try{
  const loaded=await WorldStorage.loadWorld(state.world.id);
  const samePrimary=loaded.world.primaryPlanetId===id;
  const developmentWasInvalidated=loaded.world.stageStates?.planet==="locked";
  const checkpoint=developmentWasInvalidated?null:loaded.checkpoints.filter(item=>item.stage==="planet"&&item.data?.planetId===id).sort((x,y)=>y.version-x.version)[0]||null;
  const saved=checkpoint?.data||null;
  const planetState=loaded.world.planetStates?.[id]||{};
  const settings=Object.assign(defaultDevelopmentSettingsFor(id),planetState.settings||(samePrimary?loaded.world.planetSettings||{}:{}),saved?.settings||{});
  settings.seed=String(settings.seed??(String(state.system?.seed||loaded.world.seed||"world-001")+"|"+id));
  const historyMetadata=developmentWasInvalidated?null:planetState.tectonicHistory||saved?.tectonicHistory||(samePrimary?loaded.world.tectonicHistory:null);
  const history=await loadTectonicHistoryMetadata(loaded.world.id,id,historyMetadata);
  state.world=loaded.world;
  applyDevelopmentSettings(settings);
  state.development={
   planetId:id,settings,orogenResult:saved?.result||null,view:history?.view||saved?.view||"terrain",
   tectonicHistory:history?{...history,ready:false}:null,
   buildingWorld:false,generationProgress:1,ready:false,completed:Boolean(saved?.result),
   building:false,playing:false,frame:null,lastTimestamp:0,accumulator:0,currentTime:0,maxTime:300,progress:0,status:"READY"
  };
  state.selected=id;
  const stageStates=Object.assign({},state.world.stageStates||{},{planet:saved?.result?"complete":"ready",resources:"locked",biosphere:"locked",civilization:"locked",history:"locked"});
  state.world=await WorldStorage.updateWorld(state.world.id,{
   primaryPlanetId:id,currentStage:"planet",stageStates,planetSettings:settings,
   tectonicHistory:history?tectonicHistorySnapshot(state.development):null
  });
  state.renderer?.clearPlanetSurface();
  if(!state.renderer?.beginPlanetDevelopment(id,false)){state.development=null;render();toast("Could not focus the selected habitable world.");return;}
  state.renderer.setPlanetAtmosphere(settings);
  if(saved?.result)restoreOrogenWorld(saved.result);
  render();
  if(state.development.tectonicHistory?.enabled){
   try{await restoreTectonicHistory(state.development);}
   catch(historyError){
    console.error(historyError);toast("Saved planet restored, but tectonic history could not be loaded: "+(historyError.message||"worker unavailable"));
   }
  }
  toast(saved?.result?"Planet development restored.":planet.name+" selected as the primary world.");
 }catch(error){console.error(error);state.development=null;render();toast(error.message||"Could not select the primary planet.");}
}

function buildInitialConditions(development,settings){
 const selected=findSystemBody(development.planetId),body=selected?.body,parent=selected?.parent;
 if(!body)throw new Error("The selected planet is unavailable for initialization.");
 const hostStar=state.system?.stars?.find(star=>star.id===(body.hostStarId||parent?.hostStarId))||state.system?.stars?.[0]||null;
 const radiusEarth=Number(body.radiusEarth)||(Number(body.radiusM)||6371000)/6371000;
 const massEarth=Number(body.massEarth)||(Number(body.massKg)||5.972e24)/5.972e24;
 const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
 const value=(input,fallback)=>Number.isFinite(Number(input))?Number(input):fallback;
 const fragments=clamp(Math.round(value(settings.P,80)/6),8,32);
 const continentGrouping=clamp(Math.round(5.5-value(settings.numContinents,4)*.4),1,5);
 const jitter=clamp(value(settings.jitter,.75),0,1);
 const tectonics={
  maxStepMyr:2,
  // The recorded interval begins at this world's formation. Do not inherit the
  // lab scene's 2-billion-year prehistory into a 100 Myr–1 Gyr planet age.
  initialLandAgeMyr:0,initialOceanAgeMyr:0,
  startRanges:{inner:[220,250,0,.2],ring:[260,380,0,.35],major:[420,640,0,.38]},
  continentalFraction:clamp(value(settings.landCoverage,.29),0.16,0.4),
  cratonCount:fragments,
  clusterBlocks:[Math.max(1,continentGrouping-1),Math.min(6,continentGrouping+1)],
  cratonSizeRatio:2+clamp(value(settings.continentSizeVariety,.35),0,1)*4,
  cratonEdgeNoiseKm:45+jitter*170,
  coastReliefKm:100+jitter*280,
  coastUnionSoftnessKm:260+clamp(value(settings.nMag,.4),0,.5)*520
 };
 return {
  schemaVersion:1,
  body:{id:body.id,name:body.name,classification:body.classification||body.habitabilityClass||null,
   massEarth,radiusEarth,radiusKm:radiusEarth*6371,gravityMS2:Number(body.surfaceGravityMS2)||null,
   composition:body.composition||null,surfaceRegime:body.surfaceRegime||null},
  orbit:{semiMajorAxisAU:Number(body.semiMajorAxisAU)||null,eccentricity:Number(body.eccentricity)||0,
   orbitalPeriodYears:Number(body.orbitalPeriodYears)||null,incidentFluxEarth:Number(body.incidentFluxEarth)||null,
   axialTiltDeg:Number(body.axialTiltDeg)||23.4,rotationPeriodHours:Number(body.rotationPeriodHours)||24},
  star:hostStar?{id:hostStar.id,type:hostStar.type,massSolar:Number(hostStar.massSolar)||null,
   luminositySolar:Number(hostStar.luminositySolar)||null,effectiveTemperatureK:Number(hostStar.effectiveTemperatureK)||null}:null,
  atmosphere:{surfacePressureBar:Number(settings.pressureBar)||0,composition:body.atmosphereComposition||null,regime:body.atmosphereRegime||null},
  climate:{meanSurfaceTemperatureK:Number(settings.surfaceTemperatureK)||Number(body.equilibriumTemperatureK)||288,
   equilibriumTemperatureK:Number(body.equilibriumTemperatureK)||null,greenhouseWm2:Number(settings.greenhouse)||0,
   precipitationOffset:Number(settings.precipitationOffset)||0,axialTiltDeg:Number(body.axialTiltDeg)||23.4,
   rotationPeriodHours:Number(body.rotationPeriodHours)||24,incidentFluxEarth:Number(body.incidentFluxEarth)||null,
   stellarLuminositySolar:Number(hostStar?.luminositySolar)||null,surfacePressureBar:Number(settings.pressureBar)||0,
   atmosphereComposition:body.atmosphereComposition||null},
  tectonics
 };
}
function updateInitializationSummary(development){
 const target=$("initial-condition-summary");if(!target||!development)return;
 const selected=findSystemBody(development.planetId),body=selected?.body,parent=selected?.parent;
 if(!body){target.textContent="Initial conditions are unavailable.";return;}
 const composition=body.composition||{},gas=body.atmosphereComposition||{};
 const rows=[
  ["Mass",number(Number(body.massEarth),3)+" Earth masses"],
  ["Radius",number(Number(body.radiusEarth),3)+" Earth radii"],
  ["Surface gravity",number(Number(body.surfaceGravityMS2),2)+" m/s²"],
  ["Orbit",number(Number(body.semiMajorAxisAU),3)+" AU · e="+number(Number(body.eccentricity),3)],
  ["Stellar flux",number(Number(body.incidentFluxEarth),2)+" Earth flux"],
  ["Rotation / tilt",number(Number(body.rotationPeriodHours),1)+" h · "+number(Number(body.axialTiltDeg),1)+"°"],
  ["Water fraction",number(Number(composition.waterMassFraction)*100,1)+"% of bulk composition"],
  ["Atmosphere",formatGasMixture(gas," · ")||"Automatically estimated"],
  ["Surface pressure",body.surfacePressureBar==null?"Not estimated":number(Number(body.surfacePressureBar),2)+" bar"]
 ];
 target.innerHTML=rows.map(([label,value])=>property(label,value)).join("")+(parent?property("Primary body","Moon of "+parent.name):"");
}
function currentPlanetSettings(){
 const d=state.development;
 const settings={...readDevelopmentSettings()},seed=String(settings.seed??"").trim();settings.seed=seed||String(d?.settings?.seed??(String(state.system?.seed??"world-001")+"|"+d?.planetId));return settings;
}
function tectonicHistorySnapshot(d){
 const h=d?.tectonicHistory;if(!h?.enabled)return null;
 return{
  enabled:true,seed:String(h.seed),simCells:Number(h.simCells),terrainCells:Number(h.terrainCells),
  durationMyr:Number(h.durationMyr||d.settings?.durationMyr||300),
  initialConditions:h.initialConditions||null,completed:Boolean(h.completed),
  currentTime:h.currentTime==null?null:Number(h.currentTime),layer:String(h.layer||"Satellite"),view:String(d.view||"satellite"),
  appliedTime:h.appliedTime==null?null:Number(h.appliedTime),
  maxTime:Number(h.maxTime||h.durationMyr||300),timeStep:Number(h.timeStep||10)
 };
}
async function persistTectonicHistory(d=state.development){
 if(!state.world||!d?.tectonicHistory?.enabled||d.tectonicHistory.persisted!==true)return;
 const snapshot=tectonicHistorySnapshot(d);
 const planetStates=Object.assign({},state.world.planetStates||{});
 planetStates[d.planetId]=Object.assign({},planetStates[d.planetId]||{},{settings:d.settings,tectonicHistory:snapshot});
 const changes={planetStates};
 if(state.world.primaryPlanetId===d.planetId){changes.tectonicHistory=snapshot;changes.planetSettings=d.settings;}
 state.world=await WorldStorage.updateWorld(state.world.id,changes);
}
async function ensureTectonicTerrainApplied(d=state.development){
 const h=d?.tectonicHistory;
 if(!h?.enabled||!h.ready)return false;
 const time=Number(h.currentTime??h.maxTime??1200);
 if(d.orogenResult&&h.appliedTime!=null&&Math.abs(Number(h.appliedTime)-time)<1e-6)return true;
 if(h.applyPromise)return h.applyPromise;
 if(d.playing)pauseTectonics();
 h.applyPromise=(async()=>{
  d.buildingWorld=true;d.generationProgress=0;d.generationStatus="APPLYING EVOLVED TECTONIC TERRAIN…";d.generationError=null;
  updateGenerationUi(d);updateTectonicUi(d);
  try{
   if(!d.orogenResult){
    d.generationStatus="BUILDING PLANET DATA FOR TECTONIC HISTORY…";updateGenerationUi(d);
    d.orogenResult=await generatePlanet(d.settings,generationHooks());
    if(state.development!==d)return false;
    d.completed=true;
   }
   const sampled=await WorldOrogenBridge.heightmap({time,width:2048});
   if(!sampled||state.development!==d)return false;
   if(Math.abs(Number(h.currentTime??time)-time)>1e-6)return false;
   applyTectonicHeightmap(sampled.heightKm,sampled.width,sampled.height);
   const finished=await recomputeClimate(d.settings,generationHooks());
   if(state.development!==d)return false;
   d.orogenResult=finished;h.appliedTime=time;d.completed=true;
   d.generationProgress=1;d.generationStatus="TECTONIC TERRAIN APPLIED";
   await persistPlanetResult();
   return true;
  }finally{
   if(state.development===d){d.buildingWorld=false;updateGenerationUi(d);updateTectonicUi(d);}
  }
 })().finally(()=>{h.applyPromise=null;});
 return h.applyPromise;
}
function normalizeTectonicHistoryMetadata(metadata,saved){
 if(!saved?.mesh||!Array.isArray(saved.frames)||!saved.frames.length)return metadata?.enabled?{...metadata}:null;
 const simCells=Number(saved.mesh.numCells||saved.simCells||metadata?.simCells);
 const maxTime=Number(saved.maxTime??saved.durationMyr??metadata?.maxTime??metadata?.durationMyr);
 if(!Number.isFinite(simCells)||simCells<=0||!Number.isFinite(maxTime)||maxTime<=0)return metadata?.enabled?{...metadata}:null;
 const savedCurrentTime=saved.initialTime??maxTime;
 const metadataCurrentTime=metadata?.currentTime;
 return{
  ...(metadata||{}),
  enabled:true,seed:String(saved.seed??metadata?.seed??""),
  simCells,terrainCells:Number(saved.terrainCells||metadata?.terrainCells||160000),
  durationMyr:Number(saved.durationMyr||saved.maxTime||metadata?.durationMyr||maxTime),
  maxTime,initialConditions:saved.initialConditions||metadata?.initialConditions||null,
  currentTime:metadataCurrentTime==null?Number(savedCurrentTime):Number(metadataCurrentTime),
  layer:String(metadata?.layer||"Satellite"),
  appliedTime:metadata?.appliedTime==null?null:Number(metadata.appliedTime),
  timeStep:Number(saved.timeStep||metadata?.timeStep||10),
  ready:false,persisted:true,missing:false,completed:Boolean(metadata?.completed)
 };
}
async function loadTectonicHistoryMetadata(worldId,planetId,metadata){
 const saved=await WorldStorage.getPlanetHistory(worldId,planetId);
 return normalizeTectonicHistoryMetadata(metadata,saved);
}

async function restoreTectonicHistory(d){
 if(!d?.tectonicHistory?.enabled)return false;
 const saved=await WorldStorage.getPlanetHistory(state.world.id,d.planetId);
 const h=normalizeTectonicHistoryMetadata(d.tectonicHistory,saved);
 if(!h?.enabled)return false;
 d.tectonicHistory=h;
 const simCells=Number(saved?.mesh?.numCells||saved?.simCells||h.simCells);
 const quality={seed:h.seed,simCells,terrainCells:h.terrainCells};
 const valid=saved&&saved.mesh?.xyz&&saved.mesh?.adjOffset&&saved.mesh?.adjList
  &&Number.isFinite(simCells)&&simCells>0
  &&Array.isArray(saved.frames)&&saved.frames.length>0
  &&Number.isFinite(Number(saved.maxTime??saved.durationMyr))&&Number(saved.maxTime??saved.durationMyr)>0;
 if(!valid){
  h.ready=false;h.missing=true;d.ready=false;
  d.status="SAVED HISTORY FRAMES MISSING · REBUILD REQUIRED";
  updateTectonicUi(d);
  return false;
 }
 let restoration;
 try{restoration=await WorldOrogenBridge.restore(quality,saved,handleOrogenMessage);}
 catch(error){
  h.ready=false;h.missing=true;d.ready=false;
  d.status="SAVED HISTORY COULD NOT BE RESTORED · "+(error.message||"REBUILD REQUIRED");
  updateTectonicUi(d);
  throw error;
 }
 if(state.development!==d)return false;
 if(restoration?.archivesUpdated){
  try{
   const rebuiltHistory=await WorldOrogenBridge.snapshot();
   await WorldStorage.savePlanetHistory(state.world.id,d.planetId,{...saved,...rebuiltHistory});
  }catch(error){
   console.error("The Orogen geological archives were updated but could not be saved.",error);
   toast("Orogen geological archives were updated, but the changes could not be saved: "+(error.message||"storage error"));
  }
 }
 h.ready=true;h.missing=false;h.persisted=true;
 h.seed=String(saved.seed??h.seed);h.simCells=simCells;
 h.terrainCells=Number(saved.terrainCells||h.terrainCells||160000);
 h.maxTime=Number(saved.maxTime??saved.durationMyr);h.durationMyr=Number(saved.durationMyr||saved.maxTime);
 h.initialConditions=saved.initialConditions||h.initialConditions||null;
 h.timeStep=Number(saved.timeStep||h.timeStep||10);
 if(h.currentTime==null)h.currentTime=d.currentTime||h.maxTime||d.settings?.durationMyr||300;
 h.currentTime=Math.max(0,Math.min(h.maxTime,Number(h.currentTime)));
 d.currentTime=h.currentTime;d.maxTime=h.maxTime;
 if(!h.layer)h.layer="Terrain";
 $("tectonic-time").max=String(h.maxTime);
 $("tectonic-time").value=String(h.currentTime);
 $("tectonic-layer").value=h.layer;
 const surfaceReady=await ensureTectonicTerrainApplied(d);
 if(!surfaceReady||state.development!==d)return false;
 d.building=false;d.ready=true;
 // The restored archive and finished surface are authoritative; older saves may
 // have stale completion metadata even though all their cached data is intact.
 h.completed=Boolean(d.orogenResult);
 d.completed=h.completed;
 if(!d.completed)throw new Error("The geological archive restored, but its finished planet surface is unavailable.");
 await persistTectonicHistory(d);
 updateGenerationUi(d);updateTectonicUi(d);
 return true;
}


async function persistPlanetResult(){
 const d=state.development;if(!state.world||!d?.orogenResult)return false;
 const previousPlanetState=state.world.planetStates?.[d.planetId]||{};
 const historyPending=d.tectonicHistory?.persisted===false&&!d.tectonicHistory?.missing;
 const savedHistory=historyPending?(previousPlanetState.tectonicHistory||null):tectonicHistorySnapshot(d);
 const data={planetId:d.planetId,settings:d.settings,view:d.view||"terrain",result:d.orogenResult,tectonicHistory:savedHistory,savedAt:new Date().toISOString()};
 await WorldStorage.saveCheckpoint(state.world.id,"planet",data);
 const latestWorld=await WorldStorage.getWorld(state.world.id);
 if(!latestWorld)throw new Error("The project disappeared before the planet checkpoint could be finalized.");
 const stageStates=Object.assign({},latestWorld.stageStates||{},{planet:"complete"});
 const planetStates=Object.assign({},latestWorld.planetStates||{});
 planetStates[d.planetId]=Object.assign({},planetStates[d.planetId]||{},{settings:d.settings,tectonicHistory:savedHistory});
 const worldChanges={primaryPlanetId:d.planetId,currentStage:"planet",planetSettings:d.settings,planetStates,stageStates};
 if(!historyPending)worldChanges.tectonicHistory=savedHistory;
 state.world=await WorldStorage.updateWorld(state.world.id,worldChanges);
 render();
 return true;
}
function generationHooks(){
 const d=state.development;
 return{progress:update=>{
  if(state.development!==d)return;
  if(update.progress!==null&&update.progress!==undefined)d.generationProgress=Math.max(d.generationProgress||0,Math.min(1,update.progress));
  d.generationStatus=update.message||update.stage||"WORKING…";updateGenerationUi(d);
 }};
}
async function buildNewWorld(){
 const d=state.development;if(!d||d.buildingWorld)return;
 stopTectonicLoop();cancelGeneration();
 d.tectonicHistory=null;
 d.settings=currentPlanetSettings();
 // Give each primary planet a stable, independent seed while preserving the system's seed.
 d.settings.seed=String(d.settings.seed??(String(state.system?.seed??"world-001")+"|"+d.planetId));
 d.buildingWorld=true;d.generationProgress=0;d.generationError=null;d.generationStatus="SHAPING CONTINENTS…";
  state.renderer?.clearPlanetSurface();
 state.renderer?.setPlanetAtmosphere(d.settings);updateGenerationUi(d);
 try{
  const result=await generatePlanet(d.settings,generationHooks());
  if(state.development!==d)return;
  d.orogenResult=result;d.buildingWorld=false;d.generationProgress=1;d.generationStatus="WORLD COMPLETE";
  d.ready=false;d.completed=true;d.view="terrain";
  await persistPlanetResult();
  toast("World built with terrain, seasonal climate, geology and farmland data.");
 }catch(error){
  if(state.development!==d)return;
  d.buildingWorld=false;d.generationError=error.message||"World generation failed.";
  updateGenerationUi(d);toast(d.generationError);console.error(error);
 }
}
async function reapplyWorldTerrain(){
 const d=state.development;if(!d||d.buildingWorld)return;
 d.settings=currentPlanetSettings();d.buildingWorld=true;d.generationProgress=0;d.generationStatus="SCULPTING TERRAIN…";d.generationError=null;
 updateGenerationUi(d);
 const hooks=generationHooks();
 try{
  let result;
  try{result=await reapplyOrogenTerrain(d.settings,hooks);}
  catch(error){
   // A worker's retained source mesh is page-local. Reopening a project rebuilds it from the same seed.
   if(!/before reapplying|No retained state|No retained/i.test(error.message||""))throw error;
   result=await generatePlanet(d.settings,hooks);
  }
  if(state.development!==d)return;
  d.orogenResult=result;d.buildingWorld=false;d.generationProgress=1;d.completed=true;d.ready=false;
  if(d.tectonicHistory?.enabled)d.tectonicHistory.appliedTime=null;
  await persistPlanetResult();
  toast("Terrain sculpting reapplied. Climate, geology and farmland recalculated.");
 }catch(error){
  if(state.development!==d)return;
  d.buildingWorld=false;d.generationError=error.message||"Terrain sculpting failed.";updateGenerationUi(d);
  toast(d.generationError);console.error(error);
 }
}
async function recomputeWorldClimate(){
 const d=state.development;if(!d?.orogenResult||d.buildingWorld)return;
 d.settings=currentPlanetSettings();d.buildingWorld=true;d.generationProgress=0;d.generationStatus="RECOMPUTING SEASONAL CLIMATE…";
 d.generationError=null;updateGenerationUi(d);
 try{
  const result=await recomputeClimate(d.settings,generationHooks());
  if(state.development!==d)return;
  d.orogenResult=result;d.buildingWorld=false;d.generationProgress=1;d.completed=true;d.ready=false;
  await persistPlanetResult();
  toast("Seasonal climate, satellite clouds and farmland recalculated.");
 }catch(error){
  d.buildingWorld=false;d.generationError=error.message||"Climate calculation failed.";updateGenerationUi(d);
  toast(d.generationError);console.error(error);
 }
}
async function loadPlanetCode(){
 const code=$("load-planet-code").value.trim(),decoded=decodeWorldCode(code);
 if(!decoded){toast("That planet code is not valid.");return;}
 const mapped={
  N:decoded.N,jitter:decoded.jitter,P:decoded.P,numContinents:decoded.numContinents,nMag:decoded.roughness,
  terrainWarp:decoded.terrainWarp,smoothing:decoded.smoothing,glacialErosion:decoded.glacialErosion,
  hydraulicErosion:decoded.hydraulicErosion,thermalErosion:decoded.thermalErosion,ridgeSharpening:decoded.ridgeSharpening,
  continentSizeVariety:decoded.continentSizeVariety,greenhouse:decoded.greenhouse,precipitationOffset:decoded.precipitationOffset,
  landCoverage:decoded.landCoverage,seed:decoded.seed
 };
 const settings=Object.assign(currentPlanetSettings(),mapped);if(state.development)state.development.settings=settings;applyDevelopmentSettings(settings);
 await buildNewWorld();
}
function handleOrogenMessage(data){
 const development=state.development;if(!development)return;
 if(state.projectLoading){
  if(data.type==="progress"){
   const message=String(data.message||"Restoring geological history…");
   const history=message.match(/history…\s*([\d.]+) of ([\d.]+) Myr/i);
   const elapsed=message.match(/Tectonic history ·\s*([\d.]+) Myr/i);
   const total=Number(development.maxTime||development.settings?.durationMyr||300);
   if(history)updateProjectLoading(70+13*(Number(history[1])/Math.max(1,Number(history[2]))),message);
   else if(elapsed)updateProjectLoading(70+13*(Number(elapsed[1])/Math.max(1,total)),message);
   else updateProjectLoading(70,message);
  }else if(data.type==="preview"&&data.phase==="archive"){
   const ratio=(Number(data.index)+1)/Math.max(1,Number(data.total)||1);
   updateProjectLoading(83+Math.min(1,ratio)*5,"Restoring geological map archives…");
  }else if(data.type==="ready"){
   updateProjectLoading(88,"Geological history restored; preparing the present-day surface…");
  }else if(data.type==="render-progress"){
   updateProjectLoading(88+Math.min(1,Number(data.progress)||0)*7,"Applying restored terrain…");
  }
 }
 if(data.type==="progress"){
  development.status=data.message||"SIMULATING GEOLOGICAL HISTORY…";
  const message=String(data.message||"");
  const history=message.match(/history…\s*([\d.]+) of ([\d.]+) Myr/);
  const elapsed=message.match(/Tectonic history · ([\d.]+) Myr/);
  const total=Number(development.maxTime||development.settings?.durationMyr||300);
  if(history)development.progress=Math.max(development.progress||0,Math.min(.94,Number(history[1])/Math.max(1,Number(history[2]))*.94));
  else if(elapsed)development.progress=Math.max(development.progress||0,Math.min(.94,Number(elapsed[1])/Math.max(1,total)*.94));
  updateTectonicUi(development);
 }else if(data.type==="preview"||data.type==="surface"){
  state.renderer?.uploadPlanetColors(data.width,data.height,new Uint8Array(data.pixels));
  development.currentTime=data.time??development.currentTime??0;
  const maxTime=Number(development.maxTime||development.settings?.durationMyr||300);
  $("tectonic-time").max=String(maxTime);$("tectonic-time").value=String(Math.max(0,development.currentTime));
  $("tectonic-time-label").textContent=formatGeologicTime(Math.max(0,maxTime-development.currentTime));
  if(data.type==="surface"){
   development.activeLayer=data.layer;development.status=data.layer+" · "+formatGeologicTime(Math.max(0,maxTime-development.currentTime));
   if(development.tectonicHistory){development.tectonicHistory.currentTime=development.currentTime;development.tectonicHistory.layer=data.layer;}
  }else{
   development.activeLayer="Satellite";
   if(data.phase==="archive"){
    const archiveProgress=Math.min(1,(Number(data.index)+1)/Math.max(1,Number(data.total)||1));
    development.progress=Math.max(development.progress||0,.94+.05*archiveProgress);
    if(development.tectonicHistory)development.tectonicHistory.currentTime=development.currentTime;
    development.status="ARCHIVING GEOLOGICAL VIEWS · "+Math.round(archiveProgress*100)+"% · "+formatGeologicTime(Math.max(0,maxTime-development.currentTime));
   }else{
    development.status=(data.phase==="simulation"?"OROGEN SATELLITE PREVIEW · ":"LIVE SATELLITE PREVIEW · ")+formatGeologicTime(Math.max(0,maxTime-development.currentTime));
   }
  }
  updateTectonicUi(development);
 }else if(data.type==="ready"){
  development.ready=true;development.building=true;development.progress=Math.max(development.progress||0,.94);
  development.maxTime=data.maxTime||development.settings?.durationMyr||300;development.timeStep=data.timeStep||10;
  const h=development.tectonicHistory;
  if(h?.enabled){
   h.ready=true;h.maxTime=development.maxTime;h.timeStep=development.timeStep;
   if(h.currentTime==null)h.currentTime=data.initialTime??development.maxTime;
   h.currentTime=Math.max(0,Math.min(development.maxTime,Number(h.currentTime)));
  }else development.currentTime=data.initialTime??development.maxTime;
  const layer=$("tectonic-layer");layer.replaceChildren();
  (data.layers||["Satellite","Terrain","Hillshade","Belts","Ridges only","Far field","Crust type","Mantle","Erosion rate","Plates"]).forEach(name=>layer.add(new Option(name,name)));
  const desired=h?.enabled?h.layer:"Satellite";
  layer.value=[...layer.options].some(option=>option.value===desired)?desired:"Satellite";
  if(h)h.layer=layer.value;
  development.currentTime=h?.enabled?h.currentTime:development.currentTime;
  $("tectonic-time").min="0";$("tectonic-time").max=String(development.maxTime);$("tectonic-time").step=String(development.timeStep);
  $("tectonic-time").value=String(Math.max(0,development.currentTime));
  if(h){h.missing=false;h.persisted=Boolean(h.persisted);}
  development.status="GEOLOGICAL HISTORY COMPLETE · BUILDING PRESENT-DAY SURFACE";
  updateTectonicUi(development);
  try{WorldOrogenBridge.render({time:development.currentTime,layer:layer.value,width:2048});}
  catch(error){console.error(error);toast(error.message||"Could not render the completed history.");}
 }else if(data.type==="render-progress"){
  development.status="RENDERING "+(development.activeLayer||$("tectonic-layer").value).toUpperCase()+" · "+Math.round(data.progress*100)+"%";
  updateTectonicUi(development);
 }else if(data.type==="error"){
  development.building=false;development.ready=false;development.error=data.message||"Geological simulation failed.";development.status=development.error;
  updateTectonicUi(development);console.error(data.stack||data.message);toast(development.error);
 }
}
async function startTectonics(){
 const development=state.development;if(!development||development.building||development.buildingWorld)return;
 if(!globalThis.WorldOrogenBridge)throw new Error("The World Orogen worker module is not loaded yet.");
 stopTectonicLoop();
 development.settings=currentPlanetSettings();
 const durationMyr=Math.max(100,Math.min(1000,Number($("simulation-age")?.value||development.settings.durationMyr||300)));
 development.settings.durationMyr=durationMyr;
 const seed=String(development.settings.seed??(String(state.system?.seed??"world-001")+"|"+development.planetId));
 const initialConditions=buildInitialConditions(development,development.settings);
 const quality={fast:{simCells:20000,terrainCells:160000},balanced:{simCells:40000,terrainCells:160000},best:{simCells:80000,terrainCells:640000}}[development.settings.quality]||{simCells:20000,terrainCells:160000};
 development.orogenResult=null;development.view="satellite";development.building=true;development.buildingWorld=false;
 development.ready=false;development.completed=false;development.progress=0;development.error=null;
 development.status="INITIALIZING THE PLANET'S GEOLOGICAL HISTORY…";development.maxTime=durationMyr;development.currentTime=0;
 development.tectonicHistory={enabled:true,seed,simCells:quality.simCells,terrainCells:quality.terrainCells,
  durationMyr,initialConditions,currentTime:0,layer:"Satellite",appliedTime:null,ready:false,persisted:false,completed:false,
  maxTime:durationMyr,timeStep:10};
 state.renderer?.clearPlanetSurface();state.renderer?.setPlanetAtmosphere(development.settings);
 $("tectonic-time").min="0";$("tectonic-time").max=String(durationMyr);$("tectonic-time").step="10";$("tectonic-time").value="0";
 updateGenerationUi(development);updateTectonicUi(development);
 try{
  await WorldOrogenBridge.start({seed,simCells:quality.simCells,terrainCells:quality.terrainCells,durationMyr,initialConditions},handleOrogenMessage);
  if(state.development!==development)return;
  development.status="SAVING GEOLOGICAL AND PALEOCLIMATE HISTORY…";updateTectonicUi(development);
  const historyData=await WorldOrogenBridge.snapshot();
  if(state.development!==development)return;
  await WorldStorage.savePlanetHistory(state.world.id,development.planetId,{
   formatVersion:2,seed,simCells:quality.simCells,terrainCells:quality.terrainCells,
   durationMyr,initialConditions,mesh:historyData.mesh,frames:historyData.frames,steps:historyData.steps,
   maxTime:historyData.maxTime,timeStep:historyData.timeStep,initialTime:historyData.initialTime,
   events:historyData.events,climate:historyData.climate,satellite:historyData.satellite,views:historyData.views
  });
  const h=development.tectonicHistory;
  h.missing=false;h.persisted=true;h.ready=true;h.maxTime=historyData.maxTime;h.timeStep=historyData.timeStep;
  h.currentTime=historyData.initialTime??historyData.maxTime;
  development.currentTime=h.currentTime;development.maxTime=h.maxTime;development.ready=true;
  $("tectonic-time").max=String(h.maxTime);$("tectonic-time").step=String(h.timeStep);$("tectonic-time").value=String(h.currentTime);
  $("tectonic-time-label").textContent="Present";
  development.status="HISTORY SAVED · FINALIZING THE PRESENT-DAY SURFACE";development.progress=.96;
  await ensureTectonicTerrainApplied(development);
  if(state.development!==development)return;
  h.completed=true;development.completed=true;development.building=false;development.ready=true;development.progress=1;
  development.status="WORLD CREATED · GEOLOGICAL AND CLIMATE HISTORY SAVED";
  await persistTectonicHistory(development);
  
  updateGenerationUi(development);updateTectonicUi(development);
  toast("World created. Geological history and time-aligned paleoclimate data saved.");
 }catch(error){
  if(state.development!==development)return;
  development.building=false;development.error=error.message||"World creation failed.";
  development.generationError=development.error;
  if(development.tectonicHistory&&development.tectonicHistory.persisted&&development.orogenResult){
   development.tectonicHistory.persistError=true;
   development.status="HISTORY SAVED · FINISHED SURFACE SAVE FAILED · "+development.error;
  }else if(development.tectonicHistory&&!development.tectonicHistory.persisted&&development.ready){
   development.tectonicHistory.persistError=true;development.status="HISTORY BUILT IN MEMORY · SAVE FAILED · "+development.error;
  }
  updateGenerationUi(development);updateTectonicUi(development);toast(development.error);
 }
}
function cancelTectonics(){
 const development=state.development;if(!development)return;
 stopTectonicLoop();development.building=false;development.ready=false;development.status="BUILD CANCELLED";development.progress=0;
 development.error=null;state.renderer?.clearPlanetSurface();updateTectonicUi(development);
}
function requestOrogenRender(){
 const development=state.development;if(!development||!development.ready||development.buildingWorld||development.building)return;
 const maxTime=Number(development.maxTime||development.settings?.durationMyr||300);
 const time=Math.max(0,Math.min(maxTime,Number($("tectonic-time").value)||0));
 const age=Math.max(0,maxTime-time),layer=$("tectonic-layer").value;
 development.currentTime=time;development.activeLayer=layer;
 if(development.tectonicHistory){development.tectonicHistory.currentTime=time;development.tectonicHistory.layer=layer;}
 $("tectonic-time-label").textContent=formatGeologicTime(age);
 try{WorldOrogenBridge.render({time,layer,width:2048});}
 catch(error){console.error(error);toast(error.message||"Could not render selected layer.");}
}
function tickTectonics(timestamp){
 const development=state.development;if(!development||!development.playing||!development.ready||development.buildingWorld||development.building)return;
 if(!development.lastTimestamp)development.lastTimestamp=timestamp;
 development.accumulator+=(timestamp-development.lastTimestamp)*(Number($("simulation-speed").value)||5)/1000;
 development.lastTimestamp=timestamp;
 const step=development.timeStep||10;
 if(development.accumulator>=step){
  const advance=Math.floor(development.accumulator/step)*step;
  development.accumulator-=advance;
  const next=Math.min(development.maxTime,development.currentTime+advance);
  development.currentTime=next;$("tectonic-time").value=String(next);requestOrogenRender();
  if(next>=development.maxTime){development.playing=false;development.frame=null;updateTectonicUi(development);persistTectonicHistory(development).catch(error=>console.error(error));return;}
 }
 updateTectonicUi(development);
 development.frame=requestAnimationFrame(tickTectonics);
}
function playTectonics(){
 const development=state.development;if(!development||!development.ready||development.playing)return;
 if(development.currentTime>=development.maxTime){development.currentTime=0;$("tectonic-time").value="0";requestOrogenRender();}
 development.playing=true;development.lastTimestamp=0;development.accumulator=0;updateTectonicUi(development);
 development.frame=requestAnimationFrame(tickTectonics);
}
function pauseTectonics(){
 const development=state.development;if(!development)return;
 if(development.frame)cancelAnimationFrame(development.frame);
 development.frame=null;development.playing=false;development.lastTimestamp=0;updateTectonicUi(development);
 persistTectonicHistory(development).catch(error=>console.error(error));
}
async function exitPlanetDevelopment(){
 const development=state.development;if(!development)return;
 try{
  if(development.orogenResult){
   await persistPlanetResult();
   if(development.tectonicHistory?.ready){
    const satellite=await WorldOrogenBridge.render({time:development.tectonicHistory.maxTime,layer:"Satellite",width:2048});
    state.renderer?.cacheDevelopedPlanetSurface(development.planetId,satellite.width,satellite.height,satellite.pixels);
   }else{
    const satellite=await paintOrogenView(development.orogenResult,"satellite",{season:"year",clouds:true});
    state.renderer?.cacheDevelopedPlanetSurface(development.planetId,satellite.width,satellite.height,satellite.pixels,satellite.cloudWidth,satellite.cloudHeight,satellite.cloudLayers);
   }
  }
  await persistTectonicHistory(development);
 }catch(error){console.error(error);toast("Planet data could not be fully saved: "+(error.message||"storage error"));}
 stopTectonicLoop();
 state.renderer?.endPlanetDevelopment();
 try{
  if(state.world){
   const stageStates=Object.assign({},state.world.stageStates||{},{planet:development.ready||development.orogenResult?"complete":"ready"});
   const planetStates=Object.assign({},state.world.planetStates||{});
   planetStates[development.planetId]=Object.assign({},planetStates[development.planetId]||{},{
    settings:development.settings,
    tectonicHistory:development.tectonicHistory?.enabled?tectonicHistorySnapshot(development):planetStates[development.planetId]?.tectonicHistory||null
   });
   state.world=await WorldStorage.updateWorld(state.world.id,{
    currentStage:"system",stageStates,planetSettings:development.settings,planetStates
   });
  }
 }catch(error){console.error(error);toast(error.message||"Could not save stage transition.");}
 state.development=null;
 render();toast("Returned to the solar system.");
}

function updateRanges(){
 $("planet-count-value").textContent=$("planet-count").value;
 $("habitable-world-count-value").textContent=$("habitable-world-count").value;
 $("age-value").textContent=Number($("age").value).toFixed(1)+" Gyr";
 const exposure=Number($("exposure-modifier").value),multiplier=Math.pow(10,exposure);
 $("exposure-modifier-value").textContent=(exposure>0?"+":"")+exposure.toFixed(2)+" · ×"+multiplier.toFixed(2);
}
async function start(){
 let startupProjectId=null;
 try{
  await WorldStorage.open();await refreshList();
  const projects=await WorldStorage.listWorlds();
  if(projects.length){
   const lastOpened=await WorldStorage.getSetting("lastOpenedWorldId");
   const preferred=projects.find(world=>world.id===lastOpened)||projects[0];
   startupProjectId=preferred.id;
   $("saved-projects").value=preferred.id;$("open-project").disabled=false;
   await beginProjectLoading("Initializing graphics and preparing your last project…");
  }
 }catch(error){console.error(error);toast(error.message||"Local project storage is unavailable.");}
 try{
  if(state.projectLoading)updateProjectLoading(6,"Initializing the graphics renderer…");
  state.renderer=await WorldRenderer.create($("solar-view"),message=>{$("renderer-status").textContent=message;},$("orbit-overlay"),handlePicked,elapsedDays=>{$("animation-time").textContent=formatSimulationTime(elapsedDays);});
  state.renderer.setAnimationSpeed(animationSpeedDaysPerSecond());
  state.renderer.setObjectRotation($("object-rotation").checked);
  $("renderer-message").classList.add("hidden");
 }catch(error){
  console.error(error);$("renderer-message").textContent=error.message||"WebGPU renderer initialization failed.";$("renderer-status").textContent="RENDERER UNAVAILABLE";
 }
 const framingObserver=new ResizeObserver(updatePlanetViewportFraming);
 framingObserver.observe($("scene-workspace"));
 framingObserver.observe($("planet-development"));
 $("planet-development").addEventListener("toggle",updatePlanetViewportFraming);
 window.addEventListener("resize",updatePlanetViewportFraming);
 document.addEventListener("visibilitychange",()=>{
  if(!document.hidden)return;
  if(metaphysicsSaveTimer!==null)flushMetaphysicsSave().catch(error=>console.error(error));
  if(state.renderer?.animationStatus().playing){state.renderer.setAnimationPlaying(false);updateAnimationControls();}
  if(state.development?.tectonicHistory?.enabled){if(state.development.playing)pauseTectonics();else persistTectonicHistory().catch(error=>console.error(error));}
 });
 updatePlanetViewportFraming();
 $("generate").addEventListener("click",generate);
 $("continue-to-system").addEventListener("click",continueToSolarSystem);
 $("back-to-metaphysics").addEventListener("click",()=>returnToMetaphysics().catch(error=>{console.error(error);toast(error.message||"Could not return to metaphysics.");}));
 $("elaborate-metaphysics").addEventListener("click",()=>elaborateMetaphysics().catch(error=>{console.error(error);$("metaphysics-ai-status").textContent=error.message||"AI elaboration failed.";toast(error.message||"Could not elaborate metaphysics.");}));
 for(const id of ["metaphysics-description","world-label-image-prompt","world-label-negative-prompt","world-label-guidance","world-label-seed"]){
  const field=$(id);
  field.addEventListener("input",scheduleMetaphysicsSave);
  field.addEventListener("change",()=>saveMetaphysicsDraft().catch(error=>{
   console.error(error);$("metaphysics-save-status").textContent="Save failed: "+(error.message||"unknown error");toast(error.message||"Could not save metaphysics.");
  }));
 }
 $("world-label-resolution").addEventListener("change",()=>saveMetaphysicsDraft().catch(error=>{
  console.error(error);$("metaphysics-save-status").textContent="Save failed: "+(error.message||"unknown error");toast(error.message||"Could not save metaphysics.");
 }));
 $("upload-world-label").addEventListener("click",()=>$("world-label-file").click());
 $("world-label-file").addEventListener("change",async event=>{
  const file=event.target.files&&event.target.files[0];if(!file)return;
  try{
   if(!["image/png","image/jpeg","image/webp","image/gif"].includes(file.type))throw new Error("Choose a PNG, JPEG, WebP, or GIF image.");
   $("world-label-status").textContent="Saving uploaded image…";
   await saveWorldLabelImage(file,file.name);
  }catch(error){console.error(error);$("world-label-status").textContent=error.message||"Image upload failed.";toast(error.message||"Could not upload the world label image.");}
  finally{event.target.value="";}
 });
 $("generate-world-label").addEventListener("click",()=>generateWorldLabel().catch(error=>{console.error(error);$("world-label-status").textContent=error.message||"Image generation failed.";toast(error.message||"Could not generate the world label image.");}));
 $("open-project").addEventListener("click",openProject);
 $("saved-projects").addEventListener("change",()=>$("open-project").disabled=!$("saved-projects").value);
 $("project-name").addEventListener("change",async()=>{
  const name=$("project-name").value.trim()||"Untitled world";$("project-name").value=name;
  if(!state.world)return;
  try{state.world=await WorldStorage.updateWorld(state.world.id,{name});await refreshList();header();toast("Project name saved.");}
  catch(error){console.error(error);toast(error.message||"Could not save project name.");}
 });
 $("new-project").addEventListener("click",()=>newProject().catch(error=>{console.error(error);toast(error.message||"Could not start a new project.");}));
 $("delete-project").addEventListener("click",deleteCurrentWorld);
 $("export-project").addEventListener("click",exportProject);
 $("animate-system").addEventListener("click",()=>{
  if(!state.renderer||!state.system||state.development)return;
  const playing=!state.renderer.animationStatus().playing;
  state.renderer.setAnimationPlaying(playing);updateAnimationControls();
 });
 $("animation-speed").addEventListener("input",()=>{
  const speed=animationSpeedDaysPerSecond();state.renderer?.setAnimationSpeed(speed);updateAnimationSpeedLabel();
 });
 $("object-rotation").addEventListener("change",event=>state.renderer?.setObjectRotation(event.target.checked));
 const updateCentralObjectControls=()=>{const blackHole=$("central-system-mode").value.startsWith("black-hole");$("star-class").disabled=blackHole;$("black-hole-mass").disabled=!blackHole;$("black-hole-spin").disabled=!blackHole;$("accessory-star-one").disabled=false;$("accessory-star-two").disabled=false;$("habitable-world-count").disabled=false;$("habitable-moon-possibility").disabled=blackHole;};
 $("black-hole-mass").addEventListener("input",()=>{$("black-hole-mass-value").textContent=$("black-hole-mass").value+" M☉";});
 $("black-hole-spin").addEventListener("input",()=>{$("black-hole-spin-value").textContent=Number($("black-hole-spin").value).toFixed(2);});
 $("central-system-mode").addEventListener("change",updateCentralObjectControls);updateCentralObjectControls();
 $("reset-view").addEventListener("click",()=>{if(state.development)exitPlanetDevelopment();else state.renderer?.focusSun();});
 $("close-inspector").addEventListener("click",()=>{if(state.development)exitPlanetDevelopment();else state.renderer?.focusSun();});
 $("show-orbital-guides").addEventListener("change",event=>state.renderer?.setOrbitalGuidesVisible(event.target.checked));
 $("atmosphere-preview").addEventListener("change",event=>state.renderer?.setAtmospherePreview(event.target.checked));
 $("volumetric-accretion-disk").addEventListener("change",event=>state.renderer?.setVolumetricAccretionDisk(event.target.checked));
 $("black-hole-quality").addEventListener("change",event=>state.renderer?.setBlackHoleQuality(Number(event.target.value)));
  $("night-darkness").addEventListener("input",event=>{
   const value=Number(event.target.value);$("night-darkness-value").textContent=value+"%";
   state.renderer?.setNightSideDarkness(value);
  });
 $("exposure-modifier").addEventListener("input",event=>{
  const value=Number(event.target.value),multiplier=Math.pow(10,value);
  $("exposure-modifier-value").textContent=(value>0?"+":"")+value.toFixed(2)+" · ×"+multiplier.toFixed(2);
  state.renderer?.setExposureModifier(value);
 });

 $("system-hierarchy").addEventListener("click",event=>{
  const historyButton=event.target.closest("[data-system-history]");
  if(historyButton){
   if(historyButton.disabled)return;
   if(historyButton.dataset.systemHistory==="undo")undoSystemEdit().catch(error=>toast(error.message||"Undo failed."));
   else redoSystemEdit().catch(error=>toast(error.message||"Redo failed."));
   return;
  }
  const action=event.target.closest("[data-hierarchy-action]");
  const row=event.target.closest("[data-hierarchy-id]");
  if(action&&row){
   if(row.dataset.hierarchyId!=="__circumsystem__")state.selected=row.dataset.hierarchyId;
   performSystemEditorAction(action.dataset.hierarchyAction);
   return;
  }
  if(!row)return;
  if(!event.target.closest("[data-hierarchy-select]"))return;
  state.selected=row.dataset.hierarchyId;
  const kind=row.dataset.hierarchyKind;
  if(kind==="star")state.renderer?.focusStar(state.selected);
  else state.renderer?.focusPlanet(state.selected);
  renderInspector();renderHierarchy();
 });
 $("inspector").addEventListener("change",event=>{
  const addGas=event.target.closest("[data-atmosphere-add-gas]");
  if(!addGas||!addGas.value)return;
  const gas=addGas.value;addGas.value="";
  applySystemPropertyEdit(state.selected,"atmosphereAddGas."+gas,true);
 });
 $("inspector").addEventListener("click",event=>{
  const removeGas=event.target.closest("[data-remove-atmosphere-gas]");
  if(removeGas){applySystemPropertyEdit(state.selected,"atmosphereRemoveGas."+removeGas.dataset.removeAtmosphereGas,true);return;}
  const toggle=event.target.closest("[data-edit-toggle-key]");if(toggle){applySystemPropertyEdit(state.selected,toggle.dataset.editToggleKey,toggle.dataset.editToggleValue!=="true");return;}
  const choice=event.target.closest("[data-edit-choice-key]");if(choice){beginInlineChoiceEdit(choice);return;}
  const edit=event.target.closest("[data-edit-key]");if(edit){beginInlinePropertyEdit(edit);return;}
  const editorAction=event.target.closest("[data-editor-action]");if(editorAction){performSystemEditorAction(editorAction.dataset.editorAction);return;}
  const satellite=event.target.closest("[data-satellite-id]");
  if(satellite){state.renderer?.focusPlanet(satellite.dataset.satelliteId);return;}
  const button=event.target.closest("#make-primary");
  if(button)selectPrimaryPlanet(state.selected);
 });
 $("open-resources-viewer").addEventListener("click",()=>enterResourcesViewer().catch(error=>{console.error(error);toast(error.message||"Could not open the Resources viewer.");}));
 $("start-tectonics").addEventListener("click",()=>startTectonics().catch(error=>{console.error(error);toast(error.message||"Could not start tectonic history.");}));
 $("cancel-tectonics").addEventListener("click",cancelTectonics);
 $("play-tectonics").addEventListener("click",playTectonics);
 $("pause-tectonics").addEventListener("click",pauseTectonics);
 $("tectonic-layer").addEventListener("change",()=>{requestOrogenRender();persistTectonicHistory().catch(error=>console.error(error));});
 $("tectonic-time").addEventListener("input",()=>{const time=Number($("tectonic-time").value),maxTime=state.development?.maxTime||300,age=Math.max(0,maxTime-time);$("tectonic-time-label").textContent=formatGeologicTime(age);if(state.development)state.development.currentTime=time;requestOrogenRender();});
 $("tectonic-time").addEventListener("change",()=>persistTectonicHistory().catch(error=>console.error(error)));
 $("simulation-speed").addEventListener("change",()=>{if(state.development)state.development.settings.speed=Number($("simulation-speed").value);});
 $("exit-development").addEventListener("click",exitPlanetDevelopment);
 $("surface-seed").addEventListener("change",()=>{
  const development=state.development;if(!development)return;
  const fallback=String(state.system?.seed||state.world?.seed||"world-001")+"|"+development.planetId;
  development.settings.seed=$("surface-seed").value.trim()||fallback;
  $("surface-seed").value=development.settings.seed;
 });
 $("atmosphere-pressure").addEventListener("input",()=>{const value=Number($("atmosphere-pressure").value);$("atmosphere-pressure-value").textContent=value.toFixed(2)+" bar";if(state.development){state.development.settings.pressureBar=value;state.renderer?.setPlanetAtmosphere({pressureBar:value,surfaceTemperatureK:Number($("surface-temperature").value)});}});
 $("surface-temperature").addEventListener("input",()=>{const value=Number($("surface-temperature").value);$("surface-temperature-value").textContent=value+" K";if(state.development){state.development.settings.surfaceTemperatureK=value;state.renderer?.setPlanetAtmosphere({pressureBar:Number($("atmosphere-pressure").value),surfaceTemperatureK:value});}});
 $("skybox-file").addEventListener("change",async event=>{
  const file=event.target.files&&event.target.files[0];if(!file||!state.renderer)return;
  try{await state.renderer.loadEnvironment(file);}catch(error){console.error(error);toast(error.message||"Could not load skybox.");}
  event.target.value="";
 });
 $("build-new-world").addEventListener("click",()=>buildNewWorld().catch(error=>{console.error(error);toast(error.message||"Could not build the world.");}));
 $("reapply-terrain").addEventListener("click",()=>reapplyWorldTerrain().catch(error=>{console.error(error);toast(error.message||"Could not reapply terrain.");}));
 $("load-planet").addEventListener("click",()=>loadPlanetCode().catch(error=>{console.error(error);toast(error.message||"Could not load this planet code.");}));
 const rangeLabels={
  "world-detail":v=>number(v,0),"world-irregularity":v=>number(v,2),"world-plates":v=>number(v,0),
  "world-continents":v=>number(v,0),"world-roughness":v=>number(v,2),"world-variety":v=>number(v,2),
  "world-land":v=>Math.round(v*100)+"%","terrain-warp":v=>number(v,2),"terrain-smoothing":v=>number(v,2),
  "terrain-glacial":v=>number(v,2),"terrain-hydraulic":v=>number(v,2),"terrain-thermal":v=>number(v,2),
  "terrain-ridges":v=>number(v,2),"climate-greenhouse":v=>(v>0?"+":"")+number(v,1)+" W/m²",
  "climate-precipitation":v=>(v>0?"+":"")+Math.round(v*100)+"%"
 };
 for(const [id,format] of Object.entries(rangeLabels))$(id).addEventListener("input",()=>$(id+"-value").textContent=format(Number($(id).value)));
 $("atmosphere-pressure").addEventListener("input",()=>{
  const value=Number($("atmosphere-pressure").value);$("atmosphere-pressure-value").textContent=number(value,2)+" bar";
  if(state.development){state.development.settings.pressureBar=value;state.renderer?.setPlanetAtmosphere({pressureBar:value,surfaceTemperatureK:Number($("surface-temperature").value)});}
 });
 $("surface-temperature").addEventListener("input",()=>{
  const value=Number($("surface-temperature").value);$("surface-temperature-value").textContent=Math.round(value)+" K";
  if(state.development){state.development.settings.surfaceTemperatureK=value;state.renderer?.setPlanetAtmosphere({pressureBar:Number($("atmosphere-pressure").value),surfaceTemperatureK:value});}
 });
 const climateInitialConditionChanged=()=>{
  if(!state.development)return;
  state.development.settings=currentPlanetSettings();
  if(state.development.completed)toast("Climate controls are initial conditions. Recreate World to apply them to the full geological and paleoclimate history.");
 };
 $("climate-greenhouse").addEventListener("change",climateInitialConditionChanged);
 $("climate-precipitation").addEventListener("change",climateInitialConditionChanged);
 $("planet-count").addEventListener("input",updateRanges);$("habitable-world-count").addEventListener("input",updateRanges);$("age").addEventListener("input",updateRanges);
 updateRanges();header();
 if(startupProjectId){
  $("saved-projects").value=startupProjectId;
  await openProject();
 }
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();
})();