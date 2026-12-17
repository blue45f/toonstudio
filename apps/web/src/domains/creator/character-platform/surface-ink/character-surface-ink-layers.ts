/**
 * 3D 펜선 레이어 조작(G03). 문서의 `layers` 는 아래에서 위 순서다(0 이 맨 아래, 렌더 · PSD 도 이 순서로 쌓는다).
 * 패널은 위에서 아래로 보여 준다.
 *
 * 예전 문서는 레이어가 하나(`default`)뿐이거나 아직 하나도 없다. 레이어가 없으면 패널에 기본 레이어 자리만 보여 주고,
 * 첫 편집 때 `addCharacterSurfaceInkStroke` 가 만드는 것과 같은 모양으로 적는다. 읽기만 해서는 문서를 고치지 않는다
 * (불러오기만 했는데 되돌리기 단계나 자동 저장이 생기지 않게).
 *
 * 규칙:
 *  - 잠긴 레이어의 획은 어떤 함수도 바꾸지 않는다(획 더하기 · 비우기 · 레이어 지우기를 거절한다). 이름 · 보이기 ·
 *    불투명도 · 순서 · 잠금 풀기는 획을 바꾸지 않으므로 잠긴 레이어에서도 된다.
 *  - 숨긴 레이어는 새 획을 받지 않고 비우지도 않는다(보이지 않는 획을 지우지 않게).
 *  - 모든 함수는 바뀐 것이 없거나 거절하면 받은 문서를 그대로 돌려준다. 런타임은 같은 문서인지로 거절을 알고,
 *    `characterSurfaceInkLayerEditBlock` · `characterSurfaceInkStrokeAddBlock` · `characterSurfaceInkLayerRemoveBlock`
 *    으로 안내 문구를 고른다. 문서 검사가 거부할 문서(레이어 · 획 · 표면점 한도 초과, 겹친 식별자)는 만들지 않는다.
 *
 * 순수 모듈이다(three 없음).
 */
import {
  CHARACTER_SURFACE_INK_MAX_ANCHORS,
  CHARACTER_SURFACE_INK_MAX_LAYERS,
  CHARACTER_SURFACE_INK_MAX_STROKES,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkLayer,
  type CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";

export const CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID = "default";
/** `addCharacterSurfaceInkStroke` 가 레이어를 새로 만들 때 쓰는 이름과 같다. */
export const CHARACTER_SURFACE_INK_DEFAULT_LAYER_NAME = "3D 펜선";
export const CHARACTER_SURFACE_INK_LAYER_NAME_LIMIT = 40;

export interface CharacterSurfaceInkLayerView {
  readonly layerId: string;
  readonly name: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly opacity: number;
  readonly strokeCount: number;
  /** 표면 구조가 바뀌었거나 대칭 위치를 아직 못 찾아 지금 표시하지 않는 획 수. */
  readonly pendingCount: number;
  /** 문서에 아직 없는 기본 레이어 자리. 첫 편집 때 적힌다. */
  readonly placeholder: boolean;
  /** 문서 안 위치(0 이 맨 아래). 자리 표시 레이어는 0. */
  readonly index: number;
}

/** 획 편집(그리기 · 지우기 · 비우기)을 막는 이유. */
export type CharacterSurfaceInkLayerEditBlock = "locked" | "hidden";

/**
 * 새 획 더하기를 막는 이유. 잠금 · 숨김에 더해 `missing`(문서에 없는 레이어, 빈 문서의 기본 레이어 자리는 예외),
 * `limit`(획 수 · 표면점 수 안전 한도), `duplicate-id`(문서에 이미 있거나 한 번에 더하는 획끼리 겹치는 식별자 —
 * 문서 검사가 거부한다).
 */
export type CharacterSurfaceInkStrokeAddBlock = CharacterSurfaceInkLayerEditBlock | "missing" | "limit" | "duplicate-id";

/** 레이어 지우기를 막는 이유. `not-empty` 는 사용자 확인을 받으면 지울 수 있다. */
export type CharacterSurfaceInkLayerRemoveBlock = "missing" | "last" | "locked" | "not-empty";

export interface CharacterSurfaceInkLayerRemoveOptions {
  /** 획이 남은 레이어를 지워도 된다고 사용자가 확인했는지. */
  readonly confirmed?: boolean;
}

export interface CharacterSurfaceInkLayerPatch {
  readonly visible?: boolean;
  readonly locked?: boolean;
  readonly opacity?: number;
}

function freezeDocument(layers: readonly CharacterSurfaceInkLayer[]): CharacterSurfaceInkDocument {
  return Object.freeze({ version: 1, layers: Object.freeze([...layers]) });
}

function emptyLayer(layerId: string, name: string): CharacterSurfaceInkLayer {
  return Object.freeze({
    layerId,
    name,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: "normal",
    strokes: Object.freeze([]),
  });
}

function defaultLayer(): CharacterSurfaceInkLayer {
  return emptyLayer(CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID, CHARACTER_SURFACE_INK_DEFAULT_LAYER_NAME);
}

function strokeTotal(document: CharacterSurfaceInkDocument): number {
  return document.layers.reduce((sum, layer) => sum + layer.strokes.length, 0);
}

function anchorTotal(strokes: readonly CharacterSurfaceInkStroke[]): number {
  return strokes.reduce((sum, stroke) => sum + stroke.anchors.length, 0);
}

/** 획을 더해도 문서 검사의 획 수 · 표면점 수 안전 한도 안에 있는지. 넘기면 검사가 문서를 거부하므로 미리 멈춘다. */
function fitsCharacterSurfaceInkLimits(document: CharacterSurfaceInkDocument, strokes: readonly CharacterSurfaceInkStroke[]): boolean {
  const anchors = document.layers.reduce((sum, layer) => sum + anchorTotal(layer.strokes), 0) + anchorTotal(strokes);
  return strokeTotal(document) + strokes.length <= CHARACTER_SURFACE_INK_MAX_STROKES && anchors <= CHARACTER_SURFACE_INK_MAX_ANCHORS;
}

/** 패널 목록(위가 먼저). 레이어가 없으면 기본 레이어 자리 하나. */
export function characterSurfaceInkLayerViews(document: CharacterSurfaceInkDocument): readonly CharacterSurfaceInkLayerView[] {
  if (document.layers.length === 0) {
    return Object.freeze([Object.freeze({
      layerId: CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID,
      name: CHARACTER_SURFACE_INK_DEFAULT_LAYER_NAME,
      visible: true,
      locked: false,
      opacity: 1,
      strokeCount: 0,
      pendingCount: 0,
      placeholder: true,
      index: 0,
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
  if (preferred !== null && document.layers.some((layer) => layer.layerId === preferred)) return preferred;
  return document.layers.at(-1)?.layerId ?? CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID;
}

export function findCharacterSurfaceInkLayer(document: CharacterSurfaceInkDocument, layerId: string): CharacterSurfaceInkLayer | null {
  return document.layers.find((layer) => layer.layerId === layerId) ?? null;
}

/** 빈 문서의 기본 레이어 자리를 실제 레이어로 적는다. 다른 경우에는 그대로. */
function withPlaceholderLayer(document: CharacterSurfaceInkDocument, layerId: string): CharacterSurfaceInkDocument {
  return document.layers.length === 0 && layerId === CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID
    ? freezeDocument([defaultLayer()])
    : document;
}

/** 이름 정리: 제어 문자 · 겹친 공백을 한 칸으로, 앞뒤 공백을 빼고 40자까지. 비면 null. */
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

/** 맨 위에 빈 레이어를 더한다. 빈 문서면 기본 레이어를 먼저 적는다. 상한 · 빈 이름 · 겹치는 식별자면 그대로. */
export function addCharacterSurfaceInkLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  name: string,
): CharacterSurfaceInkDocument {
  const base = withPlaceholderLayer(document, CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID);
  const cleanName = normalizeCharacterSurfaceInkLayerName(name);
  if (!cleanName || layerId.trim().length === 0 || base.layers.length >= CHARACTER_SURFACE_INK_MAX_LAYERS
    || base.layers.some((layer) => layer.layerId === layerId)) return document;
  return freezeDocument([...base.layers, emptyLayer(layerId, cleanName)]);
}

/** 한 레이어의 속성을 바꾼다. 바뀐 것이 없으면(기본 레이어 자리 포함) 받은 문서를 그대로 돌려준다. */
function patchLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  patch: (layer: CharacterSurfaceInkLayer) => CharacterSurfaceInkLayer,
): CharacterSurfaceInkDocument {
  const base = withPlaceholderLayer(document, layerId);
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

/** 보이기 · 잠그기 · 불투명도(0~1, 0.01 단위)를 바꾼다. 숫자가 아닌 불투명도는 무시한다. */
export function updateCharacterSurfaceInkLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  patch: CharacterSurfaceInkLayerPatch,
): CharacterSurfaceInkDocument {
  const opacity = patch.opacity === undefined || !Number.isFinite(patch.opacity)
    ? undefined
    : Math.round(Math.min(1, Math.max(0, patch.opacity)) * 100) / 100;
  return patchLayer(document, layerId, (layer) => {
    const visible = patch.visible ?? layer.visible;
    const locked = patch.locked ?? layer.locked;
    const nextOpacity = opacity ?? layer.opacity;
    return visible === layer.visible && locked === layer.locked && nextOpacity === layer.opacity
      ? layer
      : Object.freeze({ ...layer, visible, locked, opacity: nextOpacity });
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

/** 레이어가 받는 획 편집(그리기 · 지우기 · 비우기)을 막는 이유. 잠금이 숨김보다 먼저다. 막지 않으면 null. */
export function characterSurfaceInkLayerEditBlock(
  document: CharacterSurfaceInkDocument,
  layerId: string,
): CharacterSurfaceInkLayerEditBlock | null {
  const layer = findCharacterSurfaceInkLayer(document, layerId);
  if (!layer) return null;
  if (layer.locked) return "locked";
  if (!layer.visible) return "hidden";
  return null;
}

function hasDuplicateStrokeId(document: CharacterSurfaceInkDocument, strokes: readonly CharacterSurfaceInkStroke[]): boolean {
  const strokeIds = new Set(document.layers.flatMap((layer) => layer.strokes.map((stroke) => stroke.strokeId)));
  for (const stroke of strokes) {
    if (strokeIds.has(stroke.strokeId)) return true;
    strokeIds.add(stroke.strokeId);
  }
  return false;
}

/**
 * 새 획들을 이 레이어에 더할 수 없는 이유(없는 레이어 → 잠금 · 숨김 → 안전 한도 → 겹친 식별자 차례로 본다).
 * 더할 수 있거나 더할 획이 없으면 null. `addCharacterSurfaceInkStrokesToLayer` 가 거절하는 경우와 같아서 런타임은
 * 거절당했을 때 이 값으로 안내 문구를 고른다.
 */
export function characterSurfaceInkStrokeAddBlock(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  strokes: readonly CharacterSurfaceInkStroke[],
): CharacterSurfaceInkStrokeAddBlock | null {
  if (strokes.length === 0) return null;
  const base = withPlaceholderLayer(document, layerId);
  if (!findCharacterSurfaceInkLayer(base, layerId)) return "missing";
  const edit = characterSurfaceInkLayerEditBlock(base, layerId);
  if (edit !== null) return edit;
  if (!fitsCharacterSurfaceInkLimits(document, strokes)) return "limit";
  return hasDuplicateStrokeId(document, strokes) ? "duplicate-id" : null;
}

/**
 * 새 획들을 한 레이어 맨 위에 한 번에 더한다(대칭 원본과 짝을 한 되돌리기 단계로 묶을 때도 이 함수 하나).
 * `characterSurfaceInkStrokeAddBlock` 이 이유를 주는 경우(잠기거나 숨긴 레이어, 문서에 없는 레이어, 안전 한도,
 * 겹친 식별자)에는 받은 문서를 그대로 돌려준다. 그래서 결과 문서는 늘 문서 검사를 통과한다. 호출하는 쪽은
 * `resolveCharacterSurfaceInkActiveLayer` 로 고른 레이어를 넘긴다.
 */
export function addCharacterSurfaceInkStrokesToLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  strokes: readonly CharacterSurfaceInkStroke[],
): CharacterSurfaceInkDocument {
  if (strokes.length === 0 || characterSurfaceInkStrokeAddBlock(document, layerId, strokes) !== null) return document;
  const base = withPlaceholderLayer(document, layerId);
  const target = findCharacterSurfaceInkLayer(base, layerId);
  if (!target) return document;
  return freezeDocument(base.layers.map((layer) => layer === target
    ? Object.freeze({ ...layer, strokes: Object.freeze([...layer.strokes, ...strokes]) })
    : layer));
}

/** 한 레이어의 획을 모두 지운다. 잠기거나 숨긴 레이어, 없는 레이어, 이미 빈 레이어면 그대로. */
export function clearCharacterSurfaceInkLayer(document: CharacterSurfaceInkDocument, layerId: string): CharacterSurfaceInkDocument {
  const target = findCharacterSurfaceInkLayer(document, layerId);
  if (!target || target.strokes.length === 0 || characterSurfaceInkLayerEditBlock(document, layerId) !== null) return document;
  return freezeDocument(document.layers.map((layer) => layer === target
    ? Object.freeze({ ...layer, strokes: Object.freeze([]) })
    : layer));
}

/** 레이어를 지울 수 없는 이유. 지울 수 있으면 null. 획이 남은 레이어는 확인을 받아야 지운다. */
export function characterSurfaceInkLayerRemoveBlock(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  options: CharacterSurfaceInkLayerRemoveOptions = {},
): CharacterSurfaceInkLayerRemoveBlock | null {
  const layer = findCharacterSurfaceInkLayer(document, layerId);
  if (!layer) return "missing";
  if (document.layers.length <= 1) return "last";
  if (layer.locked) return "locked";
  if (layer.strokes.length > 0 && options.confirmed !== true) return "not-empty";
  return null;
}

/** 레이어를 지운다. 마지막 레이어 · 잠긴 레이어는 지우지 않고, 획이 남은 레이어는 확인을 받았을 때만 지운다. */
export function removeCharacterSurfaceInkLayer(
  document: CharacterSurfaceInkDocument,
  layerId: string,
  options: CharacterSurfaceInkLayerRemoveOptions = {},
): CharacterSurfaceInkDocument {
  if (characterSurfaceInkLayerRemoveBlock(document, layerId, options) !== null) return document;
  return freezeDocument(document.layers.filter((layer) => layer.layerId !== layerId));
}
