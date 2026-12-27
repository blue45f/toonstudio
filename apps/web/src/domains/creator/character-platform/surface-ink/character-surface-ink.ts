/** 호환 재수출 — 순수 계약 정본은 `contracts/character-document/character-surface-ink.ts`에 둔다. */
export {
  CHARACTER_SURFACE_INK_MAX_ANCHORS, CHARACTER_SURFACE_INK_MAX_LAYERS, CHARACTER_SURFACE_INK_MAX_STROKES,
  CHARACTER_SURFACE_INK_PAIR_ID_PATTERN, addCharacterSurfaceInkStroke, buildCharacterSurfaceInkRibbon,
  characterSurfaceInkPairIssue, characterSurfaceInkWidthFactor, createEmptyCharacterSurfaceInkDocument,
  evaluateCharacterSurfaceInkAnchor, isCharacterSurfaceInkPairId, markCharacterSurfaceInkTopology,
  removeCharacterSurfaceInkStroke, resampleCharacterInkPositions, sanitizeCharacterSurfaceInkStyle,
  validateCharacterSurfaceInkDocument,
} from "../../contracts/character-document/character-surface-ink";
export type {
  CharacterInkVector2, CharacterInkVector3, CharacterInkVector4, CharacterSurfaceInkAnchor,
  CharacterSurfaceInkColorSource, CharacterSurfaceInkDocument, CharacterSurfaceInkLayer,
  CharacterSurfaceInkPartScope, CharacterSurfaceInkRibbon, CharacterSurfaceInkStroke,
  CharacterSurfaceInkStyle, CharacterTriangleSurface,
} from "../../contracts/character-document/character-surface-ink";
