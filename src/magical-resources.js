import { FastNoise } from "../vendor/world-orogen/full/v2/js/core/fast-noise.js";
import { paintFinished } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../vendor/world-orogen/full/v2/js/evolution/looks.js";
import { washGround, inkWash } from "../vendor/world-orogen/full/v2/js/evolution/geology-view.js";
import { DEPOSITS, DEPOSIT_INDEX } from "../vendor/world-orogen/full/v2/js/geology/deposits.js";

const MAP_WIDTH = 2048;
const MAP_HEIGHT = 1024;
const GRID_STEP = 1;
const GRID_WIDTH = 360;
const GRID_HEIGHT = 180;
const GRID_SIZE = GRID_WIDTH * GRID_HEIGHT;
const FIELD_IDS = ["ambient", "biological", "magnetic", "nodes"];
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
    nodes: {
        name: "Aura nodes",
        description: "Discrete magical sources with adjustable density, influence radius, and clustering.",
        color: [245, 181, 82]
    }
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
    nodes: {
        enabled: false, intensity: 1, count: 18, radiusDeg: 9,
        clustering: 0.45, clusterCount: 4, strengthVariation: 0.3
    }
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
        output.strengthVariation = numberValue(value.strengthVariation, defaults.strengthVariation, 0, 0.9);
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
        formation: ["field", "geological", "biological"].includes(item.formation) ? item.formation : "field",
        fieldInputs: [...new Set(fieldInputs)],
        combineMode: ["maximum", "additive", "intersection"].includes(item.combineMode) ? item.combineMode : "maximum",
        threshold: numberValue(item.threshold, 0.42, 0.01, 0.99),
        enrichment: numberValue(item.enrichment, 1, 0.1, 2),
        hostDeposits: Array.isArray(item.hostDeposits)
            ? [...new Set(item.hostDeposits.filter(id => Object.prototype.hasOwnProperty.call(DEPOSIT_INDEX, id)))]
            : [],
        biologicalSource: ["living", "fossil", "both"].includes(item.biologicalSource) ? item.biologicalSource : "both"
    };
}
export function createDefaultMagicalConfiguration(planet) {
    return {
        schemaVersion: 1,
        combineMode: "additive",
        fields: Object.fromEntries(FIELD_IDS.map(id => [id, normalizeField(id, null, planet)])),
        materials: [],
        selectedView: "field:combined"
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
        if (fieldId !== "combined" && !["ambient", "biological", "living", "fossil", "magnetic", "nodes"].includes(fieldId)) selectedView = base.selectedView;
    } else if (!selectedView.startsWith("material:")) selectedView = base.selectedView;
    return {
        schemaVersion: 1,
        combineMode: ["maximum", "additive", "intersection"].includes(item.combineMode) ? item.combineMode : "additive",
        fields: Object.fromEntries(FIELD_IDS.map(id => [id, normalizeField(id, fields[id], planet)])),
        materials,
        selectedView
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
function makeEmptyGrid() {
    return { w: GRID_WIDTH, h: GRID_HEIGHT, step: GRID_STEP, values: new Float32Array(GRID_SIZE) };
}
function gridCellIndex(x, y) {
    return y * GRID_WIDTH + x;
}
function gridCoordinates(index) {
    const x = index % GRID_WIDTH;
    const y = Math.floor(index / GRID_WIDTH);
    return { longitude: -180 + (x + 0.5) * GRID_STEP, latitude: 90 - (y + 0.5) * GRID_STEP };
}
function generateAmbient(seed, settings) {
    const grid = makeEmptyGrid();
    const noise = new FastNoise(hashSeed(seed + ":ambient"));
    const warpNoise = new FastNoise(hashSeed(seed + ":ambient-warp"));
    for (let y = 0; y < GRID_HEIGHT; y++) {
        const latitude = 90 - (y + 0.5) * GRID_STEP;
        const lat = latitude * Math.PI / 180;
        const cosLat = Math.cos(lat), sinLat = Math.sin(lat);
        for (let x = 0; x < GRID_WIDTH; x++) {
            const longitude = -180 + (x + 0.5) * GRID_STEP;
            const lon = longitude * Math.PI / 180;
            const direction = [cosLat * Math.cos(lon), cosLat * Math.sin(lon), sinLat];
            const noiseValue = fractalNoise(noise, direction[0], direction[1], direction[2], settings, warpNoise);
            grid.values[gridCellIndex(x, y)] = clamp(noiseValue * settings.intensity, 0, 1);
        }
    }
    return grid;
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
    const minY = clamp(Math.floor((90 - maxLatitude) / GRID_STEP), 0, GRID_HEIGHT - 1);
    const maxY = clamp(Math.floor((90 - minLatitude) / GRID_STEP), 0, GRID_HEIGHT - 1);
    for (let y = minY; y <= maxY; y++) {
        const latitude = 90 - (y + 0.5) * GRID_STEP;
        for (let x = 0; x < GRID_WIDTH; x++) {
            const longitude = -180 + (x + 0.5) * GRID_STEP;
            if (!pointInPolygon(longitude, latitude, polygon)) continue;
            const index = gridCellIndex(x, y);
            grid.values[index] = clamp(grid.values[index] + weight, 0, 1);
        }
    }
}
function generateBiological(seed, settings, biosphere) {
    const living = makeEmptyGrid();
    const fossil = makeEmptyGrid();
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
    const combined = makeEmptyGrid();
    for (let index = 0; index < GRID_SIZE; index++) {
        combined.values[index] = clamp(living.values[index] + fossil.values[index], 0, 1);
    }
    return { living, fossil, combined, livingRanges, fossilRanges };
}
function generateMagnetic(seed, settings, planet) {
    const grid = makeEmptyGrid();
    const noise = new FastNoise(hashSeed(seed + ":magnetic-anomalies"));
    const tilt = settings.dipoleTiltDeg * Math.PI / 180;
    const poleLongitude = settings.poleLongitudeDeg * Math.PI / 180;
    const axis = [Math.sin(tilt) * Math.cos(poleLongitude), Math.sin(tilt) * Math.sin(poleLongitude), Math.cos(tilt)];
    const anomalySettings = {
        scale: settings.anomalyScale, octaves: settings.anomalyOctaves,
        persistence: 0.58, lacunarity: 2, distortion: 0
    };
    for (let y = 0; y < GRID_HEIGHT; y++) {
        const latitude = 90 - (y + 0.5) * GRID_STEP;
        const lat = latitude * Math.PI / 180;
        const cosLat = Math.cos(lat), sinLat = Math.sin(lat);
        for (let x = 0; x < GRID_WIDTH; x++) {
            const longitude = -180 + (x + 0.5) * GRID_STEP;
            const lon = longitude * Math.PI / 180;
            const direction = [cosLat * Math.cos(lon), cosLat * Math.sin(lon), sinLat];
            const axialAlignment = direction[0] * axis[0] + direction[1] * axis[1] + direction[2] * axis[2];
            const dipoleMagnitude = Math.sqrt(1 + 3 * axialAlignment * axialAlignment) / 2;
            const anomaly = fractalNoise(noise, direction[0], direction[1], direction[2], anomalySettings);
            const disturbed = dipoleMagnitude * settings.dipoleStrength + (anomaly - 0.5) * 2 * settings.anomalyStrength;
            grid.values[gridCellIndex(x, y)] = clamp(disturbed * settings.intensity, 0, 1);
        }
    }
    return grid;
}
function vectorFromLatLon(latitude, longitude) {
    return directionAt(latitude, longitude);
}
function sphericalDistanceSquared(a, b) {
    return Math.max(0, 2 - 2 * clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
}
function generateAuraNodes(seed, settings) {
    const grid = makeEmptyGrid();
    const random = makeRandom(seed + ":aura-nodes");
    const centers = [];
    const distributedOffset = random() * Math.PI * 2;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let index = 0; index < settings.clusterCount; index++) {
        const z = random() * 2 - 1;
        const longitude = random() * Math.PI * 2 - Math.PI;
        const radius = Math.sqrt(Math.max(0, 1 - z * z));
        centers.push([radius * Math.cos(longitude), radius * Math.sin(longitude), z]);
    }
    const nodes = [];
    for (let index = 0; index < settings.count; index++) {
        let direction;
        if (random() < settings.clustering && centers.length) {
            const center = centers[Math.floor(random() * centers.length)];
            const distance = Math.pow(random(), 1.7) * (0.08 + settings.radiusDeg * Math.PI / 180 * 2.8);
            const bearing = random() * Math.PI * 2;
            const reference = Math.abs(center[2]) > 0.94 ? [0, 1, 0] : [0, 0, 1];
            const east = [
                reference[1] * center[2] - reference[2] * center[1],
                reference[2] * center[0] - reference[0] * center[2],
                reference[0] * center[1] - reference[1] * center[0]
            ];
            const eastLength = Math.hypot(...east) || 1;
            const tangent = east.map(value => value / eastLength);
            const north = [
                center[1] * tangent[2] - center[2] * tangent[1],
                center[2] * tangent[0] - center[0] * tangent[2],
                center[0] * tangent[1] - center[1] * tangent[0]
            ];
            direction = center.map((value, axis) => value * Math.cos(distance) +
                (tangent[axis] * Math.cos(bearing) + north[axis] * Math.sin(bearing)) * Math.sin(distance));
        } else {
            const z = 1 - 2 * (index + 0.5) / settings.count;
            const longitude = distributedOffset + index * goldenAngle;
            const radius = Math.sqrt(Math.max(0, 1 - z * z));
            direction = [radius * Math.cos(longitude), radius * Math.sin(longitude), z];
        }
        nodes.push({
            direction,
            strength: settings.intensity * (1 + (random() * 2 - 1) * settings.strengthVariation)
        });
    }
    const radiusRadians = settings.radiusDeg * Math.PI / 180;
    const inverseScale = 2 / Math.max(1e-9, radiusRadians * radiusRadians);
    for (let y = 0; y < GRID_HEIGHT; y++) {
        const latitude = 90 - (y + 0.5) * GRID_STEP;
        const lat = latitude * Math.PI / 180;
        const cosLat = Math.cos(lat), sinLat = Math.sin(lat);
        for (let x = 0; x < GRID_WIDTH; x++) {
            const longitude = -180 + (x + 0.5) * GRID_STEP;
            const lon = longitude * Math.PI / 180;
            const direction = [cosLat * Math.cos(lon), cosLat * Math.sin(lon), sinLat];
            let total = 0;
            for (const node of nodes) {
                const distanceSquared = sphericalDistanceSquared(direction, node.direction);
                total += node.strength * Math.exp(-distanceSquared * inverseScale);
            }
            grid.values[gridCellIndex(x, y)] = clamp(total, 0, 1);
        }
    }
    return grid;
}
function combineFields(fields, mode) {
    const output = makeEmptyGrid();
    const available = FIELD_IDS.filter(id => fields[id] && fields.enabled?.[id]?.enabled);
    if (!available.length) return output;
    for (let index = 0; index < GRID_SIZE; index++) {
        const values = available.map(id => fields[id].values[index]);
        if (mode === "maximum") output.values[index] = Math.max(...values);
        else if (mode === "intersection") output.values[index] = Math.min(...values);
        else {
            let remainder = 1;
            for (const value of values) remainder *= 1 - value;
            output.values[index] = 1 - remainder;
        }
    }
    return output;
}
async function buildMagicalFields(result, biosphere, config, planet) {
    const worldSeed = result?.world?.seed || result?.world?.id || "magical-world";
    const seed = String(worldSeed) + ":" + String(planet?.id || "planet");
    const cacheKey = JSON.stringify({
        planetId: planet?.id || null,
        fields: config.fields, combineMode: config.combineMode,
        biosphereUpdatedAt: biosphere?.updatedAt || null,
        axialTiltDeg: planet?.axialTiltDeg, axialTiltAzimuthDeg: planet?.axialTiltAzimuthDeg
    });
    let cache = FIELD_CACHE.get(result);
    if (!cache) FIELD_CACHE.set(result, cache = new Map());
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const fields = {};
    const enabled = config.fields;
    if (enabled.ambient.enabled) fields.ambient = generateAmbient(seed, enabled.ambient);
    if (enabled.biological.enabled) {
        const biology = generateBiological(seed, enabled.biological, biosphere);
        fields.biological = biology.combined;
        fields.living = biology.living;
        fields.fossil = biology.fossil;
        fields.biologicalStats = biology;
    }
    if (enabled.magnetic.enabled) fields.magnetic = generateMagnetic(seed, enabled.magnetic, planet);
    if (enabled.nodes.enabled) fields.nodes = generateAuraNodes(seed, enabled.nodes);
    for (const id of FIELD_IDS) if (!fields[id]) fields[id] = makeEmptyGrid();
    fields.enabled = enabled;
    fields.combined = combineFields(fields, config.combineMode);
    fields.grid = { w: GRID_WIDTH, h: GRID_HEIGHT, step: GRID_STEP };
    cache.set(cacheKey, fields);
    while (cache.size > 3) cache.delete(cache.keys().next().value);
    return fields;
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
function combineMaterialFields(fields, material) {
    const inputs = material.fieldInputs.filter(id => fields[id] && (id === "ambient" || id === "biological" || id === "magnetic" || id === "nodes"));
    if (!inputs.length) return makeEmptyGrid();
    const output = makeEmptyGrid();
    for (let index = 0; index < GRID_SIZE; index++) {
        const values = inputs.map(id => fields[id].values[index]);
        if (material.combineMode === "maximum") output.values[index] = Math.max(...values);
        else if (material.combineMode === "intersection") output.values[index] = Math.min(...values);
        else {
            let remainder = 1;
            for (const value of values) remainder *= 1 - value;
            output.values[index] = 1 - remainder;
        }
    }
    return output;
}
function buildMaterialGrid(finished, fields, material) {
    if (!material.fieldInputs.length) {
        throw new Error("Select at least one magical field affinity before mapping this material.");
    }
    const disabledInputs = material.fieldInputs.filter(id => !fields.enabled?.[id]?.enabled);
    if (disabledInputs.length) {
        throw new Error("Enable these magical field generators before mapping this material: " +
            disabledInputs.map(id => FIELD_INFO[id]?.name || id).join(", ") + ".");
    }
    if (material.formation === "geological" &&
        (!finished?.raster?.geology?.deposits?.data || !finished.raster.geology.deposits.cells?.length)) {
        throw new Error("This material requires finished geological deposit data. Refinish the planet with geological deposits enabled.");
    }
    if (material.formation === "biological" && !fields.enabled?.biological?.enabled) {
        throw new Error("Enable the Biological field generator before mapping a biologically accumulated material.");
    }
    const combined = combineMaterialFields(fields, material);
    const deposits = finished?.raster?.geology?.deposits;
    const lookup = material.formation === "geological" ? buildDepositLookup(deposits) : null;
    const output = makeEmptyGrid();
    for (let index = 0; index < GRID_SIZE; index++) {
        const { latitude, longitude } = gridCoordinates(index);
        let value = combined.values[index];
        if (material.formation === "geological") {
            value *= sampleDepositStrength(finished, material.hostDeposits, latitude, longitude, lookup);
        } else if (material.formation === "biological") {
            const living = fields.living?.values[index] || 0;
            const fossil = fields.fossil?.values[index] || 0;
            const biological = material.biologicalSource === "living" ? living :
                material.biologicalSource === "fossil" ? fossil : clamp(living + fossil, 0, 1);
            value *= biological;
        }
        value = clamp(value * material.enrichment, 0, 1);
        output.values[index] = value < material.threshold ? 0 : (value - material.threshold) / (1 - material.threshold);
    }
    return output;
}
function paintGrid(result, grid, rgb, title, note, threshold = 0.025) {
    const finished = result?.finished;
    if (!finished?.raster || !finished?.climate) {
        throw new Error("The finished planet surface is unavailable for magical resource rendering.");
    }
    const color = normalizedRgb(rgb, [83, 181, 226]);
    const wash = {};
    const colorAt = (out, offset, x, y, wet, kk, k3, value, lake) => {
        washGround(out, offset, wet, kk, lake);
        const strength = sampleGrid(grid, 90 - (y + 0.5) / (MAP_HEIGHT / 2) * 180, (x + 0.5) / MAP_WIDTH * 360 - 180);
        if (strength < threshold) return;
        inkWash(out, offset, color, strength, wet, kk, wash);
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
    const gradient = "linear-gradient(90deg,rgba(115,132,142,.12),rgb(" + color.join(",") + "))";
    const legend = '<div class="evo-legend-head">' + escapeHtml(title) + '</div>' +
        '<div class="evo-legend-note">' + escapeHtml(note) + '</div>' +
        '<div class="evo-magical-scale"><span>LOW</span><span class="evo-magical-gradient" style="background:' + gradient + '"></span><span>HIGH</span></div>';
    return { pixels: new Uint8Array(image.data), width: MAP_WIDTH, height: MAP_HEIGHT, legend, layer: "magical-resource" };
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
    if (id === "nodes") {
        const item = config.fields.nodes;
        return item.count + " aura nodes · " + item.clusterCount + " cluster centers · " + item.radiusDeg.toFixed(1) +
            "° influence radius · " + Math.round(item.clustering * 100) + "% clustering.";
    }
    return "Combined from enabled magical field generators using the " + config.combineMode + " rule.";
}
export async function paintMagicalResource(result, biosphere, config, planet, viewId) {
    if (!FIELD_IDS.some(id => config.fields[id]?.enabled)) {
        throw new Error("Enable at least one magical field generator before displaying magical geography.");
    }
    const fields = await buildMagicalFields(result, biosphere, config, planet);
    if (viewId.startsWith("field:")) {
        const fieldId = viewId.slice(6);
        const generatorId = fieldId === "living" || fieldId === "fossil" ? "biological" : fieldId;
        if (fieldId !== "combined" && (!FIELD_IDS.includes(generatorId) || !config.fields[generatorId]?.enabled)) {
            throw new Error("Enable the selected magical field generator before displaying this map.");
        }
    }
    if (viewId.startsWith("material:")) {
        const material = config.materials.find(item => "material:" + item.id === viewId);
        if (!material) throw new Error("The selected magical material definition no longer exists.");
        if (material.formation === "geological" && !material.hostDeposits.length) {
            throw new Error("This geological magical material has no host deposit systems selected.");
        }
        if (material.formation === "biological" && !config.fields.biological.enabled) {
            throw new Error("Enable the Biological field generator before mapping this material.");
        }
        const grid = buildMaterialGrid(result.finished, fields, material);
        const hosts = material.hostDeposits.map(id => DEPOSITS[DEPOSIT_INDEX[id]]?.name).filter(Boolean);
        const sources = material.fieldInputs.map(id => FIELD_INFO[id]?.name || id);
        const category = MATERIAL_CATEGORIES.find(([id]) => id === material.category)?.[1] || "Magical material";
        const formation = material.formation === "geological"
            ? "Geological host: " + hosts.join(", ")
            : material.formation === "biological"
                ? "Biological accumulation · " + material.biologicalSource + " organisms"
                : "Direct magical-field crystallization";
        return paintGrid(result, grid, material.rgb, material.name,
            category + " · " + formation + " · Field affinity: " + sources.join(", ") +
            " · Threshold " + material.threshold.toFixed(2) + " · Enrichment " + material.enrichment.toFixed(2) + ".");
    }
    const fieldId = viewId.startsWith("field:") ? viewId.slice(6) : "combined";
    const selectedGrid = fieldId === "combined" ? fields.combined :
        fieldId === "fossil" ? fields.fossil || makeEmptyGrid() :
        fields[fieldId] || makeEmptyGrid();
    const selectedInfo = fieldId === "combined"
        ? ["Combined magical field", fieldNote("combined", config)]
        : [fieldId === "fossil" ? "Paleobiological residue" :
            fieldId === "living" ? "Living biological field" : (FIELD_INFO[fieldId]?.name || "Magical field"),
            fieldNote(fieldId, config, fields.biologicalStats)];
    const color = fieldId === "combined" ? [205, 125, 246] :
        fieldId === "living" ? [104, 213, 137] : (FIELD_INFO[fieldId]?.color || [205, 125, 246]);
    return paintGrid(result, selectedGrid, color, selectedInfo[0], selectedInfo[1], 0.015);
}
export const MAGICAL_FIELD_DEFINITIONS = FIELD_INFO;
export const MAGICAL_FIELD_DEFAULTS = FIELD_DEFAULTS;
export const MAGICAL_MATERIAL_CATEGORIES = MATERIAL_CATEGORIES;
export const MAGICAL_DEPOSIT_HOSTS = DEPOSIT_HOSTS;
export const MAGICAL_FIELD_IDS = FIELD_IDS;
