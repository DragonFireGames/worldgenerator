export const EVOLUTION_GRAPH_SCHEMA_VERSION = 1;
export const EVOLUTION_GRAPH_ORIGIN = "origin";
export const EVOLUTION_GRAPH_PRESENT = "present";

const NODE_TYPES = new Set(["species", "divergence", "extinction"]);
const SPECIES_COLOURS = [
  "#79b8e0", "#75c9a0", "#c79be8", "#e6b66f",
  "#e28d87", "#79c9cc", "#b5c47a", "#d39ab4"
];

export const EVOLUTION_DOMESTICATION_RESOURCES = [
  ["food", "Meat / food"],
  ["milk", "Milk"],
  ["eggs", "Eggs"],
  ["wool-fiber", "Wool / fiber"],
  ["hide-leather", "Hide / leather"],
  ["draft-labor", "Draft / labor"],
  ["transport-pack", "Pack / transport"],
  ["riding", "Riding"],
  ["guarding", "Guarding"],
  ["hunting", "Hunting"],
  ["companionship", "Companionship"],
  ["pest-control", "Pest control"],
  ["manure", "Manure / fertilizer"],
  ["ritual-cultural", "Ritual / cultural use"]
];

const DOMESTICATION_RESOURCE_IDS = new Set(EVOLUTION_DOMESTICATION_RESOURCES.map(([id]) => id));
const EPSILON = 1e-6;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const makeId = () => globalThis.crypto?.randomUUID?.() ||
  "evo-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

function colourFor(index) {
  return SPECIES_COLOURS[((index % SPECIES_COLOURS.length) + SPECIES_COLOURS.length) % SPECIES_COLOURS.length];
}
function optionalBound(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function normalizeEnvironmentalPreferences(value) {
  const item = value && typeof value === "object" ? value : {};
  const temperature = item.temperatureC && typeof item.temperatureC === "object" ? item.temperatureC : {};
  const precipitation = item.precipitationMmYr && typeof item.precipitationMmYr === "object" ? item.precipitationMmYr : {};
  const surface = ["land", "ocean"].includes(item.surface) ? item.surface : "any";
  return {
    temperatureC: { min: optionalBound(temperature.min), max: optionalBound(temperature.max) },
    precipitationMmYr: { min: optionalBound(precipitation.min), max: optionalBound(precipitation.max) },
    surface
  };
}

function normalizeDomestication(value) {
  const item = value && typeof value === "object" ? value : {};
  const legacyEnabled = ["domesticated", "feral"].includes(item.status);
  const sourceResources = Array.isArray(item.resources) ? item.resources :
    (Array.isArray(item.uses) ? item.uses : []);
  return {
    enabled: item.enabled === true || legacyEnabled,
    resources: [...new Set(sourceResources.map(String).filter(id => DOMESTICATION_RESOURCE_IDS.has(id)))],
    description: String(item.description ?? item.useDescription ?? "").slice(0, 500)
  };
}

export function createEvolutionGraph(planetId, maxAgeMyr = 300) {
  const now = new Date().toISOString();
  return {
    schemaVersion: EVOLUTION_GRAPH_SCHEMA_VERSION,
    planetId: String(planetId || ""),
    maxAgeMyr: Math.max(1, finite(maxAgeMyr, 300)),
    nodes: [],
    edges: [],
    locationPins: [],
    createdAt: now,
    updatedAt: now
  };
}

export function createEvolutionNode(graph, type, fields = {}) {
  if (!graph || !NODE_TYPES.has(type)) throw new Error("Choose a valid evolutionary node type.");
  if ((graph.nodes || []).length >= 400) throw new Error("The graph has reached its 400-node safety limit.");
  const maxAge = Math.max(1, finite(graph.maxAgeMyr, 300));
  const node = {
    id: String(fields.id || makeId()),
    type,
    x: clamp(finite(fields.x, 230), 42, 418),
    ageMyr: clamp(finite(fields.ageMyr, 0), 0, maxAge),
    createdAt: fields.createdAt || new Date().toISOString()
  };
  if (type === "species") {
    const speciesIndex = graph.nodes.filter(item => item.type === "species").length;
    node.name = String(fields.name || "New species").trim().slice(0, 100) || "New species";
    node.colour = /^#[0-9a-f]{6}$/i.test(fields.colour || "") ? fields.colour : colourFor(speciesIndex);
    node.taxonomicGroup = String(fields.taxonomicGroup || "animal").slice(0, 40);
    node.ecologicalRole = String(fields.ecologicalRole || "");
    node.sizeNotes = String(fields.sizeNotes || "");
    node.phenotypeDescription = String(fields.phenotypeDescription || "");
    node.locomotion = String(fields.locomotion || "");
    node.diet = String(fields.diet || "");
    node.habitat = String(fields.habitat || "");
    node.environmentalPreferences = normalizeEnvironmentalPreferences(fields.environmentalPreferences);
    node.civilizationBuilder = fields.civilizationBuilder === true;
    node.domestication = normalizeDomestication(fields.domestication);
  } else if (type === "divergence") {
    node.label = String(fields.label || "Divergence").slice(0, 100);
  } else {
    node.label = String(fields.label || "Extinction").slice(0, 100);
  }
  graph.nodes.push(node);
  return node;
}

export function getEvolutionNode(graph, id) {
  return (graph?.nodes || []).find(node => node.id === id) || null;
}

function nodeAge(graph, endpoint) {
  if (endpoint === EVOLUTION_GRAPH_ORIGIN) return Math.max(1, finite(graph.maxAgeMyr, 300));
  if (endpoint === EVOLUTION_GRAPH_PRESENT) return 0;
  return getEvolutionNode(graph, endpoint)?.ageMyr ?? null;
}

function reaches(graph, startId, targetId) {
  const pending = [startId], visited = new Set();
  while (pending.length) {
    const current = pending.pop();
    if (current === targetId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const edge of graph.edges || []) if (edge.from === current) pending.push(edge.to);
  }
  return false;
}

export function connectEvolutionLineage(graph, from, to) {
  if (!graph || !from || !to) throw new Error("Choose both ends of the lineage connection.");
  if (from === EVOLUTION_GRAPH_PRESENT || to === EVOLUTION_GRAPH_ORIGIN || from === to) {
    throw new Error("Lineages must run from older history toward younger history.");
  }
  const source = from === EVOLUTION_GRAPH_ORIGIN ? null : getEvolutionNode(graph, from);
  const target = to === EVOLUTION_GRAPH_PRESENT ? null : getEvolutionNode(graph, to);
  if (from !== EVOLUTION_GRAPH_ORIGIN && !source) throw new Error("The ancestral node no longer exists.");
  if (to !== EVOLUTION_GRAPH_PRESENT && !target) throw new Error("The descendant node no longer exists.");
  if (source?.type === "extinction") throw new Error("An extinct lineage cannot have descendants.");
  if (target && (graph.edges || []).some(edge => edge.to === to)) {
    throw new Error("This node already has an ancestor. Add another branch to the existing ancestor instead.");
  }
  if ((graph.edges || []).some(edge => edge.from === from && edge.to === to)) {
    throw new Error("That lineage connection already exists.");
  }
  const sourceAge = nodeAge(graph, from), targetAge = nodeAge(graph, to);
  if (sourceAge === null || targetAge === null || sourceAge + EPSILON < targetAge) {
    throw new Error("An ancestor must be the same age or older than its descendant.");
  }
  if (from !== EVOLUTION_GRAPH_ORIGIN && to !== EVOLUTION_GRAPH_PRESENT && reaches(graph, to, from)) {
    throw new Error("That connection would create a circular ancestry loop.");
  }
  const edge = { id: makeId(), from, to, kind: "ancestry", createdAt: new Date().toISOString() };
  graph.edges.push(edge);
  return edge;
}

export function disconnectEvolutionLineage(graph, edgeId) {
  const before = (graph.edges || []).length;
  graph.edges = (graph.edges || []).filter(edge => edge.id !== edgeId);
  return graph.edges.length !== before;
}

export function removeEvolutionNode(graph, nodeId) {
  const node = getEvolutionNode(graph, nodeId);
  if (!node) return false;
  graph.nodes = graph.nodes.filter(item => item.id !== nodeId);
  graph.edges = graph.edges.filter(edge => edge.from !== nodeId && edge.to !== nodeId);
  graph.locationPins = (graph.locationPins || []).filter(pin => pin.speciesNodeId !== nodeId);
  return true;
}

export function insertEvolutionNodeOnEdge(graph, edgeId, type, fields = {}) {
  const edge = (graph.edges || []).find(item => item.id === edgeId);
  if (!edge) throw new Error("The selected lineage no longer exists.");
  if (!NODE_TYPES.has(type)) throw new Error("Choose a valid node type.");
  const fromAge = nodeAge(graph, edge.from), toAge = nodeAge(graph, edge.to);
  const midpoint = (fromAge + toAge) / 2;
  const node = createEvolutionNode(graph, type, {
    ...fields,
    ageMyr: fields.ageMyr ?? midpoint,
    x: fields.x ?? ((getEvolutionNode(graph, edge.from)?.x ?? 230) +
      (getEvolutionNode(graph, edge.to)?.x ?? 230)) / 2
  });
  graph.edges = graph.edges.filter(item => item.id !== edgeId);
  try {
    connectEvolutionLineage(graph, edge.from, node.id);
    connectEvolutionLineage(graph, node.id, edge.to);
  } catch (error) {
    removeEvolutionNode(graph, node.id);
    graph.edges.push(edge);
    throw error;
  }
  return node;
}

export function addEvolutionLocationPin(graph, fields) {
  const speciesNode = getEvolutionNode(graph, fields?.speciesNodeId);
  if (!speciesNode || speciesNode.type !== "species") throw new Error("Select a species node before placing a location pin.");
  const lon = Number(fields.lon), lat = Number(fields.lat), ageMyr = Number(fields.ageMyr);
  if (![lon, lat, ageMyr].every(Number.isFinite)) throw new Error("The location pin needs valid coordinates and a geological age.");
  if (lat < -90 || lat > 90 || ageMyr < 0 || ageMyr > finite(graph.maxAgeMyr, 300)) {
    throw new Error("The location or geological age is outside the planet's valid range.");
  }
  const normalizedLon = ((lon + 180) % 360 + 360) % 360 - 180;
  const duplicate = (graph.locationPins || []).some(pin =>
    pin.speciesNodeId === speciesNode.id &&
    Math.abs(pin.ageMyr - ageMyr) < 1e-5 &&
    Math.abs(pin.lon - normalizedLon) < 1e-4 && Math.abs(pin.lat - lat) < 1e-4
  );
  if (duplicate) throw new Error("This species already has a pin at that location and date.");
  const pin = {
    id: makeId(), speciesNodeId: speciesNode.id,
    lon: normalizedLon, lat, ageMyr, hard: true, createdAt: new Date().toISOString()
  };
  graph.locationPins.push(pin);
  return pin;
}

export function getEvolutionNodeTimeBounds(graph, nodeId) {
  const node = getEvolutionNode(graph, nodeId);
  if (!node) return null;
  const parentAges = (graph.edges || []).filter(edge => edge.to === nodeId)
    .map(edge => nodeAge(graph, edge.from)).filter(Number.isFinite);
  const childAges = (graph.edges || []).filter(edge => edge.from === nodeId)
    .map(edge => nodeAge(graph, edge.to)).filter(Number.isFinite);
  return {
    minimumAgeMyr: childAges.length ? Math.max(0, ...childAges) : 0,
    maximumAgeMyr: parentAges.length ? Math.min(...parentAges) : Math.max(1, finite(graph.maxAgeMyr, 300))
  };
}

export function moveEvolutionNodeInTime(graph, nodeId, requestedAgeMyr) {
  const node = getEvolutionNode(graph, nodeId);
  if (!node) throw new Error("The selected node no longer exists.");
  const bounds = getEvolutionNodeTimeBounds(graph, nodeId);
  if (bounds.minimumAgeMyr > bounds.maximumAgeMyr + EPSILON) {
    throw new Error("This node has contradictory ancestral and descendant dates.");
  }
  node.ageMyr = clamp(finite(requestedAgeMyr, node.ageMyr),
    bounds.minimumAgeMyr, bounds.maximumAgeMyr);
  return node.ageMyr;
}

// Moving a species' temporal anchor invalidates every geographic observation
// attached to that species. The user must place new pins for the new interval.
export function moveEvolutionSpeciesInTime(graph, nodeId, requestedAgeMyr, previousAgeMyr) {
  const node = getEvolutionNode(graph, nodeId);
  if (!node || node.type !== "species") {
    throw new Error("Only species nodes have dated location pins.");
  }
  const previousAge = Number.isFinite(Number(previousAgeMyr)) ? Number(previousAgeMyr) : Number(node.ageMyr);
  const nextAge = moveEvolutionNodeInTime(graph, nodeId, requestedAgeMyr);
  if (Math.abs(nextAge - previousAge) > EPSILON) {
    graph.locationPins = (graph.locationPins || []).filter(pin => pin.speciesNodeId !== nodeId);
  }
  return nextAge;
}

export function validateEvolutionGraph(graph) {
  const errors = [], nodes = new Map((graph?.nodes || []).map(node => [node.id, node]));
  const incoming = new Map();
  for (const node of graph?.nodes || []) {
    if (!NODE_TYPES.has(node.type)) errors.push("Unknown node type: " + node.id);
    if (!Number.isFinite(Number(node.ageMyr)) || node.ageMyr < 0 || node.ageMyr > graph.maxAgeMyr) {
      errors.push("Node is outside the geological time range: " + (node.name || node.label || node.id));
    }
  }
  for (const edge of graph?.edges || []) {
    const source = edge.from === EVOLUTION_GRAPH_ORIGIN ? null : nodes.get(edge.from);
    const target = edge.to === EVOLUTION_GRAPH_PRESENT ? null : nodes.get(edge.to);
    if ((edge.from !== EVOLUTION_GRAPH_ORIGIN && !source) ||
        (edge.to !== EVOLUTION_GRAPH_PRESENT && !target) ||
        edge.from === EVOLUTION_GRAPH_PRESENT || edge.to === EVOLUTION_GRAPH_ORIGIN) {
      errors.push("A lineage connection has a missing or invalid endpoint.");
      continue;
    }
    if (source?.type === "extinction") errors.push("An extinct lineage has a descendant.");
    if (target) {
      incoming.set(target.id, (incoming.get(target.id) || 0) + 1);
      if (incoming.get(target.id) > 1) errors.push("A node has more than one direct ancestor: " + (target.name || target.label || target.id));
    }
    const olderAge = nodeAge(graph, edge.from), youngerAge = nodeAge(graph, edge.to);
    if (olderAge + EPSILON < youngerAge) errors.push("A descendant is older than its ancestor.");
    if (source && target && reaches(graph, target.id, source.id)) errors.push("The graph contains a circular ancestry loop.");
  }
  return { valid: errors.length === 0, errors };
}

export function normalizeEvolutionGraph(saved, planetId, maxAgeMyr = 300) {
  const fallback = createEvolutionGraph(planetId, maxAgeMyr);
  if (!saved || typeof saved !== "object" || saved.schemaVersion !== EVOLUTION_GRAPH_SCHEMA_VERSION) return fallback;
  const graph = createEvolutionGraph(planetId, Math.max(1, finite(saved.maxAgeMyr, maxAgeMyr)));
  graph.createdAt = String(saved.createdAt || fallback.createdAt);
  graph.updatedAt = String(saved.updatedAt || fallback.updatedAt);
  const seen = new Set();
  for (const [index, raw] of (Array.isArray(saved.nodes) ? saved.nodes : []).entries()) {
    if (!raw || !NODE_TYPES.has(raw.type)) continue;
    const id = String(raw.id || makeId());
    if (seen.has(id)) continue;
    seen.add(id);
    const node = createEvolutionNode(graph, raw.type, { ...raw, id, x: finite(raw.x, 230), ageMyr: finite(raw.ageMyr, 0) });
    if (raw.type === "species") {
      node.colour = /^#[0-9a-f]{6}$/i.test(raw.colour || "") ? raw.colour : colourFor(index);
      node.name = String(raw.name || "New species").slice(0, 100);
      node.domestication = normalizeDomestication(raw.domestication);
      node.environmentalPreferences = normalizeEnvironmentalPreferences(raw.environmentalPreferences);
    }
  }
  const incoming = new Set(), edgeIds = new Set();
  for (const raw of Array.isArray(saved.edges) ? saved.edges : []) {
    if (!raw || !raw.from || !raw.to) continue;
    const id = String(raw.id || makeId());
    if (edgeIds.has(id)) continue;
    if (raw.from !== EVOLUTION_GRAPH_ORIGIN && !seen.has(String(raw.from))) continue;
    if (raw.to !== EVOLUTION_GRAPH_PRESENT && !seen.has(String(raw.to))) continue;
    const source = raw.from === EVOLUTION_GRAPH_ORIGIN ? null : getEvolutionNode(graph, String(raw.from));
    const target = raw.to === EVOLUTION_GRAPH_PRESENT ? null : getEvolutionNode(graph, String(raw.to));
    if (source?.type === "extinction" || raw.from === EVOLUTION_GRAPH_PRESENT || raw.to === EVOLUTION_GRAPH_ORIGIN) continue;
    if (target && incoming.has(target.id)) continue;
    const olderAge = nodeAge(graph, String(raw.from)), youngerAge = nodeAge(graph, String(raw.to));
    if (olderAge === null || youngerAge === null || olderAge + EPSILON < youngerAge) continue;
    if (source && target && reaches(graph, target.id, source.id)) continue;
    graph.edges.push({ id, from: String(raw.from), to: String(raw.to), kind: "ancestry", createdAt: String(raw.createdAt || graph.createdAt) });
    edgeIds.add(id);
    if (target) incoming.add(target.id);
  }
  graph.locationPins = (Array.isArray(saved.locationPins) ? saved.locationPins : []).flatMap(raw => {
    if (!raw || !getEvolutionNode(graph, String(raw.speciesNodeId)) ||
        getEvolutionNode(graph, String(raw.speciesNodeId)).type !== "species") return [];
    const lon = Number(raw.lon), lat = Number(raw.lat), ageMyr = Number(raw.ageMyr);
    if (![lon, lat, ageMyr].every(Number.isFinite) || lat < -90 || lat > 90 ||
        ageMyr < 0 || ageMyr > graph.maxAgeMyr) return [];
    return [{
      id: String(raw.id || makeId()), speciesNodeId: String(raw.speciesNodeId),
      lon: ((lon + 180) % 360 + 360) % 360 - 180, lat, ageMyr,
      hard: raw.hard !== false, createdAt: String(raw.createdAt || graph.createdAt)
    }];
  });
  return graph;
}
