#![forbid(unsafe_code)]
//! 창작 스튜디오 릴리스·발행·외부 발행·임시 협업 방 PG17 직접 핸들러.

use serde_json::{json, Value};

use super::pg17_shared::{
    clean_json_resp, map_pg_rw_err, optional_viewer, parse_json_no_store,
    parse_optional_json_no_store, parse_query_i64, require_actor_401, require_visible_work_pg17,
    with_no_store_err,
};
use super::pg17_works::{opt_i32, opt_str};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::HttpRequest;
use crate::http_types::HttpResponse;
use crate::pg_rw::creator::draft_rooms as pg_draft;
use crate::pg_rw::creator::publishing_and_social as pg_pub;
use crate::pg_rw::creator::works_and_revisions as pg_works;
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn list_releases(
    pool: &PgRwPool,
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let viewer = optional_viewer(ctx);
    let _ = require_visible_work_pg17(pool, id, viewer)?;
    let data = pg_pub::list_work_releases(pool, id, viewer, parse_query_i64(req, "limit"))
        .map_err(map_pg_rw_err)?;
    let releases = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(clean_json_resp(200, json!({ "releases": releases })))
}

pub(super) fn create_release(
    pool: &PgRwPool,
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "릴리스를 생성할 권한이 없어요.",
        )));
    }
    let body = parse_optional_json_no_store(req)?;
    let work_rev = opt_i32(&body, "workRevision")
        .or_else(|| opt_i32(&work, "revision"))
        .unwrap_or(1);
    let manifest = body
        .get("manifest")
        .filter(|v| v.is_object())
        .cloned()
        .unwrap_or_else(|| json!({ "workId": id, "revision": work_rev }));
    let fingerprint = body
        .get("fingerprint")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| sha256_hex(manifest.to_string().as_bytes()));
    let rel = pg_pub::create_work_release(pool, actor, id, work_rev, &fingerprint, manifest)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, json!({ "release": rel })))
}

pub(super) fn decide_release(
    pool: &PgRwPool,
    id: &str,
    rid: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    // `decide_release_approval` 내부 RW tx에서도 소유자/관리자 RBAC를 검증하며,
    // 라우트 경계에서도 작품 소유자 여부를 먼저 검증한다.
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "승인 권한이 없어요.",
        )));
    }
    let body = parse_json_no_store(req)?;
    let state_str = body
        .get("decision")
        .or_else(|| body.get("state"))
        .and_then(Value::as_str)
        .unwrap_or("approved");
    let note = body.get("note").and_then(Value::as_str).unwrap_or("");
    let approval = pg_pub::decide_release_approval(pool, actor, id, rid, state_str, note)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "approval": approval })))
}

pub(super) fn publish_release(
    pool: &PgRwPool,
    id: &str,
    rid: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "게시 권한이 없어요.",
        )));
    }
    let body = parse_optional_json_no_store(req)?;
    let scheduled_at_iso = opt_str(&body, "scheduledAt");
    let state_str = if scheduled_at_iso.is_some() {
        "scheduled"
    } else {
        "published"
    };
    let visibility = body
        .get("visibility")
        .and_then(Value::as_str)
        .unwrap_or("public")
        .to_string();
    let canonical_slug = opt_str(&body, "canonicalSlug").unwrap_or_else(|| id.to_string());
    let publication = pg_pub::upsert_work_publication(
        pool,
        actor,
        pg_pub::PublicationUpsertInput {
            work_id: id.to_string(),
            release_id: rid.to_string(),
            state: state_str.to_string(),
            visibility,
            canonical_slug,
            scheduled_at_iso,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "publication": publication })))
}

pub(super) fn unpublish_work(
    pool: &PgRwPool,
    id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden("권한이 없어요.")));
    }
    let expected_rev = opt_i32(&work, "revision").unwrap_or(1);
    let patch = pg_works::WorkUpdatePatch {
        status: Some("draft".to_string()),
        ..Default::default()
    };
    let _ = pg_works::update_work_with_revision_checked(pool, actor, id, Some(expected_rev), patch)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, crate::http_types::json_ok()))
}

pub(super) fn save_external_pub(
    pool: &PgRwPool,
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "저장 권한이 없어요.",
        )));
    }
    let body = parse_json_no_store(req)?;
    let release_id = opt_str(&body, "releaseId")
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("releaseId가 필요해요.")))?;
    let platform = opt_str(&body, "platform")
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("platform이 필요해요.")))?;
    let external_url = opt_str(&body, "externalUrl")
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("externalUrl이 필요해요.")))?;
    let status = opt_str(&body, "status").unwrap_or_else(|| "published".to_string());
    let pub_rec = pg_pub::upsert_external_publication(
        pool,
        actor,
        pg_pub::ExternalPublicationInput {
            work_id: id.to_string(),
            release_id,
            platform,
            external_url,
            status,
            published_at_iso: opt_str(&body, "publishedAt"),
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, json!({ "publication": pub_rec })))
}

pub(super) fn provision_draft_room(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let body = parse_optional_json_no_store(req)?;
    let now_ms = unix_timestamp_ms();
    let expires_at_iso = opt_str(&body, "expiresAt").unwrap_or_else(|| {
        format_iso8601_utc(now_ms.saturating_add(pg_draft::DRAFT_ROOM_TTL_HOURS_DEFAULT as u64 * 3_600_000))
    });
    let room_id = opt_str(&body, "roomId").unwrap_or_else(|| format!("draft-room_{}", random_uuid_v4()));
    let draft_document_id =
        opt_str(&body, "draftDocumentId").unwrap_or_else(|| format!("draft_{}", random_uuid_v4()));
    let provision_mutation_id = opt_str(&body, "provisionMutationId").unwrap_or_else(random_uuid_v4);
    let provision_intent =
        opt_str(&body, "provisionIntent").unwrap_or_else(|| "share-link".to_string());
    let title = opt_str(&body, "title").unwrap_or_else(|| "임시 협업 작품".to_string());
    let initial_snapshot_byte_length = opt_i32(&body, "initialSnapshotByteLength").unwrap_or(0);
    let room = pg_draft::provision_draft_room(
        pool,
        actor,
        pg_draft::ProvisionDraftRoomInput {
            room_id,
            draft_document_id,
            title,
            initial_snapshot_byte_length,
            provision_intent,
            provision_mutation_id,
            expires_at_iso,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(
        200,
        json!({
            "roomId": room.get("roomId"),
            "workId": room.get("workId"),
            "draftDocumentId": room.get("draftDocumentId"),
            "namespace": "/studio-live-collab",
            "expiresAt": room.get("expiresAt"),
            "status": room.get("status"),
        }),
    ))
}

pub(super) fn promote_draft_room(
    pool: &PgRwPool,
    room_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let body = parse_optional_json_no_store(req)?;
    let current = match opt_str(&body, "workId") {
        Some(wid) => {
            let row = pg_draft::get_draft_room_by_work(pool, actor, &wid).map_err(map_pg_rw_err)?;
            if row.get("roomId").and_then(Value::as_str) != Some(room_id) {
                return Err(with_no_store_err(ApiError::not_found(
                    "임시 협업방을 찾을 수 없어요.",
                )));
            }
            row
        }
        None => pg_draft::get_draft_room_by_room_id(pool, actor, room_id).map_err(map_pg_rw_err)?,
    };
    if let Some(doc_id) = opt_str(&body, "draftDocumentId") {
        if current.get("draftDocumentId").and_then(Value::as_str) != Some(doc_id.as_str()) {
            return Err(with_no_store_err(ApiError::not_found(
                "임시 협업방을 찾을 수 없어요.",
            )));
        }
    }
    let work_id = current
        .get("workId")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| with_no_store_err(ApiError::not_found("임시 협업방을 찾을 수 없어요.")))?
        .to_string();
    let promotion_mutation_id = opt_str(&body, "promotionMutationId").unwrap_or_else(random_uuid_v4);
    let graph_revision = opt_i32(&body, "graphRevision").unwrap_or(1);
    let expected_work_revision = opt_i32(&body, "expectedWorkRevision")
        .or_else(|| opt_i32(&body, "baseRevision"))
        .unwrap_or(1);
    let final_status = opt_str(&body, "finalStatus").unwrap_or_else(|| "draft".to_string());
    let promoted = pg_draft::promote_draft_room(
        pool,
        actor,
        pg_draft::PromoteDraftRoomInput {
            work_id: work_id.clone(),
            graph_revision,
            promotion_mutation_id,
            expected_work_revision,
            final_status,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(
        200,
        json!({
            "ok": true,
            "roomId": promoted.get("roomId"),
            "workId": work_id,
            "status": promoted.get("status"),
            "revision": expected_work_revision.saturating_add(1),
        }),
    ))
}
