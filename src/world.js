/* Seeded astronomy initial conditions. Stored physical quantities use SI units. */
(function(){
"use strict";
const C=Object.freeze({G:6.67430e-11,AU:149597870700,YEAR:31557600,MSUN:1.98847e30,RSUN:6.957e8,LSUN:3.828e26,MEARTH:5.9722e24,REARTH:6371000});
const STARS={"black-hole":{name:"Stellar-mass black hole",spectral:"Black hole",mass:8,radius:0.00003397,luminosity:0,temp:0},hypergiant:{name:"Very massive O-type supergiant",spectral:"O2 Ia",mass:80,radius:24,luminosity:1200000,temp:50000},O:{name:"O-type massive main sequence",spectral:"O5 V",mass:25,radius:9,luminosity:80000,temp:41000},A:{name:"A-type main sequence",spectral:"A0 V",mass:2.5,radius:1.8,luminosity:25.0,temp:9700},G:{name:"G-type main sequence",spectral:"G2 V",mass:1,radius:1,luminosity:1,temp:5772},K:{name:"K-type main sequence",spectral:"K2 V",mass:.78,radius:.8,luminosity:.35,temp:4920},M:{name:"M-type main sequence",spectral:"M3 V",mass:.35,radius:.36,luminosity:.015,temp:3400}};
function hashSeed(text){let h=2166136261;for(const ch of String(text)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function randomFrom(seed){let s=hashSeed(seed);return()=>{s+=0x6D2B79F5;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function between(r,a,b){return a+(b-a)*r();}
function triangular(r,min,mode,max){const q=r(),split=(mode-min)/(max-min);return q<split?min+Math.sqrt(q*(max-min)*(mode-min)):max-Math.sqrt((1-q)*(max-min)*(max-mode));}
function habitableRockyMass(r){return triangular(r,.8,1,1.1);}
function habitableRockyRadius(massEarth,r){return massEarth**.27*triangular(r,.97,1,1.03);}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function round(n,p=7){const f=10**p;return Math.round(n*f)/f;}
function weightedStarType(r){const q=r();return q<.36?"G":q<.68?"K":q<.94?"M":"A";}
function makeStar(type,r,massOverride){
 const resolved=type==="random"?weightedStarType(r):type,m=STARS[resolved]||STARS.G,mass=resolved==="black-hole"?clamp(Number.isFinite(Number(massOverride))?Number(massOverride):m.mass,3,120):m.mass*between(r,.99,1.01),radius=resolved==="black-hole"?mass*0.000004246:m.radius*between(r,.99,1.01),lum=m.luminosity*between(r,.97,1.03);
 return{id:"star-01",name:resolved==="black-hole"?"Central black hole":"Primary",type:resolved,isBlackHole:resolved==="black-hole",stellarClass:m.name,spectralType:m.spectral,massSolar:round(mass,8),massKg:mass*C.MSUN,radiusSolar:round(radius,8),radiusM:radius*C.RSUN,luminositySolar:round(lum,8),luminosityW:lum*C.LSUN,effectiveTemperatureK:resolved==="black-hole"?0:Math.round(m.temp*between(r,.995,1.005))};
}
function makeBrownDwarf(r){
 const massSolar=between(r,.013,.075),radiusSolar=between(r,.082,.105),temperature=between(r,450,1900),luminositySolar=between(r,.000015,.00055);
 return{id:"star-02",name:"Brown dwarf companion",type:"brown-dwarf",isBrownDwarf:true,stellarClass:"Brown dwarf",spectralType:temperature<750?"T-type":temperature<1300?"L/T transition":"L-type",massSolar:round(massSolar,8),massKg:massSolar*C.MSUN,radiusSolar:round(radiusSolar,8),radiusM:radiusSolar*C.RSUN,luminositySolar:round(luminositySolar,9),luminosityW:luminositySolar*C.LSUN,effectiveTemperatureK:Math.round(temperature)};
}
function sizeFor(kind,r){
 let mass,radius;
 if(kind==="Rocky"){mass=between(r,.25,1.8);radius=mass**.27;}
 else if(kind==="Super-Earth"){mass=between(r,1.8,5.5);radius=mass**.27*between(r,1.02,1.12);}
 else if(kind==="Ice world"){mass=between(r,.25,1.7);radius=mass**.27*between(r,1.04,1.14);}
 else if(kind==="Ocean world"){mass=between(r,.8,4.5);radius=mass**.27*between(r,1.08,1.22);}
 else if(kind==="Icy super-Earth"){mass=between(r,1.8,6.5);radius=mass**.27*between(r,1.10,1.22);}
 else if(kind==="Hycean world"){mass=between(r,2.2,8);radius=between(r,1.65,2.6);}
 else if(kind==="Carbon-rich rocky planet"){mass=between(r,.5,4);radius=mass**.27*between(r,.94,1.03);}
 else if(kind==="Lava world"){mass=between(r,.5,5.5);radius=mass**.27*between(r,.98,1.05);}
 else if(kind==="Super-puff"){mass=between(r,2.2,8);radius=between(r,4,6.5);}
 else if(kind==="Stripped core"){mass=between(r,1,8);radius=mass**.27*between(r,.94,1.02);}
 else if(kind==="Mini-Neptune"){mass=between(r,5.5,12);radius=between(r,2,3.7);}
 else if(kind==="Gas giant"){mass=between(r,55,300);radius=between(r,8,12);}
 else{mass=between(r,12,45);radius=between(r,3.3,5.2);}
 return{massEarth:mass,radiusEarth:radius};
}
function choosePlanetKind(position,axis,star,temperature,r){
 const progress=position.value/Math.max(1,position.total-1);
 const snowLine=2.7*Math.sqrt(star.luminositySolar);
 if(temperature>1000){const hotRoll=r();if(hotRoll<.045)return "Gas giant";if(hotRoll<.265)return "Lava world";if(temperature>1600&&hotRoll<.40)return "Lava world";}
 if(axis>=snowLine){
  const q=r();
  if(q<.10)return "Ice world";
  if(q<.18)return "Icy super-Earth";
  if(q<.25)return "Ocean world";
  if(q<.31)return "Carbon-rich rocky planet";
  if(q<.36)return "Stripped core";
  if(q<.42)return "Super-puff";
  if(q<.77)return "Ice giant";
  return "Gas giant";
 }
 if(progress<.18){
  const q=r();
  if(temperature>850&&q<.18)return "Lava world";
  if(q<.08)return "Carbon-rich rocky planet";
  return "Rocky";
 }
 if(progress<.43){
  const q=r();
  if(q<.10)return "Carbon-rich rocky planet";
  return q<.34?"Super-Earth":"Rocky";
 }
 if(progress<.66){
  const q=r();
  if(temperature>=235&&temperature<=355&&q<.13)return "Ocean world";
  if(temperature>=220&&temperature<=345&&q<.035)return "Hycean world";
  if(q<.29)return "Super-Earth";
  if(q<.70)return "Mini-Neptune";
  if(q<.75)return "Super-puff";
  return "Ice giant";
 }
 const q=r();
 if(q<.16)return "Icy super-Earth";
 if(q<.23)return "Ice world";
 if(q<.29)return "Super-puff";
 if(q<.36)return "Stripped core";
 return q<.70?"Ice giant":"Gas giant";
}
function makeComposition(kind,r,temperature){
 let iron=.30+between(r,-.035,.035),silicate=.66,water=.02+between(r,0,.025),carbon=.01,hHe=.001;
 if(kind==="Ice world"||(kind==="Rocky"&&temperature<180)){
  iron=between(r,.09,.16);water=between(r,kind==="Ice world"?.48:.14,kind==="Ice world"?.66:.32);carbon=between(r,.005,.025);hHe=.002;
 }else if(kind==="Ocean world"){
  iron=between(r,.08,.16);water=between(r,.42,.68);carbon=between(r,.005,.025);hHe=between(r,.001,.008);
 }else if(kind==="Icy super-Earth"){
  iron=between(r,.09,.19);water=between(r,.24,.48);carbon=between(r,.005,.035);hHe=between(r,.001,.015);
 }else if(kind==="Hycean world"){
  iron=between(r,.08,.17);water=between(r,.28,.55);carbon=between(r,.005,.025);hHe=between(r,.001,.012);
 }else if(kind==="Carbon-rich rocky planet"){
  iron=between(r,.13,.23);water=between(r,.001,.025);carbon=between(r,.40,.63);hHe=.0005;
 }else if(kind==="Lava world"){
  iron=between(r,.27,.39);water=.001;carbon=.008;hHe=.0001;
 }else if(kind==="Super-puff"){
  iron=between(r,.07,.13);water=between(r,.08,.22);carbon=.01;hHe=between(r,.035,.10);
 }else if(kind==="Stripped core"){
  iron=between(r,.31,.46);water=between(r,.005,.045);carbon=.01;hHe=.0005;
 }else if(kind==="Mini-Neptune"){
  iron=between(r,.08,.15);water=between(r,.22,.40);carbon=.015;hHe=between(r,.05,.15);
 }else if(kind==="Ice giant"){
  iron=between(r,.08,.14);water=between(r,.48,.68);carbon=between(r,.015,.04);hHe=between(r,.12,.25);
 }else if(kind==="Gas giant"){
  iron=between(r,.035,.08);water=between(r,.015,.05);carbon=.02;hHe=between(r,.78,.91);
 }else if(kind==="Super-Earth"){
  iron=between(r,.26,.36);water=between(r,.005,.07);carbon=between(r,.005,.035);hHe=.001;
 }
 silicate=Math.max(.001,1-iron-water-carbon-hHe);
 const total=iron+silicate+water+carbon+hHe;
 return{ironMassFraction:round(iron/total,5),silicateMassFraction:round(silicate/total,5),waterMassFraction:round(water/total,5),carbonMassFraction:round(carbon/total,5),hydrogenHeliumMassFraction:round(hHe/total,5)};
}
function makeAtmosphere(kind,temperature,r){
 let regime="secondary-atmosphere",pressure=between(r,.05,1.4),composition={nitrogen:.78,carbonDioxide:.18,argon:.04};
 if(kind==="Rocky"&&temperature>=330&&r()<.72){
  // Hot rocky worlds can retain a Venus-like, dense CO2 greenhouse atmosphere.
  regime="dense-co2-greenhouse";
  pressure=between(r,2,90);
  composition={carbonDioxide:.965,nitrogen:.035};
 }else if(kind==="Ice world"||kind==="Icy super-Earth"||(kind==="Rocky"&&temperature<180)){
  regime="cold-nitrogen-methane";
  pressure=temperature<90?between(r,.002,.08):between(r,.01,.35);
  composition=temperature<90?{nitrogen:.76,methane:.19,carbonMonoxide:.05}:{nitrogen:.76,carbonDioxide:.19,methane:.05};
 }else if(kind==="Ocean world"){
  regime=temperature<235?"ice-covered-ocean":"water-rich-atmosphere";
  pressure=temperature<235?between(r,.002,.12):between(r,.4,8);
  composition=temperature<235?{nitrogen:.76,carbonDioxide:.18,methane:.06}:{nitrogen:.72,waterVapor:.16,carbonDioxide:.10,methane:.02};
 }else if(kind==="Hycean world"){
  regime="hydrogen-rich";
  pressure=between(r,10,100);
  composition={hydrogen:.88,helium:.105,waterVapor:.012,carbonDioxide:.003};
 }else if(kind==="Carbon-rich rocky planet"){
  regime="carbon-dioxide-carbon-monoxide";
  pressure=between(r,.005,.8);
  composition={carbonDioxide:.72,carbonMonoxide:.18,nitrogen:.08,methane:.02};
 }else if(kind==="Lava world"){
  regime="silicate-vapor";
  pressure=between(r,.00001,.02);
  composition={sodium:.36,potassium:.12,oxygen:.24,siliconMonoxide:.28};
 }else if(kind==="Super-puff"||kind==="Mini-Neptune"||kind==="Gas giant"||kind==="Ice giant"){
  regime="hydrogen-helium";
  pressure=null;
  composition=kind==="Ice giant"?{hydrogen:.78,helium:.18,methane:.04}:{hydrogen:.87,helium:.12,methane:.01};
 }else if(kind==="Stripped core"){
  regime="thin-secondary";
  pressure=between(r,.001,.18);
  composition={carbonDioxide:.66,nitrogen:.24,argon:.10};
 }
 return{regime,surfacePressureBar:pressure==null?null:round(pressure,5),composition};
}
function makeHabitableAtmosphere(kind,surfacePalette,baseAtmosphere,rng=Math.random,surfaceGravityMS2=9.80665){
 if(kind!=="Rocky")return baseAtmosphere;
 const lifeType=surfacePalette?.lifeType||"";
 const SEA_LEVEL_PRESSURE_BAR=1.01325;
 const MIN_OXYGEN_PARTIAL_PRESSURE_BAR=.15*SEA_LEVEL_PRESSURE_BAR;
 const MAX_OXYGEN_PARTIAL_PRESSURE_BAR=.40*SEA_LEVEL_PRESSURE_BAR;
 const MAX_NITROGEN_PARTIAL_PRESSURE_BAR=3;
 let regime,composition,breathable=false,pressure=1;
 const EARTH_SURFACE_GRAVITY_MS2=9.80665;
 const gravityRatio=clamp((Number(surfaceGravityMS2)||EARTH_SURFACE_GRAVITY_MS2)/EARTH_SURFACE_GRAVITY_MS2,.65,1.4);
 if(lifeType==="chlorophyll-like biosphere"||lifeType==="green chlorophyll-like biosphere"){
  // Choose ambient O₂ partial pressure directly, using the requested limits
  // as 15–40% of standard sea-level pressure. Derive the gas fraction from
  // total surface pressure; do not confuse ambient with humidified inspired O₂.
  // At comparable atmospheric inventory, stronger surface gravity supports a
  // modestly higher surface pressure. This is a deliberately weak heuristic,
  // not a full volatile-retention or atmospheric-escape simulation.
  pressure=clamp(triangular(rng,.7,1.01325,1.5)*Math.pow(gravityRatio,.2),.7,1.5);
  // Triangular distributions put their highest density at Earth's values.
  // The asymmetric upper side gives oxygen a higher mean without making
  // Carboniferous-like atmospheres the most common outcome.
  const EARTH_OXYGEN_PARTIAL_PRESSURE_BAR=.2095*SEA_LEVEL_PRESSURE_BAR;
  let oxygenPartialPressureBar=triangular(rng,MIN_OXYGEN_PARTIAL_PRESSURE_BAR,EARTH_OXYGEN_PARTIAL_PRESSURE_BAR,MAX_OXYGEN_PARTIAL_PRESSURE_BAR);
  oxygenPartialPressureBar=clamp(oxygenPartialPressureBar,MIN_OXYGEN_PARTIAL_PRESSURE_BAR,MAX_OXYGEN_PARTIAL_PRESSURE_BAR);
  const argon=triangular(rng,0,.0093,.04),carbonDioxide=triangular(rng,.0002,.0004,.0015);
  // Nitrogen partial pressure is total pressure minus all other gas partial
  // pressures. This pressure ceiling is inactive at today's 0.7–1.5 bar
  // surface-pressure range, but remains enforced if that range is expanded.
  pressure=Math.min(pressure,(MAX_NITROGEN_PARTIAL_PRESSURE_BAR+oxygenPartialPressureBar)/(1-argon-carbonDioxide));
  const oxygen=oxygenPartialPressureBar/pressure;
  const nitrogen=1-oxygen-argon-carbonDioxide;
  const nitrogenPartialPressureBar=nitrogen*pressure;
  composition={nitrogen,oxygen,argon,carbonDioxide};
  const inspiredOxygenPartialPressureBar=oxygen*Math.max(0,pressure-.0627);
  regime=oxygenPartialPressureBar>.36?"strongly-hyperoxic-nitrogen":oxygenPartialPressureBar>.30?"hyperoxic-nitrogen":oxygenPartialPressureBar>.23?"oxygen-enriched-nitrogen":"oxygenated-nitrogen";
  breathable=oxygenPartialPressureBar>=MIN_OXYGEN_PARTIAL_PRESSURE_BAR&&oxygenPartialPressureBar<=MAX_OXYGEN_PARTIAL_PRESSURE_BAR&&nitrogenPartialPressureBar<=MAX_NITROGEN_PARTIAL_PRESSURE_BAR&&nitrogen>=0;
  const oxygenEnriched=oxygen>.235||oxygenPartialPressureBar>.213;
  return{regime,surfacePressureBar:round(pressure,4),composition,breathable,
   oxygenPartialPressureBar:round(oxygenPartialPressureBar,4),
   nitrogenPartialPressureBar:round(nitrogenPartialPressureBar,4),
   inspiredOxygenPartialPressureBar:round(inspiredOxygenPartialPressureBar,4),
   oxygenEnriched,hyperoxic:oxygenPartialPressureBar>.30,
   extremeHyperoxia:oxygenPartialPressureBar>.36};
 }else if(lifeType==="sparse microbial biosphere"){
  pressure=clamp(triangular(rng,.7,1.01325,1.5)*Math.pow(gravityRatio,.2),.7,1.5);
  regime="low-oxygen-nitrogen";
  composition={nitrogen:.98,oxygen:.01,argon:.009,carbonDioxide:.001};
 }else if(lifeType==="purple microbial biosphere"){
  // Anoxygenic microbial photosynthesis does not require an oxygen-rich atmosphere.
  pressure=clamp(triangular(rng,.7,1.01325,1.5)*Math.pow(gravityRatio,.2),.7,1.5);
  regime="anoxic-nitrogen";
  composition={nitrogen:.984,carbonDioxide:.006,argon:.009,methane:.001};
 }else{
  pressure=clamp(triangular(rng,.7,1.01325,1.5)*Math.pow(gravityRatio,.2),.7,1.5);
  regime="abiotic-nitrogen";
  composition={nitrogen:.987,carbonDioxide:.004,argon:.009};
 }
 const oxygenFraction=Number(composition.oxygen)||0;
 const nitrogenFraction=Number(composition.nitrogen)||0;
 const oxygenPartialPressureBar=oxygenFraction*pressure;
 const nitrogenPartialPressureBar=nitrogenFraction*pressure;
 const inspiredOxygenPartialPressureBar=oxygenFraction*Math.max(0,pressure-.0627);
 const oxygenEnriched=oxygenFraction>.235;
 return{regime,surfacePressureBar:round(pressure,4),composition,breathable,
  oxygenPartialPressureBar:round(oxygenPartialPressureBar,4),
  nitrogenPartialPressureBar:round(nitrogenPartialPressureBar,4),
  inspiredOxygenPartialPressureBar:round(inspiredOxygenPartialPressureBar,4),
  oxygenEnriched,hyperoxic:oxygenPartialPressureBar>.30,
  extremeHyperoxia:oxygenPartialPressureBar>.36};
}
function surfaceRegimeFor(kind,temperature,composition){
 if(kind==="Lava world")return "molten-rock";
 if(kind==="Carbon-rich rocky planet")return "carbon-rich-rock";
 if(kind==="Super-puff"||kind==="Mini-Neptune"||kind==="Gas giant"||kind==="Ice giant")return "deep-atmosphere";
 if(kind==="Hycean world")return "global-ocean-under-hydrogen";
 if(kind==="Ocean world")return temperature<235?"ice-covered-ocean":"global-ocean";
 if(kind==="Ice world"||kind==="Icy super-Earth")return "ice-covered";
 if(temperature<175&&composition.waterMassFraction>.12)return "ice-covered";
 if(kind==="Stripped core")return "bare-rocky-core";
 return "rocky";
}
function iceCoverageFor(regime,r){
 if(regime==="ice-covered")return round(between(r,.78,.99),3);
 if(regime==="ice-covered-ocean")return round(between(r,.55,.96),3);
 if(regime==="global-ocean-under-hydrogen"||regime==="global-ocean")return round(between(r,0,.08),3);
 return 0;
}
function makePlanet(i,total,a,star,r,hz,forcedKind){
 const progress=i/Math.max(1,total-1),temperature=Math.round(278.5*star.luminositySolar**.25/Math.sqrt(a));
 const kind=forcedKind||choosePlanetKind({value:i,total},a,star,temperature,r);
 const size=sizeFor(kind,r),mass=size.massEarth*C.MEARTH,radius=size.radiusEarth*C.REARTH,axis=a*C.AU;
 const period=2*Math.PI*Math.sqrt(axis**3/(C.G*(star.massKg+mass))),density=mass/((4/3)*Math.PI*radius**3),gravity=C.G*mass/radius**2;
 const composition=makeComposition(kind,r,temperature),atmosphere=makeAtmosphere(kind,temperature,r);
 const surfaceRegime=surfaceRegimeFor(kind,temperature,composition),iceCoverageFraction=iceCoverageFor(surfaceRegime,r);
 const thermalRegime=temperature>1200?"ultra-hot":temperature>500?"hot":temperature>250?"temperate":temperature>150?"cold":"cryogenic";
 const subsurfaceOceanPossible=composition.waterMassFraction>.16&&temperature<225&&r()<.68;
 return{id:"planet-"+String(i+1).padStart(2,"0"),name:"Planet "+String(i+1).padStart(2,"0"),classification:kind,massKg:mass,massEarth:round(size.massEarth,6),radiusM:radius,radiusEarth:round(size.radiusEarth,6),meanDensityKgM3:round(density,2),surfaceGravityMS2:round(gravity,4),semiMajorAxisM:axis,semiMajorAxisAU:round(a,9),orbitalPeriodSeconds:period,orbitalPeriodYears:round(period/C.YEAR,8),eccentricity:round(between(r,.001,.055),7),inclinationDeg:round(between(r,0,1.5),6),longitudeAscendingNodeDeg:round(between(r,0,360),6),argumentOfPeriapsisDeg:round(between(r,0,360),6),meanAnomalyAtEpochDeg:round(between(r,0,360),6),axialTiltDeg:round(between(r,0,45),4),axialTiltAzimuthDeg:round(between(r,0,360),4),rotationPeriodHours:round(between(r,7,80),4),equilibriumTemperatureK:temperature,incidentFluxEarth:round(star.luminositySolar/(a*a),6),thermalRegime,composition,surfaceRegime,iceCoverageFraction,subsurfaceOceanPossible,atmosphereRegime:atmosphere.regime,atmosphereComposition:atmosphere.composition,surfacePressureBar:atmosphere.surfacePressureBar,conservativeHabitableZone:a>=hz.innerAU&&a<=hz.outerAU,moons:[]};
}

function makeHabitableSurfaceProfile(starType,composition,r){
 const roll=r();
 let renderClass,lifeType,oceanType,landType,vegetationCoverageFraction;
 const ironOxideFraction=round(clamp((Number(composition.ironMassFraction)||.28)*1.75+between(r,-.12,.16),.06,.92),3);
 // Purple-pigmented microbial mats remain an uncommon alternative, with a
 // modest M-dwarf preference; chlorophyll-like biospheres are more frequent.
 const purpleThreshold=starType==="M"?.10:.06;
 if(roll<purpleThreshold){
  renderClass=1;lifeType="purple microbial biosphere";oceanType="purple microbial pigment";landType=ironOxideFraction>.44?"red iron-rich land":"rose and dark basalt";vegetationCoverageFraction=between(r,.18,.55);
 }else if(roll<.66){
  renderClass=0;lifeType="chlorophyll-like biosphere";oceanType="blue water";landType="green vegetation and mineral continents";vegetationCoverageFraction=between(r,.28,.68);
 }else if(roll<.84){
  renderClass=2;lifeType="sparse microbial biosphere";oceanType=composition.waterMassFraction>.2?"dark teal water":"briny dark basins";landType=ironOxideFraction>.5?"rust-brown regolith":"grey-brown mineral plains";vegetationCoverageFraction=between(r,.025,.18);
 }else{
  renderClass=3;lifeType="abiotic or no detected surface biosphere";oceanType="dark mineral-rich water";landType=ironOxideFraction>.5?"rust-red mineral land":"brown-grey rock";vegetationCoverageFraction=0;
 }
 return{renderClass,lifeType,oceanType,landType,ironOxideFraction,vegetationCoverageFraction};
}
function attachMutualPair(a,b,r,type){
 const id="mutual-"+a.id+"-"+b.id,ratio=b.massKg/a.massKg,separation=(a.radiusM+b.radiusM)*between(r,type==="dwarf-planet-binary"?7.5:12,type==="dwarf-planet-binary"?15:22),eccentricity=between(r,.0001,.018),period=2*Math.PI*Math.sqrt(separation**3/(C.G*(a.massKg+b.massKg))),meanAnomalyAtEpochDeg=between(r,0,360);
 const shared={id,type,semiMajorAxisM:separation,eccentricity,orbitalPeriodSeconds:period,orbitalPeriodDays:round(period/86400,6),meanAnomalyAtEpochDeg,mutualMassRatio:round(ratio,6),barycenterFromPrimaryM:separation*b.massKg/(a.massKg+b.massKg),barycenterFromSecondaryM:separation*a.massKg/(a.massKg+b.massKg),barycenterOutsidePrimary:separation*b.massKg/(a.massKg+b.massKg)>a.radiusM,barycenterOutsideSecondary:separation*a.massKg/(a.massKg+b.massKg)>b.radiusM};
 a.mutualBinary={...shared,componentIndex:0,partnerMassKg:b.massKg,partnerId:b.id};
 b.mutualBinary={...shared,componentIndex:1,partnerMassKg:a.massKg,partnerId:a.id};
 a.mutualBinary.partnerRadiusM=b.radiusM;b.mutualBinary.partnerRadiusM=a.radiusM;
 return shared;
}
function makeDwarfPlanetPair(system,r){
 const totalL=system.stellarHierarchy?.totalLuminositySolar||system.totalLuminositySolar||system.stars.reduce((sum,star)=>sum+star.luminositySolar,0),totalM=system.stellarHierarchy?.totalMassKg||system.stars.reduce((sum,star)=>sum+star.massKg,0);
 const primaryMass=between(r,.0022,.0075)*C.MEARTH,secondaryMass=primaryMass*between(r,.32,.82),densityA=between(r,1650,2250),densityB=between(r,1650,2250);
 const radiusA=Math.cbrt(3*primaryMass/(4*Math.PI*densityA)),radiusB=Math.cbrt(3*secondaryMass/(4*Math.PI*densityB));
 const binaryId="dwarf-binary-"+Math.floor(r()*1e9),baseA=Math.max(...system.planets.map(p=>p.semiMajorAxisAU||0));
 let orbitType="single-star",hostStarId=null,stabilityLimitAU=null,axis;
 if(system.stellarHierarchy?.accessoryStarIds?.length){const hierarchy=system.stellarHierarchy,outerLevel=hierarchy.levels?.filter(level=>level.role==="accessory").slice(-1)[0],outerAxis=outerLevel?.semiMajorAxisAU||1;stabilityLimitAU=hierarchy.systemInnerStableAU||outerAxis*2.5;orbitType="P-type";hostStarId=null;axis=Math.max(baseA*1.25,outerAxis*between(r,14,24));}
 else if(system.binary?.type==="equal-mass"||system.binary?.type==="central-primary-red-dwarf"){orbitType="P-type";axis=Math.max(baseA*1.25,system.binary.circumbinaryCriticalAU*1.35);stabilityLimitAU=system.binary.circumbinaryCriticalAU;}
 else if(system.binary?.type==="massive-primary-dwarf"||system.binary?.type==="stellar-brown-dwarf"){orbitType="P-type";axis=Math.max(baseA*1.15,system.binary.circumbinaryCriticalAU*1.25);stabilityLimitAU=system.binary.circumbinaryCriticalAU;}
 else axis=Math.max(baseA*between(r,2.5,5),35*Math.sqrt(totalL));
 const dwarfOrbitingGroup=system.stellarHierarchy?.accessoryStarIds?.length?"system":system.stellarHierarchy?"central":null;
 const make=(index,mass,radius,density)=>({
  id:"dwarf-"+binaryId+"-"+(index+1),name:"Dwarf Planet "+(index+1),classification:"Dwarf planet",isDwarfPlanet:true,
  massKg:mass,massEarth:round(mass/C.MEARTH,8),radiusM:radius,radiusEarth:round(radius/C.REARTH,8),meanDensityKgM3:round(density,1),surfaceGravityMS2:C.G*mass/(radius*radius),
  semiMajorAxisAU:round(axis,9),semiMajorAxisM:axis*C.AU,orbitalPeriodSeconds:2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*totalM)),orbitalPeriodYears:round(2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*totalM))/C.YEAR,8),
  eccentricity:round(between(r,.01,.12),6),inclinationDeg:round(between(r,0,3),5),axialTiltDeg:round(between(r,0,60),4),axialTiltAzimuthDeg:round(between(r,0,360),4),longitudeAscendingNodeDeg:round(between(r,0,360),5),argumentOfPeriapsisDeg:round(between(r,0,360),5),meanAnomalyAtEpochDeg:round(between(r,0,360),5),
  equilibriumTemperatureK:Math.round(278.5*totalL**.25/Math.sqrt(axis)),incidentFluxEarth:round(totalL/(axis*axis),6),thermalRegime:"cryogenic",composition:{ironMassFraction:.12,silicateMassFraction:.25,waterMassFraction:.59,carbonMassFraction:.035,hydrogenHeliumMassFraction:.005},surfaceRegime:"ice-covered",iceCoverageFraction:between(r,.72,.99),subsurfaceOceanPossible:r()<.24,atmosphereRegime:"tenuous-cold",atmosphereComposition:{nitrogen:.78,methane:.16,carbonMonoxide:.06},surfacePressureBar:between(r,.00001,.003),moons:[],rings:null,hostStarId,orbitType,stabilityLimitAU,orbitingGroup:dwarfOrbitingGroup,dwarfPairId:binaryId
 });
 const a=make(0,primaryMass,radiusA,densityA),b=make(1,secondaryMass,radiusB,densityB);
 b.semiMajorAxisAU=a.semiMajorAxisAU;b.semiMajorAxisM=a.semiMajorAxisM;b.orbitalPeriodSeconds=a.orbitalPeriodSeconds;b.orbitalPeriodYears=a.orbitalPeriodYears;
 b.eccentricity=a.eccentricity;b.inclinationDeg=a.inclinationDeg;b.longitudeAscendingNodeDeg=a.longitudeAscendingNodeDeg;b.argumentOfPeriapsisDeg=a.argumentOfPeriapsisDeg;b.meanAnomalyAtEpochDeg=a.meanAnomalyAtEpochDeg;
 b.equilibriumTemperatureK=a.equilibriumTemperatureK;b.incidentFluxEarth=a.incidentFluxEarth;
 attachMutualPair(a,b,r,"dwarf-planet-binary");
 return[a,b];
}
function makeMoon(planet,index,total,r,kind,titanLike=false,forceMutualPair=false){
 const asteroid=kind==="asteroid",waterMoon=kind==="water";
 let massEarth,radiusM,density,material;
 if(waterMoon){
  massEarth=between(r,.045,.18);
  density=between(r,1800,2850);
  radiusM=Math.cbrt(3*massEarth*C.MEARTH/(4*Math.PI*density));
  material="water-rich";
 }else if(titanLike){
  const maxMoonMass=Math.min(.028,Math.max(.004,(Number(planet.massEarth)||0)*.045));
  massEarth=between(r,maxMoonMass*.62,maxMoonMass);
  density=between(r,1750,2050);
  radiusM=Math.cbrt(3*massEarth*C.MEARTH/(4*Math.PI*density));
  material="organic-ice";
 }else if(["europa","ganymede","callisto","enceladus"].includes(kind)){
  const archetypes={europa:{mass:.0080,density:3010},ganymede:{mass:.0248,density:1940},callisto:{mass:.0180,density:1834},enceladus:{mass:.000018,density:1600}};
  const model=archetypes[kind];massEarth=model.mass*between(r,.94,1.06);density=model.density*between(r,.96,1.04);
  radiusM=Math.cbrt(3*massEarth*C.MEARTH/(4*Math.PI*density));material="icy";
 }else if(kind==="binary-companion"){
  massEarth=Math.min((Number(planet.massEarth)||1)*between(r,.16,.34),.32);density=between(r,1650,2350);radiusM=Math.cbrt(3*massEarth*C.MEARTH/(4*Math.PI*density));material="icy";
 }else if(asteroid||kind==="irregular"){radiusM=between(r,asteroid?2500:5000,asteroid?35000:140000);density=between(r,asteroid?1800:900,3300);const massKg=(4/3)*Math.PI*radiusM**3*density;massEarth=massKg/C.MEARTH;material=planet.classification==="Ice giant"&&r()<.72?"icy":"rocky";}
 else{const range=planet.classification==="Gas giant"?[.00008,.018]:planet.classification==="Ice giant"?[.000015,.004]:[.00002,.006];massEarth=between(r,range[0],range[1]);const densityFactor=planet.classification==="Ice giant"?.88:1;const radiusEarth=massEarth**.29*between(r,.94,1.08)*densityFactor**(-1/3);radiusM=radiusEarth*C.REARTH;density=massEarth*C.MEARTH/((4/3)*Math.PI*radiusM**3);material=planet.classification==="Ice giant"&&r()<.7?"icy":"rocky";}
 const massKg=massEarth*C.MEARTH,surfaceGravityMS2=C.G*massKg/radiusM**2;
 const icyMoon=["europa","ganymede","callisto","enceladus"].includes(kind);
 const icyMinimum=kind==="europa"?90:kind==="ganymede"?72:kind==="callisto"?60:kind==="enceladus"?62:32;
 const surfaceTemperatureK=titanLike?Math.round(Math.max(78,Math.min(125,(Number(planet.equilibriumTemperatureK)||100)*.96))):icyMoon?Math.round(Math.max(icyMinimum,Math.min(170,(Number(planet.equilibriumTemperatureK)||130)*.88))):null;
 const atmosphericCompanion=kind==="binary-companion"&&massEarth>=.027&&r()<.38;
 const holdsAtmosphere=titanLike||atmosphericCompanion||waterMoon&&massEarth>=.027;
 const atmosphereTemperature=titanLike?surfaceTemperatureK:Math.max(145,Math.min(320,(Number(planet.equilibriumTemperatureK)||260)*.9));
 const atmospherePressureBar=titanLike?between(r,surfaceTemperatureK<90?0.15:1.15,surfaceTemperatureK<90?0.55:1.65):holdsAtmosphere?between(r,.25,2.2):0;
 const atmosphereScaleHeightM=holdsAtmosphere?296.8*atmosphereTemperature/surfaceGravityMS2:0;
 const atmosphereTopAltitudeM=holdsAtmosphere?8*atmosphereScaleHeightM:0;
 const mutual=planet.mutualBinary,majorAxisR=kind==="binary-companion"?between(r,18,27):asteroid?between(r,36,56)+index*8:kind==="irregular"?between(r,48,76)+index*10:kind==="callisto"?between(r,34,52):kind==="ganymede"?between(r,26,40):kind==="europa"?between(r,16,27):kind==="enceladus"?between(r,9,15):waterMoon?between(r,16,30):between(r,14,29)+index*5;
 const rocheLimitM=2.44*planet.radiusM*Math.cbrt(Math.max(300,Number(planet.meanDensityKgM3)||3000)/Math.max(300,density));
 const individualAxis=planet.radiusM*majorAxisR,individualMinimum=Math.max(planet.radiusM*5.5,rocheLimitM*1.25,planet.radiusM+radiusM*1.5),individualMaximum=mutual?mutual.semiMajorAxisM*.20:Infinity;
 const orbitAroundMutualPair=Boolean(mutual&&(forceMutualPair||r()<.28||individualMaximum<individualMinimum||individualAxis>individualMaximum));
 const pairMass=orbitAroundMutualPair?planet.massKg+mutual.partnerMassKg:planet.massKg;
 const semiMajorAxisM=orbitAroundMutualPair?Math.max(individualAxis,mutual.semiMajorAxisM*3.2):Math.max(individualMinimum,Math.min(individualAxis,individualMaximum));
 const period=2*Math.PI*Math.sqrt(semiMajorAxisM**3/(C.G*(pairMass+massKg))),barycentreDistanceM=semiMajorAxisM*massKg/(pairMass+massKg),barycentreOutsideParent=barycentreDistanceM>planet.radiusM;
 // Close, substantial moons are more likely to have synchronized; distant or irregular moons can retain fast independent spins.
 const tidallyLocked=false;
 const rotationPeriodHours=0;
 const roman=["I","II","III","IV","V","VI","VII","VIII","IX","X"][index]||String(index+1),name=icyMoon?planet.name+" "+({europa:"Europa-like",ganymede:"Ganymede-like",callisto:"Callisto-like",enceladus:"Enceladus-like"}[kind]):planet.name+" "+roman,moonSurfaceTemperatureK=Math.round(Math.max(35,Math.min(340,(Number(planet.equilibriumTemperatureK)||180)*.94+(waterMoon?between(r,-8,12):0))));
 const eccentricity=round(between(r,asteroid ? 0.06 : 0.001,asteroid ? 0.30 : kind==="irregular" ? 0.32 : 0.045),7);
 return{id:"moon-"+planet.id+"-"+String(index+1).padStart(2,"0"),name,parentPlanetId:planet.id,orbitAroundMutualPair,classification:waterMoon?"Water-rich moon":titanLike?"Titan-like atmosphere moon":kind==="binary-companion"?"Large barycentric icy companion":icyMoon?({europa:"Europa-like icy moon",ganymede:"Ganymede-like icy moon",callisto:"Callisto-like ancient icy moon",enceladus:"Enceladus-like active icy moon"}[kind]):asteroid?"Irregular asteroid moon":kind==="irregular"?"Irregular moon":"Major moon",moonType:waterMoon?"water-world":titanLike?"titan-like":asteroid?"asteroid":kind,material,isWaterWorld:waterMoon,surfaceRegime:waterMoon?(moonSurfaceTemperatureK>=250&&moonSurfaceTemperatureK<=330?"surface-ocean":"ice-covered"):"rocky",surfaceTemperatureK:waterMoon?moonSurfaceTemperatureK:surfaceTemperatureK,waterMassFraction:waterMoon?between(r,.35,.85):0,isBinaryCompanion:kind==="binary-companion",barycentreDistanceM,barycentreOutsideParent,massKg,massEarth:round(massEarth,12),radiusM,radiusEarth:round(radiusM/C.REARTH,9),meanDensityKgM3:round(density,1),surfaceGravityMS2:round(surfaceGravityMS2,5),surfaceTemperatureK,atmosphereType:holdsAtmosphere?8:0,atmosphereComposition:titanLike?{nitrogen:0.95,methane:0.05}:atmosphericCompanion?{nitrogen:.84,methane:.07,carbonDioxide:.06,argon:.03}:waterMoon&&massEarth>=.027?{nitrogen:.76,waterVapor:.16,carbonDioxide:.06,argon:.02}:kind==="enceladus"?{waterVapor:.92,carbonDioxide:.05,otherVolatiles:.03}:null,atmospherePressureBar,atmosphereScaleHeightM,atmosphereTopAltitudeM,semiMajorAxisM,orbitalPeriodSeconds:period,orbitalPeriodDays:round(period/86400,6),eccentricity,inclinationDeg:round(between(r,asteroid?8:0,asteroid?35:2.5),6),longitudeAscendingNodeDeg:round(between(r,0,360),6),argumentOfPeriapsisDeg:round(between(r,0,360),6),meanAnomalyAtEpochDeg:round(between(r,0,360),6),rotationPeriodHours:round(rotationPeriodHours,4),tidallyLocked};
}

function finalizeMoonOrbits(planet,moons,hostMassKg,r,repack=false){
 if(!moons.length)return moons;
 const kept=[];
 const planetMass=Math.max(1,Number(planet.massKg)||C.MEARTH);
 const hostMass=Number(hostMassKg);
 const planetAxis=Math.max(0,Number(planet.semiMajorAxisM)||0);
 const planetEccentricity=clamp(Number(planet.eccentricity)||0,0,.95);
 const hillByCentralMass=centralMass=>{
  if(!(hostMass>0&&planetAxis>0&&centralMass>0))return Infinity;
  return planetAxis*(1-planetEccentricity)*Math.cbrt(centralMass/(3*hostMass));
 };
 for(const aroundPair of [false,true]){
  const group=moons.filter(moon=>Boolean(moon.orbitAroundMutualPair)===aroundPair)
   .sort((a,b)=>a.semiMajorAxisM-b.semiMajorAxisM);
  if(!group.length)continue;
  const centralMass=aroundPair
   ?planetMass+Math.max(0,Number(planet.mutualBinary?.partnerMassKg)||0)
   :planetMass;
  const hillRadius=hillByCentralMass(centralMass);
  // When a planet's stellar orbit has been remapped after its moons were
  // initially generated, preserve the sampled moon count by compacting the
  // existing orbital architecture into the new stable Hill region.
  let packedAxes=null;
  if(repack&&Number.isFinite(hillRadius)){
   const constraints=group.map(moon=>{
    const density=Math.max(300,Number(moon.meanDensityKgM3)||2000);
    const parentDensity=Math.max(300,Number(planet.meanDensityKgM3)||5500);
    const roche=2.44*planet.radiusM*Math.cbrt(parentDensity/density);
    const eccentricity=clamp(Number(moon.eccentricity)||0,0,.8);
    const minimum=(moon.ringEmbedded?Math.max(planet.radiusM*1.05,planet.radiusM+moon.radiusM*1.1):Math.max(planet.radiusM*5.5,roche*1.25,planet.radiusM+moon.radiusM*1.5))/(1-eccentricity);
    const critical= Math.max(0,0.4895*(1-1.0305*planetEccentricity-.2738*eccentricity)*hillRadius*.92);
    return{moon,eccentricity,minimum,critical,desired:Math.max(0,Number(moon.semiMajorAxisM)||0)};
   });
   const minimumPacked=[];
   let previousMinimum=null,feasible=true;
   for(const item of constraints){
    let floor=item.minimum;
    if(previousMinimum){
     const halfGap=2.025*Math.cbrt((Math.max(0,previousMinimum.moon.massKg)+Math.max(0,item.moon.massKg))/(3*centralMass));
     const denominator=1-item.eccentricity-halfGap;
     if(denominator<=0){feasible=false;break;}
     floor=Math.max(floor,previousMinimum.axis*(1+previousMinimum.eccentricity+halfGap)/denominator);
    }
    if(floor>item.critical){feasible=false;break;}
    minimumPacked.push(floor);
    previousMinimum={moon:item.moon,axis:floor,eccentricity:item.eccentricity};
   }
   const axesAt=lambda=>{
    const axes=[];
    let previousPacked=null;
    for(let i=0;i<constraints.length;i++){
     const item=constraints[i];
     let floor=minimumPacked[i];
     if(previousPacked){
      const halfGap=2.025*Math.cbrt((Math.max(0,previousPacked.moon.massKg)+Math.max(0,item.moon.massKg))/(3*centralMass));
      const denominator=1-item.eccentricity-halfGap;
      if(denominator<=0)return null;
      floor=Math.max(floor,previousPacked.axis*(1+previousPacked.eccentricity+halfGap)/denominator);
     }
     const axis=Math.max(floor,minimumPacked[i]+lambda*(item.desired-minimumPacked[i]));
     if(axis>item.critical+1e-7)return null;
     axes.push(axis);
     previousPacked={moon:item.moon,axis,eccentricity:item.eccentricity};
    }
    return axes;
   };
   if(feasible&&axesAt(0)){
    let low=0,high=1;
    for(let attempt=0;attempt<36;attempt++){
     const middle=(low+high)*.5;
     if(axesAt(middle))low=middle;else high=middle;
    }
    packedAxes=axesAt(low);
   }
  }
  let previous=null,moonIndex=0;
  for(const moon of group){
   const density=Math.max(300,Number(moon.meanDensityKgM3)||2000);
   const parentDensity=Math.max(300,Number(planet.meanDensityKgM3)||5500);
   const roche=2.44*planet.radiusM*Math.cbrt(parentDensity/density);
   const eccentricity=clamp(Number(moon.eccentricity)||0,0,.8);
   // Roche and physical-clearance limits apply at periapsis, not at a.
   const minimum=(moon.ringEmbedded?Math.max(planet.radiusM*1.05,planet.radiusM+moon.radiusM*1.1):Math.max(planet.radiusM*5.5,roche*1.25,planet.radiusM+moon.radiusM*1.5))/(1-eccentricity);
   let axis=packedAxes?packedAxes[moonIndex]:Math.max(Number(moon.semiMajorAxisM)||0,minimum);
   let requiredMinimum=minimum;
   if(previous){
    const previousE=clamp(Number(previous.eccentricity)||0,0,.8);
    // Solve the radial-clearance condition directly. The selected 4.05 mutual
    // Hill radii exceeds the circular, coplanar 2*sqrt(3) boundary; eccentric
    // periapses/apapses are included. This remains a screening rule, not N-body proof.
    const hillScale=Math.cbrt(
     (Math.max(0,previous.massKg)+Math.max(0,moon.massKg))/(3*centralMass)
    );
    const halfGap=2.025*hillScale;
    const denominator=1-eccentricity-halfGap;
    if(denominator<=0)continue;
    requiredMinimum=previous.semiMajorAxisM*(1+previousE+halfGap)/denominator;
    axis=Math.max(axis,requiredMinimum);
   }
   const criticalOrbit=Number.isFinite(hillRadius)
    ?Math.max(0,0.4895*(1-1.0305*planetEccentricity-.2738*eccentricity)*hillRadius*.92)
    :Infinity;
   // A sampled orbit may be pulled inward to the outer stability boundary,
   // but never below the minimum separation from the preceding moon. Doing
   // both at once used to stack multiple moons at nearly the same outer edge.
   if(axis>criticalOrbit){
    if(criticalOrbit<minimum||criticalOrbit<requiredMinimum)continue;
    axis=criticalOrbit;
   }
   moon.semiMajorAxisM=axis;
   const period=2*Math.PI*Math.sqrt(axis**3/(C.G*(centralMass+moon.massKg)));
   moon.orbitalPeriodSeconds=period;
   moon.orbitalPeriodDays=round(period/86400,6);
   moon.barycentreDistanceM=axis*moon.massKg/(centralMass+moon.massKg);
   moon.barycentreOutsideParent=moon.barycentreDistanceM>planet.radiusM;
   if(moon.stability&&Number.isFinite(hillRadius))Object.assign(moon.stability,{hillRadiusM:hillRadius,rocheLimitM:roche,moonOrbitHillFraction:axis/hillRadius,stableWithinApproximateHillSphere:axis<=criticalOrbit});
   if(moon.isHabitableCandidate){
    moon.tidallyLocked=true;
   }else{
    const orbitR=axis/Math.max(planet.radiusM,1);
    const asteroid=moon.moonType==="asteroid";
    const irregular=moon.moonType==="irregular";
    const icy=["europa","ganymede","callisto","enceladus"].includes(moon.moonType);
    const titan=moon.moonType==="titan-like";
    const lockProbability=asteroid ? 0.04 : irregular ? 0.08 : icy||titan ? 0.95 : moon.isBinaryCompanion ? 0.90 : orbitR<18 ? 0.90 : orbitR<35 ? 0.70 : 0.38;
    moon.tidallyLocked=r()<lockProbability;
   }
   moon.rotationPeriodHours=moon.tidallyLocked
    ?round(period/3600,4)
    :round(between(r,8,72),4);
   kept.push(moon);
   previous=moon;
   moonIndex++;
  }
 }
 const keptIds=new Set(kept.map(moon=>moon.id));
 return moons.filter(moon=>keptIds.has(moon.id));
}

function fitStableTwoMoonOrbits(planet,moons,hostMassKg,r){
 const planetMass=Math.max(1,Number(planet.massKg)||C.MEARTH);
 const hostMass=Number(hostMassKg),planetAxis=Math.max(0,Number(planet.semiMajorAxisM)||0);
 const planetEccentricity=clamp(Number(planet.eccentricity)||0,0,.95);
 for(const aroundPair of [false,true]){
  const group=moons.filter(moon=>Boolean(moon.orbitAroundMutualPair)===aroundPair)
   .sort((a,b)=>a.semiMajorAxisM-b.semiMajorAxisM);
  if(group.length!==2)continue;
  const centralMass=aroundPair
   ?planetMass+Math.max(0,Number(planet.mutualBinary?.partnerMassKg)||0)
   :planetMass;
  const hillRadius=hostMass>0&&planetAxis>0&&centralMass>0
   ?planetAxis*(1-planetEccentricity)*Math.cbrt(centralMass/(3*hostMass))
   :Infinity;
  const limits=moon=>{
   const density=Math.max(300,Number(moon.meanDensityKgM3)||2000);
   const parentDensity=Math.max(300,Number(planet.meanDensityKgM3)||5500);
   const roche=2.44*planet.radiusM*Math.cbrt(parentDensity/density);
   const eccentricity=clamp(Number(moon.eccentricity)||0,0,.8);
   const minimum=Math.max(planet.radiusM*5.5,roche*1.25,planet.radiusM+moon.radiusM*1.5)/(1-eccentricity);
   const maximum=Number.isFinite(hillRadius)
    ?Math.max(0,0.4895*(1-1.0305*planetEccentricity-.2738*eccentricity)*hillRadius*.92)
    :Infinity;
   return{minimum,maximum,eccentricity};
  };
  const inner=group[0],outer=group[1],a=limits(inner),b=limits(outer);
  const hillScale=Math.cbrt(
   (Math.max(0,inner.massKg)+Math.max(0,outer.massKg))/(3*centralMass)
  );
  const halfGap=2.025*hillScale;
  const denominator=1-b.eccentricity-halfGap;
  if(!(denominator>0))return false;
  const separationFactor=(1+a.eccentricity+halfGap)/denominator;
  const outerMinimum=Math.max(b.minimum,a.minimum*separationFactor);
  const outerMaximum=b.maximum;
  if(!(outerMinimum<=outerMaximum))return false;
  const sampleLogRange=(minimum,maximum,target)=>{
   if(!Number.isFinite(maximum))return Math.max(minimum,Number(target)||minimum);
   const desired=Math.max(minimum,Number(target)||minimum);
   const low=Math.max(minimum,desired/1.18);
   const high=Math.min(maximum,desired*1.18);
   const lo=low<=high?low:minimum,hi=low<=high?high:maximum;
   return hi>lo?lo*Math.pow(hi/lo,r()):lo;
  };
  const outerAxis=sampleLogRange(outerMinimum,outerMaximum,outer.semiMajorAxisM);
  const innerMaximum=Math.min(a.maximum,outerAxis/separationFactor);
  if(!(a.minimum<=innerMaximum))return false;
  const innerAxis=sampleLogRange(a.minimum,innerMaximum,inner.semiMajorAxisM);
  inner.semiMajorAxisM=innerAxis;
  outer.semiMajorAxisM=outerAxis;
 }
 return true;
}

function generateMoons(planet,r,hostMassKg=null,forceMutualPair=false){
 let count=0,giantMajorCount=0,giantMinorCount=0;
 if(planet.isHabitableCandidate){
  // Preserve the original count prior: 10% moonless, 70% one, 15% two, 5% three.
  const q=r();count=q<.10?0:q<.80?1:q<.95?2:3;
 }else if(planet.classification==="Super-Earth"){
  const coldSatelliteRegime=(Number(planet.equilibriumTemperatureK)||300)<240;
  const q=r();
  count=coldSatelliteRegime
   ?(q<.05?0:q<.60?1:q<.85?2:3)
   :(q<.35?0:q<.90?1:q<.99?2:3);
 }else if(planet.classification==="Rocky"||["Ice world","Ocean world","Icy super-Earth","Hycean world","Carbon-rich rocky planet","Lava world","Stripped core"].includes(planet.classification)){
  const coldSatelliteRegime=(Number(planet.equilibriumTemperatureK)||300)<240;
  const q=r();
  count=coldSatelliteRegime
   ?(q<.10?0:q<.68?1:q<.88?2:Math.floor(between(r,3,5)))
   :(q<.60?0:q<.85?1:q<.95?2:3);
 }else if(planet.classification==="Mini-Neptune"||planet.classification==="Super-puff"){
  const q=r();count=q<.37?1:q<.67?2:q<.86?3:0;
 }else if(planet.classification==="Gas giant"||planet.classification==="Ice giant"){
  giantMajorCount=2+Math.floor(r()*9);
  giantMinorCount=3+Math.floor(r()*3);
  count=giantMajorCount+giantMinorCount;
 }
 if(!count)return[];
 const giant=planet.classification==="Gas giant"||planet.classification==="Ice giant";
 const majorCount=giant?giantMajorCount:0;
 const minorCount=giant?giantMinorCount:0;

 // Keep the requested moon count fixed, but regenerate the entire type/physical/orbital
 // combination when the stability screen rejects any member. The old implementation
 // generated once and silently returned the surviving subset.
 const buildCandidate=()=>{
  const types=[];
  if(planet.isHabitableCandidate){
   for(let i=0;i<count;i++){
    if(i===0){types.push("major");continue;}
    const mix=r();
    if(mix<.25&&(Number(planet.massEarth)||1)>=.8)types.push("binary-companion");
    else if(mix<.43)types.push("major");
    else if(mix<.61)types.push(r()<.5?"europa":"ganymede");
    else if(mix<.80)types.push("asteroid");
    else types.push("irregular");
   }
  }else if(planet.classification==="Super-Earth"){
   const coldSatelliteRegime=(Number(planet.equilibriumTemperatureK)||300)<240;
   for(let i=0;i<count;i++){
    const mix=r();
    types.push(mix<(coldSatelliteRegime?.15:.04)?"binary-companion":mix<.48?"major":mix<.70?"asteroid":mix<.86?"irregular":r()<.5?"europa":"ganymede");
   }
  }else if(planet.classification==="Rocky"||["Ice world","Ocean world","Icy super-Earth","Hycean world","Carbon-rich rocky planet","Lava world","Stripped core"].includes(planet.classification)){
   const coldSatelliteRegime=(Number(planet.equilibriumTemperatureK)||300)<240;
   for(let i=0;i<count;i++){
    const mix=r();
    types.push(mix<(coldSatelliteRegime?.18:.025)?"binary-companion":mix<.34?"major":mix<.55?"asteroid":coldSatelliteRegime&&mix<.72?"europa":"irregular");
   }
  }else if(planet.classification==="Mini-Neptune"||planet.classification==="Super-puff"){
   const coldSatelliteRegime=(Number(planet.equilibriumTemperatureK)||300)<240;
   for(let i=0;i<count;i++)types.push(i===0?"major":coldSatelliteRegime&&r()<.3?"europa":r()<.5?"irregular":"major");
  }else if(planet.classification==="Gas giant"||planet.classification==="Ice giant"){
   const cold=(Number(planet.equilibriumTemperatureK)||180)<260;
   const majorTypes=planet.classification==="Ice giant"?["ganymede","callisto","water","major"]:cold?["major","europa","ganymede","callisto"]:["major","water","major","major"];
   for(let i=0;i<majorCount;i++){
    const base=majorTypes[i%majorTypes.length];
    types.push(base==="major"&&i>=majorTypes.length&&cold&&r()<.22?"europa":base);
   }
   for(let i=0;i<minorCount;i++){
    const q=r();
    types.push(q<.58?"asteroid":"irregular");
   }
  }

  let titanIndex=-1;
  const temp=Number(planet.equilibriumTemperatureK)||999,terrestrial=["Rocky","Super-Earth","Ice world","Ocean world","Icy super-Earth","Carbon-rich rocky planet","Stripped core"].includes(planet.classification);
  const coldGiant=planet.classification==="Gas giant"&&temp>=65&&temp<=240,terrestrialTitan=terrestrial&&(temp<270?r()<.13:r()<.025);
  if((coldGiant&&r()<.38)||terrestrialTitan){
   const majorIndices=types.map((kind,index)=>kind==="major"||kind==="binary-companion"?index:-1).filter(index=>index>=0);
   if(majorIndices.length)titanIndex=majorIndices[Math.floor(r()*majorIndices.length)];
  }
  const moons=types.map((kind,index)=>makeMoon(planet,index,count,r,kind,index===titanIndex,forceMutualPair));
  if(giant){
   const centralMass=Math.max(1,Number(planet.massKg)||C.MEARTH);
   const hostMass=Number(hostMassKg)||centralMass;
   const planetAxis=Math.max(0,Number(planet.semiMajorAxisM)||0);
   const planetEccentricity=clamp(Number(planet.eccentricity)||0,0,.95);
   const hillRadius=hostMass>0&&planetAxis>0?planetAxis*(1-planetEccentricity)*Math.cbrt(centralMass/(3*hostMass)):Infinity;
   const stableOuter=Number.isFinite(hillRadius)?0.4895*(1-1.0305*planetEccentricity-.2738*.025)*hillRadius*.92:planet.radiusM*180;
   const rocheFloor=Math.max(planet.radiusM*5.5,2.44*planet.radiusM*Math.cbrt(Math.max(300,Number(planet.meanDensityKgM3)||3000)/2200)*1.25);
   const outerLimit=Number.isFinite(stableOuter)?stableOuter*.90:planet.radiusM*180;
   const majorMoons=moons.slice(0,majorCount),minorMoons=moons.slice(majorCount);
   const majorOuter=Math.min(outerLimit*.58,planet.radiusM*58);
   const minorInner=Math.max(majorOuter*1.12,planet.radiusM*34);
   const assignBand=(group,inner,outer,minor)=>{
    if(!group.length)return;
    const usableOuter=Math.max(inner*1.04,outer);
    for(let i=0;i<group.length;i++){
     const moon=group[i],fraction=(i+1)/(group.length+1);
     moon.semiMajorAxisM=inner*Math.pow(usableOuter/inner,fraction)*between(r,.985,1.015);
     moon.eccentricity=round(between(r,minor?.015:.001,minor?.16:.035),7);
     moon.inclinationDeg=round(between(r,minor?8:0,minor?28:2.2),6);
     const period=2*Math.PI*Math.sqrt(moon.semiMajorAxisM**3/(C.G*(centralMass+moon.massKg)));
     moon.orbitalPeriodSeconds=period;moon.orbitalPeriodDays=round(period/86400,6);
    }
   };
   assignBand(majorMoons,rocheFloor,majorOuter,false);
   assignBand(minorMoons,Math.min(minorInner,outerLimit*.68),outerLimit*.88,true);
   for(let i=0;i<moons.length;i++){
    const minor=i>=majorCount;
    moons[i].minorSatellite=minor;moons[i].satelliteRole=minor?"minor":"major";
   }
  }else{
   for(const moon of moons){
    const irregular=moon.moonType==="asteroid"||moon.moonType==="irregular";
    moon.eccentricity=round(between(r,irregular?.015:.001,irregular?.18:.045),7);
    moon.inclinationDeg=round(between(r,irregular?5:0,irregular?28:2.5),6);
   }
  }
  return moons;
 };

 let best=[];
 const maxAttempts=count>=3?256:count===2?512:96;
 for(let attempt=0;attempt<maxAttempts;attempt++){
  const candidate=buildCandidate();
  if(count===2&&!fitStableTwoMoonOrbits(planet,candidate,hostMassKg,r))continue;
  const stable=finalizeMoonOrbits(planet,candidate,hostMassKg,r);
  if(stable.length===count)return stable;
  if(stable.length>best.length)best=stable;
 }
 // If stochastic type choices exhausted their budget, make one conservative
 // final attempt with two low-mass regular moons. Their orbital distances are
 // still sampled only from the analytically feasible interval above.
 if(count===2){
  const fallback=[makeMoon(planet,0,2,r,"major",false,forceMutualPair),makeMoon(planet,1,2,r,"major",false,forceMutualPair)];
  if(fitStableTwoMoonOrbits(planet,fallback,hostMassKg,r)){
   const stable=finalizeMoonOrbits(planet,fallback,hostMassKg,r);
   if(stable.length===2)return stable;
  }
 }
 // If even the low-mass fallback cannot fit, the host has no room for the
 // requested pair under the adopted Roche/Hill/spacing screening criteria.
 return best;
}

function generateMoonSystems(planets,r,hostMassForPlanet){
 const handled=new Set();
 for(const planet of planets){
  const mutual=planet.mutualBinary;
  if(mutual){
   if(handled.has(mutual.id))continue;
   handled.add(mutual.id);
   const pair=planets.filter(item=>item.mutualBinary?.id===mutual.id);
   const primary=pair.find(item=>item.mutualBinary.componentIndex===0)||planet;
   const hostMassKg=hostMassForPlanet(primary);
   // A mutual binary is one satellite host: sample 0–2 moons once for the
   // combined pair, and place every satellite around its shared barycentre.
   primary.moons=generateMoons(primary,r,hostMassKg,true);
   for(const component of pair)if(component!==primary)component.moons=[];
  }else{
   planet.moons=generateMoons(planet,r,hostMassForPlanet(planet));
  }
 }
}

function makeRings(planet,r){
 if(planet.classification==="Ice giant"){
  // Uranus/Neptune-style rings are uncommon, narrow, faint, and ice-rich.
  if(r()>=.30)return null;
  const inner=planet.radiusM*between(r,1.28,1.46),outer=planet.radiusM*between(r,1.78,2.28);
  return{type:"thin icy ring system",composition:"water ice and dark dust",innerRadiusM:inner,outerRadiusM:outer,innerRadiusPlanetRadii:round(inner/planet.radiusM,4),outerRadiusPlanetRadii:round(outer/planet.radiusM,4),opticalDepth:round(between(r,.025,.14),3),opacity:round(between(r,.30,.58),3),albedo:[round(between(r,.70,.86),3),round(between(r,.80,.92),3),round(between(r,.88,.98),3)],tiltDeg:planet.axialTiltDeg,nodeDeg:round(Number(planet.axialTiltAzimuthDeg)||0,5)};
 }
 if(planet.classification!=="Gas giant")return null;
 // Prominent Saturn-style rings occur on a minority of gas giants.
 if(r()>=.42)return null;
 const inner=planet.radiusM*between(r,1.28,1.55),outer=planet.radiusM*between(r,2.35,3.75);
 return{type:"planetary ring system",innerRadiusM:inner,outerRadiusM:outer,innerRadiusPlanetRadii:round(inner/planet.radiusM,4),outerRadiusPlanetRadii:round(outer/planet.radiusM,4),opticalDepth:round(between(r,.18,.82),3),opacity:round(between(r,.58,.92),3),albedo:[round(between(r,.48,.72),3),round(between(r,.43,.64),3),round(between(r,.32,.5),3)],tiltDeg:planet.axialTiltDeg,nodeDeg:round(Number(planet.axialTiltAzimuthDeg)||0,5)};
}
function placeRingMoonlets(planet,r){
 if(!planet.rings||planet.classification!=="Gas giant"||r()>=.32)return;
 const candidates=(planet.moons||[]).filter(moon=>moon.minorSatellite&&(moon.moonType==="asteroid"||moon.moonType==="irregular"));
 if(!candidates.length)return;
 const moon=candidates[Math.floor(r()*candidates.length)],ring=planet.rings;
 const low=Math.max(ring.innerRadiusM*1.04,planet.radiusM+moon.radiusM*1.6);
 const high=ring.outerRadiusM*.96;
 if(!(high>low))return;
 // Dense, coherent moonlets can occupy gaps within the Roche-zone ring
 // environment; the current renderer depicts the body but not its cleared gap.
 moon.semiMajorAxisM=between(r,low,high);
 moon.eccentricity=round(between(r,.0002,.008),7);
 moon.inclinationDeg=round(between(r,.02,.8),6);
 const centralMass=Math.max(1,Number(planet.massKg)||C.MEARTH);
 const period=2*Math.PI*Math.sqrt(moon.semiMajorAxisM**3/(C.G*(centralMass+moon.massKg)));
 moon.orbitalPeriodSeconds=period;
 moon.orbitalPeriodDays=round(period/86400,6);
 moon.tidallyLocked=r()<.12;
 moon.rotationPeriodHours=moon.tidallyLocked?round(period/3600,4):round(between(r,5,36),4);
 moon.ringEmbedded=true;
 moon.ringGapRendered=false;
}
function planetAnalogueFor(planet){
 const kind=planet.classification||"Unknown";
 if(planet.isDwarfPlanet||kind==="Dwarf planet")return "Pluto-like";
 if(kind==="Gas giant")return planet.rings?"Saturn-like":"Jupiter-like";
 if(kind==="Ice giant")return "Ice giant";
 if(planet.isHabitableCandidate&&kind==="Rocky")return "Earth-like";
 if(kind==="Rocky"){
  const mass=Number(planet.massEarth)||0,temp=Number(planet.equilibriumTemperatureK)||0,pressure=Number(planet.surfacePressureBar)||0;
  // Mercury-like: small, strongly heated rocky worlds with little atmosphere.
  if(mass<=.3&&temp>=350&&pressure<=.2)return "Mercury-like";
  // Venus-like: a hot rocky world retained under a substantial greenhouse atmosphere.
  if(temp>=330&&pressure>=2&&(planet.atmosphereRegime==="dense-co2-greenhouse"||pressure>=5))return "Venus-like";
  // Mars-like: relatively small, cold rocky worlds.
  if(temp<=270&&mass<=.9)return "Mars-like";
  if(mass>=.75&&mass<=1.3&&temp>=245&&temp<=330&&pressure>=.2&&pressure<=2.5)return "Earth-like";
 }
 // For planets without a useful Solar System analogue, preserve their generated class.
 return kind;
}
function applyHabitableCandidateProfile(planet,index,star,r){
 const axis=planet.semiMajorAxisAU,temperature=planet.equilibriumTemperatureK;
 let kind="Rocky",massEarth=habitableRockyMass(r),radiusEarth=habitableRockyRadius(massEarth,r),habitabilityClass="Earth analogue";
 if(index>0){
  const q=r();
  if(q<.27){kind="Ocean world";massEarth=between(r,1.25,3.8);radiusEarth=massEarth**.27*between(r,1.12,1.22);habitabilityClass="Temperate ocean-world candidate";}
  else if(q<.36){kind="Hycean world";massEarth=between(r,2.2,5.8);radiusEarth=between(r,1.65,2.45);habitabilityClass="Temperate Hycean candidate";}
  else{massEarth=habitableRockyMass(r);radiusEarth=habitableRockyRadius(massEarth,r);habitabilityClass="Temperate terrestrial";}
 }
 const massKg=massEarth*C.MEARTH,radiusM=radiusEarth*C.REARTH,composition=makeComposition(kind,r,temperature),baseAtmosphere=makeAtmosphere(kind,temperature,r),surfaceRegime=surfaceRegimeFor(kind,temperature,composition);
 const iceCoverageFraction=iceCoverageFor(surfaceRegime,r),subsurfaceOceanPossible=composition.waterMassFraction>.16&&temperature<225&&r()<.68;
 const surfaceGravityMS2=C.G*massKg/(radiusM**2),surfacePalette=makeHabitableSurfaceProfile(star.type||"G",composition,r),atmosphere=makeHabitableAtmosphere(kind,surfacePalette,baseAtmosphere,r,surfaceGravityMS2);
 Object.assign(planet,{
  name:kind==="Ocean world"?"Ocean World Candidate":kind==="Hycean world"?"Hycean World Candidate":index===0?"Habitable World":"Habitable World "+(index+1),
  classification:kind,isHabitableCandidate:true,habitabilityClass,
  massKg,massEarth:round(massEarth,6),radiusM,radiusEarth:round(radiusEarth,6),
  meanDensityKgM3:round(massKg/((4/3)*Math.PI*radiusM**3),2),surfaceGravityMS2:round(surfaceGravityMS2,4),
  composition,surfaceRegime,thermalRegime:temperature>1200?"ultra-hot":temperature>500?"hot":temperature>250?"temperate":temperature>150?"cold":"cryogenic",
  iceCoverageFraction,subsurfaceOceanPossible,
  atmosphereRegime:atmosphere.regime,atmosphereComposition:atmosphere.composition,surfacePressureBar:atmosphere.surfacePressureBar,atmosphereBreathable:atmosphere.breathable===true,oxygenPartialPressureBar:atmosphere.oxygenPartialPressureBar,nitrogenPartialPressureBar:atmosphere.nitrogenPartialPressureBar,inspiredOxygenPartialPressureBar:atmosphere.inspiredOxygenPartialPressureBar,oxygenEnriched:atmosphere.oxygenEnriched===true,hyperoxic:atmosphere.hyperoxic===true,extremeHyperoxia:atmosphere.extremeHyperoxia===true,
  orbitalPeriodSeconds:2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*(star.massKg+massKg))),
  orbitalPeriodYears:round(2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*(star.massKg+massKg)))/C.YEAR,8),
  eccentricity:index===0?.0167:round(between(r,.005,.055),7),
  inclinationDeg:index===0?.00005:round(between(r,0,1.4),6),
  axialTiltDeg:index===0?23.44:round(between(r,8,35),4),
  rotationPeriodHours:index===0?23.9345:round(between(r,16,38),4),
  conservativeHabitableZone:Number(planet.incidentFluxEarth)>=.53&&Number(planet.incidentFluxEarth)<=1.1,
  surfacePalette
 });
 return planet;
}
function generateSingleSystem(options){
 const o=options||{},seed=String(o.seed||"world-001"),r=randomFrom(seed),type=o.starClass||"G",count=Math.max(3,Math.min(30,Math.round(Number(o.planetCount)||15))),age=Math.max(.2,Math.min(12,Number(o.ageGyr)||4.6)),star=makeStar(type,r,o.blackHoleMassSolar);
 // A black hole contributes no stellar light, but a mass-transferring donor does.
 // Keep the physical star record dark while using the donor luminosity for climate generation.
 const thermalLuminositySolar=star.isBlackHole&&Number.isFinite(Number(o.thermalLuminositySolar))?Math.max(0,Number(o.thermalLuminositySolar)):Math.max(0,Number(star.luminositySolar)||0);
 if(star.isBlackHole){star.spinDimensionless=BlackHolePhysics.clamp(Number(o.blackHoleSpin)||0,-0.998,0.998);star.iscoRadiusM=BlackHolePhysics.iscoRadiusInGravitationalRadii(star.spinDimensionless)*0.5*star.radiusM;}
 const thermalStar=thermalLuminositySolar===star.luminositySolar?star:{...star,luminositySolar:thermalLuminositySolar,type:star.isBlackHole&&thermalLuminositySolar>0?"K":star.type};
 const hz=star.isBlackHole?{innerAU:0,outerAU:0}:{innerAU:Math.sqrt(thermalLuminositySolar/1.1),outerAU:Math.sqrt(thermalLuminositySolar/.53)},habitableAxis=thermalLuminositySolar>0?Math.sqrt(thermalLuminositySolar):star.isBlackHole?1:Math.sqrt(thermalLuminositySolar);
 // Compact inner system, a temperate orbital band, then a wide outer system.
 const innerStart=.035*habitableAxis,innerEnd=.72*habitableAxis;
 const snowLineAU=2.7*habitableAxis,outerStart=3.2*habitableAxis,outerEnd=30*habitableAxis;
 // Randomize where the guaranteed Earth analogue sits among the inner worlds.
 // Leave at least one orbit for the distant outer system.
 const legacyMode=String(o.habitableWorldMode||"random");
 let configuredHabitableCount;
 if(o.habitableWorldCount!=null)configuredHabitableCount=Math.max(0,Math.round(Number(o.habitableWorldCount)||0));
 else if(legacyMode==="none"||legacyMode==="moon")configuredHabitableCount=0;
 else if(legacyMode.trim()!==""&&Number.isFinite(Number(legacyMode)))configuredHabitableCount=Math.max(0,Math.round(Number(legacyMode)));
 else{const q=r();configuredHabitableCount=q<.16?0:q<.80?1:q<.95?2:3;}
 const desiredHabitableCount=Math.min(count,configuredHabitableCount);
 if(o.deferPlanetGeneration){
  return{schemaVersion:1,generator:"seeded-system-initial-conditions",generatorVersion:14,seed,generatedAt:new Date().toISOString(),epoch:{julianDate:2451545,label:"J2000.0"},ageGyr:round(age,3),architecture:{type:"single-star",starCount:1},units:{canonical:"SI",distance:"m",mass:"kg",time:"s",derived:["AU","Earth radii","Earth masses","years"]},constants:{gravitationalConstantM3KgS2:C.G,astronomicalUnitM:C.AU,julianYearS:C.YEAR},stars:[star],planets:[],totalLuminositySolar:star.luminositySolar,habitableZone:{innerAU:round(hz.innerAU,6),outerAU:round(hz.outerAU,6),model:"Simplified conservative stellar-flux bounds; screening estimate, not a habitability prediction."},orbitalArchitecture:{innerZoneAU:{inner:round(innerStart,6),outer:round(innerEnd,6)},habitableOrbitsAU:[],outerRockyOrbitsAU:[],snowLineAU:round(snowLineAU,6),outerZoneAU:{inner:round(outerStart,6),outer:round(outerEnd,6)},model:"Planetary orbits will be generated after the complete stellar hierarchy and its stable orbital zones are established."},planetGenerationPlan:{count,habitableWorldCount:desiredHabitableCount,allowMutualPairs:o.allowMutualPairs!==false},limitations:["This is an initial-condition generator, not a protoplanetary-disk accretion simulation.","Planet classes, masses, radii, and orbit spacing are procedural estimates, not outputs of a validated formation model.","Bulk composition and atmosphere mixes are seeded scenario priors; mass and radius alone cannot uniquely determine an exoplanet interior or atmosphere.","Orbital periods use an isolated star-planet two-body Kepler model; perturbations from other bodies are not included.","Moon orbits and ring systems are procedural initial conditions; mutual perturbations, tidal evolution, and long-term N-body integration are not implemented."]};
 }
 const habitableIndex=Math.max(0,Math.min(count-2,count-desiredHabitableCount,Math.round((count-1)*between(r,.24,.43))));
 const extraCapacity=Math.max(0,count-habitableIndex-1);
 const extraHabitableCount=desiredHabitableCount>1?Math.min(desiredHabitableCount-1,extraCapacity):0;
 const habitableIndices=desiredHabitableCount?[habitableIndex]:[];
 for(let i=1;i<=extraHabitableCount;i++)habitableIndices.push(habitableIndex+i);
 const firstOuter=habitableIndex+extraHabitableCount+1,outerCount=count-firstOuter;
 // Some systems form an additional rocky body far beyond the habitable zone.
 const outerRockyIndex=outerCount>=2&&r()<.28?firstOuter+Math.floor(r()*outerCount):-1;
 const axes=new Array(count),habitableIndexSet=new Set(habitableIndices);
 for(let i=0;i<count;i++){
  let axis;
  if(i<habitableIndex){
   const t=(i+1)/Math.max(1,habitableIndex);
   axis=i===0&&r()<.28?between(r,.035,.075)*habitableAxis:innerStart*(innerEnd/innerStart)**t*between(r,.97,1.03);
   if(i>0)axis=Math.max(axis,axes[i-1]*1.28);
   axis=Math.min(axis,innerEnd);
  }else if(i===habitableIndex)axis=desiredHabitableCount?habitableAxis:innerStart*(innerEnd/innerStart)**((i+1)/Math.max(1,habitableIndex))*between(r,.97,1.03);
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
 const planets=axes.map((a,i)=>makePlanet(i,count,a,thermalStar,r,hz,habitableIndexSet.has(i)||i===outerRockyIndex?"Rocky":null));
 const earthMassKg=C.MEARTH,earthRadiusM=C.REARTH;
 const makeHabitableCandidate=(planet,index)=>{
  const axis=planet.semiMajorAxisAU,temperature=Math.round(278.5*thermalStar.luminositySolar**.25/Math.sqrt(axis));
  let kind="Rocky",massEarth=habitableRockyMass(r),radiusEarth=habitableRockyRadius(massEarth,r),habitabilityClass="Earth analogue";
  if(index>0){
   const q=r();
   if(q<.27){kind="Ocean world";massEarth=between(r,1.25,3.8);radiusEarth=massEarth**.27*between(r,1.12,1.22);habitabilityClass="Temperate ocean-world candidate";}
   else if(q<.36){kind="Hycean world";massEarth=between(r,2.2,5.8);radiusEarth=between(r,1.65,2.45);habitabilityClass="Temperate Hycean candidate";}
   else{massEarth=habitableRockyMass(r);radiusEarth=habitableRockyRadius(massEarth,r);habitabilityClass="Temperate terrestrial";}
  }
  const massKg=massEarth*C.MEARTH,radiusM=radiusEarth*C.REARTH;
  const composition=makeComposition(kind,r,temperature),baseAtmosphere=makeAtmosphere(kind,temperature,r);
  const surfaceRegime=surfaceRegimeFor(kind,temperature,composition);
  const thermalRegime=temperature>1200?"ultra-hot":temperature>500?"hot":temperature>250?"temperate":temperature>150?"cold":"cryogenic";
  const iceCoverageFraction=iceCoverageFor(surfaceRegime,r),subsurfaceOceanPossible=composition.waterMassFraction>.16&&temperature<225&&r()<.68;
  const surfaceGravityMS2=C.G*massKg/(radiusM**2),surfacePalette=makeHabitableSurfaceProfile(thermalStar.type,composition,r),atmosphere=makeHabitableAtmosphere(kind,surfacePalette,baseAtmosphere,r,surfaceGravityMS2);
  Object.assign(planet,{
   name:index===0?"Habitable World":kind==="Ocean world"?"Ocean World Candidate":kind==="Hycean world"?"Hycean World Candidate":"Habitable World "+(index+1),
   classification:kind,isHabitableCandidate:true,habitabilityClass,
   massKg,massEarth:round(massEarth,6),radiusM,radiusEarth:round(radiusEarth,6),
   meanDensityKgM3:round(massKg/((4/3)*Math.PI*radiusM**3),2),
   surfaceGravityMS2:round(surfaceGravityMS2,4),
   composition,surfaceRegime,thermalRegime,iceCoverageFraction,
   subsurfaceOceanPossible,
   atmosphereRegime:atmosphere.regime,atmosphereComposition:atmosphere.composition,surfacePressureBar:atmosphere.surfacePressureBar,atmosphereBreathable:atmosphere.breathable===true,oxygenPartialPressureBar:atmosphere.oxygenPartialPressureBar,nitrogenPartialPressureBar:atmosphere.nitrogenPartialPressureBar,inspiredOxygenPartialPressureBar:atmosphere.inspiredOxygenPartialPressureBar,oxygenEnriched:atmosphere.oxygenEnriched===true,hyperoxic:atmosphere.hyperoxic===true,extremeHyperoxia:atmosphere.extremeHyperoxia===true,
   semiMajorAxisM:axis*C.AU,semiMajorAxisAU:round(axis,9),
   orbitalPeriodSeconds:2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*(star.massKg+massKg))),
   orbitalPeriodYears:round(2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*(star.massKg+massKg)))/C.YEAR,8),
   eccentricity:index===0?.0167:round(between(r,.005,.055),7),
   inclinationDeg:index===0?.00005:round(between(r,0,1.4),6),
   axialTiltDeg:index===0?23.44:round(between(r,8,35),4),
   axialTiltAzimuthDeg:round(between(r,0,360),4),
   rotationPeriodHours:index===0?23.9345:round(between(r,16,38),4),
   equilibriumTemperatureK:temperature,incidentFluxEarth:round(thermalStar.luminositySolar/(axis*axis),6),
   conservativeHabitableZone:axis>=hz.innerAU&&axis<=hz.outerAU,
   surfacePalette
  });
 };
 habitableIndices.forEach((planetIndex,index)=>makeHabitableCandidate(planets[planetIndex],index));
 // Occasionally form a close habitable-world / super-Earth binary pair.
 if(o.allowMutualPairs!==false&&habitableIndices.length&&r()<.08){
  const primaryIndex=habitableIndex;
  const partnerIndex=primaryIndex+1<count&&!habitableIndexSet.has(primaryIndex+1)?primaryIndex+1:primaryIndex>0&&!habitableIndexSet.has(primaryIndex-1)?primaryIndex-1:-1;
  if(partnerIndex>=0){
   const habitable=planets[primaryIndex],partner=planets[partnerIndex],massEarth=between(r,2.2,5.2),radiusEarth=massEarth**.27*between(r,1.02,1.12),massKg=massEarth*C.MEARTH,radiusM=radiusEarth*C.REARTH,temp=habitable.equilibriumTemperatureK,composition=makeComposition("Super-Earth",r,temp);
   Object.assign(partner,{name:"Super-Earth Companion",classification:"Super-Earth",isHabitableCandidate:false,habitabilityClass:null,massKg,massEarth:round(massEarth,6),radiusM,radiusEarth:round(radiusEarth,6),meanDensityKgM3:round(massKg/((4/3)*Math.PI*radiusM**3),2),surfaceGravityMS2:round(C.G*massKg/radiusM**2,4),semiMajorAxisAU:habitable.semiMajorAxisAU,semiMajorAxisM:habitable.semiMajorAxisM,orbitalPeriodSeconds:habitable.orbitalPeriodSeconds,orbitalPeriodYears:habitable.orbitalPeriodYears,equilibriumTemperatureK:temp,incidentFluxEarth:habitable.incidentFluxEarth,composition,surfaceRegime:surfaceRegimeFor("Super-Earth",temp,composition),thermalRegime:habitable.thermalRegime,iceCoverageFraction:0,subsurfaceOceanPossible:false,atmosphereRegime:"secondary-atmosphere",atmosphereComposition:{hydrogen:.12,helium:.02,nitrogen:.68,carbonDioxide:.18},surfacePressureBar:between(r,1.2,8),conservativeHabitableZone:habitable.conservativeHabitableZone});
   partner.eccentricity=habitable.eccentricity;partner.inclinationDeg=habitable.inclinationDeg;partner.longitudeAscendingNodeDeg=habitable.longitudeAscendingNodeDeg;partner.argumentOfPeriapsisDeg=habitable.argumentOfPeriapsisDeg;partner.meanAnomalyAtEpochDeg=habitable.meanAnomalyAtEpochDeg;
   attachMutualPair(habitable,partner,r,"habitable-super-earth");
  }
 }
 if(o.allowMutualPairs!==false&&r()<.065&&!planets.some(p=>p.mutualBinary)){
  const pairIndex=habitableIndices.length?habitableIndex:Math.max(0,Math.min(count-2,1)),partnerIndex=pairIndex+1;
  if(partnerIndex<count){
   if(!habitableIndices.includes(partnerIndex)){
    const partner=planets[partnerIndex],axis=planets[pairIndex].semiMajorAxisAU,temp=Math.round(278.5*thermalStar.luminositySolar**.25/Math.sqrt(axis));
    const massEarth=between(r,.65,1.05),radiusEarth=massEarth**.27*between(r,.97,1.04),massKg=massEarth*C.MEARTH,radiusM=radiusEarth*C.REARTH;
    Object.assign(partner,{classification:"Rocky",isHabitableCandidate:false,habitabilityClass:null,massKg,massEarth:round(massEarth,6),radiusM,radiusEarth:round(radiusEarth,6),meanDensityKgM3:round(massKg/((4/3)*Math.PI*radiusM**3),2),surfaceGravityMS2:round(C.G*massKg/radiusM**2,4),semiMajorAxisAU:round(axis,9),semiMajorAxisM:axis*C.AU,equilibriumTemperatureK:temp,incidentFluxEarth:round(thermalStar.luminositySolar/(axis*axis),6),composition:makeComposition("Rocky",r,temp),surfaceRegime:"rocky",thermalRegime:"temperate",iceCoverageFraction:0,subsurfaceOceanPossible:false,atmosphereRegime:"secondary-atmosphere",atmosphereComposition:{nitrogen:.78,carbonDioxide:.18,argon:.04},surfacePressureBar:between(r,.45,1.3),conservativeHabitableZone:true});
   }
   const a=planets[pairIndex],b=planets[partnerIndex];
   b.semiMajorAxisAU=a.semiMajorAxisAU;b.semiMajorAxisM=a.semiMajorAxisM;b.orbitalPeriodSeconds=a.orbitalPeriodSeconds;b.orbitalPeriodYears=a.orbitalPeriodYears;b.eccentricity=a.eccentricity;b.inclinationDeg=a.inclinationDeg;b.longitudeAscendingNodeDeg=a.longitudeAscendingNodeDeg;b.argumentOfPeriapsisDeg=a.argumentOfPeriapsisDeg;b.meanAnomalyAtEpochDeg=a.meanAnomalyAtEpochDeg;
   attachMutualPair(a,b,r,"terrestrial-double");
  }
 }
 generateMoonSystems(planets,r,()=>star.massKg);
 for(const planet of planets){planet.rings=makeRings(planet,r);placeRingMoonlets(planet,r);}
 return{schemaVersion:1,generator:"seeded-system-initial-conditions",generatorVersion:14,seed,generatedAt:new Date().toISOString(),epoch:{julianDate:2451545,label:"J2000.0"},ageGyr:round(age,3),architecture:{type:"single-star",starCount:1},units:{canonical:"SI",distance:"m",mass:"kg",time:"s",derived:["AU","Earth radii","Earth masses","years"]},constants:{gravitationalConstantM3KgS2:C.G,astronomicalUnitM:C.AU,julianYearS:C.YEAR},stars:[star],habitableZone:{innerAU:round(hz.innerAU,6),outerAU:round(hz.outerAU,6),model:"Simplified conservative stellar-flux bounds; screening estimate, not a habitability prediction."},orbitalArchitecture:{innerZoneAU:{inner:round(innerStart,6),outer:round(innerEnd,6)},habitableOrbitsAU:habitableIndices.map(i=>round(planets[i].semiMajorAxisAU,6)),outerRockyOrbitsAU:planets.filter(p=>p.classification==="Rocky"&&!p.isHabitableCandidate&&p.semiMajorAxisAU>=outerStart).map(p=>round(p.semiMajorAxisAU,6)),snowLineAU:round(snowLineAU,6),outerZoneAU:{inner:round(outerStart,6),outer:round(outerEnd,6)},model:"Compact inner system, one guaranteed Earth analogue with occasional additional temperate worlds, occasional distant rocky planets, a gap around the approximate snow line, and a widely spaced outer system; procedural architecture rather than a formation simulation."},planets,limitations:["This is an initial-condition generator, not a protoplanetary-disk accretion simulation.","Planet classes, masses, radii, and orbit spacing are procedural estimates, not outputs of a validated formation model.", "Bulk composition and atmosphere mixes are seeded scenario priors; mass and radius alone cannot uniquely determine an exoplanet interior or atmosphere.","Orbital periods use an isolated star-planet two-body Kepler model; perturbations from other bodies are not included.","Moon orbits and ring systems are procedural initial conditions; mutual perturbations, tidal evolution, and long-term N-body integration are not implemented."]};
}

function criticalSTypeAU(binary,hostIndex){
 const stars=binary.stars,host=stars[hostIndex],companion=stars[1-hostIndex];
 const mu=companion.massKg/(host.massKg+companion.massKg),e=binary.eccentricity;
 const factor=.464-.38*mu-.631*e+.586*mu*e+.15*e*e-.198*mu*e*e;
 return Math.max(.01,factor*binary.semiMajorAxisAU);
}
function criticalPTypeAU(binary){
 const [a,b]=binary.stars,mu=Math.min(a.massKg,b.massKg)/(a.massKg+b.massKg),e=binary.eccentricity;
 const factor=1.60+5.10*e-2.22*e*e+4.12*mu-4.27*e*mu-5.09*mu*mu+4.61*e*e*mu*mu;
 return Math.max(.01,factor*binary.semiMajorAxisAU);
}
function binaryOrbit(stars,semiMajorAxisAU,eccentricity,phaseDeg){
 const [a,b]=stars,M=a.massKg+b.massKg,axis=semiMajorAxisAU*C.AU,period=2*Math.PI*Math.sqrt(axis**3/(C.G*M));
 const phase=(phaseDeg||0)*Math.PI/180;let E=phase;
 for(let i=0;i<8;i++)E-=(E-eccentricity*Math.sin(E)-phase)/(1-eccentricity*Math.cos(E));
 const x=axis*(Math.cos(E)-eccentricity),y=axis*Math.sqrt(1-eccentricity*eccentricity)*Math.sin(E),r=[x,y,0];
 const pA=r.map(v=>-v*b.massKg/M),pB=r.map(v=>v*a.massKg/M);
 a.positionM=pA;b.positionM=pB;
 return{semiMajorAxisM:axis,semiMajorAxisAU,eccentricity,meanAnomalyAtEpochDeg:phaseDeg||0,orbitalPeriodSeconds:period,orbitalPeriodDays:period/86400,relativePositionM:r};
}
function updatePlanetOrbit(planet,host,totalMassKg,luminositySolar,axisAU,hz){
 planet.semiMajorAxisAU=round(axisAU,9);planet.semiMajorAxisM=axisAU*C.AU;
 planet.hostStarId=host?host.id:null;planet.orbitType=host?"S-type":"P-type";
 const temperature=Math.round(278.5*Math.max(0,luminositySolar)**.25/Math.sqrt(axisAU));
 const flux=luminositySolar/(axisAU*axisAU);
 planet.equilibriumTemperatureK=temperature;
 planet.incidentFluxEarth=round(flux,6);
 planet.thermalRegime=temperature>1200?"ultra-hot":temperature>500?"hot":temperature>250?"temperate":temperature>150?"cold":"cryogenic";
 const composition=planet.composition||{};
 planet.surfaceRegime=surfaceRegimeFor(planet.classification,temperature,composition);
 const thermalRng=randomFrom(String(planet.id||planet.name||"planet")+"|thermal|"+temperature);
 planet.iceCoverageFraction=iceCoverageFor(planet.surfaceRegime,thermalRng);
 planet.subsurfaceOceanPossible=Number(composition.waterMassFraction)>.16&&temperature<225&&thermalRng()<.68;
 const baseAtmosphere=makeAtmosphere(planet.classification||"Rocky",temperature,thermalRng);
 const atmosphere=planet.isHabitableCandidate?makeHabitableAtmosphere(planet.classification||"Rocky",planet.surfacePalette,baseAtmosphere,thermalRng,planet.surfaceGravityMS2):baseAtmosphere;
 planet.atmosphereRegime=atmosphere.regime;
 planet.atmosphereComposition=atmosphere.composition;
 planet.surfacePressureBar=atmosphere.surfacePressureBar;
 if(planet.isHabitableCandidate){planet.atmosphereBreathable=atmosphere.breathable===true;planet.oxygenPartialPressureBar=atmosphere.oxygenPartialPressureBar;planet.nitrogenPartialPressureBar=atmosphere.nitrogenPartialPressureBar;planet.inspiredOxygenPartialPressureBar=atmosphere.inspiredOxygenPartialPressureBar;planet.oxygenEnriched=atmosphere.oxygenEnriched===true;planet.hyperoxic=atmosphere.hyperoxic===true;planet.extremeHyperoxia=atmosphere.extremeHyperoxia===true;}
 planet.conservativeHabitableZone=axisAU>=hz.innerAU&&axisAU<=hz.outerAU;
 planet.orbitalPeriodSeconds=2*Math.PI*Math.sqrt(planet.semiMajorAxisM**3/(C.G*totalMassKg));
 planet.orbitalPeriodYears=round(planet.orbitalPeriodSeconds/C.YEAR,8);
 planet.stabilityLimitAU=planet.orbitType==="S-type"?null:null;
}
function stabilizePlanetaryOrbits(system,seed){
 const planets=Array.isArray(system.planets)?system.planets:[];
 const stars=Array.isArray(system.stars)?system.stars:[];
 const hierarchy=system.stellarHierarchy||{};
 const criterion=3.5;
 const excluded=planet=>Boolean(planet.trojanOrbit)||planet.orbitingGroup==="trojan"||String(planet.orbitType||"").includes("Lagrange-point");
 const hostKey=planet=>{
  const group=String(planet.orbitingGroup||"");
  if(group)return group;
  const host=String(planet.hostStarId||"");
  return host?"star:"+host:"system";
 };
 const orbitType=planet=>String(planet.orbitType||"single-star");
 const groups=new Map();
 for(const planet of planets){
  if(!planet||excluded(planet))continue;
  const key=hostKey(planet)+"|"+orbitType(planet)+"|"+String(planet.hostStarId||"");
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(planet);
 }
 const starById=new Map(stars.map(star=>[star.id,star]));
 const maxPositive=values=>values.filter(value=>Number.isFinite(value)&&value>0).reduce((a,b)=>Math.max(a,b),0);
 const minPositive=values=>values.filter(value=>Number.isFinite(value)&&value>0).reduce((a,b)=>Math.min(a,b),Infinity);
 const moved=new Set(),reducedE=new Set(),issues=[];
 let orbitCount=0;
 const resolveCentralMass=(members,key)=>{
  const hostId=members.find(planet=>planet.hostStarId)?.hostStarId;
  if(hostId&&starById.has(hostId))return starById.get(hostId).massKg;
  const group=String(members[0]?.orbitingGroup||"");
  if(group==="central"&&Number(hierarchy.centralMassKg)>0)return hierarchy.centralMassKg;
  if(group==="system"&&Number(hierarchy.totalMassKg)>0)return hierarchy.totalMassKg;
  if(group&&starById.has(group))return starById.get(group).massKg;
  return stars.reduce((sum,star)=>sum+(Number(star.massKg)||0),0)||C.MSUN;
 };
 const resolveLuminosity=(planet,oldAxis)=>{
  const explicit=Number(planet.orbitalLuminositySolar);
  if(Number.isFinite(explicit)&&explicit>=0)return explicit;
  const oldFlux=Number(planet.incidentFluxEarth);
  if(Number.isFinite(oldFlux)&&oldFlux>=0)return oldFlux*oldAxis*oldAxis;
  const temperature=Number(planet.equilibriumTemperatureK)||0;
  return temperature>0?Math.pow(temperature/278.5,4)*oldAxis*oldAxis:0;
 };
 const refreshOrbit=(entry,axis,centralMassKg)=>{
  const oldAxis=Math.max(1e-9,entry.initialAxis);
  if(Math.abs(axis-oldAxis)<1e-10)return;
  for(const planet of entry.members){
   const luminosity=resolveLuminosity(planet,oldAxis);
   const background=Math.max(0,Number(planet.orbitalBackgroundFluxEarth)||0);
   const flux=Math.max(0,luminosity/(axis*axis)+background);
   planet.semiMajorAxisAU=round(axis,9);
   planet.semiMajorAxisM=axis*C.AU;
   planet.orbitalPeriodSeconds=2*Math.PI*Math.sqrt((planet.semiMajorAxisM**3)/(C.G*(centralMassKg+entry.mass)));
   planet.orbitalPeriodYears=round(planet.orbitalPeriodSeconds/C.YEAR,8);
   planet.incidentFluxEarth=round(flux,6);
   planet.equilibriumTemperatureK=Math.round(278.5*Math.pow(flux,.25));
   planet.thermalRegime=planet.equilibriumTemperatureK>1200?"ultra-hot":planet.equilibriumTemperatureK>500?"hot":planet.equilibriumTemperatureK>250?"temperate":planet.equilibriumTemperatureK>150?"cold":"cryogenic";
   planet.surfaceRegime=surfaceRegimeFor(planet.classification,planet.equilibriumTemperatureK,planet.composition||{});
   const thermalRng=randomFrom(String(seed)+"|orbital-placement|"+String(planet.id||planet.name||"planet"));
   planet.iceCoverageFraction=iceCoverageFor(planet.surfaceRegime,thermalRng);
   planet.subsurfaceOceanPossible=Number(planet.composition?.waterMassFraction)>.16&&planet.equilibriumTemperatureK<225&&thermalRng()<.68;
   planet.conservativeHabitableZone=flux>=.53&&flux<=1.1;
  }
  entry.axis=axis;
  moved.add(entry.key);
 };
 for(const [key,members] of groups){
  const orbitMembers=new Map();
  for(const planet of members){
   const pairId=planet.mutualBinary?.id?"mutual:"+planet.mutualBinary.id:planet.dwarfPairId?"dwarf:"+planet.dwarfPairId:"body:"+planet.id;
   if(!orbitMembers.has(pairId))orbitMembers.set(pairId,[]);
   orbitMembers.get(pairId).push(planet);
  }
  const entries=[...orbitMembers.entries()].map(([id,bodyGroup])=>{
   const mass=bodyGroup.reduce((sum,planet)=>sum+Math.max(0,Number(planet.massKg)||0),0);
   const axis=bodyGroup.reduce((sum,planet)=>sum+(Number(planet.semiMajorAxisAU)||0),0)/bodyGroup.length;
   return{
    key:key+"|"+id,members:bodyGroup,mass,axis,initialAxis:axis,
    eccentricity:Math.max(...bodyGroup.map(planet=>clamp(Number(planet.eccentricity)||0,0,.8))),
    habitable:bodyGroup.some(planet=>planet.isHabitableCandidate),
    hasSatellites:bodyGroup.some(planet=>Array.isArray(planet.moons)&&planet.moons.length>0),
    minAxis:maxPositive(bodyGroup.map(planet=>Number(planet.stabilityInnerLimitAU))),
    maxAxis:minPositive(bodyGroup.map(planet=>Number(planet.stabilityOuterLimitAU)))
   };
  }).sort((a,b)=>a.axis-b.axis);
  orbitCount+=entries.length;
  if(entries.length<2)continue;
  const centralMassKg=resolveCentralMass(members,key);
  const example=members[0],type=orbitType(example),host=starById.get(example.hostStarId)||starById.get(String(example.orbitingGroup||""));
  const luminosity=host?.luminositySolar??(Number(hierarchy.centralLuminositySolar)||Number(system.totalLuminositySolar)||stars.reduce((sum,star)=>sum+(Number(star.luminositySolar)||0),0));
  const defaultInner=Math.max(.006,(Number(host?.radiusM)||0)/C.AU*8,.025*Math.sqrt(Math.max(0,Number(luminosity)||0)));
  const fallbackOuter=Math.max(30*Math.sqrt(Math.max(0,Number(luminosity)||0)),entries[entries.length-1].axis*1.08);
  let minimum=maxPositive(entries.map(entry=>entry.minAxis))||defaultInner;
  let maximum=minPositive(entries.map(entry=>entry.maxAxis));
  const stability=maxPositive(members.map(planet=>Number(planet.stabilityLimitAU)));
  if(!Number.isFinite(maximum)){
   if(type==="S-type"&&stability>0)maximum=stability;
   else if(type==="P-type")maximum=Math.max(fallbackOuter,stability*8,entries[entries.length-1].axis*1.35);
   else maximum=fallbackOuter;
  }
  if(type==="P-type"&&!entries.some(entry=>entry.minAxis>0)&&stability>0)minimum=Math.max(minimum,stability*1.18);
  // The outermost circumsystem zone has no stellar companion imposing an
  // outer stability edge. Its initially sampled extent is a soft population
  // band, so widen it when the requested count needs more stable orbital room.
  if(type==="P-type"&&String(example.orbitingGroup||"")==="system"){
   maximum=Math.max(maximum,minimum*8,entries[entries.length-1].axis*1.5);
  }
  if(type==="P-type"&&String(example.orbitingGroup||"")!=="central")maximum=Infinity;
  const hillFactor=(a,b)=>Math.cbrt((Math.max(0,a.mass)+Math.max(0,b.mass))/(3*centralMassKg));
  const requiredOuter=(inner,outer)=>{
   const halfGap=criterion*.5*hillFactor(inner,outer);
   const denominator=1-outer.eccentricity-halfGap;
   if(denominator<=0)return Infinity;
   return inner.axis*(1+inner.eccentricity+halfGap)/denominator;
  };
  const runPlacement=relaxEccentricity=>{
   for(const entry of entries){
    entry.axis=entry.initialAxis;
    if(relaxEccentricity){
     const lowered=Math.min(entry.eccentricity,.012);
     if(lowered<entry.eccentricity){
      entry.eccentricity=lowered;
      for(const planet of entry.members){planet.eccentricity=round(lowered,7);reducedE.add(entry.key);}
     }
    }
   }
   if(entries.length)entries[0].axis=Math.max(entries[0].axis,minimum);
   let overflow=entries.some(entry=>entry.axis>maximum+1e-9),failedPairs=0;
   for(let i=1;i<entries.length;i++){
    const inner=entries[i-1],outer=entries[i],required=requiredOuter(inner,outer);
    if(outer.axis+1e-10>=required)continue;
    // Preserve a designated habitable orbit where possible by moving its
    // non-habitable inner neighbour inward, but never shrink a moon-bearing orbit.
    if(outer.habitable&&!inner.habitable&&!inner.hasSatellites){
     const halfGap=criterion*.5*hillFactor(inner,outer);
     const denominator=1+inner.eccentricity+halfGap;
     const allowedInner=outer.axis*(1-outer.eccentricity-halfGap)/denominator;
     const floor=Math.max(minimum,inner.minAxis||0);
     if(Number.isFinite(allowedInner)&&allowedInner>=floor){
      inner.axis=Math.min(inner.axis,allowedInner);
      continue;
     }
    }
    outer.axis=Math.max(outer.axis,required);
    if(outer.axis>maximum+1e-9)overflow=true;
   }
   for(let i=1;i<entries.length;i++){
    if(entries[i].axis+1e-9<requiredOuter(entries[i-1],entries[i]))failedPairs++;
   }
   return{overflow,failedPairs};
  };
  let result=runPlacement(false);
  if(result.overflow||result.failedPairs)result=runPlacement(true);
  for(const entry of entries){
   const axis=entry.axis;
   if(axis>entry.initialAxis+1e-10||axis<entry.initialAxis-1e-10)refreshOrbit(entry,axis,centralMassKg);
   else entry.axis=axis;
  }
  if(result.failedPairs||result.overflow){
   let remaining=0;
   for(let i=1;i<entries.length;i++)if(entries[i].axis+1e-9<requiredOuter(entries[i-1],entries[i]))remaining++;
   const beyondOuterBoundary=entries.some(entry=>entry.axis>maximum+1e-8);
   if(remaining||beyondOuterBoundary){
    issues.push({group:key,orbitCount:entries.length,failedAdjacentPairs:remaining,beyondOuterBoundary,innerBoundaryAU:round(minimum,6),outerBoundaryAU:Number.isFinite(maximum)?round(maximum,6):null});
   }
  }
 }
 return{
  model:"Adjacent-orbit radial clearance using the mutual Hill radius; screening criterion, not an N-body stability proof",
  criterionMutualHillRadii:criterion,
  groupCount:groups.size,
  distinctOrbits:orbitCount,
  adjustedOrbits:moved.size,
  eccentricityRelaxations:reducedE.size,
  crowdedGroups:issues,
  passed:issues.length===0
 };
}
function refinalizeMoonOrbitsAfterPlanetPlacement(system,seed){
 const stars=Array.isArray(system.stars)?system.stars:[];
 const hierarchy=system.stellarHierarchy||{};
 let parentCount=0,moonCountBefore=0,moonCountAfter=0;
 const removed=[];
 for(const planet of system.planets||[]){
  if(!Array.isArray(planet.moons)||!planet.moons.length)continue;
  const host=stars.find(star=>star.id===planet.hostStarId);
  const group=String(planet.orbitingGroup||"");
  const hostMass=host?.massKg||(group==="central"?hierarchy.centralMassKg:group==="system"?hierarchy.totalMassKg:stars.reduce((sum,star)=>sum+(Number(star.massKg)||0),0));
  if(!(hostMass>0))continue;
  const before=planet.moons.length;
  const rng=randomFrom(String(seed)+"|final-moon-orbits|"+String(planet.id));
  planet.moons=finalizeMoonOrbits(planet,planet.moons,hostMass,rng,true);
  parentCount++;moonCountBefore+=before;moonCountAfter+=planet.moons.length;
  if(planet.moons.length<before)removed.push({planetId:planet.id,requested:before,placed:planet.moons.length});
 }
 return{parentsRechecked:parentCount,moonsBefore:moonCountBefore,moonsAfter:moonCountAfter,unplacedMoons:removed};
}
function makeHabitableMoonSurfaceProfile(starType,composition,r){
 const profile=makeHabitableSurfaceProfile(starType,composition,r);
 profile.renderClass=0;
 profile.lifeType="green chlorophyll-like biosphere";
 profile.oceanType="blue water";
 profile.landType="green vegetation and mineral continents";
 profile.vegetationCoverageFraction=between(r,.30,.66);
 return profile;
}
function makeHabitableExomoon(parent,index,r,centralMassKg,starType="G"){
 const massEarth=habitableRockyMass(r),radiusEarth=habitableRockyRadius(massEarth,r),massKg=massEarth*C.MEARTH,radiusM=radiusEarth*C.REARTH,density=massKg/((4/3)*Math.PI*radiusM**3);
 const hillRadius=parent.semiMajorAxisM*Math.cbrt(parent.massKg/(3*centralMassKg));
 const roche=2.44*parent.radiusM*Math.cbrt(Math.max(parent.meanDensityKgM3,300)/Math.max(density,300));
 const stableOuter=.35*hillRadius;
 const minimumOrbit=Math.min(stableOuter,Math.max(5.8*parent.radiusM,roche*1.4));
 const preferredOrbit=Math.min(stableOuter,parent.radiusM*between(r,16,20));
 const semiMajorAxisM=Math.max(minimumOrbit,preferredOrbit);
 const period=2*Math.PI*Math.sqrt(semiMajorAxisM**3/(C.G*(parent.massKg+massKg)));
 const gravity=C.G*massKg/(radiusM*radiusM),temperature=Math.max(240,Math.min(310,Number(parent.equilibriumTemperatureK)||278));
 const scaleHeight=287.05*temperature/gravity;
 const composition=makeComposition("Rocky",r,temperature),surfacePalette=makeHabitableMoonSurfaceProfile(starType,composition,r);
 const atmosphere=makeHabitableAtmosphere("Rocky",surfacePalette,null,r,gravity);
 return{id:"moon-"+parent.id+"-habitable",name:"Habitable Moon",parentPlanetId:parent.id,classification:"Earth-sized habitable exomoon candidate",moonType:"habitable-terrestrial",material:"rocky",isHabitableCandidate:true,habitabilityClass:"Earth-like exomoon candidate",massKg,massEarth:round(massEarth,8),radiusM,radiusEarth:round(radiusEarth,8),meanDensityKgM3:round(density,1),surfaceGravityMS2:round(gravity,4),surfaceTemperatureK:temperature,equilibriumTemperatureK:temperature,atmosphereType:1,atmosphereRegime:atmosphere.regime,atmosphereComposition:atmosphere.composition,atmospherePressureBar:atmosphere.surfacePressureBar,surfacePressureBar:atmosphere.surfacePressureBar,atmosphereBreathable:atmosphere.breathable,oxygenPartialPressureBar:atmosphere.oxygenPartialPressureBar,nitrogenPartialPressureBar:atmosphere.nitrogenPartialPressureBar,atmosphereInspiredOxygenPartialPressureBar:atmosphere.inspiredOxygenPartialPressureBar,inspiredOxygenPartialPressureBar:atmosphere.inspiredOxygenPartialPressureBar,oxygenEnriched:atmosphere.oxygenEnriched,hyperoxic:atmosphere.hyperoxic,extremeHyperoxia:atmosphere.extremeHyperoxia,atmosphereScaleHeightM:scaleHeight,atmosphereTopAltitudeM:12*scaleHeight,semiMajorAxisM,orbitalPeriodSeconds:period,orbitalPeriodDays:round(period/86400,6),eccentricity:round(between(r,.001,.035),6),inclinationDeg:round(between(r,0,1.2),5),longitudeAscendingNodeDeg:round(between(r,0,360),5),argumentOfPeriapsisDeg:round(between(r,0,360),5),meanAnomalyAtEpochDeg:round(between(r,0,360),5),rotationPeriodHours:round(period/3600,4),tidallyLocked:true,surfacePalette,composition,surfaceRegime:"rocky",iceCoverageFraction:0,barycentreDistanceM:semiMajorAxisM*massEarth/(parent.massEarth+massEarth),barycentreOutsideParent:semiMajorAxisM*massEarth/(parent.massEarth+massEarth)>parent.radiusM,stability:{hillRadiusM:hillRadius,rocheLimitM:roche,moonOrbitHillFraction:semiMajorAxisM/hillRadius,stableWithinApproximateHillSphere:semiMajorAxisM<.3*hillRadius}};
}
function applyHabitableMoonScenario(system){
 const eligible=system.planets.filter(p=>!p.mutualBinary&&!p.isHabitableMoonHost&&!p.isDwarfPlanet&&p.orbitingGroup!=="system");
 let parent=eligible.filter(p=>p.isHabitableCandidate).sort((a,b)=>(b.equilibriumTemperatureK||0)-(a.equilibriumTemperatureK||0))[0]||eligible.sort((a,b)=>(b.equilibriumTemperatureK||0)-(a.equilibriumTemperatureK||0))[0];
 if(!parent)return system;
 // The checkbox is an explicit scenario request: reserve one world for a hot giant host,
 // even when the normal habitable-world allocation produced no eligible candidate.
 const rng=randomFrom(system.seed+"|habitable-exomoon");
 parent.isHabitableCandidate=false;parent.habitabilityClass=null;
 const host=parent.hostStarId?system.stars.find(star=>star.id===parent.hostStarId):null;
 const hierarchy=system.stellarHierarchy||{},centralOrbit=parent.orbitingGroup==="central",systemOrbit=parent.orbitingGroup==="system";
 const hostLuminosity=host?.luminositySolar||(centralOrbit?hierarchy.centralLuminositySolar:systemOrbit?hierarchy.totalLuminositySolar:null)||system.totalLuminositySolar||1;
 const targetFlux=2.2,targetTemperature=Math.round(278.5*targetFlux**.25);
 const targetAxis=Math.sqrt(hostLuminosity/targetFlux);
 if(Number.isFinite(targetAxis)&&targetAxis>0){
  const stableLimit=Number(parent.stabilityLimitAU)||Infinity,maximumStableAxis=stableLimit*.78,minimumStableAxis=Math.max(0,Number(parent.stabilityInnerLimitAU)||0);
  const axis=maximumStableAxis>minimumStableAxis?clamp(targetAxis,minimumStableAxis,maximumStableAxis):Math.min(targetAxis,maximumStableAxis);
  if(axis>0){
   parent.semiMajorAxisAU=round(axis,9);parent.semiMajorAxisM=axis*C.AU;
   const massForOrbit=host?.massKg||(centralOrbit?hierarchy.centralMassKg:systemOrbit?hierarchy.totalMassKg:null)||system.stars.reduce((sum,star)=>sum+star.massKg,0);
   parent.orbitalPeriodSeconds=2*Math.PI*Math.sqrt(parent.semiMajorAxisM**3/(C.G*massForOrbit));
   parent.orbitalPeriodYears=round(parent.orbitalPeriodSeconds/C.YEAR,8);
   parent.incidentFluxEarth=round(hostLuminosity/(axis*axis),6);
   parent.equilibriumTemperatureK=Math.max(targetTemperature,Math.round(278.5*parent.incidentFluxEarth**.25));
   parent.thermalRegime="hot";
  }
 }
 const massEarth=between(rng,145,245),radiusEarth=between(rng,10.2,11.8),massKg=massEarth*C.MEARTH,radiusM=radiusEarth*C.REARTH;
 Object.assign(parent,{name:"Habitable Moon Host",classification:"Gas giant",isHabitableCandidate:false,isHabitableMoonHost:true,habitabilityClass:null,massKg,massEarth:round(massEarth,5),radiusM,radiusEarth:round(radiusEarth,5),meanDensityKgM3:round(massKg/((4/3)*Math.PI*radiusM**3),1),surfaceGravityMS2:round(C.G*massKg/radiusM**2,4),composition:makeComposition("Gas giant",rng,parent.equilibriumTemperatureK),surfaceRegime:"deep-atmosphere",thermalRegime:parent.thermalRegime,iceCoverageFraction:0,subsurfaceOceanPossible:false,atmosphereRegime:"hydrogen-helium",atmosphereComposition:{hydrogen:.87,helium:.12,methane:.01},surfacePressureBar:null});
 const centralMass=host?host.massKg:(centralOrbit?hierarchy.centralMassKg:systemOrbit?hierarchy.totalMassKg:null)||system.stars.reduce((sum,star)=>sum+star.massKg,0);
 // Rebuild the normal satellite system after changing the former terrestrial planet into a giant.
 // This prevents its moons from retaining Earth-sized orbital distances around a Jupiter-sized host.
 const regularMoons=generateMoons(parent,rng,centralMass);
 const moon=makeHabitableExomoon(parent,0,rng,centralMass,host?.type||system.stars[0]?.type||"G");
 parent.moons=finalizeMoonOrbits(parent,[...regularMoons,moon],centralMass,rng);
 parent.rings=makeRings(parent,rng);
 system.habitableExomoon={parentPlanetId:parent.id,moonId:moon.id,hostStarId:parent.hostStarId||null,orbitType:parent.orbitType||"single-star"};
 system.habitableZone.model+=" A designated gas giant hosts an Earth-sized habitable-moon scenario.";
 return system;
}
function generateBinarySystem(options){
 const o=options||{},seed=String(o.seed||"world-001"),rngMode=randomFrom(seed+"|architecture");
 let mode=o.binaryMode||"single";
 if(mode==="random"){const q=rngMode();mode=q<.62?"single":q<.77?"equal-mass":q<.91?"massive-primary-dwarf":"star-brown-dwarf";}
 if(mode==="star-brown-dwarf"){
  const primarySystem=generateSingleSystem({...o,binaryMode:"single"}),primary=primarySystem.stars[0],rng=randomFrom(seed+"|brown-dwarf-binary"),secondary=makeBrownDwarf(rng);
  const stars=[primary,secondary],totalMass=stars.reduce((sum,star)=>sum+star.massKg,0),totalLum=stars.reduce((sum,star)=>sum+star.luminositySolar,0);
  const eccentricity=between(rng,.025,.14),separation=between(rng,12,25),phase=between(rng,0,360),binaryOrbitData=binaryOrbit(stars,separation,eccentricity,phase);
  const binary={type:"stellar-brown-dwarf",label:"Star + brown dwarf companion",semiMajorAxisAU:separation,eccentricity,primaryMassRatio:primary.massKg/totalMass,stabilityModel:"Holman-Wiegert empirical coplanar S/P-type critical-orbit fit",circumprimaryCriticalAU:0,circumsecondaryCriticalAU:0,circumbinaryCriticalAU:0};
  binary.circumprimaryCriticalAU=criticalSTypeAU({...binary,stars},0);binary.circumsecondaryCriticalAU=criticalSTypeAU({...binary,stars},1);binary.circumbinaryCriticalAU=criticalPTypeAU({...binary,stars});
  const hz={innerAU:Math.sqrt(totalLum/1.1),outerAU:Math.sqrt(totalLum/.53)};
  for(let i=0;i<primarySystem.planets.length;i++){
   const p=primarySystem.planets[i],original=p.semiMajorAxisAU;
   if(original<binary.circumprimaryCriticalAU*.90){
    updatePlanetOrbit(p,primary,primary.massKg,primary.luminositySolar,original,{innerAU:Math.sqrt(primary.luminositySolar/1.1),outerAU:Math.sqrt(primary.luminositySolar/.53)});
    p.stabilityLimitAU=binary.circumprimaryCriticalAU;
   }else{
    const preceding=primarySystem.planets.slice(0,i).filter(q=>q.orbitType==="P-type").length,axis=Math.max(binary.circumbinaryCriticalAU*(1.18+preceding*.42),original);
    updatePlanetOrbit(p,null,totalMass,totalLum,axis,hz);p.stabilityLimitAU=binary.circumbinaryCriticalAU;
   }
  }
  primarySystem.stars=stars;primarySystem.totalLuminositySolar=totalLum;primarySystem.binary={...binary,...binaryOrbitData};primarySystem.architecture={type:"stellar-brown-dwarf",starCount:2,planetaryOrbit:"circumprimary-and-circumbinary"};
  primarySystem.habitableZones=[{starId:primary.id,innerAU:Math.sqrt(primary.luminositySolar/1.1),outerAU:Math.sqrt(primary.luminositySolar/.53)}];
  primarySystem.habitableZone.model="Primary-star flux; brown-dwarf companion included as a substellar perturber and faint infrared source.";
  primarySystem.orbitalArchitecture.model="Stellar primary with a 13–68 Jupiter-mass brown-dwarf companion; planetary orbits screened with empirical S/P-type boundaries.";
  if(o.habitableMoon||o.habitableWorldMode==="moon")applyHabitableMoonScenario(primarySystem);
  return primarySystem;
 }

 if(mode==="black-hole-siphon"){
  const rng=randomFrom(seed+"|black-hole-supergiant-binary");
  const blackHoleMassSolar=Number(o.blackHoleMassSolar)||8;
  const initialPrimaryMassSolar=Math.max(blackHoleMassSolar*2.35,12);
  const donorRoll=rng(),donorEvolution=donorRoll<0.48?"supergiant":donorRoll<0.80?"bright-giant":"main-sequence";
  const rawFraction=donorEvolution==="supergiant"?[0.80,0.94]:donorEvolution==="bright-giant"?[0.60,0.78]:[0.36,0.58];
  // Keep symmetric instantaneous mass loss below the binary-disruption limit.
  const survivorFraction=Math.max(0.24,1-2*blackHoleMassSolar/initialPrimaryMassSolar+0.06);
  const secondaryFractionMin=Math.min(0.93,Math.max(rawFraction[0],survivorFraction));
  const secondaryFractionMax=Math.min(0.97,Math.max(rawFraction[1],secondaryFractionMin+0.06));
  const initialSecondaryMassSolar=initialPrimaryMassSolar*between(rng,secondaryFractionMin,secondaryFractionMax);
  const donor=makeStar("O",rng);
  donor.id="star-02";donor.name=donorEvolution==="supergiant"?"Surviving supergiant companion":donorEvolution==="bright-giant"?"Bright-giant companion":"Main-sequence companion";
  donor.type="mass-transfer-donor";donor.isMassTransferDonor=true;
  const retainedFraction=donorEvolution==="supergiant"?between(rng,0.80,0.94):donorEvolution==="bright-giant"?between(rng,0.88,0.98):between(rng,0.96,0.995);
  donor.massSolar=round(initialSecondaryMassSolar*retainedFraction,6);donor.massKg=donor.massSolar*C.MSUN;
  if(donorEvolution==="supergiant"){
   donor.radiusSolar=clamp(between(rng,18,46)*Math.sqrt(donor.massSolar/20),14,125);
   donor.luminositySolar=clamp(42000*Math.pow(donor.massSolar/18,1.65),12000,2500000);
  }else if(donorEvolution==="bright-giant"){
   donor.radiusSolar=clamp(between(rng,5.5,14)*Math.sqrt(donor.massSolar/10),4.5,32);
   donor.luminositySolar=clamp(6000*Math.pow(donor.massSolar/10,2.1),1500,400000);
  }else{
   donor.radiusSolar=clamp(Math.pow(donor.massSolar,0.68)*between(rng,0.94,1.06),1.8,14);
   donor.luminositySolar=clamp(1.1*Math.pow(donor.massSolar,3.5),20,250000);
  }
  donor.radiusSolar=round(donor.radiusSolar,6);donor.radiusM=donor.radiusSolar*C.RSUN;
  donor.luminositySolar=round(donor.luminositySolar,3);donor.luminosityW=donor.luminositySolar*C.LSUN;
  donor.effectiveTemperatureK=Math.round(5772*Math.pow(donor.luminositySolar/(donor.radiusSolar*donor.radiusSolar),0.25));
  donor.spectralType=donorEvolution==="supergiant"?(donor.effectiveTemperatureK>30000?"O2 Ia":donor.effectiveTemperatureK>22000?"O9 Ia":donor.effectiveTemperatureK>17000?"B0 Ia":"B1 Ia"):
   donorEvolution==="bright-giant"?(donor.effectiveTemperatureK>18000?"B2 III":donor.effectiveTemperatureK>11000?"A0 III":"F0 III"):
   donor.effectiveTemperatureK>30000?"O7 V":donor.effectiveTemperatureK>20000?"B1 V":donor.effectiveTemperatureK>12000?"B8 V":"A5 V";
  donor.stellarClass=donorEvolution==="supergiant"?"Evolved massive supergiant · surviving initially smaller secondary":
   donorEvolution==="bright-giant"?"Evolved bright giant · surviving initially smaller secondary":
   "Massive main-sequence star · surviving initially smaller secondary";
  const system=generateSingleSystem({...o,binaryMode:"single",starClass:"black-hole",thermalLuminositySolar:donor.luminositySolar}),hole=system.stars[0];
  const spin=BlackHolePhysics.clamp(Number(o.blackHoleSpin)||0,-0.998,0.998);
  hole.spinDimensionless=spin;hole.iscoRadiusM=BlackHolePhysics.iscoRadiusInGravitationalRadii(spin)*0.5*hole.radiusM;
  const stars=[hole,donor],totalMass=stars.reduce((sum,star)=>sum+star.massKg,0),totalLum=stars.reduce((sum,star)=>sum+star.luminositySolar,0);
  const q=donor.massKg/hole.massKg,donorRocheFraction=BlackHolePhysics.rocheLobeFraction(q);
  const intendedFeeding=rng()<0.76;
  const fillFactor=intendedFeeding?between(rng,0.78,0.92):between(rng,0.36,0.58);
  const separationM=donor.radiusM/(donorRocheFraction*fillFactor),separation=separationM/C.AU;
  const accretorRocheFraction=BlackHolePhysics.rocheLobeFraction(1/q);
  const accretionDiskOuterRadiusM=Math.max(hole.radiusM*28,separationM*Math.min(0.88*accretorRocheFraction,0.58/(1+q)));
  const eccentricity=between(rng,0.0001,0.003),phase=between(rng,0,360),orbit=binaryOrbit(stars,separation,eccentricity,phase);
  const windRateBase=donorEvolution==="supergiant"?between(rng,0.8e-6,3.0e-6)*Math.pow(donor.massSolar/20,1.5):
   donorEvolution==="bright-giant"?between(rng,0.08e-6,0.55e-6)*Math.pow(donor.massSolar/10,1.4):
   between(rng,0.006e-6,0.05e-6)*Math.pow(donor.massSolar/8,2.1);
  const windMassLossRateSolarPerYear=windRateBase*(intendedFeeding?1:between(rng,0.015,0.08));
  const windVelocityMS=donorEvolution==="supergiant"?between(rng,350000,650000):donorEvolution==="bright-giant"?between(rng,450000,850000):between(rng,900000,1800000);
  const orbitalVelocityMS=Math.sqrt(C.G*totalMass/separationM);
  const donorRemainingLifeYears=donorEvolution==="supergiant"?Math.max(0.25e6,Math.min(1.8e6,between(rng,0.45e6,1.6e6)*Math.sqrt(20/donor.massSolar))):
   donorEvolution==="bright-giant"?between(rng,1.5e6,7.0e6)*Math.sqrt(10/donor.massSolar):
   between(rng,15e6,80e6)*Math.sqrt(8/donor.massSolar);
  const donorEnvelopeMassSolar=donorEvolution==="supergiant"?between(rng,4,9)*Math.sqrt(donor.massSolar/20):
   donorEvolution==="bright-giant"?between(rng,1,4)*Math.sqrt(donor.massSolar/10):between(rng,0.1,0.8)*Math.sqrt(donor.massSolar/8);
  const accretion=BlackHolePhysics.deriveAccretionState({
   mode:"focused-wind",blackHoleMassSolar:hole.massSolar,spin,separationM,
   windMassLossRateKgS:windMassLossRateSolarPerYear*C.MSUN/C.YEAR,
   windVelocityMS,orbitalVelocityMS,focusFactor:2.5,
   donorEnvelopeMassSolar,donorRemainingLifeYears
  });
  const feedingEnabled=intendedFeeding&&accretion.eddingtonRatio>0.002;
  const primaryLifetimeMyr=Math.max(3.0,Math.min(18.0,7.0*Math.pow(initialPrimaryMassSolar/35,-0.8)*between(rng,0.90,1.10))),postCollapseAgeMyr=between(rng,0.25,1.1);
  const stability=BlackHolePhysics.classifyMassTransfer({massRatio:q,mode:"focused-wind",rocheFillFactor:fillFactor,envelopeType:"radiative"});
  const binary={
   type:donorEvolution==="supergiant"?"black-hole-supergiant-wind-fed":"black-hole-stellar-companion-wind-fed",
   label:"Black hole + "+(donorEvolution==="supergiant"?"supergiant":donorEvolution==="bright-giant"?"bright giant":"main-sequence")+" companion",
   semiMajorAxisAU:separation,eccentricity,primaryMassRatio:hole.massKg/totalMass,
   stabilityModel:"Detached, focused-wind / wind-Roche-lobe overflow configuration; avoids requiring runaway Roche-lobe overflow.",
   survivedPrimaryCollapse:true,postCollapseAgeMyr:round(postCollapseAgeMyr,4),
   postCollapseBinarySurvivalEstimateMyr:round(Math.max(0.8,Math.min(5.0,accretion.estimatedDonorPhaseYears/1e6+between(rng,0.5,2.0))),3),
   circumbinaryCriticalAU:0
  };
  binary.circumbinaryCriticalAU=criticalPTypeAU({...binary,stars});
  binary.massTransfer={
   blackHoleId:hole.id,donorStarId:donor.id,
   donorType:donor.stellarClass,
   donorEvolutionStage:donorEvolution,
   transferMode:"focused stellar wind / wind Roche-lobe overflow",
   feedingEnabled,feedingState:feedingEnabled?(accretion.eddingtonRatio<0.01?"weak":accretion.eddingtonRatio<0.3?"moderate":"strong"):"dormant",
   massRatio:round(q,6),rocheLobeFillingFactor:round(fillFactor,5),
   donorRocheLobeRadiusM:donor.radiusM/donorRocheFraction,
   donorWindMassLossRateSolarPerYear:windMassLossRateSolarPerYear,
   windVelocityMS:round(windVelocityMS,2),windCaptureFraction:round(accretion.captureFraction,6),
   estimatedMassTransferRateSolarPerYear:round(accretion.supplyRateSolarPerYear,12),
   blackHoleAccretionRateSolarPerYear:round(accretion.accretionRateSolarPerYear,12),
   accretionDiskOuterRadiusM:round(accretionDiskOuterRadiusM,2),
   accretionDiskFed:feedingEnabled,
   accretionState:accretion,
   accretionStream:feedingEnabled?"Focused donor wind, gravitationally curved into a continuous stream feeding the outer disk":"No sustained accretion stream; the companion wind is not being captured efficiently",
   expectedDurationYears:feedingEnabled?Math.round(accretion.estimatedDonorPhaseYears):0,
   durationClass:feedingEnabled?"Finite donor-feeding phase within a longer-lived post-collapse binary":"Detached or weak-wind companion; currently dormant",
   stableMassTransfer:stability.stable,
   stabilityAssessment:stability.reason
  };
  if(!o.deferPlanetGeneration){
   const hz={innerAU:Math.sqrt(totalLum/1.1),outerAU:Math.sqrt(totalLum/.53)};
   for(let i=0;i<system.planets.length;i++){
    const planet=system.planets[i],axis=Math.max(binary.circumbinaryCriticalAU*(1.22+i*.32),planet.semiMajorAxisAU+binary.circumbinaryCriticalAU);
    updatePlanetOrbit(planet,null,totalMass,totalLum,axis,hz);planet.stabilityLimitAU=binary.circumbinaryCriticalAU;
   }
  }
  system.stars=stars;system.totalLuminositySolar=totalLum;system.ageGyr=round((primaryLifetimeMyr+postCollapseAgeMyr)/1000,6);
  system.binary={...binary,...orbit};
  system.progenitorHistory={
   model:"Approximate massive-binary evolutionary history",
   initialPrimaryMassSolar:round(initialPrimaryMassSolar,4),
   initialSecondaryMassSolar:round(initialSecondaryMassSolar,4),
   initiallySmallerCompanion:true,
   blackHoleRemnantMassSolar:hole.massSolar,
   fractionOfPreCollapseBinaryMassLost:round((initialPrimaryMassSolar-hole.massSolar)/(initialPrimaryMassSolar+initialSecondaryMassSolar),5),
   natalKickKmS:round(between(rng,0,25),2),
   primaryLifetimeMyr:round(primaryLifetimeMyr,4),
   ageSincePrimaryCollapseMyr:round(postCollapseAgeMyr,4),
   survivedCollapse:true,
   limitations:["Population-level evolutionary estimate, not a stellar-evolution calculation.","The current supergiant feeding phase is shorter than the possible total post-collapse binary lifetime."]
  };
  system.architecture={type:donorEvolution==="supergiant"?"massive-black-hole-supergiant-binary":"stellar-black-hole-binary",starCount:2,planetaryOrbit:"circumbinary outside the close black-hole binary"};
  system.habitableZones=[];
  system.habitableZone={innerAU:0,outerAU:0,model:"No stellar habitable zone around the black hole; separate accessory stars may host planets."};
  system.orbitalArchitecture.model="A black hole formed from the initially more massive primary; its initially smaller companion is sampled from supergiant, bright-giant, and main-sequence populations, with mostly active but sometimes dormant wind capture.";
  return system;
 }
 if(mode==="central-primary-red-dwarf"){
  const system=generateSingleSystem({...o,binaryMode:"single"}),primary=system.stars[0],rng=randomFrom(seed+"|central-primary-red-dwarf"),secondary=makeStar("M",rng);
  secondary.id="star-02";secondary.name="Close red dwarf companion";
  const stars=[primary,secondary],totalLum=stars.reduce((sum,star)=>sum+star.luminositySolar,0),totalMass=stars.reduce((sum,star)=>sum+star.massKg,0),hzAxis=Math.sqrt(totalLum),e=between(rng,.005,.075);
  const minDetachedSeparation=4.5*(primary.radiusM+secondary.radiusM)/((1-e)*C.AU),separation=Math.max(.035*hzAxis,minDetachedSeparation),phase=between(rng,0,360),binaryOrbitData=binaryOrbit(stars,separation,e,phase);
  const binary={type:"central-primary-red-dwarf",label:"Primary star + close red dwarf",semiMajorAxisAU:separation,eccentricity:e,primaryMassRatio:primary.massKg/totalMass,stabilityModel:"Holman-Wiegert empirical circumbinary critical-orbit fit",circumbinaryCriticalAU:0};
  binary.circumbinaryCriticalAU=criticalPTypeAU({...binary,stars});
  const oldHZ=Math.sqrt(primary.luminositySolar),minStable=binary.circumbinaryCriticalAU*1.18,innerMin=Math.max(.085*hzAxis,minStable);
  const innerIndices=system.planets.map((p,i)=>({p,i})).filter(x=>x.p.semiMajorAxisAU<oldHZ*.75);
  for(const {p} of innerIndices){
   const oldNorm=p.semiMajorAxisAU/oldHZ,t=clamp((oldNorm-.035)/(.72-.035),0,1);
   p.semiMajorAxisAU=(innerMin/hzAxis)+(t*(.72-innerMin/hzAxis));
  }
  for(const p of system.planets){
   if(!innerIndices.some(x=>x.p===p))p.semiMajorAxisAU*=hzAxis/oldHZ;
   p.semiMajorAxisM=p.semiMajorAxisAU*C.AU;p.hostStarId=null;p.orbitType="P-type";p.stabilityLimitAU=binary.circumbinaryCriticalAU;
   p.equilibriumTemperatureK=Math.round(278.5*totalLum**.25/Math.sqrt(p.semiMajorAxisAU));p.incidentFluxEarth=round(totalLum/(p.semiMajorAxisAU**2),6);
   p.orbitalPeriodSeconds=2*Math.PI*Math.sqrt(p.semiMajorAxisM**3/(C.G*totalMass));p.orbitalPeriodYears=round(p.orbitalPeriodSeconds/C.YEAR,8);
   p.conservativeHabitableZone=p.semiMajorAxisAU>=Math.sqrt(totalLum/1.1)&&p.semiMajorAxisAU<=Math.sqrt(totalLum/.53);
  }
  system.stars=stars;system.totalLuminositySolar=totalLum;system.binary={...binary,...binaryOrbitData};
  system.architecture={type:"central-primary-red-dwarf-binary",starCount:2,planetaryOrbit:"circumbinary around primary + red dwarf"};
  system.habitableZones=stars.map(star=>({starId:star.id,innerAU:round(Math.sqrt(star.luminositySolar/1.1),6),outerAU:round(Math.sqrt(star.luminositySolar/.53),6)}));
  system.habitableZone={innerAU:round(Math.sqrt(totalLum/1.1),6),outerAU:round(Math.sqrt(totalLum/.53),6),model:"Combined stellar flux from a close primary/red-dwarf pair; circumbinary stability screened at the empirical critical axis."};
  system.orbitalArchitecture.model="Close unequal-mass primary/red-dwarf binary. Planets orbit outside the empirical circumbinary stability boundary.";
  if(o.habitableMoon||o.habitableWorldMode==="moon")applyHabitableMoonScenario(system);
  return system;
 }
 if(mode!=="equal-mass"&&mode!=="massive-primary-dwarf")return generateSingleSystem(o);
 if(mode==="equal-mass"){
  const system=generateSingleSystem({...o,binaryMode:"single"}),primary=system.stars[0],rng=randomFrom(seed+"|equal-binary"),secondary=makeStar(primary.type||o.starClass||"G",rng);
  secondary.id="star-02";secondary.name="Companion";secondary.massSolar=round(primary.massSolar*between(rng,.94,1.06),8);secondary.massKg=secondary.massSolar*C.MSUN;secondary.radiusSolar=round(primary.radiusSolar*between(rng,.96,1.04),8);secondary.radiusM=secondary.radiusSolar*C.RSUN;secondary.luminositySolar=round(primary.luminositySolar*between(rng,.90,1.10),8);secondary.luminosityW=secondary.luminositySolar*C.LSUN;
  const stars=[primary,secondary],totalLum=stars.reduce((sum,star)=>sum+star.luminositySolar,0),totalMass=stars.reduce((sum,star)=>sum+star.massKg,0),hzAxis=Math.sqrt(totalLum);
  const e=between(rng,.005,.10),minDetachedSeparation=4.5*(primary.radiusM+secondary.radiusM)/((1-e)*C.AU),separation=Math.max(.024*hzAxis,minDetachedSeparation),phase=between(rng,0,360),binaryOrbitData=binaryOrbit(stars,separation,e,phase);
  const binary={type:"equal-mass",label:"Near-equal binary",semiMajorAxisAU:separation,eccentricity:e,primaryMassRatio:primary.massKg/totalMass,stabilityModel:"Holman-Wiegert empirical coplanar S/P-type critical-orbit fit",circumbinaryCriticalAU:0};
  binary.circumbinaryCriticalAU=criticalPTypeAU({...binary,stars});
  const oldHZ=Math.sqrt(primary.luminositySolar),minStable=binary.circumbinaryCriticalAU*1.18,innerMin=Math.max(.085*hzAxis,minStable);
  const innerIndices=system.planets.map((p,i)=>({p,i})).filter(x=>x.p.semiMajorAxisAU<oldHZ*.75);
  for(const {p,i} of innerIndices){
   const oldNorm=p.semiMajorAxisAU/oldHZ,t=clamp((oldNorm-.035)/(.72-.035),0,1);
   const normAxis=(innerMin/hzAxis)+(t*(.72-innerMin/hzAxis));
   p.semiMajorAxisAU=normAxis*hzAxis;
  }
  for(const p of system.planets){
   if(!innerIndices.some(x=>x.p===p))p.semiMajorAxisAU*=hzAxis/oldHZ;
   p.semiMajorAxisM=p.semiMajorAxisAU*C.AU;p.hostStarId=null;p.orbitType="P-type";p.stabilityLimitAU=binary.circumbinaryCriticalAU;
   p.equilibriumTemperatureK=Math.round(278.5*totalLum**.25/Math.sqrt(p.semiMajorAxisAU));p.incidentFluxEarth=round(totalLum/(p.semiMajorAxisAU**2),6);
   p.orbitalPeriodSeconds=2*Math.PI*Math.sqrt(p.semiMajorAxisM**3/(C.G*totalMass));p.orbitalPeriodYears=round(p.orbitalPeriodSeconds/C.YEAR,8);
   p.conservativeHabitableZone=p.semiMajorAxisAU>=Math.sqrt(totalLum/1.1)&&p.semiMajorAxisAU<=Math.sqrt(totalLum/.53);
  }
  system.stars=stars;system.totalLuminositySolar=totalLum;system.binary={...binary,...binaryOrbitData};
  system.architecture={type:"equal-mass-binary",starCount:2,planetaryOrbit:"circumbinary"};system.habitableZone={innerAU:round(Math.sqrt(totalLum/1.1),6),outerAU:round(Math.sqrt(totalLum/.53),6),model:"Combined stellar flux; circumbinary stability screening estimate."};
  system.orbitalArchitecture.model="Tight near-equal binary with P-type planets placed outside the empirical circumbinary stability boundary.";
  if(o.habitableMoon||o.habitableWorldMode==="moon")applyHabitableMoonScenario(system);
  return system;
 }
 const primarySystem=generateSingleSystem({...o,starClass:"A",ageGyr:Math.min(1.2,Number(o.ageGyr)||1.2),binaryMode:"single",allowMutualPairs:false}),primary=primarySystem.stars[0],rng=randomFrom(seed+"|primary-dwarf-binary"),secondary=makeStar("M",rng);
 secondary.id="star-02";secondary.name="Red dwarf companion";
 const stars=[primary,secondary],totalMass=stars.reduce((sum,star)=>sum+star.massKg,0),totalLum=stars.reduce((sum,star)=>sum+star.luminositySolar,0);
 const e=between(rng,.035,.16),separation=between(rng,23,31),phase=between(rng,0,360),binaryOrbitData=binaryOrbit(stars,separation,e,phase);
 const binary={type:"massive-primary-dwarf",label:"A-type primary + red dwarf",semiMajorAxisAU:separation,eccentricity:e,primaryMassRatio:primary.massKg/totalMass,stabilityModel:"Holman-Wiegert empirical coplanar S/P-type critical-orbit fit",circumprimaryCriticalAU:0,circumsecondaryCriticalAU:0,circumbinaryCriticalAU:0};
 binary.circumprimaryCriticalAU=criticalSTypeAU({...binary,stars},0);binary.circumsecondaryCriticalAU=criticalSTypeAU({...binary,stars},1);binary.circumbinaryCriticalAU=criticalPTypeAU({...binary,stars});
 const count=primarySystem.planets.length,secondaryCount=Math.max(1,Math.floor(count*.25)),primaryCount=count-secondaryCount;
 const primaryPlanets=primarySystem.planets.slice(0,primaryCount),secondarySystem=generateSingleSystem({seed:seed+"|dwarf-planets",starClass:"M",planetCount:Math.max(3,secondaryCount),ageGyr:primarySystem.ageGyr,habitableWorldMode:"none",allowMutualPairs:false});
 const secondaryPlanets=secondarySystem.planets.slice(0,secondaryCount);
 const overflowCandidates=primarySystem.planets.slice(primaryCount).filter(p=>p.isHabitableCandidate);
 for(let i=0;i<Math.min(overflowCandidates.length,secondaryPlanets.length);i++)secondaryPlanets[i]=overflowCandidates[i];
 if(secondaryCount>0&&primaryPlanets.some(p=>p.isHabitableCandidate&&!p.mutualBinary)&&rng()<.42){
  const candidates=primaryPlanets.filter(p=>p.isHabitableCandidate&&!p.mutualBinary),selected=candidates[Math.floor(rng()*Math.max(1,candidates.length))],index=primaryPlanets.indexOf(selected);
  if(index>=0){primaryPlanets.splice(index,1);secondaryPlanets.push(selected);}
 }
 const hzPrimary=Math.sqrt(primary.luminositySolar),hzSecondary=Math.sqrt(secondary.luminositySolar);
 for(let i=0;i<primaryPlanets.length;i++){
  const p=primaryPlanets[i],original=p.semiMajorAxisAU;
  if(original<=binary.circumprimaryCriticalAU){
   updatePlanetOrbit(p,primary,primary.massKg,primary.luminositySolar,original,{innerAU:Math.sqrt(primary.luminositySolar/1.1),outerAU:Math.sqrt(primary.luminositySolar/.53)});
   p.stabilityLimitAU=binary.circumprimaryCriticalAU;
  }else{
   const pIndex=primaryPlanets.filter((q,j)=>j<=i&&q.semiMajorAxisAU>binary.circumprimaryCriticalAU).length-1;
   const axis=Math.max(binary.circumbinaryCriticalAU*(1.18+pIndex*.42),original);
   updatePlanetOrbit(p,null,totalMass,totalLum,axis,{innerAU:Math.sqrt(totalLum/1.1),outerAU:Math.sqrt(totalLum/.53)});
   p.stabilityLimitAU=binary.circumbinaryCriticalAU;
  }
 }
 for(let i=0;i<secondaryPlanets.length;i++){
  const p=secondaryPlanets[i];p.id="planet-dwarf-"+String(i+1).padStart(2,"0");p.name=p.isHabitableCandidate?"Dwarf-star Habitable World":"Dwarf-star Planet "+String(i+1);
  const originalHabitableAxisAU=p.semiMajorAxisAU;
  if(p.isHabitableCandidate)p.surfacePalette=makeHabitableSurfaceProfile(secondary.type,p.composition,rng);
  const axis=p.isHabitableCandidate?hzSecondary*Math.max(.96,Math.min(1.36,originalHabitableAxisAU/hzPrimary)):hzSecondary*(i===0?.72:1.55);
  p.moons=[];p.rings=null;
  updatePlanetOrbit(p,secondary,secondary.massKg,secondary.luminositySolar,axis,{innerAU:Math.sqrt(secondary.luminositySolar/1.1),outerAU:Math.sqrt(secondary.luminositySolar/.53)});
  p.stabilityLimitAU=binary.circumsecondaryCriticalAU;
 }
 const planets=[...primaryPlanets,...secondaryPlanets];
 generateMoonSystems(secondaryPlanets,rng,()=>secondary.massKg);
 for(const p of secondaryPlanets){p.rings=makeRings(p,rng);placeRingMoonlets(p,rng);}
 primarySystem.stars=stars;primarySystem.planets=planets;primarySystem.totalLuminositySolar=totalLum;
 primarySystem.binary={...binary,...binaryOrbitData};primarySystem.architecture={type:"hierarchical-binary",starCount:2,planetaryOrbit:"circumstellar-and-circumbinary"};
 primarySystem.habitableZones=[{starId:primary.id,innerAU:round(Math.sqrt(primary.luminositySolar/1.1),6),outerAU:round(Math.sqrt(primary.luminositySolar/.53),6)},{starId:secondary.id,innerAU:round(Math.sqrt(secondary.luminositySolar/1.1),6),outerAU:round(Math.sqrt(secondary.luminositySolar/.53),6)}];
 primarySystem.habitableZone.model="Separate circumstellar flux zones for each star; planets are labelled by host star and checked against empirical binary stability limits.";
 primarySystem.orbitalArchitecture.model="Wide A-star/red-dwarf binary with S-type planets around either star and optional P-type planets beyond the circumbinary stability boundary.";
 if(o.habitableMoon||o.habitableWorldMode==="moon")applyHabitableMoonScenario(primarySystem);
 return primarySystem;
}

function hierarchyStarPositions(stars,levels,meanDegrees){
 const positions=Object.fromEntries(stars.map(star=>[star.id,[0,0,0]]));
 for(const level of levels||[]){
  const ids=level.innerStarIds||[],companion=stars.find(star=>star.id===level.companionStarId);if(!ids.length||!companion)continue;
  const innerMass=ids.reduce((sum,id)=>sum+(stars.find(star=>star.id===id)?.massKg||0),0),companionMass=companion.massKg,total=innerMass+companionMass;if(!(innerMass>0&&total>0))continue;
  const mean=(meanDegrees==null?Number(level.meanAnomalyAtEpochDeg)||0:(Number(level.meanAnomalyAtEpochDeg)||0)+meanDegrees)*Math.PI/180,e=clamp(Number(level.eccentricity)||0,0,.95);
  let E=mean;for(let i=0;i<8;i++)E-=(E-e*Math.sin(E)-mean)/(1-e*Math.cos(E));
  const axis=(Number(level.semiMajorAxisAU)||0)*C.AU,x=axis*(Math.cos(E)-e),y=axis*Math.sqrt(1-e*e)*Math.sin(E),rel=[x,y,0],innerShift=rel.map(v=>-v*companionMass/total);
  for(const id of ids)positions[id]=(positions[id]||[0,0,0]).map((v,i)=>v+innerShift[i]);positions[companion.id]=rel.map(v=>v*innerMass/total);
 }
 return positions;
}
function legacyAccessoryRecipe(mode){
 const map={"none":[],"red-dwarf":["red-dwarf"],"orange-dwarf":["orange-dwarf"],"two-red-dwarfs":["red-dwarf","red-dwarf"],"brown-dwarf":["brown-dwarf"],"red-dwarf-brown-dwarf":["red-dwarf","brown-dwarf"],"random":[]};
 return map[mode]||[];
}
function generateHierarchicalPlanetarySystem(system,requestedMode,seed){
 const rng=randomFrom(seed+"|accessory-star-hierarchy");
 const typeFor=value=>value==="brown-dwarf"?"brown-dwarf":value==="red-dwarf"?"M":value==="orange-dwarf"?"K":value==="sun-like"?"G":null;
 const selected=Array.isArray(system._requestedAccessoryStars)?system._requestedAccessoryStars:[];
 const accessories=selected.map((value,index)=>({type:typeFor(value),name:["Accessory star one","Accessory star two"][index]})).filter(item=>item.type);
 if(!accessories.length)return system;
 const plan=system.planetGenerationPlan||{count:Math.max(3,Number(system.requestedBodyCount)||15),habitableWorldCount:Number(system.habitableWorldCount)||0,allowMutualPairs:true};
 const totalCount=Math.max(3,Math.min(30,Math.round(Number(plan.count)||15)));
 const stars=system.stars.slice(),centralCount=system.binary?2:1,centralStars=stars.slice(0,centralCount),centralStarIds=centralStars.map(star=>star.id),levels=[];
 const centralMassKg=centralStars.reduce((sum,star)=>sum+star.massKg,0);
 const centralLuminositySolar=centralStars.reduce((sum,star)=>sum+star.luminositySolar,0);
 const baseOuterAU=30*Math.sqrt(Math.max(centralLuminositySolar,1e-8));
 if(system.binary)levels.push({id:"stellar-orbit-central-binary",role:"central-binary",innerStarIds:[centralStars[0].id],companionStarId:centralStars[1].id,semiMajorAxisAU:system.binary.semiMajorAxisAU,eccentricity:system.binary.eccentricity,meanAnomalyAtEpochDeg:system.binary.meanAnomalyAtEpochDeg||0,orbitalPeriodSeconds:system.binary.orbitalPeriodSeconds});
 let previousAxis=0;
 for(let i=0;i<accessories.length;i++){
  const recipe=accessories[i],star=recipe.type==="brown-dwarf"?makeBrownDwarf(rng):makeStar(recipe.type,rng);
  star.id="star-"+String(stars.length+1).padStart(2,"0");star.name=recipe.name;star.role="accessory";
  const innerMass=stars.reduce((sum,item)=>sum+item.massKg,0),eccentricity=between(rng,.025,.085),mu=star.massKg/(innerMass+star.massKg),factor=.464-.38*mu-.631*eccentricity+.586*mu*eccentricity+.15*eccentricity**2-.198*mu*eccentricity**2;
  const minimumAxis=baseOuterAU/Math.max(.04,factor*.78*.82)*1.10,axis=i===0?Math.max(between(rng,125,165),minimumAxis):previousAxis*between(rng,2.8,3.35),meanAnomalyAtEpochDeg=between(rng,0,360),period=2*Math.PI*Math.sqrt((axis*C.AU)**3/(C.G*(innerMass+star.massKg)));
  levels.push({id:"stellar-orbit-accessory-"+(i+1),role:"accessory",innerStarIds:stars.map(item=>item.id),companionStarId:star.id,semiMajorAxisAU:round(axis,7),eccentricity,meanAnomalyAtEpochDeg,orbitalPeriodSeconds:period});
  stars.push(star);previousAxis=axis;
 }
 // Routh's criterion for the circular restricted three-body problem:
 // mu = m_small/(m_large+m_small) must be below 0.0385208965.
 // Trojan-bearing pairs are additionally made nearly circular because
 // eccentricity narrows the stable tadpole region.
 const ROUTH_CRITICAL_MU=(1-Math.sqrt(23/27))/2;
 const eligibleTrojanLevels=levels.filter(level=>{
  if(level.role!=="accessory")return false;
  const companion=stars.find(item=>item.id===level.companionStarId);
  const innerMass=(level.innerStarIds||[]).reduce((sum,id)=>sum+(stars.find(item=>item.id===id)?.massKg||0),0);
  if(!companion||!(innerMass>0&&companion.massKg>0))return false;
  return Math.min(innerMass,companion.massKg)/(innerMass+companion.massKg)<ROUTH_CRITICAL_MU;
 });
 let trojanSelection=null;
 if(eligibleTrojanLevels.length&&rng()<.06){
  const level=eligibleTrojanLevels[Math.floor(rng()*eligibleTrojanLevels.length)];
  const companion=stars.find(item=>item.id===level.companionStarId);
  const innerMass=(level.innerStarIds||[]).reduce((sum,id)=>sum+(stars.find(item=>item.id===id)?.massKg||0),0);
  const smallerMass=Math.min(innerMass,companion.massKg),largerMass=Math.max(innerMass,companion.massKg);
  level.eccentricity=between(rng,.001,.012);
  trojanSelection={levelId:level.id,point:rng()<.5?"L4":"L5",massRatio:smallerMass/(largerMass+smallerMass),primaryToSecondaryMassRatio:largerMass/smallerMass};
 }
 const positions=hierarchyStarPositions(stars,levels);
 for(const star of stars)star.positionM=positions[star.id]||[0,0,0];
 const totalMassKg=stars.reduce((sum,star)=>sum+star.massKg,0),totalLuminositySolar=stars.reduce((sum,star)=>sum+star.luminositySolar,0);
 const systemBarycenterPositionM=[0,0,0],centralBarycenterPositionM=[0,0,0];
 for(const star of stars)for(let axis=0;axis<3;axis++)systemBarycenterPositionM[axis]+=star.positionM[axis]*star.massKg/totalMassKg;
 for(const star of centralStars)for(let axis=0;axis<3;axis++)centralBarycenterPositionM[axis]+=star.positionM[axis]*star.massKg/centralMassKg;
 const accessoryLevels=levels.filter(level=>level.role==="accessory");
 const firstLevel=accessoryLevels[0],firstCompanion=stars.find(star=>star.id===firstLevel.companionStarId);
 const firstMu=firstCompanion.massKg/(centralMassKg+firstCompanion.massKg),firstE=firstLevel.eccentricity;
 const firstFactor=.464-.38*firstMu-.631*firstE+.586*firstMu*firstE+.15*firstE*firstE-.198*firstMu*firstE*firstE;
 const criticalOuterAU=Math.max(.01,firstFactor*firstLevel.semiMajorAxisAU),planetOuterAU=criticalOuterAU*.78;
 const accessoryDomains=[];
 for(const level of accessoryLevels){
  const star=stars.find(item=>item.id===level.companionStarId),innerMass=level.innerStarIds.reduce((sum,id)=>sum+(stars.find(item=>item.id===id)?.massKg||0),0);
  const stableAU=criticalSTypeAU({stars:[star,{massKg:innerMass}],semiMajorAxisAU:level.semiMajorAxisAU,eccentricity:level.eccentricity},0);
  const minAU=Math.max(.006,star.radiusM/C.AU*8,.025*Math.sqrt(Math.max(star.luminositySolar,1e-8)));
  const maxAU=Math.max(minAU*1.8,Math.min(stableAU*.72,18*Math.sqrt(Math.max(star.luminositySolar,1e-8))));
  const hostPosition=star.positionM||[0,0,0];
  const backgroundFlux=stars.filter(other=>other.id!==star.id).reduce((sum,other)=>{
   const p=other.positionM||[0,0,0],distance=Math.max(1,Math.hypot(hostPosition[0]-p[0],hostPosition[1]-p[1],hostPosition[2]-p[2])/C.AU);
   return sum+other.luminositySolar/(distance*distance);
  },0);
  const hzInner=backgroundFlux<1.1?Math.sqrt(star.luminositySolar/(1.1-backgroundFlux)):Infinity;
  const hzOuter=backgroundFlux<.53?Math.sqrt(star.luminositySolar/(.53-backgroundFlux)):-Infinity;
  const habitableInner=Math.max(minAU,hzInner),habitableOuter=Math.min(maxAU,hzOuter);
  accessoryDomains.push({id:star.id,groupId:star.id,role:"accessory",hostStar:star,hostStarId:star.id,starTemplate:star,starType:star.type,massKg:star.massKg,luminositySolar:star.luminositySolar,backgroundFlux,minAU,maxAU,stabilityLimitAU:stableAU,orbitType:"S-type",habitableInner,habitableOuter,canHostHabitable:Number.isFinite(habitableInner)&&Number.isFinite(habitableOuter)&&habitableOuter>habitableInner*1.015,slots:[],planets:[]});
 }
 const centralMinAU=system.binary?Math.max((Number(system.binary.circumbinaryCriticalAU)||0)*1.18,.025*Math.sqrt(Math.max(centralLuminositySolar,1e-8))):Math.max(.006,.025*Math.sqrt(Math.max(centralLuminositySolar,1e-8)));
 const centralMaxAU=Math.max(centralMinAU*1.8,planetOuterAU);
 const centralTemplate={...centralStars[0],massKg:centralMassKg,luminositySolar:centralLuminositySolar,type:centralStars[0].type||"G"};
 const centralHZInner=Math.sqrt(centralLuminositySolar/1.1),centralHZOuter=Math.sqrt(centralLuminositySolar/.53);
 const centralDomain={id:"central",groupId:"central",role:"central",hostStar:centralCount===1?centralStars[0]:null,hostStarId:centralCount===1?centralStars[0].id:null,starTemplate:centralTemplate,starType:centralTemplate.type,massKg:centralMassKg,luminositySolar:centralLuminositySolar,backgroundFlux:0,minAU:centralMinAU,maxAU:centralMaxAU,stabilityLimitAU:criticalOuterAU,stabilityOuterLimitAU:planetOuterAU,orbitType:centralCount===1?"S-type":"P-type",habitableInner:Math.max(centralMinAU,centralHZInner),habitableOuter:Math.min(centralMaxAU,centralHZOuter),canHostHabitable:!centralStars.some(star=>star.isBlackHole)&&Math.min(centralMaxAU,centralHZOuter)>Math.max(centralMinAU,centralHZInner)*1.015,slots:[],planets:[]};
 const outerLevel=accessoryLevels[accessoryLevels.length-1],outerAxis=outerLevel.semiMajorAxisAU,outerStar=stars.find(star=>star.id===outerLevel.companionStarId),outerE=outerLevel.eccentricity||0,outerMu=outerStar.massKg/totalMassKg;
 const pTypeFactor=1.6+5.1*outerE-2.22*outerE*outerE+4.12*outerMu-4.27*outerE*outerMu-5.09*outerMu*outerMu+4.61*outerE*outerE*outerMu*outerMu;
 const systemInnerStableAU=outerAxis*Math.max(2.2,pTypeFactor*1.25),outerLimitAU=outerAxis*between(rng,12,24);
 const systemDomain={id:"system",groupId:"system",role:"system",hostStar:null,hostStarId:null,starTemplate:{...centralStars[0],massKg:totalMassKg,luminositySolar:totalLuminositySolar,type:centralStars[0].type||"G"},starType:centralStars[0].type||"G",massKg:totalMassKg,luminositySolar:totalLuminositySolar,backgroundFlux:0,minAU:Math.max(systemInnerStableAU*1.12,outerAxis*2.5),maxAU:Math.max(systemInnerStableAU*1.35,outerLimitAU),stabilityLimitAU:systemInnerStableAU,orbitType:"P-type",habitableInner:Infinity,habitableOuter:-Infinity,canHostHabitable:false,slots:[],planets:[]};
 const hasSystemZone=systemDomain.maxAU>systemDomain.minAU*1.08;
 const accessoryTarget=Math.min(Math.max(0,totalCount-1),Math.max(Math.floor(totalCount*.50),accessoryDomains.length));
 const systemTarget=hasSystemZone?Math.min(Math.floor(totalCount*.30),Math.max(0,totalCount-accessoryTarget-1)):0;
 const centralTarget=Math.max(0,totalCount-accessoryTarget-systemTarget);
 const domainOrder=[centralDomain,...accessoryDomains,...(systemTarget?[systemDomain]:[])];
 for(const domain of accessoryDomains)domain.targetCount=0;
 for(let i=0;i<accessoryTarget;i++)accessoryDomains[i%accessoryDomains.length].targetCount++;
 centralDomain.targetCount=centralTarget;
 if(systemTarget)systemDomain.targetCount=systemTarget;
 let nextPlanetNumber=1;
 for(const domain of domainOrder){
  for(let i=0;i<(domain.targetCount||0);i++)domain.slots.push({number:nextPlanetNumber++,localIndex:i,habitable:false});
 }
 const accessoryHabitableDomains=accessoryDomains.filter(domain=>domain.targetCount>0&&domain.canHostHabitable);
 // Spread designated habitable worlds across accessory hosts first, then use the central system for extras.
 for(let i=accessoryHabitableDomains.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[accessoryHabitableDomains[i],accessoryHabitableDomains[j]]=[accessoryHabitableDomains[j],accessoryHabitableDomains[i]];}
 const candidateDomains=accessoryHabitableDomains.slice();
 if(centralDomain.targetCount>0&&centralDomain.canHostHabitable)candidateDomains.push(centralDomain);
 // Assign habitable-world slots to their final stellar hosts before creating any ordinary planets.
 const requestedHabitable=Math.min(totalCount,Math.max(0,Math.round(Number(plan.habitableWorldCount)||0)));
 let nextHabitableIndex=0;
 for(let i=0;i<requestedHabitable&&candidateDomains.length;i++){
  const domain=candidateDomains[i%candidateDomains.length],available=domain.slots.filter(slot=>!slot.habitable);
  if(!available.length)continue;
  const slot=available[Math.floor(available.length/2)];
  slot.habitable=true;slot.habitableIndex=nextHabitableIndex++;
 }
 const createAssignedPlanet=(domain,slot)=>{
  const index=slot.localIndex,fraction=(index+1)/(domain.slots.length+1);
  let axis=domain.minAU*(domain.maxAU/domain.minAU)**fraction*between(rng,.965,1.035);
  if(slot.habitable){
   const habitableSlots=domain.slots.filter(item=>item.habitable),habIndex=habitableSlots.indexOf(slot),habFraction=(habIndex+1)/(habitableSlots.length+1);
   const inner=Math.max(domain.minAU,domain.habitableInner),outer=Math.min(domain.maxAU,domain.habitableOuter);
   axis=inner*(outer/inner)**habFraction*between(rng,.985,1.015);
  }
  const effectiveLuminosity=domain.luminositySolar+domain.backgroundFlux*axis*axis;
  const generationStar={...domain.starTemplate,massKg:domain.massKg,luminositySolar:effectiveLuminosity,type:domain.starType};
  const hz={innerAU:domain.habitableInner,outerAU:domain.habitableOuter};
  const planet=makePlanet(slot.localIndex,domain.slots.length,axis,generationStar,rng,hz,slot.habitable?"Rocky":null);
  planet.id="planet-"+String(slot.number).padStart(2,"0");
  planet.name=slot.habitable?"Habitable World "+(slot.habitableIndex+1):"Planet "+String(slot.number).padStart(2,"0");
  planet.hostStarId=domain.hostStarId;
  planet.orbitType=domain.orbitType;
  planet.orbitingGroup=domain.groupId;
  planet.stabilityLimitAU=domain.stabilityLimitAU;
  planet.stabilityInnerLimitAU=domain.minAU;planet.stabilityOuterLimitAU=domain.maxAU;planet.orbitalLuminositySolar=domain.luminositySolar;planet.orbitalBackgroundFluxEarth=domain.backgroundFlux;
  planet.stabilityInnerLimitAU=domain.minAU;
  planet.incidentFluxEarth=round(domain.luminositySolar/(axis*axis)+domain.backgroundFlux,6);
  planet.equilibriumTemperatureK=Math.round(278.5*planet.incidentFluxEarth**.25);
  if(slot.habitable)applyHabitableCandidateProfile(planet,slot.habitableIndex,generationStar,rng);
  domain.planets.push(planet);
 };
 // Instantiate every designated habitable world first, with its final host and orbit already fixed.
 for(const domain of domainOrder)for(const slot of domain.slots)if(slot.habitable)createAssignedPlanet(domain,slot);
 // Only after all habitable candidates exist are the remaining bodies generated in their own zones.
 for(const domain of domainOrder){
  for(const slot of domain.slots)if(!slot.habitable)createAssignedPlanet(domain,slot);
  domain.planets.sort((a,b)=>a.semiMajorAxisAU-b.semiMajorAxisAU);
 }
 const allPlanets=domainOrder.flatMap(domain=>domain.planets);
 if(trojanSelection){
  const level=levels.find(item=>item.id===trojanSelection.levelId);
  const companion=stars.find(item=>item.id===level?.companionStarId);
  const innerStars=(level?.innerStarIds||[]).map(id=>stars.find(item=>item.id===id)).filter(Boolean);
  const innerMass=innerStars.reduce((sum,item)=>sum+item.massKg,0);
  const pairMass=innerMass+(companion?.massKg||0);
  const pairLuminosity=innerStars.reduce((sum,item)=>sum+item.luminositySolar,0)+(companion?.luminositySolar||0);
  const axis=Number(level?.semiMajorAxisAU)||1;
  const pairTemplate={...centralStars[0],massKg:pairMass,luminositySolar:pairLuminosity};
  const trojanTemperature=Math.round(278.5*Math.max(pairLuminosity,0)**.25/Math.sqrt(axis));
  const trojanKind=trojanTemperature<180?"Ice world":"Rocky";
  const trojan=makePlanet(nextPlanetNumber,1,axis,pairTemplate,rng,{innerAU:Infinity,outerAU:-Infinity},trojanKind);
  trojan.id="planet-"+String(nextPlanetNumber++).padStart(2,"0");
  trojan.name=trojanSelection.point+" Trojan Planet";
  trojan.hostStarId=null;trojan.orbitType="Lagrange-point co-orbital";trojan.orbitingGroup="trojan";
  trojan.stabilityLimitAU=null;trojan.conservativeHabitableZone=false;
  trojan.orbitalPeriodSeconds=Number(level.orbitalPeriodSeconds)||trojan.orbitalPeriodSeconds;
  trojan.orbitalPeriodYears=round(trojan.orbitalPeriodSeconds/C.YEAR,8);
  trojan.eccentricity=Number(level.eccentricity)||0;
  trojan.trojanOrbit={point:trojanSelection.point,levelId:level.id,companionStarId:companion.id,innerStarIds:level.innerStarIds.slice(),massRatio:round(trojanSelection.massRatio,8),primaryToSecondaryMassRatio:round(trojanSelection.primaryToSecondaryMassRatio,3),routhCriticalMu:ROUTH_CRITICAL_MU,stabilityModel:"Routh/Gascheau triangular-point criterion; near-circular restricted three-body approximation"};
  allPlanets.push(trojan);
 }
 if(plan.allowMutualPairs!==false&&rng()<.08){
  const habitable=allPlanets.filter(planet=>planet.isHabitableCandidate&&!planet.mutualBinary);
  for(const habitablePlanet of habitable){
   const partner=allPlanets.filter(planet=>planet.orbitingGroup===habitablePlanet.orbitingGroup&&!planet.isHabitableCandidate&&!planet.mutualBinary).sort((a,b)=>Math.abs(a.semiMajorAxisAU-habitablePlanet.semiMajorAxisAU)-Math.abs(b.semiMajorAxisAU-habitablePlanet.semiMajorAxisAU))[0];
   if(!partner)continue;
   const massEarth=between(rng,2.2,5.2),radiusEarth=massEarth**.27*between(rng,1.02,1.12),massKg=massEarth*C.MEARTH,radiusM=radiusEarth*C.REARTH,temp=habitablePlanet.equilibriumTemperatureK,composition=makeComposition("Super-Earth",rng,temp);
   Object.assign(partner,{name:"Super-Earth Companion",classification:"Super-Earth",isHabitableCandidate:false,habitabilityClass:null,massKg,massEarth:round(massEarth,6),radiusM,radiusEarth:round(radiusEarth,6),meanDensityKgM3:round(massKg/((4/3)*Math.PI*radiusM**3),2),surfaceGravityMS2:round(C.G*massKg/radiusM**2,4),semiMajorAxisAU:habitablePlanet.semiMajorAxisAU,semiMajorAxisM:habitablePlanet.semiMajorAxisM,orbitalPeriodSeconds:habitablePlanet.orbitalPeriodSeconds,orbitalPeriodYears:habitablePlanet.orbitalPeriodYears,equilibriumTemperatureK:temp,incidentFluxEarth:habitablePlanet.incidentFluxEarth,composition,surfaceRegime:surfaceRegimeFor("Super-Earth",temp,composition),thermalRegime:habitablePlanet.thermalRegime,iceCoverageFraction:0,subsurfaceOceanPossible:false,atmosphereRegime:"secondary-atmosphere",atmosphereComposition:{hydrogen:.12,helium:.02,nitrogen:.68,carbonDioxide:.18},surfacePressureBar:between(rng,1.2,8),conservativeHabitableZone:habitablePlanet.conservativeHabitableZone});
   partner.eccentricity=habitablePlanet.eccentricity;partner.inclinationDeg=habitablePlanet.inclinationDeg;partner.longitudeAscendingNodeDeg=habitablePlanet.longitudeAscendingNodeDeg;partner.argumentOfPeriapsisDeg=habitablePlanet.argumentOfPeriapsisDeg;partner.meanAnomalyAtEpochDeg=habitablePlanet.meanAnomalyAtEpochDeg;
   attachMutualPair(habitablePlanet,partner,rng,"habitable-super-earth");
   break;
  }
 }
 if(plan.allowMutualPairs!==false&&!allPlanets.some(planet=>planet.mutualBinary)&&rng()<.065){
  for(const domain of domainOrder){
   const pairCandidates=domain.planets.filter(planet=>!planet.isHabitableCandidate&&!planet.mutualBinary&&planet.classification==="Rocky");
   if(pairCandidates.length<2)continue;
   const a=pairCandidates[0],b=pairCandidates[1];
   b.semiMajorAxisAU=a.semiMajorAxisAU;b.semiMajorAxisM=a.semiMajorAxisM;b.orbitalPeriodSeconds=a.orbitalPeriodSeconds;b.orbitalPeriodYears=a.orbitalPeriodYears;
   b.eccentricity=a.eccentricity;b.inclinationDeg=a.inclinationDeg;b.longitudeAscendingNodeDeg=a.longitudeAscendingNodeDeg;b.argumentOfPeriapsisDeg=a.argumentOfPeriapsisDeg;b.meanAnomalyAtEpochDeg=a.meanAnomalyAtEpochDeg;
   attachMutualPair(a,b,rng,"terrestrial-double");break;
  }
 }
 generateMoonSystems(allPlanets,rng,planet=>{const host=stars.find(star=>star.id===planet.hostStarId);return host?.massKg||(planet.orbitingGroup==="system"?totalMassKg:centralMassKg);});
 for(const planet of allPlanets){planet.rings=makeRings(planet,rng);placeRingMoonlets(planet,rng);planet.analogue=planetAnalogueFor(planet);}
 system.stars=stars;system.planets=allPlanets;system.totalLuminositySolar=totalLuminositySolar;
 system.planetaryGeneration="host-first";
 const planetaryGroups={central:centralDomain.planets.map(planet=>planet.id),system:systemDomain.planets.map(planet=>planet.id)};
 for(const domain of accessoryDomains)planetaryGroups[domain.groupId]=domain.planets.map(planet=>planet.id);
 const trojanPlanets=allPlanets.filter(planet=>planet.trojanOrbit);
 if(trojanSelection)planetaryGroups["trojan-"+trojanSelection.levelId]=trojanPlanets.map(planet=>planet.id);
 system.stellarHierarchy={model:"Nested Jacobi hierarchy: stars and stable orbital zones established before host-specific planet generation",centralStarIds,accessoryStarIds:stars.slice(centralCount).map(star=>star.id),levels,centralMassKg,centralLuminositySolar,totalMassKg,totalLuminositySolar,centralBarycenterPositionM,systemBarycenterPositionM,systemInnerStableAU,criticalOuterAU,centralStableOuterAU:planetOuterAU,planetOuterAU,planetaryGroups,trojanPlanets:trojanPlanets.map(planet=>({planetId:planet.id,point:planet.trojanOrbit.point,levelId:planet.trojanOrbit.levelId})),stabilityModel:"Nested Jacobi stellar orbits; circumstellar planets screened with the Holman–Wiegert S-type fit; L4/L5 candidates screened with the Routh/Gascheau mass-ratio criterion"};
 system.architecture={...(system.architecture||{}),type:"hierarchical-stellar-multiple",centralSystemType:system.binary?"close-binary":"single",starCount:stars.length,accessoryStarCount:accessories.length,trojanPlanetCount:trojanPlanets.length,planetaryOrbit:centralCount===1?"Circumstellar planets around the central and accessory stars":"Circumbinary central planets plus accessory-star circumstellar systems"};
 system.habitableZones=[{starId:centralCount===1?centralStars[0].id:null,innerAU:round(centralHZInner,6),outerAU:round(centralHZOuter,6)},...accessoryDomains.map(domain=>({starId:domain.hostStarId,innerAU:round(domain.habitableInner,6),outerAU:round(domain.habitableOuter,6)}))];
 system.habitableZone={innerAU:round(centralHZInner,6),outerAU:round(centralHZOuter,6),model:"Stellar flux zones evaluated after constructing the complete hierarchical stellar system; planetary candidates are generated directly around their final hosts."};
 system.orbitalArchitecture={...(system.orbitalArchitecture||{}),model:"Planetary populations are allocated to stable central, accessory-star, and outer circumsystem zones before the bodies are generated."};
 delete system.planetGenerationPlan;
 return system;
}
function generateSystem(options){
 const o=options||{},seed=String(o.seed||"world-001"),requestedCount=Math.max(3,Math.min(30,Math.round(Number(o.planetCount)||15))),isBlackHoleSystem=o.centralMode==="black-hole"||o.centralMode==="black-hole-siphon";
 const legacyMode=String(o.habitableWorldMode||"random");
 let requestedHabitableWorldCount;
 if(o.habitableWorldCount!=null)requestedHabitableWorldCount=Math.max(0,Math.min(5,Math.round(Number(o.habitableWorldCount)||0)));
 else if(legacyMode==="none"||legacyMode==="moon")requestedHabitableWorldCount=0;
 else if(legacyMode.trim()!==""&&Number.isFinite(Number(legacyMode)))requestedHabitableWorldCount=Math.max(0,Math.min(5,Math.round(Number(legacyMode))));
 else{const q=randomFrom(seed+"|habitable-world-count")();requestedHabitableWorldCount=q<.16?0:q<.80?1:q<.95?2:3;}
 // A black hole has no stellar habitable zone, but its accessory stars may host habitable planets.
 const legacyForcedMoon=legacyMode==="moon"||Boolean(o.habitableMoon);
 const habitableMoonEnabled=!isBlackHoleSystem&&(Boolean(o.habitableMoonEnabled)||legacyForcedMoon);
 const generateHabitableMoon=!isBlackHoleSystem&&(legacyForcedMoon||habitableMoonEnabled)&&requestedHabitableWorldCount>0;
 const dwarfRng=randomFrom(seed+"|outer-dwarf-pair"),makeDwarfPairFlag=o.dwarfPairMode==="yes"?requestedCount>=5:o.dwarfPairMode==="no"?false:requestedCount>=8&&dwarfRng()<.65;
 const baseOptions={...o,habitableWorldCount:requestedHabitableWorldCount,habitableWorldMode:"count",habitableMoon:generateHabitableMoon&&requestedHabitableWorldCount>0,planetCount:requestedCount-(makeDwarfPairFlag?2:0)};
 let system;
 const selectedAccessoryStars=Array.isArray(o.accessoryStars)?o.accessoryStars.slice(0,2):legacyAccessoryRecipe(o.accessoryStarMode||"none");
 const hasAccessoryStars=selectedAccessoryStars.some(value=>Boolean(value&&value!=="none"&&value!==""));
 if(isBlackHoleSystem&&!hasAccessoryStars)baseOptions.habitableWorldCount=0;
 if(o.centralMode!=null||hasAccessoryStars||o.accessoryStarMode!=null){
  const centralRng=randomFrom(seed+"|central-system-mode");
  let centralMode=o.centralMode||"single";
  if(centralMode==="random"){const q=centralRng();centralMode=q<.14?"red-dwarf-binary":q<.34?"binary":"single";}
  system=generateBinarySystem({...baseOptions,starClass:isBlackHoleSystem?"black-hole":baseOptions.starClass,deferPlanetGeneration:hasAccessoryStars,binaryMode:centralMode==="binary"?"equal-mass":centralMode==="red-dwarf-binary"?"central-primary-red-dwarf":centralMode==="black-hole-siphon"?"black-hole-siphon":"single"});
  if(hasAccessoryStars){
   system._requestedAccessoryStars=selectedAccessoryStars;
   generateHierarchicalPlanetarySystem(system,o.accessoryStarMode||"none",seed);
   delete system._requestedAccessoryStars;
  }
 }else system=generateBinarySystem(baseOptions);
 if(generateHabitableMoon&&!system.habitableExomoon)applyHabitableMoonScenario(system);
 if(system.stars.length===1){system.stars[0].positionM=[0,0,0];system.totalLuminositySolar=system.stars[0].luminositySolar;for(const planet of system.planets){planet.hostStarId=null;planet.orbitType="single-star";}}
 if(isBlackHoleSystem){const hole=system.stars.find(star=>star.isBlackHole)||system.stars[0],spin=BlackHolePhysics.clamp(Number(hole.spinDimensionless)||0,-0.998,0.998),transfer=system.binary?.massTransfer,eddingtonRatio=Number(transfer?.accretionState?.eddingtonRatio)||0;system.architecture={...(system.architecture||{}),type:system.binary?.type==="black-hole-supergiant-wind-fed"?"massive-black-hole-supergiant-binary":system.binary?.massTransfer?"stellar-black-hole-binary":"stellar-mass-black-hole",centralObject:"stellar-mass black hole",starCount:system.stars.length};system.blackHole={id:hole.id,massKg:hole.massKg,schwarzschildRadiusM:hole.radiusM,spinDimensionless:spin,iscoRadiusM:BlackHolePhysics.iscoRadiusInGravitationalRadii(spin)*0.5*hole.radiusM,radiativeEfficiency:BlackHolePhysics.radiativeEfficiency(spin),eddingtonLuminosityW:BlackHolePhysics.eddingtonLuminosity(hole.massSolar),accretionDisk:{innerRadiusM:system.binary?.massTransfer?.blackHoleId===hole.id&&system.binary.massTransfer.feedingEnabled?(hole.iscoRadiusM||BlackHolePhysics.iscoRadiusInGravitationalRadii(spin)*0.5*hole.radiusM):hole.radiusM*3,outerRadiusM:system.binary?.massTransfer?.feedingEnabled?system.binary.massTransfer.accretionDiskOuterRadiusM:hole.radiusM*28},feedingState:!transfer?.feedingEnabled?"dormant":eddingtonRatio<0.01?"weak":eddingtonRatio<0.3?"moderate":"strong",accretionRateSolarPerYear:transfer?.feedingEnabled?Number(transfer?.accretionState?.accretionRateSolarPerYear)||0:0,eddingtonRatio:transfer?.feedingEnabled?eddingtonRatio:0,lensingModel:"Schwarzschild geodesic integration; spin-dependent disk ISCO and orbital-color approximation",massTransfer:transfer||null};system.habitableZone={innerAU:0,outerAU:0,model:"No stellar habitable zone around the black hole; separate accessory stars may host their own habitable planets."};}
 if(makeDwarfPairFlag){
  const pair=makeDwarfPlanetPair(system,dwarfRng);system.planets.push(...pair);
  const pairGroup=pair[0].orbitingGroup;
  if(pairGroup&&system.stellarHierarchy?.planetaryGroups?.[pairGroup])system.stellarHierarchy.planetaryGroups[pairGroup].push(...pair.map(p=>p.id));
  system.dwarfPlanetBinary={id:pair[0].dwarfPairId,bodyIds:pair.map(p=>p.id),type:"icy rocky dwarf-planet binary",barycentreOrbitAU:pair[0].semiMajorAxisAU};
 }
 system.orbitalPlacement=stabilizePlanetaryOrbits(system,seed);
 system.moonOrbitalPlacement=refinalizeMoonOrbitsAfterPlanetPlacement(system,seed);
 for(const planet of system.planets)planet.analogue=planetAnalogueFor(planet);
 system.requestedBodyCount=requestedCount;system.actualBodyCount=system.planets.length;
 system.habitableWorldCount=requestedHabitableWorldCount;
 system.habitableMoonEnabled=habitableMoonEnabled;
 system.habitableMoonGenerated=Boolean(system.habitableExomoon);
 system.habitableWorldMode=String(requestedHabitableWorldCount);
 return system;
}

globalThis.WorldSimulation=Object.freeze({constants:C,hashSeed,generateSystem});
})();