import test from "node:test";
import assert from "node:assert/strict";
import { runEvolutionSimulation } from "../src/biosphere-constraint-solver.js";

function makeMesh(count = 36) {
  const xyz = new Float32Array(count * 3);
  const adjOffset = new Int32Array(count + 1);
  const adjList = new Int32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const longitude = 2 * Math.PI * i / count;
    xyz[i * 3] = Math.cos(longitude);
    xyz[i * 3 + 1] = Math.sin(longitude);
    xyz[i * 3 + 2] = 0;
    adjOffset[i] = i * 2;
    adjList[i * 2] = (i + count - 1) % count;
    adjList[i * 2 + 1] = (i + 1) % count;
  }
  adjOffset[count] = count * 2;
  return { numCells: count, xyz, adjOffset, adjList };
}

function makeClimate(mesh, maxTimeMyr = 10, terrain = {}) {
  const n = mesh.numCells;
  const makeFrame = time => ({
    time,
    temperatureDeciK: new Int16Array(n).fill(2880),
    precipitationMmYr: new Uint16Array(n).fill(900),
    surfaceType: new Uint8Array(n).fill(1),
    tectonicOwner: new Int16Array(n).fill(0),
    plateRotations: [{ id: 0, quat: [1, 0, 0, 0] }],
    elevationMeters: (terrain[time]?.elevationMeters || new Int16Array(n)).slice(),
    ruggednessMeters: (terrain[time]?.ruggednessMeters || new Uint16Array(n)).slice()
  });
  return { frames: [makeFrame(0), makeFrame(maxTimeMyr)] };
}

function makeSpecies(id = "species-a", traits = {}) {
  return {
    id,
    localName: id,
    taxonomicGroup: "animal",
    diet: "herbivore",
    civilizationBuilder: false,
    environmentalPreferences: {
      temperatureC: { min: -10, max: 35 },
      precipitationMmYr: { min: 100, max: 3000 },
      surface: "land"
    },
    evolutionaryTraits: {
      temperatureOptimumC: 15,
      temperatureBreadthC: 15,
      precipitationOptimumMmYr: 900,
      precipitationBreadthLog10: 0.6,
      bodyMassKg: 10,
      dispersalKmPerMyr: 5000,
      growthRatePerMyr: 0.35,
      predatorResistance: 0.3,
      foragingEfficiency: 1,
      huntingEfficiency: 1,
      adaptationRatePerMyr: 0.035,
      ...traits
    },
  };
}

function occurrence(speciesId, ageMyr = 10, lon = 0, lat = 0) {
  return {
    id: "occ-" + speciesId,
    type: "occurrence",
    speciesId,
    ageMyr,
    lon,
    lat,
    hard: true
  };
}

function run(species, constraints, climate, mesh, parameters = {}, extinctionEvents = []) {
  return runEvolutionSimulation({
    species: Array.isArray(species) ? species : [species],
    constraints,
    extinctionEvents,
    climate,
    mesh,
    maxTimeMyr: 10,
    planetRadiusKm: 6371,
    relationships: [],
    parameters: { randomSeed: "test-seed", ...parameters }
  });
}

function decodeCell(record, cellId) {
  return record.cellPopulation.values[cellId] * record.cellPopulation.scale;
}

test("dated occurrence is resolved to a mesh cell and its grid error is reported", () => {
  const mesh = makeMesh();
  const species = makeSpecies();
  const result = run(species, [occurrence(species.id)], makeClimate(mesh), mesh);
  const report = result.constraintReport.find(item => item.constraintId === "occ-" + species.id);
  assert.ok(report);
  assert.equal(report.status, "satisfied");
  assert.ok(Number.isFinite(report.gridErrorKm));
  assert.ok(report.gridErrorKm >= 0);
  const first = result.snapshots[0].lineages.find(item => item.speciesId === species.id);
  assert.ok(first);
  assert.ok(first.population > 0);
});

test("the same constraints and seed produce the same cell abundance history", () => {
  const mesh = makeMesh();
  const species = makeSpecies();
  const climate = makeClimate(mesh);
  const constraint = occurrence(species.id);
  const first = run(species, [constraint], climate, mesh);
  const second = run(species, [constraint], climate, mesh);
  const a = first.snapshots.map(frame =>
    frame.lineages.find(item => item.speciesId === species.id)?.cellPopulation.values
  );
  const b = second.snapshots.map(frame =>
    frame.lineages.find(item => item.speciesId === species.id)?.cellPopulation.values
  );
  assert.equal(a.length, b.length);
  for (let frame = 0; frame < a.length; frame++) {
    assert.deepEqual(Array.from(a[frame]), Array.from(b[frame]));
  }
});

test("forward demographic model changes total population and saves replayable cell grids", () => {
  const mesh = makeMesh();
  const species = makeSpecies();
  const result = run(species, [occurrence(species.id)], makeClimate(mesh), mesh);
  const first = result.snapshots[0].lineages.find(item => item.speciesId === species.id);
  const last = result.snapshots.at(-1).lineages.find(item => item.speciesId === species.id);
  assert.ok(last.population > first.population);
  assert.equal(last.cellPopulation.values.length, mesh.numCells);
  assert.ok(Number.isFinite(last.cellPopulation.scale));
});

test("backcast expands an observed population into older suitable neighboring cells", () => {
  const mesh = makeMesh();
  const species = makeSpecies("modern-species", { dispersalKmPerMyr: 800 });
  const result = run(species, [occurrence(species.id, 0)], makeClimate(mesh), mesh, {
    backcastSpreadRate: 0.05,
    backcastDispersalScale: 2
  });
  const oldest = result.snapshots[0].lineages.find(item => item.reconstruction === "backcast");
  assert.ok(oldest);
  assert.ok(oldest.occupiedCells >= 1);
  assert.equal(oldest.confidence, "low");
});

test("mountain relief reduces dispersal into an otherwise suitable neighboring cell", () => {
  const mesh = makeMesh();
  const species = makeSpecies("mountain-test", { dispersalKmPerMyr: 5000 });
  const plainClimate = makeClimate(mesh);
  const elevation = new Int16Array(mesh.numCells);
  const ruggedness = new Uint16Array(mesh.numCells);
  elevation[1] = 5000;
  ruggedness[1] = 3500;
  const mountainClimate = makeClimate(mesh, 10, {
    0: { elevationMeters: elevation, ruggednessMeters: ruggedness },
    10: { elevationMeters: elevation, ruggednessMeters: ruggedness }
  });
  const params = { migrationRate: 1, randomSeed: "mountain-test" };
  const plain = run(species, [occurrence(species.id)], plainClimate, mesh, params);
  const mountain = run(species, [occurrence(species.id)], mountainClimate, mesh, params);
  const plainLast = plain.snapshots.at(-1).lineages.find(item => item.speciesId === species.id);
  const mountainLast = mountain.snapshots.at(-1).lineages.find(item => item.speciesId === species.id);
  assert.ok(decodeCell(plainLast, 1) > decodeCell(mountainLast, 1));
});


test("close and distant relatedness constraints produce nested dated ancestor lineages", () => {
  const mesh = makeMesh();
  const speciesA = makeSpecies("species-a");
  const speciesB = makeSpecies("species-b");
  const speciesC = makeSpecies("species-c");
  const constraints = [
    occurrence(speciesA.id, 0, 0, 0),
    occurrence(speciesB.id, 0, 10, 0),
    occurrence(speciesC.id, 0, 20, 0),
    {
      id: "rel-ab", type: "relatedness", speciesAId: speciesA.id,
      speciesBId: speciesB.id, degree: "close"
    },
    {
      id: "rel-ac", type: "relatedness", speciesAId: speciesA.id,
      speciesBId: speciesC.id, degree: "distant"
    }
  ];
  const result = run(
    [speciesA, speciesB, speciesC],
    constraints,
    makeClimate(mesh),
    mesh
  );
  const close = result.inferredAncestors.find(item => item.constraintId === "rel-ab");
  const distant = result.inferredAncestors.find(item => item.constraintId === "rel-ac");
  assert.ok(close && distant);
  assert.ok(distant.divergenceAgeMyr > close.divergenceAgeMyr);
  assert.ok(result.snapshots.some(frame => Math.abs(frame.ageMyr - close.divergenceAgeMyr) < 1e-4));
  assert.ok(result.snapshots.some(frame => Math.abs(frame.ageMyr - distant.divergenceAgeMyr) < 1e-4));

  const closeNode = result.lineages.find(item => item.inferred && Math.abs(item.extinctionAgeMyr - close.divergenceAgeMyr) < 1e-4);
  const distantNode = result.lineages.find(item => item.inferred && Math.abs(item.extinctionAgeMyr - distant.divergenceAgeMyr) < 1e-4);
  assert.ok(closeNode && distantNode);
  assert.equal(closeNode.parentLineageId, distantNode.id);
  assert.ok(closeNode.history.some(frame => Math.abs(frame.ageMyr - close.divergenceAgeMyr) < 1e-4));
});


test("an explicit MRCA date younger than a dated descendant occurrence is rejected", () => {
  const mesh = makeMesh();
  const speciesA = makeSpecies("species-a");
  const speciesB = makeSpecies("species-b");
  const constraints = [
    occurrence(speciesA.id, 10, 0, 0),
    occurrence(speciesB.id, 0, 10, 0),
    {
      id: "impossible-mrca", type: "relatedness",
      speciesAId: speciesA.id, speciesBId: speciesB.id,
      degree: "close", mrcaAgeMyr: 5
    }
  ];
  assert.throws(
    () => run([speciesA, speciesB], constraints, makeClimate(mesh), mesh),
    /younger than the oldest known occurrence or first appearance/i
  );
});


test("a global extinction event is an exact timeline barrier that prunes vulnerable lineages", () => {
  const mesh = makeMesh();
  const species = [
    makeSpecies("event-a", { bodyMassKg: 1000, dispersalKmPerMyr: 50, temperatureBreadthC: 2 }),
    makeSpecies("event-b", { bodyMassKg: 500, dispersalKmPerMyr: 80, temperatureBreadthC: 3 }),
    makeSpecies("event-c", { bodyMassKg: 1, dispersalKmPerMyr: 4000, temperatureBreadthC: 30 })
  ];
  const constraints = species.map(item => occurrence(item.id, 10));
  const extinction = { id: "mass-extinction-5", name: "Test mass extinction", ageMyr: 5, severity: 0.67 };
  const result = run(species, constraints, makeClimate(mesh), mesh, {}, [extinction]);
  const event = result.events.find(item => item.type === "mass-extinction" && item.id === extinction.id);
  assert.ok(event);
  assert.equal(event.ageMyr, 5);
  assert.ok(result.snapshots.some(frame => Math.abs(frame.ageMyr - 5) < 1e-5));
  assert.equal(event.lineagesPruned, 2);
  assert.ok(event.populationAfter < event.populationBefore);
  const pruned = result.lineages.filter(item => Math.abs(Number(item.extinctionAgeMyr) - 5) < 1e-5);
  assert.equal(pruned.length, 2);
  assert.ok(result.snapshots.some(frame =>
    frame.ageMyr < 5 && frame.lineages.some(item => item.speciesId === "event-c")
  ));
});

test("a younger required occurrence protects its lineage from global extinction pruning", () => {
  const mesh = makeMesh();
  const speciesA = makeSpecies("protected-a");
  const speciesB = makeSpecies("protected-b");
  const speciesC = makeSpecies("protected-c");
  const constraints = [
    occurrence(speciesA.id, 10),
    occurrence(speciesB.id, 10, 20, 0),
    occurrence(speciesC.id, 10, 40, 0),
    occurrence(speciesC.id, 0, 60, 0)
  ];
  const extinction = { id: "protected-barrier", name: "Protected pin event", ageMyr: 5, severity: 0.95 };
  const result = run([speciesA, speciesB, speciesC], constraints, makeClimate(mesh), mesh, {}, [extinction]);
  const event = result.events.find(item => item.type === "mass-extinction" && item.id === extinction.id);
  assert.ok(event);
  assert.equal(event.protectedLineages, 1);
  assert.equal(event.lineagesPruned, 2);
  const protectedLineage = result.lineages.find(item => item.speciesId === speciesC.id);
  assert.ok(protectedLineage);
  assert.equal(protectedLineage.extinctionAgeMyr, null);
});

test("global extinction event severity is clamped and event dates are retained in reconstruction metadata", () => {
  const mesh = makeMesh();
  const species = makeSpecies("event-metadata");
  const event = { id: "clamped-event", name: "Clamped event", ageMyr: 5, severity: 5 };
  const result = run(species, [occurrence(species.id, 10)], makeClimate(mesh), mesh, {}, [event]);
  assert.ok(result.extinctionEvents.some(item => item.id === event.id && item.severity === 0.95));
  assert.ok(result.events.some(item => item.type === "mass-extinction" && item.id === event.id));
});

test("a user-created descendant branches from its ancestor population at the recorded origin date", () => {
  const mesh = makeMesh();
  const parent = makeSpecies("ancestor");
  const child = makeSpecies("descendant");
  child.parentSpeciesIds = [parent.id];
  child.ancestryMode = "explicit-descendant";
  child.originAgeMyr = 5;

  const result = run(
    [parent, child],
    [occurrence(parent.id, 10, 0, 0), occurrence(child.id, 0, 0, 0)],
    makeClimate(mesh),
    mesh
  );

  const childLineage = result.lineages.find(item => item.speciesId === child.id && !item.generated);
  assert.ok(childLineage);
  assert.equal(childLineage.parentSpeciesId, parent.id);
  assert.ok(childLineage.parentLineageId);
  assert.equal(childLineage.originAgeMyr, 5);

  const birthFrame = result.snapshots.find(frame => Math.abs(frame.ageMyr - 5) < 1e-4);
  const childAtBirth = birthFrame?.lineages.find(item => item.speciesId === child.id);
  assert.ok(childAtBirth);
  assert.ok(childAtBirth.population > 0);
  const split = result.events.find(item => item.type === "ancestry-split" && item.childSpeciesId === child.id);
  assert.ok(split);
  assert.ok(split.founderPopulation > 0);
});

test("a single dated ancestor occurrence does not impose a first-appearance date", () => {
  const mesh = makeMesh();
  const parent = makeSpecies("older-ancestor");
  const child = makeSpecies("descendant-from-older-population");
  child.parentSpeciesIds = [parent.id];
  child.ancestryMode = "explicit-descendant";
  child.originAgeMyr = 5;
  const result = run([parent, child],
    [occurrence(parent.id, 1, 0, 0), occurrence(child.id, 0, 0, 0)],
    makeClimate(mesh), mesh);
  assert.ok(result.lineages.some(item => item.speciesId === child.id && !item.generated));
  assert.ok(result.events.some(item => item.type === "ancestry-split" && item.childSpeciesId === child.id));
});

test("a materialized naturally speciated ancestor can seed a later descendant on reconstruction", () => {
  const mesh = makeMesh();
  const root = makeSpecies("root-ancestor");
  const middle = makeSpecies("materialized-speciation");
  middle.parentSpeciesIds = [root.id];
  middle.ancestryMode = "simulated-speciation";
  middle.originAgeMyr = 6;
  const child = makeSpecies("later-descendant");
  child.parentSpeciesIds = [middle.id];
  child.ancestryMode = "explicit-descendant";
  child.originAgeMyr = 5;

  const result = run(
    [root, middle, child],
    [occurrence(root.id, 10, 0, 0), occurrence(child.id, 0, 0, 0)],
    makeClimate(mesh),
    mesh
  );

  const middleLineage = result.lineages.find(item => item.speciesId === middle.id && !item.generated);
  const childLineage = result.lineages.find(item => item.speciesId === child.id && !item.generated);
  assert.ok(middleLineage);
  assert.ok(childLineage);
  assert.equal(middleLineage.parentSpeciesId, root.id);
  assert.equal(childLineage.parentSpeciesId, middle.id);
  assert.equal(childLineage.originAgeMyr, 5);
  assert.ok(result.events.some(item => item.type === "ancestry-split" && item.childSpeciesId === middle.id));
  assert.ok(result.events.some(item => item.type === "ancestry-split" && item.childSpeciesId === child.id));
});

test("baseline species seed suitable habitat without fabricated occurrence pins",()=>{const mesh=makeMesh(),baseline=makeSpecies("baseline-land");baseline.baselineSpecies=true;const result=run(baseline,[],makeClimate(mesh),mesh);assert.ok(result.seedSpeciesIds.includes(baseline.id));assert.ok(result.snapshots.every(frame=>frame.lineages.some(item=>item.speciesId===baseline.id)));assert.equal(result.constraints.length,0);});
test("baseline species are not seeded into a surface they cannot inhabit",()=>{const mesh=makeMesh(),land=makeSpecies("baseline-land"),ocean=makeSpecies("baseline-ocean");land.baselineSpecies=true;ocean.baselineSpecies=true;ocean.environmentalPreferences.surface="ocean";const climate=makeClimate(mesh);for(const frame of climate.frames)frame.surfaceType.fill(1);const result=run([land,ocean],[],climate,mesh);assert.ok(result.snapshots[0].lineages.some(item=>item.speciesId===land.id));assert.ok(!result.snapshots[0].lineages.some(item=>item.speciesId===ocean.id));});


test("persistent geographic isolation creates a distinct descendant species lineage", () => {
  const mesh = makeMesh();
  const species = makeSpecies("allopatric-baseline");
  species.baselineSpecies = true;
  const climate = makeClimate(mesh);
  for (const frame of climate.frames) {
    frame.surfaceType.fill(0);
    for (const id of [...Array(7).keys(), ...Array.from({length:7},(_,i)=>i+18)]) frame.surfaceType[id] = 1;
  }
  const result = run(species, [], climate, mesh, {
    migrationRate: 0,
    speciationIsolationMyr: 1,
    divergenceThreshold: 3
  });
  const event = result.events.find(item => item.type === "speciation");
  assert.ok(event, "two long-isolated habitat components should form a new lineage even without phenotype divergence");
  const child = result.lineages.find(item => item.id === event.childLineageId);
  assert.ok(child?.generated);
  assert.notEqual(child.speciesId, species.id);
  assert.ok(String(child.speciesId).startsWith("generated:"));
  assert.ok(result.snapshots.some(frame => frame.lineages.some(item => item.lineageId === child.id)));
});
