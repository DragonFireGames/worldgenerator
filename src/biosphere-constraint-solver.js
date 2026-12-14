const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;
const TRAITS = [
  "temperatureOptimumC", "logPrecipitationOptimum", "temperatureBreadthC",
  "logPrecipitationBreadth", "logBodyMassKg", "dispersalKmPerMyr",
  "growthRatePerMyr", "predatorResistance", "foragingEfficiency", "huntingEfficiency"
];
const VARIANCE = {
  temperatureOptimumC: 0.8, logPrecipitationOptimum: 0.012,
  temperatureBreadthC: 0.3, logPrecipitationBreadth: 0.008,
  logBodyMassKg: 0.025, dispersalKmPerMyr: 25,
  growthRatePerMyr: 0.012, predatorResistance: 0.018,
  foragingEfficiency: 0.025, huntingEfficiency: 0.025
};
const BOUNDS = {
  temperatureOptimumC: [-80, 65], logPrecipitationOptimum: [0, 4],
  temperatureBreadthC: [1, 40], logPrecipitationBreadth: [0.08, 1.7],
  logBodyMassKg: [-4, 5], dispersalKmPerMyr: [0, 5000],
  growthRatePerMyr: [0.005, 2], predatorResistance: [0, 1],
  foragingEfficiency: [0.3, 2], huntingEfficiency: [0.3, 2]
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const makeId = () => globalThis.crypto?.randomUUID?.() || ("evo-" + Math.random().toString(36).slice(2));

function randomFor(seed) {
  let state = 2166136261;
  for (const c of String(seed ?? "world-evolution")) { state ^= c.charCodeAt(0); state = Math.imul(state, 16777619); }
  let spare = null;
  const uniform = () => {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    uniform,
    normal() {
      if (spare !== null) { const value = spare; spare = null; return value; }
      const u = Math.max(1e-12, uniform()), v = uniform(), m = Math.sqrt(-2 * Math.log(u));
      spare = m * Math.sin(2 * Math.PI * v);
      return m * Math.cos(2 * Math.PI * v);
    }
  };
}

function makeCells(mesh) {
  const xyz = mesh?.xyz, count = Number(mesh?.numCells) || 0;
  if (!xyz || count < 4 || xyz.length < count * 3) throw new Error("The saved geological mesh has no valid cell coordinates.");
  return Array.from({ length: count }, (_, id) => {
    const x = Number(xyz[id * 3]), y = Number(xyz[id * 3 + 1]), z = Number(xyz[id * 3 + 2]);
    const length = Math.hypot(x, y, z) || 1, nx = x / length, ny = y / length, nz = z / length;
    return { id, x: nx, y: ny, z: nz, lon: Math.atan2(ny, nx) * DEG, lat: Math.asin(clamp(nz, -1, 1)) * DEG };
  });
}

function buildGraph(mesh, cells, radiusKm) {
  const n = cells.length, offsets = mesh.adjOffset, adjacent = mesh.adjList;
  if (!offsets || !adjacent || offsets.length !== n + 1) {
    throw new Error("The geological mesh has no adjacency graph. Rebuild geological history before running evolution.");
  }
  const neighbors = new Array(n), distances = new Array(n);
  let edgeSum = 0, edgeCount = 0;
  for (let i = 0; i < n; i++) {
    const ids = [], km = [];
    for (let p = offsets[i]; p < offsets[i + 1]; p++) {
      const j = Number(adjacent[p]);
      if (j < 0 || j >= n || j === i) continue;
      const dot = clamp(cells[i].x * cells[j].x + cells[i].y * cells[j].y + cells[i].z * cells[j].z, -1, 1);
      const distance = Math.acos(dot) * radiusKm;
      ids.push(j); km.push(distance); edgeSum += distance; edgeCount++;
    }
    neighbors[i] = Int32Array.from(ids);
    distances[i] = Float32Array.from(km);
  }
  return { neighbors, distances, meanCellKm: edgeCount ? edgeSum / edgeCount : Math.sqrt(4 * Math.PI / n) * radiusKm };
}

function nearestCell(lon, lat, cells) {
  const rLon = lon * RAD, rLat = lat * RAD;
  const x = Math.cos(rLat) * Math.cos(rLon), y = Math.cos(rLat) * Math.sin(rLon), z = Math.sin(rLat);
  let best = 0, bestDot = -Infinity;
  for (const cell of cells) {
    const dot = cell.x * x + cell.y * y + cell.z * z;
    if (dot > bestDot) { bestDot = dot; best = cell.id; }
  }
  return best;
}

function makeSpatialIndex(cells) {
  const spacing = Math.sqrt(4 * Math.PI / cells.length) * DEG * 2;
  const nx = Math.max(1, Math.ceil(360 / spacing)), ny = Math.max(1, Math.ceil(180 / spacing));
  const bins = new Map();
  const key = (x, y) => y * nx + x;
  for (const cell of cells) {
    const x = clamp(Math.floor((cell.lon + 180) / 360 * nx), 0, nx - 1);
    const y = clamp(Math.floor((cell.lat + 90) / 180 * ny), 0, ny - 1);
    const k = key(x, y);
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(cell.id);
  }
  return { bins, nx, ny, spacing, key };
}

function nearestMatchingCell(vector, cells, spatial, predicate) {
  const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
  const x = vector[0] / length, y = vector[1] / length, z = vector[2] / length;
  const lon = Math.atan2(y, x) * DEG, lat = Math.asin(clamp(z, -1, 1)) * DEG;
  const bx = clamp(Math.floor((lon + 180) / 360 * spatial.nx), 0, spatial.nx - 1);
  const by = clamp(Math.floor((lat + 90) / 180 * spatial.ny), 0, spatial.ny - 1);
  const cosLat = Math.max(0.12, Math.cos(lat * RAD));
  const reachX = Math.min(spatial.nx, Math.max(1, Math.ceil(spatial.spacing / (360 / spatial.nx) / cosLat) + 1));
  const reachY = Math.min(spatial.ny, Math.max(1, Math.ceil(spatial.spacing / (180 / spatial.ny)) + 1));
  const visited = new Set();
  let best = -1, bestDot = -Infinity;
  for (let dy = -reachY; dy <= reachY; dy++) {
    const row = by + dy;
    if (row < 0 || row >= spatial.ny) continue;
    for (let dx = -reachX; dx <= reachX; dx++) {
      const column = (bx + dx + spatial.nx) % spatial.nx, k = spatial.key(column, row);
      if (visited.has(k)) continue;
      visited.add(k);
      for (const id of spatial.bins.get(k) || []) {
        if (!predicate(id)) continue;
        const cell = cells[id], dot = cell.x * x + cell.y * y + cell.z * z;
        if (dot > bestDot) { bestDot = dot; best = id; }
      }
    }
  }
  return best;
}

function traitsFor(species) {
  const stored = species?.evolutionaryTraits || {}, pref = species?.environmentalPreferences || {};
  const temperature = pref.temperatureC || {}, rain = pref.precipitationMmYr || {};
  const tMin = temperature.min == null ? null : Number(temperature.min);
  const tMax = temperature.max == null ? null : Number(temperature.max);
  const rMin = rain.min == null ? null : Number(rain.min);
  const rMax = rain.max == null ? null : Number(rain.max);
  const tOpt = Number(stored.temperatureOptimumC ?? (tMin !== null && tMax !== null ? (tMin + tMax) / 2 : tMin !== null ? tMin + 8 : tMax !== null ? tMax - 8 : 15));
  const rOpt = Number(stored.precipitationOptimumMmYr ?? (rMin !== null && rMax !== null ? Math.sqrt(Math.max(1, rMin) * Math.max(1, rMax)) : rMin !== null ? rMin * 2 : rMax !== null ? rMax / 2 : 1000));
  const bodyMass = Number(stored.bodyMassKg);
  const diet = String(species?.diet || "").toLowerCase();
  const dietGuild = /carniv|predat|insectiv|pisciv|meat|flesh/.test(diet) ? "carnivore" :
    /herbiv|plant.?eat|foliv|graze|browse/.test(diet) ? "herbivore" :
    /omniv/.test(diet) ? "omnivore" : /detrit|scaveng|decompos/.test(diet) ? "detritivore" :
    /filter.?feed|plankton/.test(diet) ? "filter-feeder" : "generalist";
  return {
    temperatureOptimumC: clamp(tOpt, -80, 65),
    logPrecipitationOptimum: clamp(Math.log10(Math.max(1, rOpt)), 0, 4),
    temperatureBreadthC: clamp(Number(stored.temperatureBreadthC) || (tMin !== null && tMax !== null ? Math.max(2, (tMax - tMin) / 2) : 12), 1, 40),
    logPrecipitationBreadth: clamp(Number(stored.precipitationBreadthLog10) || (rMin !== null && rMax !== null ? Math.max(0.12, Math.log10(Math.max(1, rMax) / Math.max(1, rMin)) / 2) : 0.55), 0.08, 1.7),
    logBodyMassKg: clamp(Math.log10(Number.isFinite(bodyMass) && bodyMass > 0 ? bodyMass : 10), -4, 5),
    dispersalKmPerMyr: clamp(Number(stored.dispersalKmPerMyr ?? 300), 0, 5000),
    growthRatePerMyr: clamp(Number(stored.growthRatePerMyr ?? 0.35), 0.005, 2),
    predatorResistance: clamp(Number(stored.predatorResistance ?? 0.25), 0, 1),
    foragingEfficiency: clamp(Number(stored.foragingEfficiency ?? 1), 0.3, 2),
    huntingEfficiency: clamp(Number(stored.huntingEfficiency ?? 1), 0.3, 2),
    adaptationRatePerMyr: clamp(Number(stored.adaptationRatePerMyr ?? 0.035), 0.001, 0.5),
    surfacePreference: ["land", "ocean"].includes(pref.surface) ? pref.surface : "any",
    preferences: { tMin: Number.isFinite(tMin) ? tMin : null, tMax: Number.isFinite(tMax) ? tMax : null,
      rMin: Number.isFinite(rMin) ? rMin : null, rMax: Number.isFinite(rMax) ? rMax : null },
    dietGuild,
    variance: Object.fromEntries(TRAITS.map(key => [key, VARIANCE[key]]))
  };
}

function makeTraitArrays(n, base) {
  const result = {};
  for (const key of TRAITS) { result[key] = new Float32Array(n); result[key].fill(base[key]); }
  return result;
}
function makeVarianceArrays(n) {
  const result = {};
  for (const key of TRAITS) { result[key] = new Float32Array(n); result[key].fill(VARIANCE[key]); }
  return result;
}

function rawProductivity(tempC, rain, land) {
  const thermal = clamp((tempC - 244) / 36, 0, 1) * clamp((332 - tempC) / 38, 0, 1);
  if (land) {
    const moisture = 0.12 + 0.88 * (1 - Math.exp(-Math.max(0, rain) / 720));
    return clamp(thermal * moisture, 0.015, 1);
  }
  // No nutrient, upwelling, or ocean-circulation archive exists; this is a low-confidence marine proxy.
  return clamp(0.22 * clamp((tempC - 265) / 24, 0.12, 1) * thermal, 0.015, 0.22);
}

function densityPrior(species, base) {
  const group = String(species?.taxonomicGroup || "animal").toLowerCase();
  const massKg = Math.pow(10, base.logBodyMassKg);
  if (group === "animal") {
    // Damuth-style mammalian abundance prior is conventionally expressed against
    // body mass in grams. Convert the published intercept to kilograms here:
    // 4.23 - 0.75 * log10(1000 * kg) = 1.98 - 0.75 * log10(kg).
    let density = Math.pow(10, 1.98 - 0.75 * Math.log10(Math.max(0.0001, massKg)));
    if (base.dietGuild === "carnivore") density *= 0.035;
    else if (base.dietGuild === "omnivore") density *= 0.25;
    else if (base.dietGuild === "detritivore") density *= 0.5;
    return clamp(density, 0.001, 200000);
  }
  if (group === "plant") return clamp(2500 / Math.pow(Math.max(0.1, massKg), 0.55), 5, 200000);
  if (group === "fungus") return 800;
  if (group === "microbe") return 100000;
  return 500;
}

function frameAge(frame, maxTime) {
  return Number.isFinite(Number(frame?.ageMyr)) ? Number(frame.ageMyr) : Math.max(0, maxTime - (Number(frame?.time) || 0));
}

function interpolateFrameAtAge(frames, age, maxTime) {
  const ordered = frames.slice().sort((a, b) => frameAge(b, maxTime) - frameAge(a, maxTime));
  if (age >= frameAge(ordered[0], maxTime)) return { ...ordered[0], ageMyr: age };
  if (age <= frameAge(ordered.at(-1), maxTime)) return { ...ordered.at(-1), ageMyr: age };
  let older = ordered[0], younger = ordered.at(-1);
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = frameAge(ordered[i], maxTime), b = frameAge(ordered[i + 1], maxTime);
    if (a >= age && age >= b) { older = ordered[i]; younger = ordered[i + 1]; break; }
  }
  const oldAge = frameAge(older, maxTime), youngAge = frameAge(younger, maxTime);
  const blend = oldAge === youngAge ? 0 : clamp((oldAge - age) / (oldAge - youngAge), 0, 1);
  const mix = (a, b, Type) => {
    if (!a || !b || a.length !== b.length) return a || b || null;
    const result = new Type(a.length);
    for (let i = 0; i < a.length; i++) result[i] = Number(a[i]) * (1 - blend) + Number(b[i]) * blend;
    return result;
  };
  const source = blend < 0.5 ? older : younger;
  return {
    ...source, ageMyr: age, time: maxTime - age,
    temperatureDeciK: mix(older.temperatureDeciK, younger.temperatureDeciK, Float32Array),
    precipitationMmYr: mix(older.precipitationMmYr, younger.precipitationMmYr, Float32Array),
    elevationMeters: mix(older.elevationMeters, younger.elevationMeters, Float32Array),
    ruggednessMeters: mix(older.ruggednessMeters, younger.ruggednessMeters, Float32Array)
  };
}

function buildTimeline(climate, maxTime, anchors) {
  const base = (climate.frames || []).map(frame => ({ ...frame, ageMyr: frameAge(frame, maxTime) }));
  const ages = [...base.map(frame => frame.ageMyr), ...anchors.map(anchor => Number(anchor.ageMyr))]
    .filter(Number.isFinite).map(age => clamp(age, 0, maxTime));
  const unique = [...new Set(ages.map(age => Number(age.toFixed(6))))].sort((a, b) => b - a);
  if (unique.length < 2) throw new Error("At least two geological or constraint dates are needed to simulate a history.");
  return unique.map(age => {
    const exact = base.find(frame => Math.abs(frame.ageMyr - age) < 1e-5);
    return exact || interpolateFrameAtAge(base, age, maxTime);
  });
}

function rotate(q, v, inverse = false) {
  if (!q || q.length < 4) return v.slice();
  let [w, x, y, z] = q;
  if (inverse) { x = -x; y = -y; z = -z; }
  const [vx, vy, vz] = v, tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx];
}
function plateQuaternion(frame, id) {
  const plates = frame?.plateRotations;
  if (!Array.isArray(plates)) return null;
  const direct = plates[id];
  if (direct?.quat?.length >= 4) return direct.quat;
  return plates.find(item => item && Number(item.id) === Number(id))?.quat || null;
}

function prepareEnvironment(frame, cells, state) {
  const n = cells.length, temp = frame?.temperatureDeciK, rain = frame?.precipitationMmYr, surface = frame?.surfaceType;
  const elevation = frame?.elevationMeters, ruggedness = frame?.ruggednessMeters;
  const elevationKm = new Float32Array(n), ruggednessKm = new Float32Array(n);
  if (elevation && elevation.length >= n) for (let i = 0; i < n; i++) elevationKm[i] = Number(elevation[i]) / 1000;
  if (ruggedness && ruggedness.length >= n) for (let i = 0; i < n; i++) ruggednessKm[i] = Number(ruggedness[i]) / 1000;
  if (!temp || !rain || temp.length < n || rain.length < n) throw new Error("A saved climate frame is missing cell-level temperature or rainfall.");
  if (state.base.surfacePreference !== "any" && (!surface || surface.length < n)) {
    throw new Error("The paleoclimate archive is missing land/ocean classifications. Rebuild geological history.");
  }
  const fitness = new Float32Array(n), carrying = new Float32Array(n), productivity = new Float32Array(n), temperature = new Float32Array(n), logRain = new Float32Array(n);
  const preferences = state.base.preferences;
  for (let i = 0; i < n; i++) {
    const t = Number(temp[i]) / 10 - 273.15, r = Math.max(0, Number(rain[i]));
    const land = Number(surface?.[i]) === 1;
    const permitted = state.base.surfacePreference === "any" ||
      (state.base.surfacePreference === "land" && land) || (state.base.surfacePreference === "ocean" && !land);
    temperature[i] = t; logRain[i] = Math.log10(Math.max(1, r));
    if (!permitted) continue;
    const tBreadth = Math.max(1, state.traits.temperatureBreadthC[i]);
    const rBreadth = Math.max(0.08, state.traits.logPrecipitationBreadth[i]);
    const tz = (t - state.traits.temperatureOptimumC[i]) / tBreadth;
    const rz = land ? (logRain[i] - state.traits.logPrecipitationOptimum[i]) / rBreadth : 0;
    let fit = Math.exp(-0.5 * (tz * tz + (land ? rz * rz : 0)));
    if (preferences.tMin !== null && t < preferences.tMin) fit *= 0.08;
    if (preferences.tMax !== null && t > preferences.tMax) fit *= 0.08;
    if (land && preferences.rMin !== null && r < preferences.rMin) fit *= 0.08;
    if (land && preferences.rMax !== null && r > preferences.rMax) fit *= 0.08;
    const resource = rawProductivity(t, r, land);
    const mass = state.traits.logBodyMassKg[i];
    const targetMass = clamp(Math.log10(Math.max(0.05, resource * 40)) + 0.006 * clamp(15 - t, -30, 30), -2, 3);
    const massFit = Math.exp(-0.5 * Math.pow((mass - targetMass) / 2, 2));
    fit = clamp(fit * massFit, 0, 1);
    const carryingDensity = state.densityPerKm2 * state.cellAreaKm2 * resource * Math.pow(fit, 1.25) * state.capacityScale;
    fitness[i] = fit; productivity[i] = resource; carrying[i] = fit > 0.015 ? carryingDensity : 0;
  }
  return { fitness, carrying, productivity, temperature, logRain, surface, elevationKm, ruggednessKm };
}

function terrainDispersalFactor(from, to, environment) {
  const land = Number(environment.surface?.[from]) === 1 || Number(environment.surface?.[to]) === 1;
  if (!land) return 1;
  const uphillKm = Math.max(0, environment.elevationKm[to] - environment.elevationKm[from]);
  const ridgeKm = Math.max(environment.ruggednessKm[from], environment.ruggednessKm[to]);
  const uphillCost = Math.exp(-Math.max(0, uphillKm - 0.15) / 1.5);
  const ridgeCost = Math.exp(-Math.max(0, ridgeKm - 0.5) / 2.2);
  return clamp(uphillCost * ridgeCost, 0.01, 1);
}

function transportPopulation(state, fromFrame, toFrame, cells, spatial) {
  const n = cells.length, sourceOwner = fromFrame?.tectonicOwner, targetOwner = toFrame?.tectonicOwner;
  const sourceSurface = fromFrame?.surfaceType, targetSurface = toFrame?.surfaceType;
  if (!sourceOwner || !targetOwner || sourceOwner.length < n || targetOwner.length < n) return;
  if (!Array.isArray(fromFrame.plateRotations) || !Array.isArray(toFrame.plateRotations)) return;
  const next = new Float32Array(n), old = state.population;
  const sums = Object.fromEntries(TRAITS.map(key => [key, new Float64Array(n)]));
  const moments = Object.fromEntries(TRAITS.map(key => [key, new Float64Array(n)]));
  for (let i = 0; i < n; i++) {
    const amount = old[i];
    if (amount <= 0) continue;
    const plate = Number(sourceOwner[i]), isLand = Number(sourceSurface?.[i]) === 1;
    if (plate < 0 || (state.base.surfacePreference === "land" && !isLand) ||
        (state.base.surfacePreference === "ocean" && isLand)) continue;
    const qFrom = plateQuaternion(fromFrame, plate), qTo = plateQuaternion(toFrame, plate);
    if (!qFrom || !qTo) {
      if (Number(targetOwner[i]) === plate && (!targetSurface || (Number(targetSurface[i]) === 1) === isLand)) {
        next[i] += amount;
        for (const key of TRAITS) {
          sums[key][i] += amount * state.traits[key][i];
          moments[key][i] += amount * (state.variance[key][i] + state.traits[key][i] ** 2);
        }
      }
      continue;
    }
    const local = rotate(qFrom, [cells[i].x, cells[i].y, cells[i].z], true);
    const destination = rotate(qTo, local);
    const best = nearestMatchingCell(destination, cells, spatial, candidate =>
      Number(targetOwner[candidate]) === plate &&
      (!targetSurface || (Number(targetSurface[candidate]) === 1) === isLand)
    );
    if (best < 0) continue; // Plate subduction or lost habitat can remove this population.
    next[best] += amount;
    for (const key of TRAITS) {
      const mean = state.traits[key][i];
      sums[key][best] += amount * mean;
      moments[key][best] += amount * (state.variance[key][i] + mean * mean);
    }
  }
  for (let i = 0; i < n; i++) {
    if (next[i] <= 0) continue;
    for (const key of TRAITS) {
      const mean = sums[key][i] / next[i];
      state.traits[key][i] = mean;
      state.variance[key][i] = clamp(moments[key][i] / next[i] - mean * mean, VARIANCE[key] * 0.03, VARIANCE[key] * 16);
    }
  }
  state.population = next;
}

function connectedComponents(population, graph, threshold = 1) {
  const n = population.length, visited = new Uint8Array(n), queue = new Int32Array(n), groups = [];
  for (let i = 0; i < n; i++) {
    if (visited[i] || population[i] < threshold) continue;
    let head = 0, tail = 0;
    queue[tail++] = i; visited[i] = 1;
    const group = [];
    while (head < tail) {
      const at = queue[head++]; group.push(at);
      for (const next of graph.neighbors[at]) if (!visited[next] && population[next] >= threshold) {
        visited[next] = 1; queue[tail++] = next;
      }
    }
    groups.push(group);
  }
  return groups.sort((a, b) => b.length - a.length);
}

function weightedProfile(state, selection) {
  const result = Object.fromEntries(TRAITS.map(key => [key, 0]));
  const ids = selection?.length && typeof selection[0] === "number"
    ? selection : Array.from({ length: state.population.length }, (_, index) => index);
  let total = 0;
  for (const i of ids) {
    const weight = state.population[i];
    if (weight <= 0) continue;
    total += weight;
    for (const key of TRAITS) result[key] += state.traits[key][i] * weight;
  }
  if (total) for (const key of TRAITS) result[key] /= total;
  return { profile: result, population: total };
}

function populationSummary(state, ageMyr, frame, graph, cells) {
  const { profile, population } = weightedProfile(state, cells);
  let occupied = 0, fitnessSum = 0, qualityCells = 0;
  for (let i = 0; i < cells.length; i++) {
    if (state.population[i] >= 1) occupied++;
    if (state.lastFitness) { fitnessSum += state.lastFitness[i] * state.population[i]; qualityCells += state.population[i]; }
  }
  const components = connectedComponents(state.population, graph, 1);
  const regions = components.map(group => {
    let abundance = 0, x = 0, y = 0, z = 0;
    for (const id of group) { abundance += state.population[id]; x += cells[id].x; y += cells[id].y; z += cells[id].z; }
    const length = Math.hypot(x, y, z) || 1;
    return { cellCount: group.length, population: Math.round(abundance), centroid: { lon: Math.atan2(y, x) * DEG, lat: Math.asin(clamp(z / length, -1, 1)) * DEG } };
  });
  return {
    ageMyr, population: Math.round(population), occupiedCells: occupied,
    meanFitness: qualityCells ? fitnessSum / qualityCells : 0,
    traitProfile: profile, rangeRegions: regions,
    cellPopulation: encodePopulation(state.population)
  };
}

function encodePopulation(values) {
  let maximum = 0;
  for (const value of values) if (value > maximum) maximum = value;
  const scale = maximum > 0 ? maximum / 65535 : 1;
  const packed = new Uint16Array(values.length);
  if (maximum > 0) for (let i = 0; i < values.length; i++) packed[i] = Math.round(clamp(values[i] / scale, 0, 65535));
  return { values: packed, scale };
}

function decodePopulation(record) {
  if (!record?.values) return null;
  const result = new Float32Array(record.values.length), scale = Number(record.scale) || 1;
  for (let i = 0; i < result.length; i++) result[i] = record.values[i] * scale;
  return result;
}

function backcastSpread(state, environment, graph, dt, parameters, rng) {
  const n = state.population.length, old = state.population;
  const next = old.slice(), outgoing = new Float64Array(n), incoming = new Float64Array(n);
  const incomingTraits = Object.fromEntries(TRAITS.map(key => [key, new Float64Array(n)]));
  const incomingMoments = Object.fromEntries(TRAITS.map(key => [key, new Float64Array(n)]));
  const speed = Math.max(graph.meanCellKm, state.base.dispersalKmPerMyr * dt * parameters.backcastDispersalScale);
  const fraction = clamp(1 - Math.exp(-parameters.backcastSpreadRate * dt), 0, 0.45);
  for (let i = 0; i < n; i++) {
    const amount = old[i];
    if (amount < 1 || fraction <= 0) continue;
    const candidates = [];
    for (let j = 0; j < graph.neighbors[i].length; j++) {
      const target = graph.neighbors[i][j], distance = graph.distances[i][j];
      if (distance > speed + graph.meanCellKm || environment.fitness[target] < 0.035) continue;
      const terrainCost = terrainDispersalFactor(i, target, environment);
      const weight = environment.fitness[target] * terrainCost /
        (1 + distance / Math.max(1, speed));
      if (weight > 1e-6) candidates.push({ id: target, weight });
    }
    if (!candidates.length) continue;
    const moved = amount * fraction, totalWeight = candidates.reduce((s, item) => s + item.weight, 0);
    outgoing[i] += moved;
    for (const target of candidates) {
      const immigrants = moved * target.weight / totalWeight;
      incoming[target.id] += immigrants;
      for (const key of TRAITS) {
        const mean = state.traits[key][i];
        incomingTraits[key][target.id] += immigrants * mean;
        incomingMoments[key][target.id] += immigrants * (state.variance[key][i] + mean * mean);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const resident = Math.max(0, old[i] - outgoing[i]), total = resident + incoming[i];
    next[i] = total;
    if (incoming[i] <= 0 || total <= 0) continue;
    for (const key of TRAITS) {
      const residentMean = state.traits[key][i];
      const mean = (resident * residentMean + incomingTraits[key][i]) / total;
      const second = (
        resident * (state.variance[key][i] + residentMean * residentMean) +
        incomingMoments[key][i]
      ) / total;
      state.traits[key][i] = mean;
      state.variance[key][i] = clamp(second - mean * mean, VARIANCE[key] * 0.03, VARIANCE[key] * 16);
    }
  }
  state.population = next;
}

function applyOccurrenceAnchors(state, anchors, cells, report, frameAgeMyr, environment) {
  for (const anchor of anchors) {
    if (Math.abs(Number(anchor.ageMyr) - frameAgeMyr) > 1e-4) continue;
    const id = Number.isInteger(anchor.cellId) ? anchor.cellId : nearestCell(Number(anchor.lon), Number(anchor.lat), cells);
    if (id < 0 || id >= state.population.length) {
      report.push({ constraintId: anchor.id, status: "invalid", message: "The geographic pin is outside the simulation grid." });
      continue;
    }
    const existing = state.population[id];
    // A pin asserts presence at this location and date; abundance is inferred.
    state.population[id] = Math.max(existing, state.initialAnchorPopulation);
    const fitness = environment?.fitness?.[id] ?? 0;
    const resolution = Number(anchor.gridErrorKm);
    const resolutionText = Number.isFinite(resolution)
      ? " The pin resolves to the nearest geological mesh cell centre (" + Math.round(resolution).toLocaleString() + " km away)."
      : "";
    if (fitness < 0.05) {
      report.push({ constraintId: anchor.id, status: "conflict", gridErrorKm: resolution,
        message: "The required occurrence is in extremely unsuitable habitat. It is retained as a hard observation, but the model projects poor persistence without adaptation, dispersal, or a niche change." + resolutionText });
    } else {
      report.push({ constraintId: anchor.id, status: "satisfied", gridErrorKm: resolution,
        message: "The species is present at the required geological date and resolved map cell." + resolutionText });
    }
  }
}

function evolveTraits(state, environment, dt, parameters, rng) {
  if (dt <= 0) return;
  const selectionExposure = clamp(
    state.base.adaptationRatePerMyr * parameters.selectionStrength * dt * 8,
    0, 0.5
  );
  const mutationExposure = Math.max(0, parameters.mutationScale * dt * 0.002);
  for (let i = 0; i < state.population.length; i++) {
    if (state.population[i] < 1 || environment.fitness[i] < 0.015) continue;
    const traits = state.traits, variance = state.variance;
    const temperatureBreadth = Math.max(1, traits.temperatureBreadthC[i]);
    const precipitationBreadth = Math.max(0.08, traits.logPrecipitationBreadth[i]);
    const temperatureMismatch = (environment.temperature[i] - traits.temperatureOptimumC[i]) / temperatureBreadth;
    const precipitationMismatch = environment.surface[i] === 1
      ? (environment.logRain[i] - traits.logPrecipitationOptimum[i]) / precipitationBreadth : 0;
    const resource = environment.productivity[i];
    const targetMass = clamp(
      Math.log10(Math.max(0.05, resource * 40)) +
      0.006 * clamp(15 - environment.temperature[i], -30, 30),
      -2, 3
    );
    const localCapacity = Math.max(1, environment.carrying[i]);
    const densityPressure = clamp((localCapacity - state.population[i]) / localCapacity, -1, 1);
    const predatorPressure = state.predatorPressure?.[i] || 0;
    const foodPressure = state.foodPressure?.[i] || 0;

    const respond = (key, selectionGradient, min, max) => {
      const geneticVariance = Math.max(VARIANCE[key] * 0.03, variance[key][i]);
      const selectionChange = geneticVariance * selectionGradient * selectionExposure;
      const mutationSigma = Math.sqrt(geneticVariance * mutationExposure) * 0.04;
      traits[key][i] = clamp(
        traits[key][i] + selectionChange + rng.normal() * mutationSigma,
        min, max
      );
      // Mutation replenishes variation; directional selection removes a small share.
      const replenishment = VARIANCE[key] * mutationExposure;
      const selected = geneticVariance * Math.min(0.2, Math.abs(selectionGradient) * selectionExposure * 0.02);
      variance[key][i] = clamp(
        geneticVariance + replenishment - selected,
        VARIANCE[key] * 0.03, VARIANCE[key] * 16
      );
    };

    // A quantitative-trait response: heritable variance limits the response to local
    // selection. This is a population-genetic approximation, not an allele-frequency model.
    respond("temperatureOptimumC", temperatureMismatch, ...BOUNDS.temperatureOptimumC);
    if (environment.surface[i] === 1) {
      respond("logPrecipitationOptimum", precipitationMismatch, ...BOUNDS.logPrecipitationOptimum);
    }
    const temperatureBreadthGradient = (temperatureMismatch * temperatureMismatch - 1) * 0.06;
    respond("temperatureBreadthC", temperatureBreadthGradient, ...BOUNDS.temperatureBreadthC);
    if (environment.surface[i] === 1) {
      const rainBreadthGradient = (precipitationMismatch * precipitationMismatch - 1) * 0.04;
      respond("logPrecipitationBreadth", rainBreadthGradient, ...BOUNDS.logPrecipitationBreadth);
    }
    respond("logBodyMassKg", (targetMass - traits.logBodyMassKg[i]) / 2, ...BOUNDS.logBodyMassKg);
    respond("growthRatePerMyr", densityPressure * 0.16 - (traits.growthRatePerMyr[i] - 0.35) * 0.08,
      ...BOUNDS.growthRatePerMyr);
    respond("predatorResistance", predatorPressure * (1 - traits.predatorResistance[i]) * 0.7 - traits.predatorResistance[i] * 0.025,
      ...BOUNDS.predatorResistance);
    respond("huntingEfficiency", foodPressure * 0.55 - (traits.huntingEfficiency[i] - 1) * 0.06,
      ...BOUNDS.huntingEfficiency);
    respond("foragingEfficiency", (1 - resource) * 0.12 - (traits.foragingEfficiency[i] - 1) * 0.04,
      ...BOUNDS.foragingEfficiency);
  }
}

function demographicStep(state, environment, dt, graph, parameters, relationships, guildStates, speciesId) {
  const n = state.population.length, pop = state.population, next = new Float32Array(n);
  const growth = state.base.growthRatePerMyr;
  const decline = 0.12;
  const changes = new Float64Array(n), migrationIn = new Float64Array(n);
  const migrationTraitSums = Object.fromEntries(TRAITS.map(key => [key, new Float64Array(n)]));
  const migrationTraitMoments = Object.fromEntries(TRAITS.map(key => [key, new Float64Array(n)]));
  state.predatorPressure = new Float32Array(n); state.foodPressure = new Float32Array(n);
  const foodEffect = new Float32Array(n); foodEffect.fill(1);
  const mortalityEffect = new Float32Array(n); mortalityEffect.fill(1);
  const competitionEffect = new Float32Array(n); competitionEffect.fill(1);
  for (const relation of relationships) {
    const source = relation.sourceSpeciesId === speciesId, target = relation.targetSpeciesId === speciesId;
    if (!source && !target) continue;
    const partnerId = source ? relation.targetSpeciesId : relation.sourceSpeciesId;
    const partner = guildStates.get(partnerId);
    if (!partner) continue;
    for (let i = 0; i < n; i++) {
      const other = partner[i] || 0, own = pop[i] || 0;
      if (relation.type === "preys-on" && source) {
        const availability = other / (other + Math.max(1, environment.carrying[i] * 0.08));
        foodEffect[i] *= 0.1 + 0.9 * availability;
        state.foodPressure[i] = Math.max(state.foodPressure[i], availability);
      } else if (relation.type === "preys-on" && target) {
        const pressure = other / (other + Math.max(1, own * 1.5));
        mortalityEffect[i] *= clamp(1 - 0.65 * pressure * (1 - state.traits.predatorResistance[i]), 0.08, 1);
        state.predatorPressure[i] = 1 - (1 - state.predatorPressure[i]) * (1 - pressure);
      } else if (relation.type === "competes-with") {
        competitionEffect[i] *= 1 / (1 + 0.5 * other / Math.max(1, environment.carrying[i]));
      } else if (relation.type === "parasitizes" && target) {
        mortalityEffect[i] *= clamp(1 - 0.35 * other / Math.max(1, own + other), 0.3, 1);
      } else if (["symbiotic-with", "pollinates", "hosts"].includes(relation.type) && other > 0) {
        foodEffect[i] *= 1.025;
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const amount = pop[i], fit = environment.fitness[i];
    const capacity = environment.carrying[i] * competitionEffect[i];
    if (amount <= 0) continue;
    if (capacity > 0.5 && fit > 0.025) {
      const r = Math.max(0.005, growth * foodEffect[i] * mortalityEffect[i]);
      const e = Math.exp(clamp(-r * dt, -50, 50));
      const updated = capacity / Math.max(1e-9, 1 + (capacity / Math.max(0.01, amount) - 1) * e);
      next[i] = Math.max(0, updated);
    } else {
      const stress = fit < 0.01 ? 2.5 : 1.2;
      next[i] = amount * Math.exp(clamp(-decline * stress * dt, -50, 0));
    }
  }
  // Dispersal removes emigrants from the source. Migrants carry their local inherited
  // trait means and variance into the destination (gene flow), not just their abundance.
  for (let i = 0; i < n; i++) {
    const amount = next[i];
    if (amount < 1) continue;
    const reach = state.base.dispersalKmPerMyr * parameters.dispersalScale * dt;
    if (reach < graph.meanCellKm * 0.5) continue;
    const targets = [];
    for (let j = 0; j < graph.neighbors[i].length; j++) {
      const id = graph.neighbors[i][j], distance = graph.distances[i][j];
      if (distance > reach + graph.meanCellKm * 0.25 || environment.fitness[id] < 0.04) continue;
      const terrainCost = terrainDispersalFactor(i, id, environment);
      const weight = environment.fitness[id] * terrainCost /
        (1 + distance / Math.max(graph.meanCellKm, reach));
      if (weight > 1e-6) targets.push({ id, weight });
    }
    if (!targets.length) continue;
    const moved = amount * clamp(1 - Math.exp(-parameters.migrationRate * dt), 0, 0.55);
    if (moved <= 0) continue;
    const weight = targets.reduce((total, item) => total + item.weight, 0);
    next[i] -= moved;
    for (const target of targets) {
      const immigrants = moved * target.weight / weight;
      changes[target.id] += immigrants;
      migrationIn[target.id] += immigrants;
      for (const key of TRAITS) {
        const mean = state.traits[key][i], variance = state.variance[key][i];
        migrationTraitSums[key][target.id] += immigrants * mean;
        migrationTraitMoments[key][target.id] += immigrants * (variance + mean * mean);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const resident = Math.max(0, next[i]);
    const total = Math.max(0, resident + changes[i]);
    if (migrationIn[i] > 0 && total > 0) {
      for (const key of TRAITS) {
        const residentMean = state.traits[key][i];
        const mean = (resident * residentMean + migrationTraitSums[key][i]) / total;
        const secondMoment = (
          resident * (state.variance[key][i] + residentMean * residentMean) +
          migrationTraitMoments[key][i]
        ) / total;
        state.traits[key][i] = mean;
        state.variance[key][i] = clamp(
          secondMoment - mean * mean,
          VARIANCE[key] * 0.03, VARIANCE[key] * 16
        );
      }
    }
    pop[i] = total;
  }
  state.lastFitness = environment.fitness;
  evolveTraits(state, environment, dt, parameters, randomFor(state.seed + ":" + state.step++));
}

function traitDistance(a, b) {
  const scales = { temperatureOptimumC: 8, logPrecipitationOptimum: 0.45, temperatureBreadthC: 6,
    logPrecipitationBreadth: 0.3, logBodyMassKg: 1, dispersalKmPerMyr: 0.7, growthRatePerMyr: 0.3,
    predatorResistance: 0.25, foragingEfficiency: 0.4, huntingEfficiency: 0.4 };
  let total = 0;
  for (const key of TRAITS) {
    const av = key === "dispersalKmPerMyr" ? Math.log1p(a[key]) : a[key];
    const bv = key === "dispersalKmPerMyr" ? Math.log1p(b[key]) : b[key];
    total += Math.pow((av - bv) / scales[key], 2);
  }
  return Math.sqrt(total / TRAITS.length);
}

function cloneComponent(parent, group, ageMyr) {
  // Derive a stable substream from the source lineage, divergence date and spatial
  // component. Sibling branches should be independently stochastic but replayable.
  const componentKey = group.slice().sort((a, b) => a - b).slice(0, 16).join(",");
  const branchSeed = parent.seed + ":branch:" + Number(ageMyr).toFixed(6) + ":" + componentKey;
  const childId = makeId();
  const child = {
    ...parent, id: childId, speciesId: "generated:" + childId, parentSpeciesId: parent.speciesId,
    name: parent.name + " descendant", parentLineageId: parent.id,
    seed: branchSeed,
    population: new Float32Array(parent.population.length),
    traits: Object.fromEntries(TRAITS.map(key => [key, new Float32Array(parent.population.length)])),
    variance: Object.fromEntries(TRAITS.map(key => [key, new Float32Array(parent.population.length)])),
    history: [], children: [], isolation: new Map(), active: true, step: 0, isGenerated: true
  };
  for (const id of group) {
    child.population[id] = parent.population[id]; parent.population[id] = 0;
    for (const key of TRAITS) { child.traits[key][id] = parent.traits[key][id]; child.variance[key][id] = parent.variance[key][id]; }
  }
  return child;
}

function updateIsolation(state, age, dt, graph, parameters) {
  if (dt <= 0 || !state.active || state.population.reduce((sum, v) => sum + (v >= 1 ? 1 : 0), 0) < 12) return [];
  const groups = connectedComponents(state.population, graph, 1);
  if (groups.length < 2) { state.isolation.clear(); return []; }
  const dominantProfile = weightedProfile(state, groups[0]).profile;
  const children = [], nextIsolation = new Map(), usedPriorKeys = new Set();
  for (const group of groups.slice(1)) {
    if (group.length < Math.max(4, Math.ceil(state.population.length * 0.0005))) continue;
    const groupProfile = weightedProfile(state, group).profile, current = new Set(group);
    const distance = traitDistance(dominantProfile, groupProfile);
    let matchedKey = null, matchedOverlap = 0;
    for (const [key, prior] of state.isolation) {
      if (usedPriorKeys.has(key) || !Array.isArray(prior.cells)) continue;
      let intersection = 0; for (const id of prior.cells) if (current.has(id)) intersection++;
      const union = prior.cells.length + group.length - intersection, overlap = union ? intersection / union : 0;
      if (overlap > matchedOverlap) { matchedOverlap = overlap; matchedKey = key; }
    }
    const prior = matchedKey && matchedOverlap >= 0.2 ? state.isolation.get(matchedKey) : { duration: 0 };
    const key = matchedKey && matchedOverlap >= 0.2 ? matchedKey : "component-" + String(group[0]);
    usedPriorKeys.add(key);
    const duration = Number(prior.duration || 0) + dt;
    nextIsolation.set(key, { duration, distance, cells: group.slice() });
    if (duration < parameters.speciationIsolationMyr) continue;
    const child = cloneComponent(state, group, age); child.originAgeMyr = age; child.isolation.clear();
    children.push({ state: child, event: { type:"speciation", ageMyr:age, parentLineageId:state.id,
      childLineageId:child.id, parentSpeciesId:state.speciesId, childSpeciesId:child.speciesId,
      isolatedMyr:duration, traitDistance:distance,
      phenotypeDivergence:distance>=parameters.divergenceThreshold } });
    nextIsolation.delete(key);
  }
  state.isolation = nextIsolation;
  return children;
}

function normalizeParameters(source = {}) {
  const read = (key, fallback, min, max) => {
    const value = Number(source[key]);
    return Number.isFinite(value) ? clamp(value, min, max) : fallback;
  };
  return {
    migrationRate: read("migrationRate", 0.025, 0, 1),
    dispersalScale: read("dispersalScale", 1, 0, 20),
    backcastSpreadRate: read("backcastSpreadRate", 0.012, 0, 0.2),
    backcastDispersalScale: read("backcastDispersalScale", 0.45, 0, 2),
    selectionStrength: read("selectionStrength", 1, 0.05, 5),
    mutationScale: read("mutationScale", 1, 0.05, 5),
    speciationIsolationMyr: read("speciationIsolationMyr", 12, 1, 10000),
    divergenceThreshold: read("divergenceThreshold", 0.72, 0.1, 3),
    descendantFounderFraction: read("descendantFounderFraction", 0.08, 0.01, 0.5),
    maxLineages: Math.round(read("maxLineages", 64, 1, 256)),
    randomSeed: String(source.randomSeed ?? "world-evolution")
  };
}

function populationTotal(state) {
  let total = 0;
  for (const value of state.population) total += Math.max(0, Number(value) || 0);
  return total;
}

function meanTraitValue(array, fallback = 0) {
  if (!array?.length) return fallback;
  let total = 0, count = 0;
  const stride = Math.max(1, Math.floor(array.length / 256));
  for (let i = 0; i < array.length; i += stride) {
    const value = Number(array[i]);
    if (Number.isFinite(value)) { total += value; count++; }
  }
  return count ? total / count : fallback;
}

function extinctionVulnerability(state, cellCount) {
  const total = populationTotal(state);
  let occupied = 0;
  for (const value of state.population) if (value >= 1) occupied++;
  const traits = state.traits || {};
  const abundanceRisk = 1 - clamp(Math.log1p(total) / Math.log1p(Math.max(100, cellCount * 500)), 0, 1);
  const rangeRisk = 1 - clamp(occupied / Math.max(1, cellCount * 0.2), 0, 1);
  const dispersal = meanTraitValue(traits.dispersalKmPerMyr, 300);
  const thermalBreadth = meanTraitValue(traits.temperatureBreadthC, 12);
  const rainfallBreadth = meanTraitValue(traits.logPrecipitationBreadth, 0.55);
  const logMass = meanTraitValue(traits.logBodyMassKg, 1);
  const dispersalRisk = 1 - clamp(dispersal / 5000, 0, 1);
  const nicheRisk = 1 - clamp((thermalBreadth / 40 + rainfallBreadth / 1.7) / 2, 0, 1);
  const bodySizeRisk = clamp((logMass + 1) / 6, 0, 1);
  return abundanceRisk * 0.30 + rangeRisk * 0.22 + dispersalRisk * 0.16 +
    nicheRisk * 0.18 + bodySizeRisk * 0.14;
}

function applyMassExtinctionBarrier(event, ageMyr, frameIndex, states, speciesAnchors, events, constraintReport, cellCount) {
  const active = states.filter(state => state.active && frameIndex >= state.startIndex);
  const required = state => (speciesAnchors.get(state.speciesId) || []).some(anchor =>
    Number(anchor.ageMyr) <= ageMyr + 1e-4
  );
  const protectedStates = active.filter(required);
  const candidates = active.filter(state => !required(state)).map(state => ({
    state, vulnerability: extinctionVulnerability(state, cellCount)
  })).sort((a, b) => b.vulnerability - a.vulnerability || String(a.state.id).localeCompare(String(b.state.id)));

  // Severity is the target share of unprotected lineages removed at the barrier.
  // Keep at least one lineage globally; dated younger occurrences are hard survival constraints.
  const targetLosses = Math.round(candidates.length * event.severity);
  const killCount = Math.min(targetLosses, Math.max(0, active.length - 1), candidates.length);
  const victims = candidates.slice(0, killCount);
  const victimIds = new Set(victims.map(item => item.state.id));
  const populationBefore = active.reduce((sum, state) => sum + populationTotal(state), 0);
  for (const { state, vulnerability } of victims) {
    const population = populationTotal(state);
    state.extinctionAgeMyr = ageMyr;
    state.extinctionEventId = event.id;
    state.active = false;
    state.population.fill(0);
    events.push({
      type: "extinction", ageMyr, lineageId: state.id, speciesId: state.speciesId,
      population, vulnerability, source: "mass-extinction-event", eventId: event.id
    });
  }

  const retention = clamp(1 - event.severity * 0.72, 0.12, 0.96);
  let populationAfter = 0;
  for (const state of active) {
    if (victimIds.has(state.id)) continue;
    for (let i = 0; i < state.population.length; i++) {
      const remaining = state.population[i] * retention;
      state.population[i] = remaining < 0.5 ? 0 : remaining;
    }
    populationAfter += populationTotal(state);
  }
  const summary = {
    id: event.id,
    type: "mass-extinction",
    name: event.name,
    ageMyr,
    severity: event.severity,
    candidateLineages: candidates.length,
    protectedLineages: protectedStates.length,
    lineagesPruned: victims.length,
    populationBefore,
    populationAfter,
    survivorRetention: retention,
    source: "user-constraint"
  };
  events.push(summary);
  constraintReport.push({
    eventId: event.id,
    status: "applied",
    message: event.name + " pruned " + victims.length + " of " + candidates.length +
      " unprotected lineages and reduced surviving populations to " +
      Math.round(retention * 100) + "% at " + ageMyr.toFixed(2) + " Ma. " +
      protectedStates.length + " lineages were protected by younger dated occurrence pins."
  });
  return summary;
}

export function runEvolutionSimulation(options = {}) {
  const climate = options.climate, maxTime = Math.max(0, Number(options.maxTimeMyr) || 0);
  if (!Array.isArray(climate?.frames) || climate.frames.length < 2) throw new Error("At least two saved geological climate frames are required.");
  const mesh = options.mesh, cells = makeCells(mesh), radiusKm = clamp(Number(options.planetRadiusKm) || EARTH_RADIUS_KM, 100, 100000);
  const graph = buildGraph(mesh, cells, radiusKm), spatial = makeSpatialIndex(cells), parameters = normalizeParameters(options.parameters);
  const allSpecies = Array.isArray(options.species) ? options.species : (options.seeds || []);
  const speciesById = new Map(allSpecies.filter(item => item?.id).map(item => [item.id, item]));
  const constraints = (Array.isArray(options.constraints) ? options.constraints : []).filter(Boolean);
  const occurrences = constraints.filter(item => item.type === "occurrence" && speciesById.has(item.speciesId));
  const relationshipConstraints = constraints.filter(item => item.type === "relatedness" &&
    speciesById.has(item.speciesAId) && speciesById.has(item.speciesBId) && item.speciesAId !== item.speciesBId);
  const extinctionEvents = (Array.isArray(options.extinctionEvents) ? options.extinctionEvents : [])
    .filter(item => item && Number.isFinite(Number(item.ageMyr)) && Number(item.ageMyr) >= 0 &&
      Number(item.ageMyr) <= maxTime)
    .map(item => ({
      id: String(item.id || makeId()),
      name: String(item.name || "Mass extinction event"),
      ageMyr: clamp(Number(item.ageMyr), 0, maxTime),
      severity: clamp(Number(item.severity) || 0.5, 0.05, 0.95)
    }))
    .sort((a, b) => b.ageMyr - a.ageMyr || a.id.localeCompare(b.id));
  if (!occurrences.length && !allSpecies.some(item => item.baselineSpecies)) throw new Error("Add at least one dated map occurrence or use a baseline organism before reconstructing evolutionary history.");
  for (const anchor of occurrences) {
    if (!Number.isFinite(Number(anchor.ageMyr)) || Number(anchor.ageMyr) < 0 || Number(anchor.ageMyr) > maxTime ||
        !Number.isFinite(Number(anchor.lon)) || !Number.isFinite(Number(anchor.lat)) ||
        Math.abs(Number(anchor.lat)) > 90) {
      throw new Error("Every occurrence needs a date inside the geological archive and a valid longitude/latitude pin.");
    }
  }
  for (const relation of relationshipConstraints) {
    if (!occurrences.some(item => item.speciesId === relation.speciesAId) ||
        !occurrences.some(item => item.speciesId === relation.speciesBId)) {
      throw new Error("Both species in a relatedness constraint need at least one dated occurrence.");
    }
  }
  const oldestObservation = speciesId => Math.max(...occurrences
    .filter(item => item.speciesId === speciesId).map(item => Number(item.ageMyr)));
  const ageAtConstraint = speciesId => {
    const origin = Number(speciesById.get(speciesId)?.originAgeMyr);
    return Math.max(Number.isFinite(origin) ? clamp(origin, 0, maxTime) : 0, oldestObservation(speciesId));
  };
  const relationshipDates = relationshipConstraints.map(relation => {
    const minimum = Math.max(ageAtConstraint(relation.speciesAId), ageAtConstraint(relation.speciesBId));
    const hasExplicitAge = relation.mrcaAgeMyr !== null && relation.mrcaAgeMyr !== undefined &&
      String(relation.mrcaAgeMyr).trim() !== "";
    const explicit = hasExplicitAge ? Number(relation.mrcaAgeMyr) : null;
    const degree = relation.degree === "distant" ? "distant" : "close";
    if (hasExplicitAge && (!Number.isFinite(explicit) || explicit < 0 || explicit > maxTime)) {
      throw new Error("A common-ancestor age must be inside the saved geological history.");
    }
    if (hasExplicitAge && explicit < minimum - 1e-4) {
      const a = speciesById.get(relation.speciesAId), b = speciesById.get(relation.speciesBId);
      throw new Error(
        "The requested common ancestor (" + explicit + " Ma) is younger than the oldest known occurrence or first appearance of " +
        (a?.localName || a?.name || "species A") + " and " + (b?.localName || b?.name || "species B") +
        " (at least " + minimum.toFixed(2) + " Ma). Move the ancestor farther into the past or correct the observations."
      );
    }
    const inferredAge = minimum + maxTime * (degree === "distant" ? 0.4 : 0.06);
    return {
      constraintId: relation.id, speciesAId: relation.speciesAId, speciesBId: relation.speciesBId,
      degree, minimumAgeMyr: minimum,
      ageMyr: hasExplicitAge ? explicit : clamp(inferredAge, minimum, maxTime),
      explicit: hasExplicitAge
    };
  });
  // Explicit descendants, domesticated stock, and materialized naturally speciated
  // lineages branch at their recorded origin. Morphology itself never triggers speciation.
  const directDescendants = allSpecies.filter(item => ["explicit-descendant", "simulated-speciation", "domestication"].includes(item.ancestryMode));
  const directChildIds = new Set();
  const occurrenceOriginOverrides = new Set();
  const ancestryDepth = new Map();
  function depthOf(speciesId, stack = new Set()) {
    if (ancestryDepth.has(speciesId)) return ancestryDepth.get(speciesId);
    if (stack.has(speciesId)) throw new Error("The species ancestry contains a cycle. Correct the parent relationships before reconstructing evolution.");
    const species = speciesById.get(speciesId);
    if (!species) throw new Error("A species ancestry relationship refers to a missing species record.");
    const parents = ["explicit-descendant", "simulated-speciation", "domestication"].includes(species.ancestryMode) && Array.isArray(species.parentSpeciesIds)
      ? species.parentSpeciesIds : [];
    if (parents.length > 1) throw new Error("Multiple-parent or hybrid ancestry is recorded for " + (species.localName || species.name || speciesId) + ", but the current population solver supports one direct ancestor per explicitly founded descendant.");
    const depth = parents.length ? depthOf(parents[0], new Set([...stack, speciesId])) + 1 : 0;
    ancestryDepth.set(speciesId, depth);
    return depth;
  }
  for (const child of directDescendants) depthOf(child.id);
  directDescendants.sort((a, b) => ancestryDepth.get(a.id) - ancestryDepth.get(b.id) || String(a.id).localeCompare(String(b.id)));
  for (const child of directDescendants) {
    const parents = child.parentSpeciesIds || [];
    if (parents.length !== 1 || !speciesById.has(parents[0])) {
      throw new Error("The descendant " + (child.localName || child.name || child.id) + " needs one existing ancestor species.");
    }
    const parent = speciesById.get(parents[0]);
    let originAge = Number(child.originAgeMyr);
    if (!Number.isFinite(originAge) || originAge < 0 || originAge > maxTime) {
      throw new Error("The descendant " + (child.localName || child.name || child.id) + " needs a recorded origin date inside the geological archive.");
    }
    const childOccurrences = occurrences.filter(item => item.speciesId === child.id);
    const oldestChildOccurrence = childOccurrences.length
      ? Math.max(...childOccurrences.map(item => Number(item.ageMyr))) : NaN;
    const parentOccurrences = occurrences.filter(item => item.speciesId === parent.id);
    const oldestParentOccurrence = parentOccurrences.length
      ? Math.max(...parentOccurrences.map(item => Number(item.ageMyr))) : NaN;
    const parentOrigin = parent.originAgeMyr == null ? null : Number(parent.originAgeMyr);
    const parentOriginIsContradicted = Number.isFinite(parentOrigin) &&
      Number.isFinite(oldestParentOccurrence) && oldestParentOccurrence > parentOrigin + 1e-4;
    const parentFirstAppearance = parentOrigin == null || parentOriginIsContradicted
      ? maxTime
      : Math.max(clamp(parentOrigin, 0, maxTime),
        Number.isFinite(oldestParentOccurrence) ? oldestParentOccurrence : parentOrigin);
    if (childOccurrences.length && oldestChildOccurrence > originAge + 1e-4) {
      // The child's recorded split date was too young to contain a required
      // occurrence. Move the branch back to the earliest supported parental
      // history, not merely to the child's pin date.
      originAge = Math.max(originAge, oldestChildOccurrence, parentFirstAppearance);
      child.originAgeMyr = originAge;
      occurrenceOriginOverrides.add(child.id);
    }
    if (!Number.isFinite(parentFirstAppearance) || parentFirstAppearance < originAge - 1e-4) {
      throw new Error("The ancestor " + (parent.localName || parent.name || parent.id) + " is not established in the reconstruction before " +
        (child.localName || child.name || child.id) + " originates. Its occurrence pins cannot be reconciled with the recorded ancestry.");
    }
    if (!["explicit-descendant", "simulated-speciation", "domestication"].includes(parent.ancestryMode) && !parentOccurrences.length) {
      throw new Error("Add at least one dated occurrence for the ancestor " + (parent.localName || parent.name || parent.id) + " before reconstructing its descendants.");
    }
    directChildIds.add(child.id);
    depthOf(child.id);
  }
  // Extinction and explicit ancestry dates are exact simulation steps.
  const eventDates = extinctionEvents.map(event => ({ ageMyr: event.ageMyr }));
  const ancestryDates = directDescendants.map(item => ({ ageMyr: Number(item.originAgeMyr) }));
  const frames = buildTimeline(climate, maxTime, [...occurrences, ...relationshipDates, ...eventDates, ...ancestryDates]), n = cells.length;
  const areaPerCellKm2 = 4 * Math.PI * radiusKm * radiusKm / n;
  const rng = randomFor(parameters.randomSeed), constraintReport = [], events = [], states = [], backcasts = new Map();
  for (const speciesId of occurrenceOriginOverrides) {
    constraintReport.push({
      speciesId, status: "conflict",
      message: "A required occurrence predates the recorded descendant origin. The lineage was branched earlier in the ancestor's reconstructed history so the dated presence can be enforced; the exact first-appearance date remains uncertain."
    });
  }
  const speciesAnchors = new Map();
  for (const anchor of occurrences) {
    if (!speciesAnchors.has(anchor.speciesId)) speciesAnchors.set(anchor.speciesId, []);
    const cellId = nearestCell(Number(anchor.lon), Number(anchor.lat), cells);
    const cell = cells[cellId], lon = Number(anchor.lon) * RAD, lat = Number(anchor.lat) * RAD;
    const pin = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
    const errorKm = Math.acos(clamp(cell.x * pin[0] + cell.y * pin[1] + cell.z * pin[2], -1, 1)) * radiusKm;
    speciesAnchors.get(anchor.speciesId).push({
      ...anchor, cellId, resolvedLon: cell.lon, resolvedLat: cell.lat, gridErrorKm: errorKm
    });
  }
  for (const [speciesId, anchors] of speciesAnchors) {
    // Explicit descendants are founded from their ancestor's population at the
    // recorded split date, rather than being backcast as unrelated root species.
    if (directChildIds.has(speciesId)) continue;
    const species = speciesById.get(speciesId), base = traitsFor(species);
    // One pin establishes a small founding population. Its magnitude is a
    // broad abundance prior from body mass and cell area, not a hand-entered range.
    const initialAnchorPopulation = clamp(
      Math.round(densityPrior(species, base) * areaPerCellKm2 * 0.0005), 5, 300
    );
    const state = {
      id: makeId(), speciesId, seedSpeciesId: speciesId, name: species.localName || species.name || "Unnamed species",
      parentLineageId: null, parentSpeciesId: speciesId, originAgeMyr: species.originAgeMyr,
      species, base, traits: makeTraitArrays(n, base), variance: makeVarianceArrays(n),
      population: new Float32Array(n), initialAnchorPopulation,
      densityPerKm2: densityPrior(species, base), cellAreaKm2: areaPerCellKm2,
      capacityScale: 1,
      history: [], children: [], active: true, isolation: new Map(), step: 0, seed: parameters.randomSeed + ":" + speciesId
    };
    anchors.sort((a, b) => Number(b.ageMyr) - Number(a.ageMyr));
    const oldestAnchor = anchors[0];
    const anchorIndex = frames.reduce((best, frame, index) =>
      Math.abs(frame.ageMyr - Number(oldestAnchor.ageMyr)) < Math.abs(frames[best].ageMyr - Number(oldestAnchor.ageMyr)) ? index : best, 0);
    const recordedOriginAge = species.originAgeMyr == null
      ? Number(oldestAnchor.ageMyr)
      : Math.max(clamp(Number(species.originAgeMyr), 0, maxTime), Number(oldestAnchor.ageMyr));
    const recordedOriginIndex = frames.reduce((best, frame, index) =>
      Math.abs(frame.ageMyr - recordedOriginAge) < Math.abs(frames[best].ageMyr - recordedOriginAge) ? index : best, 0);
    const pinPredatesDeclaredOrigin = species.originAgeMyr != null &&
      Number.isFinite(Number(species.originAgeMyr)) &&
      Number(oldestAnchor.ageMyr) > Number(species.originAgeMyr) + 1e-4;
    // A pin that predates a declared origin invalidates that origin. Reconstruct
    // the earlier history rather than clipping the species to the pin's date.
    const backcastFloorIndex = species.originAgeMyr == null || pinPredatesDeclaredOrigin
      ? 0 : recordedOriginIndex;
    const backcast = new Map();
    for (const anchor of anchors.filter(item => Math.abs(Number(item.ageMyr) - frames[anchorIndex].ageMyr) < 1e-4)) {
      const sameDatePins = anchors.filter(item => Math.abs(Number(item.ageMyr) - Number(oldestAnchor.ageMyr)) < 1e-4).length;
      const abundance = initialAnchorPopulation / Math.max(1, sameDatePins);
      state.population[anchor.cellId] += abundance;
    }
    const backcastState = {
      ...state, population: state.population.slice(),
      traits: makeTraitArrays(n, base), variance: makeVarianceArrays(n)
    };
    backcast.set(anchorIndex, backcastState.population.slice());
    // Retrodictive range reconstruction: spread only through habitat reachable on the older plate configuration.
    for (let index = anchorIndex; index > backcastFloorIndex; index--) {
      const from = frames[index], to = frames[index - 1], dt = Math.max(0, to.ageMyr - from.ageMyr);
      transportPopulation(backcastState, from, to, cells, spatial);
      const environment = prepareEnvironment(to, cells, backcastState);
      backcastSpread(backcastState, environment, graph, dt, parameters, rng);
      backcast.set(index - 1, backcastState.population.slice());
    }
    backcasts.set(speciesId, backcast);
    // The known occurrence is the starting demographic condition. Older backcast states are retained separately as reconstructions.
    const originIndex = recordedOriginIndex;
    state.startIndex = originIndex;
    state.startAgeMyr = frames[originIndex].ageMyr;
    state.population = (backcast.get(originIndex) || backcast.get(anchorIndex) || new Float32Array(n)).slice();
    states.push(state);
  }

  // Baseline organisms seed suitable habitat at the oldest archived frame, without
  // inventing point occurrences or pretending their initial ranges are observed.
  for (const species of allSpecies.filter(item => item.baselineSpecies && !speciesAnchors.has(item.id))) {
    const base=traitsFor(species);
    const state={id:makeId(),speciesId:species.id,seedSpeciesId:species.id,name:species.localName||species.name||"Baseline species",
      parentLineageId:null,parentSpeciesId:species.id,originAgeMyr:frames[0].ageMyr,species,base,
      traits:makeTraitArrays(n,base),variance:makeVarianceArrays(n),population:new Float32Array(n),
      initialAnchorPopulation:0,densityPerKm2:densityPrior(species,base),cellAreaKm2:areaPerCellKm2,
      capacityScale:1,history:[],children:[],active:true,isolation:new Map(),step:0,
      seed:parameters.randomSeed+":baseline:"+species.id,startIndex:0,startAgeMyr:frames[0].ageMyr,isBaselineSeed:true};
    const environment=prepareEnvironment(frames[0],cells,state);
    for(let i=0;i<n;i++)if(environment.fitness[i]>=0.12&&environment.carrying[i]>0)
      state.population[i]=Math.max(1,Math.min(environment.carrying[i]*0.002,state.densityPerKm2*areaPerCellKm2*0.002));
    if(populationTotal(state)>0)states.push(state);
  }

  // Pairwise relatedness constraints add explicit inferred common-ancestor lineages.
  const inferredAncestors = [];
  for (const relation of relationshipConstraints) {
    const timing = relationshipDates.find(item => item.constraintId === relation.id);
    const degree = timing?.degree || "close";
    const divergenceAgeMyr = Number(timing?.ageMyr);
    inferredAncestors.push({
      id: makeId(), constraintId: relation.id, name: "Inferred common ancestor",
      speciesAId: relation.speciesAId, speciesBId: relation.speciesBId,
      degree, divergenceAgeMyr, uncertaintyMyr: timing?.explicit ? 0 : maxTime * (degree === "distant" ? 0.15 : 0.04),
      confidence: "inferred"
    });
    constraintReport.push({ constraintId: relation.id, status: "inferred", message: "A shared ancestral lineage was inserted at approximately " + divergenceAgeMyr.toFixed(2) + " million years ago. The relationship is a topological constraint, not evidence of a known fossil ancestor." });
  }

  // Pins are required presences, not the species' first or last appearance.
  // Continue from an independent origin; if none is known, seed the forward run
  // at the archive boundary from its retrodictive backcast.
  for (const state of states) {
    if(state.isBaselineSeed)continue;
    const relatedAges = inferredAncestors
      .filter(item => item.speciesAId === state.speciesId || item.speciesBId === state.speciesId)
      .map(item => item.divergenceAgeMyr);
    const anchors = speciesAnchors.get(state.speciesId) || [];
    const oldestAnchorAge = Math.max(...anchors.map(item => Number(item.ageMyr)));
    const declaredOrigin = state.species.originAgeMyr == null ? null : Number(state.species.originAgeMyr);
    const hasDeclaredOrigin = Number.isFinite(declaredOrigin);
    const originOverriddenByOccurrence = hasDeclaredOrigin && oldestAnchorAge > declaredOrigin + 1e-4;
    const inferredOrigin = relatedAges.length ? Math.min(...relatedAges) : null;
    const requestedOrigin = originOverriddenByOccurrence
      ? inferredOrigin
      : (hasDeclaredOrigin ? declaredOrigin : inferredOrigin);
    const originAge = requestedOrigin == null ? maxTime : clamp(requestedOrigin, 0, maxTime);
    state.startIndex = frames.reduce((best, frame, index) =>
      Math.abs(frame.ageMyr - originAge) < Math.abs(frames[best].ageMyr - originAge) ? index : best, 0);
    state.startAgeMyr = frames[state.startIndex].ageMyr;
    const backcast = backcasts.get(state.speciesId);
    state.population = (backcast?.get(state.startIndex) || backcast?.get(
      frames.reduce((best, frame, index) => Math.abs(frame.ageMyr - oldestAnchorAge) < Math.abs(frames[best].ageMyr - oldestAnchorAge) ? index : best, 0)
    ) || new Float32Array(n)).slice();
    state.originAgeMyr = requestedOrigin == null ? null : state.startAgeMyr;
    state.originOverriddenByOccurrence = originOverriddenByOccurrence;
    state.oldestObservedAgeMyr = oldestAnchorAge;
    if (originOverriddenByOccurrence) {
      constraintReport.push({
        speciesId: state.speciesId, status: "conflict",
        message: "A dated occurrence predates the recorded origin. The pin is retained and the conflicting origin is treated as unknown unless a relatedness constraint supplies an earlier origin."
      });
    }
  }

  // A nested, older relatedness constraint provides the parent time span for a younger common ancestor.
  for (const ancestor of inferredAncestors) {
    const olderParents = inferredAncestors.filter(other =>
      other.id !== ancestor.id && other.divergenceAgeMyr > ancestor.divergenceAgeMyr &&
      [ancestor.speciesAId, ancestor.speciesBId].some(id => id === other.speciesAId || id === other.speciesBId)
    ).sort((a, b) => a.divergenceAgeMyr - b.divergenceAgeMyr);
    ancestor.ancestorStartAgeMyr = olderParents[0]?.divergenceAgeMyr ?? maxTime;
    ancestor.parentAncestorId = olderParents[0]?.id ?? null;
  }

  const snapshots = [], lineageEvents = [];
  const lineageStates = states.slice();
  const ancestorHistory = new Map(inferredAncestors.map(item => [item.id, []]));
  for (let frameIndex = 0; frameIndex < frames.length; frameIndex++) {
    const frame = frames[frameIndex], age = frame.ageMyr;
    for (const state of states) {
      if (!state.active || frameIndex < state.startIndex) continue;
      if (frameIndex > state.startIndex) {
        const previous = frames[frameIndex - 1];
        transportPopulation(state, previous, frame, cells, spatial);
      }
    }
    const dt = frameIndex ? Math.max(0, frames[frameIndex - 1].ageMyr - age) : 0;
    const guildStates = new Map();
    for (const state of states) {
      if (!state.active || frameIndex < state.startIndex) continue;
      const aggregate = guildStates.get(state.seedSpeciesId) || new Float32Array(n);
      for (let i = 0; i < n; i++) aggregate[i] += state.population[i];
      guildStates.set(state.seedSpeciesId, aggregate);
    }
    const prepared = new Map();
    for (const state of states) if (state.active && frameIndex >= state.startIndex) prepared.set(state.id, prepareEnvironment(frame, cells, state));
    if (dt > 0) {
      for (const state of states) {
        const environment = prepared.get(state.id);
        if (state.active && frameIndex > state.startIndex && environment) demographicStep(state, environment, dt, graph, parameters, options.relationships || [], guildStates, state.seedSpeciesId);
      }
    }

    // Explicit descendant lineages branch from the actual modeled population
    // of their recorded ancestor. A small founder share is reassigned in cells
    // where the descendant's inherited niche is viable; it is not duplicated.
    const births = directDescendants.filter(item =>
      Math.abs(Number(item.originAgeMyr) - age) < 1e-4
    ).sort((a, b) => ancestryDepth.get(a.id) - ancestryDepth.get(b.id) || String(a.id).localeCompare(String(b.id)));
    for (const childSpecies of births) {
      const parentId = childSpecies.parentSpeciesIds[0];
      const parentStates = states.filter(item =>
        item.active && item.speciesId === parentId && frameIndex >= item.startIndex
      );
      if (!parentStates.length) {
        throw new Error("The ancestor population for " + (childSpecies.localName || childSpecies.name || childSpecies.id) +
          " is absent at its recorded origin (" + age.toFixed(2) + " Ma). Check the ancestor's dated occurrences and prior lineage history.");
      }
      const parentSource = parentStates.slice().sort((a, b) => populationTotal(b) - populationTotal(a))[0];
      const base = traitsFor(childSpecies);
      const childState = {
        id: makeId(), speciesId: childSpecies.id, seedSpeciesId: childSpecies.id,
        name: childSpecies.localName || childSpecies.name || "Unnamed descendant",
        parentLineageId: parentSource.id, parentSpeciesId: parentId,
        originAgeMyr: occurrenceOriginOverrides.has(childSpecies.id) ? null : age,
        originOverriddenByOccurrence: occurrenceOriginOverrides.has(childSpecies.id),
        oldestObservedAgeMyr: Math.max(...(speciesAnchors.get(childSpecies.id) || []).map(item => Number(item.ageMyr))),
        startIndex: frameIndex, startAgeMyr: age, species: childSpecies, base,
        traits: makeTraitArrays(n, base), variance: makeVarianceArrays(n),
        population: new Float32Array(n),
        initialAnchorPopulation: clamp(Math.round(densityPrior(childSpecies, base) * areaPerCellKm2 * 0.0005), 5, 300),
        densityPerKm2: densityPrior(childSpecies, base), cellAreaKm2: areaPerCellKm2,
        capacityScale: 1, history: [], children: [], active: true,
        isolation: new Map(), step: 0,
        seed: parameters.randomSeed + ":descendant:" + childSpecies.id + ":" + age.toFixed(6),
        isExplicitDescendant: true
      };
      const childEnvironment = prepareEnvironment(frame, cells, childState);
      const parentAbundance = new Float64Array(n);
      for (const parentState of parentStates) {
        for (let i = 0; i < n; i++) parentAbundance[i] += Math.max(0, parentState.population[i]);
      }
      const candidateCells = [];
      let suitableAncestorPopulation = 0;
      for (let i = 0; i < n; i++) {
        const total = parentAbundance[i];
        if (total < 1 || childEnvironment.fitness[i] < 0.12 || childEnvironment.carrying[i] <= 0) continue;
        candidateCells.push({ id: i, total, fitness: childEnvironment.fitness[i] });
        suitableAncestorPopulation += total;
      }
      candidateCells.sort((a, b) =>
        b.fitness - a.fitness || b.total - a.total || a.id - b.id
      );
      const founderTarget = Math.max(1, suitableAncestorPopulation * parameters.descendantFounderFraction);
      let remainingFounders = founderTarget;
      let founderTotal = 0, founderCells = 0;
      for (const candidate of candidateCells) {
        if (remainingFounders < 1) break;
        const founders = Math.min(candidate.total,
          Math.max(1, Math.min(candidate.total * parameters.descendantFounderFraction, remainingFounders)));
        if (founders < 1) continue;
        const i = candidate.id, total = candidate.total;
        childState.population[i] = founders;
        founderTotal += founders; founderCells++;
        remainingFounders -= founders;
        for (const parentState of parentStates) {
          const sourceAmount = Math.max(0, parentState.population[i]);
          if (sourceAmount <= 0) continue;
          parentState.population[i] = Math.max(0, sourceAmount - founders * sourceAmount / total);
        }
      }
      if (!founderCells || founderTotal < 1) {
        throw new Error("The descendant " + (childSpecies.localName || childSpecies.name || childSpecies.id) +
          " has no viable founding population within its ancestor's modeled range at " + age.toFixed(2) +
          " Ma. Check the ancestor's occurrences and the descendant's climate preferences.");
      }
      parentSource.children.push(childState.id);
      states.push(childState);
      lineageStates.push(childState);
      prepared.set(childState.id, childEnvironment);
      constraintReport.push({
        speciesId: childSpecies.id, status: "applied",
        parentSpeciesId: parentId, originAgeMyr: age,
        message: "Established as a reproductively isolated descendant of " +
          (parentSource.name || parentId) + " at " + age.toFixed(2) +
          " Ma. Its founder population was split from the ancestor across " + founderCells +
          " suitable occupied cells; no population was duplicated."
      });
      const splitEvent = {
        type: "ancestry-split", ageMyr: age, parentLineageId: parentSource.id,
        childLineageId: childState.id, parentSpeciesId: parentId, childSpeciesId: childSpecies.id,
        founderPopulation: Math.round(founderTotal), founderCells
      };
      lineageEvents.push(splitEvent);
      events.push(splitEvent);
    }

    for (const event of extinctionEvents) {
      if (Math.abs(Number(event.ageMyr) - age) < 1e-4) {
        applyMassExtinctionBarrier(event, age, frameIndex, states, speciesAnchors, events, constraintReport, n);
      }
    }
    for (const state of states) {
      if (!state.active || frameIndex < state.startIndex) continue;
      const anchors = speciesAnchors.get(state.speciesId) || [];
      applyOccurrenceAnchors(state, anchors, cells, constraintReport, age, prepared.get(state.id));
      const summary = populationSummary(state, age, frame, graph, cells);
      state.history.push(summary);
      if (summary.population < 1) {
        const futureRequiredOccurrence=(speciesAnchors.get(state.speciesId)||[]).some(anchor=>Number(anchor.ageMyr)<age-1e-4);
        if (!futureRequiredOccurrence && state._everPopulated) {
          state.extinctionAgeMyr=age;state.active=false;
          events.push({type:"extinction",ageMyr:age,lineageId:state.id,speciesId:state.speciesId,population:summary.population});
        }
      } else state._everPopulated=true;
    }
    const newStates = [];
    for (const state of states) {
      if (!state.active) continue;
      const stateDt=frameIndex>state.startIndex?dt:0;
      const children = lineageStates.length>=parameters.maxLineages?[]:updateIsolation(state, age, stateDt, graph, parameters);
      for (const child of children) {
        child.state.history.push(populationSummary(child.state, age, frame, graph, cells));
        state.children.push(child.state.id); newStates.push(child.state); lineageStates.push(child.state);
        lineageEvents.push(child.event); events.push(child.event);
      }
    }
    if (newStates.length) states.push(...newStates);
    const lineagesAtFrame = [];
    for (const state of states) {
      const last = state.history.at(-1);
      if (!last || Math.abs(last.ageMyr - age) > 1e-4) continue;
      const beforeOldestObservation = Number.isFinite(Number(state.oldestObservedAgeMyr)) &&
        age > Number(state.oldestObservedAgeMyr) + 1e-4;
      lineagesAtFrame.push({
        lineageId: state.id, speciesId: state.speciesId || null, parentLineageId: state.parentLineageId,
        population: last.population, occupiedCells: last.occupiedCells,
        cellPopulation: last.cellPopulation,
        ...(beforeOldestObservation ? { reconstruction: "backcast", confidence: "low" } : {})
      });
    }
    // Explicit ancestor constraints create a shared ancestral population envelope before each divergence.
    for (const ancestor of inferredAncestors) {
      if (age < ancestor.divergenceAgeMyr - 1e-4 || age > ancestor.ancestorStartAgeMyr + 1e-4) continue;
      const a = backcasts.get(ancestor.speciesAId)?.get(frameIndex);
      const b = backcasts.get(ancestor.speciesBId)?.get(frameIndex);
      if (!a && !b) continue;
      const combined = new Float32Array(n);
      let total = 0, occupied = 0;
      for (let i = 0; i < n; i++) {
        combined[i] = (Number(a?.[i]) + Number(b?.[i])) * 0.5;
        total += combined[i];
        if (combined[i] >= 1) occupied++;
      }
      const encoded = encodePopulation(combined);
      const record = { ageMyr: age, population: Math.round(total), occupiedCells: occupied, cellPopulation: encoded };
      ancestorHistory.get(ancestor.id).push(record);
      lineagesAtFrame.push({
        lineageId: "ancestor:" + ancestor.id, speciesId: null, parentLineageId: ancestor.parentAncestorId ? "ancestor:" + ancestor.parentAncestorId : null,
        ancestorId: ancestor.id, speciesAId: ancestor.speciesAId, speciesBId: ancestor.speciesBId,
        population: Math.round(total), occupiedCells: occupied, cellPopulation: encoded,
        reconstruction: "inferred-ancestor", confidence: "low"
      });
    }
    // Backcast populations remain visible before the first dated occurrence, explicitly marked as reconstructed.
    for (const state of states.filter(item => !item.isGenerated &&
      !inferredAncestors.some(ancestor => ancestor.speciesAId === item.speciesId || ancestor.speciesBId === item.speciesId))) {
      const map = backcasts.get(state.seedSpeciesId);
      const backward = map?.get(frameIndex);
      const anchors = speciesAnchors.get(state.speciesId) || [];
      const oldest = Math.max(...anchors.map(item => Number(item.ageMyr)));
      if (backward && age > oldest + 1e-4 && !lineagesAtFrame.some(item => item.speciesId === state.speciesId)) {
        const encoded = encodePopulation(backward);
        let total = 0, occupied = 0;
        for (const value of backward) { total += value; if (value >= 1) occupied++; }
        lineagesAtFrame.push({
          lineageId: "backcast:" + state.id, speciesId: state.speciesId, parentLineageId: null,
          population: Math.round(total), occupiedCells: occupied, cellPopulation: encoded,
          reconstruction: "backcast", confidence: "low"
        });
      }
    }
    snapshots.push({ ageMyr: age, lineages: lineagesAtFrame });
  }

  const lineages = lineageStates.map(state => ({
    id: state.id, speciesId: state.speciesId || null, seedSpeciesId: state.seedSpeciesId,
    name: state.name, parentLineageId: state.parentLineageId, parentSpeciesId: state.parentSpeciesId,
    originAgeMyr: state.originAgeMyr ?? null, extinctionAgeMyr: state.extinctionAgeMyr ?? null,
    originOverriddenByOccurrence: Boolean(state.originOverriddenByOccurrence && !state.isGenerated),
    generated: Boolean(state.isGenerated), history: state.history, children: state.children
  }));
  for (const ancestor of inferredAncestors) {
    lineages.push({
      id: "ancestor:" + ancestor.id, speciesId: null, seedSpeciesId: null,
      name: "Inferred common ancestor", parentLineageId: ancestor.parentAncestorId ? "ancestor:" + ancestor.parentAncestorId : null,
      originAgeMyr: ancestor.ancestorStartAgeMyr, extinctionAgeMyr: ancestor.divergenceAgeMyr,
      generated: true, inferred: true, children: [],
      history: ancestorHistory.get(ancestor.id) || []
    });
  }
  const eventCounts = events.reduce((counts, event) => { counts[event.type] = (counts[event.type] || 0) + 1; return counts; }, {});
  return {
    id: makeId(), model: "spatial-metapopulation-v1", modelVersion: "dated-pins-speciation-v3", mode: "constraint-reconstruction",
    createdAt: new Date().toISOString(), startAgeMyr: frames[0].ageMyr, endAgeMyr: frames.at(-1).ageMyr,
    seedSpeciesIds: [...new Set(states.filter(state=>!state.isGenerated).map(state=>state.seedSpeciesId))], constraints: constraints.map(item => ({ ...item })),
    extinctionEvents: extinctionEvents.map(item => ({ ...item })),
    constraintReport, inferredAncestors, parameters, cellCount: n, frameCount: frames.length,
    snapshots, lineages, events, eventCounts,
    notes: [
      "Forward intervals calculate local logistic population growth toward cell-specific carrying capacity, density-dependent dispersal, habitat stress and simplified interaction effects.",
      "Cell carrying capacity uses a body-mass abundance prior and a climate-derived productivity proxy. Marine productivity is especially uncertain because nutrients and ocean circulation are not archived.",
      "Trait adaptation is a quantitative-trait approximation with spatial variation, heritable variance and mutation; it does not simulate chromosomes, alleles, age structure or individual organisms.",
      "Explicit descendants, domesticated lineages, and materialized naturally speciated lineages are replayed as splits at their recorded origin. Natural speciation uses persistent geographic disconnection as a coarse proxy for reproductive isolation; phenotype distance is recorded as a diagnostic but does not determine species status. The model does not simulate mating or gene flow.",
      "Before the oldest dated occurrence, populations are seeded by a retrodictive dispersal reconstruction through older climates, then demographic simulation proceeds forwards. These older-than-observed ranges are low-confidence inferences, not reverse birth/death trajectories or known fossil ranges.",
      "Planet-wide extinction events are explicit time barriers. At each barrier, a severity-controlled share of vulnerable unprotected lineages is removed, and surviving populations undergo a demographic bottleneck. Younger dated occurrences protect their lineage from complete removal; this is a simplified scenario mechanism, not a calibrated extinction forecast.",
      "Geological maps are coupled through archived land/ocean state and plate rotations. A population is transported with its own plate; it is never snapped onto a neighbouring unrelated plate.",
      "The climate archive is a latitudinal energy-balance proxy, not a general-circulation climate model. The output is a scenario reconstruction, not a calibrated prediction."
    ]
  };
}
