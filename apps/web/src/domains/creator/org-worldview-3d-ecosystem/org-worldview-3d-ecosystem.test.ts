import { describe, expect, it } from "vitest";

import {
  ORG_TIER_CAPABILITY_MATRIX,
  ORGANIZATION_SCALE_TIERS,
  classifyOrganizationTier,
  evaluateSmallStudioPrintabilityAndCheckoutGate,
  evaluateSoloContinuityTracker,
  getOrganizationTierProfile,
  route3dAssetGenerationWorkflow,
} from "./index";

describe("4단계 조직 규모 역량 매트릭스 · 3D 라우팅 · 운영 게이트", () => {
  it("1인·2인·소규모(3~15인)·대규모(15~500+인) 4단계를 정확히 분류하고 비정상 입력을 차단한다", () => {
    expect(ORGANIZATION_SCALE_TIERS).toEqual(["solo", "duo", "small_studio", "enterprise"]);
    expect(Object.isFrozen(ORG_TIER_CAPABILITY_MATRIX)).toBe(true);

    expect(classifyOrganizationTier({ memberCount: 1 })).toBe("solo");
    expect(classifyOrganizationTier({ memberCount: 2 })).toBe("duo");
    expect(classifyOrganizationTier({ memberCount: 3 })).toBe("small_studio");
    expect(classifyOrganizationTier({ memberCount: 15 })).toBe("small_studio");
    expect(classifyOrganizationTier({ memberCount: 15, requiresMultiLabelIpGovernance: true })).toBe(
      "enterprise",
    );
    expect(classifyOrganizationTier({ memberCount: 16 })).toBe("enterprise");
    expect(classifyOrganizationTier({ memberCount: 500 })).toBe("enterprise");

    expect(() => classifyOrganizationTier({ memberCount: 0 })).toThrow(RangeError);
    expect(() => classifyOrganizationTier({ memberCount: -4 })).toThrow(RangeError);
    expect(() => classifyOrganizationTier({ memberCount: 2.5 })).toThrow(RangeError);

    expect(getOrganizationTierProfile("solo").singleImageToCutSheetMax).toBe(30);
    expect(getOrganizationTierProfile("solo").offlineOpfsSqliteLorePack).toBe(true);
    expect(getOrganizationTierProfile("duo").duoWriteScopeIsolation).toBe(true);
    expect(getOrganizationTierProfile("small_studio").maxDelitSkinsPerGeometry).toBe(5);
    expect(getOrganizationTierProfile("small_studio").episodeCheckoutCutCapacity).toBe(60);
    expect(getOrganizationTierProfile("enterprise").federatedMultiLabelGovernance).toBe(true);
    expect(getOrganizationTierProfile("enterprise").crossMediaMasterHub).toBe(true);
  });

  it("로컬 0원 기본·히어로 MCP 승격·월 크레딧 안전 상한 초과 시 자동 로컬 전환·기업 BYOK GPU를 검증한다", () => {
    const bgProp = route3dAssetGenerationWorkflow({
      tier: "solo",
      assetImportance: "background_prop",
      localBlenderBridgeReady: true,
      estimatedCloudCredits: 40,
      monthlyCreditsUsed: 0,
    });
    expect(bgProp.lane).toBe("local_blender_zero_cost");
    expect(bgProp.estimatedCreditCost).toBe(0);

    const heroOk = route3dAssetGenerationWorkflow({
      tier: "solo",
      assetImportance: "hero_key_asset",
      localBlenderBridgeReady: true,
      estimatedCloudCredits: 50,
      monthlyCreditsUsed: 200,
    });
    expect(heroOk.lane).toBe("cloud_mcp_hero_escalation");
    expect(heroOk.estimatedCreditCost).toBe(50);
    expect(heroOk.capWarningTriggered).toBe(true);

    const heroOverCap = route3dAssetGenerationWorkflow({
      tier: "solo",
      assetImportance: "hero_key_asset",
      localBlenderBridgeReady: false,
      estimatedCloudCredits: 60,
      monthlyCreditsUsed: 260,
    });
    expect(heroOverCap.lane).toBe("procedural_wasm_zero_cost");
    expect(heroOverCap.estimatedCreditCost).toBe(0);
    expect(heroOverCap.fallbackApplied).toBe(true);
    expect(heroOverCap.capWarningTriggered).toBe(true);

    const offline = route3dAssetGenerationWorkflow({
      tier: "duo",
      assetImportance: "hero_key_asset",
      localBlenderBridgeReady: true,
      estimatedCloudCredits: 20,
      monthlyCreditsUsed: 0,
      offlineMode: true,
    });
    expect(offline.lane).toBe("local_blender_zero_cost");
    expect(offline.estimatedCreditCost).toBe(0);

    const enterpriseByok = route3dAssetGenerationWorkflow({
      tier: "enterprise",
      assetImportance: "hero_key_asset",
      localBlenderBridgeReady: false,
      byokGpuClusterReady: true,
      estimatedCloudCredits: 120,
      monthlyCreditsUsed: 1_000,
    });
    expect(enterpriseByok.lane).toBe("byok_onprem_gpu_farm");
    expect(enterpriseByok.estimatedCreditCost).toBe(0);
  });

  it("1인 작가 1장→30컷 시트 상한 및 회차 간 소품·의상·흉터 연속성 오류를 탐지한다", () => {
    const prev = {
      characterId: "char-aria",
      episodeNumber: 12,
      costumeId: "coat-blue",
      activePropIds: ["prop-locket"],
      permanentScarIds: ["scar-left-cheek"],
    };
    const clean = evaluateSoloContinuityTracker({
      tier: "solo",
      requestedSheetCutCount: 30,
      previousEpisode: prev,
      nextEpisode: {
        characterId: "char-aria",
        episodeNumber: 13,
        costumeId: "coat-winter",
        activePropIds: ["prop-locket", "prop-sword"],
        permanentScarIds: ["scar-left-cheek"],
      },
      approvedCostumeChange: true,
    });
    expect(clean.ok).toBe(true);
    expect(clean.cutSheetWithinQuota).toBe(true);

    const broken = evaluateSoloContinuityTracker({
      tier: "solo",
      requestedSheetCutCount: 31,
      previousEpisode: prev,
      nextEpisode: {
        characterId: "char-aria",
        episodeNumber: 13,
        costumeId: "coat-red",
        activePropIds: [],
        permanentScarIds: [],
      },
    });
    expect(broken.ok).toBe(false);
    expect(broken.cutSheetWithinQuota).toBe(false);
    expect(broken.alertsKo.length).toBe(4);
  });

  it("소규모 스튜디오 60컷 체크아웃·레드라인 3D 패치·팀 승인 0cr 굿즈 프린팅 게이트를 검증한다", () => {
    const ok = evaluateSmallStudioPrintabilityAndCheckoutGate({
      tier: "small_studio",
      episodeCutCount: 60,
      activeRedlineCameraPatchCount: 4,
      merchPrintRequest: {
        teamLeadApproved: true,
        nonManifoldEdgeCount: 0,
        minWallThicknessMm: 1.8,
        creditCost: 0,
      },
    });
    expect(ok.allowed).toBe(true);

    const blocked = evaluateSmallStudioPrintabilityAndCheckoutGate({
      tier: "small_studio",
      episodeCutCount: 61,
      activeRedlineCameraPatchCount: 2,
      merchPrintRequest: {
        teamLeadApproved: false,
        nonManifoldEdgeCount: 3,
        minWallThicknessMm: 0.8,
        creditCost: 15,
      },
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.blockReasonsKo.length).toBe(5);
  });
});
