#![forbid(unsafe_code)]
//! `0053` 외부 검수 링크 조회·응답(`GET/POST /api/production/public-reviews/*`).
//!
//! - 조회(`get_external_review`)는 비잠금 `with_query_client` 경로를 사용한다.
//! - 투영(`external_review_projection`)은 `tokenDigest`를 절대 노출하지 않는다.
//! - 응답 제출(`submit_external_review`)은 `with_rw_tx` 안에서 낙관적 리비전과 감사 이벤트(`actorUserId = NULL`)를 기록한다.

use serde_json::{json, Value};

use crate::crypto::{
    constant_time_eq, format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, sha256_hex,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::production_collaboration::ledger::stable_production_fingerprint;
use crate::routes::production_collaboration::project_aggregate::{
    commit_production_aggregate, find_by_id, get_arr, i64_f, opt_str, set_arr, str_f, str_vec,
    upsert_by_id,
};

use super::super::sql;
use super::super::{
    conflict_err, decode_err, map_api_error_to_pg_rw, map_prod_pg_error, require_identity,
    require_receipt_uuid, set_lock_timeout_tx, INVALID_INPUT_MSG,
};
use super::{
    assert_aggregate_row, get_public_project, insert_event_tx, parse_project_row,
    ProductionMutationResponse, INCONSISTENT_AGGREGATE_MSG, PROJECT_NOT_FOUND_MSG,
    REVISION_CONFLICT_MSG,
};

pub const MAX_EXTERNAL_REVIEW_RESPONSES: usize = 1_000;
pub const EXTERNAL_REVIEW_WINDOW_MS: i64 = 10 * 60 * 1_000;
pub const MAX_EXTERNAL_REVIEW_PER_WINDOW: usize = 60;

pub const INVALID_REVIEW_LINK_MSG: &str = "유효한 외부 검수 링크를 찾을 수 없어요.";
pub const REVIEW_COMMENT_FORBIDDEN_MSG: &str = "이 링크에는 댓글 권한이 없어요.";
pub const REVIEW_APPROVE_FORBIDDEN_MSG: &str = "이 링크에는 승인 결정 권한이 없어요.";
pub const REVIEW_NOTE_REQUIRED_MSG: &str = "댓글 또는 수정 요청에는 내용을 입력해야 해요.";
pub const REVIEW_RESPONSE_CONFLICT_MSG: &str =
    "같은 외부 검수 응답 식별자가 다른 내용에 이미 사용됐어요.";
pub const REVIEW_RESPONSE_LIMIT_MSG: &str = "외부 검수 응답 한도에 도달했어요.";
pub const REVIEW_RATE_LIMIT_MSG: &str = "짧은 시간에 너무 많은 검수 응답이 제출됐어요.";

#[derive(Debug, Clone)]
pub struct PublicReviewSubmitInput {
    pub project_id: String,
    pub review_id: String,
    pub response_id: String,
    pub token: String,
    pub reviewer_name: String,
    pub decision: String,
    pub note: String,
}

pub fn is_valid_external_review_token(token: &str) -> bool {
    (32..=512).contains(&token.len())
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

pub fn extract_external_review_token(
    authorization_headers: &[&str],
    query_token: Option<&str>,
) -> Result<String, PgRwError> {
    let not_found = || PgRwError::NotFound(INVALID_REVIEW_LINK_MSG.to_string());
    if !authorization_headers.is_empty() {
        if authorization_headers.len() != 1 {
            return Err(not_found());
        }
        let raw = authorization_headers[0];
        let b = raw.as_bytes();
        if b.len() <= 6
            || !raw[..6].eq_ignore_ascii_case("bearer")
            || !matches!(b[6], b' ' | b'\t')
        {
            return Err(not_found());
        }
        let mut idx = 7;
        while idx < b.len() && matches!(b[idx], b' ' | b'\t') {
            idx += 1;
        }
        let token = raw[idx..].trim();
        return if is_valid_external_review_token(token) {
            Ok(token.to_string())
        } else {
            Err(not_found())
        };
    }
    let token = query_token.map(str::trim).unwrap_or("");
    if is_valid_external_review_token(token) {
        Ok(token.to_string())
    } else {
        Err(not_found())
    }
}

pub fn require_external_review_access<'a>(
    aggregate: &'a Value,
    review_id: &str,
    token: &str,
    now_i64: i64,
) -> Result<&'a Value, PgRwError> {
    let not_found = || PgRwError::NotFound(INVALID_REVIEW_LINK_MSG.to_string());
    if !is_valid_external_review_token(token) {
        return Err(not_found());
    }
    let list = aggregate
        .get("externalReviewAccesses")
        .and_then(Value::as_array)
        .ok_or_else(not_found)?;
    let link = find_by_id(list, review_id).ok_or_else(not_found)?;
    if str_f(link, "status") != "active" || !str_vec(link, "permissions").iter().any(|p| p == "view")
    {
        return Err(not_found());
    }
    if !parse_iso8601_ms(str_f(link, "expiresAt")).is_some_and(|exp| exp > now_i64) {
        return Err(not_found());
    }
    let digest = str_f(link, "tokenDigest");
    let raw_hex = sha256_hex(token.as_bytes());
    let prefixed = format!("sha256:{raw_hex}");
    let matched = if digest.starts_with("sha256:") {
        constant_time_eq(prefixed.as_bytes(), digest.as_bytes())
    } else {
        constant_time_eq(raw_hex.as_bytes(), digest.as_bytes())
    };
    if matched {
        Ok(link)
    } else {
        Err(not_found())
    }
}

/// 외부 검수 링크 투영에서는 `tokenDigest`를 절대 노출하지 않는다.
pub fn external_review_projection(aggregate: &Value, link: &Value) -> Value {
    let can_dl = str_vec(link, "permissions").iter().any(|p| p == "download");
    let (subs, dels) = (
        get_arr(aggregate, "submissions"),
        get_arr(aggregate, "deliverables"),
    );
    let projected: Vec<Value> = str_vec(link, "submissionIds")
        .into_iter()
        .filter_map(|sid| {
            let sub = find_by_id(&subs, &sid)?;
            let del = find_by_id(&dels, str_f(sub, "deliverableId")).map(|d| {
                json!({
                    "id": d["id"],
                    "type": d["type"],
                    "expectedFormat": d["expectedFormat"],
                    "completionCriteria": d["completionCriteria"],
                })
            });
            let evs = sub
                .get("evidenceRefs")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            Some(json!({
                "id": sub["id"],
                "status": sub["status"],
                "submittedAt": sub["submittedAt"],
                "revisionRef": sub["revisionRef"],
                "evidenceRefs": if can_dl { Value::Array(evs.clone()) } else { json!([]) },
                "protectedEvidenceCount": if can_dl { 0 } else { evs.len() },
                "deliverable": del,
            }))
        })
        .collect();
    json!({
        "projectId": aggregate["projectId"],
        "projectTitle": aggregate["title"],
        "review": {
            "id": link["id"],
            "label": link["label"],
            "watermark": link["watermark"],
            "permissions": link["permissions"],
            "expiresAt": link["expiresAt"],
            "responses": link["responses"],
        },
        "submissions": projected,
    })
}

pub fn apply_external_review_response(
    current: &Value,
    input: &PublicReviewSubmitInput,
    now_ms: u64,
) -> Result<(ProductionMutationResponse, Value), PgRwError> {
    let note = input.note.trim();
    if input.decision != "approve" && note.is_empty() {
        return Err(PgRwError::BadRequest(REVIEW_NOTE_REQUIRED_MSG.to_string()));
    }
    if !matches!(input.decision.as_str(), "comment" | "approve" | "request-changes") {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let reviewer_name = input.reviewer_name.trim();
    if reviewer_name.is_empty()
        || reviewer_name.chars().count() > 120
        || note.chars().count() > 4_000
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let now_i64 = i64::try_from(now_ms).unwrap_or(i64::MAX);
    let access =
        require_external_review_access(current, &input.review_id, &input.token, now_i64)?.clone();
    let perms = str_vec(&access, "permissions");
    let has = |perm: &str| perms.iter().any(|p| p == perm);
    if input.decision == "comment" && !has("comment") {
        return Err(PgRwError::Forbidden(REVIEW_COMMENT_FORBIDDEN_MSG.to_string()));
    }
    if input.decision != "comment" && !has("approve") {
        return Err(PgRwError::Forbidden(REVIEW_APPROVE_FORBIDDEN_MSG.to_string()));
    }
    let responses = access
        .get("responses")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if let Some(existing) = find_by_id(&responses, &input.response_id) {
        if str_f(existing, "reviewerName") != reviewer_name
            || str_f(existing, "decision") != input.decision
            || str_f(existing, "note") != note
        {
            return Err(conflict_err(None, REVIEW_RESPONSE_CONFLICT_MSG, None));
        }
        let derived = external_review_projection(current, &access);
        return Ok((
            ProductionMutationResponse {
                aggregate: current.clone(),
                derived: Some(derived.clone()),
            },
            derived,
        ));
    }
    if responses.len() >= MAX_EXTERNAL_REVIEW_RESPONSES {
        return Err(PgRwError::RateLimited(REVIEW_RESPONSE_LIMIT_MSG.to_string()));
    }
    let recent_count = responses
        .iter()
        .filter(|entry| {
            parse_iso8601_ms(str_f(entry, "createdAt"))
                .is_some_and(|ts| ts >= now_i64.saturating_sub(EXTERNAL_REVIEW_WINDOW_MS))
        })
        .count();
    if recent_count >= MAX_EXTERNAL_REVIEW_PER_WINDOW {
        return Err(PgRwError::RateLimited(REVIEW_RATE_LIMIT_MSG.to_string()));
    }
    let at = format_iso8601_utc(now_ms);
    let mut next_responses = responses;
    next_responses.push(json!({
        "id": input.response_id,
        "reviewerName": reviewer_name,
        "decision": input.decision,
        "note": note,
        "createdAt": at,
    }));
    let mut updated_access = access;
    if let Some(obj) = updated_access.as_object_mut() {
        obj.insert("lastAccessedAt".to_string(), json!(at));
        obj.insert("responses".to_string(), Value::Array(next_responses));
    }
    let mut mutated = current.clone();
    set_arr(
        &mut mutated,
        "externalReviewAccesses",
        upsert_by_id(
            &get_arr(current, "externalReviewAccesses"),
            updated_access.clone(),
        ),
    );
    let cur_rev = i64_f(current, "revision").unwrap_or(0);
    let before_digest = stable_production_fingerprint(current);
    let after_digest = stable_production_fingerprint(&mutated);
    let aggregate = commit_production_aggregate(
        current,
        cur_rev,
        None,
        "external-review-response",
        "external-review-access",
        &input.review_id,
        Some(&before_digest),
        Some(&after_digest),
        &at,
        &random_uuid_v4(),
        mutated,
    )
    .map_err(map_api_error_to_pg_rw)?;
    let derived = external_review_projection(&aggregate, &updated_access);
    Ok((
        ProductionMutationResponse {
            aggregate,
            derived: Some(derived.clone()),
        },
        derived,
    ))
}

pub fn get_external_review(
    pool: &PgRwPool,
    project_id: &str,
    review_id: &str,
    token: &str,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let rid = require_identity(review_id, INVALID_INPUT_MSG)?;
    let agg = get_public_project(pool, project_id)?;
    let now_i64 = i64::try_from(now_ms).unwrap_or(i64::MAX);
    let access = require_external_review_access(&agg, &rid, token, now_i64)?;
    Ok(external_review_projection(&agg, access))
}

pub fn submit_external_review(
    pool: &PgRwPool,
    input: PublicReviewSubmitInput,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let project_id = require_identity(&input.project_id, INVALID_INPUT_MSG)?;
    let _review_id = require_identity(&input.review_id, INVALID_INPUT_MSG)?;
    let _response_id = require_receipt_uuid(&input.response_id, INVALID_INPUT_MSG)?;
    if !is_valid_external_review_token(&input.token) {
        return Err(PgRwError::NotFound(INVALID_REVIEW_LINK_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            let row = tx
                .query_opt(sql::SELECT_PROJECT_FOR_UPDATE_SQL, &[&project_id])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.to_string()))?;
            let proj = parse_project_row(&row)?;
            assert_aggregate_row(&proj)?;
            let (response, derived) =
                apply_external_review_response(&proj.aggregate, &input, now_ms)?;
            let next_rev = i32::try_from(i64_f(&response.aggregate, "revision").unwrap_or(0))
                .ok()
                .ok_or_else(|| PgRwError::Unavailable(INCONSISTENT_AGGREGATE_MSG.to_string()))?;
            if next_rev == proj.revision {
                return Ok(derived);
            }
            if next_rev != proj.revision.saturating_add(1) {
                return Err(PgRwError::Unavailable(INCONSISTENT_AGGREGATE_MSG.to_string()));
            }
            let event = response
                .aggregate
                .get("auditEvents")
                .and_then(Value::as_array)
                .and_then(|arr| arr.last())
                .filter(|ev| i64_f(ev, "aggregateRevision") == Some(i64::from(next_rev)))
                .ok_or_else(|| PgRwError::Unavailable(INCONSISTENT_AGGREGATE_MSG.to_string()))?;
            let title = str_f(&response.aggregate, "title").to_string();
            let org_id = opt_str(&response.aggregate, "organizationId")
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned);
            let collaboration_model = str_f(&response.aggregate, "collaborationModel").to_string();
            let model_version =
                i32::try_from(i64_f(&response.aggregate, "modelVersion").unwrap_or(2)).unwrap_or(2);
            let updated_at = str_f(&response.aggregate, "updatedAt").to_string();
            let updated = tx
                .query_opt(
                    sql::UPDATE_PROJECT_OPTIMISTIC_SQL,
                    &[
                        &proj.id,
                        &proj.revision,
                        &title,
                        &org_id,
                        &collaboration_model,
                        &model_version,
                        &next_rev,
                        &response.aggregate,
                        &updated_at,
                    ],
                )
                .await
                .map_err(map_prod_pg_error)?;
            let updated_rev: Option<i32> = match updated {
                Some(r) => Some(r.try_get(0).map_err(decode_err)?),
                None => None,
            };
            if updated_rev != Some(next_rev) {
                return Err(conflict_err(
                    Some("production_revision_conflict"),
                    REVISION_CONFLICT_MSG,
                    Some(json!({ "currentRevision": proj.revision })),
                ));
            }
            insert_event_tx(tx, event, None).await?;
            Ok(derived)
        })
    })
}
