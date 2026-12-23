#![forbid(unsafe_code)]
//! 관리자 통합 신고 큐 조회·원자적 처리(`admin_content_reports` + `fanpost:...` + `message:...`).

use std::sync::Mutex;

use serde_json::{json, Value};

use super::guard_and_audit::{
    append_audit, bad_request_with_error, json_no_store, optional_body_object,
    parse_positive_usize, require_admin_actor, resolve_effective_user, AdminAccessTier,
};
use super::types::{AdminConsoleLedger, MessageReportNoteRecord};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::{run_ledger, Ledger};
use crate::routes::messaging::MessagingLedger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

fn report_already_processed_conflict() -> ApiError {
    ApiError::conflict(
        "report_already_processed",
        "신고가 이미 처리되었습니다. 최신 목록을 확인해 주세요.",
        None,
    )
}

pub(super) fn handle_get_content_reports(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    run_ledger(state, ledger, true, |data| {
        require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(Value::Null)
    })?;

    let limit = parse_positive_usize(req.query_first("limit"), 50, 1, 200);
    let requested_status = req.query_first("status").unwrap_or("pending").trim();
    let status_filter = match requested_status {
        "pending" | "resolved" | "dismissed" | "all" => requested_status,
        _ => "pending",
    };

    let msg_reports = state
        .journal
        .run(state, &state.messaging, true, || {
            let guard = state
                .messaging
                .lock()
                .map_err(|_| database_unavailable_503(MessagingLedger::NAME))?;
            Ok(guard.reports.clone())
        })
        .unwrap_or_default();

    let community_reports = crate::routes::community::admin_list_reports(
        state,
        &state.community,
        Some(status_filter),
        Some(limit),
    )
    .ok()
    .and_then(|v| v.get("items").and_then(Value::as_array).cloned())
    .unwrap_or_default();

    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let mut items: Vec<(i64, Value)> = Vec::new();

        for r in data.content_reports.values() {
            if status_filter != "all" && r.status != status_filter {
                continue;
            }
            let reporter = resolve_effective_user(state, data, &r.reporter_id);
            let ts = parse_iso8601_ms(&r.created_at).unwrap_or(0);
            items.push((
                ts,
                json!({
                    "id": r.id,
                    "reporterId": r.reporter_id,
                    "reporterName": reporter.as_ref().and_then(|u| u.name.clone()),
                    "reporterEmail": reporter.map(|u| u.email),
                    "targetType": r.target_type,
                    "targetId": r.target_id,
                    "reason": r.reason,
                    "status": r.status,
                    "resolutionNote": r.resolution_note,
                    "createdAt": r.created_at,
                }),
            ));
        }

        for r in &msg_reports {
            let note_ov = data.message_report_notes.get(&r.id);
            let raw_status = note_ov
                .map(|n| n.status.as_str())
                .unwrap_or(r.status.as_str());
            let mapped_status = if matches!(raw_status, "open" | "reviewing") {
                "pending"
            } else {
                raw_status
            };
            if status_filter != "all" && mapped_status != status_filter {
                continue;
            }
            let reporter = resolve_effective_user(state, data, &r.reporter_id);
            let created_iso = format_iso8601_utc(r.created_at_ms);
            items.push((
                r.created_at_ms as i64,
                json!({
                    "id": format!("message:{}", r.id),
                    "reporterId": r.reporter_id,
                    "reporterName": reporter.as_ref().and_then(|u| u.name.clone()),
                    "reporterEmail": reporter.map(|u| u.email),
                    "targetType": "member_message",
                    "targetId": r.message_id,
                    "reason": r.reason,
                    "details": r.details,
                    "status": mapped_status,
                    "resolutionNote": note_ov.and_then(|n| n.resolution_note.clone()),
                    "evidenceSnapshot": r.evidence_snapshot,
                    "createdAt": created_iso,
                }),
            ));
        }

        let mut seen_fanpost_ids = std::collections::HashSet::new();
        for r in data.fan_post_reports.values() {
            if status_filter != "all" && r.status != status_filter {
                continue;
            }
            let reporter = resolve_effective_user(state, data, &r.reporter_id);
            let post = data.community_posts.get(&r.post_id);
            let details_parts: Vec<&str> = post
                .into_iter()
                .flat_map(|p| [p.title.as_str(), p.target_label.as_str()])
                .filter(|s| !s.is_empty())
                .collect();
            let details = (!details_parts.is_empty()).then(|| details_parts.join(" · "));
            let ts = parse_iso8601_ms(&r.created_at).unwrap_or(0);
            let fid = format!("fanpost:{}:{}", r.post_id, r.reporter_id);
            seen_fanpost_ids.insert(fid.clone());
            items.push((
                ts,
                json!({
                    "id": fid,
                    "reporterId": r.reporter_id,
                    "reporterName": reporter.as_ref().and_then(|u| u.name.clone()),
                    "reporterEmail": reporter.map(|u| u.email),
                    "targetType": "fan_post",
                    "targetId": r.post_id,
                    "reason": r.reason,
                    "details": details,
                    "status": r.status,
                    "resolutionNote": r.resolution_note,
                    "createdAt": r.created_at,
                }),
            ));
        }
        for cr in &community_reports {
            let fid = cr.get("id").and_then(Value::as_str).unwrap_or("");
            if !fid.is_empty() && !seen_fanpost_ids.insert(fid.to_string()) {
                continue;
            }
            let ts = cr
                .get("createdAt")
                .and_then(Value::as_str)
                .and_then(parse_iso8601_ms)
                .unwrap_or(0);
            items.push((ts, cr.clone()));
        }

        items.sort_by_key(|a| std::cmp::Reverse(a.0));
        let out: Vec<Value> = items.into_iter().take(limit).map(|(_, v)| v).collect();
        Ok(json!({ "items": out }))
    })?;
    Ok(json_no_store(200, &body))
}

pub(super) fn handle_resolve_content_report(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    report_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_val = run_ledger(state, ledger, true, |data| {
        let a = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        Ok(json!({ "id": a.id }))
    })?;
    let actor_id = actor_val["id"].as_str().unwrap_or("").to_string();

    let map = optional_body_object(req)?;
    let status = if map.get("action").and_then(Value::as_str) == Some("dismiss") {
        "dismissed"
    } else {
        "resolved"
    };
    let action_name = if status == "dismissed" {
        "dismiss"
    } else {
        "resolve"
    };
    let note: String = map
        .get("note")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .chars()
        .take(500)
        .collect();

    if let Some(raw_msg_id) = report_id.strip_prefix("message:") {
        let msg_report_id = raw_msg_id.trim();
        if msg_report_id.is_empty() {
            return Err(bad_request_with_error("신고 식별자가 올바르지 않아요."));
        }
        let prev_status = state.journal.run(state, &state.messaging, false, || {
            let mut guard = state
                .messaging
                .lock()
                .map_err(|_| database_unavailable_503(MessagingLedger::NAME))?;
            let Some(rec) = guard.reports.iter_mut().find(|r| r.id == msg_report_id) else {
                return Err(bad_request_with_error("메시지 신고를 찾을 수 없어요."));
            };
            if !matches!(rec.status.as_str(), "open" | "reviewing") {
                return Err(report_already_processed_conflict());
            }
            let prev = rec.status.clone();
            rec.status = status.to_string();
            Ok(prev)
        })?;

        let commit_res = run_ledger(state, ledger, false, |data| {
            let verified_actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
            let now_iso = format_iso8601_utc(unix_timestamp_ms());
            data.message_report_notes.insert(
                msg_report_id.to_string(),
                MessageReportNoteRecord {
                    report_id: msg_report_id.to_string(),
                    status: status.to_string(),
                    resolution_note: Some(note.clone()),
                    reviewed_by: actor_id.clone(),
                    reviewed_at: now_iso.clone(),
                },
            );
            append_audit(
                data,
                &verified_actor,
                "MESSAGE_REPORT_RESOLVE",
                "message_report",
                Some(msg_report_id),
                json!({ "status": status, "note": note }),
                &now_iso,
            );
            Ok(json!({ "ok": true, "reportId": report_id, "status": status }))
        });
        let body = match commit_res {
            Ok(b) => b,
            Err(err) => {
                let _ = state.journal.run(state, &state.messaging, false, || {
                    if let Ok(mut guard) = state.messaging.lock() {
                        if let Some(rec) = guard.reports.iter_mut().find(|r| r.id == msg_report_id)
                        {
                            rec.status = prev_status.clone();
                        }
                    }
                    Ok(())
                });
                return Err(err);
            }
        };
        return Ok(json_no_store(201, &body));
    }

    if let Some(rest) = report_id.strip_prefix("fanpost:") {
        let Some((post_id, reporter_id)) = rest.rsplit_once(':') else {
            return Err(bad_request_with_error("신고 식별자가 올바르지 않아요."));
        };
        if post_id.is_empty() || reporter_id.is_empty() {
            return Err(bad_request_with_error("신고 식별자가 올바르지 않아요."));
        }
        match crate::routes::community::admin_resolve_report(
            state,
            &state.community,
            &actor_id,
            report_id,
            action_name,
            Some(&note),
        ) {
            Ok(res_val) => {
                let key = format!("{post_id}:{reporter_id}");
                let _ = run_ledger(state, ledger, false, |data| {
                    let verified = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
                    let now_iso = format_iso8601_utc(unix_timestamp_ms());
                    if let Some(mirror) = data.fan_post_reports.get_mut(&key) {
                        if mirror.status == "pending" {
                            mirror.status = status.to_string();
                            mirror.resolved_by = Some(verified.id.clone());
                            mirror.resolved_at = Some(now_iso.clone());
                            mirror.resolution_note = Some(note.clone());
                        }
                    }
                    append_audit(
                        data,
                        &verified,
                        "FAN_POST_REPORT_RESOLVE",
                        "fan_post_report",
                        Some(report_id),
                        json!({ "status": status, "note": note }),
                        &now_iso,
                    );
                    Ok(Value::Null)
                })?;
                return Ok(json_no_store(201, &res_val));
            }
            Err(err) if err.status == 409 || err.status >= 500 => return Err(err),
            Err(_) => {
                // `CommunityLedger`에 없으면 `AdminConsoleLedger.fan_post_reports` 폴백으로 진행한다.
            }
        }
    }

    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let now_iso = format_iso8601_utc(unix_timestamp_ms());

        if let Some(rest) = report_id.strip_prefix("fanpost:") {
            let Some((post_id, reporter_id)) = rest.rsplit_once(':') else {
                return Err(bad_request_with_error("신고 식별자가 올바르지 않아요."));
            };
            if post_id.is_empty() || reporter_id.is_empty() {
                return Err(bad_request_with_error("신고 식별자가 올바르지 않아요."));
            }
            let key = format!("{post_id}:{reporter_id}");
            let Some(rec) = data.fan_post_reports.get_mut(&key) else {
                return Err(bad_request_with_error("게시글 신고를 찾을 수 없어요."));
            };
            if rec.status != "pending" {
                return Err(report_already_processed_conflict());
            }
            rec.status = status.to_string();
            rec.resolved_by = Some(actor.id.clone());
            rec.resolved_at = Some(now_iso.clone());
            rec.resolution_note = Some(note.clone());
            append_audit(
                data,
                &actor,
                "FAN_POST_REPORT_RESOLVE",
                "fan_post_report",
                Some(&key),
                json!({ "status": status, "note": note }),
                &now_iso,
            );
            return Ok(json!({ "ok": true, "reportId": report_id, "status": status }));
        }

        let Some(rec) = data.content_reports.get_mut(report_id) else {
            return Err(bad_request_with_error("콘텐츠 신고를 찾을 수 없습니다."));
        };
        if rec.status != "pending" {
            return Err(report_already_processed_conflict());
        }
        rec.status = status.to_string();
        rec.resolved_by = Some(actor.id.clone());
        rec.resolved_at = Some(now_iso.clone());
        rec.resolution_note = Some(note.clone());
        append_audit(
            data,
            &actor,
            "CONTENT_REPORT_RESOLVE",
            "report",
            Some(report_id),
            json!({ "status": status, "note": note }),
            &now_iso,
        );
        Ok(json!({ "ok": true, "reportId": report_id, "status": status }))
    })?;
    Ok(json_no_store(201, &body))
}
