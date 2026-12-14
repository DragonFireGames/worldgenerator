const BODY_PLANS = Object.freeze([
 {
  id:"vertebrate-biped",name:"Bipedal vertebrate",groups:["animal"],
  architecture:"Bilateral vertebrate with a central internal skeleton, head and trunk, a skull and paired jaws where appropriate, two weight-bearing hind limbs, and two forelimbs.",
  fixedFeatures:"The hind-limb pair supports upright or semi-upright locomotion. The forelimbs are not required for walking and may be adapted for grasping, manipulation, display, defense, or other functions.",
  variableFeatures:"Body proportions, limb lengths, digit count and form, posture, tail, neck, head, jaws, skin or covering, and sensory specializations may vary within this architecture."
 },
 {
  id:"vertebrate-quadruped",name:"Quadrupedal vertebrate",groups:["animal"],
  architecture:"Bilateral vertebrate with a central internal skeleton, head and trunk, and two pairs of weight-bearing limbs arranged as forelimbs and hind limbs.",
  fixedFeatures:"Four primary limbs support terrestrial movement. The spine and girdles distribute body weight between the two limb pairs.",
  variableFeatures:"Relative limb proportions, posture, feet, digits, tail, neck, skull, jaws, covering, and sensory specializations may vary. Limbs may be adapted for running, climbing, digging, swimming, or other functions."
 },
 {
  id:"vertebrate-six-limbed",name:"Six-limbed vertebrate",groups:["animal"],
  architecture:"Bilateral vertebrate with a central internal skeleton, head and trunk, and three paired sets of limbs attached along the body axis.",
  fixedFeatures:"The body has six primary limbs arranged in three bilateral pairs. The limb pairs may have different structural roles.",
  variableFeatures:"Limb proportions and specializations, posture, tail, neck, skull, jaws, covering, and sensory systems may vary. Do not silently reduce the animal to a conventional four-limbed vertebrate."
 },
 {
  id:"vertebrate-winged-biped",name:"Winged bipedal vertebrate",groups:["animal"],
  architecture:"Bilateral vertebrate with an internal skeleton, two weight-bearing hind limbs, and a forelimb pair specialized as wings.",
  fixedFeatures:"The wings are modified forelimbs and remain part of the same paired skeletal architecture. Powered flight requires an appropriately developed flight apparatus and musculature.",
  variableFeatures:"Wing proportions, flight style, feathers or other aerodynamic covering, hind-limb form, tail, beak or jaws, body size, and sensory specializations may vary."
 },
 {
  id:"vertebrate-finned",name:"Finned vertebrate",groups:["animal"],
  architecture:"Bilateral aquatic vertebrate with an internal axial skeleton, head and trunk, and fins arranged around the body.",
  fixedFeatures:"Locomotion is primarily aquatic and driven by body undulation, fins, or both. Respiration may use gills, lungs, or another explicitly described system.",
  variableFeatures:"Body depth and length, fin placement and proportions, jaw form, scales or other covering, sensory systems, and swimming specialization may vary."
 },
 {
  id:"arthropod-hexapod",name:"Six-legged arthropod",groups:["animal"],
  architecture:"Bilateral segmented arthropod with a jointed external skeleton, a head, trunk regions, and three pairs of jointed walking limbs.",
  fixedFeatures:"The six primary walking legs are jointed appendages attached to the segmented trunk. Growth requires molting or another explicitly compatible process.",
  variableFeatures:"Segment proportions, leg length and specialization, antennae, mouthparts, wings, armor, sensory organs, and body covering may vary."
 },
 {
  id:"arthropod-many-limbed",name:"Many-limbed arthropod",groups:["animal"],
  architecture:"Bilateral segmented arthropod with a jointed external skeleton and multiple pairs of jointed appendages distributed along the trunk.",
  fixedFeatures:"The trunk is segmented and bears repeated appendages. Growth requires molting or another explicitly compatible process.",
  variableFeatures:"Segment count, appendage count and specialization, leg proportions, mouthparts, antennae, armor, sensory organs, and body covering may vary within a coherent segmented arrangement."
 },
 {
  id:"mollusc-cephalopod",name:"Cephalopod body plan",groups:["animal"],
  architecture:"Soft-bodied bilateral molluscan architecture with a mantle, a muscular head region, and a crown of flexible arms or tentacles around the mouth.",
  fixedFeatures:"The mantle and arm crown are central anatomical structures. Locomotion may use jet propulsion, fin movement, crawling, or combinations of these.",
  variableFeatures:"Mantle shape, arm number and proportions, suckers or other gripping structures, beak, skin texture, chromatophores, shell reduction, and sensory systems may vary."
 },
 {
  id:"mollusc-muscular-foot",name:"Muscular-foot mollusc",groups:["animal"],
  architecture:"Soft-bodied molluscan architecture organized around a muscular ventral foot and a mantle; a shell may be present, reduced, internal, or absent.",
  fixedFeatures:"The muscular foot is a major locomotory or attachment structure. The mantle forms a distinct body region.",
  variableFeatures:"Shell form, foot proportions, head development, tentacles, feeding structures, body covering, and sensory systems may vary."
 },
 {
  id:"hydrostatic-segmented",name:"Segmented hydrostatic body",groups:["animal"],
  architecture:"Elongated bilateral body with repeated segments and a hydrostatic support system rather than rigid paired limb girdles.",
  fixedFeatures:"Movement is produced through coordinated changes in body-wall muscles and internal fluid pressure. Segmentation must remain functionally coherent.",
  variableFeatures:"Segment number and proportions, bristles, parapodia, tentacles, mouthparts, surface covering, and sensory structures may vary."
 },
 {
  id:"radial-soft-bodied",name:"Radial soft-bodied organism",groups:["animal"],
  architecture:"Radially organized soft-bodied organism with body structures arranged around a central axis or opening rather than a left-right bilateral axis.",
  fixedFeatures:"The primary body architecture is radial. Feeding, movement, and sensing are organized around the central body axis.",
  variableFeatures:"Radial symmetry order, tentacles, body-column proportions, attachment structures, stinging or grasping structures, and sensory structures may vary."
 },
 {
  id:"vascular-plant",name:"Rooted vascular plant",groups:["plant"],
  architecture:"Multicellular photosynthetic organism with differentiated roots, shoots, vascular transport tissues, and modular growth.",
  fixedFeatures:"Resource uptake and transport connect the root and shoot systems. Growth occurs through specialized meristematic regions.",
  variableFeatures:"Root architecture, branching, stem stiffness, leaf or photosynthetic surface form, reproductive structures, protective tissues, and growth habit may vary."
 },
 {
  id:"modular-plant",name:"Modular or colony-forming plant",groups:["plant"],
  architecture:"Multicellular photosynthetic organism whose body develops as repeated modules, spreading branches, mats, or connected clonal structures.",
  fixedFeatures:"The organism grows through repeated modules or connected growth fronts rather than relying on one fixed trunk-and-crown form.",
  variableFeatures:"Module shape, branching pattern, anchoring structures, photosynthetic surfaces, storage tissues, and reproductive structures may vary."
 },
 {
  id:"fungal-mycelial",name:"Mycelial fungus",groups:["fungus"],
  architecture:"Fungus organized around a network of branching filaments or equivalent absorptive growth structures, with reproductive structures produced by the network.",
  fixedFeatures:"Nutrient acquisition is primarily absorptive. The visible fruiting structures are part of a larger organism or connected mycelial network.",
  variableFeatures:"Filament structure, network density, substrate penetration, fruiting-body shape, dispersal structures, and symbiotic or parasitic specializations may vary."
 },
 {
  id:"unicellular",name:"Unicellular organism",groups:["microbe","other"],
  architecture:"Single-cell organism whose essential functions are performed within one cell or cell-like unit.",
  fixedFeatures:"The organism has no multicellular limb or organ architecture. Movement, sensing, feeding, and reproduction must be described at the cellular scale.",
  variableFeatures:"Cell shape, surface structures, motility apparatus, colonies, internal compartments, protective layers, and metabolic specializations may vary."
 },
 {
  id:"colonial-modular",name:"Colonial modular organism",groups:["animal","plant","fungus","other"],
  architecture:"Multicellular or multicellular-like organism built from repeated connected modules, individuals, or specialized units that function as a larger whole.",
  fixedFeatures:"The whole organism depends on interactions between repeated modules or connected units. Do not assume a single centralized head, trunk, or pair of limbs.",
  variableFeatures:"Module specialization, branching, division of labor, structural support, sensory distribution, reproductive modules, and colony organization may vary."
 }
]);

const BIOLOGICAL_TRAIT_SCHEMAS = Object.freeze({
 animal:[
  {id:"thermoregulation",label:"THERMOREGULATION",options:[["ectothermic","Ectothermic · cold-blooded"],["endothermic","Endothermic · warm-blooded"],["mesothermic","Mesothermic · intermediate"]],default:"ectothermic"},
  {id:"reproductionMode",label:"REPRODUCTION",options:[["egg-laying","Egg-laying"],["live-bearing","Live-bearing"],["egg-retaining","Egg-retaining eggs"]],default:"egg-laying"}
 ],
 plant:[{id:"reproductionMode",label:"REPRODUCTION",options:[["spores","Spores"],["seeds","Seeds"],["vegetative","Vegetative growth"],["clonal","Clonal propagation"]],default:"spores"}],
 fungus:[{id:"reproductionMode",label:"REPRODUCTION",options:[["spores","Spores"],["budding","Budding"],["fragmentation","Fragmentation"]],default:"spores"}],
 microbe:[{id:"reproductionMode",label:"REPRODUCTION",options:[["binary-fission","Binary fission"],["budding","Budding"],["spore-formation","Spore formation"]],default:"binary-fission"}],
 other:[{id:"reproductionMode",label:"REPRODUCTION",options:[["sexual","Sexual"],["asexual","Asexual"],["unspecified","Unspecified"]],default:"unspecified"}]
});
export function getBiologicalTraitSchema(group="animal"){
 return BIOLOGICAL_TRAIT_SCHEMAS[String(group||"other").toLowerCase()]||BIOLOGICAL_TRAIT_SCHEMAS.other;
}
export function normalizeBiologicalTraits(group="animal",values={}){
 const source=values&&typeof values==="object"?values:{},result={};
 for(const field of getBiologicalTraitSchema(group)){
  const allowed=new Set(field.options.map(option=>option[0]));
  const value=String(source[field.id]||"");
  result[field.id]=allowed.has(value)?value:field.default;
 }
 return result;
}

const TEMPLATE_BODY_PLANS = Object.freeze({
 "earth-human":"vertebrate-biped",
 "earth-gray-wolf":"vertebrate-quadruped",
 "earth-wild-boar":"vertebrate-quadruped",
 "earth-wild-horse":"vertebrate-quadruped",
 "earth-aurochs":"vertebrate-quadruped",
 "earth-wild-goat":"vertebrate-quadruped",
 "earth-mouflon":"vertebrate-quadruped",
 "earth-junglefowl":"vertebrate-winged-biped",
 "earth-wildcat":"vertebrate-quadruped",
 "earth-wild-camel":"vertebrate-quadruped",
 "earth-asian-elephant":"vertebrate-quadruped",
 "fantasy-elf":"vertebrate-biped",
 "fantasy-dwarf":"vertebrate-biped",
 "fantasy-orc":"vertebrate-biped",
 "fantasy-goblin":"vertebrate-biped",
 "fantasy-halfling":"vertebrate-biped",
 "fantasy-dire-wolf":"vertebrate-quadruped",
 "fantasy-giant-boar":"vertebrate-quadruped",
 "fantasy-giant-elk":"vertebrate-quadruped",
 "fantasy-griffin":"vertebrate-six-limbed",
 "fantasy-marsh-drake":"vertebrate-quadruped"
});

const BODY_PLAN_BY_ID = new Map(BODY_PLANS.map(item => [item.id, item]));

export function getBodyPlans(group = "all") {
 const normalized = String(group || "all").toLowerCase();
 return BODY_PLANS.filter(item => normalized === "all" || item.groups.includes(normalized));
}

export function getBodyPlan(id) {
 return BODY_PLAN_BY_ID.get(String(id || "")) || null;
}

export function inferBodyPlanId(species = {}) {
 const explicit = String(species.bodyPlanId || "");
 if (BODY_PLAN_BY_ID.has(explicit)) return explicit;
 const template = TEMPLATE_BODY_PLANS[String(species.templateId || species.id || "")];
 if (template) return template;
 const group = String(species.taxonomicGroup || "animal").toLowerCase();
 const text = [
  species.bodyPlan, species.locomotion, species.description, species.habitat
 ].filter(Boolean).join(" ").toLowerCase();
 if (group === "plant") return /mat|colony|modular|clonal|branching/.test(text) ? "modular-plant" : "vascular-plant";
 if (group === "fungus") return "fungal-mycelial";
 if (group === "microbe") return "unicellular";
 if (/cephalopod|octopus|squid|cuttlefish|arm crown/.test(text)) return "mollusc-cephalopod";
 if (/mollusc|snail|slug|muscular foot/.test(text)) return "mollusc-muscular-foot";
 if (/arthropod|insect|beetle|ant |bee |crab|spider|jointed exoskeleton/.test(text))
  return /spider|crab|centipede|millipede|many.?leg/.test(text) ? "arthropod-many-limbed" : "arthropod-hexapod";
 if (/radial|tentacle|jellyfish|anemone|polyp/.test(text)) return "radial-soft-bodied";
 if (/worm|segmented|hydrostatic|annelid/.test(text)) return "hydrostatic-segmented";
 if (/fish|fin|gill|aquatic vertebrate/.test(text)) return "vertebrate-finned";
 if (/griffin|six.?limb|six.?leg|three pairs of limbs/.test(text)) return "vertebrate-six-limbed";
 if (/bird|avian|wing|flight|feather/.test(text)) return "vertebrate-winged-biped";
 if (/biped|primate|humanoid|upright/.test(text)) return "vertebrate-biped";
 if (group === "animal") return "vertebrate-quadruped";
 return "colonial-modular";
}

export function getBodyPlanDescription(id) {
 const plan = getBodyPlan(id);
 return plan ? [plan.architecture, plan.fixedFeatures, plan.variableFeatures].join(" ") : "";
}
