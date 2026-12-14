import test from "node:test";
import assert from "node:assert/strict";
import {
  BIOSPHERE_SCHEMA_VERSION, createBiosphere, normalizeBiosphere
} from "../src/biosphere-data.js";

test("a new Biosphere contains only an empty constraint graph", () => {
  const data = createBiosphere("planet-a", 1200);
  assert.equal(data.schemaVersion, BIOSPHERE_SCHEMA_VERSION);
  assert.equal(data.graph.planetId, "planet-a");
  assert.equal(data.graph.maxAgeMyr, 1200);
  assert.deepEqual(data.graph.nodes, []);
  assert.deepEqual(data.graph.edges, []);
  assert.deepEqual(data.graph.locationPins, []);
  assert.equal(Object.hasOwn(data, "species"), false);
  assert.equal(Object.hasOwn(data, "relationships"), false);
  assert.equal(Object.hasOwn(data, "evolutionConstraints"), false);
});

test("legacy species-first records are not silently migrated into lineage constraints", () => {
  const data = normalizeBiosphere({
    schemaVersion: 13,
    species: [{ id: "human", localName: "Human" }, { id: "cow", localName: "Cow" }],
    relationships: [{ sourceSpeciesId: "human", targetSpeciesId: "cow", type: "related" }],
    evolutionConstraints: [{ type: "occurrence", speciesId: "human", ageMyr: 0, lon: 0, lat: 0 }]
  }, "planet-a", 300);
  assert.deepEqual(data.graph.nodes, []);
  assert.deepEqual(data.graph.edges, []);
  assert.deepEqual(data.graph.locationPins, []);
  assert.equal(Object.hasOwn(data, "species"), false);
});

test("a saved graph is normalized independently of any old species catalog", () => {
  const original = createBiosphere("planet-a", 500);
  original.graph.nodes.push({
    id: "human", type: "species", name: "Human", ageMyr: 0, x: 200, colour: "#79b8e0"
  });
  original.graph.edges.push({
    id: "living", from: "human", to: "present", kind: "ancestry"
  });
  const data = normalizeBiosphere(original, "planet-a", 500);
  assert.equal(data.graph.nodes.length, 1);
  assert.equal(data.graph.nodes[0].id, "human");
  assert.equal(data.graph.edges.length, 1);
  assert.equal(data.graph.edges[0].to, "present");
  assert.equal(Object.hasOwn(data, "species"), false);
});
