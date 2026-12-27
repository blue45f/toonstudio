#![forbid(unsafe_code)]
//! `studio-project-graph` 캡처·미디어·고정공유·납품·작업세션 38개 라우트 PG17 직접 R/W 진입점.
//!
//! - `state.pg_rw` 미연결 시 매칭 경로를 모두 `503 DATABASE_UNAVAILABLE`
//!   (`Cache-Control: private, no-store, max-age=0`)로 fail-closed 하며 인메모리 원장으로 폴백하지 않는다.
//! - 고정 경로 키워드는 `//` 병합 후 ASCII 대소문자를 무시하고, ID·토큰은 원문 대소문자를 보존한다.
//! - 인증·권한·토큰 검증은 요청 본문/멀티파트 파싱보다 먼저 수행한다.

use std::net::IpAddr;

use serde_json::{json, Map, Value};

use super::capture_contracts::is_valid_ordinal_str;
use super::work_session_reducer::is_work_session_id;
use super::{
    check_exact_keys, err_code, parse_capture_subject, pg17_deliveries, pg17_media,
    pg17_pinned_shares, require_entity_id, CACHE_PRIVATE_NO_STORE,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::media_assets::PrivateObjectRef;
use crate::pg_rw::studio_project_graph::shares as pg_shares;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::admin_production_changes::capture_storage::CONTRACT_PRIVATE_OBJECT_V2;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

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
    let pair = pg_shares::read_approved_cut_snapshot_pair(
        pool,
        &actor.id,
        pg_shares::ApprovedCutSubject {
            work_id: approved.work_id.clone(),
            project_id: approved.project_id.clone(),
            artifact_id: approved.artifact_id.clone(),
            review_id: approved.review_id.clone(),
        },
        pg_shares::ApprovedCutSubject {
            work_id: current.work_id.clone(),
            project_id: current.project_id.clone(),
            artifact_id: current.artifact_id.clone(),
            review_id: current.review_id.clone(),
        },
    )
    .map_err(map_pg_err)?;

    if pair.approved.revision_id != approved.revision_id
        || pair.approved.root_graph_hash != approved.root_graph_hash
        || pair.current.revision_id != current.revision_id
        || pair.current.root_graph_hash != current.root_graph_hash
        || pair.current.status == "cancelled"
    {
        return Err(comparison_unavailable());
    }
    // `pg_rw::shares::read_approved_cut_snapshot_pair`가 RR RO 스냅샷 핀은 검증하지만
    // 인증된 sourceSnapshot 객체 참조 저장 계층이 아직 연결되지 않아 fail-closed 503을 반환한다.
    Err(pg17_op_unavailable(
        "studio_approved_cut_snapshot_store_unavailable",
        "승인 컷 비교용 PG17 원본 스냅샷 저장 계층이 아직 연결되지 않았어요.",
    ))
}

fn require_session_id_no_store<'a>(raw: &'a str, label: &str) -> Result<&'a str, ApiError> {
    if !is_work_session_id(raw) {
        return Err(with_no_store_err(ApiError::bad_request(&format!(
            "{label} 형식이 올바르지 않아요."
        ))));
    }
    Ok(raw)
}

fn handle_capture_or_preview_unimplemented(
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    let valid = match (&req.method, sub_l) {
        (HttpMethod::Post, ["review-captures", "prepare"])
        | (HttpMethod::Post, ["review-captures", "status"])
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
        (HttpMethod::Get | HttpMethod::Head, ["reviews", _, "previews"]) => {
            let _ = require_pg17_actor(ctx)?;
            let _ = require_entity_id(sub_o[1], "reviewId").map_err(with_no_store_err)?;
            true
        }
        _ => false,
    };
    if !valid {
        return Ok(None);
    }
    Err(pg17_op_unavailable(
        "studio_review_capture_pg17_unimplemented",
        "PG17 검수 캡처 저장 계층이 아직 연결되지 않았어요.",
    ))
}

fn handle_work_sessions_unimplemented(
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    let matched = match (&req.method, sub_l) {
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions"])
        | (HttpMethod::Post, ["works", _, "work-sessions"]) => {
            let _ = require_pg17_actor(ctx)?;
            let _ = require_session_id_no_store(sub_o[1], "workId")?;
            true
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _])
        | (HttpMethod::Post, ["works", _, "work-sessions", _, "commands"])
        | (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _, "resources"])
        | (HttpMethod::Get | HttpMethod::Head, ["works", _, "work-sessions", _, "evidence"]) => {
            let _ = require_pg17_actor(ctx)?;
            let _ = require_session_id_no_store(sub_o[1], "workId")?;
            let _ = require_session_id_no_store(sub_o[3], "sessionId")?;
            true
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["works", _, "work-sessions", _, "operations", _],
        ) => {
            let _ = require_pg17_actor(ctx)?;
            let _ = require_session_id_no_store(sub_o[1], "workId")?;
            let _ = require_session_id_no_store(sub_o[3], "sessionId")?;
            let _ = require_session_id_no_store(sub_o[5], "operationId")?;
            true
        }
        _ => false,
    };
    if !matched {
        return Ok(None);
    }
    Err(pg17_op_unavailable(
        "studio_work_session_pg17_unimplemented",
        "PG17 작업 세션 저장 계층이 아직 연결되지 않았어요.",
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
        return handle_capture_or_preview_unimplemented(req, ctx, &sub_l, sub_o);
    }

    if let Some(res) = pg17_pinned_shares::dispatch(state, pool, req, ctx, peer, &sub_l, sub_o)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_deliveries::dispatch(state, pool, req, ctx, &sub_l, sub_o)? {
        return Ok(Some(res));
    }
    handle_work_sessions_unimplemented(req, ctx, &sub_l, sub_o)
}
