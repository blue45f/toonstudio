import {
  planStudioGpuDabUpdate,
  planStudioGpuDabs,
  planStudioGpuDabsInRect,
  planStudioGpuStrokeExtensionInRect,
} from "./studio-webgpu-dab-planner";
import { applyStudioWebGpuMediaDabs } from "./studio-webgpu-media-dab-wgsl";
import { orderStudioGpuStrokes, type StudioGpuStroke } from "./studio-webgpu-stroke";

import type { PlannedStudioGpuDabs, StudioGpuDabRenderUpdate } from "./studio-webgpu-dab-plan-contract";
import type { StudioGpuRect } from "./studio-webgpu-tile-plan";

function strokeDabCounts(
  strokes: readonly StudioGpuStroke[],
  planOne: (stroke: StudioGpuStroke) => PlannedStudioGpuDabs,
): number[] {
  return strokes.map((stroke) => planOne(stroke).dabs.length);
}

function withMediaDabs(
  plan: PlannedStudioGpuDabs,
  strokes: readonly StudioGpuStroke[],
  planOne: (stroke: StudioGpuStroke) => PlannedStudioGpuDabs,
): PlannedStudioGpuDabs {
  return applyStudioWebGpuMediaDabs(plan, strokes, strokeDabCounts(strokes, planOne));
}

export function planStudioGpuDabsWithMedia(strokes: readonly StudioGpuStroke[]): PlannedStudioGpuDabs {
  const ordered = orderStudioGpuStrokes(strokes);
  return withMediaDabs(planStudioGpuDabs(strokes), ordered, (stroke) => planStudioGpuDabs([stroke]));
}

export function planStudioGpuDabsInRectWithMedia(
  strokes: readonly StudioGpuStroke[],
  clipRect: StudioGpuRect,
  maximumDabs?: number,
): PlannedStudioGpuDabs {
  const ordered = orderStudioGpuStrokes(strokes);
  return withMediaDabs(
    planStudioGpuDabsInRect(strokes, clipRect, maximumDabs),
    ordered,
    (stroke) => planStudioGpuDabsInRect([stroke], clipRect, maximumDabs),
  );
}

export function planStudioGpuDabUpdateWithMedia(
  previousStrokes: readonly StudioGpuStroke[],
  nextStrokes: readonly StudioGpuStroke[],
): StudioGpuDabRenderUpdate {
  const update = planStudioGpuDabUpdate(previousStrokes, nextStrokes);
  if (update.mode === "rebuild") {
    return { mode: "rebuild", ...planStudioGpuDabsWithMedia(nextStrokes) };
  }
  const previousOrdered = orderStudioGpuStrokes(previousStrokes);
  const nextOrdered = orderStudioGpuStrokes(nextStrokes);
  if (nextOrdered.length > previousOrdered.length) {
    const appended = nextOrdered.slice(previousOrdered.length);
    const appendedPlan = planStudioGpuDabs(appended);
    if (appendedPlan.dabs.length === update.dabs.length) {
      return { ...update, ...withMediaDabs(update, appended, (stroke) => planStudioGpuDabs([stroke])) };
    }
  }
  const terminal = nextOrdered[previousOrdered.length - 1];
  if (!terminal) return update;
  const trailing = nextOrdered.slice(previousOrdered.length);
  const trailingCount = trailing.length === 0 ? 0 : planStudioGpuDabs(trailing).dabs.length;
  const terminalCount = update.dabs.length - trailingCount;
  if (terminalCount < 0) return update;
  return {
    ...update,
    ...applyStudioWebGpuMediaDabs(update, [terminal, ...trailing], [
      terminalCount,
      ...strokeDabCounts(trailing, (stroke) => planStudioGpuDabs([stroke])),
    ]),
  };
}

export function planStudioGpuStrokeExtensionInRectWithMedia(
  stroke: StudioGpuStroke,
  previousPointCount: number,
  clipRect: StudioGpuRect,
  maximumDabs?: number,
  expectedPreviousRevisionToken?: string,
): PlannedStudioGpuDabs {
  return applyStudioWebGpuMediaDabs(
    planStudioGpuStrokeExtensionInRect(
      stroke,
      previousPointCount,
      clipRect,
      maximumDabs,
      expectedPreviousRevisionToken,
    ),
    [stroke],
  );
}
