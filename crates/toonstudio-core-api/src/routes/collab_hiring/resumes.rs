#![forbid(unsafe_code)]
//! 창작자 채용 이력서·버전·지원 제출·스냅샷 조회(`/api/collaborations/hiring/{resumes,posts/*/submit,snapshots}`) 7개 엔드포인트.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::collab_validation::{check_write_gate, too_many};
use super::hiring_validation::{
    parse_single_query, validate_resume_content, SUBMISSION_CONSENT_REVISION,
};
use super::lifecycle::{redact_deleted_resume_snapshots, sync_interview_application};
use super::model::{
    bad_input, canonical_digest, check_hiring_uuid, check_revision, check_strict_keys,
    check_trimmed_text, parse_json_obj, parse_positive_query_u32, require_active_account,
    require_active_user, HiringReceipt, HiringWorkspace, ResumeRecord, ResumeVersionRecord,
};
use super::records::{
    CollabApplicationRecord, CollabPostRecord, HiringApplicationSnapshotRecord,
};

pub fn require_hiring_post<'a>(
    ws: &'a HiringWorkspace,
    post_id: &str,
) -> Result<&'a CollabPostRecord, ApiError> {
    ws.collab_posts
        .get(post_id)
        .filter(|p| p.deleted_at_ms.is_none())
        .ok_or_else(|| ApiError::not_found("공고를 찾을 수 없어요."))
}

pub fn require_hiring_owner(post: &CollabPostRecord, actor: &str) -> Result<(), ApiError> {
    if post.user_id != actor {
        return Err(ApiError::forbidden("공고 작성자만 관리할 수 있어요."));
    }
    Ok(())
}

pub fn require_hiring_open(post: &CollabPostRecord, now_ms: u64) -> Result<(), ApiError> {
    if post.hidden {
        return Err(ApiError::not_found("공고를 찾을 수 없어요."));
    }
    if post.status != "open" || post.deadline_at_ms.is_some_and(|d| d <= now_ms) {
        return Err(ApiError::conflict("hiring_post_closed", "모집이 마감되었어요.", None));
    }
    Ok(())
}

pub fn require_current_open(
    post: &CollabPostRecord,
    due_at_ms: Option<u64>,
    now_ms: u64,
) -> Result<(), ApiError> {
    require_hiring_open(post, now_ms)?;
    if due_at_ms.is_some_and(|d| d <= now_ms) {
        return Err(ApiError::conflict(
            "hiring_task_elapsed",
            "작업 납기일이 지났어요. 모집 조건을 다시 확인해 주세요.",
            None,
        ));
    }
    Ok(())
}

fn version_json(v: &ResumeVersionRecord) -> Value {
    json!({
        "id": v.id, "resumeId": v.resume_id, "revision": v.revision,
        "content": v.content, "createdAt": format_iso8601_utc(v.created_at_ms),
    })
}

pub fn handle_resumes(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [s]) if s.eq_ignore_ascii_case("resumes") => {
            Ok(Some((list_resumes(state, ledger, ctx)?, true)))
        }
        (Post, [s]) if s.eq_ignore_ascii_case("resumes") => {
            Ok(Some((save_resume(state, ledger, req, ctx, None)?, true)))
        }
        (Get | Head, [s, id, v])
            if s.eq_ignore_ascii_case("resumes") && v.eq_ignore_ascii_case("versions") =>
        {
            Ok(Some((list_resume_versions(state, ledger, ctx, id)?, true)))
        }
        (Patch, [s, id]) if s.eq_ignore_ascii_case("resumes") => {
            Ok(Some((save_resume(state, ledger, req, ctx, Some(id))?, true)))
        }
        (Delete, [s, id]) if s.eq_ignore_ascii_case("resumes") => {
            Ok(Some((delete_resume(state, ledger, req, ctx, id)?, true)))
        }
        (Post, [p, post_id, sub])
            if p.eq_ignore_ascii_case("posts") && sub.eq_ignore_ascii_case("submit") =>
        {
            Ok(Some((submit_resume(state, ledger, req, ctx, post_id)?, true)))
        }
        (Get | Head, [p, post_id, a, app_id, snap])
            if p.eq_ignore_ascii_case("posts")
                && a.eq_ignore_ascii_case("applications")
                && snap.eq_ignore_ascii_case("snapshots") =>
        {
            Ok(Some((list_snapshots(state, ledger, ctx, post_id, app_id)?, true)))
        }
        _ => Ok(None),
    }
}

fn list_resumes(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let out = run_ledger(state, ledger, true, |ws| {
        let mut rows: Vec<&ResumeRecord> = ws.resumes.values().filter(|r| r.user_id == actor).collect();
        rows.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms).then_with(|| a.id.cmp(&b.id)));
        rows.truncate(30);
        let mut items = Vec::with_capacity(rows.len());
        for r in rows {
            if let Some(ver) = ws.resume_versions.iter().find(|v| v.resume_id == r.id && v.revision == r.revision) {
                items.push(json!({
                    "id": r.id, "title": r.title, "revision": r.revision,
                    "currentVersion": version_json(ver),
                    "updatedAt": format_iso8601_utc(r.updated_at_ms),
                    "submissionBlocked": r.source_invalidated_at_ms.is_some(),
                }));
            }
        }
        Ok(Value::Array(items))
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn list_resume_versions(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let id = check_hiring_uuid(raw_id)?;
    let out = run_ledger(state, ledger, true, |ws| {
        if !ws.resumes.get(&id).is_some_and(|r| r.user_id == actor) {
            return Err(ApiError::not_found("내 이력서를 찾을 수 없어요."));
        }
        let mut vers: Vec<&ResumeVersionRecord> =
            ws.resume_versions.iter().filter(|v| v.resume_id == id).collect();
        vers.sort_by_key(|v| std::cmp::Reverse(v.revision));
        vers.truncate(100);
        Ok(Value::Array(vers.into_iter().map(version_json).collect()))
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn save_resume(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: Option<&str>,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "resume", 30, now)?;
    let existing_id = raw_id.map(check_hiring_uuid).transpose()?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["title", "content", "expectedRevision"])?;
    let title = check_trimmed_text(obj.get("title"), 1, 100)?;
    let content = validate_resume_content(obj.get("content"))?;
    let expected_revision = check_revision(obj.get("expectedRevision"), 0)?;
    let status = if existing_id.is_some() { 200 } else { 201 };
    let out = run_ledger(state, ledger, false, |ws| {
        let next_rev = expected_revision.saturating_add(1);
        let resume_id = match existing_id {
            Some(id) => {
                let cur_rev = ws
                    .resumes
                    .get(&id)
                    .filter(|r| r.user_id == actor)
                    .map(|r| r.revision)
                    .ok_or_else(|| ApiError::not_found("내 이력서를 찾을 수 없어요."))?;
                if cur_rev != expected_revision {
                    return Err(ApiError::conflict(
                        "resume_revision_conflict",
                        "이력서가 변경되었어요. 최신 버전을 불러와 주세요.",
                        None,
                    ));
                }
                if cur_rev >= 100 {
                    return Err(too_many("이력서별 최대 100개 버전을 보관할 수 있어요."));
                }
                if let Some(res) = ws.resumes.get_mut(&id) {
                    res.title = title;
                    res.revision = next_rev;
                    res.updated_at_ms = now;
                }
                id
            }
            None => {
                if expected_revision != 0 {
                    return Err(ApiError::conflict("resume_initial_revision", "새 이력서의 버전은 0이어야 해요.", None));
                }
                if ws.resumes.values().filter(|r| r.user_id == actor).count() >= 30 {
                    return Err(too_many("최대 30개 이력서를 보관할 수 있어요."));
                }
                let id = random_uuid_v4();
                ws.resumes.insert(
                    id.clone(),
                    ResumeRecord {
                        id: id.clone(), user_id: actor.clone(), title, revision: 1,
                        source_invalidated_at_ms: None, created_at_ms: now, updated_at_ms: now,
                    },
                );
                id
            }
        };
        let version_id = random_uuid_v4();
        ws.resume_versions.push(ResumeVersionRecord {
            id: version_id.clone(), resume_id: resume_id.clone(),
            revision: next_rev, content, created_at_ms: now,
        });
        Ok(json!({ "id": resume_id, "versionId": version_id, "revision": next_rev }))
    })?;
    Ok(HttpResponse::json(status, &out))
}

fn delete_resume(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "resume-delete", 40, now)?;
    let id = check_hiring_uuid(raw_id)?;
    let expected = parse_positive_query_u32(parse_single_query(req, "revision")?)?;
    let out = run_ledger(state, ledger, false, |ws| {
        let cur_rev = ws
            .resumes
            .get(&id)
            .filter(|r| r.user_id == actor)
            .map(|r| r.revision)
            .ok_or_else(|| ApiError::not_found("내 이력서를 찾을 수 없어요."))?;
        if cur_rev != expected {
            return Err(ApiError::conflict(
                "resume_revision_conflict",
                "이력서가 변경되었어요. 최신 버전을 불러와 주세요.",
                None,
            ));
        }
        redact_deleted_resume_snapshots(ws, &id, now);
        ws.resumes.remove(&id);
        ws.resume_versions.retain(|v| v.resume_id != id);
        ws.resume_career_sources.remove(&id);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn submit_resume(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "resume-submit", 15, now)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(
        &obj,
        &["resumeVersionId", "portfolioIndexes", "message", "contact", "consentRevision", "expectedPostVersion", "mutationId"],
    )?;
    let resume_version_id = check_hiring_uuid(obj.get("resumeVersionId").and_then(Value::as_str).unwrap_or(""))?;
    let idx_arr = obj.get("portfolioIndexes").and_then(Value::as_array).filter(|a| a.len() <= 12).ok_or_else(bad_input)?;
    let mut seen = HashSet::new();
    let mut portfolio_indexes: Vec<usize> = Vec::with_capacity(idx_arr.len());
    for item in idx_arr {
        let n = item.as_u64().filter(|&x| x <= 11).ok_or_else(bad_input)? as usize;
        if !seen.insert(n) {
            return Err(bad_input());
        }
        portfolio_indexes.push(n);
    }
    let message = check_trimmed_text(obj.get("message"), 20, 2500)?;
    let contact = check_trimmed_text(obj.get("contact"), 1, 250)?;
    let consent = obj.get("consentRevision").and_then(Value::as_str).filter(|&c| c == SUBMISSION_CONSENT_REVISION).ok_or_else(bad_input)?;
    let expected_post_version = check_revision(obj.get("expectedPostVersion"), 1)?;
    let mutation_id = check_hiring_uuid(obj.get("mutationId").and_then(Value::as_str).unwrap_or(""))?;

    let digest = canonical_digest(&json!({
        "resumeVersionId": resume_version_id, "portfolioIndexes": portfolio_indexes,
        "message": message, "contact": contact, "consentRevision": consent,
        "expectedPostVersion": expected_post_version, "mutationId": mutation_id,
    }));
    let action = format!("submit:{post_id}");
    let receipt_key = format!("{actor}:{action}:{mutation_id}");

    let out = run_ledger(state, ledger, false, |ws| {
        if let Some(prev) = ws.hiring_receipts.get(&receipt_key) {
            if prev.request_digest != digest {
                return Err(ApiError::conflict("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.", None));
            }
            return Ok(prev.result.clone());
        }
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_open(&post, now)?;
        if post.user_id == actor {
            return Err(ApiError::forbidden("내 공고에는 지원할 수 없어요."));
        }
        require_active_account(state, &post.user_id)?;
        if post.version != expected_post_version {
            return Err(ApiError::conflict("hiring_post_version_conflict", "공고 조건이 변경되었어요. 확인 후 다시 지원해 주세요.", None));
        }
        let ver = ws
            .resume_versions
            .iter()
            .find(|v| {
                v.id == resume_version_id
                    && ws.resumes.get(&v.resume_id).is_some_and(|r| r.user_id == actor && r.source_invalidated_at_ms.is_none())
            })
            .cloned()
            .ok_or_else(|| ApiError::not_found("내 이력서 버전을 찾을 수 없어요."))?;

        let portfolio_vec = ver.content.get("portfolio").and_then(Value::as_array).cloned().unwrap_or_default();
        if portfolio_indexes.iter().any(|&i| i >= portfolio_vec.len()) {
            return Err(ApiError::conflict("hiring_portfolio_index_invalid", "선택한 포트폴리오를 확인해 주세요.", None));
        }
        let existing_app = ws.collab_applications.values().find(|a| a.post_id == post_id && a.user_id == actor).map(|a| (a.id.clone(), a.status.clone()));
        if existing_app.as_ref().is_some_and(|(_, st)| st != "withdrawn") {
            return Err(ApiError::conflict("hiring_already_applied", "이미 지원했어요. 지원 현황을 확인해 주세요.", None));
        }
        if ws.collab_applications.values().filter(|a| a.post_id == post_id && a.status != "withdrawn").count() >= 200 {
            return Err(too_many("지원 정원 200명에 도달했어요."));
        }
        let history_count = ws
            .application_snapshots
            .values()
            .filter(|s| ws.collab_applications.get(&s.application_id).is_some_and(|a| a.post_id == post_id && a.user_id == actor))
            .count();
        if history_count >= 100 {
            return Err(too_many("공고별 이력서 제출 기록 한도에 도달했어요."));
        }
        require_current_open(&post, None, now)?;

        let application_id = if let Some((aid, _)) = existing_app {
            if let Some(app) = ws.collab_applications.get_mut(&aid) {
                app.message = message;
                app.contact = contact;
                app.portfolio_url.clear();
                app.status = "submitted".into();
                app.created_at_ms = now;
                app.updated_at_ms = now;
            }
            aid
        } else {
            let aid = random_uuid_v4();
            ws.collab_applications.insert(
                aid.clone(),
                CollabApplicationRecord {
                    id: aid.clone(), post_id: post_id.clone(), user_id: actor.clone(),
                    message, contact, portfolio_url: String::new(), status: "submitted".into(),
                    created_at_ms: now, updated_at_ms: now,
                },
            );
            aid
        };
        sync_interview_application(ws, &application_id);

        let selected_portfolio: Vec<Value> = portfolio_indexes.iter().map(|&i| portfolio_vec[i].clone()).collect();
        let mut payload = ver.content.clone();
        if let Some(map) = payload.as_object_mut() {
            map.insert("portfolio".into(), Value::Array(selected_portfolio));
        }
        let snapshot_id = random_uuid_v4();
        ws.application_snapshots.insert(
            snapshot_id.clone(),
            HiringApplicationSnapshotRecord {
                id: snapshot_id.clone(), application_id: application_id.clone(),
                resume_version_id: Some(ver.id), owner_id: actor.clone(), resume_revision: ver.revision,
                content: Some(payload), consent_revision: consent.into(), submitted_at_ms: now,
                redacted_at_ms: None, redaction_reason: None,
            },
        );
        let result = json!({ "applicationId": application_id, "snapshotId": snapshot_id });
        ws.hiring_receipts.insert(
            receipt_key,
            HiringReceipt { actor_id: actor, action, mutation_id, request_digest: digest, result: result.clone() },
        );
        Ok(result)
    })?;
    Ok(HttpResponse::json(201, &out))
}

fn list_snapshots(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_app_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let app_id = check_hiring_uuid(raw_app_id)?;
    let out = run_ledger(state, ledger, true, |ws| {
        let post = require_hiring_post(ws, &post_id)?;
        let Some(app) = ws.collab_applications.get(&app_id).filter(|a| a.post_id == post_id) else {
            return Err(ApiError::not_found("지원서를 찾을 수 없어요."));
        };
        let profiles = state.domain_profiles([app.user_id.as_str()], false)?;
        if !profiles.get(&app.user_id).is_some_and(|p| p.active)
            || (app.user_id != actor && post.user_id != actor)
        {
            return Err(ApiError::not_found("지원서를 찾을 수 없어요."));
        }
        let mut snaps: Vec<&HiringApplicationSnapshotRecord> =
            ws.application_snapshots.values().filter(|s| s.application_id == app_id).collect();
        snaps.sort_by(|a, b| b.submitted_at_ms.cmp(&a.submitted_at_ms).then_with(|| b.id.cmp(&a.id)));
        snaps.truncate(100);
        let items: Vec<Value> = snaps
            .into_iter()
            .map(|s| {
                json!({
                    "id": s.id, "applicationId": s.application_id,
                    "resumeVersionId": s.resume_version_id, "resumeRevision": s.resume_revision,
                    "content": s.content, "submittedAt": format_iso8601_utc(s.submitted_at_ms),
                    "redactedAt": s.redacted_at_ms.map(format_iso8601_utc),
                    "redactionReason": s.redaction_reason,
                })
            })
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(HttpResponse::json(200, &out))
}
