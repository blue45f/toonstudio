import {
  nextUtcMidnightMs,
  parseSafetyCutoffRatio,
  utcDayString,
} from "./openai-assist/studio-free-ai-provider-catalog";
import { buildLocalGpuHandoffPlan } from "./studio-credit-cascade-local-gpu";
import { planCreditCascadeRoute } from "./studio-credit-cascade-planner";
import {
  CREDIT_CASCADE_CLOUD_POOL_ORDER,
  type CreditCascadeCloudPoolId,
  type CreditCascadePlanInput,
  type CreditCascadePlanResult,
  type CreditCascadeTaskKind,
  type LocalGpuHandoffReasonCode,
  type UserByokDescriptorInput,
  type UserByokProviderId,
} from "./studio-credit-cascade-types";
import {
  buildStageBatchApiPlan,
  computePromptCachingMetrics,
  computeStageEffectiveMultiplier,
} from "./studio-cross-model-caching";
import {
  DEFAULT_CHARACTER_SHEET_TOKENS,
  DEFAULT_CUT_COUNT,
  DEFAULT_GLOSSARY_OR_STYLE_TOKENS,
  DEFAULT_PER_CUT_DYNAMIC_TOKENS,
  DEFAULT_STORY_BIBLE_TOKENS,
  OPENAI_CROSS_CHECK_FLAGSHIP_MODEL,
  round2,
  uniqueOrderedLanguages,
  type AnthropicDirectingModel,
  type CrossModelPipelineMode,
  type CrossModelPipelinePlanInput,
  type CrossModelPipelinePlanOptions,
  type CrossModelPipelinePlanResult,
  type CrossModelStageId,
  type CrossModelStagePlan,
  type CrossModelWorkflow,
  type GeminiVisionAuditModel,
} from "./studio-cross-model-types";

interface WorkflowStageBlueprint {
  readonly workflowLabelKo: string;
  readonly defaultAsyncBatch: boolean;
  readonly defaultPreferFable: boolean;
  readonly defaultLanguages: readonly string[];
  readonly stage1: {
    readonly titleKo: string;
    readonly objectiveKo: string;
    readonly taskKind: CreditCascadeTaskKind;
    readonly cachedArtifactsKo: readonly string[];
    readonly batchJobKind: string;
  };
  readonly stage2: {
    readonly titleKo: string;
    readonly objectiveKo: string;
    readonly taskKind: CreditCascadeTaskKind;
    readonly cachedArtifactsKo: readonly string[];
    readonly batchJobKind: string;
  };
  readonly stage3: {
    readonly titleKo: string;
    readonly objectiveKo: string;
    readonly taskKind: CreditCascadeTaskKind;
    readonly cachedArtifactsKo: readonly string[];
    readonly batchJobKind: string;
  };
}

const WORKFLOW_BLUEPRINTS: Readonly<Record<CrossModelWorkflow, WorkflowStageBlueprint>> = {
  "episode-directing": {
    workflowLabelKo: "회차 연출 · 컷 리듬 교차 디렉팅",
    defaultAsyncBatch: true,
    defaultPreferFable: false,
    defaultLanguages: ["ko"],
    stage1: {
      titleKo: "1단계 · 창작 연출 및 감정 뉘앙스 디렉팅",
      objectiveKo: "스토리 바이블과 캐릭터 성격을 유지하며 회차 감정선·대사 호흡·클리프행어 컷 구성을 설계해요.",
      taskKind: "comic-director",
      cachedArtifactsKo: ["스토리 바이블(세계관·금기)", "캐릭터 시트(말투·관계도)", "회차 연출 규칙"],
      batchJobKind: "episode-creative-directing-batch",
    },
    stage2: {
      titleKo: "2단계 · 구조·타이밍 교차 검증 및 배치 정규화",
      objectiveKo: "컷 간 스크롤 호흡, 대사 길이 제한, JSON 콘티 스키마 정합성을 독립 모델로 교차 검증해요.",
      taskKind: "comic-director",
      cachedArtifactsKo: ["연출 스키마 규격", "회차 템포 기준표"],
      batchJobKind: "episode-structure-timing-batch",
    },
    stage3: {
      titleKo: "3단계 · 시선 흐름 및 말풍선 겹침 시각 검수",
      objectiveKo: "렌더된 컷 이미지에서 시선 동선 끊김, 말풍선·캐릭터 얼굴 겹침, 여백 리듬을 시각 점검해요.",
      taskKind: "vision",
      cachedArtifactsKo: ["시선 동선 루브릭", "말풍선 안전 여백 기준"],
      batchJobKind: "episode-cut-visual-qa-batch",
    },
  },
  "dialogue-localization": {
    workflowLabelKo: "다국어 대사 현지화 · 말풍선 적합성 교차 검수",
    defaultAsyncBatch: true,
    defaultPreferFable: true,
    defaultLanguages: ["ko", "en", "ja"],
    stage1: {
      titleKo: "1단계 · 캐릭터 말투·문화 뉘앙스 초역 디렉팅",
      objectiveKo: "캐릭터별 어미·호칭·관계 거리를 살려 직역투 없는 현지화 대사를 생성해요.",
      taskKind: "creative-assist",
      cachedArtifactsKo: ["작품 용어집(Glossary)", "캐릭터 말투 시트", "스토리 바이블"],
      batchJobKind: "dialogue-nuance-translation-batch",
    },
    stage2: {
      titleKo: "2단계 · 다국어 일괄 배치 용어·말풍선 길이 교차 검수",
      objectiveKo: "언어별 용어 통일성, 말풍선 글자 수 상한, 문화권 금기 표현을 비동기 50% 할인 배치로 일괄 검증해요.",
      taskKind: "creative-assist",
      cachedArtifactsKo: ["다국어 용어집", "말풍선 글자 수 규격"],
      batchJobKind: "episode-multilingual-localization-batch",
    },
    stage3: {
      titleKo: "3단계 · 식자 오버플로 및 말풍선 겹침 시각 검수",
      objectiveKo: "현지화 텍스트가 말풍선 경계를 넘치거나 효과음·인물 표정을 가리지 않는지 시각 확인해요.",
      taskKind: "vision",
      cachedArtifactsKo: ["다국어 식자 안전 영역 기준"],
      batchJobKind: "localized-lettering-visual-qa-batch",
    },
  },
  "cut-continuity-qa": {
    workflowLabelKo: "컷 연속성 · 스토리 바이블 모순 교차 QA",
    defaultAsyncBatch: true,
    defaultPreferFable: false,
    defaultLanguages: ["ko"],
    stage1: {
      titleKo: "1단계 · 서사 복선·감정 연속성 심층 점검",
      objectiveKo: "이전 회차 사건과 캐릭터 감정·기억 모순, 설정 충돌을 스토리 바이블 대조로 탐지해요.",
      taskKind: "comic-director",
      cachedArtifactsKo: ["스토리 바이블", "누적 회차 요약", "캐릭터 상태 시트"],
      batchJobKind: "story-bible-continuity-audit-batch",
    },
    stage2: {
      titleKo: "2단계 · 컷 번호·소품·시간선 체크리스트 교차 검증",
      objectiveKo: "장면 전환 시간선, 의상·소품 체크리스트, 컷 번호 누락을 구조화 배치로 대조해요.",
      taskKind: "chat",
      cachedArtifactsKo: ["소품·의상 체크리스트", "장면 시간선 규격"],
      batchJobKind: "continuity-checklist-batch",
    },
    stage3: {
      titleKo: "3단계 · 컷 간 작화·좌우 반전·시선 흐름 시각 QA",
      objectiveKo: "연속 컷 사이 소품 누락, 180도 시선 축 위반, 말풍선 꼬리 방향 오류를 시각 검수해요.",
      taskKind: "vision",
      cachedArtifactsKo: ["캐릭터 외형 참조 가이드", "시선 축 점검 루브릭"],
      batchJobKind: "cut-visual-eyeflow-qa-batch",
    },
  },
  "promo-storyboard": {
    workflowLabelKo: "홍보 숏폼 · 티저 스토리보드 교차 제작",
    defaultAsyncBatch: true,
    defaultPreferFable: true,
    defaultLanguages: ["ko", "en"],
    stage1: {
      titleKo: "1단계 · 초반 3초 후킹 카피·감정 클라이맥스 콘티 연출",
      objectiveKo: "작품 핵심 갈등을 짧은 숏폼 훅과 감정 절정 컷 시퀀스로 압축 연출해요.",
      taskKind: "creative-assist",
      cachedArtifactsKo: ["스토리 바이블", "작품 톤앤매너 시트", "주요 명대사 모음"],
      batchJobKind: "promo-hook-storyboard-batch",
    },
    stage2: {
      titleKo: "2단계 · 초 단위 컷 타이밍·자막 읽기 속도(CPS) 교차 검증",
      objectiveKo: "15초·30초·60초 규격별 컷 체류 시간, 자막 읽기 속도, 다국어 프로모 카피를 배치 검증해요.",
      taskKind: "creative-assist",
      cachedArtifactsKo: ["숏폼 플랫폼별 안전 규격", "자막 읽기 속도 기준"],
      batchJobKind: "promo-storyboard-variation-batch",
    },
    stage3: {
      titleKo: "3단계 · 썸네일 시선 집중도 및 UI 안전 영역 시각 검수",
      objectiveKo: "모바일 세로 화면 하단 UI·자막 겹침 여부와 썸네일 첫인상 시선 집중도를 시각 검증해요.",
      taskKind: "vision",
      cachedArtifactsKo: ["모바일 숏폼 UI 안전 영역 가이드"],
      batchJobKind: "promo-thumbnail-visual-qa-batch",
    },
  },
};

function reorderByokForStage(
  stagePreferredProvider: UserByokProviderId,
  providers?: readonly UserByokProviderId[],
  descriptors?: readonly UserByokDescriptorInput[],
): {
  readonly userByokProviders?: readonly UserByokProviderId[];
  readonly userByokDescriptors?: readonly UserByokDescriptorInput[];
} {
  let nextProviders = providers;
  if (providers?.length && providers.includes(stagePreferredProvider)) {
    nextProviders = [
      stagePreferredProvider,
      ...providers.filter((provider) => provider !== stagePreferredProvider),
    ];
  }

  let nextDescriptors = descriptors;
  if (descriptors?.length && descriptors.some((item) => item.provider === stagePreferredProvider)) {
    nextDescriptors = [
      ...descriptors.filter((item) => item.provider === stagePreferredProvider),
      ...descriptors.filter((item) => item.provider !== stagePreferredProvider),
    ];
  }

  return {
    ...(nextProviders ? { userByokProviders: nextProviders } : {}),
    ...(nextDescriptors ? { userByokDescriptors: nextDescriptors } : {}),
  };
}

function buildStageCloudOrder(
  stageId: CrossModelStageId,
  callerOrder?: readonly CreditCascadeCloudPoolId[],
): readonly CreditCascadeCloudPoolId[] {
  const baseOrder = callerOrder?.length
    ? [
        ...callerOrder,
        ...CREDIT_CASCADE_CLOUD_POOL_ORDER.filter((id) => !callerOrder.includes(id)),
      ]
    : [...CREDIT_CASCADE_CLOUD_POOL_ORDER];

  if (stageId === "creative-directing") {
    return ["anthropic", ...baseOrder.filter((id) => id !== "anthropic")];
  }

  if (stageId === "structural-cross-check") {
    if (callerOrder?.length) {
      return ["openai", ...baseOrder.filter((id) => id !== "openai")];
    }
    // 독립 모델 교차 검증 효과를 높이기 위해 OpenAI 소진 시 다른 모델군을 우선 검토하고 Anthropic은 최후 클라우드 보루로 둔다.
    return [
      "openai",
      ...baseOrder.filter((id) => id !== "openai" && id !== "anthropic"),
      "anthropic",
    ];
  }

  // visual-eyeflow-audit (vision): Gemini 무료·크레딧 풀 우선, 소진·원고 보호 시 Groq Vision 등 비전 지원 풀로 페일오버
  return [
    "gemini",
    "groq",
    ...baseOrder.filter((id) => id !== "gemini" && id !== "groq"),
  ];
}

function resolveStageModelLabel(
  targetProvider: "anthropic" | "openai" | "gemini",
  targetModel: string,
  cascadePlan: CreditCascadePlanResult,
): string {
  const route = cascadePlan.selectedRoute;
  if (route.tier === "tier1-user-byok" && route.providerId === targetProvider) {
    return targetModel;
  }
  return route.model;
}

function fallbackReasonForStageKo(
  targetProvider: "anthropic" | "openai" | "gemini",
  cascadePlan: CreditCascadePlanResult,
): string {
  const targetStep = cascadePlan.waterfall.find(
    (step) => step.providerId === targetProvider && step.tier === "tier2-cloud-pool",
  );
  if (cascadePlan.activeTier === "tier3-local-gpu") {
    return `모든 클라우드 풀이 소진되거나 안전 정책으로 차단되어 초과 과금 없이 로컬 GPU(${cascadePlan.selectedRoute.providerId})로 안전 전환했어요.`;
  }
  if (targetStep?.status === "exhausted") {
    return `${targetProvider} 크레딧·할당량이 소진(${targetStep.reasonCode})되어 ${cascadePlan.selectedRoute.providerId} 풀로 자동 페일오버했어요.`;
  }
  if (targetStep?.status === "blocked") {
    return `${targetProvider} 풀이 정책(${targetStep.reasonCode})으로 차단되어 ${cascadePlan.selectedRoute.providerId} 풀로 대체했어요.`;
  }
  return `${targetProvider} 풀을 사용할 수 없어 가용 우선순위 풀(${cascadePlan.selectedRoute.providerId})로 전환했어요.`;
}

/**
 * 웹툰 제작 3단계 교차 모델 디렉팅 파이프라인 계획을 결정론적으로 생성한다.
 *
 * - 1단계(창작 연출·뉘앙스): Anthropic `claude-opus-5-5` / `claude-fable-5-2` + Anthropic Prompt Caching(`ephemeral`)
 * - 2단계(구조·타이밍·다국어 배치 교차 검증): OpenAI `gpt-5.5-pro` + Prompt Caching + Batch API 50% 할인
 * - 3단계(시선 흐름·말풍선 겹침 시각 검수): Google `gemini-3.8-flash` / `gemini-2.5-pro` Vision
 * - Tier 2 소진 시 다음 가용 캐스케이드 풀로 자동 페일오버하며, 전체 소진 시 서버 localhost 호출 없이
 *   클라이언트 직접 로컬 GPU(`webgpu` / `ollama` / `comfyui`) 핸드오프 계획을 반환한다.
 */
export function planCrossModelDirectingPipeline(
  input: CrossModelPipelinePlanInput = {},
  options: CrossModelPipelinePlanOptions = {},
): CrossModelPipelinePlanResult {
  const env = options.env ?? process.env;
  const nowMs = options.nowMs ?? Date.now();
  const cutoffRatio = parseSafetyCutoffRatio(env);
  const utcDay = utcDayString(nowMs);
  const nextResetUtcIso = new Date(nextUtcMidnightMs(nowMs)).toISOString();

  const workflow: CrossModelWorkflow = input.workflow ?? "episode-directing";
  const blueprint = WORKFLOW_BLUEPRINTS[workflow];
  const cutCount = input.cutCount ?? DEFAULT_CUT_COUNT;
  const targetLanguages = uniqueOrderedLanguages(input.targetLanguages, blueprint.defaultLanguages);
  const asyncBatchEligible = input.asyncBatchEligible ?? blueprint.defaultAsyncBatch;
  const promptCachingEnabled = input.promptCachingEnabled ?? true;
  const preferFable = input.preferFableForCreative ?? blueprint.defaultPreferFable;
  const preferGeminiPro = input.preferGeminiProVision ?? false;

  const storyBibleTokens = input.sharedContext?.storyBibleTokens ?? DEFAULT_STORY_BIBLE_TOKENS;
  const characterSheetTokens = input.sharedContext?.characterSheetTokens ?? DEFAULT_CHARACTER_SHEET_TOKENS;
  const glossaryOrStyleTokens = input.sharedContext?.glossaryOrStyleTokens ?? DEFAULT_GLOSSARY_OR_STYLE_TOKENS;
  const perCutDynamicTokens = input.sharedContext?.perCutDynamicTokens ?? DEFAULT_PER_CUT_DYNAMIC_TOKENS;
  const warmCache = input.sharedContext?.warmCache ?? false;

  const sharedPrefixTokens = storyBibleTokens + characterSheetTokens + glossaryOrStyleTokens;
  const stage2PassCount = workflow === "dialogue-localization"
    ? cutCount * Math.max(1, targetLanguages.length)
    : cutCount;

  const runCascade = (stageInput: CreditCascadePlanInput): CreditCascadePlanResult => {
    if (options.cascadeRouter) {
      return options.cascadeRouter.planCreditCascadeRoute(stageInput, { env, nowMs });
    }
    return planCreditCascadeRoute(stageInput, {
      env,
      nowMs,
      ...(options.runtimeStates ? { runtimeStates: options.runtimeStates } : {}),
    });
  };

  const buildStage = (config: {
    readonly stageIndex: 1 | 2 | 3;
    readonly stageId: CrossModelStageId;
    readonly titleKo: string;
    readonly objectiveKo: string;
    readonly taskKind: CreditCascadeTaskKind;
    readonly targetProvider: "anthropic" | "openai" | "gemini";
    readonly targetModel: string;
    readonly alternateTargetModels: readonly string[];
    readonly stagePrefixTokens: number;
    readonly passCount: number;
    readonly cachedArtifactsKo: readonly string[];
    readonly batchJobKind: string;
  }): CrossModelStagePlan => {
    const byokOverrides = reorderByokForStage(
      config.targetProvider,
      input.userByokProviders,
      input.userByokDescriptors,
    );
    const cascadePlan = runCascade({
      taskKind: config.taskKind,
      ...byokOverrides,
      preferredServiceOrder: buildStageCloudOrder(config.stageId, input.preferredServiceOrder),
      ...(input.exhaustedProviders ? { exhaustedProviders: input.exhaustedProviders } : {}),
      ...(input.exhaustedByokProviders ? { exhaustedByokProviders: input.exhaustedByokProviders } : {}),
      ...(input.allowTrainingProviders !== undefined
        ? { allowTrainingProviders: input.allowTrainingProviders }
        : {}),
      ...(input.localGpu ? { localGpu: input.localGpu } : {}),
    });

    const route = cascadePlan.selectedRoute;
    const resolvedModel = resolveStageModelLabel(
      config.targetProvider,
      config.targetModel,
      cascadePlan,
    );
    const degradedToFallback = route.providerId !== config.targetProvider;
    const promptCaching = computePromptCachingMetrics({
      providerId: route.providerId,
      tier: cascadePlan.activeTier,
      resolvedModel,
      promptCachingEnabled,
      sharedPrefixTokens: config.stagePrefixTokens,
      perPassDynamicTokens: perCutDynamicTokens,
      passCount: config.passCount,
      warmCache,
      cachedArtifactsKo: config.cachedArtifactsKo,
    });
    const batchApi = buildStageBatchApiPlan({
      providerId: route.providerId,
      tier: cascadePlan.activeTier,
      asyncBatchEligible,
      recommendedJobKind: config.batchJobKind,
    });
    const effectiveWorkMultiplier = computeStageEffectiveMultiplier(promptCaching, batchApi);

    return {
      stageIndex: config.stageIndex,
      stageId: config.stageId,
      titleKo: config.titleKo,
      objectiveKo: config.objectiveKo,
      cascadeTaskKind: config.taskKind,
      targetProvider: config.targetProvider,
      targetModel: config.targetModel,
      alternateTargetModels: config.alternateTargetModels,
      activeTier: cascadePlan.activeTier,
      executionSide: route.executionSide,
      resolvedProviderId: route.providerId,
      resolvedModel,
      resolvedLabelKo: route.labelKo,
      degradedToFallback,
      fallbackFromProvider: degradedToFallback ? config.targetProvider : null,
      fallbackReasonKo: degradedToFallback
        ? fallbackReasonForStageKo(config.targetProvider, cascadePlan)
        : null,
      nextFallback: cascadePlan.nextFallback,
      promptCaching,
      batchApi,
      effectiveWorkMultiplier,
      localGpuHandoff: cascadePlan.localGpuHandoff,
    };
  };

  const stage1TargetModel: AnthropicDirectingModel = preferFable
    ? "claude-fable-5-2"
    : "claude-opus-5-5";
  const stage1AltModels: readonly AnthropicDirectingModel[] = preferFable
    ? ["claude-opus-5-5", "claude-sonnet-5-5"]
    : ["claude-fable-5-2", "claude-sonnet-5-5"];

  const stage3TargetModel: GeminiVisionAuditModel = preferGeminiPro
    ? "gemini-2.5-pro"
    : "gemini-3.8-flash";
  const stage3AltModels: readonly GeminiVisionAuditModel[] = preferGeminiPro
    ? ["gemini-3.8-flash"]
    : ["gemini-2.5-pro"];

  const stage1 = buildStage({
    stageIndex: 1,
    stageId: "creative-directing",
    titleKo: blueprint.stage1.titleKo,
    objectiveKo: blueprint.stage1.objectiveKo,
    taskKind: blueprint.stage1.taskKind,
    targetProvider: "anthropic",
    targetModel: stage1TargetModel,
    alternateTargetModels: stage1AltModels,
    stagePrefixTokens: sharedPrefixTokens,
    passCount: cutCount,
    cachedArtifactsKo: blueprint.stage1.cachedArtifactsKo,
    batchJobKind: blueprint.stage1.batchJobKind,
  });

  const stage2 = buildStage({
    stageIndex: 2,
    stageId: "structural-cross-check",
    titleKo: blueprint.stage2.titleKo,
    objectiveKo: blueprint.stage2.objectiveKo,
    taskKind: blueprint.stage2.taskKind,
    targetProvider: "openai",
    targetModel: OPENAI_CROSS_CHECK_FLAGSHIP_MODEL,
    alternateTargetModels: ["gpt-4o", "gpt-4o-mini"],
    stagePrefixTokens: Math.max(1_024, Math.round(sharedPrefixTokens * 0.65)),
    passCount: stage2PassCount,
    cachedArtifactsKo: blueprint.stage2.cachedArtifactsKo,
    batchJobKind: blueprint.stage2.batchJobKind,
  });

  const stage3 = buildStage({
    stageIndex: 3,
    stageId: "visual-eyeflow-audit",
    titleKo: blueprint.stage3.titleKo,
    objectiveKo: blueprint.stage3.objectiveKo,
    taskKind: blueprint.stage3.taskKind,
    targetProvider: "gemini",
    targetModel: stage3TargetModel,
    alternateTargetModels: stage3AltModels,
    stagePrefixTokens: Math.max(2_048, glossaryOrStyleTokens + Math.round(characterSheetTokens * 0.5)),
    passCount: cutCount,
    cachedArtifactsKo: blueprint.stage3.cachedArtifactsKo,
    batchJobKind: blueprint.stage3.batchJobKind,
  });

  const stages: readonly [CrossModelStagePlan, CrossModelStagePlan, CrossModelStagePlan] = [
    stage1,
    stage2,
    stage3,
  ];

  const distinctCloudProviders = new Set(
    stages
      .filter((stage) => stage.activeTier !== "tier3-local-gpu")
      .map((stage) => stage.resolvedProviderId),
  );
  const allStagesTier3Local = stages.every((stage) => stage.activeTier === "tier3-local-gpu");
  const anyStageTier3Local = stages.some((stage) => stage.activeTier === "tier3-local-gpu");
  const anyStageByok = stages.some((stage) => stage.activeTier === "tier1-user-byok");
  const anyStageDegraded = stages.some((stage) => stage.degradedToFallback);

  let pipelineMode: CrossModelPipelineMode;
  if (allStagesTier3Local) {
    pipelineMode = "tier3-local-gpu-handoff";
  } else if (anyStageTier3Local) {
    pipelineMode = "partial-local-handoff";
  } else if (anyStageByok) {
    pipelineMode = "hybrid-byok-cloud";
  } else if (anyStageDegraded) {
    pipelineMode = "degraded-cloud-cascade";
  } else {
    pipelineMode = "full-cross-model-cloud";
  }

  const combinedEffectiveWorkMultiplier = round2(
    (stage1.effectiveWorkMultiplier + stage2.effectiveWorkMultiplier + stage3.effectiveWorkMultiplier) / 3,
  );
  const batchApiDiscountApplied = stages.some((stage) => stage.batchApi.enabled);
  const estimatedAnthropicCachedSavingsPct =
    stage1.resolvedProviderId === "anthropic" ? stage1.promptCaching.estimatedCachedInputSavingsPct : 0;

  const localReasonCode: LocalGpuHandoffReasonCode = allStagesTier3Local
    ? stage1.localGpuHandoff.reasonCode
    : anyStageTier3Local
      ? (stages.find((stage) => stage.activeTier === "tier3-local-gpu")?.localGpuHandoff.reasonCode ?? "all_cloud_pools_exhausted")
      : "standby_safety_net";

  const primaryTextAndVisionPlan = buildLocalGpuHandoffPlan(
    "vision",
    input.localGpu,
    localReasonCode,
    anyStageTier3Local,
  );
  const mediaComfyUiStandbyPlan = buildLocalGpuHandoffPlan(
    "image-generation",
    input.localGpu,
    localReasonCode,
    false,
  );

  const clientDirectLanes: ("webgpu" | "ollama" | "comfyui" | "deterministic-local-coach")[] = [];
  if (primaryTextAndVisionPlan.targets.find((target) => target.id === "webgpu-browser")?.eligible) {
    clientDirectLanes.push("webgpu");
  }
  if (primaryTextAndVisionPlan.targets.find((target) => target.id === "ollama-local-gpu")?.eligible) {
    clientDirectLanes.push("ollama");
  }
  if (mediaComfyUiStandbyPlan.targets.find((target) => target.id === "comfyui-local-gpu")?.eligible) {
    clientDirectLanes.push("comfyui");
  }
  clientDirectLanes.push("deterministic-local-coach");

  const summaryKo = allStagesTier3Local
    ? "가용 클라우드 크레딧이 모두 안전선에 도달해 유료 초과 과금(₩0) 없이 클라이언트 로컬 GPU 핸드오프 모드로 전환했어요."
    : `3단계 교차 디렉팅(${stage1.resolvedProviderId} → ${stage2.resolvedProviderId} → ${stage3.resolvedProviderId})으로 평균 ${combinedEffectiveWorkMultiplier}배 작업 레버리지를 확보했어요.`;

  return {
    workflow,
    workflowLabelKo: blueprint.workflowLabelKo,
    pipelineMode,
    cutCount,
    targetLanguages,
    asyncBatchEligible,
    crossModelDiversityCount: distinctCloudProviders.size,
    crossModelDiversityAchieved: distinctCloudProviders.size >= 2,
    allStagesTier3Local,
    stages,
    optimizationSummary: {
      sharedPrefixTokens,
      estimatedAnthropicCachedSavingsPct,
      batchApiDiscountApplied,
      combinedEffectiveWorkMultiplier,
      summaryKo,
    },
    localGpuHandoff: {
      activated: anyStageTier3Local,
      executionSide: "client-direct",
      serverLocalhostProhibited: true,
      primaryTextAndVisionPlan,
      mediaComfyUiStandbyPlan,
      clientDirectLanes,
      noteKo: anyStageTier3Local
        ? "클라우드 풀 소진·차단으로 사용자 기기(WebGPU·Ollama·ComfyUI·결정론 코치)에서 직접 이어 실행해요. 서버는 localhost를 호출하지 않아요."
        : "모든 클라우드 풀이 소진되면 즉시 넘겨받을 클라이언트 로컬 GPU 안전망이 대기 중이에요.",
    },
    invariants: {
      paidOverageBlocked: true,
      serverLocalhostProhibited: true,
      failClosed: true,
      zeroOverageGuaranteed: true,
      guaranteedZeroOverageKrwLabel: "₩0",
      livePaidCallsExecuted: false,
      secretKeysAcceptedOnServer: false,
      safetyCutoffRatio: cutoffRatio,
    },
    utcDay,
    nextResetUtcIso,
  };
}
