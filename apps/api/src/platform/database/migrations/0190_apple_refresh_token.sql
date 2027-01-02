-- Apple refresh token 암호화 저장과 인가 해지(revoke) 상태.
-- 로그인·연결·재인증에서 받은 refresh token을 AES-256-GCM 봉투로만
-- 저장하고, 연동 해제·탈퇴·관리자 삭제 시 Apple revoke를 호출한다.
-- 평문 토큰 컬럼은 두지 않으며, 해지 완료 시 암호문도 비운다.
-- 추가형·재실행 안전 migration.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS public.apple_refresh_token (
  id text PRIMARY KEY,
  "userId" text NOT NULL
    CHECK (length("userId") BETWEEN 1 AND 128),
  "providerAccountId" text NOT NULL UNIQUE
    CHECK (length("providerAccountId") BETWEEN 1 AND 512),
  -- AES-256-GCM 봉투(v1.<iv>.<tag>.<ciphertext>)만 저장한다.
  "encryptedRefreshToken" text
    CHECK (
      "encryptedRefreshToken" IS NULL
      OR "encryptedRefreshToken" ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'
    ),
  state text NOT NULL DEFAULT 'active'
    CHECK (state IN ('active', 'revoke_pending', 'revoke_failed', 'revoked')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  "nextAttemptAt" timestamptz,
  "lastErrorCode" text
    CHECK ("lastErrorCode" IS NULL OR length("lastErrorCode") BETWEEN 1 AND 64),
  "revokedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- 해지 완료 행은 암호문을 남기지 않는다.
  CHECK (state <> 'revoked' OR "encryptedRefreshToken" IS NULL)
);
CREATE INDEX IF NOT EXISTS apple_refresh_token_due_idx
  ON public.apple_refresh_token (state, "nextAttemptAt");
CREATE INDEX IF NOT EXISTS apple_refresh_token_user_idx
  ON public.apple_refresh_token ("userId", state);
REVOKE ALL ON TABLE public.apple_refresh_token FROM PUBLIC;

COMMIT;
