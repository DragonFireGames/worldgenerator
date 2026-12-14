const DEG = 180 / Math.PI;
const SUPPORTED_MODEL_VERSIONS = new Set([
  "dated-pins-extinctions-v2", "dated-pins-speciation-v3", "eco-spatial-evolution-v1"
]);

export function fingerprintGeologicalMesh(mesh) {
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

function activeSimulationFor(biosphere) {
  if (!biosphere || biosphere.evolutionaryHistoryStale === true) return null;
  const simulations = (biosphere.evolutionarySimulations || []).filter(item =>
    item && SUPPORTED_MODEL_VERSIONS.has(item.modelVersion) &&
    Array.isArray(item.snapshots) && item.snapshots.length
  );
  const activeId = biosphere.activeEvolutionSimulationId;
  if (activeId) return simulations.find(item => item.id === activeId) || null;
  return simulations.at(-1) || null;
}

function snapshotFor(simulation, ageMyr = 0) {
  const snapshots = simulation?.snapshots || [];
  if (!snapshots.length) return null;
  const age = Math.max(0, Number(ageMyr) || 0);
  return snapshots.reduce((best, item) =>
    Math.abs(Number(item.ageMyr) - age) < Math.abs(Number(best.ageMyr) - age) ? item : best,
  snapshots[0]);
}

function forEachPopulationCell(field, cellCount, callback) {
  const values = field?.values;
  if (!values) return false;
  const scale = Number(field.scale) || 1;
  if (field.encoding === "u16-sparse") {
    const indices = field.indices;
    if (!indices || indices.length !== values.length) return false;
    for (let i = 0; i < values.length; i++) {
      const cellId = Number(indices[i]);
      if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount) continue;
      callback(cellId, Math.max(0, Number(values[i]) * scale));
    }
    return true;
  }
  if (values.length !== cellCount) return false;
  for (let i = 0; i < cellCount; i++) {
    callback(i, Math.max(0, Number(values[i]) * scale));
  }
  return true;
}

function aggregateSnapshot(snapshot, cellCount) {
  const totals = new Map();
  for (const lineage of snapshot?.lineages || []) {
    const speciesId = lineage?.speciesId;
    if (!speciesId || !lineage?.cellPopulation?.values) continue;
    let entry = totals.get(speciesId);
    if (!entry) {
      entry = { values: new Float32Array(cellCount), occupied: new Uint8Array(cellCount) };
      totals.set(speciesId, entry);
    }
    const raw = new Float64Array(cellCount);
    let rawTotal = 0;
    const valid = forEachPopulationCell(lineage.cellPopulation, cellCount, (cellId, value) => {
      raw[cellId] = value;
      rawTotal += value;
      if (value > 0) entry.occupied[cellId] = 1;
    });
    if (!valid) continue;
    // The cell field describes the spatial distribution; lineage.population is
    // the population total. Normalize the field so its regional sums retain
    // the lineage's actual population units instead of counting occupied cells.
    const recordedPopulation = Number(lineage.population);
    const targetTotal = Number.isFinite(recordedPopulation) && recordedPopulation > 0
      ? Math.max(rawTotal, recordedPopulation) : rawTotal;
    const normalization = rawTotal > 0 ? targetTotal / rawTotal : 1;
    for (let i = 0; i < cellCount; i++) entry.values[i] += raw[i] * normalization;
  }
  return totals;
}

export function getActiveEvolutionSimulation(biosphere) {
  return activeSimulationFor(biosphere);
}

export function hasPresentCivilizationSpecies(biosphere) {
  const simulation = activeSimulationFor(biosphere);
  if (!simulation) return false;
  const snapshot = snapshotFor(simulation, 0);
  if (!snapshot) return false;
  const cellCount = Number(simulation.cellCount);
  if (!Number.isInteger(cellCount) || cellCount < 1 || !simulation.meshFingerprint) return false;
  const speciesRecords = simulation.species || biosphere.species || [];
  const builders = new Set(speciesRecords
    .filter(species => species.civilizationBuilder === true).map(species => species.id));
  if (!builders.size) return false;
  const abundance = new Map();
  for (const lineage of snapshot.lineages || []) {
    if (!builders.has(lineage.speciesId)) continue;
    if (!lineage.cellPopulation?.values) continue;
    let values = abundance.get(lineage.speciesId);
    if (!values) {
      values = new Float32Array(cellCount);
      abundance.set(lineage.speciesId, values);
    }
    let present = false;
    forEachPopulationCell(lineage.cellPopulation, cellCount, (cellId, value) => {
      values[cellId] += value;
      if (values[cellId] >= 1) present = true;
    });
    if (present) return true;
  }
  return false;
}

function normalizeLongitude(value) {
  return ((Number(value) + 180) % 360 + 360) % 360 - 180;
}

function createCellSpatialIndex(mesh, cellCount) {
  const cells = new Array(cellCount);
  const spacing = Math.sqrt(4 * Math.PI / cellCount) * DEG * 2;
  const nx = Math.max(1, Math.ceil(360 / spacing));
  const ny = Math.max(1, Math.ceil(180 / spacing));
  const bins = new Map();
  for (let id = 0; id < cellCount; id++) {
    const offset = id * 3;
    const length = Math.hypot(mesh.xyz[offset], mesh.xyz[offset + 1], mesh.xyz[offset + 2]) || 1;
    const x = mesh.xyz[offset] / length;
    const y = mesh.xyz[offset + 1] / length;
    const z = mesh.xyz[offset + 2] / length;
    const cell = {
      x, y, z,
      lon: Math.atan2(y, x) * DEG,
      lat: Math.asin(Math.max(-1, Math.min(1, z))) * DEG
    };
    cells[id] = cell;
    const bx = Math.max(0, Math.min(nx - 1, Math.floor((cell.lon + 180) / 360 * nx)));
    const by = Math.max(0, Math.min(ny - 1, Math.floor((cell.lat + 90) / 180 * ny)));
    const key = by * nx + bx;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(id);
  }

  function nearestCell(longitude, latitude) {
    const lon = normalizeLongitude(longitude);
    const lat = Math.max(-90, Math.min(90, Number(latitude) || 0));
    const rLon = lon * Math.PI / 180;
    const rLat = lat * Math.PI / 180;
    const x = Math.cos(rLat) * Math.cos(rLon);
    const y = Math.cos(rLat) * Math.sin(rLon);
    const z = Math.sin(rLat);
    const bx = Math.max(0, Math.min(nx - 1, Math.floor((lon + 180) / 360 * nx)));
    const by = Math.max(0, Math.min(ny - 1, Math.floor((lat + 90) / 180 * ny)));
    const cosLat = Math.max(0.12, Math.cos(rLat));
    const reachX = Math.min(nx, Math.max(1, Math.ceil(spacing / (360 / nx) / cosLat) + 1));
    const reachY = Math.min(ny, Math.max(1, Math.ceil(spacing / (180 / ny)) + 1));
    let best = -1;
    let bestDot = -Infinity;
    const minY = Math.max(0, by - reachY);
    const maxY = Math.min(ny - 1, by + reachY);
    for (let row = minY; row <= maxY; row++) {
      const visitAllColumns = reachX * 2 + 1 >= nx;
      const minDx = visitAllColumns ? 0 : -reachX;
      const maxDx = visitAllColumns ? nx - 1 : reachX;
      for (let dx = minDx; dx <= maxDx; dx++) {
        const column = visitAllColumns ? dx : (bx + dx + nx) % nx;
        const ids = bins.get(row * nx + column) || [];
        for (const id of ids) {
          const cell = cells[id];
          const dot = cell.x * x + cell.y * y + cell.z * z;
          if (dot > bestDot) { bestDot = dot; best = id; }
        }
      }
    }
    return best;
  }

  return { cells, nearestCell };
}

function deriveRegionalPopulations(species, abundance, occupied, offsets, adjacent, cells, simulationId) {
  const count = abundance.length;
  const visited = new Uint8Array(count);
  const regionByCell = new Int32Array(count);
  regionByCell.fill(-1);
  const queue = new Int32Array(count);
  const populations = [];

  for (let start = 0; start < count; start++) {
    if (visited[start] || !occupied[start]) continue;
    let head = 0, tail = 0, total = 0;
    let x = 0, y = 0, z = 0;
    queue[tail++] = start;
    visited[start] = 1;
    while (head < tail) {
      const cellId = queue[head++];
      const amount = Math.max(0, Number(abundance[cellId]) || 0);
      total += amount;
      x += cells[cellId].x * amount;
      y += cells[cellId].y * amount;
      z += cells[cellId].z * amount;
      for (let p = offsets[cellId]; p < offsets[cellId + 1]; p++) {
        const neighbor = Number(adjacent[p]);
        if (neighbor < 0 || neighbor >= count || visited[neighbor] || !occupied[neighbor]) continue;
        visited[neighbor] = 1;
        queue[tail++] = neighbor;
      }
    }
    const length = Math.hypot(x, y, z) || 1;
    const regionIndex = populations.length;
    const population = {
      id: "bio-pop-" + simulationId + "-" + species.id + "-" + (regionIndex + 1),
      name: "regional population " + (regionIndex + 1),
      population: Math.round(total),
      estimatedPopulation: total,
      cellCount: tail,
      regionIndex,
      centroid: {
        lon: Math.atan2(y, x) * DEG,
        lat: Math.asin(Math.max(-1, Math.min(1, z / length))) * DEG
      }
    };
    for (let i = 0; i < tail; i++) regionByCell[queue[i]] = regionIndex;
    populations.push(population);
  }
  return { populations, regionByCell };
}

export function createCurrentPopulationState(biosphere, mesh, ageMyr = 0) {
  const simulation = activeSimulationFor(biosphere);
  if (!simulation) {
    throw new Error(biosphere?.evolutionaryHistoryStale
      ? "The Biosphere constraints or species records have changed since the last reconstruction. Run a fresh evolutionary reconstruction before entering Civilization."
      : "Civilization now uses reconstructed species distributions. Add dated occurrence pins and run an evolutionary reconstruction first.");
  }
  const snapshot = snapshotFor(simulation, ageMyr);
  if (!snapshot) throw new Error("The selected Biosphere reconstruction has no population snapshots.");
  const count = Number(mesh?.numCells) || 0;
  if (!count || !mesh?.xyz || mesh.xyz.length < count * 3) {
    throw new Error("Civilization needs the geological cell mesh used by the Biosphere reconstruction.");
  }
  if (Number(simulation.cellCount) !== count) {
    throw new Error("The selected Biosphere reconstruction uses " + simulation.cellCount +
      " geological cells, but the saved planet mesh has " + count + ". Rebuild the Biosphere reconstruction against the current geological history.");
  }
  const meshFingerprint = fingerprintGeologicalMesh(mesh);
  if (!simulation.meshFingerprint || simulation.meshFingerprint !== meshFingerprint) {
    throw new Error("The selected Biosphere reconstruction was generated on a different geological mesh. Rebuild the Biosphere reconstruction against the current geological history before using Civilization.");
  }
  const offsets = mesh.adjOffset;
  const adjacent = mesh.adjList;
  if (!offsets || !adjacent || offsets.length !== count + 1 ||
      Number(offsets[0]) !== 0 || Number(offsets[count]) > adjacent.length) {
    throw new Error("The saved geological mesh is missing a valid cell adjacency graph required to derive regional populations.");
  }
  for (const lineage of snapshot.lineages || []) {
    const field = lineage.cellPopulation;
    const values = field?.values;
    if (!values) continue;
    const valid = field.encoding === "u16-sparse"
      ? Boolean(field.indices && field.indices.length === values.length &&
        Array.from(field.indices).every(index => Number.isInteger(index) && index >= 0 && index < count))
      : values.length === count;
    if (!valid) {
      throw new Error("A population field in the selected Biosphere snapshot does not match its geological mesh. Rebuild the Biosphere reconstruction.");
    }
  }

  const abundanceBySpecies = aggregateSnapshot(snapshot, count);
  const spatial = createCellSpatialIndex(mesh, count);
  const species = [];
  const bySpeciesId = new Map();
  const speciesRecords = simulation.species || biosphere.species || [];
  for (const record of speciesRecords) {
    const field = abundanceBySpecies.get(record.id) || { values: new Float32Array(count), occupied: new Uint8Array(count) };
    const abundance = field.values;
    const regions = deriveRegionalPopulations(record, abundance, field.occupied, offsets, adjacent, spatial.cells, simulation.id);
    const enriched = { ...record, populations: regions.populations };
    species.push(enriched);
    bySpeciesId.set(record.id, { species: enriched, abundance, regionByCell: regions.regionByCell });
  }

  function populationAt(speciesId, longitude, latitude) {
    const entry = bySpeciesId.get(speciesId);
    if (!entry) return null;
    const cellId = spatial.nearestCell(longitude, latitude);
    if (cellId < 0) return null;
    const regionIndex = entry.regionByCell[cellId];
    return regionIndex >= 0 ? entry.species.populations[regionIndex] || null : null;
  }

  function populationsWithin(speciesId, longitude, latitude, radiusKm = 40, includeCoast = false) {
    const samplePoints = [{ lon: normalizeLongitude(longitude), lat: Number(latitude) || 0 }];
    const latScale = 111.2;
    const lonScale = Math.max(0.08, Math.cos(Number(latitude) * Math.PI / 180)) * 111.2;
    const radii = includeCoast ? [radiusKm * 0.5, radiusKm, Math.min(90, radiusKm * 1.4)] : [radiusKm * 0.5, radiusKm];
    for (const distance of radii) {
      for (let bearing = 0; bearing < 360; bearing += 45) {
        const angle = bearing * Math.PI / 180;
        samplePoints.push({
          lon: normalizeLongitude(longitude + Math.sin(angle) * distance / lonScale),
          lat: Math.max(-89.9, Math.min(89.9, Number(latitude) + Math.cos(angle) * distance / latScale))
        });
      }
    }
    const unique = new Map();
    for (const point of samplePoints) {
      const population = populationAt(speciesId, point.lon, point.lat);
      if (population) unique.set(population.id, population);
    }
    return [...unique.values()];
  }

  function containsPopulation(speciesId, populationId, longitude, latitude) {
    return populationAt(speciesId, longitude, latitude)?.id === populationId;
  }

  return {
    simulationId: simulation.id,
    meshFingerprint,
    snapshotAgeMyr: Number(snapshot.ageMyr) || 0,
    cellCount: count,
    species,
    bySpeciesId,
    populationAt,
    populationsAt: (speciesId, longitude, latitude) => {
      const population = populationAt(speciesId, longitude, latitude);
      return population ? [population] : [];
    },
    populationsWithin,
    containsPopulation
  };
}