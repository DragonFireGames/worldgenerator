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
 if(moon.tidallyLocked)moon.rotationPeriodHours=period/3600;
 moon.barycentreDistanceM=a*finite(moon.massKg)/(pairMass+finite(moon.massKg));
 moon.barycentreOutsideParent=moon.barycentreDistanceM>parent.radiusM;
}
function recomputeMutualPair(system,body){
 const pair=body.mutualBinary;
 if(!pair)return[];
 const partner=(system.planets||[]).find(item=>item.id===pair.partnerId);
 if(!partner?.mutualBinary)return[];
 const primary=pair.componentIndex===0?body:partner;
 const secondary=pair.componentIndex===0?partner:body;
 const primaryMass=Math.max(1,finite(primary.massKg)),secondaryMass=Math.max(1,finite(secondary.massKg));
 const total=primaryMass+secondaryMass,separation=Math.max(1,finite(pair.semiMajorAxisM));
 const period=2*Math.PI*Math.sqrt(separation**3/(G*total));
 const shared={
  orbitalPeriodSeconds:period,orbitalPeriodDays:Number((period/86400).toFixed(6)),
  mutualMassRatio:secondaryMass/primaryMass,
  barycenterFromPrimaryM:separation*secondaryMass/total,
  barycenterFromSecondaryM:separation*primaryMass/total,
  barycenterOutsidePrimary:separation*secondaryMass/total>primary.radiusM,
  barycenterOutsideSecondary:separation*primaryMass/total>secondary.radiusM
 };
 Object.assign(primary.mutualBinary,shared,{partnerMassKg:secondaryMass,partnerRadiusM:secondary.radiusM,partnerId:secondary.id});
 Object.assign(secondary.mutualBinary,shared,{partnerMassKg:primaryMass,partnerRadiusM:primary.radiusM,partnerId:primary.id});
 return[primary,secondary];
}
function recomputePlanetOrbit(system,planet){
 const a=Math.max(1e-10,finite(planet.semiMajorAxisAU));
 planet.semiMajorAxisAU=a;planet.semiMajorAxisM=a*AU;
 const centralMass=centralMassFor(system,planet),period=2*Math.PI*Math.sqrt(planet.semiMajorAxisM**3/(G*(centralMass+Math.max(0,finite(planet.massKg)))));
 planet.orbitalPeriodSeconds=period;planet.orbitalPeriodYears=period/YEAR;
 const backgroundFlux=Math.max(0,finite(planet.orbitalBackgroundFluxEarth));
 const flux=luminosityFor(system,planet)/(a*a)+backgroundFlux;
 if(Number.isFinite(flux)&&flux>=0){
  planet.incidentFluxEarth=flux;
  planet.conservativeHabitableZone=flux>=.53&&flux<=1.1;
  planet.equilibriumTemperatureK=Math.round(278.5*Math.pow(flux,.25));
  planet.thermalRegime=planet.equilibriumTemperatureK>1200?"ultra-hot":planet.equilibriumTemperatureK>500?"hot":planet.equilibriumTemperatureK>250?"temperate":planet.equilibriumTemperatureK>150?"cold":"cryogenic";
 }
}
export function atmosphereTotalPressure(body,kind="planet"){
 const raw=kind==="moon"
  ?(body?.atmospherePressureBar??body?.surfacePressureBar)
  :(body?.surfacePressureBar??body?.atmospherePressureBar);
 return raw==null||!Number.isFinite(Number(raw))?null:Math.max(0,Number(raw));
}
export function atmosphereGasPartialPressures(body,kind="planet"){
 const pressure=atmosphereTotalPressure(body,kind);
 if(pressure==null)return null;
 const composition=body?.atmosphereComposition||{},stored=body?.atmospherePartialPressuresBar;
 const partials={};
 if(stored&&typeof stored==="object"&&!Array.isArray(stored)){
  for(const [gas,value] of Object.entries(stored)){
   if(Number.isFinite(Number(value))&&Number(value)>=0)partials[gas]=Number(value);
  }
 }
 for(const [gas,fraction] of Object.entries(composition)){
  if(!(gas in partials))partials[gas]=Math.max(0,finite(fraction))*pressure;
 }
 return partials;
}
function syncAtmospherePartialPressures(body,kind,partials){
 const clean={};
 for(const [gas,value] of Object.entries(partials||{})){
  if(Number.isFinite(Number(value))&&Number(value)>=0)clean[gas]=Number(value);
 }
 const total=Object.values(clean).reduce((sum,value)=>sum+value,0);
 body.atmospherePartialPressuresBar=clean;
 if(kind==="moon"){
  body.atmospherePressureBar=total;
  body.surfacePressureBar=total;
 }else body.surfacePressureBar=total;
 if(total>0){
  body.atmosphereComposition=Object.fromEntries(Object.entries(clean).map(([gas,value])=>[gas,value/total]));
 }else{
  const previous=body.atmosphereComposition||{},previousTotal=Object.values(previous).reduce((sum,value)=>sum+Math.max(0,finite(value)),0);
  body.atmosphereComposition=Object.fromEntries(Object.keys(clean).map(gas=>[
   gas,previousTotal>0?Math.max(0,finite(previous[gas]))/previousTotal:0
  ]));
 }
 recomputeAtmosphereDerived(body,kind);
}
function recomputeAtmosphereDerived(body,kind="planet"){
 const atmosphere=body.atmosphereComposition||{};
 const gasTotal=Object.values(atmosphere).reduce((sum,value)=>sum+Math.max(0,finite(value)),0);
 const fraction=gas=>gasTotal>0?Math.max(0,finite(atmosphere[gas]))/gasTotal:0;
 const hydrogenHelium=fraction("hydrogen")+fraction("helium"),co2=fraction("carbonDioxide");
 const rawRegimePressure=kind==="moon"?(body.atmospherePressureBar??body.surfacePressureBar):(body.surfacePressureBar??body.atmospherePressureBar);
 if(hydrogenHelium>=.5)body.atmosphereRegime="hydrogen-helium";
 else if(co2>=.5&&rawRegimePressure!=null&&Number(rawRegimePressure)>=2)body.atmosphereRegime="dense-co2-greenhouse";
 else if(rawRegimePressure!=null&&Number(rawRegimePressure)<=.01)body.atmosphereRegime="tenuous-cold";
 else body.atmosphereRegime="secondary-atmosphere";
 const rawPressure=kind==="moon"?(body.atmospherePressureBar??body.surfacePressureBar):(body.surfacePressureBar??body.atmospherePressureBar);
 const pressure=rawPressure==null?0:Math.max(0,finite(rawPressure));
 const oxygen=Math.max(0,finite(atmosphere.oxygen)),nitrogen=Math.max(0,finite(atmosphere.nitrogen));
 const oxygenPartial=oxygen*pressure,nitrogenPartial=nitrogen*pressure;
 const inspired=oxygen*Math.max(0,pressure-.0627);
 body.oxygenPartialPressureBar=Number(oxygenPartial.toFixed(4));
 body.atmosphereOxygenPartialPressureBar=body.oxygenPartialPressureBar;
 body.nitrogenPartialPressureBar=Number(nitrogenPartial.toFixed(4));
 body.atmosphereNitrogenPartialPressureBar=body.nitrogenPartialPressureBar;
 body.inspiredOxygenPartialPressureBar=Number(inspired.toFixed(4));
 body.atmosphereInspiredOxygenPartialPressureBar=body.inspiredOxygenPartialPressureBar;
 body.atmosphereBreathable=oxygenPartial>=.15*1.01325&&oxygenPartial<=.40*1.01325&&nitrogenPartial<=3&&nitrogen>=0;
 body.oxygenEnriched=oxygen>.235||oxygenPartial>.213;
 body.hyperoxic=oxygenPartial>.30;
 body.extremeHyperoxia=oxygenPartial>.36;
}
function recomputeStellarPositions(system){
 const stars=system.stars||[],byId=new Map(stars.map(star=>[star.id,star]));
 for(const star of stars)star.positionM=[0,0,0];
 let levels=Array.isArray(system.stellarHierarchy?.levels)?system.stellarHierarchy.levels.slice():[];
 if(!levels.length&&system.binary&&stars.length>=2){
  levels=[{id:"editor-binary",role:"central-binary",innerStarIds:[stars[0].id],companionStarId:stars[1].id,semiMajorAxisAU:system.binary.semiMajorAxisAU,eccentricity:system.binary.eccentricity,meanAnomalyAtEpochDeg:system.binary.meanAnomalyAtEpochDeg||0}];
 }
 for(const level of levels){
  const companion=byId.get(level.companionStarId),inner=(level.innerStarIds||[]).map(id=>byId.get(id)).filter(Boolean);
  if(!companion||!inner.length)continue;
  const innerMass=inner.reduce((sum,star)=>sum+Math.max(0,finite(star.massKg)),0),companionMass=Math.max(0,finite(companion.massKg)),totalMass=innerMass+companionMass;
  const axis=Math.max(0,finite(level.semiMajorAxisAU))*AU,e=clamp(finite(level.eccentricity),0,.999999),mean=(finite(level.meanAnomalyAtEpochDeg)*Math.PI/180);
  if(!(axis>0&&totalMass>0))continue;
  let eccentric=mean;
  for(let i=0;i<12;i++)eccentric-=(eccentric-e*Math.sin(eccentric)-mean)/(1-e*Math.cos(eccentric));
  const relative=[axis*(Math.cos(eccentric)-e),axis*Math.sqrt(1-e*e)*Math.sin(eccentric),0];
  const innerShift=relative.map(value=>-value*companionMass/totalMass),companionPosition=relative.map(value=>value*innerMass/totalMass);
  for(const star of inner){
   const position=star.positionM||[0,0,0];
   star.positionM=position.map((value,index)=>value+innerShift[index]);
  }
  companion.positionM=companionPosition;
  const period=2*Math.PI*Math.sqrt(axis**3/(G*totalMass));
  level.semiMajorAxisM=axis;level.orbitalPeriodSeconds=period;
  if(level.id==="stellar-orbit-central-binary"||level.role==="central-binary"){
   if(system.binary){
    system.binary.semiMajorAxisM=axis;system.binary.orbitalPeriodSeconds=period;
    system.binary.orbitalPeriodDays=period/86400;system.binary.relativePositionM=relative;
    system.binary.primaryMassRatio=innerMass/totalMass;
   }
  }
 }
 if(stars.length===1)stars[0].positionM=[0,0,0];
 if(system.stellarHierarchy){
  const hierarchy=system.stellarHierarchy,centralIds=hierarchy.centralStarIds||stars.slice(0,system.binary?2:1).map(star=>star.id);
  const central=centralIds.map(id=>byId.get(id)).filter(Boolean);
  hierarchy.centralMassKg=central.reduce((sum,star)=>sum+Math.max(0,finite(star.massKg)),0);
  hierarchy.centralLuminositySolar=central.reduce((sum,star)=>sum+Math.max(0,finite(star.luminositySolar)),0);
  hierarchy.totalMassKg=stars.reduce((sum,star)=>sum+Math.max(0,finite(star.massKg)),0);
  hierarchy.totalLuminositySolar=stars.reduce((sum,star)=>sum+Math.max(0,finite(star.luminositySolar)),0);
 }
 system.totalLuminositySolar=stars.reduce((sum,star)=>sum+Math.max(0,finite(star.luminositySolar)),0);
 system.totalMassKg=stars.reduce((sum,star)=>sum+Math.max(0,finite(star.massKg)),0);
 if(system.binary&&stars.length>=2){
  system.binary.primaryMassRatio=finite(stars[0].massKg)/Math.max(1,system.totalMassKg);
  const centralIds=system.stellarHierarchy?.centralStarIds||stars.slice(0,2).map(star=>star.id);
  const central=centralIds.map(id=>byId.get(id)).filter(Boolean);
  if(central.length>=2){
   const [first,second]=central,combined=first.massKg+second.massKg;
   const mu=Math.min(first.massKg,second.massKg)/Math.max(1,combined),eccentricity=clamp(finite(system.binary.eccentricity),0,.999999);
   const pFactor=1.60+5.10*eccentricity-2.22*eccentricity**2+4.12*mu-4.27*eccentricity*mu-5.09*mu**2+4.61*eccentricity**2*mu**2;
   system.binary.circumbinaryCriticalAU=Math.max(.01,pFactor*finite(system.binary.semiMajorAxisAU));
   const sType=(host,companion)=>{
    const ratio=companion.massKg/Math.max(1,host.massKg+companion.massKg);
    const factor=.464-.38*ratio-.631*eccentricity+.586*ratio*eccentricity+.15*eccentricity**2-.198*ratio*eccentricity**2;
    return Math.max(.01,factor*finite(system.binary.semiMajorAxisAU));
   };
   if("circumprimaryCriticalAU" in system.binary)system.binary.circumprimaryCriticalAU=sType(first,second);
   if("circumsecondaryCriticalAU" in system.binary)system.binary.circumsecondaryCriticalAU=sType(second,first);
  }
 }
 if(system.stellarHierarchy){
  system.stellarHierarchy.centralBarycenterPositionM=[0,0,0];
  system.stellarHierarchy.systemBarycenterPositionM=[0,0,0];
 }
}
function recomputeAfterStarEdit(system,star){
 const mass=finite(star.massSolar),radius=finite(star.radiusSolar),luminosity=finite(star.luminositySolar);
 star.massKg=mass*1.98847e30;
 if(star.isBlackHole){
  star.radiusM=2*G*star.massKg/(299792458**2);
  star.radiusSolar=star.radiusM/6.957e8;
  const spin=clamp(finite(star.spinDimensionless),-.998,.998);
  const z1=1+Math.cbrt(1-spin*spin)*(Math.cbrt(1+spin)+Math.cbrt(1-spin));
  const z2=Math.sqrt(3*spin*spin+z1*z1);
  const sign=spin<0?-1:1;
  const isco=3+z2-sign*Math.sqrt((3-z1)*(3+z1+2*z2));
  star.iscoRadiusM=isco*G*star.massKg/(299792458**2);
  if(system.blackHole?.id===star.id){
   system.blackHole.massKg=star.massKg;
   system.blackHole.spinDimensionless=spin;
   system.blackHole.schwarzschildRadiusM=star.radiusM;
   system.blackHole.iscoRadiusM=star.iscoRadiusM;
   if(system.blackHole.accretionDisk){
    system.blackHole.accretionDisk.innerRadiusM=system.blackHole.massTransfer?.feedingEnabled?star.iscoRadiusM:star.radiusM*3;
   }
  }
 }else{
  star.radiusM=radius*6.957e8;
  star.luminosityW=luminosity*3.828e26;
 }
 recomputeStellarPositions(system);
 if(system.habitableZone){
  const luminosity=finite(system.stellarHierarchy?.centralLuminositySolar,system.totalLuminositySolar);
  system.habitableZone.innerAU=luminosity>0?Math.sqrt(luminosity/1.1):0;
  system.habitableZone.outerAU=luminosity>0?Math.sqrt(luminosity/.53):0;
 }
 if(Array.isArray(system.habitableZones)){
  for(const zone of system.habitableZones){
   if(zone.starId){
    const host=(system.stars||[]).find(item=>item.id===zone.starId);
    if(host&&host.luminositySolar>0){zone.innerAU=Math.sqrt(host.luminositySolar/1.1);zone.outerAU=Math.sqrt(host.luminositySolar/.53);}
   }else{
    const luminosity=finite(system.stellarHierarchy?.centralLuminositySolar,system.totalLuminositySolar);
    if(luminosity>0){zone.innerAU=Math.sqrt(luminosity/1.1);zone.outerAU=Math.sqrt(luminosity/.53);}
   }
  }
 }
 for(const planet of system.planets||[]){
  if(planet.hostStarId){
   const host=(system.stars||[]).find(item=>item.id===planet.hostStarId),hostPosition=host?.positionM||[0,0,0];
   planet.orbitalBackgroundFluxEarth=(system.stars||[]).filter(other=>other.id!==planet.hostStarId).reduce((sum,other)=>{
    const position=other.positionM||[0,0,0];
    const distanceAU=Math.max(1e-9,Math.hypot(hostPosition[0]-position[0],hostPosition[1]-position[1],hostPosition[2]-position[2])/AU);
    return sum+Math.max(0,finite(other.luminositySolar))/(distanceAU*distanceAU);
   },0);
  }
  if(planet.orbitType==="S-type"&&planet.hostStarId){
   const host=(system.stars||[]).find(item=>item.id===planet.hostStarId);
   if(host){const limit=criticalSTypeLimit(system,host);if(limit>0)planet.stabilityLimitAU=limit;}
  }else if(planet.orbitType==="P-type"&&system.binary){
   const limit=finite(system.binary.circumbinaryCriticalAU);
   if(limit>0)planet.stabilityLimitAU=limit;
  }
  if(Number.isFinite(planet.semiMajorAxisAU))recomputePlanetOrbit(system,planet);
 }
}
function recalculateAfterEdit(system,body,parent){
 recomputePhysical(body);
 if(parent){
  recomputeMoonOrbit(parent,body);
 }else{
  if(body.rings){
   const inner=finite(body.rings.innerRadiusM,finite(body.rings.innerRadiusPlanetRadii)*body.radiusM);
   const outer=finite(body.rings.outerRadiusM,finite(body.rings.outerRadiusPlanetRadii)*body.radiusM);
   body.rings.innerRadiusM=inner;body.rings.outerRadiusM=outer;
   body.rings.innerRadiusPlanetRadii=inner/body.radiusM;
   body.rings.outerRadiusPlanetRadii=outer/body.radiusM;
  }
  if(Number.isFinite(body.semiMajorAxisAU))recomputePlanetOrbit(system,body);
  const related=recomputeMutualPair(system,body);
  for(const moon of body.moons||[])recomputeMoonOrbit(body,moon);
  for(const pairedBody of related)if(pairedBody!==body)for(const moon of pairedBody.moons||[])recomputeMoonOrbit(pairedBody,moon);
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
 if(found.kind==="star"){
  const star=found.body,value=Number(rawValue);
  if(!Number.isFinite(value))throw new Error("Enter a finite numeric value.");
  if(key==="spinDimensionless"){
   if(!star.isBlackHole||value<-.998||value>.998)throw new Error("Black-hole spin must be between -0.998 and 0.998.");
   star.spinDimensionless=value;
  }else if(key==="massSolar"){
   if(value<=0||value>1e8)throw new Error("Stellar mass must be greater than zero and no more than 100,000,000 solar masses.");
   star.massSolar=value;
  }else if(key==="radiusSolar"){
   if(star.isBlackHole)throw new Error("A black hole's event-horizon radius is derived from its mass.");
   if(value<=0||value>1e6)throw new Error("Stellar radius must be greater than zero and no more than 1,000,000 solar radii.");
   star.radiusSolar=value;
  }else if(key==="luminositySolar"){
   if(star.isBlackHole)throw new Error("A black hole's intrinsic stellar luminosity is not editable here.");
   if(value<0||value>1e12)throw new Error("Luminosity must be between zero and 1,000,000,000,000 solar luminosities.");
   star.luminositySolar=value;
  }else if(key==="effectiveTemperatureK"){
   if(star.isBlackHole)throw new Error("A black hole does not have a stellar photosphere temperature.");
   if(value<=0||value>1e7)throw new Error("Effective temperature must be greater than zero and no more than 10,000,000 K.");
   star.effectiveTemperatureK=value;
  }else throw new Error("That stellar property is derived or is not editable.");
  recomputeAfterStarEdit(system,star);
  return star;
 }
 if(key==="moonType"||key==="rings.composition"||key==="rings.type"){
  const value=String(rawValue??"").trim();
  if(!value||value.length>80)throw new Error("Enter a value between 1 and 80 characters.");
  if(key==="moonType"&&found.kind!=="moon")throw new Error("Moon type is only available for moons.");
  if(key.startsWith("rings.")&&(found.kind!=="planet"||!found.body.rings))throw new Error("This planet has no ring system to edit.");
  if(key==="moonType")found.body.moonType=value;
  else found.body.rings[key.slice(6)]=value;
  return found.body;
 }
 if(key==="satelliteRole"){
  if(found.kind!=="moon"||!["major","minor"].includes(String(rawValue)))throw new Error("Satellite role must be major or minor.");
  found.body.satelliteRole=String(rawValue);return found.body;
 }
 if(key==="subsurfaceOceanPossible"){
  if(found.kind!=="planet")throw new Error("This setting is only available for planets.");
  found.body.subsurfaceOceanPossible=rawValue===true||rawValue==="true"||rawValue===1;
  return found.body;
 }
 const partialPressureMatch=/^atmospherePartialPressureBar\.([A-Za-z][A-Za-z0-9]*)$/.exec(key);
 if(partialPressureMatch){
  const gas=partialPressureMatch[1],value=Number(rawValue),kind=found.kind;
  if(!Object.prototype.hasOwnProperty.call(found.body.atmosphereComposition||{},gas)&&!Object.prototype.hasOwnProperty.call(found.body.atmospherePartialPressuresBar||{},gas))throw new Error("That gas is not part of this atmosphere.");
  if(!Number.isFinite(value)||value<0||value>1e6)throw new Error("Gas partial pressure must be between 0 and 1,000,000 bar.");
  const partials=atmosphereGasPartialPressures(found.body,kind);
  if(!partials)throw new Error("This atmosphere has no defined surface pressure; edit its relative gas percentages instead.");
  partials[gas]=value;
  syncAtmospherePartialPressures(found.body,kind,partials);
  return found.body;
 }
 if(key.startsWith("atmosphereAddGas.")){
  const gas=key.slice("atmosphereAddGas.".length),kind=found.kind;
  if(!/^[A-Za-z][A-Za-z0-9]*$/.test(gas))throw new Error("Invalid gas identifier.");
  const existing=found.body.atmosphereComposition||{};
  if(Object.prototype.hasOwnProperty.call(existing,gas)||Object.prototype.hasOwnProperty.call(found.body.atmospherePartialPressuresBar||{},gas))throw new Error("That gas is already present.");
  const pressure=atmosphereTotalPressure(found.body,kind);
  if(pressure!=null){
   const partials=atmosphereGasPartialPressures(found.body,kind)||{};
   partials[gas]=0;
   syncAtmospherePartialPressures(found.body,kind,partials);
  }else{
   const composition={...existing},sum=Object.values(composition).reduce((total,value)=>total+Math.max(0,finite(value)),0);
   if(sum>0)for(const name of Object.keys(composition))composition[name]=Math.max(0,finite(composition[name]))/sum*.99;
   composition[gas]=sum>0 ? 0.01 : 1;
   found.body.atmosphereComposition=composition;
   recomputeAtmosphereDerived(found.body,kind);
  }
  return found.body;
 }
 if(key.startsWith("atmosphereRemoveGas.")){
  const gas=key.slice("atmosphereRemoveGas.".length),kind=found.kind;
  const pressure=atmosphereTotalPressure(found.body,kind);
  if(pressure!=null){
   const partials=atmosphereGasPartialPressures(found.body,kind)||{};
   if(!(gas in partials))throw new Error("That gas is not part of this atmosphere.");
   delete partials[gas];
   syncAtmospherePartialPressures(found.body,kind,partials);
  }else{
   const composition={...(found.body.atmosphereComposition||{})};
   if(!(gas in composition))throw new Error("That gas is not part of this atmosphere.");
   delete composition[gas];
   const sum=Object.values(composition).reduce((total,value)=>total+Math.max(0,finite(value)),0);
   if(sum>0)for(const name of Object.keys(composition))composition[name]=Math.max(0,finite(composition[name]))/sum;
   found.body.atmosphereComposition=composition;
   recomputeAtmosphereDerived(found.body,kind);
  }
  return found.body;
 }
 const compositionMatch=/^(composition|atmosphereComposition)\.([A-Za-z]+?)Percent$/.exec(key);
 if(compositionMatch){
  const [,target,field]=compositionMatch,value=Number(rawValue);
  const allowed=target==="composition"
   ?["ironMassFraction","silicateMassFraction","waterMassFraction","carbonMassFraction","hydrogenHeliumMassFraction"]
   :Object.keys(found.body.atmosphereComposition||{});
  if(!allowed.includes(field))throw new Error("That composition component is not editable.");
  if(!Number.isFinite(value)||value<0||value>100)throw new Error("Composition fractions must be between 0% and 100%.");
  found.body[target] ||= {};
  if(target==="composition"){
   found.body[target][field]=value/100;
  }else{
   const composition={...(found.body.atmosphereComposition||{})},remaining=1-value/100;
   const others=Object.keys(composition).filter(name=>name!==field);
   const otherTotal=others.reduce((sum,name)=>sum+Math.max(0,finite(composition[name])),0);
   if(otherTotal>0){
    for(const name of others)composition[name]=Math.max(0,finite(composition[name]))/otherTotal*remaining;
   }else if(remaining>0){
    const carrier=field==="nitrogen"?"oxygen":"nitrogen";
    if(!others.includes(carrier))composition[carrier]=remaining;
   }
   composition[field]=value/100;
   found.body.atmosphereComposition=composition;
   const totalPressure=atmosphereTotalPressure(found.body,found.kind);
   if(totalPressure!=null){
    const sum=Object.values(composition).reduce((total,fraction)=>total+Math.max(0,finite(fraction)),0);
    if(sum>0){
     const partials=Object.fromEntries(Object.entries(composition).map(([gas,fraction])=>[gas,Math.max(0,finite(fraction))/sum*totalPressure]));
     syncAtmospherePartialPressures(found.body,found.kind,partials);
    }else recomputeAtmosphereDerived(found.body,found.kind);
   }else recomputeAtmosphereDerived(found.body,found.kind);
  }
  return found.body;
 }
 if(key==="tidallyLocked"||key==="ringEmbedded"){
  if(found.kind!=="moon")throw new Error("This setting is only available for moons.");
  const enabled=rawValue===true||rawValue==="true"||rawValue===1;
  if(key==="tidallyLocked"){
   found.body.tidallyLocked=enabled;
   if(enabled&&finite(found.body.orbitalPeriodSeconds)>0)found.body.rotationPeriodHours=found.body.orbitalPeriodSeconds/3600;
  }else found.body.ringEmbedded=enabled;
  return found.body;
 }
 if(key==="iceCoveragePercent"){
  const value=Number(rawValue);
  if(!Number.isFinite(value)||value<0||value>100)throw new Error("Ice coverage must be between 0% and 100%.");
  found.body.iceCoverageFraction=value/100;return found.body;
 }
 if(key.startsWith("rings.")){
  if(found.kind!=="planet"||!found.body.rings)throw new Error("This planet has no ring system to edit.");
  const ringKey=key.slice(6),value=Number(rawValue),rings=found.body.rings;
  if(!Number.isFinite(value))throw new Error("Enter a finite numeric value.");
  if(ringKey==="innerRadiusKm"||ringKey==="outerRadiusKm"){
   if(value<=0)throw new Error("Ring radii must be greater than zero.");
   const inner=finite(rings.innerRadiusM,finite(rings.innerRadiusPlanetRadii)*found.body.radiusM);
   const outer=finite(rings.outerRadiusM,finite(rings.outerRadiusPlanetRadii)*found.body.radiusM);
   if(ringKey==="innerRadiusKm")rings.innerRadiusM=value*1000;
   else rings.outerRadiusM=value*1000;
   rings.innerRadiusPlanetRadii=finite(rings.innerRadiusM,inner)/found.body.radiusM;
   rings.outerRadiusPlanetRadii=finite(rings.outerRadiusM,outer)/found.body.radiusM;
  }else if(ringKey==="opticalDepth"){
   if(value<0||value>100)throw new Error("Optical depth must be between 0 and 100.");
   rings.opticalDepth=value;
  }else if(ringKey==="opacity"){
   if(value<0||value>1)throw new Error("Opacity must be between 0 and 1.");
   rings.opacity=value;
  }else if(ringKey==="tiltDeg"){
   if(value<0||value>180)throw new Error("Ring inclination must be between 0° and 180°.");
   rings.tiltDeg=value;
  }else if(/^albedo[RGB]$/.test(ringKey)){
   if(value<0||value>1)throw new Error("Albedo channels must be between 0 and 1.");
   const index={albedoR:0,albedoG:1,albedoB:2}[ringKey];
   rings.albedo ||= [.5,.5,.5];rings.albedo[index]=value;
  }else throw new Error("That ring property is not editable.");
  return rings;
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
  const kind=found.kind,partials=atmosphereGasPartialPressures(found.body,kind);
  if(partials&&Object.keys(partials).length){
   let total=Object.values(partials).reduce((sum,partial)=>sum+partial,0);
   if(!(total>0)){
    const composition=found.body.atmosphereComposition||{},fractionTotal=Object.values(composition).reduce((sum,fraction)=>sum+Math.max(0,finite(fraction)),0);
    if(fractionTotal>0){
     for(const gas of Object.keys(composition))partials[gas]=value*Math.max(0,finite(composition[gas]))/fractionTotal;
     total=value;
    }
   }
   if(total>0)for(const gas of Object.keys(partials))partials[gas]=partials[gas]/total*value;
   syncAtmospherePartialPressures(found.body,kind,partials);
  }else{
   if(found.kind==="moon"){found.body.atmospherePressureBar=value;found.body.surfacePressureBar=value;}
   else found.body.surfacePressureBar=value;
   recomputeAtmosphereDerived(found.body,kind);
  }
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
function criticalSTypeLimit(system,hostStar){
 const stars=system.stars||[],hierarchy=system.stellarHierarchy||{},levels=hierarchy.levels||[];
 const accessory=levels.find(level=>level.role==="accessory"&&level.companionStarId===hostStar.id);
 let limits=[];
 if(accessory){
  const innerMass=(accessory.innerStarIds||[]).reduce((sum,id)=>sum+Math.max(0,finite(stars.find(star=>star.id===id)?.massKg)),0);
  const separation=finite(accessory.semiMajorAxisAU),e=finite(accessory.eccentricity);
  if(innerMass>0&&separation>0)limits.push(criticalSTypeFit(hostStar.massKg,innerMass,separation,e));
 }else{
  const centralIds=hierarchy.centralStarIds||stars.slice(0,2).map(star=>star.id);
  const companion=stars.find(star=>star.id!==hostStar.id&&centralIds.includes(star.id));
  if(system.binary&&companion){
   limits.push(criticalSTypeFit(hostStar.massKg,companion.massKg,finite(system.binary.semiMajorAxisAU),finite(system.binary.eccentricity)));
  }
  const enclosing=levels.find(level=>level.role==="accessory"&&(level.innerStarIds||[]).includes(hostStar.id));
  if(enclosing&&centralIds.length===1&&finite(hierarchy.criticalOuterAU)>0)limits.push(finite(hierarchy.criticalOuterAU));
  else if(enclosing&&finite(hierarchy.criticalOuterAU)>0&&limits.length)limits.push(finite(hierarchy.criticalOuterAU));
 }
 return limits.length?Math.min(...limits.filter(value=>value>0)):0;
}
function criticalSTypeFit(hostMass,companionMass,separationAU,eccentricity){
 const mu=Math.max(0,finite(companionMass))/(Math.max(0,finite(hostMass))+Math.max(0,finite(companionMass)));
 const e=finite(eccentricity),factor=.464-.38*mu-.631*e+.586*mu*e+.15*e*e-.198*mu*e*e;
 return Math.max(.01,factor*finite(separationAU));
}
export function canAddPlanetAroundStar(system,starId){
 const star=(system?.stars||[]).find(item=>item.id===starId);
 if(!star||star.isBlackHole)return false;
 if((system.stars||[]).length===1)return true;
 const limit=criticalSTypeLimit(system,star);
 const inner=Math.max(.006,finite(star.radiusM)/AU*8,.025*Math.sqrt(Math.max(0,finite(star.luminositySolar))));
 return limit>inner*1.15;
}
function hasMutualHillClearance(inner,outer,centralMass){
 const halfGap=1.75*Math.cbrt((Math.max(0,finite(inner.massKg))+Math.max(0,finite(outer.massKg)))/(3*Math.max(1,centralMass)));
 const clearance=finite(outer.semiMajorAxisAU)*(1-finite(outer.eccentricity))-
  finite(inner.semiMajorAxisAU)*(1+finite(inner.eccentricity));
 const required=halfGap*(finite(inner.semiMajorAxisAU)+finite(outer.semiMajorAxisAU));
 return clearance+1e-10>=required;
}
export function createPlanet(system,contextId){
 let context;
 if(contextId==="__circumsystem__"){
  const hierarchical=Boolean(system.stellarHierarchy?.accessoryStarIds?.length);
  const template=hierarchical
   ?(system.planets||[]).find(item=>item.orbitingGroup==="system"&&item.orbitType==="P-type")
   :(system.planets||[]).find(item=>item.orbitType==="P-type"&&!item.hostStarId);
  const group=hierarchical?"system":"central";
  const innerLimit=hierarchical?finite(system.stellarHierarchy?.systemInnerStableAU):finite(system.binary?.circumbinaryCriticalAU);
  context={kind:"planet",body:template||{
   id:"__circumsystem-template__",classification:"Rocky",massKg:MEARTH,radiusM:REARTH,
   semiMajorAxisAU:Math.max(.25,innerLimit*1.5),
   semiMajorAxisM:Math.max(.25,innerLimit*1.5)*AU,
   eccentricity:.01,hostStarId:null,orbitingGroup:group,orbitType:"P-type",
   stabilityLimitAU:innerLimit,stabilityInnerLimitAU:innerLimit
  },parent:null};
 }else context=findSystemObject(system,contextId);
 if(!context||!["star","planet"].includes(context.kind))throw new Error("Select a star, planet, or circumsystem domain to choose where the new planet belongs.");
 if(context.kind==="star"&&!canAddPlanetAroundStar(system,context.body.id))throw new Error("There is no usable stable circumstellar zone around this star. Add a planet to the circumsystem instead.");
 const selectedStar=context.kind==="star"?context.body:(system.stars||[]).find(item=>item.id===context.body.hostStarId);
 if(selectedStar?.isBlackHole)throw new Error("Planet creation around a black hole is not supported by the current editor.");
 const isCircumsystem=contextId==="__circumsystem__";
 const hierarchical=Boolean(system.stellarHierarchy?.accessoryStarIds?.length);
 const hostStarId=isCircumsystem?null:context.kind==="planet"?(context.body.hostStarId||null):(system.stars.length===1?null:context.body.id);
 const accessoryStar=context.kind==="star"&&(system.stellarHierarchy?.accessoryStarIds||[]).includes(context.body.id);
 const orbitingGroup=isCircumsystem?(hierarchical?"system":"central"):context.kind==="planet"?(context.body.orbitingGroup||""):(accessoryStar?context.body.id:system.stellarHierarchy?"central":"");
 const orbitType=isCircumsystem?"P-type":context.kind==="planet"?(context.body.orbitType||"single-star"):(system.stars.length>1?"S-type":"single-star");
 const sameHost=(system.planets||[]).filter(item=>(item.hostStarId||"")===(hostStarId||""));
 const template=context.kind==="planet"?context.body:sameHost.find(item=>item.orbitingGroup===orbitingGroup)||sameHost[0]||(system.planets||[])[0]||{
  id:"__new-planet-template__",classification:"Rocky",massKg:MEARTH,radiusM:REARTH,
  meanDensityKgM3:5513,surfaceGravityMS2:9.81,semiMajorAxisAU:.25,semiMajorAxisM:.25*AU,
  orbitalPeriodSeconds:0,orbitalPeriodYears:0,eccentricity:.01,inclinationDeg:0,
  equilibriumTemperatureK:278.5,incidentFluxEarth:1,thermalRegime:"temperate",
  composition:{ironMassFraction:.32,silicateMassFraction:.58,waterMassFraction:.08,carbonMassFraction:.02,hydrogenHeliumMassFraction:0},
  surfaceRegime:"rocky",iceCoverageFraction:.08,atmosphereRegime:"secondary-atmosphere",
  atmosphereComposition:{nitrogen:.78,oxygen:.21,argon:.01},surfacePressureBar:1,
  hostStarId,orbitingGroup,orbitType,stabilityLimitAU:null,stabilityInnerLimitAU:0,moons:[],rings:null
 };
 const planet=copy(template);
 planet.id=idFor("planet-custom");
 planet.name="Custom Planet "+((system.planets||[]).filter(item=>/^Custom Planet /.test(item.name||"")).length+1);
 planet.classification="Rocky";planet.isDwarfPlanet=false;planet.isHabitableCandidate=false;planet.isHabitableMoonHost=false;
 planet.habitabilityClass=null;planet.moons=[];planet.rings=null;planet.mutualBinary=null;planet.trojanOrbit=null;
 delete planet.dwarfPairId;delete planet.surfacePalette;delete planet.analogue;delete planet.isHabitableMoonHost;
 planet.massKg=MEARTH;planet.radiusM=REARTH;planet.eccentricity=.01;planet.inclinationDeg=.5;
 planet.axialTiltDeg=23.4;planet.rotationPeriodHours=24;planet.hostStarId=hostStarId;
 planet.orbitingGroup=orbitingGroup;planet.orbitType=orbitType;
 planet.composition={ironMassFraction:.32,silicateMassFraction:.58,waterMassFraction:.08,carbonMassFraction:.02,hydrogenHeliumMassFraction:0};
 planet.atmosphereRegime="secondary-atmosphere";planet.atmosphereComposition={nitrogen:.78,oxygen:.21,argon:.01};
 planet.surfacePressureBar=1;planet.surfaceRegime="rocky";planet.iceCoverageFraction=.08;
 planet.conservativeHabitableZone=false;planet.subsurfaceOceanPossible=false;
 const luminosity=selectedStar?Math.max(.0001,finite(selectedStar.luminositySolar,1)):luminosityFor(system,template);
 const centralMass=selectedStar?Math.max(1,finite(selectedStar.massKg)):centralMassFor(system,template);
 const stableLimit=isCircumsystem?finite(context.body.stabilityLimitAU,finite(system.binary?.circumbinaryCriticalAU)):context.kind==="planet"?finite(context.body.stabilityLimitAU,0):system.stars.length>1?criticalSTypeLimit(system,selectedStar):0;
 const domain=(system.planets||[]).filter(item=>objectDomainMatches(item,planet)).sort((a,b)=>finite(a.semiMajorAxisAU)-finite(b.semiMajorAxisAU));
 const innerBoundary=orbitType==="P-type"
  ?Math.max(finite(template.stabilityInnerLimitAU),finite(template.stabilityLimitAU)*1.18,.006)
  :Math.max(.006,finite(selectedStar?.radiusM)/AU*8,.025*Math.sqrt(Math.max(luminosity,0)));
 const upperBoundary=orbitType==="S-type"?stableLimit:finite(template.stabilityOuterLimitAU,0);
 const maxStableAxis=upperBoundary>0?upperBoundary/(1+planet.eccentricity)*.985:Infinity;
 const fits=axis=>axis>=innerBoundary&&axis<=maxStableAxis;
 let axis=0;
 if(domain.length){
  const outermost=domain[domain.length-1],lastAxis=finite(outermost.semiMajorAxisAU);
  const halfGap=1.75*Math.cbrt((Math.max(0,finite(outermost.massKg))+planet.massKg)/(3*Math.max(1,centralMass)));
  const required=lastAxis*(1+finite(outermost.eccentricity)+halfGap)/(1-planet.eccentricity-halfGap);
  const outerCandidate=Math.max(lastAxis*1.12,required*1.001);
  if(fits(outerCandidate))axis=outerCandidate;
  if(!axis){
   const boundaries=[innerBoundary,...domain.map(item=>finite(item.semiMajorAxisAU))];
   for(let i=0;i<boundaries.length;i++){
    const low=boundaries[i],high=i<domain.length?boundaries[i+1]:Infinity;
    const candidate=Number.isFinite(high)?Math.sqrt(Math.max(low,1e-9)*high):0;
    if(!(candidate>low&&fits(candidate)))continue;
    const inner=i>0?domain[i-1]:null,outer=i<domain.length?domain[i]:null;
    const probe={...planet,semiMajorAxisAU:candidate};
    if((!inner||hasMutualHillClearance(inner,probe,centralMass))&&(!outer||hasMutualHillClearance(probe,outer,centralMass))){axis=candidate;break;}
   }
  }
  if(!axis)axis=outerCandidate;
 }else{
  const preferred=stableLimit>0?stableLimit*.48:Math.max(.25,Math.sqrt(Math.max(luminosity,.0001)));
  axis=Math.max(innerBoundary*1.12,Math.min(preferred,maxStableAxis));
 }
 if(!(axis>0&&Number.isFinite(axis)))throw new Error("A usable initial orbital distance could not be chosen.");
 planet.semiMajorAxisAU=axis;planet.semiMajorAxisM=axis*AU;
 planet.stabilityLimitAU=stableLimit||null;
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
export function createRingSystem(system,parentId){
 const parent=findSystemObject(system,parentId);
 if(!parent||parent.kind!=="planet")throw new Error("Select a planet before adding a ring system.");
 if(parent.body.rings)throw new Error("This planet already has a ring system.");
 const radius=Math.max(1,finite(parent.body.radiusM));
 const innerRadiusM=radius*1.35,outerRadiusM=radius*2.8;
 parent.body.rings={
  type:"custom planetary ring system",composition:"ice and rocky dust",
  innerRadiusM,outerRadiusM,innerRadiusPlanetRadii:innerRadiusM/radius,
  outerRadiusPlanetRadii:outerRadiusM/radius,opticalDepth:.22,opacity:.65,
  albedo:[.58,.55,.48],tiltDeg:finite(parent.body.axialTiltDeg),nodeDeg:finite(parent.body.axialTiltAzimuthDeg)
 };
 return parent.body.rings;
}
export function removeRingSystem(system,parentId){
 const parent=findSystemObject(system,parentId);
 if(!parent||parent.kind!=="planet"||!parent.body.rings)return false;
 parent.body.rings=null;return true;
}
export function removeObject(system,id){
 const found=findSystemObject(system,id);
 if(!found||found.kind==="star")throw new Error("Stars cannot be removed from the current editor.");
 if(found.kind==="moon"){
  found.parent.moons=(found.parent.moons||[]).filter(item=>item.id!==id);
  if(system.habitableExomoon?.moonId===id)delete system.habitableExomoon;
  return[id];
 }
 const pairId=found.body.mutualBinary?.id||found.body.dwarfPairId;
 const partners=pairId?(system.planets||[]).filter(item=>item.id!==id&&(item.mutualBinary?.id===pairId||item.dwarfPairId===pairId)):[];
 const removedBodies=[found.body,...partners];
 const removed=removedBodies.flatMap(body=>[body.id,...(body.moons||[]).map(moon=>moon.id)]);
 system.planets=(system.planets||[]).filter(item=>!removed.includes(item.id));
 for(const groups of Object.values(system.stellarHierarchy?.planetaryGroups||{})){
  for(let i=groups.length-1;i>=0;i--)if(removed.includes(groups[i]))groups.splice(i,1);
 }
 if(system.dwarfPlanetBinary?.bodyIds?.some(item=>removed.includes(item)))delete system.dwarfPlanetBinary;
 if(system.habitableExomoon?.parentPlanetId&&removed.includes(system.habitableExomoon.parentPlanetId))delete system.habitableExomoon;
 if(system.habitableExomoon?.moonId&&removed.includes(system.habitableExomoon.moonId))delete system.habitableExomoon;
 system.actualBodyCount=system.planets.length;
 return removed;
}
function stellarBarycentricExcursionAU(system,starId){
 const stars=system.stars||[],byId=new Map(stars.map(star=>[star.id,star]));
 const levels=Array.isArray(system.stellarHierarchy?.levels)?system.stellarHierarchy.levels:[];
 if(levels.length){
  let excursion=0;
  for(const level of levels){
   const inner=(level.innerStarIds||[]).map(id=>byId.get(id)).filter(Boolean);
   const companion=byId.get(level.companionStarId);
   if(!companion||!inner.length)continue;
   const innerMass=inner.reduce((sum,star)=>sum+Math.max(0,finite(star.massKg)),0);
   const companionMass=Math.max(0,finite(companion.massKg)),total=innerMass+companionMass;
   if(!(total>0))continue;
   const fraction=inner.some(star=>star.id===starId)
    ?companionMass/total
    :companion.id===starId?innerMass/total:0;
   excursion+=Math.max(0,finite(level.semiMajorAxisAU))*fraction;
  }
  return excursion;
 }
 if(system.binary&&stars.length>=2){
  const total=Math.max(1,finite(stars[0].massKg)+finite(stars[1].massKg));
  if(stars[0].id===starId)return finite(system.binary.semiMajorAxisAU)*finite(stars[1].massKg)/total;
  if(stars[1].id===starId)return finite(system.binary.semiMajorAxisAU)*finite(stars[0].massKg)/total;
 }
 return 0;
}
function addIssue(issues,objectId,property,severity,message,category="stability"){
 issues.push({objectId,property,severity,message,category});
}
function centralMassForDomain(system,planet){
 return centralMassFor(system,planet);
}
export function assessSurfaceHabitability(body,parent=null){
 if(!body)return{habitable:false,properties:{},criteria:{},reasons:["No body selected."]};
 const isMoon=Boolean(parent);
 const classification=String(body.classification||"");
 const excluded=/gas giant|ice giant|mini-neptune|super-puff|hycean|lava world/i.test(classification);
 const recognizedSolid=isMoon||/rocky|ocean world|super-earth|carbon-rich|stripped core|icy super-earth|ice world/i.test(classification);
 const solidSurface=recognizedSolid&&!excluded&&!body.isDwarfPlanet&&body.surfaceRegime!=="deep-atmosphere"&&body.surfaceRegime!=="global-ocean-under-hydrogen"&&body.surfaceRegime!=="molten-rock";
 const massEarth=finite(body.massEarth,finite(body.massKg)/MEARTH);
 const radiusEarth=finite(body.radiusEarth,finite(body.radiusM)/REARTH);
 const density=finite(body.meanDensityKgM3,NaN);
 const gravity=finite(body.surfaceGravityMS2,NaN);
 const temperature=isMoon?finite(body.surfaceTemperatureK,finite(body.equilibriumTemperatureK,NaN)):finite(body.equilibriumTemperatureK,NaN);
 const flux=finite(body.incidentFluxEarth,NaN);
 const composition=body.composition&&typeof body.composition==="object"?body.composition:null;
 const atmosphere=body.atmosphereComposition&&typeof body.atmosphereComposition==="object"?body.atmosphereComposition:null;
 const water=finite(composition?.waterMassFraction,NaN);
 const iron=finite(composition?.ironMassFraction,NaN);
 const silicate=finite(composition?.silicateMassFraction,NaN);
 const carbon=finite(composition?.carbonMassFraction,NaN);
 const bulkHydrogenHelium=finite(composition?.hydrogenHeliumMassFraction,NaN);
 const bulkTotal=composition?Object.values(composition).reduce((sum,value)=>sum+Math.max(0,finite(value)),0):NaN;
 const rawPressure=body.surfacePressureBar==null?body.atmospherePressureBar:body.surfacePressureBar;
 const pressure=Number.isFinite(Number(rawPressure))?Number(rawPressure):NaN;
 const gasPartial=(gas,stored)=>{
  if(body[stored]!=null&&Number.isFinite(Number(body[stored])))return Number(body[stored]);
  return Number.isFinite(pressure)?finite(atmosphere?.[gas])*pressure:NaN;
 };
 const oxygenPartial=gasPartial("oxygen","oxygenPartialPressureBar");
 const nitrogenPartial=gasPartial("nitrogen","nitrogenPartialPressureBar");
 const oxygenFraction=finite(atmosphere?.oxygen,NaN);
 const nitrogenFraction=finite(atmosphere?.nitrogen,NaN);
 const argonFraction=finite(atmosphere?.argon,NaN);
 const co2Fraction=finite(atmosphere?.carbonDioxide,NaN);
 const atmosphericHydrogenHelium=finite(atmosphere?.hydrogen)+finite(atmosphere?.helium);
 const atmosphereTotal=atmosphere?Object.values(atmosphere).reduce((sum,value)=>sum+Math.max(0,finite(value)),0):NaN;
 const liquidSurfaceType=isMoon||["rocky","global-ocean"].includes(String(body.surfaceRegime||"").toLowerCase());
 const iceCoverage=finite(body.iceCoverageFraction,0);
 const massSuitable=massEarth>=.8&&massEarth<=1.1;
 const radiusSuitable=radiusEarth>=.85&&radiusEarth<=1.15;
 const densitySuitable=density>=3000&&density<=7500;
 const gravitySuitable=gravity>=6.5&&gravity<=13;
 const fluxSuitable=isMoon||(flux>=.53&&flux<=1.1);
 const temperatureSuitable=temperature>=(isMoon?240:235)&&temperature<=(isMoon?320:330);
 const waterSuitable=water>=.005&&water<=.70;
 const iceSuitable=iceCoverage<=.80;
 const surfaceWaterSuitable=solidSurface&&liquidSurfaceType&&waterSuitable&&iceSuitable&&temperatureSuitable;
 const bulkCompositionSuitable=Boolean(composition)&&iron>=.05&&iron<=.50&&silicate>=.15&&silicate<=.90&&waterSuitable&&carbon>=0&&carbon<=.15&&bulkHydrogenHelium>=0&&bulkHydrogenHelium<=.02&&Math.abs(bulkTotal-1)<=.01;
 const pressureSuitable=pressure>=.7&&pressure<=1.5;
 const oxygenSuitable=oxygenPartial>=.15*1.01325&&oxygenPartial<=.40*1.01325;
 const nitrogenSuitable=nitrogenPartial>=.25&&nitrogenPartial<=3;
 const atmosphereMixSuitable=Boolean(atmosphere)&&Math.abs(atmosphereTotal-1)<=.01;
 const atmosphereEnvelopeSuitable=atmosphericHydrogenHelium<=.05;
 const carbonDioxideSuitable=!Number.isFinite(co2Fraction)||co2Fraction<=.02;
 const criteria={
  solidSurface:Boolean(solidSurface),
  mass:Boolean(massSuitable),
  radius:Boolean(radiusSuitable),
  density:Boolean(densitySuitable),
  gravity:Boolean(gravitySuitable),
  stellarFlux:Boolean(fluxSuitable),
  surfaceTemperature:Boolean(temperatureSuitable),
  surfaceLiquidWater:Boolean(surfaceWaterSuitable),
  bulkComposition:Boolean(bulkCompositionSuitable),
  surfacePressure:Boolean(pressureSuitable),
  oxygenPartialPressure:Boolean(oxygenSuitable),
  nitrogenPartialPressure:Boolean(nitrogenSuitable),
  atmosphereMixture:Boolean(atmosphereMixSuitable),
  atmosphereNotHydrogenDominated:Boolean(atmosphereEnvelopeSuitable),
  carbonDioxide:Boolean(carbonDioxideSuitable)
 };
 const properties={};
 const mark=(key,good,applicable=true,reason="")=>{
  properties[key]={status:applicable&&good?"suitable":"neutral",suitable:Boolean(applicable&&good),applicable:Boolean(applicable),reason:reason||""};
 };
 const physicalApplicable=solidSurface;
 const atmosphereApplicable=solidSurface&&Boolean(atmosphere);
 mark("surfaceHabitability",Object.values(criteria).every(Boolean),true,Object.entries(criteria).filter(([,good])=>!good).map(([key])=>key).join(", "));
 mark("massEarth",massSuitable,physicalApplicable,"Mass must be 0.8–1.1 Earth masses.");
 mark("radiusEarth",radiusSuitable,physicalApplicable,"Radius must be 0.85–1.15 Earth radii.");
 mark("meanDensityKgM3",densitySuitable,physicalApplicable,"Mean density must be 3,000–7,500 kg/m³.");
 mark("surfaceGravityMS2",gravitySuitable,physicalApplicable,"Surface gravity must be 6.5–13 m/s².");
 mark(isMoon?"surfaceTemperatureK":"equilibriumTemperatureK",temperatureSuitable,physicalApplicable,isMoon?"Estimated moon surface temperature must be 240–320 K.":"Estimated planetary equilibrium temperature must be 235–330 K.");
 mark("incidentFluxEarth",fluxSuitable,!isMoon&&Number.isFinite(flux),"Incident stellar flux must be 0.53–1.1 Earth flux.");
 mark("surfaceRegime",surfaceWaterSuitable,physicalApplicable,"A non-frozen rocky or surface-ocean regime with accessible liquid water is required.");
 mark("iceCoveragePercent",iceSuitable,physicalApplicable,"Ice coverage above 80% is treated as a global ice-covered surface.");
 mark("composition.ironMassFractionPercent",iron>=.05&&iron<=.50,physicalApplicable&&Boolean(composition),"Iron fraction should be 5–50% of bulk mass.");
 mark("composition.silicateMassFractionPercent",silicate>=.15&&silicate<=.90,physicalApplicable&&Boolean(composition),"Silicate fraction should be 15–90% of bulk mass.");
 mark("composition.waterMassFractionPercent",waterSuitable,physicalApplicable&&Boolean(composition),"Bulk water fraction should be 0.5–70% to provide a surface-water inventory.");
 mark("composition.carbonMassFractionPercent",carbon>=0&&carbon<=.15,physicalApplicable&&Boolean(composition),"Carbon-rich bulk fractions above 15% are outside this Earth-like composition screen.");
 mark("composition.hydrogenHeliumMassFractionPercent",bulkHydrogenHelium>=0&&bulkHydrogenHelium<=.02,physicalApplicable&&Boolean(composition),"A substantial primordial hydrogen/helium envelope is not Earth-like.");
 mark("surfacePressureBar",pressureSuitable,atmosphereApplicable&&Number.isFinite(pressure),"Surface pressure should be 0.7–1.5 bar.");
 mark("oxygenPartialPressureBar",oxygenSuitable,atmosphereApplicable&&Number.isFinite(oxygenPartial),"Oxygen partial pressure should be 0.15–0.40 bar.");
 mark("nitrogenPartialPressureBar",nitrogenSuitable,atmosphereApplicable&&Number.isFinite(nitrogenPartial),"Nitrogen partial pressure should be 0.25–3 bar.");
 mark("atmosphereBreathable",oxygenSuitable&&nitrogenSuitable&&pressureSuitable&&atmosphereMixSuitable&&atmosphereEnvelopeSuitable,atmosphereApplicable,"The surface atmosphere must have suitable total pressure and oxygen/nitrogen partial pressures.");
 mark("atmosphereComposition.oxygenPercent",oxygenSuitable,atmosphereApplicable&&Number.isFinite(oxygenFraction),"Oxygen partial pressure should be 0.15–0.40 bar.");
 mark("atmosphereComposition.nitrogenPercent",nitrogenSuitable,atmosphereApplicable&&Number.isFinite(nitrogenFraction),"Nitrogen partial pressure should be 0.25–3 bar.");
 mark("atmosphereComposition.argonPercent",argonFraction>=0&&argonFraction<=.04,atmosphereApplicable&&Number.isFinite(argonFraction),"Argon fraction should be no more than 4%.");
 mark("atmosphereComposition.carbonDioxidePercent",carbonDioxideSuitable,atmosphereApplicable&&Number.isFinite(co2Fraction),"CO₂ above 2% is outside this Earth-like atmosphere screen.");
 mark("atmosphereComposition.hydrogenPercent",atmosphereEnvelopeSuitable,atmosphereApplicable&&Number.isFinite(Number(atmosphere?.hydrogen)),"Combined atmospheric hydrogen and helium should remain at or below 5%.");
 mark("atmosphereComposition.heliumPercent",atmosphereEnvelopeSuitable,atmosphereApplicable&&Number.isFinite(Number(atmosphere?.helium)),"Combined atmospheric hydrogen and helium should remain at or below 5%.");
 const reasons=[];
 const add=(good,message)=>{if(!good)reasons.push(message);};
 add(criteria.solidSurface,"The body needs a solid, non-giant surface.");
 add(criteria.mass,"Mass is outside 0.8–1.1 M⊕.");
 add(criteria.radius,"Radius is outside 0.85–1.15 R⊕.");
 add(criteria.density,"Mean density is outside 3,000–7,500 kg/m³.");
 add(criteria.gravity,"Surface gravity is outside 6.5–13 m/s².");
 if(!isMoon)add(criteria.stellarFlux,"Incident stellar flux is outside 0.53–1.1 Earth flux.");
 add(criteria.surfaceTemperature,"Estimated surface/equilibrium temperature is outside the temperate screening range.");
 add(criteria.surfaceLiquidWater,"The surface does not have a suitable accessible liquid-water regime.");
 add(criteria.bulkComposition,"Bulk composition is outside the Earth-like rocky/water-bearing screening range.");
 add(criteria.surfacePressure,"Surface pressure is outside 0.7–1.5 bar.");
 add(criteria.oxygenPartialPressure,"Oxygen partial pressure is outside 0.15–0.40 bar.");
 add(criteria.nitrogenPartialPressure,"Nitrogen partial pressure is outside 0.25–3 bar.");
 add(criteria.atmosphereMixture,"Atmospheric gas fractions are missing or do not total approximately 100%.");
 add(criteria.atmosphereNotHydrogenDominated,"The atmosphere is hydrogen/helium dominated.");
 add(criteria.carbonDioxide,"CO₂ exceeds 2% of the atmosphere.");
 return{habitable:Object.values(criteria).every(Boolean),criteria,properties,reasons,isMoon};
}

export function validateSystem(system){
 const issues=[];
 if(!system)return issues;
 const planets=system.planets||[];
 for(const planet of planets){
  const a=finite(planet.semiMajorAxisM,finite(planet.semiMajorAxisAU)*AU),e=finite(planet.eccentricity);
  if(!(a>0))addIssue(issues,planet.id,"semiMajorAxisAU","error","The planet's orbital distance must be greater than zero.");
  if(e<0||e>=1)addIssue(issues,planet.id,"eccentricity","error","Eccentricity "+e.toFixed(3)+" does not describe a bound elliptical orbit.");
  const stellarHosts=planet.hostStarId
   ?(system.stars||[]).filter(star=>star.id===planet.hostStarId&&!star.isBlackHole)
   :planet.orbitType==="P-type"||(system.stars||[]).length===1
    ?(system.stars||[]).filter(star=>!star.isBlackHole)
    :[];
  const periapsisAU=finite(planet.semiMajorAxisAU)*(1-e);
  const planetDensity=Math.max(100,finite(planet.meanDensityKgM3,5500));
  for(const hostStar of stellarHosts){
   const stellarDensity=hostStar.massKg/((4/3)*Math.PI*Math.max(1,hostStar.radiusM)**3);
   const rocheLimitM=2.44*hostStar.radiusM*Math.cbrt(stellarDensity/planetDensity);
   const physicalClearanceM=hostStar.radiusM+Math.max(0,finite(planet.radiusM));
   const requiredClearanceM=Math.max(rocheLimitM,physicalClearanceM);
   const barycentricExcursionAU=planet.hostStarId?0:stellarBarycentricExcursionAU(system,hostStar.id);
   const minimumSeparationM=Math.max(0,periapsisAU-barycentricExcursionAU)*AU;
   if(minimumSeparationM<requiredClearanceM){
    addIssue(issues,planet.id,"semiMajorAxisAU","error","Planet periapsis can approach "+hostStar.name+" to "+(minimumSeparationM/AU).toExponential(3)+" AU, inside the estimated stellar Roche / physical-clearance distance of "+(requiredClearanceM/AU).toExponential(3)+" AU.");
   }else if(minimumSeparationM<requiredClearanceM*1.1){
    addIssue(issues,planet.id,"semiMajorAxisAU","warning","Planet periapsis is within 10% of "+hostStar.name+"'s estimated stellar Roche / physical-clearance distance ("+(minimumSeparationM/AU).toExponential(3)+" AU versus "+(requiredClearanceM/AU).toExponential(3)+" AU).");
   }
  }
  if(planet.orbitType==="S-type"&&finite(planet.stabilityLimitAU)>0&&finite(planet.semiMajorAxisAU)*(1+e)>finite(planet.stabilityLimitAU)){
   addIssue(issues,planet.id,"semiMajorAxisAU","error","The planet's apoapsis exceeds the estimated S-type stability boundary ("+(finite(planet.semiMajorAxisAU)*(1+e)).toFixed(3)+" AU apoapsis; "+finite(planet.stabilityLimitAU).toFixed(3)+" AU limit).");
  }
  const centralPType=planet.orbitingGroup==="central"||(!planet.orbitingGroup&&system.binary&&!system.stellarHierarchy?.accessoryStarIds?.length);
  const pTypeInnerLimit=planet.orbitType==="P-type"
   ?(planet.orbitingGroup==="system"?finite(planet.stabilityLimitAU):centralPType&&system.binary?finite(system.binary.circumbinaryCriticalAU):0)
   :0;
  if(pTypeInnerLimit>0&&finite(planet.semiMajorAxisAU)*(1-e)<pTypeInnerLimit){
   addIssue(issues,planet.id,"semiMajorAxisAU","error","The planet's periapsis enters the estimated P-type inner stability boundary ("+(finite(planet.semiMajorAxisAU)*(1-e)).toFixed(3)+" AU periapsis; "+pTypeInnerLimit.toFixed(3)+" AU inner limit).");
  }
  const outerLimit=finite(planet.stabilityOuterLimitAU);
  if(outerLimit>0&&finite(planet.semiMajorAxisAU)*(1+e)>outerLimit){
   addIssue(issues,planet.id,"semiMajorAxisAU","error","The planet's apoapsis exceeds the estimated outer stability boundary ("+(finite(planet.semiMajorAxisAU)*(1+e)).toFixed(3)+" AU apoapsis; "+outerLimit.toFixed(3)+" AU limit).");
  }
  if(e>.45)addIssue(issues,planet.id,"eccentricity","warning","This is a highly eccentric planetary orbit (e = "+e.toFixed(3)+"). The simple stability screening does not establish long-term stability.");
  if(planet.rings){
   const rings=planet.rings,inner=finite(rings.innerRadiusM,finite(rings.innerRadiusPlanetRadii)*finite(planet.radiusM)),outer=finite(rings.outerRadiusM,finite(rings.outerRadiusPlanetRadii)*finite(planet.radiusM));
   if(inner<=finite(planet.radiusM)){
    addIssue(issues,planet.id,"rings.innerRadiusKm","error","The ring's inner edge is at or below the planet's physical surface ("+(inner/1000).toFixed(0)+" km; planet radius "+(finite(planet.radiusM)/1000).toFixed(0)+" km).");
   }
   if(outer<=inner){
    addIssue(issues,planet.id,"rings.outerRadiusKm","error","The ring's outer edge must be farther from the planet than its inner edge.");
   }
  }
  for(const [compositionName,composition] of [["composition",planet.composition],["atmosphereComposition",planet.atmosphereComposition]]){
   if(!composition||typeof composition!=="object")continue;
   const values=Object.entries(composition).filter(([,fraction])=>Number.isFinite(Number(fraction))).map(([,fraction])=>Math.max(0,Number(fraction)));
   const total=values.reduce((sum,value)=>sum+value,0);
   if(values.length&&Math.abs(total-1)>.005){
    const targetName=compositionName==="composition"?"bulk composition":"atmospheric gas";
    const message="The "+targetName+" fractions currently total "+(total*100).toFixed(1)+"%; the mixture should total 100%.";
    for(const field of Object.keys(composition))addIssue(issues,planet.id,compositionName+"."+field+"Percent","error",message,"validation");
   }
  }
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
   if(moon.ringEmbedded&&!planet.rings)addIssue(issues,moon.id,"ringEmbedded","warning","This moon is marked as embedded in rings, but its parent planet has no ring system.","validation");
   if(moonE>.45)addIssue(issues,moon.id,"eccentricity","warning","This is a highly eccentric moon orbit (e = "+moonE.toFixed(3)+"). Regular moons are usually much less eccentric.");
  }
  // Adjacent satellites around the same planet (or mutual-binary barycentre)
  // are compared using radial clearance in mutual Hill radii. The generator
  // deliberately targets 4.05 R_H,m, above the 2√3 two-body Hill boundary.
  for(const aroundPair of [false,true]){
   const satellites=(planet.moons||[])
    .filter(moon=>Boolean(moon.orbitAroundMutualPair)===aroundPair&&finite(moon.semiMajorAxisM)>0)
    .slice().sort((a,b)=>finite(a.semiMajorAxisM)-finite(b.semiMajorAxisM));
   const satelliteCentralMass=Math.max(1,finite(planet.massKg)+(aroundPair?Math.max(0,finite(planet.mutualBinary?.partnerMassKg)):0));
   for(let i=1;i<satellites.length;i++){
    const inner=satellites[i-1],outer=satellites[i];
    const a1=finite(inner.semiMajorAxisM),a2=finite(outer.semiMajorAxisM);
    const e1=finite(inner.eccentricity),e2=finite(outer.eccentricity);
    const mutualHill=((a1+a2)*.5)*Math.cbrt((Math.max(0,finite(inner.massKg))+Math.max(0,finite(outer.massKg)))/(3*satelliteCentralMass));
    const radialClearance=a2*(1-e2)-a1*(1+e1);
    const separation=mutualHill>0?radialClearance/mutualHill:-Infinity;
    const critical=2*Math.sqrt(3),generatorTarget=4.05;
    if(separation<critical){
     const message="Adjacent moon orbits have "+separation.toFixed(2)+" mutual Hill radii of radial clearance; this is below the ≈3.46 two-body Hill-stability boundary.";
     addIssue(issues,inner.id,"semiMajorAxisKm","error",message);
     addIssue(issues,outer.id,"semiMajorAxisKm","error",message);
    }else if(separation<generatorTarget-1e-6){
     const message="Adjacent moon orbits have "+separation.toFixed(2)+" mutual Hill radii of radial clearance, below the generator's 4.05-radius screening buffer.";
     addIssue(issues,inner.id,"semiMajorAxisKm","warning",message);
     addIssue(issues,outer.id,"semiMajorAxisKm","warning",message);
    }
   }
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
   const critical=2*Math.sqrt(3);
   const longTermTarget=entries.length>2?8:3.5;
   if(ratio<critical-1e-6){
    const message="Adjacent planetary orbits have "+ratio.toFixed(2)+" mutual Hill radii of radial clearance; this is below the ≈3.46 two-body Hill-stability boundary.";
    for(const body of [...inner.members,...outer.members])addIssue(issues,body.id,"semiMajorAxisAU","error",message);
   }else if(ratio<longTermTarget-1e-6){
    const message=entries.length>2
     ?"Adjacent planetary orbits have "+ratio.toFixed(2)+" mutual Hill radii of radial clearance; multi-planet systems often need wider spacing (roughly 8–10 R_H,m) for long-term stability."
     :"Adjacent planetary orbits have "+ratio.toFixed(2)+" mutual Hill radii of radial clearance, very close to the two-body Hill-stability boundary.";
    for(const body of [...inner.members,...outer.members])addIssue(issues,body.id,"semiMajorAxisAU","warning",message);
   }
  }
 }
 return issues;
}
