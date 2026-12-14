import { paintFinished } from "../vendor/world-orogen/full/v2/js/evolution/finish-view.js";
import { heightLutOf } from "../vendor/world-orogen/full/v2/js/evolution/looks.js";
import { washGround, inkWash } from "../vendor/world-orogen/full/v2/js/evolution/geology-view.js";
import { DEPOSITS, DEPOSIT_INDEX, METALS } from "../vendor/world-orogen/full/v2/js/geology/deposits.js";
import { GEOLOGY } from "../vendor/world-orogen/full/v2/js/geology/geology-config.js";

const MAP_WIDTH = 2048;
const MAP_HEIGHT = 1024;

const DEPOSIT_GROUP_LABELS = {
    metal: "Ore deposits",
    fuel: "Fuels",
    mineral: "Industrial minerals",
    stone: "Tool stones",
    gem: "Gemstones",
    building: "Building materials"
};

export const RESOURCE_SOURCES = [
    ...DEPOSITS.map(item => ({
        key: "deposit:" + item.id,
        pick: item.id,
        label: item.name,
        description: item.words,
        group: item.group,
        groupLabel: DEPOSIT_GROUP_LABELS[item.group] || "Other deposits",
        rgb: item.rgb
    })),
    ...METALS.map(item => ({
        key: "metal:" + item.id,
        pick: "m." + item.id,
        label: item.name,
        description: item.words,
        group: item.group === "fuel" ? "fuel" : "metal",
        groupLabel: item.group === "fuel" ? "Fuels" : "Commodities",
        rgb: item.rgb
    }))
];

const SOURCE_BY_KEY = new Map(RESOURCE_SOURCES.map(source => [source.key, source]));

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

function sourceRow(sourceKey) {
    if (sourceKey.startsWith("deposit:")) {
        const id = sourceKey.slice("deposit:".length);
        return DEPOSIT_INDEX[id];
    }
    if (sourceKey.startsWith("metal:")) {
        const index = METALS.findIndex(item => item.id === sourceKey.slice("metal:".length));
        return index < 0 ? -1 : DEPOSITS.length + index;
    }
    return -1;
}

function sampleField(grid, latitude, longitude) {
    const x = (longitude + 180) / grid.step - 0.5;
    const y = Math.max(0, Math.min(grid.h - 1, (90 - latitude) / grid.step - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const xa = ((x0 % grid.w) + grid.w) % grid.w, xb = (xa + 1) % grid.w;
    const ya = Math.max(0, Math.min(grid.h - 1, y0)), yb = Math.max(0, Math.min(grid.h - 1, y0 + 1));
    const a = grid.values[ya * grid.w + xa], b = grid.values[ya * grid.w + xb];
    const c = grid.values[yb * grid.w + xa], d = grid.values[yb * grid.w + xb];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

function makeResourceGrid(finished, definition) {
    const deposits = finished?.raster?.geology?.deposits;
    if (!deposits?.data || !deposits.cells?.length) {
        throw new Error("The finished planet does not contain geological deposit data. Refinish the planet with current geology enabled.");
    }
    if (!Array.isArray(definition.sources) || !definition.sources.length) {
        throw new Error("This custom resource has no geological source models.");
    }

    const rows = definition.sources.map(source => {
        const row = sourceRow(source.key);
        if (!Number.isInteger(row) || row < 0) throw new Error("A source model in this custom resource is no longer available: " + source.key);
        const weight = Number(source.weight ?? 1);
        if (!Number.isFinite(weight) || weight <= 0 || weight > 2) {
            throw new Error("Resource source weights must be greater than zero and no greater than 2.");
        }
        return { row, weight };
    });

    const values = new Float32Array(deposits.w * deposits.h);
    const cellCount = deposits.cells.length;
    for (let index = 0; index < cellCount; index++) {
        let total = 0, totalWeight = 0, strongest = 0;
        for (const source of rows) {
            const value = deposits.data[source.row * cellCount + index] / 255;
            const weighted = value * source.weight;
            total += weighted;
            totalWeight += source.weight;
            if (weighted > strongest) strongest = weighted;
        }
        let value;
        if (definition.combineMode === "weighted-sum") value = Math.min(1, total);
        else if (definition.combineMode === "weighted-average") value = total / Math.max(1e-9, totalWeight);
        else value = Math.min(1, strongest);
        values[deposits.cells[index]] = Math.max(0, Math.min(1, value));
    }

    const offshore = definition.sources.some(source =>
        source.key === "deposit:oil" ||
        source.key === "deposit:gas" ||
        source.key === "metal:oilGas"
    );
    return { w: deposits.w, h: deposits.h, step: deposits.step, values, offshore };
}

export async function paintCustomResource(result, definition) {
    const finished = result?.finished;
    if (!finished?.raster || !finished?.climate) {
        throw new Error("The finished planet surface is unavailable for resource rendering.");
    }

    const grid = makeResourceGrid(finished, definition);
    const rgb = Array.isArray(definition.rgb) && definition.rgb.length === 3
        ? definition.rgb.map(value => Math.max(0, Math.min(255, Math.round(Number(value) || 0))))
        : [190, 150, 90];
    const [minimumGrade] = GEOLOGY.deposits.grades;
    const wash = {};
    const colorAt = (out, offset, x, y, wet, kk, k3, value, lake) => {
        washGround(out, offset, wet, kk, lake);
        if (wet && !grid.offshore) return;
        const strength = sampleField(grid, 90 - (y + 0.5) / (MAP_HEIGHT / 2) * 180, (x + 0.5) / MAP_WIDTH * 360 - 180);
        if (strength < minimumGrade) return;
        inkWash(out, offset, rgb, strength, wet, kk, wash);
    };

    const canvas = document.createElement("canvas");
    canvas.width = MAP_WIDTH;
    canvas.height = MAP_HEIGHT;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Could not create the custom resource map canvas.");
    const image = context.createImageData(MAP_WIDTH, MAP_HEIGHT);
    const texture = { canvas, ctx: context, width: MAP_WIDTH, height: MAP_HEIGHT, image };
    paintFinished(finished.raster, texture, heightLutOf("natural"), {
        lakes: true, shaded: true, exaggeration: 20, colorAt, keep: false
    });
    context.putImageData(image, 0, 0);

    const sourceNames = definition.sources.map(source => SOURCE_BY_KEY.get(source.key)?.label || source.key);
    const name = escapeHtml(definition.name || "Custom resource");
    const details = sourceNames.map(escapeHtml).join(" · ");
    const mode = definition.combineMode === "weighted-sum"
        ? "Weighted sum"
        : definition.combineMode === "weighted-average" ? "Weighted average" : "Strongest source";
    const legend = '<div class="evo-legend-head">' + name + '</div>' +
        '<div class="evo-legend-note">Custom distribution · ' + mode + ' of ' + details +
        '. It combines modeled geological outputs; it does not represent independently simulated reserves.</div>';

    return { pixels: new Uint8Array(image.data), width: MAP_WIDTH, height: MAP_HEIGHT, legend, layer: "custom-resource" };
}
