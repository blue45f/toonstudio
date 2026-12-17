/**
 * 3D 펜선 레이어 동작(G03 D3 · D12). 동작마다 문서 커밋은 한 번이고(되돌리기 한 단계), 바뀌는 것이 없으면 커밋하지
 * 않는다. 불투명도 슬라이더는 끄는 동안 뷰포트 재질만 바꾸고(미리보기) 놓을 때 한 번 커밋한다.
 */
import { useCallback } from "react";

import { CHARACTER_SURFACE_INK_MAX_LAYERS } from "../../contracts/character-document/character-surface-ink-schema";

import { createCharacterSurfaceInkId } from "./character-surface-ink-ids";
import {
  addCharacterSurfaceInkLayer,
  characterSurfaceInkLayerEditBlock,
  characterSurfaceInkLayerRemoveBlock,
  clearCharacterSurfaceInkLayer,
  findCharacterSurfaceInkLayer,
  moveCharacterSurfaceInkLayer,
  nextCharacterSurfaceInkLayerName,
  normalizeCharacterSurfaceInkLayerName,
  removeCharacterSurfaceInkLayer,
  renameCharacterSurfaceInkLayer,
  updateCharacterSurfaceInkLayer,
} from "./character-surface-ink-layers";
import { characterSurfaceInkNotices as notices } from "./character-surface-ink-notices";
import { applyCharacterSurfaceInkLayerOpacity } from "./character-surface-ink-three-mesh";

import type { CharacterSurfaceInkLayerPatch } from "./character-surface-ink-layers";
import type { CharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink-schema";
import type { RefObject } from "react";
import type { Object3D } from "three";

export interface CharacterSurfaceInkLayerActions {
  readonly selectLayer: (layerId: string) => void;
  readonly addLayer: () => boolean;
  readonly renameLayer: (layerId: string, name: string) => boolean;
  readonly setLayerVisible: (layerId: string, visible: boolean) => void;
  readonly setLayerLocked: (layerId: string, locked: boolean) => void;
  /** 끄는 동안의 미리보기. 문서는 바꾸지 않는다. */
  readonly previewLayerOpacity: (layerId: string, opacity: number) => void;
  /** 놓을 때 한 번 커밋한다. */
  readonly setLayerOpacity: (layerId: string, opacity: number) => void;
  readonly moveLayer: (layerId: string, direction: "up" | "down") => void;
  /** 획이 남은 레이어는 `confirmed` 가 true 일 때만 지운다. 지웠으면 true. */
  readonly removeLayer: (layerId: string, confirmed: boolean) => boolean;
  /** 활성 레이어의 획만 비운다(잠기거나 숨긴 레이어는 거절). */
  readonly clear: () => void;
}

export interface CharacterSurfaceInkLayerActionOptions {
  readonly documentRef: RefObject<CharacterSurfaceInkDocument>;
  readonly activeLayerId: string;
  readonly editable: boolean;
  readonly selectPreferredLayer: (layerId: string) => void;
  readonly commitDocument: (next: CharacterSurfaceInkDocument) => boolean;
  readonly notify: (notice: string | null) => void;
  readonly inkGroupRef: RefObject<Object3D | null>;
  readonly invalidate: () => void;
}

export function useCharacterSurfaceInkLayerActions({
  documentRef,
  activeLayerId,
  editable,
  selectPreferredLayer,
  commitDocument,
  notify,
  inkGroupRef,
  invalidate,
}: CharacterSurfaceInkLayerActionOptions): CharacterSurfaceInkLayerActions {
  /** 바뀐 문서만 커밋한다. 커밋했으면 true. */
  const commitIfChanged = useCallback((next: CharacterSurfaceInkDocument): boolean =>
    next !== documentRef.current && commitDocument(next), [commitDocument, documentRef]);

  const patchLayer = useCallback((layerId: string, patch: CharacterSurfaceInkLayerPatch): boolean =>
    commitIfChanged(updateCharacterSurfaceInkLayer(documentRef.current, layerId, patch)), [commitIfChanged, documentRef]);

  /** 뷰포트 재질의 레이어 불투명도를 바꾸고, 바뀌었으면 화면을 다시 그린다. */
  const showOpacity = useCallback((layerId: string, opacity: number) => {
    const group = inkGroupRef.current;
    if (group && applyCharacterSurfaceInkLayerOpacity(group, layerId, opacity) > 0) invalidate();
  }, [inkGroupRef, invalidate]);

  const selectLayer = useCallback((layerId: string) => selectPreferredLayer(layerId), [selectPreferredLayer]);

  const addLayer = useCallback((): boolean => {
    const document = documentRef.current;
    if (document.layers.length >= CHARACTER_SURFACE_INK_MAX_LAYERS) {
      notify(notices.layerLimit(CHARACTER_SURFACE_INK_MAX_LAYERS));
      return false;
    }
    const layerId = createCharacterSurfaceInkId("layer");
    if (!layerId) {
      notify(notices.layerIdUnavailable());
      return false;
    }
    const name = nextCharacterSurfaceInkLayerName(document);
    const next = addCharacterSurfaceInkLayer(document, layerId, name);
    if (next === document) {
      notify(notices.layerIdUnavailable());
      return false;
    }
    if (!commitDocument(next)) return false;
    selectPreferredLayer(layerId);
    notify(notices.layerAdded(name));
    return true;
  }, [commitDocument, documentRef, notify, selectPreferredLayer]);

  const renameLayer = useCallback((layerId: string, name: string): boolean => {
    const cleanName = normalizeCharacterSurfaceInkLayerName(name);
    if (!cleanName) {
      notify(notices.layerNameInvalid());
      return false;
    }
    const document = documentRef.current;
    const next = renameCharacterSurfaceInkLayer(document, layerId, cleanName);
    return next === document || commitDocument(next);
  }, [commitDocument, documentRef, notify]);

  const setLayerVisible = useCallback((layerId: string, visible: boolean) => {
    patchLayer(layerId, { visible });
  }, [patchLayer]);

  const setLayerLocked = useCallback((layerId: string, locked: boolean) => {
    patchLayer(layerId, { locked });
  }, [patchLayer]);

  const previewLayerOpacity = useCallback((layerId: string, opacity: number) => {
    if (editable && Number.isFinite(opacity)) showOpacity(layerId, opacity);
  }, [editable, showOpacity]);

  const setLayerOpacity = useCallback((layerId: string, opacity: number) => {
    if (patchLayer(layerId, { opacity })) return;
    // 커밋하지 않았으면(값이 같거나 편집할 수 없음) 미리보기를 저장된 값으로 되돌린다.
    showOpacity(layerId, findCharacterSurfaceInkLayer(documentRef.current, layerId)?.opacity ?? 1);
  }, [documentRef, patchLayer, showOpacity]);

  const moveLayer = useCallback((layerId: string, direction: "up" | "down") => {
    commitIfChanged(moveCharacterSurfaceInkLayer(documentRef.current, layerId, direction));
  }, [commitIfChanged, documentRef]);

  const removeLayer = useCallback((layerId: string, confirmed: boolean): boolean => {
    const document = documentRef.current;
    const block = characterSurfaceInkLayerRemoveBlock(document, layerId, { confirmed });
    if (block) {
      notify(notices.layerRemoveBlocked(block));
      return false;
    }
    const name = findCharacterSurfaceInkLayer(document, layerId)?.name ?? "";
    if (!commitIfChanged(removeCharacterSurfaceInkLayer(document, layerId, { confirmed }))) return false;
    notify(notices.layerRemoved(name));
    return true;
  }, [commitIfChanged, documentRef, notify]);

  const clear = useCallback(() => {
    const document = documentRef.current;
    const block = characterSurfaceInkLayerEditBlock(document, activeLayerId);
    if (block) {
      notify(notices.blocked(block, "clear"));
      return;
    }
    const next = clearCharacterSurfaceInkLayer(document, activeLayerId);
    if (next === document) {
      notify(notices.layerEmpty());
      return;
    }
    if (commitDocument(next)) notify(notices.layerCleared(findCharacterSurfaceInkLayer(document, activeLayerId)?.name ?? ""));
  }, [activeLayerId, commitDocument, documentRef, notify]);

  return {
    selectLayer,
    addLayer,
    renameLayer,
    setLayerVisible,
    setLayerLocked,
    previewLayerOpacity,
    setLayerOpacity,
    moveLayer,
    removeLayer,
    clear,
  };
}
