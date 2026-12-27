import { useEffect, type RefObject } from "react";

import { subscribeStudioTactileReliefMode } from "../../brush/studio-tactile-physical-relief-runtime";
import { clearStudioDynamicCoverageCommittedCache } from "../../studio-dynamic-brush-coverage-renderer";

interface StudioReliefKonvaNodeLike {
  readonly isCached?: () => boolean;
  readonly clearCache?: () => void;
}

interface StudioReliefKonvaLayerLike extends StudioReliefKonvaNodeLike {
  readonly find?: (
    predicate: (node: StudioReliefKonvaNodeLike) => boolean,
  ) => readonly StudioReliefKonvaNodeLike[];
  readonly batchDraw?: () => void;
}

export interface StudioReliefStageLike {
  readonly getLayers?: () => readonly StudioReliefKonvaLayerLike[];
  readonly batchDraw: () => unknown;
}

/**
 * Clears retained Konva caches on layers/cached nodes and schedules a stage redraw
 * after dynamic tactile-relief stroke coverage caches are invalidated.
 */
export function invalidateStudioKonvaStageRelief(
  stage: StudioReliefStageLike | null | undefined,
): void {
  clearStudioDynamicCoverageCommittedCache();
  if (!stage) return;
  const layers = stage.getLayers?.() ?? [];
  for (const layer of layers) {
    const cachedNodes = layer.find?.((node) => Boolean(node.isCached?.())) ?? [];
    for (const node of cachedNodes) {
      node.clearCache?.();
    }
    if (layer.isCached?.()) {
      layer.clearCache?.();
    }
    layer.batchDraw?.();
  }
  stage.batchDraw();
}

/**
 * Subscribes the mounted Konva stage to tactile-relief mode changes so cycling relief
 * immediately invalidates committed stroke caches and repaints existing canvas strokes.
 */
export function useStudioTactileReliefRedraw(
  stageRef: RefObject<StudioReliefStageLike | null>,
): void {
  useEffect(() => {
    return subscribeStudioTactileReliefMode(() => {
      invalidateStudioKonvaStageRelief(stageRef.current);
    });
  }, [stageRef]);
}
