#![forbid(unsafe_code)]
//! 고정 검수 공유·미리보기·승인 납품용 PG17 비공개 파생 객체(`derived`) 검증 및 권한 다이제스트 저장소.
//!
//! - `objectPath`·`providerId`는 내부 `PrivateObjectRef`로만 보관하며 HTTP 응답·오류에 절대 노출하지 않는다.
//! - 모든 읽기 경로는 `with_query_client` 비잠금 쿼리로 수행하며 런타임 DDL을 금지한다.
//! - `decidedAt`은 NestJS `pinned-share-storage.ts` 패리티를 위해 마이크로초(`.US`) UTC 포맷으로 `approvalDigest`를 계산한다.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};
use tokio_postgres::Row;

use super::capture_attestation::{
    canonical_sha256_pg, check_artifact_view_on_client, load_resolution_captures_on_client,
    validate_pin_input, CaptureSubjectPin, PageRasterMeta, VerifiedCaptureRow,
};
use super::media_assets::PrivateObjectRef;
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_user_401,
    resolve_collaboration_access, FORBIDDEN_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const CONTRACT_PRIVATE_OBJECT_V2: &str = "toonspectrum.private-object-storage.v2";
const MAX_OBJECT_KEY_BYTES: usize = 2_048;
const MAX_DELIVERY_PAGES: usize = 100;

pub(crate) const SELECT_MANAGER_DIGEST_RO_SQL: &str = r#"SELECT w."userId"::text, u.status::text, u."sessionVersion"::integer, m."userId"::text, m.role::text, m.status::text, m."invitationId"::text, m."updatedAt"::text FROM creator_work w JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE w.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;

pub(crate) const SELECT_RECIPIENT_BINDING_RO_SQL: &str = r#"SELECT w."userId"::text, u.id::text, u.name::text, u.status::text, u."sessionVersion"::integer, m."userId"::text, m.role::text, m.status::text, m."invitationId"::text, m."updatedAt"::text FROM creator_work w JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE w.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;

const SELECT_REVIEW_DECISION_US_RO_SQL: &str = r#"SELECT r.status::text, r."decidedBy"::text, to_char((r."decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM studio_review r JOIN studio_artifact a ON a.id = r."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE r.id = $1::text AND r."artifactId" = $2::text AND r."revisionId" = $3::text LIMIT 1"#;

const SELECT_OWNED_PREVIEW_OBJECTS_RO_SQL: &str = r#"SELECT b.hash::text, ref.ordinal::integer, b.size::bigint, b."mediaType"::text, b."objectKey"::text, b."encryptionMetadata", b."malwareStatus"::text, b."formatStatus"::text, obj."contractVersion"::text, obj."providerId"::text, obj.purpose::text, obj.digest::text, obj."objectPath"::text, obj."byteLength"::bigint, obj."contentType"::text FROM studio_revision_blob ref JOIN studio_blob b ON b.hash = ref."blobHash" LEFT JOIN creator_asset_storage_object obj ON obj.purpose = 'derived' AND obj.digest = 'sha256:' || b.hash AND obj.state = 'active' AND obj."deleteToken" IS NULL AND EXISTS (SELECT 1 FROM creator_work_asset_storage_reference own WHERE own."workId" = $3::text AND own.purpose = 'derived' AND own."objectDigest" = obj.digest AND own.state = 'active' AND own."deleteToken" IS NULL) WHERE ref."revisionId" = $1::text AND ref.role = 'preview' AND ref.ordinal = ANY($2::integer[]) ORDER BY ref.ordinal ASC, b.hash ASC"#;

const SELECT_WORK_CURRENT_DOC_RO_SQL: &str =
    r#"SELECT "revision"::integer, "doc" FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL LIMIT 1"#;

#[derive(Debug, Clone)]
pub struct RecipientBindingInfo {
    pub user_id: String,
    pub display_name: String,
    pub digest: String,
    pub can_receive_source: bool,
}

#[derive(Debug)]
pub struct VerifiedPreviewObject {
    pub ordinal: usize,
    pub sha256: String,
    pub byte_length: usize,
    pub media_type: String,
    pub width: u32,
    pub height: u32,
    pub object: PrivateObjectRef,
}

impl VerifiedPreviewObject {
    pub fn public_page_json(&self) -> Value {
        json!({
            "ordinal": self.ordinal,
            "sha256": self.sha256,
            "byteLength": self.byte_length,
            "mediaType": self.media_type,
            "width": self.width,
            "height": self.height,
        })
    }
}

pub struct PinnedShareCreateSource {
    pub pages: Vec<Value>,
    pub manager_digest: String,
    pub approval_digest: Option<String>,
}

pub struct ReviewPreviewBatch {
    pub subject: CaptureSubjectPin,
    pub source_server_revision: u64,
    pub source_snapshot: Value,
    pub items: Vec<VerifiedPreviewObject>,
    pub next_cursor: Option<String>,
}

pub enum ReviewPreviewBatchOutcome {
    Closed,
    VersionMismatch,
    Unavailable,
    Ready(Box<ReviewPreviewBatch>),
}

pub struct PinnedSharePageLookup<'a> {
    pub work_id: &'a str, pub created_by: &'a str, pub subject: CaptureSubjectPin,
    pub expected_manager_digest: &'a str, pub expected_approval_digest: Option<String>,
    pub is_showcase: bool, pub ordinal: usize,
}

pub struct ApprovedDeliverySource {
    pub approval_digest: String,
    pub decided_at: String,
    pub items: Vec<VerifiedPreviewObject>,
    pub source_snapshot: Value,
}

fn share_invalid_source() -> PgRwError {
    conflict(
        "studio_pinned_share_invalid-source",
        "고정 공유본의 원본 캡처를 확인할 수 없어요.",
    )
}

fn share_unavailable() -> PgRwError {
    conflict(
        "studio_pinned_share_unavailable",
        "고정 공유본의 미리보기 이미지를 확인할 수 없어요.",
    )
}

fn delivery_approval_required() -> PgRwError {
    conflict(
        "studio_review_delivery_approval_required",
        "승인 완료된 검수만 납품할 수 있어요.",
    )
}

fn delivery_source_changed() -> PgRwError {
    conflict(
        "studio_review_delivery_source_changed",
        "승인 이후 원고 또는 검수 상태가 변경되어 납품을 진행할 수 없어요.",
    )
}

fn is_preview_media_type(raw: &str) -> bool {
    matches!(raw, "image/png" | "image/jpeg" | "image/webp")
}

fn approval_digest_for_pin(pin: &CaptureSubjectPin, decided_by: &str, decided_at: &str) -> String {
    canonical_sha256_pg(&json!({
        "subject": pin,
        "decidedBy": decided_by,
        "decidedAt": decided_at,
    }))
}

pub(crate) async fn compute_manager_digest_on_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
    work_id: &str,
) -> Result<Option<String>, PgRwError> {
    let Some(row) = client
        .query_opt(SELECT_MANAGER_DIGEST_RO_SQL, &[&work_id, &actor_id])
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    let owner: String = row.try_get(0).map_err(decode_err)?;
    let user_status: String = row.try_get(1).map_err(decode_err)?;
    let session_version: i32 = row.try_get(2).map_err(decode_err)?;
    let mem_uid: Option<String> = row.try_get(3).map_err(decode_err)?;
    let mem_role: Option<String> = row.try_get(4).map_err(decode_err)?;
    let mem_status: Option<String> = row.try_get(5).map_err(decode_err)?;
    let mem_inv: Option<String> = row.try_get(6).map_err(decode_err)?;
    let mem_updated: Option<String> = row.try_get(7).map_err(decode_err)?;
    if user_status != "active"
        || !resolve_collaboration_access(actor_id, &owner, mem_role.as_deref(), mem_status.as_deref())
            .manage_members
    {
        return Ok(None);
    }
    let membership = if actor_id == owner {
        Value::Null
    } else {
        json!({
            "userId": mem_uid,
            "role": mem_role,
            "status": mem_status,
            "invitationId": mem_inv,
            "updatedAt": mem_updated,
        })
    };
    Ok(Some(canonical_sha256_pg(&json!({
        "workId": work_id,
        "actorId": actor_id,
        "owner": owner,
        "sessionVersion": session_version,
        "membership": membership,
    }))))
}

pub(crate) async fn compute_recipient_binding_on_client(
    client: &PgRwClient<'_>,
    work_id: &str,
    user_id: &str,
) -> Result<Option<RecipientBindingInfo>, PgRwError> {
    let Some(row) = client
        .query_opt(SELECT_RECIPIENT_BINDING_RO_SQL, &[&work_id, &user_id])
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    let owner: String = row.try_get(0).map_err(decode_err)?;
    let uid: String = row.try_get(1).map_err(decode_err)?;
    let name: Option<String> = row.try_get(2).map_err(decode_err)?;
    let user_status: String = row.try_get(3).map_err(decode_err)?;
    let session_version: i32 = row.try_get(4).map_err(decode_err)?;
    let mem_role: Option<String> = row.try_get(6).map_err(decode_err)?;
    let mem_status: Option<String> = row.try_get(7).map_err(decode_err)?;
    let mem_inv: Option<String> = row.try_get(8).map_err(decode_err)?;
    let mem_updated: Option<String> = row.try_get(9).map_err(decode_err)?;
    if user_status != "active" {
        return Ok(None);
    }
    if owner == uid {
        let display_name = name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Owner")
            .to_string();
        let digest = canonical_sha256_pg(&json!({
            "workId": work_id,
            "userId": uid,
            "owner": true,
            "sessionVersion": session_version,
        }));
        return Ok(Some(RecipientBindingInfo {
            user_id: uid,
            display_name,
            digest,
            can_receive_source: true,
        }));
    }
    let access = resolve_collaboration_access(&uid, &owner, mem_role.as_deref(), mem_status.as_deref());
    if mem_status.as_deref() != Some("active") || !access.view {
        return Ok(None);
    }
    let display_name = name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(uid.as_str())
        .to_string();
    let digest = canonical_sha256_pg(&json!({
        "workId": work_id,
        "userId": uid,
        "sessionVersion": session_version,
        "invitationId": mem_inv,
        "role": mem_role,
        "status": mem_status,
        "updatedAt": mem_updated,
    }));
    Ok(Some(RecipientBindingInfo {
        user_id: uid,
        display_name,
        digest,
        can_receive_source: access.edit,
    }))
}

pub fn resolve_recipient_binding_ro(
    pool: &PgRwPool,
    work_id: &str,
    user_id: &str,
) -> Result<Option<RecipientBindingInfo>, PgRwError> {
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let uid = require_id(user_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move { compute_recipient_binding_on_client(&client, &wid, &uid).await })
    })
}

pub fn check_share_manager_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
) -> Result<String, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            compute_manager_digest_on_client(&client, &actor, &wid)
                .await?
                .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))
        })
    })
}

fn verify_blob_object_row(
    row: &Row,
    raster: &PageRasterMeta,
    expected_ord: usize,
) -> Result<VerifiedPreviewObject, PgRwError> {
    let hash: String = row.try_get(0).map_err(decode_err)?;
    let ord: i32 = row.try_get(1).map_err(decode_err)?;
    let size: i64 = row.try_get(2).map_err(decode_err)?;
    let media_type: String = row.try_get(3).map_err(decode_err)?;
    let object_key: String = row.try_get(4).map_err(decode_err)?;
    let encryption: Option<Value> = row.try_get(5).map_err(decode_err)?;
    let malware: String = row.try_get(6).map_err(decode_err)?;
    let format: String = row.try_get(7).map_err(decode_err)?;
    if ord < 0 || ord as usize != expected_ord || hash != raster.sha256 {
        return Err(share_invalid_source());
    }
    if size <= 0
        || malware != "clean"
        || format != "valid"
        || encryption.is_some()
        || !is_preview_media_type(&media_type)
        || object_key.len() > MAX_OBJECT_KEY_BYTES
    {
        return Err(share_unavailable());
    }
    let obj_cv: Option<String> = row.try_get(8).map_err(decode_err)?;
    let obj_pid: Option<String> = row.try_get(9).map_err(decode_err)?;
    let obj_purpose: Option<String> = row.try_get(10).map_err(decode_err)?;
    let obj_digest: Option<String> = row.try_get(11).map_err(decode_err)?;
    let obj_path: Option<String> = row.try_get(12).map_err(decode_err)?;
    let obj_len: Option<i64> = row.try_get(13).map_err(decode_err)?;
    let obj_ct: Option<String> = row.try_get(14).map_err(decode_err)?;
    let (Some(cv), Some(pid), Some(purpose), Some(digest), Some(path), Some(olen), Some(ct)) = (
        obj_cv,
        obj_pid,
        obj_purpose,
        obj_digest,
        obj_path,
        obj_len,
        obj_ct,
    ) else {
        return Err(share_unavailable());
    };
    let expected_digest = format!("sha256:{hash}");
    let expected_path = format!("sha256/{}/{hash}", &hash[..2]);
    if cv != CONTRACT_PRIVATE_OBJECT_V2
        || purpose != "derived"
        || digest != expected_digest
        || path != expected_path
        || olen != size
        || ct != media_type
    {
        return Err(share_unavailable());
    }
    let parsed_key: Value = serde_json::from_str(&object_key).map_err(|_| share_unavailable())?;
    let Some(ko) = parsed_key.as_object() else {
        return Err(share_unavailable());
    };
    let exact_match = ko.len() == 7
        && ko.get("contractVersion").and_then(Value::as_str) == Some(cv.as_str())
        && ko.get("providerId").and_then(Value::as_str) == Some(pid.as_str())
        && ko.get("purpose").and_then(Value::as_str) == Some("derived")
        && ko.get("digest").and_then(Value::as_str) == Some(expected_digest.as_str())
        && ko.get("objectPath").and_then(Value::as_str) == Some(expected_path.as_str())
        && ko.get("byteLength").and_then(Value::as_i64) == Some(size)
        && ko.get("contentType").and_then(Value::as_str) == Some(media_type.as_str());
    if !exact_match {
        return Err(share_unavailable());
    }
    let byte_length = usize::try_from(size).map_err(|_| share_unavailable())?;
    let byte_length_i32 = i32::try_from(size).map_err(|_| share_unavailable())?;
    let width = u32::try_from(raster.width).map_err(|_| share_invalid_source())?;
    let height = u32::try_from(raster.height).map_err(|_| share_invalid_source())?;
    Ok(VerifiedPreviewObject {
        ordinal: expected_ord,
        sha256: hash,
        byte_length,
        media_type,
        width,
        height,
        object: PrivateObjectRef {
            provider_id: pid,
            purpose,
            digest,
            object_path: path,
            content_type: ct,
            byte_length: byte_length_i32,
        },
    })
}

async fn load_owned_preview_objects_on_client(
    client: &PgRwClient<'_>,
    pin: &CaptureSubjectPin,
    cap: &VerifiedCaptureRow,
    ordinals: &[usize],
) -> Result<Vec<VerifiedPreviewObject>, PgRwError> {
    if ordinals.is_empty() {
        return Ok(Vec::new());
    }
    let mut ord_i32 = Vec::with_capacity(ordinals.len());
    let mut seen = BTreeSet::new();
    for &o in ordinals {
        if !seen.insert(o) || cap.page_rasters.get(o).is_none_or(|r| r.ordinal != o) {
            return Err(share_invalid_source());
        }
        ord_i32.push(i32::try_from(o).map_err(|_| share_invalid_source())?);
    }
    let rows = client
        .query(
            SELECT_OWNED_PREVIEW_OBJECTS_RO_SQL,
            &[&pin.revision_id, &ord_i32, &pin.work_id],
        )
        .await
        .map_err(map_graph_pg_error)?;
    if rows.len() != ordinals.len() {
        return Err(share_invalid_source());
    }
    let mut by_ord = BTreeMap::new();
    for row in &rows {
        let ord: i32 = row.try_get(1).map_err(decode_err)?;
        let uord = usize::try_from(ord).map_err(|_| share_invalid_source())?;
        let raster = cap.page_rasters.get(uord).ok_or_else(share_invalid_source)?;
        let item = verify_blob_object_row(row, raster, uord)?;
        if by_ord.insert(uord, item).is_some() {
            return Err(share_invalid_source());
        }
    }
    let mut ordered = Vec::with_capacity(ordinals.len());
    for &o in ordinals {
        ordered.push(by_ord.remove(&o).ok_or_else(share_invalid_source)?);
    }
    Ok(ordered)
}

async fn read_review_decision_us_on_client(
    client: &PgRwClient<'_>,
    pin: &CaptureSubjectPin,
) -> Result<(String, Option<String>, Option<String>), PgRwError> {
    let row = client
        .query_opt(
            SELECT_REVIEW_DECISION_US_RO_SQL,
            &[&pin.review_id, &pin.artifact_id, &pin.revision_id],
        )
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(share_invalid_source)?;
    Ok((
        row.try_get(0).map_err(decode_err)?,
        row.try_get(1).map_err(decode_err)?,
        row.try_get(2).map_err(decode_err)?,
    ))
}

/// 고정 검수 공유 생성용 매니저 다이제스트·승인 다이제스트·페이지 메타를 검증한다 (`objectPath` 비노출).
pub fn load_pinned_share_create_source(
    pool: &PgRwPool,
    actor_id: &str,
    subject: CaptureSubjectPin,
    ordinals: Vec<usize>,
    require_approved: bool,
) -> Result<PinnedShareCreateSource, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pin = validate_pin_input(&subject)?;
    if ordinals.is_empty() || ordinals.len() > MAX_DELIVERY_PAGES {
        return Err(share_invalid_source());
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let manager_digest = compute_manager_digest_on_client(&client, &actor, &pin.work_id)
                .await?
                .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().find(|c| c.subject == pin) else {
                return Err(share_invalid_source());
            };
            if cap.page_rasters.is_empty() {
                return Err(share_invalid_source());
            }
            let (status, decided_by, decided_at) =
                read_review_decision_us_on_client(&client, &pin).await?;
            if status == "cancelled" {
                return Err(share_invalid_source());
            }
            let approval_digest = match (status.as_str(), decided_by, decided_at) {
                ("approved", Some(by), Some(at)) => Some(approval_digest_for_pin(&pin, &by, &at)),
                _ => None,
            };
            if require_approved && approval_digest.is_none() {
                return Err(share_invalid_source());
            }
            let objects =
                load_owned_preview_objects_on_client(&client, &pin, &cap, &ordinals).await?;
            let pages = objects
                .iter()
                .map(VerifiedPreviewObject::public_page_json)
                .collect();
            Ok(PinnedShareCreateSource {
                pages,
                manager_digest,
                approval_digest,
            })
        })
    })
}

/// 공유 게스트 조회·페이지 다운로드 전 권한/캡처/승인 다이제스트를 재검증한다.
pub fn verify_pinned_share_active_ro(
    pool: &PgRwPool,
    work_id: &str,
    created_by: &str,
    subject: CaptureSubjectPin,
    expected_manager_digest: &str,
    expected_approval_digest: Option<String>,
    is_showcase: bool,
) -> Result<(), PgRwError> {
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let creator = require_id(created_by, MAX_IDENTIFIER_CHARS)?;
    let pin = validate_pin_input(&subject)?;
    let exp_mgr = expected_manager_digest.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let mgr = compute_manager_digest_on_client(&client, &creator, &wid).await?;
            if mgr.as_deref() != Some(exp_mgr.as_str()) {
                return Err(conflict("studio_pinned_share_revoked", "공유 권한이 회수됐어요."));
            }
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            if !caps.into_iter().any(|c| c.subject == pin) {
                return Err(share_invalid_source());
            }
            let (status, decided_by, decided_at) =
                read_review_decision_us_on_client(&client, &pin).await?;
            if status == "cancelled" {
                return Err(share_invalid_source());
            }
            if is_showcase {
                let cur_approval = match (status.as_str(), decided_by, decided_at) {
                    ("approved", Some(by), Some(at)) => Some(approval_digest_for_pin(&pin, &by, &at)),
                    _ => None,
                };
                if cur_approval.is_none() || cur_approval != expected_approval_digest {
                    return Err(conflict("studio_pinned_share_revoked", "쇼케이스 승인이 해제됐어요."));
                }
            }
            Ok(())
        })
    })
}

/// 고정 검수 공유 페이지 래스터 다운로드 전용 내부 객체 참조를 검증·반환한다.
pub fn read_pinned_share_page_object(
    pool: &PgRwPool,
    lookup: PinnedSharePageLookup<'_>,
) -> Result<VerifiedPreviewObject, PgRwError> {
    let wid = require_id(lookup.work_id, MAX_IDENTIFIER_CHARS)?;
    let creator = require_id(lookup.created_by, MAX_IDENTIFIER_CHARS)?;
    let pin = validate_pin_input(&lookup.subject)?;
    let exp_mgr = lookup.expected_manager_digest.to_string();
    let expected_approval_digest = lookup.expected_approval_digest;
    let is_showcase = lookup.is_showcase;
    let ordinal = lookup.ordinal;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let mgr = compute_manager_digest_on_client(&client, &creator, &wid).await?;
            if mgr.as_deref() != Some(exp_mgr.as_str()) {
                return Err(conflict("studio_pinned_share_revoked", "공유 권한이 회수됐어요."));
            }
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().find(|c| c.subject == pin) else {
                return Err(share_invalid_source());
            };
            let (status, decided_by, decided_at) =
                read_review_decision_us_on_client(&client, &pin).await?;
            if status == "cancelled" {
                return Err(share_invalid_source());
            }
            if is_showcase {
                let cur_approval = match (status.as_str(), decided_by, decided_at) {
                    ("approved", Some(by), Some(at)) => Some(approval_digest_for_pin(&pin, &by, &at)),
                    _ => None,
                };
                if cur_approval.is_none() || cur_approval != expected_approval_digest {
                    return Err(conflict("studio_pinned_share_revoked", "쇼케이스 승인이 해제됐어요."));
                }
            }
            let mut objects =
                load_owned_preview_objects_on_client(&client, &pin, &cap, &[ordinal]).await?;
            objects.pop().ok_or_else(share_unavailable)
        })
    })
}

/// 승인 검수 납품(`prepare`/`download`)용 승인·현재 원고 일치·소유된 파생 객체를 검증한다.
pub fn load_approved_delivery_source(
    pool: &PgRwPool,
    actor_id: &str,
    subject: CaptureSubjectPin,
    ordinals: Option<Vec<usize>>,
    require_manager: bool,
) -> Result<ApprovedDeliverySource, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pin = validate_pin_input(&subject)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            if require_manager {
                if compute_manager_digest_on_client(&client, &actor, &pin.work_id)
                    .await?
                    .is_none()
                {
                    return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
                }
            } else {
                check_artifact_view_on_client(&client, &actor, &pin).await?;
            }
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().find(|c| c.subject == pin) else {
                return Err(delivery_approval_required());
            };
            if cap.page_rasters.is_empty() || cap.page_rasters.len() > MAX_DELIVERY_PAGES {
                return Err(delivery_approval_required());
            }
            let (status, decided_by, decided_at) =
                read_review_decision_us_on_client(&client, &pin)
                    .await
                    .map_err(|_| delivery_approval_required())?;
            let (Some(by), Some(at)) = (
                (status == "approved").then_some(decided_by).flatten(),
                decided_at,
            ) else {
                return Err(delivery_approval_required());
            };
            let work_row = client
                .query_opt(SELECT_WORK_CURRENT_DOC_RO_SQL, &[&pin.work_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(delivery_source_changed)?;
            let cur_rev: i32 = work_row.try_get(0).map_err(decode_err)?;
            let cur_doc: Option<Value> = work_row.try_get(1).map_err(decode_err)?;
            let doc_matches = cur_rev > 0
                && cur_rev as u64 == cap.source_server_revision
                && cur_doc
                    .as_ref()
                    .is_some_and(|d| canonical_sha256_pg(d) == pin.root_graph_hash);
            if !doc_matches {
                return Err(delivery_source_changed());
            }
            let target_ords: Vec<usize> =
                ordinals.unwrap_or_else(|| (0..cap.page_rasters.len()).collect());
            if target_ords.is_empty() || target_ords.len() > MAX_DELIVERY_PAGES {
                return Err(delivery_approval_required());
            }
            let items =
                load_owned_preview_objects_on_client(&client, &pin, &cap, &target_ords).await?;
            let approval_digest = approval_digest_for_pin(&pin, &by, &at);
            Ok(ApprovedDeliverySource {
                approval_digest,
                decided_at: at,
                items,
                source_snapshot: cap.source_snapshot,
            })
        })
    })
}

/// 완료된 불변 캡처는 검수 결정(cancelled 포함) 이후에도 현재 ACL이 유효하면 조회를 유지한다.
pub(crate) fn classify_completed_preview_capture(decision_ok: bool, cap_subject: &CaptureSubjectPin, pin: &CaptureSubjectPin) -> Option<ReviewPreviewBatchOutcome> {
    (!decision_ok || cap_subject != pin).then_some(ReviewPreviewBatchOutcome::VersionMismatch)
}

/// `GET /api/studio-project-graph/reviews/:reviewId/previews`용 ACL 선검증 + 파생 객체 참조 조회.
pub fn read_review_preview_page_objects(
    pool: &PgRwPool,
    actor_id: &str,
    subject: CaptureSubjectPin,
    cursor: Option<(usize, String)>,
    page_size: usize,
) -> Result<ReviewPreviewBatchOutcome, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pin = validate_pin_input(&subject)?;
    let limit = page_size.clamp(1, 32);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            // 스토리지 준비 여부 확인 전에 작품·아티팩트 조회 권한을 먼저 검증한다.
            check_artifact_view_on_client(&client, &actor, &pin).await?;
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().next() else {
                let row = client
                    .query_opt(
                        SELECT_REVIEW_DECISION_US_RO_SQL,
                        &[&pin.review_id, &pin.artifact_id, &pin.revision_id],
                    )
                    .await
                    .map_err(map_graph_pg_error)?;
                let Some(r) = row else {
                    return Err(PgRwError::NotFound(NOT_FOUND_MSG.to_string()));
                };
                let status: String = r.try_get(0).map_err(decode_err)?;
                return Ok(if status == "cancelled" {
                    ReviewPreviewBatchOutcome::Closed
                } else {
                    ReviewPreviewBatchOutcome::Unavailable
                });
            };
            let decision_ok = read_review_decision_us_on_client(&client, &cap.subject).await.is_ok();
            if let Some(outcome) = classify_completed_preview_capture(decision_ok, &cap.subject, &pin) {
                return Ok(outcome);
            }
            let start_idx = match cursor {
                None => 0,
                Some((ord, ref hex)) => {
                    if let Some(pos) = cap
                        .page_rasters
                        .iter()
                        .position(|p| p.ordinal == ord && p.sha256 == *hex)
                    {
                        pos + 1
                    } else {
                        cap.page_rasters
                            .iter()
                            .position(|p| p.ordinal > ord)
                            .unwrap_or(cap.page_rasters.len())
                    }
                }
            };
            let end_idx = cap.page_rasters.len().min(start_idx + limit);
            let Some(slice) = cap.page_rasters.get(start_idx..end_idx) else {
                return Ok(ReviewPreviewBatchOutcome::Unavailable);
            };
            if slice.is_empty() {
                return Ok(ReviewPreviewBatchOutcome::Unavailable);
            }
            let ordinals: Vec<usize> = slice.iter().map(|r| r.ordinal).collect();
            let items = match load_owned_preview_objects_on_client(&client, &pin, &cap, &ordinals)
                .await
            {
                Ok(v) => v,
                Err(_) => return Ok(ReviewPreviewBatchOutcome::Unavailable),
            };
            let next_cursor = if end_idx < cap.page_rasters.len() {
                items.last().map(|p| format!("{}.{}", p.ordinal, p.sha256))
            } else {
                None
            };
            Ok(ReviewPreviewBatchOutcome::Ready(Box::new(ReviewPreviewBatch {
                subject: cap.subject,
                source_server_revision: cap.source_server_revision,
                source_snapshot: cap.source_snapshot,
                items,
                next_cursor,
            })))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_capture_preview_objects_sql_hygiene() {
        for (sql, n) in [
            (SELECT_MANAGER_DIGEST_RO_SQL, 2),
            (SELECT_RECIPIENT_BINDING_RO_SQL, 2),
            (SELECT_REVIEW_DECISION_US_RO_SQL, 3),
            (SELECT_OWNED_PREVIEW_OBJECTS_RO_SQL, 3),
            (SELECT_WORK_CURRENT_DOC_RO_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(SELECT_REVIEW_DECISION_US_RO_SQL.contains("HH24:MI:SS.US"));
        assert!(SELECT_OWNED_PREVIEW_OBJECTS_RO_SQL.contains(r#"own."deleteToken" IS NULL"#));
        assert!(SELECT_OWNED_PREVIEW_OBJECTS_RO_SQL.contains(r#"obj."deleteToken" IS NULL"#));
    }
}
