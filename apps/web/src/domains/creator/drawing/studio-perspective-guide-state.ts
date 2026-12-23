import type {
  GuideLine,
  PerspectiveGuide,
  PerspectiveGridDensity,
  PerspectiveAuxiliaryGuideKind,
} from "./studio-perspective-guide";
import type { PerspectiveScenePresetId, PerspectiveGuideDisplayMode } from "./studio-perspective-guide-authoring";

export interface StudioPerspectiveGuideState {
  readonly enabled: boolean;
  /** 가이드가 켜져 있을 때만 의미 있는 그리기 스냅 토글. */
  readonly snapEnabled: boolean;
  readonly guide: PerspectiveGuide;
  readonly canvas?: { readonly width: number; readonly height: number };
  readonly segments: readonly GuideLine[];
  /** 적용된 장면 프리셋. 1/2/3점 수동 선택이면 null. */
  readonly presetId?: PerspectiveScenePresetId | null;
  /** 격자 밀도. 기본 "standard"(종전 divisions와 동일). */
  readonly gridDensity?: PerspectiveGridDensity;
  /** 표시 모드. "fisheye"면 segments는 곡선 근사 폴리라인이다. */
  readonly displayMode?: PerspectiveGuideDisplayMode;
  /** 보조 격자 종류. 기본 "none". */
  readonly auxiliaryKind?: PerspectiveAuxiliaryGuideKind;
}

