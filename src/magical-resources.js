import { FastNoise } from "../vendor/world-orogen/full/v2/js/core/fast-noise.js";
import { paintFinished } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../vendor/world-orogen/full/v2/js/evolution/looks.js";
import { washGround, inkWash } from "../vendor/world-orogen/full/v2/js/evolution/geology-view.js";
import { DEPOSITS, DEPOSIT_INDEX } from "../vendor/world-orogen/full/v2/js/geology/deposits.js";

const MAP_WIDTH = 2048;
const MAP_HEIGHT = 1024;
const GRID_PRESETS = Object.freeze({
    preview: { w: 512, h: 256 },
    standard: { w: 1024, h: 512 },
    high: { w: 2048, h: 1024 }
});
const FIELD_TYPE_INFO = Object.freeze({
    ambient: {
        name: "Ambient fractal field",
        description: "A seamless, planet-wide field generated from spherical fractal noise.",
        color: [83, 177, 226]
    },
    biological: {
        name: "Ecosystem biomass",
        description: "Forest canopy on land and coral reefs, kelp forests, seagrass, and productive waters at sea.",
        color: [73, 180, 112]
    },
    magnetic: {
        name: "Planetary magnetic field",
        description: "A tilted dipole field with procedural crustal magnetic anomalies.",
        color: [157, 119, 232]
    },
    nodes: {
        name: "Aura sources",
        description: "Positive and negative monopoles and dipoles with an unbounded inverse-square falloff.",
        color: [224, 161, 77]
    },
    circulation: {
        name: "Magical circulation",
        description: "A spherical flow field composed from potential flow, vortices, prevailing currents, and turbulence.",
        color: [65, 190, 181]
    }
});
const FIELD_TYPE_LIST = Object.freeze(Object.keys(FIELD_TYPE_INFO));
const FIELD_DEFAULTS = Object.freeze({
    ambient: {
        intensity: 1, scale: 2.2, octaves: 5,
        persistence: 0.55, lacunarity: 2, distortion: 0.22
    },
    biological: {
        intensity: 1,
        forestStrength: 1,
        coralReefStrength: 1,
        kelpForestStrength: 0.8,
        seagrassStrength: 0.55,
        productiveWaterStrength: 0.7
    },
    magnetic: {
        intensity: 1, dipoleStrength: 1,
        dipoleTiltDeg: null, poleLongitudeDeg: null,
        anomalyStrength: 0.45, anomalyScale: 2.8, anomalyOctaves: 3
    },
    nodes: {
        intensity: 1, count: 18, coreRadiusDeg: 3,
        clustering: 0.45, clusterCount: 4, strengthVariation: 0.3,
        negativeRatio: 0.5, dipoleRatio: 0.35, dipoleSeparationDeg: 7
    },
    circulation: {
        intensity: 1, scale: 2.4, octaves: 4, persistence: 0.55,
        potentialStrength: 0.35, rotationalStrength: 1,
        prevailingBearingDeg: 90, prevailingStrength: 0.18, turbulence: 0.22
    }
});
const DEFAULT_PALETTES = Object.freeze({
    ambient: [[39, 96, 172], [87, 202, 220]],
    biological: [[32, 109, 67], [103, 205, 130]],
    magnetic: [[68, 47, 133], [201, 160, 246]],
    nodes: [[153, 91, 38], [246, 202, 109]],
    circulation: [[25, 105, 129], [93, 220, 197]]
});
const COMBINED_PALETTE = [[92, 99, 179], [195, 130, 227]];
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
const BIOME_FOREST_FALLBACK = Object.freeze([
    0, 0, 0, 0.08, 0.72, 0.8, 0.88, 0.93, 1, 0.72, 0.28, 0.22, 0.45, 0.05, 0.02, 0, 0
]);
const BIO_COMPONENTS = Object.freeze([
    ["forest", "Forest canopy"],
    ["coralReef", "Coral reef"],
    ["kelpForest", "Kelp forest"],
    ["seagrass", "Seagrass beds"],
    ["productiveWater", "Productive upwelling waters"]
]);
const FIELD_CACHE = new WeakMap();

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}
function smooth(start, end, value) {
    const t = clamp((value - start) / (end - start), 0, 1);
    return t * t * (3 - 2 * t);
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
function normalizePalette(value, fallback) {
    if (!Array.isArray(value) || !value.length) return fallback.map(color => [...color]);
    return value.slice(0, 5).map(color => normalizedRgb(color, fallback[0]));
}
function normalizeFieldSettings(type, saved, planet) {
    const defaults = FIELD_DEFAULTS[type];
    const value = saved && typeof saved === "object" ? saved : {};
    const output = { ...defaults };
    if (type === "ambient") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.scale = numberValue(value.scale, defaults.scale, 0.25, 8);
        output.octaves = Math.round(numberValue(value.octaves, defaults.octaves, 1, 8));
        output.persistence = numberValue(value.persistence, defaults.persistence, 0.1, 0.95);
        output.lacunarity = numberValue(value.lacunarity, defaults.lacunarity, 1.25, 3.5);
        output.distortion = numberValue(value.distortion, defaults.distortion, 0, 1);
    } else if (type === "biological") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.forestStrength = numberValue(value.forestStrength, defaults.forestStrength, 0, 2);
        output.coralReefStrength = numberValue(value.coralReefStrength, defaults.coralReefStrength, 0, 2);
        output.kelpForestStrength = numberValue(value.kelpForestStrength, defaults.kelpForestStrength, 0, 2);
        output.seagrassStrength = numberValue(value.seagrassStrength, defaults.seagrassStrength, 0, 2);
        output.productiveWaterStrength = numberValue(value.productiveWaterStrength, defaults.productiveWaterStrength, 0, 2);
    } else if (type === "magnetic") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.dipoleStrength = numberValue(value.dipoleStrength, defaults.dipoleStrength, 0, 2);
        output.dipoleTiltDeg = numberValue(value.dipoleTiltDeg, planet?.axialTiltDeg ?? 12, 0, 80);
        output.poleLongitudeDeg = numberValue(value.poleLongitudeDeg, planet?.axialTiltAzimuthDeg ?? 0, -180, 180);
        output.anomalyStrength = numberValue(value.anomalyStrength, defaults.anomalyStrength, 0, 2);
        output.anomalyScale = numberValue(value.anomalyScale, defaults.anomalyScale, 0.25, 8);
        output.anomalyOctaves = Math.round(numberValue(value.anomalyOctaves, defaults.anomalyOctaves, 1, 7));
    } else if (type === "nodes") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.count = Math.round(numberValue(value.count, defaults.count, 1, 120));
        output.coreRadiusDeg = numberValue(value.coreRadiusDeg ?? value.radiusDeg, defaults.coreRadiusDeg, 0.25, 20);
        output.clustering = numberValue(value.clustering, defaults.clustering, 0, 1);
        output.clusterCount = Math.round(numberValue(value.clusterCount, defaults.clusterCount, 1, 20));
        output.strengthVariation = numberValue(value.strengthVariation, defaults.strengthVariation, 0, 0.9);
        output.negativeRatio = numberValue(value.negativeRatio, defaults.negativeRatio, 0, 1);
        output.dipoleRatio = numberValue(value.dipoleRatio, defaults.dipoleRatio, 0, 1);
        output.dipoleSeparationDeg = numberValue(value.dipoleSeparationDeg, defaults.dipoleSeparationDeg, 1, 35);
    } else if (type === "circulation") {
        output.intensity = numberValue(value.intensity, defaults.intensity, 0, 2);
        output.scale = numberValue(value.scale, defaults.scale, 0.25, 10);
        output.octaves = Math.round(numberValue(value.octaves, defaults.octaves, 1, 8));
        output.persistence = numberValue(value.persistence, defaults.persistence, 0.1, 0.95);
        output.potentialStrength = numberValue(value.potentialStrength, defaults.potentialStrength, 0, 2);
        output.rotationalStrength = numberValue(value.rotationalStrength, defaults.rotationalStrength, 0, 2);
        output.prevailingBearingDeg = numberValue(value.prevailingBearingDeg, defaults.prevailingBearingDeg, -180, 180);
        output.prevailingStrength = numberValue(value.prevailingStrength, defaults.prevailingStrength, 0, 2);
        output.turbulence = numberValue(value.turbulence, defaults.turbulence, 0, 1);
    }
    return output;
}
function createFieldDefinition(type, name, id = null, planet = null) {
    if (!FIELD_TYPE_LIST.includes(type)) throw new Error("Unknown magical field source: " + type);
    return {
        id: id || type + "-" + makeRandom(type + ":" + Date.now())().toString(36).slice(2, 10),
        name: String(name || FIELD_TYPE_INFO[type].name).trim().slice(0, 60),
        type,
        enabled: true,
        seed: "",
        settings: normalizeFieldSettings(type, null, planet),
        colors: normalizePalette(DEFAULT_PALETTES[type], DEFAULT_PALETTES[type])
    };
}
function normalizeFieldDefinition(saved, index, planet) {
    const item = saved && typeof saved === "object" ? saved : {};
    const type = FIELD_TYPE_LIST.includes(item.type) ? item.type :
        FIELD_TYPE_LIST.includes(item.generator) ? item.generator :
        FIELD_TYPE_LIST.includes(item.id) ? item.id : "ambient";
    const defaults = createFieldDefinition(type, FIELD_TYPE_INFO[type].name, type + "-field-" + (index + 1), planet);
    const rawSettings = item.settings && typeof item.settings === "object" ? item.settings : item;
    return {
        id: String(item.id || defaults.id).trim().slice(0, 100) || defaults.id,
        name: String(item.name || defaults.name).trim().slice(0, 60) || defaults.name,
        type,
        enabled: item.enabled !== false,
        seed: String(item.seed ?? "").slice(0, 80),
        settings: normalizeFieldSettings(type, rawSettings, planet),
        colors: normalizePalette(item.colors || item.colorStops, DEFAULT_PALETTES[type])
    };
}
function normalizeMaterial(material, fields) {
    const item = material && typeof material === "object" ? material : {};
    const legacyInputs = Array.isArray(item.fieldInputs) ? item.fieldInputs : [];
    const requestedIds = Array.isArray(item.fieldIds) ? item.fieldIds : legacyInputs;
    const fieldIds = [...new Set(requestedIds.map(id => {
        if (fields.some(field => field.id === id)) return id;
        const legacy = fields.find(field => field.type === id);
        return legacy?.id || null;
    }).filter(Boolean))];
    return {
        id: String(item.id || ""),
        name: String(item.name || "Unnamed magical material").trim().slice(0, 60),
        category: MATERIAL_CATEGORIES.some(([id]) => id === item.category) ? item.category : "crystal",
        rgb: normalizedRgb(item.rgb, [83, 181, 226]),
        formation: ["field", "geological", "biological", "transport"].includes(item.formation) ? item.formation : "field",
        fieldIds,
        combineMode: ["maximum", "additive", "intersection"].includes(item.combineMode) ? item.combineMode : "maximum",
        threshold: numberValue(item.threshold, 0.2, 0.01, 0.99),
        enrichment: numberValue(item.enrichment, 1, 0.1, 2),
        hostDeposits: Array.isArray(item.hostDeposits)
            ? [...new Set(item.hostDeposits.filter(id => Object.prototype.hasOwnProperty.call(DEPOSIT_INDEX, id)))]
            : []
    };
}
export function createDefaultMagicalConfiguration() {
    return {
        schemaVersion: 3,
        resolution: "standard",
        combineMode: "additive",
        fields: [],
        materials: [],
        selectedView: "field:combined"
    };
}
export function normalizeMagicalConfiguration(saved, planet) {
    const base = createDefaultMagicalConfiguration(planet);
    const item = saved && typeof saved === "object" ? saved : {};
    let fields = [];
    if (Array.isArray(item.fields)) {
        fields = item.fields.map((field, index) => normalizeFieldDefinition(field, index, planet));
    } else if (item.fields && typeof item.fields === "object") {
        for (const type of FIELD_TYPE_LIST) {
            const legacy = item.fields[type];
            if (!legacy || legacy.enabled !== true) continue;
            fields.push(normalizeFieldDefinition({
                id: "migrated-" + type,
                name: FIELD_TYPE_INFO[type].name,
                type,
                enabled: true,
                settings: legacy,
                colors: DEFAULT_PALETTES[type]
            }, fields.length, planet));
        }
    }
    if (!fields.length) fields = base.fields;
    const usedIds = new Set();
    fields = fields.map((field, index) => {
        let id = field.id;
        while (usedIds.has(id)) id = field.id + "-" + (index + 1);
        usedIds.add(id);
        return { ...field, id };
    });
    const defaultFieldView = "field:" + (fields.find(field => field.enabled)?.id || "combined");
    const materials = Array.isArray(item.materials)
        ? item.materials.map(material => normalizeMaterial(material, fields)).filter(material => material.id && material.name)
        : [];
    let selectedView = String(item.selectedView || base.selectedView);
    if (selectedView === "field:ambient" || selectedView === "field:biological" ||
        selectedView === "field:magnetic" || selectedView === "field:nodes" || selectedView === "field:circulation") {
        const type = selectedView.slice(6);
        selectedView = "field:" + (fields.find(field => field.type === type && field.enabled)?.id || fields.find(field => field.type === type)?.id || defaultFieldView.slice(6));
    }
    if (selectedView.startsWith("material:")) {
        if (!materials.some(material => "material:" + material.id === selectedView)) selectedView = defaultFieldView;
    } else if (selectedView.startsWith("field:")) {
        const id = selectedView.slice(6);
        if (id !== "combined" && !fields.some(field => field.id === id)) selectedView = defaultFieldView;
    } else if (selectedView.startsWith("vector:")) {
        const id = selectedView.slice(7);
        if (id !== "combined" && !fields.some(field => field.id === id && ["magnetic", "nodes", "circulation"].includes(field.type))) {
            selectedView = defaultFieldView;
        }
    } else if (selectedView.startsWith("derived:")) {
        if (!["flux", "divergence", "vorticity"].includes(selectedView.slice(8))) selectedView = "field:" + fields[0].id;
    } else if (selectedView.startsWith("component:")) {
        const [, id, component] = selectedView.split(":");
        if (!fields.some(field => field.id === id && field.type === "biological") ||
            !BIO_COMPONENTS.some(([key]) => key === component)) selectedView = defaultFieldView;
    } else selectedView = defaultFieldView;
    return {
        schemaVersion: 3,
        resolution: ["preview", "standard", "high"].includes(item.resolution) ? item.resolution : "standard",
        combineMode: ["maximum", "additive", "intersection"].includes(item.combineMode) ? item.combineMode : "additive",
        fields,
        materials,
        selectedView
    };
}
function getGridSpec(resolution) {
    const preset = GRID_PRESETS[resolution] || GRID_PRESETS.standard;
    return { w: preset.w, h: preset.h, step: 360 / preset.w };
}
function makeEmptyGrid(spec = getGridSpec("standard")) {
    return { w: spec.w, h: spec.h, step: spec.step, values: new Float32Array(spec.w * spec.h) };
}
function makeVectorGrid(grid) {
    return { w: grid.w, h: grid.h, step: grid.step, vectors: new Float32Array(grid.w * grid.h * 3) };
}
function gridCellIndex(x, y, grid) {
    return y * grid.w + x;
}
function gridCoordinates(index, grid) {
    const x = index % grid.w, y = Math.floor(index / grid.w);
    return { longitude: -180 + (x + 0.5) * grid.step, latitude: 90 - (y + 0.5) * grid.step };
}
function normalizeVector(vector) {
    const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
    return [vector[0] / length, vector[1] / length, vector[2] / length];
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
    let frequency = settings.scale, amplitude = 1, total = 0, maximum = 0;
    for (let octave = 0; octave < settings.octaves; octave++) {
        total += noise.noise3D(x * frequency, y * frequency, z * frequency) * amplitude;
        maximum += amplitude;
        amplitude *= settings.persistence;
        frequency *= settings.lacunarity ?? 2;
    }
    return clamp(0.5 + 0.5 * total / Math.max(1e-9, maximum), 0, 1);
}
function fractalSignal(noise, direction, settings) {
    return fractalNoise(noise, direction[0], direction[1], direction[2], settings) * 2 - 1;
}
function makeLatLonGrid(spec) {
    return { w: spec.w, h: spec.h, step: spec.step, values: new Float32Array(spec.w * spec.h) };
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
function sampleVector(grid, latitude, longitude) {
    const x = (longitude + 180) / grid.step - 0.5;
    const y = clamp((90 - latitude) / grid.step - 0.5, 0, grid.h - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const xa = ((x0 % grid.w) + grid.w) % grid.w, xb = (xa + 1) % grid.w;
    const ya = clamp(y0, 0, grid.h - 1), yb = clamp(y0 + 1, 0, grid.h - 1);
    const values = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
        const a = grid.vectors[(ya * grid.w + xa) * 3 + axis];
        const b = grid.vectors[(ya * grid.w + xb) * 3 + axis];
        const c = grid.vectors[(yb * grid.w + xa) * 3 + axis];
        const d = grid.vectors[(yb * grid.w + xb) * 3 + axis];
        values[axis] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    }
    return values;
}
function sampleRasterArray(values, width, height, latitude, longitude, fallback = 0) {
    if (!values || values.length < width * height || !width || !height) return fallback;
    const x = (longitude + 180) / 360 * width - 0.5;
    const y = (90 - latitude) / 180 * height - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const xa = ((x0 % width) + width) % width, xb = (xa + 1) % width;
    const ya = clamp(y0, 0, height - 1), yb = clamp(y0 + 1, 0, height - 1);
    const a = Number(values[ya * width + xa]), b = Number(values[ya * width + xb]);
    const c = Number(values[yb * width + xa]), d = Number(values[yb * width + xb]);
    if (![a, b, c, d].every(Number.isFinite)) return fallback;
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
function sampleClimateArray(values, climate, latitude, longitude, fallback = 0) {
    const width=Number(climate?.grid?.w)||360,height=Number(climate?.grid?.h)||180;
    return sampleRasterArray(values,width,height,latitude,longitude,fallback);
}
function generateAmbient(seed, settings, spec) {
    const grid = makeEmptyGrid(spec);
    const noise = new FastNoise(hashSeed(seed + ":ambient"));
    const warpNoise = new FastNoise(hashSeed(seed + ":ambient-warp"));
    for (let y = 0; y < grid.h; y++) {
        const latitude = 90 - (y + 0.5) * grid.step;
        const lat = latitude * Math.PI / 180, cosLat = Math.cos(lat), sinLat = Math.sin(lat);
        for (let x = 0; x < grid.w; x++) {
            const longitude = -180 + (x + 0.5) * grid.step;
            const lon = longitude * Math.PI / 180;
            const point = [cosLat * Math.cos(lon), cosLat * Math.sin(lon), sinLat];
            grid.values[gridCellIndex(x, y, grid)] = clamp(
                fractalNoise(noise, point[0], point[1], point[2], settings, warpNoise) * settings.intensity, 0, 1
            );
        }
    }
    return grid;
}
function generateBiological(finished, settings, spec) {
    const grid = makeEmptyGrid(spec);
    const components = Object.fromEntries(BIO_COMPONENTS.map(([id]) => [id, makeEmptyGrid(spec)]));
    const raster = finished?.climate?.raster;
    const surface = finished?.raster;
    const climate = finished?.climate;
    const rasterW = Number(raster?.w) || 0, rasterH = Number(raster?.h) || 0;
    const forestValues = raster?.forest;
    const coverValues = raster?.cover;
    const bathymetry = surface?.heightM;
    const oceanMask = surface?.ocean;
    const surfaceW = Number(surface?.w) || 0, surfaceH = Number(surface?.h) || 0;
    let landSamples = 0, marineSamples = 0;
    for (let y = 0; y < grid.h; y++) {
        const latitude = 90 - (y + 0.5) * grid.step;
        for (let x = 0; x < grid.w; x++) {
            const longitude = -180 + (x + 0.5) * grid.step;
            const cell = gridCellIndex(x, y, grid);
            const heightM = sampleRasterArray(bathymetry, surfaceW, surfaceH, latitude, longitude, 0);
            const ocean = sampleRasterArray(oceanMask, surfaceW, surfaceH, latitude, longitude, heightM <= 0 ? 1 : 0) > 0.5;
            if (!ocean) {
                let forest = 0;
                if (forestValues && rasterW && rasterH) {
                    forest = sampleRasterArray(forestValues, rasterW, rasterH, latitude, longitude, 0) / 255;
                } else if (coverValues && rasterW && rasterH) {
                    const biome = Math.round(sampleRasterArray(coverValues, rasterW, rasterH, latitude, longitude, 0)) & 31;
                    forest = BIOME_FOREST_FALLBACK[biome] || 0;
                }
                const value = clamp(forest * settings.forestStrength * settings.intensity, 0, 1);
                components.forest.values[cell] = value;
                landSamples++;
            } else {
                const depthM = Math.max(0, -heightM);
                const temperature = sampleClimateArray(climate?.Tsea?.year, climate, latitude, longitude, 0);
                const seaIce = clamp(sampleClimateArray(climate?.seaIce?.year, climate, latitude, longitude, 0), 0, 1);
                const upwelling = Math.max(0, sampleClimateArray(climate?.upwelling?.year, climate, latitude, longitude, 0));
                const shelf = 1 - smooth(40, 180, depthM);
                const shallow = 1 - smooth(18, 65, depthM);
                const coralTemperature = smooth(20, 25, temperature) * (1 - smooth(29.5, 32, temperature));
                const coral = coralTemperature * shallow * (1 - seaIce) * (1 - smooth(0.8, 2.4, upwelling));
                const kelpTemperature = smooth(4, 9, temperature) * (1 - smooth(19, 23, temperature));
                const kelp = kelpTemperature * shelf * (1 - seaIce) * (0.3 + 0.7 * smooth(0.05, 0.7, upwelling));
                const grassTemperature = smooth(15, 20, temperature) * (1 - smooth(30, 34, temperature));
                const seagrass = grassTemperature * (1 - smooth(12, 45, depthM)) * (1 - seaIce) *
                    (1 - smooth(1, 2.7, upwelling));
                const productiveWater = smooth(0.08, 0.8, upwelling) * (1 - smooth(3, 7, upwelling)) *
                    (1 - seaIce) * (0.45 + 0.55 * shelf);
                components.coralReef.values[cell] = clamp(coral * settings.coralReefStrength * settings.intensity, 0, 1);
                components.kelpForest.values[cell] = clamp(kelp * settings.kelpForestStrength * settings.intensity, 0, 1);
                components.seagrass.values[cell] = clamp(seagrass * settings.seagrassStrength * settings.intensity, 0, 1);
                components.productiveWater.values[cell] = clamp(productiveWater * settings.productiveWaterStrength * settings.intensity, 0, 1);
                marineSamples++;
            }
            let remainder = 1;
            for (const [id] of BIO_COMPONENTS) remainder *= 1 - components[id].values[cell];
            grid.values[cell] = clamp(1 - remainder, 0, 1);
        }
    }
    return { grid, components, stats: { landSamples, marineSamples, forestAvailable: Boolean(forestValues) } };
}
function generateMagnetic(seed, settings, planet, spec) {
    const grid = makeEmptyGrid(spec), vector = makeVectorGrid(grid);
    const noise = new FastNoise(hashSeed(seed + ":magnetic-anomalies"));
    const tilt = settings.dipoleTiltDeg * Math.PI / 180;
    const poleLongitude = settings.poleLongitudeDeg * Math.PI / 180;
    const axis = [Math.sin(tilt) * Math.cos(poleLongitude), Math.sin(tilt) * Math.sin(poleLongitude), Math.cos(tilt)];
    const anomalySettings = {
        scale: settings.anomalyScale, octaves: settings.anomalyOctaves,
        persistence: 0.58, lacunarity: 2, distortion: 0
    };
    for (let y = 0; y < grid.h; y++) {
        const latitude = 90 - (y + 0.5) * grid.step;
        const lat = latitude * Math.PI / 180, cosLat = Math.cos(lat), sinLat = Math.sin(lat);
        for (let x = 0; x < grid.w; x++) {
            const longitude = -180 + (x + 0.5) * grid.step;
            const lon = longitude * Math.PI / 180;
            const point = [cosLat * Math.cos(lon), cosLat * Math.sin(lon), sinLat];
            const alignment = point[0] * axis[0] + point[1] * axis[1] + point[2] * axis[2];
            const anomaly = fractalNoise(noise, point[0], point[1], point[2], anomalySettings);
            const scale = settings.dipoleStrength * settings.intensity * clamp(1 + (anomaly - 0.5) * 2 * settings.anomalyStrength, 0, 2);
            const cell = gridCellIndex(x, y, grid);
            const bx = (3 * alignment * point[0] - axis[0]) * scale;
            const by = (3 * alignment * point[1] - axis[1]) * scale;
            const bz = (3 * alignment * point[2] - axis[2]) * scale;
            vector.vectors[cell * 3] = bx;
            vector.vectors[cell * 3 + 1] = by;
            vector.vectors[cell * 3 + 2] = bz;
            grid.values[cell] = clamp(Math.hypot(bx, by, bz) * 0.5, 0, 1);
        }
    }
    return { grid, vector };
}
function sphericalDistanceSquared(a, b) {
    return Math.max(0, 2 - 2 * clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
}
export function magicalFieldFalloff(distanceRadians, coreRadiusRadians) {
    const distance=Math.max(0,Number(distanceRadians)||0);
    const core=Math.max(1e-6,Number(coreRadiusRadians)||1e-6);
    const coreSquared=core*core;
    return coreSquared/(distance*distance+coreSquared);
}
function generateAuraNodes(seed, settings, spec) {
    const grid = makeEmptyGrid(spec), vector = makeVectorGrid(grid);
    const random = makeRandom(seed + ":aura-nodes"), centers = [];
    const distributedOffset = random() * Math.PI * 2, goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let index = 0; index < settings.clusterCount; index++) {
        const z = random() * 2 - 1, longitude = random() * Math.PI * 2 - Math.PI;
        const radius = Math.sqrt(Math.max(0, 1 - z * z));
        centers.push([radius * Math.cos(longitude), radius * Math.sin(longitude), z]);
    }
    const sources = [];
    for (let index = 0; index < settings.count; index++) {
        let direction;
        if (random() < settings.clustering && centers.length) {
            const center = centers[Math.floor(random() * centers.length)];
            const distance = Math.pow(random(), 1.7) * (0.08 + settings.coreRadiusDeg * Math.PI / 180 * 3.5);
            const bearing = random() * Math.PI * 2;
            const reference = Math.abs(center[2]) > 0.94 ? [0, 1, 0] : [0, 0, 1];
            const east = normalizeVector([
                reference[1] * center[2] - reference[2] * center[1],
                reference[2] * center[0] - reference[0] * center[2],
                reference[0] * center[1] - reference[1] * center[0]
            ]);
            const north = [
                center[1] * east[2] - center[2] * east[1],
                center[2] * east[0] - center[0] * east[2],
                center[0] * east[1] - center[1] * east[0]
            ];
            direction = normalizeVector(center.map((value, axis) => value * Math.cos(distance) +
                (east[axis] * Math.cos(bearing) + north[axis] * Math.sin(bearing)) * Math.sin(distance)));
        } else {
            const z = 1 - 2 * (index + 0.5) / settings.count;
            const longitude = distributedOffset + index * goldenAngle;
            const radius = Math.sqrt(Math.max(0, 1 - z * z));
            direction = [radius * Math.cos(longitude), radius * Math.sin(longitude), z];
        }
        const polarity = random() < settings.negativeRatio ? -1 : 1;
        const strength = settings.intensity * (1 + (random() * 2 - 1) * settings.strengthVariation);
        if (random() < settings.dipoleRatio) {
            const reference = Math.abs(direction[2]) > 0.94 ? [0, 1, 0] : [0, 0, 1];
            const east = normalizeVector([
                reference[1] * direction[2] - reference[2] * direction[1],
                reference[2] * direction[0] - reference[0] * direction[2],
                reference[0] * direction[1] - reference[1] * direction[0]
            ]);
            const north = [
                direction[1] * east[2] - direction[2] * east[1],
                direction[2] * east[0] - direction[0] * east[2],
                direction[0] * east[1] - direction[1] * east[0]
            ];
            const angle = random() * Math.PI * 2;
            const axis = east.map((value, i) => value * Math.cos(angle) + north[i] * Math.sin(angle));
            const half = settings.dipoleSeparationDeg * Math.PI / 360;
            const positive = normalizeVector(direction.map((value, i) => value * Math.cos(half) + axis[i] * Math.sin(half)));
            const negative = normalizeVector(direction.map((value, i) => value * Math.cos(half) - axis[i] * Math.sin(half)));
            sources.push({ direction: positive, charge: strength * polarity });
            sources.push({ direction: negative, charge: -strength * polarity });
        } else {
            sources.push({ direction, charge: strength * polarity });
        }
    }
    const coreRadius = settings.coreRadiusDeg * Math.PI / 180;
    for (let y = 0; y < grid.h; y++) {
        const latitude = 90 - (y + 0.5) * grid.step;
        const lat = latitude * Math.PI / 180, cosLat = Math.cos(lat), sinLat = Math.sin(lat);
        for (let x = 0; x < grid.w; x++) {
            const longitude = -180 + (x + 0.5) * grid.step;
            const lon = longitude * Math.PI / 180;
            const point = [cosLat * Math.cos(lon), cosLat * Math.sin(lon), sinLat];
            let potential = 0, vx = 0, vy = 0, vz = 0;
            for (const source of sources) {
                const alignment = clamp(point[0] * source.direction[0] + point[1] * source.direction[1] + point[2] * source.direction[2], -1, 1);
                const angle = Math.acos(alignment);
                const inverseSquare = magicalFieldFalloff(angle, coreRadius);
                const contribution = source.charge * inverseSquare;
                potential += contribution;
                const tangent = [
                    point[0] - alignment * source.direction[0],
                    point[1] - alignment * source.direction[1],
                    point[2] - alignment * source.direction[2]
                ];
                const length = Math.hypot(tangent[0], tangent[1], tangent[2]);
                if (length > 1e-7) {
                    const scale = contribution / length;
                    vx += tangent[0] * scale;
                    vy += tangent[1] * scale;
                    vz += tangent[2] * scale;
                }
            }
            const cell = gridCellIndex(x, y, grid);
            grid.values[cell] = clamp(Math.abs(potential), 0, 1);
            vector.vectors[cell * 3] = vx;
            vector.vectors[cell * 3 + 1] = vy;
            vector.vectors[cell * 3 + 2] = vz;
        }
    }
    return { grid, vector, sources };
}
function generateCirculation(seed, settings, spec) {
    const grid = makeEmptyGrid(spec), vector = makeVectorGrid(grid);
    const potentialNoise = new FastNoise(hashSeed(seed + ":magic-potential-flow"));
    const streamNoise = new FastNoise(hashSeed(seed + ":magic-stream-function"));
    const turbulenceNoise = new FastNoise(hashSeed(seed + ":magic-turbulence"));
    const noiseSettings = {
        scale: settings.scale, octaves: settings.octaves, persistence: settings.persistence,
        lacunarity: 2, distortion: 0
    };
    const epsilon = 0.35 * Math.PI / 180;
    const bearing = settings.prevailingBearingDeg * Math.PI / 180;
    const prevailingEast = Math.sin(bearing) * settings.prevailingStrength;
    const prevailingNorth = Math.cos(bearing) * settings.prevailingStrength;
    const displaced = (point, tangent, sign) => normalizeVector([
        point[0] + tangent[0] * sign * epsilon,
        point[1] + tangent[1] * sign * epsilon,
        point[2] + tangent[2] * sign * epsilon
    ]);
    const sample = (noise, point, multiplier = 1) => fractalSignal(noise, point, {
        ...noiseSettings, scale: noiseSettings.scale * multiplier
    });
    for (let y = 0; y < grid.h; y++) {
        const latitude = 90 - (y + 0.5) * grid.step;
        const lat = latitude * Math.PI / 180, cosLat = Math.cos(lat), sinLat = Math.sin(lat);
        for (let x = 0; x < grid.w; x++) {
            const longitude = -180 + (x + 0.5) * grid.step;
            const lon = longitude * Math.PI / 180;
            const point = [cosLat * Math.cos(lon), cosLat * Math.sin(lon), sinLat];
            const east = [-Math.sin(lon), Math.cos(lon), 0];
            const north = [-sinLat * Math.cos(lon), -sinLat * Math.sin(lon), cosLat];
            const pEast = (sample(potentialNoise, displaced(point, east, 1)) - sample(potentialNoise, displaced(point, east, -1))) / (2 * epsilon);
            const pNorth = (sample(potentialNoise, displaced(point, north, 1)) - sample(potentialNoise, displaced(point, north, -1))) / (2 * epsilon);
            const sEast = (sample(streamNoise, displaced(point, east, 1)) - sample(streamNoise, displaced(point, east, -1))) / (2 * epsilon);
            const sNorth = (sample(streamNoise, displaced(point, north, 1)) - sample(streamNoise, displaced(point, north, -1))) / (2 * epsilon);
            const turbulence = (sample(turbulenceNoise, point, 2.5) +
                sample(turbulenceNoise, point.map(value => value * 1.01 + 0.013), 3.5)) * 0.5;
            const u = (settings.potentialStrength * pEast + settings.rotationalStrength * sNorth + prevailingEast) * settings.intensity +
                turbulence * settings.turbulence * settings.intensity;
            const v = (settings.potentialStrength * pNorth - settings.rotationalStrength * sEast + prevailingNorth) * settings.intensity +
                turbulence * settings.turbulence * settings.intensity * 0.35;
            const cell = gridCellIndex(x, y, grid);
            vector.vectors[cell * 3] = east[0] * u + north[0] * v;
            vector.vectors[cell * 3 + 1] = east[1] * u + north[1] * v;
            vector.vectors[cell * 3 + 2] = east[2] * u + north[2] * v;
            grid.values[cell] = clamp(Math.hypot(u, v) / 5, 0, 1);
        }
    }
    return { grid, vector };
}
function combineScalarGrids(grids, mode, spec) {
    const output = makeEmptyGrid(spec);
    const active = grids.filter(entry => entry.enabled && entry.grid);
    if (!active.length) return output;
    for (let index = 0; index < output.values.length; index++) {
        if (mode === "maximum") {
            let value = 0;
            for (const entry of active) value = Math.max(value, entry.grid.values[index]);
            output.values[index] = value;
        } else if (mode === "intersection") {
            let value = 1;
            for (const entry of active) value = Math.min(value, entry.grid.values[index]);
            output.values[index] = value;
        } else {
            let remainder = 1;
            for (const entry of active) remainder *= 1 - entry.grid.values[index];
            output.values[index] = 1 - remainder;
        }
    }
    return output;
}
function combineVectorGrids(entries, spec) {
    const output = makeVectorGrid(makeEmptyGrid(spec));
    const active = entries.filter(entry => entry.enabled && entry.vector);
    for (let index = 0; index < output.w * output.h; index++) {
        const offset = index * 3;
        for (const entry of active) {
            output.vectors[offset] += entry.vector.vectors[offset];
            output.vectors[offset + 1] += entry.vector.vectors[offset + 1];
            output.vectors[offset + 2] += entry.vector.vectors[offset + 2];
        }
    }
    return output;
}
function computeFluxDiagnostics(velocity, concentration, spec) {
    const flux = makeVectorGrid(makeEmptyGrid(spec));
    const fluxMagnitude = makeEmptyGrid(spec), divergence = makeEmptyGrid(spec), vorticity = makeEmptyGrid(spec);
    for (let index = 0; index < flux.w * flux.h; index++) {
        const offset = index * 3, amount = concentration.values[index];
        flux.vectors[offset] = velocity.vectors[offset] * amount;
        flux.vectors[offset + 1] = velocity.vectors[offset + 1] * amount;
        flux.vectors[offset + 2] = velocity.vectors[offset + 2] * amount;
        fluxMagnitude.values[index] = Math.hypot(flux.vectors[offset], flux.vectors[offset + 1], flux.vectors[offset + 2]);
    }
    const components = (index, x, y) => {
        const latitude = (90 - (y + 0.5) * spec.step) * Math.PI / 180;
        const longitude = (-180 + (x + 0.5) * spec.step) * Math.PI / 180;
        const sl = Math.sin(latitude), cl = Math.cos(latitude), so = Math.sin(longitude), co = Math.cos(longitude);
        const offset = index * 3, values = flux.vectors;
        return {
            east: -so * values[offset] + co * values[offset + 1],
            north: -sl * co * values[offset] - sl * so * values[offset + 1] + cl * values[offset + 2]
        };
    };
    const delta = spec.step * Math.PI / 180, wrap = x => (x + spec.w) % spec.w;
    for (let y = 0; y < spec.h; y++) {
        const latitude = (90 - (y + 0.5) * spec.step) * Math.PI / 180;
        const cosLatitude = Math.max(0.06, Math.cos(latitude));
        const tanLatitude = Math.sin(latitude) / cosLatitude;
        const upY = Math.max(0, y - 1), downY = Math.min(spec.h - 1, y + 1);
        const latSpan = Math.max(delta, (downY - upY) * delta);
        for (let x = 0; x < spec.w; x++) {
            const leftX = wrap(x - 1), rightX = wrap(x + 1);
            const left = components(y * spec.w + leftX, leftX, y);
            const right = components(y * spec.w + rightX, rightX, y);
            const up = components(upY * spec.w + x, x, upY);
            const down = components(downY * spec.w + x, x, downY);
            const center = components(y * spec.w + x, x, y);
            const dEastDlon = (right.east - left.east) / (2 * delta);
            const dNorthDlon = (right.north - left.north) / (2 * delta);
            const dNorthDlat = (up.north - down.north) / latSpan;
            const dEastDlat = (up.east - down.east) / latSpan;
            const index = y * spec.w + x;
            divergence.values[index] = dEastDlon / cosLatitude + dNorthDlat - center.north * tanLatitude;
            vorticity.values[index] = dNorthDlon / cosLatitude - dEastDlat + center.east * tanLatitude;
        }
    }
    return { flux, fluxMagnitude, divergence, vorticity };
}
async function buildMagicalFields(result, config, planet) {
    const worldSeed = result?.world?.seed || result?.world?.id || "magical-world";
    const planetSeed = String(worldSeed) + ":" + String(planet?.id || "planet");
    const spec = getGridSpec(config.resolution);
    const cacheKey = JSON.stringify({
        planetId: planet?.id || null, resolution: config.resolution,
        fields: config.fields, combineMode: config.combineMode,
        axialTiltDeg: planet?.axialTiltDeg, axialTiltAzimuthDeg: planet?.axialTiltAzimuthDeg
    });
    let cache = FIELD_CACHE.get(result);
    if (!cache) FIELD_CACHE.set(result, cache = new Map());
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const fieldGrids = {}, fieldVectors = {}, fieldComponents = {}, fieldById = new Map();
    const scalarEntries = [], vectorEntries = [];
    for (const definition of config.fields) {
        fieldById.set(definition.id, definition);
        if (!definition.enabled) continue;
        const seed = planetSeed + ":" + definition.id + ":" + definition.seed;
        let generated;
        if (definition.type === "ambient") generated = { grid: generateAmbient(seed, definition.settings, spec) };
        else if (definition.type === "biological") {
            generated = generateBiological(result?.finished, definition.settings, spec);
            fieldComponents[definition.id] = generated.components;
        } else if (definition.type === "magnetic") generated = generateMagnetic(seed, definition.settings, planet, spec);
        else if (definition.type === "nodes") generated = generateAuraNodes(seed, definition.settings, spec);
        else if (definition.type === "circulation") generated = generateCirculation(seed, definition.settings, spec);
        else throw new Error("Unsupported magical field source: " + definition.type);
        fieldGrids[definition.id] = generated.grid;
        scalarEntries.push({ id: definition.id, enabled: true, grid: generated.grid });
        if (generated.vector) {
            fieldVectors[definition.id] = generated.vector;
            vectorEntries.push({ id: definition.id, enabled: true, vector: generated.vector });
        }
    }
    const combined = combineScalarGrids(scalarEntries, config.combineMode, spec);
    const vectorCombined = combineVectorGrids(vectorEntries, spec);
    const hasCirculation = config.fields.some(field => field.enabled && field.type === "circulation");
    const diagnostics = hasCirculation ? computeFluxDiagnostics(vectorCombined, combined, spec) : null;
    const data = {
        grid: spec, fieldById, fieldGrids, fieldVectors, fieldComponents,
        combined, vectorCombined, diagnostics
    };
    cache.set(cacheKey, data);
    while (cache.size > 2) cache.delete(cache.keys().next().value);
    return data;
}
function sampleDepositStrength(finished, hostIds, latitude, longitude, lookup) {
    const deposits = finished?.raster?.geology?.deposits;
    if (!deposits?.data || !deposits.cells?.length || !hostIds.length) return 0;
    const x = clamp(Math.floor((longitude + 180) / deposits.step), 0, deposits.w - 1);
    const y = clamp(Math.floor((90 - latitude) / deposits.step), 0, deposits.h - 1);
    const cell = y * deposits.w + x, keptIndex = lookup[cell];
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
function combineMaterialFields(fields, material) {
    const entries = material.fieldIds
        .map(id => ({ id, grid: fields.fieldGrids[id] }))
        .filter(entry => entry.grid);
    if (!entries.length) throw new Error("Select at least one enabled magical field as a material affinity.");
    return combineScalarGrids(entries.map(entry => ({ ...entry, enabled: true })), material.combineMode, fields.grid);
}
function buildMaterialGrid(finished, fields, material) {
    if (!material.fieldIds.length) throw new Error("Select at least one magical field affinity before mapping this material.");
    const unknown = material.fieldIds.filter(id => !fields.fieldGrids[id]);
    if (unknown.length) throw new Error("Enable every magical field selected as an affinity before mapping this material.");
    if (material.formation === "geological" &&
        (!finished?.raster?.geology?.deposits?.data || !finished.raster.geology.deposits.cells?.length)) {
        throw new Error("This material requires finished geological deposit data. Refinish the planet with geological deposits enabled.");
    }
    const selectedFields = material.fieldIds.map(id => fields.fieldById.get(id)).filter(Boolean);
    const biologicalIds=material.fieldIds.filter(id=>fields.fieldById.get(id)?.type==="biological");
    if (material.formation === "biological" && !biologicalIds.length) {
        throw new Error("Select at least one ecosystem-biomass field for biological accumulation.");
    }
    const biologicalAffinity=biologicalIds.length
        ?combineScalarGrids(biologicalIds.map(id=>({id,grid:fields.fieldGrids[id],enabled:true})),material.combineMode,fields.grid)
        :null;
    if (material.formation === "transport" && !fields.diagnostics) {
        throw new Error("Enable at least one Magical circulation field before mapping a transport-accumulated material.");
    }
    const combined = combineMaterialFields(fields, material);
    const deposits = finished?.raster?.geology?.deposits;
    const lookup = material.formation === "geological" ? buildDepositLookup(deposits) : null;
    const output = makeEmptyGrid(fields.grid);
    let maximumConvergence = 0;
    if (material.formation === "transport") {
        for (const value of fields.diagnostics.divergence.values) maximumConvergence = Math.max(maximumConvergence, -value);
    }
    for (let index = 0; index < output.values.length; index++) {
        const { latitude, longitude } = gridCoordinates(index, output);
        let value = combined.values[index];
        if (material.formation === "biological") value*=biologicalAffinity.values[index];
        if (material.formation === "geological") {
            value *= sampleDepositStrength(finished, material.hostDeposits, latitude, longitude, lookup);
        } else if (material.formation === "transport") {
            value *= maximumConvergence > 1e-9
                ? clamp(-fields.diagnostics.divergence.values[index] / maximumConvergence, 0, 1)
                : 0;
        }
        value = clamp(value * material.enrichment, 0, 1);
        output.values[index] = value < material.threshold ? 0 : (value - material.threshold) / (1 - material.threshold);
    }
    return output;
}
export async function sampleMagicalMaterialStrengths(result, config, planet, points = []) {
    const normalized = config?.fields && config?.materials ? config : normalizeMagicalConfiguration(config, planet);
    const fields = await buildMagicalFields(result, normalized, planet);
    const output = points.map(() => ({}));
    for (const material of normalized.materials || []) {
        let grid;
        try {
            grid = buildMaterialGrid(result?.finished, fields, material);
        } catch (error) {
            console.warn("Could not sample magical material " + material.name + ".", error);
            continue;
        }
        for (let index = 0; index < points.length; index++) {
            const point = points[index];
            output[index][material.id] = sampleGrid(grid, Number(point.lat), Number(point.lon));
        }
    }
    return output;
}

function interpolatePalette(colors, value) {
    if (colors.length === 1) return colors[0];
    const position = clamp(value, 0, 1) * (colors.length - 1);
    const start = Math.min(colors.length - 2, Math.floor(position));
    const amount = position - start;
    return [
        Math.round(colors[start][0] * (1 - amount) + colors[start + 1][0] * amount),
        Math.round(colors[start][1] * (1 - amount) + colors[start + 1][1] * amount),
        Math.round(colors[start][2] * (1 - amount) + colors[start + 1][2] * amount)
    ];
}
function vectorMagnitudeGrid(vector) {
    const grid = makeEmptyGrid(vector);
    for (let index = 0; index < grid.values.length; index++) {
        const offset = index * 3;
        grid.values[index] = Math.hypot(vector.vectors[offset], vector.vectors[offset + 1], vector.vectors[offset + 2]);
    }
    return grid;
}
function paintGrid(result, grid, colors, title, note, threshold = 0.025, vectorGrid = null, signed = false) {
    const finished = result?.finished;
    if (!finished?.raster || !finished?.climate) {
        throw new Error("The finished planet surface is unavailable for magical resource rendering.");
    }
    const palette = normalizePalette(colors, COMBINED_PALETTE);
    const wash = {};
    let maxAbs = 0;
    if (signed) {
        for (const value of grid.values) maxAbs = Math.max(maxAbs, Math.abs(value));
        maxAbs = Math.max(maxAbs, 1e-9);
    }
    const colorAt = (out, offset, x, y, wet, kk, k3, value, lake) => {
        washGround(out, offset, wet, kk, lake);
        const latitude = 90 - (y + 0.5) / MAP_HEIGHT * 180;
        const longitude = (x + 0.5) / MAP_WIDTH * 360 - 180;
        const amount = sampleGrid(grid, latitude, longitude);
        if (signed) {
            const strength = clamp(Math.abs(amount) / maxAbs, 0, 1);
            if (strength < threshold) return;
            const signedColor = amount >= 0 ? [232, 126, 91] : [91, 157, 232];
            inkWash(out, offset, signedColor, strength, wet, kk, wash);
            return;
        }
        if (amount < threshold) return;
        inkWash(out, offset, interpolatePalette(palette, amount), amount, wet, kk, wash);
    };
    const canvas = document.createElement("canvas");
    canvas.width = MAP_WIDTH;
    canvas.height = MAP_HEIGHT;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Could not create the magical resource map canvas.");
    const image = context.createImageData(MAP_WIDTH, MAP_HEIGHT);
    const texture = { canvas, ctx: context, width: MAP_WIDTH, height: MAP_HEIGHT, image };
    paintFinished(finished.raster, texture, heightLutOf("natural"), {
        lakes: true, shaded: true, exaggeration: 20, colorAt, keep: false
    });
    context.putImageData(image, 0, 0);
    if (vectorGrid) {
        context.save();
        context.lineWidth = 1.5;
        context.strokeStyle = "rgba(245,250,255,.88)";
        context.fillStyle = "rgba(245,250,255,.92)";
        for (let py = 46; py < MAP_HEIGHT - 46; py += 46) {
            const latitude = 90 - py / MAP_HEIGHT * 180, lat = latitude * Math.PI / 180;
            for (let px = 54; px < MAP_WIDTH; px += 54) {
                const longitude = px / MAP_WIDTH * 360 - 180, lon = longitude * Math.PI / 180;
                const vector = sampleVector(vectorGrid, latitude, longitude);
                const east = -Math.sin(lon) * vector[0] + Math.cos(lon) * vector[1];
                const north = -Math.sin(lat) * Math.cos(lon) * vector[0] -
                    Math.sin(lat) * Math.sin(lon) * vector[1] + Math.cos(lat) * vector[2];
                const magnitude = Math.hypot(east, north);
                if (magnitude < 1e-5) continue;
                const length = 7 + 7 * clamp(Math.log1p(magnitude) / 3, 0, 1);
                const dx = east / magnitude * length, dy = -north / magnitude * length;
                const endX = px + dx, endY = py + dy;
                context.beginPath();
                context.moveTo(px - dx * 0.35, py - dy * 0.35);
                context.lineTo(endX, endY);
                context.stroke();
                const angle = Math.atan2(dy, dx), head = 3.5;
                context.beginPath();
                context.moveTo(endX, endY);
                context.lineTo(endX - Math.cos(angle - 0.55) * head, endY - Math.sin(angle - 0.55) * head);
                context.lineTo(endX - Math.cos(angle + 0.55) * head, endY - Math.sin(angle + 0.55) * head);
                context.closePath();
                context.fill();
            }
        }
        context.restore();
    }
    const gradient = signed
        ? "linear-gradient(90deg,rgb(91,157,232),rgba(115,132,142,.16),rgb(232,126,91))"
        : "linear-gradient(90deg," + palette.map((color, index) => "rgb(" + color.join(",") + ") " +
            Math.round(index / Math.max(1, palette.length - 1) * 100) + "%").join(",") + ")";
    const scale = signed
        ? '<span>NEGATIVE</span><span class="evo-magical-gradient" style="background:' + gradient + '"></span><span>POSITIVE</span>'
        : '<span>LOW</span><span class="evo-magical-gradient" style="background:' + gradient + '"></span><span>HIGH</span>';
    const legend = '<div class="evo-legend-head">' + escapeHtml(title) + '</div>' +
        '<div class="evo-legend-note">' + escapeHtml(note) + '</div>' +
        '<div class="evo-magical-scale">' + scale + '</div>';
    return { pixels: new Uint8Array(image.data), width: MAP_WIDTH, height: MAP_HEIGHT, legend, layer: "magical-resource" };
}
function fieldNote(field, biologicalStats = null) {
    const settings = field.settings;
    if (field.type === "ambient") {
        return "Spherical fractal noise · " + settings.octaves + " octaves · scale " + settings.scale.toFixed(2) +
            " · persistence " + settings.persistence.toFixed(2) + " · distortion " + settings.distortion.toFixed(2) + ".";
    }
    if (field.type === "biological") {
        const note = "Forest canopy, coral reefs, kelp forests, seagrass beds, and productive upwelling waters.";
        if (!biologicalStats) return note;
        return note + " The forest component uses Orogen's continuous canopy cover; marine components use temperature, bathymetry, sea ice, and upwelling.";
    }
    if (field.type === "magnetic") {
        return "Planetary dipole plus procedural crustal anomalies. Pole orientation uses the planet's axial tilt; this is not a full core-dynamo simulation.";
    }
    if (field.type === "nodes") {
        return settings.count + " inverse-square sources · " + Math.round(settings.negativeRatio * 100) +
            "% negative monopoles · " + Math.round(settings.dipoleRatio * 100) + "% dipole systems · " +
            settings.coreRadiusDeg.toFixed(2) + "° core softening radius. Contributions fade continuously and have no outer cutoff.";
    }
    if (field.type === "circulation") {
        return "Potential flow " + settings.potentialStrength.toFixed(2) + " · rotational flow " +
            settings.rotationalStrength.toFixed(2) + " · prevailing bearing " +
            settings.prevailingBearingDeg.toFixed(0) + "° · turbulence " + settings.turbulence.toFixed(2) + ".";
    }
    return "User-defined magical field.";
}
export async function paintMagicalResource(result, config, planet, viewId) {
    const enabledFields = config.fields.filter(field => field.enabled);
    if (!enabledFields.length) throw new Error("Enable at least one named magical field before displaying magical geography.");
    const data = await buildMagicalFields(result, config, planet);
    if (viewId.startsWith("vector:")) {
        const id = viewId.slice(7);
        const definition = id === "combined" ? null : data.fieldById.get(id);
        const vector = definition ? data.fieldVectors[id] : data.vectorCombined;
        if (!vector) throw new Error("The selected field does not produce a vector map.");
        const grid = definition ? data.fieldGrids[id] : vectorMagnitudeGrid(vector);
        const palette = definition?.colors || COMBINED_PALETTE;
        const title = definition ? definition.name + " · direction" : "Combined magical vector field";
        return paintGrid(result, grid, palette, title,
            "Arrows show the projected vector direction. Arrow length indicates relative strength.", 0.005, vector);
    }
    if (viewId.startsWith("derived:")) {
        if (!data.diagnostics) throw new Error("Enable a Magical circulation field before calculating transport diagnostics.");
        const kind = viewId.slice(8), diagnostic = data.diagnostics;
        if (kind === "flux") {
            const normalized = makeEmptyGrid(data.grid);
            let maximum = 0;
            for (const value of diagnostic.fluxMagnitude.values) maximum = Math.max(maximum, value);
            const scale = Math.max(maximum, 1e-9);
            for (let index = 0; index < normalized.values.length; index++) normalized.values[index] = diagnostic.fluxMagnitude.values[index] / scale;
            return paintGrid(result, normalized, [[49, 133, 155], [116, 223, 197]], "Magical transport flux",
                "Combined circulation velocity multiplied by combined magical-field concentration.", 0.005, diagnostic.flux);
        }
        if (kind === "divergence" || kind === "vorticity") {
            const title = kind === "divergence" ? "Flux divergence" : "Flux vorticity";
            const note = kind === "divergence"
                ? "Positive values indicate local outflow; negative values indicate convergence and accumulation."
                : "Signed rotational strength of transported magical flux around the surface normal.";
            return paintGrid(result, diagnostic[kind], [[91, 157, 232], [125, 130, 139], [232, 126, 91]], title, note, 0.015, null, true);
        }
        throw new Error("Unknown magical diagnostic view: " + kind);
    }
    if (viewId.startsWith("component:")) {
        const [, fieldId, componentId] = viewId.split(":");
        const field = data.fieldById.get(fieldId);
        const grid = data.fieldComponents[fieldId]?.[componentId];
        if (!field || !grid) throw new Error("The selected ecosystem component is unavailable.");
        const label = BIO_COMPONENTS.find(([id]) => id === componentId)?.[1] || componentId;
        return paintGrid(result, grid, field.colors, field.name + " · " + label,
            "Component of the ecosystem-biomass field. Forest concentration uses modeled tree cover; marine concentrations are derived from the planet's ocean climate and bathymetry.");
    }
    if (viewId.startsWith("material:")) {
        const material = config.materials.find(item => "material:" + item.id === viewId);
        if (!material) throw new Error("The selected magical material definition no longer exists.");
        if (material.formation === "geological" && !material.hostDeposits.length) {
            throw new Error("This geological magical material has no host deposit systems selected.");
        }
        const grid = buildMaterialGrid(result?.finished, data, material);
        const hosts = material.hostDeposits.map(id => DEPOSITS[DEPOSIT_INDEX[id]]?.name).filter(Boolean);
        const sources = material.fieldIds.map(id => data.fieldById.get(id)?.name).filter(Boolean);
        const category = MATERIAL_CATEGORIES.find(([id]) => id === material.category)?.[1] || "Magical material";
        const formation = material.formation === "geological" ? "Geological host: " + hosts.join(", ") :
            material.formation === "biological" ? "Biological concentration" :
                material.formation === "transport" ? "Transport convergence" : "Direct magical-field crystallization";
        return paintGrid(result, grid, [material.rgb], material.name,
            category + " · " + formation + " · Field affinity: " + sources.join(", ") +
            " · Threshold " + material.threshold.toFixed(2) + " · Enrichment " + material.enrichment.toFixed(2) + ".");
    }
    const id = viewId.startsWith("field:") ? viewId.slice(6) : "combined";
    if (id === "combined") {
        return paintGrid(result, data.combined, COMBINED_PALETTE, "Combined magical field",
            "Composition of all enabled named fields using the " + config.combineMode + " rule.");
    }
    const definition = data.fieldById.get(id);
    const grid = data.fieldGrids[id];
    if (!definition || !grid) throw new Error("The selected named magical field is missing or disabled.");
    const note = fieldNote(definition, data.fieldComponents[id]);
    return paintGrid(result, grid, definition.colors, definition.name, note);
}
export const MAGICAL_FIELD_DEFINITIONS = FIELD_TYPE_INFO;
export const MAGICAL_FIELD_DEFAULTS = FIELD_DEFAULTS;
export const MAGICAL_FIELD_TYPES = Object.freeze(FIELD_TYPE_LIST.map(id => [id, FIELD_TYPE_INFO[id].name]));
export const MAGICAL_MATERIAL_CATEGORIES = MATERIAL_CATEGORIES;
export const MAGICAL_DEPOSIT_HOSTS = DEPOSIT_HOSTS;
export const MAGICAL_BIO_COMPONENTS = BIO_COMPONENTS;
export { createFieldDefinition as createMagicalField };
