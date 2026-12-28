#![forbid(unsafe_code)]
//! `membership-operations` PostgreSQL 17 직접 읽기/쓰기 저장소 (`0075`/`0077` 공유, 자동 DDL 금지).
//! - 공유 테이블·헬퍼(`membership_grant`, `membership_policy_override`, `wallet_lot`, `kst_day_bounds`,
//!   `validate_actor_id`, `map_pg_sqlstate`)는 `pg_rw::membership_wallet`에서 재사용한다.
//! - `membership_policy_change`는 `0077` 트리거 소유 이력 테이블이므로 읽기 전용이다.
//! - `with_query_client` 경로(`list_policy_history`, `list_pending_recoveries`)는 `READ ONLY` 풀러
//!   호환을 위해 `FOR SHARE`를 사용하지 않는다.
//! - 타임스탬프: 조회하는 모든 시각 컬럼은 `timestamptz`(`AT TIME ZONE 'UTC'` ISO-8601 직렬화).

use std::collections::BTreeMap;

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::membership_wallet::{
    kst_day_bounds, map_pg_sqlstate, sql as wallet_sql, validate_actor_id, DAY_MS,
    STAFF_REQUIRED_MSG,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const STORAGE_GRACE_DAYS: u64 = 7;
const MB: u64 = 1_000_000;
const GB: u64 = 1_000 * MB;
const DEFAULT_ADMIN_LIMIT: i64 = 100;
const MAX_ADMIN_LIMIT: i64 = 200;
const MAX_NOTICE_ID_CHARS: usize = 180;
const MAX_NOTICE_LIST: usize = 20;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const INVALID_NOTICE_ID_MSG: &str = "알림 식별자가 올바르지 않아요.";
const DB_REQUEST_ERR_MSG: &str = "데이터베이스 요청을 처리하지 못했어요.";
const DB_UNAVAILABLE_ERR_MSG: &str = "데이터베이스 연결을 사용할 수 없어요.";
const DB_DECODE_ERR_MSG: &str = "데이터베이스 응답 형식을 읽지 못했어요.";

const ACTIVITY_DAILY_LIMITS: [(&str, u64); 6] = [
    ("creator.work.created", 3),
    ("creator.work.published", 2),
    ("community.post.created", 5),
    ("community.comment.created", 10),
    ("fortune.used", 3),
    ("playground.used", 5),
];

const ADVISORY_LOCK_OPS_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtextextended('membership-operations:' || $1::text, 0))"#;
const ADVISORY_LOCK_STORAGE_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtextextended('membership-storage:' || $1::text, 0))"#;
const SELECT_USAGE_EVENT_EXISTS_SQL: &str = r#"SELECT id::text FROM public.membership_resource_usage_event WHERE "userId" = $1::text AND "sourceKey" = $2::text LIMIT 1"#;
const INSERT_USAGE_EVENT_SQL: &str = r#"INSERT INTO public.membership_resource_usage_event (id, "userId", kind, "sourceKey", bytes, metadata) VALUES ($1::text, $2::text, $3::text, $4::text, $5::bigint, $6::jsonb) ON CONFLICT ("userId", "sourceKey") DO NOTHING"#;
const SELECT_WORK_OWNER_SQL: &str =
    r#"SELECT "userId"::text FROM public.creator_work WHERE id = $1::text LIMIT 1"#;
// 읽기 전용 관리자 권한 검증 (`with_query_client` READ ONLY 호환, `FOR SHARE` 미사용).
const SELECT_STAFF_ROLE_RO_SQL: &str = r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;
const SELECT_WORK_ASSET_BYTES_SQL: &str = r#"SELECT COALESCE(SUM(a."byteSize"), 0)::bigint FROM public.creator_work_asset AS a INNER JOIN public.creator_work AS w ON w.id = a."workId" WHERE w."userId" = $1::text"#;
const SELECT_RASTER_ASSET_BYTES_SQL: &str = r#"SELECT COALESCE(SUM(r."byteLength"), 0)::bigint FROM public.creator_work_raster_asset AS r INNER JOIN public.creator_work AS w ON w.id = r."workId" WHERE w."userId" = $1::text"#;
const SELECT_GENERATED_OBJECT_BYTES_SQL: &str = r#"SELECT COALESCE(SUM(objects."byteLength"), 0)::bigint
FROM (SELECT DISTINCT s.purpose, s.digest, s."byteLength"
  FROM public.creator_asset_storage_object AS s
  INNER JOIN public.creator_work_asset_storage_reference AS r
    ON r.purpose = s.purpose AND r."objectDigest" = s.digest AND r.state = 'active'
  INNER JOIN public.creator_work AS w ON w.id = r."workId"
  WHERE w."userId" = $1::text AND s.state = 'active' AND s.purpose IN ('derived', 'export')) AS objects"#;
const SELECT_GENERATED_REF_EXISTS_FOR_OWNER_SQL: &str = r#"SELECT 1 FROM public.creator_work_asset_storage_reference AS r INNER JOIN public.creator_work AS w ON w.id = r."workId" WHERE w."userId" = $1::text AND r.purpose = $2::text AND r."objectDigest" = $3::text AND r.state = 'active' LIMIT 1"#;
const SELECT_OPTIONAL_STORAGE_TABLES_SQL: &str = r#"SELECT (to_regclass('public.studio_bg3d_bundle_revision') IS NOT NULL), (to_regclass('public.studio_work_vrm_cut') IS NOT NULL)"#;
const SELECT_BG3D_BUNDLE_BYTES_SQL: &str = r#"SELECT COALESCE(SUM(b."reservedBytes"), 0)::bigint FROM public.studio_bg3d_bundle_revision AS b INNER JOIN public.creator_work AS w ON w.id = b."workId" WHERE w."userId" = $1::text"#;
const SELECT_WORK_VRM_CUT_BYTES_SQL: &str = r#"SELECT COALESCE(SUM(octet_length(c."sceneText")), 0)::bigint FROM public.studio_work_vrm_cut AS c INNER JOIN public.creator_work AS w ON w.id = c."workId" WHERE w."userId" = $1::text"#;
const SELECT_DAILY_UPLOAD_BYTES_SQL: &str = r#"SELECT COALESCE(SUM(bytes), 0)::bigint FROM public.membership_resource_usage_event WHERE "userId" = $1::text AND kind = 'upload' AND "createdAt" >= $2::text::timestamptz AND "createdAt" < $3::text::timestamptz"#;
const LOCK_RESOURCE_STATE_SQL: &str = r#"SELECT status::text, to_char(("overQuotaSince" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("graceEndsAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.membership_resource_state WHERE "userId" = $1::text FOR UPDATE"#;
const UPSERT_RESOURCE_STATE_SQL: &str = r#"INSERT INTO public.membership_resource_state ("userId", "planId", status, "overQuotaSince", "graceEndsAt", "lastUsageBytes", "lastLimitBytes", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text::timestamptz, $5::text::timestamptz, $6::bigint, $7::bigint, now())
ON CONFLICT ("userId") DO UPDATE SET "planId" = EXCLUDED."planId", status = EXCLUDED.status, "overQuotaSince" = EXCLUDED."overQuotaSince", "graceEndsAt" = EXCLUDED."graceEndsAt", "lastUsageBytes" = EXCLUDED."lastUsageBytes", "lastLimitBytes" = EXCLUDED."lastLimitBytes", "updatedAt" = now()"#;
const INSERT_NOTICE_SQL: &str = r#"INSERT INTO public.membership_notice (id, "userId", type, "dedupeKey", payload) VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb) ON CONFLICT ("userId", "dedupeKey") DO NOTHING"#;
const COUNT_ACTIVITY_LOTS_GROUPED_SQL: &str = r#"SELECT source::text, COUNT(*)::bigint FROM public.wallet_lot WHERE "userId" = $1::text AND asset = 'reward_point' AND source = ANY($2::text[]) AND "createdAt" >= $3::text::timestamptz AND "createdAt" < $4::text::timestamptz GROUP BY source"#;
const LIST_NOTICES_SQL: &str = r#"SELECT id::text, type::text, payload, to_char(("seenAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.membership_notice WHERE "userId" = $1::text ORDER BY ("seenAt" IS NULL) DESC, "createdAt" DESC LIMIT 20"#;
const MARK_NOTICE_SEEN_SQL: &str = r#"UPDATE public.membership_notice SET "seenAt" = COALESCE("seenAt", now()) WHERE id = $1::text AND "userId" = $2::text RETURNING id::text, to_char(("seenAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_POLICY_HISTORY_SQL: &str = r#"SELECT revision::bigint, key::text, "beforeValue", "afterValue", "beforeActive", "afterActive", "changedBy"::text, to_char(("changedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.membership_policy_change ORDER BY revision DESC LIMIT $1::bigint"#;
const LIST_PENDING_RECOVERIES_SQL: &str = r#"SELECT id::text, "userId"::text, activity::text, "sourceRef"::text, reason::text, "requestedAmount"::bigint, "reversedAmount"::bigint, "pendingAmount"::bigint, "actorUserId"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.membership_reward_reversal WHERE "pendingAmount" > 0 ORDER BY "createdAt" DESC LIMIT $1::bigint"#;

#[derive(Debug, Clone, Copy, PartialEq)]
struct PlanPolicy {
    storage_bytes: u64,
    warning_ratio: f64,
    file_max_bytes: u64,
    daily_upload_max_bytes: u64,
}

#[derive(Debug, Clone)]
struct ActiveGrant {
    id: String,
    plan_id: String,
    ends_at: Option<String>,
    ends_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct DerivedResourceState {
    status: &'static str,
    over_quota_since_ms: Option<u64>,
    grace_ends_at_ms: Option<u64>,
    can_upload: bool,
}

/// SQLSTATE·DSN·내부 테이블명을 오류 응답에 노출하지 않는다.
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), DB_REQUEST_ERR_MSG.into());
    }
    PgRwError::Unavailable(DB_UNAVAILABLE_ERR_MSG.into())
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(DB_DECODE_ERR_MSG.into())
}

fn non_negative_u64(raw: i64) -> u64 {
    u64::try_from(raw).unwrap_or(0)
}

fn to_pg_bigint(val: u64) -> i64 {
    i64::try_from(val).unwrap_or(i64::MAX)
}

fn base_plan_policy(plan_id: &str) -> PlanPolicy {
    match plan_id {
        "creator" => PlanPolicy { storage_bytes: 100 * GB, warning_ratio: 0.8, file_max_bytes: GB, daily_upload_max_bytes: 10 * GB },
        "pro" => PlanPolicy { storage_bytes: 500 * GB, warning_ratio: 0.8, file_max_bytes: 2 * GB, daily_upload_max_bytes: 30 * GB },
        "team" => PlanPolicy { storage_bytes: 1_000 * GB, warning_ratio: 0.8, file_max_bytes: 5 * GB, daily_upload_max_bytes: 100 * GB },
        _ => PlanPolicy { storage_bytes: 10 * GB, warning_ratio: 0.8, file_max_bytes: 250 * MB, daily_upload_max_bytes: 2 * GB },
    }
}

fn is_valid_plan_id(plan_id: &str) -> bool {
    matches!(plan_id, "free" | "creator" | "pro" | "team")
}

fn plan_rank(plan_id: &str) -> u8 {
    match plan_id { "creator" => 1, "pro" => 2, "team" => 3, _ => 0 }
}

fn select_highest_plan<'a>(plan_ids: impl IntoIterator<Item = &'a str>) -> &'static str {
    let mut best = "free";
    for id in plan_ids {
        let canonical = match id { "creator" => "creator", "pro" => "pro", "team" => "team", _ => "free" };
        if plan_rank(canonical) > plan_rank(best) {
            best = canonical;
        }
    }
    best
}

fn overridden_u64(val: Option<&Value>, key: &str, fallback: u64) -> u64 {
    val.and_then(|v| v.get("entitlements")).and_then(|e| e.get(key)).and_then(Value::as_u64).unwrap_or(fallback)
}

fn overridden_ratio(val: Option<&Value>, key: &str, fallback: f64) -> f64 {
    val.and_then(|v| v.get("entitlements"))
        .and_then(|e| e.get(key))
        .and_then(Value::as_f64)
        .filter(|r| r.is_finite() && *r > 0.0 && *r <= 1.0)
        .unwrap_or(fallback)
}

pub fn parse_admin_limit(raw: Option<&str>) -> i64 {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| s.parse::<i64>().ok())
        .map_or(DEFAULT_ADMIN_LIMIT, |n| n.clamp(1, MAX_ADMIN_LIMIT))
}

fn normalize_notice_id(raw: &str) -> Result<String, PgRwError> {
    if raw.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_NOTICE_ID_MSG.into()));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_NOTICE_ID_CHARS {
        return Err(PgRwError::BadRequest(INVALID_NOTICE_ID_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn derive_resource_state(
    usage_bytes: u64,
    limit_bytes: u64,
    warning_ratio: f64,
    now_ms: u64,
    existing_over_quota_ms: Option<u64>,
    existing_grace_ends_ms: Option<u64>,
) -> DerivedResourceState {
    if usage_bytes > limit_bytes {
        let over_since = existing_over_quota_ms.unwrap_or(now_ms);
        let grace_ends = existing_grace_ends_ms.unwrap_or_else(|| over_since.saturating_add(STORAGE_GRACE_DAYS * DAY_MS));
        let status = if now_ms < grace_ends { "grace" } else { "read_only" };
        return DerivedResourceState { status, over_quota_since_ms: Some(over_since), grace_ends_at_ms: Some(grace_ends), can_upload: false };
    }
    let warning = limit_bytes > 0 && (usage_bytes as f64) / (limit_bytes as f64) >= warning_ratio;
    DerivedResourceState { status: if warning { "warning" } else { "normal" }, over_quota_since_ms: None, grace_ends_at_ms: None, can_upload: usage_bytes < limit_bytes }
}

fn parse_iso_u64(raw: Option<String>) -> Option<u64> {
    raw.and_then(|s| parse_iso8601_ms(&s)).and_then(|ms| u64::try_from(ms).ok())
}

async fn require_active_user_tx(tx: &Transaction<'_>, user_id: &str) -> Result<(), PgRwError> {
    if tx.query_opt(wallet_sql::SELECT_ACTIVE_USER_SQL, &[&user_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(())
}

async fn require_staff_ro(client: &PgRwClient<'_>, actor_id: &str) -> Result<(), PgRwError> {
    let row = client
        .query_opt(SELECT_STAFF_ROLE_RO_SQL, &[&actor_id])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(STAFF_REQUIRED_MSG.into()))?;
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    match role.as_deref() {
        Some("admin" | "operator") => Ok(()),
        _ => Err(PgRwError::Forbidden(STAFF_REQUIRED_MSG.into())),
    }
}

async fn query_sum_bytes_tx(tx: &Transaction<'_>, sql: &str, user_id: &str) -> Result<u64, PgRwError> {
    let row = tx.query_opt(sql, &[&user_id]).await.map_err(map_pg_error)?;
    match row {
        Some(r) => Ok(non_negative_u64(r.try_get::<_, i64>(0).map_err(decode_err)?)),
        None => Ok(0),
    }
}

async fn ensure_notice_tx(tx: &Transaction<'_>, user_id: &str, notice_type: &str, dedupe_key: &str, payload: &Value) -> Result<(), PgRwError> {
    let notice_id = random_uuid_v4();
    tx.execute(INSERT_NOTICE_SQL, &[&notice_id, &user_id, &notice_type, &dedupe_key, payload]).await.map_err(map_pg_error)?;
    Ok(())
}

async fn read_storage_usage_tx(tx: &Transaction<'_>, user_id: &str) -> Result<(u64, u64, u64), PgRwError> {
    let base_work = query_sum_bytes_tx(tx, SELECT_WORK_ASSET_BYTES_SQL, user_id).await?;
    let raster = query_sum_bytes_tx(tx, SELECT_RASTER_ASSET_BYTES_SQL, user_id).await?;
    let generated = query_sum_bytes_tx(tx, SELECT_GENERATED_OBJECT_BYTES_SQL, user_id).await?;
    let flags = tx.query_opt(SELECT_OPTIONAL_STORAGE_TABLES_SQL, &[]).await.map_err(map_pg_error)?;
    let (has_bg3d, has_vrm_cut) = match flags {
        Some(row) => (row.try_get::<_, bool>(0).map_err(decode_err)?, row.try_get::<_, bool>(1).map_err(decode_err)?),
        None => (false, false),
    };
    let bg3d = if has_bg3d { query_sum_bytes_tx(tx, SELECT_BG3D_BUNDLE_BYTES_SQL, user_id).await? } else { 0 };
    let vrm_cut = if has_vrm_cut { query_sum_bytes_tx(tx, SELECT_WORK_VRM_CUT_BYTES_SQL, user_id).await? } else { 0 };
    Ok((base_work.saturating_add(bg3d).saturating_add(vrm_cut), raster, generated))
}

async fn load_active_grants_tx(tx: &Transaction<'_>, user_id: &str) -> Result<Vec<ActiveGrant>, PgRwError> {
    let rows = tx.query(wallet_sql::LIST_ACTIVE_MEMBERSHIP_GRANTS_SQL, &[&user_id]).await.map_err(map_pg_error)?;
    let mut grants = Vec::with_capacity(rows.len());
    for row in rows {
        let id: String = row.try_get(0).map_err(decode_err)?;
        let plan_id: String = row.try_get(1).map_err(decode_err)?;
        let ends_at: Option<String> = row.try_get(6).map_err(decode_err)?;
        let ends_at_ms = parse_iso_u64(ends_at.clone());
        grants.push(ActiveGrant { id, plan_id, ends_at, ends_at_ms });
    }
    Ok(grants)
}

async fn load_active_overrides_tx(tx: &Transaction<'_>) -> Result<BTreeMap<String, Value>, PgRwError> {
    let rows = tx.query(wallet_sql::SELECT_ACTIVE_POLICY_OVERRIDES_SQL, &[]).await.map_err(map_pg_error)?;
    let mut map = BTreeMap::new();
    for row in rows {
        map.insert(row.try_get::<_, String>(0).map_err(decode_err)?, row.try_get::<_, Value>(1).map_err(decode_err)?);
    }
    Ok(map)
}

async fn read_activity_rewards_tx(
    tx: &Transaction<'_>,
    user_id: &str,
    overrides: &BTreeMap<String, Value>,
    day_start_iso: &str,
    day_end_iso: &str,
) -> Result<Value, PgRwError> {
    let sources: Vec<String> = ACTIVITY_DAILY_LIMITS.iter().map(|(k, _)| format!("activity:{k}")).collect();
    let rows = tx.query(COUNT_ACTIVITY_LOTS_GROUPED_SQL, &[&user_id, &sources, &day_start_iso, &day_end_iso]).await.map_err(map_pg_error)?;
    let mut used_map: BTreeMap<String, u64> = BTreeMap::new();
    for row in rows {
        used_map.insert(row.try_get::<_, String>(0).map_err(decode_err)?, non_negative_u64(row.try_get::<_, i64>(1).map_err(decode_err)?));
    }
    let mut rewards = Map::new();
    for (key, default_limit) in ACTIVITY_DAILY_LIMITS {
        let ovr_key = format!("activity:{key}");
        let limit = overrides.get(&ovr_key).and_then(|v| v.get("dailyGrantLimit")).and_then(Value::as_u64).unwrap_or(default_limit);
        let used = used_map.get(&ovr_key).copied().unwrap_or(0);
        rewards.insert(key.to_string(), json!({ "used": used, "limit": limit, "remaining": limit.saturating_sub(used) }));
    }
    Ok(Value::Object(rewards))
}

async fn reconcile_state_and_notices_tx(
    tx: &Transaction<'_>,
    uid: &str,
    plan_id: &str,
    total_bytes: u64,
    storage_limit: u64,
    warning_ratio: f64,
    now_ms: u64,
) -> Result<(DerivedResourceState, Option<String>, Option<String>), PgRwError> {
    let prev = tx.query_opt(LOCK_RESOURCE_STATE_SQL, &[&uid]).await.map_err(map_pg_error)?;
    let (prev_over, prev_grace) = match prev {
        Some(r) => (
            parse_iso_u64(r.try_get::<_, Option<String>>(1).map_err(decode_err)?),
            parse_iso_u64(r.try_get::<_, Option<String>>(2).map_err(decode_err)?),
        ),
        None => (None, None),
    };
    let derived = derive_resource_state(total_bytes, storage_limit, warning_ratio, now_ms, prev_over, prev_grace);
    let over_iso = derived.over_quota_since_ms.map(format_iso8601_utc);
    let grace_iso = derived.grace_ends_at_ms.map(format_iso8601_utc);
    let (usage_i64, limit_i64) = (to_pg_bigint(total_bytes), to_pg_bigint(storage_limit));
    tx.execute(UPSERT_RESOURCE_STATE_SQL, &[&uid, &plan_id, &derived.status, &over_iso, &grace_iso, &usage_i64, &limit_i64])
        .await
        .map_err(map_pg_error)?;
    let payload = json!({
        "planId": plan_id, "status": derived.status, "usageBytes": total_bytes, "limitBytes": storage_limit,
        "warningRatio": warning_ratio, "overQuotaSince": over_iso, "graceEndsAt": grace_iso,
    });
    match derived.status {
        "warning" => ensure_notice_tx(tx, uid, "storage_warning", &format!("storage-warning:{plan_id}"), &payload).await?,
        "grace" => {
            if let Some(ref iso) = over_iso {
                ensure_notice_tx(tx, uid, "storage_over_quota", &format!("storage-over-quota:{iso}"), &payload).await?;
            }
        }
        "read_only" => {
            if let Some(ref iso) = grace_iso {
                ensure_notice_tx(tx, uid, "storage_read_only", &format!("storage-read-only:{iso}"), &payload).await?;
            }
        }
        _ => {}
    }
    Ok((derived, over_iso, grace_iso))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum UploadQuotaViolation {
    File,
    Storage,
    DailyUpload,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ResourceQuotaError {
    pub quota: &'static str,
}

#[derive(Debug, Clone)]
pub(crate) struct EffectiveResourcePolicy {
    pub plan_id: &'static str,
    pub storage_bytes: u64,
    pub warning_ratio: f64,
    pub file_max_bytes: u64,
    pub daily_upload_max_bytes: u64,
}

pub(crate) async fn resolve_effective_resource_policy_tx(
    tx: &Transaction<'_>,
    user_id: &str,
) -> Result<EffectiveResourcePolicy, PgRwError> {
    let grants = load_active_grants_tx(tx, user_id).await?;
    let overrides = load_active_overrides_tx(tx).await?;
    let plan_id = select_highest_plan(
        grants
            .iter()
            .filter(|g| is_valid_plan_id(&g.plan_id))
            .map(|g| g.plan_id.as_str()),
    );
    let base = base_plan_policy(plan_id);
    let plan_ovr = overrides.get(&format!("plan:{plan_id}"));
    Ok(EffectiveResourcePolicy {
        plan_id,
        storage_bytes: overridden_u64(plan_ovr, "storage.bytes", base.storage_bytes),
        warning_ratio: overridden_ratio(plan_ovr, "storage.warningRatio", base.warning_ratio),
        file_max_bytes: overridden_u64(plan_ovr, "upload.file.maxBytes", base.file_max_bytes),
        daily_upload_max_bytes: overridden_u64(plan_ovr, "upload.daily.maxBytes", base.daily_upload_max_bytes),
    })
}

pub(crate) async fn read_storage_usage_total_tx(
    tx: &Transaction<'_>,
    user_id: &str,
) -> Result<u64, PgRwError> {
    let (work_bytes, raster_bytes, generated_bytes) = read_storage_usage_tx(tx, user_id).await?;
    Ok(work_bytes.saturating_add(raster_bytes).saturating_add(generated_bytes))
}

pub(crate) async fn read_daily_upload_bytes_tx(
    tx: &Transaction<'_>,
    user_id: &str,
    now_ms: u64,
) -> Result<u64, PgRwError> {
    let (_, day_start_ms, day_end_ms) = kst_day_bounds(now_ms);
    let (day_start_iso, day_end_iso) = (format_iso8601_utc(day_start_ms), format_iso8601_utc(day_end_ms));
    let today_row = tx
        .query_opt(SELECT_DAILY_UPLOAD_BYTES_SQL, &[&user_id, &day_start_iso, &day_end_iso])
        .await
        .map_err(map_pg_error)?;
    Ok(match today_row {
        Some(r) => non_negative_u64(r.try_get::<_, i64>(0).map_err(decode_err)?),
        None => 0,
    })
}

fn evaluate_upload_quota(
    current_storage_bytes: u64,
    daily_upload_bytes: u64,
    incoming_bytes: u64,
    largest_file_bytes: u64,
    policy: &EffectiveResourcePolicy,
) -> Option<UploadQuotaViolation> {
    if incoming_bytes == 0 || largest_file_bytes == 0 || incoming_bytes > i64::MAX as u64 || largest_file_bytes > policy.file_max_bytes {
        return Some(UploadQuotaViolation::File);
    }
    if current_storage_bytes.checked_add(incoming_bytes).is_none_or(|next| next > policy.storage_bytes) {
        return Some(UploadQuotaViolation::Storage);
    }
    if daily_upload_bytes.checked_add(incoming_bytes).is_none_or(|next| next > policy.daily_upload_max_bytes) {
        return Some(UploadQuotaViolation::DailyUpload);
    }
    None
}

async fn enforce_upload_quota_for_owner_inner_tx(
    tx: &Transaction<'_>,
    owner_user_id: &str,
    incoming_bytes: u64,
    largest_file_bytes: u64,
    source_key: &str,
    metadata: &Value,
) -> Result<Result<(), UploadQuotaViolation>, PgRwError> {
    if incoming_bytes == 0 || largest_file_bytes == 0 || incoming_bytes > i64::MAX as u64 {
        return Ok(Err(UploadQuotaViolation::File));
    }
    tx.execute(ADVISORY_LOCK_STORAGE_SQL, &[&owner_user_id]).await.map_err(map_pg_error)?;
    let policy = resolve_effective_resource_policy_tx(tx, owner_user_id).await?;
    if tx.query_opt(SELECT_USAGE_EVENT_EXISTS_SQL, &[&owner_user_id, &source_key]).await.map_err(map_pg_error)?.is_some() {
        return Ok(Ok(()));
    }
    let now_ms = unix_timestamp_ms();
    let usage_total = read_storage_usage_total_tx(tx, owner_user_id).await?;
    let daily_bytes = read_daily_upload_bytes_tx(tx, owner_user_id, now_ms).await?;
    let _ = reconcile_state_and_notices_tx(tx, owner_user_id, policy.plan_id, usage_total, policy.storage_bytes, policy.warning_ratio, now_ms).await?;
    if let Some(violation) = evaluate_upload_quota(usage_total, daily_bytes, incoming_bytes, largest_file_bytes, &policy) {
        return Ok(Err(violation));
    }
    let event_id = random_uuid_v4();
    let bytes_i64 = to_pg_bigint(incoming_bytes);
    tx.execute(INSERT_USAGE_EVENT_SQL, &[&event_id, &owner_user_id, &"upload", &source_key, &bytes_i64, metadata]).await.map_err(map_pg_error)?;
    let _ = reconcile_state_and_notices_tx(tx, owner_user_id, policy.plan_id, usage_total.saturating_add(incoming_bytes), policy.storage_bytes, policy.warning_ratio, now_ms).await?;
    Ok(Ok(()))
}

/// 기존 PG17 트랜잭션 안에서 소유자 기준 멤버십 업로드 한도(파일/총 저장공간/일일)를 직렬화·검증·기록한다.
pub(crate) async fn enforce_owner_upload_quota_tx(
    tx: &Transaction<'_>,
    owner_user_id: &str,
    incoming_bytes: u64,
    source_key: &str,
    metadata: &Value,
) -> Result<Result<(), UploadQuotaViolation>, PgRwError> {
    enforce_upload_quota_for_owner_inner_tx(tx, owner_user_id, incoming_bytes, incoming_bytes, source_key, metadata).await
}

pub(crate) async fn enforce_upload_quota_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    incoming_bytes: u64,
    largest_file_bytes: u64,
    source_key: &str,
    metadata: &Value,
) -> Result<Result<(), ResourceQuotaError>, PgRwError> {
    if incoming_bytes == 0 || largest_file_bytes == 0 {
        return Ok(Err(ResourceQuotaError { quota: "file" }));
    }
    let owner_row = tx
        .query_opt(SELECT_WORK_OWNER_SQL, &[&work_id])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("원고를 찾지 못했어요.".into()))?;
    let owner_user_id: String = owner_row.try_get(0).map_err(decode_err)?;
    let res = enforce_upload_quota_for_owner_inner_tx(tx, &owner_user_id, incoming_bytes, largest_file_bytes, source_key, metadata).await?;
    Ok(res.map_err(|v| ResourceQuotaError {
        quota: match v {
            UploadQuotaViolation::File => "file",
            UploadQuotaViolation::Storage => "storage",
            UploadQuotaViolation::DailyUpload => "daily-upload",
        },
    }))
}

pub(crate) async fn enforce_generated_storage_quota_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    purpose: &str,
    digest: &str,
    byte_length: u64,
    source_key: &str,
    metadata: &Value,
) -> Result<Result<(), ResourceQuotaError>, PgRwError> {
    if byte_length == 0 || byte_length > i64::MAX as u64 {
        return Ok(Err(ResourceQuotaError { quota: "file" }));
    }
    let owner_row = tx
        .query_opt(SELECT_WORK_OWNER_SQL, &[&work_id])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("원고를 찾지 못했어요.".into()))?;
    let owner_user_id: String = owner_row.try_get(0).map_err(decode_err)?;
    tx.execute(ADVISORY_LOCK_STORAGE_SQL, &[&owner_user_id]).await.map_err(map_pg_error)?;
    let policy = resolve_effective_resource_policy_tx(tx, &owner_user_id).await?;
    if byte_length > policy.file_max_bytes {
        return Ok(Err(ResourceQuotaError { quota: "file" }));
    }
    if tx.query_opt(SELECT_USAGE_EVENT_EXISTS_SQL, &[&owner_user_id, &source_key]).await.map_err(map_pg_error)?.is_some()
        || tx.query_opt(SELECT_GENERATED_REF_EXISTS_FOR_OWNER_SQL, &[&owner_user_id, &purpose, &digest]).await.map_err(map_pg_error)?.is_some()
    {
        return Ok(Ok(()));
    }
    let now_ms = unix_timestamp_ms();
    let usage_total = read_storage_usage_total_tx(tx, &owner_user_id).await?;
    let _ = reconcile_state_and_notices_tx(tx, &owner_user_id, policy.plan_id, usage_total, policy.storage_bytes, policy.warning_ratio, now_ms).await?;
    if usage_total.checked_add(byte_length).is_none_or(|next| next > policy.storage_bytes) {
        return Ok(Err(ResourceQuotaError { quota: "storage" }));
    }
    let event_id = random_uuid_v4();
    let bytes_i64 = to_pg_bigint(byte_length);
    tx.execute(INSERT_USAGE_EVENT_SQL, &[&event_id, &owner_user_id, &"generated", &source_key, &bytes_i64, metadata]).await.map_err(map_pg_error)?;
    let _ = reconcile_state_and_notices_tx(tx, &owner_user_id, policy.plan_id, usage_total.saturating_add(byte_length), policy.storage_bytes, policy.warning_ratio, now_ms).await?;
    Ok(Ok(()))
}

/// `GET /api/membership/operations/overview`
pub fn get_overview(pool: &PgRwPool, user_id: &str) -> Result<Value, PgRwError> {
    let uid = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    let now_ms = unix_timestamp_ms();
    let (_, day_start_ms, day_end_ms) = kst_day_bounds(now_ms);
    let (day_start_iso, day_end_iso) = (format_iso8601_utc(day_start_ms), format_iso8601_utc(day_end_ms));

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_active_user_tx(tx, &uid).await?;
            tx.execute(ADVISORY_LOCK_OPS_SQL, &[&uid]).await.map_err(map_pg_error)?;
            let grants = load_active_grants_tx(tx, &uid).await?;
            let overrides = load_active_overrides_tx(tx).await?;
            let plan_id = select_highest_plan(grants.iter().filter(|g| is_valid_plan_id(&g.plan_id)).map(|g| g.plan_id.as_str()));
            let base = base_plan_policy(plan_id);
            let plan_ovr = overrides.get(&format!("plan:{plan_id}"));
            let storage_limit = overridden_u64(plan_ovr, "storage.bytes", base.storage_bytes);
            let warning_ratio = overridden_ratio(plan_ovr, "storage.warningRatio", base.warning_ratio);
            let file_max = overridden_u64(plan_ovr, "upload.file.maxBytes", base.file_max_bytes);
            let daily_limit = overridden_u64(plan_ovr, "upload.daily.maxBytes", base.daily_upload_max_bytes);

            let (work_bytes, raster_bytes, generated_bytes) = read_storage_usage_tx(tx, &uid).await?;
            let total_bytes = work_bytes.saturating_add(raster_bytes).saturating_add(generated_bytes);
            let today_row = tx.query_opt(SELECT_DAILY_UPLOAD_BYTES_SQL, &[&uid, &day_start_iso, &day_end_iso]).await.map_err(map_pg_error)?;
            let today_bytes = match today_row {
                Some(r) => non_negative_u64(r.try_get::<_, i64>(0).map_err(decode_err)?),
                None => 0,
            };
            let (derived, over_iso, grace_iso) =
                reconcile_state_and_notices_tx(tx, &uid, plan_id, total_bytes, storage_limit, warning_ratio, now_ms).await?;

            let plan_grants: Vec<&ActiveGrant> = grants.iter().filter(|g| g.plan_id == plan_id).collect();
            let ends_at_ms = if plan_grants.iter().any(|g| g.ends_at_ms.is_none()) {
                None
            } else {
                plan_grants.iter().filter_map(|g| g.ends_at_ms).max()
            };
            let days_left = ends_at_ms.map(|e| if e <= now_ms { 0 } else { (e - now_ms).div_ceil(DAY_MS) });
            if let Some(days) = days_left.filter(|&d| d <= STORAGE_GRACE_DAYS) {
                if let Some(grant) = plan_grants.iter().find(|g| g.ends_at_ms.is_some()) {
                    let payload = json!({ "grantId": grant.id, "planId": grant.plan_id, "endsAt": grant.ends_at, "daysUntilExpiry": days });
                    ensure_notice_tx(tx, &uid, "membership_expiring", &format!("membership-expiring:{}", grant.id), &payload).await?;
                }
            }

            let activity_rewards = read_activity_rewards_tx(tx, &uid, &overrides, &day_start_iso, &day_end_iso).await?;
            let notice_rows = tx.query(LIST_NOTICES_SQL, &[&uid]).await.map_err(map_pg_error)?;
            let mut notices = Vec::with_capacity(notice_rows.len().min(MAX_NOTICE_LIST));
            for row in notice_rows {
                notices.push(json!({
                    "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "type": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "payload": row.try_get::<_, Value>(2).map_err(decode_err)?,
                    "seenAt": row.try_get::<_, Option<String>>(3).map_err(decode_err)?,
                    "createdAt": row.try_get::<_, String>(4).map_err(decode_err)?,
                }));
            }
            let usage_ratio = if storage_limit == 0 {
                if total_bytes > 0 { 1.0 } else { 0.0 }
            } else {
                (total_bytes as f64) / (storage_limit as f64)
            };
            Ok(json!({
                "membership": { "planId": plan_id, "endsAt": ends_at_ms.map(format_iso8601_utc), "daysUntilExpiry": days_left },
                "storage": {
                    "workAssetBytes": work_bytes, "rasterAssetBytes": raster_bytes, "generatedObjectBytes": generated_bytes,
                    "totalBytes": total_bytes, "limitBytes": storage_limit, "warningRatio": warning_ratio,
                    "usageRatio": usage_ratio, "status": derived.status, "canUpload": derived.can_upload,
                    "overQuotaSince": over_iso, "graceEndsAt": grace_iso,
                },
                "upload": {
                    "todayBytes": today_bytes, "dailyLimitBytes": daily_limit,
                    "remainingTodayBytes": daily_limit.saturating_sub(today_bytes), "fileMaxBytes": file_max,
                },
                "activityRewards": activity_rewards,
                "notices": notices,
            }))
        })
    })
}

/// `PATCH /api/membership/operations/notices/:noticeId/seen`
pub fn mark_notice_seen(pool: &PgRwPool, user_id: &str, raw_notice_id: &str) -> Result<Value, PgRwError> {
    let uid = validate_actor_id(user_id, LOGIN_REQUIRED_MSG)?;
    let notice_id = normalize_notice_id(raw_notice_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_active_user_tx(tx, &uid).await?;
            let row = tx.query_opt(MARK_NOTICE_SEEN_SQL, &[&notice_id, &uid]).await.map_err(map_pg_error)?;
            match row {
                Some(r) => Ok(json!({
                    "updated": true,
                    "notice": {
                        "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                        "seenAt": r.try_get::<_, String>(1).map_err(decode_err)?,
                    },
                })),
                None => Ok(json!({ "updated": false, "notice": Value::Null })),
            }
        })
    })
}

/// `GET /api/admin/membership/operations/policy-history` (읽기 전용, `FOR SHARE` 미사용).
pub fn list_policy_history(pool: &PgRwPool, admin_id: &str, raw_limit: Option<&str>) -> Result<Value, PgRwError> {
    let actor = validate_actor_id(admin_id, STAFF_REQUIRED_MSG)?;
    let limit = parse_admin_limit(raw_limit);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_staff_ro(&client, &actor).await?;
            let rows = client.query(LIST_POLICY_HISTORY_SQL, &[&limit]).await.map_err(map_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                items.push(json!({
                    "revision": row.try_get::<_, i64>(0).map_err(decode_err)?,
                    "key": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "beforeValue": row.try_get::<_, Option<Value>>(2).map_err(decode_err)?,
                    "afterValue": row.try_get::<_, Option<Value>>(3).map_err(decode_err)?,
                    "beforeActive": row.try_get::<_, Option<bool>>(4).map_err(decode_err)?,
                    "afterActive": row.try_get::<_, Option<bool>>(5).map_err(decode_err)?,
                    "changedBy": row.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                    "changedAt": row.try_get::<_, String>(7).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// `GET /api/admin/membership/operations/pending-recoveries` (읽기 전용, `FOR SHARE` 미사용).
pub fn list_pending_recoveries(pool: &PgRwPool, admin_id: &str, raw_limit: Option<&str>) -> Result<Value, PgRwError> {
    let actor = validate_actor_id(admin_id, STAFF_REQUIRED_MSG)?;
    let limit = parse_admin_limit(raw_limit);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_staff_ro(&client, &actor).await?;
            let rows = client.query(LIST_PENDING_RECOVERIES_SQL, &[&limit]).await.map_err(map_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                items.push(json!({
                    "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "userId": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "activity": row.try_get::<_, String>(2).map_err(decode_err)?,
                    "sourceRef": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "reason": row.try_get::<_, String>(4).map_err(decode_err)?,
                    "requestedAmount": non_negative_u64(row.try_get::<_, i64>(5).map_err(decode_err)?),
                    "reversedAmount": non_negative_u64(row.try_get::<_, i64>(6).map_err(decode_err)?),
                    "pendingAmount": non_negative_u64(row.try_get::<_, i64>(7).map_err(decode_err)?),
                    "actorUserId": row.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                    "createdAt": row.try_get::<_, String>(9).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 22] = [
        ADVISORY_LOCK_OPS_SQL, ADVISORY_LOCK_STORAGE_SQL, SELECT_USAGE_EVENT_EXISTS_SQL,
        INSERT_USAGE_EVENT_SQL, SELECT_WORK_OWNER_SQL, SELECT_STAFF_ROLE_RO_SQL,
        SELECT_WORK_ASSET_BYTES_SQL, SELECT_RASTER_ASSET_BYTES_SQL,
        SELECT_GENERATED_OBJECT_BYTES_SQL, SELECT_GENERATED_REF_EXISTS_FOR_OWNER_SQL,
        SELECT_OPTIONAL_STORAGE_TABLES_SQL,
        SELECT_BG3D_BUNDLE_BYTES_SQL, SELECT_WORK_VRM_CUT_BYTES_SQL, SELECT_DAILY_UPLOAD_BYTES_SQL,
        LOCK_RESOURCE_STATE_SQL, UPSERT_RESOURCE_STATE_SQL, INSERT_NOTICE_SQL,
        COUNT_ACTIVITY_LOTS_GROUPED_SQL, LIST_NOTICES_SQL, MARK_NOTICE_SEEN_SQL,
        LIST_POLICY_HISTORY_SQL, LIST_PENDING_RECOVERIES_SQL,
    ];
    const RO_SQL: [&str; 3] = [
        SELECT_STAFF_ROLE_RO_SQL, LIST_POLICY_HISTORY_SQL, LIST_PENDING_RECOVERIES_SQL,
    ];

    #[test]
    fn enforces_zero_ddl_utc_iso_and_ro_no_for_share() {
        for stmt in ALL_SQL {
            let up = stmt.to_ascii_uppercase();
            for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "DELETE ", "GRANT ", "REVOKE ", "SETVAL(", "NEXTVAL("] {
                assert!(!up.contains(forbidden), "forbidden token {forbidden:?} in:\n{stmt}");
            }
            let tc = stmt.matches("to_char(").count();
            assert_eq!(tc, stmt.matches("AT TIME ZONE 'UTC'").count(), "missing UTC:\n{stmt}");
            assert_eq!(tc, stmt.matches(r#"'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'"#).count(), "missing ISO fmt:\n{stmt}");
            if up.contains("INSERT INTO ") || up.starts_with("UPDATE ") {
                assert!(!stmt.contains("membership_policy_change"), "must not write trigger-owned history");
            }
        }
        for stmt in RO_SQL {
            let up = stmt.to_ascii_uppercase();
            assert!(!up.contains("FOR SHARE") && !up.contains("FOR UPDATE"), "READ ONLY must not lock:\n{stmt}");
        }
    }

    #[test]
    fn verifies_pure_helpers_limits_and_state_transitions() {
        assert_eq!(select_highest_plan(["free", "creator", "team", "pro"]), "team");
        assert_eq!(select_highest_plan(["invalid"]), "free");
        assert_eq!((parse_admin_limit(None), parse_admin_limit(Some("0")), parse_admin_limit(Some("999")), parse_admin_limit(Some("12.5"))), (100, 1, 200, 100));
        assert!(normalize_notice_id("").is_err() && normalize_notice_id("a\0b").is_err() && normalize_notice_id(&"x".repeat(181)).is_err());
        assert_eq!(normalize_notice_id("  n-1 ").unwrap(), "n-1");
        let ovr = json!({ "entitlements": { "storage.bytes": 50 * GB, "storage.warningRatio": 0.9 } });
        assert_eq!(overridden_u64(Some(&ovr), "storage.bytes", 10 * GB), 50 * GB);
        assert!((overridden_ratio(Some(&ovr), "storage.warningRatio", 0.8) - 0.9).abs() < 1e-9);
        assert!((overridden_ratio(Some(&json!({ "entitlements": { "storage.warningRatio": 1.5 } })), "storage.warningRatio", 0.8) - 0.8).abs() < 1e-9);
        let limit = 10 * GB;
        let warn = derive_resource_state(8 * GB, limit, 0.8, 1_000, None, None);
        assert_eq!((warn.status, warn.can_upload), ("warning", true));
        assert!(!derive_resource_state(limit, limit, 0.8, 1_000, None, None).can_upload);
        let grace = derive_resource_state(limit + 1, limit, 0.8, 1_000, None, None);
        assert_eq!((grace.status, grace.can_upload), ("grace", false));
        let ge = grace.grace_ends_at_ms.unwrap();
        assert_eq!(derive_resource_state(limit + 1, limit, 0.8, ge, grace.over_quota_since_ms, Some(ge)).status, "read_only");
        assert!(matches!(map_pg_sqlstate("23505", DB_REQUEST_ERR_MSG.into()), PgRwError::Conflict { .. }));
        assert!(!DB_REQUEST_ERR_MSG.contains("23505"));
    }
}
