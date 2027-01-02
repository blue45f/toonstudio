#![forbid(unsafe_code)]
//! 고정 검수 공유·미리보기·승인 납품용 PG17 비공개 파생 객체(`derived`) 검증 및 권한 다이제스트 저장소.
//!
//! - `objectPath`·`providerId`는 내부 `PrivateObjectRef`로만 보관하며 HTTP 응답·오류에 절대 노출하지 않는다.
//! - 모든 읽기 경로는 `with_query_client` 비잠금 쿼리로 수행하며 런타임 DDL을 금지한다.
//! - `decidedAt`은 NestJS `pinned-share-storage.ts` 패리티를 위해 마이크로초(`.US`) UTC 포맷으로 `approvalDigest`를 계산한다.

mod digest_binding;
mod share_and_delivery;

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};
use tokio_postgres::Row;

use super::capture_attestation::{canonical_sha256_pg, CaptureSubjectPin, PageRasterMeta, VerifiedCaptureRow};
use super::media_assets::PrivateObjectRef;
use super::{conflict, decode_err, map_graph_pg_error};
use crate::pg_rw::{PgRwClient, PgRwError};

pub(crate) use digest_binding::compute_recipient_binding_on_client;
pub use digest_binding::{check_share_manager_ro, resolve_recipient_binding_ro};
#[cfg(test)]
pub(crate) use share_and_delivery::classify_completed_preview_capture;
pub use share_and_delivery::{
    load_approved_delivery_source, load_pinned_share_create_source, read_pinned_share_page_object,
    read_review_preview_page_objects, verify_pinned_share_active_ro,
};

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
