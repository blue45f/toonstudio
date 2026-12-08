import { describe, expect, it } from "vitest";

import {
  countDeliveredGenerationSheets,
  layeredStageCommercialRightsSchema,
  layeredStageGeneratedAssetSchema,
  layeredStageGenerationResponseSchema,
  layeredStageCharacterSheetRequestSchema,
  regionGenerationRequestSchema,
  evaluateCommercialRightsAtGeneration,
  evaluateTurnaroundSheetSettlement,
  formatStudioManagerUsageCsv,
  registeredCharacterReferenceSetSchema,
  resolveEffectiveGenerationQuality,
  sanitizeStudioUsageForManager,
  settleSafetyFilteredCostCredits,
} from "./layered-stage-pipeline";

describe("layered-stage-pipeline contracts", () => {
  it("같은 장면 선화+채색은 2장, 반영된 배경 영역은 1장으로 정산하고 자동 재시도는 제외한다", () => {
    expect(
      countDeliveredGenerationSheets({
        lineartDelivered: true,
        coloringDelivered: true,
        appliedBackgroundRegions: 1,
        autoRetryCount: 4,
      }),
    ).toBe(3);

    expect(
      countDeliveredGenerationSheets({
        lineartDelivered: true,
        coloringDelivered: false,
        appliedBackgroundRegions: 0,
      }),
    ).toBe(1);
  });

  it("기존 저장 품질이 xhigh 또는 max이면 새 요청 기본값을 high로 정규화하고 명시 선택은 존중한다", () => {
    expect(resolveEffectiveGenerationQuality({ storedQuality: "xhigh" })).toBe("high");
    expect(resolveEffectiveGenerationQuality({ storedQuality: "max" })).toBe("high");
    expect(
      resolveEffectiveGenerationQuality({ storedQuality: "max", requestedQuality: "xhigh" }),
    ).toBe("xhigh");
    expect(resolveEffectiveGenerationQuality({ storedQuality: "standard" })).toBe("standard");
  });

  it("결과물 생성 당시 플랜 기준으로 상업적 이용 권한을 고정하며 소급 업그레이드를 허용하지 않는다", () => {
    const freeSnap = evaluateCommercialRightsAtGeneration("free");
    const starterSnap = evaluateCommercialRightsAtGeneration("starter");
    const proSnap = evaluateCommercialRightsAtGeneration("pro");
    const studioMaxSnap = evaluateCommercialRightsAtGeneration("studio-max");

    expect(freeSnap.commercialUseAllowed).toBe(false);
    expect(starterSnap.commercialUseAllowed).toBe(false);
    expect(proSnap.commercialUseAllowed).toBe(true);
    expect(studioMaxSnap.commercialUseAllowed).toBe(true);
    expect(freeSnap.retroactiveUpgradeAllowed).toBe(false);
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

  it("캐릭터 3구도 최초 창작은 3구도 선화+채색 모두 완성 시 30크레딧, 일부 미완성 시 0크레딧이며 피드백은 구도당 10크레딧이다", () => {
    const fullInitial = evaluateTurnaroundSheetSettlement({
      mode: "initial",
      views: [
        { view: "front", lineartCompleted: true, colorCompleted: true, lineartRefId: "f-l", colorRefId: "f-c" },
        { view: "side", lineartCompleted: true, colorCompleted: true, lineartRefId: "s-l", colorRefId: "s-c" },
        { view: "back", lineartCompleted: true, colorCompleted: true, lineartRefId: "b-l", colorRefId: "b-c" },
      ],
      supplementalViews: [
        { view: "expression", lineartCompleted: true, colorCompleted: true, lineartRefId: "e-l", colorRefId: "e-c" },
        { view: "pose", lineartCompleted: true, colorCompleted: false, lineartRefId: "p-l", colorRefId: null },
      ],
    });
    expect(fullInitial.registrable).toBe(true);
    expect(fullInitial.creditsToCharge).toBe(30);
    expect(fullInitial.carryOverFreeSupplementalViews).toEqual(["expression"]);

    const partialInitial = evaluateTurnaroundSheetSettlement({
      mode: "initial",
      views: [
        { view: "front", lineartCompleted: true, colorCompleted: true, lineartRefId: "f-l", colorRefId: "f-c" },
        { view: "side", lineartCompleted: true, colorCompleted: false, lineartRefId: "s-l", colorRefId: null },
        { view: "back", lineartCompleted: true, colorCompleted: true, lineartRefId: "b-l", colorRefId: "b-c" },
      ],
    });
    expect(partialInitial.registrable).toBe(false);
    expect(partialInitial.creditsToCharge).toBe(0);

    const twoViewFeedback = evaluateTurnaroundSheetSettlement({
      mode: "feedback",
      selectedFeedbackViews: ["front", "back"],
      views: [
        { view: "front", lineartCompleted: true, colorCompleted: true, lineartRefId: "f-l", colorRefId: "f-c" },
        { view: "side", lineartCompleted: false, colorCompleted: false, lineartRefId: null, colorRefId: null },
        { view: "back", lineartCompleted: true, colorCompleted: true, lineartRefId: "b-l", colorRefId: "b-c" },
      ],
    });
    expect(twoViewFeedback.registrable).toBe(true);
    expect(twoViewFeedback.creditsToCharge).toBe(20);
  });

  it("안전 필터 차단 비용은 $0.01당 1크레딧으로 정산하고 확인 전에는 보류하며 다음 주에서 차감하지 않는다", () => {
    const held = settleSafetyFilteredCostCredits({
      verifiedCostUsd: null,
      quotedCredits: 4,
      remainingPeriodCredits: 10,
    });
    expect(held.state).toBe("held");
    expect(held.deductedFromCurrentPeriod).toBe(0);

    const overage = settleSafetyFilteredCostCredits({
      verifiedCostUsd: 0.07,
      quotedCredits: 4,
      remainingPeriodCredits: 5,
    });
    expect(overage.state).toBe("settled");
    expect(overage.calculatedCredits).toBe(7);
    expect(overage.deductedFromCurrentPeriod).toBe(4);
    expect(overage.deductedFromCurrentPeriod + overage.recordedPeriodOverageNoExtraBill).toBe(overage.calculatedCredits);
    expect(overage.recordedPeriodOverageNoExtraBill).toBe(3);
    expect(overage.nextPeriodCarryOverDeduction).toBe(0);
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

  it("실제 참조가 없는 완료 flag만으로 캐릭터 시트를 등록하지 않는다", () => {
    const result = evaluateTurnaroundSheetSettlement({ mode: "initial", views: ["front", "side", "back"].map((view) => ({ view: view as "front" | "side" | "back", lineartCompleted: true, colorCompleted: true, lineartRefId: null, colorRefId: null })) });
    expect(result.registrable).toBe(false);
    expect(result.creditsToCharge).toBe(0);
  });

  it("확인 비용 계산은 견적과 잔액을 넘겨 차감하지 않고 유한 수만 처리한다", () => {
    const result = settleSafetyFilteredCostCredits({ verifiedCostUsd: 0.07, quotedCredits: 4, remainingPeriodCredits: 5 });
    expect(result.deductedFromCurrentPeriod).toBe(4);
    expect(result.recordedPeriodOverageNoExtraBill).toBe(3);
    expect(settleSafetyFilteredCostCredits({ verifiedCostUsd: 1, quotedCredits: NaN, remainingPeriodCredits: 5 }).state).toBe("held");
    expect(countDeliveredGenerationSheets({ lineartDelivered: false, coloringDelivered: false, appliedBackgroundRegions: NaN })).toBe(0);
  });

  it("사용량 CSV의 공백·BOM 뒤 수식도 중화한다", () => {
    const row = sanitizeStudioUsageForManager({ memberId: "u", displayName: "\uFEFF  =1+1", email: "person@example.test", role: "creator", seatTier: "studio-pro", seatAssignmentSummary: "개인", requestedAtIso: "2026-12-08T00:00:00Z", processingStatus: "delivered", creditsUsed: 0 });
    expect(formatStudioManagerUsageCsv([row])).toContain("'\uFEFF  =1+1");
  });
});
