import { DEPOSITS, DEPOSIT_INDEX } from "../../vendor/world-orogen/full/v2/js/geology/deposits.js";

export const FIELD_TYPE_INFO = Object.freeze({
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
        description: "Planetary zonal jets, regional convective cells and vortices, and local turbulence independent of terrain.",
        color: [65, 190, 181]
    },
    derived: {
        name: "Derived field",
        description: "A field calculated by applying a mathematical operation to one or more existing fields.",
        color: [190, 145, 220]
    }
});
export const FIELD_TYPE_LIST = Object.freeze(Object.keys(FIELD_TYPE_INFO));

export const MAGICAL_DERIVED_OPERATIONS = Object.freeze({
    gradient: { name: "Gradient", inputKinds: ["scalar"], outputKind: "vector", description: "Points toward the fastest local increase in the input scalar field." },
    perpendicularGradient: { name: "Perpendicular gradient", inputKinds: ["scalar"], outputKind: "vector", description: "Rotates the scalar gradient by 90° in the local tangent plane." },
    laplacian: { name: "Laplacian", inputKinds: ["scalar"], outputKind: "scalar", description: "Measures local curvature and imbalance in a scalar field." },
    magnitude: { name: "Magnitude", inputKinds: ["vector"], outputKind: "scalar", description: "Calculates vector strength at every point." },
    divergence: { name: "Divergence", inputKinds: ["vector"], outputKind: "scalar", description: "Measures local net outward flow per unit surface area." },
    surfaceCurl: { name: "Surface curl", inputKinds: ["vector"], outputKind: "scalar", description: "Measures signed rotation around the planetary surface normal." },
    rotatePerpendicular: { name: "Perpendicular vector", inputKinds: ["vector"], outputKind: "vector", description: "Rotates a tangent vector by 90° in the local tangent plane." },
    flux: { name: "Flux density", inputKinds: ["vector", "scalar"], outputKind: "vector", description: "Multiplies a vector flow by a scalar concentration." },
    dotProduct: { name: "Dot product", inputKinds: ["vector", "vector"], outputKind: "scalar", description: "Measures the signed alignment of two vector fields at each point." }
});

export const MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND = Object.freeze({
    scalar: Object.freeze([
        ["ambient", "Ambient fractal field"],
        ["biological", "Ecosystem biomass"],
        ["magnetic", "Magnetic field strength"],
        ["nodes", "Aura potential strength"],
        ["circulation", "Circulation magnitude"]
    ]),
    vector: Object.freeze([
        ["ambient", "Fractal gradient"],
        ["biological", "Biomass gradient"],
        ["magnetic", "Planetary magnetic field"],
        ["nodes", "Aura force field"],
        ["circulation", "Magical circulation"]
    ])
});

export const FIELD_DEFAULTS = Object.freeze({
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
    circulation: [[25, 105, 129], [93, 220, 197]],
    derived: [[79, 106, 180], [179, 126, 220]]
});
export const COMBINED_PALETTE = [[92, 99, 179], [195, 130, 227]];
export const VECTOR_DISPLAY_DEFAULTS = Object.freeze({
    mode: "vectors",
    lineSpacingDeg: 2
});
export function getSphericalVectorLineCount(spacingDegrees = VECTOR_DISPLAY_DEFAULTS.lineSpacingDeg) {
    const spacing = Math.max(1.8, Math.min(6, Number(spacingDegrees) || VECTOR_DISPLAY_DEFAULTS.lineSpacingDeg));
    const spacingRadians = spacing * Math.PI / 180;
    return Math.ceil(4 * Math.PI / (spacingRadians * spacingRadians));
}
export function createSphericalVectorSeeds(count) {
    const seedCount = Math.max(1, Math.floor(Number(count) || 1));
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const seeds = new Array(seedCount);
    for (let index = 0; index < seedCount; index++) {
        const z = 1 - 2 * (index + 0.5) / seedCount;
        const latitude = Math.asin(Math.max(-1, Math.min(1, z))) * 180 / Math.PI;
        const longitude = ((index * goldenAngle * 180 / Math.PI + 180) % 360 + 360) % 360 - 180;
        seeds[index] = { latitude, longitude };
    }
    return seeds;
}
function normalizeVectorDisplay(saved) {
    const value = saved && typeof saved === "object" ? saved : {};
    const legacySpacing = {
        sparse: 5,
        balanced: 2.5,
        dense: 2
    };
    return {
        mode: ["vectors", "streamlines"].includes(value.mode) ? value.mode : VECTOR_DISPLAY_DEFAULTS.mode,
        lineSpacingDeg: numberValue(
            value.lineSpacingDeg,
            legacySpacing[value.density] || VECTOR_DISPLAY_DEFAULTS.lineSpacingDeg,
            1.8,
            6
        )
    };
}
export const MATERIAL_CATEGORIES = Object.freeze([
    ["metal", "Magical metal"],
    ["crystal", "Crystal"],
    ["gem", "Gemstone"],
    ["salt", "Salt or evaporite"],
    ["organic", "Biogenic material"],
    ["other", "Other material"]
]);
export const DEPOSIT_HOSTS = Object.freeze(DEPOSITS.map(item => ({
    id: item.id,
    name: item.name,
    group: item.group
})));
export const BIOME_FOREST_FALLBACK = Object.freeze([
    0, 0, 0, 0.08, 0.72, 0.8, 0.88, 0.93, 1, 0.72, 0.28, 0.22, 0.45, 0.05, 0.02, 0, 0
]);
export const BIO_COMPONENTS = Object.freeze([
    ["forest", "Forest canopy"],
    ["coralReef", "Coral reef"],
    ["kelpForest", "Kelp forest"],
    ["seagrass", "Seagrass beds"],
    ["productiveWater", "Productive upwelling waters"]
]);

export function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}
export function smooth(start, end, value) {
    const t = clamp((value - start) / (end - start), 0, 1);
    return t * t * (3 - 2 * t);
}
export function numberValue(value, fallback, min, max) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
}
export function hashSeed(value) {
    let hash = 2166136261;
    for (const character of String(value)) {
        hash ^= character.charCodeAt(0);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}
export function makeRandom(seed) {
    let state = hashSeed(seed) || 1;
    return () => {
        state += 0x6D2B79F5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}
export function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}
function normalizedRgb(value, fallback) {
    return Array.isArray(value) && value.length === 3
        ? value.map(channel => Math.round(numberValue(channel, 0, 0, 255)))
        : [...fallback];
}
export function normalizePalette(value, fallback) {
    if (!Array.isArray(value) || !value.length) return fallback.map(color => [...color]);
    return value.slice(0, 5).map(color => normalizedRgb(color, fallback[0]));
}

export function getMagicalFieldPalette(field) {
    const fallback = DEFAULT_PALETTES[field?.type] || COMBINED_PALETTE;
    return normalizePalette(field?.palette, fallback);
}

export function interpolateMagicalPalette(colors, value) {
    const palette = normalizePalette(colors, COMBINED_PALETTE);
    if (palette.length === 1) return [...palette[0]];
    const position = clamp(value, 0, 1) * (palette.length - 1);
    const start = Math.min(palette.length - 2, Math.floor(position));
    const amount = position - start;
    return [0, 1, 2].map(channel =>
        Math.round(palette[start][channel] * (1 - amount) + palette[start + 1][channel] * amount)
    );
}

export function sampleSignedMagicalFieldPalette(field, value, maximumMagnitude) {
    const normalized = maximumMagnitude > 0
        ? 0.5 + 0.5 * clamp(value / maximumMagnitude, -1, 1)
        : 0.5;
    return interpolateMagicalPalette(getMagicalFieldPalette(field), normalized);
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
        output.count = Math.round(numberValue(value.count, defaults.count, 1, 10000));
        output.coreRadiusDeg = numberValue(value.coreRadiusDeg ?? value.radiusDeg, defaults.coreRadiusDeg, 0.25, 20);
        output.clustering = numberValue(value.clustering, defaults.clustering, 0, 1);
        output.clusterCount = Math.round(numberValue(value.clusterCount, defaults.clusterCount, 1, 512));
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
function createFieldDefinition(type, name, id = null, planet = null, outputKind = "scalar") {
    if (!FIELD_TYPE_LIST.includes(type)) throw new Error("Unknown magical field source: " + type);
    return {
        id: id || type + "-" + makeRandom(type + ":" + Date.now())().toString(36).slice(2, 10),
        name: String(name || FIELD_TYPE_INFO[type].name).trim().slice(0, 60),
        type,
        outputKind: outputKind === "vector" ? "vector" : "scalar",
        enabled: true,
        seed: "",
        parameters: normalizeFieldSettings(type, null, planet),
        palette: normalizePalette(DEFAULT_PALETTES[type], DEFAULT_PALETTES[type]),
        ...(type === "derived" ? { operation: "gradient", inputFieldId: "", secondaryInputFieldId: "", parameters: { multiplier: 1, normalize: false } } : {})
    };
}
function normalizeFieldDefinition(saved, index, planet, defaultOutputKind = "scalar") {
    const item = saved && typeof saved === "object" ? saved : {};
    const type = FIELD_TYPE_LIST.includes(item.type) ? item.type :
        FIELD_TYPE_LIST.includes(item.generator) ? item.generator :
        FIELD_TYPE_LIST.includes(item.id) ? item.id : "ambient";
    const defaults = createFieldDefinition(type, FIELD_TYPE_INFO[type].name, type + "-field-" + (index + 1), planet, defaultOutputKind);
    const rawParameters = item.parameters && typeof item.parameters === "object" ? item.parameters :
        item.settings && typeof item.settings === "object" ? item.settings : item;
    return {
        id: String(item.id || defaults.id).trim().slice(0, 100) || defaults.id,
        name: String(item.name || defaults.name).trim().slice(0, 60) || defaults.name,
        type,
        outputKind: type === "derived"
            ? (MAGICAL_DERIVED_OPERATIONS[item.operation]?.outputKind || defaultOutputKind)
            : (item.outputKind === "vector" || item.outputKind === "scalar" ? item.outputKind : defaultOutputKind),
        ...(type === "derived" ? {
            operation: MAGICAL_DERIVED_OPERATIONS[item.operation] ? item.operation : "gradient",
            inputFieldId: String(item.inputFieldId || ""),
            secondaryInputFieldId: String(item.secondaryInputFieldId || "")
        } : {}),
        enabled: item.enabled !== false,
        seed: String(item.seed ?? "").slice(0, 80),
        parameters: type === "derived" ? {
            multiplier: numberValue(rawParameters.multiplier, 1, -10, 10),
            normalize: rawParameters.normalize === true
        } : normalizeFieldSettings(type, rawParameters, planet),
        palette: normalizePalette(item.palette || item.colors || item.colorStops, DEFAULT_PALETTES[type])
    };
}
function normalizeMaterial(material, fields) {
    const item = material && typeof material === "object" ? material : {};
    const legacyInputs = Array.isArray(item.fieldInputs) ? item.fieldInputs : [];
    const requestedIds = Array.isArray(item.sourceIds) ? item.sourceIds :
        Array.isArray(item.fieldIds) ? item.fieldIds : legacyInputs;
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
        sourceIds: fieldIds,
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
        schemaVersion: 9,
        resolution: "standard",
        vectorDisplay: { ...VECTOR_DISPLAY_DEFAULTS },
        combineMode: "additive",
        sources: [],
        materials: [],
        selectedView: "field:combined"
    };
}
export function normalizeMagicalConfiguration(saved, planet) {
    const base = createDefaultMagicalConfiguration(planet);
    const item = saved && typeof saved === "object" ? saved : {};
    const savedView = String(item.selectedView || base.selectedView);
    let sources = [];
    const savedSources = Array.isArray(item.sources) ? item.sources : Array.isArray(item.fields) ? item.fields : null;
    const defaultOutputKindFor = field => {
        if (field?.outputKind === "vector" || field?.outputKind === "scalar") return field.outputKind;
        const id = String(field?.id || "");
        if (savedView === "vector:" + id) return "vector";
        if (savedView === "vector:combined" && ["magnetic", "nodes", "circulation"].includes(field?.type || field?.generator || id)) return "vector";
        return "scalar";
    };
    if (savedSources) {
        sources = savedSources.map((field, index) =>
            normalizeFieldDefinition(field, index, planet, defaultOutputKindFor(field))
        );
    } else if (item.fields && typeof item.fields === "object") {
        for (const type of FIELD_TYPE_LIST) {
            const legacy = item.fields[type];
            if (!legacy || legacy.enabled !== true) continue;
            const migrated = {
                id: "migrated-" + type,
                name: FIELD_TYPE_INFO[type].name,
                type,
                enabled: true,
                parameters: legacy,
                palette: DEFAULT_PALETTES[type]
            };
            sources.push(normalizeFieldDefinition(migrated, sources.length, planet, defaultOutputKindFor(migrated)));
        }
    }
    const usedIds = new Set();
    sources = sources.map((field, index) => {
        let id = field.id;
        while (usedIds.has(id)) id = field.id + "-" + (index + 1);
        usedIds.add(id);
        return { ...field, id };
    });
    const fallbackField = sources.find(field => field.enabled);
    const defaultFieldView = fallbackField
        ? (fallbackField.outputKind === "vector" ? "vector:" : "field:") + fallbackField.id
        : "field:combined";
    const materials = Array.isArray(item.materials)
        ? item.materials.map(material => normalizeMaterial(material, sources)).filter(material => material.id && material.name)
        : [];
    let selectedView = savedView;
    if (selectedView === "field:ambient" || selectedView === "field:biological" ||
        selectedView === "field:magnetic" || selectedView === "field:nodes" || selectedView === "field:circulation") {
        const type = selectedView.slice(6);
        const selectedField = sources.find(field => field.type === type && field.enabled);
        selectedView = selectedField ? (selectedField.outputKind === "vector" ? "vector:" : "field:") + selectedField.id : defaultFieldView;
    }
    if (selectedView.startsWith("material:")) {
        if (!materials.some(material => "material:" + material.id === selectedView)) selectedView = defaultFieldView;
    } else if (selectedView.startsWith("field:")) {
        const id = selectedView.slice(6);
        if (id === "combined") {
            if (!sources.some(field => field.enabled && field.outputKind === "scalar")) selectedView = defaultFieldView;
        } else if (!sources.some(field => field.id === id && field.enabled && field.outputKind === "scalar")) {
            const selectedField = sources.find(field => field.id === id && field.enabled);
            selectedView = selectedField?.outputKind === "vector" ? "vector:" + id : defaultFieldView;
        }
    } else if (selectedView.startsWith("vector:")) {
        const id = selectedView.slice(7);
        if (id === "combined") {
            if (!sources.some(field => field.enabled && field.outputKind === "vector")) selectedView = defaultFieldView;
        } else if (!sources.some(field => field.id === id && field.enabled && field.outputKind === "vector")) {
            selectedView = defaultFieldView;
        }
    } else if (selectedView.startsWith("derived:")) {
        const hasTransportInputs = sources.some(field => field.enabled && field.outputKind === "vector" && field.type === "circulation") &&
            sources.some(field => field.enabled && field.outputKind === "scalar");
        if (!["flux", "divergence", "vorticity"].includes(selectedView.slice(8)) || !hasTransportInputs) selectedView = defaultFieldView;
    } else if (selectedView.startsWith("component:")) {
        const [, id, component] = selectedView.split(":");
        if (!sources.some(field => field.id === id && field.enabled && field.type === "biological") ||
            !BIO_COMPONENTS.some(([key]) => key === component)) selectedView = defaultFieldView;
    } else selectedView = defaultFieldView;
    return {
        schemaVersion: 8,
        resolution: ["preview", "standard", "high"].includes(item.resolution) ? item.resolution : "standard",
        vectorDisplay: normalizeVectorDisplay(item.vectorDisplay),
        combineMode: ["maximum", "additive", "intersection"].includes(item.combineMode) ? item.combineMode : "additive",
        sources,
        materials,
        selectedView
    };
}

export const MAGICAL_FIELD_DEFINITIONS = FIELD_TYPE_INFO;
export const MAGICAL_FIELD_DEFAULTS = FIELD_DEFAULTS;
export const MAGICAL_FIELD_TYPES = Object.freeze(FIELD_TYPE_LIST.filter(id => id !== "derived").map(id => [id, FIELD_TYPE_INFO[id].name]));
export const MAGICAL_MATERIAL_CATEGORIES = MATERIAL_CATEGORIES;
export const MAGICAL_DEPOSIT_HOSTS = DEPOSIT_HOSTS;
export const MAGICAL_BIO_COMPONENTS = BIO_COMPONENTS;
export { createFieldDefinition as createMagicalField };
