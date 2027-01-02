import { createHash, randomBytes, randomUUID } from "node:crypto";

import { dbPool } from "../../platform/database";

/**
 * 뉴스레터 서버 구독 기록.
 *
 * 수신자 이메일은 저장하지 않는다. 발송 릴레이가 열릴 때 사용자 행에서
 * 해석하는 것이 원천이다. 해지 토큰은 해시만 저장하고 원문은 구독
 * 시점에 한 번만 돌려준다. 이 서비스는 메일을 보내지 않는다.
 *
 * 작가 연결은 사용자 id(FK)로만 한다. 필명 문자열 매칭으로 외부 카탈로그
 * 작가와 계정을 잇지 않는다 — 동명 사칭 구독이 생기기 때문이다.
 */

type Query = <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => Promise<{ rows: T[] }>;

/** 발송 주기 — 웹 구독 화면의 선택지와 같은 값만 받는다. */
export type NewsletterCadence = "weekly" | "instant";

export const DEFAULT_NEWSLETTER_CADENCE: NewsletterCadence = "weekly";

const defaultQuery: Query = async <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => dbPool.query<T>(text, [...params]);

export interface NewsletterSubscriptionSummary {
  readonly id: string;
  readonly authorId: string;
  /** 작가 계정의 표시명. 이름이 비어 있으면 null이며 화면이 대체 문구를 쓴다. */
  readonly authorDisplayName: string | null;
  readonly cadence: NewsletterCadence;
  readonly status: "active" | "unsubscribed";
  readonly createdAt: string | null;
}

export function hashUnsubscribeToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * 구독 테이블과 cadence 컬럼(0192)이 모두 준비됐는지 읽기 전용으로 확인한다.
 * 마이그레이션이 아직 적용되지 않은 환경에서는 구독을 저장한 것처럼
 * 보이지 않고 명확히 실패한다.
 */
async function tableReady(query: Query): Promise<boolean> {
  const result = await query<{ present: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'newsletter_subscription'
             AND column_name = 'cadence'
        ) AS present`,
    ["public.newsletter_subscription"],
  );
  return result.rows[0]?.present === true;
}

interface SubscriptionRow extends Record<string, unknown> {
  id: string;
  author_id: string;
  author_display_name?: string | null;
  cadence?: string | null;
  status: "active" | "unsubscribed";
  created_at: string | Date | null;
}

function toSummary(row: SubscriptionRow): NewsletterSubscriptionSummary {
  const displayName = row.author_display_name?.trim();
  return {
    id: row.id,
    authorId: row.author_id,
    authorDisplayName: displayName ? displayName : null,
    cadence: row.cadence === "instant" ? "instant" : "weekly",
    status: row.status,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : row.created_at,
  };
}

export class NewsletterSubscriptionUnavailableError extends Error {
  readonly code = "newsletter_subscription_unavailable";
}

export class NewsletterAuthorNotFoundError extends Error {
  readonly code = "newsletter_author_not_found";
}

export async function subscribeToNewsletter(
  input: {
    readonly authorId: string;
    readonly subscriberId: string;
    readonly cadence?: NewsletterCadence;
  },
  query: Query = defaultQuery,
): Promise<{
  readonly subscription: NewsletterSubscriptionSummary;
  readonly unsubscribeToken: string;
}> {
  if (!(await tableReady(query))) {
    throw new NewsletterSubscriptionUnavailableError();
  }
  // 부존재·비활성 작가 id로는 구독 행을 만들지 않는다. FK 위반 500으로
  // 흘리지 않고 경계에서 4xx로 구분한다.
  const author = await query<{ id: string; name: string | null }>(
    `SELECT id, name FROM public."user" WHERE id = $1 AND status = 'active'`,
    [input.authorId],
  );
  const authorRow = author.rows[0];
  if (!authorRow) throw new NewsletterAuthorNotFoundError();

  const unsubscribeToken = randomBytes(32).toString("base64url");
  const result = await query<SubscriptionRow>(
    `INSERT INTO public.newsletter_subscription
       (id, author_id, subscriber_id, status, cadence, unsubscribe_token_hash)
     VALUES ($1, $2, $3, 'active', $4, $5)
     ON CONFLICT (author_id, subscriber_id) DO UPDATE
       SET status = 'active',
           cadence = EXCLUDED.cadence,
           unsubscribe_token_hash = EXCLUDED.unsubscribe_token_hash,
           unsubscribed_at = NULL,
           updated_at = clock_timestamp()
     RETURNING id, author_id, status, cadence, created_at`,
    [
      randomUUID(),
      input.authorId,
      input.subscriberId,
      input.cadence ?? DEFAULT_NEWSLETTER_CADENCE,
      hashUnsubscribeToken(unsubscribeToken),
    ],
  );
  const row = result.rows[0];
  if (!row) throw new NewsletterSubscriptionUnavailableError();
  return {
    subscription: toSummary({ ...row, author_display_name: authorRow.name }),
    unsubscribeToken,
  };
}

export async function listMyNewsletterSubscriptions(
  subscriberId: string,
  query: Query = defaultQuery,
): Promise<readonly NewsletterSubscriptionSummary[]> {
  if (!(await tableReady(query))) return [];
  const result = await query<SubscriptionRow>(
    `SELECT subscription.id, subscription.author_id, subscription.status,
            subscription.cadence, subscription.created_at,
            author.name AS author_display_name
       FROM public.newsletter_subscription AS subscription
       LEFT JOIN public."user" AS author ON author.id = subscription.author_id
      WHERE subscription.subscriber_id = $1 AND subscription.status = 'active'
      ORDER BY subscription.created_at DESC
      LIMIT 200`,
    [subscriberId],
  );
  return result.rows.map(toSummary);
}

/** 내 구독의 발송 주기만 바꾼다. 활성 구독이 없으면 null이다. */
export async function updateNewsletterCadence(
  input: {
    readonly authorId: string;
    readonly subscriberId: string;
    readonly cadence: NewsletterCadence;
  },
  query: Query = defaultQuery,
): Promise<NewsletterSubscriptionSummary | null> {
  if (!(await tableReady(query))) {
    throw new NewsletterSubscriptionUnavailableError();
  }
  const result = await query<SubscriptionRow>(
    `WITH updated AS (
       UPDATE public.newsletter_subscription
          SET cadence = $3, updated_at = clock_timestamp()
        WHERE author_id = $1 AND subscriber_id = $2 AND status = 'active'
        RETURNING id, author_id, status, cadence, created_at
     )
     SELECT updated.id, updated.author_id, updated.status, updated.cadence,
            updated.created_at, author.name AS author_display_name
       FROM updated
       LEFT JOIN public."user" AS author ON author.id = updated.author_id`,
    [input.authorId, input.subscriberId, input.cadence],
  );
  const row = result.rows[0];
  return row ? toSummary(row) : null;
}

/**
 * 작가 본인의 활성 서버 구독자 수. 로컬(기기) 구독 기록과는 다른 집계이며,
 * 발송 릴레이가 닫힌 동안에도 구독 기록 수로만 표시한다.
 */
export async function countMyNewsletterSubscribers(
  authorId: string,
  query: Query = defaultQuery,
): Promise<number> {
  if (!(await tableReady(query))) {
    throw new NewsletterSubscriptionUnavailableError();
  }
  const result = await query<{ count: number }>(
    `SELECT count(*)::int AS count
       FROM public.newsletter_subscription
      WHERE author_id = $1 AND status = 'active'`,
    [authorId],
  );
  const count = result.rows[0]?.count;
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0
    ? count
    : 0;
}

export async function unsubscribeFromNewsletter(
  input:
    | { readonly authorId: string; readonly subscriberId: string }
    | { readonly unsubscribeToken: string },
  query: Query = defaultQuery,
): Promise<boolean> {
  if (!(await tableReady(query))) return false;
  const result =
    "unsubscribeToken" in input
      ? await query<{ id: string }>(
          `UPDATE public.newsletter_subscription
              SET status = 'unsubscribed',
                  unsubscribed_at = clock_timestamp(),
                  updated_at = clock_timestamp()
            WHERE unsubscribe_token_hash = $1 AND status = 'active'
            RETURNING id`,
          [hashUnsubscribeToken(input.unsubscribeToken)],
        )
      : await query<{ id: string }>(
          `UPDATE public.newsletter_subscription
              SET status = 'unsubscribed',
                  unsubscribed_at = clock_timestamp(),
                  updated_at = clock_timestamp()
            WHERE author_id = $1 AND subscriber_id = $2 AND status = 'active'
            RETURNING id`,
          [input.authorId, input.subscriberId],
        );
  return result.rows.length > 0;
}
