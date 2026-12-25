import type { StudioAdjustmentEngineId, StudioAdjustmentStack } from "../filter/adjustment-stack";

export const STUDIO_EFFECT_RECIPE_VERSION = 1 as const;

export const STUDIO_EFFECT_RECIPE_CATEGORY_ORDER = [
  "restore",
  "line-art",
  "color",
  "light",
  "motion",
  "print",
  "stylize",
] as const;

export type StudioEffectRecipeCategory =
  (typeof STUDIO_EFFECT_RECIPE_CATEGORY_ORDER)[number];

export type StudioEffectRecipeApplyMode = "append" | "replace";
export type StudioEffectCostTier = "light" | "balanced" | "heavy";
export type StudioEffectDiagnosticSeverity = "info" | "warning";

export interface StudioEffectRecipeEntry {
  readonly engine: StudioAdjustmentEngineId;
  readonly opacity?: number;
  readonly params?: Readonly<Record<string, number | string | boolean>>;
}

export interface StudioEffectRecipe {
  readonly version: typeof STUDIO_EFFECT_RECIPE_VERSION;
  readonly id: string;
  readonly category: StudioEffectRecipeCategory;
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly featured?: boolean;
  readonly entries: readonly StudioEffectRecipeEntry[];
}

export interface StudioEffectRecipeApplicationReceipt {
  readonly status: "accepted" | "invalid-structure" | "serialized-byte-budget-exceeded" | "unknown-recipe";
  readonly stack: StudioAdjustmentStack;
  readonly recipe: StudioEffectRecipe | null;
  readonly mode: StudioEffectRecipeApplyMode;
  readonly addedCount: number;
  readonly replacedCount: number;
  readonly serializedBytes: number;
  readonly maximumSerializedBytes: number;
}

export interface StudioEffectDiagnosticMessage {
  readonly id: string;
  readonly severity: StudioEffectDiagnosticSeverity;
  readonly title: string;
  readonly detail: string;
}

export interface StudioEffectStackDiagnostics {
  readonly entryCount: number;
  readonly activeCount: number;
  readonly disabledCount: number;
  readonly zeroOpacityCount: number;
  /** Relative renderer work only. This is intentionally not presented as milliseconds. */
  readonly costPoints: number;
  readonly tier: StudioEffectCostTier;
  readonly recommendedPreviewScale: 1 | 0.75 | 0.5;
  readonly expensiveEngineCount: number;
  readonly messages: readonly StudioEffectDiagnosticMessage[];
}

const RECIPE = (
  value: Omit<StudioEffectRecipe, "version">,
): StudioEffectRecipe => Object.freeze({
  version: STUDIO_EFFECT_RECIPE_VERSION,
  ...value,
  tags: Object.freeze([...value.tags]),
  entries: Object.freeze(value.entries.map((entry) => Object.freeze({
    ...entry,
    ...(entry.params ? { params: Object.freeze({ ...entry.params }) } : {}),
  }))),
});

/**
 * Curated production recipes. Every step maps to a renderer-backed engine in
 * STUDIO_ADJUSTMENT_ENGINE_IDS. Values are deliberately restrained so a recipe is a useful first
 * pass rather than a one-click irreversible "final look".
 */
export const STUDIO_EFFECT_RECIPES: readonly StudioEffectRecipe[] = Object.freeze([
  RECIPE({
    id: "scan-rescue",
    category: "restore",
    title: "스캔 원고 복원",
    description: "JPEG 블록과 종이 노이즈를 줄인 뒤 먹선 경계를 다시 정돈해요.",
    tags: ["스캔", "복원", "노이즈", "JPEG", "cleanup", "lineart"],
    featured: true,
    entries: [
      {
        engine: "jpeg-artifact-reduction",
        params: {
          deblockStrength: 0.62,
          deringStrength: 0.36,
          boundaryThreshold: 7,
          protectedEdgeThreshold: 96,
          ringingThreshold: 20,
          inkLumaThreshold: 66,
        },
      },
      {
        engine: "edge-aware-denoise",
        opacity: 0.82,
        params: { radius: 1, strength: 0.62, rangeThreshold: 58 },
      },
      {
        engine: "line-cleanup",
        opacity: 0.72,
        params: { threshold: 0.57, strength: 0.38 },
      },
      {
        engine: "smart-sharpen",
        opacity: 0.42,
        params: { amount: 44, radius: 1 },
      },
    ],
  }),
  RECIPE({
    id: "crisp-ink",
    category: "line-art",
    title: "또렷한 먹선",
    description: "명암 범위를 정리하고 가는 선을 보강해, 줄여도 잘 보이는 선화를 만들어요.",
    tags: ["먹선", "선화", "펜선", "인킹", "ink", "sharp"],
    featured: true,
    entries: [
      {
        engine: "levels",
        params: { black: 10, white: 246, gamma: 0.96, outBlack: 0, outWhite: 255 },
      },
      {
        engine: "difference-of-gaussians",
        opacity: 0.34,
        params: { smallSigma: 0.7, largeSigma: 1.7, threshold: 2, strength: 8 },
      },
      {
        engine: "smart-sharpen",
        opacity: 0.62,
        params: { amount: 58, radius: 1 },
      },
    ],
  }),
  RECIPE({
    id: "photo-webtoon-soft",
    category: "color",
    title: "사진 → 부드러운 웹툰",
    description: "색 경계는 지키면서 면을 단순하게 하고 윤곽을 가볍게 되살려요.",
    tags: ["사진", "웹툰", "배경", "셀채색", "photo", "webtoon"],
    featured: true,
    entries: [
      {
        engine: "surface-blur",
        opacity: 0.74,
        params: { strength: 64, radius: 3 },
      },
      {
        engine: "cutout",
        opacity: 0.34,
        params: { strength: 72, levels: 5, smoothing: 78, radius: 2, contrast: 10 },
      },
      {
        engine: "smart-sharpen",
        opacity: 0.48,
        params: { amount: 46, radius: 1 },
      },
    ],
  }),
  RECIPE({
    id: "cel-color-pop",
    category: "color",
    title: "셀 채색 팝",
    description: "계조를 조금 단순하게 하고 중간톤 대비와 채도를 올려 컷을 읽기 쉽게 해요.",
    tags: ["셀채색", "채도", "팝", "애니", "cel", "color"],
    entries: [
      { engine: "posterize", opacity: 0.28, params: { levels: 6 } },
      {
        engine: "brightness-contrast",
        params: { brightness: 0.03, contrast: 13 },
      },
      {
        engine: "hue-saturation",
        opacity: 0.72,
        params: { hue: 0, saturation: 0.14 },
      },
      {
        engine: "smart-sharpen",
        opacity: 0.35,
        params: { amount: 38, radius: 1 },
      },
    ],
  }),
  RECIPE({
    id: "cinematic-panel",
    category: "color",
    title: "시네마틱 컷",
    description: "S 커브, 청록 그림자, 따뜻한 하이라이트, 고운 필름 입자를 함께 써요.",
    tags: ["시네마틱", "그레이딩", "영화", "필름", "cinematic", "grade"],
    featured: true,
    entries: [
      { engine: "curves", params: { preset: "soft-contrast" } },
      { engine: "shadow-highlight", opacity: 0.5, params: {
        shadows: 22,
        shadowsWidth: 48,
        highlights: 12,
        highlightsWidth: 54,
        midtoneContrast: 8,
      } },
      { engine: "color-balance", opacity: 0.66, params: { preset: "cinematic" } },
      { engine: "film-grain-pro", opacity: 0.16, params: {
        amount: 18,
        scale: 1,
        detail: 42,
        seed: 1337,
        centerX: 50,
        centerY: 50,
        angle: 0,
      } },
    ],
  }),
  RECIPE({
    id: "night-neon",
    category: "light",
    title: "야간 네온",
    description: "차가운 색조 위에 윤곽 발광과 약한 색수차를 더해 밤 장면을 살려요.",
    tags: ["야간", "네온", "발광", "도시", "night", "neon", "glow"],
    featured: true,
    entries: [
      { engine: "color-balance", opacity: 0.72, params: { preset: "cool" } },
      { engine: "glowing-edges", opacity: 0.28, params: {
        strength: 58,
        detail: 2,
        glow: 60,
        radius: 4,
        threshold: 26,
      } },
      { engine: "diffuse-glow", opacity: 0.58, params: {
        strength: 42,
        radius: 8,
        threshold: 64,
        grain: 4,
        seed: 1337,
      } },
      { engine: "chromatic-aberration", opacity: 0.22, params: { offset: 2 } },
    ],
  }),
  RECIPE({
    id: "dream-bloom",
    category: "light",
    title: "회상·몽환 블룸",
    description: "아주 약한 소프트닝과 따뜻한 확산광으로 회상 컷의 분위기를 만들어요.",
    tags: ["회상", "몽환", "블룸", "로맨스", "dream", "bloom"],
    featured: true,
    entries: [
      { engine: "gaussian-blur", opacity: 0.16, params: { radius: 4, strength: 42 } },
      { engine: "diffuse-glow", opacity: 0.74, params: {
        strength: 46,
        radius: 11,
        threshold: 61,
        grain: 3,
        seed: 2048,
      } },
      { engine: "color-balance", opacity: 0.32, params: { preset: "warm" } },
      { engine: "film-grain-pro", opacity: 0.07, params: {
        amount: 12,
        scale: 1,
        detail: 36,
        seed: 2026,
        centerX: 50,
        centerY: 50,
        angle: 0,
      } },
    ],
  }),
  RECIPE({
    id: "dramatic-rays",
    category: "light",
    title: "극적 빛줄기",
    description: "광원 중심을 조절할 수 있는 빛줄기와 확산광을 겹쳐 집중선을 만들어요.",
    tags: ["빛줄기", "광원", "역광", "극적", "rays", "light"],
    entries: [
      { engine: "god-rays", opacity: 0.68, params: {
        amount: 58,
        scale: 8,
        detail: 138,
        seed: 1337,
        centerX: 30,
        centerY: 18,
        angle: 0,
      } },
      { engine: "diffuse-glow", opacity: 0.42, params: {
        strength: 34,
        radius: 7,
        threshold: 68,
        grain: 2,
        seed: 1337,
      } },
      { engine: "color-balance", opacity: 0.22, params: { preset: "warm" } },
    ],
  }),
  RECIPE({
    id: "focus-pull",
    category: "light",
    title: "인물 초점 분리",
    description: "영역 초점 블러로 가운데 피사체를 남기고 주변 시선을 부드럽게 정리해요.",
    tags: ["인물", "초점", "심도", "보케", "focus", "portrait"],
    entries: [
      { engine: "field-iris-blur", params: {
        focusCenterX: 0.5,
        focusCenterY: 0.44,
        focusRadius: 0.22,
        feather: 0.34,
        maximumBlurRadius: 6,
        sampleCount: 17,
        apertureBlades: 7,
      } },
    ],
  }),
  RECIPE({
    id: "speed-impact",
    category: "motion",
    title: "속도·충격",
    description: "방향성 블러와 약한 색수차로 액션 컷의 진행 방향을 살려요.",
    tags: ["액션", "속도", "충격", "모션", "speed", "impact"],
    featured: true,
    entries: [
      { engine: "motion-blur", opacity: 0.68, params: { radius: 16, strength: 76, angle: 0 } },
      { engine: "chromatic-aberration", opacity: 0.28, params: { offset: 3 } },
      { engine: "smart-sharpen", opacity: 0.22, params: { amount: 34, radius: 1 } },
    ],
  }),
  RECIPE({
    id: "glitch-panel",
    category: "motion",
    title: "디지털 글리치",
    description: "잔잔한 파형 왜곡, RGB 노이즈, 색수차를 겹쳐 시스템 오류나 불안한 장면을 만들어요.",
    tags: ["글리치", "오류", "사이버", "왜곡", "glitch", "digital"],
    entries: [
      { engine: "wave-warp", opacity: 0.18, params: {
        amount: 18,
        scale: 18,
        detail: 36,
        seed: 337,
        centerX: 50,
        centerY: 50,
        angle: 0,
        interpolation: "bilinear",
      } },
      { engine: "rgb-noise", opacity: 0.22, params: {
        amount: 20,
        scale: 1,
        detail: 42,
        seed: 2048,
        centerX: 50,
        centerY: 50,
        angle: 0,
      } },
      { engine: "chromatic-aberration", opacity: 0.66, params: { offset: 5 } },
    ],
  }),
  RECIPE({
    id: "mono-screentone",
    category: "print",
    title: "흑백 스크린톤",
    description: "회색조와 출력 레벨을 정리한 뒤 단색 망점으로 인쇄 원고 느낌을 내요.",
    tags: ["흑백", "스크린톤", "망점", "만화", "mono", "halftone"],
    featured: true,
    entries: [
      { engine: "grayscale" },
      { engine: "levels", params: { black: 8, white: 248, gamma: 0.92, outBlack: 0, outWhite: 255 } },
      { engine: "color-halftone", opacity: 0.86, params: {
        dotSize: 4,
        angle: 45,
        mode: "mono",
        strength: 88,
      } },
    ],
  }),
  RECIPE({
    id: "retro-print",
    category: "print",
    title: "레트로 컬러 인쇄",
    description: "줄인 계조, CMYK 망점, 필름 열화를 겹쳐 빈티지 잡지 인쇄를 재현해요.",
    tags: ["레트로", "CMYK", "인쇄", "빈티지", "retro", "print"],
    entries: [
      { engine: "posterize", opacity: 0.32, params: { levels: 6 } },
      { engine: "color-halftone", opacity: 0.52, params: {
        dotSize: 3,
        angle: 15,
        mode: "cmyk",
        strength: 72,
      } },
      { engine: "retro-film", opacity: 0.58, params: {
        strength: 74,
        grain: 18,
        grainSize: 2,
        fade: 12,
        chromatic: 1,
        seed: 1337,
      } },
    ],
  }),
  RECIPE({
    id: "photocopy-zine",
    category: "print",
    title: "복사기 진(Zine)",
    description: "고대비 복사 질감과 약한 디더, 입자로 거친 독립출판 분위기를 만들어요.",
    tags: ["복사", "진", "펑크", "디더", "photocopy", "zine"],
    entries: [
      { engine: "photocopy", opacity: 0.9, params: {
        amount: 88,
        scale: 2,
        detail: 132,
        seed: 1337,
        centerX: 50,
        centerY: 50,
        angle: 0,
      } },
      { engine: "ordered-dither", opacity: 0.22, params: { strength: 58, detail: 4 } },
      { engine: "film-grain-pro", opacity: 0.2, params: {
        amount: 24,
        scale: 1,
        detail: 76,
        seed: 7331,
        centerX: 50,
        centerY: 50,
        angle: 0,
      } },
    ],
  }),
  RECIPE({
    id: "watercolor-paper",
    category: "stylize",
    title: "수채 종이",
    description: "번짐, 과립, 종이 질감을 한 스택에 담고 고운 인쇄 입자를 더해요.",
    tags: ["수채", "종이", "과립", "일러스트", "watercolor", "paper"],
    featured: true,
    entries: [
      { engine: "watercolor", opacity: 0.88, params: {
        strength: 72,
        spread: 4,
        bleed: 58,
        granulation: 48,
        paper: 52,
        seed: 112,
      } },
      { engine: "film-grain-pro", opacity: 0.1, params: {
        amount: 13,
        scale: 2,
        detail: 62,
        seed: 112,
        centerX: 50,
        centerY: 50,
        angle: 0,
      } },
    ],
  }),
]);
