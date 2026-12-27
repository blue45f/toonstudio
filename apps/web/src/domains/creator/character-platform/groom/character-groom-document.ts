/** 호환 재수출 — 순수 계약 정본은 `contracts/character-document/character-groom-document.ts`에 둔다. */
export {
  CHARACTER_GROOM_DOCUMENT_VERSION, CharacterGroomDocumentError, buildCharacterGroomRibbon,
  createEmptyCharacterGroomDocument, markCharacterGroomTopology, resampleCharacterGroomGuide,
  validateCharacterGroomDocument,
} from "../../contracts/character-document/character-groom-document";
export type {
  CharacterGroomDocument, CharacterGroomGroup, CharacterGroomGuideCurve, CharacterGroomGuidePoint,
  CharacterGroomProfile, CharacterGroomRibbon, CharacterGroomSurfaceAnchor, CharacterGroomVector2,
  CharacterGroomVector3,
} from "../../contracts/character-document/character-groom-document";
