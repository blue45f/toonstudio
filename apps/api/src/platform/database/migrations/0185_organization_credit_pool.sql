-- 조직 풀 지갑(베타·파일럿). 구매 충전 경로는 스키마에서 닫는다:
-- lot source는 구독 포함분·운영자 지급·환불만 허용하고 purchase를 받지 않는다.
-- 배분은 개인 지갑 이전이 아니라 구성원별 월 사용 상한이다.
-- 추가형·재실행 안전 migration. 되돌리려면 운영자 승인 후 수동으로만 지운다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS public.organization_credit_account (
  organization_id text PRIMARY KEY
    REFERENCES public.production_organization(id) ON DELETE CASCADE,
  available_amount bigint NOT NULL DEFAULT 0 CHECK (available_amount >= 0),
  reserved_amount bigint NOT NULL DEFAULT 0 CHECK (reserved_amount >= 0),
  lifetime_granted bigint NOT NULL DEFAULT 0 CHECK (lifetime_granted >= 0),
  lifetime_spent bigint NOT NULL DEFAULT 0 CHECK (lifetime_spent >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS public.organization_credit_lot (
  id text PRIMARY KEY,
  organization_id text NOT NULL
    REFERENCES public.production_organization(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('beta_included', 'admin_grant', 'refund')),
  source_key text NOT NULL CHECK (char_length(source_key) BETWEEN 1 AND 300),
  granted_amount bigint NOT NULL CHECK (granted_amount > 0),
  remaining_amount bigint NOT NULL CHECK (remaining_amount >= 0),
  reserved_amount bigint NOT NULL DEFAULT 0 CHECK (reserved_amount >= 0),
  expires_at timestamptz,
  created_by text REFERENCES public."user"(id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (remaining_amount + reserved_amount <= granted_amount),
  UNIQUE (organization_id, source_key)
);
CREATE INDEX IF NOT EXISTS organization_credit_lot_spendable_idx
  ON public.organization_credit_lot (organization_id, expires_at, created_at)
  WHERE remaining_amount > 0;

CREATE TABLE IF NOT EXISTS public.organization_credit_allocation (
  organization_id text NOT NULL
    REFERENCES public.production_organization(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  monthly_cap bigint NOT NULL CHECK (monthly_cap >= 0),
  updated_by text REFERENCES public."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.organization_credit_reservation (
  id text PRIMARY KEY,
  organization_id text NOT NULL
    REFERENCES public.production_organization(id) ON DELETE CASCADE,
  user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  captured_amount bigint NOT NULL DEFAULT 0 CHECK (captured_amount >= 0),
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'captured', 'released', 'expired')),
  feature_key text NOT NULL DEFAULT '' CHECK (char_length(feature_key) <= 200),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 1 AND 300),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  settled_at timestamptz,
  CHECK (captured_amount <= amount),
  UNIQUE (organization_id, user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS organization_credit_reservation_expiry_idx
  ON public.organization_credit_reservation (organization_id, expires_at)
  WHERE status = 'reserved';
CREATE INDEX IF NOT EXISTS organization_credit_reservation_user_month_idx
  ON public.organization_credit_reservation (organization_id, user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.organization_credit_reservation_lot (
  reservation_id text NOT NULL
    REFERENCES public.organization_credit_reservation(id) ON DELETE CASCADE,
  lot_id text NOT NULL
    REFERENCES public.organization_credit_lot(id) ON DELETE CASCADE,
  amount bigint NOT NULL CHECK (amount > 0),
  captured_amount bigint NOT NULL DEFAULT 0 CHECK (captured_amount >= 0),
  CHECK (captured_amount <= amount),
  PRIMARY KEY (reservation_id, lot_id)
);

CREATE TABLE IF NOT EXISTS public.organization_credit_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id text NOT NULL
    REFERENCES public.production_organization(id) ON DELETE CASCADE,
  user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('grant', 'reserve', 'capture', 'release', 'expire')),
  amount bigint NOT NULL,
  available_after bigint NOT NULL CHECK (available_after >= 0),
  reserved_after bigint NOT NULL CHECK (reserved_after >= 0),
  reference text NOT NULL DEFAULT '' CHECK (char_length(reference) <= 300),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS organization_credit_ledger_org_idx
  ON public.organization_credit_ledger (organization_id, id DESC);

REVOKE ALL ON TABLE
  public.organization_credit_account,
  public.organization_credit_lot,
  public.organization_credit_allocation,
  public.organization_credit_reservation,
  public.organization_credit_reservation_lot,
  public.organization_credit_ledger
FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.organization_credit_ledger_id_seq FROM PUBLIC;

COMMIT;
