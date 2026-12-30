#![forbid(unsafe_code)]
//! 카페 거버넌스 14개 라우트 PG17 직접 구현(멤버십·회원·역할·소유권 이전·가입요청·초대·차단·로그).
//!
//! - 소유권 이전은 `uq_community_cafe_single_owner` 부분 유니크 인덱스를 지키도록
//!   단일 `with_rw_tx` 안에서 반드시 1) 기존 owner -> admin 강등, 2) 대상 -> owner 승격 순으로 실행한다.
//! - 초대 목록/생성/검증 응답에는 `codeHash`를 절대 노출하지 않는다.

use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::{
    base64url_encode, format_iso8601_utc, parse_iso8601_ms, random_bytes, random_uuid_v4,
    sha256_hex, unix_timestamp_ms,
};
use crate::http_types::percent_encode_component;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::cafes::{
    insert_moderation_log_tx, load_cafe_by_id_tx, load_cafe_by_slug_tx_for_update,
    load_viewer_state_tx, require_manage_role_client, require_manage_role_tx,
    require_moderate_role_client, require_moderate_role_tx,
};
use super::sql;
use super::{
    clean_inline, clean_multiline, conflict_err, decode_err, decode_json_object_text,
    map_community_pg_error, parse_enum, parse_limit_usize, require_user_401, role_rank,
    value_as_string, COMMUNITY_CAFE_ROLES, MAX_BAN_REASON, MAX_JOIN_MESSAGE,
};

const DAY_MS: u64 = 24 * 60 * 60_000;
const MAX_BAN_DURATION_MS: u64 = 366 * DAY_MS;

fn parse_positive_f64(val: Option<&Value>) -> Option<f64> {
    match val? {
        Value::Number(n) => n.as_f64().filter(|f| f.is_finite() && *f > 0.0),
        Value::String(s) => s.trim().parse::<f64>().ok().filter(|f| f.is_finite() && *f > 0.0),
        _ => None,
    }
}

fn parse_ban_expiry_iso(raw: Option<&Value>, now_ms: u64) -> Result<Option<String>, PgRwError> {
    let cleaned = clean_inline(&value_as_string(raw), 80);
    if cleaned.is_empty() {
        return Ok(None);
    }
    let parsed = parse_iso8601_ms(&cleaned)
        .and_then(|v| u64::try_from(v).ok())
        .filter(|&ms| ms > now_ms)
        .ok_or_else(|| PgRwError::BadRequest("차단 만료 시각은 현재 이후여야 해요.".into()))?;
    if parsed > now_ms.saturating_add(MAX_BAN_DURATION_MS) {
        return Err(PgRwError::BadRequest("차단 기간은 최대 1년까지 설정할 수 있어요.".into()));
    }
    Ok(Some(format_iso8601_utc(parsed)))
}

fn map_member_row(r: &Row) -> Result<Value, PgRwError> {
    let user_id: String = r.try_get(0).map_err(decode_err)?;
    let name: Option<String> = r.try_get(1).map_err(decode_err)?;
    let avatar: Option<String> = r.try_get(2).map_err(decode_err)?;
    let raw_role: String = r.try_get(3).map_err(decode_err)?;
    let joined_at: String = r.try_get(4).map_err(decode_err)?;
    Ok(json!({
        "userId": user_id,
        "name": name.unwrap_or_else(|| "알 수 없음".to_string()),
        "avatar": avatar,
        "role": parse_enum(&raw_role, &COMMUNITY_CAFE_ROLES, "member"),
        "joinedAt": joined_at,
    }))
}

fn map_join_request_row(r: &Row) -> Result<Value, PgRwError> {
    let status_raw: String = r.try_get(5).map_err(decode_err)?;
    let status = parse_enum(&status_raw, &["pending", "approved", "rejected", "cancelled"], "pending");
    let user_name: Option<String> = r.try_get(2).map_err(decode_err)?;
    Ok(json!({
        "id": r.try_get::<_, String>(0).map_err(decode_err)?,
        "userId": r.try_get::<_, String>(1).map_err(decode_err)?,
        "userName": user_name.unwrap_or_else(|| "알 수 없음".to_string()),
        "userAvatar": r.try_get::<_, Option<String>>(3).map_err(decode_err)?,
        "message": r.try_get::<_, String>(4).map_err(decode_err)?,
        "status": status,
        "reviewedBy": r.try_get::<_, Option<String>>(6).map_err(decode_err)?,
        "reviewedAt": r.try_get::<_, Option<String>>(7).map_err(decode_err)?,
        "createdAt": r.try_get::<_, String>(8).map_err(decode_err)?,
        "updatedAt": r.try_get::<_, String>(9).map_err(decode_err)?,
    }))
}

fn map_invite_row(r: &Row) -> Result<Value, PgRwError> {
    let created_by: Option<String> = r.try_get(1).map_err(decode_err)?;
    let creator_name_opt: Option<String> = r.try_get(2).map_err(decode_err)?;
    let creator_name = if created_by.is_some() {
        creator_name_opt.as_deref().unwrap_or("알 수 없음")
    } else {
        "탈퇴한 운영진"
    };
    Ok(json!({
        "id": r.try_get::<_, String>(0).map_err(decode_err)?,
        "createdBy": created_by,
        "creatorName": creator_name,
        "maxUses": r.try_get::<_, i32>(3).map_err(decode_err)?,
        "useCount": r.try_get::<_, i32>(4).map_err(decode_err)?,
        "expiresAt": r.try_get::<_, String>(5).map_err(decode_err)?,
        "revokedAt": r.try_get::<_, Option<String>>(6).map_err(decode_err)?,
        "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
    }))
}

fn map_ban_row(r: &Row) -> Result<Value, PgRwError> {
    let user_name: Option<String> = r.try_get(1).map_err(decode_err)?;
    let banned_by: Option<String> = r.try_get(4).map_err(decode_err)?;
    let actor_name_opt: Option<String> = r.try_get(5).map_err(decode_err)?;
    let banned_by_name = if banned_by.is_some() {
        actor_name_opt.as_deref().unwrap_or("알 수 없음")
    } else {
        "탈퇴한 운영진"
    };
    Ok(json!({
        "userId": r.try_get::<_, String>(0).map_err(decode_err)?,
        "userName": user_name.unwrap_or_else(|| "알 수 없음".to_string()),
        "userAvatar": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
        "reason": r.try_get::<_, String>(3).map_err(decode_err)?,
        "bannedBy": banned_by,
        "bannedByName": banned_by_name,
        "expiresAt": r.try_get::<_, Option<String>>(6).map_err(decode_err)?,
        "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
    }))
}

fn map_moderation_log_row(r: &Row) -> Result<Value, PgRwError> {
    let actor_id: Option<String> = r.try_get(1).map_err(decode_err)?;
    let actor_name_opt: Option<String> = r.try_get(2).map_err(decode_err)?;
    let actor_name = if actor_id.is_some() {
        actor_name_opt.as_deref().unwrap_or("알 수 없음")
    } else {
        "탈퇴한 운영진"
    };
    let meta_raw: String = r.try_get(6).map_err(decode_err)?;
    Ok(json!({
        "id": r.try_get::<_, String>(0).map_err(decode_err)?,
        "actorId": actor_id,
        "actorName": actor_name,
        "action": r.try_get::<_, String>(3).map_err(decode_err)?,
        "targetUserId": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
        "targetPostId": r.try_get::<_, Option<String>>(5).map_err(decode_err)?,
        "metadata": decode_json_object_text(&meta_raw),
        "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
    }))
}

/// 1. `POST /api/community/cafes/:slug/membership`
pub fn join_cafe(pool: &PgRwPool, slug: &str, user_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let invite_code = clean_inline(&value_as_string(body.get("inviteCode")), 200);
    let message = clean_multiline(&value_as_string(body.get("message")), MAX_JOIN_MESSAGE);
    let slug_owned = slug.to_string();

    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let cafe = load_cafe_by_slug_tx_for_update(tx, &slug_owned).await?;
            if cafe.status != "active" {
                return Err(PgRwError::Forbidden("보관된 커뮤니티에는 가입할 수 없어요.".into()));
            }
            let state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            if state.banned {
                return Err(PgRwError::Forbidden("이 커뮤니티에 가입할 수 없어요.".into()));
            }
            if state.effective_role().is_some() {
                return Ok(cafe.project(&state));
            }
            if !invite_code.is_empty() {
                let code_hash = sha256_hex(invite_code.as_bytes());
                let inv_row = tx.query_opt(sql::SELECT_VALID_INVITE_FOR_UPDATE_SQL, &[&cafe.id, &code_hash])
                    .await.map_err(map_community_pg_error)?
                    .ok_or_else(|| conflict_err("초대 코드가 유효하지 않거나 만료됐어요."))?;
                let invite_id: String = inv_row.try_get(0).map_err(decode_err)?;
                let inserted = tx.query_opt(sql::INSERT_CAFE_MEMBER_SQL, &[&cafe.id, &actor, &"member"]).await.map_err(map_community_pg_error)?;
                if inserted.is_some() {
                    let used = tx.query_opt(sql::CONSUME_INVITE_USE_SQL, &[&invite_id]).await.map_err(map_community_pg_error)?;
                    if used.is_none() {
                        return Err(conflict_err("초대 코드의 사용 가능 횟수가 모두 소진됐어요."));
                    }
                    tx.execute(sql::CANCEL_USER_PENDING_JOIN_REQUESTS_SQL, &[&cafe.id, &actor]).await.map_err(map_community_pg_error)?;
                    insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "member-joined-by-invite", Some(&actor), None, &json!({ "inviteId": invite_id })).await?;
                }
            } else if cafe.join_policy == "invite" {
                return Err(PgRwError::Forbidden("초대 코드가 있어야 가입할 수 있어요.".into()));
            } else if cafe.join_policy == "approval" {
                let req_id = state.pending_request_id.unwrap_or_else(random_uuid_v4);
                tx.execute(sql::UPSERT_JOIN_REQUEST_PENDING_SQL, &[&req_id, &cafe.id, &actor, &message]).await.map_err(map_community_pg_error)?;
            } else {
                let inserted = tx.query_opt(sql::INSERT_CAFE_MEMBER_SQL, &[&cafe.id, &actor, &"member"]).await.map_err(map_community_pg_error)?;
                tx.execute(sql::CANCEL_USER_PENDING_JOIN_REQUESTS_SQL, &[&cafe.id, &actor]).await.map_err(map_community_pg_error)?;
                if inserted.is_some() {
                    insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "member-joined", Some(&actor), None, &crate::http_types::json_empty_object()).await?;
                }
            }
            let refreshed = load_cafe_by_id_tx(tx, &cafe.id).await?;
            let next_state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            Ok(refreshed.project(&next_state))
        })
    })
}

/// 2. `DELETE /api/community/cafes/:slug/membership`
pub fn leave_cafe(pool: &PgRwPool, slug: &str, user_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let slug_owned = slug.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let cafe = load_cafe_by_slug_tx_for_update(tx, &slug_owned).await?;
            let state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            let eff_role = state.effective_role();
            if eff_role == Some("owner") {
                return Err(conflict_err("소유권을 다른 회원에게 이전한 뒤 탈퇴할 수 있어요."));
            }
            if eff_role.is_none() {
                if let Some(ref req_id) = state.pending_request_id {
                    tx.execute(sql::CANCEL_JOIN_REQUEST_BY_ID_SQL, &[req_id, &actor]).await.map_err(map_community_pg_error)?;
                }
            } else {
                tx.execute(sql::DELETE_CAFE_MEMBER_SQL, &[&cafe.id, &actor]).await.map_err(map_community_pg_error)?;
                insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "member-left", Some(&actor), None, &crate::http_types::json_empty_object()).await?;
            }
            let refreshed = load_cafe_by_id_tx(tx, &cafe.id).await?;
            let next_state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            Ok(refreshed.project(&next_state))
        })
    })
}

/// 3. `GET /api/community/cafes/:slug/members`
pub fn list_members(pool: &PgRwPool, slug: &str, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let slug_owned = slug.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (cafe, _) = require_moderate_role_client(&client, &slug_owned, &actor).await?;
            let rows = client.query(sql::LIST_CAFE_MEMBERS_SQL, &[&cafe.id]).await.map_err(map_community_pg_error)?;
            let items: Vec<Value> = rows.iter().map(map_member_row).collect::<Result<_, _>>()?;
            Ok(Value::Array(items))
        })
    })
}

/// 4. `PATCH /api/community/cafes/:slug/members/:memberUserId`
pub fn update_member_role(
    pool: &PgRwPool,
    slug: &str,
    target_user_id: &str,
    actor_id: &str,
    body: &Map<String, Value>,
) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let target = target_user_id.trim().to_string();
    if target.is_empty() || target.contains('\0') {
        return Err(PgRwError::NotFound("회원을 찾을 수 없어요.".into()));
    }
    let next_role = value_as_string(body.get("role"));
    if !COMMUNITY_CAFE_ROLES.contains(&next_role.as_str()) {
        return Err(PgRwError::BadRequest("지원하지 않는 역할이에요.".into()));
    }
    if next_role == "owner" {
        return Err(PgRwError::BadRequest("소유권 이전 기능을 사용해 주세요.".into()));
    }
    let slug_owned = slug.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (cafe, actor_role) = require_manage_role_tx(tx, &slug_owned, &actor).await?;
            if target == actor {
                return Err(conflict_err("자신의 역할은 직접 변경할 수 없어요."));
            }
            let target_row = tx.query_opt(sql::SELECT_CAFE_MEMBER_FOR_SHARE_SQL, &[&cafe.id, &target])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("회원을 찾을 수 없어요.".into()))?;
            let target_raw: String = target_row.try_get(0).map_err(decode_err)?;
            let target_role = parse_enum(&target_raw, &COMMUNITY_CAFE_ROLES, "member");
            if target_role == "owner" {
                return Err(PgRwError::Forbidden("소유자의 역할은 소유권 이전으로만 변경할 수 있어요.".into()));
            }
            if actor_role != "owner" && (target_role == "admin" || next_role == "admin") {
                return Err(PgRwError::Forbidden("관리자 역할은 소유자만 변경할 수 있어요.".into()));
            }
            if role_rank(Some(&actor_role)) <= role_rank(Some(target_role)) {
                return Err(PgRwError::Forbidden("자신과 같거나 높은 역할의 회원은 변경할 수 없어요.".into()));
            }
            tx.execute(sql::UPDATE_CAFE_MEMBER_ROLE_SQL, &[&cafe.id, &target, &next_role]).await.map_err(map_community_pg_error)?;
            insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "member-role-updated", Some(&target), None, &json!({ "previousRole": target_role, "nextRole": next_role })).await?;
            let updated_row = tx.query_opt(sql::SELECT_CAFE_MEMBER_VIEW_SQL, &[&cafe.id, &target])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("회원을 찾을 수 없어요.".into()))?;
            map_member_row(&updated_row)
        })
    })
}

/// 5. `POST /api/community/cafes/:slug/ownership`
pub fn transfer_ownership(pool: &PgRwPool, slug: &str, actor_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let target = value_as_string(body.get("userId")).trim().to_string();
    if target.is_empty() || target.contains('\0') {
        return Err(PgRwError::BadRequest("소유권을 받을 회원이 필요해요.".into()));
    }
    let slug_owned = slug.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let cafe = load_cafe_by_slug_tx_for_update(tx, &slug_owned).await?;
            let state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            if state.effective_role() != Some("owner") {
                return Err(PgRwError::Forbidden("소유자만 소유권을 이전할 수 있어요.".into()));
            }
            if target == actor {
                return Err(conflict_err("이미 커뮤니티 소유자예요."));
            }
            let has_target = tx.query_opt(sql::SELECT_CAFE_MEMBER_FOR_SHARE_SQL, &[&cafe.id, &target]).await.map_err(map_community_pg_error)?;
            if has_target.is_none() {
                return Err(PgRwError::NotFound("소유권을 받을 회원을 찾을 수 없어요.".into()));
            }
            // 단일 트랜잭션 내 2단계 교체로 부분 유니크 인덱스(`uq_community_cafe_single_owner`) 충돌을 방지한다.
            let demoted = tx.execute(sql::DEMOTE_CAFE_OWNER_TO_ADMIN_SQL, &[&cafe.id, &actor]).await.map_err(map_community_pg_error)?;
            if demoted != 1 {
                return Err(conflict_err("소유권 상태를 확인하지 못했어요. 다시 시도해 주세요."));
            }
            let promoted = tx.execute(sql::PROMOTE_CAFE_MEMBER_TO_OWNER_SQL, &[&cafe.id, &target]).await.map_err(map_community_pg_error)?;
            if promoted != 1 {
                return Err(PgRwError::NotFound("소유권을 받을 회원을 찾을 수 없어요.".into()));
            }
            tx.execute(sql::UPDATE_CAFE_OWNER_CREATED_BY_SQL, &[&cafe.id, &target]).await.map_err(map_community_pg_error)?;
            insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "ownership-transferred", Some(&target), None, &json!({ "previousOwnerId": actor })).await?;
            let refreshed = load_cafe_by_id_tx(tx, &cafe.id).await?;
            let next_state = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
            Ok(refreshed.project(&next_state))
        })
    })
}

/// 6. `GET /api/community/cafes/:slug/join-requests`
pub fn list_join_requests(pool: &PgRwPool, slug: &str, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let slug_owned = slug.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (cafe, _) = require_manage_role_client(&client, &slug_owned, &actor).await?;
            let rows = client.query(sql::LIST_CAFE_JOIN_REQUESTS_SQL, &[&cafe.id]).await.map_err(map_community_pg_error)?;
            let items: Vec<Value> = rows.iter().map(map_join_request_row).collect::<Result<_, _>>()?;
            Ok(Value::Array(items))
        })
    })
}

/// 7. `PATCH /api/community/cafes/:slug/join-requests/:requestId`
pub fn review_join_request(
    pool: &PgRwPool,
    slug: &str,
    request_id: &str,
    actor_id: &str,
    body: &Map<String, Value>,
) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let decision = body.get("decision").and_then(Value::as_str).unwrap_or("").to_string();
    if !matches!(decision.as_str(), "approve" | "reject") {
        return Err(PgRwError::BadRequest("승인 또는 거절을 선택해 주세요.".into()));
    }
    let slug_owned = slug.to_string();
    let req_id_owned = request_id.trim().to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (cafe, _) = require_manage_role_tx(tx, &slug_owned, &actor).await?;
            let req_row = tx.query_opt(sql::SELECT_JOIN_REQUEST_FOR_UPDATE_SQL, &[&req_id_owned, &cafe.id])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("가입 요청을 찾을 수 없어요.".into()))?;
            let req_id: String = req_row.try_get(0).map_err(decode_err)?;
            let target_uid: String = req_row.try_get(1).map_err(decode_err)?;
            let status: String = req_row.try_get(2).map_err(decode_err)?;
            if status != "pending" {
                return Err(conflict_err("이미 처리된 가입 요청이에요."));
            }
            if decision == "approve" {
                let banned = tx.query_opt(sql::SELECT_ACTIVE_BAN_CLIENT_SQL, &[&cafe.id, &target_uid]).await.map_err(map_community_pg_error)?.is_some();
                if banned {
                    return Err(conflict_err("차단된 회원의 가입 요청은 승인할 수 없어요."));
                }
                tx.execute(sql::INSERT_CAFE_MEMBER_SQL, &[&cafe.id, &target_uid, &"member"]).await.map_err(map_community_pg_error)?;
            }
            let next_status = if decision == "approve" { "approved" } else { "rejected" };
            let updated = tx.query_opt(sql::REVIEW_JOIN_REQUEST_SQL, &[&req_id, &cafe.id, &next_status, &actor]).await.map_err(map_community_pg_error)?;
            if updated.is_none() {
                return Err(conflict_err("다른 운영진이 먼저 처리했어요."));
            }
            let action = if decision == "approve" { "join-request-approved" } else { "join-request-rejected" };
            insert_moderation_log_tx(tx, &cafe.id, Some(&actor), action, Some(&target_uid), None, &json!({ "requestId": req_id })).await?;
            let view_row = tx.query_opt(sql::SELECT_JOIN_REQUEST_VIEW_BY_ID_SQL, &[&req_id])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("가입 요청을 찾을 수 없어요.".into()))?;
            map_join_request_row(&view_row)
        })
    })
}

/// 8. `GET /api/community/cafes/:slug/invites`
pub fn list_invites(pool: &PgRwPool, slug: &str, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let slug_owned = slug.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (cafe, _) = require_manage_role_client(&client, &slug_owned, &actor).await?;
            let rows = client.query(sql::LIST_CAFE_INVITES_SQL, &[&cafe.id]).await.map_err(map_community_pg_error)?;
            let items: Vec<Value> = rows.iter().map(map_invite_row).collect::<Result<_, _>>()?;
            Ok(Value::Array(items))
        })
    })
}

/// 9. `POST /api/community/cafes/:slug/invites`
pub fn create_invite(pool: &PgRwPool, slug: &str, actor_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let max_uses = parse_positive_f64(body.get("maxUses")).map_or(1_i32, |v| (v.floor() as i32).clamp(1, 100));
    let expires_days = parse_positive_f64(body.get("expiresInDays")).map_or(7.0_f64, |v| v.clamp(1.0, 30.0));
    let slug_owned = slug.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (cafe, _) = require_manage_role_tx(tx, &slug_owned, &actor).await?;
            if cafe.status != "active" {
                return Err(PgRwError::Forbidden("보관된 커뮤니티에서는 초대를 만들 수 없어요.".into()));
            }
            let raw = random_bytes(24).map_err(|_| PgRwError::Unavailable("초대 코드를 생성하지 못했어요.".into()))?;
            let code = base64url_encode(&raw);
            let code_hash = sha256_hex(code.as_bytes());
            let invite_id = random_uuid_v4();
            let row = tx.query_opt(sql::INSERT_CAFE_INVITE_SQL, &[&invite_id, &cafe.id, &code_hash, &actor, &max_uses, &expires_days])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("초대 코드를 저장하지 못했어요.".into()))?;
            let expires_at: String = row.try_get(4).map_err(decode_err)?;
            let revoked_at: Option<String> = row.try_get(5).map_err(decode_err)?;
            let created_at: String = row.try_get(6).map_err(decode_err)?;
            insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "invite-created", None, None, &json!({ "inviteId": invite_id, "maxUses": max_uses, "expiresAt": expires_at })).await?;
            let creator_name = tx.query_opt(sql::SELECT_USER_PROFILE_CLIENT_SQL, &[&actor]).await.map_err(map_community_pg_error)?
                .and_then(|r| r.try_get::<_, Option<String>>(1).ok().flatten())
                .unwrap_or_else(|| "알 수 없음".to_string());
            let share_path = format!("/community/cafes/{}?invite={}", percent_encode_component(&cafe.slug), percent_encode_component(&code));
            Ok(json!({
                "id": invite_id, "createdBy": actor, "creatorName": creator_name,
                "maxUses": max_uses, "useCount": 0, "expiresAt": expires_at,
                "revokedAt": revoked_at, "createdAt": created_at,
                "code": code, "sharePath": share_path,
            }))
        })
    })
}

/// 10. `DELETE /api/community/cafes/:slug/invites/:inviteId`
pub fn revoke_invite(pool: &PgRwPool, slug: &str, invite_id: &str, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let slug_owned = slug.to_string();
    let inv_owned = invite_id.trim().to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (cafe, _) = require_manage_role_tx(tx, &slug_owned, &actor).await?;
            let revoked = tx.query_opt(sql::REVOKE_CAFE_INVITE_SQL, &[&inv_owned, &cafe.id]).await.map_err(map_community_pg_error)?.is_some();
            if revoked {
                insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "invite-revoked", None, None, &json!({ "inviteId": inv_owned })).await?;
            }
            Ok(json!({ "revoked": revoked }))
        })
    })
}

/// 11. `GET /api/community/cafes/:slug/bans`
pub fn list_bans(pool: &PgRwPool, slug: &str, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let slug_owned = slug.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (cafe, _) = require_moderate_role_client(&client, &slug_owned, &actor).await?;
            let rows = client.query(sql::LIST_CAFE_BANS_SQL, &[&cafe.id]).await.map_err(map_community_pg_error)?;
            let items: Vec<Value> = rows.iter().map(map_ban_row).collect::<Result<_, _>>()?;
            Ok(Value::Array(items))
        })
    })
}

/// 12. `POST /api/community/cafes/:slug/bans`
pub fn ban_member(pool: &PgRwPool, slug: &str, actor_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let target = value_as_string(body.get("userId")).trim().to_string();
    if target.is_empty() || target.contains('\0') {
        return Err(PgRwError::BadRequest("차단할 회원이 필요해요.".into()));
    }
    let reason = clean_multiline(&value_as_string(body.get("reason")), MAX_BAN_REASON);
    if reason.chars().count() < 2 {
        return Err(PgRwError::BadRequest("차단 사유를 2자 이상 입력해 주세요.".into()));
    }
    let expires_iso = parse_ban_expiry_iso(body.get("expiresAt"), unix_timestamp_ms())?;
    let slug_owned = slug.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (cafe, actor_role) = require_moderate_role_tx(tx, &slug_owned, &actor).await?;
            if target == actor {
                return Err(conflict_err("자신을 차단할 수 없어요."));
            }
            let target_user = tx.query_opt(sql::SELECT_USER_PROFILE_CLIENT_SQL, &[&target]).await.map_err(map_community_pg_error)?;
            if target_user.is_none() {
                return Err(PgRwError::NotFound("사용자를 찾을 수 없어요.".into()));
            }
            if let Some(m_row) = tx.query_opt(sql::SELECT_CAFE_MEMBER_FOR_SHARE_SQL, &[&cafe.id, &target]).await.map_err(map_community_pg_error)? {
                let raw_role: String = m_row.try_get(0).map_err(decode_err)?;
                let target_role = parse_enum(&raw_role, &COMMUNITY_CAFE_ROLES, "member");
                if target_role == "owner" {
                    return Err(PgRwError::Forbidden("커뮤니티 소유자는 차단할 수 없어요.".into()));
                }
                if role_rank(Some(&actor_role)) <= role_rank(Some(target_role)) {
                    return Err(PgRwError::Forbidden("자신과 같거나 높은 역할의 회원은 차단할 수 없어요.".into()));
                }
            }
            let expires_param = expires_iso.clone().unwrap_or_default();
            tx.execute(sql::UPSERT_CAFE_BAN_SQL, &[&cafe.id, &target, &reason, &actor, &expires_param]).await.map_err(map_community_pg_error)?;
            tx.execute(sql::DELETE_CAFE_MEMBER_SQL, &[&cafe.id, &target]).await.map_err(map_community_pg_error)?;
            tx.execute(sql::REJECT_PENDING_JOIN_REQUESTS_BY_USER_SQL, &[&cafe.id, &target, &actor]).await.map_err(map_community_pg_error)?;
            insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "member-banned", Some(&target), None, &json!({ "reason": reason, "expiresAt": expires_iso })).await?;
            let view_row = tx.query_opt(sql::SELECT_CAFE_BAN_VIEW_SQL, &[&cafe.id, &target])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("차단 정보를 다시 조회하지 못했어요.".into()))?;
            map_ban_row(&view_row)
        })
    })
}

/// 13. `DELETE /api/community/cafes/:slug/bans/:bannedUserId`
pub fn unban_member(pool: &PgRwPool, slug: &str, banned_user_id: &str, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let slug_owned = slug.to_string();
    let target = banned_user_id.trim().to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let (cafe, _) = require_moderate_role_tx(tx, &slug_owned, &actor).await?;
            let removed = tx.query_opt(sql::DELETE_CAFE_BAN_SQL, &[&cafe.id, &target]).await.map_err(map_community_pg_error)?.is_some();
            if removed {
                insert_moderation_log_tx(tx, &cafe.id, Some(&actor), "member-unbanned", Some(&target), None, &crate::http_types::json_empty_object()).await?;
            }
            Ok(json!({ "removed": removed }))
        })
    })
}

/// 14. `GET /api/community/cafes/:slug/moderation-logs`
pub fn list_moderation_logs(pool: &PgRwPool, slug: &str, actor_id: &str, limit: usize) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let safe_limit = parse_limit_usize(limit, 200) as i64;
    let slug_owned = slug.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let (cafe, _) = require_moderate_role_client(&client, &slug_owned, &actor).await?;
            let rows = client.query(sql::LIST_CAFE_MODERATION_LOGS_SQL, &[&cafe.id, &safe_limit]).await.map_err(map_community_pg_error)?;
            let items: Vec<Value> = rows.iter().map(map_moderation_log_row).collect::<Result<_, _>>()?;
            Ok(Value::Array(items))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ownership_swap_enforces_demote_before_promote() {
        let src = include_str!("governance.rs");
        let demote_pos = src.find("DEMOTE_CAFE_OWNER_TO_ADMIN_SQL").expect("demote call");
        let promote_pos = src.find("PROMOTE_CAFE_MEMBER_TO_OWNER_SQL").expect("promote call");
        assert!(demote_pos < promote_pos, "must demote owner before promoting target");
        let now_ms = 1_700_000_000_000_u64;
        assert!(parse_ban_expiry_iso(Some(&json!("2020-01-01T00:00:00.000Z")), now_ms).is_err());
        let future = format_iso8601_utc(now_ms + 3 * DAY_MS);
        assert_eq!(parse_ban_expiry_iso(Some(&json!(future)), now_ms).unwrap(), Some(future));
        assert_eq!(parse_ban_expiry_iso(None, now_ms).unwrap(), None);
    }
}
