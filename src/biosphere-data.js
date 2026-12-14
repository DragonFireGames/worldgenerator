import {
  createEvolutionGraph, normalizeEvolutionGraph,
  EVOLUTION_GRAPH_SCHEMA_VERSION
} from "./evolution-graph.js";

export const BIOSPHERE_SCHEMA_VERSION = 14;

function speciesCatalogFromGraph(graph) {
  const parents = new Map();
  for (const edge of graph.edges || []) {
    if (edge.to === "present" || edge.from === "origin") continue;
    const source = graph.nodes.find(node => node.id === edge.from);
    if (source?.type !== "species") continue;
    if (!parents.has(edge.to)) parents.set(edge.to, []);
    parents.get(edge.to).push(source.id);
  }
  return graph.nodes.filter(node => node.type === "species").map(node => ({
    id: node.id,
    name: node.name,
    localName: node.name,
    taxonomicGroup: node.taxonomicGroup || "animal",
    civilizationBuilder: node.civilizationBuilder === true,
    domestication: node.domestication || { status: "wild", uses: [] },
    description: node.phenotypeDescription || "",
    ecologicalRole: node.ecologicalRole || "",
    designConstraints: node.sizeNotes || "",
    locomotion: node.locomotion || "",
    diet: node.diet || "",
    habitat: node.habitat || "",
    parentSpeciesIds: parents.get(node.id) || [],
    evolutionaryId: node.id
  }));
}

export function createBiosphere(planetId, maxAgeMyr = 300) {
  const now = new Date().toISOString();
  const graph = createEvolutionGraph(planetId, maxAgeMyr);
  return {
    schemaVersion: BIOSPHERE_SCHEMA_VERSION,
    graphSchemaVersion: EVOLUTION_GRAPH_SCHEMA_VERSION,
    planetId: String(planetId || ""),
    createdAt: now,
    updatedAt: now,
    graph,
    species: [],
    relationships: [],
    evolutionConstraints: [],
    extinctionEvents: [],
    evolutionarySimulations: [],
    activeEvolutionSimulationId: null,
    evolutionaryHistoryStale: true
  };
}

export function normalizeBiosphere(saved, planetId, maxAgeMyr = 300) {
  const graphInput = saved?.graph;
  const graph = normalizeEvolutionGraph(graphInput, planetId, maxAgeMyr);
  const base = createBiosphere(planetId, graph.maxAgeMyr);
  const now = new Date().toISOString();
  return {
    ...base,
    createdAt: String(saved?.createdAt || now),
    updatedAt: String(saved?.updatedAt || now),
    graph,
    species: speciesCatalogFromGraph(graph),
    evolutionaryHistoryStale: true
  };
}

export async function loadBiosphere(worldId, planetId) {
  const saved = await WorldStorage.getPlanetBiosphere(worldId, planetId);
  return normalizeBiosphere(saved, planetId);
}

export async function saveBiosphere(worldId, data) {
  if (!worldId || !data?.planetId) throw new Error("A world and planet are required to save the evolutionary graph.");
  if (!data.graph || data.graph.schemaVersion !== EVOLUTION_GRAPH_SCHEMA_VERSION) {
    throw new Error("The evolutionary graph has an unsupported data schema.");
  }
  data.schemaVersion = BIOSPHERE_SCHEMA_VERSION;
  data.graphSchemaVersion = EVOLUTION_GRAPH_SCHEMA_VERSION;
  data.species = speciesCatalogFromGraph(data.graph);
  data.evolutionaryHistoryStale = true;
  data.evolutionarySimulations = [];
  data.activeEvolutionSimulationId = null;
  data.updatedAt = new Date().toISOString();
  return WorldStorage.savePlanetBiosphere(worldId, data.planetId, data);
}
