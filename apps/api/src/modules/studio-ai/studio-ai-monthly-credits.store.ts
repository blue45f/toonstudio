import { Logger } from "@nestjs/common";

import {
  createZeroDailyActionCounts,
  type StudioAiActivityRewardAction,
} from "./studio-ai-monthly-credits.policy";

import type {
  ActivityRewardReasonCode,
  GpuBudgetDecisionReasonCode,
  MonthlyCreditsLedgerSource,
} from "./studio-ai-monthly-credits.dto";
import type { MembershipPlanId } from "../../../../../packages/core/src/membership-wallet";

export {
  PostgresStudioAiMonthlyCreditsStore,
  type StudioAiMonthlyCreditsSqlClient,
  type StudioAiMonthlyCreditsSqlPool,
} from "./studio-ai-monthly-credits.postgres-store";

export const STUDIO_AI_MONTHLY_CREDITS_STORE = Symbol("STUDIO_AI_MONTHLY_CREDITS_STORE");

export interface MonthlyUserLedgerState {
  readonly planId: MembershipPlanId;
  readonly baseMonthlyCredits: number;
  readonly activityEarnedCredits: number;
  readonly usedCredits: number;
  readonly gpuPoolUsedCredits: number;
}

export interface MonthlyCreditsStoreSnapshot {
  readonly source: MonthlyCreditsLedgerSource;
  readonly userLedger: MonthlyUserLedgerState | null;
  readonly dailyActivityEarnedCredits: number;
  readonly dailyActionCounts: Readonly<Record<StudioAiActivityRewardAction, number>>;
  readonly gpuPoolTotalUsedCredits: number;
}

export interface GetMonthlyStateStoreInput {
  readonly userId: string | null;
  readonly planId: MembershipPlanId;
  readonly baseMonthlyCredits: number;
  readonly poolCapCredits: number;
  readonly utcMonth: string;
  readonly utcDay: string;
}

export interface GrantActivityRewardStoreInput {
  readonly userId: string;
  readonly planId: MembershipPlanId;
  readonly baseMonthlyCredits: number;
  readonly poolCapCredits: number;
  readonly utcMonth: string;
  readonly utcDay: string;
  readonly action: StudioAiActivityRewardAction;
  readonly referenceId: string;
  readonly idempotencyKey: string;
  readonly rewardCredits: number;
  readonly actionDailyGrantLimit: number;
  readonly dailyActivityCreditCap: number;
  readonly monthlyActivityCreditCap: number;
}

export interface GrantActivityRewardStoreResult {
  readonly granted: boolean;
  readonly idempotentReplay: boolean;
  readonly reasonCode: ActivityRewardReasonCode;
  readonly creditsAwarded: number;
  readonly originalCreditsAwarded: number;
  readonly snapshot: MonthlyCreditsStoreSnapshot;
}

export interface EvaluateGpuBudgetStoreInput {
  readonly userId: string;
  readonly planId: MembershipPlanId;
  readonly baseMonthlyCredits: number;
  readonly poolCapCredits: number;
  readonly singleUserMaxGpuCredits: number;
  readonly utcMonth: string;
  readonly utcDay: string;
  readonly requestedUnits: number;
  readonly consume: boolean;
}

export interface EvaluateGpuBudgetStoreResult {
  readonly allowed: boolean;
  readonly consumed: boolean;
  readonly reasonCode: Exclude<GpuBudgetDecisionReasonCode, "GUEST_GPU_POOL_BLOCKED">;
  readonly snapshotBefore: MonthlyCreditsStoreSnapshot;
  readonly snapshotAfter: MonthlyCreditsStoreSnapshot;
}

export interface StudioAiMonthlyCreditsStore {
  getMonthlyState(input: GetMonthlyStateStoreInput): Promise<MonthlyCreditsStoreSnapshot>;
  grantActivityReward(input: GrantActivityRewardStoreInput): Promise<GrantActivityRewardStoreResult>;
  evaluateGpuBudget(input: EvaluateGpuBudgetStoreInput): Promise<EvaluateGpuBudgetStoreResult>;
}

interface MutableUserLedgerRecord {
  planId: MembershipPlanId;
  baseMonthlyCredits: number;
  activityEarnedCredits: number;
  usedCredits: number;
  gpuPoolUsedCredits: number;
}

interface MemoryRewardEventRecord {
  readonly userId: string;
  readonly utcMonth: string;
  readonly utcDay: string;
  readonly action: StudioAiActivityRewardAction;
  readonly referenceId: string;
  readonly idempotencyKey: string;
  readonly creditsAwarded: number;
}

/**
 * 마이그레이션 미적용·DB 미연결 환경 및 단위 테스트용 순수 인메모리 원장 저장소.
 * UTC 월/일 키로 버킷을 분리해 월간 자동 리셋과 일일 어뷰징 상한을 정확히 보장한다.
 */
export class InMemoryStudioAiMonthlyCreditsStore implements StudioAiMonthlyCreditsStore {
  private readonly userLedgers = new Map<string, MutableUserLedgerRecord>();
  private readonly poolUsageByMonth = new Map<string, number>();
  private readonly rewardByIdempotency = new Map<string, MemoryRewardEventRecord>();
  private readonly rewardByActionRef = new Map<string, MemoryRewardEventRecord>();
  private readonly rewardEventsByUserDay = new Map<string, MemoryRewardEventRecord[]>();

  private ledgerKey(userId: string, utcMonth: string): string {
    return `${userId}::${utcMonth}`;
  }

  private userDayKey(userId: string, utcDay: string): string {
    return `${userId}::${utcDay}`;
  }

  private readDailyStats(userId: string, utcDay: string): {
    readonly dailyActivityEarnedCredits: number;
    readonly dailyActionCounts: Record<StudioAiActivityRewardAction, number>;
  } {
    const events = this.rewardEventsByUserDay.get(this.userDayKey(userId, utcDay)) ?? [];
    const counts = createZeroDailyActionCounts();
    let earned = 0;
    for (const event of events) {
      counts[event.action] += 1;
      earned += event.creditsAwarded;
    }
    return { dailyActivityEarnedCredits: earned, dailyActionCounts: counts };
  }

  private snapshotFor(
    userId: string | null,
    planId: MembershipPlanId,
    baseMonthlyCredits: number,
    utcMonth: string,
    utcDay: string,
  ): MonthlyCreditsStoreSnapshot {
    const gpuPoolTotalUsedCredits = this.poolUsageByMonth.get(utcMonth) ?? 0;
    if (!userId) {
      return {
        source: "memory-fallback",
        userLedger: null,
        dailyActivityEarnedCredits: 0,
        dailyActionCounts: createZeroDailyActionCounts(),
        gpuPoolTotalUsedCredits,
      };
    }
    const existing = this.userLedgers.get(this.ledgerKey(userId, utcMonth));
    const userLedger: MonthlyUserLedgerState = existing
      ? { ...existing }
      : {
          planId,
          baseMonthlyCredits,
          activityEarnedCredits: 0,
          usedCredits: 0,
          gpuPoolUsedCredits: 0,
        };
    const daily = this.readDailyStats(userId, utcDay);
    return {
      source: "memory-fallback",
      userLedger,
      dailyActivityEarnedCredits: daily.dailyActivityEarnedCredits,
      dailyActionCounts: daily.dailyActionCounts,
      gpuPoolTotalUsedCredits,
    };
  }

  private ensureUserLedger(
    userId: string,
    planId: MembershipPlanId,
    baseMonthlyCredits: number,
    utcMonth: string,
  ): MutableUserLedgerRecord {
    const key = this.ledgerKey(userId, utcMonth);
    const existing = this.userLedgers.get(key);
    if (existing) return existing;
    const fresh: MutableUserLedgerRecord = {
      planId,
      baseMonthlyCredits,
      activityEarnedCredits: 0,
      usedCredits: 0,
      gpuPoolUsedCredits: 0,
    };
    this.userLedgers.set(key, fresh);
    return fresh;
  }

  async getMonthlyState(input: GetMonthlyStateStoreInput): Promise<MonthlyCreditsStoreSnapshot> {
    return this.snapshotFor(
      input.userId,
      input.planId,
      input.baseMonthlyCredits,
      input.utcMonth,
      input.utcDay,
    );
  }

  async grantActivityReward(
    input: GrantActivityRewardStoreInput,
  ): Promise<GrantActivityRewardStoreResult> {
    const idemScope = `${input.userId}::${input.idempotencyKey}`;
    const refScope = `${input.userId}::${input.action}::${input.referenceId}`;
    const replay =
      this.rewardByIdempotency.get(idemScope) ?? this.rewardByActionRef.get(refScope);

    if (replay) {
      return {
        granted: false,
        idempotentReplay: true,
        reasonCode: "IDEMPOTENT_REPLAY",
        creditsAwarded: 0,
        originalCreditsAwarded: replay.creditsAwarded,
        snapshot: this.snapshotFor(
          input.userId,
          input.planId,
          input.baseMonthlyCredits,
          input.utcMonth,
          input.utcDay,
        ),
      };
    }

    const ledger = this.ensureUserLedger(
      input.userId,
      input.planId,
      input.baseMonthlyCredits,
      input.utcMonth,
    );
    const daily = this.readDailyStats(input.userId, input.utcDay);

    if (daily.dailyActionCounts[input.action] >= input.actionDailyGrantLimit) {
      return {
        granted: false,
        idempotentReplay: false,
        reasonCode: "ACTION_DAILY_LIMIT_REACHED",
        creditsAwarded: 0,
        originalCreditsAwarded: 0,
        snapshot: this.snapshotFor(
          input.userId,
          input.planId,
          input.baseMonthlyCredits,
          input.utcMonth,
          input.utcDay,
        ),
      };
    }

    const remainingDaily = Math.max(
      0,
      input.dailyActivityCreditCap - daily.dailyActivityEarnedCredits,
    );
    if (remainingDaily <= 0) {
      return {
        granted: false,
        idempotentReplay: false,
        reasonCode: "DAILY_ACTIVITY_CREDIT_CAP_REACHED",
        creditsAwarded: 0,
        originalCreditsAwarded: 0,
        snapshot: this.snapshotFor(
          input.userId,
          input.planId,
          input.baseMonthlyCredits,
          input.utcMonth,
          input.utcDay,
        ),
      };
    }

    const remainingMonthly = Math.max(
      0,
      input.monthlyActivityCreditCap - ledger.activityEarnedCredits,
    );
    if (remainingMonthly <= 0) {
      return {
        granted: false,
        idempotentReplay: false,
        reasonCode: "MONTHLY_ACTIVITY_CREDIT_CAP_REACHED",
        creditsAwarded: 0,
        originalCreditsAwarded: 0,
        snapshot: this.snapshotFor(
          input.userId,
          input.planId,
          input.baseMonthlyCredits,
          input.utcMonth,
          input.utcDay,
        ),
      };
    }

    const awarded = Math.min(input.rewardCredits, remainingDaily, remainingMonthly);
    const record: MemoryRewardEventRecord = {
      userId: input.userId,
      utcMonth: input.utcMonth,
      utcDay: input.utcDay,
      action: input.action,
      referenceId: input.referenceId,
      idempotencyKey: input.idempotencyKey,
      creditsAwarded: awarded,
    };
    this.rewardByIdempotency.set(idemScope, record);
    this.rewardByActionRef.set(refScope, record);
    const dayKey = this.userDayKey(input.userId, input.utcDay);
    const dayEvents = this.rewardEventsByUserDay.get(dayKey) ?? [];
    dayEvents.push(record);
    this.rewardEventsByUserDay.set(dayKey, dayEvents);
    ledger.activityEarnedCredits += awarded;

    return {
      granted: true,
      idempotentReplay: false,
      reasonCode: "REWARD_GRANTED",
      creditsAwarded: awarded,
      originalCreditsAwarded: awarded,
      snapshot: this.snapshotFor(
        input.userId,
        input.planId,
        input.baseMonthlyCredits,
        input.utcMonth,
        input.utcDay,
      ),
    };
  }

  async evaluateGpuBudget(
    input: EvaluateGpuBudgetStoreInput,
  ): Promise<EvaluateGpuBudgetStoreResult> {
    const snapshotBefore = this.snapshotFor(
      input.userId,
      input.planId,
      input.baseMonthlyCredits,
      input.utcMonth,
      input.utcDay,
    );
    const beforeLedger = snapshotBefore.userLedger;
    const userGpuUsed = beforeLedger?.gpuPoolUsedCredits ?? 0;
    const userUsed = beforeLedger?.usedCredits ?? 0;
    const userTotalCredits =
      (beforeLedger?.baseMonthlyCredits ?? input.baseMonthlyCredits)
      + (beforeLedger?.activityEarnedCredits ?? 0);
    const poolTotalUsed = snapshotBefore.gpuPoolTotalUsedCredits;

    if (userGpuUsed + input.requestedUnits > input.singleUserMaxGpuCredits) {
      return {
        allowed: false,
        consumed: false,
        reasonCode: "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED",
        snapshotBefore,
        snapshotAfter: snapshotBefore,
      };
    }

    if (poolTotalUsed + input.requestedUnits > input.poolCapCredits) {
      return {
        allowed: false,
        consumed: false,
        reasonCode: "SHARED_GPU_POOL_EXHAUSTED",
        snapshotBefore,
        snapshotAfter: snapshotBefore,
      };
    }

    if (userUsed + input.requestedUnits > userTotalCredits) {
      return {
        allowed: false,
        consumed: false,
        reasonCode: "MONTHLY_CREDITS_EXHAUSTED",
        snapshotBefore,
        snapshotAfter: snapshotBefore,
      };
    }

    if (!input.consume) {
      return {
        allowed: true,
        consumed: false,
        reasonCode: "ALLOWED",
        snapshotBefore,
        snapshotAfter: snapshotBefore,
      };
    }

    const ledger = this.ensureUserLedger(
      input.userId,
      input.planId,
      input.baseMonthlyCredits,
      input.utcMonth,
    );
    ledger.usedCredits += input.requestedUnits;
    ledger.gpuPoolUsedCredits += input.requestedUnits;
    this.poolUsageByMonth.set(input.utcMonth, poolTotalUsed + input.requestedUnits);

    const snapshotAfter = this.snapshotFor(
      input.userId,
      input.planId,
      input.baseMonthlyCredits,
      input.utcMonth,
      input.utcDay,
    );
    return {
      allowed: true,
      consumed: true,
      reasonCode: "ALLOWED",
      snapshotBefore,
      snapshotAfter,
    };
  }
}

const FALLBACK_COOLDOWN_MS = 60_000;

export function isRecoverableMigrationOrDbUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { readonly code?: unknown; readonly message?: unknown };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  if (
    code === "42P01"
    || code === "42703"
    || code === "3D000"
    || code === "57P01"
    || code === "57P03"
    || code.startsWith("08")
    || code === "ECONNREFUSED"
    || code === "ENOTFOUND"
    || code === "ETIMEDOUT"
    || code === "ECONNRESET"
  ) {
    return true;
  }
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  return (
    message.includes("does not exist")
    || message.includes("undefined table")
    || message.includes("connection terminated")
    || message.includes("connect econnrefused")
  );
}

/**
 * PostgreSQL 영속 저장소를 우선 사용하고, 0147 마이그레이션이 아직 적용되지 않았거나
 * DB 연결이 일시적으로 불가할 때 프로세스 안전 인메모리 원장으로 자동 폴백하는 복합 어댑터.
 */
export class ResilientStudioAiMonthlyCreditsStore implements StudioAiMonthlyCreditsStore {
  private readonly logger = new Logger(ResilientStudioAiMonthlyCreditsStore.name);
  private fallbackUntilMs = 0;
  private loggedFallbackOnce = false;

  constructor(
    private readonly postgresStore: StudioAiMonthlyCreditsStore | null,
    private readonly memoryStore: StudioAiMonthlyCreditsStore = new InMemoryStudioAiMonthlyCreditsStore(),
    private readonly nowProvider: () => number = () => Date.now(),
  ) {}

  private async runWithFallback<T>(
    runPostgres: (store: StudioAiMonthlyCreditsStore) => Promise<T>,
    runMemory: (store: StudioAiMonthlyCreditsStore) => Promise<T>,
  ): Promise<T> {
    if (!this.postgresStore) {
      return runMemory(this.memoryStore);
    }
    const nowMs = this.nowProvider();
    if (nowMs < this.fallbackUntilMs) {
      return runMemory(this.memoryStore);
    }
    try {
      const result = await runPostgres(this.postgresStore);
      this.loggedFallbackOnce = false;
      return result;
    } catch (error) {
      if (!isRecoverableMigrationOrDbUnavailableError(error)) {
        throw error;
      }
      this.fallbackUntilMs = nowMs + FALLBACK_COOLDOWN_MS;
      if (!this.loggedFallbackOnce) {
        this.loggedFallbackOnce = true;
        this.logger.warn(
          "studio_ai_monthly_credit_ledger 테이블이 아직 마이그레이션되지 않았거나 DB에 연결할 수 없어 안전 인메모리 원장으로 자동 폴백했어요.",
        );
      }
      return runMemory(this.memoryStore);
    }
  }

  getMonthlyState(input: GetMonthlyStateStoreInput): Promise<MonthlyCreditsStoreSnapshot> {
    return this.runWithFallback(
      (pg) => pg.getMonthlyState(input),
      (mem) => mem.getMonthlyState(input),
    );
  }

  grantActivityReward(
    input: GrantActivityRewardStoreInput,
  ): Promise<GrantActivityRewardStoreResult> {
    return this.runWithFallback(
      (pg) => pg.grantActivityReward(input),
      (mem) => mem.grantActivityReward(input),
    );
  }

  evaluateGpuBudget(
    input: EvaluateGpuBudgetStoreInput,
  ): Promise<EvaluateGpuBudgetStoreResult> {
    return this.runWithFallback(
      (pg) => pg.evaluateGpuBudget(input),
      (mem) => mem.evaluateGpuBudget(input),
    );
  }
}
