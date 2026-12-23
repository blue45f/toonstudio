#![forbid(unsafe_code)]
//! 창작자 경력 상대방 확인(`/api/collaborations/career-confirmations*`) 7개 엔드포인트 구현.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::confirmation_rules::{
    check_allowed_query_keys, is_confirmation_live, is_valid_collab_cursor, project_request,
    resolve_source,
};
use super::model::{
    bad_input, canonical_digest, check_account_id, check_hiring_uuid, check_revision,
    check_strict_keys, display_name_of, is_blocked_between, parse_json_obj,
    public_confirmation_digest, require_active_user, ConfirmationEventRecord,
    ConfirmationReceiptRecord, ConfirmationRecord, HiringWorkspace, CONFIRMATION_TTL_MS, DAY_MS,
};

const CONSENT_LITERAL: &str = "exact-version-2026-09-20";

fn too_many() -> ApiError {
    ApiError::new(
        429,
        json!({
            "statusCode": 429,
            "error": "Too Many Requests",
            "message": "확인 요청 보관·일일 한도에 도달했어요. 요청자는 하루 20건, 수신자는 하루 50건까지 받을 수 있어요.",
        }),
    )
}

pub fn handle_confirmations(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("capability") => {
            let _actor = require_active_user(state, ctx)?;
            let out = run_ledger(state, ledger, true, |_| {
                Ok(json!({ "available": true, "tier": "counterparty-confirmed" }))
            })?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("collaborators") => {
            let actor = require_active_user(state, ctx)?;
            check_allowed_query_keys(req, &["after"])?;
            let after = match req.query_first("after") {
                None => None,
                Some(v) if is_valid_collab_cursor(v) => Some(v.to_string()),
                Some(_) => return Err(bad_input()),
            };
            let out = run_ledger(state, ledger, true, |ws| {
                let my_teams: HashSet<&str> = ws
                    .team_members
                    .values()
                    .filter(|m| m.user_id == actor && m.status == "active")
                    .map(|m| m.team_id.as_str())
                    .collect();
                let mut rows: Vec<(String, String, String, String)> = ws
                    .team_members
                    .values()
                    .filter(|m| {
                        m.status == "active"
                            && m.user_id != actor
                            && my_teams.contains(m.team_id.as_str())
                    })
                    .filter_map(|m| {
                        let cursor = format!("{}:{}", m.team_id, m.user_id);
                        if after.as_deref().is_some_and(|a| cursor.as_str() <= a) {
                            return None;
                        }
                        ws.teams
                            .get(&m.team_id)
                            .map(|t| (cursor, m.team_id.clone(), t.name.clone(), m.user_id.clone()))
                    })
                    .collect();
                rows.sort_by(|a, b| a.0.cmp(&b.0));
                let profiles = state.domain_profiles(rows.iter().map(|r| r.3.as_str()), false)?;
                let mut filtered = Vec::new();
                for (cursor, tid, tname, uid) in rows {
                    if !profiles.get(&uid).is_some_and(|p| p.active)
                        || is_blocked_between(state, ws, &actor, &uid)?
                    {
                        continue;
                    }
                    filtered.push((cursor, tid, tname, uid));
                    if filtered.len() > 50 {
                        break;
                    }
                }
                let has_more = filtered.len() > 50;
                filtered.truncate(50);
                let next_cursor = has_more.then(|| filtered.last().map(|r| r.0.clone())).flatten();
                let items: Vec<Value> = filtered
                    .into_iter()
                    .map(|(_, tid, tname, uid)| json!({
                        "teamId": tid, "teamName": tname,
                        "targetAccountId": uid, "displayName": display_name_of(&profiles, &uid),
                    }))
                    .collect();
                Ok(json!({ "items": items, "nextCursor": next_cursor }))
            })?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [seg]) if seg.eq_ignore_ascii_case("preview") => {
            let actor = require_active_user(state, ctx)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["careerId", "versionId", "teamId", "targetAccountId"])?;
            let career_id = check_hiring_uuid(obj["careerId"].as_str().unwrap_or(""))?;
            let version_id = check_hiring_uuid(obj["versionId"].as_str().unwrap_or(""))?;
            let team_id = check_hiring_uuid(obj["teamId"].as_str().unwrap_or(""))?;
            let target = check_account_id(obj["targetAccountId"].as_str().unwrap_or(""), true)?;
            let out = run_ledger(state, ledger, true, |ws| {
                let src = resolve_source(state, ws, &actor, &career_id, &version_id, &team_id, &target)?;
                Ok(json!({
                    "careerId": src.career_id, "versionId": src.version_id,
                    "teamId": src.team_id, "targetAccountId": src.target_account_id,
                    "snapshot": src.snapshot, "sourceDigest": src.source_digest,
                    "versionRevision": src.version_revision,
                    "requesterMembershipRevision": src.requester_membership_revision,
                    "targetMembershipRevision": src.target_membership_revision,
                    "targetName": src.target_name,
                }))
            })?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [seg]) if seg.eq_ignore_ascii_case("requests") => create_request(state, ledger, req, ctx),
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("requests") => {
            let actor = require_active_user(state, ctx)?;
            check_allowed_query_keys(req, &["direction", "after"])?;
            let direction = match req.query_first("direction") {
                Some(d @ ("sent" | "received")) => d,
                _ => return Err(bad_input()),
            };
            let after = req.query_first("after").map(check_hiring_uuid).transpose()?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, true, |ws| {
                let mut rows: Vec<&ConfirmationRecord> = ws
                    .confirmations
                    .values()
                    .filter(|c| {
                        let owned = if direction == "sent" {
                            c.requester_id == actor
                        } else {
                            c.target_id == actor
                        };
                        owned && after.as_deref().is_none_or(|a| c.id.as_str() < a)
                    })
                    .collect();
                rows.sort_by(|a, b| b.id.cmp(&a.id));
                let has_more = rows.len() > 30;
                rows.truncate(30);
                let next_cursor = has_more.then(|| rows.last().map(|r| r.id.clone())).flatten();
                let mut uids = HashSet::new();
                for c in &rows {
                    uids.insert(c.requester_id.as_str());
                    uids.insert(c.target_id.as_str());
                }
                let profiles = state.domain_profiles(uids, false)?;
                let mut items = Vec::with_capacity(rows.len());
                for c in rows {
                    let live = is_confirmation_live(state, ws, c, &profiles)?;
                    let other_id = if c.requester_id == actor { &c.target_id } else { &c.requester_id };
                    let other_name = profiles.get(other_id).filter(|p| p.active).and_then(|p| p.name.as_deref());
                    items.push(project_request(c, &actor, live, other_name, now));
                }
                Ok(json!({ "items": items, "nextCursor": next_cursor }))
            })?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [r_seg, id, a_seg])
            if r_seg.eq_ignore_ascii_case("requests") && a_seg.eq_ignore_ascii_case("actions") =>
        {
            apply_action(state, ledger, req, ctx, id)
        }
        (Post, [seg]) if seg.eq_ignore_ascii_case("public-summaries") => {
            // 공개 경력 확인 요약: 로그인 불필요, 비공개 필드·계정·링크 절대 미노출.
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["careerIds"])?;
            let raw_ids = obj["careerIds"].as_array().ok_or_else(bad_input)?;
            if raw_ids.is_empty() || raw_ids.len() > 50 {
                return Err(bad_input());
            }
            let mut seen = HashSet::new();
            for v in raw_ids {
                let s = v.as_str().filter(|x| is_valid_uuid(x)).ok_or_else(bad_input)?;
                if !seen.insert(s.to_string()) {
                    return Err(bad_input());
                }
            }
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, true, |ws| {
                let mut candidates: Vec<&ConfirmationRecord> = ws
                    .confirmations
                    .values()
                    .filter(|c| {
                        seen.contains(&c.career_id)
                            && c.state == "confirmed"
                            && c.expires_at_ms > now
                            && c.confirmed_at_ms.is_some()
                            && c.snapshot.is_some()
                            && ws.careers.get(&c.career_id).is_some_and(|car| {
                                car.visibility == "public"
                                    && matches!(car.rights.as_str(), "owned" | "authorized")
                            })
                    })
                    .collect();
                candidates.sort_by(|a, b| {
                    a.career_id
                        .cmp(&b.career_id)
                        .then_with(|| b.confirmed_at_ms.cmp(&a.confirmed_at_ms))
                        .then_with(|| a.id.cmp(&b.id))
                });
                let mut uids = HashSet::new();
                for c in &candidates {
                    uids.insert(c.requester_id.as_str());
                    uids.insert(c.target_id.as_str());
                }
                let profiles = state.domain_profiles(uids, false)?;
                let (mut picked, mut items) = (HashSet::new(), Vec::new());
                for c in candidates {
                    if picked.contains(&c.career_id) || !is_confirmation_live(state, ws, c, &profiles)? {
                        continue;
                    }
                    let (Some(snap), Some(conf_ms)) = (c.snapshot.as_ref(), c.confirmed_at_ms) else {
                        continue;
                    };
                    picked.insert(c.career_id.clone());
                    items.push(json!({
                        "careerId": c.career_id,
                        "publicDigest": public_confirmation_digest(snap),
                        "tier": "counterparty-confirmed",
                        "confirmedAt": format_iso8601_utc(conf_ms),
                        "expiresAt": format_iso8601_utc(c.expires_at_ms),
                        "scope": snap.scope, "contribution": snap.contribution,
                        "startMonth": snap.start_month, "endMonth": snap.end_month,
                    }));
                    if items.len() >= 50 {
                        break;
                    }
                }
                Ok(Value::Array(items))
            })?;
            Ok(Some((HttpResponse::json(201, &out), false)))
        }
        _ => Ok(None),
    }
}

fn create_request(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(
        &obj,
        &[
            "careerId", "versionId", "teamId", "targetAccountId", "sourceDigest",
            "requesterMembershipRevision", "targetMembershipRevision", "consent", "mutationId",
        ],
    )?;
    let career_id = check_hiring_uuid(obj["careerId"].as_str().unwrap_or(""))?;
    let version_id = check_hiring_uuid(obj["versionId"].as_str().unwrap_or(""))?;
    let team_id = check_hiring_uuid(obj["teamId"].as_str().unwrap_or(""))?;
    let target = check_account_id(obj["targetAccountId"].as_str().unwrap_or(""), true)?;
    let src_digest = obj["sourceDigest"]
        .as_str()
        .filter(|s| s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
        .ok_or_else(bad_input)?
        .to_string();
    let req_mem_rev = check_revision(obj.get("requesterMembershipRevision"), 1)?;
    let tgt_mem_rev = check_revision(obj.get("targetMembershipRevision"), 1)?;
    if obj["consent"].as_str() != Some(CONSENT_LITERAL) {
        return Err(bad_input());
    }
    let mutation_id = check_hiring_uuid(obj["mutationId"].as_str().unwrap_or(""))?;
    let cmd_digest = canonical_digest(&json!({ "command": "request", "input": Value::Object(obj) }));
    let receipt_key = format!("{actor}:{mutation_id}");
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |ws| {
        if let Some(prev) = ws.confirmation_receipts.get(&receipt_key) {
            if prev.request_digest != cmd_digest {
                return Err(ApiError::conflict("confirmation_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.", None));
            }
            return Ok(prev.result.clone());
        }
        let preview = resolve_source(state, ws, &actor, &career_id, &version_id, &team_id, &target)?;
        if preview.source_digest != src_digest
            || preview.requester_membership_revision != req_mem_rev
            || preview.target_membership_revision != tgt_mem_rev
        {
            return Err(ApiError::conflict("confirmation_preview_stale", "공유 내용이나 팀 관계가 바뀌었어요. 미리보기를 다시 확인해 주세요.", None));
        }
        let utc_day_start = (now / DAY_MS) * DAY_MS;
        let sent_today = ws.confirmations.values().filter(|c| c.requester_id == actor && c.created_at_ms >= utc_day_start).count();
        let recv_today = ws.confirmations.values().filter(|c| c.target_id == target && c.created_at_ms >= utc_day_start).count();
        let total_sent = ws.confirmations.values().filter(|c| c.requester_id == actor).count();
        if sent_today >= 20 || recv_today >= 50 || total_sent >= 2000 {
            return Err(too_many());
        }
        let mut expired_events = Vec::new();
        for c in ws.confirmations.values_mut() {
            if c.version_id == version_id
                && c.target_id == target
                && matches!(c.state.as_str(), "requested" | "confirmed")
                && c.expires_at_ms <= now
            {
                c.state = "expired".into();
                c.revision = c.revision.saturating_add(1);
                expired_events.push(ConfirmationEventRecord {
                    id: random_uuid_v4(), request_id: c.id.clone(), actor_id: None,
                    action: "expired".into(), revision: c.revision, reason: None, occurred_at_ms: now,
                });
            }
        }
        ws.confirmation_events.extend(expired_events);
        if ws.confirmations.values().any(|c| {
            c.version_id == version_id && c.target_id == target && matches!(c.state.as_str(), "requested" | "confirmed")
        }) {
            return Err(ApiError::conflict("confirmation_active_exists", "이 버전에는 유효한 요청이나 확인이 이미 있어요.", None));
        }
        let id = random_uuid_v4();
        ws.confirmations.insert(
            id.clone(),
            ConfirmationRecord {
                id: id.clone(), requester_id: actor.clone(), target_id: target, career_id, version_id,
                version_revision: preview.version_revision, team_id,
                requester_membership_revision: preview.requester_membership_revision,
                target_membership_revision: preview.target_membership_revision,
                snapshot: Some(preview.snapshot), source_digest: preview.source_digest,
                consent: CONSENT_LITERAL.into(), state: "requested".into(), revision: 1,
                created_at_ms: now, expires_at_ms: now.saturating_add(CONFIRMATION_TTL_MS),
                confirmed_at_ms: None, redacted_at_ms: None, redaction_reason: None,
            },
        );
        ws.confirmation_events.push(ConfirmationEventRecord {
            id: random_uuid_v4(), request_id: id.clone(), actor_id: Some(actor.clone()),
            action: "requested".into(), revision: 1, reason: None, occurred_at_ms: now,
        });
        let result = json!({ "id": id, "state": "requested", "revision": 1 });
        ws.confirmation_receipts.insert(
            receipt_key,
            ConfirmationReceiptRecord {
                actor_id: actor, mutation_id, request_digest: cmd_digest, result: result.clone(),
            },
        );
        Ok(result)
    })?;
    Ok(Some((HttpResponse::json(201, &out), true)))
}

fn apply_action(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let req_id = check_hiring_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["action", "expectedRevision", "mutationId"])?;
    let action = match obj["action"].as_str() {
        Some(a @ ("confirmed" | "declined" | "revoked")) => a.to_string(),
        _ => return Err(bad_input()),
    };
    let expected_rev = check_revision(obj.get("expectedRevision"), 1)?;
    let mutation_id = check_hiring_uuid(obj["mutationId"].as_str().unwrap_or(""))?;
    let cmd_digest = canonical_digest(&json!({ "command": "action", "id": req_id, "input": Value::Object(obj) }));
    let receipt_key = format!("{actor}:{mutation_id}");
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |ws| {
        if let Some(prev) = ws.confirmation_receipts.get(&receipt_key) {
            if prev.request_digest != cmd_digest {
                return Err(ApiError::conflict("confirmation_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.", None));
            }
            return Ok(prev.result.clone());
        }
        let route = ws
            .confirmations
            .get(&req_id)
            .filter(|c| c.requester_id == actor || c.target_id == actor)
            .cloned()
            .ok_or_else(|| ApiError::not_found("내 확인 요청을 찾을 수 없어요."))?;
        if action != "revoked" && actor != route.target_id {
            return Err(ApiError::forbidden("요청받은 상대방만 확인하거나 거절할 수 있어요."));
        }
        if action == "confirmed" {
            let src = resolve_source(
                state, ws, &route.requester_id, &route.career_id,
                &route.version_id, &route.team_id, &route.target_id,
            )?;
            if src.source_digest != route.source_digest
                || src.requester_membership_revision != route.requester_membership_revision
                || src.target_membership_revision != route.target_membership_revision
            {
                return Err(ApiError::conflict("confirmation_source_changed", "요청 이후 내용이나 팀 관계가 변경되었어요.", None));
            }
        }
        let Some(row) = ws.confirmations.get_mut(&req_id) else {
            return Err(ApiError::not_found("내 확인 요청을 찾을 수 없어요."));
        };
        if row.revision != expected_rev
            && !(action == "revoked" && expected_rev < row.revision && row.state == "confirmed")
        {
            return Err(ApiError::conflict("confirmation_revision_changed", "요청 상태가 바뀌었어요. 새로 불러와 주세요.", None));
        }
        if !matches!(row.state.as_str(), "requested" | "confirmed") {
            return Err(ApiError::conflict("confirmation_already_closed", "이미 종료된 요청이에요.", None));
        }
        if action != "revoked" && row.state != "requested" {
            return Err(ApiError::conflict("confirmation_not_pending", "대기 중인 요청에만 응답할 수 있어요.", None));
        }
        let next_state = if row.expires_at_ms <= now { "expired".to_string() } else { action };
        row.state = next_state.clone();
        row.revision = row.revision.saturating_add(1);
        if next_state == "confirmed" {
            row.confirmed_at_ms = Some(now);
        }
        let next_rev = row.revision;
        ws.confirmation_events.push(ConfirmationEventRecord {
            id: random_uuid_v4(), request_id: req_id.clone(), actor_id: Some(actor.clone()),
            action: next_state.clone(), revision: next_rev, reason: None, occurred_at_ms: now,
        });
        let result = json!({ "id": req_id, "state": next_state, "revision": next_rev });
        ws.confirmation_receipts.insert(
            receipt_key,
            ConfirmationReceiptRecord {
                actor_id: actor, mutation_id, request_digest: cmd_digest, result: result.clone(),
            },
        );
        Ok(result)
    })?;
    Ok(Some((HttpResponse::json(201, &out), true)))
}
