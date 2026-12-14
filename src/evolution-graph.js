export const EVOLUTION_GRAPH_SCHEMA_VERSION = 1;
export const EVOLUTION_GRAPH_ORIGIN = "origin";
export const EVOLUTION_GRAPH_PRESENT = "present";

const NODE_TYPES = new Set(["species", "divergence", "extinction"]);
const SPECIES_COLOURS = [
  "#79b8e0", "#75c9a0", "#c79be8", "#e6b66f",
  "#e28d87", "#79c9cc", "#b5c47a", "#d39ab4"
];

export const EVOLUTION_DOMESTICATION_RESOURCES = [
  ["food", "Meat / food"],
  ["milk", "Milk"],
  ["eggs", "Eggs"],
  ["wool-fiber", "Wool / fiber"],
  ["hide-leather", "Hide / leather"],
  ["draft-labor", "Draft / labor"],
  ["transport-pack", "Pack / transport"],
  ["riding", "Riding"],
  ["guarding", "Guarding"],
  ["hunting", "Hunting"],
  ["companionship", "Companionship"],
  ["pest-control", "Pest control"],
  ["manure", "Manure / fertilizer"],
  ["ritual-cultural", "Ritual / cultural use"]
];

const DOMESTICATION_RESOURCE_IDS = new Set(EVOLUTION_DOMESTICATION_RESOURCES.map(([id]) => id));
export const EVOLUTION_GRAPH_CANVAS_WIDTH = 1800;
const TAXONOMIC_GROUPS = new Set(["animal", "plant", "fungus", "microbe", "other"]);
const phenotypeField = (id, label, options) => ({ id, label, options });
const opts = (items) => items.split("|").map(item => { const [id, label] = item.split("="); return [id, label]; });

export const EVOLUTION_PHENOTYPE_FIELDS = {
  animal: [
    phenotypeField("ecologicalRole", "Ecosystem role", opts("apex-predator=Apex predator|mesopredator=Mesopredator|generalist-predator=Generalist predator|grazer=Grazer|browser=Browser|frugivore=Frugivore|granivore=Granivore|insectivore=Insectivore|filter-feeder=Filter feeder|scavenger=Scavenger|detritivore=Detritivore|parasite=Parasite|parasitoid=Parasitoid|pollinator=Pollinator|mutualist=Mutualist|omnivore=Omnivore|ecosystem-engineer=Ecosystem engineer")),
    phenotypeField("bodySize", "Body size class", opts("microfaunal=Microfaunal|very-small=Very small|small=Small|medium=Medium|large=Large|very-large=Very large|megafaunal=Megafaunal")),
    phenotypeField("bodyPlan", "Body plan", opts("vertebrate=Vertebrate|segmented-arthropod=Segmented arthropod|molluscan=Molluscan|radial=Radially symmetric|vermiform=Worm-like / vermiform|gelatinous=Gelatinous|shelled=Shelled|colonial=Colonial / modular|exoskeletal=Other exoskeletal|soft-bodied=Other soft-bodied")),
    phenotypeField("locomotion", "Locomotion", opts("bipedal=Bipedal walking / running|quadrupedal=Quadrupedal walking|cursorial=Cursorial endurance running|saltatorial=Saltatorial hopping|climbing=Climbing / arboreal|fossorial=Fossorial burrowing|gliding=Gliding|powered-flight=Powered flight|swimming=Swimming|undulatory=Undulatory swimming / crawling|jet-propulsion=Jet propulsion|crawling=Crawling / creeping|sessile=Sessile / attached|mixed=Multiple locomotor modes")),
    phenotypeField("feeding", "Diet / feeding strategy", opts("carnivore=Carnivore|herbivore=Herbivore|omnivore=Omnivore|insectivore=Insectivore|frugivore=Frugivore|granivore=Granivore|nectarivore=Nectarivore|filter-feeder=Filter feeder|detritivore=Detritivore|scavenger=Scavenger|parasite=Parasitic feeder|suspension-feeder=Suspension feeder|symbiotic=Nutritionally symbiotic|chemosynthetic-symbiont=Chemosynthetic symbiont")),
    phenotypeField("integument", "Body covering / integument", opts("fur=Fur / hair|feathers=Feathers|scales=Scales|scutes=Scutes / plates|shell=Shell|chitin=Chitinous cuticle|smooth-skin=Smooth skin|mucous-skin=Mucous / permeable skin|spicules=Mineralized spicules|mixed=Mixed covering")),
    phenotypeField("respiration", "Respiration", opts("lungs=Lungs|gills=Gills|tracheal=Tracheal system|book-lungs=Book lungs|cutaneous=Cutaneous respiration|spiracles=Spiracles / diffusion|mixed=Multiple respiratory systems")),
    phenotypeField("thermoregulation", "Thermoregulation", opts("endothermic=Endothermic|ectothermic=Ectothermic|mesothermic=Mesothermic|heterothermic=Regional / seasonal heterothermy|thermoconforming=Mostly thermoconforming")),
    phenotypeField("reproduction", "Reproductive strategy", opts("internal-fertilization=Internal fertilization|external-spawning=External spawning|oviparous=Egg-laying|viviparous=Live-bearing|ovoviviparous=Egg-retaining / ovoviviparous|parthenogenesis=Parthenogenesis|budding=Budding / fragmentation|alternating=Alternating sexual and asexual cycles")),
    phenotypeField("habitat", "Primary habitat", opts("terrestrial=Terrestrial|freshwater=Freshwater|marine-pelagic=Marine pelagic|marine-benthic=Marine benthic|amphibious=Amphibious|arboreal=Arboreal|subterranean=Subterranean|aerial=Aerial|intertidal=Intertidal|extreme=Extreme environment")),
    phenotypeField("sensorySystem", "Dominant sensory adaptations", opts("visual=High-acuity vision|low-light-vision=Low-light vision|echolocation=Echolocation|electroreception=Electroreception|magnetoreception=Magnetoreception|chemoreception=Acute chemoreception|mechanoreception=Acute mechanoreception|thermoreception=Thermal sensing|multi-sensory=Multi-sensory specialization"))
  ],
  plant: [
    phenotypeField("ecologicalRole", "Ecosystem role", opts("primary-producer=Primary producer|canopy-dominant=Canopy dominant|understory=Understory species|groundcover=Ground cover|pioneer=Pioneer / early colonizer|nitrogen-fixer=Nitrogen-fixing symbiont|pollinator-resource=Pollinator resource|seed-dispersal-resource=Seed-disperser resource|epiphyte=Epiphyte|parasite=Parasitic plant|carnivorous=Carnivorous plant|aquatic-oxygenator=Aquatic oxygenator")),
    phenotypeField("bodySize", "Body size class", opts("microalgal=Microalgal / microscopic|bryophyte-small=Moss-sized / ground layer|herbaceous=Herbaceous|dwarf-shrub=Dwarf shrub|shrub=Shrub|small-tree=Small tree|canopy-tree=Canopy tree|giant-tree=Giant tree")),
    phenotypeField("growthForm", "Growth form", opts("rosette=Rosette|erect-herb=Erect herb|grass-sedge=Grass / sedge|woody-shrub=Woody shrub|tree=Tree|vine=Vine / liana|creeping-mat=Creeping mat|floating=Floating aquatic|submerged=Submerged aquatic|epiphyte=Epiphyte|succulent=Succulent|thalloid=Thalloid")),
    phenotypeField("nutrition", "Nutrition / energy acquisition", opts("photoautotroph=Photosynthetic autotroph|mixotroph=Mixotroph|carnivorous=Carnivorous nutrient supplement|parasite=Obligate parasite|mycoheterotroph=Mycoheterotroph|nonphotosynthetic=Non-photosynthetic")),
    phenotypeField("tissueStructure", "Structural tissues", opts("nonvascular=Nonvascular|herbaceous-vascular=Herbaceous vascular|woody-lignified=Woody / lignified|succulent-storage=Succulent water-storage tissue|aerenchyma=Air-filled aquatic tissue|fibrous=Fibrous reinforced tissue")),
    phenotypeField("carbonFixation", "Carbon fixation pathway", opts("c3=C3 photosynthesis|c4=C4 photosynthesis|cam=CAM photosynthesis|aquatic-carbon-concentrating=Aquatic carbon-concentrating|nonphotosynthetic=Non-photosynthetic")),
    phenotypeField("reproduction", "Reproductive strategy", opts("flowers-seeds=Flowers and seeds|cones-seeds=Cones and seeds|spores=Spores|clonal-runners=Clonal runners / rhizomes|fragmentation=Fragmentation|gemmae=Gemmae|apomixis=Apomixis|mixed=Mixed sexual and clonal")),
    phenotypeField("dispersal", "Dispersal strategy", opts("wind=Wind dispersed|water=Water dispersed|animal-ingestion=Animal ingestion|animal-attachment=External animal attachment|ballistic=Ballistic / explosive|clonal=Clonal spread|spores=Spore dispersal|multiple=Multiple dispersal modes")),
    phenotypeField("habitat", "Primary habitat", opts("terrestrial=Terrestrial|freshwater-emergent=Freshwater emergent|freshwater-submerged=Freshwater submerged|marine=Marine|wetland=Wetland|epiphytic=Epiphytic|arid-saline=Arid / saline|alpine=Alpine / tundra|host-associated=Host-associated"))
  ],
  fungus: [
    phenotypeField("ecologicalRole", "Ecosystem role", opts("decomposer=Decomposer / saprotroph|mycorrhizal=Mycorrhizal mutualist|endophyte=Endophyte|plant-pathogen=Plant pathogen|animal-pathogen=Animal pathogen|lichen-symbiont=Lichen symbiont|predator=Microfaunal predator|parasite=Parasite|fermenter=Fermenter|wood-decay=Wood decay specialist")),
    phenotypeField("bodySize", "Body size class", opts("unicellular=Unicellular / microscopic|microcolony=Microscopic colony|small-fruiting=Small fruiting body|large-fruiting=Large fruiting body|giant-mycelium=Extensive / giant mycelial network")),
    phenotypeField("growthForm", "Growth form", opts("yeast=Yeast-like cells|filamentous=Filamentous hyphae|mushroom=Mushroom fruiting body|shelf=Shelf / conk|puffball=Puffball|truffle=Underground fruiting body|rhizomorph=Rhizomorph network|lichen-thallus=Lichen thallus|dimorphic=Dimorphic")),
    phenotypeField("nutrition", "Nutrition strategy", opts("saprotroph=Saprotroph|biotroph=Biotrophic parasite|necrotroph=Necrotroph|hemibiotroph=Hemibiotroph|mutualist=Mutualist / symbiont|predatory=Predatory fungus|fermentative=Fermentative|osmotrophic=Osmotrophic generalist")),
    phenotypeField("cellWall", "Cell-wall / surface traits", opts("chitin-glucan=Chitin–glucan wall|melanized=Melanized wall|thick-walled=Thick-walled / resistant|thin-walled=Thin-walled|yeast-wall=Yeast-type wall|dimorphic-wall=Environmentally variable wall")),
    phenotypeField("respiration", "Respiration", opts("obligate-aerobe=Obligate aerobe|facultative-anaerobe=Facultative anaerobe|obligate-anaerobe=Obligate anaerobe|fermentative=Fermentative|microaerophilic=Microaerophilic")),
    phenotypeField("reproduction", "Reproductive strategy", opts("sexual-spores=Sexual spores|asexual-conidia=Asexual conidia|budding=Budding|fission=Cell fission|fragmentation=Hyphal fragmentation|mixed=Mixed sexual / asexual cycles")),
    phenotypeField("dispersal", "Dispersal strategy", opts("airborne-spores=Airborne spores|waterborne=Waterborne propagules|insect-vector=Insect vector|animal-ingestion=Animal ingestion|host-transfer=Host-to-host transfer|substrate-growth=Substrate network expansion")),
    phenotypeField("habitat", "Primary habitat", opts("soil-litter=Soil / leaf litter|wood=Wood / dead timber|freshwater=Freshwater|marine=Marine|host-associated=Living host-associated|extreme=Extreme environment|built-environment=Built environment|lichen-surface=Rock / bark surface"))
  ],
  microbe: [
    phenotypeField("ecologicalRole", "Ecosystem role", opts("decomposer=Decomposer|primary-producer=Primary producer|nitrogen-fixer=Nitrogen fixer|nitrifier=Nitrifier|denitrifier=Denitrifier|sulfur-oxidizer=Sulfur oxidizer|methanogen=Methanogen|fermenter=Fermenter|pathogen=Pathogen|mutualist=Mutualist / symbiont|predator=Microbial predator|photosymbiont=Photosymbiont")),
    phenotypeField("cellOrganization", "Cell organization", opts("unicellular-coccus=Unicellular coccoid|unicellular-rod=Unicellular rod-shaped|spiral=Spiral / curved cells|filamentous=Filamentous|colonial=Colonial|biofilm=Biofilm-forming|aggregative=Multicellular aggregate|pleomorphic=Pleomorphic")),
    phenotypeField("motility", "Motility", opts("flagellar=Flagellar motility|gliding=Gliding motility|pili-twitching=Pili-mediated twitching|chemotactic=Directed chemotaxis|passive=Passive dispersal|nonmotile=Non-motile")),
    phenotypeField("metabolism", "Energy / carbon metabolism", opts("photoautotroph=Photoautotroph|photoheterotroph=Photoheterotroph|chemoautotroph=Chemoautotroph|chemoheterotroph=Chemoheterotroph|mixotroph=Mixotroph|methanotroph=Methanotroph|sulfur-metabolism=Sulfur metabolism specialist|fermentative=Fermentative")),
    phenotypeField("cellEnvelope", "Cell envelope", opts("gram-positive=Gram-positive envelope|gram-negative=Gram-negative envelope|archaeal-s-layer=Archaeal S-layer|mycolic-acid=Mycolic-acid-rich envelope|wall-less=Wall-less / reduced envelope|endospore-forming=Endospore-forming")),
    phenotypeField("respiration", "Respiration", opts("obligate-aerobe=Obligate aerobe|facultative-anaerobe=Facultative anaerobe|obligate-anaerobe=Obligate anaerobe|microaerophile=Microaerophile|anaerobic-respiration=Anaerobic respiration|fermentation=Fermentation")),
    phenotypeField("reproduction", "Reproduction / propagation", opts("binary-fission=Binary fission|budding=Budding|multiple-fission=Multiple fission|endospores=Endospore production|exospores=Exospore production|fragmentation=Filament fragmentation|horizontal-transfer=Frequent horizontal gene transfer")),
    phenotypeField("stressTolerance", "Environmental tolerance", opts("acidophile=Acidophile|alkaliphile=Alkaliphile|halophile=Halophile|thermophile=Thermophile|psychrophile=Psychrophile|piezophile=High-pressure adapted|desiccation-resistant=Desiccation resistant|radiation-resistant=Radiation resistant|generalist=Broad tolerance generalist")),
    phenotypeField("habitat", "Primary habitat", opts("soil=Soil|freshwater=Freshwater|marine=Marine|deep-sea=Deep sea / hydrothermal|host-associated=Host-associated|sediment=Sediment|extreme=Extreme environment|surface-water=Surface water / plankton|built-environment=Built environment"))
  ],
  other: [
    phenotypeField("ecologicalRole", "Ecosystem role", opts("producer=Primary producer|consumer=Consumer|decomposer=Decomposer|predator=Predator|parasite=Parasite|mutualist=Mutualist|engineer=Ecosystem engineer|symbiont=Symbiont")),
    phenotypeField("bodySize", "Body size class", opts("microscopic=Microscopic|small=Small|medium=Medium|large=Large|giant=Giant")),
    phenotypeField("bodyPlan", "Body plan", opts("unicellular=Unicellular|colonial=Colonial|filamentous=Filamentous|modular=Modular|bilateral=Bilateral|radial=Radial|asymmetric=Asymmetric|distributed=Distributed network")),
    phenotypeField("locomotion", "Locomotion", opts("self-propelled=Self-propelled|crawling=Crawling|swimming=Swimming|flying=Flying|drifting=Drifting|sessile=Sessile|growth-movement=Growth-based movement")),
    phenotypeField("nutrition", "Nutrition / energy acquisition", opts("photosynthetic=Photosynthetic|chemosynthetic=Chemosynthetic|heterotrophic=Heterotrophic|mixotrophic=Mixotrophic|parasitic=Parasitic|symbiotic=Symbiotic")),
    phenotypeField("structure", "Structural covering", opts("membrane=Membranous|mineralized=Mineralized|chitinous=Chitinous|cellulose=Cellulose-rich|proteinaceous=Proteinaceous|gelatinous=Gelatinous|none=No rigid outer covering")),
    phenotypeField("reproduction", "Reproductive strategy", opts("sexual=Sexual|asexual=Asexual|spores=Spores|budding=Budding|fragmentation=Fragmentation|clonal=Clonal|alternating=Alternating cycles")),
    phenotypeField("habitat", "Primary habitat", opts("terrestrial=Terrestrial|freshwater=Freshwater|marine=Marine|aerial=Aerial|subterranean=Subterranean|host-associated=Host-associated|extreme=Extreme environment"))
  ]
};

const geneVariant = (id, label, description) => ({ id, label, description });
const geneMarker = (id, symbol, name, functionText, variants) => ({ id, symbol, name, function: functionText, variants });
const commonVariants = (functionName) => [
  geneVariant("baseline", "Baseline profile", "Typical modeled " + functionName + " for the lineage."),
  geneVariant("increased", "Increased activity / expression", "Higher modeled " + functionName + " activity."),
  geneVariant("reduced", "Reduced activity / expression", "Lower modeled " + functionName + " activity."),
  geneVariant("altered", "Altered regulation or specificity", "A changed regulatory pattern or functional specificity.")
];

export const EVOLUTION_GENE_CATALOG = {
  animal: [
    geneMarker("mc1r","MC1R","Melanocortin 1 receptor","Pigment-type signaling; effects are lineage-dependent.",[
      geneVariant("balanced","Balanced signaling","Baseline pigment signaling."),
      geneVariant("reduced","Reduced signaling","Can shift pigment balance in some lineages."),
      geneVariant("increased","Increased signaling","Can favor stronger eumelanin production in some lineages."),
      geneVariant("regulatory","Altered regulation","Changed timing or tissue-specific pigment expression.")]),
    geneMarker("asip","ASIP","Agouti signaling protein","Modulates pigment signaling and patterning in many vertebrates.",commonVariants("pigment modulation")),
    geneMarker("mstn","MSTN","Myostatin","Regulates skeletal-muscle growth.",[
      geneVariant("typical","Typical growth restraint","Baseline regulation of muscle growth."),
      geneVariant("reduced","Reduced growth restraint","Reduced activity can increase muscle development."),
      geneVariant("increased","Increased growth restraint","Stronger inhibition of muscle growth."),
      geneVariant("developmental","Developmental timing shift","Muscle-growth regulation changes across life stages.")]),
    geneMarker("fgf5","FGF5","Fibroblast growth factor 5","Regulates hair-follicle growth cycles in mammals.",[
      geneVariant("typical","Typical hair cycle","Baseline hair-growth cycle."),
      geneVariant("extended","Extended growth phase","Reduced signaling can extend hair growth in some mammals."),
      geneVariant("shortened","Shortened growth phase","Earlier termination of the growth phase."),
      geneVariant("seasonal","Seasonal regulation","Hair-cycle activity varies with seasonal cues.")]),
    geneMarker("lct","LCT","Lactase","Controls lactase production in mammals.",[
      geneVariant("juvenile","Juvenile persistence","Activity declines after weaning."),
      geneVariant("adult","Adult persistence","Lactase activity remains elevated into adulthood."),
      geneVariant("low","Low lactase activity","Reduced lactase production."),
      geneVariant("variable","Variable persistence","Activity differs by population or developmental context.")]),
    geneMarker("amy1","AMY1","Salivary amylase","Contributes to starch digestion; copy number varies among some mammals.",[
      geneVariant("low","Lower copy / expression","Lower predicted salivary starch-digestion capacity."),
      geneVariant("typical","Typical copy / expression","Baseline salivary amylase profile."),
      geneVariant("high","Higher copy / expression","Higher potential salivary starch-digestion capacity.")]),
    geneMarker("epas1","EPAS1","Hypoxia-inducible factor 2 alpha","Participates in cellular responses to low oxygen.",[
      geneVariant("baseline","Baseline hypoxia response","Typical response to reduced oxygen."),
      geneVariant("attenuated","Attenuated response","Reduced signaling response under low oxygen."),
      geneVariant("enhanced","Enhanced response","Stronger or differently regulated hypoxia response."),
      geneVariant("adapted","High-altitude adapted profile","A lineage-specific adaptive profile.")]),
    geneMarker("hox","HOX","Homeobox developmental genes","Regulate regional identity and body-pattern development.",[
      geneVariant("baseline","Baseline regional patterning","Typical developmental expression pattern."),
      geneVariant("shifted","Shifted expression domains","Changes where developmental regulators are expressed."),
      geneVariant("heterochronic","Altered developmental timing","Changes when patterning programs activate."),
      geneVariant("duplicated","Gene duplication","Additional copies may permit divergent regulation.")]),
    geneMarker("opsin","OPSIN","Visual opsins","Tune spectral sensitivity in photoreceptor cells.",[
      geneVariant("baseline","Baseline spectral sensitivity","Typical spectral tuning for the lineage."),
      geneVariant("short","Short-wavelength shift","Changed sensitivity toward shorter wavelengths."),
      geneVariant("long","Long-wavelength shift","Changed sensitivity toward longer wavelengths."),
      geneVariant("expanded","Expanded spectral channels","Additional or differentiated photoreceptor channels.")])
  ],
  plant: [
    geneMarker("flc","FLC","FLOWERING LOCUS C","A major regulator of flowering time.",[
      geneVariant("high","High flowering repression","Stronger delay of flowering."),
      geneVariant("low","Low flowering repression","Reduced repression can permit earlier flowering."),
      geneVariant("vernalization","Strong vernalization response","Repression is reduced after prolonged cold."),
      geneVariant("insensitive","Reduced cold response","Flowering is less dependent on prolonged cold.")]),
    geneMarker("ft","FT","FLOWERING LOCUS T","A central component of flowering induction.",[
      geneVariant("baseline","Baseline induction","Typical flowering induction profile."),
      geneVariant("early","Earlier induction","Flowering activates at an earlier seasonal threshold."),
      geneVariant("late","Delayed induction","Flowering activates later."),
      geneVariant("daylength","Altered day-length response","Induction responds differently to photoperiod.")]),
    geneMarker("phyb","PHYB","Phytochrome B","Light sensing and photoperiod-related development.",[
      geneVariant("baseline","Baseline light response","Typical light-response regulation."),
      geneVariant("high","Higher light sensitivity","Stronger developmental response to red/far-red light."),
      geneVariant("low","Lower light sensitivity","Reduced response to red/far-red light."),
      geneVariant("shade","Altered shade response","Changed growth response to canopy shade.")]),
    geneMarker("rht","RHT / GA20ox","Gibberellin growth regulators","Affects stem elongation and plant stature.",[
      geneVariant("typical","Typical stature","Baseline gibberellin-mediated growth."),
      geneVariant("reduced","Reduced elongation","Reduced stem extension / dwarfing tendency."),
      geneVariant("increased","Increased elongation","Stronger stem and internode extension."),
      geneVariant("contextual","Environment-sensitive growth","Growth response varies with environment.")]),
    geneMarker("gbss","GBSSI / WAXY","Granule-bound starch synthase","Controls amylose production in starch.",[
      geneVariant("typical","Typical amylose profile","Baseline starch composition."),
      geneVariant("low","Reduced amylose","Reduced amylose fraction in storage starch."),
      geneVariant("high","Increased amylose","Increased amylose fraction in storage starch.")]),
    geneMarker("fad2","FAD2","Fatty acid desaturase 2","Contributes to unsaturated fatty-acid composition.",[
      geneVariant("typical","Typical desaturation","Baseline fatty-acid desaturation."),
      geneVariant("reduced","Reduced desaturation","Lower conversion toward polyunsaturated fatty acids."),
      geneVariant("increased","Increased desaturation","Higher conversion toward polyunsaturated fatty acids."),
      geneVariant("temperature","Temperature-responsive","Desaturation changes with growth temperature.")]),
    geneMarker("myb","MYB / bHLH","Pigment transcription regulators","Regulate pigment biosynthesis, including anthocyanin pathways.",[
      geneVariant("baseline","Baseline pigment expression","Typical pigment-pathway expression."),
      geneVariant("increased","Increased pigment expression","Greater pigment-pathway activity in responsive tissues."),
      geneVariant("reduced","Reduced pigment expression","Lower pigment-pathway activity."),
      geneVariant("tissue","Tissue-specific pattern","Pigmentation is restricted to particular organs or stages.")]),
    geneMarker("nced","NCED","9-cis-epoxycarotenoid dioxygenase","A key control point in abscisic-acid biosynthesis and stress signaling.",[
      geneVariant("baseline","Baseline stress signaling","Typical abscisic-acid response."),
      geneVariant("early","Earlier drought response","Stress signaling activates at a lower water threshold."),
      geneVariant("strong","Stronger drought response","Enhanced signaling under water deficit."),
      geneVariant("reduced","Reduced stress signaling","Weaker abscisic-acid response.")])
  ],
  fungus: [
    geneMarker("mat","MAT1","Mating-type locus","Controls compatibility and aspects of sexual reproduction.",[
      geneVariant("single","Single mating type","One mating-type identity in the modeled individual."),
      geneVariant("self","Self-compatible","Reproductive compatibility permits selfing."),
      geneVariant("outcross","Outcrossing","Requires a compatible partner."),
      geneVariant("multiple","Multiple compatibility types","Many compatibility types occur in the species.")]),
    geneMarker("chs","CHS","Chitin synthase","Contributes to fungal cell-wall construction.",commonVariants("chitin production")),
    geneMarker("pks","PKS","Polyketide synthase","Produces diverse secondary metabolites and pigments.",[
      geneVariant("baseline","Baseline metabolite production","Typical polyketide pathway activity."),
      geneVariant("pigment","Pigment pathway active","Polyketide-derived pigment production is elevated."),
      geneVariant("bioactive","Bioactive metabolite pathway","Specialized bioactive metabolite production is elevated."),
      geneVariant("silent","Pathway reduced / silent","Pathway is weakly expressed or inactive.")]),
    geneMarker("lac","LAC","Laccase","Oxidative enzyme family involved in pigmentation and complex-substrate processing.",commonVariants("laccase activity")),
    geneMarker("fks1","FKS1","Beta-1,3-glucan synthase","A major component of fungal cell-wall glucan synthesis.",commonVariants("cell-wall glucan synthesis")),
    geneMarker("hsp90","HSP90","Heat-shock protein 90","Protein-folding chaperone involved in stress responses.",commonVariants("stress chaperone response")),
    geneMarker("cyp","CYP450","Cytochrome P450 family","Enzyme family involved in metabolism and environmental interactions.",commonVariants("P450-mediated metabolism"))
  ],
  microbe: [
    geneMarker("nifh","nifH","Nitrogenase iron protein","A component of biological nitrogen fixation.",[
      geneVariant("active","Nitrogen fixation active","Functional nitrogenase activity under suitable conditions."),
      geneVariant("regulated","Strongly regulated","Nitrogen fixation is switched by environmental nitrogen."),
      geneVariant("low","Low nitrogen fixation","Reduced modeled nitrogenase activity."),
      geneVariant("absent","Absent / inactive","No active nitrogen-fixation function.")]),
    geneMarker("rbcl","rbcL","RuBisCO large subunit","Carbon fixation in many autotrophic organisms.",commonVariants("carbon fixation")),
    geneMarker("psba","psbA","Photosystem II D1 protein","A core component of oxygenic photosynthesis.",[
      geneVariant("baseline","Baseline photochemistry","Typical photosystem function."),
      geneVariant("high-light","High-light adapted","Altered protection / recovery under strong illumination."),
      geneVariant("low-light","Low-light adapted","Altered efficiency under dim illumination."),
      geneVariant("repair","Enhanced repair cycle","Faster modeled replacement or repair of damaged D1 protein.")]),
    geneMarker("lacz","lacZ","Beta-galactosidase","Enables cleavage of lactose in organisms with this pathway.",[
      geneVariant("inducible","Inducible pathway","Expression rises when suitable substrate is present."),
      geneVariant("constitutive","Constitutive expression","Pathway remains active without induction."),
      geneVariant("reduced","Reduced activity","Lower lactose-cleaving activity."),
      geneVariant("absent","Absent / inactive","No functional lactose-cleaving pathway.")]),
    geneMarker("katg","katG","Catalase-peroxidase","Helps protect cells against peroxide stress.",commonVariants("peroxide-stress protection")),
    geneMarker("mota","motA","Flagellar motor protein","Supports torque generation in many bacterial flagellar motors.",commonVariants("flagellar motor activity")),
    geneMarker("luxs","luxS","Autoinducer-2 synthesis enzyme","Participates in signaling and metabolic pathways in many bacteria.",commonVariants("LuxS-associated signaling"))
  ],
  other: [
    geneMarker("hsp70","HSP70","Heat-shock protein 70 family","Conserved protein-folding and stress-response machinery.",commonVariants("chaperone activity")),
    geneMarker("abc","ABC","ABC transporter family","Transports diverse substrates across membranes.",commonVariants("substrate transport")),
    geneMarker("p450","P450","Cytochrome P450 family","Enzyme family for metabolism and chemical processing.",commonVariants("P450 enzyme activity")),
    geneMarker("regulator","REG","Developmental regulator family","A generalized marker for altered developmental regulation.",commonVariants("developmental regulation"))
  ]
};

export function phenotypeFieldsForGroup(group) {
  return EVOLUTION_PHENOTYPE_FIELDS[TAXONOMIC_GROUPS.has(group) ? group : "animal"];
}
export function geneCatalogForGroup(group) {
  return EVOLUTION_GENE_CATALOG[TAXONOMIC_GROUPS.has(group) ? group : "animal"];
}
export function normalizeSpeciesPhenotype(value, group = "animal") {
  const source = value && typeof value === "object" ? value : {};
  const result = {};
  for (const field of phenotypeFieldsForGroup(group)) {
    const selected = String(source[field.id] || "");
    result[field.id] = field.options.some(([id]) => id === selected) ? selected : "";
  }
  return result;
}
export function normalizeSpeciesGenes(value, group = "animal") {
  const source = Array.isArray(value) ? value : [];
  const catalog = geneCatalogForGroup(group);
  const seen = new Set(), result = [];
  for (const item of source) {
    const geneId = String(item?.geneId || "");
    const gene = catalog.find(entry => entry.id === geneId);
    if (!gene || seen.has(geneId)) continue;
    const variantId = String(item?.variantId || "");
    if (!gene.variants.some(variant => variant.id === variantId)) continue;
    seen.add(geneId);
    result.push({ geneId, variantId });
  }
  return result;
}

const EPSILON = 1e-6;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const makeId = () => globalThis.crypto?.randomUUID?.() ||
  "evo-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

function colourFor(index) {
  return SPECIES_COLOURS[((index % SPECIES_COLOURS.length) + SPECIES_COLOURS.length) % SPECIES_COLOURS.length];
}
function optionalBound(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function normalizeEnvironmentalPreferences(value) {
  const item = value && typeof value === "object" ? value : {};
  const temperature = item.temperatureC && typeof item.temperatureC === "object" ? item.temperatureC : {};
  const precipitation = item.precipitationMmYr && typeof item.precipitationMmYr === "object" ? item.precipitationMmYr : {};
  const surface = ["land", "ocean"].includes(item.surface) ? item.surface : "any";
  return {
    temperatureC: { min: optionalBound(temperature.min), max: optionalBound(temperature.max) },
    precipitationMmYr: { min: optionalBound(precipitation.min), max: optionalBound(precipitation.max) },
    surface
  };
}

function normalizeDomestication(value) {
  const item = value && typeof value === "object" ? value : {};
  const legacyEnabled = ["domesticated", "feral"].includes(item.status);
  const sourceResources = Array.isArray(item.resources) ? item.resources :
    (Array.isArray(item.uses) ? item.uses : []);
  return {
    enabled: item.enabled === true || legacyEnabled,
    resources: [...new Set(sourceResources.map(String).filter(id => DOMESTICATION_RESOURCE_IDS.has(id)))],
    description: String(item.description ?? item.useDescription ?? "").slice(0, 500)
  };
}

export function createEvolutionGraph(planetId, maxAgeMyr = 300) {
  const now = new Date().toISOString();
  return {
    schemaVersion: EVOLUTION_GRAPH_SCHEMA_VERSION,
    planetId: String(planetId || ""),
    maxAgeMyr: Math.max(1, finite(maxAgeMyr, 300)),
    canvasWidth: EVOLUTION_GRAPH_CANVAS_WIDTH,
    nodes: [],
    edges: [],
    locationPins: [],
    createdAt: now,
    updatedAt: now
  };
}

export function createEvolutionNode(graph, type, fields = {}) {
  if (!graph || !NODE_TYPES.has(type)) throw new Error("Choose a valid evolutionary node type.");
  if ((graph.nodes || []).length >= 400) throw new Error("The graph has reached its 400-node safety limit.");
  const maxAge = Math.max(1, finite(graph.maxAgeMyr, 300));
  const node = {
    id: String(fields.id || makeId()),
    type,
    x: clamp(finite(fields.x, EVOLUTION_GRAPH_CANVAS_WIDTH / 2), 72, EVOLUTION_GRAPH_CANVAS_WIDTH - 72),
    ageMyr: clamp(finite(fields.ageMyr, 0), 0, maxAge),
    createdAt: fields.createdAt || new Date().toISOString()
  };
  if (type === "species") {
    const speciesIndex = graph.nodes.filter(item => item.type === "species").length;
    node.name = String(fields.name || "New species").trim().slice(0, 100) || "New species";
    node.colour = /^#[0-9a-f]{6}$/i.test(fields.colour || "") ? fields.colour : colourFor(speciesIndex);
    node.taxonomicGroup = TAXONOMIC_GROUPS.has(fields.taxonomicGroup) ? fields.taxonomicGroup : "animal";
    node.phenotype = normalizeSpeciesPhenotype(fields.phenotype, node.taxonomicGroup);
    node.phenotypeDescription = String(fields.phenotypeDescription || "").slice(0, 3000);
    node.genes = normalizeSpeciesGenes(fields.genes, node.taxonomicGroup);
    node.environmentalPreferences = normalizeEnvironmentalPreferences(fields.environmentalPreferences);
    node.civilizationBuilder = fields.civilizationBuilder === true;
    node.domestication = normalizeDomestication(fields.domestication);
  } else if (type === "divergence") {
    node.label = String(fields.label || "Divergence").slice(0, 100);
  } else {
    node.label = String(fields.label || "Extinction").slice(0, 100);
  }
  graph.nodes.push(node);
  return node;
}

export function getEvolutionNode(graph, id) {
  return (graph?.nodes || []).find(node => node.id === id) || null;
}

function nodeAge(graph, endpoint) {
  if (endpoint === EVOLUTION_GRAPH_ORIGIN) return Math.max(1, finite(graph.maxAgeMyr, 300));
  if (endpoint === EVOLUTION_GRAPH_PRESENT) return 0;
  return getEvolutionNode(graph, endpoint)?.ageMyr ?? null;
}

function reaches(graph, startId, targetId) {
  const pending = [startId], visited = new Set();
  while (pending.length) {
    const current = pending.pop();
    if (current === targetId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const edge of graph.edges || []) if (edge.from === current) pending.push(edge.to);
  }
  return false;
}

export function connectEvolutionLineage(graph, from, to) {
  if (!graph || !from || !to) throw new Error("Choose both ends of the lineage connection.");
  if (from === EVOLUTION_GRAPH_PRESENT || to === EVOLUTION_GRAPH_ORIGIN || from === to) {
    throw new Error("Lineages must run from older history toward younger history.");
  }
  const source = from === EVOLUTION_GRAPH_ORIGIN ? null : getEvolutionNode(graph, from);
  const target = to === EVOLUTION_GRAPH_PRESENT ? null : getEvolutionNode(graph, to);
  if (from !== EVOLUTION_GRAPH_ORIGIN && !source) throw new Error("The ancestral node no longer exists.");
  if (to !== EVOLUTION_GRAPH_PRESENT && !target) throw new Error("The descendant node no longer exists.");
  if (source?.type === "extinction") throw new Error("An extinct lineage cannot have descendants.");
  if (target && (graph.edges || []).some(edge => edge.to === to)) {
    throw new Error("This node already has an ancestor. Add another branch to the existing ancestor instead.");
  }
  if ((graph.edges || []).some(edge => edge.from === from && edge.to === to)) {
    throw new Error("That lineage connection already exists.");
  }
  const sourceAge = nodeAge(graph, from), targetAge = nodeAge(graph, to);
  if (sourceAge === null || targetAge === null || sourceAge + EPSILON < targetAge) {
    throw new Error("An ancestor must be the same age or older than its descendant.");
  }
  if (from !== EVOLUTION_GRAPH_ORIGIN && to !== EVOLUTION_GRAPH_PRESENT && reaches(graph, to, from)) {
    throw new Error("That connection would create a circular ancestry loop.");
  }
  const edge = { id: makeId(), from, to, kind: "ancestry", createdAt: new Date().toISOString() };
  graph.edges.push(edge);
  return edge;
}

export function disconnectEvolutionLineage(graph, edgeId) {
  const before = (graph.edges || []).length;
  graph.edges = (graph.edges || []).filter(edge => edge.id !== edgeId);
  return graph.edges.length !== before;
}

export function removeEvolutionNode(graph, nodeId) {
  const node = getEvolutionNode(graph, nodeId);
  if (!node) return false;
  graph.nodes = graph.nodes.filter(item => item.id !== nodeId);
  graph.edges = graph.edges.filter(edge => edge.from !== nodeId && edge.to !== nodeId);
  graph.locationPins = (graph.locationPins || []).filter(pin => pin.speciesNodeId !== nodeId);
  return true;
}

export function insertEvolutionNodeOnEdge(graph, edgeId, type, fields = {}) {
  const edge = (graph.edges || []).find(item => item.id === edgeId);
  if (!edge) throw new Error("The selected lineage no longer exists.");
  if (!NODE_TYPES.has(type)) throw new Error("Choose a valid node type.");
  const fromAge = nodeAge(graph, edge.from), toAge = nodeAge(graph, edge.to);
  const midpoint = (fromAge + toAge) / 2;
  const node = createEvolutionNode(graph, type, {
    ...fields,
    ageMyr: fields.ageMyr ?? midpoint,
    x: fields.x ?? ((getEvolutionNode(graph, edge.from)?.x ?? EVOLUTION_GRAPH_CANVAS_WIDTH / 2) +
      (getEvolutionNode(graph, edge.to)?.x ?? EVOLUTION_GRAPH_CANVAS_WIDTH / 2)) / 2
  });
  graph.edges = graph.edges.filter(item => item.id !== edgeId);
  try {
    connectEvolutionLineage(graph, edge.from, node.id);
    connectEvolutionLineage(graph, node.id, edge.to);
  } catch (error) {
    removeEvolutionNode(graph, node.id);
    graph.edges.push(edge);
    throw error;
  }
  return node;
}

export function addEvolutionLocationPin(graph, fields) {
  const speciesNode = getEvolutionNode(graph, fields?.speciesNodeId);
  if (!speciesNode || speciesNode.type !== "species") throw new Error("Select a species node before placing a location pin.");
  const lon = Number(fields.lon), lat = Number(fields.lat), ageMyr = Number(fields.ageMyr);
  if (![lon, lat, ageMyr].every(Number.isFinite)) throw new Error("The location pin needs valid coordinates and a geological age.");
  if (lat < -90 || lat > 90 || ageMyr < 0 || ageMyr > finite(graph.maxAgeMyr, 300)) {
    throw new Error("The location or geological age is outside the planet's valid range.");
  }
  const normalizedLon = ((lon + 180) % 360 + 360) % 360 - 180;
  const duplicate = (graph.locationPins || []).some(pin =>
    pin.speciesNodeId === speciesNode.id &&
    Math.abs(pin.ageMyr - ageMyr) < 1e-5 &&
    Math.abs(pin.lon - normalizedLon) < 1e-4 && Math.abs(pin.lat - lat) < 1e-4
  );
  if (duplicate) throw new Error("This species already has a pin at that location and date.");
  const pin = {
    id: makeId(), speciesNodeId: speciesNode.id,
    lon: normalizedLon, lat, ageMyr, hard: true, createdAt: new Date().toISOString()
  };
  graph.locationPins.push(pin);
  return pin;
}

export function getEvolutionNodeTimeBounds(graph, nodeId) {
  const node = getEvolutionNode(graph, nodeId);
  if (!node) return null;
  const parentAges = (graph.edges || []).filter(edge => edge.to === nodeId)
    .map(edge => nodeAge(graph, edge.from)).filter(Number.isFinite);
  const childAges = (graph.edges || []).filter(edge => edge.from === nodeId)
    .map(edge => nodeAge(graph, edge.to)).filter(Number.isFinite);
  return {
    minimumAgeMyr: childAges.length ? Math.max(0, ...childAges) : 0,
    maximumAgeMyr: parentAges.length ? Math.min(...parentAges) : Math.max(1, finite(graph.maxAgeMyr, 300))
  };
}

export function moveEvolutionNodeInTime(graph, nodeId, requestedAgeMyr) {
  const node = getEvolutionNode(graph, nodeId);
  if (!node) throw new Error("The selected node no longer exists.");
  const bounds = getEvolutionNodeTimeBounds(graph, nodeId);
  if (bounds.minimumAgeMyr > bounds.maximumAgeMyr + EPSILON) {
    throw new Error("This node has contradictory ancestral and descendant dates.");
  }
  node.ageMyr = clamp(finite(requestedAgeMyr, node.ageMyr),
    bounds.minimumAgeMyr, bounds.maximumAgeMyr);
  return node.ageMyr;
}

// Moving a species' temporal anchor invalidates every geographic observation
// attached to that species. The user must place new pins for the new interval.
export function moveEvolutionSpeciesInTime(graph, nodeId, requestedAgeMyr, previousAgeMyr) {
  const node = getEvolutionNode(graph, nodeId);
  if (!node || node.type !== "species") {
    throw new Error("Only species nodes have dated location pins.");
  }
  const previousAge = Number.isFinite(Number(previousAgeMyr)) ? Number(previousAgeMyr) : Number(node.ageMyr);
  const nextAge = moveEvolutionNodeInTime(graph, nodeId, requestedAgeMyr);
  if (Math.abs(nextAge - previousAge) > EPSILON) {
    graph.locationPins = (graph.locationPins || []).filter(pin => pin.speciesNodeId !== nodeId);
  }
  return nextAge;
}

export function validateEvolutionGraph(graph) {
  const errors = [], nodes = new Map((graph?.nodes || []).map(node => [node.id, node]));
  const incoming = new Map();
  for (const node of graph?.nodes || []) {
    if (!NODE_TYPES.has(node.type)) errors.push("Unknown node type: " + node.id);
    if (!Number.isFinite(Number(node.ageMyr)) || node.ageMyr < 0 || node.ageMyr > graph.maxAgeMyr) {
      errors.push("Node is outside the geological time range: " + (node.name || node.label || node.id));
    }
  }
  for (const edge of graph?.edges || []) {
    const source = edge.from === EVOLUTION_GRAPH_ORIGIN ? null : nodes.get(edge.from);
    const target = edge.to === EVOLUTION_GRAPH_PRESENT ? null : nodes.get(edge.to);
    if ((edge.from !== EVOLUTION_GRAPH_ORIGIN && !source) ||
        (edge.to !== EVOLUTION_GRAPH_PRESENT && !target) ||
        edge.from === EVOLUTION_GRAPH_PRESENT || edge.to === EVOLUTION_GRAPH_ORIGIN) {
      errors.push("A lineage connection has a missing or invalid endpoint.");
      continue;
    }
    if (source?.type === "extinction") errors.push("An extinct lineage has a descendant.");
    if (target) {
      incoming.set(target.id, (incoming.get(target.id) || 0) + 1);
      if (incoming.get(target.id) > 1) errors.push("A node has more than one direct ancestor: " + (target.name || target.label || target.id));
    }
    const olderAge = nodeAge(graph, edge.from), youngerAge = nodeAge(graph, edge.to);
    if (olderAge + EPSILON < youngerAge) errors.push("A descendant is older than its ancestor.");
    if (source && target && reaches(graph, target.id, source.id)) errors.push("The graph contains a circular ancestry loop.");
  }
  return { valid: errors.length === 0, errors };
}

export function normalizeEvolutionGraph(saved, planetId, maxAgeMyr = 300) {
  const fallback = createEvolutionGraph(planetId, maxAgeMyr);
  if (!saved || typeof saved !== "object" || saved.schemaVersion !== EVOLUTION_GRAPH_SCHEMA_VERSION) return fallback;
  const graph = createEvolutionGraph(planetId, Math.max(1, finite(saved.maxAgeMyr, maxAgeMyr)));
  const savedCanvasWidth = Math.max(1, finite(saved.canvasWidth, 460));
  graph.canvasWidth = EVOLUTION_GRAPH_CANVAS_WIDTH;
  graph.createdAt = String(saved.createdAt || fallback.createdAt);
  graph.updatedAt = String(saved.updatedAt || fallback.updatedAt);
  const seen = new Set();
  for (const [index, raw] of (Array.isArray(saved.nodes) ? saved.nodes : []).entries()) {
    if (!raw || !NODE_TYPES.has(raw.type)) continue;
    const id = String(raw.id || makeId());
    if (seen.has(id)) continue;
    seen.add(id);
    const node = createEvolutionNode(graph, raw.type, {
      ...raw, id,
      x: finite(raw.x, savedCanvasWidth / 2) * EVOLUTION_GRAPH_CANVAS_WIDTH / savedCanvasWidth,
      ageMyr: finite(raw.ageMyr, 0)
    });
    if (raw.type === "species") {
      node.colour = /^#[0-9a-f]{6}$/i.test(raw.colour || "") ? raw.colour : colourFor(index);
      node.name = String(raw.name || "New species").slice(0, 100);
      node.phenotype = normalizeSpeciesPhenotype(raw.phenotype, node.taxonomicGroup);
      node.phenotypeDescription = String(raw.phenotypeDescription || "").slice(0, 3000);
      node.genes = normalizeSpeciesGenes(raw.genes, node.taxonomicGroup);
      node.domestication = normalizeDomestication(raw.domestication);
      node.environmentalPreferences = normalizeEnvironmentalPreferences(raw.environmentalPreferences);
    }
  }
  const incoming = new Set(), edgeIds = new Set();
  for (const raw of Array.isArray(saved.edges) ? saved.edges : []) {
    if (!raw || !raw.from || !raw.to) continue;
    const id = String(raw.id || makeId());
    if (edgeIds.has(id)) continue;
    if (raw.from !== EVOLUTION_GRAPH_ORIGIN && !seen.has(String(raw.from))) continue;
    if (raw.to !== EVOLUTION_GRAPH_PRESENT && !seen.has(String(raw.to))) continue;
    const source = raw.from === EVOLUTION_GRAPH_ORIGIN ? null : getEvolutionNode(graph, String(raw.from));
    const target = raw.to === EVOLUTION_GRAPH_PRESENT ? null : getEvolutionNode(graph, String(raw.to));
    if (source?.type === "extinction" || raw.from === EVOLUTION_GRAPH_PRESENT || raw.to === EVOLUTION_GRAPH_ORIGIN) continue;
    if (target && incoming.has(target.id)) continue;
    const olderAge = nodeAge(graph, String(raw.from)), youngerAge = nodeAge(graph, String(raw.to));
    if (olderAge === null || youngerAge === null || olderAge + EPSILON < youngerAge) continue;
    if (source && target && reaches(graph, target.id, source.id)) continue;
    graph.edges.push({ id, from: String(raw.from), to: String(raw.to), kind: "ancestry", createdAt: String(raw.createdAt || graph.createdAt) });
    edgeIds.add(id);
    if (target) incoming.add(target.id);
  }
  graph.locationPins = (Array.isArray(saved.locationPins) ? saved.locationPins : []).flatMap(raw => {
    if (!raw || !getEvolutionNode(graph, String(raw.speciesNodeId)) ||
        getEvolutionNode(graph, String(raw.speciesNodeId)).type !== "species") return [];
    const lon = Number(raw.lon), lat = Number(raw.lat), ageMyr = Number(raw.ageMyr);
    if (![lon, lat, ageMyr].every(Number.isFinite) || lat < -90 || lat > 90 ||
        ageMyr < 0 || ageMyr > graph.maxAgeMyr) return [];
    return [{
      id: String(raw.id || makeId()), speciesNodeId: String(raw.speciesNodeId),
      lon: ((lon + 180) % 360 + 360) % 360 - 180, lat, ageMyr,
      hard: raw.hard !== false, createdAt: String(raw.createdAt || graph.createdAt)
    }];
  });
  return graph;
}
