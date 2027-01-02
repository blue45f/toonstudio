-- 뉴스레터 서버 구독 기반. 수신자 이메일은 저장하지 않고 발송 시점에
-- 사용자 행에서 해석한다. 구독 해지 토큰은 해시만 둔다.
-- 실발송 릴레이 게이트와 별개로 구독·해지 기록만 먼저 서버에 둔다.
-- 추가형·재실행 안전 migration.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS public.newsletter_subscription (
  id text PRIMARY KEY,
  author_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  subscriber_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'unsubscribed')),
  unsubscribe_token_hash text NOT NULL UNIQUE
    CHECK (unsubscribe_token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  unsubscribed_at timestamptz,
  CHECK (author_id <> subscriber_id),
  CHECK (
    (status = 'active' AND unsubscribed_at IS NULL)
    OR (status = 'unsubscribed' AND unsubscribed_at IS NOT NULL)
  ),
  UNIQUE (author_id, subscriber_id)
);
CREATE INDEX IF NOT EXISTS newsletter_subscription_author_idx
  ON public.newsletter_subscription (author_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS newsletter_subscription_subscriber_idx
  ON public.newsletter_subscription (subscriber_id, status, created_at DESC);

COMMIT;
