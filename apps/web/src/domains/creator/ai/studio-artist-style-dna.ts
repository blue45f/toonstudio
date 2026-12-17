/**
 * studio-artist-style-dna.ts
 *
 * 화풍 바인딩(fal에서 학습한 LoRA 또는 내장 화풍 프롬프트 프리셋)에서 화풍 프롬프트 특성을 뽑고, 두 화풍을
 * 프롬프트 가중치로 섞고, 스토리보드 전 컷 프롬프트에 트리거 워드가 들어갔는지 점검한다. 모델을 부르거나
 * 이미지를 만들지 않는 순수 규칙 모듈이다(REA 12에서 키 없는 로컬 미리보기 그림 합성을 걷어 냈다).
 */

import type {
  StoryboardArtistStyleBinding,
  StoryboardDirectingResult,
} from "./studio-ai-storyboard-director";
import {
  describeStudioArtistStyleTraits,
  STUDIO_ARTIST_LINE_WEIGHT_LABELS,
  STUDIO_ARTIST_PALETTE_MOOD_LABELS,
  STUDIO_ARTIST_SHADING_MODE_LABELS,
  type StudioArtistLineWeight,
  type StudioArtistPaletteMood,
  type StudioArtistShadingMode,
} from "./studio-lora-training";

export const BUILTIN_ARTIST_STYLE_PRESETS: readonly StoryboardArtistStyleBinding[] = Object.freeze([
  {
    modelId: "preset-k-romance-fine",
    artistLabel: "K-로맨스 섬세 세필 프리셋",
    triggerWord: "k_romance_fine_style",
    lineWeight: "fine",
    shadingMode: "soft-gradient",
    paletteMood: "pastel",
  },
  {
    modelId: "preset-k-action-ink",
    artistLabel: "K-액션 강렬 먹선 프리셋",
    triggerWord: "k_action_ink_style",
    lineWeight: "bold",
    shadingMode: "cel",
    paletteMood: "vibrant",
  },
  {
    modelId: "preset-k-fantasy-cel",
    artistLabel: "K-판타지 하이엔드 셀 프리셋",
    triggerWord: "k_fantasy_cel_style",
    lineWeight: "balanced",
    shadingMode: "painterly",
    paletteMood: "vibrant",
  },
  {
    modelId: "preset-k-noir-thriller",
    artistLabel: "K-스릴러 느와르 해칭 프리셋",
    triggerWord: "k_noir_hatch_style",
    lineWeight: "brush",
    shadingMode: "hatching",
    paletteMood: "noir",
  },
]);

/**
 * 내장 프리셋의 표시 문구(i18n 키·한국어 기본 문구). 프리셋은 학습한 모델이 아니라 화풍 프롬프트 묶음이라 화면에는
 * "프리셋"으로 보인다. 사전은 ai/studio-lora-style-i18n이 등록하고, 이 표를 그리는 콘티 디렉터가 그 모듈을 싣는다.
 */
export const BUILTIN_ARTIST_STYLE_PRESET_LABELS: Readonly<Record<string, readonly [key: string, ko: string]>> = Object.freeze({
  "preset-k-romance-fine": ["studio.loraStyle.preset.romanceFine", "K-로맨스 섬세 세필 프리셋"],
  "preset-k-action-ink": ["studio.loraStyle.preset.actionInk", "K-액션 강렬 먹선 프리셋"],
  "preset-k-fantasy-cel": ["studio.loraStyle.preset.fantasyCel", "K-판타지 하이엔드 셀 프리셋"],
  "preset-k-noir-thriller": ["studio.loraStyle.preset.noirHatching", "K-스릴러 느와르 해칭 프리셋"],
});

/** 이름 없이 데이터셋 점검으로 만든 화풍 바인딩의 기본 이름(사전 키·ko 기본 문구). */
export const DEFAULT_DATASET_ARTIST_LABEL_COPY: readonly [key: string, ko: string] = ["studio.loraStyle.datasetDefaultLabel", "작가 커스텀 화풍"];

/**
 * 화풍 바인딩 이름의 사전 문구. 내장 프리셋과 기본 이름은 문구를 돌려줘 현재 화면 언어로 보이게 하고, 작가가 붙인
 * 이름(학습한 LoRA·섞은 화풍 등)은 null을 돌려줘 그대로 보이게 한다.
 */
export function artistStyleLabelCopy(style: Pick<StoryboardArtistStyleBinding, "modelId" | "artistLabel">): readonly [key: string, ko: string] | null {
  const preset = BUILTIN_ARTIST_STYLE_PRESET_LABELS[style.modelId ?? ""];
  if (preset) return preset;
  return style.artistLabel === DEFAULT_DATASET_ARTIST_LABEL_COPY[1] ? DEFAULT_DATASET_ARTIST_LABEL_COPY : null;
}

export interface ArtistStyleDnaPresetDescriptor {
  readonly id: string;
  readonly name: string;
  readonly promptTokens: readonly string[];
  readonly negativeTokens: readonly string[];
  readonly profile: ArtistStyleDnaProfile;
}

export function getArtistStyleDnaPreset(presetId: string): ArtistStyleDnaPresetDescriptor | undefined {
  const normalized = presetId.trim();
  if (!normalized) return undefined;
  const aliasMap: Readonly<Record<string, string>> = {
    "k-action-sharp": "preset-k-action-ink",
    "k-romance-soft": "preset-k-romance-fine",
    "k-fantasy-cel": "preset-k-fantasy-cel",
    "k-noir-thriller": "preset-k-noir-thriller",
  };
  const targetId = aliasMap[normalized] ?? normalized;
  const matched =
    BUILTIN_ARTIST_STYLE_PRESETS.find(
      (preset) => preset.modelId === targetId || preset.triggerWord === targetId,
    );
  if (!matched) return undefined;
  const profile = buildArtistStyleDnaProfile(matched);
  return Object.freeze({
    id: normalized,
    name: matched.artistLabel,
    promptTokens: Object.freeze(
      profile.positiveStylePrompt
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
    negativeTokens: Object.freeze(
      profile.stylePreservationNegativePrompt
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
    profile,
  });
}


export type ArtistStrokePressureCurve =
  | "tapered-fine"
  | "uniform-clean"
  | "heavy-calligraphic"
  | "expressive-brush";

export type ArtistShadowLayering =
  | "2-tone-cel"
  | "soft-airbrush-gradient"
  | "cross-hatch-screentone"
  | "dimensional-painterly";

export interface ArtistStyleDnaProfile {
  readonly artistLabel: string;
  readonly triggerWord: string;
  readonly lineWeight: StudioArtistLineWeight;
  readonly shadingMode: StudioArtistShadingMode;
  readonly paletteMood: StudioArtistPaletteMood;
  readonly strokePressureCurve: ArtistStrokePressureCurve;
  readonly shadowLayering: ArtistShadowLayering;
  readonly colorHarmonyRule: string;
  readonly recommendedLoraScale: number;
  readonly recommendedGuidanceScale: number;
  readonly recommendedSteps: number;
  readonly positiveStylePrompt: string;
  readonly stylePreservationNegativePrompt: string;
  readonly genreCompatibility: Readonly<Record<string, number>>;
  readonly summaryKo: string;
}

const PRESSURE_CURVE_BY_LINE: Readonly<Record<StudioArtistLineWeight, ArtistStrokePressureCurve>> = {
  fine: "tapered-fine",
  balanced: "uniform-clean",
  bold: "heavy-calligraphic",
  brush: "expressive-brush",
};

const SHADOW_LAYERING_BY_SHADING: Readonly<Record<StudioArtistShadingMode, ArtistShadowLayering>> = {
  cel: "2-tone-cel",
  "soft-gradient": "soft-airbrush-gradient",
  hatching: "cross-hatch-screentone",
  painterly: "dimensional-painterly",
};

const COLOR_HARMONY_BY_MOOD: Readonly<Record<StudioArtistPaletteMood, string>> = {
  vibrant: "고채도 K-웹툰 포인트 컬러 + 피부톤 웜/쿨 명확 대비",
  pastel: "저채도 고명도 파스텔 하모니 + 역광 블룸 하이라이트",
  monochrome: "먹색 농담 5단계 + 스크린톤 밀도 대비",
  noir: "로우키 키아로스쿠로 암부 65% + 고대비 림라이트",
};

const NEGATIVE_PROMPT_BY_LINE: Readonly<Record<StudioArtistLineWeight, string>> = {
  fine: "thick muddy outlines, blotchy heavy marker strokes, roughsketch artifacts",
  balanced: "broken contours, inconsistent line thickness, blurry lineart",
  bold: "faint washed-out lines, lineless vector flat art, weak silhouette",
  brush: "rigid mechanical vector lines, uniform sterile stroke width",
};

const NEGATIVE_PROMPT_BY_MOOD: Readonly<Record<StudioArtistPaletteMood, string>> = {
  vibrant: "muddy desaturated grey wash, dull lifeless palette",
  pastel: "harsh neon oversaturation, heavy pitch-black crushed shadows",
  monochrome: "rainbow chromatic aberration, neon color bleed",
  noir: "flat bright pastel lighting, washed-out shadows",
};

/**
 * 작가 그림체 바인딩에서 선화 필압, 명암 층위, 색채 설계, 장르 적합도, 화풍 보존 네거티브 프롬프트를 포함한
 * 정밀 Artist Style DNA 프로필을 산출한다.
 */
export function buildArtistStyleDnaProfile(
  style: StoryboardArtistStyleBinding,
): ArtistStyleDnaProfile {
  const lineWeight = style.lineWeight ?? "balanced";
  const shadingMode = style.shadingMode ?? "cel";
  const paletteMood = style.paletteMood ?? "vibrant";

  const positiveStylePrompt = [
    style.triggerWord.trim(),
    `artist style (${style.artistLabel.trim()})`,
    describeStudioArtistStyleTraits({ lineWeight, shadingMode, paletteMood }),
  ]
    .filter(Boolean)
    .join(", ");

  const stylePreservationNegativePrompt = [
    NEGATIVE_PROMPT_BY_LINE[lineWeight],
    NEGATIVE_PROMPT_BY_MOOD[paletteMood],
    "style drift, inconsistent brushwork, speech bubbles, readable text, watermark",
  ].join(", ");

  const genreCompatibility: Record<string, number> = {
    판타지:
      75 +
      (paletteMood === "vibrant" ? 15 : 0) +
      (shadingMode === "painterly" || shadingMode === "cel" ? 8 : 0),
    로맨스:
      72 +
      (lineWeight === "fine" ? 18 : 0) +
      (paletteMood === "pastel" || shadingMode === "soft-gradient" ? 10 : 0),
    로판:
      74 +
      (lineWeight === "fine" ? 14 : 0) +
      (shadingMode === "soft-gradient" || shadingMode === "painterly" ? 12 : 0),
    액션:
      70 +
      (lineWeight === "bold" || lineWeight === "brush" ? 20 : 0) +
      (shadingMode === "cel" || shadingMode === "hatching" ? 10 : 0),
    스릴러:
      68 +
      (paletteMood === "noir" || paletteMood === "monochrome" ? 22 : 0) +
      (shadingMode === "hatching" ? 10 : 0),
    일상:
      76 +
      (lineWeight === "balanced" || lineWeight === "fine" ? 12 : 0) +
      (paletteMood === "pastel" || paletteMood === "vibrant" ? 10 : 0),
  };

  const recommendedLoraScale =
    lineWeight === "brush" || paletteMood === "noir" ? 0.95 : lineWeight === "fine" ? 0.85 : 0.9;
  const recommendedGuidanceScale = shadingMode === "painterly" ? 4.0 : 3.5;
  const recommendedSteps =
    shadingMode === "hatching" || shadingMode === "painterly" ? 1200 : 1000;

  return Object.freeze({
    artistLabel: style.artistLabel,
    triggerWord: style.triggerWord,
    lineWeight,
    shadingMode,
    paletteMood,
    strokePressureCurve: PRESSURE_CURVE_BY_LINE[lineWeight],
    shadowLayering: SHADOW_LAYERING_BY_SHADING[shadingMode],
    colorHarmonyRule: COLOR_HARMONY_BY_MOOD[paletteMood],
    recommendedLoraScale,
    recommendedGuidanceScale,
    recommendedSteps,
    positiveStylePrompt,
    stylePreservationNegativePrompt,
    genreCompatibility: Object.freeze(genreCompatibility),
    summaryKo: `${STUDIO_ARTIST_LINE_WEIGHT_LABELS[lineWeight]} · ${STUDIO_ARTIST_SHADING_MODE_LABELS[shadingMode]} · ${STUDIO_ARTIST_PALETTE_MOOD_LABELS[paletteMood]}`,
  });
}

export interface BlendArtistStyleOptions {
  /** 주 그림체(선화·인물 형태) 가중치 (0.1 ~ 1.2, 기본 0.75). */
  readonly primaryWeight?: number;
  /** 보조 그림체(채색·배경 무드) 가중치 (0.1 ~ 1.0, 기본 0.35). */
  readonly secondaryWeight?: number;
}

/**
 * 두 화풍 바인딩(예: 선화 쪽 화풍 + 채색·배경 쪽 화풍)을 트리거 워드 가중치로 섞어 하나의
 * `StoryboardArtistStyleBinding`으로 묶는다. 프롬프트 표기만 섞을 뿐 모델 가중치를 합치지는 않는다.
 */
export function blendArtistStyleModels(
  primary: StoryboardArtistStyleBinding,
  secondary: StoryboardArtistStyleBinding,
  options: BlendArtistStyleOptions = {},
): StoryboardArtistStyleBinding {
  const pw = Number(Math.min(1.2, Math.max(0.1, options.primaryWeight ?? 0.75)).toFixed(2));
  const sw = Number(Math.min(1.0, Math.max(0.1, options.secondaryWeight ?? 0.35)).toFixed(2));

  const blendedTrigger = `<lora:${primary.triggerWord.trim()}:${pw}>, <lora:${secondary.triggerWord.trim()}:${sw}>`;
  return Object.freeze({
    modelId: `blend:${primary.modelId ?? primary.triggerWord}+${secondary.modelId ?? secondary.triggerWord}`,
    artistLabel: `${primary.artistLabel} × ${secondary.artistLabel} (${Math.round(pw * 100)}:${Math.round(sw * 100)})`,
    triggerWord: blendedTrigger,
    loraFileUrl: primary.loraFileUrl ?? secondary.loraFileUrl ?? null,
    lineWeight: primary.lineWeight ?? "balanced",
    shadingMode: secondary.shadingMode ?? primary.shadingMode ?? "cel",
    paletteMood: secondary.paletteMood ?? primary.paletteMood ?? "vibrant",
  });
}

export interface StoryboardStyleConsistencyAudit {
  readonly consistencyScore: number;
  readonly artistStyleBound: boolean;
  readonly triggerCoverageRatio: number;
  readonly genreMatchScore: number;
  readonly warnings: readonly string[];
  readonly cutRecommendations: readonly string[];
  readonly dnaProfile: ArtistStyleDnaProfile | null;
}

/**
 * 스토리보드 전체 컷에 작가 그림체 모델이 일관되게 적용되었는지 감사(audit)하고,
 * 화풍 흔들림(drift) 경고 및 컷별 보정 가이드를 반환한다.
 */
export function auditStoryboardStyleConsistency(
  result: StoryboardDirectingResult,
  options: { readonly genre?: string } = {},
): StoryboardStyleConsistencyAudit {
  const style = result.appliedArtistStyle ?? null;
  if (!style || result.cuts.length === 0) {
    return Object.freeze({
      consistencyScore: result.cuts.length === 0 ? 100 : 60,
      artistStyleBound: Boolean(style),
      triggerCoverageRatio: style ? 1 : 0,
      genreMatchScore: 75,
      warnings: style
        ? []
        : ["연결된 화풍이 없어 기본 웹툰 연출 프롬프트만 썼어요. 화풍을 연결하면 컷마다 같은 화풍 프롬프트가 들어가요."],
      cutRecommendations: [],
      dnaProfile: style ? buildArtistStyleDnaProfile(style) : null,
    });
  }

  const dna = buildArtistStyleDnaProfile(style);
  const trigger = style.triggerWord.trim();
  const matchedCuts = result.cuts.filter((c) =>
    (c.artistStylePrompt ?? "").includes(trigger),
  ).length;
  const triggerCoverageRatio = Number((matchedCuts / result.cuts.length).toFixed(2));
  const genreKey = options.genre?.trim() || "판타지";
  const genreMatchScore = dna.genreCompatibility[genreKey] ?? 82;

  const warnings: string[] = [];
  const cutRecommendations: string[] = [];

  if (triggerCoverageRatio < 1) {
    warnings.push("일부 컷 프롬프트에 작가 그림체 트리거 워드가 누락됐어요.");
  }

  const extremeCuts = result.cuts.filter((c) => c.shotScale === "extreme-close-up");
  if (extremeCuts.length > 0 && dna.lineWeight === "bold") {
    cutRecommendations.push(
      `굵은 외곽선(${dna.artistLabel}) 화풍에서는 익스트림 클로즈업(컷 ${extremeCuts.map((c) => c.cutNumber).join(", ")})의 눈동자·속눈썹 내부 선 두께를 한 단계 줄여야 표정이 뭉개지지 않아요.`,
    );
  }
  if (dna.paletteMood === "noir" || dna.paletteMood === "monochrome") {
    cutRecommendations.push(
      `${STUDIO_ARTIST_PALETTE_MOOD_LABELS[dna.paletteMood]} 화풍 특성상 말풍선 테두리와 어두운 배경이 섞이지 않도록 말풍선 외곽에 밝은 여백(halo)을 확보하세요.`,
    );
  } else {
    cutRecommendations.push(
      `${dna.artistLabel} 화풍의 ${dna.colorHarmonyRule} 규칙을 전 컷 공통 컬러 스크립트로 고정하세요.`,
    );
  }

  const consistencyScore = Math.min(
    100,
    Math.round(triggerCoverageRatio * 65 + (genreMatchScore / 100) * 35),
  );

  return Object.freeze({
    consistencyScore,
    artistStyleBound: true,
    triggerCoverageRatio,
    genreMatchScore,
    warnings: Object.freeze(warnings),
    cutRecommendations: Object.freeze(cutRecommendations),
    dnaProfile: dna,
  });
}

export type ArtistTrainingSampleShotType =
  | "close-up"
  | "bust"
  | "full-body"
  | "action"
  | "background";

export interface ArtistStyleTrainingSample {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly shotType?: ArtistTrainingSampleShotType;
  /** 선화 밀도 (0..1, 높을수록 굵거나 해칭/붓터치가 강한 선화). */
  readonly lineDensity?: number;
  /** 명암 대비 강도 (0..1, 높을수록 셀 음영/강한 키아로스쿠로). */
  readonly shadingContrast?: number;
  /** 채도 평균 (0..1, 높을수록 선명한 컬러, 낮을수록 모노크롬/파스텔). */
  readonly colorSaturation?: number;
  /** 작가 또는 기존 메타데이터가 남긴 설명 캡션. */
  readonly caption?: string;
}

export interface ArtistDatasetShotCoverage {
  readonly hasCloseUp: boolean;
  readonly hasBust: boolean;
  readonly hasFullBody: boolean;
  readonly hasAction: boolean;
  readonly hasBackground: boolean;
  readonly diversityRatio: number;
}

/** 데이터셋 점검 안내의 종류. 화면은 ARTIST_DATASET_COACHING_TIP_COPY의 문구를 현재 언어로 보인다. */
export type ArtistDatasetCoachingTipId = "fewSamples" | "addFullBody" | "addCloseUp" | "raiseResolution" | "checklistDone";

/** 데이터셋 점검 안내 문구(사전 키·ko 기본 문구). fewSamples의 {count}는 report.sampleCount로 채운다. */
export const ARTIST_DATASET_COACHING_TIP_COPY: Readonly<Record<ArtistDatasetCoachingTipId, readonly [key: string, ko: string]>> = Object.freeze({
  fewSamples: ["studio.loraStyle.datasetTip.fewSamples", "현재 학습 샘플이 {count}장이에요. 표정 클로즈업·반신·전신 원고를 4~8장 이상 모으면 작가 고유의 필압과 눈매를 학습할 자료가 넉넉해져요."],
  addFullBody: ["studio.loraStyle.datasetTip.addFullBody", "전신(full-body) 샘플을 1장 이상 넣으면 롱샷·액션 컷에 쓸 캐릭터 등신대와 체형을 학습할 자료가 생겨요."],
  addCloseUp: ["studio.loraStyle.datasetTip.addCloseUp", "얼굴 클로즈업(close-up) 샘플을 넣으면 감정 연기 컷에 쓸 눈동자 하이라이트와 속눈썹 선화를 학습할 자료가 생겨요."],
  raiseResolution: ["studio.loraStyle.datasetTip.raiseResolution", "일부 샘플의 짧은 변이 768px보다 작아요. 고해상도 원고에서 잘라 낸 이미지를 쓰면 가는 선화 디테일이 덜 뭉개져요."],
  checklistDone: ["studio.loraStyle.datasetTip.checklistDone", "해상도와 샷 구성 점검 항목을 모두 채웠어요. 이 점검은 이미지 크기와 샷 정보만 보며, 실제 화풍 재현은 fal 학습을 마친 뒤 생성 결과로 확인해요."],
});

export interface ArtistDatasetAnalysisReport {
  readonly sampleCount: number;
  readonly readinessScore: number;
  readonly inferredTraits: {
    readonly lineWeight: StudioArtistLineWeight;
    readonly shadingMode: StudioArtistShadingMode;
    readonly paletteMood: StudioArtistPaletteMood;
  };
  readonly shotCoverage: ArtistDatasetShotCoverage;
  readonly autoCaptions: readonly {
    readonly sampleId: string;
    readonly caption: string;
  }[];
  /** 점검 안내(앞에서부터 중요한 순). 항목을 모두 채우면 checklistDone 하나만 남는다. */
  readonly coachingTipIds: readonly ArtistDatasetCoachingTipId[];
  readonly synthesizedStyleBinding: StoryboardArtistStyleBinding;
  readonly dnaProfile: ArtistStyleDnaProfile;
}

/**
 * 학습 데이터 후보 샘플의 메타데이터(선 밀도·명암 대비·채도·샷 종류·크기)를 점검해
 * 1) 평균값으로 선화·명암·색감 특성(`inferredTraits`)을 고르고,
 * 2) 샷 다양성(클로즈업·바스트·전신·액션·배경)과 해상도로 준비 점수(`readinessScore`, 0..100)를 내며,
 * 3) 샘플별 학습 캡션 예시(`autoCaptions`)와 화풍 프롬프트 바인딩(`synthesizedStyleBinding`, `dnaProfile`)을 만든다.
 * 픽셀을 분석하거나 모델을 학습하지 않는다. 실제 학습은 fal 키를 등록한 LoRA 학습 패널에서 한다.
 */
export function analyzeArtistDatasetSamples(
  samples: readonly ArtistStyleTrainingSample[],
  options: {
    readonly artistLabel?: string;
    readonly triggerWord?: string;
    readonly modelId?: string;
  } = {},
): ArtistDatasetAnalysisReport {
  const artistLabel = options.artistLabel?.trim() || DEFAULT_DATASET_ARTIST_LABEL_COPY[1];
  const triggerWord =
    options.triggerWord?.trim() ||
    `artist_${artistLabel.replace(/[^a-zA-Z0-9가-힣]/gu, "_").slice(0, 16)}_style`;

  const count = samples.length;
  const avgLine =
    count > 0
      ? samples.reduce((acc, s) => acc + (s.lineDensity ?? 0.5), 0) / count
      : 0.5;
  const avgContrast =
    count > 0
      ? samples.reduce((acc, s) => acc + (s.shadingContrast ?? 0.55), 0) / count
      : 0.55;
  const avgSat =
    count > 0
      ? samples.reduce((acc, s) => acc + (s.colorSaturation ?? 0.65), 0) / count
      : 0.65;

  const lineWeight: StudioArtistLineWeight =
    avgLine >= 0.76
      ? "bold"
      : avgLine >= 0.62
        ? "brush"
        : avgLine <= 0.36
          ? "fine"
          : "balanced";

  const shadingMode: StudioArtistShadingMode =
    avgContrast >= 0.74 && avgLine >= 0.6
      ? "hatching"
      : avgContrast >= 0.64
        ? "cel"
        : avgContrast <= 0.42
          ? "soft-gradient"
          : "painterly";

  const paletteMood: StudioArtistPaletteMood =
    avgSat <= 0.2
      ? "monochrome"
      : avgContrast >= 0.72 && avgSat <= 0.48
        ? "noir"
        : avgSat <= 0.52
          ? "pastel"
          : "vibrant";

  const shotTypes = new Set(samples.map((s) => s.shotType ?? "bust"));
  const hasCloseUp = shotTypes.has("close-up");
  const hasBust = shotTypes.has("bust");
  const hasFullBody = shotTypes.has("full-body");
  const hasAction = shotTypes.has("action");
  const hasBackground = shotTypes.has("background");
  const coveredCount = [hasCloseUp, hasBust, hasFullBody, hasAction, hasBackground].filter(Boolean).length;
  const diversityRatio = Number((coveredCount / 5).toFixed(2));

  const highResCount = samples.filter((s) => Math.min(s.width, s.height) >= 768).length;
  const highResRatio = count > 0 ? highResCount / count : 0;

  const countScore = Math.min(45, count * 9);
  const diversityScore = Math.round(diversityRatio * 35);
  const resScore = Math.round(highResRatio * 20);
  const readinessScore = count === 0 ? 0 : Math.min(100, Math.max(25, countScore + diversityScore + resScore));

  const coachingTipIds: ArtistDatasetCoachingTipId[] = [];
  if (count < 4) coachingTipIds.push("fewSamples");
  if (!hasFullBody) coachingTipIds.push("addFullBody");
  if (!hasCloseUp) coachingTipIds.push("addCloseUp");
  if (highResRatio < 1 && count > 0) coachingTipIds.push("raiseResolution");
  if (coachingTipIds.length === 0) coachingTipIds.push("checklistDone");

  const synthesizedStyleBinding: StoryboardArtistStyleBinding = Object.freeze({
    modelId: options.modelId?.trim() || `custom-dataset-${triggerWord}`,
    artistLabel,
    triggerWord,
    lineWeight,
    shadingMode,
    paletteMood,
  });

  const dnaProfile = buildArtistStyleDnaProfile(synthesizedStyleBinding);
  const traitDesc = describeStudioArtistStyleTraits({ lineWeight, shadingMode, paletteMood });

  const autoCaptions = Object.freeze(
    samples.map((sample) => {
      const shotTag = sample.shotType ?? "bust";
      const customNote = sample.caption?.trim() ? `, ${sample.caption.trim()}` : "";
      return Object.freeze({
        sampleId: sample.id,
        caption: `${triggerWord}, ${shotTag} webtoon framing, ${traitDesc}${customNote}`,
      });
    }),
  );

  return Object.freeze({
    sampleCount: count,
    readinessScore,
    inferredTraits: Object.freeze({ lineWeight, shadingMode, paletteMood }),
    shotCoverage: Object.freeze({
      hasCloseUp,
      hasBust,
      hasFullBody,
      hasAction,
      hasBackground,
      diversityRatio,
    }),
    autoCaptions,
    coachingTipIds: Object.freeze(coachingTipIds),
    synthesizedStyleBinding,
    dnaProfile,
  });
}

export type DialogueSpeechToneKind = "informal" | "polite" | "historical" | "action";

export interface DialogueToneCutInput {
  readonly cutId?: string;
  readonly cutIndex: number;
  readonly speaker?: string;
  readonly dialogue: string;
}

export interface DialogueToneCutResult {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly detectedTone: DialogueSpeechToneKind;
  readonly consistent: boolean;
  readonly suggestionKo: string;
  readonly suggestionEn: string;
}

export interface DialogueToneAuditReport {
  readonly targetTone: DialogueSpeechToneKind;
  readonly consistencyScore: number;
  readonly mismatchCount: number;
  readonly cuts: readonly DialogueToneCutResult[];
  readonly summaryKo: string;
  readonly summaryEn: string;
}

const TONE_LABELS_KO: Readonly<Record<DialogueSpeechToneKind, string>> = Object.freeze({
  informal: "반말",
  polite: "존댓말",
  historical: "사극",
  action: "액션",
});

const TONE_LABELS_EN: Readonly<Record<DialogueSpeechToneKind, string>> = Object.freeze({
  informal: "Casual",
  polite: "Polite",
  historical: "Historical",
  action: "Action",
});

function classifySingleDialogueTone(raw: string): DialogueSpeechToneKind {
  const text = raw.trim();
  if (!text) return "informal";
  if (/하오|하옵|그대|소인|전하|마마|오너라|하였|이옵니다|겠사옵|아뢰오|그리\s*알라|my lord|your highness|thy\b/iu.test(text)) {
    return "historical";
  }
  if (/!{2,}|각오|돌파|지금이다|피해[!.]|막아[!.]|터진다|크악|전력|멈추지\s*마|strike|dodge|brace yourself/iu.test(text) || (text.length <= 14 && /!$/u.test(text))) {
    return "action";
  }
  if (/(습니다|ㅂ니다|세요|세요\?|군요|네요|인가요|신가요|할까요|요)[.!?~…"]*$/u.test(text) || /\b(please|could you|would you|thank you|ma'am|sir)\b/iu.test(text)) {
    return "polite";
  }
  return "informal";
}

function buildToneSuggestion(targetTone: DialogueSpeechToneKind, detectedTone: DialogueSpeechToneKind, consistent: boolean): readonly [string, string] {
  if (consistent) {
    return [`${TONE_LABELS_KO[targetTone]} 톤으로 일관됩니다.`, `Consistent with ${TONE_LABELS_EN[targetTone]} speech tone.`];
  }
  if (targetTone === "polite") {
    return [`${TONE_LABELS_KO[detectedTone]} 문체를 "-요/-습니다" 존댓말 어미로 맞추세요.`, `Shift ${TONE_LABELS_EN[detectedTone]} phrasing to polite register.`];
  }
  if (targetTone === "historical") {
    return [`${TONE_LABELS_KO[detectedTone]} 문체를 "~하오/~이옵니다" 사극 톤으로 다듬으세요.`, `Adjust ${TONE_LABELS_EN[detectedTone]} line into period historical register.`];
  }
  if (targetTone === "action") {
    return [`${TONE_LABELS_KO[detectedTone]} 설명 어조를 짧은 현재형 액션 대사로 압축하세요.`, `Tighten ${TONE_LABELS_EN[detectedTone]} line into punchy action dialogue.`];
  }
  return [`${TONE_LABELS_KO[detectedTone]} 어미를 자연스러운 반말("-어/-지/-야")로 정돈하세요.`, `Adjust ${TONE_LABELS_EN[detectedTone]} ending to casual informal register.`];
}

export function auditDialogueSpeechToneConsistency(
  cuts: readonly DialogueToneCutInput[],
  preferredTone: DialogueSpeechToneKind | "auto" = "auto",
): DialogueToneAuditReport {
  const nonEmptyCuts = cuts.filter((cut) => cut.dialogue.trim().length > 0);
  const detectedPairs = nonEmptyCuts.map((cut) => ({ cut, detected: classifySingleDialogueTone(cut.dialogue) }));

  let resolvedTarget: DialogueSpeechToneKind = preferredTone === "auto" ? "informal" : preferredTone;
  if (preferredTone === "auto" && detectedPairs.length > 0) {
    const counts = new Map<DialogueSpeechToneKind, number>();
    for (const item of detectedPairs) {
      counts.set(item.detected, (counts.get(item.detected) ?? 0) + 1);
    }
    resolvedTarget = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "informal";
  }

  const results: DialogueToneCutResult[] = detectedPairs.map(({ cut, detected }) => {
    const consistent = detected === resolvedTarget;
    const [suggestionKo, suggestionEn] = buildToneSuggestion(resolvedTarget, detected, consistent);
    return Object.freeze({
      cutId: cut.cutId ?? `cut-${cut.cutIndex}`,
      cutIndex: cut.cutIndex,
      detectedTone: detected,
      consistent,
      suggestionKo,
      suggestionEn,
    });
  });

  const mismatchCount = results.filter((item) => !item.consistent).length;
  const consistencyScore = results.length === 0 ? 100 : Math.round(((results.length - mismatchCount) / results.length) * 100);
  const summaryKo =
    mismatchCount === 0
      ? `${TONE_LABELS_KO[resolvedTarget]} 어투 일관성 ${consistencyScore}% · 이탈 컷 없음`
      : `${TONE_LABELS_KO[resolvedTarget]} 기준 이탈 ${mismatchCount}컷 감지 (일치율 ${consistencyScore}%)`;
  const summaryEn =
    mismatchCount === 0
      ? `${TONE_LABELS_EN[resolvedTarget]} dialogue tone consistency ${consistencyScore}% (0 mismatches)`
      : `${mismatchCount} ${TONE_LABELS_EN[resolvedTarget]} tone mismatch(es) found (${consistencyScore}% match)`;

  return Object.freeze({
    targetTone: resolvedTarget,
    consistencyScore,
    mismatchCount,
    cuts: Object.freeze(results),
    summaryKo,
    summaryEn,
  });
}

