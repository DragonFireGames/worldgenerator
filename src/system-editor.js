const G=6.67430e-11,AU=149597870700,MEARTH=5.9722e24,REARTH=6371000,YEAR=31557600;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const finite=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;
const idFor=prefix=>prefix+"-"+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,9));
const copy=value=>JSON.parse(JSON.stringify(value));
const sumStars=stars=>(stars||[]).reduce((sum,star)=>sum+Math.max(0,finite(star.massKg)),0);
export function findSystemObject(system,id){
 if(!system||!id)return null;
 const star=(system.stars||[]).find(item=>item.id===id);
 if(star)return{body:star,parent:null,kind:"star"};
 for(const planet of system.planets||[]){
  if(planet.id===id)return{body:planet,parent:null,kind:"planet"};
  const moon=(planet.moons||[]).find(item=>item.id===id);
  if(moon)return{body:moon,parent:planet,kind:"moon"};
 }
 return null;
}
function centralMassFor(system,planet){
 const host=(system.stars||[]).find(star=>star.id===planet.hostStarId);
 if(host)return Math.max(1,finite(host.massKg));
 const hierarchy=system.stellarHierarchy||{},group=String(planet.orbitingGroup||"");
 if(group==="central")return Math.max(1,finite(hierarchy.centralMassKg,sumStars(system.stars)));
 if(group==="system")return Math.max(1,finite(hierarchy.totalMassKg,sumStars(system.stars)));
 return Math.max(1,sumStars(system.stars));
}
function luminosityFor(system,planet){
 const host=(system.stars||[]).find(star=>star.id===planet.hostStarId);
 const hierarchy=system.stellarHierarchy||{},group=String(planet.orbitingGroup||"");
 if(host)return Math.max(0,finite(host.luminositySolar,1));
 if(group==="central")return Math.max(0,finite(hierarchy.centralLuminositySolar,system.totalLuminositySolar||1));
 if(group==="system")return Math.max(0,finite(hierarchy.totalLuminositySolar,system.totalLuminositySolar||1));
 return Math.max(0,finite(system.totalLuminositySolar,sumStars(system.stars)||1));
}
function recomputePhysical(body){
 const mass=Math.max(1e-30,finite(body.massKg)),radius=Math.max(1e-6,finite(body.radiusM));
 body.massEarth=mass/MEARTH;body.radiusEarth=radius/REARTH;
 body.meanDensityKgM3=mass/((4/3)*Math.PI*radius**3);
 body.surfaceGravityMS2=G*mass/(radius*radius);
}
function recomputeMoonOrbit(parent,moon){
 const pairMass=moon.orbitAroundMutualPair&&parent.mutualBinary
  ?parent.massKg+Math.max(0,finite(parent.mutualBinary.partnerMassKg))
  :parent.massKg;
 const a=Math.max(1,finite(moon.semiMajorAxisM));
 const period=2*Math.PI*Math.sqrt(a**3/(G*(pairMass+Math.max(0,finite(moon.massKg)))));
 moon.orbitalPeriodSeconds=period;moon.orbitalPeriodDays=period/86400;
 moon.barycentreDistanceM=a*finite(moon.massKg)/(pairMass+finite(moon.massKg));
 moon.barycentreOutsideParent=moon.barycentreDistanceM>parent.radiusM;
}
function recomputePlanetOrbit(system,planet){
 const a=Math.max(1e-10,finite(planet.semiMajorAxisAU));
 planet.semiMajorAxisAU=a;planet.semiMajorAxisM=a*AU;
 const centralMass=centralMassFor(system,planet),period=2*Math.PI*Math.sqrt(planet.semiMajorAxisM**3/(G*(centralMass+Math.max(0,finite(planet.massKg)))));
 planet.orbitalPeriodSeconds=period;planet.orbitalPeriodYears=period/YEAR;
 const flux=luminosityFor(system,planet)/(a*a);
 if(Number.isFinite(flux)&&flux>=0){
  planet.incidentFluxEarth=flux;
  planet.equilibriumTemperatureK=Math.round(278.5*Math.pow(flux,.25));
  planet.thermalRegime=planet.equilibriumTemperatureK>1200?"ultra-hot":planet.equilibriumTemperatureK>500?"hot":planet.equilibriumTemperatureK>250?"temperate":planet.equilibriumTemperatureK>150?"cold":"cryogenic";
 }
}
function recalculateAfterEdit(system,body,parent){
 recomputePhysical(body);
 if(parent){
  recomputeMoonOrbit(parent,body);
 }else{
  if(Number.isFinite(body.semiMajorAxisAU))recomputePlanetOrbit(system,body);
  for(const moon of body.moons||[])recomputeMoonOrbit(body,moon);
 }
}
export function updateProperty(system,id,key,rawValue){
 const found=findSystemObject(system,id);
 if(!found)throw new Error("The selected object no longer exists.");
 if(key==="name"){
  const name=String(rawValue??"").trim();
  if(!name||name.length>80)throw new Error("Names must contain between 1 and 80 characters.");
  found.body.name=name;return found.body;
 }
 if(!["planet","moon"].includes(found.kind))throw new Error("This object's physical properties are not editable yet.");
 const value=Number(rawValue);
 if(!Number.isFinite(value))throw new Error("Enter a finite numeric value.");
 if(key==="massEarth"||key==="massKg"){
  if(value<=0)throw new Error("Mass must be greater than zero.");
  found.body.massKg=key==="massEarth"?value*MEARTH:value;
 }else if(key==="radiusEarth"||key==="radiusKm"){
  if(value<=0)throw new Error("Radius must be greater than zero.");
  found.body.radiusM=key==="radiusEarth"?value*REARTH:value*1000;
 }else if(key==="semiMajorAxisAU"||key==="semiMajorAxisKm"){
  if(value<=0)throw new Error("Orbital distance must be greater than zero.");
  if(found.kind==="moon"&&key!=="semiMajorAxisKm")throw new Error("Moon distance must be entered in kilometres.");
  if(found.kind==="planet"&&key!=="semiMajorAxisAU")throw new Error("Planet distance must be entered in AU.");
  if(key==="semiMajorAxisAU")found.body.semiMajorAxisAU=value;
  else found.body.semiMajorAxisM=value*1000;
 }else if(key==="eccentricity"){
  if(value<0||value>=1)throw new Error("Bound elliptical orbits require eccentricity from 0 up to (but not including) 1.");
  found.body.eccentricity=value;
 }else if(key==="inclinationDeg"){
  if(value<0||value>180)throw new Error("Inclination must be between 0° and 180°.");
  found.body.inclinationDeg=value;
 }else if(key==="axialTiltDeg"){
  if(found.kind!=="planet"||value<0||value>180)throw new Error("Axial tilt must be between 0° and 180°.");
  found.body.axialTiltDeg=value;
 }else if(key==="rotationPeriodHours"){
  if(value===0||Math.abs(value)>1e7)throw new Error("Rotation period must be non-zero and within the supported range.");
  found.body.rotationPeriodHours=value;
  if(found.kind==="moon")found.body.tidallyLocked=false;
 }else if(key==="surfacePressureBar"||key==="atmospherePressureBar"){
  if(value<0||value>1e6)throw new Error("Pressure must be between 0 and 1,000,000 bar.");
  if(found.kind==="moon")found.body.atmospherePressureBar=value;
  else found.body.surfacePressureBar=value;
 }else{
  throw new Error("That property is derived or is not editable yet.");
 }
 if(found.kind==="moon")recalculateAfterEdit(system,found.body,found.parent);
 else recalculateAfterEdit(system,found.body,null);
 return found.body;
}
function objectDomainMatches(a,b){
 return (a.hostStarId||"")===(b.hostStarId||"")&&(a.orbitingGroup||"")===(b.orbitingGroup||"")&&(a.orbitType||"")===(b.orbitType||"");
}
export function createPlanet(system,contextId){
 const context=findSystemObject(system,contextId);
 if(!context||!["star","planet"].includes(context.kind))throw new Error("Select a star or planet to choose where the new planet belongs.");
 const star=context.kind==="star"?context.body:(system.stars||[]).find(item=>item.id===context.body.hostStarId);
 if(star?.isBlackHole)throw new Error("Planet creation around a black hole is not supported by the current editor.");
 const template=context.kind==="planet"?context.body:(system.planets||[]).find(item=>item.hostStarId===(system.stars.length===1?null:context.body.id))||(system.planets||[])[0];
 if(!template)throw new Error("A generated planet is needed as a template for this system architecture.");
 const planet=copy(template),hostStarId=system.stars.length===1?null:(context.kind==="star"?context.body.id:context.body.hostStarId||null);
 planet.id=idFor("planet-custom");
 planet.name="Custom Planet "+((system.planets||[]).filter(item=>/^Custom Planet /.test(item.name||"")).length+1);
 planet.classification="Terrestrial";planet.isDwarfPlanet=false;planet.isHabitableCandidate=false;planet.isHabitableMoonHost=false;
 planet.habitabilityClass=null;planet.moons=[];planet.rings=null;planet.mutualBinary=null;planet.trojanOrbit=null;
 delete planet.dwarfPairId;delete planet.surfacePalette;delete planet.analogue;delete planet.isHabitableMoonHost;
 planet.massKg=MEARTH;planet.radiusM=REARTH;planet.eccentricity=.01;planet.inclinationDeg=.5;
 planet.axialTiltDeg=23.4;planet.rotationPeriodHours=24;planet.hostStarId=hostStarId;
 if(context.kind==="planet"){
  planet.orbitingGroup=context.body.orbitingGroup;planet.orbitType=context.body.orbitType;
 }else if(system.stars.length>1){
  planet.orbitingGroup=template.orbitingGroup;planet.orbitType="S-type";
 }else{
  planet.orbitingGroup=template.orbitingGroup;planet.orbitType="single-star";
 }
 const domain=(system.planets||[]).filter(item=>objectDomainMatches(item,planet));
 const outer=domain.reduce((max,item)=>Math.max(max,finite(item.semiMajorAxisAU)),0);
 const luminosity=star?Math.max(.0001,finite(star.luminositySolar,1)):luminosityFor(system,template);
 const stableLimit=finite(template.stabilityLimitAU,0);
 let axis=outer>0?outer*1.32:Math.max(.25,Math.sqrt(luminosity));
 if(planet.orbitType==="S-type"&&stableLimit>0){
  axis=Math.min(axis,Math.max(.01,stableLimit*.82));
  if(outer>0&&axis<=outer*1.02)axis=Math.max(axis,outer*1.08);
 }
 planet.semiMajorAxisAU=axis;planet.semiMajorAxisM=axis*AU;
 planet.stabilityLimitAU=stableLimit||planet.stabilityLimitAU||null;
 recomputePhysical(planet);recomputePlanetOrbit(system,planet);
 if(!Array.isArray(planet.moons))planet.moons=[];
 system.planets.push(planet);
 const groupKey=planet.orbitingGroup||"";
 const groups=system.stellarHierarchy?.planetaryGroups;
 if(groupKey&&Array.isArray(groups?.[groupKey])&&!groups[groupKey].includes(planet.id))groups[groupKey].push(planet.id);
 system.actualBodyCount=system.planets.length;
 return planet;
}
export function createMoon(system,parentId){
 const parent=findSystemObject(system,parentId);
 if(!parent||parent.kind!=="planet")throw new Error("Select a planet before adding a moon.");
 if(!Array.isArray(parent.body.moons))parent.body.moons=[];
 const massEarth=.001,massKg=massEarth*MEARTH,radiusM=.1*REARTH;
 const density=massKg/((4/3)*Math.PI*radiusM**3);
 const eccentricity=.01,roche=2.44*parent.body.radiusM*Math.cbrt(Math.max(300,finite(parent.body.meanDensityKgM3,5500))/Math.max(300,density));
 const minimum=Math.max(parent.body.radiusM*5.5,roche*1.25,parent.body.radiusM+radiusM*1.5)/(1-eccentricity);
 const hostMass=centralMassFor(system,parent.body),hill=parent.body.semiMajorAxisM*(1-finite(parent.body.eccentricity))*Math.cbrt(Math.max(1,parent.body.massKg)/(3*Math.max(1,hostMass)));
 const critical=Math.max(0,.4895*(1-1.0305*finite(parent.body.eccentricity)-.2738*eccentricity)*hill*.92);
 const axis=Math.max(minimum,Math.min(parent.body.radiusM*18,critical*.65||parent.body.radiusM*18));
 const pairMass=parent.body.massKg;
 const period=2*Math.PI*Math.sqrt(axis**3/(G*(pairMass+massKg)));
 const index=parent.body.moons.length+1;
 const moon={
  id:idFor("moon-custom"),name:parent.body.name+" Moon "+index,parentPlanetId:parent.body.id,classification:"Custom rocky moon",
  moonType:"custom",material:"rocky",massKg,radiusM,meanDensityKgM3:density,surfaceGravityMS2:G*massKg/(radiusM*radiusM),
  massEarth,radiusEarth:radiusM/REARTH,semiMajorAxisM:axis,orbitalPeriodSeconds:period,orbitalPeriodDays:period/86400,
  eccentricity,inclinationDeg:1,longitudeAscendingNodeDeg:0,argumentOfPeriapsisDeg:0,meanAnomalyAtEpochDeg:0,
  rotationPeriodHours:period/3600,tidallyLocked:true,atmospherePressureBar:0,atmosphereComposition:null,
  surfaceTemperatureK:finite(parent.body.equilibriumTemperatureK,180)*.94,orbitAroundMutualPair:false
 };
 parent.body.moons.push(moon);
 return moon;
}
export function removeObject(system,id){
 const found=findSystemObject(system,id);
 if(!found||found.kind==="star")throw new Error("Stars cannot be removed from the current editor.");
 if(found.kind==="moon"){
  found.parent.moons=(found.parent.moons||[]).filter(item=>item.id!==id);
  if(system.habitableExomoon?.moonId===id)delete system.habitableExomoon;
  return[id];
 }
 let removed=[id];
 const pairId=found.body.mutualBinary?.id||found.body.dwarfPairId;
 if(pairId){
  const partners=(system.planets||[]).filter(item=>item.id!==id&&(item.mutualBinary?.id===pairId||item.dwarfPairId===pairId));
  removed.push(...partners.map(item=>item.id));
 }
 system.planets=(system.planets||[]).filter(item=>!removed.includes(item.id));
 for(const groups of Object.values(system.stellarHierarchy?.planetaryGroups||{})){
  for(let i=groups.length-1;i>=0;i--)if(removed.includes(groups[i]))groups.splice(i,1);
 }
 if(system.dwarfPlanetBinary?.bodyIds?.some(item=>removed.includes(item)))delete system.dwarfPlanetBinary;
 if(system.habitableExomoon?.parentPlanetId&&removed.includes(system.habitableExomoon.parentPlanetId))delete system.habitableExomoon;
 system.actualBodyCount=system.planets.length;
 return removed;
}
function addIssue(issues,objectId,property,severity,message){
 issues.push({objectId,property,severity,message});
}
function centralMassForDomain(system,planet){
 return centralMassFor(system,planet);
}
export function validateSystem(system){
 const issues=[];
 if(!system)return issues;
 const planets=system.planets||[];
 for(const planet of planets){
  const a=finite(planet.semiMajorAxisM,finite(planet.semiMajorAxisAU)*AU),e=finite(planet.eccentricity);
  if(!(a>0))addIssue(issues,planet.id,"semiMajorAxisAU","error","The planet's orbital distance must be greater than zero.");
  if(e<0||e>=1)addIssue(issues,planet.id,"eccentricity","error","Eccentricity "+e.toFixed(3)+" does not describe a bound elliptical orbit.");
  if(planet.orbitType==="S-type"&&finite(planet.stabilityLimitAU)>0&&finite(planet.semiMajorAxisAU)*(1+e)>finite(planet.stabilityLimitAU)){
   addIssue(issues,planet.id,"semiMajorAxisAU","error","The planet's apoapsis exceeds the estimated S-type stability boundary ("+(finite(planet.semiMajorAxisAU)*(1+e)).toFixed(3)+" AU apoapsis; "+finite(planet.stabilityLimitAU).toFixed(3)+" AU limit).");
  }
  if(e>.45)addIssue(issues,planet.id,"eccentricity","warning","This is a highly eccentric planetary orbit (e = "+e.toFixed(3)+"). The simple stability screening does not establish long-term stability.");
  const hostMass=centralMassForDomain(system,planet),hill=finite(planet.semiMajorAxisM)*(1-e)*Math.cbrt(Math.max(1,finite(planet.massKg))/(3*Math.max(1,hostMass)));
  for(const moon of planet.moons||[]){
   const moonE=finite(moon.eccentricity),moonA=finite(moon.semiMajorAxisM),periapsis=moonA*(1-moonE),apoapsis=moonA*(1+moonE);
   const parentDensity=Math.max(300,finite(planet.meanDensityKgM3,5500)),moonDensity=Math.max(300,finite(moon.meanDensityKgM3,2000));
   const roche=2.44*planet.radiusM*Math.cbrt(parentDensity/moonDensity);
   const minimum=moon.ringEmbedded?Math.max(planet.radiusM*1.05,planet.radiusM+finite(moon.radiusM)*1.1):Math.max(planet.radiusM*5.5,roche*1.25,planet.radiusM+finite(moon.radiusM)*1.5);
   if(periapsis<minimum){
    addIssue(issues,moon.id,"semiMajorAxisKm","error","Moon periapsis is "+(periapsis/1000).toFixed(0)+" km, inside its required Roche / physical-clearance distance of "+(minimum/1000).toFixed(0)+" km.");
   }
   const satelliteCentralMass=moon.orbitAroundMutualPair&&planet.mutualBinary
    ?finite(planet.massKg)+Math.max(0,finite(planet.mutualBinary.partnerMassKg))
    :finite(planet.massKg);
   const satelliteHill=finite(planet.semiMajorAxisM)*(1-e)*Math.cbrt(Math.max(1,satelliteCentralMass)/(3*Math.max(1,hostMass)));
   const critical=satelliteHill>0?.4895*(1-1.0305*e-.2738*moonE)*satelliteHill*.92:Infinity;
   // Match the generator's adopted boundary convention: it places/tests the
   // satellite semimajor axis against this stability edge, rather than apoapsis.
   if(moonA>critical*(1+1e-8)){
    addIssue(issues,moon.id,"semiMajorAxisKm","error","Moon semimajor axis is "+(moonA/1000).toFixed(0)+" km, beyond the adopted stable region of "+(critical/1000).toFixed(0)+" km ("+(critical>0?(moonA/critical).toFixed(2)+"× the limit":"no stable region for these orbital elements") + ").");
   }
   if(moonE>.45)addIssue(issues,moon.id,"eccentricity","warning","This is a highly eccentric moon orbit (e = "+moonE.toFixed(3)+"). Regular moons are usually much less eccentric.");
  }
 }
 const groups=new Map();
 for(const planet of planets){
  if(planet.trojanOrbit)continue;
  const pairId=planet.mutualBinary?.id?"mutual:"+planet.mutualBinary.id:planet.dwarfPairId?"dwarf:"+planet.dwarfPairId:"body:"+planet.id;
  const key=(planet.hostStarId||"")+"|"+(planet.orbitingGroup||"")+"|"+(planet.orbitType||"");
  if(!groups.has(key))groups.set(key,new Map());
  const entries=groups.get(key);
  if(!entries.has(pairId))entries.set(pairId,[]);
  entries.get(pairId).push(planet);
 }
 for(const entriesMap of groups.values()){
  const entries=[...entriesMap.values()].map(members=>({
   members,axis:members.reduce((sum,p)=>sum+finite(p.semiMajorAxisAU),0)/members.length,
   mass:members.reduce((sum,p)=>sum+Math.max(0,finite(p.massKg)),0),
   eccentricity:Math.max(...members.map(p=>finite(p.eccentricity)))
  })).sort((a,b)=>a.axis-b.axis);
  for(let i=1;i<entries.length;i++){
   const inner=entries[i-1],outer=entries[i],central=centralMassForDomain(system,outer.members[0]);
   const mutualHill=((inner.axis+outer.axis)*.5*AU)*Math.cbrt((inner.mass+outer.mass)/(3*Math.max(1,central)));
   const clearance=outer.axis*AU*(1-outer.eccentricity)-inner.axis*AU*(1+inner.eccentricity);
   const ratio=mutualHill>0?clearance/mutualHill:-Infinity;
   if(ratio<3.5-1e-6){
    const message="Adjacent planetary orbits have "+ratio.toFixed(2)+" mutual Hill radii of radial clearance; the generator's screening target is 3.5.";
    for(const body of [...inner.members,...outer.members])addIssue(issues,body.id,"semiMajorAxisAU","error",message);
   }
  }
 }
 return issues;
}
