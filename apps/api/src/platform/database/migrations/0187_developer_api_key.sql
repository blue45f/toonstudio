-- 개발자 API 베타 키. 원문은 저장하지 않고 SHA-256 해시만 둔다.
-- 발급은 운영자 활성화 게이트 뒤에 있으며, 베타에서는 읽기 전용 scope만
-- 애플리케이션이 허용한다. 추가형·재실행 안전 migration.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS public.developer_api_key (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  display_prefix text NOT NULL CHECK (char_length(display_prefix) BETWEEN 8 AND 32),
  key_hash text NOT NULL UNIQUE CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  scopes jsonb NOT NULL CHECK (
    jsonb_typeof(scopes) = 'array'
    AND jsonb_array_length(scopes) BETWEEN 1 AND 6
  ),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (expires_at > created_at),
  CHECK (
    (status = 'active' AND revoked_at IS NULL)
    OR (status = 'revoked' AND revoked_at IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS developer_api_key_user_idx
  ON public.developer_api_key (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS developer_api_key_active_user_idx
  ON public.developer_api_key (user_id)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.developer_api_usage (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key_id text NOT NULL REFERENCES public.developer_api_key(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (char_length(scope) BETWEEN 1 AND 80),
  method text NOT NULL CHECK (method IN ('GET', 'POST', 'PATCH', 'PUT', 'DELETE')),
  path_template text NOT NULL CHECK (char_length(path_template) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS developer_api_usage_key_time_idx
  ON public.developer_api_usage (key_id, created_at DESC);
CREATE INDEX IF NOT EXISTS developer_api_usage_user_time_idx
  ON public.developer_api_usage (user_id, created_at DESC);

REVOKE ALL ON TABLE
  public.developer_api_key,
  public.developer_api_usage
FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.developer_api_usage_id_seq FROM PUBLIC;

COMMIT;
