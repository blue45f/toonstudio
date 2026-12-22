/**
 * ai-creator-domain-assist.ts
 *
 * Phase 3 크리에이터 핵심 도메인(캐릭터 캐논 · 프롬프트 증강 · 2D 셀 음영/조명 · 말투 지문 OOC 교정)
 * Claude 구조화 출력(`assistParse`) 및 로컬 결정적 폴백 통합 엔진.
 */
import { z } from "zod";

import {
  ASSIST_DEFAULT_MODEL_ID,
  assistModelInfo,
  assistModelSupportsEffort,
  EMPTY_ASSIST_TOKEN_USAGE,
  estimateAssistCostUsd,
  type AssistTokenUsage,
} from "@/shared/ai/assist/assist-models";
import { resolveAssistRequestModel } from "@/shared/ai/assist/assist-protocol";
import { resolveAssistRoute, type AssistRoute } from "@/shared/ai/assist/assist-route";
import { cleanSingleLineText } from "@/shared/ai/assist/assist-text";
import { assistParse } from "@/shared/ai/assist/assist-transport";
import { toAssistTokenUsage } from "@/shared/ai/assist/assist-usage-meter";

import {
  CANON_APPEARANCE_MAX,
  CANON_OUTFIT_MAX,
  CANON_TAG_MAX,
  normalizeCanonTags,
} from "../canon/studio-character-canon";
import {
  StudioAiPromptEnhancer,
  type EnhancedPromptResult,
  type PromptEnhancementOptions,
  type PromptGenreHint,
} from "../studio-ai-prompt-enhancer";
import {
  StudioAiShadingAssistEngine,
  type ComputedShadingParams,
  type LightSourceConfig,
} from "../studio-ai-shading-assist";

import { estimateStructuredCostCapUsd } from "./assist-feature-cost-cap";
import { clampInt, type RunWebtoonProductionAssistOptions } from "./assist-webtoon-production-schemas";

import type Anthropic from "@anthropic-ai/sdk";

const MAX_OUTPUT_TOKENS = 3_200;

function resolveActiveAssistRoute(
  explicit?: Pick<AssistRoute, "apiKey" | "revision" | "model"> | null,
): Pick<AssistRoute, "apiKey" | "revision" | "model"> | null {
  // 등록한 키가 없으면 관리형 경로(ToonStudio AI)가 돌아오므로 항상 실행할 경로가 있다.
  return explicit ?? resolveAssistRoute();
}

function safeHex(raw: string, fallback: string): string {
  const cleaned = raw.trim();
  return /^#[0-9A-Fa-f]{6}$/u.test(cleaned) ? cleaned.toUpperCase() : fallback;
}

// ── 1. 캐릭터 캐논 시트 AI 아키텍트 (`runAssistCharacterCanonArchitect`) ───────────────

export const AssistCharacterCanonArchitectSchema = z.object({
  appearanceKo: z.string(),
  outfitKo: z.string(),
  traitTags: z.array(z.string()),
  englishPromptLockTokens: z.string(),
  negativeDriftTokens: z.string(),
  speechStyleSummaryKo: z.string(),
});

export interface CharacterCanonArchitectInput {
  readonly name: string;
  readonly genre?: string;
  readonly roleArchetype?: string;
  readonly roughNotes?: string;
  readonly existingTags?: readonly string[];
}

export interface CharacterCanonArchitectView {
  readonly source: "claude-live" | "deterministic-fallback";
  readonly model: string;
  readonly appearanceKo: string;
  readonly outfitKo: string;
  readonly traitTags: readonly string[];
  readonly englishPromptLockTokens: string;
  readonly negativeDriftTokens: string;
  readonly speechStyleSummaryKo: string;
  readonly usage: AssistTokenUsage;
  readonly estimatedUsd: number | null;
}

/** 편집기가 태그 칸을 결과로 통째로 바꾸므로 작가 태그를 종류와 상관없이 앞에 두고 새 태그는 뒤에 붙인다(저장 규칙과 같은 정규화). */
const mergeCanonTraitTags = (existing: readonly string[], added: readonly string[]): readonly string[] =>
  Object.freeze(normalizeCanonTags([...existing, ...added].map((tag) => cleanSingleLineText(tag, CANON_TAG_MAX))));

export function buildDeterministicCharacterCanonView(
  input: CharacterCanonArchitectInput,
): CharacterCanonArchitectView {
  const name = cleanSingleLineText(input.name || "유진", 40) || "유진";
  const genre = cleanSingleLineText(input.genre ?? "로맨스 판타지", 40) || "로맨스 판타지";
  const notes = cleanSingleLineText(input.roughNotes ?? "", 160);
  const baseTags =
    input.existingTags && input.existingTags.length > 0
      ? mergeCanonTraitTags(input.existingTags, [])
      : ["냉철한 눈매", "은발 레이어드 컷", "왼쪽 눈 밑 점", "슬림한 실루엣"];

  return Object.freeze({
    source: "deterministic-fallback",
    model: "claude-haiku-5-5",
    appearanceKo:
      `${name} — ${genre} 화풍의 날카롭고 정교한 이목구비, 빛을 받으면 푸른빛이 감도는 칠흑색 눈동자, 귀를 살짝 덮는 레이어드 헤어스타일과 균형 잡힌 8등신 웹툰 프로포션.${notes ? ` (${notes})` : ""}`.slice(
        0,
        CANON_APPEARANCE_MAX,
      ),
    outfitKo:
      "짙은 네이비 하이칼라 롱코트, 은장식 견장과 버클 벨트, 크림색 드레스 셔츠와 가죽 장갑".slice(
        0,
        CANON_OUTFIT_MAX,
      ),
    traitTags: Object.freeze(baseTags),
    englishPromptLockTokens:
      "consistent character sheet, sharp manhwa lineart, deep navy high-collar coat, silver shoulder epaulettes, piercing dark-blue iris, mole under left eye",
    negativeDriftTokens:
      "inconsistent hair color, missing mole, asymmetrical eyes, 3d plastic skin, extra fingers, blurry costume ornaments",
    speechStyleSummaryKo: "감정을 절제한 단문 위주 반말·하대체, 위기 상황일수록 어조가 차분해지는 스타일",
    usage: EMPTY_ASSIST_TOKEN_USAGE,
    estimatedUsd: null,
  });
}

export async function runAssistCharacterCanonArchitect(
  input: CharacterCanonArchitectInput,
  options: RunWebtoonProductionAssistOptions = {},
): Promise<CharacterCanonArchitectView> {
  const activeRoute = resolveActiveAssistRoute(options.route);
  if (!activeRoute) {
    if (options.fallbackOnError !== false) return buildDeterministicCharacterCanonView(input);
    throw new Error("사용 가능한 Claude 연결이 없어요.");
  }
  const requestedModel = resolveAssistRequestModel(
    options.model,
    activeRoute.model || ASSIST_DEFAULT_MODEL_ID,
  );
  const request: Anthropic.MessageCreateParamsNonStreaming = {
    model: requestedModel,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: [
      {
        type: "text",
        text: [
          "당신은 웹툰 캐릭터 캐논 시트(Character Canon Sheet) 디렉터입니다. 작가·어시스턴트·이미지 생성이 매 컷 같은 얼굴·머리·체형·의상을 그리도록 작가 입력을 고정 기준으로 정리해 JSON으로 답하세요. 외모·의상·태그는 편집기 칸을 그대로 바꾸고 영문 고정 토큰·말투 가이드는 참고 상자에 보이므로 아래 분량을 지키세요.",
          "- 작가 메모·기존 태그의 사실(나이·성별·체형·머리·눈·점/흉터/문신과 좌우 위치·의상·소품)은 빠뜨리거나 바꾸지 마세요. 빈 부분만 인물의 시대·배경·나이에 맞게 하나로 확정해 채우고('A 또는 B' 같은 선택지 금지), 입력에 없는 흉터·문신·과거사·관계는 지어내지 마세요.",
          "- 장르·역할이 '미지정'이면 메모에서 시대·배경을 추론하고, 메모와 어울리지 않는 장르 분위기나 미형 프로포션을 덧씌우지 마세요.",
          `- appearanceKo(보통 600자 이내, 작가 메모의 외모 글이 더 길면 사실을 줄이지 말고 ${CANON_APPEARANCE_MAX}자까지): 분위기 수식어 대신 그릴 수 있는 사실 — 나이대·키·등신·체형, 머리색·길이·스타일, 눈 색·모양, 점·흉터 위치(캐릭터 기준 왼쪽/오른쪽), 피부 톤.`,
          `- outfitKo(보통 300자 이내, 작가 메모의 의상 글이 더 길면 사실을 줄이지 말고 ${CANON_OUTFIT_MAX}자까지): 기본 의상 한 벌의 구성·색·소재와 장신구·소지품 위치.`,
          "- traitTags(12개 이내): 기존 태그는 종류와 상관없이 고치지 말고 모두 그대로 앞에 두고, 그 뒤에 그릴 수 있는 시각 식별 태그(각 15자 이내 명사구)를 더해 4개 이상이 되게 하세요. 새로 더하는 태그에는 기존 태그와 겹치거나 성격·역할·장르를 나타내는 것을 넣지 마세요.",
          "- englishPromptLockTokens: 위 외모·의상을 옮긴 영어 이미지 생성 토큰 10~14개(각 2~4단어)를 쉼표로 구분해 공백 포함 280자 이내로, 정체성 핵심(나이·체형·머리·눈·흉터) → 의상 순서로 쓰세요.",
          "- negativeDriftTokens: 이 캐릭터에게 생기기 쉬운 작화 이탈(머리·눈 색 변화, 흉터·점 누락이나 좌우 반전, 나이·체형 변화, 의상 색 변화)을 막는 영어 토큰 8~12개를 쉼표로 구분해 240자 이내로 쓰세요.",
          "- speechStyleSummaryKo(150자 이내): 기본 높임 수준(반말·해요체·하십시오체 등 하나)과 문장 길이·말버릇을 담은 말투 가이드.",
        ].join("\n"),
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      {
        role: "user",
        content: [
          `캐릭터 이름: ${cleanSingleLineText(input.name || "유진", 40)}`,
          `장르: ${cleanSingleLineText(input.genre ?? "", 40) || "미지정(작가 메모에서 추론)"}`,
          `역할 아키타입: ${cleanSingleLineText(input.roleArchetype ?? "", 40) || "미지정(작가 메모에서 추론)"}`,
          // 편집기는 '외모 칸 / 의상 칸'을 보내고 결과로 두 칸을 통째로 바꾸므로, 칸 내용이 잘려 지어낸 값으로 덮이지 않게 두 칸 상한만큼 받는다.
          ...(input.roughNotes
            ? [`작가 메모: ${cleanSingleLineText(input.roughNotes, CANON_APPEARANCE_MAX + CANON_OUTFIT_MAX + 3)}`]
            : []),
          ...(input.existingTags?.length
            ? [`기존 태그: ${mergeCanonTraitTags(input.existingTags, []).join(", ")}`]
            : []),
          "",
          "위 캐릭터의 웹툰 캐논 시트를 JSON으로 완성해 주세요.",
        ].join("\n"),
      },
    ],
    ...(assistModelSupportsEffort(requestedModel) ? { output_config: { effort: "low" as const } } : {}),
  };

  try {
    const { message, parsed } = await assistParse(
      activeRoute,
      request,
      AssistCharacterCanonArchitectSchema,
      {
        signal: options.signal,
        capUsd: estimateStructuredCostCapUsd({
          model: requestedModel,
          request,
          schema: AssistCharacterCanonArchitectSchema,
        }),
        budgetOverride: options.budgetOverride,
      },
    );
    const actualModel = message.model || requestedModel;
    const usage = toAssistTokenUsage(message.usage);
    return Object.freeze({
      source: "claude-live",
      model: assistModelInfo(actualModel)?.id ?? actualModel,
      appearanceKo: cleanSingleLineText(parsed.appearanceKo, CANON_APPEARANCE_MAX),
      outfitKo: cleanSingleLineText(parsed.outfitKo, CANON_OUTFIT_MAX),
      traitTags: mergeCanonTraitTags(input.existingTags ?? [], parsed.traitTags ?? []),
      englishPromptLockTokens: cleanSingleLineText(parsed.englishPromptLockTokens, 320),
      negativeDriftTokens: cleanSingleLineText(parsed.negativeDriftTokens, 260),
      speechStyleSummaryKo: cleanSingleLineText(parsed.speechStyleSummaryKo, 160),
      usage,
      estimatedUsd: estimateAssistCostUsd(actualModel, usage)?.usd ?? null,
    });
  } catch (error) {
    if (options.fallbackOnError !== false && !options.signal?.aborted) {
      return buildDeterministicCharacterCanonView(input);
    }
    throw error;
  }
}

// ── 2. 웹툰 프롬프트 증강 & 카메라/조명 앵커 생성기 (`runAssistPromptEnhancer`) ─────────

export const AssistPromptEnhancerSchema = z.object({
  detectedGenre: z.enum(["action", "romance", "fantasy", "slice-of-life", "horror"]),
  enhancedPositivePrompt: z.string(),
  recommendedNegativePrompt: z.string(),
  cameraAndLensTag: z.string(),
  lightingAndColorTag: z.string(),
  keywordsAdded: z.array(z.string()),
});

export interface AssistEnhancedPromptView extends EnhancedPromptResult {
  readonly source: "claude-live" | "deterministic-fallback";
  readonly model: string;
  readonly cameraAndLensTag: string;
  readonly lightingAndColorTag: string;
  readonly usage: AssistTokenUsage;
  readonly estimatedUsd: number | null;
}

export function buildDeterministicEnhancedPromptView(
  rawPrompt: string,
  options: PromptEnhancementOptions = {},
): AssistEnhancedPromptView {
  const enhancer = new StudioAiPromptEnhancer();
  const base = enhancer.enhance(rawPrompt, options);
  return Object.freeze({
    ...base,
    source: "deterministic-fallback",
    model: "claude-haiku-5-5",
    cameraAndLensTag: "35mm cinematic webtoon framing, clean vertical scroll composition",
    lightingAndColorTag: "L3 multiply cel shading 60%, crisp rim light highlight, color-hold ink lineart",
    usage: EMPTY_ASSIST_TOKEN_USAGE,
    estimatedUsd: null,
  });
}

export async function runAssistPromptEnhancer(
  rawPrompt: string,
  enhanceOptions: PromptEnhancementOptions = {},
  runOptions: RunWebtoonProductionAssistOptions = {},
): Promise<AssistEnhancedPromptView> {
  const activeRoute = resolveActiveAssistRoute(runOptions.route);
  if (!activeRoute) {
    if (runOptions.fallbackOnError !== false) {
      return buildDeterministicEnhancedPromptView(rawPrompt, enhanceOptions);
    }
    throw new Error("사용 가능한 Claude 연결이 없어요.");
  }
  const requestedModel = resolveAssistRequestModel(
    runOptions.model,
    activeRoute.model || ASSIST_DEFAULT_MODEL_ID,
  );
  const request: Anthropic.MessageCreateParamsNonStreaming = {
    model: requestedModel,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: [
      {
        type: "text",
        text: "당신은 K-웹툰 작화·연출 전문 프롬프트 엔지니어입니다. 사용자의 한글/영문 장면 설명을 분석해 장르(action/romance/fantasy/slice-of-life/horror)를 판별하고, 고해상도 웹툰 생성에 최적화된 영문+한글 포지티브 프롬프트(enhancedPositivePrompt), 네거티브 프롬프트(recommendedNegativePrompt), 카메라·렌즈 태그(cameraAndLensTag), 4레이어 조명·채색 태그(lightingAndColorTag), 추가된 핵심 키워드 배열(keywordsAdded)을 JSON으로 반환하세요.",
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      {
        role: "user",
        content: [
          `원본 장면 입력: ${cleanSingleLineText(rawPrompt, 500) || "달빛 아래 검을 뽑는 주인공"}`,
          ...(enhanceOptions.genre ? [`지정 장르 힌트: ${enhanceOptions.genre}`] : []),
          "",
          "위 웹툰 장면을 위한 구조화 프롬프트 증강 결과를 JSON으로 생성해 주세요.",
        ].join("\n"),
      },
    ],
    ...(assistModelSupportsEffort(requestedModel) ? { output_config: { effort: "low" as const } } : {}),
  };

  try {
    const { message, parsed } = await assistParse(
      activeRoute,
      request,
      AssistPromptEnhancerSchema,
      {
        signal: runOptions.signal,
        capUsd: estimateStructuredCostCapUsd({
          model: requestedModel,
          request,
          schema: AssistPromptEnhancerSchema,
        }),
        budgetOverride: runOptions.budgetOverride,
      },
    );
    const actualModel = message.model || requestedModel;
    const usage = toAssistTokenUsage(message.usage);
    const detectedGenre: PromptGenreHint = enhanceOptions.genre ?? parsed.detectedGenre;
    return Object.freeze({
      source: "claude-live",
      model: assistModelInfo(actualModel)?.id ?? actualModel,
      originalInput: rawPrompt.trim(),
      detectedGenre,
      enhancedPositivePrompt: cleanSingleLineText(parsed.enhancedPositivePrompt, 600),
      recommendedNegativePrompt: cleanSingleLineText(parsed.recommendedNegativePrompt, 400),
      cameraAndLensTag: cleanSingleLineText(parsed.cameraAndLensTag, 180),
      lightingAndColorTag: cleanSingleLineText(parsed.lightingAndColorTag, 180),
      keywordsAdded: Object.freeze(
        (parsed.keywordsAdded ?? [])
          .map((k) => cleanSingleLineText(k, 50))
          .filter(Boolean)
          .slice(0, 12),
      ),
      usage,
      estimatedUsd: estimateAssistCostUsd(actualModel, usage)?.usd ?? null,
    });
  } catch (error) {
    if (runOptions.fallbackOnError !== false && !runOptions.signal?.aborted) {
      return buildDeterministicEnhancedPromptView(rawPrompt, enhanceOptions);
    }
    throw error;
  }
}

// ── 3. 장면 맥락 기반 2단 셀 음영 & 림라이트 디렉터 (`runAssistSceneShadingDirector`) ────

export const AssistSceneShadingSchema = z.object({
  shadow1ColorHex: z.string(),
  shadow2ColorHex: z.string(),
  rimLightColorHex: z.string(),
  colorHoldInkHex: z.string(),
  subsurfaceScatterHex: z.string(),
  shadow1OpacityPct: z.number(),
  shadow2OpacityPct: z.number(),
  coloristCoachingKo: z.string(),
  promptInstruction: z.string(),
});

export interface AssistSceneShadingView extends ComputedShadingParams {
  readonly source: "claude-live" | "deterministic-fallback";
  readonly model: string;
  readonly colorHoldInkHex: string;
  readonly subsurfaceScatterHex: string;
  readonly coloristCoachingKo: string;
  readonly usage: AssistTokenUsage;
  readonly estimatedUsd: number | null;
}

export function buildDeterministicSceneShadingView(
  config: LightSourceConfig,
): AssistSceneShadingView {
  const engine = new StudioAiShadingAssistEngine();
  const base = engine.compute(config);
  return Object.freeze({
    ...base,
    source: "deterministic-fallback",
    model: "claude-haiku-5-5",
    colorHoldInkHex: "#2E1035",
    subsurfaceScatterHex: "#FB7185",
    coloristCoachingKo:
      "1단 셀 음영(Multiply)과 피부 경계면에 얇은 서브서피스 스캐터링(채도 높은 코랄/버건디 보더)을 넣으면 웹툰 작화 밀도가 살아나요.",
    usage: EMPTY_ASSIST_TOKEN_USAGE,
    estimatedUsd: null,
  });
}

export async function runAssistSceneShadingDirector(
  config: LightSourceConfig,
  sceneDescriptionKo = "",
  runOptions: RunWebtoonProductionAssistOptions = {},
): Promise<AssistSceneShadingView> {
  const activeRoute = resolveActiveAssistRoute(runOptions.route);
  if (!activeRoute) {
    if (runOptions.fallbackOnError !== false) return buildDeterministicSceneShadingView(config);
    throw new Error("사용 가능한 Claude 연결이 없어요.");
  }
  const requestedModel = resolveAssistRequestModel(
    runOptions.model,
    activeRoute.model || ASSIST_DEFAULT_MODEL_ID,
  );
  const base = new StudioAiShadingAssistEngine().compute(config);
  const request: Anthropic.MessageCreateParamsNonStreaming = {
    model: requestedModel,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: [
      {
        type: "text",
        text: "당신은 웹툰 채색·조명 디렉터입니다. 광원 방향·강도·색온도와 장면 설명을 바탕으로 1단 셀 음영(shadow1ColorHex), 2단 심층 암부(shadow2ColorHex), 역광 림라이트(rimLightColorHex), 선화 색트랩(colorHoldInkHex), 피부 경계 투과광(subsurfaceScatterHex)의 #RRGGBB HEX 코드와 불투명도(%), 채색 코칭(coloristCoachingKo)을 JSON으로 설계하세요.",
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      {
        role: "user",
        content: [
          `광원 방향: ${config.direction}, 강도: ${config.intensityPercent}%, 소프트니스: ${config.softnessPercent}%, 색온도 프리셋: ${config.temperature}, 림라이트 활성: ${config.enableRimLight}`,
          ...(sceneDescriptionKo ? [`장면 분위기 설명: ${cleanSingleLineText(sceneDescriptionKo, 300)}`] : []),
          "",
          "위 웹툰 컷의 2단 셀 음영 및 선화 색트랩 팔레트를 JSON으로 추천해 주세요.",
        ].join("\n"),
      },
    ],
    ...(assistModelSupportsEffort(requestedModel) ? { output_config: { effort: "low" as const } } : {}),
  };

  try {
    const { message, parsed } = await assistParse(
      activeRoute,
      request,
      AssistSceneShadingSchema,
      {
        signal: runOptions.signal,
        capUsd: estimateStructuredCostCapUsd({
          model: requestedModel,
          request,
          schema: AssistSceneShadingSchema,
        }),
        budgetOverride: runOptions.budgetOverride,
      },
    );
    const actualModel = message.model || requestedModel;
    const usage = toAssistTokenUsage(message.usage);
    return Object.freeze({
      ...base,
      source: "claude-live",
      model: assistModelInfo(actualModel)?.id ?? actualModel,
      shadow1ColorHex: safeHex(parsed.shadow1ColorHex, base.shadow1ColorHex),
      shadow2ColorHex: safeHex(parsed.shadow2ColorHex, base.shadow2ColorHex),
      rimLightColorHex: safeHex(parsed.rimLightColorHex, base.rimLightColorHex ?? "#38BDF8"),
      colorHoldInkHex: safeHex(parsed.colorHoldInkHex, "#2E1035"),
      subsurfaceScatterHex: safeHex(parsed.subsurfaceScatterHex, "#FB7185"),
      shadow1Opacity: Number((clampInt(parsed.shadow1OpacityPct, 10, 90, 35) / 100).toFixed(2)),
      shadow2Opacity: Number((clampInt(parsed.shadow2OpacityPct, 15, 95, 60) / 100).toFixed(2)),
      coloristCoachingKo: cleanSingleLineText(parsed.coloristCoachingKo, 220),
      promptInstruction: cleanSingleLineText(parsed.promptInstruction, 240) || base.promptInstruction,
      usage,
      estimatedUsd: estimateAssistCostUsd(actualModel, usage)?.usd ?? null,
    });
  } catch (error) {
    if (runOptions.fallbackOnError !== false && !runOptions.signal?.aborted) {
      return buildDeterministicSceneShadingView(config);
    }
    throw error;
  }
}
