/* Seeded astronomy initial conditions. Stored physical quantities use SI units. */
(function(){
"use strict";
const C=Object.freeze({G:6.67430e-11,AU:149597870700,YEAR:31557600,MSUN:1.98847e30,RSUN:6.957e8,LSUN:3.828e26,MEARTH:5.9722e24,REARTH:6371000});
const STARS={G:{name:"G-type main sequence",spectral:"G2 V",mass:1,radius:1,luminosity:1,temp:5772},K:{name:"K-type main sequence",spectral:"K2 V",mass:.78,radius:.8,luminosity:.35,temp:4920},M:{name:"M-type main sequence",spectral:"M3 V",mass:.35,radius:.36,luminosity:.015,temp:3400}};
function hashSeed(text){let h=2166136261;for(const ch of String(text)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function randomFrom(seed){let s=hashSeed(seed);return()=>{s+=0x6D2B79F5;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function between(r,a,b){return a+(b-a)*r();}
function round(n,p=7){const f=10**p;return Math.round(n*f)/f;}
function makeStar(type,r){const m=STARS[type]||STARS.G,mass=m.mass*between(r,.99,1.01),radius=m.radius*between(r,.99,1.01),lum=m.luminosity*between(r,.97,1.03);return{id:"star-01",name:"Primary",stellarClass:m.name,spectralType:m.spectral,massSolar:round(mass,8),massKg:mass*C.MSUN,radiusSolar:round(radius,8),radiusM:radius*C.RSUN,luminositySolar:round(lum,8),luminosityW:lum*C.LSUN,effectiveTemperatureK:Math.round(m.temp*between(r,.995,1.005))};}
function sizeFor(kind,r){let mass,radius;if(kind==="Rocky"){mass=between(r,.25,1.8);radius=mass**.27;}else if(kind==="Super-Earth"){mass=between(r,1.8,5.5);radius=mass**.27*between(r,1.02,1.12);}else if(kind==="Mini-Neptune"){mass=between(r,5.5,12);radius=between(r,2,3.7);}else if(kind==="Gas giant"){mass=between(r,55,300);radius=between(r,8,12);}else{mass=between(r,12,45);radius=between(r,3.3,5.2);}return{massEarth:mass,radiusEarth:radius};}
function makePlanet(i,total,a,star,r,hz,forcedKind){
 const p=i/Math.max(1,total-1);let kind;
 if(forcedKind)kind=forcedKind;
 else if(p<.18)kind="Rocky";
 else if(p<.43)kind=r()<.65?"Rocky":"Super-Earth";
 else if(p<.66)kind=r()<.55?"Super-Earth":"Mini-Neptune";
 else if(p<.84)kind=r()<.65?"Gas giant":"Ice giant";
 else kind=r()<.35?"Gas giant":"Ice giant";
 const size=sizeFor(kind,r),mass=size.massEarth*C.MEARTH,radius=size.radiusEarth*C.REARTH,axis=a*C.AU;
 const period=2*Math.PI*Math.sqrt(axis**3/(C.G*(star.massKg+mass))),density=mass/((4/3)*Math.PI*radius**3),gravity=C.G*mass/radius**2;
 return{id:"planet-"+String(i+1).padStart(2,"0"),name:"Planet "+String(i+1).padStart(2,"0"),classification:kind,massKg:mass,massEarth:round(size.massEarth,6),radiusM:radius,radiusEarth:round(size.radiusEarth,6),meanDensityKgM3:round(density,2),surfaceGravityMS2:round(gravity,4),semiMajorAxisM:axis,semiMajorAxisAU:round(a,9),orbitalPeriodSeconds:period,orbitalPeriodYears:round(period/C.YEAR,8),eccentricity:round(between(r,.001,.1),7),inclinationDeg:round(between(r,0,2.5),6),longitudeAscendingNodeDeg:round(between(r,0,360),6),argumentOfPeriapsisDeg:round(between(r,0,360),6),meanAnomalyAtEpochDeg:round(between(r,0,360),6),axialTiltDeg:round(between(r,0,45),4),rotationPeriodHours:round(between(r,7,80),4),equilibriumTemperatureK:Math.round(278.5*star.luminositySolar**.25/Math.sqrt(a)),conservativeHabitableZone:a>=hz.innerAU&&a<=hz.outerAU,moons:[]};
}

function makeMoon(planet,index,total,r,kind,titanLike=false){
 const asteroid=kind==="asteroid",earthMoon=Boolean(planet.isHabitableCandidate&&index===0),earthCompanion=Boolean(planet.isHabitableCandidate&&index>0);
 let massEarth,radiusM,density,material;
 if(titanLike){
  const maxMoonMass=Math.min(.028,(Number(planet.massEarth)||0)*.00028);
  massEarth=between(r,Math.max(.010,maxMoonMass*.68),maxMoonMass);
  density=between(r,1750,2050);
  radiusM=Math.cbrt(3*massEarth*C.MEARTH/(4*Math.PI*density));
  material="organic-ice";
 }else if(earthMoon){massEarth=.0123;radiusM=.2727*C.REARTH;density=3344;material="rocky";}
 else if(earthCompanion){massEarth=between(r,.000005,.00008);const radiusEarth=massEarth**.29;radiusM=radiusEarth*C.REARTH;density=massEarth*C.MEARTH/((4/3)*Math.PI*radiusM**3);material="rocky";}
 else if(asteroid){radiusM=between(r,2500,35000);density=between(r,1800,3300);const massKg=(4/3)*Math.PI*radiusM**3*density;massEarth=massKg/C.MEARTH;material="rocky";}
 else{const range=planet.classification==="Gas giant"?[.00008,.018]:planet.classification==="Ice giant"?[.000015,.004]:[.00002,.006];massEarth=between(r,range[0],range[1]);const densityFactor=planet.classification==="Ice giant"?.88:1;const radiusEarth=massEarth**.29*between(r,.94,1.08)*densityFactor**(-1/3);radiusM=radiusEarth*C.REARTH;density=massEarth*C.MEARTH/((4/3)*Math.PI*radiusM**3);material=planet.classification==="Ice giant"&&r()<.7?"icy":"rocky";}
 const massKg=massEarth*C.MEARTH,surfaceGravityMS2=C.G*massKg/radiusM**2;
 const surfaceTemperatureK=titanLike?Math.round(Math.max(78,Math.min(125,(Number(planet.equilibriumTemperatureK)||100)*.96))):null;
 const atmospherePressureBar=titanLike?between(r,surfaceTemperatureK<90?0.15:1.15,surfaceTemperatureK<90?0.55:1.65):0;
 const atmosphereScaleHeightM=titanLike?296.8*surfaceTemperatureK/surfaceGravityMS2:0;
 const atmosphereTopAltitudeM=titanLike?8*atmosphereScaleHeightM:0;
 const majorAxisR=earthMoon?60.27:earthCompanion?between(r,12,17):asteroid?between(r,24,42)+index*9:kind==="irregular"?between(r,26,44)+index*5:between(r,5.5,10)+index*4.8;
 const semiMajorAxisM=planet.radiusM*majorAxisR,period=2*Math.PI*Math.sqrt(semiMajorAxisM**3/(C.G*(planet.massKg+massKg)));
 const roman=["I","II","III","IV","V","VI","VII","VIII","IX","X"][index]||String(index+1),name=earthMoon?"Luna":planet.name+" "+roman;
 const eccentricity=earthMoon?.0549:round(between(r,asteroid ? .12 : .001,asteroid ? .48 : kind==="irregular" ? .38 : .09),7);
 return{id:"moon-"+planet.id+"-"+String(index+1).padStart(2,"0"),name,parentPlanetId:planet.id,classification:titanLike?"Titan-like major moon":asteroid?"Irregular asteroid moon":kind==="irregular"?"Irregular moon":"Major moon",moonType:titanLike?"titan-like":asteroid?"asteroid":kind,material,massKg,massEarth:round(massEarth,12),radiusM,radiusEarth:round(radiusM/C.REARTH,9),meanDensityKgM3:round(density,1),surfaceGravityMS2:round(surfaceGravityMS2,5),surfaceTemperatureK,atmosphereType:titanLike?8:0,atmosphereComposition:titanLike?{nitrogen:0.95,methane:0.05}:null,atmospherePressureBar,atmosphereScaleHeightM,atmosphereTopAltitudeM,semiMajorAxisM,orbitalPeriodSeconds:period,orbitalPeriodDays:round(period/86400,6),eccentricity,inclinationDeg:round(between(r,asteroid?8:0,asteroid?35:2.5),6),longitudeAscendingNodeDeg:round(between(r,0,360),6),argumentOfPeriapsisDeg:round(between(r,0,360),6),meanAnomalyAtEpochDeg:round(between(r,0,360),6),rotationPeriodHours:round(period/3600,4)};
}
function generateMoons(planet,r){
 let count=0,types=[];
 if(planet.isHabitableCandidate){const q=r();count=q<.85?1:q<.95?2:0;if(count)types.push("major");if(count>1)types.push(r()<.45?"major":"irregular");}
 else if(planet.classification==="Rocky"){const q=r();count=q<.10?1:q<.13?2:q<.16?Math.floor(between(r,2,5)):0;for(let i=0;i<count;i++)types.push(q>=.13?"asteroid":"major");}
 else if(planet.classification==="Super-Earth"){const q=r();count=q<.13?1:q<.17?2:q<.21?Math.floor(between(r,2,5)):0;for(let i=0;i<count;i++)types.push(q>=.17?"asteroid":"major");}
 else if(planet.classification==="Mini-Neptune"){const q=r();count=q<.5?1:q<.62?2:0;for(let i=0;i<count;i++)types.push(i===0?"major":r()<.45?"irregular":"major");}
 else if(planet.classification==="Gas giant"){count=Math.floor(between(r,4,9));for(let i=0;i<count;i++)types.push(i<2||r()<.72?"major":"irregular");}
 else if(planet.classification==="Ice giant"){count=Math.floor(between(r,2,6));for(let i=0;i<count;i++)types.push(i===0||r()<.7?"major":"irregular");}
 let titanIndex=-1;
 const coldGasGiant=planet.classification==="Gas giant"&&(Number(planet.equilibriumTemperatureK)||999)>=75&&(Number(planet.equilibriumTemperatureK)||999)<=150;
 if(coldGasGiant&&r()<.26){
  const majorIndices=types.map((kind,index)=>kind==="major"?index:-1).filter(index=>index>=0);
  if(majorIndices.length)titanIndex=majorIndices[Math.floor(r()*majorIndices.length)];
 }
 return types.map((kind,index)=>makeMoon(planet,index,count,r,kind,index===titanIndex));
}
function makeRings(planet,r){
 if(planet.classification!=="Gas giant")return null;
 const inner=planet.radiusM*between(r,1.28,1.55),outer=planet.radiusM*between(r,2.35,3.75);
 return{type:"planetary ring system",innerRadiusM:inner,outerRadiusM:outer,innerRadiusPlanetRadii:round(inner/planet.radiusM,4),outerRadiusPlanetRadii:round(outer/planet.radiusM,4),opticalDepth:round(between(r,.18,.82),3),opacity:round(between(r,.58,.92),3),albedo:[round(between(r,.48,.72),3),round(between(r,.43,.64),3),round(between(r,.32,.5),3)],tiltDeg:planet.axialTiltDeg,nodeDeg:round(between(r,0,360),5)};
}
function generateSystem(options){
 const o=options||{},seed=String(o.seed||"world-001"),r=randomFrom(seed),type=o.starClass||"G",count=Math.max(3,Math.min(10,Math.round(Number(o.planetCount)||8))),age=Math.max(.2,Math.min(12,Number(o.ageGyr)||4.6)),star=makeStar(type,r);
 const hz={innerAU:Math.sqrt(star.luminositySolar/1.1),outerAU:Math.sqrt(star.luminositySolar/.53)},habitableAxis=Math.sqrt(star.luminositySolar);
 // Compact inner system, a temperate orbital band, then a wide outer system.
 const innerStart=.12*habitableAxis,innerEnd=.72*habitableAxis;
 const snowLineAU=2.7*habitableAxis,outerStart=3.2*habitableAxis,outerEnd=30*habitableAxis;
 // Randomize where the guaranteed Earth analogue sits among the inner worlds.
 // Leave at least one orbit for the distant outer system.
 const habitableIndex=Math.max(1,Math.min(count-2,Math.round((count-1)*between(r,.25,.48))));
 const extraCapacity=Math.max(0,count-habitableIndex-2),extraRoll=r();
 const extraHabitableCount=extraCapacity===0?0:extraRoll<.14?1:extraRoll<.17?Math.min(2,extraCapacity):0;
 const habitableIndices=[habitableIndex];
 for(let i=1;i<=extraHabitableCount;i++)habitableIndices.push(habitableIndex+i);
 const firstOuter=habitableIndex+extraHabitableCount+1,outerCount=count-firstOuter;
 // Some systems form an additional rocky body far beyond the habitable zone.
 const outerRockyIndex=outerCount>=2&&r()<.28?firstOuter+Math.floor(r()*outerCount):-1;
 const axes=new Array(count),habitableIndexSet=new Set(habitableIndices);
 for(let i=0;i<count;i++){
  let axis;
  if(i<habitableIndex){
   const t=(i+1)/Math.max(1,habitableIndex);
   axis=innerStart*(innerEnd/innerStart)**t*between(r,.97,1.03);
   if(i>0)axis=Math.max(axis,axes[i-1]*1.28);
   axis=Math.min(axis,innerEnd);
  }else if(i===habitableIndex)axis=habitableAxis;
  else if(habitableIndexSet.has(i)){
   const slot=habitableIndices.indexOf(i),t=slot/Math.max(1,extraHabitableCount);
   const bandOuter=Math.min(1.34*habitableAxis,hz.outerAU*.985);
   axis=habitableAxis*(bandOuter/habitableAxis)**t*between(r,.99,1.01);
   axis=Math.max(axis,axes[i-1]*1.08);
   axis=Math.min(axis,bandOuter);
  }else{
   const t=(i-firstOuter)/Math.max(1,outerCount-1);
   axis=outerStart*(outerEnd/outerStart)**t*between(r,.97,1.03);
   if(i>firstOuter)axis=Math.max(axis,axes[i-1]*1.35);
  }
  axes[i]=axis;
 }
 const planets=axes.map((a,i)=>makePlanet(i,count,a,star,r,hz,habitableIndexSet.has(i)||i===outerRockyIndex?"Rocky":null));
 const earthMassKg=C.MEARTH,earthRadiusM=C.REARTH;
 const makeHabitableCandidate=(planet,index)=>{
  const axis=planet.semiMajorAxisAU;
  const massEarth=index===0?1:between(r,.82,1.22);
  const radiusEarth=index===0?1:between(r,.91,1.08);
  const massKg=massEarth*C.MEARTH,radiusM=radiusEarth*C.REARTH;
  Object.assign(planet,{
   name:index===0?"Habitable World":"Habitable World "+(index+1),
   classification:"Rocky",isHabitableCandidate:true,
   habitabilityClass:index===0?"Earth analogue":"Temperate terrestrial",
   massKg,massEarth:round(massEarth,6),radiusM,radiusEarth:round(radiusEarth,6),
   meanDensityKgM3:round(massKg/((4/3)*Math.PI*radiusM**3),2),
   surfaceGravityMS2:round(C.G*massKg/radiusM**2,4),
   semiMajorAxisM:axis*C.AU,semiMajorAxisAU:round(axis,9),
   orbitalPeriodSeconds:2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*(star.massKg+massKg))),
   orbitalPeriodYears:round(2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*(star.massKg+massKg)))/C.YEAR,8),
   eccentricity:index===0?.0167:round(between(r,.005,.055),7),
   inclinationDeg:index===0?.00005:round(between(r,0,1.4),6),
   axialTiltDeg:index===0?23.44:round(between(r,8,35),4),
   rotationPeriodHours:index===0?23.9345:round(between(r,16,38),4),
   equilibriumTemperatureK:Math.round(278.5*star.luminositySolar**.25/Math.sqrt(axis)),
   conservativeHabitableZone:axis>=hz.innerAU&&axis<=hz.outerAU
  });
 };
 habitableIndices.forEach((planetIndex,index)=>makeHabitableCandidate(planets[planetIndex],index));
 for(const planet of planets){planet.moons=generateMoons(planet,r);planet.rings=makeRings(planet,r);}
 return{schemaVersion:1,generator:"seeded-system-initial-conditions",generatorVersion:4,seed,generatedAt:new Date().toISOString(),epoch:{julianDate:2451545,label:"J2000.0"},ageGyr:round(age,3),architecture:{type:"single-star",starCount:1},units:{canonical:"SI",distance:"m",mass:"kg",time:"s",derived:["AU","Earth radii","Earth masses","years"]},constants:{gravitationalConstantM3KgS2:C.G,astronomicalUnitM:C.AU,julianYearS:C.YEAR},stars:[star],habitableZone:{innerAU:round(hz.innerAU,6),outerAU:round(hz.outerAU,6),model:"Simplified conservative stellar-flux bounds; screening estimate, not a habitability prediction."},orbitalArchitecture:{innerZoneAU:{inner:round(innerStart,6),outer:round(innerEnd,6)},habitableOrbitsAU:habitableIndices.map(i=>round(planets[i].semiMajorAxisAU,6)),outerRockyOrbitsAU:planets.filter(p=>p.classification==="Rocky"&&!p.isHabitableCandidate&&p.semiMajorAxisAU>=outerStart).map(p=>round(p.semiMajorAxisAU,6)),snowLineAU:round(snowLineAU,6),outerZoneAU:{inner:round(outerStart,6),outer:round(outerEnd,6)},model:"Compact inner system, one guaranteed Earth analogue with occasional additional temperate worlds, occasional distant rocky planets, a gap around the approximate snow line, and a widely spaced outer system; procedural architecture rather than a formation simulation."},planets,limitations:["This is an initial-condition generator, not a protoplanetary-disk accretion simulation.","Planet classes, masses, radii, and orbit spacing are procedural estimates, not outputs of a validated formation model.","Orbital periods use an isolated star-planet two-body Kepler model; perturbations from other bodies are not included.","Moon orbits and ring systems are procedural initial conditions; mutual perturbations, tidal evolution, and long-term N-body integration are not implemented."]};
}
globalThis.WorldSimulation=Object.freeze({constants:C,hashSeed,generateSystem});
})();