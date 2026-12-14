import { FastNoise } from "../vendor/world-orogen/full/v2/js/core/fast-noise.js";
import { paintFinished } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../vendor/world-orogen/full/v2/js/evolution/looks.js";
import { washGround, inkWash } from "../vendor/world-orogen/full/v2/js/evolution/geology-view.js";
import { DEPOSITS, DEPOSIT_INDEX } from "../vendor/world-orogen/full/v2/js/geology/deposits.js";

const MAP_WIDTH = 2048;
const MAP_HEIGHT = 1024;
const GRID_PRESETS=Object.freeze({preview:{w:512,h:256},standard:{w:1024,h:512},high:{w:2048,h:1024}});
const FIELD_IDS=["ambient","biological","magnetic","nodes","circulation"];
const FIELD_INFO = Object.freeze({
    ambient: {
        name: "Ambient fractal field",
        description: "Planet-wide, seamless fractal noise with adjustable detail and distortion.",
        color: [76, 190, 235]
    },
    biological: {
        name: "Biological field",
        description: "Living population ranges and residual concentrations from extinct organisms.",
        color: [104, 213, 137]
    },
    magnetic: {
        name: "Magnetic field",
        description: "An axial-dipole approximation with procedural crustal magnetic anomalies.",
        color: [177, 125, 245]
    },
    nodes:{name:"Aura nodes",description:"Signed monopoles and oriented dipoles distributed across the planetary surface.",color:[245,181,82]},
    circulation:{name:"Magical circulation",description:"A coherent spherical flow field built from potential flow, vortices, and prevailing currents.",color:[75,205,190]}
});
const FIELD_DEFAULTS = Object.freeze({
    ambient: {
        enabled: true, intensity: 1, scale: 2.2, octaves: 5,
        persistence: 0.55, lacunarity: 2, distortion: 0.22
    },
    biological: {
        enabled: false, intensity: 1, livingStrength: 1,
        fossilStrength: 0.8, fossilHalfLifeMyr: 450
    },
    magnetic: {
        enabled: false, intensity: 1, dipoleStrength: 1,
        dipoleTiltDeg: null, poleLongitudeDeg: null,
        anomalyStrength: 0.45, anomalyScale: 2.8, anomalyOctaves: 3
    },
    nodes:{enabled:false,intensity:1,count:18,radiusDeg:9,clustering:.45,clusterCount:4,strengthVariation:.3,negativeRatio:.5,dipoleRatio:.35,dipoleSeparationDeg:7},
    circulation:{enabled:false,intensity:1,scale:2.4,octaves:4,persistence:.55,potentialStrength:.35,rotationalStrength:1,prevailingBearingDeg:90,prevailingStrength:.18,turbulence:.22}
});
const MATERIAL_CATEGORIES = Object.freeze([
    ["metal", "Magical metal"],
    ["crystal", "Crystal"],
    ["gem", "Gemstone"],
    ["salt", "Salt or evaporite"],
    ["organic", "Biogenic material"],
    ["other", "Other material"]
]);
const DEPOSIT_HOSTS = Object.freeze(DEPOSITS.map(item => ({
    id: item.id,
    name: item.name,
    group: item.group
})));
const FIELD_CACHE = new WeakMap();

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}
function numberValue(value, fallback, min, max) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
}
function hashSeed(value) {
    let hash = 2166136261;
    for (const character of String(value)) {
        hash ^= character.charCodeAt(0);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}
function makeRandom(seed) {
    let state = hashSeed(seed) || 1;
    return () => {
        state += 0x6D2B79F5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}
function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}
function normalizedRgb(value, fallback) {
    return Array.isArray(value) && value.length === 3
        ? value.map(channel => Math.round(numberValue(channel, 0, 0, 255)))
        : [...fallback];
}
function normalizeField(id, saved, planet) {
    const defaults = FIELD_DEFAULTS[id];
    const value = saved && typeof saved === "object" ? saved : {};
    const output = { ...defaults, enabled: value.enabled === undefined ? defaults.enabled : value.enabled === true };
    if (id === "ambient") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.scale = numberValue(value.scale, defaults.scale, 0.25, 8);
        output.octaves = Math.round(numberValue(value.octaves, defaults.octaves, 1, 8));
        output.persistence = numberValue(value.persistence, defaults.persistence, 0.1, 0.95);
        output.lacunarity = numberValue(value.lacunarity, defaults.lacunarity, 1.25, 3.5);
        output.distortion = numberValue(value.distortion, defaults.distortion, 0, 1);
    } else if (id === "biological") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.livingStrength = numberValue(value.livingStrength, defaults.livingStrength, 0, 2);
        output.fossilStrength = numberValue(value.fossilStrength, defaults.fossilStrength, 0, 2);
        output.fossilHalfLifeMyr = numberValue(value.fossilHalfLifeMyr, defaults.fossilHalfLifeMyr, 1, 5000);
    } else if (id === "magnetic") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.dipoleStrength = numberValue(value.dipoleStrength, defaults.dipoleStrength, 0, 2);
        output.dipoleTiltDeg = numberValue(value.dipoleTiltDeg, planet?.axialTiltDeg ?? 12, 0, 80);
        output.poleLongitudeDeg = numberValue(value.poleLongitudeDeg, planet?.axialTiltAzimuthDeg ?? 0, -180, 180);
        output.anomalyStrength = numberValue(value.anomalyStrength, defaults.anomalyStrength, 0, 2);
        output.anomalyScale = numberValue(value.anomalyScale, defaults.anomalyScale, 0.25, 8);
        output.anomalyOctaves = Math.round(numberValue(value.anomalyOctaves, defaults.anomalyOctaves, 1, 7));
    } else if (id === "nodes") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.count = Math.round(numberValue(value.count, defaults.count, 1, 120));
        output.radiusDeg = numberValue(value.radiusDeg, defaults.radiusDeg, 1, 45);
        output.clustering = numberValue(value.clustering, defaults.clustering, 0, 1);
        output.clusterCount = Math.round(numberValue(value.clusterCount, defaults.clusterCount, 1, 20));
        output.strengthVariation=numberValue(value.strengthVariation,defaults.strengthVariation,0,.9);
        output.negativeRatio=numberValue(value.negativeRatio,defaults.negativeRatio,0,1);
        output.dipoleRatio=numberValue(value.dipoleRatio,defaults.dipoleRatio,0,1);
        output.dipoleSeparationDeg=numberValue(value.dipoleSeparationDeg,defaults.dipoleSeparationDeg,1,35);
    }else if(id==="circulation"){
        output.intensity=numberValue(value.intensity,defaults.intensity,0,2);
        output.scale=numberValue(value.scale,defaults.scale,.25,10);
        output.octaves=Math.round(numberValue(value.octaves,defaults.octaves,1,8));
        output.persistence=numberValue(value.persistence,defaults.persistence,.1,.95);
        output.potentialStrength=numberValue(value.potentialStrength,defaults.potentialStrength,0,2);
        output.rotationalStrength=numberValue(value.rotationalStrength,defaults.rotationalStrength,0,2);
        output.prevailingBearingDeg=numberValue(value.prevailingBearingDeg,defaults.prevailingBearingDeg,-180,180);
        output.prevailingStrength=numberValue(value.prevailingStrength,defaults.prevailingStrength,0,2);
        output.turbulence=numberValue(value.turbulence,defaults.turbulence,0,1);
    }
    return output;
}
function normalizeMaterial(material) {
    const item = material && typeof material === "object" ? material : {};
    const fieldInputs = Array.isArray(item.fieldInputs)
        ? item.fieldInputs.filter(id => FIELD_IDS.includes(id))
        : ["ambient"];
    return {
        id: String(item.id || ""),
        name: String(item.name || "Unnamed magical material").trim().slice(0, 60),
        category: MATERIAL_CATEGORIES.some(([id]) => id === item.category) ? item.category : "crystal",
        rgb: normalizedRgb(item.rgb, [83, 181, 226]),
        formation:["field","geological","biological","transport"].includes(item.formation)?item.formation:"field",
        fieldInputs: [...new Set(fieldInputs)],
        combineMode: ["maximum", "additive", "intersection"].includes(item.combineMode) ? item.combineMode : "maximum",
        threshold: numberValue(item.threshold, 0.2, 0.01, 0.99),
        enrichment: numberValue(item.enrichment, 1, 0.1, 2),
        hostDeposits: Array.isArray(item.hostDeposits)
            ? [...new Set(item.hostDeposits.filter(id => Object.prototype.hasOwnProperty.call(DEPOSIT_INDEX, id)))]
            : [],
        biologicalSource: ["living", "fossil", "both"].includes(item.biologicalSource) ? item.biologicalSource : "both"
    };
}
export function createDefaultMagicalConfiguration(planet) {
    return {
        schemaVersion:2,resolution:"standard",combineMode:"additive",
        fields:Object.fromEntries(FIELD_IDS.map(id=>[id,normalizeField(id,null,planet)])),
        materials:[],selectedView:"field:combined"
    };
}
export function normalizeMagicalConfiguration(saved, planet) {
    const base = createDefaultMagicalConfiguration(planet);
    const item = saved && typeof saved === "object" ? saved : {};
    const fields = item.fields && typeof item.fields === "object" ? item.fields : {};
    const materials = Array.isArray(item.materials) ? item.materials.map(normalizeMaterial).filter(material => material.id && material.name) : [];
    let selectedView = String(item.selectedView || base.selectedView);
    if (selectedView.startsWith("material:") && !materials.some(material => "material:" + material.id === selectedView)) {
        selectedView = base.selectedView;
    }
    if (selectedView.startsWith("field:")) {
        const fieldId = selectedView.slice(6);
        if(fieldId!=="combined"&&!["ambient","biological","living","fossil","magnetic","nodes","circulation"].includes(fieldId))selectedView=base.selectedView;
    }else if(selectedView.startsWith("vector:")){
        if(!["combined","magnetic","nodes","circulation"].includes(selectedView.slice(7)))selectedView=base.selectedView;
    }else if(selectedView.startsWith("derived:")){
        if(!["flux","divergence","vorticity"].includes(selectedView.slice(8)))selectedView=base.selectedView;
    }else if(!selectedView.startsWith("material:"))selectedView=base.selectedView;
    return {
        schemaVersion:2,resolution:["preview","standard","high"].includes(item.resolution)?item.resolution:"standard",
        combineMode:["maximum","additive","intersection"].includes(item.combineMode)?item.combineMode:"additive",
        fields:Object.fromEntries(FIELD_IDS.map(id=>[id,normalizeField(id,fields[id],planet)])),materials,selectedView
    };
}
function directionAt(latitude, longitude) {
    const lat = latitude * Math.PI / 180;
    const lon = longitude * Math.PI / 180;
    const cosLat = Math.cos(lat);
    return [cosLat * Math.cos(lon), cosLat * Math.sin(lon), Math.sin(lat)];
}
function fractalNoise(noise, x, y, z, settings, warpNoise = null) {
    const distortion = settings.distortion || 0;
    if (warpNoise && distortion > 0) {
        const warp = distortion * 0.8;
        const wx = warpNoise.noise3D(x * 0.73 + 17.1, y * 0.73 - 9.2, z * 0.73 + 4.8);
        const wy = warpNoise.noise3D(x * 0.73 - 22.3, y * 0.73 + 13.7, z * 0.73 - 5.1);
        const wz = warpNoise.noise3D(x * 0.73 + 8.4, y * 0.73 + 21.6, z * 0.73 - 18.2);
        x += wx * warp;
        y += wy * warp;
        z += wz * warp;
    }
    let frequency = settings.scale;
    let amplitude = 1;
    let total = 0;
    let maximum = 0;
    for (let octave = 0; octave < settings.octaves; octave++) {
        total += noise.noise3D(x * frequency, y * frequency, z * frequency) * amplitude;
        maximum += amplitude;
        amplitude *= settings.persistence;
        frequency *= settings.lacunarity;
    }
    return clamp(0.5 + 0.5 * total / Math.max(1e-9, maximum), 0, 1);
}
function getGridSpec(resolution){const preset=GRID_PRESETS[resolution]||GRID_PRESETS.standard;return {w:preset.w,h:preset.h,step:360/preset.w};}
function makeEmptyGrid(spec=getGridSpec("standard")){return {w:spec.w,h:spec.h,step:spec.step,values:new Float32Array(spec.w*spec.h)};}
function makeVectorGrid(grid){return {w:grid.w,h:grid.h,step:grid.step,vectors:new Float32Array(grid.w*grid.h*3)};}
function gridCellIndex(x,y,grid){return y*grid.w+x;}
function gridCoordinates(index,grid){const x=index%grid.w,y=Math.floor(index/grid.w);return {longitude:-180+(x+.5)*grid.step,latitude:90-(y+.5)*grid.step};}
function normalizeVector(vector){const length=Math.hypot(vector[0],vector[1],vector[2])||1;return [vector[0]/length,vector[1]/length,vector[2]/length];}
function fractalSignal(noise,direction,settings){return fractalNoise(noise,direction[0],direction[1],direction[2],settings)*2-1;}
function generateAmbient(seed,settings,spec){
 const grid=makeEmptyGrid(spec),noise=new FastNoise(hashSeed(seed+":ambient")),warpNoise=new FastNoise(hashSeed(seed+":ambient-warp"));
 for(let y=0;y<grid.h;y++){const latitude=90-(y+.5)*grid.step,lat=latitude*Math.PI/180,cosLat=Math.cos(lat),sinLat=Math.sin(lat);
  for(let x=0;x<grid.w;x++){const longitude=-180+(x+.5)*grid.step,lon=longitude*Math.PI/180,point=[cosLat*Math.cos(lon),cosLat*Math.sin(lon),sinLat];
   grid.values[gridCellIndex(x,y,grid)]=clamp(fractalNoise(noise,point[0],point[1],point[2],settings,warpNoise)*settings.intensity,0,1);
  }
 }return grid;
}
function unwrapPolygon(range) {
    const points = [];
    let previous = null;
    for (const item of range || []) {
        const longitude = Number(item?.lon), latitude = Number(item?.lat);
        if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || Math.abs(latitude) > 90) continue;
        let unwrapped = longitude;
        if (previous !== null) {
            while (unwrapped - previous > 180) unwrapped -= 360;
            while (unwrapped - previous < -180) unwrapped += 360;
        }
        points.push({ lon: unwrapped, lat: latitude });
        previous = unwrapped;
    }
    return points.length >= 3 ? points : [];
}
function pointInPolygon(longitude, latitude, polygon) {
    const center = polygon.reduce((sum, point) => sum + point.lon, 0) / polygon.length;
    while (longitude - center > 180) longitude -= 360;
    while (longitude - center < -180) longitude += 360;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i], b = polygon[j];
        const crosses = (a.lat > latitude) !== (b.lat > latitude);
        if (crosses && longitude < (b.lon - a.lon) * (latitude - a.lat) / (b.lat - a.lat) + a.lon) inside = !inside;
    }
    return inside;
}
function populationRange(population, extinctionAge) {
    const history = Array.isArray(population?.rangeHistory) ? population.rangeHistory : [];
    if (extinctionAge !== null && history.length) {
        let closest = history[0], distance = Infinity;
        for (const record of history) {
            const candidate = Math.abs((Number(record.ageMyr) || 0) - extinctionAge);
            if (candidate < distance) {
                closest = record;
                distance = candidate;
            }
        }
        if (closest?.range?.length >= 3) return closest.range;
    }
    if (population?.range?.length >= 3) return population.range;
    if (history.length) {
        let mostRecent = history[0];
        for (const record of history) {
            if ((Number(record.ageMyr) || 0) < (Number(mostRecent.ageMyr) || 0)) mostRecent = record;
        }
        if (mostRecent?.range?.length >= 3) return mostRecent.range;
    }
    return [];
}
function rasterizeBiologicalRange(grid, range, weight) {
    const polygon = unwrapPolygon(range);
    if (!polygon.length || weight <= 0) return;
    const minLatitude = Math.max(-90, Math.min(...polygon.map(point => point.lat)));
    const maxLatitude = Math.min(90, Math.max(...polygon.map(point => point.lat)));
    const minY=clamp(Math.floor((90-maxLatitude)/grid.step),0,grid.h-1),maxY=clamp(Math.floor((90-minLatitude)/grid.step),0,grid.h-1);
    for(let y=minY;y<=maxY;y++){const latitude=90-(y+.5)*grid.step;
        for(let x=0;x<grid.w;x++){const longitude=-180+(x+.5)*grid.step;
            if(!pointInPolygon(longitude,latitude,polygon))continue;
            const index=gridCellIndex(x,y,grid);
            grid.values[index] = clamp(grid.values[index] + weight, 0, 1);
        }
    }
}
function generateBiological(seed,settings,biosphere,spec){
    const living=makeEmptyGrid(spec),fossil=makeEmptyGrid(spec);
    let livingRanges = 0, fossilRanges = 0;
    for (const species of biosphere?.species || []) {
        const extinctionAge = species.extinctionAgeMyr == null ? null : Math.max(0, Number(species.extinctionAgeMyr) || 0);
        const extinct = extinctionAge !== null;
        for (const population of species.populations || []) {
            const range = populationRange(population, extinct ? extinctionAge : null);
            if (!range.length) continue;
            const capacity = Math.max(1, Number(population.ecology?.carryingCapacity) || 1);
            const populationScale = clamp(Math.log10(capacity + 1) / 5, 0.12, 1);
            if (extinct) {
                const decay = Math.pow(0.5, extinctionAge / settings.fossilHalfLifeMyr);
                const weight = populationScale * settings.fossilStrength * decay * settings.intensity;
                rasterizeBiologicalRange(fossil, range, weight);
                fossilRanges++;
            } else {
                const weight = populationScale * settings.livingStrength * settings.intensity;
                rasterizeBiologicalRange(living, range, weight);
                livingRanges++;
            }
        }
    }
    const combined=makeEmptyGrid(spec);
    for(let index=0;index<combined.values.length;index++){
        combined.values[index] = clamp(living.values[index] + fossil.values[index], 0, 1);
    }
    return { living, fossil, combined, livingRanges, fossilRanges };
}
function generateMagnetic(seed,settings,planet,spec){
 const grid=makeEmptyGrid(spec),vector=makeVectorGrid(grid),noise=new FastNoise(hashSeed(seed+":magnetic-anomalies"));
 const tilt=settings.dipoleTiltDeg*Math.PI/180,poleLongitude=settings.poleLongitudeDeg*Math.PI/180;
 const axis=[Math.sin(tilt)*Math.cos(poleLongitude),Math.sin(tilt)*Math.sin(poleLongitude),Math.cos(tilt)];
 const anomalySettings={scale:settings.anomalyScale,octaves:settings.anomalyOctaves,persistence:.58,lacunarity:2,distortion:0};
 for(let y=0;y<grid.h;y++){const latitude=90-(y+.5)*grid.step,lat=latitude*Math.PI/180,cosLat=Math.cos(lat),sinLat=Math.sin(lat);
  for(let x=0;x<grid.w;x++){const longitude=-180+(x+.5)*grid.step,lon=longitude*Math.PI/180,point=[cosLat*Math.cos(lon),cosLat*Math.sin(lon),sinLat];
   const alignment=point[0]*axis[0]+point[1]*axis[1]+point[2]*axis[2],anomaly=fractalNoise(noise,point[0],point[1],point[2],anomalySettings);
   const scale=settings.dipoleStrength*settings.intensity*clamp(1+(anomaly-.5)*2*settings.anomalyStrength,0,2),cell=gridCellIndex(x,y,grid);
   const bx=(3*alignment*point[0]-axis[0])*scale,by=(3*alignment*point[1]-axis[1])*scale,bz=(3*alignment*point[2]-axis[2])*scale;
   vector.vectors[cell*3]=bx;vector.vectors[cell*3+1]=by;vector.vectors[cell*3+2]=bz;grid.values[cell]=clamp(Math.hypot(bx,by,bz)*.5,0,1);
  }
 }return {grid,vector};
}
function sphericalDistanceSquared(a,b){return Math.max(0,2-2*clamp(a[0]*b[0]+a[1]*b[1]+a[2]*b[2],-1,1));}
function generateAuraNodes(seed,settings,spec){
 const grid=makeEmptyGrid(spec),vector=makeVectorGrid(grid),random=makeRandom(seed+":aura-nodes"),centers=[];
 const distributedOffset=random()*Math.PI*2,goldenAngle=Math.PI*(3-Math.sqrt(5));
 for(let index=0;index<settings.clusterCount;index++){const z=random()*2-1,longitude=random()*Math.PI*2-Math.PI,radius=Math.sqrt(Math.max(0,1-z*z));centers.push([radius*Math.cos(longitude),radius*Math.sin(longitude),z]);}
 const nodes=[];
 for(let index=0;index<settings.count;index++){let direction;
  if(random()<settings.clustering&&centers.length){const center=centers[Math.floor(random()*centers.length)],distance=Math.pow(random(),1.7)*(.08+settings.radiusDeg*Math.PI/180*2.8),bearing=random()*Math.PI*2,reference=Math.abs(center[2])>.94?[0,1,0]:[0,0,1];
   const east=normalizeVector([reference[1]*center[2]-reference[2]*center[1],reference[2]*center[0]-reference[0]*center[2],reference[0]*center[1]-reference[1]*center[0]]);
   const north=[center[1]*east[2]-center[2]*east[1],center[2]*east[0]-center[0]*east[2],center[0]*east[1]-center[1]*east[0]];
   direction=normalizeVector(center.map((v,axis)=>v*Math.cos(distance)+(east[axis]*Math.cos(bearing)+north[axis]*Math.sin(bearing))*Math.sin(distance)));
  }else{const z=1-2*(index+.5)/settings.count,longitude=distributedOffset+index*goldenAngle,radius=Math.sqrt(Math.max(0,1-z*z));direction=[radius*Math.cos(longitude),radius*Math.sin(longitude),z];}
  const sign=random()<settings.negativeRatio?-1:1,strength=settings.intensity*(1+(random()*2-1)*settings.strengthVariation),isDipole=random()<settings.dipoleRatio;
  const reference=Math.abs(direction[2])>.94?[0,1,0]:[0,0,1];
  const east=normalizeVector([reference[1]*direction[2]-reference[2]*direction[1],reference[2]*direction[0]-reference[0]*direction[2],reference[0]*direction[1]-reference[1]*direction[0]]);
  const north=[direction[1]*east[2]-direction[2]*east[1],direction[2]*east[0]-direction[0]*east[2],direction[0]*east[1]-direction[1]*east[0]];
  const orientation=random()*Math.PI*2,axis=east.map((value,index)=>value*Math.cos(orientation)+north[index]*Math.sin(orientation));
  const halfSeparation=settings.dipoleSeparationDeg*Math.PI/360;
  const positivePole=normalizeVector(direction.map((value,index)=>value*Math.cos(halfSeparation)+axis[index]*Math.sin(halfSeparation)));
  const negativePole=normalizeVector(direction.map((value,index)=>value*Math.cos(halfSeparation)-axis[index]*Math.sin(halfSeparation)));
  nodes.push({direction,strength,sign,isDipole,positivePole,negativePole});
 }
 const inverseScale=2/Math.max(1e-9,Math.pow(settings.radiusDeg*Math.PI/180,2));
 for(let y=0;y<grid.h;y++){const latitude=90-(y+.5)*grid.step,lat=latitude*Math.PI/180,cosLat=Math.cos(lat),sinLat=Math.sin(lat);
  for(let x=0;x<grid.w;x++){const longitude=-180+(x+.5)*grid.step,lon=longitude*Math.PI/180,point=[cosLat*Math.cos(lon),cosLat*Math.sin(lon),sinLat];let scalar=0,vx=0,vy=0,vz=0;
   for(const node of nodes){const alignment=clamp(point[0]*node.direction[0]+point[1]*node.direction[1]+point[2]*node.direction[2],-1,1),distanceSquared=Math.max(0,2-2*alignment),weight=Math.abs(node.strength)*Math.exp(-distanceSquared*inverseScale);scalar+=weight;
    const poles=node.isDipole?[[node.positivePole,node.sign],[node.negativePole,-node.sign]]:[[node.direction,node.sign]];
    for(const [pole,poleSign] of poles){
     const poleAlignment=clamp(point[0]*pole[0]+point[1]*pole[1]+point[2]*pole[2],-1,1);
     const tangent=[point[0]-poleAlignment*pole[0],point[1]-poleAlignment*pole[1],point[2]-poleAlignment*pole[2]],length=Math.hypot(...tangent);
     if(length<1e-7)continue;
     const radial=tangent.map(value=>value/length),poleWeight=weight*Math.exp(-Math.max(0,2-2*poleAlignment)*inverseScale);
     vx+=radial[0]*poleSign*poleWeight;vy+=radial[1]*poleSign*poleWeight;vz+=radial[2]*poleSign*poleWeight;
    }
   }
   const cell=gridCellIndex(x,y,grid);grid.values[cell]=clamp(scalar,0,1);vector.vectors[cell*3]=vx;vector.vectors[cell*3+1]=vy;vector.vectors[cell*3+2]=vz;
  }
 }return {grid,vector,nodes};
}
function generateCirculation(seed,settings,spec){
 const grid=makeEmptyGrid(spec),vector=makeVectorGrid(grid),potentialNoise=new FastNoise(hashSeed(seed+":magic-potential-flow")),streamNoise=new FastNoise(hashSeed(seed+":magic-stream-function")),turbulenceNoise=new FastNoise(hashSeed(seed+":magic-turbulence"));
 const noiseSettings={scale:settings.scale,octaves:settings.octaves,persistence:settings.persistence,lacunarity:2,distortion:0},epsilon=.35*Math.PI/180,bearing=settings.prevailingBearingDeg*Math.PI/180;
 const prevailingEast=Math.sin(bearing)*settings.prevailingStrength,prevailingNorth=Math.cos(bearing)*settings.prevailingStrength;
 const displaced=(p,t,s)=>normalizeVector([p[0]+t[0]*s*epsilon,p[1]+t[1]*s*epsilon,p[2]+t[2]*s*epsilon]);
 const sample=(noise,p,m=1)=>fractalSignal(noise,p,{...noiseSettings,scale:noiseSettings.scale*m});
 for(let y=0;y<grid.h;y++){const latitude=90-(y+.5)*grid.step,lat=latitude*Math.PI/180,cosLat=Math.cos(lat),sinLat=Math.sin(lat);
  for(let x=0;x<grid.w;x++){const longitude=-180+(x+.5)*grid.step,lon=longitude*Math.PI/180,p=[cosLat*Math.cos(lon),cosLat*Math.sin(lon),sinLat],east=[-Math.sin(lon),Math.cos(lon),0],north=[-sinLat*Math.cos(lon),-sinLat*Math.sin(lon),cosLat];
   const pE=(sample(potentialNoise,displaced(p,east,1))-sample(potentialNoise,displaced(p,east,-1)))/(2*epsilon),pN=(sample(potentialNoise,displaced(p,north,1))-sample(potentialNoise,displaced(p,north,-1)))/(2*epsilon);
   const sE=(sample(streamNoise,displaced(p,east,1))-sample(streamNoise,displaced(p,east,-1)))/(2*epsilon),sN=(sample(streamNoise,displaced(p,north,1))-sample(streamNoise,displaced(p,north,-1)))/(2*epsilon);
   const turbulence=(sample(turbulenceNoise,p,2.5)+sample(turbulenceNoise,p.map(v=>v*1.01+.013),3.5))*.5;
   const u=(settings.potentialStrength*pE+settings.rotationalStrength*sN+prevailingEast)*settings.intensity+turbulence*settings.turbulence*settings.intensity;
   const v=(settings.potentialStrength*pN-settings.rotationalStrength*sE+prevailingNorth)*settings.intensity+turbulence*settings.turbulence*settings.intensity*.35,cell=gridCellIndex(x,y,grid);
   vector.vectors[cell*3]=east[0]*u+north[0]*v;vector.vectors[cell*3+1]=east[1]*u+north[1]*v;vector.vectors[cell*3+2]=east[2]*u+north[2]*v;grid.values[cell]=clamp(Math.hypot(u,v)/5,0,1);
  }
 }return {grid,vector};
}
function combineVectorFields(vectors,enabled,spec){
 const output=makeVectorGrid(makeEmptyGrid(spec)),active=["magnetic","nodes","circulation"].filter(id=>enabled[id]?.enabled&&vectors[id]);
 for(let i=0;i<output.w*output.h;i++){const o=i*3;for(const id of active){output.vectors[o]+=vectors[id].vectors[o];output.vectors[o+1]+=vectors[id].vectors[o+1];output.vectors[o+2]+=vectors[id].vectors[o+2];}}
 return output;
}
function computeFluxDiagnostics(velocity,concentration,spec){
 const flux=makeVectorGrid(makeEmptyGrid(spec)),fluxMagnitude=makeEmptyGrid(spec),divergence=makeEmptyGrid(spec),vorticity=makeEmptyGrid(spec);
 for(let i=0;i<flux.w*flux.h;i++){const o=i*3,a=concentration.values[i];flux.vectors[o]=velocity.vectors[o]*a;flux.vectors[o+1]=velocity.vectors[o+1]*a;flux.vectors[o+2]=velocity.vectors[o+2]*a;fluxMagnitude.values[i]=Math.hypot(flux.vectors[o],flux.vectors[o+1],flux.vectors[o+2]);}
 const components=(index,x,y)=>{const lat=(90-(y+.5)*spec.step)*Math.PI/180,lon=(-180+(x+.5)*spec.step)*Math.PI/180,sl=Math.sin(lat),cl=Math.cos(lat),so=Math.sin(lon),co=Math.cos(lon),o=index*3,v=flux.vectors;return {east:-so*v[o]+co*v[o+1],north:-sl*co*v[o]-sl*so*v[o+1]+cl*v[o+2]};};
 const delta=spec.step*Math.PI/180,wrap=x=>(x+spec.w)%spec.w;
 for(let y=0;y<spec.h;y++){const lat=(90-(y+.5)*spec.step)*Math.PI/180,cos=Math.max(.06,Math.cos(lat)),tan=Math.sin(lat)/cos,upY=Math.max(0,y-1),downY=Math.min(spec.h-1,y+1),latSpan=Math.max(delta,(downY-upY)*delta);
  for(let x=0;x<spec.w;x++){const lx=wrap(x-1),rx=wrap(x+1),left=components(y*spec.w+lx,lx,y),right=components(y*spec.w+rx,rx,y),up=components(upY*spec.w+x,x,upY),down=components(downY*spec.w+x,x,downY),center=components(y*spec.w+x,x,y);
   const dUdl=(right.east-left.east)/(2*delta),dVdl=(right.north-left.north)/(2*delta),dVdp=(up.north-down.north)/latSpan,dUdp=(up.east-down.east)/latSpan,i=y*spec.w+x;
   divergence.values[i]=dUdl/cos+dVdp-center.north*tan;vorticity.values[i]=dVdl/cos-dUdp+center.east*tan;
  }
 }return {flux,fluxMagnitude,divergence,vorticity};
}
function combineFields(fields,mode){
 const first=FIELD_IDS.map(id=>fields[id]).find(Boolean),output=makeEmptyGrid(first||getGridSpec("standard")),active=FIELD_IDS.filter(id=>fields[id]&&fields.enabled?.[id]?.enabled);
 for(let i=0;i<output.values.length;i++){if(!active.length)continue;
  if(mode==="maximum"){let value=0;for(const id of active)value=Math.max(value,fields[id].values[i]);output.values[i]=value;}
  else if(mode==="intersection"){let value=1;for(const id of active)value=Math.min(value,fields[id].values[i]);output.values[i]=value;}
  else{let rest=1;for(const id of active)rest*=1-fields[id].values[i];output.values[i]=1-rest;}
 }return output;
}
async function buildMagicalFields(result,biosphere,config,planet){
 const worldSeed=result?.world?.seed||result?.world?.id||"magical-world",seed=String(worldSeed)+":"+String(planet?.id||"planet"),spec=getGridSpec(config.resolution);
 const cacheKey=JSON.stringify({planetId:planet?.id||null,resolution:config.resolution,fields:config.fields,combineMode:config.combineMode,biosphereUpdatedAt:biosphere?.updatedAt||null,axialTiltDeg:planet?.axialTiltDeg,axialTiltAzimuthDeg:planet?.axialTiltAzimuthDeg});
 let cache=FIELD_CACHE.get(result);if(!cache)FIELD_CACHE.set(result,cache=new Map());if(cache.has(cacheKey))return cache.get(cacheKey);
 const fields={},vectors={},enabled=config.fields;
 if(enabled.ambient.enabled)fields.ambient=generateAmbient(seed,enabled.ambient,spec);
 if(enabled.biological.enabled){const biology=generateBiological(seed,enabled.biological,biosphere,spec);fields.biological=biology.combined;fields.living=biology.living;fields.fossil=biology.fossil;fields.biologicalStats=biology;}
 if(enabled.magnetic.enabled){const magnetic=generateMagnetic(seed,enabled.magnetic,planet,spec);fields.magnetic=magnetic.grid;vectors.magnetic=magnetic.vector;}
 if(enabled.nodes.enabled){const nodes=generateAuraNodes(seed,enabled.nodes,spec);fields.nodes=nodes.grid;vectors.nodes=nodes.vector;fields.auraNodes=nodes.nodes;}
 if(enabled.circulation.enabled){const circulation=generateCirculation(seed,enabled.circulation,spec);fields.circulation=circulation.grid;vectors.circulation=circulation.vector;}
 for(const id of FIELD_IDS)if(!fields[id])fields[id]=makeEmptyGrid(spec);
 fields.enabled=enabled;fields.vectors=vectors;fields.grid=spec;fields.combined=combineFields(fields,config.combineMode);
 fields.vectorCombined=combineVectorFields(vectors,enabled,spec);
 fields.diagnostics=enabled.circulation.enabled?computeFluxDiagnostics(vectors.circulation,fields.combined,spec):null;
 cache.set(cacheKey,fields);while(cache.size>2)cache.delete(cache.keys().next().value);return fields;
}
function sampleGrid(grid, latitude, longitude) {
    const x = (longitude + 180) / grid.step - 0.5;
    const y = clamp((90 - latitude) / grid.step - 0.5, 0, grid.h - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const xa = ((x0 % grid.w) + grid.w) % grid.w, xb = (xa + 1) % grid.w;
    const ya = clamp(y0, 0, grid.h - 1), yb = clamp(y0 + 1, 0, grid.h - 1);
    const a = grid.values[ya * grid.w + xa], b = grid.values[ya * grid.w + xb];
    const c = grid.values[yb * grid.w + xa], d = grid.values[yb * grid.w + xb];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
function sampleVector(grid,latitude,longitude){
 const x=(longitude+180)/grid.step-.5,y=clamp((90-latitude)/grid.step-.5,0,grid.h-1),x0=Math.floor(x),y0=Math.floor(y),fx=x-x0,fy=y-y0;
 const xa=((x0%grid.w)+grid.w)%grid.w,xb=(xa+1)%grid.w,ya=clamp(y0,0,grid.h-1),yb=clamp(y0+1,0,grid.h-1),out=[0,0,0];
 for(let axis=0;axis<3;axis++){const a=grid.vectors[(ya*grid.w+xa)*3+axis],b=grid.vectors[(ya*grid.w+xb)*3+axis],d=grid.vectors[(yb*grid.w+xa)*3+axis],e=grid.vectors[(yb*grid.w+xb)*3+axis];out[axis]=(a*(1-fx)+b*fx)*(1-fy)+(d*(1-fx)+e*fx)*fy;}
 return out;
}
function sampleDepositStrength(finished, hostIds, latitude, longitude, lookup) {
    const deposits = finished?.raster?.geology?.deposits;
    if (!deposits?.data || !deposits.cells?.length || !hostIds.length) return 0;
    const x = clamp(Math.floor((longitude + 180) / deposits.step), 0, deposits.w - 1);
    const y = clamp(Math.floor((90 - latitude) / deposits.step), 0, deposits.h - 1);
    const cell = y * deposits.w + x;
    const keptIndex = lookup[cell];
    if (keptIndex < 0) return 0;
    let strongest = 0;
    for (const id of hostIds) {
        const row = DEPOSIT_INDEX[id];
        if (!Number.isInteger(row)) continue;
        strongest = Math.max(strongest, deposits.data[row * deposits.cells.length + keptIndex] / 255);
    }
    return strongest;
}
function buildDepositLookup(deposits) {
    const lookup = new Int32Array(deposits.w * deposits.h).fill(-1);
    for (let index = 0; index < deposits.cells.length; index++) lookup[deposits.cells[index]] = index;
    return lookup;
}
function combineMaterialFields(fields,material){
 const inputs=material.fieldInputs.filter(id=>fields[id]&&FIELD_IDS.includes(id)),out=makeEmptyGrid(fields.grid);
 for(let i=0;i<out.values.length;i++){if(!inputs.length)continue;const values=inputs.map(id=>fields[id].values[i]);
  if(material.combineMode==="maximum")out.values[i]=Math.max(...values);else if(material.combineMode==="intersection")out.values[i]=Math.min(...values);
  else{let rest=1;for(const value of values)rest*=1-value;out.values[i]=1-rest;}
 }return out;
}
function buildMaterialGrid(finished,fields,material){
 if(!material.fieldInputs.length)throw new Error("Select at least one magical field affinity before mapping this material.");
 const disabled=material.fieldInputs.filter(id=>!fields.enabled?.[id]?.enabled);
 if(disabled.length)throw new Error("Enable these magical field generators before mapping this material: "+disabled.map(id=>FIELD_INFO[id]?.name||id).join(", ")+".");
 if(material.formation==="geological"&&(!finished?.raster?.geology?.deposits?.data||!finished.raster.geology.deposits.cells?.length))throw new Error("This material requires finished geological deposit data. Refinish the planet with geological deposits enabled.");
 if(material.formation==="biological"&&!fields.enabled?.biological?.enabled)throw new Error("Enable the Biological field generator before mapping a biologically accumulated material.");
 if(material.formation==="transport"&&(!fields.enabled?.circulation?.enabled||!fields.diagnostics))throw new Error("Enable Magical circulation before mapping a transport-accumulated material.");
 const combined=combineMaterialFields(fields,material),deposits=finished?.raster?.geology?.deposits,lookup=material.formation==="geological"?buildDepositLookup(deposits):null,out=makeEmptyGrid(fields.grid);
 let maximumConvergence=0;
 if(material.formation==="transport")for(const value of fields.diagnostics.divergence.values)maximumConvergence=Math.max(maximumConvergence,-value);
 for(let i=0;i<out.values.length;i++){const {latitude,longitude}=gridCoordinates(i,out);let value=combined.values[i];
  if(material.formation==="geological")value*=sampleDepositStrength(finished,material.hostDeposits,latitude,longitude,lookup);
  else if(material.formation==="biological"){const living=fields.living?.values[i]||0,fossil=fields.fossil?.values[i]||0;value*=material.biologicalSource==="living"?living:material.biologicalSource==="fossil"?fossil:clamp(living+fossil,0,1);}
  else if(material.formation==="transport")value*=maximumConvergence>1e-9?clamp(-fields.diagnostics.divergence.values[i]/maximumConvergence,0,1):0;
  value=clamp(value*material.enrichment,0,1);out.values[i]=value<material.threshold?0:(value-material.threshold)/(1-material.threshold);
 }return out;
}
function vectorMagnitudeGrid(vector){const grid=makeEmptyGrid(vector);for(let i=0;i<grid.values.length;i++){const o=i*3;grid.values[i]=Math.hypot(vector.vectors[o],vector.vectors[o+1],vector.vectors[o+2]);}return grid;}
function paintGrid(result,grid,rgb,title,note,threshold=.025,vectorGrid=null,signed=false){
 const finished=result?.finished;if(!finished?.raster||!finished?.climate)throw new Error("The finished planet surface is unavailable for magical resource rendering.");
 const color=normalizedRgb(rgb,[83,181,226]),wash={};let maxAbs=0;if(signed){for(const value of grid.values)maxAbs=Math.max(maxAbs,Math.abs(value));maxAbs=Math.max(maxAbs,1e-9);}
 const colorAt=(out,offset,x,y,wet,kk,k3,value,lake)=>{washGround(out,offset,wet,kk,lake);const lat=90-(y+.5)/(MAP_HEIGHT/2)*180,lon=(x+.5)/MAP_WIDTH*360-180,amount=sampleGrid(grid,lat,lon);
  if(signed){const strength=clamp(Math.abs(amount)/maxAbs,0,1);if(strength<threshold)return;inkWash(out,offset,amount>=0?[232,126,91]:[91,157,232],strength,wet,kk,wash);return;}
  if(amount<threshold)return;inkWash(out,offset,color,amount,wet,kk,wash);
 };
 const canvas=document.createElement("canvas");canvas.width=MAP_WIDTH;canvas.height=MAP_HEIGHT;const context=canvas.getContext("2d",{willReadFrequently:true});if(!context)throw new Error("Could not create the magical resource map canvas.");
 const image=context.createImageData(MAP_WIDTH,MAP_HEIGHT),texture={canvas,ctx:context,width:MAP_WIDTH,height:MAP_HEIGHT,image};
 paintFinished(finished.raster,texture,heightLutOf("natural"),{lakes:true,shaded:true,exaggeration:20,colorAt,keep:false});context.putImageData(image,0,0);
 if(vectorGrid){context.save();context.lineWidth=1.5;context.strokeStyle="rgba(245,250,255,.88)";context.fillStyle="rgba(245,250,255,.92)";
  for(let py=46;py<MAP_HEIGHT-46;py+=46){const lat=90-py/MAP_HEIGHT*180,la=lat*Math.PI/180;
   for(let px=54;px<MAP_WIDTH;px+=54){const lon=px/MAP_WIDTH*360-180,lo=lon*Math.PI/180,v=sampleVector(vectorGrid,lat,lon);
    const east=-Math.sin(lo)*v[0]+Math.cos(lo)*v[1],north=-Math.sin(la)*Math.cos(lo)*v[0]-Math.sin(la)*Math.sin(lo)*v[1]+Math.cos(la)*v[2],m=Math.hypot(east,north);if(m<1e-5)continue;
    const length=7+7*clamp(Math.log1p(m)/3,0,1),dx=east/m*length,dy=-north/m*length,ex=px+dx,ey=py+dy;
    context.beginPath();context.moveTo(px-dx*.35,py-dy*.35);context.lineTo(ex,ey);context.stroke();const angle=Math.atan2(dy,dx),head=3.5;
    context.beginPath();context.moveTo(ex,ey);context.lineTo(ex-Math.cos(angle-.55)*head,ey-Math.sin(angle-.55)*head);context.lineTo(ex-Math.cos(angle+.55)*head,ey-Math.sin(angle+.55)*head);context.closePath();context.fill();
   }
  }context.restore();
 }
 const gradient=signed?"linear-gradient(90deg,rgb(91,157,232),rgba(115,132,142,.16),rgb(232,126,91))":"linear-gradient(90deg,rgba(115,132,142,.12),rgb("+color.join(",")+"))";
 const legendScale=signed?'<span>NEGATIVE</span><span class="evo-magical-gradient" style="background:'+gradient+'"></span><span>POSITIVE</span>':'<span>LOW</span><span class="evo-magical-gradient" style="background:'+gradient+'"></span><span>HIGH</span>';
 const legend='<div class="evo-legend-head">'+escapeHtml(title)+'</div><div class="evo-legend-note">'+escapeHtml(note)+'</div><div class="evo-magical-scale">'+legendScale+'</div>';
 return {pixels:new Uint8Array(image.data),width:MAP_WIDTH,height:MAP_HEIGHT,legend,layer:"magical-resource"};
}
function fieldNote(id, config, stats) {
    if (id === "ambient") {
        const item = config.fields.ambient;
        return "Seamless 3D fractal noise · " + item.octaves + " octaves · scale " + item.scale.toFixed(2) +
            " · persistence " + item.persistence.toFixed(2) + " · distortion " + item.distortion.toFixed(2) + ".";
    }
    if (id === "biological") {
        return "Living population ranges: " + (stats?.livingRanges || 0) + " · extinct populations with retained ranges: " +
            (stats?.fossilRanges || 0) + ". Fossil residue decays over a configurable half-life.";
    }
    if (id === "living") {
        return "Current living population ranges: " + (stats?.livingRanges || 0) +
            ". Intensity scales with population carrying capacity and the configured living-biomass strength.";
    }
    if (id === "fossil") {
        return "Residual magical field from extinct populations and their last recorded ranges. Fossil half-life: " +
            config.fields.biological.fossilHalfLifeMyr.toLocaleString() + " million years.";
    }
    if (id === "magnetic") {
        return "Axial-dipole field-strength approximation plus procedural crustal anomalies. Its pole is oriented using the planet's axial tilt and configured longitude; this is not a full core-dynamo simulation.";
    }
    if(id==="nodes"){const item=config.fields.nodes;return item.count+" aura nodes · "+Math.round(item.negativeRatio*100)+"% negative monopoles · "+Math.round(item.dipoleRatio*100)+"% dipoles · "+item.clusterCount+" cluster centers.";}
    if(id==="circulation"){const item=config.fields.circulation;return "Spherical flow · potential "+item.potentialStrength.toFixed(2)+" · rotational "+item.rotationalStrength.toFixed(2)+" · prevailing bearing "+item.prevailingBearingDeg.toFixed(0)+"° · turbulence "+item.turbulence.toFixed(2)+".";}
    return "Combined from enabled magical field generators using the "+config.combineMode+" rule.";
}
export async function paintMagicalResource(result,biosphere,config,planet,viewId){
 if(!FIELD_IDS.some(id=>config.fields[id]?.enabled))throw new Error("Enable at least one magical field generator before displaying magical geography.");
 const fields=await buildMagicalFields(result,biosphere,config,planet);
 if(viewId.startsWith("field:")){const id=viewId.slice(6),source=id==="living"||id==="fossil"?"biological":id;if(id!=="combined"&&(!FIELD_IDS.includes(source)||!config.fields[source]?.enabled))throw new Error("Enable the selected magical field generator before displaying this map.");}
 if(viewId.startsWith("vector:")){
  const id=viewId.slice(7),source=id==="combined"?null:id;if(source&&(!fields.vectors[source]||!config.fields[source]?.enabled))throw new Error("Enable the selected vector-field generator before displaying its direction map.");
  const vector=source?fields.vectors[source]:fields.vectorCombined,mag=source?fields[source]:vectorMagnitudeGrid(vector);
  return paintGrid(result,mag,source?FIELD_INFO[source].color:[103,207,207],source?FIELD_INFO[source].name+" · vector":"Combined magical vector field","Arrows show vectors projected onto the planetary surface. Direction indicates orientation; arrow length indicates relative strength.",.005,vector);
 }
 if(viewId.startsWith("derived:")){
  if(!fields.diagnostics)throw new Error("Enable Magical circulation to calculate transport flux, divergence, and vorticity.");
  const kind=viewId.slice(8),diagnostic=fields.diagnostics;
  if(kind==="flux"){const normalized=makeEmptyGrid(fields.grid);let maximum=0;for(const value of diagnostic.fluxMagnitude.values)maximum=Math.max(maximum,value);const scale=Math.max(maximum,1e-9);for(let i=0;i<normalized.values.length;i++)normalized.values[i]=diagnostic.fluxMagnitude.values[i]/scale;return paintGrid(result,normalized,[83,194,203],"Magical transport flux","Circulation velocity multiplied by combined magical-field concentration; shows relative transported intensity.",.005,diagnostic.flux);}
  if(kind==="divergence"||kind==="vorticity"){const title=kind==="divergence"?"Flux divergence":"Flux vorticity",note=kind==="divergence"?"Positive values indicate local outflow; negative values indicate convergence and accumulation.":"Signed rotational strength of transported magical flux around the surface normal.";return paintGrid(result,diagnostic[kind],[232,126,91],title,note,.015,null,true);}
  throw new Error("Unknown magical diagnostic view: "+kind);
 }
 if(viewId.startsWith("material:")){
  const material=config.materials.find(item=>"material:"+item.id===viewId);if(!material)throw new Error("The selected magical material definition no longer exists.");
  if(material.formation==="geological"&&!material.hostDeposits.length)throw new Error("This geological magical material has no host deposit systems selected.");
  if(material.formation==="biological"&&!config.fields.biological.enabled)throw new Error("Enable the Biological field generator before mapping this material.");
  if(material.formation==="transport"&&!config.fields.circulation.enabled)throw new Error("Enable Magical circulation before mapping this transport-accumulated material.");
  const grid=buildMaterialGrid(result.finished,fields,material),hosts=material.hostDeposits.map(id=>DEPOSITS[DEPOSIT_INDEX[id]]?.name).filter(Boolean),sources=material.fieldInputs.map(id=>FIELD_INFO[id]?.name||id);
  const category=MATERIAL_CATEGORIES.find(([id])=>id===material.category)?.[1]||"Magical material",formation=material.formation==="geological"?"Geological host: "+hosts.join(", "):material.formation==="biological"?"Biological accumulation · "+material.biologicalSource+" organisms":material.formation==="transport"?"Magical transport convergence":"Direct magical-field crystallization";
  return paintGrid(result,grid,material.rgb,material.name,category+" · "+formation+" · Field affinity: "+sources.join(", ")+" · Threshold "+material.threshold.toFixed(2)+" · Enrichment "+material.enrichment.toFixed(2)+".");
 }
 const id=viewId.startsWith("field:")?viewId.slice(6):"combined",selected=id==="combined"?fields.combined:id==="fossil"?(fields.fossil||makeEmptyGrid(fields.grid)):(fields[id]||makeEmptyGrid(fields.grid));
 const info=id==="combined"?["Combined magical field",fieldNote("combined",config)]:[id==="fossil"?"Paleobiological residue":id==="living"?"Living biological field":(FIELD_INFO[id]?.name||"Magical field"),fieldNote(id,config,fields.biologicalStats)];
 const color=id==="combined"?[205,125,246]:id==="living"?[104,213,137]:(FIELD_INFO[id]?.color||[205,125,246]);
 return paintGrid(result,selected,color,info[0],info[1],.015);
}
export const MAGICAL_FIELD_DEFINITIONS = FIELD_INFO;
export const MAGICAL_FIELD_DEFAULTS = FIELD_DEFAULTS;
export const MAGICAL_MATERIAL_CATEGORIES = MATERIAL_CATEGORIES;
export const MAGICAL_DEPOSIT_HOSTS = DEPOSIT_HOSTS;
export const MAGICAL_FIELD_IDS = FIELD_IDS;
