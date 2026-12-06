/* Spherical continent and plate kinematics with a hypsometric elevation output. */
(function(){
"use strict";
const GRID_WIDTH=512,GRID_HEIGHT=256,LIVE_WIDTH=2048,LIVE_HEIGHT=1024,FINAL_WIDTH=4096,FINAL_HEIGHT=2048,TAU=Math.PI*2,PI=Math.PI;
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function smooth(a,b,x){const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);}
function hashSeed(value){let h=2166136261;for(const c of String(value)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function randomFrom(seed){let s=hashSeed(seed);return()=>{s+=0x6D2B79F5;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function vector(r){const z=r()*2-1,a=r()*TAU,q=Math.sqrt(Math.max(0,1-z*z));return[q*Math.cos(a),q*Math.sin(a),z];}
function normalize(v){const l=Math.hypot(v[0],v[1],v[2])||1;return[v[0]/l,v[1]/l,v[2]/l];}
function cross(a,b){return[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function rotate(v,axis,angle){const c=Math.cos(angle),s=Math.sin(angle),d=dot(axis,v),x=cross(axis,v);return[v[0]*c+x[0]*s+axis[0]*d*(1-c),v[1]*c+x[1]*s+axis[1]*d*(1-c),v[2]*c+x[2]*s+axis[2]*d*(1-c)];}
function tangent(center,r){const ref=Math.abs(center[2])<.82?[0,0,1]:[1,0,0];return normalize(cross(ref,center));}
function wave(dir,noise,freq,phase){
 const a=Math.sin((dot(dir,noise.a)+phase)*freq)*Math.cos((dot(dir,noise.b)-phase*.73)*freq*1.13);
 const b=Math.sin((dot(dir,noise.c)-phase*1.37)*freq*.79)*Math.cos((dot(dir,noise.d)+phase*.41)*freq*.91);
 return (a+b)*.5;
}
function makeNoise(r){return{a:vector(r),b:vector(r),c:vector(r),d:vector(r),phase:r()*TAU};}
function createGrid(){
 const dirs=new Float32Array(GRID_WIDTH*GRID_HEIGHT*3),rowWeights=new Float32Array(GRID_HEIGHT);
 for(let y=0;y<GRID_HEIGHT;y++){
  const lat=PI/2-(y+.5)/GRID_HEIGHT*PI,cl=Math.cos(lat),sz=Math.sin(lat);rowWeights[y]=cl;
  for(let x=0;x<GRID_WIDTH;x++){const lon=(x+.5)/GRID_WIDTH*TAU-PI,i=(y*GRID_WIDTH+x)*3;dirs[i]=cl*Math.cos(lon);dirs[i+1]=cl*Math.sin(lon);dirs[i+2]=sz;}
 }
 return{dirs,rowWeights};
}
const GRID=createGrid();
function createContinents(plates,r){
 const continents=[],mainlandCount=4+Math.floor(r()*2);
 for(let i=0;i<mainlandCount;i++){
  const plateIndex=(i*2+Math.floor(r()*plates.length))%plates.length,center=vector(r),major=normalize(cross(Math.abs(center[2])<.8?[0,0,1]:[0,1,0],center)),minor=normalize(cross(center,major));
  continents.push({id:"continent-"+(i+1),plateIndex,center,major,minor,radiusMajor:.72+r()*.48,radiusMinor:.34+r()*.3,phase:r()*TAU,island:false});
 }
 // Smaller crustal fragments and island arcs make the coastlines less like isolated ellipses.
 const islandCount=7+Math.floor(r()*7);
 for(let i=0;i<islandCount;i++){
  const parent=continents[Math.floor(r()*continents.length)],angle=r()*TAU,radial=.72+r()*.55;
  const center=normalize([parent.center[0]*Math.cos(radial)+(parent.major[0]*Math.cos(angle)+parent.minor[0]*Math.sin(angle))*Math.sin(radial),parent.center[1]*Math.cos(radial)+(parent.major[1]*Math.cos(angle)+parent.minor[1]*Math.sin(angle))*Math.sin(radial),parent.center[2]*Math.cos(radial)+(parent.major[2]*Math.cos(angle)+parent.minor[2]*Math.sin(angle))*Math.sin(radial)]);
  const major=normalize(cross(Math.abs(center[2])<.8?[0,0,1]:[1,0,0],center)),minor=normalize(cross(center,major));
  continents.push({id:"island-"+(i+1),plateIndex:parent.plateIndex,center,major,minor,radiusMajor:.09+r()*.15,radiusMinor:.055+r()*.09,phase:r()*TAU,island:true});
 }
 return continents;
}
function continentField(dir,sim){
 let best=-2;
 for(const landmass of sim.continents){
  const center=landmass.center,forward=dot(dir,center),x=Math.atan2(dot(dir,landmass.major),forward),y=Math.atan2(dot(dir,landmass.minor),forward);
  const shape=Math.hypot(x/landmass.radiusMajor,y/landmass.radiusMinor);
  const coast=wave(dir,sim.coastNoise,landmass.island?18:8,landmass.phase)*.17+
   wave(dir,sim.coastNoise,landmass.island?43:21,landmass.phase+1.7)*.07+
   wave(dir,sim.coastNoise,landmass.island?82:49,landmass.phase+3.2)*.028;
  const field=1-shape+coast;
  if(field>best)best=field;
 }
 return best;
}
function computeElevation(sim){
 const count=GRID_WIDTH*GRID_HEIGHT,elevation=new Float32Array(count),hist=new Float64Array(1024);
 let min=Infinity,max=-Infinity,totalArea=0;
 const plates=sim.plates;
 for(const plate of plates)plate.omega=plate.axis.map(v=>v*plate.speedDegPerMyr*PI/180);
 for(let y=0;y<GRID_HEIGHT;y++){
  const rowWeight=GRID.rowWeights[y];
  for(let x=0;x<GRID_WIDTH;x++){
   const i=y*GRID_WIDTH+x,k=i*3,dir=[GRID.dirs[k],GRID.dirs[k+1],GRID.dirs[k+2]];
   let best=-Infinity,second=-Infinity,firstIndex=0,secondIndex=0;
   for(let p=0;p<plates.length;p++){const d=dot(dir,plates[p].center);if(d>best){second=best;secondIndex=firstIndex;best=d;firstIndex=p;}else if(d>second){second=d;secondIndex=p;}}
   const a=plates[firstIndex],b=plates[secondIndex],d1=Math.acos(clamp(best,-1,1)),d2=Math.acos(clamp(second,-1,1)),gap=Math.max(0,d2-d1);
   const bx=b.center[0]-dir[0]*dot(dir,b.center),by=b.center[1]-dir[1]*dot(dir,b.center),bz=b.center[2]-dir[2]*dot(dir,b.center),bl=Math.hypot(bx,by,bz)||1,boundaryNormal=[bx/bl,by/bl,bz/bl];
   const va=cross(a.omega,dir),vb=cross(b.omega,dir),closing=dot([va[0]-vb[0],va[1]-vb[1],va[2]-vb[2]],boundaryNormal);
   const edge=Math.exp(-gap*20),stress=clamp(Math.abs(closing)/.0038,0,1),edgeStrength=edge*stress;
   const landField=continentField(dir,sim),land=smooth(-.08,.2,landField);
   const broad=wave(dir,sim.terrainNoise,7.5,sim.terrainNoise.phase)*.045+
    wave(dir,sim.terrainNoise,17,sim.terrainNoise.phase+1.1)*.027+
    wave(dir,sim.terrainNoise,38,sim.terrainNoise.phase+2.4)*.014;
   const relief=wave(dir,sim.terrainNoise,78,sim.terrainNoise.phase+4.1)*.009;
   let h=-.215+.475*land+broad+relief;
   if(closing>.00002){
    h+=edgeStrength*(.045+.22*land);
    if(land<.2)h-=edgeStrength*.075;
   }else if(closing<-.00002){
    h+=edgeStrength*(land<.22?.105:.025);
   }
   // Old cratons are high and broad; convergent belts add narrower mountain chains.
   h+=Math.max(0,landField-.45)*.075;
   elevation[i]=h;min=Math.min(min,h);max=Math.max(max,h);
   const bin=clamp(Math.floor((h+1)*512),0,1023);hist[bin]+=rowWeight;totalArea+=rowWeight;
  }
 }
 let accumulated=0,seaBin=0,target=totalArea*sim.oceanCoverage;
 for(;seaBin<1023;seaBin++){accumulated+=hist[seaBin];if(accumulated>=target)break;}
 const sea=-1+(seaBin+.5)/512;
 sim.elevation=elevation;sim.minElevation=min;sim.maxElevation=max;sim.seaLevel=clamp(sea,min,max);sim.seaLevelNormalized=clamp((sim.seaLevel-min)/Math.max(max-min,1e-7),0,1);
}
function buildSurfaceMap(sim,width,height){
 const pixels=new Uint8Array(width*height),span=Math.max(1e-7,sim.maxElevation-sim.minElevation),hmap=sim.elevation;
 const lonCos=new Float32Array(width),lonSin=new Float32Array(width),x0s=new Int32Array(width),x1s=new Int32Array(width),xfs=new Float32Array(width);
 for(let x=0;x<width;x++){const lon=(x+.5)/width*TAU-PI,sx=(x+.5)*GRID_WIDTH/width-.5,x0=Math.floor(sx);lonCos[x]=Math.cos(lon);lonSin[x]=Math.sin(lon);x0s[x]=(x0%GRID_WIDTH+GRID_WIDTH)%GRID_WIDTH;x1s[x]=(x0+1)%GRID_WIDTH;xfs[x]=sx-x0;}
 const y0s=new Int32Array(height),y1s=new Int32Array(height),yfs=new Float32Array(height),latCos=new Float32Array(height),latSin=new Float32Array(height);
 for(let y=0;y<height;y++){const lat=PI/2-(y+.5)/height*PI,sy=(y+.5)*GRID_HEIGHT/height-.5,y0=Math.floor(sy);y0s[y]=clamp(y0,0,GRID_HEIGHT-1);y1s[y]=clamp(y0+1,0,GRID_HEIGHT-1);yfs[y]=sy-y0;latCos[y]=Math.cos(lat);latSin[y]=Math.sin(lat);}
 const detail=sim.detailNoise;
 for(let y=0;y<height;y++){
  const y0=y0s[y],y1=y1s[y],fy=yfs[y],cz=latSin[y],cx=latCos[y],row=y*width;
  for(let x=0;x<width;x++){
   const x0=x0s[x],x1=x1s[x],fx=xfs[x],a=hmap[y0*GRID_WIDTH+x0],b=hmap[y0*GRID_WIDTH+x1],c=hmap[y1*GRID_WIDTH+x0],d=hmap[y1*GRID_WIDTH+x1];
   let h=(a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy;
   const dx=cx*lonCos[x],dy=cx*lonSin[x];
   const dir=[dx,dy,cz],coast=smooth(.11,.0,Math.abs(h-sim.seaLevel));
   const detailHeight=wave(dir,detail,76,detail.phase)*.014+wave(dir,detail,158,detail.phase+1.8)*.007+wave(dir,detail,302,detail.phase+3.4)*.0035;
   h+=detailHeight*(.35+coast*1.8);
   pixels[row+x]=Math.round(clamp((h-sim.minElevation)/span,0,1)*255);
  }
 }
 sim.pixels=pixels;sim.width=width;sim.height=height;
}
function create(planet,options){
 const o=options||{},seed=String(o.seed||"world-001")+"|"+planet.id+"|tectonics",random=randomFrom(seed);
 const count=clamp(Math.round(Number(o.plateCount)||12),6,20),duration=clamp(Number(o.durationMyr)||250,100,4500);
 const totalSteps=Math.max(48,Math.ceil(duration/25)),stepDurationMyr=duration/totalSteps,plates=[];
 for(let i=0;i<count;i++){const center=vector(random),axis=vector(random),speed=.045+random()*.3;plates.push({id:i+1,center,axis,speedDegPerMyr:speed});}
 const sim={version:2,planetId:planet.id,seed,width:LIVE_WIDTH,height:LIVE_HEIGHT,simulationWidth:GRID_WIDTH,simulationHeight:GRID_HEIGHT,step:0,totalSteps,stepDurationMyr,durationMyr:totalSteps*stepDurationMyr,currentMyr:0,plateCount:count,plates,continents:createContinents(plates,random),coastNoise:makeNoise(random),terrainNoise:makeNoise(random),detailNoise:makeNoise(random),oceanCoverage:clamp(Number(o.oceanCoverage)||.71,.45,.88),surfaceTemperatureK:clamp(Number(o.surfaceTemperatureK)||288,230,330),pressureBar:clamp(Number(o.pressureBar)||1,.1,5),elevation:null,pixels:null,seaLevel:0,seaLevelNormalized:.5,minElevation:-.5,maxElevation:.5};
 computeElevation(sim);buildSurfaceMap(sim,LIVE_WIDTH,LIVE_HEIGHT);return sim;
}
function advance(sim){
 if(!sim||sim.step>=sim.totalSteps)return{complete:true,progress:1,pixels:sim&&sim.pixels};
 sim.step++;sim.currentMyr=Math.min(sim.durationMyr,sim.step*sim.stepDurationMyr);
 const dt=sim.stepDurationMyr;
 for(const plate of sim.plates){const a=plate.speedDegPerMyr*PI/180*dt;plate.center=rotate(plate.center,plate.axis,a);}
 for(const landmass of sim.continents){const plate=sim.plates[landmass.plateIndex],a=plate.speedDegPerMyr*PI/180*dt;landmass.center=rotate(landmass.center,plate.axis,a);landmass.major=rotate(landmass.major,plate.axis,a);landmass.minor=rotate(landmass.minor,plate.axis,a);}
 computeElevation(sim);
 const complete=sim.step>=sim.totalSteps,updated=sim.step%6===0||complete;
 if(updated)buildSurfaceMap(sim,complete?FINAL_WIDTH:LIVE_WIDTH,complete?FINAL_HEIGHT:LIVE_HEIGHT);
 return{complete,progress:sim.step/sim.totalSteps,pixels:updated?sim.pixels:null,step:sim.step,totalSteps:sim.totalSteps,currentMyr:sim.currentMyr,seaLevelNormalized:sim.seaLevelNormalized,width:sim.width,height:sim.height};
}
function extend(sim,extraMyr){
 if(!sim)throw new Error("There is no tectonic simulation to continue.");
 const interval=sim.stepDurationMyr||25,steps=Math.max(1,Math.ceil((Number(extraMyr)||500)/interval));
 sim.totalSteps+=steps;sim.durationMyr+=steps*interval;return sim;
}
function snapshot(sim){
 return{version:sim.version,planetId:sim.planetId,seed:sim.seed,step:sim.step,totalSteps:sim.totalSteps,stepDurationMyr:sim.stepDurationMyr,durationMyr:sim.durationMyr,currentMyr:sim.currentMyr,plateCount:sim.plateCount,plates:sim.plates.map(p=>({id:p.id,center:p.center.slice(),axis:p.axis.slice(),speedDegPerMyr:p.speedDegPerMyr})),continents:sim.continents.map(c=>({id:c.id,plateIndex:c.plateIndex,center:c.center.slice(),major:c.major.slice(),minor:c.minor.slice(),radiusMajor:c.radiusMajor,radiusMinor:c.radiusMinor,phase:c.phase,island:c.island})),coastNoise:sim.coastNoise,terrainNoise:sim.terrainNoise,detailNoise:sim.detailNoise,oceanCoverage:sim.oceanCoverage,surfaceTemperatureK:sim.surfaceTemperatureK,pressureBar:sim.pressureBar,seaLevel:sim.seaLevel,seaLevelNormalized:sim.seaLevelNormalized,minElevation:sim.minElevation,maxElevation:sim.maxElevation,elevation:Array.from(sim.elevation),width:sim.width,height:sim.height,simulationWidth:GRID_WIDTH,simulationHeight:GRID_HEIGHT};
}
function restore(snapshot,pixels){
 if(!snapshot||snapshot.version!==2||!Array.isArray(snapshot.plates)||!Array.isArray(snapshot.continents))throw new Error("This saved tectonic state cannot be restored.");
 return Object.assign({},snapshot,{plates:snapshot.plates.map(p=>Object.assign({},p,{center:p.center.slice(),axis:p.axis.slice()})),continents:snapshot.continents.map(c=>Object.assign({},c,{center:c.center.slice(),major:c.major.slice(),minor:c.minor.slice()})),coastNoise:snapshot.coastNoise,terrainNoise:snapshot.terrainNoise,detailNoise:snapshot.detailNoise,elevation:new Float32Array(snapshot.elevation),pixels:pixels?new Uint8Array(pixels):null});
}
globalThis.WorldPlanetSimulation=Object.freeze({create,advance,extend,snapshot,restore,constants:Object.freeze({width:LIVE_WIDTH,height:LIVE_HEIGHT,finalWidth:FINAL_WIDTH,finalHeight:FINAL_HEIGHT,simulationWidth:GRID_WIDTH,simulationHeight:GRID_HEIGHT,model:"moving irregular continental crust masses on spherical tectonic plates"})});
})();