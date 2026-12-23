#![forbid(unsafe_code)]
//! 관리자 회원 관리(8개) 핸들러 — 목록/상세/테스트계정/역할/상태/소프트삭제/일괄상태/BOM CSV 내보내기.

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::guard_and_audit::{
    append_audit, bad_request_with_error, collect_known_user_ids, csv_response,
    ensure_user_overlay, json_no_store, json_private_no_store, optional_body_object,
    parse_member_status, parse_positive_usize, parse_role_strict, parse_string_bounded,
    require_admin_actor, require_body_object, resolve_effective_user, spreadsheet_safe_csv_cell,
    AdminAccessTier, ResolvedUserView,
};
use super::types::AdminConsoleLedger;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn list_users_value(
    state: &CoreState,
    ledger: &AdminConsoleLedger,
    actor_id: &str,
    req: &HttpRequest,
) -> Result<Value, ApiError> {
    let limit = parse_positive_usize(req.query_first("limit"), 50, 1, 200);
    let offset = parse_positive_usize(req.query_first("offset"), 0, 0, 1_000_000);
    let search = req.query_first("q").unwrap_or("").trim().to_ascii_lowercase();
    let raw_role = req.query_first("role").unwrap_or("").trim().to_ascii_lowercase();
    let raw_status = req.query_first("status").unwrap_or("").trim().to_ascii_lowercase();
    let raw_sort = req.query_first("sort").unwrap_or("createdAt").trim();
    let direction = if req.query_first("direction") == Some("asc") {
        "asc"
    } else {
        "desc"
    };

    let role_filter = if raw_role.is_empty() {
        None
    } else {
        Some(
            parse_role_strict(&raw_role)
                .ok_or_else(|| bad_request_with_error("지원하지 않는 역할 필터예요."))?,
        )
    };
    let status_filter = if raw_status.is_empty() {
        None
    } else {
        Some(
            parse_member_status(&raw_status)
                .ok_or_else(|| bad_request_with_error("지원하지 않는 상태 필터예요."))?,
        )
    };
    let sort_field = if raw_sort == "name" { "name" } else { "createdAt" };

    let mut post_counts: BTreeMap<&str, usize> = BTreeMap::new();
    for p in ledger.community_posts.values() {
        *post_counts.entry(p.user_id.as_str()).or_insert(0) += 1;
    }
    let mut review_counts: BTreeMap<&str, usize> = BTreeMap::new();
    for r in ledger.moderation_reviews.values() {
        *review_counts.entry(r.user_id.as_str()).or_insert(0) += 1;
    }

    let known_ids = collect_known_user_ids(state, ledger, &[actor_id]);
    let mut rows: Vec<ResolvedUserView> = known_ids
        .iter()
        .filter_map(|id| resolve_effective_user(state, ledger, id))
        .filter(|u| {
            if let Some(rf) = role_filter {
                if u.role != rf {
                    return false;
                }
            }
            if let Some(sf) = status_filter {
                if u.status != sf {
                    return false;
                }
            }
            if !search.is_empty() {
                let name_l = u.name.as_deref().unwrap_or("").to_ascii_lowercase();
                let email_l = u.email.to_ascii_lowercase();
                let id_l = u.id.to_ascii_lowercase();
                if !name_l.contains(&search) && !email_l.contains(&search) && !id_l.contains(&search)
                {
                    return false;
                }
            }
            true
        })
        .collect();

    rows.sort_by(|a, b| {
        let ord = if sort_field == "name" {
            let key = |u: &ResolvedUserView| {
                u.name
                    .as_deref()
                    .filter(|s| !s.is_empty())
                    .unwrap_or(if u.email.is_empty() {
                        u.id.as_str()
                    } else {
                        u.email.as_str()
                    })
                    .to_ascii_lowercase()
            };
            key(a).cmp(&key(b))
        } else {
            let ta = a.created_at.as_deref().and_then(parse_iso8601_ms).unwrap_or(0);
            let tb = b.created_at.as_deref().and_then(parse_iso8601_ms).unwrap_or(0);
            ta.cmp(&tb)
        };
        let ordered = if direction == "asc" { ord } else { ord.reverse() };
        ordered.then_with(|| b.id.cmp(&a.id))
    });

    let total = rows.len();
    let page: Vec<Value> = rows
        .into_iter()
        .skip(offset)
        .take(limit)
        .map(|u| {
            let pc = *post_counts.get(u.id.as_str()).unwrap_or(&0);
            let rc = *review_counts.get(u.id.as_str()).unwrap_or(&0);
            json!({
                "id": u.id,
                "isTestAccount": u.is_test_account,
                "name": u.name,
                "email": u.email,
                "role": u.role,
                "status": u.status,
                "suspendedAt": u.suspended_at,
                "suspensionReason": u.suspension_reason,
                "deletedAt": u.deleted_at,
                "createdAt": u.created_at,
                "postCount": pc,
                "reviewCount": rc,
            })
        })
        .collect();
    let has_more = offset.saturating_add(page.len()) < total;

    Ok(json!({
        "items": page,
        "meta": {
            "limit": limit,
            "offset": offset,
            "total": total,
            "hasMore": has_more,
            "filters": {
                "q": search,
                "role": role_filter,
                "status": status_filter,
                "sort": sort_field,
                "direction": direction,
            },
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        },
    }))
}

pub(super) fn handle_list_users(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        list_users_value(state, data, &actor.id, req)
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_get_user_details(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
    target_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let user = resolve_effective_user(state, data, target_id)
            .ok_or_else(|| ApiError::bad_request("해당 회원을 찾을 수 없어요."))?;

        let me_snap = state.storage.get_me_snapshot(target_id).ok();
        let snap_count = |field: &str| {
            me_snap
                .as_ref()
                .and_then(|v| v.get(field))
                .map(|r| {
                    r.as_array()
                        .map(Vec::len)
                        .or_else(|| r.as_object().map(Map::len))
                        .unwrap_or(0)
                })
                .unwrap_or(0)
        };
        let ledger_reviews = data
            .moderation_reviews
            .values()
            .filter(|r| r.user_id == target_id)
            .count();
        let fan_posts_count = data
            .community_posts
            .values()
            .filter(|p| p.user_id == target_id)
            .count();
        let total_paid_cents: i64 = data
            .revenue_ledger
            .values()
            .filter(|ev| ev.payer_id == target_id && ev.status == "paid")
            .map(|ev| ev.amount_cents)
            .sum();

        Ok(json!({
            "user": {
                "id": user.id,
                "name": user.name,
                "email": user.email,
                "role": user.role,
                "status": user.status,
                "mergedIntoUserId": user.merged_into_user_id,
                "suspendedAt": user.suspended_at,
                "suspensionReason": user.suspension_reason,
                "deletedAt": user.deleted_at,
                "createdAt": user.created_at,
                "bio": user.bio,
                "isTestAccount": user.is_test_account,
            },
            "identity": {
                "linkedProviders": user.linked_providers,
                "mergedIntoUserId": user.merged_into_user_id,
                "mergeHistory": [],
            },
            "activity": {
                "reviewsCount": snap_count("reviews").max(ledger_reviews),
                "fanPostsCount": fan_posts_count,
                "ratingsCount": snap_count("ratings"),
                "totalPaidCents": total_paid_cents,
            },
        }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_set_user_test_account(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    target_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::MemberMutationAdmin)?;
        if target_id.is_empty() || target_id.chars().count() > 200 {
            return Err(ApiError::bad_request("유효한 대상 회원이 필요해요."));
        }
        let map = require_body_object(req)
            .map_err(|_| ApiError::bad_request("유효한 계정 구분 변경이 필요해요."))?;
        let is_test = map
            .get("isTestAccount")
            .and_then(Value::as_bool)
            .ok_or_else(|| ApiError::bad_request("계정 구분과 이전 값은 boolean이어야 해요."))?;
        let expected_is_test = map
            .get("expectedIsTestAccount")
            .and_then(Value::as_bool)
            .ok_or_else(|| ApiError::bad_request("계정 구분과 이전 값은 boolean이어야 해요."))?;
        let reason = map
            .get("reason")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        let reason_len = reason.chars().count();
        if reason_len == 0 || reason_len > 300 {
            return Err(ApiError::bad_request("변경 사유를 1~300자로 입력해 주세요."));
        }

        let target = resolve_effective_user(state, data, target_id)
            .filter(|u| u.status != "deleted" && u.status != "merged")
            .ok_or_else(|| ApiError::bad_request("변경 가능한 대상 회원을 찾을 수 없어요."))?;

        if is_test && matches!(target.role.as_str(), "admin" | "operator") {
            return Err(ApiError::forbidden(
                "관리자와 운영자는 테스트 계정으로 지정할 수 없어요.",
            ));
        }

        let previous = target.is_test_account;
        if previous != expected_is_test {
            return Err(ApiError::conflict(
                "user_test_account_conflict",
                "다른 관리자가 계정 구분을 변경했어요. 상세 정보를 다시 열어 확인해 주세요.",
                None,
            ));
        }
        if previous == is_test {
            return Ok(json!({ "ok": true, "id": target_id, "isTestAccount": previous }));
        }

        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        if let Some(overlay) = ensure_user_overlay(state, data, target_id) {
            overlay.is_test_account = Some(is_test);
            overlay.test_account_reason = Some(reason.to_string());
            overlay.test_account_updated_by = Some(actor.id.clone());
            overlay.test_account_updated_at = Some(now_iso.clone());
            overlay.updated_at = Some(now_iso.clone());
        }
        append_audit(
            data,
            &actor,
            "USER_TEST_ACCOUNT_CHANGE",
            "user",
            Some(target_id),
            json!({
                "previousIsTestAccount": previous,
                "isTestAccount": is_test,
                "reason": reason,
            }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": target_id, "isTestAccount": is_test }))
    })?;
    Ok(json_private_no_store(201, &body))
}

pub(super) fn handle_set_user_role(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    target_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::MemberMutationAdmin)?;
        let map = require_body_object(req)?;
        let role_raw = map.get("role").and_then(Value::as_str).unwrap_or("");
        let role = parse_role_strict(role_raw)
            .ok_or_else(|| bad_request_with_error("지원하지 않는 역할이에요."))?;
        if target_id.is_empty() {
            return Err(bad_request_with_error("대상 사용자가 필요해요."));
        }
        if target_id == actor.id {
            return Err(bad_request_with_error(
                "자기 자신의 역할은 변경할 수 없어요.",
            ));
        }
        let target = resolve_effective_user(state, data, target_id)
            .filter(|u| u.status != "merged")
            .ok_or_else(|| bad_request_with_error("대상 사용자를 찾을 수 없어요."))?;

        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        if let Some(overlay) = ensure_user_overlay(state, data, &target.id) {
            overlay.role = Some(role.to_string());
            overlay.updated_at = Some(now_iso.clone());
        }
        let _ = state.storage.admin_set_user_role(&target.id, role);
        append_audit(
            data,
            &actor,
            "USER_ROLE_CHANGE",
            "user",
            Some(target_id),
            json!({ "role": role }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "id": target_id, "role": role }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_set_user_status(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    target_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::MemberMutationAdmin)?;
        let map = require_body_object(req)?;
        let status_raw = map.get("status").and_then(Value::as_str).unwrap_or("");
        let status = parse_member_status(status_raw)
            .filter(|s| matches!(*s, "active" | "suspended"))
            .ok_or_else(|| bad_request_with_error("지원하지 않는 회원 상태예요."))?;
        if target_id.is_empty() {
            return Err(bad_request_with_error("대상 사용자가 필요해요."));
        }
        if target_id == actor.id {
            return Err(bad_request_with_error(
                "자기 자신의 상태는 변경할 수 없어요.",
            ));
        }
        let target = resolve_effective_user(state, data, target_id)
            .filter(|u| u.status != "merged")
            .ok_or_else(|| bad_request_with_error("대상 사용자를 찾을 수 없어요."))?;

        let reason = parse_string_bounded(map.get("reason"), "", 300);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        let (suspended_at, suspension_reason, deleted_at) =
            apply_member_status(state, data, &target.id, status, &reason, &now_iso);
        append_audit(
            data,
            &actor,
            "USER_STATUS_CHANGE",
            "user",
            Some(target_id),
            json!({ "status": status, "reason": reason }),
            &now_iso,
        );
        Ok(json!({
            "ok": true,
            "id": target_id,
            "status": status,
            "suspendedAt": suspended_at,
            "suspensionReason": suspension_reason,
            "deletedAt": deleted_at,
        }))
    })?;
    Ok(json_no_store(201, &body))
}

fn apply_member_status(
    state: &CoreState,
    data: &mut AdminConsoleLedger,
    target_id: &str,
    status: &str,
    reason: &str,
    now_iso: &str,
) -> (Option<String>, Option<String>, Option<String>) {
    let mut suspended_at = None;
    let mut suspension_reason = None;
    let mut deleted_at = None;
    if let Some(overlay) = ensure_user_overlay(state, data, target_id) {
        overlay.status = Some(status.to_string());
        overlay.updated_at = Some(now_iso.to_string());
        if status == "suspended" {
            overlay.suspended_at = Some(now_iso.to_string());
            overlay.suspension_reason = (!reason.is_empty()).then(|| reason.to_string());
        } else {
            overlay.suspended_at = None;
            overlay.suspension_reason = None;
            overlay.deleted_at = None;
        }
        suspended_at.clone_from(&overlay.suspended_at);
        suspension_reason.clone_from(&overlay.suspension_reason);
        deleted_at.clone_from(&overlay.deleted_at);
    }
    let _ = state
        .storage
        .admin_set_user_status(target_id, status, now_iso);
    (suspended_at, suspension_reason, deleted_at)
}

pub(super) fn handle_delete_user(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    target_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::MemberMutationAdmin)?;
        let map = optional_body_object(req)?;
        if target_id.is_empty() {
            return Err(bad_request_with_error("대상 사용자가 필요해요."));
        }
        if target_id == actor.id {
            return Err(bad_request_with_error("자기 자신은 삭제할 수 없어요."));
        }
        let target = resolve_effective_user(state, data, target_id)
            .filter(|u| u.status != "merged")
            .ok_or_else(|| bad_request_with_error("대상 사용자를 찾을 수 없어요."))?;

        let reason = parse_string_bounded(map.get("reason"), "admin soft delete", 300);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        let deleted_at = match state.storage.soft_delete_user(&target.id, &now_iso) {
            Ok(ts) => ts,
            Err(_) => now_iso.clone(),
        };
        let _ = state.storage.revoke_user_sessions(&target.id);
        if let Some(overlay) = ensure_user_overlay(state, data, &target.id) {
            overlay.status = Some("deleted".to_string());
            overlay.deleted_at = Some(deleted_at.clone());
            overlay.suspended_at = None;
            overlay.suspension_reason = None;
            overlay.updated_at = Some(now_iso.clone());
        }
        append_audit(
            data,
            &actor,
            "USER_SOFT_DELETE",
            "user",
            Some(target_id),
            json!({ "reason": reason }),
            &now_iso,
        );
        Ok(json!({
            "ok": true,
            "id": target_id,
            "status": "deleted",
            "deletedAt": deleted_at,
        }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_bulk_set_user_status(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::MemberMutationAdmin)?;
        let map = require_body_object(req)?;
        let status_raw = map.get("status").and_then(Value::as_str).unwrap_or("");
        let status = parse_member_status(status_raw)
            .filter(|s| matches!(*s, "active" | "suspended"))
            .ok_or_else(|| ApiError::bad_request("지원하지 않는 일괄 상태 변경이에요."))?;
        let raw_ids = map
            .get("userIds")
            .and_then(Value::as_array)
            .filter(|arr| !arr.is_empty())
            .ok_or_else(|| ApiError::bad_request("대상 회원을 1명 이상 선택해 주세요."))?;
        if raw_ids.len() > 200
            || raw_ids
                .iter()
                .any(|v| !v.as_str().is_some_and(|s| !s.trim().is_empty()))
        {
            return Err(ApiError::bad_request(
                "유효한 회원 ID를 최대 200개까지 전달해 주세요.",
            ));
        }

        let mut seen = HashSet::new();
        let mut unique_ids = Vec::with_capacity(raw_ids.len());
        for v in raw_ids {
            let trimmed = v.as_str().unwrap_or("").trim().to_string();
            if seen.insert(trimmed.clone()) {
                unique_ids.push(trimmed);
            }
        }
        let filtered_ids: Vec<String> = unique_ids
            .iter()
            .filter(|id| id.as_str() != actor.id)
            .cloned()
            .collect();
        let reason = parse_string_bounded(map.get("reason"), "", 300);
        let now_iso = format_iso8601_utc(unix_timestamp_ms());

        let mut updated_count = 0_usize;
        for uid in &filtered_ids {
            if resolve_effective_user(state, data, uid).is_some_and(|u| u.status != "merged") {
                apply_member_status(state, data, uid, status, &reason, &now_iso);
                updated_count += 1;
            }
        }
        append_audit(
            data,
            &actor,
            "USER_BULK_STATUS_CHANGE",
            "user",
            None,
            json!({
                "userIds": filtered_ids,
                "status": status,
                "reason": reason,
                "updatedCount": updated_count,
            }),
            &now_iso,
        );
        Ok(json!({
            "ok": true,
            "count": updated_count,
            "requestedCount": unique_ids.len(),
            "skippedSelfCount": unique_ids.len() - filtered_ids.len(),
            "missingCount": filtered_ids.len() - updated_count,
        }))
    })?;
    Ok(json_no_store(201, &body))
}

pub(super) fn handle_export_users_csv(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let csv_val = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AdminMutation)?;
        let known_ids = collect_known_user_ids(state, data, &[&actor.id]);
        let mut rows: Vec<ResolvedUserView> = known_ids
            .iter()
            .filter_map(|id| resolve_effective_user(state, data, id))
            .collect();
        rows.sort_by(|a, b| {
            let ta = a.created_at.as_deref().and_then(parse_iso8601_ms).unwrap_or(0);
            let tb = b.created_at.as_deref().and_then(parse_iso8601_ms).unwrap_or(0);
            tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
        });
        rows.truncate(5_000);

        let header = ["ID", "Name", "Email", "Role", "Status", "CreatedAt"]
            .into_iter()
            .map(spreadsheet_safe_csv_cell)
            .collect::<Vec<_>>()
            .join(",");
        let body = rows
            .iter()
            .map(|r| {
                [
                    r.id.as_str(),
                    r.name.as_deref().unwrap_or(""),
                    r.email.as_str(),
                    r.role.as_str(),
                    r.status.as_str(),
                    r.created_at.as_deref().unwrap_or(""),
                ]
                .into_iter()
                .map(spreadsheet_safe_csv_cell)
                .collect::<Vec<_>>()
                .join(",")
            })
            .collect::<Vec<_>>()
            .join("\n");

        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        append_audit(
            data,
            &actor,
            "USER_EXPORT_CSV",
            "user",
            None,
            json!({ "exportedCount": rows.len() }),
            &now_iso,
        );
        Ok(Value::String(format!("{header}\n{body}")))
    })?;
    Ok(csv_response(
        "members.csv",
        true,
        csv_val.as_str().unwrap_or_default().to_string(),
    ))
}
