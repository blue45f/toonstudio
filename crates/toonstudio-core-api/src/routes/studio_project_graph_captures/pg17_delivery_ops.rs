#![forbid(unsafe_code)]
//! PG17 승인 검수 납품(`prepare`, `download`) 검증·권리 확인·ZIP 조립 헬퍼.

use serde_json::{json, Map, Value};

use super::super::pg17::{
    build_internal_object_ref, map_pg_err, parse_json_object_no_store, with_private_share_err,
};
use super::super::review_deliveries::{
    page_path, parse_action_body, private_json, MAX_PAGES, MAX_SOURCE_BYTES,
};
use super::super::review_delivery_zip::{
    assert_review_delivery_material_rights, build_review_delivery_zip, ZipEntry,
};
use super::super::{
    apply_private_share_headers, canonical_json_string, canonical_sha256, check_exact_keys,
    err_code, is_sha256_hex, is_studio_entity_id, is_uuid, now_iso, parse_capture_subject,
    require_bounded_str, CaptureSubject,
};
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::operation_policy_logic::runtime_license_fingerprint;
use crate::pg_rw::operation_policy as pg_policy;
use crate::pg_rw::studio_project_graph::capture_attestation::CaptureSubjectPin;
use crate::pg_rw::studio_project_graph::capture_preview_objects::{
    check_share_manager_ro, load_approved_delivery_source, resolve_recipient_binding_ro,
};
use crate::pg_rw::studio_project_graph::deliveries::{
    self as pg_deliveries, DeliveryDownloadEvidence, DeliveryTransitionInput, PrepareDeliveryInput,
};
use crate::pg_rw::studio_project_graph::require_uuid_v1_to_5;
use crate::pg_rw::PgRwPool;
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

fn pin_from_subject(s: &CaptureSubject) -> CaptureSubjectPin {
    CaptureSubjectPin {
        schema_version: s.schema_version,
        work_id: s.work_id.clone(),
        project_id: s.project_id.clone(),
        artifact_id: s.artifact_id.clone(),
        review_id: s.review_id.clone(),
        revision_id: s.revision_id.clone(),
        root_graph_hash: s.root_graph_hash.clone(),
    }
}

fn delivery_err(status: u16, code: &str, msg: &str) -> ApiError {
    with_private_share_err(err_code(status, code, msg))
}

pub(super) fn resolve_pg_operation_mode(pool: &PgRwPool, actor_id: &str) -> Result<String, ApiError> {
    let fp = runtime_license_fingerprint();
    let val = pg_policy::get_public_policy(pool, actor_id, fp.as_deref(), unix_timestamp_ms())
        .map_err(|_| {
            delivery_err(
                503,
                "studio_review_delivery_unavailable",
                "운영 정책을 확인할 수 없어요.",
            )
        })?;
    let mode = val
        .get("mode")
        .and_then(Value::as_str)
        .filter(|m| matches!(*m, "free" | "paid"))
        .ok_or_else(|| {
            delivery_err(
                503,
                "studio_review_delivery_unavailable",
                "운영 모드를 확인할 수 없어요.",
            )
        })?;
    Ok(mode.to_string())
}

pub(super) fn prepare_delivery(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let obj = parse_json_object_no_store(req).map_err(with_private_share_err)?;
    check_exact_keys(
        &obj,
        &["id", "operationId", "subject", "title", "recipientUserId", "profile", "rights"],
    )
    .map_err(with_private_share_err)?;
    let raw_id = obj
        .get("id")
        .and_then(Value::as_str)
        .map(str::to_ascii_lowercase)
        .ok_or_else(|| with_private_share_err(ApiError::bad_request("id는 UUID여야 해요.")))?;
    let id = require_uuid_v1_to_5(&raw_id)
        .map_err(|_| with_private_share_err(ApiError::bad_request("id는 UUID v1~v5 형식이어야 해요.")))?;
    let op_id = obj
        .get("operationId")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .map(str::to_ascii_lowercase)
        .ok_or_else(|| with_private_share_err(ApiError::bad_request("operationId는 UUID여야 해요.")))?;
    let subject = parse_capture_subject(obj.get("subject")).map_err(with_private_share_err)?;
    let title = require_bounded_str(&obj, "title", 1, 160).map_err(with_private_share_err)?;
    let recipient_id = obj
        .get("recipientUserId")
        .and_then(Value::as_str)
        .filter(|s| is_studio_entity_id(s))
        .ok_or_else(|| with_private_share_err(ApiError::bad_request("recipientUserId 형식이 올바르지 않아요.")))?;

    let prof_obj = obj
        .get("profile")
        .and_then(Value::as_object)
        .ok_or_else(|| with_private_share_err(ApiError::bad_request("profile은 JSON 객체여야 해요.")))?;
    for k in prof_obj.keys() {
        if !matches!(
            k.as_str(),
            "contract" | "id" | "version" | "container" | "includeReadme" | "includeEditableSource"
        ) {
            return Err(with_private_share_err(ApiError::bad_request(
                "허용되지 않은 profile 필드예요.",
            )));
        }
    }
    if prof_obj.get("contract").and_then(Value::as_str)
        != Some("studio-review-delivery-profile-v1")
        || prof_obj.get("id").and_then(Value::as_str) != Some("approved-review-original-zip")
        || prof_obj.get("version").and_then(Value::as_u64) != Some(1)
        || prof_obj.get("container").and_then(Value::as_str) != Some("zip-store")
        || prof_obj.get("includeReadme").and_then(Value::as_bool) != Some(true)
    {
        return Err(with_private_share_err(ApiError::bad_request(
            "profile 계약이 올바르지 않아요.",
        )));
    }
    let include_editable = match prof_obj.get("includeEditableSource") {
        None => false,
        Some(Value::Bool(true)) => true,
        _ => {
            return Err(with_private_share_err(ApiError::bad_request(
                "includeEditableSource는 true만 허용해요.",
            )));
        }
    };
    let mut profile_clean = Map::new();
    profile_clean.insert("contract".into(), json!("studio-review-delivery-profile-v1"));
    profile_clean.insert("id".into(), json!("approved-review-original-zip"));
    profile_clean.insert("version".into(), json!(1));
    profile_clean.insert("container".into(), json!("zip-store"));
    profile_clean.insert("includeReadme".into(), json!(true));
    if include_editable {
        profile_clean.insert("includeEditableSource".into(), json!(true));
    }
    let profile_val = Value::Object(profile_clean);

    let r_obj = obj
        .get("rights")
        .and_then(Value::as_object)
        .ok_or_else(|| with_private_share_err(ApiError::bad_request("rights는 JSON 객체여야 해요.")))?;
    check_exact_keys(
        r_obj,
        &[
            "contract",
            "statementVersion",
            "mode",
            "rightsGraphDigest",
            "confirmed",
            "statement",
        ],
    )
    .map_err(with_private_share_err)?;
    if r_obj.get("contract").and_then(Value::as_str) != Some("studio-review-delivery-rights-v1")
        || r_obj.get("statementVersion").and_then(Value::as_u64) != Some(1)
        || r_obj.get("confirmed").and_then(Value::as_bool) != Some(true)
    {
        return Err(with_private_share_err(ApiError::bad_request(
            "rights 계약이 올바르지 않아요.",
        )));
    }
    let r_mode = r_obj
        .get("mode")
        .and_then(Value::as_str)
        .filter(|m| matches!(*m, "free" | "paid"))
        .ok_or_else(|| with_private_share_err(ApiError::bad_request("rights.mode가 올바르지 않아요.")))?;
    let r_digest = r_obj
        .get("rightsGraphDigest")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| with_private_share_err(ApiError::bad_request("rightsGraphDigest가 올바르지 않아요.")))?;
    let statement =
        require_bounded_str(r_obj, "statement", 1, 2_000).map_err(with_private_share_err)?;
    let rights_val = json!({
        "contract": "studio-review-delivery-rights-v1",
        "statementVersion": 1,
        "mode": r_mode,
        "rightsGraphDigest": r_digest,
        "confirmed": true,
        "statement": statement,
    });

    check_share_manager_ro(pool, actor_id, work_id).map_err(|_| {
        delivery_err(
            403,
            "studio_review_delivery_forbidden",
            "납품 준비 권한이 없어요.",
        )
    })?;
    let req_hash = canonical_sha256(&json!({
        "id": id,
        "operationId": op_id,
        "subject": subject.to_json(),
        "title": title,
        "recipientUserId": recipient_id,
        "profile": profile_val,
        "rights": rights_val,
    }));
    // 권한 확인 직후, 현재 원본·정책 검증 전에 기존 동일 작업 재생을 먼저 반환한다.
    if let Some(existing) = pg_deliveries::find_delivery_by_op_ro(pool, actor_id, work_id, &op_id, &req_hash)
        .map_err(|e| with_private_share_err(map_pg_err(e)))?
    {
        return Ok(private_json(200, &super::delivery_public_dto(&existing, None)));
    }
    if subject.work_id != work_id || recipient_id == actor_id {
        return Err(delivery_err(
            409,
            "studio_review_delivery_scope_invalid",
            "납품 대상 작품 또는 수신자가 올바르지 않아요.",
        ));
    }
    let effective_mode = resolve_pg_operation_mode(pool, actor_id)?;
    if r_mode != effective_mode {
        return Err(with_private_share_err(ApiError::conflict(
            "studio_review_delivery_mode_changed",
            "현재 운영 모드가 변경됐어요.",
            Some(json!({ "mode": effective_mode })),
        )));
    }
    let recipient = resolve_recipient_binding_ro(pool, work_id, recipient_id)
        .map_err(|e| with_private_share_err(map_pg_err(e)))?
        .ok_or_else(|| {
            delivery_err(
                409,
                "studio_review_delivery_recipient_unavailable",
                "수신자를 확인할 수 없어요.",
            )
        })?;
    if include_editable && !recipient.can_receive_source {
        return Err(delivery_err(
            409,
            "studio_review_delivery_editor_required",
            "편집 원본 전달은 편집 권한이 있는 팀원에게만 가능해요.",
        ));
    }
    let expected_rights_digest = canonical_sha256(&json!({
        "subject": subject.to_json(),
        "recipient": recipient_id,
        "mode": effective_mode,
        "statement": statement,
        "profile": profile_val,
    }));
    if r_digest != expected_rights_digest {
        return Err(delivery_err(
            409,
            "studio_review_delivery_rights_digest_invalid",
            "권리 진술 해시가 일치하지 않아요.",
        ));
    }

    let approved = load_approved_delivery_source(pool, actor_id, pin_from_subject(&subject), None, true)
        .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    assert_review_delivery_material_rights(&approved.source_snapshot, include_editable)
        .map_err(with_private_share_err)?;
    if approved.items.is_empty() || approved.items.len() > MAX_PAGES {
        return Err(delivery_err(
            409,
            "studio_review_delivery_approval_required",
            "납품 페이지 수가 허용 범위를 벗어났어요.",
        ));
    }
    let mut pages_json = Vec::with_capacity(approved.items.len());
    let mut manifest_pages = Vec::with_capacity(approved.items.len());
    let mut total_page_bytes = 0usize;
    for item in &approved.items {
        total_page_bytes = total_page_bytes.saturating_add(item.byte_length);
        pages_json.push(item.public_page_json());
        manifest_pages.push(json!({
            "ordinal": item.ordinal,
            "sha256": item.sha256,
            "byteLength": item.byte_length,
            "mediaType": item.media_type,
            "width": item.width,
            "height": item.height,
            "path": page_path(item.ordinal, &item.media_type),
        }));
    }
    if total_page_bytes > MAX_SOURCE_BYTES {
        return Err(delivery_err(
            409,
            "studio_review_delivery_size_limit",
            "납품 용량 한도를 초과했어요.",
        ));
    }
    if include_editable
        && canonical_json_string(&approved.source_snapshot)
            .len()
            .saturating_add(total_page_bytes)
            > MAX_SOURCE_BYTES
    {
        return Err(delivery_err(
            409,
            "studio_review_delivery_size_limit",
            "편집 원본 포함 용량 한도를 초과했어요.",
        ));
    }

    let source_val = json!({
        "subject": subject.to_json(),
        "approvalDigest": approved.approval_digest,
        "decidedAt": approved.decided_at,
        "pages": pages_json,
    });
    let source_hash = canonical_sha256(&source_val);
    let profile_hash = canonical_sha256(&profile_val);
    let created_at = now_iso();
    let mut manifest_map = Map::new();
    manifest_map.insert("contract".into(), json!("toonstudio.approved-review-delivery/v1"));
    manifest_map.insert("jobId".into(), json!(id));
    manifest_map.insert("title".into(), json!(title));
    manifest_map.insert("preparedAt".into(), json!(created_at));
    manifest_map.insert(
        "source".into(),
        json!({
            "reviewId": subject.review_id,
            "revisionId": subject.revision_id,
            "rootGraphHash": subject.root_graph_hash,
            "sourceDigest": source_hash,
            "approvalDigest": approved.approval_digest,
        }),
    );
    manifest_map.insert("profile".into(), profile_val.clone());
    manifest_map.insert(
        "rights".into(),
        json!({
            "contract": "studio-review-delivery-rights-v1",
            "statementVersion": 1,
            "mode": r_mode,
            "rightsGraphDigest": r_digest,
            "confirmed": true,
        }),
    );
    manifest_map.insert("pages".into(), Value::Array(manifest_pages));
    if include_editable {
        manifest_map.insert(
            "editableSource".into(),
            json!({
                "path": "source/manuscript.toonstudio-work.json",
                "sha256": subject.root_graph_hash,
            }),
        );
    }
    manifest_map.insert("totalPageBytes".into(), json!(total_page_bytes));
    manifest_map.insert("checksum".into(), json!("SHA-256"));
    let manifest_val = Value::Object(manifest_map);
    let manifest_hash = canonical_sha256(&manifest_val);

    let (_rec, _replayed) = pg_deliveries::prepare_delivery(
        pool,
        actor_id,
        PrepareDeliveryInput {
            id,
            work_id: work_id.to_string(),
            review_id: subject.review_id,
            recipient_user_id: recipient_id.to_string(),
            operation_id: op_id,
            request_hash: req_hash,
            source: source_val,
            source_hash,
            profile: profile_val,
            profile_hash,
            rights: rights_val,
            manifest: manifest_val,
            manifest_hash,
            recipient_binding_hash: recipient.digest,
        },
    )
    .map_err(|e| with_private_share_err(map_pg_err(e)))?;

    let dto = super::delivery_public_dto(&_rec, Some(recipient.display_name.as_str()));
    Ok(private_json(200, &dto))
}

#[allow(clippy::too_many_arguments)]
fn validate_download_precondition(
    row_version: i32,
    expected_version: i32,
    row_manifest_digest: &str,
    digest: &str,
    row_state: &str,
    is_manager: bool,
    current_recipient: bool,
    replayed: bool,
) -> Result<(), ApiError> {
    let version_mismatch = !replayed && row_version != expected_version;
    if version_mismatch
        || row_manifest_digest != digest
        || row_state == "cancelled"
        || (!is_manager
            && !(current_recipient && matches!(row_state, "issued" | "delivered" | "accepted")))
    {
        return Err(delivery_err(
            409,
            "studio_review_delivery_conflict",
            "다운로드할 수 없는 납품 상태예요.",
        ));
    }
    Ok(())
}

pub(super) fn download_delivery(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
    delivery_id: &str,
) -> Result<HttpResponse, ApiError> {
    let (op_id, expected_ver, digest, canon) =
        parse_action_body(req, false).map_err(with_private_share_err)?;
    let expected_version = i32::try_from(expected_ver).map_err(|_| {
        with_private_share_err(ApiError::bad_request("expectedVersion이 올바르지 않아요."))
    })?;
    let did_lower = delivery_id.to_ascii_lowercase();
    let op_lower = op_id.to_ascii_lowercase();
    let req_hash = canonical_sha256(&canon);

    let access = pg_deliveries::get_delivery_for_download_ro(pool, actor_id, work_id, &did_lower)
        .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    let row = &access.record;
    let replayed = pg_deliveries::find_delivery_event_replay_ro(
        pool,
        actor_id,
        &did_lower,
        &op_lower,
        &req_hash,
    )
    .map_err(|e| with_private_share_err(map_pg_err(e)))?
    .is_some();
    validate_download_precondition(
        row.version,
        expected_version,
        &row.manifest_digest,
        &digest,
        row.state.as_str(),
        access.is_manager,
        access.current_recipient,
        replayed,
    )?;
    let subject = parse_capture_subject(row.source.get("subject")).map_err(|_| {
        delivery_err(
            409,
            "studio_review_delivery_source_changed",
            "납품 원본 형식이 올바르지 않아요.",
        )
    })?;
    let include_editable = row
        .profile
        .get("includeEditableSource")
        .and_then(Value::as_bool)
        == Some(true);
    if include_editable && !access.recipient_can_receive_source {
        return Err(delivery_err(
            409,
            "studio_review_delivery_editor_required",
            "수신자의 편집 권한이 변경됐어요.",
        ));
    }
    let stored_pages = row
        .source
        .get("pages")
        .and_then(Value::as_array)
        .ok_or_else(|| {
            delivery_err(
                409,
                "studio_review_delivery_source_changed",
                "납품 페이지 목록이 올바르지 않아요.",
            )
        })?;
    let ordinals: Vec<usize> = stored_pages
        .iter()
        .filter_map(|p| p.get("ordinal").and_then(Value::as_u64).map(|o| o as usize))
        .collect();
    if ordinals.len() != stored_pages.len() || ordinals.is_empty() || ordinals.len() > MAX_PAGES {
        return Err(delivery_err(
            409,
            "studio_review_delivery_source_changed",
            "납품 페이지 목록이 올바르지 않아요.",
        ));
    }

    let approved = load_approved_delivery_source(
        pool,
        actor_id,
        pin_from_subject(&subject),
        Some(ordinals),
        false,
    )
    .map_err(|e| with_private_share_err(map_pg_err(e)))?;
    let pages_now: Vec<Value> = approved
        .items
        .iter()
        .map(|i| i.public_page_json())
        .collect();
    if row.source.get("approvalDigest").and_then(Value::as_str)
        != Some(approved.approval_digest.as_str())
        || row.source.get("decidedAt").and_then(Value::as_str)
            != Some(approved.decided_at.as_str())
        || canonical_sha256(&row.source) != row.source_digest
        || canonical_json_string(&Value::Array(pages_now))
            != canonical_json_string(&row.source["pages"])
    {
        return Err(delivery_err(
            409,
            "studio_review_delivery_source_changed",
            "승인 원본이 변경됐어요.",
        ));
    }
    assert_review_delivery_material_rights(&approved.source_snapshot, include_editable)
        .map_err(with_private_share_err)?;

    let storage = CaptureStorageBackend::from_env()
        .filter(|b| b.provider_id_for("derived").is_some())
        .ok_or_else(|| {
            delivery_err(
                503,
                "studio_review_delivery_unavailable",
                "납품 저장소를 사용할 수 없어요.",
            )
        })?;
    let mut page_blobs: Vec<Vec<u8>> = Vec::with_capacity(approved.items.len());
    let mut total_bytes = 0usize;
    for item in &approved.items {
        let internal_ref = build_internal_object_ref(&item.object);
        let bytes = storage
            .fetch_signed_object(
                state,
                &internal_ref,
                &item.media_type,
                item.byte_length,
                &item.sha256,
                MAX_SOURCE_BYTES,
            )
            .map_err(|_| {
                delivery_err(
                    503,
                    "studio_review_delivery_unavailable",
                    "승인 페이지 이미지를 읽지 못했어요.",
                )
            })?;
        total_bytes = total_bytes.saturating_add(bytes.len());
        if total_bytes > MAX_SOURCE_BYTES {
            return Err(delivery_err(
                503,
                "studio_review_delivery_unavailable",
                "납품 크기 한도를 초과했어요.",
            ));
        }
        page_blobs.push(bytes);
    }

    let editable_bytes: Option<Vec<u8>> = if include_editable {
        let raw = canonical_json_string(&approved.source_snapshot).into_bytes();
        let expected_sha = row
            .manifest
            .get("editableSource")
            .and_then(|e| e.get("sha256"))
            .and_then(Value::as_str)
            .unwrap_or("");
        if sha256_hex(&raw) != expected_sha
            || total_bytes.saturating_add(raw.len()) > MAX_SOURCE_BYTES
        {
            return Err(delivery_err(
                503,
                "studio_review_delivery_unavailable",
                "편집 원본 해시가 일치하지 않아요.",
            ));
        }
        Some(raw)
    } else {
        None
    };

    let manifest_bytes = format!("{}\n", canonical_json_string(&row.manifest)).into_bytes();
    let readme_bytes: &[u8] = if editable_bytes.is_some() {
        "승인 당시의 서버 원고를 source/manuscript.toonstudio-work.json에 담았습니다. 외부 소재는 원본 작품에서 참조합니다. 원고와 PNG의 SHA-256은 manifest.json에서 확인할 수 있습니다.\n".as_bytes()
    } else {
        b"ToonStudio approved review delivery\nOriginal approved review image bytes with SHA-256 checksums.\nThis receipt is not publication, editable source, DRM, or legal certification.\n"
    };

    let mut entries: Vec<ZipEntry<'_>> = Vec::with_capacity(3 + approved.items.len());
    entries.push(ZipEntry {
        path: "manifest.json".into(),
        bytes: &manifest_bytes,
    });
    if let Some(ref eb) = editable_bytes {
        entries.push(ZipEntry {
            path: "source/manuscript.toonstudio-work.json".into(),
            bytes: eb,
        });
    }
    entries.push(ZipEntry {
        path: "README.txt".into(),
        bytes: readme_bytes,
    });
    for (idx, item) in approved.items.iter().enumerate() {
        entries.push(ZipEntry {
            path: page_path(item.ordinal, &item.media_type),
            bytes: &page_blobs[idx],
        });
    }
    let archive = build_review_delivery_zip(&entries).map_err(with_private_share_err)?;
    let archive_byte_length = i32::try_from(archive.bytes.len()).map_err(|_| {
        delivery_err(
            503,
            "studio_review_delivery_unavailable",
            "납품 아카이브 크기가 한도를 초과했어요.",
        )
    })?;
    pg_deliveries::record_delivery_download(
        pool,
        actor_id,
        DeliveryTransitionInput {
            work_id: work_id.to_string(),
            delivery_id: did_lower.clone(),
            operation_id: op_lower,
            request_hash: req_hash,
            expected_version,
            manifest_digest: digest,
        },
        DeliveryDownloadEvidence {
            archive_sha256: archive.sha256,
            archive_byte_length,
        },
    )
    .map_err(|e| with_private_share_err(map_pg_err(e)))?;

    let mut res = HttpResponse::text(200, "application/zip", archive.bytes);
    apply_private_share_headers(&mut res);
    res.set_header(
        "Content-Disposition",
        &format!("attachment; filename=\"toonstudio-approved-delivery-{did_lower}.zip\""),
    );
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_precondition_allows_replayed_issued_to_delivered_retry_only_when_still_valid() {
        let digest = "a".repeat(64);
        let other_digest = "b".repeat(64);
        // First download moved issued (v1) -> delivered (v2); replay with original expectedVersion=1 succeeds.
        assert!(validate_download_precondition(2, 1, &digest, &digest, "delivered", false, true, true).is_ok());
        // Non-replayed stale expectedVersion still fails with 409.
        let stale = validate_download_precondition(2, 1, &digest, &digest, "delivered", false, true, false).unwrap_err();
        assert_eq!(stale.status, 409);
        assert_eq!(stale.body.get("code").and_then(Value::as_str), Some("studio_review_delivery_conflict"));
        // Even on replay, cancelled state, manifest mismatch, and revoked recipient stay rejected.
        for bad in [
            validate_download_precondition(2, 1, &digest, &digest, "cancelled", true, false, true),
            validate_download_precondition(2, 1, &digest, &other_digest, "delivered", false, true, true),
            validate_download_precondition(2, 1, &digest, &digest, "delivered", false, false, true),
        ] {
            let err = bad.unwrap_err();
            assert_eq!(err.status, 409);
            assert_eq!(err.body.get("code").and_then(Value::as_str), Some("studio_review_delivery_conflict"));
        }
    }
}
