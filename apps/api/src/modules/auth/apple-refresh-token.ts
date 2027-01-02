import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";

import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";

import { dbPool } from "../../platform/database";
import {
  appleAuthorizationConfigured,
  appleClientId,
  createAppleClientSecret,
} from "../../server/apple-sign-in";

/**
 * Apple refresh token 암호화 저장과 authorization 해지(revoke).
 *
 * Apple은 연동 해제·탈퇴 시 서버가 refresh token으로
 * `POST https://appleid.apple.com/auth/revoke`를 호출해 사용자의
 * Apple ID 연결을 끊을 것을 요구한다. 토큰 원문은 AES-256-GCM 봉투
 * (`v1.<iv>.<tag>.<ciphertext>`, 조직 SSO·교육 Canvas 봉투와 같은 형식)로만
 * 저장하고 로그·응답에 절대 노출하지 않는다. 암호화 키
 * (APPLE_REFRESH_TOKEN_ENCRYPTION_KEY, base64 32바이트)가 없으면 저장하지
 * 않는 닫힌 상태로 동작하며 평문 저장은 어떤 경우에도 하지 않는다.
 *
 * 키가 없던 시절 로그인한 기존 계정은 저장된 토큰이 없어 해지를 생략하고
 * 사유만 로그로 남긴다(백필 불가 구간). 해지 실패는 연동 해제·탈퇴를
 * 막지 않고 상태(revoke_failed)와 다음 시도 시각을 기록해 워커가 재시도한다.
 */

type Query = <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => Promise<{ rows: T[] }>;

const defaultQuery: Query = async <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => dbPool.query<T>(text, [...params]);

const AUTH_TAG_LENGTH = 16;
export const APPLE_REVOKE_MAX_ATTEMPTS = 8;
const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";

export type AppleRefreshTokenStoreResult =
  | "stored"
  | "skipped_no_encryption_key"
  | "skipped_table_unavailable"
  | "failed";

export type AppleRevokeResult =
  | "revoked"
  | "already_revoked"
  | "skipped_no_token"
  | "skipped_not_configured"
  | "skipped_table_unavailable"
  | "failed";

export function resolveAppleRefreshTokenEncryptionKey(
  env: Partial<Record<string, string | undefined>> = process.env,
): Buffer | null {
  const raw = env.APPLE_REFRESH_TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  try {
    const key = Buffer.from(raw, "base64");
    return key.byteLength === 32 ? key : null;
  } catch {
    return null;
  }
}

export function encryptAppleRefreshToken(token: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify({ appleRefreshToken: token }), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptAppleRefreshToken(ciphertext: string, key: Buffer): string {
  const [version, ivRaw, tagRaw, bodyRaw, ...extra] = ciphertext.split(".");
  if (version !== "v1" || !ivRaw || !tagRaw || !bodyRaw || extra.length > 0) {
    throw new Error("invalid apple refresh token envelope");
  }
  const tag = Buffer.from(tagRaw, "base64url");
  if (tag.length !== AUTH_TAG_LENGTH) {
    throw new Error("invalid apple refresh token envelope");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivRaw, "base64url"),
    { authTagLength: AUTH_TAG_LENGTH },
  );
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(bodyRaw, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext) as unknown;
  } catch {
    throw new Error("invalid apple refresh token payload");
  }
  if (
    !parsed
    || typeof parsed !== "object"
    || typeof (parsed as { appleRefreshToken?: unknown }).appleRefreshToken !== "string"
  ) {
    throw new Error("invalid apple refresh token payload");
  }
  return (parsed as { appleRefreshToken: string }).appleRefreshToken;
}

async function tableAvailable(query: Query): Promise<boolean> {
  const result = await query<{ present: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS present`,
    ["public.apple_refresh_token"],
  );
  return result.rows[0]?.present === true;
}

const logger = new Logger("AppleRefreshToken");

/**
 * 로그인·연결·재인증에서 새로 받은 refresh token을 암호화해 저장한다.
 * 실패해도 로그인 자체를 막지 않는다(호출자는 결과를 무시해도 된다).
 */
export async function storeAppleRefreshToken(
  input: {
    readonly userId: string;
    readonly providerAccountId: string;
    readonly refreshToken: string;
  },
  deps: {
    readonly query?: Query;
    readonly encryptionKey?: Buffer | null;
  } = {},
): Promise<AppleRefreshTokenStoreResult> {
  const key = deps.encryptionKey === undefined
    ? resolveAppleRefreshTokenEncryptionKey()
    : deps.encryptionKey;
  if (!key) {
    logger.warn({
      event: "auth.apple-refresh-token.store-skipped",
      reasonCode: "encryption_key_missing",
    });
    return "skipped_no_encryption_key";
  }
  const query = deps.query ?? defaultQuery;
  try {
    if (!(await tableAvailable(query))) {
      logger.warn({
        event: "auth.apple-refresh-token.store-skipped",
        reasonCode: "table_unavailable",
      });
      return "skipped_table_unavailable";
    }
    await query(
      `INSERT INTO public.apple_refresh_token
         (id, "userId", "providerAccountId", "encryptedRefreshToken", state)
       VALUES ($1, $2, $3, $4, 'active')
       ON CONFLICT ("providerAccountId") DO UPDATE
         SET "userId" = EXCLUDED."userId",
             "encryptedRefreshToken" = EXCLUDED."encryptedRefreshToken",
             state = 'active',
             attempts = 0,
             "nextAttemptAt" = NULL,
             "lastErrorCode" = NULL,
             "revokedAt" = NULL,
             "updatedAt" = clock_timestamp()`,
      [
        randomUUID(),
        input.userId,
        input.providerAccountId,
        encryptAppleRefreshToken(input.refreshToken, key),
      ],
    );
    return "stored";
  } catch {
    logger.error({
      event: "auth.apple-refresh-token.store-failed",
      reasonCode: "store_failed",
    });
    return "failed";
  }
}

interface AppleTokenRow extends Record<string, unknown> {
  id: string;
  userId: string;
  providerAccountId: string;
  encryptedRefreshToken: string | null;
  state: string;
  attempts: number;
}

export interface AppleRevokeDeps {
  readonly query?: Query;
  readonly encryptionKey?: Buffer | null;
  readonly fetchImpl?: typeof fetch;
  readonly clientId?: string;
  readonly createClientSecret?: () => string;
  readonly configured?: boolean;
}

async function markRevoked(query: Query, id: string): Promise<void> {
  await query(
    `UPDATE public.apple_refresh_token
        SET state = 'revoked',
            "encryptedRefreshToken" = NULL,
            "nextAttemptAt" = NULL,
            "lastErrorCode" = NULL,
            "revokedAt" = clock_timestamp(),
            "updatedAt" = clock_timestamp()
      WHERE id = $1`,
    [id],
  );
}

async function markRevokeFailed(
  query: Query,
  row: AppleTokenRow,
  errorCode: string,
): Promise<void> {
  const attempts = row.attempts + 1;
  // 지수 백오프(상한 24시간). 시도 횟수를 다 쓰면 워커가 더 집지 않지만
  // 행과 사유는 남아 운영자가 확인할 수 있다.
  const delayMinutes = Math.min(24 * 60, 5 * 2 ** Math.min(attempts, 9));
  await query(
    `UPDATE public.apple_refresh_token
        SET state = 'revoke_failed',
            attempts = $2,
            "nextAttemptAt" = clock_timestamp() + ($3::text || ' minutes')::interval,
            "lastErrorCode" = $4,
            "updatedAt" = clock_timestamp()
      WHERE id = $1`,
    [row.id, attempts, String(delayMinutes), errorCode],
  ).catch(() => undefined);
}

async function revokeRow(
  row: AppleTokenRow,
  deps: AppleRevokeDeps,
): Promise<AppleRevokeResult> {
  const query = deps.query ?? defaultQuery;
  if (row.state === "revoked" || !row.encryptedRefreshToken) {
    if (row.state !== "revoked") await markRevoked(query, row.id).catch(() => undefined);
    return "already_revoked";
  }
  const configured = deps.configured ?? appleAuthorizationConfigured();
  const clientId = deps.clientId ?? appleClientId();
  if (!configured || !clientId) {
    logger.warn({
      event: "auth.apple-refresh-token.revoke-skipped",
      reasonCode: "apple_not_configured",
    });
    await markRevokeFailed(query, row, "apple_not_configured");
    return "skipped_not_configured";
  }
  const key = deps.encryptionKey === undefined
    ? resolveAppleRefreshTokenEncryptionKey()
    : deps.encryptionKey;
  if (!key) {
    logger.warn({
      event: "auth.apple-refresh-token.revoke-skipped",
      reasonCode: "encryption_key_missing",
    });
    await markRevokeFailed(query, row, "encryption_key_missing");
    return "skipped_not_configured";
  }
  let refreshToken: string;
  try {
    refreshToken = decryptAppleRefreshToken(row.encryptedRefreshToken, key);
  } catch {
    logger.error({
      event: "auth.apple-refresh-token.revoke-failed",
      reasonCode: "decrypt_failed",
    });
    await markRevokeFailed(query, row, "decrypt_failed");
    return "failed";
  }
  const fetchImpl = deps.fetchImpl ?? fetch;
  const createClientSecret = deps.createClientSecret ?? createAppleClientSecret;
  try {
    const response = await fetchImpl(APPLE_REVOKE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: createClientSecret(),
        token: refreshToken,
        token_type_hint: "refresh_token",
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) {
      await markRevoked(query, row.id);
      logger.log({ event: "auth.apple-refresh-token.revoked" });
      return "revoked";
    }
    // 이미 해지됐거나 무효한 토큰은 멱등하게 해지 완료로 본다.
    let errorCode = `provider_${response.status}`;
    try {
      const payload = (await response.json()) as { error?: unknown };
      if (typeof payload.error === "string") errorCode = payload.error.slice(0, 64);
    } catch {
      // 본문이 JSON이 아니면 상태 코드만 사유로 남긴다.
    }
    if (errorCode === "invalid_grant" || errorCode === "invalid_token") {
      await markRevoked(query, row.id);
      logger.log({
        event: "auth.apple-refresh-token.already-revoked",
        reasonCode: errorCode,
      });
      return "already_revoked";
    }
    logger.error({
      event: "auth.apple-refresh-token.revoke-failed",
      reasonCode: errorCode,
    });
    await markRevokeFailed(query, row, errorCode);
    return "failed";
  } catch {
    logger.error({
      event: "auth.apple-refresh-token.revoke-failed",
      reasonCode: "network_failed",
    });
    await markRevokeFailed(query, row, "network_failed");
    return "failed";
  }
}

/**
 * Apple subject 하나의 해지를 시도한다. 저장된 토큰이 없는 기존 계정은
 * 생략하고 사유를 로그로 남긴다. 어떤 경우에도 throw하지 않는다.
 */
export async function revokeAppleRefreshTokenForSubject(
  providerAccountId: string,
  deps: AppleRevokeDeps = {},
): Promise<AppleRevokeResult> {
  const query = deps.query ?? defaultQuery;
  try {
    if (!(await tableAvailable(query))) {
      logger.warn({
        event: "auth.apple-refresh-token.revoke-skipped",
        reasonCode: "table_unavailable",
      });
      return "skipped_table_unavailable";
    }
    const result = await query<AppleTokenRow>(
      `SELECT id, "userId", "providerAccountId", "encryptedRefreshToken", state, attempts
         FROM public.apple_refresh_token
        WHERE "providerAccountId" = $1
        LIMIT 1`,
      [providerAccountId],
    );
    const row = result.rows[0];
    if (!row) {
      // 암호화 저장 도입 전 로그인한 계정이라 백필할 토큰이 없다.
      logger.warn({
        event: "auth.apple-refresh-token.revoke-skipped",
        reasonCode: "no_stored_token",
      });
      return "skipped_no_token";
    }
    return await revokeRow(row, deps);
  } catch {
    logger.error({
      event: "auth.apple-refresh-token.revoke-failed",
      reasonCode: "lookup_failed",
    });
    return "failed";
  }
}

/**
 * 탈퇴 tombstone 트랜잭션 안에서 호출한다. 계정 연결 행이 지워지기 전에
 * Apple subject를 모아 해지 대기 상태로 표시하고, subject 목록을 돌려준다.
 * 실제 해지 호출은 커밋 뒤 revokeAppleRefreshTokensForSubjects가 맡는다.
 * 테이블이 없는 환경에서는 빈 목록을 돌려 탈퇴를 막지 않는다.
 */
export async function markAppleRefreshTokensForRevocation(
  query: Query,
  userId: string,
): Promise<string[]> {
  const subjects = await query<{ providerAccountId: string }>(
    `SELECT "providerAccountId" FROM public.account
      WHERE "userId" = $1 AND provider = 'apple'`,
    [userId],
  ).catch(() => ({ rows: [] as Array<{ providerAccountId: string }> }));
  const providerAccountIds = subjects.rows.map((row) => row.providerAccountId);
  if (providerAccountIds.length === 0) return [];
  if (!(await tableAvailable(query).catch(() => false))) {
    logger.warn({
      event: "auth.apple-refresh-token.revoke-skipped",
      reasonCode: "table_unavailable",
    });
    return providerAccountIds;
  }
  // 탈퇴 트랜잭션 안에서 표시가 실패해도 트랜잭션 전체가 중단되지 않게
  // savepoint로 감싼다(트랜잭션 밖 호출이면 savepoint 없이 진행한다).
  let savepoint = false;
  try {
    await query("SAVEPOINT apple_revoke_mark", []);
    savepoint = true;
  } catch {
    savepoint = false;
  }
  try {
    for (const providerAccountId of providerAccountIds) {
      await query(
        `UPDATE public.apple_refresh_token
            SET state = CASE WHEN state = 'revoked' THEN state ELSE 'revoke_pending' END,
                "nextAttemptAt" = clock_timestamp(),
                "updatedAt" = clock_timestamp()
          WHERE "providerAccountId" = $1`,
        [providerAccountId],
      );
    }
    if (savepoint) {
      await query("RELEASE SAVEPOINT apple_revoke_mark", []).catch(() => undefined);
    }
  } catch {
    // 표시 실패가 탈퇴 트랜잭션을 막지 않게 한다. 커밋 뒤 해지 시도가
    // 상태를 다시 기록하고, 그마저 실패하면 사유 로그가 남는다.
    if (savepoint) {
      await query("ROLLBACK TO SAVEPOINT apple_revoke_mark", [])
        .catch(() => undefined);
    }
    logger.error({
      event: "auth.apple-refresh-token.mark-failed",
      reasonCode: "mark_failed",
    });
  }
  return providerAccountIds;
}

/** 커밋 뒤 best-effort 해지. 실패는 상태 기록과 워커 재시도에 맡긴다. */
export async function revokeAppleRefreshTokensForSubjects(
  providerAccountIds: readonly string[],
  deps: AppleRevokeDeps = {},
): Promise<void> {
  for (const providerAccountId of providerAccountIds) {
    await revokeAppleRefreshTokenForSubject(providerAccountId, deps);
  }
}

export interface AppleRevokeRetryResult {
  readonly claimed: number;
  readonly revoked: number;
  readonly failed: number;
}

/** 해지 대기·실패 행을 집어 재시도한다(다중 인스턴스 SKIP LOCKED). */
export async function runAppleRefreshTokenRevocationRetries(
  deps: AppleRevokeDeps = {},
  limit = 20,
): Promise<AppleRevokeRetryResult> {
  const query = deps.query ?? defaultQuery;
  if (!(await tableAvailable(query).catch(() => false))) {
    return { claimed: 0, revoked: 0, failed: 0 };
  }
  const boundedLimit = Math.min(100, Math.max(1, Math.floor(limit) || 20));
  const claimed = await query<AppleTokenRow>(
    `WITH due AS (
       SELECT id
         FROM public.apple_refresh_token
        WHERE state IN ('revoke_pending', 'revoke_failed')
          AND attempts < $2
          AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= clock_timestamp())
        ORDER BY "nextAttemptAt" NULLS FIRST, "updatedAt"
        LIMIT $1
        FOR UPDATE SKIP LOCKED
     )
     UPDATE public.apple_refresh_token token
        SET "updatedAt" = clock_timestamp()
       FROM due
      WHERE token.id = due.id
     RETURNING token.id, token."userId", token."providerAccountId",
               token."encryptedRefreshToken", token.state, token.attempts`,
    [boundedLimit, APPLE_REVOKE_MAX_ATTEMPTS],
  );
  let revoked = 0;
  let failed = 0;
  for (const row of claimed.rows) {
    const result = await revokeRow(row, deps);
    if (result === "revoked" || result === "already_revoked") revoked += 1;
    else failed += 1;
  }
  return { claimed: claimed.rows.length, revoked, failed };
}

@Injectable()
export class AppleRefreshTokenRevocationWorker
  implements OnModuleInit, OnModuleDestroy
{
  private readonly workerLogger = new Logger(AppleRefreshTokenRevocationWorker.name);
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
      const result = await runAppleRefreshTokenRevocationRetries();
      if (result.claimed > 0) {
        this.workerLogger.log({
          event: "auth.apple-refresh-token.retry-completed",
          claimed: result.claimed,
          revoked: result.revoked,
          failed: result.failed,
        });
      }
    } catch {
      this.workerLogger.warn({
        event: "auth.apple-refresh-token.retry-unavailable",
      });
    } finally {
      this.running = false;
    }
  }
}
