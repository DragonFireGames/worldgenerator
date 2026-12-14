import { FastNoise } from "../../vendor/world-orogen/full/v2/js/core/fast-noise.js";

import { DEPOSITS, DEPOSIT_INDEX } from "../../vendor/world-orogen/full/v2/js/geology/deposits.js";

import { BIO_COMPONENTS, BIOME_FOREST_FALLBACK, MATERIAL_CATEGORIES, normalizeMagicalConfiguration, clamp, hashSeed, makeRandom, smooth } from "./model.js";

const GRID_PRESETS = Object.freeze({ preview: { w: 1024, h: 512 }, standard: { w: 2048, h: 1024 }, high: { w: 3072, h: 1536 } });

const FIELD_CACHE = new WeakMap();

function getGridSpec(resolution) {
    const preset = GRID_PRESETS[resolution] || GRID_PRESETS.standard;
    return { w: preset.w, h: preset.h, step: 360 / preset.w };
}
export function makeEmptyGrid(spec = getGridSpec("standard")) {
    return { w: spec.w, h: spec.h, step: spec.step, values: new Float32Array(spec.w * spec.h) };
}
function getAuraCalculationSpec(spec, sourceCount) {
    const maximumWidth = sourceCount >= 5000 ? 512 : sourceCount >= 2500 ? 768 : sourceCount >= 1000 ? 1024 : sourceCount >= 500 ? 1536 : spec.w;
    const width = Math.min(spec.w, maximumWidth);
    if (width === spec.w) return spec;
    return { w: width, h: Math.floor(width / 2), step: 360 / width };
}
async function resampleAuraField(generated, targetSpec, options = {}) {
    const grid = makeEmptyGrid(targetSpec);
    const vector = makeVectorGrid(grid);
    for (let y = 0; y < targetSpec.h; y++) {
        const latitude = 90 - (y + 0.5) * targetSpec.step;
        for (let x = 0; x < targetSpec.w; x++) {
            const longitude = -180 + (x + 0.5) * targetSpec.step;
            const index = y * targetSpec.w + x;
            grid.values[index] = sampleGrid(generated.grid, latitude, longitude);
            const components = sampleVector(generated.vector, latitude, longitude);
            vector.vectors[index * 3] = components[0];
            vector.vectors[index * 3 + 1] = components[1];
            vector.vectors[index * 3 + 2] = components[2];
        }
        if ((y & 7) === 7) {
            if (options?.shouldContinue && !options.shouldContinue()) {
                const error = new Error("Aura field interpolation was superseded by a newer map request.");
                error.name = "AbortError";
                throw error;
            }
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    }
    return { ...generated, grid, vector };
}

function makeVectorGrid(grid) {
    return { w: grid.w, h: grid.h, step: grid.step, vectors: new Float32Array(grid.w * grid.h * 3) };
}

export async function deriveScalarGradient(grid, options = {}) {
    const vector = makeVectorGrid(grid);
    const delta = grid.step * Math.PI / 180;
    for (let y = 0; y < grid.h; y++) {
        const latitude = (90 - (y + 0.5) * grid.step) * Math.PI / 180;
        const cosLatitude = Math.max(0.06, Math.cos(latitude));
        const upY = Math.max(0, y - 1), downY = Math.min(grid.h - 1, y + 1);
        const latitudeSpan = Math.max(delta, (downY - upY) * delta);
        for (let x = 0; x < grid.w; x++) {
            const leftX = (x + grid.w - 1) % grid.w;
            const rightX = (x + 1) % grid.w;
            const eastComponent = (grid.values[y * grid.w + rightX] - grid.values[y * grid.w + leftX]) /
                (2 * delta * cosLatitude);
            const northComponent = (grid.values[upY * grid.w + x] - grid.values[downY * grid.w + x]) /
                latitudeSpan;
            const longitude = (-180 + (x + 0.5) * grid.step) * Math.PI / 180;
            const sinLatitude = Math.sin(latitude), cosLon = Math.cos(longitude), sinLon = Math.sin(longitude);
            const eastX = -sinLon, eastY = cosLon;
            const northX = -sinLatitude * cosLon, northY = -sinLatitude * sinLon, northZ = Math.cos(latitude);
            const offset = (y * grid.w + x) * 3;
            vector.vectors[offset] = eastX * eastComponent + northX * northComponent;
            vector.vectors[offset + 1] = eastY * eastComponent + northY * northComponent;
            vector.vectors[offset + 2] = northZ * northComponent;
        }
        await yieldMagicalRow(y, options);
    }
    return vector;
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
export function sampleGrid(grid, latitude, longitude) {
    const x = (longitude + 180) / grid.step - 0.5;
    const y = clamp((90 - latitude) / grid.step - 0.5, 0, grid.h - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const xa = ((x0 % grid.w) + grid.w) % grid.w, xb = (xa + 1) % grid.w;
    const ya = clamp(y0, 0, grid.h - 1), yb = clamp(y0 + 1, 0, grid.h - 1);
    const a = grid.values[ya * grid.w + xa], b = grid.values[ya * grid.w + xb];
    const c = grid.values[yb * grid.w + xa], d = grid.values[yb * grid.w + xb];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
export function sampleVector(grid, latitude, longitude) {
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
async function generateAmbient(seed, settings, spec, options = {}) {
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
    
        await yieldMagicalRow(y, options);
    }
    return grid;
}
async function generateBiological(finished, settings, spec, options = {}) {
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
    
        await yieldMagicalRow(y, options);
    }
    return { grid, components, stats: { landSamples, marineSamples, forestAvailable: Boolean(forestValues) } };
}
async function generateMagnetic(seed, settings, planet, spec, options = {}) {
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
    
        await yieldMagicalRow(y, options);
    }
    return { grid, vector };
}
export function balanceAuraMonopoleKinds(sourceKinds) {
    const balanced = sourceKinds.map(Boolean);
    const monopoles = balanced.map((isDipole, index) => isDipole ? -1 : index).filter(index => index >= 0);
    if (monopoles.length % 2 === 1) balanced[monopoles[monopoles.length - 1]] = true;
    return balanced;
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
async function yieldMagicalRow(row, options) {
    if (options?.shouldContinue && !options.shouldContinue()) {
        const error = new Error("Magical field calculation was superseded by a newer map request.");
        error.name = "AbortError";
        throw error;
    }
    if ((row & 7) === 7) await new Promise(resolve => setTimeout(resolve, 0));
}
function makeAuraTreeLeaf(sources) {
    let totalCharge = 0, totalAbsCharge = 0;
    const moment = [0, 0, 0], absoluteCenter = [0, 0, 0];
    for (const source of sources) {
        const charge = source.charge, absolute = Math.abs(charge);
        totalCharge += charge;
        totalAbsCharge += absolute;
        for (let axis = 0; axis < 3; axis++) {
            absoluteCenter[axis] += absolute * source.direction[axis];
            moment[axis] += charge * source.direction[axis];
        }
    }
    const center = normalizeVector(Math.hypot(...absoluteCenter) > 1e-10 ? absoluteCenter : sources[0].direction);
    const projection = moment[0] * center[0] + moment[1] * center[1] + moment[2] * center[2];
    for (let axis = 0; axis < 3; axis++) moment[axis] -= projection * center[axis];
    let radius = 0;
    for (const source of sources) {
        const alignment = clamp(center[0] * source.direction[0] + center[1] * source.direction[1] +
            center[2] * source.direction[2], -1, 1);
        radius = Math.max(radius, Math.acos(alignment));
    }
    return { sources, left: null, right: null, center, radius, totalCharge, totalAbsCharge, moment };
}
function buildAuraSourceTree(sources) {
    if (sources.length <= 12) return makeAuraTreeLeaf(sources);
    const minimum = [Infinity, Infinity, Infinity], maximum = [-Infinity, -Infinity, -Infinity];
    for (const source of sources) {
        for (let axis = 0; axis < 3; axis++) {
            minimum[axis] = Math.min(minimum[axis], source.direction[axis]);
            maximum[axis] = Math.max(maximum[axis], source.direction[axis]);
        }
    }
    let axis = 0;
    if (maximum[1] - minimum[1] > maximum[axis] - minimum[axis]) axis = 1;
    if (maximum[2] - minimum[2] > maximum[axis] - minimum[axis]) axis = 2;
    const ordered = sources.slice().sort((a, b) => a.direction[axis] - b.direction[axis]);
    const middle = ordered.length >> 1;
    const left = buildAuraSourceTree(ordered.slice(0, middle));
    const right = buildAuraSourceTree(ordered.slice(middle));
    const totalCharge = left.totalCharge + right.totalCharge;
    const totalAbsCharge = left.totalAbsCharge + right.totalAbsCharge;
    const combinedCenter = left.center.map((value, index) =>
        value * left.totalAbsCharge + right.center[index] * right.totalAbsCharge);
    const center = normalizeVector(Math.hypot(...combinedCenter) > 1e-10
        ? combinedCenter
        : (left.totalAbsCharge >= right.totalAbsCharge ? left.center : right.center));
    const rebaseMoment = child => {
        const alignment = child.center[0] * center[0] + child.center[1] * center[1] + child.center[2] * center[2];
        const projection = child.moment[0] * center[0] + child.moment[1] * center[1] + child.moment[2] * center[2];
        return child.moment.map((value, index) =>
            value - projection * center[index] + child.totalCharge * (child.center[index] - alignment * center[index]));
    };
    const leftMoment = rebaseMoment(left), rightMoment = rebaseMoment(right);
    const moment = leftMoment.map((value, index) => value + rightMoment[index]);
    const leftAngle = Math.acos(clamp(center[0] * left.center[0] + center[1] * left.center[1] +
        center[2] * left.center[2], -1, 1));
    const rightAngle = Math.acos(clamp(center[0] * right.center[0] + center[1] * right.center[1] +
        center[2] * right.center[2], -1, 1));
    return {
        sources: null, left, right, center,
        radius: Math.min(Math.PI, Math.max(leftAngle + left.radius, rightAngle + right.radius)),
        totalCharge, totalAbsCharge, moment
    };
}
function addAuraExact(source, point, coreRadius, result) {
    const alignment = clamp(point[0] * source.direction[0] + point[1] * source.direction[1] +
        point[2] * source.direction[2], -1, 1);
    const angle = Math.acos(alignment);
    const contribution = source.charge * magicalFieldFalloff(angle, coreRadius);
    result.potential += contribution;
    const sine = Math.sqrt(Math.max(0, 1 - alignment * alignment));
    if (sine < 1e-8) return;
    const scale = contribution / sine;
    result.vx += (alignment * point[0] - source.direction[0]) * scale;
    result.vy += (alignment * point[1] - source.direction[1]) * scale;
    result.vz += (alignment * point[2] - source.direction[2]) * scale;
}
function addAuraAggregate(node, point, alignment, angle, coreRadius, result) {
    const sine = Math.sqrt(Math.max(1e-10, 1 - alignment * alignment));
    const coreSquared = coreRadius * coreRadius;
    const denominator = angle * angle + coreSquared;
    const falloff = coreSquared / denominator;
    const derivative = 2 * coreSquared * angle / (denominator * denominator * sine);
    const momentProjection = point[0] * node.moment[0] + point[1] * node.moment[1] + point[2] * node.moment[2];
    const tangent = [
        alignment * point[0] - node.center[0],
        alignment * point[1] - node.center[1],
        alignment * point[2] - node.center[2]
    ];
    const tangentMoment = [
        momentProjection * point[0] - node.moment[0],
        momentProjection * point[1] - node.moment[1],
        momentProjection * point[2] - node.moment[2]
    ];
    const baseScale = node.totalCharge * falloff / sine;
    const momentScale = falloff / sine;
    const gradientScale = momentProjection * (derivative / sine + falloff * alignment / (sine * sine * sine));
    result.potential += node.totalCharge * falloff + derivative * momentProjection;
    result.vx += baseScale * tangent[0] + momentScale * tangentMoment[0] + gradientScale * tangent[0];
    result.vy += baseScale * tangent[1] + momentScale * tangentMoment[1] + gradientScale * tangent[1];
    result.vz += baseScale * tangent[2] + momentScale * tangentMoment[2] + gradientScale * tangent[2];
}
const AURA_TREE_OPENING_RATIO = 0.25;
function buildAuraFalloffTable(coreRadius) {
    const size = 65536;
    const values = new Float32Array(size + 1);
    const coreSquared = coreRadius * coreRadius;
    for (let index = 0; index <= size; index++) {
        const alignment = -1 + 2 * index / size;
        const angle = Math.acos(alignment);
        values[index] = coreSquared / (angle * angle + coreSquared);
    }
    return { values, size, coreSquared };
}
function sampleAuraFalloff(alignment, table) {
    if (alignment > 0.95) {
        const delta = 1 - alignment;
        const chord = Math.sqrt(2 * delta);
        const angle = chord * (1 + delta / 12 + 3 * delta * delta / 160 + 5 * delta * delta * delta / 896);
        return table.coreSquared / (angle * angle + table.coreSquared);
    }
    const position = (alignment + 1) * 0.5 * table.size;
    const index = Math.min(table.size - 1, Math.max(0, Math.floor(position)));
    const fraction = position - index;
    return table.values[index] * (1 - fraction) + table.values[index + 1] * fraction;
}
function prepareAuraTree(node, coreRadius) {
    if (!node) return;
    const openingAngle = Math.min(Math.PI, node.radius / AURA_TREE_OPENING_RATIO);
    node.openCos = Math.cos(openingAngle);
    node.alwaysOpen = node.radius <= AURA_TREE_OPENING_RATIO * coreRadius;
    prepareAuraTree(node.left, coreRadius);
    prepareAuraTree(node.right, coreRadius);
}

function accumulateAuraTree(root, point, coreRadius, result, stack, falloffTable) {
    let stackSize = 0;
    stack[stackSize++] = root;
    while (stackSize > 0) {
        const node = stack[--stackSize];
        const alignment = clamp(
            point[0] * node.center[0] + point[1] * node.center[1] + point[2] * node.center[2],
            -1, 1
        );
        const sineSquared = Math.max(0, 1 - alignment * alignment);
        if (node.left && (node.alwaysOpen || alignment <= node.openCos) && sineSquared > 0.0025 && alignment < 0.9999995) {
            addAuraAggregate(node, point, alignment, Math.acos(alignment), coreRadius, result);
            continue;
        }
        if (node.sources) {
            for (const source of node.sources) {
                const direction = source.direction;
                const sourceAlignment = clamp(
                    point[0] * direction[0] + point[1] * direction[1] + point[2] * direction[2],
                    -1, 1
                );
                const sourceSineSquared = Math.max(0, 1 - sourceAlignment * sourceAlignment);
                if (sourceSineSquared < 1e-16) continue;
                const contribution = source.charge * sampleAuraFalloff(sourceAlignment, falloffTable);
                const scale = contribution / Math.sqrt(sourceSineSquared);
                result.potential += contribution;
                result.vx += (sourceAlignment * point[0] - direction[0]) * scale;
                result.vy += (sourceAlignment * point[1] - direction[1]) * scale;
                result.vz += (sourceAlignment * point[2] - direction[2]) * scale;
            }
            continue;
        }
        stack[stackSize++] = node.right;
        stack[stackSize++] = node.left;
    }
}
async function generateAuraNodes(seed, settings, spec, options = {}) {
    const grid = makeEmptyGrid(spec), vector = makeVectorGrid(grid);
    const random = makeRandom(seed + ":aura-nodes"), centers = [];
    const distributedOffset = random() * Math.PI * 2, goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let index = 0; index < settings.clusterCount; index++) {
        const z = random() * 2 - 1, longitude = random() * Math.PI * 2 - Math.PI;
        const radius = Math.sqrt(Math.max(0, 1 - z * z));
        centers.push([radius * Math.cos(longitude), radius * Math.sin(longitude), z]);
    }
    const sources = [];
    const monopoleIndices = [];
    const sourceKinds = balanceAuraMonopoleKinds(
        Array.from({ length: settings.count }, () => random() < settings.dipoleRatio)
    );
    let monopoleIndex = 0;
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
        const strength = settings.intensity * (1 + (random() * 2 - 1) * settings.strengthVariation);
        if (sourceKinds[index]) {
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
            sources.push({ direction: normalizeVector(direction.map((value, i) => value * Math.cos(half) + axis[i] * Math.sin(half))), charge: strength * polarity });
            sources.push({ direction: normalizeVector(direction.map((value, i) => value * Math.cos(half) - axis[i] * Math.sin(half))), charge: -strength * polarity });
        } else {
            const polarity = monopoleIndex++ % 2 === 0 ? 1 : -1;
            sources.push({ direction, charge: strength * polarity });
        }
    }
    const tree = buildAuraSourceTree(sources), coreRadius = settings.coreRadiusDeg * Math.PI / 180;
    prepareAuraTree(tree, coreRadius);
    const falloffTable = buildAuraFalloffTable(coreRadius);
    const treeStack = new Array(64);
    const point = [0, 0, 0], field = { potential: 0, vx: 0, vy: 0, vz: 0 };
    for (let y = 0; y < grid.h; y++) {
        const latitude = 90 - (y + 0.5) * grid.step;
        const lat = latitude * Math.PI / 180, cosLat = Math.cos(lat), sinLat = Math.sin(lat);
        for (let x = 0; x < grid.w; x++) {
            const longitude = -180 + (x + 0.5) * grid.step, lon = longitude * Math.PI / 180;
            point[0] = cosLat * Math.cos(lon); point[1] = cosLat * Math.sin(lon); point[2] = sinLat;
            field.potential = 0; field.vx = 0; field.vy = 0; field.vz = 0;
            accumulateAuraTree(tree, point, coreRadius, field, treeStack, falloffTable);
            const cell = gridCellIndex(x, y, grid);
            grid.values[cell] = clamp(Math.abs(field.potential), 0, 1);
            vector.vectors[cell * 3] = field.vx;
            vector.vectors[cell * 3 + 1] = field.vy;
            vector.vectors[cell * 3 + 2] = field.vz;
        }
        await yieldMagicalRow(y, options);
    }
    return { grid, vector, sources };
}
async function generateCirculation(seed, settings, spec, options = {}) {
    const grid = makeEmptyGrid(spec), vector = makeVectorGrid(grid);
    const random = makeRandom(seed + ":magical-circulation-structures");
    const turbulenceEast = new FastNoise(hashSeed(seed + ":magic-turbulence-east"));
    const turbulenceNorth = new FastNoise(hashSeed(seed + ":magic-turbulence-north"));
    const noiseSettings = {
        scale: settings.scale, octaves: settings.octaves, persistence: settings.persistence,
        lacunarity: 2, distortion: 0
    };
    const bearing = settings.prevailingBearingDeg * Math.PI / 180;
    const prevailingEast = Math.sin(bearing) * settings.prevailingStrength;
    const prevailingNorth = Math.cos(bearing) * settings.prevailingStrength;
    const jetCount = 3 + Math.round(settings.octaves / 2);
    const jets = [];
    for (let index = 0; index < jetCount; index++) {
        const latitude = -0.78 + index * 1.56 / Math.max(1, jetCount - 1);
        jets.push({
            latitude,
            width: 0.075 + random() * 0.075,
            strength: (index % 2 ? -1 : 1) * (0.25 + random() * 0.55)
        });
    }
    const structures = [];
    const structureCount = Math.max(8, Math.round(settings.scale * 9));
    for (let index = 0; index < structureCount; index++) {
        const z = random() * 1.8 - 0.9;
        const longitude = random() * Math.PI * 2;
        const radius = Math.sqrt(1 - z * z);
        structures.push({
            center: [radius * Math.cos(longitude), radius * Math.sin(longitude), z],
            radius: 0.12 + random() * 0.34,
            strength: (random() < 0.5 ? -1 : 1) * (0.3 + random() * 0.9),
            radialStrength: (random() * 2 - 1) * 0.22
        });
    }
    const sampleNoise = (noise, point, scale) => fractalSignal(noise, point[0], point[1], point[2], {
        ...noiseSettings, scale: noiseSettings.scale * scale
    });
    for (let y = 0; y < grid.h; y++) {
        const latitude = (90 - (y + 0.5) * grid.step) * Math.PI / 180;
        const sinLat = Math.sin(latitude), cosLat = Math.cos(latitude);
        for (let x = 0; x < grid.w; x++) {
            const longitude = (-180 + (x + 0.5) * grid.step) * Math.PI / 180;
            const point = [cosLat * Math.cos(longitude), cosLat * Math.sin(longitude), sinLat];
            const east = [-Math.sin(longitude), Math.cos(longitude), 0];
            const north = [-sinLat * Math.cos(longitude), -sinLat * Math.sin(longitude), cosLat];
            let u = prevailingEast, v = prevailingNorth;

            // Planetary-scale zonal jets and counter-currents.
            for (const jet of jets) {
                const distance = (latitude - jet.latitude) / jet.width;
                const profile = Math.exp(-0.5 * distance * distance);
                u += jet.strength * profile;
                v += jet.strength * distance * profile * 0.12;
            }

            // Regional vortices and convective cells. These are defined on the sphere,
            // so neither topography nor the land/ocean mask can redirect the flow.
            for (const structure of structures) {
                const center = structure.center;
                const alignment = clamp(point[0] * center[0] + point[1] * center[1] + point[2] * center[2], -1, 1);
                const angle = Math.acos(alignment);
                const envelope = Math.exp(-0.5 * (angle / structure.radius) ** 2);
                if (envelope < 0.002) continue;
                const tangent = [
                    center[0] - alignment * point[0],
                    center[1] - alignment * point[1],
                    center[2] - alignment * point[2]
                ];
                const tangentLength = Math.hypot(...tangent);
                if (tangentLength < 1e-8) continue;
                const radial = tangent.map(value => value / tangentLength);
                const around = [
                    point[1] * radial[2] - point[2] * radial[1],
                    point[2] * radial[0] - point[0] * radial[2],
                    point[0] * radial[1] - point[1] * radial[0]
                ];
                const scale = structure.strength * envelope;
                const localEast = around[0] * east[0] + around[1] * east[1] + around[2] * east[2];
                const localNorth = around[0] * north[0] + around[1] * north[1] + around[2] * north[2];
                const radialEast = radial[0] * east[0] + radial[1] * east[1] + radial[2] * east[2];
                const radialNorth = radial[0] * north[0] + radial[1] * north[1] + radial[2] * north[2];
                u += localEast * scale + radialEast * structure.radialStrength * envelope;
                v += localNorth * scale + radialNorth * structure.radialStrength * envelope;
            }

            // Independent east/north noise avoids the directional bias of reusing one
            // scalar perturbation in both components.
            const fineEast = sampleNoise(turbulenceEast, point, 3.2);
            const fineNorth = sampleNoise(turbulenceNorth, point, 3.2);
            const broadEast = sampleNoise(turbulenceEast, point, 1.35);
            const broadNorth = sampleNoise(turbulenceNorth, point, 1.35);
            const turbulenceScale = settings.turbulence * settings.intensity;
            u += (fineEast * 0.72 + broadEast * 0.28) * turbulenceScale;
            v += (fineNorth * 0.72 + broadNorth * 0.28) * turbulenceScale;

            u *= settings.intensity;
            v *= settings.intensity;
            const cell = gridCellIndex(x, y, grid);
            vector.vectors[cell * 3] = east[0] * u + north[0] * v;
            vector.vectors[cell * 3 + 1] = east[1] * u + north[1] * v;
            vector.vectors[cell * 3 + 2] = east[2] * u + north[2] * v;
            grid.values[cell] = clamp(Math.hypot(u, v) / 3.5, 0, 1);
        }
        await yieldMagicalRow(y, options);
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
async function computeFluxDiagnostics(velocity, concentration, spec, options = {}) {
    const flux = makeVectorGrid(makeEmptyGrid(spec));
    const fluxMagnitude = makeEmptyGrid(spec), divergence = makeEmptyGrid(spec), vorticity = makeEmptyGrid(spec);
    for (let index = 0; index < flux.w * flux.h; index++) {
        const offset = index * 3, amount = concentration.values[index];
        flux.vectors[offset] = velocity.vectors[offset] * amount;
        flux.vectors[offset + 1] = velocity.vectors[offset + 1] * amount;
        flux.vectors[offset + 2] = velocity.vectors[offset + 2] * amount;
        fluxMagnitude.values[index] = Math.hypot(flux.vectors[offset], flux.vectors[offset + 1], flux.vectors[offset + 2]);
    
        if (index % spec.w === spec.w - 1) await yieldMagicalRow(Math.floor(index / spec.w), options);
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
    
        await yieldMagicalRow(y, options);
    }
    return { flux, fluxMagnitude, divergence, vorticity };
}
function vectorMagnitudeGrid(vector) {
    const grid = makeEmptyGrid(vector);
    for (let index = 0; index < grid.values.length; index++) {
        const offset = index * 3;
        grid.values[index] = Math.hypot(vector.vectors[offset], vector.vectors[offset + 1], vector.vectors[offset + 2]);
    }
    return grid;
}
export function dotProductVectorGrids(first, second) {
    if (!first || !second || first.w !== second.w || first.h !== second.h ||
        first.step !== second.step || first.vectors?.length !== first.w * first.h * 3 ||
        second.vectors?.length !== second.w * second.h * 3) {
        throw new Error("Dot product inputs must be vector grids with identical dimensions and spacing.");
    }
    const output = makeEmptyGrid(first);
    for (let index = 0; index < output.values.length; index++) {
        const offset = index * 3;
        output.values[index] =
            first.vectors[offset] * second.vectors[offset] +
            first.vectors[offset + 1] * second.vectors[offset + 1] +
            first.vectors[offset + 2] * second.vectors[offset + 2];
    }
    return output;
}
function rotateTangentVector(vector, spec) {
    const output = makeVectorGrid(makeEmptyGrid(spec));
    for (let y = 0; y < spec.h; y++) {
        const latitude = (90 - (y + 0.5) * spec.step) * Math.PI / 180;
        const sinLatitude = Math.sin(latitude), cosLatitude = Math.cos(latitude);
        for (let x = 0; x < spec.w; x++) {
            const longitude = (-180 + (x + 0.5) * spec.step) * Math.PI / 180;
            const sinLongitude = Math.sin(longitude), cosLongitude = Math.cos(longitude);
            const offset = (y * spec.w + x) * 3;
            const vx = vector.vectors[offset], vy = vector.vectors[offset + 1], vz = vector.vectors[offset + 2];
            const east = -sinLongitude * vx + cosLongitude * vy;
            const north = -sinLatitude * cosLongitude * vx - sinLatitude * sinLongitude * vy + cosLatitude * vz;
            const rotatedEast = -north, rotatedNorth = east;
            output.vectors[offset] = -sinLongitude * rotatedEast - sinLatitude * cosLongitude * rotatedNorth;
            output.vectors[offset + 1] = cosLongitude * rotatedEast - sinLatitude * sinLongitude * rotatedNorth;
            output.vectors[offset + 2] = cosLatitude * rotatedNorth;
        }
    }
    return output;
}
async function evaluateDerivedField(definition, fields, spec, options = {}) {
    const input = fields.get(definition.inputFieldId);
    if (!input) throw new Error("Derived field '" + definition.name + "' references a missing or disabled input field.");
    const operation = definition.operation, multiplier = Number(definition.parameters?.multiplier ?? 1);
    let outputGrid = null, outputVector = null;
    if (operation === "gradient" || operation === "perpendicularGradient" || operation === "laplacian") {
        if (!input.grid || input.kind !== "scalar") throw new Error("Operation '" + operation + "' requires a scalar input field.");
        const gradient = await deriveScalarGradient(input.grid, options);
        if (operation === "gradient") {
            outputVector = gradient;
            if (definition.parameters?.normalize) {
                for (let index = 0; index < spec.w * spec.h; index++) {
                    const offset = index * 3, magnitude = Math.hypot(gradient.vectors[offset], gradient.vectors[offset + 1], gradient.vectors[offset + 2]);
                    if (magnitude > 1e-12) for (let axis = 0; axis < 3; axis++) gradient.vectors[offset + axis] /= magnitude;
                }
            }
        } else if (operation === "perpendicularGradient") outputVector = rotateTangentVector(gradient, spec);
        else {
            const unit = makeEmptyGrid(spec); unit.values.fill(1);
            outputGrid = (await computeFluxDiagnostics(gradient, unit, spec, options)).divergence;
        }
    } else if (operation === "magnitude") {
        if (!input.vector || input.kind !== "vector") throw new Error("Magnitude requires a vector input field.");
        outputGrid = vectorMagnitudeGrid(input.vector);
    } else if (operation === "divergence" || operation === "surfaceCurl") {
        if (!input.vector || input.kind !== "vector") throw new Error("Divergence and surface curl require a vector input field.");
        const unit = makeEmptyGrid(spec); unit.values.fill(1);
        const diagnostics = await computeFluxDiagnostics(input.vector, unit, spec, options);
        outputGrid = operation === "divergence" ? diagnostics.divergence : diagnostics.vorticity;
    } else if (operation === "rotatePerpendicular") {
        if (!input.vector || input.kind !== "vector") throw new Error("Perpendicular vector requires a vector input field.");
        outputVector = rotateTangentVector(input.vector, spec);
    } else if (operation === "dotProduct") {
        const other = fields.get(definition.secondaryInputFieldId);
        if (!input.vector || input.kind !== "vector" || !other?.vector || other.kind !== "vector") {
            throw new Error("Dot product requires two vector input fields.");
        }
        outputGrid = dotProductVectorGrids(input.vector, other.vector);
    } else if (operation === "flux") {
        const concentration = fields.get(definition.secondaryInputFieldId);
        if (!input.vector || input.kind !== "vector" || !concentration?.grid || concentration.kind !== "scalar") {
            throw new Error("Flux density requires a vector flow input and a scalar concentration input.");
        }
        outputVector = makeVectorGrid(makeEmptyGrid(spec));
        for (let index = 0; index < spec.w * spec.h; index++) {
            const offset = index * 3, amount = concentration.grid.values[index];
            for (let axis = 0; axis < 3; axis++) outputVector.vectors[offset + axis] = input.vector.vectors[offset + axis] * amount;
            if (index % spec.w === spec.w - 1) await yieldMagicalRow(Math.floor(index / spec.w), options);
        }
    } else throw new Error("Unsupported derived-field operation: " + operation);
    if (outputGrid) for (let index = 0; index < outputGrid.values.length; index++) outputGrid.values[index] *= multiplier;
    if (outputVector) {
        for (let index = 0; index < outputVector.vectors.length; index++) outputVector.vectors[index] *= multiplier;
        outputGrid = vectorMagnitudeGrid(outputVector);
    }
    return { grid: outputGrid, vector: outputVector };
}
export async function buildMagicalFields(result, config, planet, options = {}) {
    const worldSeed = result?.world?.seed || result?.world?.id || "magical-world";
    const planetSeed = String(worldSeed) + ":" + String(planet?.id || "planet");
    const spec = getGridSpec(config.resolution);
    if (options?.shouldContinue && !options.shouldContinue()) {
        const error = new Error("Magical field calculation was superseded by a newer map request.");
        error.name = "AbortError";
        throw error;
    }
    const cacheKey = JSON.stringify({
        worldSeed: String(worldSeed), planetId: planet?.id || null, resolution: config.resolution,
        sources: config.sources, combineMode: config.combineMode,
        axialTiltDeg: planet?.axialTiltDeg, axialTiltAzimuthDeg: planet?.axialTiltAzimuthDeg
    });
    let cache = FIELD_CACHE.get(result);
    if (!cache) FIELD_CACHE.set(result, cache = new Map());
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const fieldGrids = {}, fieldVectors = {}, fieldComponents = {}, fieldById = new Map();
    const scalarEntries = [], vectorEntries = [], calculated = new Map(), calculating = new Set();
    for (const definition of config.sources) fieldById.set(definition.id, definition);
    const ensureField = async definition => {
        if (!definition?.enabled) throw new Error("A derived field cannot use a missing or disabled input.");
        if (calculated.has(definition.id)) return calculated.get(definition.id);
        if (calculating.has(definition.id)) throw new Error("Magical derived fields contain a circular dependency involving '" + definition.name + "'.");
        calculating.add(definition.id);
        let generated;
        if (definition.type === "derived") {
            const operation = definition.operation, firstDependency = fieldById.get(definition.inputFieldId);
            if (!firstDependency) throw new Error("Derived field '" + definition.name + "' has no valid input field.");
            await ensureField(firstDependency);
            if (["flux", "dotProduct"].includes(operation)) {
                const secondDependency = fieldById.get(definition.secondaryInputFieldId);
                if (!secondDependency) throw new Error(operation === "dotProduct"
                    ? "Dot product requires a second vector input."
                    : "Flux density requires a scalar concentration input.");
                await ensureField(secondDependency);
            }
            generated = await evaluateDerivedField(definition, { get: id => calculated.get(id) }, spec, options);
        } else {
            const seed = planetSeed + ":" + definition.id + ":" + definition.seed;
            if (definition.type === "ambient") generated = { grid: await generateAmbient(seed, definition.parameters, spec, options) };
            else if (definition.type === "biological") {
                generated = await generateBiological(result?.finished, definition.parameters, spec, options);
                fieldComponents[definition.id] = generated.components;
            } else if (definition.type === "magnetic") generated = await generateMagnetic(seed, definition.parameters, planet, spec, options);
            else if (definition.type === "nodes") {
                const auraSpec = getAuraCalculationSpec(spec, definition.parameters.count);
                generated = await generateAuraNodes(seed, definition.parameters, auraSpec, options);
                if (auraSpec.w !== spec.w) generated = await resampleAuraField(generated, spec, options);
            } else if (definition.type === "circulation") generated = await generateCirculation(seed, definition.parameters, spec, options);
            else throw new Error("Unsupported magical field source: " + definition.type);
            if (definition.outputKind === "vector" && !generated.vector) generated.vector = await deriveScalarGradient(generated.grid, options);
        }
        calculating.delete(definition.id);
        const field = { kind: definition.outputKind, grid: generated.grid, vector: generated.vector || null };
        calculated.set(definition.id, field);
        fieldGrids[definition.id] = field.grid;
        if (field.vector) fieldVectors[definition.id] = field.vector;
        if (fieldComponents[definition.id]) field.components = fieldComponents[definition.id];
        if (definition.outputKind === "vector") vectorEntries.push({ id: definition.id, enabled: true, vector: field.vector });
        else scalarEntries.push({ id: definition.id, enabled: true, grid: field.grid });
        return field;
    };
    for (const definition of config.sources) {
        if (!definition.enabled) continue;
        if (options?.shouldContinue && !options.shouldContinue()) {
            const error = new Error("Magical field calculation was superseded by a newer map request.");
            error.name = "AbortError";
            throw error;
        }
        await ensureField(definition);
    }
    const combined = combineScalarGrids(scalarEntries, config.combineMode, spec);
    const vectorCombined = combineVectorGrids(vectorEntries, spec);
    const hasCirculation = config.sources.some(field =>
        field.enabled && field.outputKind === "vector" && field.type === "circulation"
    );
    const diagnostics = hasCirculation && scalarEntries.length
        ? await computeFluxDiagnostics(vectorCombined, combined, spec, options)
        : null;
    const data = { grid: spec, fieldById, fieldGrids, fieldVectors, fieldComponents, combined, vectorCombined, diagnostics };
    cache.set(cacheKey, data);
    while (cache.size > 1) cache.delete(cache.keys().next().value);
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
    const entries = material.sourceIds
        .map(id => ({ id, grid: fields.fieldGrids[id] }))
        .filter(entry => entry.grid);
    if (!entries.length) throw new Error("Select at least one enabled magical field as a material affinity.");
    return combineScalarGrids(entries.map(entry => ({ ...entry, enabled: true })), material.combineMode, fields.grid);
}
export function buildMaterialGrid(finished, fields, material) {
    if (!material.sourceIds.length) throw new Error("Select at least one magical field affinity before mapping this material.");
    const unknown = material.sourceIds.filter(id => !fields.fieldGrids[id]);
    if (unknown.length) throw new Error("Enable every magical field selected as an affinity before mapping this material.");
    if (material.formation === "geological" &&
        (!finished?.raster?.geology?.deposits?.data || !finished.raster.geology.deposits.cells?.length)) {
        throw new Error("This material requires finished geological deposit data. Refinish the planet with geological deposits enabled.");
    }
    const biologicalIds = material.sourceIds.filter(id => fields.fieldById.get(id)?.type === "biological");
    const nonBiologicalIds = material.sourceIds.filter(id => fields.fieldById.get(id)?.type !== "biological");
    if (material.formation === "biological" && !biologicalIds.length) {
        throw new Error("Select at least one ecosystem-biomass field for biological accumulation.");
    }
    const biologicalAffinity=biologicalIds.length
        ?combineScalarGrids(biologicalIds.map(id=>({id,grid:fields.fieldGrids[id],enabled:true})),material.combineMode,fields.grid)
        :null;
    if (material.formation === "transport" && !fields.diagnostics) {
        throw new Error("Enable at least one Magical circulation field before mapping a transport-accumulated material.");
    }
    const combined = material.formation === "biological" && biologicalIds.length && !nonBiologicalIds.length
        ? biologicalAffinity
        : material.formation === "biological"
            ? combineScalarGrids(nonBiologicalIds.map(id => ({ id, grid: fields.fieldGrids[id], enabled: true })), material.combineMode, fields.grid)
            : combineMaterialFields(fields, material);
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
        if (material.formation === "biological" && nonBiologicalIds.length) value *= biologicalAffinity.values[index];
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
        const grid = buildMaterialGrid(result?.finished, fields, material);
        for (let index = 0; index < points.length; index++) {
            const point = points[index];
            output[index][material.id] = sampleGrid(grid, Number(point.lat), Number(point.lon));
        }
    }
    return output;
}
