import type { AdvancedFillDiagnostics } from "./advanced-fill";
import type { StudioAdvancedFillVirtualTarget } from "../drawing/vector-fill-reference";

export type StudioAdvancedFillPreview = {
  targetId: string;
  originalSrc: string;
  historyIndex: number;
  resultSrc: string;
  diagnostics: AdvancedFillDiagnostics;
  message: string;
  paintedPixelCount: number;
  regionCount: number;
  /** Preview-only full-page raster synthesized from visible DrawEl line art. */
  virtualTarget?: StudioAdvancedFillVirtualTarget;
  /** 칠하기 시작할 때 고른 레이어. `null`이면 레이어 밖이고, 이미 있는 그림에 칠할 때는 비워 둔다. */
  layerId?: string | null;
};
