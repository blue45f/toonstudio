import { describe, expect, it, vi } from "vitest";

import {
  AI_FREE_EXHAUSTED_NOTICE_KO,
  ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW,
  ONPOD_L2_WALLET_OR_MONOPOLY_BLOCKED_NOTICE_KO,
  ONPOD_PRE_BUSINESS_ECONOMY_POLICY,
  assertOpenRouterRequestBodyPrivacy,
  routeAiWaterfallRequest,
  type AiWaterfallRoutingRequest,
  type OnpodL2UserWalletGuardInput,
} from "./byok-free-ai-waterfall";
import {
  BACKEND_API_SIX_LANES,
  COMMERCIAL_FREE_INFRA_CATALOG,
  HONEST_ARCHITECTURE_BOUNDARIES,
  ONPOD_CREDIT_BURST_ONLY_WORKLOADS,
  ONPOD_MONTHLY_RECURRING_SPEND_KRW,
  assertCommercialFreeInfraCompliance,
  auditCloudflareEdgeConfig,
  classifyBackendApiLane,
} from "./commercial-free-infra-catalog";
import {
  TURN_FREE_MONTHLY_GIB,
  TURN_HARD_CUTOFF_GIB,
  TURN_TICKET_TTL_SECONDS,
  computeServerWorstCaseTurnReservationGiB,
  createTurnQuotaReservationLedger,
  evaluateProviderQuotaGuard,
  evaluateTurnRelayGuard,
  evaluateZeroOverageLedger,
} from "./zero-overage-quota-guard";

describe("Part A-1: 상업용 무료 분산 인프라 카탈로그 · 6-레인 API(P1-9) · Cloudflare 감사(P2)", () => {
  it("카탈로그 전체가 allowlist 및 퇴역 공급자·Aiven MySQL EOL·AGPL 배제 규정을 통과한다", () => {
    const check = assertCommercialFreeInfraCompliance(
      COMMERCIAL_FREE_INFRA_CATALOG.map((entry) => entry.id),
    );
    expect(check.compliant).toBe(true);
    expect(check.violations).toEqual([]);

    expect(ONPOD_MONTHLY_RECURRING_SPEND_KRW).toBe(0);
    expect(ONPOD_CREDIT_BURST_ONLY_WORKLOADS).toHaveLength(3);
    expect(ONPOD_CREDIT_BURST_ONLY_WORKLOADS.map((item) => item.id)).toEqual([
      "blender-4k-cycles-batch",
      "private-style-lora-finetune",
      "ultra-res-depth-relight-batch",
    ]);

    const ids = new Set(COMMERCIAL_FREE_INFRA_CATALOG.map((entry) => entry.id));
    for (const expected of [
      "tidb-cloud-starter",
      "turso-read-replica",
      "cloudflare-d1-read-replica",
      "mongodb-atlas-m0",
      "aiven-free-pg",
      "upstash-redis-edge-rate",
      "cloudflare-r2-custom-domain",
      "backblaze-b2-archive",
      "tigris-object-storage",
      "storj-free-tier",
      "imagekit-forever-free",
      "koyeb-eco-free",
      "deno-deploy-free",
      "aws-lambda-always-free",
      "gcp-cloud-run-always-free",
      "azure-functions-always-free",
    ]) {
      expect(ids.has(expected), expected).toBe(true);
    }
  });

  it("P2: 퇴역 공급자·AGPL뿐 아니라 카탈로그 미등록 공급자 ID도 allowlist로 차단한다", () => {
    const result = assertCommercialFreeInfraCompliance([
      "vercel-edge",
      "toonstudio.onrender.com",
      "neon.tech",
      "ybsgfhofuvkhywbpytnl.supabase.co",
      "oraclecloud-arm",
      "aiven-mysql-free",
      "minio-agpl-3.0",
      "unapproved-paid-vendor",
    ]);
    expect(result.compliant).toBe(false);
    expect(result.violations.length).toBeGreaterThanOrEqual(8);
  });

  it("P1-9: 6-레인 API 라우터가 정상 경로를 분기하고 경로 순회·인코딩 우회·중복 슬래시는 core로 고정한다", () => {
    expect(BACKEND_API_SIX_LANES).toHaveLength(6);
    expect(classifyBackendApiLane("/api/ranking", "GET").lane).toBe("public-read");
    expect(classifyBackendApiLane("/data/api-read-model/home.json", "GET").lane).toBe("public-read");
    expect(classifyBackendApiLane("/api/titles/sample", "POST").lane).toBe("core");
    expect(classifyBackendApiLane("/assets/3d/room.glb", "GET").lane).toBe("large-asset");
    expect(classifyBackendApiLane("/api/studio-live/room-1", "GET").lane).toBe("realtime");
    expect(classifyBackendApiLane("/api/community/post/1", "GET").lane).toBe("social");
    expect(classifyBackendApiLane("/api/play/fortune", "GET").lane).toBe("playground");
    expect(classifyBackendApiLane("/api/payments/checkout", "POST").lane).toBe("core");

    // P1-9 적대적 경로 순회 / 인코딩 우회 -> public-read 캐시 오분류 차단
    expect(classifyBackendApiLane("/api/public/../account/me", "GET").lane).toBe("core");
    expect(classifyBackendApiLane("/api/titles/%2e%2e/account/me", "GET").lane).toBe("core");
    expect(classifyBackendApiLane("/api/public//secret", "GET").lane).toBe("core");
    expect(classifyBackendApiLane("/api/ranking\\..\\admin", "GET").lane).toBe("core");
    expect(HONEST_ARCHITECTURE_BOUNDARIES.length).toBeGreaterThanOrEqual(4);
  });

  it("P2: Cloudflare 감사기가 페이지·대형에셋 누수, 퇴역 CSP 및 비정상 turnHardCapGiB(NaN/0/-1)를 high로 진단한다", () => {
    for (const badCap of [null, Number.NaN, 0, -5, 900]) {
      const report = auditCloudflareEdgeConfig({
        runWorkerFirstPatterns: [
          "/api/*",
          "/ranking",
          "/title/*",
          "/assets/3d/*.glb",
          "/assets/studio/bundle-v2/*",
          "/vrm/*.vrm",
        ],
        staticWorkersDev: true,
        realtimeWorkersDev: true,
        cspConnectSrc: "connect-src 'self' https://ybsgfhofuvkhywbpytnl.supabase.co",
        r2ReadUsesCachesDefault: false,
        realtimeUsesSqliteDurableObjects: true,
        realtimeUsesWebSocketHibernation: true,
        turnHardCapGiB: badCap,
      });

      expect(report.humanPageLeakPatterns).toEqual(["/ranking", "/title/*"]);
      expect(report.largeAssetLeakPatterns).toEqual(["/assets/3d/*.glb", "/vrm/*.vrm"]);
      expect(report.retiredCspDomains).toContain("supabase.co");
      const turnFinding = report.findings.find(
        (item) => item.code === "TURN_HARD_CAP_UNCONFIGURED",
      );
      expect(turnFinding?.severity).toBe("high");
    }
  });
});

describe("Part A-2: 0원 초과과금 하드 차단 엔진 (P0-1 NaN/음수 · P1-5 TURN 원자적 예약 · P2 R2 필수 클래스)", () => {
  it("P0-1: TURN 및 프로바이더 가드는 NaN/Infinity/음수 입력을 모두 Fail-Closed 하드 차단한다", () => {
    for (const invalidVal of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      const turnBad = evaluateTurnRelayGuard({
        authenticated: true,
        stunDirectIceFailed: true,
        mediaProfile: "opus-voice",
        requestedBitrateKbps: 24,
        graphqlActualUsedGiB: invalidVal,
        doReservedGiB: 0,
        projectedSessionGiB: 0.1,
      });
      expect(turnBad.allowed).toBe(false);
      expect(turnBad.overageChargeKrw).toBe(0);

      const providerBad = evaluateProviderQuotaGuard({
        providerId: "cloudflare-r2-storage-gb",
        currentUsed: invalidVal,
        storageClass: "standard",
      });
      expect(providerBad.decision).toBe("hard-block");
      expect(providerBad.overageChargeKrw).toBe(0);
    }

    const nanBitrate = evaluateTurnRelayGuard({
      authenticated: true,
      stunDirectIceFailed: true,
      mediaProfile: "opus-voice",
      requestedBitrateKbps: Number.NaN,
      graphqlActualUsedGiB: 10,
      doReservedGiB: 0,
      projectedSessionGiB: 0.1,
    });
    expect(nanBitrate.allowed).toBe(false);
    expect(nanBitrate.reasonCode).toBe("TURN_BITRATE_EXCEEDED");
  });

  it("P1-5: TURN 5중 방어가 mediaProfile allowlist, crdt-delta 64kbps, 서버 최악 예약량, 원자적 원장+즉시 회수를 강제한다", () => {
    expect(TURN_FREE_MONTHLY_GIB).toBe(1000);
    expect(TURN_HARD_CUTOFF_GIB).toBe(850);

    // STUN 직결 성공 시 릴레이 0B
    const stunDirect = evaluateTurnRelayGuard({
      authenticated: false,
      stunDirectIceFailed: false,
      mediaProfile: "hd-screenshare",
      graphqlActualUsedGiB: 900,
      doReservedGiB: 0,
      projectedSessionGiB: 10,
    });
    expect(stunDirect.allowed).toBe(true);
    expect(stunDirect.reasonCode).toBe("STUN_DIRECT_P2P_USED");

    // 미등록/공격자 문자열 mediaProfile 차단 (allowlist)
    const unknownProfile = evaluateTurnRelayGuard({
      authenticated: true,
      stunDirectIceFailed: true,
      mediaProfile: "arbitrary-4k-stream" as unknown as "opus-voice",
      graphqlActualUsedGiB: 10,
      doReservedGiB: 0,
      projectedSessionGiB: 0,
    });
    expect(unknownProfile.allowed).toBe(false);
    expect(unknownProfile.statusCode).toBe(403);
    expect(unknownProfile.reasonCode).toBe("TURN_MEDIA_PROFILE_BLOCKED");

    // crdt-delta 64kbps 초과 차단
    const crdtOverBitrate = evaluateTurnRelayGuard({
      authenticated: true,
      stunDirectIceFailed: true,
      mediaProfile: "crdt-delta",
      requestedBitrateKbps: 256,
      graphqlActualUsedGiB: 10,
      doReservedGiB: 0,
      projectedSessionGiB: 0,
    });
    expect(crdtOverBitrate.allowed).toBe(false);
    expect(crdtOverBitrate.reasonCode).toBe("TURN_BITRATE_EXCEEDED");

    // 호출자가 projectedSessionGiB: 0을 보내도 서버 최악 예약량이 자동 가산됨
    const serverFloor = computeServerWorstCaseTurnReservationGiB("opus-voice", TURN_TICKET_TTL_SECONDS);
    expect(serverFloor).toBeGreaterThan(0);

    // 원자적 TURN 예약기: 동시 티켓 상한 + 850 GiB 도달 시 즉시 onRevokeCredentials 콜백 실행
    const nowMs = 1_796_000_000_000;
    const onRevokeCredentials = vi.fn();
    const ledger = createTurnQuotaReservationLedger({
      initialGraphqlActualUsedGiB: 849.99,
      maxConcurrentTickets: 1,
      onRevokeCredentials,
    });
    const r1 = ledger.reserveTicket(
      {
        authenticated: true,
        stunDirectIceFailed: true,
        mediaProfile: "opus-voice",
        requestedBitrateKbps: 24,
        projectedSessionGiB: 0,
      },
      "ticket-1",
      nowMs,
    );
    expect(r1.allowed).toBe(true);
    expect(r1.serverReservedGiB).toBeGreaterThan(0);

    // 동시 티켓 상한 초과 차단 확인
    const concurrentBlocked = ledger.reserveTicket(
      {
        authenticated: true,
        stunDirectIceFailed: true,
        mediaProfile: "opus-voice",
        requestedBitrateKbps: 24,
        projectedSessionGiB: 0,
      },
      "ticket-2",
      nowMs + 100,
    );
    expect(concurrentBlocked.allowed).toBe(false);
    expect(concurrentBlocked.reasonCode).toBe("TURN_CONCURRENT_TICKET_LIMIT_REACHED");

    // 티켓 해제 후 850 GiB 임계 돌파 -> 429 + 즉시 자격 폐기 트리거
    ledger.releaseTicket("ticket-1");
    const r2 = ledger.reserveTicket(
      {
        authenticated: true,
        stunDirectIceFailed: true,
        mediaProfile: "opus-voice",
        requestedBitrateKbps: 32,
        projectedSessionGiB: 0.02,
      },
      "ticket-3",
      nowMs + 200,
    );
    expect(r2.allowed).toBe(false);
    expect(r2.statusCode).toBe(429);
    expect(r2.triggerCredentialRevocation).toBe(true);
    expect(onRevokeCredentials).toHaveBeenCalledTimes(1);

    // 별도 원장에서 GraphQL 실측 동기화로 850 GiB 도달 시에도 즉시 회수 콜백 실행
    const onSyncRevoke = vi.fn();
    const syncLedger = createTurnQuotaReservationLedger({
      initialGraphqlActualUsedGiB: 800,
      onRevokeCredentials: onSyncRevoke,
    });
    const syncRes = syncLedger.syncGraphqlActualUsedGiB(851, nowMs + 300);
    expect(syncRes.revoked).toBe(true);
    expect(onSyncRevoke).toHaveBeenCalledTimes(1);
  });

  it("P2: R2 모든 지표(Storage/Class A/Class B)는 storageClass='standard' 누락·IA 지정 시 즉시 차단한다", () => {
    for (const r2Id of [
      "cloudflare-r2-storage-gb",
      "cloudflare-r2-class-a-monthly",
      "cloudflare-r2-class-b-monthly",
    ] as const) {
      expect(evaluateProviderQuotaGuard({ providerId: r2Id, currentUsed: 1 }).decision).toBe("hard-block");
      expect(
        evaluateProviderQuotaGuard({ providerId: r2Id, currentUsed: 1, storageClass: "infrequent-access" }).decision,
      ).toBe("hard-block");
      expect(
        evaluateProviderQuotaGuard({ providerId: r2Id, currentUsed: 1, storageClass: "standard" }).decision,
      ).toBe("allow");
    }

    expect(
      evaluateProviderQuotaGuard({ providerId: "cloudflare-r2-storage-gb", currentUsed: 8.6, storageClass: "standard" }).decision,
    ).toBe("degrade-warn");
    expect(
      evaluateProviderQuotaGuard({ providerId: "cloudflare-r2-storage-gb", currentUsed: 9.2, storageClass: "standard" }).decision,
    ).toBe("hard-block");

    const ledger = evaluateZeroOverageLedger([
      { providerId: "cloudflare-workers-daily", currentUsed: 95_000 },
      { providerId: "tidb-starter-ru-monthly", currentUsed: 220_000_000 },
      { providerId: "onpod-monthly-credit-krw", currentUsed: 145_000 },
    ]);
    expect(ledger.blockedCount).toBe(2);
    expect(ledger.warnedCount).toBe(1);
    expect(ledger.guaranteedOverageKrw).toBe(0);
  });
});

describe("Part A-3: BYOK 최우선 AI 워터폴 · P0-2/P1-6/P1-7 · 홈 P2P · 월 기본 크레딧/5% 독점 방지", () => {
  const NOW_MS = 1_796_000_000_000;
  const validCreatorWallet: OnpodL2UserWalletGuardInput = {
    authenticated: true,
    plan: "creator",
    userWalletCreditsAvailable: 500,
    requiredWalletCredits: 40,
    userDailyWalletCreditsUsed: 0,
    userDailyOnpodSpentKrw: 0,
    userMonthlyOnpodSpentKrw: 0,
  };

  const baseExhaustedRequest: AiWaterfallRoutingRequest = {
    task: "dialogue-polish",
    confidentiality: "unpublished-manuscript",
    jobId: "job-001",
    nowMs: NOW_MS,
    byokConfigured: false,
    onDeviceWebGpuReady: false,
    homeP2pDesktopGpuPaired: false,
    workersAiUsedNeurons: 9_600,
    groqFreeUtilizationPercent: 96,
    openRouterFreeUtilizationPercent: 96,
    openRouterDataCollectionDeny: true,
    geminiFreeUtilizationPercent: 10,
    accountCreditRemainingKrw: 0,
    onpodH100MonthlySpentKrw: 10_000,
    onpodCreditPoolRemainingKrw: 1_000_000,
    onpodH100EstimatedJobKrw: 4_965,
    onpodH100ApprovalToken: null,
  };

  it("사업자 등록 전 모드(MEMBERSHIP_ECONOMY_POLICY)와 월 기본 크레딧 정책이 코드 정본과 일치한다", () => {
    expect(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.creditDisplayNameKo).toBe("월 기본 크레딧");
    expect(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.paymentsEnabled).toBe(false);
    expect(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.creditPurchasesEnabled).toBe(false);
    expect(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.monthlyResetEnabled).toBe(true);
    expect(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.adminPaidSwitchSupported).toBe(true);
    expect(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.monthlyIncludedCreditsByPlan).toEqual({
      free: 500,
      creator: 2_000,
      pro: 5_000,
      team: 20_000,
    });
    expect(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.communityEarnCaps.postDailyGrantLimit).toBe(5);
    expect(ONPOD_PRE_BUSINESS_ECONOMY_POLICY.communityEarnCaps.commentDailyGrantLimit).toBe(10);
  });

  it("P1-7 & 홈 P2P: 로컬 WebGPU·홈 P2P·BYOK·무료 AI 모두 월 기본 크레딧 차감 0이며 preferOnDevice를 존중한다", () => {
    const preferLocal = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      preferOnDevice: true,
      onDeviceWebGpuReady: true,
      byokConfigured: true,
      byokProvider: "openai-api",
    });
    expect(preferLocal.selectedTier).toBe("l0-ondevice");
    expect(preferLocal.userWalletCreditDebit).toBe(0);

    // 홈 PC P2P 페어링 시 초고부하 버스트도 0 크레딧으로 집 GPU에 우선 오프로드
    const homeP2p = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      task: "blender-4k-cycles-batch",
      homeP2pDesktopGpuPaired: true,
    });
    expect(homeP2p.status).toBe("routed");
    expect(homeP2p.selectedTier).toBe("l0-home-p2p-gpu");
    expect(homeP2p.userWalletCreditDebit).toBe(0);
    expect(homeP2p.overageChargeKrw).toBe(0);

    // BYOK gemini-free-key는 privacyProtected: false로 정직 보고, 미등록 공급자는 거부
    const geminiFreeByok = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      byokConfigured: true,
      byokProvider: "gemini-free-key",
    });
    expect(geminiFreeByok.selectedTier).toBe("byok");
    expect(geminiFreeByok.privacyProtected).toBe(false);
    expect(geminiFreeByok.userWalletCreditDebit).toBe(0);

    const invalidByok = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      byokConfigured: true,
      byokProvider: "unknown-vendor" as unknown as "openai-api",
    });
    expect(invalidByok.status).toBe("hard-blocked");
  });

  it("P1-6: 작업별 최소 기밀도 강제(dialogue-polish가 public-only여도 Gemini Free 차단) 및 OpenRouter 본문 deny 검증", () => {
    const spoofed = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      task: "dialogue-polish",
      confidentiality: "public-only",
    });
    expect(spoofed.effectiveConfidentiality).toBe("unpublished-manuscript");
    expect(spoofed.status).toBe("hard-blocked");
    expect(spoofed.userNoticeKo).toBe(AI_FREE_EXHAUSTED_NOTICE_KO);

    const openRouterOk = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      task: "public-tag-summary",
      confidentiality: "public-only",
      openRouterFreeUtilizationPercent: 20,
      openRouterDataCollectionDeny: true,
    });
    expect(openRouterOk.selectedTier).toBe("l1a-openrouter-free");
    expect(assertOpenRouterRequestBodyPrivacy(openRouterOk.requestBodyFragment)).toBe(true);
    expect(assertOpenRouterRequestBodyPrivacy({ provider: { data_collection: "allow" } })).toBe(false);
  });

  it("P0-2 & FinOps: Onpod L2는 비로그인·월 기본 크레딧 부족·일일 상한·5% 독점(₩7,500)·비유한 비용·토큰 재사용을 모두 차단한다", () => {
    const validToken = { jobId: "burst-1", maxKrw: 5_000, expiresAtMs: NOW_MS + 60_000 };
    const burstBase: AiWaterfallRoutingRequest = {
      ...baseExhaustedRequest,
      task: "private-style-lora-finetune",
      jobId: "burst-1",
      onpodH100MonthlySpentKrw: 20_000,
      onpodCreditPoolRemainingKrw: 1_000_000,
      onpodH100EstimatedJobKrw: 4_965,
      onpodH100ApprovalToken: validToken,
      userWalletGuard: validCreatorWallet,
    };

    // 1) 정상 승인: 월 기본 크레딧 차감 + maxRuntimeSeconds 산출 + 사업자 등록 전 헤더 확인
    const ok = routeAiWaterfallRequest(burstBase);
    expect(ok.status).toBe("routed");
    expect(ok.selectedTier).toBe("l2-onpod-incheon-h100");
    expect(ok.userWalletCreditDebit).toBe(40);
    expect(ok.maxRuntimeSeconds).toBeGreaterThan(0);
    expect(ok.requestHeaders["x-toonstudio-payments-enabled"]).toBe("false");
    expect(ok.requestHeaders["x-toonstudio-credit-purchases-enabled"]).toBe("false");
    expect(ok.userNoticeKo).toContain("월 기본 크레딧");

    // 2) 비로그인 게스트 차단
    const guest = routeAiWaterfallRequest({
      ...burstBase,
      userWalletGuard: { ...validCreatorWallet, authenticated: false, plan: "guest" },
    });
    expect(guest.status).toBe("hard-blocked");
    expect(guest.userNoticeKo).toBe(ONPOD_L2_WALLET_OR_MONOPOLY_BLOCKED_NOTICE_KO);

    // 3) 월 기본 크레딧 잔여량 부족 차단
    const lowWallet = routeAiWaterfallRequest({
      ...burstBase,
      userWalletGuard: { ...validCreatorWallet, userWalletCreditsAvailable: 10, requiredWalletCredits: 40 },
    });
    expect(lowWallet.status).toBe("hard-blocked");
    expect(lowWallet.userNoticeKo).toContain("내 집 PC P2P 연결(0 크레딧)");

    // 4) 단일 유저 월 5% 독점 방지 상한(₩7,500) 초과 차단
    expect(ONPOD_L2_SINGLE_USER_MAX_MONTHLY_KRW).toBe(7_500);
    const monopoly = routeAiWaterfallRequest({
      ...burstBase,
      userWalletGuard: { ...validCreatorWallet, userMonthlyOnpodSpentKrw: 4_000 },
    });
    expect(monopoly.status).toBe("hard-blocked");
    expect(monopoly.skippedTiers.some((s) => s.reasonCode === "H100_ANTI_MONOPOLY_OR_PLAN_CAP_REACHED")).toBe(true);

    // 5) 플랜 일일 어뷰징 크레딧 상한 초과 차단 (free 일 150)
    const dailyAbuse = routeAiWaterfallRequest({
      ...burstBase,
      onpodH100EstimatedJobKrw: 1_000,
      userWalletGuard: {
        ...validCreatorWallet,
        plan: "free",
        userDailyWalletCreditsUsed: 140,
        requiredWalletCredits: 20,
      },
    });
    expect(dailyAbuse.status).toBe("hard-blocked");

    // 6) 비유한/누락 추정치, 토큰 만료, 토큰 재사용(replay), 풀 잔액 고갈 차단
    expect(routeAiWaterfallRequest({ ...burstBase, onpodH100EstimatedJobKrw: Number.NaN }).status).toBe("hard-blocked");
    expect(routeAiWaterfallRequest({ ...burstBase, onpodH100EstimatedJobKrw: undefined }).status).toBe("hard-blocked");
    expect(
      routeAiWaterfallRequest({
        ...burstBase,
        onpodH100ApprovalToken: { ...validToken, expiresAtMs: NOW_MS - 1 },
      }).status,
    ).toBe("hard-blocked");
    expect(
      routeAiWaterfallRequest({
        ...burstBase,
        consumedApprovalJobIds: new Set(["burst-1"]),
      }).status,
    ).toBe("hard-blocked");
    expect(routeAiWaterfallRequest({ ...burstBase, onpodCreditPoolRemainingKrw: 1_000 }).status).toBe("hard-blocked");
  });
});
