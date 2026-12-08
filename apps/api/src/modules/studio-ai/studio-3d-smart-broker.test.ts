import { describe, expect, it } from "vitest";

import {
  CROSS_MCP_PIPELINE_IDS,
  CROSS_MCP_PIPELINE_PRESETS,
  build3dAssetRightsBomAttestation,
  computeSha256Hex,
  planCrossMcpTwoStagePipeline,
  planSmart3dGenerationRoute,
  verify3dAssetRightsBomAttestation,
  type Smart3dRouteInput,
} from "./studio-3d-smart-broker";
import { MESHY_3D_PROVIDER_ID } from "./studio-meshy-provider";
import { TRIPO_3D_PROVIDER_ID } from "./studio-tripo3d-provider";

const ALL_UP: Smart3dRouteInput["providers"] = {
  meshy: { available: true },
  tripo: { available: true },
  localParametric: { available: true },
};

describe("planSmart3dGenerationRoute", () => {
  it("1순위: R2 시맨틱 캐시 히트 시 0크레딧으로 즉시 반환한다", () => {
    const plan = planSmart3dGenerationRoute({
      intent: "quad-hero-architecture",
      r2SemanticCacheHit: true,
      cachedAssetKey: "r2/catalog/hanok-gate-01.glb",
      monthlyBaseCreditsRemaining: 500,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    });
    expect(plan.allowed).toBe(true);
    expect(plan.target).toBe("r2-semantic-cache");
    expect(plan.billingMode).toBe("zero-cost-cache");
    expect(plan.estimatedCredits).toBe(0);
    expect(plan.serverCreditsCharged).toBe(0);
    expect(plan.cachedAssetKey).toBe("r2/catalog/hanok-gate-01.glb");
  });

  it("2순위: 단순 파라메트릭 가구는 로컬 파라메트릭 Blender(0cr)로 바로 라우팅한다", () => {
    const plan = planSmart3dGenerationRoute({
      intent: "simple-parametric-furniture",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 500,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    });
    expect(plan.target).toBe("local-parametric");
    expect(plan.billingMode).toBe("zero-cost-local");
    expect(plan.estimatedCredits).toBe(0);
    expect(plan.fallbackUsed).toBe(false);
  });

  it("3순위: 캐릭터 리깅·재도장·굿즈·5cr 파츠·UV 화이트모델은 Meshy(BYOK 우선 → 서버 한도)로 라우팅한다", () => {
    const byokRig = planSmart3dGenerationRoute({
      intent: "character-rig-vrm",
      r2SemanticCacheHit: false,
      byok: { meshy: true },
      monthlyBaseCreditsRemaining: 0,
      monthlyPoolTotalCredits: 1_000,
      userMonthlyConsumedCredits: 999,
      providers: ALL_UP,
    });
    expect(byokRig.target).toBe(MESHY_3D_PROVIDER_ID);
    expect(byokRig.billingMode).toBe("byok");
    expect(byokRig.serverCreditsCharged).toBe(0);

    const serverPart = planSmart3dGenerationRoute({
      intent: "part-prop-background",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 100,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    });
    expect(serverPart.target).toBe(MESHY_3D_PROVIDER_ID);
    expect(serverPart.billingMode).toBe("server-monthly-credit");
    expect(serverPart.estimatedCredits).toBe(5);
    expect(serverPart.recommendedModel).toBe("smart-topology");

    const serverMerch = planSmart3dGenerationRoute({
      intent: "merch-3d-prototype",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 200,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    });
    expect(serverMerch.target).toBe(MESHY_3D_PROVIDER_ID);
    expect(serverMerch.estimatedCredits).toBe(36);
  });

  it("4순위: 고정밀 네이티브 쿼드(P2) 배경은 Tripo 우선 → 402 소진 시 Meshy 폴백 → 잔액 0 시 로컬 폴백한다", () => {
    const tripoPrimary = planSmart3dGenerationRoute({
      intent: "quad-hero-architecture",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 200,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    });
    expect(tripoPrimary.target).toBe(TRIPO_3D_PROVIDER_ID);
    expect(tripoPrimary.recommendedModel).toBe("P2-20260801");
    expect(tripoPrimary.fallbackUsed).toBe(false);

    const meshyFallback = planSmart3dGenerationRoute({
      intent: "quad-hero-architecture",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 200,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: {
        tripo: { available: true, creditsExhausted: true },
        meshy: { available: true },
        localParametric: { available: true },
      },
    });
    expect(meshyFallback.target).toBe(MESHY_3D_PROVIDER_ID);
    expect(meshyFallback.fallbackUsed).toBe(true);

    const zeroCreditLocal = planSmart3dGenerationRoute({
      intent: "quad-hero-architecture",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 0,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    });
    expect(zeroCreditLocal.target).toBe("local-parametric");
    expect(zeroCreditLocal.billingMode).toBe("zero-cost-local");
    expect(zeroCreditLocal.estimatedCredits).toBe(0);
    expect(zeroCreditLocal.fallbackUsed).toBe(true);
  });

  it("1인 월 풀 5% 독점 방지 캡 초과 시 서버 크레딧 사용을 차단하고 로컬 폴백(또는 차단)한다", () => {
    // 월 풀 1,000cr -> 5% 캡 = 50cr. 이미 45cr 사용 -> 잔여 5cr이므로 20cr 작업 차단
    const capped = planSmart3dGenerationRoute({
      intent: "quad-hero-architecture",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 500,
      monthlyPoolTotalCredits: 1_000,
      userMonthlyConsumedCredits: 45,
      providers: ALL_UP,
    });
    expect(capped.monopolyCapLimitCredits).toBe(50);
    expect(capped.userRemainingUnderMonopolyCap).toBe(5);
    expect(capped.monopolyCapTriggered).toBe(true);
    expect(capped.target).toBe("local-parametric");

    const blocked = planSmart3dGenerationRoute({
      intent: "quad-hero-architecture",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 500,
      monthlyPoolTotalCredits: 1_000,
      userMonthlyConsumedCredits: 45,
      providers: { ...ALL_UP, localParametric: { available: false } },
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.target).toBe("blocked");
  });

  it("NaN · Infinity · 음수 숫자 입력을 Fail-Closed(RangeError)로 즉시 차단한다", () => {
    const base: Smart3dRouteInput = {
      intent: "skin-retexture",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 100,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    };
    expect(() => planSmart3dGenerationRoute({ ...base, monthlyBaseCreditsRemaining: Number.NaN })).toThrow(RangeError);
    expect(() => planSmart3dGenerationRoute({ ...base, monthlyPoolTotalCredits: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => planSmart3dGenerationRoute({ ...base, userMonthlyConsumedCredits: -1 })).toThrow(RangeError);
    expect(() => planSmart3dGenerationRoute({ ...base, maxSingleUserShareRatio: 0 })).toThrow(RangeError);
    expect(() => planSmart3dGenerationRoute({ ...base, estimatedCreditsOverride: -5 })).toThrow(RangeError);
  });
});

describe("build3dAssetRightsBomAttestation", () => {
  const artworkHash = computeSha256Hex("input-character-turnaround-sheet");
  const glbHash = computeSha256Hex("output-glb-binary-bytes");

  it("paid-api-commercial + no3dAiTrainingClause: true 를 구조화 JSON + SHA-256으로 봉인하고 변조를 감지한다", () => {
    const cert = build3dAssetRightsBomAttestation({
      assetId: "asset-hero-01",
      providerId: MESHY_3D_PROVIDER_ID,
      licenseTier: "paid-api-commercial",
      sourceArtworkSha256: artworkHash,
      outputGlbSha256: glbHash,
      no3dAiTrainingClause: true,
      issuedAtIso: "2026-12-01T15:00:00.000Z",
      creatorId: "creator-hana",
    });

    expect(cert.commercialExportAllowed).toBe(true);
    expect(cert.clearanceStatus).toBe("cleared");
    expect(cert.c2paManifestDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    expect(cert.attestationDigestSha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(verify3dAssetRightsBomAttestation(cert)).toBe(true);

    // 필드 변조 시 검증 실패
    expect(verify3dAssetRightsBomAttestation({ ...cert, outputGlbSha256: artworkHash })).toBe(false);
    expect(verify3dAssetRightsBomAttestation({ ...cert, licenseTier: "non-commercial-restricted" })).toBe(false);
  });

  it("무료 티어(non-commercial-restricted)와 AI 학습 금지 조항 미동의는 상업 출고를 Fail-Closed 차단한다", () => {
    const freeTier = build3dAssetRightsBomAttestation({
      assetId: "asset-free-01",
      providerId: TRIPO_3D_PROVIDER_ID,
      licenseTier: "non-commercial-restricted",
      sourceArtworkSha256: artworkHash,
      outputGlbSha256: glbHash,
      no3dAiTrainingClause: true,
      issuedAtIso: "2026-12-01T15:00:00.000Z",
    });
    expect(freeTier.commercialExportAllowed).toBe(false);
    expect(freeTier.clearanceStatus).toBe("blocked");
    expect(freeTier.blockReasonsKo.length).toBeGreaterThan(0);
    expect(verify3dAssetRightsBomAttestation(freeTier)).toBe(true);

    const noClause = build3dAssetRightsBomAttestation({
      assetId: "asset-noclause-01",
      providerId: MESHY_3D_PROVIDER_ID,
      licenseTier: "paid-api-commercial",
      sourceArtworkSha256: artworkHash,
      outputGlbSha256: glbHash,
      no3dAiTrainingClause: false,
      issuedAtIso: "2026-12-01T15:00:00.000Z",
    });
    expect(noClause.commercialExportAllowed).toBe(false);
    expect(noClause.clearanceStatus).toBe("blocked");

    expect(() =>
      build3dAssetRightsBomAttestation({
        assetId: "asset-bad-hash",
        providerId: MESHY_3D_PROVIDER_ID,
        licenseTier: "paid-api-commercial",
        sourceArtworkSha256: "not-a-sha256",
        outputGlbSha256: glbHash,
        no3dAiTrainingClause: true,
      }),
    ).toThrow(RangeError);
  });

  it("서버 HMAC-SHA256 서명 시 키 없는 클라이언트 자체 위조를 차단한다(SEC-001)", () => {
    const serverSecret = "toonstudio-test-rights-bom-hmac-secret-32b";
    const signed = build3dAssetRightsBomAttestation(
      {
        assetId: "asset-hmac-01",
        providerId: MESHY_3D_PROVIDER_ID,
        licenseTier: "paid-api-commercial",
        sourceArtworkSha256: artworkHash,
        outputGlbSha256: glbHash,
        no3dAiTrainingClause: true,
        issuedAtIso: "2026-12-01T15:00:00.000Z",
        creatorId: "creator-hana",
      },
      { hmacSecret: serverSecret, verifiedJobId: "job_3d_001", verifiedTransport: "byok" },
    );
    expect(signed.signatureAlgorithm).toBe("HMAC-SHA256");
    expect(signed.attestationHmacSha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(
      verify3dAssetRightsBomAttestation(signed, { hmacSecret: serverSecret, requireHmacSignature: true }),
    ).toBe(true);

    // 다른 키·위조 HMAC·키 없는 해시만 맞춘 위조는 거부
    expect(
      verify3dAssetRightsBomAttestation(signed, {
        hmacSecret: "attacker-wrong-secret-0123456789abcd",
        requireHmacSignature: true,
      }),
    ).toBe(false);
    const unsignedForged = build3dAssetRightsBomAttestation({
      assetId: "asset-forged-01",
      providerId: MESHY_3D_PROVIDER_ID,
      licenseTier: "paid-api-commercial",
      sourceArtworkSha256: artworkHash,
      outputGlbSha256: glbHash,
      no3dAiTrainingClause: true,
    });
    expect(
      verify3dAssetRightsBomAttestation(unsignedForged, { hmacSecret: serverSecret, requireHmacSignature: true }),
    ).toBe(false);
  });
});

describe("planCrossMcpTwoStagePipeline", () => {
  it("5대 교차 MCP 2단계 조합(0cr 전처리 포함)을 정확히 계획하고 크레딧을 계산한다", () => {
    expect(CROSS_MCP_PIPELINE_IDS).toHaveLength(5);

    const mvChar = planCrossMcpTwoStagePipeline({
      pipelineId: "multiview-character-rig",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 500,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    });
    expect(mvChar.status).toBe("planned");
    expect(mvChar.zeroCreditStepsCount).toBe(1);
    expect(mvChar.steps.map((s) => s.mcpTool)).toEqual([
      "tripo_generate_multiview_images",
      "meshy_multi_image_to_3d",
      "meshy_rig",
    ]);
    expect(mvChar.totalEstimatedCredits).toBe(35);
    expect(mvChar.serverCreditsCharged).toBe(35);

    const splitProp = planCrossMcpTwoStagePipeline({
      pipelineId: "scene-split-smart-props",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 100,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: {
        // Tripo 유료 크레딧이 소진되어도 0cr split_image 전처리는 정상 통과한다.
        tripo: { available: true, creditsExhausted: true },
        meshy: { available: true },
        localParametric: { available: true },
      },
    });
    expect(splitProp.status).toBe("planned");
    expect(splitProp.steps[0]?.mcpTool).toBe("tripo_split_image");
    expect(splitProp.steps[0]?.zeroCredit).toBe(true);
    expect(splitProp.serverCreditsCharged).toBe(5);

    const partsDelight = planCrossMcpTwoStagePipeline({
      pipelineId: "parts-retopo-delight-retexture",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 200,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
    });
    expect(partsDelight.status).toBe("planned");
    expect(partsDelight.zeroCreditStepsCount).toBe(2);
    expect(partsDelight.steps.map((s) => s.mcpTool)).toEqual([
      "tripo_import_model",
      "tripo_segment_model",
      "tripo_complete_model",
      "tripo_smart_low_poly_model",
      "meshy_retexture",
    ]);
    expect(partsDelight.totalEstimatedCredits).toBe(35);

    const uvUpscale = planCrossMcpTwoStagePipeline({
      pipelineId: "uv-white-to-ultra-upscale",
      r2SemanticCacheHit: false,
      byok: { tripo: true },
      monthlyBaseCreditsRemaining: 100,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
      options: { upscaleResolution: "8k" },
    });
    expect(uvUpscale.status).toBe("planned");
    expect(uvUpscale.totalEstimatedCredits).toBe(25);
    // Tripo 8K 업스케일(15cr)은 BYOK이므로 서버에서는 Meshy 10cr만 차감한다.
    expect(uvUpscale.serverCreditsCharged).toBe(10);

    const merchMotion = planCrossMcpTwoStagePipeline({
      pipelineId: "motion-vrma-and-printable-merch",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 200,
      monthlyPoolTotalCredits: 10_000,
      userMonthlyConsumedCredits: 0,
      providers: ALL_UP,
      options: { merchType: "keycap", motionSegments: 3 },
    });
    expect(merchMotion.status).toBe("planned");
    expect(merchMotion.zeroCreditStepsCount).toBe(2);
    expect(merchMotion.steps.map((s) => s.mcpTool)).toEqual([
      "tripo_text_to_motion",
      "tripo_export_model",
      "meshy_creative_lab",
      "meshy_analyze_printability",
      "meshy_process_multicolor",
    ]);
    expect(merchMotion.totalEstimatedCredits).toBe(82);
    expect(CROSS_MCP_PIPELINE_PRESETS["motion-vrma-and-printable-merch"].intent).toBe(
      "merch-3d-prototype",
    );
  });

  it("R2 캐시 히트·5% 독점 캡 폴백·Fail-Closed 차단·비정상 입력 거부를 검증한다", () => {
    const cached = planCrossMcpTwoStagePipeline({
      pipelineId: "multiview-character-rig",
      r2SemanticCacheHit: true,
      cachedAssetKey: "r2/vrm/hero-01.glb",
      monthlyBaseCreditsRemaining: 0,
      monthlyPoolTotalCredits: 1_000,
      userMonthlyConsumedCredits: 999,
      providers: {
        meshy: { available: false },
        tripo: { available: false },
        localParametric: { available: false },
      },
    });
    expect(cached.status).toBe("cached");
    expect(cached.serverCreditsCharged).toBe(0);
    expect(cached.cachedAssetKey).toBe("r2/vrm/hero-01.glb");

    const cappedFallback = planCrossMcpTwoStagePipeline({
      pipelineId: "multiview-character-rig",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 500,
      monthlyPoolTotalCredits: 1_000, // 5% = 50cr
      userMonthlyConsumedCredits: 30, // 잔여 20cr < 35cr 필요
      providers: ALL_UP,
    });
    expect(cappedFallback.status).toBe("fallback-local");
    expect(cappedFallback.monopolyCapTriggered).toBe(true);
    expect(cappedFallback.serverCreditsCharged).toBe(0);

    const blocked = planCrossMcpTwoStagePipeline({
      pipelineId: "multiview-character-rig",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 500,
      monthlyPoolTotalCredits: 1_000,
      userMonthlyConsumedCredits: 30,
      providers: { ...ALL_UP, localParametric: { available: false } },
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.status).toBe("blocked");

    expect(() =>
      planCrossMcpTwoStagePipeline({
        pipelineId: "motion-vrma-and-printable-merch",
        r2SemanticCacheHit: false,
        monthlyBaseCreditsRemaining: 100,
        monthlyPoolTotalCredits: 10_000,
        userMonthlyConsumedCredits: 0,
        providers: ALL_UP,
        options: { motionSegments: 6 },
      }),
    ).toThrow(RangeError);
  });
});
