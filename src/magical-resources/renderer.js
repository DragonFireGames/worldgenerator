import { paintFinished } from "../../vendor/world-orogen/full/v2/js/evolution/finish-view.js";

import { heightLutOf } from "../../vendor/world-orogen/full/v2/js/evolution/looks.js";

import { washGround, inkWash } from "../../vendor/world-orogen/full/v2/js/evolution/geology-view.js";

import { DEPOSITS, DEPOSIT_INDEX } from "../../vendor/world-orogen/full/v2/js/geology/deposits.js";

import { BIO_COMPONENTS, COMBINED_PALETTE, MATERIAL_CATEGORIES, clamp, escapeHtml, normalizePalette } from "./model.js";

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