/** 호환 재수출 — 순수 계약 정본은 `contracts/character-document/character-linked-layer.ts`에 둔다. */
export {
  CHARACTER_LINKED_LAYER_VERSION, CharacterLinkedLayerError, createCharacterLinkedLayer,
  reconcileCharacterLinkedLayer, refreshCharacterLinkedLayerArtifacts, validateCharacterLinkedLayer,
} from "../../contracts/character-document/character-linked-layer";
export type {
  CharacterLinkedLayerAnchor, CharacterLinkedLayerArtifacts, CharacterLinkedLayerConflict,
  CharacterLinkedLayerConflictCode, CharacterLinkedLayerDocument, CharacterLinkedLayerQuaternion,
  CharacterLinkedLayerReconcileInput, CharacterLinkedLayerVector2, CharacterLinkedLayerVector3,
} from "../../contracts/character-document/character-linked-layer";
