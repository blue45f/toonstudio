import type { StudioOilRibbonCarrierOptions } from "./studio-oil-ribbon-carrier-types";
import {
  paintStudioOilRibbonCarrier,
  type StudioOilRibbonPaintContext,
  type StudioOilRibbonPaintInput,
  type StudioOilRibbonPaintReceipt,
} from "./studio-oil-ribbon-paint";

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
