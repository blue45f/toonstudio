import { randomUUID } from "node:crypto";

import { and, eq, inArray, ne, sql } from "drizzle-orm";

import { EMPTY_CREATOR_ROLE_PROFILE } from "@toonstudio/contracts/creator-role-contract";
import {
  accounts,
  db,
  dbClient,
  personalCloudConnections,
  sessions,
  users,
  verificationTokens,
} from "../platform/database";

import { registerAccountObjectDeletionJobs } from "../modules/auth/account-object-deletion";
import {
  markAppleRefreshTokensForRevocation,
  revokeAppleRefreshTokensForSubjects,
} from "../modules/auth/apple-refresh-token";
import { getSessionUserCached, invalidateSessionUser } from "./session";

export type UserAccountStatus = "active" | "suspended" | "deleted" | "merged";
export type MutableUserAccountStatus = Exclude<UserAccountStatus, "merged">;

export interface UserLifecycleRow {
  id: string;
  status?: string | null;
  sessionVersion?: number | null;
  suspendedAt?: Date | null;
  suspensionReason?: string | null;
  deletedAt?: Date | null;
  mergedIntoUserId?: string | null;
}

let lifecycleSchemaReady: Promise<void> | null = null;

async function assertUserLifecycleSchema(): Promise<void> {
  // Runtime connections intentionally have DML-only privileges. Resolve every
  // authentication/lifecycle column without reading user data so a missing or
  // stale schema fails closed, while all DDL remains owned by migrations.
  await dbClient.execute(`
    SELECT
      "id",
      "name",
      "email",
      "emailVerified",
      "image",
      "role",
      "status",
      "mergedIntoUserId",
      "sessionVersion",
      "suspendedAt",
      "suspensionReason",
      "deletedAt",
      "passwordHash",
      "avatar",
      "bio",
      "creatorRoleProfile",
      "regionSettings",
      "createdAt"
    FROM "user"
    WHERE FALSE
  `);
}

export async function ensureUserLifecycleSchema(): Promise<void> {
  const pending = lifecycleSchemaReady ??= assertUserLifecycleSchema();

  try {
    await pending;
  } catch (error) {
    if (lifecycleSchemaReady === pending) lifecycleSchemaReady = null;
    throw error;
  }
}

export function normalizeUserAccountStatus(value: unknown): UserAccountStatus {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (
    normalized === "suspended"
    || normalized === "deleted"
    || normalized === "merged"
  ) return normalized;
  return "active";
}

export function normalizeSessionVersion(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.floor(parsed));
}

export function getUserAuthBlock(row: { status?: string | null } | null | undefined): string | null {
  if (!row) return "사용자 정보를 확인할 수 없어요.";
  const status = normalizeUserAccountStatus(row.status);
  if (status === "deleted") return "탈퇴한 계정이에요.";
  if (status === "merged") return "다른 계정으로 통합된 계정이에요.";
  if (status === "suspended") return "정지된 계정이에요. 운영팀에 문의해 주세요.";
  return null;
}

/** 운영에서는 과거 데모 서명 세션도 실제 활성 DB 행으로 확인한다. */
export function allowsSyntheticDemoSession(userId: string): boolean {
  return process.env.NODE_ENV !== "production" && userId.startsWith("demo-");
}

export function isActivePersistedSessionUser(
  row: Pick<UserLifecycleRow, "status" | "mergedIntoUserId" | "deletedAt"> | null,
): boolean {
  return row !== null
    && row.status?.trim().toLowerCase() === "active"
    && row.mergedIntoUserId === null
    && row.deletedAt === null;
}

export async function isSessionAllowed(userId: string, sessionVersion: number): Promise<boolean> {
  if (allowsSyntheticDemoSession(userId) && sessionVersion === 1) return true;
  await ensureUserLifecycleSchema();
  const cacheKey = `${userId}:session:${normalizeSessionVersion(sessionVersion)}`;
  const row = await getSessionUserCached(cacheKey, async () => {
    const [user] = await db
      .select({
        id: users.id,
        status: users.status,
        sessionVersion: users.sessionVersion,
        mergedIntoUserId: users.mergedIntoUserId,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return user ?? null;
  });
  if (!row || !isActivePersistedSessionUser(row)) return false;
  return normalizeSessionVersion(row.sessionVersion) === normalizeSessionVersion(sessionVersion);
}

export async function revokeUserSessions(userId: string): Promise<{ ok: boolean; sessionVersion: number | null }> {
  if (!userId) return { ok: false, sessionVersion: null };
  if (allowsSyntheticDemoSession(userId)) {
    invalidateSessionUser(userId);
    return { ok: true, sessionVersion: 1 };
  }
  await ensureUserLifecycleSchema();
  const [row] = await db
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId))
    .returning({ sessionVersion: users.sessionVersion });
  try {
    await db.delete(sessions).where(eq(sessions.userId, userId));
  } catch {
    // sessions 테이블은 현재 서명 토큰 경로에선 보조 호환용이다. 삭제 실패가 로그아웃 자체를 막지 않게 한다.
  }
  invalidateSessionUser(userId);
  return { ok: Boolean(row), sessionVersion: row?.sessionVersion ?? null };
}

export async function softDeleteUserAccount(
  userId: string,
  reason: string = ""
): Promise<UserLifecycleRow | null> {
  if (!userId) return null;
  void reason;
  await ensureUserLifecycleSchema();
  const now = new Date();
  // 원래 사용자 식별자를 남기지 않는 무작위 tombstone 주소.
  const deletedEmail = `deleted+${randomUUID()}@deleted.local`;
  // tombstone·연결 삭제·파기 작업 등록을 한 트랜잭션으로 묶는다. 중간에
  // 실패하면 전부 롤백돼 본인이 다시 시도할 수 있고, 작업 등록만 빠진 채
  // 잔존물이 남는 상태가 생기지 않는다.
  let appleSubjects: string[] = [];
  const row = await db.transaction(async (tx) => {
    const txQuery = async <T extends Record<string, unknown>>(
      text: string,
      params: readonly unknown[],
    ): Promise<{ rows: T[] }> => {
      let statement = sql``;
      const segments = text.split(/\$(\d+)/u);
      for (let index = 0; index < segments.length; index += 1) {
        if (index % 2 === 0) {
          statement = sql`${statement}${sql.raw(segments[index] ?? "")}`;
        } else {
          statement = sql`${statement}${params[Number(segments[index]) - 1]}`;
        }
      }
      const result = await tx.execute(statement);
      return { rows: result.rows as T[] };
    };
    const [updated] = await tx
      .update(users)
      .set({
        status: "deleted",
        deletedAt: now,
        suspendedAt: null,
        // 탈퇴 사유 원문은 보관하지 않는다.
        suspensionReason: null,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        role: "user",
        email: deletedEmail,
        emailVerified: null,
        passwordHash: null,
        name: "탈퇴한 사용자",
        image: null,
        avatar: "#5b5751",
        bio: null,
        ageConfirmedAt: null,
        agePolicyVersion: null,
        creatorRoleProfile: EMPTY_CREATOR_ROLE_PROFILE,
        regionSettings: null,
      })
      .where(and(eq(users.id, userId), ne(users.status, "merged")))
      .returning({
        id: users.id,
        status: users.status,
        sessionVersion: users.sessionVersion,
        suspendedAt: users.suspendedAt,
        suspensionReason: users.suspensionReason,
        deletedAt: users.deletedAt,
      });
    if (!updated) return null;

    // OAuth 계정·세션·자격 증명 삭제 실패를 삼키지 않는다. 트랜잭션이
    // 롤백되므로 재시도하면 같은 삭제를 다시 수행한다. 사용자 행은
    // tombstone으로 남으므로 FK cascade가 걸리지 않는다. 외부 저장소
    // refresh token과 일회용 인증 토큰은 여기서 명시적으로 지운다.
    // Apple 연결 행이 지워지기 전에 subject를 모아 해지 대기로 표시한다.
    // 실제 해지 호출은 커밋 뒤 best-effort로 하고, 실패는 워커가 재시도한다.
    appleSubjects = await markAppleRefreshTokensForRevocation(txQuery, userId);
    await tx.delete(accounts).where(eq(accounts.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx
      .delete(personalCloudConnections)
      .where(eq(personalCloudConnections.userId, userId));
    await tx
      .delete(verificationTokens)
      .where(inArray(verificationTokens.identifier, [
        `verify-email:${userId}`,
        `reset-password:${userId}`,
      ]));
    // 파기 작업 등록. 마이그레이션 미적용 환경에서는 건너뛰어 탈퇴 자체를
    // 막지 않되, 등록 쿼리 자체의 실패는 삼키지 않는다.
    await tx.execute(sql`
      INSERT INTO public.account_deletion_job ("userId")
      SELECT ${userId}
      WHERE to_regclass('public.account_deletion_job') IS NOT NULL
      ON CONFLICT ("userId") DO NOTHING
    `);
    // 오브젝트 스토리지 삭제 큐 스냅샷 등록. 참조 행이 후속 단계에서
    // cascade로 사라지기 전에 같은 트랜잭션에서 객체 주소를 남긴다.
    // 등록 실패 시 tombstone까지 롤백돼 재시도할 수 있다.
    await registerAccountObjectDeletionJobs(txQuery, userId);
    return updated;
  });
  if (!row) return null;
  invalidateSessionUser(userId);
  // 탈퇴·관리자 삭제 모두 이 경계를 지나므로 Apple 인가 해지도 여기서
  // 시도한다. 실패해도 탈퇴를 되돌리지 않는다(상태 기록 + 워커 재시도).
  await revokeAppleRefreshTokensForSubjects(appleSubjects);
  return row;
}
export async function setUserLifecycleStatus(
  userId: string,
  status: MutableUserAccountStatus,
  reason: string = ""
): Promise<UserLifecycleRow | null> {
  if (status === "deleted") return softDeleteUserAccount(userId, reason);
  await ensureUserLifecycleSchema();
  const now = new Date();
  const patch =
    status === "suspended"
      ? {
          status,
          suspendedAt: now,
          suspensionReason: reason.trim().slice(0, 300) || null,
          sessionVersion: sql`${users.sessionVersion} + 1`,
        }
      : {
          status,
          suspendedAt: null,
          suspensionReason: null,
          sessionVersion: sql`${users.sessionVersion} + 1`,
        };

  const [row] = await db
    .update(users)
    .set(patch)
    .where(and(eq(users.id, userId), ne(users.status, "merged")))
    .returning({
      id: users.id,
      status: users.status,
      sessionVersion: users.sessionVersion,
      suspendedAt: users.suspendedAt,
      suspensionReason: users.suspensionReason,
      deletedAt: users.deletedAt,
    });
  if (!row) return null;
  try {
    await db.delete(sessions).where(eq(sessions.userId, userId));
  } catch {
    /* ignore */
  }
  invalidateSessionUser(userId);
  return row;
}
