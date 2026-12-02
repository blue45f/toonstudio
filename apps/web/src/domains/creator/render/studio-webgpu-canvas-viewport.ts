import type {
  StudioGpuStrokeJournalSuffixBatchPatch,
  StudioGpuStrokeJournalSuffixPatch,
} from "./studio-webgpu-engine";
import {
  sameStudioGpuStrokes,
  snapshotStudioGpuStrokes,
  type StudioGpuStroke,
} from "./studio-webgpu-stroke";
import type {
  StudioGpuStrokeOperationsAppendPatch,
  StudioGpuStrokeSuffixBatchPatch,
  StudioGpuStrokeSuffixPatch,
} from "./studio-webgpu-stroke-feed";
import { resolveStudioLiveSurfaceDevicePixelRatio } from "../studio-low-latency-canvas";

export interface LatestCanvasProps {
  width: number;
  height: number;
  strokes: readonly StudioGpuStroke[];
  scaleX: number | undefined;
  scaleY: number | undefined;
  offsetX: number | undefined;
  offsetY: number | undefined;
  flipX: boolean | undefined;
  surfaceLeft: number | undefined;
  surfaceTop: number | undefined;
  surfaceWidth: number | undefined;
  surfaceHeight: number | undefined;
}

export type StudioGpuEngineFeedCommand =
  | { readonly mode: "full" }
  | { readonly mode: "replace" }
  | { readonly mode: "journal-replace" }
  | { readonly mode: "append-operations"; readonly patch: StudioGpuStrokeOperationsAppendPatch }
  | { readonly mode: "append"; readonly patch: StudioGpuStrokeSuffixPatch }
  | { readonly mode: "append-batch"; readonly patch: StudioGpuStrokeSuffixBatchPatch }
  | { readonly mode: "journal-append"; readonly patch: StudioGpuStrokeJournalSuffixPatch }
  | { readonly mode: "journal-append-batch"; readonly patch: StudioGpuStrokeJournalSuffixBatchPatch }
  | { readonly mode: "retain" }
  | { readonly mode: "reset" };

export function resumedPinnedFeedCommand(
  pinnedStrokes: readonly StudioGpuStroke[] | null,
  journalActive: boolean,
  currentStrokes: readonly StudioGpuStroke[]
): StudioGpuEngineFeedCommand {
  if (pinnedStrokes === null) return { mode: "full" };
  if (journalActive) return { mode: "retain" };
  return currentStrokes.length > 0 ? { mode: "replace" } : { mode: "reset" };
}

export function sameCanvasViewportRequest(left: LatestCanvasProps, right: LatestCanvasProps): boolean {
  return Object.is(left.width, right.width)
    && Object.is(left.height, right.height)
    && Object.is(left.scaleX, right.scaleX)
    && Object.is(left.scaleY, right.scaleY)
    && Object.is(left.offsetX, right.offsetX)
    && Object.is(left.offsetY, right.offsetY)
    && left.flipX === right.flipX
    && Object.is(left.surfaceWidth, right.surfaceWidth)
    && Object.is(left.surfaceHeight, right.surfaceHeight);
}

export function sameNormalizedCanvasViewport(left: LatestCanvasProps, right: LatestCanvasProps): boolean {
  const leftSurfaceWidth = left.surfaceWidth ?? left.width;
  const rightSurfaceWidth = right.surfaceWidth ?? right.width;
  const leftSurfaceHeight = left.surfaceHeight ?? left.height;
  const rightSurfaceHeight = right.surfaceHeight ?? right.height;
  const sameNum = (a: number | undefined, b: number | undefined) =>
    a === b || (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b));
  return sameNum(left.width, right.width)
    && sameNum(left.height, right.height)
    && sameNum(left.scaleX, right.scaleX)
    && sameNum(left.scaleY, right.scaleY)
    && sameNum(left.offsetX, right.offsetX)
    && sameNum(left.offsetY, right.offsetY)
    && left.flipX === right.flipX
    && sameNum(leftSurfaceWidth, rightSurfaceWidth)
    && sameNum(leftSurfaceHeight, rightSurfaceHeight);
}

export function sameCanvasRequest(left: LatestCanvasProps, right: LatestCanvasProps): boolean {
  return sameCanvasViewportRequest(left, right)
    && sameStudioGpuStrokes(left.strokes, right.strokes);
}

export function snapshotCanvasRequest(request: LatestCanvasProps): LatestCanvasProps {
  return {
    ...request,
    strokes: snapshotStudioGpuStrokes(request.strokes),
  };
}

export function measuredCssSize(element: HTMLElement | null, logicalWidth: number, logicalHeight: number) {
  const bounds = element?.getBoundingClientRect();
  return {
    width: bounds && bounds.width > 0 ? bounds.width : logicalWidth,
    height: bounds && bounds.height > 0 ? bounds.height : logicalHeight,
  };
}

export function resolveCanvasDevicePixelRatio(cssWidth: number, cssHeight: number): number {
  return typeof globalThis.devicePixelRatio === "number" && Number.isFinite(globalThis.devicePixelRatio)
    ? resolveStudioLiveSurfaceDevicePixelRatio({
        cssWidth,
        cssHeight,
        devicePixelRatio: globalThis.devicePixelRatio,
      })
    : 1;
}
