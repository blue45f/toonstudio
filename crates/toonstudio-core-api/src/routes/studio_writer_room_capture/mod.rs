#![forbid(unsafe_code)]
//! 고정 대본 캡처 조회(`GET /api/creator/works/:id/writer-room-captures/:reviewId`) 네이티브 핸들러.

pub mod document;
pub mod pg17;

#[cfg(test)]
mod tests;

use serde_json::{json, Value};

use self::document::{validate_production_aggregate, validate_writer_room_document};
use self::pg17::{load_capture_context_pg17, request_pin, LoadedCaptureContext};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::admin_nestjs_quality::canonical_json;
use crate::pg_rw::studio_project_graph::capture_attestation::CaptureSubjectPin;
use crate::pg_rw::PgRwError;
use crate::routes::creator_studio_ext::pg17_shared::{collapsed_segments, kw, CACHE_PRIVATE_NO_STORE};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const CONTRACT_ID: &str = "studio-writer-room-capture-v1";
const MAX_SAFE_INT: i64 = 9_007_199_254_740_991;
const QUERY_KEYS: [&str; 6] = [
    "productionProjectId",
    "submissionId",
    "projectId",
    "artifactId",
    "revisionId",
    "rootGraphHash",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WriterRoomCaptureRequest {
    pub production_project_id: String,
    pub submission_id: String,
    pub work_id: String,
    pub project_id: String,
    pub artifact_id: String,
    pub review_id: String,
    pub revision_id: String,
    pub root_graph_hash: String,
}

impl WriterRoomCaptureRequest {
    pub fn subject_json(&self) -> Value {
        json!({
            "schemaVersion": 1,
            "workId": self.work_id,
            "projectId": self.project_id,
            "artifactId": self.artifact_id,
            "reviewId": self.review_id,
            "revisionId": self.revision_id,
            "rootGraphHash": self.root_graph_hash,
        })
    }
}

pub(crate) fn matches_path(path: &str) -> bool {
    let segs = collapsed_segments(path);
    matches!(
        segs.as_slice(),
        [a, b, c, _id, e, _review_id]
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "writer-room-captures")
    )
}

fn with_capture_headers(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control") && !k.eq_ignore_ascii_case("referrer-policy"));
    err.headers
        .push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err.headers
        .push(("Referrer-Policy".into(), "no-referrer".into()));
    err
}

fn capture_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res.set_header("Referrer-Policy", "no-referrer");
    res
}

fn err_with_code(status: u16, error: &str, code: &str, message: &str) -> ApiError {
    with_capture_headers(ApiError::new(
        status,
        json!({
            "statusCode": status,
            "error": error,
            "code": code,
            "message": message,
        }),
    ))
}

fn unavailable() -> ApiError {
    err_with_code(
        404,
        "Not Found",
        "studio_writer_room_capture_unavailable",
        "이 제출본의 고정 대본 원고를 확인할 수 없어요.",
    )
}

fn mismatch() -> ApiError {
    err_with_code(
        409,
        "Conflict",
        "studio_writer_room_submission_mismatch",
        "선택한 제출본과 고정 대본의 버전·업무 범위가 달라요.",
    )
}

fn require_actor_403(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .filter(|id| !id.is_empty() && !id.contains('\0'))
        .ok_or_else(|| with_capture_headers(ApiError::forbidden("로그인이 필요해요.")))
}

fn is_capture_identity(raw: &str) -> bool {
    let b = raw.as_bytes();
    !b.is_empty()
        && b.len() <= 160
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| {
            c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'@' | b'/' | b'-')
        })
}

fn is_sha256_lower(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn parse_capture_request(
    req: &HttpRequest,
    work_id: &str,
    review_id: &str,
) -> Result<WriterRoomCaptureRequest, ApiError> {
    if !is_capture_identity(work_id) || !is_capture_identity(review_id) {
        return Err(with_capture_headers(ApiError::bad_request(
            "작품 또는 검수 식별자 형식이 올바르지 않아요.",
        )));
    }
    for key in req.query.keys() {
        if !QUERY_KEYS.contains(&key.as_str()) {
            return Err(with_capture_headers(ApiError::bad_request(
                "허용되지 않은 쿼리 파라미터가 포함됐어요.",
            )));
        }
    }
    let single = |key: &str| -> Result<String, ApiError> {
        let Some(vals) = req.query.get(key) else {
            return Err(with_capture_headers(ApiError::bad_request(&format!(
                "{key} 파라미터가 필요해요."
            ))));
        };
        if vals.len() != 1 {
            return Err(with_capture_headers(ApiError::bad_request(&format!(
                "{key} 파라미터는 한 번만 지정해야 해요."
            ))));
        }
        Ok(vals[0].clone())
    };
    let production_project_id = single("productionProjectId")?;
    let submission_id = single("submissionId")?;
    let project_id = single("projectId")?;
    let artifact_id = single("artifactId")?;
    let revision_id = single("revisionId")?;
    let root_graph_hash = single("rootGraphHash")?;
    if !is_capture_identity(&production_project_id)
        || !is_capture_identity(&submission_id)
        || !is_capture_identity(&project_id)
        || !is_capture_identity(&artifact_id)
        || !is_capture_identity(&revision_id)
        || !is_sha256_lower(&root_graph_hash)
    {
        return Err(with_capture_headers(ApiError::bad_request(
            "고정 대본 조회 식별자 또는 해시 형식이 올바르지 않아요.",
        )));
    }
    Ok(WriterRoomCaptureRequest {
        production_project_id,
        submission_id,
        work_id: work_id.to_string(),
        project_id,
        artifact_id,
        review_id: review_id.to_string(),
        revision_id,
        root_graph_hash,
    })
}

fn is_valid_review_status(raw: &str) -> bool {
    matches!(
        raw,
        "open" | "changes-requested" | "approved" | "rejected" | "cancelled"
    )
}

pub fn evaluate_writer_room_capture(
    req: &WriterRoomCaptureRequest,
    loaded: &LoadedCaptureContext,
    expected_pin: &CaptureSubjectPin,
) -> Result<Value, ApiError> {
    if !loaded.can_view {
        return Err(with_capture_headers(ApiError::forbidden(
            "이 고정 대본을 열람할 수 없어요.",
        )));
    }
    if req.work_id != expected_pin.work_id {
        return Err(unavailable());
    }
    let Some((db_proj_id, db_work_id, db_rev, raw_agg)) = loaded.production_row.as_ref() else {
        return Err(unavailable());
    };
    if db_proj_id != &req.production_project_id || db_work_id != &req.work_id {
        return Err(unavailable());
    }
    let Some(agg) = validate_production_aggregate(raw_agg, db_proj_id, db_work_id, *db_rev) else {
        return Err(unavailable());
    };
    let submissions = agg
        .get("submissions")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let matched_subs: Vec<&Value> = submissions
        .iter()
        .filter(|s| s.get("id").and_then(Value::as_str) == Some(req.submission_id.as_str()))
        .collect();
    if matched_subs.len() != 1 {
        return Err(unavailable());
    }
    let submission = matched_subs[0];
    if submission.get("projectId").and_then(Value::as_str) != Some(db_proj_id.as_str()) {
        return Err(unavailable());
    }

    if loaded.captures.len() != 1 {
        return Err(unavailable());
    }
    let capture = &loaded.captures[0];
    if &capture.subject != expected_pin
        || capture.source_server_revision > loaded.work_revision.max(0) as u64
    {
        return Err(unavailable());
    }
    if capture.source_server_revision < 1
        || capture.source_server_revision > i32::MAX as u64
        || capture.sequence < 1
        || capture.sequence > MAX_SAFE_INT
    {
        return Err(unavailable());
    }
    if loaded.review_statuses.len() != 1 {
        return Err(unavailable());
    }
    let review_status = loaded.review_statuses[0].as_str();
    if !is_valid_review_status(review_status) {
        return Err(unavailable());
    }

    let subject_val = req.subject_json();
    let mut base = serde_json::Map::new();
    base.insert("contract".into(), json!(CONTRACT_ID));
    base.insert("productionProjectId".into(), json!(db_proj_id));
    base.insert("submissionId".into(), json!(req.submission_id));
    base.insert("subject".into(), subject_val.clone());
    base.insert(
        "sourceServerRevision".into(),
        json!(capture.source_server_revision),
    );
    base.insert("captureSequence".into(), json!(capture.sequence));
    base.insert("reviewStatus".into(), json!(review_status));

    let evidence = submission.get("sourceEvidence").filter(|v| !v.is_null());
    let Some(ev) = evidence else {
        base.insert("status".into(), json!("unbound"));
        return Ok(Value::Object(base));
    };
    let Some(ev_obj) = ev.as_object() else {
        return Err(mismatch());
    };
    let deliv_id = submission
        .get("deliverableId")
        .and_then(Value::as_str)
        .unwrap_or("");
    let deliverables = agg
        .get("deliverables")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let matched_delivs: Vec<&Value> = deliverables
        .iter()
        .filter(|d| d.get("id").and_then(Value::as_str) == Some(deliv_id))
        .collect();
    if matched_delivs.len() != 1 {
        return Err(mismatch());
    }
    let deliverable = matched_delivs[0];
    let rev_ref = submission.get("revisionRef");
    let expected_digest = format!("sha256:{}", req.root_graph_hash);
    let task_id = ev_obj.get("taskId").and_then(Value::as_str).unwrap_or("");
    let task_ok = !task_id.is_empty()
        && agg
            .get("tasks")
            .and_then(Value::as_array)
            .is_some_and(|tasks| {
                tasks.iter().any(|t| {
                    t.get("id").and_then(Value::as_str) == Some(task_id)
                        && t.get("projectId").and_then(Value::as_str) == Some(db_proj_id.as_str())
                        && t.get("outputDeliverableIds")
                            .and_then(Value::as_array)
                            .is_some_and(|ids| {
                                ids.iter().any(|id| id.as_str() == Some(deliv_id))
                            })
                })
            });
    let ev_subject_match = ev_obj
        .get("subject")
        .is_some_and(|s| canonical_json(s) == canonical_json(&subject_val));
    let ev_scope_match = match (ev_obj.get("scope"), deliverable.get("scope")) {
        (Some(es), Some(ds)) => canonical_json(es) == canonical_json(ds),
        _ => false,
    };

    if ev_obj.get("documentRole").and_then(Value::as_str) != Some("story")
        || ev_obj.get("kind").and_then(Value::as_str) != Some("studio-review-capture")
        || ev_obj.get("version").and_then(Value::as_u64) != Some(1)
        || task_id.is_empty()
        || ev_obj.get("sourceServerRevision").and_then(Value::as_u64)
            != Some(capture.source_server_revision)
        || ev_obj.get("captureSequence").and_then(Value::as_i64) != Some(capture.sequence)
        || !ev_subject_match
        || rev_ref.and_then(|r| r.get("id")).and_then(Value::as_str)
            != Some(req.revision_id.as_str())
        || rev_ref.and_then(|r| r.get("digest")).and_then(Value::as_str)
            != Some(expected_digest.as_str())
        || rev_ref.and_then(|r| r.get("lineage")).and_then(Value::as_str) != Some("narrative")
        || rev_ref.and_then(|r| r.get("revision")).and_then(Value::as_u64)
            != Some(capture.source_server_revision)
        || deliverable.get("projectId").and_then(Value::as_str) != Some(db_proj_id.as_str())
        || !ev_scope_match
        || !task_ok
    {
        return Err(mismatch());
    }

    let Some(doc_obj) = capture.source_snapshot.as_object() else {
        base.insert("status".into(), json!("missing"));
        return Ok(Value::Object(base));
    };
    let Some(writer_room) = doc_obj.get("writerRoom").filter(|v| !v.is_null()) else {
        base.insert("status".into(), json!("missing"));
        return Ok(Value::Object(base));
    };
    match validate_writer_room_document(writer_room) {
        Ok(()) => {
            base.insert("status".into(), json!("available"));
            base.insert("writerRoom".into(), writer_room.clone());
            Ok(Value::Object(base))
        }
        Err(reason) => {
            base.insert("status".into(), json!("invalid"));
            base.insert("reason".into(), json!(reason));
            Ok(Value::Object(base))
        }
    }
}

fn map_pg_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::NotFound(_) => return unavailable(),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code: Some(c),
            message,
            details,
        } => ApiError::conflict(&c, &message, details),
        PgRwError::Conflict { message, .. } => ApiError::new(
            409,
            json!({ "statusCode": 409, "error": "Conflict", "message": message }),
        ),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503("creator")
        }
    };
    with_capture_headers(mapped)
}

pub(crate) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_segments(&req.path);
    let [a, b, c, work_id, e, review_id] = segs.as_slice() else {
        return Ok(None);
    };
    if !(kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "writer-room-captures")) {
        return Ok(None);
    }
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        return Ok(None);
    }
    let actor = require_actor_403(ctx)?;
    let parsed = parse_capture_request(req, work_id, review_id)?;
    let pool = state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_capture_headers(database_unavailable_503("creator")))?;
    let loaded = load_capture_context_pg17(pool, actor, &parsed).map_err(map_pg_err)?;
    let pin = request_pin(&parsed);
    let body = evaluate_writer_room_capture(&parsed, &loaded, &pin)?;
    Ok(Some(capture_json(200, &body)))
}
