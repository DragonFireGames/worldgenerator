import { paintFinished } from "../../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../../vendor/world-orogen/full/v2/js/evolution/looks.js";

import { washGround, inkWash } from "../../vendor/world-orogen/full/v2/js/evolution/geology-view.js";

import { DEPOSITS, DEPOSIT_INDEX } from "../../vendor/world-orogen/full/v2/js/geology/deposits.js";

import { BIO_COMPONENTS, COMBINED_PALETTE, MATERIAL_CATEGORIES, VECTOR_DISPLAY_DEFAULTS, MAGICAL_DERIVED_OPERATIONS, clamp, escapeHtml, normalizePalette, getMagicalFieldPalette } from "./model.js";

import { buildMagicalFields, buildMaterialGrid, makeEmptyGrid, sampleGrid, sampleVector } from "./engine.js";

const MAP_WIDTH = 2048;
const MAP_HEIGHT = 1024;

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
function wrapLongitude(longitude) {
    return ((longitude + 180) % 360 + 360) % 360 - 180;
}
function vectorTangent(vectorGrid, latitude, longitude) {
    const vector = sampleVector(vectorGrid, latitude, longitude);
    const lat = latitude * Math.PI / 180, lon = longitude * Math.PI / 180;
    const east = -Math.sin(lon) * vector[0] + Math.cos(lon) * vector[1];
    const north = -Math.sin(lat) * Math.cos(lon) * vector[0] -
        Math.sin(lat) * Math.sin(lon) * vector[1] + Math.cos(lat) * vector[2];
    return { east, north, magnitude: Math.hypot(east, north) };
}
function traceStreamline(vectorGrid, startLatitude, startLongitude, direction, settings) {
    const points = [{ latitude: startLatitude, longitude: startLongitude, magnitude: 0 }];
    let latitude = startLatitude, longitude = startLongitude;
    const step = settings.streamlineStepDeg * Math.PI / 180;
    for (let index = 0; index < settings.streamlineMaxSteps; index++) {
        const first = vectorTangent(vectorGrid, latitude, longitude);
        if (first.magnitude < 1e-8) break;
        const firstNorth = first.north / first.magnitude * step * direction;
        const firstEast = first.east / first.magnitude * step * direction /
            Math.max(0.035, Math.cos(latitude * Math.PI / 180));
        const middleLatitude = clamp(latitude + firstNorth * 0.5 * 180 / Math.PI, -89.8, 89.8);
        const middleLongitude = wrapLongitude(longitude + firstEast * 0.5 * 180 / Math.PI);
        const middle = vectorTangent(vectorGrid, middleLatitude, middleLongitude);
        if (middle.magnitude < 1e-8) break;
        latitude = clamp(latitude + middle.north / middle.magnitude * step * direction * 180 / Math.PI, -89.8, 89.8);
        longitude = wrapLongitude(longitude + middle.east / middle.magnitude * step * direction /
            Math.max(0.035, Math.cos(middleLatitude * Math.PI / 180)) * 180 / Math.PI);
        points.push({ latitude, longitude, magnitude: middle.magnitude });
    }
    return points;
}
function drawVectorOverlay(context, vectorGrid, palette, savedSettings) {
    const settings = { ...VECTOR_DISPLAY_DEFAULTS, ...(savedSettings || {}) };
    let maximumMagnitude = 0;
    const stride = Math.max(1, Math.floor(vectorGrid.w * vectorGrid.h / 12000));
    for (let index = 0; index < vectorGrid.w * vectorGrid.h; index += stride) {
        const offset = index * 3;
        maximumMagnitude = Math.max(maximumMagnitude, Math.hypot(
            vectorGrid.vectors[offset], vectorGrid.vectors[offset + 1], vectorGrid.vectors[offset + 2]
        ));
    }
    maximumMagnitude = Math.max(maximumMagnitude, 1e-8);
    const colorFor = magnitude => settings.colorMode === "uniform"
        ? "rgba(244,250,255,.9)"
        : "rgb(" + interpolatePalette(palette, clamp(magnitude / maximumMagnitude, 0, 1)).join(",") + ")";
    const drawArrows = () => {
        const spacingX = settings.arrowSpacingDeg / 360 * MAP_WIDTH;
        const spacingY = settings.arrowSpacingDeg / 180 * MAP_HEIGHT;
        for (let py = Math.max(18, spacingY * 0.5); py < MAP_HEIGHT - 18; py += spacingY) {
            const latitude = 90 - py / MAP_HEIGHT * 180;
            for (let px = spacingX * 0.5; px < MAP_WIDTH; px += spacingX) {
                const longitude = px / MAP_WIDTH * 360 - 180;
                const tangent = vectorTangent(vectorGrid, latitude, longitude);
                if (tangent.magnitude < 1e-8) continue;
                const ratio = clamp(tangent.magnitude / maximumMagnitude, 0, 1);
                const length = Math.max(3, Math.min(44,
                    spacingX * (0.22 + 0.68 * Math.sqrt(ratio)) * settings.arrowScale));
                const dx = tangent.east / tangent.magnitude * length;
                const dy = -tangent.north / tangent.magnitude * length;
                const endX = px + dx, endY = py + dy;
                const angle = Math.atan2(dy, dx), head = Math.min(5.5, Math.max(2.5, length * 0.25));
                context.strokeStyle = colorFor(tangent.magnitude);
                context.fillStyle = context.strokeStyle;
                context.lineWidth = settings.lineWidth;
                context.beginPath();
                context.moveTo(px - dx * 0.2, py - dy * 0.2);
                context.lineTo(endX, endY);
                context.stroke();
                context.beginPath();
                context.moveTo(endX, endY);
                context.lineTo(endX - Math.cos(angle - 0.55) * head, endY - Math.sin(angle - 0.55) * head);
                context.lineTo(endX - Math.cos(angle + 0.55) * head, endY - Math.sin(angle + 0.55) * head);
                context.closePath();
                context.fill();
            }
        }
    };
    const drawStreamlines = () => {
        const goldenAngle = Math.PI * (3 - Math.sqrt(5));
        context.lineWidth = settings.lineWidth;
        context.lineCap = "round";
        context.lineJoin = "round";
        for (let index = 0; index < settings.streamlineCount; index++) {
            const z = 1 - 2 * (index + 0.5) / settings.streamlineCount;
            const latitude = Math.asin(clamp(z, -1, 1)) * 180 / Math.PI;
            const longitude = wrapLongitude(index * goldenAngle * 180 / Math.PI);
            const backward = traceStreamline(vectorGrid, latitude, longitude, -1, settings).reverse();
            const forward = traceStreamline(vectorGrid, latitude, longitude, 1, settings).slice(1);
            const points = backward.concat(forward);
            for (let pointIndex = 1; pointIndex < points.length; pointIndex++) {
                const previous = points[pointIndex - 1], current = points[pointIndex];
                const startX = (previous.longitude + 180) / 360 * MAP_WIDTH;
                const endX = (current.longitude + 180) / 360 * MAP_WIDTH;
                if (Math.abs(endX - startX) > MAP_WIDTH * 0.5) continue;
                context.strokeStyle = colorFor((previous.magnitude + current.magnitude) * 0.5);
                context.beginPath();
                context.moveTo(startX, (90 - previous.latitude) / 180 * MAP_HEIGHT);
                context.lineTo(endX, (90 - current.latitude) / 180 * MAP_HEIGHT);
                context.stroke();
            }
        }
    };
    context.save();
    if (settings.mode === "arrows" || settings.mode === "both") drawArrows();
    if (settings.mode === "streamlines" || settings.mode === "both") drawStreamlines();
    context.restore();
}

function vectorMagnitudeGrid(vector) {
    const grid = makeEmptyGrid(vector);
    for (let index = 0; index < grid.values.length; index++) {
        const offset = index * 3;
        grid.values[index] = Math.hypot(vector.vectors[offset], vector.vectors[offset + 1], vector.vectors[offset + 2]);
    }
    return grid;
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
    if (vectorGrid) drawVectorOverlay(context, vectorGrid, palette, vectorDisplay);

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
    const finalPixels = context.getImageData(0, 0, MAP_WIDTH, MAP_HEIGHT).data;
    return { pixels: new Uint8Array(finalPixels), width: MAP_WIDTH, height: MAP_HEIGHT, legend, layer: "magical-resource" };
}
function fieldNote(field, biologicalStats = null) {
    const settings = field.parameters;
    if (field.outputKind === "vector" && field.type === "ambient") {
        return "Surface gradient of the ambient fractal field. Arrows point toward increasing scalar values; their length indicates gradient strength.";
    }
    if (field.outputKind === "vector" && field.type === "biological") {
        return "Surface gradient of ecosystem biomass. Arrows point toward increasing forest and marine ecosystem concentration.";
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
        const grid = definition ? data.fieldGrids[id] : vectorMagnitudeGrid(vector);
        const palette = definition ? getMagicalFieldPalette(definition) : COMBINED_PALETTE;
        const title = definition ? definition.name + " · vector" : "Combined magical vector field";
        const note = (definition ? fieldNote(definition, data.fieldComponents[id]) + " " : "") +
            "Arrows show the projected vector direction. Arrow length indicates relative strength.";
        return paintGrid(result, grid, palette, title, note, 0.005, vector, false, config.vectorDisplay);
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
                "Combined circulation velocity multiplied by combined magical-field concentration.", 0.005, diagnostic.flux, false, config.vectorDisplay);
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