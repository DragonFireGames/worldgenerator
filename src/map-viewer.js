import { paintOrogenView, setFarmingTechniques, farmingTechniques } from "./orogen-display.js";
import { AGES } from "../vendor/world-orogen/full/v2/js/geology/ages.js";
import { RESOURCE_SOURCES, paintCustomResource } from "./resource-catalog.js";
import { mountBiospherePanels } from "./biosphere-viewer.js";
import { mountCivilizationPanels } from "./civilization-viewer.js";
import {
 normalizeMagicalConfiguration,paintMagicalResource,createMagicalField,
 MAGICAL_FIELD_DEFINITIONS,MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND,MAGICAL_DERIVED_OPERATIONS,MAGICAL_BIO_COMPONENTS,
 MAGICAL_MATERIAL_CATEGORIES,MAGICAL_DEPOSIT_HOSTS,VECTOR_DISPLAY_DEFAULTS
} from "./magical-resources.js";

const MAP_WIDTH=2048;
const LAYERS=["Satellite","Terrain","Climate","Geology","Food","Heightmap","Plates","Magic"];
const CIVILIZATION_VIEWS=["Settlements","Politics","Cultures","Languages","Economy","Resources","Trade","Technology","Religion","People"];
function civilizationYearLabelForMap(year){return year<=0?(1-year)+" BC":year+" AD";}
function createElement(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text!==undefined)element.textContent=text;
 return element;
}
function makeButton(label,className,title){
 const button=createElement("button",className,label);button.type="button";if(title)button.title=title;return button;
}
function createViewerPanel(title,description,position){
 const panel=createElement("aside","atlas-side-panel "+position);
 const heading=createElement("div","atlas-side-panel-heading");
 const closeButton=makeButton("×","atlas-side-panel-close","Close panel");
 closeButton.setAttribute("aria-label","Close "+title.toLowerCase());
 heading.append(createElement("strong","atlas-side-panel-title",title),closeButton);
 const body=createElement("div","atlas-side-panel-body");
 body.append(createElement("div","atlas-panel-placeholder",description));
 panel.append(heading,body);
 return {panel,closeButton};
}
function formatGeologicTime(time){
 if(time<=1e-3)return "Present";
 if(time>=1000)return (time/1000).toFixed(time>=10000?0:2)+" billion years ago";
 if(time>=1)return Math.round(time)+" million years ago";
 return Math.round(time*1000)+" thousand years ago";
}
function createSurfaceBlob(surface){
 const canvas=document.createElement("canvas");canvas.width=surface.width;canvas.height=surface.height;
 const context=canvas.getContext("2d",{alpha:false}),image=context.createImageData(surface.width,surface.height);
 image.data.set(surface.pixels);context.putImageData(image,0,0);
 return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not encode Orogen surface image.")),"image/png"));
}
function createSelectControl(parent,label,entries){
 const field=createElement("label","atlas-control");
 field.append(createElement("span","atlas-control-label",label));
 const select=createElement("select","atlas-layer-select");
 for(const [value,text] of entries){
  const option=createElement("option","",text);option.value=value;select.append(option);
 }
 field.append(select);parent.append(field);return select;
}
function createCheckControl(parent,label,checked){
 const field=createElement("label","atlas-map-check",label),input=createElement("input");
 input.type="checkbox";input.checked=Boolean(checked);field.prepend(input);parent.append(field);return input;
}
function createEqualEarthRenderer(canvas){
 const gl=canvas.getContext("webgl2",{alpha:false,antialias:true,powerPreference:"high-performance"});
 if(!gl)throw new Error("WebGL 2 is required to display the geological map.");
 const vertexSource=`#version 300 es
 in vec2 position;
 out vec2 mapUv;
 void main(){mapUv=position*.5+.5;gl_Position=vec4(position,0.0,1.0);}`;
 const fragmentSource=`#version 300 es
 precision highp float;
 in vec2 mapUv;
 uniform sampler2D sourceMap;
 uniform float viewportAspect;
 uniform float centralMeridian;
 uniform float projectionMode;
 uniform float showLatitudes;
 uniform float showLongitudes;
 uniform float flipPoles;
 out vec4 outputColour;
 const float PI=3.141592653589793;
 const float A1=1.340264;
 const float A2=-.081106;
 const float A3=.000893;
 const float A4=.003796;
 void main(){
  vec2 projected=mapUv*2.0-1.0;
  float mapAspect=projectionMode<.5?2.0:2.055;
  if(viewportAspect>mapAspect){projected.x*=viewportAspect/mapAspect;}else{projected.y*=mapAspect/viewportAspect;}
  if(abs(projected.x)>1.0||abs(projected.y)>1.0){outputColour=vec4(.008,.018,.026,1.0);return;}
  float longitude,latitude;
  if(projectionMode<.5){
   longitude=projected.x*PI;
   latitude=projected.y*PI*.5;
  }else{
   float x=projected.x*2.70663;
   float y=projected.y*1.31736;
   float theta=y;
   for(int i=0;i<6;i++){
    float t2=theta*theta,t6=t2*t2*t2,t8=t6*t2;
    float value=theta*(A1+A2*t2+A3*t6+A4*t8)-y;
    float derivative=A1+3.0*A2*t2+7.0*A3*t6+9.0*A4*t8;
    theta-=value/derivative;
   }
   float t2=theta*theta,t6=t2*t2*t2,t8=t6*t2;
   float denominator=3.0*(A1+3.0*A2*t2+7.0*A3*t6+9.0*A4*t8);
   latitude=asin(clamp(2.0/sqrt(3.0)*sin(theta),-1.0,1.0));
   longitude=x*denominator/(2.0*sqrt(3.0)*cos(theta));
   if(abs(longitude)>PI||abs(latitude)>PI*.5){outputColour=vec4(.008,.018,.026,1.0);return;}
  }
  float sourceLatitude=flipPoles>.5?-latitude:latitude;
  vec2 sourceUv=vec2(fract((longitude+centralMeridian)/(2.0*PI)+.5),.5-sourceLatitude/PI);
  vec4 colour=texture(sourceMap,sourceUv);
  float longitudeWidth=max(fwidth(sin(longitude*12.0))*1.5,.00001);
  float latitudeWidth=max(fwidth(sin(latitude*12.0))*1.5,.00001);
  float longitudeLine=1.0-smoothstep(longitudeWidth,longitudeWidth*2.0,abs(sin(longitude*12.0)));
  float latitudeLine=1.0-smoothstep(latitudeWidth,latitudeWidth*2.0,abs(sin(latitude*12.0)));
  float grid=max(showLongitudes*longitudeLine,showLatitudes*latitudeLine);
  colour.rgb=mix(colour.rgb,vec3(.72,.84,.88),grid*.38);
  outputColour=colour;
 }`;
 const compile=(type,source)=>{
  const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(shader)||"Unknown shader compilation error.";gl.deleteShader(shader);throw new Error("Geological map shader failed: "+message);}
  return shader;
 };
 const program=gl.createProgram(),vertex=compile(gl.VERTEX_SHADER,vertexSource),fragment=compile(gl.FRAGMENT_SHADER,fragmentSource);
 gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error("Geological map renderer failed to link: "+(gl.getProgramInfoLog(program)||"Unknown link error."));
 gl.useProgram(program);
 const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
 const position=gl.getAttribLocation(program,"position");gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);
 const texture=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.uniform1i(gl.getUniformLocation(program,"sourceMap"),0);
 const aspectLocation=gl.getUniformLocation(program,"viewportAspect");
 const optionLocations={
  centralMeridian:gl.getUniformLocation(program,"centralMeridian"),
  projectionMode:gl.getUniformLocation(program,"projectionMode"),
  showLatitudes:gl.getUniformLocation(program,"showLatitudes"),
  showLongitudes:gl.getUniformLocation(program,"showLongitudes"),
  flipPoles:gl.getUniformLocation(program,"flipPoles")
 };
 let bitmap=null,disposed=false;
 const options={projection:"equal-earth",centralMeridian:0,latitudes:true,longitudes:true,flipPoles:false};
 function draw(){
  if(disposed)return;
  const bounds=canvas.getBoundingClientRect(),ratio=Math.min(2,window.devicePixelRatio||1);
  const width=Math.max(1,Math.round(bounds.width*ratio)),height=Math.max(1,Math.round(bounds.height*ratio));
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  gl.viewport(0,0,width,height);gl.uniform1f(aspectLocation,width/height);
  gl.uniform1f(optionLocations.centralMeridian,options.centralMeridian*Math.PI/180);
  gl.uniform1f(optionLocations.projectionMode,options.projection==="equal-earth"?1:0);
  gl.uniform1f(optionLocations.showLatitudes,options.latitudes?1:0);
  gl.uniform1f(optionLocations.showLongitudes,options.longitudes?1:0);
  gl.uniform1f(optionLocations.flipPoles,options.flipPoles?1:0);
  gl.clearColor(.008,.018,.026,1);gl.clear(gl.COLOR_BUFFER_BIT);
  if(bitmap)gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 }
 async function setSource(blob,isCurrent=()=>true){
  const nextBitmap=await createImageBitmap(blob);if(disposed||!isCurrent()){nextBitmap.close();return;}
  gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,nextBitmap);
  bitmap?.close();bitmap=nextBitmap;draw();
 }
 function setOptions(next){Object.assign(options,next);draw();}
 const observer=new ResizeObserver(draw);observer.observe(canvas);draw();
 return {setSource,setOptions,resize:draw,destroy(){disposed=true;observer.disconnect();bitmap?.close();gl.deleteTexture(texture);gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.deleteShader(vertex);gl.deleteShader(fragment);}};
}
async function buildAtlasFrames(world,planet,history,assets,layer,status){
 const seed=String(history.seed),maxTime=Number(history.maxTime||300),step=10;
 const prefix=planet.id+"|"+seed+"|"+Number(history.simCells)+"|"+Number(history.terrainCells)+"|equal-earth-v2-2048|"+layer+"|";
 const times=[];for(let time=0;time<=maxTime+1e-6;time+=step)times.push(Math.max(0,Math.round(time*1000)/1000));
 const roundedMax=Math.max(0,Math.round(maxTime*1000)/1000);
 if(times[times.length-1]!==roundedMax)times.push(roundedMax);
 const historyData=await WorldStorage.getPlanetHistory(world.id,planet.id);
 if(!historyData?.frames?.length)throw new Error("Saved tectonic history frames are missing.");
 const archived=historyData.views?.[layer.toLowerCase()];
 if(Array.isArray(archived)&&archived.length===times.length){
  status.textContent="LOADING ARCHIVED "+layer.toUpperCase()+" FRAMES";
  const byTime=new Map(archived.map(frame=>[Number(frame.time)||0,frame]));
  const frames=[];
  for(let index=0;index<times.length;index++){
   const time=times[index],saved=byTime.get(time);
   if(!saved)break;
   const blob=saved.blob||await createSurfaceBlob(saved);
   frames.push({time,blob});
   if(index%50===0)status.textContent="LOADING ARCHIVED "+layer.toUpperCase()+" · "+Math.round((index+1)/times.length*100)+"%";
  }
  if(frames.length===times.length)return frames;
 }
 const cache=new Map(assets.filter(asset=>asset.kind==="map-geology"&&asset.name.startsWith(prefix)).map(asset=>[Number(asset.name.slice(prefix.length)),asset.blob]));
 const missing=times.filter(time=>!cache.has(time));
 if(missing.length){
  status.textContent="PREPARING "+missing.length+" GEOLOGICAL FRAMES";
  await WorldOrogenBridge.restore({seed,simCells:Number(history.simCells),terrainCells:Number(history.terrainCells)},historyData,()=>{});
  try{
   for(let index=0;index<missing.length;index++){
    const time=missing[index],surface=await WorldOrogenBridge.render({time,layer,width:MAP_WIDTH});
    const blob=await createSurfaceBlob(surface);
    const savedAsset=await WorldStorage.saveAsset(world.id,"map-geology",prefix+time,blob);assets.push(savedAsset);cache.set(time,blob);
    status.textContent="RENDERING "+layer.toUpperCase()+" · "+Math.round((index+1)/missing.length*100)+"%";
   }
  }finally{WorldOrogenBridge.stop();}
 }
 return times.map(time=>({time,blob:cache.get(time)}));
}
export async function mountMapViewer({root,world,planet,parent,orogenResult,mode="resources",onFarmingTechniquesChange,onIntellectualSpeciesChange,onPrevious,onNext}){
 if(!root||root.id!=="map-viewer")throw new Error("The shared map viewer element is missing.");
 if(!["resources","biosphere","civilization"].includes(mode))throw new Error("Unknown map viewer mode: "+mode);
 const isCivilization=mode==="civilization";
 const hasSidePanels=mode==="biosphere"||isCivilization;
 if(!world?.id||!planet?.id)throw new Error("A saved world and selected planet are required.");
 const savedResourceData=await WorldStorage.getPlanetResources(world.id,planet.id);
 
 const magicalConfiguration=normalizeMagicalConfiguration(savedResourceData?.magical,planet);
 const customResources=(Array.isArray(savedResourceData?.definitions)?savedResourceData.definitions:[]).filter(definition=>
  definition&&typeof definition.id==="string"&&typeof definition.name==="string"&&definition.name.trim()&&
  Array.isArray(definition.sources)&&definition.sources.length&&definition.sources.every(source=>RESOURCE_SOURCES.some(item=>item.key===source.key))
 ).map(definition=>({
  id:definition.id,name:definition.name.trim(),category:String(definition.category||"other"),
  rgb:Array.isArray(definition.rgb)&&definition.rgb.length===3?definition.rgb.map(value=>Math.max(0,Math.min(255,Number(value)||0))):[190,150,90],
  combineMode:["maximum","weighted-sum","weighted-average"].includes(definition.combineMode)?definition.combineMode:"maximum",
  sources:definition.sources.map(source=>({key:source.key,weight:Math.max(0.05,Math.min(2,Number(source.weight)||1))}))
 }));
 let selectedResourceId=String(savedResourceData?.selectedResourceId||"builtin:all");
 if(selectedResourceId.startsWith("custom:")&&!customResources.some(item=>"custom:"+item.id===selectedResourceId))selectedResourceId="builtin:all";
 if(selectedResourceId!=="builtin:all"&&!RESOURCE_SOURCES.some(item=>item.key===selectedResourceId)&&!selectedResourceId.startsWith("custom:"))selectedResourceId="builtin:all";
 if(root.mapViewerCleanup)await root.mapViewerCleanup();
 const stageStates=Object.assign({},world.stageStates||{},{[mode]:"in-progress"});
 Object.assign(world,await WorldStorage.updateWorld(world.id,{currentStage:mode,stageStates}));
 root.replaceChildren();

 const workspace=createElement("div","atlas-workspace"),mapPane=createElement("section","atlas-map-pane"),mapStage=createElement("div","atlas-map-stage"),canvas=createElement("canvas","atlas-globe");
 canvas.setAttribute("aria-label","Projected planetary surface map");
 const toolbar=createElement("nav","atlas-toolbar");
 const planetButton=makeButton(planet.name||"Planet","atlas-toolbar-button","Planet details");
 const layerButton=makeButton("Satellite ▾","atlas-toolbar-button","Choose map layer");
 const mapButton=makeButton("Map ▾","atlas-toolbar-button","Map projection, coordinate grid, and orientation");
 const exportButton=makeButton("Export map","atlas-toolbar-button","Export the selected map as a lossless PNG");
 exportButton.disabled=true;
 const resourceButton=mode==="resources"?makeButton("Resources ▾","atlas-toolbar-button","Choose or create a geological resource map"):null;
 const magicButton=mode==="resources"?makeButton("Magic ▾","atlas-toolbar-button","Configure magical fields and materials"):null;
 const detailsButton=makeButton("ⓘ","atlas-toolbar-icon","Planet information");
 const previousButton=makeButton("‹","atlas-toolbar-icon",mode==="resources"?"Return to planet development":"Previous viewer");
 previousButton.setAttribute("aria-label",mode==="resources"?"Return to planet development":"Previous viewer");
 const nextButton=makeButton("›","atlas-toolbar-icon",mode==="civilization"?"No later viewer is available":"Next viewer");
 nextButton.setAttribute("aria-label",mode==="civilization"?"No later viewer is available":"Next viewer");
 nextButton.disabled=mode==="civilization";
 let rightToggleButton=null,bottomToggleButton=null;
 if(hasSidePanels){
  rightToggleButton=makeButton(isCivilization?"Network":"Tree","atlas-toolbar-button",isCivilization?"Show or hide the civilization structure panel":"Show or hide the evolutionary graph panel");
  bottomToggleButton=makeButton("Details","atlas-toolbar-button","Show or hide the details panel");
  rightToggleButton.setAttribute("aria-label",isCivilization?"Toggle civilization structure panel":"Toggle evolutionary graph panel");
  bottomToggleButton.setAttribute("aria-label",isCivilization?"Toggle culture and settlement details":"Toggle node inspector");
 }
 toolbar.append(planetButton,layerButton);
 if(resourceButton)toolbar.append(resourceButton);
 if(magicButton)toolbar.append(magicButton);
 toolbar.append(mapButton,exportButton,previousButton,nextButton);
 if(hasSidePanels)toolbar.append(rightToggleButton,bottomToggleButton);
 toolbar.append(detailsButton);

 const layerPopover=createElement("div","atlas-popover atlas-layer-popover");layerPopover.hidden=true;
 layerPopover.append(createElement("div","atlas-popover-title",isCivilization?"CIVILIZATION VIEWER":"MAP LAYER"));
 const layerChoices=isCivilization?CIVILIZATION_VIEWS:(mode==="resources"?LAYERS:LAYERS.filter(layer=>layer!=="Magic"));
 const layerSelect=createSelectControl(layerPopover,"View",layerChoices.map(layer=>[layer,layer]));

 const satelliteOptions=createElement("div","atlas-layer-options");
 const satelliteSource=createSelectControl(satelliteOptions,"Satellite source",[
  ["history","Historical timeline"],["present","Finished surface"]
 ]);
 const satelliteSeason=createSelectControl(satelliteOptions,"Season",[
  ["year","Annual"],["jan","January"],["jul","July"]
 ]);
 const satelliteSeasonField=satelliteSeason.parentElement;
 layerPopover.append(satelliteOptions);

 const climateOptions=createElement("div","atlas-layer-options");climateOptions.hidden=true;
 const climateLayer=createSelectControl(climateOptions,"Climate layer",[
  ["koppen","Köppen zones"],["temperature","Temperature"],["rain","Precipitation"],["wind","Wind speed"],
  ["currents","Ocean currents"],["pressure","Pressure"],["upwelling","Ocean upwelling"],["ice","Sea ice"],
  ["aridity","Aridity"],["growing","Growing season"],["rainSeason","Rainfall seasonality"]
 ]);
 const climateSeason=createSelectControl(climateOptions,"Season",[
  ["year","Annual"],["jan","January"],["jul","July"]
 ]);
 layerPopover.append(climateOptions);

 const geologyOptions=createElement("div","atlas-layer-options");geologyOptions.hidden=true;
 const geologyLayer=createSelectControl(geologyOptions,"Geology layer",[
  ["geoRocks","Rock types"],["geoDeposits","Mineral deposits"],["geoAges","Resource ages"]
 ]);
 const ageOptions=createElement("div","atlas-layer-options");ageOptions.hidden=true;
 const ageSelect=createSelectControl(ageOptions,"Technological age",AGES.map(age=>[age.id,age.name]));
 const ageResourceSelect=createSelectControl(ageOptions,"Resource",[]);
 function updateAgeResources(){
  const age=AGES.find(item=>item.id===ageSelect.value)||AGES[0];
  ageResourceSelect.replaceChildren();
  const allOption=createElement("option","","All resources");allOption.value="all";ageResourceSelect.append(allOption);
  for(const resource of age.resources){
   const option=createElement("option","",resource.name);option.value=resource.id;ageResourceSelect.append(option);
  }
  if(age.potential){const option=createElement("option","",age.potential.name+" potential");option.value="potential";ageResourceSelect.append(option);}
 }
 ageSelect.value="industrial";
 updateAgeResources();
 geologyOptions.append(ageOptions);
 layerPopover.append(geologyOptions);

 const magicOptions=createElement("div","atlas-layer-options");magicOptions.hidden=true;
 const configureMagicButton=makeButton("Configure fields and materials","atlas-toolbar-button");
 magicOptions.append(configureMagicButton);
 layerPopover.append(magicOptions);

 const resourcePopover=createElement("div","atlas-popover atlas-resource-popover");resourcePopover.hidden=true;
 resourcePopover.append(createElement("div","atlas-popover-title","RESOURCE CATALOG"));
 const resourceSelect=createElement("select","atlas-layer-select");resourceSelect.setAttribute("aria-label","Select resource map");
 const resourceDescription=createElement("p","atlas-resource-description","");
 const resourceActions=createElement("div","atlas-resource-actions");
 const showResourceButton=makeButton("Show on map","atlas-toolbar-button");
 const newResourceButton=makeButton("Create resource","atlas-toolbar-button");
 const editResourceButton=makeButton("Edit","atlas-toolbar-button");editResourceButton.disabled=true;
 const deleteResourceButton=makeButton("Delete","atlas-toolbar-button");deleteResourceButton.disabled=true;
 resourceActions.append(showResourceButton,newResourceButton,editResourceButton,deleteResourceButton);

 const resourceEditor=createElement("div","atlas-resource-editor");resourceEditor.hidden=true;
 const resourceEditorTitle=createElement("strong","atlas-resource-editor-title","Create a derived resource");
 const resourceNameInput=createElement("input","atlas-resource-input");
 resourceNameInput.type="text";resourceNameInput.maxLength=60;resourceNameInput.placeholder="Resource name";resourceNameInput.setAttribute("aria-label","Resource name");
 const resourceCategoryField=createElement("div","atlas-resource-editor-field");
 const resourceCategorySelect=createSelectControl(resourceCategoryField,"Category",[
  ["metal","Metals"],["fuel","Fuels"],["mineral","Industrial minerals"],["gem","Gemstones"],["building","Construction materials"],["other","Other"]
 ]);
 const resourceCombineField=createElement("div","atlas-resource-editor-field");
 const resourceCombineSelect=createSelectControl(resourceCombineField,"Combination rule",[
  ["maximum","Strongest source"],["weighted-sum","Add weighted sources"],["weighted-average","Weighted average"]
 ]);
 const resourceColorField=createElement("label","atlas-resource-color-field");
 resourceColorField.append(createElement("span","atlas-control-label","Map color"));
 const resourceColorInput=createElement("input");resourceColorInput.type="color";resourceColorInput.value="#be965a";resourceColorField.append(resourceColorInput);
 const resourceSourceList=createElement("div","atlas-resource-source-list");
 const resourceEditorStatus=createElement("p","atlas-resource-editor-status","");
 const resourceEditorActions=createElement("div","atlas-resource-actions");
 const saveResourceButton=makeButton("Save resource","atlas-toolbar-button");
 const cancelResourceButton=makeButton("Cancel","atlas-toolbar-button");
 resourceEditorActions.append(saveResourceButton,cancelResourceButton);
 resourceEditor.append(resourceEditorTitle,resourceNameInput,resourceCategoryField,resourceCombineField,resourceColorField,resourceSourceList,resourceEditorStatus,resourceEditorActions);
 resourcePopover.append(resourceSelect,resourceDescription,resourceActions,resourceEditor);

 const magicWorkspace=createElement("div","atlas-magic-workspace");magicWorkspace.hidden=true;
  const magicWorkspaceDescription=createElement("p","atlas-magic-workspace-description","Build named sources that define where magic exists and how it moves. Each source has independent parameters and a color ramp; materials can form from selected sources.");
 const magicViewField=createElement("div","atlas-magic-view-control");
 const magicLayerViewSelect=createSelectControl(magicViewField,"Map output",[]);
 const magicTabs=createElement("div","atlas-magic-tabs");magicTabs.setAttribute("role","tablist");magicTabs.setAttribute("aria-label","Magical resource editor");
 const magicFieldsPanel=createElement("section","atlas-magic-tab-panel");magicFieldsPanel.setAttribute("role","tabpanel");
 const magicMaterialsPanel=createElement("section","atlas-magic-tab-panel");magicMaterialsPanel.setAttribute("role","tabpanel");
 const magicDisplayPanel=createElement("section","atlas-magic-tab-panel");magicDisplayPanel.setAttribute("role","tabpanel");
 const magicTabButtons=[
  ["fields","Fields"],["materials","Materials"],["display","Display"]
 ].map(([key,label])=>{
  const button=makeButton(label,"atlas-magic-tab-button");
  button.setAttribute("role","tab");button.setAttribute("aria-selected","false");
  button.addEventListener("click",()=>setMagicalTab(key));
  magicTabs.append(button);
  return {key,button};
 });
 function setMagicalTab(selectedTab){
  for(const {key,button} of magicTabButtons){
   const selected=key===selectedTab;
   button.setAttribute("aria-selected",String(selected));
   if(key==="fields")magicFieldsPanel.hidden=!selected;
   if(key==="materials")magicMaterialsPanel.hidden=!selected;
   if(key==="display")magicDisplayPanel.hidden=!selected;
  }
 }
 setMagicalTab("fields");
 const magicCombineField=createElement("div","atlas-resource-editor-field");
 const magicCombineSelect=createSelectControl(magicCombineField,"Combine scalar fields",[
  ["additive","Reinforce one another"],["maximum","Use strongest field"],["intersection","Require overlap"]
 ]);
 magicCombineSelect.value=magicalConfiguration.combineMode;
 const magicResolutionField=createElement("div","atlas-resource-editor-field");
 const magicResolutionSelect=createSelectControl(magicResolutionField,"Field resolution",[
  ["preview","Preview · 1024 × 512"],["standard","Standard · 2048 × 1024"],["high","High quality · 3072 × 1536"]
 ]);
 magicResolutionSelect.value=magicalConfiguration.resolution;
 const magicResolutionNote=createElement("p","atlas-resource-description","Higher resolution retains finer patterns. Dense aura fields automatically use a smaller calculation grid, then interpolate to the selected map resolution.");
 const magicVectorSection=createElement("section","atlas-magic-vector-section");
 magicVectorSection.hidden=true;
 magicVectorSection.append(createElement("strong","atlas-resource-editor-title","VECTOR FIELD DISPLAY"));
 const magicVectorModeField=createElement("div","atlas-resource-editor-field");
 const magicVectorModeSelect=createSelectControl(magicVectorModeField,"Overlay style",[
  ["arrows","Direction arrows"],["streamlines","Integrated streamlines"],["both","Arrows and streamlines"]
 ]);
 const magicVectorColorField=createElement("div","atlas-resource-editor-field");
 const magicVectorColorSelect=createSelectControl(magicVectorColorField,"Vector coloring",[
  ["magnitude","Field magnitude"],["uniform","Single color"]
 ]);
 const magicVectorControls=createElement("div","atlas-magic-vector-grid");
 const vectorDisplayDefinitions=[
  ["arrowSpacingDeg","Arrow spacing",4,30,1,"°"],
  ["arrowScale","Arrow length",0.25,2.5,0.05,"×"],
  ["streamlineCount","Streamline count",16,512,8,""],
  ["streamlineStepDeg","Integration step",0.25,3,0.05,"°"],
  ["streamlineMaxSteps","Maximum steps per trace",16,256,8,""],
  ["lineWidth","Line width",0.5,4,0.05,"px"]
 ];
 for(const [key,label,min,max,step,unit] of vectorDisplayDefinitions){
  const row=createElement("label","atlas-magic-setting"),input=createElement("input","atlas-magic-number"),output=createElement("output","atlas-magic-range-output");
  input.type="range";input.min=String(min);input.max=String(max);input.step=String(step);
  input.value=String(magicalConfiguration.vectorDisplay[key]);output.textContent=input.value+unit;
  input.addEventListener("input",()=>{
   magicalConfiguration.vectorDisplay[key]=Number(input.value);
   output.textContent=input.value+unit;
  });
  input.addEventListener("change",()=>{
   scheduleResourceSave();
   if(currentLayer==="Magic"&&(magicalConfiguration.selectedView.startsWith("vector:")||magicalConfiguration.selectedView==="derived:flux"))
    loadLayer("Magic").catch(reportLayerError);
  });
  row.append(createElement("span","",label),input,output);
  magicVectorControls.append(row);
 }
 magicVectorModeSelect.value=magicalConfiguration.vectorDisplay.mode;
 magicVectorColorSelect.value=magicalConfiguration.vectorDisplay.colorMode;
 magicVectorModeSelect.addEventListener("change",()=>{
  magicalConfiguration.vectorDisplay.mode=magicVectorModeSelect.value;
  scheduleResourceSave();
  if(currentLayer==="Magic"&&(magicalConfiguration.selectedView.startsWith("vector:")||magicalConfiguration.selectedView==="derived:flux"))
   loadLayer("Magic").catch(reportLayerError);
 });
 magicVectorColorSelect.addEventListener("change",()=>{
  magicalConfiguration.vectorDisplay.colorMode=magicVectorColorSelect.value;
  scheduleResourceSave();
  if(currentLayer==="Magic"&&(magicalConfiguration.selectedView.startsWith("vector:")||magicalConfiguration.selectedView==="derived:flux"))
   loadLayer("Magic").catch(reportLayerError);
 });
 magicVectorSection.append(magicVectorModeField,magicVectorColorField,magicVectorControls);
 const magicFieldSection=createElement("section","atlas-magic-field-section");
 magicFieldSection.append(createElement("strong","atlas-resource-editor-title","NAMED FIELDS"));
 const magicFieldList=createElement("div","atlas-magic-field-list");
 const magicFieldActions=createElement("div","atlas-resource-actions");
 const newMagicFieldButton=makeButton("Create field","atlas-toolbar-button");
 const editMagicFieldButton=makeButton("Edit","atlas-toolbar-button");editMagicFieldButton.disabled=true;
 const deleteMagicFieldButton=makeButton("Delete","atlas-toolbar-button");deleteMagicFieldButton.disabled=true;
 magicFieldActions.append(newMagicFieldButton,editMagicFieldButton,deleteMagicFieldButton);
 const magicFieldEditor=createElement("div","atlas-resource-editor atlas-magic-field-editor");magicFieldEditor.hidden=true;
 const magicFieldEditorTitle=createElement("strong","atlas-resource-editor-title","Create magical field");
 const magicFieldNameInput=createElement("input","atlas-resource-input");
 magicFieldNameInput.type="text";magicFieldNameInput.maxLength=60;magicFieldNameInput.placeholder="Field name";
 magicFieldNameInput.setAttribute("aria-label","Magical field name");
 const magicFieldOriginField=createElement("div","atlas-resource-editor-field");
 const magicFieldOriginSelect=createSelectControl(magicFieldOriginField,"Field origin",[
  ["original","Original"],["derived","Derived"]
 ]);
 const magicFieldKindField=createElement("div","atlas-resource-editor-field");
 const magicFieldKindSelect=createSelectControl(magicFieldKindField,"Field output",[
  ["scalar","Scalar field"],["vector","Vector field"]
 ]);
 const magicFieldTypeField=createElement("div","atlas-resource-editor-field");
 const magicFieldTypeSelect=createSelectControl(magicFieldTypeField,"Source model",MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND.scalar);
 const magicDerivedOperationField=createElement("div","atlas-resource-editor-field");
 const magicDerivedOperationSelect=createSelectControl(magicDerivedOperationField,"Operation",Object.entries(MAGICAL_DERIVED_OPERATIONS).map(([id,operation])=>[id,operation.name]));
 const magicDerivedInputField=createElement("div","atlas-resource-editor-field");
 const magicDerivedInputSelect=createSelectControl(magicDerivedInputField,"Input field",[]);
 const magicDerivedSecondaryInputField=createElement("div","atlas-resource-editor-field");
 const magicDerivedSecondaryInputSelect=createSelectControl(magicDerivedSecondaryInputField,"Concentration field",[]);
 const magicFieldEnabledInput=createElement("input");magicFieldEnabledInput.type="checkbox";magicFieldEnabledInput.checked=true;
 const magicFieldEnabledLabel=createElement("label","atlas-magic-enabled-toggle");
 magicFieldEnabledLabel.append(magicFieldEnabledInput,createElement("span","","Enabled"));
 const magicFieldSeedInput=createElement("input","atlas-resource-input");
 magicFieldSeedInput.type="text";magicFieldSeedInput.maxLength=80;magicFieldSeedInput.placeholder="Optional seed offset";
 magicFieldSeedInput.setAttribute("aria-label","Field seed offset");
 const magicFieldDescription=createElement("p","atlas-resource-description","");
 const magicFieldSettings=createElement("div","atlas-magic-field-controls");
 const magicFieldPalette=createElement("div","atlas-magic-palette");
 const magicFieldPaletteHeading=createElement("div","atlas-magic-palette-heading");
 magicFieldPaletteHeading.append(
  createElement("strong","atlas-resource-editor-title","COLOR RAMP"),
  createElement("span","","One stop makes a solid color; add stops for a gradient.")
 );
 const magicFieldPaletteRows=createElement("div","atlas-magic-palette-rows");
 const addMagicColorButton=makeButton("Add color stop","atlas-toolbar-button");
 magicFieldPalette.append(magicFieldPaletteHeading,magicFieldPaletteRows,addMagicColorButton);
 const magicFieldEditorStatus=createElement("p","atlas-resource-editor-status","");
 const magicFieldEditorActions=createElement("div","atlas-resource-actions");
 const saveMagicFieldButton=makeButton("Save field","atlas-toolbar-button");
 const cancelMagicFieldButton=makeButton("Cancel","atlas-toolbar-button");
 magicFieldEditorActions.append(saveMagicFieldButton,cancelMagicFieldButton);
 magicFieldEditor.append(
  magicFieldEditorTitle,magicFieldNameInput,magicFieldOriginField,magicFieldKindField,magicFieldTypeField,
  magicDerivedOperationField,magicDerivedInputField,magicDerivedSecondaryInputField,
  magicFieldEnabledLabel,magicFieldSeedInput,magicFieldDescription,magicFieldSettings,magicFieldPalette,
  magicFieldEditorStatus,magicFieldEditorActions
 );
 magicFieldSection.append(magicFieldList,magicFieldActions,magicFieldEditor);
 const magicMaterialSection=createElement("section","atlas-magic-material-section");
 magicMaterialSection.append(createElement("strong","atlas-resource-editor-title","MAGICAL MATERIALS"));
 const magicMaterialSelect=createElement("select","atlas-layer-select");
 magicMaterialSelect.setAttribute("aria-label","Select magical material");
 const magicMaterialDescription=createElement("p","atlas-resource-description","Create materials that crystallize directly, form around geological deposits, accumulate in ecosystems, or collect in transport convergence zones.");
 const magicMaterialActions=createElement("div","atlas-resource-actions");
 const newMagicMaterialButton=makeButton("Create material","atlas-toolbar-button");
 const editMagicMaterialButton=makeButton("Edit","atlas-toolbar-button");editMagicMaterialButton.disabled=true;
 const deleteMagicMaterialButton=makeButton("Delete","atlas-toolbar-button");deleteMagicMaterialButton.disabled=true;
 magicMaterialActions.append(newMagicMaterialButton,editMagicMaterialButton,deleteMagicMaterialButton);
 const magicMaterialEditor=createElement("div","atlas-resource-editor");magicMaterialEditor.hidden=true;
 const magicMaterialEditorTitle=createElement("strong","atlas-resource-editor-title","Create magical material");
 const magicMaterialNameInput=createElement("input","atlas-resource-input");
 magicMaterialNameInput.type="text";magicMaterialNameInput.maxLength=60;magicMaterialNameInput.placeholder="Material name";
 magicMaterialNameInput.setAttribute("aria-label","Magical material name");
 const magicMaterialCategoryField=createElement("div","atlas-resource-editor-field");
 const magicMaterialCategorySelect=createSelectControl(magicMaterialCategoryField,"Material type",MAGICAL_MATERIAL_CATEGORIES);
 const magicMaterialFormationField=createElement("div","atlas-resource-editor-field");
 const magicMaterialFormationSelect=createSelectControl(magicMaterialFormationField,"Formation mechanism",[
  ["field","Direct magical crystallization"],["geological","Geological concentration"],["biological","Ecosystem accumulation"],["transport","Transport convergence / accumulation"]
 ]);
 const magicMaterialColorField=createElement("label","atlas-resource-color-field");
 magicMaterialColorField.append(createElement("span","atlas-control-label","Material map color"));
 const magicMaterialColorInput=createElement("input");magicMaterialColorInput.type="color";magicMaterialColorInput.value="#53b5e2";
 magicMaterialColorField.append(magicMaterialColorInput);
 const magicMaterialCombineField=createElement("div","atlas-resource-editor-field");
 const magicMaterialCombineSelect=createSelectControl(magicMaterialCombineField,"Field combination",[
  ["maximum","Strongest selected field"],["additive","Fields reinforce one another"],["intersection","Require overlap"]
 ]);
 const magicMaterialThresholdField=createElement("label","atlas-magic-number-field");
 magicMaterialThresholdField.append(createElement("span","atlas-control-label","Formation threshold"));
 const magicMaterialThresholdInput=createElement("input","atlas-magic-number");magicMaterialThresholdInput.type="number";
 magicMaterialThresholdInput.min="0.01";magicMaterialThresholdInput.max="0.99";magicMaterialThresholdInput.step="0.01";
 magicMaterialThresholdField.append(magicMaterialThresholdInput);
 const magicMaterialEnrichmentField=createElement("label","atlas-magic-number-field");
 magicMaterialEnrichmentField.append(createElement("span","atlas-control-label","Enrichment"));
 const magicMaterialEnrichmentInput=createElement("input","atlas-magic-number");magicMaterialEnrichmentInput.type="number";
 magicMaterialEnrichmentInput.min="0.1";magicMaterialEnrichmentInput.max="2";magicMaterialEnrichmentInput.step="0.05";
 magicMaterialEnrichmentField.append(magicMaterialEnrichmentInput);
 const magicMaterialFieldGroup=createElement("fieldset","atlas-magic-choice-group");
 magicMaterialFieldGroup.append(createElement("legend","","Named field affinities"));
 const magicMaterialFieldList=createElement("div","atlas-magic-choice-list");
 magicMaterialFieldGroup.append(magicMaterialFieldList);
 const magicMaterialHostGroup=createElement("fieldset","atlas-magic-choice-group");
 magicMaterialHostGroup.append(createElement("legend","","Geological host deposits"));
 const magicMaterialHostList=createElement("div","atlas-magic-host-list");
 magicMaterialHostGroup.append(magicMaterialHostList);
 const magicMaterialStatus=createElement("p","atlas-resource-editor-status","");
 const magicMaterialEditorActions=createElement("div","atlas-resource-actions");
 const saveMagicMaterialButton=makeButton("Save material","atlas-toolbar-button");
 const cancelMagicMaterialButton=makeButton("Cancel","atlas-toolbar-button");
 magicMaterialEditorActions.append(saveMagicMaterialButton,cancelMagicMaterialButton);
 magicMaterialEditor.append(
  magicMaterialEditorTitle,magicMaterialNameInput,magicMaterialCategoryField,magicMaterialFormationField,
  magicMaterialColorField,magicMaterialCombineField,magicMaterialThresholdField,magicMaterialEnrichmentField,
  magicMaterialFieldGroup,magicMaterialHostGroup,magicMaterialStatus,magicMaterialEditorActions
 );
 magicMaterialSection.append(magicMaterialSelect,magicMaterialDescription,magicMaterialActions,magicMaterialEditor);
 magicFieldsPanel.append(magicFieldSection);
 magicMaterialsPanel.append(magicMaterialSection);
 magicDisplayPanel.append(magicCombineField,magicResolutionField,magicResolutionNote,magicVectorSection);
 magicWorkspace.append(
  magicWorkspaceDescription,magicViewField,magicTabs,
  magicFieldsPanel,magicMaterialsPanel,magicDisplayPanel
 );
 const foodOptions=createElement("div","atlas-layer-options");foodOptions.hidden=true;
 const foodLayer=createSelectControl(foodOptions,"Food layer",[
  ["farmLand","Farmland potential"],["farmStaple","Staple foods"],["farmLife","Lifestyle"],
  ["farmPeople","Population potential"],["farmSoil","Soil fertility"],["farmSeason","Growing season"]
 ]);
 const savedFarmOptions=farmingTechniques();
 const foodControls=[
  ["flood","Flood farming"],["canal","Canals"],["terrace","Terraces"],
  ["raised","Raised fields"],["watered","Water brought"]
 ].map(([key,label])=>[key,createCheckControl(foodOptions,label,savedFarmOptions[key])]);
 layerPopover.append(foodOptions);

 const platesOptions=createElement("div","atlas-layer-options");platesOptions.hidden=true;
 const platesInspect=createSelectControl(platesOptions,"Present-day inspection",[
  ["none","Historical plate timeline"],["presentFloorAge","Sea-floor age"],
  ["presentBeltKind","Mountain belts by kind"],["presentBeltAge","Mountain belts by age"],["presentCraton","Cratons"]
 ]);
 layerPopover.append(platesOptions);

 const mapPopover=createElement("div","atlas-popover atlas-map-popover");mapPopover.hidden=true;
 mapPopover.append(createElement("div","atlas-popover-title","MAP PROJECTION"));
 const projectionSelect=createSelectControl(mapPopover,"Projection",[
  ["equal-earth","Equal Earth"],["equirectangular","Equirectangular"]
 ]);
 const meridianLabel=createElement("label","atlas-map-label","Prime meridian");
 const meridianValue=createElement("output","atlas-map-value","0°");
 const meridianInput=createElement("input","atlas-map-range");
 meridianInput.type="range";meridianInput.min="-180";meridianInput.max="180";meridianInput.step="1";meridianInput.value="0";
 meridianInput.setAttribute("aria-label","Prime meridian");meridianLabel.append(meridianValue);mapPopover.append(meridianLabel,meridianInput);
 const latitudeInput=createCheckControl(mapPopover,"Latitude lines",true);
 const longitudeInput=createCheckControl(mapPopover,"Longitude lines",true);
 const flipPolesInput=createCheckControl(mapPopover,"Swap north and south poles",false);
 const planetState=world.planetStates?.[planet.id]||{};
 const savedMapView=planetState.mapView||{};
 const savedMeridian=Number(savedMapView.centralMeridian);
 meridianInput.value=String(Number.isFinite(savedMeridian)?Math.max(-180,Math.min(180,savedMeridian)):0);
 meridianValue.textContent=meridianInput.value+"°";
 flipPolesInput.checked=savedMapView.flipPoles===true;

 const infoPopover=createElement("div","atlas-popover atlas-info-popover");infoPopover.hidden=true;
 infoPopover.append(
  createElement("strong","atlas-info-name",planet.name||"Unnamed planet"),
  createElement("span","atlas-info-meta",parent?"Moon of "+parent.name:(planet.classification||planet.habitabilityClass||"Planet")),
  createElement("span","atlas-info-meta",isCivilization?"Present-day world map · civilization history":mode==="biosphere"?"Biosphere and evolutionary reconstruction":"Geological and environmental reconstruction")
 );
 const status=createElement("div","atlas-status",isCivilization?"LOADING PRESENT-DAY MAP":"LOADING GEOLOGICAL HISTORY");
 const legend=createElement("div","atlas-legend");legend.hidden=true;
 const legendToggle=makeButton("Legend ▾","atlas-legend-toggle","Show map legend");
 legendToggle.hidden=true;legendToggle.setAttribute("aria-expanded","false");
 const legendPanel=createElement("aside","atlas-legend-panel");legendPanel.hidden=true;
 const legendHeading=createElement("div","atlas-legend-heading");
 const legendPanelTitle=createElement("strong","","MAP LEGEND");
 const legendCloseButton=makeButton("×","atlas-legend-close","Close side panel");
 legendCloseButton.setAttribute("aria-label","Close side panel");
 legendHeading.append(legendPanelTitle,legendCloseButton);
 legendPanel.append(legendHeading,magicWorkspace,legend);
 let legendOpen=false;
 const setLegendOpen=open=>{
  legendOpen=Boolean(open)&&!legendToggle.hidden;
  mapPane.classList.toggle("atlas-legend-open",legendOpen);
  legendPanel.hidden=!legendOpen;
  legendToggle.setAttribute("aria-expanded",String(legendOpen));
  const panelLabel=currentLayer==="Magic"?"Magic":"Legend";
   legendToggle.textContent=legendOpen?panelLabel+" ×":panelLabel+" ▾";
 };
 legendToggle.addEventListener("click",()=>setLegendOpen(!legendOpen));
 legendCloseButton.addEventListener("click",()=>setLegendOpen(false));
 legend.addEventListener("click",event=>{
  const resourceChoice=event.target.closest("[data-geology-pick]");
  if(resourceChoice&&legend.contains(resourceChoice)){
   const pick=resourceChoice.dataset.geologyPick;
   selectedResourceId=pick.startsWith("m.")?"metal:"+pick.slice(2):"deposit:"+pick;
   buildResourceOptions();updateResourceDetails();
   geologyLayer.value="geoDeposits";ageOptions.hidden=true;layerSelect.value="Geology";
   resourcePopover.hidden=true;scheduleResourceSave();
   loadLayer("Geology").catch(reportLayerError);
   return;
  }
  const ageChoice=event.target.closest("[data-age-res]");
  if(ageChoice&&legend.contains(ageChoice)){
   const pick=ageChoice.dataset.ageRes;
   if(![...ageResourceSelect.options].some(option=>option.value===pick))return;
   ageResourceSelect.value=pick;geologyLayer.value="geoAges";ageOptions.hidden=false;layerSelect.value="Geology";
   loadLayer("Geology").catch(reportLayerError);
  }
 });
 const timeline=createElement("div","atlas-timeline-popout");
 const timeValue=createElement("strong","atlas-time-value","—");
 const slider=createElement("input","atlas-slider");slider.type="range";slider.min="0";slider.max="0";slider.step="1";slider.value="0";slider.disabled=true;slider.setAttribute("aria-label",isCivilization?"Civilization history":"Geological history");
 const sliderWrap=createElement("div","atlas-slider-wrap");
 const oldestLabel=createElement("span","atlas-time-end","OLDEST"),presentLabel=createElement("span","atlas-time-end","PRESENT");
 const sliderEnds=createElement("div","atlas-slider-ends");sliderEnds.append(oldestLabel,presentLabel);sliderWrap.append(slider,sliderEnds);
 const playButton=makeButton("▶","atlas-play-button","Play geological history");playButton.disabled=true;
 timeline.append(createElement("span","atlas-timeline-label",isCivilization?"CIVILIZATION TIME":"GEOLOGIC TIME"),sliderWrap,timeValue,playButton);
 mapStage.append(canvas,toolbar,layerPopover,resourcePopover,mapPopover,infoPopover,status,legendToggle,timeline);
 mapPane.append(mapStage,legendPanel);
 workspace.append(mapPane);
 let rightPanel=null,bottomPanel=null,syncPanelButtons=()=>{};
 if(hasSidePanels){
  workspace.classList.add("atlas-workspace-with-panels","atlas-right-panel-open","atlas-bottom-panel-open");
  const rightContent=isCivilization
   ?createViewerPanel("CIVILIZATION STRUCTURE","Civilizations, settlements, and their relationships will appear here.", "atlas-right-panel")
   :createViewerPanel("EVOLUTIONARY GRAPH","Evolutionary constraints and lineage branches will appear here.", "atlas-right-panel");
  const bottomContent=isCivilization
   ?createViewerPanel("CULTURE & SETTLEMENT DETAILS","Descriptions and information for the selected civilization will appear here.", "atlas-bottom-panel")
   :createViewerPanel("NODE INSPECTOR","Select a species or lineage node to inspect its constraints.", "atlas-bottom-panel");
  rightPanel=rightContent.panel;bottomPanel=bottomContent.panel;
  const bottomResizer=createElement("div","atlas-panel-resizer");
  bottomResizer.setAttribute("role","separator");
  bottomResizer.setAttribute("aria-orientation","horizontal");
  bottomResizer.setAttribute("aria-label",isCivilization?"Resize culture and settlement details panel":"Resize species details panel");
  bottomResizer.setAttribute("tabindex","0");
  workspace.append(rightPanel,bottomPanel,bottomResizer);

  function getBottomPanelHeightLimits(){
   const availableHeight=workspace.clientHeight;
   const min=Math.min(120,Math.max(80,availableHeight-170));
   const max=Math.max(min,Math.min(availableHeight*.65,availableHeight-170));
   return{min:Math.round(min),max:Math.round(max)};
  }
  function setBottomPanelHeight(height){
   const{min,max}=getBottomPanelHeightLimits();
   const value=Math.round(Math.max(min,Math.min(max,height)));
   workspace.style.setProperty("--atlas-bottom-panel-height",value+"px");
   bottomResizer.setAttribute("aria-valuemin",String(min));
   bottomResizer.setAttribute("aria-valuemax",String(max));
   bottomResizer.setAttribute("aria-valuenow",String(value));
   return value;
  }
  requestAnimationFrame(()=>{
   if(bottomResizer.isConnected)setBottomPanelHeight(bottomPanel.getBoundingClientRect().height);
  });
  let panelResizeStart=null;
  bottomResizer.addEventListener("pointerdown",event=>{
   if(event.button!==0||!event.isPrimary)return;
   event.preventDefault();
   panelResizeStart={
    pointerId:event.pointerId,
    startY:event.clientY,
    startHeight:bottomPanel.getBoundingClientRect().height
   };
   workspace.classList.add("atlas-panel-resizing");
   bottomResizer.setPointerCapture(event.pointerId);
  });
  bottomResizer.addEventListener("pointermove",event=>{
   if(!panelResizeStart||event.pointerId!==panelResizeStart.pointerId)return;
   setBottomPanelHeight(panelResizeStart.startHeight+panelResizeStart.startY-event.clientY);
  });
  function finishPanelResize(event){
   if(!panelResizeStart||event.pointerId!==panelResizeStart.pointerId)return;
   panelResizeStart=null;
   workspace.classList.remove("atlas-panel-resizing");
  }
  bottomResizer.addEventListener("pointerup",finishPanelResize);
  bottomResizer.addEventListener("pointercancel",finishPanelResize);
  bottomResizer.addEventListener("keydown",event=>{
   const{min,max}=getBottomPanelHeightLimits();
   const current=bottomPanel.getBoundingClientRect().height;
   const step=event.shiftKey?40:16;
   let next=null;
   if(event.key==="ArrowUp")next=current+step;
   else if(event.key==="ArrowDown")next=current-step;
   else if(event.key==="Home")next=min;
   else if(event.key==="End")next=max;
   if(next===null)return;
   event.preventDefault();
   setBottomPanelHeight(next);
  });
  syncPanelButtons=()=>{
   const rightOpen=workspace.classList.contains("atlas-right-panel-open");
   const bottomOpen=workspace.classList.contains("atlas-bottom-panel-open");
   rightToggleButton.setAttribute("aria-expanded",String(rightOpen));
   bottomToggleButton.setAttribute("aria-expanded",String(bottomOpen));
   const rightLabel=isCivilization?"Network":"Tree";
   rightToggleButton.textContent=rightOpen?rightLabel+" ×":rightLabel+" +";
   bottomToggleButton.textContent=bottomOpen?"Details ×":"Details +";
  };
  const toggleRight=()=>{workspace.classList.toggle("atlas-right-panel-open");syncPanelButtons();};
  const toggleBottom=()=>{workspace.classList.toggle("atlas-bottom-panel-open");syncPanelButtons();};
  rightToggleButton.addEventListener("click",toggleRight);
  bottomToggleButton.addEventListener("click",toggleBottom);
  rightContent.closeButton.addEventListener("click",toggleRight);
  bottomContent.closeButton.addEventListener("click",toggleBottom);
  syncPanelButtons();
 }
 root.setAttribute("aria-label",mode==="resources"?"Resources viewer":isCivilization?"Civilization viewer":"Biosphere viewer");
 root.append(workspace);

 let renderer=null,frames=[],playTimer=null,historyMeta=null,historyData=null,assets=[];
 let biosphereController=null,civilizationController=null;
 let resourceSaveTimer=null,resourceSaveQueue=Promise.resolve(),editingResourceId=null,resourceSourceControls=[];
 let editingMagicalMaterialId=null,editingMagicalFieldDraft=null;
  let selectedMagicalFieldId=magicalConfiguration.sources[0]?.id||null,magicalMaterialFieldInputs=[],magicalHostControls=[];
 let currentLayer="Satellite",timelineMode=true,disposed=false,renderToken=0,currentFrameIndex=0,civilizationTime=5199;
 let mapPreferencesSave=Promise.resolve();
 function reportMapPreferenceError(error){
  status.textContent="MAP ORIENTATION SAVE FAILED · "+(error.message||"STORAGE ERROR").toUpperCase();
  status.classList.add("atlas-error");console.error("Could not save map orientation.",error);
 }
 function saveMapViewPreferences(){
  const mapView={centralMeridian:Number(meridianInput.value),flipPoles:flipPolesInput.checked};
  mapPreferencesSave=mapPreferencesSave.catch(()=>{}).then(async()=>{
   const latestWorld=await WorldStorage.getWorld(world.id);
   if(!latestWorld)throw new Error("The world could not be found while saving map orientation.");
   const planetStates=Object.assign({},latestWorld.planetStates||{});
   planetStates[planet.id]=Object.assign({},planetStates[planet.id]||{},{mapView});
   Object.assign(world,await WorldStorage.updateWorld(world.id,{planetStates}));
  });
  return mapPreferencesSave;
 }
 const pause=()=>{if(playTimer!==null)clearInterval(playTimer);playTimer=null;playButton.textContent="▶";playButton.title="Play geological history";};
 const reportResourceSaveError=error=>{
  status.textContent="RESOURCE SETTINGS SAVE FAILED · "+(error.message||"STORAGE ERROR").toUpperCase();
  status.classList.add("atlas-error");console.error("Could not save resource settings.",error);
 };
 function saveResourceConfiguration(){
  const snapshot={
   schemaVersion:3,planetId:planet.id,selectedResourceId,
   definitions:customResources.map(definition=>({
    id:definition.id,name:definition.name,category:definition.category,rgb:[...definition.rgb],
    combineMode:definition.combineMode,sources:definition.sources.map(source=>({key:source.key,weight:source.weight}))
   })),
   magical:JSON.parse(JSON.stringify(magicalConfiguration))
  };
  const previous=resourceSaveQueue.catch(error=>{reportResourceSaveError(error);});
  resourceSaveQueue=previous.then(()=>WorldStorage.savePlanetResources(world.id,planet.id,snapshot));
  return resourceSaveQueue;
 }
 function scheduleResourceSave(){
  if(resourceSaveTimer!==null)clearTimeout(resourceSaveTimer);
  resourceSaveTimer=setTimeout(()=>{
   resourceSaveTimer=null;
   saveResourceConfiguration().catch(reportResourceSaveError);
  },350);
 }
 async function flushResourceSave(){
  if(resourceSaveTimer!==null){clearTimeout(resourceSaveTimer);resourceSaveTimer=null;await saveResourceConfiguration();}
  else await resourceSaveQueue;
 }
 let cleanupPromise=null;
 const cleanup=()=>{
  if(cleanupPromise)return cleanupPromise;
  disposed=true;pause();renderToken++;
  cleanupPromise=(async()=>{
   const tasks=[
    Promise.resolve().then(()=>mapPreferencesSave),
    Promise.resolve().then(()=>flushResourceSave()),
    Promise.resolve().then(()=>biosphereController?.cleanup()),
    Promise.resolve().then(()=>civilizationController?.cleanup())
   ];
   const results=await Promise.allSettled(tasks);
   const failures=results.filter(result=>result.status==="rejected").map(result=>result.reason);
   try{renderer?.destroy();}catch(error){failures.push(error);}finally{renderer=null;}
   if(failures.length){
    console.error("Map viewer cleanup failed.",failures);
    throw new AggregateError(failures,"The map viewer could not complete all save and cleanup operations.");
   }
  })();
  return cleanupPromise;
 };
 root.mapViewerCleanup=cleanup;
 root.mapViewerFlush=async()=>{
  await Promise.all([mapPreferencesSave,flushResourceSave(),biosphereController?.flush(),civilizationController?.flush()]);
 };

 function showLayerOptions(layer){
  satelliteOptions.hidden=layer!=="Satellite";
  climateOptions.hidden=layer!=="Climate";
  geologyOptions.hidden=layer!=="Geology";
  ageOptions.hidden=layer!=="Geology"||geologyLayer.value!=="geoAges";
  magicOptions.hidden=layer!=="Magic";
  foodOptions.hidden=layer!=="Food";
  platesOptions.hidden=layer!=="Plates";
  const historicalSatellite=!isCivilization&&satelliteSource.value==="history";
  satelliteSource.parentElement.hidden=isCivilization;
  satelliteSeasonField.hidden=historicalSatellite;
  platesInspect.disabled=false;
 }
 function updateMapOptions(){
  const options={
   projection:projectionSelect.value,centralMeridian:Number(meridianInput.value),
   latitudes:latitudeInput.checked,longitudes:longitudeInput.checked,flipPoles:flipPolesInput.checked
  };
  renderer?.setOptions(options);
  biosphereController?.setMapOptions(options);
  civilizationController?.setMapOptions(options);
 }
 function selectedResourcePick(){
  if(selectedResourceId==="builtin:all")return "all";
  if(selectedResourceId.startsWith("deposit:"))return selectedResourceId.slice("deposit:".length);
  if(selectedResourceId.startsWith("metal:"))return "m."+selectedResourceId.slice("metal:".length);
  return "all";
 }
 function selectedCustomResource(){
  return selectedResourceId.startsWith("custom:")?customResources.find(item=>"custom:"+item.id===selectedResourceId)||null:null;
 }
 function buildResourceOptions(){
  resourceSelect.replaceChildren();
  const allOption=createElement("option","","All metal commodities");allOption.value="builtin:all";resourceSelect.append(allOption);
  const groups=new Map();
  for(const source of RESOURCE_SOURCES){
   if(!groups.has(source.groupLabel)){
    const group=document.createElement("optgroup");group.label=source.groupLabel;groups.set(source.groupLabel,group);resourceSelect.append(group);
   }
   const option=createElement("option","",source.label);option.value=source.key;groups.get(source.groupLabel).append(option);
  }
  if(customResources.length){
   const group=document.createElement("optgroup");group.label="Custom resources";
   for(const definition of customResources){
    const option=createElement("option","",definition.name);option.value="custom:"+definition.id;group.append(option);
   }
   resourceSelect.append(group);
  }
  resourceSelect.value=selectedResourceId;
 }
 function updateResourceDetails(){
  const custom=selectedCustomResource(),source=RESOURCE_SOURCES.find(item=>item.key===selectedResourceId);
  if(selectedResourceId==="builtin:all"){
   resourceDescription.textContent="Shows the strongest modeled metal commodity at each location. Choose an individual metal, fuel, mineral, or deposit system for a dedicated map.";
  }else if(custom){
   const names=custom.sources.map(item=>RESOURCE_SOURCES.find(sourceItem=>sourceItem.key===item.key)?.label||item.key);
   const rule=custom.combineMode==="weighted-sum"?"weighted sum":custom.combineMode==="weighted-average"?"weighted average":"strongest source";
   resourceDescription.textContent="Custom distribution · "+rule+" of "+names.join(", ")+".";
  }else if(source){
   resourceDescription.textContent="Orogen geological model · "+source.description;
  }else{
   resourceDescription.textContent="Choose a modeled geological resource.";
  }
  editResourceButton.disabled=!custom;
  deleteResourceButton.disabled=!custom;
  resourceSelect.value=selectedResourceId;
  resourceButton?.replaceChildren(document.createTextNode((custom?.name||source?.label||(selectedResourceId==="builtin:all"?"Resources":"Resources"))+" ▾"));
 }
 function addResourceSourceGroup(groupName,sources,selectedKeys){
  const group=createElement("fieldset","atlas-resource-source-group");
  group.append(createElement("legend","",groupName));
  for(const source of sources){
   const row=createElement("div","atlas-resource-source-row");
   const checkbox=createElement("input");checkbox.type="checkbox";checkbox.checked=selectedKeys.has(source.key);checkbox.setAttribute("aria-label",source.label);
   const name=createElement("span","atlas-resource-source-name",source.label);
   const weight=createElement("input","atlas-resource-source-weight");weight.type="number";weight.min="0.05";weight.max="2";weight.step="0.05";weight.value=String(selectedKeys.get(source.key)??1);weight.disabled=!checkbox.checked;
   checkbox.addEventListener("change",()=>{weight.disabled=!checkbox.checked;});
   row.append(checkbox,name,weight);group.append(row);
   resourceSourceControls.push({key:source.key,checkbox,weight});
  }
  resourceSourceList.append(group);
 }
 function openResourceEditor(definition=null){
  editingResourceId=definition?.id||null;
  resourceEditorTitle.textContent=definition?"Edit derived resource":"Create a derived resource";
  resourceNameInput.value=definition?.name||"";
  resourceCategorySelect.value=definition?.category||"other";
  resourceCombineSelect.value=definition?.combineMode||"maximum";
  resourceColorInput.value=definition?.rgb?"#"+definition.rgb.map(value=>Math.round(value).toString(16).padStart(2,"0")).join(""):"#be965a";
  resourceEditorStatus.textContent="Select one or more existing geological resource models as inputs.";
  resourceSourceList.replaceChildren();resourceSourceControls=[];
  const selectedKeys=new Map((definition?.sources||[]).map(source=>[source.key,source.weight]));
  const groups=new Map();
  for(const source of RESOURCE_SOURCES){
   if(!groups.has(source.groupLabel))groups.set(source.groupLabel,[]);
   groups.get(source.groupLabel).push(source);
  }
  for(const [name,sources] of groups)addResourceSourceGroup(name,sources,selectedKeys);
  resourceEditor.hidden=false;
 }
 function closeResourceEditor(){resourceEditor.hidden=true;editingResourceId=null;}
 const magicSettingDefinitions={
  ambient:[
   ["intensity","Intensity",0,2,.05],["scale","Scale",.25,8,.05],["octaves","Fractal octaves",1,8,1],
   ["persistence","Persistence",.1,.95,.01],["lacunarity","Lacunarity",1.25,3.5,.05],["distortion","Domain warp",0,1,.05]
  ],
  biological:[
   ["intensity","Overall intensity",0,2,.05],["forestStrength","Forest canopy",0,2,.05],
   ["coralReefStrength","Coral reefs",0,2,.05],["kelpForestStrength","Kelp forests",0,2,.05],
   ["seagrassStrength","Seagrass beds",0,2,.05],["productiveWaterStrength","Productive waters",0,2,.05]
  ],
  magnetic:[
   ["intensity","Overall intensity",0,2,.05],["dipoleStrength","Dipole strength",0,2,.05],
   ["dipoleTiltDeg","Dipole tilt (degrees)",0,80,1],["poleLongitudeDeg","Pole longitude",-180,180,1],
   ["anomalyStrength","Crustal anomaly strength",0,2,.05],["anomalyScale","Anomaly scale",.25,8,.05],
   ["anomalyOctaves","Anomaly octaves",1,7,1]
  ],
  nodes:[
   ["intensity","Overall intensity",0,2,.05],["count","Aura node systems",1,10000,1],
   ["coreRadiusDeg","Core softening radius (degrees)",.25,20,.25],["clustering","Clustering",0,1,.05],
   ["clusterCount","Cluster centers",1,512,1],["strengthVariation","Strength variation",0,.9,.05],
   ["negativeRatio","Negative polarity share",0,1,.05],["dipoleRatio","Dipole source share",0,1,.05],
   ["dipoleSeparationDeg","Dipole separation (degrees)",1,35,1]
  ],
  circulation:[
   ["intensity","Flow intensity",0,2,.05],["scale","Flow pattern scale",.25,10,.05],
   ["octaves","Fractal octaves",1,8,1],["persistence","Octave persistence",.1,.95,.01],
   ["potentialStrength","Convergent / divergent flow",0,2,.05],["rotationalStrength","Rotational flow",0,2,.05],
   ["prevailingBearingDeg","Prevailing bearing (degrees)",-180,180,1],["prevailingStrength","Prevailing flow strength",0,2,.05],
   ["turbulence","Turbulence",0,1,.05]
  ]
 };
 function rgbToHex(rgb){return "#"+rgb.map(value=>Math.round(value).toString(16).padStart(2,"0")).join("");}
 function hexToRgb(hex){const match=String(hex).match(/^#([0-9a-f]{6})$/i);return match?[0,2,4].map(offset=>parseInt(match[1].slice(offset,offset+2),16)):[83,181,226];}
 function currentMagicalField(id=selectedMagicalFieldId){return magicalConfiguration.sources.find(field=>field.id===id)||null;}
 function currentMagicalType(type,outputKind="scalar"){
  return MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND[outputKind]?.find(item=>item[0]===type)?.[1]||type;
 }
 function magicalSourceViewId(field){return (field.outputKind==="vector"?"vector:":"field:")+field.id;}
 function magicalFallbackView(){
  const fallback=magicalConfiguration.sources.find(field=>field.enabled);
  return fallback?magicalSourceViewId(fallback):"field:combined";
 }
 function updateMagicalSourceModelOptions(preferredType=magicFieldTypeSelect.value){
  const entries=MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND[magicFieldKindSelect.value]||MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND.scalar;
  magicFieldTypeSelect.replaceChildren();
  for(const [value,label] of entries){
   const option=createElement("option","",label);option.value=value;magicFieldTypeSelect.append(option);
  }
  magicFieldTypeSelect.value=entries.some(([value])=>value===preferredType)?preferredType:entries[0][0];
 }
 function derivedOperationDefinition(operation=magicDerivedOperationSelect.value){
  return MAGICAL_DERIVED_OPERATIONS[operation]||MAGICAL_DERIVED_OPERATIONS.gradient;
 }
 function updateMagicalDerivedInputs(){
  if(!editingMagicalFieldDraft)return;
  const operation=derivedOperationDefinition(),requiredKinds=operation.inputKinds;
  const populate=(select,kind,currentId)=>{
   select.replaceChildren();
   const available=magicalConfiguration.sources.filter(field=>field.enabled&&field.id!==editingMagicalFieldDraft.id&&field.outputKind===kind);
   for(const field of available){
    const option=createElement("option","",field.name+" · "+(kind==="scalar"?"Scalar":"Vector"));option.value=field.id;select.append(option);
   }
   if(available.some(field=>field.id===currentId))select.value=currentId;
   else if(available.length)select.value=available[0].id;
   else{
    const option=createElement("option","","No compatible "+kind+" inputs available");option.value="";select.append(option);
   }
   select.disabled=!available.length;
  };
  populate(magicDerivedInputSelect,requiredKinds[0],editingMagicalFieldDraft.inputFieldId);
  editingMagicalFieldDraft.inputFieldId=magicDerivedInputSelect.value;
  const needsSecond=requiredKinds.length>1;
  magicDerivedSecondaryInputField.firstElementChild.textContent=operation.name==="Dot product"?"Second vector field":
   operation.name==="Flux density"?"Concentration field":"Second input field";
  magicDerivedSecondaryInputField.hidden=!needsSecond;
  if(needsSecond){
   populate(magicDerivedSecondaryInputSelect,requiredKinds[1],editingMagicalFieldDraft.secondaryInputFieldId);
   editingMagicalFieldDraft.secondaryInputFieldId=magicDerivedSecondaryInputSelect.value;
  }else editingMagicalFieldDraft.secondaryInputFieldId="";
  editingMagicalFieldDraft.outputKind=operation.outputKind;
  magicFieldDescription.textContent=operation.description;
 }
 function updateMagicalFieldOriginVisibility(){
  const isDerived=magicFieldOriginSelect.value==="derived";
  magicFieldKindField.hidden=isDerived;magicFieldTypeField.hidden=isDerived;
  magicDerivedOperationField.hidden=!isDerived;magicDerivedInputField.hidden=!isDerived;
  magicDerivedSecondaryInputField.hidden=!isDerived||derivedOperationDefinition().inputKinds.length<2;
  magicFieldSeedInput.hidden=isDerived;
  if(isDerived)updateMagicalDerivedInputs();
 }
 function hasMagicalFieldCycle(candidate){
  const definitions=magicalConfiguration.sources.filter(field=>field.id!==candidate.id).concat(candidate);
  const byId=new Map(definitions.map(field=>[field.id,field]));
  const visiting=new Set(),visited=new Set();
  const visit=id=>{
   if(visiting.has(id))return true;
   if(visited.has(id))return false;
   const field=byId.get(id);if(!field)return false;
   visiting.add(id);
   if(field.type==="derived"){
    if(visit(field.inputFieldId))return true;
    if((MAGICAL_DERIVED_OPERATIONS[field.operation]?.inputKinds.length||0)>1&&visit(field.secondaryInputFieldId))return true;
   }
   visiting.delete(id);visited.add(id);return false;
  };
  return definitions.some(field=>visit(field.id));
 }
 function refreshMagicalFieldActions(){
  const selected=currentMagicalField();
  const hasEnabledFields=magicalConfiguration.sources.some(field=>field.enabled);
  editMagicFieldButton.disabled=!selected;
  deleteMagicFieldButton.disabled=!selected;
  newMagicMaterialButton.disabled=!hasEnabledFields;
 }
 function renderMagicalFieldList(){
  magicFieldList.replaceChildren();
  if(!magicalConfiguration.sources.length)magicFieldList.append(createElement("p","atlas-resource-description","No magical fields are defined. This planet starts with no magical sources; create a field when you are ready."));
  for(const field of magicalConfiguration.sources){
   const card=createElement("div","atlas-magic-field-card"+(field.id===selectedMagicalFieldId?" selected":"")+(field.enabled?"":" disabled"));
   const select=makeButton(field.name,"atlas-magic-field-select",field.name);
   select.setAttribute("aria-pressed",String(field.id===selectedMagicalFieldId));
   const meta=createElement("span","atlas-magic-field-meta",field.type==="derived"?(MAGICAL_DERIVED_OPERATIONS[field.operation]?.name||"Derived")+" · Derived":currentMagicalType(field.type,field.outputKind));
   const swatches=createElement("span","atlas-magic-field-swatches");
   for(const color of field.palette){const swatch=createElement("i","atlas-magic-field-swatch");swatch.style.background=rgbToHex(color);swatch.title=rgbToHex(color);swatches.append(swatch);}
   const top=createElement("div","atlas-magic-field-card-top");top.append(select,meta,swatches);
   const controls=createElement("div","atlas-magic-field-card-actions");
   const toggle=createElement("input");toggle.type="checkbox";toggle.checked=field.enabled;toggle.setAttribute("aria-label","Enable "+field.name);
   const toggleLabel=createElement("label","atlas-magic-field-toggle");toggleLabel.append(toggle,createElement("span","","Enabled"));controls.append(toggleLabel);
   card.append(top,createElement("p","atlas-magic-field-description",field.type==="derived"?(MAGICAL_DERIVED_OPERATIONS[field.operation]?.description||"Derived field"):MAGICAL_FIELD_DEFINITIONS[field.type]?.description||""),controls);
   select.addEventListener("click",()=>{selectedMagicalFieldId=field.id;renderMagicalFieldList();});
   toggle.addEventListener("change",()=>{
    field.enabled=toggle.checked;
    if(!field.enabled){
     const disableDependents=inputId=>{
      for(const dependent of magicalConfiguration.sources.filter(item=>item.type==="derived"&&item.enabled&&
       (item.inputFieldId===inputId||item.secondaryInputFieldId===inputId))){
       dependent.enabled=false;disableDependents(dependent.id);
      }
     };
     disableDependents(field.id);
     const selectedId=magicalConfiguration.selectedView.startsWith("field:")?magicalConfiguration.selectedView.slice(6):
      magicalConfiguration.selectedView.startsWith("vector:")?magicalConfiguration.selectedView.slice(7):
      magicalConfiguration.selectedView.startsWith("component:")?magicalConfiguration.selectedView.split(":")[1]:null;
     if(selectedId&& !magicalConfiguration.sources.some(item=>item.id===selectedId&&item.enabled)){
      magicalConfiguration.selectedView=magicalFallbackView();
     }
    }
    renderMagicalFieldList();updateMagicalViewOptions();scheduleResourceSave();
    if(currentLayer==="Magic")loadLayer("Magic").catch(reportLayerError);
   });
   magicFieldList.append(card);
  }
  if(!currentMagicalField())selectedMagicalFieldId=magicalConfiguration.sources[0]?.id||null;
  refreshMagicalFieldActions();
 }
 function renderMagicalFieldSettings(){
  if(!editingMagicalFieldDraft)return;
  const field=editingMagicalFieldDraft,type=field.type,settings=field.parameters;
  magicFieldSettings.replaceChildren();
  const descriptions={
   scalar:{
    ambient:"A continuous spherical fractal field. Domain warping distorts the field without introducing a longitude seam.",
    biological:"Uses modeled forest canopy and marine ecosystem suitability, not animal population ranges.",
    magnetic:"Displays the strength of the planetary magnetic field as a scalar magnitude map.",
    nodes:"Displays aura potential strength from independent monopole and dipole systems with unbounded softened inverse-square falloff.",
    circulation:"Displays the speed of the magical circulation field as a scalar magnitude map."
   },
   vector:{
    ambient:"Calculates the spherical surface gradient of the fractal field. Vectors point toward increasing field values.",
    biological:"Calculates the spherical surface gradient of ecosystem biomass. Vectors point toward increasing forest and marine ecosystem concentration.",
    magnetic:"Displays the planetary dipole and procedural crustal anomalies as a three-dimensional magnetic vector field.",
    nodes:"Displays the vector force field generated by aura monopoles and dipoles. Contributions use unbounded softened inverse-square falloff.",
    circulation:"Builds a continuous surface flow from potential and rotational components, prevailing direction, and turbulence."
   }
  };
  magicFieldDescription.textContent=type==="derived"
   ?(MAGICAL_DERIVED_OPERATIONS[field.operation]?.description||"A mathematical transformation of another field.")
   :descriptions[field.outputKind]?.[type]||MAGICAL_FIELD_DEFINITIONS[type]?.description||"";
  if(type==="derived"){
   const row=createElement("label","atlas-magic-setting"),input=createElement("input","atlas-magic-number"),output=createElement("output","atlas-magic-range-output");
   input.type="range";input.min="-10";input.max="10";input.step="0.05";input.value=String(settings.multiplier??1);output.textContent=String(settings.multiplier??1);
   input.addEventListener("input",()=>{settings.multiplier=Number(input.value);output.textContent=input.value;});
   row.append(createElement("span","","Strength multiplier"),input,output);magicFieldSettings.append(row);
   const normalizeRow=createElement("label","atlas-magic-enabled-toggle"),normalizeInput=createElement("input");
   normalizeInput.type="checkbox";normalizeInput.checked=settings.normalize===true;
   normalizeInput.addEventListener("change",()=>{settings.normalize=normalizeInput.checked;});
   normalizeRow.append(normalizeInput,createElement("span","","Normalize vector output"));
   normalizeRow.hidden=field.operation!=="gradient";magicFieldSettings.append(normalizeRow);
   return;
  }
  for(const [key,label,min,max,step] of magicSettingDefinitions[type]||[]){
   const row=createElement("label","atlas-magic-setting"),input=createElement("input","atlas-magic-number"),output=createElement("output","atlas-magic-range-output");
   input.type="range";input.min=String(min);input.max=String(max);input.step=String(step);
   input.value=String(settings[key]);output.textContent=String(settings[key]);
   let numberInput=null;
   const updateValue=rawValue=>{
    const value=Number(rawValue);
    if(!Number.isFinite(value))return;
    settings[key]=Math.max(min,Math.min(max,step===1?Math.round(value):value));
    input.value=String(settings[key]);output.textContent=String(settings[key]);
    if(numberInput)numberInput.value=String(settings[key]);
   };
   if(type==="nodes"&&key==="count"){
    numberInput=createElement("input","atlas-magic-number");
    numberInput.type="number";numberInput.min=String(min);numberInput.max=String(max);
    numberInput.step="1";numberInput.value=String(settings[key]);
    numberInput.setAttribute("aria-label","Exact number of aura node systems");
    numberInput.addEventListener("change",()=>{
     if(numberInput.value.trim()===""||!Number.isFinite(Number(numberInput.value))){
      numberInput.value=String(settings[key]);return;
     }
     updateValue(numberInput.value);
    });
   }
   input.addEventListener("input",()=>updateValue(input.value));
   row.append(createElement("span","",label),input,output);
   if(numberInput)row.append(numberInput);
   magicFieldSettings.append(row);
  }
 }
 function renderMagicalFieldPalette(){
  if(!editingMagicalFieldDraft)return;
  magicFieldPaletteRows.replaceChildren();
  editingMagicalFieldDraft.palette.forEach((rgb,index)=>{
   const row=createElement("div","atlas-magic-palette-row"),label=createElement("label","atlas-magic-palette-color");
   label.append(createElement("span","","Color "+(index+1)));
   const input=createElement("input");input.type="color";input.value=rgbToHex(rgb);label.append(input);
   input.addEventListener("input",()=>{editingMagicalFieldDraft.palette[index]=hexToRgb(input.value);});
   const remove=makeButton("Remove","atlas-magic-remove-color");remove.disabled=editingMagicalFieldDraft.palette.length<=1;
   remove.addEventListener("click",()=>{if(editingMagicalFieldDraft.palette.length>1){editingMagicalFieldDraft.palette.splice(index,1);renderMagicalFieldPalette();}});
   row.append(label,remove);magicFieldPaletteRows.append(row);
  });
  addMagicColorButton.disabled=editingMagicalFieldDraft.palette.length>=5;
 }
 function openMagicalFieldEditor(definition=null){
  const source=definition||createMagicalField("ambient","New magical field",null,planet,"scalar");
  if(!definition)source.id=crypto.randomUUID();
  editingMagicalFieldDraft=JSON.parse(JSON.stringify(source));
  magicFieldEditorTitle.textContent=definition?"Edit magical field":"Create magical field";
  magicFieldNameInput.value=editingMagicalFieldDraft.name;
  magicFieldOriginSelect.value=editingMagicalFieldDraft.type==="derived"?"derived":"original";
  magicFieldKindSelect.value=editingMagicalFieldDraft.outputKind||"scalar";
  updateMagicalSourceModelOptions(editingMagicalFieldDraft.type);
  if(editingMagicalFieldDraft.type!=="derived")editingMagicalFieldDraft.type=magicFieldTypeSelect.value;
  magicDerivedOperationSelect.value=editingMagicalFieldDraft.operation||"gradient";
  magicFieldEnabledInput.checked=editingMagicalFieldDraft.enabled;magicFieldSeedInput.value=editingMagicalFieldDraft.seed||"";
  updateMagicalFieldOriginVisibility();
  magicFieldEditorStatus.textContent="Choose an original source model or derive a field from existing scalar and vector fields. Derived fields can be chained.";
  renderMagicalFieldSettings();renderMagicalFieldPalette();magicFieldEditor.hidden=false;
 }
 function closeMagicalFieldEditor(){magicFieldEditor.hidden=true;editingMagicalFieldDraft=null;}
 function updateMagicalVectorSectionVisibility(){
  const view=magicalConfiguration.selectedView;
  magicVectorSection.hidden=!(view.startsWith("vector:")||view==="derived:flux");
 }
 function updateMagicalViewOptions(){
  const previous=magicalConfiguration.selectedView;
  magicLayerViewSelect.replaceChildren();
  const enabledFields=magicalConfiguration.sources.filter(field=>field.enabled);
  const scalarFields=enabledFields.filter(field=>field.outputKind==="scalar");
  const vectorFields=enabledFields.filter(field=>field.outputKind==="vector");
  if(scalarFields.length||!enabledFields.length){
   const scalarGroup=document.createElement("optgroup");scalarGroup.label="Scalar fields";
   const combinedOption=createElement("option","","Combined scalar field");combinedOption.value="field:combined";scalarGroup.append(combinedOption);
   for(const field of scalarFields){
    const option=createElement("option","",field.name);option.value="field:"+field.id;scalarGroup.append(option);
   }
   magicLayerViewSelect.append(scalarGroup);
  }
  const biologyGroup=document.createElement("optgroup");biologyGroup.label="Ecosystem components";
  for(const field of enabledFields.filter(item=>item.type==="biological")){
   for(const [componentId,label] of MAGICAL_BIO_COMPONENTS){
    const option=createElement("option","",field.name+" · "+label);option.value="component:"+field.id+":"+componentId;biologyGroup.append(option);
   }
  }
  if(biologyGroup.children.length)magicLayerViewSelect.append(biologyGroup);
  if(vectorFields.length){
   const vectorGroup=document.createElement("optgroup");vectorGroup.label="Vector fields";
   const combinedVector=createElement("option","","Combined vector field");combinedVector.value="vector:combined";vectorGroup.append(combinedVector);
   for(const field of vectorFields){
    const option=createElement("option","",field.name);option.value="vector:"+field.id;vectorGroup.append(option);
   }
   magicLayerViewSelect.append(vectorGroup);
  }
  const circulationEnabled=vectorFields.some(field=>field.type==="circulation")&&scalarFields.length>0;
  if(circulationEnabled){
   const diagnosticGroup=document.createElement("optgroup");diagnosticGroup.label="Transport diagnostics";
   for(const [value,label] of [["derived:flux","Magical flux density"],["derived:divergence","Flux divergence / convergence"],["derived:vorticity","Flux vorticity"]]){
    const option=createElement("option","",label);option.value=value;diagnosticGroup.append(option);
   }
   magicLayerViewSelect.append(diagnosticGroup);
  }
  if(magicalConfiguration.materials.length){
   const materialGroup=document.createElement("optgroup");materialGroup.label="Magical materials";
   for(const material of magicalConfiguration.materials){
    const selected=material.sourceIds.map(id=>magicalConfiguration.sources.find(field=>field.id===id)).filter(Boolean);
    const unavailable=!material.sourceIds.length||selected.length!==material.sourceIds.length||selected.some(field=>!field.enabled)||
     (material.formation==="biological"&&!selected.some(field=>field.type==="biological"))||
     (material.formation==="geological"&&!material.hostDeposits.length)||
     (material.formation==="transport"&&!circulationEnabled);
    const option=createElement("option","",material.name);option.value="material:"+material.id;option.disabled=unavailable;materialGroup.append(option);
   }
   magicLayerViewSelect.append(materialGroup);
  }
  if(![...magicLayerViewSelect.options].some(option=>option.value===previous&&!option.disabled)){
   magicalConfiguration.selectedView=magicalFallbackView();
  }
  magicLayerViewSelect.value=magicalConfiguration.selectedView;
  updateMagicalVectorSectionVisibility();
  magicMaterialSelect.replaceChildren();
  if(!magicalConfiguration.materials.length){
   const placeholder=createElement("option","","No materials defined");placeholder.value="";magicMaterialSelect.append(placeholder);
  }else{
   for(const material of magicalConfiguration.materials){const option=createElement("option","",material.name);option.value=material.id;magicMaterialSelect.append(option);}
   if(!magicalConfiguration.materials.some(material=>material.id===magicMaterialSelect.value))magicMaterialSelect.value=magicalConfiguration.materials[0].id;
  }
  updateMagicalMaterialDetails();
 }
 function updateMagicalMaterialDetails(){
  const material=magicalConfiguration.materials.find(item=>item.id===magicMaterialSelect.value)||null;
  editMagicMaterialButton.disabled=!material;deleteMagicMaterialButton.disabled=!material;
  if(!material){magicMaterialDescription.textContent="Create a material and select the named magical fields that influence its formation.";return;}
  const formation=material.formation==="geological"?"Geological concentration":
   material.formation==="biological"?"Ecosystem biomass accumulation":
   material.formation==="transport"?"Transport convergence":"Direct field crystallization";
  const names=material.sourceIds.map(id=>magicalConfiguration.sources.find(field=>field.id===id)?.name).filter(Boolean);
  magicMaterialDescription.textContent=formation+" · "+names.length+" field affinities · "+material.threshold.toFixed(2)+" threshold.";
 }
 function updateMagicalMaterialEditorVisibility(){magicMaterialHostGroup.hidden=magicMaterialFormationSelect.value!=="geological";}
 function openMagicalMaterialEditor(definition=null){
  editingMagicalMaterialId=definition?.id||null;
  magicMaterialEditorTitle.textContent=definition?"Edit magical material":"Create magical material";
  magicMaterialNameInput.value=definition?.name||"";magicMaterialCategorySelect.value=definition?.category||"crystal";
  magicMaterialFormationSelect.value=definition?.formation||"field";
  magicMaterialColorInput.value=definition?.rgb?rgbToHex(definition.rgb):"#53b5e2";
  magicMaterialCombineSelect.value=definition?.combineMode||"maximum";
  magicMaterialThresholdInput.value=String(definition?.threshold??0.2);magicMaterialEnrichmentInput.value=String(definition?.enrichment??1);
  magicMaterialStatus.textContent="Select one or more named fields. Ecosystem accumulation needs an ecosystem-biomass field; transport accumulation needs a circulation vector and scalar concentration field.";
  const selectedFields=new Set(definition?.sourceIds||magicalConfiguration.sources.filter(field=>field.enabled).map(field=>field.id));
  magicMaterialFieldList.replaceChildren();magicalMaterialFieldInputs=[];
  for(const field of magicalConfiguration.sources){
   const row=createElement("label","atlas-magic-choice-row"),checkbox=createElement("input");
   checkbox.type="checkbox";checkbox.checked=selectedFields.has(field.id);checkbox.disabled=!field.enabled;
   const colour=createElement("i","atlas-magic-choice-swatch");colour.style.background=rgbToHex(field.palette[0]);
   row.append(checkbox,colour,createElement("span","",field.name+" · "+currentMagicalType(field.type,field.outputKind)));
   magicMaterialFieldList.append(row);magicalMaterialFieldInputs.push({fieldId:field.id,checkbox});
  }
  const selectedHosts=new Set(definition?.hostDeposits||[]);
  magicMaterialHostList.replaceChildren();magicalHostControls=[];
  for(const host of MAGICAL_DEPOSIT_HOSTS){
   const row=createElement("label","atlas-magic-choice-row"),checkbox=createElement("input");
   checkbox.type="checkbox";checkbox.checked=selectedHosts.has(host.id);
   row.append(checkbox,createElement("span","",host.name));magicMaterialHostList.append(row);
   magicalHostControls.push({hostId:host.id,checkbox});
  }
  updateMagicalMaterialEditorVisibility();magicMaterialEditor.hidden=false;
 }
 function closeMagicalMaterialEditor(){magicMaterialEditor.hidden=true;editingMagicalMaterialId=null;}
 magicLayerViewSelect.addEventListener("change",()=>{
  magicalConfiguration.selectedView=magicLayerViewSelect.value;
  updateMagicalVectorSectionVisibility();
  scheduleResourceSave();
  layerSelect.value="Magic";
  loadLayer("Magic").catch(reportLayerError);
 });
 magicCombineSelect.addEventListener("change",()=>{
  magicalConfiguration.combineMode=magicCombineSelect.value;scheduleResourceSave();
  if(currentLayer==="Magic")loadLayer("Magic").catch(reportLayerError);
 });
 magicResolutionSelect.addEventListener("change",()=>{
  magicalConfiguration.resolution=magicResolutionSelect.value;scheduleResourceSave();
  if(currentLayer==="Magic")loadLayer("Magic").catch(reportLayerError);
 });
 magicFieldOriginSelect.addEventListener("change",()=>{
  if(!editingMagicalFieldDraft)return;
  if(magicFieldOriginSelect.value==="derived"){
   editingMagicalFieldDraft.type="derived";editingMagicalFieldDraft.operation=magicDerivedOperationSelect.value||"gradient";
   editingMagicalFieldDraft.parameters={multiplier:1,normalize:false};
  }else{
   const replacement=createMagicalField("ambient",editingMagicalFieldDraft.name,editingMagicalFieldDraft.id,planet,"scalar");
   editingMagicalFieldDraft.type=replacement.type;editingMagicalFieldDraft.outputKind="scalar";magicFieldKindSelect.value="scalar";
   editingMagicalFieldDraft.parameters=replacement.parameters;editingMagicalFieldDraft.palette=replacement.palette;
  }
  updateMagicalFieldOriginVisibility();renderMagicalFieldSettings();renderMagicalFieldPalette();
 });
 magicFieldKindSelect.addEventListener("change",()=>{
  if(!editingMagicalFieldDraft||magicFieldOriginSelect.value!=="original")return;
  editingMagicalFieldDraft.outputKind=magicFieldKindSelect.value;
  updateMagicalSourceModelOptions(editingMagicalFieldDraft.type);
  editingMagicalFieldDraft.type=magicFieldTypeSelect.value;
  renderMagicalFieldSettings();
 });
 magicFieldTypeSelect.addEventListener("change",()=>{
  if(!editingMagicalFieldDraft)return;
  const replacement=createMagicalField(
   magicFieldTypeSelect.value,editingMagicalFieldDraft.name,editingMagicalFieldDraft.id,planet,magicFieldKindSelect.value
  );
  editingMagicalFieldDraft.type=replacement.type;
  editingMagicalFieldDraft.parameters=replacement.parameters;
  editingMagicalFieldDraft.palette=replacement.palette;
  renderMagicalFieldSettings();renderMagicalFieldPalette();
 });
 magicDerivedOperationSelect.addEventListener("change",()=>{
  if(!editingMagicalFieldDraft)return;
  editingMagicalFieldDraft.type="derived";editingMagicalFieldDraft.operation=magicDerivedOperationSelect.value;
  editingMagicalFieldDraft.outputKind=derivedOperationDefinition().outputKind;
  updateMagicalDerivedInputs();updateMagicalFieldOriginVisibility();renderMagicalFieldSettings();
 });
 magicDerivedInputSelect.addEventListener("change",()=>{if(editingMagicalFieldDraft)editingMagicalFieldDraft.inputFieldId=magicDerivedInputSelect.value;});
 magicDerivedSecondaryInputSelect.addEventListener("change",()=>{if(editingMagicalFieldDraft)editingMagicalFieldDraft.secondaryInputFieldId=magicDerivedSecondaryInputSelect.value;});
 magicFieldNameInput.addEventListener("input",()=>{if(editingMagicalFieldDraft)editingMagicalFieldDraft.name=magicFieldNameInput.value;});
 magicFieldEnabledInput.addEventListener("change",()=>{if(editingMagicalFieldDraft)editingMagicalFieldDraft.enabled=magicFieldEnabledInput.checked;});
 magicFieldSeedInput.addEventListener("input",()=>{if(editingMagicalFieldDraft)editingMagicalFieldDraft.seed=magicFieldSeedInput.value;});
 addMagicColorButton.addEventListener("click",()=>{
  if(!editingMagicalFieldDraft||editingMagicalFieldDraft.palette.length>=5)return;
  const colors=editingMagicalFieldDraft.palette;colors.push([...colors[colors.length-1]]);renderMagicalFieldPalette();
 });
 newMagicFieldButton.addEventListener("click",()=>openMagicalFieldEditor());
 editMagicFieldButton.addEventListener("click",()=>{const field=currentMagicalField();if(field)openMagicalFieldEditor(field);});
 deleteMagicFieldButton.addEventListener("click",()=>{
  const index=magicalConfiguration.sources.findIndex(field=>field.id===selectedMagicalFieldId);if(index<0)return;
  const removed=magicalConfiguration.sources[index];
  const dependents=magicalConfiguration.sources.filter(field=>field.type==="derived"&&
   (field.inputFieldId===removed.id||field.secondaryInputFieldId===removed.id));
  if(dependents.length){magicFieldEditorStatus.textContent="Delete dependent derived fields first: "+dependents.map(field=>field.name).join(", ")+".";
   magicFieldEditor.hidden=false;return;}
  magicalConfiguration.sources.splice(index,1);
  for(const material of magicalConfiguration.materials)material.sourceIds=material.sourceIds.filter(id=>id!==removed.id);
  if(magicalConfiguration.selectedView==="field:"+removed.id||magicalConfiguration.selectedView.startsWith("component:"+removed.id+":")||magicalConfiguration.selectedView==="vector:"+removed.id){
   magicalConfiguration.selectedView=magicalFallbackView();
  }
  selectedMagicalFieldId=magicalConfiguration.sources[0]?.id||null;
  renderMagicalFieldList();updateMagicalViewOptions();scheduleResourceSave();
  if(currentLayer==="Magic")loadLayer("Magic").catch(reportLayerError);
 });
cancelMagicFieldButton.addEventListener("click",closeMagicalFieldEditor);
 saveMagicFieldButton.addEventListener("click",()=>{
  const name=magicFieldNameInput.value.trim(),draft=editingMagicalFieldDraft;
  if(!name){magicFieldEditorStatus.textContent="Enter a name for this field.";magicFieldNameInput.focus();return;}
  if(!draft)return;
  draft.name=name;
  const isDerived=magicFieldOriginSelect.value==="derived";
  if(isDerived){
   draft.type="derived";draft.operation=magicDerivedOperationSelect.value;
   draft.outputKind=derivedOperationDefinition(draft.operation).outputKind;
   draft.inputFieldId=magicDerivedInputSelect.value;
   draft.secondaryInputFieldId=derivedOperationDefinition(draft.operation).inputKinds.length>1?magicDerivedSecondaryInputSelect.value:"";
   const operation=derivedOperationDefinition(draft.operation);
   const first=magicalConfiguration.sources.find(field=>field.id===draft.inputFieldId);
   const second=operation.inputKinds.length>1?magicalConfiguration.sources.find(field=>field.id===draft.secondaryInputFieldId):null;
   if(!first||!first.enabled||first.outputKind!==operation.inputKinds[0]||
      (operation.inputKinds.length>1&&(!second||!second.enabled||second.outputKind!==operation.inputKinds[1]))){
    magicFieldEditorStatus.textContent="Choose enabled input fields with the types required by this operation.";return;
   }
   if(hasMagicalFieldCycle(draft)){magicFieldEditorStatus.textContent="This combination would create a circular derived-field dependency.";return;}
  }else{
   draft.type=magicFieldTypeSelect.value;draft.outputKind=magicFieldKindSelect.value;
   draft.seed=magicFieldSeedInput.value.trim();
  }
  draft.enabled=magicFieldEnabledInput.checked;
  const index=magicalConfiguration.sources.findIndex(field=>field.id===draft.id);
  if(index>=0){
   magicalConfiguration.sources[index]=draft;
   if(magicalConfiguration.selectedView==="field:"+draft.id||magicalConfiguration.selectedView==="vector:"+draft.id||
      magicalConfiguration.selectedView.startsWith("component:"+draft.id+":")){
    magicalConfiguration.selectedView=magicalSourceViewId(draft);
   }
  }else{
   draft.id=crypto.randomUUID();magicalConfiguration.sources.push(draft);
  }
  selectedMagicalFieldId=draft.id;
  if(!magicalConfiguration.selectedView||magicalConfiguration.selectedView==="field:combined"||magicalConfiguration.selectedView==="vector:combined"){
   magicalConfiguration.selectedView=magicalSourceViewId(draft);
  }
  closeMagicalFieldEditor();renderMagicalFieldList();updateMagicalViewOptions();scheduleResourceSave();
  if(currentLayer==="Magic")loadLayer("Magic").catch(reportLayerError);
 });
 magicMaterialSelect.addEventListener("change",updateMagicalMaterialDetails);
 magicMaterialFormationSelect.addEventListener("change",updateMagicalMaterialEditorVisibility);
 newMagicMaterialButton.addEventListener("click",()=>openMagicalMaterialEditor());
 editMagicMaterialButton.addEventListener("click",()=>{const material=magicalConfiguration.materials.find(item=>item.id===magicMaterialSelect.value);if(material)openMagicalMaterialEditor(material);});
 deleteMagicMaterialButton.addEventListener("click",()=>{
  const index=magicalConfiguration.materials.findIndex(item=>item.id===magicMaterialSelect.value);if(index<0)return;
  const removed=magicalConfiguration.materials[index];magicalConfiguration.materials.splice(index,1);
  if(magicalConfiguration.selectedView==="material:"+removed.id){const fallback=magicalConfiguration.sources.find(field=>field.enabled);magicalConfiguration.selectedView=fallback?"field:"+fallback.id:"field:combined";}
  updateMagicalViewOptions();scheduleResourceSave();if(currentLayer==="Magic")loadLayer("Magic").catch(reportLayerError);
 });
 cancelMagicMaterialButton.addEventListener("click",closeMagicalMaterialEditor);
 saveMagicMaterialButton.addEventListener("click",()=>{
  const name=magicMaterialNameInput.value.trim();
  const sourceIds=magicalMaterialFieldInputs.filter(item=>item.checkbox.checked).map(item=>item.fieldId);
  const hostDeposits=magicalHostControls.filter(item=>item.checkbox.checked).map(item=>item.hostId);
  if(!name){magicMaterialStatus.textContent="Enter a name for this material.";magicMaterialNameInput.focus();return;}
  if(!sourceIds.length){magicMaterialStatus.textContent="Select at least one named field affinity.";return;}
  const selected=sourceIds.map(id=>magicalConfiguration.sources.find(field=>field.id===id)).filter(Boolean);
  if(selected.length!==sourceIds.length||selected.some(field=>!field.enabled)){magicMaterialStatus.textContent="Every selected field must exist and be enabled.";return;}
  if(magicMaterialFormationSelect.value==="geological"&&!hostDeposits.length){magicMaterialStatus.textContent="Select at least one geological host deposit.";return;}
  if(magicMaterialFormationSelect.value==="biological"&&!selected.some(field=>field.type==="biological")){magicMaterialStatus.textContent="Select an ecosystem-biomass field for this material.";return;}
  if(magicMaterialFormationSelect.value==="transport"&&
   (!magicalConfiguration.sources.some(field=>field.enabled&&field.type==="circulation"&&field.outputKind==="vector")||
    !magicalConfiguration.sources.some(field=>field.enabled&&field.outputKind==="scalar"))){
   magicMaterialStatus.textContent="Transport accumulation needs a circulation vector and at least one scalar concentration field.";return;
  }
  const hex=magicMaterialColorInput.value.match(/^#([0-9a-f]{6})$/i);
  if(!hex){magicMaterialStatus.textContent="Choose a valid map color.";return;}
  const definition={
   id:editingMagicalMaterialId||crypto.randomUUID(),name,category:magicMaterialCategorySelect.value,
   rgb:[0,2,4].map(offset=>parseInt(hex[1].slice(offset,offset+2),16)),
   formation:magicMaterialFormationSelect.value,sourceIds,combineMode:magicMaterialCombineSelect.value,
   threshold:Math.max(.01,Math.min(.99,Number(magicMaterialThresholdInput.value)||.2)),
   enrichment:Math.max(.1,Math.min(2,Number(magicMaterialEnrichmentInput.value)||1)),hostDeposits
  };
  const index=magicalConfiguration.materials.findIndex(item=>item.id===definition.id);
  if(index>=0)magicalConfiguration.materials[index]=definition;else magicalConfiguration.materials.push(definition);
  magicalConfiguration.selectedView="material:"+definition.id;
  updateMagicalViewOptions();magicMaterialSelect.value=definition.id;updateMagicalMaterialDetails();
  closeMagicalMaterialEditor();scheduleResourceSave();if(currentLayer==="Magic")loadLayer("Magic").catch(reportLayerError);
 });
 renderMagicalFieldList();updateMagicalViewOptions();
 configureMagicButton.addEventListener("click",()=>{
  layerSelect.value="Magic";
  loadLayer("Magic").catch(reportLayerError);
 });
 if(magicButton)magicButton.addEventListener("click",()=>{
  resourcePopover.hidden=true;layerPopover.hidden=true;mapPopover.hidden=true;infoPopover.hidden=true;
  if(currentLayer!=="Magic"){
   layerSelect.value="Magic";
   loadLayer("Magic").catch(reportLayerError);
  }else setLegendOpen(!legendOpen);
 });
 resourceSelect.addEventListener("change",()=>{
  selectedResourceId=resourceSelect.value;updateResourceDetails();scheduleResourceSave();
 });
 showResourceButton.addEventListener("click",()=>{
  selectedResourceId=resourceSelect.value;
  if(selectedResourceId.startsWith("custom:")&&!selectedCustomResource()){
   reportLayerError(new Error("The selected custom resource no longer exists."));return;
  }
  geologyLayer.value="geoDeposits";ageOptions.hidden=true;layerSelect.value="Geology";
  resourcePopover.hidden=true;loadLayer("Geology").catch(reportLayerError);
  scheduleResourceSave();
 });
 newResourceButton.addEventListener("click",()=>openResourceEditor());
 editResourceButton.addEventListener("click",()=>{
  const definition=selectedCustomResource();if(definition)openResourceEditor(definition);
 });
 deleteResourceButton.addEventListener("click",()=>{
  const definition=selectedCustomResource();if(!definition)return;
  customResources.splice(customResources.indexOf(definition),1);
  selectedResourceId="builtin:all";buildResourceOptions();updateResourceDetails();scheduleResourceSave();
 });
 cancelResourceButton.addEventListener("click",closeResourceEditor);
 saveResourceButton.addEventListener("click",()=>{
  const name=resourceNameInput.value.trim();
  const sources=resourceSourceControls.filter(control=>control.checkbox.checked).map(control=>({
   key:control.key,weight:Number(control.weight.value)
  }));
  if(!name){resourceEditorStatus.textContent="Enter a name for this resource.";resourceNameInput.focus();return;}
  if(!sources.length){resourceEditorStatus.textContent="Select at least one geological source model.";return;}
  if(sources.some(source=>!Number.isFinite(source.weight)||source.weight<0.05||source.weight>2)){
   resourceEditorStatus.textContent="Source weights must be between 0.05 and 2.";return;
  }
  const rgb=resourceColorInput.value.match(/^#([0-9a-f]{6})$/i);
  if(!rgb){resourceEditorStatus.textContent="Choose a valid map color.";return;}
  const hex=rgb[1];
  const definition={
   id:editingResourceId||crypto.randomUUID(),name,category:resourceCategorySelect.value,
   rgb:[0,2,4].map(offset=>parseInt(hex.slice(offset,offset+2),16)),
   combineMode:resourceCombineSelect.value,sources
  };
  const index=customResources.findIndex(item=>item.id===definition.id);
  if(index>=0)customResources[index]=definition;else customResources.push(definition);
  selectedResourceId="custom:"+definition.id;
  buildResourceOptions();updateResourceDetails();closeResourceEditor();scheduleResourceSave();
 });
 magicLayerViewSelect.value=magicalConfiguration.selectedView;
 const reportLayerError=error=>{
  status.textContent=(error.message||"MAP RENDER FAILED").toUpperCase();
  status.classList.add("atlas-error");console.error(error);
 };
 const setFrame=async(index,expectedToken)=>{
  if(!frames.length||disposed)return;
  const selected=Math.max(0,Math.min(frames.length-1,index)),frame=frames[selected];
  const token=expectedToken===undefined?++renderToken:expectedToken;
  if(token!==renderToken)return;
  currentFrameIndex=selected;slider.value=String(selected);
  const age=Math.max(0,Number(historyMeta?.maxTime||0)-frame.time);
  biosphereController?.setMapTime(age);
  const ageLabel=age<=1e-3?"Present day":formatGeologicTime(age);
  if(isCivilization){
   const calendarYear=-3399+civilizationTime;
   civilizationController?.setYear(calendarYear);
   timeValue.textContent=calendarYear<=0?(Math.abs(calendarYear)+" BC"):(calendarYear+" AD");
   status.textContent=timeValue.textContent.toUpperCase()+" · CIVILIZATION STATE";
  }else{
   timeValue.textContent=timelineMode?ageLabel:"At "+ageLabel.toLowerCase();
   status.textContent=timelineMode?ageLabel.toUpperCase():ageLabel.toUpperCase()+" · "+currentLayer.toUpperCase();
  }
  await renderer.setSource(frame.blob,()=>token===renderToken&&!disposed);
  if(token!==renderToken||disposed)return;
  exportButton.disabled=false;
 };
 const loadLayer=async layer=>{
  pause();status.classList.remove("atlas-error");currentLayer=layer;
  layerButton.textContent=layer+" ▾";layerPopover.hidden=true;
  const magicalLayer=layer==="Magic";
  magicWorkspace.hidden=!magicalLayer;
  legendPanelTitle.textContent=magicalLayer?"MAGICAL GEOGRAPHY":"MAP LEGEND";
  legendPanel.classList.toggle("atlas-magic-panel",magicalLayer);
  if(magicalLayer){legendToggle.hidden=false;setLegendOpen(true);}
  showLayerOptions(layer);
  if(isCivilization&&civilizationController&&frames.length){
   civilizationController.setView(layer);
   status.textContent=(civilizationYearLabelForMap(-3399+civilizationTime)).toUpperCase()+" · "+layer.toUpperCase()+" VIEW";
   exportButton.disabled=false;
   return;
  }
  if(isCivilization&&civilizationController)civilizationController.setView(layer);
  const token=++renderToken,keepLegendOpen=magicalLayer||legendOpen;status.textContent="LOADING "+layer.toUpperCase()+" MAP";
  exportButton.disabled=true;layerSelect.disabled=true;
  if(keepLegendOpen){legend.hidden=false;legend.textContent="Updating legend…";}
  else{legend.hidden=true;legend.replaceChildren();legendToggle.hidden=true;mapStage.classList.remove("atlas-has-legend");}

  try{
   const historicalSatellite=!isCivilization&&layer==="Satellite"&&satelliteSource.value==="history";
   const historicalTerrain=!isCivilization&&layer==="Terrain";
   const historicalPlates=!isCivilization&&layer==="Plates"&&platesInspect.value==="none";
   timelineMode=historicalSatellite||historicalTerrain||historicalPlates;
   if(timelineMode){setLegendOpen(false);legendToggle.hidden=true;mapStage.classList.remove("atlas-has-legend");}
   if(!timelineMode)biosphereController?.setMapTime(0);

   if(timelineMode){
    frames=[];
    if(layer==="Satellite"){
     const previews=historyData?.satellite?.frames||[];
     if(!previews.length)throw new Error("The saved world does not contain the Satellite frames captured during geological simulation.");
     for(let index=0;index<previews.length;index++){
      const preview=previews[index],time=Number(preview.time)||0;
      const blob=preview.blob||await createSurfaceBlob(preview);
      frames.push({time,blob});
      if(index%25===0)status.textContent="LOADING SAVED SATELLITE FRAMES · "+Math.round((index+1)/previews.length*100)+"%";
      if(disposed||token!==renderToken)return;
     }
    }else{
     frames=await buildAtlasFrames(world,planet,historyMeta,assets,layer,status);
    }
    if(disposed||token!==renderToken)return;
    timeline.hidden=false;slider.disabled=false;playButton.disabled=false;
    slider.max=String(frames.length-1);
    oldestLabel.textContent=formatGeologicTime(Number(historyMeta.maxTime||300)).toUpperCase();
    await setFrame(frames.length-1,token);
    status.textContent=layer.toUpperCase()+" · "+frames.length+" HISTORICAL FRAMES";
   }else{
    if(!orogenResult)throw new Error("The saved finished Orogen surface is missing; reopen Planet Development and restore the world first.");
    const mode=layer.toLowerCase();
    const options={
     season:layer==="Satellite"?satelliteSeason.value:climateSeason.value,
     clouds:false,
     climateLayer:climateLayer.value,
     geologyLayer:geologyLayer.value,
     foodLayer:foodLayer.value,
     inspect:layer==="Plates"?platesInspect.value:"none"
    };
    let surface;
    if(isCivilization){
     surface=await paintOrogenView(orogenResult,"satellite",{season:"year",clouds:false});
    }else if(layer==="Magic"&&magicalConfiguration.sources.some(field=>field.enabled)){
     const magicalSnapshot=JSON.parse(JSON.stringify(magicalConfiguration));
      surface=await paintMagicalResource(orogenResult,magicalSnapshot,planet,magicalSnapshot.selectedView,{
       shouldContinue:()=>!disposed&&token===renderToken
      });
    }else if(layer==="Magic"){
     surface=await paintOrogenView(orogenResult,"satellite",{season:"year",clouds:false});
     surface.legend='<div class="evo-legend-head">No enabled magical fields</div><div class="evo-legend-note">Create a source in the Fields tab to generate magical geography.</div>';
    }else if(layer==="Geology"&&geologyLayer.value==="geoDeposits"&&selectedResourceId.startsWith("custom:")){
     const definition=customResources.find(item=>"custom:"+item.id===selectedResourceId);
     if(!definition)throw new Error("The selected custom resource definition could not be found.");
     surface=await paintCustomResource(orogenResult,definition);
    }else{
     options.geologyPick=selectedResourcePick();
     options.geologyAge=ageSelect.value;
     options.geologyAgePick=ageResourceSelect.value||"all";
     surface=await paintOrogenView(orogenResult,mode,options);
    }
    if(disposed||token!==renderToken)return;
    const blob=await createSurfaceBlob(surface);
    if(disposed||token!==renderToken)return;
    frames=[{time:Number(historyMeta.currentTime??historyMeta.maxTime??0),blob}];
    if(isCivilization){
     timeline.hidden=false;slider.min="0";slider.max="5199";slider.step="1";slider.value="5199";slider.disabled=false;
     oldestLabel.textContent="3400 BC";presentLabel.textContent="1800 AD";
     timeValue.textContent="Present";playButton.hidden=true;playButton.disabled=true;
    }else{
     timeline.hidden=true;slider.disabled=true;playButton.disabled=true;
    }
    legend.innerHTML=surface.legend||"";
    const hasLegend=Boolean(surface.legend),hasMagicalWorkspace=layer==="Magic";
    legend.hidden=!hasLegend;
    legendToggle.hidden=!(hasLegend||hasMagicalWorkspace);
    mapStage.classList.toggle("atlas-has-legend",hasLegend||hasMagicalWorkspace);
    if(hasMagicalWorkspace)setLegendOpen(true);
    else if(hasLegend)setLegendOpen(keepLegendOpen);
    else setLegendOpen(false);
    slider.max=isCivilization?"5199":"0";
    await setFrame(0,token);
    if(isCivilization){
     slider.value=String(civilizationTime);
     const calendarYear=-3399+civilizationTime;
     timeValue.textContent=calendarYear<=0?(Math.abs(calendarYear)+" BC"):(calendarYear+" AD");
     status.textContent=timeValue.textContent.toUpperCase()+" · CIVILIZATION MAP";
    }

   }
   if(disposed||token!==renderToken)return;
  }catch(error){
   if(error?.name==="AbortError"||disposed||token!==renderToken)return;
   throw error;
  }finally{
   if(!disposed&&token===renderToken)layerSelect.disabled=false;
  }
 };

 try{
  renderer=createEqualEarthRenderer(canvas);
  if(mode==="biosphere"){
   biosphereController=await mountBiospherePanels({
    rightPanel,bottomPanel,mapPane:mapStage,mapCanvas:canvas,world,planet,magicalConfiguration,
    mapOptions:{
     projection:projectionSelect.value,
     centralMeridian:Number(meridianInput.value),
     flipPoles:flipPolesInput.checked
    },
    onSelection:()=>{
     workspace.classList.add("atlas-bottom-panel-open");
     syncPanelButtons();
    },
    onIntellectualSpeciesChange:ready=>onIntellectualSpeciesChange?.(Boolean(ready)),
    onRequestAge:age=>{
     const jump=()=>{
      if(!frames.length||!timelineMode)return;
      const target=Number(historyMeta?.maxTime||0)-Number(age||0);
      let nearest=0,distance=Infinity;
      for(let index=0;index<frames.length;index++){
       const candidate=Math.abs(Number(frames[index].time||0)-target);
       if(candidate<distance){distance=candidate;nearest=index;}
      }
      setFrame(nearest).catch(reportLayerError);
     };
     if(!timelineMode){
      satelliteSource.value="history";
      loadLayer("Satellite").then(jump).catch(reportLayerError);
     }else jump();
    }
   });
  }
  updateMapOptions();
  planetButton.addEventListener("click",()=>{infoPopover.hidden=!infoPopover.hidden;layerPopover.hidden=true;resourcePopover.hidden=true;mapPopover.hidden=true;});
  detailsButton.addEventListener("click",()=>{infoPopover.hidden=!infoPopover.hidden;layerPopover.hidden=true;resourcePopover.hidden=true;mapPopover.hidden=true;});
  layerButton.addEventListener("click",()=>{layerPopover.hidden=!layerPopover.hidden;resourcePopover.hidden=true;infoPopover.hidden=true;mapPopover.hidden=true;});
  if(resourceButton)resourceButton.addEventListener("click",()=>{
   resourcePopover.hidden=!resourcePopover.hidden;layerPopover.hidden=true;infoPopover.hidden=true;mapPopover.hidden=true;
  });
  mapButton.addEventListener("click",()=>{mapPopover.hidden=!mapPopover.hidden;layerPopover.hidden=true;resourcePopover.hidden=true;infoPopover.hidden=true;});
  exportButton.addEventListener("click",()=>{
   const frame=frames[currentFrameIndex];if(!frame?.blob)return;
   const url=URL.createObjectURL(frame.blob),anchor=document.createElement("a");
   const worldName=(world.name||"world").replace(/[^a-z0-9-_]+/gi,"-");
   const planetName=(planet.name||"planet").replace(/[^a-z0-9-_]+/gi,"-");
   const age=Math.max(0,Number(historyMeta?.maxTime||0)-frame.time);
   biosphereController?.setMapTime(age);
   const timeSuffix=age<=1e-3?"-present-day":"-"+String(Math.round(age))+"Myr-ago";
   const extension=frame.blob.type==="image/webp"?"webp":"png";
   anchor.href=url;anchor.download=worldName+"-"+planetName+"-"+currentLayer.toLowerCase()+timeSuffix+"."+extension;
   anchor.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  });
  layerSelect.addEventListener("change",()=>loadLayer(layerSelect.value).catch(reportLayerError));
  geologyLayer.addEventListener("change",()=>{
   ageOptions.hidden=geologyLayer.value!=="geoAges";
   loadLayer(layerSelect.value).catch(reportLayerError);
  });
  ageSelect.addEventListener("change",()=>{updateAgeResources();loadLayer(layerSelect.value).catch(reportLayerError);});
  ageResourceSelect.addEventListener("change",()=>loadLayer(layerSelect.value).catch(reportLayerError));
  satelliteSource.addEventListener("change",()=>{showLayerOptions(layerSelect.value);loadLayer(layerSelect.value).catch(reportLayerError);});
  satelliteSeason.addEventListener("change",()=>loadLayer(layerSelect.value).catch(reportLayerError));
  climateLayer.addEventListener("change",()=>loadLayer(layerSelect.value).catch(reportLayerError));
  climateSeason.addEventListener("change",()=>loadLayer(layerSelect.value).catch(reportLayerError));
  foodLayer.addEventListener("change",()=>loadLayer(layerSelect.value).catch(reportLayerError));
  platesInspect.addEventListener("change",()=>loadLayer(layerSelect.value).catch(reportLayerError));
  for(const [key,input] of foodControls)input.addEventListener("change",()=>{
   const options={};options[key]=input.checked;setFarmingTechniques(options);
   Promise.resolve(onFarmingTechniquesChange?.(farmingTechniques())).catch(reportLayerError);
   if(layerSelect.value==="Food")loadLayer("Food").catch(reportLayerError);
  });

  projectionSelect.addEventListener("change",updateMapOptions);
  meridianInput.addEventListener("input",()=>{
   meridianValue.textContent=meridianInput.value+"°";updateMapOptions();
  });
  meridianInput.addEventListener("change",()=>saveMapViewPreferences().catch(reportMapPreferenceError));
  latitudeInput.addEventListener("change",updateMapOptions);longitudeInput.addEventListener("change",updateMapOptions);
  flipPolesInput.addEventListener("change",()=>{updateMapOptions();saveMapViewPreferences().catch(reportMapPreferenceError);});
  const reportNavigationError=error=>{
   status.textContent="VIEWER NAVIGATION FAILED · "+(error.message||"UNKNOWN ERROR").toUpperCase();
   status.classList.add("atlas-error");
   console.error("Could not navigate between map viewers.",error);
  };
  previousButton.addEventListener("click",async()=>{
   try{await onPrevious?.();}
   catch(error){reportNavigationError(error);}
  });
  nextButton.addEventListener("click",async()=>{
   try{await onNext?.();}
   catch(error){reportNavigationError(error);}
  });
  slider.addEventListener("input",()=>{
   if(isCivilization){
    civilizationTime=Math.max(0,Math.min(5199,Number(slider.value)));
    const calendarYear=-3399+civilizationTime;
    const label=calendarYear<=0?(Math.abs(calendarYear)+" BC"):(calendarYear+" AD");
    timeValue.textContent=label;
    civilizationController?.setYear(calendarYear);
    status.textContent=label.toUpperCase()+" · CIVILIZATION STATE";
    return;
   }
   pause();setFrame(Number(slider.value)).catch(reportLayerError);
  });
  playButton.addEventListener("click",()=>{
   if(playTimer!==null){pause();return;}if(!timelineMode||!frames.length)return;
   if(Number(slider.value)>=frames.length-1)setFrame(0).catch(reportLayerError);
   playButton.textContent="Ⅱ";playButton.title="Pause geological history";
   playTimer=setInterval(()=>{
    const current=Number(slider.value);
    if(current>=frames.length-1){pause();return;}
    setFrame(current+1).catch(error=>{pause();reportLayerError(error);});
   },180);
  });

  if(mode==="resources"){
   buildResourceOptions();
   updateResourceDetails();
  }
  historyMeta=planetState.tectonicHistory||(world.primaryPlanetId===planet.id?world.tectonicHistory:null);
  if(!historyMeta?.enabled)throw new Error("Generate tectonic history for this planet in Planet Development first.");
  oldestLabel.textContent=isCivilization?"3400 BC":formatGeologicTime(Number(historyMeta.maxTime||300)).toUpperCase();
  if(isCivilization){satelliteSource.value="present";platesInspect.value="presentFloorAge";}
  historyData=await WorldStorage.getPlanetHistory(world.id,planet.id);
  if(!historyData?.frames?.length)throw new Error("Saved tectonic history frames are missing. Rebuild the history in Planet Development.");
  biosphereController?.setClimateHistory(historyData.climate,historyData.mesh,historyMeta.maxTime);
  assets=await WorldStorage.listAssets(world.id);
  if(isCivilization){
   civilizationController=await mountCivilizationPanels({
    rightPanel,bottomPanel,mapPane:mapStage,mapCanvas:canvas,world,planet,
    orogenResult,historyData,
    mapOptions:{
     projection:projectionSelect.value,
     centralMeridian:Number(meridianInput.value),
     flipPoles:flipPolesInput.checked
    },
    statusElement:status
   });
   civilizationController.setYear(-3399+civilizationTime);
  }
  await loadLayer(isCivilization?"Settlements":"Satellite");
 }catch(error){reportLayerError(error);}
 return root;
}
