import { z } from "zod";

/**
 * 웹툰 4단계 작화·영역 지정 생성·3구도 캐릭터 시트와 서버가 확인한 결과·무료 정산 공용 계약.
 *
 * React·DOM·NestJS·DB에 의존하지 않는 순수 스키마와 불변식 계산 함수만 소유한다.
 */

export const LAYERED_DRAWING_STAGES = ["sketch", "lineart", "coloring", "background"] as const;
export type LayeredDrawingStage = (typeof LAYERED_DRAWING_STAGES)[number];

export const LAYERED_STAGE_GENERATION_TARGETS = ["sketch", "lineart", "coloring", "background", "crowd"] as const;
export type LayeredStageGenerationTarget = (typeof LAYERED_STAGE_GENERATION_TARGETS)[number];

export const GENERATION_QUALITY_TIERS = ["standard", "high", "xhigh", "max"] as const;
export type GenerationQualityTier = (typeof GENERATION_QUALITY_TIERS)[number];

export const CHARACTER_TURNAROUND_VIEWS = ["front", "side", "back"] as const;
export type CharacterTurnaroundView = (typeof CHARACTER_TURNAROUND_VIEWS)[number];

export const CHARACTER_SUPPLEMENTAL_VIEWS = ["expression", "pose"] as const;
export type CharacterSupplementalView = (typeof CHARACTER_SUPPLEMENTAL_VIEWS)[number];

export const MAX_CHARACTER_LINEART_REFERENCES = 5;
export const MAX_CHARACTER_COLOR_REFERENCES = 5;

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
      .array(z.enum(LAYERED_STAGE_GENERATION_TARGETS))
      .min(1)
      .max(4)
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

export type LayeredStageGeneratedStage = LayeredStageGenerationTarget;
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
  stage: z.enum(LAYERED_STAGE_GENERATION_TARGETS),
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
  stage: z.enum(LAYERED_STAGE_GENERATION_TARGETS), view: z.enum(CHARACTER_TURNAROUND_VIEWS).optional(),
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
