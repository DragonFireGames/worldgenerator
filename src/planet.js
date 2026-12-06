/* Deterministic spherical plate-motion and high-detail elevation simulation. */
(function(){
"use strict";
const WIDTH=512,HEIGHT=256,MAP_WIDTH=2048,MAP_HEIGHT=1024,TAU=Math.PI*2,PI=Math.PI;
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function hashSeed(value){let h=2166136261;for(const c of String(value)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function randomFrom(seed){let s=hashSeed(seed);return()=>{s+=0x6D2B79F5;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function vector(r){const z=r()*2-1,a=r()*TAU,q=Math.sqrt(Math.max(0,1-z*z));return[q*Math.cos(a),q*Math.sin(a),z];}
function normalize(v){const l=Math.hypot(v[0],v[1],v[2])||1;return[v[0]/l,v[1]/l,v[2]/l];}
function cross(a,b){return[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function rotate(v,axis,angle){const c=Math.cos(angle),s=Math.sin(angle),d=dot(axis,v),x=cross(axis,v);return[v[0]*c+x[0]*s+axis[0]*d*(1-c),v[1]*c+x[1]*s+axis[1]*d*(1-c),v[2]*c+x[2]*s+axis[2]*d*(1-c)];}
function createGrid(){
 const dirs=new Float32Array(WIDTH*HEIGHT*3),rowWeights=new Float32Array(HEIGHT);
 for(let y=0;y<HEIGHT;y++){const lat=PI/2-(y+.5)/HEIGHT*PI,cl=Math.cos(lat),sz=Math.sin(lat);rowWeights[y]=cl;for(let x=0;x<WIDTH;x++){const lon=(x+.5)/WIDTH*TAU-PI,i=(y*WIDTH+x)*3;dirs[i]=cl*Math.cos(lon);dirs[i+1]=cl*Math.sin(lon);dirs[i+2]=sz;}}
 return{dirs,rowWeights};
}
const GRID=createGrid();
function computeElevation(sim){
 const count=WIDTH*HEIGHT,elevation=new Float32Array(count),boundary=new Float32Array(count),boundaryType=new Int8Array(count),hist=new Float64Array(1024);
 let min=Infinity,max=-Infinity,totalArea=0;
 const plates=sim.plates;
 for(let p=0;p<plates.length;p++){const plate=plates[p],speed=plate.speedDegPerMyr*PI/180;plate.velocity=cross(plate.axis,plate.center).map(v=>v*speed);}
 for(let y=0;y<HEIGHT;y++){
  const rowWeight=GRID.rowWeights[y];
  for(let x=0;x<WIDTH;x++){
   const i=y*WIDTH+x,k=i*3,px=GRID.dirs[k],py=GRID.dirs[k+1],pz=GRID.dirs[k+2];
   let best=-Infinity,second=-Infinity,firstIndex=0,secondIndex=0;
   for(let p=0;p<plates.length;p++){const c=plates[p].center,d=px*c[0]+py*c[1]+pz*c[2];if(d>best){second=best;secondIndex=firstIndex;best=d;firstIndex=p;}else if(d>second){second=d;secondIndex=p;}}
   const a=plates[firstIndex],b=plates[secondIndex],d2=Math.acos(clamp(second,-1,1)),d1=Math.acos(clamp(best,-1,1)),edge=Math.exp(-Math.max(0,d2-d1)*14);
   const bc=b.center,av=a.velocity,bv=b.velocity,bDot=px*bc[0]+py*bc[1]+pz*bc[2];
   const tx0=bc[0]-px*bDot,ty0=bc[1]-py*bDot,tz0=bc[2]-pz*bDot,tLen=Math.hypot(tx0,ty0,tz0)||1,tx=tx0/tLen,ty=ty0/tLen,tz=tz0/tLen;
   const avDot=px*av[0]+py*av[1]+pz*av[2],bvDot=px*bv[0]+py*bv[1]+pz*bv[2];
   const closing=(av[0]-px*avDot-bv[0]+px*bvDot)*tx+(av[1]-py*avDot-bv[1]+py*bvDot)*ty+(av[2]-pz*avDot-bz(bv,pz,bvDot))*tz;
   const stress=clamp(Math.abs(closing)/.00055,0,1),edgeStrength=edge*stress,n=sim.noise;
   const noise=.060*Math.sin(px*n[0]+py*n[1]+pz*n[2]+n[3])*Math.cos(px*n[4]*2.1+py*n[5]*2.1+pz*n[6]*2.1+n[7])+.035*Math.sin(px*n[8]*5+py*n[9]*5+pz*n[10]*5+n[11])+.018*Math.sin(px*n[12]*11+py*n[13]*11+pz*n[14]*11+n[15]);
   let h=(a.continental ? 0.16 : -0.13)+noise;
   if(edgeStrength>.015){
    if(closing>.000035)h+=(a.continental||b.continental?.24:.16)*edgeStrength;
    else if(closing<-.000035)h-=.09*edgeStrength;
    else h+=.025*edgeStrength;
   }
   h+=.02*Math.sin(pz*PI*3+sim.step*.008);
   elevation[i]=h;boundary[i]=edgeStrength;boundaryType[i]=closing>.000035?1:closing<-.000035?-1:0;
   min=Math.min(min,h);max=Math.max(max,h);
   const bin=clamp(Math.floor((h+2)*256),0,1023);hist[bin]+=rowWeight;totalArea+=rowWeight;
  }
 }
 const target=totalArea*sim.oceanCoverage;let accumulated=0,seaBin=0;
 for(;seaBin<1023;seaBin++){accumulated+=hist[seaBin];if(accumulated>=target)break;}
 // Histogram bins are 1/256 height units wide; refine with the selected bin's area fraction.
 const sea=-2+(seaBin+.5)/256;
 sim.elevation=elevation;sim.boundary=boundary;sim.boundaryType=boundaryType;sim.minElevation=min;sim.maxElevation=max;sim.seaLevel=clamp(sea,min,max);sim.seaLevelNormalized=clamp((sim.seaLevel-min)/Math.max(max-min,1e-6),0,1);
}
function buildSurfaceMap(sim){
 const pixels=new Uint8Array(MAP_WIDTH*MAP_HEIGHT*4),span=Math.max(1e-6,sim.maxElevation-sim.minElevation),n=sim.detailNoise;
 const latCos=new Float32Array(MAP_HEIGHT),latSin=new Float32Array(MAP_HEIGHT),srcY0=new Int32Array(MAP_HEIGHT),srcY1=new Int32Array(MAP_HEIGHT),srcYf=new Float32Array(MAP_HEIGHT);
 for(let y=0;y<MAP_HEIGHT;y++){const lat=PI/2-(y+.5)/MAP_HEIGHT*PI,sy=(y+.5)*HEIGHT/MAP_HEIGHT-.5,y0=Math.floor(sy);latCos[y]=Math.cos(lat);latSin[y]=Math.sin(lat);srcY0[y]=clamp(y0,0,HEIGHT-1);srcY1[y]=clamp(y0+1,0,HEIGHT-1);srcYf[y]=sy-y0;}
 const lonCos=new Float32Array(MAP_WIDTH),lonSin=new Float32Array(MAP_WIDTH),srcX0=new Int32Array(MAP_WIDTH),srcX1=new Int32Array(MAP_WIDTH),srcXf=new Float32Array(MAP_WIDTH);
 for(let x=0;x<MAP_WIDTH;x++){const lon=(x+.5)/MAP_WIDTH*TAU-PI,sx=(x+.5)*WIDTH/MAP_WIDTH-.5,x0=Math.floor(sx);lonCos[x]=Math.cos(lon);lonSin[x]=Math.sin(lon);srcX0[x]=(x0%WIDTH+WIDTH)%WIDTH;srcX1[(x)]=(x0+1)%WIDTH;srcXf[x]=sx-x0;}
 const hmap=sim.elevation;
 for(let y=0;y<MAP_HEIGHT;y++){
  const y0=srcY0[y],y1=srcY1[y],fy=srcYf[y],cz=latSin[y],cx=latCos[y];
  for(let x=0;x<MAP_WIDTH;x++){
   const x0=srcX0[x],x1=srcX1[x],fx=srcXf[x],a=hmap[y0*WIDTH+x0],b=hmap[y0*WIDTH+x1],c=hmap[y1*WIDTH+x0],d=hmap[y1*WIDTH+x1];
   let h=(a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy;
   const dx=cx*lonCos[x],dy=cx*lonSin[x];
   const detail=.010*Math.sin((dx*n[0]+dy*n[1]+cz*n[2])*41+n[3])+.005*Math.sin((dx*n[4]+dy*n[5]+cz*n[6])*97+n[7])+.0025*Math.sin((dx*n[8]+dy*n[9]+cz*n[10])*211+n[11]);
   h+=detail;
   const normalized=clamp((h-sim.minElevation)/span,0,1),value=Math.round(normalized*255),i=(y*MAP_WIDTH+x)*4;
   pixels[i]=value;pixels[i+1]=value;pixels[i+2]=value;pixels[i+3]=value;
  }
 }
 sim.pixels=pixels;sim.width=MAP_WIDTH;sim.height=MAP_HEIGHT;
}
function bz(v,z,d){return v[2]-z*d;}
function create(planet,options){
 const o=options||{},random=randomFrom(String(o.seed||"world-001")+"|"+planet.id+"|tectonics");
 const count=clamp(Math.round(Number(o.plateCount)||12),6,20),duration=clamp(Number(o.durationMyr)||250,50,1000),totalSteps=clamp(Math.round(Number(o.steps)||96),48,360);
 const plates=[];
 for(let i=0;i<count;i++){const center=vector(random),raw=vector(random),tangent=normalize([raw[0]-center[0]*dot(raw,center),raw[1]-center[1]*dot(raw,center),raw[2]-center[2]*dot(raw,center)]),axis=normalize(cross(center,tangent));plates.push({id:i+1,center,axis,speedDegPerMyr:.009+random()*.045,continental:random()<.39});}
 const noise=[];for(let i=0;i<5;i++){const d=vector(random);noise.push(...d,random()*TAU);}
 const detailNoise=[];for(let i=0;i<4;i++){const d=vector(random);detailNoise.push(...d,random()*TAU);}
 const sim={planetId:planet.id,simulationWidth:WIDTH,simulationHeight:HEIGHT,width:MAP_WIDTH,height:MAP_HEIGHT,step:0,totalSteps,durationMyr:duration,currentMyr:0,plateCount:count,plates,noise,detailNoise,oceanCoverage:clamp(Number(o.oceanCoverage)||.71,.45,.88),surfaceTemperatureK:clamp(Number(o.surfaceTemperatureK)||288,230,330),pressureBar:clamp(Number(o.pressureBar)||1,.1,5),pixels:null,elevation:null,seaLevel:0,seaLevelNormalized:.5};
 computeElevation(sim);buildSurfaceMap(sim);return sim;
}
function advance(sim){
 if(!sim||sim.step>=sim.totalSteps)return{complete:true,progress:1,pixels:sim&&sim.pixels};
 sim.step++;const dt=sim.durationMyr/sim.totalSteps;sim.currentMyr=Math.min(sim.durationMyr,sim.step*dt);
 for(const plate of sim.plates)plate.center=rotate(plate.center,plate.axis,plate.speedDegPerMyr*PI/180*dt);
 computeElevation(sim);
 const complete=sim.step>=sim.totalSteps,updated=sim.step%3===0||complete;
 if(updated)buildSurfaceMap(sim);
 return{complete,progress:sim.step/sim.totalSteps,pixels:updated?sim.pixels:null,step:sim.step,totalSteps:sim.totalSteps,currentMyr:sim.currentMyr,seaLevelNormalized:sim.seaLevelNormalized};
}
globalThis.WorldPlanetSimulation=Object.freeze({create,advance,constants:Object.freeze({width:MAP_WIDTH,height:MAP_HEIGHT,simulationWidth:WIDTH,simulationHeight:HEIGHT,model:"equal-area-weighted spherical kinematic plate simulation with high-detail elevation map"})});
})();