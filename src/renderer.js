/* Progressive WebGPU compute path tracer with adaptive, scale-preserving scene normalization. */
(function(){
"use strict";
const TRACE="\nstruct P{resolution:vec2<u32>,frame:u32,count:u32,camera:vec4<f32>,right:vec4<f32>,up:vec4<f32>,forward:vec4<f32>,sun:vec4<f32>,settings:vec4<f32>,scale:vec4<f32>,rotation:vec4<f32>,lighting:vec4<f32>,transferDonor:vec4<f32>,transferHole:vec4<f32>,transferAxis:vec4<f32>,transferMeta:vec4<f32>,transferControl1:vec4<f32>,transferControl2:vec4<f32>};\nstruct S{cr:vec4<f32>,albedo:vec4<f32>,emission:vec4<f32>,atmos:vec4<f32>,material:vec4<f32>,rotation:vec4<f32>};\nstruct H{t:f32,index:i32,n:vec3<f32>};struct L{origin:vec3<f32>,direction:vec3<f32>,startDistance:f32,scatter:vec3<f32>,transmittance:vec3<f32>};struct V{scatter:vec3<f32>,transmittance:vec3<f32>};struct D{emission:vec3<f32>,density:f32};struct M{streamEmission:vec3<f32>,streamDensity:f32,jetEmission:vec3<f32>,jetDensity:f32,streamWidth:f32,jetWidth:f32,merge:f32};struct A{diskEmission:vec3<f32>,diskDensity:f32,diskHeight:f32,streamEmission:vec3<f32>,streamDensity:f32,streamWidth:f32};\n@group(0) @binding(0) var<uniform> p:P;\n@group(0) @binding(1) var<storage,read_write> accumulation:array<vec4<f32>>;\n@group(0) @binding(2) var<storage,read> spheres:array<S>;\n@group(0) @binding(3) var output:texture_storage_2d<rgba16float,write>;\n@group(0) @binding(4) var sky:texture_2d<f32>;\n@group(0) @binding(5) var skySampler:sampler;\n@group(0) @binding(6) var surfaceMap:texture_2d<f32>;\n@group(0) @binding(7) var surfaceSampler:sampler;\n@group(0) @binding(8) var cloudMap:texture_2d<f32>;\n@group(0) @binding(9) var cloudSampler:sampler;\n@group(0) @binding(10) var planetSurfaceMap:texture_2d_array<f32>;\n@group(0) @binding(11) var planetSurfaceSampler:sampler;\n@group(0) @binding(12) var planetCloudMap:texture_2d_array<f32>;\n@group(0) @binding(13) var planetCloudSampler:sampler;\nfn rnd(s:ptr<function,u32>)->f32{*s=*s^(*s<<13u);*s=*s^(*s>>17u);*s=*s^(*s<<5u);return f32(*s)/4294967295.0;}\nfn cloudUv(n:vec3<f32>,rotation:f32)->vec2<f32>{let longitude=atan2(n.y,n.x)-rotation;return vec2<f32>(0.5-longitude/6.28318530718,acos(clamp(n.z,-1.0,1.0))/3.14159265359);}\nfn rotateSurfaceNormal(n:vec3<f32>,angle:f32)->vec3<f32>{let c=cos(angle);let s=sin(angle);return vec3<f32>(n.x*c+n.y*s,-n.x*s+n.y*c,n.z);}\nfn bodyLocalNormal(n:vec3<f32>,rotation:vec4<f32>)->vec3<f32>{let pole=normalize(rotation.yzw);let reference=select(vec3<f32>(0.0,0.0,1.0),vec3<f32>(0.0,1.0,0.0),abs(pole.z)>0.995);let east=normalize(cross(reference,pole));let north=cross(pole,east);let local=vec3<f32>(dot(n,east),dot(n,north),dot(n,pole));return rotateSurfaceNormal(local,rotation.x);}\nfn bodyWorldVector(v:vec3<f32>,rotation:vec4<f32>)->vec3<f32>{let pole=normalize(rotation.yzw);let reference=select(vec3<f32>(0.0,0.0,1.0),vec3<f32>(0.0,1.0,0.0),abs(pole.z)>0.995);let east=normalize(cross(reference,pole));let north=cross(pole,east);let local=rotateSurfaceNormal(v,-rotation.x);return east*local.x+north*local.y+pole*local.z;}\nfn cloudCoverage(n:vec3<f32>,rotation:f32)->f32{return textureSampleLevel(cloudMap,cloudSampler,cloudUv(n,rotation),0.0).r;}\nfn cloudLayerDensity(n:vec3<f32>,rotation:vec4<f32>,heightRatio:f32,surfaceSlot:f32)->f32{\n let altitude=clamp((heightRatio-1.0)/0.0033,0.0,1.0);\n let localNormal=bodyLocalNormal(n,rotation);\n let phase=dot(localNormal,vec3<f32>(7.3,5.1,9.7));\n let shear=vec2<f32>(sin(phase+altitude*2.4),cos(phase*0.71-altitude*2.0));\n let uv=cloudUv(localNormal,0.0)+shear*(0.00025+0.0011*altitude)*altitude;\n var layers:vec4<f32>;\n if(surfaceSlot>0.5){layers=textureSampleLevel(planetCloudMap,planetCloudSampler,uv,i32(surfaceSlot-1.0),0.0).rgba;}else{layers=textureSampleLevel(cloudMap,cloudSampler,uv,0.0).rgba;}\n let low=smoothstep(1.00008,1.00016,heightRatio)*(1.0-smoothstep(1.00040,1.00052,heightRatio));\n let conv=smoothstep(1.00018,1.00038,heightRatio)*(1.0-smoothstep(1.00172,1.00198,heightRatio));\n let front=smoothstep(1.00042,1.00068,heightRatio)*(1.0-smoothstep(1.00155,1.00182,heightRatio));\n let cirrus=smoothstep(1.00122,1.00155,heightRatio)*(1.0-smoothstep(1.00292,1.00328,heightRatio));\n return clamp(layers.r*low*0.64+layers.g*conv*0.70+layers.b*front*0.58+layers.a*cirrus*0.22,0.0,1.0);\n}\nfn roots(ro:vec3<f32>,rd:vec3<f32>,c:vec3<f32>,r:f32)->vec2<f32>{\n let o=ro-c;\n let a=dot(rd,rd);\n if(a<1e-16){return vec2<f32>(-1.0);}\n let b=dot(o,rd);\n let c0=dot(o,o)-r*r;\n // Cross product computes perpendicular distance without subtracting\n // enormous, nearly equal squared ray distances.\n let perpendicular=cross(o,rd);\n let discriminant=a*r*r-dot(perpendicular,perpendicular);\n if(discriminant<0.0){return vec2<f32>(-1.0);}\n let root=sqrt(max(discriminant,0.0));\n // Stable quadratic form: calculate the far root first, then recover the\n // near root from the product of roots.\n let q=-b-select(-root,root,b>=0.0);\n if(abs(q)<1e-20){\n  let tangent=-b/a;\n  return vec2<f32>(tangent,tangent);\n }\n let t0=q/a;\n let t1=c0/q;\n return vec2<f32>(min(t0,t1),max(t0,t1));\n}\nfn diskSurfaceCrossing(center:vec3<f32>,rs:f32,entryRadial:vec3<f32>,entryTangent:vec3<f32>,fromState:vec3<f32>,toState:vec3<f32>,disk:S)->vec4<f32>{\n let fromRadial=entryRadial*cos(fromState.z)+entryTangent*sin(fromState.z);\n let toRadial=entryRadial*cos(toState.z)+entryTangent*sin(toState.z);\n let fromPoint=center+fromRadial*(fromState.x*rs);\n let toPoint=center+toRadial*(toState.x*rs);\n let fromHeight=fromPoint.z-disk.cr.z;\n let toHeight=toPoint.z-disk.cr.z;\n if((fromHeight<0.0&&toHeight>=0.0)||(fromHeight>0.0&&toHeight<=0.0)){\n  let fraction=clamp(fromHeight/(fromHeight-toHeight),0.0,1.0);\n  let crossingState=mix(fromState,toState,fraction);\n  let crossingRadial=entryRadial*cos(crossingState.z)+entryTangent*sin(crossingState.z);\n  let point=center+crossingRadial*(crossingState.x*rs);\n  let radial=length((point-disk.cr.xyz).xy);\n  if(radial>disk.cr.w&&radial<disk.albedo.w){return vec4<f32>(point,1.0);}\n }\n return vec4<f32>(0.0);\n}\nfn asteroidField(point:vec3<f32>,s:S)->f32{\n let local=point-s.cr.xyz;\n let radius=length(local);\n let direction=local/max(radius,1e-8);\n let seed=s.material.y;\n let axes=vec3<f32>(\n  0.90+0.20*hash3(vec3<f32>(seed,1.0,7.0),seed+2.0),\n  0.90+0.20*hash3(vec3<f32>(seed,3.0,11.0),seed+5.0),\n  0.90+0.20*hash3(vec3<f32>(seed,13.0,2.0),seed+9.0)\n );\n let broad=fbm3(direction*vec3<f32>(4.0,4.7,5.2),seed+13.0,3u);\n let detail=fbm3(direction*vec3<f32>(10.0,8.7,11.3),seed+37.0,2u);\n let deformation=0.80+broad*0.36+(detail-0.5)*0.14;\n return length(local*axes)-s.cr.w*deformation;\n}\nfn asteroidHitDistance(ro:vec3<f32>,rd:vec3<f32>,s:S)->f32{\n let projectedDiameter=s.cr.w*f32(p.resolution.y)/(max(length(s.cr.xyz-p.camera.xyz),s.cr.w)*max(p.settings.x,1e-5));\n if(projectedDiameter<2.0){let coarse=roots(ro,rd,s.cr.xyz,s.cr.w);if(coarse.x>0.000001){return coarse.x;}return coarse.y;}\n let bounds=roots(ro,rd,s.cr.xyz,s.cr.w*1.42);\n if(bounds.y<0.000001){return -1.0;}\n let first=max(bounds.x,0.000001);\n let last=bounds.y;\n var previousT=first;\n var previousDistance=asteroidField(ro+rd*first,s);\n if(previousDistance<=0.0){return first;}\n for(var step=1u;step<=32u;step=step+1u){\n  let currentT=first+(last-first)*(f32(step)/32.0);\n  let currentDistance=asteroidField(ro+rd*currentT,s);\n  if(currentDistance<=0.0&&previousDistance>0.0){\n   var low=previousT;\n   var high=currentT;\n   for(var refine=0u;refine<7u;refine=refine+1u){\n    let middle=(low+high)*0.5;\n    if(asteroidField(ro+rd*middle,s)>0.0){low=middle;}else{high=middle;}\n   }\n   return (low+high)*0.5;\n  }\n  previousT=currentT;\n  previousDistance=currentDistance;\n }\n return -1.0;\n}\nfn asteroidNormal(point:vec3<f32>,s:S)->vec3<f32>{\n let projectedDiameter=s.cr.w*f32(p.resolution.y)/(max(length(s.cr.xyz-p.camera.xyz),s.cr.w)*max(p.settings.x,1e-5));\n if(projectedDiameter<2.0){return normalize(point-s.cr.xyz);}\n let eps=max(s.cr.w*0.0015,1e-8);\n let dx=vec3<f32>(eps,0.0,0.0);\n let dy=vec3<f32>(0.0,eps,0.0);\n let dz=vec3<f32>(0.0,0.0,eps);\n return normalize(vec3<f32>(\n  asteroidField(point+dx,s)-asteroidField(point-dx,s),\n  asteroidField(point+dy,s)-asteroidField(point-dy,s),\n  asteroidField(point+dz,s)-asteroidField(point-dz,s)\n ));\n}\nfn bodyHitDistance(ro:vec3<f32>,rd:vec3<f32>,s:S)->f32{\n if(s.material.x>2.5&&s.material.x<3.5){return asteroidHitDistance(ro,rd,s);}\n let t=roots(ro,rd,s.cr.xyz,s.cr.w);\n if(t.x>0.000001){return t.x;}\n return t.y;\n}\nfn ringT(ro:vec3<f32>,rd:vec3<f32>,s:S)->f32{let n=normalize(s.atmos.xyz);let denom=dot(rd,n);if(abs(denom)<0.000001){return -1.0;}let t=dot(s.cr.xyz-ro,n)/denom;if(t<=0.000001){return -1.0;}let radius=length(ro+rd*t-s.cr.xyz);if(radius<s.cr.w||radius>s.albedo.w){return -1.0;}return t;}\nfn ringNoise1D(position:f32,seed:f32)->f32{\n let cell=floor(position);\n let fraction=fract(position);\n let blend=fraction*fraction*(3.0-2.0*fraction);\n let offset=vec3<f32>(seed*0.017,seed*0.037,seed*0.071);\n let a=hash3(vec3<f32>(cell,0.0,0.0)+offset,seed);\n let b=hash3(vec3<f32>(cell+1.0,0.0,0.0)+offset,seed);\n return mix(a,b,blend);\n}\nfn ringGapMask(ratio:f32,center:f32,halfWidth:f32,edge:f32)->f32{\n let inside=smoothstep(center-halfWidth-edge,center-halfWidth+edge,ratio);\n let outside=1.0-smoothstep(center+halfWidth-edge,center+halfWidth+edge,ratio);\n return inside*outside;\n}\nfn ringDensity(ratio:f32,s:S)->f32{\n let seed=s.material.y;\n // Radial-only noise: every density boundary is a perfect concentric circle.\n let broad=ringNoise1D(ratio*31.0,seed+11.0);\n let medium=ringNoise1D(ratio*173.0,seed+29.0);\n let fine=ringNoise1D(ratio*887.0,seed+47.0);\n let ultraFine=ringNoise1D(ratio*2317.0,seed+71.0);\n let mediumRidges=pow(smoothstep(0.22,0.82,medium),1.45);\n let fineRidges=pow(smoothstep(0.25,0.86,fine),1.30);\n let grain=0.82+0.28*(ultraFine-0.5);\n let clumping=clamp(0.66+0.72*broad+0.64*mediumRidges+0.24*fineRidges,0.16,1.72);\n var profile=0.012;\n if(s.material.x>9.5&&s.material.x<10.5){\n  let cRing=smoothstep(0.012,0.055,ratio)*(1.0-smoothstep(0.275,0.325,ratio));\n  let bRing=smoothstep(0.305,0.345,ratio)*(1.0-smoothstep(0.675,0.715,ratio));\n  let aRing=smoothstep(0.775,0.815,ratio)*(1.0-smoothstep(0.955,0.99,ratio));\n  let regionalDepth=0.24+0.26*broad+0.22*mediumRidges+0.10*fineRidges;\n  profile=0.012+regionalDepth*(0.56*cRing+2.12*bRing+0.90*aRing);\n  let cassini=ringGapMask(ratio,0.744,0.032,0.008);\n  profile*=1.0-0.985*cassini;\n  profile+=0.095*ringGapMask(ratio,0.718,0.0018,0.0010);\n  profile+=0.070*ringGapMask(ratio,0.752,0.0012,0.0007);\n  profile+=0.050*ringGapMask(ratio,0.766,0.0010,0.0006);\n  profile*=1.0-0.985*ringGapMask(ratio,0.906,0.0048,0.0018);\n  profile*=1.0-0.990*ringGapMask(ratio,0.982,0.0022,0.0010);\n  profile*=1.0-0.84*ringGapMask(ratio,0.125,0.0028,0.0011);\n  profile*=1.0-0.88*ringGapMask(ratio,0.224,0.0018,0.0008);\n  profile*=1.0-0.76*ringGapMask(ratio,0.438,0.0015,0.0007);\n  profile*=1.0-0.72*ringGapMask(ratio,0.592,0.0012,0.0006);\n  for(var gapIndex:u32=0u;gapIndex<18u;gapIndex=gapIndex+1u){\n   let id=f32(gapIndex);\n   let centerHash=hash3(vec3<f32>(id,3.0,7.0),seed+83.0);\n   let widthHash=hash3(vec3<f32>(id,11.0,19.0),seed+97.0);\n   let depthHash=hash3(vec3<f32>(id,23.0,5.0),seed+109.0);\n   let gapCenter=0.055+0.625*centerHash;\n   let gapWidth=0.0012+0.0038*widthHash;\n   let gap=smoothstep(gapWidth,gapWidth+0.0014,abs(ratio-gapCenter));\n   profile*=mix(0.035,1.0,gap*depthHash+gap*(1.0-depthHash)*0.84);\n  }\n  profile*=0.18+1.12*mediumRidges+0.38*fineRidges;\n }else if(s.material.x>8.5&&s.material.x<9.5){\n  let inner=smoothstep(0.015,0.075,ratio)*(1.0-smoothstep(0.265,0.325,ratio));\n  let middle=smoothstep(0.345,0.395,ratio)*(1.0-smoothstep(0.605,0.665,ratio));\n  let outer=smoothstep(0.69,0.75,ratio)*(1.0-smoothstep(0.91,0.97,ratio));\n  profile=(0.16+0.20*broad+0.20*mediumRidges)*(0.68*inner+0.42*middle+0.25*outer);\n  profile*=1.0-0.97*ringGapMask(ratio,0.309,0.012,0.004);\n  profile*=1.0-0.94*ringGapMask(ratio,0.655,0.010,0.004);\n  profile*=1.0-0.88*ringGapMask(ratio,0.928,0.006,0.0025);\n  profile*=0.24+1.0*mediumRidges+0.28*fineRidges;\n }else{\n  let innerZone=smoothstep(0.02,0.10,ratio)*(1.0-smoothstep(0.39,0.46,ratio));\n  let outerZone=smoothstep(0.53,0.60,ratio)*(1.0-smoothstep(0.91,0.98,ratio));\n  profile=(innerZone+outerZone)*(0.08+0.78*mediumRidges+0.25*fineRidges);\n  profile*=1.0-0.985*ringGapMask(ratio,0.475,0.025,0.008);\n  profile*=1.0-0.96*ringGapMask(ratio,0.825,0.012,0.004);\n }\n return max(profile*clumping*grain,0.0002);\n}\nfn ringMaterialColor(ratio:f32,s:S)->vec3<f32>{\n let radial=clamp(ratio,0.0,1.0);\n let grain=ringNoise1D(radial*210.0,s.material.y+173.0);\n let neutral=vec3<f32>(dot(s.albedo.rgb,vec3<f32>(0.299,0.587,0.114)));\n if(s.material.x>9.5&&s.material.x<10.5){\n  let cColor=vec3<f32>(0.62,0.61,0.63);\n  let bColor=vec3<f32>(1.18,1.15,1.13);\n  let gapColor=vec3<f32>(0.24,0.24,0.27);\n  let aColor=vec3<f32>(0.88,0.85,0.88);\n  var region=mix(cColor,bColor,smoothstep(0.285,0.335,radial));\n  region=mix(region,gapColor,smoothstep(0.690,0.720,radial)*(1.0-smoothstep(0.765,0.790,radial)));\n  region=mix(region,aColor,smoothstep(0.765,0.805,radial));\n  region*=0.91+0.16*grain;\n  return mix(s.albedo.rgb,neutral,0.68)*region;\n }\n if(s.material.x>8.5&&s.material.x<9.5){\n  return mix(s.albedo.rgb,neutral,0.34)*vec3<f32>(0.92,0.84,0.73)*(0.90+0.16*grain);\n }\n return mix(s.albedo.rgb,neutral,0.48)*vec3<f32>(0.88,0.94,1.02)*(0.92+0.14*grain);\n}\nfn ringTransmittance(ro:vec3<f32>,rd:vec3<f32>,s:S)->f32{\n let t=ringT(ro,rd,s);\n if(t<0.0){return 1.0;}\n let point=ro+rd*t;\n let ratio=(length(point-s.cr.xyz)-s.cr.w)/max(s.albedo.w-s.cr.w,1e-8);\n let mu=max(abs(dot(normalize(s.atmos.xyz),rd)),0.025);\n let normalOpticalDepth=max(s.material.z,0.0)*ringDensity(ratio,s);\n // Treat unresolved ring wakes as a mixture of clear sightlines and denser\n // particle clumps. Scale clump depth so the mean normal optical depth is preserved.\n let localDensity=ringDensity(ratio,s);\n let porosity=clamp(0.035+0.045*(1.0-localDensity),0.035,0.08);\n let clumpOpticalDepth=normalOpticalDepth/max(1.0-porosity,0.05);\n let clumpTransmission=exp(-min(clumpOpticalDepth/mu,24.0));\n return clamp(porosity+(1.0-porosity)*clumpTransmission,0.0,1.0);\n}\nfn hit(ro:vec3<f32>,rd:vec3<f32>)->H{var best=H(1.0e30,-1,vec3<f32>(0.0));for(var i=0u;i<p.count;i=i+1u){let s=spheres[i];if(p.lighting.z>0.5&&s.material.x>14.5&&s.material.x<15.5){continue;}var d=-1.0;var normal=vec3<f32>(0.0);if(s.atmos.w>0.5){d=ringT(ro,rd,s);if(d>0.0){let n=normalize(s.atmos.xyz);normal=select(n,-n,dot(rd,n)>0.0);}}else{if(s.material.x>2.5&&s.material.x<3.5){d=asteroidHitDistance(ro,rd,s);if(d>0.000001){normal=asteroidNormal(ro+rd*d,s);}}else{let t=roots(ro,rd,s.cr.xyz,s.cr.w);d=t.x;if(d<0.000001){d=t.y;}if(d>0.000001){normal=normalize(ro+rd*d-s.cr.xyz);}}}if(d>0.000001&&d<best.t){best=H(d,i32(i),normal);}}return best;}\nfn shadow(ro:vec3<f32>,rd:vec3<f32>,maximum:f32)->f32{\n var visibility=1.0;\n for(var i=1u;i<p.count;i=i+1u){\n  let s=spheres[i];\n  if(s.atmos.w>0.5){let t=ringT(ro,rd,s);if(t>0.00001&&t<maximum){visibility*=ringTransmittance(ro,rd,s);}}\n  else{let t=bodyHitDistance(ro,rd,s);if(t>0.00001&&t<maximum){return 0.0;}}\n }\n return visibility;\n}\nfn shadowSurface(ro:vec3<f32>,rd:vec3<f32>,maximum:f32,ignore:i32)->f32{\n var visibility=1.0;\n for(var i=1u;i<p.count;i=i+1u){\n  if(i32(i)==ignore){continue;}\n  let s=spheres[i];\n  if(s.atmos.w>0.5){let t=ringT(ro,rd,s);if(t>0.00001&&t<maximum){visibility*=ringTransmittance(ro,rd,s);}}\n  else{let t=bodyHitDistance(ro,rd,s);if(t>0.00001&&t<maximum){return 0.0;}}\n }\n return visibility;\n}\n// Exact overlap of the apparent solar and occluder discs on the unit sphere.\n// The two spherical-cap lens is split into one circular segment from each cap.\n// Half-angle products and a stable segment expression avoid the catastrophic\n// cancellation in the usual 2*pi spherical-triangle formula at small angular radii.\nfn sphericalCapArea(radius:f32)->f32{\n let halfSine=sin(radius*0.5);\n return 12.566370614359172*halfSine*halfSine;\n}\nfn sphericalCapSegment(radius:f32,centerAngle:f32)->f32{\n let pi=3.141592653589793;\n let isMajor=centerAngle>pi*0.5;\n let angle=select(centerAngle,pi-centerAngle,isMajor);\n let sn=sin(angle);\n let cs=max(cos(angle),0.0);\n let oneMinusCosRadius=2.0*sin(radius*0.5)*sin(radius*0.5);\n // This is angle - atan2(cos(radius)*sin(angle),cos(angle)), evaluated\n // directly with atan2 so the small difference is not formed by subtraction.\n let delta=atan2(sn*cs*oneMinusCosRadius,cs*cs+cos(radius)*sn*sn);\n let minorArea=max(2.0*(angle*oneMinusCosRadius-delta),0.0);\n if(isMajor){return max(sphericalCapArea(radius)-minorArea,0.0);}\n return minorArea;\n}\nfn sphericalCapCoverage(sourceRadius:f32,occluderRadius:f32,separation:f32)->f32{\n let pi=3.141592653589793;\n if(separation>=sourceRadius+occluderRadius){return 0.0;}\n let sourceArea=sphericalCapArea(sourceRadius);\n if(separation<=abs(sourceRadius-occluderRadius)){\n  return clamp(sphericalCapArea(min(sourceRadius,occluderRadius))/max(sourceArea,1e-30),0.0,1.0);\n }\n\n let x=sin(sourceRadius*0.5)*sin(sourceRadius*0.5);\n let y=sin(occluderRadius*0.5)*sin(occluderRadius*0.5);\n // Spherical-triangle angles at the two cap centers. Factored\n // sine differences avoid subtracting nearly equal cosines near tangency.\n let denominatorA=max(0.5*sin(sourceRadius)*sin(separation),1e-20);\n let numeratorA=x*cos(separation)\n              +sin((separation+occluderRadius)*0.5)*sin((separation-occluderRadius)*0.5);\n let cosA=clamp(numeratorA/denominatorA,-1.0,1.0);\n let productA=max(sin((sourceRadius+occluderRadius-separation)*0.5),0.0)\n             *max(sin((occluderRadius-sourceRadius+separation)*0.5),0.0)\n             *max(sin((sourceRadius+occluderRadius+separation)*0.5),0.0)\n             *max(sin((sourceRadius+separation-occluderRadius)*0.5),0.0);\n let sinA=clamp(2.0*sqrt(productA)/max(sin(sourceRadius)*sin(separation),1e-20),0.0,1.0);\n let angleA=atan2(sinA,cosA);\n\n let denominatorB=max(0.5*sin(occluderRadius)*sin(separation),1e-20);\n let numeratorB=y*cos(separation)\n              +sin((separation+sourceRadius)*0.5)*sin((separation-sourceRadius)*0.5);\n let cosB=clamp(numeratorB/denominatorB,-1.0,1.0);\n let productB=max(sin((sourceRadius+occluderRadius-separation)*0.5),0.0)\n             *max(sin((sourceRadius-occluderRadius+separation)*0.5),0.0)\n             *max(sin((sourceRadius+occluderRadius+separation)*0.5),0.0)\n             *max(sin((occluderRadius+separation-sourceRadius)*0.5),0.0);\n let sinB=clamp(2.0*sqrt(productB)/max(sin(occluderRadius)*sin(separation),1e-20),0.0,1.0);\n let angleB=atan2(sinB,cosB);\n\n let intersectionArea=sphericalCapSegment(sourceRadius,angleA)\n                    +sphericalCapSegment(occluderRadius,angleB);\n return clamp(intersectionArea/max(sourceArea,1e-30),0.0,1.0);\n}\nfn starVisibility(ro:vec3<f32>,rd:vec3<f32>,maximum:f32,sourceRadius:f32,ignoreSurface:i32,lightIndex:i32)->f32{\n let sourceRatio=clamp(sourceRadius/max(maximum,1e-8),0.0,0.99999994);\n let sourceAngularRadius=atan2(sourceRatio,sqrt(max(1.0-sourceRatio*sourceRatio,0.0)));\n var visibility=1.0;\n for(var i=0u;i<p.count;i=i+1u){\n  if(i32(i)==ignoreSurface||i32(i)==lightIndex){continue;}\n  let s=spheres[i];\n  if(s.atmos.w>0.5){\n   let t=ringT(ro,rd,s);\n   if(t>0.00001&&t<maximum){visibility*=ringTransmittance(ro,rd,s);if(visibility<0.001){return 0.0;}}\n   continue;\n  }\n  if(s.material.x>2.5&&s.material.x<3.5){\n   let t=bodyHitDistance(ro,rd,s);\n   if(t>0.00001&&t<maximum){return 0.0;}\n   continue;\n  }\n  let offset=s.cr.xyz-ro;\n  let centerDistance=length(offset);\n  let radius=max(s.cr.w,0.0);\n  if(centerDistance<=radius||centerDistance<1e-8||centerDistance-radius>=maximum){continue;}\n  let along=dot(offset,rd);\n  if(along<=0.0||along-radius>=maximum){continue;}\n  let occluderRatio=clamp(radius/centerDistance,0.0,0.99999994);\n  let angularRadius=atan2(occluderRatio,sqrt(max(1.0-occluderRatio*occluderRatio,0.0)));\n  let centerDirection=offset/centerDistance;\n  let angularSeparation=atan2(length(cross(centerDirection,rd)),clamp(dot(centerDirection,rd),-1.0,1.0));\n  let covered=sphericalCapCoverage(sourceAngularRadius,angularRadius,angularSeparation);\n  visibility*=1.0-covered;\n  if(visibility<0.001){return 0.0;}\n }\n return clamp(visibility,0.0,1.0);\n}\nfn directStarLight(pos:vec3<f32>,normal:vec3<f32>,ignoreSurface:i32,twoSided:bool)->vec3<f32>{var total=vec3<f32>(0.0);for(var i=0u;i<p.count;i=i+1u){let star=spheres[i];let source=max(max(star.emission.r,star.emission.g),star.emission.b);if(source<0.001||star.emission.w>0.5||star.material.w<=0.0){continue;}let delta=star.cr.xyz-pos;let distance=length(delta);let toStar=delta/max(distance,1e-8);let facing=dot(normal,toStar);let amount=select(max(facing,0.0),max(abs(facing),0.08),twoSided);let visibility=starVisibility(pos+normal*1e-7,toStar,distance,star.cr.w,ignoreSurface,i32(i));if(amount>0.0&&visibility>0.0){let dAU=distance*p.scale.x/149597870700.0;let light=p.sun.rgb*star.albedo.rgb*star.material.w/max(dAU*dAU,0.0001);total+=light*(amount*visibility/3.14159265);}}return total;}\nfn ringHenyeyGreenstein(cosine:f32,g:f32)->f32{let g2=g*g;let denominator=max(1.0+g2-2.0*g*cosine,0.04);return (1.0-g2)/pow(denominator,1.5);}\nfn ringParticlePhase(cosine:f32)->f32{\n // A compact, normalized two-lobe phase function: broad backscatter plus\n // a weaker forward-scattering lobe. It is not a fitted Saturn phase curve.\n return 0.78*ringHenyeyGreenstein(cosine,-0.24)+0.22*ringHenyeyGreenstein(cosine,0.52);\n}\nfn ringScatteredLight(pos:vec3<f32>,rayDirection:vec3<f32>,s:S,ignoreSurface:i32)->vec3<f32>{\n let normal=normalize(s.atmos.xyz);\n let mu=max(abs(dot(normal,rayDirection)),0.025);\n let ratio=(length(pos-s.cr.xyz)-s.cr.w)/max(s.albedo.w-s.cr.w,1e-8);\n let normalOpticalDepth=max(s.material.z,0.0)*ringDensity(ratio,s);\n if(normalOpticalDepth<0.00001){return vec3<f32>(0.0);}\n var total=vec3<f32>(0.0);\n for(var i=0u;i<p.count;i=i+1u){\n  let star=spheres[i];\n  let source=max(max(star.emission.r,star.emission.g),star.emission.b);\n  if(source<0.001||star.emission.w>0.5||star.material.w<=0.0){continue;}\n  let delta=star.cr.xyz-pos;\n  let distance=length(delta);\n  let toStar=delta/max(distance,1e-8);\n  let mu0=max(abs(dot(normal,toStar)),0.025);\n  let visibility=starVisibility(pos+normal*1e-7,toStar,distance,star.cr.w,ignoreSurface,i32(i));\n  if(visibility<=0.0){continue;}\n  let scatteringCosine=clamp(dot(toStar,rayDirection),-1.0,1.0);\n  let phase=ringParticlePhase(scatteringCosine);\n  let phaseAngle=acos(clamp(-scatteringCosine,-1.0,1.0));\n  // Mild shadow-hiding opposition surge; coherent backscatter and particle\n  // microphysics are intentionally outside this inexpensive approximation.\n  let halfPhase=phaseAngle*0.5;\n  let oppositionTangent=sin(halfPhase)/max(cos(halfPhase),0.0001);\n  let opposition=1.0+0.16/(1.0+oppositionTangent/0.045);\n  // Plane-parallel single scattering: the incident and observer paths contribute\n  // tau/mu0 + tau/mu to extinction, rather than one surface-Lambert term.\n  // I/F = As/4 * mu0/(mu0+mu) * P * (1 - exp(-tau*(1/mu0+1/mu))).\n  let combinedSlantDepth=normalOpticalDepth*(1.0/mu0+1.0/mu);\n  let singleScatterFraction=1.0-exp(-min(combinedSlantDepth,24.0));\n  let geometry=mu0/max(mu0+mu,0.0001);\n  // The expression is I/F (radiance factor); divide by pi to obtain radiance.\n  let radianceScale=0.25*geometry*phase*opposition*singleScatterFraction/3.14159265;\n  let dAU=distance*p.scale.x/149597870700.0;\n  let incident=p.sun.rgb*star.albedo.rgb*star.material.w/max(dAU*dAU,0.0001);\n  total+=incident*(ringMaterialColor(ratio,s)*radianceScale*visibility);\n }\n return total;\n}\nfn effectiveStarDirection(pos:vec3<f32>)->vec3<f32>{var sum=vec3<f32>(0.0);for(var i=0u;i<p.count;i=i+1u){let source=spheres[i];let power=max(max(source.emission.r,source.emission.g),source.emission.b);if(power<0.001||source.emission.w>0.5||source.material.w<=0.0){continue;}let delta=source.cr.xyz-pos;let distance2=max(dot(delta,delta),1e-16);sum+=delta*(source.material.w/(distance2*sqrt(distance2)));}if(dot(sum,sum)>1e-24){return normalize(sum);}return vec3<f32>(0.0,1.0,0.0);}\nfn sunlightTransmission(pos:vec3<f32>,dir:vec3<f32>,s:S)->vec3<f32>{\n // Chapman-style slant-column approximation: avoids another nested march per camera sample,\n // while retaining the long optical path at the horizon that reddens sunset light.\n let r=s.cr.w;let scaleHeight=max(r*s.atmos.y,1e-8);\n let radial=normalize(pos-s.cr.xyz);let altitude=max(length(pos-s.cr.xyz)-r,0.0);\n let mu=dot(radial,dir);\n let airMass=clamp(inverseSqrt(max(mu*mu+2.0*scaleHeight/r,0.001)),1.0,28.0);\n let opticalDepth=exp(-altitude/scaleHeight)*scaleHeight*airMass*p.scale.x;\n let betaR=betaRayleigh(s);\n let betaM=betaMie(s);\n return exp(-(betaR+vec3<f32>(betaM))*opticalDepth);\n}\nfn cloudVolume(ro:vec3<f32>,rd:vec3<f32>,limit:f32,s:S,ignoreSurface:i32)->V{\n var scatter=vec3<f32>(0.0);var trans=vec3<f32>(1.0);\n if(p.settings.z<0.5||s.emission.w<0.5){return V(scatter,trans);}\n let r=s.cr.w;\n let cloudDiameter=r*1.00335*f32(p.resolution.y)/(max(length(s.cr.xyz-p.camera.xyz),r)*max(p.settings.x,1e-5));if(cloudDiameter<2.0){return V(scatter,trans);}\n let outer=roots(ro,rd,s.cr.xyz,r*1.00335);\n let inner=roots(ro,rd,s.cr.xyz,r*1.00005);\n let a=max(outer.x,0.0);var b=min(outer.y,limit);\n if(inner.x>a&&inner.x<b){b=inner.x;}\n if(b<=a){return V(scatter,trans);}\n let steps=28u;let ds=(b-a)/f32(steps);\n for(var k=0u;k<steps;k=k+1u){\n  let pos=ro+rd*(a+(f32(k)+0.5)*ds);\n  let radial=pos-s.cr.xyz;let distance=length(radial);let normal=radial/max(distance,1e-8);\n  let density=cloudLayerDensity(normal,s.rotation,distance/r,s.albedo.w);\n  if(density<0.003){continue;}\n  let opticalDepth=density*(ds/r)*170.0;\n  let absorbed=1.0-exp(-opticalDepth);var cloudLighting=vec3<f32>(0.0);\n  for(var lightIndex=0u;lightIndex<p.count;lightIndex=lightIndex+1u){\n   let source=spheres[lightIndex];let sourcePower=max(max(source.emission.r,source.emission.g),source.emission.b);if(sourcePower<0.001||source.emission.w>0.5||source.material.w<=0.0){continue;}\n   let delta=source.cr.xyz-pos;let distance=length(delta);let toStar=delta/max(distance,1e-8);let sunPoint=normalize(pos+toStar*r*0.0009-s.cr.xyz);\n   var sunLayers:vec4<f32>;if(s.albedo.w>0.5){sunLayers=textureSampleLevel(planetCloudMap,planetCloudSampler,cloudUv(bodyLocalNormal(sunPoint,s.rotation),0.0),i32(s.albedo.w-1.0),0.0).rgba;}else{sunLayers=textureSampleLevel(cloudMap,cloudSampler,cloudUv(bodyLocalNormal(sunPoint,s.rotation),0.0),0.0).rgba;}\n   let selfShadow=clamp(max(max(sunLayers.r,sunLayers.g),max(sunLayers.b,sunLayers.a))*0.55,0.0,0.55);\n   let sunVisible=starVisibility(pos+toStar*1e-7,toStar,distance,source.cr.w,-1,i32(lightIndex));\n   let sunlight=(0.04+0.96*max(dot(normal,toStar),0.0))*(1.0-selfShadow)*sunVisible;let sunTrans=sunlightTransmission(pos,toStar,s);\n   let atmosphericBrightness=dot(sunTrans,vec3<f32>(0.2126,0.7152,0.0722));let cloudTrans=vec3<f32>(atmosphericBrightness);\n   let forward=pow(max(dot(toStar,-rd),0.0),6.0);let phase=0.78+1.15*forward;let dAU=distance*p.scale.x/149597870700.0;\n   let rawLight=p.sun.rgb*source.albedo.rgb*source.material.w/max(dAU*dAU,0.0001);let lightLevel=max(max(rawLight.r,rawLight.g),rawLight.b);let light=mix(rawLight,vec3<f32>(lightLevel),0.78);\n   cloudLighting+=light*cloudTrans*phase*sunlight;\n  }\n  scatter+=trans*vec3<f32>(1.0)*cloudLighting*absorbed*1.48;\n  trans*=exp(-opticalDepth);\n  if(trans.r<0.012&&trans.g<0.012&&trans.b<0.012){break;}\n }\n return V(scatter,trans);\n}\nfn environment(rd:vec3<f32>)->vec3<f32>{let u=atan2(rd.y,rd.x)/6.28318530718+0.5;let v=acos(clamp(rd.z,-1.0,1.0))/3.14159265359;let c=textureSampleLevel(sky,skySampler,vec2<f32>(u,v),0.0).rgb;if(p.settings.w<0.5){return pow(max(c,vec3<f32>(0.0)),vec3<f32>(2.2))*2.0;}return c;}\nfn volume(ro:vec3<f32>,rd:vec3<f32>,limit:f32,jitter:f32)->V{\n var sum=vec3<f32>(0.0);var trans=vec3<f32>(1.0);if(p.settings.z<0.5){return V(sum,trans);}\n for(var j=0u;j<p.count;j=j+1u){\n  let s=spheres[j];if(s.atmos.w>0.5){continue;}let r=s.cr.w;let topRatio=s.atmos.x;let scaleHeightRatio=s.atmos.y;let pressure=s.atmos.z;if(topRatio<=0.0||scaleHeightRatio<=0.0){continue;}\n  let atmosphereDiameter=r*(1.0+topRatio)*f32(p.resolution.y)/(max(length(s.cr.xyz-p.camera.xyz),r)*max(p.settings.x,1e-5));if(atmosphereDiameter<2.0){continue;}\n  let t=roots(ro,rd,s.cr.xyz,r*(1.0+topRatio));let a=max(t.x,0.0);let b=min(t.y,limit);if(b<=a){continue;}\n  let ds=(b-a)/24.0;let scaleHeight=max(r*scaleHeightRatio,1e-8);\n  let betaR=betaRayleigh(s);let betaM=betaMie(s);\n  for(var k=0u;k<24u;k=k+1u){\n   let pos=ro+rd*(a+(f32(k)+jitter)*ds);let height=max(length(pos-s.cr.xyz)-r,0.0);let density=exp(-height/scaleHeight);\n   let rayleighBase=betaR;let g=0.76;let dsMeters=ds*p.scale.x;let optical=(betaR+vec3<f32>(betaM))*density*dsMeters;\n   for(var lightIndex=0u;lightIndex<p.count;lightIndex=lightIndex+1u){\n    let source=spheres[lightIndex];let sourcePower=max(max(source.emission.r,source.emission.g),source.emission.b);if(sourcePower<0.001||source.emission.w>0.5||source.material.w<=0.0){continue;}\n    let delta=source.cr.xyz-pos;let distance=length(delta);let toStar=delta/max(distance,1e-8);let cosine=dot(toStar,rd);let rayleighPhase=0.0596831*(1.0+cosine*cosine);\n    let miePhase=0.0795775*(1.0-g*g)/pow(max(1.0+g*g-2.0*g*cosine,0.001),1.5);\n    let dAU=distance*p.scale.x/149597870700.0;let light=p.sun.rgb*source.albedo.rgb*source.material.w/max(dAU*dAU,0.0001);\n    let visible=starVisibility(pos+toStar*1e-7,toStar,distance,source.cr.w,-1,i32(lightIndex));let sunTrans=sunlightTransmission(pos,toStar,s);\n    sum+=trans*(rayleighBase*rayleighPhase+vec3<f32>(betaM*miePhase))*light*density*dsMeters*visible*sunTrans;\n   }\n   trans*=exp(-optical);\n  }\n  let clouds=cloudVolume(ro,rd,min(limit,t.y),s,i32(j));\n  sum+=trans*clouds.scatter;trans*=clouds.transmittance;\n }\n return V(sum,trans);\n}\nfn hash3(p:vec3<f32>,seed:f32)->f32{let q=fract((p+vec3<f32>(seed*0.013,seed*0.021,seed*0.034))*0.1031);let r=q+vec3<f32>(dot(q,q.yzx+vec3<f32>(33.33)));return fract((r.x+r.y)*r.z);}\nfn valueNoise3(p:vec3<f32>,seed:f32)->f32{\n let i=floor(p);let f=fract(p);let w=f*f*(vec3<f32>(3.0)-2.0*f);\n let a=hash3(i+vec3<f32>(0.0,0.0,0.0),seed);let b=hash3(i+vec3<f32>(1.0,0.0,0.0),seed);\n let c=hash3(i+vec3<f32>(0.0,1.0,0.0),seed);let d=hash3(i+vec3<f32>(1.0,1.0,0.0),seed);\n let e=hash3(i+vec3<f32>(0.0,0.0,1.0),seed);let f1=hash3(i+vec3<f32>(1.0,0.0,1.0),seed);\n let g=hash3(i+vec3<f32>(0.0,1.0,1.0),seed);let h=hash3(i+vec3<f32>(1.0,1.0,1.0),seed);\n return mix(mix(mix(a,b,w.x),mix(c,d,w.x),w.y),mix(mix(e,f1,w.x),mix(g,h,w.x),w.y),w.z);\n}\nfn fbm3(p0:vec3<f32>,seed:f32,octaves:u32)->f32{\n var p=p0;var amplitude=0.5;var sum=0.0;var norm=0.0;\n for(var i:u32=0u;i<octaves;i=i+1u){sum+=valueNoise3(p,seed+f32(i)*13.7)*amplitude;norm+=amplitude;p*=2.03;amplitude*=0.5;}\n return sum/max(norm,1e-5);\n}\n// Scale-relative crater bowls, raised rims, central peaks and young ejecta rays.\nfn craterLayer(\n n:vec3<f32>,\n frequency:f32,\n seed:f32,\n sun:vec3<f32>,\n gradient:ptr<function, vec3<f32>>\n)->f32 {\n let q=normalize(n)*frequency;\n let cell=vec3<i32>(floor(q));\n var relief=0.0;\n\n // A single 27-cell loop keeps the neighborhood bounds explicit and avoids\n // deeply nested loop blocks in the WebGPU shader parser.\n for(var sample:u32=0u; sample<27u; sample=sample+1u) {\n  let x=i32(sample%3u)-1;\n  let y=i32((sample/3u)%3u)-1;\n  let z=i32(sample/9u)-1;\n  let cf=vec3<f32>(cell+vec3<i32>(x,y,z));\n  let rnd=vec3<f32>(\n   hash3(cf,seed),\n   hash3(cf+vec3<f32>(17.0,3.0,9.0),seed),\n   hash3(cf+vec3<f32>(5.0,23.0,1.0),seed)\n  );\n  let center=cf+vec3<f32>(0.2)+rnd*0.6;\n  let delta=q-center;\n  let radius=mix(0.18,0.43,pow(hash3(cf+vec3<f32>(31.0,7.0,11.0),seed),1.6));\n  let d=length(delta)/radius;\n\n  if(d<2.35) {\n   let age=hash3(cf+vec3<f32>(41.0,13.0,29.0),seed);\n   let young=1.0-smoothstep(0.18,0.94,age);\n   let bowl=1.0-smoothstep(0.18,1.04,d);\n   let rim=exp(-pow((d-1.0)/0.13,2.0));\n   let peak=(1.0-smoothstep(0.08,0.26,d))*smoothstep(0.65,1.0,radius);\n   let angle=atan2(delta.y,delta.x)+hash3(cf+vec3<f32>(3.0,37.0,2.0),seed)*6.2831853;\n   let ray=pow(max(0.0,0.5+0.5*sin(angle*9.0)),9.0)*(1.0-smoothstep(1.0,2.35,d))*young;\n   let sunSide=0.55+0.45*clamp(dot(normalize(delta+vec3<f32>(1e-4)),sun),0.0,1.0);\n   relief+=-0.20*bowl+rim*(0.13+0.09*sunSide)+peak*0.035+ray*0.11;\n\n   let bowlT=clamp((d-0.18)/0.86,0.0,1.0);\n   let bowlSlope=6.0*bowlT*(1.0-bowlT)/0.86;\n   let rimSlope=rim*(-2.0*(d-1.0)/(0.13*0.13));\n   let peakT=clamp((d-0.08)/0.18,0.0,1.0);\n   let peakSlope=-6.0*peakT*(1.0-peakT)/0.18*smoothstep(0.65,1.0,radius)*0.035;\n   let slope=(0.20*bowlSlope+0.13*rimSlope+peakSlope)/radius*frequency*0.004;\n   let tangent=delta/max(length(delta),1e-4);\n   (*gradient)=(*gradient)+(tangent-n*dot(tangent,n))*slope;\n  }\n }\n\n return clamp(1.0+relief,0.30,1.48);\n}\nfn gasGiantColor(n0:vec3<f32>,kind:f32,seed:f32)->vec3<f32>{\n let n=normalize(n0);let lat=n.z;let lon=atan2(n.y,n.x);\n let warpA=valueNoise3(n*vec3<f32>(7.0,3.0,7.0)+vec3<f32>(seed,2.1,8.3),seed);\n let warpB=valueNoise3(n*vec3<f32>(19.0,5.0,19.0)+vec3<f32>(4.7,seed,1.2),seed+7.0);\n let warpedLat=lat+(warpA-0.5)*0.16+(warpB-0.5)*0.045;\n let zonalFrequency=select(42.0,76.0,kind<10.5);\n let bands=sin(warpedLat*zonalFrequency+(warpB-0.5)*7.5);\n let bandMask=smoothstep(-0.35,0.45,bands);\n let turbulence=valueNoise3(n*vec3<f32>(34.0,9.0,34.0)+vec3<f32>(seed*0.7,3.0,seed),seed+12.0);\n let streak=0.5+0.5*sin(warpedLat*188.0+(turbulence-0.5)*8.0);\n var color:vec3<f32>;\n if(kind<9.5){\n  color=mix(vec3<f32>(0.34,0.22,0.15),vec3<f32>(0.78,0.67,0.52),bandMask);\n  color=mix(color,vec3<f32>(0.91,0.82,0.68),smoothstep(0.7,0.94,streak)*0.28);\n  let dlon=atan2(sin(lon-0.85),cos(lon-0.85));\n  let spot=exp(-pow((lat+0.23)/0.115,2.0)-pow(dlon/0.27,2.0));\n  let spotRim=exp(-pow((length(vec2<f32>((lat+0.23)*1.9,dlon))-0.35)/0.10,2.0));\n  color=mix(color,vec3<f32>(0.69,0.29,0.16),spot*0.88);\n  color=mix(color,vec3<f32>(0.86,0.61,0.39),spotRim*0.22);\n }else if(kind<10.5){\n  color=mix(vec3<f32>(0.42,0.34,0.25),vec3<f32>(0.83,0.76,0.64),bandMask*0.76+0.12);\n  color=mix(color,vec3<f32>(0.91,0.85,0.73),smoothstep(0.72,0.96,streak)*0.15);\n  let angle=atan2(n.y,n.x);let hexDistance=abs(length(n.xy)-(0.28+0.018*cos(angle*6.0)));\n  let hex=smoothstep(0.012,0.045,hexDistance)*-1.0+1.0;\n  color=mix(color,vec3<f32>(0.75,0.72,0.58),hex*smoothstep(0.72,0.88,n.z)*0.75);\n }else if(kind<11.5){\n  color=mix(vec3<f32>(0.29,0.55,0.61),vec3<f32>(0.58,0.75,0.76),bandMask*0.25+0.42);\n  color=mix(color,vec3<f32>(0.72,0.83,0.82),smoothstep(0.65,0.95,streak)*0.16);\n  color=mix(color,vec3<f32>(0.24,0.47,0.55),smoothstep(0.82,0.98,abs(lat))*0.18);\n }else if(kind>27.5&&kind<28.5){\n  color=mix(vec3<f32>(0.045,0.19,0.085),vec3<f32>(0.22,0.52,0.25),bandMask*0.66+0.16);\n  color=mix(color,vec3<f32>(0.48,0.70,0.36),smoothstep(0.73,0.97,streak)*0.22);\n  let dlon=atan2(sin(lon-1.1),cos(lon-1.1));\n  let spot=exp(-pow((lat+0.28)/0.13,2.0)-pow(dlon/0.25,2.0));\n  color=mix(color,vec3<f32>(0.025,0.12,0.055),spot*0.72);\n }else{\n  color=mix(vec3<f32>(0.035,0.17,0.43),vec3<f32>(0.11,0.38,0.72),bandMask*0.58+0.2);\n  color=mix(color,vec3<f32>(0.38,0.68,0.84),smoothstep(0.73,0.97,streak)*0.25);\n  let dlon=atan2(sin(lon-1.1),cos(lon-1.1));\n  let spot=exp(-pow((lat+0.28)/0.13,2.0)-pow(dlon/0.25,2.0));\n  color=mix(color,vec3<f32>(0.025,0.10,0.27),spot*0.82);\n }\n let fine=valueNoise3(n*vec3<f32>(75.0,18.0,75.0)+vec3<f32>(seed,seed*0.3,5.0),seed+31.0);\n return color*(0.94+0.12*fine);\n}\nfn proceduralSurfaceColor(n0:vec3<f32>,kind:f32,seed:f32,sun:vec3<f32>,coverage:f32,gradient:ptr<function,vec3<f32>>)->vec3<f32>{\n let n=normalize(n0);\n if((kind>=9.0&&kind<13.0)||(kind>27.5&&kind<28.5)){return gasGiantColor(n,kind,seed);}\n let broad=fbm3(n*4.0,seed,3u);let grain=fbm3(n*vec3<f32>(43.0,51.0,43.0),seed+3.0,3u);\n if(kind<1.5){\n  var c=mix(vec3<f32>(0.20,0.19,0.17),vec3<f32>(0.48,0.46,0.41),broad);\n  c*=craterLayer(n,6.0,seed+11.0,sun,gradient)*craterLayer(n,16.0,seed+29.0,sun,gradient);\n  let mareField=fbm3(n*2.4,seed+61.0,3u);let maria=1.0-smoothstep(0.30,0.62,mareField);\n  c=mix(c,vec3<f32>(0.13,0.14,0.14),maria*0.43);\n  let tycho=length(n-normalize(vec3<f32>(0.32,-0.72,-0.61)));\n  let rayAngle=atan2(n.y+0.72,n.x-0.32);let rays=pow(max(0.0,0.5+0.5*sin(rayAngle*17.0)),12.0)*(1.0-smoothstep(0.08,0.95,tycho));\n  c+=vec3<f32>(0.13,0.12,0.105)*rays*0.42;\n  return c*(0.88+0.20*grain);\n }\n if(kind<2.5){\n  var c=mix(vec3<f32>(0.27,0.30,0.31),vec3<f32>(0.78,0.81,0.82),broad);\n  c*=craterLayer(n,6.5,seed+11.0,sun,gradient)*craterLayer(n,17.0,seed+29.0,sun,gradient);\n  let fracture=pow(abs(sin(n.x*120.0+n.y*83.0+n.z*97.0)),18.0);\n  return c*(0.91+0.12*grain)+vec3<f32>(0.13,0.16,0.17)*fracture*0.10;\n }\n if(kind<3.5){\n  var c=mix(vec3<f32>(0.10,0.095,0.085),vec3<f32>(0.34,0.31,0.27),broad);\n  c*=craterLayer(n,8.0,seed+11.0,sun,gradient)*craterLayer(n,20.0,seed+29.0,sun,gradient);\n  let mottling=fbm3(n*vec3<f32>(15.0,28.0,18.0),seed+44.0,4u);return c*(0.82+0.35*mottling);\n }\n if(kind<4.5){\n  var c=mix(vec3<f32>(0.14,0.135,0.12),vec3<f32>(0.38,0.36,0.32),broad);\n  c*=craterLayer(n,5.5,seed+11.0,sun,gradient)*craterLayer(n,13.0,seed+29.0,sun,gradient);\n  let basin=1.0-smoothstep(0.25,0.78,fbm3(n*7.0,seed+58.0,3u));return mix(c,c*0.66,basin*0.35)*(0.9+0.16*grain);\n }\n if(kind<5.5){\n  let warp=valueNoise3(n*vec3<f32>(8.0,3.0,8.0)+vec3<f32>(seed,7.0,2.0),seed);\n  let streak=sin(n.z*78.0+(warp-0.5)*19.0+sin(atan2(n.y,n.x)*2.0)*2.0);\n  let clouds=smoothstep(-0.25,0.62,streak+0.20*fbm3(n*13.0,seed+8.0,3u));\n  let swirls=valueNoise3(n*vec3<f32>(21.0,7.0,21.0)+vec3<f32>(3.0,seed,9.0),seed+13.0);\n  return mix(vec3<f32>(0.58,0.40,0.22),vec3<f32>(0.94,0.84,0.66),clouds*0.88)*(0.94+swirls*0.12);\n }\n if(kind<6.5){\n  var c=mix(vec3<f32>(0.25,0.075,0.035),vec3<f32>(0.68,0.29,0.12),broad);\n  let basalt=1.0-smoothstep(0.35,0.70,fbm3(n*5.5,seed+15.0,4u));c=mix(c,vec3<f32>(0.13,0.10,0.085),basalt*0.48);\n  let canyon=pow(abs(sin(n.y*23.0+n.x*7.0+fbm3(n*9.0,seed+20.0,3u)*3.0)),14.0);c*=1.0-0.15*canyon;\n  c*=craterLayer(n,5.0,seed+11.0,sun,gradient)*craterLayer(n,12.0,seed+29.0,sun,gradient)*0.88;\n  let ice=smoothstep(0.87,0.97,abs(n.z));c=mix(c,vec3<f32>(0.78,0.72,0.62),ice*0.88);\n  let dust=fbm3(n*vec3<f32>(23.0,7.0,23.0),seed+33.0,3u);return c*(0.9+0.2*dust);\n }\n if(kind<7.5){\n  let mineral=fbm3(n*vec3<f32>(10.0,16.0,10.0),seed+51.0,4u);\n  return mix(vec3<f32>(0.19,0.25,0.28),vec3<f32>(0.58,0.48,0.34),mineral)*(0.92+0.16*grain);\n }\n if(kind<8.5){return gasGiantColor(n,12.0,seed);}\n if(kind<13.5){\n  let continents=fbm3(n*3.8,seed+67.0,4u);let land=smoothstep(0.43,0.55,continents);\n  let coast=1.0-smoothstep(0.0,0.18,abs(continents-0.49));\n  var earth=mix(vec3<f32>(0.035,0.10,0.19),vec3<f32>(0.19,0.34,0.18),land);\n  earth=mix(earth,vec3<f32>(0.50,0.43,0.32),coast*0.4);\n  let clouds=valueNoise3(n*vec3<f32>(16.0,8.0,16.0)+vec3<f32>(seed,2.0,7.0),seed+73.0);\n  earth=mix(earth,vec3<f32>(0.79,0.82,0.82),smoothstep(0.70,0.88,clouds)*0.30);\n  let ice=smoothstep(0.91,0.99,abs(n.z));return mix(earth,vec3<f32>(0.82,0.86,0.91),ice*0.95);\n }\n if(kind>14.5&&kind<15.5){\n  let geology=fbm3(n*vec3<f32>(5.0,8.0,5.0),seed+101.0,4u);\n  let dunes=fbm3(n*vec3<f32>(37.0,9.0,37.0),seed+109.0,3u);\n  let fine=fbm3(n*vec3<f32>(91.0,24.0,91.0),seed+113.0,3u);\n  var c=mix(vec3<f32>(0.17,0.095,0.047),vec3<f32>(0.42,0.255,0.13),smoothstep(0.28,0.72,geology));\n  let duneBands=pow(0.5+0.5*sin(atan2(n.y,n.x)*13.0+n.z*31.0+(dunes-0.5)*8.0),7.0);\n  c=mix(c,vec3<f32>(0.13,0.065,0.031),duneBands*0.24);\n  let northPolar=smoothstep(0.73,0.94,n.z);\n  let lakeField=fbm3(n*vec3<f32>(9.0,9.0,5.0),seed+127.0,4u);\n  let lakes=northPolar*smoothstep(0.43,0.61,lakeField);\n  c=mix(c,vec3<f32>(0.028,0.021,0.016),lakes*0.96);\n  let shore=northPolar*(1.0-smoothstep(0.025,0.10,abs(lakeField-0.52)))*0.16;\n  c=mix(c,vec3<f32>(0.53,0.34,0.19),shore);\n  let icyHighlands=smoothstep(0.69,0.82,fbm3(n*vec3<f32>(13.0,17.0,13.0),seed+139.0,3u));\n  c=mix(c,vec3<f32>(0.58,0.43,0.29),icyHighlands*0.34);\n  return c*(0.92+0.16*fine);\n }\n if(kind>15.5&&kind<16.5){\n  let iceField=fbm3(n*vec3<f32>(4.0,7.0,4.0),seed+151.0,4u);\n  let glacier=fbm3(n*vec3<f32>(19.0,8.0,19.0),seed+157.0,3u);\n  let fineIce=fbm3(n*vec3<f32>(83.0,21.0,83.0),seed+163.0,3u);\n  let exposedRock=smoothstep(clamp(coverage-0.08,0.05,0.95),clamp(coverage+0.08,0.13,1.0),iceField);\n  let fracture=1.0-smoothstep(0.018,0.075,abs(sin(n.x*91.0+n.y*57.0+n.z*73.0+glacier*4.0)));\n  let blueIce=smoothstep(0.28,0.76,iceField+glacier*0.22);\n  var c=mix(vec3<f32>(0.075,0.16,0.23),vec3<f32>(0.42,0.66,0.79),blueIce);\n  c=mix(c,vec3<f32>(0.78,0.86,0.90),smoothstep(0.62,0.88,glacier)*0.72);\n  c=mix(c,vec3<f32>(0.025,0.075,0.11),fracture*0.36);\n  c=mix(c,vec3<f32>(0.13,0.12,0.105),exposedRock*0.72);\n  let cryovolcanic=smoothstep(0.78,0.93,fbm3(n*vec3<f32>(11.0,5.0,11.0),seed+167.0,3u));\n  c=mix(c,vec3<f32>(0.23,0.38,0.43),cryovolcanic*0.28);\n  let poles=smoothstep(0.82,0.98,abs(n.z));\n  c=mix(c,vec3<f32>(0.88,0.92,0.94),poles*0.74);\n  return c*(0.94+0.12*fineIce);\n }\n if(kind>16.5&&kind<17.5){\n  let basin=fbm3(n*vec3<f32>(3.2,5.0,3.2),seed+173.0,4u);\n  let currents=sin(n.z*32.0+fbm3(n*vec3<f32>(8.0,3.0,8.0),seed+179.0,3u)*7.0+sin(atan2(n.y,n.x)*3.0)*1.7);\n  let gyres=smoothstep(-0.7,0.8,currents);\n  var c=mix(vec3<f32>(0.008,0.035,0.085),vec3<f32>(0.018,0.20,0.34),gyres*0.55+basin*0.25);\n  let shallows=smoothstep(0.62,0.77,basin);\n  c=mix(c,vec3<f32>(0.035,0.34,0.43),shallows*0.48);\n  let islandField=fbm3(n*vec3<f32>(8.0,12.0,8.0),seed+181.0,4u);\n  let islands=smoothstep(0.72,0.83,islandField)*0.45;\n  c=mix(c,vec3<f32>(0.24,0.28,0.22),islands);\n  let foam=smoothstep(0.78,0.92,fbm3(n*vec3<f32>(31.0,9.0,31.0),seed+191.0,3u));\n  c=mix(c,vec3<f32>(0.62,0.78,0.82),foam*0.10);\n  let iceCaps=smoothstep(0.87,0.98,abs(n.z));\n  c=mix(c,vec3<f32>(0.78,0.88,0.92),iceCaps*0.82);\n  return c;\n }\n if(kind>17.5&&kind<18.5){\n  let iceSheet=fbm3(n*vec3<f32>(5.0,8.0,5.0),seed+197.0,4u);\n  let exposedRock=smoothstep(clamp(coverage-0.08,0.05,0.95),clamp(coverage+0.08,0.13,1.0),fbm3(n*vec3<f32>(12.0,17.0,12.0),seed+199.0,4u));\n  let ridge=abs(sin(n.x*23.0+n.y*31.0+n.z*17.0+iceSheet*5.0));\n  let crevasse=1.0-smoothstep(0.025,0.10,ridge);\n  var c=mix(vec3<f32>(0.22,0.39,0.52),vec3<f32>(0.74,0.85,0.91),smoothstep(0.20,0.78,iceSheet));\n  c=mix(c,vec3<f32>(0.18,0.15,0.13),exposedRock*0.64);\n  c=mix(c,vec3<f32>(0.025,0.10,0.16),crevasse*0.5);\n  let polar=smoothstep(0.75,0.97,abs(n.z));\n  return mix(c,vec3<f32>(0.91,0.94,0.95),polar*0.65)*(0.94+0.12*grain);\n }\n if(kind>18.5&&kind<19.5){\n  let ocean=fbm3(n*vec3<f32>(4.0,7.0,4.0),seed+211.0,4u);\n  let currents=sin(n.z*25.0+fbm3(n*vec3<f32>(9.0,3.0,9.0),seed+223.0,3u)*8.0);\n  var c=mix(vec3<f32>(0.008,0.055,0.13),vec3<f32>(0.025,0.28,0.43),smoothstep(-0.55,0.65,currents)*0.56+ocean*0.20);\n  let clouds=fbm3(n*vec3<f32>(17.0,5.0,17.0)+vec3<f32>(seed,2.0,7.0),seed+227.0,4u);\n  let cloudBands=sin(n.z*57.0+clouds*4.0);\n  c=mix(c,vec3<f32>(0.72,0.84,0.88),smoothstep(0.48,0.83,cloudBands+clouds*0.28)*0.34);\n  let haze=smoothstep(0.72,0.96,fbm3(n*vec3<f32>(7.0,4.0,7.0),seed+229.0,3u));\n  return mix(c,vec3<f32>(0.54,0.72,0.79),haze*0.18);\n }\n if(kind>19.5&&kind<20.5){\n  let graphite=fbm3(n*vec3<f32>(8.0,13.0,8.0),seed+233.0,4u);\n  let carbonBands=fbm3(n*vec3<f32>(33.0,6.0,33.0),seed+239.0,3u);\n  let mineral=fbm3(n*vec3<f32>(61.0,19.0,61.0),seed+241.0,3u);\n  var c=mix(vec3<f32>(0.025,0.027,0.031),vec3<f32>(0.19,0.16,0.13),graphite);\n  c=mix(c,vec3<f32>(0.31,0.24,0.17),smoothstep(0.64,0.84,carbonBands)*0.30);\n  let veins=pow(abs(sin(n.x*73.0+n.y*91.0+n.z*37.0+mineral*4.0)),22.0);\n  c=mix(c,vec3<f32>(0.48,0.40,0.29),veins*0.26);\n  c*=craterLayer(n,5.0,seed+251.0,sun,gradient)*craterLayer(n,13.0,seed+257.0,sun,gradient);\n  return c*(0.9+0.16*mineral);\n }\n if(kind>20.5&&kind<21.5){\n  let crust=fbm3(n*vec3<f32>(6.0,8.0,6.0),seed+263.0,4u);\n  let cooling=fbm3(n*vec3<f32>(29.0,7.0,29.0),seed+269.0,3u);\n  let channels=abs(sin(n.x*43.0+n.y*61.0+n.z*37.0+crust*5.0+cooling*3.0));\n  let molten=1.0-smoothstep(0.025,0.11,channels);\n  var c=mix(vec3<f32>(0.025,0.022,0.021),vec3<f32>(0.20,0.075,0.025),crust);\n  c=mix(c,vec3<f32>(0.92,0.23,0.025),molten*0.88);\n  let hotCore=smoothstep(0.62,0.88,1.0-channels)*molten;\n  c=mix(c,vec3<f32>(1.0,0.68,0.20),hotCore*0.48);\n  let cooledPlains=smoothstep(0.67,0.88,cooling);\n  c=mix(c,vec3<f32>(0.09,0.075,0.065),cooledPlains*0.42);\n  return c;\n }\n if(kind>21.5&&kind<22.5){\n  let warp=valueNoise3(n*vec3<f32>(7.0,3.0,7.0)+vec3<f32>(seed,5.0,2.0),seed);\n  let bands=sin(n.z*52.0+(warp-0.5)*17.0+sin(atan2(n.y,n.x)*2.0)*1.6);\n  let turbulence=fbm3(n*vec3<f32>(15.0,5.0,15.0),seed+271.0,4u);\n  let clouds=smoothstep(-0.18,0.68,bands+turbulence*0.30);\n  var c=mix(vec3<f32>(0.27,0.24,0.34),vec3<f32>(0.73,0.68,0.72),clouds*0.75+0.12);\n  let storm=exp(-pow((n.z-0.13)/0.10,2.0)-pow((atan2(n.y,n.x)-1.8)/0.31,2.0));\n  c=mix(c,vec3<f32>(0.79,0.48,0.34),storm*0.68);\n  let haze=fbm3(n*vec3<f32>(43.0,12.0,43.0),seed+277.0,3u);\n  return c*(0.94+0.12*haze);\n }\n if(kind>22.5&&kind<23.5){\n  let metal=fbm3(n*vec3<f32>(5.0,11.0,5.0),seed+281.0,4u);\n  let basalt=fbm3(n*vec3<f32>(24.0,7.0,24.0),seed+283.0,3u);\n  var c=mix(vec3<f32>(0.055,0.061,0.065),vec3<f32>(0.31,0.29,0.25),metal);\n  c=mix(c,vec3<f32>(0.12,0.075,0.052),smoothstep(0.68,0.88,basalt)*0.38);\n  c*=craterLayer(n,6.0,seed+293.0,sun,gradient)*craterLayer(n,17.0,seed+307.0,sun,gradient);\n  return c*(0.92+0.15*grain);\n }\n if(kind>23.5&&kind<24.5){\n  let ice=fbm3(n*vec3<f32>(5.0,9.0,5.0),seed+311.0,4u);\n  let mottling=fbm3(n*vec3<f32>(35.0,12.0,35.0),seed+313.0,3u);\n  let lineae=abs(sin(n.x*83.0+n.y*119.0+n.z*57.0+ice*7.0));\n  let fractures=1.0-smoothstep(0.018,0.085,lineae);\n  let rusty=pow(abs(sin(n.x*17.0-n.y*23.0+n.z*31.0+ice*3.0)),16.0);\n  var c=mix(vec3<f32>(0.20,0.32,0.39),vec3<f32>(0.72,0.82,0.87),smoothstep(0.22,0.78,ice));\n  c=mix(c,vec3<f32>(0.025,0.09,0.12),fractures*0.48);\n  c=mix(c,vec3<f32>(0.40,0.20,0.12),rusty*fractures*0.55);\n  return c*(0.93+0.12*mottling);\n }\n if(kind>24.5&&kind<25.5){\n  let terrain=fbm3(n*vec3<f32>(4.0,8.0,4.0),seed+317.0,4u);\n  let grooves=fbm3(n*vec3<f32>(22.0,6.0,22.0),seed+319.0,3u);\n  let darkTerrain=smoothstep(0.43,0.64,terrain);\n  let bands=pow(abs(sin(n.x*19.0+n.y*27.0+n.z*31.0+grooves*8.0)),9.0);\n  var c=mix(vec3<f32>(0.12,0.16,0.17),vec3<f32>(0.69,0.76,0.77),darkTerrain);\n  c=mix(c,vec3<f32>(0.29,0.40,0.43),bands*0.38);\n  let polar=smoothstep(0.82,0.97,abs(n.z));\n  return mix(c,vec3<f32>(0.79,0.84,0.85),polar*0.42);\n }\n if(kind>25.5&&kind<26.5){\n  let oldIce=fbm3(n*vec3<f32>(5.0,8.0,5.0),seed+331.0,4u);\n  var c=mix(vec3<f32>(0.12,0.15,0.17),vec3<f32>(0.42,0.48,0.50),oldIce);\n  c*=craterLayer(n,7.0,seed+337.0,sun,gradient)*craterLayer(n,16.0,seed+347.0,sun,gradient);\n  let ejecta=fbm3(n*vec3<f32>(42.0,13.0,42.0),seed+349.0,3u);\n  return c*(0.88+0.18*ejecta);\n }\n if(kind>26.5&&kind<27.5){\n  let ice=fbm3(n*vec3<f32>(5.0,9.0,5.0),seed+353.0,4u);\n  let southCap=smoothstep(0.58,0.88,-n.z);\n  let longitude=atan2(n.y,n.x);\n  let stripeA=exp(-pow((longitude-0.25)/0.075,2.0));\n  let stripeB=exp(-pow((longitude-0.82)/0.075,2.0));\n  let stripeC=exp(-pow((longitude-1.38)/0.075,2.0));\n  let stripes=clamp((stripeA+stripeB+stripeC)*southCap,0.0,1.0);\n  var c=mix(vec3<f32>(0.42,0.58,0.66),vec3<f32>(0.88,0.93,0.96),smoothstep(0.22,0.78,ice));\n  c=mix(c,vec3<f32>(0.10,0.28,0.37),stripes*0.86);\n  let plume=southCap*smoothstep(0.72,0.94,fbm3(n*vec3<f32>(28.0,11.0,28.0),seed+359.0,3u));\n  return mix(c,vec3<f32>(0.98,0.99,1.0),plume*0.22);\n }\n if(kind>39.5&&kind<40.5){\n  let continents=fbm3(n*3.8,seed+367.0,4u);let land=smoothstep(0.43,0.55,continents);\n  let coast=1.0-smoothstep(0.0,0.18,abs(continents-0.49));\n  var c=mix(vec3<f32>(0.018,0.075,0.16),vec3<f32>(0.12,0.34,0.16),land);\n  c=mix(c,vec3<f32>(0.48,0.39,0.26),coast*0.32);\n  let vegetation=fbm3(n*vec3<f32>(21.0,8.0,21.0),seed+373.0,3u);\n  c=mix(c,vec3<f32>(0.18,0.48,0.18),smoothstep(0.48,0.78,vegetation)*land*0.30);\n  let ice=smoothstep(0.91,0.99,abs(n.z));\n  return mix(c,vec3<f32>(0.84,0.88,0.93),ice*0.88);\n }\n if(kind>40.5&&kind<41.5){\n  let continents=fbm3(n*3.8,seed+379.0,4u);let land=smoothstep(0.43,0.55,continents);\n  let coast=1.0-smoothstep(0.0,0.16,abs(continents-0.49));\n  let iron=clamp(coverage,0.06,0.92);\n  var c=mix(vec3<f32>(0.16,0.018,0.29),vec3<f32>(0.31,0.045,0.39),land);\n  c=mix(c,vec3<f32>(0.48,0.12,0.16),land*smoothstep(0.35,0.76,iron)*0.82);\n  c=mix(c,vec3<f32>(0.27,0.035,0.32),coast*0.38);\n  let pigment=fbm3(n*vec3<f32>(27.0,8.0,27.0),seed+389.0,4u);\n  c=mix(c,vec3<f32>(0.60,0.08,0.52),smoothstep(0.58,0.86,pigment)*(1.0-land)*0.42);\n  let ice=smoothstep(0.92,0.99,abs(n.z));\n  return mix(c,vec3<f32>(0.82,0.84,0.91),ice*0.82);\n }\n if(kind>41.5&&kind<42.5){\n  let continents=fbm3(n*4.4,seed+397.0,4u);let land=smoothstep(0.42,0.57,continents);\n  var c=mix(vec3<f32>(0.025,0.095,0.11),vec3<f32>(0.19,0.17,0.13),land);\n  let microbial=fbm3(n*vec3<f32>(18.0,9.0,18.0),seed+401.0,4u);\n  c=mix(c,vec3<f32>(0.38,0.19,0.31),smoothstep(0.55,0.78,microbial)*0.42);\n  let salt=pow(abs(sin(n.x*57.0+n.y*71.0+n.z*31.0+microbial*6.0)),12.0);\n  c=mix(c,vec3<f32>(0.55,0.48,0.40),salt*0.18);\n  return c;\n }\n if(kind>42.5&&kind<43.5){\n  let continents=fbm3(n*4.0,seed+409.0,4u);let land=smoothstep(0.43,0.55,continents);\n  var c=mix(vec3<f32>(0.025,0.055,0.065),vec3<f32>(0.25,0.23,0.20),land);\n  let iron=fbm3(n*vec3<f32>(25.0,7.0,25.0),seed+419.0,3u);\n  c=mix(c,vec3<f32>(0.38,0.20,0.095),land*smoothstep(0.58,0.84,iron)*0.48);\n  let dunes=fbm3(n*vec3<f32>(43.0,9.0,43.0),seed+421.0,3u);\n  return c*(0.92+0.15*dunes);\n }\n if(kind>43.5&&kind<44.5){\n  let ice=fbm3(n*vec3<f32>(5.0,8.0,5.0),seed+431.0,4u);\n  let rock=fbm3(n*vec3<f32>(17.0,23.0,17.0),seed+433.0,4u);\n  let fracture=1.0-smoothstep(0.02,0.10,abs(sin(n.x*89.0+n.y*71.0+n.z*53.0+ice*5.0)));\n  var c=mix(vec3<f32>(0.08,0.14,0.18),vec3<f32>(0.74,0.83,0.87),smoothstep(0.24,0.76,ice));\n  c=mix(c,vec3<f32>(0.16,0.14,0.12),smoothstep(0.62,0.82,rock)*0.64);\n  c=mix(c,vec3<f32>(0.02,0.045,0.06),fracture*0.34);\n  c*=craterLayer(n,7.0,seed+439.0,sun,gradient)*craterLayer(n,18.0,seed+443.0,sun,gradient);\n  return c*(0.92+0.14*grain);\n }\n var dry=mix(vec3<f32>(0.20,0.17,0.13),vec3<f32>(0.55,0.43,0.30),broad);\n dry*=craterLayer(n,5.0,seed+81.0,sun,gradient)*craterLayer(n,13.0,seed+93.0,sun,gradient);\n return dry*(0.88+0.20*grain);\n}\nfn betaRayleigh(s:S)->vec3<f32>{\n let mode=s.material.z;\n if(mode>1.5&&mode<2.5){return vec3<f32>(3.2,2.5,1.8)*1.0e-6*s.atmos.z;}\n if(mode>2.5&&mode<3.5){return vec3<f32>(10.0,5.0,2.2)*1.0e-7*s.atmos.z;}\n if(mode>3.5&&mode<5.5){return vec3<f32>(5.8,10.5,19.5)*1.0e-6*s.atmos.z;}\n if(mode>5.5&&mode<6.5){return vec3<f32>(5.8,12.0,28.0)*1.0e-7*s.atmos.z;}\n if(mode>7.5&&mode<8.5){return vec3<f32>(3.8,5.4,8.2)*1.0e-6*s.atmos.z;}\nif(mode>8.5&&mode<9.5){return vec3<f32>(5.8,13.5,33.1)*0.8e-6*s.atmos.z;}\nif(mode>9.5&&mode<10.5){return vec3<f32>(5.8,13.5,33.1)*0.35e-6*s.atmos.z;}\nif(mode>10.5&&mode<11.5){return vec3<f32>(2.1,1.4,0.85)*1.0e-6*s.atmos.z;}\nif(mode>11.5&&mode<12.5){return vec3<f32>(8.0,4.8,2.2)*0.55e-6*s.atmos.z;}\nif(mode>12.5&&mode<13.5){return vec3<f32>(2.1,1.35,0.62)*2.2e-6*s.atmos.z;}\nif(mode>6.5){return vec3<f32>(1.4,0.75,0.32)*1.0e-6*s.atmos.z;}\n return vec3<f32>(5.8,13.5,33.1)*1.0e-6*s.atmos.z;\n}\nfn betaMie(s:S)->f32{\n let mode=s.material.z;\n if(mode>1.5&&mode<2.5){return 7.5e-6*s.atmos.z;}\n if(mode>2.5&&mode<3.5){return 0.75e-6*s.atmos.z;}\n if(mode>7.5&&mode<8.5){return 8.0e-6*s.atmos.z;}\nif(mode>8.5&&mode<9.5){return 2.3e-6*s.atmos.z;}\nif(mode>9.5&&mode<10.5){return 0.55e-6*s.atmos.z;}\nif(mode>10.5&&mode<11.5){return 9.0e-6*s.atmos.z;}\nif(mode>11.5&&mode<12.5){return 12.0e-6*s.atmos.z;}\nif(mode>12.5&&mode<13.5){return 18.0e-6*s.atmos.z;}\nif(mode>6.5){return 7.0e-6*s.atmos.z;}\n if(mode>3.5&&mode<6.5){return 1.6e-6*s.atmos.z;}\n return 2.0e-6*s.atmos.z;\n}\nfn diffuse(n:vec3<f32>,s:ptr<function,u32>)->vec3<f32>{let a=rnd(s);let b=rnd(s);let r=sqrt(a);let phi=6.2831853*b;let local=vec3<f32>(r*cos(phi),r*sin(phi),sqrt(max(1.0-a,0.0)));var t=cross(vec3<f32>(0.0,0.0,1.0),n);if(dot(t,t)<0.0001){t=cross(vec3<f32>(1.0,0.0,0.0),n);}t=normalize(t);return normalize(t*local.x+cross(n,t)*local.y+n*local.z);}\nfn relativisticDiskShift(baseColor:vec3<f32>,relative:vec3<f32>,viewDirection:vec3<f32>,radius:f32,rs:f32,spin:f32)->vec4<f32>{\n // Spin-adjusted circular-orbit Doppler estimate. The lens solver remains\n // Schwarzschild; this is an orbital/ISCO correction, not full Kerr transfer.\n let orbital=normalize(vec3<f32>(-relative.y,relative.x,0.00001));\n let rM=max(2.0*radius/max(rs,1e-8),1.15);\n let a=clamp(spin,-0.998,0.998);\n let betaSchwarzschild=clamp(sqrt(rs/(2.0*max(radius-rs,rs*2.0))),0.0,0.62);\n let betaKerrApprox=clamp(sqrt(1.0/rM)*(1.0+0.32*a/pow(rM,1.5)),0.0,0.72);\n let beta=select(betaSchwarzschild,betaKerrApprox,abs(a)>0.001);\n let lineOfSight=clamp(dot(orbital,-viewDirection),-1.0,1.0);\n let gamma=inverseSqrt(max(1.0-beta*beta,0.0001));\n let dopplerFactor=1.0/max(gamma*(1.0-beta*lineOfSight),0.0001);\n let gravitationalFactor=sqrt(clamp(1.0-rs/max(radius,rs*1.001),0.01,1.0));\n let redshift=gravitationalFactor*dopplerFactor;\n let spectralShift=clamp(log2(max(redshift,0.001)),-1.8,1.2);\n let shiftAmount=smoothstep(0.035,0.62,abs(spectralShift));\n var shiftedColor=baseColor;\n if(spectralShift>0.0){\n  shiftedColor=mix(baseColor,vec3<f32>(0.30,0.58,1.38),shiftAmount*0.96);\n }else{\n  shiftedColor=mix(baseColor,vec3<f32>(1.38,0.105,0.026),shiftAmount*0.96);\n }\n return vec4<f32>(shiftedColor,clamp(redshift,0.12,2.5));\n}\nfn diskProfileScalar(t:f32,a:f32,b:f32,va:f32,vb:f32)->f32{\n let u=clamp((t-a)/max(b-a,1e-6),0.0,1.0);\n let eased=u*u*u*(u*(u*6.0-15.0)+10.0);\n return mix(va,vb,eased);\n}\nfn diskProfileColor(t:f32,a:f32,b:f32,ca:vec3<f32>,cb:vec3<f32>)->vec3<f32>{\n let u=clamp((t-a)/max(b-a,1e-6),0.0,1.0);\n let eased=u*u*u*(u*(u*6.0-15.0)+10.0);\n return mix(ca,cb,eased);\n}\nfn diskRadialColor(t:f32)->vec3<f32>{\n if(t<0.001){return diskProfileColor(t,0.0,0.001,vec3<f32>(1.0,0.98,0.88),vec3<f32>(1.0,0.96,0.78));}\n if(t<0.01){return diskProfileColor(t,0.001,0.01,vec3<f32>(1.0,0.96,0.78),vec3<f32>(1.0,0.88,0.035));}\n if(t<0.05){return diskProfileColor(t,0.01,0.05,vec3<f32>(1.0,0.88,0.035),vec3<f32>(1.0,0.91,0.045));}\n if(t<0.10){return diskProfileColor(t,0.05,0.10,vec3<f32>(1.0,0.91,0.045),vec3<f32>(1.0,0.58,0.025));}\n if(t<0.25){return diskProfileColor(t,0.10,0.25,vec3<f32>(1.0,0.58,0.025),vec3<f32>(1.0,0.34,0.012));}\n if(t<0.33){return diskProfileColor(t,0.25,0.33,vec3<f32>(1.0,0.34,0.012),vec3<f32>(1.0,0.19,0.008));}\n if(t<0.50){return diskProfileColor(t,0.33,0.50,vec3<f32>(1.0,0.19,0.008),vec3<f32>(1.0,0.075,0.009));}\n if(t<0.75){return diskProfileColor(t,0.50,0.75,vec3<f32>(1.0,0.075,0.009),vec3<f32>(1.0,0.025,0.012));}\n if(t<0.98){return diskProfileColor(t,0.75,0.98,vec3<f32>(1.0,0.025,0.012),vec3<f32>(1.0,0.025,0.012));}\n return diskProfileColor(t,0.98,1.0,vec3<f32>(1.0,0.025,0.012),vec3<f32>(1.0,0.075,0.009));\n}\nfn diskScaleHeight(radius:f32,inner:f32,outer:f32,rs:f32)->f32{\n let edgeRatio=clamp((radius-inner)/max(outer-inner,1e-8),0.0,1.0);\n if(p.transferAxis.w>0.5){\n  let h0=diskProfileScalar(edgeRatio,0.0,0.001,0.0055,0.0065);\n  var profile=h0;\n  if(edgeRatio<0.01){profile=diskProfileScalar(edgeRatio,0.001,0.01,0.0065,0.008);}\n  else if(edgeRatio<0.05){profile=diskProfileScalar(edgeRatio,0.01,0.05,0.008,0.026);}\n  else if(edgeRatio<0.10){profile=diskProfileScalar(edgeRatio,0.05,0.10,0.026,0.009);}\n  else if(edgeRatio<0.25){profile=diskProfileScalar(edgeRatio,0.10,0.25,0.009,0.008);}\n  else if(edgeRatio<0.33){profile=diskProfileScalar(edgeRatio,0.25,0.33,0.008,0.009);}\n  else if(edgeRatio<0.50){profile=diskProfileScalar(edgeRatio,0.33,0.50,0.009,0.036);}\n  else if(edgeRatio<0.75){profile=diskProfileScalar(edgeRatio,0.50,0.75,0.036,0.046);}\n  else if(edgeRatio<0.98){profile=diskProfileScalar(edgeRatio,0.75,0.98,0.046,0.050);}\n  else{profile=diskProfileScalar(edgeRatio,0.98,1.0,0.050,0.050);}\n  let eddington=clamp(p.transferControl2.w/0.10,0.05,2.0);\n  return max(radius*profile*clamp(sqrt(eddington),0.65,1.35),rs*0.004);\n }\n return max(radius*(0.010+0.018*sqrt(edgeRatio)),rs*0.004);\n}\nfn diskOpacity(density:f32)->f32{return 1.0-exp(-max(density,0.0)*1.6);}\nfn diskSample(point:vec3<f32>,rd:vec3<f32>,disk:S,rs:f32)->D{\n if(p.transferAxis.w<0.5){\n let relative=point-disk.cr.xyz;\n let radius=length(relative.xy);\n let inner=disk.cr.w;let outer=disk.albedo.w;\n if(radius<=inner||radius>=outer){return D(vec3<f32>(0.0),0.0);}\n let ratio=clamp((radius-inner)/max(outer-inner,1e-8),0.0,1.0);\n let height=max(radius*0.018,rs*0.012);\n let vertical=exp(-0.5*pow(relative.z/height,2.0));\n let edge=smoothstep(inner,inner+height*1.8,radius)*(1.0-smoothstep(outer-height*2.8,outer,radius));\n let angle=atan2(relative.y,relative.x);\n let turbulence=0.5+0.5*sin(angle*9.0+ratio*47.0+disk.material.y);\n let spiral=0.5+0.5*cos((angle+log(max(ratio,0.018))*3.4)*2.0+turbulence*1.2);\n let density=vertical*edge*(0.78+0.10*turbulence+0.12*spiral);\n let heat=pow(1.0-ratio,0.72);\n let color=mix(vec3<f32>(1.0,0.15,0.025),mix(vec3<f32>(1.0,0.60,0.30),vec3<f32>(0.76,0.86,1.0),spiral*0.38),heat);\n let relativistic=relativisticDiskShift(color,relative,rd,radius,rs,disk.material.z);\n return D(relativistic.rgb*density*(0.72+1.18*heat)*pow(relativistic.a,2.0),density);\n\n }\n\n let relative=point-disk.cr.xyz;let radius=length(relative.xy);let inner=disk.cr.w;let outer=disk.albedo.w;\n if(radius<=inner||radius>=outer){return D(vec3<f32>(0.0),0.0);}\n let radialRatio=clamp(radius/max(inner,1e-8),1.0,1.0e8);let edgeRatio=clamp((radius-inner)/max(outer-inner,1e-8),0.0,1.0);\n let angle=atan2(relative.y,relative.x);let height=diskScaleHeight(radius,inner,outer,rs);\n let vertical=exp(-0.5*pow(relative.z/height,2.0));let edge=smoothstep(inner,inner+height*1.6,radius)*(1.0-smoothstep(outer-height*2.8,outer,radius));\n // Advect the disk pattern only azimuthally. Keplerian differential rotation\n // gives each radius its own angular speed: Omega(r) = Omega_in*(r/r_in)^(-3/2).\n let orbitalPhase=angle-disk.rotation.x*pow(1.0/radialRatio,1.5);let logRadius=log(max(radialRatio,1.0));\n let coarseCoord=vec3<f32>(cos(orbitalPhase)*4.5,sin(orbitalPhase)*4.5,logRadius*4.0);\n let fineCoord=vec3<f32>(cos(orbitalPhase)*10.5,sin(orbitalPhase)*10.5,logRadius*12.0);\n let quality=clamp(p.lighting.w,0.0,1.0);\n var coarseNoise=0.5;var fineNoise=0.5;\n if(quality>0.15){coarseNoise=valueNoise3(coarseCoord,disk.material.y+19.0);}\n if(quality>0.72){fineNoise=valueNoise3(fineCoord,disk.material.y+47.0);}\n let turbulenceWeight=smoothstep(0.12,0.62,quality);\n let turbulenceSignal=clamp(0.68+0.72*(coarseNoise-0.5)+0.48*(fineNoise-0.5),0.30,1.72);\n let turbulentDensity=mix(1.0,turbulenceSignal,turbulenceWeight);\n let spiralPhase=orbitalPhase+logRadius*3.7+(coarseNoise-0.5)*1.0;\n let spiral=0.5+0.5*cos(spiralPhase*2.0+(fineNoise-0.5)*1.2);\n // Coherent filaments and orbiting eddies make the azimuthal flow readable\n // while each radius still advects at its own Keplerian angular speed.\n let filamentPhase=orbitalPhase*3.0+logRadius*5.4+(coarseNoise-0.5)*2.0;\n let filament=0.5+0.5*cos(filamentPhase);\n let eddyPhase=orbitalPhase*8.0-logRadius*3.1+(fineNoise-0.5)*2.2;\n let eddy=0.5+0.5*cos(eddyPhase);\n let flowStructure=(0.78+0.64*pow(filament,1.35))*(0.88+0.24*eddy);\n var impactHotspot=0.0;\n if(p.transferAxis.w>0.5){\n  // The incoming stream terminates at angularDelta == 0. The shocked gas\n  // spreads downstream with the disk's prograde rotation, not back along\n  // the incoming side of the stream.\n  let impactRadial=normalize(p.transferAxis.xy);\n  let impactAngle=atan2(impactRadial.y,impactRadial.x);\n  let impactDelta=atan2(sin(orbitalPhase-impactAngle),cos(orbitalPhase-impactAngle));\n  let shockRadius=outer*0.92;\n  let shockRadialWidth=max(height*0.52,outer*0.0025);\n  let shockVerticalWidth=max(height*0.55,rs*0.004);\n  let shockRadial=exp(-0.5*pow((radius-shockRadius)/shockRadialWidth,2.0));\n  let shockVertical=exp(-0.5*pow(relative.z/shockVerticalWidth,2.0));\n  let impactArc=exp(-0.5*pow(impactDelta/0.16,2.0));\n  impactHotspot=impactArc*shockRadial*shockVertical;\n }\n let accretionDensityScale=select(1.0,clamp(sqrt(max(p.transferControl2.w,0.001)/0.05),0.35,1.8),p.transferAxis.w>0.5);\n let ordinaryDensity=vertical*edge*turbulentDensity*(0.82+0.12*coarseNoise+0.10*spiral)*flowStructure*accretionDensityScale;\n let density=ordinaryDensity+impactHotspot*0.006*accretionDensityScale;\n // Continuous eased thermal profile at the requested radial landmarks.\n let diskColor=diskRadialColor(edgeRatio);\n // The impact is a warm, lower-temperature shock; keep its radiance below\n // the maximum inner-disk emission even though it stands out from the cool rim.\n let shockColor=vec3<f32>(1.0,0.29,0.065);\n let color=mix(diskColor,shockColor,impactHotspot*0.025);\n let relativistic=relativisticDiskShift(color,relative,rd,radius,rs,disk.material.z);\n let accretionBrightness=clamp(sqrt(max(p.transferControl2.w,0.001)/0.05),0.35,1.45);\n // One continuous emissivity gradient: preserve the 0.005 outer floor\n // and the previous ~0.12 inner peak, with no stepped orange/yellow/white bands.\n let innerEmission=0.005+0.115*pow(max(1.0-edgeRatio,0.0),1.8)*accretionBrightness;\n let shockEmission=impactHotspot*0.00012;\n let emissivity=density*(innerEmission+shockEmission);\n return D(relativistic.rgb*emissivity*pow(relativistic.a,3.0),clamp(density,0.0,3.0));\n}\nfn diskVolume(ro:vec3<f32>,rd:vec3<f32>,limit:f32,disk:S,rs:f32,jitter:f32)->V{\n var scatter=vec3<f32>(0.0);var trans=vec3<f32>(1.0);\n let outer=disk.albedo.w;let inner=disk.cr.w;let relative=ro-disk.cr.xyz;\n if(p.lighting.z<0.5||outer<=inner){return V(scatter,trans);}\n let radialA=dot(rd.xy,rd.xy);let radialB=2.0*dot(relative.xy,rd.xy);let radialC=dot(relative.xy,relative.xy)-outer*outer;\n var radialNear=-1e30;var radialFar=1e30;\n if(radialA<1e-9){if(radialC>0.0){return V(scatter,trans);}}\n else{\n  let disc=radialB*radialB-4.0*radialA*radialC;\n  if(disc<=0.0){return V(scatter,trans);}\n  let root=sqrt(disc);radialNear=(-radialB-root)/(2.0*radialA);radialFar=(-radialB+root)/(2.0*radialA);\n }\n let outerRatio=max(outer/max(inner,1e-8),1.0);\n let outerHeight=max(outer*(0.018+0.010*pow(1.0/outerRatio,0.35)),rs*0.012);\n let halfDepth=outerHeight*3.2;\n var slabNear=-1e30;var slabFar=1e30;\n if(abs(rd.z)<1e-8){if(abs(relative.z)>halfDepth){return V(scatter,trans);}}\n else{\n  let z0=(-halfDepth-relative.z)/rd.z;let z1=(halfDepth-relative.z)/rd.z;\n  slabNear=min(z0,z1);slabFar=max(z0,z1);\n }\n let begin=max(max(radialNear,slabNear),0.0);let finish=min(min(radialFar,slabFar),limit);\n if(finish<=begin){return V(scatter,trans);}\n let quality=clamp(p.lighting.w,0.0,1.0);\n let radialScale=mix(0.105,0.060,quality);\n let verticalScale=mix(1.10,0.78,quality);\n var t=begin;\n // Log-like radial step sizing resolves the compact, hot inner disk without\n // wasting the same tiny step across the much larger cool outer disk.\n for(var i=0u;i<256u;i=i+1u){\n  if(t>=finish){break;}\n  let probe=ro+rd*t;let probeLocal=probe-disk.cr.xyz;let radius=max(length(probeLocal.xy),inner);\n  let radialRatio=max(radius/max(inner,1e-8),1.0);\n  let height=max(radius*(0.018+0.010*pow(1.0/radialRatio,0.35)),rs*0.012);\n  let radialStep=max(radius*radialScale,rs*0.006);\n  let verticalStep=height*verticalScale/max(abs(rd.z),0.08);\n  let ds=min(finish-t,min(radialStep,verticalStep));\n  let sampleJitter=hash3(rd*vec3<f32>(131.7,73.1,217.9)+vec3<f32>(f32(i)*17.0,f32(p.frame)*29.0,f32(i)*11.0),jitter+11.3);\n  let sampleT=t+(0.15+0.70*sampleJitter)*ds;\n  let point=ro+rd*sampleT;let sample=diskSample(point,rd,disk,rs);\n  let pathUnits=ds/max(height,rs*0.012);\n  scatter+=trans*sample.emission*pathUnits*0.58;\n  trans*=exp(-diskOpacity(sample.density)*pathUnits*0.18);\n  t+=ds;\n  if(trans.r<0.012&&trans.g<0.012&&trans.b<0.012){break;}\n }\n return V(scatter,trans);\n}\nfn streamBroadPhaseContains(point:vec3<f32>)->bool{\n if(p.transferAxis.w<0.5||p.transferControl1.w<0.01){return false;}\n let donor=p.transferDonor.xyz;let hole=p.transferHole.xyz;\n let donorRadius=p.transferDonor.w;let rs=p.transferHole.w;\n let axis=normalize(hole-donor);\n let start=donor+axis*(donorRadius*1.005);\n let diskOuterRadius=max(p.transferMeta.z,rs*28.0);\n let finish=hole+normalize(p.transferAxis.xyz)*(diskOuterRadius*0.92);\n let control1=p.transferControl1.xyz;let control2=p.transferControl2.xyz;\n let margin=max(donorRadius*0.075,max(diskOuterRadius*0.012,rs*0.016))*3.0;\n let pad=vec3<f32>(margin);\n let lower=min(min(start,control1),min(control2,finish))-pad;\n let upper=max(max(start,control1),max(control2,finish))+pad;\n return all(point>=lower)&&all(point<=upper);\n}\nfn transferSample(point:vec3<f32>)->M{\n if(p.transferAxis.w<0.5||p.transferControl1.w<0.01){return M(vec3<f32>(0.0),0.0,vec3<f32>(0.0),0.0,0.0,0.0,0.0);}\n let donor=p.transferDonor.xyz;let hole=p.transferHole.xyz;\n let donorRadius=p.transferDonor.w;let rs=p.transferHole.w;let separation=length(hole-donor);\n if(donorRadius<=0.0||rs<=0.0||separation<=0.0){return M(vec3<f32>(0.0),0.0,vec3<f32>(0.0),0.0,0.0,0.0,0.0);}\n let diskOuterRadius=max(p.transferMeta.z,rs*28.0);\n // Gas leaves through the donor's inner Lagrange-point-facing photosphere,\n // not from its center. The trajectory then bends prograde around the hole.\n let launchDirection=normalize(hole-donor);\n let streamStartPoint=donor+launchDirection*(donorRadius*1.005);\n var diskRadial=vec3<f32>(donor.x-hole.x,donor.y-hole.y,0.0);\n if(dot(diskRadial,diskRadial)<1e-8){diskRadial=vec3<f32>(1.0,0.0,0.0);}\n diskRadial=normalize(diskRadial);\n let diskTangent=normalize(vec3<f32>(-diskRadial.y,diskRadial.x,0.0));\n // A ballistic stream from L1 is deflected in the direction of orbital motion\n // before it strikes the outer disk. Its endpoint overlaps the disk's outer rim.\n let impactRadial=normalize(p.transferAxis.xyz);\n let impactTangent=normalize(vec3<f32>(-impactRadial.y,impactRadial.x,0.0));\n // End inside the disk's radial and vertical gas envelope, not on its edge.\n let streamEndPoint=hole+impactRadial*(diskOuterRadius*0.92);\n let chord=streamEndPoint-streamStartPoint;\n let streamSpan=max(length(chord),1e-8);\n let streamDirection=chord/streamSpan;\n // The launch tangent reflects donor orbital motion; the terminal tangent\n // matches prograde flow in the accretion disk.\n let control1=p.transferControl1.xyz;\n let control2=p.transferControl2.xyz;\n // Closest-point projection keeps the tube cross-section perpendicular to\n // the curve instead of measuring width against a straight beam.\n var along=clamp(dot(point-streamStartPoint,chord)/max(dot(chord,chord),1e-8),0.0,1.0);\n let refinementSteps=u32(1.0+2.0*clamp(p.lighting.w,0.0,1.0));\n for(var refine=0u;refine<3u;refine=refine+1u){\n  if(refine>=refinementSteps){break;}\n  let u=1.0-along;\n  let center=streamStartPoint*(u*u*u)+control1*(3.0*u*u*along)\n   +control2*(3.0*u*along*along)+streamEndPoint*(along*along*along);\n  let derivative=(control1-streamStartPoint)*(3.0*u*u)\n   +(control2-control1)*(6.0*u*along)\n   +(streamEndPoint-control2)*(3.0*along*along);\n  let offset=center-point;\n  along=clamp(along-dot(offset,derivative)/max(dot(derivative,derivative),1e-8),0.0,1.0);\n }\n let alongClamped=clamp(along,0.0,1.0);\n let inverseAlong=1.0-alongClamped;\n let streamCenter=streamStartPoint*(inverseAlong*inverseAlong*inverseAlong)\n  +control1*(3.0*inverseAlong*inverseAlong*alongClamped)\n  +control2*(3.0*inverseAlong*alongClamped*alongClamped)\n  +streamEndPoint*(alongClamped*alongClamped*alongClamped);\n let streamTangent=normalize(\n  (control1-streamStartPoint)*(3.0*inverseAlong*inverseAlong)\n  +(control2-control1)*(6.0*inverseAlong*alongClamped)\n  +(streamEndPoint-control2)*(3.0*alongClamped*alongClamped)\n );\n let streamOffset=point-streamCenter;\n let streamPerpendicular=streamOffset-streamTangent*dot(streamOffset,streamTangent);\n let taper=pow(smoothstep(0.0,1.0,alongClamped),1.15);\n let diskEdgeThickness=max(diskOuterRadius*0.012,rs*0.016);\n // A narrow L1 nozzle broadens only slightly after leaving the donor, then\n // contracts into the thin disk rim.\n let donorWidth=donorRadius*0.075;\n let streamWidth=mix(donorWidth,diskEdgeThickness,taper);\n // Approximate constant mass flux through the contracting stream using its\n // cross-sectional area and gravitationally increased flow speed.\n let distanceToHole=max(length(streamCenter-hole),diskOuterRadius*0.955);\n let launchDistance=max(separation,distanceToHole);\n let launchSpeedSquared=max(rs/(2.0*launchDistance),1e-5);\n let localSpeedSquared=launchSpeedSquared+rs*(1.0/distanceToHole-1.0/launchDistance);\n let velocityRatio=sqrt(max(localSpeedSquared,launchSpeedSquared)/launchSpeedSquared);\n let areaCompression=pow(donorWidth/max(streamWidth,diskEdgeThickness),2.0);\n let constantFlowDensity=clamp(areaCompression/max(velocityRatio,1.0),0.08,3.0);\n // A rounded stream cap reaches the disk impact point. It fades only\n // beyond the endpoint, inside the disk volume, instead of vanishing before impact.\n let axialOffset=dot(streamOffset,streamTangent);\n let launchCap=smoothstep(-streamWidth*1.35,0.0,axialOffset);\n let impactCap=1.0-smoothstep(0.0,streamWidth*1.35,axialOffset);\n let capMask=launchCap*impactCap;\n let crossA=normalize(cross(streamTangent,vec3<f32>(0.0,0.0,1.0)));\n let crossB=normalize(cross(streamTangent,crossA));\n let flowNoiseCoord=vec3<f32>(\n  alongClamped*16.0+p.transferMeta.x*0.65,\n  dot(streamPerpendicular,crossA)/max(streamWidth,1e-8)*0.75,\n  dot(streamPerpendicular,crossB)/max(streamWidth,1e-8)*0.75\n );\n var flowNoise=0.5;\n if(p.lighting.w>0.15){flowNoise=valueNoise3(flowNoiseCoord,p.transferMeta.y+71.0);}\n let flowNoiseWeight=smoothstep(0.12,0.62,clamp(p.lighting.w,0.0,1.0));\n let streamStructure=mix(1.0,0.82+0.36*flowNoise,flowNoiseWeight);\n let flowDensity=constantFlowDensity;\n let transverse=exp(-0.5*pow(length(streamPerpendicular)/max(streamWidth,1e-8),2.0));\n let supplyScale=clamp(sqrt(max(p.transferControl2.w,0.001)/0.05),0.25,1.8);\n var streamDensity=transverse*capMask*streamStructure*flowDensity*p.transferControl1.w*supplyScale;\n // Gravitational infall raises the gas temperature gradually; the impact shock\n // is handled by the disk's co-located hotspot rather than an artificial flare.\n let heating=clamp(pow(launchDistance/max(distanceToHole,1e-8),0.25),1.0,1.65);\n let streamColor=mix(vec3<f32>(0.88,0.13,0.022),vec3<f32>(1.0,0.42,0.16),smoothstep(0.52,0.98,alongClamped));\n let impactBlend=smoothstep(0.68,0.98,alongClamped);\n // Hand the stream into the disk over its final third. Its own emissivity\n // fades through the overlap rather than ending as a detached bright nozzle.\n let streamEmission=streamColor*streamDensity*(0.0045*heating);\n let jetWidth=rs*(0.22+0.006*max(abs(point.z-hole.z)/max(rs,1e-8)-3.3,0.0));\n // Jet integration is a separate volume pass; do not recompute its noise\n // field for every feeder sample.\n return M(streamEmission,streamDensity,vec3<f32>(0.0),0.0,streamWidth,jetWidth,impactBlend);\n}\nfn accretionSample(point:vec3<f32>,rd:vec3<f32>,disk:S,rs:f32)->A{\n let diskValue=diskSample(point,rd,disk,rs);\n let radius=max(length((point-disk.cr.xyz).xy),disk.cr.w);\n let height=diskScaleHeight(radius,disk.cr.w,disk.albedo.w,rs);\n var streamEmission=vec3<f32>(0.0);var streamDensity=0.0;var streamWidth=max(disk.albedo.w*0.008,rs*0.012);\n var diskDensity=diskValue.density;\n if(streamBroadPhaseContains(point)){\n  let stream=transferSample(point);\n  // Transfer stream optical depth into the thicker disk across their shared\n  // outer-rim overlap, preserving a continuous gas field and density.\n  let overlap=smoothstep(0.02,0.16,diskValue.density)*stream.merge;\n  let mergedDensity=stream.streamDensity*overlap*(height/max(stream.streamWidth,rs*0.002))*1.22;\n  diskDensity+=mergedDensity;\n  streamEmission=stream.streamEmission*(1.0-overlap);\n  streamDensity=stream.streamDensity*(1.0-overlap);\n  streamWidth=stream.streamWidth;\n }\n return A(diskValue.emission,diskDensity,height,streamEmission,streamDensity,streamWidth);\n}\nfn diskVolumeInterval(ro:vec3<f32>,rd:vec3<f32>,maximum:f32,disk:S,rs:f32)->vec2<f32>{\n let outer=disk.albedo.w;let relative=ro-disk.cr.xyz;\n let radialA=dot(rd.xy,rd.xy);let radialB=2.0*dot(relative.xy,rd.xy);let radialC=dot(relative.xy,relative.xy)-outer*outer;\n var radialNear=-1e30;var radialFar=1e30;\n if(radialA<1e-9){if(radialC>0.0){return vec2<f32>(-1.0);}}\n else{\n  let disc=radialB*radialB-4.0*radialA*radialC;\n  if(disc<=0.0){return vec2<f32>(-1.0);}\n  let root=sqrt(disc);radialNear=(-radialB-root)/(2.0*radialA);radialFar=(-radialB+root)/(2.0*radialA);\n }\n let outerHeight=diskScaleHeight(outer,disk.cr.w,outer,rs);\n let halfDepth=outerHeight*3.4;\n var slabNear=-1e30;var slabFar=1e30;\n if(abs(rd.z)<1e-8){if(abs(relative.z)>halfDepth){return vec2<f32>(-1.0);}}\n else{\n  let z0=(-halfDepth-relative.z)/rd.z;let z1=(halfDepth-relative.z)/rd.z;\n  slabNear=min(z0,z1);slabFar=max(z0,z1);\n }\n let begin=max(max(radialNear,slabNear),0.0);let finish=min(min(radialFar,slabFar),maximum);\n if(finish<=begin){return vec2<f32>(-1.0);}\n return vec2<f32>(begin,finish);\n}\nfn streamEnvelopeRadius()->f32{\n let donor=p.transferDonor.xyz;let hole=p.transferHole.xyz;let axis=normalize(hole-donor);\n let start=donor+axis*(p.transferDonor.w*1.005);\n let finish=hole+normalize(p.transferAxis.xyz)*(p.transferMeta.z*0.985);\n let c1=p.transferControl1.xyz;let c2=p.transferControl2.xyz;\n let d0=start-donor;let d1=c1-donor;let d2=c2-donor;let d3=finish-donor;\n let r0=length(d0-axis*dot(d0,axis));let r1=length(d1-axis*dot(d1,axis));\n let r2=length(d2-axis*dot(d2,axis));let r3=length(d3-axis*dot(d3,axis));\n let tubeWidth=max(p.transferDonor.w*0.075,max(p.transferMeta.z*0.012,p.transferHole.w*0.016));\n return max(max(r0,r1),max(r2,r3))+tubeWidth*3.0;\n}\nfn streamEnvelopeAxialRange()->vec2<f32>{\n let donor=p.transferDonor.xyz;let hole=p.transferHole.xyz;let axis=normalize(hole-donor);\n let start=donor+axis*(p.transferDonor.w*1.005);\n let finish=hole+normalize(p.transferAxis.xyz)*(p.transferMeta.z*0.985);\n let c1=p.transferControl1.xyz;let c2=p.transferControl2.xyz;\n let a0=dot(start-donor,axis);let a1=dot(c1-donor,axis);\n let a2=dot(c2-donor,axis);let a3=dot(finish-donor,axis);\n let tubeWidth=max(p.transferDonor.w*0.075,max(p.transferMeta.z*0.012,p.transferHole.w*0.016));\n return vec2<f32>(min(min(a0,a1),min(a2,a3))-tubeWidth*3.0,max(max(a0,a1),max(a2,a3))+tubeWidth*3.0);\n}\nfn streamVolumeInterval(ro:vec3<f32>,rd:vec3<f32>,maximum:f32)->vec2<f32>{\n if(p.transferAxis.w<0.5||p.transferControl1.w<0.01||p.transferDonor.w<=0.0||p.transferHole.w<=0.0){return vec2<f32>(-1.0);}\n let donor=p.transferDonor.xyz;let hole=p.transferHole.xyz;\n let axis=normalize(hole-donor);\n let start=donor+axis*(p.transferDonor.w*1.005);\n let finishPoint=hole+normalize(p.transferAxis.xyz)*(p.transferMeta.z*0.92);\n let control1=p.transferControl1.xyz;let control2=p.transferControl2.xyz;\n let tubeWidth=max(p.transferDonor.w*0.075,max(p.transferMeta.z*0.012,p.transferHole.w*0.016));\n let margin=vec3<f32>(tubeWidth*3.0);\n let lower=min(min(start,control1),min(control2,finishPoint))-margin;\n let upper=max(max(start,control1),max(control2,finishPoint))+margin;\n var near=-1e30;var far=1e30;\n for(var axisIndex=0u;axisIndex<3u;axisIndex=axisIndex+1u){\n  let direction=rd[axisIndex];\n  let origin=ro[axisIndex];\n  if(abs(direction)<1e-8){\n   if(origin<lower[axisIndex]||origin>upper[axisIndex]){return vec2<f32>(-1.0);}\n  }else{\n   let a=(lower[axisIndex]-origin)/direction;\n   let b=(upper[axisIndex]-origin)/direction;\n   near=max(near,min(a,b));\n   far=min(far,max(a,b));\n  }\n }\n let begin=max(near,0.0);let end=min(far,maximum);\n if(end<=begin){return vec2<f32>(-1.0);}\n return vec2<f32>(begin,end);\n}\nfn integrateAccretionInterval(ro:vec3<f32>,rd:vec3<f32>,begin:f32,finish:f32,disk:S,rs:f32,jitter:f32)->V{\n var scatter=vec3<f32>(0.0);var trans=vec3<f32>(1.0);\n let quality=clamp(p.lighting.w,0.0,1.0);\n let maxSteps=u32(mix(128.0,224.0,quality));\n let streamEnabled=p.transferAxis.w>0.5&&p.transferControl1.w>0.01;\n let streamSeparation=max(length(p.transferHole.xyz-p.transferDonor.xyz),1e-8);\n var t=begin;\n for(var i=0u;i<224u;i=i+1u){\n  if(i>=maxSteps||t>=finish){break;}\n  let probe=ro+rd*t;let probeRadius=max(length((probe-disk.cr.xyz).xy),disk.cr.w);\n  let probeHeight=diskScaleHeight(probeRadius,disk.cr.w,disk.albedo.w,rs);\n  let radialStep=max(probeRadius*mix(0.14,0.065,quality),rs*0.006);\n  let verticalStep=probeHeight*mix(1.20,0.78,quality)/max(abs(rd.z),0.08);\n  var ds=min(finish-t,min(radialStep,verticalStep));\n  // Resolve the narrow stream only while the ray is inside its conservative\n  // swept envelope. Applying its tiny step across the entire disk interval\n  // starved the outer disk of samples and wasted work in empty space.\n  if(streamEnabled&&streamBroadPhaseContains(probe)){\n   let streamProgress=clamp(length(probe-p.transferDonor.xyz)/streamSeparation,0.0,1.0);\n   let streamWidthEstimate=mix(p.transferDonor.w*0.075,max(disk.albedo.w*0.012,rs*0.016),streamProgress);\n   let streamStep=max(streamWidthEstimate*mix(0.95,0.62,quality),rs*0.003);\n   ds=min(ds,streamStep);\n  }\n  // Never silently stop before the far side of the clipped gas interval.\n  // When a long grazing ray needs more coverage, distribute remaining steps\n  // across the remaining interval instead of dropping the outer disk.\n  ds=max(ds,(finish-t)/f32(max(maxSteps-i,1u)));\n  let sampleJitter=hash3(rd*vec3<f32>(131.7,73.1,217.9)+vec3<f32>(f32(i)*17.0,f32(p.frame)*29.0,f32(i)*11.0),jitter+11.3);\n  let sampleT=t+(0.02+0.96*sampleJitter)*ds;\n  let point=ro+rd*sampleT;let gas=accretionSample(point,rd,disk,rs);\n  let diskDistance=ds/max(gas.diskHeight,rs*0.004);\n  let streamDistance=ds/max(gas.streamWidth,rs*0.002);\n  scatter+=trans*(gas.diskEmission*diskDistance*0.68+gas.streamEmission*streamDistance);\n  trans*=exp(-(diskOpacity(gas.diskDensity)*diskDistance*0.18+gas.streamDensity*streamDistance*0.22));\n  t+=ds;\n  if(trans.r<0.008&&trans.g<0.008&&trans.b<0.008){break;}\n }\n return V(scatter,trans);\n}\nfn accretionVolume(ro:vec3<f32>,rd:vec3<f32>,maximum:f32,disk:S,rs:f32,jitter:f32)->V{\n let empty=V(vec3<f32>(0.0),vec3<f32>(1.0));\n let diskInterval=diskVolumeInterval(ro,rd,maximum,disk,rs);\n let streamInterval=streamVolumeInterval(ro,rd,maximum);\n let hasDisk=diskInterval.x>=0.0;let hasStream=streamInterval.x>=0.0;\n if(hasDisk&&hasStream){\n  let overlapBegin=max(diskInterval.x,streamInterval.x);\n  let overlapFinish=min(diskInterval.y,streamInterval.y);\n  if(overlapFinish>overlapBegin){\n   return integrateAccretionInterval(ro,rd,min(diskInterval.x,streamInterval.x),max(diskInterval.y,streamInterval.y),disk,rs,jitter);\n  }\n  var first=empty;var second=empty;\n  if(diskInterval.x<streamInterval.x){\n   first=integrateAccretionInterval(ro,rd,diskInterval.x,diskInterval.y,disk,rs,jitter);\n   second=integrateAccretionInterval(ro,rd,streamInterval.x,streamInterval.y,disk,rs,jitter);\n  }else{\n   first=integrateAccretionInterval(ro,rd,streamInterval.x,streamInterval.y,disk,rs,jitter);\n   second=integrateAccretionInterval(ro,rd,diskInterval.x,diskInterval.y,disk,rs,jitter);\n  }\n  return V(first.scatter+first.transmittance*second.scatter,first.transmittance*second.transmittance);\n }\n if(hasDisk){return integrateAccretionInterval(ro,rd,diskInterval.x,diskInterval.y,disk,rs,jitter);}\n if(hasStream){return integrateAccretionInterval(ro,rd,streamInterval.x,streamInterval.y,disk,rs,jitter);}\n return empty;\n}\n\nfn jetSample(point:vec3<f32>)->vec4<f32>{\n if(p.transferAxis.w<0.5){return vec4<f32>(0.0);}\n let hole=p.transferHole.xyz;let rs=p.transferHole.w;if(rs<=0.0){return vec4<f32>(0.0);}\n let axialHeight=abs(point.z-hole.z);let jetDirection=select(-1.0,1.0,point.z>=hole.z);\n let jetStart=rs*3.3;let jetLength=max(length(p.transferHole.xyz-p.transferDonor.xyz)*2.6,p.transferMeta.z*18.0);\n let jetU=(axialHeight-jetStart)/max(jetLength,1e-8);let jetWidth=rs*(0.22+0.006*max(axialHeight/rs-3.3,0.0));\n let jetRadius=length((point-hole).xy);let jetAngle=atan2(point.y-hole.y,point.x-hole.x);let jetRadial=jetRadius/max(jetWidth,1e-8);\n let jetSpine=exp(-0.5*pow(jetRadial/0.34,2.0));let jetSheath=exp(-0.5*pow((jetRadial-0.78)/0.25,2.0));\n let jetHelix=0.5+0.5*cos(jetAngle-axialHeight/max(rs,1e-8)*0.075+p.transferMeta.w);\n let tc=vec3<f32>(cos(jetAngle)*5.0+jetRadius/max(rs,1e-8)*0.10,sin(jetAngle)*5.0+jetRadius/max(rs,1e-8)*0.10,axialHeight/max(rs,1e-8)*0.022-p.transferMeta.w*0.6);\n var n0=0.5;var n1=0.5;\n if(p.lighting.w>0.15){n0=valueNoise3(tc,p.transferMeta.y+31.0);}\n if(p.lighting.w>0.72){n1=valueNoise3(tc*2.7,p.transferMeta.y+43.0);}\n let jetNoiseWeight=smoothstep(0.12,0.62,clamp(p.lighting.w,0.0,1.0));\n let turbulentKnots=clamp(0.58+0.86*(n0-0.5)+0.42*(n1-0.5)+0.20*jetHelix,0.25,1.55);\n let jetKnots=mix(1.0,turbulentKnots,jetNoiseWeight);\n let jetFade=smoothstep(0.0,0.012,jetU)*(1.0-smoothstep(0.97,1.0,jetU));\n let jetDensity=(jetSpine*0.62+jetSheath*0.38)*jetKnots*jetFade*p.transferAxis.w;\n let observerDirection=normalize(p.camera.xyz-point);let beta=0.86;let gamma=inverseSqrt(1.0-beta*beta);\n let mu=clamp(dot(vec3<f32>(0.0,0.0,jetDirection),observerDirection),-1.0,1.0);\n let doppler=1.0/max(gamma*(1.0-beta*mu),0.001);let beaming=clamp(pow(doppler,2.7),0.045,7.0);\n let color=mix(vec3<f32>(0.22,0.055,0.035),vec3<f32>(0.28,0.66,1.0),smoothstep(0.25,2.0,doppler));\n return vec4<f32>(color*jetDensity*0.22*beaming,jetDensity);\n}\n\nfn jetVolume(ro:vec3<f32>,rd:vec3<f32>,maximum:f32)->V{\n var radiance=vec3<f32>(0.0);var transmittance=vec3<f32>(1.0);\n if(p.transferAxis.w<0.5){return V(radiance,transmittance);}\n let hole=p.transferHole.xyz;let rs=p.transferHole.w;if(rs<=0.0){return V(radiance,transmittance);}\n let separation=length(p.transferHole.xyz-p.transferDonor.xyz);let jetLength=max(separation*2.6,p.transferMeta.z*18.0);\n let axialLimit=rs*3.3+jetLength;let maxWidth=rs*(0.22+0.006*max(axialLimit/rs-3.3,0.0));\n let radialLimit=maxWidth*1.75;let relative=ro-hole;let radialA=dot(rd.xy,rd.xy);let radialB=2.0*dot(relative.xy,rd.xy);\n let radialC=dot(relative.xy,relative.xy)-radialLimit*radialLimit;\n var radialNear=-1e30;var radialFar=1e30;\n if(radialA<1e-9){if(radialC>0.0){return V(radiance,transmittance);}}\n else{let disc=radialB*radialB-4.0*radialA*radialC;if(disc<=0.0){return V(radiance,transmittance);}let root=sqrt(disc);radialNear=(-radialB-root)/(2.0*radialA);radialFar=(-radialB+root)/(2.0*radialA);}\n var axialNear=-1e30;var axialFar=1e30;\n if(abs(rd.z)<1e-8){if(abs(relative.z)>axialLimit){return V(radiance,transmittance);}}\n else{let z0=(-axialLimit-relative.z)/rd.z;let z1=(axialLimit-relative.z)/rd.z;axialNear=min(z0,z1);axialFar=max(z0,z1);}\n let begin=max(max(radialNear,axialNear),0.0);let finish=min(min(radialFar,axialFar),maximum);\n if(finish<=begin){return V(radiance,transmittance);}\n let quality=clamp(p.lighting.w,0.0,1.0);let steps=u32(mix(48.0,96.0,quality));let ds=(finish-begin)/f32(steps);\n for(var i=0u;i<96u;i=i+1u){\n  if(i>=steps){break;}\n  let jitter=hash3(rd*vec3<f32>(211.7,97.3,163.1)+vec3<f32>(f32(i)*23.0,f32(p.frame)*41.0,f32(i)*7.0),p.transferMeta.y+17.9);\n  let point=ro+rd*(begin+(f32(i)+0.16+0.68*jitter)*ds);let sample=jetSample(point);\n  let width=max(rs*(0.22+0.006*max(abs(point.z-hole.z)/rs-3.3,0.0)),rs*0.08);let pathUnits=ds/width;\n  radiance+=transmittance*sample.rgb*pathUnits*0.72;// A relativistic jet is optically thin here; density controls emissivity,\n  // not a thick absorbing cylinder that blacks out the background.\n  // Optically thin jet emission leaves background transmittance unchanged.\n  if(transmittance.r<0.01&&transmittance.g<0.01&&transmittance.b<0.01){break;}\n }\n return V(radiance,transmittance);\n}\nfn massTransferVolume(ro:vec3<f32>,rd:vec3<f32>,maximum:f32)->V{\n var radiance=vec3<f32>(0.0);var transmittance=vec3<f32>(1.0);\n if(p.transferAxis.w<0.5||p.transferControl1.w<0.01){return V(radiance,transmittance);}\n let interval=streamVolumeInterval(ro,rd,maximum);\n if(interval.x<0.0){return V(radiance,transmittance);}\n let quality=clamp(p.lighting.w,0.0,1.0);\n let coarseStep=(interval.y-interval.x)/192.0;\n let maxSteps=u32(mix(128.0,256.0,quality));\n var t=interval.x;\n for(var i=0u;i<256u;i=i+1u){\n  if(i>=maxSteps||t>=interval.y){break;}\n  let probe=ro+rd*(t+min(coarseStep*0.5,interval.y-t));\n  let probeSample=transferSample(probe);\n  let ds=min(interval.y-t,min(coarseStep,max(probeSample.streamWidth*mix(0.70,0.50,quality),p.transferHole.w*0.003)));\n  let jitter=hash3(rd*vec3<f32>(173.3,91.7,251.9)+vec3<f32>(f32(i)*19.0,f32(p.frame)*37.0,f32(i)*13.0),61.73);\n  let point=ro+rd*(t+(0.18+0.64*jitter)*ds);let sample=transferSample(point);\n  let streamDistance=ds/max(sample.streamWidth,p.transferHole.w*0.002);\n  radiance+=transmittance*sample.streamEmission*streamDistance;\n  transmittance*=exp(-sample.streamDensity*streamDistance*0.22);\n  t+=ds;\n  if(transmittance.r<0.008&&transmittance.g<0.008&&transmittance.b<0.008){break;}\n }\n return V(radiance,transmittance);\n}\nfn weakFieldLensRay(ro:vec3<f32>,rd:vec3<f32>,center:vec3<f32>,rs:f32,lensRadius:f32,impactVector:vec3<f32>,impactParameter:f32,entryDistance:f32,exitDistance:f32)->L{\n let entryPoint=ro+rd*entryDistance;\n let entryOffset=entryPoint-center;\n let b=max(impactParameter/rs,1e-5);\n let outer=lensRadius/rs;\n let z0=dot(entryOffset,rd)/rs;\n let r0=max(length(entryOffset)/rs,1e-5);\n let z1=sqrt(max(outer*outer-b*b,0.0));\n let fullAlpha=2.0/b+(15.0*3.14159265359/16.0)/(b*b)+(16.0/3.0)/(b*b*b);\n let finiteFraction=clamp(0.5*(z1/outer-z0/r0),0.0,1.0);\n let alpha=fullAlpha*finiteFraction;\n let towardCenter=impactVector/max(impactParameter,1e-8);\n let direction=normalize(rd-towardCenter*sin(min(alpha,0.30)));\n // First-order weak-field trajectory displacement, with the higher-order\n // Schwarzschild deflection correction applied consistently to its endpoint.\n let shiftAlong=outer-z1*z0/r0-b*b/r0;\n let correction=fullAlpha/(2.0/b);\n let displacement=-impactVector*((rs*rs)/(impactParameter*impactParameter))*shiftAlong*correction;\n let straightExit=ro+rd*exitDistance;\n let displacedExit=straightExit+displacement;\n let origin=center+normalize(displacedExit-center)*lensRadius;\n var scatter=vec3<f32>(0.0);\n var transmittance=vec3<f32>(1.0);\n let segmentLength=max(exitDistance-entryDistance,0.0);\n\n if(p.lighting.z>0.5&&p.count>1u&&spheres[1].material.x>14.5&&spheres[1].material.x<15.5){\n  let jitter=hash3(rd*vec3<f32>(113.7,47.1,81.3)+entryPoint*0.0001,p.transferMeta.y+71.9);\n  let gas=accretionVolume(entryPoint,rd,segmentLength,spheres[1],rs,jitter);\n  scatter+=gas.scatter;\n  transmittance*=gas.transmittance;\n }\n let jet=jetVolume(entryPoint,rd,segmentLength);\n scatter+=transmittance*jet.scatter;\n transmittance*=jet.transmittance;\n return L(origin,direction,entryDistance,scatter,transmittance);\n}\nfn schwarzschildGeodesicDerivative(state:vec3<f32>,impact:f32,gravityBlend:f32)->vec3<f32>{\n let radius=max(state.x,1.000001);\n let radius2=radius*radius;\n let flatCurvature=impact*impact/(radius2*radius);\n let schwarzschildCorrection=1.5*impact*impact/(radius2*radius2);\n let radialAcceleration=flatCurvature-gravityBlend*schwarzschildCorrection;\n return vec3<f32>(state.y,radialAcceleration,impact/radius2);\n}\nfn schwarzschildRadialPotential(radius:f32,impact:f32,gravityBlend:f32)->f32{\n let r=max(radius,1.000001);\n return 1.0-impact*impact*(r-gravityBlend)/(r*r*r);\n}\nfn schwarzschildTurningRadius(impact:f32,upperRadius:f32,gravityBlend:f32)->f32{\n var lower=1.5*gravityBlend;var upper=max(upperRadius,lower+0.0001);\n for(var i=0u;i<48u;i=i+1u){\n  let middle=(lower+upper)*0.5;\n  if(schwarzschildRadialPotential(middle,impact,gravityBlend)>0.0){upper=middle;}else{lower=middle;}\n }\n return (lower+upper)*0.5;\n}\nfn schwarzschildTurningAngle(impact:f32,outerRadius:f32,turnRadius:f32,gravityBlend:f32)->f32{\n let uMax=sqrt(max(outerRadius-turnRadius,0.0));\n if(uMax<=1e-7){return 0.0;}\n let derivative=impact*impact*(2.0*turnRadius-3.0*gravityBlend)/(turnRadius*turnRadius*turnRadius*turnRadius);\n let startValue=2.0*impact/(turnRadius*turnRadius*sqrt(max(derivative,1e-10)));\n let endValue=2.0*uMax*impact/(outerRadius*outerRadius*sqrt(max(schwarzschildRadialPotential(outerRadius,impact,gravityBlend),1e-10)));\n let du=uMax/64.0;\n var sum=startValue+endValue;\n for(var i=1u;i<64u;i=i+1u){\n  let u=du*f32(i);let radius=turnRadius+u*u;\n  let value=2.0*u*impact/(radius*radius*sqrt(max(schwarzschildRadialPotential(radius,impact,gravityBlend),1e-10)));\n  sum+=select(4.0,2.0,i%2u==0u)*value;\n }\n return sum*du/3.0;\n}\nfn lensRayIsolatedLegacy(ro:vec3<f32>,rd:vec3<f32>)->L{\n var result=L(ro,rd,-1.0,vec3<f32>(0.0),vec3<f32>(1.0));\n if(p.lighting.y<0.5){return result;}\n var center=vec3<f32>(0.0);var rs=0.0;\n for(var i=0u;i<p.count;i=i+1u){\n  let body=spheres[i];\n  if(body.material.x>13.5&&body.material.x<14.5){center=body.cr.xyz;rs=body.cr.w;break;}\n }\n if(rs<=0.0){return result;}\n let lensRadius=rs*1200.0;\n let cameraOffset=ro-center;\n let rayNorm=max(dot(rd,rd),1e-16);\n let closestAlong=dot(cameraOffset,rd)/rayNorm;\n let impactVector=cross(rd,cross(cameraOffset,rd))/rayNorm;\n let impactParameter=length(impactVector);\n if(impactParameter>rs*1050.0||(closestAlong>=0.0&&impactParameter>rs*4.0)){return result;}\n let bounds=roots(ro,rd,center,lensRadius);\n if(bounds.y<=0.0){return result;}\n let entryDistance=max(bounds.x,0.0);\n let impactRs=impactParameter/max(rs,1e-8);\n // Far from the photon sphere, use a matched weak-field trajectory. Its exit\n // point is projected onto the same 1200 Rs boundary as the geodesic solver,\n // so the approximation does not introduce a visible spherical handoff.\n if(impactRs>80.0){\n  return weakFieldLensRay(ro,rd,center,rs,lensRadius,impactVector,impactParameter,entryDistance,bounds.y);\n }\n result.startDistance=entryDistance;\n let entryPoint=ro+rd*entryDistance;\n let entryRadial=normalize(entryPoint-center);\n let radialSpeed=clamp(dot(rd,entryRadial),-1.0,1.0);\n let transverse=rd-entryRadial*radialSpeed;\n let transverseLength=length(transverse);\n var entryTangent=vec3<f32>(0.0,1.0,0.0);\n if(transverseLength>1e-7){\n  entryTangent=transverse/transverseLength;\n }else{\n  let fallback=select(vec3<f32>(0.0,0.0,1.0),vec3<f32>(0.0,1.0,0.0),abs(entryRadial.z)>0.9);\n  entryTangent=normalize(cross(fallback,entryRadial));\n }\n let radius0=max(length(entryPoint-center)/rs,1.0001);\n let gravityBlend=1.0;\n let metric0=max(1.0-gravityBlend/radius0,1e-5);\n let impact=radius0*transverseLength/sqrt(metric0);\n var state=vec3<f32>(radius0,radialSpeed,0.0);\n let quality=clamp(p.lighting.w,0.0,1.0);\n let stepBudget=u32(mix(900.0,1800.0,quality));\n var escaped=false;var captured=false;\n for(var step=0u;step<1800u;step=step+1u){\n  if(step>=stepBudget){break;}\n  let radius=max(state.x,1.0001);\n  let metric=max(1.0-gravityBlend/radius,1e-5);\n  let phi=state.z;\n  let radial=entryRadial*cos(phi)+entryTangent*sin(phi);\n  let tangent=-entryRadial*sin(phi)+entryTangent*cos(phi);\n  let tangentialSpeed=impact*sqrt(metric)/radius;\n  let localDirection=normalize(radial*state.y+tangent*tangentialSpeed);\n  let position=center+radial*(radius*rs);\n  if(radius<=1.0002){captured=true;break;}\n  var ds=clamp(radius*mix(0.045,0.018,quality),mix(0.05,0.015,quality),mix(38.0,16.0,quality));\n  let disk=spheres[1];\n  if(p.count>1u&&disk.material.x>14.5&&disk.material.x<15.5){\n   let diskRelative=position-disk.cr.xyz;\n   let diskRadius=length(diskRelative.xy);\n   if(diskRadius>disk.cr.w-rs*1.5&&diskRadius<disk.albedo.w+rs*1.5){\n    let height=diskScaleHeight(max(diskRadius,disk.cr.w),disk.cr.w,disk.albedo.w,rs);\n    let diskStep=height*mix(0.72,0.34,quality)*sqrt(metric)/(rs*max(abs(localDirection.z),0.055));\n    if(abs(diskRelative.z)<height*3.4+rs*ds/sqrt(metric)){\n     ds=min(ds,max(diskStep,mix(0.025,0.008,quality)));\n    }\n    ds=min(ds,mix(0.8,0.25,quality));\n   }\n  }\n  var streamInBounds=false;\n  if(p.transferAxis.w>0.5){\n   let axis=normalize(p.transferHole.xyz-p.transferDonor.xyz);\n   let offset=position-p.transferDonor.xyz;\n   let along=dot(offset,axis);let perpendicular=length(offset-axis*along);\n   let axialRange=streamEnvelopeAxialRange();\n   let bound=streamEnvelopeRadius();\n   if(along>axialRange.x&&along<axialRange.y&&perpendicular<bound){\n    let preDerivative=schwarzschildGeodesicDerivative(state,impact,gravityBlend);\n    let preState=state+preDerivative*(ds*0.5);\n    let preRadius=max(preState.x,1.0001);\n    let prePhi=preState.z;\n    let preRadial=entryRadial*cos(prePhi)+entryTangent*sin(prePhi);\n    let prePoint=center+preRadial*(preRadius*rs);\n    let preSample=transferSample(prePoint);\n    let preMetric=max(1.0-1.0/preRadius,1e-5);\n    let affineScale=sqrt(preMetric)/rs;\n    let minimumStep=mix(0.025,0.007,quality);\n    ds=min(ds,max(preSample.streamWidth*0.46*affineScale,minimumStep));\n    streamInBounds=true;\n   }\n  }\n  let sampleJitter=hash3(rd*vec3<f32>(113.1,271.9,157.7)+vec3<f32>(f32(step)*17.0,f32(p.frame)*31.0,f32(step)*7.0),37.17);\n  let k1=schwarzschildGeodesicDerivative(state,impact,gravityBlend);\n  let k2=schwarzschildGeodesicDerivative(state+k1*(ds*0.5),impact,gravityBlend);\n  let k3=schwarzschildGeodesicDerivative(state+k2*(ds*0.5),impact,gravityBlend);\n  let k4=schwarzschildGeodesicDerivative(state+k3*ds,impact,gravityBlend);\n  let sampleState=state+k2*(ds*(0.32+0.36*sampleJitter));\n  let sampleRadius=max(sampleState.x,1.0001);\n  let sampleMetric=max(1.0-gravityBlend/sampleRadius,1e-5);\n  let samplePhi=sampleState.z;\n  let sampleRadial=entryRadial*cos(samplePhi)+entryTangent*sin(samplePhi);\n  let sampleTangent=-entryRadial*sin(samplePhi)+entryTangent*cos(samplePhi);\n  let sampleDirection=normalize(sampleRadial*sampleState.y+sampleTangent*(impact*sqrt(sampleMetric)/sampleRadius));\n  let samplePoint=center+sampleRadial*(sampleRadius*rs);\n  let pathLength=rs*ds/sqrt(sampleMetric);\n  if(p.lighting.z>0.5&&p.count>1u&&disk.material.x>14.5&&disk.material.x<15.5){\n   let gas=accretionSample(samplePoint,sampleDirection,disk,rs);\n   let diskDistance=pathLength/max(gas.diskHeight,rs*0.004);\n   let streamDistance=pathLength/max(gas.streamWidth,p.transferDonor.w*0.02);\n   result.scatter+=result.transmittance*(gas.diskEmission*diskDistance*0.68+gas.streamEmission*streamDistance);\n   result.transmittance*=exp(-(diskOpacity(gas.diskDensity)*diskDistance*0.18+gas.streamDensity*streamDistance*0.22));\n  }else if(p.transferAxis.w>0.5&&streamInBounds){\n   let gas=transferSample(samplePoint);\n   let streamDistance=pathLength/max(gas.streamWidth,p.transferDonor.w*0.02);\n   result.scatter+=result.transmittance*gas.streamEmission*streamDistance;\n   result.transmittance*=exp(-gas.streamDensity*streamDistance*0.22);\n  }\n  if(p.transferAxis.w>0.5&&streamInBounds){\n   let gas=transferSample(samplePoint);\n   let jetDistance=pathLength/max(gas.jetWidth,p.transferHole.w*0.08);\n   result.scatter+=result.transmittance*gas.jetEmission*jetDistance;\n   result.transmittance*=exp(-gas.jetDensity*jetDistance*0.28);\n  }\n  let nextState=state+(k1+2.0*k2+2.0*k3+k4)*(ds/6.0);\n  if(p.lighting.z<0.5&&p.count>1u&&disk.material.x>14.5&&disk.material.x<15.5){\n   let crossing=diskSurfaceCrossing(center,rs,entryRadial,entryTangent,state,nextState,disk);\n   if(crossing.w>0.5){\n    let surface=diskSample(crossing.xyz,localDirection,disk,rs);\n    let opacity=diskOpacity(surface.density);\n    result.scatter+=result.transmittance*surface.emission*opacity;\n    result.transmittance*=1.0-opacity;\n   }\n  }\n  if(nextState.x<=1.0001){\n   let fraction=clamp((radius-1.0001)/max(radius-nextState.x,1e-8),0.0,1.0);\n   let clipped=mix(state,nextState,fraction);\n   state=vec3<f32>(1.0001,clipped.y,clipped.z);\n   captured=true;break;\n  }\n  if(nextState.x>=1200.0&&nextState.y>0.0){\n   let fraction=clamp((1200.0-radius)/max(nextState.x-radius,1e-8),0.0,1.0);\n   let clipped=mix(state,nextState,fraction);\n   state=vec3<f32>(1200.0,clipped.y,clipped.z);\n   escaped=true;break;\n  }\n  state=nextState;\n }\n // If a just-supercritical ray exhausted the main budget while still\n // incoming, continue from its analytically located turning point rather than\n // sending an inbound tangent on to the black-hole hit test.\n if(!escaped&&!captured){\n  let criticalImpact=2.59807621135*gravityBlend;\n  if(impact<=criticalImpact){captured=true;}\n  else{\n   if(state.y<0.0){\n    let turn=schwarzschildTurningRadius(impact,state.x,gravityBlend);\n    let turnPhi=state.z+schwarzschildTurningAngle(impact,state.x,turn,gravityBlend);\n    let epsilon=max(turn*1e-5,1e-5);\n    let startRadius=turn+epsilon;\n    let startSpeed=sqrt(max(schwarzschildRadialPotential(startRadius,impact,gravityBlend),1e-9));\n    state=vec3<f32>(startRadius,startSpeed,turnPhi);\n   }\n   for(var extra=0u;extra<2048u;extra=extra+1u){\n    let radius=max(state.x,1.0001);\n    if(radius<=1.0002){captured=true;break;}\n    if(radius>=1200.0&&state.y>0.0){escaped=true;break;}\n    let ds=min(0.035,max(0.008,radius*0.012));\n    let k1=schwarzschildGeodesicDerivative(state,impact,gravityBlend);\n    let k2=schwarzschildGeodesicDerivative(state+k1*(ds*0.5),impact,gravityBlend);\n    let k3=schwarzschildGeodesicDerivative(state+k2*(ds*0.5),impact,gravityBlend);\n    let k4=schwarzschildGeodesicDerivative(state+k3*ds,impact,gravityBlend);\n    let nextState=state+(k1+2.0*k2+2.0*k3+k4)*(ds/6.0);\n    if(nextState.x<=1.0001){captured=true;state=vec3<f32>(1.0001,nextState.y,nextState.z);break;}\n    if(nextState.x>=1200.0&&nextState.y>0.0){escaped=true;state=vec3<f32>(1200.0,nextState.y,nextState.z);break;}\n    state=nextState;\n   }\n   if(!escaped&&!captured){\n    captured=state.x<1.5002*gravityBlend||impact<=criticalImpact+0.00001;\n    if(!captured&&state.y>0.0){escaped=true;}\n    if(!captured&&state.y<=0.0){captured=true;}\n   }\n  }\n }\n if(captured){\n  let capturedRadial=entryRadial*cos(state.z)+entryTangent*sin(state.z);\n  result.origin=center+capturedRadial*(rs*1.0001);\n  result.direction=-capturedRadial;\n  return result;\n }\n let finalRadius=max(state.x,1.0001);let finalMetric=max(1.0-1.0/finalRadius,1e-5);\n let finalRadial=entryRadial*cos(state.z)+entryTangent*sin(state.z);\n let finalTangent=-entryRadial*sin(state.z)+entryTangent*cos(state.z);\n result.origin=center+finalRadial*(finalRadius*rs);\n result.direction=normalize(finalRadial*state.y+finalTangent*(impact*sqrt(finalMetric)/finalRadius));\n return result;\n}\nfn lensRay(ro:vec3<f32>,rd:vec3<f32>)->L{\n if(p.transferAxis.w<0.5){return lensRayIsolatedLegacy(ro,rd);}\n var result=L(ro,rd,-1.0,vec3<f32>(0.0),vec3<f32>(1.0));\n if(p.lighting.y<0.5){return result;}\n var center=vec3<f32>(0.0);var rs=0.0;\n for(var i=0u;i<p.count;i=i+1u){\n  let body=spheres[i];\n  if(body.material.x>13.5&&body.material.x<14.5){center=body.cr.xyz;rs=body.cr.w;break;}\n }\n if(rs<=0.0){return result;}\n let lensRadius=rs*1200.0;\n let cameraOffset=ro-center;\n let rayNorm=max(dot(rd,rd),1e-16);\n let closestAlong=dot(cameraOffset,rd)/rayNorm;\n // Cross-product projection reduces cancellation for distant observers.\n let impactVector=cross(rd,cross(cameraOffset,rd))/rayNorm;\n let impactParameter=length(impactVector);\n let impactRs=impactParameter/max(rs,1e-8);\n // Use one Schwarzschild geodesic solution throughout the complete lensing\n // domain. The former 12 Rs camera cutoff and 8-18 Rs thin-lens handoff\n // introduced a discontinuity in the sky-ray mapping around the hole.\n if(impactParameter>lensRadius){return result;}\n let bounds=roots(ro,rd,center,lensRadius);\n if(bounds.y<=0.0){return result;}\n let entryDistance=max(bounds.x,0.0);\n result.startDistance=entryDistance;\n let entryPoint=ro+rd*entryDistance;\n let entryRadial=normalize(entryPoint-center);\n let radialSpeed=clamp(dot(rd,entryRadial),-1.0,1.0);\n let transverse=rd-entryRadial*radialSpeed;\n let transverseLength=length(transverse);\n var entryTangent=vec3<f32>(0.0,1.0,0.0);\n if(transverseLength>1e-7){\n  entryTangent=transverse/transverseLength;\n }else{\n  let fallback=select(vec3<f32>(0.0,0.0,1.0),vec3<f32>(0.0,1.0,0.0),abs(entryRadial.z)>0.9);\n  entryTangent=normalize(cross(fallback,entryRadial));\n }\n let radius0=max(length(entryPoint-center)/rs,1.0001);\n let gravityBlend=1.0;\n let metric0=max(1.0-gravityBlend/radius0,1e-5);\n let impact=radius0*transverseLength/sqrt(metric0);\n var state=vec3<f32>(radius0,radialSpeed,0.0);\n let quality=clamp(p.lighting.w,0.0,1.0);\n let feeding=p.transferAxis.w>0.5;\n var streamAxis=vec3<f32>(1.0,0.0,0.0);\n var streamAxialRange=vec2<f32>(-1e30,1e30);\n var streamRadialBound=0.0;\n if(feeding&&p.transferControl1.w>0.01){\n  streamAxis=normalize(p.transferHole.xyz-p.transferDonor.xyz);\n  streamAxialRange=streamEnvelopeAxialRange();\n  streamRadialBound=streamEnvelopeRadius();\n }\n let criticalImpact=2.59807621135*gravityBlend;\n // Rays close to the critical impact parameter orbit near the photon sphere\n // and accumulate much more bending per unit path length. Spend samples there.\n let strongWarp=1.0-smoothstep(0.12,0.9,max(impact-criticalImpact,0.0));\n let baseBudget=mix(144.0,208.0,quality);\n let stepBudget=u32(clamp(baseBudget+strongWarp*mix(128.0,224.0,quality),baseBudget,448.0));\n var escaped=false;var captured=false;\n for(var step=0u;step<448u;step=step+1u){\n  if(step>=stepBudget){break;}\n  let radius=max(state.x,1.0001);\n  let metric=max(1.0-gravityBlend/radius,1e-5);\n  let phi=state.z;\n  let radial=entryRadial*cos(phi)+entryTangent*sin(phi);\n  let tangent=-entryRadial*sin(phi)+entryTangent*cos(phi);\n  let tangentialSpeed=impact*sqrt(metric)/radius;\n  let localDirection=normalize(radial*state.y+tangent*tangentialSpeed);\n  let position=center+radial*(radius*rs);\n  let disk=spheres[1];\n  if(radius<=1.0002){captured=true;break;}\n  // Captured rays no longer need to integrate once they are inside the disk's\n  // inner edge: there is no disk gas left to illuminate on the way to horizon.\n  if(feeding&&impact<=criticalImpact&&state.y<0.0&&p.count>1u&&disk.material.x>14.5&&disk.material.x<15.5&&radius<=max(disk.cr.w/rs,1.0002)){captured=true;break;}\n  var ds=clamp(radius*mix(0.15,0.045,quality),mix(0.05,0.015,quality),mix(38.0,16.0,quality));\n  let angularStep=0.045*radius*radius/max(impact,1e-5);\n  let horizonStep=0.12*max(radius-1.0,0.001)/max(abs(state.y),0.05);\n  ds=min(ds,min(angularStep,horizonStep));\n  if(p.count>1u&&disk.material.x>14.5&&disk.material.x<15.5){\n   let diskRelative=position-disk.cr.xyz;\n   let diskRadius=length(diskRelative.xy);\n   if(diskRadius>disk.cr.w-rs*1.5&&diskRadius<disk.albedo.w+rs*1.5){\n    let height=diskScaleHeight(max(diskRadius,disk.cr.w),disk.cr.w,disk.albedo.w,rs);\n    let diskStep=height*mix(0.72,0.34,quality)*sqrt(metric)/(rs*max(abs(localDirection.z),0.055));\n    if(abs(diskRelative.z)<height*3.4+rs*ds/sqrt(metric)){\n     ds=min(ds,max(diskStep,mix(0.025,0.008,quality)));\n    }\n    ds=min(ds,mix(0.8,0.25,quality));\n   }\n  }\n  var streamInBounds=false;\n  if(p.transferControl1.w>0.01){\n   let offset=position-p.transferDonor.xyz;\n   let along=dot(offset,streamAxis);let perpendicular=length(offset-streamAxis*along);\n   if(along>streamAxialRange.x&&along<streamAxialRange.y&&perpendicular<streamRadialBound){\n    let streamWidthEstimate=max(p.transferMeta.z*0.012,p.transferHole.w*0.016);\n    let minimumStep=mix(0.025,0.007,quality);\n    ds=min(ds,max(streamWidthEstimate*0.46*sqrt(metric)/rs,minimumStep));\n    streamInBounds=true;\n   }\n  }\n  let sampleJitter=hash3(rd*vec3<f32>(113.1,271.9,157.7)+vec3<f32>(f32(step)*17.0,f32(p.frame)*31.0,f32(step)*7.0),37.17);\n  let k1=schwarzschildGeodesicDerivative(state,impact,gravityBlend);\n  let k2=schwarzschildGeodesicDerivative(state+k1*(ds*0.5),impact,gravityBlend);\n  let k3=schwarzschildGeodesicDerivative(state+k2*(ds*0.5),impact,gravityBlend);\n  let k4=schwarzschildGeodesicDerivative(state+k3*ds,impact,gravityBlend);\n  let sampleState=state+k2*(ds*(0.32+0.36*sampleJitter));\n  let sampleRadius=max(sampleState.x,1.0001);\n  let sampleMetric=max(1.0-gravityBlend/sampleRadius,1e-5);\n  let samplePhi=sampleState.z;\n  let sampleRadial=entryRadial*cos(samplePhi)+entryTangent*sin(samplePhi);\n  let sampleTangent=-entryRadial*sin(samplePhi)+entryTangent*cos(samplePhi);\n  let sampleDirection=normalize(sampleRadial*sampleState.y+sampleTangent*(impact*sqrt(sampleMetric)/sampleRadius));\n  let samplePoint=center+sampleRadial*(sampleRadius*rs);\n  let pathLength=rs*ds/sqrt(sampleMetric);\n  let diskRelativeSample=samplePoint-disk.cr.xyz;\n  let sampleDiskRadius=length(diskRelativeSample.xy);\n  let sampleDiskHeight=diskScaleHeight(max(sampleDiskRadius,disk.cr.w),disk.cr.w,disk.albedo.w,rs);\n  let diskInBounds=p.count>1u&&disk.material.x>14.5&&disk.material.x<15.5&&sampleDiskRadius>=disk.cr.w-rs*1.5&&sampleDiskRadius<=disk.albedo.w+rs*1.5&&abs(diskRelativeSample.z)<=sampleDiskHeight*3.4;\n  if(p.lighting.z>0.5&&(diskInBounds||streamInBounds)){\n   let gas=accretionSample(samplePoint,sampleDirection,disk,rs);\n   let diskDistance=pathLength/max(gas.diskHeight,rs*0.004);\n   let streamDistance=pathLength/max(gas.streamWidth,p.transferDonor.w*0.02);\n   result.scatter+=result.transmittance*(gas.diskEmission*diskDistance*0.68+gas.streamEmission*streamDistance);\n   result.transmittance*=exp(-(diskOpacity(gas.diskDensity)*diskDistance*0.18+gas.streamDensity*streamDistance*0.22));\n  }else if(p.lighting.z>0.5&&p.transferControl1.w>0.01&&streamInBounds){\n   let gas=transferSample(samplePoint);\n   let streamDistance=pathLength/max(gas.streamWidth,p.transferDonor.w*0.02);\n   result.scatter+=result.transmittance*gas.streamEmission*streamDistance;\n   result.transmittance*=exp(-gas.streamDensity*streamDistance*0.22);\n  }\n  if(p.transferAxis.w>0.5){\n   let jetAxial=abs(samplePoint.z-p.transferHole.z);\n   let jetLength=max(length(p.transferHole.xyz-p.transferDonor.xyz)*2.6,p.transferMeta.z*18.0);\n   let jetWidth=p.transferHole.w*(0.22+0.006*max(jetAxial/max(p.transferHole.w,1e-8)-3.3,0.0));\n   let jetRadius=length((samplePoint-p.transferHole.xyz).xy);\n   if(jetAxial>p.transferHole.w*3.3&&jetAxial<p.transferHole.w*3.3+jetLength&&jetRadius<jetWidth*1.75){\n    let jet=jetSample(samplePoint);\n    let jetDistance=pathLength/max(jetWidth,p.transferHole.w*0.08);\n    result.scatter+=result.transmittance*jet.rgb*jetDistance;\n   }\n  }\n  let nextState=state+(k1+2.0*k2+2.0*k3+k4)*(ds/6.0);\n  if(p.lighting.z<0.5&&p.count>1u&&disk.material.x>14.5&&disk.material.x<15.5){\n   let crossing=diskSurfaceCrossing(center,rs,entryRadial,entryTangent,state,nextState,disk);\n   if(crossing.w>0.5){\n    let surface=diskSample(crossing.xyz,localDirection,disk,rs);\n    let opacity=diskOpacity(surface.density);\n    result.scatter+=result.transmittance*surface.emission*opacity;\n    result.transmittance*=1.0-opacity;\n   }\n  }\n  if(nextState.x<=1.0001){\n   let fraction=clamp((radius-1.0001)/max(radius-nextState.x,1e-8),0.0,1.0);\n   let clipped=mix(state,nextState,fraction);\n   state=vec3<f32>(1.0001,clipped.y,clipped.z);\n   captured=true;break;\n  }\n  if(nextState.x>=1200.0&&nextState.y>0.0){\n   let fraction=clamp((1200.0-radius)/max(nextState.x-radius,1e-8),0.0,1.0);\n   let clipped=mix(state,nextState,fraction);\n   state=vec3<f32>(1200.0,clipped.y,clipped.z);\n   escaped=true;break;\n  }\n  state=nextState;\n }\n // If a just-supercritical ray exhausted the main budget while still\n // incoming, continue from its analytically located turning point rather than\n // sending an inbound tangent on to the black-hole hit test.\n if(!escaped&&!captured){\n  let criticalImpact=2.59807621135*gravityBlend;\n  if(impact<=criticalImpact){captured=true;}\n  else{\n   if(state.y<0.0){\n    let turn=schwarzschildTurningRadius(impact,state.x,gravityBlend);\n    let turnPhi=state.z+schwarzschildTurningAngle(impact,state.x,turn,gravityBlend);\n    let epsilon=max(turn*1e-5,1e-5);\n    let startRadius=turn+epsilon;\n    let startSpeed=sqrt(max(schwarzschildRadialPotential(startRadius,impact,gravityBlend),1e-9));\n    state=vec3<f32>(startRadius,startSpeed,turnPhi);\n   }\n   let extraBudget=u32(select(1024.0,mix(192.0,512.0,strongWarp),feeding));\n   for(var extra=0u;extra<1024u;extra=extra+1u){\n    if(extra>=extraBudget){break;}\n    let radius=max(state.x,1.0001);\n    if(radius<=1.0002){captured=true;break;}\n    if(radius>=1200.0&&state.y>0.0){escaped=true;break;}\n    // The old 0.035 cap meant an outbound fallback could only travel ~36 Rs\n    // before exhausting 1024 steps, so rays terminated inside the 1200 Rs\n    // lens domain and produced a sharp artificial boundary. Grow the step\n    // with radius and allow it to reach the actual domain exit.\n    var ds=clamp(radius*0.06,0.008,48.0);\n    let angularStep=0.045*radius*radius/max(impact,1e-5);\n    let horizonStep=0.12*max(radius-1.0,0.001)/max(abs(state.y),0.05);\n    ds=min(ds,min(angularStep,horizonStep));\n    let k1=schwarzschildGeodesicDerivative(state,impact,gravityBlend);\n    let k2=schwarzschildGeodesicDerivative(state+k1*(ds*0.5),impact,gravityBlend);\n    let k3=schwarzschildGeodesicDerivative(state+k2*(ds*0.5),impact,gravityBlend);\n    let k4=schwarzschildGeodesicDerivative(state+k3*ds,impact,gravityBlend);\n    // Continue radiative transfer during the fallback leg too. Previously the\n    // geometry resumed after the turn but the gas/jet integration silently\n    // stopped, leaving dark gaps exactly where strongly bent rays re-crossed\n    // the disk and outflow.\n    let sampleState=state+k2*(ds*0.5);\n    let sampleRadius=max(sampleState.x,1.0001);\n    let sampleMetric=max(1.0-1.0/sampleRadius,1e-5);\n    let samplePhi=sampleState.z;\n    let sampleRadial=entryRadial*cos(samplePhi)+entryTangent*sin(samplePhi);\n    let sampleTangent=-entryRadial*sin(samplePhi)+entryTangent*cos(samplePhi);\n    let sampleDirection=normalize(sampleRadial*sampleState.y+sampleTangent*(impact*sqrt(sampleMetric)/sampleRadius));\n    let samplePoint=center+sampleRadial*(sampleRadius*rs);\n    let pathLength=rs*ds/sqrt(sampleMetric);\n    if(p.lighting.z>0.5&&p.count>1u){\n     let disk=spheres[1];\n     if(disk.material.x>14.5&&disk.material.x<15.5){\n      let diskRelative=samplePoint-disk.cr.xyz;\n      let diskRadius=length(diskRelative.xy);\n      let diskHeight=diskScaleHeight(max(diskRadius,disk.cr.w),disk.cr.w,disk.albedo.w,rs);\n      let diskInBounds=diskRadius>=disk.cr.w-rs*1.5&&diskRadius<=disk.albedo.w+rs*1.5&&abs(diskRelative.z)<=diskHeight*3.4;\n      let streamInBounds=streamBroadPhaseContains(samplePoint);\n      if(diskInBounds||streamInBounds){\n       let gas=accretionSample(samplePoint,sampleDirection,disk,rs);\n       let diskDistance=pathLength/max(gas.diskHeight,rs*0.004);\n       let streamDistance=pathLength/max(gas.streamWidth,p.transferDonor.w*0.02);\n       result.scatter+=result.transmittance*(gas.diskEmission*diskDistance*0.68+gas.streamEmission*streamDistance);\n       result.transmittance*=exp(-(diskOpacity(gas.diskDensity)*diskDistance*0.18+gas.streamDensity*streamDistance*0.22));\n      }\n     }\n    }\n    if(feeding){\n     let jetAxial=abs(samplePoint.z-center.z);\n     let jetLength=max(length(p.transferHole.xyz-p.transferDonor.xyz)*2.6,p.transferMeta.z*18.0);\n     let jetWidth=rs*(0.22+0.006*max(jetAxial/max(rs,1e-8)-3.3,0.0));\n     let jetRadius=length((samplePoint-center).xy);\n     if(jetAxial>rs*3.3&&jetAxial<rs*3.3+jetLength&&jetRadius<jetWidth*1.75){\n      let jet=jetSample(samplePoint);\n      let jetDistance=pathLength/max(jetWidth,rs*0.08);\n      result.scatter+=result.transmittance*jet.rgb*jetDistance;\n     }\n    }\n    let nextState=state+(k1+2.0*k2+2.0*k3+k4)*(ds/6.0);\n    if(nextState.x<=1.0001){captured=true;state=vec3<f32>(1.0001,nextState.y,nextState.z);break;}\n    if(nextState.x>=1200.0&&nextState.y>0.0){escaped=true;state=vec3<f32>(1200.0,nextState.y,nextState.z);break;}\n    state=nextState;\n   }\n   if(!escaped&&!captured){\n    captured=impact<=criticalImpact+0.00001;\n    if(!captured){\n     // Finish the outbound leg analytically at the strong-field boundary\n     // if the fallback sample budget is exhausted. This keeps the exit ray\n     // continuous instead of leaving it stranded inside the lens region.\n     let turn=schwarzschildTurningRadius(impact,max(state.x,1.5001),gravityBlend);\n     let turnSegment=schwarzschildTurningAngle(impact,state.x,turn,gravityBlend);\n     let turnPhi=select(state.z+turnSegment,state.z-turnSegment,state.y>0.0);\n     let boundarySegment=schwarzschildTurningAngle(impact,1200.0,turn,gravityBlend);\n     let boundarySpeed=sqrt(max(schwarzschildRadialPotential(1200.0,impact,gravityBlend),1e-9));\n     state=vec3<f32>(1200.0,boundarySpeed,turnPhi+boundarySegment);\n     escaped=true;\n    }\n   }\n  }\n }\n if(captured){\n  let capturedRadial=entryRadial*cos(state.z)+entryTangent*sin(state.z);\n  result.origin=center+capturedRadial*(rs*1.0001);\n  result.direction=-capturedRadial;\n  return result;\n }\n let finalRadius=max(state.x,1.0001);let finalMetric=max(1.0-1.0/finalRadius,1e-5);\n let finalRadial=entryRadial*cos(state.z)+entryTangent*sin(state.z);\n let finalTangent=-entryRadial*sin(state.z)+entryTangent*cos(state.z);\n result.origin=center+finalRadial*(finalRadius*rs);\n result.direction=normalize(finalRadial*state.y+finalTangent*(impact*sqrt(finalMetric)/finalRadius));\n // Blend the weak-field outer solution into the integrated ray by impact\n // parameter. Both solutions share the same entry distance and outer boundary.\n if(impactRs>24.0){\n  let weak=weakFieldLensRay(ro,rd,center,rs,lensRadius,impactVector,impactParameter,entryDistance,bounds.y);\n  let blend=smoothstep(24.0,80.0,impactRs);\n  result.origin=mix(result.origin,weak.origin,blend);\n  result.direction=normalize(mix(result.direction,weak.direction,blend));\n  result.scatter=mix(result.scatter,weak.scatter,blend);\n  result.transmittance=mix(result.transmittance,weak.transmittance,blend);\n }\n return result;\n}\nfn path(ro:vec3<f32>,rd:vec3<f32>,s:ptr<function,u32>)->vec3<f32>{\n let lens=lensRay(ro,rd);\n let foreground=hit(ro,rd);\n let useLens=lens.startDistance>=0.0&&(foreground.index<0||foreground.t>lens.startDistance);\n var origin=ro;var direction=rd;\n var sum=vec3<f32>(0.0);var throughput=vec3<f32>(1.0);\n if(useLens){\n  if(p.lighting.z>0.5&&p.transferAxis.w>0.5&&p.count>1u&&spheres[1].material.x>14.5&&spheres[1].material.x<15.5){\n   var beforeGas=V(vec3<f32>(0.0),vec3<f32>(1.0));\n   if(p.transferAxis.w>0.5){beforeGas=accretionVolume(ro,rd,lens.startDistance,spheres[1],spheres[0].cr.w,rnd(s));}\n   else{beforeGas=diskVolume(ro,rd,lens.startDistance,spheres[1],spheres[0].cr.w,rnd(s));}\n   sum+=beforeGas.scatter;throughput*=beforeGas.transmittance;\n  }else if(p.lighting.z>0.5&&p.transferAxis.w>0.5){\n   let beforeStream=massTransferVolume(ro,rd,lens.startDistance);\n   sum+=beforeStream.scatter;throughput*=beforeStream.transmittance;\n  }\n  let beforeJet=jetVolume(ro,rd,lens.startDistance);\n  sum+=throughput*beforeJet.scatter;throughput*=beforeJet.transmittance;\n  sum+=throughput*lens.scatter;throughput*=lens.transmittance;\n  origin=lens.origin;direction=lens.direction;\n }\n let first=hit(origin,direction);\n if(p.transferAxis.w>0.5&&p.count>1u&&spheres[1].material.x>14.5&&spheres[1].material.x<15.5&&p.lighting.z>0.5){\n  var gasVolume=V(vec3<f32>(0.0),vec3<f32>(1.0));\n  if(p.transferAxis.w>0.5){gasVolume=accretionVolume(origin,direction,first.t,spheres[1],spheres[0].cr.w,rnd(s));}\n  else{gasVolume=diskVolume(origin,direction,first.t,spheres[1],spheres[0].cr.w,rnd(s));}\n  sum+=throughput*gasVolume.scatter;throughput*=gasVolume.transmittance;\n }else if(p.lighting.z>0.5&&p.transferAxis.w>0.5){\n  let streamVolume=massTransferVolume(origin,direction,first.t);\n  sum+=throughput*streamVolume.scatter;throughput*=streamVolume.transmittance;\n }\n let jet=jetVolume(origin,direction,first.t);\n sum+=throughput*jet.scatter;throughput*=jet.transmittance;\n let atm=volume(origin,direction,first.t,rnd(s));\n sum+=throughput*atm.scatter;throughput*=atm.transmittance;\nfor(var bounce=0u;bounce<3u;bounce=bounce+1u){let h=hit(origin,direction);if(h.index<0){sum+=throughput*environment(direction);break;}let obj=spheres[u32(h.index)];var baseColor=obj.albedo.rgb;var materialGradient=vec3<f32>(0.0);if(obj.material.x>0.5&&obj.emission.w<0.5&&!(obj.material.x>13.5&&obj.material.x<15.5)){baseColor=proceduralSurfaceColor(bodyLocalNormal(h.n,obj.rotation),obj.material.x,obj.material.y,bodyLocalNormal(effectiveStarDirection(origin+direction*h.t),obj.rotation),obj.material.w,&materialGradient);materialGradient=bodyWorldVector(materialGradient,obj.rotation);}if(obj.emission.w>0.5){let bodyNormal=bodyLocalNormal(h.n,obj.rotation);let lon=atan2(bodyNormal.y,bodyNormal.x);let uv=vec2<f32>(lon/6.28318530718+0.5,acos(clamp(bodyNormal.z,-1.0,1.0))/3.14159265359);var sampleColor:vec4<f32>;if(obj.albedo.w>0.5){sampleColor=textureSampleLevel(planetSurfaceMap,planetSurfaceSampler,uv,i32(obj.albedo.w-1.0),0.0);}else{sampleColor=textureSampleLevel(surfaceMap,surfaceSampler,uv,0.0);}if(obj.albedo.w>0.5||p.rotation.z>0.5){baseColor=sampleColor.rgb;}else{let elevation=sampleColor.r;let relative=elevation-p.rotation.y;if(relative<0.0){let shallow=clamp(1.0-(-relative)*3.0,0.0,1.0);baseColor=mix(vec3<f32>(0.008,0.025,0.075),vec3<f32>(0.12,0.36,0.52),shallow);}else{let low=smoothstep(0.0,0.38,relative);let high=smoothstep(0.35,0.88,relative);let peak=smoothstep(0.76,1.0,relative);let brown=mix(vec3<f32>(0.40,0.30,0.20),vec3<f32>(0.51,0.43,0.32),low);let grey=mix(brown,vec3<f32>(0.43,0.44,0.43),high);baseColor=mix(grey,vec3<f32>(0.76,0.75,0.71),peak);}}}let pos=origin+direction*h.t;if(obj.material.x>13.5&&obj.material.x<14.5){break;}if(obj.material.x>14.5&&obj.material.x<15.5){\n let densitySample=diskSample(pos,direction,obj,spheres[0].cr.w);\n let opacity=diskOpacity(densitySample.density);\n if(p.transferAxis.w>0.5){\n  sum+=throughput*densitySample.emission*opacity;\n }else{\n  let diskRadius=length(pos-obj.cr.xyz);\n  let diskRatio=clamp((diskRadius-obj.cr.w)/max(obj.albedo.w-obj.cr.w,1e-8),0.0,1.0);\n  let angle=atan2(pos.y-obj.cr.y,pos.x-obj.cr.x)-obj.rotation.x;\n  let turbulence=valueNoise3(vec3<f32>(cos(angle)*8.0,sin(angle)*8.0,diskRatio*36.0),obj.material.y);\n  let fineTurbulence=valueNoise3(vec3<f32>(cos(angle*2.0)*19.0,sin(angle*2.0)*19.0,diskRatio*92.0),obj.material.y+13.7);\n  let spiralPhase=angle+log(max(diskRatio,0.025))*3.8;\n  let spiral=pow(max(0.0,0.5+0.5*cos(spiralPhase*2.0+turbulence*2.4)),5.0);\n  let strands=0.62+0.12*sin(angle*13.0+diskRatio*41.0+turbulence*4.0)+0.22*spiral+0.08*fineTurbulence;\n  let heat=pow(1.0-diskRatio,0.64);\n  let diskColor=mix(vec3<f32>(1.0,0.105,0.012),mix(vec3<f32>(1.0,0.57,0.22),vec3<f32>(1.0,0.94,0.78),spiral*0.72),heat);\n  let diskRelative=pos-obj.cr.xyz;\n  let relativistic=relativisticDiskShift(diskColor,diskRelative,direction,diskRadius,obj.cr.w/3.0,obj.material.z);\n  sum+=throughput*relativistic.rgb*(0.62+1.45*heat)*strands*pow(relativistic.a,3.0)*opacity;\n }\n throughput*=1.0-opacity;\n origin=pos+direction*max(obj.cr.w*0.00001,1e-7);\n if(max(max(throughput.r,throughput.g),throughput.b)<0.0001){break;}\n continue;\n}if(obj.atmos.w>0.5){let transmission=ringTransmittance(origin,direction,obj);let scatteredLight=ringScatteredLight(pos,direction,obj,h.index);sum+=throughput*scatteredLight;throughput*=transmission;origin=pos+direction*max(obj.cr.w*0.00001,1e-7);if(max(max(throughput.r,throughput.g),throughput.b)<0.0001){break;}let nextSurface=hit(origin,direction);let atmosphereSegment=volume(origin,direction,nextSurface.t,rnd(s));sum+=throughput*atmosphereSegment.scatter;throughput*=atmosphereSegment.transmittance;continue;}if(max(obj.emission.r,max(obj.emission.g,obj.emission.b))>0.001){sum+=throughput*obj.emission.rgb;break;}let surfaceNormal=normalize(h.n-materialGradient);let eps=max(obj.cr.w*0.0001,1e-7);var sunFacing=-1.0;for(var lightIndex=0u;lightIndex<p.count;lightIndex=lightIndex+1u){let source=spheres[lightIndex];if(source.material.w<=0.0||source.emission.w>0.5||max(max(source.emission.r,source.emission.g),source.emission.b)<0.001){continue;}sunFacing=max(sunFacing,dot(surfaceNormal,normalize(source.cr.xyz-pos)));}let light=directStarLight(pos,surfaceNormal,h.index,obj.atmos.w>0.5);let nightDarkness=clamp(p.lighting.x,0.0,1.0);let nightFill=0.015*pow(1.0-nightDarkness,2.0);sum+=throughput*baseColor*vec3<f32>(nightFill*0.72,nightFill*0.86,nightFill);sum+=throughput*baseColor*light;if(obj.emission.w>0.5||bounce==2u){break;}throughput*=baseColor;direction=diffuse(surfaceNormal,s);origin=pos+surfaceNormal*eps;}return sum;}\n@compute @workgroup_size(8,8) fn trace(@builtin(global_invocation_id) id:vec3<u32>){if(id.x>=p.resolution.x||id.y>=p.resolution.y){return;}let ix=id.y*p.resolution.x+id.x;var seed=(ix+p.frame*1973u+89173u)|1u;let jitter=vec2<f32>(0.5);let uv=(vec2<f32>(id.xy)+jitter)/vec2<f32>(p.resolution);let aspect=f32(p.resolution.x)/f32(p.resolution.y);let x=(uv.x*2.0-1.0)*aspect*p.settings.x;let y=(1.0-uv.y*2.0)*p.settings.x;let rd=normalize(p.forward.xyz+p.right.xyz*x+p.up.xyz*y);let sampleColor=path(p.camera.xyz,rd,&seed);var avg=sampleColor;if(p.frame>0u){avg=(accumulation[ix].rgb*f32(p.frame)+sampleColor)/f32(p.frame+1u);}accumulation[ix]=vec4<f32>(avg,1.0);textureStore(output,vec2<i32>(id.xy),vec4<f32>(avg,1.0));}\n",POST="\nstruct P{resolution:vec2<u32>,frame:u32,count:u32,camera:vec4<f32>,right:vec4<f32>,up:vec4<f32>,forward:vec4<f32>,sun:vec4<f32>,settings:vec4<f32>,scale:vec4<f32>,rotation:vec4<f32>,lighting:vec4<f32>};\n@group(0) @binding(0) var<uniform> p:P;\n@group(0) @binding(1) var source:texture_2d<f32>;\n@group(0) @binding(2) var destination:texture_storage_2d<rgba8unorm,write>;\n@compute @workgroup_size(8,8) fn post(@builtin(global_invocation_id) id:vec3<u32>){\n if(id.x>=p.resolution.x||id.y>=p.resolution.y){return;}\n let pixel=vec2<i32>(id.xy);\n let base=textureLoad(source,pixel,0).rgb;\n let hdr=base*p.settings.y;\n let mapped=vec3<f32>(1.0)-exp(-hdr);\n let gamma=pow(max(mapped,vec3<f32>(0.0)),vec3<f32>(1.0/2.2));\n textureStore(destination,pixel,vec4<f32>(gamma,1.0));\n}";
const DEG=Math.PI/180;
const norm=v=>{const l=Math.hypot(...v)||1;return v.map(x=>x/l);};
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function orbitalPlaneVector(body,tiltDeg,nodeDeg){
 const tilt=(Number(tiltDeg)||0)*DEG,node=(Number(nodeDeg)||0)*DEG;
 const local=[Math.sin(tilt)*Math.cos(node),Math.sin(tilt)*Math.sin(node),Math.cos(tilt)];
 const inc=(Number(body.inclinationDeg)||0)*DEG,ascending=(Number(body.longitudeAscendingNodeDeg)||0)*DEG;
 const yy=local[1]*Math.cos(inc)-local[2]*Math.sin(inc),zz=local[1]*Math.sin(inc)+local[2]*Math.cos(inc);
 return norm([local[0]*Math.cos(ascending)-yy*Math.sin(ascending),local[0]*Math.sin(ascending)+yy*Math.cos(ascending),zz]);
}
function bodyPole(body){return orbitalPlaneVector(body,body.axialTiltDeg||0,body.axialTiltAzimuthDeg||0);}
function equatorialBasis(pole){
 const axis=norm(pole),reference=Math.abs(axis[2])>.995?[0,1,0]:[0,0,1];
 const east=norm(cross(reference,axis)),north=norm(cross(axis,east));
 return{east,north,pole:axis};
}
function moonPole(parent,moon){
 const inclination=(Number(moon.inclinationDeg)||0)*DEG,node=(Number(moon.longitudeAscendingNodeDeg)||0)*DEG;
 const local=[Math.sin(node)*Math.sin(inclination),-Math.cos(node)*Math.sin(inclination),Math.cos(inclination)];
 const basis=equatorialBasis(bodyPole(parent));
 return norm([basis.east[0]*local[0]+basis.north[0]*local[1]+basis.pole[0]*local[2],basis.east[1]*local[0]+basis.north[1]*local[1]+basis.pole[1]*local[2],basis.east[2]*local[0]+basis.north[2]*local[1]+basis.pole[2]*local[2]]);
}
function moonOffset(parent,moon,meanDegrees){
 const local=position(moon,meanDegrees),basis=equatorialBasis(bodyPole(parent));
 return[basis.east[0]*local[0]+basis.north[0]*local[1]+basis.pole[0]*local[2],basis.east[1]*local[0]+basis.north[1]*local[1]+basis.pole[1]*local[2],basis.east[2]*local[0]+basis.north[2]*local[1]+basis.pole[2]*local[2]];
}
function stableBodySeed(id){let h=2166136261;for(const ch of String(id)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return(h>>>0)/4294967295*31;}
function planetAppearance(planet,index){
 let feature=14,atmosphereType=0;
 const kind=planet.classification||"Rocky",surface=planet.surfaceRegime||"";
 if(kind==="Ice world"||(surface==="ice-covered"&&kind!=="Icy super-Earth")){feature=16;atmosphereType=10;}
 else if(kind==="Icy super-Earth"){feature=18;atmosphereType=10;}
 else if(kind==="Ocean world"){feature=surface==="ice-covered-ocean"?16:17;atmosphereType=surface==="ice-covered-ocean"?10:8;}
 else if(kind==="Hycean world"){feature=19;atmosphereType=9;}
 else if(kind==="Carbon-rich rocky planet"){feature=20;atmosphereType=11;}
 else if(kind==="Lava world"){feature=21;atmosphereType=12;}
 else if(kind==="Super-puff"){feature=22;atmosphereType=9;}
 else if(kind==="Stripped core"){feature=23;atmosphereType=3;}
 else if(kind==="Dwarf planet"){feature=44;atmosphereType=10;}
 else if(planet.isHabitableCandidate){feature=40+Math.max(0,Math.min(3,Number(planet.surfacePalette?.renderClass)||0));atmosphereType=1;}
 else if(planet.isHabitableMoonHost){feature=28;atmosphereType=4;}
 else if(kind==="Gas giant"){feature=index%2===0?9:10;atmosphereType=4;}
 else if(kind==="Ice giant"){feature=index%2===0?11:12;atmosphereType=5;}
 else if(kind==="Mini-Neptune"){feature=8;atmosphereType=7;}
 else if(kind==="Super-Earth"){feature=7;atmosphereType=6;}
 else if(planet.atmosphereRegime==="dense-co2-greenhouse"){feature=5;atmosphereType=13;}
 else{
  const temperature=Number(planet.equilibriumTemperatureK)||240;
  if(temperature>500){feature=4;atmosphereType=0;}
  else if(temperature>300){feature=5;atmosphereType=2;}
  else if(temperature<235){feature=6;atmosphereType=3;}
 }
 const profiles={1:[0.018,0.0014,1.0],2:[0.035,0.0040,0.42],3:[0.024,0.0032,0.085],4:[0.035,0.0060,0.24],5:[0.030,0.0050,0.20],6:[0.030,0.0040,0.32],7:[0.040,0.0060,0.28],8:[0.035,0.0060,0.85],9:[0.052,0.0080,0.78],10:[0.022,0.0018,0.34],11:[0.042,0.0055,0.82],12:[0.018,0.0016,0.45],13:[0.045,0.0025,1.0]};
 const atmosphere=profiles[atmosphereType]||[0,0,0];
 const surfaceParameter=feature>=40&&feature<=43?Math.max(.06,Math.min(.92,Number(planet.surfacePalette?.ironOxideFraction)||.35)):(feature===16||feature===18?Math.max(0,Math.min(1,Number(planet.iceCoverageFraction)||0)):0);
 return{feature,seed:stableBodySeed(planet.id),atmosphere:[atmosphere[0],atmosphere[1],atmosphere[2],0],atmosphereType,surfaceParameter};
}
function ringNormal(planet,ring){return orbitalPlaneVector(planet,ring.tiltDeg==null?planet.axialTiltDeg||0:ring.tiltDeg,ring.nodeDeg==null?planet.axialTiltAzimuthDeg||0:ring.nodeDeg);}
function cameraFrame(camera){
 const yaw=camera.yaw,pitch=camera.pitch,cp=Math.cos(pitch),pole=norm(camera.referenceUp||[0,0,1]),{east,north}=equatorialBasis(pole);
 const offset=add(add(mul(east,cp*Math.cos(yaw)),mul(north,cp*Math.sin(yaw))),mul(pole,Math.sin(pitch)));
 const forward=mul(offset,-1),right=norm(add(mul(east,Math.sin(yaw)),mul(north,-Math.cos(yaw)))),up=norm(cross(right,forward));
 return{offset,forward,right,up};
}
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,n)=>a.map(x=>x*n);
function position(p,meanDegrees){const a=p.semiMajorAxisM,e=p.eccentricity||0,r=Math.PI/180,M=(meanDegrees==null?(p.meanAnomalyAtEpochDeg||0):meanDegrees)*r;let E=M;for(let i=0;i<8;i++)E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E));const x=a*(Math.cos(E)-e),y=a*Math.sqrt(1-e*e)*Math.sin(E),w=(p.argumentOfPeriapsisDeg||0)*r,inc=(p.inclinationDeg||0)*r,n=(p.longitudeAscendingNodeDeg||0)*r,px=x*Math.cos(w)-y*Math.sin(w),py=(x*Math.sin(w)+y*Math.cos(w))*Math.cos(inc),pz=(x*Math.sin(w)+y*Math.cos(w))*Math.sin(inc);const orbitalX=px*Math.cos(n)-py*Math.sin(n),orbitalY=px*Math.sin(n)+py*Math.cos(n);return[orbitalX,orbitalY,pz];}
function mutualPairOffset(body,meanDegrees){
 const pair=body.mutualBinary;if(!pair)return[0,0,0];
 const e=pair.eccentricity||0,M=(meanDegrees==null?pair.meanAnomalyAtEpochDeg||0:meanDegrees)*Math.PI/180;let E=M;
 for(let i=0;i<7;i++)E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E));
 const a=pair.semiMajorAxisM,x=a*(Math.cos(E)-e),y=a*Math.sqrt(1-e*e)*Math.sin(E),total=body.massKg+pair.partnerMassKg;
 const sign=pair.componentIndex===0?-1:1,fraction=pair.partnerMassKg/Math.max(total,1);
 return[x*fraction*sign,y*fraction*sign,0];
}
function hierarchicalStarPositionMap(system,meanDegrees,activeLevelId){
 const hierarchy=system.stellarHierarchy;if(!hierarchy?.levels?.length)return null;
 const stars=system.stars||[],positions=Object.fromEntries(stars.map(star=>[star.id,[0,0,0]]));
 for(const level of hierarchy.levels){
  const ids=level.innerStarIds||[],companion=stars.find(star=>star.id===level.companionStarId);if(!ids.length||!companion)continue;
  const innerMass=ids.reduce((sum,id)=>sum+(stars.find(star=>star.id===id)?.massKg||0),0),companionMass=companion.massKg,total=innerMass+companionMass;if(!(innerMass>0&&total>0))continue;
  const phaseOffset=activeLevelId==null||activeLevelId===level.id?(Number(meanDegrees)||0):0,mean=((Number(level.meanAnomalyAtEpochDeg)||0)+phaseOffset)*DEG,e=Math.max(0,Math.min(.95,Number(level.eccentricity)||0));let E=mean;
  for(let i=0;i<8;i++)E-=(E-e*Math.sin(E)-mean)/(1-e*Math.cos(E));
  const axis=(Number(level.semiMajorAxisAU)||0)*149597870700,x=axis*(Math.cos(E)-e),y=axis*Math.sqrt(1-e*e)*Math.sin(E),relative=[x,y,0],innerShift=relative.map(v=>-v*companionMass/total);
  for(const id of ids)positions[id]=(positions[id]||[0,0,0]).map((v,i)=>v+innerShift[i]);
  positions[companion.id]=relative.map(v=>v*innerMass/total);
 }
 return positions;
}
function trojanPlanetPosition(system,planet,starPositions){
 const orbit=planet?.trojanOrbit,hierarchy=system?.stellarHierarchy;
 if(!orbit||!hierarchy?.levels?.length)return null;
 const level=hierarchy.levels.find(item=>item.id===orbit.levelId);
 if(!level)return null;
 const stars=system.stars||[],byId=id=>stars.find(star=>star.id===id);
 const getPosition=id=>{
  const value=starPositions instanceof Map?starPositions.get(id):starPositions?.[id];
  return value||byId(id)?.positionM||[0,0,0];
 };
 const innerStars=(level.innerStarIds||[]).map(byId).filter(Boolean);
 const innerMass=innerStars.reduce((sum,star)=>sum+star.massKg,0);
 const companion=byId(level.companionStarId);
 if(!(innerMass>0&&companion?.massKg>0))return null;
 const innerCenter=innerStars.reduce((center,star)=>add(center,mul(getPosition(star.id),star.massKg/innerMass)),[0,0,0]);
 const companionPosition=getPosition(companion.id);
 const companionIsPrimary=companion.massKg>innerMass;
 const primary=companionIsPrimary?companionPosition:innerCenter;
 const secondary=companionIsPrimary?innerCenter:companionPosition;
 const relative=sub(secondary,primary);
 const angle=(orbit.point==="L5"?-1:1)*Math.PI/3,cos=Math.cos(angle),sin=Math.sin(angle);
 // Accessory-star orbits are generated in the system XY plane. Rotate the
 // heavier-to-lighter separation vector by ±60° to obtain the equilateral
 // L4/L5 vertex while preserving its instantaneous eccentric separation.
 const rotated=[relative[0]*cos-relative[1]*sin,relative[0]*sin+relative[1]*cos,relative[2]];
 return add(primary,rotated);
}
function stellarGroupPosition(system,starIds,meanDegrees){
 const stars=system.stars||[],positions=hierarchicalStarPositionMap(system,meanDegrees)||Object.fromEntries(stars.map(star=>[star.id,star.positionM||[0,0,0]]));
 let total=0,center=[0,0,0];for(const id of starIds||[]){const star=stars.find(item=>item.id===id);if(!star)continue;const p=positions[id]||[0,0,0];total+=star.massKg;center=add(center,mul(p,star.massKg));}
 return total>0?mul(center,1/total):[0,0,0];
}
function systemPlanetBarycenterPosition(system,planet,meanDegrees){
 const local=position(planet,meanDegrees),hierarchy=system.stellarHierarchy;
 if(planet.trojanOrbit){
  const initialPositions=Object.fromEntries((system.stars||[]).map(star=>[star.id,star.positionM||[0,0,0]]));
  const trojanPosition=trojanPlanetPosition(system,planet,initialPositions);
  if(trojanPosition)return trojanPosition;
 }
 if(planet.orbitingGroup==="central"&&hierarchy?.centralStarIds?.length)return add(local,stellarGroupPosition(system,hierarchy.centralStarIds,meanDegrees));
 const host=planet.hostStarId&&system.stars.find(star=>star.id===planet.hostStarId);
 return host?add(local,systemStarPosition(system,host,meanDegrees)):local;
}
function systemPlanetPosition(system,planet,meanDegrees){
 return add(systemPlanetBarycenterPosition(system,planet,meanDegrees),mutualPairOffset(planet));
}
function satelliteBarycenterOffset(planet,meanDegrees){
 const moons=(planet.moons||[]).filter(moon=>!moon.orbitAroundMutualPair);if(!moons.length)return[0,0,0];
 const total=planet.massKg+moons.reduce((sum,moon)=>sum+(moon.massKg||0),0);
 let weighted=[0,0,0];
 for(const moon of moons){const rel=moonOffset(planet,moon,meanDegrees);weighted=add(weighted,mul(rel,(moon.massKg||0)/Math.max(total,1)));}
 return mul(weighted,-1);
}
function planetSurfacePosition(system,planet,meanDegrees){
 return add(systemPlanetPosition(system,planet,meanDegrees),satelliteBarycenterOffset(planet,meanDegrees));
}
function moonSurfacePosition(system,planet,moon,meanDegrees){
 // Ordinary moon elements are relative to the physical planet, which itself
  // moves around the planet–moon barycenter.
  const center=moon.orbitAroundMutualPair?systemPlanetBarycenterPosition(system,planet):planetSurfacePosition(system,planet,meanDegrees);
 return add(center,moonOffset(planet,moon,meanDegrees));
}
function systemStarPosition(system,star,meanDegrees,activeLevelId){
 const hierarchyPositions=hierarchicalStarPositionMap(system,meanDegrees,activeLevelId);
 if(hierarchyPositions)return hierarchyPositions[star.id]||star.positionM||[0,0,0];
 const binary=system.binary;if(!binary||system.stars.length<2)return star.positionM||[0,0,0];
 const [a,b]=system.stars,total=a.massKg+b.massKg,phase=(meanDegrees==null?binary.meanAnomalyAtEpochDeg||0:meanDegrees)*Math.PI/180,e=binary.eccentricity||0;
 let E=phase;for(let i=0;i<8;i++)E-=(E-e*Math.sin(E)-phase)/(1-e*Math.cos(E));
 const axis=binary.semiMajorAxisM,x=axis*(Math.cos(E)-e),y=axis*Math.sqrt(1-e*e)*Math.sin(E),relative=[x,y,0];
 return star.id===a.id?relative.map(v=>-v*b.massKg/total):relative.map(v=>v*a.massKg/total);
}
function half(v){const f=new Float32Array([v]),u=new Uint32Array(f.buffer),b=u[0],s=(b>>>16)&32768;let e=((b>>>23)&255)-112,m=b&8388607;if(e<=0){if(e< -10)return s;m=(m|8388608)>>>(1-e);return s|((m+4096)>>>13);}if(e>=31)return s|31744;return s|(e<<10)|((m+4096)>>>13);}
function massTransferDiskOuterRadius(system,hole,donor){
 const transfer=system?.binary?.massTransfer;
 if(!transfer||transfer.blackHoleId!==hole?.id||!donor)return Number(system?.blackHole?.accretionDisk?.outerRadiusM)||hole.radiusM*28;
 const configured=Number(transfer.accretionDiskOuterRadiusM);if(configured>0)return configured;
 const q=Math.max(Number(transfer.massRatio)||donor.massKg/Math.max(hole.massKg,1),1e-5);
 const rocheLobeFraction=BlackHolePhysics.rocheLobeFraction(1/q);
 const separation=Number(system.binary?.semiMajorAxisM)||Math.hypot(...sub(donor.positionM||[0,0,0],hole.positionM||[0,0,0]));
 return Math.max(hole.radiusM*3.3,separation*Math.min(0.9*rocheLobeFraction,0.6/(1+q)));
}
class Renderer{
 constructor(canvas,status,overlay,onPick){this.canvas=canvas;this.overlay=overlay||null;this.status=status||(()=>{});this.onPick=onPick||(()=>{});this.system=null;this.positions=new Map();this.bodyRecords=new Map();this.maxBodies=256;this.animationPlaying=false;this.animationDaysPerSecond=.25;this.objectRotationEnabled=true;this.simulationElapsedDays=0;this.animationLastTimestamp=0;this.followTargetId=null;this.onAnimationUpdate=()=>{};this.camera={yaw:Math.PI/2,pitch:70*Math.PI/180,distance:1,target:[0,0,0],baseTarget:[0,0,0],referenceUp:[0,0,1]};this.viewportObstructionPx=0;this.selected=null;this.hovered=null;this.atmosphere=true;this.frame=0;this.maxSamples=96;this.running=false;this.renderingPaused=false;this.dead=false;this.environmentName="Procedural starfield";this.environmentHDR=false;this.planetModeId=null;this.planetAtmosphere={pressureBar:1,surfaceTemperatureK:288,scaleHeightM:8427,topAltitudeM:101124};this.planetRotation=0;this.surfaceSeaLevelNormalized=.5;this.surfaceColorMode=false;this.surfaceReady=false;this.nightSideDarkness=90;this.volumetricAccretionDisk=true;this.blackHoleQuality=0.5;this.exposureModifier=0;this.orbitalGuidesVisible=true;}
 static async create(canvas,status,overlay,onPick,onAnimationUpdate){if(!navigator.gpu)throw new Error("WebGPU is unavailable. Use a current Chromium-based browser with WebGPU enabled.");const r=new Renderer(canvas,status,overlay,onPick);r.onAnimationUpdate=onAnimationUpdate||(()=>{});await r.init();return r;}
 async init(){
  const adapter=await navigator.gpu.requestAdapter({powerPreference:"high-performance"});if(!adapter)throw new Error("No compatible WebGPU adapter was found.");const optionalFeatures=adapter.features.has("bgra8unorm-storage")?["bgra8unorm-storage"]:[];this.device=await adapter.requestDevice({requiredFeatures:optionalFeatures});this.device.lost.then(x=>{if(!this.dead)this.status("GPU device lost: "+(x.message||x.reason));});
  this.context=this.canvas.getContext("webgpu");if(!this.context)throw new Error("Could not create a WebGPU canvas context.");this.canvasFormat=navigator.gpu.getPreferredCanvasFormat();if(this.canvasFormat==="bgra8unorm"&&!this.device.features.has("bgra8unorm-storage"))this.canvasFormat="rgba8unorm";this.context.configure({device:this.device,format:this.canvasFormat,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.STORAGE_BINDING,alphaMode:"opaque"});
  this.uniform=this.device.createBuffer({size:256,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});this.sphereBuffer=this.device.createBuffer({size:this.maxBodies*96,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
  this.traceLayout=this.device.createBindGroupLayout({entries:[
   {binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}},{binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}},
   {binding:3,visibility:GPUShaderStage.COMPUTE,storageTexture:{access:"write-only",format:"rgba16float"}},{binding:4,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:"float"}},{binding:5,visibility:GPUShaderStage.COMPUTE,sampler:{type:"filtering"}},{binding:6,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:"float"}},{binding:7,visibility:GPUShaderStage.COMPUTE,sampler:{type:"filtering"}},{binding:8,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:"float"}},{binding:9,visibility:GPUShaderStage.COMPUTE,sampler:{type:"filtering"}},{binding:10,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:"float",viewDimension:"2d-array"}},{binding:11,visibility:GPUShaderStage.COMPUTE,sampler:{type:"filtering"}},{binding:12,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:"float",viewDimension:"2d-array"}},{binding:13,visibility:GPUShaderStage.COMPUTE,sampler:{type:"filtering"}}
  ]});
  this.postLayout=this.device.createBindGroupLayout({entries:[
   {binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:"unfilterable-float"}},{binding:2,visibility:GPUShaderStage.COMPUTE,storageTexture:{access:"write-only",format:this.canvasFormat}}
  ]});
  const tm=this.device.createShaderModule({code:TRACE}),pm=this.device.createShaderModule({code:POST.replace("rgba8unorm",this.canvasFormat)});
  this.tracePipeline=this.device.createComputePipeline({layout:this.device.createPipelineLayout({bindGroupLayouts:[this.traceLayout]}),compute:{module:tm,entryPoint:"trace"}});
  this.postPipeline=this.device.createComputePipeline({layout:this.device.createPipelineLayout({bindGroupLayouts:[this.postLayout]}),compute:{module:pm,entryPoint:"post"}});
  this.envSampler=this.device.createSampler({addressModeU:"repeat",addressModeV:"clamp-to-edge",magFilter:"linear",minFilter:"linear"});this.createDefaultSky();this.createSurfaceTexture();this.createCloudTexture();this.developedPlanetSurfaces=new Map();this.createDevelopedTextureArrays(false);
  this.canvas.addEventListener("wheel",e=>{e.preventDefault();this.camera.distance*=Math.exp(e.deltaY*.0012);this.camera.distance=Math.max(this.minDistance(),Math.min(this.maxDistance(),this.camera.distance));this.updateFraming();this.reset();},{passive:false});
  this.canvas.addEventListener("contextmenu",e=>e.preventDefault());
  this.canvas.addEventListener("pointerdown",e=>{
   if(e.button!==0&&e.button!==2)return;
   const mode=(e.button===2||e.shiftKey)?"pan":"click";this.hovered=null;
   this.pointer={x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,id:e.pointerId,mode,moved:false};
   this.canvas.setPointerCapture(e.pointerId);
  });
  this.canvas.addEventListener("pointermove",e=>{
   const p=this.pointer;if(!p){this.updateHover(e.clientX,e.clientY);return;}if(p.id!==e.pointerId)return;
   const dx=e.clientX-p.lastX,dy=e.clientY-p.lastY;p.lastX=e.clientX;p.lastY=e.clientY;
   if(!p.moved&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>4){p.moved=true;if(p.mode==="click")p.mode="orbit";}
   if(!p.moved)return;
   if(p.mode==="pan"){
    const {forward,right,up}=cameraFrame(this.camera);
    const rect=this.canvas.getBoundingClientRect(),worldPerPixel=2*this.camera.distance*Math.tan(55*Math.PI/360)/Math.max(1,rect.height);
    this.camera.baseTarget=add(this.camera.baseTarget,add(mul(right,-dx*worldPerPixel),mul(up,dy*worldPerPixel)));this.updateFraming();
   }else if(p.mode==="orbit"){
    this.camera.yaw+=dx*.006;
    this.camera.pitch=Math.max(-1.48,Math.min(1.48,this.camera.pitch-dy*.006));this.updateFraming();
   }
   this.reset();
  });
  this.canvas.addEventListener("pointerup",e=>{
   const p=this.pointer;if(!p||p.id!==e.pointerId)return;this.pointer=null;
   if(p.mode==="click"&&!p.moved)this.pickAt(e.clientX,e.clientY);
  });
  this.canvas.addEventListener("pointercancel",()=>this.pointer=null);this.canvas.addEventListener("pointerleave",()=>{this.hovered=null;this.canvas.style.cursor="crosshair";this.drawOverlay(this.scene());});
  this.canvas.addEventListener("dblclick",()=>{if(!this.planetModeId)this.focusSun();});
  this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(this.canvas);this.resize();this.status("WebGPU path tracer ready · 0 samples");
 }
 createDefaultSky(){
  const width=Math.min(4096,this.device.limits.maxTextureDimension2D),height=Math.floor(width/2),pixels=new Uint8Array(width*height*4);let seed=0x6712ac;
  const rnd=()=>{seed=(Math.imul(seed^(seed>>>15),1|seed)+0x6d2b79f5)|0;return((seed^(seed>>>14))>>>0)/4294967296;};
  // Dark equirectangular background. Stars are generated as angular discs on a unit sphere,
  // then each spherical sample is projected into the +Z-pole equirectangular image.
  for(let i=0;i<width*height;i++){
   const n=rnd()*1.1,k=i*4;
   pixels[k]=1.2+n*.45;pixels[k+1]=1.5+n*.55;pixels[k+2]=2.2+n*.8;pixels[k+3]=255;
  }
  const pixelAngle=Math.min(Math.PI/height,Math.PI*2/width),sampleStep=pixelAngle*.42;
  const TAU=Math.PI*2,DEG=Math.PI/180;
  for(let i=0;i<16000;i++){
   // Uniform spherical distribution: uniform longitude and uniform sin(latitude).
   const z=rnd()*2-1,phi=rnd()*TAU,radial=Math.sqrt(Math.max(0,1-z*z));
   const center=[radial*Math.cos(phi),radial*Math.sin(phi),z];
   const reference=Math.abs(z)<.88?[0,0,1]:[1,0,0];
   const tx0=reference[1]*center[2]-reference[2]*center[1];
   const ty0=reference[2]*center[0]-reference[0]*center[2];
   const tz0=reference[0]*center[1]-reference[1]*center[0];
   const tl=Math.hypot(tx0,ty0,tz0)||1,tx=[tx0/tl,ty0/tl,tz0/tl];
   const ty=[center[1]*tx[2]-center[2]*tx[1],center[2]*tx[0]-center[0]*tx[2],center[0]*tx[1]-center[1]*tx[0]];
   const brightness=28+Math.pow(rnd(),2.6)*220,temperature=rnd();
   const rgb=[brightness*(.82+.18*temperature),brightness*(.88+.12*temperature),brightness*(1.08-.28*temperature)];
   const angularRadius=(.018+Math.pow(brightness/248,4)*.16)*DEG;
   const steps=Math.max(0,Math.ceil(angularRadius/sampleStep));
   for(let sy=-steps;sy<=steps;sy++)for(let sx=-steps;sx<=steps;sx++){
    const a=sx*sampleStep,b=sy*sampleStep,r=Math.hypot(a,b);
    if(r>angularRadius)continue;
    const angleCos=Math.cos(r),angleSin=r>0?Math.sin(r)/r:1;
    const dx=(tx[0]*a+ty[0]*b)*angleSin,dy=(tx[1]*a+ty[1]*b)*angleSin,dz=(tx[2]*a+ty[2]*b)*angleSin;
    const px3=center[0]*angleCos+dx,py3=center[1]*angleCos+dy,pz3=Math.max(-1,Math.min(1,center[2]*angleCos+dz));
    const u=(Math.atan2(py3,px3)/TAU+.5+1)%1,v=Math.acos(pz3)/Math.PI;
    const px=Math.floor(u*width)%width,py=Math.max(0,Math.min(height-1,Math.floor(v*height))),index=(py*width+px)*4;
    const falloff=.16+.84*Math.exp(-2.8*(r/angularRadius)**2);
    for(let c=0;c<3;c++)pixels[index+c]=Math.max(pixels[index+c],Math.min(255,rgb[c]*falloff));
   }
  }
  this.uploadLDR(width,height,pixels);this.environmentName="Procedural starfield · equirectangular "+width+"×"+height;
 }
 uploadLDR(sourceWidth,sourceHeight,pixels){
  const limit=this.device.limits.maxTextureDimension2D,scale=Math.min(1,limit/sourceWidth,limit/sourceHeight),width=Math.max(1,Math.floor(sourceWidth*scale)),height=Math.max(1,Math.floor(sourceHeight*scale)),row=Math.ceil(width*4/256)*256,data=new Uint8Array(row*height);
  for(let y=0;y<height;y++){const sy=Math.min(sourceHeight-1,Math.floor(y/scale));for(let x=0;x<width;x++){const sx=Math.min(sourceWidth-1,Math.floor(x/scale)),src=(sy*sourceWidth+sx)*4,dst=y*row+x*4;data[dst]=pixels[src];data[dst+1]=pixels[src+1];data[dst+2]=pixels[src+2];data[dst+3]=255;}}
  this.envTexture?.destroy();this.envTexture=this.device.createTexture({size:[width,height,1],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  this.device.queue.writeTexture({texture:this.envTexture},data,{bytesPerRow:row,rowsPerImage:height},[width,height,1]);this.environmentHDR=false;this.reset();
 }
 uploadHDR(sourceWidth,sourceHeight,rgb){
  const limit=this.device.limits.maxTextureDimension2D,scale=Math.min(1,limit/sourceWidth,limit/sourceHeight),width=Math.max(1,Math.floor(sourceWidth*scale)),height=Math.max(1,Math.floor(sourceHeight*scale)),row=Math.ceil(width*8/256)*256,data=new Uint16Array(row/2*height);
  for(let y=0;y<height;y++){const sy=Math.min(sourceHeight-1,Math.floor(y/scale));for(let x=0;x<width;x++){const sx=Math.min(sourceWidth-1,Math.floor(x/scale)),src=(sy*sourceWidth+sx)*3,dst=y*(row/2)+x*4;data[dst]=half(rgb[src]);data[dst+1]=half(rgb[src+1]);data[dst+2]=half(rgb[src+2]);data[dst+3]=half(1);}}
  this.envTexture?.destroy();this.envTexture=this.device.createTexture({size:[width,height,1],format:"rgba16float",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  this.device.queue.writeTexture({texture:this.envTexture},data,{bytesPerRow:row,rowsPerImage:height},[width,height,1]);this.environmentHDR=true;this.reset();
 }
 async loadEnvironment(file){if(/\.hdr$/i.test(file.name)){const d=await this.decodeHDR(file);this.uploadHDR(d.width,d.height,d.rgb);}else{const bitmap=await createImageBitmap(file),c=document.createElement("canvas");c.width=bitmap.width;c.height=bitmap.height;const ctx=c.getContext("2d",{willReadFrequently:true});ctx.drawImage(bitmap,0,0);this.uploadLDR(c.width,c.height,ctx.getImageData(0,0,c.width,c.height).data);bitmap.close();}this.environmentName=file.name;this.status("Environment loaded");}
 async decodeHDR(file){const bytes=new Uint8Array(await file.arrayBuffer());let end=-1;for(let i=0;i<bytes.length-1;i++)if(bytes[i]===10&&bytes[i+1]===10){end=i+2;break;}if(end<0)throw new Error("Invalid Radiance HDR header.");let lineEnd=end;while(bytes[lineEnd]!==10&&lineEnd<bytes.length)lineEnd++;const m=new TextDecoder().decode(bytes.slice(end,lineEnd)).trim().match(/^(-Y|\+Y)\s+(\d+)\s+(\+X|-X)\s+(\d+)$/);if(!m)throw new Error("Expected a Radiance -Y/+X equirectangular panorama.");const h=+m[2],w=+m[4];let off=lineEnd+1;const rgbe=new Uint8Array(w*h*4);for(let y=0;y<h;y++){if(bytes[off]===2&&bytes[off+1]===2&&(bytes[off+2]&128)===0){const sw=(bytes[off+2]<<8)|bytes[off+3];off+=4;if(sw!==w)throw new Error("HDR scanline width mismatch.");const ch=Array.from({length:4},()=>new Uint8Array(w));for(let c=0;c<4;c++){let x=0;while(x<w){const n=bytes[off++];if(n>128){const run=n-128,v=bytes[off++];for(let j=0;j<run;j++)ch[c][x++]=v;}else for(let j=0;j<n;j++)ch[c][x++]=bytes[off++];}}for(let x=0;x<w;x++)for(let c=0;c<4;c++)rgbe[(y*w+x)*4+c]=ch[c][x];}else for(let x=0;x<w;x++){rgbe.set(bytes.subarray(off,off+4),(y*w+x)*4);off+=4;}}const rgb=new Float32Array(w*h*3);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const sy=m[1]==="-Y"?y:h-1-y,sx=m[3]==="+X"?x:w-1-x,s=(y*w+x)*4,d=(sy*w+sx)*3,e=rgbe[s+3],f=e?Math.pow(2,e-136):0;rgb[d]=rgbe[s]*f;rgb[d+1]=rgbe[s+1]*f;rgb[d+2]=rgbe[s+2]*f;}return{width:w,height:h,rgb};}
 resize(){if(!this.device||this.dead)return;const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return;this.updateFraming();const feeding=Boolean(this.system?.binary?.massTransfer?.feedingEnabled&&!this.planetModeId),feedingScale=feeding?0.62+0.25*this.blackHoleQuality:1,dpr=Math.min(devicePixelRatio||1,1.5),maxDimension=Math.min(4096,this.device.limits.maxTextureDimension2D),maxPixels=2_500_000,scale=Math.min(dpr*feedingScale,maxDimension/r.width,maxDimension/r.height,Math.sqrt(maxPixels/(r.width*r.height))),w=Math.max(1,Math.floor(r.width*scale)),h=Math.max(1,Math.floor(r.height*scale));if(this.canvas.width===w&&this.canvas.height===h&&this.accum)return;this.canvas.width=w;this.canvas.height=h;if(this.overlay){this.overlay.width=w;this.overlay.height=h;}this.accum?.destroy();this.pathTexture?.destroy();this.accum=this.device.createBuffer({size:w*h*16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});this.pathTexture=this.device.createTexture({size:[w,h,1],format:"rgba16float",usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING});this.dx=Math.ceil(w/8);this.dy=Math.ceil(h/8);this.reset();}
 updateFraming(){if(!this.camera||!this.canvas)return;const rect=this.canvas.getBoundingClientRect();if(!rect.height){this.camera.target=this.camera.baseTarget.slice();return;}const shiftPx=Math.min(this.viewportObstructionPx*.5,rect.width*.45);const worldPerPixel=2*this.camera.distance*Math.tan(55*Math.PI/360)/Math.max(1,rect.height);const right=cameraFrame(this.camera).right;this.camera.target=add(this.camera.baseTarget,mul(right,-shiftPx*worldPerPixel));}
 setCameraTarget(target){this.camera.baseTarget=target.slice();this.updateFraming();}
 setViewportObstruction(width){const value=Math.max(0,Number(width)||0);if(Math.abs(value-this.viewportObstructionPx)<0.5)return;this.viewportObstructionPx=value;this.updateFraming();this.reset();}
 setRenderingPaused(paused){const next=Boolean(paused);if(this.renderingPaused===next)return;this.renderingPaused=next;if(!next)this.reset();}
 reset(){this.frame=0;if(this.renderingPaused||this.running)return;this.running=true;requestAnimationFrame(()=>this.draw());}
 createSurfaceTexture(){
  this.surfaceSampler=this.surfaceSampler||this.device.createSampler({addressModeU:"repeat",addressModeV:"clamp-to-edge",magFilter:"linear",minFilter:"linear"});
  this.surfaceWidth=1;this.surfaceHeight=1;this.surfaceFormat="r8unorm";this.surfaceColorMode=false;this.surfaceTexture=this.device.createTexture({size:[1,1,1],format:"r8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  const row=new Uint8Array(256);row[0]=128;this.device.queue.writeTexture({texture:this.surfaceTexture},row,{bytesPerRow:256,rowsPerImage:1},[1,1,1]);
 }
 createCloudTexture(){
  this.cloudSampler=this.cloudSampler||this.device.createSampler({addressModeU:"repeat",addressModeV:"clamp-to-edge",magFilter:"linear",minFilter:"linear"});
  this.cloudWidth=1;this.cloudHeight=1;
  this.cloudTexture=this.device.createTexture({size:[1,1,1],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  this.device.queue.writeTexture({texture:this.cloudTexture},new Uint8Array([0,0,0,0]),{bytesPerRow:256,rowsPerImage:1},[1,1,1]);
 }
 createDevelopedTextureArrays(full=false){
  this.developedSurfaceTexture?.destroy();this.developedCloudTexture?.destroy();
  this.developedTextureCapacity=Math.max(1,Math.min(16,this.device.limits.maxTextureArrayLayers||16));
  this.developedSurfaceArrayWidth=full?1024:1;this.developedSurfaceArrayHeight=full?512:1;
  this.developedCloudArrayWidth=full?768:1;this.developedCloudArrayHeight=full?384:1;
  this.developedSurfaceTexture=this.device.createTexture({size:[this.developedSurfaceArrayWidth,this.developedSurfaceArrayHeight,this.developedTextureCapacity],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  this.developedCloudTexture=this.device.createTexture({size:[this.developedCloudArrayWidth,this.developedCloudArrayHeight,this.developedTextureCapacity],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  this.developedSurfaceArrayView=this.developedSurfaceTexture.createView({dimension:"2d-array"});
  this.developedCloudArrayView=this.developedCloudTexture.createView({dimension:"2d-array"});
 }
 writeDevelopedArrayLayer(texture,slot,sourceWidth,sourceHeight,pixels,targetWidth,targetHeight){
  const row=Math.ceil(targetWidth*4/256)*256,data=new Uint8Array(row*targetHeight);
  for(let y=0;y<targetHeight;y++){const sy=Math.min(sourceHeight-1,Math.floor((y+.5)*sourceHeight/targetHeight));for(let x=0;x<targetWidth;x++){const sx=Math.min(sourceWidth-1,Math.floor((x+.5)*sourceWidth/targetWidth)),src=(sy*sourceWidth+sx)*4,dst=y*row+x*4;data[dst]=pixels[src];data[dst+1]=pixels[src+1];data[dst+2]=pixels[src+2];data[dst+3]=pixels[src+3]??255;}}
  this.device.queue.writeTexture({texture,origin:{x:0,y:0,z:slot}},data,{bytesPerRow:row,rowsPerImage:targetHeight},[targetWidth,targetHeight,1]);
 }
 cacheDevelopedPlanetSurface(id,width,height,pixels,cloudWidth=0,cloudHeight=0,cloudLayers=null){
  if(!id||!pixels||pixels.length!==width*height*4)return false;
  if(this.developedSurfaceArrayWidth===1)this.createDevelopedTextureArrays(true);
  let entry=this.developedPlanetSurfaces.get(id);
  if(!entry){const used=new Set([...this.developedPlanetSurfaces.values()].map(value=>value.slot));let slot=0;while(used.has(slot)&&slot<this.developedTextureCapacity)slot++;if(slot>=this.developedTextureCapacity){this.status("Developed planet texture capacity reached; some surfaces cannot be shown in the system view.");return false;}entry={slot};this.developedPlanetSurfaces.set(id,entry);}
  this.writeDevelopedArrayLayer(this.developedSurfaceTexture,entry.slot,width,height,pixels,this.developedSurfaceArrayWidth,this.developedSurfaceArrayHeight);
  if(cloudLayers&&cloudWidth>0&&cloudHeight>0&&cloudLayers.length===cloudWidth*cloudHeight*4){this.writeDevelopedArrayLayer(this.developedCloudTexture,entry.slot,cloudWidth,cloudHeight,cloudLayers,this.developedCloudArrayWidth,this.developedCloudArrayHeight);entry.hasClouds=true;}
  this.reset();return true;
 }
 clearDevelopedPlanetSurfaces(){
  this.developedPlanetSurfaces?.clear();if(this.device)this.createDevelopedTextureArrays(false);
 }
 hasDevelopedPlanetSurface(id,requireClouds=false){const entry=this.developedPlanetSurfaces?.get(id);return Boolean(entry&&(!requireClouds||entry.hasClouds));}
 uploadPlanetSurface(width,height,pixels,seaLevelNormalized){
  if(!pixels||pixels.length!==width*height)throw new Error("Invalid planetary elevation texture.");
  if(this.surfaceWidth!==width||this.surfaceHeight!==height){this.surfaceTexture?.destroy();this.surfaceTexture=this.device.createTexture({size:[width,height,1],format:"r8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});this.surfaceWidth=width;this.surfaceHeight=height;}
  const bytesPerRow=Math.ceil(width/256)*256,data=new Uint8Array(bytesPerRow*height);for(let y=0;y<height;y++)data.set(pixels.subarray(y*width,(y+1)*width),y*bytesPerRow);
  this.device.queue.writeTexture({texture:this.surfaceTexture},data,{bytesPerRow,rowsPerImage:height},[width,height,1]);this.surfaceSeaLevelNormalized=Number.isFinite(seaLevelNormalized)?seaLevelNormalized:.5;this.surfaceReady=true;this.reset();
 }
 uploadPlanetClouds(width,height,pixels){
  const w=Number(width)||1,h=Number(height)||1,source=pixels&&pixels.length===w*h*4?pixels:new Uint8Array(w*h*4);
  if(this.cloudWidth!==w||this.cloudHeight!==h){
   this.cloudTexture?.destroy();
   this.cloudTexture=this.device.createTexture({size:[w,h,1],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
   this.cloudWidth=w;this.cloudHeight=h;
  }
  const bytesPerRow=Math.ceil(w*4/256)*256,data=new Uint8Array(bytesPerRow*h);
  for(let y=0;y<h;y++)data.set(source.subarray(y*w*4,(y+1)*w*4),y*bytesPerRow);
  this.device.queue.writeTexture({texture:this.cloudTexture},data,{bytesPerRow,rowsPerImage:h},[w,h,1]);
  this.reset();
 }
 uploadPlanetColors(width,height,pixels){
  if(!pixels||pixels.length!==width*height*4)throw new Error("Invalid Orogen colour raster.");
  if(this.surfaceWidth!==width||this.surfaceHeight!==height||this.surfaceFormat!=="rgba8unorm"){
   this.surfaceTexture?.destroy();this.surfaceTexture=this.device.createTexture({size:[width,height,1],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
   this.surfaceWidth=width;this.surfaceHeight=height;this.surfaceFormat="rgba8unorm";
  }
  const bytesPerRow=Math.ceil(width*4/256)*256,data=new Uint8Array(bytesPerRow*height);
  for(let y=0;y<height;y++)data.set(pixels.subarray(y*width*4,(y+1)*width*4),y*bytesPerRow);
  this.device.queue.writeTexture({texture:this.surfaceTexture},data,{bytesPerRow,rowsPerImage:height},[width,height,1]);
  this.surfaceColorMode=true;this.surfaceReady=true;this.reset();
 }
 clearPlanetSurface(){this.surfaceReady=false;this.surfaceColorMode=false;this.surfaceTexture?.destroy();this.surfaceWidth=0;this.surfaceHeight=0;this.createSurfaceTexture();this.reset();}
 minDistance(){
  if(!this.system)return 1;
  const targetId=this.followTargetId||this.focusedId;
  if(targetId){
   const record=this.bodyRecords.get(targetId);if(record)return record.body.radiusM*1.015;
   const star=(this.system.stars||[]).find(item=>item.id===targetId);if(star)return Math.max(1,star.radiusM||0)*(star.isBlackHole?1.08:0.08);
  }
  return Math.max(1,...(this.system.stars||[]).map(star=>star.radiusM||0))*1.015;
 }
 maxDistance(){
  if(!this.system)return 5000*149597870700;
  const extent=Math.max(1,...(this.system.planets||[]).map(item=>Math.hypot(...(this.positions.get(item.id)||[0,0,0]))+item.radiusM),...(this.system.stars||[]).map(item=>Math.hypot(...(this.positions.get(item.id)||item.positionM||[0,0,0]))+item.radiusM));
  return Math.max(5000*149597870700,extent*12);
 }
 updateSystem(system){
  if(!system){this.setSystem(null);return;}
  const followedId=this.followTargetId,oldFollowPosition=followedId?this.positions.get(followedId):null;
  const followOffset=oldFollowPosition?sub(this.camera.baseTarget,oldFollowPosition):[0,0,0];
  this.system=system;this.positions.clear();this.bodyRecords.clear();
  for(const star of system.stars||[])this.positions.set(star.id,star.positionM||[0,0,0]);
  for(const planet of system.planets||[]){
   const planetPosition=planetSurfacePosition(system,planet);
   this.positions.set(planet.id,planetPosition);
   this.bodyRecords.set(planet.id,{body:planet,position:planetPosition,parent:null});
   for(const moon of planet.moons||[]){
    const moonPosition=moonSurfacePosition(system,planet,moon);
    this.positions.set(moon.id,moonPosition);
    this.bodyRecords.set(moon.id,{body:moon,position:moonPosition,parent:planet});
   }
  }
  const ids=new Set([...(system.stars||[]).map(star=>star.id),...this.bodyRecords.keys()]);
  if(this.selected&&!ids.has(this.selected))this.selected=null;
  if(this.focusedId&&!ids.has(this.focusedId))this.focusedId=null;
  if(this.followTargetId&&!ids.has(this.followTargetId))this.followTargetId=null;
  const nextFollowPosition=this.followTargetId?this.positions.get(this.followTargetId):null;
  if(nextFollowPosition)this.camera.baseTarget=add(nextFollowPosition,followOffset);
  this.updateAnimatedPositions();
  this.reset();
 }
 setSystem(system){
  this.animationPlaying=false;this.simulationElapsedDays=0;this.animationLastTimestamp=0;this.onAnimationUpdate(0,false);this.followTargetId=null;this.planetModeId=null;this.camera.referenceUp=[0,0,1];this.planetRotation=0;this.surfaceReady=false;this.clearDevelopedPlanetSurfaces();this.system=system;
  // Older saved systems predate the explicit tidal-lock flag; assign a stable state from each moon ID.
  for(const planet of system?.planets||[])for(const moon of planet.moons||[]){
   if(typeof moon.tidallyLocked==="boolean")continue;
   const kind=moon.moonType||"",asteroid=kind==="asteroid",irregular=kind==="irregular",icyMoon=["europa","ganymede","callisto","enceladus"].includes(kind),titanLike=kind==="titan-like",orbitR=Number(moon.semiMajorAxisM)/Math.max(Number(planet.radiusM)||1,1);
   const probability=asteroid?0.06:irregular?0.12:icyMoon||titanLike?0.90:kind==="binary-companion"?0.78:orbitR<12?0.72:orbitR<20?0.48:0.24;
   moon.tidallyLocked=stableBodySeed(moon.id+"-tidal-lock")/31<probability;
   const orbitalHours=(Number(moon.orbitalPeriodSeconds)||Number(moon.orbitalPeriodDays)*86400)/3600,currentSpin=Number(moon.rotationPeriodHours);
   if(moon.tidallyLocked&&orbitalHours>0)moon.rotationPeriodHours=orbitalHours;
   else if(orbitalHours>0&&(!Number.isFinite(currentSpin)||Math.abs(currentSpin-orbitalHours)<Math.max(0.01,orbitalHours*0.0001)))moon.rotationPeriodHours=8+stableBodySeed(moon.id+"-free-spin")/31*64;
  }
  this.resize();this.positions.clear();this.bodyRecords.clear();this.selected=null;this.focusedId=null;
  if(!system){this.drawOverlay(null);this.reset();this.onPick(null);return;}
  for(const star of system.stars||[])this.positions.set(star.id,star.positionM||[0,0,0]);
  for(const planet of system.planets){
   const parentPosition=planetSurfacePosition(system,planet);this.positions.set(planet.id,parentPosition);this.bodyRecords.set(planet.id,{body:planet,position:parentPosition,parent:null});
   for(const moon of planet.moons||[]){const moonPosition=moonSurfacePosition(system,planet,moon);this.positions.set(moon.id,moonPosition);this.bodyRecords.set(moon.id,{body:moon,position:moonPosition,parent:planet});}
  }
  const extents=[...(system.planets||[]).map(planet=>Math.hypot(...(this.positions.get(planet.id)||[0,0,0]))+planet.radiusM),...(system.stars||[]).map(star=>Math.hypot(...(this.positions.get(star.id)||star.positionM||[0,0,0]))+(star.radiusM||0))];
  const outer=Math.max(1,...extents);
  this.camera.distance=outer*2.3;this.camera.yaw=Math.PI/2;this.camera.pitch=70*Math.PI/180;this.setCameraTarget([0,0,0]);this.reset();this.onPick(null);
 }
 focusPlanet(id,notify=true){
  const record=this.bodyRecords.get(id);if(!record)return;
  this.selected=id;this.focusedId=record.parent?record.parent.id:id;this.followTargetId=id;this.camera.referenceUp=bodyPole(record.parent||record.body);this.camera.distance=record.body.radiusM*5.5;this.setCameraTarget(record.position);this.reset();
  if(notify)this.onPick(id);
 }
 focusStar(id,notify=true){
  const star=this.system?.stars?.find(item=>item.id===id);if(!star)return;
  const center=this.positions.get(id)||star.positionM||[0,0,0];
  const hosted=(this.system.planets||[]).filter(planet=>planet.hostStarId===id);
  let extent=star.radiusM*(star.isBlackHole?32:(String(star.spectralType||star.stellarClass||"").startsWith("O")?12:35));
  let feedingBlackHole=false;
  if(star.isBlackHole){
   const transfer=this.system?.binary?.massTransfer;
   feedingBlackHole=transfer?.blackHoleId===star.id&&transfer.feedingEnabled===true;
   const donor=feedingBlackHole?this.system.stars.find(item=>item.id===transfer.donorStarId):null;
   if(feedingBlackHole&&donor){
    const donorPosition=this.positions.get(donor.id)||donor.positionM||[0,0,0];
    const donorDistance=Math.hypot(donorPosition[0]-center[0],donorPosition[1]-center[1],donorPosition[2]-center[2]);
    const diskOuter=massTransferDiskOuterRadius(this.system,star,donor);
    // Frame the binary and Roche-limited disk together. A 90 Rs close-up
    // places the camera deep inside a disk whose size is set by the donor orbit.
    extent=Math.max(extent,diskOuter*1.25,donorDistance+donor.radiusM);
   }else{
    extent=Math.max(extent,star.radiusM*28*1.25);
   }
  }
  for(const planet of hosted){const point=this.positions.get(planet.id)||systemPlanetBarycenterPosition(this.system,planet),distance=Math.hypot(point[0]-center[0],point[1]-center[1],point[2]-center[2]);extent=Math.max(extent,distance+planet.radiusM);}
  for(const planet of this.system.planets||[]){
   const trojan=planet.trojanOrbit;
   if(!trojan||(!(trojan.innerStarIds||[]).includes(id)&&trojan.companionStarId!==id))continue;
   const point=this.positions.get(planet.id)||systemPlanetBarycenterPosition(this.system,planet);
   const distance=Math.hypot(point[0]-center[0],point[1]-center[1],point[2]-center[2]);
   extent=Math.max(extent,distance+planet.radiusM);
  }
  this.selected=id;this.focusedId=null;this.followTargetId=id;this.camera.referenceUp=[0,0,1];this.camera.distance=star.isBlackHole&&!feedingBlackHole?star.radiusM*90:extent*2.3;this.setCameraTarget(center);this.reset();
  if(notify)this.onPick(id);
 }
 beginPlanetDevelopment(id,notify=true){
  const record=this.bodyRecords.get(id);if(!record||!record.body.isHabitableCandidate)return false;
  this.animationPlaying=false;this.animationLastTimestamp=0;this.onAnimationUpdate(this.simulationElapsedDays,false);this.frame=0;
  this.planetModeId=id;this.camera.referenceUp=bodyPole(record.body);this.resize();this.planetRotation=0;this.surfaceSeaLevelNormalized=.5;this.selected=id;this.focusedId=id;this.followTargetId=id;this.camera.distance=record.body.radiusM*3.7;this.setCameraTarget(record.position);this.reset();this.drawOverlay(this.scene());if(notify)this.onPick(id);return true;
 }
 endPlanetDevelopment(notify=true){this.planetModeId=null;this.planetRotation=0;this.surfaceReady=false;this.focusSun(notify);}
 setPlanetAtmosphere(settings){const pressure=Number(settings&&settings.pressureBar),temperature=Number(settings&&settings.surfaceTemperatureK),body=this.bodyRecords.get(this.planetModeId)?.body,gravity=body&&body.surfaceGravityMS2>0?body.surfaceGravityMS2:9.81,temp=Math.max(230,Math.min(330,Number.isFinite(temperature)?temperature:288)),scaleHeightM=287.05*temp/gravity;this.planetAtmosphere={pressureBar:Math.max(.1,Math.min(5,Number.isFinite(pressure)?pressure:1)),surfaceTemperatureK:temp,scaleHeightM,topAltitudeM:12*scaleHeightM};this.reset();}
 focusSun(notify=true){
  if(!this.system)return;
  this.planetModeId=null;this.camera.referenceUp=[0,0,1];this.resize();
  this.selected=null;this.focusedId=null;this.followTargetId=null;
  const extent=Math.max(1,...this.system.planets.map(item=>Math.hypot(...(this.positions.get(item.id)||[0,0,0]))+item.radiusM),...(this.system.stars||[]).map(item=>Math.hypot(...(this.positions.get(item.id)||item.positionM||[0,0,0]))+item.radiusM));
  this.camera.distance=Math.min(this.maxDistance(),extent*2.3);
  this.camera.yaw=Math.PI/2;this.camera.pitch=70*Math.PI/180;this.setCameraTarget([0,0,0]);this.reset();
  if(notify)this.onPick(null);
 }
 selectPlanet(id){this.selected=id;if(this.overlay)this.drawOverlay(this.scene());}
 updateHover(clientX,clientY){
  if(!this.system||!this.overlay||this.planetModeId)return;
  const rect=this.canvas.getBoundingClientRect(),x=clientX-rect.left,y=clientY-rect.top,w=rect.width,h=rect.height;
  const {offset,forward,right,up}=cameraFrame(this.camera),cameraPosition=add(this.camera.target,mul(offset,this.camera.distance)),aspect=w/h,tan=Math.tan(55*Math.PI/360);
  let closest=22,candidate=null;
  for(const [id,record] of this.bodyRecords){
   if(record.parent){
    if(record.parent.id!==this.focusedId&&Math.hypot(cameraPosition[0]-(this.positions.get(record.parent.id)||[0,0,0])[0],cameraPosition[1]-(this.positions.get(record.parent.id)||[0,0,0])[1],cameraPosition[2]-(this.positions.get(record.parent.id)||[0,0,0])[2])<record.parent.radiusM*40)continue;
    const parentPosition=this.positions.get(record.parent.id),parentDistance=Math.hypot(cameraPosition[0]-parentPosition[0],cameraPosition[1]-parentPosition[1],cameraPosition[2]-parentPosition[2]);
    const moonDistance=Math.hypot(cameraPosition[0]-record.position[0],cameraPosition[1]-record.position[1],cameraPosition[2]-record.position[2]);
    const moonZoomedOut=moonDistance>Math.max(record.parent.radiusM*8,record.body.radiusM*18);
    if(parentDistance<record.parent.radiusM*40&&!moonZoomedOut)continue;
    const parentRel=sub(parentPosition,cameraPosition),parentDepth=dot(parentRel,forward);if(parentDepth<=0)continue;
    const parentX=(dot(parentRel,right)/(parentDepth*aspect*tan)*.5+.5)*w,parentY=(.5-dot(parentRel,up)/(parentDepth*tan)*.5)*h;
    if(Math.hypot(parentX-x,parentY-y)<=23)continue;
   }
   const rel=sub(record.position,cameraPosition),depth=dot(rel,forward);if(depth<=0)continue;
   const nx=dot(rel,right)/(depth*aspect*tan),ny=dot(rel,up)/(depth*tan),px=(nx*.5+.5)*w,py=(.5-ny*.5)*h,d=Math.hypot(px-x,py-y),target=record.parent?10:22;
   if(d<Math.min(closest,target)){closest=d;candidate=id;}
  }
  if(this.hovered!==candidate){this.hovered=candidate;this.canvas.style.cursor=candidate?"pointer":"crosshair";this.drawOverlay(this.scene());}
 }
 pickAt(clientX,clientY){
  if(!this.system||this.planetModeId)return;
  const rect=this.canvas.getBoundingClientRect(),x=clientX-rect.left,y=clientY-rect.top;
  const width=rect.width,height=rect.height;if(!width||!height)return;
  const {offset,forward,right,up}=cameraFrame(this.camera);
  const cameraPosition=add(this.camera.target,mul(offset,this.camera.distance));
  const aspect=width/height,tan=Math.tan(55*Math.PI/360),sx=(x/width*2-1)*aspect*tan,sy=(1-y/height*2)*tan;
  const ray=norm(add(forward,add(mul(right,sx),mul(up,sy))));
  // Stellar markers take priority over planet markers when their hit areas overlap.
  const projectMarker=point=>{
   const relative=sub(point,cameraPosition),depth=dot(relative,forward);
   if(depth<=0)return null;
   return[(dot(relative,right)/(depth*aspect*tan)*.5+.5)*width,(.5-dot(relative,up)/(depth*tan)*.5)*height];
  };
  let closestStarMarker=19,starMarkerCandidate=null;
  for(const star of this.system.stars||[]){
   const point=projectMarker(this.positions.get(star.id)||star.positionM||[0,0,0]);if(!point)continue;
   const distance=Math.hypot(point[0]-x,point[1]-y);
   if(distance<closestStarMarker){closestStarMarker=distance;starMarkerCandidate=star.id;}
  }
  if(starMarkerCandidate){this.focusStar(starMarkerCandidate);return;}
  const barycenter=this.system.stars?.length>1?(this.system.stellarHierarchy?.systemBarycenterPositionM||this.system.stellarHierarchy?.centralBarycenterPositionM):null;
  if(barycenter){const point=projectMarker(barycenter);if(point&&Math.hypot(point[0]-x,point[1]-y)<11){this.focusSun();return;}}
  // Give visible planet indicators first refusal on distant clicks.
  let closestPlanetMarker=23,planetMarkerCandidate=null;
  for(const planet of this.system.planets){
   const planetPosition=this.positions.get(planet.id),distanceToPlanet=Math.hypot(cameraPosition[0]-planetPosition[0],cameraPosition[1]-planetPosition[1],cameraPosition[2]-planetPosition[2]);
   if(distanceToPlanet<planet.radiusM*25)continue;
   const relative=sub(planetPosition,cameraPosition),depth=dot(relative,forward);if(depth<=0)continue;
   const px=(dot(relative,right)/(depth*aspect*tan)*.5+.5)*width,py=(.5-dot(relative,up)/(depth*tan)*.5)*height;
   const markerDistance=Math.hypot(px-x,py-y);
   if(markerDistance<closestPlanetMarker){closestPlanetMarker=markerDistance;planetMarkerCandidate=planet.id;}
  }
  if(planetMarkerCandidate){this.focusPlanet(planetMarkerCandidate);return;}
  for(const planet of this.system.planets){
   const parentPosition=this.positions.get(planet.id),parentDistance=Math.hypot(cameraPosition[0]-parentPosition[0],cameraPosition[1]-parentPosition[1],cameraPosition[2]-parentPosition[2]);
   const moonEntries=(planet.moons||[]).map(moon=>({moon,position:this.positions.get(moon.id)})).filter(item=>item.position);
   const closestMoonDistance=Math.min(Infinity,...moonEntries.map(item=>Math.hypot(cameraPosition[0]-item.position[0],cameraPosition[1]-item.position[1],cameraPosition[2]-item.position[2])));
   const moonZoomedOut=closestMoonDistance>Math.max(planet.radiusM*8,Math.min(...moonEntries.map(item=>item.moon.radiusM||1))*18);
   const parentRelative=sub(parentPosition,cameraPosition),parentDepth=dot(parentRelative,forward);
   if(parentDepth>0){
    const parentX=(dot(parentRelative,right)/(parentDepth*aspect*tan)*.5+.5)*width,parentY=(.5-dot(parentRelative,up)/(parentDepth*tan)*.5)*height;
    if(Math.hypot(parentX-x,parentY-y)<=23)continue;
   }
   let closest=10,moonCandidate=null;
   for(const {moon,position} of moonEntries){
    const relative=sub(position,cameraPosition),depth=dot(relative,forward);if(depth<=0)continue;
    const nx=dot(relative,right)/(depth*aspect*tan),ny=dot(relative,up)/(depth*tan),px=(nx*.5+.5)*width,py=(.5-ny*.5)*height,distance=Math.hypot(px-x,py-y);
    if(distance<closest){closest=distance;moonCandidate=moon.id;}
   }
   if(moonCandidate){this.focusPlanet(moonCandidate);return;}
  }
  let nearest=Infinity,selected=null;
  const intersects=(center,radius)=>{
   const oc=sub(cameraPosition,center),b=oc[0]*ray[0]+oc[1]*ray[1]+oc[2]*ray[2],c=oc[0]*oc[0]+oc[1]*oc[1]+oc[2]*oc[2]-radius*radius,disc=b*b-c;
   if(disc<0)return Infinity;const root=Math.sqrt(disc),near=-b-root,far=-b+root;return near>0?near:(far>0?far:Infinity);
  };
  for(const star of this.system.stars){const starDistance=intersects(this.positions.get(star.id)||star.positionM||[0,0,0],star.radiusM);if(starDistance<nearest){nearest=starDistance;selected=star.id;}}
  // Moons are selected through their explicit focused-planet screen markers only.
  // Their tiny physical spheres must not steal clicks intended for distant planets.
  for(const [id,record] of this.bodyRecords){
   if(record.parent)continue;
   const distance=intersects(record.position,record.body.radiusM);
   if(distance<nearest){nearest=distance;selected=id;}
  }
  if(selected===null){
   const project=point=>{
    const relative=sub(point,cameraPosition),depth=relative[0]*forward[0]+relative[1]*forward[1]+relative[2]*forward[2];
    if(depth<=0)return null;
    const nx=(relative[0]*right[0]+relative[1]*right[1]+relative[2]*right[2])/(depth*aspect*tan);
    const ny=(relative[0]*up[0]+relative[1]*up[1]+relative[2]*up[2])/(depth*tan);
    return[(nx*.5+.5)*width,(.5-ny*.5)*height];
   };
   let closest=Infinity,candidate=null;
   const visibleBodies=[...Array.from(this.bodyRecords,([id,record])=>{
    if(!record.parent)return{id,position:record.position,radius:23};
    if(record.parent.id!==this.focusedId)return null;
    const parentPosition=this.positions.get(record.parent.id),parentDistance=Math.hypot(cameraPosition[0]-parentPosition[0],cameraPosition[1]-parentPosition[1],cameraPosition[2]-parentPosition[2]);
    const moonDistance=Math.hypot(cameraPosition[0]-record.position[0],cameraPosition[1]-record.position[1],cameraPosition[2]-record.position[2]);
    const moonZoomedOut=moonDistance>Math.max(record.parent.radiusM*8,record.body.radiusM*18);
    return parentDistance>=record.parent.radiusM*40||moonZoomedOut?{id,position:record.position,radius:10}:null;
   }).filter(Boolean)];
   const bodies=[...(this.system.stars||[]).map(star=>({id:star.id,position:this.positions.get(star.id)||star.positionM||[0,0,0],radius:22})),...visibleBodies];
   for(const body of bodies){const point=project(body.position);if(!point)continue;const distance=Math.hypot(point[0]-x,point[1]-y);if(distance<body.radius&&distance<closest){closest=distance;candidate=body.id;}}
   selected=candidate;
  }
  if(selected==="sun"||selected==="barycenter")this.focusSun();
  else if(selected&&this.system.stars.some(star=>star.id===selected))this.focusStar(selected);
  else if(selected)this.focusPlanet(selected);
 }
 resetView(){this.focusSun();}
 setAnimationPlaying(playing){
  const next=Boolean(playing)&&Boolean(this.system)&&!this.planetModeId;
  this.animationPlaying=next;this.animationLastTimestamp=next?performance.now():0;this.frame=0;
  this.onAnimationUpdate(this.simulationElapsedDays,this.animationPlaying);this.reset();
 }
 setAnimationSpeed(daysPerSecond){const value=Number(daysPerSecond);if(Number.isFinite(value)&&value>0)this.animationDaysPerSecond=Math.max(.01,Math.min(1000,value));}
 setObjectRotation(enabled){this.objectRotationEnabled=Boolean(enabled);this.reset();}
 animationStatus(){return{playing:this.animationPlaying,daysPerSecond:this.animationDaysPerSecond,objectRotation:this.objectRotationEnabled,elapsedDays:this.simulationElapsedDays};}
 advanceSimulation(timestamp){
  if(!this.animationPlaying)return;
  const now=Number(timestamp)||performance.now();
  if(!this.animationLastTimestamp)this.animationLastTimestamp=now;
  const delta=Math.max(0,Math.min(.25,(now-this.animationLastTimestamp)/1000));this.animationLastTimestamp=now;
  if(delta>0){this.simulationElapsedDays+=delta*this.animationDaysPerSecond;this.updateAnimatedPositions();this.onAnimationUpdate(this.simulationElapsedDays,true);}
 }
 objectSpinAngle(body){
  if(this.objectRotationEnabled&&body.tidallyLocked){
   const record=this.bodyRecords.get(body.id);
   if(record?.parent){
    const position=this.positions.get(body.id)||record.position;
    const parentPosition=this.positions.get(record.parent.id)||record.parent.positionM||[0,0,0];
    // Point the moon's local +X longitude toward its parent in the moon's
    // inclined orbital frame, rather than measuring longitude in world XY.
    const basis=equatorialBasis(moonPole(record.parent,body));
    const towardParent=norm(sub(parentPosition,position));
    return Math.atan2(dot(towardParent,basis.north),dot(towardParent,basis.east));
   }
  }
  if(!this.animationPlaying||!this.objectRotationEnabled)return this.planetModeId===body.id?this.planetRotation:0;
  const periodHours=Number(body.rotationPeriodHours);
  if(!Number.isFinite(periodHours)||periodHours<=0)return 0;
  const rotations=(this.simulationElapsedDays*24/periodHours)%1;
  return (rotations+1)%1*Math.PI*2;
 }
 updateAnimatedPositions(){
  if(!this.system)return;
  const previousFollowPosition=this.followTargetId?this.positions.get(this.followTargetId):null;
  const followOffset=previousFollowPosition?sub(this.camera.baseTarget,previousFollowPosition):[0,0,0];
  const stars=this.system.stars||[],hierarchy=this.system.stellarHierarchy,starPositions={};
  if(hierarchy?.levels?.length){
   for(const star of stars)starPositions[star.id]=[0,0,0];
   for(const level of hierarchy.levels){
    const ids=level.innerStarIds||[],companion=stars.find(star=>star.id===level.companionStarId);if(!ids.length||!companion)continue;
    const innerMass=ids.reduce((sum,id)=>sum+(stars.find(star=>star.id===id)?.massKg||0),0),companionMass=companion.massKg,total=innerMass+companionMass;
    if(!(innerMass>0&&total>0))continue;
    const periodDays=(Number(level.orbitalPeriodSeconds)||0)/86400,mean=(((Number(level.meanAnomalyAtEpochDeg)||0)+(periodDays>0?360*this.simulationElapsedDays/periodDays:0))%360)*DEG,e=Math.max(0,Math.min(.95,Number(level.eccentricity)||0));
    let E=mean;for(let i=0;i<8;i++)E-=(E-e*Math.sin(E)-mean)/(1-e*Math.cos(E));
    const axis=(Number(level.semiMajorAxisAU)||0)*149597870700,x=axis*(Math.cos(E)-e),y=axis*Math.sqrt(1-e*e)*Math.sin(E),relative=[x,y,0],innerShift=relative.map(v=>-v*companionMass/total);
    for(const id of ids)starPositions[id]=(starPositions[id]||[0,0,0]).map((v,i)=>v+innerShift[i]);
    starPositions[companion.id]=relative.map(v=>v*innerMass/total);
   }
  }else if(this.system.binary&&stars.length>1){
   const binary=this.system.binary,periodDays=(Number(binary.orbitalPeriodSeconds)||0)/86400,phase=((Number(binary.meanAnomalyAtEpochDeg)||0)+(periodDays>0?360*this.simulationElapsedDays/periodDays:0))%360;
   for(const star of stars)starPositions[star.id]=systemStarPosition(this.system,star,phase);
  }else for(const star of stars)starPositions[star.id]=star.positionM||[0,0,0];
  for(const star of stars)this.positions.set(star.id,starPositions[star.id]||star.positionM||[0,0,0]);
  const centerOfStars=ids=>{
   const group=(ids||[]).map(id=>stars.find(star=>star.id===id)).filter(Boolean),mass=group.reduce((sum,star)=>sum+star.massKg,0);
   return mass>0?group.reduce((sum,star)=>add(sum,mul(starPositions[star.id]||[0,0,0],star.massKg/mass)),[0,0,0]):[0,0,0];
  };
  const systemCenter=centerOfStars(stars.map(star=>star.id)),centralCenter=centerOfStars(hierarchy?.centralStarIds||stars.map(star=>star.id));
  for(const planet of this.system.planets||[]){
   const host=planet.hostStarId&&stars.find(star=>star.id===planet.hostStarId);
   const orbitCenter=planet.orbitingGroup==="central"&&hierarchy?.centralStarIds?.length?centralCenter:host?(starPositions[host.id]||[0,0,0]):systemCenter;
   const orbitalPeriodDays=(Number(planet.orbitalPeriodYears)||0)*365.25,planetMean=((Number(planet.meanAnomalyAtEpochDeg)||0)+(orbitalPeriodDays>0?360*this.simulationElapsedDays/orbitalPeriodDays:0))%360;
   const planetBarycenter=planet.trojanOrbit
    ?(trojanPlanetPosition(this.system,planet,starPositions)||add(orbitCenter,position(planet,planetMean)))
    :add(orbitCenter,position(planet,planetMean));
   const pair=planet.mutualBinary,pairPeriodDays=(Number(pair?.orbitalPeriodSeconds)||0)/86400,pairMean=((Number(pair?.meanAnomalyAtEpochDeg)||0)+(pairPeriodDays>0?360*this.simulationElapsedDays/pairPeriodDays:0))%360;
   const planetPhysical=add(planetBarycenter,mutualPairOffset(planet,pairMean));
   const satellites=(planet.moons||[]).filter(moon=>!moon.orbitAroundMutualPair),satelliteMass=planet.massKg+satellites.reduce((sum,moon)=>sum+(moon.massKg||0),0);
   let satelliteWeighted=[0,0,0];
   for(const moon of satellites){
    const periodDays=Number(moon.orbitalPeriodDays)||0,mean=((Number(moon.meanAnomalyAtEpochDeg)||0)+(periodDays>0?360*this.simulationElapsedDays/periodDays:0))%360;
    satelliteWeighted=add(satelliteWeighted,mul(moonOffset(planet,moon,mean),(moon.massKg||0)/Math.max(satelliteMass,1)));
   }
   const planetPosition=sub(planetPhysical,satelliteWeighted);
   this.positions.set(planet.id,planetPosition);
   const planetRecord=this.bodyRecords.get(planet.id);if(planetRecord)planetRecord.position=planetPosition;
   for(const moon of planet.moons||[]){
    const periodDays=Number(moon.orbitalPeriodDays)||0,mean=(Number(moon.meanAnomalyAtEpochDeg)||0)+(periodDays>0?360*this.simulationElapsedDays/periodDays:0);
    // Ordinary moons are positioned relative to the reflex-displaced planet.
     const moonCenter=moon.orbitAroundMutualPair?planetBarycenter:planetPosition;
    const moonPosition=add(moonCenter,moonOffset(planet,moon,mean));
    this.positions.set(moon.id,moonPosition);
    const moonRecord=this.bodyRecords.get(moon.id);if(moonRecord)moonRecord.position=moonPosition;
   }
  }
  if(this.followTargetId){const target=this.positions.get(this.followTargetId);if(target){this.camera.baseTarget=add(target,followOffset);this.updateFraming();}}
 }
 setAtmospherePreview(v){this.atmosphere=Boolean(v);this.reset();}
  setVolumetricAccretionDisk(value){this.volumetricAccretionDisk=Boolean(value);this.reset();}
 setBlackHoleQuality(value){this.blackHoleQuality=Math.max(0,Math.min(1,Number(value)||0));this.maxSamples=Math.round(64+64*this.blackHoleQuality);this.resize();this.reset();}
 setNightSideDarkness(value){this.nightSideDarkness=Math.max(0,Math.min(100,Number(value)||0));this.reset();}
 setExposureModifier(value){this.exposureModifier=Math.max(-2,Math.min(2,Number(value)||0));this.reset();}
 setOrbitalGuidesVisible(value){this.orbitalGuidesVisible=Boolean(value);this.drawOverlay(this.scene());}
 scene(){
  if(!this.system)return{data:new Float32Array(this.maxBodies*16),count:0,camera:[0,0,8],right:[1,0,0],up:[0,1,0],forward:[0,0,-1],scale:1,starRay:[0,0,-8],starRadius:0};
  const t=this.camera.target,{offset:dir,forward,right,up}=cameraFrame(this.camera),cameraPos=add(t,mul(dir,this.camera.distance)),scale=Math.max(this.camera.distance/8,1),camera=mul(sub(cameraPos,t),1/scale),pixelScale=this.canvas.height/Math.tan(55*Math.PI/360),data=new Float32Array(this.maxBodies*24);
  let count=0;
  const pushSphere=(center,radius,albedo,atmosphere=[0,0,0,0],emission=[0,0,0,0],material=[0,0,0,0],rotation=0,spinAxis=[0,0,1])=>{
   if(count>=this.maxBodies)return;
   const c=mul(sub(center,t),1/scale),j=count++*24;
   data.set([c[0],c[1],c[2],radius/scale],j);data.set([albedo[0],albedo[1],albedo[2],albedo.length>3?albedo[3]:0],j+4);data.set(emission,j+8);data.set(atmosphere,j+12);data.set(material,j+16);data.set([rotation,spinAxis[0],spinAxis[1],spinAxis[2]],j+20);
  };
  for(const star of this.system.stars){
   const position=this.positions.get(star.id)||star.positionM||[0,0,0],luminosity=Number(star.luminositySolar)||1,temp=Number(star.effectiveTemperatureK)||5772;
   if(star.isBlackHole){
    const rs=star.radiusM,spin=Number(star.spinDimensionless??this.system.blackHole?.spinDimensionless)||0;
    const transfer=this.system.binary?.massTransfer;
    const isFeeding=transfer?.blackHoleId===star.id&&transfer.feedingEnabled===true;
    const inner=isFeeding?(Number(star.iscoRadiusM)||BlackHolePhysics.iscoRadiusInGravitationalRadii(spin)*0.5*rs):rs*3;
    const donor=isFeeding?this.system.stars.find(item=>item.id===transfer.donorStarId):null;
    const outer=isFeeding?massTransferDiskOuterRadius(this.system,star,donor):rs*28;
    // Keep these adjacent and first in the sphere buffer: lensRay uses slot 0/1.
    // The disk remains visible even when the event horizon is sub-pixel.
    pushSphere(position,rs,[0,0,0],[0,0,0,0],[0,0,0,0],[14,0,0,0]);
    const diskSpinRate=isFeeding?24.0:0.25;const diskRotation=this.animationPlaying?this.simulationElapsedDays*diskSpinRate:0;const eddingtonRatio=Number(transfer?.accretionState?.eddingtonRatio)||0;pushSphere(position,inner,[1,0.48,0.20,outer/scale],[0,0,1,1],[0,0,0,0],[15,stableBodySeed(star.id),isFeeding?spin:0,eddingtonRatio],diskRotation);
   }else{
    const tint=star.isBrownDwarf?[.68,.40,.29]:temp>7500?[.78,.86,1]:temp>6000?[1,1,.91]:temp>4500?[1,.82,.66]:[1,.62,.40];
    pushSphere(position,star.radiusM,tint,[0,0,0,0],[70*luminosity,60*luminosity,48*luminosity,0],[0,0,0,luminosity]);
   }
  }
  // The stream and jets are drawn as continuous projected light trails in the overlay,
  // rather than isolated emissive spheres that read as dotted beads.
  const developmentRecord=this.planetModeId?this.bodyRecords.get(this.planetModeId):null;
  const developmentMoon=developmentRecord?.parent?developmentRecord.body:null;
  for(let planetIndex=0;planetIndex<this.system.planets.length;planetIndex++){
   const planet=this.system.planets[planetIndex];
   if(developmentMoon)continue;
   if(this.planetModeId&&planet.id!==this.planetModeId)continue;
   const appearance=planetAppearance(planet,planetIndex);
   const pos=this.positions.get(planet.id);let albedo=planet.isHabitableCandidate?[.12,.48,.2]:[.28,.27,.24];
   if(planet.isHabitableMoonHost)albedo=[.18,.46,.22];else if(!planet.isHabitableCandidate){if(planet.classification==="Super-Earth")albedo=[.35,.31,.25];else if(planet.classification==="Mini-Neptune")albedo=[.38,.48,.56];else if(planet.classification==="Gas giant")albedo=[.62,.43,.29];else if(planet.classification==="Ice giant")albedo=[.27,.47,.62];}
   
   if(!pos||pos.length<3||!pos.every(Number.isFinite))continue;
    const dist=Math.hypot(cameraPos[0]-pos[0],cameraPos[1]-pos[1],cameraPos[2]-pos[2]);
   // Keep off-camera planets in the scene as shadow casters. Camera rays
   // cannot hit a body behind the eye, but direct-light rays still can.
   const planetPixelDiameter=dist>0?planet.radiusM*pixelScale/dist:0;
   let atmosphere=this.atmosphere?appearance.atmosphere.slice():[0,0,0,0],atmosphereType=appearance.atmosphereType;
   if(this.atmosphere&&this.planetModeId===planet.id){atmosphere=[this.planetAtmosphere.topAltitudeM/planet.radiusM,this.planetAtmosphere.scaleHeightM/planet.radiusM,this.planetAtmosphere.pressureBar,0];atmosphereType=1;}
   else if(this.atmosphere&&dist<planet.radiusM*80&&atmosphereType===0){const height=287.05*288/Math.max(.1,planet.surfaceGravityMS2);atmosphere=[12*height/planet.radiusM,height/planet.radiusM,1,0];atmosphereType=1;}
   const surfaceBody=this.planetModeId===planet.id&&this.surfaceReady;
   const developedSurface=!surfaceBody?this.developedPlanetSurfaces?.get(planet.id):null;
   const feature=surfaceBody||developedSurface?0:appearance.feature;
   const material=[feature,appearance.seed,atmosphereType,appearance.surfaceParameter];
   const spin=this.objectSpinAngle(planet),spinAxis=bodyPole(planet);
   if(planetPixelDiameter>=1){
    if(surfaceBody){albedo=[...albedo,0];pushSphere(pos,planet.radiusM,albedo,atmosphere,[0,0,0,1],material,spin,spinAxis);}
    else if(developedSurface){albedo=[...albedo,developedSurface.slot+1];pushSphere(pos,planet.radiusM,albedo,atmosphere,[0,0,0,1],material,spin,spinAxis);}
    else pushSphere(pos,planet.radiusM,albedo,atmosphere,[0,0,0,0],material,spin,spinAxis);
   }
   for(const moon of planet.moons||[]){
    const titanLike=moon.moonType==="titan-like",habitableMoon=moon.moonType==="habitable-terrestrial";
    const moonPos=this.positions.get(moon.id);
    let moonAlbedo=titanLike?[.28,.16,.075]:habitableMoon?moon.surfacePalette?.renderClass===1?[.34,.12,.36]:moon.surfacePalette?.renderClass===2?[.24,.27,.22]:moon.surfacePalette?.renderClass===3?[.26,.25,.21]:[.12,.48,.20]:moon.moonType==="water-world"?[.10,.34,.52]:moon.moonType==="atmosphere-bearing"?[.34,.39,.43]:moon.moonType==="europa"?[.67,.76,.82]:moon.moonType==="ganymede"?[.48,.56,.61]:moon.moonType==="callisto"?[.34,.39,.43]:moon.moonType==="enceladus"?[.86,.90,.94]:moon.material==="icy"?[.55,.67,.78]:moon.moonType==="asteroid"?[.38,.35,.3]:[.48,.45,.4];
    const moonFeature=titanLike?15:habitableMoon?40+Math.max(0,Math.min(3,Number(moon.surfacePalette?.renderClass)||0)):moon.moonType==="water-world"?40:moon.moonType==="atmosphere-bearing"?15:moon.moonType==="europa"?24:moon.moonType==="ganymede"?25:moon.moonType==="callisto"?26:moon.moonType==="enceladus"?27:moon.material==="icy"?2:moon.moonType==="asteroid"?3:1;
    const moonAtmosphere=this.atmosphere&&((Number(moon.atmospherePressureBar)>0&&Number(moon.atmosphereScaleHeightM)>0)||habitableMoon)?[moon.atmosphereTopAltitudeM/moon.radiusM,moon.atmosphereScaleHeightM/moon.radiusM,moon.atmospherePressureBar,0]:[0,0,0,0];
    // Keep moons behind the camera as shadow casters, but omit bodies too
    // small to have a meaningful projected silhouette.
    if(moonPos&&moonPos.length>=3&&moonPos.every(Number.isFinite)){
     const moonDistance=Math.hypot(cameraPos[0]-moonPos[0],cameraPos[1]-moonPos[1],cameraPos[2]-moonPos[2]);
     const moonPixelDiameter=moonDistance>0?moon.radiusM*pixelScale/moonDistance:0;
     if(moonPixelDiameter>=1)pushSphere(moonPos,moon.radiusM,moonAlbedo,moonAtmosphere,[0,0,0,0],[moonFeature,stableBodySeed(moon.id),moon.atmosphereType||0,0],this.objectSpinAngle(moon),moonPole(planet,moon));
    }
   }
   if(planet.rings&&count<this.maxBodies){
    const ring=planet.rings,center=mul(sub(pos,t),1/scale),normal=ringNormal(planet,ring),j=count++*24;
    data.set([center[0],center[1],center[2],ring.innerRadiusM/scale],j);data.set([ring.albedo[0],ring.albedo[1],ring.albedo[2],ring.outerRadiusM/scale],j+4);data.set([0,0,0,0],j+8);data.set([normal[0],normal[1],normal[2],1],j+12);
    // material.z is normal optical depth; material.w retains legacy opacity metadata.
    data.set([appearance.feature,appearance.seed,ring.opticalDepth,ring.opacity],j+16);data.set([0,0,0,0],j+20);
   }
  }
  if(developmentMoon){
   const moon=developmentMoon,pos=this.positions.get(moon.id),surfaceBody=this.surfaceReady;
   const moonDepth=pos?dot(sub(pos,cameraPos),forward):-1;
   const moonPixelDiameter=moonDepth>0?moon.radiusM*pixelScale/moonDepth:0;
   if(moonPixelDiameter>=1){
    const developedSurface=!surfaceBody?this.developedPlanetSurfaces?.get(moon.id):null;
    const atmosphere=this.atmosphere?[this.planetAtmosphere.topAltitudeM/moon.radiusM,this.planetAtmosphere.scaleHeightM/moon.radiusM,this.planetAtmosphere.pressureBar,0]:[0,0,0,0];
    const material=[surfaceBody||developedSurface?0:40+Math.max(0,Math.min(3,Number(moon.surfacePalette?.renderClass)||0)),stableBodySeed(moon.id),1,0];
    const albedo=surfaceBody?[.12,.48,.20,0]:developedSurface?[.12,.48,.20,developedSurface.slot+1]:[.12,.48,.20];
    const spin=this.objectSpinAngle(moon),spinAxis=developmentRecord?.parent?moonPole(developmentRecord.parent,moon):[0,0,1];
    if(surfaceBody||developedSurface)pushSphere(pos,moon.radiusM,albedo,atmosphere,[0,0,0,1],material,spin,spinAxis);
    else pushSphere(pos,moon.radiusM,albedo,atmosphere,[0,0,0,0],material,spin,spinAxis);
   }
  }
  return{data,count,camera,right,up,forward,scale,starRay:mul(cameraPos,-1/scale),starRadius:Math.max(...this.system.stars.map(star=>star.radiusM))/scale};
 }
 drawOverlay(scene){
  if(!this.overlay)return;
  const canvas=this.overlay,ctx=canvas.getContext("2d");
  if(!ctx)return;
  const w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);
  if(!this.system||this.planetModeId)return;
  const target=this.camera.target,{offset,forward,right,up}=cameraFrame(this.camera);
  const cameraPos=add(target,mul(offset,this.camera.distance)),aspect=w/h,tan=Math.tan(55*Math.PI/360);
  const project=point=>{
   const rel=mul(sub(point,cameraPos),1/scene.scale),depth=rel[0]*forward[0]+rel[1]*forward[1]+rel[2]*forward[2];
   if(depth<=0)return null;
   const nx=(rel[0]*right[0]+rel[1]*right[1]+rel[2]*right[2])/(depth*aspect*tan);
   const ny=(rel[0]*up[0]+rel[1]*up[1]+rel[2]*up[2])/(depth*tan);
   return[(nx*.5+.5)*w,(.5-ny*.5)*h];
  };
  const orbitStars=this.system.stars||[],orbitHierarchy=this.system.stellarHierarchy;
  const orbitGroupCenter=ids=>{
   const group=(ids||[]).map(id=>orbitStars.find(star=>star.id===id)).filter(Boolean),mass=group.reduce((sum,star)=>sum+star.massKg,0);
   return mass>0?group.reduce((center,star)=>add(center,mul(this.positions.get(star.id)||star.positionM||[0,0,0],star.massKg/mass)),[0,0,0]):[0,0,0];
  };
  const animatedOrbitSystemCenter=orbitGroupCenter(orbitStars.map(star=>star.id));
  const animatedOrbitCentralCenter=orbitGroupCenter(orbitHierarchy?.centralStarIds||orbitStars.map(star=>star.id));
  const animatedPlanetBarycenter=planet=>{
   const host=planet.hostStarId&&orbitStars.find(star=>star.id===planet.hostStarId);
   const anchor=planet.orbitingGroup==="central"&&orbitHierarchy?.centralStarIds?.length?animatedOrbitCentralCenter:host?(this.positions.get(host.id)||host.positionM||[0,0,0]):animatedOrbitSystemCenter;
   const periodDays=(Number(planet.orbitalPeriodYears)||0)*365.25;
   const mean=((Number(planet.meanAnomalyAtEpochDeg)||0)+(periodDays>0?360*this.simulationElapsedDays/periodDays:0))%360;
   return add(anchor,position(planet,mean));
  };
  if(this.orbitalGuidesVisible){
  const seenPairs=new Set();
  for(const planet of this.system.planets){
   const pair=planet.mutualBinary;if(!pair||seenPairs.has(pair.id))continue;seenPairs.add(pair.id);
   const pairCenter=animatedPlanetBarycenter(planet),center=project(pairCenter);
   if(!center)continue;
   const partner=this.system.planets.find(item=>item.id===pair.partnerId);
   const pairPeriodDays=(Number(pair.orbitalPeriodSeconds)||0)/86400;
   const pairMean=((Number(pair.meanAnomalyAtEpochDeg)||0)+(pairPeriodDays>0?360*this.simulationElapsedDays/pairPeriodDays:0))%360;
   for(const body of [planet,partner].filter(Boolean)){
    ctx.strokeStyle=pair.type==="dwarf-planet-binary"?"rgba(124,190,214,.46)":"rgba(201,171,128,.48)";
    ctx.lineWidth=Math.max(.8,w/1800);ctx.beginPath();let drawing=false;
    for(let k=0;k<=120;k++){
     const phase=pairMean+k*3;
     const point=project(add(pairCenter,mutualPairOffset(body,phase)));
     if(!point){drawing=false;continue;}if(!drawing){ctx.moveTo(point[0],point[1]);drawing=true;}else ctx.lineTo(point[0],point[1]);
    }
    ctx.stroke();
   }
  }
  if(this.system.stellarHierarchy?.levels?.length){
   ctx.strokeStyle="rgba(173,190,201,.28)";ctx.lineWidth=Math.max(.7,w/1600);
   for(const level of this.system.stellarHierarchy.levels){
    const innerIds=level.innerStarIds||[];
    const innerMass=innerIds.reduce((sum,id)=>sum+(this.system.stars.find(star=>star.id===id)?.massKg||0),0);
    const drawHierarchyPath=pointAt=>{
     ctx.beginPath();let drawing=false;
     for(let k=0;k<=240;k++){const point=project(pointAt(k*1.5));if(!point){drawing=false;continue;}if(!drawing){ctx.moveTo(point[0],point[1]);drawing=true;}else ctx.lineTo(point[0],point[1]);}
     ctx.stroke();
    };
    const companion=this.system.stars.find(star=>star.id===level.companionStarId);
    if(companion)drawHierarchyPath(phase=>hierarchicalStarPositionMap(this.system,phase,level.id)?.[companion.id]||companion.positionM||[0,0,0]);
    if(innerMass>0)drawHierarchyPath(phase=>{
     const positions=hierarchicalStarPositionMap(this.system,phase,level.id);let center=[0,0,0];
     for(const id of innerIds){const star=this.system.stars.find(item=>item.id===id);if(star)center=add(center,mul(positions?.[id]||star.positionM||[0,0,0],star.massKg/innerMass));}
     return center;
    });
   }
  }else if(this.system.binary){
   ctx.strokeStyle="rgba(173,190,201,.28)";ctx.lineWidth=Math.max(.7,w/1600);
   for(const star of this.system.stars){
    ctx.beginPath();let drawing=false;
    for(let k=0;k<=240;k++){const point=project(systemStarPosition(this.system,star,k*1.5));if(!point){drawing=false;continue;}if(!drawing){ctx.moveTo(point[0],point[1]);drawing=true;}else ctx.lineTo(point[0],point[1]);}
    ctx.stroke();
   }
  }
  }
  // Build projected opaque silhouettes once. Star optics are composited on a
  // 2D overlay, so these cutout circles provide the depth masking that the
  // overlay itself does not receive from the WebGPU renderer.
  const overlayOccluders=[];
  const addOverlayOccluder=(id,position,radius,isBlackHole=false)=>{
   if(!position||!(radius>0))return;
   const relative=mul(sub(position,cameraPos),1/scene.scale);
   const depth=dot(relative,forward);
   if(depth<=0)return;
   const point=project(position);if(!point)return;
   const physicalRadius=radius*(isBlackHole?2.6:1);
   // Match the projected tangent silhouette used by ray/sphere intersection.
   // radius/depth is only the small-angle approximation and undershoots the
   // visible limb at close range, leaving a thin strip for the star overlay.
   const depthSquared=depth*depth, radiusSquared=(physicalRadius/scene.scale)**2;
   const tangentDepth=Math.sqrt(Math.max(depthSquared-radiusSquared,1e-12));
   const projectedRadius=(physicalRadius/scene.scale)/(tangentDepth*tan)*h*.5+0.75;
   if(projectedRadius>0.15)overlayOccluders.push({id,point,depth,radius:projectedRadius});
  };
  for(const body of this.system.stars){
   const position=this.positions.get(body.id)||systemStarPosition(this.system,body);
   addOverlayOccluder(body.id,position,body.radiusM,!!body.isBlackHole);
  }
  for(const planet of this.system.planets||[]){
   addOverlayOccluder(planet.id,this.positions.get(planet.id)||planet.positionM,planet.radiusM);
   for(const moon of planet.moons||[])addOverlayOccluder(moon.id,this.positions.get(moon.id),moon.radiusM);
  }
  for(let starIndex=0;starIndex<this.system.stars.length;starIndex++){
   const star=this.system.stars[starIndex],starPoint=project(this.positions.get(star.id)||systemStarPosition(this.system,star));
   if(!starPoint||starPoint[0]<0||starPoint[0]>w||starPoint[1]<0||starPoint[1]>h)continue;
   // Black holes are rendered by their own lensing/accretion treatment, never as glowing stars.
   const isMassTransferDonor=this.system?.binary?.massTransfer?.donorStarId===star.id;if(!star.isBlackHole){
   const spectral=String(star.spectralType||star.stellarClass||star.stellarType||"").toUpperCase();
   const spectralClass=spectral.match(/[OBAFGKM]/)?.[0]||"G";
   const starRadiusSolar=Math.max(.01,(star.radiusM||6.957e8)/6.957e8);
   const luminosity=Math.max(.001,Number(star.luminositySolar)||1);
   const classScale={O:1.8,B:1.55,A:1.3,F:1.12,G:1,M:.78,K:.88}[spectralClass]||1;
   const starColor={O:"170,205,255",B:"190,218,255",A:"220,232,255",F:"255,244,220",G:"255,211,145",K:"255,165,105",M:"255,105,85"}[spectralClass]||"255,211,145";
   // Scale the optical effect by the star's actual apparent disk size.
   const rel=mul(sub(this.positions.get(star.id)||systemStarPosition(this.system,star),cameraPos),1/scene.scale);
   const depth=rel[0]*forward[0]+rel[1]*forward[1]+rel[2]*forward[2];
   const apparentRadius=depth>0?(star.radiusM/scene.scale)/(depth*tan)*h*.5:0;
   const smooth=(edge0,edge1,value)=>{const t=Math.max(0,Math.min(1,(value-edge0)/(edge1-edge0)));return t*t*(3-2*t);};
   // Treat the optical effects as one continuous zoom transition:
   // unresolved halo -> resolved diffraction -> a subtle photospheric corona.
   // Keep diffraction visible farther into the unresolved-star range.
   // Its fade now tracks apparent photosphere size rather than dropping out early.
   const approach=smooth(.12,4.5,apparentRadius);
   const closeFade=1-smooth(18,68,apparentRadius);
   const coronaBlend=smooth(22,64,apparentRadius);
   const diffraction=approach*closeFade*(1-.18*coronaBlend);
   const bloomRadius=Math.max(15,Math.min(76,(18+12*Math.sqrt(starRadiusSolar)+5*Math.log10(1+luminosity))*classScale));
   const bloomStrength=Math.max(.65,Math.min(1.8,.78+.28*Math.log10(1+luminosity)+.10*Math.sqrt(starRadiusSolar)));
   ctx.save();
   // Exclude the star's own photosphere and every nearer opaque body from
   // all screen-space optical effects. This prevents halos and diffraction
   // from appearing over foreground planets, moons, companion stars or the BH.
   // Intersect separate cutout masks. Combining overlapping silhouettes in
   // one even-odd path makes them XOR, which re-opens the overlap and leaks
   // the star halo through planet/moon silhouettes.
   const clipOutsideCircle=(point,radius)=>{
    ctx.beginPath();
    ctx.rect(0,0,w,h);
    ctx.moveTo(point[0]+radius,point[1]);
    ctx.arc(point[0],point[1],radius,0,Math.PI*2,true);
    ctx.clip("evenodd");
   };
   if(apparentRadius>0.15)clipOutsideCircle(starPoint,apparentRadius*1.012);
   for(const occluder of overlayOccluders){
    if(occluder.id===star.id||occluder.depth>=depth)continue;
    clipOutsideCircle(occluder.point,occluder.radius);
   }
   ctx.globalCompositeOperation="lighter";
   // The point-source halo should yield to diffraction before the stellar disk
   // becomes large enough for the corona transition to begin.
   const distantBloom=1-smooth(2,12,apparentRadius);
   const blackHole=this.system.stars.find(item=>item.isBlackHole);
   const blackHolePoint=blackHole?project(this.positions.get(blackHole.id)||blackHole.positionM||[0,0,0]):null;
   const blackHoleRel=blackHole?mul(sub(this.positions.get(blackHole.id)||blackHole.positionM||[0,0,0],cameraPos),1/scene.scale):[0,0,0];
   const blackHoleDepth=dot(blackHoleRel,forward);
   const blackHoleLensRadius=blackHole&&blackHoleDepth>0?(blackHole.radiusM*7000/scene.scale)/(blackHoleDepth*tan)*h*.5:0;
   const safelyOutsideLens=!isMassTransferDonor||!blackHolePoint||Math.hypot(starPoint[0]-blackHolePoint[0],starPoint[1]-blackHolePoint[1])>blackHoleLensRadius*1.35;
   if(distantBloom>.002&&safelyOutsideLens){
    const glow=ctx.createRadialGradient(starPoint[0],starPoint[1],0,starPoint[0],starPoint[1],bloomRadius);
    glow.addColorStop(0,`rgba(${starColor},${Math.min(1,bloomStrength)*distantBloom})`);glow.addColorStop(.12,`rgba(${starColor},${.58*bloomStrength*distantBloom})`);glow.addColorStop(.4,`rgba(${starColor},${.2*bloomStrength*distantBloom})`);glow.addColorStop(1,`rgba(${starColor},0)`);
    ctx.fillStyle=glow;ctx.beginPath();ctx.arc(starPoint[0],starPoint[1],bloomRadius,0,Math.PI*2);ctx.fill();
   }
   if(!isMassTransferDonor&&diffraction>.008){
    // Six tapered, angled diffraction rays.
    const coreRadius=Math.max(2.2,Math.min(5,1.8+Math.sqrt(starRadiusSolar)));
    const rayAngle=.19,rayLengths=[1,.82,.67],rayAlphas=[.72,.53,.39];
    for(let axis=0;axis<3;axis++){
     const angle=rayAngle+axis*Math.PI/3;
     for(const direction of [-1,1]){
      const a=angle+(direction<0?Math.PI:0),length=bloomRadius*(.9*rayLengths[axis]);
      const start=coreRadius*.65,end=length,dx=Math.cos(a),dy=Math.sin(a),px=-dy,py=dx;
      const halfWidth=Math.max(.35,Math.min(1.05,bloomRadius*.018))*(axis===0?1:.78);
      const sx=starPoint[0]+dx*start,sy=starPoint[1]+dy*start,ex=starPoint[0]+dx*end,ey=starPoint[1]+dy*end;
      ctx.strokeStyle=`rgba(${starColor},${.13*bloomStrength*rayAlphas[axis]*diffraction})`;
      ctx.lineWidth=halfWidth*5;ctx.beginPath();ctx.moveTo(sx,sy);ctx.lineTo(ex,ey);ctx.stroke();
      const ray=ctx.createLinearGradient(sx,sy,ex,ey);
      ray.addColorStop(0,`rgba(255,255,255,${.88*rayAlphas[axis]*diffraction})`);
      ray.addColorStop(.16,`rgba(${starColor},${.72*rayAlphas[axis]*diffraction})`);
      ray.addColorStop(.72,`rgba(${starColor},${.2*rayAlphas[axis]*diffraction})`);
      ray.addColorStop(1,`rgba(${starColor},0)`);
      ctx.fillStyle=ray;ctx.beginPath();ctx.moveTo(sx+px*halfWidth,sy+py*halfWidth);ctx.lineTo(ex,ey);ctx.lineTo(sx-px*halfWidth,sy-py*halfWidth);ctx.closePath();ctx.fill();
     }
    }
    const core=ctx.createRadialGradient(starPoint[0],starPoint[1],0,starPoint[0],starPoint[1],coreRadius*2.4);
    core.addColorStop(0,`rgba(255,255,255,${diffraction})`);core.addColorStop(.35,`rgba(255,255,245,${.95*diffraction})`);core.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle=core;ctx.beginPath();ctx.arc(starPoint[0],starPoint[1],coreRadius*2.4,0,Math.PI*2);ctx.fill();
   }
   // Fade the edge corona in across the same range that diffraction fades out.
   if(!isMassTransferDonor&&coronaBlend>.002){
    const coronaInner=apparentRadius*.96,coronaOuter=apparentRadius*(1.16+Math.min(.08,starRadiusSolar*.008));
    const corona=ctx.createRadialGradient(starPoint[0],starPoint[1],coronaInner,starPoint[0],starPoint[1],coronaOuter);
    const coronaAlpha=Math.min(.24,.09+apparentRadius*.0018)*coronaBlend;
    corona.addColorStop(0,`rgba(${starColor},0)`);corona.addColorStop(.28,`rgba(${starColor},${coronaAlpha})`);corona.addColorStop(.68,`rgba(${starColor},${coronaAlpha*.42})`);corona.addColorStop(1,`rgba(${starColor},0)`);
    ctx.fillStyle=corona;ctx.beginPath();ctx.arc(starPoint[0],starPoint[1],coronaOuter,0,Math.PI*2);ctx.fill();
   }
   ctx.restore();
   }
   if(this.orbitalGuidesVisible){ctx.font="10px ui-monospace,monospace";ctx.fillText(String(star.name|| (starIndex===0?"PRIMARY STAR":"COMPANION STAR")).toUpperCase(),starPoint[0]+12,starPoint[1]-9);}
  }
  const hierarchy=this.system.stellarHierarchy;
  const centralIds=hierarchy?.centralStarIds||[];
  const centralStars=centralIds.map(id=>this.system.stars.find(star=>star.id===id)).filter(Boolean);
  const centralMass=centralStars.reduce((sum,star)=>sum+star.massKg,0);
  const calculatedBarycenter=centralMass>0?centralStars.reduce((center,star)=>add(center,mul(this.positions.get(star.id)||star.positionM||[0,0,0],star.massKg/centralMass)),[0,0,0]):null;
  const allStars=this.system.stars||[],totalStarMass=allStars.reduce((sum,star)=>sum+star.massKg,0),calculatedSystemBarycenter=totalStarMass>0?allStars.reduce((center,star)=>add(center,mul(this.positions.get(star.id)||star.positionM||[0,0,0],star.massKg/totalStarMass)),[0,0,0]):null;
  const barycenterPosition=allStars.length>1?(calculatedSystemBarycenter||hierarchy?.systemBarycenterPositionM||hierarchy?.centralBarycenterPositionM||calculatedBarycenter):null;
  if(this.orbitalGuidesVisible&&barycenterPosition){
   const point=project(barycenterPosition);
   if(point&&point[0]>=-180&&point[0]<=w+180&&point[1]>=-30&&point[1]<=h+30){
    ctx.save();
    ctx.strokeStyle="#c49aff";ctx.fillStyle="rgba(15,20,28,.88)";ctx.lineWidth=2;
    ctx.beginPath();ctx.arc(point[0],point[1],10,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.beginPath();ctx.moveTo(point[0]-15,point[1]);ctx.lineTo(point[0]+15,point[1]);ctx.moveTo(point[0],point[1]-15);ctx.lineTo(point[0],point[1]+15);ctx.stroke();
    ctx.beginPath();ctx.moveTo(point[0],point[1]-6);ctx.lineTo(point[0]+6,point[1]);ctx.lineTo(point[0],point[1]+6);ctx.lineTo(point[0]-6,point[1]);ctx.closePath();ctx.fillStyle="#c49aff";ctx.fill();
    ctx.font="bold 10px ui-monospace,monospace";ctx.textBaseline="middle";
    const label="SYSTEM BARYCENTER",labelWidth=ctx.measureText(label).width;
    const lx=point[0]+18,ly=point[1]+15;
    ctx.fillStyle="rgba(10,15,22,.92)";ctx.fillRect(lx-4,ly-8,labelWidth+8,16);
    ctx.fillStyle="#c49aff";ctx.fillText(label,lx,ly);
    ctx.restore();
   }
  }
  if(this.orbitalGuidesVisible){
  ctx.lineWidth=Math.max(0.7,w/1400);ctx.strokeStyle="rgba(139,166,181,.22)";
  const starGroupCenter=ids=>{
   const group=(ids||[]).map(id=>allStars.find(star=>star.id===id)).filter(Boolean),mass=group.reduce((sum,star)=>sum+star.massKg,0);
   return mass>0?group.reduce((center,star)=>add(center,mul(this.positions.get(star.id)||star.positionM||[0,0,0],star.massKg/mass)),[0,0,0]):[0,0,0];
  };
  const animatedSystemCenter=starGroupCenter(allStars.map(star=>star.id)),animatedCentralCenter=starGroupCenter(hierarchy?.centralStarIds||allStars.map(star=>star.id));
  for(const planet of this.system.planets){
   const host=planet.hostStarId&&allStars.find(star=>star.id===planet.hostStarId);
   const orbitCenter=planet.orbitingGroup==="central"&&hierarchy?.centralStarIds?.length?animatedCentralCenter:host?(this.positions.get(host.id)||host.positionM||[0,0,0]):animatedSystemCenter;
   const pair=planet.mutualBinary,pairPeriodDays=(Number(pair?.orbitalPeriodSeconds)||0)/86400;
   const pairMean=((Number(pair?.meanAnomalyAtEpochDeg)||0)+(pairPeriodDays>0?360*this.simulationElapsedDays/pairPeriodDays:0))%360;
   const currentCompanionOffset=mutualPairOffset(planet,pairMean);
   ctx.beginPath();let drawing=false;
   for(let k=0;k<=240;k++){
    let orbitPosition;
    if(planet.trojanOrbit){
     const phase=k*1.5,level=this.system.stellarHierarchy?.levels?.find(item=>item.id===planet.trojanOrbit.levelId);
     const positions=level?hierarchicalStarPositionMap(this.system,phase,level.id):null;
     orbitPosition=trojanPlanetPosition(this.system,planet,positions);
    }else orbitPosition=add(orbitCenter,add(position(planet,k*1.5),currentCompanionOffset));
    const point=orbitPosition?project(orbitPosition):null;
    if(!point){drawing=false;continue;}
    if(!drawing){ctx.moveTo(point[0],point[1]);drawing=true;}else ctx.lineTo(point[0],point[1]);
   }
   ctx.stroke();
  }
  const moonLabelsZoomedOut=planet=>{
   const moons=planet.moons||[];
   if(!moons.length)return false;
   const parentPosition=this.positions.get(planet.id)||planet.positionM||[0,0,0];
   const parentDistance=Math.hypot(cameraPos[0]-parentPosition[0],cameraPos[1]-parentPosition[1],cameraPos[2]-parentPosition[2]);
   const largestOrbitRadius=Math.max(0,...moons.map(moon=>{
    const semiMajorAxis=Number(moon.semiMajorAxisM)||0;
    const eccentricity=Math.max(0,Number(moon.eccentricity)||0);
    return semiMajorAxis*(1+eccentricity);
   }));
   return largestOrbitRadius>0&&parentDistance>largestOrbitRadius*10;
  };
  for(const planet of this.system.planets){
   const planetPosition=this.positions.get(planet.id),distanceToCamera=Math.hypot(cameraPos[0]-planetPosition[0],cameraPos[1]-planetPosition[1],cameraPos[2]-planetPosition[2]);if(distanceToCamera<planet.radiusM*25&&!planet.isHabitableMoonHost)continue;const point=project(planetPosition);if(!point||point[0]<0||point[0]>w||point[1]<0||point[1]>h)continue;
   const selected=planet.id===this.selected,hovered=planet.id===this.hovered,radius=selected?15:(hovered?13.1365:13);
   const moonZoomedOut=moonLabelsZoomedOut(planet);
   const hasHabitableMoon=(planet.moons||[]).some(moon=>moon.surfaceHabitability?.habitable===true);
   const hostMoonProxy=Boolean(planet.isHabitableMoonHost&&moonZoomedOut&&hasHabitableMoon);
   const isEarthLikeSurfaceHabitable=planet.surfaceHabitability?.habitable===true&&!planet.isHabitableMoonHost;
   const habitableLabel=isEarthLikeSurfaceHabitable||hostMoonProxy;
   ctx.strokeStyle=habitableLabel?"rgba(105,255,145,.98)":selected?"rgba(225,239,246,.98)":hovered?"rgba(211,229,239,.98)":"rgba(151,174,188,.72)";
   ctx.fillStyle=habitableLabel?"#78f59a":selected?"#e4edf1":hovered?"#d8e5eb":"#a8bac4";ctx.lineWidth=selected?1.5:1.1;
   // This ring is drawn in screen space, so it always faces the camera.
   ctx.beginPath();ctx.arc(point[0],point[1],radius,0,Math.PI*2);ctx.stroke();
   ctx.beginPath();ctx.moveTo(point[0]-3,point[1]);ctx.lineTo(point[0]+3,point[1]);ctx.moveTo(point[0],point[1]-3);ctx.lineTo(point[0],point[1]+3);ctx.stroke();
   ctx.font="10px ui-monospace,monospace";ctx.fillStyle=habitableLabel?"#78f59a":selected||hovered?"#e5eef3":"#bdcbd4";ctx.fillText(planet.name+" · "+(planet.analogue||planet.classification||"Unknown"),point[0]+radius+5,point[1]-radius-2);
  }
  for(const planet of this.system.planets){
   const parentPosition=this.positions.get(planet.id),parentDistance=Math.hypot(cameraPos[0]-parentPosition[0],cameraPos[1]-parentPosition[1],cameraPos[2]-parentPosition[2]);
   // Keep moon markers and names available at system scale; projection culling below naturally hides off-screen moons.
   const moonZoomedOut=moonLabelsZoomedOut(planet);
   // At system scale, hide the entire moon overlay: labels, markers, and orbit guides.
   if(moonZoomedOut)continue;
   if(parentDistance<planet.radiusM*5)continue;
   const satellites=(planet.moons||[]).filter(moon=>!moon.orbitAroundMutualPair);
   const satelliteMass=planet.massKg+satellites.reduce((sum,moon)=>sum+(moon.massKg||0),0);
   let satelliteWeighted=[0,0,0];
   for(const satellite of satellites){
    const periodDays=Number(satellite.orbitalPeriodDays)||0;
    const mean=((Number(satellite.meanAnomalyAtEpochDeg)||0)+(periodDays>0?360*this.simulationElapsedDays/periodDays:0))%360;
    satelliteWeighted=add(satelliteWeighted,mul(moonOffset(planet,satellite,mean),(satellite.massKg||0)/Math.max(satelliteMass,1)));
   }
   const physicalCenter=this.positions.get(planet.id)||parentPosition;
   const pair=planet.mutualBinary,pairPeriodDays=(Number(pair?.orbitalPeriodSeconds)||0)/86400;
   const pairMean=((Number(pair?.meanAnomalyAtEpochDeg)||0)+(pairPeriodDays>0?360*this.simulationElapsedDays/pairPeriodDays:0))%360;
   const barycenterCenter=sub(add(physicalCenter,satelliteWeighted),mutualPairOffset(planet,pairMean));
   for(const moon of planet.moons||[]){
    // Ordinary moon guides are centered on the physical planet.
    const orbitCenter=moon.orbitAroundMutualPair?barycenterCenter:physicalCenter;
    ctx.strokeStyle="rgba(177,198,211,.22)";ctx.lineWidth=Math.max(.55,w/2200);ctx.beginPath();let drawing=false;
    for(let k=0;k<=120;k++){const phase=k*3,orbitPoint=project(add(orbitCenter,moonOffset(planet,moon,phase)));if(!orbitPoint){drawing=false;continue;}if(!drawing){ctx.moveTo(orbitPoint[0],orbitPoint[1]);drawing=true;}else ctx.lineTo(orbitPoint[0],orbitPoint[1]);}
    ctx.stroke();
    const moonPoint=project(this.positions.get(moon.id));if(!moonPoint||moonPoint[0]<0||moonPoint[0]>w||moonPoint[1]<0||moonPoint[1]>h)continue;
    const selected=moon.id===this.selected,hovered=moon.id===this.hovered,markerRadius=selected?9:(hovered?8.2:7);
    const habitableMoonVisible=moon.surfaceHabitability?.habitable===true&&!moonZoomedOut;
    ctx.strokeStyle=habitableMoonVisible?"rgba(105,255,145,.98)":selected?"rgba(242,247,250,.98)":hovered?"rgba(219,234,243,.98)":"rgba(177,198,211,.9)";
    ctx.fillStyle=habitableMoonVisible?"rgba(90,235,130,.18)":selected?"rgba(224,237,245,.2)":hovered?"rgba(196,218,231,.16)":"rgba(112,137,153,.12)";
    ctx.lineWidth=selected?1.5:1.15;
    ctx.beginPath();ctx.arc(moonPoint[0],moonPoint[1],markerRadius,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.beginPath();ctx.moveTo(moonPoint[0]-2.5,moonPoint[1]);ctx.lineTo(moonPoint[0]+2.5,moonPoint[1]);ctx.moveTo(moonPoint[0],moonPoint[1]-2.5);ctx.lineTo(moonPoint[0],moonPoint[1]+2.5);ctx.stroke();
    if(!moonZoomedOut){ctx.font="9px ui-monospace,monospace";ctx.fillStyle=habitableMoonVisible?"#78f59a":selected||hovered?"#e5eef3":"#bdcbd4";ctx.fillText(moon.name,moonPoint[0]+markerRadius+4,moonPoint[1]-markerRadius-1);}
   }
  }
  }
 }
 draw(timestamp=0){this.running=false;if(this.renderingPaused||this.dead||!this.device||!this.canvas.width||!this.canvas.height)return;const feedingActive=Boolean(this.system?.binary?.massTransfer?.feedingEnabled&&!this.planetModeId);const feedingSampleLimit=Math.round(1+3*this.blackHoleQuality);const sampleLimit=this.animationPlaying?3:this.planetModeId?8:feedingActive?feedingSampleLimit:this.maxSamples;if(this.frame>=sampleLimit){this.status("Complete · "+this.frame+"/"+sampleLimit);return;}const w=this.canvas.width,h=this.canvas.height,s=this.scene();this.drawOverlay(s);this.device.queue.writeBuffer(this.sphereBuffer,0,s.data);const raw=new ArrayBuffer(256),u=new Uint32Array(raw),f=new Float32Array(raw);u[0]=w;u[1]=h;u[2]=this.frame;u[3]=s.count;f.set(s.camera,4);f.set(s.right,8);f.set([...s.up,s.starRadius],12);f.set(s.forward,16);f.set([15,13.7,11.8,this.system?(this.system.totalLuminositySolar||this.system.stars[0].luminositySolar):1],20);f.set([Math.tan(55*Math.PI/360),Math.pow(10,this.exposureModifier),this.atmosphere?1:0,this.environmentHDR?1:0],24);f.set([s.scale,...s.starRay],28);f.set([this.planetRotation,this.surfaceSeaLevelNormalized,this.surfaceColorMode?1:0,this.planetModeId?this.planetAtmosphere.surfaceTemperatureK:0],32);const blackHole=this.system?.stars?.find(star=>star.isBlackHole),cameraFrameState=cameraFrame(this.camera),cameraWorld=add(this.camera.target,mul(cameraFrameState.offset,this.camera.distance)),blackHolePosition=blackHole&&(this.positions.get(blackHole.id)||blackHole.positionM||[0,0,0]),blackHoleDistance=blackHolePosition?Math.hypot(cameraWorld[0]-blackHolePosition[0],cameraWorld[1]-blackHolePosition[1],cameraWorld[2]-blackHolePosition[2]):Infinity,lensingPixels=blackHole?blackHole.radiusM*(this.system?.binary?.massTransfer?.feedingEnabled&&this.system.binary.massTransfer.blackHoleId===blackHole.id?48:1200)*this.canvas.height/(Math.max(blackHoleDistance,1e-8)*Math.tan(55*Math.PI/360)):0;f.set([this.nightSideDarkness/100,lensingPixels>=2?1:0,this.volumetricAccretionDisk?1:0,this.blackHoleQuality],36);
 const transfer=this.system?.binary?.massTransfer;
 let transferActive=0,streamVisibility=0,donorUniform=[0,0,0,0],holeUniform=[0,0,0,0],axisUniform=[0,0,0,0],metaUniform=[0,0,0,0],transferControl1=[0,0,0,0],transferControl2=[0,0,0,0];
 if(transfer?.feedingEnabled&&!this.planetModeId){
  const donor=this.system.stars.find(star=>star.id===transfer.donorStarId),hole=this.system.stars.find(star=>star.id===transfer.blackHoleId);
  if(donor&&hole){
   const donorWorld=this.positions.get(donor.id)||donor.positionM||[0,0,0],holeWorld=this.positions.get(hole.id)||hole.positionM||[0,0,0];
   const delta=sub(holeWorld,donorWorld),separation=Math.hypot(...delta),cameraDistance=Math.hypot(cameraWorld[0]-holeWorld[0],cameraWorld[1]-holeWorld[1],cameraWorld[2]-holeWorld[2]);
   const projectedExtent=Math.max(separation*20.0,massTransferDiskOuterRadius(this.system,hole,donor)*20.0,(donor.radiusM||0)*3)*this.canvas.height/(Math.max(cameraDistance,1e-8)*2*Math.tan(55*Math.PI/360));
   {

    transferActive=1;
    streamVisibility=Math.max(0,Math.min(1,(projectedExtent-1.5)/7.5));
    const donorLocal=mul(sub(donorWorld,this.camera.target),1/s.scale),holeLocal=mul(sub(holeWorld,this.camera.target),1/s.scale);
    donorUniform=[...donorLocal,donor.radiusM/s.scale];holeUniform=[...holeLocal,hole.radiusM/s.scale];
    const radial=norm(sub(donorWorld,holeWorld)),tangent=[-radial[1],radial[0],0];
    const separationMeters=Math.max(separation,1e-8),diskOuterMeters=massTransferDiskOuterRadius(this.system,hole,donor);
    const curve=BlackHolePhysics.ballisticStreamCurve(Number(transfer.massRatio)||donor.massKg/Math.max(hole.massKg,1),diskOuterMeters/separationMeters,donor.radiusM/separationMeters);
    const impactDirection=norm([radial[0]*curve.impact[0]+tangent[0]*curve.impact[1],radial[1]*curve.impact[0]+tangent[1]*curve.impact[1],0]);
    const toScenePoint=point=>[
     holeLocal[0]+(radial[0]*point[0]+tangent[0]*point[1])*separationMeters/s.scale,
     holeLocal[1]+(radial[1]*point[0]+tangent[1]*point[1])*separationMeters/s.scale,
     holeLocal[2]
    ];
    const control1=toScenePoint(curve.control1);
    // A cubic Bezier's endpoint derivative is (end - control2). Place the
    // final control point behind the impact along the negative disk tangent
    // so the stream arrives aligned with the local prograde orbital flow.
    const impactTangent=[-impactDirection[1],impactDirection[0],0];
    const impactRadiusScene=diskOuterMeters*0.92/s.scale;
    const impactPoint=[holeLocal[0]+impactDirection[0]*impactRadiusScene,holeLocal[1]+impactDirection[1]*impactRadiusScene,holeLocal[2]];
    const terminalHandle=diskOuterMeters*0.18/s.scale;
    const control2=[impactPoint[0]-impactTangent[0]*terminalHandle,impactPoint[1]-impactTangent[1]*terminalHandle,impactPoint[2]];
    axisUniform=[...impactDirection,transferActive];
    transferControl1=[...control1,streamVisibility];transferControl2=[...control2,Number(transfer.accretionState?.eddingtonRatio)||0];
    const phase=this.animationPlaying?this.simulationElapsedDays*2*Math.PI/Math.max(.0001,(this.system.binary.orbitalPeriodDays||1)):0;
    const jetPhase=this.animationPlaying&&this.objectRotationEnabled?this.simulationElapsedDays*1.35:0;metaUniform=[phase,stableBodySeed(transfer.blackHoleId),diskOuterMeters/s.scale,jetPhase];
   
   }
  }
 }
 f.set(donorUniform,40);f.set(holeUniform,44);f.set(axisUniform,48);f.set(metaUniform,52);f.set(transferControl1,56);f.set(transferControl2,60);this.device.queue.writeBuffer(this.uniform,0,raw);
 if(!this.accum||!this.pathTexture)this.resize();
 if(!this.envTexture||!this.envSampler){this.envSampler=this.envSampler||this.device.createSampler({addressModeU:"repeat",addressModeV:"clamp-to-edge",magFilter:"linear",minFilter:"linear"});if(!this.envTexture)this.createDefaultSky();}
 if(!this.surfaceTexture||!this.surfaceSampler)this.createSurfaceTexture();
 if(!this.cloudTexture||!this.cloudSampler)this.createCloudTexture();
 if(!this.accum||!this.pathTexture||!this.envTexture||!this.envSampler||!this.surfaceTexture||!this.surfaceSampler||!this.cloudTexture||!this.cloudSampler){this.status("Renderer GPU resources are unavailable; check WebGPU device state.");return;}
 const view=this.pathTexture.createView(),screen=this.context.getCurrentTexture(),traceBind=this.device.createBindGroup({layout:this.traceLayout,entries:[{binding:0,resource:{buffer:this.uniform}},{binding:1,resource:{buffer:this.accum}},{binding:2,resource:{buffer:this.sphereBuffer}},{binding:3,resource:view},{binding:4,resource:this.envTexture.createView()},{binding:5,resource:this.envSampler},{binding:6,resource:this.surfaceTexture.createView()},{binding:7,resource:this.surfaceSampler},{binding:8,resource:this.cloudTexture.createView()},{binding:9,resource:this.cloudSampler},{binding:10,resource:this.developedSurfaceArrayView},{binding:11,resource:this.surfaceSampler},{binding:12,resource:this.developedCloudArrayView},{binding:13,resource:this.cloudSampler}]}),postBind=this.device.createBindGroup({layout:this.postLayout,entries:[{binding:0,resource:{buffer:this.uniform}},{binding:1,resource:view},{binding:2,resource:screen.createView()}]});
 const encoder=this.device.createCommandEncoder(),a=encoder.beginComputePass();a.setPipeline(this.tracePipeline);a.setBindGroup(0,traceBind);a.dispatchWorkgroups(this.dx,this.dy);a.end();const b=encoder.beginComputePass();b.setPipeline(this.postPipeline);b.setBindGroup(0,postBind);b.dispatchWorkgroups(this.dx,this.dy);b.end();this.device.queue.submit([encoder.finish()]);this.frame++;this.status(this.animationPlaying?"Animating · T+ "+this.simulationElapsedDays.toFixed(2)+" days":this.planetModeId?"Rotating planet · "+this.frame+"/"+sampleLimit:"Tracing · "+this.frame+"/"+sampleLimit);if(this.frame<sampleLimit){this.running=true;requestAnimationFrame(nextTimestamp=>this.draw(nextTimestamp));}else if(this.animationPlaying){this.advanceSimulation(timestamp||performance.now());this.frame=0;this.running=true;requestAnimationFrame(nextTimestamp=>this.draw(nextTimestamp));}else if(this.planetModeId){this.planetRotation=(this.planetRotation+.006)%6.28318530718;this.frame=0;this.running=true;requestAnimationFrame(nextTimestamp=>this.draw(nextTimestamp));}}
 destroy(){this.dead=true;this.observer?.disconnect();this.cloudTexture?.destroy();this.device?.destroy();}
}
globalThis.WorldRenderer=Object.freeze({create:Renderer.create.bind(Renderer)});
})();