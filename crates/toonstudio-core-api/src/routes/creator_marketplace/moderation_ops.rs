#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 신고·운영 모더레이션·고아 신고 종결 핸들러.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::resources_catalog::{absolute_heads_map, is_publisher_active};
use super::starter_catalog;
use super::types::{
    bad_request_code, not_found_code, package_key, too_many_requests_code,
    PackageModerationDecisionRecord, PackageModerationRecord, ResourceReportRecord,
    MAX_MODERATION_PAGE_SIZE, MODERATION_ACTIONS, REPORT_RATE_LIMIT, REPORT_REASONS,
    REPORT_STATUSES, REPORT_WINDOW_MS,
};
use super::{
    parse_strict_json_object, private_no_store_json, require_active_actor, require_staff_actor,
    CreatorMarketplaceLedger,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn reporter_gate_key(reporter_id: &str) -> String {
    sha256_hex(format!("toonspectrum:creator-marketplace:report:v1\0{reporter_id}").as_bytes())
}

pub fn handle_report(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let body = parse_strict_json_object(req)?;
    if body
        .keys()
        .any(|k| !matches!(k.as_str(), "reason" | "details"))
    {
        return Err(ApiError::bad_request("신고 요청 형식이 올바르지 않아요."));
    }
    let reason = body
        .get("reason")
        .and_then(Value::as_str)
        .filter(|r| REPORT_REASONS.contains(r))
        .ok_or_else(|| ApiError::bad_request("올바른 신고 사유를 선택해 주세요."))?
        .to_string();
    let details = match body.get("details") {
        None => String::new(),
        Some(Value::String(s)) if s.trim().chars().count() <= 500 => s.trim().to_string(),
        _ => return Err(ApiError::bad_request("신고 상세 내용은 500자 이하여야 해요.")),
    };
    let now_ms = unix_timestamp_ms();
    let rkey_hash = reporter_gate_key(&actor.id);
    let id_norm = id.to_ascii_lowercase();

    let val = run_ledger(state, ledger, false, |d| {
        let Some(rec) = d
            .resources
            .get(id)
            .or_else(|| d.resources.get(&id_norm))
            .or_else(|| starter_catalog::find_starter_by_id(&id_norm))
            .cloned()
        else {
            return Err(not_found_code(
                "creator_marketplace_report_target_not_found",
                "신고할 수 있는 공개 마켓 리소스를 찾지 못했어요.",
            ));
        };
        let is_unmaterialized_starter = !d.resources.contains_key(&rec.id);
        let pkey = package_key(&rec.publisher_id, &rec.package_id);
        let mod_rec = d.package_moderation.get(&pkey);
        if mod_rec.is_some_and(|m| m.state != "active") {
            return Err(not_found_code(
                "creator_marketplace_report_target_not_found",
                "신고할 수 있는 공개 마켓 리소스를 찾지 못했어요.",
            ));
        }
        let mod_rev = mod_rec.map_or(0, |m| m.revision);
        let head_epoch = d
            .resources
            .values()
            .filter(|r| r.publisher_id == rec.publisher_id && r.package_id == rec.package_id)
            .map(|r| r.release_ordinal)
            .max()
            .unwrap_or(rec.release_ordinal);
        if rec.publisher_id == actor.id {
            return Err(bad_request_code(
                "creator_marketplace_self_report_forbidden",
                "자신이 배포한 마켓 리소스는 신고할 수 없어요.",
            ));
        }

        let dup = d.reports.values().any(|rep| {
            rep.package_publisher_id == rec.publisher_id
                && rep.package_id == rec.package_id
                && rep.package_moderation_revision == mod_rev
                && rep.package_report_epoch == head_epoch
                && rep.reporter_key_hash == rkey_hash
        });
        if dup {
            return Err(ApiError::conflict(
                "creator_marketplace_report_duplicate",
                "현재 패키지 릴리스 주기에서 이미 신고했어요.",
                None,
            ));
        }

        let cutoff = now_ms.saturating_sub(REPORT_WINDOW_MS);
        let active_event_count = d
            .report_events
            .get(&rkey_hash)
            .map_or(0, |ev| ev.iter().filter(|&&ts| ts > cutoff).count());
        if active_event_count >= REPORT_RATE_LIMIT {
            return Err(too_many_requests_code(
                "creator_marketplace_report_rate_limited",
                "오늘 제출할 수 있는 마켓 신고 수를 초과했어요.",
            ));
        }

        if is_unmaterialized_starter {
            starter_catalog::materialize_starter_into_ledger(state, d, &rec.id)?;
        }

        let events = d.report_events.entry(rkey_hash.clone()).or_default();
        events.retain(|&ts| ts > cutoff);
        events.push(now_ms);

        let report_id = random_uuid_v4();
        let evidence = json!({
            "schemaVersion": 3,
            "resourceId": rec.id,
            "publisherId": rec.publisher_id,
            "packageId": rec.package_id,
            "packageModerationRevision": mod_rev,
            "packageReportEpoch": head_epoch,
            "name": rec.name,
            "kind": rec.kind,
            "resourceVersion": rec.resource_version,
            "license": rec.license,
            "manifestHash": rec.manifest_hash,
            "manifestByteSize": rec.manifest_byte_size,
            "releaseCreatedAt": format_iso8601_utc(rec.created_at_ms),
        });
        let canonical_resource_id = rec.id.clone();
        d.reports.insert(
            report_id.clone(),
            ResourceReportRecord {
                id: report_id.clone(),
                resource_id: Some(canonical_resource_id.clone()),
                resource_snapshot_id: canonical_resource_id,
                package_publisher_id: rec.publisher_id,
                package_id: rec.package_id,
                package_moderation_revision: mod_rev,
                package_report_epoch: head_epoch,
                reporter_id: Some(actor.id.clone()),
                reporter_key_hash: rkey_hash,
                reason,
                details,
                status: "open".into(),
                resolution_note: String::new(),
                reviewed_by: None,
                reviewed_at_ms: None,
                created_at_ms: now_ms,
                evidence,
            },
        );
        Ok(json!({ "reported": true, "reportId": report_id, "status": "open" }))
    })?;
    Ok(private_no_store_json(201, &val))
}

pub fn handle_list_moderation(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _staff = require_staff_actor(state, ctx, "관리자만 마켓 신고를 검수할 수 있어요.")?;
    for key in req.query.keys() {
        if !matches!(key.as_str(), "status" | "limit" | "offset") {
            return Err(ApiError::bad_request("허용되지 않은 검수 큐 파라미터예요."));
        }
    }
    let status = match req.query_first("status") {
        None => "open",
        Some(s) if REPORT_STATUSES.contains(&s) => s,
        Some(_) => return Err(ApiError::bad_request("올바르지 않은 신고 상태예요.")),
    };
    let limit = match req.query_first("limit") {
        None => MAX_MODERATION_PAGE_SIZE,
        Some(raw) => {
            let n: usize = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("limit은 1~50 정수여야 해요."))?;
            if !(1..=MAX_MODERATION_PAGE_SIZE).contains(&n) {
                return Err(ApiError::bad_request("limit은 1~50 정수여야 해요."));
            }
            n
        }
    };
    let offset = match req.query_first("offset") {
        None => 0usize,
        Some(raw) => {
            let n: usize = raw
                .trim()
                .parse()
                .map_err(|_| ApiError::bad_request("offset은 0~1000000 정수여야 해요."))?;
            if n > 1_000_000 {
                return Err(ApiError::bad_request("offset은 0~1000000 정수여야 해요."));
            }
            n
        }
    };

    let val = run_ledger(state, ledger, true, |d| {
        let mut rows: Vec<&ResourceReportRecord> =
            d.reports.values().filter(|r| r.status == status).collect();
        rows.sort_by(|a, b| {
            b.created_at_ms
                .cmp(&a.created_at_ms)
                .then_with(|| b.id.cmp(&a.id))
        });
        let sliced: Vec<&ResourceReportRecord> =
            rows.into_iter().skip(offset).take(limit + 1).collect();
        let next_off = offset.saturating_add(limit);
        let has_more = sliced.len() > limit && next_off <= 1_000_000;
        let page: Vec<_> = sliced.into_iter().take(limit).collect();

        let mut user_ids: HashSet<&str> = HashSet::new();
        for rep in &page {
            if let Some(ref rid) = rep.reporter_id {
                user_ids.insert(rid.as_str());
            }
            user_ids.insert(rep.package_publisher_id.as_str());
        }
        let profiles = state.domain_profiles(user_ids, false)?;
        let heads = absolute_heads_map(d);

        let items: Vec<Value> = page
            .into_iter()
            .map(|rep| {
                let pkey = package_key(&rep.package_publisher_id, &rep.package_id);
                let mod_rec = d.package_moderation.get(&pkey);
                let head = heads.get(&pkey).copied();
                let current_res = rep
                    .resource_id
                    .as_deref()
                    .and_then(|rid| d.resources.get(rid))
                    .map(|r| {
                        let hidden = mod_rec.is_some_and(|m| m.state == "hidden");
                        json!({
                            "id": r.id,
                            "hidden": hidden,
                            "delistedAt": r.delisted_at_ms.map(format_iso8601_utc),
                        })
                    });
                let current_pkg = match (mod_rec, head) {
                    (Some(m), Some(h)) => {
                        let avail = if m.state == "hidden" {
                            json!({ "state": "unavailable", "reason": "moderated" })
                        } else if !is_publisher_active(&profiles, &rep.package_publisher_id) {
                            json!({ "state": "unavailable", "reason": "publisher-unavailable" })
                        } else if h.delisted_at_ms.is_some() {
                            json!({ "state": "unavailable", "reason": "owner-delisted" })
                        } else {
                            json!({ "state": "available", "currentHead": { "id": h.id } })
                        };
                        Some(json!({
                            "publisherId": m.publisher_id,
                            "packageId": m.package_id,
                            "moderationTargetId": h.id,
                            "moderation": {
                                "state": m.state,
                                "revision": m.revision,
                                "hiddenAt": m.hidden_at_ms.map(format_iso8601_utc),
                            },
                            "availability": avail,
                        }))
                    }
                    _ => None,
                };
                let reporter_name = rep
                    .reporter_id
                    .as_deref()
                    .and_then(|rid| profiles.get(rid))
                    .and_then(|p| p.name.as_deref())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("탈퇴한 신고 회원");
                json!({
                    "reportId": rep.id,
                    "reason": rep.reason,
                    "details": rep.details,
                    "status": rep.status,
                    "resolutionNote": rep.resolution_note,
                    "reporter": { "id": rep.reporter_id, "name": reporter_name },
                    "reviewedBy": rep.reviewed_by,
                    "reviewedAt": rep.reviewed_at_ms.map(format_iso8601_utc),
                    "createdAt": format_iso8601_utc(rep.created_at_ms),
                    "evidence": rep.evidence,
                    "currentResource": current_res,
                    "currentPackage": current_pkg,
                })
            })
            .collect();
        Ok(json!({
            "items": items,
            "status": status,
            "limit": limit,
            "offset": offset,
            "hasMore": has_more,
            "nextOffset": has_more.then_some(next_off),
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_moderate_resource(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let staff = require_staff_actor(state, ctx, "관리자만 마켓 신고를 검수할 수 있어요.")?;
    let body = parse_strict_json_object(req)?;
    if body
        .keys()
        .any(|k| !matches!(k.as_str(), "action" | "sourceReportId" | "note"))
    {
        return Err(ApiError::bad_request("모더레이션 요청 형식이 올바르지 않아요."));
    }
    let action = body
        .get("action")
        .and_then(Value::as_str)
        .filter(|a| MODERATION_ACTIONS.contains(a))
        .ok_or_else(|| ApiError::bad_request("지원하지 않는 모더레이션 동작이에요."))?
        .to_string();
    let note = body
        .get("note")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 500)
        .ok_or_else(|| ApiError::bad_request("검수 메모는 1~500자여야 해요."))?
        .to_string();
    let source_report_id = match body.get("sourceReportId") {
        None => None,
        Some(Value::String(s)) if is_valid_uuid(s) => Some(s.to_string()),
        _ => return Err(ApiError::bad_request("sourceReportId는 UUID여야 해요.")),
    };
    let now_ms = unix_timestamp_ms();
    let id_norm = id.to_ascii_lowercase();

    let val = run_ledger(state, ledger, false, |d| {
        let Some(anchor) = d
            .resources
            .get(id)
            .or_else(|| d.resources.get(&id_norm))
            .or_else(|| starter_catalog::find_starter_by_id(&id_norm))
            .cloned()
        else {
            return Err(not_found_code(
                "creator_marketplace_moderation_target_not_found",
                "검수할 마켓 리소스를 찾지 못했어요.",
            ));
        };
        let is_unmaterialized_starter = !d.resources.contains_key(&anchor.id);

        if let Some(ref src_id) = source_report_id {
            let valid_source = d.reports.get(src_id).is_some_and(|rep| {
                rep.status == "open"
                    && rep.package_publisher_id == anchor.publisher_id
                    && rep.package_id == anchor.package_id
            });
            if !valid_source {
                return Err(ApiError::conflict(
                    "creator_marketplace_moderation_source_report_invalid",
                    "검수 기준 신고가 이 패키지의 열린 신고와 일치하지 않아요.",
                    None,
                ));
            }
        }

        if is_unmaterialized_starter {
            starter_catalog::materialize_starter_into_ledger(state, d, &anchor.id)?;
        }

        let head_delisted = d
            .resources
            .values()
            .filter(|r| r.publisher_id == anchor.publisher_id && r.package_id == anchor.package_id)
            .max_by_key(|r| r.release_ordinal)
            .is_some_and(|h| h.delisted_at_ms.is_some());

        let pkey = package_key(&anchor.publisher_id, &anchor.package_id);
        let mod_entry = d
            .package_moderation
            .entry(pkey)
            .or_insert_with(|| PackageModerationRecord {
                publisher_id: anchor.publisher_id.clone(),
                package_id: anchor.package_id.clone(),
                state: "active".into(),
                revision: 0,
                hidden_at_ms: None,
                current_decision_id: None,
                updated_at_ms: now_ms,
            });
        let requested_state = match action.as_str() {
            "hide" => Some("hidden"),
            "restore" => Some("active"),
            _ => None,
        };
        let mut changed = false;
        let mut decision_id: Option<String> = None;
        if let Some(next_state) = requested_state {
            if next_state != mod_entry.state {
                let dec_id = random_uuid_v4();
                mod_entry.revision = mod_entry.revision.saturating_add(1);
                mod_entry.state = next_state.to_string();
                mod_entry.hidden_at_ms = (next_state == "hidden").then_some(now_ms);
                mod_entry.current_decision_id = Some(dec_id.clone());
                mod_entry.updated_at_ms = now_ms.max(mod_entry.updated_at_ms.saturating_add(1));
                let next_rev = mod_entry.revision;
                d.moderation_decisions.push(PackageModerationDecisionRecord {
                    id: dec_id.clone(),
                    publisher_id: anchor.publisher_id.clone(),
                    package_id: anchor.package_id.clone(),
                    revision: next_rev,
                    action: action.clone(),
                    reviewer_id: staff.id.clone(),
                    note: note.clone(),
                    source_resource_id: anchor.id.clone(),
                    source_report_id: source_report_id.clone(),
                    created_at_ms: now_ms,
                });
                decision_id = Some(dec_id);
                changed = true;
            }
        }
        let final_state = mod_entry.state.clone();
        let final_rev = mod_entry.revision;
        let final_hidden_at = mod_entry.hidden_at_ms;

        let target_report_status = if action == "hide" { "resolved" } else { "dismissed" };
        let mut reviewed_count = 0usize;
        for rep in d.reports.values_mut() {
            if rep.package_publisher_id == anchor.publisher_id
                && rep.package_id == anchor.package_id
                && rep.status == "open"
            {
                rep.status = target_report_status.to_string();
                rep.resolution_note = note.clone();
                rep.reviewed_by = Some(staff.id.clone());
                rep.reviewed_at_ms = Some(now_ms);
                reviewed_count += 1;
            }
        }
        Ok(json!({
            "moderated": true,
            "scope": "package",
            "action": action,
            "changed": changed,
            "hidden": final_state == "hidden",
            "delisted": head_delisted,
            "reviewedReportCount": reviewed_count,
            "decisionId": decision_id,
            "package": {
                "publisherId": anchor.publisher_id,
                "packageId": anchor.package_id,
                "moderation": {
                    "state": final_state,
                    "revision": final_rev,
                    "hiddenAt": final_hidden_at.map(format_iso8601_utc),
                },
            },
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_dismiss_orphan_report(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    report_id: &str,
) -> Result<HttpResponse, ApiError> {
    let staff = require_staff_actor(state, ctx, "관리자만 고아 마켓 신고를 종결할 수 있어요.")?;
    let body = parse_strict_json_object(req)?;
    if body.len() != 2 || body.get("action").and_then(Value::as_str) != Some("dismiss") {
        return Err(ApiError::bad_request("고아 신고 종결 요청 형식이 올바르지 않아요."));
    }
    let note = body
        .get("note")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 500)
        .ok_or_else(|| ApiError::bad_request("검수 메모는 1~500자여야 해요."))?
        .to_string();
    let now_ms = unix_timestamp_ms();

    let val = run_ledger(state, ledger, false, |d| {
        let Some(target) = d.reports.get(report_id).cloned() else {
            return Err(not_found_code(
                "creator_marketplace_orphan_report_not_found",
                "종결할 마켓 신고를 찾지 못했어요.",
            ));
        };
        let still_attached = target
            .resource_id
            .as_deref()
            .is_some_and(|rid| d.resources.contains_key(rid));
        if still_attached {
            return Err(ApiError::conflict(
                "creator_marketplace_orphan_report_still_attached",
                "리소스가 남아 있는 신고는 리소스 중재 경로에서 처리해야 해요.",
                None,
            ));
        }
        if target.status != "open" {
            return Err(ApiError::conflict(
                "creator_marketplace_orphan_report_already_closed",
                "이미 종결된 신고는 다시 변경할 수 없어요.",
                None,
            ));
        }
        let mut dismissed_count = 0usize;
        for rep in d.reports.values_mut() {
            let orphan = rep
                .resource_id
                .as_deref()
                .is_none_or(|rid| !d.resources.contains_key(rid));
            if rep.resource_snapshot_id == target.resource_snapshot_id
                && orphan
                && rep.status == "open"
            {
                rep.resource_id = None;
                rep.status = "dismissed".into();
                rep.resolution_note = note.clone();
                rep.reviewed_by = Some(staff.id.clone());
                rep.reviewed_at_ms = Some(now_ms);
                dismissed_count += 1;
            }
        }
        if dismissed_count == 0 {
            return Err(ApiError::conflict(
                "creator_marketplace_orphan_report_already_closed",
                "이미 종결된 신고는 다시 변경할 수 없어요.",
                None,
            ));
        }
        Ok(json!({
            "dismissed": true,
            "reportId": report_id,
            "dismissedReportCount": dismissed_count,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}
