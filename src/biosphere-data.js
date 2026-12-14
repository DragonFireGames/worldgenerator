import {
  createEvolutionGraph, normalizeEvolutionGraph,
  EVOLUTION_GRAPH_SCHEMA_VERSION
} from "./evolution-graph.js";

export const BIOSPHERE_SCHEMA_VERSION = 15;

export function createBiosphere(planetId, maxAgeMyr = 300) {
  const now = new Date().toISOString();
  return {
    schemaVersion: BIOSPHERE_SCHEMA_VERSION,
    graphSchemaVersion: EVOLUTION_GRAPH_SCHEMA_VERSION,
    planetId: String(planetId || ""),
    createdAt: now,
    updatedAt: now,
    graph: createEvolutionGraph(planetId, maxAgeMyr),
    evolutionarySimulations: [],
    activeEvolutionSimulationId: null,
    evolutionaryHistoryStale: false,
    lastEvolutionDiagnostics: null
  };
}

export function normalizeBiosphere(saved, planetId, maxAgeMyr = 300) {
  const graph = normalizeEvolutionGraph(saved?.graph, planetId, maxAgeMyr);
  const now = new Date().toISOString();
  return {
    schemaVersion: BIOSPHERE_SCHEMA_VERSION,
    graphSchemaVersion: EVOLUTION_GRAPH_SCHEMA_VERSION,
    planetId: String(planetId || ""),
    createdAt: String(saved?.createdAt || now),
    updatedAt: String(saved?.updatedAt || now),
    graph,
    evolutionarySimulations: Array.isArray(saved?.evolutionarySimulations)
      ? saved.evolutionarySimulations.filter(item => item?.modelVersion && Array.isArray(item.snapshots)).slice(-3)
      : [],
    activeEvolutionSimulationId: String(saved?.activeEvolutionSimulationId || "") || null,
    evolutionaryHistoryStale: saved?.evolutionaryHistoryStale === true,
    lastEvolutionDiagnostics: saved?.lastEvolutionDiagnostics || null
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
  data.updatedAt = new Date().toISOString();
  return WorldStorage.savePlanetBiosphere(worldId, data.planetId, data);
}
