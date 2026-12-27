#![forbid(unsafe_code)]
//! `0087`+`0168` 고정 검수 공유(10개 라우트) PostgreSQL 17 직접 R/W 핸들러.
//!
//! - 모든 응답과 오류에 `Cache-Control: private, no-store, max-age=0`,
//!   `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`,
//!   `X-Robots-Tag: noindex, nofollow` 헤더를 부착한다.
//! - `tokenHash`·`passwordHash`·`operationId`·`requestHash`는 HTTP 응답에 절대 노출하지 않는다.
//! - `sources`는 PG17 캡처 증명(`capture_attestation`) + private `derived` 저장소 설정을 확인한다.
//! - `create`/`page`(래스터 바이트·워터마크)/`publicId` 조회는 fail-closed `503`을 유지한다.

use std::net::IpAddr;

use serde_json::{json, Map, Value};

use super::pg17::{
    map_pg_err, parse_json_object_no_store, require_pg17_actor, with_private_share_err,
};
use super::pinned_share_guest::{parse_access, ShareAccessKey};
use super::pinned_share_watermark::{
    limit_pinned_share_request, require_pinned_share_browser_origin, PinnedShareRateKind,
};
use super::pinned_shares::{
    is_download_blocked, is_guest_decision_enabled, is_latest_only, private_json,
    require_share_uuid, share_err,
};
use super::{
    canonical_sha256, check_exact_keys, is_sha256_hex, is_uuid, require_bounded_str,
    require_entity_id,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::capture_attestation::{
    read_pinned_share_sources, CaptureSubjectPin,
};
use crate::pg_rw::studio_project_graph::shares::{self as pg_shares, PinnedShareRecord};
use crate::pg_rw::PgRwPool;
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const MAX_OWNER_SCAN_PAGES: usize = 40;

fn share_err_private(code: &str) -> ApiError {
    with_private_share_err(share_err(code))
}

pub(super) fn pinned_share_owner_dto(rec: &PinnedShareRecord) -> Value {
    let input = rec.snapshot.get("input").cloned().unwrap_or(Value::Null);
    json!({
        "id": rec.id,
        "workId": rec.work_id,
        "reviewId": rec.review_id,
        "input": input,
        "createdAt": rec.created_at,
        "expiresAt": rec.expires_at,
        "revokedAt": rec.revoked_at,
        "feedback": [],
        "decisions": [],
    })
}

fn guest_view_dto(rec: &PinnedShareRecord) -> Value {
    let now_ms = unix_timestamp_ms();
    let exp_ms = parse_iso8601_ms(&rec.expires_at).unwrap_or(0).max(0) as u64;
    let lease_ms = exp_ms.min(now_ms.saturating_add(15_000));
    let input = rec.snapshot.get("input").unwrap_or(&Value::Null);
    let pages = rec
        .snapshot
        .get("pages")
        .cloned()
        .unwrap_or_else(|| Value::Array(Vec::new()));
    let revision_fp = input
        .get("subject")
        .and_then(|s| s.get("rootGraphHash"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let mut map = Map::new();
    map.insert("id".into(), json!(rec.id));
    map.insert("title".into(), input.get("title").cloned().unwrap_or(Value::Null));
    map.insert(
        "instructions".into(),
        input.get("instructions").cloned().unwrap_or(Value::Null),
    );
    map.insert(
        "purpose".into(),
        input.get("purpose").cloned().unwrap_or(Value::Null),
    );
    map.insert("role".into(), input.get("role").cloned().unwrap_or(Value::Null));
    map.insert(
        "watermark".into(),
        input.get("watermark").cloned().unwrap_or(Value::Bool(false)),
    );
    if is_download_blocked(input) {
        map.insert("downloadPolicy".into(), json!("blocked"));
    }
    map.insert(
        "guestDecision".into(),
        json!(if is_guest_decision_enabled(input) {
            "approve-or-request-changes"
        } else {
            "none"
        }),
    );
    map.insert(
        "versionPolicy".into(),
        json!(if is_latest_only(input) {
            "latest-only"
        } else {
            "pinned"
        }),
    );
    map.insert(
        "rightsStatement".into(),
        input.get("rightsStatement").cloned().unwrap_or(Value::Null),
    );
    map.insert("revisionFingerprint".into(), json!(revision_fp));
    map.insert("expiresAt".into(), json!(rec.expires_at));
    map.insert("leaseExpiresAt".into(), json!(format_iso8601_utc(lease_ms)));
    map.insert("pages".into(), pages);
    map.insert("feedback".into(), json!([]));
    map.insert("decisions".into(), json!([]));
    Value::Object(map)
}

pub(super) fn dispatch(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (HttpMethod::Post, ["works", _, "pinned-review-shares", "sources"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            owner_sources(pool, req, &actor.id, work_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "pinned-review-shares"]) => {
            let _ = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let _ = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            Err(share_err_private("unavailable"))
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "pinned-review-shares"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            owner_list(pool, req, &actor.id, work_id).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "pinned-review-shares", _]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            let share_id = require_share_uuid(sub_o[3]).map_err(with_private_share_err)?;
            owner_current(pool, &actor.id, work_id, share_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "pinned-review-shares", _, "revoke"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            let share_id = require_share_uuid(sub_o[3]).map_err(with_private_share_err)?;
            owner_revoke(pool, &actor.id, work_id, share_id).map(Some)
        }
        (HttpMethod::Post, ["pinned-review-shares", "view"]) => {
            guest_view(state, pool, req, peer).map(Some)
        }
        (HttpMethod::Post, ["pinned-review-shares", "page"]) => {
            guest_page(state, pool, req, peer).map(Some)
        }
        (HttpMethod::Post, ["pinned-review-shares", "feedback"]) => {
            guest_feedback(state, pool, req, peer).map(Some)
        }
        (HttpMethod::Post, ["pinned-review-shares", "decision"]) => {
            guest_decision(state, pool, req, peer).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["pinned-review-shares", "showcase"]) => {
            public_showcase(state, pool, req, peer).map(Some)
        }
        _ => Ok(None),
    }
}

fn owner_sources(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let obj = parse_json_object_no_store(req).map_err(with_private_share_err)?;
    check_exact_keys(&obj, &["subject", "offset"]).map_err(with_private_share_err)?;
    let subject = super::parse_capture_subject(obj.get("subject")).map_err(with_private_share_err)?;
    let offset = obj
        .get("offset")
        .and_then(Value::as_u64)
        .filter(|&o| o <= 99_999)
        .ok_or_else(|| with_private_share_err(ApiError::bad_request("offset 범위가 올바르지 않아요.")))?
        as usize;
    if subject.work_id != work_id {
        return Err(share_err_private("invalid-source"));
    }
    let page = read_pinned_share_sources(
        pool,
        actor_id,
        CaptureSubjectPin {
            schema_version: subject.schema_version,
            work_id: subject.work_id.clone(),
            project_id: subject.project_id.clone(),
            artifact_id: subject.artifact_id.clone(),
            review_id: subject.review_id.clone(),
            revision_id: subject.revision_id.clone(),
            root_graph_hash: subject.root_graph_hash.clone(),
        },
        offset,
    )
    .map_err(|e| match e {
        crate::pg_rw::PgRwError::Conflict {
            code: Some(ref c), ..
        } if c == "studio_pinned_share_invalid-source" => share_err_private("invalid-source"),
        crate::pg_rw::PgRwError::Conflict {
            code: Some(ref c), ..
        } if c == "studio_pinned_share_unavailable" => share_err_private("unavailable"),
        other => with_private_share_err(map_pg_err(other)),
    })?;
    if CaptureStorageBackend::from_env()
        .is_none_or(|b| b.provider_id_for("derived").is_none())
    {
        return Err(share_err_private("unavailable"));
    }
    Ok(private_json(
        200,
        &json!({
            "subject": subject.to_json(),
            "pages": page.pages,
            "nextOffset": page.next_offset,
            "approved": page.approved,
            "expiresAt": format_iso8601_utc(unix_timestamp_ms().saturating_add(15_000)),
        }),
    ))
}

fn parse_cursor_query(req: &HttpRequest) -> Result<Option<String>, ApiError> {
    for k in req.query.keys() {
        if k != "cursor" {
            return Err(with_private_share_err(ApiError::bad_request(
                "허용되지 않은 쿼리 파라미터예요.",
            )));
        }
    }
    match req.query_first("cursor") {
        None => Ok(None),
        Some(c) if is_uuid(c) => Ok(Some(c.to_string())),
        _ => Err(with_private_share_err(ApiError::bad_request(
            "cursor는 UUID 형식이어야 해요.",
        ))),
    }
}

fn owner_list(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let cursor = parse_cursor_query(req)?;
    let (items, next_cursor) = pg_shares::list_pinned_shares(pool, actor_id, work_id, cursor.as_deref())
        .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    let dto_items: Vec<Value> = items.iter().map(pinned_share_owner_dto).collect();
    Ok(private_json(
        200,
        &json!({ "items": dto_items, "nextCursor": next_cursor }),
    ))
}

fn owner_current(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    share_id: &str,
) -> Result<HttpResponse, ApiError> {
    let mut cursor: Option<String> = None;
    for _ in 0..MAX_OWNER_SCAN_PAGES {
        let (page, next) = pg_shares::list_pinned_shares(pool, actor_id, work_id, cursor.as_deref())
            .map_err(|e| with_private_share_err(map_pg_err(e)))?;
        if let Some(found) = page.iter().find(|r| r.id == share_id) {
            return Ok(private_json(200, &pinned_share_owner_dto(found)));
        }
        match next {
            Some(c) => cursor = Some(c),
            None => return Err(share_err_private("not-found")),
        }
    }
    Err(share_err_private("unavailable"))
}

fn owner_revoke(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    share_id: &str,
) -> Result<HttpResponse, ApiError> {
    let revoked_at = pg_shares::revoke_pinned_share(pool, actor_id, work_id, share_id)
        .map_err(|e| with_private_share_err(map_pg_err(e)))?
        .ok_or_else(|| share_err_private("not-found"))?;
    Ok(private_json(
        200,
        &json!({ "id": share_id, "workId": work_id, "revokedAt": revoked_at }),
    ))
}

fn resolve_token_share(
    pool: &PgRwPool,
    access: &ShareAccessKey,
) -> Result<(String, PinnedShareRecord), ApiError> {
    let token = match access {
        ShareAccessKey::Token(t) => t,
        // `pg_rw::shares`는 publicId 단건 조회 및 쇼케이스 승인/관리자 재검증을 아직 제공하지 않는다.
        ShareAccessKey::PublicId(_) => return Err(share_err_private("unavailable")),
    };
    let token_hash = sha256_hex(token.as_bytes());
    let (rec, expired, superseded) = pg_shares::resolve_pinned_share_ro(pool, &token_hash)
        .map_err(|e| with_private_share_err(map_pg_err(e)))?
        .ok_or_else(|| share_err_private("not-found"))?;
    if rec.revoked_at.is_some() {
        return Err(share_err_private("revoked"));
    }
    if expired {
        return Err(share_err_private("expired"));
    }
    if superseded {
        return Err(share_err_private("superseded"));
    }
    Ok((token_hash, rec))
}

fn has_page_ordinal(rec: &PinnedShareRecord, ordinal: u64) -> bool {
    rec.snapshot
        .get("pages")
        .and_then(Value::as_array)
        .is_some_and(|arr| arr.iter().any(|p| p.get("ordinal").and_then(Value::as_u64) == Some(ordinal)))
}

fn guest_view(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    require_pinned_share_browser_origin(req, &state.config).map_err(with_private_share_err)?;
    let obj = parse_json_object_no_store(req).map_err(with_private_share_err)?;
    check_exact_keys(&obj, &["access"]).map_err(with_private_share_err)?;
    let (access, access_raw) = parse_access(obj.get("access")).map_err(with_private_share_err)?;
    limit_pinned_share_request(
        req,
        peer,
        &state.config,
        PinnedShareRateKind::Read,
        Some(&access_raw),
    )
    .map_err(with_private_share_err)?;
    let (_, rec) = resolve_token_share(pool, &access)?;
    Ok(private_json(200, &guest_view_dto(&rec)))
}

fn guest_page(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    require_pinned_share_browser_origin(req, &state.config).map_err(with_private_share_err)?;
    let obj = parse_json_object_no_store(req).map_err(with_private_share_err)?;
    for k in obj.keys() {
        if !matches!(k.as_str(), "access" | "ordinal" | "intent") {
            return Err(with_private_share_err(ApiError::bad_request(
                "허용되지 않은 페이지 요청 필드예요.",
            )));
        }
    }
    let (access, access_raw) = parse_access(obj.get("access")).map_err(with_private_share_err)?;
    let ordinal = obj
        .get("ordinal")
        .and_then(Value::as_u64)
        .filter(|&o| o <= 99_999)
        .ok_or_else(|| {
            with_private_share_err(ApiError::bad_request("ordinal 범위가 올바르지 않아요."))
        })?;
    let intent = match obj.get("intent") {
        None => "view",
        Some(v) => v
            .as_str()
            .filter(|s| matches!(*s, "view" | "download"))
            .ok_or_else(|| {
                with_private_share_err(ApiError::bad_request(
                    "intent는 view 또는 download여야 해요.",
                ))
            })?,
    };
    limit_pinned_share_request(
        req,
        peer,
        &state.config,
        PinnedShareRateKind::Image,
        Some(&access_raw),
    )
    .map_err(with_private_share_err)?;
    let (_, rec) = resolve_token_share(pool, &access)?;
    let input = rec.snapshot.get("input").unwrap_or(&Value::Null);
    if intent == "download" && is_download_blocked(input) {
        return Err(share_err_private("forbidden"));
    }
    if !has_page_ordinal(&rec, ordinal) {
        return Err(share_err_private("forbidden"));
    }
    // `pg_rw`에 attested_captures 래스터 객체 참조 계층이 연결되지 않아 fail-closed 503을 반환한다.
    Err(share_err_private("unavailable"))
}

fn guest_feedback(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    require_pinned_share_browser_origin(req, &state.config).map_err(with_private_share_err)?;
    let obj = parse_json_object_no_store(req).map_err(with_private_share_err)?;
    check_exact_keys(&obj, &["access", "feedback"]).map_err(with_private_share_err)?;
    let (access, access_raw) = parse_access(obj.get("access")).map_err(with_private_share_err)?;
    let fb_obj = obj
        .get("feedback")
        .and_then(Value::as_object)
        .ok_or_else(|| {
            with_private_share_err(ApiError::bad_request("feedback은 JSON 객체여야 해요."))
        })?;
    check_exact_keys(fb_obj, &["id", "pageOrdinal", "reviewerName", "body"])
        .map_err(with_private_share_err)?;
    let fb_id = fb_obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| {
            with_private_share_err(ApiError::bad_request("feedback.id는 UUID여야 해요."))
        })?;
    let page_ordinal = fb_obj
        .get("pageOrdinal")
        .and_then(Value::as_u64)
        .filter(|&o| o <= 99_999)
        .ok_or_else(|| {
            with_private_share_err(ApiError::bad_request("pageOrdinal 범위가 올바르지 않아요."))
        })?;
    let reviewer_name =
        require_bounded_str(fb_obj, "reviewerName", 1, 120).map_err(with_private_share_err)?;
    let body = require_bounded_str(fb_obj, "body", 1, 4_000).map_err(with_private_share_err)?;
    limit_pinned_share_request(
        req,
        peer,
        &state.config,
        PinnedShareRateKind::Comment,
        Some(&access_raw),
    )
    .map_err(with_private_share_err)?;

    let (token_hash, rec) = resolve_token_share(pool, &access)?;
    let input = rec.snapshot.get("input").unwrap_or(&Value::Null);
    if input.get("role").and_then(Value::as_str) != Some("commenter")
        || input.get("purpose").and_then(Value::as_str) == Some("showcase")
        || !has_page_ordinal(&rec, page_ordinal)
    {
        return Err(share_err_private("forbidden"));
    }
    let content = json!({
        "id": fb_id,
        "pageOrdinal": page_ordinal,
        "reviewerName": reviewer_name,
        "body": body,
    });
    let req_hash = canonical_sha256(&content);
    let (created_at, replayed) =
        pg_shares::append_pinned_feedback(pool, &token_hash, fb_id, &req_hash, content)
            .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    Ok(private_json(
        200,
        &json!({
            "id": fb_id,
            "pageOrdinal": page_ordinal,
            "reviewerName": reviewer_name,
            "body": body,
            "createdAt": created_at,
            "replayed": replayed,
        }),
    ))
}

fn guest_decision(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    require_pinned_share_browser_origin(req, &state.config).map_err(with_private_share_err)?;
    let obj = parse_json_object_no_store(req).map_err(with_private_share_err)?;
    check_exact_keys(&obj, &["access", "decision"]).map_err(with_private_share_err)?;
    let (access, access_raw) = parse_access(obj.get("access")).map_err(with_private_share_err)?;
    let dec_obj = obj
        .get("decision")
        .and_then(Value::as_object)
        .ok_or_else(|| {
            with_private_share_err(ApiError::bad_request("decision은 JSON 객체여야 해요."))
        })?;
    check_exact_keys(dec_obj, &["id", "reviewerName", "decision", "note"])
        .map_err(with_private_share_err)?;
    let dec_id = dec_obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| {
            with_private_share_err(ApiError::bad_request("decision.id는 UUID여야 해요."))
        })?;
    let reviewer_name =
        require_bounded_str(dec_obj, "reviewerName", 1, 120).map_err(with_private_share_err)?;
    let decision = dec_obj
        .get("decision")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "approved" | "changes-requested"))
        .ok_or_else(|| {
            with_private_share_err(ApiError::bad_request("decision 값이 올바르지 않아요."))
        })?;
    let note = dec_obj
        .get("note")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.chars().count() <= 2_000)
        .ok_or_else(|| {
            with_private_share_err(ApiError::bad_request("note 형식이 올바르지 않아요."))
        })?;
    if decision == "changes-requested" && note.is_empty() {
        return Err(with_private_share_err(ApiError::bad_request(
            "수정 요청에는 사유(note)가 필요해요.",
        )));
    }
    limit_pinned_share_request(
        req,
        peer,
        &state.config,
        PinnedShareRateKind::Comment,
        Some(&access_raw),
    )
    .map_err(with_private_share_err)?;

    let (token_hash, rec) = resolve_token_share(pool, &access)?;
    let input = rec.snapshot.get("input").unwrap_or(&Value::Null);
    if !is_guest_decision_enabled(input)
        || input.get("role").and_then(Value::as_str) != Some("commenter")
    {
        return Err(share_err_private("forbidden"));
    }
    let revision_fp = input
        .get("subject")
        .and_then(|s| s.get("rootGraphHash"))
        .and_then(Value::as_str)
        .filter(|h| is_sha256_hex(h))
        .ok_or_else(|| share_err_private("invalid-source"))?;
    let content = json!({
        "id": dec_id,
        "reviewerName": reviewer_name,
        "decision": decision,
        "note": note,
    });
    let req_hash = canonical_sha256(&content);
    let (created_at, replayed) = pg_shares::append_pinned_decision(
        pool,
        &token_hash,
        dec_id,
        &req_hash,
        revision_fp,
        content,
    )
    .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    Ok(private_json(
        200,
        &json!({
            "id": dec_id,
            "reviewerName": reviewer_name,
            "decision": decision,
            "note": note,
            "revisionFingerprint": revision_fp,
            "createdAt": created_at,
            "replayed": replayed,
        }),
    ))
}

fn public_showcase(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    limit_pinned_share_request(req, peer, &state.config, PinnedShareRateKind::Read, None)
        .map_err(with_private_share_err)?;
    let cursor = parse_cursor_query(req)?;
    let (rows, next_cursor) = pg_shares::list_public_showcase_shares(pool, cursor.as_deref())
        .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    let items: Vec<Value> = rows
        .into_iter()
        .map(|(id, title, expires_at)| json!({ "id": id, "title": title, "expiresAt": expires_at }))
        .collect();
    Ok(private_json(
        200,
        &json!({ "items": items, "nextCursor": next_cursor }),
    ))
}
