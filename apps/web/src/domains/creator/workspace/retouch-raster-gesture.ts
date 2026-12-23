import { isDirectionalStudioLiquifyMode, type StudioLiquifyMode } from "../filter/liquify-contract";
import { canvasPointToNormalized } from "../studio-selection-tools";

import type { SelectionFrame, SelPoint } from "../studio-selection-tools";

export type StudioRasterRetouchGestureTool =
  | "smudge"
  | "dodge-burn"
  | "wet-mix"
  | "liquify";

export type StudioRasterRetouchNormalizedPoint = SelPoint & {
  readonly pressure?: number;
};

export interface StudioRasterRetouchGesturePoint {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
}

export interface StudioRasterRetouchGesturePointer {
  readonly button?: number;
  readonly isPrimary?: boolean;
  readonly pointerId?: number;
  readonly pointerType?: string;
  readonly pressure?: number;
}

export interface StudioPendingRasterRetouchGesture {
  readonly cancelled: boolean;
  readonly liquifyMode: StudioLiquifyMode;
  readonly pageId: string;
  readonly pointerId: number;
  readonly pointerType: string;
  readonly points: readonly StudioRasterRetouchGesturePoint[];
  readonly released: boolean;
  readonly runId: number;
  readonly tool: StudioRasterRetouchGestureTool;
}

export const STUDIO_PENDING_RETOUCH_MAX_POINTS = 8_192;

function pointerId(pointer: StudioRasterRetouchGesturePointer): number {
  return Number.isFinite(pointer.pointerId) ? Number(pointer.pointerId) : 1;
}

/** 펜이 보낸 필압을 점에 적는다. 펜이 아니거나 필압을 모르면 적지 않는다. */
export function withPenPressure(
  point: { readonly x: number; readonly y: number },
  pointer: Pick<StudioRasterRetouchGesturePointer, "pointerType" | "pressure">,
): StudioRasterRetouchGesturePoint {
  const pressure = pointer.pointerType === "pen" && Number.isFinite(pointer.pressure)
    ? Math.min(1, Math.max(0, Number(pointer.pressure)))
    : undefined;
  // The caller may reuse a mutable stage-position object before raster preparation resolves.
  // Own every coordinate sample, including mouse/touch samples without pressure.
  return pressure === undefined
    ? { x: point.x, y: point.y }
    : { x: point.x, y: point.y, pressure };
}

/** 펜은 화면에서 떨어지는 순간 필압 0을 보낸다. 획의 끝이 사라지지 않도록 마지막으로 닿아 있던 필압을 쓴다. */
export function releasedPenPointer<Pointer extends Pick<StudioRasterRetouchGesturePointer, "pointerId" | "pointerType" | "pressure">>(
  pointer: Pointer,
  last: { readonly pressure?: number } | undefined,
): Pointer | { readonly pointerId?: number; readonly pointerType?: string; readonly pressure?: number } {
  return pointer.pointerType === "pen" && pointer.pressure === 0 && last?.pressure !== undefined
    ? { pointerId: pointer.pointerId, pointerType: "pen", pressure: last.pressure }
    : pointer;
}

export function beginStudioPendingRasterRetouchGesture(input: {
  readonly liquifyMode: StudioLiquifyMode;
  readonly pageId: string;
  readonly point: { readonly x: number; readonly y: number };
  readonly pointer: StudioRasterRetouchGesturePointer;
  readonly runId: number;
  readonly tool: StudioRasterRetouchGestureTool;
}): StudioPendingRasterRetouchGesture | null {
  if (input.pointer.isPrimary === false) return null;
  if (typeof input.pointer.button === "number" && input.pointer.button !== 0) return null;
  return {
    cancelled: false,
    liquifyMode: input.liquifyMode,
    pageId: input.pageId,
    pointerId: pointerId(input.pointer),
    pointerType: input.pointer.pointerType || "mouse",
    points: [withPenPressure(input.point, input.pointer)],
    released: false,
    runId: input.runId,
    tool: input.tool,
  };
}

export function appendStudioPendingRasterRetouchGesturePoint(
  gesture: StudioPendingRasterRetouchGesture,
  pointer: StudioRasterRetouchGesturePointer,
  point: { readonly x: number; readonly y: number },
  minimumDistance = 1,
): StudioPendingRasterRetouchGesture {
  if (gesture.released || gesture.cancelled || pointerId(pointer) !== gesture.pointerId) {
    return gesture;
  }
  const next = withPenPressure(point, pointer);
  const last = gesture.points.at(-1);
  if (last && Math.hypot(next.x - last.x, next.y - last.y) < minimumDistance) {
    return gesture;
  }
  // Preparation owns this journal through one ref until release. Mutating that private array keeps
  // pointermove O(1) instead of copying the complete gesture prefix for every sample. Once the cap
  // is reached, replacing only the tail preserves the established first-8191 + latest contract.
  const points = gesture.points as StudioRasterRetouchGesturePoint[];
  if (points.length < STUDIO_PENDING_RETOUCH_MAX_POINTS) points.push(next);
  else {
    points.length = STUDIO_PENDING_RETOUCH_MAX_POINTS;
    points[STUDIO_PENDING_RETOUCH_MAX_POINTS - 1] = next;
  }
  return gesture;
}

export function endStudioPendingRasterRetouchGesture(
  gesture: StudioPendingRasterRetouchGesture,
  pointer: StudioRasterRetouchGesturePointer,
  options: {
    readonly cancelled: boolean;
    readonly releasePoint?: { readonly x: number; readonly y: number };
  },
): StudioPendingRasterRetouchGesture {
  // Cancellation is terminal. Duplicate successful releases must not revive cancelled work or
  // copy an already-finalized journal. A released gesture may still be cancelled while its
  // asynchronous raster preparation is pending, so released alone is not a terminal guard.
  if (
    pointerId(pointer) !== gesture.pointerId
    || gesture.cancelled
    || (gesture.released && !options.cancelled)
  ) return gesture;
  const withRelease = !options.cancelled && options.releasePoint
    ? appendStudioPendingRasterRetouchGesturePoint(
        gesture,
        releasedPenPointer(pointer, gesture.points.at(-1)),
        options.releasePoint,
        1e-6,
      )
    : gesture;
  return {
    ...withRelease,
    cancelled: options.cancelled,
    // Detach the finalized value from the still-owned mutable journal. A late delivery holding the
    // active owner can therefore never rewrite points already queued for normalized replay.
    points: [...withRelease.points],
    released: true,
  };
}

export function normalizeStudioPendingRasterRetouchGesture(
  gesture: StudioPendingRasterRetouchGesture,
  frame: SelectionFrame,
): readonly StudioRasterRetouchNormalizedPoint[] {
  return gesture.points.map((point) => {
    const normalized = canvasPointToNormalized(point.x, point.y, frame);
    return point.pressure === undefined
      ? normalized
      : { ...normalized, pressure: point.pressure };
  });
}

export function canApplyStudioPendingRasterRetouchGesture(
  gesture: StudioPendingRasterRetouchGesture,
  normalizedPoints: readonly StudioRasterRetouchNormalizedPoint[],
): boolean {
  if (gesture.cancelled || !gesture.released) return false;
  if (gesture.tool === "smudge") return normalizedPoints.length >= 2;
  if (gesture.tool === "liquify" && isDirectionalStudioLiquifyMode(gesture.liquifyMode)) {
    return normalizedPoints.length >= 2;
  }
  return normalizedPoints.length >= 1;
}
