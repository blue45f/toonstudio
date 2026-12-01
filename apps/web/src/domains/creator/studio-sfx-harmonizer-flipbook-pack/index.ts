/**
 * ToonStudio Clean-Plate 비파괴 SFX 다국어 치환 · 3D-2D 조명/선굵기 조화기 · 도킹 미니 플립북 배럴 모듈.
 */

import {
  SUPPORTED_SFX_LOCALES,
  createDemoCleanPlateSfxLayer,
  localizeCleanPlateSfxLayer,
} from "./clean-plate-sfx-localizer";
import {
  MAX_FLIPBOOK_CUT_BYTES,
  resolveFlipbookPlaybackState,
  validateFlipbookCutSpec,
} from "./mini-flipbook-motion-cut";
import { createFlipbookPresetCut } from "./mini-flipbook-presets";
import {
  computeCircularAzimuthDeltaDeg,
  createDefaultUnharmonizedBg3D,
  createDemoCharacter2DDescriptor,
  harmonize3dBackgroundTo2dCharacter,
  normalizeAzimuthDeg,
} from "./three-d-to-two-d-harmonizer";

export {
  CANONICAL_KOREAN_SFX_TOKENS,
  MAX_SFX_GLYPH_COUNT,
  MIN_READABLE_SFX_FONT_PX,
  SFX_BRUSH_STYLES,
  SFX_LOCALE_METADATA,
  SFX_MULTILINGUAL_LEXICON,
  SUPPORTED_SFX_LOCALES,
  computeHorizontalGlyphRotationDeg,
  computeTransformedGlyphAabb,
  computeVerticalGlyphRotationDeg,
  createDemoCleanPlateSfxLayer,
  formatOklchToken,
  isCanonicalKoreanSfxToken,
  isSupportedSfxLocale,
  localizeCleanPlateSfxLayer,
  normalizeReadingTrajectory,
  sampleCubicBezierPath,
  segmentIntersectsRect,
  splitSfxGraphemes,
  wrapAngle180,
} from "./clean-plate-sfx-localizer";

export type {
  BezierPathSample,
  CanonicalKoreanSfxToken,
  CleanPlateSfxLayer,
  CubicBezierTrajectory,
  LocalizeCleanPlateSfxOptions,
  LocalizedSfxGlyphPlacement,
  LocalizedSfxResult,
  OklchColorToken,
  Point2D,
  Rect2D,
  SampledBezierPathResult,
  SfxBrushStyle,
  SfxLexiconEntry,
  SfxLocaleMetadata,
  SfxLocalizationErrorCode,
  SfxWritingOrientation,
  SupportedSfxLocale,
} from "./clean-plate-sfx-localizer";

export {
  HARMONIZER_DEFAULTS,
  HARMONIZER_SAFE_BOUNDS,
  MAX_OKLAB_DELTA_E_PENALTY,
  computeCircularAzimuthDeltaDeg,
  computeHarmonizationMismatch,
  computeOklabDeltaE,
  createDefaultUnharmonizedBg3D,
  createDemoCharacter2DDescriptor,
  formatOklchTripletCss,
  harmonize3dBackgroundTo2dCharacter,
  isFiniteOklchTriplet,
  normalizeAzimuthDeg,
  oklchToOklab,
  sphericalAnglesToUnitDir,
} from "./three-d-to-two-d-harmonizer";

export type {
  Background3DShaderState,
  CelBandCount,
  Character2DLayerDescriptor,
  HarmonizationMismatchBreakdown,
  Harmonize3DTo2DInput,
  Harmonize3DTo2DResult,
  OklabTriplet,
  OklchTriplet,
  SynthesizedBg3DShaderUniforms,
  ToonRampStop,
} from "./three-d-to-two-d-harmonizer";

export {
  DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
  FLIPBOOK_LOOP_MODES,
  FLIPBOOK_MOTION_PRESETS,
  FLIPBOOK_STRING_LIMITS,
  MAX_FLIPBOOK_CUT_BYTES,
  MAX_FLIPBOOK_FPS,
  MAX_FLIPBOOK_FRAMES,
  MAX_FLIPBOOK_STROKE_WIDTH_PX,
  MIN_FLIPBOOK_FPS,
  MIN_FLIPBOOK_FRAMES,
  ONION_SKIN_TINTS_OKLCH,
  computeOnionSkinWeights,
  estimateFlipbookCutMemoryBytes,
  resolveFlipbookFrameIndex,
  resolveFlipbookPlaybackState,
  validateFlipbookCutSpec,
} from "./mini-flipbook-motion-cut";
export { createFlipbookPresetCut } from "./mini-flipbook-presets";

export type {
  FlipbookLoopMode,
  FlipbookMotionFrame,
  FlipbookMotionPresetId,
  FlipbookPlaybackInput,
  FlipbookPlaybackState,
  FlipbookPoint2D,
  FlipbookSpecValidationResult,
  FlipbookStaticFallbackReason,
  FlipbookValidationErrorCode,
  FlipbookVectorStroke,
  MiniFlipbookCutSpec,
  OnionSkinConfig,
  OnionSkinOverlayWeight,
} from "./mini-flipbook-motion-cut";

export {
  detectLowPowerDeviceHint,
  usePassiveScrollVelocity,
  useSystemPrefersReducedMotion,
} from "./useFlipbookEnvironmentGuards";
export type { PassiveScrollVelocityState } from "./useFlipbookEnvironmentGuards";

export { StudioSfxHarmonizerFlipbookPanel } from "./StudioSfxHarmonizerFlipbookPanel";
export type {
  SfxHarmonizerFlipbookTabId,
  StudioSfxHarmonizerFlipbookPanelProps,
} from "./StudioSfxHarmonizerFlipbookPanel";

export interface SfxHarmonizerFlipbookSelfCheckItem {
  readonly id: string;
  readonly passed: boolean;
  readonly detailKo: string;
}

export interface SfxHarmonizerFlipbookSelfCheckReport {
  readonly ok: boolean;
  readonly checks: readonly SfxHarmonizerFlipbookSelfCheckItem[];
}

/**
 * 비파괴 SFX 다국어 치환·3D-2D 조명 조화기·미니 플립북의 핵심 불변식을 한 번에 자가 점검한다.
 */
export function runSfxHarmonizerFlipbookSelfCheck(): SfxHarmonizerFlipbookSelfCheckReport {
  const sfxLayer = createDemoCleanPlateSfxLayer("쿵!");
  const localeResults = SUPPORTED_SFX_LOCALES.map((targetLocale) =>
    localizeCleanPlateSfxLayer({
      layer: sfxLayer,
      targetLocale,
      obstacleRects: [{ x: 156, y: 74, width: 124, height: 54 }],
    }),
  );
  const allLocalesClean = localeResults.every(
    (res) =>
      res.ok &&
      res.cleanPlatePreserved &&
      res.artworkPixelsMutated === 0 &&
      res.obstacleOverlapsRemaining === 0 &&
      res.safeBoxContained,
  );

  const circularDelta = computeCircularAzimuthDeltaDeg(355, 4);
  const wrapRoundZero = normalizeAzimuthDeg(359.99996) === 0;
  const harmonized = harmonize3dBackgroundTo2dCharacter({
    character2d: createDemoCharacter2DDescriptor(),
    currentBg3d: createDefaultUnharmonizedBg3D(),
  });
  const clampedFallback = harmonize3dBackgroundTo2dCharacter({
    character2d: {
      ...createDemoCharacter2DDescriptor(),
      keyLightAzimuthDeg: Number.NaN,
      avgInkLineWidthPx: Number.POSITIVE_INFINITY,
    },
    currentBg3d: createDefaultUnharmonizedBg3D(),
  });
  const allUniformsFinite =
    Number.isFinite(clampedFallback.uniforms.outlineWidthNearPx) &&
    Number.isFinite(clampedFallback.uniforms.outlineWidthFarPx) &&
    Number.isFinite(clampedFallback.uniforms.handJitterAmplitudePx) &&
    Number.isFinite(clampedFallback.uniforms.rimLightStrength) &&
    clampedFallback.uniforms.keyLightDirNormalized.every(Number.isFinite);

  const flipbook = createFlipbookPresetCut("hair-breeze");
  const flipbookValidation = validateFlipbookCutSpec(flipbook);
  const reducedMotionState = resolveFlipbookPlaybackState({
    spec: flipbook,
    elapsedMs: 1200,
    isPlaying: true,
    scrollVelocityPxPerSec: 0,
    prefersReducedMotion: true,
    lowPowerDevice: false,
  });

  const checks: readonly SfxHarmonizerFlipbookSelfCheckItem[] = [
    {
      id: "clean-plate-sfx-5-locales",
      passed: allLocalesClean,
      detailKo: allLocalesClean
        ? "5개 언어 궤적 치환 · 말풍선/선분 회피 · 원본 그림 손상 0px 확인"
        : "다국어 효과음 치환 또는 말풍선 회피 불변식 위반",
    },
    {
      id: "harmonizer-circular-azimuth-and-sync",
      passed:
        circularDelta === 9 &&
        wrapRoundZero &&
        harmonized.ok &&
        harmonized.harmonizationMismatchScoreAfter < harmonized.harmonizationMismatchScoreBefore,
      detailKo: `원형 방위각 355°↔4°=${circularDelta}°, 359.99996°→0°, 이질감 ${harmonized.harmonizationMismatchScoreBefore}→${harmonized.harmonizationMismatchScoreAfter}`,
    },
    {
      id: "harmonizer-fail-closed-nan-guard",
      passed: !clampedFallback.ok && clampedFallback.status === "clamped-fallback" && allUniformsFinite,
      detailKo: "NaN/Infinity 입력 감지 및 유한 안전 유니폼 클램핑 확인",
    },
    {
      id: "flipbook-budget-and-reduced-motion",
      passed:
        flipbookValidation.ok &&
        flipbookValidation.totalBytes <= MAX_FLIPBOOK_CUT_BYTES &&
        !reducedMotionState.playbackActive &&
        reducedMotionState.activeFrameIndex === flipbook.heroStaticFrameIndex &&
        reducedMotionState.staticFallbackReason === "prefers-reduced-motion",
      detailKo: `플립북 ${(flipbookValidation.totalBytes / 1024).toFixed(1)} KiB <= 512 KiB · 모션 줄이기 정지 잠금 확인`,
    },
  ];

  return {
    ok: checks.every((item) => item.passed),
    checks,
  };
}
