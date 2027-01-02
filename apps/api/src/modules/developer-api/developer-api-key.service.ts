/**
 * developer-api-key.service.ts — 개발자 API 베타 키 발급·폐기·인증.
 *
 * 원문 키는 발급 응답에서 한 번만 돌려주고 DB에는 SHA-256 해시만 둔다.
 * 베타에서는 읽기 전용 scope만 발급하며, 키는 최대 90일 뒤 만료한다.
 * 인증 호출은 키 행 잠금 아래 분·일 한도를 세어 동시 요청이 한도를
 * 넘지 않게 한다. 사용 기록에는 쿼리 문자열이나 본문을 남기지 않는다.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from "@nestjs/common";
import { z } from "zod";

import {
  DEVELOPER_API_BETA_LIMITS,
  DEVELOPER_API_BETA_SCOPES,
  DEVELOPER_API_KEY_PREFIXES,
  isBetaIssuableScope,
  isDeveloperApiScope,
  type DeveloperApiScope,
} from "@toonstudio/contracts/developer-api";

import { dbPool } from "../../platform/database";

export const DEVELOPER_API_KEY_DB = Symbol("DEVELOPER_API_KEY_DB");
export const DEVELOPER_API_MAX_ACTIVE_KEYS = 5;
export const DEVELOPER_API_MAX_EXPIRY_DAYS = 90;

interface Queryable {
  query<T>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: T[]; rowCount: number }>;
}

interface PoolLike {
  connect(): Promise<Queryable & { release(): void }>;
  query<T>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: T[]; rowCount: number }>;
}

interface KeyRow {
  id: string;
  user_id: string;
  name: string;
  display_prefix: string;
  scopes: unknown;
  status: string;
  expires_at: Date | string;
  last_used_at: Date | string | null;
  revoked_at: Date | string | null;
  created_at: Date | string;
  user_name?: string | null;
  user_image?: string | null;
  user_status?: string | null;
}

const IssueSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    scopes: z.array(z.string().trim().min(1).max(80)).min(1).max(6),
    expiresInDays: z.int().min(1).max(DEVELOPER_API_MAX_EXPIRY_DAYS).optional(),
  })
  .strict();

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function parseScopes(value: unknown): DeveloperApiScope[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (scope): scope is DeveloperApiScope =>
      typeof scope === "string" && isDeveloperApiScope(scope),
  );
}

function publicKey(row: KeyRow) {
  return {
    id: row.id,
    name: row.name,
    displayPrefix: row.display_prefix,
    scopes: parseScopes(row.scopes),
    status: row.status,
    expiresAt: iso(row.expires_at),
    lastUsedAt: iso(row.last_used_at),
    revokedAt: iso(row.revoked_at),
    createdAt: iso(row.created_at),
  };
}

export function hashDeveloperApiKey(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex");
}

@Injectable()
export class DeveloperApiKeyService {
  private readonly pool: PoolLike;

  constructor(
    @Optional()
    @Inject(DEVELOPER_API_KEY_DB)
    pool?: PoolLike,
  ) {
    this.pool = pool ?? (dbPool as unknown as PoolLike);
  }

  async issue(userId: string, body: unknown, now = new Date()) {
    const parsed = IssueSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: "invalid_developer_api_key_request",
        message: "키 이름, 권한 범위, 만료일을 확인해 주세요.",
      });
    }
    const scopes = [...new Set(parsed.data.scopes)];
    if (
      scopes.length !== parsed.data.scopes.length
      || scopes.some(
        (scope) => !isDeveloperApiScope(scope) || !isBetaIssuableScope(scope),
      )
    ) {
      throw new BadRequestException({
        code: "developer_api_scope_not_issuable",
        message: "베타에서는 읽기 전용 권한 범위만 발급할 수 있어요.",
        issuableScopes: [...DEVELOPER_API_BETA_SCOPES],
      });
    }
    const secret = randomBytes(32).toString("base64url");
    const apiKey = `${DEVELOPER_API_KEY_PREFIXES.test}${secret}`;
    const expiresAt = new Date(
      now.getTime()
        + (parsed.data.expiresInDays ?? DEVELOPER_API_MAX_EXPIRY_DAYS)
          * 86_400_000,
    );
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const user = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM public."user" WHERE id = $1 FOR UPDATE`,
        [userId],
      );
      if (!user.rows[0] || user.rows[0].status !== "active") {
        throw new UnauthorizedException({
          code: "auth_required",
          message: "로그인이 필요해요.",
        });
      }
      const active = await client.query<{ total: string | number }>(
        `SELECT COUNT(*)::bigint AS total
         FROM developer_api_key
         WHERE user_id = $1 AND status = 'active' AND expires_at > $2`,
        [userId, now],
      );
      if (Number(active.rows[0]?.total ?? 0) >= DEVELOPER_API_MAX_ACTIVE_KEYS) {
        throw new ConflictException({
          code: "developer_api_key_limit_reached",
          message: `활성 개발자 API 키는 최대 ${DEVELOPER_API_MAX_ACTIVE_KEYS}개까지 만들 수 있어요.`,
        });
      }
      const inserted = await client.query<KeyRow>(
        `INSERT INTO developer_api_key
           (id, user_id, name, display_prefix, key_hash, scopes, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
         RETURNING *`,
        [
          randomUUID(),
          userId,
          parsed.data.name,
          apiKey.slice(0, DEVELOPER_API_KEY_PREFIXES.test.length + 4),
          hashDeveloperApiKey(apiKey),
          JSON.stringify(scopes),
          expiresAt,
          now,
        ],
      );
      await client.query("COMMIT");
      return {
        ...publicKey(inserted.rows[0]!),
        apiKey,
        beta: true as const,
        limits: DEVELOPER_API_BETA_LIMITS,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async list(userId: string) {
    const result = await this.pool.query<KeyRow>(
      `SELECT * FROM developer_api_key
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId],
    );
    return { items: result.rows.map(publicKey), beta: true as const };
  }

  async revoke(userId: string, keyId: string, now = new Date()) {
    const result = await this.pool.query<KeyRow>(
      `UPDATE developer_api_key
       SET status = 'revoked', revoked_at = COALESCE(revoked_at, $3)
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [keyId, userId, now],
    );
    if (!result.rows[0]) {
      throw new NotFoundException({
        code: "developer_api_key_not_found",
        message: "개발자 API 키를 찾을 수 없어요.",
      });
    }
    return publicKey(result.rows[0]);
  }

  async authenticate(input: {
    authorization: string | undefined;
    requiredScope: DeveloperApiScope;
    method: string;
    pathTemplate: string;
    now?: Date;
  }) {
    const match = /^Bearer[ \t]+(ts_test_[A-Za-z0-9_-]{32,128})$/u.exec(
      input.authorization?.trim() ?? "",
    );
    if (!match) {
      throw new UnauthorizedException({
        code: "invalid_api_key",
        message: "개발자 API 키를 확인해 주세요.",
      });
    }
    const now = input.now ?? new Date();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<KeyRow>(
        `SELECT key.*, account.name AS user_name,
                account.image AS user_image, account.status AS user_status
         FROM developer_api_key key
         JOIN public."user" account ON account.id = key.user_id
         WHERE key.key_hash = $1
         FOR UPDATE OF key`,
        [hashDeveloperApiKey(match[1]!)],
      );
      const row = found.rows[0];
      if (
        !row
        || row.status !== "active"
        || new Date(row.expires_at).getTime() <= now.getTime()
        || row.user_status !== "active"
      ) {
        throw new UnauthorizedException({
          code: "invalid_api_key",
          message: "개발자 API 키를 확인해 주세요.",
        });
      }
      const scopes = parseScopes(row.scopes);
      if (!scopes.includes(input.requiredScope)) {
        throw new HttpException(
          {
            code: "insufficient_scope",
            message: "이 키에는 필요한 권한 범위가 없어요.",
            requiredScope: input.requiredScope,
          },
          HttpStatus.FORBIDDEN,
        );
      }
      const usage = await client.query<{
        minute_total: string | number;
        day_total: string | number;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE created_at >= $2)::bigint AS minute_total,
           COUNT(*) FILTER (WHERE created_at >= $3)::bigint AS day_total
         FROM developer_api_usage
         WHERE key_id = $1`,
        [
          row.id,
          new Date(now.getTime() - 60_000),
          new Date(now.getTime() - 86_400_000),
        ],
      );
      if (
        Number(usage.rows[0]?.minute_total ?? 0)
          >= DEVELOPER_API_BETA_LIMITS.perMinute
        || Number(usage.rows[0]?.day_total ?? 0)
          >= DEVELOPER_API_BETA_LIMITS.perDay
      ) {
        throw new HttpException(
          {
            code: "developer_api_rate_limited",
            message: "개발자 API 호출 한도를 넘었어요. 잠시 후 다시 시도해 주세요.",
            limits: DEVELOPER_API_BETA_LIMITS,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await client.query(
        `INSERT INTO developer_api_usage
           (key_id, user_id, scope, method, path_template, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          row.id,
          row.user_id,
          input.requiredScope,
          input.method,
          input.pathTemplate,
          now,
        ],
      );
      await client.query(
        `UPDATE developer_api_key SET last_used_at = $2 WHERE id = $1`,
        [row.id, now],
      );
      await client.query("COMMIT");
      return {
        keyId: row.id,
        userId: row.user_id,
        scopes,
        usage: {
          lastMinute: Number(usage.rows[0]?.minute_total ?? 0) + 1,
          lastDay: Number(usage.rows[0]?.day_total ?? 0) + 1,
          limits: DEVELOPER_API_BETA_LIMITS,
        },
        profile: {
          id: row.user_id,
          name: row.user_name ?? null,
          image: row.user_image ?? null,
        },
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
