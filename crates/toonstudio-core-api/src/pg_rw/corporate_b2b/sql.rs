#![forbid(unsafe_code)]
//! `corporate_b2b` PostgreSQL 17 SQL 정본 (`0043`, `0109`, `0136`, `0145`, `0146`, 자동 DDL 금지).
//! - `admin_audit_logs."createdAt"`만 naive `timestamp without time zone` -> `timezone('UTC', now())`.
//! - 그 외 모든 시각 컬럼은 `timestamptz` -> 조회 시 `AT TIME ZONE 'UTC'` ISO-8601 직렬화.

// 1. 공용 인증·조직·감사·청구 원천 SQL
pub const SELECT_ACTIVE_USER_CLIENT_SQL: &str = r#"SELECT "id"::text FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;
pub const SELECT_ACTIVE_USER_FOR_SHARE_SQL: &str = r#"SELECT "id"::text FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' FOR SHARE"#;
pub const SELECT_ORG_MEMBER_ROLE_CLIENT_SQL: &str = r#"SELECT "role"::text
FROM public.production_organization_member
WHERE "organization_id" = $1::text AND "user_id" = $2::text LIMIT 1"#;
pub const SELECT_ORG_MEMBER_ROLE_FOR_SHARE_SQL: &str = r#"SELECT "role"::text
FROM public.production_organization_member
WHERE "organization_id" = $1::text AND "user_id" = $2::text FOR SHARE"#;
pub const SELECT_STAFF_CLIENT_SQL: &str = r#"SELECT LOWER("role")::text
FROM public."user" WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;
pub const SELECT_ADMIN_FOR_SHARE_SQL: &str = r#"SELECT LOWER("role")::text
FROM public."user" WHERE "id" = $1::text AND "status" = 'active' FOR SHARE"#;
pub const SELECT_AUDIT_ACTOR_SQL: &str = r#"SELECT "id"::text, "email"::text
FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') LIMIT 1"#;
pub const INSERT_ADMIN_AUDIT_LOG_SQL: &str = r#"INSERT INTO public.admin_audit_logs
  (id, "adminId", "adminEmail", action, "targetType", "targetId", details, "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, timezone('UTC', now()))"#;
pub const SELECT_DONE_CHARGE_BY_ORDER_FOR_SHARE_SQL: &str = r#"SELECT
  "amount"::int4,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.team_subscription_charge
WHERE "orderId" = $1::text AND "organizationId" = $2::text AND status = 'DONE'
LIMIT 1 FOR SHARE"#;

// 2. 법인 결제·세금계산서 SQL (0145)
macro_rules! invoice_cols {
    () => {
        r#"id::text, "organizationId"::text, "documentNumber"::text, status::text,
  "sourceType"::text, "sourceId"::text, period::text,
  "supplyAmountKrw"::int4, "vatAmountKrw"::int4, "totalAmountKrw"::int4, currency::text,
  "companyName"::text, "businessNumber"::text, "representativeName"::text, address::text,
  "businessType"::text, "businessCategory"::text, memo::text, "issuedBy"::text,
  to_char(("issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  "cancelReason"::text, "reviewedBy"::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
    };
}

macro_rules! payment_cols {
    ($overdue:literal) => {
        concat!(
            r#"id::text, "organizationId"::text, method::text, status::text, "#,
            $overdue,
            r#", "amountKrw"::int4, currency::text, period::text,
  to_char(("dueAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  reference::text, "bankName"::text, "accountHolder"::text, "accountLast4"::text,
  "adminNote"::text, "createdBy"::text, "reviewedBy"::text,
  to_char(("confirmedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
        )
    };
}

pub const LIST_DONE_TEAM_CHARGES_SQL: &str = r#"SELECT
  "orderId"::text, "orderName"::text, "amount"::int4, "method"::text,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.team_subscription_charge
WHERE "organizationId" = $1::text AND status = 'DONE'
  AND "approvedAt" >= $2::text::timestamptz AND "approvedAt" < $3::text::timestamptz
ORDER BY "approvedAt" ASC, id ASC"#;

pub const AGG_PERIOD_PAYMENTS_SQL: &str = r#"SELECT
  COUNT(*)::bigint,
  COALESCE(SUM("amountKrw") FILTER (WHERE status = 'confirmed'), 0)::bigint,
  COALESCE(SUM("amountKrw") FILTER (WHERE status = 'pending'), 0)::bigint
FROM public.corporate_payment
WHERE "organizationId" = $1::text AND period = $2::text"#;

pub const AGG_PERIOD_INVOICES_SQL: &str = r#"SELECT
  COUNT(*)::bigint,
  COALESCE(SUM("totalAmountKrw") FILTER (WHERE status = 'issued'), 0)::bigint
FROM public.corporate_tax_invoice
WHERE "organizationId" = $1::text AND period = $2::text"#;

pub const AGG_POSTPAID_OUTSTANDING_SQL: &str = r#"SELECT
  COUNT(*)::bigint,
  COALESCE(SUM("amountKrw"), 0)::bigint,
  COALESCE(SUM("amountKrw") FILTER (WHERE "dueAt" < $2::text::timestamptz), 0)::bigint
FROM public.corporate_payment
WHERE "organizationId" = $1::text AND method = 'postpaid' AND status = 'pending'"#;

pub const LIST_INVOICES_SQL: &str = concat!(
    "SELECT ",
    invoice_cols!(),
    r#" FROM public.corporate_tax_invoice
WHERE ($1::text IS NULL OR "organizationId" = $1::text)
  AND ($2::text IS NULL OR status = $2::text)
ORDER BY "createdAt" DESC, id ASC LIMIT $3::bigint"#
);

pub const SELECT_ORG_INVOICE_SQL: &str = concat!(
    "SELECT ",
    invoice_cols!(),
    r#" FROM public.corporate_tax_invoice
WHERE id = $1::text AND "organizationId" = $2::text LIMIT 1"#
);

pub const SELECT_PAYMENT_SOURCE_FOR_SHARE_SQL: &str = r#"SELECT
  status::text, "amountKrw"::int4, period::text
FROM public.corporate_payment
WHERE id = $1::text AND "organizationId" = $2::text LIMIT 1 FOR SHARE"#;

pub const SELECT_INVOICE_EXISTS_BY_SOURCE_SQL: &str = r#"SELECT 1
FROM public.corporate_tax_invoice
WHERE "sourceType" = $1::text AND "sourceId" = $2::text LIMIT 1"#;

pub const SAVEPOINT_ISSUE_INVOICE_SQL: &str = "SAVEPOINT issue_tax_invoice";
pub const RELEASE_SAVEPOINT_ISSUE_INVOICE_SQL: &str = "RELEASE SAVEPOINT issue_tax_invoice";
pub const ROLLBACK_SAVEPOINT_ISSUE_INVOICE_SQL: &str = "ROLLBACK TO SAVEPOINT issue_tax_invoice";

pub const INSERT_INVOICE_SQL: &str = concat!(
    r#"INSERT INTO public.corporate_tax_invoice (
  id, "organizationId", "documentNumber", status, "sourceType", "sourceId", period,
  "supplyAmountKrw", "vatAmountKrw", "totalAmountKrw", currency,
  "companyName", "businessNumber", "representativeName", address,
  "businessType", "businessCategory", memo,
  "issuedBy", "issuedAt", "cancelledAt", "cancelReason", "reviewedBy",
  "createdAt", "updatedAt"
) VALUES (
  $1::text, $2::text, $3::text, 'issued', $4::text, $5::text, $6::text,
  $7::int4, $8::int4, $9::int4, $10::text,
  $11::text, $12::text, $13::text, $14::text,
  $15::text, $16::text, $17::text,
  $18::text, $19::text::timestamptz, NULL, '', NULL,
  $19::text::timestamptz, $19::text::timestamptz
) RETURNING "#,
    invoice_cols!()
);

pub const LOCK_INVOICE_FOR_CANCEL_SQL: &str = r#"SELECT
  "organizationId"::text, "documentNumber"::text, status::text
FROM public.corporate_tax_invoice WHERE id = $1::text LIMIT 1 FOR UPDATE"#;

pub const CANCEL_INVOICE_SQL: &str = concat!(
    r#"UPDATE public.corporate_tax_invoice
SET status = 'cancelled', "cancelledAt" = $2::text::timestamptz,
    "cancelReason" = $3::text, "reviewedBy" = $4::text, "updatedAt" = $2::text::timestamptz
WHERE id = $1::text AND status = 'issued' RETURNING "#,
    invoice_cols!()
);

pub const LIST_PAYMENTS_SQL: &str = concat!(
    "SELECT ",
    payment_cols!(r#"(method = 'postpaid' AND status = 'pending' AND "dueAt" IS NOT NULL AND "dueAt" < $5::text::timestamptz)"#),
    r#" FROM public.corporate_payment
WHERE ($1::text IS NULL OR "organizationId" = $1::text)
  AND ($2::text IS NULL OR status = $2::text)
  AND ($3::text IS NULL OR period = $3::text)
ORDER BY "createdAt" DESC, id ASC LIMIT $4::bigint"#
);

pub const SELECT_ORG_PAYMENT_SQL: &str = concat!(
    "SELECT ",
    payment_cols!(r#"(method = 'postpaid' AND status = 'pending' AND "dueAt" IS NOT NULL AND "dueAt" < $3::text::timestamptz)"#),
    r#" FROM public.corporate_payment
WHERE id = $1::text AND "organizationId" = $2::text LIMIT 1"#
);

pub const INSERT_PAYMENT_SQL: &str = concat!(
    r#"INSERT INTO public.corporate_payment (
  id, "organizationId", method, status, "amountKrw", currency, period,
  "dueAt", reference, "bankName", "accountHolder", "accountLast4",
  "adminNote", "createdBy", "reviewedBy", "confirmedAt", "createdAt", "updatedAt"
) VALUES (
  $1::text, $2::text, $3::text, 'pending', $4::int4, $5::text, $6::text,
  $7::text::timestamptz, $8::text, $9::text, $10::text, $11::text,
  '', $12::text, NULL, NULL, $13::text::timestamptz, $13::text::timestamptz
) RETURNING "#,
    payment_cols!(r#"(method = 'postpaid' AND status = 'pending' AND "dueAt" IS NOT NULL AND "dueAt" < $13::text::timestamptz)"#)
);

pub const LOCK_PAYMENT_FOR_UPDATE_SQL: &str = r#"SELECT
  "organizationId"::text, method::text, status::text, "amountKrw"::int4
FROM public.corporate_payment WHERE id = $1::text LIMIT 1 FOR UPDATE"#;

pub const TRANSITION_PAYMENT_SQL: &str = concat!(
    r#"UPDATE public.corporate_payment
SET status = $2::text, "adminNote" = $3::text, "reviewedBy" = $4::text,
    "confirmedAt" = CASE WHEN $2::text = 'confirmed' THEN $5::text::timestamptz ELSE "confirmedAt" END,
    "updatedAt" = $5::text::timestamptz
WHERE id = $1::text AND status = 'pending' RETURNING "#,
    payment_cols!("false")
);

// 3. 법인 견적서 SQL (0146)
macro_rules! quotation_cols {
    ($expired:literal) => {
        concat!(
            r#"id::text, "organizationId"::text, "documentNumber"::text, status::text, "#,
            $expired,
            r#", "totalAmountKrw"::int4, "supplyAmountKrw"::int4, "vatAmountKrw"::int4, currency::text,
  "companyName"::text, "businessNumber"::text, "representativeName"::text, address::text,
  "businessType"::text, "businessCategory"::text, memo::text,
  to_char(("validUntil" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  "issuedBy"::text,
  to_char(("issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  "acceptedBy"::text,
  to_char(("acceptedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  "convertedToType"::text, "convertedToId"::text, "convertedBy"::text,
  to_char(("convertedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("cancelledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  "cancelReason"::text, "reviewedBy"::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
        )
    };
}

pub const LIST_QUOTATIONS_SQL: &str = concat!(
    "SELECT ",
    quotation_cols!(r#"(status = 'issued' AND "validUntil" <= $4::text::timestamptz)"#),
    r#" FROM public.corporate_quotation
WHERE ($1::text IS NULL OR "organizationId" = $1::text)
  AND (
    $2::text IS NULL
    OR ($2::text = 'expired' AND status = 'issued' AND "validUntil" <= $4::text::timestamptz)
    OR ($2::text = 'issued' AND status = 'issued' AND "validUntil" > $4::text::timestamptz)
    OR ($2::text IN ('draft', 'accepted', 'cancelled') AND status = $2::text)
  )
ORDER BY "createdAt" DESC, id ASC LIMIT $3::bigint"#
);

pub const SELECT_ORG_QUOTATION_SQL: &str = concat!(
    "SELECT ",
    quotation_cols!(r#"(status = 'issued' AND "validUntil" <= $3::text::timestamptz)"#),
    r#" FROM public.corporate_quotation
WHERE id = $1::text AND "organizationId" = $2::text LIMIT 1"#
);

pub const LIST_ITEMS_BY_QUOTATION_IDS_SQL: &str = r#"SELECT
  "quotationId"::text, id::text, kind::text, description::text,
  quantity::int4, "unitPriceKrw"::int4, "amountKrw"::int4, "sortOrder"::int4
FROM public.corporate_quotation_item
WHERE "quotationId" = ANY($1::text[])
ORDER BY "quotationId" ASC, "sortOrder" ASC, id ASC"#;

pub const LIST_ITEMS_FOR_ONE_SQL: &str = r#"SELECT
  id::text, kind::text, description::text,
  quantity::int4, "unitPriceKrw"::int4, "amountKrw"::int4, "sortOrder"::int4
FROM public.corporate_quotation_item
WHERE "quotationId" = $1::text
ORDER BY "sortOrder" ASC, id ASC"#;

pub const SAVEPOINT_INSERT_QUO_SQL: &str = "SAVEPOINT insert_quotation";
pub const RELEASE_SAVEPOINT_INSERT_QUO_SQL: &str = "RELEASE SAVEPOINT insert_quotation";
pub const ROLLBACK_SAVEPOINT_INSERT_QUO_SQL: &str = "ROLLBACK TO SAVEPOINT insert_quotation";

pub const INSERT_QUOTATION_SQL: &str = concat!(
    r#"INSERT INTO public.corporate_quotation (
  id, "organizationId", "documentNumber", status,
  "totalAmountKrw", "supplyAmountKrw", "vatAmountKrw", currency,
  "companyName", "businessNumber", "representativeName", address,
  "businessType", "businessCategory", memo, "validUntil",
  "issuedBy", "issuedAt", "acceptedBy", "acceptedAt",
  "convertedToType", "convertedToId", "convertedBy", "convertedAt",
  "cancelledAt", "cancelReason", "reviewedBy", "createdAt", "updatedAt"
) VALUES (
  $1::text, $2::text, $3::text, 'draft',
  $4::int4, $5::int4, $6::int4, $7::text,
  $8::text, $9::text, $10::text, $11::text,
  $12::text, $13::text, $14::text, $15::text::timestamptz,
  NULL, NULL, NULL, NULL,
  NULL, NULL, NULL, NULL,
  NULL, '', NULL, $16::text::timestamptz, $16::text::timestamptz
) RETURNING "#,
    quotation_cols!("false")
);

pub const INSERT_ITEMS_BATCH_SQL: &str = r#"INSERT INTO public.corporate_quotation_item (
  id, "quotationId", kind, description, quantity, "unitPriceKrw", "amountKrw",
  "sortOrder", "createdAt", "updatedAt"
)
SELECT u.id, $1::text, u.kind, u.description, u.quantity, u.unit_price_krw, u.amount_krw,
  u.sort_order, $9::text::timestamptz, $9::text::timestamptz
FROM unnest(
  $2::text[], $3::text[], $4::text[], $5::int4[], $6::int4[], $7::int4[], $8::int4[]
) AS u(id, kind, description, quantity, unit_price_krw, amount_krw, sort_order)"#;

pub const DELETE_ITEMS_FOR_QUOTATION_SQL: &str = r#"DELETE FROM public.corporate_quotation_item
WHERE "quotationId" = $1::text"#;

pub const LOCK_ORG_QUOTATION_SQL: &str = r#"SELECT
  "documentNumber"::text, status::text,
  to_char(("validUntil" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  ("validUntil" <= $3::text::timestamptz),
  "totalAmountKrw"::int4, "convertedToId"::text
FROM public.corporate_quotation
WHERE id = $1::text AND "organizationId" = $2::text LIMIT 1 FOR UPDATE"#;

pub const LOCK_ADMIN_QUOTATION_SQL: &str = r#"SELECT
  "organizationId"::text, "documentNumber"::text, status::text
FROM public.corporate_quotation WHERE id = $1::text LIMIT 1 FOR UPDATE"#;

pub const UPDATE_DRAFT_QUOTATION_SQL: &str = concat!(
    r#"UPDATE public.corporate_quotation
SET "totalAmountKrw" = $3::int4, "supplyAmountKrw" = $4::int4, "vatAmountKrw" = $5::int4,
    "companyName" = $6::text, "businessNumber" = $7::text, "representativeName" = $8::text,
    address = $9::text, "businessType" = $10::text, "businessCategory" = $11::text,
    memo = $12::text, "validUntil" = $13::text::timestamptz, "updatedAt" = $14::text::timestamptz
WHERE id = $1::text AND "organizationId" = $2::text AND status = 'draft' RETURNING "#,
    quotation_cols!("false")
);

pub const ISSUE_QUOTATION_SQL: &str = concat!(
    r#"UPDATE public.corporate_quotation
SET status = 'issued', "issuedBy" = $3::text, "issuedAt" = $4::text::timestamptz,
    "updatedAt" = $4::text::timestamptz
WHERE id = $1::text AND "organizationId" = $2::text AND status = 'draft' RETURNING "#,
    quotation_cols!(r#"("validUntil" <= $4::text::timestamptz)"#)
);

pub const ACCEPT_QUOTATION_SQL: &str = concat!(
    r#"UPDATE public.corporate_quotation
SET status = 'accepted', "acceptedBy" = $3::text, "acceptedAt" = $4::text::timestamptz,
    "updatedAt" = $4::text::timestamptz
WHERE id = $1::text AND "organizationId" = $2::text AND status = 'issued' RETURNING "#,
    quotation_cols!("false")
);

pub const CANCEL_QUOTATION_SQL: &str = concat!(
    r#"UPDATE public.corporate_quotation
SET status = 'cancelled', "cancelledAt" = $2::text::timestamptz,
    "cancelReason" = $3::text, "reviewedBy" = $4::text, "updatedAt" = $2::text::timestamptz
WHERE id = $1::text AND status IN ('draft', 'issued') RETURNING "#,
    quotation_cols!("false")
);

pub const SELECT_CONV_PAYMENT_FOR_SHARE_SQL: &str = r#"SELECT status::text
FROM public.corporate_payment
WHERE id = $1::text AND "organizationId" = $2::text LIMIT 1 FOR SHARE"#;

pub const CONVERT_QUOTATION_SQL: &str = concat!(
    r#"UPDATE public.corporate_quotation
SET "convertedToType" = $3::text, "convertedToId" = $4::text, "convertedBy" = $5::text,
    "convertedAt" = $6::text::timestamptz, "updatedAt" = $6::text::timestamptz
WHERE id = $1::text AND "organizationId" = $2::text
  AND status = 'accepted' AND "convertedToId" IS NULL RETURNING "#,
    quotation_cols!("false")
);

pub const ALL_SQL_STATEMENTS: &[&str] = &[
    SELECT_ACTIVE_USER_CLIENT_SQL,
    SELECT_ACTIVE_USER_FOR_SHARE_SQL,
    SELECT_ORG_MEMBER_ROLE_CLIENT_SQL,
    SELECT_ORG_MEMBER_ROLE_FOR_SHARE_SQL,
    SELECT_STAFF_CLIENT_SQL,
    SELECT_ADMIN_FOR_SHARE_SQL,
    SELECT_AUDIT_ACTOR_SQL,
    INSERT_ADMIN_AUDIT_LOG_SQL,
    SELECT_DONE_CHARGE_BY_ORDER_FOR_SHARE_SQL,
    LIST_DONE_TEAM_CHARGES_SQL,
    AGG_PERIOD_PAYMENTS_SQL,
    AGG_PERIOD_INVOICES_SQL,
    AGG_POSTPAID_OUTSTANDING_SQL,
    LIST_INVOICES_SQL,
    SELECT_ORG_INVOICE_SQL,
    SELECT_PAYMENT_SOURCE_FOR_SHARE_SQL,
    SELECT_INVOICE_EXISTS_BY_SOURCE_SQL,
    SAVEPOINT_ISSUE_INVOICE_SQL,
    RELEASE_SAVEPOINT_ISSUE_INVOICE_SQL,
    ROLLBACK_SAVEPOINT_ISSUE_INVOICE_SQL,
    INSERT_INVOICE_SQL,
    LOCK_INVOICE_FOR_CANCEL_SQL,
    CANCEL_INVOICE_SQL,
    LIST_PAYMENTS_SQL,
    SELECT_ORG_PAYMENT_SQL,
    INSERT_PAYMENT_SQL,
    LOCK_PAYMENT_FOR_UPDATE_SQL,
    TRANSITION_PAYMENT_SQL,
    LIST_QUOTATIONS_SQL,
    SELECT_ORG_QUOTATION_SQL,
    LIST_ITEMS_BY_QUOTATION_IDS_SQL,
    LIST_ITEMS_FOR_ONE_SQL,
    SAVEPOINT_INSERT_QUO_SQL,
    RELEASE_SAVEPOINT_INSERT_QUO_SQL,
    ROLLBACK_SAVEPOINT_INSERT_QUO_SQL,
    INSERT_QUOTATION_SQL,
    INSERT_ITEMS_BATCH_SQL,
    DELETE_ITEMS_FOR_QUOTATION_SQL,
    LOCK_ORG_QUOTATION_SQL,
    LOCK_ADMIN_QUOTATION_SQL,
    UPDATE_DRAFT_QUOTATION_SQL,
    ISSUE_QUOTATION_SQL,
    ACCEPT_QUOTATION_SQL,
    CANCEL_QUOTATION_SQL,
    SELECT_CONV_PAYMENT_FOR_SHARE_SQL,
    CONVERT_QUOTATION_SQL,
];

pub const QUERY_CLIENT_SQL_STATEMENTS: &[&str] = &[
    SELECT_ACTIVE_USER_CLIENT_SQL,
    SELECT_ORG_MEMBER_ROLE_CLIENT_SQL,
    SELECT_STAFF_CLIENT_SQL,
    LIST_DONE_TEAM_CHARGES_SQL,
    AGG_PERIOD_PAYMENTS_SQL,
    AGG_PERIOD_INVOICES_SQL,
    AGG_POSTPAID_OUTSTANDING_SQL,
    LIST_INVOICES_SQL,
    SELECT_ORG_INVOICE_SQL,
    LIST_PAYMENTS_SQL,
    SELECT_ORG_PAYMENT_SQL,
    LIST_QUOTATIONS_SQL,
    SELECT_ORG_QUOTATION_SQL,
    LIST_ITEMS_BY_QUOTATION_IDS_SQL,
    LIST_ITEMS_FOR_ONE_SQL,
];
