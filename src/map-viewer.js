import { paintOrogenView, setFarmingTechniques, farmingTechniques } from "./orogen-display.js";
import { AGES } from "../vendor/world-orogen/full/v2/js/geology/ages.js";
import { RESOURCE_SOURCES, paintCustomResource } from "./resource-catalog.js";
import { mountBiospherePanels } from "./biosphere-viewer.js";

const MAP_WIDTH=2048;
const LAYERS=["Satellite","Terrain","Climate","Geology","Food","Heightmap","Plates"];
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
export async function mountMapViewer({root,world,planet,parent,orogenResult,mode="resources",onFarmingTechniquesChange,onPrevious,onNext}){
 if(!root||root.id!=="map-viewer")throw new Error("The shared map viewer element is missing.");
 if(!["resources","biosphere","civilization"].includes(mode))throw new Error("Unknown map viewer mode: "+mode);
 const isCivilization=mode==="civilization";
 const hasSidePanels=mode==="biosphere"||isCivilization;
 if(!world?.id||!planet?.id)throw new Error("A saved world and selected planet are required.");
 const savedResourceData=await WorldStorage.getPlanetResources(world.id,planet.id);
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
 const resourceButton=mode==="resources"?makeButton("Resources ▾","atlas-toolbar-button","Choose or create a resource map"):null;
 const detailsButton=makeButton("ⓘ","atlas-toolbar-icon","Planet information");
 const previousButton=makeButton("‹","atlas-toolbar-icon",mode==="resources"?"Return to planet development":"Previous viewer");
 previousButton.setAttribute("aria-label",mode==="resources"?"Return to planet development":"Previous viewer");
 const nextButton=makeButton("›","atlas-toolbar-icon",mode==="civilization"?"No later viewer is available":"Next viewer");
 nextButton.setAttribute("aria-label",mode==="civilization"?"No later viewer is available":"Next viewer");
 nextButton.disabled=mode==="civilization";
 let rightToggleButton=null,bottomToggleButton=null;
 if(hasSidePanels){
  rightToggleButton=makeButton(isCivilization?"Network":"Tree","atlas-toolbar-button",isCivilization?"Show or hide the civilization structure panel":"Show or hide the lineage tree panel");
  bottomToggleButton=makeButton("Details","atlas-toolbar-button","Show or hide the details panel");
  rightToggleButton.setAttribute("aria-label",isCivilization?"Toggle civilization structure panel":"Toggle lineage tree panel");
  bottomToggleButton.setAttribute("aria-label",isCivilization?"Toggle culture and settlement details":"Toggle animal descriptions");
 }
 toolbar.append(planetButton,layerButton);
 if(resourceButton)toolbar.append(resourceButton);
 toolbar.append(mapButton,exportButton,previousButton,nextButton);
 if(hasSidePanels)toolbar.append(rightToggleButton,bottomToggleButton);
 toolbar.append(detailsButton);

 const layerPopover=createElement("div","atlas-popover atlas-layer-popover");layerPopover.hidden=true;
 layerPopover.append(createElement("div","atlas-popover-title","MAP LAYER"));
 const layerSelect=createSelectControl(layerPopover,"View",LAYERS.map(layer=>[layer,layer]));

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
 const legendCloseButton=makeButton("×","atlas-legend-close","Close map legend");
 legendCloseButton.setAttribute("aria-label","Close map legend");
 legendHeading.append(createElement("strong","","MAP LEGEND"),legendCloseButton);
 legendPanel.append(legendHeading,legend);
 let legendOpen=false;
 const setLegendOpen=open=>{
  legendOpen=Boolean(open)&&!legendToggle.hidden;
  mapPane.classList.toggle("atlas-legend-open",legendOpen);
  legendPanel.hidden=!legendOpen;
  legendToggle.setAttribute("aria-expanded",String(legendOpen));
  legendToggle.textContent=legendOpen?"Legend ×":"Legend ▾";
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
   :createViewerPanel("LINEAGE TREE","Species lineages and evolutionary relationships will appear here.", "atlas-right-panel");
  const bottomContent=isCivilization
   ?createViewerPanel("CULTURE & SETTLEMENT DETAILS","Descriptions and information for the selected civilization will appear here.", "atlas-bottom-panel")
   :createViewerPanel("ANIMAL DESCRIPTIONS","Animal and species descriptions will appear here when the biosphere data is available.", "atlas-bottom-panel");
  rightPanel=rightContent.panel;bottomPanel=bottomContent.panel;
  workspace.append(rightPanel,bottomPanel);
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
 let biosphereController=null;
 let resourceSaveTimer=null,resourceSaveQueue=Promise.resolve(),editingResourceId=null,resourceSourceControls=[];
 let currentLayer="Satellite",timelineMode=true,disposed=false,renderToken=0,currentFrameIndex=0,civilizationTime=5000;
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
   schemaVersion:1,planetId:planet.id,selectedResourceId,
   definitions:customResources.map(definition=>({
    id:definition.id,name:definition.name,category:definition.category,rgb:[...definition.rgb],
    combineMode:definition.combineMode,sources:definition.sources.map(source=>({key:source.key,weight:source.weight}))
   }))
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
 const cleanup=async()=>{
  if(disposed)return Promise.all([mapPreferencesSave,flushResourceSave()]);
  await Promise.all([mapPreferencesSave,flushResourceSave(),biosphereController?.cleanup()]);
  pause();renderToken++;renderer?.destroy();disposed=true;
 };
 root.mapViewerCleanup=cleanup;

 function showLayerOptions(layer){
  satelliteOptions.hidden=layer!=="Satellite";
  climateOptions.hidden=layer!=="Climate";
  geologyOptions.hidden=layer!=="Geology";
  ageOptions.hidden=layer!=="Geology"||geologyLayer.value!=="geoAges";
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
  timeValue.textContent=timelineMode?ageLabel:"At "+ageLabel.toLowerCase();
  status.textContent=timelineMode?ageLabel.toUpperCase():ageLabel.toUpperCase()+" · "+currentLayer.toUpperCase();
  await renderer.setSource(frame.blob,()=>token===renderToken&&!disposed);
  if(token!==renderToken||disposed)return;
  exportButton.disabled=false;
 };
 const loadLayer=async layer=>{
  pause();status.classList.remove("atlas-error");currentLayer=layer;
  layerButton.textContent=layer+" ▾";layerPopover.hidden=true;
  showLayerOptions(layer);
  const token=++renderToken,keepLegendOpen=legendOpen;status.textContent="LOADING "+layer.toUpperCase()+" MAP";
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
    if(layer==="Geology"&&geologyLayer.value==="geoDeposits"&&selectedResourceId.startsWith("custom:")){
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
     timeline.hidden=false;slider.min="0";slider.max="5000";slider.step="10";slider.value="5000";slider.disabled=false;
     oldestLabel.textContent="5,000 YEARS AGO";presentLabel.textContent="PRESENT";
     timeValue.textContent="Present";playButton.hidden=true;playButton.disabled=true;
    }else{
     timeline.hidden=true;slider.disabled=true;playButton.disabled=true;
    }
    legend.innerHTML=surface.legend||"";
    const hasLegend=Boolean(surface.legend);
    legend.hidden=!hasLegend;legendToggle.hidden=!hasLegend;
    mapStage.classList.toggle("atlas-has-legend",hasLegend);
    if(hasLegend)setLegendOpen(keepLegendOpen);else setLegendOpen(false);
    slider.max=isCivilization?"5000":"0";
    await setFrame(0,token);
    if(isCivilization){
     slider.value=String(civilizationTime);
     const yearsAgo=Math.max(0,5000-civilizationTime);
     timeValue.textContent=yearsAgo===0?"Present":Math.round(yearsAgo).toLocaleString()+" years ago";
     status.textContent=timeValue.textContent.toUpperCase()+" · PRESENT-DAY MAP";
    }

   }
   if(disposed||token!==renderToken)return;
  }finally{
   if(!disposed&&token===renderToken)layerSelect.disabled=false;
  }
 };

 try{
  renderer=createEqualEarthRenderer(canvas);
  if(mode==="biosphere"){
   biosphereController=await mountBiospherePanels({
    rightPanel,bottomPanel,mapPane:mapStage,mapCanvas:canvas,world,planet,
    mapOptions:{
     projection:projectionSelect.value,
     centralMeridian:Number(meridianInput.value),
     flipPoles:flipPolesInput.checked
    },
    onSelection:()=>{
     workspace.classList.add("atlas-bottom-panel-open");
     syncPanelButtons();
    },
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
    civilizationTime=Math.max(0,Math.min(5000,Number(slider.value)));
    const yearsAgo=Math.max(0,5000-civilizationTime);
    const label=yearsAgo===0?"Present":Math.round(yearsAgo).toLocaleString()+" years ago";
    timeValue.textContent=label;status.textContent=label.toUpperCase()+" · PRESENT-DAY MAP UNCHANGED";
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
  oldestLabel.textContent=isCivilization?"5,000 YEARS AGO":formatGeologicTime(Number(historyMeta.maxTime||300)).toUpperCase();
  if(isCivilization){satelliteSource.value="present";platesInspect.value="presentFloorAge";}
  historyData=await WorldStorage.getPlanetHistory(world.id,planet.id);
  if(!historyData?.frames?.length)throw new Error("Saved tectonic history frames are missing. Rebuild the history in Planet Development.");
  biosphereController?.setClimateHistory(historyData.climate,historyData.mesh,historyMeta.maxTime);
  assets=await WorldStorage.listAssets(world.id);
  await loadLayer("Satellite");
 }catch(error){reportLayerError(error);}
 return root;
}
