import { describe, expect, it } from "vitest";

import {
  AI_FREE_EXHAUSTED_NOTICE_KO,
  routeAiWaterfallRequest,
  type AiWaterfallRoutingRequest,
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
  EDGE_VERIFY_JSON_MAX_BYTES,
  RYW_STICKY_HEADER,
  chunkBytesFastCdc,
  createDetachedC2paEdgeProof,
  issueRywStickyToken,
  planFastCdcDeltaUpload,
  routeReadWithRywGuarantee,
  verifyDetachedC2paEdgeProof,
} from "./fastcdc-delta-and-c2pa-edge-proof";
import {
  TURN_FREE_MONTHLY_GIB,
  TURN_HARD_CUTOFF_GIB,
  TURN_TICKET_TTL_SECONDS,
  evaluateProviderQuotaGuard,
  evaluateTurnRelayGuard,
  evaluateZeroOverageLedger,
} from "./zero-overage-quota-guard";

function makeDeterministicPayload(sizeBytes: number, seedOffset = 0): Uint8Array {
  const bytes = new Uint8Array(sizeBytes);
  let state = (0x1234_5678 + seedOffset) >>> 0;
  for (let i = 0; i < sizeBytes; i += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    bytes[i] = (state >>> 24) & 0xff;
  }
  return bytes;
}

describe("Part A-1: 상업용 무료 분산 인프라 카탈로그 · 6-레인 API · Cloudflare 감사", () => {
  it("카탈로그 전체가 퇴역 공급자·Aiven Free MySQL·AGPL 제한 라이선스 배제 규정을 통과한다", () => {
    const idsAndNames = COMMERCIAL_FREE_INFRA_CATALOG.flatMap((entry) => [
      entry.id,
      entry.name,
      entry.licenseOrTerms,
    ]);
    const check = assertCommercialFreeInfraCompliance(idsAndNames);
    expect(check.compliant).toBe(true);
    expect(check.violations).toEqual([]);

    // Onpod 월 정기비 0원 및 100만원 크레딧 3대 초고부하 전용 버스트 정책 확인
    expect(ONPOD_MONTHLY_RECURRING_SPEND_KRW).toBe(0);
    expect(ONPOD_CREDIT_BURST_ONLY_WORKLOADS).toHaveLength(3);
    expect(ONPOD_CREDIT_BURST_ONLY_WORKLOADS.map((item) => item.id)).toEqual([
      "blender-4k-cycles-batch",
      "private-style-lora-finetune",
      "ultra-res-depth-relight-batch",
    ]);

    // 확장 DB·스토리지·컴퓨트 링 핵심 공급자 포함 확인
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

  it("퇴역 공급자(vercel/render/neon/supabase/oracle), Aiven Free MySQL EOL, AGPL MinIO를 코드 레벨에서 차단한다", () => {
    const result = assertCommercialFreeInfraCompliance([
      "vercel-edge",
      "toonstudio.onrender.com",
      "neon.tech",
      "ybsgfhofuvkhywbpytnl.supabase.co",
      "oraclecloud-arm",
      "aiven-mysql-free",
      "minio-agpl-3.0",
    ]);
    expect(result.compliant).toBe(false);
    expect(result.violations.length).toBeGreaterThanOrEqual(7);
  });

  it("백엔드 API 6-레인 라우터가 요청 경로와 메서드에 따라 정확히 분기한다", () => {
    expect(BACKEND_API_SIX_LANES).toHaveLength(6);
    expect(classifyBackendApiLane("/api/ranking", "GET").lane).toBe("public-read");
    expect(classifyBackendApiLane("/data/api-read-model/home.json", "GET").lane).toBe("public-read");
    expect(classifyBackendApiLane("/api/titles/sample", "POST").lane).toBe("core");
    expect(classifyBackendApiLane("/assets/3d/room.glb", "GET").lane).toBe("large-asset");
    expect(classifyBackendApiLane("/api/studio-live/room-1", "GET").lane).toBe("realtime");
    expect(classifyBackendApiLane("/api/community/post/1", "GET").lane).toBe("social");
    expect(classifyBackendApiLane("/api/play/fortune", "GET").lane).toBe("playground");
    expect(classifyBackendApiLane("/api/payments/checkout", "POST").lane).toBe("core");
    expect(HONEST_ARCHITECTURE_BOUNDARIES.length).toBeGreaterThanOrEqual(4);
  });

  it("Cloudflare 설정 감사기가 페이지·대형에셋 run_worker_first 누수와 퇴역 CSP를 정확히 진단한다", () => {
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
      turnHardCapGiB: null,
    });

    expect(report.humanPageLeakPatterns).toEqual(["/ranking", "/title/*"]);
    expect(report.largeAssetLeakPatterns).toEqual(["/assets/3d/*.glb", "/vrm/*.vrm"]);
    expect(report.retiredCspDomains).toContain("supabase.co");
    expect(report.doHibernationVerified).toBe(true);
    expect(report.findings.map((finding) => finding.code)).toContain(
      "HUMAN_PAGE_ROUTES_IN_RUN_WORKER_FIRST",
    );
    expect(report.findings.map((finding) => finding.code)).toContain(
      "LARGE_ASSETS_IN_RUN_WORKER_FIRST_WITHOUT_CUSTOM_DOMAIN",
    );
  });
});

describe("Part A-2: 0원 초과과금 하드 차단 엔진 (TURN 850 GiB 5중 방어 & 멀티 프로바이더 원장)", () => {
  it("TURN 5중 방어가 STUN 우선 -> 인증 300s -> Opus 32kbps/CRDT 전용 -> 850 GiB Fail-Closed를 강제한다", () => {
    expect(TURN_FREE_MONTHLY_GIB).toBe(1000);
    expect(TURN_HARD_CUTOFF_GIB).toBe(850);

    // 1) STUN 직결 성공 시 릴레이 0바이트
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
    expect(stunDirect.overageChargeKrw).toBe(0);

    // 2) 미인증 요청은 401 차단
    const unauth = evaluateTurnRelayGuard({
      authenticated: false,
      stunDirectIceFailed: true,
      mediaProfile: "opus-voice",
      graphqlActualUsedGiB: 10,
      doReservedGiB: 1,
      projectedSessionGiB: 0.5,
    });
    expect(unauth.allowed).toBe(false);
    expect(unauth.statusCode).toBe(401);

    // 3) HD 화면공유는 TURN 차단 (STUN P2P 전용)
    const hdBlocked = evaluateTurnRelayGuard({
      authenticated: true,
      stunDirectIceFailed: true,
      mediaProfile: "hd-screenshare",
      graphqlActualUsedGiB: 10,
      doReservedGiB: 1,
      projectedSessionGiB: 0.5,
    });
    expect(hdBlocked.allowed).toBe(false);
    expect(hdBlocked.statusCode).toBe(403);
    expect(hdBlocked.reasonCode).toBe("TURN_MEDIA_PROFILE_BLOCKED");

    // 4) Opus 32kbps 초과는 차단
    const highBitrate = evaluateTurnRelayGuard({
      authenticated: true,
      stunDirectIceFailed: true,
      mediaProfile: "opus-voice",
      requestedBitrateKbps: 64,
      graphqlActualUsedGiB: 10,
      doReservedGiB: 1,
      projectedSessionGiB: 0.5,
    });
    expect(highBitrate.allowed).toBe(false);
    expect(highBitrate.reasonCode).toBe("TURN_BITRATE_EXCEEDED");

    // 5) 안전 범위 내 인증 Opus 24kbps -> 300s 단기 티켓 발급
    const issued = evaluateTurnRelayGuard({
      authenticated: true,
      stunDirectIceFailed: true,
      mediaProfile: "opus-voice",
      requestedBitrateKbps: 24,
      graphqlActualUsedGiB: 500,
      doReservedGiB: 10,
      projectedSessionGiB: 1,
    });
    expect(issued.allowed).toBe(true);
    expect(issued.ticketTtlSeconds).toBe(TURN_TICKET_TTL_SECONDS);
    expect(issued.alertLevelPercent).toBe(50);

    // 6) DO 예약 + GraphQL 합산 850 GiB 도달 시 즉시 429 Fail-Closed + 자격 회수 신호
    const exhausted = evaluateTurnRelayGuard({
      authenticated: true,
      stunDirectIceFailed: true,
      mediaProfile: "crdt-delta",
      graphqlActualUsedGiB: 830,
      doReservedGiB: 19.5,
      projectedSessionGiB: 0.6,
    });
    expect(exhausted.allowed).toBe(false);
    expect(exhausted.statusCode).toBe(429);
    expect(exhausted.reasonCode).toBe("TURN_FREE_QUOTA_EXHAUSTED");
    expect(exhausted.triggerCredentialRevocation).toBe(true);
    expect(exhausted.fallbackTransport).toBe("stun-p2p-and-do-hibernation-crdt");
    expect(exhausted.overageChargeKrw).toBe(0);
  });

  it("R2 8.5GB 경고 / 9.2GB 하드 차단, Infrequent Access 차단, 카드 연동 85% / 하드캡 95% 원장을 강제한다", () => {
    expect(
      evaluateProviderQuotaGuard({
        providerId: "cloudflare-r2-storage-gb",
        currentUsed: 8.6,
      }).decision,
    ).toBe("degrade-warn");

    expect(
      evaluateProviderQuotaGuard({
        providerId: "cloudflare-r2-storage-gb",
        currentUsed: 9.2,
      }).decision,
    ).toBe("hard-block");

    expect(
      evaluateProviderQuotaGuard({
        providerId: "cloudflare-r2-storage-gb",
        currentUsed: 1.0,
        storageClass: "infrequent-access",
      }).decision,
    ).toBe("hard-block");

    // 카드 연동형 AWS Lambda Always Free는 85%(850k)에서 하드 차단
    const awsGuard = evaluateProviderQuotaGuard({
      providerId: "aws-lambda-requests-monthly",
      currentUsed: 850_000,
    });
    expect(awsGuard.billingSafetyTier).toBe("card-guarded-free");
    expect(awsGuard.decision).toBe("hard-block");
    expect(awsGuard.overageChargeKrw).toBe(0);

    // 멀티 프로바이더 통합 원장 합산 검증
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

describe("Part A-3: BYOK 최우선 무료 AI 워터폴 & 미공개 원고 보호 & 95% 차단", () => {
  const baseExhaustedRequest: AiWaterfallRoutingRequest = {
    task: "dialogue-polish",
    confidentiality: "unpublished-manuscript",
    byokConfigured: false,
    onDeviceWebGpuReady: false,
    workersAiUsedNeurons: 9_600,
    groqFreeUtilizationPercent: 96,
    openRouterFreeUtilizationPercent: 96,
    openRouterDataCollectionDeny: true,
    geminiFreeUtilizationPercent: 10,
    accountCreditRemainingKrw: 0,
    onpodH100MonthlySpentKrw: 10_000,
    onpodH100OneTimeApproved: false,
  };

  it("BYOK가 최우선(Priority 0)이며 플랫폼 쿼터를 0 차감한다", () => {
    const decision = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      byokConfigured: true,
      byokProviderLabel: "OpenAI 개인 키",
    });
    expect(decision.status).toBe("routed");
    expect(decision.selectedTier).toBe("byok");
    expect(decision.platformQuotaDebit).toBe(0);
    expect(decision.overageChargeKrw).toBe(0);
  });

  it("미공개 원고는 Gemini Free Tier로 절대 라우팅하지 않고 95% 소진 시 한국어 안내와 함께 하드 차단한다", () => {
    const decision = routeAiWaterfallRequest(baseExhaustedRequest);
    expect(decision.status).toBe("hard-blocked");
    expect(decision.selectedTier).toBeNull();
    expect(decision.overageChargeKrw).toBe(0);
    expect(decision.userNoticeKo).toBe(AI_FREE_EXHAUSTED_NOTICE_KO);
    expect(
      decision.skippedTiers.some(
        (item) => item.reasonCode === "UNPUBLISHED_MANUSCRIPT_BLOCKED_ON_GEMINI_FREE",
      ),
    ).toBe(true);
  });

  it("공개·비민감 작업(public-only)은 L1-A 소진 시 Gemini Free Tier를 허용하고, OpenRouter는 data_collection: deny 필수다", () => {
    const openRouterBlocked = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      confidentiality: "public-only",
      task: "public-tag-summary",
      openRouterFreeUtilizationPercent: 20,
      openRouterDataCollectionDeny: false,
    });
    expect(
      openRouterBlocked.skippedTiers.some(
        (item) => item.reasonCode === "OPENROUTER_DATA_COLLECTION_NOT_DENIED",
      ),
    ).toBe(true);
    expect(openRouterBlocked.selectedTier).toBe("l1b-gemini-free-public-only");
  });

  it("Onpod 인천 H100은 3대 초고부하 버스트 + 일회성 승인 + 95% 예산 상한 모두 충족할 때만 허용된다", () => {
    const unapproved = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      task: "private-style-lora-finetune",
      onpodH100OneTimeApproved: false,
    });
    expect(unapproved.status).toBe("hard-blocked");

    const approved = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      task: "private-style-lora-finetune",
      onpodH100OneTimeApproved: true,
      onpodH100MonthlySpentKrw: 20_000,
      onpodH100EstimatedJobKrw: 4_965,
    });
    expect(approved.status).toBe("routed");
    expect(approved.selectedTier).toBe("l2-onpod-incheon-h100");
    expect(approved.overageChargeKrw).toBe(0);

    const overBudget = routeAiWaterfallRequest({
      ...baseExhaustedRequest,
      task: "blender-4k-cycles-batch",
      onpodH100OneTimeApproved: true,
      onpodH100MonthlySpentKrw: 141_000,
      onpodH100EstimatedJobKrw: 4_965,
    });
    expect(overBudget.status).toBe("hard-blocked");
  });
});

describe("Part A-4: FastCDC 64KB 델타 중복제거 · C2PA 엣지 검증 · CQRS RYW 10초 고정 토큰", () => {
  it("FastCDC 64KB 콘텐츠 주소화 델타가 부분 수정 시 변경 청크만 업로드하고 대역폭·Class A를 절감한다", () => {
    const original = makeDeterministicPayload(320 * 1024, 1);
    const modified = new Uint8Array(original);
    // 뒤쪽 1KB 구간만 수정 -> 앞쪽 청크는 모두 재사용되어야 함
    for (let i = 300 * 1024; i < 301 * 1024; i += 1) {
      modified[i] = (modified[i]! ^ 0xaa) & 0xff;
    }

    const chunks = chunkBytesFastCdc(original);
    expect(chunks.length).toBeGreaterThanOrEqual(3);

    const plan = planFastCdcDeltaUpload(original, modified);
    expect(plan.reusedChunkCount).toBeGreaterThan(0);
    expect(plan.uploadChunkCount).toBeLessThan(plan.totalNextChunks);
    expect(plan.bandwidthSavedPercent).toBeGreaterThan(50);
    expect(plan.r2ClassAOpsSaved).toBe(plan.reusedChunkCount);
  });

  it("온디바이스 C2PA 분리형 매니페스트 + RFC 3161 TSA + <=4KB 엣지 검증 JSON을 생성하고 위변조를 탐지한다", () => {
    const artwork = makeDeterministicPayload(96 * 1024, 9);
    const bundle = createDetachedC2paEdgeProof({
      workId: "work-ep01",
      creatorHandle: "artist-seoul",
      contentBytes: artwork,
      issuedAtIso: "2026-12-01T12:00:00Z",
      tsaAuthority: "freetsa.org",
      signerPublicKeyFingerprint: "ed25519-pub-demo-01",
    });

    expect(bundle.withinEdge4KbBudget).toBe(true);
    expect(bundle.serializedByteLength).toBeLessThanOrEqual(EDGE_VERIFY_JSON_MAX_BYTES);
    expect(bundle.document.verifyPath).toMatch(/^\/verify\/[0-9a-f]{64}\.json$/u);
    expect(bundle.document.blockchainGasFeeKrw).toBe(0);
    expect(verifyDetachedC2paEdgeProof(artwork, bundle)).toEqual({ valid: true, reasons: [] });

    // 1바이트 변조 시 즉시 탐지
    const tampered = new Uint8Array(artwork);
    tampered[128] = (tampered[128]! ^ 0xff) & 0xff;
    const tamperedCheck = verifyDetachedC2paEdgeProof(tampered, bundle);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it("x-toonstudio-ryw-lsn 10초 고정 토큰이 직전 쓰기 직후에는 서울 PG17 정본으로, 만료 후에는 정적 샤드·복제본으로 라우팅한다", () => {
    const now = 1_796_000_000_000;
    const token = issueRywStickyToken(4200, now);
    expect(token.headerName).toBe(RYW_STICKY_HEADER);

    // 3초 후, 복제본이 아직 4195 -> 서울 코어 PG17로 RYW 고정
    const pinned = routeReadWithRywGuarantee({
      headerValue: token.headerValue,
      nowMs: now + 3_000,
      replicaObservedLsn: 4195,
      staticShardFresh: true,
    });
    expect(pinned.target).toBe("seoul-onpod-pg17-core");
    expect(pinned.rywPinned).toBe(true);

    // 11초 후 만료 -> Static JSON 샤드 서빙
    const expired = routeReadWithRywGuarantee({
      headerValue: token.headerValue,
      nowMs: now + 11_000,
      replicaObservedLsn: 4195,
      staticShardFresh: true,
    });
    expect(expired.target).toBe("static-json-shard");
    expect(expired.rywPinned).toBe(false);

    // 복제본이 이미 LSN 따라잡았고 정적 샤드 만료 시 -> D1/Turso 복제본
    const replica = routeReadWithRywGuarantee({
      headerValue: token.headerValue,
      nowMs: now + 2_000,
      replicaObservedLsn: 4205,
      staticShardFresh: false,
    });
    expect(replica.target).toBe("edge-d1-turso-replica");
    expect(replica.rywPinned).toBe(false);
  });
});
