const DEG = 180 / Math.PI;
function preferenceState(species) {
  const preferences = species?.environmentalPreferences || {};
  const temperature = preferences.temperatureC || {};
  const precipitation = preferences.precipitationMmYr || {};
  const number = value => value == null || String(value).trim() === "" ? null : Number(value);
  const tMin = number(temperature.min), tMax = number(temperature.max);
  const rMin = number(precipitation.min), rMax = number(precipitation.max);
  return {
    tempMin: Number.isFinite(tMin) ? tMin : null,
    tempMax: Number.isFinite(tMax) ? tMax : null,
    rainMin: Number.isFinite(rMin) ? rMin : null,
    rainMax: Number.isFinite(rMax) ? rMax : null,
    surface: ["land", "ocean"].includes(preferences.surface) ? preferences.surface : "any"
  };
}
export function hasClimatePreferences(species) {
  const p = preferenceState(species);
  return p.tempMin !== null || p.tempMax !== null ||
    p.rainMin !== null || p.rainMax !== null || p.surface !== "any";
}
export function potentialClimateHabitat(species, ageMyr, climate, mesh, maxTimeMyr) {
  const age = Math.max(0, Number(ageMyr) || 0);
  if (!Array.isArray(climate?.frames) || !climate.frames.length || !mesh?.xyz) {
    return { ageMyr: age, status: "climate-unavailable", points: [], suitableCellIds: [] };
  }
  const p = preferenceState(species);
  const targetTime = Math.max(0, Number(maxTimeMyr) - age);
  let frame = climate.frames[0];
  for (const candidate of climate.frames) {
    if (Math.abs(Number(candidate.time) - targetTime) < Math.abs(Number(frame.time) - targetTime)) frame = candidate;
  }
  const count = Number(mesh.numCells) || 0;
  const temperatures = frame.temperatureDeciK, precipitation = frame.precipitationMmYr;
  const surface = frame.surfaceType;
  if (!count || !temperatures || !precipitation || temperatures.length < count || precipitation.length < count) {
    return { ageMyr: age, frameTime: Number(frame.time) || 0, status: "climate-unavailable", points: [], suitableCellIds: [] };
  }
  if (p.surface !== "any" && (!surface || surface.length < count)) {
    return { ageMyr: age, frameTime: Number(frame.time) || 0, status: "surface-unavailable", points: [], suitableCellIds: [] };
  }
  const points = [], suitableCellIds = [];
  for (let index = 0; index < count; index++) {
    const temperatureC = Number(temperatures[index]) / 10 - 273.15;
    const rainfall = Number(precipitation[index]);
    const isLand = Number(surface?.[index]) === 1;
    const temperatureFits = (p.tempMin === null || temperatureC >= p.tempMin) &&
      (p.tempMax === null || temperatureC <= p.tempMax);
    const precipitationFits = (p.rainMin === null || rainfall >= p.rainMin) &&
      (p.rainMax === null || rainfall <= p.rainMax);
    const surfaceFits = p.surface === "any" ||
      (p.surface === "land" && isLand) || (p.surface === "ocean" && !isLand);
    if (!temperatureFits || !precipitationFits || !surfaceFits) continue;
    const offset = index * 3;
    const lon = Math.atan2(mesh.xyz[offset + 1], mesh.xyz[offset]) * DEG;
    const lat = Math.asin(Math.max(-1, Math.min(1, mesh.xyz[offset + 2]))) * DEG;
    points.push({ cellId: index, lon, lat, temperatureC, precipitationMmYr: rainfall });
    suitableCellIds.push(index);
  }
  return { ageMyr: age, frameTime: Number(frame.time) || 0, status: "measured",
    totalCells: count, suitableCells: points.length, percent: count ? points.length / count * 100 : 0,
    points, suitableCellIds };
}
