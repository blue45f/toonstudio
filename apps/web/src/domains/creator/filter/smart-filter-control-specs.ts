import { STUDIO_POSTERIZE_MAX_LEVELS } from "./filter-primitives";

import type { StudioAdjustmentEngineId, StudioAdjustmentEntry } from "./adjustment-stack";

export type SmartFilterParams = StudioAdjustmentEntry["params"];

export type NumericControlSpec = {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  fallback: number;
  suffix?: string;
  radians?: boolean;
};

/** 스핀·줌 흐림 중심(방사·줌 흐림의 중심점) — 이미지 너비·높이의 %. */
const BLUR_CENTER_CONTROLS: readonly NumericControlSpec[] = [
  { key: "centerX", label: "중심 X", min: 0, max: 100, step: 1, fallback: 50, suffix: "%" },
  { key: "centerY", label: "중심 Y", min: 0, max: 100, step: 1, fallback: 50, suffix: "%" },
];

export const NUMERIC_CONTROLS: Partial<Record<StudioAdjustmentEngineId, readonly NumericControlSpec[]>> = {
  blur: [
    { key: "radius", label: "반경", min: 0, max: 30, step: 1, fallback: 2, suffix: "px" },
  ],
  "gaussian-blur": [
    { key: "radius", label: "반경", min: 1, max: 40, step: 1, fallback: 8, suffix: "px" },
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 70, suffix: "%" },
  ],
  "motion-blur": [
    { key: "radius", label: "거리", min: 1, max: 40, step: 1, fallback: 18, suffix: "px" },
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 85, suffix: "%" },
    { key: "angle", label: "각도", min: 0, max: 360, step: 1, fallback: 0, suffix: "°" },
  ],
  "spin-blur": [
    { key: "radius", label: "회전 범위", min: 1, max: 40, step: 1, fallback: 18, suffix: "°" },
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 85, suffix: "%" },
    ...BLUR_CENTER_CONTROLS,
  ],
  "zoom-blur": [
    { key: "radius", label: "줌 범위", min: 1, max: 40, step: 1, fallback: 20, suffix: "%" },
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 85, suffix: "%" },
    ...BLUR_CENTER_CONTROLS,
  ],
  "lens-blur": [
    { key: "radius", label: "반경", min: 0.25, max: 18, step: 0.25, fallback: 4, suffix: "px" },
    { key: "sampleCount", label: "품질 샘플", min: 5, max: 64, step: 1, fallback: 21 },
    { key: "apertureBlades", label: "조리개 날", min: 3, max: 12, step: 1, fallback: 6 },
    { key: "apertureRotationRadians", label: "조리개 회전", min: -180, max: 180, step: 1, fallback: 0, suffix: "°", radians: true },
  ],
  "field-iris-blur": [
    { key: "focusCenterX", label: "초점 X", min: 0, max: 1, step: 0.01, fallback: 0.5 },
    { key: "focusCenterY", label: "초점 Y", min: 0, max: 1, step: 0.01, fallback: 0.5 },
    { key: "focusRadius", label: "초점 반경", min: 0, max: 1.414, step: 0.01, fallback: 0.16 },
    { key: "feather", label: "페더", min: 0.001, max: 1.414, step: 0.01, fallback: 0.24 },
    { key: "maximumBlurRadius", label: "최대 블러", min: 0.25, max: 18, step: 0.25, fallback: 7, suffix: "px" },
    { key: "sampleCount", label: "품질 샘플", min: 5, max: 64, step: 1, fallback: 21 },
    { key: "apertureBlades", label: "조리개 날", min: 3, max: 12, step: 1, fallback: 8 },
  ],
  "tilt-shift-blur": [
    { key: "axisRadians", label: "초점 축", min: -180, max: 180, step: 1, fallback: 0, suffix: "°", radians: true },
    { key: "focusWidth", label: "초점 폭", min: 0, max: 2.828, step: 0.01, fallback: 0.2 },
    { key: "feather", label: "페더", min: 0.001, max: 1.414, step: 0.01, fallback: 0.22 },
    { key: "maximumBlurRadius", label: "최대 블러", min: 0.25, max: 18, step: 0.25, fallback: 7, suffix: "px" },
    { key: "sampleCount", label: "품질 샘플", min: 5, max: 64, step: 1, fallback: 19 },
  ],
  "selective-gaussian-blur": [
    { key: "radius", label: "반경", min: 1, max: 10, step: 1, fallback: 3, suffix: "px" },
    { key: "spatialSigma", label: "퍼짐 넓이", min: 0.1, max: 20, step: 0.1, fallback: 2 },
    { key: "edgeThreshold", label: "경계 임계", min: 0, max: 255, step: 1, fallback: 20 },
    { key: "edgeSoftness", label: "경계 부드러움", min: 0, max: 2, step: 0.05, fallback: 0.35 },
  ],
  "tileable-blur": [
    { key: "radius", label: "랩 반경", min: 1, max: 20, step: 1, fallback: 5, suffix: "px" },
    { key: "sigma", label: "흐림 깊이", min: 0.1, max: 20, step: 0.1, fallback: 2.2 },
    { key: "strength", label: "혼합 강도", min: 0, max: 1, step: 0.02, fallback: 1 },
  ],
  "dust-scratches": [
    { key: "radius", label: "결함 탐색 반경", min: 1, max: 5, step: 1, fallback: 2, suffix: "px" },
    { key: "threshold", label: "결함 임계값", min: 0, max: 255, step: 1, fallback: 24 },
    { key: "strength", label: "복원 강도", min: 0, max: 1, step: 0.02, fallback: 1 },
  ],
  "difference-of-gaussians": [
    { key: "smallSigma", label: "가는 선 기준", min: 0.25, max: 6, step: 0.25, fallback: 0.8 },
    { key: "largeSigma", label: "굵은 선 기준", min: 0.35, max: 12, step: 0.05, fallback: 2 },
    { key: "threshold", label: "경계 임계값", min: 0, max: 64, step: 0.5, fallback: 1.5 },
    { key: "strength", label: "선 농도", min: 0, max: 32, step: 0.5, fallback: 12 },
  ],
  "color-to-alpha": [
    { key: "strength", label: "투명화 강도", min: 0, max: 100, step: 1, fallback: 85, suffix: "%" },
  ],
  "brightness-contrast": [
    { key: "brightness", label: "밝기", min: -0.8, max: 0.8, step: 0.05, fallback: 0 },
    { key: "contrast", label: "대비", min: -80, max: 80, step: 1, fallback: 0 },
  ],
  "shadow-highlight": [
    { key: "shadows", label: "섀도우", min: 0, max: 100, step: 1, fallback: 35, suffix: "%" },
    { key: "shadowsWidth", label: "섀도우 톤 범위", min: 0, max: 100, step: 1, fallback: 50, suffix: "%" },
    { key: "highlights", label: "하이라이트", min: 0, max: 100, step: 1, fallback: 20, suffix: "%" },
    { key: "highlightsWidth", label: "하이라이트 톤 범위", min: 0, max: 100, step: 1, fallback: 50, suffix: "%" },
    { key: "midtoneContrast", label: "미드톤 대비", min: -50, max: 50, step: 1, fallback: 0 },
  ],
  "hue-saturation": [
    { key: "hue", label: "색조", min: -180, max: 180, step: 5, fallback: 0, suffix: "°" },
    { key: "saturation", label: "채도", min: -1, max: 1, step: 0.05, fallback: 0 },
  ],
  levels: [
    { key: "black", label: "입력 검정", min: 0, max: 254, step: 1, fallback: 0 },
    { key: "white", label: "입력 흰색", min: 1, max: 255, step: 1, fallback: 255 },
    { key: "gamma", label: "감마", min: 0.1, max: 9.9, step: 0.1, fallback: 1 },
    { key: "outBlack", label: "출력 검정", min: 0, max: 255, step: 1, fallback: 0 },
    { key: "outWhite", label: "출력 흰색", min: 0, max: 255, step: 1, fallback: 255 },
  ],
  sharpen: [
    { key: "amount", label: "선명도", min: 0, max: 1, step: 0.05, fallback: 0.3 },
  ],
  "smart-sharpen": [
    { key: "amount", label: "세기", min: 0, max: 100, step: 1, fallback: 65, suffix: "%" },
    { key: "radius", label: "반경", min: 1, max: 10, step: 1, fallback: 2, suffix: "px" },
  ],
  "median-despeckle": [
    { key: "amount", label: "세기", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
    { key: "radius", label: "반경", min: 1, max: 5, step: 1, fallback: 1, suffix: "px" },
  ],
  noise: [
    { key: "amount", label: "양", min: 0, max: 100, step: 1, fallback: 15, suffix: "%" },
  ],
  pixelate: [
    { key: "size", label: "블록 크기", min: 1, max: 40, step: 1, fallback: 8, suffix: "px" },
  ],
  posterize: [
    { key: "levels", label: "계조 수", min: 2, max: STUDIO_POSTERIZE_MAX_LEVELS, step: 1, fallback: 5 },
  ],
  "ink-threshold": [
    { key: "level", label: "임계값", min: 0.01, max: 1, step: 0.01, fallback: 0.5 },
  ],
  "line-cleanup": [
    { key: "threshold", label: "이진화 임계", min: 0, max: 1, step: 0.02, fallback: 0.6 },
    { key: "strength", label: "선명도", min: 0, max: 1, step: 0.05, fallback: 0.5 },
  ],
  "screentone-removal": [
    { key: "radius", label: "탐색 반경", min: 1, max: 3, step: 1, fallback: 2, suffix: "px" },
    { key: "strength", label: "제거 강도", min: 0, max: 1, step: 0.02, fallback: 0.88 },
    { key: "inkLumaThreshold", label: "먹선 보호", min: 0, max: 160, step: 1, fallback: 72 },
  ],
  "jpeg-artifact-reduction": [
    { key: "deblockStrength", label: "블록 제거", min: 0, max: 1, step: 0.02, fallback: 0.72 },
    { key: "deringStrength", label: "링잉 제거", min: 0, max: 1, step: 0.02, fallback: 0.45 },
    { key: "boundaryThreshold", label: "블록 임계", min: 1, max: 64, step: 1, fallback: 6 },
    { key: "protectedEdgeThreshold", label: "경계 보호", min: 32, max: 224, step: 1, fallback: 88 },
    { key: "ringingThreshold", label: "링잉 임계", min: 1, max: 96, step: 1, fallback: 18 },
    { key: "inkLumaThreshold", label: "먹선 보호", min: 0, max: 160, step: 1, fallback: 64 },
  ],
  "edge-aware-denoise": [
    { key: "radius", label: "탐색 반경", min: 1, max: 3, step: 1, fallback: 1, suffix: "px" },
    { key: "strength", label: "노이즈 제거", min: 0, max: 1, step: 0.02, fallback: 0.78 },
    { key: "rangeThreshold", label: "색 경계 보호", min: 4, max: 192, step: 1, fallback: 72 },
  ],
  "color-halftone": [
    { key: "dotSize", label: "망점 크기", min: 2, max: 16, step: 1, fallback: 4, suffix: "px" },
    { key: "angle", label: "기준 각도", min: 0, max: 90, step: 1, fallback: 15, suffix: "°" },
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
  ],
  "chromatic-aberration": [
    { key: "offset", label: "채널 간격", min: 1, max: 12, step: 1, fallback: 4, suffix: "px" },
  ],
  "edge-detect": [
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
    { key: "detail", label: "선 두께", min: 1, max: 10, step: 1, fallback: 1 },
  ],
  emboss: [
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
    { key: "detail", label: "양각 깊이", min: 1, max: 10, step: 1, fallback: 1 },
  ],
  solarize: [
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
    { key: "detail", label: "반전 범위", min: 1, max: 10, step: 1, fallback: 3 },
  ],
  "oil-paint": [
    { key: "strength", label: "세기", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
    { key: "detail", label: "붓 반경", min: 1, max: 5, step: 1, fallback: 3, suffix: "px" },
  ],
  exposure: [
    { key: "exposure", label: "노출", min: -5, max: 5, step: 0.1, fallback: 0, suffix: "EV" },
    { key: "gamma", label: "감마", min: 0.1, max: 3, step: 0.05, fallback: 1 },
    { key: "offset", label: "오프셋", min: -1, max: 1, step: 0.01, fallback: 0 },
  ],
  "unsharp-mask": [
    { key: "amount", label: "양", min: 0, max: 3, step: 0.05, fallback: 0.8 },
    { key: "radius", label: "반경", min: 1, max: 5, step: 1, fallback: 2, suffix: "px" },
    { key: "threshold", label: "임계값", min: 0, max: 255, step: 1, fallback: 8 },
  ],
  morphology: [
    { key: "radius", label: "반경", min: 0, max: 4, step: 1, fallback: 1, suffix: "px" },
  ],
  offset: [
    { key: "x", label: "가로", min: -512, max: 512, step: 1, fallback: 12, suffix: "px" },
    { key: "y", label: "세로", min: -512, max: 512, step: 1, fallback: 12, suffix: "px" },
  ],
  "custom-convolution": [
    { key: "divisor", label: "나눗수", min: -64, max: 64, step: 0.1, fallback: 1 },
    { key: "bias", label: "바이어스", min: -255, max: 255, step: 1, fallback: 0 },
  ],
  clouds: [
    { key: "amount", label: "합성량", min: 0, max: 1, step: 0.01, fallback: 0.35 },
    { key: "scale", label: "크기", min: 8, max: 512, step: 1, fallback: 96, suffix: "px" },
  ],
  "surface-blur": [
    { key: "strength", label: "평활 강도", min: 0, max: 100, step: 1, fallback: 78, suffix: "%" },
    { key: "radius", label: "보존 반경", min: 1, max: 5, step: 1, fallback: 3, suffix: "px" },
  ],
  "crystal-mosaic": [
    { key: "size", label: "결정 크기", min: 1, max: 5, step: 1, fallback: 3, suffix: "px" },
    { key: "strength", label: "색면 강도", min: 0, max: 100, step: 1, fallback: 72, suffix: "%" },
  ],
  "pencil-sketch": [
    { key: "strength", label: "연필 농도", min: 0, max: 100, step: 1, fallback: 88, suffix: "%" },
    { key: "detail", label: "선 디테일", min: 1, max: 10, step: 1, fallback: 4 },
  ],
  crosshatch: [
    { key: "strength", label: "잉크 농도", min: 0, max: 100, step: 1, fallback: 82, suffix: "%" },
    { key: "detail", label: "해칭 간격", min: 1, max: 10, step: 1, fallback: 5 },
  ],
  "ordered-dither": [
    { key: "strength", label: "디더 강도", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
    { key: "detail", label: "패턴 크기", min: 1, max: 10, step: 1, fallback: 4 },
  ],
  "glowing-edges": [
    { key: "strength", label: "경계 강도", min: 0, max: 100, step: 1, fallback: 86, suffix: "%" },
    { key: "detail", label: "선 굵기", min: 1, max: 10, step: 1, fallback: 2 },
    { key: "glow", label: "빛 강도", min: 0, max: 100, step: 1, fallback: 72, suffix: "%" },
    { key: "radius", label: "빛 반경", min: 1, max: 20, step: 1, fallback: 5, suffix: "px" },
    { key: "threshold", label: "빛 임계", min: 0, max: 100, step: 1, fallback: 18, suffix: "%" },
  ],
  cutout: [
    { key: "strength", label: "효과 강도", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
    { key: "levels", label: "색면 수", min: 2, max: 8, step: 1, fallback: 4 },
    { key: "smoothing", label: "면 평활", min: 0, max: 100, step: 1, fallback: 82, suffix: "%" },
    { key: "radius", label: "평활 반경", min: 1, max: 5, step: 1, fallback: 2, suffix: "px" },
    { key: "contrast", label: "경계 대비", min: -80, max: 80, step: 1, fallback: 18 },
  ],
  "retro-film": [
    { key: "strength", label: "효과 강도", min: 0, max: 100, step: 1, fallback: 100, suffix: "%" },
    { key: "grain", label: "필름 입자", min: 0, max: 100, step: 1, fallback: 24, suffix: "%" },
    { key: "grainSize", label: "입자 크기", min: 1, max: 8, step: 1, fallback: 2, suffix: "px" },
    { key: "fade", label: "페이드", min: -80, max: 80, step: 1, fallback: 14, suffix: "%" },
    { key: "chromatic", label: "색수차", min: 1, max: 12, step: 1, fallback: 2, suffix: "px" },
  ],
  watercolor: [
    { key: "strength", label: "안료 농도", min: 0, max: 100, step: 1, fallback: 78, suffix: "%" },
    { key: "spread", label: "확산 반경", min: 1, max: 12, step: 1, fallback: 4, suffix: "px" },
    { key: "bleed", label: "가장자리 번짐", min: 0, max: 100, step: 1, fallback: 62, suffix: "%" },
    { key: "granulation", label: "안료 과립", min: 0, max: 100, step: 1, fallback: 52, suffix: "%" },
    { key: "paper", label: "종이 질감", min: 0, max: 100, step: 1, fallback: 46, suffix: "%" },
  ],
  "diffuse-glow": [
    { key: "strength", label: "빛 강도", min: 0, max: 100, step: 1, fallback: 55, suffix: "%" },
    { key: "radius", label: "확산 반경", min: 1, max: 40, step: 1, fallback: 10, suffix: "px" },
    { key: "threshold", label: "밝기 임계", min: 0, max: 100, step: 1, fallback: 58, suffix: "%" },
    { key: "grain", label: "입자", min: 0, max: 40, step: 1, fallback: 8, suffix: "%" },
  ],
};

export const PRESET_OPTIONS: Partial<Record<StudioAdjustmentEngineId, readonly { value: string; label: string }[]>> = {
  curves: [
    { value: "soft-contrast", label: "부드러운 S 커브" },
    { value: "matte", label: "매트" },
    { value: "fade", label: "페이드" },
  ],
  "color-balance": [
    { value: "cinematic", label: "시네마틱" },
    { value: "warm", label: "따뜻하게" },
    { value: "cool", label: "차갑게" },
    { value: "sunset", label: "석양" },
  ],
  "channel-mixer": [
    { value: "mono-balanced", label: "균형 흑백" },
    { value: "red-boost", label: "레드 부스트" },
    { value: "swap-gbr", label: "RGB → GBR" },
  ],
};

export const CONVOLUTION_PRESETS: readonly {
  id: string;
  label: string;
  kernel: readonly number[];
  divisor: number;
  bias: number;
}[] = [
  { id: "sharpen", label: "샤픈", kernel: [0, -1, 0, -1, 5, -1, 0, -1, 0], divisor: 1, bias: 0 },
  { id: "edge", label: "외곽선", kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], divisor: 1, bias: 128 },
  { id: "high-pass", label: "하이패스", kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1], divisor: 1, bias: 128 },
  { id: "emboss", label: "엠보스", kernel: [-2, -1, 0, -1, 1, 1, 0, 1, 2], divisor: 1, bias: 128 },
  { id: "box-blur", label: "박스 블러", kernel: [1, 1, 1, 1, 1, 1, 1, 1, 1], divisor: 9, bias: 0 },
];

export const STATIC_EFFECT_DESCRIPTIONS: Partial<Record<StudioAdjustmentEngineId, readonly [ko: string, en: string]>> = {
  invert: ["RGB 채널을 바로 반전해요.", "Inverts the red, green, and blue channels."],
  grayscale: ["밝기를 기준으로 흑백으로 바꿔요.", "Turns the picture black and white by brightness."],
  sepia: ["옛날 사진 같은 갈색 계열 색감을 입혀요.", "Adds brown tones, like an old photo."],
  "line-extraction": ["밝기 경계를 찾아 검정과 흰색 선화로 바꿔요.", "Finds edges and turns them into black-and-white line art."],
  screentone: ["밝기를 고정 크기의 흑백 망점으로 바꿔요.", "Turns tones into black dots of a fixed size."],
  "high-pass": ["주변 픽셀 대비를 비교해 윤곽선만 따로 떼어 내요.", "Compares nearby pixels and keeps only the outlines."],
};

export const SEEDED_EFFECT_ENGINES = new Set<StudioAdjustmentEngineId>([
  "noise",
  "retro-film",
  "watercolor",
  "diffuse-glow",
]);

export function numericParam(params: SmartFilterParams, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function formatNumericValue(value: number, step: number): string {
  if (Number.isInteger(step)) return String(Math.round(value));
  const precision = Math.min(3, Math.max(1, String(step).split(".")[1]?.length ?? 1));
  return value.toFixed(precision).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}
