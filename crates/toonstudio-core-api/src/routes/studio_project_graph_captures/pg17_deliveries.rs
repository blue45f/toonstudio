#![forbid(unsafe_code)]
//! `0088` 고정 승인 검수 납품(6개 라우트) PostgreSQL 17 직접 R/W 핸들러.
//!
//! - 모든 응답과 오류에 `apply_private_share_headers` 계열(`private, no-store, max-age=0`,
//!   `no-referrer`, `nosniff`, `noindex, nofollow`)을 부착한다.
//! - `operationId`·`requestHash`·`recipientBindingHash`는 공개 JSON에 절대 포함하지 않는다.
//! - `pg_rw::deliveries`는 `require_uuid_v1_to_5`(소문자 16진수)를 요구하므로 UUID를 소문자로 정규화한다.
//! - `prepare`·`download`는 `pg_rw::operation_policy`, `capture_preview_objects`,
//!   `review_delivery_zip`, `CaptureStorageBackend`를 재사용해 PG17에 직접 연결한다.

#[path = "pg17_delivery_ops.rs"]
mod ops;

use serde_json::{json, Value};

use super::pg17::{
    map_pg_err, pg17_op_unavailable, require_pg17_actor, with_private_share_err,
};
use super::require_entity_id;
use super::review_deliveries::{parse_action_body, private_json, require_delivery_uuid};
use super::canonical_sha256;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::deliveries::{
    self as pg_deliveries, DeliveryTransitionInput, ReviewDeliveryPublicRecord,
};
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{ApiError, RequestContext};

fn delivery_unavailable() -> ApiError {
    with_private_share_err(pg17_op_unavailable(
        "studio_review_delivery_pg17_unimplemented",
        "PG17 납품 패키지·운영 모드 검증 계층이 아직 연결되지 않았어요.",
    ))
}

/// 공개 납품 뷰 DTO (`reviewDeliveryJobSchema` strict 계약 일치; 비밀/내부 필드 제외).
/// 권한 플래그는 PG17 리스트 조회가 개별 권한 컨텍스트를 반환하지 않으므로 fail-closed `false`로 고정한다.
pub(super) fn delivery_public_dto(
    rec: &ReviewDeliveryPublicRecord,
    recipient_display_name: Option<&str>,
) -> Value {
    let display_name: String = recipient_display_name
        .or(rec.recipient_display_name.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(rec.recipient_user_id.as_str())
        .chars()
        .take(160)
        .collect();
    json!({
        "contract": "studio-review-delivery-job-v1",
        "id": rec.id,
        "workId": rec.work_id,
        "subject": rec.source.get("subject").cloned().unwrap_or(Value::Null),
        "title": rec.manifest.get("title").cloned().unwrap_or(Value::Null),
        "sourceDigest": rec.source_digest,
        "profile": rec.profile,
        "profileDigest": rec.profile_digest,
        "rights": rec.rights,
        "manifest": rec.manifest,
        "manifestDigest": rec.manifest_digest,
        "recipient": { "userId": rec.recipient_user_id, "displayName": display_name },
        "state": rec.state,
        "version": rec.version,
        "createdBy": rec.created_by,
        "createdAt": rec.created_at,
        "issuedAt": rec.issued_at,
        "deliveredAt": rec.delivered_at,
        "acceptedAt": rec.accepted_at,
        "cancelledAt": rec.cancelled_at,
        "archiveSha256": rec.archive_sha256,
        "archiveByteLength": rec.archive_byte_length,
        "currentRecipientBinding": false,
        "canIssue": false,
        "canDownload": false,
        "canAccept": false,
        "canCancel": false,
    })
}

pub(super) fn dispatch(
    state: &crate::routes::CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "review-deliveries"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            list_deliveries(pool, req, &actor.id, work_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            ops::prepare_delivery(pool, req, &actor.id, work_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries", _, "issue"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            let did = require_delivery_uuid(sub_o[3]).map_err(with_private_share_err)?;
            transition(pool, req, &actor.id, work_id, did, "issue", false).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries", _, "cancel"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            let did = require_delivery_uuid(sub_o[3]).map_err(with_private_share_err)?;
            transition(pool, req, &actor.id, work_id, did, "cancel", false).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries", _, "accept"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            let did = require_delivery_uuid(sub_o[3]).map_err(with_private_share_err)?;
            transition(pool, req, &actor.id, work_id, did, "accept", true).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries", _, "download"]) => {
            let actor = require_pg17_actor(ctx).map_err(with_private_share_err)?;
            let work_id = require_entity_id(sub_o[1], "workId").map_err(with_private_share_err)?;
            let did = require_delivery_uuid(sub_o[3]).map_err(with_private_share_err)?;
            ops::download_delivery(state, pool, req, &actor.id, work_id, did).map(Some)
        }
        _ => Ok(None),
    }
}

fn list_deliveries(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let editable_source = req.query_first("editableSource") == Some("1");
    let rows = pg_deliveries::list_deliveries(pool, actor_id, work_id, editable_source)
        .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    let mode = ops::resolve_pg_operation_mode(pool, actor_id)?;
    let items: Vec<Value> = rows.iter().map(|r| delivery_public_dto(r, None)).collect();
    Ok(private_json(
        200,
        &json!({
            "items": items,
            "recipients": [],
            "canPrepare": false,
            "mode": mode,
        }),
    ))
}

fn transition(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
    delivery_id: &str,
    action: &str,
    require_confirmed: bool,
) -> Result<HttpResponse, ApiError> {
    let (op_id, expected_ver, digest, canon) =
        parse_action_body(req, require_confirmed).map_err(with_private_share_err)?;
    let expected_version = i32::try_from(expected_ver).map_err(|_| {
        with_private_share_err(ApiError::bad_request("expectedVersion이 올바르지 않아요."))
    })?;
    let delivery_id_lower = delivery_id.to_ascii_lowercase();
    let req_hash = canonical_sha256(&canon);
    let input = DeliveryTransitionInput {
        work_id: work_id.to_string(),
        delivery_id: delivery_id_lower.clone(),
        operation_id: op_id.to_ascii_lowercase(),
        request_hash: req_hash,
        expected_version,
        manifest_digest: digest,
    };
    let _res = match action {
        "issue" => pg_deliveries::issue_delivery(pool, actor_id, input),
        "cancel" => pg_deliveries::cancel_delivery(pool, actor_id, input),
        "accept" => pg_deliveries::accept_delivery(pool, actor_id, input),
        _ => return Err(delivery_unavailable()),
    }
    .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    let rec = pg_deliveries::get_delivery(pool, actor_id, work_id, &delivery_id_lower)
        .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    Ok(private_json(200, &delivery_public_dto(&rec, None)))
}
