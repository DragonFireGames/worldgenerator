export {
    createDefaultMagicalConfiguration, normalizeMagicalConfiguration, createMagicalField,
    MAGICAL_FIELD_DEFINITIONS, MAGICAL_FIELD_DEFAULTS, MAGICAL_FIELD_TYPES,
    MAGICAL_MATERIAL_CATEGORIES, MAGICAL_DEPOSIT_HOSTS, MAGICAL_BIO_COMPONENTS, VECTOR_DISPLAY_DEFAULTS
} from "./magical-resources/model.js";
export { magicalFieldFalloff, sampleMagicalMaterialStrengths } from "./magical-resources/engine.js";
export { paintMagicalResource } from "./magical-resources/renderer.js";
