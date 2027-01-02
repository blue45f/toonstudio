-- 계정 삭제 파기 작업 큐. 분류표(docs/operations/account-deletion-classification.md, 초안)
-- 확정 전까지 워커는 즉시 삭제 검증까지만 수행하고 하드 삭제는 하지 않는다.
-- 추가형·재실행 안전 migration.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.account_deletion_job (
  "userId" text PRIMARY KEY,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'blocked', 'done', 'failed')),
  "requestedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "purgeAfter" timestamptz NOT NULL DEFAULT clock_timestamp() + interval '30 days',
  attempts integer NOT NULL DEFAULT 0,
  "lastErrorCode" text,
  "updatedAt" timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS account_deletion_job_due_idx
  ON public.account_deletion_job (status, "purgeAfter");
REVOKE ALL ON TABLE public.account_deletion_job FROM PUBLIC;

COMMIT;
