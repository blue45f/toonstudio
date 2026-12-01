/**
 * 클립스튜디오 페인트 5.1.5 스트로크별 색 변화·보조색 필압 혼합·화면 배율 연동 브러시 크기 엔진.
 *
 * 역공학 행동 기준 근거 (REA MCP 정적 분석):
 * - `EditImageTool.todb` (`ev_ddb41ced2767b5780b22fb835ba93870d61c17a55583bf40f277aef4d9b6ef68`):
 *   `BrushChangeStrokeColor`, `BrushStrokeHueChange`, `BrushStrokeSaturationChange`, `BrushStrokeValueChange`,
 *   `BrushSubColor`, `BrushSubColorEffector`, `BrushSizeSyncViewScale`.
 */

import type { StudioBrushInOutTaperConfig } from "./studio-brush-inout-taper";
import {
  DEFAULT_STUDIO_BRUSH_INOUT_TAPER_CONFIG,
  isStudioBrushInOutTaperIdentity,
  normalizeStudioBrushInOutTaperConfig,
} from "./studio-brush-inout-taper";
import type { StudioBrushDwellConfig } from "./studio-brush-dwell-emitter";
import {
  DEFAULT_STUDIO_BRUSH_DWELL_CONFIG,
  normalizeStudioBrushDwellConfig,
} from "./studio-brush-dwell-emitter";
import type { StudioPatternBrushConfig } from "./studio-pattern-brush";
import {
  DEFAULT_STUDIO_PATTERN_BRUSH_CONFIG,
  normalizeStudioPatternBrushConfig,
} from "./studio-pattern-brush";
import type { StudioSharpCornerConfig } from "./studio-stroke-corner-sharpen";
import {
  DEFAULT_STUDIO_SHARP_CORNER_CONFIG,
  normalizeStudioSharpCornerConfig,
} from "./studio-stroke-corner-sharpen";
import type { StudioRuledLineConfig } from "./studio-stroke-ruled-line";
import type { StudioBrushDabColorShift } from "./studio-brush-material-dynamics";
import {
  studioBrushInputColorShift,
  studioBrushStrokeSecondaryMix,
  type StudioBrushInputColorSettings,
} from "./studio-brush-input-color-dynamics";
import {
  DEFAULT_STUDIO_RULED_LINE_CONFIG,
  normalizeStudioRuledLineConfig,
} from "./studio-stroke-ruled-line";

export type StudioSubColorMixSource = "off" | "pressure" | "speed" | "tilt";

export interface StudioStrokeColorAndScaleConfig {
  /** 획 단위로 색조·채도·명도를 일정하게 변주할지 여부 (`BrushChangeStrokeColor`). */
  readonly perStrokeColorJitter: boolean;
  /** 획당 최대 색조 변화 범위 (0..180도). */
  readonly strokeHueJitterDeg: number;
  /** 획당 최대 채도 변화 범위 (0..1). */
  readonly strokeSaturationJitter: number;
  /** 획당 최대 명도 변화 범위 (0..1). */
  readonly strokeValueJitter: number;
  /** 보조색(배경색) 혼합 입력원 (`BrushSubColorEffector`). */
  readonly subColorMixSource: StudioSubColorMixSource;
  /** 입력원 최대 시 보조색 혼합 강도 (0..1). */
  readonly subColorMaxMix: number;
  /** 보조색 혼합 감마 곡선 (0.25..4). */
  readonly subColorCurve: number;
  /** 입력원을 반전해 약한 필압일수록 보조색이 나오게 할지 여부. */
  readonly subColorInvert: boolean;
  /** 화면 확대·축소 배율에 맞춰 브러시 픽셀 크기를 보정할지 여부 (`BrushSizeSyncViewScale`). */
  readonly syncSizeWithViewScale: boolean;
}

export interface NormalizedStudioCspBrushExtensions {
  readonly inOutTaper: StudioBrushInOutTaperConfig;
  readonly sharpCorner: StudioSharpCornerConfig;
  readonly dwellBuildup: StudioBrushDwellConfig;
  readonly ruledLine: StudioRuledLineConfig;
  readonly patternBrush: StudioPatternBrushConfig;
  readonly strokeColorAndScale: StudioStrokeColorAndScaleConfig;
}

export const DEFAULT_STUDIO_STROKE_COLOR_AND_SCALE_CONFIG: StudioStrokeColorAndScaleConfig =
  Object.freeze({
    perStrokeColorJitter: false,
    strokeHueJitterDeg: 0,
    strokeSaturationJitter: 0,
    strokeValueJitter: 0,
    subColorMixSource: "off",
    subColorMaxMix: 0.5,
    subColorCurve: 1,
    subColorInvert: false,
    syncSizeWithViewScale: false,
  });

export const DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS: NormalizedStudioCspBrushExtensions = Object.freeze({
  inOutTaper: DEFAULT_STUDIO_BRUSH_INOUT_TAPER_CONFIG,
  sharpCorner: DEFAULT_STUDIO_SHARP_CORNER_CONFIG,
  dwellBuildup: DEFAULT_STUDIO_BRUSH_DWELL_CONFIG,
  ruledLine: DEFAULT_STUDIO_RULED_LINE_CONFIG,
  patternBrush: DEFAULT_STUDIO_PATTERN_BRUSH_CONFIG,
  strokeColorAndScale: DEFAULT_STUDIO_STROKE_COLOR_AND_SCALE_CONFIG,
});

export function normalizeStudioStrokeColorAndScaleConfig(
  input?: Partial<StudioStrokeColorAndScaleConfig> | null,
): StudioStrokeColorAndScaleConfig {
  if (!input) return DEFAULT_STUDIO_STROKE_COLOR_AND_SCALE_CONFIG;
  const sources: readonly StudioSubColorMixSource[] = ["off", "pressure", "speed", "tilt"];
  const clamp = (v: unknown, min: number, max: number, fb: number): number =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb;
  return {
    perStrokeColorJitter: Boolean(input.perStrokeColorJitter),
    strokeHueJitterDeg: clamp(input.strokeHueJitterDeg, 0, 180, 0),
    strokeSaturationJitter: clamp(input.strokeSaturationJitter, 0, 1, 0),
    strokeValueJitter: clamp(input.strokeValueJitter, 0, 1, 0),
    subColorMixSource: sources.includes(input.subColorMixSource as StudioSubColorMixSource)
      ? (input.subColorMixSource as StudioSubColorMixSource)
      : "off",
    subColorMaxMix: clamp(input.subColorMaxMix, 0, 1, 0.5),
    subColorCurve: clamp(input.subColorCurve, 0.25, 4, 1),
    subColorInvert: Boolean(input.subColorInvert),
    syncSizeWithViewScale: Boolean(input.syncSizeWithViewScale),
  };
}

export function normalizeStudioCspBrushExtensions(
  input?: Partial<{
    inOutTaper?: Partial<StudioBrushInOutTaperConfig> | null;
    sharpCorner?: Partial<StudioSharpCornerConfig> | null;
    dwellBuildup?: Partial<StudioBrushDwellConfig> | null;
    ruledLine?: Partial<StudioRuledLineConfig> | null;
    patternBrush?: Partial<StudioPatternBrushConfig> | null;
    strokeColorAndScale?: Partial<StudioStrokeColorAndScaleConfig> | null;
  }> | null,
): NormalizedStudioCspBrushExtensions {
  if (!input) return DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS;
  return {
    inOutTaper: normalizeStudioBrushInOutTaperConfig(input.inOutTaper),
    sharpCorner: normalizeStudioSharpCornerConfig(input.sharpCorner),
    dwellBuildup: normalizeStudioBrushDwellConfig(input.dwellBuildup),
    ruledLine: normalizeStudioRuledLineConfig(input.ruledLine),
    patternBrush: normalizeStudioPatternBrushConfig(input.patternBrush),
    strokeColorAndScale: normalizeStudioStrokeColorAndScaleConfig(input.strokeColorAndScale),
  };
}

/** Normalizer field: keeps non-identity CSP extensions; identity stays absent so canonical JSON is unchanged. */
export function studioCspBrushExtensionsField(value: unknown): { cspBrushExtensions?: NormalizedStudioCspBrushExtensions } {
  if (value === null || typeof value !== "object") return {};
  const normalized = normalizeStudioCspBrushExtensions(value as Parameters<typeof normalizeStudioCspBrushExtensions>[0]);
  return isStudioCspBrushExtensionsIdentity(normalized) ? {} : { cspBrushExtensions: normalized };
}

export function isStudioCspBrushExtensionsIdentity(
  ext?: NormalizedStudioCspBrushExtensions | null,
): boolean {
  if (!ext) return true;
  const sc = ext.strokeColorAndScale;
  const strokeColorIdentity =
    !sc.perStrokeColorJitter
    && sc.subColorMixSource === "off"
    && !sc.syncSizeWithViewScale;
  return (
    isStudioBrushInOutTaperIdentity(ext.inOutTaper)
    && !ext.sharpCorner.enabled
    && !ext.dwellBuildup.enabled
    && ext.ruledLine.mode === "none"
    && ext.patternBrush.motif === "none"
    && strokeColorIdentity
  );
}

function seededSigned(strokeSeed: number, channel: number): number {
  let h = (strokeSeed ^ Math.imul(channel + 17, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1; // `^` is signed; unsigned keeps the result in [-1, 1].
}

/** Sub-colour mix weight (0..max mix) from the chosen input; 0 when off. The renderer mixes the real colours. */
export function studioSubColorMixWeight(
  config: StudioStrokeColorAndScaleConfig,
  sample: Readonly<{ pressure?: number; speedNormalized?: number; tiltMagnitude?: number }>,
): number {
  const normalized = normalizeStudioStrokeColorAndScaleConfig(config);
  if (normalized.subColorMixSource === "off" || normalized.subColorMaxMix <= 0) return 0;
  let driver = 0;
  if (normalized.subColorMixSource === "pressure") {
    driver = sample.pressure ?? 0.5;
  } else if (normalized.subColorMixSource === "speed") {
    driver = sample.speedNormalized ?? 0;
  } else if (normalized.subColorMixSource === "tilt") {
    driver = sample.tiltMagnitude ?? 0;
  }
  const clamped = Math.min(1, Math.max(0, driver));
  const oriented = normalized.subColorInvert ? 1 - clamped : clamped;
  return Math.pow(oriented, normalized.subColorCurve) * normalized.subColorMaxMix;
}

const NO_DAB_COLOR = Object.freeze({});

/**
 * Colour fields for one dab from its own input sample and the stroke seed (prefix-stable): CSP sub
 * colour and per-stroke shift plus the Procreate pen-input shift (`colorDynamics.inputColor`).
 */
export function studioDabColorFields(
  settings: Readonly<{
    seed: number;
    maxSpeed: number;
    cspBrushExtensions?: NormalizedStudioCspBrushExtensions | null;
    colorDynamics?: Readonly<{ inputColor?: StudioBrushInputColorSettings; strokeSecondaryJitter?: number }> | null;
  }>,
  sample: Readonly<{ pressure: number; speed: number; tiltX: number; tiltY: number; twist?: number }>,
): { subColorMix?: number; strokeColorShift?: StudioBrushDabColorShift } {
  const config = settings.cspBrushExtensions?.strokeColorAndScale, inputColor = settings.colorDynamics?.inputColor;
  const strokeSecondary = settings.colorDynamics?.strokeSecondaryJitter;
  if (!config && !inputColor && !strokeSecondary) return NO_DAB_COLOR;
  let shift: StudioBrushDabColorShift | null = config ? studioStrokeColorShift(config, settings.seed) : null;
  let mix = config ? studioSubColorMixWeight(config, {
    pressure: sample.pressure,
    speedNormalized: Math.min(1, Math.max(0, sample.speed / Math.max(0.05, settings.maxSpeed))),
    tiltMagnitude: Math.min(1, Math.hypot(sample.tiltX, sample.tiltY) / 90),
  }) : 0;
  if (inputColor) {
    const input = studioBrushInputColorShift(inputColor, sample);
    mix = Math.max(mix, input.secondary);
    if (input.hue !== 0 || input.saturation !== 0 || input.lightness !== 0) {
      shift = [(shift?.[0] ?? 0) + input.hue, (shift?.[1] ?? 0) + input.saturation, shift?.[2] ?? 0, input.lightness];
    }
  }
  // Procreate Stroke color jitter › Secondary color: one primary→secondary weight for the whole stroke.
  mix = Math.max(mix, studioBrushStrokeSecondaryMix(strokeSecondary, settings.seed));
  return { ...(mix > 0 ? { subColorMix: mix } : {}), ...(shift ? { strokeColorShift: shift } : {}) };
}

/** One HSV shift [hue °, saturation, value] per stroke seed, or null when per-stroke colour change is off. */
export function studioStrokeColorShift(
  config: StudioStrokeColorAndScaleConfig,
  strokeSeed: number,
): readonly [number, number, number] | null {
  const normalized = normalizeStudioStrokeColorAndScaleConfig(config);
  if (
    !normalized.perStrokeColorJitter
    || (normalized.strokeHueJitterDeg <= 0 && normalized.strokeSaturationJitter <= 0 && normalized.strokeValueJitter <= 0)
  ) {
    return null;
  }
  return [
    seededSigned(strokeSeed, 1) * normalized.strokeHueJitterDeg,
    seededSigned(strokeSeed, 2) * normalized.strokeSaturationJitter,
    seededSigned(strokeSeed, 3) * normalized.strokeValueJitter,
  ];
}

/**
 * `화면 배율에 브러시 크기 연동`(`BrushSizeSyncViewScale`) 활성화 시
 * 화면에서 보이는 두께가 일정하도록 캔버스 공간 브러시 지름을 역산한다.
 */
export function resolveViewScaleSyncedBrushSize(
  baseSizePx: number,
  viewZoomScale: number,
  syncEnabled: boolean,
): number {
  const safeBase = Math.max(0.5, Number.isFinite(baseSizePx) ? baseSizePx : 1);
  if (!syncEnabled) return safeBase;
  const safeZoom = Number.isFinite(viewZoomScale) && viewZoomScale > 0.02 ? viewZoomScale : 1;
  return Math.min(2_000, Math.max(0.5, safeBase / safeZoom));
}
