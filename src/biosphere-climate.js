import { populationRangeAtAge, speciesExistsAtAge } from "./biosphere-data.js";

const DEG = 180 / Math.PI;

function wrapLongitude(value, reference) {
  return reference + ((value - reference + 540) % 360) - 180;
}

function preparePolygon(points) {
  if (!Array.isArray(points) || points.length < 3) return null;
  const result = [];
  let previous = Number(points[0]?.lon) || 0;
  for (let index = 0; index < points.length; index++) {
    const point = points[index] || {};
    let lon = Number(point.lon), lat = Number(point.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    if (index) {
      while (lon - previous > 180) lon -= 360;
      while (lon - previous < -180) lon += 360;
    }
    result.push({ lon, lat });
    previous = lon;
  }
  return result;
}

function pointInPolygon(longitude, latitude, polygon) {
  if (!polygon || polygon.length < 3) return false;
  const reference = polygon[0].lon;
  const x = wrapLongitude(longitude, reference);
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    const crosses = (a.lat > latitude) !== (b.lat > latitude);
    if (crosses) {
      const crossingLon = (b.lon - a.lon) * (latitude - a.lat) / (b.lat - a.lat) + a.lon;
      if (x < crossingLon) inside = !inside;
    }
  }
  return inside;
}

function preferenceState(species) {
  const preferences = species?.environmentalPreferences || {};
  const temperature = preferences.temperatureC || {};
  const precipitation = preferences.precipitationMmYr || {};
  const tempMin = temperature.min == null ? null : Number(temperature.min);
  const tempMax = temperature.max == null ? null : Number(temperature.max);
  const rainMin = precipitation.min == null ? null : Number(precipitation.min);
  const rainMax = precipitation.max == null ? null : Number(precipitation.max);
  return {
    tempMin: Number.isFinite(tempMin) ? tempMin : null,
    tempMax: Number.isFinite(tempMax) ? tempMax : null,
    rainMin: Number.isFinite(rainMin) ? rainMin : null,
    rainMax: Number.isFinite(rainMax) ? rainMax : null,
    surface: ["land", "ocean"].includes(preferences.surface) ? preferences.surface : "any"
  };
}

function hasAnyPreference(p) {
  return p.tempMin !== null || p.tempMax !== null ||
    p.rainMin !== null || p.rainMax !== null || p.surface !== "any";
}

function summarizeFrame(species, population, ageMyr, frame, mesh) {
  if (!speciesExistsAtAge(species, ageMyr)) return { ageMyr, status: "absent" };
  const rangeRecord = populationRangeAtAge(population, ageMyr);
  const polygon = preparePolygon(rangeRecord?.range);
  if (!polygon) return { ageMyr, status: "no-range" };

  const preferences = preferenceState(species);
  if (!hasAnyPreference(preferences)) return { ageMyr, status: "no-preferences" };

  const xyz = mesh?.xyz;
  const cells = Number(mesh?.numCells) || 0;
  const temperatures = frame?.temperatureDeciK;
  const precipitation = frame?.precipitationMmYr;
  if (!xyz || !cells || !temperatures || !precipitation ||
      temperatures.length < cells || precipitation.length < cells) {
    return { ageMyr, status: "climate-unavailable" };
  }
  const surfaceTypes = frame.surfaceType;
  if (preferences.surface !== "any" && (!surfaceTypes || surfaceTypes.length < cells)) {
    return { ageMyr, status: "surface-unavailable" };
  }

  let total = 0, suitable = 0, tempSum = 0, rainSum = 0;
  for (let index = 0; index < cells; index++) {
    const offset = index * 3;
    const longitude = Math.atan2(xyz[offset + 1], xyz[offset]) * DEG;
    const latitude = Math.asin(Math.max(-1, Math.min(1, xyz[offset + 2]))) * DEG;
    if (!pointInPolygon(longitude, latitude, polygon)) continue;

    const temperatureC = Number(temperatures[index]) / 10 - 273.15;
    const precipitationMmYr = Number(precipitation[index]);
    const isLand = Number(surfaceTypes?.[index]) === 1;
    total++;
    tempSum += temperatureC;
    rainSum += precipitationMmYr;

    const temperatureFits =
      (preferences.tempMin === null || temperatureC >= preferences.tempMin) &&
      (preferences.tempMax === null || temperatureC <= preferences.tempMax);
    const precipitationFits =
      (preferences.rainMin === null || precipitationMmYr >= preferences.rainMin) &&
      (preferences.rainMax === null || precipitationMmYr <= preferences.rainMax);
    const surfaceFits = preferences.surface === "any" ||
      (preferences.surface === "land" && isLand) ||
      (preferences.surface === "ocean" && !isLand);
    if (temperatureFits && precipitationFits && surfaceFits) suitable++;
  }

  return {
    ageMyr,
    status: total ? "measured" : "range-off-grid",
    totalCells: total,
    suitableCells: suitable,
    percent: total ? suitable / total * 100 : null,
    meanTemperatureC: total ? tempSum / total : null,
    meanPrecipitationMmYr: total ? rainSum / total : null,
    rangeRecordId: rangeRecord.id
  };
}

export function analyzeClimateTimeline(species, population, climate, mesh, maxTimeMyr) {
  if (!Array.isArray(climate?.frames) || !climate.frames.length || !mesh?.xyz) return [];
  const maxTime = Math.max(0, Number(maxTimeMyr) || 0);
  return climate.frames
    .slice()
    .sort((a, b) => Number(a.time) - Number(b.time))
    .map(frame => {
      const simulationTime = Math.max(0, Number(frame.time) || 0);
      const ageMyr = Math.max(0, maxTime - simulationTime);
      return summarizeFrame(species, population, ageMyr, frame, mesh);
    });
}

export function potentialClimateHabitat(species, ageMyr, climate, mesh, maxTimeMyr, rangePolygon = null) {
  const age = Math.max(0, Number(ageMyr) || 0);
  if (!speciesExistsAtAge(species, age)) return { ageMyr: age, status: "absent", points: [] };
  const preferences = preferenceState(species);
  if (!hasAnyPreference(preferences)) return { ageMyr: age, status: "no-preferences", points: [] };
  const frames = Array.isArray(climate?.frames) ? climate.frames : [];
  if (!frames.length || !mesh?.xyz) return { ageMyr: age, status: "climate-unavailable", points: [] };
  const targetTime = Math.max(0, Number(maxTimeMyr) - age);
  let frame = frames[0];
  for (const candidate of frames) {
    if (Math.abs(Number(candidate.time) - targetTime) < Math.abs(Number(frame.time) - targetTime)) frame = candidate;
  }
  const cells = Number(mesh.numCells) || 0;
  const temperatures = frame.temperatureDeciK, precipitation = frame.precipitationMmYr;
  if (!cells || !temperatures || !precipitation ||
      temperatures.length < cells || precipitation.length < cells) {
    return { ageMyr: age, frameTime: Number(frame.time) || 0, status: "climate-unavailable", points: [] };
  }
  const surfaceTypes = frame.surfaceType;
  if (preferences.surface !== "any" && (!surfaceTypes || surfaceTypes.length < cells)) {
    return { ageMyr: age, frameTime: Number(frame.time) || 0, status: "surface-unavailable", points: [] };
  }
  const polygon = rangePolygon ? preparePolygon(rangePolygon) : null;
  if (rangePolygon && !polygon) return {
    ageMyr: age, frameTime: Number(frame.time) || 0, status: "no-range", points: []
  };
  const points = [];
  let rangeCells = 0;
  for (let index = 0; index < cells; index++) {
    const offset = index * 3;
    const longitude = Math.atan2(mesh.xyz[offset + 1], mesh.xyz[offset]) * DEG;
    const latitude = Math.asin(Math.max(-1, Math.min(1, mesh.xyz[offset + 2]))) * DEG;
    if (polygon && !pointInPolygon(longitude, latitude, polygon)) continue;
    rangeCells++;
    const temperatureC = Number(temperatures[index]) / 10 - 273.15;
    const precipitationMmYr = Number(precipitation[index]);
    const isLand = Number(surfaceTypes?.[index]) === 1;
    const temperatureFits =
      (preferences.tempMin === null || temperatureC >= preferences.tempMin) &&
      (preferences.tempMax === null || temperatureC <= preferences.tempMax);
    const precipitationFits =
      (preferences.rainMin === null || precipitationMmYr >= preferences.rainMin) &&
      (preferences.rainMax === null || precipitationMmYr <= preferences.rainMax);
    const surfaceFits = preferences.surface === "any" ||
      (preferences.surface === "land" && isLand) ||
      (preferences.surface === "ocean" && !isLand);
    if (!temperatureFits || !precipitationFits || !surfaceFits) continue;
    points.push({ lon: longitude, lat: latitude });
  }
  return {
    ageMyr: age,
    frameTime: Number(frame.time) || 0,
    status: "measured",
    totalCells: polygon ? rangeCells : cells,
    suitableCells: points.length,
    percent: (polygon ? rangeCells : cells) ? points.length / (polygon ? rangeCells : cells) * 100 : 0,
    points, rangeRestricted: Boolean(polygon)
  };
}

export function climateSummaryAtAge(timeline, ageMyr) {
  if (!timeline?.length) return null;
  const target = Math.max(0, Number(ageMyr) || 0);
  let selected = timeline[0];
  for (const item of timeline) {
    if (Math.abs(item.ageMyr - target) < Math.abs(selected.ageMyr - target)) selected = item;
  }
  return selected;
}
