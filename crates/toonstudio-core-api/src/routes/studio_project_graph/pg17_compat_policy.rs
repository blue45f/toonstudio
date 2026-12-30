#![forbid(unsafe_code)]
//! 호환성 리포트(3) 및 검수 정책(3) PostgreSQL 17 직접 R/W 라우트 핸들러.
//!
//! - `0083` 쿼럼 평가(`parallel`·`sequential`, `accessCurrent`, 최신 `(groupId, actorId)` 투표,
//!   순차 단계 `stateVersion > depVer`)를 DB 트리거와 병행하여 서버 응답에서 일관되게 계산한다.
//! - 6개 라우트 전부 PG17 `reviews_and_policy` 저장소에 연결한다(`GET .../compatibility-reports`는
//!   `LEFT JOIN studio_blob`으로 `sourceMediaType`을 조회한다).

use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;
use serde_json::{json, Value};

use super::compatibility_and_policy::{parse_report_items, summarize_and_grade};
use super::pg17::{
    map_pg_err, no_store_json, parse_json_object_no_store, require_pg17_actor, with_no_store_err,
};
use super::{canonical_sha256, err_code, is_read_method, is_sha256_hex, require_entity_id};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::reviews_and_policy::{
    self as pg_reviews, CreateCompatReportInput, ReviewPolicyCommandInput,
    StudioCompatibilityReportRecord, StudioReviewPolicyRecord, StudioReviewPolicyVote,
};
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{ApiError, RequestContext};

const VALID_FORMATS: [&str; 22] = [
    "psd", "psb", "png", "jpeg", "webp", "tiff", "clip", "cmc", "ora", "svg", "gltf", "glb", "vrm",
    "obj", "fbx", "usd", "usdz", "dae", "stl", "hdr", "exr", "unknown",
];

pub(super) fn dispatch(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (m, ["projects", _, "compatibility-reports"]) if is_read_method(m) => {
            list_reports(pool, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["projects", _, "compatibility-reports"]) => {
            create_report(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["compatibility-reports", _, "approve"]) => {
            approve_report(pool, ctx, sub_o[1]).map(Some)
        }
        (m, ["reviews", _, "policy"]) if is_read_method(m) => {
            get_policy(pool, ctx, sub_o[1]).map(Some)
        }
        (m, ["reviews", _, "policy", "history"]) if is_read_method(m) => {
            get_policy_history(pool, req, ctx, sub_o[1]).map(Some)
        }
        (HttpMethod::Post, ["reviews", _, "policy", "commands"]) => {
            apply_policy_command(pool, req, ctx, sub_o[1]).map(Some)
        }
        _ => Ok(None),
    }
}

fn policy_err(status: u16, code: &str) -> ApiError {
    with_no_store_err(err_code(
        status,
        &format!("studio_review_policy_{code}"),
        "현재 검수본, 정책 버전, 필수 검토와 접근 권한을 다시 확인해 주세요.",
    ))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CompatSourceBlobDto<'a> {
    id: String,
    sha256: &'a str,
    size: i64,
    media_type: &'a str,
    role: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CompatSourceDto<'a> {
    source_file_name: &'a str,
    source_format: &'a str,
    source_hash: &'a str,
    source_size: i64,
    source_blob: CompatSourceBlobDto<'a>,
    immutable: bool,
    imported_at: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CompatReportDto<'a> {
    id: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    artifact_id: Option<&'a str>,
    source: CompatSourceDto<'a>,
    grade: &'a str,
    summary: &'a Value,
    items: &'a Value,
    requires_approval: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    approved_by: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    approved_at: Option<&'a str>,
    created_at: &'a str,
}

fn compat_record_dto<'a>(
    r: &'a StudioCompatibilityReportRecord,
    source_media_type: &'a str,
) -> CompatReportDto<'a> {
    let id_prefix = &r.source_hash[..32.min(r.source_hash.len())];
    let (approved_by, approved_at) = match (&r.approved_by, &r.approved_at) {
        (Some(by), Some(at)) => (Some(by.as_str()), Some(at.as_str())),
        _ => (None, None),
    };
    CompatReportDto {
        id: &r.id,
        artifact_id: r.artifact_id.as_deref(),
        source: CompatSourceDto {
            source_file_name: &r.source_file_name,
            source_format: &r.source_format,
            source_hash: &r.source_hash,
            source_size: r.source_size,
            source_blob: CompatSourceBlobDto {
                id: format!("source-{id_prefix}"),
                sha256: &r.source_hash,
                size: r.source_size,
                media_type: source_media_type,
                role: "source",
            },
            immutable: true,
            imported_at: &r.created_at,
        },
        grade: &r.grade,
        summary: &r.summary,
        items: &r.items,
        requires_approval: r.requires_approval,
        approved_by,
        approved_at,
        created_at: &r.created_at,
    }
}

fn list_reports(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let pid = require_entity_id(raw_pid, "projectId").map_err(with_no_store_err)?;
    let items = pg_reviews::list_compatibility_reports(pool, &actor.id, pid).map_err(map_pg_err)?;
    let out: Vec<CompatReportDto<'_>> = items
        .iter()
        .map(|it| compat_record_dto(&it.record, &it.source_media_type))
        .collect();
    Ok(no_store_json(200, &out))
}

fn create_report(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let pid = require_entity_id(raw_pid, "projectId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let id = match body.get("id") {
        None => super::new_id("compat"),
        Some(v) => require_entity_id(v.as_str().unwrap_or(""), "id")
            .map_err(with_no_store_err)?
            .to_string(),
    };
    let artifact_id = match body.get("artifactId") {
        None | Some(Value::Null) => None,
        Some(v) => Some(
            require_entity_id(v.as_str().unwrap_or(""), "artifactId")
                .map_err(with_no_store_err)?
                .to_string(),
        ),
    };
    let src = body
        .get("source")
        .and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("source 객체가 필요해요.")))?;
    let file_name = src
        .get("fileName")
        .or_else(|| src.get("sourceFileName"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 1_024)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("source.fileName이 필요해요.")))?
        .to_string();
    let format = src
        .get("format")
        .or_else(|| src.get("sourceFormat"))
        .and_then(Value::as_str)
        .filter(|s| VALID_FORMATS.contains(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("source.format 오류")))?
        .to_string();
    let hash = src
        .get("hash")
        .or_else(|| src.get("sourceHash"))
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request("source.hash는 64자리 SHA-256이어야 해요."))
        })?;
    let size_u64 = src
        .get("size")
        .or_else(|| src.get("sourceSize"))
        .and_then(Value::as_u64)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("source.size 오류")))?;
    let source_size = i64::try_from(size_u64)
        .map_err(|_| with_no_store_err(ApiError::bad_request("source.size 범위를 초과했어요.")))?;
    let items = parse_report_items(body.get("items")).map_err(with_no_store_err)?;
    let (summary, grade) = summarize_and_grade(&items);
    let requires_approval = grade != "A";
    let summary_val = serde_json::to_value(&summary).unwrap_or_else(|_| crate::http_types::json_empty_object());
    let items_val = serde_json::to_value(&items).unwrap_or_else(|_| json!([]));

    let created_id = pg_reviews::create_compatibility_report(
        pool,
        &actor.id,
        CreateCompatReportInput {
            id,
            project_id: pid.to_string(),
            artifact_id,
            source_format: format,
            source_file_name: file_name,
            source_hash: hash,
            source_size,
            grade,
            summary: summary_val,
            items: items_val,
            requires_approval,
        },
    )
    .map_err(map_pg_err)?;
    let record = pg_reviews::get_compatibility_report(pool, &actor.id, &created_id).map_err(map_pg_err)?;
    Ok(no_store_json(201, &compat_record_dto(&record, "application/octet-stream")))
}

fn approve_report(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_rid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let rid = require_entity_id(raw_rid, "reportId").map_err(with_no_store_err)?;
    let approved_at =
        pg_reviews::approve_compatibility_report(pool, &actor.id, rid).map_err(map_pg_err)?;
    Ok(no_store_json(
        200,
        &json!({ "id": rid, "approvedBy": actor.id, "approvedAt": approved_at }),
    ))
}

/// `0083` 리뷰 정책 쿼럼 평가기 (`parallel`/`sequential`, `accessCurrent`, 순차 `stateVersion` 순서).
pub(super) fn evaluate_pg_policy_json(rec: &StudioReviewPolicyRecord) -> Option<Value> {
    let def_obj = rec.definition.as_object()?;
    let mode = def_obj.get("mode").and_then(Value::as_str)?;
    if mode != "parallel" && mode != "sequential" {
        return None;
    }
    let groups = def_obj.get("groups").and_then(Value::as_array)?;
    let mut latest: BTreeMap<(&str, &str), &StudioReviewPolicyVote> = BTreeMap::new();
    for vote in &rec.votes {
        let Some(gid) = vote.payload.get("groupId").and_then(Value::as_str) else {
            continue;
        };
        let key = (gid, vote.actor_id.as_str());
        if latest
            .get(&key)
            .is_none_or(|prev| prev.state_version < vote.state_version)
        {
            latest.insert(key, vote);
        }
    }

    let votes_out: Vec<Value> = latest
        .values()
        .map(|v| {
            let gid = v.payload.get("groupId").and_then(Value::as_str).unwrap_or("");
            let dec = v
                .payload
                .get("decision")
                .and_then(Value::as_str)
                .unwrap_or("approve");
            let note = v.payload.get("note").and_then(Value::as_str).unwrap_or("");
            json!({
                "groupId": gid,
                "actorId": v.actor_id,
                "decision": dec,
                "note": note,
                "stateVersion": v.state_version,
                "decidedAt": v.created_at,
                "accessCurrent": v.access_current,
            })
        })
        .collect();

    let mut dep_ok = true;
    let mut dep_ver = 0_i32;
    let mut all_sat = !groups.is_empty();
    let mut groups_out = Vec::with_capacity(groups.len());

    for group in groups {
        let g_obj = group.as_object()?;
        let gid = g_obj.get("id").and_then(Value::as_str).unwrap_or("");
        let req_approvals = g_obj
            .get("requiredApprovals")
            .and_then(Value::as_i64)
            .unwrap_or(1)
            .max(1) as usize;
        let reviewer_ids: Vec<&str> = g_obj
            .get("reviewerIds")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();

        let cands: Vec<&StudioReviewPolicyVote> = latest
            .values()
            .copied()
            .filter(|v| {
                v.payload.get("groupId").and_then(Value::as_str) == Some(gid)
                    && reviewer_ids.contains(&v.actor_id.as_str())
            })
            .collect();

        let ready = mode == "parallel" || dep_ok;
        let mut approves = 0_usize;
        let mut change_req = Vec::new();
        let mut stale = Vec::new();
        for v in &cands {
            if v.access_current && (mode == "parallel" || v.state_version > dep_ver) {
                if v.payload.get("decision").and_then(Value::as_str) == Some("approve") {
                    approves += 1;
                } else {
                    change_req.push(v.actor_id.clone());
                }
            } else {
                stale.push(v.actor_id.clone());
            }
        }
        let sat = ready && approves >= req_approvals && change_req.is_empty();
        dep_ok &= sat;
        all_sat &= sat;
        for v in &cands {
            dep_ver = dep_ver.max(v.state_version);
        }
        let active_eligible: Vec<&str> = cands
            .iter()
            .filter(|v| v.access_current)
            .map(|v| v.actor_id.as_str())
            .collect();
        groups_out.push(json!({
            "id": gid,
            "ready": ready,
            "satisfied": sat,
            "approvalCount": approves,
            "requiredApprovals": req_approvals,
            "eligibleIds": active_eligible,
            "changeRequestedBy": change_req,
            "staleVoterIds": stale,
        }));
    }

    Some(json!({
        "pin": {
            "reviewId": rec.review_id,
            "artifactId": rec.artifact_id,
            "revisionId": rec.revision_id,
            "rootGraphHash": rec.root_graph_hash,
        },
        "policyVersion": rec.policy_version,
        "stateVersion": rec.state_version,
        "definition": rec.definition,
        "configuredBy": rec.configured_by,
        "configuredAt": rec.configured_at,
        "votes": votes_out,
        "groups": groups_out,
        "satisfied": all_sat,
    }))
}

fn get_policy(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_rid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId").map_err(with_no_store_err)?;
    let policy = pg_reviews::get_review_policy(pool, &actor.id, rid).map_err(map_pg_err)?;
    let evaluated = policy.as_ref().and_then(evaluate_pg_policy_json);
    Ok(no_store_json(
        200,
        &json!({
            "policy": evaluated,
            "actorId": actor.id,
        }),
    ))
}

fn get_policy_history(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_rid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId").map_err(with_no_store_err)?;
    let before = match req.query_first("beforeStateVersion") {
        None => None,
        Some(raw) => Some(
            raw.parse::<i32>()
                .ok()
                .filter(|&v| v >= 1)
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("beforeStateVersion 오류")))?,
        ),
    };
    let page =
        pg_reviews::list_review_policy_history(pool, &actor.id, rid, before).map_err(map_pg_err)?;
    Ok(no_store_json(
        200,
        &json!({
            "actorId": actor.id,
            "entries": page.entries,
            "nextBeforeStateVersion": page.next_before_state_version,
        }),
    ))
}

fn validate_definition_json(raw: Option<&Value>) -> Result<Value, ApiError> {
    let o = raw
        .and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("definition 객체가 필요해요.")))?;
    let mode = o
        .get("mode")
        .and_then(Value::as_str)
        .filter(|m| matches!(*m, "parallel" | "sequential"))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("definition.mode 오류")))?;
    let arr = o
        .get("groups")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty() && a.len() <= 8)
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request("definition.groups는 1~8개여야 해요."))
        })?;
    let mut seen_groups = BTreeSet::new();
    let mut groups_clean = Vec::with_capacity(arr.len());
    for g in arr {
        let go = g
            .as_object()
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("group 객체 오류")))?;
        let gid = require_entity_id(go.get("id").and_then(Value::as_str).unwrap_or(""), "group.id")
            .map_err(with_no_store_err)?;
        if !seen_groups.insert(gid.to_string()) {
            return Err(with_no_store_err(ApiError::bad_request("중복된 검수 그룹 ID예요.")));
        }
        let label = go
            .get("label")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 100)
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("group.label 오류")))?;
        let r_arr = go
            .get("reviewerIds")
            .and_then(Value::as_array)
            .filter(|a| !a.is_empty() && a.len() <= 64)
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("group.reviewerIds 오류")))?;
        let mut seen_r = BTreeSet::new();
        let mut rids = Vec::with_capacity(r_arr.len());
        for rv in r_arr {
            let rid = require_entity_id(rv.as_str().unwrap_or(""), "reviewerId")
                .map_err(with_no_store_err)?;
            if !seen_r.insert(rid.to_string()) {
                return Err(with_no_store_err(ApiError::bad_request("중복된 검토자 ID예요.")));
            }
            rids.push(rid.to_string());
        }
        let req_app = go
            .get("requiredApprovals")
            .and_then(Value::as_u64)
            .filter(|&n| n >= 1 && (n as usize) <= rids.len())
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("requiredApprovals 오류")))?;
        groups_clean.push(json!({
            "id": gid,
            "label": label,
            "reviewerIds": rids,
            "requiredApprovals": req_app,
        }));
    }
    Ok(json!({ "mode": mode, "groups": groups_clean }))
}

fn validate_pin_json(raw: Option<&Value>) -> Result<(String, String, String, String), ApiError> {
    let o = raw
        .and_then(Value::as_object)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("pin 객체가 필요해요.")))?;
    let hash = o
        .get("rootGraphHash")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("pin.rootGraphHash 오류")))?;
    Ok((
        require_entity_id(
            o.get("reviewId").and_then(Value::as_str).unwrap_or(""),
            "pin.reviewId",
        )
        .map_err(with_no_store_err)?
        .to_string(),
        require_entity_id(
            o.get("artifactId").and_then(Value::as_str).unwrap_or(""),
            "pin.artifactId",
        )
        .map_err(with_no_store_err)?
        .to_string(),
        require_entity_id(
            o.get("revisionId").and_then(Value::as_str).unwrap_or(""),
            "pin.revisionId",
        )
        .map_err(with_no_store_err)?
        .to_string(),
        hash,
    ))
}

fn apply_policy_command(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_rid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let event_id = require_entity_id(body.get("id").and_then(Value::as_str).unwrap_or(""), "id")
        .map_err(with_no_store_err)?
        .to_string();
    let (pin_rid, pin_aid, pin_rev, pin_hash) = validate_pin_json(body.get("pin"))?;
    if pin_rid != rid {
        return Err(policy_err(409, "conflict"));
    }
    let exp_pv = body
        .get("expectedPolicyVersion")
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
        .filter(|&v| v >= 0)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("expectedPolicyVersion 오류")))?;
    let exp_sv = body
        .get("expectedStateVersion")
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
        .filter(|&v| v >= 0)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("expectedStateVersion 오류")))?;
    let kind = match body.get("type").and_then(Value::as_str) {
        Some("configure") => "configure",
        Some("vote") => "vote",
        _ => {
            return Err(with_no_store_err(ApiError::bad_request(
                "type은 configure 또는 vote여야 해요.",
            )));
        }
    };
    let (definition, vote_info) = if kind == "configure" {
        let _reason = body
            .get("reason")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 2_000)
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("reason은 1~2000자여야 해요.")))?;
        (Some(validate_definition_json(body.get("definition"))?), None)
    } else {
        let gid = require_entity_id(
            body.get("groupId").and_then(Value::as_str).unwrap_or(""),
            "groupId",
        )
        .map_err(with_no_store_err)?
        .to_string();
        let dec = body
            .get("decision")
            .and_then(Value::as_str)
            .filter(|d| matches!(*d, "approve" | "request-changes"))
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("decision 오류")))?
            .to_string();
        let note = body
            .get("note")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| s.chars().count() <= 2_000)
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("note 오류")))?;
        if dec == "request-changes" && note.is_empty() {
            return Err(with_no_store_err(ApiError::bad_request(
                "변경 요청 시 note가 필요해요.",
            )));
        }
        (None, Some((gid, dec)))
    };

    // DB 트리거와 병행해 vote 사전 쿼럼·그룹 소속·pin 정합성 검증.
    if let Some((ref gid, ref dec)) = vote_info {
        let current = pg_reviews::get_review_policy(pool, &actor.id, rid)
            .map_err(map_pg_err)?
            .ok_or_else(|| policy_err(409, "conflict"))?;
        if current.artifact_id != pin_aid
            || current.revision_id != pin_rev
            || current.root_graph_hash != pin_hash
        {
            return Err(policy_err(409, "conflict"));
        }
        let in_group = current
            .definition
            .get("groups")
            .and_then(Value::as_array)
            .and_then(|groups| {
                groups
                    .iter()
                    .find(|g| g.get("id").and_then(Value::as_str) == Some(gid.as_str()))
            })
            .and_then(|g| g.get("reviewerIds").and_then(Value::as_array))
            .is_some_and(|rids| rids.iter().any(|v| v.as_str() == Some(actor.id.as_str())));
        if !in_group {
            return Err(policy_err(403, "forbidden"));
        }
        let evaluated = evaluate_pg_policy_json(&current).ok_or_else(|| policy_err(409, "conflict"))?;
        let ready = evaluated
            .get("groups")
            .and_then(Value::as_array)
            .and_then(|arr| arr.iter().find(|g| g.get("id").and_then(Value::as_str) == Some(gid.as_str())))
            .and_then(|g| g.get("ready"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if dec == "approve" && !ready {
            return Err(policy_err(409, "unsatisfied"));
        }
    }

    let payload = Value::Object(body);
    let command_hash = canonical_sha256(&payload);
    let replayed = pg_reviews::apply_review_policy_command(
        pool,
        &actor.id,
        ReviewPolicyCommandInput {
            event_id,
            review_id: rid.to_string(),
            kind: kind.to_string(),
            expected_policy_version: exp_pv,
            expected_state_version: exp_sv,
            command_hash,
            definition,
            payload,
        },
    )
    .map_err(map_pg_err)?;

    let updated = pg_reviews::get_review_policy(pool, &actor.id, rid).map_err(map_pg_err)?;
    let evaluated = updated.as_ref().and_then(evaluate_pg_policy_json);
    Ok(no_store_json(
        200,
        &json!({
            "policy": evaluated,
            "actorId": actor.id,
            "replayed": replayed,
        }),
    ))
}
