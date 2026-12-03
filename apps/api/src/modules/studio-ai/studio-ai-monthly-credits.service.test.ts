import { describe, expect, it, vi } from "vitest";

import {
  DAILY_ACTIVITY_CREDIT_CAP,
  GPU_POOL_MONTHLY_CAP_CREDITS,
  MONTHLY_ACTIVITY_CREDIT_CAP,
  SINGLE_USER_MAX_GPU_SHARE_PCT,
  SINGLE_USER_MAX_MONTHLY_GPU_CREDITS,
} from "./studio-ai-monthly-credits.policy";
import { StudioAiMonthlyCreditsService } from "./studio-ai-monthly-credits.service";
import {
  InMemoryStudioAiMonthlyCreditsStore,
  PostgresStudioAiMonthlyCreditsStore,
  ResilientStudioAiMonthlyCreditsStore,
  type StudioAiMonthlyCreditsSqlPool,
} from "./studio-ai-monthly-credits.store";

import type { BillingMode } from "../../server/app-config";

const DEC_2026_DAY_1 = Date.UTC(2026, 11, 1, 9, 0, 0);
const DEC_2026_DAY_2 = Date.UTC(2026, 11, 2, 9, 0, 0);
const JAN_2027_DAY_1 = Date.UTC(2027, 0, 1, 0, 1, 0);

function createService(initialBillingMode: BillingMode = "free") {
  let billingMode: BillingMode = initialBillingMode;
  const store = new InMemoryStudioAiMonthlyCreditsStore();
  const service = new StudioAiMonthlyCreditsService(store, async () => billingMode);
  return {
    service,
    store,
    setBillingMode(next: BillingMode) {
      billingMode = next;
    },
  };
}

describe("StudioAiMonthlyCreditsService — 월 기본 크레딧 · 활동 적립 · 1인 5% GPU 독점 방지", () => {
  it("게스트는 공개 안전 정책 요약을 받고, 로그인 사용자는 UTC 월별 원장을 자동 리셋받는다", async () => {
    const { service } = createService("free");

    const guestStatus = await service.getStatus(undefined, { nowMs: DEC_2026_DAY_1 });
    expect(guestStatus).toMatchObject({
      authenticated: false,
      billingMode: "free",
      paidBillingBlocked: true,
      overageChargeKrw: 0,
      overageChargeUsd: "$0.00",
      utcMonth: "2026-12",
      baseMonthlyCredits: 500,
      activityEarnedCredits: 0,
      usedCredits: 0,
      remainingCredits: 500,
      gpuPoolMonthlyCapCredits: GPU_POOL_MONTHLY_CAP_CREDITS,
      singleUserMaxSharePct: SINGLE_USER_MAX_GPU_SHARE_PCT,
      singleUserUsedSharePct: 0,
      monopolyGuardTriggered: false,
    });

    await service.grantActivityReward(
      "user-reset",
      { action: "post", referenceId: "post-dec-1" },
      { nowMs: DEC_2026_DAY_1 },
    );
    const consumeDec = await service.checkGpuBudget(
      "user-reset",
      { requestedUnits: 200, workload: "blender-cycles-batch", consume: true },
      { nowMs: DEC_2026_DAY_1 },
    );
    expect(consumeDec.allowed).toBe(true);
    expect(consumeDec.consumed).toBe(true);
    expect(consumeDec.status).toMatchObject({
      utcMonth: "2026-12",
      activityEarnedCredits: 15,
      usedCredits: 200,
      remainingCredits: 315,
      singleUserUsedGpuCredits: 200,
    });

    // UTC 월이 2027-01로 넘어가면 월 기본 크레딧과 GPU 점유량이 자동 리셋된다.
    const janStatus = await service.getStatus("user-reset", { nowMs: JAN_2027_DAY_1 });
    expect(janStatus).toMatchObject({
      authenticated: true,
      utcMonth: "2027-01",
      baseMonthlyCredits: 500,
      activityEarnedCredits: 0,
      usedCredits: 0,
      remainingCredits: 500,
      singleUserUsedGpuCredits: 0,
      singleUserUsedSharePct: 0,
      monopolyGuardTriggered: false,
    });
  });

  it("커뮤니티 활동 적립은 멱등성 키와 (action, referenceId) 중복을 모두 차단하고 일/월 어뷰징 상한을 강제한다", async () => {
    const { service } = createService("free");

    // 1) 최초 적립 성공
    const first = await service.grantActivityReward(
      "user-farm",
      { action: "post", referenceId: "post-1" },
      { idempotencyKey: "idem-post-1", nowMs: DEC_2026_DAY_1 },
    );
    expect(first).toMatchObject({
      granted: true,
      idempotentReplay: false,
      reasonCode: "REWARD_GRANTED",
      creditsAwarded: 15,
    });

    // 2) 동일 idempotency-key 재전송 -> 중복 지급 0
    const replaySameKey = await service.grantActivityReward(
      "user-farm",
      { action: "post", referenceId: "post-999" },
      { idempotencyKey: "idem-post-1", nowMs: DEC_2026_DAY_1 },
    );
    expect(replaySameKey).toMatchObject({
      granted: false,
      idempotentReplay: true,
      reasonCode: "IDEMPOTENT_REPLAY",
      creditsAwarded: 0,
      originalCreditsAwarded: 15,
    });

    // 3) 다른 idempotency-key라도 동일 (action, referenceId) -> 중복 지급 0
    const replaySameRef = await service.grantActivityReward(
      "user-farm",
      { action: "post", referenceId: "post-1" },
      { idempotencyKey: "idem-post-1-retry", nowMs: DEC_2026_DAY_1 },
    );
    expect(replaySameRef).toMatchObject({
      granted: false,
      idempotentReplay: true,
      reasonCode: "IDEMPOTENT_REPLAY",
      creditsAwarded: 0,
    });

    // 4) post 일일 5회 상한 검증 (이미 1회 적립 -> 4회 추가 적립 후 6회차 차단)
    for (let idx = 2; idx <= 5; idx += 1) {
      const next = await service.grantActivityReward(
        "user-farm",
        { action: "post", referenceId: `post-${idx}` },
        { nowMs: DEC_2026_DAY_1 },
      );
      expect(next.granted).toBe(true);
      expect(next.creditsAwarded).toBe(15);
    }
    const sixthPost = await service.grantActivityReward(
      "user-farm",
      { action: "post", referenceId: "post-6" },
      { nowMs: DEC_2026_DAY_1 },
    );
    expect(sixthPost).toMatchObject({
      granted: false,
      reasonCode: "ACTION_DAILY_LIMIT_REACHED",
      creditsAwarded: 0,
    });

    // 5) 일일 총 적립 상한(100크레딧) 검증: 현재 75 -> helpful-feedback(20 -> 95) -> helpful-feedback(잔여 5 -> 100) -> review 차단
    const fb1 = await service.grantActivityReward(
      "user-farm",
      { action: "helpful-feedback", referenceId: "fb-1" },
      { nowMs: DEC_2026_DAY_1 },
    );
    expect(fb1.creditsAwarded).toBe(20);
    const fb2 = await service.grantActivityReward(
      "user-farm",
      { action: "helpful-feedback", referenceId: "fb-2" },
      { nowMs: DEC_2026_DAY_1 },
    );
    expect(fb2.creditsAwarded).toBe(5);
    expect(fb2.dailyActivityEarnedCredits).toBe(DAILY_ACTIVITY_CREDIT_CAP);

    const cappedReview = await service.grantActivityReward(
      "user-farm",
      { action: "review", referenceId: "rev-1" },
      { nowMs: DEC_2026_DAY_1 },
    );
    expect(cappedReview).toMatchObject({
      granted: false,
      reasonCode: "DAILY_ACTIVITY_CREDIT_CAP_REACHED",
      creditsAwarded: 0,
      remainingDailyActivityCredits: 0,
    });

    // 6) 다음 UTC 날에는 일일 상한이 리셋되지만, 월간 활동 적립 상한(600)은 유지된다.
    const nextDayReview = await service.grantActivityReward(
      "user-farm",
      { action: "review", referenceId: "rev-day2" },
      { nowMs: DEC_2026_DAY_2 },
    );
    expect(nextDayReview.granted).toBe(true);
    expect(nextDayReview.creditsAwarded).toBe(10);

    // 여러 날에 걸쳐 600크레딧 상한까지 채운 뒤 추가 적립 차단 검증
    for (let dayOffset = 2; dayOffset <= 8; dayOffset += 1) {
      const dayMs = Date.UTC(2026, 11, 1 + dayOffset, 9, 0, 0);
      for (let i = 1; i <= 5; i += 1) {
        await service.grantActivityReward(
          "user-farm",
          { action: "post", referenceId: `d${dayOffset}-p${i}` },
          { nowMs: dayMs },
        );
      }
      for (let i = 1; i <= 2; i += 1) {
        await service.grantActivityReward(
          "user-farm",
          { action: "helpful-feedback", referenceId: `d${dayOffset}-fb${i}` },
          { nowMs: dayMs },
        );
      }
    }
    const afterMonthlyCap = await service.grantActivityReward(
      "user-farm",
      { action: "comment", referenceId: "cmt-over-monthly" },
      { nowMs: Date.UTC(2026, 11, 15, 9, 0, 0) },
    );
    expect(afterMonthlyCap).toMatchObject({
      granted: false,
      reasonCode: "MONTHLY_ACTIVITY_CREDIT_CAP_REACHED",
      creditsAwarded: 0,
    });
    expect(afterMonthlyCap.status.activityEarnedCredits).toBe(MONTHLY_ACTIVITY_CREDIT_CAP);
  });

  it("단일 유저가 월 공용 GPU 풀의 5%(750크레딧)를 넘기려 하면 크레딧이 남아 있어도 차단하고 무료 폴백을 안내한다", async () => {
    const { service } = createService("free");

    // Creator 플랜(월 기본 2,000크레딧)이어도 공용 GPU 풀 1인 5%(750크레딧) 상한은 넘길 수 없다.
    const exactFivePct = await service.checkGpuBudget(
      "user-whale",
      { requestedUnits: SINGLE_USER_MAX_MONTHLY_GPU_CREDITS, workload: "lora-finetune", consume: true },
      { planId: "creator", nowMs: DEC_2026_DAY_1 },
    );
    expect(exactFivePct).toMatchObject({
      allowed: true,
      consumed: true,
      reasonCode: "ALLOWED",
      singleUserMaxSharePct: 5,
      singleUserUsedSharePct: 5,
      monopolyGuardTriggered: true,
      remainingCreditsAfter: 1_250,
    });

    // 잔여 크레딧은 1,250이나 남아 있지만 1크레딧만 더 요청해도 5% 독점 방지 가드가 차단한다.
    const blockedByMonopoly = await service.checkGpuBudget(
      "user-whale",
      { requestedUnits: 1, workload: "lora-finetune", consume: true },
      { planId: "creator", nowMs: DEC_2026_DAY_1 },
    );
    expect(blockedByMonopoly).toMatchObject({
      allowed: false,
      consumed: false,
      reasonCode: "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED",
      monopolyGuardTriggered: true,
      singleUserMaxSharePct: 5,
      singleUserUsedSharePct: 5,
      projectedSingleUserSharePct: 5.01,
      fallbackLane: "local-ollama",
      fallbackLanes: ["local-ollama", "browser-webgpu"],
    });
    expect(blockedByMonopoly.messageKo).toContain("5%");
    expect(blockedByMonopoly.messageKo).toContain("local-ollama");
    expect(blockedByMonopoly.messageKo).toContain("browser-webgpu");
  });

  it("free vs paid billingMode 전환을 즉시 반영하되 두 모드 모두 5% 독점 방지와 잔여 크레딧 검증을 유지한다", async () => {
    const { service, setBillingMode } = createService("free");

    // 게스트는 공용 GPU 풀 차단
    const guestCheck = await service.checkGpuBudget(
      undefined,
      { requestedUnits: 10, workload: "image-generation" },
      { nowMs: DEC_2026_DAY_1 },
    );
    expect(guestCheck).toMatchObject({
      allowed: false,
      reasonCode: "GUEST_GPU_POOL_BLOCKED",
      paidBillingBlocked: true,
      fallbackLane: "local-ollama",
    });

    // free 모드에서 잔여 기본 크레딧(500) 초과 요청 차단 -> 현금 충전·초과 과금($0.00) 차단 명시
    const exhaustedFree = await service.checkGpuBudget(
      "user-free",
      { requestedUnits: 501, workload: "depth-relight-batch" },
      { nowMs: DEC_2026_DAY_1 },
    );
    expect(exhaustedFree).toMatchObject({
      allowed: false,
      reasonCode: "MONTHLY_CREDITS_EXHAUSTED",
      billingMode: "free",
      paidBillingBlocked: true,
      overageChargeKrw: 0,
      overageChargeUsd: "$0.00",
      fallbackLane: "browser-webgpu",
    });
    expect(exhaustedFree.messageKo).toContain("$0.00");

    // Admin이 billingMode를 "paid"로 전환하면 paidBillingBlocked: false로 즉시 반영
    setBillingMode("paid");
    const paidStatus = await service.getStatus("user-free", { nowMs: DEC_2026_DAY_1 });
    expect(paidStatus).toMatchObject({
      billingMode: "paid",
      paidBillingBlocked: false,
      singleUserMaxSharePct: 5,
    });

    const exhaustedPaid = await service.checkGpuBudget(
      "user-free",
      { requestedUnits: 501, workload: "depth-relight-batch" },
      { nowMs: DEC_2026_DAY_1 },
    );
    expect(exhaustedPaid).toMatchObject({
      allowed: false,
      reasonCode: "MONTHLY_CREDITS_EXHAUSTED",
      billingMode: "paid",
      paidBillingBlocked: false,
      fallbackLane: "browser-webgpu",
    });
    expect(exhaustedPaid.messageKo).toContain("유료 요금 모드");

    // paid 모드에서도 단일 유저 5%(750크레딧) 독점 방지는 그대로 작동한다.
    const monopolyInPaid = await service.checkGpuBudget(
      "user-pro",
      { requestedUnits: 751, workload: "blender-cycles-batch" },
      { planId: "pro", nowMs: DEC_2026_DAY_1 },
    );
    expect(monopolyInPaid).toMatchObject({
      allowed: false,
      reasonCode: "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED",
      billingMode: "paid",
      paidBillingBlocked: false,
      monopolyGuardTriggered: true,
      fallbackLane: "local-ollama",
    });
  });

  it("다수 사용자가 월 공용 GPU 풀(15,000크레딧)을 모두 소진하면 추가 요청을 SHARED_GPU_POOL_EXHAUSTED로 차단한다", async () => {
    const { service } = createService("free");

    // 20명이 각자 5%(750크레딧)씩 소비하면 15,000크레딧 전체 풀이 100% 소진된다.
    for (let idx = 1; idx <= 20; idx += 1) {
      const res = await service.checkGpuBudget(
        `pool-user-${idx}`,
        { requestedUnits: 750, consume: true },
        { planId: "creator", nowMs: DEC_2026_DAY_1 },
      );
      expect(res.allowed).toBe(true);
    }

    const user21 = await service.checkGpuBudget(
      "pool-user-21",
      { requestedUnits: 10, consume: true },
      { planId: "free", nowMs: DEC_2026_DAY_1 },
    );
    expect(user21).toMatchObject({
      allowed: false,
      consumed: false,
      reasonCode: "SHARED_GPU_POOL_EXHAUSTED",
      fallbackLane: "local-ollama",
    });
    expect(user21.status.gpuPoolTotalUsedCredits).toBe(GPU_POOL_MONTHLY_CAP_CREDITS);
  });

  it("ResilientStudioAiMonthlyCreditsStore는 0147 테이블 미존재(42P01) 시 인메모리 폴백하고, PG 준비 후 자동 복구한다", async () => {
    let nowMs = DEC_2026_DAY_1;
    let tableMigrated = false;

    const query = vi.fn(async (sql: string) => {
      if (!tableMigrated) {
        const missingTableError = Object.assign(
          new Error('relation "studio_ai_monthly_gpu_pool_usage" does not exist'),
          { code: "42P01" },
        );
        throw missingTableError;
      }
      if (sql.includes("studio_ai_monthly_gpu_pool_usage")) {
        return { rowCount: 1, rows: [{ poolCapCredits: 15_000, totalUsedCredits: 320 }] };
      }
      if (sql.includes("studio_ai_monthly_credit_ledger")) {
        return {
          rowCount: 1,
          rows: [
            {
              planId: "free",
              baseMonthlyCredits: 500,
              activityEarnedCredits: 45,
              usedCredits: 100,
              gpuPoolUsedCredits: 100,
            },
          ],
        };
      }
      if (sql.includes("studio_ai_activity_reward_event")) {
        return {
          rowCount: 1,
          rows: [{ action: "post", grantCount: 3, earnedCredits: 45 }],
        };
      }
      return { rowCount: 0, rows: [] };
    });
    const release = vi.fn();
    const pool: StudioAiMonthlyCreditsSqlPool = {
      connect: vi.fn(async () => ({ query, release })),
    };

    const resilientStore = new ResilientStudioAiMonthlyCreditsStore(
      new PostgresStudioAiMonthlyCreditsStore(pool),
      new InMemoryStudioAiMonthlyCreditsStore(),
      () => nowMs,
    );
    const service = new StudioAiMonthlyCreditsService(resilientStore, async () => "free");

    // 1) 마이그레이션 전: 42P01 발생해도 크래시 없이 memory-fallback으로 안전 응답
    const fallbackStatus = await service.getStatus("user-pg", { nowMs });
    expect(fallbackStatus.source).toBe("memory-fallback");
    expect(fallbackStatus.baseMonthlyCredits).toBe(500);
    expect(release).toHaveBeenCalledTimes(1);

    // 2) 쿨다운(60초) 중에는 실패한 PG를 불필요하게 재호출하지 않는다.
    const cachedFallback = await service.getStatus("user-pg", { nowMs: nowMs + 10_000 });
    expect(cachedFallback.source).toBe("memory-fallback");
    expect(pool.connect).toHaveBeenCalledTimes(1);

    // 3) 0147 마이그레이션 적용 + 쿨다운 경과 후 자동으로 PostgreSQL 영속 저장소로 복귀
    tableMigrated = true;
    nowMs += 61_000;
    const pgStatus = await service.getStatus("user-pg", { nowMs });
    expect(pgStatus).toMatchObject({
      source: "postgres",
      baseMonthlyCredits: 500,
      activityEarnedCredits: 45,
      usedCredits: 100,
      remainingCredits: 445,
      gpuPoolTotalUsedCredits: 320,
      singleUserUsedGpuCredits: 100,
      singleUserUsedSharePct: 0.67,
    });
  });

  it("billingMode 리더가 예외를 던지면 안전하게 free(paidBillingBlocked: true) 모드로 폴백한다", async () => {
    const service = new StudioAiMonthlyCreditsService(
      new InMemoryStudioAiMonthlyCreditsStore(),
      async () => {
        throw new Error("config db timeout");
      },
    );

    const status = await service.getStatus("user-fail-closed", { nowMs: DEC_2026_DAY_1 });
    expect(status.billingMode).toBe("free");
    expect(status.paidBillingBlocked).toBe(true);
  });

  it("PostgresStudioAiMonthlyCreditsStore는 활동 적립과 GPU 차감을 원자적 트랜잭션으로 커밋하고 오류 시 롤백한다", async () => {
    const executedSql: string[] = [];
    let shouldFailPoolUpdate = false;
    const query = vi.fn(async (sql: string) => {
      executedSql.push(sql.trim().split(/\s+/u)[0] ?? "");
      if (sql.includes('FROM "studio_ai_monthly_gpu_pool_usage"')) {
        return { rowCount: 1, rows: [{ poolCapCredits: 15_000, totalUsedCredits: 100 }] };
      }
      if (sql.includes('FROM "studio_ai_monthly_credit_ledger"')) {
        return {
          rowCount: 1,
          rows: [
            {
              planId: "free",
              baseMonthlyCredits: 500,
              activityEarnedCredits: 0,
              usedCredits: 50,
              gpuPoolUsedCredits: 50,
            },
          ],
        };
      }
      if (sql.includes('FROM "studio_ai_activity_reward_event"') && sql.includes("GROUP BY")) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM "studio_ai_activity_reward_event"')) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('UPDATE "studio_ai_monthly_gpu_pool_usage"') && shouldFailPoolUpdate) {
        throw new Error("serialization failure");
      }
      return { rowCount: 1, rows: [] };
    });
    const release = vi.fn();
    const pool: StudioAiMonthlyCreditsSqlPool = {
      connect: vi.fn(async () => ({ query, release })),
    };

    const pgStore = new PostgresStudioAiMonthlyCreditsStore(pool);

    const rewardResult = await pgStore.grantActivityReward({
      userId: "pg-user-1",
      planId: "free",
      baseMonthlyCredits: 500,
      poolCapCredits: 15_000,
      utcMonth: "2026-12",
      utcDay: "2026-12-01",
      action: "review",
      referenceId: "rev-pg-1",
      idempotencyKey: "idem-pg-1",
      rewardCredits: 10,
      actionDailyGrantLimit: 3,
      dailyActivityCreditCap: 100,
      monthlyActivityCreditCap: 600,
    });
    expect(rewardResult.granted).toBe(true);
    expect(rewardResult.creditsAwarded).toBe(10);
    expect(rewardResult.snapshot.source).toBe("postgres");
    expect(executedSql[0]).toBe("BEGIN");
    expect(executedSql.at(-1)).toBe("COMMIT");

    const consumeResult = await pgStore.evaluateGpuBudget({
      userId: "pg-user-1",
      planId: "free",
      baseMonthlyCredits: 500,
      poolCapCredits: 15_000,
      singleUserMaxGpuCredits: 750,
      utcMonth: "2026-12",
      utcDay: "2026-12-01",
      requestedUnits: 100,
      consume: true,
    });
    expect(consumeResult.allowed).toBe(true);
    expect(consumeResult.consumed).toBe(true);
    expect(consumeResult.snapshotAfter.userLedger?.gpuPoolUsedCredits).toBe(150);
    expect(consumeResult.snapshotAfter.gpuPoolTotalUsedCredits).toBe(200);

    shouldFailPoolUpdate = true;
    await expect(
      pgStore.evaluateGpuBudget({
        userId: "pg-user-1",
        planId: "free",
        baseMonthlyCredits: 500,
        poolCapCredits: 15_000,
        singleUserMaxGpuCredits: 750,
        utcMonth: "2026-12",
        utcDay: "2026-12-01",
        requestedUnits: 50,
        consume: true,
      }),
    ).rejects.toThrow("serialization failure");
    expect(executedSql.at(-1)).toBe("ROLLBACK");
    expect(release).toHaveBeenCalledTimes(3);
  });
});
