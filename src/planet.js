/* Deterministic spherical plate-motion and surface-color simulation. */
(function(){
"use strict";
const WIDTH=384,HEIGHT=192,TAU=Math.PI*2,PI=Math.PI;
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function hashSeed(value){let h=2166136261;for(const c of String(value)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function randomFrom(seed){let s=hashSeed(seed);return()=>{s+=0x6D2B79F5;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function vector(r){const z=r()*2-1,a=r()*TAU,q=Math.sqrt(Math.max(0,1-z*z));return[q*Math.cos(a),q*Math.sin(a),z];}
function normalize(v){const l=Math.hypot(v[0],v[1],v[2])||1;return[v[0]/l,v[1]/l,v[2]/l];}
function cross(a,b){return[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function rotate(v,axis,angle){const c=Math.cos(angle),s=Math.sin(angle),d=dot(axis,v),x=cross(axis,v);return[v[0]*c+x[0]*s+axis[0]*d*(1-c),v[1]*c+x[1]*s+axis[1]*d*(1-c),v[2]*c+x[2]*s+axis[2]*d*(1-c)];}
function createGrid(){
 const dirs=new Float32Array(WIDTH*HEIGHT*3);
 for(let y=0;y<HEIGHT;y++){const lat=PI/2-(y+.5)/HEIGHT*PI,cl=Math.cos(lat),sz=Math.sin(lat);for(let x=0;x<WIDTH;x++){const lon=(x+.5)/WIDTH*TAU-PI,i=(y*WIDTH+x)*3;dirs[i]=cl*Math.cos(lon);dirs[i+1]=cl*Math.sin(lon);dirs[i+2]=sz;}}
 return dirs;
}
const GRID=createGrid();
function renderSurface(sim){
 const count=WIDTH*HEIGHT,elevation=new Float32Array(count),boundary=new Float32Array(count),boundaryType=new Int8Array(count),hist=new Uint32Array(256);
 let min=Infinity,max=-Infinity;
 const plates=sim.plates;
 for(let p=0;p<plates.length;p++){
  const plate=plates[p],speed=plate.speedDegPerMyr*PI/180;
  plate.velocity=cross(plate.axis,plate.center).map(v=>v*speed);
 }
 for(let i=0;i<count;i++){
  const k=i*3,px=GRID[k],py=GRID[k+1],pz=GRID[k+2];
  let best=-Infinity,second=-Infinity,firstIndex=0,secondIndex=0;
  for(let p=0;p<plates.length;p++){const c=plates[p].center,d=px*c[0]+py*c[1]+pz*c[2];if(d>best){second=best;secondIndex=firstIndex;best=d;firstIndex=p;}else if(d>second){second=d;secondIndex=p;}}
  const a=plates[firstIndex],b=plates[secondIndex],d1=Math.acos(clamp(best,-1,1)),d2=Math.acos(clamp(second,-1,1)),gap=Math.max(0,d2-d1),edge=Math.exp(-gap*14);
  const ac=a.center,bc=b.center,av=a.velocity,bv=b.velocity;
  const bDot=px*bc[0]+py*bc[1]+pz*bc[2],tx0=bc[0]-px*bDot,ty0=bc[1]-py*bDot,tz0=bc[2]-pz*bDot,tLen=Math.hypot(tx0,ty0,tz0)||1,tx=tx0/tLen,ty=ty0/tLen,tz=tz0/tLen;
  const avDot=px*av[0]+py*av[1]+pz*av[2],bvDot=px*bv[0]+py*bv[1]+pz*bv[2];
  const closing=(av[0]-px*avDot-bv[0]+px*bvDot)*tx+(av[1]-py*avDot-bv[1]+py*bvDot)*ty+(av[2]-pz*avDot-bv[2]+pz*bvDot)*tz;
  const stress=clamp(Math.abs(closing)/.00055,0,1),edgeStrength=edge*stress;
  const n=sim.noise;
  const noise=.060*Math.sin(px*n[0]+py*n[1]+pz*n[2]+n[3])*Math.cos(px*n[4]*2.1+py*n[5]*2.1+pz*n[6]*2.1+n[7])+.035*Math.sin(px*n[8]*5+py*n[9]*5+pz*n[10]*5+n[11])+.018*Math.sin(px*n[12]*11+py*n[13]*11+pz*n[14]*11+n[15]);
  let h=(a.continental ? 0.16 : -0.13)+noise;
  if(edgeStrength>.015){
   if(closing>.000035){h+=.23*edgeStrength;if(!a.continental)h-=.09*edgeStrength;}
   else if(closing<-.000035)h+=.13*edgeStrength;
   else h+=.035*edgeStrength;
  }
  const latitude=Math.abs(pz);
  h+=.025*Math.sin(latitude*PI*3+sim.step*.008);
  elevation[i]=h;boundary[i]=edgeStrength;boundaryType[i]=closing>.000035?1:closing<-.000035?-1:0;
  if(h<min)min=h;if(h>max)max=h;
 }
 const span=Math.max(.0001,max-min);
 for(let i=0;i<count;i++){const bin=clamp(Math.floor((elevation[i]-min)/span*255),0,255);hist[bin]++;}
 const target=Math.floor(count*sim.oceanCoverage);let accumulated=0,seaBin=0;
 for(;seaBin<255;seaBin++){accumulated+=hist[seaBin];if(accumulated>=target)break;}
 const sea=min+(seaBin/255)*span,pixels=new Uint8Array(count*4);
 for(let i=0;i<count;i++){
  const k=i*4,h=elevation[i],edge=boundary[i],kind=boundaryType[i],lat=Math.abs(GRID[i*3+2]);
  const altitude=h-sea;
  const temp=sim.surfaceTemperatureK-273.15-lat*58-Math.max(0,altitude)*34;
  const moisture=clamp(.53+.22*Math.sin(GRID[i*3]*7+GRID[i*3+1]*4+sim.step*.003)-lat*.17,0,1);
  let r,g,b;
  if(altitude<0){
   const depth=clamp(-altitude*2.6,0,1);
   r=10+18*(1-depth);g=38+55*(1-depth);b=82+76*(1-depth);
  }else if(altitude>.52){
   const snow=temp<5?clamp((altitude-.52)*3+.2,0,.95):0;
   r=102+95*snow;g=78+104*snow;b=62+125*snow;
  }else if(temp< -7){
   r=112;g=122;b=116;
  }else if(moisture<.31&&temp>12){
   r=174+24*clamp(temp/35,0,1);g=137+20*moisture;b=83+12*moisture;
  }else if(moisture>.62){
   r=34+23*clamp(altitude,0,1);g=91+55*moisture;b=47+16*moisture;
  }else{
   r=67+36*moisture;g=112+39*moisture;b=57+12*moisture;
  }
  if(edge>.62&&altitude>=0){const blend=clamp((edge-.62)*1.5,0,.42),cr=kind>0?190:kind<0?205:170,cg=kind>0?102:kind<0?170:145,cb=kind>0?75:kind<0?105:115;r=r*(1-blend)+cr*blend;g=g*(1-blend)+cg*blend;b=b*(1-blend)+cb*blend;}
  pixels[k]=clamp(Math.round(r),0,255);pixels[k+1]=clamp(Math.round(g),0,255);pixels[k+2]=clamp(Math.round(b),0,255);pixels[k+3]=255;
 }
 sim.seaLevel=sea;sim.pixels=pixels;sim.elevation=elevation;
 return pixels;
}
function create(planet,options){
 const o=options||{},random=randomFrom(String(o.seed||"world-001")+"|"+planet.id+"|tectonics");
 const count=clamp(Math.round(Number(o.plateCount)||12),6,20),duration=clamp(Number(o.durationMyr)||250,50,1000),totalSteps=clamp(Math.round(Number(o.steps)||144),48,360);
 const plates=[];
 for(let i=0;i<count;i++){
  const center=vector(random),raw=vector(random),tangent=normalize([raw[0]-center[0]*dot(raw,center),raw[1]-center[1]*dot(raw,center),raw[2]-center[2]*dot(raw,center)]);
  const axis=normalize(cross(center,tangent));
  plates.push({id:i+1,center,axis,speedDegPerMyr:.009+random()*.045,continental:random()<.39});
 }
 const noise=[];
 for(let i=0;i<5;i++){const d=vector(random);noise.push(...d,random()*TAU);}
 const sim={planetId:planet.id,width:WIDTH,height:HEIGHT,step:0,totalSteps,durationMyr:duration,currentMyr:0,plateCount:count,plates,noise,oceanCoverage:clamp(Number(o.oceanCoverage)||.71,.45,.88),surfaceTemperatureK:clamp(Number(o.surfaceTemperatureK)||288,230,330),pressureBar:clamp(Number(o.pressureBar)||1,.1,5),pixels:null,elevation:null,seaLevel:0};
 renderSurface(sim);
 return sim;
}
function advance(sim){
 if(!sim||sim.step>=sim.totalSteps)return{complete:true,progress:1,pixels:sim&&sim.pixels};
 sim.step++;const dt=sim.durationMyr/sim.totalSteps;sim.currentMyr=Math.min(sim.durationMyr,sim.step*dt);
 for(const plate of sim.plates)plate.center=rotate(plate.center,plate.axis,plate.speedDegPerMyr*PI/180*dt);
 const pixels=renderSurface(sim),complete=sim.step>=sim.totalSteps;
 return{complete,progress:sim.step/sim.totalSteps,pixels,step:sim.step,totalSteps:sim.totalSteps,currentMyr:sim.currentMyr};
}
globalThis.WorldPlanetSimulation=Object.freeze({create,advance,constants:Object.freeze({width:WIDTH,height:HEIGHT,model:"spherical kinematic plate simulation"})});
})();