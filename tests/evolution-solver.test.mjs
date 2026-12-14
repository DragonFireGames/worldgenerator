import test from "node:test";
import assert from "node:assert/strict";
import {
  createEvolutionGraph, createEvolutionNode, addEvolutionLocationPin
} from "../src/evolution-graph.js";
import {
  runEvolutionaryReconstruction, EVOLUTION_SIMULATION_MODEL_VERSION, encodePopulation
} from "../src/evolution-solver.js";

function fixture(maxAgeMyr = 100, cellCount = 4) {
  const graph = createEvolutionGraph("solver-test", maxAgeMyr);
  const species = createEvolutionNode(graph, "species", {
    id: "species-a", name: "Test grazer", ageMyr: 0, x: 900,
    taxonomicGroup: "animal",
    phenotype: {
      ecologicalRole: "grazer",
      feeding: "herbivore",
      locomotion: "quadrupedal",
      bodySize: "medium",
      habitat: "terrestrial"
    },
    environmentalPreferences: {
      temperatureC: { min: -20, max: 40 },
      precipitationMmYr: { min: 0, max: 3000 },
      surface: "land"
    }
  });
  const positions = [
    [1, 0, 0], [0.98, 0.2, 0], [-1, 0, 0], [-0.98, -0.2, 0]
  ].slice(0, cellCount);
  const xyz = new Float32Array(positions.flat());
  const offsets = new Uint32Array(cellCount + 1);
  const adjacent = [];
  for (let i = 0; i < cellCount; i++) {
    offsets[i] = adjacent.length;
    if (cellCount === 4) adjacent.push(i % 2 === 0 ? i + 1 : i - 1);
    else adjacent.push((i + 1) % cellCount);
  }
  offsets[cellCount] = adjacent.length;
  const mesh = {
    numCells: cellCount, xyz,
    adjOffset: offsets, adjList: new Uint32Array(adjacent)
  };
  const frame = time => ({
    time,
    temperatureDeciK: new Int16Array(cellCount).fill(2880),
    precipitationMmYr: new Uint16Array(cellCount).fill(900),
    surfaceType: new Uint8Array(cellCount).fill(1),
    elevationMeters: new Int16Array(cellCount).fill(120),
    ruggednessMeters: new Uint16Array(cellCount).fill(80)
  });
  const climate = { frames: [frame(0), frame(maxAgeMyr / 2), frame(maxAgeMyr)] };
  return { graph, species, mesh, climate };
}

test("reconstruction builds ancestral populations, dated snapshots, and a lineage catalog", () => {
  const { graph, mesh, climate } = fixture();
  const result = runEvolutionaryReconstruction(graph, climate, mesh, { seed: "reproducible-test" });
  assert.deepEqual(result.diagnostics.errors, []);
  assert.ok(result.simulation);
  assert.equal(result.simulation.modelVersion, EVOLUTION_SIMULATION_MODEL_VERSION);
  assert.ok(result.simulation.snapshots.length >= climate.frames.length);
  assert.ok(result.simulation.species.some(item => item.id === "species-a" && item.constrained));
  assert.ok(result.simulation.species.some(item => item.id.startsWith("inferred-root-")));
  assert.ok(result.simulation.snapshots.at(-1).lineages.some(item => item.speciesId === "species-a"));
  assert.ok(result.simulation.snapshots.every(item => item.lineages.every(lineage => {
    const field = lineage.cellPopulation;
    return field.encoding === "u16-dense"
      ? field.values.length === mesh.numCells
      : field.encoding === "u16-sparse" &&
        field.indices.length === field.values.length &&
        [...field.indices].every(index => index < mesh.numCells);
  })));
});

test("sparse population encoding retains exact nonzero cell indices and scale", () => {
  const field = encodePopulation(Float32Array.from(
    Array.from({ length: 100 }, (_, index) => [2, 8, 24, 57].includes(index) ? index + 1 : 0)
  ));
  assert.equal(field.cellPopulation.encoding, "u16-sparse");
  assert.deepEqual([...field.cellPopulation.indices], [2, 8, 24, 57]);
  assert.equal(field.population, 3 + 9 + 25 + 58);
  assert.equal(field.occupiedCells, 4);
});
test("hard location pins are represented at their exact time and geographic cell", () => {
  const { graph, mesh, climate } = fixture();
  addEvolutionLocationPin(graph, {
    speciesNodeId: "species-a", ageMyr: 50, lon: 0, lat: 0
  });
  const result = runEvolutionaryReconstruction(graph, climate, mesh, { seed: "pin-test" });
  assert.deepEqual(result.diagnostics.errors, []);
  const snapshot = result.simulation.snapshots.find(item => Math.abs(item.ageMyr - 50) < 1e-6);
  assert.ok(snapshot);
  const lineage = snapshot.lineages.find(item => item.speciesId === "species-a");
  assert.ok(lineage);
  assert.ok(result.simulation.events.some(event => event.type === "hard-occurrence" && event.ageMyr === 50));
});

test("later distant pins report an inferred colonization when modeled dispersal cannot reach them", () => {
  const { graph, mesh, climate } = fixture();
  graph.maxAgeMyr = 100;
  graph.nodes[0].ageMyr = 80;
  addEvolutionLocationPin(graph, {
    speciesNodeId: "species-a", ageMyr: 80, lon: 0, lat: 0
  });
  addEvolutionLocationPin(graph, {
    speciesNodeId: "species-a", ageMyr: 20, lon: 180, lat: 0
  });
  const result = runEvolutionaryReconstruction(graph, climate, mesh, {
    seed: "colonization-warning", planetRadiusKm: 6371
  });
  assert.deepEqual(result.diagnostics.errors, []);
  assert.ok(result.diagnostics.warnings.some(warning =>
    warning.code === "pin-requires-unmodeled-colonization"
  ));
  assert.ok(result.simulation.events.some(event =>
    event.type === "hard-occurrence" && event.inferredColonization === true
  ));
});

test("a pin that contradicts explicit surface constraints is reported, not silently forced", () => {
  const { graph, mesh, climate } = fixture();
  climate.frames.forEach(frame => frame.surfaceType.fill(0));
  addEvolutionLocationPin(graph, {
    speciesNodeId: "species-a", ageMyr: 50, lon: 0, lat: 0
  });
  const result = runEvolutionaryReconstruction(graph, climate, mesh);
  assert.equal(result.simulation, null);
  assert.ok(result.diagnostics.errors.some(error => error.code === "environmental-pin-conflict"));
});

test("isolated populations can branch and mutate as the environment advances", () => {
  const { graph, mesh, climate } = fixture();
  const result = runEvolutionaryReconstruction(graph, climate, mesh, {
    seed: "branch-test", speciationIsolationMyr: 1,
    mutationRatePerMyr: 0.02, geneMutationRatePerMyr: 0.02,
    founderPatches: 3, maxGeneratedBranches: 6
  });
  assert.deepEqual(result.diagnostics.errors, []);
  assert.ok(result.simulation.summary.generatedBranches >= 1);
  assert.ok(result.simulation.events.some(event => event.type === "geographic-speciation"));
  assert.ok(result.simulation.events.some(event =>
    event.type === "phenotypic-variation" || event.type === "genetic-variation" || event.type === "niche-adaptation"
  ));
});

test("mesh fingerprints match the population and Civilization data contract", async () => {
  const { graph, mesh, climate } = fixture();
  const { fingerprintGeologicalMesh } = await import("../src/biosphere-populations.js");
  const result = runEvolutionaryReconstruction(graph, climate, mesh, { seed: "mesh-contract" });
  assert.deepEqual(result.diagnostics.errors, []);
  assert.equal(result.simulation.meshFingerprint, fingerprintGeologicalMesh(mesh));
});

test("snapshots expose explicit regional populations and weighted geographic centroids", () => {
  const { graph, mesh, climate } = fixture();
  const result = runEvolutionaryReconstruction(graph, climate, mesh, { seed: "regional-populations" });
  assert.deepEqual(result.diagnostics.errors, []);
  const lineage = result.simulation.snapshots.at(-1).lineages.find(item => item.speciesId === "species-a");
  assert.ok(Array.isArray(lineage.populations));
  assert.ok(lineage.populations.length > 0);
  assert.ok(lineage.populations.every(population =>
    population.population >= 0 && population.cellCount > 0 &&
    Number.isFinite(population.centroid.lon) && Number.isFinite(population.centroid.lat)
  ));
});

test("a constrained descendant cannot emerge after its explicit ancestor has gone extinct", () => {
  const { graph, species, mesh, climate } = fixture();
  species.ageMyr = 100;
  const extinction = createEvolutionNode(graph, "extinction", {
    id: "ancestor-extinction", ageMyr: 40
  });
  const descendant = createEvolutionNode(graph, "species", {
    id: "descendant-species", name: "Descendant", ageMyr: 10, x: 120,
    taxonomicGroup: "animal"
  });
  graph.edges.push(
    { id: "ancestor-death", from: species.id, to: extinction.id, kind: "ancestry" },
    { id: "after-death-descendant", from: species.id, to: descendant.id, kind: "ancestry" }
  );
  const result = runEvolutionaryReconstruction(graph, climate, mesh);
  assert.equal(result.simulation, null);
  assert.ok(result.diagnostics.errors.some(error =>
    error.code === "descendant-after-explicit-extinction"
  ));
});
test("a divergence cannot change its ancestral major taxonomic group", () => {
  const { graph, mesh, climate } = fixture();
  graph.nodes.find(node => node.id === "species-a").ageMyr = 100;
  const divergence = createEvolutionNode(graph, "divergence", {
    id: "cross-group-divergence", ageMyr: 50
  });
  const plant = createEvolutionNode(graph, "species", {
    id: "plant-descendant", name: "New plant lineage", ageMyr: 0,
    taxonomicGroup: "plant"
  });
  graph.edges.push(
    { id: "ancestor-to-divergence", from: "species-a", to: divergence.id, kind: "ancestry" },
    { id: "divergence-to-plant", from: divergence.id, to: plant.id, kind: "ancestry" }
  );
  const result = runEvolutionaryReconstruction(graph, climate, mesh);
  assert.equal(result.simulation, null);
  assert.ok(result.diagnostics.errors.some(error => error.code === "incompatible-ancestor-group"));
});

test("direct ancestry cannot silently cross major taxonomic groups", () => {
  const { graph, species, mesh, climate } = fixture();
  species.taxonomicGroup = "plant";
  graph.nodes.push({
    ...structuredClone(species),
    id: "animal-descendant",
    name: "Unrelated animal",
    taxonomicGroup: "animal",
    ageMyr: 0
  });
  graph.edges.push({ id: "direct-cross-group", from: species.id, to: "animal-descendant", kind: "ancestry" });
  const result = runEvolutionaryReconstruction(graph, climate, mesh);
  assert.equal(result.simulation, null);
  assert.ok(result.diagnostics.errors.some(error => error.code === "incompatible-direct-ancestry"));
});

test("explicit extinction dates are included in the lineage catalog", () => {
  const { graph, species, mesh, climate } = fixture();
  species.ageMyr = 100;
  const extinction = createEvolutionNode(graph, "extinction", {
    id: "extinction-a", ageMyr: 40
  });
  graph.edges.push({ id: "extinction-edge", from: species.id, to: extinction.id, kind: "ancestry" });
  const template = climate.frames[0];
  climate.frames = Array.from({ length: 6 }, (_, index) => ({
    ...template,
    time: index * 20,
    temperatureDeciK: new Int16Array(template.temperatureDeciK),
    precipitationMmYr: new Uint16Array(template.precipitationMmYr),
    surfaceType: new Uint8Array(template.surfaceType)
  }));
  const result = runEvolutionaryReconstruction(graph, climate, mesh, {
    seed: "extinction-metadata"
  });
  assert.deepEqual(result.diagnostics.errors, []);
  const lineage = result.simulation.species.find(item => item.id === "species-a");
  assert.equal(lineage.extinctionAgeMyr, 40);
});
test("temporal overlaps distinguish shared intervals from non-overlapping lineages", () => {
  const { graph, mesh, climate } = fixture();
  const result = runEvolutionaryReconstruction(graph, climate, mesh, { seed: "overlap-test" });
  assert.deepEqual(result.diagnostics.errors, []);
  assert.ok(Array.isArray(result.simulation.temporalOverlaps));
  assert.ok(result.simulation.temporalOverlaps.every(overlap =>
    overlap.olderBoundaryAgeMyr >= overlap.youngerBoundaryAgeMyr &&
    overlap.overlapDurationMyr >= 0
  ));
});
test("the spatial interaction network includes mutualism as well as trophic links", () => {
  const { graph, mesh, climate } = fixture();
  const plant = createEvolutionNode(graph, "species", {
    id: "plant-a", name: "Rooted producer", ageMyr: 0, x: 1100,
    taxonomicGroup: "plant",
    phenotype: { ecologicalRole: "primary-producer", habitat: "terrestrial" },
    environmentalPreferences: {
      temperatureC: { min: -20, max: 40 },
      precipitationMmYr: { min: 0, max: 3000 },
      surface: "land"
    }
  });
  const fungus = createEvolutionNode(graph, "species", {
    id: "fungus-a", name: "Mycorrhizal partner", ageMyr: 0, x: 1250,
    taxonomicGroup: "fungus",
    phenotype: { ecologicalRole: "mycorrhizal", nutrition: "mutualist", habitat: "soil-litter" },
    environmentalPreferences: {
      temperatureC: { min: -20, max: 40 },
      precipitationMmYr: { min: 0, max: 3000 },
      surface: "land"
    }
  });
  const result = runEvolutionaryReconstruction(graph, climate, mesh, { seed: "food-web-test" });
  assert.deepEqual(result.diagnostics.errors, []);
  const links = result.simulation.snapshots.at(-1).foodWeb;
  assert.ok(links.some(link => link.interaction === "fungal-mutualism" &&
    link.sourceId === "fungus-a" && link.targetId === "plant-a"));
});

test("snapshot storage budgets fail clearly instead of exhausting memory", () => {
  const { graph, mesh, climate } = fixture();
  const result = runEvolutionaryReconstruction(graph, climate, mesh, {
    seed: "snapshot-budget", maxSnapshotBytes: 1
  });
  assert.equal(result.simulation, null);
  assert.ok(result.diagnostics.errors.some(error => error.code === "snapshot-memory-limit"));
});

test("event retention is bounded while total event counts remain complete", () => {
  const { graph, mesh, climate } = fixture();
  const result = runEvolutionaryReconstruction(graph, climate, mesh, {
    seed: "event-budget", maxEvents: 1,
    mutationRatePerMyr: 0.02, geneMutationRatePerMyr: 0.02
  });
  assert.deepEqual(result.diagnostics.errors, []);
  assert.equal(result.simulation.events.length, 1);
  assert.ok(result.simulation.summary.totalEvents > result.simulation.summary.retainedEvents);
  assert.equal(result.simulation.summary.omittedEvents,
    result.simulation.summary.totalEvents - 1);
  assert.ok(Object.values(result.simulation.summary.eventsByType).reduce((sum, count) => sum + count, 0) ===
    result.simulation.summary.totalEvents);
});

test("reconstruction is deterministic for a fixed graph, climate archive, and seed", () => {
  const { graph, mesh, climate } = fixture();
  const first = runEvolutionaryReconstruction(graph, climate, mesh, { seed: "fixed-seed" });
  const second = runEvolutionaryReconstruction(graph, climate, mesh, { seed: "fixed-seed" });
  assert.equal(first.simulation.inputFingerprint, second.simulation.inputFingerprint);
  assert.deepEqual(first.simulation.summary, second.simulation.summary);
  assert.deepEqual(
    first.simulation.events.map(event => [event.type, event.ageMyr, event.lineageId, event.trait, event.to]),
    second.simulation.events.map(event => [event.type, event.ageMyr, event.lineageId, event.trait, event.to])
  );
});
