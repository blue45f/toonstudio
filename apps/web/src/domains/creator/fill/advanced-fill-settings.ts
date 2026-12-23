/**
 * Studio Advanced Fill settings.
 *
 * The fill engine deliberately does not own this module: UI, persistence, and future engine
 * implementations can share the same defensive contract without creating a circular dependency.
 * All persisted values are untrusted and are normalized before use.
 */

import type { STUDIO_ADVANCED_FILL_REFERENCE_SCOPES } from "./advanced-fill-setting-store";

export type StudioAdvancedFillReferenceScope =
  (typeof STUDIO_ADVANCED_FILL_REFERENCE_SCOPES)[number];

export interface StudioAdvancedFillSettings {
  version: 1;
  referenceScope: StudioAdvancedFillReferenceScope;
  tolerance: number;
  contiguous: boolean;
  expansionPx: number;
  closeGapPx: number;
  antiAlias: boolean;
  continuousFill: boolean;
  /** 둘러싸기(래소) 채우기: 켜면 무장 중 드래그가 탭 대신 둘러싸기 경로로 동작한다. 기본 꺼짐. */
  lassoFill: boolean | "erase-current" | "erase-visible";
  leakGuard: boolean;
  leakGuardMaxFillRatio: number;
  treatCanvasEdgeAsBoundary: boolean;
}

export const DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS: Readonly<StudioAdvancedFillSettings> =
  Object.freeze({
    version: 1,
    referenceScope: "current",
    tolerance: 32,
    contiguous: true,
    expansionPx: 1.5,
    closeGapPx: 3,
    antiAlias: true,
    continuousFill: true,
    lassoFill: false,
    leakGuard: true,
    leakGuardMaxFillRatio: 0.65,
    treatCanvasEdgeAsBoundary: true,
  });
