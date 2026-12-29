import { describe, expect, it } from "vitest";

import {
  LAYERED_DRAWING_STAGES,
  LAYERED_STAGE_GENERATION_TARGETS,
  layeredStageCommercialRightsSchema,
  layeredStageStatusSchema,
  layeredStageGeneratedAssetSchema,
  layeredStageGenerationResponseSchema,
  layeredStageCharacterSheetRequestSchema,
  regionGenerationRequestSchema,
  formatStudioManagerUsageCsv,
  registeredCharacterReferenceSetSchema,
  resolveEffectiveGenerationQuality,
  sanitizeStudioUsageForManager,
} from "./layered-stage-pipeline";

describe("layered-stage-pipeline contracts", () => {
  it("기존 저장 품질이 xhigh 또는 max이면 새 요청 기본값을 high로 정규화하고 명시 선택은 존중한다", () => {
    expect(resolveEffectiveGenerationQuality({ storedQuality: "xhigh" })).toBe("high");
    expect(resolveEffectiveGenerationQuality({ storedQuality: "max" })).toBe("high");
    expect(
      resolveEffectiveGenerationQuality({ storedQuality: "max", requestedQuality: "xhigh" }),
    ).toBe("xhigh");
    expect(resolveEffectiveGenerationQuality({ storedQuality: "standard" })).toBe("standard");
  });

  it("캐릭터 레퍼런스는 선화·채색 각각 최대 5장, 한 종류 1장부터 등록 가능하며 0장은 거부한다", () => {
    const singleValid = registeredCharacterReferenceSetSchema.safeParse({
      characterId: "char-1",
      name: "주은",
      appearanceSummary: "단정한 단발",
      personalityNotes: "차분함",
      lineartRefs: [
        {
          id: "ref-1",
          modality: "lineart",
          label: "정면 선화",
          imageDataUriOrRef: "data:image/png;base64,AAAA",
          width: 512,
          height: 512,
        },
      ],
      colorRefs: [],
    });
    expect(singleValid.success).toBe(true);

    const zeroInvalid = registeredCharacterReferenceSetSchema.safeParse({
      characterId: "char-2",
      name: "빈 캐릭터",
      appearanceSummary: "",
      personalityNotes: "",
      lineartRefs: [],
      colorRefs: [],
    });
    expect(zeroInvalid.success).toBe(false);
  });

  it("스튜디오 매니저 정제 뷰와 CSV 내보내기는 원고·프로젝트·캐릭터·프롬프트 필드를 100% 제거하고 수식 인젝션을 방어한다", () => {
    const row = sanitizeStudioUsageForManager({
      memberId: "user-1",
      displayName: "=위험수식작가",
      email: "artist@example.com",
      role: "creator",
      seatTier: "studio-pro",
      seatAssignmentSummary: "STUDIO-PRO (seat-1)",
      requestedAtIso: "2026-12-08T06:00:00.000Z",
      processingStatus: "delivered",
      creditsUsed: 6,
      projectTitle: "비공개 신작 원고",
      manuscriptDataUri: "data:image/png;base64,SECRET",
      characterName: "비밀 캐릭터",
      sceneInstruction: "절대 노출되면 안 되는 연출 지시문",
    });

    expect(Object.keys(row)).not.toContain("projectTitle");
    expect(Object.keys(row)).not.toContain("manuscriptDataUri");
    expect(Object.keys(row)).not.toContain("characterName");
    expect(Object.keys(row)).not.toContain("sceneInstruction");

    const csv = formatStudioManagerUsageCsv([row]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=위험수식작가");
    expect(csv).not.toContain("비공개 신작 원고");
    expect(csv).not.toContain("절대 노출되면 안 되는 연출 지시문");
  });
});


describe("서버 권위 생성 계약", () => {
  const rights = { status: "unknown", planAtGeneration: "pro", commercialUseAllowed: null, retroactiveUpgradeAllowed: false, rightsNoticeKo: "제공자 권한 확인 전" };
  const asset = { id: "asset-result", stage: "lineart", base64: "AQID", contentType: "image/png", width: 1024, height: 1024, provider: "test", model: "test" };
  const response = {
    jobId: `ls_${"a".repeat(64)}`, requestId: "request", status: "complete", assets: [asset], failures: [], commercialRights: rights,
    settlement: { billingMode: "free-pool", quotedCredits: 0, reservedCredits: 0, committedCredits: 0, releasedCredits: 0, deliveredSheets: 1 },
    quality: { requested: "high", applied: "provider-default", selectable: false },
  };
  const request = { requestId: "request", projectId: "local-project", targetStages: ["lineart"], regionMask: { kind: "rect", x: 0, y: 0, width: 100, height: 100 }, characterId: null, sceneInstruction: "장면", backgroundReferenceRef: null };

  const status = {
    configured: true, provider: "test", model: "test", width: 1024, height: 1024, userDailyLimit: 10,
    references: { configured: true, model: "test", maxReferences: 4, maxEdge: 512 },
    account: { planId: "pro", credits: { available: 5, reserved: 0 } }, commercialRights: rights,
    billing: { mode: "free-pool", creditsPerImage: 0, externalPaidFallback: false },
    quality: { applied: "provider-default", selectable: false },
  };

  it("검증 전 상업 허용으로 바꾼 응답과 음수·무한 크기·단계를 거부한다", () => {
    expect(layeredStageCommercialRightsSchema.safeParse(rights).success).toBe(true);
    expect(layeredStageCommercialRightsSchema.safeParse({ ...rights, commercialUseAllowed: true }).success).toBe(false);
    for (const value of [NaN, Infinity, -1, 0, 4097]) expect(layeredStageGeneratedAssetSchema.safeParse({ ...asset, width: value }).success).toBe(false);
    expect(layeredStageGeneratedAssetSchema.safeParse({ ...asset, base64: "https://example.test/result.png" }).success).toBe(false);
    expect(layeredStageGeneratedAssetSchema.safeParse({ ...asset, view: "front", modality: "color" }).success).toBe(false);
  });

  it("완료 결과·전달 장수·무료 정산 및 중복 에셋 불변식을 지킨다", () => {
    expect(layeredStageGenerationResponseSchema.safeParse(response).success).toBe(true);
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, assets: [] }).success).toBe(false);
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, settlement: { ...response.settlement, committedCredits: 30 } }).success).toBe(false);
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, settlement: { ...response.settlement, deliveredSheets: Infinity } }).success).toBe(false);
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, assets: [asset, asset], settlement: { ...response.settlement, deliveredSheets: 2 } }).success).toBe(false);
  });

  it("요청은 플랜·정산·사용자 주장을 받지 않으며 최초 구도와 피드백 중복을 검증한다", () => {
    expect(regionGenerationRequestSchema.safeParse(request).success).toBe(true);
    for (const field of ["planAtGeneration", "userId", "periodId", "committedCredits"]) expect(regionGenerationRequestSchema.safeParse({ ...request, [field]: "forged" }).success).toBe(false);
    expect(regionGenerationRequestSchema.safeParse({ ...request, targetStages: ["lineart", "lineart"] }).success).toBe(false);
    expect(layeredStageCharacterSheetRequestSchema.safeParse({ requestId: "r", characterName: "인물", conversationBrief: "묘사", mode: "initial", selectedFeedbackViews: ["front"] }).success).toBe(false);
  });

  it("어떤 회원 플랜도 검증되지 않은 상업 이용 허용으로 바꾸지 않는다", () => {
    for (const planAtGeneration of ["free", "starter", "pro", "max", "studio-pro", "studio-max", "rookie-creator"]) {
      const snapshot = { ...rights, planAtGeneration };
      expect(layeredStageCommercialRightsSchema.safeParse(snapshot).success).toBe(true);
      for (const commercialUseAllowed of [true, false]) {
        expect(layeredStageCommercialRightsSchema.safeParse({ ...snapshot, commercialUseAllowed }).success).toBe(false);
      }
    }
  });

  it("상태 응답은 임의 단가나 유료 fallback을 무료 풀 정책으로 표시하지 않는다", () => {
    expect(layeredStageStatusSchema.safeParse(status).success).toBe(true);
    for (const creditsPerImage of [10, 30]) {
      expect(layeredStageStatusSchema.safeParse({ ...status, billing: { ...status.billing, creditsPerImage } }).success).toBe(false);
    }
    expect(layeredStageStatusSchema.safeParse({ ...status, billing: { ...status.billing, externalPaidFallback: true } }).success).toBe(false);
  });

  it("클라이언트 완료 flag와 원가·차감 주장으로 캐릭터 생성이나 정산을 확정하지 않는다", () => {
    const body = { requestId: "r", characterName: "인물", conversationBrief: "묘사", mode: "initial" };
    expect(layeredStageCharacterSheetRequestSchema.safeParse(body).success).toBe(true);
    const claims = {
      views: [{ view: "front", lineartCompleted: true, colorCompleted: true, lineartRefId: "forged", colorRefId: "forged" }],
      creditsToCharge: 30, verifiedCostUsd: 0.07, settlement: { committedCredits: 30 },
    };
    for (const [field, value] of Object.entries(claims)) {
      expect(layeredStageCharacterSheetRequestSchema.safeParse({ ...body, [field]: value }).success).toBe(false);
      expect(regionGenerationRequestSchema.safeParse({ ...request, [field]: value }).success).toBe(false);
    }
  });

  it("무료 풀의 견적·예약·차감·해제를 양수나 음수로 위조할 수 없다", () => {
    for (const field of ["quotedCredits", "reservedCredits", "committedCredits", "releasedCredits"]) {
      for (const value of [-1, 10, 30, Infinity]) {
        const settlement = { ...response.settlement, [field]: value };
        expect(layeredStageGenerationResponseSchema.safeParse({ ...response, settlement }).success).toBe(false);
      }
    }
  });

  it("높은 품질 요청 기록은 제공자가 실제 적용한 품질을 보장하지 않는다", () => {
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, quality: { ...response.quality, requested: "max" } }).success).toBe(true);
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, quality: { ...response.quality, applied: "max" } }).success).toBe(false);
    expect(layeredStageStatusSchema.safeParse({ ...status, quality: { ...status.quality, selectable: true } }).success).toBe(false);
  });

  it("부분 실패의 실제 전달 이미지는 보존하지만 실패가 남은 결과를 완료로 표시하지 않는다", () => {
    const failures = [{ stage: "coloring", code: "UNAVAILABLE", message: "잠시 사용할 수 없어요.", retryable: true }];
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, status: "partial", failures }).success).toBe(true);
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, failures }).success).toBe(false);
    expect(layeredStageGenerationResponseSchema.safeParse({ ...response, status: "partial", failures, settlement: { ...response.settlement, deliveredSheets: 2 } }).success).toBe(false);
  });

  it("사용량 CSV의 공백·BOM 뒤 수식도 중화한다", () => {
    const row = sanitizeStudioUsageForManager({ memberId: "u", displayName: "\uFEFF  =1+1", email: "person@example.test", role: "creator", seatTier: "studio-pro", seatAssignmentSummary: "개인", requestedAtIso: "2026-12-08T00:00:00Z", processingStatus: "delivered", creditsUsed: 0 });
    expect(formatStudioManagerUsageCsv([row])).toContain("'\uFEFF  =1+1");
  });

  it("스케치·군중 생성 대상을 지원하고 4개 상한과 구도·모달리티 정합성을 검증한다", () => {
    expect(LAYERED_DRAWING_STAGES).toEqual(["sketch", "lineart", "coloring", "background"]);
    expect(LAYERED_STAGE_GENERATION_TARGETS).toEqual(["sketch", "lineart", "coloring", "background", "crowd"]);
    expect(regionGenerationRequestSchema.safeParse({ ...request, targetStages: ["sketch", "lineart", "coloring", "background"] }).success).toBe(true);
    expect(regionGenerationRequestSchema.safeParse({ ...request, targetStages: ["crowd"] }).success).toBe(true);
    expect(regionGenerationRequestSchema.safeParse({ ...request, targetStages: ["sketch", "lineart", "coloring", "background", "crowd"] }).success).toBe(false);
    expect(layeredStageGeneratedAssetSchema.safeParse({ ...asset, id: "asset-sketch", stage: "sketch" }).success).toBe(true);
    expect(layeredStageGeneratedAssetSchema.safeParse({ ...asset, id: "asset-crowd", stage: "crowd" }).success).toBe(true);
    expect(layeredStageGeneratedAssetSchema.safeParse({ ...asset, id: "asset-sketch-view", stage: "sketch", view: "front", modality: "lineart" }).success).toBe(false);
    expect(layeredStageGeneratedAssetSchema.safeParse({ ...asset, id: "asset-crowd-view", stage: "crowd", view: "front", modality: "color" }).success).toBe(false);
    expect(layeredStageGenerationResponseSchema.safeParse({
      ...response,
      status: "partial",
      assets: [{ ...asset, id: "asset-sketch", stage: "sketch" }],
      failures: [{ stage: "crowd", code: "UNAVAILABLE", message: "잠시 사용할 수 없어요.", retryable: true }],
    }).success).toBe(true);
  });
});
