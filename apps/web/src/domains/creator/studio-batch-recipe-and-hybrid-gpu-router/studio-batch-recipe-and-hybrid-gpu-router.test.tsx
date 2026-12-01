// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BATCH_PIPELINE_STAGES,
  DEADLINE_RECIPE_PRESETS,
  DEFAULT_OPFS_PIPELINE_CACHE_MAX_BYTES,
  DeadlineBatchAndGpuRouterPanel,
  HYBRID_GPU_WORKLOAD_KINDS,
  HYBRID_WORKLOAD_CATALOG,
  MAX_OPFS_PIPELINE_CACHE_ENTRIES,
  PLATFORM_DELIVERY_PROFILES,
  PLATFORM_DELIVERY_TARGET_IDS,
  WGSL_BRUSH_TYPES,
  WGSL_COLOR_SPACES,
  WGSL_TILE_SIZES,
  assertSafeNonNegativeKrw,
  auditEpisodeRightsBom,
  canonicalSerializeJson,
  computeHmacSha256Hex,
  computeSafeVerticalSlices,
  computeSha256Bytes,
  computeSha256Hex,
  constantTimeEqualHex,
  createInMemoryOpfsPipelineBackend,
  createOpfsPipelineCacheStore,
  createServerGpuBudgetLedger,
  dispatchHybridGpuJobWithLedger,
  estimateServerGpuCostKrw,
  executeDeadlineBatchRecipe,
  routeHybridGpuComputeJob,
  signWatermarkedProofDigest,
  specializeWgslMicroShader,
  verifyWatermarkedProofDigest,
  type DeviceComputeProfile,
  type EpisodeLocaleTextTrack,
  type EpisodeUsedAsset,
  type ProtectedVerticalBand,
} from "./index";

afterEach(() => {
  cleanup();
});

const CLEAN_ASSETS: readonly EpisodeUsedAsset[] = [
  {
    assetId: "brush-01",
    name: "잉크 펜 마스터",
    category: "brush",
    licenseStatus: "commercial-allowed",
    allowedRegions: ["GLOBAL"],
  },
  {
    assetId: "bg3d-02",
    name: "교실 3D 배경",
    category: "bg3d",
    licenseStatus: "attribution-required",
    allowedRegions: ["KR", "GLOBAL-EN", "JP", "MENA"],
    attributionText: "Studio 3D Catalog (CC-BY)",
  },
];

const ALL_LOCALE_TRACKS: readonly EpisodeLocaleTextTrack[] = [
  { localeCode: "ko-KR", bubbleCount: 24, verifiedSafeMarginPx: 30, rtlMirroredApplied: false },
  { localeCode: "en-US", bubbleCount: 24, verifiedSafeMarginPx: 30, rtlMirroredApplied: false },
  { localeCode: "ja-JP", bubbleCount: 24, verifiedSafeMarginPx: 40, rtlMirroredApplied: false },
  { localeCode: "ar-SA", bubbleCount: 24, verifiedSafeMarginPx: 32, rtlMirroredApplied: true },
];

const HEALTHY_DEVICE: DeviceComputeProfile = {
  webgpuAvailable: true,
  webgpuDeviceLost: false,
  vramTierGb: 12,
  thermalState: "nominal",
  batteryPct: 95,
  isOnAcPower: true,
  prefersLowPower: false,
};

const CONSTRAINED_LAPTOP: DeviceComputeProfile = {
  webgpuAvailable: true,
  webgpuDeviceLost: false,
  vramTierGb: 4,
  thermalState: "serious",
  batteryPct: 28,
  isOnAcPower: false,
  prefersLowPower: true,
};

describe("crypto-digest-utils (FIPS 180-4 & RFC 2104)", () => {
  it("표준 SHA-256 및 HMAC-SHA256 테스트 벡터와 정규 JSON 직렬화를 만족한다", () => {
    expect(computeSha256Bytes("abc")).toHaveLength(32);
    expect(computeSha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(computeHmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
    expect(constantTimeEqualHex("abcd", "abcd")).toBe(true);
    expect(constantTimeEqualHex("abcd", "abce")).toBe(false);
    expect(canonicalSerializeJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      canonicalSerializeJson({ a: { c: 3, d: 2 }, b: 1 }),
    );
  });
});

describe("deadline-batch-recipe-engine", () => {
  it("대사 말풍선과 얼굴 보호 구간을 침범하지 않도록 절단선을 이동하고, 불가 시 경고를 남긴다", () => {
    const protectedBands: readonly ProtectedVerticalBand[] = [
      { id: "face-1", kind: "character-face", topPx: 1200, bottomPx: 1360 },
      { id: "bubble-2", kind: "speech-bubble", topPx: 2360, bottomPx: 2540 },
    ];
    const plan = computeSafeVerticalSlices({
      totalHeightPx: 3600,
      maxSliceHeightPx: 1280,
      protectedBands,
    });

    expect(plan.avoidedCutCount).toBeGreaterThanOrEqual(2);
    expect(plan.warnings).toHaveLength(0);
    expect(plan.slices[0]?.startYPx).toBe(0);
    expect(plan.slices[plan.slices.length - 1]?.endYPx).toBe(3600);
    for (let i = 0; i < plan.slices.length; i += 1) {
      const slice = plan.slices[i];
      expect(slice.heightPx).toBeLessThanOrEqual(1280);
      expect(slice.intrudedBandIds).toHaveLength(0);
      if (i > 0) {
        expect(slice.startYPx).toBe(plan.slices[i - 1]?.endYPx);
      }
      if (slice.endYPx < 3600) {
        for (const band of protectedBands) {
          expect(slice.endYPx <= band.topPx || slice.endYPx >= band.bottomPx).toBe(true);
        }
      }
    }

    // 보호 구간이 최대 슬라이스 허용 폭보다 긴 경우: 최소 높이 난도질 대신 idealCut(1280px) 선택 + 명시적 경고
    const forcedPlan = computeSafeVerticalSlices({
      totalHeightPx: 2600,
      maxSliceHeightPx: 1280,
      minSliceHeightPx: 320,
      protectedBands: [{ id: "tall-face-panel", kind: "character-face", topPx: 200, bottomPx: 1800 }],
    });
    expect(forcedPlan.warnings).toHaveLength(1);
    expect(forcedPlan.warnings[0]?.code).toBe("forced-protected-band-split");
    expect(forcedPlan.warnings[0]?.intrudedBandIds).toContain("tall-face-panel");
    expect(forcedPlan.warnings[0]?.cutYPx).toBe(1280);
  });

  it("Rights BOM fail-closed 게이트가 비상업·만료·미확인·지역 미허용 에셋의 상업 납품을 차단한다", () => {
    const riskyAssets: readonly EpisodeUsedAsset[] = [
      ...CLEAN_ASSETS,
      {
        assetId: "font-personal-99",
        name: "개인용 손글씨 폰트",
        category: "font",
        licenseStatus: "personal-only",
        allowedRegions: ["GLOBAL"],
      },
      {
        assetId: "tex-jp-missing",
        name: "한국 한정 텍스처",
        category: "texture",
        licenseStatus: "commercial-allowed",
        allowedRegions: ["KR"],
      },
      {
        assetId: "brush-expired-07",
        name: "기간 만료 브러시",
        category: "brush",
        licenseStatus: "commercial-allowed",
        allowedRegions: ["GLOBAL"],
        expiresAtIso: "2026-01-01T00:00:00.000Z",
      },
      {
        assetId: "bg-unknown-11",
        name: "출처 미확인 배경",
        category: "bg3d",
        licenseStatus: "unknown",
        allowedRegions: ["GLOBAL"],
      },
    ];

    const audit = auditEpisodeRightsBom(
      riskyAssets,
      ["naver-webtoon", "global-webtoon-jp", "pd-watermarked-proof"],
      { evaluatedAtIso: "2026-12-01T00:00:00.000Z", allowInternalProofWithRightsWarning: true },
    );
    expect(audit.commercialCleared).toBe(false);
    expect(audit.blockedByTarget["naver-webtoon"].map((f) => f.assetId)).toEqual(
      expect.arrayContaining(["font-personal-99", "brush-expired-07", "bg-unknown-11"]),
    );
    expect(audit.blockedByTarget["global-webtoon-jp"].some((f) => f.reasonCode === "region-not-licensed")).toBe(true);
    expect(audit.blockedByTarget["pd-watermarked-proof"]).toHaveLength(0);
    expect(audit.internalProofWarningFlags[0]).toContain("RIGHTS-WARNING:");
    expect(audit.attributionNotices).toContain("Studio 3D Catalog (CC-BY)");

    const strictInternalAudit = auditEpisodeRightsBom(
      riskyAssets,
      ["pd-watermarked-proof"],
      { evaluatedAtIso: "2026-12-01T00:00:00.000Z", allowInternalProofWithRightsWarning: false },
    );
    expect(strictInternalAudit.blockedByTarget["pd-watermarked-proof"].length).toBeGreaterThan(0);
  });

  it("CP/PD 교정본 HMAC 워터마크 서명을 검증하고 상업 클린본 경로와 엄격 분리한다", () => {
    const key = "ep024-pd-proof-verification-key";
    const seal = signWatermarkedProofDigest({
      episodeId: "EP-024",
      reviewerId: "cp-kim",
      issuedAtIso: "2026-12-01T10:00:00.000Z",
      contentDigestHex: computeSha256Hex("episode-24-payload"),
      warningFlags: ["RIGHTS-WARNING:1-UNRESOLVED"],
      signingKey: key,
    });
    expect(seal.commercialDeliveryProhibited).toBe(true);
    expect(seal.visibleWatermarkText).toContain("cp-kim");
    expect(seal.invisibleWatermarkPayload).toContain(seal.hmacSha256Hex);
    expect(verifyWatermarkedProofDigest(seal, key)).toBe(true);
    expect(verifyWatermarkedProofDigest({ ...seal, reviewerId: "tampered-id" }, key)).toBe(false);
    expect(verifyWatermarkedProofDigest(seal, "wrong-key")).toBe(false);
  });

  it("타깃 독립 실패 격리, AbortSignal 취소 및 체크포인트 재개로 동일 매니페스트를 봉인한다", () => {
    expect(BATCH_PIPELINE_STAGES).toHaveLength(5);
    expect(PLATFORM_DELIVERY_TARGET_IDS).toHaveLength(6);
    expect(PLATFORM_DELIVERY_PROFILES["naver-webtoon"].widthPx).toBe(690);
    expect(PLATFORM_DELIVERY_PROFILES["kakao-page"].packaging).toBe("zip-archive");
    expect(PLATFORM_DELIVERY_PROFILES["global-webtoon-jp"].writingMode).toBe("vertical-rl");
    expect(PLATFORM_DELIVERY_PROFILES["global-webtoon-ar"].rtlMirrored).toBe(true);
    expect(DEADLINE_RECIPE_PRESETS).toHaveLength(3);

    // 1) 아랍어 트랙 누락 시 AR만 실패하고 네이버·카카오는 정상 완료(체크포인트 보존)
    const partial = executeDeadlineBatchRecipe({
      episodeId: "EP-101",
      episodeTitle: "제101화 결전",
      totalHeightPx: 4200,
      sourceWidthPx: 1600,
      targetIds: ["naver-webtoon", "kakao-page", "global-webtoon-ar", "pd-watermarked-proof"],
      usedAssets: CLEAN_ASSETS,
      protectedBands: [{ id: "face-1", kind: "character-face", topPx: 1200, bottomPx: 1360 }],
      localeTracks: ALL_LOCALE_TRACKS.filter((track) => track.localeCode !== "ar-SA"),
      reviewerId: "pd-lee",
      proofSigningKey: "k9f4c2a8e1b7d305a6c9e2f4b8d01234",
      executedAtIso: "2026-12-01T09:00:00.000Z",
    });
    expect(partial.status).toBe("partial-failure");
    expect(partial.targets.find((t) => t.targetId === "naver-webtoon")?.status).toBe("completed");
    expect(partial.targets.find((t) => t.targetId === "naver-webtoon")?.outputDirectory).toMatch(/^commercial-clean\//);
    expect(partial.targets.find((t) => t.targetId === "naver-webtoon")?.watermarkSeal).toBeNull();
    expect(partial.targets.find((t) => t.targetId === "global-webtoon-ar")?.status).toBe("failed");
    expect(partial.targets.find((t) => t.targetId === "pd-watermarked-proof")?.outputDirectory).toMatch(/^proof-internal\//);
    expect(partial.targets.find((t) => t.targetId === "pd-watermarked-proof")?.watermarkSeal?.hmacSha256Hex).toHaveLength(64);

    // 2) AbortSignal 중단 후 서명된 checkpoint로 재개 시 완료 타깃 재사용 + 동일 recipeDigestHex
    const signingKey = "c7a1d9e3f5024861b2d4f6a8c0e21357";
    const fullRequest = {
      episodeId: "EP-102",
      episodeTitle: "제102화 여명",
      totalHeightPx: 3800,
      sourceWidthPx: 1600,
      targetIds: ["naver-webtoon", "kakao-page", "global-webtoon-en", "pd-watermarked-proof"] as const,
      usedAssets: CLEAN_ASSETS,
      protectedBands: [],
      localeTracks: ALL_LOCALE_TRACKS,
      reviewerId: "pd-lee",
      proofSigningKey: signingKey,
      checkpointSigningKey: signingKey,
      executedAtIso: "2026-12-01T09:00:00.000Z",
    };
    const baseline = executeDeadlineBatchRecipe(fullRequest);
    const controller = new AbortController();
    const cancelled = executeDeadlineBatchRecipe(fullRequest, {
      signal: controller.signal,
      onBeforeTarget: (targetId) => {
        if (targetId === "global-webtoon-en") controller.abort();
      },
    });
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.checkpoint.checkpointSigned).toBe(true);
    expect(cancelled.checkpoint.pendingTargetIds).toEqual(["global-webtoon-en", "pd-watermarked-proof"]);

    const resumed = executeDeadlineBatchRecipe(fullRequest, {
      resumeFromCheckpoint: cancelled.checkpoint,
      checkpointSigningKey: signingKey,
    });
    expect(resumed.status).toBe("completed");
    expect(resumed.targets.find((t) => t.targetId === "naver-webtoon")?.resumedFromCheckpoint).toBe(true);
    expect(resumed.targets.find((t) => t.targetId === "global-webtoon-en")?.resumedFromCheckpoint).toBe(false);
    expect(resumed.recipeDigestHex).toBe(baseline.recipeDigestHex);
  });
});

describe("wgsl-shader-specialization & OPFS LRU pipeline cache", () => {
  it("활성 옵션에 따라 불필요한 분기·바인딩·지시어를 정적 제거하고 결정론적 캐시 키를 생성한다", () => {
    expect(WGSL_BRUSH_TYPES).toHaveLength(5);
    expect(WGSL_COLOR_SPACES).toHaveLength(3);
    expect(WGSL_TILE_SIZES).toHaveLength(3);
    expect(MAX_OPFS_PIPELINE_CACHE_ENTRIES).toBe(128);
    expect(DEFAULT_OPFS_PIPELINE_CACHE_MAX_BYTES).toBe(4 * 1024 * 1024);

    const minimal = specializeWgslMicroShader({
      shaderVersion: "2026.12.1",
      adapterFingerprint: "apple-m3-pro",
      brushType: "ink-pen",
      hasNormalChannel: false,
      hasDepthChannel: false,
      colorSpace: "srgb",
      tileSize: 16,
      supportsSubgroups: false,
      supportsShaderF16: false,
    });
    expect(minimal.eliminatedBranchCount).toBe(12);
    expect(minimal.wgslSource).not.toContain("normal_channel");
    expect(minimal.wgslSource).not.toContain("depth_channel");
    expect(minimal.wgslSource).not.toContain("enable f16;");
    expect(minimal.wgslSource).not.toContain("enable subgroups;");
    expect(minimal.wgslSource).toContain("@workgroup_size(8, 8, 1)");

    const fullFeature = specializeWgslMicroShader({
      shaderVersion: "2026.12.1",
      adapterFingerprint: "apple-m3-pro",
      brushType: "npr-contour",
      hasNormalChannel: true,
      hasDepthChannel: true,
      colorSpace: "linear-f16",
      tileSize: 64,
      supportsSubgroups: true,
      supportsShaderF16: true,
    });
    expect(fullFeature.wgslSource).toContain("enable f16;");
    expect(fullFeature.wgslSource).toContain("enable subgroups;");
    expect(fullFeature.wgslSource).toContain("normal_channel");
    expect(fullFeature.wgslSource).toContain("depth_channel");
    expect(fullFeature.wgslSource).toContain("@workgroup_size(16, 16, 1)");
    expect(fullFeature.pipelineCacheKey).not.toBe(minimal.pipelineCacheKey);
  });

  it("OPFS LRU 캐시가 maxEntries/바이트 상한을 강제하고 버전·어댑터 변경 시 fail-closed 무효화한다", async () => {
    const backend = createInMemoryOpfsPipelineBackend();
    let clock = 1000;
    const storeV1 = createOpfsPipelineCacheStore({
      shaderVersion: "2026.12.1",
      adapterFingerprint: "adapter-a",
      maxEntries: 2,
      backend,
      nowMs: () => {
        clock += 10;
        return clock;
      },
    });

    const specA = {
      shaderVersion: "2026.12.1",
      adapterFingerprint: "adapter-a",
      brushType: "ink-pen" as const,
      hasNormalChannel: false,
      hasDepthChannel: false,
      colorSpace: "srgb" as const,
      tileSize: 16 as const,
      supportsSubgroups: false,
      supportsShaderF16: false,
    };
    const specB = { ...specA, brushType: "watercolor-wet" as const };
    const specC = { ...specA, brushType: "airbrush-soft" as const };

    const firstA = await storeV1.compileOrFetch(specA);
    expect(firstA.cacheHit).toBe(false);
    await storeV1.compileOrFetch(specB);
    // specA를 다시 조회해 MRU로 승격 -> specB가 LRU 축출 대상이 되어야 함
    const hitA = await storeV1.compileOrFetch(specA);
    expect(hitA.cacheHit).toBe(true);
    await storeV1.compileOrFetch(specC);

    expect(storeV1.getStats().entryCount).toBe(2);
    expect(storeV1.getStats().evictions).toBe(1);
    expect(await storeV1.get(firstA.shader.pipelineCacheKey)).not.toBeNull();
    expect(await storeV1.get(specializeWgslMicroShader(specB).pipelineCacheKey)).toBeNull();

    // 셰이더 버전 업그레이드 시 기존 캐시를 fail-closed 무효화
    const storeV2 = createOpfsPipelineCacheStore({
      shaderVersion: "2026.12.2",
      adapterFingerprint: "adapter-a",
      maxEntries: 200,
      backend,
    });
    expect(storeV2.getStats().maxEntries).toBe(MAX_OPFS_PIPELINE_CACHE_ENTRIES);
    expect(await storeV2.get(firstA.shader.pipelineCacheKey)).toBeNull();
    expect(storeV2.getStats().invalidations).toBeGreaterThanOrEqual(2);
    expect(storeV2.getStats().entryCount).toBe(0);
  });
});

describe("hybrid-gpu-compute-router & 2-phase KRW budget ledger", () => {
  it("정수 KRW 검증과 온디바이스 우선·WebGPU 폴백·예산 상한 가드 라우팅을 보장한다", () => {
    expect(HYBRID_GPU_WORKLOAD_KINDS).toHaveLength(6);
    expect(HYBRID_WORKLOAD_CATALOG["realtime-brush-stroke"].interactive).toBe(true);
    expect(() => assertSafeNonNegativeKrw(Number.NaN, "test")).toThrow(RangeError);
    expect(() => assertSafeNonNegativeKrw(Number.POSITIVE_INFINITY, "test")).toThrow(RangeError);
    expect(() => assertSafeNonNegativeKrw(-100, "test")).toThrow(RangeError);
    expect(() => assertSafeNonNegativeKrw(12.5, "test")).toThrow(RangeError);
    expect(estimateServerGpuCostKrw("heavy-4k-upscale-batch", 4)).toBe(1800);

    const budget = {
      monthlyBudgetKrw: 10_000,
      spentKrw: 7_000,
      hardCapEnforced: true,
      perJobMaxKrw: 3_500,
    };

    // 1) 일상 브러시는 로컬 WebGPU 최우선, WebGPU 미지원/디바이스 로스트 시 WASM64/CPU 폴백
    const brushOk = routeHybridGpuComputeJob(
      { jobId: "j-brush", workload: "realtime-brush-stroke", complexityUnits: 1, userExplicitlyApprovedServerGpu: true },
      HEALTHY_DEVICE,
      budget,
    );
    expect(brushOk.route).toBe("on-device-webgpu");
    expect(brushOk.estimatedServerCostKrw).toBe(0);

    const brushFallback = routeHybridGpuComputeJob(
      { jobId: "j-lost", workload: "bg3d-npr-line-extract", complexityUnits: 2, userExplicitlyApprovedServerGpu: true },
      { ...HEALTHY_DEVICE, webgpuDeviceLost: true },
      budget,
    );
    expect(brushFallback.route).toBe("on-device-wasm-cpu");

    // 2) 고부하 4K 업스케일: 미승인 시 로컬 저부하 강등, 승인+상한 통과 시 server-gpu-capped
    const unapproved = routeHybridGpuComputeJob(
      { jobId: "j-4k-no", workload: "heavy-4k-upscale-batch", complexityUnits: 5, userExplicitlyApprovedServerGpu: false },
      CONSTRAINED_LAPTOP,
      budget,
    );
    expect(unapproved.route).toBe("queued-offpeak-or-local-downgrade");
    expect(unapproved.blockReasonCode).toBe("server-approval-required");

    const approved = routeHybridGpuComputeJob(
      { jobId: "j-4k-ok", workload: "heavy-4k-upscale-batch", complexityUnits: 5, userExplicitlyApprovedServerGpu: true },
      CONSTRAINED_LAPTOP,
      budget,
    );
    expect(approved.route).toBe("server-gpu-capped");
    expect(approved.estimatedServerCostKrw).toBe(2250);

    // 3) 월간 상한 초과 시 fail-closed 차단(초과 과금 0원)
    const overMonthly = routeHybridGpuComputeJob(
      { jobId: "j-vid-over", workload: "video-animatic-transcode", complexityUnits: 6, userExplicitlyApprovedServerGpu: true },
      CONSTRAINED_LAPTOP,
      { ...budget, perJobMaxKrw: 5_000 },
    );
    expect(overMonthly.route).toBe("queued-offpeak-or-local-downgrade");
    expect(overMonthly.blockReasonCode).toBe("monthly-hard-cap-reached");
    expect(overMonthly.estimatedServerCostKrw).toBe(0);
  });

  it("2단계 reserve → commit / release 원장이 동시 작업 레이스에서도 월간 예산을 절대 초과하지 않는다", () => {
    const ledger = createServerGpuBudgetLedger({
      monthlyBudgetKrw: 5_000,
      spentKrw: 1_000,
      hardCapEnforced: true,
      perJobMaxKrw: 2_500,
    });

    // 10건 동시 요청(건당 1,800원): 잔여 4,000원 -> 최대 2건(3,600원)만 예약, 나머지 8건은 즉시 강등!
    const dispatches = Array.from({ length: 10 }, (_, idx) =>
      dispatchHybridGpuJobWithLedger(
        {
          jobId: `concurrent-job-${idx}`,
          workload: "heavy-4k-upscale-batch",
          complexityUnits: 4,
          userExplicitlyApprovedServerGpu: true,
        },
        CONSTRAINED_LAPTOP,
        ledger,
      ),
    );
    const serverApproved = dispatches.filter((d) => d.decision.route === "server-gpu-capped");
    const downgraded = dispatches.filter((d) => d.decision.route === "queued-offpeak-or-local-downgrade");
    expect(serverApproved).toHaveLength(2);
    expect(downgraded).toHaveLength(8);
    expect(ledger.getSnapshot().spentKrw + ledger.getSnapshot().reservedKrw).toBe(4_600);
    expect(ledger.getSnapshot().remainingKrw).toBe(400);

    // 첫 번째 작업은 예약액(1,800원)보다 적은 1,200원으로 확정 -> 600원 자동 환급
    const overCommit = ledger.commit("concurrent-job-0", 1_900);
    expect(overCommit.ok).toBe(false);
    const partialCommit = ledger.commit("concurrent-job-0", 1_200);
    expect(partialCommit.ok).toBe(true);
    if (partialCommit.ok) expect(partialCommit.refundedKrw).toBe(600);

    // 두 번째 작업은 실패 롤백(release) -> 1,800원 전액 반환
    const released = ledger.release("concurrent-job-1");
    expect(released.ok).toBe(true);
    expect(ledger.getSnapshot().spentKrw).toBe(2_200);
    expect(ledger.getSnapshot().reservedKrw).toBe(0);
    expect(ledger.getSnapshot().remainingKrw).toBe(2_800);
  });
});

describe("DeadlineBatchAndGpuRouterPanel UI & 정적 위생 가드", () => {
  it("프리셋 전환, 원클릭 실행, Rights BOM 차단 표시, 전문가 WGSL·라우팅 시뮬레이터를 정상 동작한다", async () => {
    const onExecuted = vi.fn();
    render(<DeadlineBatchAndGpuRouterPanel onBatchExecuted={onExecuted} />);

    expect(screen.getByTestId("rights-bom-status-badge").textContent).toContain("상업 납품 통과");
    expect(screen.getByTestId("slice-preview-avoided").textContent).toMatch(/^\d+건$/);
    fireEvent.click(screen.getByTestId("preset-btn-global-simulpub-full"));
    fireEvent.click(screen.getByTestId("run-deadline-batch-btn"));

    expect(onExecuted).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("batch-execution-live-region").textContent).toContain("실행 #1 · 배치 완료 (completed)");
    expect(screen.getByTestId("batch-execution-live-region").textContent).toContain("commercial-clean/naver-webtoon");
    expect(screen.getByTestId("batch-execution-live-region").textContent).toContain("proof-internal/pd-watermarked-proof");

    // 전문가 드로어: WGSL 캐시 적중 검증 및 라우팅 시뮬레이터 상호작용
    await waitFor(() => {
      expect(screen.getByTestId("expert-cache-summary-badge").textContent).toContain("1/128");
    });
    fireEvent.click(screen.getByTestId("probe-wgsl-cache-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("expert-cache-summary-badge").textContent).toContain("적중률 50%");
    });

    fireEvent.change(screen.getByTestId("sim-thermal-select"), { target: { value: "serious" } });
    expect(screen.getByTestId("sim-route-verdict").textContent).toContain("로컬 분할 / 상한 보호 대기");
    fireEvent.click(screen.getByTestId("sim-server-approve-toggle"));
    expect(screen.getByTestId("sim-route-verdict").textContent).toContain("예산 상한 서버 GPU");

    // Rights BOM 차단 시나리오 UI 확인
    cleanup();
    render(
      <DeadlineBatchAndGpuRouterPanel
        usedAssets={[
          {
            assetId: "blocked-personal-font",
            name: "개인 전용 폰트",
            category: "font",
            licenseStatus: "personal-only",
            allowedRegions: ["GLOBAL"],
          },
        ]}
      />,
    );
    expect(screen.getByTestId("rights-bom-status-badge").textContent).toContain("Rights BOM 차단");
    expect(screen.getByTestId("rights-bom-block-callout").textContent).toContain("blocked-personal-font");
  });

  it("트랙 디렉터리 내 모든 파일이 줄 수 상한과 안티슬롭·위생 규약을 100% 준수한다", () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const files = fs
      .readdirSync(dir)
      .filter((name: string) => name.endsWith(".ts") || name.endsWith(".tsx"));

    const forbiddenPatterns: readonly { readonly label: string; readonly re: RegExp }[] = [
      { label: "sparkle-icon", re: new RegExp(["Spark", "les"].join("")) },
      { label: "sparkle-emoji", re: new RegExp("\\u2728") },
      { label: "wildcard-transition", re: new RegExp(["transition", "-all"].join("")) },
      { label: "clip-text-gradient", re: new RegExp(["bg-clip", "-text"].join("")) },
      { label: "raw-hex-color", re: new RegExp("#[0-9a-fA-F]{3,8}\\b") },
      { label: "raw-rgb-hsl", re: new RegExp(["\\b(?:rg", "ba?|hs", "la?)\\("].join("")) },
      { label: "web-storage", re: new RegExp(["\\b(?:local", "|session)Storage\\b"].join("")) },
      { label: "zero-cost-hype", re: new RegExp(["운영비 ", "0원"].join("")) },
    ];

    for (const fileName of files) {
      const content = fs.readFileSync(path.join(dir, fileName), "utf8");
      const lineCount = content.split("\n").length;
      const maxAllowed = fileName.includes(".test.") ? 650 : 680;
      expect(lineCount, `${fileName} line count (${lineCount}) <= ${maxAllowed}`).toBeLessThanOrEqual(
        maxAllowed,
      );
      for (const rule of forbiddenPatterns) {
        expect(rule.re.test(content), `${fileName} must not contain ${rule.label}`).toBe(false);
      }
    }
  });
});
