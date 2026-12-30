#![forbid(unsafe_code)]
//! 관리자 프로모션(4)·공지사항(4)·보안 IP 규칙(3) PG17 R/W 저장소 (11개 라우트).
//!
//! 시간 컬럼 계약 (`0043_admin_runtime_schema.sql`):
//! - `admin_promos`, `admin_announcements`, `admin_security_policies`, `admin_audit_logs`의
//!   모든 시각 컬럼은 naive UTC `timestamp without time zone`이다.
//! - 쓰기는 `timezone('UTC', now())` 또는 `(NULLIF($n::text, '')::timestamptz AT TIME ZONE 'UTC')`,
//!   읽기는 `AT TIME ZONE` 없는 `to_char(col, ...)`를 사용한다.
//! - 조회 3개는 `with_query_client` 비잠금 SQL, 변경 8개는 `admin` 전용(`FOR SHARE` + 감사 로그).
//! - 런타임 DDL 금지, DB 오류 원문(SQLSTATE·DSN·SQL 값) 노출 금지.

use std::net::IpAddr;

use serde_json::{json, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const MAX_ACTOR_UTF16_LEN: usize = 256;
const MAX_PROMO_CODE_CHARS: usize = 128;
const MAX_TITLE_CHARS: usize = 160;
const MAX_CONTENT_CHARS: usize = 5_000;
const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const STAFF_ONLY_MSG: &str = "관리자 전용 페이지예요.";
const ADMIN_ONLY_MSG: &str = "이 고위험 변경은 관리자만 실행할 수 있어요.";
const ANNOUNCEMENT_MISSING_MSG: &str = "공지사항을 찾을 수 없어요.";

// ── 인증·감사 (`0043` naive UTC) ──────────────────────────────────────────────
const REQUIRE_ACTOR_CLIENT_SQL: &str = r#"SELECT LOWER("role")::text, "email"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1"#;
const REQUIRE_ACTOR_FOR_SHARE_SQL: &str = r#"SELECT LOWER("role")::text, "email"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1 FOR SHARE"#;
const INSERT_AUDIT_LOG_SQL: &str = r#"INSERT INTO public.admin_audit_logs (id, "adminId", "adminEmail", action, "targetType", "targetId", details, "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text::jsonb, timezone('UTC', now()))"#;

// ── 1. 프로모션 (`admin_promos` naive UTC) ────────────────────────────────────
const LIST_PROMOS_SQL: &str = r#"SELECT id::text, code::text, "discountType"::text, "discountValue"::int4, "maxUses"::int4, "usedCount"::int4, "isActive"::bool, CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char("expiresAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_promos ORDER BY "createdAt" DESC, id DESC"#;
const CHECK_PROMO_CODE_CONFLICT_SQL: &str = r#"SELECT id::text FROM public.admin_promos WHERE id <> $1::text AND upper(code) = upper($2::text) LIMIT 1"#;
const UPSERT_PROMO_BY_ID_SQL: &str = r#"INSERT INTO public.admin_promos (id, code, "discountType", "discountValue", "maxUses", "usedCount", "isActive", "expiresAt", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::int4, $5::int4, 0, $6::bool, (NULLIF($7::text, '')::timestamptz AT TIME ZONE 'UTC'), timezone('UTC', now())) ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, "discountType" = EXCLUDED."discountType", "discountValue" = EXCLUDED."discountValue", "maxUses" = EXCLUDED."maxUses", "isActive" = EXCLUDED."isActive", "expiresAt" = EXCLUDED."expiresAt" RETURNING id::text"#;
const UPSERT_PROMO_BY_CODE_SQL: &str = r#"INSERT INTO public.admin_promos (id, code, "discountType", "discountValue", "maxUses", "usedCount", "isActive", "expiresAt", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::int4, $5::int4, 0, $6::bool, (NULLIF($7::text, '')::timestamptz AT TIME ZONE 'UTC'), timezone('UTC', now())) ON CONFLICT (code) DO UPDATE SET "discountType" = EXCLUDED."discountType", "discountValue" = EXCLUDED."discountValue", "maxUses" = EXCLUDED."maxUses", "isActive" = EXCLUDED."isActive", "expiresAt" = EXCLUDED."expiresAt" RETURNING id::text"#;
const TOGGLE_PROMO_SQL: &str = r#"UPDATE public.admin_promos SET "isActive" = NOT "isActive" WHERE id = $1::text"#;
const DELETE_PROMO_SQL: &str = r#"DELETE FROM public.admin_promos WHERE id = $1::text"#;

// ── 2. 공지사항 (`admin_announcements` naive UTC) ─────────────────────────────
const LIST_ANNOUNCEMENTS_SQL: &str = r#"SELECT id::text, title::text, content::text, level::text, placement::text, "targetRole"::text, "isActive"::bool, CASE WHEN "startsAt" IS NULL THEN NULL ELSE to_char("startsAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, CASE WHEN "endsAt" IS NULL THEN NULL ELSE to_char("endsAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, "createdBy"::text, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_announcements ORDER BY "createdAt" DESC, id DESC"#;
const UPSERT_ANNOUNCEMENT_SQL: &str = r#"INSERT INTO public.admin_announcements (id, title, content, level, placement, "targetRole", "isActive", "startsAt", "endsAt", "createdBy", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bool, (NULLIF($8::text, '')::timestamptz AT TIME ZONE 'UTC'), (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC'), $10::text, timezone('UTC', now())) ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, content = EXCLUDED.content, level = EXCLUDED.level, placement = EXCLUDED.placement, "targetRole" = EXCLUDED."targetRole", "isActive" = EXCLUDED."isActive", "startsAt" = EXCLUDED."startsAt", "endsAt" = EXCLUDED."endsAt""#;
const TOGGLE_ANNOUNCEMENT_SQL: &str = r#"UPDATE public.admin_announcements SET "isActive" = NOT "isActive" WHERE id = $1::text RETURNING id::text, "isActive"::bool"#;
const DELETE_ANNOUNCEMENT_SQL: &str = r#"DELETE FROM public.admin_announcements WHERE id = $1::text RETURNING id::text"#;

// ── 3. 보안 IP 규칙 (`admin_security_policies` naive UTC) ─────────────────────
const LIST_IP_RULES_SQL: &str = r#"SELECT id::text, "ipAddress"::text, reason::text, action::text, "createdBy"::text, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_security_policies ORDER BY "createdAt" DESC, id DESC"#;
const INSERT_IP_RULE_SQL: &str = r#"INSERT INTO public.admin_security_policies (id, "ipAddress", reason, action, "createdBy", "createdAt") VALUES ($1::text, $2::text, $3::text, 'block', $4::text, timezone('UTC', now())) ON CONFLICT ("ipAddress") DO NOTHING RETURNING id::text, reason::text"#;
const SELECT_IP_RULE_BY_IP_SQL: &str = r#"SELECT id::text, reason::text FROM public.admin_security_policies WHERE "ipAddress" = $1::text LIMIT 1"#;
const DELETE_IP_RULE_SQL: &str = r#"DELETE FROM public.admin_security_policies WHERE id = $1::text"#;

#[derive(Debug, Clone, Default)]
pub struct PromoUpsertInput {
    pub id: Option<String>,
    pub code: String,
    pub discount_type: Option<String>,
    pub discount_value: Option<f64>,
    pub max_uses: Option<f64>,
    pub is_active: Option<bool>,
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct AnnouncementUpsertInput {
    pub id: Option<String>,
    pub title: String,
    pub content: Option<String>,
    pub level: Option<String>,
    pub placement: Option<String>,
    pub target_role: Option<String>,
    pub is_active: Option<bool>,
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
}

struct AdminActor {
    id: String,
    email: Option<String>,
}

struct ValidatedPromo {
    explicit_id: bool,
    id: String,
    code: String,
    discount_type: &'static str,
    discount_value: i32,
    max_uses: i32,
    is_active: bool,
    expires_at: Option<String>,
}

fn format_unavailable(context: &str, is_db_error: bool) -> PgRwError {
    let reason = if is_db_error { "database error" } else { "database unavailable" };
    PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: {reason}"), ""))
}

fn map_pg_err(context: &str, err: PgError) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        if db_err.code().code() == "23505" {
            return PgRwError::Conflict {
                code: Some("duplicate_entry".into()),
                message: "이미 등록된 항목이에요.".into(),
                details: None,
            };
        }
    }
    format_unavailable(context, err.as_db_error().is_some())
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_err(ctx, e))
}

fn validate_actor_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.encode_utf16().count() > MAX_ACTOR_UTF16_LEN || trimmed.contains('\0') {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(trimmed.to_string())
}

async fn require_actor(client: &PgRwClient<'_>, actor_id: &str, admin_only: bool, lock_for_share: bool) -> Result<AdminActor, PgRwError> {
    let sql = if lock_for_share { REQUIRE_ACTOR_FOR_SHARE_SQL } else { REQUIRE_ACTOR_CLIENT_SQL };
    let Some(row) = client.query_opt(sql, &[&actor_id]).await.map_err(|e| map_pg_err("admin.ops.auth", e))? else {
        return Err(PgRwError::Forbidden(STAFF_ONLY_MSG.into()));
    };
    let role: String = col(&row, 0, "admin.ops.auth.role")?;
    if !matches!(role.as_str(), "admin" | "operator") {
        return Err(PgRwError::Forbidden(STAFF_ONLY_MSG.into()));
    }
    if admin_only && role != "admin" {
        return Err(PgRwError::Forbidden(ADMIN_ONLY_MSG.into()));
    }
    Ok(AdminActor { id: actor_id.to_string(), email: col(&row, 1, "admin.ops.auth.email")? })
}

async fn insert_audit(
    client: &PgRwClient<'_>,
    actor: &AdminActor,
    action: &str,
    target_type: &str,
    target_id: Option<&str>,
    details: &Value,
) -> Result<(), PgRwError> {
    let audit_id = random_uuid_v4();
    let details_json = serde_json::to_string(details).unwrap_or_else(|_| "{}".to_string());
    client
        .execute(INSERT_AUDIT_LOG_SQL, &[&audit_id, &actor.id, &actor.email, &action, &target_type, &target_id, &details_json])
        .await
        .map_err(|e| map_pg_err("admin.ops.audit", e))?;
    Ok(())
}

fn parse_optional_utc_iso(raw: Option<&str>, err_msg: &str) -> Result<Option<(i64, String)>, PgRwError> {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let ms = parse_iso8601_ms(s).ok_or_else(|| PgRwError::BadRequest(err_msg.into()))?;
    let ms_u64 = u64::try_from(ms).map_err(|_| PgRwError::BadRequest(err_msg.into()))?;
    Ok(Some((ms, format_iso8601_utc(ms_u64))))
}

fn parse_ip_address(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::BadRequest("IP 주소를 입력해 주세요.".into()));
    }
    if let Some((addr_str, rest)) = trimmed.split_once('/') {
        if addr_str.is_empty() || rest.contains('/') {
            return Err(PgRwError::BadRequest("유효한 IP/CIDR 형식이 아니에요.".into()));
        }
        let ip: IpAddr = addr_str.parse().map_err(|_| PgRwError::BadRequest("유효한 IP 주소를 입력해 주세요.".into()))?;
        if rest.is_empty() || rest.len() > 3 || !rest.bytes().all(|b| b.is_ascii_digit()) {
            return Err(PgRwError::BadRequest("CIDR 범위가 유효하지 않아요.".into()));
        }
        let prefix: u16 = rest.parse().map_err(|_| PgRwError::BadRequest("CIDR 범위가 유효하지 않아요.".into()))?;
        let max_prefix = match ip { IpAddr::V4(_) => 32, IpAddr::V6(_) => 128 };
        if prefix == 0 || prefix > max_prefix {
            return Err(PgRwError::BadRequest("CIDR 범위가 유효하지 않아요.".into()));
        }
        return Ok(format!("{ip}/{prefix}"));
    }
    let ip: IpAddr = trimmed.parse().map_err(|_| PgRwError::BadRequest("유효한 IP 주소를 입력해 주세요.".into()))?;
    Ok(ip.to_string())
}

fn validate_promo_input(input: &PromoUpsertInput) -> Result<ValidatedPromo, PgRwError> {
    let code = input.code.trim().to_ascii_uppercase();
    if code.is_empty() || code.chars().count() > MAX_PROMO_CODE_CHARS {
        return Err(PgRwError::BadRequest("프로모션 코드를 입력해 주세요.".into()));
    }
    let discount_type = match input.discount_type.as_deref().map(str::trim) {
        None | Some("") => "percent",
        Some(s) if s.eq_ignore_ascii_case("percent") => "percent",
        Some(s) if s.eq_ignore_ascii_case("fixed") => "fixed",
        Some(_) => return Err(PgRwError::BadRequest("지원하지 않는 할인 유형이에요.".into())),
    };
    let discount_value = match input.discount_value {
        None => 10_i32,
        Some(v) => {
            if !v.is_finite() || v <= 0.0 {
                return Err(PgRwError::BadRequest("할인 값은 0보다 커야 해요.".into()));
            }
            if discount_type == "percent" && !(1.0..=100.0).contains(&v) {
                return Err(PgRwError::BadRequest("정률 할인 값은 1 이상 100 이하여야 해요.".into()));
            }
            if discount_type == "fixed" && !(1.0..=10_000_000.0).contains(&v) {
                return Err(PgRwError::BadRequest("정액 할인 값은 1 이상 10,000,000 이하여야 해요.".into()));
            }
            v.floor() as i32
        }
    };
    let max_uses = match input.max_uses {
        None => 100_i32,
        Some(v) => {
            if !v.is_finite() || !(1.0..=1_000_000_000.0).contains(&v) {
                return Err(PgRwError::BadRequest("최대 사용 횟수는 1 이상 1,000,000,000 이하여야 해요.".into()));
            }
            v.floor() as i32
        }
    };
    let explicit_opt = input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    let expires_at = parse_optional_utc_iso(input.expires_at.as_deref(), "만료 일시가 올바른 날짜가 아니에요.")?.map(|(_, iso)| iso);
    Ok(ValidatedPromo {
        explicit_id: explicit_opt.is_some(),
        id: explicit_opt.unwrap_or_else(random_uuid_v4),
        code,
        discount_type,
        discount_value,
        max_uses,
        is_active: input.is_active.unwrap_or(true),
        expires_at,
    })
}

/// 1. `GET /api/admin/promos` (비잠금 RO 조회)
pub fn get_promos(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_actor(&client, &actor_uid, false, false).await?;
            let rows = client.query(LIST_PROMOS_SQL, &[]).await.map_err(|e| map_pg_err("admin.promos.list", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(json!({
                    "id": col::<String>(row, 0, "adm.pr.id")?,
                    "code": col::<String>(row, 1, "adm.pr.cd")?,
                    "discountType": col::<String>(row, 2, "adm.pr.dt")?,
                    "discountValue": col::<i32>(row, 3, "adm.pr.dv")?,
                    "maxUses": col::<i32>(row, 4, "adm.pr.mu")?,
                    "usedCount": col::<i32>(row, 5, "adm.pr.uc")?,
                    "isActive": col::<bool>(row, 6, "adm.pr.ac")?,
                    "expiresAt": col::<Option<String>>(row, 7, "adm.pr.ex")?,
                    "createdAt": col::<String>(row, 8, "adm.pr.ca")?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 2. `POST /api/admin/promos` (`admin` 전용)
pub fn upsert_promo(pool: &PgRwPool, actor_id: &str, input: &PromoUpsertInput) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let p = validate_promo_input(input)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_actor(&client, &actor_uid, true, true).await?;
            if p.explicit_id
                && client.query_opt(CHECK_PROMO_CODE_CONFLICT_SQL, &[&p.id, &p.code]).await.map_err(|e| map_pg_err("admin.promos.conflict", e))?.is_some()
            {
                return Err(PgRwError::Conflict {
                    code: Some("promo_code_duplicate".into()),
                    message: "이미 사용 중인 프로모션 코드예요.".into(),
                    details: None,
                });
            }
            let sql = if p.explicit_id { UPSERT_PROMO_BY_ID_SQL } else { UPSERT_PROMO_BY_CODE_SQL };
            let Some(row) = client
                .query_opt(sql, &[&p.id, &p.code, &p.discount_type, &p.discount_value, &p.max_uses, &p.is_active, &p.expires_at])
                .await
                .map_err(|e| map_pg_err("admin.promos.upsert", e))?
            else {
                return Err(PgRwError::BadRequest("저장된 프로모션을 확인할 수 없어요. 다시 시도해 주세요.".into()));
            };
            let saved_id: String = col(&row, 0, "adm.pr.sid")?;
            insert_audit(&client, &actor, "PROMO_UPSERT", "promo", Some(&saved_id), &json!({ "code": p.code, "discountType": p.discount_type, "discountValue": p.discount_value })).await?;
            Ok(json!({ "ok": true, "id": saved_id, "code": p.code }))
        })
    })
}

/// 3. `POST /api/admin/promos/:id/toggle` (`admin` 전용)
pub fn toggle_promo(pool: &PgRwPool, actor_id: &str, promo_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let pid = promo_id.trim().to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_actor(&client, &actor_uid, true, true).await?;
            let affected = client.execute(TOGGLE_PROMO_SQL, &[&pid]).await.map_err(|e| map_pg_err("admin.promos.toggle", e))?;
            if affected == 0 {
                return Err(PgRwError::NotFound("프로모션을 찾을 수 없어요.".into()));
            }
            insert_audit(&client, &actor, "PROMO_TOGGLE", "promo", Some(&pid), &crate::http_types::json_empty_object()).await?;
            Ok(json!({ "ok": true, "id": pid }))
        })
    })
}

/// 4. `DELETE /api/admin/promos/:id` (`admin` 전용)
pub fn delete_promo(pool: &PgRwPool, actor_id: &str, promo_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let pid = promo_id.trim().to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_actor(&client, &actor_uid, true, true).await?;
            let affected = client.execute(DELETE_PROMO_SQL, &[&pid]).await.map_err(|e| map_pg_err("admin.promos.delete", e))?;
            if affected == 0 {
                return Err(PgRwError::NotFound("프로모션을 찾을 수 없어요.".into()));
            }
            insert_audit(&client, &actor, "PROMO_DELETE", "promo", Some(&pid), &crate::http_types::json_empty_object()).await?;
            Ok(json!({ "ok": true, "id": pid }))
        })
    })
}

/// 5. `GET /api/admin/announcements` (비잠금 RO 조회)
pub fn get_announcements(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let generated_at = format_iso8601_utc(unix_timestamp_ms());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_actor(&client, &actor_uid, false, false).await?;
            let rows = client.query(LIST_ANNOUNCEMENTS_SQL, &[]).await.map_err(|e| map_pg_err("admin.announcements.list", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(json!({
                    "id": col::<String>(row, 0, "adm.an.id")?,
                    "title": col::<String>(row, 1, "adm.an.tt")?,
                    "content": col::<String>(row, 2, "adm.an.ct")?,
                    "level": col::<String>(row, 3, "adm.an.lv")?,
                    "placement": col::<String>(row, 4, "adm.an.pl")?,
                    "targetRole": col::<String>(row, 5, "adm.an.tr")?,
                    "isActive": col::<bool>(row, 6, "adm.an.ac")?,
                    "startsAt": col::<Option<String>>(row, 7, "adm.an.sa")?,
                    "endsAt": col::<Option<String>>(row, 8, "adm.an.ea")?,
                    "createdBy": col::<Option<String>>(row, 9, "adm.an.cb")?,
                    "createdAt": col::<String>(row, 10, "adm.an.ca")?,
                }));
            }
            let total = items.len();
            Ok(json!({ "items": items, "meta": { "total": total, "generatedAt": generated_at } }))
        })
    })
}

/// 6. `POST /api/admin/announcements` (`admin` 전용)
pub fn upsert_announcement(pool: &PgRwPool, actor_id: &str, input: &AnnouncementUpsertInput) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err(PgRwError::BadRequest("공지사항 제목을(를) 입력해 주세요.".into()));
    }
    if title.chars().count() > MAX_TITLE_CHARS {
        return Err(PgRwError::BadRequest("공지사항 제목은(는) 160자 이하로 입력해 주세요.".into()));
    }
    let content = input.content.as_deref().unwrap_or("").trim().to_string();
    if content.chars().count() > MAX_CONTENT_CHARS {
        return Err(PgRwError::BadRequest("내용은 5000자 이하로 입력해 주세요.".into()));
    }
    let id = input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()).map_or_else(random_uuid_v4, str::to_string);
    let level = input.level.as_deref().unwrap_or("info").trim().to_ascii_lowercase();
    if !matches!(level.as_str(), "info" | "warning" | "critical") {
        return Err(PgRwError::BadRequest("지원하지 않는 공지 수준 값이에요.".into()));
    }
    let placement = input.placement.as_deref().unwrap_or("top_banner").trim().to_ascii_lowercase();
    if !matches!(placement.as_str(), "top_banner" | "popup_modal" | "community_top") {
        return Err(PgRwError::BadRequest("지원하지 않는 노출 위치 값이에요.".into()));
    }
    let target_role = input.target_role.as_deref().unwrap_or("all").trim().to_ascii_lowercase();
    if !matches!(target_role.as_str(), "all" | "user" | "creator" | "operator" | "admin") {
        return Err(PgRwError::BadRequest("지원하지 않는 대상 역할 값이에요.".into()));
    }
    let is_active = input.is_active.unwrap_or(true);
    let starts = parse_optional_utc_iso(input.starts_at.as_deref(), "시작 일시이(가) 올바른 날짜가 아니에요.")?;
    let ends = parse_optional_utc_iso(input.ends_at.as_deref(), "종료 일시이(가) 올바른 날짜가 아니에요.")?;
    if let (Some((s_ms, _)), Some((e_ms, _))) = (&starts, &ends) {
        if e_ms <= s_ms {
            return Err(PgRwError::BadRequest("종료 일시는 시작 일시보다 뒤여야 해요.".into()));
        }
    }
    let (starts_at, ends_at) = (starts.map(|(_, iso)| iso), ends.map(|(_, iso)| iso));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_actor(&client, &actor_uid, true, true).await?;
            client
                .execute(UPSERT_ANNOUNCEMENT_SQL, &[&id, &title, &content, &level, &placement, &target_role, &is_active, &starts_at, &ends_at, &actor.id])
                .await
                .map_err(|e| map_pg_err("admin.announcements.upsert", e))?;
            insert_audit(&client, &actor, "ANNOUNCEMENT_UPSERT", "announcement", Some(&id), &json!({
                "title": title, "level": level, "placement": placement, "targetRole": target_role,
                "isActive": is_active, "startsAt": starts_at, "endsAt": ends_at,
            })).await?;
            Ok(json!({ "ok": true, "id": id, "title": title, "startsAt": starts_at, "endsAt": ends_at }))
        })
    })
}

/// 7. `POST /api/admin/announcements/:id/toggle` (`admin` 전용)
pub fn toggle_announcement(pool: &PgRwPool, actor_id: &str, announcement_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let aid = announcement_id.trim().to_string();
    if aid.is_empty() {
        return Err(PgRwError::BadRequest("공지사항 ID가 필요해요.".into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_actor(&client, &actor_uid, true, true).await?;
            let Some(row) = client.query_opt(TOGGLE_ANNOUNCEMENT_SQL, &[&aid]).await.map_err(|e| map_pg_err("admin.announcements.toggle", e))? else {
                return Err(PgRwError::BadRequest(ANNOUNCEMENT_MISSING_MSG.into()));
            };
            let is_active: bool = col(&row, 1, "adm.an.tg")?;
            insert_audit(&client, &actor, "ANNOUNCEMENT_TOGGLE", "announcement", Some(&aid), &json!({ "isActive": is_active })).await?;
            Ok(json!({ "ok": true, "id": aid, "isActive": is_active }))
        })
    })
}

/// 8. `DELETE /api/admin/announcements/:id` (`admin` 전용)
pub fn delete_announcement(pool: &PgRwPool, actor_id: &str, announcement_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let aid = announcement_id.trim().to_string();
    if aid.is_empty() {
        return Err(PgRwError::BadRequest("공지사항 ID가 필요해요.".into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_actor(&client, &actor_uid, true, true).await?;
            if client.query_opt(DELETE_ANNOUNCEMENT_SQL, &[&aid]).await.map_err(|e| map_pg_err("admin.announcements.delete", e))?.is_none() {
                return Err(PgRwError::BadRequest(ANNOUNCEMENT_MISSING_MSG.into()));
            }
            insert_audit(&client, &actor, "ANNOUNCEMENT_DELETE", "announcement", Some(&aid), &crate::http_types::json_empty_object()).await?;
            Ok(json!({ "ok": true, "id": aid }))
        })
    })
}

/// 9. `GET /api/admin/security/ip-rules` (비잠금 RO 조회)
pub fn get_ip_rules(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_actor(&client, &actor_uid, false, false).await?;
            let rows = client.query(LIST_IP_RULES_SQL, &[]).await.map_err(|e| map_pg_err("admin.security.ip_rules.list", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(json!({
                    "id": col::<String>(row, 0, "adm.ip.id")?,
                    "ipAddress": col::<String>(row, 1, "adm.ip.ad")?,
                    "reason": col::<String>(row, 2, "adm.ip.rs")?,
                    "action": col::<String>(row, 3, "adm.ip.ac")?,
                    "createdBy": col::<Option<String>>(row, 4, "adm.ip.cb")?,
                    "createdAt": col::<String>(row, 5, "adm.ip.ca")?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 10. `POST /api/admin/security/ip-rules` (`admin` 전용)
pub fn add_ip_rule(pool: &PgRwPool, actor_id: &str, ip_address: &str, reason: Option<&str>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let normalized_ip = parse_ip_address(ip_address)?;
    let safe_reason = reason.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("보안 우려 IP 차단").to_string();
    let new_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_actor(&client, &actor_uid, true, true).await?;
            let saved = match client
                .query_opt(INSERT_IP_RULE_SQL, &[&new_id, &normalized_ip, &safe_reason, &actor.id])
                .await
                .map_err(|e| map_pg_err("admin.security.ip_rules.add", e))?
            {
                Some(row) => Some(row),
                None => client.query_opt(SELECT_IP_RULE_BY_IP_SQL, &[&normalized_ip]).await.map_err(|e| map_pg_err("admin.security.ip_rules.find", e))?,
            };
            let Some(row) = saved else {
                return Err(PgRwError::BadRequest("저장된 IP 규칙을 확인할 수 없어요. 다시 시도해 주세요.".into()));
            };
            let (saved_id, saved_reason): (String, String) = (col(&row, 0, "adm.ip.sid")?, col(&row, 1, "adm.ip.srs")?);
            insert_audit(&client, &actor, "SECURITY_IP_BLOCK", "security", Some(&saved_id), &json!({ "ipAddress": normalized_ip, "reason": saved_reason })).await?;
            Ok(json!({ "ok": true, "id": saved_id, "ipAddress": normalized_ip }))
        })
    })
}

/// 11. `DELETE /api/admin/security/ip-rules/:id` (`admin` 전용)
pub fn delete_ip_rule(pool: &PgRwPool, actor_id: &str, rule_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let rid = rule_id.trim().to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_actor(&client, &actor_uid, true, true).await?;
            let affected = client.execute(DELETE_IP_RULE_SQL, &[&rid]).await.map_err(|e| map_pg_err("admin.security.ip_rules.del", e))?;
            if affected == 0 {
                return Err(PgRwError::NotFound("IP 규칙을 찾을 수 없어요.".into()));
            }
            insert_audit(&client, &actor, "SECURITY_IP_UNBLOCK", "security", Some(&rid), &crate::http_types::json_empty_object()).await?;
            Ok(json!({ "ok": true, "id": rid }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: &[&str] = &[
        REQUIRE_ACTOR_CLIENT_SQL, REQUIRE_ACTOR_FOR_SHARE_SQL, INSERT_AUDIT_LOG_SQL,
        LIST_PROMOS_SQL, CHECK_PROMO_CODE_CONFLICT_SQL, UPSERT_PROMO_BY_ID_SQL,
        UPSERT_PROMO_BY_CODE_SQL, TOGGLE_PROMO_SQL, DELETE_PROMO_SQL,
        LIST_ANNOUNCEMENTS_SQL, UPSERT_ANNOUNCEMENT_SQL, TOGGLE_ANNOUNCEMENT_SQL,
        DELETE_ANNOUNCEMENT_SQL, LIST_IP_RULES_SQL, INSERT_IP_RULE_SQL,
        SELECT_IP_RULE_BY_IP_SQL, DELETE_IP_RULE_SQL,
    ];

    #[test]
    fn sql_constants_are_ddl_free_naive_utc_and_ro_lock_free() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for ddl in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
                assert!(!upper.contains(ddl), "DDL {ddl} in {sql}");
            }
        }
        for ro_sql in [
            REQUIRE_ACTOR_CLIENT_SQL, LIST_PROMOS_SQL, CHECK_PROMO_CODE_CONFLICT_SQL,
            LIST_ANNOUNCEMENTS_SQL, LIST_IP_RULES_SQL, SELECT_IP_RULE_BY_IP_SQL,
        ] {
            let upper = ro_sql.to_ascii_uppercase();
            for lock in ["FOR SHARE", "FOR UPDATE", "INSERT ", "UPDATE ", "DELETE "] {
                assert!(!upper.contains(lock), "lock/write {lock} in RO SQL: {ro_sql}");
            }
        }
        for read_sql in [LIST_PROMOS_SQL, LIST_ANNOUNCEMENTS_SQL, LIST_IP_RULES_SQL] {
            assert!(!read_sql.contains("AT TIME ZONE"));
            assert!(read_sql.contains("to_char("));
        }
        for write_sql in [INSERT_AUDIT_LOG_SQL, UPSERT_PROMO_BY_ID_SQL, UPSERT_PROMO_BY_CODE_SQL, UPSERT_ANNOUNCEMENT_SQL, INSERT_IP_RULE_SQL] {
            assert!(write_sql.contains("timezone('UTC', now())"));
        }
        assert!(UPSERT_PROMO_BY_ID_SQL.contains("timestamptz AT TIME ZONE 'UTC'"));
        assert!(UPSERT_ANNOUNCEMENT_SQL.contains("timestamptz AT TIME ZONE 'UTC'"));
    }

    #[test]
    fn validates_ip_cidr_promos_timestamps_and_redacts_errors() {
        assert_eq!(parse_ip_address("203.0.113.10").unwrap(), "203.0.113.10");
        assert_eq!(parse_ip_address("203.0.113.0/24").unwrap(), "203.0.113.0/24");
        assert_eq!(parse_ip_address("2001:db8::/32").unwrap(), "2001:db8::/32");
        for bad in ["0.0.0.0/0", "203.0.113.0/33", "203.0.113.0/24oops", "not-an-ip"] {
            assert!(parse_ip_address(bad).is_err(), "expected error for {bad}");
        }
        let promo = validate_promo_input(&PromoUpsertInput {
            code: " spring2026 ".into(), discount_type: Some("percent".into()),
            discount_value: Some(25.0), max_uses: Some(50.0),
            expires_at: Some("2026-12-31T00:00:00.000Z".into()), ..PromoUpsertInput::default()
        }).unwrap();
        assert_eq!((promo.code.as_str(), promo.discount_type, promo.discount_value, promo.max_uses, promo.is_active), ("SPRING2026", "percent", 25, 50, true));
        assert_eq!(promo.expires_at.as_deref(), Some("2026-12-31T00:00:00.000Z"));
        assert!(validate_promo_input(&PromoUpsertInput { code: "X".into(), discount_type: Some("percent".into()), discount_value: Some(101.0), ..PromoUpsertInput::default() }).is_err());
        assert!(parse_optional_utc_iso(Some("invalid-date"), "bad").is_err());
        assert!(parse_optional_utc_iso(Some("1969-12-31T23:59:59Z"), "bad").is_err());
        assert_eq!(format_unavailable("admin.promos", true).to_string(), "postgres rw unavailable: admin.promos: database error");
        assert!(!format_unavailable(concat!("postgres", "://", "u:s3cr3t@h/db"), false).to_string().contains("s3cr3t"));
    }
}
