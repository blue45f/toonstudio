-- 뉴스레터 서버 구독에 발송 주기를 둔다. 웹 구독 화면의 주기 선택(주 1회
-- 묶음/새 화마다)을 서버 구독과 동기화하기 위한 추가형 컬럼이다.
-- 기존 행은 설계 기본값인 주 1회 묶음으로 채워진다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 컬럼과 행을 보존한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

ALTER TABLE public.newsletter_subscription
  ADD COLUMN IF NOT EXISTS cadence text NOT NULL DEFAULT 'weekly';

DO $newsletter_cadence_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.newsletter_subscription'::regclass
      AND conname = 'newsletter_subscription_cadence_check'
  ) THEN
    ALTER TABLE public.newsletter_subscription
      ADD CONSTRAINT newsletter_subscription_cadence_check
      CHECK (cadence IN ('weekly', 'instant'));
  END IF;
END
$newsletter_cadence_check$;

COMMIT;
