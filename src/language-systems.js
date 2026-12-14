/* Phonology, orthography, noun-phrase realization, and extended grammatical change. */
export const LANGUAGE_SYSTEMS_VERSION = 11;

const GLYPHS = [
  "◉","◍","◎","◌","◇","◈","△","▽","□","▱","⌁","∿","⋔","⟐","⊙","⊖",
  "⊕","⌂","⌘","∴","∷","⋮","⋯","⟡","⊔","⊓","⋏","⋎","⋈","⟟","⟊","⟑",
  "⦿","⦾","◐","◑","◒","◓","◔","◕","◖","◗","▢","▣","▤","▥","▦","▧"
];
const PICTOGRAMS = {
  person:"♙", giant:"♟", water:"≋", river:"∿", sea:"≈", fire:"ϟ",
  earth:"⛰", mountain:"△", hill:"⌃", stone:"◆", sky:"☁", sun:"☼", moon:"☾",
  animal:"♜", plant:"♣", tree:"♠", forest:"♣♣", food:"✿", home:"⌂",
  village:"⌂⌂", foot:"⊓", go:"➤", come:"⇢", big:"⬆", small:"·",
  round:"○", sharp:"◇", one:"Ⅰ", two:"Ⅱ", many:"Ⅲ", at:"⌖", of:"∴",
  path:"⇢", boat:"⛵", script:"▤", metal:"⚒", grain:"✣", night:"☾", day:"☼"
};
const VOWEL_PAIRS = [["i","u"],["ɪ","ʊ"],["e","o"],["ɛ","ɔ"]];
const VOWEL_MIRROR_PAIRS = VOWEL_PAIRS;
const VOICING_PAIRS = [
  ["p","b"],["t","d"],["k","g"],["s","z"],["f","v"],["ʃ","ʒ"],["θ","ð"],["x","ɣ"]
];
const VOWEL_INFO = {
  i: { height:"close", backness:"front", rounded:false }, ɪ: { height:"near-close", backness:"near-front", rounded:false },
  e: { height:"close-mid", backness:"front", rounded:false }, ɛ: { height:"open-mid", backness:"front", rounded:false },
  a: { height:"open", backness:"central", rounded:false }, ɑ: { height:"open", backness:"back", rounded:false },
  ə: { height:"mid", backness:"central", rounded:false }, ɨ: { height:"close", backness:"central", rounded:false },
  u: { height:"close", backness:"back", rounded:true }, ʊ: { height:"near-close", backness:"near-back", rounded:true },
  o: { height:"close-mid", backness:"back", rounded:true }, ɔ: { height:"open-mid", backness:"back", rounded:true }
};
const GRAMMAR_SOURCES = [
  ["past","finish","tense"],["future","go","tense"],["remote-past","ancestor","tense"],
  ["progressive","stay","aspect"],["habitual","always","aspect"],["perfective","finish","aspect"],
  ["inceptive","begin","aspect"],["completive","finish","aspect"],
  ["plural","many","number"],["dual","two","number"],["diminutive","small","derivation"],
  ["augmentative","big","derivation"],["locative","place","case"],["genitive","kin","case"],
  ["possessive","kin","case"],["ergative","person","case"],["accusative","person","case"],
  ["instrumental","make","case"],["ablative","go","case"],["allative","come","case"],
  ["negation","not","polarity"],["question","speak","clause"],["conditional","if","mood"],
  ["imperative","go","mood"],["evidential","see","evidentiality"],["reportative","speak","evidentiality"],
  ["comparative","big","derivation"],["superlative","many","derivation"],["relative","person","clause"],
  ["topic","person","discourse"],["focus","see","discourse"],["classifier","one","number"]
];

function hash(value) {
  let h = 2166136261;
  for (const ch of String(value)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let state = hash(seed) || 1;
  return () => {
    state += 0x6D2B79F5;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}
function pick(items, random) { return items[Math.floor(random() * items.length)] ?? items[0]; }
function shuffle(items, random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function clamp(value, min = 0, max = 1) { return Math.max(min, Math.min(max, Number(value) || 0)); }
function glyphFor(seed, key) { return GLYPHS[hash(seed + ":" + key) % GLYPHS.length]; }
function pictogramFor(concept, seed) {
  const key = String(concept || "").toLowerCase().replace(/[_\s]+/g, "-");
  const base = PICTOGRAMS[key];
  if (!base) return glyphFor(seed, "pictogram:" + key);
  const variant = hash(seed + ":pictogram-variant:" + key) % 5;
  return variant === 0 ? base : variant === 1 ? "·" + base :
    variant === 2 ? base + "·" : variant === 3 ? "◌" + base : base + "◌";
}
function unique(values) { return [...new Set(values)]; }
function isVowel(symbol, phonology) {
  return (phonology?.vowels || []).includes(symbol) || Object.prototype.hasOwnProperty.call(VOWEL_INFO, symbol);
}
function isConsonant(symbol, phonology) { return (phonology?.consonants || []).includes(symbol); }
function romanizeSymbol(symbol) {
  return ({
    "ŋ":"ng","ʃ":"sh","ʒ":"zh","θ":"th","ð":"dh","ə":"uh","ɪ":"i","ɛ":"e",
    "ɔ":"aw","ʊ":"u","ʔ":"'","x":"kh","ɣ":"gh","ɸ":"f","β":"v","ɲ":"ny",
    "j":"y","ʎ":"ly","ɾ":"r","ɹ":"r","ɨ":"i"
  })[symbol] || symbol;
}
function tokenizeIPA(ipa) {
  return Array.from(String(ipa || ""));
}
function chooseMorphology(random) {
  const type = pick(["analytic","analytic","agglutinative","fusional","polysynthetic","mixed"], random);
  const locus = pick(["dependent-marking","head-marking","double-marking","little-marking"], random);
  const affixPreference = pick(["suffix","suffix","prefix","clitic","mixed"], random);
  return { type, locus, affixPreference };
}
function symmetricVowelDescription(vowels) {
  const set = new Set(vowels || []);
  const paired = VOWEL_PAIRS.filter(pair => pair.every(vowel => set.has(vowel)));
  const triangular = set.has("i") && set.has("a") && set.has("u") &&
    [...set].every(vowel => ["i","a","u","ə","ɨ"].includes(vowel)) &&
    paired.every(pair => pair[0] === "i" && pair[1] === "u");
  const adequatelyPaired = paired.length >= 2 &&
    paired.length * 2 / Math.max(1, set.size) >= 0.55;
  const pattern = triangular ? "triangular" : adequatelyPaired ? "paired-front-back" : "asymmetric";
  return {
    pattern, pairedFrontBack: paired,
    centralVowels: ["a","ɑ","ə","ɨ"].filter(vowel => set.has(vowel)),
    note: triangular ? "A compact high-front / low-central / high-back vowel triangle anchors the system." :
      adequatelyPaired ? "Front and back vowel qualities form multiple height-matched pairs." :
        "The inventory is asymmetrical or has only a limited set of front/back matches."
  };
}

export function initializeLanguageSystems(language, seed = "") {
  if (!language) return language;
  const random = rng(seed + ":" + language.id + ":linguistic-profile");
  const consonants = language.phonology?.consonants || [];
  const presentPairs = VOICING_PAIRS.filter(([voiceless, voiced]) =>
    consonants.includes(voiceless) && consonants.includes(voiced));
  const symmetricVowels = symmetricVowelDescription(language.phonology?.vowels || []);
  const availableDiphthongs = [
    ["a","i"],["a","u"],["e","i"],["o","u"],["ɔ","ɪ"],["ɛ","ʊ"],["i","a"],["u","a"]
  ].filter(pair => pair.every(vowel => (language.phonology?.vowels || []).includes(vowel)));
  const selectedDiphthongs = availableDiphthongs.filter(() => random() < 0.42).slice(0, 4);
  language.phonology ||= {};
  language.phonology.voicingContrast = presentPairs.length > 0 && random() < 0.82;
  language.phonology.voicingPairs = language.phonology.voicingContrast ? presentPairs : [];
  language.phonology.voicedAllophones = language.phonology.voicingContrast ? [] : presentPairs;
  language.phonology.vowelSymmetry = symmetricVowels;
  language.phonology.diphthongs = selectedDiphthongs.map(pair => pair.join(""));
  language.phonology.vowelLength = random() < 0.25 ? "contrastive" : "non-contrastive";
  language.phonology.phonation = random() < 0.12 ? pick(["breathy","creaky"], random) : "none";
  language.phonology.syllableWeight = pick(["mora-timed","stress-weighted","unrestricted"], random);
  language.phonotactics ||= {};
  if (selectedDiphthongs.length && random() < 0.7) {
    language.phonotactics.syllablePatterns = unique([...(language.phonotactics.syllablePatterns || []), "CVD"]);
  }
  language.grammar ||= {};
  const morphology = chooseMorphology(random);
  Object.assign(language.grammar, {
    subjectObjectOrder: language.grammar.wordOrder || "SOV",
    alignment: pick(["nominative-accusative","nominative-accusative","ergative-absolutive","active-stative","split-ergative","tripartite"], random),
    argumentMarking: pick(["word-order","case","adpositions","agreement","mixed"], random),
    caseStrategy: pick(["none","suffixes","prefixes","particles","clitics"], random),
    possessiveStrategy: pick(["genitive-word-order","possessive-suffix","possessive-particle","head-marking"], random),
    locativeStrategy: pick(["adposition","locative-case","locative-particle","serial-noun"], random),
    nounPhraseOrder: pick(["head-initial","head-final","mixed"], random),
    locativePhraseOrder: pick(["head-locative","locative-head"], random),
    determinerOrder: pick(["demonstrative-noun","noun-demonstrative"], random),
    numeralOrder: pick(["numeral-noun","noun-numeral"], random),
    classifierSystem: random() < 0.22 ? "classifiers" : "none",
    morphologyType: morphology.type,
    morphologicalLocus: morphology.locus,
    affixPreference: morphology.affixPreference,
    inflectionPositions: unique([morphology.affixPreference, "suffix"]),
    derivationalProcesses: pick([["compounding","suffixation"],["prefixation","suffixation"],["reduplication","compounding"],["infixation","suffixation"]], random),
    tenseSystem: !language.grammar.tenseSystem || language.grammar.tenseSystem === "unmarked"
      ? pick(["no-grammatical-tense","no-grammatical-tense","past-nonpast","past-present-future","future-only"], random)
      : language.grammar.tenseSystem,
    aspectSystem: language.grammar.aspectSystem || pick(["lexical","particle","perfective-imperfective","progressive-perfective"], random),
    moodSystem: pick(["imperative-only","irrealis-realis","subjunctive-conditional","particles"], random),
    evidentialSystem: random() < 0.18 ? "optional-evidentials" : "none",
    negationStrategy: language.grammar.negation || pick(["preverbal-particle","postverbal-particle","verbal-prefix","verbal-suffix","bipartite"], random),
    questionStrategy: language.grammar.questionStrategy || pick(["intonation","final-particle","initial-particle","verb-inversion","question-clitic"], random),
    whStrategy: pick(["wh-in-situ","wh-fronting","wh-particle"], random),
    relativeClauseOrder: language.grammar.relativeClauseOrder || pick(["relative-noun","noun-relative"], random),
    clauseLinking: language.grammar.clauseLinking || pick(["parataxis","coordinating-particles","subordination"], random),
    agreement: language.grammar.agreement || pick(["none","subject-agreement","person-and-number-agreement","noun-class-agreement"], random),
    nounClasses: language.grammar.nounClasses || "none",
    markers: language.grammar.markers || [],
    history: language.grammar.history || [],
    phraseHistory: language.grammar.phraseHistory || []
  });
  language.writingSystem ||= { status:"oral", adoptedYear:null, scriptId:null };
  language.writingSystem.status = language.writingSystem.status || "oral";
  language.writingSystem.version = LANGUAGE_SYSTEMS_VERSION;
  return language;
}

function makeLetterMaps(language, random, seed, type, options = {}) {
  const phonology = language.phonology || {};
  const consonants = phonology.consonants || [];
  const vowels = phonology.vowels || [];
  const map = {};
  const used = new Set();
  for (const pair of VOICING_PAIRS) {
    const [plain, voiced] = pair;
    if (!consonants.includes(plain) || !consonants.includes(voiced)) continue;
    const style = options.voicingRepresentation;
    const base = glyphFor(seed, "phoneme:" + plain);
    if (style === "merged") {
      map[plain] = base; map[voiced] = base;
    } else if (style === "diacritic") {
      map[plain] = base; map[voiced] = base + "ˑ";
    } else if (style === "mirror-pair") {
      map[plain] = base; map[voiced] = "⟲" + base;
    } else {
      map[plain] = base; map[voiced] = glyphFor(seed, "phoneme:" + voiced);
    }
    used.add(plain); used.add(voiced);
  }
  for (const symbol of consonants) {
    if (!map[symbol]) map[symbol] = glyphFor(seed, "phoneme:" + symbol);
  }
  const mergers = options.vowelMergers || [];
  const mirroredVowels = options.vowelGlyphSymmetry === "mirror-pairs";
  for (const [front, back] of VOWEL_MIRROR_PAIRS) {
    if (!vowels.includes(front) || !vowels.includes(back)) continue;
    const merger = mergers.find(pair => pair.includes(front) && pair.includes(back));
    if (merger) {
      const shared = glyphFor(seed, "vowel:" + merger.join("="));
      map[front] = shared; map[back] = shared;
    } else if (mirroredVowels) {
      const base = glyphFor(seed, "vowel-pair:" + front + ":" + back);
      map[front] = base; map[back] = "⟲" + base;
    }
  }
  for (const symbol of vowels) {
    if (map[symbol]) continue;
    const merger = mergers.find(pair => pair.includes(symbol));
    map[symbol] = merger ? glyphFor(seed, "vowel:" + merger.join("=")) : glyphFor(seed, "vowel:" + symbol);
  }
  for (const diphthong of phonology.diphthongs || []) {
    map["diphthong:" + diphthong] = glyphFor(seed, "diphthong:" + diphthong);
  }
  return map;
}

export function createWritingSystem(language, year, seed, options = {}) {
  if (!language) return null;
  const random = rng(seed + ":" + language.id + ":script:" + year);
  const type = options.type || pick([
    "logographic","logographic-phonetic","logosyllabic","syllabary","abjad",
    "abugida","alphabet","alphabet","featural","mixed"
  ], random);
  const pictorialCompatible = ["logographic","logographic-phonetic","logosyllabic","mixed"].includes(type);
  const style = options.style || pick(pictorialCompatible
    ? ["pictorial-hieroglyphic","pictorial-hieroglyphic","angular-carved","rounded-brush","woven-linear","geometric-tablet"]
    : ["angular-carved","rounded-brush","woven-linear","geometric-tablet"], random);
  const vowelRepresentation = options.vowelRepresentation || (
    type === "abjad" ? pick(["none","selective-vowels"], random) :
    type === "abugida" ? "inherent-vowel-with-marks" :
    type === "syllabary" ? "syllable-encoded" :
    type === "logographic" ? "not-applicable" :
    type === "logographic-phonetic" ? "phonetic-complements" :
    type === "logosyllabic" ? "syllable-signs-and-word-signs" :
    pick(["full","full","partial"], random)
  );
  const voicingRepresentation = options.voicingRepresentation || (
    language.phonology?.voicingContrast
      ? pick(["separate-glyphs","diacritic","merged","mirror-pair"], random)
      : pick(["merged","merged","diacritic"], random)
  );
  const vowelMergers = [];
  for (const pair of VOWEL_PAIRS) if (pair.every(v => (language.phonology?.vowels || []).includes(v)) && random() < 0.45) vowelMergers.push(pair);
  const vowelGlyphSymmetry = pick(["mirror-pairs","mirror-pairs","radial","plain"], random);
  const omittedVowels = vowelRepresentation === "partial" ? (() => {
    const available = language.phonology?.vowels || [];
    const reduced = available.filter(v => ["ɪ","ɛ","ɔ","ʊ","ə"].includes(v));
    const source = reduced.length ? reduced : available;
    if (!source.length) return [];
    const count = Math.min(source.length, 1 + Math.floor(random() * Math.min(2, source.length)));
    return shuffle(source, random).slice(0, count);
  })() : [];
  const inherentVowel = type === "abugida"
    ? (options.inherentVowel || pick(language.phonology?.vowels || ["a"], random)) : null;
  const depth = options.orthographicDepth || pick(["phonemic","morphophonemic","historical","etymological"], random);
  const direction = options.direction || pick(["left-to-right","right-to-left","top-to-bottom","boustrophedon"], random);
  const logograms = {};
  for (const concept of Object.keys(language.lexicon || {})) {
    logograms[concept] = style === "pictorial-hieroglyphic"
      ? pictogramFor(concept, seed) : glyphFor(seed, "logogram:" + concept);
  }
  const script = {
    id: "script-" + hash(seed + ":" + language.id + ":" + year).toString(16),
    status: "written", adoptedYear: year, languageId: language.id,
    type, style, direction, vowelRepresentation, voicingRepresentation,
    mirrorVoicedPairs: voicingRepresentation === "mirror-pair",
    vowelGlyphSymmetry, mirrorVowelPairs: vowelGlyphSymmetry === "mirror-pairs",
    vowelMergers, omittedVowels, inherentVowel, orthographicDepth: depth,
    graphemeMap: makeLetterMaps(language, random, seed, type, {
      voicingRepresentation, vowelMergers, vowelGlyphSymmetry
    }),
    logograms,
    syllabograms: {},
    borrowedFromLanguageId: options.borrowedFromLanguageId || null,
    sourceScriptId: options.sourceScriptId || null,
    writingMedium: pick(["clay","stone","wood","bark","metal","textile","papyrus-like-sheet"], random),
    punctuation: pick(["word-divider","clause-markers","none"], random),
    borrowedSpellingPolicy: pick(["phoneticize","preserve-source","mixed"], random),
    diphthongTreatment: pick(["two-vowel-sequences","dedicated-grapheme","ligature"], random),
    scriptHistory: [{ year, type:"script-emergence", summary:
      options.borrowedFromLanguageId ? "A writing tradition was adopted and adapted from a neighboring language." :
      "A local writing tradition developed for recording speech, names, exchange, or administration." }],
    soundSpellingReforms: []
  };
  language.writingSystem = script;
  language.history?.push({
    year, type: options.borrowedFromLanguageId ? "script-adoption" : "script-invention",
    summary: options.borrowedFromLanguageId ? "A neighboring writing tradition was adapted." : "A local writing system emerged."
  });
  refreshLanguageOrthography(language);
  return script;
}

export function maybeDevelopWritingSystem(language, year, context = {}, seed = "") {
  if (!language || language.writingSystem?.status === "written") return null;
  const literacy = clamp(context.literacy);
  const urbanity = clamp(context.urbanity);
  const administration = clamp(context.administrativeReach);
  const prestige = clamp(context.prestige);
  if (literacy < 0.11 || urbanity < 0.12 || administration < 0.1) return null;
  const probability = clamp(0.012 + literacy * 0.10 + urbanity * 0.035 + administration * 0.035 + prestige * 0.015, 0, 0.18);
  if (rng(seed + ":" + language.id + ":" + year + ":writing-emergence")() >= probability) return null;
  return createWritingSystem(language, year, seed, {});
}

export function borrowWritingSystem(receiver, donor, year, seed = "") {
  if (!receiver || !donor || receiver.id === donor.id ||
      receiver.writingSystem?.status === "written" || donor.writingSystem?.status !== "written") return null;
  const source = donor.writingSystem;
  const adapted = copy(source);
  adapted.id = "script-" + hash(receiver.id + ":" + donor.id + ":" + year).toString(16);
  adapted.languageId = receiver.id;
  adapted.adoptedYear = year;
  adapted.borrowedFromLanguageId = donor.id;
  adapted.sourceScriptId = source.id;
  adapted.scriptHistory = [...(source.scriptHistory || []), {
    year, type:"adaptation", summary:"The borrowed script was adjusted to the receiving language's sounds and spelling conventions."
  }];
  adapted.logograms ||= {};
  adapted.syllabograms ||= {};
  adapted.graphemeMap ||= {};
  for (const phoneme of [...(receiver.phonology?.consonants || []), ...(receiver.phonology?.vowels || [])]) {
    if (!adapted.graphemeMap[phoneme]) adapted.graphemeMap[phoneme] = glyphFor(seed + ":adapted", phoneme);
  }
  receiver.writingSystem = adapted;
  receiver.history?.push({ year, type:"script-adoption", donorLanguageId:donor.id, summary:"The language adopted and adapted a neighboring writing system." });
  refreshLanguageOrthography(receiver);
  return adapted;
}

export function refreshLanguageOrthography(language, options = {}) {
  if (!language?.lexicon) return;
  for (const word of Object.values(language.lexicon)) {
    if (language.writingSystem?.status !== "written") { word.nativeWritten = null; continue; }
    const next = nativeWrittenForm(language, word.ipa, word.concept, word);
    if (options.preserveHistorical && language.writingSystem.orthographicDepth !== "phonemic" &&
        word.nativeWritten && !word.orthographicReformYear) continue;
    word.nativeWritten = next;
    word.romanized = word.spelling || word.romanized || word.ipa;
    word.englishFriendly = word.romanized;
  }
}

function grapheme(language, symbol) {
  const map = language.writingSystem?.graphemeMap || {};
  if (map[symbol]) return map[symbol];
  return glyphFor(language.writingSystem?.id || language.id, "unknown:" + symbol);
}
function syllableChunks(ipa, phonology) {
  const symbols = tokenizeIPA(ipa);
  const vowels = new Set(phonology?.vowels || []);
  const diphthongs = new Set(phonology?.diphthongs || []);
  const chunks = [];
  let current = "";
  for (let i = 0; i < symbols.length; i++) {
    current += symbols[i];
    if (vowels.has(symbols[i])) {
      if (i + 1 < symbols.length && vowels.has(symbols[i + 1]) &&
          diphthongs.has(symbols[i] + symbols[i + 1])) {
        current += symbols[++i];
      }
      chunks.push(current);
      current = "";
    }
  }
  if (current) {
    if (chunks.length) chunks[chunks.length - 1] += current;
    else chunks.push(current);
  }
  return chunks.length ? chunks : [String(ipa || "")];
}

export function nativeWrittenForm(language, ipa, concept = null, word = null) {
  const script = language?.writingSystem;
  if (!script || script.status !== "written") return null;
  if (word?.foreignSpelling && word.orthographicSource &&
      ["preserve-source","mixed"].includes(script.borrowedSpellingPolicy)) {
    return word.foreignSpelling;
  }
  const type = script.type;
  if (type === "mixed" && concept && hash(script.id + ":mixed:" + concept) % 3 === 0) {
    script.logograms ||= {};
    const semantic = script.logograms[concept] ||= glyphFor(script.id, "logogram:" + concept);
    const complement = syllableChunks(ipa, language.phonology)[0] || "";
    return semantic + (complement ? "·" + Array.from(complement).map(symbol => grapheme(language, symbol)).join("") : "");
  }
  if (type === "logographic") {
    script.logograms ||= {};
    if (concept && !script.logograms[concept]) script.logograms[concept] =
      script.style === "pictorial-hieroglyphic" ? pictogramFor(concept, script.id) : glyphFor(script.id, "logogram:" + concept);
    return concept ? script.logograms[concept] : glyphFor(script.id, "unknown-logogram:" + ipa);
  }
  let symbols = tokenizeIPA(ipa);
  if (type === "logographic-phonetic" || type === "logosyllabic") {
    script.logograms ||= {};
    const semantic = concept ? (script.logograms[concept] ||= (
      script.style === "pictorial-hieroglyphic" ? pictogramFor(concept, script.id) : glyphFor(script.id, "logogram:" + concept)
    )) : "";
    const first = syllableChunks(ipa, language.phonology)[0] || "";
    const phonetic = Array.from(first).map(symbol => grapheme(language, symbol)).join("");
    return semantic + (phonetic ? "·" + phonetic : "");
  }
  if (type === "syllabary") {
    script.syllabograms ||= {};
    return syllableChunks(ipa, language.phonology).map(chunk => {
      if (!script.syllabograms[chunk]) script.syllabograms[chunk] = glyphFor(script.id, "syllable:" + chunk);
      return script.syllabograms[chunk];
    }).join("");
  }
  if (type === "abjad") {
    const vowels = new Set(language.phonology?.vowels || []);
    const representation = script.vowelRepresentation || "none";
    return symbols.filter((symbol, index) => {
      if (!vowels.has(symbol)) return true;
      if (representation === "selective-vowels") return index === symbols.length - 1 || ["a","ɑ"].includes(symbol);
      return false;
    }).map(symbol => grapheme(language, symbol)).join("");
  }
  if (type === "abugida") {
    const vowels = new Set(language.phonology?.vowels || []);
    let output = "", previousConsonant = false;
    for (const symbol of symbols) {
      if (vowels.has(symbol)) {
        if (previousConsonant && symbol !== script.inherentVowel) output += "ˑ" + grapheme(language, symbol);
        else if (!previousConsonant) output += grapheme(language, symbol);
        previousConsonant = false;
      } else {
        if (previousConsonant) output += "̽";
        output += grapheme(language, symbol);
        previousConsonant = true;
      }
    }
    if (previousConsonant) output += "̽";
    return output;
  }
  if (type !== "syllabary" && type !== "logographic" &&
      script.vowelRepresentation === "partial" && script.omittedVowels?.length) {
    const omitted = new Set(script.omittedVowels);
    symbols = symbols.filter(symbol => !omitted.has(symbol));
  }
  const output = [];
  const diphthongs = new Set(language.phonology?.diphthongs || []);
  for (let i = 0; i < symbols.length; i++) {
    const pair = symbols[i] + (symbols[i + 1] || "");
    if (diphthongs.has(pair) && ["dedicated-grapheme","ligature"].includes(script.diphthongTreatment)) {
      output.push(script.graphemeMap?.["diphthong:" + pair] || glyphFor(script.id, "diphthong:" + pair));
      i++;
    } else output.push(grapheme(language, symbols[i]));
  }
  return output.join("");
}

function markerFor(language, features) {
  return (language.grammar?.markers || []).find(marker => features.includes(marker.feature)) || null;
}
function romanWord(word) { return word?.romanized || word?.spelling || word?.ipa || ""; }
function ipaWord(word) { return word?.ipa || ""; }
function applyWordMarker(word, marker, position = "suffix", language = null) {
  if (!marker || !word) return { ipa: ipaWord(word), romanized: romanWord(word), nativeWritten: word.nativeWritten || null };
  const side = marker.attachment || position;
  const baseIPA = ipaWord(word), baseRomanized = romanWord(word);
  const baseWritten = word.nativeWritten || null;
  const markerWritten = languageScriptGlyph(language, marker);
  if (side === "particle" || side === "clitic") return {
    ipa: baseIPA + " " + marker.ipa,
    romanized: baseRomanized + " " + (marker.spelling || marker.ipa),
    nativeWritten: baseWritten && markerWritten ? baseWritten + "·" + markerWritten : baseWritten
  };
  if (side === "prefix") return {
    ipa: marker.ipa + baseIPA,
    romanized: (marker.spelling || marker.ipa) + baseRomanized,
    nativeWritten: baseWritten && markerWritten ? markerWritten + baseWritten : null
  };
  if (side === "circumfix" && marker.parts?.length >= 2) return {
    ipa: marker.parts[0] + baseIPA + marker.parts[1],
    romanized: marker.parts[0] + baseRomanized + marker.parts[1],
    nativeWritten: baseWritten && markerWritten ? markerWritten + baseWritten + markerWritten : null
  };
  return {
    ipa: baseIPA + marker.ipa,
    romanized: baseRomanized + (marker.spelling || marker.ipa),
    nativeWritten: baseWritten && markerWritten ? baseWritten + markerWritten : null
  };
}
function languageScriptGlyph(language, marker) {
  return marker?.feature && language?.writingSystem?.status === "written"
    ? glyphFor(language.writingSystem.id, "grammatical:" + marker.feature) : null;
}
function joinPieces(pieces, language, phraseKind = "phrase") {
  const grammar = language.grammar || {};
  const separator = grammar.morphologyType === "polysynthetic" ? "" :
    grammar.morphologyType === "agglutinative" || grammar.morphologyType === "agglutinative-leaning" ? (language.phonotactics?.compoundBoundary || "") : " ";
  return pieces.filter(Boolean).join(
    grammar.morphologyType === "polysynthetic" ? "" :
      separator !== "" ? separator : (phraseKind === "compound" ? "" : " ")
  );
}
function phraseResult(words, language, strategy = "phrase") {
  const pieces = words.filter(Boolean);
  const ipa = joinPieces(pieces.map(item => item.ipa), language, strategy);
  const romanized = joinPieces(pieces.map(item => item.romanized), language, strategy);
  const nativeWritten = language.writingSystem?.status === "written"
    ? joinPieces(pieces.map(item => item.nativeWritten || nativeWrittenForm(language, item.ipa, item.concept)), language, strategy)
    : null;
  return { ipa, romanized, englishFriendly:romanized, nativeWritten };
}
function wordRecord(language, concept) {
  const key = String(concept || "").toLowerCase().replace(/[_\s]+/g, "-");
  return language.lexicon?.[key] || null;
}
function wordPiece(language, concept, marker = null) {
  const word = wordRecord(language, concept);
  if (!word) return null;
  const value = {
    concept: word.concept, ipa: word.ipa, romanized: romanWord(word),
    nativeWritten: word.nativeWritten || nativeWrittenForm(language, word.ipa, word.concept, word)
  };
  if (!marker) return value;
  return { ...value, ...applyWordMarker(word, marker, "suffix", language) };
}
function inflectForRole(language, word, role) {
  if (!word) return null;
  const marker = role === "possessor" ? markerFor(language, ["genitive","possessive"]) :
    role === "locative" ? markerFor(language, ["locative","allative"]) : null;
  return marker ? { ...word, ...applyWordMarker(word, marker, "suffix", language) } : word;
}
function joinWithAdposition(language, phrase, concept = "at") {
  const adposition = wordPiece(language, concept);
  if (!adposition) return phrase;
  return language.grammar?.adposition === "postposition"
    ? [phrase, adposition] : [adposition, phrase];
}

export function realizeNamePhrase(language, concepts = [], specification = {}) {
  if (!language) return { ipa:"", romanized:"", nativeWritten:null, englishFriendly:"" };
  const structure = specification.structure || specification.semanticStructure || null;
  if (structure?.type === "locative" || structure?.kind === "locative") {
    const head = wordPiece(language, structure.head || "village");
    const foot = wordPiece(language, structure.relationNoun || "foot");
    let possessor = wordPiece(language, structure.possessor || "giant");
    possessor = inflectForRole(language, possessor, "possessor");
    const genitiveOrder = language.grammar?.genitiveOrder || "genitive-noun";
    let genitive = genitiveOrder === "noun-genitive" ? [foot, possessor] : [possessor, foot];
    if (language.grammar?.possessiveStrategy === "possessive-particle" &&
        !markerFor(language, ["genitive","possessive"])) {
      const of = wordPiece(language, "of");
      genitive = genitiveOrder === "noun-genitive" ? [foot, of, possessor] : [possessor, of, foot];
    }
    const locative = inflectForRole(language, phraseResult(genitive, language), "locative");
    const rel = language.grammar?.locativeStrategy === "locative-case" &&
      !markerFor(language, ["locative","allative"])
        ? [locative]
        : joinWithAdposition(language, locative, structure.adposition || "at");
    const ordered = language.grammar?.locativePhraseOrder === "locative-head" ? [...rel, head] : [head, ...rel];
    return phraseResult(ordered, language, "phrase");
  }
  if (structure?.type === "genitive" || structure?.kind === "genitive") {
    const rawPossessor = structure.possessorForm ? {
      concept: structure.possessorForm.concept || "personal-name",
      ipa: structure.possessorForm.ipa || "",
      romanized: structure.possessorForm.romanized || structure.possessorForm.spelling || "",
      nativeWritten: structure.possessorForm.nativeWritten || null
    } : wordPiece(language, structure.possessor || concepts[0]);
    const possessor = inflectForRole(language, rawPossessor, "possessor");
    const possessed = wordPiece(language, structure.head || concepts[1]);
    const order = language.grammar?.genitiveOrder || "genitive-noun";
    let sequence = order === "noun-genitive" ? [possessed, possessor] : [possessor, possessed];
    if (language.grammar?.possessiveStrategy === "possessive-particle" &&
        !markerFor(language, ["genitive","possessive"])) {
      const of = wordPiece(language, "of");
      sequence = order === "noun-genitive" ? [possessed, of, possessor] : [possessor, of, possessed];
    }
    return phraseResult(sequence, language);
  }
  if (structure?.type === "adjective" || structure?.kind === "adjective") {
    const modifier = wordPiece(language, structure.modifier || concepts[0]);
    const head = wordPiece(language, structure.head || concepts[1]);
    return phraseResult(language.grammar?.adjectiveOrder === "noun-adjective" ? [head, modifier] : [modifier, head], language);
  }
  const words = concepts.map(concept => wordPiece(language, concept)).filter(Boolean);
  if (words.length <= 1) return phraseResult(words, language);
  const modifiers = words.filter(word => wordRecord(language, word.concept)?.category === "modifier" ||
    wordRecord(language, word.concept)?.category === "adjective");
  const nouns = words.filter(word => !modifiers.includes(word));
  if (modifiers.length && nouns.length === 1) {
    const ordered = language.grammar?.adjectiveOrder === "noun-adjective" ? [nouns[0], ...modifiers] : [...modifiers, nouns[0]];
    return phraseResult(ordered, language);
  }
  let result = [...words];
  if (result.length >= 2) {
    const head = result[result.length - 1];
    const genitives = result.slice(0, -1).map(word =>
      inflectForRole(language, word, "possessor"));
    result = language.grammar?.genitiveOrder === "noun-genitive"
      ? [head, ...genitives] : [...genitives, head];
  }
  return phraseResult(result, language, "compound");
}

export function makeNounPhraseExample(language) {
  const adjective = realizeNamePhrase(language, [], { structure:{
    type:"adjective", modifier:"big", head:"mountain"
  }});
  const genitive = realizeNamePhrase(language, [], { structure:{
    type:"genitive", possessor:"giant", head:"foot"
  }});
  const locative = realizeNamePhrase(language, [], { structure:{
    type:"locative", head:"village", relationNoun:"foot", possessor:"giant", adposition:"at"
  }});
  return {
    adjective, genitive, locative,
    descriptions: {
      adjective: language.grammar?.adjectiveOrder || "adjective-noun",
      genitive: language.grammar?.genitiveOrder || "genitive-noun",
      adposition: language.grammar?.adposition || "preposition"
    }
  };
}

export function evolveExtendedGrammar(language, year, context = {}, seed = "") {
  const grammar = language?.grammar;
  if (!grammar) return [];
  const random = rng(seed + ":" + language.id + ":" + year + ":extended-grammar");
  const changes = [];
  const record = (feature, from, to, summary) => {
    if (from === to) return;
    const event = { year, feature, from, to, summary };
    grammar.phraseHistory ||= [];
    grammar.phraseHistory.push(event);
    grammar.history ||= [];
    grammar.history.push(event);
    language.history?.push({ year, type:"grammatical-change", ...event });
    changes.push(event);
  };
  const probability = clamp(0.004 + clamp(context.contact) * 0.012 + clamp(context.urbanity) * 0.008 +
    clamp(context.isolation) * 0.005 + clamp(context.administrativeReach) * 0.004, 0, 0.04);
  if (random() < probability) {
    const feature = pick(["adjectiveOrder","genitiveOrder","determinerOrder","numeralOrder","adposition","relativeClauseOrder"], random);
    const from = grammar[feature];
    const alternatives = {
      adjectiveOrder:["adjective-noun","noun-adjective"],
      genitiveOrder:["genitive-noun","noun-genitive"],
      determinerOrder:["demonstrative-noun","noun-demonstrative"],
      numeralOrder:["numeral-noun","noun-numeral"],
      adposition:["preposition","postposition"],
      relativeClauseOrder:["relative-noun","noun-relative"]
    };
    const to = pick(alternatives[feature].filter(value => value !== from), random);
    grammar[feature] = to;
    record(feature, from, to, "A noun-phrase ordering convention shifted through repeated use and reanalysis.");
  }
  if (grammar.classifierSystem === "none" && random() < 0.003 + clamp(context.contact) * 0.004) {
    const from = grammar.classifierSystem; grammar.classifierSystem = "classifiers";
    record("classifierSystem", from, grammar.classifierSystem, "Numeral constructions developed a classifier distinction.");
  }
  if (grammar.alignment === "nominative-accusative" && random() < 0.0015 + clamp(context.isolation) * 0.003) {
    const from = grammar.alignment; grammar.alignment = "split-ergative";
    record("alignment", from, grammar.alignment, "Argument marking became split by tense, aspect, or clause type.");
  }
  if (grammar.morphologyType === "analytic" && random() < 0.002 + clamp(context.urbanity) * 0.002) {
    const from = grammar.morphologyType; grammar.morphologyType = "agglutinative";
    record("morphologyType", from, grammar.morphologyType, "Frequently used particles became attached grammatical material.");
  } else if (["agglutinative","agglutinative-leaning"].includes(grammar.morphologyType) && random() < 0.001 + clamp(context.contact) * 0.002) {
    const from = grammar.morphologyType; grammar.morphologyType = "fusional";
    record("morphologyType", from, grammar.morphologyType, "Several grammatical distinctions fused into compact inflectional forms.");
  }
  if (grammar.tenseSystem === "no-grammatical-tense" && random() < 0.003 + clamp(context.administrativeReach) * 0.003) {
    const from = grammar.tenseSystem; grammar.tenseSystem = "past-nonpast";
    record("tenseSystem", from, grammar.tenseSystem, "A time adverb or aspect particle became a regular past distinction.");
  } else if (grammar.tenseSystem === "past-nonpast" && random() < 0.0015 + clamp(context.contact) * 0.002) {
    const from = grammar.tenseSystem; grammar.tenseSystem = "past-present-future";
    record("tenseSystem", from, grammar.tenseSystem, "A motion or intention construction developed into future marking.");
  }
  if (grammar.aspectSystem === "lexical" && random() < 0.002 + clamp(context.urbanity) * 0.002) {
    const from = grammar.aspectSystem; grammar.aspectSystem = "progressive-perfective";
    record("aspectSystem", from, grammar.aspectSystem, "A serial verb or posture construction became aspect marking.");
  }
  if (grammar.questionStrategy === "intonation" && random() < 0.002 + clamp(context.contact) * 0.002) {
    const from = grammar.questionStrategy; grammar.questionStrategy = "final-particle";
    record("questionStrategy", from, grammar.questionStrategy, "A question word was reanalysed as a clause-final particle.");
  }
  if (grammar.negationStrategy === "preverbal-particle" && random() < 0.0018 + clamp(context.urbanity) * 0.002) {
    const from = grammar.negationStrategy; grammar.negationStrategy = "verbal-prefix";
    record("negationStrategy", from, grammar.negationStrategy, "A frequent negative particle fused with the verb.");
  }
  return changes;
}

export function maybeAdoptWritingSystem(language, donor, year, seed = "", contactStrength = 0) {
  if (!language || !donor || language.writingSystem?.status === "written" ||
      donor.writingSystem?.status !== "written") return null;
  const probability = clamp(0.005 + clamp(contactStrength) * 0.08 + clamp(donor.prestige) * 0.025, 0, 0.12);
  if (rng(seed + ":" + language.id + ":" + donor.id + ":" + year + ":script-loan")() >= probability) return null;
  return borrowWritingSystem(language, donor, year, seed);
}
