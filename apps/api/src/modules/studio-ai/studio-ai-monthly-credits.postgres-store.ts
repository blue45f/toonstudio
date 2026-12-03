import { randomUUID } from "node:crypto";

import {
  createZeroDailyActionCounts,
  type StudioAiActivityRewardAction,
} from "./studio-ai-monthly-credits.policy";

import type {
  EvaluateGpuBudgetStoreInput,
  EvaluateGpuBudgetStoreResult,
  GetMonthlyStateStoreInput,
  GrantActivityRewardStoreInput,
  GrantActivityRewardStoreResult,
  MonthlyCreditsStoreSnapshot,
  MonthlyUserLedgerState,
  StudioAiMonthlyCreditsStore,
} from "./studio-ai-monthly-credits.store";
import type { MembershipPlanId } from "../../../../../packages/core/src/membership-wallet";

interface SqlQueryResult<Row extends Record<string, unknown> = Record<string, unknown>> {
  readonly rowCount: number | null;
  readonly rows: readonly Row[];
}

export interface StudioAiMonthlyCreditsSqlClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<SqlQueryResult<Row>>;
  release(): void;
}

export interface StudioAiMonthlyCreditsSqlPool {
  connect(): Promise<StudioAiMonthlyCreditsSqlClient>;
}

interface PoolUsageRow extends Record<string, unknown> {
  poolCapCredits: number | string;
  totalUsedCredits: number | string;
}

interface UserLedgerRow extends Record<string, unknown> {
  planId: string;
  baseMonthlyCredits: number | string;
  activityEarnedCredits: number | string;
  usedCredits: number | string;
  gpuPoolUsedCredits: number | string;
}

interface DailyRewardAggRow extends Record<string, unknown> {
  action: string;
  grantCount: number | string;
  earnedCredits: number | string;
}

interface ExistingRewardRow extends Record<string, unknown> {
  creditsAwarded: number | string;
}

const SELECT_POOL_SQL = `
SELECT "poolCapCredits", "totalUsedCredits"
FROM "studio_ai_monthly_gpu_pool_usage"
WHERE "utcMonth" = $1
LIMIT 1
`;

const UPSERT_POOL_SQL = `
INSERT INTO "studio_ai_monthly_gpu_pool_usage" ("utcMonth", "poolCapCredits", "totalUsedCredits")
VALUES ($1, $2, 0)
ON CONFLICT ("utcMonth") DO NOTHING
`;

const LOCK_POOL_SQL = `
SELECT "poolCapCredits", "totalUsedCredits"
FROM "studio_ai_monthly_gpu_pool_usage"
WHERE "utcMonth" = $1
FOR UPDATE
`;

const SELECT_USER_LEDGER_SQL = `
SELECT "planId", "baseMonthlyCredits", "activityEarnedCredits", "usedCredits", "gpuPoolUsedCredits"
FROM "studio_ai_monthly_credit_ledger"
WHERE "userId" = $1 AND "utcMonth" = $2
LIMIT 1
`;

const UPSERT_USER_LEDGER_SQL = `
INSERT INTO "studio_ai_monthly_credit_ledger" (
  "userId", "utcMonth", "planId", "baseMonthlyCredits", "activityEarnedCredits", "usedCredits", "gpuPoolUsedCredits"
)
VALUES ($1, $2, $3, $4, 0, 0, 0)
ON CONFLICT ("userId", "utcMonth") DO NOTHING
`;

const LOCK_USER_LEDGER_SQL = `
SELECT "planId", "baseMonthlyCredits", "activityEarnedCredits", "usedCredits", "gpuPoolUsedCredits"
FROM "studio_ai_monthly_credit_ledger"
WHERE "userId" = $1 AND "utcMonth" = $2
FOR UPDATE
`;

const SELECT_DAILY_REWARDS_SQL = `
SELECT "action", COUNT(*)::integer AS "grantCount", COALESCE(SUM("creditsAwarded"), 0)::integer AS "earnedCredits"
FROM "studio_ai_activity_reward_event"
WHERE "userId" = $1 AND "utcDay" = $2
GROUP BY "action"
`;

const SELECT_EXISTING_REWARD_SQL = `
SELECT "creditsAwarded"
FROM "studio_ai_activity_reward_event"
WHERE "userId" = $1
  AND ("idempotencyKey" = $2 OR ("action" = $3 AND "referenceId" = $4))
LIMIT 1
`;

const INSERT_REWARD_EVENT_SQL = `
INSERT INTO "studio_ai_activity_reward_event" (
  "id", "userId", "utcMonth", "utcDay", "action", "referenceId", "idempotencyKey", "creditsAwarded"
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
`;

const ADD_ACTIVITY_CREDITS_SQL = `
UPDATE "studio_ai_monthly_credit_ledger"
SET "activityEarnedCredits" = "activityEarnedCredits" + $3,
    "updatedAt" = now()
WHERE "userId" = $1 AND "utcMonth" = $2
`;

const ADD_POOL_USAGE_SQL = `
UPDATE "studio_ai_monthly_gpu_pool_usage"
SET "totalUsedCredits" = "totalUsedCredits" + $2,
    "updatedAt" = now()
WHERE "utcMonth" = $1
`;

const ADD_USER_GPU_USAGE_SQL = `
UPDATE "studio_ai_monthly_credit_ledger"
SET "usedCredits" = "usedCredits" + $3,
    "gpuPoolUsedCredits" = "gpuPoolUsedCredits" + $3,
    "updatedAt" = now()
WHERE "userId" = $1 AND "utcMonth" = $2
`;

function toSafeNonNegativeInt(value: unknown, fallback = 0): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isSafeInteger(parsed) && parsed >= 0
    ? parsed
    : fallback;
}

function normalizePlanId(value: unknown, fallback: MembershipPlanId): MembershipPlanId {
  return value === "free" || value === "creator" || value === "pro" || value === "team"
    ? value
    : fallback;
}

function isAction(value: unknown): value is StudioAiActivityRewardAction {
  return value === "post" || value === "comment" || value === "review" || value === "helpful-feedback";
}

function parseUserLedgerRow(
  row: UserLedgerRow | undefined,
  fallbackPlanId: MembershipPlanId,
  fallbackBaseCredits: number,
): MonthlyUserLedgerState {
  if (!row) {
    return {
      planId: fallbackPlanId,
      baseMonthlyCredits: fallbackBaseCredits,
      activityEarnedCredits: 0,
      usedCredits: 0,
      gpuPoolUsedCredits: 0,
    };
  }
  return {
    planId: normalizePlanId(row.planId, fallbackPlanId),
    baseMonthlyCredits: toSafeNonNegativeInt(row.baseMonthlyCredits, fallbackBaseCredits),
    activityEarnedCredits: toSafeNonNegativeInt(row.activityEarnedCredits, 0),
    usedCredits: toSafeNonNegativeInt(row.usedCredits, 0),
    gpuPoolUsedCredits: toSafeNonNegativeInt(row.gpuPoolUsedCredits, 0),
  };
}

function parseDailyAggRows(rows: readonly DailyRewardAggRow[]): {
  readonly dailyActivityEarnedCredits: number;
  readonly dailyActionCounts: Record<StudioAiActivityRewardAction, number>;
} {
  const counts = createZeroDailyActionCounts();
  let earned = 0;
  for (const row of rows) {
    const actionEarned = toSafeNonNegativeInt(row.earnedCredits, 0);
    earned += actionEarned;
    if (isAction(row.action)) {
      counts[row.action] = toSafeNonNegativeInt(row.grantCount, 0);
    }
  }
  return { dailyActivityEarnedCredits: earned, dailyActionCounts: counts };
}

/**
 * PostgreSQL 영속 어댑터(마이그레이션 `0153_studio_ai_monthly_credits_ledger.sql` 전용).
 * 런타임 DDL은 실행하지 않으며, 모든 쓰기 연산은 짧은 트랜잭션 + 행 잠금으로 원자성을 보장한다.
 */
export class PostgresStudioAiMonthlyCreditsStore implements StudioAiMonthlyCreditsStore {
  constructor(private readonly pool: StudioAiMonthlyCreditsSqlPool) {}

  async getMonthlyState(input: GetMonthlyStateStoreInput): Promise<MonthlyCreditsStoreSnapshot> {
    const client = await this.pool.connect();
    try {
      const poolRes = await client.query<PoolUsageRow>(SELECT_POOL_SQL, [input.utcMonth]);
      const gpuPoolTotalUsedCredits = toSafeNonNegativeInt(poolRes.rows[0]?.totalUsedCredits, 0);
      if (!input.userId) {
        return {
          source: "postgres",
          userLedger: null,
          dailyActivityEarnedCredits: 0,
          dailyActionCounts: createZeroDailyActionCounts(),
          gpuPoolTotalUsedCredits,
        };
      }
      const [userRes, dailyRes] = await Promise.all([
        client.query<UserLedgerRow>(SELECT_USER_LEDGER_SQL, [input.userId, input.utcMonth]),
        client.query<DailyRewardAggRow>(SELECT_DAILY_REWARDS_SQL, [input.userId, input.utcDay]),
      ]);
      const daily = parseDailyAggRows(dailyRes.rows);
      return {
        source: "postgres",
        userLedger: parseUserLedgerRow(userRes.rows[0], input.planId, input.baseMonthlyCredits),
        dailyActivityEarnedCredits: daily.dailyActivityEarnedCredits,
        dailyActionCounts: daily.dailyActionCounts,
        gpuPoolTotalUsedCredits,
      };
    } finally {
      client.release();
    }
  }

  async grantActivityReward(
    input: GrantActivityRewardStoreInput,
  ): Promise<GrantActivityRewardStoreResult> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        `studio-ai-monthly-credits:${input.userId}`,
      ]);
      await client.query(UPSERT_USER_LEDGER_SQL, [
        input.userId,
        input.utcMonth,
        input.planId,
        input.baseMonthlyCredits,
      ]);
      const ledgerRes = await client.query<UserLedgerRow>(LOCK_USER_LEDGER_SQL, [
        input.userId,
        input.utcMonth,
      ]);
      const existingLedger = parseUserLedgerRow(
        ledgerRes.rows[0],
        input.planId,
        input.baseMonthlyCredits,
      );
      const existingRewardRes = await client.query<ExistingRewardRow>(SELECT_EXISTING_REWARD_SQL, [
        input.userId,
        input.idempotencyKey,
        input.action,
        input.referenceId,
      ]);
      const dailyRes = await client.query<DailyRewardAggRow>(SELECT_DAILY_REWARDS_SQL, [
        input.userId,
        input.utcDay,
      ]);
      const daily = parseDailyAggRows(dailyRes.rows);
      const poolRes = await client.query<PoolUsageRow>(SELECT_POOL_SQL, [input.utcMonth]);
      const gpuPoolTotalUsedCredits = toSafeNonNegativeInt(poolRes.rows[0]?.totalUsedCredits, 0);

      const baseSnapshot: MonthlyCreditsStoreSnapshot = {
        source: "postgres",
        userLedger: existingLedger,
        dailyActivityEarnedCredits: daily.dailyActivityEarnedCredits,
        dailyActionCounts: daily.dailyActionCounts,
        gpuPoolTotalUsedCredits,
      };

      if (existingRewardRes.rows[0]) {
        const originalCredits = toSafeNonNegativeInt(existingRewardRes.rows[0].creditsAwarded, 0);
        await client.query("COMMIT");
        return {
          granted: false,
          idempotentReplay: true,
          reasonCode: "IDEMPOTENT_REPLAY",
          creditsAwarded: 0,
          originalCreditsAwarded: originalCredits,
          snapshot: baseSnapshot,
        };
      }

      if (daily.dailyActionCounts[input.action] >= input.actionDailyGrantLimit) {
        await client.query("COMMIT");
        return {
          granted: false,
          idempotentReplay: false,
          reasonCode: "ACTION_DAILY_LIMIT_REACHED",
          creditsAwarded: 0,
          originalCreditsAwarded: 0,
          snapshot: baseSnapshot,
        };
      }

      const remainingDaily = Math.max(
        0,
        input.dailyActivityCreditCap - daily.dailyActivityEarnedCredits,
      );
      if (remainingDaily <= 0) {
        await client.query("COMMIT");
        return {
          granted: false,
          idempotentReplay: false,
          reasonCode: "DAILY_ACTIVITY_CREDIT_CAP_REACHED",
          creditsAwarded: 0,
          originalCreditsAwarded: 0,
          snapshot: baseSnapshot,
        };
      }

      const remainingMonthly = Math.max(
        0,
        input.monthlyActivityCreditCap - existingLedger.activityEarnedCredits,
      );
      if (remainingMonthly <= 0) {
        await client.query("COMMIT");
        return {
          granted: false,
          idempotentReplay: false,
          reasonCode: "MONTHLY_ACTIVITY_CREDIT_CAP_REACHED",
          creditsAwarded: 0,
          originalCreditsAwarded: 0,
          snapshot: baseSnapshot,
        };
      }

      const awarded = Math.min(input.rewardCredits, remainingDaily, remainingMonthly);
      await client.query(INSERT_REWARD_EVENT_SQL, [
        randomUUID(),
        input.userId,
        input.utcMonth,
        input.utcDay,
        input.action,
        input.referenceId,
        input.idempotencyKey,
        awarded,
      ]);
      await client.query(ADD_ACTIVITY_CREDITS_SQL, [input.userId, input.utcMonth, awarded]);
      await client.query("COMMIT");

      const updatedCounts = {
        ...daily.dailyActionCounts,
        [input.action]: daily.dailyActionCounts[input.action] + 1,
      };
      return {
        granted: true,
        idempotentReplay: false,
        reasonCode: "REWARD_GRANTED",
        creditsAwarded: awarded,
        originalCreditsAwarded: awarded,
        snapshot: {
          source: "postgres",
          userLedger: {
            ...existingLedger,
            activityEarnedCredits: existingLedger.activityEarnedCredits + awarded,
          },
          dailyActivityEarnedCredits: daily.dailyActivityEarnedCredits + awarded,
          dailyActionCounts: updatedCounts,
          gpuPoolTotalUsedCredits,
        },
      };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // 원 트랜잭션 오류를 보존한다.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async evaluateGpuBudget(
    input: EvaluateGpuBudgetStoreInput,
  ): Promise<EvaluateGpuBudgetStoreResult> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(UPSERT_POOL_SQL, [input.utcMonth, input.poolCapCredits]);
      const poolRes = await client.query<PoolUsageRow>(LOCK_POOL_SQL, [input.utcMonth]);
      const poolTotalUsed = toSafeNonNegativeInt(poolRes.rows[0]?.totalUsedCredits, 0);

      let userLedgerRow: UserLedgerRow | undefined;
      if (input.consume) {
        await client.query(UPSERT_USER_LEDGER_SQL, [
          input.userId,
          input.utcMonth,
          input.planId,
          input.baseMonthlyCredits,
        ]);
        const lockedUser = await client.query<UserLedgerRow>(LOCK_USER_LEDGER_SQL, [
          input.userId,
          input.utcMonth,
        ]);
        userLedgerRow = lockedUser.rows[0];
      } else {
        const readUser = await client.query<UserLedgerRow>(SELECT_USER_LEDGER_SQL, [
          input.userId,
          input.utcMonth,
        ]);
        userLedgerRow = readUser.rows[0];
      }

      const dailyRes = await client.query<DailyRewardAggRow>(SELECT_DAILY_REWARDS_SQL, [
        input.userId,
        input.utcDay,
      ]);
      const daily = parseDailyAggRows(dailyRes.rows);
      const userLedger = parseUserLedgerRow(userLedgerRow, input.planId, input.baseMonthlyCredits);

      const snapshotBefore: MonthlyCreditsStoreSnapshot = {
        source: "postgres",
        userLedger,
        dailyActivityEarnedCredits: daily.dailyActivityEarnedCredits,
        dailyActionCounts: daily.dailyActionCounts,
        gpuPoolTotalUsedCredits: poolTotalUsed,
      };

      const userTotalCredits = userLedger.baseMonthlyCredits + userLedger.activityEarnedCredits;

      if (userLedger.gpuPoolUsedCredits + input.requestedUnits > input.singleUserMaxGpuCredits) {
        await client.query("COMMIT");
        return {
          allowed: false,
          consumed: false,
          reasonCode: "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED",
          snapshotBefore,
          snapshotAfter: snapshotBefore,
        };
      }

      if (poolTotalUsed + input.requestedUnits > input.poolCapCredits) {
        await client.query("COMMIT");
        return {
          allowed: false,
          consumed: false,
          reasonCode: "SHARED_GPU_POOL_EXHAUSTED",
          snapshotBefore,
          snapshotAfter: snapshotBefore,
        };
      }

      if (userLedger.usedCredits + input.requestedUnits > userTotalCredits) {
        await client.query("COMMIT");
        return {
          allowed: false,
          consumed: false,
          reasonCode: "MONTHLY_CREDITS_EXHAUSTED",
          snapshotBefore,
          snapshotAfter: snapshotBefore,
        };
      }

      if (!input.consume) {
        await client.query("COMMIT");
        return {
          allowed: true,
          consumed: false,
          reasonCode: "ALLOWED",
          snapshotBefore,
          snapshotAfter: snapshotBefore,
        };
      }

      await client.query(ADD_POOL_USAGE_SQL, [input.utcMonth, input.requestedUnits]);
      await client.query(ADD_USER_GPU_USAGE_SQL, [
        input.userId,
        input.utcMonth,
        input.requestedUnits,
      ]);
      await client.query("COMMIT");

      const snapshotAfter: MonthlyCreditsStoreSnapshot = {
        source: "postgres",
        userLedger: {
          ...userLedger,
          usedCredits: userLedger.usedCredits + input.requestedUnits,
          gpuPoolUsedCredits: userLedger.gpuPoolUsedCredits + input.requestedUnits,
        },
        dailyActivityEarnedCredits: daily.dailyActivityEarnedCredits,
        dailyActionCounts: daily.dailyActionCounts,
        gpuPoolTotalUsedCredits: poolTotalUsed + input.requestedUnits,
      };
      return {
        allowed: true,
        consumed: true,
        reasonCode: "ALLOWED",
        snapshotBefore,
        snapshotAfter,
      };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // 원 트랜잭션 오류를 보존한다.
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
