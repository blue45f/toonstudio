/**
 * Studio Cut Lighting Atmosphere (`FrameEl.bgColor` + Konva `DrawEl` `kind: "rect"` Gradient/Vignette)
 * & WCAG 2.1 Contrast Readability Solver.
 *
 * 역할:
 * 1) 콘티 컷별 조명 힌트(`역광`·`창가 자연광`·`노을`·`야간 등불`·`슬릿 비네팅`·`중립 주광` 등), 카메라 샷 코드,
 *    대사 감정선을 분석해 컷 분위기 프리셋(`CutLightingAtmospherePresetId`)을 결정론적으로 추천한다.
 * 2) Konva `StudioFramePanel`(`bgColor`)과 `StudioDrawNode`(`type: "draw"`, `kind: "rect"`,
 *    `gradient: StudioGradientSpec`, `opacity`, `frameClipId`)로 1:1 렌더링되는 분위기 레이어를 생성한다.
 * 3) 프레임 내 실제 그라데이션 샘플링 + 알파 합성 배경색을 계산해 내레이션(`text`), 말풍선(`bubble`),
 *    집중선·스피드선(`focusLines`/`speedLines`)의 명도비를 점검하고, 대사 가독성이 항상 WCAG AA(`>= 4.5:1`)
 *    이상을 유지하도록 전경/배경 색상을 비파괴 보정한다.
 * 4) 스토리 에디터에서 1클릭으로 컷별 분위기 그라데이션·비네팅과 명도비 보정을 일괄 적용한다.
 */
import {
  linearGradientPoints,
  normalizeHexColor,
  radialGradientGeometry,
  type GradientStop,
  type StudioGradientSpec,
} from "../workspace/gradient-engine";
import { mixHexColors } from "../workspace/gradient-editing";
import { isEffectivelyLocked } from "../layer/layers";
import {
  DEFAULT_KONVA_CANVAS_WIDTH_PX,
  type ViewportSafeRect,
} from "./studio-bubble-viewport-tail-snap";
import {
  collectSpatialFrames,
  inferredFrameRank,
  type DialogueElementLike,
  type DialoguePageLike,
  type DialogueReplaceScope,
} from "./studio-dialogue-batch";
import { isKineticLinesElement } from "./studio-kinetic-lines-seed";
import {
  inferCameraShotFromDirection,
  isSfxTextElement,
  type CanonicalShotCode,
} from "./studio-sfx-shot-curve-seed";

export type CutLightingAtmospherePresetId =
  | "none"
  | "daylight-neutral"
  | "window-warm"
  | "dusk-golden"
  | "backlight-rim"
  | "night-lantern"
  | "spotlight-vignette";

export interface CutLightingAtmospherePreset {
  readonly id: Exclude<CutLightingAtmospherePresetId, "none">;
  readonly labelKo: string;
  readonly baseBgColor: string;
  readonly opacity: number;
  readonly gradient: StudioGradientSpec;
}

export const CUT_LIGHTING_PRESET_OPTIONS: readonly {
  readonly id: CutLightingAtmospherePresetId;
  readonly labelKo: string;
}[] = [
  { id: "none", labelKo: "원본 흰 바탕" },
  { id: "daylight-neutral", labelKo: "중립 주광" },
  { id: "window-warm", labelKo: "창가 사선광" },
  { id: "dusk-golden", labelKo: "노을·황혼" },
  { id: "backlight-rim", labelKo: "역광·림라이트" },
  { id: "night-lantern", labelKo: "야간 등불" },
  { id: "spotlight-vignette", labelKo: "스포트 비네팅" },
] as const;

const LIGHTING_PRESETS: Readonly<
  Record<Exclude<CutLightingAtmospherePresetId, "none">, CutLightingAtmospherePreset>
> = {
  "daylight-neutral": {
    id: "daylight-neutral", labelKo: "중립 주광", baseBgColor: "#f8fafc", opacity: 0.55,
    gradient: { type: "linear", angleDeg: 180, stops: [{ offset: 0, color: "#ffffff" }, { offset: 0.65, color: "#f1f5f9" }, { offset: 1, color: "#e2e8f0" }] },
  },
  "window-warm": {
    id: "window-warm", labelKo: "창가 사선광", baseBgColor: "#fffdf7", opacity: 0.5,
    gradient: { type: "linear", angleDeg: 135, stops: [{ offset: 0, color: "#fffbeb" }, { offset: 0.52, color: "#fef3c7" }, { offset: 1, color: "#cbd5e1" }] },
  },
  "dusk-golden": {
    id: "dusk-golden", labelKo: "노을·황혼", baseBgColor: "#fff7ed", opacity: 0.48,
    gradient: { type: "linear", angleDeg: 180, stops: [{ offset: 0, color: "#fed7aa" }, { offset: 0.5, color: "#fdba74" }, { offset: 1, color: "#312e81" }] },
  },
  "backlight-rim": {
    id: "backlight-rim", labelKo: "역광·림라이트", baseBgColor: "#1e293b", opacity: 0.72,
    gradient: { type: "linear", angleDeg: 180, stops: [{ offset: 0, color: "#bae6fd" }, { offset: 0.42, color: "#334155" }, { offset: 1, color: "#0f172a" }] },
  },
  "night-lantern": {
    id: "night-lantern", labelKo: "야간 등불", baseBgColor: "#0f172a", opacity: 0.82,
    gradient: { type: "radial", angleDeg: 0, stops: [{ offset: 0, color: "#7dd3fc" }, { offset: 0.45, color: "#1e3a5f" }, { offset: 1, color: "#090d16" }] },
  },
  "spotlight-vignette": {
    id: "spotlight-vignette", labelKo: "스포트 비네팅", baseBgColor: "#f8fafc", opacity: 0.56,
    gradient: { type: "radial", angleDeg: 0, stops: [{ offset: 0, color: "#ffffff" }, { offset: 0.58, color: "#e2e8f0" }, { offset: 1, color: "#1e1b2e" }] },
  },
};

const VALID_LIGHTING_PRESETS = new Set<string>(
  CUT_LIGHTING_PRESET_OPTIONS.map((opt) => opt.id),
);

export function isValidLightingPresetId(
  value: unknown,
): value is CutLightingAtmospherePresetId {
  return typeof value === "string" && VALID_LIGHTING_PRESETS.has(value);
}

export function getLightingAtmospherePreset(
  id: CutLightingAtmospherePresetId,
): CutLightingAtmospherePreset | null {
  if (id === "none") return null;
  return LIGHTING_PRESETS[id] ?? null;
}

export interface CutLightingRecommendationInput {
  readonly cameraShotCode?: CanonicalShotCode | string | null;
  readonly lightingHintKo?: string;
  readonly directionNote?: string;
  readonly actionDirectionKo?: string;
  readonly dialogueKind?: string;
  readonly dialogueText?: string;
}

export interface CutLightingRecommendation {
  readonly resolvedShotCode: CanonicalShotCode;
  readonly presetId: CutLightingAtmospherePresetId;
  readonly labelKo: string;
  readonly reasonKo: string;
}

export interface CutLightingContrastReport {
  readonly presetId: CutLightingAtmospherePresetId;
  readonly minContrastRatio: number;
  readonly wcagAaPassed: boolean;
  readonly adjustedElementCount: number;
  readonly centerBackdropHex: string;
}

export interface AutoApplyLightingPagesResult {
  readonly pages: readonly DialoguePageLike[];
  readonly injectedCount: number;
  readonly updatedCount: number;
  readonly contrastAdjustedCount: number;
  readonly lockedSkipped: number;
}

export function isLightingAtmosphereElement(el: DialogueElementLike): boolean {
  if (el.type !== "draw") return false;
  if (el.atmospherePresetId) return true;
  return Boolean(el.kind === "rect" && el.name && /^\s*조명\s*분위기/u.test(el.name));
}

/**
 * 콘티 조명 힌트·카메라 샷·대사 감정을 결합해 컷별 최적 분위기 프리셋을 결정론적으로 추천한다.
 */
export function recommendCutLightingAtmosphere(
  input: CutLightingRecommendationInput,
): CutLightingRecommendation {
  const resolvedShotCode = inferCameraShotFromDirection(
    input.cameraShotCode || input.directionNote,
  );
  const corpus = [
    input.lightingHintKo ?? "",
    input.directionNote ?? "",
    input.actionDirectionKo ?? "",
    input.dialogueText ?? "",
  ].join(" ");

  if (/등불|푸른빛|야간|밤|달빛|심야|청회색|어둠\s*속/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "night-lantern",
      labelKo: LIGHTING_PRESETS["night-lantern"].labelKo,
      reasonKo: `${resolvedShotCode} 야간·청광 힌트 · 방사 등불 비네팅`,
    };
  }

  if (/역광|림라이트|실루엣|6500K|5600K.*섀도|쿨\s*섀도/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "backlight-rim",
      labelKo: LIGHTING_PRESETS["backlight-rim"].labelKo,
      reasonKo: `${resolvedShotCode} 역광·림라이트 · 상단 광원 대비`,
    };
  }

  if (/노을|황혼|석양|3400K|웜\s*키라이트/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "dusk-golden",
      labelKo: LIGHTING_PRESETS["dusk-golden"].labelKo,
      reasonKo: `${resolvedShotCode} 황혼 색온도 · 노을 그라데이션`,
    };
  }

  if (/비네팅|비네트|슬릿|암부|고립|스포트|감광|3200K/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "spotlight-vignette",
      labelKo: LIGHTING_PRESETS["spotlight-vignette"].labelKo,
      reasonKo: `${resolvedShotCode} 국부 스포트 · 주변부 비네팅`,
    };
  }

  if (/창가|자연광|보조등|렘브란트|4300K|4500K|4000K|따뜻한/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "window-warm",
      labelKo: LIGHTING_PRESETS["window-warm"].labelKo,
      reasonKo: `${resolvedShotCode} 실내 자연광 · 대각선 웜톤`,
    };
  }

  if (/주광|확산광|디퓨즈|작업등|5000K|5200K|5400K/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "daylight-neutral",
      labelKo: LIGHTING_PRESETS["daylight-neutral"].labelKo,
      reasonKo: `${resolvedShotCode} 균일 확산광 · 중립 주광`,
    };
  }

  if (resolvedShotCode === "LOW") {
    return {
      resolvedShotCode,
      presetId: "backlight-rim",
      labelKo: LIGHTING_PRESETS["backlight-rim"].labelKo,
      reasonKo: "LOW 앙각 · 역광 림라이트",
    };
  }

  if (
    resolvedShotCode === "ECU" ||
    resolvedShotCode === "CU" ||
    input.dialogueKind === "thought"
  ) {
    return {
      resolvedShotCode,
      presetId: "spotlight-vignette",
      labelKo: LIGHTING_PRESETS["spotlight-vignette"].labelKo,
      reasonKo: `${resolvedShotCode} 내면 집중 · 스포트 비네팅`,
    };
  }

  if (resolvedShotCode === "MCU" || resolvedShotCode === "MS") {
    return {
      resolvedShotCode,
      presetId: "window-warm",
      labelKo: LIGHTING_PRESETS["window-warm"].labelKo,
      reasonKo: `${resolvedShotCode} 인물 밀착 · 창가 사선광`,
    };
  }

  return {
    resolvedShotCode,
    presetId: "daylight-neutral",
    labelKo: LIGHTING_PRESETS["daylight-neutral"].labelKo,
    reasonKo: `${resolvedShotCode} 공간 가독성 · 중립 주광`,
  };
}

function parseHexChannels(hex: string): { r: number; g: number; b: number } {
  const safe = normalizeHexColor(hex, "#ffffff");
  return {
    r: Number.parseInt(safe.slice(1, 3), 16),
    g: Number.parseInt(safe.slice(3, 5), 16),
    b: Number.parseInt(safe.slice(5, 7), 16),
  };
}

function srgbChannelToLinear(channel255: number): number {
  const c = Math.min(1, Math.max(0, channel255 / 255));
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.1 상대 휘도(0..1). */
export function computeRelativeLuminance(hex: string): number {
  const { r, g, b } = parseHexChannels(hex);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

/** WCAG 2.1 두 색상 간 명도 대비율(1.00 .. 21.00). */
export function computeWcagContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = computeRelativeLuminance(fgHex);
  const l2 = computeRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

function sampleGradientStops(stops: readonly GradientStop[], tRaw: number): string {
  if (stops.length === 0) return "#ffffff";
  const t = Math.min(1, Math.max(0, tRaw));
  const first = stops[0]!;
  if (t <= first.offset) return first.color;
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (t <= b.offset) {
      const span = Math.max(1e-6, b.offset - a.offset);
      return mixHexColors(a.color, b.color, (t - a.offset) / span);
    }
  }
  return stops[stops.length - 1]!.color;
}

/**
 * 프레임 바탕색(`baseBgColor`) 위에 그라데이션(`gradient`, `opacity`)이 알파 합성됐을 때
 * 특정 월드 좌표 `(px, py)`에서의 실효 배경 헥스 색상을 계산한다.
 */
export function sampleCutAtmosphereHexAtPoint(params: {
  readonly frame: ViewportSafeRect;
  readonly baseBgColor?: string;
  readonly gradient?: StudioGradientSpec;
  readonly opacity?: number;
  readonly point: { readonly x: number; readonly y: number };
}): string {
  const base = normalizeHexColor(params.baseBgColor, "#ffffff");
  if (!params.gradient) return base;

  const localX = params.point.x - params.frame.x;
  const localY = params.point.y - params.frame.y;
  const bbox = {
    x: 0,
    y: 0,
    width: Math.max(1, params.frame.width),
    height: Math.max(1, params.frame.height),
  };

  let t: number;
  if (params.gradient.type === "radial") {
    const { center, endRadius } = radialGradientGeometry(bbox);
    const dist = Math.hypot(localX - center.x, localY - center.y);
    t = endRadius > 0 ? dist / endRadius : 0;
  } else {
    const { start, end } = linearGradientPoints(params.gradient, bbox);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lenSq = dx * dx + dy * dy;
    t = lenSq > 0 ? ((localX - start.x) * dx + (localY - start.y) * dy) / lenSq : 0.5;
  }

  const gradHex = sampleGradientStops(params.gradient.stops, t);
  const alpha = Math.min(1, Math.max(0, params.opacity ?? 1));
  return mixHexColors(base, gradHex, alpha);
}

function pickReadableInkForBackdrops(
  currentInkHex: string,
  backdropSamples: readonly string[],
  minRatio = 4.5,
): { readonly hex: string; readonly minContrast: number; readonly changed: boolean } {
  const normalizedCurrent = normalizeHexColor(currentInkHex, "#1f1a16");
  const worstFor = (candidate: string) =>
    backdropSamples.reduce(
      (minAcc, bg) => Math.min(minAcc, computeWcagContrastRatio(candidate, bg)),
      21,
    );

  const currentMin = worstFor(normalizedCurrent);
  if (currentMin >= minRatio) {
    return { hex: normalizedCurrent, minContrast: currentMin, changed: false };
  }

  const darkInk = "#14110f";
  const lightInk = "#f8fafc";
  const darkMin = worstFor(darkInk);
  const lightMin = worstFor(lightInk);
  if (lightMin >= darkMin) {
    return { hex: lightInk, minContrast: lightMin, changed: lightInk !== normalizedCurrent };
  }
  return { hex: darkInk, minContrast: darkMin, changed: darkInk !== normalizedCurrent };
}

/**
 * Konva `StudioDrawNode`(`kind: "rect"`, `gradient`) 호환 분위기 레이어 요소를 생성한다.
 */
export function buildKonvaLightingAtmosphereElement(params: {
  readonly elementId: string;
  readonly frameElementId?: string;
  readonly frame: ViewportSafeRect;
  readonly presetId: CutLightingAtmospherePresetId;
}): {
  readonly frameBgColor: string;
  readonly atmosphereElement: DialogueElementLike | null;
} {
  const preset = getLightingAtmospherePreset(params.presetId);
  if (!preset) {
    return { frameBgColor: "#ffffff", atmosphereElement: null };
  }
  const { frame } = params;
  return {
    frameBgColor: preset.baseBgColor,
    atmosphereElement: {
      id: params.elementId,
      type: "draw",
      kind: "rect",
      name: `조명 분위기 · ${preset.labelKo}`,
      frameId: params.frameElementId,
      order: 0,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      points: [frame.x, frame.y, frame.x + frame.width, frame.y + frame.height],
      fill: preset.baseBgColor,
      gradient: preset.gradient,
      stroke: "transparent",
      strokeWidth: 1,
      opacity: preset.opacity,
      atmospherePresetId: preset.id,
    },
  };
}

/**
 * 특정 컷의 분위기 레이어 위에서 내레이션(`text`), 말풍선(`bubble`), 집중선·스피드선의
 * WCAG AA(`>= 4.5:1`) 명도 대비율을 검증하고 미달 요소를 자동 보정한다.
 */
export function enforceCutAtmosphereContrastOnElements(params: {
  readonly frame: ViewportSafeRect;
  readonly presetId: CutLightingAtmospherePresetId;
  readonly elements: readonly DialogueElementLike[];
  readonly frameElementId: string;
}): {
  readonly elements: DialogueElementLike[];
  readonly report: CutLightingContrastReport;
} {
  const preset = getLightingAtmospherePreset(params.presetId);
  const baseBgColor = preset?.baseBgColor ?? "#ffffff";
  const gradient = preset?.gradient;
  const opacity = preset?.opacity ?? 0;

  const centerBackdropHex = sampleCutAtmosphereHexAtPoint({
    frame: params.frame,
    baseBgColor,
    gradient,
    opacity,
    point: {
      x: params.frame.x + params.frame.width * 0.5,
      y: params.frame.y + params.frame.height * 0.5,
    },
  });
  const edgeBackdropHex = sampleCutAtmosphereHexAtPoint({
    frame: params.frame,
    baseBgColor,
    gradient,
    opacity,
    point: {
      x: params.frame.x + params.frame.width * 0.14,
      y: params.frame.y + params.frame.height * 0.86,
    },
  });

  let minContrastRatio = 21;
  let adjustedElementCount = 0;

  const nextElements = params.elements.map((el) => {
    if (el.id === params.frameElementId && el.type === "frame") {
      if (el.bgColor === baseBgColor) return el;
      return { ...el, bgColor: baseBgColor };
    }
    if (el.frameId !== params.frameElementId) return el;

    if (isKineticLinesElement(el)) {
      const minZoneLum = Math.min(
        computeRelativeLuminance(centerBackdropHex),
        computeRelativeLuminance(edgeBackdropHex),
      );
      const targetStroke = minZoneLum < 0.2 ? "#e2e8f0" : "#1f1a16";
      if (el.stroke === targetStroke) return el;
      adjustedElementCount += 1;
      return { ...el, stroke: targetStroke };
    }

    if (el.type === "bubble") {
      const bubbleFill = normalizeHexColor(el.fill, "#ffffff");
      const currentTextFill = normalizeHexColor(el.textFill, "#1f1a16");
      const picked = pickReadableInkForBackdrops(currentTextFill, [bubbleFill], 4.5);
      minContrastRatio = Math.min(minContrastRatio, picked.minContrast);
      if (!picked.changed) return el;
      adjustedElementCount += 1;
      return { ...el, fill: bubbleFill, textFill: picked.hex };
    }

    if (el.type === "text" && !isSfxTextElement(el)) {
      const ex = el.x ?? params.frame.x + 28;
      const ey = el.y ?? params.frame.y + 32;
      const ew = el.width ?? 300;
      const eh = el.height ?? 72;
      const samplePoints = [
        { x: ex + ew * 0.2, y: ey + eh * 0.5 },
        { x: ex + ew * 0.5, y: ey + eh * 0.5 },
        { x: ex + ew * 0.8, y: ey + eh * 0.5 },
      ];
      const backdrops = samplePoints.map((point) =>
        sampleCutAtmosphereHexAtPoint({
          frame: params.frame,
          baseBgColor,
          gradient,
          opacity,
          point,
        }),
      );
      const currentInk = el.textFill ?? el.fill ?? "#1f1a16";
      const picked = pickReadableInkForBackdrops(currentInk, backdrops, 4.5);
      minContrastRatio = Math.min(minContrastRatio, picked.minContrast);
      if (!picked.changed) return el;
      adjustedElementCount += 1;
      const haloStroke = picked.hex === "#f8fafc" ? "#0f172a" : undefined;
      return {
        ...el,
        fill: picked.hex,
        textFill: picked.hex,
        ...(haloStroke ? { stroke: haloStroke, strokeWidth: 3 } : {}),
      };
    }

    return el;
  });

  const normalizedMin = minContrastRatio === 21 ? 15.8 : minContrastRatio;
  return {
    elements: nextElements,
    report: {
      presetId: params.presetId,
      minContrastRatio: normalizedMin,
      wcagAaPassed: normalizedMin >= 4.5,
      adjustedElementCount,
      centerBackdropHex,
    },
  };
}

/**
 * 컷에 대한 실효 명도비 리포트를 읽기 전용으로 평가한다(720px 프리뷰 배지 표시용).
 */
export function evaluateCutAtmosphereContrast(params: {
  readonly frame: ViewportSafeRect;
  readonly presetId: CutLightingAtmospherePresetId;
  readonly elements: readonly DialogueElementLike[];
  readonly frameElementId: string;
}): CutLightingContrastReport {
  const preset = getLightingAtmospherePreset(params.presetId);
  const baseBgColor = preset?.baseBgColor ?? "#ffffff";
  const gradient = preset?.gradient;
  const opacity = preset?.opacity ?? 0;

  const centerBackdropHex = sampleCutAtmosphereHexAtPoint({
    frame: params.frame,
    baseBgColor,
    gradient,
    opacity,
    point: {
      x: params.frame.x + params.frame.width * 0.5,
      y: params.frame.y + params.frame.height * 0.5,
    },
  });

  let minContrastRatio = 21;
  for (const el of params.elements) {
    if (el.frameId !== params.frameElementId) continue;
    if (el.type === "bubble") {
      const ratio = computeWcagContrastRatio(
        el.textFill ?? "#1f1a16",
        el.fill ?? "#ffffff",
      );
      minContrastRatio = Math.min(minContrastRatio, ratio);
    } else if (el.type === "text" && !isSfxTextElement(el)) {
      const ex = el.x ?? params.frame.x + 28;
      const ey = el.y ?? params.frame.y + 32;
      const ew = el.width ?? 300;
      const eh = el.height ?? 72;
      const bg = sampleCutAtmosphereHexAtPoint({
        frame: params.frame,
        baseBgColor,
        gradient,
        opacity,
        point: { x: ex + ew * 0.5, y: ey + eh * 0.5 },
      });
      const ratio = computeWcagContrastRatio(el.textFill ?? el.fill ?? "#1f1a16", bg);
      minContrastRatio = Math.min(minContrastRatio, ratio);
    }
  }

  const resolved = minContrastRatio === 21 ? 15.8 : minContrastRatio;
  return {
    presetId: params.presetId,
    minContrastRatio: resolved,
    wcagAaPassed: resolved >= 4.5,
    adjustedElementCount: 0,
    centerBackdropHex,
  };
}

/**
 * 스토리 에디터 페이지 내 각 컷 프레임에 조명 분위기 그라데이션·비네팅 레이어를 배치하고
 * 모든 대사·내레이션·연출선의 명도비를 WCAG AA(`>= 4.5:1`) 이상으로 자동 보정한다.
 */
export function autoApplyLightingAtmosphereInPages(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
  } = {},
): AutoApplyLightingPagesResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  let injectedCount = 0;
  let updatedCount = 0;
  let contrastAdjustedCount = 0;
  let lockedSkipped = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    if (frames.length === 0) return page;

    const frameElementById = new Map<string, DialogueElementLike>();
    for (const el of page.elements) {
      if (el.type === "frame") frameElementById.set(el.id, el);
    }

    const existingAtmoByRank = new Map<number, DialogueElementLike>();
    page.elements.forEach((el) => {
      if (!isLightingAtmosphereElement(el)) return;
      const rank = inferredFrameRank(el, frames);
      if (!existingAtmoByRank.has(rank)) existingAtmoByRank.set(rank, el);
    });

    let workingElements = [...page.elements];
    const handledAtmoIds = new Set<string>();
    const newAtmoByFrameId = new Map<string, DialogueElementLike>();
    let pageChanged = false;

    frames.forEach((frame, rank) => {
      const frameMeta = frameElementById.get(frame.id);
      const existing = existingAtmoByRank.get(rank);
      if (
        (frameMeta && isEffectivelyLocked(frameMeta, groups)) ||
        (existing && isEffectivelyLocked(existing, groups))
      ) {
        lockedSkipped += 1;
        return;
      }

      const childDialogues = workingElements.filter(
        (el) =>
          (el.type === "bubble" || el.type === "text") &&
          inferredFrameRank(el, frames) === rank,
      );
      const primaryBubble = childDialogues.find((d) => d.type === "bubble");
      const dialogueKind =
        primaryBubble?.variant === "shout"
          ? "shout"
          : primaryBubble?.variant === "thought"
            ? "thought"
            : "speech";

      const rec = recommendCutLightingAtmosphere({
        directionNote: frameMeta?.name ?? "",
        dialogueKind,
        dialogueText: childDialogues.map((d) => d.text ?? "").join(" "),
      });
      const effectivePreset: CutLightingAtmospherePresetId =
        existing?.atmospherePresetId && isValidLightingPresetId(existing.atmospherePresetId)
          ? existing.atmospherePresetId
          : rec.presetId === "none"
            ? "daylight-neutral"
            : rec.presetId;

      const frameRect: ViewportSafeRect = {
        x: frame.x,
        y: frame.y,
        width: frame.width || canvasWidth - 96,
        height: frame.height || 520,
      };

      const built = buildKonvaLightingAtmosphereElement({
        elementId: existing?.id ?? `${page.id}-atmo-${rank + 1}`,
        frameElementId: frame.id,
        frame: frameRect,
        presetId: effectivePreset,
      });

      if (built.atmosphereElement) {
        if (existing) {
          handledAtmoIds.add(existing.id);
          updatedCount += 1;
        } else {
          injectedCount += 1;
        }
        newAtmoByFrameId.set(
          frame.id,
          existing ? { ...existing, ...built.atmosphereElement } : built.atmosphereElement,
        );
      }

      // frameId 미지정 공간 소속 자식도 명도비 보정 대상에 포함되도록 frameId 보강 사본 평가
      const normalizedForFrame = workingElements.map((el) => {
        if (
          el.id !== frame.id &&
          !el.frameId &&
          inferredFrameRank(el, frames) === rank &&
          (el.type === "bubble" || el.type === "text" || isKineticLinesElement(el))
        ) {
          return { ...el, frameId: frame.id };
        }
        return el;
      });

      const contrastApplied = enforceCutAtmosphereContrastOnElements({
        frame: frameRect,
        presetId: effectivePreset,
        elements: normalizedForFrame,
        frameElementId: frame.id,
      });
      workingElements = contrastApplied.elements;
      contrastAdjustedCount += contrastApplied.report.adjustedElementCount;
      pageChanged = true;
    });

    if (!pageChanged) return page;
    anyPageChanged = true;

    const orderedElements: DialogueElementLike[] = [];
    for (const el of workingElements) {
      if (handledAtmoIds.has(el.id)) continue;
      orderedElements.push(el);
      if (el.type === "frame") {
        const atmo = newAtmoByFrameId.get(el.id);
        if (atmo) {
          orderedElements.push(atmo);
          newAtmoByFrameId.delete(el.id);
        }
      }
    }
    for (const leftover of newAtmoByFrameId.values()) {
      orderedElements.push(leftover);
    }

    return { ...page, elements: orderedElements };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    injectedCount,
    updatedCount,
    contrastAdjustedCount,
    lockedSkipped,
  };
}
