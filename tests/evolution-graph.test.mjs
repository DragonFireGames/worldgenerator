import test from "node:test";
import assert from "node:assert/strict";
import { hasClimatePreferences, potentialClimateHabitat } from "../src/biosphere-climate.js";
import {
  EVOLUTION_GRAPH_ORIGIN, EVOLUTION_GRAPH_PRESENT,
  createEvolutionGraph, createEvolutionNode, connectEvolutionLineage,
  disconnectEvolutionLineage, insertEvolutionNodeOnEdge, addEvolutionLocationPin,
  removeEvolutionNode, moveEvolutionNodeInTime, moveEvolutionSpeciesInTime, validateEvolutionGraph,
  normalizeEvolutionGraph, EVOLUTION_DOMESTICATION_RESOURCES,
  EVOLUTION_PHENOTYPE_FIELDS, normalizeSpeciesGenes
} from "../src/evolution-graph.js";

function graph(maxAgeMyr = 500) {
  return createEvolutionGraph("planet-a", maxAgeMyr);
}
function node(data, type, ageMyr, x = 230, fields = {}) {
  return createEvolutionNode(data, type, { ageMyr, x, ...fields });
}
function connect(data, from, to) {
  return connectEvolutionLineage(data, from, to);
}

test("an empty graph starts with no implicitly created species", () => {
  const data = graph();
  assert.deepEqual(data.nodes, []);
  assert.deepEqual(data.edges, []);
  assert.deepEqual(data.locationPins, []);
});

test("an unnamed ancestral origin branches into two living species", () => {
  const data = graph();
  const ancestor = node(data, "divergence", 250, 230, { label: "Common ancestor" });
  const human = node(data, "species", 0, 120, { name: "Human" });
  const cow = node(data, "species", 0, 340, { name: "Cow" });
  connect(data, EVOLUTION_GRAPH_ORIGIN, ancestor.id);
  connect(data, ancestor.id, human.id);
  connect(data, ancestor.id, cow.id);
  connect(data, human.id, EVOLUTION_GRAPH_PRESENT);
  connect(data, cow.id, EVOLUTION_GRAPH_PRESENT);
  assert.equal(validateEvolutionGraph(data).valid, true);
  assert.equal(data.edges.length, 5);
});

test("a species can itself be the explicit common ancestor", () => {
  const data = graph();
  const ancestralSpecies = node(data, "species", 180, 230, { name: "Ancestral mammal" });
  const human = node(data, "species", 0, 120, { name: "Human" });
  const cow = node(data, "species", 0, 340, { name: "Cow" });
  connect(data, EVOLUTION_GRAPH_ORIGIN, ancestralSpecies.id);
  connect(data, ancestralSpecies.id, human.id);
  connect(data, ancestralSpecies.id, cow.id);
  connect(data, human.id, EVOLUTION_GRAPH_PRESENT);
  connect(data, cow.id, EVOLUTION_GRAPH_PRESENT);
  assert.equal(validateEvolutionGraph(data).valid, true);
  assert.equal(data.edges.filter(edge => edge.from === ancestralSpecies.id).length, 2);
});

test("chronology rejects younger ancestors and older descendants", () => {
  const data = graph();
  const old = node(data, "species", 300, 100);
  const young = node(data, "species", 100, 200);
  assert.throws(() => connect(data, young.id, old.id), /older than its descendant|same age or older/i);
  connect(data, old.id, young.id);
  assert.equal(moveEvolutionNodeInTime(data, old.id, 40), 100);
  assert.equal(validateEvolutionGraph(data).valid, true);
});

test("a target node cannot acquire two direct ancestors", () => {
  const data = graph();
  const first = node(data, "divergence", 400);
  const second = node(data, "divergence", 300, 280);
  const child = node(data, "species", 0);
  connect(data, first.id, child.id);
  assert.throws(() => connect(data, second.id, child.id), /already has an ancestor/i);
  assert.equal(data.edges.length, 1);
});

test("cycles are rejected", () => {
  const data = graph();
  const first = node(data, "species", 200);
  const second = node(data, "species", 200);
  connect(data, first.id, second.id);
  assert.throws(() => connect(data, second.id, first.id), /circular ancestry/i);
});

test("extinction is a terminal lineage constraint", () => {
  const data = graph();
  const ancestor = node(data, "species", 300);
  const extinct = node(data, "extinction", 60);
  const descendant = node(data, "species", 20);
  connect(data, ancestor.id, extinct.id);
  assert.throws(() => connect(data, extinct.id, descendant.id), /cannot have descendants/i);
});

test("inserting a species into a lineage replaces one edge with two", () => {
  const data = graph();
  const source = node(data, "divergence", 400);
  const target = node(data, "species", 0);
  const original = connect(data, source.id, target.id);
  const inserted = insertEvolutionNodeOnEdge(data, original.id, "species", { name: "Intermediate", ageMyr: 200, x: 300 });
  assert.equal(data.edges.some(edge => edge.id === original.id), false);
  assert.deepEqual(data.edges.map(edge => [edge.from, edge.to]), [
    [source.id, inserted.id], [inserted.id, target.id]
  ]);
  assert.equal(validateEvolutionGraph(data).valid, true);
});

test("dragging a node clamps its date between its ancestors and descendants", () => {
  const data = graph();
  const ancestor = node(data, "divergence", 300);
  const middle = node(data, "divergence", 200);
  const descendant = node(data, "species", 100);
  connect(data, ancestor.id, middle.id);
  connect(data, middle.id, descendant.id);
  assert.equal(moveEvolutionNodeInTime(data, middle.id, 40), 100);
  assert.equal(moveEvolutionNodeInTime(data, middle.id, 480), 300);
  assert.equal(validateEvolutionGraph(data).valid, true);
});

test("location pins are dated, tied to species nodes, and normalized", () => {
  const data = graph();
  const species = node(data, "species", 0, 230, { name: "Lizard" });
  const pin = addEvolutionLocationPin(data, {
    speciesNodeId: species.id, ageMyr: 25, lon: 190, lat: -12
  });
  assert.equal(pin.lon, -170);
  assert.equal(pin.lat, -12);
  assert.throws(() => addEvolutionLocationPin(data, {
    speciesNodeId: species.id, ageMyr: 25, lon: 190, lat: -12
  }), /already has a pin/i);
  assert.throws(() => addEvolutionLocationPin(data, {
    speciesNodeId: "missing", ageMyr: 25, lon: 0, lat: 0
  }), /select a species/i);
});

test("deleting a species removes connected edges and its pins", () => {
  const data = graph();
  const ancestor = node(data, "divergence", 100);
  const species = node(data, "species", 0);
  const edge = connect(data, ancestor.id, species.id);
  addEvolutionLocationPin(data, { speciesNodeId: species.id, ageMyr: 0, lon: 0, lat: 0 });
  assert.equal(removeEvolutionNode(data, species.id), true);
  assert.equal(data.edges.some(item => item.id === edge.id), false);
  assert.equal(data.locationPins.length, 0);
  assert.equal(validateEvolutionGraph(data).valid, true);
});

test("disconnecting a lineage removes exactly the selected connection", () => {
  const data = graph();
  const ancestor = node(data, "divergence", 300);
  const first = node(data, "species", 0, 120);
  const second = node(data, "species", 0, 340);
  const a = connect(data, ancestor.id, first.id);
  const b = connect(data, ancestor.id, second.id);
  assert.equal(disconnectEvolutionLineage(data, a.id), true);
  assert.equal(data.edges.length, 1);
  assert.equal(data.edges[0].id, b.id);
});

test("normalization accepts only graph-schema data and drops invalid references", () => {
  const data = graph(500);
  const species = node(data, "species", 0, 230, { name: "Lizard" });
  data.edges.push({ id: "bad", from: "missing", to: species.id });
  data.locationPins.push({ id: "bad-pin", speciesNodeId: "missing", ageMyr: 0, lon: 0, lat: 0 });
  const normalized = normalizeEvolutionGraph(data, "planet-a", 500);
  assert.equal(normalized.nodes.length, 1);
  assert.equal(normalized.edges.length, 0);
  assert.equal(normalized.locationPins.length, 0);
  const legacy = normalizeEvolutionGraph({ species: [{ id: "legacy-human" }] }, "planet-a", 500);
  assert.deepEqual(legacy.nodes, []);
});


test("species nodes retain structured climate preferences as graph data", () => {
  const data = graph();
  const species = node(data, "species", 0, 230, {
    name: "Alpine grazer",
    environmentalPreferences: {
      temperatureC: { min: -5, max: 18 },
      precipitationMmYr: { min: 300, max: 1800 },
      surface: "land"
    }
  });
  assert.equal(hasClimatePreferences(species), true);
  assert.deepEqual(species.environmentalPreferences, {
    temperatureC: { min: -5, max: 18 },
    precipitationMmYr: { min: 300, max: 1800 },
    surface: "land"
  });
  const restored = normalizeEvolutionGraph(data, "planet-a", 500);
  assert.deepEqual(restored.nodes[0].environmentalPreferences, species.environmentalPreferences);
});

test("dated climate suitability filters map cells by temperature, rainfall, and surface", () => {
  const data = graph(10);
  const species = node(data, "species", 0, 230, {
    name: "Warm land species",
    environmentalPreferences: {
      temperatureC: { min: 15, max: 30 },
      precipitationMmYr: { min: 500, max: 1500 },
      surface: "land"
    }
  });
  const mesh = {
    numCells: 4,
    xyz: new Float32Array([1, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1, 0])
  };
  const climate = {
    frames: [{
      time: 10,
      temperatureDeciK: new Int16Array([2880, 3000, 2900, 2800]),
      precipitationMmYr: new Uint16Array([1000, 1000, 1000, 1000]),
      surfaceType: new Uint8Array([1, 0, 1, 1])
    }]
  };
  const habitat = potentialClimateHabitat(species, 0, climate, mesh, 10);
  assert.equal(habitat.status, "measured");
  assert.deepEqual(habitat.suitableCellIds, [2]);
  assert.equal(habitat.ageMyr, 0);
});


test("domestication is a species-level checkbox with selectable resources and a short description", () => {
  const data = graph();
  const wild = node(data, "species", 0, 230, { name: "Wild grass" });
  assert.deepEqual(wild.domestication, {
    enabled: false,
    resources: [],
    description: ""
  });

  wild.domestication = {
    enabled: true,
    resources: ["food", "wool-fiber", "food", "not-a-resource"],
    description: "Cultivated for grain and straw."
  };
  const restored = normalizeEvolutionGraph(data, "planet-a", 500);
  assert.deepEqual(restored.nodes[0].domestication, {
    enabled: true,
    resources: ["food", "wool-fiber"],
    description: "Cultivated for grain and straw."
  });
  assert.ok(EVOLUTION_DOMESTICATION_RESOURCES.some(([id]) => id === "food"));
});

test("domestication normalization accepts the previous implementation's use fields", () => {
  const data = graph();
  const species = node(data, "species", 0, 230, { name: "Goat" });
  species.domestication = {
    status: "domesticated",
    uses: ["milk", "hide-leather", "invalid"],
    useDescription: "Kept for milk and hides."
  };
  const restored = normalizeEvolutionGraph(data, "planet-a", 500);
  assert.deepEqual(restored.nodes[0].domestication, {
    enabled: true,
    resources: ["milk", "hide-leather"],
    description: "Kept for milk and hides."
  });
});


test("moving a species node through time clears its old geographic pins", () => {
  const data = graph();
  const species = node(data, "species", 100, 230, { name: "Migratory grazer" });
  addEvolutionLocationPin(data, { speciesNodeId: species.id, ageMyr: 80, lon: 12, lat: 35 });
  addEvolutionLocationPin(data, { speciesNodeId: species.id, ageMyr: 20, lon: 18, lat: 39 });
  const unrelated = node(data, "species", 200, 340, { name: "Other species" });
  addEvolutionLocationPin(data, { speciesNodeId: unrelated.id, ageMyr: 180, lon: 2, lat: 3 });

  moveEvolutionSpeciesInTime(data, species.id, 160);

  assert.equal(species.ageMyr, 160);
  assert.deepEqual(data.locationPins.map(pin => pin.speciesNodeId), [unrelated.id]);
  assert.equal(data.locationPins[0].ageMyr, 180);
});

test("moving a species to the same date preserves its existing pins", () => {
  const data = graph();
  const species = node(data, "species", 100, 230, { name: "Migratory grazer" });
  const pin = addEvolutionLocationPin(data, {
    speciesNodeId: species.id, ageMyr: 80, lon: 12, lat: 35
  });

  moveEvolutionSpeciesInTime(data, species.id, 100);

  assert.deepEqual(data.locationPins, [pin]);
});


test("species phenotypes are structured, taxon-specific dropdown values", () => {
  const data = graph();
  const species = node(data, "species", 0, 900, {
    name: "River grazer",
    phenotype: {
      ecologicalRole: "grazer",
      bodySize: "large",
      locomotion: "quadrupedal",
      feeding: "herbivore",
      inventedField: "free text should not survive"
    }
  });
  assert.equal(species.phenotype.ecologicalRole, "grazer");
  assert.equal(species.phenotype.locomotion, "quadrupedal");
  assert.equal(Object.hasOwn(species.phenotype, "inventedField"), false);
  const restored = normalizeEvolutionGraph(data, "planet-a", 500);
  assert.deepEqual(restored.nodes[0].phenotype, species.phenotype);
  assert.ok(EVOLUTION_PHENOTYPE_FIELDS.animal.some(field => field.id === "feeding"));
  assert.ok(EVOLUTION_PHENOTYPE_FIELDS.plant.some(field => field.id === "carbonFixation"));
});

test("gene markers are taxon-specific, unique per locus, and store selected variant states", () => {
  const data = graph();
  const species = node(data, "species", 0, 900, {
    genes: [
      { geneId: "mstn", variantId: "reduced" },
      { geneId: "mstn", variantId: "increased" },
      { geneId: "flc", variantId: "high" },
      { geneId: "mc1r", variantId: "not-a-variant" }
    ]
  });
  assert.deepEqual(species.genes, [{ geneId: "mstn", variantId: "reduced" }]);
  const restored = normalizeEvolutionGraph(data, "planet-a", 500);
  assert.deepEqual(restored.nodes[0].genes, species.genes);
  const plant = node(data, "species", 0, 1100, { taxonomicGroup: "plant", genes: [{ geneId: "flc", variantId: "high" }] });
  assert.deepEqual(plant.genes, [{ geneId: "flc", variantId: "high" }]);
  assert.deepEqual(normalizeSpeciesGenes([{ geneId: "flc", variantId: "high" }], "animal"), []);
});

test("normalization expands old graph coordinates to the wider lineage canvas", () => {
  const saved = graph();
  saved.canvasWidth = 460;
  saved.nodes = [{ id: "wide-node", type: "species", x: 230, ageMyr: 100, name: "Centered" }];
  const restored = normalizeEvolutionGraph(saved, "planet-a", 500);
  assert.equal(restored.canvasWidth, 1800);
  assert.equal(restored.nodes[0].x, 900);
});
