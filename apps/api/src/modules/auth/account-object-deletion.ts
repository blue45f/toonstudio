import { Inject, Injectable, Logger, Optional, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";

import { dbPool } from "../../platform/database";
import {
  LocatedPrivateObjectReferenceSchema,
  PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION,
} from "../../platform/adapters/private-object-storage/private-object-storage.contract";
import {
  PRIVATE_OBJECT_STORAGE_PORT,
  type PrivateObjectStoragePort,
} from "../../platform/adapters/private-object-storage/private-object-storage.port";
import {
  ACCOUNT_OBJECT_SOURCES,
  accountObjectSource,
  type AccountObjectSourceKind,
} from "./account-object-deletion-inventory";

/**
 * 계정 삭제 오브젝트 스토리지 삭제 큐 1단계(derived/export·첨부).
 *
 * 등록은 탈퇴 tombstone 트랜잭션 안에서 스냅샷으로 남긴다. 행이
 * cascade로 사라진 뒤에도 객체 주소를 잃지 않기 위해서다.
 * 워커는 최소 24시간(서명 URL 최대 수명) 유예 뒤, 원격 삭제 직전에
 * 전 출처 활성 참조를 다시 세어 0건일 때만 지운다. 참조가 남아 있으면
 * 시도 횟수를 소모하지 않고 미룬다. 구매자 소장본·팀 공동 소유·익명화
 * 보관 작품의 객체는 참조가 남아 있는 동안 보존된다.
 * source purpose는 blocked로만 등록되고 워커가 클레임하지 않는다.
 */

type Query = <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => Promise<{ rows: T[] }>;

const defaultQuery: Query = async <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => dbPool.query<T>(text, [...params]);

export const ACCOUNT_OBJECT_DELETION_MAX_ATTEMPTS = 8;
/** 서명 읽기 URL 최대 수명(24시간)만큼의 최소 유예. */
export const ACCOUNT_OBJECT_DELETION_GRACE_HOURS = 24;

async function tableExists(query: Query, table: string): Promise<boolean> {
  const result = await query<{ present: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS present`,
    [`public.${table}`],
  );
  return result.rows[0]?.present === true;
}

async function existingTables(
  query: Query,
  tables: readonly string[],
): Promise<ReadonlySet<string>> {
  const present = new Set<string>();
  for (const table of new Set(tables)) {
    if (await tableExists(query, table)) present.add(table);
  }
  return present;
}

/**
 * 탈퇴 트랜잭션 안에서 호출한다. 큐 테이블이 없는 환경(마이그레이션
 * 미적용)에서는 건너뛰어 탈퇴 자체를 막지 않되, 등록 쿼리 실패는
 * 삼키지 않는다. 호출자 트랜잭션이 롤백되면 큐 행도 함께 사라진다.
 */
export async function registerAccountObjectDeletionJobs(
  query: Query,
  userId: string,
): Promise<number> {
  if (!(await tableExists(query, "account_object_deletion_job"))) return 0;
  const present = await existingTables(
    query,
    ACCOUNT_OBJECT_SOURCES.flatMap((source) => source.requiredTables),
  );
  let registeredSources = 0;
  for (const source of ACCOUNT_OBJECT_SOURCES) {
    if (!source.registerSql) continue;
    if (!source.requiredTables.every((table) => present.has(table))) continue;
    await query(source.registerSql, [userId]);
    registeredSources += 1;
  }
  return registeredSources;
}

interface JobRow extends Record<string, unknown> {
  id: string;
  userId: string;
  sourceKind: AccountObjectSourceKind;
  sourceId: string;
  providerId: string;
  purpose: string;
  objectPath: string;
  digest: string;
  byteLength: number | string;
  contentType: string;
  attempts: number;
  deleteToken: string | null;
}

export interface AccountObjectDeletionResult {
  readonly claimed: number;
  readonly done: number;
  readonly deferred: number;
  readonly blocked: number;
  readonly failed: number;
}

async function markJob(
  query: Query,
  job: JobRow,
  update: {
    readonly state: "pending" | "blocked" | "done" | "failed";
    readonly errorCode: string | null;
    readonly nextAttemptSql?: string;
    readonly refundAttempt?: boolean;
    readonly clearToken?: boolean;
  },
): Promise<void> {
  await query(
    `UPDATE public.account_object_deletion_job
        SET state = $2,
            "lastErrorCode" = $3,
            "nextAttemptAt" = ${update.nextAttemptSql ?? "NULL"},
            attempts = ${update.refundAttempt ? "GREATEST(attempts - 1, 0)" : "attempts"},
            "deleteToken" = ${update.clearToken ? "NULL" : '"deleteToken"'},
            "updatedAt" = clock_timestamp()
      WHERE id = $1 AND state = 'running'`,
    [job.id, update.state, update.errorCode],
  );
}

function deferSql(hours: number): string {
  return `clock_timestamp() + interval '${hours} hours'`;
}

/** 지수 백오프: 5분에서 시작해 시도마다 두 배, 최대 24시간. */
function backoffSql(attempts: number): string {
  const minutes = Math.min(24 * 60, 5 * 2 ** Math.max(0, attempts - 1));
  return `clock_timestamp() + interval '${minutes} minutes'`;
}

async function countActiveReferences(
  query: Query,
  job: JobRow,
  present: ReadonlySet<string>,
): Promise<number> {
  const fragments = ACCOUNT_OBJECT_SOURCES
    .filter((source) => source.referenceCountSql)
    .filter((source) =>
      source.requiredTables.every((table) => present.has(table)),
    )
    .map((source) => source.referenceCountSql as string);
  if (fragments.length === 0) return 0;
  const result = await query<{ count: number | string }>(
    `SELECT (${fragments.join(" + ")})::bigint AS count`,
    [job.providerId, job.purpose, job.digest, job.objectPath, job.sourceKind, job.sourceId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

const RETIRE_OWN_TABLES: Partial<Record<AccountObjectSourceKind, string>> = {
  review_voice_note: "studio_review_voice_note",
  recording_booth_asset: "studio_recording_booth_asset",
  episode_voice_commentary: "production_episode_voice_commentary",
};

async function retireOwnReference(
  query: Query,
  job: JobRow,
  present: ReadonlySet<string>,
): Promise<void> {
  const table = RETIRE_OWN_TABLES[job.sourceKind];
  if (!table || !present.has(table)) return;
  await query(
    `UPDATE public.${table}
        SET "deletedAt" = clock_timestamp(),
            "deleteOperationId" = 'account-deletion:' || $3
      WHERE id = $1 AND "authorUserId" = $2 AND "deletedAt" IS NULL`,
    [job.sourceId, job.userId, job.id],
  );
}

type AttachmentOutcome = "done" | "deferred";

async function transitionAttachment(
  query: Query,
  job: JobRow,
  present: ReadonlySet<string>,
): Promise<AttachmentOutcome> {
  const community = job.sourceKind === "community_attachment";
  const table = community
    ? "community_post_attachment"
    : "creator_marketplace_review_attachment";
  if (!present.has(table)) return "done";
  const rows = await query<{ state: string }>(
    `SELECT state FROM public.${table} WHERE id = $1 AND "ownerId" = $2`,
    [job.sourceId, job.userId],
  );
  const state = rows.rows[0]?.state;
  if (state === undefined || state === "deleted") return "done";
  if (state !== "deleting") {
    // 결합을 풀어야 기존 정리 루프(claimCleanup)가 행을 집는다.
    // 원격 삭제 자체는 그 루프가 lease 토큰으로 수행한다.
    const unbind = community
      ? `"postId" = NULL`
      : `"reviewId" = NULL`;
    await query(
      `UPDATE public.${table}
          SET state = 'deleting', ${unbind},
              "leaseToken" = NULL, "leaseExpiresAt" = NULL,
              "cleanupAt" = clock_timestamp(),
              "updatedAt" = clock_timestamp()
        WHERE id = $1 AND "ownerId" = $2
          AND state IN ('reserved', 'uploading', 'ready')`,
      [job.sourceId, job.userId],
    );
  }
  return "deferred";
}

function isAlreadyAbsent(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as Record<string, unknown>;
  return record.status === 404
    || record.statusCode === 404
    || (typeof record.code === "string" && record.code.includes("NOT_FOUND"));
}

async function finalizeDeletedObject(
  query: Query,
  job: JobRow,
  present: ReadonlySet<string>,
): Promise<void> {
  if (present.has("creator_asset_storage_object")) {
    await query(
      `UPDATE public.creator_asset_storage_object
          SET state = 'deleted', "deleteToken" = NULL,
              "deletedAt" = clock_timestamp(),
              "updatedAt" = clock_timestamp()
        WHERE purpose = $1 AND digest = $2 AND "providerId" = $3
          AND "objectPath" = $4 AND state = 'deleting'
          AND "deleteToken" = $5`,
      [job.purpose, job.digest, job.providerId, job.objectPath, job.deleteToken],
    );
  }
  if (job.sourceKind === "storage_replica" && present.has("creator_asset_storage_replica")) {
    await query(
      `UPDATE public.creator_asset_storage_replica
          SET state = 'deleted', "deletedAt" = clock_timestamp(),
              "updatedAt" = clock_timestamp()
        WHERE purpose = $1 AND "objectDigest" = $2 AND "providerId" = $3
          AND "objectPath" = $4 AND state IN ('active', 'deleting')`,
      [job.purpose, job.digest, job.providerId, job.objectPath],
    );
  }
}

export async function runAccountObjectDeletion(
  query: Query = defaultQuery,
  storage: PrivateObjectStoragePort | null = null,
  limit = 20,
): Promise<AccountObjectDeletionResult> {
  const empty = { claimed: 0, done: 0, deferred: 0, blocked: 0, failed: 0 };
  if (!(await tableExists(query, "account_object_deletion_job"))) return empty;
  const boundedLimit = Math.min(100, Math.max(1, Math.floor(limit) || 20));
  const claimed = await query<JobRow>(
    `WITH due AS (
       SELECT id
         FROM public.account_object_deletion_job
        WHERE purpose <> 'source'
          AND attempts < ${ACCOUNT_OBJECT_DELETION_MAX_ATTEMPTS}
          AND "createdAt" <= clock_timestamp()
                - interval '${ACCOUNT_OBJECT_DELETION_GRACE_HOURS} hours'
          AND (
            (state IN ('pending', 'failed')
              AND ("nextAttemptAt" IS NULL
                OR "nextAttemptAt" <= clock_timestamp()))
            OR (state = 'running'
              AND "updatedAt" < clock_timestamp() - interval '1 hour')
          )
        ORDER BY "nextAttemptAt" NULLS FIRST, "createdAt"
        LIMIT $1
        FOR UPDATE SKIP LOCKED
     )
     UPDATE public.account_object_deletion_job job
        SET state = 'running',
            attempts = job.attempts + 1,
            "deleteToken" = gen_random_uuid()::text,
            "updatedAt" = clock_timestamp()
       FROM due
      WHERE job.id = due.id
     RETURNING job.id, job."userId", job."sourceKind", job."sourceId",
               job."providerId", job.purpose, job."objectPath", job.digest,
               job."byteLength", job."contentType", job.attempts,
               job."deleteToken"`,
    [boundedLimit],
  );
  if (claimed.rows.length === 0) return empty;
  const present = await existingTables(query, [
    ...ACCOUNT_OBJECT_SOURCES.flatMap((source) => source.requiredTables),
    "creator_asset_storage_object",
    "creator_asset_storage_replica",
  ]);

  let done = 0;
  let deferred = 0;
  let blocked = 0;
  let failed = 0;
  for (const job of claimed.rows) {
    try {
      // 클레임이 source를 제외하지만, 상태가 어긋난 행이 들어와도
      // 원격 호출 없이 blocked로 되돌리는 이중 방어.
      if (job.purpose === "source") {
        await markJob(query, job, {
          state: "blocked",
          errorCode: "awaiting_source_erasure_policy",
          refundAttempt: true,
          clearToken: true,
        });
        blocked += 1;
        continue;
      }
      const source = accountObjectSource(job.sourceKind);
      if (!source || source.retirementMode === "blocked") {
        await markJob(query, job, {
          state: "blocked",
          errorCode: source?.blockedReason ?? "unknown_source_kind",
          refundAttempt: true,
          clearToken: true,
        });
        blocked += 1;
        continue;
      }
      if (source.retirementMode === "attachment_cleanup") {
        const outcome = await transitionAttachment(query, job, present);
        if (outcome === "done") {
          await markJob(query, job, {
            state: "done", errorCode: null, clearToken: true,
          });
          done += 1;
        } else {
          await markJob(query, job, {
            state: "pending",
            errorCode: "attachment_cleanup_pending",
            nextAttemptSql: deferSql(1),
            refundAttempt: true,
            clearToken: true,
          });
          deferred += 1;
        }
        continue;
      }
      if (source.retirementMode === "retire_own_reference") {
        await retireOwnReference(query, job, present);
      }
      const references = await countActiveReferences(query, job, present);
      if (references > 0) {
        await markJob(query, job, {
          state: "pending",
          errorCode: "reference_retained",
          nextAttemptSql: deferSql(24 * 7),
          refundAttempt: true,
          clearToken: true,
        });
        deferred += 1;
        continue;
      }
      const object = LocatedPrivateObjectReferenceSchema.safeParse({
        contractVersion: PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION,
        providerId: job.providerId,
        purpose: job.purpose,
        digest: job.digest,
        objectPath: job.objectPath,
        byteLength: Number(job.byteLength),
        contentType: job.contentType,
      });
      if (!object.success) {
        await markJob(query, job, {
          state: "blocked",
          errorCode: "invalid_object_reference",
          refundAttempt: true,
          clearToken: true,
        });
        blocked += 1;
        continue;
      }
      if (!storage) {
        throw Object.assign(new Error("storage not configured"), {
          code: "PROVIDER_NOT_CONFIGURED",
        });
      }
      // 원장 행이 있으면 deleting+토큰으로 전이해 새 참조 등록을 막는다.
      // 크래시 후 재실행에서는 이전 토큰을 이번 토큰으로 이어받는다.
      if (present.has("creator_asset_storage_object")) {
        await query(
          `UPDATE public.creator_asset_storage_object
              SET state = 'deleting', "deleteToken" = $5,
                  "updatedAt" = clock_timestamp()
            WHERE purpose = $1 AND digest = $2 AND "providerId" = $3
              AND "objectPath" = $4 AND state IN ('active', 'deleting')`,
          [job.purpose, job.digest, job.providerId, job.objectPath, job.deleteToken],
        );
      }
      try {
        await storage.deleteGeneratedObject({ object: object.data });
      } catch (error) {
        // 이미 없는 객체(404)는 크래시 복구 포함 성공으로 본다.
        if (!isAlreadyAbsent(error)) throw error;
      }
      await finalizeDeletedObject(query, job, present);
      await markJob(query, job, {
        state: "done", errorCode: null, clearToken: true,
      });
      done += 1;
    } catch {
      failed += 1;
      const exhausted = job.attempts >= ACCOUNT_OBJECT_DELETION_MAX_ATTEMPTS;
      await markJob(query, job, {
        state: exhausted ? "blocked" : "failed",
        errorCode: "remote_delete_failed",
        nextAttemptSql: exhausted ? undefined : backoffSql(job.attempts),
      }).catch(() => undefined);
      if (exhausted) blocked += 1;
    }
  }
  return { claimed: claimed.rows.length, done, deferred, blocked, failed };
}

export interface AccountObjectDeletionJobSummary {
  readonly id: string;
  readonly userId: string;
  readonly sourceKind: string;
  readonly purpose: string;
  readonly state: string;
  readonly attempts: number;
  readonly lastErrorCode: string | null;
  readonly nextAttemptAt: string | null;
  readonly updatedAt: string | null;
}

interface SummaryRow extends Record<string, unknown> {
  id: string;
  userId: string;
  sourceKind: string;
  purpose: string;
  state: string;
  attempts: number;
  lastErrorCode: string | null;
  nextAttemptAt: string | Date | null;
  updatedAt: string | Date | null;
}

function summaryTime(value: string | Date | null): string | null {
  return value instanceof Date ? value.toISOString() : value;
}

/** 관리자 관측용 오브젝트 큐 상태. 객체 주소·digest는 담지 않는다. */
export async function listAccountObjectDeletionJobs(
  query: Query = defaultQuery,
  limit = 100,
): Promise<{
  readonly counts: Readonly<Record<string, number>>;
  readonly items: readonly AccountObjectDeletionJobSummary[];
}> {
  if (!(await tableExists(query, "account_object_deletion_job"))) {
    return { counts: {}, items: [] };
  }
  const boundedLimit = Math.min(500, Math.max(1, Math.floor(limit) || 100));
  const counts = await query<{ state: string; count: number | string }>(
    `SELECT state, count(*)::bigint AS count
       FROM public.account_object_deletion_job GROUP BY state`,
    [],
  );
  const result = await query<SummaryRow>(
    `SELECT id, "userId", "sourceKind", purpose, state, attempts,
            "lastErrorCode", "nextAttemptAt", "updatedAt"
       FROM public.account_object_deletion_job
      ORDER BY "updatedAt" DESC
      LIMIT $1`,
    [boundedLimit],
  );
  return {
    counts: Object.fromEntries(
      counts.rows.map((row) => [row.state, Number(row.count)]),
    ),
    items: result.rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      sourceKind: row.sourceKind,
      purpose: row.purpose,
      state: row.state,
      attempts: row.attempts,
      lastErrorCode: row.lastErrorCode,
      nextAttemptAt: summaryTime(row.nextAttemptAt),
      updatedAt: summaryTime(row.updatedAt),
    })),
  };
}

/**
 * 막힌 오브젝트 작업을 다시 대기 상태로 돌린다. source 작업과 정책
 * blocked 사유는 재큐잉으로 풀리지 않는다.
 */
export async function requeueAccountObjectDeletionJobs(
  userId: string,
  query: Query = defaultQuery,
): Promise<number> {
  if (!(await tableExists(query, "account_object_deletion_job"))) return 0;
  const result = await query<{ id: string }>(
    `UPDATE public.account_object_deletion_job
        SET state = 'pending', attempts = 0, "lastErrorCode" = NULL,
            "nextAttemptAt" = clock_timestamp(),
            "updatedAt" = clock_timestamp()
      WHERE "userId" = $1 AND purpose <> 'source'
        AND state IN ('blocked', 'failed')
        AND COALESCE("lastErrorCode", '') NOT LIKE 'awaiting_%'
      RETURNING id`,
    [userId],
  );
  return result.rows.length;
}

@Injectable()
export class AccountObjectDeletionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AccountObjectDeletionWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;

  constructor(
    @Optional()
    @Inject(PRIVATE_OBJECT_STORAGE_PORT)
    private readonly storage: PrivateObjectStoragePort | null = null,
  ) {}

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
      const result = await runAccountObjectDeletion(defaultQuery, this.storage);
      if (result.claimed > 0) {
        this.logger.log({
          event: "auth.account-object-deletion.completed",
          claimed: result.claimed,
          done: result.done,
          deferred: result.deferred,
          blocked: result.blocked,
          failed: result.failed,
        });
      }
    } catch {
      this.logger.warn({ event: "auth.account-object-deletion.unavailable" });
    } finally {
      this.running = false;
    }
  }
}
