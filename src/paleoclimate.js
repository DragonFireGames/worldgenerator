import { TERRAIN } from "../vendor/world-orogen/v2/js/terrain/terrain-config.js";
/* Versioned, cell-resolved environmental archive for geological history.
 *
 * This is deliberately a transparent latitudinal energy-balance proxy, not a GCM. It preserves
 * the time-aligned temperature, precipitation, ice and weathering fields needed by later
 * biosphere, sediment and organic-carbon models. The forcing and model version are stored with
 * every world so a more complete climate solver can replace this without changing the archive
 * contract.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function archivePaleoclimateFrame(frame, mesh, forcing = {}) {
  const n = mesh.numCells;
  const temperatureDeciK = new Int16Array(n);
  const precipitationMmYr = new Uint16Array(n);
  const icePotential = new Uint8Array(n);
  const weatheringPotential = new Uint8Array(n);
  const surfaceType = new Uint8Array(n); // 0 = ocean, 1 = land
  const elevationMeters = new Int16Array(n);
  const ruggednessMeters = new Uint16Array(n);
  const rootKm = frame.rootKm || null, upliftKm = frame.upliftKm || null, baseKm = frame.baseKm || null;
  const rugged = frame.rugged || null, previousRugged = frame.prevRugged || null;
  const type = frame.type || new Uint8Array(n);
  const thickness = frame.thickKm || null;
  const uplift = frame.oroWork || null;
  const xyz = mesh.xyz, offsets = mesh.adjOffset, neighbors = mesh.adjList;
  const meanK = clamp(Number(forcing.meanSurfaceTemperatureK) || 288, 80, 500);
  const greenhouse = clamp(Number(forcing.greenhouseWm2) || 0, -100, 100);
  const precipitationScale = clamp(1 + 0.5 * (Number(forcing.precipitationOffset) || 0), 0.1, 2);
  const obliquity = clamp(Number(forcing.axialTiltDeg) || 23.4, 0, 90);
  const latGradient = clamp(22 + (obliquity - 23.4) * 0.18, 12, 34);
  let tempSum = 0, rainSum = 0, iceCount = 0, landCount = 0, weatheringSum = 0;

  for (let i = 0; i < n; i++) {
    const latitude = Math.asin(clamp(xyz[3 * i + 2], -1, 1));
    const sinLat = Math.sin(latitude), cosLat = Math.max(0, Math.cos(latitude));
    const ocean = type[i] === 0;
    surfaceType[i] = ocean ? 0 : 1;
    if (!ocean) {
      // Cell-scale elevation proxy from Orogen's evolving uplift, baseline relief,
      // and the same saturating Airy-isostasy relation used by its terrain engine.
      const root = Math.max(0, Number(rootKm?.[i] || 0)) * (type[i] === 3 ? 0.25 : 1);
      const isostaticLift = TERRAIN.isoMaxKm * (1 - Math.exp(-root / TERRAIN.isoScaleKm));
      const elevation = Math.max(0, Number(upliftKm?.[i] || 0)) +
        Number(baseKm?.[i] || 0) + isostaticLift;
      elevationMeters[i] = Math.round(clamp(elevation * 1000, -12000, 30000));
      const roughness = Math.max(0, Number(rugged?.[i] || 0)) + Math.max(0, Number(previousRugged?.[i] || 0));
      ruggednessMeters[i] = Math.round(clamp(roughness * 1000, 0, 30000));
    }
    let oceanNeighbours = 0, degree = 0;
    for (let p = offsets[i]; p < offsets[i + 1]; p++) {
      degree++;
      if (type[neighbors[p]] === 0) oceanNeighbours++;
    }
    const coastalMoisture = ocean ? 1 : 0.58 + 0.42 * oceanNeighbours / Math.max(1, degree);
    const relief = ocean ? -4.2 : 0.25
      + Math.min(3.2, Math.max(0, Number(thickness?.[i] || 0)) * 0.035)
      + Math.min(2.2, Math.max(0, Number(uplift?.[i] || 0)) * 0.0015);
    const continentality = ocean ? 0.82 : 1.08;
    const temperature = meanK + greenhouse * 0.12
      - latGradient * sinLat * sinLat * continentality
      - Math.max(0, relief) * 6.2
      + (ocean ? 1.2 : 0);
    const subtropicalDryness = 1 - 0.32 * Math.exp(-Math.pow((Math.abs(latitude * 180 / Math.PI) - 27) / 11, 2));
    const rain = clamp((260 + 1760 * cosLat * cosLat) * coastalMoisture
      * subtropicalDryness * precipitationScale, 0, 6553.5);
    const ice = temperature < 273.15;
    const thermalWeathering = clamp((temperature - 245) / 42, 0, 1);
    const moistureWeathering = clamp(rain / 1500, 0, 1);
    const weathering = clamp(thermalWeathering * moistureWeathering, 0, 1);

    temperatureDeciK[i] = Math.round(clamp(temperature * 10, -3276.8, 3276.7));
    precipitationMmYr[i] = Math.round(rain);
    icePotential[i] = ice ? 1 : 0;
    weatheringPotential[i] = Math.round(weathering * 255);
    tempSum += temperature;
    rainSum += rain;
    weatheringSum += weathering;
    if (ice) iceCount++;
    if (!ocean) landCount++;
  }

  return {
    time: Number(frame.time) || 0,
    temperatureDeciK,
    precipitationMmYr,
    surfaceType,
    elevationMeters,
    ruggednessMeters,
    tectonicOwner:frame.owner?.slice?.()||null,
    plateRotations:Array.isArray(frame.plates)?frame.plates.map(plate=>plate?{id:plate.id,alive:Boolean(plate.alive),quat:Array.isArray(plate.quat)?plate.quat.slice():null}:null):null,
    icePotential,
    weatheringPotential,
    summary: {
      meanTemperatureK: tempSum / Math.max(1, n),
      meanPrecipitationMmYr: rainSum / Math.max(1, n),
      icePotentialFraction: iceCount / Math.max(1, n),
      landFraction: landCount / Math.max(1, n),
      meanWeatheringPotential: weatheringSum / Math.max(1, n),
    },
  };
}
