import {
  refitSettledCenterline,
  type CenterlineFitEngine,
  type SettledCenterlineRefitResult,
} from "@toonstudio/studio-brush-platform/compile";

import type { StudioDrawingPointerTransport } from "../brush/studio-drawing-pointer-transport";
import type { LayerGroup } from "../layer/layers";
import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";
import {
  drawElToStudioPathBooleanSpec,
  studioPathBooleanOpLabel,
  studioPathBooleanPieceToDrawElSeed,
  studioShapeToPolygon,
  type StudioPathBooleanOp,
  type StudioPathBooleanPiece,
  type StudioPathBooleanShapeSpec,
} from "../studio-path-boolean";
import type { AnimationTimelineDoc } from "../timeline/anim-tracks";

import type { StudioEditorMutationTicket } from "./editor-scope";
import type { GroupSelectionState } from "./group-selection";
import type { StudioQualityWorkerClient } from "./quality-worker-client";
import { uid } from "./studio-id";

/**
 * Editor surface the async vector commands operate on. Values are captured per render (the
 * factory is invoked in the StudioPage body); refs stay refs so long-running computations keep
 * revalidating against the live document instead of their render-time closure.
 */
export interface StudioPageVectorOpsContext {
  readonly paperVectorRefinementUnavailableReason: string | null;
  readonly selected: El | null | undefined;
  readonly elementById: ReadonlyMap<string, El>;
  readonly nodeSmoothStrength: number;
  readonly pageEditLocked: boolean;
  readonly masterEditMode: boolean;
  readonly activePage: { readonly id: string };
  readonly animTimeline: AnimationTimelineDoc;
  readonly drawingRef: { readonly current: DrawEl | null };
  readonly drawingPointerTransportRef: {
    current: StudioDrawingPointerTransport | null;
  };
  readonly pendingStrokeCommitsRef: { readonly current: object | null };
  readonly flushPendingStrokeCommitsRef: { readonly current: () => boolean };
  readonly pathBooleanRunIdRef: { current: number };
  readonly pathBooleanActiveRef: { current: boolean };
  readonly pathBooleanAbortRef: { current: AbortController | null };
  readonly pathBooleanClientRef: { current: StudioQualityWorkerClient | null };
  readonly paperVectorRefinementRunIdRef: { current: number };
  readonly paperVectorRefinementActiveRef: { current: boolean };
  readonly paperVectorRefinementAbortRef: { current: AbortController | null };
  readonly paperVectorRefinementRequestSequenceRef: { current: number };
  readonly paperVectorRefinementEngineEpochRef: { readonly current: number };
  readonly paperVectorRefinementClientRef: {
    current: { advanceEngineEpoch(): number; dispose(): void } | null;
  };
  readonly currentPageIdRef: { readonly current: string };
  readonly masterEditModeRef: { readonly current: boolean };
  readonly activeElementsRef: { readonly current: El[] };
  readonly activeGroupsRef: { readonly current: LayerGroup[] };
  readonly activeSurfaceReviewLockedRef: { readonly current: boolean };
  readonly selectedIdRef: { current: string | null };
  readonly marqueeIdsRef: { current: string[] };
  readonly activeGroupIdRef: { readonly current: string | null };
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly currentCanvasSelectionIds: () => string[];
  readonly commit: (
    nextElements: El[],
    extraPatch?: Partial<Omit<PageState, "id" | "elements">>,
    targetPageId?: string
  ) => boolean;
  readonly applyGroupSelectionState: (next: GroupSelectionState) => void;
  readonly setError: (message: string | null) => void;
  readonly setPaperVectorRefinementBusy: (busy: boolean) => void;
  readonly setPathBooleanBusy: (busy: boolean) => void;
  readonly setSelectedId: (id: string | null) => void;
  readonly setMarqueeIds: (ids: string[]) => void;
  readonly announceDrawingShortcut: (message: string) => void;
}

export interface StudioPageVectorOps {
  readonly applyPaperVectorRefinement: (
    operation: "simplify" | "smooth"
  ) => Promise<void>;
  readonly applyPathBooleanCombine: (op: StudioPathBooleanOp) => Promise<void>;
  /**
   * 명시 선택 전용 동기(다각형) 결합 — 패널의 "빠른 결합 (다각형)" 섹션에서만
   * 호출된다. 기본 결합(applyPathBooleanCombine)의 대체·폴백이 아니다.
   */
  readonly applyPathBooleanCombineSync: (op: StudioPathBooleanOp) => Promise<void>;
}

/**
 * 동기 다각형 결합의 정점 수 상한(두 도형 폴리곤 정점 합계). 동기 엔진은 메인
 * 스레드에서 실행되므로, 이 상한을 넘는 도형은 동기 경로로 처리하지 않고
 * 기존 CanvasKit Worker 경로(applyPathBooleanCombine)로 보낸다.
 */
export const STUDIO_PATH_BOOLEAN_SYNC_MAX_TOTAL_POINTS = 2000;

/**
 * 두 도형 스펙을 기존 규약(studioShapeToPolygon)으로 폴리곤화했을 때의 정점 수
 * 합계. 어느 한쪽이라도 폴리곤화에 실패하면 null — 이 경우 상한 판정을 건너뛰고
 * 어댑터가 기존과 같은 한국어 사유로 실패를 반환하게 둔다.
 */
export function studioPathBooleanSyncPolygonPointTotal(
  baseSpec: StudioPathBooleanShapeSpec,
  topSpec: StudioPathBooleanShapeSpec,
): number | null {
  const basePolygon = studioShapeToPolygon(baseSpec);
  if (!basePolygon.ok) return null;
  const topPolygon = studioShapeToPolygon(topSpec);
  if (!topPolygon.ok) return null;
  let total = 0;
  for (const ring of basePolygon.polygon) total += ring.length;
  for (const ring of topPolygon.polygon) total += ring.length;
  return total;
}

export interface OrderedPathBooleanSelectionPair {
  readonly base: DrawEl & El;
  readonly top: DrawEl & El;
  readonly baseSpec: StudioPathBooleanShapeSpec;
  readonly topSpec: StudioPathBooleanShapeSpec;
}

/** 선택된 두 도형을 레이어 z-order(아래 base, 위 top)로 정렬하고 불리언 스펙을 추출한다. */
export function orderPathBooleanSelectionPair(
  selectionEls: readonly El[],
  elementsAtStart: readonly El[],
): OrderedPathBooleanSelectionPair {
  const indexed = selectionEls
    .map((el) => ({
      el: el as DrawEl & El,
      index: elementsAtStart.findIndex((element) => element.id === el.id),
    }))
    .sort((x, y) => x.index - y.index);
  const base = indexed[0]!.el;
  const top = indexed[1]!.el;
  return {
    base,
    top,
    baseSpec: drawElToStudioPathBooleanSpec(base)!,
    topSpec: drawElToStudioPathBooleanSpec(top)!,
  };
}

/** 불리언 결과 조각을 아래 도형(base)의 레이어·마스크·블렌드 속성을 계승한 DrawEl 목록으로 만든다. */
export function buildPathBooleanPieceElements(
  pieces: readonly StudioPathBooleanPiece[],
  base: DrawEl & El,
  op: StudioPathBooleanOp,
): El[] {
  const label = studioPathBooleanOpLabel(op);
  return pieces.map((piece) => ({
    ...studioPathBooleanPieceToDrawElSeed(piece, base),
    id: uid(),
    name: `도형 결합 ${label}`,
    ...(base.groupId ? { groupId: base.groupId } : {}),
    ...(base.blendMode ? { blendMode: base.blendMode } : {}),
    ...(base.noClip !== undefined ? { noClip: base.noClip } : {}),
    ...(base.clipBelow !== undefined ? { clipBelow: base.clipBelow } : {}),
    ...(base.alphaLocked !== undefined ? { alphaLocked: base.alphaLocked } : {}),
    ...(base.maskSrc ? { maskSrc: base.maskSrc } : {}),
    ...(base.maskEnabled !== undefined ? { maskEnabled: base.maskEnabled } : {}),
    ...(base.layerRole ? { layerRole: base.layerRole } : {}),
    ...(base.layerColor ? { layerColor: base.layerColor } : {}),
  }) as El);
}

/** 원본 두 도형을 제거하고 base 위치에 결과 조각들을 삽입한 새 요소 배열을 만든다. */
export function splicePathBooleanPieces(
  latestElements: readonly El[],
  baseId: string,
  topId: string,
  pieceEls: readonly El[],
): El[] {
  const latestBaseIndex = latestElements.findIndex((element) => element.id === baseId);
  const kept = latestElements.filter((element) => element.id !== baseId && element.id !== topId);
  const insertAt = latestElements
    .slice(0, latestBaseIndex)
    .filter((element) => element.id !== topId).length;
  return [...kept.slice(0, insertAt), ...pieceEls, ...kept.slice(insertAt)];
}

/* -------------------------------------------------------------------------- *
 * Settled-stroke centerline refit — opt-in enhancer seam (V12 §12.2 "Kurbo
 * centerline" in the product vector-path lane).
 * -------------------------------------------------------------------------- */

export interface StudioSettledCenterlineRefitOptions {
  readonly enabled: boolean;
  /** Injected Kurbo fitter (studio-engine-vello fitPolylineToPath). */
  readonly fitEngine: CenterlineFitEngine;
  /** Kurbo fit tolerance in px (package default 0.35). */
  readonly accuracy?: number;
  /** Deviation gate in px (package default accuracy × 2). */
  readonly maxDeviationPx?: number;
}

export type StudioSettledCenterlineRefitOutcome =
  | { readonly kind: "disabled" }
  | { readonly kind: "ineligible"; readonly reason: string }
  | { readonly kind: "refit"; readonly refit: SettledCenterlineRefitResult };

/**
 * Post-settle enhancer seam: refit a settled freehand stroke's CENTERLINE
 * (never the outline polygon) to a smooth editable bezier without mutating the DrawEl.
 */
export function refitSettledStudioStrokeCenterline(
  element: DrawEl,
  options?: StudioSettledCenterlineRefitOptions,
): StudioSettledCenterlineRefitOutcome {
  if (options?.enabled !== true) return { kind: "disabled" };
  if ((element.kind ?? "freehand") !== "freehand") {
    return { kind: "ineligible", reason: "shape-stroke" };
  }
  if (element.mode === "eraser") {
    return { kind: "ineligible", reason: "eraser-stroke" };
  }
  const points = element.points;
  if (points.length < 4 || points.length % 2 !== 0) {
    return { kind: "ineligible", reason: "insufficient-points" };
  }
  const centerline: Array<readonly [number, number]> = [];
  for (let at = 0; at < points.length; at += 2) {
    centerline.push([points[at]!, points[at + 1]!] as const);
  }
  const refit = refitSettledCenterline(centerline, options.fitEngine, {
    ...(options.accuracy !== undefined ? { accuracy: options.accuracy } : {}),
    ...(options.maxDeviationPx !== undefined ? { maxDeviationPx: options.maxDeviationPx } : {}),
  });
  return { kind: "refit", refit };
}
