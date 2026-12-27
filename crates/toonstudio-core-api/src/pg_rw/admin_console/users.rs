#![forbid(unsafe_code)]
//! 관리자 회원 관리(8개) PG 17 저장소 — 목록·상세·CSV(BOM+수식중화)·테스트계정(`0097`)·역할·상태·일괄상태·소프트삭제.

use std::collections::{HashMap, HashSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::sql;
use super::{
    append_audit_utc_tx, conflict_err, decode_err, is_missing_table_error, map_admin_pg_error,
    normalize_like_filter, normalize_member_status, normalize_role, parse_bounded_string,
    parse_member_status, parse_role_strict, require_admin_tx, require_staff_client,
    spreadsheet_safe_csv_cell, AdminAccessTier,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::pg_rw::auth::unlink_webhooks::{
    empty_creator_role_profile_v2, format_deleted_email, normalize_suspension_reason,
    DELETE_ALL_USER_ACCOUNTS_SQL, DELETE_ALL_USER_SESSIONS_SQL, SOFT_DELETE_USER_SQL,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const TEST_ACCOUNT_MIGRATION_MISSING_MSG: &str =
    "테스트 계정 구분 마이그레이션이 필요해요. 기존 계정은 변경하지 않았어요.";

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UserListQuery {
    pub q: Option<String>,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
    pub role: Option<String>,
    pub status: Option<String>,
    pub sort: Option<String>,
    pub direction: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TestAccountInput {
    pub is_test_account: bool,
    pub expected_is_test_account: bool,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct NormalizedUserListQuery {
    limit: i64,
    offset: i64,
    search_raw: String,
    search_like: Option<String>,
    role: Option<String>,
    status: Option<String>,
    sort: &'static str,
    direction: &'static str,
}

fn normalize_user_list_query(query: &UserListQuery) -> Result<NormalizedUserListQuery, PgRwError> {
    let limit = query.limit.unwrap_or(50).clamp(1, 200) as i64;
    let offset = query.offset.unwrap_or(0).min(1_000_000) as i64;
    let search_raw = query.q.as_deref().unwrap_or("").trim().to_ascii_lowercase();
    let search_like = normalize_like_filter(query.q.as_deref());
    let role = match query.role.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(r) => Some(parse_role_strict(r).ok_or_else(|| PgRwError::BadRequest("지원하지 않는 역할 필터예요.".to_string()))?.to_string()),
        None => None,
    };
    let status = match query.status.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) => Some(parse_member_status(s).ok_or_else(|| PgRwError::BadRequest("지원하지 않는 상태 필터예요.".to_string()))?.to_string()),
        None => None,
    };
    let sort = if query.sort.as_deref().map(str::trim) == Some("name") { "name" } else { "createdAt" };
    let direction = if query.direction.as_deref().map(str::trim) == Some("asc") { "asc" } else { "desc" };
    Ok(NormalizedUserListQuery { limit, offset, search_raw, search_like, role, status, sort, direction })
}

fn select_list_users_sql(sort: &str, direction: &str) -> &'static str {
    match (sort, direction) {
        ("name", "asc") => sql::LIST_USERS_NAME_ASC_SQL,
        ("name", _) => sql::LIST_USERS_NAME_DESC_SQL,
        (_, "asc") => sql::LIST_USERS_CREATED_ASC_SQL,
        _ => sql::LIST_USERS_CREATED_DESC_SQL,
    }
}

async fn read_test_account_flags_client(
    client: &PgRwClient<'_>,
    user_ids: &[String],
) -> Result<(bool, HashMap<String, bool>), PgRwError> {
    if user_ids.is_empty() { return Ok((true, HashMap::new())); }
    match client.query(sql::SELECT_USER_TEST_ACCOUNT_FLAGS_SQL, &[&user_ids]).await {
        Ok(rows) => {
            let mut flags = HashMap::with_capacity(rows.len());
            for row in &rows {
                flags.insert(row.try_get(0).map_err(decode_err)?, row.try_get(1).map_err(decode_err)?);
            }
            Ok((true, flags))
        }
        Err(err) if is_missing_table_error(&err) => Ok((false, HashMap::new())),
        Err(err) => Err(map_admin_pg_error(err)),
    }
}

/// `GET /api/admin/users` — 회원 목록·활동 수·`0097` 테스트 계정 플래그 조회 (비잠금 읽기 전용).
pub fn list_users(pool: &PgRwPool, actor_id: &str, query: &UserListQuery) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let q = normalize_user_list_query(query)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            let rows = client.query(select_list_users_sql(q.sort, q.direction), &[&q.search_like, &q.role, &q.status, &q.limit, &q.offset]).await.map_err(map_admin_pg_error)?;
            let total: i64 = client.query_opt(sql::COUNT_USERS_SQL, &[&q.search_like, &q.role, &q.status]).await.map_err(map_admin_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(0);
            let mut ids = Vec::with_capacity(rows.len());
            for row in &rows { ids.push(row.try_get::<_, String>(0).map_err(decode_err)?); }
            let (flags_ok, flags) = read_test_account_flags_client(&client, &ids).await?;
            let mut items = Vec::with_capacity(rows.len());
            for (row, id) in rows.iter().zip(ids.iter()) {
                let role: String = row.try_get(3).map_err(decode_err)?;
                let status: String = row.try_get(4).map_err(decode_err)?;
                items.push(json!({
                    "id": id,
                    "isTestAccount": flags_ok.then(|| *flags.get(id).unwrap_or(&false)),
                    "name": row.try_get::<_, Option<String>>(1).map_err(decode_err)?,
                    "email": row.try_get::<_, String>(2).map_err(decode_err)?,
                    "role": normalize_role(&role),
                    "status": normalize_member_status(&status),
                    "suspendedAt": row.try_get::<_, Option<String>>(5).map_err(decode_err)?,
                    "suspensionReason": row.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                    "deletedAt": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                    "createdAt": row.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                    "postCount": row.try_get::<_, i64>(9).map_err(decode_err)?,
                    "reviewCount": row.try_get::<_, i64>(10).map_err(decode_err)?,
                }));
            }
            let has_more = q.offset.saturating_add(items.len() as i64) < total;
            Ok(json!({
                "items": items,
                "meta": {
                    "limit": q.limit, "offset": q.offset, "total": total, "hasMore": has_more,
                    "filters": { "q": q.search_raw, "role": q.role, "status": q.status, "sort": q.sort, "direction": q.direction },
                    "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
                },
            }))
        })
    })
}

/// `GET /api/admin/users/:id/details` — 회원 상세·연동 공급자·병합 이력·활동 요약 (비잠금 읽기 전용).
pub fn get_user_details(pool: &PgRwPool, actor_id: &str, target_user_id: &str) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let target_id = target_user_id.trim().to_string();
    if target_id.is_empty() || target_id.contains('\0') {
        return Err(PgRwError::BadRequest("해당 회원을 찾을 수 없어요.".to_string()));
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff_client(&client, &uid).await?;
            let target = client.query_opt(sql::SELECT_USER_DETAILS_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::BadRequest("해당 회원을 찾을 수 없어요.".to_string()))?;
            let activity = client.query_opt(sql::SELECT_USER_ACTIVITY_COUNTS_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("activity counts missing".to_string()))?;
            let provider_rows = client.query(sql::SELECT_USER_LINKED_PROVIDERS_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?;
            let merge_rows = client.query(sql::SELECT_USER_MERGE_HISTORY_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?;
            let (flags_ok, flags) = read_test_account_flags_client(&client, std::slice::from_ref(&target_id)).await?;

            let mut linked_providers = Vec::with_capacity(provider_rows.len());
            for row in &provider_rows { linked_providers.push(row.try_get::<_, String>(0).map_err(decode_err)?); }
            let mut merge_history = Vec::with_capacity(merge_rows.len());
            for row in &merge_rows {
                merge_history.push(json!({
                    "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "sourceUserId": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "targetUserId": row.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                    "status": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "summary": row.try_get::<_, Value>(4).map_err(decode_err)?,
                    "createdAt": row.try_get::<_, Option<String>>(5).map_err(decode_err)?,
                    "completedAt": row.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                }));
            }
            let role: String = target.try_get(3).map_err(decode_err)?;
            let status: String = target.try_get(4).map_err(decode_err)?;
            let merged_into: Option<String> = target.try_get(5).map_err(decode_err)?;
            Ok(json!({
                "user": {
                    "id": target.try_get::<_, String>(0).map_err(decode_err)?,
                    "name": target.try_get::<_, Option<String>>(1).map_err(decode_err)?,
                    "email": target.try_get::<_, String>(2).map_err(decode_err)?,
                    "role": normalize_role(&role), "status": normalize_member_status(&status),
                    "mergedIntoUserId": merged_into,
                    "suspendedAt": target.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                    "suspensionReason": target.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                    "deletedAt": target.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                    "createdAt": target.try_get::<_, Option<String>>(9).map_err(decode_err)?,
                    "bio": target.try_get::<_, Option<String>>(10).map_err(decode_err)?,
                    "isTestAccount": flags_ok.then(|| *flags.get(&target_id).unwrap_or(&false)),
                },
                "identity": { "linkedProviders": linked_providers, "mergedIntoUserId": merged_into, "mergeHistory": merge_history },
                "activity": {
                    "reviewsCount": activity.try_get::<_, i64>(0).map_err(decode_err)?,
                    "fanPostsCount": activity.try_get::<_, i64>(1).map_err(decode_err)?,
                    "ratingsCount": activity.try_get::<_, i64>(2).map_err(decode_err)?,
                    "totalPaidCents": activity.try_get::<_, i64>(3).map_err(decode_err)?,
                },
            }))
        })
    })
}

pub fn format_users_csv_bom(rows: &[(&str, &str, &str, &str, &str, &str)]) -> String {
    let header = ["ID", "Name", "Email", "Role", "Status", "CreatedAt"].into_iter().map(spreadsheet_safe_csv_cell).collect::<Vec<_>>().join(",");
    let mut out = String::with_capacity(header.len() + rows.len() * 80 + 4);
    out.push('\u{FEFF}');
    out.push_str(&header);
    for &(id, name, email, role, status, created_at) in rows {
        out.push('\n');
        out.push_str(&[id, name, email, role, status, created_at].into_iter().map(spreadsheet_safe_csv_cell).collect::<Vec<_>>().join(","));
    }
    out
}

/// `GET /api/admin/users/export/csv` — BOM 포함·수식 중화 회원 CSV (최대 5,000명) + 감사 기록.
pub fn export_users_csv(pool: &PgRwPool, actor_id: &str) -> Result<String, PgRwError> {
    let uid = actor_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::AdminMutation).await?;
            let rows = tx.query(sql::EXPORT_USERS_CSV_SQL, &[]).await.map_err(map_admin_pg_error)?;
            let mut owned = Vec::with_capacity(rows.len());
            for row in &rows {
                let role: String = row.try_get(3).map_err(decode_err)?;
                let status: String = row.try_get(4).map_err(decode_err)?;
                owned.push((
                    row.try_get::<_, String>(0).map_err(decode_err)?,
                    row.try_get::<_, Option<String>>(1).map_err(decode_err)?.unwrap_or_default(),
                    row.try_get::<_, String>(2).map_err(decode_err)?,
                    normalize_role(&role),
                    normalize_member_status(&status),
                    row.try_get::<_, Option<String>>(5).map_err(decode_err)?.unwrap_or_default(),
                ));
            }
            let refs: Vec<_> = owned.iter().map(|r| (r.0.as_str(), r.1.as_str(), r.2.as_str(), r.3, r.4, r.5.as_str())).collect();
            let csv = format_users_csv_bom(&refs);
            append_audit_utc_tx(tx, &actor, "USER_EXPORT_CSV", "user", None, &json!({ "exportedCount": owned.len() })).await?;
            Ok(csv)
        })
    })
}

pub fn parse_test_account_input(body: &Value) -> Result<TestAccountInput, PgRwError> {
    let obj = body.as_object().ok_or_else(|| PgRwError::BadRequest("유효한 계정 구분 변경이 필요해요.".to_string()))?;
    let bool_err = || PgRwError::BadRequest("계정 구분과 이전 값은 boolean이어야 해요.".to_string());
    let is_test_account = obj.get("isTestAccount").and_then(Value::as_bool).ok_or_else(bool_err)?;
    let expected_is_test_account = obj.get("expectedIsTestAccount").and_then(Value::as_bool).ok_or_else(bool_err)?;
    let reason = obj.get("reason").and_then(Value::as_str).filter(|s| !s.contains('\0')).map(str::trim).unwrap_or("");
    let len = reason.chars().count();
    if len == 0 || len > 300 {
        return Err(PgRwError::BadRequest("변경 사유를 1~300자로 입력해 주세요.".to_string()));
    }
    Ok(TestAccountInput { is_test_account, expected_is_test_account, reason: reason.to_string() })
}

/// `POST /api/admin/users/:id/test-account` — `0097` 내부 테스트 계정 표시 (`admin` 단독 + `FOR UPDATE` + 낙관적 충돌).
pub fn set_user_test_account(pool: &PgRwPool, actor_id: &str, target_user_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let target_id = target_user_id.trim().to_string();
    if target_id.is_empty() || target_id.chars().count() > 200 || target_id.contains('\0') {
        return Err(PgRwError::BadRequest("유효한 대상 회원이 필요해요.".to_string()));
    }
    let input = parse_test_account_input(body)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::MemberMutationAdmin).await?;
            let target = tx.query_opt(sql::LOCK_USER_FOR_UPDATE_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::BadRequest("변경 가능한 대상 회원을 찾을 수 없어요.".to_string()))?;
            let role: String = target.try_get(1).map_err(decode_err)?;
            let status: String = target.try_get(2).map_err(decode_err)?;
            if matches!(normalize_member_status(&status), "deleted" | "merged") {
                return Err(PgRwError::BadRequest("변경 가능한 대상 회원을 찾을 수 없어요.".to_string()));
            }
            if input.is_test_account && matches!(normalize_role(&role), "admin" | "operator") {
                return Err(PgRwError::Forbidden("관리자와 운영자는 테스트 계정으로 지정할 수 없어요.".to_string()));
            }
            let prev_row = tx.query_opt(sql::SELECT_USER_TEST_ACCOUNT_BY_ID_SQL, &[&target_id]).await
                .map_err(|e| if is_missing_table_error(&e) { PgRwError::Unavailable(TEST_ACCOUNT_MIGRATION_MISSING_MSG.to_string()) } else { map_admin_pg_error(e) })?;
            let previous = match prev_row { Some(r) => r.try_get::<_, bool>(0).map_err(decode_err)?, None => false };
            let conflict = || conflict_err(Some("user_test_account_conflict"), "다른 관리자가 계정 구분을 변경했어요. 상세 정보를 다시 열어 확인해 주세요.");
            if previous != input.expected_is_test_account { return Err(conflict()); }
            if previous == input.is_test_account { return Ok(json!({ "ok": true, "id": target_id, "isTestAccount": previous })); }
            let upserted = tx.query_opt(sql::UPSERT_USER_TEST_ACCOUNT_SQL, &[&target_id, &input.is_test_account, &input.reason, &actor.id, &previous]).await
                .map_err(|e| if is_missing_table_error(&e) { PgRwError::Unavailable(TEST_ACCOUNT_MIGRATION_MISSING_MSG.to_string()) } else { map_admin_pg_error(e) })?;
            if upserted.is_none() { return Err(conflict()); }
            append_audit_utc_tx(
                tx, &actor, "USER_TEST_ACCOUNT_CHANGE", "user", Some(&target_id),
                &json!({ "previousIsTestAccount": previous, "isTestAccount": input.is_test_account, "reason": input.reason }),
            ).await?;
            Ok(json!({ "ok": true, "id": target_id, "isTestAccount": input.is_test_account }))
        })
    })
}

/// `POST /api/admin/users/:id/role` — 회원 역할 변경 (`admin` 단독, 자기 자신·병합 계정 차단).
pub fn set_user_role(pool: &PgRwPool, actor_id: &str, target_user_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let target_id = target_user_id.trim().to_string();
    let obj = body.as_object().ok_or_else(|| PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string()))?;
    let role = obj.get("role").and_then(Value::as_str).and_then(parse_role_strict)
        .ok_or_else(|| PgRwError::BadRequest("지원하지 않는 역할이에요.".to_string()))?;
    if target_id.is_empty() || target_id.contains('\0') {
        return Err(PgRwError::BadRequest("대상 사용자가 필요해요.".to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::MemberMutationAdmin).await?;
            if target_id == actor.id { return Err(PgRwError::BadRequest("자기 자신의 역할은 변경할 수 없어요.".to_string())); }
            if tx.query_opt(sql::UPDATE_USER_ROLE_SQL, &[&role, &target_id]).await.map_err(map_admin_pg_error)?.is_none() {
                return Err(PgRwError::BadRequest("대상 사용자를 찾을 수 없어요.".to_string()));
            }
            append_audit_utc_tx(tx, &actor, "USER_ROLE_CHANGE", "user", Some(&target_id), &json!({ "role": role })).await?;
            Ok(json!({ "ok": true, "id": target_id, "role": role }))
        })
    })
}

async fn apply_member_status_tx(
    tx: &Transaction<'_>, target_id: &str, status: &str, reason: &str,
) -> Result<Option<(String, Option<String>, Option<String>, Option<String>)>, PgRwError> {
    let row = if status == "suspended" {
        let opt_reason = normalize_suspension_reason(reason);
        tx.query_opt(sql::UPDATE_USER_STATUS_SUSPENDED_SQL, &[&opt_reason, &target_id]).await.map_err(map_admin_pg_error)?
    } else {
        tx.query_opt(sql::UPDATE_USER_STATUS_ACTIVE_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?
    };
    let Some(row) = row else { return Ok(None); };
    tx.execute(DELETE_ALL_USER_SESSIONS_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?;
    let status_out: String = row.try_get(1).map_err(decode_err)?;
    Ok(Some((
        normalize_member_status(&status_out).to_string(),
        row.try_get(2).map_err(decode_err)?,
        row.try_get(3).map_err(decode_err)?,
        row.try_get(4).map_err(decode_err)?,
    )))
}

/// `POST /api/admin/users/:id/status` — `active`/`suspended` 전환 + `sessionVersion` 증가 + PG `session` 삭제.
pub fn set_user_status(pool: &PgRwPool, actor_id: &str, target_user_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let target_id = target_user_id.trim().to_string();
    let obj = body.as_object().ok_or_else(|| PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string()))?;
    let status = obj.get("status").and_then(Value::as_str).and_then(parse_member_status).filter(|s| matches!(*s, "active" | "suspended"))
        .ok_or_else(|| PgRwError::BadRequest("지원하지 않는 회원 상태예요.".to_string()))?;
    if target_id.is_empty() || target_id.contains('\0') {
        return Err(PgRwError::BadRequest("대상 사용자가 필요해요.".to_string()));
    }
    let reason = parse_bounded_string(obj.get("reason").and_then(Value::as_str), "", 300);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::MemberMutationAdmin).await?;
            if target_id == actor.id { return Err(PgRwError::BadRequest("자기 자신의 상태는 변경할 수 없어요.".to_string())); }
            let Some((next_status, suspended_at, suspension_reason, deleted_at)) = apply_member_status_tx(tx, &target_id, status, &reason).await? else {
                return Err(PgRwError::BadRequest("대상 사용자를 찾을 수 없어요.".to_string()));
            };
            append_audit_utc_tx(tx, &actor, "USER_STATUS_CHANGE", "user", Some(&target_id), &json!({ "status": status, "reason": reason })).await?;
            Ok(json!({ "ok": true, "id": target_id, "status": next_status, "suspendedAt": suspended_at, "suspensionReason": suspension_reason, "deletedAt": deleted_at }))
        })
    })
}

pub fn parse_bulk_user_ids(body: &Value) -> Result<(Vec<String>, &'static str, String), PgRwError> {
    let obj = body.as_object().ok_or_else(|| PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string()))?;
    let status = obj.get("status").and_then(Value::as_str).and_then(parse_member_status).filter(|s| matches!(*s, "active" | "suspended"))
        .ok_or_else(|| PgRwError::BadRequest("지원하지 않는 일괄 상태 변경이에요.".to_string()))?;
    let raw_ids = obj.get("userIds").and_then(Value::as_array).filter(|a| !a.is_empty())
        .ok_or_else(|| PgRwError::BadRequest("대상 회원을 1명 이상 선택해 주세요.".to_string()))?;
    if raw_ids.len() > 200 || raw_ids.iter().any(|v| !v.as_str().is_some_and(|s| !s.trim().is_empty() && !s.contains('\0'))) {
        return Err(PgRwError::BadRequest("유효한 회원 ID를 최대 200개까지 전달해 주세요.".to_string()));
    }
    let (mut seen, mut unique) = (HashSet::with_capacity(raw_ids.len()), Vec::with_capacity(raw_ids.len()));
    for v in raw_ids {
        let id = v.as_str().unwrap_or("").trim().to_string();
        if seen.insert(id.clone()) { unique.push(id); }
    }
    Ok((unique, status, parse_bounded_string(obj.get("reason").and_then(Value::as_str), "", 300)))
}

/// `POST /api/admin/users/bulk-status` — 일괄 상태 변경 (ID 정렬 락 순서 + PG `session` 무효화).
pub fn bulk_set_user_status(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let (unique_ids, status, reason) = parse_bulk_user_ids(body)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::MemberMutationAdmin).await?;
            let requested = unique_ids.len();
            let mut filtered: Vec<String> = unique_ids.into_iter().filter(|id| id != &actor.id).collect();
            let skipped = requested - filtered.len();
            filtered.sort();
            let mut updated = 0_usize;
            for tid in &filtered {
                if apply_member_status_tx(tx, tid, status, &reason).await?.is_some() { updated += 1; }
            }
            append_audit_utc_tx(tx, &actor, "USER_BULK_STATUS_CHANGE", "user", None, &json!({ "userIds": filtered, "status": status, "reason": reason, "updatedCount": updated })).await?;
            Ok(json!({ "ok": true, "count": updated, "requestedCount": requested, "skippedSelfCount": skipped, "missingCount": filtered.len() - updated }))
        })
    })
}

/// `DELETE /api/admin/users/:id` — 소프트 삭제 + 비식별화 + `account`/`session` 정리 + 감사.
pub fn delete_user(pool: &PgRwPool, actor_id: &str, target_user_id: &str, body: Option<&Value>) -> Result<Value, PgRwError> {
    let uid = actor_id.to_string();
    let target_id = target_user_id.trim().to_string();
    if target_id.is_empty() || target_id.contains('\0') {
        return Err(PgRwError::BadRequest("대상 사용자가 필요해요.".to_string()));
    }
    let reason = match body {
        None | Some(Value::Null) => "admin soft delete".to_string(),
        Some(Value::Object(obj)) => parse_bounded_string(obj.get("reason").and_then(Value::as_str), "admin soft delete", 300),
        Some(_) => return Err(PgRwError::BadRequest("요청 본문(JSON 객체)이 필요해요.".to_string())),
    };
    let now_ms = unix_timestamp_ms();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let actor = require_admin_tx(tx, &uid, AdminAccessTier::MemberMutationAdmin).await?;
            if target_id == actor.id { return Err(PgRwError::BadRequest("자기 자신은 삭제할 수 없어요.".to_string())); }
            if tx.query_opt(sql::LOCK_USER_FOR_UPDATE_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?.is_none() {
                return Err(PgRwError::BadRequest("대상 사용자를 찾을 수 없어요.".to_string()));
            }
            let (opt_reason, deleted_email, empty_profile) = (normalize_suspension_reason(&reason), format_deleted_email(&target_id, now_ms), empty_creator_role_profile_v2());
            let row = tx.query_opt(SOFT_DELETE_USER_SQL, &[&target_id, &opt_reason, &deleted_email, &empty_profile]).await.map_err(map_admin_pg_error)?
                .ok_or_else(|| PgRwError::BadRequest("대상 사용자를 찾을 수 없어요.".to_string()))?;
            let deleted_at: Option<String> = row.try_get(4).map_err(decode_err)?;
            tx.execute(DELETE_ALL_USER_ACCOUNTS_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?;
            tx.execute(DELETE_ALL_USER_SESSIONS_SQL, &[&target_id]).await.map_err(map_admin_pg_error)?;
            append_audit_utc_tx(tx, &actor, "USER_SOFT_DELETE", "user", Some(&target_id), &json!({ "reason": reason })).await?;
            Ok(json!({ "ok": true, "id": target_id, "status": "deleted", "deletedAt": deleted_at }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_query_csv_test_account_and_bulk_validation_hold() {
        let q = normalize_user_list_query(&UserListQuery {
            q: Some("  Kim_1 ".into()), limit: Some(999), offset: Some(10),
            role: Some("CREATOR".into()), status: Some("active".into()),
            sort: Some("name".into()), direction: Some("asc".into()),
        }).unwrap();
        assert_eq!((q.limit, q.search_like.as_deref(), q.role.as_deref()), (200, Some(r"%kim\_1%"), Some("creator")));
        assert_eq!(select_list_users_sql(q.sort, q.direction), sql::LIST_USERS_NAME_ASC_SQL);
        assert!(normalize_user_list_query(&UserListQuery { role: Some("superadmin".into()), ..Default::default() }).is_err());

        let csv = format_users_csv_bom(&[("u1", "=cmd|'/C calc'!A0", "a@b.kr", "user", "active", "")]);
        assert!(csv.starts_with('\u{FEFF}') && csv.contains("\"'=cmd|'/C calc'!A0\""));

        let ta = parse_test_account_input(&json!({ "isTestAccount": true, "expectedIsTestAccount": false, "reason": " QA " })).unwrap();
        assert!(ta.is_test_account && !ta.expected_is_test_account && ta.reason == "QA");
        assert!(parse_test_account_input(&json!({ "isTestAccount": true, "expectedIsTestAccount": false, "reason": " " })).is_err());
        assert!(parse_test_account_input(&json!({ "isTestAccount": "true", "expectedIsTestAccount": false, "reason": "ok" })).is_err());

        let (ids, status, reason) = parse_bulk_user_ids(&json!({ "userIds": ["u2", " u1 ", "u2"], "status": "suspended", "reason": " policy " })).unwrap();
        assert_eq!((ids, status, reason.as_str()), (vec!["u2".to_string(), "u1".to_string()], "suspended", "policy"));
        assert!(parse_bulk_user_ids(&json!({ "userIds": ["u1"], "status": "deleted" })).is_err());
        assert!(parse_bulk_user_ids(&json!({ "userIds": [], "status": "active" })).is_err());
    }
}
