import { describe, expect, it } from "vitest";

import {
  build3dAssetRightsBomAttestation,
  computeSha256Hex,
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
});
