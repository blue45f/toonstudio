/**
 * 3D 펜선 레이어 조작(G03). 문서의 `layers` 는 아래에서 위 순서다(0 이 맨 아래, 렌더 · PSD 도 이 순서로 쌓는다).
 * 패널은 위에서 아래로 보여 준다.
 *
 * 예전 문서는 레이어가 하나(`default`)뿐이거나 아직 하나도 없다. 레이어가 없으면 패널에 기본 레이어 자리만 보여 주고,
 * 첫 편집 때 `addCharacterSurfaceInkStroke` 와 같은 모양으로 만든다. 읽기만 해서는 문서를 고치지 않는다.
 *
 * 모든 함수는 바뀐 것이 없으면 받은 문서를 그대로 돌려준다(되돌리기 기록을 쌓지 않게).
 */
import { addCharacterSurfaceInkStroke } from "./character-surface-ink";

import type { CharacterSurfaceInkDocument, CharacterSurfaceInkLayer, CharacterSurfaceInkStroke } from "./character-surface-ink";

export const CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID = "default";
/** `addCharacterSurfaceInkStroke` 가 레이어를 새로 만들 때 쓰는 이름과 같다. */
export const CHARACTER_SURFACE_INK_DEFAULT_LAYER_NAME = "3D 펜선";
/** 계약 검증의 레이어 상한과 같다. */
export const CHARACTER_SURFACE_INK_LAYER_LIMIT = 32;
export const CHARACTER_SURFACE_INK_LAYER_NAME_LIMIT = 40;

export interface CharacterSurfaceInkLayerView {
  readonly layerId: string;
  readonly name: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly opacity: number;
  readonly strokeCount: number;
  /** 표면 구조가 바뀌었거나 대칭 위치를 못 찾아 지금 표시하지 않는 획 수. */
  readonly pendingCount: number;
  /** 문서에 아직 없는 기본 레이어 자리. 첫 편집 때 만들어진다. */
  readonly placeholder: boolean;
  /** 문서 안 위치(0 이 맨 아래). 자리 표시 레이어는 0. */
  readonly index: number;
}

function freezeDocument(layers: readonly CharacterSurfaceInkLayer[]): CharacterSurfaceInkDocument {
  return Object.freeze({ version: 1, layers: Object.freeze([...layers]) });
}

function defaultLayer(): CharacterSurfaceInkLayer {
  return Object.freeze({
    layerId: CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID,
    name: CHARACTER_SURFACE_INK_DEFAULT_LAYER_NAME,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: "normal",
    strokes: Object.freeze([]),
  });
}

/** 패널 목록(위가 먼저). 레이어가 없으면 기본 레이어 자리 하나. */
export function characterSurfaceInkLayerViews(document: CharacterSurfaceInkDocument): readonly CharacterSurfaceInkLayerView[] {
  if (document.layers.length === 0) {
    const layer = defaultLayer();
    return Object.freeze([Object.freeze({
      layerId: layer.layerId, name: layer.name, visible: true, locked: false, opacity: 1,
      strokeCount: 0, pendingCount: 0, placeholder: true, index: 0,
    })]);
  }
  return Object.freeze(document.layers.map((layer, index) => Object.freeze({
    layerId: layer.layerId,
    name: layer.name,
    visible: layer.visible,
    locked: layer.locked,
    opacity: layer.opacity,
    strokeCount: layer.strokes.length,
    pendingCount: layer.strokes.filter((stroke) => stroke.status !== "valid").length,
    placeholder: false,
    index,
  })).reverse());
}

/** 고른 레이어가 아직 있으면 그대로, 없으면 맨 위 레이어(레이어가 없으면 기본 레이어 자리). */
export function resolveCharacterSurfaceInkActiveLayer(document: CharacterSurfaceInkDocument, preferred: string | null): string {
  if (preferred && document.layers.some((layer) => layer.layerId === preferred)) return preferred;
  return document.layers.at(-1)?.layerId ?? CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID;
}

export function findCharacterSurfaceInkLayer(document: CharacterSurfaceInkDocument, layerId: string): CharacterSurfaceInkLayer | null {
  return document.layers.find((layer) => layer.layerId === layerId) ?? null;
}

/** 레이어가 잠겨 있는지. 문서에 없는 기본 레이어 자리는 잠겨 있지 않다. */
export function isCharacterSurfaceInkLayerLocked(document: CharacterSurfaceInkDocument, layerId: string): boolean {
  return findCharacterSurfaceInkLayer(document, layerId)?.locked === true;
}

/** 기본 레이어 자리를 실제 레이어로 만든다. 다른 레이어가 이미 있으면 그대로. */
export function ensureCharacterSurfaceInkLayer(document: CharacterSurfaceInkDocument, layerId: string): CharacterSurfaceInkDocument {
  if (document.layers.some((layer) => layer.layerId === layerId)) return document;
  if (layerId !== CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID || document.layers.length > 0) return document;
  return freezeDocument([defaultLayer()]);
}

/** 이름 정리: 앞뒤 공백 · 제어 문자를 빼고 40자까지. 비면 null. */
export function normalizeCharacterSurfaceInkLayerName(value: string): string | null {
  const cleaned = value.replace(/\p{Cc}+/gu, " ").replace(/\s+/gu, " ").trim();
  if (!cleaned) return null;
  return Array.from(cleaned).slice(0, CHARACTER_SURFACE_INK_LAYER_NAME_LIMIT).join("").trim();
}

/** 「펜선 레이어 N」 중 아직 쓰지 않은 이름. 레이어가 없으면 기본 레이어가 1번이 되므로 2부터 센다. */
export function nextCharacterSurfaceInkLayerName(document: CharacterSurfaceInkDocument): string {
  const names = new Set(document.layers.map((layer) => layer.name));
  for (let number = Math.max(1, document.layers.length) + 1; ; number += 1) {
    const name = `펜선 레이어 ${number}`;
    if (!names.has(name)) return name;
  }
}

/** 맨 위에 빈 레이어를 더한다. 상한이면 그대로. */
export function addCharacterSurfaceInkLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  name: string,
): CharacterSurfaceInkDocument {
  const base = ensureCharacterSurfaceInkLayer(document, CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID);
  const cleanName = normalizeCharacterSurfaceInkLayerName(name);
  if (!cleanName || !layerId.trim() || base.layers.length >= CHARACTER_SURFACE_INK_LAYER_LIMIT
    || base.layers.some((layer) => layer.layerId === layerId)) return document;
  return freezeDocument([...base.layers, Object.freeze({
    layerId,
    name: cleanName,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: "normal" as const,
    strokes: Object.freeze([]),
  })]);
}

function patchLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  patch: (layer: CharacterSurfaceInkLayer) => CharacterSurfaceInkLayer,
): CharacterSurfaceInkDocument {
  const base = ensureCharacterSurfaceInkLayer(document, layerId);
  let changed = false;
  const layers = base.layers.map((layer) => {
    if (layer.layerId !== layerId) return layer;
    const next = patch(layer);
    if (next !== layer) changed = true;
    return next;
  });
  return changed ? freezeDocument(layers) : document;
}

export function renameCharacterSurfaceInkLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  name: string,
): CharacterSurfaceInkDocument {
  const cleanName = normalizeCharacterSurfaceInkLayerName(name);
  if (!cleanName) return document;
  return patchLayer(document, layerId, (layer) => layer.name === cleanName ? layer : Object.freeze({ ...layer, name: cleanName }));
}

export interface CharacterSurfaceInkLayerPatch {
  readonly visible?: boolean;
  readonly locked?: boolean;
  readonly opacity?: number;
}

export function updateCharacterSurfaceInkLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  patch: CharacterSurfaceInkLayerPatch,
): CharacterSurfaceInkDocument {
  const opacity = patch.opacity === undefined || !Number.isFinite(patch.opacity)
    ? undefined : Math.round(Math.min(1, Math.max(0, patch.opacity)) * 100) / 100;
  return patchLayer(document, layerId, (layer) => {
    const next = {
      ...layer,
      ...(patch.visible === undefined ? {} : { visible: patch.visible }),
      ...(patch.locked === undefined ? {} : { locked: patch.locked }),
      ...(opacity === undefined ? {} : { opacity }),
    };
    return next.visible === layer.visible && next.locked === layer.locked && next.opacity === layer.opacity
      ? layer : Object.freeze(next);
  });
}

/** `up` 은 한 칸 위(문서에서는 한 칸 뒤)로, `down` 은 한 칸 아래로 옮긴다. 끝이면 그대로. */
export function moveCharacterSurfaceInkLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  direction: "up" | "down",
): CharacterSurfaceInkDocument {
  const index = document.layers.findIndex((layer) => layer.layerId === layerId);
  const target = direction === "up" ? index + 1 : index - 1;
  if (index < 0 || target < 0 || target >= document.layers.length) return document;
  const layers = [...document.layers];
  const [moved] = layers.splice(index, 1);
  if (!moved) return document;
  layers.splice(target, 0, moved);
  return freezeDocument(layers);
}

/** 빈 레이어만 지운다(획을 잃지 않게). 마지막 남은 레이어는 지우지 않는다. */
export function removeCharacterSurfaceInkLayer(document: CharacterSurfaceInkDocument, layerId: string): CharacterSurfaceInkDocument {
  const layer = findCharacterSurfaceInkLayer(document, layerId);
  if (!layer || layer.strokes.length > 0 || document.layers.length <= 1) return document;
  return freezeDocument(document.layers.filter((entry) => entry.layerId !== layerId));
}

/** 새 획들을 한 레이어에 더한다. 레이어가 없으면 기본 레이어와 같은 모양으로 만든다(예전 동작). */
export function addCharacterSurfaceInkStrokesToLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  strokes: readonly CharacterSurfaceInkStroke[],
): CharacterSurfaceInkDocument {
  let next = document;
  for (const stroke of strokes) next = addCharacterSurfaceInkStroke(next, layerId, stroke);
  return next;
}

/** 레이어가 받는 편집(그리기 · 지우기)을 막는 이유. 막지 않으면 null. */
export function characterSurfaceInkLayerEditBlock(
  document: CharacterSurfaceInkDocument,
  layerId: string,
): "locked" | "hidden" | null {
  const layer = findCharacterSurfaceInkLayer(document, layerId);
  if (!layer) return null;
  if (layer.locked) return "locked";
  if (!layer.visible) return "hidden";
  return null;
}
