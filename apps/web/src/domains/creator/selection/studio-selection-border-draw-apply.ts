/**
 * 선택 테두리를 현재 색으로 고른 그림 레이어에 굽고 반영한다.
 *
 * 자연 크기로 덮임 정도를 Worker 에서 계산해 색을 입혀 원본 위에 한 번 덧그린 뒤, 최신 모델로 대상·src·선택이
 * 그대로인지와 편집 가능 여부(AI 레이어 편집과 같은 대상 검사)를 다시 확인하고 commit 한 번으로 바꾼다(실행 취소
 * 한 번). 반영 뒤에는 ⌘Z 가 선택 이력이 아니라 문서 이력으로 가게 선택 이력을 새로 만들되 선택은 그대로 둔다.
 * 같은 경로로 선택 범위의 안쪽 플래시(경계에서 안쪽으로 뻗는 선)도 굽는다. `kind` 가 없는 요청은 테두리다.
 */
import {
  hasStudioSelectionBorderCoverage,
  studioSelectionBorderOverlayPixels,
  type StudioSelectionBorderDrawColor,
  type StudioSelectionBorderDrawOptions,
} from "./studio-selection-border-draw";

import { inspectStudioFreeLayerEditTarget } from "../ai/studio-free-image-layer-edit-target";
import { isSelectionUsable } from "../studio-selection-tools";

import type { StudioSelectionDrawWorkerRequest } from "./studio-selection-border-draw-worker-protocol";
import type { StudioSelectionInnerFlashOptions } from "./studio-selection-inner-flash-options";
import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

export type StudioSelectionBorderDrawOutcome = "applied" | "empty" | "stale" | "locked" | "refused" | "failed" | "cancelled";

export type StudioSelectionBorderDrawModel = Pick<
  StudioInspectorAsideModel,
  | "selected"
  | "selectedReadableImageSource"
  | "pixelSel"
  | "elements"
  | "groups"
  | "masterEditMode"
  | "activeSurfaceReviewLocked"
  | "collaborationDocumentLocked"
  | "commit"
  | "resetPixelSelectionState"
>;

export interface StudioSelectionBorderDrawImage {
  readonly naturalWidth: number;
  readonly naturalHeight: number;
}

export interface StudioSelectionBorderDrawIo<Image extends StudioSelectionBorderDrawImage> {
  loadImage(src: string, signal: AbortSignal): Promise<Image>;
  coverage(request: StudioSelectionDrawWorkerRequest, signal: AbortSignal): Promise<Uint8ClampedArray>;
  /** 원본 위에 덧그림 RGBA 를 얹어 PNG data URL 로 굽는다. */
  compose(image: Image, overlay: Uint8ClampedArray<ArrayBuffer>, signal: AbortSignal): Promise<string>;
  resolveColor(color: string): StudioSelectionBorderDrawColor | null;
}

export interface StudioSelectionBorderLineDrawRequest extends StudioSelectionBorderDrawOptions {
  /** 칠할 색(CSS 색, 보통 현재 색 `#rrggbb`). */
  readonly color: string;
}

export interface StudioSelectionInnerFlashDrawRequest {
  readonly kind: "inner-flash";
  /** 칠할 색(CSS 색, 보통 현재 색 `#rrggbb`). */
  readonly color: string;
  readonly flash: StudioSelectionInnerFlashOptions;
}

export type StudioSelectionBorderDrawRequest = StudioSelectionBorderLineDrawRequest | StudioSelectionInnerFlashDrawRequest;

export function isStudioSelectionInnerFlashDrawRequest(request: StudioSelectionBorderDrawRequest): request is StudioSelectionInnerFlashDrawRequest {
  return "kind" in request && request.kind === "inner-flash";
}

type ImageLayer = Extract<El, { type: "image" }>;

function editBlocked(model: StudioSelectionBorderDrawModel, element: El): boolean {
  return inspectStudioFreeLayerEditTarget(element, {
    mode: "fill",
    masterEditMode: model.masterEditMode,
    groups: model.groups,
    reviewLocked: model.activeSurfaceReviewLocked,
    collaborationLocked: model.collaborationDocumentLocked,
    keepBackup: false,
  }) !== null;
}

export async function drawStudioSelectionBorder<Image extends StudioSelectionBorderDrawImage>(
  readModel: () => StudioSelectionBorderDrawModel,
  request: StudioSelectionBorderDrawRequest,
  signal: AbortSignal,
  io: StudioSelectionBorderDrawIo<Image>,
): Promise<StudioSelectionBorderDrawOutcome> {
  const start = readModel();
  const element = start.selected?.type === "image" ? (start.selected as ImageLayer) : null;
  const selection = start.pixelSel;
  const readable = start.selectedReadableImageSource;
  if (!element || !selection || !isSelectionUsable(selection) || !readable) return "failed";
  if (editBlocked(start, element)) return "locked";
  const color = io.resolveColor(request.color);
  if (!color) return "failed";
  try {
    const image = await io.loadImage(readable, signal);
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!(width >= 1 && height >= 1)) return "failed";
    const coverage = await io.coverage(isStudioSelectionInnerFlashDrawRequest(request) ? {
      kind: "inner-flash",
      width,
      height,
      flash: request.flash,
      selection,
      flipX: element.flipped === true,
      flipY: element.flippedY === true,
    } : {
      width,
      height,
      widthPx: request.widthPx,
      placement: request.placement,
      canvasEdge: request.canvasEdge,
      selection,
      flipX: element.flipped === true,
      flipY: element.flippedY === true,
    }, signal);
    if (signal.aborted) return "cancelled";
    if (!hasStudioSelectionBorderCoverage(coverage)) return "empty";
    const src = await io.compose(image, studioSelectionBorderOverlayPixels(coverage, color), signal);
    if (signal.aborted) return "cancelled";
    if (!src.startsWith("data:image/")) return "failed";
    const current = readModel();
    const target = current.elements.find((candidate) => candidate.id === element.id);
    if (!target || target.type !== "image" || target.src !== element.src || current.pixelSel !== selection) return "stale";
    if (editBlocked(current, target)) return "locked";
    if (!current.commit(current.elements.map((candidate) => (candidate.id === element.id && candidate.type === "image" ? { ...candidate, src } : candidate)))) {
      return "refused";
    }
    current.resetPixelSelectionState(current.pixelSel);
    return "applied";
  } catch {
    return signal.aborted ? "cancelled" : "failed";
  }
}
