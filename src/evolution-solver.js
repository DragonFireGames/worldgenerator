import {
  validateEvolutionGraph,
  phenotypeFieldsForGroup,
  geneCatalogForGroup,
  normalizeSpeciesPhenotype,
  normalizeSpeciesGenes,
  EVOLUTION_GRAPH_CANVAS_WIDTH
} from "./evolution-graph.js";
import { getBodyPlan, inferBodyPlanId, getBodyPlanDescription } from "./biosphere-phenotypes.js";

export const EVOLUTION_SIMULATION_MODEL_VERSION = "eco-spatial-evolution-v1";
export const EVOLUTION_QUANTITATIVE_TRAITS = Object.freeze([
  { id: "bodyMassKg", label: "Body mass", unit: "kg", scope: "organism", description: "Evolving organism or modular-body mass proxy." },
  { id: "thermalOptimumC", label: "Thermal optimum", unit: "°C", scope: "physiology", description: "Temperature around which performance is highest." },
  { id: "thermalToleranceC", label: "Thermal breadth", unit: "°C", scope: "physiology", description: "Width of the tolerated temperature range." },
  { id: "moistureOptimumMmYr", label: "Moisture optimum", unit: "mm/year", scope: "physiology", description: "Precipitation optimum for the terrestrial niche proxy." },
  { id: "moistureToleranceMmYr", label: "Moisture breadth", unit: "mm/year", scope: "physiology", description: "Breadth of precipitation conditions tolerated." },
  { id: "dispersalKmPerMyr", label: "Dispersal capacity", unit: "km/Myr", scope: "ecology", description: "Effective movement or propagule spread across the cell graph." },
  { id: "generationTimeYears", label: "Generation time", unit: "years", scope: "life-history", description: "Generation-time proxy controlling demographic and evolutionary responsiveness." },
  { id: "reproductiveOutput", label: "Reproductive output", unit: "relative", scope: "life-history", description: "Relative production of viable propagules or offspring." }
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const EPSILON = 1e-6;
const DEFAULT_OPTIONS = Object.freeze({
  seed: "world-generator-evolution",
  maxGeneratedBranches: 64,
  maxLineages: 160,
  maxEvents: 100000,
  maxSnapshotBytes: 268435456,
  speciationIsolationMyr: 18,
  mutationRatePerMyr: 0.0014,
  geneMutationRatePerMyr: 0.0007,
  baseCarryingCapacity: 180,
  minimumPopulation: 0.02,
  pinPopulation: 24,
  founderPatches: 3,
  populationDiffusion: 0.18,
  planetRadiusKm: 6371
});

function hashString(value) {
  let hash = 2166136261;
  const text = String(value);
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createRandom(seed) {
  let state = hashString(seed) || 0x9e3779b9;
  return {
    next() {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    },
    integer(maximum) {
      return Math.floor(this.next() * Math.max(1, maximum));
    },
    normal() {
      const a = Math.max(1e-12, this.next());
      const b = this.next();
      return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b);
    }
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function eventRecord(type, ageMyr, fields = {}) {
  return { id: "event-" + hashString(type + "|" + ageMyr + "|" + JSON.stringify(fields)).toString(36), type, ageMyr, ...fields };
}

function nearestFrame(frames, ageMyr, maxAgeMyr) {
  const targetTime = maxAgeMyr - ageMyr;
  let best = frames[0], bestDistance = Math.abs(finite(frames[0]?.time) - targetTime);
  for (let i = 1; i < frames.length; i++) {
    const distance = Math.abs(finite(frames[i]?.time) - targetTime);
    if (distance < bestDistance) {
      best = frames[i];
      bestDistance = distance;
    }
  }
  return { frame: best, distanceMyr: bestDistance };
}

function normalizeGroup(group) {
  return ["animal", "plant", "fungus", "microbe", "other"].includes(group) ? group : "other";
}

function bodyMassPrior(group, size) {
  const values = {
    animal: { microfaunal: 0.00001, "very-small": 0.001, small: 0.1, medium: 10, large: 300, "very-large": 3000, megafaunal: 18000 },
    plant: { microalgal: 0.0001, "bryophyte-small": 0.01, herbaceous: 0.1, "dwarf-shrub": 2, shrub: 15, "small-tree": 150, "canopy-tree": 2000, "giant-tree": 12000 },
    fungus: { unicellular: 0.000001, microcolony: 0.0001, "small-fruiting": 0.01, "large-fruiting": 1, "giant-mycelium": 500 },
    microbe: { "unicellular-coccus": 0.000000001, "unicellular-rod": 0.000000002, spiral: 0.000000002, filamentous: 0.000001, colonial: 0.00001, biofilm: 0.0001, aggregative: 0.001, pleomorphic: 0.000001 },
    other: { microscopic: 0.000001, small: 0.01, medium: 1, large: 100, giant: 1000 }
  };
  return values[group]?.[size] ?? (group === "microbe" ? 0.000000001 : group === "plant" ? 1 : 10);
}

function dispersalPrior(group, locomotion, growthForm) {
  const mode = String(locomotion || growthForm || "");
  if (/powered-flight|flying|wind|airborne/.test(mode)) return 450;
  if (/gliding/.test(mode)) return 180;
  if (/swimming|marine|pelagic/.test(mode)) return 220;
  if (/cursorial|quadrupedal|bipedal|climbing/.test(mode)) return 90;
  if (/saltatorial|crawling|fossorial/.test(mode)) return 28;
  if (/sessile|submerged|rooted/.test(mode)) return 4;
  return group === "microbe" ? 900 : group === "fungus" ? 16 : group === "plant" ? 35 : 60;
}

function makeProfile(node, random) {
  const group = normalizeGroup(node.taxonomicGroup);
  const phenotype = normalizeSpeciesPhenotype(node.phenotype, group);
  const genes = normalizeSpeciesGenes(node.genes, group);
  const preferences = node.environmentalPreferences || {};
  const temperature = preferences.temperatureC || {};
  const precipitation = preferences.precipitationMmYr || {};
  const explicitTemperature = Number.isFinite(Number(temperature.min)) && Number.isFinite(Number(temperature.max))
    ? (Number(temperature.min) + Number(temperature.max)) / 2 : null;
  const explicitRain = Number.isFinite(Number(precipitation.min)) && Number.isFinite(Number(precipitation.max))
    ? (Number(precipitation.min) + Number(precipitation.max)) / 2 : null;
  const thermal = phenotype.thermoregulation || "unknown";
  const bodyPlanId = inferBodyPlanId({
    taxonomicGroup: group,
    bodyPlan: phenotype.bodyPlan || "",
    locomotion: phenotype.locomotion || "",
    habitat: phenotype.habitat || "",
    description: node.phenotypeDescription || ""
  });
  const quantitativeTraits = {
    bodyMassKg: bodyMassPrior(group, phenotype.bodySize),
    thermalOptimumC: explicitTemperature ?? (group === "microbe" ? 28 : group === "fungus" ? 18 : group === "plant" ? 20 : 16),
    thermalToleranceC: thermal === "endothermic" ? 34 : thermal === "ectothermic" ? 20 : group === "microbe" ? 32 : 24,
    moistureOptimumMmYr: explicitRain ?? 1050,
    moistureToleranceMmYr: group === "microbe" ? 2600 : 1750,
    dispersalKmPerMyr: dispersalPrior(group, phenotype.locomotion, phenotype.growthForm),
    generationTimeYears: group === "microbe" ? 0.001 : group === "fungus" ? 0.1 : group === "plant" ? 3 : 4,
    reproductiveOutput: group === "microbe" ? 1.5 : group === "plant" ? 1 : group === "fungus" ? 1.1 : 0.8
  };
  const profile = {
    name: String(node.name || node.label || "Unspecified lineage"),
    taxonomicGroup: group,
    phenotype,
    phenotypeDescription: String(node.phenotypeDescription || ""),
    genes,
    bodyPlanId,
    bodyPlanDescription: getBodyPlanDescription(bodyPlanId),
    environmentalPreferences: clone(preferences),
    quantitativeTraits,
    domestication: clone(node.domestication || { enabled: false, resources: [], description: "" }),
    uncertainty: {
      quantitativeTraits: "inferred-prior",
      phenotypeFields: Object.keys(phenotype).filter(key => !phenotype[key]),
      geneMarkers: genes.length ? "user-specified-markers" : "no-explicit-markers"
    }
  };
  if (random) {
    profile.quantitativeTraits.thermalOptimumC += random.normal() * 0.05;
    profile.quantitativeTraits.moistureOptimumMmYr = Math.max(0,
      profile.quantitativeTraits.moistureOptimumMmYr + random.normal() * 5);
  }
  return profile;
}

function summarizeDescendantGroups(graph, nodeId) {
  const nodes = new Map((graph.nodes || []).map(node => [node.id, node]));
  const pending = [nodeId], visited = new Set(), groups = new Set(), species = [];
  while (pending.length) {
    const id = pending.pop();
    if (visited.has(id)) continue;
    visited.add(id);
    const current = nodes.get(id);
    if (current?.type === "species") {
      groups.add(normalizeGroup(current.taxonomicGroup));
      species.push(current);
    }
    for (const edge of graph.edges || []) if (edge.from === id && nodes.has(edge.to)) pending.push(edge.to);
  }
  return { groups: [...groups], species };
}

function consensusProfile(speciesNodes, random) {
  if (!speciesNodes.length) {
    return makeProfile({ name: "Unspecified ancestral lineage", taxonomicGroup: "other" }, random);
  }
  const base = makeProfile(speciesNodes[0], random);
  const descendantProfiles = speciesNodes.map(node => makeProfile(node, random));
  const fields = phenotypeFieldsForGroup(base.taxonomicGroup);
  for (const field of fields) {
    const values = speciesNodes.map(node => normalizeSpeciesPhenotype(node.phenotype, base.taxonomicGroup)[field.id]).filter(Boolean);
    if (!values.length) {
      base.phenotype[field.id] = "";
      continue;
    }
    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
    base.phenotype[field.id] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  // An ancestor can occupy the union of descendant niches, not just the first
  // descendant's climate limits. Missing bounds remain open rather than becoming
  // invented hard constraints.
  const preferences = speciesNodes.map(node => node.environmentalPreferences || {});
  const aggregateBound = (group, bound, mode) => {
    const values = preferences.map(item => item[group]?.[bound]);
    if (values.some(value => value == null || !Number.isFinite(Number(value)))) return null;
    const numbers = values.map(Number);
    return mode === "min" ? Math.min(...numbers) : Math.max(...numbers);
  };
  const surfaces = new Set(preferences.map(item => item.surface || "any"));
  base.environmentalPreferences = {
    temperatureC: {
      min: aggregateBound("temperatureC", "min", "min"),
      max: aggregateBound("temperatureC", "max", "max")
    },
    precipitationMmYr: {
      min: aggregateBound("precipitationMmYr", "min", "min"),
      max: aggregateBound("precipitationMmYr", "max", "max")
    },
    surface: surfaces.size === 1 ? [...surfaces][0] : "any"
  };
  for (const key of Object.keys(base.quantitativeTraits)) {
    const values = descendantProfiles.map(item => Number(item.quantitativeTraits[key])).filter(Number.isFinite);
    if (!values.length) continue;
    if (key === "bodyMassKg" || key === "generationTimeYears" || key === "dispersalKmPerMyr") {
      base.quantitativeTraits[key] = Math.exp(values.reduce((sum, value) => sum + Math.log(Math.max(1e-12, value)), 0) / values.length);
    } else {
      base.quantitativeTraits[key] = values.reduce((sum, value) => sum + value, 0) / values.length;
    }
  }
  const sharedGenes = new Map();
  for (const marker of descendantProfiles[0].genes) sharedGenes.set(marker.geneId, marker.variantId);
  for (const profile of descendantProfiles.slice(1)) {
    const markers = new Map(profile.genes.map(marker => [marker.geneId, marker.variantId]));
    for (const [geneId, variantId] of sharedGenes) {
      if (markers.get(geneId) !== variantId) sharedGenes.delete(geneId);
    }
  }
  base.genes = [...sharedGenes].map(([geneId, variantId]) => ({ geneId, variantId }));
  base.name = "Unspecified ancestral " + base.taxonomicGroup;
  base.phenotypeDescription = "";
  base.domestication = { enabled: false, resources: [], description: "" };
  base.uncertainty.ancestralConsensus = "parsimony-like modal trait estimate; not a fossil observation";
  return base;
}

function prepareClimate(climate, mesh, maxAgeMyr) {
  const frames = Array.isArray(climate?.frames) ? climate.frames.slice() : [];
  const count = Number(mesh?.numCells);
  const offsets = mesh?.adjOffset, neighbors = mesh?.adjList, xyz = mesh?.xyz;
  if (!frames.length) throw new Error("The saved geological history has no paleoclimate frames.");
  if (!Number.isInteger(count) || count < 4 || !xyz || xyz.length < count * 3) {
    throw new Error("The saved geological mesh is missing its cell-centre coordinates.");
  }
  if (!offsets || !neighbors || offsets.length !== count + 1 || Number(offsets[0]) !== 0 ||
      Number(offsets[count]) > neighbors.length) {
    throw new Error("The saved geological mesh has no valid cell-adjacency graph for dispersal and geographic isolation.");
  }
  for (const frame of frames) {
    if (!frame?.temperatureDeciK || !frame?.precipitationMmYr ||
        frame.temperatureDeciK.length < count || frame.precipitationMmYr.length < count) {
      throw new Error("A paleoclimate frame is missing cell-resolved temperature or precipitation data.");
    }
  }
  const cells = new Array(count);
  for (let i = 0; i < count; i++) {
    const offset = i * 3;
    const length = Math.hypot(xyz[offset], xyz[offset + 1], xyz[offset + 2]) || 1;
    const x = xyz[offset] / length, y = xyz[offset + 1] / length, z = xyz[offset + 2] / length;
    cells[i] = {
      x, y, z,
      lon: Math.atan2(y, x) * 180 / Math.PI,
      lat: Math.asin(clamp(z, -1, 1)) * 180 / Math.PI
    };
  }
  let edgeAngleTotal = 0, edgeSampleCount = 0;
  for (let cellId = 0; cellId < count; cellId++) {
    const cell = cells[cellId];
    for (let p = offsets[cellId]; p < offsets[cellId + 1]; p++) {
      const neighborId = Number(neighbors[p]);
      if (neighborId < 0 || neighborId >= count || neighborId <= cellId) continue;
      const neighbor = cells[neighborId];
      const dot = clamp(cell.x * neighbor.x + cell.y * neighbor.y + cell.z * neighbor.z, -1, 1);
      edgeAngleTotal += Math.acos(dot);
      edgeSampleCount++;
    }
  }
  const averageCellEdgeRadians = edgeSampleCount ? edgeAngleTotal / edgeSampleCount :
    Math.sqrt(4 * Math.PI / count);

  const ordered = frames.map((frame, index) => ({
    frame,
    sourceIndex: index,
    ageMyr: clamp(maxAgeMyr - finite(frame.time), 0, maxAgeMyr)
  })).sort((a, b) => b.ageMyr - a.ageMyr);
  return { frames, ordered, count, offsets, neighbors, cells, averageCellEdgeRadians };
}

function nearestCell(meshData, longitude, latitude) {
  const lon = finite(longitude) * Math.PI / 180;
  const lat = finite(latitude) * Math.PI / 180;
  const x = Math.cos(lat) * Math.cos(lon);
  const y = Math.cos(lat) * Math.sin(lon);
  const z = Math.sin(lat);
  let best = -1, bestDot = -Infinity;
  for (let i = 0; i < meshData.count; i++) {
    const cell = meshData.cells[i];
    const dot = cell.x * x + cell.y * y + cell.z * z;
    if (dot > bestDot) {
      bestDot = dot;
      best = i;
    }
  }
  return best;
}

function habitatRequirement(profile) {
  const habitat = String(profile.phenotype.habitat || "").toLowerCase();
  if (/marine|ocean|pelagic|benthic|deep-sea/.test(habitat)) return "ocean";
  if (/terrestrial|arboreal|subterranean|soil|wood|alpine|aerial|intertidal/.test(habitat)) return "land";
  return "any";
}

function hardCellConflict(profile, frame, cellId) {
  const prefs = profile.environmentalPreferences || {};
  const temp = Number(frame.temperatureDeciK[cellId]) / 10 - 273.15;
  const rain = Number(frame.precipitationMmYr[cellId]);
  const surface = frame.surfaceType ? Number(frame.surfaceType[cellId]) : null;
  if (prefs.surface === "land" && surface !== 1) return "The pin is over ocean, but the species requires land.";
  if (prefs.surface === "ocean" && surface !== 0) return "The pin is over land, but the species requires ocean.";
  if (prefs.temperatureC?.min != null && temp < Number(prefs.temperatureC.min)) {
    return "The pin's temperature is below the species' specified minimum.";
  }
  if (prefs.temperatureC?.max != null && temp > Number(prefs.temperatureC.max)) {
    return "The pin's temperature exceeds the species' specified maximum.";
  }
  if (prefs.precipitationMmYr?.min != null && rain < Number(prefs.precipitationMmYr.min)) {
    return "The pin's precipitation is below the species' specified minimum.";
  }
  if (prefs.precipitationMmYr?.max != null && rain > Number(prefs.precipitationMmYr.max)) {
    return "The pin's precipitation exceeds the species' specified maximum.";
  }
  const habitat = habitatRequirement(profile);
  if (habitat === "land" && surface === 0) return "The selected habitat requires land, but the pin is over ocean.";
  if (habitat === "ocean" && surface === 1) return "The selected habitat requires ocean, but the pin is on land.";
  return "";
}

function cellSuitability(profile, frame, cellId, quantitativeTraits = profile.quantitativeTraits) {
  const prefs = profile.environmentalPreferences || {};
  const temp = Number(frame.temperatureDeciK[cellId]) / 10 - 273.15;
  const rain = Number(frame.precipitationMmYr[cellId]);
  const surface = frame.surfaceType ? Number(frame.surfaceType[cellId]) : null;
  if (prefs.surface === "land" && surface !== 1) return 0;
  if (prefs.surface === "ocean" && surface !== 0) return 0;
  if (prefs.temperatureC?.min != null && temp < Number(prefs.temperatureC.min)) return 0;
  if (prefs.temperatureC?.max != null && temp > Number(prefs.temperatureC.max)) return 0;
  if (prefs.precipitationMmYr?.min != null && rain < Number(prefs.precipitationMmYr.min)) return 0;
  if (prefs.precipitationMmYr?.max != null && rain > Number(prefs.precipitationMmYr.max)) return 0;
  const habitat = habitatRequirement(profile);
  if (habitat === "land" && surface === 0) return 0;
  if (habitat === "ocean" && surface === 1) return 0;

  const tolerance = Math.max(3, finite(quantitativeTraits.thermalToleranceC, 24));
  const thermal = Math.exp(-0.5 * Math.pow((temp - finite(quantitativeTraits.thermalOptimumC, 16)) / tolerance, 2));
  const rainTolerance = Math.max(200, finite(quantitativeTraits.moistureToleranceMmYr, 1750));
  const moisture = Math.exp(-0.5 * Math.pow((rain - finite(quantitativeTraits.moistureOptimumMmYr, 1050)) / rainTolerance, 2));
  const elevation = Number(frame.elevationMeters?.[cellId]) || 0;
  let elevationFit = 1;
  if (/alpine|montane/.test(String(profile.phenotype.habitat || ""))) elevationFit = clamp(elevation / 1400, 0.15, 1);
  if (/deep-sea/.test(String(profile.phenotype.habitat || ""))) elevationFit = surface === 0 ? 1 : 0;
  const rugged = Number(frame.ruggednessMeters?.[cellId]) || 0;
  const structure = profile.phenotype.bodyPlan;
  const terrainFit = /fossorial|subterranean/.test(String(profile.phenotype.locomotion || "")) ||
      /burrow/.test(String(profile.phenotype.bodyPlan || "")) ? clamp(0.3 + rugged / 5000, 0.25, 1) : 1;
  return clamp(thermal * moisture * elevationFit * terrainFit, 0, 1);
}

function profileExtinctionAge(graph, speciesId) {
  const node = (graph.nodes || []).find(item => item.id === speciesId);
  if (!node) return null;
  const extinction = (graph.edges || []).map(edge =>
    edge.from === speciesId ? (graph.nodes || []).find(item => item.id === edge.to) : null
  ).find(item => item?.type === "extinction");
  return extinction ? Number(extinction.ageMyr) : null;
}

function buildConstraintPlan(graph, maxAgeMyr, random, diagnostics) {
  const speciesNodes = graph.nodes.filter(node => node.type === "species");
  const divergenceNodes = graph.nodes.filter(node => node.type === "divergence");
  const incoming = new Map();
  for (const edge of graph.edges || []) incoming.set(edge.to, edge.from);
  const pinsBySpecies = new Map();
  for (const pin of graph.locationPins || []) {
    if (!pinsBySpecies.has(pin.speciesNodeId)) pinsBySpecies.set(pin.speciesNodeId, []);
    pinsBySpecies.get(pin.speciesNodeId).push(pin);
  }
  for (const pins of pinsBySpecies.values()) pins.sort((a, b) => b.ageMyr - a.ageMyr);

  for (const edge of graph.edges || []) {
    const source = graph.nodes.find(node => node.id === edge.from);
    const target = graph.nodes.find(node => node.id === edge.to);
    if (source?.type === "species" && target?.type === "species" &&
        normalizeGroup(source.taxonomicGroup) !== normalizeGroup(target.taxonomicGroup)) {
      diagnostics.errors.push({
        code: "incompatible-direct-ancestry",
        constraintNodeId: target.id,
        message: "A direct species-to-species lineage crosses major taxonomic groups (" +
          normalizeGroup(source.taxonomicGroup) + " to " + normalizeGroup(target.taxonomicGroup) +
          "). Insert an explicit divergence or revise the taxonomic-group constraints."
      });
    }
  }

  const divergenceGroups = new Map();
  for (const divergence of divergenceNodes) {
    const descendants = summarizeDescendantGroups(graph, divergence.id);
    if (descendants.groups.length > 1) {
      diagnostics.errors.push({
        code: "incompatible-common-ancestor",
        constraintNodeId: divergence.id,
        message: "A single ancestral lineage cannot connect different major taxonomic groups in this model: " + descendants.groups.join(", ") + "."
      });
    }
    divergenceGroups.set(divergence.id, descendants);
  }

  const groups = new Set(speciesNodes.map(node => normalizeGroup(node.taxonomicGroup)));
  const rootProfiles = new Map();
  for (const group of groups) {
    const candidates = speciesNodes.filter(node => normalizeGroup(node.taxonomicGroup) === group);
    rootProfiles.set(group, consensusProfile(candidates, random));
  }

  const lineages = [];
  for (const group of groups) {
    const id = "inferred-root-" + group;
    lineages.push({
      id, kind: "root-ancestor", generated: true, constraintNodeId: null,
      parentLineageId: null, parentSpeciesId: null,
      birthAgeMyr: maxAgeMyr, group,
      profile: clone(rootProfiles.get(group)),
      name: "Unspecified ancestral " + group,
      x: EVOLUTION_GRAPH_CANVAS_WIDTH / 2 + (lineages.length - (groups.size - 1) / 2) * 160
    });
  }

  for (const divergence of divergenceNodes) {
    const descendants = divergenceGroups.get(divergence.id);
    const group = normalizeGroup(descendants.groups[0] || "other");
    const parentConstraint = incoming.get(divergence.id);
    const parentLineageId = parentConstraint && parentConstraint !== "origin"
      ? ((graph.nodes.find(node => node.id === parentConstraint)?.type === "divergence")
        ? "inferred-ancestor-" + parentConstraint : parentConstraint)
      : "inferred-root-" + group;
    const parentNode = graph.nodes.find(node => node.id === parentConstraint);
    const profile = consensusProfile(descendants.species, random);
    lineages.push({
      id: "inferred-ancestor-" + divergence.id,
      kind: "divergence-ancestor", generated: true, constraintNodeId: divergence.id,
      parentLineageId, parentSpeciesId: parentNode?.type === "species" ? parentNode.id : parentLineageId,
      birthAgeMyr: Number(divergence.ageMyr), group, profile,
      name: "Inferred ancestor of " + (descendants.species[0]?.name || group + " descendants"),
      x: clamp(Number(divergence.x) || EVOLUTION_GRAPH_CANVAS_WIDTH / 2, 80, EVOLUTION_GRAPH_CANVAS_WIDTH - 80)
    });
  }

  for (const node of speciesNodes) {
    const pins = pinsBySpecies.get(node.id) || [];
    const seedAgeMyr = Math.max(Number(node.ageMyr) || 0, ...pins.map(pin => Number(pin.ageMyr) || 0));
    const parentConstraint = incoming.get(node.id);
    const parentNode = graph.nodes.find(item => item.id === parentConstraint);
    const group = normalizeGroup(node.taxonomicGroup);
    const parentLineageId = parentNode
      ? (parentNode.type === "divergence" ? "inferred-ancestor-" + parentNode.id : parentNode.id)
      : "inferred-root-" + group;
    const parentPlan = lineages.find(item => item.id === parentLineageId);
    const parentBirthAge = parentPlan ? parentPlan.birthAgeMyr : maxAgeMyr;
    if (seedAgeMyr > parentBirthAge + EPSILON) {
      diagnostics.errors.push({
        code: "pin-before-ancestry",
        constraintNodeId: node.id,
        message: "A dated pin for " + node.name + " is older than the lineage's specified ancestor exists."
      });
    }
    const parentExtinctionAgeMyr = parentNode?.type === "species"
      ? profileExtinctionAge(graph, parentNode.id) : null;
    if (parentExtinctionAgeMyr != null && seedAgeMyr < parentExtinctionAgeMyr - EPSILON) {
      diagnostics.errors.push({
        code: "descendant-after-explicit-extinction",
        constraintNodeId: node.id,
        parentConstraintNodeId: parentNode.id,
        message: "The required ancestor " + parentNode.name + " is explicitly extinct before " + node.name + " emerges."
      });
    }
    const extinctionAgeMyr = profileExtinctionAge(graph, node.id);
    const contradictoryPin = pins.find(pin => extinctionAgeMyr != null && Number(pin.ageMyr) < extinctionAgeMyr - EPSILON);
    if (contradictoryPin) {
      diagnostics.errors.push({
        code: "pin-after-extinction",
        pinId: contradictoryPin.id,
        constraintNodeId: node.id,
        message: "A dated pin for " + node.name + " occurs after its explicit extinction constraint."
      });
    }
    lineages.push({
      id: node.id, kind: "constrained-species", generated: false,
      constraintNodeId: node.id, parentLineageId, parentSpeciesId: parentNode?.type === "species" ? parentNode.id : parentLineageId,
      birthAgeMyr: seedAgeMyr, anchorAgeMyr: Number(node.ageMyr),
      group, profile: makeProfile(node, random),
      targetProfile: makeProfile(node, random),
      name: String(node.name || "Unnamed species"),
      colour: /^#[0-9a-f]{6}$/i.test(node.colour || "") ? node.colour : "#91b8c7",
      x: clamp(Number(node.x) || EVOLUTION_GRAPH_CANVAS_WIDTH / 2, 80, EVOLUTION_GRAPH_CANVAS_WIDTH - 80),
      pins: pins.map(pin => pin.id),
      extinctionAgeMyr
    });
  }
  return { lineages, pinsBySpecies };
}

function seedDistribution(profile, frame, meshData, random, options, preferredPins = []) {
  const abundance = new Float32Array(meshData.count);
  const suitability = new Float32Array(meshData.count);
  let suitable = 0;
  for (let i = 0; i < meshData.count; i++) {
    const value = cellSuitability(profile, frame, i);
    suitability[i] = value;
    if (value > 0.025) suitable++;
  }
  if (!suitable) return { abundance, suitability, suitableCells: 0 };

  const centers = [];
  for (const pin of preferredPins) {
    const cell = nearestCell(meshData, pin.lon, pin.lat);
    if (cell >= 0 && suitability[cell] > 0) centers.push(cell);
  }
  if (!centers.length) {
    const candidates = [];
    for (let i = 0; i < meshData.count; i++) {
      if (suitability[i] <= 0.08) continue;
      const cell = meshData.cells[i];
      candidates.push({ id: i, score: suitability[i] * (0.65 + random.next() * 0.7), x: cell.x, y: cell.y, z: cell.z });
    }
    candidates.sort((a, b) => b.score - a.score);
    const wanted = Math.min(Math.max(1, Number(options.founderPatches) || 3), Math.max(1, Math.ceil(suitable / 3)));
    for (const candidate of candidates) {
      if (centers.every(id => {
        const cell = meshData.cells[id];
        return cell.x * candidate.x + cell.y * candidate.y + cell.z * candidate.z < 0.45;
      })) centers.push(candidate.id);
      if (centers.length >= wanted) break;
    }
    if (!centers.length && candidates.length) centers.push(candidates[0].id);
  }
  const offsets = meshData.offsets, neighbors = meshData.neighbors;
  for (const center of centers) {
    const starting = 28 + random.next() * 45;
    abundance[center] = Math.max(abundance[center], starting);
    for (let p = offsets[center]; p < offsets[center + 1]; p++) {
      const neighbor = Number(neighbors[p]);
      if (neighbor >= 0 && neighbor < meshData.count && suitability[neighbor] > 0.06) {
        abundance[neighbor] = Math.max(abundance[neighbor], starting * 0.18 * suitability[neighbor]);
      }
    }
  }
  return { abundance, suitability, suitableCells: suitable };
}

function transferFounder(parent, profile, frame, meshData, fraction = 0.18) {
  const abundance = new Float32Array(meshData.count);
  if (!parent?.abundance) return abundance;
  for (let i = 0; i < meshData.count; i++) {
    if (parent.abundance[i] <= 0) continue;
    const suitability = cellSuitability(profile, frame, i);
    if (suitability <= 0) continue;
    const transferred = parent.abundance[i] * fraction * suitability;
    abundance[i] = transferred;
    parent.abundance[i] = Math.max(0, parent.abundance[i] - transferred);
  }
  return abundance;
}

function populationTotal(values) {
  let total = 0;
  for (let i = 0; i < values.length; i++) total += Math.max(0, Number(values[i]) || 0);
  return total;
}

function phenotypeFitnessScore(profile, lineage, frame, meshData, resources) {
  const candidate = { ...lineage, profile };
  let total = 0, score = 0;
  for (let cell = 0; cell < meshData.count; cell++) {
    const abundance = Math.max(0, Number(lineage.abundance[cell]) || 0);
    if (abundance <= 0.05) continue;
    const suitability = cellSuitability(profile, frame, cell, profile.quantitativeTraits);
    const food = foodAvailability(candidate, cell, resources);
    score += abundance * suitability * food;
    total += abundance;
  }
  return total > 0 ? score / total : 0.5;
}

function applyPhenotypeFunctionalEffects(profile, traitId, value) {
  const group = normalizeGroup(profile.taxonomicGroup);
  const quantitative = profile.quantitativeTraits;
  if (traitId === "bodySize") {
    const target = bodyMassPrior(group, value);
    quantitative.bodyMassKg = Math.sqrt(Math.max(1e-12, quantitative.bodyMassKg * target));
  } else if (traitId === "locomotion" || traitId === "growthForm" || traitId === "motility") {
    const target = dispersalPrior(group,
      traitId === "locomotion" ? value : profile.phenotype.locomotion,
      traitId === "growthForm" ? value : profile.phenotype.growthForm);
    quantitative.dispersalKmPerMyr = Math.sqrt(Math.max(0.01,
      quantitative.dispersalKmPerMyr * target));
  } else if (traitId === "thermoregulation") {
    const target = value === "endothermic" ? 34 : value === "ectothermic" ? 20 : 24;
    quantitative.thermalToleranceC = clamp(
      Math.sqrt(Math.max(1, quantitative.thermalToleranceC * target)), 2, 60
    );
  } else if (traitId === "reproduction") {
    const target = /binary-fission|budding|spores|spore-formation|fragmentation/.test(value) ? 1.35 :
      /live-bearing|viviparous/.test(value) ? 0.75 : 1;
    quantitative.reproductiveOutput = clamp(
      Math.sqrt(Math.max(0.05, quantitative.reproductiveOutput * target)), 0.05, 20
    );
  }
  if (traitId === "bodyPlan" || traitId === "locomotion" || traitId === "habitat") {
    profile.bodyPlanId = inferBodyPlanId({
      taxonomicGroup: group,
      bodyPlan: profile.phenotype.bodyPlan || "",
      locomotion: profile.phenotype.locomotion || "",
      habitat: profile.phenotype.habitat || "",
      description: profile.phenotypeDescription || ""
    });
    profile.bodyPlanDescription = getBodyPlanDescription(profile.bodyPlanId);
  }
}

function mutateProfile(profile, elapsedMyr, random, options, ageMyr, lineage, frame, meshData, resources, recordEvent) {
  if (elapsedMyr <= 0) return;
  const group = normalizeGroup(profile.taxonomicGroup);
  const fields = phenotypeFieldsForGroup(group);
  const mutableIds = new Set([
    "ecologicalRole", "bodySize", "bodyPlan", "locomotion", "feeding",
    "integument", "respiration", "thermoregulation", "reproduction",
    "sensorySystem", "growthForm", "nutrition", "motility", "metabolism",
    "carbonFixation", "dispersal", "habitat", "stressTolerance"
  ]);
  const mutationRate = clamp(Number(options.mutationRatePerMyr) || DEFAULT_OPTIONS.mutationRatePerMyr, 0, 0.05);
  const mutationProbability = 1 - Math.exp(-mutationRate * elapsedMyr);
  const candidates = fields.filter(field => mutableIds.has(field.id) && field.options.length > 1);
  if (candidates.length && random.next() < mutationProbability) {
    const field = candidates[random.integer(candidates.length)];
    const current = profile.phenotype[field.id] || "";
    const choices = field.options.filter(([id]) => id !== current);
    const next = choices[random.integer(choices.length)];
    if (next) {
      const candidate = clone(profile);
      candidate.phenotype[field.id] = next[0];
      applyPhenotypeFunctionalEffects(candidate, field.id, next[0]);
      const beforeFitness = phenotypeFitnessScore(profile, lineage, frame, meshData, resources);
      const afterFitness = phenotypeFitnessScore(candidate, lineage, frame, meshData, resources);
      const relativeChange = (afterFitness - beforeFitness) / Math.max(0.02, beforeFitness);
      const selectionProbability = clamp(1 / (1 + Math.exp(-relativeChange * 8)), 0.05, 0.95);
      if (random.next() < selectionProbability) {
        profile.phenotype[field.id] = next[0];
        profile.quantitativeTraits = candidate.quantitativeTraits;
        profile.bodyPlanId = candidate.bodyPlanId;
        profile.bodyPlanDescription = candidate.bodyPlanDescription;
        recordEvent(eventRecord("phenotypic-variation", ageMyr, {
          lineageId: lineage.id, speciesId: lineage.id,
          trait: field.id, from: current || "unspecified", to: next[0],
          relativeFitnessChange: Number(relativeChange.toFixed(4)),
          mechanism: "mutation-with-ecological-selection"
        }));
      } else {
        recordEvent(eventRecord("selection-against-variation", ageMyr, {
          lineageId: lineage.id, speciesId: lineage.id,
          trait: field.id, from: current || "unspecified", rejected: next[0],
          relativeFitnessChange: Number(relativeChange.toFixed(4)),
          mechanism: "local-habitat-and-resource-selection"
        }));
      }
    }
  }

  const quantitative = profile.quantitativeTraits;
  const driftScale = Math.sqrt(Math.max(0.01, elapsedMyr) / 10);
  const mutationScale = 0.025 * driftScale;
  const oldMass = quantitative.bodyMassKg;
  quantitative.bodyMassKg = Math.exp(clamp(Math.log(Math.max(1e-9, oldMass)) + random.normal() * mutationScale, -22, 18));
  quantitative.thermalOptimumC = clamp(quantitative.thermalOptimumC + random.normal() * 0.12 * driftScale, -80, 90);
  quantitative.thermalToleranceC = clamp(quantitative.thermalToleranceC + random.normal() * 0.06 * driftScale, 2, 60);
  quantitative.moistureOptimumMmYr = clamp(quantitative.moistureOptimumMmYr + random.normal() * 12 * driftScale, 0, 6000);
  quantitative.moistureToleranceMmYr = clamp(quantitative.moistureToleranceMmYr + random.normal() * 12 * driftScale, 100, 5000);
  quantitative.dispersalKmPerMyr = clamp(quantitative.dispersalKmPerMyr * Math.exp(random.normal() * 0.025 * driftScale), 0.1, 2500);
  quantitative.generationTimeYears = clamp(quantitative.generationTimeYears * Math.exp(random.normal() * 0.02 * driftScale), 0.000001, 10000);
  quantitative.reproductiveOutput = clamp(quantitative.reproductiveOutput * Math.exp(random.normal() * 0.025 * driftScale), 0.05, 20);
  recordEvent(eventRecord("quantitative-variation", ageMyr, {
    lineageId: lineage.id, speciesId: lineage.id,
    traits: clone(quantitative),
    mechanism: "continuous-heritable-trait-variation"
  }));

  const catalogue = geneCatalogForGroup(group);
  const geneRate = clamp(Number(options.geneMutationRatePerMyr) || DEFAULT_OPTIONS.geneMutationRatePerMyr, 0, 0.05);
  const geneProbability = 1 - Math.exp(-geneRate * elapsedMyr);
  for (const marker of profile.genes || []) {
    if (random.next() >= geneProbability) continue;
    const gene = catalogue.find(item => item.id === marker.geneId);
    if (!gene || gene.variants.length < 2) continue;
    const alternatives = gene.variants.filter(variant => variant.id !== marker.variantId);
    const next = alternatives[random.integer(alternatives.length)];
    const previous = marker.variantId;
    marker.variantId = next.id;
    recordEvent(eventRecord("genetic-variation", ageMyr, {
      lineageId: lineage.id, speciesId: lineage.id,
      geneId: marker.geneId, geneSymbol: gene.symbol,
      from: previous, to: next.id, mechanism: "candidate-locus-variant"
    }));
  }
  if (catalogue.length && (profile.genes || []).length < Math.min(10, catalogue.length) &&
      random.next() < 1 - Math.exp(-geneRate * elapsedMyr * 0.35)) {
    const existing = new Set((profile.genes || []).map(item => item.geneId));
    const choices = catalogue.filter(item => !existing.has(item.id));
    if (choices.length) {
      const gene = choices[random.integer(choices.length)];
      const variant = gene.variants[random.integer(gene.variants.length)];
      profile.genes.push({ geneId: gene.id, variantId: variant.id });
      recordEvent(eventRecord("genetic-variation", ageMyr, {
        lineageId: lineage.id, speciesId: lineage.id,
        geneId: gene.id, geneSymbol: gene.symbol, to: variant.id,
        mechanism: "candidate-locus-recruitment"
      }));
    }
  }
}

function adaptQuantitativeNiche(lineage, frame, meshData, elapsedMyr, ageMyr, recordEvent) {
  if (elapsedMyr <= 0) return;
  let total = 0, temperature = 0, rainfall = 0;
  for (let i = 0; i < meshData.count; i++) {
    const amount = lineage.abundance[i];
    if (amount <= 0.01) continue;
    total += amount;
    temperature += (Number(frame.temperatureDeciK[i]) / 10 - 273.15) * amount;
    rainfall += Number(frame.precipitationMmYr[i]) * amount;
  }
  if (total <= 0) return;
  const meanTemperature = temperature / total;
  const meanRainfall = rainfall / total;
  const traits = lineage.profile.quantitativeTraits;
  const rate = clamp(elapsedMyr * 0.0018, 0, 0.22);
  const oldTemperature = traits.thermalOptimumC;
  const oldRainfall = traits.moistureOptimumMmYr;
  traits.thermalOptimumC += (meanTemperature - traits.thermalOptimumC) * rate;
  traits.moistureOptimumMmYr += (meanRainfall - traits.moistureOptimumMmYr) * rate;
  if (Math.abs(traits.thermalOptimumC - oldTemperature) > 0.02 ||
      Math.abs(traits.moistureOptimumMmYr - oldRainfall) > 2) {
    recordEvent(eventRecord("niche-adaptation", ageMyr, {
      lineageId: lineage.id,
      meanOccupiedTemperatureC: Number(meanTemperature.toFixed(2)),
      meanOccupiedPrecipitationMmYr: Math.round(meanRainfall),
      thermalOptimumC: Number(traits.thermalOptimumC.toFixed(2)),
      moistureOptimumMmYr: Math.round(traits.moistureOptimumMmYr),
      mechanism: "selection-on-quantitative-niche-traits"
    }));
  }
}

function buildResourceFields(lineages, frame, meshData) {
  const count = meshData.count;
  const plant = new Float32Array(count);
  const animal = new Float32Array(count);
  const fungus = new Float32Array(count);
  const microbe = new Float32Array(count);
  const other = new Float32Array(count);
  const primaryProduction = new Float32Array(count);
  for (let cell = 0; cell < count; cell++) {
    const temperature = Number(frame.temperatureDeciK[cell]) / 10 - 273.15;
    const rain = Number(frame.precipitationMmYr[cell]);
    const thermal = Math.exp(-0.5 * Math.pow((temperature - 20) / 24, 2));
    const moisture = clamp(0.18 + rain / 2200, 0.18, 1.2);
    const land = Number(frame.surfaceType?.[cell]) === 1;
    const nutrientProxy = clamp(1 - Math.abs(Number(frame.elevationMeters?.[cell] || 0)) / 45000, 0.35, 1);
    primaryProduction[cell] = (land ? 18 : 13) * thermal * moisture * nutrientProxy;
  }
  for (const lineage of lineages) {
    if (!lineage.alive || !lineage.abundance) continue;
    const target = lineage.group === "plant" ? plant :
      lineage.group === "animal" ? animal :
      lineage.group === "fungus" ? fungus :
      lineage.group === "microbe" ? microbe : other;
    for (let cell = 0; cell < count; cell++) target[cell] += lineage.abundance[cell];
  }
  return { plant, animal, fungus, microbe, other, primaryProduction };
}

function feedingGuild(profile) {
  const explicit = String(profile.phenotype.feeding || "").toLowerCase();
  const role = String(profile.phenotype.ecologicalRole || "").toLowerCase();
  const value = explicit + " " + role;
  if (/carnivore|predator|insectivore|parasitoid/.test(value)) return "carnivore";
  if (/herbivore|grazer|browser|frugivore|granivore|nectarivore|pollinator/.test(value)) return "herbivore";
  if (/omnivore/.test(value)) return "omnivore";
  if (/scavenger|detritivore/.test(value)) return "detritivore";
  if (/parasite/.test(value)) return "parasite";
  return "generalist";
}

function foodAvailability(lineage, cell, resources) {
  if (lineage.group === "plant") return clamp(resources.primaryProduction[cell] / 22, 0.08, 1.2);
  if (lineage.group === "fungus") {
    return clamp((resources.plant[cell] * 0.18 + resources.animal[cell] * 0.12 +
      resources.primaryProduction[cell] * 0.12 + resources.microbe[cell] * 0.08) / 35, 0.06, 1.1);
  }
  if (lineage.group === "microbe") {
    const mode = String(lineage.profile.phenotype.metabolism || lineage.profile.phenotype.nutrition || "");
    const autotrophic = /auto|photo|chemo/.test(mode);
    const raw = autotrophic
      ? resources.primaryProduction[cell] * 0.55 + resources.plant[cell] * 0.08
      : resources.plant[cell] * 0.12 + resources.animal[cell] * 0.12 +
        resources.fungus[cell] * 0.14 + resources.microbe[cell] * 0.05 +
        resources.primaryProduction[cell] * 0.08;
    return clamp(raw / 30, 0.06, 1.15);
  }
  if (lineage.group === "animal") {
    const guild = feedingGuild(lineage.profile);
    if (guild === "herbivore") return clamp((resources.primaryProduction[cell] * 0.45 + resources.plant[cell] * 0.9) / 45, 0.035, 1.1);
    if (guild === "carnivore") return clamp((resources.animal[cell] + resources.fungus[cell] * 0.08) / 65, 0.025, 1.0);
    if (guild === "omnivore") return clamp((resources.primaryProduction[cell] * 0.32 +
      resources.plant[cell] * 0.45 + resources.animal[cell] * 0.4) / 60, 0.04, 1.1);
    if (guild === "detritivore") return clamp((resources.primaryProduction[cell] * 0.2 +
      resources.fungus[cell] * 0.3 + resources.microbe[cell] * 0.3) / 35, 0.035, 1.0);
    if (guild === "parasite") return clamp(resources.animal[cell] / 90, 0.02, 0.8);
    return clamp((resources.primaryProduction[cell] * 0.3 +
      resources.plant[cell] * 0.3 + resources.animal[cell] * 0.2) / 55, 0.035, 1.0);
  }
  return clamp((resources.primaryProduction[cell] + resources.plant[cell]) / 80, 0.04, 1);
}

function growPopulation(lineage, frame, meshData, resources, elapsedMyr, options) {
  const count = meshData.count;
  const old = lineage.abundance;
  const next = new Float32Array(count);
  const offsets = meshData.offsets, adjacent = meshData.neighbors;
  const traits = lineage.profile.quantitativeTraits;
  const radiusKm = clamp(Number(options.planetRadiusKm) || 6371, 100, 1e7);
  const cellStepKm = Math.max(0.01, meshData.averageCellEdgeRadians * radiusKm);
  const travelKm = Math.max(0, traits.dispersalKmPerMyr) * Math.max(0, elapsedMyr);
  const dispersalProgress = 1 - Math.exp(-travelKm / cellStepKm);
  const diffusion = clamp(Number(options.populationDiffusion) *
    (0.08 + 0.92 * dispersalProgress), 0.005, 0.58);
  const responseTime = clamp(52 / Math.max(0.25, traits.reproductiveOutput), 8, 180);
  const response = clamp(1 - Math.exp(-Math.max(0, elapsedMyr) / responseTime), 0.025, 0.88);
  const crowdingField = lineage.group === "plant" ? resources.plant :
    lineage.group === "animal" ? resources.animal :
    lineage.group === "fungus" ? resources.fungus :
    lineage.group === "microbe" ? resources.microbe : resources.other;
  for (let cell = 0; cell < count; cell++) {
    let neighborTotal = 0, degree = 0;
    for (let p = offsets[cell]; p < offsets[cell + 1]; p++) {
      const neighbor = Number(adjacent[p]);
      if (neighbor >= 0 && neighbor < count) {
        neighborTotal += old[neighbor];
        degree++;
      }
    }
    const neighborMean = degree ? neighborTotal / degree : old[cell];
    const dispersed = old[cell] * (1 - diffusion) + neighborMean * diffusion;
    const fit = cellSuitability(lineage.profile, frame, cell, traits);
    const food = foodAvailability(lineage, cell, resources);
    const competition = 1 / (1 + Math.max(0, crowdingField[cell] - old[cell]) / 360);
    const capacity = Number(options.baseCarryingCapacity) * fit * food * competition;
    const target = capacity * clamp(0.55 + traits.reproductiveOutput * 0.28, 0.5, 1.8);
    const value = dispersed + (target - dispersed) * response;
    next[cell] = fit < 0.008 ? value * Math.max(0, 1 - response * 1.8) : clamp(value, 0, 12000);
  }
  lineage.abundance = next;
}

function connectedPopulations(lineage, meshData, threshold = 1.5) {
  const count = meshData.count;
  const visited = new Uint8Array(count);
  const queue = new Int32Array(count);
  const components = [];
  const offsets = meshData.offsets, adjacent = meshData.neighbors;
  for (let start = 0; start < count; start++) {
    if (visited[start] || lineage.abundance[start] < threshold) continue;
    let head = 0, tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    const cells = [];
    let total = 0;
    while (head < tail) {
      const cell = queue[head++];
      cells.push(cell);
      total += lineage.abundance[cell];
      for (let p = offsets[cell]; p < offsets[cell + 1]; p++) {
        const neighbor = Number(adjacent[p]);
        if (neighbor < 0 || neighbor >= count || visited[neighbor] || lineage.abundance[neighbor] < threshold) continue;
        visited[neighbor] = 1;
        queue[tail++] = neighbor;
      }
    }
    if (cells.length >= 2) components.push({ cells, total });
  }
  components.sort((a, b) => b.total - a.total);
  return components;
}

function makeBranchProfile(parent, random) {
  const profile = clone(parent.profile);
  profile.name = "Divergent " + parent.name;
  const mutable = phenotypeFieldsForGroup(profile.taxonomicGroup)
    .filter(field => ["bodySize", "locomotion", "feeding", "integument", "respiration", "thermoregulation", "reproduction", "sensorySystem", "growthForm", "nutrition", "motility", "metabolism", "carbonFixation"].includes(field.id));
  if (mutable.length) {
    const field = mutable[random.integer(mutable.length)];
    if (field.options.length > 1) {
      const alternatives = field.options.filter(([id]) => id !== profile.phenotype[field.id]);
      const selected = alternatives[random.integer(alternatives.length)];
      if (selected) profile.phenotype[field.id] = selected[0];
    }
  }
  const catalogue = geneCatalogForGroup(profile.taxonomicGroup);
  if (catalogue.length && random.next() < 0.8) {
    const gene = catalogue[random.integer(catalogue.length)];
    const variant = gene.variants[random.integer(gene.variants.length)];
    const existing = (profile.genes || []).find(item => item.geneId === gene.id);
    if (existing) existing.variantId = variant.id;
    else profile.genes.push({ geneId: gene.id, variantId: variant.id });
  }
  profile.uncertainty = { ...(profile.uncertainty || {}), branchFounder: "inferred from an isolated geographic population" };
  return profile;
}

function potentialInteractions(first, second) {
  const interactions = [];
  const firstRole = String(first.profile.phenotype.ecologicalRole || "").toLowerCase();
  const secondRole = String(second.profile.phenotype.ecologicalRole || "").toLowerCase();
  const firstNutrition = String(first.profile.phenotype.nutrition || first.profile.phenotype.metabolism || "").toLowerCase();
  const secondNutrition = String(second.profile.phenotype.nutrition || second.profile.phenotype.metabolism || "").toLowerCase();
  const firstGuild = feedingGuild(first.profile);
  const secondGuild = feedingGuild(second.profile);
  const add = (source, target, interaction, basis) => {
    interactions.push({
      sourceId: source.id, targetId: target.id,
      sourceName: source.name, targetName: target.name,
      predatorId: ["predation", "herbivory", "detritivory", "parasitism"].includes(interaction) ? source.id : null,
      preyId: ["predation", "herbivory", "detritivory", "parasitism"].includes(interaction) ? target.id : null,
      interaction, basis
    });
  };

  const animalPlant = first.group === "animal" && second.group === "plant" ? [first, second] :
    second.group === "animal" && first.group === "plant" ? [second, first] : null;
  if (animalPlant) {
    const [animal, plant] = animalPlant;
    const guild = feedingGuild(animal.profile);
    const role = String(animal.profile.phenotype.ecologicalRole || "").toLowerCase();
    if (guild === "herbivore" || guild === "omnivore") {
      add(animal, plant, "herbivory", "feeding-guild-and-spatial-overlap");
    }
    if (/pollinator/.test(role) && /pollinator-resource|flower|nectar/.test(
      String(plant.profile.phenotype.ecologicalRole || "") + " " +
      String(plant.profile.phenotype.reproduction || "")
    )) {
      add(animal, plant, "pollination", "pollinator-role-and-plant-resource-trait");
    }
  }

  const animalAnimal = first.group === "animal" && second.group === "animal";
  if (animalAnimal) {
    if (firstGuild === "carnivore" || firstGuild === "omnivore") {
      add(first, second, "predation", "predatory-feeding-guild-and-spatial-overlap");
    }
    if (secondGuild === "carnivore" || secondGuild === "omnivore") {
      add(second, first, "predation", "predatory-feeding-guild-and-spatial-overlap");
    }
    if (firstGuild === "parasite") add(first, second, "parasitism", "parasitic-feeding-guild-and-spatial-overlap");
    if (secondGuild === "parasite") add(second, first, "parasitism", "parasitic-feeding-guild-and-spatial-overlap");
  }

  const fungusPlant = first.group === "fungus" && second.group === "plant" ? [first, second] :
    second.group === "fungus" && first.group === "plant" ? [second, first] : null;
  if (fungusPlant) {
    const [fungus, plant] = fungusPlant;
    if (/mycorrhizal|mutualist|endophyte|lichen-symbiont/.test(
      String(fungus.profile.phenotype.ecologicalRole || "") + " " + firstNutrition + " " + secondNutrition
    )) add(fungus, plant, "fungal-mutualism", "fungal-symbiosis-role-and-spatial-overlap");
    if (/plant-pathogen|parasite/.test(String(fungus.profile.phenotype.ecologicalRole || ""))) {
      add(fungus, plant, "plant-pathogenesis", "fungal-pathogen-role-and-spatial-overlap");
    }
  }

  const microbePlant = first.group === "microbe" && second.group === "plant" ? [first, second] :
    second.group === "microbe" && first.group === "plant" ? [second, first] : null;
  if (microbePlant) {
    const [microbe, plant] = microbePlant;
    const role = String(microbe.profile.phenotype.ecologicalRole || "").toLowerCase();
    if (/nitrogen-fixer|mutualist|photosymbiont/.test(role)) {
      add(microbe, plant, "microbial-mutualism", "microbial-symbiosis-role-and-spatial-overlap");
    } else if (/pathogen/.test(role)) {
      add(microbe, plant, "plant-pathogenesis", "microbial-pathogen-role-and-spatial-overlap");
    }
  }

  const animalDetritus = first.group === "animal" && ["fungus", "microbe"].includes(second.group) ? [first, second] :
    second.group === "animal" && ["fungus", "microbe"].includes(first.group) ? [second, first] : null;
  if (animalDetritus) {
    const [animal, detritus] = animalDetritus;
    if (feedingGuild(animal.profile) === "detritivore") {
      add(animal, detritus, "detritivory", "detritivore-guild-and-spatial-overlap");
    }
  }

  const fungusMicrobe = ["fungus", "microbe"].includes(first.group) && ["fungus", "microbe"].includes(second.group);
  if (fungusMicrobe && first.group !== second.group) {
    const decomposerA = /decomposer|saprotroph|mutualist/.test(firstRole + " " + firstNutrition);
    const decomposerB = /decomposer|saprotroph|mutualist/.test(secondRole + " " + secondNutrition);
    if (decomposerA && decomposerB) add(first, second, "microbial-resource-interaction", "shared-decomposition-niche");
  }
  return interactions;
}

function makeFoodWeb(lineages, meshData) {
  const links = [];
  const stride = meshData.count > 8000 ? 3 : 1;
  for (let firstIndex = 0; firstIndex < lineages.length; firstIndex++) {
    const first = lineages[firstIndex];
    for (let secondIndex = firstIndex + 1; secondIndex < lineages.length; secondIndex++) {
      const second = lineages[secondIndex];
      const possible = potentialInteractions(first, second);
      if (!possible.length) continue;
      let overlap = 0, union = 0;
      for (let cell = 0; cell < meshData.count; cell += stride) {
        const a = first.abundance[cell], b = second.abundance[cell];
        if (a > 0.5 || b > 0.5) union++;
        if (a > 0.5 && b > 0.5) overlap++;
      }
      if (!union) continue;
      const strength = overlap / union;
      if (strength < 0.025) continue;
      for (const item of possible) {
        links.push({
          ...item,
          spatialOverlap: Number(strength.toFixed(4)),
          confidence: Number((0.15 + Math.min(0.6, strength * 1.3)).toFixed(3)),
          evidence: "trait-based interaction hypothesis constrained by shared occupied cells"
        });
      }
    }
  }
  return links.sort((a, b) => b.confidence - a.confidence || b.spatialOverlap - a.spatialOverlap).slice(0, 240);
}

export function encodePopulation(values) {
  let maximum = 0, total = 0, occupiedCells = 0, nonzeroCells = 0;
  for (let i = 0; i < values.length; i++) {
    const value = Math.max(0, Number(values[i]) || 0);
    maximum = Math.max(maximum, value);
    total += value;
    if (value > 0.25) occupiedCells++;
    if (value > 0) nonzeroCells++;
  }
  const scale = maximum > 0 ? maximum / 65535 : 1;
  if (nonzeroCells < values.length * 0.58) {
    const indices = new Uint32Array(nonzeroCells);
    const packed = new Uint16Array(nonzeroCells);
    let cursor = 0;
    for (let i = 0; i < values.length; i++) {
      if (values[i] <= 0) continue;
      indices[cursor] = i;
      packed[cursor] = Math.round(clamp(values[i] / scale, 0, 65535));
      cursor++;
    }
    return {
      population: total, occupiedCells,
      cellPopulation: { encoding: "u16-sparse", indices, values: packed, scale }
    };
  }
  const packed = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) packed[i] = Math.round(clamp(values[i] / scale, 0, 65535));
  return { population: total, occupiedCells, cellPopulation: { encoding: "u16-dense", values: packed, scale } };
}

function snapshotLineage(lineage, meshData) {
  const encoded = encodePopulation(lineage.abundance);
  const components = connectedPopulations(lineage, meshData, 0.25);
  const populations = components.map((component, index) => {
    let x = 0, y = 0, z = 0;
    for (const cellId of component.cells) {
      const amount = Math.max(0, lineage.abundance[cellId]);
      const cell = meshData.cells[cellId];
      x += cell.x * amount;
      y += cell.y * amount;
      z += cell.z * amount;
    }
    const length = Math.hypot(x, y, z) || 1;
    return {
      id: lineage.id + "-population-" + (index + 1),
      name: "regional population " + (index + 1),
      population: Math.round(component.total),
      estimatedPopulation: component.total,
      cellCount: component.cells.length,
      centroid: {
        lon: Math.atan2(y, x) * 180 / Math.PI,
        lat: Math.asin(clamp(z / length, -1, 1)) * 180 / Math.PI
      }
    };
  });
  return {
    id: lineage.id, speciesId: lineage.id,
    parentSpeciesId: lineage.parentSpeciesId || null,
    parentLineageId: lineage.parentLineageId || null,
    name: lineage.name, colour: lineage.colour,
    taxonomicGroup: lineage.group,
    population: Math.round(encoded.population),
    estimatedPopulation: encoded.population,
    occupiedCells: encoded.occupiedCells,
    birthAgeMyr: lineage.birthAgeMyr,
    phenotype: clone(lineage.profile.phenotype),
    phenotypeDescription: lineage.profile.phenotypeDescription,
    genes: clone(lineage.profile.genes),
    quantitativeTraits: clone(lineage.profile.quantitativeTraits),
    bodyPlanId: lineage.profile.bodyPlanId,
    bodyPlanDescription: lineage.profile.bodyPlanDescription,
    populations,
    cellPopulation: encoded.cellPopulation
  };
}

function meanTemperature(frame, meshData, abundance) {
  let total = 0, sum = 0;
  for (let i = 0; i < meshData.count; i++) {
    const amount = abundance[i];
    if (amount <= 0) continue;
    sum += (Number(frame.temperatureDeciK[i]) / 10 - 273.15) * amount;
    total += amount;
  }
  return total > 0 ? sum / total : null;
}

function fingerprintGeologicalMesh(mesh) {
  const arrays = [
    ["xyz", mesh?.xyz],
    ["adjOffset", mesh?.adjOffset],
    ["adjList", mesh?.adjList]
  ];
  const count = Number(mesh?.numCells);
  if (!Number.isInteger(count) || count < 1 ||
      arrays.some(([, values]) => !values || typeof values.length !== "number")) return null;
  let hash = 2166136261;
  const feed = value => {
    const text = String(value);
    hash ^= text.length;
    hash = Math.imul(hash, 16777619);
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    hash ^= 255;
    hash = Math.imul(hash, 16777619);
  };
  feed(count);
  for (const [name, values] of arrays) {
    feed(name);
    feed(values.length);
    for (let i = 0; i < values.length; i++) feed(Number(values[i]));
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function fingerprintInputs(graph, climate, meshData, maxAgeMyr) {
  let hash = hashString(JSON.stringify({
    graph,
    maxAgeMyr,
    frameTimes: climate.frames.map(frame => finite(frame.time)),
    meshCells: meshData.count
  }));
  const feed = value => { hash ^= Number(value) | 0; hash = Math.imul(hash, 16777619); };
  for (const frame of climate.frames) {
    const step = Math.max(1, Math.floor(frame.temperatureDeciK.length / 97));
    for (let i = 0; i < frame.temperatureDeciK.length; i += step) {
      feed(frame.temperatureDeciK[i]);
      feed(frame.precipitationMmYr[i]);
      feed(frame.surfaceType?.[i] ?? -1);
    }
  }
  for (let i = 0; i < meshData.count * 3; i += Math.max(1, Math.floor(meshData.count * 3 / 97))) feed(meshData.cells[Math.floor(i / 3)][["x", "y", "z"][i % 3]]);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function fingerprintEvolutionInputs(graph, climate, mesh, maxAgeMyr) {
  const span = Math.max(1, finite(maxAgeMyr, graph?.maxAgeMyr || 300));
  const data = prepareClimate(climate, mesh, span);
  return fingerprintInputs(graph, climate, data, span);
}

function collectTimeline(graph, meshData, maxAgeMyr) {
  const ages = new Set();
  for (const item of meshData.ordered) ages.add(Number(item.ageMyr.toFixed(6)));
  for (const node of graph.nodes || []) ages.add(Number(clamp(node.ageMyr, 0, maxAgeMyr).toFixed(6)));
  for (const pin of graph.locationPins || []) ages.add(Number(clamp(pin.ageMyr, 0, maxAgeMyr).toFixed(6)));
  ages.add(0);
  ages.add(Number(maxAgeMyr.toFixed(6)));
  return [...ages].sort((a, b) => b - a);
}

function populationCanReachPin(lineage, targetCell, frame, meshData, maximumDistanceKm, radiusKm) {
  if (lineage.abundance[targetCell] >= 0.25) return true;
  if (!(maximumDistanceKm > 0)) return false;
  const cellStepKm = Math.max(0.01, meshData.averageCellEdgeRadians * radiusKm);
  const maximumSteps = Math.max(0, Math.min(meshData.count, Math.floor(maximumDistanceKm / cellStepKm)));
  if (!maximumSteps) return false;
  const visited = new Uint8Array(meshData.count);
  const steps = new Uint16Array(meshData.count);
  const queue = new Int32Array(meshData.count);
  let head = 0, tail = 0;
  for (let cell = 0; cell < meshData.count; cell++) {
    if (lineage.abundance[cell] < 0.25) continue;
    visited[cell] = 1;
    queue[tail++] = cell;
  }
  while (head < tail) {
    const cell = queue[head++];
    const depth = steps[cell];
    if (depth >= maximumSteps) continue;
    for (let p = meshData.offsets[cell]; p < meshData.offsets[cell + 1]; p++) {
      const neighbor = Number(meshData.neighbors[p]);
      if (neighbor < 0 || neighbor >= meshData.count || visited[neighbor]) continue;
      if (cellSuitability(lineage.profile, frame, neighbor) <= 0.005) continue;
      if (neighbor === targetCell) return true;
      visited[neighbor] = 1;
      steps[neighbor] = depth + 1;
      queue[tail++] = neighbor;
    }
  }
  return false;
}

function applyPinnedOccurrence(lineage, pin, cellId, frame, meshData, options, recordEvent, inferredColonization = false) {
  const conflict = hardCellConflict(lineage.profile, frame, cellId);
  if (conflict) return conflict;
  lineage.abundance[cellId] = Math.max(lineage.abundance[cellId], Number(options.pinPopulation) || 24);
  const cell = meshData.cells[cellId];
  recordEvent(eventRecord("hard-occurrence", pin.ageMyr, {
    lineageId: lineage.id, speciesId: lineage.id, pinId: pin.id,
    longitude: Number(pin.lon), latitude: Number(pin.lat),
    cellId, cellLongitude: Number(cell.lon.toFixed(3)), cellLatitude: Number(cell.lat.toFixed(3)),
    mechanism: inferredColonization ? "independent-colonization-hypothesis" : "dispersal-front-observation",
    inferredColonization
  }));
  return "";
}

function createLineage(plan, parent, frame, meshData, random, options, generatedIndex) {
  const profile = clone(plan.profile);
  let abundance = parent
    ? transferFounder(parent, profile, frame, meshData, plan.kind === "constrained-species" ? 0.22 : 0.14)
    : new Float32Array(meshData.count);
  if (!parent || populationTotal(abundance) < 0.1) {
    const preferredPins = (plan.pins || []).map(id => graphPinLookup.get(id)).filter(pin =>
      pin && Math.abs(Number(pin.ageMyr) - Number(plan.birthAgeMyr)) < 1e-4
    );
    const seeded = seedDistribution(profile, frame, meshData, random, options, preferredPins);
    if (populationTotal(seeded.abundance) > populationTotal(abundance)) abundance = seeded.abundance;
  }
  const parentAge = parent?.birthAgeMyr ?? null;
  const x = Number.isFinite(Number(plan.x)) ? Number(plan.x) :
    clamp((parent?.x ?? EVOLUTION_GRAPH_CANVAS_WIDTH / 2) + (generatedIndex % 2 ? 140 : -140), 80, EVOLUTION_GRAPH_CANVAS_WIDTH - 80);
  return {
    id: plan.id, kind: plan.kind, generated: plan.generated === true,
    constraintNodeId: plan.constraintNodeId || null,
    parentLineageId: parent?.id || null,
    parentSpeciesId: parent?.id || null,
    group: plan.group, profile, name: plan.name || profile.name,
    colour: plan.colour || "#91b8c7",
    x, birthAgeMyr: Number(plan.birthAgeMyr),
    anchorAgeMyr: plan.anchorAgeMyr == null ? null : Number(plan.anchorAgeMyr),
    extinctionAgeMyr: plan.extinctionAgeMyr == null ? null : Number(plan.extinctionAgeMyr),
    abundance, alive: true, lowPopulationSteps: 0,
    isolationMyr: 0, speciationCooldown: 0,
    firstRecordedAgeMyr: Number(plan.birthAgeMyr),
    lastRecordedAgeMyr: Number(plan.birthAgeMyr),
    maximumPopulation: populationTotal(abundance),
    totalVariations: 0,
    sourceParentAgeMyr: parentAge
  };
}

let graphPinLookup = new Map();

export function runEvolutionaryReconstruction(graph, climate, mesh, requestedOptions = {}, onProgress = () => {}) {
  const options = { ...DEFAULT_OPTIONS, ...(requestedOptions || {}) };
  const maxAgeMyr = Math.max(1, finite(graph?.maxAgeMyr, 300));
  const diagnostics = { errors: [], warnings: [], notes: [] };
  const validation = validateEvolutionGraph(graph);
  for (const message of validation.errors) diagnostics.errors.push({ code: "invalid-lineage-graph", message });

  // Validate the taxonomy on both sides of every explicit divergence before any
  // later early-return. This is a hard ancestry constraint, not a profile prior.
  const speciesById = new Map((graph?.nodes || [])
    .filter(node => node.type === "species")
    .map(node => [node.id, node]));
  const divergences = (graph?.nodes || []).filter(node => node.type === "divergence");
  for (const divergence of divergences) {
    const incomingEdge = (graph.edges || []).find(edge => edge.to === divergence.id);
    const parentSpecies = speciesById.get(incomingEdge?.from);
    if (!parentSpecies) continue;
    const descendants = summarizeDescendantGroups(graph, divergence.id);
    const incompatibleGroups = descendants.groups.filter(group =>
      normalizeGroup(group) !== normalizeGroup(parentSpecies.taxonomicGroup)
    );
    if (incompatibleGroups.length && !diagnostics.errors.some(error =>
      error.code === "incompatible-ancestor-group" && error.constraintNodeId === divergence.id
    )) {
      diagnostics.errors.push({
        code: "incompatible-ancestor-group",
        constraintNodeId: divergence.id,
        parentConstraintNodeId: parentSpecies.id,
        message: "The lineage entering this divergence is " + normalizeGroup(parentSpecies.taxonomicGroup) +
          ", but its descendants require " + incompatibleGroups.join(", ") +
          ". Major taxonomic transitions cannot be inferred across unrelated kingdoms or domains."
      });
    }
  }

  if (!graph || !Array.isArray(graph.nodes) || !graph.nodes.some(node => node.type === "species")) {
    diagnostics.errors.push({ code: "no-species-constraints", message: "Add at least one constrained species before reconstructing evolution." });
  }
  let meshData;
  try {
    meshData = prepareClimate(climate, mesh, maxAgeMyr);
  } catch (error) {
    diagnostics.errors.push({ code: "geological-data-unavailable", message: error.message });
    return { simulation: null, diagnostics };
  }
  if (diagnostics.errors.length) return { simulation: null, diagnostics };

  const random = createRandom(String(options.seed || "world-generator-evolution") + "|" + String(graph.planetId || ""));
  graphPinLookup = new Map((graph.locationPins || []).map(pin => [pin.id, pin]));
  const plan = buildConstraintPlan(graph, maxAgeMyr, random, diagnostics);
  const pinCells = new Map();
  for (const pin of graph.locationPins || []) {
    const species = graph.nodes.find(node => node.id === pin.speciesNodeId);
    const profile = species ? makeProfile(species, random) : null;
    if (!profile) continue;
    const { frame } = nearestFrame(meshData.frames, pin.ageMyr, maxAgeMyr);
    const cellId = nearestCell(meshData, pin.lon, pin.lat);
    pinCells.set(pin.id, cellId);
    const conflict = hardCellConflict(profile, frame, cellId);
    if (conflict) diagnostics.errors.push({
      code: "environmental-pin-conflict", pinId: pin.id, constraintNodeId: species.id,
      ageMyr: pin.ageMyr, longitude: pin.lon, latitude: pin.lat, message: conflict
    });
    const distance = nearestFrame(meshData.frames, pin.ageMyr, maxAgeMyr).distanceMyr;
    if (distance > Math.max(0.1, maxAgeMyr / Math.max(1, climate.frames.length - 1))) {
      diagnostics.warnings.push({
        code: "coarse-paleoclimate-time-resolution", pinId: pin.id, ageMyr: pin.ageMyr,
        message: "The pin falls between widely spaced paleoclimate frames; suitability is evaluated against the nearest archived frame."
      });
    }
  }
  if (diagnostics.errors.length) return { simulation: null, diagnostics };

  const timeline = collectTimeline(graph, meshData, maxAgeMyr);
  if (timeline.length > 5000) {
    diagnostics.errors.push({ code: "timeline-too-dense", message: "The reconstruction timeline exceeds 5,000 geological samples. Reduce the archived frame count or simplify the constraints." });
    return { simulation: null, diagnostics };
  }
  const scheduled = plan.lineages.slice().sort((a, b) =>
    b.birthAgeMyr - a.birthAgeMyr ||
    (a.kind === "root-ancestor" ? -1 : b.kind === "root-ancestor" ? 1 : 0)
  );
  const runtime = new Map();
  const lineageById = new Map();
  const lastOccurrenceAgeBySpecies = new Map();
  const active = [];
  const events = [];
  const eventCounts = new Map();
  const maximumEvents = Math.max(0, Math.floor(finite(options.maxEvents, DEFAULT_OPTIONS.maxEvents)));
  let totalEventCount = 0;
  let eventCursor = 0;
  function recordEvent(event) {
    totalEventCount++;
    eventCounts.set(event.type, (eventCounts.get(event.type) || 0) + 1);
    if (maximumEvents <= 0) return;
    if (events.length < maximumEvents) events.push(event);
    else {
      events[eventCursor] = event;
      eventCursor = (eventCursor + 1) % maximumEvents;
    }
  }
  const snapshots = [];
  const snapshotBudgetBytes = Math.max(0, finite(options.maxSnapshotBytes, DEFAULT_OPTIONS.maxSnapshotBytes));
  let storedPopulationBytes = 0;
  const inferredNodes = [];
  const inferredEdges = [];
  let generatedBranches = 0;
  let generatedLineageCount = 0;
  let previousAge = timeline[0];
  const stepPopulationTotals = [];
  let appliedPinIds = new Set();

  function registerLineage(lineage, planItem) {
    runtime.set(lineage.id, lineage);
    lineageById.set(lineage.id, lineage);
    if (lineage.kind === "constrained-species") {
      lastOccurrenceAgeBySpecies.set(lineage.id, lineage.birthAgeMyr);
    }
    active.push(lineage);
    if (lineage.generated) {
      generatedLineageCount++;
      inferredNodes.push({
        id: lineage.id, label: lineage.name, name: lineage.name,
        ageMyr: lineage.birthAgeMyr, x: lineage.x,
        colour: lineage.colour, kind: lineage.kind,
        taxonomicGroup: lineage.group, phenotype: clone(lineage.profile.phenotype),
        genes: clone(lineage.profile.genes)
      });
      if (lineage.parentLineageId) inferredEdges.push({ from: lineage.parentLineageId, to: lineage.id, kind: "inferred" });
      else inferredEdges.push({ from: "origin", to: lineage.id, kind: "inferred" });
    } else if (lineage.parentLineageId && lineage.parentLineageId.startsWith("inferred-")) {
      inferredEdges.push({ from: lineage.parentLineageId, to: lineage.id, kind: "inferred" });
    }
    if (planItem?.kind === "constrained-species") {
      recordEvent(eventRecord("species-anchor", lineage.birthAgeMyr, {
        lineageId: lineage.id, constraintNodeId: planItem.constraintNodeId,
        name: lineage.name, taxonomicGroup: lineage.group,
        parentLineageId: lineage.parentLineageId,
        mechanism: "graph-constrained-species"
      }));
    } else if (lineage.generated) {
      recordEvent(eventRecord(lineage.kind === "root-ancestor" ? "inferred-ancestor" : "ancestral-divergence", lineage.birthAgeMyr, {
        lineageId: lineage.id, name: lineage.name, taxonomicGroup: lineage.group,
        parentLineageId: lineage.parentLineageId,
        mechanism: "constraint-reconstruction"
      }));
    }
  }

  function activateAtAge(age, frame) {
    const due = scheduled.filter(item => !runtime.has(item.id) && Math.abs(Number(item.birthAgeMyr) - age) < 1e-4);
    for (const item of due) {
      const parent = item.parentLineageId ? runtime.get(item.parentLineageId) : null;
      if (item.parentLineageId && (!parent || !parent.alive)) {
        diagnostics.errors.push({
          code: "missing-ancestral-population", constraintNodeId: item.constraintNodeId,
          ageMyr: age, message: "The required ancestor of " + item.name + " is absent or extinct at its emergence date."
        });
        continue;
      }
      const lineage = createLineage(item, parent, frame, meshData, random, options, generatedLineageCount);
      if (item.anchorAgeMyr != null && item.anchorAgeMyr < item.birthAgeMyr - EPSILON) {
        lineage.targetProfile = clone(item.profile);
      }
      registerLineage(lineage, item);
    }
  }

  function applyPinsAtAge(age, frame) {
    const currentPins = (graph.locationPins || []).filter(pin =>
      !appliedPinIds.has(pin.id) && Math.abs(Number(pin.ageMyr) - age) <= 1e-4
    );
    for (const pin of currentPins) {
      const lineage = runtime.get(pin.speciesNodeId);
      const cellId = pinCells.get(pin.id);
      if (!lineage || !lineage.alive || cellId == null || cellId < 0) continue;
      const previousOccurrenceAge = lastOccurrenceAgeBySpecies.get(lineage.id) ?? lineage.birthAgeMyr;
      const elapsedSinceOccurrence = Math.max(0, previousOccurrenceAge - age);
      const radiusKm = clamp(Number(options.planetRadiusKm) || 6371, 100, 1e7);
      const dispersalDistanceKm = Math.max(0, lineage.profile.quantitativeTraits.dispersalKmPerMyr) * elapsedSinceOccurrence;
      const naturallyReachable = populationCanReachPin(
        lineage, cellId, frame, meshData, dispersalDistanceKm, radiusKm
      );
      const inferredColonization = !naturallyReachable;
      if (inferredColonization) {
        diagnostics.warnings.push({
          code: "pin-requires-unmodeled-colonization",
          pinId: pin.id,
          constraintNodeId: lineage.id,
          ageMyr: age,
          dispersalDistanceKm: Number(dispersalDistanceKm.toFixed(2)),
          message: "The required occurrence lies outside the population's modeled dispersal reach from its previous dated occurrence. The solver preserves the hard pin by inferring an independent or unsampled colonization event; the route is not resolved by this model."
        });
      }
      const conflict = applyPinnedOccurrence(
        lineage, pin, cellId, frame, meshData, options, recordEvent, inferredColonization
      );
      if (conflict) {
        diagnostics.errors.push({ code: "environmental-pin-conflict", pinId: pin.id, constraintNodeId: pin.speciesNodeId, ageMyr: age, message: conflict });
      } else {
        appliedPinIds.add(pin.id);
        lastOccurrenceAgeBySpecies.set(lineage.id, age);
      }
    }
  }

  function reapplySpeciesAnchors(age) {
    for (const item of scheduled) {
      if (item.kind !== "constrained-species" || Math.abs(Number(item.anchorAgeMyr) - age) > 1e-4) continue;
      const lineage = runtime.get(item.id);
      if (!lineage || !lineage.alive || !lineage.targetProfile) continue;
      lineage.profile = clone(lineage.targetProfile);
      lineage.targetProfile = null;
      lineage.name = item.name;
      recordEvent(eventRecord("phenotype-anchor", age, {
        lineageId: lineage.id, constraintNodeId: item.constraintNodeId,
        phenotype: clone(lineage.profile.phenotype), genes: clone(lineage.profile.genes),
        mechanism: "user-specified-trait-anchor"
      }));
    }
  }

  function branchIsolatedPopulations(age, elapsedMyr, frame) {
    if (generatedBranches >= Number(options.maxGeneratedBranches) ||
        active.length >= Number(options.maxLineages)) return;
    const candidates = active.filter(lineage =>
      lineage.alive && populationTotal(lineage.abundance) > 18 &&
      lineage.speciationCooldown <= 0
    );
    for (const parent of candidates) {
      if (generatedBranches >= Number(options.maxGeneratedBranches) ||
          active.length >= Number(options.maxLineages)) break;
      const components = connectedPopulations(parent, meshData);
      if (components.length < 2) {
        parent.isolationMyr = Math.max(0, parent.isolationMyr - elapsedMyr * 0.5);
        continue;
      }
      parent.isolationMyr += elapsedMyr;
      if (parent.isolationMyr < Number(options.speciationIsolationMyr)) continue;
      const component = components[components.length - 1];
      if (component.total < 8 || component.cells.length < 2) continue;
      const childAbundance = new Float32Array(meshData.count);
      for (const cell of component.cells) {
        childAbundance[cell] = parent.abundance[cell];
        parent.abundance[cell] = 0;
      }
      const profile = makeBranchProfile(parent, random);
      const childNumber = generatedBranches + 1;
      const id = "branch-" + hashString(parent.id + "|" + age + "|" + childNumber + "|" + String(options.seed)).toString(36);
      const side = childNumber % 2 ? 1 : -1;
      const lineage = {
        id, kind: "isolated-offshoot", generated: true,
        constraintNodeId: null, parentLineageId: parent.id, parentSpeciesId: parent.id,
        group: parent.group, profile,
        name: profile.name + " " + childNumber,
        colour: parent.colour || "#a9c39b",
        x: clamp(parent.x + side * (150 + (childNumber % 4) * 70), 80, EVOLUTION_GRAPH_CANVAS_WIDTH - 80),
        birthAgeMyr: age, anchorAgeMyr: null,
        extinctionAgeMyr: null, abundance: childAbundance,
        alive: true, lowPopulationSteps: 0,
        isolationMyr: 0, speciationCooldown: Number(options.speciationIsolationMyr) * 0.65,
        firstRecordedAgeMyr: age, lastRecordedAgeMyr: age,
        maximumPopulation: component.total, totalVariations: 1,
        sourceParentAgeMyr: parent.birthAgeMyr
      };
      active.push(lineage);
      runtime.set(id, lineage);
      lineageById.set(id, lineage);
      inferredNodes.push({
        id, label: lineage.name, name: lineage.name,
        ageMyr: age, x: lineage.x, colour: lineage.colour,
        kind: "isolated-offshoot", taxonomicGroup: lineage.group,
        phenotype: clone(profile.phenotype), genes: clone(profile.genes)
      });
      inferredEdges.push({ from: parent.id, to: id, kind: "inferred" });
      generatedBranches++;
      parent.isolationMyr = 0;
      parent.speciationCooldown = Number(options.speciationIsolationMyr) * 0.55;
      parent.totalVariations++;
      const variation = eventRecord("geographic-speciation", age, {
        lineageId: id, parentLineageId: parent.id,
        name: lineage.name, isolatedCells: component.cells.length,
        isolatedPopulation: Math.round(component.total),
        isolationDurationMyr: Number(options.speciationIsolationMyr),
        mechanism: "allopatric-isolation-and-founder-effect"
      });
      recordEvent(variation);
    }
  }

  function saveSnapshot(age, frame) {
    const living = active.filter(lineage => lineage.alive && populationTotal(lineage.abundance) > 0.05);
    const lineages = living.map(lineage => snapshotLineage(lineage, meshData));
    const snapshotBytes = lineages.reduce((sum, lineage) => {
      const field = lineage.cellPopulation;
      return sum + (field?.values?.byteLength || 0) + (field?.indices?.byteLength || 0);
    }, 0);
    if (storedPopulationBytes + snapshotBytes > snapshotBudgetBytes) {
      diagnostics.errors.push({
        code: "snapshot-memory-limit",
        estimatedStoredBytes: storedPopulationBytes + snapshotBytes,
        maximumStoredBytes: snapshotBudgetBytes,
        ageMyr: age,
        message: "The reconstructed population fields exceed the configured snapshot storage budget. Reduce the number of geological time steps, geological cells, or maximum lineages, or increase the explicit snapshot budget."
      });
      return null;
    }
    storedPopulationBytes += snapshotBytes;
    const totals = lineages.reduce((sum, item) => sum + item.estimatedPopulation, 0);
    const occupiedCells = new Set();
    for (const lineage of living) {
      for (let i = 0; i < meshData.count; i++) if (lineage.abundance[i] > 0.5) occupiedCells.add(i);
      lineage.lastRecordedAgeMyr = age;
      lineage.maximumPopulation = Math.max(lineage.maximumPopulation, populationTotal(lineage.abundance));
    }
    const foodWeb = makeFoodWeb(living, meshData);
    const meanTemperature = totals > 0
      ? living.reduce((sum, lineage) => sum + (meanTemperatureFor(lineage, frame) || 0) * populationTotal(lineage.abundance), 0) / totals
      : null;
    snapshots.push({
      ageMyr: age,
      lineages,
      foodWeb,
      community: {
        speciesRichness: living.length,
        generatedLineages: living.filter(item => !graph.nodes.some(node => node.id === item.id)).length,
        totalEstimatedPopulation: totals,
        occupiedGeologicalCells: occupiedCells.size,
        meanPopulationTemperatureC: meanTemperature == null ? null : Number(meanTemperature.toFixed(2)),
        trophicLinks: foodWeb.filter(link =>
          ["herbivory", "predation", "detritivory", "parasitism"].includes(link.interaction)
        ).length,
        ecologicalInteractions: foodWeb.length
      }
    });
    stepPopulationTotals.push({ ageMyr: age, lineages: living.length, estimatedPopulation: totals });
    return new Set(living.map(item => item.id));
  }

  function meanTemperatureFor(lineage, frame) {
    let sum = 0, total = 0;
    for (let i = 0; i < meshData.count; i++) {
      const amount = lineage.abundance[i];
      if (amount <= 0) continue;
      sum += (Number(frame.temperatureDeciK[i]) / 10 - 273.15) * amount;
      total += amount;
    }
    return total > 0 ? sum / total : null;
  }

  for (let step = 0; step < timeline.length; step++) {
    const age = timeline[step];
    const { frame } = nearestFrame(meshData.frames, age, maxAgeMyr);
    const elapsedMyr = step === 0 ? 0 : Math.max(0, previousAge - age);
    activateAtAge(age, frame);

    if (elapsedMyr > 0) {
      const livingBefore = active.filter(lineage => lineage.alive && age < lineage.birthAgeMyr - EPSILON);
      for (const lineage of livingBefore) {
        if (lineage.speciationCooldown > 0) lineage.speciationCooldown = Math.max(0, lineage.speciationCooldown - elapsedMyr);
        adaptQuantitativeNiche(lineage, frame, meshData, elapsedMyr, age, recordEvent);
      }
      const resources = buildResourceFields(livingBefore, frame, meshData);
      for (const lineage of livingBefore) {
        const beforeCount = totalEventCount;
        mutateProfile(lineage.profile, elapsedMyr, random, options, age, lineage, frame, meshData, resources, recordEvent);
        lineage.totalVariations += totalEventCount - beforeCount;
      }
      for (const lineage of livingBefore) growPopulation(lineage, frame, meshData, resources, elapsedMyr, options);
      branchIsolatedPopulations(age, elapsedMyr, frame);
    }

    reapplySpeciesAnchors(age);
    applyPinsAtAge(age, frame);

    for (const lineage of active) {
      if (!lineage.alive || lineage.extinctionAgeMyr == null) continue;
      if (age < lineage.extinctionAgeMyr - EPSILON) {
        lineage.alive = false;
        recordEvent(eventRecord("constrained-extinction", lineage.extinctionAgeMyr, {
          lineageId: lineage.id, constraintNodeId: lineage.constraintNodeId,
          mechanism: "explicit-graph-extinction"
        }));
      }
    }

    for (const lineage of active) {
      if (!lineage.alive) continue;
      const total = populationTotal(lineage.abundance);
      if (total < Number(options.minimumPopulation)) lineage.lowPopulationSteps++;
      else lineage.lowPopulationSteps = 0;
      const hasFuturePin = (graph.locationPins || []).some(pin =>
        pin.speciesNodeId === lineage.id && pin.ageMyr < age - EPSILON
      );
      if (lineage.lowPopulationSteps >= 3 && !hasFuturePin &&
          lineage.extinctionAgeMyr == null && age > 0) {
        lineage.alive = false;
        lineage.extinctionAgeMyr = age;
        recordEvent(eventRecord("inferred-extinction", age, {
          lineageId: lineage.id, name: lineage.name,
          mechanism: "persistent-demographic-collapse",
          populationAtExtinction: Number(total.toFixed(3))
        }));
      }
    }

    const savedLineageIds = saveSnapshot(age, frame);
    if (!savedLineageIds) break;
    const snapshotIds = [...savedLineageIds];
    for (const pin of graph.locationPins || []) {
      if (Math.abs(pin.ageMyr - age) > 1e-4) continue;
      if (!snapshotIds.includes(pin.speciesNodeId)) {
        diagnostics.errors.push({
          code: "pin-occurrence-not-realized", pinId: pin.id, constraintNodeId: pin.speciesNodeId,
          ageMyr: age, message: "The solver could not maintain the required species population at this dated occurrence."
        });
      } else appliedPinIds.add(pin.id);
    }
    previousAge = age;
    if (step % Math.max(1, Math.floor(timeline.length / 80)) === 0 || step === timeline.length - 1) {
      onProgress({
        step: step + 1, totalSteps: timeline.length,
        progress: (step + 1) / timeline.length,
        ageMyr: age,
        livingLineages: snapshots[snapshots.length - 1].lineages.length,
        generatedBranches,
        eventCount: totalEventCount
      });
    }
  }

  for (const pin of graph.locationPins || []) {
    if (!appliedPinIds.has(pin.id) && !diagnostics.errors.some(item => item.pinId === pin.id)) {
      diagnostics.errors.push({
        code: "pin-not-applied", pinId: pin.id, constraintNodeId: pin.speciesNodeId,
        ageMyr: pin.ageMyr, message: "A hard occurrence pin was not applied to the reconstructed population."
      });
    }
  }
  if (diagnostics.errors.length) return { simulation: null, diagnostics };

  const speciesCatalog = active.map(lineage => ({
    id: lineage.id, name: lineage.name, kind: lineage.kind, taxonomicGroup: lineage.group,
    civilizationBuilder: graph.nodes.find(node => node.id === lineage.id)?.civilizationBuilder === true,
    constrained: lineage.kind === "constrained-species",
    generated: lineage.generated,
    parentSpeciesId: lineage.parentSpeciesId,
    parentLineageId: lineage.parentLineageId,
    birthAgeMyr: lineage.birthAgeMyr,
    lastRecordedAgeMyr: lineage.lastRecordedAgeMyr,
    extinctionAgeMyr: lineage.extinctionAgeMyr ?? null,
    maximumPopulation: Number(lineage.maximumPopulation.toFixed(2)),
    totalVariations: lineage.totalVariations,
    colour: lineage.colour,
    phenotype: clone(lineage.profile.phenotype),
    phenotypeDescription: lineage.profile.phenotypeDescription,
    genes: clone(lineage.profile.genes),
    quantitativeTraits: clone(lineage.profile.quantitativeTraits),
    environmentalPreferences: clone(lineage.profile.environmentalPreferences),
    bodyPlanId: lineage.profile.bodyPlanId,
    bodyPlanDescription: lineage.profile.bodyPlanDescription
  }));
  const eventsByType = Object.fromEntries(eventCounts);
  const retainedEvents = maximumEvents > 0 && events.length === maximumEvents && totalEventCount > maximumEvents
    ? events.slice(eventCursor).concat(events.slice(0, eventCursor))
    : events.slice();
  const variationEventsCount = Object.entries(eventsByType)
    .filter(([type]) => /variation|adaptation/.test(type))
    .reduce((sum, [, count]) => sum + count, 0);
  const speciationEventCount = Number(eventsByType["geographic-speciation"] || 0);
  const extinctionEventCount = Object.entries(eventsByType)
    .filter(([type]) => /extinction/.test(type))
    .reduce((sum, [, count]) => sum + count, 0);
  diagnostics.notes.push({
    code: "model-scope",
    message: "This is a spatially explicit eco-evolutionary reconstruction proxy. It produces evolving populations, traits, candidate genes, geographic ranges, inferred branches and interaction networks; it is not an individual-based genome simulator or a full climate/food-web model."
  });
  const temporalOverlaps = [];
  for (let first = 0; first < speciesCatalog.length; first++) {
    const a = speciesCatalog[first];
    const aOldest = Number(a.birthAgeMyr) || 0;
    const aYoungest = Number(a.lastRecordedAgeMyr) || 0;
    for (let second = first + 1; second < speciesCatalog.length; second++) {
      const b = speciesCatalog[second];
      const oldestSharedAge = Math.min(aOldest, Number(b.birthAgeMyr) || 0);
      const youngestSharedAge = Math.max(aYoungest, Number(b.lastRecordedAgeMyr) || 0);
      if (oldestSharedAge + EPSILON < youngestSharedAge) continue;
      temporalOverlaps.push({
        firstLineageId: a.id, secondLineageId: b.id,
        olderBoundaryAgeMyr: oldestSharedAge,
        youngerBoundaryAgeMyr: youngestSharedAge,
        overlapDurationMyr: Math.max(0, oldestSharedAge - youngestSharedAge)
      });
    }
  }
  const finalSnapshot = snapshots[snapshots.length - 1];
  const inputFingerprint = fingerprintInputs(graph, climate, meshData, maxAgeMyr);
  const meshFingerprint = fingerprintGeologicalMesh(mesh);
  if (!meshFingerprint) {
    diagnostics.errors.push({
      code: "mesh-fingerprint-unavailable",
      message: "The geological mesh cannot be fingerprinted; downstream population services cannot verify spatial consistency."
    });
    return { simulation: null, diagnostics };
  }
  const simulationId = "evo-sim-" + hashString(inputFingerprint + "|" + options.seed).toString(36);
  const simulation = {
    id: simulationId,
    modelVersion: EVOLUTION_SIMULATION_MODEL_VERSION,
    createdAt: new Date().toISOString(),
    seed: String(options.seed),
    inputFingerprint,
    meshFingerprint,
    cellCount: meshData.count,
    maxAgeMyr,
    modelAssumptions: {
      temporalResolution: "Every saved paleoclimate frame plus each graph node and dated pin.",
      spatialResolution: "The saved geological mesh and its cell adjacency graph.",
      population: "Cell-based relative abundance, not a count of simulated individual organisms.",
      genetics: "Candidate-locus variants and quantitative-trait mutation proxies; no nucleotide sequences, recombination maps, or real genomes are simulated.",
      foodWeb: "Trophic roles and co-occurring spatial distributions infer potential feeding links. Basal productivity and unobserved organisms are ecological proxy fields.",
      climate: "Uses the project's archived paleoclimate proxy, not a fully coupled atmospheric-ocean general circulation model.",
      uncertainty: "Inferred ancestors, trait priors, dispersal, ecological interactions, and speciation thresholds are model assumptions rather than observations."
    },
    options: clone(options),
    diagnostics: clone(diagnostics),
    summary: {
      constrainedSpecies: graph.nodes.filter(node => node.type === "species").length,
      inferredAncestors: speciesCatalog.filter(item => item.generated && item.id.startsWith("inferred-")).length,
      generatedBranches,
      totalLineages: speciesCatalog.length,
      timelineSteps: snapshots.length,
      snapshots: snapshots.length,
      hardOccurrences: appliedPinIds.size,
      mutationAndAdaptationEvents: variationEventsCount,
      speciationEvents: speciationEventCount,
      extinctionEvents: extinctionEventCount,
      totalEvents: totalEventCount,
      retainedEvents: retainedEvents.length,
      omittedEvents: Math.max(0, totalEventCount - retainedEvents.length),
      storedPopulationBytes,
      trophicInteractionsAtPresent: finalSnapshot?.community?.trophicLinks || 0,
      ecologicalInteractionsAtPresent: finalSnapshot?.foodWeb?.length || 0,
      eventCount: events.length,
      eventsByType: clone(eventsByType),
      temporalOverlapPairs: temporalOverlaps.length
    },
    species: speciesCatalog,
    snapshots,
    events: retainedEvents,
    variationHistory: retainedEvents.filter(event => /variation|adaptation/.test(event.type)),
    inferredGraph: { nodes: inferredNodes, edges: inferredEdges },
    temporalOverlaps,
    populationTrajectory: stepPopulationTotals
  };
  return { simulation, diagnostics };
}
