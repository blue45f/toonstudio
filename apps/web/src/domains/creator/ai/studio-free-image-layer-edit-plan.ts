/**
 * 그림 레이어 AI 지우기·채우기·넓히기의 계획(순수·결정적, DOM·네트워크 없음, REA 8회차).
 *
 * - planStudioFreeLayerExpandPadding: 넓힐 방향·양(또는 컷 테두리·페이지 폭 프리셋)을 자연 px 여백으로 바꾼다. 화면에서
 *   고른 방향은 반전된 그림이면 반대쪽 자연 여백이 된다(자르기와 같은 되반전 규약). 돌린 그림은 화면 방향과 레이어 방향이
 *   달라 거절한다. 넓힌 사각형을 담는 정사각형 한 변의 제곱이 상한을 넘으면 보내기 전에 거절한다(하루 장수를 쓰지 않는다).
 * - planStudioFreeLayerExpandFrame: 넓힌 뒤 프레임. 자연 px당 표시 배율을 유지하고, 요소 왼쪽 위 기준 회전을 따라
 *   왼쪽 위를 옮겨 원래 그림의 네 꼭짓점이 캔버스에서 제자리에 남게 한다. 저장된 선택을 옮길 배율·이동도 함께 준다.
 *   커밋 계획이 반영할 때의 요소로 다시 부르므로, 결과를 기다리는 사이 옮기거나 키우거나 돌리거나 뒤집어도 맞는다.
 * - dilateStudioFreeLayerMask: 지우기 마스크를 칠한 사각형 ± 반경 안에서만 넓힌다(물체 가장자리 띠가 남지 않게).
 * - planStudioFreeLayerEditCommit: 같은 레이어의 src(넓히기는 프레임·저장된 선택도)를 바꾸고, 원본을 숨김·잠금
 *   백업으로 바로 아래에 한 번만 넣은 다음 요소 목록을 만든다(REA 7 lettering/studio-dialogue-ocr-commit-plan.ts와
 *   같은 형태). 호출부가 commit 한 번으로 반영하므로 되돌리기 한 번에 모두 돌아온다.
 * - planStudioFreeLayerEditNewLayer: 그림이 바뀌어 덮어쓰지 않을 때 결과를 새 레이어로 넣는다(클리핑·획 기록은 옮기지
 *   않고, 잠기거나 숨긴 그룹에는 넣지 않는다).
 * - mergeStudioFreeLayerEditProvenance: 원래 AI 생성 그림이면 "generated"를 낮추지 않는다(게시 AI 생성 고지 유지).
 */
import { findGroup, isEffectivelyLocked, type LayerGroup } from "../layer/layers";

import { studioFreeLayerEditBackupRequired } from "./studio-free-image-layer-edit-target";

import type { El } from "../studio-element-model";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { StudioSavedSelectionLibrary } from "../workspace/saved-selections";
import type { PixelSelection, SelectionSubpath } from "../studio-selection-tools";
import type { StudioFreeExtendPadding } from "./studio-ai-free-image-extend";
import type { StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";

export const STUDIO_FREE_LAYER_EDIT_BACKUP_SUFFIX = "-ai-edit-original";

type ImageLayer = Extract<El, { type: "image" }>;

export interface StudioFreeLayerNaturalSize {
  readonly width: number;
  readonly height: number;
}

export type StudioFreeLayerExpandRatio = 0.25 | 0.5 | 1;

export interface StudioFreeLayerExpandSides {
  readonly top: boolean;
  readonly bottom: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

/** 넓히기 요청: 컷 테두리까지, 페이지 폭까지, 또는 화면 방향 + 양(자연 크기의 비율). */
export type StudioFreeLayerExpandRequest =
  | { readonly kind: "frame" }
  | { readonly kind: "page" }
  | { readonly kind: "sides"; readonly sides: StudioFreeLayerExpandSides; readonly ratio: StudioFreeLayerExpandRatio };

export interface StudioFreeLayerExpandContext {
  /** 그림을 자르는 컷 프레임(frameClipId의 프레임). 없으면 null. */
  readonly frame: { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly rotation?: number } | null;
  readonly pageWidth: number;
  /** 정사각형 한 변의 제곱 상한(studioFreeLayerEditPixelLimit). */
  readonly pixelLimit: number;
}

export type StudioFreeLayerExpandPlan =
  | {
      readonly ok: true;
      /** 그림 원본 방향의 자연 px 여백. */
      readonly padding: StudioFreeExtendPadding;
      readonly width: number;
      readonly height: number;
    }
  | { readonly ok: false; readonly reason: "none" | "rotated" | "noFrame" }
  | { readonly ok: false; readonly reason: "tooLarge"; readonly limit: number };

/** 부동소수 잔차로 보는 각도(도)·거리(캔버스 단위). */
const EPSILON = 1e-6;

function isZeroRotation(rotation: number | undefined): boolean {
  const value = rotation ?? 0;
  if (!Number.isFinite(value)) return false;
  const turn = ((value % 360) + 360) % 360;
  return turn < EPSILON || 360 - turn < EPSILON;
}

/** 고를 수 있는 넓히기: 컷 테두리는 컷에 잘린 그림, 페이지 폭은 페이지보다 좁은 그림이고, 방향 버튼을 포함해 모두 회전이 0일 때만. */
export function studioFreeLayerExpandPresets(
  el: ImageLayer,
  frame: StudioFreeLayerExpandContext["frame"],
  pageWidth: number,
): { readonly frame: boolean; readonly page: boolean; readonly sides: boolean } {
  const unrotated = isZeroRotation(el.rotation);
  return {
    frame: unrotated && frame !== null && isZeroRotation(frame.rotation),
    page: unrotated && el.width < pageWidth,
    sides: unrotated,
  };
}

/** 캔버스 거리 → 자연 px(올림). 음수는 0. */
function toNatural(canvasDistance: number, scale: number): number {
  return canvasDistance > EPSILON && scale > 0 ? Math.ceil(canvasDistance / scale - EPSILON) : 0;
}

/**
 * 넓힐 여백을 정한다(설계 §5.5). 돌린 그림은 화면의 위·아래·왼쪽·오른쪽이 레이어의 변과 달라 방향 버튼도 프리셋도
 * 쓰지 않는다(rotated).
 */
export function planStudioFreeLayerExpandPadding(
  el: ImageLayer,
  natural: StudioFreeLayerNaturalSize,
  request: StudioFreeLayerExpandRequest,
  context: StudioFreeLayerExpandContext,
): StudioFreeLayerExpandPlan {
  if (!isZeroRotation(el.rotation)) return { ok: false, reason: "rotated" };
  const scaleX = el.width / natural.width;
  const scaleY = el.height / natural.height;
  let shown: { left: number; right: number; top: number; bottom: number };
  if (request.kind === "sides") {
    const across = Math.round(natural.width * request.ratio);
    const along = Math.round(natural.height * request.ratio);
    const { sides } = request;
    shown = { left: sides.left ? across : 0, right: sides.right ? across : 0, top: sides.top ? along : 0, bottom: sides.bottom ? along : 0 };
  } else if (request.kind === "frame") {
    const frame = context.frame;
    if (!frame) return { ok: false, reason: "noFrame" };
    if (!isZeroRotation(frame.rotation)) return { ok: false, reason: "rotated" };
    shown = {
      left: toNatural(el.x - frame.x, scaleX),
      right: toNatural(frame.x + frame.width - (el.x + el.width), scaleX),
      top: toNatural(el.y - frame.y, scaleY),
      bottom: toNatural(frame.y + frame.height - (el.y + el.height), scaleY),
    };
  } else {
    shown = { left: toNatural(el.x, scaleX), right: toNatural(context.pageWidth - (el.x + el.width), scaleX), top: 0, bottom: 0 };
  }
  // 화면 방향 → 그림 원본 방향(반전된 그림의 화면 왼쪽은 원본 오른쪽이다).
  const padding: StudioFreeExtendPadding = {
    left: el.flipped === true ? shown.right : shown.left,
    right: el.flipped === true ? shown.left : shown.right,
    top: el.flippedY === true ? shown.bottom : shown.top,
    bottom: el.flippedY === true ? shown.top : shown.bottom,
  };
  if (padding.left + padding.right + padding.top + padding.bottom < 1) return { ok: false, reason: "none" };
  const width = natural.width + padding.left + padding.right;
  const height = natural.height + padding.top + padding.bottom;
  const side = Math.max(width, height);
  if (side * side > context.pixelLimit) return { ok: false, reason: "tooLarge", limit: Math.floor(Math.sqrt(context.pixelLimit)) };
  return { ok: true, padding, width, height };
}

/** 넓힌 뒤 요소 프레임(캔버스 단위, 소수 둘째 자리). */
export interface StudioFreeLayerExpandFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 요소 정규화 좌표를 넓힌 요소의 정규화 좌표로 옮기는 배율·이동(u' = u × scale + offset). */
export interface StudioFreeLayerSelectionMap {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** 넓힌 뒤 프레임과 저장된 선택 이동(설계 §5.6). 회전·반전 값은 그대로 둔다. */
export function planStudioFreeLayerExpandFrame(
  el: ImageLayer,
  natural: StudioFreeLayerNaturalSize,
  padding: StudioFreeExtendPadding,
): { readonly frame: StudioFreeLayerExpandFrame; readonly selectionMap: StudioFreeLayerSelectionMap } {
  const scaleX = el.width / natural.width;
  const scaleY = el.height / natural.height;
  const shownLeft = (el.flipped === true ? padding.right : padding.left) * scaleX;
  const shownTop = (el.flippedY === true ? padding.bottom : padding.top) * scaleY;
  const width = round2(el.width + (padding.left + padding.right) * scaleX);
  const height = round2(el.height + (padding.top + padding.bottom) * scaleY);
  // 회전은 요소 왼쪽 위 기준이다(studio-selection-tools.ts normalizedPointToCanvas). 새 왼쪽 위는 옛 로컬 (−왼쪽, −위)다.
  const theta = ((el.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  return {
    frame: {
      x: round2(el.x - shownLeft * cos + shownTop * sin),
      y: round2(el.y - shownLeft * sin - shownTop * cos),
      width,
      height,
    },
    selectionMap: { scaleX: el.width / width, scaleY: el.height / height, offsetX: shownLeft / width, offsetY: shownTop / height },
  };
}

function remapSubpath(subpath: SelectionSubpath, map: StudioFreeLayerSelectionMap): SelectionSubpath {
  const points = subpath.points.map((point) => ({ x: point.x * map.scaleX + map.offsetX, y: point.y * map.scaleY + map.offsetY }));
  // 붓 반경은 요소 폭 대비 비율이라 폭 배율만큼 줄인다. 페더(표시 px)는 그대로다.
  return subpath.kind === "brush" ? { ...subpath, points, radius: subpath.radius * map.scaleX } : { ...subpath, points };
}

/** 저장된 선택 하나를 넓힌 요소 좌표로 옮긴다. */
export function remapStudioFreeLayerSelection(selection: PixelSelection, map: StudioFreeLayerSelectionMap): PixelSelection {
  return { ...selection, subpaths: selection.subpaths.map((subpath) => remapSubpath(subpath, map)) };
}

function remapSavedSelections(library: StudioSavedSelectionLibrary, map: StudioFreeLayerSelectionMap): StudioSavedSelectionLibrary {
  return { ...library, items: library.items.map((item) => ({ ...item, selection: remapStudioFreeLayerSelection(item.selection, map) })) };
}

/** RGBA 마스크(흰색 = 칠함). */
export interface StudioFreeLayerMaskRaster {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8ClampedArray;
}

/** 무료 엔진과 같은 덮임 하한(흰색 밝기 × 불투명도). */
const MASK_COVERAGE_THRESHOLD = 0.05;

function isPainted(pixels: Uint8ClampedArray, offset: number): boolean {
  const luminance = ((pixels[offset] ?? 0) + (pixels[offset + 1] ?? 0) + (pixels[offset + 2] ?? 0)) / (3 * 255);
  return luminance * ((pixels[offset + 3] ?? 0) / 255) > MASK_COVERAGE_THRESHOLD;
}

/** 지우기 마스크를 넓힐 반경(자연 px): 긴 변 ÷ 400을 2~6으로 자른다. */
export function studioFreeLayerMaskDilationRadius(width: number, height: number): number {
  return Math.min(6, Math.max(2, Math.round(Math.max(width, height) / 400)));
}

/** 한 축 방향 분리형 최대값(칠함 여부, 누적 합으로 창 안에 칠한 픽셀이 있는지 본다). */
function dilateLine(source: Uint8Array, target: Uint8Array, start: number, stride: number, length: number, radius: number): void {
  const prefix = new Int32Array(length + 1);
  for (let index = 0; index < length; index += 1) prefix[index + 1] = (prefix[index] ?? 0) + (source[start + index * stride] ?? 0);
  for (let index = 0; index < length; index += 1) {
    const from = Math.max(0, index - radius);
    const to = Math.min(length, index + radius + 1);
    target[start + index * stride] = (prefix[to] ?? 0) - (prefix[from] ?? 0) > 0 ? 1 : 0;
  }
}

/**
 * 칠한 사각형 ± radius 안에서만 분리형 최대값으로 마스크를 넓힌다. 넓힌 칠은 불투명 흰색이고, 그 사각형 밖 픽셀은
 * 바이트까지 그대로다. 칠한 곳이 없거나 반경이 0이면 입력을 그대로 돌려준다.
 */
export function dilateStudioFreeLayerMask(raster: StudioFreeLayerMaskRaster, radius: number): StudioFreeLayerMaskRaster {
  const { width, height, pixels } = raster;
  const reach = Math.max(0, Math.floor(radius));
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!isPainted(pixels, (y * width + x) * 4)) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0 || reach === 0) return raster;
  const left = Math.max(0, minX - reach);
  const top = Math.max(0, minY - reach);
  const boxWidth = Math.min(width - 1, maxX + reach) - left + 1;
  const boxHeight = Math.min(height - 1, maxY + reach) - top + 1;
  const painted = new Uint8Array(boxWidth * boxHeight);
  for (let y = 0; y < boxHeight; y += 1) {
    for (let x = 0; x < boxWidth; x += 1) painted[y * boxWidth + x] = isPainted(pixels, ((top + y) * width + left + x) * 4) ? 1 : 0;
  }
  const across = new Uint8Array(painted.length);
  for (let y = 0; y < boxHeight; y += 1) dilateLine(painted, across, y * boxWidth, 1, boxWidth, reach);
  const grown = new Uint8Array(painted.length);
  for (let x = 0; x < boxWidth; x += 1) dilateLine(across, grown, x, boxWidth, boxHeight, reach);
  const out = new Uint8ClampedArray(pixels);
  for (let y = 0; y < boxHeight; y += 1) {
    for (let x = 0; x < boxWidth; x += 1) {
      if (!grown[y * boxWidth + x]) continue;
      out.fill(255, ((top + y) * width + left + x) * 4, ((top + y) * width + left + x) * 4 + 4);
    }
  }
  return { width, height, pixels: out };
}

/** 원래 AI 생성 그림이면 "generated"를 유지하고 제공자·모델·시각만 이번 편집으로 바꾼다. 아니면 이번 편집 기록. */
export function mergeStudioFreeLayerEditProvenance(
  existing: StudioPublishAiProvenance | undefined,
  edit: StudioAiGeneratedAssetProvenance,
): StudioPublishAiProvenance {
  if (existing?.action !== "generated") return edit;
  return { ...edit, action: "generated", ...(existing.assetId ? { assetId: existing.assetId } : {}) };
}

export function studioFreeLayerEditBackupId(elementId: string): string {
  return `${elementId}${STUDIO_FREE_LAYER_EDIT_BACKUP_SUFFIX}`;
}

/** 숨김·잠금 원본 백업(같은 groupId·권리 기록·AI 출처). Living Ink 영수증은 정본 하나만 찾으므로 뺀다. */
function backupCopy(original: ImageLayer, name: string): El {
  const { livingInkReceipt: _livingInkReceipt, autoColorLayerPair: _autoColorLayerPair, normalLighting: _normalLighting, normalLightingAttachment: _normalLightingAttachment, ...rest } = original;
  return { ...rest, id: studioFreeLayerEditBackupId(original.id), name, hidden: true, locked: true };
}

export interface StudioFreeLayerEditCommitInput {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly targetId: string;
  /** 요청할 때의 src. 지금 src가 다르면 덮어쓰지 않는다. */
  readonly expectedSrc: string;
  readonly nextSrc: string;
  /**
   * 넓히기의 요청 때 자연 크기와 자연 px 여백. 새 프레임과 저장된 선택 이동은 지금 요소로 다시 계산한다(src가 같으면
   * 자연 크기도 같다).
   */
  readonly expand?: { readonly natural: StudioFreeLayerNaturalSize; readonly padding: StudioFreeExtendPadding };
  /** AI 결과의 출처. 기기 지우기는 넘기지 않는다(출처를 바꾸지 않는다). */
  readonly provenance?: StudioAiGeneratedAssetProvenance;
  readonly keepBackup: boolean;
  readonly backupName: string;
}

export type StudioFreeLayerEditCommitPlan =
  | { readonly ok: true; readonly elements: El[]; readonly backupAdded: boolean }
  | { readonly ok: false; readonly reason: "missing" | "changed" | "locked" | "clipped" };

/** 한 번의 커밋 계획(설계 §5.7). 거절이면 요소 목록을 돌려주지 않는다(부분 반영 없음). */
export function planStudioFreeLayerEditCommit(input: StudioFreeLayerEditCommitInput): StudioFreeLayerEditCommitPlan {
  const index = input.elements.findIndex((el) => el.id === input.targetId);
  const original = input.elements[index];
  if (index < 0 || !original) return { ok: false, reason: "missing" };
  if (original.type !== "image" || original.src !== input.expectedSrc) return { ok: false, reason: "changed" };
  if (isEffectivelyLocked(original, [...input.groups])) return { ok: false, reason: "locked" };
  const backup = input.keepBackup || studioFreeLayerEditBackupRequired(original);
  if (backup && original.clipBelow === true) return { ok: false, reason: "clipped" };
  const backupId = studioFreeLayerEditBackupId(original.id);
  const backupAdded = backup && !input.elements.some((el) => el.id === backupId);
  const expanded = input.expand ? planStudioFreeLayerExpandFrame(original, input.expand.natural, input.expand.padding) : null;
  const savedSelections = expanded && original.savedSelections
    ? remapSavedSelections(original.savedSelections, expanded.selectionMap)
    : undefined;
  const target: El = {
    ...original,
    src: input.nextSrc,
    ...(expanded?.frame ?? {}),
    ...(savedSelections ? { savedSelections } : {}),
    ...(input.provenance ? { aiProvenance: mergeStudioFreeLayerEditProvenance(original.aiProvenance, input.provenance) } : {}),
  };
  const elements = [...input.elements];
  // 백업은 대상 바로 앞(아래 z)에 같은 그룹으로 넣는다.
  elements.splice(index, 1, ...(backupAdded ? [backupCopy(original, input.backupName), target] : [target]));
  return { ok: true, elements, backupAdded };
}

export interface StudioFreeLayerEditNewLayerInput {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  /** 지금 대상 id. 있으면 그 바로 위에, 없으면 맨 위에 넣는다. */
  readonly targetId: string;
  /** 요청할 때의 요소 사본(지우기·채우기 결과는 같은 크기라 그 자리에 맞는다). */
  readonly snapshot: ImageLayer;
  readonly src: string;
  readonly id: string;
  readonly name: string;
  readonly provenance?: StudioAiGeneratedAssetProvenance;
}

function lastIndexInGroup(elements: readonly El[], groupId: string): number {
  for (let index = elements.length - 1; index >= 0; index -= 1) if (elements[index]?.groupId === groupId) return index;
  return -1;
}

/**
 * 결과를 새 레이어로 넣는 계획. 아래로 클리핑과 획 기록 영수증은 옮기지 않는다. 대상(없으면 요청 때 사본)의 그룹이 잠겼거나
 * 숨었거나 없으면 그룹 밖, 그 그룹 구간 바로 위에 넣는다(그룹은 z-order에서 연속 구간이다).
 */
export function planStudioFreeLayerEditNewLayer(input: StudioFreeLayerEditNewLayerInput): El[] {
  const {
    livingInkReceipt: _livingInkReceipt,
    hokusaiLiveReceipt: _hokusaiLiveReceipt,
    autoColorLayerPair: _autoColorLayerPair, normalLighting: _normalLighting, normalLightingAttachment: _normalLightingAttachment,
    clipBelow: _clipBelow,
    groupId: _snapshotGroupId,
    ...rest
  } = input.snapshot;
  const elements = [...input.elements];
  const index = elements.findIndex((el) => el.id === input.targetId);
  const groupId = index >= 0 ? elements[index]?.groupId : input.snapshot.groupId;
  const group = findGroup([...input.groups], groupId);
  const joinGroupId = group && group.locked !== true && group.hidden !== true ? group.id : undefined;
  const layer: El = {
    ...rest,
    id: input.id,
    src: input.src,
    name: input.name,
    hidden: false,
    locked: false,
    ...(joinGroupId ? { groupId: joinGroupId } : {}),
    ...(input.provenance ? { aiProvenance: mergeStudioFreeLayerEditProvenance(input.snapshot.aiProvenance, input.provenance) } : {}),
  };
  let at = elements.length;
  if (groupId !== undefined && joinGroupId === undefined) {
    const last = lastIndexInGroup(elements, groupId);
    if (last >= 0) at = last + 1;
  } else if (index >= 0) {
    at = index + 1;
  } else if (joinGroupId !== undefined) {
    const last = lastIndexInGroup(elements, joinGroupId);
    if (last >= 0) at = last + 1;
  }
  elements.splice(at, 0, layer);
  return elements;
}
