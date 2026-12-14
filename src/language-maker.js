/* Historical language generation and change for Civilization. */
import {
  initializeLanguageSystems, refreshLanguageOrthography, nativeWrittenForm,
  realizeNamePhrase, evolveExtendedGrammar, maybeDevelopWritingSystem,
  LANGUAGE_SYSTEMS_VERSION
} from "./language-systems.js";
export const LANGUAGE_SCHEMA_VERSION = 6 + LANGUAGE_SYSTEMS_VERSION;

const VOWELS = ["i", "e", "a", "o", "u", "ə", "ɪ", "ɛ", "ɔ", "ʊ"];
const CONSONANTS = ["p", "b", "t", "d", "k", "g", "m", "n", "ŋ", "s", "z", "ʃ", "h", "l", "r", "w", "j", "f", "v", "x", "ʔ"];
const ROUND_VOWELS = ["o", "u", "ɔ", "ʊ"];
const SHARP_VOWELS = ["i", "e", "ɪ", "ɛ"];
const ROUND_CONSONANTS = ["m", "b", "w", "l", "n"];
const SHARP_CONSONANTS = ["k", "t", "p", "s", "ʃ"];
const SMALL_VOWELS = ["i", "ɪ", "e"];
const LARGE_VOWELS = ["a", "ɑ", "ɔ", "o", "u"];
const ROMAN = {
  "ŋ": "ng", "ʃ": "sh", "ʒ": "zh", "θ": "th", "ð": "dh", "ə": "e",
  "ɪ": "i", "ɛ": "e", "ɔ": "o", "ʊ": "u", "ʔ": "'", "x": "kh",
  "ɣ": "gh", "ɸ": "f", "β": "v", "ɲ": "ny", "j": "y", "ʎ": "ly",
  "ɾ": "r", "ɹ": "r", "ʰ": "h"
};
const STARTER_WORDS = [
  ["person", "noun", ["human", "social"], "neutral"],
  ["giant", "noun", ["large", "person", "mythic"], "large"],
  ["foot", "noun", ["body", "base", "below"], "neutral"],
  ["village", "noun", ["home", "community", "place"], "round"],
  ["mountain", "noun", ["landform", "large"], "large"],
  ["two", "number", ["count"], "neutral"],
  ["ancestor", "noun", ["kin", "past"], "round"],
  ["stay", "verb", ["position", "duration"], "round"],
  ["always", "adverb", ["habitual", "time"], "neutral"],
  ["begin", "verb", ["start", "time"], "sharp"],
  ["if", "particle", ["conditional"], "neutral"],
  ["at", "adposition", ["locative"], "neutral"],
  ["of", "particle", ["genitive"], "neutral"],
  ["with", "adposition", ["instrumental", "comitative"], "neutral"],
  ["from", "adposition", ["ablative"], "sharp"],
  ["before", "adverb", ["time"], "neutral"],
  ["after", "adverb", ["time"], "neutral"],
  ["inside", "adverb", ["locative"], "round"],
  ["outside", "adverb", ["locative"], "sharp"],
  ["water", "noun", ["liquid", "fluid", "round"], "round"],
  ["fire", "noun", ["heat", "light", "danger"], "sharp"],
  ["earth", "noun", ["ground", "place", "large"], "large"],
  ["stone", "noun", ["hard", "mineral", "sharp"], "sharp"],
  ["sky", "noun", ["above", "space", "large"], "large"],
  ["sun", "noun", ["light", "day", "large"], "large"],
  ["moon", "noun", ["night", "round", "light"], "round"],
  ["animal", "noun", ["living", "motion"], "neutral"],
  ["plant", "noun", ["living", "growth"], "round"],
  ["food", "noun", ["nourishment", "life"], "round"],
  ["home", "noun", ["shelter", "place", "round"], "round"],
  ["river", "noun", ["water", "flow", "long"], "round"],
  ["kin", "noun", ["family", "person"], "round"],
  ["go", "verb", ["motion", "travel"], "sharp"],
  ["come", "verb", ["motion", "approach"], "round"],
  ["eat", "verb", ["food", "action"], "neutral"],
  ["drink", "verb", ["water", "action"], "round"],
  ["see", "verb", ["perception", "eye"], "small"],
  ["make", "verb", ["action", "creation"], "neutral"],
  ["finish", "verb", ["completion", "ending", "action"], "sharp"],
  ["speak", "verb", ["voice", "communication"], "neutral"],
  ["give", "verb", ["transfer", "social"], "neutral"],
  ["big", "modifier", ["large", "size"], "large"],
  ["small", "modifier", ["small", "size"], "small"],
  ["round", "modifier", ["shape", "curved"], "round"],
  ["sharp", "modifier", ["shape", "angular"], "sharp"],
  ["one", "number", ["count"], "small"],
  ["many", "number", ["count", "plural"], "large"],
  ["not", "particle", ["negation"], "sharp"],
  ["and", "particle", ["coordination"], "neutral"],
  ["place", "noun", ["location"], "neutral"],
];
const ALIASES = {
  freshwater: ["water"], riverbank: ["river", "place"], coast: ["sea", "place"],
  sea: ["water"], shore: ["sea", "place"], headland: ["mountain", "place"],
  ore: ["stone"], ridge: ["mountain"], fertile: ["plant", "earth"],
  land: ["earth"], ground: ["earth"], high: ["mountain"], settlement: ["home"],
  community: ["person", "home"], council: ["leader", "person"], sacred: ["moon", "sky"],
  spring: ["water"], "fertile-ground": ["plant", "earth"], strength: ["leader", "body"],
  prosperity: ["good", "many"], might: ["big", "leader"], founder: ["person"],
  "personal-name": ["person"], remembered: ["know"], ancestor: ["kin"],
  founding: ["home"], "sea-passage": ["sea", "path"], "river-road": ["river", "path"],
  "trade-path": ["path", "give"], mobile: ["go"], population: ["person", "many"],
  speech: ["speak"], regional: ["place"], "personal-name": ["person"],
  mountain: ["big", "earth"], hill: ["earth", "big"], headland: ["earth", "big"],
  upland: ["earth", "big"], plain: ["earth", "place"], ridge: ["earth", "big"],
  tree: ["plant", "home"], forest: ["plant", "many"], path: ["go", "place"],
  leader: ["person", "big"], strength: ["big", "person"], prosperity: ["many", "food"],
  night: ["moon"], day: ["sun"], grain: ["plant", "food"], coastal: ["water", "place"],
  bend: ["river", "water"], ore: ["stone"], "fertile-ground": ["plant", "earth"]
};

function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, Number(value) || 0));
}
function hashString(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function makeRandom(seed) {
  let state = hashString(seed) || 1;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
function pick(array, random) {
  return array[Math.floor(random() * array.length)] ?? array[0];
}
function shuffle(array, random) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function romanize(ipa) {
  return Array.from(String(ipa || "")).map(symbol => ROMAN[symbol] || symbol).join("");
}
function properCase(value) {
  const text = String(value || "").replace(/[^a-zA-Z0-9'-]+/g, " ").trim();
  return text ? text.split(/\s+/).map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(" ") : "Unnamed";
}
function chooseInventory(random, source, minimum, maximum) {
  const count = minimum + Math.floor(random() * (maximum - minimum + 1));
  return shuffle(source, random).slice(0, count);
}
function chooseConsonantInventory(random) {
  const pairedSeries = shuffle([["p","b"],["t","d"],["k","g"],["s","z"],["f","v"]], random)
    .slice(0, 2 + Math.floor(random() * 3));
  const selected = [];
  for (const pair of pairedSeries) {
    if (random() < 0.68) selected.push(...pair);
    else selected.push(pair[Math.floor(random() * pair.length)]);
  }
  const sonorants = shuffle(["m","n","ŋ","l","r","w","j","h","x","ʔ"], random)
    .slice(0, 4 + Math.floor(random() * 3));
  const inventory = [...new Set([...selected, ...sonorants])];
  for (const item of shuffle(CONSONANTS, random)) {
    if (inventory.length >= 8 && random() < 0.55) break;
    if (!inventory.includes(item)) inventory.push(item);
  }
  return shuffle(inventory, random).slice(0, 13);
}
function normaliseWordConcept(value) {
  return String(value || "").toLowerCase().trim().replace(/[_\s]+/g, "-");
}
function vowelSet(language) {
  return new Set(language.phonology?.vowels || ["a", "i", "u"]);
}
function consonantSet(language) {
  return new Set(language.phonology?.consonants || ["p", "t", "k", "m", "n"]);
}
function chooseSound(language, role, meaning, random) {
  const inventory = role === "V" ? [...vowelSet(language)] : [...consonantSet(language)];
  const semantic = meaning || "neutral";
  const preferences = role === "V"
    ? semantic === "round" ? ROUND_VOWELS
      : semantic === "sharp" ? SHARP_VOWELS
      : semantic === "small" ? SMALL_VOWELS
      : semantic === "large" ? LARGE_VOWELS : []
    : semantic === "round" ? ROUND_CONSONANTS
      : semantic === "sharp" ? SHARP_CONSONANTS : [];
  const preferred = inventory.filter(item => preferences.includes(item));
  const symbolicStrength = clamp(language.soundSymbolism?.strength ?? 0.72, 0, 1);
  const preferenceChance = semantic === "neutral" ? 0.5 : 0.34 + symbolicStrength * 0.5;
  if (preferred.length && random() < preferenceChance) return pick(preferred, random);
  return pick(inventory, random);
}
function generateSyllable(language, semanticClass, random) {
  const pattern = pick(language.phonotactics?.syllablePatterns || ["CV", "CVC", "CV.CV"], random);
  return pattern.split(".").map(syllable => Array.from(syllable).map(role =>
    role === "D"
      ? pick(language.phonology?.diphthongs || [], random) || chooseSound(language, "V", semanticClass, random)
      : chooseSound(language, role, semanticClass, random)
  ).join("")).join("");
}
function generateForm(language, semanticClass = "neutral", random = makeRandom(language.id + ":" + semanticClass)) {
  const syllables = 1 + (random() < 0.28 ? 1 : 0);
  const pattern = language.phonotactics?.syllablePatterns || ["CV", "CVC", "CV.CV"];
  let form = "";
  for (let i = 0; i < syllables; i++) form += generateSyllable(language, semanticClass, random);
  if (!form) form = pick(vowelSet(language), random);
  return form;
}
function getWord(language, concept) {
  return language.lexicon?.[normaliseWordConcept(concept)] || null;
}
function addWord(language, concept, year, random, options = {}) {
  const key = normaliseWordConcept(concept);
  if (!key) return null;
  if (language.lexicon[key]) return language.lexicon[key];
  const template = STARTER_WORDS.find(item => item[0] === key);
  const semanticClass = options.semanticClass || template?.[3] || "neutral";
  let ipa = options.ipa || generateForm(language, semanticClass, random);
  const existing = new Set(Object.values(language.lexicon).map(word => word.ipa));
  for (let attempt = 0; existing.has(ipa) && attempt < 8; attempt++) ipa = generateForm(language, semanticClass, random);
  const word = {
    id: "lex-" + hashString(language.id + ":" + key).toString(16),
    concept: key, ipa, spelling: romanize(ipa), romanized: romanize(ipa), englishFriendly: romanize(ipa),
    nativeWritten: nativeWrittenForm(language, ipa, key), category: options.category || template?.[1] || "noun",
    semanticTags: [...(options.semanticTags || template?.[2] || [])],
    semanticClass, cognateId: options.cognateId || null,
    source: options.source || "native", borrowedFrom: options.borrowedFrom || null,
    createdYear: year, history: []
  };
  language.lexicon[key] = word;
  return word;
}
function updateInventoryFromLexicon(language) {
  const consonants = new Set(), vowels = new Set();
  for (const word of Object.values(language.lexicon || {})) {
    for (const symbol of Array.from(word.ipa || "")) {
      if (VOWELS.includes(symbol)) vowels.add(symbol);
      else if (CONSONANTS.includes(symbol) || "ɸβθðɣɲʎɾ".includes(symbol)) consonants.add(symbol);
    }
  }
  for (const symbol of language.phonology?.consonants || []) consonants.add(symbol);
  for (const symbol of language.phonology?.vowels || []) vowels.add(symbol);
  if (language.phonology) {
    language.phonology.consonants = [...consonants].sort();
    language.phonology.vowels = [...vowels].sort();
  }
}
function createProtoGrammar(random) {
  const wordOrder = pick(["SOV","SOV","SVO","SVO","VSO","VOS","OVS","OSV","flexible"], random);
  const postpositions = wordOrder === "SOV" ? random() < 0.78 : random() < 0.32;
  const adjectiveOrder = random() < 0.52 ? "adjective-noun" : "noun-adjective";
  const genitiveOrder = random() < 0.62 ? "genitive-noun" : "noun-genitive";
  return {
    stage: "proto", wordOrder, wordOrderFlexibility: wordOrder === "flexible" ? 0.72 : 0.2,
    clauseOrder: wordOrder, adposition: postpositions ? "postposition" : "preposition",
    adjectiveOrder, genitiveOrder,
    alignment: "unmarked", caseSystem: "none", caseMarkers: [],
    numberSystem: "singular-plural-optional", nounClasses: "none",
    tenseSystem: "unmarked", aspectSystem: random() < 0.55 ? "lexical" : "particle",
    agreement: "none", negation: random() < 0.5 ? "preverbal-particle" : "postverbal-particle",
    questionStrategy: random() < 0.5 ? "intonation" : "final-particle",
    relativeClauseOrder: random() < 0.5 ? "relative-noun" : "noun-relative",
    clauseLinking: "parataxis",
    morphologyType: "analytic-leaning",
    markers: [], constructions: [
      { id: "basic-clause", type: "clause", pattern: wordOrder, formedYear: null, stability: 0.8 },
      { id: "possession", type: "phrase", pattern: genitiveOrder, formedYear: null, stability: 0.65 },
      { id: "modification", type: "phrase", pattern: adjectiveOrder, formedYear: null, stability: 0.65 }
    ],
    history: []
  };
}
export function createProtoLanguage({
  id, seed, cultureId, sourcePopulationId, formedYear = -3399,
  speciesName = "People", populationName = "regional population"
}) {
  const random = makeRandom(String(seed || id) + ":proto-language");
  const consonants = chooseConsonantInventory(random);
  // Most proto-vowel inventories begin from a balanced vowel-space pattern;
  // a minority are intentionally asymmetric or add a central vowel.
  const vowelSystems = [
    ["i","a","u"], ["i","a","u"], ["i","a","u"],
    ["i","e","a","o","u"], ["i","e","a","o","u"],
    ["i","e","ɛ","a","ɔ","o","u"],
    ["i","ɪ","e","ɛ","a","ɔ","o","ʊ","u"],
    ["i","e","a","ə","o","u"], ["i","a","ə","u"],
    ["i","e","a","u"], ["i","a","o","u"], ["i","e","ɛ","a","u"], ["a","ə","u"]
  ];
  const vowels = [...pick(vowelSystems, random)];
  const patterns = shuffle(["CV", "CVC", "CV.CV", "CVCV", "CV.CVC", "CVC.CV"], random).slice(0, 3 + Math.floor(random() * 2));
  const grammar = createProtoGrammar(random);
  const language = {
    id: id || "language-" + hashString(seed || "proto").toString(16),
    seedKey: String(seed || id || "proto"),
    type: "language", schemaVersion: LANGUAGE_SCHEMA_VERSION,
    displayName: "Proto-language", nameRecord: null,
    familyId: id || "family-" + hashString(seed || "proto").toString(16),
    parentId: null, ancestorIds: [], generation: 0,
    originatingCultureId: cultureId || null, sourcePopulationId: sourcePopulationId || null,
    phonology: {
      consonants, vowels, tones: random() < 0.16 ? ["H", "L"] : [],
      stress: pick(["initial", "penultimate", "final", "unfixed"], random),
      sonorityPreference: pick(["rising-onset", "simple-onset", "mixed"], random),
      inventoryHistory: []
    },
    soundSymbolism: {
      strength: 0.55 + random() * 0.4,
      roundAssociation: "back-rounded vowels and sonorant or bilabial consonants",
      sharpAssociation: "high-front vowels and voiceless stop or fricative consonants"
    },
    phonotactics: {
      syllablePatterns: patterns,
      maxOnsetCluster: random() < 0.22 ? 2 : 1,
      maxCodaCluster: random() < 0.13 ? 2 : 1,
      wordInitialClusters: [], wordFinalClusters: [],
      compoundBoundary: random() < 0.7 ? "" : "ə"
    },
    grammar,
    lexicon: {}, grammaticalWords: {}, soundChanges: [],
    prestige: 0, speakerPopulation: 0, secondarySpeakerPopulation: 0,
    settlementIds: [], functionalSettlementIds: [], dialectIds: [],
    functionalRoles: {
      trade: { status:"inactive", strength:0, population:0, settlementIds:[], formedYear:null, lastActiveYear:null },
      colonial: { status:"inactive", strength:0, population:0, settlementIds:[], formedYear:null, lastActiveYear:null },
      administrative: { status:"inactive", strength:0, population:0, settlementIds:[], formedYear:null, lastActiveYear:null },
      imperial: { status:"inactive", strength:0, population:0, settlementIds:[], formedYear:null, lastActiveYear:null },
      scholarly: { status:"inactive", strength:0, population:0, settlementIds:[], formedYear:null, lastActiveYear:null }
    },
    roleHistory: [],
    status: "living", formedYear, lastAdvancedYear: formedYear,
    isolationGroups: {}, history: [], innovations: [], loans: [],
    writingSystem: { status: "oral", adoptedYear: null, scriptId: null },
    socialProfile: { isolation: 0.5, contact: 0, urbanity: 0, administrativeReach: 0 }
  };
  for (const [concept, category, tags, semanticClass] of STARTER_WORDS) {
    addWord(language, concept, formedYear, random, { category, semanticTags: tags, semanticClass });
  }
  initializeLanguageSystems(language, seed || id || "proto");
  refreshLanguageOrthography(language);
  language.snapshots = [makeLanguageSnapshot(language, formedYear)];
  language.phonology.inventoryHistory.push({
    year: formedYear, consonants: [...consonants], vowels: [...vowels], tones: [...language.phonology.tones]
  });
  language.history.push({
    year: formedYear, type: "language-emergence", stage: "proto",
    summary: "A small spoken vocabulary and an emerging set of sound and ordering conventions."
  });
  return language;
}
export function generateLanguageName(language, specification, context = {}) {
  if (!language) return null;
  const coordinateKey = context.coordinates
    ? Number(context.coordinates.lon).toFixed(3) + ":" + Number(context.coordinates.lat).toFixed(3) : "";
  const fromKey = context.fromCoordinates
    ? Number(context.fromCoordinates.lon).toFixed(3) + ":" + Number(context.fromCoordinates.lat).toFixed(3) : "";
  const toKey = context.toCoordinates
    ? Number(context.toCoordinates.lon).toFixed(3) + ":" + Number(context.toCoordinates.lat).toFixed(3) : "";
  const contextKey = [
    context.seedKey, context.worldSeed, coordinateKey, fromKey, toKey,
    context.speciesId, context.populationId, context.cultureId, context.role, context.entityType
  ].filter(Boolean).join(":");
  const random = makeRandom((language.seedKey || language.id) + ":" +
    JSON.stringify(specification?.semanticConcepts || []) + ":" + contextKey);
  const concepts = [...new Set((specification?.semanticConcepts || []).flatMap(raw => {
    const key = normaliseWordConcept(raw);
    if (language.lexicon[key]) return [key];
    if (ALIASES[key]) return ALIASES[key].filter(alias => language.lexicon[alias]);
    const parts = key.split("-").filter(part => language.lexicon[part]);
    return parts.length ? parts : [];
  }))].slice(0, 3);
  let forms = concepts.map(key => language.lexicon[key]?.ipa).filter(Boolean);
  if (!forms.length || specification?.kind === "personal") {
    const personal = generateForm(language, specification?.kind === "personal" ? "neutral" : "round", random);
    forms = [personal];
  }
  const kind = specification?.kind || "descriptive";
  if ((kind === "founder" || kind === "commemorative") && context.relatedPersonIPA) {
    forms = [context.relatedPersonIPA, ...forms.slice(-1)];
  } else if (kind === "commemorative") {
    const ancestor = language.lexicon.person?.ipa || generateForm(language, "neutral", random);
    if (!forms.includes(ancestor)) forms.unshift(ancestor);
  }
  let ipa = forms.join(language.phonotactics.compoundBoundary || "");
  if (forms.length > 1 && random() < 0.22 &&
      !(context.relatedPersonIPA && (kind === "founder" || kind === "commemorative"))) {
    ipa = forms[0] + generateForm(language, "neutral", random) + forms[1];
  }
  let phrase = null;
  if (kind === "founder" || kind === "commemorative") {
    const personIPA = context.relatedPersonIPA ||
      (kind === "commemorative" ? language.lexicon.kin?.ipa : null);
    if (personIPA) {
      const headConcept = concepts.at(-1) || "home";
      const possessorRomanized = properCase(romanize(personIPA));
      phrase = realizeNamePhrase(language, [], { structure: {
        type: "genitive",
        possessorForm: {
          concept: "personal-name", ipa: personIPA, romanized: possessorRomanized,
          nativeWritten: nativeWrittenForm(language, personIPA, "personal-name")
        },
        head: headConcept
      }});
    }
  } else if (kind !== "personal") {
    phrase = realizeNamePhrase(language, concepts, specification);
  }
  if (phrase?.ipa) ipa = phrase.ipa;
  let spelling = properCase(phrase?.romanized || romanize(ipa));
  if (!spelling || spelling === "Unnamed") spelling = "Name " + hashString(ipa).toString(36).slice(0, 4);
  const nativeWritten = phrase?.nativeWritten || nativeWrittenForm(language, ipa, null);
  const form = {
    languageId: language.id, ipa, spelling, romanized: spelling, englishFriendly: spelling,
    nativeWritten, kind: specification?.kind || "descriptive",
    formedYear: context.year ?? specification?.formedYear ?? null
  };
  specification.forms = [...(specification.forms || []).filter(item => item.languageId !== language.id), form];
  specification.status = "realised";
  return { ipa, romanized: spelling, englishFriendly: spelling, nativeWritten, form };
}
export function adaptFormToLanguage(ipa, language, random = makeRandom(language.id + ":" + ipa)) {
  const allowed = new Set([...(language.phonology?.consonants || []), ...(language.phonology?.vowels || [])]);
  const nearest = {
    "ʃ": ["s", "h"], "ʒ": ["z", "s"], "ŋ": ["n", "g"], "θ": ["t", "s"],
    "ð": ["d", "z"], "ɸ": ["f", "p"], "β": ["v", "b"], "ə": ["a", "e"],
    "ɣ": ["g", "h"], "ɲ": ["n", "j"], "ʎ": ["l", "j"], "ɾ": ["r", "l"],
    "ɔ": ["o", "a"], "ʊ": ["u", "o"], "ɪ": ["i", "e"], "ɛ": ["e", "a"]
  };
  return Array.from(String(ipa || "")).map(symbol => {
    if (allowed.has(symbol)) return symbol;
    const options = (nearest[symbol] || []).filter(item => allowed.has(item));
    return options.length ? pick(options, random) : pick([...allowed], random);
  }).join("");
}
const SOUND_RULES = [
  { id: "intervocalic-lenition", label: "Intervocalic stops weakened", detail: "Stops between vowels became fricatives.", probability: 1 },
  { id: "final-vowel-centralisation", label: "Final vowels centralised", detail: "Unstressed word-final vowels moved toward a central vowel.", probability: 1 },
  { id: "initial-s-aspiration", label: "Initial s weakened", detail: "Word-initial /s/ became /h/ in common speech.", probability: 0.78 },
  { id: "nasal-assimilation", label: "Nasal place assimilation", detail: "Nasals adapted to the place of a following stop.", probability: 0.8 },
  { id: "unstressed-vowel-loss", label: "Unstressed vowels reduced", detail: "Some unstressed vowels were lost between consonants.", probability: 0.7 },
  { id: "vowel-chain-shift", label: "Vowel system shifted", detail: "A common vowel moved into a neighbouring acoustic space.", probability: 0.72 },
  { id: "coda-simplification", label: "Coda clusters simplified", detail: "Complex final consonant sequences were reduced.", probability: 0.7 },
  { id: "rhotic-weakening", label: "Rhotic weakened", detail: "The rhotic became a tap or approximant.", probability: 0.55 }
];
function applySoundRuleToForm(ipa, ruleId, language, random) {
  const symbols = Array.from(String(ipa || ""));
  const vowels = new Set(language.phonology.vowels);
  if (ruleId === "intervocalic-lenition") {
    const map = { p: "ɸ", b: "β", t: "θ", d: "ð", k: "x", g: "ɣ" };
    for (let i = 1; i < symbols.length - 1; i++) if (vowels.has(symbols[i - 1]) && vowels.has(symbols[i + 1]) && map[symbols[i]]) symbols[i] = map[symbols[i]];
  } else if (ruleId === "final-vowel-centralisation") {
    if (symbols.length && vowels.has(symbols[symbols.length - 1]) && ["a", "e", "o"].includes(symbols[symbols.length - 1])) symbols[symbols.length - 1] = "ə";
  } else if (ruleId === "initial-s-aspiration") {
    if (symbols[0] === "s") symbols[0] = "h";
  } else if (ruleId === "nasal-assimilation") {
    for (let i = 0; i < symbols.length - 1; i++) {
      if (symbols[i] === "n" && ["k", "g", "x", "ɣ"].includes(symbols[i + 1])) symbols[i] = "ŋ";
    }
  } else if (ruleId === "unstressed-vowel-loss") {
    for (let i = 1; i < symbols.length - 1; i++) {
      if (vowels.has(symbols[i]) && !vowels.has(symbols[i - 1]) && !vowels.has(symbols[i + 1]) && random() < 0.22) symbols[i] = "";
    }
  } else if (ruleId === "vowel-chain-shift") {
    const shift = { i: "e", e: "ɛ", a: "ɔ", o: "u", u: "ʊ" };
    for (let i = 0; i < symbols.length; i++) if (shift[symbols[i]]) symbols[i] = shift[symbols[i]];
  } else if (ruleId === "coda-simplification") {
    if (symbols.length > 2 && !vowels.has(symbols[symbols.length - 1]) && !vowels.has(symbols[symbols.length - 2])) symbols.splice(-2, 1);
  } else if (ruleId === "rhotic-weakening") {
    for (let i = 0; i < symbols.length; i++) if (symbols[i] === "r") symbols[i] = "ɾ";
  }
  return symbols.join("") || String(ipa || "");
}
export function applySoundChangeToForm(ipa, changeId, language, seed = "") {
  const random = makeRandom((language?.seedKey || language?.id || "language") + ":" + changeId + ":" + seed);
  const changed = applySoundRuleToForm(ipa, changeId, language, random);
  const spelling = properCase(romanize(changed));
  return { ipa: changed, spelling, romanized: spelling, englishFriendly: spelling };
}
function applySoundChange(language, year, random, context) {
  const weights = SOUND_RULES.map(rule => {
    const weight = rule.probability *
      (rule.id === "unstressed-vowel-loss" ? 0.5 + context.urbanity * 0.7 : 1) *
      (rule.id === "rhotic-weakening" ? 0.7 + context.contact * 0.5 : 1);
    return { rule, weight };
  });
  const total = weights.reduce((sum, item) => sum + item.weight, 0);
  let roll = random() * total, selected = weights[0].rule;
  for (const item of weights) { roll -= item.weight; if (roll <= 0) { selected = item.rule; break; } }
  let changed = 0;
  for (const word of Object.values(language.lexicon)) {
    const next = applySoundRuleToForm(word.ipa, selected.id, language, random);
    if (next !== word.ipa) {
      word.history.push({ year, ipa: word.ipa, spelling: word.spelling });
      word.ipa = next;
      word.spelling = romanize(next);
      word.romanized = word.spelling;
      word.englishFriendly = word.spelling;
      changed++;
    }
  }
  for (const marker of Object.values(language.grammaticalWords || {})) {
    marker.ipa = applySoundRuleToForm(marker.ipa, selected.id, language, random);
  }
  if (changed) {
    language.soundChanges.push({ year, id: selected.id, label: selected.label, detail: selected.detail, affectedWords: changed });
    language.history.push({ year, type: "sound-change", changeId: selected.id, summary: selected.label, affectedWords: changed });
    updateInventoryFromLexicon(language);
    refreshLanguageOrthography(language, { preserveHistorical:true });
    language.phonology.inventoryHistory.push({
      year, consonants: [...language.phonology.consonants],
      vowels: [...language.phonology.vowels], tones: [...language.phonology.tones]
    });
    return selected;
  }
  return null;
}
const GRAMMAR_INNOVATIONS = [
  { feature: "past", source: "finish", category: "tense", label: "Past tense marking developed" },
  { feature: "future", source: "go", category: "tense", label: "Future marking developed" },
  { feature: "remote-past", source: "ancestor", category: "tense", label: "A remote-past distinction developed" },
  { feature: "progressive", source: "stay", category: "aspect", label: "Progressive aspect developed" },
  { feature: "habitual", source: "always", category: "aspect", label: "Habitual aspect developed" },
  { feature: "perfective", source: "finish", category: "aspect", label: "Perfective aspect developed" },
  { feature: "inceptive", source: "begin", category: "aspect", label: "Inceptive aspect developed" },
  { feature: "completive", source: "finish", category: "aspect", label: "Completive aspect developed" },
  { feature: "plural", source: "many", category: "number", label: "Plural marking developed" },
  { feature: "dual", source: "two", category: "number", label: "Dual marking developed" },
  { feature: "locative", source: "place", category: "case", label: "Locative marking developed" },
  { feature: "genitive", source: "kin", category: "case", label: "Genitive marking developed" },
  { feature: "possessive", source: "kin", category: "case", label: "Possessive marking developed" },
  { feature: "instrumental", source: "make", category: "case", label: "Instrumental marking developed" },
  { feature: "ablative", source: "from", category: "case", label: "Ablative marking developed" },
  { feature: "negation", source: "not", category: "polarity", label: "Negation became grammaticalised" },
  { feature: "question", source: "speak", category: "clause", label: "A dedicated question marker developed" },
  { feature: "conditional", source: "if", category: "mood", label: "Conditional mood marking developed" },
  { feature: "imperative", source: "go", category: "mood", label: "Imperative marking developed" },
  { feature: "evidential", source: "see", category: "evidentiality", label: "An evidential distinction developed" },
  { feature: "reportative", source: "speak", category: "evidentiality", label: "A reportative distinction developed" },
  { feature: "diminutive", source: "small", category: "derivation", label: "Diminutive derivation developed" },
  { feature: "augmentative", source: "big", category: "derivation", label: "Augmentative derivation developed" }
];
function grammaticalise(language, year, random, context) {
  const available = GRAMMAR_INNOVATIONS.filter(item => !language.grammar.markers.some(marker => marker.feature === item.feature));
  if (!available.length) return null;
  const innovation = pick(available, random);
  const source = getWord(language, innovation.source) || addWord(language, innovation.source, year, random);
  const preference = language.grammar.affixPreference || "mixed";
  const attachment = random() < 0.25 + context.urbanity * 0.25
    ? (preference === "prefix" ? "prefix" : preference === "suffix" ? "suffix" : pick(["prefix","suffix"], random))
    : pick(["particle","clitic","suffix","prefix","circumfix"], random);
  const marker = {
    id: "gram-" + hashString(language.id + ":" + innovation.feature).toString(16),
    feature: innovation.feature, category: innovation.category,
    ipa: attachment === "suffix" ? source.ipa.slice(-1) : attachment === "prefix" ? source.ipa.slice(0, 1) : source.ipa,
    spelling: source.spelling, attachment,
    parts: attachment === "circumfix" ? [source.ipa.slice(0,1), source.ipa.slice(-1)] : null,
    derivedFromConcept: innovation.source, formedYear: year,
    stage: "grammaticalising"
  };
  language.grammar.markers.push(marker);
  language.grammaticalWords[innovation.feature] = marker;
  if (innovation.category === "tense") {
    language.grammar.tenseSystem = language.grammar.markers.some(item => item.category === "tense" && item.feature !== innovation.feature)
      ? "multiple-grammatical-tenses" : innovation.feature + "-marked";
  }
  if (innovation.category === "number") {
    language.grammar.numberSystem = innovation.feature === "dual" ? "singular-dual-plural" : "singular-plural";
  }
  if (innovation.category === "case") {
    language.grammar.caseSystem = "developing";
    language.grammar.caseStrategy = attachment === "particle" ? "case-particles" : attachment + "s";
    language.grammar.caseMarkers.push(innovation.feature);
  }
  if (innovation.category === "aspect") language.grammar.aspectSystem = "grammaticalised";
  if (innovation.category === "polarity") {
    language.grammar.negation = attachment === "particle" ? "grammatical-particle" : "affix";
    language.grammar.negationStrategy = language.grammar.negation;
  }
  if (innovation.category === "mood") language.grammar.moodSystem = "grammaticalised";
  if (innovation.category === "evidentiality") language.grammar.evidentialSystem = "grammaticalised";
  if (innovation.feature === "question") language.grammar.questionStrategy = attachment === "particle" ? "final-particle" : "question-clitic";

  if (language.grammar.markers.filter(item => item.attachment !== "particle" && item.attachment !== "clitic").length >= 3 &&
      ["analytic","analytic-leaning"].includes(language.grammar.morphologyType)) {
    language.grammar.morphologyType = "agglutinative-leaning";
  }
  language.grammar.history.push({ year, feature: innovation.feature, attachment, source: innovation.source });
  language.history.push({ year, type: "grammaticalisation", feature: innovation.feature, summary: innovation.label });
  return innovation;
}
function evolveSyntax(language, year, random, context) {
  const grammar = language.grammar;
  const tracked = ["wordOrder", "adposition", "clauseLinking", "nounClasses", "agreement"];
  const before = Object.fromEntries(tracked.map(key => [key, grammar[key]]));
  const oldOrder = grammar.wordOrder;
  if (oldOrder === "SOV" && random() < 0.18 + context.contact * 0.14 + context.urbanity * 0.08) grammar.wordOrder = "SVO";
  else if (oldOrder === "SVO" && random() < 0.035 + context.contact * 0.05) grammar.wordOrder = pick(["VSO", "VOS", "flexible"], random);
  else if (["VSO","VOS","OVS","OSV"].includes(oldOrder) && random() < 0.025 + context.contact * 0.04) grammar.wordOrder = pick(["SOV","SVO","VSO","VOS","OVS","OSV"], random);
  else if (oldOrder === "flexible" && random() < 0.08 + context.urbanity * 0.12) grammar.wordOrder = pick(["SOV", "SVO"], random);
  if (grammar.wordOrder !== oldOrder) grammar.clauseOrder = grammar.wordOrder;
  if (grammar.adposition === "postposition" && random() < 0.04 + context.contact * 0.06) grammar.adposition = "preposition";
  else if (grammar.adposition === "preposition" && random() < 0.02 + context.isolation * 0.025) grammar.adposition = "postposition";
  if (grammar.clauseLinking === "parataxis" && context.urbanity > 0.3 && random() < 0.07) grammar.clauseLinking = "subordination";
  if (grammar.nounClasses === "none" && random() < 0.025 + context.contact * 0.015) grammar.nounClasses = pick(["animacy-classes", "shape-classes", "noun-gender"], random);
  if (grammar.agreement === "none" && context.population > 10000 && random() < 0.025) grammar.agreement = pick(["subject-agreement", "person-and-number-agreement"], random);
  const summaries = {
    wordOrder: "Basic clause order shifted.",
    adposition: "The language changed the position of adpositions.",
    clauseLinking: "A new strategy for joining clauses developed.",
    nounClasses: "A noun-class distinction developed.",
    agreement: "Grammatical agreement became more prominent."
  };
  for (const feature of tracked) {
    if (before[feature] === grammar[feature]) continue;
    const change = { year, feature, from: before[feature], to: grammar[feature] };
    grammar.history.push(change);
    language.history.push({
      year, type: "syntactic-change", ...change,
      summary: summaries[feature] || "A syntactic feature changed."
    });
  }
}
export function evolveLanguage(language, year, context = {}, seed = "language-change") {
  if (!language || language.status === "extinct") return [];
  const random = makeRandom(seed + ":" + (language.seedKey || language.id) + ":" + year + ":evolution");
  const population = Math.max(0, Number(context.population) || 0);
  const normalized = {
    population, isolation: clamp(context.isolation ?? language.socialProfile?.isolation ?? 0.5),
    contact: clamp(context.contact ?? language.socialProfile?.contact ?? 0),
    urbanity: clamp(context.urbanity ?? 0), administrativeReach: clamp(context.administrativeReach ?? 0),
    literacy: clamp(context.literacy ?? 0), prestige: clamp(context.prestige ?? 0)
  };
  language.speakerPopulation = population;
  language.prestige = normalized.prestige;
  language.socialProfile = normalized;
  const elapsed = Math.max(0, year - (language.lastAdvancedYear ?? year));
  const scale = Math.min(1.5, elapsed / 25);
  const events = [];
  const soundChance = clamp((0.018 + normalized.isolation * 0.035 + normalized.contact * 0.012 + normalized.urbanity * 0.012) * scale, 0, 0.20);
  if (random() < soundChance) {
    const change = applySoundChange(language, year, random, normalized);
    if (change) events.push({ type: "sound-change", changeId: change.id });
  }
  const grammarChance = clamp((0.012 + normalized.urbanity * 0.025 + normalized.administrativeReach * 0.018 + normalized.contact * 0.009) * scale, 0, 0.12);
  if (random() < grammarChance) {
    const innovation = grammaticalise(language, year, random, normalized);
    if (innovation) events.push({ type: "grammaticalisation", feature: innovation.feature });
  }
  const syntaxChance = clamp((0.01 + normalized.contact * 0.025 + normalized.urbanity * 0.008) * scale, 0, 0.10);
  if (random() < syntaxChance) evolveSyntax(language, year, random, normalized);
  language.grammar.stage = language.grammar.markers.length >= 3 ? "developing" : "proto";
  if (language.grammar.markers.length >= 6 && normalized.literacy > 0.2) language.grammar.stage = "established";
  const grammarChanges = evolveExtendedGrammar(language, year, normalized, seed);
  for (const change of grammarChanges) events.push({ type:"grammar-change", feature:change.feature });
  const writingChange = maybeDevelopWritingSystem(language, year, normalized, seed);
  if (writingChange) events.push({ type:"writing-system-emergence", scriptId:writingChange.id, scriptType:writingChange.type });
  if (writingChange) refreshLanguageOrthography(language);
  language.lastAdvancedYear = year;
  return events;
}
export function addLanguageConcept(language, concept, year, seed, options = {}) {
  const random = makeRandom(seed + ":" + (language.seedKey || language.id) + ":" + concept + ":" + year);
  return addWord(language, concept, year, random, options);
}
export function forkLanguage(parent, {
  id, year, seed, settlementIds = [], reason = "geographic isolation"
}) {
  const clone = JSON.parse(JSON.stringify(parent));
  clone.id = id || "language-" + hashString(parent.id + ":" + year + ":" + seed).toString(16);
  clone.type = "language";
  clone.parentId = parent.id;
  clone.ancestorIds = [...(parent.ancestorIds || []), parent.id];
  clone.generation = (parent.generation || 0) + 1;
  clone.familyId = parent.familyId || parent.id;
  clone.seedKey = (parent.seedKey || parent.id) + ":daughter:" + seed + ":" + year;
  clone.displayName = "Daughter language";
  clone.nameRecord = null;
  clone.settlementIds = [...settlementIds];
  clone.dialectIds = [];
  clone.formedYear = year;
  clone.lastAdvancedYear = year;
  clone.status = "living";
  clone.speakerPopulation = 0;
  clone.secondarySpeakerPopulation = 0;
  clone.functionalSettlementIds = [];
  clone.functionalRoles = Object.fromEntries(["trade", "administrative", "imperial", "colonial", "scholarly"].map(role => [
    role, { status:"inactive", strength:0, population:0, settlementIds:[], formedYear:null, lastActiveYear:null }
  ]));
  clone.roleHistory = [];
  clone.isolationGroups = {};
  clone.history = [...(clone.history || []), {
    year, type: "language-split", fromLanguageId: parent.id,
    summary: "A daughter language separated from its parent through " + reason + "."
  }];
  clone.snapshots = [];
  clone.soundChanges = [...(clone.soundChanges || [])];
  clone.innovations = [...(clone.innovations || [])];
  clone.loans = [...(clone.loans || [])];
  const random = makeRandom(seed + ":" + clone.id + ":daughter");
  const earlyChange = applySoundChange(clone, year, random, { isolation: 0.9, contact: 0.05, urbanity: 0.2 });
  if (earlyChange) clone.innovations.push({ year, type: "founder-sound-change", changeId: earlyChange.id });
  clone.snapshots.push(makeLanguageSnapshot(clone, year));
  parent.dialectIds = [...new Set([...(parent.dialectIds || []), clone.id])];
  parent.history.push({ year, type: "language-divergence", childLanguageId: clone.id, summary: "A daughter language began developing independently." });
  return clone;
}
export function borrowLexicalItem(receiver, donor, concept, year, strength = 0.5) {
  const key = normaliseWordConcept(concept);
  if (!receiver || !donor || receiver.id === donor.id || receiver.lexicon[key] || !donor.lexicon?.[key]) return null;
  const source = donor.lexicon[key];
  const random = makeRandom((receiver.seedKey || receiver.id) + ":" + (donor.seedKey || donor.id) + ":" + key + ":" + year);
  const adapted = adaptFormToLanguage(source.ipa, receiver, random);
  const word = addWord(receiver, key, year, random, {
    ipa: adapted, category: source.category,
    semanticTags: source.semanticTags,
    semanticClass: source.semanticClass,
    source: "loan", borrowedFrom: donor.id,
    cognateId: source.cognateId || source.id
  });
  if (!word) return null;
  word.borrowedFrom = donor.id;
  const spellingPolicy = receiver.writingSystem?.borrowedSpellingPolicy || "phoneticize";
  const preserveForeign = source.nativeWritten && (
    spellingPolicy === "preserve-source" ||
    (spellingPolicy === "mixed" && random() < 0.42)
  );
  if (preserveForeign) {
    word.foreignSpelling = source.nativeWritten;
    word.orthographicSource = donor.id;
    word.nativeWritten = source.nativeWritten;
    word.orthographyMode = "foreign-etymological";
  } else {
    word.orthographyMode = "phoneticized-loan";
    word.nativeWritten = nativeWrittenForm(receiver, adapted, key, word);
  }
  receiver.loans.push({ year, concept: key, donorLanguageId: donor.id, originalForm: source.ipa, adaptedForm: adapted,
    originalRomanized: source.romanized || source.spelling, originalNativeWritten: source.nativeWritten || null,
    orthographyMode: word.orthographyMode });
  receiver.history.push({ year, type: "lexical-borrowing", concept: key, donorLanguageId: donor.id, summary: "Borrowed a word for " + key + "." });
  return word;
}
export function makeLanguageSnapshot(language, year) {
  if (!language) return null;
  return {
    id: language.id, year, name: language.displayName,
    status: language.status || "living",
    formedYear: language.formedYear,
    familyId: language.familyId || language.id,
    stage: language.grammar?.stage || "proto",
    consonants: [...(language.phonology?.consonants || [])],
    vowels: [...(language.phonology?.vowels || [])],
    tones: [...(language.phonology?.tones || [])],
    wordOrder: language.grammar?.wordOrder,
    morphologyType: language.grammar?.morphologyType,
    caseSystem: language.grammar?.caseSystem,
    numberSystem: language.grammar?.numberSystem,
    tenseSystem: language.grammar?.tenseSystem,
    lexiconSize: Object.keys(language.lexicon || {}).length,
    soundChangeCount: (language.soundChanges || []).length,
    grammaticalMarkerCount: (language.grammar?.markers || []).length,
    loanCount: (language.loans || []).length,
    writingSystem: JSON.parse(JSON.stringify(language.writingSystem || { status:"oral" })),
    romanization: { system:"English-friendly Latin transliteration", note:"Romanized names are the story-facing form; IPA remains the pronunciation record." },
    parentId: language.parentId || null,
    generation: language.generation || 0,
    speakerPopulation: language.speakerPopulation || 0,
    secondarySpeakerPopulation: language.secondarySpeakerPopulation || 0,
    functionalSettlementIds: [...(language.functionalSettlementIds || [])],
    functionalRoles: JSON.parse(JSON.stringify(language.functionalRoles || {})),
    prestige: language.prestige || 0,
    soundSymbolism: {
      strength: language.soundSymbolism?.strength ?? 0.72,
      roundAssociation: language.soundSymbolism?.roundAssociation || "back-rounded vowels and sonorant or bilabial consonants",
      sharpAssociation: language.soundSymbolism?.sharpAssociation || "high-front vowels and voiceless stop or fricative consonants"
    },
    phonology: {
      consonants: [...(language.phonology?.consonants || [])],
      vowels: [...(language.phonology?.vowels || [])],
      tones: [...(language.phonology?.tones || [])],
      stress: language.phonology?.stress || "unfixed",
      voicingContrast: Boolean(language.phonology?.voicingContrast),
      voicingPairs: [...(language.phonology?.voicingPairs || [])],
      voicedAllophones: [...(language.phonology?.voicedAllophones || [])],
      vowelSymmetry: JSON.parse(JSON.stringify(language.phonology?.vowelSymmetry || {})),
      diphthongs: [...(language.phonology?.diphthongs || [])],
      vowelLength: language.phonology?.vowelLength || "non-contrastive",
      phonation: language.phonology?.phonation || "none"
    },
    phonotactics: {
      syllablePatterns: [...(language.phonotactics?.syllablePatterns || [])]
    },
    grammar: JSON.parse(JSON.stringify(language.grammar || {})),
    words: Object.values(language.lexicon || {}).map(word => ({
      concept: word.concept, ipa: word.ipa, spelling: word.spelling,
      romanized: word.romanized || word.spelling,
      englishFriendly: word.englishFriendly || word.romanized || word.spelling,
      nativeWritten: word.nativeWritten || null,
      foreignSpelling: word.foreignSpelling || null,
      orthographyMode: word.orthographyMode || null,
      orthographicSource: word.orthographicSource || null,
      category: word.category, semanticClass: word.semanticClass || "neutral",
      semanticTags: [...(word.semanticTags || [])], source: word.source,
      borrowedFrom: word.borrowedFrom || null, createdYear: word.createdYear
    }))
  };
}
export function makeLanguageExample(language, concepts = ["person", "go", "place"]) {
  if (!language) return { ipa: "", gloss: "" };
  const words = concepts.map(concept => getWord(language, concept) || getWord(language, "person")).filter(Boolean);
  const byConcept = Object.fromEntries(words.map(word => [word.concept, word]));
  const order = language.grammar?.wordOrder || "SOV";
  const subject = byConcept.person || words[0];
  const verb = byConcept.go || words[1] || words[0];
  const object = byConcept.place || words[2] || words[0];
  const sequence = order === "SVO" ? [subject, verb, object]
    : order === "VSO" ? [verb, subject, object]
    : order === "VOS" ? [verb, object, subject]
    : order === "OVS" ? [object, verb, subject]
    : order === "OSV" ? [object, subject, verb]
    : order === "flexible" ? [subject, object, verb]
    : [subject, object, verb];
  const tenseMarker = (language.grammar?.markers || []).find(item =>
    ["past","future","remote-past"].includes(item.feature));
  if (tenseMarker) {
    const marker = tenseMarker.ipa || "";
    const attachment = tenseMarker.attachment || "particle";
    const index = sequence.indexOf(verb);
    if (attachment === "prefix") {
      const spelling = (tenseMarker.spelling || marker) + (verb.romanized || verb.spelling);
      sequence[index] = { ...verb, ipa:marker + verb.ipa, spelling, romanized:spelling, englishFriendly:spelling };
    } else if (attachment === "suffix" || attachment === "circumfix") {
      const spelling = (verb.romanized || verb.spelling) + (tenseMarker.spelling || marker);
      sequence[index] = { ...verb, ipa:verb.ipa + marker, spelling, romanized:spelling, englishFriendly:spelling };
    }
    else sequence.push({ ipa:marker, spelling:tenseMarker.spelling || marker, romanized:tenseMarker.spelling || marker, concept:tenseMarker.feature });
  }
  return {
    ipa: sequence.map(item => item.ipa).join(" "),
    spelling: sequence.map(item => item.romanized || item.spelling).join(" "),
    romanized: sequence.map(item => item.romanized || item.spelling).join(" "),
    englishFriendly: sequence.map(item => item.englishFriendly || item.spelling).join(" "),
    nativeWritten: language.writingSystem?.status === "written"
      ? sequence.map(item => item.nativeWritten || nativeWrittenForm(language, item.ipa, item.concept, item)).join(" ")
      : null,
    gloss: sequence.map(item => item.concept.toUpperCase()).join(" "),
    wordOrder: order
  };
}
