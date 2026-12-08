import { z } from "zod";

/**
 * 웹툰 4단계 작화·영역 지정 생성·3구도 캐릭터 시트·2단계 예약 정산·스튜디오 원고 격리 공용 계약.
 *
 * React·DOM·NestJS·DB에 의존하지 않는 순수 스키마와 불변식 계산 함수만 소유한다.
 */

export const LAYERED_DRAWING_STAGES = ["sketch", "lineart", "coloring", "background"] as const;
export type LayeredDrawingStage = (typeof LAYERED_DRAWING_STAGES)[number];

export const GENERATION_QUALITY_TIERS = ["standard", "high", "xhigh", "max"] as const;
export type GenerationQualityTier = (typeof GENERATION_QUALITY_TIERS)[number];

export const CHARACTER_TURNAROUND_VIEWS = ["front", "side", "back"] as const;
export type CharacterTurnaroundView = (typeof CHARACTER_TURNAROUND_VIEWS)[number];

export const CHARACTER_SUPPLEMENTAL_VIEWS = ["expression", "pose"] as const;
export type CharacterSupplementalView = (typeof CHARACTER_SUPPLEMENTAL_VIEWS)[number];

export const PLAN_LICENSE_TIERS = [
  "free",
  "starter",
  "pro",
  "max",
  "studio-pro",
  "studio-max",
  "rookie-creator",
] as const;
export type PlanLicenseTier = (typeof PLAN_LICENSE_TIERS)[number];

export const MAX_CHARACTER_LINEART_REFERENCES = 5;
export const MAX_CHARACTER_COLOR_REFERENCES = 5;
export const CHARACTER_INITIAL_CREATION_CREDITS = 30;
export const CHARACTER_FEEDBACK_CREDITS_PER_VIEW = 10;
export const FILTERED_COST_USD_PER_CREDIT = 0.01;
export const STUDIO_MIN_SEATS = 3;

const safeIdentifier = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/u);

const nonemptyTrimmed = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((val) => val.trim().length > 0, { message: "공백만 입력할 수 없어요." });

export const regionMaskRectSchema = z
  .object({
    kind: z.literal("rect"),
    x: z.number().int().min(0).max(300_000),
    y: z.number().int().min(0).max(300_000),
    width: z.number().int().min(1).max(300_000),
    height: z.number().int().min(1).max(300_000),
  })
  .strict();

export const regionMaskPointSchema = z
  .object({
    x: z.number().min(0).max(300_000),
    y: z.number().min(0).max(300_000),
  })
  .strict();

export const regionMaskLassoSchema = z
  .object({
    kind: z.literal("lasso"),
    points: z.array(regionMaskPointSchema).min(3).max(2048),
    bounds: z
      .object({
        x: z.number().int().min(0).max(300_000),
        y: z.number().int().min(0).max(300_000),
        width: z.number().int().min(1).max(300_000),
        height: z.number().int().min(1).max(300_000),
      })
      .strict(),
  })
  .strict();

export const regionSelectionMaskSchema = z.discriminatedUnion("kind", [
  regionMaskRectSchema,
  regionMaskLassoSchema,
]);
export type RegionSelectionMask = z.infer<typeof regionSelectionMaskSchema>;

export const characterReferenceAssetSchema = z
  .object({
    id: safeIdentifier,
    modality: z.enum(["lineart", "color"]),
    label: nonemptyTrimmed(120),
    imageDataUriOrRef: nonemptyTrimmed(2_097_152),
    width: z.number().int().min(16).max(16_384),
    height: z.number().int().min(16).max(16_384),
  })
  .strict();
export type CharacterReferenceAsset = z.infer<typeof characterReferenceAssetSchema>;

export const registeredCharacterReferenceSetSchema = z
  .object({
    characterId: safeIdentifier,
    name: nonemptyTrimmed(80),
    appearanceSummary: z.string().max(2000),
    personalityNotes: z.string().max(1200),
    lineartRefs: z
      .array(characterReferenceAssetSchema.refine((item) => item.modality === "lineart"))
      .max(MAX_CHARACTER_LINEART_REFERENCES),
    colorRefs: z
      .array(characterReferenceAssetSchema.refine((item) => item.modality === "color"))
      .max(MAX_CHARACTER_COLOR_REFERENCES),
  })
  .strict()
  .refine((val) => val.lineartRefs.length + val.colorRefs.length >= 1, {
    message: "선화 또는 채색 참고 이미지를 최소 1장 이상 등록해야 해요.",
  });
export type RegisteredCharacterReferenceSet = z.infer<typeof registeredCharacterReferenceSetSchema>;

export const turnaroundViewAssetPairSchema = z
  .object({
    view: z.enum(CHARACTER_TURNAROUND_VIEWS),
    lineartCompleted: z.boolean(),
    colorCompleted: z.boolean(),
    lineartRefId: z.string().max(120).nullable(),
    colorRefId: z.string().max(120).nullable(),
  })
  .strict();
export type TurnaroundViewAssetPair = z.infer<typeof turnaroundViewAssetPairSchema>;

export const supplementalViewAssetPairSchema = z
  .object({
    view: z.enum(CHARACTER_SUPPLEMENTAL_VIEWS),
    lineartCompleted: z.boolean(),
    colorCompleted: z.boolean(),
    lineartRefId: z.string().max(120).nullable(),
    colorRefId: z.string().max(120).nullable(),
  })
  .strict();
export type SupplementalViewAssetPair = z.infer<typeof supplementalViewAssetPairSchema>;

export const characterTurnaroundSheetDraftSchema = z
  .object({
    draftId: safeIdentifier,
    characterName: nonemptyTrimmed(80),
    conversationBrief: nonemptyTrimmed(4000),
    views: z.array(turnaroundViewAssetPairSchema).length(3),
    supplementalViews: z.array(supplementalViewAssetPairSchema).max(2).default([]),
  })
  .strict();
export type CharacterTurnaroundSheetDraft = z.infer<typeof characterTurnaroundSheetDraftSchema>;

/** 서버 이미지 경로에 전달할 축소 참조. URL/파일 경로를 서버가 임의로 조회하지 않는다. */
export const layeredStageImageReferenceSchema = z.object({
  contentType: z.enum(["image/png", "image/jpeg"]),
  base64: z.string().min(4).max(1_048_576).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u),
}).strict();
export type LayeredStageImageReference = z.infer<typeof layeredStageImageReferenceSchema>;

export const regionGenerationRequestSchema = z
  .object({
    requestId: safeIdentifier,
    projectId: safeIdentifier,
    targetStages: z
      .array(z.enum(["lineart", "coloring", "background"]))
      .min(1)
      .max(3)
      .refine((stages) => new Set(stages).size === stages.length, { message: "같은 작화 단계를 중복 요청할 수 없어요." }),
    regionMask: regionSelectionMaskSchema,
    characterId: safeIdentifier.nullable(),
    sceneInstruction: z.string().trim().min(1).max(1500),
    backgroundReferenceRef: z.string().max(2_097_152).nullable(),
    storedQuality: z.enum(GENERATION_QUALITY_TIERS).optional(),
    requestedQuality: z.enum(GENERATION_QUALITY_TIERS).optional(),
    references: z.array(layeredStageImageReferenceSchema).max(4).optional(),
  })
  .strict();
export type RegionGenerationRequest = z.infer<typeof regionGenerationRequestSchema>;

export interface CommercialRightsSnapshot {
  readonly planAtGeneration: PlanLicenseTier;
  readonly commercialUseAllowed: boolean;
  readonly retroactiveUpgradeAllowed: false;
  readonly rightsNoticeKo: string;
}

/**
 * 결과물 생성 당시의 플랜을 기준으로 상업적 이용 권한 스냅샷을 계산한다.
 * 이후 상위 플랜으로 변경하더라도 이전 비상업 결과물에 소급 적용되지 않는다.
 */
export function evaluateCommercialRightsAtGeneration(
  planAtGeneration: PlanLicenseTier,
): CommercialRightsSnapshot {
  const commercialUseAllowed =
    planAtGeneration === "pro" ||
    planAtGeneration === "max" ||
    planAtGeneration === "studio-pro" ||
    planAtGeneration === "studio-max" ||
    planAtGeneration === "rookie-creator";

  return {
    planAtGeneration,
    commercialUseAllowed,
    retroactiveUpgradeAllowed: false,
    rightsNoticeKo: commercialUseAllowed
      ? "상업적 이용 가능 플랜에서 생성된 결과물이에요. 이후 플랜이 바뀌어도 상업 이용 권한이 유지돼요."
      : "비상업적 이용 전용(개인 연습·체험) 결과물이에요. 나중에 유료 플랜으로 올려도 이 결과물에는 상업 권한이 소급 적용되지 않아요.",
  };
}

/**
 * 기존 작업에 `xhigh` 또는 `max` 품질이 저장돼 있더라도 새 요청의 기본값은 `high`로 정규화하며,
 * 요청자가 명시적으로 다른 품질을 고른 경우에만 해당 품질을 사용한다.
 */
export function resolveEffectiveGenerationQuality(input: {
  readonly storedQuality?: GenerationQualityTier | null;
  readonly requestedQuality?: GenerationQualityTier | null;
}): GenerationQualityTier {
  if (input.requestedQuality) {
    return input.requestedQuality;
  }
  if (input.storedQuality === "xhigh" || input.storedQuality === "max") {
    return "high";
  }
  return input.storedQuality ?? "high";
}

/**
 * 같은 장면에서 전달된 선화·채색·배경 결과를 정산 장수로 환산한다.
 * - 같은 장면의 선화와 채색을 모두 전달받으면 2장으로 계산한다.
 * - 배경은 원고에 반영된 영역 1개를 1장으로 계산한다.
 * - 분석 및 서비스 오류로 인한 자동 재시도는 추가 장수로 세지 않는다.
 */
export function countDeliveredGenerationSheets(delivered: {
  readonly lineartDelivered: boolean;
  readonly coloringDelivered: boolean;
  readonly appliedBackgroundRegions: number;
  readonly autoRetryCount?: number;
}): number {
  let sheets = 0;
  if (delivered.lineartDelivered) sheets += 1;
  if (delivered.coloringDelivered) sheets += 1;
  sheets += Number.isFinite(delivered.appliedBackgroundRegions) ? Math.max(0, Math.trunc(delivered.appliedBackgroundRegions)) : 0;
  return sheets;
}

export interface TurnaroundSettlementEvaluation {
  readonly registrable: boolean;
  readonly creditsToCharge: number;
  readonly completedViews: readonly CharacterTurnaroundView[];
  readonly carryOverFreeSupplementalViews: readonly CharacterSupplementalView[];
  readonly reasonKo: string;
}

/**
 * 캐릭터 시트 최초 창작·구도별 피드백 수정의 등록 가능 여부와 차감 크레딧을 판정한다.
 * - 최초 창작: 정면·측면·후면 3구도의 선화와 채색이 모두 완성되어 등록 가능할 때만 30크레딧을 1회 차감한다.
 *   일부만 완성되어 등록할 수 없으면 세트 요금을 차감하지 않는다(0크레딧).
 * - 피드백 수정: 선택한 구도당 10크레딧(미지정 시 3구도 전체 = 30크레딧)이며, 선택한 구도의 선화+채색이 모두 완성될 때 차감한다.
 * - 기존 감정·포즈 보조 구도 중 선화와 채색이 모두 완성된 원본은 추가 차감 없이(0크레딧) 함께 등록한다.
 */
export function evaluateTurnaroundSheetSettlement(input: {
  readonly mode: "initial" | "feedback";
  readonly selectedFeedbackViews?: readonly CharacterTurnaroundView[];
  readonly views: readonly TurnaroundViewAssetPair[];
  readonly supplementalViews?: readonly SupplementalViewAssetPair[];
}): TurnaroundSettlementEvaluation {
  const byView = new Map<CharacterTurnaroundView, TurnaroundViewAssetPair>();
  for (const item of input.views) {
    byView.set(item.view, item);
  }

  const targetViews: readonly CharacterTurnaroundView[] =
    input.mode === "initial"
      ? CHARACTER_TURNAROUND_VIEWS
      : input.selectedFeedbackViews && input.selectedFeedbackViews.length > 0
        ? [...new Set(input.selectedFeedbackViews)]
        : CHARACTER_TURNAROUND_VIEWS;

  const completedViews = CHARACTER_TURNAROUND_VIEWS.filter((view) => {
    const pair = byView.get(view);
    return Boolean(pair?.lineartCompleted && pair.colorCompleted && pair.lineartRefId?.trim() && pair.colorRefId?.trim());
  });

  const allTargetsComplete = targetViews.every((view) => {
    const pair = byView.get(view);
    return Boolean(pair?.lineartCompleted && pair.colorCompleted && pair.lineartRefId?.trim() && pair.colorRefId?.trim());
  });

  const carryOverFreeSupplementalViews = (input.supplementalViews ?? [])
    .filter((item) => item.lineartCompleted && item.colorCompleted && item.lineartRefId?.trim() && item.colorRefId?.trim())
    .map((item) => item.view);

  if (!allTargetsComplete) {
    return {
      registrable: false,
      creditsToCharge: 0,
      completedViews,
      carryOverFreeSupplementalViews,
      reasonKo: "일부 구도의 선화 또는 채색이 아직 완성되지 않아 세트를 등록할 수 없으며 크레딧을 차감하지 않아요.",
    };
  }

  const creditsToCharge =
    input.mode === "initial"
      ? CHARACTER_INITIAL_CREATION_CREDITS
      : targetViews.length * CHARACTER_FEEDBACK_CREDITS_PER_VIEW;

  return {
    registrable: true,
    creditsToCharge,
    completedViews,
    carryOverFreeSupplementalViews,
    reasonKo:
      input.mode === "initial"
        ? "정면·측면·후면 세 구도의 선화와 채색이 모두 완성되어 30크레딧 1회 차감으로 등록할 수 있어요."
        : `선택한 ${targetViews.length}개 구도의 선화·채색 수정 세트가 완성되어 ${creditsToCharge}크레딧이 정산돼요.`,
  };
}

/**
 * 안전 필터로 차단된 요청의 확인된 외부 처리 비용(USD)을 크레딧($0.01당 1크레딧)으로 환산하고,
 * 현재 기간 잔여 한도 내 확정분과 기간 내 초과 기록분(다음 주 차감·추가 청구 없음)으로 분리한다.
 */
export function settleSafetyFilteredCostCredits(input: {
  readonly verifiedCostUsd: number | null;
  readonly quotedCredits: number;
  readonly remainingPeriodCredits: number;
}): {
  readonly state: "held" | "settled";
  readonly calculatedCredits: number;
  readonly deductedFromCurrentPeriod: number;
  readonly recordedPeriodOverageNoExtraBill: number;
  readonly nextPeriodCarryOverDeduction: 0;
} {
  if (input.verifiedCostUsd === null || !Number.isFinite(input.verifiedCostUsd) || !Number.isFinite(input.quotedCredits) || !Number.isFinite(input.remainingPeriodCredits)) {
    return {
      state: "held",
      calculatedCredits: 0,
      deductedFromCurrentPeriod: 0,
      recordedPeriodOverageNoExtraBill: 0,
      nextPeriodCarryOverDeduction: 0,
    };
  }
  const cleanUsd = Math.max(0, input.verifiedCostUsd);
  const calculatedCredits = Math.ceil((cleanUsd - 1e-9) / FILTERED_COST_USD_PER_CREDIT);
  const ceiling = Math.max(0, Math.min(Math.trunc(input.quotedCredits), Math.trunc(input.remainingPeriodCredits)));
  const deductedFromCurrentPeriod = Math.min(calculatedCredits, ceiling);
  const recordedPeriodOverageNoExtraBill = Math.max(0, calculatedCredits - deductedFromCurrentPeriod);

  return {
    state: "settled",
    calculatedCredits,
    deductedFromCurrentPeriod,
    recordedPeriodOverageNoExtraBill,
    nextPeriodCarryOverDeduction: 0,
  };
}

/**
 * 스튜디오 매니저에게 제공 가능한 유일한 직원·시트 사용량 열람 스키마.
 * 원고 이미지, 프로젝트 제목, 캐릭터 시트, 프롬프트/대화 원문 필드는 스키마 차원에서 금지한다.
 */
export const studioManagerUsageRowSchema = z
  .object({
    memberId: safeIdentifier,
    displayName: nonemptyTrimmed(100),
    email: nonemptyTrimmed(254),
    role: z.enum(["manager", "creator", "assistant"]),
    seatTier: z.enum(["studio-pro", "studio-max"]),
    seatAssignmentSummary: nonemptyTrimmed(240),
    requestedAtIso: nonemptyTrimmed(40),
    processingStatus: z.enum(["reserved", "delivered", "cancelled", "filtered", "failed"]),
    creditsUsed: z.number().int().min(0).max(1_000_000),
  })
  .strict();
export type StudioManagerUsageRow = z.infer<typeof studioManagerUsageRowSchema>;

const FORBIDDEN_STUDIO_MANAGER_FIELDS = [
  "projectTitle",
  "projectId",
  "manuscript",
  "manuscriptDataUri",
  "characterName",
  "characterSheet",
  "prompt",
  "sceneInstruction",
  "conversationBrief",
  "creativeChat",
] as const;

/**
 * 내부 작업 레코드를 스튜디오 매니저용 열람 행으로 정제한다.
 * 원고·프로젝트·캐릭터·창작 대화 관련 속성이 절대 외부로 유출되지 않도록 화이트리스트만 투영한다.
 */
export function sanitizeStudioUsageForManager(
  rawRecord: Readonly<Record<string, unknown>>,
): StudioManagerUsageRow {
  const projected = {
    memberId: rawRecord["memberId"],
    displayName: rawRecord["displayName"],
    email: rawRecord["email"],
    role: rawRecord["role"],
    seatTier: rawRecord["seatTier"],
    seatAssignmentSummary: rawRecord["seatAssignmentSummary"],
    requestedAtIso: rawRecord["requestedAtIso"],
    processingStatus: rawRecord["processingStatus"],
    creditsUsed: rawRecord["creditsUsed"],
  };
  const validated = studioManagerUsageRowSchema.parse(projected);
  for (const forbidden of FORBIDDEN_STUDIO_MANAGER_FIELDS) {
    if (Object.hasOwn(validated, forbidden)) {
      throw new Error(`스튜디오 매니저 뷰에 금지된 창작 필드가 포함되었어요: ${forbidden}`);
    }
  }
  return validated;
}

function escapeCsvField(raw: string): string {
  const neutralized = /^(?:[\s\uFEFF]*[=+\-@]|[\t\r\n])/u.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(neutralized)) {
    return `"${neutralized.replaceAll('"', '""')}"`;
  }
  return neutralized;
}

/**
 * 스튜디오 매니저 전용 UTF-8 BOM CSV를 직렬화한다(CSV 수식 인젝션 방어 + 원고/캐릭터 비포함).
 */
export function formatStudioManagerUsageCsv(rows: readonly StudioManagerUsageRow[]): string {
  const header = [
    "직원/작가명",
    "이메일",
    "역할",
    "시트 종류",
    "시트 배정 이력",
    "요청 일시",
    "처리 상태",
    "확정 사용량(크레딧)",
  ].join(",");

  const body = rows.map((row) => {
    const clean = studioManagerUsageRowSchema.parse(row);
    return [
      escapeCsvField(clean.displayName),
      escapeCsvField(clean.email),
      escapeCsvField(clean.role),
      escapeCsvField(clean.seatTier),
      escapeCsvField(clean.seatAssignmentSummary),
      escapeCsvField(clean.requestedAtIso),
      escapeCsvField(clean.processingStatus),
      String(clean.creditsUsed),
    ].join(",");
  });

  return `\uFEFF${[header, ...body].join("\r\n")}`;
}


/** 서버 세션과 회원 원장에서만 정하는 권한. 구독 등급만으로 제공자의 상업 약관을 확정하지 않는다. */
export interface LayeredStageCommercialRights {
  readonly status: "unknown";
  readonly planAtGeneration: string;
  readonly commercialUseAllowed: null;
  readonly retroactiveUpgradeAllowed: false;
  readonly rightsNoticeKo: string;
}

export const layeredStageCharacterSheetRequestSchema = z.object({
  requestId: safeIdentifier,
  characterName: nonemptyTrimmed(80),
  conversationBrief: nonemptyTrimmed(1500),
  mode: z.enum(["initial", "feedback"]),
  selectedFeedbackViews: z.array(z.enum(CHARACTER_TURNAROUND_VIEWS)).min(1).max(3)
    .refine((views) => new Set(views).size === views.length, { message: "같은 구도를 중복 요청할 수 없어요." }).optional(),
  references: z.array(layeredStageImageReferenceSchema).max(4).optional(),
}).strict().refine((value) => value.mode === "feedback" || value.selectedFeedbackViews === undefined, {
  message: "최초 캐릭터 시트는 정면·측면·후면 전체를 생성해요.",
}).refine((value) => value.mode !== "feedback" || Boolean(value.references?.length), {
  message: "기존 캐릭터를 수정하려면 참고 이미지가 최소 1장 필요해요.",
});
export type LayeredStageCharacterSheetRequest = z.infer<typeof layeredStageCharacterSheetRequestSchema>;

export type LayeredStageGeneratedStage = Exclude<LayeredDrawingStage, "sketch">;
export interface LayeredStageGeneratedAsset {
  readonly id: string;
  readonly stage: LayeredStageGeneratedStage;
  readonly view?: CharacterTurnaroundView;
  readonly modality?: "lineart" | "color";
  readonly base64: string;
  readonly contentType: "image/png" | "image/jpeg" | "image/webp";
  readonly width: number;
  readonly height: number;
  readonly provider: string;
  readonly model: string;
}

export interface LayeredStageGenerationFailure {
  readonly stage: LayeredStageGeneratedStage;
  readonly view?: CharacterTurnaroundView;
  readonly modality?: "lineart" | "color";
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
}

export interface LayeredStageGenerationResponse {
  readonly jobId: string;
  readonly requestId: string;
  readonly status: "complete" | "partial" | "failed" | "processing";
  readonly assets: readonly LayeredStageGeneratedAsset[];
  readonly failures: readonly LayeredStageGenerationFailure[];
  readonly commercialRights: LayeredStageCommercialRights;
  readonly settlement: {
    readonly billingMode: "free-pool";
    readonly quotedCredits: 0;
    readonly reservedCredits: 0;
    readonly committedCredits: 0;
    readonly releasedCredits: 0;
    readonly deliveredSheets: number;
  };
  readonly quality: {
    readonly requested: GenerationQualityTier;
    readonly applied: "provider-default";
    readonly selectable: false;
  };
}

export interface LayeredStageStatus {
  readonly configured: boolean;
  readonly provider: string;
  readonly model: string;
  readonly width: number;
  readonly height: number;
  readonly userDailyLimit: number;
  readonly references: { readonly configured: boolean; readonly model: string; readonly maxReferences: number; readonly maxEdge: number };
  readonly account: {
    readonly planId: string;
    readonly credits: { readonly available: number; readonly reserved: number };
  };
  readonly commercialRights: LayeredStageCommercialRights;
  readonly billing: { readonly mode: "free-pool"; readonly creditsPerImage: 0; readonly externalPaidFallback: false };
  readonly quality: { readonly applied: "provider-default"; readonly selectable: false };
}


export const layeredStageCommercialRightsSchema: z.ZodType<LayeredStageCommercialRights> = z.object({
  status: z.literal("unknown"), planAtGeneration: nonemptyTrimmed(100), commercialUseAllowed: z.null(),
  retroactiveUpgradeAllowed: z.literal(false), rightsNoticeKo: nonemptyTrimmed(600),
}).strict();

export const layeredStageGeneratedAssetSchema: z.ZodType<LayeredStageGeneratedAsset> = z.object({
  id: safeIdentifier,
  stage: z.enum(["lineart", "coloring", "background"]),
  view: z.enum(CHARACTER_TURNAROUND_VIEWS).optional(),
  modality: z.enum(["lineart", "color"]).optional(),
  base64: z.string().min(4).max(8 * 1024 * 1024).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u),
  contentType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  width: z.number().int().min(1).max(4096), height: z.number().int().min(1).max(4096),
  provider: nonemptyTrimmed(100), model: nonemptyTrimmed(240),
}).strict().refine((asset) => asset.view === undefined ? asset.modality === undefined :
  asset.modality === "lineart" ? asset.stage === "lineart" : asset.modality === "color" && asset.stage === "coloring", {
  message: "생성 결과의 구도·선화·채색 단계가 서로 일치해야 해요.",
});

const layeredStageFailureSchema: z.ZodType<LayeredStageGenerationFailure> = z.object({
  stage: z.enum(["lineart", "coloring", "background"]), view: z.enum(CHARACTER_TURNAROUND_VIEWS).optional(),
  modality: z.enum(["lineart", "color"]).optional(), code: nonemptyTrimmed(100), message: nonemptyTrimmed(600), retryable: z.boolean(),
}).strict();

export const layeredStageGenerationResponseSchema: z.ZodType<LayeredStageGenerationResponse> = z.object({
  jobId: z.string().regex(/^ls_[0-9a-f]{64}$/u), requestId: safeIdentifier,
  status: z.enum(["complete", "partial", "failed", "processing"]),
  assets: z.array(layeredStageGeneratedAssetSchema).max(6), failures: z.array(layeredStageFailureSchema).max(6),
  commercialRights: layeredStageCommercialRightsSchema,
  settlement: z.object({
    billingMode: z.literal("free-pool"), quotedCredits: z.literal(0), reservedCredits: z.literal(0),
    committedCredits: z.literal(0), releasedCredits: z.literal(0), deliveredSheets: z.number().int().min(0).max(6),
  }).strict(),
  quality: z.object({ requested: z.enum(GENERATION_QUALITY_TIERS), applied: z.literal("provider-default"), selectable: z.literal(false) }).strict(),
}).strict().refine((response) => response.settlement.deliveredSheets === response.assets.length &&
  new Set(response.assets.map((asset) => asset.id)).size === response.assets.length &&
  (response.status !== "complete" || response.assets.length > 0 && response.failures.length === 0), {
  message: "생성 상태·전달 결과·정산 장수가 일치해야 해요.",
});

export const layeredStageStatusSchema: z.ZodType<LayeredStageStatus> = z.object({
  configured: z.boolean(), provider: nonemptyTrimmed(100), model: z.string().max(240),
  width: z.number().int().min(1).max(4096), height: z.number().int().min(1).max(4096),
  userDailyLimit: z.number().int().min(0).max(1_000_000),
  references: z.object({ configured: z.boolean(), model: z.string().max(240), maxReferences: z.number().int().min(0).max(4), maxEdge: z.number().int().min(1).max(512) }).strict(),
  account: z.object({ planId: nonemptyTrimmed(100), credits: z.object({ available: z.number().int().min(0), reserved: z.number().int().min(0) }).strict() }).strict(),
  commercialRights: layeredStageCommercialRightsSchema,
  billing: z.object({ mode: z.literal("free-pool"), creditsPerImage: z.literal(0), externalPaidFallback: z.literal(false) }).strict(),
  quality: z.object({ applied: z.literal("provider-default"), selectable: z.literal(false) }).strict(),
}).strict();
