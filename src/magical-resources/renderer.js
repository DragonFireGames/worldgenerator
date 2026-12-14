import { paintFinished } from "../../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../../vendor/world-orogen/full/v2/js/evolution/looks.js";

import { washGround, inkWash } from "../../vendor/world-orogen/full/v2/js/evolution/geology-view.js";

import { DEPOSITS, DEPOSIT_INDEX } from "../../vendor/world-orogen/full/v2/js/geology/deposits.js";

import { BIO_COMPONENTS, COMBINED_PALETTE, MATERIAL_CATEGORIES, VECTOR_DISPLAY_DEFAULTS, MAGICAL_DERIVED_OPERATIONS, clamp, escapeHtml, normalizePalette, getMagicalFieldPalette, interpolateMagicalPalette, sampleSignedMagicalFieldPalette } from "./model.js";

import { buildMagicalFields, buildMaterialGrid, makeEmptyGrid, sampleGrid, sampleVector } from "./engine.js";

const MAP_WIDTH = 2048;
const MAP_HEIGHT = 1024;

function wrapLongitude(longitude) {
    return ((longitude + 180) % 360 + 360) % 360 - 180;
}
const DIVERGING_VECTOR_PALETTE = [[54, 116, 177], [153, 166, 171], [207, 105, 84]];
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function vectorTangent(vectorGrid, latitude, longitude) {
    const vector = sampleVector(vectorGrid, latitude, longitude);
    const lat = latitude * Math.PI / 180;
    const lon = longitude * Math.PI / 180;
    const normal = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
    const radial = vector[0] * normal[0] + vector[1] * normal[1] + vector[2] * normal[2];
    const tangent = [
        vector[0] - radial * normal[0],
        vector[1] - radial * normal[1],
        vector[2] - radial * normal[2]
    ];
    const eastBasis = [-Math.sin(lon), Math.cos(lon), 0];
    const northBasis = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    const east = tangent[0] * eastBasis[0] + tangent[1] * eastBasis[1] + tangent[2] * eastBasis[2];
    const north = tangent[0] * northBasis[0] + tangent[1] * northBasis[1] + tangent[2] * northBasis[2];
    return { east, north, magnitude: Math.hypot(east, north), radial };
}
function normalizeVector3(vector) {
    const length = Math.hypot(vector[0], vector[1], vector[2]);
    if (length < 1e-12) return [0, 0, 0];
    return [vector[0] / length, vector[1] / length, vector[2] / length];
}
function vectorAtPosition(vectorGrid, position) {
    const latitude = Math.asin(clamp(position[2], -1, 1)) * 180 / Math.PI;
    const longitude = Math.atan2(position[1], position[0]) * 180 / Math.PI;
    const tangent = vectorTangent(vectorGrid, latitude, longitude);
    const lat = latitude * Math.PI / 180;
    const lon = longitude * Math.PI / 180;
    const eastBasis = [-Math.sin(lon), Math.cos(lon), 0];
    const northBasis = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    const vector = [
        eastBasis[0] * tangent.east + northBasis[0] * tangent.north,
        eastBasis[1] * tangent.east + northBasis[1] * tangent.north,
        eastBasis[2] * tangent.east + northBasis[2] * tangent.north
    ];
    return { latitude, longitude, vector, magnitude: tangent.magnitude };
}
function traceStreamline(vectorGrid, startLatitude, startLongitude, direction, stepDeg, maxSteps) {
    const startLat = startLatitude * Math.PI / 180;
    const startLon = startLongitude * Math.PI / 180;
    const start = [
        Math.cos(startLat) * Math.cos(startLon),
        Math.cos(startLat) * Math.sin(startLon),
        Math.sin(startLat)
    ];
    let position = start;
    let unwrappedLongitude = startLongitude;
    let previousLongitude = startLongitude;
    const step = stepDeg * Math.PI / 180;
    const points = [{
        latitude: startLatitude,
        longitude: startLongitude,
        magnitude: vectorAtPosition(vectorGrid, start).magnitude
    }];
    for (let index = 0; index < maxSteps; index++) {
        const first = vectorAtPosition(vectorGrid, position);
        if (first.magnitude < 1e-9) break;
        const firstDirection = first.vector.map(value => value / first.magnitude * direction);
        const midpoint = normalizeVector3([
            position[0] + firstDirection[0] * step * 0.5,
            position[1] + firstDirection[1] * step * 0.5,
            position[2] + firstDirection[2] * step * 0.5
        ]);
        const middle = vectorAtPosition(vectorGrid, midpoint);
        if (middle.magnitude < 1e-9) break;
        const middleDirection = middle.vector.map(value => value / middle.magnitude * direction);
        const next = normalizeVector3([
            position[0] + middleDirection[0] * step,
            position[1] + middleDirection[1] * step,
            position[2] + middleDirection[2] * step
        ]);
        if (Math.hypot(next[0], next[1], next[2]) < 1e-9) break;
        const sample = vectorAtPosition(vectorGrid, next);
        const longitudeDelta = wrapLongitude(sample.longitude - previousLongitude);
        unwrappedLongitude += longitudeDelta;
        points.push({
            latitude: sample.latitude,
            longitude: unwrappedLongitude,
            magnitude: sample.magnitude
        });
        previousLongitude = sample.longitude;
        position = next;
        if (index > 24) {
            const distanceFromStart = Math.acos(clamp(
                next[0] * start[0] + next[1] * start[1] + next[2] * start[2], -1, 1
            ));
            if (distanceFromStart < step * 0.8) break;
        }
    }
    return points;
}
function vectorMagnitudeGrid(vector) {
    const grid = makeEmptyGrid(vector);
    for (let y = 0; y < grid.h; y++) {
        const latitude = 90 - (y + 0.5) * grid.step;
        const lat = latitude * Math.PI / 180;
        for (let x = 0; x < grid.w; x++) {
            const longitude = -180 + (x + 0.5) * grid.step;
            const offset = (y * grid.w + x) * 3;
            const lon = longitude * Math.PI / 180;
            const radialX = Math.cos(lat) * Math.cos(lon);
            const radialY = Math.cos(lat) * Math.sin(lon);
            const radialZ = Math.sin(lat);
            const radial = vector.vectors[offset] * radialX +
                vector.vectors[offset + 1] * radialY +
                vector.vectors[offset + 2] * radialZ;
            const totalSquared = vector.vectors[offset] ** 2 +
                vector.vectors[offset + 1] ** 2 + vector.vectors[offset + 2] ** 2;
            grid.values[y * grid.w + x] = Math.sqrt(Math.max(0, totalSquared - radial * radial));
        }
    }
    return grid;
}
function vectorRadialGrid(vector) {
    const grid = makeEmptyGrid(vector);
    for (let y = 0; y < grid.h; y++) {
        const latitude = (90 - (y + 0.5) * grid.step) * Math.PI / 180;
        for (let x = 0; x < grid.w; x++) {
            const longitude = (-180 + (x + 0.5) * grid.step) * Math.PI / 180;
            const offset = (y * grid.w + x) * 3;
            const radialX = Math.cos(latitude) * Math.cos(longitude);
            const radialY = Math.cos(latitude) * Math.sin(longitude);
            const radialZ = Math.sin(latitude);
            grid.values[y * grid.w + x] =
                vector.vectors[offset] * radialX +
                vector.vectors[offset + 1] * radialY +
                vector.vectors[offset + 2] * radialZ;
        }
    }
    return grid;
}
function dotVector3(first, second) {
    return first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
}
function crossVector3(first, second) {
    return [
        first[1] * second[2] - first[2] * second[1],
        first[2] * second[0] - first[0] * second[2],
        first[0] * second[1] - first[1] * second[0]
    ];
}
function rotateVectorAroundAxis(vector, axis, angle) {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const cross = crossVector3(axis, vector);
    const projection = dotVector3(axis, vector);
    return [
        vector[0] * cosine + cross[0] * sine + axis[0] * projection * (1 - cosine),
        vector[1] * cosine + cross[1] * sine + axis[1] * projection * (1 - cosine),
        vector[2] * cosine + cross[2] * sine + axis[2] * projection * (1 - cosine)
    ];
}
function tangentVectorAtPosition(vectorGrid, position) {
    const latitude = Math.asin(clamp(position[2], -1, 1)) * 180 / Math.PI;
    const longitude = Math.atan2(position[1], position[0]) * 180 / Math.PI;
    const vector = sampleVector(vectorGrid, latitude, longitude);
    const radial = dotVector3(vector, position);
    return [
        vector[0] - radial * position[0],
        vector[1] - radial * position[1],
        vector[2] - radial * position[2]
    ];
}
function vectorVorticityGrid(vectorGrid) {
    const width = 360;
    const height = 180;
    const grid = { w: width, h: height, step: 1, values: new Float32Array(width * height) };
    const step = 0.5 * Math.PI / 180;
    const cosine = Math.cos(step);
    const sine = Math.sin(step);
    for (let y = 0; y < height; y++) {
        const latitude = (90 - (y + 0.5)) * Math.PI / 180;
        for (let x = 0; x < width; x++) {
            const longitude = (-180 + x + 0.5) * Math.PI / 180;
            const position = [
                Math.cos(latitude) * Math.cos(longitude),
                Math.cos(latitude) * Math.sin(longitude),
                Math.sin(latitude)
            ];
            const eastBasis = [-Math.sin(longitude), Math.cos(longitude), 0];
            const northBasis = [
                -Math.sin(latitude) * Math.cos(longitude),
                -Math.sin(latitude) * Math.sin(longitude),
                Math.cos(latitude)
            ];
            const eastAxis = normalizeVector3(crossVector3(position, eastBasis));
            const northAxis = normalizeVector3(crossVector3(position, northBasis));
            const sampleAlong = (basis, axis, direction) => {
                const neighbor = normalizeVector3([
                    position[0] * cosine + basis[0] * direction * sine,
                    position[1] * cosine + basis[1] * direction * sine,
                    position[2] * cosine + basis[2] * direction * sine
                ]);
                const tangent = tangentVectorAtPosition(vectorGrid, neighbor);
                return rotateVectorAroundAxis(tangent, axis, -direction * step);
            };
            const eastPlus = sampleAlong(eastBasis, eastAxis, 1);
            const eastMinus = sampleAlong(eastBasis, eastAxis, -1);
            const northPlus = sampleAlong(northBasis, northAxis, 1);
            const northMinus = sampleAlong(northBasis, northAxis, -1);
            const northChangeAlongEast =
                (dotVector3(eastPlus, northBasis) - dotVector3(eastMinus, northBasis)) / (2 * step);
            const eastChangeAlongNorth =
                (dotVector3(northPlus, eastBasis) - dotVector3(northMinus, eastBasis)) / (2 * step);
            grid.values[y * width + x] = northChangeAlongEast - eastChangeAlongNorth;
        }
    }
    return grid;
}
function vectorMagnitudeScale(vectorGrid) {
    const values = [];
    const count = vectorGrid.w * vectorGrid.h;
    const stride = Math.max(1, Math.floor(count / 24000));
    for (let index = 0; index < count; index += stride) {
        const offset = index * 3;
        const latitude = 90 - (Math.floor(index / vectorGrid.w) + 0.5) * vectorGrid.step;
        const longitude = -180 + (index % vectorGrid.w + 0.5) * vectorGrid.step;
        values.push(vectorTangent(vectorGrid, latitude, longitude).magnitude);
    }
    values.sort((a, b) => a - b);
    return Math.max(values[Math.floor((values.length - 1) * 0.98)] || 0, 1e-9);
}
function mapPoint(latitude, longitude) {
    return {
        x: (longitude + 180) / 360 * MAP_WIDTH,
        y: (90 - latitude) / 180 * MAP_HEIGHT
    };
}
function drawDirectionMarker(context, x, y, dx, dy, color, size = 12) {
    const length = Math.hypot(dx, dy);
    if (length < 1e-8) return;
    const ux = dx / length;
    const uy = dy / length;
    const tail = size * 0.43;
    const tip = size * 0.57;
    const head = size * 0.32;
    const endX = x + ux * tip;
    const endY = y + uy * tip;
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 1.35;
    context.beginPath();
    context.moveTo(x - ux * tail, y - uy * tail);
    context.lineTo(endX, endY);
    context.stroke();
    context.beginPath();
    context.moveTo(endX, endY);
    context.lineTo(endX - ux * head - uy * head * 0.62, endY - uy * head + ux * head * 0.62);
    context.lineTo(endX - ux * head + uy * head * 0.62, endY - uy * head - ux * head * 0.62);
    context.closePath();
    context.fill();
}
function drawDirectionGlyphs(context, vectorGrid, colorFor, settings, maximumMagnitude) {
    const counts = { sparse: 180, balanced: 360, dense: 620 };
    const count = counts[settings.density] || counts.balanced;
    for (let index = 0; index < count; index++) {
        const z = 1 - 2 * (index + 0.5) / count;
        const latitude = Math.asin(z) * 180 / Math.PI;
        const longitude = wrapLongitude(index * GOLDEN_ANGLE * 180 / Math.PI);
        const tangent = vectorTangent(vectorGrid, latitude, longitude);
        if (tangent.magnitude < maximumMagnitude * 0.004) continue;
        const cosine = Math.max(0.16, Math.cos(latitude * Math.PI / 180));
        const dx = tangent.east / cosine;
        const dy = -tangent.north;
        const length = Math.hypot(dx, dy);
        if (length < 1e-9) continue;
        const point = mapPoint(latitude, longitude);
        drawDirectionMarker(context, point.x, point.y, dx / length, dy / length,
            colorFor(tangent.magnitude), 12);
    }
}
function traceOccupancyIsNear(occupancy, width, height, x, y) {
    const cellX = ((Math.floor(x / MAP_WIDTH * width) % width) + width) % width;
    const cellY = clamp(Math.floor(y / MAP_HEIGHT * height), 0, height - 1);
    for (let offsetY = -1; offsetY <= 1; offsetY++) {
        const testY = cellY + offsetY;
        if (testY < 0 || testY >= height) continue;
        for (let offsetX = -1; offsetX <= 1; offsetX++) {
            const testX = (cellX + offsetX + width) % width;
            if (occupancy[testY * width + testX]) return true;
        }
    }
    return false;
}
function markTraceOccupancy(occupancy, width, height, points) {
    const stride = Math.max(1, Math.floor(points.length / 220));
    for (let index = 0; index < points.length; index += stride) {
        const point = mapPoint(points[index].latitude, points[index].longitude);
        const cellX = ((Math.floor(point.x / MAP_WIDTH * width) % width) + width) % width;
        const cellY = clamp(Math.floor(point.y / MAP_HEIGHT * height), 0, height - 1);
        occupancy[cellY * width + cellX] = 1;
    }
}
function drawStreamline(context, points, colorFor) {
    let travelled = 0;
    let nextMarker = 54;
    context.lineCap = "round";
    context.lineJoin = "round";
    for (let index = 1; index < points.length; index++) {
        const previous = points[index - 1];
        const current = points[index];
        const rawStart = mapPoint(previous.latitude, previous.longitude);
        const rawEnd = mapPoint(current.latitude, current.longitude);
        const start = { ...rawStart, x: ((rawStart.x % MAP_WIDTH) + MAP_WIDTH) % MAP_WIDTH };
        const end = { ...rawEnd, x: ((rawEnd.x % MAP_WIDTH) + MAP_WIDTH) % MAP_WIDTH };
        const distance = Math.hypot(end.x - start.x, end.y - start.y);
        if (Math.abs(end.x - start.x) <= MAP_WIDTH * 0.5) {
            context.strokeStyle = colorFor((previous.magnitude + current.magnitude) * 0.5, 0.78);
            context.lineWidth = 1.25;
            context.beginPath();
            context.moveTo(start.x, start.y);
            context.lineTo(end.x, end.y);
            context.stroke();
            travelled += distance;
            if (travelled >= nextMarker && distance > 0.01) {
                drawDirectionMarker(context, end.x, end.y,
                    (end.x - start.x) / distance, (end.y - start.y) / distance,
                    "rgba(235,246,249,.9)", 8);
                nextMarker += 54;
            }
        } else {
            travelled = 0;
            nextMarker = 54;
        }
    }
}
function drawFlowLines(context, vectorGrid, colorFor, settings, maximumMagnitude) {
    const seedCounts = { sparse: 52, balanced: 92, dense: 148 };
    const targetCount = seedCounts[settings.density] || seedCounts.balanced;
    const occupancyWidth = 205;
    const occupancyHeight = 103;
    const occupancy = new Uint8Array(occupancyWidth * occupancyHeight);
    let drawn = 0;
    for (let index = 0; index < targetCount * 5 && drawn < targetCount; index++) {
        const z = 1 - 2 * ((index % (targetCount * 5)) + 0.5) / (targetCount * 5);
        const latitude = Math.asin(clamp(z, -1, 1)) * 180 / Math.PI;
        const longitude = wrapLongitude(index * GOLDEN_ANGLE * 180 / Math.PI);
        const point = mapPoint(latitude, longitude);
        if (traceOccupancyIsNear(occupancy, occupancyWidth, occupancyHeight, point.x, point.y)) continue;
        const tangent = vectorTangent(vectorGrid, latitude, longitude);
        if (tangent.magnitude < maximumMagnitude * 0.006) continue;
        const backward = traceStreamline(vectorGrid, latitude, longitude, -1, 0.7, 300).reverse();
        const forward = traceStreamline(vectorGrid, latitude, longitude, 1, 0.7, 300).slice(1);
        const points = backward.concat(forward);
        if (points.length < 8) continue;
        drawStreamline(context, points, colorFor);
        markTraceOccupancy(occupancy, occupancyWidth, occupancyHeight, points);
        drawn++;
    }
}
function drawVectorOverlay(context, vectorGrid, palette, savedSettings) {
    const settings = { ...VECTOR_DISPLAY_DEFAULTS, ...(savedSettings || {}) };
    const maximumMagnitude = vectorMagnitudeScale(vectorGrid);
    const colorFor = (magnitude, alpha = 1) => {
        const rgb = interpolateMagicalPalette(palette, clamp(magnitude / maximumMagnitude, 0, 1));
        return "rgba(" + rgb.join(",") + "," + alpha + ")";
    };
    context.save();
    if (settings.mode === "direction") {
        drawDirectionGlyphs(context, vectorGrid, colorFor, settings, maximumMagnitude);
    } else if (settings.mode === "flow" || settings.mode === "structure") {
        drawFlowLines(context, vectorGrid, colorFor, settings, maximumMagnitude);
    }
    context.restore();
}
function paintGrid(result, grid, colors, title, note, threshold = 0.025, vectorGrid = null, signed = false, vectorDisplay = VECTOR_DISPLAY_DEFAULTS) {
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
        if (vectorGrid && ["flow", "direction"].includes(vectorDisplay.mode)) return;
        const amount = sampleGrid(grid, latitude, longitude);
        if (signed) {
            const strength = clamp(Math.abs(amount) / maxAbs, 0, 1);
            if (strength < threshold) return;
            const signedColor = sampleSignedMagicalFieldPalette({ palette }, amount, maxAbs);
            inkWash(out, offset, signedColor, strength, wet, kk, wash);
            return;
        }
        if (amount < threshold) return;
        inkWash(out, offset, interpolateMagicalPalette(palette, amount), amount, wet, kk, wash);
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
    if (vectorGrid) drawVectorOverlay(context, vectorGrid, palette, vectorDisplay);

    const gradient = "linear-gradient(90deg," + palette.map((color, index) => "rgb(" + color.join(",") + ") " +
        Math.round(index / Math.max(1, palette.length - 1) * 100) + "%").join(",") + ")";
    const scale = signed
        ? '<span>NEGATIVE</span><span class="evo-magical-gradient" style="background:' + gradient + '"></span><span>POSITIVE</span>'
        : '<span>LOW</span><span class="evo-magical-gradient" style="background:' + gradient + '"></span><span>HIGH</span>';
    const legend = '<div class="evo-legend-head">' + escapeHtml(title) + '</div>' +
        '<div class="evo-legend-note">' + escapeHtml(note) + '</div>' +
        '<div class="evo-magical-scale">' + scale + '</div>';
    const finalPixels = context.getImageData(0, 0, MAP_WIDTH, MAP_HEIGHT).data;
    return { pixels: new Uint8Array(finalPixels), width: MAP_WIDTH, height: MAP_HEIGHT, legend, layer: "magical-resource" };
}
function paintVectorField(result, vector, palette, title, note, savedSettings) {
    const settings = { ...VECTOR_DISPLAY_DEFAULTS, ...(savedSettings || {}) };
    if (settings.mode === "radial") {
        return paintGrid(result, vectorRadialGrid(vector), DIVERGING_VECTOR_PALETTE, title + " · radial",
            note + " This view shows the signed component normal to the planetary surface; positive points outward.",
            0.012, null, true, settings);
    }
    if (settings.mode === "magnitude") {
        return paintGrid(result, vectorMagnitudeGrid(vector), palette, title + " · surface magnitude",
            note + " Color shows the strength of the component tangent to the planetary surface.",
            0.005, null, false, settings);
    }
    if (settings.mode === "structure") {
        return paintGrid(result, vectorVorticityGrid(vector), DIVERGING_VECTOR_PALETTE, title + " · rotation structure",
            note + " The signed background shows local surface vorticity; flow lines show the direction of travel.",
            0.012, vector, true, settings);
    }
    const viewNote = settings.mode === "direction"
        ? note + " Evenly distributed markers show tangent direction; marker length is fixed."
        : note + " Streamlines follow the tangent field across the sphere. Direction ticks indicate travel.";
    return paintGrid(result, vectorMagnitudeGrid(vector), palette, title, viewNote,
        0.005, vector, false, settings);
}
function fieldNote(field, biologicalStats = null) {
    const settings = field.parameters;
    if (field.outputKind === "vector" && field.type === "ambient") {
        return "Surface gradient of the ambient fractal field, tangent to the planet.";
    }
    if (field.outputKind === "vector" && field.type === "biological") {
        return "Surface gradient of ecosystem biomass, tangent to the planet.";
    }
    if (field.type === "derived") {
        const operation = MAGICAL_DERIVED_OPERATIONS[field.operation];
        return (operation?.name || field.operation || "Derived operation") + " · input " + field.inputFieldId +
            (["flux", "dotProduct"].includes(field.operation) ? " · second input " + field.secondaryInputFieldId : "") +
            " · multiplier " + Number(settings.multiplier ?? 1).toFixed(2) + ".";
    }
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
export async function paintMagicalResource(result, config, planet, viewId, options = {}) {
    const enabledFields = config.sources.filter(field => field.enabled);
    if (!enabledFields.length) throw new Error("Enable at least one named magical field before displaying magical geography.");
    const data = await buildMagicalFields(result, config, planet, options);
    if (viewId.startsWith("vector:")) {
        const id = viewId.slice(7);
        const definition = id === "combined" ? null : data.fieldById.get(id);
        if (id !== "combined" && (!definition || definition.outputKind !== "vector")) {
            throw new Error("The selected source is not configured to produce a vector field.");
        }
        const vector = definition ? data.fieldVectors[id] : data.vectorCombined;
        if (!vector) throw new Error("The selected field does not produce a vector map.");
        const palette = definition ? getMagicalFieldPalette(definition) : COMBINED_PALETTE;
        const title = definition ? definition.name + " · vector" : "Combined magical vector field";
        const note = (definition ? fieldNote(definition, data.fieldComponents[id]) + " " : "") +
            "Vector direction is resolved on the sphere. Tangent and radial components are inspected separately.";
        return paintVectorField(result, vector, palette, title, note, config.vectorDisplay);
    }
    if (viewId.startsWith("derived:")) {
        if (!data.diagnostics) throw new Error("Enable a Magical circulation field before calculating transport diagnostics.");
        const kind = viewId.slice(8), diagnostic = data.diagnostics;
        if (kind === "flux") {
            return paintVectorField(result, diagnostic.flux, [[49, 133, 155], [116, 223, 197]],
                "Magical transport flux",
                "Combined circulation velocity multiplied by combined magical-field concentration.",
                config.vectorDisplay);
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
        return paintGrid(result, grid, getMagicalFieldPalette(field), field.name + " · " + label,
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
        const sources = material.sourceIds.map(id => data.fieldById.get(id)?.name).filter(Boolean);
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
    if (!definition || !grid || definition.outputKind !== "scalar") {
        throw new Error("The selected named source is not configured to produce a scalar field.");
    }
    const note = fieldNote(definition, data.fieldComponents[id]);
    const signed = definition.type === "derived" && ["divergence", "surfaceCurl", "laplacian", "dotProduct"].includes(definition.operation);
    return paintGrid(result, grid, getMagicalFieldPalette(definition), definition.name, note, signed ? 0.015 : 0.025, null, signed);
}