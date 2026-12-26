/** 호환 재수출 — 순수 계약 정본은 `contracts/character-document/character-document-v3.ts`에 둔다. */
export {
  CHARACTER_DOCUMENT_SCHEMA_VERSION_V3,
  CharacterDocumentV3Error,
  characterDocumentV3PoseTransform,
  isCharacterDocumentV3,
  migrateCharacterDocumentV2ToV3,
  parseCharacterDocumentV3,
  serializeCharacterDocumentV3,
  validateCharacterDocumentV3,
} from "../../contracts/character-document/character-document";
export type {
  CharacterDeformationLayerV3,
  CharacterDocumentV3,
  CharacterMaterialOverrideV3,
  CharacterSemanticOutputRecipeV3,
  CharacterSurfacePaintLayerV3,
  CharacterTopologyBindingV3,
} from "../../contracts/character-document/character-document";
