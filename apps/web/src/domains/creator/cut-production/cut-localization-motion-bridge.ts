import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";
import type { CutProductionLayer, CutProductionLayerRole } from "./cut-production-types";

export type CutTargetLocale = "en" | "ja" | "zh" | "es";
export type CutParallaxCameraPreset = "push-in" | "pan-reveal" | "dramatic-tilt" | "float-idle";

export const CUT_TARGET_LOCALE_LABELS: Readonly<Record<CutTargetLocale, string>> = Object.freeze({
  en: "영어",
  ja: "일본어",
  zh: "중국어",
  es: "스페인어",
});

const LOCALE_WIDTH_MULTIPLIERS: Readonly<Record<CutTargetLocale, number>> = Object.freeze({
  en: 1.28,
  ja: 0.92,
  zh: 0.78,
  es: 1.34,
});

export const CUT_PARALLAX_PRESET_LABELS: Readonly<Record<CutParallaxCameraPreset, string>> = Object.freeze({
  "push-in": "천천히 당기기",
  "pan-reveal": "가로 훑어보기",
  "dramatic-tilt": "기울기 강조",
  "float-idle": "잔잔한 호흡",
});

export interface CutEraseBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number; }
export interface CutBalloonLocalizationItem {
  readonly elementId: string;
  readonly elementType: "bubble" | "text";
  readonly sourceText: string;
  readonly targetLocale: CutTargetLocale;
  readonly widthMultiplier: number;
  readonly sourceFontSize: number;
  readonly recommendedFontSize: number;
  readonly estimatedOverflowRatio: number;
  readonly willOverflow: boolean;
  readonly eraseBox: CutEraseBox;
  readonly recommendedFixKo: string;
}
export interface CutBalloonLocalizationPlan {
  readonly targetLocale: CutTargetLocale;
  readonly frameId: string | null;
  readonly totalTargetCount: number;
  readonly overflowRiskCount: number;
  readonly items: readonly CutBalloonLocalizationItem[];
  readonly summaryKo: string;
}
export interface CutParallaxKeyframe { readonly t: number; readonly offsetX: number; readonly offsetY: number; readonly scale: number; readonly rotationDeg: number; }
export interface CutParallaxLayerTrack {
  readonly layerId: string;
  readonly layerName: string;
  readonly role: CutProductionLayerRole;
  readonly depth: number;
  readonly keyframes: readonly CutParallaxKeyframe[];
}
export interface CutParallaxMotionRig {
  readonly width: number;
  readonly height: number;
  readonly cameraPreset: CutParallaxCameraPreset;
  readonly cameraLabelKo: string;
  readonly durationSec: number;
  readonly tracks: readonly CutParallaxLayerTrack[];
  readonly reducedMotionFallback: { readonly mode: "static-keyframe"; readonly frameT: 0; readonly transform: "none"; readonly descriptionKo: string };
}
export interface EpisodePacingAnalysis {
  readonly frameCount: number;
  readonly pacingScore: number;
  readonly cliffhangerScore: number;
  readonly avgGutterPx: number;
  readonly gutterVariance: number;
  readonly silenceRatio: number;
  readonly dialogueFatigueFrameIds: readonly string[];
  readonly summaryKo: string;
  readonly recommendationsKo: readonly string[];
}

const MIN_SAFE_FONT_PX = 11;
const CLIFFHANGER_CUE_RE = /(누구|설마|진실|비밀|멈춰|기다려|지금|다시|돌아|배신|거짓|\?!|\?|!|…|\.{3})/u;
const roundTo = (v: number, d: number): number => { const f = 10 ** d; return Math.round(v * f) / f; };
const clamp = (v: number, min: number, max: number): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min);

function elementCenterInsideFrame(el: BubbleEl | TextEl, frame: FrameEl): boolean {
  const h = el.type === "bubble" ? el.height : (el.fontSize ?? 20) * (el.lineHeight ?? 1.2);
  const cx = el.x + el.width * 0.5;
  const cy = el.y + h * 0.5;
  return cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height;
}

function measureTextEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    if (ch === "\n") continue;
    const code = ch.codePointAt(0) ?? 0;
    em += code >= 0x1100 ? 1 : /[.,!?;:'"\s]/u.test(ch) ? 0.45 : 0.6;
  }
  return em;
}

/** 다국어 번역 폭 배수로 말풍선·대사의 넘침 위험, 안전 폰트 크기, 원문 지움 영역을 산출한다. */
export function planCutBalloonLocalization(
  elements: readonly El[],
  options: { readonly targetLocale: CutTargetLocale; readonly frameId?: string | null },
): CutBalloonLocalizationPlan {
  const frameId = options.frameId ?? null;
  const frame = frameId ? elements.find((el): el is FrameEl => el.type === "frame" && el.id === frameId) : undefined;
  const widthMultiplier = LOCALE_WIDTH_MULTIPLIERS[options.targetLocale];
  const localeLabel = CUT_TARGET_LOCALE_LABELS[options.targetLocale];
  const items: CutBalloonLocalizationItem[] = [];

  for (const el of elements) {
    if (el.hidden || (el.type !== "bubble" && el.type !== "text")) continue;
    if (frame && (el.type === "bubble" ? !elementCenterInsideFrame(el, frame) : el.frameClipId !== frame.id && !elementCenterInsideFrame(el, frame))) continue;
    const sourceFontSize = Math.max(MIN_SAFE_FONT_PX, Math.round(el.fontSize ?? (el.type === "bubble" ? 24 : 20)));
    const lineHeight = el.lineHeight ?? 1.2;
    const lines = el.text.split("\n");
    const totalEm = measureTextEm(el.text) * widthMultiplier;
    const maxLineEm = Math.max(0, ...lines.map((line) => measureTextEm(line) * widthMultiplier));

    let overflowRatio: number;
    let eraseBox: CutEraseBox;
    if (el.type === "bubble") {
      const usableW = Math.max(24, el.width * 0.76);
      const usableH = Math.max(24, el.height * 0.72);
      const estLines = Math.max(lines.length, Math.ceil(totalEm / Math.max(1, usableW / sourceFontSize)));
      overflowRatio = roundTo((estLines * sourceFontSize * lineHeight) / usableH, 3);
      eraseBox = { x: Math.round(el.x + el.width * 0.12), y: Math.round(el.y + el.height * 0.14), w: Math.max(1, Math.round(el.width * 0.76)), h: Math.max(1, Math.round(el.height * 0.72)) };
    } else {
      overflowRatio = roundTo((maxLineEm * sourceFontSize) / Math.max(24, el.width), 3);
      eraseBox = { x: Math.round(el.x), y: Math.round(el.y), w: Math.max(1, Math.round(el.width)), h: Math.max(1, Math.round(Math.max(1, lines.length) * sourceFontSize * lineHeight)) };
    }

    const willOverflow = overflowRatio > 1;
    const recommendedFontSize = willOverflow ? Math.max(MIN_SAFE_FONT_PX, Math.floor(sourceFontSize / Math.sqrt(overflowRatio))) : sourceFontSize;
    const recommendedFixKo = willOverflow
      ? recommendedFontSize <= MIN_SAFE_FONT_PX
        ? "문장을 줄이거나 말풍선 폭을 넓혀 주세요."
        : `${localeLabel} 번역 폭 기준 넘침 우려 — 글자 크기를 ${recommendedFontSize}px로 낮춰 배치`
      : "현재 크기 안에서 안정적으로 들어갑니다.";

    items.push({ elementId: el.id, elementType: el.type, sourceText: el.text, targetLocale: options.targetLocale, widthMultiplier, sourceFontSize, recommendedFontSize, estimatedOverflowRatio: overflowRatio, willOverflow, eraseBox, recommendedFixKo });
  }

  const overflowRiskCount = items.filter((item) => item.willOverflow).length;
  const summaryKo = items.length === 0
    ? "현지화 대상 말풍선·대사가 없어요."
    : overflowRiskCount > 0
      ? `${localeLabel} 기준 ${items.length}개 중 ${overflowRiskCount}개에서 넘침 위험이 있어요.`
      : `${localeLabel} 기준 ${items.length}개 모두 현재 크기에 맞아요.`;
  return { targetLocale: options.targetLocale, frameId, totalTargetCount: items.length, overflowRiskCount, items, summaryKo };
}

/** 현지화 계획을 요소 배열에 비변이로 반영한다(모든 ID 유지, 위험 항목 안전 축소). */
export function applyBalloonLocalizationPlan(elements: readonly El[], plan: CutBalloonLocalizationPlan): El[] {
  const byId = new Map<string, CutBalloonLocalizationItem>();
  for (const item of plan.items) {
    if (item.willOverflow) byId.set(item.elementId, item);
  }
  return elements.map((el) => {
    const patch = byId.get(el.id);
    if (!patch) return el;
    const safeFont = Math.max(MIN_SAFE_FONT_PX, patch.recommendedFontSize);
    if (el.type === "bubble") return { ...el, fontSize: safeFont, autoShrinkText: true, autoShrinkMinFontSize: MIN_SAFE_FONT_PX };
    if (el.type === "text") return { ...el, fontSize: safeFont };
    return el;
  });
}

function resolveParallaxDepth(layer: CutProductionLayer): number {
  if (layer.role === "foreground-fx") return 0.45;
  if (layer.role === "background") return layer.id.includes("crowd") || layer.name.includes("군중") ? -0.25 : -0.6;
  return 0;
}

function buildKeyframes(preset: CutParallaxCameraPreset, depth: number, width: number, height: number): readonly CutParallaxKeyframe[] {
  const gain = 1 + depth * 0.6;
  const shiftX = width * 0.03 * (1 - depth * 0.6);
  const shiftY = height * 0.02 * gain;
  if (preset === "push-in") {
    return [
      { t: 0, offsetX: 0, offsetY: 0, scale: 1, rotationDeg: 0 },
      { t: 0.5, offsetX: 0, offsetY: roundTo(-shiftY * 0.45, 2), scale: roundTo(1 + 0.04 * gain, 4), rotationDeg: 0 },
      { t: 1, offsetX: 0, offsetY: roundTo(-shiftY * 0.9, 2), scale: roundTo(1 + 0.08 * gain, 4), rotationDeg: 0 },
    ];
  }
  if (preset === "pan-reveal") {
    return [
      { t: 0, offsetX: roundTo(-shiftX, 2), offsetY: 0, scale: 1.04, rotationDeg: 0 },
      { t: 0.5, offsetX: 0, offsetY: 0, scale: 1.04, rotationDeg: 0 },
      { t: 1, offsetX: roundTo(shiftX, 2), offsetY: 0, scale: 1.04, rotationDeg: 0 },
    ];
  }
  if (preset === "dramatic-tilt") {
    const rot = roundTo(2.1 * gain, 2);
    return [
      { t: 0, offsetX: roundTo(-shiftX * 0.35, 2), offsetY: 0, scale: 1.06, rotationDeg: -rot },
      { t: 0.5, offsetX: 0, offsetY: roundTo(-shiftY * 0.3, 2), scale: 1.08, rotationDeg: 0 },
      { t: 1, offsetX: roundTo(shiftX * 0.35, 2), offsetY: 0, scale: 1.06, rotationDeg: rot },
    ];
  }
  return [
    { t: 0, offsetX: 0, offsetY: 0, scale: 1, rotationDeg: 0 },
    { t: 0.5, offsetX: 0, offsetY: roundTo(-shiftY * 0.55, 2), scale: roundTo(1 + 0.014 * gain, 4), rotationDeg: 0 },
    { t: 1, offsetX: 0, offsetY: 0, scale: 1, rotationDeg: 0 },
  ];
}

/** 분리된 컷 레이어별 심도와 키프레임을 포함한 2.5D 패럴랙스 모션 명세를 생성한다. */
export function buildCutParallaxMotionRig(input: {
  readonly width: number;
  readonly height: number;
  readonly layers: readonly CutProductionLayer[];
  readonly cameraPreset: CutParallaxCameraPreset;
  readonly durationSec?: number;
}): CutParallaxMotionRig {
  const durationSec = roundTo(clamp(input.durationSec ?? 3.2, 0.5, 30), 2);
  const tracks: CutParallaxLayerTrack[] = input.layers.map((layer) => {
    const depth = resolveParallaxDepth(layer);
    return { layerId: layer.id, layerName: layer.name, role: layer.role, depth, keyframes: buildKeyframes(input.cameraPreset, depth, input.width, input.height) };
  });
  return {
    width: input.width,
    height: input.height,
    cameraPreset: input.cameraPreset,
    cameraLabelKo: CUT_PARALLAX_PRESET_LABELS[input.cameraPreset],
    durationSec,
    tracks,
    reducedMotionFallback: { mode: "static-keyframe", frameT: 0, transform: "none", descriptionKo: "움직임 줄이기 설정에서는 첫 정지 장면만 고정 표시해요." },
  };
}

/** 세로 스크롤 컷 간격, 대사 피로, 침묵 여백, 마지막 컷 클리프행어 훅 점수를 계산한다. */
export function analyzeEpisodePacingAndCliffhanger(elements: readonly El[]): EpisodePacingAnalysis {
  const frames = elements.filter((el): el is FrameEl => el.type === "frame" && !el.hidden).sort((a, b) => a.y - b.y || a.x - b.x);
  if (frames.length === 0) {
    return { frameCount: 0, pacingScore: 0, cliffhangerScore: 0, avgGutterPx: 0, gutterVariance: 0, silenceRatio: 0, dialogueFatigueFrameIds: [], summaryKo: "분석할 컷이 없어요.", recommendationsKo: ["먼저 세로 스크롤 컷을 배치해 주세요."] };
  }

  const gutters: number[] = [];
  for (let i = 1; i < frames.length; i += 1) gutters.push(Math.max(0, frames[i]!.y - (frames[i - 1]!.y + frames[i - 1]!.height)));
  const avgGutterPx = gutters.length > 0 ? gutters.reduce((sum, g) => sum + g, 0) / gutters.length : 0;
  const gutterVariance = gutters.length > 0 ? gutters.reduce((sum, g) => sum + (g - avgGutterPx) ** 2, 0) / gutters.length : 0;
  const gutterStdDev = Math.sqrt(gutterVariance);

  const fatigueIds: string[] = [];
  let silentCount = 0;
  const perFrameStats = frames.map((frame) => {
    let bubbleCount = 0;
    let charCount = 0;
    const texts: string[] = [];
    for (const el of elements) {
      if (el.hidden || (el.type !== "bubble" && el.type !== "text") || !elementCenterInsideFrame(el, frame)) continue;
      bubbleCount += 1;
      const trimmed = el.text.trim();
      charCount += trimmed.length;
      if (trimmed) texts.push(trimmed);
    }
    if (charCount === 0) silentCount += 1;
    if (bubbleCount >= 4 || charCount >= 70) fatigueIds.push(frame.id);
    return { frame, charCount, text: texts.join(" ") };
  });

  const silenceRatio = roundTo(silentCount / frames.length, 3);
  let pacing = 70 + (gutters.length > 0 ? Math.min(18, Math.round(gutterStdDev / 3)) : 0);
  if (silenceRatio >= 0.15 && silenceRatio <= 0.55) pacing += 12;
  else if (silenceRatio > 0) pacing += 6;
  pacing -= Math.min(35, fatigueIds.length * 10);
  if (gutters.length > 0 && avgGutterPx < 24) pacing -= 10;
  const pacingScore = Math.round(clamp(pacing, 0, 100));

  const avgHeight = frames.reduce((sum, frame) => sum + frame.height, 0) / frames.length;
  const lastStat = perFrameStats[perFrameStats.length - 1]!;
  const lastGutter = gutters.length > 0 ? gutters[gutters.length - 1]! : 0;
  let hook = 38;
  if (lastStat.frame.height >= avgHeight * 1.15) hook += 18;
  else if (lastStat.frame.height >= 420) hook += 10;
  if (lastGutter >= Math.max(80, avgGutterPx * 1.25)) hook += 16;
  if (CLIFFHANGER_CUE_RE.test(lastStat.text)) hook += 22;
  if (lastStat.charCount > 0 && lastStat.charCount <= 28) hook += 12;
  else if (lastStat.charCount === 0) hook += 10;
  else if (lastStat.charCount > 60) hook -= 14;
  const cliffhangerScore = Math.round(clamp(hook, 0, 100));

  const recommendationsKo: string[] = [];
  if (fatigueIds.length > 0) recommendationsKo.push(`대사 밀도가 높은 ${fatigueIds.length}개 컷의 말풍선을 나누거나 문장을 다듬어 보세요.`);
  if (silenceRatio === 0 && frames.length >= 3) recommendationsKo.push("장면 전환 전에 대사 없는 여백 컷을 넣어 호흡을 고르세요.");
  if (gutters.length > 0 && gutterStdDev < 12) recommendationsKo.push("긴장 구간과 휴지 구간의 컷 간격에 차이를 두면 리듬이 살아나요.");
  if (cliffhangerScore < 60) recommendationsKo.push("마지막 컷 앞 여백을 넓히고 짧은 의문·반전 대사로 다음 화 궁금증을 남겨 보세요.");
  if (recommendationsKo.length === 0) recommendationsKo.push("현재 컷 리듬과 마지막 훅 구성이 균형 잡혀 있어요.");

  return {
    frameCount: frames.length,
    pacingScore,
    cliffhangerScore,
    avgGutterPx: roundTo(avgGutterPx, 1),
    gutterVariance: roundTo(gutterVariance, 1),
    silenceRatio,
    dialogueFatigueFrameIds: fatigueIds,
    summaryKo: `총 ${frames.length}컷 · 호흡 ${pacingScore}점 · 다음 화 훅 ${cliffhangerScore}점`,
    recommendationsKo,
  };
}
