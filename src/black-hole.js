/* Analytical black-hole binary and accretion model.
 * SI units at the API boundary; dimensionless orbital quantities internally.
 * This is a fast population/visualization model, not a stellar-evolution or GRMHD solver.
 */
(function(){
"use strict";
const C=Object.freeze({
 G:6.67430e-11,
 c:299792458,
 Msun:1.98847e30,
 Rsun:6.957e8,
 Lsun:3.828e26,
 sigma:5.670374419e-8,
 year:31557600
});
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const finite=(x,fallback=0)=>Number.isFinite(Number(x))?Number(x):fallback;
function rocheLobeFraction(q){
 q=Math.max(1e-8,finite(q,1));
 const q13=Math.cbrt(q),q23=q13*q13;
 return 0.49*q23/(0.6*q23+Math.log1p(q13));
}
function solveL1(donorToAccretorMassRatio){
 const q=Math.max(1e-8,finite(donorToAccretorMassRatio,1));
 const mu=q/(1+q);
 const force=x=>{
  const a=x+mu,b=x-(1-mu);
  return x-(1-mu)*a/Math.pow(Math.max(Math.abs(a),1e-10),3)-mu*b/Math.pow(Math.max(Math.abs(b),1e-10),3);
 };
 let lo=-mu+1e-7,hi=1-mu-1e-7;
 for(let i=0;i<64;i++){
  const mid=(lo+hi)*0.5;
  if(force(lo)*force(mid)<=0)hi=mid;else lo=mid;
 }
 return(lo+hi)*0.5;
}
function eddingtonLuminosity(massSolar){
 return 1.257e31*Math.max(0,finite(massSolar,1));
}
function eddingtonAccretionRate(massSolar,efficiency=0.1){
 return eddingtonLuminosity(massSolar)/(Math.max(0.01,finite(efficiency,0.1))*C.c*C.c);
}
function iscoRadiusInGravitationalRadii(spin=0){
 const a=clamp(finite(spin),-0.998,0.998),z1=1+Math.cbrt(1-a*a)*(Math.cbrt(1+a)+Math.cbrt(1-a));
 const z2=Math.sqrt(3*a*a+z1*z1);
 return 3+z2-Math.sign(a||1)*Math.sqrt(Math.max(0,(3-z1)*(3+z1+2*z2)));
}
function radiativeEfficiency(spin=0){
 const r=iscoRadiusInGravitationalRadii(spin);
 return clamp(1-Math.sqrt(Math.max(0,1-2/(3*r))),0.038,0.42);
}
function ritterMassTransferRate({baseRateKgS,overfillM,pressureScaleHeightM}){
 const base=Math.max(0,finite(baseRateKgS));
 const scale=Math.max(1,finite(pressureScaleHeightM,1));
 return base*Math.exp(clamp(finite(overfillM)/scale,-30,30));
}
function windCaptureRate({blackHoleMassSolar,separationM,windMassLossRateKgS,windVelocityMS,orbitalVelocityMS=0,focusFactor=1}){
 const mass=Math.max(0,finite(blackHoleMassSolar))*C.Msun;
 const separation=Math.max(1,finite(separationM,1));
 const v=Math.max(1,Math.hypot(finite(windVelocityMS),finite(orbitalVelocityMS)));
 const accretionRadius=2*C.G*mass/(v*v);
 const captureFraction=clamp(focusFactor*Math.pow(accretionRadius/(2*separation),2),0,0.5);
 return {captureFraction,accretionRadiusM:accretionRadius,rateKgS:Math.max(0,finite(windMassLossRateKgS))*captureFraction};
}
function deriveAccretionState(input={}){
 const mass=Math.max(1,finite(input.blackHoleMassSolar,10));
 const spin=clamp(finite(input.spin),-0.998,0.998);
 const eta=radiativeEfficiency(spin);
 const mode=input.mode==="roche-overflow"?"roche-overflow":"focused-wind";
 let supplyKgS=0,captureFraction=0,accretionRadiusM=0;
 if(mode==="focused-wind"){
  const capture=windCaptureRate({
   blackHoleMassSolar:mass,separationM:input.separationM,
   windMassLossRateKgS:input.windMassLossRateKgS,
   windVelocityMS:input.windVelocityMS,orbitalVelocityMS:input.orbitalVelocityMS,
   focusFactor:input.focusFactor||1
  });
  supplyKgS=capture.rateKgS;captureFraction=capture.captureFraction;accretionRadiusM=capture.accretionRadiusM;
 }else{
  supplyKgS=Math.max(0,finite(input.massTransferRateKgS));
 }
 const eddRate=eddingtonAccretionRate(mass,eta);
 const accretionRateKgS=Math.min(supplyKgS,eddRate*1.5);
 const eddingtonRatio=accretionRateKgS/Math.max(eddRate,1e-30);
 const luminosityW=Math.min(eta*accretionRateKgS*C.c*C.c,1.5*eddingtonLuminosity(mass));
 const regime=eddingtonRatio<0.01?"radiatively-inefficient":eddingtonRatio>0.3?"slim-or-supercritical":"radiatively-efficient";
 const donorWindRate=Math.max(0,finite(input.windMassLossRateKgS));
 const envelopeMass=Math.max(0,finite(input.donorEnvelopeMassSolar,5));
 const windLifetimeYears=donorWindRate>0?envelopeMass*C.Msun/donorWindRate/C.year:0;
 const remainingLifeYears=Math.max(0,finite(input.donorRemainingLifeYears,windLifetimeYears));
 return {
  modelVersion:1,mode,spinDimensionless:spin,iscoRadiusGravitationalRadii:iscoRadiusInGravitationalRadii(spin),
  radiativeEfficiency:eta,eddingtonLuminosityW:eddingtonLuminosity(mass),
  eddingtonAccretionRateKgS:eddRate,supplyRateKgS:supplyKgS,accretionRateKgS,
  accretionRateSolarPerYear:accretionRateKgS*C.year/C.Msun,
  captureFraction,accretionRadiusM,eddingtonRatio,luminosityW,
  luminositySolar:luminosityW/C.Lsun,regime,
  estimatedSupplyLifetimeYears:windLifetimeYears,
  estimatedDonorPhaseYears:remainingLifeYears>0?Math.min(windLifetimeYears||remainingLifeYears,remainingLifeYears):windLifetimeYears
 };
}
function diskFluxWm2({blackHoleMassSolar,accretionRateKgS,radiusM,innerRadiusM}){
 const mass=Math.max(1,finite(blackHoleMassSolar,1))*C.Msun,r=Math.max(finite(radiusM),1),rin=Math.max(1,finite(innerRadiusM,1));
 if(r<=rin)return 0;
 return 3*C.G*mass*Math.max(0,finite(accretionRateKgS))/(8*Math.PI*Math.pow(r,3))*(1-Math.sqrt(rin/r));
}
function thinDiskEffectiveTemperatureK(parameters){
 return Math.pow(Math.max(0,diskFluxWm2(parameters))/C.sigma,0.25);
}
function scaleHeightM({radiusM,temperatureK,meanMolecularWeight=0.62,blackHoleMassSolar}){
 const r=Math.max(1,finite(radiusM)),t=Math.max(1,finite(temperatureK,1e4));
 const mass=Math.max(1,finite(blackHoleMassSolar,1))*C.Msun;
 const soundSpeed=Math.sqrt(1.380649e-23*t/(Math.max(0.1,meanMolecularWeight)*1.66053906660e-27));
 const omega=Math.sqrt(C.G*mass/(r*r*r));
 return soundSpeed/Math.max(omega,1e-30);
}
function classifyMassTransfer({massRatio,envelopeType="radiative",mode="focused-wind",rocheFillFactor=0.9}){
 if(mode==="focused-wind")return {stable:true,classification:"wind-fed",confidence:"approximate",reason:"Wind capture does not require Roche-lobe overflow; orbital survival is evaluated separately."};
 const q=Math.max(0,finite(massRatio,1));
 const threshold=envelopeType==="convective"?0.7:3.0;
 const stable=q<threshold&&rocheFillFactor<1.08;
 return {stable,classification:stable?"potentially-stable-overflow":"likely-unstable-overflow",confidence:"screening-estimate",criticalMassRatio:threshold,reason:"Mass-ratio and envelope-response screening only; detailed binary evolution is required for a definitive stability result."};
}
globalThis.BlackHolePhysics=Object.freeze({
 constants:C,clamp,rocheLobeFraction,solveL1,eddingtonLuminosity,eddingtonAccretionRate,
 iscoRadiusInGravitationalRadii,radiativeEfficiency,ritterMassTransferRate,windCaptureRate,
 deriveAccretionState,diskFluxWm2,thinDiskEffectiveTemperatureK,scaleHeightM,classifyMassTransfer
});
})();