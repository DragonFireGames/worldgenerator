import { loadBiosphere } from "./biosphere-data.js";
import {
  generateCivilization, civilizationYearLabel, civilizationSnapshot,
  civilizationSummaryAtYear, civilizationInputFingerprint,
  CIVILIZATION_START_YEAR, CIVILIZATION_END_YEAR,
  CIVILIZATION_YEARS
} from "./civilization-simulation.js";
import { makeLanguageExample } from "./language-maker.js";
import { makeNounPhraseExample } from "./language-systems.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const VIEWS = ["Settlements", "Politics", "Cultures", "Languages", "Economy", "Resources", "Trade", "Technology", "Religion", "People"];
const COLOURS = ["#8bc4a8", "#d2a65e", "#8fb6d8", "#bb9ad7", "#d8897c", "#9bc6c8", "#c3bb82", "#a6a0d7", "#d49ab7"];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(label, className = "atlas-civ-button") {
  const node = element("button", className, label);
  node.type = "button";
  return node;
}
function formatNumber(value) {
  return Math.round(Number(value) || 0).toLocaleString();
}
function formatCompact(value) {
  const n = Math.max(0, Number(value) || 0);
  if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 10000 ? 0 : 1) + "K";
  return formatNumber(n);
}
function labelFor(type) {
  return ({
    settlement: "Settlement", polity: "Political entity", religion: "Religious tradition",
    culture: "Cultural group", language: "Language", person: "Historical figure", route: "Trade route", nomadic: "Nomadic population"
  })[type] || "Entity";
}
function safeYear(year) {
  const numericYear = Number(year);
  return Math.max(CIVILIZATION_START_YEAR, Math.min(CIVILIZATION_END_YEAR, Math.round(Number.isFinite(numericYear) ? numericYear : CIVILIZATION_END_YEAR)));
}
function getSettlementName(settlement) {
  return settlement?.nameRecord?.displayName || settlement?.displayName || "Unnamed settlement";
}
function getColour(index) {
  return COLOURS[((index % COLOURS.length) + COLOURS.length) % COLOURS.length];
}
function hash(value) {
  let h = 2166136261;
  for (const char of String(value || "")) {
    h ^= char.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function colourForId(id) {
  const h = hash(id);
  const hue = h % 360;
  const saturation = 42 + (h >>> 9) % 26;
  const lightness = 54 + (h >>> 17) % 13;
  return "hsl(" + hue + " " + saturation + "% " + lightness + "%)";
}
function projectPoint(longitude, latitude, width, height, mapOptions) {
  let lon = (longitude - mapOptions.centralMeridian) * Math.PI / 180;
  while (lon > Math.PI) lon -= Math.PI * 2;
  while (lon < -Math.PI) lon += Math.PI * 2;
  const lat = (mapOptions.flipPoles ? -latitude : latitude) * Math.PI / 180;
  const aspect = width / height, mapAspect = mapOptions.projection === "equal-earth" ? 2.055 : 2;
  let px, py;
  if (mapOptions.projection === "equal-earth") {
    const theta = Math.asin(Math.sqrt(3) / 2 * Math.sin(lat));
    const t2 = theta * theta, t6 = t2 * t2 * t2, t8 = t6 * t2;
    const a1 = 1.340264, a2 = -0.081106, a3 = 0.000893, a4 = 0.003796;
    const denominator = 3 * (a1 + 3 * a2 * t2 + 7 * a3 * t6 + 9 * a4 * t8);
    px = (2 * Math.sqrt(3) * Math.cos(theta) * lon / denominator) / 2.70663;
    py = (theta * (a1 + a2 * t2 + a3 * t6 + a4 * t8)) / 1.31736;
  } else {
    px = lon / Math.PI;
    py = lat / (Math.PI / 2);
  }
  const qx = aspect > mapAspect ? px * mapAspect / aspect : px;
  const qy = aspect > mapAspect ? py : py * aspect / mapAspect;
  return {
    x: (qx + 1) * width / 2, y: (1 - qy) * height / 2,
    inside: Math.abs(px) <= 1.001 && Math.abs(py) <= 1.001
  };
}
function entityForView(data, view) {
  if (view === "Politics") return data.polities || [];
  if (view === "Cultures") return data.cultures || [];
  if (view === "Religion") return data.religions || [];
  if (view === "Languages") return data.languages || [];
  if (view === "People") return data.people || [];
  if (view === "Trade") return data.tradeRoutes || [];
  if (view === "Technology") return data.settlements || [];
  return data.settlements || [];
}
function recordAt(history, year) {
  if (!Array.isArray(history) || !history.length) return null;
  let low = 0, high = history.length - 1, best = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const record = history[middle];
    if (Array.isArray(record) && record[0] <= year) { best = middle; low = middle + 1; }
    else high = middle - 1;
  }
  return best >= 0 ? history[best] : null;
}
function routeActiveAtYear(route, year) {
  const record = recordAt(route?.history, year);
  return record ? record[3] !== false : route?.foundedYear <= year && route?.active !== false;
}
function historyEntriesAt(history, year, fallback = {}) {
  const record = recordAt(history, year);
  return record && Array.isArray(record[1]) ? Object.fromEntries(record[1]) : fallback;
}
function resourceStateAtYear(settlement, year) {
  const record = recordAt(settlement?.resourceHistory, year);
  if (!record || !Array.isArray(record[1])) return settlement?.resources || {};
  return Object.fromEntries(record[1].map(([id, reserve, stock, extraction]) => [id, {
    ...(settlement.resources?.[id] || {}),
    reserve: Number(reserve) || 0, stock: Number(stock) || 0,
    annualExtraction: Number(extraction) || 0
  }]));
}
function technologyAtYear(settlement, year) {
  const history = (settlement?.technologyHistory || []).filter(record => Array.isArray(record) && record[0] <= year);
  const record = history.at(-1);
  if (!record) return settlement?.technology || {};
  const domains = Object.keys(settlement?.technology || {});
  return Object.fromEntries(domains.map((domain, index) => [domain, Number(record[index + 1] ?? settlement.technology[domain] ?? 0)]));
}
function cohortCompositionAtYear(settlement, year) {
  const record = recordAt(settlement?.cohortHistory, year);
  if (!record || !Array.isArray(record[1])) return settlement?.cohorts || [];
  return record[1].map(item => ({
    ...item, ageBands: { child: item.child, adult: item.adult, elder: item.elder }
  }));
}
function developmentLabel(population) {
  return population > 100000 ? "major-city" : population > 20000 ? "city" : population > 5000 ? "town" : "village";
}
function timelineValue(history, year, fallback) {
  const record = recordAt(history, year);
  return record ? record[1] : fallback;
}
function latestCheckpoint(checkpoints, planetId) {
  return (checkpoints || []).filter(item =>
    item.stage === "civilization" && item.data?.planetId === planetId
  ).sort((a, b) => (b.version || 0) - (a.version || 0))[0]?.data || null;
}

export async function mountCivilizationPanels({
  rightPanel, bottomPanel, mapPane, mapCanvas, world, planet, orogenResult,
  historyData, mapOptions, statusElement
}) {
  if (!rightPanel || !bottomPanel || !mapPane || !mapCanvas) {
    throw new Error("The Civilization viewer panels or shared map are missing.");
  }
  const rightBody = rightPanel.querySelector(".atlas-side-panel-body");
  const bottomBody = bottomPanel.querySelector(".atlas-side-panel-body");
  const rightTitle = rightPanel.querySelector(".atlas-side-panel-title");
  const bottomTitle = bottomPanel.querySelector(".atlas-side-panel-title");
  rightBody?.classList.add("atlas-civ-body");
  bottomBody?.classList.add("atlas-civ-body");
  if (!rightBody || !bottomBody) throw new Error("The Civilization viewer panels could not be initialized.");

  let destroyed = false, selectedSettlementId = null, selectedLanguageId = null, selectedCultureId = null, currentView = "Settlements";
  let currentYear = CIVILIZATION_END_YEAR, data = null, renderFrame = 0;
  const mapView = Object.assign({ projection: "equal-earth", centralMeridian: 0, flipPoles: false }, mapOptions || {});
  const overlay = element("canvas", "atlas-civilization-overlay");
  overlay.setAttribute("aria-label", "Civilization map overlay");
  mapPane.insertBefore(overlay, mapCanvas.nextSibling);
  let resizeObserver = null;

  const setStatus = message => {
    if (statusElement) statusElement.textContent = String(message || "").toUpperCase();
  };
  function visibleSettlements() {
    return (data?.settlements || []).filter(item =>
      item.foundingYear <= currentYear && (!item.abandonedYear || item.abandonedYear > currentYear)
    );
  }
  function selectedSettlement() {
    return (data?.settlements || []).find(item => item.id === selectedSettlementId) || null;
  }
  function polityAtYear(settlement) {
    return timelineValue(settlement?.politicalHistory, currentYear, settlement?.polityId || null);
  }
  function religionsAtYear(settlement) {
    const values = timelineValue(settlement?.religiousHistory, currentYear, null);
    return Array.isArray(values) ? values : (settlement?.religiousTraditionIds || [settlement?.dominantReligionId].filter(Boolean));
  }
  function religionAtYear(settlement) {
    const values = religionsAtYear(settlement);
    return values.includes(settlement?.dominantReligionId) ? settlement.dominantReligionId : values[0] || null;
  }
  function cultureSharesAtYear(settlement) {
    const history = timelineValue(settlement?.culturalHistory, currentYear, null);
    return Array.isArray(history) ? Object.fromEntries(history) : (settlement?.populationByCulture || {});
  }
  function languageSharesAtYear(settlement) {
    const record = recordAt(settlement?.languageHistory, currentYear);
    if (record && Array.isArray(record[1])) return Object.fromEntries(record[1]);
    return settlement?.languageComposition || {};
  }
  function languageUseAtYear(settlement) {
    const record = recordAt(settlement?.languageUseHistory, currentYear);
    if (record && Array.isArray(record[1])) {
      return Object.fromEntries(record[1].map(([id, trade = 0, administrative = 0, imperial = 0, colonial = 0, scholarly = 0]) => [
        id, { trade, administrative, imperial, colonial, scholarly }
      ]));
    }
    return settlement?.languageUse || {};
  }
  function languageFunctionalStrength(settlement, languageId) {
    const use = languageUseAtYear(settlement)[languageId] || {};
    return Math.max(0, ...["trade", "administrative", "imperial", "colonial", "scholarly"].map(role =>
      Math.max(0, Math.min(1, Number(use[role]) || 0))));
  }
  function languagePresenceAtYear(settlement) {
    const presence = { ...languageSharesAtYear(settlement) };
    for (const [languageId, use] of Object.entries(languageUseAtYear(settlement))) {
      presence[languageId] = Math.max(presence[languageId] || 0,
        Math.max(0, ...["trade", "administrative", "imperial", "colonial", "scholarly"].map(role =>
          Math.max(0, Math.min(1, Number(use[role]) || 0)))));
    }
    return presence;
  }
  function functionalRolesAtYear(language) {
    const snapshot = recordAt(language?.snapshots, currentYear);
    const roles = { ...(snapshot?.functionalRoles || language?.functionalRoles || {}) };
    for (const role of ["trade", "administrative", "imperial", "colonial", "scholarly"]) {
      const changes = (language?.roleHistory || []).filter(item => item.role === role && item.year <= currentYear);
      const last = changes.at(-1);
      if (!last) continue;
      roles[role] = {
        ...(roles[role] || {}),
        status: last.type === "role-declined" ? "historical" : "active",
        formedYear: roles[role]?.formedYear ?? changes.find(item => item.type !== "role-declined")?.year ?? null
      };
    }
    return roles;
  }
  function secondLanguageUsersAtYear(languageId) {
    return (data?.settlements || []).reduce((sum, settlement) => {
      if (settlement.foundingYear > currentYear || (settlement.abandonedYear && settlement.abandonedYear <= currentYear)) return sum;
      const nativeShare = languageSharesAtYear(settlement)[languageId] || 0;
      const use = languageFunctionalStrength(settlement, languageId);
      const population = civilizationSnapshot(settlement, currentYear)?.population ?? settlement.population;
      return sum + Math.max(0, population) * use * (1 - nativeShare);
    }, 0);
  }
  function culturalProfileAtYear(culture) {
    const record = recordAt(culture?.normHistory, currentYear);
    return record?.[1] || {
      values: culture?.culturalNorms || {},
      conventions: culture?.linguisticConventions || {}
    };
  }
  function culturesUsingLanguage(language) {
    return (data?.cultures || []).filter(culture =>
      culture.id === language.originatingCultureId || culture.languageId === language.id ||
      (data?.settlements || []).some(settlement =>
        (cultureSharesAtYear(settlement)[culture.id] || 0) > 0.02 &&
        settlement.languageByCulture?.[culture.id] === language.id)
    );
  }
  function resourceTotalAtYear(settlement) {
    return Object.values(resourceStateAtYear(settlement, currentYear)).reduce((sum, item) =>
      sum + Math.max(0, Number(item.reserve) || 0) + Math.max(0, Number(item.stock) || 0), 0);
  }
  function historicalNameDetails(item) {
    const record = item?.nameRecord;
    const fallback = {
      displayName:item?.displayName || item?.name || "Unnamed " + labelFor(item?.type).toLowerCase(),
      ipa:null, romanized:item?.displayName || item?.name || null,
      nativeWritten:null, languageId:null, reason:null
    };
    if (!record) return fallback;
    const nameTimeline = (item?.nameFormHistory || [])
      .filter(change => Number(change.year) <= currentYear)
      .sort((a,b) => a.year - b.year);
    const historicalForm = nameTimeline.at(-1);
    if (historicalForm) return {
      displayName:historicalForm.displayName || fallback.displayName,
      ipa:historicalForm.ipa || null,
      romanized:historicalForm.romanized || historicalForm.englishFriendly || historicalForm.displayName,
      nativeWritten:historicalForm.nativeWritten || null,
      languageId:historicalForm.languageId || null,
      semanticConcepts:historicalForm.semanticConcepts || [],
      literalMeaning:historicalForm.literalMeaning || null,
      reason:historicalForm.reason || null
    };
    const nextSoundChange = (record.history || []).find(change => change.year > currentYear);
    const nextOrthographyChange = (record.orthographyHistory || []).find(change => change.year > currentYear);
    const displayName = nextSoundChange?.spelling || record.displayName || fallback.displayName;
    return {
      displayName,
      ipa:nextSoundChange?.ipa || record.ipa || null,
      romanized:nextSoundChange?.spelling || record.romanized || record.englishFriendly || displayName,
      nativeWritten:nextOrthographyChange ? nextOrthographyChange.from : (record.nativeWritten || null),
      languageId:record.languageId || null, reason:null
    };
  }
  function entityName(item) {
    return historicalNameDetails(item).displayName;
  }
  function setSelection(id) {
    selectedSettlementId = id;
    renderMap();
    renderStructure();
    renderDetails();
  }
  function drawCircle(context, point, radius, fill, stroke = "rgba(8,15,19,.92)", selected = false) {
    context.beginPath();
    context.arc(point.x, point.y, radius + (selected ? 2 : 0), 0, Math.PI * 2);
    context.fillStyle = fill;
    context.fill();
    context.lineWidth = selected ? 2.2 : 1.1;
    context.strokeStyle = selected ? "#f3e5b8" : stroke;
    context.stroke();
  }
  function markerRadius(population) {
    return Math.max(3.5, Math.min(15, 3 + Math.log1p(Math.max(0, population)) * 0.83));
  }
  function polityColour(id) {
    const index = Math.max(0, (data.polities || []).findIndex(item => item.id === id));
    return getColour(index);
  }
  function cultureColour(id) {
    const index = Math.max(0, (data.cultures || []).findIndex(item => item.id === id));
    return getColour(index);
  }
  function religionColour(id) {
    const index = Math.max(0, (data.religions || []).findIndex(item => item.id === id));
    return getColour(index);
  }
  function drawTradeRoutes(context, width, height) {
    const settlements = new Map((data.settlements || []).map(item => [item.id, item]));
    for (const route of data.tradeRoutes || []) {
      if (!routeActiveAtYear(route, currentYear)) continue;
      const historicalRecord = recordAt(route.history, currentYear);
      const historicalVolume = historicalRecord?.[1] ?? route.volume ?? 0;
      const a = settlements.get(route.fromId), b = settlements.get(route.toId);
      if (!a || !b || a.foundingYear > currentYear || b.foundingYear > currentYear) continue;
      const pa = projectPoint(a.lon, a.lat, width, height, mapView);
      const pb = projectPoint(b.lon, b.lat, width, height, mapView);
      if (!pa.inside || !pb.inside) continue;
      context.beginPath();
      context.moveTo(pa.x, pa.y);
      context.lineTo(pb.x, pb.y);
      context.lineWidth = Math.max(0.8, Math.min(4.5, 0.8 + Math.log1p(historicalVolume || 0) * 0.23));
      context.strokeStyle = route.mode === "maritime" ? "rgba(93,190,214,.75)" :
        route.mode === "river-and-land" ? "rgba(194,177,111,.76)" : "rgba(226,198,146,.64)";
      context.setLineDash(route.mode === "maritime" ? [7, 5] : []);
      context.stroke();
    }
    context.setLineDash([]);
  }
  function renderMap() {
    if (destroyed || !data) return;
    const bounds = mapCanvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(bounds.width * ratio));
    const height = Math.max(1, Math.round(bounds.height * ratio));
    if (overlay.width !== width || overlay.height !== height) {
      overlay.width = width;
      overlay.height = height;
    }
    overlay.style.width = bounds.width + "px";
    overlay.style.height = bounds.height + "px";
    const context = overlay.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, bounds.width, bounds.height);
    const settlements = visibleSettlements();
    if (currentView === "Trade") drawTradeRoutes(context, bounds.width, bounds.height);
    const maximumWealth = currentView === "Economy" ? Math.max(1, ...settlements.map(item =>
      civilizationSnapshot(item, currentYear)?.wealth ?? item.economy.wealth)) : 1;
    const maximumResources = currentView === "Resources" ? Math.max(1, ...settlements.map(resourceTotalAtYear)) : 1;

    for (const settlement of settlements) {
      const point = projectPoint(settlement.lon, settlement.lat, bounds.width, bounds.height, mapView);
      if (!point.inside) continue;
      const population = currentView === "Settlements" ? settlement.population :
        (civilizationSnapshot(settlement, currentYear)?.population ?? settlement.population);
      let fill = "#9cc7a7";
      if (currentView === "Politics") fill = polityColour(polityAtYear(settlement));
      else if (currentView === "Cultures") {
        const shares = cultureSharesAtYear(settlement);
        const dominant = Object.entries(shares).sort((a, b) => b[1] - a[1])[0]?.[0] || settlement.dominantCultureId;
        fill = cultureColour(dominant);
      } else if (currentView === "Languages") {
        const languageShares = languageSharesAtYear(settlement);
        const dominant = Object.entries(languageShares).sort((a, b) => b[1] - a[1])[0]?.[0];
        fill = dominant ? colourForId(dominant) : "#71838a";
      } else if (currentView === "Religion") fill = religionColour(religionAtYear(settlement));
      else if (currentView === "Economy") {
        const wealth = civilizationSnapshot(settlement, currentYear)?.wealth ?? settlement.economy.wealth;
        const intensity = Math.max(0, Math.min(1, Math.log1p(Math.max(0, wealth)) / Math.log1p(maximumWealth)));
        fill = "hsl(" + (210 - intensity * 150) + " 54% " + (40 + intensity * 18) + "%)";
      } else if (currentView === "Resources") {
        const intensity = Math.max(0, Math.min(1, Math.log1p(resourceTotalAtYear(settlement)) / Math.log1p(maximumResources)));
        fill = "hsl(" + (184 - intensity * 130) + " 54% " + (36 + intensity * 20) + "%)";
      } else if (currentView === "People") fill = "#e2c18a";
      else if (currentView === "Technology") {
        const tech = civilizationSnapshot(settlement, currentYear)?.technologyAverage ?? 0;
        const hue = 32 + Math.max(0, Math.min(1, tech / 75)) * 150;
        fill = "hsl(" + hue + " 53% 55%)";
      } else if (currentView === "Trade") fill = "#d9bb83";
      const radius = markerRadius(population);
      drawCircle(context, point, radius, fill, undefined, settlement.id === selectedSettlementId);
      if (currentView === "Languages") {
        const native = languageSharesAtYear(settlement);
        const secondary = Object.entries(languageUseAtYear(settlement)).map(([id, use]) => ({
          id,
          strength: Math.max(0, Number(use.trade) || 0, Number(use.administrative) || 0,
            Number(use.imperial) || 0, Number(use.scholarly) || 0) * (1 - (native[id] || 0))
        })).filter(item => item.strength > 0.09)
          .sort((a, b) => b.strength - a.strength)[0];
        if (secondary) {
          context.beginPath();
          context.arc(point.x, point.y, Math.max(1.7, radius * 0.42), 0, Math.PI * 2);
          context.fillStyle = colourForId(secondary.id);
          context.fill();
          context.lineWidth = 1;
          context.strokeStyle = "rgba(8,15,19,.9)";
          context.stroke();
        }
      }
    }
    if (currentView === "Trade") {
      for (const settlement of settlements) {
        const point = projectPoint(settlement.lon, settlement.lat, bounds.width, bounds.height, mapView);
        if (point.inside) drawCircle(context, point, markerRadius(settlement.population), "#d9bb83", undefined, settlement.id === selectedSettlementId);
      }
    }
  }
  function createMeta(label, value) {
    const row = element("div", "atlas-civ-meta-row");
    row.append(element("span", "atlas-civ-meta-label", label), element("strong", "atlas-civ-meta-value", value));
    return row;
  }
  function renderStructure() {
    if (!data || destroyed) return;
    rightBody.replaceChildren();
    if (!data.naming?.providerAvailable) {
      rightBody.append(element("div", "atlas-civ-naming-note",
        "PROVISIONAL NAMES · Semantic origins and languages are saved; the phonetic builder is not connected yet."));
    }
    let items = [];
    if (currentView === "Politics") items = (data.polities || []).filter(item =>
      visibleSettlements().some(settlement => polityAtYear(settlement) === item.id));
    else if (currentView === "Cultures") items = (data.cultures || []).filter(item =>
      visibleSettlements().some(settlement => (cultureSharesAtYear(settlement)[item.id] || 0) > 0.02));
    else if (currentView === "Religion") items = (data.religions || []).filter(item =>
      visibleSettlements().some(settlement => religionsAtYear(settlement).includes(item.id)));
    else if (currentView === "Languages") items = (data.languages || []).filter(item =>
      item.formedYear <= currentYear && (
        visibleSettlements().some(settlement => (languagePresenceAtYear(settlement)[item.id] || 0) > 0.02) ||
        (data.nomadicGroups || []).some(group => group.languageId === item.id && group.population > 0) ||
        Object.values(functionalRolesAtYear(item)).some(role => role?.status === "active")
      ));
    else if (currentView === "People") items = (data.people || []).filter(item => item.birthYear <= currentYear);
    else if (currentView === "Economy") items = visibleSettlements().slice().sort((a, b) =>
      (civilizationSnapshot(b, currentYear)?.wealth || 0) - (civilizationSnapshot(a, currentYear)?.wealth || 0));
    else if (currentView === "Resources") items = visibleSettlements().slice().sort((a, b) =>
      resourceTotalAtYear(b) - resourceTotalAtYear(a));
    else if (currentView === "Trade") items = (data.tradeRoutes || []).filter(item => routeActiveAtYear(item, currentYear));
    else if (currentView === "Technology") items = visibleSettlements().slice().sort((a, b) =>
      (civilizationSnapshot(b, currentYear)?.technologyAverage || 0) - (civilizationSnapshot(a, currentYear)?.technologyAverage || 0));
    else items = visibleSettlements().slice().sort((a, b) =>
      (civilizationSnapshot(b, currentYear)?.population || 0) -
      (civilizationSnapshot(a, currentYear)?.population || 0));

    const heading = element("div", "atlas-civ-list-heading");
    const count = items.length;
    heading.append(element("strong", "", currentView === "Settlements" ? "SETTLEMENTS" : currentView.toUpperCase()));
    heading.append(element("span", "", formatNumber(count)));
    rightBody.append(heading);

    if (!items.length && !(currentView === "Settlements" && data.nomadicGroups?.length)) {
      rightBody.append(element("p", "atlas-civ-empty", "No entities of this kind exist at this point in the timeline."));
      return;
    }
    for (const item of items) {
      const row = button("", "atlas-civ-entity");
      const isRoute = currentView === "Trade";
      const settlement = isRoute ? null : (currentView === "Politics" ? visibleSettlements().find(s => polityAtYear(s) === item.id) :
        currentView === "Cultures" ? visibleSettlements().find(s => (cultureSharesAtYear(s)[item.id] || 0) > 0.05) :
        currentView === "Languages" ? visibleSettlements().find(s => (languagePresenceAtYear(s)[item.id] || 0) > 0.05) :
        currentView === "People" ? visibleSettlements().find(s => s.id === item.settlementId) :
        currentView === "Religion" ? visibleSettlements().find(s => religionsAtYear(s).includes(item.id)) : item);
      const label = isRoute ? (settlementName(item.fromId) + " ↔ " + settlementName(item.toId)) : entityName(item);
      const historicPop = settlement ? (civilizationSnapshot(settlement, currentYear)?.population ?? settlement.population) : 0;
      const sub = isRoute ? item.mode + " · " + formatNumber(item.distanceKm) + " km" :
        currentView === "People" ?
          "Founder · " + civilizationYearLabel(item.birthYear) + " – " + civilizationYearLabel(item.deathYear) :
        currentView === "Cultures" ? (() => {
          const profile = culturalProfileAtYear(item);
          const practices = profile.conventions || {};
          const language = (data.languages || []).find(value =>
            value.id === item.languageId || value.originatingCultureId === item.id);
          return (language ? entityName(language) : "Language not recorded") +
            " · " + (practices.honorificSystem || "ordinary") + " honorifics";
        })() :
        currentView === "Languages" ? (() => {
          const roleNames = Object.entries(functionalRolesAtYear(item))
            .filter(([, state]) => state?.status === "active")
            .map(([role]) => ({
              trade:"Trade lingua franca", administrative:"Administrative",
              imperial:"Imperial", colonial:"Colonial", scholarly:"Scholarly / scientific"
            })[role]);
          const secondUsers = secondLanguageUsersAtYear(item.id);
          return (roleNames.join(" · ") || (secondUsers > 0 ? "Secondary-language use" : "Community language")) +
            (secondUsers > 0 ? " · " + formatCompact(secondUsers) + " second-language users" : "");
        })() :
        currentView === "Settlements" || currentView === "Economy" || currentView === "Resources" || currentView === "Technology" ?
          developmentLabel(historicPop) + " · " + formatCompact(historicPop) + " inhabitants" :
          labelFor(item.type);
      row.append(element("strong", "", label), element("span", "atlas-civ-entity-meta", sub));
      row.addEventListener("click", () => {
        if (currentView === "Cultures") {
          selectedCultureId = item.id;
          renderDetails();
          renderStructure();
          return;
        }
        if (currentView === "Languages") selectedLanguageId = item.id;
        const target = settlement || (isRoute ? (data.settlements || []).find(s => s.id === item.fromId) : null);
        if (target) setSelection(target.id);
        else if (currentView === "Languages") renderDetails();
        else {
          const related = visibleSettlements().find(s => currentView === "Politics" ? polityAtYear(s) === item.id :
            currentView === "Cultures" ? (cultureSharesAtYear(s)[item.id] || 0) > 0.05 :
            currentView === "Languages" ? (languagePresenceAtYear(s)[item.id] || 0) > 0.05 :
            religionsAtYear(s).includes(item.id));
          if (related) setSelection(related.id);
        }
      });
      if ((currentView === "Languages" ? item.id === selectedLanguageId : currentView === "Cultures" ? item.id === selectedCultureId : item.id === selectedSettlementId)) row.classList.add("selected");
      rightBody.append(row);
    }
    if (currentView === "Settlements" && data.nomadicGroups?.length) {
      const nomadicHeading = element("div", "atlas-civ-list-heading");
      nomadicHeading.append(element("strong", "", "NOMADIC POPULATIONS"),
        element("span", "", formatNumber(data.nomadicGroups.length)));
      rightBody.append(nomadicHeading);
      for (const group of data.nomadicGroups) {
        const row = button("", "atlas-civ-entity");
        row.append(element("strong", "", entityName(group)),
          element("span", "atlas-civ-entity-meta", formatCompact(group.population) + " people · mobile"));
        row.addEventListener("click", () => {
          const associated = (group.associatedSettlementIds || []).find(id =>
            visibleSettlements().some(settlement => settlement.id === id));
          if (associated) setSelection(associated);
        });
        rightBody.append(row);
      }
    }
  }
  function settlementName(id) {
    return entityName((data.settlements || []).find(item => item.id === id));
  }
  function renderCultureDetails(culture) {
    bottomBody.replaceChildren();
    const profile = culturalProfileAtYear(culture);
    const values = profile.values || {};
    const conventions = profile.conventions || {};
    const language = (data.languages || []).find(item =>
      item.id === culture.languageId || item.originatingCultureId === culture.id);
    const population = (data.settlements || []).reduce((sum, settlement) =>
      sum + (civilizationSnapshot(settlement, currentYear)?.population || 0) *
        (cultureSharesAtYear(settlement)[culture.id] || 0), 0);
    const presentSettlements = visibleSettlements().filter(settlement =>
      (cultureSharesAtYear(settlement)[culture.id] || 0) > 0.02);
    const header = element("div", "atlas-civ-detail-header");
    header.append(element("div", "atlas-civ-detail-name", entityName(culture)));
    header.append(element("span", "atlas-civ-tag", language ? "Language: " + entityName(language) : "Language not recorded"));
    bottomBody.append(header);
    const overview = element("div", "atlas-civ-detail-grid");
    overview.append(
      createMeta("Population", formatNumber(population)),
      createMeta("Settlements", formatNumber(presentSettlements.length)),
      createMeta("Native language", language ? entityName(language) : "Unknown"),
      createMeta("Species", (culture.speciesIds || []).map(speciesName).join(", ") || "—")
    );
    bottomBody.append(overview);
    const addSection = (title, lines) => {
      const section = element("section", "atlas-civ-detail-section");
      section.append(element("strong", "atlas-civ-section-title", title));
      if (!lines.length) section.append(element("span", "atlas-civ-muted", "None recorded."));
      else for (const line of lines) section.append(element("span", "atlas-civ-detail-line", line));
      bottomBody.append(section);
    };
    const valueLabels = {
      hierarchy:"Social hierarchy", socialStratification:"Class stratification",
      honor:"Honour and reputation",
      egalitarianism:"Egalitarian values", collectivism:"Collective obligation",
      kinshipOrientation:"Kinship orientation", faceSensitivity:"Face and social embarrassment",
      hospitality:"Hospitality", ancestorReverence:"Ancestor reverence",
      tabooSensitivity:"Taboo sensitivity", socialPrivacy:"Social privacy",
      personalNamePrivacy:"Given-name privacy", lineageNamePrivacy:"Family / lineage-name privacy",
      ancestorNameAvoidance:"Avoidance of ancestor names", directness:"Conversational directness",
      formality:"Social formality"
    };
    addSection("CULTURAL VALUES", Object.entries(valueLabels).map(([key, label]) =>
      label + " · " + Math.round(Math.max(0, Math.min(1, Number(values[key]) || 0)) * 100) + "%"
    ));
    addSection("LANGUAGE, ADDRESS & ETIQUETTE", [
      "Honorific system: " + (conventions.honorificSystem || "not recorded") +
        " · " + (conventions.honorificTiers || 1) + " modeled social levels",
      "Address convention: " + (conventions.addressMode || "context-dependent"),
      "Formal address: " + (conventions.formalAddress || "not recorded"),
      "Informal address: " + (conventions.informalAddress || "not recorded"),
      "Formal name structure: " + (conventions.formalNameStructure || "not recorded"),
      "Honorific pronouns: " + (conventions.honorificPronouns ? "yes" : "no"),
      "Honorific verb forms: " + (conventions.honorificVerbForms ? "yes" : "no"),
      "Humble self-reference: " + (conventions.humbleSelfReference ? "expected in some formal contexts" : "not strongly differentiated"),
      "Given names: " + (conventions.publicGivenNameUse || "not recorded"),
      "Family / lineage names: " + (conventions.publicFamilyNameUse || "not recorded"),
      "Ancestor names: " + (conventions.ancestorNameUse || "not recorded"),
      "Indirectness: " + (conventions.indirectness || "not recorded"),
      "Taboo speech: " + (conventions.tabooAvoidance || "not recorded"),
      "Hospitality: " + (conventions.hospitalityRegister || "not recorded"),
      "Registers: " + (conventions.socialRegister || "not recorded")
    ]);
    addSection("CULTURAL HISTORY", (culture.history || []).filter(item => item.year <= currentYear)
      .slice(-16).reverse().map(item =>
        civilizationYearLabel(item.year) + " · " + (item.summary || item.type || "Cultural change")
      ));
    addSection("LANGUAGE FAMILY & CONTACT", [
      language ? "Current associated language: " + entityName(language) : "",
      "Source population: " + (culture.originLabel || "not recorded"),
      "Language changes can diverge from cultural customs when communities split or adopt another language."
    ].filter(Boolean));
  }
  function renderLanguageDetails(language) {
    bottomBody.replaceChildren();
    const heading = element("div", "atlas-civ-detail-header");
    heading.append(element("div", "atlas-civ-detail-name", entityName(language)));
    const historicState = recordAt(language.snapshots, currentYear) || language.snapshots?.[0] || null;
    heading.append(element("span", "atlas-civ-tag", historicState?.stage || language.grammar?.stage || "proto"));
    const estimatedSpeakers = (data.settlements || []).reduce((sum, settlement) =>
      sum + (civilizationSnapshot(settlement, currentYear)?.population || 0) *
      (languageSharesAtYear(settlement)[language.id] || 0), 0) +
      (data.nomadicGroups || []).filter(group => group.languageId === language.id)
        .reduce((sum, group) => sum + Math.max(0, Number(group.population) || 0), 0);
    const secondLanguageUsers = secondLanguageUsersAtYear(language.id);
    const historicRoles = functionalRolesAtYear(language);
    const historicStatus = estimatedSpeakers > 0 ? "living" :
      secondLanguageUsers > 0 ? "classical / institutional" :
      historicState?.status === "extinct" || (language.extinctYear && currentYear >= language.extinctYear)
        ? "extinct" : "dormant";
    heading.append(element("span", "atlas-civ-tag", historicStatus));
    bottomBody.append(heading);

    const phonology = historicState?.phonology || language.phonology || {};
    const grammar = historicState?.grammar || language.grammar || {};
    const writingSystem = historicState?.writingSystem || language.writingSystem || { status:"oral" };
    const lexicon = (historicState?.words || Object.values(language.lexicon || {})).slice().sort((a, b) =>
      String(a.category).localeCompare(String(b.category)) || a.concept.localeCompare(b.concept));
    const summary = new Map((data.settlements || []).map(item => [item.id, languageSharesAtYear(item)[language.id] || 0]));
    const settledSpeakers = (data.settlements || []).reduce((sum, item) =>
      sum + (civilizationSnapshot(item, currentYear)?.population || 0) * (summary.get(item.id) || 0), 0);
    const nomadicSpeakers = (data.nomadicGroups || []).filter(group => group.languageId === language.id)
      .reduce((sum, group) => sum + Math.max(0, Number(group.population) || 0), 0);
    const speakers = settledSpeakers + nomadicSpeakers;
    const overview = element("div", "atlas-civ-detail-grid");
    const functionalAreas = new Set(Object.values(historicRoles)
      .filter(role => role?.status === "active")
      .flatMap(role => role.settlementIds || []));
    const activeRoleNames = Object.entries(historicRoles)
      .filter(([, role]) => role?.status === "active")
      .map(([role]) => ({
        trade:"Trade lingua franca", administrative:"Administrative",
        imperial:"Imperial", colonial:"Colonial", scholarly:"Scholarly / scientific"
      })[role]);
    overview.append(
      createMeta("Native speakers", formatNumber(speakers)),
      createMeta("Second-language users", formatNumber(secondLanguageUsers)),
      createMeta("Functional roles", activeRoleNames.join(", ") || "None active"),
      createMeta("Native settlements", formatNumber((data.settlements || []).filter(item =>
        (languageSharesAtYear(item)[language.id] || 0) > 0.02).length)),
      createMeta("Functional-use settlements", formatNumber(functionalAreas.size)),
      createMeta("Language family", language.familyId || language.id),
      createMeta("Generation", String(language.generation || 0)),
      createMeta("Lexicon", formatNumber(lexicon.length) + " roots"),
      createMeta("Consonants", String((phonology.consonants || []).length)),
      createMeta("Vowels", String((phonology.vowels || []).length)),
      createMeta("Sound symbolism", Math.round((historicState?.soundSymbolism?.strength ?? language.soundSymbolism?.strength ?? 0) * 100) + "%"),
      createMeta("Word order", grammar.wordOrder || "—"),
      createMeta("Alignment", grammar.alignment || "—"),
      createMeta("Tense", grammar.tenseSystem || "—"),
      createMeta("Morphology", grammar.morphologyType || "—"),
      createMeta("Writing", writingSystem.status === "written" ? writingSystem.type : "oral")
    );
    bottomBody.append(overview);

    const addSection = (title, lines) => {
      const section = element("section", "atlas-civ-detail-section");
      section.append(element("strong", "atlas-civ-section-title", title));
      if (!lines.length) section.append(element("span", "atlas-civ-muted", "None recorded."));
      else for (const line of lines) section.append(element("span", "atlas-civ-detail-line", line));
      bottomBody.append(section);
    };
    const languageNameDetails = historicalNameDetails(language);
    const roleLines = Object.entries(historicRoles).filter(([, state]) => state?.status !== "inactive").map(([role, state]) => {
      const label = ({
        trade:"Trade lingua franca", administrative:"Administrative language",
        imperial:"Imperial language", colonial:"Colonial language", scholarly:"Scholarly / scientific language"
      })[role] || role;
      return label + " · " + (state?.status || "inactive") +
        " · " + formatNumber(state?.population || 0) + " functional users" +
        " · " + formatNumber((state?.settlementIds || []).length) + " settlements" +
        (state?.formedYear != null ? " · since " + civilizationYearLabel(state.formedYear) : "");
    });
    const roleHistoryLines = (language.roleHistory || []).filter(item => item.year <= currentYear)
      .slice(-10).reverse().map(item =>
        civilizationYearLabel(item.year) + " · " + item.summary
      );
    addSection("FUNCTIONAL USE & LINGUA FRANCAS", [
      "Native-speaker distribution is tracked separately from people using the language for trade, government or scholarship.",
      ...roleLines,
      ...roleHistoryLines
    ]);
    const culturalProfiles = culturesUsingLanguage(language).filter(culture => culture.formedYear == null || culture.formedYear <= currentYear)
      .map(culture => {
        const profile = culturalProfileAtYear(culture);
        const values = profile.values || {};
        const practices = profile.conventions || {};
        return entityName(culture) + " · " +
          (practices.honorificSystem || "ordinary") + " honorifics · " +
          (practices.addressMode || "contextual address") + " · " +
          (practices.publicGivenNameUse || "given-name use not recorded") + " · " +
          (practices.publicFamilyNameUse || "family-name use not recorded") +
          " · honour " + Math.round((values.honor || 0) * 100) + "%" +
          " · hierarchy " + Math.round((values.hierarchy || 0) * 100) + "%" +
          " · class " + Math.round((values.socialStratification || 0) * 100) + "%";
      });
    addSection("CULTURAL PRAGMATICS", [
      "A language does not impose one universal etiquette. Each society can develop its own address rules and taboos while sharing the same vocabulary and grammar.",
      ...culturalProfiles
    ]);
    addSection("LANGUAGE NAME", [
      "Story-facing romanization: " + (languageNameDetails.romanized || language.displayName),
      "IPA: /" + (languageNameDetails.ipa || "not recorded") + "/",
      languageNameDetails.nativeWritten ? "Native script: " + languageNameDetails.nativeWritten : ""
    ].filter(Boolean));
    addSection("SOUND SYMBOLISM", [
      "Rounded / fluid ideas: " + (historicState?.soundSymbolism?.roundAssociation || language.soundSymbolism?.roundAssociation || "probabilistic back-vowel association"),
      "Sharp / angular ideas: " + (historicState?.soundSymbolism?.sharpAssociation || language.soundSymbolism?.sharpAssociation || "probabilistic high-front-vowel association"),
      "This is a learned bias, not a rule that every word must obey."
    ]);
    addSection("PHONOLOGICAL INVENTORY", [
      "Consonants: " + (phonology.consonants || []).join("  "),
      "Vowels: " + (phonology.vowels || []).join("  "),
      "Tones: " + ((phonology.tones || []).join(" / ") || "No lexical tone recorded"),
      "Stress: " + (phonology.stress || "unfixed"),
      "Diphthongs: " + ((phonology.diphthongs || []).join(" · ") || "None recorded"),
      "Voicing contrast: " + (phonology.voicingContrast ? (phonology.voicingPairs || []).map(pair => pair.join(" ~ ")).join(", ") : "No paired voiced/voiceless phonemes") +
        ((phonology.voicedAllophones || []).length ? " · allophonic pairs: " + phonology.voicedAllophones.map(pair => pair.join(" ~ ")).join(", ") : ""),
      "Vowel symmetry: " + (phonology.vowelSymmetry?.pattern || "not recorded"),
      "Vowel length: " + (phonology.vowelLength || "not contrastive"),
      "Phonation: " + (phonology.phonation || "none"),
      "Syllable patterns: " + ((historicState?.phonotactics?.syllablePatterns || language.phonotactics?.syllablePatterns || []).join(", ") || "—")
    ]);
    const writtenVowels = (phonology.vowels || []).filter(vowel =>
      !(writingSystem.omittedVowels || []).includes(vowel));
    const vowelGlyphCount = new Set(writtenVowels.map(vowel =>
      writingSystem.graphemeMap?.[vowel] || vowel
    )).size;
    const vowelWritingSummary = writingSystem.status !== "written" ? "" :
      writingSystem.type === "logographic"
        ? "This script writes meanings directly; it does not encode vowel phonemes." :
      writingSystem.type === "logographic-phonetic"
        ? "Word signs carry meaning; phonetic complements provide pronunciation clues." :
      writingSystem.type === "logosyllabic"
        ? "The script combines word signs with syllable signs; vowels are encoded inside syllabic readings." :
      writingSystem.type === "syllabary"
        ? "Vowels are bundled into syllable signs rather than written as independent vowel letters." :
      writingSystem.type === "abjad"
        ? writingSystem.vowelRepresentation === "none"
          ? "Vowels are normally omitted; readers infer them from consonants and context."
          : "Vowels are selectively marked rather than represented consistently as full letters." :
      writingSystem.type === "abugida"
        ? "Consonant signs carry the inherent vowel /" + (writingSystem.inherentVowel || "a") +
          "/; other vowel qualities use marks." :
        "Vowel inventory: " + (phonology.vowels || []).length + " IPA sounds · " +
          vowelGlyphCount + " distinct vowel signs; mergers and omissions can make these counts differ.";
    addSection("WRITING SYSTEM & ORTHOGRAPHY", [
      writingSystem.status === "written" ? "Type: " + writingSystem.type : "No indigenous writing system yet; language is transmitted orally.",
      writingSystem.status === "written" ? "Style: " + (writingSystem.style || "—") : "",
      writingSystem.status === "written" ? "Direction: " + (writingSystem.direction || "—") : "",
      writingSystem.status === "written" ? "Adopted/invented: " + civilizationYearLabel(writingSystem.adoptedYear) : "",
      writingSystem.status === "written" ? "Vowel representation: " + (writingSystem.vowelRepresentation || "—") : "",
      writingSystem.type === "abugida" ? "Inherent vowel: /" + writingSystem.inherentVowel + "/" : "",
      writingSystem.status === "written" ? "Voicing representation: " + (writingSystem.voicingRepresentation || "—") : "",
      writingSystem.status === "written" ? "Consonant glyph pairing: " + (writingSystem.mirrorVoicedPairs ? "voiced/voiceless pairs are mirrored" : "independent glyphs or merged contrasts") : "",
      writingSystem.status === "written" ? "Vowel glyph symmetry: " + (writingSystem.vowelGlyphSymmetry || "—") : "",
      writingSystem.status === "written" ? "Vowel sounds without their own letter: " + ((writingSystem.omittedVowels || []).join(", ") || "none recorded") : "",
      writingSystem.status === "written" ? "Vowel mergers: " + ((writingSystem.vowelMergers || []).map(pair => pair.join(" / ")).join(", ") || "none recorded") : "",
      vowelWritingSummary,
      writingSystem.status === "written" ? "Orthographic depth: " + (writingSystem.orthographicDepth || "—") : "",
      writingSystem.status === "written" ? "Diphthongs: " + (writingSystem.diphthongTreatment || "two-vowel sequences") : "",
      writingSystem.status === "written" ? "Writing medium: " + (writingSystem.writingMedium || "—") : "",
      writingSystem.borrowedFromLanguageId
        ? "Borrowed from: " + ((data.languages || []).find(item => item.id === writingSystem.borrowedFromLanguageId)?.displayName || writingSystem.borrowedFromLanguageId)
        : writingSystem.status === "written" ? "Origin: locally developed" : "",
      "IPA is the pronunciation record. Romanization is the English-facing story spelling; native writing is a separate layer.",
      ...(writingSystem.scriptHistory || []).filter(item => item.year <= currentYear).slice(-5).map(item => civilizationYearLabel(item.year) + " · " + item.summary)
    ].filter(Boolean));
    addSection("GRAMMAR & SYNTAX", [
      "Basic clause order: " + (grammar.wordOrder || "—"),
      "Adpositions: " + (grammar.adposition || "—"),
      "Adjective order: " + (grammar.adjectiveOrder || "—"),
      "Genitive order: " + (grammar.genitiveOrder || "—"),
      "Demonstratives: " + (grammar.determinerOrder || "—"),
      "Numerals: " + (grammar.numeralOrder || "—"),
      "Relative clauses: " + (grammar.relativeClauseOrder || "—"),
      "Alignment: " + (grammar.alignment || "—"),
      "Argument marking: " + (grammar.argumentMarking || "—"),
      "Case system: " + (grammar.caseSystem || "—") + " · strategy: " + (grammar.caseStrategy || "—"),
      "Possession: " + (grammar.possessiveStrategy || "—"),
      "Locatives: " + (grammar.locativeStrategy || "—"),
      "Number: " + (grammar.numberSystem || "—") + " · classifiers: " + (grammar.classifierSystem || "none"),
      "Tense: " + (grammar.tenseSystem || "—"),
      "Aspect: " + (grammar.aspectSystem || "—"),
      "Mood: " + (grammar.moodSystem || "—"),
      "Evidentiality: " + (grammar.evidentialSystem || "none"),
      "Agreement: " + (grammar.agreement || "—"),
      "Morphological locus: " + (grammar.morphologicalLocus || "—"),
      "Affix preference: " + (grammar.affixPreference || "—"),
      "Derivation: " + ((grammar.derivationalProcesses || []).join(", ") || "—"),
      "Negation: " + (grammar.negationStrategy || grammar.negation || "—"),
      "Questions: " + (grammar.questionStrategy || "—") + " · " + (grammar.whStrategy || "—"),
      "Clause linking: " + (grammar.clauseLinking || "—")
    ]);
    addSection("GRAMMATICAL MARKERS", (grammar.markers || []).map(item =>
      item.feature + " · " + item.attachment + " · " + item.ipa +
      " · from “" + (item.derivedFromConcept || "unknown") + "”"
    ));
    const exampleLanguage = historicState ? {
      ...language, phonology, grammar,
      writingSystem,
      phonotactics: historicState.phonotactics || language.phonotactics,
      lexicon: Object.fromEntries(lexicon.map(word => [word.concept, word]))
    } : language;
    const example = makeLanguageExample(exampleLanguage, ["person", "go", "place"]);
    addSection("EXAMPLE CLAUSE", [
      "Romanized: " + (example.romanized || example.spelling || "—"),
      "IPA: /" + (example.ipa || "") + "/",
      example.nativeWritten ? "Native script: " + example.nativeWritten : "",
      example.gloss || "",
      "Word order: " + (example.wordOrder || "—")
    ].filter(Boolean));
    const phraseExamples = makeNounPhraseExample(exampleLanguage);
    const showPhrase = (label, value) => label + ": " + (value.romanized || "—") +
      " · /" + (value.ipa || "") + "/" + (value.nativeWritten || "");
    addSection("NAME GRAMMAR EXAMPLES", [
      showPhrase("Big Mountain", phraseExamples.adjective),
      showPhrase("Giant's Foot", phraseExamples.genitive),
      showPhrase("Village at the Foot of the Giant", phraseExamples.locative),
      "Adjective order: " + phraseExamples.descriptions.adjective +
        " · Genitive order: " + phraseExamples.descriptions.genitive +
        " · Adposition: " + phraseExamples.descriptions.adposition
    ]);
    const wordRows = lexicon.map(word =>
      (word.romanized || word.spelling) + "  /" + word.ipa + "/  ·  " + word.concept +
      (word.nativeWritten ? " · script: " + word.nativeWritten : "") +
      " · " + word.category + " · sound class: " + (word.semanticClass || "neutral") +
      (word.orthographyMode === "foreign-etymological" ? " · donor spelling retained" :
        word.orthographyMode === "phoneticized-loan" ? " · loan respelled phonetically" : "") +
      (word.borrowedFrom ? " · loan" : "")
    );
    addSection("LEXICON · WORDS & MEANINGS", wordRows);
    addSection("SOUND CHANGES", (language.soundChanges || []).filter(item => item.year <= currentYear).slice(-12).reverse().map(item =>
      civilizationYearLabel(item.year) + " · " + item.label + " · " + item.affectedWords + " words"
    ));
    addSection("LANGUAGE CONTACT", (language.loans || []).filter(item => item.year <= currentYear).slice(-10).reverse().map(item =>
      civilizationYearLabel(item.year) + " · “" + item.concept + "” borrowed from " +
      ((data.languages || []).find(other => other.id === item.donorLanguageId)?.displayName || item.donorLanguageId)
    ));
    const parent = (data.languages || []).find(item => item.id === language.parentId);
    addSection("LANGUAGE FAMILY", [
      parent ? "Descended from: " + entityName(parent) : "Root language",
      "Descendants: " + (data.languages || []).filter(item =>
        item.parentId === language.id && item.formedYear <= currentYear
      ).map(item => entityName(item)).join(", "),
      "Ancestors: " + (language.ancestorIds || []).map(id =>
        entityName((data.languages || []).find(item => item.id === id))).join(", ")
    ].filter(Boolean));
    addSection("HISTORICAL DEVELOPMENT", (language.history || []).filter(item => item.year <= currentYear).slice(-14).reverse().map(item =>
      civilizationYearLabel(item.year) + " · " + (item.summary || item.type || "Language change")
    ));
  }
  function renderDetails() {
    if (!data || destroyed) return;
    if (currentView === "Cultures" && selectedCultureId) {
      const culture = (data.cultures || []).find(item => item.id === selectedCultureId);
      if (culture) {
        if (bottomTitle) bottomTitle.textContent = "CULTURAL DETAILS";
        renderCultureDetails(culture);
        return;
      }
    }
    if (currentView === "Languages" && selectedLanguageId) {
      const language = (data.languages || []).find(item => item.id === selectedLanguageId);
      if (language) {
        if (bottomTitle) bottomTitle.textContent = "LANGUAGE DETAILS";
        if (currentYear < language.formedYear) {
          bottomBody.replaceChildren(element("p", "atlas-civ-empty",
            entityName(language) + " had not yet emerged in " + civilizationYearLabel(currentYear) + "."));
          return;
        }
        renderLanguageDetails(language);
        return;
      }
    }
    if (bottomTitle) bottomTitle.textContent = "SETTLEMENT DETAILS";
    bottomBody.replaceChildren();
    const settlement = selectedSettlement();
    if (!settlement) {
      bottomBody.append(element("p", "atlas-civ-empty", "Select a settlement on the map or in the structure panel."));
      return;
    }
    const snapshot = civilizationSnapshot(settlement, currentYear) || {};
    const header = element("div", "atlas-civ-detail-header");
    header.append(element("div", "atlas-civ-detail-name", entityName(settlement)));
    header.append(element("span", "atlas-civ-tag", developmentLabel(snapshot.population ?? settlement.population)));
    if (settlement.nameRecord?.provisional) {
      header.append(element("span", "atlas-civ-tag", "NAME PROVISIONAL"));
    }
    bottomBody.append(header);

    const overview = element("div", "atlas-civ-detail-grid");
    overview.append(
      createMeta("Year", civilizationYearLabel(currentYear)),
      createMeta("Population", formatNumber(snapshot.population ?? settlement.population)),
      createMeta("Food produced", formatCompact(snapshot.foodProduction ?? settlement.food.production)),
      createMeta("Food demand", formatCompact(snapshot.foodDemand ?? settlement.food.demand)),
      createMeta("Food stores", formatCompact(snapshot.foodStores ?? settlement.food.stores)),
      createMeta("Wealth", formatCompact(snapshot.wealth ?? settlement.economy.wealth)),
      createMeta("Trade volume", formatCompact(snapshot.tradeVolume ?? settlement.economy.tradeVolume)),
      createMeta("Avg. technology", (snapshot.technologyAverage ?? 0).toFixed(1) + " / 100")
    );
    bottomBody.append(overview);

    const addSection = (title, lines) => {
      const section = element("section", "atlas-civ-detail-section");
      section.append(element("strong", "atlas-civ-section-title", title));
      if (!lines.length) section.append(element("span", "atlas-civ-muted", "None recorded."));
      else for (const line of lines) section.append(element("span", "atlas-civ-detail-line", line));
      bottomBody.append(section);
    };
    const cultureShares = cultureSharesAtYear(settlement);
    const cultures = (data.cultures || []).filter(item => (cultureShares[item.id] || 0) > 0.02)
      .sort((a, b) => (cultureShares[b.id] || 0) - (cultureShares[a.id] || 0))
      .map(item => entityName(item) + " · " + Math.round(cultureShares[item.id] * 100) + "%");
    const polity = (data.polities || []).find(item => item.id === polityAtYear(settlement));
    const religions = (data.religions || []).filter(item => religionsAtYear(settlement).includes(item.id))
      .map(item => entityName(item));
    addSection("CULTURAL COMPOSITION", cultures);
    const founder = (data.people || []).find(item => item.id === settlement.founderPersonId);
    const founderNameDetails = historicalNameDetails(founder);
    addSection("FOUNDING FIGURE", founder ? [
      entityName(founder) + " · " + (data.environmentalInputs.speciesCatalog || []).find(item => item.id === founder.speciesId)?.name,
      founderNameDetails.ipa ? "IPA: /" + founderNameDetails.ipa + "/" : "",
      founderNameDetails.nativeWritten ? "Native script: " + founderNameDetails.nativeWritten : "",
      founder.nameRecord?.culturalNameEtiquette?.publicGivenNameUse
        ? "Public naming etiquette: " + founder.nameRecord.culturalNameEtiquette.publicGivenNameUse
        : "",
      founder.nameRecord?.culturalNameEtiquette?.formalAddress
        ? "Formal address: " + founder.nameRecord.culturalNameEtiquette.formalAddress
        : "",
      founder.nameRecord?.culturalNameEtiquette?.formalNameStructure
        ? "Name structure: " + founder.nameRecord.culturalNameEtiquette.formalNameStructure
        : "",
      founder.nameRecord?.culturalNameEtiquette?.familyNameUse
        ? "Family-name use: " + founder.nameRecord.culturalNameEtiquette.familyNameUse
        : "",
      civilizationYearLabel(founder.birthYear) + " – " + civilizationYearLabel(founder.deathYear)
    ].filter(Boolean) : []);
    const settlementNameDetails = historicalNameDetails(settlement);
    addSection("SETTLEMENT NAME ORIGIN", [
      settlement.namingMechanism || settlement.nameRecord?.specification?.kind || "unknown",
      settlementNameDetails.literalMeaning ||
        settlement.nameRecord?.specification?.literalMeaning || "Meaning not recorded",
      "Story-facing romanization: " + (settlementNameDetails.romanized || entityName(settlement)),
      settlementNameDetails.ipa ? "IPA: /" + settlementNameDetails.ipa + "/" : "",
      settlementNameDetails.nativeWritten ? "Native script: " + settlementNameDetails.nativeWritten : "",
      settlement.nameRecord?.specification?.relatedPersonId ? "Named in relation to " + entityName((data.people || []).find(item => item.id === settlement.nameRecord.specification.relatedPersonId)) : ""
    ].filter(Boolean));
    const knownToponymVariants = (settlement.toponymVariants || [])
      .filter(item => item.firstUsedYear <= currentYear)
      .sort((a,b) => a.firstUsedYear - b.firstUsedYear);
    addSection("NAME HISTORY & ALTERNATE NAMES", [
      ...(settlement.toponymHistory || []).filter(item => item.year <= currentYear)
        .slice(-8).map(item => civilizationYearLabel(item.year) + " · " + item.from + " → " + item.to + " · " + item.reason),
      ...knownToponymVariants.slice(-10).map(item => {
        const language = (data.languages || []).find(value => value.id === item.languageId);
        const officialAtSelectedDate = item.firstUsedYear <= currentYear &&
          (item.officialUntilYear == null || currentYear < item.officialUntilYear);
        const status = officialAtSelectedDate ? "official name at this date" :
          item.officialUntilYear != null && currentYear >= item.officialUntilYear
            ? "formerly official" : item.role || "alternate name";
        return (item.romanized || item.displayName) + " · " + status +
          (language ? " · " + entityName(language) : "") +
          " · since " + civilizationYearLabel(item.firstUsedYear) +
          (item.officialUntilYear != null ? " · until " + civilizationYearLabel(item.officialUntilYear) : "");
      })
    ]);
    const presentCultureIds = Object.entries(cultureShares).filter(([, share]) => share > 0.02).map(([id]) => id);
    const localLanguageUse = languageUseAtYear(settlement);
    addSection("LANGUAGES & SECOND-LANGUAGE USE", (data.languages || []).filter(language =>
      presentCultureIds.includes(language.originatingCultureId) ||
      (languageSharesAtYear(settlement)[language.id] || 0) > 0.02 ||
      languageFunctionalStrength(settlement, language.id) > 0.04
    ).map(language => {
      const nativeShare = languageSharesAtYear(settlement)[language.id] || 0;
      const use = localLanguageUse[language.id] || {};
      const roles = Object.entries(use).filter(([, strength]) => strength > 0.04)
        .map(([role]) => ({
          trade:"trade", administrative:"administration",
          imperial:"imperial administration", colonial:"colonial administration", scholarly:"scholarship"
        })[role]);
      return entityName(language) + (nativeShare > 0.02
        ? " · native speech " + Math.round(nativeShare * 100) + "%"
        : " · second-language use") +
        (roles.length ? " · " + roles.join(", ") : "");
    }));
    addSection("POLITICAL AFFILIATION", polity ? [entityName(polity) + " · " + polity.authority] : []);
    addSection("RELIGIOUS TRADITIONS", religions);
    const cohorts = cohortCompositionAtYear(settlement, currentYear);
    const populationAtYear = Math.max(1, snapshot.population ?? settlement.population);
    addSection("SPECIES POPULATIONS", cohorts.map(item =>
      (item.speciesName || (data.environmentalInputs.speciesCatalog || []).find(species => species.id === item.speciesId)?.name || item.speciesId) +
      " · " + formatNumber(item.count) + " · " + Math.round(item.count / populationAtYear * 100) + "%"
    ));
    addSection("LOCAL BIOLOGY", [
      ...(settlement.geography.localBiology.plants || []).map(item =>
        (item.domesticationStatus === "domesticated" ? "Cultivated plant: " : "Wild plant: ") + item.name),
      ...(settlement.geography.localBiology.animals || []).map(item =>
        (item.domesticationStatus === "domesticated" ? "Domesticated animal: " :
          item.uses.length || item.selectionGoals.length ? "Domestication candidate: " : "Wild fauna: ") + item.name)
    ]);
    const localResources = resourceStateAtYear(settlement, currentYear);
    addSection("LOCAL RESOURCES", Object.entries(localResources).map(([id, item]) =>
      item.name + " · " + item.group + " · " + Math.round((item.strength || 0) * 100) +
      "% occurrence · reserve " + formatCompact(item.reserve) + " · stock " + formatCompact(item.stock)
    ));
    addSection("MAGICAL MATERIALS", (settlement.magicalMaterials || []).map(item =>
      item.name + " · " + Math.round(item.strength * 100) + "% modeled concentration"
    ));
    addSection("TECHNOLOGY", Object.entries(technologyAtYear(settlement, currentYear)).sort((a, b) => b[1] - a[1]).map(([domain, value]) =>
      domain.replace(/[A-Z]/g, letter => " " + letter.toLowerCase()) + " · " + value.toFixed(1)
    ));
    const occupationsAtYear = historyEntriesAt(settlement.occupationHistory, currentYear, settlement.occupations || {});
    const infrastructureAtYear = historyEntriesAt(settlement.infrastructureHistory, currentYear, settlement.infrastructure || {});
    addSection("OCCUPATIONS", Object.entries(occupationsAtYear).map(([name, count]) =>
      name.replace(/[A-Z]/g, letter => " " + letter.toLowerCase()) + " · " + formatNumber(count)
    ));
    addSection("TRADE CONNECTIONS", (settlement.tradePartners || []).map(id => settlementName(id)));
    addSection("NOMADIC POPULATIONS", (data.nomadicGroups || [])
      .filter(group => (group.associatedSettlementIds || []).includes(settlement.id))
      .map(group => entityName(group) + " · " + formatNumber(group.population) + " people"));
    addSection("INFRASTRUCTURE & INSTITUTIONS", [
      "Farmland catchment: " + formatNumber(settlement.catchment.areaKm2) + " km²",
      "Irrigation development: " + Math.round((infrastructureAtYear.irrigation || 0) * 100) + "%",
      "Road development: " + Math.round((infrastructureAtYear.roads || 0) * 100) + "%",
      ...(settlement.institutions || [])
    ]);
    if (settlement.innovations?.length) {
      addSection("RECORDED INNOVATIONS", settlement.innovations.slice(-8).reverse().map(item =>
        civilizationYearLabel(item.year) + " · " + item.domain + " · level " + item.level
      ));
    }
  }
  function speciesName(id) {
    const item = (data?.environmentalInputs?.speciesCatalog || []).find(species => species.id === id);
    return item?.name || id;
  }
  function viewDescription() {
    return ({
      Settlements: "Permanent communities, their population and local economic conditions.",
      Politics: "Political organizations and the settlements within their spheres of authority.",
      Cultures: "Cultural groups, social values and the language etiquette those values produce.",
      Languages: "Base colours show native speech; inset dots show second languages used for trade, government, colonization or scholarship.",
      Trade: "Modeled exchange routes between settlements.",
      People: "Founders and other historically significant individuals associated with settlements.",
      Economy: "Food balances, local production, wealth and resource specialization.",
      Resources: "Locally available mineral, biological and custom resources and their depletion.",
      Technology: "Local technological capabilities and centers of innovation.",
      Religion: "Religious traditions, their institutions and associated settlements."
    })[currentView] || "";
  }
  function setView(view) {
    if (!VIEWS.includes(view)) return;
    currentView = view;
    if (rightTitle) rightTitle.textContent = view.toUpperCase();
    if (bottomTitle) bottomTitle.textContent = view === "Languages" ? "LANGUAGE DETAILS" :
      view === "Cultures" ? "CULTURAL DETAILS" : "SETTLEMENT DETAILS";
    if (view !== "Languages") selectedLanguageId = null;
    if (view !== "Cultures") selectedCultureId = null;
    if (view === "Cultures" && !selectedCultureId) {
      selectedCultureId = (data?.cultures || []).find(culture =>
        visibleSettlements().some(settlement => (cultureSharesAtYear(settlement)[culture.id] || 0) > 0.02)
      )?.id || null;
    }
    renderMap();
    renderStructure();
    renderDetails();
  }

  function drawInitialPanels(message) {
    if (rightTitle) rightTitle.textContent = "CIVILIZATION";
    if (bottomTitle) bottomTitle.textContent = "SETTLEMENT DETAILS";
    rightBody.replaceChildren(element("p", "atlas-civ-loading", message));
    bottomBody.replaceChildren(element("p", "atlas-civ-empty", "Annual population, food, resource, trade and technology records will appear here."));
  }

  drawInitialPanels("Reading the Biosphere reconstruction, planetary resources and civilization records…");
  const [biosphere, resourceData, loaded] = await Promise.all([
    loadBiosphere(world.id, planet.id),
    WorldStorage.getPlanetResources(world.id, planet.id),
    WorldStorage.loadWorld(world.id)
  ]);
  const currentInputFingerprint = civilizationInputFingerprint({ planet, orogenResult, biosphere, resourceData });
  data = latestCheckpoint(loaded.checkpoints, planet.id);
  if (!data?.completed || data.inputFingerprint !== currentInputFingerprint ||
      !Array.isArray(data.settlements) || !data.settlements.length) {
    drawInitialPanels("Generating settlement geography and simulating 5,200 annual steps…");
    data = await generateCivilization({
      world, planet, orogenResult, historyData, biosphere, resourceData,
      onProgress: progress => {
        const message = progress.message || "Simulating civilization…";
        setStatus(message);
        const label = element("p", "atlas-civ-loading", message);
        const previous = rightBody.querySelector(".atlas-civ-loading");
        if (previous) previous.replaceWith(label);
        else rightBody.prepend(label);
      }
    });
    await WorldStorage.saveCheckpoint(world.id, "civilization", data);
  }
  if (data.settlements.length) selectedSettlementId = data.settlements
    .filter(item => item.status === "inhabited")
    .sort((a, b) => b.population - a.population)[0]?.id || data.settlements[0].id;

  overlay.addEventListener("click", event => {
    if (!data || destroyed) return;
    const bounds = overlay.getBoundingClientRect();
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    let nearest = null, best = 20;
    for (const settlement of visibleSettlements()) {
      const point = projectPoint(settlement.lon, settlement.lat, bounds.width, bounds.height, mapView);
      if (!point.inside) continue;
      const distance = Math.hypot(point.x - x, point.y - y);
      if (distance < best) { best = distance; nearest = settlement; }
    }
    if (nearest) setSelection(nearest.id);
  });
  function renderAll() {
    renderMap();
    renderStructure();
    renderDetails();
  }
  function resize() {
    if (destroyed) return;
    renderMap();
  }
  resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(mapCanvas);
  window.addEventListener("resize", resize);
  setView("Settlements");
  renderAll();
  setStatus("CIVILIZATION · " + civilizationYearLabel(currentYear) + " · " +
    formatNumber(data.summary?.population || 0) + " PEOPLE");

  return {
    data,
    setView,
    setMapOptions(options) {
      Object.assign(mapView, options || {});
      renderMap();
    },
    setYear(year) {
      currentYear = safeYear(year);
      renderAll();
      const summary = civilizationSummaryAtYear(data, currentYear);
      setStatus(civilizationYearLabel(currentYear) + " · " +
        formatNumber(summary.population) + " PEOPLE · " +
        summary.inhabitedSettlements + " SETTLEMENTS");
    },
    flush: async () => {},
    cleanup: async () => {
      if (destroyed) return;
      destroyed = true;
      resizeObserver?.disconnect();
      window.removeEventListener("resize", resize);
      overlay.remove();
    }
  };
}