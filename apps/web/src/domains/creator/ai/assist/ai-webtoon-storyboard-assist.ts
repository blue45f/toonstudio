/**
 * ai-webtoon-storyboard-assist.ts
 *
 * Claude Messages API(구조화 출력 `assistParse`)와 로컬 결정적 마스터 파이프라인을 결합한
 * 웹툰 스토리보드·대사·아트디렉팅·다국어 식자 통합 AI 보조 도우미 모듈.
 *
 * 특징:
 * 1. 사용자가 등록한 키가 없어도 ToonStudio AI 관리형 경로(서버가 운영 고성능 모델 → 무료 모델 순으로 처리)로
 *    별도 설정 없이 즉시 호출 가능. 키를 등록하면 그 키로 실행한다.
 * 2. Claude 구조화 출력(`AiStoryboardAssistSchema`)으로
 *    - 엔딩 클리프행어 훅 한 줄(`cliffhangerHookLine`)
 *    - 캐릭터 관계성 서브텍스트 대사 리라이팅(`subtextDialogueUpgrade`)
 *    - 리얼드로우형 18~85mm 렌즈·4레이어(선화/밑색/명암/3D) 연출 노트(`cutDirectingNotes`)
 *    - 글로벌 K-웹툰(EN/JA/ES) 말풍선 현지화 코칭(`globalLocalizationNotes`)
 *    을 생성하고 검증한다.
 * 3. 오프라인이거나 네트워크 호출이 불가능한 환경에서는 마스터 파이프라인 기반 결정적 폴백을 반환한다.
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
  runWebtoonStoryboardMasterPipeline,
  type CharacterRelationshipDynamicId,
  type GenvasPosePresetId,
} from "../studio-webtoon-storyboard-pipeline";

import {
  resolveCreatorTaskModelRoute,
  type AssistCreateOptions,
  type AssistCreatorTaskId,
} from "./assist-creator-model-router";
import { estimateStructuredCostCapUsd } from "./assist-feature-cost-cap";
import { describeAssistScript, describeAssistStory, SCRIPT_ONLY_RULE, SCRIPT_READING_RULE } from "./assist-script-context";

import type { ArtDirectorReview } from "./assist-art-director";
import type { LocalizeResultView } from "./assist-localize";
import type Anthropic from "@anthropic-ai/sdk";

export const AI_STORYBOARD_ASSIST_MAX_OUTPUT_TOKENS = 4_000;

export const AiStoryboardAssistSchema = z.object({
  cliffhangerHookLine: z.string(),
  subtextDialogueUpgrade: z.array(
    z.object({
      speaker: z.string(),
      line: z.string(),
      subtextNote: z.string(),
    }),
  ),
  cutDirectingNotes: z.array(
    z.object({
      cutNumber: z.number(),
      lensMm: z.number(),
      poseAndCameraNote: z.string(),
      fourLayerDirective: z.string(),
    }),
  ),
  globalLocalizationNotes: z.array(z.string()),
});

export type AiStoryboardAssistRaw = z.infer<typeof AiStoryboardAssistSchema>;

export interface AiStoryboardAssistInput {
  readonly genre?: string;
  readonly coreConflict?: string;
  readonly scriptText?: string;
  readonly artistLabel?: string;
  readonly triggerWord?: string;
  readonly relationshipDynamic?: CharacterRelationshipDynamicId;
  readonly posePresetId?: GenvasPosePresetId;
  readonly protagonistName?: string;
  readonly partnerName?: string;
}

export interface AiStoryboardAssistView {
  readonly source: "claude-live" | "deterministic-fallback";
  readonly model: string;
  readonly cliffhangerHookLine: string;
  readonly subtextDialogueUpgrade: ReadonlyArray<{
    readonly speaker: string;
    readonly line: string;
    readonly subtextNote: string;
  }>;
  readonly cutDirectingNotes: ReadonlyArray<{
    readonly cutNumber: number;
    readonly lensMm: 18 | 28 | 50 | 85;
    readonly poseAndCameraNote: string;
    readonly fourLayerDirective: string;
  }>;
  readonly globalLocalizationNotes: readonly string[];
  readonly usage: AssistTokenUsage;
  readonly estimatedUsd: number | null;
}

const SYSTEM_PROMPT = [
  "당신은 한국 웹툰 스튜디오의 수석 스토리보드 PD이자 대사 스크립트 닥터입니다.",
  "제작자의 장르·핵심 갈등·대본 초안·화풍 설정을 읽고, 바로 콘티에 옮길 수 있는 연출·대사 보강안을 JSON 객체 하나로 답하세요.",
  "",
  "입력 읽기",
  SCRIPT_READING_RULE,
  "- 대본의 인물 이름·말투와 장르 톤(개그는 개그, 침묵 연출은 침묵)을 지키고, 입력에 없는 인물·과거사·설정을 사실처럼 덧붙이지 마세요.",
  "- 대본이 없으면 핵심 갈등에서 출발한 장면을 제안하되 인물은 '주인공'·'상대'처럼 일반 명칭으로 부르세요.",
  "",
  "필드 규칙",
  "- cliffhangerHookLine: 이번 화 마지막 컷에서 주인공이 직접 말하는 대사 한 줄(60자 이내). 앱이 `주인공: \"…\"` 형식으로 대본에 넣으므로 화자 이름·따옴표·괄호·지문 없이 대사만 쓰세요. 대본의 갈등에서 나온 구체적인 반전이나 질문으로 다음 화를 궁금하게 만드세요.",
  "- subtextDialogueUpgrade: 2~4개. 대본 대사를 그대로 옮기지 말고 고쳐 쓴 대사(line 60자 이내)로, 속마음을 직접 말하지 않는 행간을 살리세요. speaker는 대본 속 이름, subtextNote는 숨은 의도·연기 지시 한 문장(80자 이내). 화면에는 첫 항목만 보이므로 효과가 가장 큰 개선을 맨 앞에 두세요.",
  "- cutDirectingNotes: 대본에서 가장 중요한 비트 2~4컷(엔딩 비트 포함)을 컷 순서대로 고르고 cutNumber는 대본 컷 번호를 쓰세요. lensMm은 18(광각·공간), 28(액션·로우앵글), 50(표준·대화), 85(클로즈업·감정) 중 하나. poseAndCameraNote는 샷 크기·앵글·포즈와 세로 스크롤 화면 배치(120자 이내), fourLayerDirective는 'L1 …/L2 …/L3 …/L4 …' 형식으로 이 컷에만 해당하는 지시(150자 이내). L1 3D·배경, L2 밑색, L3 명암·조명, L4 선화·식자입니다.",
  "- globalLocalizationNotes: 2~3개, 각 120자 이내. 일반적인 글자 팽창률 대신 이 대사의 존댓말·반말, 호칭, 말장난, 효과음, 이름 표기, 일본어 세로쓰기 말풍선처럼 이 작품에 맞는 영어·일본어·스페인어 현지화 포인트를 쓰세요.",
  "- 설명은 간결한 한국어 프로덕션 노트 문체로 쓰고 정해진 글자 수를 넘기지 마세요.",
].join("\n");

function normalizeLensMm(raw: number): 18 | 28 | 50 | 85 {
  if (raw <= 22) return 18;
  if (raw <= 38) return 28;
  if (raw <= 68) return 50;
  return 85;
}

export function buildAiStoryboardAssistRequest(
  model: string,
  input: AiStoryboardAssistInput,
): Anthropic.MessageCreateParamsNonStreaming {
  const userLines = [
    ...describeAssistStory(input),
    ...(input.posePresetId ? [`대표 포즈 프리셋: ${input.posePresetId}`] : []),
    ...describeAssistScript(input.scriptText),
    "",
    "위 설정을 바탕으로 웹툰 스토리보드·대사·4레이어 연출 보강안을 JSON으로 작성해 주세요.",
  ];

  return {
    model,
    max_tokens: AI_STORYBOARD_ASSIST_MAX_OUTPUT_TOKENS,
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: userLines.join("\n") }],
    ...(assistModelSupportsEffort(model) ? { output_config: { effort: "low" as const } } : {}),
  };
}

export function normalizeAiStoryboardAssist(
  raw: AiStoryboardAssistRaw,
  model: string,
  usage: AssistTokenUsage = EMPTY_ASSIST_TOKEN_USAGE,
  source: "claude-live" | "deterministic-fallback" = "claude-live",
): AiStoryboardAssistView {
  const cliffhangerHookLine =
    cleanSingleLineText(raw.cliffhangerHookLine ?? "", 160) ||
    "가장 믿었던 동료의 그림자 속에서 봉인된 진실이 눈을 뜬다.";

  const subtextDialogueUpgrade = (raw.subtextDialogueUpgrade ?? [])
    .slice(0, 4)
    .map((item) => ({
      speaker: cleanSingleLineText(item.speaker ?? "", 40) || "주인공",
      line: cleanSingleLineText(item.line ?? "", 140),
      subtextNote: cleanSingleLineText(item.subtextNote ?? "", 140),
    }))
    .filter((item) => item.line.length > 0);

  const cutDirectingNotes = (raw.cutDirectingNotes ?? []).slice(0, 4).map((item, idx) => ({
    cutNumber: Number.isFinite(item.cutNumber) ? Math.max(1, Math.round(item.cutNumber)) : idx + 1,
    lensMm: normalizeLensMm(item.lensMm),
    poseAndCameraNote: cleanSingleLineText(item.poseAndCameraNote ?? "", 180),
    fourLayerDirective: cleanSingleLineText(item.fourLayerDirective ?? "", 180),
  }));

  const globalLocalizationNotes = (raw.globalLocalizationNotes ?? [])
    .map((note) => cleanSingleLineText(note ?? "", 180))
    .filter(Boolean)
    .slice(0, 3);

  return Object.freeze({
    source,
    model: assistModelInfo(model)?.id ?? model,
    cliffhangerHookLine,
    subtextDialogueUpgrade: Object.freeze(subtextDialogueUpgrade),
    cutDirectingNotes: Object.freeze(cutDirectingNotes),
    globalLocalizationNotes: Object.freeze(globalLocalizationNotes),
    usage,
    estimatedUsd: estimateAssistCostUsd(model, usage)?.usd ?? null,
  });
}

/**
 * 네트워크 호출 없이도 즉시 동작하는 결정적(Deterministic) 스토리보드 보조 코칭 생성기.
 */
export function buildDeterministicStoryboardAssistFallback(
  input: AiStoryboardAssistInput = {},
): AiStoryboardAssistView {
  const master = runWebtoonStoryboardMasterPipeline({
    scriptText: input.scriptText,
    storylineInput: {
      genre: input.genre,
      coreConflict: input.coreConflict,
    },
    relationshipDynamic: input.relationshipDynamic,
    posePresetId: input.posePresetId,
    protagonistName: input.protagonistName,
    partnerName: input.partnerName,
  });

  const raw: AiStoryboardAssistRaw = {
    cliffhangerHookLine: master.storylineArc.nextEpisodeHook,
    subtextDialogueUpgrade: master.dialogueExchange.beats.map((beat) => ({
      speaker: beat.speaker,
      line: beat.text,
      subtextNote: `${master.fabulatorNarrativeChain.relationshipLabel} · SFX(${beat.suggestedSfx})`,
    })),
    cutDirectingNotes: master.enrichedCuts.slice(0, 3).map((item) => ({
      cutNumber: item.cutPlan.cutNumber,
      lensMm: item.productionLayers.lensFocalLengthMm,
      poseAndCameraNote: `${item.cutPlan.shotScale} / ${item.cutPlan.cameraAngle} · ${master.genvasCharacterPoseLock.posePreset.foreshorteningGuide}`,
      fourLayerDirective: item.productionLayers.layers
        .map((l) => `${l.layerLabelKo}(${l.blendMode})`)
        .join(" + "),
    })),
    globalLocalizationNotes: [
      "영문(EN)·스페인어(ES) 번역 시 35~42% 글자 폭 팽창에 대비해 말풍선 좌우 패딩을 확보하세요.",
      "일본어(JA) 라인망가·픽코마 연재용 세로쓰기(타테구미)를 위해 세로 타원형 말풍선 비율을 유지하세요.",
    ],
  };

  return normalizeAiStoryboardAssist(
    raw,
    "claude-haiku-5-5",
    EMPTY_ASSIST_TOKEN_USAGE,
    "deterministic-fallback",
  );
}

export interface RunAiStoryboardAssistOptions {
  readonly route?: Pick<AssistRoute, "apiKey" | "revision" | "model"> | null;
  readonly model?: string;
  readonly signal?: AbortSignal;
  readonly budgetOverride?: boolean;
  readonly fallbackOnError?: boolean;
}

/**
 * Claude 구조화 출력(`assistParse`)을 통해 스토리보드·대사·4레이어 연출 코칭을 실행한다.
 * 등록한 키가 없으면 ToonStudio AI 관리형 경로로 실행하고,
 * `fallbackOnError !== false`이면 오류 시 결정적 폴백으로 안전하게 복구한다.
 */
export async function runAiWebtoonStoryboardAssist(
  input: AiStoryboardAssistInput,
  options: RunAiStoryboardAssistOptions = {},
): Promise<AiStoryboardAssistView> {
  const activeRoute = options.route ?? resolveAssistRoute();
  if (!activeRoute) {
    if (options.fallbackOnError !== false) {
      return buildDeterministicStoryboardAssistFallback(input);
    }
    throw new Error("사용 가능한 Claude 연결이 없어요.");
  }

  const requestedModel = resolveAssistRequestModel(
    options.model,
    activeRoute.model || ASSIST_DEFAULT_MODEL_ID,
  );
  const request = buildAiStoryboardAssistRequest(requestedModel, input);

  try {
    const { message, parsed } = await assistParse(
      activeRoute,
      request,
      AiStoryboardAssistSchema,
      {
        signal: options.signal,
        capUsd: estimateStructuredCostCapUsd({
          model: requestedModel,
          request,
          schema: AiStoryboardAssistSchema,
        }),
        budgetOverride: options.budgetOverride,
      },
    );
    const actualModel = message.model || requestedModel;
    const usage = toAssistTokenUsage(message.usage);
    return normalizeAiStoryboardAssist(parsed, actualModel, usage, "claude-live");
  } catch (error) {
    if (options.fallbackOnError !== false && !options.signal?.aborted) {
      return buildDeterministicStoryboardAssistFallback(input);
    }
    throw error;
  }
}

export interface ArtDirectorLayerActionItem {
  readonly issueId: string;
  readonly targetLayerId: "background-3d" | "base-flat-color" | "cel-shading-light" | "line-art-ink";
  readonly targetLayerLabelKo: string;
  readonly actionSummaryKo: string;
}

/**
 * AI 아트 디렉터(`ArtDirectorReview`)의 이슈 목록을 리얼드로우(RealDraw) 4레이어 공정별 수정 지시로 매핑한다.
 */
export function mapArtDirectorIssuesToProductionLayers(
  review: Pick<ArtDirectorReview, "issues">,
): readonly ArtDirectorLayerActionItem[] {
  return Object.freeze(
    review.issues.map((issue): ArtDirectorLayerActionItem => {
      if (
        issue.category === "perspective" ||
        issue.category === "composition" ||
        issue.category === "pacing"
      ) {
        return {
          issueId: issue.id,
          targetLayerId: "background-3d",
          targetLayerLabelKo: "L1. 3D·배경 카메라 레이어",
          actionSummaryKo: `[${issue.title}] ${issue.fix}`,
        };
      }
      if (issue.category === "color") {
        return {
          issueId: issue.id,
          targetLayerId: "base-flat-color",
          targetLayerLabelKo: "L2. 밑색 분리 레이어 (Flat ID)",
          actionSummaryKo: `[${issue.title}] ${issue.fix}`,
        };
      }
      if (issue.category === "contrast") {
        return {
          issueId: issue.id,
          targetLayerId: "cel-shading-light",
          targetLayerLabelKo: "L3. 명암·조명 레이어 (Shading & Rim)",
          actionSummaryKo: `[${issue.title}] ${issue.fix}`,
        };
      }
      return {
        issueId: issue.id,
        targetLayerId: "line-art-ink",
        targetLayerLabelKo: "L4. 마스터 선화·식자 레이어",
        actionSummaryKo: `[${issue.title}] ${issue.fix}`,
      };
    }),
  );
}

export interface LocalizeWebtoonBubbleHealth {
  readonly totalLines: number;
  readonly mobileSafeLineCount: number;
  readonly mobileOverflowLineIndices: readonly number[];
  readonly readinessScore: number;
}

/**
 * AI 번역·현지화(`LocalizeResultView`) 결과가 모바일 말풍선 가독성 기준(1말풍선 표시폭 56칸 이내)에 적합한지 평가한다.
 */
export function evaluateLocalizeWebtoonBubbleHealth(
  view: Pick<LocalizeResultView, "lines">,
): LocalizeWebtoonBubbleHealth {
  const totalLines = view.lines.length;
  if (totalLines === 0) {
    return Object.freeze({
      totalLines: 0,
      mobileSafeLineCount: 0,
      mobileOverflowLineIndices: Object.freeze([]),
      readinessScore: 100,
    });
  }
  const mobileOverflowLineIndices: number[] = [];
  for (const line of view.lines) {
    const candidate = line.shorter ?? line.translation;
    if ([...candidate].length > 42) {
      mobileOverflowLineIndices.push(line.index);
    }
  }
  const mobileSafeLineCount = totalLines - mobileOverflowLineIndices.length;
  const readinessScore = Math.max(
    0,
    Math.min(100, Math.round((mobileSafeLineCount / totalLines) * 100)),
  );
  return Object.freeze({
    totalLines,
    mobileSafeLineCount,
    mobileOverflowLineIndices: Object.freeze(mobileOverflowLineIndices),
    readinessScore,
  });
}

/* ============================================================================
 * 대본을 읽고 컷 테두리·여백과 손에 쥐는 물건을 제안하는 디렉터
 * ============================================================================ */

export const AssistPanelBorderGutterLockSchema = z.object({
  panelBorderSpecs: z
    .array(
      z.object({
        cutNumber: z.number(),
        frameStyle: z.enum([
          "rectangular-standard",
          "diagonal-slash-cut",
          "frameless-full-bleed",
          "overlapping-inset",
          "shattered-impact-frame",
        ]),
        borderThicknessPx: z.number(),
        diagonalTiltDeg: z.number(),
        popOutBreakthroughElementKo: z.string(),
        gutterHeightPx: z.number(),
        gutterGradientFromHex: z.string(),
        gutterGradientToHex: z.string(),
      }),
    )
    .min(2)
    .max(6),
});

export type AssistPanelBorderGutterLockView = z.infer<typeof AssistPanelBorderGutterLockSchema>;

export const AssistHandPropGripLockSchema = z.object({
  characterName: z.string(),
  propNameKo: z.string(),
  cutGripDirectives: z
    .array(
      z.object({
        cutNumber: z.number(),
        activeHand: z.enum(["right-hand", "left-hand", "two-handed"]),
        thumbAndIndexArticulationKo: z.string(),
      }),
    )
    .max(5),
});

export type AssistHandPropGripLockView = z.infer<typeof AssistHandPropGripLockSchema>;

export interface ScriptDirectorOptions extends AssistCreateOptions {
  readonly route?: AssistRoute | null;
  readonly signal?: AbortSignal;
}

/** 작가의 대본만 보내고 답을 받는다. 답이 없으면 대신 보여 줄 예시가 없으므로 null을 준다. */
async function askScriptDirector<TView>(
  input: AiStoryboardAssistInput,
  options: ScriptDirectorOptions,
  task: { readonly id: AssistCreatorTaskId; readonly schema: z.ZodType<TView>; readonly rules: readonly string[] },
): Promise<TView | null> {
  const activeRoute = options.route ?? resolveAssistRoute();
  if (!activeRoute) return null;
  const taskRoute = resolveCreatorTaskModelRoute(task.id, options);
  const model = resolveAssistRequestModel(taskRoute.model, activeRoute.model || ASSIST_DEFAULT_MODEL_ID);
  const request: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: taskRoute.maxTokens,
    system: [...task.rules, SCRIPT_ONLY_RULE].join("\n"),
    messages: [
      { role: "user", content: [...describeAssistStory(input), ...describeAssistScript(input.scriptText)].join("\n") },
    ],
  };
  try {
    const { parsed } = await assistParse(activeRoute, request, task.schema, {
      signal: options.signal,
      capUsd: estimateStructuredCostCapUsd({ model, request, schema: task.schema }),
    });
    return parsed;
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return null;
  }
}

export function runAssistPanelBorderGutterTensionDirector(
  input: AiStoryboardAssistInput,
  options: ScriptDirectorOptions = {},
): Promise<AssistPanelBorderGutterLockView | null> {
  return askScriptDirector(input, options, {
    id: "production:panel-border-gutter-tension-lock",
    schema: AssistPanelBorderGutterLockSchema,
    rules: [
      "당신은 한국 웹툰 연출 감독입니다. 대본에서 가장 긴장되는 컷과 그 앞뒤 컷을 2~4개 골라 컷 테두리와 여백을 JSON으로 정하세요.",
      "- 컷마다 테두리 모양, 두께(px), 기울기(도), 다음 컷까지의 여백(px)과 여백 색(위·아래 HEX)을 정하고, cutNumber는 대본의 컷 번호를 쓰세요.",
      "- 컷 밖으로 나오는 요소가 없으면 popOutBreakthroughElementKo를 빈 문자열로 두고, 잔잔한 장면에는 네모난 컷을 그대로 쓰세요.",
    ],
  });
}

export function runAssistHandPropGripAnatomyDirector(
  input: AiStoryboardAssistInput,
  options: ScriptDirectorOptions = {},
): Promise<AssistHandPropGripLockView | null> {
  return askScriptDirector(input, options, {
    id: "production:hand-prop-grip-anatomy-continuity-lock",
    schema: AssistHandPropGripLockSchema,
    rules: [
      "당신은 한국 웹툰 작화 감독입니다. 대본에서 인물이 손에 쥐는 물건을 하나 고르고, 그 물건이 나오는 컷마다 어느 손으로 어떻게 쥐는지 JSON으로 정하세요.",
      "- thumbAndIndexArticulationKo에는 엄지와 나머지 손가락의 자리를 한 문장으로 쓰고, cutNumber는 대본의 컷 번호를 쓰세요.",
      "- 이야기에서 손을 바꾸지 않았으면 모든 컷에서 같은 손을 쓰세요.",
      "- 손에 쥐는 물건이 대본에 없으면 propNameKo를 빈 문자열로, cutGripDirectives를 빈 배열로 답하세요.",
    ],
  });
}
