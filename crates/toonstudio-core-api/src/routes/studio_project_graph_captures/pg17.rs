#![forbid(unsafe_code)]
//! `studio-project-graph` 캡처·미디어·고정공유·납품·작업세션 38개 라우트 PG17 직접 R/W 진입점.
//!
//! - `state.pg_rw` 미연결 시 매칭 경로를 모두 `503 DATABASE_UNAVAILABLE`
//!   (`Cache-Control: private, no-store, max-age=0`)로 fail-closed 하며 인메모리 원장으로 폴백하지 않는다.
//! - 고정 경로 키워드는 `//` 병합 후 ASCII 대소문자를 무시하고, ID·토큰은 원문 대소문자를 보존한다.
//! - 인증·권한·토큰 검증은 요청 본문/멀티파트 파싱보다 먼저 수행한다.

use std::net::IpAddr;

use serde_json::{json, Map, Value};

use super::approved_cut_diff::compare_approved_cuts;
use super::capture_contracts::{is_valid_ordinal_str, parse_intent};
use super::source_map::derive_review_page_mapping;
use super::{
    check_exact_keys, err_code, is_sha256_hex, parse_capture_subject, pg17_deliveries, pg17_media,
    pg17_pinned_shares, pg17_work_sessions, require_entity_id, CACHE_PRIVATE_NO_STORE,
};
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::capture_attestation::{
    read_approved_cut_captures_pair, CaptureSubjectPin,
};
use crate::pg_rw::studio_project_graph::capture_preview_objects::{
    read_review_preview_page_objects, ReviewPreviewBatch, ReviewPreviewBatchOutcome,
};
use crate::pg_rw::studio_project_graph::capture_status::{
    read_capture_status_ro, CaptureStatusResult,
};
use crate::pg_rw::studio_project_graph::media_assets::PrivateObjectRef;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::admin_production_changes::capture_storage::{
    CaptureStorageBackend, CONTRACT_PRIVATE_OBJECT_V2,
};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use url::Url;

pub(super) const DOMAIN: &str = "studio-project-graph";
const MAX_USER_ID_CHARS: usize = 160;
const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";

#[derive(Debug, Clone)]
pub(super) struct Pg17Actor {
    pub id: String,
}

#[inline]
pub(super) fn kw(seg: &str, expected_lower: &str) -> bool {
    seg.eq_ignore_ascii_case(expected_lower)
}

/// `//` 중복 슬래시를 병합하고 원문 대소문자를 보존한 경로 세그먼트 목록을 반환한다.
pub(super) fn collapsed_segments(path: &str) -> Vec<&str> {
    path.split('/').filter(|s| !s.is_empty()).collect()
}

pub(super) fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err
}

pub(super) fn with_private_share_err(mut err: ApiError) -> ApiError {
    err.headers.retain(|(k, _)| {
        !k.eq_ignore_ascii_case("cache-control")
            && !k.eq_ignore_ascii_case("referrer-policy")
            && !k.eq_ignore_ascii_case("x-content-type-options")
            && !k.eq_ignore_ascii_case("x-robots-tag")
    });
    err.headers
        .push(("Cache-Control".into(), CACHE_PRIVATE_NO_STORE.into()));
    err.headers
        .push(("Referrer-Policy".into(), "no-referrer".into()));
    err.headers
        .push(("X-Content-Type-Options".into(), "nosniff".into()));
    err.headers
        .push(("X-Robots-Tag".into(), "noindex, nofollow".into()));
    err
}

pub(super) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

pub(super) fn require_pg_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| with_no_store_err(database_unavailable_503(DOMAIN)))
}

pub(super) fn pg17_op_unavailable(code: &str, message: &str) -> ApiError {
    with_no_store_err(err_code(503, code, message))
}

fn has_control_chars(raw: &str) -> bool {
    raw.chars().any(|ch| {
        let cp = u32::from(ch);
        cp < 0x20 || (0x7f..=0x9f).contains(&cp)
    })
}

pub(super) fn require_pg17_actor(ctx: &RequestContext) -> Result<Pg17Actor, ApiError> {
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(with_no_store_err(ApiError::unauthorized(
            None,
            LOGIN_REQUIRED_MSG,
        )));
    };
    let uid = session.user_id.trim();
    if session.user_id.contains('\0')
        || uid.is_empty()
        || uid.chars().count() > MAX_USER_ID_CHARS
        || has_control_chars(uid)
    {
        return Err(with_no_store_err(ApiError::unauthorized(
            None,
            LOGIN_REQUIRED_MSG,
        )));
    }
    Ok(Pg17Actor {
        id: uid.to_string(),
    })
}

pub(super) fn map_pg_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => {
            if let Some(c) = code {
                ApiError::conflict(&c, &message, details)
            } else {
                let mut body = json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": message,
                });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                    map.extend(extra);
                }
                ApiError::new(409, body)
            }
        }
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": m,
            }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(DOMAIN)
        }
    };
    with_no_store_err(mapped)
}

pub(super) fn parse_json_object_no_store(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    super::parse_json_object(req).map_err(with_no_store_err)
}

/// 내부 저장소 서명 전용 객체 참조를 구성한다(HTTP 응답에 절대 직렬화하지 않는다).
pub(super) fn build_internal_object_ref(obj: &PrivateObjectRef) -> Value {
    json!({
        "contractVersion": CONTRACT_PRIVATE_OBJECT_V2,
        "providerId": obj.provider_id,
        "purpose": obj.purpose,
        "digest": obj.digest,
        "objectPath": obj.object_path,
        "byteLength": obj.byte_length,
        "contentType": obj.content_type,
    })
}

fn comparison_unavailable() -> ApiError {
    with_no_store_err(err_code(
        409,
        "studio_approved_cut_comparison_unavailable",
        "승인본과 현재 검수본을 비교할 수 없어요.",
    ))
}

fn handle_approved_cut_changes(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let obj = parse_json_object_no_store(req)?;
    check_exact_keys(&obj, &["approved", "current"]).map_err(with_no_store_err)?;
    let approved = parse_capture_subject(obj.get("approved")).map_err(with_no_store_err)?;
    let current = parse_capture_subject(obj.get("current")).map_err(with_no_store_err)?;
    if approved.work_id != current.work_id
        || approved.project_id != current.project_id
        || approved.review_id == current.review_id
    {
        return Err(comparison_unavailable());
    }
    let pair = read_approved_cut_captures_pair(
        pool,
        &actor.id,
        CaptureSubjectPin {
            schema_version: approved.schema_version,
            work_id: approved.work_id.clone(),
            project_id: approved.project_id.clone(),
            artifact_id: approved.artifact_id.clone(),
            review_id: approved.review_id.clone(),
            revision_id: approved.revision_id.clone(),
            root_graph_hash: approved.root_graph_hash.clone(),
        },
        CaptureSubjectPin {
            schema_version: current.schema_version,
            work_id: current.work_id.clone(),
            project_id: current.project_id.clone(),
            artifact_id: current.artifact_id.clone(),
            review_id: current.review_id.clone(),
            revision_id: current.revision_id.clone(),
            root_graph_hash: current.root_graph_hash.clone(),
        },
    )
    .map_err(map_pg_err)?;

    let changes = compare_approved_cuts(&pair.before_snapshot, &pair.after_snapshot)
        .map_err(|_| comparison_unavailable())?;
    Ok(no_store_json(
        200,
        &json!({
            "approved": approved.to_json(),
            "current": current.to_json(),
            "decidedAt": pair.decided_at,
            "changes": changes,
        }),
    ))
}

pub(super) fn parse_preview_cursor(raw: &str) -> Option<(usize, &str)> {
    let (ord_s, hex) = raw.split_once('.')?;
    let ord = if ord_s == "0" {
        0
    } else if !ord_s.is_empty()
        && ord_s.len() <= 7
        && ord_s
            .as_bytes()
            .first()
            .is_some_and(|b| b.is_ascii_digit() && *b != b'0')
        && ord_s.bytes().all(|b| b.is_ascii_digit())
    {
        ord_s.parse::<usize>().ok()?
    } else {
        return None;
    };
    (ord <= 1_000_000 && is_sha256_hex(hex)).then_some((ord, hex))
}

fn handle_capture_status(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let obj = parse_json_object_no_store(req)?;
    let intent = parse_intent(Some(&Value::Object(obj))).map_err(with_no_store_err)?;
    if intent.get("writeContext").is_some() {
        return Err(pg17_op_unavailable(
            "studio_review_capture_pg17_unimplemented",
            "제한 편집(writeContext) 검수 캡처 상태 검증이 아직 PG17에 연결되지 않았어요.",
        ));
    }
    let body = match read_capture_status_ro(pool, &actor.id, intent).map_err(map_pg_err)? {
        CaptureStatusResult::Pending => json!({ "status": "pending" }),
        CaptureStatusResult::Cancelled => json!({ "status": "cancelled" }),
        CaptureStatusResult::Completed(subject) => {
            json!({ "status": "completed", "subject": subject })
        }
    };
    Ok(no_store_json(201, &body))
}

fn handle_review_previews(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_review_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let review_id = require_entity_id(raw_review_id, "reviewId").map_err(with_no_store_err)?;
    for key in req.query.keys() {
        if !matches!(
            key.as_str(),
            "projectId" | "workId" | "artifactId" | "revisionId" | "rootGraphHash" | "cursor"
        ) {
            return Err(with_no_store_err(ApiError::bad_request(
                "허용되지 않은 프리뷰 쿼리 파라미터가 포함됐어요.",
            )));
        }
    }
    let q = |k: &str| -> Result<String, ApiError> {
        req.query
            .get(k)
            .filter(|v| v.len() == 1)
            .map(|v| v[0].clone())
            .ok_or_else(|| with_no_store_err(ApiError::bad_request(&format!("{k} 파라미터가 필요해요."))))
    };
    let subject = parse_capture_subject(Some(&json!({
        "schemaVersion": 1,
        "projectId": q("projectId")?,
        "workId": q("workId")?,
        "artifactId": q("artifactId")?,
        "reviewId": review_id,
        "revisionId": q("revisionId")?,
        "rootGraphHash": q("rootGraphHash")?,
    })))
    .map_err(with_no_store_err)?;
    let cursor = match req.query.get("cursor") {
        None => None,
        Some(vals) if vals.len() == 1 => {
            let parsed = parse_preview_cursor(&vals[0])
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("cursor 형식이 올바르지 않아요.")))?;
            Some((parsed.0, parsed.1.to_string()))
        }
        _ => return Err(with_no_store_err(ApiError::bad_request("cursor 형식이 올바르지 않아요."))),
    };
    let preview_res = |body: Value| {
        let mut res = no_store_json(200, &body);
        res.set_header("Referrer-Policy", "no-referrer");
        res
    };
    let outcome = read_review_preview_page_objects(
        pool,
        &actor.id,
        CaptureSubjectPin {
            schema_version: subject.schema_version,
            work_id: subject.work_id.clone(),
            project_id: subject.project_id.clone(),
            artifact_id: subject.artifact_id.clone(),
            review_id: subject.review_id.clone(),
            revision_id: subject.revision_id.clone(),
            root_graph_hash: subject.root_graph_hash.clone(),
        },
        cursor,
        32,
    )
    .map_err(|err| match err {
        PgRwError::Forbidden(_) => with_no_store_err(err_code(
            403,
            "studio_project_forbidden",
            "이 검수에 접근할 권한이 없어요.",
        )),
        PgRwError::NotFound(_) => with_no_store_err(err_code(
            404,
            "studio_review_preview_not_found",
            "검수 프리뷰를 찾을 수 없어요.",
        )),
        other => map_pg_err(other),
    })?;
    let ReviewPreviewBatchOutcome::Ready(batch) = outcome else {
        let reason = match outcome {
            ReviewPreviewBatchOutcome::Closed => "closed",
            ReviewPreviewBatchOutcome::VersionMismatch => "version-mismatch",
            _ => "preview-unavailable",
        };
        return Ok(preview_res(json!({ "ok": false, "reason": reason })));
    };
    let ReviewPreviewBatch {
        subject: cap_subject,
        source_server_revision,
        source_snapshot,
        items,
        next_cursor,
    } = *batch;
    let Some(storage) =
        CaptureStorageBackend::from_env().filter(|b| b.provider_id_for("derived").is_some())
    else {
        return Ok(preview_res(
            json!({ "ok": false, "reason": "preview-unavailable" }),
        ));
    };
    let mut previews = Vec::with_capacity(items.len());
    for page in &items {
        let internal_ref = build_internal_object_ref(&page.object);
        let Ok((url, expires_at_ms)) = storage.signed_read_url_v2(state, &internal_ref, 30) else {
            return Ok(preview_res(
                json!({ "ok": false, "reason": "preview-unavailable" }),
            ));
        };
        let now_ms = unix_timestamp_ms();
        let Ok(parsed_url) = Url::parse(&url) else {
            return Ok(preview_res(
                json!({ "ok": false, "reason": "preview-unavailable" }),
            ));
        };
        if !parsed_url.username().is_empty()
            || parsed_url.password().is_some()
            || url.len() > 8_192
            || expires_at_ms <= now_ms
            || expires_at_ms > now_ms.saturating_add(30_000)
        {
            return Ok(preview_res(
                json!({ "ok": false, "reason": "preview-unavailable" }),
            ));
        }
        let mapping = derive_review_page_mapping(
            &source_snapshot,
            source_server_revision,
            &cap_subject.root_graph_hash,
            page.ordinal,
            page.width,
            page.height,
        );
        previews.push(json!({
            "sha256": page.sha256,
            "ordinal": page.ordinal,
            "mediaType": page.media_type,
            "byteLength": page.byte_length,
            "url": url,
            "expiresAt": expires_at_ms,
            "mapping": mapping,
        }));
    }
    Ok(preview_res(json!({
        "ok": true,
        "subject": cap_subject,
        "previews": previews,
        "nextCursor": next_cursor,
    })))
}

fn handle_capture_or_preview_unimplemented(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    let valid = match (&req.method, sub_l) {
        (HttpMethod::Post, ["review-captures", "status"]) => {
            return handle_capture_status(pool, req, ctx).map(Some);
        }
        (HttpMethod::Get | HttpMethod::Head, ["reviews", _, "previews"]) => {
            return handle_review_previews(state, pool, req, ctx, sub_o[1]).map(Some);
        }
        (HttpMethod::Post, ["review-captures", "prepare"])
        | (HttpMethod::Post, ["review-captures", "complete"])
        | (HttpMethod::Post, ["review-captures", "cancel"]) => {
            let _ = require_pg17_actor(ctx)?;
            true
        }
        (HttpMethod::Put, ["review-captures", "pages", _]) => {
            let _ = require_pg17_actor(ctx)?;
            if is_valid_ordinal_str(sub_o[2]).is_none() {
                return Err(with_no_store_err(ApiError::bad_request(
                    "페이지 순번(ordinal) 형식이 올바르지 않아요.",
                )));
            }
            true
        }
        _ => false,
    };
    if !valid {
        return Ok(None);
    }
    // `prepare|pages|complete|cancel`은 PG17 `studio_scoped_write`, `creator_work_asset` 바이너리 저장,
    // `deleteToken` 보상 삭제 수명주기, `studio_blob` clean 등록 계층 미이관으로 fail-closed 503을 유지한다.
    Err(pg17_op_unavailable(
        "studio_review_capture_pg17_unimplemented",
        "PG17 검수 캡처 쓰기 계층(원고 에셋·보상 삭제·제한 편집 검증)이 아직 연결되지 않았어요.",
    ))
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_segments(&req.path);
    if segs.len() < 3 {
        return Ok(None);
    }
    let is_graph = kw(segs[0], "api") && kw(segs[1], "studio-project-graph");
    let is_creator = kw(segs[0], "api") && kw(segs[1], "creator");
    if !is_graph && !is_creator {
        return Ok(None);
    }
    let pool = require_pg_pool(state)?;
    let sub_o = &segs[2..];
    let lower_owned: Vec<String> = sub_o.iter().map(|s| s.to_ascii_lowercase()).collect();
    let sub_l: Vec<&str> = lower_owned.iter().map(String::as_str).collect();

    if is_graph {
        if req.method == HttpMethod::Post && sub_l.as_slice() == ["approved-cut-changes"] {
            return handle_approved_cut_changes(pool, req, ctx).map(Some);
        }
        if let Some(res) = pg17_media::dispatch(state, pool, req, ctx, &sub_l, sub_o)? {
            return Ok(Some(res));
        }
        return handle_capture_or_preview_unimplemented(state, pool, req, ctx, &sub_l, sub_o);
    }

    if let Some(res) = pg17_pinned_shares::dispatch(state, pool, req, ctx, peer, &sub_l, sub_o)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_deliveries::dispatch(state, pool, req, ctx, &sub_l, sub_o)? {
        return Ok(Some(res));
    }
    pg17_work_sessions::dispatch(pool, req, ctx, &sub_l, sub_o)
}
