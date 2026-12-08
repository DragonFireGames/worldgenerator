import { paintOrogenView } from "./orogen-display.js";

const MAP_WIDTH=2048;
const LAYERS=["Terrain","Satellite","Plates"];
function createElement(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text!==undefined)element.textContent=text;
 return element;
}
function makeButton(label,className,title){
 const button=createElement("button",className,label);button.type="button";if(title)button.title=title;return button;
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
 return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not cache Orogen surface export.")),"image/webp",.9));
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
  if(viewportAspect>mapAspect){projected.x*=mapAspect/viewportAspect;}else{projected.y*=viewportAspect/mapAspect;}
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
 const seed=String(history.seed),maxTime=Number(history.maxTime||1200),step=Math.max(1,Number(history.timeStep||10));
 const prefix=planet.id+"|"+seed+"|"+Number(history.simCells)+"|"+Number(history.terrainCells)+"|biosphere-atlas-v3-2048|"+layer+"|";
 const times=[];for(let time=0;time<=maxTime+1e-6;time+=step)times.push(Math.max(0,Math.round(time*1000)/1000));
 const roundedMax=Math.max(0,Math.round(maxTime*1000)/1000);
 if(times[times.length-1]!==roundedMax)times.push(roundedMax);
 const cache=new Map(assets.filter(asset=>asset.kind==="biosphere-geology"&&asset.name.startsWith(prefix)).map(asset=>[Number(asset.name.slice(prefix.length)),asset.blob]));
 const missing=times.filter(time=>!cache.has(time));
 if(missing.length){
  status.textContent="PREPARING "+missing.length+" GEOLOGICAL FRAMES";
  const historyData=await WorldStorage.getPlanetHistory(world.id,planet.id);
  if(!historyData?.frames?.length)throw new Error("Saved tectonic history frames are missing.");
  await WorldOrogenBridge.restore({seed,simCells:Number(history.simCells),terrainCells:Number(history.terrainCells)},historyData,()=>{});
  try{
   for(let index=0;index<missing.length;index++){
    const time=missing[index],surface=await WorldOrogenBridge.render({time,layer,width:MAP_WIDTH});
    const blob=await createSurfaceBlob(surface);
    const savedAsset=await WorldStorage.saveAsset(world.id,"biosphere-geology",prefix+time,blob);assets.push(savedAsset);cache.set(time,blob);
    status.textContent="RENDERING "+layer.toUpperCase()+" · "+Math.round((index+1)/missing.length*100)+"%";
   }
  }finally{WorldOrogenBridge.stop();}
 }
 return times.map(time=>({time,blob:cache.get(time)}));
}
export async function mountBiosphereView({root,world,planet,parent,onReturn}){
 if(!root||root.id!=="biosphere-view")throw new Error("The permanent biosphere workspace element is missing.");
 if(!world?.id||!planet?.id)throw new Error("A saved world and selected planet are required.");
 root.biosphereCleanup?.();
 const stageStates=Object.assign({},world.stageStates||{},{biosphere:"in-progress"});
 await WorldStorage.updateWorld(world.id,{currentStage:"biosphere",stageStates});
 root.replaceChildren();
 const workspace=createElement("div","atlas-workspace"),canvas=createElement("canvas","atlas-globe");
 canvas.setAttribute("aria-label","Projected planetary surface map");
 const toolbar=createElement("nav","atlas-toolbar");
 const planetButton=makeButton(planet.name||"Planet","atlas-toolbar-button","Planet details");
 const layerButton=makeButton("Terrain ▾","atlas-toolbar-button","Choose map layer");
 const mapButton=makeButton("Map ▾","atlas-toolbar-button","Map projection, coordinate grid, and orientation");
 const detailsButton=makeButton("ⓘ","atlas-toolbar-icon","Planet information");
 const backButton=makeButton("×","atlas-toolbar-icon","Return to planet development");
 toolbar.append(planetButton,layerButton,mapButton,detailsButton,backButton);
 const layerPopover=createElement("div","atlas-popover atlas-layer-popover");layerPopover.hidden=true;
 layerPopover.append(createElement("div","atlas-popover-title","MAP LAYER"));
 const layerSelect=createElement("select","atlas-layer-select");
 for(const layer of LAYERS){const option=createElement("option","",layer);option.value=layer;layerSelect.append(option);}
 layerPopover.append(layerSelect);
 const mapPopover=createElement("div","atlas-popover atlas-map-popover");mapPopover.hidden=true;
 mapPopover.append(createElement("div","atlas-popover-title","MAP PROJECTION"));
 const projectionSelect=createElement("select","atlas-layer-select");
 for(const [value,label] of [["equal-earth","Equal Earth"],["equirectangular","Equirectangular"]]){const option=createElement("option","",label);option.value=value;projectionSelect.append(option);}
 mapPopover.append(projectionSelect);
 const meridianLabel=createElement("label","atlas-map-label","Prime meridian");
 const meridianValue=createElement("output","atlas-map-value","0°");
 const meridianInput=createElement("input","atlas-map-range");meridianInput.type="range";meridianInput.min="-180";meridianInput.max="180";meridianInput.step="1";meridianInput.value="0";meridianInput.setAttribute("aria-label","Prime meridian");
 meridianLabel.append(meridianValue);mapPopover.append(meridianLabel,meridianInput);
 const latitudeLabel=createElement("label","atlas-map-check","Latitude lines");
 const latitudeInput=createElement("input");latitudeInput.type="checkbox";latitudeInput.checked=true;latitudeLabel.prepend(latitudeInput);
 const longitudeLabel=createElement("label","atlas-map-check","Longitude lines");
 const longitudeInput=createElement("input");longitudeInput.type="checkbox";longitudeInput.checked=true;longitudeLabel.prepend(longitudeInput);
 const flipPolesLabel=createElement("label","atlas-map-check","Swap north and south poles");
 const flipPolesInput=createElement("input");flipPolesInput.type="checkbox";flipPolesInput.checked=false;flipPolesLabel.prepend(flipPolesInput);
 mapPopover.append(latitudeLabel,longitudeLabel,flipPolesLabel);
 const infoPopover=createElement("div","atlas-popover atlas-info-popover");infoPopover.hidden=true;
 infoPopover.append(createElement("strong","atlas-info-name",planet.name||"Unnamed planet"),createElement("span","atlas-info-meta",parent?"Moon of "+parent.name:(planet.classification||planet.habitabilityClass||"Planet")),createElement("span","atlas-info-meta","Geological reconstruction"));
 const status=createElement("div","atlas-status","LOADING GEOLOGICAL HISTORY");
 const timeline=createElement("div","atlas-timeline-popout");
 const timeValue=createElement("strong","atlas-time-value","—");
 const slider=createElement("input","atlas-slider");slider.type="range";slider.min="0";slider.max="0";slider.step="1";slider.value="0";slider.disabled=true;slider.setAttribute("aria-label","Geological history");
 const sliderWrap=createElement("div","atlas-slider-wrap");
 const oldestLabel=createElement("span","atlas-time-end","OLDEST");
 const presentLabel=createElement("span","atlas-time-end","PRESENT");
 const sliderEnds=createElement("div","atlas-slider-ends");sliderEnds.append(oldestLabel,presentLabel);sliderWrap.append(slider,sliderEnds);
 const playButton=makeButton("▶","atlas-play-button","Play geological history");
 timeline.append(createElement("span","atlas-timeline-label","GEOLOGIC TIME"),sliderWrap,timeValue,playButton);
 workspace.append(canvas,toolbar,layerPopover,mapPopover,infoPopover,status,timeline);root.append(workspace);
 let renderer=null,frames=[],playTimer=null,historyMeta=null,assets=[];
 let disposed=false,renderToken=0;
 const pause=()=>{if(playTimer!==null)clearInterval(playTimer);playTimer=null;playButton.textContent="▶";playButton.title="Play geological history";};
 const cleanup=()=>{if(disposed)return;disposed=true;pause();renderToken++;renderer?.destroy();};
 root.biosphereCleanup=cleanup;
 const setFrame=async index=>{
  if(!frames.length||disposed)return;
  const selected=Math.max(0,Math.min(frames.length-1,index)),frame=frames[selected],token=++renderToken;
  slider.value=String(selected);
  const age=Math.max(0,Number(historyMeta?.maxTime||0)-frame.time);
  timeValue.textContent=formatGeologicTime(age);status.textContent=formatGeologicTime(age).toUpperCase();
  await renderer.setSource(frame.blob,()=>token===renderToken&&!disposed);if(token!==renderToken||disposed)return;
 };
 const loadLayer=async layer=>{
  pause();status.classList.remove("atlas-error");layerButton.textContent=layer+" ▾";layerPopover.hidden=true;
  const token=++renderToken;status.textContent="LOADING "+layer.toUpperCase()+" MAP";layerSelect.disabled=true;
  try{
   if(layer==="Satellite"){
    frames=[];slider.disabled=true;playButton.disabled=true;timeValue.textContent="Present-day surface";
    const saved=await WorldStorage.loadWorld(world.id);
    const checkpoint=saved.checkpoints.filter(item=>item.stage==="planet"&&item.data?.planetId===planet.id&&item.data?.result)
     .sort((a,b)=>Number(b.version||0)-Number(a.version||0))[0];
    if(!checkpoint)throw new Error("Satellite imagery is unavailable. Complete and save Planet Development for this world first.");
    const cacheName=planet.id+"|checkpoint-"+checkpoint.version+"|annual-satellite-v1";
    let asset=assets.find(item=>item.kind==="biosphere-satellite"&&item.name===cacheName);
    let blob=asset?.blob;
    if(!blob){
     status.textContent="STYLING PRESENT-DAY SATELLITE SURFACE";
     const surface=await paintOrogenView(checkpoint.data.result,"satellite",{season:"year",clouds:false});
     blob=await createSurfaceBlob(surface);
     if(disposed||token!==renderToken)return;
     asset=await WorldStorage.saveAsset(world.id,"biosphere-satellite",cacheName,blob);assets.push(asset);
    }
    if(disposed||token!==renderToken)return;
    await renderer.setSource(blob,()=>token===renderToken&&!disposed);
    if(token!==renderToken||disposed)return;
    status.textContent="SATELLITE · PRESENT-DAY SURFACE";
    return;
   }
   playButton.disabled=false;
   frames=await buildAtlasFrames(world,planet,historyMeta,assets,layer,status);
   if(disposed||token!==renderToken)return;
   slider.max=String(frames.length-1);slider.disabled=false;await setFrame(frames.length-1);
   status.textContent=layer.toUpperCase()+" · "+frames.length+" CACHED FRAMES";
  }finally{if(!disposed)layerSelect.disabled=false;}
 };
 try{
  renderer=createEqualEarthRenderer(canvas);
  planetButton.addEventListener("click",()=>{infoPopover.hidden=!infoPopover.hidden;layerPopover.hidden=true;mapPopover.hidden=true;});
  detailsButton.addEventListener("click",()=>{infoPopover.hidden=!infoPopover.hidden;layerPopover.hidden=true;mapPopover.hidden=true;});
  layerButton.addEventListener("click",()=>{layerPopover.hidden=!layerPopover.hidden;infoPopover.hidden=true;mapPopover.hidden=true;});
  mapButton.addEventListener("click",()=>{mapPopover.hidden=!mapPopover.hidden;layerPopover.hidden=true;infoPopover.hidden=true;});
  const updateMapOptions=()=>renderer?.setOptions({projection:projectionSelect.value,centralMeridian:Number(meridianInput.value),latitudes:latitudeInput.checked,longitudes:longitudeInput.checked,flipPoles:flipPolesInput.checked});
  projectionSelect.addEventListener("change",updateMapOptions);
  meridianInput.addEventListener("input",()=>{meridianValue.textContent=meridianInput.value+"°";updateMapOptions();});
  latitudeInput.addEventListener("change",updateMapOptions);longitudeInput.addEventListener("change",updateMapOptions);
  flipPolesInput.addEventListener("change",updateMapOptions);
  backButton.addEventListener("click",()=>{cleanup();Promise.resolve(onReturn?.()).catch(error=>console.error(error));});
  layerSelect.addEventListener("change",()=>loadLayer(layerSelect.value).catch(error=>{status.textContent=(error.message||"MAP EXPORT FAILED").toUpperCase();status.classList.add("atlas-error");console.error(error);}));
  slider.addEventListener("input",()=>{pause();setFrame(Number(slider.value)).catch(error=>{status.textContent="MAP DISPLAY FAILED";console.error(error);});});
  playButton.addEventListener("click",()=>{
   if(playTimer!==null){pause();return;}if(!frames.length)return;
   if(Number(slider.value)>=frames.length-1)setFrame(0).catch(error=>{status.textContent="PLAYBACK FAILED";console.error(error);});
   playButton.textContent="Ⅱ";playButton.title="Pause geological history";
   playTimer=setInterval(()=>{const current=Number(slider.value);if(current>=frames.length-1){pause();return;}setFrame(current+1).catch(error=>{pause();status.textContent="PLAYBACK FAILED";console.error(error);});},180);
  });
  const planetState=world.planetStates?.[planet.id]||{};
  historyMeta=planetState.tectonicHistory||(world.primaryPlanetId===planet.id?world.tectonicHistory:null);
  if(!historyMeta?.enabled)throw new Error("Generate tectonic history for this planet in Planet Development first.");
  oldestLabel.textContent=formatGeologicTime(Number(historyMeta.maxTime||1200)).toUpperCase();
  presentLabel.textContent="PRESENT";
  const historyData=await WorldStorage.getPlanetHistory(world.id,planet.id);
  if(!historyData?.frames?.length)throw new Error("Saved tectonic history frames are missing. Rebuild the history in Planet Development.");
  assets=await WorldStorage.listAssets(world.id);
  await loadLayer("Terrain");
 }catch(error){status.textContent=error.message||"Could not load geological atlas.";status.classList.add("atlas-error");console.error(error);}
 return root;
}
