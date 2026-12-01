/**
 * OKLCH→선형 RGB 색역 매핑(이분법 채도 축소로 색상 왜곡 차단),
 * 4종 OKLCH 무드 리컬러 팔레트(`낮 · 노을 · 밤 · 흑백`),
 * 4종 Canva·미리캔버스급 웹툰 공지·홍보 즉시 실행 템플릿 생성기.
 */

import { MAGIC_RESIZE_FORMATS, type MagicResizeFormatId } from "./magic-resize-reflow";
import {
  NODE_FLAG_ACTIVE,
  SCENE_NODE_CODE_TO_KIND,
  SoaSceneGraph,
  clampFinite,
  type BalloonShapeKind,
  type SceneNodeKindName,
} from "./soa-scene-graph-and-hit-test";

export interface LinearRgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export type MoodPaletteId = "daylight" | "sunset" | "midnight" | "noir-mono";

export interface OklchTone {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export interface MoodPalettePreset {
  readonly id: MoodPaletteId;
  readonly labelKo: string;
  readonly descriptionKo: string;
  readonly canvas: OklchTone;
  readonly panel: OklchTone;
  readonly artwork: OklchTone;
  readonly balloon: OklchTone;
  readonly sfx: OklchTone;
  readonly sticker: OklchTone;
  readonly caption: OklchTone;
}

export type WebtoonPromoTemplateId =
  | "serial-notice"
  | "hiatus-notice"
  | "launch-thumbnail"
  | "insta-teaser";

export interface WebtoonPromoTemplateSpec {
  readonly id: WebtoonPromoTemplateId;
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly defaultFormat: MagicResizeFormatId;
  readonly defaultMood: MoodPaletteId;
  readonly headlineKo: string;
  readonly primaryDialogueKo: string;
  readonly secondaryDialogueKo: string;
  readonly sfxKo: string;
  readonly balloonShape: BalloonShapeKind;
}

export interface InstantiatedTemplateScene {
  readonly template: WebtoonPromoTemplateSpec;
  readonly formatId: MagicResizeFormatId;
  readonly moodId: MoodPaletteId;
  readonly graph: SoaSceneGraph;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly heroNodeIndex: number;
  readonly primaryBalloonIndex: number;
  readonly secondaryBalloonIndex: number;
}

function evalOklabLinearChannel(l: number, c: number, cosH: number, sinH: number, out: Float32Array, offset: number): boolean {
  const a = c * cosH;
  const b = c * sinH;
  const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = l - 0.0894841775 * a - 1.2914855480 * b;

  const lCubed = lPrime * lPrime * lPrime;
  const mCubed = mPrime * mPrime * mPrime;
  const sCubed = sPrime * sPrime * sPrime;

  const r = 4.0767416621 * lCubed - 3.3077115913 * mCubed + 0.2309699292 * sCubed;
  const g = -1.2684380046 * lCubed + 2.6097574011 * mCubed - 0.3413193965 * sCubed;
  const bLin = -0.0041960863 * lCubed - 0.7034186147 * mCubed + 1.7076147010 * sCubed;

  out[offset] = r;
  out[offset + 1] = g;
  out[offset + 2] = bLin;
  return r >= 0 && r <= 1 && g >= 0 && g <= 1 && bLin >= 0 && bLin <= 1;
}

/**
 * 제로-할당(Zero-Alloc) OKLCH→선형 sRGB 변환 및 이분법 채도 색역 매핑.
 * 고채도 입력이 sRGB 색역을 벗어날 때 단순 채널 클리핑 대신 동일 명도·색상각에서 채도 `C`를
 * 이분 탐색으로 축소해 색상 왜곡(hue shift)을 차단한 뒤 `out[offset..offset+2]`에 기록한다.
 */
export function oklchToLinearRgbInto(
  l: number,
  c: number,
  hDeg: number,
  out: Float32Array,
  offset: number,
): void {
  const safeL = clampFinite(l, 0, 1, 0.5);
  const safeC = clampFinite(c, 0, 0.4, 0);
  const safeH = clampFinite(hDeg, -3600, 3600, 0);
  const hRad = (safeH * Math.PI) / 180;
  const cosH = Math.cos(hRad);
  const sinH = Math.sin(hRad);

  if (safeL <= 0) {
    out[offset] = 0;
    out[offset + 1] = 0;
    out[offset + 2] = 0;
    return;
  }
  if (safeL >= 1) {
    out[offset] = 1;
    out[offset + 1] = 1;
    out[offset + 2] = 1;
    return;
  }

  if (!evalOklabLinearChannel(safeL, safeC, cosH, sinH, out, offset) && safeC > 0) {
    let lo = 0;
    let hi = safeC;
    for (let iter = 0; iter < 14; iter += 1) {
      const mid = (lo + hi) * 0.5;
      if (evalOklabLinearChannel(safeL, mid, cosH, sinH, out, offset)) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    evalOklabLinearChannel(safeL, lo, cosH, sinH, out, offset);
  }

  out[offset] = clampFinite(out[offset] ?? 0, 0, 1, 0);
  out[offset + 1] = clampFinite(out[offset + 1] ?? 0, 0, 1, 0);
  out[offset + 2] = clampFinite(out[offset + 2] ?? 0, 0, 1, 0);
}

const SINGLE_RGB_SCRATCH = new Float32Array(3);

/**
 * OKLCH(L ∈ [0,1], C ∈ [0,0.4], H ∈ [0,360)) 색상을 색역 매핑된 선형 sRGB([0,1]^3)로 변환한다.
 */
export function oklchToLinearRgb(l: number, c: number, hDeg: number): LinearRgbColor {
  oklchToLinearRgbInto(l, c, hDeg, SINGLE_RGB_SCRATCH, 0);
  return {
    r: SINGLE_RGB_SCRATCH[0] ?? 0,
    g: SINGLE_RGB_SCRATCH[1] ?? 0,
    b: SINGLE_RGB_SCRATCH[2] ?? 0,
  };
}

/** UI 프리뷰 전용 순수 OKLCH CSS 문자열 포맷터(원시 색상 표기 미사용). */
export function formatOklchCss(l: number, c: number, hDeg: number, alpha?: number): string {
  const safeL = clampFinite(l, 0, 1, 0.5).toFixed(3);
  const safeC = clampFinite(c, 0, 0.4, 0).toFixed(3);
  const safeH = (((clampFinite(hDeg, -3600, 3600, 0) % 360) + 360) % 360).toFixed(1);
  if (alpha !== undefined && Number.isFinite(alpha) && alpha < 0.999) {
    return `oklch(${safeL} ${safeC} ${safeH} / ${clampFinite(alpha, 0, 1, 1).toFixed(2)})`;
  }
  return `oklch(${safeL} ${safeC} ${safeH})`;
}

/** 4종 OKLCH 무드 리컬러 팔레트(지각 명도 대비 유지). */
export const MOOD_PALETTE_PRESETS: Readonly<Record<MoodPaletteId, MoodPalettePreset>> = Object.freeze({
  daylight: {
    id: "daylight",
    labelKo: "낮",
    descriptionKo: "맑은 한지 배경과 선명한 주홍·청록 포인트",
    canvas: { l: 0.965, c: 0.012, h: 85 },
    panel: { l: 0.935, c: 0.018, h: 82 },
    artwork: { l: 0.78, c: 0.095, h: 220 },
    balloon: { l: 0.99, c: 0.004, h: 85 },
    sfx: { l: 0.62, c: 0.20, h: 36 },
    sticker: { l: 0.56, c: 0.16, h: 155 },
    caption: { l: 0.24, c: 0.02, h: 70 },
  },
  sunset: {
    id: "sunset",
    labelKo: "노을",
    descriptionKo: "따뜻한 테라코타·황혼 빛과 부드러운 장미 강조",
    canvas: { l: 0.915, c: 0.042, h: 58 },
    panel: { l: 0.845, c: 0.068, h: 48 },
    artwork: { l: 0.66, c: 0.155, h: 34 },
    balloon: { l: 0.975, c: 0.015, h: 72 },
    sfx: { l: 0.58, c: 0.22, h: 24 },
    sticker: { l: 0.72, c: 0.14, h: 78 },
    caption: { l: 0.25, c: 0.045, h: 30 },
  },
  midnight: {
    id: "midnight",
    labelKo: "밤",
    descriptionKo: "깊은 먹남색 배경과 달빛 라벤더·시안 강조",
    canvas: { l: 0.18, c: 0.028, h: 266 },
    panel: { l: 0.23, c: 0.036, h: 264 },
    artwork: { l: 0.34, c: 0.095, h: 252 },
    balloon: { l: 0.955, c: 0.014, h: 270 },
    sfx: { l: 0.76, c: 0.155, h: 218 },
    sticker: { l: 0.74, c: 0.145, h: 295 },
    caption: { l: 0.92, c: 0.016, h: 265 },
  },
  "noir-mono": {
    id: "noir-mono",
    labelKo: "흑백",
    descriptionKo: "채도 0 순수 만화 잉크·스크린톤 고대비",
    canvas: { l: 0.96, c: 0, h: 0 },
    panel: { l: 0.88, c: 0, h: 0 },
    artwork: { l: 0.42, c: 0, h: 0 },
    balloon: { l: 0.99, c: 0, h: 0 },
    sfx: { l: 0.22, c: 0, h: 0 },
    sticker: { l: 0.34, c: 0, h: 0 },
    caption: { l: 0.18, c: 0, h: 0 },
  },
});

export const MOOD_PALETTE_ORDER: readonly MoodPaletteId[] = Object.freeze([
  "daylight",
  "sunset",
  "midnight",
  "noir-mono",
]);

function toneForNodeKind(preset: MoodPalettePreset, kind: SceneNodeKindName): OklchTone {
  switch (kind) {
    case "panel":
      return preset.panel;
    case "artwork-frame":
      return preset.artwork;
    case "speech-balloon":
      return preset.balloon;
    case "sfx-decal":
      return preset.sfx;
    case "sticker":
      return preset.sticker;
    case "text-caption":
      return preset.caption;
    case "group":
    default:
      return preset.canvas;
  }
}

/** 씬 그래프 전체 노드의 색상을 OKLCH 공간에서 일괄 리컬러한다. */
export function applyMoodPaletteRecolor(
  graph: SoaSceneGraph,
  moodId: MoodPaletteId,
): { readonly moodId: MoodPaletteId; readonly updatedCount: number } {
  const preset = MOOD_PALETTE_PRESETS[moodId];
  let updatedCount = 0;
  const span = graph.allocatedSpan;
  for (let i = 0; i < span; i += 1) {
    if (((graph.flags[i] ?? 0) & NODE_FLAG_ACTIVE) === 0) continue;
    const kind = SCENE_NODE_CODE_TO_KIND[graph.kind[i] ?? 0] ?? "panel";
    const tone = toneForNodeKind(preset, kind);
    graph.colorL[i] = tone.l;
    graph.colorC[i] = tone.c;
    graph.colorH[i] = tone.h;
    graph.revision[i] = ((graph.revision[i] ?? 0) + 1) >>> 0;
    updatedCount += 1;
  }
  return { moodId, updatedCount };
}

/** 4종 웹툰 프로모션·공지 즉시 실행 템플릿. */
export const WEBTOON_PROMO_TEMPLATES: readonly WebtoonPromoTemplateSpec[] = Object.freeze([
  {
    id: "serial-notice",
    labelKo: "연재 공지 카드",
    summaryKo: "매주 화·금 밤 10시 정식 연재 안내 카드",
    defaultFormat: "insta-4x5",
    defaultMood: "daylight",
    headlineKo: "매주 화·금 밤 10시 신규 에피소드 공개",
    primaryDialogueKo: "이번 화부터 새 시즌이 시작돼요! 마지막 컷까지 놓치지 마세요.",
    secondaryDialogueKo: "관심 등록하고 공개 알림을 받아 보세요.",
    sfxKo: "두근!",
    balloonShape: "ellipse",
  },
  {
    id: "hiatus-notice",
    labelKo: "휴재 안내",
    summaryKo: "독자 배려형 휴재 일정 및 복귀 예고 카드",
    defaultFormat: "webtoon-vertical",
    defaultMood: "sunset",
    headlineKo: "작화 재정비로 한 주 쉬어 갑니다",
    primaryDialogueKo: "더 탄탄한 액션 컷으로 돌아오기 위해 이번 주만 잠시 숨 고를게요…",
    secondaryDialogueKo: "다음 주 금요일 밤 10시에 42화로 다시 만나요!",
    sfxKo: "잠시 쉼표",
    balloonShape: "rounded-rect",
  },
  {
    id: "launch-thumbnail",
    labelKo: "신작 썸네일",
    summaryKo: "첫눈에 시선을 잡는 고대비 론칭 키비주얼",
    defaultFormat: "shorts-9x16",
    defaultMood: "midnight",
    headlineKo: "별빛 아틀리에의 마지막 조율사",
    primaryDialogueKo: "지금 이 캔버스 위에서, 멈춰 있던 시간의 선이 다시 움직인다!",
    secondaryDialogueKo: "1~3화 무료 공개 중",
    sfxKo: "번쩍!!",
    balloonShape: "burst",
  },
  {
    id: "insta-teaser",
    labelKo: "인스타 4:5 티저",
    summaryKo: "SNS 피드 최적 4:5 명대사·컷 하이라이트",
    defaultFormat: "insta-4x5",
    defaultMood: "noir-mono",
    headlineKo: "EP.18 하이라이트 미리보기",
    primaryDialogueKo: "정말 괜찮겠어? 여기서 선을 넘으면 다시는 돌아갈 수 없어.",
    secondaryDialogueKo: "풀버전은 프로필 링크에서 바로 감상하세요.",
    sfxKo: "스윽—",
    balloonShape: "ellipse",
  },
]);

/** 템플릿 ID로 즉시 편집·렌더링 가능한 SoA 씬 그래프를 생성한다. */
export function instantiateWebtoonPromoTemplate(
  templateId: WebtoonPromoTemplateId,
  overrideFormat?: MagicResizeFormatId,
  overrideMood?: MoodPaletteId,
): InstantiatedTemplateScene {
  const fallbackTemplate = WEBTOON_PROMO_TEMPLATES[0] as WebtoonPromoTemplateSpec;
  const template = WEBTOON_PROMO_TEMPLATES.find((t) => t.id === templateId) ?? fallbackTemplate;
  const formatId = overrideFormat ?? template.defaultFormat;
  const moodId = overrideMood ?? template.defaultMood;
  const spec = MAGIC_RESIZE_FORMATS[formatId];
  const preset = MOOD_PALETTE_PRESETS[moodId];
  const graph = new SoaSceneGraph(256);

  const m = spec.safeMarginPx;
  const innerW = spec.width - m * 2;
  const innerH = spec.height - m - spec.bottomUiReservePx;

  graph.insertNode({
    id: "bg-panel",
    label: "배경 컷 프레임",
    kind: "panel",
    x: m,
    y: m,
    width: innerW,
    height: innerH,
    zOrder: 0,
    colorL: preset.panel.l,
    colorC: preset.panel.c,
    colorH: preset.panel.h,
    cornerRadius: 20,
    strokeWidth: 3,
    halftone: true,
  });

  const heroW = Math.min(innerW * 0.86, innerH * 0.44 * (4 / 3));
  const heroH = heroW * 0.75;
  const heroNodeIndex = graph.insertNode({
    id: "hero-artwork",
    label: "히어로 아트워크",
    kind: "artwork-frame",
    x: m + (innerW - heroW) * 0.5,
    y: m + innerH * 0.14,
    width: heroW,
    height: heroH,
    zOrder: 10,
    colorL: preset.artwork.l,
    colorC: preset.artwork.c,
    colorH: preset.artwork.h,
    cornerRadius: 14,
    strokeWidth: 3,
    protectAspect: true,
    shadow: true,
    selected: true,
  });

  const b1W = Math.min(innerW * 0.74, 460);
  const b1H = Math.min(innerH * 0.18, 200);
  const primaryBalloonIndex = graph.insertNode({
    id: "primary-balloon",
    label: "주 대사 말풍선",
    kind: "speech-balloon",
    x: m + innerW * 0.08,
    y: m + innerH * 0.14 + heroH + spec.gutterPx,
    width: b1W,
    height: b1H,
    zOrder: 20,
    colorL: preset.balloon.l,
    colorC: preset.balloon.c,
    colorH: preset.balloon.h,
    cornerRadius: 28,
    strokeWidth: 3,
    shadow: true,
    textContent: template.primaryDialogueKo,
    balloonShape: template.balloonShape,
    fontSizePx: 20,
  });

  const b2W = Math.min(innerW * 0.66, 400);
  const b2H = Math.min(innerH * 0.13, 140);
  const secondaryBalloonIndex = graph.insertNode({
    id: "secondary-balloon",
    label: "보조 안내 말풍선",
    kind: "speech-balloon",
    x: m + innerW - b2W - innerW * 0.06,
    y: Math.min(m + innerH - b2H - 12, m + innerH * 0.14 + heroH + spec.gutterPx + b1H + spec.gutterPx),
    width: b2W,
    height: b2H,
    zOrder: 22,
    colorL: preset.balloon.l,
    colorC: preset.balloon.c,
    colorH: preset.balloon.h,
    cornerRadius: 24,
    strokeWidth: 2.5,
    textContent: template.secondaryDialogueKo,
    balloonShape: "rounded-rect",
    fontSizePx: 16,
  });

  graph.insertNode({
    id: "sfx-decal",
    label: template.sfxKo,
    kind: "sfx-decal",
    x: m + innerW * 0.68,
    y: m + innerH * 0.08,
    width: Math.min(innerW * 0.26, 220),
    height: Math.min(innerH * 0.08, 96),
    rotationRad: -0.14,
    zOrder: 30,
    colorL: preset.sfx.l,
    colorC: preset.sfx.c,
    colorH: preset.sfx.h,
    cornerRadius: 12,
    strokeWidth: 2,
    textContent: template.sfxKo,
    fontSizePx: 26,
  });

  graph.insertNode({
    id: "headline-sticker",
    label: template.headlineKo,
    kind: "sticker",
    x: m + 20,
    y: m + 20,
    width: Math.min(innerW * 0.62, 520),
    height: Math.min(innerH * 0.07, 82),
    zOrder: 25,
    colorL: preset.sticker.l,
    colorC: preset.sticker.c,
    colorH: preset.sticker.h,
    cornerRadius: 12,
    strokeWidth: 0,
    textContent: template.headlineKo,
    fontSizePx: 18,
  });

  return {
    template,
    formatId,
    moodId,
    graph,
    canvasWidth: spec.width,
    canvasHeight: spec.height,
    heroNodeIndex,
    primaryBalloonIndex,
    secondaryBalloonIndex,
  };
}
