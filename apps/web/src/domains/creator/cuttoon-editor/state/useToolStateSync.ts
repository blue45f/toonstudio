import { useEffect } from "react";

import type { ToolStateSnapshot, ToolStateStore } from "./toolStateTypes";

const TOOL_STATE_KEYS: readonly (keyof ToolStateSnapshot)[] = [
  "tool",
  "drawMode",
  "drawShapeKind",
  "primaryColor",
  "secondaryColor",
  "strokeWidth",
  "lastNonPixelStrokeWidth",
  "brushOpacity",
  "brushId",
  "activeCatalogBrush",
  "stabilizer",
  "stabilizerMode",
  "postCorrection",
  "preserveCorners",
  "pressureCurve",
  "pressureMinSize",
  "useVelocityPressure",
  "velocitySensitivity",
  "tiltEnabled",
  "tipAngle",
  "tipRoundness",
  "brushDynamics",
  "brushEnginePrograms",
  "stampTuning",
  "viewTool",
  "eyedropperActive",
  "pixelTool",
  "pixelSelection",
  "liquifyActive",
  "smudgeActive",
  "dodgeBurnActive",
  "wetMixActive",
  "healCloneTool",
  "nodeEditTool",
  "puppetWarpActive",
];

/**
 * Mirrors host tool/brush state into the S1 `ToolStateStore` on commits without
 * emitting notifications when fields match, keeping hot-path pointer state isolated.
 */
export function useToolStateSync(
  store: ToolStateStore,
  snapshot: ToolStateSnapshot,
): void {
  useEffect(() => {
    const prev = store.getState();
    const diff: Partial<Record<keyof ToolStateSnapshot, unknown>> = {};
    let hasChanges = false;
    for (const key of TOOL_STATE_KEYS) {
      if (!Object.is(prev[key], snapshot[key])) {
        diff[key] = snapshot[key];
        hasChanges = true;
      }
    }
    if (hasChanges) {
      store.patch(diff as Partial<ToolStateSnapshot>);
    }
  }, [store, snapshot]);
}
