-- 계정 삭제 오브젝트 스토리지 삭제 큐 1단계(derived/export·첨부).
-- 탈퇴 tombstone 트랜잭션에서 출처별 객체 주소를 스냅샷 등록하고,
-- 워커가 서명 URL 수명(24시간) 유예 뒤 전 출처 참조 재검사를 거쳐
-- 원격 삭제한다. source purpose는 blocked로만 등록되며 워커가
-- 클레임하지 않는다. 추가형·재실행 안전 migration.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS public.account_object_deletion_job (
  id text PRIMARY KEY,
  "userId" text NOT NULL,
  "sourceKind" text NOT NULL
    CHECK (length("sourceKind") BETWEEN 1 AND 64),
  "sourceId" text NOT NULL
    CHECK (length("sourceId") BETWEEN 1 AND 512),
  "providerId" text NOT NULL
    CHECK ("providerId" IN ('supabase', 'cloudflare-r2', 'backblaze-b2', 'unknown')),
  purpose text NOT NULL
    CHECK (purpose IN ('source', 'derived', 'export', 'attachment')),
  "objectPath" text NOT NULL
    CHECK (length("objectPath") BETWEEN 1 AND 2048),
  digest text NOT NULL
    CHECK (digest ~ '^(sha256:)?[a-f0-9]{64}$'),
  "byteLength" bigint NOT NULL CHECK ("byteLength" >= 1),
  "contentType" text NOT NULL
    CHECK ("contentType" ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'),
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'running', 'blocked', 'done', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  "nextAttemptAt" timestamptz,
  "deleteToken" text,
  "lastErrorCode" text,
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE ("providerId", purpose, "objectPath", "sourceKind", "sourceId"),
  -- source 객체는 어떤 상태 전이로도 삭제 대기에 들어가지 않는다.
  CHECK (purpose <> 'source' OR state = 'blocked')
);
CREATE INDEX IF NOT EXISTS account_object_deletion_job_due_idx
  ON public.account_object_deletion_job (state, "nextAttemptAt");
CREATE INDEX IF NOT EXISTS account_object_deletion_job_user_idx
  ON public.account_object_deletion_job ("userId", state);
REVOKE ALL ON TABLE public.account_object_deletion_job FROM PUBLIC;

COMMIT;
