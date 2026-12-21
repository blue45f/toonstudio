import type { FxOilDab } from "../workspace/fx-brush";

import type {
  StudioOilRibbonCarrierOptions,
  StudioOilRibbonCarrierPlan,
} from "./studio-oil-ribbon-carrier-types";
import {
  paintStudioOilRibbonCarrier,
  type StudioOilRibbonPaintContext,
  type StudioOilRibbonPaintInput,
  type StudioOilRibbonPaintReceipt,
} from "./studio-oil-ribbon-paint";

export interface StudioOilMemoizedDabPaintMetrics {
  readonly points: Array<{ readonly x: number; readonly y: number }>;
  readonly radiusPx: number;
  readonly paddingRadiusPx: number;
}

const COMMITTED_OIL_DAB_METRICS = new WeakMap<
  StudioOilRibbonCarrierPlan,
  StudioOilMemoizedDabPaintMetrics
>();

/**
 * Memoizes `{ points, radiusPx, paddingRadiusPx }` against the immutable `carrier` plan so Konva
 * `sceneFunc` layer repaints of committed oil strokes allocate `0` `{ x, y }` objects and perform
 * `0` `Math.hypot` scans across thousands of dabs.
 */
export function resolveStudioOilMemoizedDabPaintMetrics(
  carrier: StudioOilRibbonCarrierPlan,
  dabs: readonly FxOilDab[],
): StudioOilMemoizedDabPaintMetrics {
  const canCache = Object.isFrozen(carrier) && (carrier.body === null || Object.isFrozen(carrier.body.points));
  if (canCache) {
    const hit = COMMITTED_OIL_DAB_METRICS.get(carrier);
    if (hit) return hit;
  }
  const len = dabs.length;
  const points = new Array<{ readonly x: number; readonly y: number }>(len);
  let radiusSum = 0;
  let maxPad = 0;
  for (let i = 0; i < len; i += 1) {
    const dab = dabs[i]!;
    points[i] = { x: dab.x, y: dab.y };
    radiusSum += dab.radiusY;
    const hyp = Math.hypot(dab.radiusX, dab.radiusY);
    if (hyp > maxPad) maxPad = hyp;
  }
  if (canCache) Object.freeze(points);
  const metrics: StudioOilMemoizedDabPaintMetrics = {
    points,
    radiusPx: Math.max(1, radiusSum / Math.max(1, len)),
    paddingRadiusPx: maxPad,
  };
  if (canCache) COMMITTED_OIL_DAB_METRICS.set(carrier, metrics);
  return metrics;
}

/**
 * Normalizes committed oil ribbon options to match the live retained overlay's `settled-prefix-v2`
 * rest-radius anchor and `fixed-anchor-v2` bristle banding so live, settled, and undo/redo renders stay identical.
 */
export function resolveStudioOilRetainedPrograms(
  oilPrograms?: StudioOilRibbonCarrierOptions,
): StudioOilRibbonCarrierOptions {
  if (!oilPrograms) return { bristleBanding: "fixed-anchor-v2" };
  return {
    ...oilPrograms,
    ...(oilPrograms.bristlePhysics?.enabled
      ? {
          bristlePhysics: {
            ...oilPrograms.bristlePhysics,
            restRadiusAnchor: "settled-prefix-v2",
          },
        }
      : {}),
    bristleBanding: "fixed-anchor-v2",
  };
}

/**
 * Renders an oil carrier stroke onto a Konva layer without introducing synthetic white pixels over
 * transparent layer regions. Preserves wet-into-wet pigment mixing against real existing pixels
 * while staying deterministic across live/settled/redo passes.
 */
export function paintStudioOilCommitConsistent(
  context: StudioOilRibbonPaintContext,
  input: StudioOilRibbonPaintInput,
  _paddingRadiusPx?: number,
): StudioOilRibbonPaintReceipt {
  return paintStudioOilRibbonCarrier(context, input);
}
