import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { StudioLineNodeLike, StudioReadonlyRef } from "../canvas/studio-stage-handle-types";

import {
  normalizeStudioDrawingAssistDocument,
  type StudioDrawingAssistDocument,
} from "../brush/studio-drawing-assist-document";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import type { DodgeBurnMode, DodgeBurnRange, DodgeBurnSpongeMode } from "../workspace/dodge-burn";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { El, ImageEl } from "../studio-element-model";
import {
  createFixedRateStrokeFramePump,
  type FixedRateStrokeFramePump,
} from "../workspace/fixed-rate-stroke-frame-pump";
import { hexToRgb } from "../filter/filter-primitives";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { studioLinked3dPassDestructiveEditReason } from "../workspace/linked-3d-raster-edit-policy";
import type { StudioLiquifyMode } from "../filter/liquify-contract";
import type { createStudioPixelEditCanvas } from "../studio-legacy-editor-runtime-helpers";
import { flipNormalizedPoint } from "../studio-magic-wand";
import { loadStudioPixelEditBrushRuntime } from "../project/page-editor-runtime-loaders";
import {
  beginStudioPendingRasterRetouchGesture,
  canApplyStudioPendingRasterRetouchGesture,
  normalizeStudioPendingRasterRetouchGesture,
  type StudioPendingRasterRetouchGesture,
  type StudioRasterRetouchGestureTool,
  type StudioRasterRetouchNormalizedPoint,
} from "../workspace/retouch-raster-gesture";
import type { SelectionFrame, SelPoint } from "../studio-selection-tools";
import { studioWorkAssetDestructiveEditReason } from "../project/work-asset-edit-guard";

type PixelEditBrushRuntime = Awaited<ReturnType<typeof loadStudioPixelEditBrushRuntime>>;

interface StudioRasterStrokeBaseInput {
  readonly elId: string;
  readonly points: readonly SelPoint[];
  readonly activeElementsRef: MutableRefObject<El[]>;
  readonly activeSurfaceReviewLocked: boolean;
  readonly groups: LayerGroup[];
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly isLatestLayerContentMutationLocked: (elementId: string) => boolean;
  readonly commitUpdatedSrc: (target: ImageEl & El, src: string) => void;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly applyFailedMessage: string;
}

export async function runStudioSmudgeStroke({
  elId, points, smudgeBusy, smudgeAbortRef, activeElementsRef, activeSurfaceReviewLocked,
  groups, smudgeRadius, smudgeStrength, captureStudioMutationTicket, canApplyStudioMutation,
  isLatestLayerContentMutationLocked, commitUpdatedSrc, setSmudgeBusy, setError, applyFailedMessage,
}: StudioRasterStrokeBaseInput & {
  readonly smudgeBusy: boolean;
  readonly smudgeAbortRef: MutableRefObject<AbortController | null>;
  readonly smudgeRadius: number;
  readonly smudgeStrength: number;
  readonly setSmudgeBusy: Dispatch<SetStateAction<boolean>>;
}): Promise<void> {
  if (smudgeBusy || smudgeAbortRef.current) return;
  const target = activeElementsRef.current.find((element) => element.id === elId);
  if (
    !target
    || target.type !== "image"
    || activeSurfaceReviewLocked
    || isEffectivelyLocked(target, groups)
  ) return;
  const mutationTicket = captureStudioMutationTicket();
  const controller = new AbortController();
  smudgeAbortRef.current = controller;
  setSmudgeBusy(true);
  try {
    const { smudgeStrokeImage } = await loadStudioPixelEditBrushRuntime();
    // 위 줄은 경계 시험이 글자 그대로 고정하므로, 같은(이미 불러온) 런타임에서 설정 읽기를 따로 꺼낸다.
    const { getStudioSmudgeStrokeMixOptions } = await loadStudioPixelEditBrushRuntime();
    const radiusNorm = smudgeRadius / Math.max(1, target.width);
    const src = await smudgeStrokeImage(target.src, points, radiusNorm, smudgeStrength / 100, {
      flipX: target.flipped,
      flipY: target.flippedY,
      signal: controller.signal,
      // 패널이 고른 색 섞기·가장자리 단단함(기본값이면 빈 객체라 이전과 같은 요청이다).
      ...getStudioSmudgeStrokeMixOptions(),
    });
    if (!canApplyStudioMutation(mutationTicket)) return;
    if (src !== target.src && !isLatestLayerContentMutationLocked(target.id)) {
      commitUpdatedSrc(target, src);
    }
    setError(null);
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
    console.error("Failed to apply smudge stroke:", err);
    setError(err instanceof Error ? err.message : applyFailedMessage);
  } finally {
    if (smudgeAbortRef.current === controller) {
      smudgeAbortRef.current = null;
      setSmudgeBusy(false);
    }
  }
}

export async function runStudioDodgeBurnStroke({
  elId, points, dodgeBurnBusy, dodgeBurnAbortRef, activeElementsRef, activeSurfaceReviewLocked,
  groups, dodgeBurnRadius, dodgeBurnHardness, dodgeBurnExposure, dodgeBurnMode,
  dodgeBurnRange, dodgeBurnSponge, captureStudioMutationTicket, canApplyStudioMutation,
  isLatestLayerContentMutationLocked, loadSourceImage, createCanvas, commitUpdatedSrc,
  setDodgeBurnBusy, setError, canvasCreateFailedMessage, applyFailedMessage,
}: StudioRasterStrokeBaseInput & {
  readonly dodgeBurnBusy: boolean;
  readonly dodgeBurnAbortRef: MutableRefObject<AbortController | null>;
  readonly dodgeBurnRadius: number;
  readonly dodgeBurnHardness: number;
  readonly dodgeBurnExposure: number;
  readonly dodgeBurnMode: DodgeBurnMode;
  readonly dodgeBurnRange: DodgeBurnRange;
  readonly dodgeBurnSponge: DodgeBurnSpongeMode;
  readonly loadSourceImage: (
    runtime: PixelEditBrushRuntime,
    src: string,
    signal: AbortSignal,
  ) => ReturnType<PixelEditBrushRuntime["loadStudioRetouchSourceImage"]>;
  readonly createCanvas: typeof createStudioPixelEditCanvas;
  readonly setDodgeBurnBusy: Dispatch<SetStateAction<boolean>>;
  readonly canvasCreateFailedMessage: string;
}): Promise<void> {
  if (dodgeBurnBusy || dodgeBurnAbortRef.current) return;
  const target = activeElementsRef.current.find((element) => element.id === elId);
  if (
    !target
    || target.type !== "image"
    || activeSurfaceReviewLocked
    || isEffectivelyLocked(target, groups)
  ) return;
  const mutationTicket = captureStudioMutationTicket();
  const controller = new AbortController();
  dodgeBurnAbortRef.current = controller;
  setDodgeBurnBusy(true);
  try {
    const runtime = await loadStudioPixelEditBrushRuntime();
    const {
      encodeStudioRetouchCanvasPng,
      planStudioRasterRetouchRegion,
      runStudioDodgeBurnRetouch,
      studioRetouchSourceDimensions,
      translateStudioRasterRetouchPoints,
    } = runtime;
    const img = await loadSourceImage(runtime, target.src, controller.signal);
    const { width: w, height: h } = studioRetouchSourceDimensions(img);
    const made = createCanvas(w, h);
    if (!made) throw new Error(canvasCreateFailedMessage);
    made.ctx.drawImage(img, 0, 0, w, h);
    const flipX = target.flipped ?? false;
    const flipY = target.flippedY ?? false;
    const pixelPoints = points.map((p) => {
      const unflipped = flipNormalizedPoint(p, flipX, flipY);
      return { x: unflipped.x * w, y: unflipped.y * h };
    });
    const radiusPx = Math.max(1, (dodgeBurnRadius / Math.max(1, target.width)) * w);
    const region = planStudioRasterRetouchRegion(pixelPoints, radiusPx, w, h);
    if (!region) return;
    const imageData = made.ctx.getImageData(region.x, region.y, region.width, region.height);
    const pixels = await runStudioDodgeBurnRetouch(
      imageData.data,
      region.width,
      region.height,
      translateStudioRasterRetouchPoints(pixelPoints, region),
      {
        radiusPx,
        hardness: dodgeBurnHardness,
        exposure: dodgeBurnExposure,
        mode: dodgeBurnMode,
        range: dodgeBurnRange,
        sponge: dodgeBurnSponge,
      },
      { signal: controller.signal },
    );
    const output = made.ctx.createImageData(region.width, region.height);
    output.data.set(pixels);
    made.ctx.putImageData(output, region.x, region.y);
    const src = await encodeStudioRetouchCanvasPng(made.canvas, { signal: controller.signal });
    if (!canApplyStudioMutation(mutationTicket)) return;
    if (src !== target.src && !isLatestLayerContentMutationLocked(target.id)) {
      commitUpdatedSrc(target, src);
    }
    setError(null);
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
    console.error("Failed to apply dodge/burn stroke:", err);
    setError(err instanceof Error ? err.message : applyFailedMessage);
  } finally {
    if (dodgeBurnAbortRef.current === controller) {
      dodgeBurnAbortRef.current = null;
      setDodgeBurnBusy(false);
    }
  }
}

export async function runStudioWetMixStroke({
  elId, points, wetMixBusy, wetMixAbortRef, activeElementsRef, activeSurfaceReviewLocked,
  groups, wetMixRadius, wetMixHardness, wetMixStrength, wetMixWetness, wetMixPickup, color,
  captureStudioMutationTicket, canApplyStudioMutation, isLatestLayerContentMutationLocked,
  loadSourceImage, createCanvas, commitUpdatedSrc, setWetMixBusy, setError,
  canvasCreateFailedMessage, applyFailedMessage,
}: StudioRasterStrokeBaseInput & {
  readonly wetMixBusy: boolean;
  readonly wetMixAbortRef: MutableRefObject<AbortController | null>;
  readonly wetMixRadius: number;
  readonly wetMixHardness: number;
  readonly wetMixStrength: number;
  readonly wetMixWetness: number;
  readonly wetMixPickup: number;
  readonly color: string;
  readonly loadSourceImage: (
    runtime: PixelEditBrushRuntime,
    src: string,
    signal: AbortSignal,
  ) => ReturnType<PixelEditBrushRuntime["loadStudioRetouchSourceImage"]>;
  readonly createCanvas: typeof createStudioPixelEditCanvas;
  readonly setWetMixBusy: Dispatch<SetStateAction<boolean>>;
  readonly canvasCreateFailedMessage: string;
}): Promise<void> {
  if (wetMixBusy || wetMixAbortRef.current) return;
  const target = activeElementsRef.current.find((element) => element.id === elId);
  if (
    !target
    || target.type !== "image"
    || activeSurfaceReviewLocked
    || isEffectivelyLocked(target, groups)
  ) return;
  const mutationTicket = captureStudioMutationTicket();
  const controller = new AbortController();
  wetMixAbortRef.current = controller;
  setWetMixBusy(true);
  try {
    const runtime = await loadStudioPixelEditBrushRuntime();
    const {
      encodeStudioRetouchCanvasPng,
      getStudioWetMixModelPreference,
      getStudioWetMixTextureSettings,
      planStudioRasterRetouchRegion,
      runStudioWetMixRetouch,
      studioRetouchSourceDimensions,
      translateStudioRasterRetouchPoints,
    } = runtime;
    const img = await loadSourceImage(runtime, target.src, controller.signal);
    const { width: w, height: h } = studioRetouchSourceDimensions(img);
    const made = createCanvas(w, h);
    if (!made) throw new Error(canvasCreateFailedMessage);
    made.ctx.drawImage(img, 0, 0, w, h);
    const flipX = target.flipped ?? false;
    const flipY = target.flippedY ?? false;
    const pixelPoints = points.map((p) => {
      const unflipped = flipNormalizedPoint(p, flipX, flipY);
      return { x: unflipped.x * w, y: unflipped.y * h };
    });
    const radiusPx = Math.max(1, (wetMixRadius / Math.max(1, target.width)) * w);
    const region = planStudioRasterRetouchRegion(pixelPoints, radiusPx, w, h);
    if (!region) return;
    const imageData = made.ctx.getImageData(region.x, region.y, region.width, region.height);
    const pixels = await runStudioWetMixRetouch(
      imageData.data,
      region.width,
      region.height,
      translateStudioRasterRetouchPoints(pixelPoints, region),
      {
        radiusPx,
        hardness: wetMixHardness,
        strength: wetMixStrength / 100,
        wetness: wetMixWetness / 100,
        pickup: wetMixPickup / 100,
        paintColor: hexToRgb(color),
        mixModel: getStudioWetMixModelPreference(),
        // 물감 양(기본 소모 0.06)·희석·결·흐림 선택(studio-wet-mix-texture).
        ...getStudioWetMixTextureSettings(),
      },
      { signal: controller.signal },
    );
    const output = made.ctx.createImageData(region.width, region.height);
    output.data.set(pixels);
    made.ctx.putImageData(output, region.x, region.y);
    const src = await encodeStudioRetouchCanvasPng(made.canvas, { signal: controller.signal });
    if (!canApplyStudioMutation(mutationTicket)) return;
    if (src !== target.src && !isLatestLayerContentMutationLocked(target.id)) {
      commitUpdatedSrc(target, src);
    }
    setError(null);
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
    console.error("Failed to apply wet mix stroke:", err);
    setError(err instanceof Error ? err.message : applyFailedMessage);
  } finally {
    if (wetMixAbortRef.current === controller) {
      wetMixAbortRef.current = null;
      setWetMixBusy(false);
    }
  }
}

export interface StudioPaintRetouchStrokePreviewSession {
  readonly frame: SelectionFrame;
  readonly radiusNorm: number;
  readonly points: SelPoint[];
}

export interface StudioQueuedRasterRetouchReplay {
  readonly liquifyMode: StudioLiquifyMode;
  readonly pageId: string;
  readonly points: readonly StudioRasterRetouchNormalizedPoint[];
  readonly targetId: string;
  readonly tool: StudioRasterRetouchGestureTool;
}

export function runStudioSchedulePaintRetouchStrokePreview(input: {
  readonly session: StudioPaintRetouchStrokePreviewSession;
  readonly pendingRef: MutableRefObject<StudioPaintRetouchStrokePreviewSession | null>;
  readonly rafRef: MutableRefObject<number | null>;
  readonly lineRef: StudioReadonlyRef<StudioLineNodeLike | null>;
}): void {
  input.pendingRef.current = input.session;
  if (input.rafRef.current !== null) return;
  input.rafRef.current = globalThis.requestAnimationFrame(() => {
    input.rafRef.current = null;
    const pending = input.pendingRef.current;
    const line = input.lineRef.current;
    if (!pending || !line) return;
    const tailStart = Math.max(0, pending.points.length - 64);
    const flat: number[] = [];
    for (let index = tailStart; index < pending.points.length; index += 1) {
      const point = pending.points[index]!;
      flat.push(
        pending.frame.x + point.x * pending.frame.width,
        pending.frame.y + point.y * pending.frame.height,
      );
    }
    if (flat.length === 2) flat.push(flat[0]!, flat[1]!);
    line.points(flat);
    line.strokeWidth(2 * pending.radiusNorm * pending.frame.width);
    line.visible(flat.length > 0);
    line.getLayer()?.batchDraw();
  });
}

export function runStudioQueuePendingRasterRetouchGesture(input: {
  readonly gesture: StudioPendingRasterRetouchGesture;
  readonly target: { frame: SelectionFrame; id: string };
  readonly pendingGestureRef: MutableRefObject<StudioPendingRasterRetouchGesture | null>;
  readonly pendingTargetRef: MutableRefObject<{ frame: SelectionFrame; id: string } | null>;
  readonly queuedReplayRef: MutableRefObject<StudioQueuedRasterRetouchReplay | null>;
  readonly releaseCapture: (gesture: StudioPendingRasterRetouchGesture) => void;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly requestReplay: () => void;
}): void {
  const points = normalizeStudioPendingRasterRetouchGesture(input.gesture, input.target.frame);
  input.pendingGestureRef.current = null;
  input.pendingTargetRef.current = null;
  input.releaseCapture(input.gesture);
  if (!canApplyStudioPendingRasterRetouchGesture(input.gesture, points)) {
    input.announceDrawingShortcut(
      input.gesture.cancelled
        ? "편집용 복사본은 준비했지만 취소한 리터치 제스처는 적용하지 않았어요"
        : "리터치 횟을 적용하려면 캔버스 위를 조금 더 드래그해 주세요",
    );
    return;
  }
  input.queuedReplayRef.current = {
    liquifyMode: input.gesture.liquifyMode,
    pageId: input.gesture.pageId,
    points,
    targetId: input.target.id,
    tool: input.gesture.tool,
  };
  input.requestReplay();
}

export function runStudioAttachPendingRasterRetouchTarget(input: {
  readonly runId: number;
  readonly target: { frame: SelectionFrame; id: string };
  readonly pendingGestureRef: MutableRefObject<StudioPendingRasterRetouchGesture | null>;
  readonly pendingTargetRef: MutableRefObject<{ frame: SelectionFrame; id: string } | null>;
  readonly clearPendingGesture: () => void;
  readonly queuePendingGesture: (
    gesture: StudioPendingRasterRetouchGesture,
    target: { frame: SelectionFrame; id: string },
  ) => void;
  readonly announceDrawingShortcut: (message: string) => void;
}): void {
  const gesture = input.pendingGestureRef.current;
  if (!gesture || gesture.runId !== input.runId || gesture.cancelled) {
    if (gesture?.runId === input.runId) input.clearPendingGesture();
    return;
  }
  input.pendingTargetRef.current = input.target;
  if (gesture.released) {
    input.queuePendingGesture(gesture, input.target);
  } else {
    input.announceDrawingShortcut("편집용 복사본을 준비했어요 · 진행 중인 첫 리터치 횟을 계속 이어가요");
  }
}

export function runStudioPreviewDrawingAssistDocument(input: {
  readonly update: (current: StudioDrawingAssistDocument) => StudioDrawingAssistDocument;
  readonly blocked: boolean;
  readonly current: {
    readonly page: { readonly id: string; readonly canvasW?: number; readonly canvasH: number; readonly drawingAssist?: StudioDrawingAssistDocument };
    readonly document: StudioDrawingAssistDocument;
  } | null;
  readonly setPreview: (preview: {
    pageId: string;
    source: StudioDrawingAssistDocument | undefined;
    document: StudioDrawingAssistDocument;
  } | null) => void;
}): void {
  if (input.blocked) {
    input.setPreview(null);
    return;
  }
  if (!input.current) return;
  const next = normalizeStudioDrawingAssistDocument(input.update(input.current.document), {
    canvasWidth: studioPageCanvasWidth(input.current.page),
    canvasHeight: input.current.page.canvasH,
  });
  input.setPreview({
    pageId: input.current.page.id,
    source: input.current.page.drawingAssist,
    document: next,
  });
}

export function acquireStudioFixedRateStrokePump(input: {
  readonly pumpRef: MutableRefObject<FixedRateStrokeFramePump | null>;
  readonly frameCallbackRef: MutableRefObject<(frameTimeStamp: number) => boolean>;
  readonly onErrorFallback: () => void;
}): FixedRateStrokeFramePump {
  input.pumpRef.current ??= createFixedRateStrokeFramePump({
    requestFrame: (callback) => globalThis.requestAnimationFrame(callback),
    cancelFrame: (handle) => globalThis.cancelAnimationFrame(handle),
    onFrame: (frameTimeStamp) => input.frameCallbackRef.current(frameTimeStamp),
    onError: input.onErrorFallback,
  });
  return input.pumpRef.current;
}

export function runStudioJournalPendingRasterRetouchGesture(input: {
  readonly preparation: { readonly runId: number; readonly tool: StudioRasterRetouchGestureTool } | null;
  readonly pendingGestureRef: MutableRefObject<StudioPendingRasterRetouchGesture | null>;
  readonly captureTargetRef: MutableRefObject<Element | null>;
  readonly liquifyMode: StudioLiquifyMode;
  readonly currentPageId: string;
  readonly position: { x: number; y: number };
  readonly event: PointerEvent;
  readonly captureFallback: Element | null;
  readonly announceDrawingShortcut: (message: string) => void;
}): boolean {
  if (!input.preparation || input.pendingGestureRef.current) return false;
  const gesture = beginStudioPendingRasterRetouchGesture({
    liquifyMode: input.liquifyMode,
    pageId: input.currentPageId,
    point: input.position,
    pointer: input.event,
    runId: input.preparation.runId,
    tool: input.preparation.tool,
  });
  if (!gesture) return false;
  const captureTarget = input.event.target instanceof Element
    ? input.event.target
    : input.captureFallback;
  input.pendingGestureRef.current = gesture;
  input.captureTargetRef.current = captureTarget;
  try {
    captureTarget?.setPointerCapture(gesture.pointerId);
  } catch {
    // 전역 capture pointerup 리스너가 안전망 역할을 유지한다.
  }
  input.announceDrawingShortcut("편집용 복사본을 준비하는 동안 첫 리터치 횟을 안전하게 이어갈게요");
  return true;
}

export function countStudioEditableRasterTargets(
  elements: readonly El[],
  groups: LayerGroup[],
): number {
  return elements.filter(
    (element) =>
      element.type === "image"
      && !isEffectivelyHidden(element, groups)
      && !isEffectivelyLocked(element, groups)
      && !studioWorkAssetDestructiveEditReason(element)
      && !studioLinked3dPassDestructiveEditReason(element)
      && !element.isAnimatedGif
      && (element.frames?.length ?? 0) <= 1,
  ).length;
}

export function resolveStudioEnsurePixelToolTarget(input: {
  readonly toolLabel: string;
  readonly activeSurfaceReviewLocked: boolean;
  readonly selected: El | null;
  readonly selectedImageMutationLocked: boolean;
  readonly elements: readonly El[];
  readonly groups: LayerGroup[];
  readonly setMarqueeIds: (ids: string[]) => void;
  readonly setSelectedId: (id: string | null) => void;
  readonly setError: (message: string | null) => void;
}): ImageEl | null {
  if (input.activeSurfaceReviewLocked) {
    input.setError("현재 작업면의 검토 잠금을 먼저 해제하세요.");
    return null;
  }
  if (input.selected?.type === "image") {
    if (input.selectedImageMutationLocked) {
      input.setError("선택한 이미지 레이어의 편집 잠금을 먼저 해제하세요.");
      return null;
    }
    return input.selected;
  }
  const candidates = input.elements.filter(
    (el): el is ImageEl =>
      el.type === "image"
      && !isEffectivelyHidden(el, input.groups)
      && !isEffectivelyLocked(el, input.groups)
      && !studioLinked3dPassDestructiveEditReason(el)
      && !studioWorkAssetDestructiveEditReason(el),
  );
  if (candidates.length === 1) {
    input.setMarqueeIds([]);
    input.setSelectedId(candidates[0]!.id);
    input.setError(null);
    return candidates[0]!;
  }
  input.setError(
    candidates.length === 0
      ? `${input.toolLabel}은(는) 이미지 레이어에 적용해요. 이미지를 먼저 추가하세요.`
      : `${input.toolLabel} 대상을 먼저 고르세요 — 편집 가능한 이미지가 ${candidates.length}장 있어요.`,
  );
  return null;
}
