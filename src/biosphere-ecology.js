import { analyzeClimateTimeline } from "./biosphere-climate.js";
import { populationRangeAtAge, speciesExistsAtAge } from "./biosphere-data.js";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function interactionModifier(species, relationships = [], ageMyr = 0, speciesCatalog = []) {
  const id = species?.id;
  if (!id) return 1;
  let modifier = 1;
  for (const relationship of relationships) {
    const source = relationship.sourceSpeciesId === id;
    const target = relationship.targetSpeciesId === id;
    if (!source && !target) continue;
    const partnerId = source ? relationship.targetSpeciesId : relationship.sourceSpeciesId;
    const partner = speciesCatalog.find(item => item.id === partnerId);
    if (partner && !speciesExistsAtAge(partner, ageMyr)) continue;
    switch (relationship.type) {
      case "competes-with":
        modifier *= 0.9;
        break;
      case "preys-on":
        modifier *= target ? 0.82 : 1.04;
        break;
      case "parasitizes":
        modifier *= target ? 0.82 : 1.04;
        break;
      case "symbiotic-with":
      case "pollinates":
      case "hosts":
      case "depends-on":
        modifier *= 1.04;
        break;
      default:
        break;
    }
  }
  return clamp(modifier, 0.1, 1.35);
}

function logisticStep(population, capacity, growthRate, intervalMyr) {
  if (population <= 0 || capacity <= 0) return 0;
  if (growthRate <= 0 || intervalMyr <= 0) return Math.min(population, capacity);
  const exponent = Math.exp(clamp(-growthRate * intervalMyr, -50, 50));
  const ratio = capacity / population - 1;
  const denominator = 1 + ratio * exponent;
  if (!Number.isFinite(denominator) || denominator <= 0) return Math.min(population, capacity);
  return clamp(capacity / denominator, 0, 1e15);
}

/*
 * A transparent, deterministic population-pressure model. The climate fit is
 * measured only inside the population's dated range polygon; an unsuitable
 * cell therefore contributes no carrying capacity. This is a scenario model,
 * not a validated population-dynamics or food-web solver.
 */
export function simulatePopulationHistory(species, population, climate, mesh, maxTimeMyr, relationships = [], speciesCatalog = []) {
  const ecology = population?.ecology || {};
  const initialSize = clamp(Number(ecology.initialSize) || 0, 0, 1e15);
  const baseCapacity = clamp(Number(ecology.carryingCapacity) || 1, 1, 1e15);
  const growthRate = clamp(Number(ecology.growthRatePerMyr) || 0, 0, 10);
  const declineRate = clamp(Number(ecology.declineRatePerMyr) || 0, 0, 10);
  const climateTimeline = analyzeClimateTimeline(species, population, climate, mesh, maxTimeMyr);
  let size = null, previousAge = null, locallyExtinct = false;

  return climateTimeline.map(point => {
    const ageMyr = Math.max(0, Number(point.ageMyr) || 0);
    const interaction = interactionModifier(species, relationships, ageMyr, speciesCatalog);
    const rangeRecord = populationRangeAtAge(population, ageMyr);
    if (!speciesExistsAtAge(species, ageMyr)) {
      size = null; previousAge = null; locallyExtinct = false;
      const origin = species?.originAgeMyr == null ? null : Number(species.originAgeMyr);
      return {
        ...point, population: 0, carryingCapacity: 0,
        status: origin !== null && ageMyr > origin ? "not-yet-evolved" : "species-extinct",
        interactionModifier: interaction
      };
    }
    if (!rangeRecord) {
      size = null; previousAge = null; locallyExtinct = false;
      return { ...point, population: null, carryingCapacity: null, status: "unmapped", interactionModifier: interaction };
    }

    const intervalMyr = previousAge === null ? 0 : Math.max(0, previousAge - ageMyr);
    previousAge = ageMyr;
    if (point.status === "climate-unavailable" || point.status === "surface-unavailable") {
      return { ...point, population: size, carryingCapacity: null, status: "climate-unavailable", interactionModifier: interaction };
    }

    const suitability = point.status === "measured" ? clamp(Number(point.percent) / 100, 0, 1) : 0;
    const planetCells = Math.max(1, Number(mesh?.numCells) || 1);
    const habitatAreaFraction = point.status === "measured"
      ? clamp((Number(point.suitableCells) || 0) / planetCells, 0, 1)
      : 0;
    const capacity = rangeRecord.range?.length >= 3
      ? baseCapacity * habitatAreaFraction * interaction
      : 0;

    if (size === null) {
      size = initialSize;
      locallyExtinct = size < 0.5;
    } else if (!locallyExtinct) {
      if (capacity > 0) {
        size = logisticStep(size, capacity, growthRate, intervalMyr);
      } else if (declineRate > 0 && intervalMyr > 0) {
        size *= Math.exp(clamp(-declineRate * intervalMyr, -50, 0));
      }
      if (size < 0.5) {
        size = 0;
        locallyExtinct = true;
      }
    } else {
      size = 0;
    }

    return {
      ...point,
      population: Math.round(size),
      carryingCapacity: Math.round(capacity),
      suitabilityFraction: suitability,
      habitatAreaFraction,
      status: locallyExtinct ? "locally-extinct" : capacity > 0 ? "viable" : "unsuitable",
      interactionModifier: interaction
    };
  });
}

export function summarizePopulationHistory(history) {
  const measured = (Array.isArray(history) ? history : []).filter(point =>
    Number.isFinite(point.population) && point.status !== "not-yet-evolved" &&
    point.status !== "species-extinct" && point.status !== "unmapped"
  );
  if (!measured.length) return { samples: 0, peakPopulation: null, currentPopulation: null, currentStatus: "unmapped" };
  const present = measured.reduce((best, point) =>
    point.ageMyr < best.ageMyr ? point : best, measured[0]);
  const peak = measured.reduce((best, point) =>
    point.population > best.population ? point : best, measured[0]);
  return {
    samples: measured.length,
    peakPopulation: peak.population,
    peakAgeMyr: peak.ageMyr,
    currentPopulation: present.population,
    currentStatus: present.status
  };
}
