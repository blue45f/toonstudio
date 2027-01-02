import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";

import { dbPool } from "../../platform/database";

/**
 * 계정 삭제 파기 작업의 안전한 앞 단계.
 *
 * 분류표(docs/operations/account-deletion-classification.md, 초안)가 확정되기
 * 전에는 즉시 삭제 잔존물과 사적 데이터만 지우고, 오브젝트 스토리지·법정
 * 보관·사용자 행 하드 삭제는 건드리지 않는다. 그 단계까지 끝난 작업은
 * done이 아니라 blocked(awaiting_classification)로 남겨 완료로 오인하지 않는다.
 */

type Query = <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => Promise<{ rows: T[] }>;

const defaultQuery: Query = async <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => dbPool.query<T>(text, [...params]);

export interface AccountDeletionPurgeResult {
  readonly claimed: number;
  readonly blocked: number;
  readonly failed: number;
}

const CORE_DELETES = [
  `DELETE FROM public.account WHERE "userId" = $1`,
  `DELETE FROM public.session WHERE "userId" = $1`,
  `DELETE FROM public.personal_cloud_connection WHERE "userId" = $1`,
  `DELETE FROM public."verificationToken"
     WHERE identifier IN ('verify-email:' || $1, 'reset-password:' || $1)`,
  `DELETE FROM public.rating WHERE "userId" = $1`,
  `DELETE FROM public.read WHERE "userId" = $1`,
  `DELETE FROM public.subscription WHERE "userId" = $1`,
  `DELETE FROM public.collection WHERE "userId" = $1`,
  `DELETE FROM public.creator_collection_item WHERE "userId" = $1`,
  `DELETE FROM public.creator_collaboration_preference WHERE "userId" = $1`,
  `DELETE FROM public.creator_business_profile WHERE "userId" = $1`,
] as const;

const OPTIONAL_DELETES = [
  {
    table: "character_chat_profile",
    sql: `DELETE FROM public.character_chat_profile WHERE "ownerId" = $1`,
  },
  {
    table: "character_chat_profile_tombstone",
    sql: `DELETE FROM public.character_chat_profile_tombstone WHERE "ownerId" = $1`,
  },
  {
    table: "developer_api_usage",
    sql: `DELETE FROM public.developer_api_usage WHERE user_id = $1`,
  },
  {
    table: "developer_api_key",
    sql: `DELETE FROM public.developer_api_key WHERE user_id = $1`,
  },
] as const;

async function tableExists(query: Query, table: string): Promise<boolean> {
  const result = await query<{ present: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS present`,
    [`public.${table}`],
  );
  return result.rows[0]?.present === true;
}

async function markJob(
  query: Query,
  userId: string,
  status: "blocked" | "failed",
  errorCode: string,
): Promise<void> {
  await query(
    `UPDATE public.account_deletion_job
        SET status = $2, "lastErrorCode" = $3, "updatedAt" = clock_timestamp()
      WHERE "userId" = $1`,
    [userId, status, errorCode],
  );
}

export async function runAccountDeletionPurge(
  query: Query = defaultQuery,
  limit = 20,
): Promise<AccountDeletionPurgeResult> {
  if (!(await tableExists(query, "account_deletion_job"))) {
    return { claimed: 0, blocked: 0, failed: 0 };
  }
  const boundedLimit = Math.min(100, Math.max(1, Math.floor(limit) || 20));
  const claimed = await query<{ userId: string; attempts: number }>(
    `WITH due AS (
       SELECT "userId"
         FROM public.account_deletion_job
        WHERE "purgeAfter" <= clock_timestamp()
          AND attempts < 5
          AND (
            status IN ('pending', 'failed')
            OR (status = 'running' AND "updatedAt" < clock_timestamp() - interval '1 hour')
          )
        ORDER BY "purgeAfter", "requestedAt"
        LIMIT $1
        FOR UPDATE SKIP LOCKED
     )
     UPDATE public.account_deletion_job job
        SET status = 'running',
            attempts = job.attempts + 1,
            "updatedAt" = clock_timestamp()
       FROM due
      WHERE job."userId" = due."userId"
     RETURNING job."userId", job.attempts`,
    [boundedLimit],
  );

  let blocked = 0;
  let failed = 0;
  for (const job of claimed.rows) {
    try {
      const user = await query<{ status: string }>(
        `SELECT status FROM public."user" WHERE id = $1`,
        [job.userId],
      );
      if (user.rows[0]?.status !== "deleted") {
        await markJob(query, job.userId, "blocked", "user_not_deleted");
        blocked += 1;
        continue;
      }
      for (const sql of CORE_DELETES) await query(sql, [job.userId]);
      for (const optional of OPTIONAL_DELETES) {
        if (await tableExists(query, optional.table)) {
          await query(optional.sql, [job.userId]);
        }
      }
      await markJob(query, job.userId, "blocked", "awaiting_classification");
      blocked += 1;
    } catch {
      failed += 1;
      await markJob(
        query,
        job.userId,
        job.attempts >= 5 ? "blocked" : "failed",
        "purge_stage_failed",
      ).catch(() => undefined);
    }
  }
  return { claimed: claimed.rows.length, blocked, failed };
}

@Injectable()
export class AccountDeletionPurgeWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AccountDeletionPurgeWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;

  onModuleInit(): void {
    void this.run();
    this.timer = setInterval(() => { void this.run(); }, 3_600_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const result = await runAccountDeletionPurge();
      if (result.claimed > 0) {
        this.logger.log({
          event: "auth.account-deletion-purge.completed",
          claimed: result.claimed,
          blocked: result.blocked,
          failed: result.failed,
        });
      }
    } catch {
      this.logger.warn({
        event: "auth.account-deletion-purge.unavailable",
      });
    } finally {
      this.running = false;
    }
  }
}
