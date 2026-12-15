export {
    createDefaultMagicalConfiguration, normalizeMagicalConfiguration, createMagicalField,
    MAGICAL_FIELD_DEFINITIONS, MAGICAL_FIELD_DEFAULTS, MAGICAL_FIELD_TYPES,
    MAGICAL_MATERIAL_CATEGORIES, MAGICAL_DEPOSIT_HOSTS, MAGICAL_BIO_COMPONENTS,
    MAGICAL_FIELD_TYPES_BY_OUTPUT_KIND, MAGICAL_DERIVED_OPERATIONS, VECTOR_DISPLAY_DEFAULTS,
    getSphericalVectorLineCount
} from "./magical-resources/model.js";
export { magicalFieldFalloff, sampleMagicalMaterialStrengths } from "./magical-resources/engine.js";
export { paintMagicalResource } from "./magical-resources/renderer.js";
