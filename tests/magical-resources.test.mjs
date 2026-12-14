import test from "node:test";
import assert from "node:assert/strict";

import {
    createDefaultMagicalConfiguration,
    normalizeMagicalConfiguration
} from "../src/magical-resources/model.js";
import {
    magicalFieldFalloff,
    makeEmptyGrid
} from "../src/magical-resources/engine.js";
import { getMagicalFieldPalette } from "../src/magical-resources/model.js";

test("magical configuration starts with no sources and a versioned source schema", () => {
    const configuration = createDefaultMagicalConfiguration();

    assert.equal(configuration.schemaVersion, 5);
    assert.deepEqual(configuration.sources, []);
    assert.deepEqual(configuration.materials, []);
    assert.equal(configuration.selectedView, "field:combined");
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

test("magical field palettes fall back to their generator's own colors", () => {
    assert.deepEqual(
        getMagicalFieldPalette({ type: "biological" }),
        [[32, 109, 67], [103, 205, 130]]
    );
});
