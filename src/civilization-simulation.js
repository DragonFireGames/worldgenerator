import { createCurrentPopulationState, getActiveEvolutionSimulation } from "./biosphere-populations.js";
import { DEPOSITS, DEPOSIT_INDEX, METALS } from "../vendor/world-orogen/full/v2/js/geology/deposits.js";
import { createFarmingSampler } from "./orogen-display.js";
import { landPixel } from "../vendor/world-orogen/full/v2/js/evolution/climate-view.js";
import { normalizeMagicalConfiguration, sampleMagicalMaterialStrengths } from "./magical-resources.js";
import {
  createProtoLanguage, generateLanguageName, evolveLanguage, forkLanguage,
  borrowLexicalItem, addLanguageConcept, makeLanguageSnapshot,
  applySoundChangeToForm, LANGUAGE_SCHEMA_VERSION
} from "./language-maker.js";
import { maybeAdoptWritingSystem, nativeWrittenForm } from "./language-systems.js";

export const CIVILIZATION_START_YEAR = -5200; // Years relative to the present; negative values are years before present.
export const CIVILIZATION_END_YEAR = 0;
export const CIVILIZATION_YEARS = CIVILIZATION_END_YEAR - CIVILIZATION_START_YEAR;
export const CIVILIZATION_SCHEMA_VERSION = 26;

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, Number(value) || 0));
const safeNumber = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const makeId = (prefix) => prefix + "-" + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
const normalizeLon = value => ((Number(value) + 180) % 360 + 360) % 360 - 180;

function hashString(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function createRandom(seed) {
  let state = hashString(seed) || 1;
  return () => {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function greatCircleKm(a, b) {
  const rad = Math.PI / 180;
  const lat1 = a.lat * rad, lat2 = b.lat * rad;
  const dLat = lat2 - lat1, dLon = normalizeLon(b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(clamp(h)));
}
function populationIdentityAt(populationState, species, lon, lat) {
  return populationState.populationsAt(species.id, lon, lat);
}
function populationIdentityWithin(populationState, species, lon, lat, radiusKm = 40, includeCoast = false) {
  return populationState.populationsWithin(species.id, lon, lat, radiusKm, includeCoast);
}
function currentSpeciesName(species) {
  return String(species?.localName || species?.name || species?.evolutionaryId || "Unknown species");
}
function getSeasonalClimate(orogenResult, lon, lat) {
  const raster = orogenResult?.finished?.climate?.raster;
  if (!raster) return {};
  const width = Number(raster.w || raster.width || orogenResult?.finished?.raster?.w || 0);
  const height = Number(raster.h || raster.height || (width ? width / 2 : 0));
  if (!width || !height) return {};
  const x = Math.max(0, Math.min(width - 1, Math.floor((normalizeLon(lon) + 180) / 360 * width)));
  const y = Math.max(0, Math.min(height - 1, Math.floor((90 - lat) / 180 * height)));
  const index = y * width + x;
  const result = { koppen: raster.koppen?.[index] ?? null };
  for (const key of ["temperature", "precipitation", "rain", "tMean", "tRange", "growing", "aridity"]) {
    const values = raster[key];
    if (values && Number.isFinite(Number(values[index]))) result[key] = Number(values[index]);
  }
  return result;
}
function buildDepositSampler(finished) {
  const deposits = finished?.raster?.geology?.deposits;
  if (!deposits?.data || !deposits?.cells?.length || !deposits.w || !deposits.h || !deposits.step) {
    return () => ({});
  }
  const lookup = new Int32Array(deposits.w * deposits.h).fill(-1);
  for (let i = 0; i < deposits.cells.length; i++) lookup[deposits.cells[i]] = i;
  const rows = [
    ...DEPOSITS.map(item => ({ ...item, resourceId: item.id, row: DEPOSIT_INDEX[item.id] })),
    ...METALS.map((item, index) => ({ ...item, id: "metal:" + item.id, resourceId: "metal:" + item.id,
      group: item.group === "fuel" ? "fuel" : "metal", row: DEPOSITS.length + index }))
  ].filter(item => Number.isInteger(item.row));
  return (lon, lat, radiusCells = 3) => {
    const x = Math.max(0, Math.min(deposits.w - 1, Math.floor((normalizeLon(lon) + 180) / deposits.step)));
    const y = Math.max(0, Math.min(deposits.h - 1, Math.floor((90 - lat) / deposits.step)));
    const strengths = {};
    for (const item of rows) {
      let strongest = 0, total = 0, samples = 0;
      for (let dy = -radiusCells; dy <= radiusCells; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= deposits.h) continue;
        for (let dx = -radiusCells; dx <= radiusCells; dx++) {
          const xx = (x + dx + deposits.w) % deposits.w;
          const kept = lookup[yy * deposits.w + xx];
          if (kept < 0) continue;
          const value = deposits.data[item.row * deposits.cells.length + kept] / 255;
          strongest = Math.max(strongest, value);
          total += value; samples++;
        }
      }
      const strength = Math.max(strongest * 0.72, samples ? total / samples : 0);
      if (strength >= 0.045) strengths[item.resourceId] = {
        id: item.id, name: item.name, group: item.group, yields: item.yields,
        strength: clamp(strength), reserve: Math.round(strength * 180000)
      };
    }
    return strengths;
  };
}
function collectBiologicalPresence(populationState, intelligentSpecies, lon, lat, radiusKm = 40, includeCoast = false) {
  const present = [];
  const intelligentIds = new Set(intelligentSpecies.map(item => item.id));
  for (const species of populationState.species) {
    if (intelligentIds.has(species.id)) continue;
    const localPopulations = populationIdentityWithin(populationState, species, lon, lat, radiusKm, includeCoast);
    if (!localPopulations.length) continue;
    const domestication = species.domestication || {};
    present.push({
      speciesId: species.id, name: currentSpeciesName(species),
      taxonomicGroup: species.taxonomicGroup || "animal", diet: species.diet || "",
      domesticationStatus: domestication.status || "wild",
      domesticatedBySpeciesId: domestication.domesticatedBySpeciesId || null,
      wildAncestorSpeciesId: domestication.wildAncestorSpeciesId || null,
      uses: Array.isArray(domestication.uses) ? [...domestication.uses] : [],
      selectionGoals: Array.isArray(domestication.selectionGoals) ? [...domestication.selectionGoals] : [],
      useDescription: domestication.useDescription || "",
      localPopulationIds: localPopulations.map(item => item.id),
      localOccupiedCells: localPopulations.reduce((sum, item) => sum + item.cellCount, 0)
    });
  }
  return {
    plants: present.filter(item => item.taxonomicGroup === "plant"),
    animals: present.filter(item => item.taxonomicGroup !== "plant"),
    domesticated: present.filter(item => item.domesticationStatus === "domesticated"),
    feral: present.filter(item => item.domesticationStatus === "feral"),
    wild: present.filter(item => item.domesticationStatus === "wild")
  };
}
function distanceToCoast(raster, lon, lat) {
  const width = Number(raster?.w), height = Number(raster?.h), ocean = raster?.ocean;
  if (!width || !height || !ocean || ocean.length < width * height) return 1000;
  const x = Math.max(0, Math.min(width - 1, Math.floor((normalizeLon(lon) + 180) / 360 * width)));
  const y = Math.max(0, Math.min(height - 1, Math.floor((90 - lat) / 180 * height)));
  let best = Infinity;
  for (let radius = 1; radius <= 7; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        const xx = (x + dx + width) % width;
        if (!ocean[yy * width + xx]) continue;
        const kmLat = Math.abs(dy) * 111.2 * (180 / height);
        const kmLon = Math.abs(dx) * 111.2 * Math.max(0.08, Math.cos(lat * Math.PI / 180)) * (360 / width);
        best = Math.min(best, Math.hypot(kmLat, kmLon));
      }
    }
    if (Number.isFinite(best)) break;
  }
  return Number.isFinite(best) ? best : 1000;
}

function scoreCandidate(candidate) {
  const agriculture = clamp(Math.log1p(Math.max(0, candidate.foodPotential)) / Math.log(31));
  const soil = clamp(candidate.soil);
  const water = clamp(candidate.waterAccess);
  const slope = 1 - clamp(candidate.slope);
  const resource = clamp(candidate.resourceDiversity / 7);
  const biodiversity = clamp((candidate.localBiology.plants.length + candidate.localBiology.animals.length) / 12);
  const coastOrRiver = clamp(candidate.waterAccess * 0.6 + candidate.floodplain * 0.4);
  return agriculture * 0.43 + soil * 0.13 + water * 0.16 + slope * 0.10 +
    resource * 0.07 + biodiversity * 0.05 + coastOrRiver * 0.06;
}
function nameSpecification(kind, concepts, cultureId, settlementId) {
  return {
    status: "awaiting-phonetic-builder",
    kind,
    languageId: null,
    cultureId: cultureId || null,
    settlementId: settlementId || null,
    semanticConcepts: concepts,
    derivation: ({
      descriptive: "native descriptive compound",
      geographic: "local geographic feature or landform",
      founder: "founder's personal name or title",
      commemorative: "historical person, ancestor, or remembered event",
      sacred: "sacred feature, ritual, or religious concept",
      metaphorical: "metaphorical or abstract lexical meaning",
      personal: "personal name formed by the culture's naming conventions"
    })[kind] || "native lexical formation",
    literalMeaning: concepts.join(" + "),
    forms: []
  };
}
function displayNameFor(entityType, index) {
  const labels = {
    settlement: "Settlement ", culture: "Culture ", language: "Language ",
    polity: "Political entity ", religion: "Religious tradition ",
    route: "Trade route ", institution: "Institution ", nomadic: "Nomadic population ", person: "Person "
  };
  return (labels[entityType] || "Entity ") + String(index + 1).padStart(2, "0");
}
function resolvePhoneticName(specification, context) {
  const builder = globalThis.PhoneticBuilder || globalThis.PhonologyBuilder || null;
  if (!builder) return null;
  const make = builder.generateName || builder.buildName || builder.fromConcepts;
  if (typeof make !== "function") return null;
  try {
    const value = make.call(builder, specification, context);
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch (error) {
    console.warn("The phonetic builder could not realize a civilization name.", error);
    return null;
  }
}
function nameRecord(type, index, specification, context, language = null) {
  const languageForm = language ? generateLanguageName(language, specification, context) : null;
  const externalName = !languageForm ? resolvePhoneticName(specification, context) : null;
  const generated = languageForm?.romanized || externalName || null;
  const conventions = context?.culturalLinguisticConventions || null;
  const culturalNameEtiquette = specification?.kind === "personal" && conventions ? {
    publicGivenNameUse: conventions.publicGivenNameUse,
    formalAddress: conventions.formalAddress,
    informalAddress: conventions.informalAddress,
    familyNameUse: conventions.publicFamilyNameUse,
    formalNameStructure: conventions.formalNameStructure,
    ancestorNameUse: conventions.ancestorNameUse
  } : null;
  return {
    displayName: generated || displayNameFor(type, index),
    generatedName: generated,
    ipa: languageForm?.ipa || null,
    romanized: languageForm?.romanized || generated,
    englishFriendly: languageForm?.englishFriendly || generated,
    nativeWritten: languageForm?.nativeWritten || null,
    writtenScriptId: language?.writingSystem?.status === "written" ? language.writingSystem.id : null,
    languageId: language?.id || specification.languageId || null,
    provisional: !generated,
    culturalNameEtiquette,
    specification
  };
}
function getInitialTech(localDeposits, biology) {
  const metal = Object.values(localDeposits).some(item => item.group === "metal");
  const stone = Boolean(localDeposits.flint || localDeposits.obsidian || localDeposits.agate || localDeposits.jade);
  const draft = biology.domesticated.some(item => item.uses.includes("draft-labor"));
  const riding = biology.domesticated.some(item => item.uses.includes("riding") || item.uses.includes("transport-pack"));
  return {
    agriculture: 4, animalHusbandry: biology.animals.some(item => item.domesticationStatus === "domesticated") ? 5 : 1,
    metallurgy: metal ? 2 : 0, stoneworking: stone ? 5 : 3,
    construction: 3, transportation: draft || riding ? 4 : 2,
    navigation: 0, writing: 0, mathematics: 1, medicine: 1,
    energy: 0, military: 1, waterManagement: 4
  };
}
function createAgeCohorts(count, species) {
  const traits = species.evolutionaryTraits || {};
  const lifespan = clamp(safeNumber(traits.lifespanYears, 70), 18, 400);
  const youngShare = clamp(0.32 - Math.log1p(lifespan) * 0.025, 0.18, 0.29);
  const elderShare = clamp(0.055 + lifespan / 1800, 0.06, 0.18);
  return {
    child: Math.round(count * youngShare),
    adult: Math.round(count * (1 - youngShare - elderShare)),
    elder: Math.max(0, count - Math.round(count * youngShare) - Math.round(count * (1 - youngShare - elderShare))),
    lifespanYears: lifespan,
    fertility: clamp(safeNumber(traits.growthRatePerMyr, 0.25) / 0.25, 0.65, 1.35)
  };
}
function makeCohort(species, population, cultureId, count, languageId = null) {
  return {
    id: makeId("cohort"), speciesId: species.id, speciesName: currentSpeciesName(species),
    sourcePopulationId: population.id, cultureId, languageId,
    count: Math.max(0, Math.round(count)),
    ageBands: createAgeCohorts(count, species),
    bodyMassKg: safeNumber(species.evolutionaryTraits?.bodyMassKg, 60),
    subsistencePreference: String(species.diet || "omnivore")
  };
}
function settlementNameConcepts(site) {
  if (site.waterAccess > 0.72) return ["freshwater", "riverbank", "settlement"];
  if (site.coast > 0.65) return ["sea", "shore", "settlement"];
  if (Object.values(site.deposits).some(item => item.group === "metal")) return ["ore", "hill", "settlement"];
  if (site.localBiology.plants.length) return ["fertile", "land", "settlement"];
  return ["high", "ground", "settlement"];
}
function makeSettlement(site, index, seed, cultures, polities, religions, people) {
  const id = makeId("settlement");
  const catchmentAreaKm2 = clamp(2500 + site.foodPotential * 95, 2500, 12000);
  const carryingCapacity = Math.max(2500, Math.min(180000, site.foodPotential * catchmentAreaKm2 * 0.18));
  const availableIntellectualPopulations = site.intelligentPopulations;
  const cohorts = [];
  const cultureShares = {};
  const settlementCultureIds = [];
  let foundingPopulation = 0;
  for (const available of availableIntellectualPopulations) {
    const species = available.species;
    const population = available.population;
    const populationSites = Math.max(1, available.siteCount || 1);
    const regionalPopulation = Math.max(0, safeNumber(population.population, 0));
    const desiredShare = regionalPopulation / populationSites * 0.72;
    // A regional population may support many small founding communities.
    // Do not impose a 100-person floor per site or a 400-person settlement
    // minimum: both can exceed the share actually available at each site.
    const count = Math.max(0, Math.min(desiredShare, carryingCapacity * 0.55));
    if (count < 1) continue;
    const cultureId = available.cultureId;
    const sourceCulture = cultures.find(item => item.id === cultureId);
    cohorts.push(makeCohort(species, population, cultureId, count, sourceCulture?.languageId || null));
    cultureShares[cultureId] = (cultureShares[cultureId] || 0) + count;
    foundingPopulation += count;
    if (!settlementCultureIds.includes(cultureId)) settlementCultureIds.push(cultureId);
  }
  if (foundingPopulation < 100) return null;
  for (const key of Object.keys(cultureShares)) cultureShares[key] /= foundingPopulation;
  const firstCultureId = settlementCultureIds[0] || null;
  const firstCulture = cultures.find(item => item.id === firstCultureId);
  const foundingLanguage = firstCulture?.languageRecord || null;
  const localLanguageId = firstCulture?.languageId || null;
  const languageByCulture = Object.fromEntries(settlementCultureIds.map(cultureId => [
    cultureId, cultures.find(item => item.id === cultureId)?.languageId || null
  ]));
  const languageComposition = {};
  for (const [cultureId, share] of Object.entries(cultureShares)) {
    const languageId = languageByCulture[cultureId];
    if (languageId) languageComposition[languageId] = (languageComposition[languageId] || 0) + share;
  }
  const firstSpecies = availableIntellectualPopulations[0]?.species;
  const founderPopulation = availableIntellectualPopulations[0]?.population;
  const founderId = makeId("person");
  const founderLifespan = clamp(safeNumber(firstSpecies?.evolutionaryTraits?.lifespanYears, 70), 18, 400);
  const founderAge = Math.min(30, Math.max(16, founderLifespan * 0.42));
  const founderNameSpec = nameSpecification("personal",
    [currentSpeciesName(firstSpecies), "personal-name", "founder"], firstCultureId, id);
  founderNameSpec.languageId = localLanguageId;
  const founderName = nameRecord("person", people.length, founderNameSpec, {
    worldSeed: seed, speciesId: firstSpecies?.id, populationId: founderPopulation?.id,
    cultureId: firstCultureId, settlementId: id, role: "founder",
    coordinates: { lon: site.lon, lat: site.lat },
    culturalLinguisticConventions: firstCulture?.linguisticConventions || null
  }, foundingLanguage);
  const founder = {
    id: founderId, type: "person", role: "settlement-founder",
    displayName: founderName.displayName, nameRecord: founderName,
    speciesId: firstSpecies?.id || null, cultureId: firstCultureId,
    languageId: founderNameSpec.languageId, settlementId: id,
    birthYear: CIVILIZATION_START_YEAR - Math.round(founderAge),
    deathYear: CIVILIZATION_START_YEAR - Math.round(founderAge) + Math.round(founderLifespan),
    ageAtFounding: Math.round(founderAge), historicalFigure: true,
    historicalStatus: "founding-generation"
  };
  people.push(founder);

  const namingRoll = createRandom(seed + ":" + site.lon.toFixed(3) + ":" + site.lat.toFixed(3) + ":settlement-name")();
  const personalNamePrivacy = firstCulture?.culturalNorms?.personalNamePrivacy || 0;
  const ancestorNameAvoidance = firstCulture?.culturalNorms?.ancestorNameAvoidance || 0;
  const founderNamingLimit = 0.35 - personalNamePrivacy * 0.08;
  const ancestorNamingLimit = 0.42 - ancestorNameAvoidance * 0.08;
  let namingKind = "descriptive", namingConcepts = settlementNameConcepts(site), relatedPersonId = null;
  if (namingRoll < 0.20) {
    namingKind = "geographic";
    namingConcepts = site.waterAccess > 0.65 ? ["river", "bend", "settlement"] :
      site.coast > 0.65 ? ["coastal", "headland", "settlement"] :
      Object.values(site.deposits).some(item => item.group === "metal") ? ["ore", "ridge", "settlement"] :
      ["upland", "plain", "settlement"];
  } else if (namingRoll < founderNamingLimit) {
    namingKind = "founder";
    namingConcepts = ["founder", "personal-name", "settlement"];
    relatedPersonId = founderId;
  } else if (namingRoll < ancestorNamingLimit) {
    namingKind = "commemorative";
    namingConcepts = ["remembered", "ancestor", "founding"];
    relatedPersonId = founderId;
  } else if (namingRoll < 0.49) {
    namingKind = "sacred";
    namingConcepts = ["sacred", site.waterAccess > 0.65 ? "spring" : "fertile-ground", "settlement"];
  } else if (namingRoll < 0.56) {
    namingKind = "metaphorical";
    namingConcepts = ["strength", "prosperity", "might"];
  }
  const polityId = makeId("polity");
  const religionId = makeId("religion");
  const namingSpec = nameSpecification(namingKind, namingConcepts, firstCultureId, id);
  namingSpec.languageId = localLanguageId;
  namingSpec.namingMechanism = namingKind;
  namingSpec.relatedPersonId = relatedPersonId;
  const naming = nameRecord("settlement", index, namingSpec, {
    worldSeed: seed, coordinates: site, type: "settlement",
    cultureId: firstCultureId, languageId: namingSpec.languageId,
    founderId, relatedPersonId, relatedPersonName: founderName.displayName,
    relatedPersonIPA: founderName.ipa, namingMechanism: namingKind
  }, foundingLanguage);
  const resources = {};
  for (const [resourceId, deposit] of Object.entries(site.deposits)) {
    resources[resourceId] = {
      name: deposit.name, group: deposit.group, yields: deposit.yields,
      strength: deposit.strength, reserve: deposit.reserve, stock: 0,
      annualExtraction: 0
    };
  }
  const localAnimals = site.localBiology.animals.map(item => ({ ...item }));
  const localPlants = site.localBiology.plants.map(item => ({ ...item }));
  const domesticatedAnimals = localAnimals.filter(item => item.domesticationStatus === "domesticated");
  const domesticatedPlants = localPlants.filter(item => item.domesticationStatus === "domesticated");
  const domesticatedFoodPlants = domesticatedPlants.filter(item =>
    item.uses.includes("food") || item.selectionGoals.includes("food"));
  const husbandryPotential = localAnimals.filter(item =>
    item.domesticationStatus === "wild" && (item.uses.length || item.selectionGoals.length));
  const agriculturalPlantPotential = localPlants.filter(item =>
    item.domesticationStatus === "wild" && (item.uses.includes("food") || item.selectionGoals.includes("food")));
  const cultureIds = [...settlementCultureIds];
  const polityNameSpec = nameSpecification("descriptive",
    ["community", "council", namingConcepts[0] || "settlement"], firstCultureId, id);
  polityNameSpec.languageId = localLanguageId;
  const polityNaming = nameRecord("polity", polities.length, polityNameSpec,
    { worldSeed: seed, settlementId: id, entityType: "polity", languageId: localLanguageId,
      coordinates: { lon: site.lon, lat: site.lat } }, foundingLanguage);
  const religionNameSpec = nameSpecification("descriptive",
    ["sacred", namingConcepts[0] || "place", "tradition"], firstCultureId, id);
  religionNameSpec.languageId = localLanguageId;
  const religionNaming = nameRecord("religion", religions.length, religionNameSpec,
    { worldSeed: seed, settlementId: id, entityType: "religion", languageId: localLanguageId,
      coordinates: { lon: site.lon, lat: site.lat } }, foundingLanguage);
  const polity = {
    id: polityId, type: "local-polity", nameRecord: polityNaming, displayName: polityNaming.displayName,
    languageId: localLanguageId,
    foundedYear: CIVILIZATION_START_YEAR, endedYear: null, settlementIds: [id],
    memberSettlementIds: [id], parentId: null, successorId: null,
    authority: "local communal authority", power: foundingPopulation, history: []
  };
  const religion = {
    id: religionId, type: "local-tradition", nameRecord: religionNaming, displayName: religionNaming.displayName,
    foundedYear: CIVILIZATION_START_YEAR, endedYear: null, originSettlementId: id,
    settlementIds: [id], cultureIds, practices: ["ancestor-veneration", "place-based-ritual"],
    institutions: [], influence: 0.12, history: []
  };
  polities.push(polity);
  religions.push(religion);
  for (const cultureId of cultureIds) {
    const culture = cultures.find(item => item.id === cultureId);
    if (culture && !culture.settlementIds.includes(id)) culture.settlementIds.push(id);
  }
  return {
    id, type: site.coast > 0.65 ? "coastal-agricultural" :
      site.waterAccess > 0.58 ? "riverine-agricultural" : "inland-agricultural",
    nameRecord: naming, displayName: naming.displayName,
    founderPersonId: founderId, namingMechanism: namingKind, languageId: localLanguageId,
    nameLanguageId: localLanguageId, toponymConcepts: [...namingConcepts],
    nameFormHistory: [{
      year: CIVILIZATION_START_YEAR, displayName: naming.displayName,
      romanized: naming.romanized || naming.displayName, englishFriendly: naming.englishFriendly || naming.displayName,
      ipa: naming.ipa || null, nativeWritten: naming.nativeWritten || null,
      languageId: naming.languageId || localLanguageId, reason: "founding", official: true
    }],
    toponymHistory: [], toponymVariants: [{
      displayName: naming.displayName, romanized: naming.romanized || naming.displayName,
      englishFriendly: naming.englishFriendly || naming.displayName, ipa: naming.ipa || null,
      nativeWritten: naming.nativeWritten || null, writtenScriptId: naming.writtenScriptId || null,
      languageId: naming.languageId || localLanguageId,
      firstUsedYear: CIVILIZATION_START_YEAR, lastUsedYear: null, officialUntilYear: null,
      role: "endonym", isOfficial: true, source: "founding"
    }],
    toponymicState: {
      nameLanguageId: naming.languageId || localLanguageId,
      dominantLanguageId: Object.entries(languageComposition).sort((a, b) => b[1] - a[1])[0]?.[0] || localLanguageId,
      dominantLanguageSinceYear: CIVILIZATION_START_YEAR,
      lastPolityId: polityId, lastOfficialNameChangeYear: CIVILIZATION_START_YEAR
    },
    lon: site.lon, lat: site.lat, foundingYear: CIVILIZATION_START_YEAR,
    abandonedYear: null, destroyedYear: null, status: "inhabited",
    foundingScore: site.score, catchment: {
      areaKm2: catchmentAreaKm2, radiusKm: Math.sqrt(catchmentAreaKm2 / Math.PI),
      foodPotentialPerKm2: site.foodPotential, soil: site.soil, waterAccess: site.waterAccess,
      growingSeason: site.growingSeason, staple: site.staple
    },
    geography: {
      coast: site.coast, freshwater: site.waterAccess, floodplain: site.floodplain,
      slope: site.slope, localBiology: site.localBiology, climate: site.climate
    },
    population: foundingPopulation, populationHistory: [],
    populationByCulture: { ...cultureShares },
    languageByCulture, languageComposition,
    dominantLanguageId: Object.entries(languageComposition).sort((a, b) => b[1] - a[1])[0]?.[0] || localLanguageId,
    languageHistory: [[CIVILIZATION_START_YEAR, Object.entries(languageComposition)]],
    languageUse: {}, languageUseHistory: [[CIVILIZATION_START_YEAR, []]],
    cohorts, occupations: {}, food: {
      production: 0, demand: 0, imports: 0, exports: 0, stores: foundingPopulation * 0.45,
      deficitYears: 0, surplusYears: 0, carryingCapacity
    },
    economy: {
      wealth: Math.max(100, foundingPopulation * 0.035),
      annualProduction: 0, tradeVolume: 0, tradeBalance: 0,
      resourceInventory: {}, resourceDemand: {}, resourceOutput: {}
    },
    resources, resourceKnowledge: Object.keys(resources),
    resourceHistory: [[CIVILIZATION_START_YEAR, Object.entries(resources).map(([id, item]) =>
      [id, Math.round(item.reserve), 0, 0])]],
    occupationHistory: [[CIVILIZATION_START_YEAR, []]],
    infrastructureHistory: [[CIVILIZATION_START_YEAR, Object.entries({
      farmlandKm2: Math.round(catchmentAreaKm2 * 0.08),
      irrigation: site.waterAccess > 0.55 ? 0.08 : 0,
      granaries: 0, roads: 0, port: site.coast > 0.7 ? 0.1 : 0,
      buildings: Math.max(1, Math.round(foundingPopulation / 500))
    })]],
    technology: getInitialTech(site.deposits, site.localBiology),
    technologyHistory: [[CIVILIZATION_START_YEAR, ...Object.values(getInitialTech(site.deposits, site.localBiology))]],
    cohortHistory: [[CIVILIZATION_START_YEAR, cohorts.map(item => ({
      speciesId: item.speciesId, cultureId: item.cultureId, count: item.count,
      child: item.ageBands.child, adult: item.ageBands.adult, elder: item.ageBands.elder
    }))]],
    culturalHistory: [[CIVILIZATION_START_YEAR, Object.entries(cultureShares)]],
    politicalHistory: [[CIVILIZATION_START_YEAR, polityId]],
    religiousHistory: [[CIVILIZATION_START_YEAR, [religionId]]],
    culturalIds: cultureIds, dominantCultureId: firstCultureId,
    polityId, religiousTraditionIds: [religionId], dominantReligionId: religionId,
    tradeRouteIds: [], tradePartners: [], events: [],
    annualHistory: [],
    innovations: [], institutions: [], infrastructure: {
      farmlandKm2: Math.round(catchmentAreaKm2 * 0.08),
      irrigation: site.waterAccess > 0.55 ? 0.08 : 0,
      granaries: 0, roads: 0, port: site.coast > 0.7 ? 0.1 : 0,
      buildings: Math.max(1, Math.round(foundingPopulation / 500))
    },
    wildSpeciesIds: [...site.localBiology.wild.map(item => item.speciesId)],
    plantSpeciesIds: [...site.localBiology.plants.map(item => item.speciesId)],
    domesticatedAnimalIds: [...domesticatedAnimals.map(item => item.speciesId)],
    domesticatedPlantIds: [...domesticatedPlants.map(item => item.speciesId)],
    foodCropSpeciesIds: [...domesticatedFoodPlants.map(item => item.speciesId)],
    domesticationCandidates: [...husbandryPotential.map(item => item.speciesId)],
    agriculturalPlantCandidates: [...agriculturalPlantPotential.map(item => item.speciesId)],
    magicalMaterials: site.magicalMaterials || [],
    migrationPressure: 0, instability: 0, prestige: 0
  };
}
function createCulturalNorms(seed) {
  const random = createRandom(seed + ":social-values");
  const privacyValue = () => random() < 0.16 ? 0.74 + random() * 0.24 : 0.08 + random() * 0.68;
  return {
    hierarchy:0.12 + random() * 0.82,
    socialStratification:0.08 + random() * 0.88,
    honor:0.12 + random() * 0.84,
    egalitarianism:0.12 + random() * 0.82,
    collectivism:0.12 + random() * 0.84,
    kinshipOrientation:0.12 + random() * 0.84,
    faceSensitivity:0.08 + random() * 0.88,
    hospitality:0.12 + random() * 0.84,
    ancestorReverence:0.08 + random() * 0.9,
    tabooSensitivity:0.08 + random() * 0.9,
    socialPrivacy:0.08 + random() * 0.9,
    personalNamePrivacy:privacyValue(),
    lineageNamePrivacy:privacyValue(),
    ancestorNameAvoidance:0.08 + random() * 0.9,
    directness:0.08 + random() * 0.88,
    formality:0.08 + random() * 0.88
  };
}
function deriveLinguisticConventions(values = {}) {
  const n = key => clamp(values[key] ?? 0.5);
  const honorScore = n("hierarchy") * 0.24 + n("socialStratification") * 0.26 +
    n("honor") * 0.26 + n("formality") * 0.15 + n("faceSensitivity") * 0.09;
  const honorificTiers = honorScore >= 0.78 ? 4 : honorScore >= 0.58 ? 3 :
    honorScore >= 0.36 ? 2 : 1;
  const privacyPolicy = (value, kind) => value >= 0.78
    ? "Restricted: " + kind + " names are normally withheld in public address."
    : value >= 0.56
      ? "Contextual: " + kind + " names are shared only with familiar people or in appropriate settings."
      : value >= 0.34
        ? "Selective: use depends on rank, age, intimacy and setting."
        : "Open: " + kind + " names are generally acceptable in public address.";
  const addressMode = Math.max(n("hierarchy"), n("socialStratification")) >= 0.68 ? "Titles, rank and class" :
    n("kinshipOrientation") >= 0.68 ? "Age and kinship terms" :
    n("egalitarianism") >= 0.68 ? "Personal names and peer address" :
    n("faceSensitivity") >= 0.68 ? "Respectful particles and softened address" : "Context-dependent address";
  const honorificSystem = honorificTiers >= 4 ? "elaborate" :
    honorificTiers === 3 ? "developed" : honorificTiers === 2 ? "limited" : "minimal";
  return {
    honorificSystem, honorificTiers,
    honorificPronouns: honorScore >= 0.48,
    honorificVerbForms: honorScore >= 0.72,
    humbleSelfReference: n("honor") >= 0.68 && n("hierarchy") >= 0.52,
    titleBasedAddress: Math.max(n("hierarchy"), n("socialStratification")) >= 0.58,
    kinshipAddress: n("kinshipOrientation") >= 0.58,
    addressMode,
    formalAddress: Math.max(n("hierarchy"), n("socialStratification")) >= 0.65
      ? "Use office, rank or class title before a personal name." :
      n("kinshipOrientation") >= 0.65 ? "Use age- or kinship-based forms before personal names." :
      n("faceSensitivity") >= 0.65 ? "Use a respectful particle or softened form with unfamiliar people." :
      "Use the context-appropriate name or relationship term.",
    informalAddress: n("personalNamePrivacy") >= 0.76 ? "Avoid given names except among trusted intimates." :
      n("kinshipOrientation") >= 0.72 ? "Kinship and age terms are common even among non-relatives." :
      "Given names or familiar relationship terms are common among peers.",
    publicGivenNameUse: privacyPolicy(n("personalNamePrivacy"), "given"),
    publicFamilyNameUse: privacyPolicy(n("lineageNamePrivacy"), "family or lineage"),
    formalNameStructure: n("lineageNamePrivacy") >= 0.78
      ? "Public names generally omit lineage identifiers; clan or family identity is kept private."
      : n("kinshipOrientation") >= 0.72
        ? "Given names are commonly accompanied by kinship, clan or descent markers."
        : n("formality") >= 0.68
          ? "Formal names commonly include an inherited family or lineage identifier."
          : "Given names and situational epithets carry most everyday identification.",
    ancestorNameUse: n("ancestorNameAvoidance") >= 0.74
      ? "Avoidance: personal names of the dead or revered ancestors are avoided or replaced."
      : n("ancestorNameAvoidance") >= 0.48
        ? "Respectful: ancestor names are used selectively, with special forms or context."
        : "Ordinary: ancestor names can be spoken without a special restriction.",
    indirectness: n("faceSensitivity") >= 0.76 ? "Strongly indirect; disagreement and refusal are heavily softened." :
      n("faceSensitivity") >= 0.52 ? "Tactful; criticism and refusal often use softened forms." :
      n("directness") >= 0.68 ? "Direct; explicit requests and disagreement are socially acceptable." :
      "Mixed; directness depends on rank, familiarity and context.",
    tabooAvoidance: n("tabooSensitivity") >= 0.76 ? "Strong euphemism and avoidance around taboo subjects." :
      n("tabooSensitivity") >= 0.5 ? "Some subjects require euphemisms or careful wording." :
      "Few broad speech taboos; context carries most restrictions.",
    hospitalityRegister: n("hospitality") >= 0.72 ? "Dedicated guest greetings and hospitality expressions are expected." :
      n("hospitality") >= 0.46 ? "Guest greetings and courtesy formulas are common." :
      "No strongly differentiated guest register is modeled.",
    socialRegister: honorificTiers >= 3 ? "Distinct familiar, respectful and formal registers." :
      honorificTiers === 2 ? "A limited respectful register contrasts with ordinary speech." :
      "Mostly one everyday register, with vocabulary shaped by context."
  };
}
function culturalNormSnapshot(culture) {
  return {
    values:{ ...(culture.culturalNorms || {}) },
    conventions:{ ...(culture.linguisticConventions || {}) }
  };
}
function makeCulture(species, population, index, worldSeed = "world") {
  const id = makeId("culture");
  const label = currentSpeciesName(species) + " · " + (population.name || "regional population");
  const languageId = makeId("language");
  const languageRecord = createProtoLanguage({
    id: languageId,
    seed: String(worldSeed) + ":" + species.id + ":" + population.id,
    cultureId: id,
    sourcePopulationId: population.id,
    formedYear: CIVILIZATION_START_YEAR,
    speciesName: currentSpeciesName(species),
    populationName: population.name || "regional population"
  });
  const cultureNameSpec = nameSpecification("descriptive", ["person", "home"], id, null);
  cultureNameSpec.languageId = languageId;
  const naming = nameRecord("culture", index, cultureNameSpec,
    { speciesId: species.id, populationId: population.id, kind: "culture", languageId }, languageRecord);
  const languageNameSpec = nameSpecification("descriptive", ["speech", "person"], id, null);
  languageNameSpec.languageId = languageId;
  const languageNaming = nameRecord("language", index, languageNameSpec,
    { speciesId: species.id, populationId: population.id, cultureId: id, kind: "language", languageId }, languageRecord);
  languageRecord.nameRecord = languageNaming;
  languageRecord.displayName = languageNaming.displayName;
  languageRecord.provisionalName = languageNaming.provisional;
  const culturalNorms = createCulturalNorms(String(worldSeed) + ":" + species.id + ":" + population.id);
  const culture = {
    id, type: "ethnocultural-group", displayName: naming.displayName, nameRecord: naming,
    speciesIds: [species.id], sourcePopulationIds: [population.id], settlementIds: [],
    diasporaSettlementIds: [], nomadicGroupIds: [], originSpeciesId: species.id,
    originPopulationId: population.id, originLabel: label, languageId, languageRecord,
    languageStatus: "living", languageHistory: [],
    culturalNorms, linguisticConventions: deriveLinguisticConventions(culturalNorms),
    normHistory: [], traits: [], traditions: [], prestige: 0, history: []
  };
  culture.normHistory.push([CIVILIZATION_START_YEAR, culturalNormSnapshot(culture)]);
  return culture;
}
function candidateConcepts(site) {
  return {
    settlementType: site.coast > 0.65 ? "coastal" : site.waterAccess > 0.6 ? "riverine" : "inland",
    resources: Object.keys(site.deposits),
    localPlants: site.localBiology.plants.map(item => item.speciesId),
    localAnimals: site.localBiology.animals.map(item => item.speciesId)
  };
}
function createInitialCandidates(orogenResult, populationState, intelligentSpecies, rng, resourceConfig, planet, worldSeed) {
  const finished = orogenResult?.finished;
  const raster = finished?.raster;
  if (!raster?.farming || !raster?.geology?.deposits || !finished?.climate) {
    throw new Error("Civilization requires the finished farming, climate, and geological resource layers. Refinish the planet with current Orogen outputs enabled.");
  }
  const farming = raster.farming;
  const climateRaster = finished.climate.raster;
  const gridWidth = Number(climateRaster.w || raster.w);
  const gridHeight = Number(climateRaster.h || raster.h);
  if (!Number.isInteger(gridWidth) || !Number.isInteger(gridHeight) || gridWidth < 2 || gridHeight < 1) {
    throw new Error("The finished planet climate grid is missing its geographic dimensions.");
  }
  const farmingSample = createFarmingSampler(orogenResult);
  const depositSample = buildDepositSampler(finished);
  const cultureByPopulation = new Map();
  const cultures = [];
  for (const species of intelligentSpecies) {
    for (const population of species.populations || []) {
      if (!(population.population > 0)) continue;
      const culture = makeCulture(species, population, cultures.length, worldSeed);
      cultures.push(culture);
      cultureByPopulation.set(population.id, culture.id);
    }
  }
  const siteCountByPopulation = new Map();
  const step = 2.5;
  const candidates = [];
  for (let lat = -65; lat <= 70; lat += step) {
    for (let lon = -180 + step / 2; lon < 180; lon += step) {
      const intelligentPopulations = [];
      for (const species of intelligentSpecies) {
        for (const population of populationIdentityAt(populationState, species, lon, lat)) {
          if (!cultureByPopulation.has(population.id)) continue;
          intelligentPopulations.push({
            species, population, cultureId: cultureByPopulation.get(population.id)
          });
        }
      }
      if (!intelligentPopulations.length) continue;
      const farmingValues = farmingSample(lon, lat);
      const foodPotential = safeNumber(farmingValues.people, 0);
      if (foodPotential < 0.35) continue;
      const x = Math.max(0, Math.min(gridWidth - 1, Math.floor((normalizeLon(lon) + 180) / 360 * gridWidth)));
      const y = Math.max(0, Math.min(gridHeight - 1, Math.floor((90 - lat) / 180 * gridHeight)));
      const index = landPixel(climateRaster, gridWidth, x, y);
      if (index < 0) continue;
      const slope = clamp(safeNumber(farming.slope?.[index], 0) * 2 / 80);
      const seasonRain = safeNumber(farmingValues.seasonRain, 0);
      const seasonWatered = safeNumber(farmingValues.seasonWatered, 0);
      const waterAccess = clamp(
        safeNumber(farming.flood?.[index], 0) / 255 * 0.40 +
        safeNumber(farming.wetland?.[index], 0) / 255 * 0.22 +
        clamp(seasonRain / 12) * 0.25 + clamp(seasonWatered / 12) * 0.13
      );
      const floodplain = clamp(safeNumber(farming.flood?.[index], 0) / 255);
      const soil = clamp(safeNumber(farmingValues.soil, safeNumber(farming.soil?.[index], 0) / 255));
      const lifestyle = safeNumber(farmingValues.lifestyle, 0);
      const staple = safeNumber(farmingValues.staple, 0);
      if (lifestyle !== 1 || staple <= 0) continue;
      const deposits = depositSample(lon, lat, 3);
      for (const definition of resourceConfig?.definitions || []) {
        const values = (definition.sources || []).map(source => ({
          strength: safeNumber(deposits[String(source.key || "").replace(/^deposit:/, "").replace(/^metal:/, "metal:") ]?.strength),
          weight: safeNumber(source.weight, 1)
        })).filter(item => item.strength > 0);
        if (!values.length) continue;
        let strength = 0;
        if (definition.combineMode === "weighted-sum") strength = Math.min(1, values.reduce((sum, item) => sum + item.strength * item.weight, 0));
        else if (definition.combineMode === "weighted-average") strength = values.reduce((sum, item) => sum + item.strength * item.weight, 0) /
          Math.max(0.0001, values.reduce((sum, item) => sum + item.weight, 0));
        else strength = Math.max(...values.map(item => item.strength));
        if (strength >= 0.045) deposits["custom:" + definition.id] = {
          id: "custom:" + definition.id, name: definition.name, group: definition.category || "other",
          yields: "custom derived resource", strength, reserve: Math.round(strength * 100000)
        };
      }
      const resourceDiversity = Object.keys(deposits).length;
      const climate = getSeasonalClimate(orogenResult, lon, lat);
      const coastDistanceKm = distanceToCoast(raster, lon, lat);
      const coast = clamp(1 - coastDistanceKm / 260);
      const catchmentRadiusKm = Math.sqrt(clamp(2500 + foodPotential * 95, 2500, 12000) / Math.PI);
      const localBiology = collectBiologicalPresence(
        populationState, intelligentSpecies, lon, lat, catchmentRadiusKm, coastDistanceKm < 180
      );
      const growingSeason = seasonRain;
      const magicalMaterials = [];
      if (resourceConfig?.magical?.materials?.length) {
        for (const material of resourceConfig.magical.materials) {
          magicalMaterials.push({ id: material.id, name: material.name, category: material.category, formation: material.formation });
        }
      }
      const candidate = {
        lon: normalizeLon(lon), lat, intelligentPopulations, foodPotential, soil,
        waterAccess, floodplain, slope, deposits, resourceDiversity, localBiology,
        climate, coast, growingSeason, staple, lifestyle,
        magicalMaterials, tie: rng()
      };
      candidate.score = scoreCandidate(candidate);
      candidates.push(candidate);
    }
  }
  for (const candidate of candidates) {
    for (const item of candidate.intelligentPopulations) {
      siteCountByPopulation.set(item.population.id, (siteCountByPopulation.get(item.population.id) || 0) + 1);
    }
  }
  for (const candidate of candidates) {
    for (const item of candidate.intelligentPopulations) {
      item.siteCount = siteCountByPopulation.get(item.population.id) || 1;
    }
  }
  candidates.sort((a, b) => b.score - a.score || b.tie - a.tie);
  return { candidates, cultures, resourceSampler: depositSample, farmingSample, farming, siteCountByPopulation };
}
function selectSettlementSites(candidates, maximum = 28) {
  const selected = [];
  const coveredSpecies = new Set();
  const populationSites = new Set();
  for (const candidate of candidates) {
    if (selected.length >= maximum) break;
    const speciesIds = candidate.intelligentPopulations.map(item => item.species.id);
    const addsSpecies = speciesIds.some(id => !coveredSpecies.has(id));
    const minDistance = selected.length < 4 ? 120 : 185;
    if (selected.some(site => greatCircleKm(site, candidate) < minDistance)) continue;
    if (candidate.score < 0.26) continue;
    if (selected.length >= 12 && !addsSpecies && populationSites.has(candidate.intelligentPopulations[0]?.population.id)) continue;
    selected.push(candidate);
    for (const id of speciesIds) coveredSpecies.add(id);
    for (const item of candidate.intelligentPopulations) populationSites.add(item.population.id);
  }
  return selected;
}
function buildTradeRoutes(settlements, languages = []) {
  const languageById = new Map(languages.map(item => [item.id, item]));
  const routes = [], bySettlement = new Map(settlements.map(item => [item.id, []]));
  for (let i = 0; i < settlements.length; i++) {
    const source = settlements[i];
    const neighbours = settlements.filter(item => item.id !== source.id)
      .map(target => ({
        target,
        distanceKm: greatCircleKm(source, target),
        water: Math.min(source.geography.freshwater + source.geography.coast, target.geography.freshwater + target.geography.coast)
      }))
      .sort((a, b) => (a.distanceKm / (1 + a.water)) - (b.distanceKm / (1 + b.water)))
      .slice(0, 5);
    for (const item of neighbours) {
      if (routes.some(route => (route.fromId === source.id && route.toId === item.target.id) ||
          (route.toId === source.id && route.fromId === item.target.id))) continue;
      const mode = source.geography.coast > 0.65 && item.target.geography.coast > 0.65 ? "maritime" :
        source.geography.freshwater > 0.62 || item.target.geography.freshwater > 0.62 ? "river-and-land" : "overland";
      const routeId = makeId("route");
      const routeNameSpec = nameSpecification("descriptive", [
        source.displayName, item.target.displayName,
        mode === "maritime" ? "sea passage" : mode === "river-and-land" ? "river road" : "trade path"
      ], source.dominantCultureId, null);
      routeNameSpec.languageId = source.languageId || null;
      const routeNaming = nameRecord("route", routes.length, routeNameSpec,
        { fromSettlementId: source.id, toSettlementId: item.target.id, worldSeed: "trade-route",
          fromCoordinates: { lon: source.lon, lat: source.lat },
          toCoordinates: { lon: item.target.lon, lat: item.target.lat } },
        languageById.get(routeNameSpec.languageId) || null);
      const route = {
        id: routeId, type: "trade-route", displayName: routeNaming.displayName,
        nameRecord: routeNaming, languageId: routeNameSpec.languageId,
        fromId: source.id, toId: item.target.id,
        distanceKm: Math.round(item.distanceKm), mode,
        capacity: Math.max(120, 8500 / Math.max(1, item.distanceKm / 100)),
        security: 0.72, volume: 0, foundedYear: CIVILIZATION_START_YEAR,
        active: true, history: []
      };
      routes.push(route);
      bySettlement.get(source.id).push(route.id);
      bySettlement.get(item.target.id).push(route.id);
    }
  }
  for (const settlement of settlements) {
    settlement.tradeRouteIds = bySettlement.get(settlement.id) || [];
    settlement.tradePartners = routes.filter(route => route.fromId === settlement.id || route.toId === settlement.id)
      .map(route => route.fromId === settlement.id ? route.toId : route.fromId);
  }
  return routes;
}
function normalizeSettlementCohorts(settlement) {
  for (const cohort of settlement.cohorts) {
    const bands = cohort.ageBands;
    cohort.count = Math.max(0, bands.child + bands.adult + bands.elder);
  }
  settlement.population = settlement.cohorts.reduce((sum, cohort) => sum + cohort.count, 0);
}
function computeOccupations(settlement) {
  const population = Math.max(0, settlement.population);
  const workingPopulation = population * 0.56;
  const surplus = clamp((settlement.food.production - settlement.food.demand) / Math.max(1, settlement.food.demand), 0, 3);
  const technology = Object.values(settlement.technology).reduce((a, b) => a + b, 0) /
    Math.max(1, Object.keys(settlement.technology).length);
  const specialization = clamp((surplus * 0.11) + (technology / 100 * 0.34) + Math.log1p(population) * 0.018, 0.03, 0.56);
  const livestockShare = settlement.domesticatedAnimalIds.length ? 0.04 + Math.min(0.1, settlement.domesticatedAnimalIds.length * 0.015) : 0.015;
  const farmersShare = Math.max(0.28, 0.79 - specialization * 0.86 - livestockShare);
  const remaining = Math.max(0, 1 - farmersShare);
  const weights = {
    farmers: farmersShare, herders: livestockShare,
    craftspeople: remaining * 0.25, traders: remaining * 0.17,
    builders: remaining * 0.13, administrators: remaining * 0.10,
    military: remaining * 0.10, religious: remaining * 0.07,
    scholars: remaining * 0.04, services: remaining * 0.14
  };
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
  const counts = {};
  for (const [key, value] of Object.entries(weights)) counts[key] = Math.round(workingPopulation * value / totalWeight);
  counts.dependents = Math.max(0, Math.round(population - workingPopulation));
  return counts;
}
function annualCohortStep(cohort, foodStress, techMedicine) {
  const bands = cohort.ageBands, old = { ...bands };
  const fertility = clamp(0.042 * bands.fertility * (1 - foodStress * 0.32), 0.006, 0.06);
  const childMortality = clamp(0.021 + foodStress * 0.08 - techMedicine * 0.0001, 0.006, 0.24);
  const adultMortality = clamp(0.011 + foodStress * 0.035 - techMedicine * 0.00008, 0.004, 0.12);
  const elderMortality = clamp(0.075 + foodStress * 0.12 - techMedicine * 0.00012, 0.025, 0.35);
  const births = Math.max(0, Math.round(old.adult * fertility));
  const childDeaths = Math.round(old.child * childMortality);
  const adultDeaths = Math.round(old.adult * adultMortality);
  const elderDeaths = Math.round(old.elder * elderMortality);
  const toAdult = Math.round(Math.max(0, old.child - childDeaths) / 18);
  const toElder = Math.round(Math.max(0, old.adult - adultDeaths) / Math.max(30, bands.lifespanYears - 18));
  bands.child = Math.max(0, old.child - childDeaths - toAdult + births);
  bands.adult = Math.max(0, old.adult - adultDeaths + toAdult - toElder);
  bands.elder = Math.max(0, old.elder - elderDeaths + toElder);
  cohort.count = bands.child + bands.adult + bands.elder;
  return { births, deaths: childDeaths + adultDeaths + elderDeaths };
}
function applyFoodAndPopulation(settlement, year, rng) {
  const oldPopulation = settlement.population;
  const technology = settlement.technology;
  const agriculturalTech = technology.agriculture || 0;
  const climateStress = clamp((safeNumber(settlement.geography.climate?.aridity, 0) || 0) / 100);
  const seasonalStress = clamp((0.68 - settlement.catchment.waterAccess) * 0.5 +
    (0.18 - settlement.catchment.soil) * 0.4 + climateStress * 0.1);
  const droughtCycle = 0.96 + 0.06 * Math.sin((year + settlement.lat * 17) / (13 + settlement.catchment.growingSeason));
  const cropMultiplier = 0.46 + agriculturalTech / 100 * 1.22;
  const domesticationBonus = settlement.domesticatedAnimalIds.length ? Math.min(0.18, settlement.domesticatedAnimalIds.length * 0.025) : 0;
  const cropDiversityBonus = Math.min(0.24, (settlement.foodCropSpeciesIds || []).length * 0.035);
  const irrigationBonus = settlement.infrastructure.irrigation * (technology.waterManagement / 100 + 0.25) * 0.55;
  const productivity = clamp(cropMultiplier * droughtCycle * (1 - seasonalStress * 0.25) * (1 + domesticationBonus + cropDiversityBonus + irrigationBonus), 0.12, 2.2);
  const baseCropProduction = settlement.food.carryingCapacity * productivity;
  const domesticCropFood = settlement.population * Math.min(0.22, (settlement.foodCropSpeciesIds || []).length * 0.035);
  const animalFood = Object.entries(settlement.economy.resourceOutput)
    .filter(([id]) => id.startsWith("animal-food:"))
    .reduce((sum, [, amount]) => sum + safeNumber(amount), 0);
  const produced = baseCropProduction + domesticCropFood + animalFood;
  const bodyDemand = settlement.cohorts.reduce((sum, cohort) =>
    sum + cohort.count * clamp(Math.sqrt(Math.max(1, cohort.bodyMassKg) / 65), 0.55, 3.2), 0);
  const demand = bodyDemand * 1.0;
  const stored = Math.max(0, settlement.food.stores);
  const available = produced + stored;
  const shortfall = Math.max(0, demand - available);
  const surplus = Math.max(0, available - demand);
  const imports = Math.max(0, settlement.food.imports);
  const exports = Math.max(0, settlement.food.exports);
  const foodStress = clamp((shortfall - imports) / Math.max(1, demand));
  settlement.food.production = produced;
  settlement.food.demand = demand;
  settlement.food.balance = produced - demand + imports - exports;
  settlement.food.stores = clamp(Math.max(0, available - demand), 0, settlement.food.carryingCapacity * 1.7);
  settlement.food.deficitYears = foodStress > 0.02 ? settlement.food.deficitYears + 1 : Math.max(0, settlement.food.deficitYears - 1);
  settlement.food.surplusYears = surplus > demand * 0.15 ? settlement.food.surplusYears + 1 : Math.max(0, settlement.food.surplusYears - 1);
  const births = { total: 0 }, deaths = { total: 0 };
  for (const cohort of settlement.cohorts) {
    const result = annualCohortStep(cohort, foodStress, technology.medicine || 0);
    births.total += result.births;
    deaths.total += result.deaths;
  }
  normalizeSettlementCohorts(settlement);
  const overcrowding = clamp((settlement.population / Math.max(1, settlement.food.carryingCapacity * productivity) - 0.84) / 0.8);
  const epidemicPressure = clamp((settlement.population / Math.max(1, settlement.catchment.areaKm2 * 22) - 0.5) * 0.25);
  const diseaseDeaths = Math.round(settlement.population * epidemicPressure * (0.012 - Math.min(0.008, technology.medicine * 0.00008)));
  if (diseaseDeaths > 0 && settlement.population > 0) {
    let remaining = diseaseDeaths;
    for (const cohort of settlement.cohorts) {
      const loss = Math.min(cohort.count, Math.round(diseaseDeaths * cohort.count / settlement.population));
      const bands = cohort.ageBands;
      let left = loss;
      const elderLoss = Math.min(bands.elder, Math.round(left * 0.12)); bands.elder -= elderLoss; left -= elderLoss;
      const adultLoss = Math.min(bands.adult, Math.round(left * 0.62)); bands.adult -= adultLoss; left -= adultLoss;
      const childLoss = Math.min(bands.child, left); bands.child -= childLoss;
      cohort.count = bands.child + bands.adult + bands.elder;
      remaining -= loss;
    }
    normalizeSettlementCohorts(settlement);
    deaths.total += diseaseDeaths - remaining;
  }
  const netRate = births.total / Math.max(1, oldPopulation) - deaths.total / Math.max(1, oldPopulation);
  const migrationPressure = foodStress > 0.12 ? clamp(foodStress * 0.055) : 0;
  settlement.migrationPressure = migrationPressure;
  settlement.instability = clamp(settlement.instability * 0.92 + foodStress * 0.08 + overcrowding * 0.05);
  settlement.economy.annualProduction = produced + Object.values(settlement.economy.resourceOutput).reduce((a, b) => a + b, 0);
  settlement._annual = {
    year, births: births.total, deaths: deaths.total, migration: 0,
    foodStress, foodProduced: produced, foodDemand: demand,
    populationChange: settlement.population - oldPopulation,
    netRate, overcrowding, diseaseDeaths
  };
  if (settlement.population < 70) {
    settlement.status = "abandoned";
    settlement.abandonedYear = year;
  }
  settlement.occupations = computeOccupations(settlement);
  if (rng() < 0.0001 && settlement.food.stores > settlement.food.demand * 2) {
    settlement.infrastructure.granaries = Math.min(1, settlement.infrastructure.granaries + 0.01);
  }
}
function extractResources(settlement, year) {
  const population = settlement.population;
  const tech = settlement.technology;
  const wants = {
    wood: Math.max(1, population * 0.0014), flint: Math.max(0.2, population * 0.00012),
    obsidian: Math.max(0, population * 0.000025), stoneLimestone: Math.max(0.5, population * 0.00016),
    nativeCopper: Math.max(0, population * 0.000018), porphyry: Math.max(0, population * 0.000015),
    greenstoneGold: Math.max(0, population * 0.000002), coal: Math.max(0, population * 0.00002),
    salt: Math.max(0.1, population * 0.00006), ironstone: Math.max(0, population * 0.00002)
  };
  for (const [resourceId, resource] of Object.entries(settlement.resources)) {
    const extractionTech = resource.group === "metal" ? tech.metallurgy :
      resource.group === "fuel" ? tech.energy : resource.group === "stone" ? tech.stoneworking : tech.construction;
    const demand = wants[resourceId] ?? Math.max(0.03, population * (resource.group === "gem" ? 0.000003 : 0.00001));
    const capability = 0.12 + extractionTech / 100 * 1.65;
    const extracted = Math.min(resource.reserve, demand * capability * resource.strength * 18);
    resource.reserve = Math.max(0, resource.reserve - extracted);
    resource.stock = safeNumber(resource.stock) + extracted;
    resource.annualExtraction = extracted;
    settlement.economy.resourceOutput[resourceId] = extracted;
    settlement.economy.resourceInventory[resourceId] = resource.stock;
    settlement.economy.resourceDemand[resourceId] = demand;
  }
  for (const id of settlement.domesticatedPlantIds || []) {
    settlement.economy.resourceOutput["cultivated-plant:" + id] = population * 0.00011;
  }
  for (const id of settlement.domesticatedAnimalIds) {
    const animal = settlement.geography.localBiology.animals.find(item => item.speciesId === id);
    if (!animal) continue;
    if (animal.uses.includes("food") || animal.uses.includes("milk") || animal.uses.includes("eggs")) {
      settlement.economy.resourceOutput["animal-food:" + id] = population * 0.02;
    }
    if (animal.uses.includes("draft-labor") || animal.uses.includes("transport-pack") || animal.uses.includes("riding")) {
      settlement.economy.resourceOutput["animal-labor:" + id] = population * 0.00008;
    }
  }
  if (year % 25 === 0) {
    settlement.economy.resourceKnowledge = Object.keys(settlement.resources).filter(id => settlement.resources[id].strength > 0.08);
  }
}
function routeCapacity(route, a, b) {
  const avgTransport = ((a.technology.transportation || 0) + (b.technology.transportation || 0)) / 2;
  const nav = route.mode === "maritime" ? ((a.technology.navigation || 0) + (b.technology.navigation || 0)) / 2 : 0;
  const infrastructure = ((a.infrastructure.roads || 0) + (b.infrastructure.roads || 0)) * 0.5;
  const multiplier = 0.55 + avgTransport / 70 + nav / 110 + infrastructure * 0.45;
  return Math.max(40, route.capacity * multiplier * route.security);
}
function tradeResources(a, b, capacity, rng) {
  let traded = 0;
  const keys = new Set([...Object.keys(a.economy.resourceInventory), ...Object.keys(b.economy.resourceInventory)]);
  for (const key of keys) {
    const ar = a.resources[key], br = b.resources[key];
    const aStock = safeNumber(a.economy.resourceInventory[key]), bStock = safeNumber(b.economy.resourceInventory[key]);
    const aNeed = safeNumber(a.economy.resourceDemand[key]) * 2.2;
    const bNeed = safeNumber(b.economy.resourceDemand[key]) * 2.2;
    if (aStock > aNeed * 1.3 && bStock < bNeed * 0.8) {
      const quantity = Math.min(capacity * 0.08, aStock - aNeed, bNeed * 0.8 - bStock);
      a.economy.resourceInventory[key] -= quantity;
      b.economy.resourceInventory[key] = bStock + quantity;
      if (ar) ar.stock = Math.max(0, ar.stock - quantity);
      if (br) br.stock += quantity;
      a.economy.tradeBalance += quantity * 0.012;
      b.economy.tradeBalance -= quantity * 0.008;
      traded += quantity;
    } else if (bStock > bNeed * 1.3 && aStock < aNeed * 0.8) {
      const quantity = Math.min(capacity * 0.08, bStock - bNeed, aNeed * 0.8 - aStock);
      b.economy.resourceInventory[key] -= quantity;
      a.economy.resourceInventory[key] = aStock + quantity;
      if (br) br.stock = Math.max(0, br.stock - quantity);
      if (ar) ar.stock += quantity;
      b.economy.tradeBalance += quantity * 0.012;
      a.economy.tradeBalance -= quantity * 0.008;
      traded += quantity;
    }
  }
  return traded;
}
function runTrade(routes, settlementById, year, cultureById, rng) {
  const flows = new Map();
  for (const route of routes) {
    const a = settlementById.get(route.fromId), b = settlementById.get(route.toId);
    if (!a || !b || a.status !== "inhabited" || b.status !== "inhabited") {
      route.volume = 0; route.active = false;
      route.history.push([year, 0, Math.round(route.security * 1000) / 1000, false]);
      continue;
    }
    route.active = true;
    const capacity = routeCapacity(route, a, b);
    const aSurplus = a.food.stores > a.food.demand * 0.15 ? a.food.stores - a.food.demand * 0.15 : 0;
    const bSurplus = b.food.stores > b.food.demand * 0.15 ? b.food.stores - b.food.demand * 0.15 : 0;
    const aNeed = Math.max(0, a.food.demand - a.food.production - a.food.stores);
    const bNeed = Math.max(0, b.food.demand - b.food.production - b.food.stores);
    let foodFlow = 0;
    if (aSurplus > 0 && bNeed > 0) {
      foodFlow = Math.min(capacity, aSurplus, bNeed);
      a.food.stores -= foodFlow; b.food.imports += foodFlow;
      b.food.stores += foodFlow * 0.78; a.economy.tradeBalance += foodFlow * 0.035;
      b.economy.tradeBalance -= foodFlow * 0.025;
    } else if (bSurplus > 0 && aNeed > 0) {
      foodFlow = Math.min(capacity, bSurplus, aNeed);
      b.food.stores -= foodFlow; a.food.imports += foodFlow;
      a.food.stores += foodFlow * 0.78; b.economy.tradeBalance += foodFlow * 0.035;
      a.economy.tradeBalance -= foodFlow * 0.025;
    }
    const resourceFlow = tradeResources(a, b, capacity, rng);
    route.volume = foodFlow + resourceFlow;
    route.security = clamp(route.security + (a.polityId === b.polityId ? 0.0007 : -0.00015), 0.18, 1);
    route.history.push([year, Math.round(route.volume), Math.round(route.security * 1000) / 1000, true]);
    flows.set(route.id, route.volume);
    a.economy.tradeVolume += route.volume;
    b.economy.tradeVolume += route.volume;
    if (route.volume > 20) {
      for (const [cultureId, share] of Object.entries(a.populationByCulture)) {
        const targetShare = b.populationByCulture[cultureId] || 0;
        const influence = clamp(route.volume / Math.max(1, a.population + b.population) * 0.006, 0, 0.0012) * share;
        if (influence > 0.000001) b.populationByCulture[cultureId] = targetShare * (1 - influence) + influence;
      }
      for (const [cultureId, share] of Object.entries(b.populationByCulture)) {
        const targetShare = a.populationByCulture[cultureId] || 0;
        const influence = clamp(route.volume / Math.max(1, a.population + b.population) * 0.006, 0, 0.0012) * share;
        if (influence > 0.000001) a.populationByCulture[cultureId] = targetShare * (1 - influence) + influence;
      }
    }
  }
  for (const settlement of settlementById.values()) {
    settlement.food.imports = 0;
    settlement.food.exports = 0;
    settlement.economy.wealth = Math.max(0, settlement.economy.wealth * 0.9985 +
      settlement.economy.tradeBalance * 0.07 +
      Math.max(0, settlement.food.production - settlement.food.demand) * 0.013 +
      Object.values(settlement.economy.resourceOutput).reduce((sum, value) => sum + value, 0) * 0.025);
    settlement.economy.tradeBalance *= 0.12;
    settlement.economy.tradeVolume *= 0.18;
    const total = Object.values(settlement.populationByCulture).reduce((sum, value) => sum + value, 0);
    if (total > 0) for (const id of Object.keys(settlement.populationByCulture)) settlement.populationByCulture[id] /= total;
    settlement.culturalIds = Object.keys(settlement.populationByCulture).filter(id => settlement.populationByCulture[id] > 0.01);
    const dominant = Object.entries(settlement.populationByCulture).sort((a, b) => b[1] - a[1])[0];
    settlement.dominantCultureId = dominant?.[0] || settlement.dominantCultureId;
  }
  return flows;
}
function diffuseTechnology(settlements, routes, settlementById, year) {
  const incoming = new Map();
  for (const route of routes) {
    if (!route.active || route.volume <= 0) continue;
    const a = settlementById.get(route.fromId), b = settlementById.get(route.toId);
    if (!a || !b) continue;
    const strength = clamp(route.volume / Math.max(800, Math.min(a.population, b.population) * 0.4), 0, 0.055);
    for (const domain of Object.keys(a.technology)) {
      const diff = safeNumber(b.technology[domain]) - safeNumber(a.technology[domain]);
      if (diff > 0) incoming.set(a.id + "|" + domain, (incoming.get(a.id + "|" + domain) || 0) + diff * strength * 0.008);
    }
    for (const domain of Object.keys(b.technology)) {
      const diff = safeNumber(a.technology[domain]) - safeNumber(b.technology[domain]);
      if (diff > 0) incoming.set(b.id + "|" + domain, (incoming.get(b.id + "|" + domain) || 0) + diff * strength * 0.008);
    }
  }
  for (const settlement of settlements) {
    if (settlement.status !== "inhabited") continue;
    const population = Math.max(100, settlement.population);
    const wealthFactor = clamp(Math.log1p(settlement.economy.wealth) / 14, 0.08, 1.35);
    const populationFactor = clamp(Math.log1p(population) / 10, 0.2, 1.25);
    const specialization = clamp((settlement.occupations.craftspeople + settlement.occupations.scholars) / Math.max(1, population) * 8, 0.1, 1.1);
    const innovationCapacity = 0.00012 + populationFactor * wealthFactor * specialization * 0.15;
    const localFactors = {
      agriculture: 1.16, animalHusbandry: settlement.domesticatedAnimalIds.length ? 1.25 : 0.72,
      metallurgy: Object.keys(settlement.resources).some(id => ["porphyry", "nativeCopper", "ironstone", "bogIron", "greenstoneGold"].includes(id)) ? 1.35 : 0.55,
      stoneworking: settlement.resourceKnowledge.includes("flint") || settlement.resourceKnowledge.includes("obsidian") ? 1.2 : 0.8,
      construction: 1.08, transportation: settlement.tradePartners.length ? 1.22 : 0.72,
      navigation: settlement.geography.coast > 0.5 ? 1.32 : 0.48,
      writing: settlement.population > 12000 && wealthFactor > 0.45 ? 1.38 : 0.62,
      mathematics: settlement.population > 8000 ? 1.22 : 0.75,
      medicine: 1, energy: Object.keys(settlement.resources).some(id => ["coal", "oil", "gas"].includes(id)) ? 1.34 : 0.55,
      military: settlement.polityId ? 1.05 : 0.8, waterManagement: settlement.catchment.waterAccess > 0.4 ? 1.3 : 0.7
    };
    for (const domain of Object.keys(settlement.technology)) {
      const before = settlement.technology[domain];
      const growth = innovationCapacity * (localFactors[domain] || 1) * (1 - before / 108);
      const diffusion = Math.min(0.08, incoming.get(settlement.id + "|" + domain) || 0);
      settlement.technology[domain] = clamp(before + growth + diffusion, 0, 100);
      const after = settlement.technology[domain];
      if (Math.floor(after) > Math.floor(before) && (Math.floor(after) % 5 === 0 || before < 1)) {
        settlement.innovations.push({ year, domain, level: Math.floor(after), origin: "local-research-or-diffusion" });
      }
    }
    settlement.prestige = Math.log1p(settlement.population) * 0.6 + Math.log1p(settlement.economy.wealth) * 0.35 +
      Object.values(settlement.technology).reduce((sum, value) => sum + value, 0) / 100;
    settlement.infrastructure.roads = clamp(settlement.infrastructure.roads +
      (settlement.tradePartners.length ? 0.00018 * settlement.technology.transportation : 0), 0, 1);
    settlement.infrastructure.irrigation = clamp(settlement.infrastructure.irrigation +
      (settlement.catchment.waterAccess > 0.4 ? 0.00012 * settlement.technology.waterManagement : 0), 0, 1);
    if (settlement.population > 18000 && settlement.economy.wealth > 20000 && year % 30 === 0) {
      settlement.institutions = [...new Set([...settlement.institutions, "market", "administration", "craft-guilds"])];
      if (settlement.technology.writing > 16) settlement.institutions.push("recordkeeping");
      if (settlement.technology.medicine > 18) settlement.institutions.push("healing-practice");
    }
  }
}
function updatePolitics(settlements, polities, routes, year, rng, events) {
  const settlementById = new Map(settlements.map(item => [item.id, item]));
  for (const settlement of settlements) {
    if (settlement.status !== "inhabited") continue;
    const neighbours = settlement.tradePartners.map(id => settlementById.get(id)).filter(Boolean);
    for (const neighbour of neighbours) {
      if (settlement.polityId === neighbour.polityId || neighbour.status !== "inhabited") continue;
      const smaller = settlement.population < neighbour.population ? settlement : neighbour;
      const larger = smaller === settlement ? neighbour : settlement;
      const ratio = larger.population / Math.max(1, smaller.population);
      const trade = routes.find(route => (route.fromId === smaller.id && route.toId === larger.id) ||
        (route.toId === smaller.id && route.fromId === larger.id));
      if (ratio < 3.8 || larger.economy.wealth < smaller.economy.wealth * 1.3 || rng() > 0.00035) continue;
      const oldPolity = polities.find(item => item.id === smaller.polityId);
      const newPolity = polities.find(item => item.id === larger.polityId);
      if (!oldPolity || !newPolity || oldPolity.id === newPolity.id) continue;
      smaller.polityId = newPolity.id;
      smaller.politicalHistory.push([year, newPolity.id]);
      smaller.politicalStatus = "incorporated";
      newPolity.memberSettlementIds = [...new Set([...newPolity.memberSettlementIds, smaller.id])];
      newPolity.history.push({ year, type: "incorporation", settlementId: smaller.id, fromPolityId: oldPolity.id });
      oldPolity.memberSettlementIds = oldPolity.memberSettlementIds.filter(id => id !== smaller.id);
      const memberCount = newPolity.memberSettlementIds.length;
      const population = newPolity.memberSettlementIds.reduce((sum, id) => sum + (settlementById.get(id)?.population || 0), 0);
      newPolity.type = memberCount >= 12 && population > 250000 ? "empire" :
        memberCount >= 4 ? "kingdom" : memberCount >= 2 ? "city-state-network" : "local-polity";
      newPolity.power = population;
      if (!oldPolity.memberSettlementIds.length) {
        oldPolity.endedYear = year; oldPolity.successorId = newPolity.id;
      }
      events.push({
        id: makeId("event"), year, type: "political-integration",
        settlementIds: [smaller.id, larger.id], entityIds: [oldPolity.id, newPolity.id],
        summary: "A smaller settlement entered the political sphere of a stronger neighbour.",
        cause: trade?.volume ? "trade-and-power-imbalance" : "regional-power-imbalance"
      });
      break;
    }
  }
}
function recalculateLanguageComposition(settlements, cultures, year = null) {
  const cultureById = new Map(cultures.map(item => [item.id, item]));
  for (const settlement of settlements) {
    const composition = {};
    if (settlement.status !== "inhabited" || settlement.population <= 0) {
      settlement.languageComposition = composition;
      settlement.dominantLanguageId = null;
      if (year !== null && settlement.languageHistory?.at(-1)?.[0] !== year) {
        settlement.languageHistory.push([year, []]);
      }
      continue;
    }
    for (const [cultureId, share] of Object.entries(settlement.populationByCulture || {})) {
      if (share <= 0.001) continue;
      const culture = cultureById.get(cultureId);
      const languageId = settlement.languageByCulture?.[cultureId] || culture?.languageId;
      if (!languageId) continue;
      composition[languageId] = (composition[languageId] || 0) + share;
    }
    const total = Object.values(composition).reduce((sum, value) => sum + value, 0);
    if (total > 0) for (const id of Object.keys(composition)) composition[id] /= total;
    settlement.languageComposition = composition;
    settlement.dominantLanguageId = Object.entries(composition).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    if (year !== null && settlement.languageHistory?.at(-1)?.[0] !== year) {
      settlement.languageHistory.push([year, Object.entries(composition)]);
    }
  }
}
function languagePopulationInSettlement(settlement, languageId) {
  if (settlement.status !== "inhabited") return 0;
  return Math.max(0, settlement.population * (settlement.languageComposition?.[languageId] || 0));
}
function languagePopulationInNomads(nomadicGroups, languageId) {
  return (nomadicGroups || []).reduce((sum, group) =>
    sum + (group.languageId === languageId ? Math.max(0, Number(group.population) || 0) : 0), 0);
}
function languageComponents(language, settlements, routes) {
  const members = settlements.filter(item => (item.languageComposition?.[language.id] || 0) >= 0.04);
  const byId = new Map(members.map(item => [item.id, item]));
  const adjacency = new Map(members.map(item => [item.id, []]));
  for (const route of routes) {
    if (!route.active || route.volume < 35) continue;
    if (!byId.has(route.fromId) || !byId.has(route.toId)) continue;
    adjacency.get(route.fromId).push(route.toId);
    adjacency.get(route.toId).push(route.fromId);
  }
  const visited = new Set(), components = [];
  for (const member of members) {
    if (visited.has(member.id)) continue;
    const stack = [member.id], component = [];
    visited.add(member.id);
    while (stack.length) {
      const id = stack.pop();
      component.push(byId.get(id));
      for (const next of adjacency.get(id) || []) {
        if (visited.has(next)) continue;
        visited.add(next); stack.push(next);
      }
    }
    components.push(component);
  }
  return components.sort((a, b) =>
    b.reduce((sum, item) => languagePopulationInSettlement(item, language.id) + sum, 0) -
    a.reduce((sum, item) => languagePopulationInSettlement(item, language.id) + sum, 0));
}
function addCulturalVocabulary(language, settlements, year, seed) {
  const present = settlements.filter(item => (item.languageComposition?.[language.id] || 0) > 0.04);
  const mean = key => present.reduce((sum, item) =>
    sum + safeNumber(item.technology?.[key], 0) * languagePopulationInSettlement(item, language.id), 0) /
    Math.max(1, present.reduce((sum, item) => sum + languagePopulationInSettlement(item, language.id), 0));
  const concepts = new Set();
  if (mean("agriculture") >= 10) concepts.add("plough");
  if (mean("animalHusbandry") >= 12) concepts.add("herd");
  if (mean("metallurgy") >= 10) concepts.add("metal");
  if (mean("metallurgy") >= 30) concepts.add("iron");
  if (mean("navigation") >= 12) concepts.add("boat");
  if (mean("transportation") >= 22) concepts.add("wheel");
  if (mean("writing") >= 12) concepts.add("script");
  if (mean("writing") >= 22) concepts.add("law");
  if (mean("military") >= 18) concepts.add("army");
  if (present.some(item => item.institutions.includes("market"))) concepts.add("market");
  if (present.some(item => item.institutions.includes("formal-ritual-center"))) concepts.add("temple");
  if (present.some(item => Object.keys(item.resources || {}).some(id => /gold|silver|copper|iron/i.test(id)))) concepts.add("ore");
  for (const concept of concepts) {
    if (!language.lexicon[concept]) {
      const word = addLanguageConcept(language, concept, year, seed, { category: "noun" });
      if (word) language.innovations.push({ year, type: "lexical-innovation", concept, form: word.ipa });
    }
  }
}
function measureLanguageContext(language, settlements, routes, polities, settlementById, nomadicGroups = []) {
  const members = settlements.filter(item => item.status === "inhabited" && (item.languageComposition?.[language.id] || 0) > 0.02);
  const settledPopulation = members.reduce((sum, item) => sum + languagePopulationInSettlement(item, language.id), 0);
  const nomadicPopulation = languagePopulationInNomads(nomadicGroups, language.id);
  const population = settledPopulation + nomadicPopulation;
  let internalLinks = 0, crossLinks = 0, weightedContact = 0;
  for (const route of routes) {
    if (!route.active || route.volume <= 0) continue;
    const a = settlementById.get(route.fromId);
    const b = settlementById.get(route.toId);
    if (!a || !b) continue;
    const aShare = a.languageComposition?.[language.id] || 0;
    const bShare = b.languageComposition?.[language.id] || 0;
    if (aShare > 0.02 && bShare > 0.02) {
      internalLinks++;
      weightedContact += clamp(route.volume / Math.max(100, Math.min(a.population, b.population) * 0.16));
    } else if ((aShare > 0.02 && b.dominantLanguageId && b.dominantLanguageId !== language.id) ||
      (bShare > 0.02 && a.dominantLanguageId && a.dominantLanguageId !== language.id)) {
      crossLinks++;
    }
  }
  const possibleLinks = Math.max(1, members.length - 1);
  const connected = clamp(internalLinks / possibleLinks);
  const contact = clamp((weightedContact / Math.max(1, internalLinks)) * 0.55 + crossLinks / Math.max(1, members.length * 2) * 0.45);
  const urbanity = members.reduce((sum, item) =>
    sum + (item.population > 20000 ? 1 : item.population > 5000 ? 0.5 : 0.12) *
      languagePopulationInSettlement(item, language.id), 0) / Math.max(1, population);
  const polityPopulations = new Map();
  for (const item of members) polityPopulations.set(item.polityId,
    (polityPopulations.get(item.polityId) || 0) + languagePopulationInSettlement(item, language.id));
  const largestPolityPopulation = Math.max(0, ...polityPopulations.values());
  const administrativeReach = clamp(largestPolityPopulation / Math.max(1, population));
  const literacy = members.reduce((sum, item) =>
    sum + safeNumber(item.technology?.writing) * languagePopulationInSettlement(item, language.id), 0) /
    Math.max(1, population) / 100;
  const prestige = members.reduce((sum, item) =>
    sum + Math.max(0, item.prestige || 0) * languagePopulationInSettlement(item, language.id), 0) /
    Math.max(1, settledPopulation);
  const nomadicShare = nomadicPopulation / Math.max(1, population);
  const mobileContact = clamp((nomadicGroups || []).filter(item => item.languageId === language.id)
    .reduce((sum, item) => sum + (Number(item.mobility) || 0), 0) / Math.max(1, (nomadicGroups || []).filter(item => item.languageId === language.id).length));
  return {
    population, isolation: clamp(1 - connected * 0.82 - nomadicShare * mobileContact * 0.18),
    contact: clamp(contact + nomadicShare * mobileContact * 0.15), urbanity: clamp(urbanity),
    administrativeReach, literacy: clamp(literacy),
    prestige: clamp(prestige / 18)
  };
}
const FUNCTIONAL_LANGUAGE_ROLES = ["trade", "administrative", "imperial", "colonial", "scholarly"];
const FUNCTIONAL_ROLE_LABELS = {
  trade: "trade lingua franca",
  administrative: "administrative language",
  imperial: "imperial language",
  colonial: "colonial language",
  scholarly: "scholarly language"
};
function settlementLanguageUse(settlement, languageId) {
  settlement.languageUse ||= {};
  settlement.languageUse[languageId] ||= { trade:0, administrative:0, imperial:0, colonial:0, scholarly:0 };
  const use = settlement.languageUse[languageId];
  for (const role of FUNCTIONAL_LANGUAGE_ROLES) use[role] = clamp(use[role]);
  return use;
}
function languageUseStrength(settlement, languageId) {
  const use = settlement.languageUse?.[languageId] || {};
  return Math.max(0, ...FUNCTIONAL_LANGUAGE_ROLES.map(role => clamp(use[role])));
}
function secondaryLanguagePopulation(settlements, languageId) {
  return settlements.reduce((sum, settlement) => {
    if (settlement.status !== "inhabited") return sum;
    const nativeShare = clamp(settlement.languageComposition?.[languageId] || 0);
    const secondaryUse = languageUseStrength(settlement, languageId) * (1 - nativeShare);
    return sum + Math.max(0, settlement.population) * secondaryUse;
  }, 0);
}
function strongestLanguageAtSettlement(settlement, languages) {
  let best = null;
  for (const language of languages) {
    const native = clamp(settlement.languageComposition?.[language.id] || 0);
    const use = settlement.languageUse?.[language.id] || {};
    const support = native * 0.62 + clamp(use.trade) * 1.12 +
      clamp(use.administrative) * 1.18 + clamp(use.imperial) * 0.98 +
      clamp(use.colonial) * 1.12 + clamp(use.scholarly) * 1.2;
    if (support < 0.035) continue;
    const prestige = clamp(language.prestige);
    const score = support * (0.82 + prestige * 0.34) *
      (0.92 + Math.min(0.18, Math.log1p(Math.max(0, settlement.population)) * 0.012));
    if (!best || score > best.score) best = { language, score, support };
  }
  return best;
}
function updateLanguageFunctionalReach(languages, settlements, routes, polities, year, seed, events) {
  const languageById = new Map(languages.map(language => [language.id, language]));
  const settlementById = new Map(settlements.map(settlement => [settlement.id, settlement]));
  const inhabited = settlements.filter(settlement => settlement.status === "inhabited");
  const worldPopulation = Math.max(1, inhabited.reduce((sum, item) => sum + Math.max(0, item.population), 0));

  // Competence is retained independently of first-language composition. Scholarly use decays
  // especially slowly because texts, schools and specialist terminology survive political change.
  for (const settlement of inhabited) {
    for (const use of Object.values(settlement.languageUse || {})) {
      use.trade = clamp(use.trade * 0.982);
      use.administrative = clamp(use.administrative * 0.974);
      use.imperial = clamp(use.imperial * 0.978);
      use.colonial = clamp(use.colonial * 0.976);
      use.scholarly = clamp(use.scholarly * 0.997);
    }
  }

  // States and empires create administrative demand for their founding or adopted language.
  for (const polity of polities) {
    if (polity.endedYear != null || !polity.languageId || !languageById.has(polity.languageId)) continue;
    const members = (polity.memberSettlementIds || []).map(id => settlementById.get(id))
      .filter(item => item?.status === "inhabited");
    if (!members.length) continue;
    const population = members.reduce((sum, item) => sum + Math.max(0, item.population), 0);
    const adminLevel = members.reduce((sum, item) =>
      sum + clamp((item.technology?.writing || 0) / 100) * Math.max(0, item.population), 0) /
      Math.max(1, population);
    const scale = clamp(
      Math.log1p(members.length) / Math.log1p(18) * 0.42 +
      Math.log1p(population) / Math.log1p(1800000) * 0.34 +
      adminLevel * 0.24
    );
    for (const settlement of members) {
      const use = settlementLanguageUse(settlement, polity.languageId);
      const administrativeTarget = members.length > 1
        ? 0.18 + scale * 0.58
        : settlement.institutions?.includes("administration") ? 0.12 + scale * 0.22 : 0;
      use.administrative = Math.max(use.administrative, clamp(administrativeTarget));
      const isEmpire = members.length >= 12 && population > 250000;
      if (isEmpire) {
        use.imperial = Math.max(use.imperial, clamp(0.22 + scale * 0.68));
        const nativeShare = clamp(settlement.languageComposition?.[polity.languageId] || 0);
        if (nativeShare < 0.68) {
          use.colonial = Math.max(use.colonial, clamp(0.24 + scale * 0.62));
        }
      }
    }
  }

  // Trade languages spread as practical second languages along active exchange links.
  for (const route of routes) {
    if (!route.active || route.volume < 75) continue;
    const a = settlementById.get(route.fromId), b = settlementById.get(route.toId);
    if (!a || !b || a.status !== "inhabited" || b.status !== "inhabited") continue;
    const sourceA = strongestLanguageAtSettlement(a, languages);
    const sourceB = strongestLanguageAtSettlement(b, languages);
    if (!sourceA || !sourceB) continue;
    const contact = clamp(route.volume / Math.max(140, Math.min(a.population, b.population) * 0.075));
    if (sourceA.language.id === sourceB.language.id) {
      const sharedLanguage = sourceA.language;
      const adoption = clamp((0.008 + contact * 0.034 + clamp(sharedLanguage.prestige) * 0.018) *
        clamp(Math.max(sourceA.support, sourceB.support) * 1.15), 0.004, 0.075);
      for (const settlement of [a, b]) {
        const use = settlementLanguageUse(settlement, sharedLanguage.id);
        use.trade = clamp(use.trade + (1 - use.trade) * adoption);
      }
      continue;
    }
    const scoreA = sourceA.score * (0.9 + Math.min(0.2, Math.log1p(a.population) * 0.012));
    const scoreB = sourceB.score * (0.9 + Math.min(0.2, Math.log1p(b.population) * 0.012));
    if (Math.abs(scoreA - scoreB) < 0.035) continue;
    const donorAtA = scoreA > scoreB;
    const donor = donorAtA ? sourceA : sourceB;
    const receiver = donorAtA ? b : a;
    const adoption = clamp((0.008 + contact * 0.034 + clamp(donor.language.prestige) * 0.018) *
      clamp(donor.support * 1.15), 0.004, 0.075);
    const use = settlementLanguageUse(receiver, donor.language.id);
    use.trade = clamp(use.trade + (1 - use.trade) * adoption);
  }

  // Literacy creates schools and scholarly centres. The centre's working language can be
  // local, imperial, or already shared through trade; it is not forced to match native speech.
  for (const settlement of inhabited) {
    if (!settlement.institutions?.includes("scholarly-centre")) continue;
    if (!settlement.scholarlyLanguageId) {
      const candidates = languages.filter(language =>
        language.writingSystem?.status === "written" &&
        ((settlement.languageComposition?.[language.id] || 0) > 0.015 ||
         (settlement.languageUse?.[language.id]?.administrative || 0) > 0.06 ||
         (settlement.languageUse?.[language.id]?.trade || 0) > 0.06)
      ).map(language => {
        const use = settlement.languageUse?.[language.id] || {};
        const native = settlement.languageComposition?.[language.id] || 0;
        return {
          language,
          score: native * 0.62 + clamp(use.administrative) * 0.94 +
            clamp(use.trade) * 0.54 + clamp(use.scholarly) * 0.8 +
            clamp(language.prestige) * 0.16
        };
      }).sort((a, b) => b.score - a.score);
      if (candidates[0]) settlement.scholarlyLanguageId = candidates[0].language.id;
    }
    const language = languageById.get(settlement.scholarlyLanguageId);
    if (!language || language.writingSystem?.status !== "written") continue;
    const use = settlementLanguageUse(settlement, language.id);
    use.scholarly = Math.max(use.scholarly, 0.58);
  }

  // Knowledge moves through the same physical network as goods, but only into literate places.
  for (const route of routes) {
    if (!route.active || route.volume < 65) continue;
    const a = settlementById.get(route.fromId), b = settlementById.get(route.toId);
    if (!a || !b || a.status !== "inhabited" || b.status !== "inhabited") continue;
    const aScholarly = Object.entries(a.languageUse || {}).map(([id, use]) => ({
      id, strength: clamp(use.scholarly) * (0.88 + clamp(languageById.get(id)?.prestige) * 0.24)
    })).sort((x, y) => y.strength - x.strength)[0];
    const bScholarly = Object.entries(b.languageUse || {}).map(([id, use]) => ({
      id, strength: clamp(use.scholarly) * (0.88 + clamp(languageById.get(id)?.prestige) * 0.24)
    })).sort((x, y) => y.strength - x.strength)[0];
    const aCanLearn = a.institutions?.includes("scholarly-centre") || safeNumber(a.technology?.writing) >= 15;
    const bCanLearn = b.institutions?.includes("scholarly-centre") || safeNumber(b.technology?.writing) >= 15;
    if (aScholarly?.strength > (bScholarly?.strength || 0) + 0.04 && bCanLearn) {
      const use = settlementLanguageUse(b, aScholarly.id);
      const contact = clamp(route.volume / Math.max(150, Math.min(a.population, b.population) * 0.09));
      use.scholarly = clamp(use.scholarly + (1 - use.scholarly) * (0.008 + contact * 0.026));
    } else if (bScholarly?.strength > (aScholarly?.strength || 0) + 0.04 && aCanLearn) {
      const use = settlementLanguageUse(a, bScholarly.id);
      const contact = clamp(route.volume / Math.max(150, Math.min(a.population, b.population) * 0.09));
      use.scholarly = clamp(use.scholarly + (1 - use.scholarly) * (0.008 + contact * 0.026));
    }
  }

  // Technical vocabulary grows in languages actually used by schools and literate networks.
  for (const language of languages) {
    const scholarlySettlements = inhabited.filter(settlement =>
      (settlement.languageUse?.[language.id]?.scholarly || 0) > 0.12);
    if (!scholarlySettlements.length) continue;
    const meanTech = key => scholarlySettlements.reduce((sum, item) =>
      sum + safeNumber(item.technology?.[key]) * Math.max(0.05, item.languageUse[language.id].scholarly), 0) /
      scholarlySettlements.reduce((sum, item) =>
        sum + Math.max(0.05, item.languageUse[language.id].scholarly), 0);
    const concepts = new Set();
    if (meanTech("mathematics") >= 12) { concepts.add("number"); concepts.add("measure"); }
    if (meanTech("mathematics") >= 26) { concepts.add("geometry"); concepts.add("proof"); }
    if (meanTech("medicine") >= 14) concepts.add("medicine");
    if (meanTech("writing") >= 28) concepts.add("record");
    for (const concept of concepts) {
      if (language.lexicon?.[concept]) continue;
      const word = addLanguageConcept(language, concept, year, seed, {
        category:"technical-term", semanticTags:["scholarly", "technical"]
      });
      if (word) language.innovations.push({
        year, type:"scholarly-terminology", concept, form:word.ipa,
        summary:"A specialist term entered the language through scholarly practice."
      });
    }
  }

  for (const language of languages) {
    const roleStats = Object.fromEntries(FUNCTIONAL_LANGUAGE_ROLES.map(role => [role, {
      population:0, settlementIds:[]
    }]));
    let secondaryPopulation = 0;
    for (const settlement of inhabited) {
      const nativeShare = clamp(settlement.languageComposition?.[language.id] || 0);
      const use = settlement.languageUse?.[language.id] || {};
      const strongestUse = Math.max(0, ...FUNCTIONAL_LANGUAGE_ROLES.map(role => clamp(use[role])));
      secondaryPopulation += settlement.population * strongestUse * (1 - nativeShare);
      for (const role of FUNCTIONAL_LANGUAGE_ROLES) {
        const strength = clamp(use[role]);
        const isScholarlyCentre = role === "scholarly" &&
          settlement.institutions?.includes("scholarly-centre");
        if (strength < 0.08 || (nativeShare > 0.98 && !isScholarlyCentre)) continue;
        const userShare = role === "scholarly" ? strength : strength * (1 - nativeShare);
        roleStats[role].population += settlement.population * userShare;
        roleStats[role].settlementIds.push(settlement.id);
      }
    }
    language.functionalRoles ||= {};
    language.roleHistory ||= [];
    for (const role of FUNCTIONAL_LANGUAGE_ROLES) {
      const stats = roleStats[role];
      const uniqueSettlements = [...new Set(stats.settlementIds)];
      const state = language.functionalRoles[role] ||= {
        status:"inactive", strength:0, population:0, settlementIds:[],
        formedYear:null, lastActiveYear:null
      };
      const strength = stats.population / worldPopulation;
      const hasEnoughReach = role === "scholarly"
        ? uniqueSettlements.length >= 1 && stats.population >= 80
        : role === "imperial"
          ? uniqueSettlements.length >= 1 && stats.population >= 150
          : role === "colonial"
            ? uniqueSettlements.length >= 1 && stats.population >= 150
            : role === "administrative"
              ? uniqueSettlements.length >= 1 && stats.population >= 300
              : uniqueSettlements.length >= 2 && stats.population >= 180;
      const active = hasEnoughReach && strength >= 0.0005;
      const previousStatus = state.status || "inactive";
      state.strength = strength;
      state.population = Math.round(stats.population);
      state.settlementIds = uniqueSettlements;
      if (active) {
        state.status = "active";
        if (previousStatus !== "active") {
          state.formedYear ??= year;
          const action = previousStatus === "historical" ? "role-revived" : "role-established";
          const summary = language.displayName + " became established as a " + FUNCTIONAL_ROLE_LABELS[role] + ".";
          language.roleHistory.push({
            year, role, type:action, settlementIds:uniqueSettlements,
            population:Math.round(stats.population), summary
          });
          events.push({
            id:makeId("event"), year, type:"language-functional-role",
            settlementIds:uniqueSettlements, entityIds:[language.id],
            summary, details:{ role, population:Math.round(stats.population) }
          });
        }
        state.lastActiveYear = year;
      } else if (previousStatus === "active") {
        state.status = "historical";
        language.roleHistory.push({
          year, role, type:"role-declined", settlementIds:uniqueSettlements,
          population:Math.round(stats.population),
          summary:"The language's role as a " + FUNCTIONAL_ROLE_LABELS[role] + " declined."
        });
      } else if (previousStatus !== "historical") state.status = "inactive";
    }
    language.functionalSettlementIds = [...new Set(FUNCTIONAL_LANGUAGE_ROLES.flatMap(role =>
      roleStats[role].settlementIds))];
    language.secondarySpeakerPopulation = Math.round(secondaryPopulation);
  }

  // Keep point-in-time records so selecting an old date shows second-language use as well
  // as the separate native-language composition.
  for (const settlement of inhabited) {
    const rows = Object.entries(settlement.languageUse || {}).filter(([, use]) =>
      FUNCTIONAL_LANGUAGE_ROLES.some(role => clamp(use[role]) >= 0.025)
    ).map(([id, use]) => [
      id, ...FUNCTIONAL_LANGUAGE_ROLES.map(role => Math.round(clamp(use[role]) * 1000) / 1000)
    ]);
    settlement.languageUseHistory ||= [];
    if (settlement.languageUseHistory.at(-1)?.[0] !== year) {
      settlement.languageUseHistory.push([year, rows]);
    }
  }
}

function perhapsForkIsolatedLanguage(language, languages, settlements, routes, year, seed, events) {
  if (language.generation >= 4 || (language.settlementIds || []).length < 3) return null;
  const components = languageComponents(language, settlements, routes);
  if (components.length < 2) {
    language.isolationGroups = {};
    return null;
  }
  const totalPopulation = components.flat().reduce((sum, settlement) =>
    sum + languagePopulationInSettlement(settlement, language.id), 0);
  const nowPresent = new Set();
  for (const component of components.slice(1)) {
    const population = component.reduce((sum, item) =>
      sum + languagePopulationInSettlement(item, language.id), 0);
    if (population < Math.max(600, totalPopulation * 0.13)) continue;
    const signature = component.map(item => item.id).sort().join("|");
    const stableSignature = component.map(item => Number(item.lon).toFixed(3) + ":" + Number(item.lat).toFixed(3)).sort().join("|");
    nowPresent.add(signature);
    const record = language.isolationGroups[signature] || {
      sinceYear: year, settlementIds: component.map(item => item.id)
    };
    language.isolationGroups[signature] = record;
    if (year - record.sinceYear < 400) continue;
    const child = forkLanguage(language, {
      id: makeId("language"), year, seed: seed + ":" + stableSignature,
      settlementIds: component.map(item => item.id), reason: "long-term geographic and social isolation"
    });
    const nameSpec = nameSpecification("descriptive", ["person", "place"], language.originatingCultureId, null);
    nameSpec.languageId = child.id;
    const anchor = component[0];
    const naming = nameRecord("language", languages.length, nameSpec,
      { parentLanguageId: language.id, worldSeed: seed, year,
        coordinates: { lon: anchor.lon, lat: anchor.lat } }, child);
    child.nameRecord = naming;
    child.displayName = naming.displayName;
    child.provisionalName = naming.provisional;
    languages.push(child);
    for (const settlement of component) {
      for (const [cultureId, assignedLanguage] of Object.entries(settlement.languageByCulture || {})) {
        if (assignedLanguage === language.id) settlement.languageByCulture[cultureId] = child.id;
      }
    }
    const event = {
      id: makeId("event"), year, type: "language-divergence",
      settlementIds: child.settlementIds, entityIds: [language.id, child.id],
      summary: "A regional daughter language separated after centuries of limited contact.",
      details: { parentLanguageId: language.id, childLanguageId: child.id, population: Math.round(population) }
    };
    events.push(event);
    language.isolationGroups = {};
    return child;
  }
  for (const signature of Object.keys(language.isolationGroups || {})) {
    if (!nowPresent.has(signature)) delete language.isolationGroups[signature];
  }
  return null;
}
function applySoundChangeToProperNames(language, namedEntities, changeId, year, seed) {
  let changed = 0;
  for (const entity of namedEntities || []) {
    const record = entity?.nameRecord;
    if (!record || record.languageId !== language.id || !record.ipa) continue;
    const before = record.ipa;
    const form = applySoundChangeToForm(before, changeId, language, seed + ":" + entity.id + ":" + year);
    if (!form?.ipa || form.ipa === before) continue;
    record.history ||= [];
    record.history.push({ year, ipa: before, spelling: record.displayName || entity.displayName || before });
    record.ipa = form.ipa;
    record.generatedName = form.spelling;
    record.romanized = form.romanized || form.spelling;
    record.englishFriendly = form.englishFriendly || form.spelling;
    const previousWritten = record.nativeWritten || null;
    const nextWritten = !previousWritten || language.writingSystem?.orthographicDepth === "phonemic" ||
      record.writtenScriptId !== (language.writingSystem?.id || null)
      ? nativeWrittenForm(language, form.ipa, (record.specification?.semanticConcepts || []).join("-"))
      : previousWritten;
    if (nextWritten !== previousWritten) {
      record.orthographyHistory ||= [];
      record.orthographyHistory.push({ year, from:previousWritten, to:nextWritten, scriptId:language.writingSystem?.id || null });
    }
    record.nativeWritten = nextWritten;
    record.writtenScriptId = language.writingSystem?.id || null;
    record.displayName = form.spelling;
    record.provisional = false;
    if (record.specification) {
      record.specification.status = "realised";
      record.specification.forms ||= [];
      const prior = record.specification.forms.find(item => item.languageId === language.id);
      const next = {
        languageId: language.id, ipa: form.ipa, spelling: form.spelling,
        romanized: form.romanized || form.spelling,
        englishFriendly: form.englishFriendly || form.spelling,
        nativeWritten: record.nativeWritten,
        kind: record.specification.kind, formedYear: year
      };
      if (prior) Object.assign(prior, next);
      else record.specification.forms.push(next);
    }
    if (typeof entity.displayName === "string") entity.displayName = form.spelling;
    const officialVariant = (entity.toponymVariants || []).find(item =>
      item.isOfficial && item.languageId === language.id);
    if (officialVariant) Object.assign(officialVariant, {
      displayName:form.spelling, romanized:form.romanized || form.spelling,
      englishFriendly:form.englishFriendly || form.spelling, ipa:form.ipa,
      nativeWritten:record.nativeWritten, writtenScriptId:record.writtenScriptId || null
    });
    entity.nameHistory ||= [];
    entity.nameHistory.push({ year, languageId: language.id, from: before, to: form.ipa, spelling: form.spelling });
    if (entity.nameFormHistory || entity.foundingYear !== undefined) {
      entity.nameFormHistory ||= [];
      entity.nameFormHistory.push(snapshotSettlementName(entity, year, "regular-sound-change"));
    }
    changed++;
  }
  return changed;
}

function synchronizeProperNameWriting(language, namedEntities, year) {
  if (language?.writingSystem?.status !== "written") return 0;
  let changed = 0;
  for (const entity of namedEntities || []) {
    const record = entity?.nameRecord;
    if (!record || record.languageId !== language.id || !record.ipa) continue;
    if (record.nativeWritten && language.writingSystem.orthographicDepth !== "phonemic" &&
        record.writtenScriptId === language.writingSystem.id) continue;
    const nativeWritten = nativeWrittenForm(language, record.ipa,
      (record.specification?.semanticConcepts || []).join("-"));
    if (!nativeWritten ||
        (nativeWritten === record.nativeWritten && record.writtenScriptId === language.writingSystem.id)) continue;
    record.orthographyHistory ||= [];
    record.orthographyHistory.push({ year, from:record.nativeWritten || null, to:nativeWritten, scriptId:language.writingSystem.id });
    record.nativeWritten = nativeWritten;
    record.writtenScriptId = language.writingSystem.id;
    const officialVariant = (entity.toponymVariants || []).find(item =>
      item.isOfficial && item.languageId === language.id);
    if (officialVariant) {
      officialVariant.nativeWritten = nativeWritten;
      officialVariant.writtenScriptId = language.writingSystem.id;
    }
    record.specification ||= {};
    record.specification.forms ||= [];
    let form = record.specification.forms.find(item => item.languageId === language.id);
    if (!form) {
      form = { languageId:language.id, ipa:record.ipa, romanized:record.romanized || record.displayName,
        spelling:record.romanized || record.displayName, kind:record.specification.kind || "descriptive" };
      record.specification.forms.push(form);
    }
    form.nativeWritten = nativeWritten;
    if (entity.nameFormHistory || entity.foundingYear !== undefined) {
      entity.nameFormHistory ||= [];
      entity.nameFormHistory.push(snapshotSettlementName(entity, year, "script-adoption-or-reform"));
    }
    changed++;
  }
  return changed;
}

function snapshotSettlementName(settlement, year, reason = "historical-form") {
  const record = settlement?.nameRecord || {};
  return {
    year, displayName: record.displayName || settlement.displayName || "Unnamed settlement",
    romanized: record.romanized || record.englishFriendly || record.displayName || settlement.displayName || null,
    englishFriendly: record.englishFriendly || record.romanized || record.displayName || settlement.displayName || null,
    ipa: record.ipa || null, nativeWritten: record.nativeWritten || null,
    writtenScriptId: record.writtenScriptId || null,
    languageId: record.languageId || settlement.nameLanguageId || settlement.languageId || null,
    semanticConcepts: [...(record.specification?.semanticConcepts || settlement.toponymConcepts || [])],
    literalMeaning: record.specification?.literalMeaning || (record.specification?.semanticConcepts || settlement.toponymConcepts || []).join(" + "),
    reason, official: true
  };
}
function addToponymVariant(settlement, form, year, role = "exonym", source = "language-contact") {
  if (!settlement || !form?.displayName) return null;
  settlement.toponymVariants ||= [];
  const same = settlement.toponymVariants.find(item =>
    item.languageId === (form.languageId || null) &&
    String(item.displayName).toLocaleLowerCase() === String(form.displayName).toLocaleLowerCase());
  if (same) {
    same.lastUsedYear = null;
    same.role = role;
    same.romanized = form.romanized || form.displayName;
    same.englishFriendly = form.englishFriendly || form.romanized || form.displayName;
    same.ipa = form.ipa || same.ipa || null;
    same.nativeWritten = form.nativeWritten || same.nativeWritten || null;
    same.writtenScriptId = form.writtenScriptId || same.writtenScriptId || null;
    return same;
  }
  const variant = {
    displayName: form.displayName, romanized: form.romanized || form.displayName,
    englishFriendly: form.englishFriendly || form.romanized || form.displayName,
    ipa: form.ipa || null, nativeWritten: form.nativeWritten || null,
    writtenScriptId: form.writtenScriptId || null,
    languageId: form.languageId || null, firstUsedYear: year, lastUsedYear: null,
    officialUntilYear: null, role, isOfficial: false, source
  };
  settlement.toponymVariants.push(variant);
  return variant;
}
function makeToponymForm(settlement, language, year, seed, reason) {
  if (!language) return null;
  const originalKind = settlement.namingMechanism || settlement.nameRecord?.specification?.kind || "geographic";
  let concepts = [...(settlement.toponymConcepts || settlement.nameRecord?.specification?.semanticConcepts || [])];
  if (["founder","commemorative","personal"].includes(originalKind)) {
    concepts = settlement.geography?.freshwater > 0.68
      ? ["freshwater","riverbank","settlement"]
      : settlement.geography?.coast > 0.65
        ? ["sea","shore","settlement"] : ["high","ground","settlement"];
  }
  if (!concepts.length) concepts = ["community","home"];
  const specification = {
    kind: "descriptive", languageId: language.id,
    cultureId: settlement.dominantCultureId || null, settlementId: settlement.id,
    semanticConcepts: concepts, literalMeaning: concepts.join(" + "), forms: [], namingMechanism: reason
  };
  const generated = generateLanguageName(language, specification, {
    year, worldSeed: seed, coordinates: { lon: settlement.lon, lat: settlement.lat },
    entityType: "settlement", seedKey: settlement.id + ":" + year + ":" + reason
  });
  if (!generated?.ipa || !generated?.romanized) return null;
  return {
    displayName: generated.romanized, romanized: generated.romanized,
    englishFriendly: generated.englishFriendly || generated.romanized,
    ipa: generated.ipa, nativeWritten: generated.nativeWritten || null,
    writtenScriptId: language.writingSystem?.status === "written" ? language.writingSystem.id : null,
    languageId: language.id, specification, kind: reason
  };
}
function installSettlementToponym(settlement, form, year, reason, events, seed, context = {}) {
  if (!settlement || !form?.displayName) return false;
  const previous = snapshotSettlementName(settlement, year, "before-" + reason);
  if (previous.displayName.toLocaleLowerCase() === form.displayName.toLocaleLowerCase() &&
      previous.languageId === (form.languageId || null)) return false;
  settlement.toponymVariants ||= [];
  for (const variant of settlement.toponymVariants) {
    if (!variant.isOfficial) continue;
    variant.isOfficial = false;
    variant.officialUntilYear = year;
    if (variant.displayName === previous.displayName && variant.languageId === previous.languageId) {
      variant.role = "former-official";
    }
  }
  const activeVariant = addToponymVariant(settlement, form, year,
    (settlement.languageComposition?.[form.languageId] || 0) >= 0.5 ? "endonym" : "exonym", reason);
  if (activeVariant) {
    activeVariant.isOfficial = true;
    activeVariant.officialUntilYear = null;
    activeVariant.lastUsedYear = null;
  }
  const nextSpecification = form.specification || {
    kind:"descriptive", languageId:form.languageId,
    semanticConcepts:[...(settlement.toponymConcepts || [])], forms:[]
  };
  settlement.nameRecord = {
    ...settlement.nameRecord,
    displayName:form.displayName, generatedName:form.displayName,
    romanized:form.romanized || form.displayName,
    englishFriendly:form.englishFriendly || form.displayName,
    ipa:form.ipa || null, nativeWritten:form.nativeWritten || null,
    languageId:form.languageId || null,
    writtenScriptId:form.writtenScriptId || null,
    provisional:false, specification:nextSpecification, history:[], orthographyHistory:[]
  };
  settlement.displayName = form.displayName;
  settlement.nameLanguageId = form.languageId || null;
  settlement.nameFormHistory ||= [];
  const currentForm = snapshotSettlementName(settlement, year, reason);
  settlement.nameFormHistory.push({ ...currentForm, fromName:previous.displayName, fromLanguageId:previous.languageId });
  settlement.toponymHistory ||= [];
  const change = {
    year, from:previous.displayName, to:currentForm.displayName,
    fromLanguageId:previous.languageId, languageId:currentForm.languageId,
    reason, polityId:settlement.polityId || null
  };
  settlement.toponymHistory.push(change);
  events.push({
    id:makeId("event"), year, type:"settlement-renamed",
    settlementIds:[settlement.id],
    entityIds:[settlement.id, ...(currentForm.languageId ? [currentForm.languageId] : [])],
    summary:"The settlement's official name changed from " + previous.displayName + " to " + currentForm.displayName + ".",
    details:{ ...change, cause:context.cause || reason, seed }
  });
  return true;
}
function advanceSettlementToponyms(settlements, languages, polities, year, seed, events) {
  const languageById = new Map(languages.map(item => [item.id,item]));
  const polityById = new Map(polities.map(item => [item.id,item]));
  for (const settlement of settlements) {
    if (!settlement || settlement.status !== "inhabited") continue;
    settlement.toponymVariants ||= [];
    settlement.nameFormHistory ||= [snapshotSettlementName(settlement, settlement.foundingYear || CIVILIZATION_START_YEAR,"founding")];
    settlement.toponymHistory ||= [];
    const state = settlement.toponymicState ||= {
      nameLanguageId:settlement.nameRecord?.languageId || settlement.nameLanguageId || settlement.dominantLanguageId,
      dominantLanguageId:settlement.dominantLanguageId,
      dominantLanguageSinceYear:year, lastPolityId:settlement.polityId,
      lastOfficialNameChangeYear:settlement.foundingYear || CIVILIZATION_START_YEAR
    };
    const dominantLanguageId = settlement.dominantLanguageId || null;
    const dominantShare = dominantLanguageId ? (settlement.languageComposition?.[dominantLanguageId] || 0) : 0;
    if (dominantLanguageId !== state.dominantLanguageId) {
      state.dominantLanguageId = dominantLanguageId;
      state.dominantLanguageSinceYear = year;
    }
    const polityChanged = Boolean(settlement.polityId && state.lastPolityId !== settlement.polityId);
    const previousPolityId = state.lastPolityId;
    state.lastPolityId = settlement.polityId || null;
    let targetLanguageId = null, reason = null, cause = null, probability = 0;
    if (polityChanged) {
      const newPolity = polityById.get(settlement.polityId);
      targetLanguageId = newPolity?.languageId || dominantLanguageId;
      const newLanguageShare = targetLanguageId ? (settlement.languageComposition?.[targetLanguageId] || 0) : 0;
      const differentLanguage = Boolean(targetLanguageId && targetLanguageId !== state.nameLanguageId);
      reason = differentLanguage ? "new-administration" : "political-renaming";
      cause = "political-integration";
      probability = differentLanguage
        ? clamp(0.28 + (newPolity?.type === "empire" ? 0.12 : 0) + newLanguageShare * 0.18, 0.12, 0.62)
        : 0.055;
      if (differentLanguage && !settlement.toponymVariants.some(item => item.languageId === targetLanguageId)) {
        const form = makeToponymForm(settlement, languageById.get(targetLanguageId), year, seed, "political-language-form");
        if (form) addToponymVariant(settlement, form, year,
          newLanguageShare >= 0.5 ? "endonym" : "exonym", "new-administration");
      }
    }
    const languageShiftMature = dominantLanguageId && dominantLanguageId !== state.nameLanguageId &&
      dominantShare >= 0.68 && year - (state.dominantLanguageSinceYear ?? year) >= 150;
    if (!reason && languageShiftMature) {
      targetLanguageId = dominantLanguageId;
      reason = "language-shift";
      cause = "long-term-language-change";
      probability = 0.035 + Math.max(0, dominantShare - 0.68) * 0.12;
    }
    if (!reason && dominantLanguageId && dominantShare >= 0.2 &&
        !settlement.toponymVariants.some(item => item.languageId === dominantLanguageId)) {
      const form = makeToponymForm(settlement, languageById.get(dominantLanguageId), year, seed, "local-language-variant");
      if (form) addToponymVariant(settlement, form, year,
        dominantShare >= 0.5 ? "endonym" : "exonym", "language-contact");
    }
    if (!reason || !targetLanguageId || !languageById.has(targetLanguageId)) continue;
    const targetLanguage = languageById.get(targetLanguageId);
    if (!targetLanguage) continue;
    const random = createRandom(seed + ":toponym:" + settlement.id + ":" + year + ":" + reason);
    if (random() >= probability) continue;
    const priorVariant = settlement.toponymVariants.find(item =>
      item.languageId === targetLanguageId && item.role === "former-official");
    let form;
    if (priorVariant && random() < 0.18) {
      form = {
        displayName:priorVariant.displayName, romanized:priorVariant.romanized,
        englishFriendly:priorVariant.englishFriendly, ipa:priorVariant.ipa,
        nativeWritten:priorVariant.nativeWritten, writtenScriptId:priorVariant.writtenScriptId || null,
        languageId:targetLanguageId,
        kind:"historical-restoration"
      };
      reason = "historical-restoration";
    } else {
      form = makeToponymForm(settlement, targetLanguage, year, seed, reason);
    }
    if (installSettlementToponym(settlement, form, year, reason, events, seed,
      { cause, previousPolityId })) {
      state.nameLanguageId = targetLanguageId;
      state.lastOfficialNameChangeYear = year;
    }
  }
}

function advanceCulturalNorms(cultures, settlements, polities, year, seed, events) {
  const polityById = new Map(polities.map(item => [item.id, item]));
  for (const culture of cultures) {
    const members = settlements.filter(item =>
      item.status === "inhabited" && (item.populationByCulture?.[culture.id] || 0) > 0.002);
    if (!members.length) continue;
    const average = key => members.reduce((sum, item) => {
      const weight = Math.max(0, item.population * (item.populationByCulture?.[culture.id] || 0));
      return sum + safeNumber(item.technology?.[key]) * weight;
    }, 0);
    const culturePopulation = members.reduce((sum, item) =>
      sum + Math.max(0, item.population * (item.populationByCulture?.[culture.id] || 0)), 0);
    if (culturePopulation < 1) continue;
    const meanTech = key => average(key) / culturePopulation;
    const urbanity = members.reduce((sum, item) => {
      const weight = Math.max(0, item.population * (item.populationByCulture?.[culture.id] || 0));
      return sum + (item.population > 100000 ? 1 : item.population > 20000 ? 0.78 :
        item.population > 5000 ? 0.48 : 0.16) * weight;
    }, 0) / culturePopulation;
    const tradeExposure = members.reduce((sum, item) => {
      const routes = item.tradePartners?.length || 0;
      const volume = safeNumber(item.economy?.tradeVolume);
      const weight = Math.max(0, item.population * (item.populationByCulture?.[culture.id] || 0));
      return sum + clamp(routes / 5 * 0.55 + volume / Math.max(1000, item.population * 0.35) * 0.45) * weight;
    }, 0) / culturePopulation;
    const polityHierarchy = members.reduce((sum, item) => {
      const polity = polityById.get(item.polityId);
      const score = polity?.type === "empire" ? 0.98 :
        polity?.type === "kingdom" ? 0.82 :
        polity?.type === "city-state-network" ? 0.61 :
        polity?.type === "local-polity" ? 0.26 : 0.42;
      const weight = Math.max(0, item.population * (item.populationByCulture?.[culture.id] || 0));
      return sum + score * weight;
    }, 0) / culturePopulation;
    const administration = members.reduce((sum, item) => {
      const technology = clamp(safeNumber(item.technology?.writing) / 100) * 0.36 +
        clamp(safeNumber(item.technology?.military) / 100) * 0.15 +
        (item.institutions?.includes("administration") ? 0.24 : 0) +
        (item.institutions?.includes("recordkeeping") ? 0.15 : 0) +
        (item.institutions?.includes("craft-guilds") ? 0.10 : 0);
      const weight = Math.max(0, item.population * (item.populationByCulture?.[culture.id] || 0));
      return sum + clamp(technology) * weight;
    }, 0) / culturePopulation;
    const ritual = members.reduce((sum, item) => {
      const value = item.institutions?.includes("formal-ritual-center") ? 1 :
        item.religiousTraditionIds?.length ? 0.35 : 0;
      const weight = Math.max(0, item.population * (item.populationByCulture?.[culture.id] || 0));
      return sum + value * weight;
    }, 0) / culturePopulation;
    const localGovernance = members.reduce((sum, item) => {
      const polity = polityById.get(item.polityId);
      const value = polity?.authority?.includes("communal") || polity?.authority?.includes("council") ? 1 :
        polity?.type === "local-polity" ? 0.62 : 0.16;
      const weight = Math.max(0, item.population * (item.populationByCulture?.[culture.id] || 0));
      return sum + value * weight;
    }, 0) / culturePopulation;
    const isolation = 1 - tradeExposure;
    const current = culture.culturalNorms || (culture.culturalNorms = createCulturalNorms(seed + culture.id));
    const targets = {
      hierarchy:clamp(0.12 + polityHierarchy * 0.48 + administration * 0.26 + meanTech("military") / 100 * 0.14),
      socialStratification:clamp(0.10 + polityHierarchy * 0.34 + administration * 0.24 +
        meanTech("military") / 100 * 0.16 + current.hierarchy * 0.16),
      honor:clamp(0.16 + current.hierarchy * 0.32 + meanTech("military") / 100 * 0.22 +
        current.ancestorReverence * 0.14 + current.faceSensitivity * 0.16),
      egalitarianism:clamp(0.72 - polityHierarchy * 0.42 -
        current.socialStratification * 0.18 + localGovernance * 0.24),
      collectivism:clamp(0.20 + current.kinshipOrientation * 0.34 +
        current.ancestorReverence * 0.18 + (1 - current.socialPrivacy) * 0.12),
      kinshipOrientation:clamp(0.22 + (1 - urbanity) * 0.24 + current.collectivism * 0.28 +
        current.ancestorReverence * 0.12),
      faceSensitivity:clamp(0.12 + urbanity * 0.22 + tradeExposure * 0.18 +
        current.hierarchy * 0.18 + current.formality * 0.12 + current.honor * 0.10),
      hospitality:clamp(0.18 + tradeExposure * 0.42 + (1 - isolation) * 0.16 +
        current.collectivism * 0.12 + current.hospitality * 0.12),
      ancestorReverence:clamp(0.72 * current.ancestorReverence + 0.16 * ritual + 0.12 * current.collectivism),
      tabooSensitivity:clamp(0.22 + current.ancestorReverence * 0.22 + current.socialPrivacy * 0.22 +
        current.honor * 0.16 + ritual * 0.10 + current.tabooSensitivity * 0.08),
      socialPrivacy:clamp(0.20 + current.tabooSensitivity * 0.24 +
        current.kinshipOrientation * 0.12 + current.socialPrivacy * 0.64),
      personalNamePrivacy:clamp(0.10 + current.tabooSensitivity * 0.27 +
        current.ancestorReverence * 0.17 + current.honor * 0.15 +
        current.faceSensitivity * 0.12 + current.personalNamePrivacy * 0.19),
      lineageNamePrivacy:clamp(0.10 + current.tabooSensitivity * 0.22 +
        current.kinshipOrientation * 0.20 + current.socialPrivacy * 0.20 +
        (1 - administration) * 0.10 + current.lineageNamePrivacy * 0.18),
      ancestorNameAvoidance:clamp(0.10 + current.ancestorReverence * 0.46 +
        current.tabooSensitivity * 0.22 + current.ancestorNameAvoidance * 0.22),
      directness:clamp(0.14 + (1 - current.faceSensitivity) * 0.56 +
        isolation * 0.12 + current.directness * 0.18),
      formality:clamp(0.10 + current.hierarchy * 0.20 + administration * 0.24 +
        meanTech("writing") / 100 * 0.16 + current.faceSensitivity * 0.18 +
        current.formality * 0.12)
    };
    const random = createRandom(seed + ":" + culture.id + ":" + year + ":norm-drift");
    for (const [key, target] of Object.entries(targets)) {
      const drift = key === "personalNamePrivacy" || key === "lineageNamePrivacy" ||
        key === "ancestorNameAvoidance" ? 0.009 : 0.018;
      current[key] = clamp(current[key] + (target - current[key]) * drift +
        (random() - 0.5) * 0.0022);
    }
    const before = culture.linguisticConventions || {};
    const after = deriveLinguisticConventions(current);
    const changed = Object.keys(after).filter(key => after[key] !== before[key]);
    culture.linguisticConventions = after;
    if (changed.length) {
      const summary = culture.displayName + " changed its conventions for address, politeness or public names.";
      culture.history ||= [];
      culture.history.push({
        year, type:"linguistic-etiquette-change", changed,
        summary, conventions:{ ...after }
      });
      events.push({
        id:makeId("event"), year, type:"linguistic-etiquette-change",
        settlementIds:members.map(item => item.id), entityIds:[culture.id, culture.languageId],
        summary, details:{ changed, conventions:{ ...after } }
      });
    }
    culture.normHistory ||= [];
    if (culture.normHistory.at(-1)?.[0] !== year) {
      culture.normHistory.push([year, culturalNormSnapshot(culture)]);
    }
  }
}
function enrichLanguageWithCulturalVocabulary(culture, language, year, seed) {
  if (!culture?.culturalNorms || !language) return 0;
  const n = culture.culturalNorms, c = culture.linguisticConventions || {};
  const concepts = new Set();
  if (n.honor > 0.38 || n.hierarchy > 0.52) {
    concepts.add("respect"); concepts.add("honor");
  }
  if (n.honor > 0.72) { concepts.add("oath"); concepts.add("shame"); }
  if (c.honorificTiers >= 2) concepts.add("elder");
  if (Math.max(n.hierarchy, n.socialStratification) > 0.72) {
    concepts.add("rank"); concepts.add("chief"); concepts.add("title");
    concepts.add("servant");
  }
  if (n.egalitarianism > 0.72) { concepts.add("equal"); concepts.add("peer"); }
  if (n.kinshipOrientation > 0.62) { concepts.add("kin"); concepts.add("family"); }
  if (n.hospitality > 0.64) { concepts.add("guest"); concepts.add("welcome"); concepts.add("gift"); }
  if (n.personalNamePrivacy > 0.62 || n.lineageNamePrivacy > 0.62) {
    concepts.add("name"); concepts.add("secret");
  }
  if (n.ancestorNameAvoidance > 0.66) { concepts.add("ancestor"); concepts.add("remember"); }
  if (n.faceSensitivity > 0.64) { concepts.add("please"); concepts.add("pardon"); concepts.add("apology"); }
  if (n.tabooSensitivity > 0.68) { concepts.add("taboo"); concepts.add("forbidden"); concepts.add("avoid"); }
  let added = 0;
  for (const concept of concepts) {
    if (language.lexicon?.[concept]) continue;
    const word = addLanguageConcept(language, concept, year, seed, {
      category:"social-and-pragmatic-vocabulary",
      semanticTags:["culture", "social-relations", "pragmatics"]
    });
    if (word) {
      added++;
      language.innovations.push({
        year, type:"cultural-vocabulary", concept, form:word.ipa,
        cultureId:culture.id,
        summary:"The language developed a socially important term associated with " + concept + "."
      });
    }
  }
  return added;
}
function advanceLanguageSystems(languages, cultures, settlements, routes, polities, nomadicGroups, namedEntities, year, seed, events) {
  recalculateLanguageComposition(settlements, cultures);
  advanceCulturalNorms(cultures, settlements, polities, year, seed, events);
  const languageById = new Map(languages.map(item => [item.id, item]));
  const settlementById = new Map(settlements.map(item => [item.id, item]));
  for (const culture of cultures) {
    const cultureLanguageIds = new Set([culture.languageId].filter(Boolean));
    for (const settlement of settlements) {
      if ((settlement.populationByCulture?.[culture.id] || 0) <= 0.002) continue;
      const languageId = settlement.languageByCulture?.[culture.id];
      if (languageId) cultureLanguageIds.add(languageId);
    }
    for (const languageId of cultureLanguageIds) {
      const language = languageById.get(languageId);
      if (language) enrichLanguageWithCulturalVocabulary(culture, language, year, seed + ":" + culture.id);
    }
  }
  // A literate trade partner can transmit a script without transmitting its language.
  for (const route of routes) {
    if (!route.active || route.volume < 180) continue;
    const a = settlementById.get(route.fromId), b = settlementById.get(route.toId);
    if (!a || !b) continue;
    const languageA = languageById.get(a.dominantLanguageId);
    const languageB = languageById.get(b.dominantLanguageId);
    if (!languageA || !languageB || languageA.id === languageB.id) continue;
    const contactStrength = clamp(route.volume / Math.max(100, Math.min(a.population, b.population) * 0.1));
    const donor = languageA.writingSystem?.status === "written" ? languageA :
      languageB.writingSystem?.status === "written" ? languageB : null;
    const receiver = donor?.id === languageA.id ? languageB : languageA;
    if (donor && receiver.writingSystem?.status !== "written") {
      const adopted = maybeAdoptWritingSystem(receiver, donor, year, seed + ":" + route.id, contactStrength);
      if (adopted) events.push({
        id: makeId("event"), year, type:"script-adoption",
        settlementIds:[a.id,b.id], entityIds:[donor.id,receiver.id],
        summary:"A neighboring language's writing system was adopted and adapted through contact.",
        details:{ donorLanguageId:donor.id, receiverLanguageId:receiver.id, scriptType:adopted.type }
      });
    }
  }
  for (const language of [...languages]) {
    const context = measureLanguageContext(language, settlements, routes, polities, settlementById, nomadicGroups);
    language.settlementIds = settlements.filter(item =>
      (item.languageComposition?.[language.id] || 0) > 0.02).map(item => item.id);
    const nativePopulation = context.population;
    const functionalPopulation = secondaryLanguagePopulation(settlements, language.id);
    if (!language.settlementIds.length && nativePopulation < 1 && functionalPopulation < 1) {
      if (language.status !== "dormant" && language.status !== "extinct") {
        language.status = "dormant";
        language.dormantSinceYear = year;
        language.history.push({
          year, type: "language-decline",
          summary: "The language lost its last recorded community of speakers."
        });
      } else if (language.status === "dormant" && year - (language.dormantSinceYear ?? year) >= 300) {
        language.status = "extinct";
        language.extinctYear = year;
        language.history.push({
          year, type: "language-extinction",
          summary: "No living speaker community remained for several centuries."
        });
      }
      continue;
    }
    if (nativePopulation < 1 && functionalPopulation > 0) {
      language.status = "classical";
      language.classicalSinceYear ??= year;
      context.population = functionalPopulation;
      context.isolation = Math.min(context.isolation, 0.12);
      context.contact = Math.max(context.contact, 0.32);
      context.literacy = Math.max(context.literacy, 0.72);
      context.administrativeReach = Math.max(context.administrativeReach, 0.38);
      context.prestige = Math.max(context.prestige, 0.45);
    } else if (nativePopulation > 0 && language.status === "classical") {
      language.status = "living";
    }
    addCulturalVocabulary(language, settlements, year, seed);
    const changes = evolveLanguage(language, year, context, seed + ":" + (language.seedKey || language.id));
    for (const change of changes) {
      if (["sound-change","grammaticalisation","grammar-change","writing-system-emergence"].includes(change.type)) {
        const namesChanged = change.type === "sound-change"
          ? applySoundChangeToProperNames(language, namedEntities, change.changeId, year, seed)
          : 0;
        const summary = change.type === "sound-change"
          ? "A regular sound change spread through the language and its place and personal names."
          : change.type === "writing-system-emergence"
            ? "The language developed a writing system."
            : change.type === "grammar-change"
              ? "A grammatical construction or phrase-order convention changed."
              : "A frequently used expression developed a grammatical function.";
        events.push({
          id: makeId("event"), year, type: "linguistic-change",
          settlementIds: [...language.settlementIds], entityIds: [language.id],
          summary, details: { ...change, namesChanged }
        });
      }
    }
  }
  // Loanwords move along actual exchange links rather than appearing uniformly.
  for (const route of routes) {
    if (!route.active || route.volume < 90) continue;
    const a = settlementById.get(route.fromId);
    const b = settlementById.get(route.toId);
    if (!a || !b) continue;
    const languageA = languageById.get(a.dominantLanguageId);
    const languageB = languageById.get(b.dominantLanguageId);
    if (!languageA || !languageB || languageA.id === languageB.id) continue;
    const donor = languageA.prestige >= languageB.prestige ? languageA : languageB;
    const receiver = donor.id === languageA.id ? languageB : languageA;
    const donorWords = Object.values(donor.lexicon || {}).filter(word =>
      !receiver.lexicon[word.concept] && word.source !== "starter" && word.createdYear > donor.formedYear
    );
    if (!donorWords.length) continue;
    const strength = clamp(route.volume / Math.max(100, Math.min(a.population, b.population) * 0.12));
    const random = createRandom(seed + ":loan:" + route.id + ":" + year);
    if (random() > strength * 0.18) continue;
    const borrowed = borrowLexicalItem(receiver, donor,
      donorWords[Math.floor(random() * donorWords.length)].concept, year, strength);
    if (borrowed) events.push({
      id: makeId("event"), year, type: "language-borrowing",
      settlementIds: [a.id, b.id], entityIds: [donor.id, receiver.id],
      summary: "Trade contact introduced a word from a neighbouring language.",
      details: { concept: borrowed.concept, donorLanguageId: donor.id, receiverLanguageId: receiver.id }
    });
  }
  for (const language of [...languages]) {
    perhapsForkIsolatedLanguage(language, languages, settlements, routes, year, seed, events);
  }
  // When a script is invented or borrowed, it is also used to write existing place and personal names.
  for (const language of languages) synchronizeProperNameWriting(language, namedEntities, year);
  recalculateLanguageComposition(settlements, cultures, year);
  advanceSettlementToponyms(settlements, languages, polities, year, seed, events);
  updateLanguageFunctionalReach(languages, settlements, routes, polities, year, seed, events);
  for (const language of languages) {
    language.settlementIds = settlements.filter(item =>
      (item.languageComposition?.[language.id] || 0) > 0.02).map(item => item.id);
    language.speakerPopulation = settlements.reduce((sum, item) =>
      sum + languagePopulationInSettlement(item, language.id), 0) +
      languagePopulationInNomads(nomadicGroups, language.id);
    if (language.speakerPopulation > 0 && language.status === "classical") language.status = "living";
    else if (!language.speakerPopulation && language.secondarySpeakerPopulation > 0) language.status = "classical";
    else if (!language.speakerPopulation && language.status === "living") language.status = "dormant";
    else if (language.speakerPopulation > 0 && language.status === "dormant") language.status = "living";
    if ((year - (language.formedYear || CIVILIZATION_START_YEAR)) % 100 === 0) {
      language.snapshots ||= [];
      if (language.snapshots.at(-1)?.year !== year) language.snapshots.push(makeLanguageSnapshot(language, year));
    }
  }
}

function updateReligionAndInstitutions(settlements, religions, routes, year, rng) {
  const byId = new Map(settlements.map(item => [item.id, item]));
  for (const settlement of settlements) {
    if (settlement.status !== "inhabited") continue;
    if (settlement.population > 3500 && settlement.economy.wealth > 9000 &&
        safeNumber(settlement.technology?.writing) >= 18 &&
        safeNumber(settlement.technology?.mathematics) >= 12 &&
        safeNumber(settlement.technology?.medicine) >= 10 &&
        !settlement.institutions.includes("scholarly-centre") && rng() < 0.0018) {
      settlement.institutions.push("scholarly-centre");
      settlement.scholarlyInstitutionYear = year;
    }
    if (settlement.population > 9000 && settlement.institutions.includes("administration") &&
        !settlement.institutions.includes("formal-ritual-center") && rng() < 0.0008) {
      settlement.institutions.push("formal-ritual-center");
      const religion = religions.find(item => item.id === settlement.dominantReligionId);
      if (religion) {
        religion.institutions.push({ id: makeId("institution"), type: "temple-or-sacred-center", settlementId: settlement.id, foundedYear: year });
        religion.history.push({ year, type: "institution-founded", settlementId: settlement.id });
      }
    }
  }
  for (const route of routes) {
    if (!route.active || route.volume < 100) continue;
    const a = byId.get(route.fromId), b = byId.get(route.toId);
    if (!a || !b) continue;
    if (a.dominantReligionId && b.dominantReligionId !== a.dominantReligionId && rng() < 0.000015) {
      const target = religions.find(item => item.id === a.dominantReligionId);
      if (target && !target.settlementIds.includes(b.id)) {
        target.settlementIds.push(b.id);
        b.religiousTraditionIds.push(target.id);
        target.history.push({ year, type: "tradition-spread", settlementId: b.id, sourceSettlementId: a.id });
        b.religiousHistory.push([year, [...b.religiousTraditionIds]]);
      }
    }
  }
}
function applyMigration(settlements, routes, settlementById, year, rng, events) {
  for (const settlement of settlements) {
    if (settlement.status !== "inhabited" || settlement.migrationPressure < 0.03) continue;
    const nearest = settlement.tradePartners.map(id => settlementById.get(id)).filter(item => item && item.status === "inhabited")
      .sort((a, b) => greatCircleKm(settlement, a) - greatCircleKm(settlement, b))[0];
    if (!nearest) continue;
    const amount = Math.min(settlement.population * 0.0015, settlement.population * settlement.migrationPressure * 0.018);
    if (amount < 1) continue;
    let remaining = amount;
    for (const cohort of settlement.cohorts) {
      if (remaining <= 0) break;
      const moved = Math.min(cohort.count * 0.02, remaining);
      if (moved <= 0) continue;
      const bands = cohort.ageBands, fraction = moved / Math.max(1, cohort.count);
      const split = { child: bands.child * fraction, adult: bands.adult * fraction, elder: bands.elder * fraction };
      bands.child -= split.child; bands.adult -= split.adult; bands.elder -= split.elder;
      cohort.count -= moved;
      const receiver = nearest.cohorts.find(item => item.speciesId === cohort.speciesId && item.cultureId === cohort.cultureId);
      if (receiver) {
        receiver.ageBands.child += split.child; receiver.ageBands.adult += split.adult; receiver.ageBands.elder += split.elder;
        receiver.count += moved;
      } else {
        nearest.cohorts.push({ ...cohort, id: makeId("cohort"), count: moved, ageBands: split });
      }
      const share = moved / Math.max(1, nearest.population + moved);
      nearest.populationByCulture[cohort.cultureId] =
        (nearest.populationByCulture[cohort.cultureId] || 0) * (1 - share) + share;
      remaining -= moved;
    }
    normalizeSettlementCohorts(settlement); normalizeSettlementCohorts(nearest);
    settlement._annual.migration -= amount;
    nearest._annual.migration += amount;
    if (year % 25 === 0) events.push({
      id: makeId("event"), year, type: "migration",
      settlementIds: [settlement.id, nearest.id], entityIds: [],
      summary: "Food stress and local opportunity encouraged movement between settlements.",
      cause: "food-security-and-network-access"
    });
  }
}
function buildNomadicGroups(populationState, intelligentSpecies, settlements, cultures) {
  const groups = [];
  for (const species of intelligentSpecies) {
    for (const population of species.populations || []) {
      const culture = cultures.find(item => item.originPopulationId === population.id);
      if (!culture) continue;
      const total = Math.max(0, safeNumber(population.population, 0));
      const settledShare = settlements.filter(settlement => settlement.cohorts.some(cohort =>
        cohort.speciesId === species.id && cohort.sourcePopulationId === population.id
      )).reduce((sum, settlement) => sum + settlement.cohorts.filter(cohort =>
        cohort.speciesId === species.id && cohort.sourcePopulationId === population.id
      ).reduce((n, cohort) => n + cohort.count, 0), 0);
      const nomadicCount = Math.max(0, Math.round(total - settledShare));
      if (nomadicCount < 100) continue;
      const nomadicNameSpec = nameSpecification("descriptive",
        [species.localName || species.name || "people", "mobile", "population"], culture.id, null);
      nomadicNameSpec.languageId = culture.languageId || null;
      const nomadicNaming = nameRecord("nomadic", groups.length, nomadicNameSpec,
        { speciesId: species.id, populationId: population.id, kind: "nomadic-group", languageId: culture.languageId }, culture.languageRecord);
      const associatedSettlementIds = settlements.filter(settlement =>
        populationState.containsPopulation(species.id, population.id, settlement.lon, settlement.lat))
        .sort((a, b) => greatCircleKm(a, population.centroid) - greatCircleKm(b, population.centroid))
        .slice(0, 8).map(item => item.id);
      groups.push({
        id: makeId("nomadic"), type: "nomadic-population",
        displayName: nomadicNaming.displayName, nameRecord: nomadicNaming,
        speciesId: species.id, sourcePopulationId: population.id,
        cultureId: culture.id, languageId: culture.languageId,
        centroid: { ...population.centroid }, occupiedCellCount: population.cellCount,
        population: nomadicCount, populationHistory: [nomadicCount],
        subsistence: ["foraging", "hunting", "pastoralism"],
        associatedSettlementIds, mobility: 0.25, history: []
      });
      culture.nomadicGroupIds.push(groups[groups.length - 1].id);
    }
  }
  return groups;
}
function makeHistoryEvent(year, type, settlements, summary, details = {}) {
  return {
    id: makeId("event"), year, type,
    settlementIds: settlements.map(item => item.id),
    entityIds: details.entityIds || [],
    summary, details
  };
}
function summarizeAnnual(settlement, year) {
  const annual = settlement._annual || {};
  settlement.populationHistory.push(Math.round(settlement.population));
  settlement.annualHistory.push([
    year,
    Math.round(settlement.population),
    Math.round(settlement.food.production),
    Math.round(settlement.food.demand),
    Math.round(settlement.food.stores),
    Math.round(settlement.economy.wealth),
    Math.round(Object.values(settlement.technology).reduce((a, b) => a + b, 0) / Math.max(1, Object.keys(settlement.technology).length) * 10) / 10,
    Math.round(settlement.economy.tradeVolume),
    annual.births || 0, annual.deaths || 0, Math.round(annual.migration || 0)
  ]);
  if (year % 25 === 0) settlement.technologyHistory.push([
    year, ...Object.values(settlement.technology).map(value => Math.round(value * 10) / 10)
  ]);
  delete settlement._annual;
}
function finalizeCivilization(data) {
  const settledPopulation = data.settlements.filter(item => item.status === "inhabited")
    .reduce((sum, item) => sum + item.population, 0);
  const nomadicPopulation = (data.nomadicGroups || []).reduce((sum, item) =>
    sum + Math.max(0, Number(item.population) || 0), 0);
  const totalPopulation = settledPopulation + nomadicPopulation;
  data.summary = {
    settlements: data.settlements.length,
    inhabitedSettlements: data.settlements.filter(item => item.status === "inhabited").length,
    abandonedSettlements: data.settlements.filter(item => item.status === "abandoned").length,
    nomadicGroups: data.nomadicGroups.length,
    population: Math.round(totalPopulation),
    cultures: data.cultures.length,
    politicalEntities: data.polities.filter(item => !item.endedYear).length,
    religiousTraditions: data.religions.length,
    languages: data.languages?.length || 0,
    languageFamilies: new Set((data.languages || []).map(item => item.familyId)).size,
    tradeRoutes: data.tradeRoutes.filter(item => item.active).length,
    innovations: data.settlements.reduce((sum, item) => sum + item.innovations.length, 0),
    historicalFigures: data.people?.length || 0,
    yearStart: CIVILIZATION_START_YEAR, yearEnd: CIVILIZATION_END_YEAR
  };
  data.generatedAt = new Date().toISOString();
  return data;
}

function sampleArraySignature(array) {
  if (!array || !Number.isFinite(array.length)) return null;
  const length = array.length;
  if (!length) return [0, 0, 0];
  let sum = 0, weighted = 0;
  const samples = Math.min(96, length);
  for (let index = 0; index < samples; index++) {
    const offset = Math.min(length - 1, Math.floor(index * (length - 1) / Math.max(1, samples - 1)));
    const value = safeNumber(array[offset], 0);
    sum += value;
    weighted += value * (index + 1);
  }
  return [length, Math.round(sum * 1000), Math.round(weighted * 1000)];
}
export function civilizationInputFingerprint({ planet, orogenResult, biosphere, resourceData }) {
  const farming = orogenResult?.finished?.raster?.farming || {};
  const deposits = orogenResult?.finished?.raster?.geology?.deposits || {};
  const climate = orogenResult?.finished?.climate?.raster || {};
  const simulation = getActiveEvolutionSimulation(biosphere);
  const currentSnapshot = simulation?.snapshots?.reduce((best, item) =>
    Math.abs(Number(item.ageMyr)) < Math.abs(Number(best.ageMyr)) ? item : best,
  simulation.snapshots[0]) || null;
  const species = (biosphere?.species || []).map(item => ({
    id: item.id, taxonomicGroup: item.taxonomicGroup,
    civilizationBuilder: item.civilizationBuilder === true,
    domestication: item.domestication || {},
    name: item.name || null, localName: item.localName || null,
    evolutionaryId: item.evolutionaryId || null, scientificName: item.scientificName || null,
    description: item.description || null, bodyPlanId: item.bodyPlanId || null,
    bodyPlan: item.bodyPlan || null, ecologicalRole: item.ecologicalRole || null,
    designConstraints: item.designConstraints || null,
    locomotion: item.locomotion || null, diet: item.diet || null, habitat: item.habitat || null,
    environmentalPreferences: item.environmentalPreferences || {},
    evolutionaryTraits: item.evolutionaryTraits || {},
    evolutionaryTraitVariation: item.evolutionaryTraitVariation || {},
    parentSpeciesIds: item.parentSpeciesIds || [], ancestryMode: item.ancestryMode || "observed",
    originAgeMyr: item.originAgeMyr ?? null
  }));
  const simulationSnapshot = currentSnapshot ? {
    ageMyr: currentSnapshot.ageMyr,
    lineages: (currentSnapshot.lineages || []).map(item => ({
      lineageId: item.lineageId, speciesId: item.speciesId,
      population: item.population, occupiedCells: item.occupiedCells,
      encoding: item.cellPopulation?.encoding || "u16-dense",
      scale: item.cellPopulation?.scale ?? null,
      indices: sampleArraySignature(item.cellPopulation?.indices),
      values: sampleArraySignature(item.cellPopulation?.values)
    })).sort((a, b) => String(a.lineageId).localeCompare(String(b.lineageId)))
  } : null;
  const namingBuilder = globalThis.PhoneticBuilder || globalThis.PhonologyBuilder || null;
  const source = {
    modelVersion: CIVILIZATION_SCHEMA_VERSION,
    namingBuilder: namingBuilder ? String(namingBuilder.version || namingBuilder.apiVersion || "available") : "unavailable",
    languageMakerVersion: LANGUAGE_SCHEMA_VERSION,
    biosphereHistoryStale: biosphere?.evolutionaryHistoryStale === true,
    evolutionarySimulation: simulation ? {
      id: simulation.id, modelVersion: simulation.modelVersion,
      createdAt: simulation.createdAt || null, cellCount: simulation.cellCount,
      meshFingerprint: simulation.meshFingerprint || null,
      snapshot: simulationSnapshot
    } : null,
    planet: {
      id: planet?.id, massEarths: planet?.massEarths, radiusKm: planet?.radiusKm,
      gravityMS2: planet?.gravityMS2, axialTiltDeg: planet?.axialTiltDeg,
      rotationPeriodHours: planet?.rotationPeriodHours, surfacePressureBar: planet?.surfacePressureBar
    },
    worldSeed: orogenResult?.world?.seed || null,
    farming: {
      w: farming.w, h: farming.h,
      soil: sampleArraySignature(farming.soil), rain: sampleArraySignature(farming.rain),
      warm: sampleArraySignature(farming.warm), flood: sampleArraySignature(farming.flood),
      slope: sampleArraySignature(farming.slope), wetland: sampleArraySignature(farming.wetland),
      pasture: sampleArraySignature(farming.pasture)
    },
    deposits: {
      w: deposits.w, h: deposits.h, step: deposits.step,
      cells: sampleArraySignature(deposits.cells), data: sampleArraySignature(deposits.data)
    },
    climate: {
      w: climate.w, h: climate.h,
      koppen: sampleArraySignature(climate.koppen),
      aridity: sampleArraySignature(climate.aridity)
    },
    species, customResources: resourceData?.definitions || [],
    magicalResources: resourceData?.magical || null
  };
  return hashString(JSON.stringify(source)).toString(16).padStart(8, "0");
}
export async function generateCivilization({
  world, planet, orogenResult, historyData, biosphere, resourceData,
  onProgress = null, maximumSettlements = 28
}) {
  if (!world?.id || !planet?.id) throw new Error("A saved world and developed planet are required.");
  if (!orogenResult?.finished?.raster || !biosphere?.species?.length) {
    throw new Error("Civilization needs the finished planet surface and the saved Biosphere.");
  }
  const populationState = createCurrentPopulationState(biosphere, historyData?.mesh, 0);
  const intelligentSpecies = populationState.species.filter(item =>
    item.civilizationBuilder === true && item.populations.length > 0
  );
  if (!intelligentSpecies.length) {
    throw new Error("The selected Biosphere reconstruction has no living intellectual population at the present day. Add a present-day occurrence constraint and reconstruct evolutionary history.");
  }
  const inputFingerprint = civilizationInputFingerprint({ planet, orogenResult, biosphere, resourceData });
  const rng = createRandom(String(world.seed || "world") + ":" + planet.id + ":civilization-v26");
  const magical = resourceData?.magical ? normalizeMagicalConfiguration(resourceData.magical, planet) : null;
  const prepared = createInitialCandidates(orogenResult, populationState, intelligentSpecies, rng, resourceData, planet, String(world.seed || "world"));
  if (!prepared.candidates.length) {
    throw new Error("No suitable founding locations were found inside the reconstructed present-day distributions of your intellectual species. Add or adjust dated occurrence constraints, rerun the evolutionary reconstruction, and ensure the present-day populations overlap biologically and agriculturally viable land.");
  }
  onProgress?.({ phase: "founding", progress: 0.08, message: "Finding fertile regions inside reconstructed intellectual-species distributions…" });
  const selectedSites = selectSettlementSites(prepared.candidates, Math.max(4, Math.min(60, maximumSettlements)));
  const selectedPopulationCounts = new Map();
  for (const site of selectedSites) for (const item of site.intelligentPopulations) selectedPopulationCounts.set(item.population.id, (selectedPopulationCounts.get(item.population.id) || 0) + 1);
  for (const site of selectedSites) for (const item of site.intelligentPopulations) item.siteCount = selectedPopulationCounts.get(item.population.id) || 1;
  if (!selectedSites.length) throw new Error("The mapped intelligent-species ranges do not overlap sufficiently productive agricultural land.");
  const cultures = prepared.cultures, languages = cultures.map(item => item.languageRecord),
    polities = [], religions = [], people = [], settlements = [];
  for (const site of selectedSites) {
    const settlement = makeSettlement(site, settlements.length, String(world.seed || "world"), cultures, polities, religions, people);
    if (settlement) settlements.push(settlement);
  }
  if (!settlements.length) throw new Error("Settlement founding failed: no founding population could be allocated to the suitable sites.");
  const magicalPoints = settlements.map(settlement => ({ lon: settlement.lon, lat: settlement.lat }));
  if (magical && magical.materials.length) {
    try {
      const results = await sampleMagicalMaterialStrengths(orogenResult, magical, planet, magicalPoints);
      for (let i = 0; i < settlements.length; i++) {
        const values = results[i] || {};
        settlements[i].magicalMaterials = Object.entries(values).filter(([, strength]) => strength > 0.03)
          .map(([id, strength]) => ({ id, name: magical.materials.find(item => item.id === id)?.name || id, strength }));
      }
    } catch (error) {
      console.warn("Magical resources could not be sampled for civilization founding.", error);
    }
  }
  const tradeRoutes = buildTradeRoutes(settlements, languages);
  const settlementById = new Map(settlements.map(item => [item.id, item]));
  const events = [];
  for (const settlement of settlements) {
    events.push(makeHistoryEvent(CIVILIZATION_START_YEAR, "settlement-founded", [settlement],
      "An intelligent population established a permanent community in a productive agricultural catchment.",
      { foundingScore: settlement.foundingScore, foodPotential: settlement.catchment.foodPotentialPerKm2 }));
  }
  const nomadicGroups = buildNomadicGroups(populationState, intelligentSpecies, settlements, cultures);
  const data = {
    schemaVersion: CIVILIZATION_SCHEMA_VERSION, planetId: planet.id, worldId: world.id,
    inputFingerprint,
    seed: String(world.seed || "world") + ":" + planet.id + ":civilization-v26",
    startYear: CIVILIZATION_START_YEAR, endYear: CIVILIZATION_END_YEAR,
    currentYear: CIVILIZATION_START_YEAR, elapsedYears: 0, completed: false,
    sourceVersions: {
      orogenSeed: orogenResult.world?.seed || null,
      resourceSchema: resourceData?.schemaVersion || null,
      biosphereSchema: biosphere.schemaVersion || null,
      geologicalHistorySeed: historyData?.seed || null,
      speciesIds: intelligentSpecies.map(item => item.id),
      allSpeciesIds: biosphere.species.map(item => item.id),
      evolutionarySimulationId: populationState.simulationId,
      evolutionaryMeshFingerprint: populationState.meshFingerprint,
      evolutionarySnapshotAgeMyr: populationState.snapshotAgeMyr
    },
    environmentalInputs: {
      usesFinishedFarming: true, usesSoilAndGrowingSeason: true,
      usesGeologicalDeposits: true, usesReconstructedSpeciesDistributions: true,
      usesDomesticationRecords: true, usesMagicalMaterialDefinitions: Boolean(magical?.materials?.length),
      usesPlanetParameters: true,
      planetParameters: {
        gravityMS2: safeNumber(planet.gravityMS2 ?? planet.gravity, 9.81),
        axialTiltDeg: safeNumber(planet.axialTiltDeg, 0),
        rotationPeriodHours: safeNumber(planet.rotationPeriodHours ?? planet.rotationHours, 24),
        orbitalPeriodDays: safeNumber(planet.orbitalPeriodDays, 365),
        surfacePressureBar: safeNumber(planet.surfacePressureBar ?? planet.atmosphericPressureBar, 1)
      },
      farmingTechniques: orogenResult.settings?.farmingTechniques || null,
      geologicalDepositKinds: DEPOSITS.map(item => item.id),
      wildSpeciesCount: populationState.species.filter(item =>
        item.populations.length && item.taxonomicGroup !== "plant" && item.domestication?.status === "wild"
      ).length,
      domesticatedSpeciesCount: populationState.species.filter(item =>
        item.populations.length && item.domestication?.status === "domesticated"
      ).length,
      plantSpeciesCount: populationState.species.filter(item =>
        item.populations.length && item.taxonomicGroup === "plant"
      ).length,
      speciesCatalog: populationState.species.map(item => ({
        id: item.id, name: currentSpeciesName(item), taxonomicGroup: item.taxonomicGroup,
        civilizationBuilder: item.civilizationBuilder === true,
        phenotypeDescription: item.description || null,
        bodyPlanId: item.bodyPlanId || null,
        bodyPlan: item.bodyPlan || null,
        ecologicalRole: item.ecologicalRole || null,
        locomotion: item.locomotion || null, diet: item.diet || null, habitat: item.habitat || null,
        parentSpeciesIds: item.parentSpeciesIds || [],
        ancestryMode: item.ancestryMode || "observed",
        currentPopulation: item.populations.reduce((sum, population) => sum + population.population, 0),
        reconstructedRegions: item.populations.length,
        domestication: item.domestication || {}
      }))
    },
    settlements, cultures, languages,
    people, polities, religions, tradeRoutes, nomadicGroups,
    historicalEvents: events, technologyDomains: [
      "agriculture", "animalHusbandry", "metallurgy", "stoneworking", "construction",
      "transportation", "navigation", "writing", "mathematics", "medicine",
      "energy", "military", "waterManagement"
    ],
    naming: {
      providerAvailable: true, languageMakerVersion: LANGUAGE_SCHEMA_VERSION,
      status: "names are generated from each population's evolving phonology and lexicon",
      mechanisms: ["descriptive", "geographic", "founder", "commemorative", "sacred", "metaphorical"],
      note: "Names preserve their source language, meaning, and naming mechanism. No invented phonetic forms are substituted."
    }
  };
  const namedEntities = [
    ...settlements, ...cultures, ...languages, ...people, ...polities,
    ...religions, ...tradeRoutes, ...nomadicGroups
  ];
  onProgress?.({ phase: "simulation", progress: 0.12, message: "Simulating annual settlement economies, demographics, networks and technology…" });
  const totalYears = CIVILIZATION_YEARS;
  const timeChunk = 40;
  for (let elapsed = 0; elapsed <= totalYears; elapsed++) {
    const year = CIVILIZATION_START_YEAR + elapsed;
    data.currentYear = year;
    data.elapsedYears = elapsed;
    for (const settlement of settlements) {
      if (settlement.status !== "inhabited") continue;
      settlement.food.imports = 0; settlement.food.exports = 0;
      settlement.economy.resourceOutput = {};
      extractResources(settlement, year);
      applyFoodAndPopulation(settlement, year, rng);
    }
    const flows = runTrade(tradeRoutes, settlementById, year, cultures, rng);
    applyMigration(settlements, tradeRoutes, settlementById, year, rng, events);
    if (elapsed % 5 === 0) {
      diffuseTechnology(settlements, tradeRoutes, settlementById, year);
      updatePolitics(settlements, polities, tradeRoutes, year, rng, events);
      updateReligionAndInstitutions(settlements, religions, tradeRoutes, year, rng);
    }
    if (elapsed % 25 === 0 && elapsed > 0) {
      advanceLanguageSystems(
        languages, cultures, settlements, tradeRoutes, polities, nomadicGroups, namedEntities,
        year, String(world.seed || "world") + ":" + planet.id, events
      );
    }
    for (const settlement of settlements) {
      if (settlement.status !== "inhabited") continue;
      if (elapsed % 10 === 0) {
        settlement.culturalHistory.push([year, Object.entries(settlement.populationByCulture)]);
        settlement.cohortHistory.push([year, settlement.cohorts.map(item => ({
          speciesId: item.speciesId, cultureId: item.cultureId, count: Math.round(item.count),
          child: Math.round(item.ageBands.child), adult: Math.round(item.ageBands.adult),
          elder: Math.round(item.ageBands.elder)
        }))]);
        if (settlement.politicalHistory.at(-1)?.[0] !== year) settlement.politicalHistory.push([year, settlement.polityId]);
        if (settlement.religiousHistory.at(-1)?.[0] !== year) settlement.religiousHistory.push([year, [...settlement.religiousTraditionIds]]);
        if (elapsed % 25 === 0 && settlement.languageHistory?.at(-1)?.[0] !== year) {
          settlement.languageHistory.push([year, Object.entries(settlement.languageComposition || {})]);
        }
        summarizeAnnual(settlement, year);
      } else {
        settlement.populationHistory.push(Math.round(settlement.population));
        settlement.annualHistory.push([
          year, Math.round(settlement.population), Math.round(settlement.food.production),
          Math.round(settlement.food.demand), Math.round(settlement.food.stores),
          Math.round(settlement.economy.wealth),
          Math.round(Object.values(settlement.technology).reduce((a, b) => a + b, 0) /
            Math.max(1, Object.keys(settlement.technology).length) * 10) / 10,
          Math.round(settlement.economy.tradeVolume),
          settlement._annual?.births || 0, settlement._annual?.deaths || 0,
          Math.round(settlement._annual?.migration || 0)
        ]);
        delete settlement._annual;
      }
    }
    if (elapsed % 25 === 0 && elapsed > 0) {
      for (const settlement of settlements) {
        if (settlement.status === "inhabited" && settlement.languageHistory?.at(-1)?.[0] !== year) {
          settlement.languageHistory.push([year, Object.entries(settlement.languageComposition || {})]);
        }
      }
      const largest = settlements.filter(item => item.status === "inhabited").sort((a, b) => b.population - a.population)[0];
      if (largest && largest.population > 12000) {
        const prior = events.filter(item => item.type === "urbanization" && item.settlementIds.includes(largest.id)).at(-1);
        if (!prior || year - prior.year >= 150) events.push(makeHistoryEvent(year, "urbanization", [largest],
          "Population concentration and occupational specialization strengthened the settlement's urban character.",
          { population: Math.round(largest.population), occupations: largest.occupations }));
      }
      for (const settlement of settlements) {
        if (settlement.status === "inhabited") {
          settlement.resourceHistory.push([year, Object.entries(settlement.resources).map(([id, item]) =>
            [id, Math.round(item.reserve), Math.round(item.stock), Math.round(item.annualExtraction)])]);
          settlement.occupationHistory.push([year, Object.entries(settlement.occupations)]);
          settlement.infrastructureHistory.push([year, Object.entries(settlement.infrastructure)]);
        }
        const breakthrough = settlement.innovations.find(item => item.year === year);
        if (breakthrough) events.push(makeHistoryEvent(year, "technological-development", [settlement],
          "A technological capability advanced through local experimentation or knowledge diffusion.",
          { domain: breakthrough.domain, level: breakthrough.level }));
      }
    }
    if (elapsed % timeChunk === 0 || elapsed === totalYears) {
      onProgress?.({
        phase: "simulation", progress: 0.12 + 0.86 * elapsed / totalYears,
        message: "Year " + (year < 0 ? (Math.abs(year) + " BC") : (year + " AD")) +
          " · " + settlements.filter(item => item.status === "inhabited").length + " settlements"
      });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  for (const culture of cultures) {
    const shares = settlements.filter(item => item.populationByCulture[culture.id] > 0.03);
    culture.settlementIds = shares.map(item => item.id);
    culture.prestige = shares.reduce((sum, item) => sum + item.prestige, 0) / Math.max(1, shares.length);
  }
  for (const settlement of settlements) {
    const total = settlement.population;
    const occupations = settlement.occupations;
    if (settlement.status === "inhabited" && total > 0) {
      settlement.development = total > 100000 ? "major-city" : total > 20000 ? "city" : total > 5000 ? "town" : "village";
      if (settlement.populationHistory.length !== totalYears + 1) {
        settlement.populationHistory = settlement.populationHistory.slice(0, totalYears + 1);
      }
      settlement.annualHistory = settlement.annualHistory.slice(0, totalYears + 1);
    }
  }
  for (const language of languages) {
    language.snapshots ||= [];
    if (language.snapshots.at(-1)?.year !== CIVILIZATION_END_YEAR &&
        language.formedYear <= CIVILIZATION_END_YEAR) {
      language.snapshots.push(makeLanguageSnapshot(language, CIVILIZATION_END_YEAR));
    }
    language.speakerPopulation = settlements.reduce((sum, item) =>
      sum + languagePopulationInSettlement(item, language.id), 0) +
      languagePopulationInNomads(nomadicGroups, language.id);
    if (language.speakerPopulation <= 0) language.status = "dormant";
  }
  data.completed = true;
  data.currentYear = CIVILIZATION_END_YEAR;
  return finalizeCivilization(data);
}

export function civilizationYearLabel(year) {
  const value = Math.round(safeNumber(year, CIVILIZATION_START_YEAR));
  return value >= 0 ? "Present" : (Math.abs(value).toLocaleString() + " years ago");
}
export function civilizationSnapshot(settlement, year) {
  if (!settlement) return null;
  const history = settlement.annualHistory || [];
  if (!history.length) return settlement;
  const target = Math.max(CIVILIZATION_START_YEAR, Math.min(CIVILIZATION_END_YEAR, Math.round(year)));
  let low = 0, high = history.length - 1, best = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (history[middle][0] <= target) { best = middle; low = middle + 1; }
    else high = middle - 1;
  }
  const record = history[best];
  return {
    year: record[0], population: record[1], foodProduction: record[2],
    foodDemand: record[3], foodStores: record[4], wealth: record[5],
    technologyAverage: record[6], tradeVolume: record[7],
    births: record[8], deaths: record[9], migration: record[10]
  };
}
function routeWasActiveAtYear(route, year) {
  const history = route?.history || [];
  let low = 0, high = history.length - 1, best = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (history[middle][0] <= year) { best = middle; low = middle + 1; }
    else high = middle - 1;
  }
  return best >= 0 ? history[best][3] !== false : Number(route?.foundedYear) <= year;
}
export function civilizationSummaryAtYear(data, year) {
  const settlements = (data?.settlements || []).map(item => ({
    settlement: item, snapshot: civilizationSnapshot(item, year)
  })).filter(item => item.snapshot);
  const activeSettlements = settlements.filter(item =>
    item.settlement.foundingYear <= year &&
    (!item.settlement.abandonedYear || item.settlement.abandonedYear > year) &&
    item.snapshot.population > 0
  );
  const nomadicPopulation = (data?.nomadicGroups || [])
    .filter(group => (group.formedYear ?? CIVILIZATION_START_YEAR) <= year)
    .reduce((sum, group) => sum + Math.max(0, Number(group.population) || 0), 0);
  return {
    year,
    population: Math.round(activeSettlements.reduce((sum, item) => sum + item.snapshot.population, 0) + nomadicPopulation),
    inhabitedSettlements: activeSettlements.length,
    averageTechnology: activeSettlements.length
      ? activeSettlements.reduce((sum, item) => sum + item.snapshot.technologyAverage, 0) / activeSettlements.length : 0,
    tradeRoutes: data?.tradeRoutes?.filter(item => routeWasActiveAtYear(item, year)).length || 0,
    settlements: activeSettlements
  };
}