import type { AdvancedFillDiagnostics } from "./advanced-fill";
import type { StudioAdvancedFillSettingKey } from "./advanced-fill-setting-store";
import type { StudioAdvancedFillReferenceScope } from "./advanced-fill-settings";

/** 채우기 패널에 보이는 이름의 영어 짝. 한국어 이름은 설정 표(advanced-fill-setting-store.ts)와 패널에 있다. */
export const FILL_SCOPE_EN: Readonly<Record<StudioAdvancedFillReferenceScope, readonly [label: string, help: string]>> = {
  current: ["Current layer", "Uses only the pixels of the layer you're editing as edges."],
  reference: ["Reference layers", "Uses the line art layers you marked as references as edges."],
  "all-visible": ["Visible images (without this one)", "Uses the original images you can see as edges, except the one you're editing."],
};

export const FILL_SETTING_EN: Readonly<Record<StudioAdvancedFillSettingKey, string>> = {
  referenceScope: "Edges from",
  tolerance: "Tolerance",
  contiguous: "Connected area only",
  expansionPx: "Grow or shrink",
  closeGapPx: "Close gaps",
  antiAlias: "Smooth edges",
  continuousFill: "Keep filling",
  lassoFill: "Lasso fill",
  leakGuard: "Stop leaks",
  leakGuardMaxFillRatio: "Largest area allowed",
  treatCanvasEdgeAsBoundary: "Treat the canvas edge as a line",
};

export const FILL_STATUS_EN: Readonly<Record<AdvancedFillDiagnostics["status"], string>> = {
  applied: "Filled",
  noop: "No change",
  empty: "Nothing to fill",
  "leak-guarded": "Stopped a leak",
  aborted: "Fill canceled",
};
