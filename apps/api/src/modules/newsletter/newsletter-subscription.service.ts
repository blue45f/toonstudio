import { createHash, randomBytes, randomUUID } from "node:crypto";

import { dbPool } from "../../platform/database";

/**
 * 뉴스레터 서버 구독 기록.
 *
 * 수신자 이메일은 저장하지 않는다. 발송 릴레이가 열릴 때 사용자 행에서
 * 해석하는 것이 원천이다. 해지 토큰은 해시만 저장하고 원문은 구독
 * 시점에 한 번만 돌려준다. 이 서비스는 메일을 보내지 않는다.
 */

type Query = <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => Promise<{ rows: T[] }>;

const defaultQuery: Query = async <T extends Record<string, unknown>>(
  text: string,
  params: readonly unknown[],
) => dbPool.query<T>(text, [...params]);

export interface NewsletterSubscriptionSummary {
  readonly id: string;
  readonly authorId: string;
  readonly status: "active" | "unsubscribed";
  readonly createdAt: string | null;
}

export function hashUnsubscribeToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

async function tableReady(query: Query): Promise<boolean> {
  const result = await query<{ present: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS present`,
    ["public.newsletter_subscription"],
  );
  return result.rows[0]?.present === true;
}

interface SubscriptionRow extends Record<string, unknown> {
  id: string;
  author_id: string;
  status: "active" | "unsubscribed";
  created_at: string | Date | null;
}

function toSummary(row: SubscriptionRow): NewsletterSubscriptionSummary {
  return {
    id: row.id,
    authorId: row.author_id,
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

export async function subscribeToNewsletter(
  input: { readonly authorId: string; readonly subscriberId: string },
  query: Query = defaultQuery,
): Promise<{
  readonly subscription: NewsletterSubscriptionSummary;
  readonly unsubscribeToken: string;
}> {
  if (!(await tableReady(query))) {
    throw new NewsletterSubscriptionUnavailableError();
  }
  const unsubscribeToken = randomBytes(32).toString("base64url");
  const result = await query<SubscriptionRow>(
    `INSERT INTO public.newsletter_subscription
       (id, author_id, subscriber_id, status, unsubscribe_token_hash)
     VALUES ($1, $2, $3, 'active', $4)
     ON CONFLICT (author_id, subscriber_id) DO UPDATE
       SET status = 'active',
           unsubscribe_token_hash = EXCLUDED.unsubscribe_token_hash,
           unsubscribed_at = NULL,
           updated_at = clock_timestamp()
     RETURNING id, author_id, status, created_at`,
    [
      randomUUID(),
      input.authorId,
      input.subscriberId,
      hashUnsubscribeToken(unsubscribeToken),
    ],
  );
  const row = result.rows[0];
  if (!row) throw new NewsletterSubscriptionUnavailableError();
  return { subscription: toSummary(row), unsubscribeToken };
}

export async function listMyNewsletterSubscriptions(
  subscriberId: string,
  query: Query = defaultQuery,
): Promise<readonly NewsletterSubscriptionSummary[]> {
  if (!(await tableReady(query))) return [];
  const result = await query<SubscriptionRow>(
    `SELECT id, author_id, status, created_at
       FROM public.newsletter_subscription
      WHERE subscriber_id = $1 AND status = 'active'
      ORDER BY created_at DESC
      LIMIT 200`,
    [subscriberId],
  );
  return result.rows.map(toSummary);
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
