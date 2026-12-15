// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MAX_SLICE_CANVAS_HEIGHT_PX,
  MAX_VERTICAL_SLICE_COUNT,
  MIN_PROOF_SIGNING_KEY_BYTES,
  SHADER_VERSION_PATTERN,
  DeadlineBatchAndGpuRouterPanel,
  assertStrongSigningKey,
  assertValidEpisodeId,
  auditEpisodeRightsBom,
  canonicalSerializeJson,
  computeSafeVerticalSlices,
  computeSha256Hex,
  createInMemoryOpfsPipelineBackend,
  createOpfsPipelineCacheStore,
  createServerGpuBudgetLedger,
  dispatchHybridGpuJobWithLedger,
  executeDeadlineBatchRecipe,
  generateEphemeralSessionKeyHex,
  parseStrictIsoTimestampMs,
  routeHybridGpuComputeJob,
  signWatermarkedProofDigest,
  specializeWgslMicroShader,
  verifyWatermarkedProofDigest,
  type AssetLicenseStatus,
  type DeviceComputeProfile,
  type EpisodeLocaleTextTrack,
  type EpisodeUsedAsset,
  type OpfsPipelineStorageBackend,
} from "./index";

afterEach(() => {
  cleanup();
});

const STRONG_KEY = "a4f9c2e81b6d3057e9a1c3f5b7d90246";
const FIXED_ISO = "2026-12-01T10:30:00.000Z";

const SAFE_ASSETS: readonly EpisodeUsedAsset[] = [
  {
    assetId: "brush-ink-01",
    name: "잉크 펜",
    category: "brush",
    licenseStatus: "commercial-allowed",
    allowedRegions: ["GLOBAL"],
  },
];

const ALL_TRACKS: readonly EpisodeLocaleTextTrack[] = [
  { localeCode: "ko-KR", bubbleCount: 12, verifiedSafeMarginPx: 30, rtlMirroredApplied: false },
  { localeCode: "en-US", bubbleCount: 12, verifiedSafeMarginPx: 30, rtlMirroredApplied: false },
  { localeCode: "ja-JP", bubbleCount: 12, verifiedSafeMarginPx: 40, rtlMirroredApplied: false },
  { localeCode: "ar-SA", bubbleCount: 12, verifiedSafeMarginPx: 32, rtlMirroredApplied: true },
];

const STRAINED_DEVICE: DeviceComputeProfile = {
  webgpuAvailable: true,
  webgpuDeviceLost: false,
  vramTierGb: 4,
  thermalState: "serious",
  batteryPct: 25,
  isOnAcPower: false,
  prefersLowPower: true,
};

describe("Fable 5.2 P0 보안·컴파일 회귀 테스트", () => {
  it("P0-1: 체크포인트 HMAC 서명 누락·위조·Rights BOM 변경 시 fail-closed로 재개를 차단한다", () => {
    const baseReq = {
      episodeId: "EP-501",
      episodeTitle: "제501화",
      totalHeightPx: 3200,
      sourceWidthPx: 1600,
      targetIds: ["naver-webtoon", "kakao-page", "pd-watermarked-proof"] as const,
      usedAssets: SAFE_ASSETS,
      protectedBands: [],
      localeTracks: ALL_TRACKS,
      reviewerId: "pd-kim",
      proofSigningKey: STRONG_KEY,
      checkpointSigningKey: STRONG_KEY,
      executedAtIso: FIXED_ISO,
    };

    const controller = new AbortController();
    const partial = executeDeadlineBatchRecipe(baseReq, {
      signal: controller.signal,
      onBeforeTarget: (targetId) => {
        if (targetId === "kakao-page") controller.abort();
      },
    });
    expect(partial.checkpoint.checkpointSigned).toBe(true);
    expect(partial.checkpoint.checkpointMacHex).toHaveLength(64);

    // 1) 서명 키 없이 재개 시도 -> fail-closed 예외
    expect(() =>
      executeDeadlineBatchRecipe(
        { ...baseReq, proofSigningKey: undefined, checkpointSigningKey: undefined },
        { resumeFromCheckpoint: partial.checkpoint },
      ),
    ).toThrow(/fail-closed/);

    // 2) MAC 위조 시 -> fail-closed 예외
    expect(() =>
      executeDeadlineBatchRecipe(baseReq, {
        resumeFromCheckpoint: {
          ...partial.checkpoint,
          checkpointMacHex: "0".repeat(64),
        },
        checkpointSigningKey: STRONG_KEY,
      }),
    ).toThrow(/위조/);

    // 3) 체크포인트 이후 비상업 에셋이 추가되면 기존 완료 타깃을 재사용하지 않고 Rights BOM으로 차단
    const dirtyResumed = executeDeadlineBatchRecipe(
      {
        ...baseReq,
        usedAssets: [
          ...SAFE_ASSETS,
          {
            assetId: "personal-brush-99",
            name: "비상업 브러시",
            category: "brush",
            licenseStatus: "personal-only",
            allowedRegions: ["GLOBAL"],
          },
        ],
      },
      {
        resumeFromCheckpoint: partial.checkpoint,
        checkpointSigningKey: STRONG_KEY,
      },
    );
    expect(dirtyResumed.targets.find((t) => t.targetId === "naver-webtoon")?.status).toBe("blocked");
    expect(dirtyResumed.targets.find((t) => t.targetId === "naver-webtoon")?.resumedFromCheckpoint).toBe(false);
  });

  it("P0-2 & P1-14: WGSL 서브그룹은 균일 제어 흐름 + subgroupAdd를 쓰고 linear-f16은 rgba16float를 방출한다", () => {
    const shader = specializeWgslMicroShader({
      shaderVersion: "2026.12.2",
      adapterFingerprint: "apple-m4-webgpu",
      brushType: "npr-contour",
      hasNormalChannel: true,
      hasDepthChannel: true,
      colorSpace: "linear-f16",
      tileSize: 32,
      supportsSubgroups: true,
      supportsShaderF16: true,
    });

    expect(shader.wgslSource).not.toContain("subgroupBallotBitCount");
    expect(shader.wgslSource).not.toMatch(/if\s*\([^)]*gid\.x\s*>=\s*tile_dim[^)]*\)\s*\{\s*return;\s*\}/);
    expect(shader.wgslSource).toContain("enable subgroups;");
    expect(shader.wgslSource).toContain("subgroupAdd(active_lane)");
    expect(shader.wgslSource).toContain("subgroupAdd(active_coverage)");
    expect(shader.wgslSource).toContain("if (in_bounds)");
    expect(shader.wgslSource).toContain("texture_storage_2d<rgba16float, write>");
    expect(shader.activeBindings).toContain("params");
    expect(shader.activeBindings).not.toContain("uniforms");
  });

  it("P0-3: 교정본 워터마크는 예측 가능 키·짧은 키·묵시 검수자 ID를 fail-closed 거부한다", () => {
    expect(MIN_PROOF_SIGNING_KEY_BYTES).toBe(16);
    expect(generateEphemeralSessionKeyHex(32)).toHaveLength(64);
    expect(() => assertStrongSigningKey("short-key", "EP-01")).toThrow(RangeError);
    expect(() => assertStrongSigningKey("proof-session-key:EP-01", "EP-01")).toThrow(RangeError);

    const missingKeyResult = executeDeadlineBatchRecipe({
      episodeId: "EP-503",
      episodeTitle: "제503화",
      totalHeightPx: 2400,
      sourceWidthPx: 1600,
      targetIds: ["naver-webtoon", "pd-watermarked-proof"],
      usedAssets: SAFE_ASSETS,
      protectedBands: [],
      localeTracks: ALL_TRACKS,
      executedAtIso: FIXED_ISO,
    });
    expect(missingKeyResult.status).toBe("partial-failure");
    expect(missingKeyResult.targets.find((t) => t.targetId === "naver-webtoon")?.status).toBe("completed");
    const proofTarget = missingKeyResult.targets.find((t) => t.targetId === "pd-watermarked-proof");
    expect(proofTarget?.status).toBe("failed");
    expect(proofTarget?.stages.some((s) => s.stage === "watermark-proof-sign" && s.status === "failed")).toBe(true);
  });
});

describe("Fable 5.2 P1 무결성·경계·동시성 회귀 테스트", () => {
  it("P1-4/P1-5/P1-6: 화이트리스트 라이선스·ISO 검증·워터마크 전체 대조·episodeId 경로 탈출 차단", () => {
    // P1-4: 미지/오타/undefined 라이선스는 license-unknown으로 fail-closed 차단
    const typoAsset: EpisodeUsedAsset = {
      assetId: "typo-01",
      name: "오타 에셋",
      category: "font",
      licenseStatus: "commercial-ok" as unknown as AssetLicenseStatus,
      allowedRegions: ["GLOBAL"],
    };
    const audit = auditEpisodeRightsBom([typoAsset], ["naver-webtoon"], { evaluatedAtIso: FIXED_ISO });
    expect(audit.commercialCleared).toBe(false);
    expect(audit.blockedByTarget["naver-webtoon"][0]?.reasonCode).toBe("license-unknown");
    expect(() => parseStrictIsoTimestampMs("not-a-timestamp", "evaluatedAtIso")).toThrow(RangeError);
    expect(() => auditEpisodeRightsBom(SAFE_ASSETS, ["naver-webtoon"], { evaluatedAtIso: "bad-date" })).toThrow(
      RangeError,
    );

    // P1-5: 가시 문구·비가시 페이로드·금지 플래그 변조 시 verifyWatermarkedProofDigest false
    const seal = signWatermarkedProofDigest({
      episodeId: "EP-505",
      reviewerId: "pd-park",
      issuedAtIso: FIXED_ISO,
      contentDigestHex: computeSha256Hex("payload-v1"),
      warningFlags: ["RIGHTS-WARNING:2-UNRESOLVED", "UNRESOLVED-ASSET:a1", "UNRESOLVED-ASSET:a2"],
      signingKey: STRONG_KEY,
    });
    // P2: 경고 카운트는 UNRESOLVED-ASSET 항목 수(2건)만 표시
    expect(seal.visibleWatermarkText).toContain("[권리주의:2건]");
    expect(verifyWatermarkedProofDigest(seal, STRONG_KEY)).toBe(true);
    expect(verifyWatermarkedProofDigest({ ...seal, visibleWatermarkText: "FORGED" }, STRONG_KEY)).toBe(false);
    expect(verifyWatermarkedProofDigest({ ...seal, invisibleWatermarkPayload: "{}" }, STRONG_KEY)).toBe(false);
    expect(
      verifyWatermarkedProofDigest(
        { ...seal, commercialDeliveryProhibited: false as unknown as true },
        STRONG_KEY,
      ),
    ).toBe(false);

    // P1-6: 경로 탈출 episodeId 거부
    expect(assertValidEpisodeId("EP_2026-01")).toBe("EP_2026-01");
    expect(() => assertValidEpisodeId("../proof-internal/leak")).toThrow(RangeError);
    expect(() => assertValidEpisodeId("ep/01")).toThrow(RangeError);
  });

  it("P1-7/P1-8/P1-9/P1-10 + P2: 용량 상한 fail-closed, 슬라이서 경계·인접 대역·타깃 예외 격리", () => {
    // P1-8: 비유한 입력·초대형 높이 거부
    expect(MAX_SLICE_CANVAS_HEIGHT_PX).toBe(500_000);
    expect(MAX_VERTICAL_SLICE_COUNT).toBe(2_000);
    expect(() =>
      computeSafeVerticalSlices({ totalHeightPx: Number.NaN, maxSliceHeightPx: 1280, protectedBands: [] }),
    ).toThrow(RangeError);
    expect(() =>
      computeSafeVerticalSlices({ totalHeightPx: 600_000, maxSliceHeightPx: 1280, protectedBands: [] }),
    ).toThrow(RangeError);

    // P1-9: 가중치 다른 대역(얼굴 vs 키패널) 중 저가중치·최대 y 선택
    const weightedPlan = computeSafeVerticalSlices({
      totalHeightPx: 2600,
      maxSliceHeightPx: 1280,
      minSliceHeightPx: 300,
      protectedBands: [
        { id: "key-panel-low", kind: "key-panel", topPx: 200, bottomPx: 900 },
        { id: "face-high", kind: "character-face", topPx: 900, bottomPx: 1500 },
      ],
    });
    // P2: 인접 경계 y=900(A.bottom == B.top)은 침범 0이므로 오경고 없이 avoided 처리!
    expect(weightedPlan.warnings).toHaveLength(0);
    expect(weightedPlan.avoidedCutCount).toBe(1);
    expect(weightedPlan.slices[0]?.endYPx).toBe(900);

    // P1-7: 20MB 회차 용량 초과(초장편 네이버 원고)는 quality 0.72 통과 대신 smart-slice-pack 실패
    const hugeEpisode = executeDeadlineBatchRecipe({
      episodeId: "EP-HUGE-01",
      episodeTitle: "초장편",
      totalHeightPx: 190_000,
      sourceWidthPx: 690,
      targetIds: ["naver-webtoon"],
      usedAssets: SAFE_ASSETS,
      protectedBands: [],
      localeTracks: ALL_TRACKS,
      executedAtIso: FIXED_ISO,
    });
    expect(hugeEpisode.targets[0]?.status).toBe("failed");
    expect(hugeEpisode.targets[0]?.stages.some((s) => s.stage === "smart-slice-pack" && s.status === "failed")).toBe(
      true,
    );

    // P1-10: onBeforeTarget 예외 발생 시 해당 타깃만 격리 실패하고 나머지 타깃과 체크포인트 보존
    const isolated = executeDeadlineBatchRecipe(
      {
        episodeId: "EP-ISO-01",
        episodeTitle: "격리 검증",
        totalHeightPx: 3000,
        sourceWidthPx: 1600,
        targetIds: ["naver-webtoon", "global-webtoon-ar", "kakao-page"],
        usedAssets: SAFE_ASSETS,
        protectedBands: [],
        localeTracks: ALL_TRACKS,
        checkpointSigningKey: STRONG_KEY,
        executedAtIso: FIXED_ISO,
      },
      {
        onBeforeTarget: (targetId) => {
          if (targetId === "global-webtoon-ar") throw new Error("AR 렌더러 일시 오류");
        },
      },
    );
    expect(isolated.status).toBe("partial-failure");
    expect(isolated.targets.find((t) => t.targetId === "naver-webtoon")?.status).toBe("completed");
    expect(isolated.targets.find((t) => t.targetId === "global-webtoon-ar")?.status).toBe("failed");
    expect(isolated.targets.find((t) => t.targetId === "kakao-page")?.status).toBe("completed");
  });

  it("P1-11 & P2: OPFS 동시 hydration 단일화, 쓰기 실패 롤백, 파일명 불일치·주석 인젝션 차단", async () => {
    expect(SHADER_VERSION_PATTERN.test("2026.12.1")).toBe(true);
    expect(() =>
      specializeWgslMicroShader({
        shaderVersion: "1.0\n// injected",
        adapterFingerprint: "gpu-a",
        brushType: "ink-pen",
        hasNormalChannel: false,
        hasDepthChannel: false,
        colorSpace: "srgb",
        tileSize: 16,
        supportsSubgroups: false,
        supportsShaderF16: false,
      }),
    ).toThrow(RangeError);

    expect(() =>
      createOpfsPipelineCacheStore({
        shaderVersion: "2026.12.1",
        adapterFingerprint: "gpu-a",
        maxEntries: Number.NaN,
      }),
    ).toThrow(RangeError);

    const inner = createInMemoryOpfsPipelineBackend();
    await inner.writeEntry("spoofed-file-name.json", JSON.stringify({ pipelineCacheKey: "k1" }));
    let listCalls = 0;
    let failWrites = false;
    const instrumented: OpfsPipelineStorageBackend = {
      readEntry: (name) => inner.readEntry(name),
      writeEntry: async (name, payload) => {
        if (failWrites) throw new Error("OPFS quota exceeded");
        await inner.writeEntry(name, payload);
      },
      deleteEntry: (name) => inner.deleteEntry(name),
      listEntryNames: async () => {
        listCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return inner.listEntryNames();
      },
    };

    const store = createOpfsPipelineCacheStore({
      shaderVersion: "2026.12.1",
      adapterFingerprint: "gpu-a",
      backend: instrumented,
    });
    const shader = specializeWgslMicroShader({
      shaderVersion: "2026.12.1",
      adapterFingerprint: "gpu-a",
      brushType: "ink-pen",
      hasNormalChannel: false,
      hasDepthChannel: false,
      colorSpace: "srgb",
      tileSize: 16,
      supportsSubgroups: false,
      supportsShaderF16: false,
    });

    // 동시 호출해도 hydration은 정확히 1회만 수행되고 위조 파일명은 삭제
    await Promise.all([store.get(shader.pipelineCacheKey), store.set(shader), store.get(shader.pipelineCacheKey)]);
    expect(listCalls).toBe(1);
    expect(store.getStats().invalidations).toBeGreaterThanOrEqual(1);
    expect(store.getStats().entryCount).toBe(1);

    // 백엔드 쓰기 실패 시 메모리 유령 엔트리 미등록
    failWrites = true;
    const shader2 = specializeWgslMicroShader({
      shaderVersion: "2026.12.1",
      adapterFingerprint: "gpu-a",
      brushType: "watercolor-wet",
      hasNormalChannel: false,
      hasDepthChannel: false,
      colorSpace: "srgb",
      tileSize: 16,
      supportsSubgroups: false,
      supportsShaderF16: false,
    });
    await expect(store.set(shader2)).rejects.toThrow("OPFS quota exceeded");
    expect(store.getStats().entryCount).toBe(1);
  });

  it("P1-12/P1-13/P1-15 & P2: 원장 리플레이 차단·초기 reservedKrw 거부·소프트캡·배치 원장 연동·정규 JSON 단사성", () => {
    // P1-12: 미매칭 초기 reservedKrw > 0 거부
    expect(() =>
      createServerGpuBudgetLedger({
        monthlyBudgetKrw: 10_000,
        spentKrw: 0,
        reservedKrw: 1_500,
        hardCapEnforced: true,
        perJobMaxKrw: 3_000,
      }),
    ).toThrow(RangeError);

    const ledger = createServerGpuBudgetLedger({
      monthlyBudgetKrw: 4_000,
      spentKrw: 3_000,
      hardCapEnforced: false,
      perJobMaxKrw: 3_000,
    });

    // P2: 소프트캡 모드에서는 별도 초과 승인 없이 차단, 초과 승인 시 경고 플래그와 함께 허용
    const needSoftApproval = routeHybridGpuComputeJob(
      {
        jobId: "soft-1",
        workload: "heavy-4k-upscale-batch",
        complexityUnits: 4,
        userExplicitlyApprovedServerGpu: true,
        allowSoftCapOverrun: false,
      },
      STRAINED_DEVICE,
      ledger.getSnapshot(),
    );
    expect(needSoftApproval.route).toBe("queued-offpeak-or-local-downgrade");
    expect(needSoftApproval.blockReasonCode).toBe("soft-cap-overrun-approval-required");

    const softAllowed = dispatchHybridGpuJobWithLedger(
      {
        jobId: "soft-1",
        workload: "heavy-4k-upscale-batch",
        complexityUnits: 4,
        userExplicitlyApprovedServerGpu: true,
        allowSoftCapOverrun: true,
      },
      STRAINED_DEVICE,
      ledger,
    );
    expect(softAllowed.decision.route).toBe("server-gpu-capped");
    expect(softAllowed.decision.softCapOverrunWarning).toBe(true);
    expect(ledger.commit("soft-1", 1_800).ok).toBe(true);

    // P1-12 & P2: 이미 확정된 jobId 리플레이 이중 차감 차단 + duplicate-job-id 사유 코드 분리
    const replay = dispatchHybridGpuJobWithLedger(
      {
        jobId: "soft-1",
        workload: "heavy-4k-upscale-batch",
        complexityUnits: 4,
        userExplicitlyApprovedServerGpu: true,
        allowSoftCapOverrun: true,
      },
      STRAINED_DEVICE,
      ledger,
    );
    expect(replay.decision.route).toBe("queued-offpeak-or-local-downgrade");
    expect(replay.decision.blockReasonCode).toBe("duplicate-job-id");

    // P1-13: 배치 실행기 서버 비용 정수 검증 및 budgetLedger reserve/commit/release 연동
    expect(() =>
      executeDeadlineBatchRecipe({
        episodeId: "EP-513",
        episodeTitle: "비용 검증",
        totalHeightPx: 2000,
        sourceWidthPx: 1600,
        targetIds: ["naver-webtoon"],
        usedAssets: SAFE_ASSETS,
        protectedBands: [],
        localeTracks: ALL_TRACKS,
        serverAssistedUpscaleCostKrw: -50,
        executedAtIso: FIXED_ISO,
      }),
    ).toThrow(RangeError);

    const batchLedger = createServerGpuBudgetLedger({
      monthlyBudgetKrw: 5_000,
      spentKrw: 0,
      hardCapEnforced: true,
      perJobMaxKrw: 3_000,
    });
    const batchPaid = executeDeadlineBatchRecipe(
      {
        episodeId: "EP-513",
        episodeTitle: "비용 연동",
        totalHeightPx: 2000,
        sourceWidthPx: 1600,
        targetIds: ["naver-webtoon"],
        usedAssets: SAFE_ASSETS,
        protectedBands: [],
        localeTracks: ALL_TRACKS,
        serverAssistedUpscaleCostKrw: 1_500,
        executedAtIso: FIXED_ISO,
      },
      { budgetLedger: batchLedger, budgetJobId: "batch-job-513" },
    );
    expect(batchPaid.serverBudgetLedgerState).toBe("committed");
    expect(batchLedger.getSnapshot().spentKrw).toBe(1_500);

    // P1-15: canonicalSerializeJson 순환 참조·NaN·undefined·비순수 객체 거부 및 -0 정규화
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalSerializeJson(cyclic)).toThrow(TypeError);
    expect(() => canonicalSerializeJson({ bad: Number.NaN })).toThrow(RangeError);
    expect(() => canonicalSerializeJson({ bad: undefined })).toThrow(TypeError);
    expect(() => canonicalSerializeJson(new Date())).toThrow(TypeError);
    expect(() => canonicalSerializeJson(new Map())).toThrow(TypeError);
    expect(canonicalSerializeJson({ z: -0 })).toBe('{"z":0}');
  });
});

describe("Fable 5.2 P2 UI 접근성·시각 정직성·예외 방어 회귀 테스트", () => {
  it("pd-review-only 경고 구분, 빈 BOM 경고, role=meter/status, 실행 카운터 및 비정상 상태 아이콘을 정확히 렌더링한다", () => {
    const onExecuted = vi.fn();
    render(
      <DeadlineBatchAndGpuRouterPanel
        usedAssets={[
          {
            assetId: "personal-only-01",
            name: "비상업 브러시",
            category: "brush",
            licenseStatus: "personal-only",
            allowedRegions: ["GLOBAL"],
          },
        ]}
        onBatchExecuted={onExecuted}
      />,
    );

    // P0-3: 외부 키 미주입 시 로컬 CSPRNG 세션 키 안내 표시
    expect(screen.getByTestId("ephemeral-key-notice").textContent).toContain("CSPRNG");

    // P2: role="meter" + aria-valuetext 및 role="status" 확인
    const meter = screen.getByRole("meter", { name: "월간 서버 GPU 예산 사용률" });
    expect(meter.getAttribute("aria-valuetext")).toContain("6,450원");
    expect(screen.getByTestId("rights-bom-status-badge").getAttribute("role")).toBe("status");

    // 상업 차단 상태에서 실행 -> 초록 체크가 아닌 경고 아이콘 + 실행 #1 표시
    fireEvent.click(screen.getByTestId("run-deadline-batch-btn"));
    expect(screen.getByTestId("batch-status-icon-warning")).toBeTruthy();
    expect(screen.getByTestId("batch-execution-live-region").textContent).toContain("실행 #1");
    fireEvent.click(screen.getByTestId("run-deadline-batch-btn"));
    expect(screen.getByTestId("batch-execution-live-region").textContent).toContain("실행 #2");

    // pd-review-only 전환 시 "상업 납품 통과"가 아닌 "내부 교정 전용 · 경고 1건" 표시
    fireEvent.click(screen.getByTestId("preset-btn-pd-review-only"));
    expect(screen.getByTestId("rights-bom-status-badge").textContent).toContain("내부 교정 전용 · 경고 1건");
    expect(screen.getByTestId("rights-bom-status-badge").textContent).not.toContain("상업 납품 통과");

    // 하드캡 토글 해제 시 소프트캡 초과 승인 토글이 전문가 드로어에 노출됨
    fireEvent.click(screen.getByTestId("hard-cap-toggle"));
    expect(screen.getByTestId("sim-soft-cap-overrun-toggle")).toBeTruthy();

    // 빈 BOM 인벤토리 경고 확인
    cleanup();
    render(<DeadlineBatchAndGpuRouterPanel usedAssets={[]} proofSigningKey={STRONG_KEY} />);
    expect(screen.getByTestId("empty-bom-warning").textContent).toContain("0건");
    expect(screen.queryByTestId("ephemeral-key-notice")).toBeNull();
  });
});
