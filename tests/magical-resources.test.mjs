import test from "node:test";
import assert from "node:assert/strict";

import {
    createDefaultMagicalConfiguration,
    getMagicalFieldPalette,
    sampleSignedMagicalFieldPalette,
    MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND,
    MAGICAL_DERIVED_OPERATIONS,
    normalizeMagicalConfiguration,
    createSphericalVectorSeeds,
    getSphericalVectorLineCount
} from "../src/magical-resources/model.js";
import {
    deriveScalarGradient,
    dotProductVectorGrids,
    balanceAuraMonopoleKinds,
    generateAuraNodes,
    magicalFieldFalloff,
    makeEmptyGrid
} from "../src/magical-resources/engine.js";

test("magical configuration starts with no sources and a versioned source schema", () => {
    const configuration = createDefaultMagicalConfiguration();

    assert.equal(configuration.schemaVersion, 9);
    assert.deepEqual(configuration.vectorDisplay, { mode: "vectors", lineSpacingDeg: 3 });
    assert.deepEqual(configuration.sources, []);
    assert.deepEqual(configuration.materials, []);
    assert.equal(configuration.selectedView, "field:combined");
});


test("vector display settings migrate to semantic spherical visualization modes", () => {
    const legacy = normalizeMagicalConfiguration({
        schemaVersion: 7,
        vectorDisplay: { mode: "both", colorMode: "uniform", arrowSpacingDeg: 18, streamlineCount: 40 }
    });
    assert.deepEqual(legacy.vectorDisplay, { mode: "vectors", lineSpacingDeg: 2 });

    const current = normalizeMagicalConfiguration({
        schemaVersion: 8,
        vectorDisplay: { mode: "radial", density: "dense" }
    });
    assert.deepEqual(current.vectorDisplay, { mode: "vectors", lineSpacingDeg: 2 });

    const invalid = normalizeMagicalConfiguration({
        vectorDisplay: { mode: "arbitrary", density: "extreme" }
    });
    assert.deepEqual(invalid.vectorDisplay, { mode: "vectors", lineSpacingDeg: 3 });
});



test("vector display defaults to normalized arrows and retains streamline mode", () => {
    const streamlines = normalizeMagicalConfiguration({
        vectorDisplay: { mode: "streamlines", lineSpacingDeg: 3 }
    });
    assert.deepEqual(streamlines.vectorDisplay, { mode: "streamlines", lineSpacingDeg: 3 });

    const invalid = normalizeMagicalConfiguration({
        vectorDisplay: { mode: "field-lines", lineSpacingDeg: 3 }
    });
    assert.equal(invalid.vectorDisplay.mode, "vectors");
});

test("spherical field-line seeds cover both hemispheres uniformly", () => {
    const seeds = createSphericalVectorSeeds(1200);
    const northern = seeds.filter(seed => seed.latitude > 0);
    const southern = seeds.filter(seed => seed.latitude < 0);

    assert.equal(seeds.length, 1200);
    assert.equal(northern.length, 600);
    assert.equal(southern.length, 600);
    assert.ok(seeds.some(seed => seed.latitude > 80));
    assert.ok(seeds.some(seed => seed.latitude < -80));
    assert.ok(seeds.some(seed => Math.abs(seed.latitude) < 1));
    assert.equal(new Set(seeds.map(seed => seed.longitude.toFixed(8)+":"+seed.latitude.toFixed(8))).size, seeds.length);
});

test("field-line angular spacing determines whole-sphere seed count", () => {
    const denseCount = getSphericalVectorLineCount(1.8);
    const defaultCount = getSphericalVectorLineCount(2.5);
    const sparseCount = getSphericalVectorLineCount(6);

    assert.ok(denseCount > defaultCount);
    assert.ok(defaultCount > sparseCount);
    assert.equal(getSphericalVectorLineCount(1), denseCount);
    assert.equal(getSphericalVectorLineCount(10), sparseCount);
});

test("legacy named fields migrate into independent sources and material affinities", () => {
    const configuration = normalizeMagicalConfiguration({
        schemaVersion: 4,
        resolution: "standard",
        fields: [
            {
                id: "forest-aura",
                name: "Forest aura",
                type: "biological",
                enabled: true,
                settings: { intensity: 1.4, forestStrength: 1.8 },
                colors: [[20, 90, 50], [90, 210, 120]]
            },
            {
                id: "tidal-flow",
                name: "Tidal flow",
                type: "circulation",
                enabled: true,
                settings: { rotationalStrength: 1.2 },
                colors: [[20, 80, 150]]
            }
        ],
        materials: [
            {
                id: "living-crystal",
                name: "Living crystal",
                category: "crystal",
                formation: "biological",
                fieldIds: ["forest-aura"],
                rgb: [90, 190, 220]
            }
        ],
        selectedView: "vector:tidal-flow"
    });

    assert.deepEqual(configuration.sources.map(source => source.id), ["forest-aura", "tidal-flow"]);
    assert.equal(configuration.sources[0].name, "Forest aura");
    assert.equal(configuration.sources[0].parameters.forestStrength, 1.8);
    assert.deepEqual(configuration.sources[0].palette, [[20, 90, 50], [90, 210, 120]]);
    assert.deepEqual(configuration.sources[1].palette, [[20, 80, 150]]);
    assert.equal(configuration.materials[0].sourceIds[0], "forest-aura");
    assert.equal(configuration.sources[1].outputKind, "vector");
    assert.equal(configuration.sources[0].outputKind, "scalar");
    assert.equal(configuration.selectedView, "vector:tidal-flow");
});

test("current source schema preserves names, parameters, palettes, and source IDs", () => {
    const configuration = normalizeMagicalConfiguration({
        schemaVersion: 5,
        sources: [
            {
                id: "north-pole",
                name: "North polarity",
                type: "nodes",
                enabled: true,
                parameters: { count: 2400, negativeRatio: 0 },
                palette: [[245, 190, 70]]
            },
            {
                id: "south-pole",
                name: "South polarity",
                type: "nodes",
                enabled: true,
                parameters: { count: 900, negativeRatio: 1 },
                palette: [[90, 110, 230], [170, 180, 255]]
            }
        ],
        materials: [
            {
                id: "aether-ore",
                name: "Aether ore",
                category: "metal",
                formation: "field",
                sourceIds: ["north-pole", "south-pole"],
                rgb: [190, 150, 80]
            }
        ],
        selectedView: "vector:north-pole"
    });

    assert.equal(configuration.sources[0].outputKind, "vector");
    assert.equal(configuration.sources[0].parameters.count, 2400);
    assert.deepEqual(configuration.sources[0].palette, [[245, 190, 70]]);
    assert.deepEqual(configuration.materials[0].sourceIds, ["north-pole", "south-pole"]);
    assert.equal(configuration.selectedView, "vector:north-pole");
});

test("duplicate source IDs are made unique without merging named sources", () => {
    const configuration = normalizeMagicalConfiguration({
        sources: [
            { id: "aura", name: "Aurora", type: "ambient" },
            { id: "aura", name: "Deep aura", type: "ambient" }
        ]
    });

    assert.equal(configuration.sources.length, 2);
    assert.notEqual(configuration.sources[0].id, configuration.sources[1].id);
    assert.deepEqual(configuration.sources.map(source => source.name), ["Aurora", "Deep aura"]);
});

test("aura potential follows softened inverse-square falloff without an outer cutoff", () => {
    const coreRadius = 0.08;

    assert.equal(magicalFieldFalloff(0, coreRadius), 1);
    assert.ok(Math.abs(magicalFieldFalloff(coreRadius, coreRadius) - 0.5) < 1e-12);
    assert.ok(Math.abs(magicalFieldFalloff(2 * coreRadius, coreRadius) - 0.2) < 1e-12);
    assert.ok(magicalFieldFalloff(Math.PI, coreRadius) > 0);
});

test("standard magical field grids use the raised engine resolution", () => {
    const grid = makeEmptyGrid();

    assert.equal(grid.w, 2048);
    assert.equal(grid.h, 1024);
    assert.equal(grid.values.length, 2048 * 1024);
});


test("custom magical field palettes are resolved from the current palette schema", () => {
    const palette = [[12, 34, 56], [120, 140, 160], [220, 210, 200]];

    assert.deepEqual(
        getMagicalFieldPalette({ type: "ambient", palette }),
        palette
    );
});

test("signed magical fields use their configured palette from negative through positive values", () => {
    const field = {
        type: "derived",
        palette: [[10, 30, 90], [120, 130, 140], [230, 80, 40]]
    };

    assert.deepEqual(sampleSignedMagicalFieldPalette(field, -4, 4), [10, 30, 90]);
    assert.deepEqual(sampleSignedMagicalFieldPalette(field, 0, 4), [120, 130, 140]);
    assert.deepEqual(sampleSignedMagicalFieldPalette(field, 4, 4), [230, 80, 40]);
});

test("two-color signed palettes interpolate their neutral color at zero", () => {
    const field = { type: "derived", palette: [[0, 0, 255], [255, 0, 0]] };

    assert.deepEqual(sampleSignedMagicalFieldPalette(field, 0, 1), [128, 0, 128]);
});

test("magical field palettes fall back to their generator's own colors", () => {
    assert.deepEqual(
        getMagicalFieldPalette({ type: "biological" }),
        [[32, 109, 67], [103, 205, 130]]
    );
});


test("magical source model choices are specific to scalar and vector output", () => {
    assert.deepEqual(
        MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND.scalar.map(([id]) => id),
        ["ambient", "biological", "magnetic", "nodes", "circulation"]
    );
    assert.deepEqual(
        MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND.vector.map(([id]) => id),
        ["ambient", "biological", "magnetic", "nodes", "circulation"]
    );
    assert.equal(MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND.scalar.find(([id]) => id === "magnetic")[1], "Magnetic field strength");
    assert.equal(MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND.vector.find(([id]) => id === "magnetic")[1], "Planetary magnetic field");
});

test("explicit source output kinds persist and determine the initial map view", () => {
    const configuration = normalizeMagicalConfiguration({
        schemaVersion: 6,
        sources: [
            { id: "ambient-gradient", name: "Ambient gradient", type: "ambient", outputKind: "vector" },
            { id: "forest-density", name: "Forest density", type: "biological", outputKind: "scalar" }
        ],
        selectedView: "field:missing"
    });

    assert.deepEqual(configuration.sources.map(field => field.outputKind), ["vector", "scalar"]);
    assert.equal(configuration.selectedView, "vector:ambient-gradient");
});

test("derived operation metadata declares compatible inputs and output kinds", () => {
    assert.deepEqual(MAGICAL_DERIVED_OPERATIONS.gradient.inputKinds, ["scalar"]);
    assert.equal(MAGICAL_DERIVED_OPERATIONS.gradient.outputKind, "vector");
    assert.deepEqual(MAGICAL_DERIVED_OPERATIONS.divergence.inputKinds, ["vector"]);
    assert.equal(MAGICAL_DERIVED_OPERATIONS.divergence.outputKind, "scalar");
    assert.deepEqual(MAGICAL_DERIVED_OPERATIONS.flux.inputKinds, ["vector", "scalar"]);
    assert.equal(MAGICAL_DERIVED_OPERATIONS.flux.outputKind, "vector");
    assert.deepEqual(MAGICAL_DERIVED_OPERATIONS.dotProduct.inputKinds, ["vector", "vector"]);
    assert.equal(MAGICAL_DERIVED_OPERATIONS.dotProduct.outputKind, "scalar");
});

test("dot product produces a signed scalar field from two vector fields", () => {
    const first = {
        w: 2, h: 1, step: 180,
        vectors: new Float32Array([1, 2, 3, -1, 0, 2])
    };
    const second = {
        w: 2, h: 1, step: 180,
        vectors: new Float32Array([4, -5, 6, 2, 1, -1])
    };
    const result = dotProductVectorGrids(first, second);

    assert.deepEqual(Array.from(result.values), [12, -4]);
    assert.throws(
        () => dotProductVectorGrids(first, { ...second, step: 90 }),
        /identical dimensions and spacing/
    );
});

test("derived source definitions preserve operation inputs and derive output kind", () => {
    const configuration = normalizeMagicalConfiguration({
        schemaVersion: 7,
        sources: [
            { id: "potential", name: "Potential", type: "ambient", outputKind: "scalar" },
            {
                id: "potential-gradient", name: "Potential gradient", type: "derived",
                operation: "gradient", inputFieldId: "potential", outputKind: "scalar",
                parameters: { multiplier: 2.5, normalize: true }
            }
        ],
        selectedView: "vector:potential-gradient"
    });
    const derived = configuration.sources[1];
    assert.equal(derived.type, "derived");
    assert.equal(derived.outputKind, "vector");
    assert.equal(derived.inputFieldId, "potential");
    assert.equal(derived.operation, "gradient");
    assert.equal(derived.parameters.multiplier, 2.5);
    assert.equal(derived.parameters.normalize, true);
    assert.equal(configuration.selectedView, "vector:potential-gradient");
});

test("scalar surface gradients become tangent vector fields", async () => {
    const grid = {
        w: 8,
        h: 4,
        step: 45,
        values: new Float32Array(8 * 4)
    };
    for (let y = 0; y < grid.h; y++) {
        for (let x = 0; x < grid.w; x++) {
            const longitude = (-180 + (x + 0.5) * grid.step) * Math.PI / 180;
            grid.values[y * grid.w + x] = Math.sin(longitude);
        }
    }

    const vectors = await deriveScalarGradient(grid);
    const x = 3, y = 1;
    const longitude = (-180 + (x + 0.5) * grid.step) * Math.PI / 180;
    const offset = (y * grid.w + x) * 3;
    const eastward = -Math.sin(longitude) * vectors.vectors[offset] +
        Math.cos(longitude) * vectors.vectors[offset + 1];

    assert.equal(vectors.w, grid.w);
    assert.equal(vectors.h, grid.h);
    assert.ok(eastward > 0, "gradient should point toward increasing scalar values");
});

test("aura monopole systems are balanced while dipole systems remain paired", () => {
    const allMonopoles = balanceAuraMonopoleKinds([false, false, false, false, false]);
    assert.equal(allMonopoles.filter(isDipole => !isDipole).length, 4);
    const monopoleCount = allMonopoles.filter(isDipole => !isDipole).length;
    assert.equal(monopoleCount % 2, 0);

    const mixed = balanceAuraMonopoleKinds([false, true, false, false, true, false]);
    assert.equal(mixed.filter(isDipole => !isDipole).length, 4);
    assert.equal(mixed.filter(Boolean).length, 2);
});

test("aura node generation assigns polarity to both dipoles and monopoles", async () => {
    const settings = {
        count: 8, clusterCount: 2, clustering: 0.4, intensity: 1,
        strengthVariation: 0, coreRadiusDeg: 3, dipoleRatio: 0.5,
        dipoleSeparationDeg: 7
    };
    const generated = await generateAuraNodes("polarity-regression", settings, {
        w: 8, h: 4, step: 45
    });
    assert.equal(generated.sources.length, 12);
    assert.ok(generated.sources.every(source => Number.isFinite(source.charge)));
    assert.ok(generated.sources.some(source => source.charge > 0));
    assert.ok(generated.sources.some(source => source.charge < 0));
});
