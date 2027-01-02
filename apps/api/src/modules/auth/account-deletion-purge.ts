import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";

import { dbPool } from "../../platform/database";

/**
 * 계정 삭제 파기 작업의 안전한 앞 단계.
 *
 * 분류표(docs/operations/account-deletion-classification.md)가 확정되기
 * 전에는 즉시 삭제 잔존물·사적 데이터·익명화 스냅샷만 정리하고,
 * 오브젝트 스토리지·법정 보관·사용자 행 하드 삭제는 건드리지 않는다.
 * 그 단계까지 끝난 작업은 done이 아니라
 * blocked(awaiting_classification)로 남겨 완료로 오인하지 않는다.
 * blocked로 남기는 이유는 증거성 항목(신고 evidenceSnapshot, 모더레이션
 * publisherIdSnapshot, admin_audit_logs)의 보관 기간이 아직 분류로
 * 확정되지 않았기 때문이다. 그 항목들은 여기서 스크럽하지 않는다.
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

/**
 * 익명화 스냅샷 스크럽 목록.
 *
 * 탈퇴 시 사용자 행은 tombstone으로 익명화되지만, 다른 테이블에 복사된
 * 이름·연락 이메일 스냅샷은 그대로 남는다. 아래 목록은 본인 행만
 * 플레이스홀더로 바꾸거나 지우는 즉시 스크럽 대상이다. 전부 멱등하게
 * 작성해 재실행해도 결과가 같고, 테이블이 없는 환경에서는 건너뛴다.
 *
 * 증거성 항목은 일부러 넣지 않는다: 신고 기록의 evidenceSnapshot
 * (member_message_report), 모더레이션 결정의 publisherIdSnapshot과
 * 신고의 packagePublisherIdSnapshot
 * (creator_marketplace_package_moderation 계열), admin_audit_logs의
 * adminId·adminEmail·details는 보관 기간 분류가 확정된 뒤 스크럽한다.
 * 그 분류가 끝나기 전까지 작업은 blocked(awaiting_classification)로
 * 남는다.
 */
const DELETED_USER_NAME = "탈퇴한 사용자";

const SNAPSHOT_SCRUBS = [
  {
    // 표시 이름·소개·정산 핸들(payoutHandle)을 담은 본인 프로필 행 삭제.
    table: "creator_profile",
    sql: `DELETE FROM public.creator_profile WHERE "userId" = $1`,
  },
  {
    // reviewerName은 NOT NULL + 길이 검사라 플레이스홀더로 바꾼다.
    // 게스트 피드백은 reviewerUserId가 NULL이라 건드리지 않는다.
    table: "creator_work_review_feedback",
    sql: `UPDATE public.creator_work_review_feedback
             SET "reviewerName" = '${DELETED_USER_NAME}'
           WHERE "reviewerUserId" = $1
             AND "reviewerName" <> '${DELETED_USER_NAME}'`,
  },
  {
    table: "production_stage_gate",
    sql: `UPDATE public.production_stage_gate
             SET lead_reviewer_name = '${DELETED_USER_NAME}'
           WHERE lead_reviewer_id = $1
             AND lead_reviewer_name <> '${DELETED_USER_NAME}'`,
  },
  {
    table: "production_stage_gate_round",
    sql: `UPDATE public.production_stage_gate_round
             SET submitted_by_name = '${DELETED_USER_NAME}'
           WHERE submitted_by_id = $1
             AND submitted_by_name <> '${DELETED_USER_NAME}'`,
  },
  {
    table: "production_stage_gate_decision",
    sql: `UPDATE public.production_stage_gate_decision
             SET reviewer_name = '${DELETED_USER_NAME}'
           WHERE reviewer_id = $1
             AND reviewer_name <> '${DELETED_USER_NAME}'`,
  },
  {
    // creatorName은 NOT NULL이라 플레이스홀더로 바꾼다.
    table: "studio_space_poll",
    sql: `UPDATE public.studio_space_poll
             SET "creatorName" = '${DELETED_USER_NAME}'
           WHERE "createdBy" = $1
             AND "creatorName" <> '${DELETED_USER_NAME}'`,
  },
  {
    // voterName은 nullable이라 비운다. 투표 자체는 집계로 남는다.
    table: "studio_space_poll_vote",
    sql: `UPDATE public.studio_space_poll_vote
             SET "voterName" = NULL
           WHERE "voterId" = $1 AND "voterName" IS NOT NULL`,
  },
  {
    // contactEmail은 NOT NULL(길이 검사 없음)이라 빈 값으로 비운다.
    // 제안 기록 자체는 상대 창작자의 업무 기록이라 남긴다.
    table: "creator_ip_proposal",
    sql: `UPDATE public.creator_ip_proposal
             SET "contactEmail" = ''
           WHERE "senderId" = $1 AND "contactEmail" <> ''`,
  },
  {
    // contactEmail이 NOT NULL + 길이 3자 이상 검사라 null·빈 값으로
    // 비울 수 없다. 비공개 지원 제안이라 본인 행을 삭제한다.
    table: "creator_support_offer",
    sql: `DELETE FROM public.creator_support_offer WHERE "supporterId" = $1`,
  },
  {
    // contactEmail은 NOT NULL DEFAULT ''라 빈 값으로 비운다. 기관 행을
    // 지우면 반·과제까지 cascade로 사라지므로 행은 남긴다.
    table: "education_institution",
    sql: `UPDATE public.education_institution
             SET "contactEmail" = ''
           WHERE "ownerId" = $1 AND "contactEmail" <> ''`,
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

/**
 * 혼자 쓰는 조직 정리. 다른 구성원이 있거나 조직 풀 잔액·예약이 남아 있으면
 * 건드리지 않는다. 원장 보관 정책이 확정되기 전 잔액 있는 조직을 지우면
 * 정산 근거가 사라지기 때문이다. 조직 행 삭제는 구성원·초대·연결·공지·
 * 영수증·세계관·풀 계정을 FK cascade로 함께 정리한다.
 */
async function deleteSoleMemberOrganizations(query: Query, userId: string): Promise<void> {
  if (!(await tableExists(query, "production_organization"))) return;
  const guards: string[] = [];
  if (await tableExists(query, "organization_credit_account")) {
    guards.push(`AND NOT EXISTS (
         SELECT 1 FROM public.organization_credit_account pool
          WHERE pool.organization_id = organization.id
            AND (pool.available_amount > 0 OR pool.reserved_amount > 0)
       )`);
  }
  // 조직 행 삭제는 FK cascade로 팀 구독·청구·SSO 기록까지 지운다.
  // 법정·정산 보관 범위가 확정되기 전에는 그런 기록이 있는 조직을 남긴다.
  const recordTables: readonly (readonly [string, string])[] = [
    ["team_subscription", '"organizationId"'],
    ["team_subscription_charge", '"organizationId"'],
    ["organization_sso_provider", "organization_id"],
  ];
  for (const [table, organizationColumn] of recordTables) {
    if (await tableExists(query, table)) {
      guards.push(`AND NOT EXISTS (
         SELECT 1 FROM public."${table}" record
          WHERE record.${organizationColumn} = organization.id
       )`);
    }
  }
  await query(
    `DELETE FROM public.production_organization organization
      WHERE organization.owner_user_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM public.production_organization_member member
           WHERE member.organization_id = organization.id
             AND member.user_id <> $1
        )
        ${guards.join("\n        ")}`,
    [userId],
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
      for (const scrub of SNAPSHOT_SCRUBS) {
        if (await tableExists(query, scrub.table)) {
          await query(scrub.sql, [job.userId]);
        }
      }
      await deleteSoleMemberOrganizations(query, job.userId);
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

export interface AccountDeletionJobSummary {
  readonly userId: string;
  readonly status: string;
  readonly attempts: number;
  readonly lastErrorCode: string | null;
  readonly requestedAt: string | null;
  readonly purgeAfter: string | null;
  readonly updatedAt: string | null;
}

interface JobRow extends Record<string, unknown> {
  userId: string;
  status: string;
  attempts: number;
  lastErrorCode: string | null;
  requestedAt: string | Date | null;
  purgeAfter: string | Date | null;
  updatedAt: string | Date | null;
}

function jobTime(value: string | Date | null): string | null {
  return value instanceof Date ? value.toISOString() : value;
}

/** 관리자 관측용 파기 작업 목록. 개인정보는 담지 않는다. */
export async function listAccountDeletionJobs(
  query: Query = defaultQuery,
  limit = 100,
): Promise<readonly AccountDeletionJobSummary[]> {
  if (!(await tableExists(query, "account_deletion_job"))) return [];
  const boundedLimit = Math.min(500, Math.max(1, Math.floor(limit) || 100));
  const result = await query<JobRow>(
    `SELECT "userId", status, attempts, "lastErrorCode",
            "requestedAt", "purgeAfter", "updatedAt"
       FROM public.account_deletion_job
      ORDER BY "updatedAt" DESC
      LIMIT $1`,
    [boundedLimit],
  );
  return result.rows.map((row) => ({
    userId: row.userId,
    status: row.status,
    attempts: row.attempts,
    lastErrorCode: row.lastErrorCode,
    requestedAt: jobTime(row.requestedAt),
    purgeAfter: jobTime(row.purgeAfter),
    updatedAt: jobTime(row.updatedAt),
  }));
}

/**
 * 막힌 파기 작업을 다시 대기 상태로 돌린다. 삭제·스크럽 단계는 모두
 * 멱등하므로 분류 확정 뒤 재실행해도 안전하다. 완료·실행 중 작업은
 * 건드리지 않는다.
 */
export async function requeueAccountDeletionJob(
  userId: string,
  query: Query = defaultQuery,
): Promise<boolean> {
  if (!(await tableExists(query, "account_deletion_job"))) return false;
  const result = await query<{ userId: string }>(
    `UPDATE public.account_deletion_job
        SET status = 'pending', attempts = 0, "lastErrorCode" = NULL,
            "purgeAfter" = clock_timestamp(),
            "updatedAt" = clock_timestamp()
      WHERE "userId" = $1 AND status IN ('blocked', 'failed')
      RETURNING "userId"`,
    [userId],
  );
  return result.rows.length > 0;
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
