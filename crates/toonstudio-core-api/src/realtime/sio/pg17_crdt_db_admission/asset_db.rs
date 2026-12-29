#![forbid(unsafe_code)]
//! 래스터 타일 자산(`creator_work_raster_asset`), 작품 소재(`creator_work_asset`) 및
//! R8 그레인 PNG 트랜잭션 DB admission 검증.
//!
//! - 정본 계약:
//!   - `STUDIO_RASTER_ASSET_ADMISSION` == `"verified-renderer-handoff-v1"`
//!   - `STUDIO_WORK_ASSET_ADMISSION` == `"enable-immutable-readonly-work-assets-v1"`
//! - `creator_work_asset`에는 `deletedAt` 열이 없으며(`0007`), 삭제된 행은 물리 제거 +
//!   `creator_work_asset_tombstone`으로 관리된다.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::Value;

use crate::crypto::sha256_hex;
use crate::pg_rw::creator::work_asset_contract::{
    is_admission_opted_in as is_work_asset_opted_in, is_exact_asset_id, is_valid_element_type,
    WORK_ASSET_ADMISSION_ENV, WORK_ASSET_MAX_ASSETS_PER_WORK, WORK_ASSET_MAX_IMAGE_DECODED_BYTES,
};
use crate::pg_rw::studio_live::is_lowercase_hex_64;
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YVal};
use crate::realtime::sio::pg17_crdt_root_schema::primitives::{
    is_bounded_studio_crdt_id, is_exact_json_object, is_safe_integer_val,
};
use crate::realtime::sio::pg17_crdt_root_schema::scene_work_asset::{
    snapshot_studio_work_asset_references, StudioWorkAssetReference,
};
use crate::realtime::yjs_protocol_v1::YjsUpdate;
use crate::routes::studio_raster_asset::is_admission_opted_in as is_raster_asset_opted_in;
use crate::routes::studio_raster_asset::multipart::STUDIO_RASTER_ASSET_MAX_BYTES;
use crate::routes::studio_raster_asset::pg17_repo::resolve_access;
use crate::routes::studio_raster_asset::png_validate::{
    STUDIO_RASTER_ASSET_MAX_AXIS, STUDIO_RASTER_ASSET_MEDIA_TYPE,
};

use super::r8_png_decode::{
    verify_r8_grain_png_hash, R8Channel, ZeroizeBuf,
    STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_DECODED_BYTES,
    STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_ENCODED_BYTES, STUDIO_R8_GRAIN_MAX_DIMENSION,
};
use super::AppendedRasterAssetCheck;

pub(crate) const STUDIO_RASTER_ASSET_ADMISSION_ENV: &str = "STUDIO_RASTER_ASSET_ADMISSION";
pub(crate) const STUDIO_RASTER_ASSET_MAX_REFERENCES_PER_VALIDATION: usize = 256;

const SELECT_WORK_OWNER_SQL: &str =
    r#"SELECT "userId"::text FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1"#;
const SELECT_COLLAB_SQL: &str =
    r#"SELECT "userId"::text, "role"::text, "status"::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text LIMIT 1"#;
const SELECT_RASTER_ASSETS_IN_SQL: &str = r#"SELECT "assetId"::text, "sha256"::text, "byteLength"::int4, "mediaType"::text, "width"::int4, "height"::int4 FROM public."creator_work_raster_asset" WHERE "workId" = $1::text AND "assetId" = ANY($2::text[])"#;
const SELECT_WORK_ASSET_TYPES_IN_SQL: &str = r#"SELECT "assetId"::text, "elementType"::text FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = ANY($2::text[])"#;
const SELECT_WORK_ASSET_META_IN_SQL: &str = r#"SELECT "assetId"::text, "elementType"::text, "mimeType"::text, "descriptor", "byteSize"::int4, "sha256"::text, "intrinsicWidth"::int4, "intrinsicHeight"::int4, "decodedRgbaBytes"::int4 FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = ANY($2::text[])"#;
const SELECT_WORK_ASSET_PAYLOAD_SQL: &str = r#"SELECT "payload" FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct R8GrainSourceSpec {
    pub asset_id: String,
    pub encoded_sha256_hex: String,
    pub decoded_sha256_hex: String,
    pub byte_length: u64,
    pub width: u32,
    pub height: u32,
    pub channel: R8Channel,
}

#[derive(Debug, Default)]
pub(crate) struct R8GrainCrdtSnapshot {
    pub by_asset_id: BTreeMap<String, R8GrainSourceSpec>,
    pub has_conflict: bool,
}

pub(crate) fn is_raster_asset_admission_enabled(raw: Option<&str>) -> bool {
    is_raster_asset_opted_in(raw)
}

pub(crate) fn is_work_asset_admission_enabled(raw: Option<&str>) -> bool {
    is_work_asset_opted_in(raw)
}

fn is_valid_r8_asset_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    !b.is_empty()
        && b.len() <= 160
        && raw.trim() == raw
        && b[0].is_ascii_alphanumeric()
        && !matches!(raw, "__proto__" | "constructor" | "prototype")
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'-'))
}

fn parse_r8_sha256_hex(raw: &str) -> Option<String> {
    let hex = if raw.len() == 71 && raw[..7].eq_ignore_ascii_case("sha256:") {
        &raw[7..]
    } else if raw.len() == 64 {
        raw
    } else {
        return None;
    };
    (hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())).then(|| hex.to_ascii_lowercase())
}

fn parse_r8_grain_source_yval(val: &YVal) -> Option<R8GrainSourceSpec> {
    is_exact_json_object(val, &["kind", "asset"])?;
    if val.obj_get("kind")?.as_str()? != "r8-texture-v1" {
        return None;
    }
    let asset = val.obj_get("asset")?;
    is_exact_json_object(
        asset,
        &[
            "assetId",
            "encodedSha256",
            "decodedSha256",
            "byteLength",
            "mediaType",
            "width",
            "height",
            "channel",
            "encoding",
        ],
    )?;
    let asset_id = asset.obj_get("assetId")?.as_str()?;
    if !is_valid_r8_asset_id(asset_id) {
        return None;
    }
    let encoded_sha256_hex = parse_r8_sha256_hex(asset.obj_get("encodedSha256")?.as_str()?)?;
    let decoded_sha256_hex = parse_r8_sha256_hex(asset.obj_get("decodedSha256")?.as_str()?)?;
    let byte_length = u64::try_from(asset.obj_get("byteLength").and_then(is_safe_integer_val)?).ok()?;
    let width = u32::try_from(asset.obj_get("width").and_then(is_safe_integer_val)?).ok()?;
    let height = u32::try_from(asset.obj_get("height").and_then(is_safe_integer_val)?).ok()?;
    let channel = R8Channel::parse(asset.obj_get("channel")?.as_str()?)?;
    if byte_length == 0
        || byte_length > STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_ENCODED_BYTES as u64
        || width == 0
        || height == 0
        || width > STUDIO_R8_GRAIN_MAX_DIMENSION
        || height > STUDIO_R8_GRAIN_MAX_DIMENSION
        || u64::from(width) * u64::from(height)
            > STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_DECODED_BYTES as u64
        || asset.obj_get("mediaType")?.as_str()? != "image/png"
        || asset.obj_get("encoding")?.as_str()? != "r8-unorm"
    {
        return None;
    }
    Some(R8GrainSourceSpec {
        asset_id: asset_id.to_owned(),
        encoded_sha256_hex,
        decoded_sha256_hex,
        byte_length,
        width,
        height,
        channel,
    })
}

pub(crate) fn snapshot_r8_grain_sources(doc: &MaterializedDoc) -> R8GrainCrdtSnapshot {
    let mut snap = R8GrainCrdtSnapshot::default();
    let Some(Some(strokes)) = doc.get_map_root("strokes") else {
        return snap;
    };
    for (stroke_id, val) in strokes.iter() {
        if !is_bounded_studio_crdt_id(stroke_id) {
            continue;
        }
        let Some(stroke_map) = val.as_ymap().and_then(|id| doc.get_nested_map(id)) else {
            continue;
        };
        let Some(source) = stroke_map
            .get("brushDynamics")
            .and_then(|bd| bd.obj_get("grain"))
            .and_then(|g| g.obj_get("source"))
            .and_then(parse_r8_grain_source_yval)
        else {
            continue;
        };
        if let Some(existing) = snap.by_asset_id.get(&source.asset_id) {
            if existing != &source {
                snap.has_conflict = true;
            }
            continue;
        }
        snap.by_asset_id.insert(source.asset_id.clone(), source);
    }
    snap
}

/// R8 그레인 검증 전 총 인코딩·디코딩 바이트 및 자산 수 예산을 선제 검증한다.
pub(crate) fn validate_r8_source_budget(
    sources: &[R8GrainSourceSpec],
    max_total_encoded_bytes: usize,
    max_total_decoded_bytes: usize,
) -> Result<(), CrdtStoreError> {
    let enc_cap = max_total_encoded_bytes.min(STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_ENCODED_BYTES);
    let dec_cap = max_total_decoded_bytes.min(STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_DECODED_BYTES);
    if enc_cap == 0 || dec_cap == 0 || sources.len() > WORK_ASSET_MAX_ASSETS_PER_WORK {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let mut seen = BTreeSet::new();
    let mut total_encoded = 0u64;
    let mut total_decoded = 0u64;
    for src in sources {
        if !seen.insert(src.asset_id.as_str()) {
            return Err(CrdtStoreError::InvalidPayload);
        }
        let pixels = u64::from(src.width)
            .checked_mul(u64::from(src.height))
            .ok_or(CrdtStoreError::InvalidPayload)?;
        let rgba_bytes = pixels
            .checked_mul(4)
            .ok_or(CrdtStoreError::InvalidPayload)?;
        if rgba_bytes > WORK_ASSET_MAX_IMAGE_DECODED_BYTES {
            return Err(CrdtStoreError::InvalidPayload);
        }
        total_encoded = total_encoded
            .checked_add(src.byte_length)
            .filter(|&n| n <= enc_cap as u64)
            .ok_or(CrdtStoreError::InvalidPayload)?;
        total_decoded = total_decoded
            .checked_add(pixels)
            .filter(|&n| n <= dec_cap as u64)
            .ok_or(CrdtStoreError::InvalidPayload)?;
    }
    Ok(())
}

async fn require_actor_edit_access_tx(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    work_id: &str,
    allow_scoped_view: bool,
) -> Result<(), CrdtStoreError> {
    let Some(work_row) = tx
        .query_opt(SELECT_WORK_OWNER_SQL, &[&work_id])
        .await
        .map_err(|_| CrdtStoreError::InvalidPayload)?
    else {
        return Err(CrdtStoreError::InvalidPayload);
    };
    let owner_user_id: String = work_row
        .try_get(0)
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    let (can_view, can_edit) = if actor_user_id == owner_user_id {
        (true, true)
    } else {
        match tx
            .query_opt(SELECT_COLLAB_SQL, &[&work_id, &actor_user_id])
            .await
            .map_err(|_| CrdtStoreError::InvalidPayload)?
        {
            Some(row) => {
                let uid: String = row.try_get(0).map_err(|_| CrdtStoreError::InvalidPayload)?;
                let role: String = row.try_get(1).map_err(|_| CrdtStoreError::InvalidPayload)?;
                let status: String = row.try_get(2).map_err(|_| CrdtStoreError::InvalidPayload)?;
                resolve_access(
                    actor_user_id,
                    &owner_user_id,
                    Some(&uid),
                    Some(&role),
                    Some(&status),
                )
            }
            None => (false, false),
        }
    };
    if if allow_scoped_view { !can_view } else { !can_edit } {
        return Err(CrdtStoreError::InvalidPayload);
    }
    Ok(())
}

fn validate_raster_asset_check_fields(item: &AppendedRasterAssetCheck) -> bool {
    is_lowercase_hex_64(&item.asset_id)
        && item.asset_id == item.sha256
        && item.media_type == STUDIO_RASTER_ASSET_MEDIA_TYPE
        && (1..=STUDIO_RASTER_ASSET_MAX_BYTES as i32).contains(&item.byte_length)
        && (1..=STUDIO_RASTER_ASSET_MAX_AXIS as i32).contains(&item.width)
        && (1..=STUDIO_RASTER_ASSET_MAX_AXIS as i32).contains(&item.height)
}

/// 신규 추가된 래스터 자산 참조를 `creator_work_raster_asset`과 정확히 대조한다.
pub(crate) async fn verify_appended_raster_assets_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    actor_user_id: &str,
    appended: &[AppendedRasterAssetCheck],
    allow_scoped_view: bool,
) -> Result<(), CrdtStoreError> {
    if appended.is_empty() {
        return Ok(());
    }
    let env_val = std::env::var(STUDIO_RASTER_ASSET_ADMISSION_ENV).ok();
    if !is_raster_asset_admission_enabled(env_val.as_deref()) {
        return Err(CrdtStoreError::InvalidPayload);
    }
    if appended.len() > STUDIO_RASTER_ASSET_MAX_REFERENCES_PER_VALIDATION {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let mut expected: BTreeMap<&str, &AppendedRasterAssetCheck> = BTreeMap::new();
    for item in appended {
        if !validate_raster_asset_check_fields(item) {
            return Err(CrdtStoreError::InvalidPayload);
        }
        if let Some(prev) = expected.get(item.asset_id.as_str()) {
            if *prev != item {
                return Err(CrdtStoreError::InvalidPayload);
            }
        } else {
            expected.insert(item.asset_id.as_str(), item);
        }
    }

    require_actor_edit_access_tx(tx, actor_user_id, work_id, allow_scoped_view).await?;
    let asset_ids: Vec<String> = expected.keys().map(|s| (*s).to_owned()).collect();
    let rows = tx
        .query(SELECT_RASTER_ASSETS_IN_SQL, &[&work_id, &asset_ids])
        .await
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    let mut stored: BTreeMap<String, AppendedRasterAssetCheck> = BTreeMap::new();
    for row in &rows {
        let entry = AppendedRasterAssetCheck {
            asset_id: row.try_get(0).map_err(|_| CrdtStoreError::InvalidPayload)?,
            sha256: row.try_get(1).map_err(|_| CrdtStoreError::InvalidPayload)?,
            byte_length: row.try_get(2).map_err(|_| CrdtStoreError::InvalidPayload)?,
            media_type: row.try_get(3).map_err(|_| CrdtStoreError::InvalidPayload)?,
            width: row.try_get(4).map_err(|_| CrdtStoreError::InvalidPayload)?,
            height: row.try_get(5).map_err(|_| CrdtStoreError::InvalidPayload)?,
        };
        stored.insert(entry.asset_id.clone(), entry);
    }
    for (aid, exp) in &expected {
        let Some(actual) = stored.get(*aid) else {
            return Err(CrdtStoreError::InvalidPayload);
        };
        if actual != *exp {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }
    Ok(())
}

async fn verify_work_asset_refs_in_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    refs: &[StudioWorkAssetReference],
) -> Result<(), CrdtStoreError> {
    if refs.len() > WORK_ASSET_MAX_ASSETS_PER_WORK {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let mut expected: BTreeMap<&str, &str> = BTreeMap::new();
    for item in refs {
        if !is_exact_asset_id(&item.asset_id) || !is_valid_element_type(&item.element_type) {
            return Err(CrdtStoreError::InvalidPayload);
        }
        if let Some(prev_type) = expected.get(item.asset_id.as_str()) {
            if *prev_type != item.element_type.as_str() {
                return Err(CrdtStoreError::InvalidPayload);
            }
        } else {
            expected.insert(item.asset_id.as_str(), item.element_type.as_str());
        }
    }
    let asset_ids: Vec<String> = expected.keys().map(|s| (*s).to_owned()).collect();
    let rows = tx
        .query(SELECT_WORK_ASSET_TYPES_IN_SQL, &[&work_id, &asset_ids])
        .await
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    let mut stored: BTreeMap<String, String> = BTreeMap::new();
    for row in &rows {
        let aid: String = row.try_get(0).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let etype: String = row.try_get(1).map_err(|_| CrdtStoreError::InvalidPayload)?;
        stored.insert(aid, etype);
    }
    for (aid, etype) in &expected {
        if stored.get(*aid).map(String::as_str) != Some(*etype) {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }
    Ok(())
}

async fn verify_r8_grain_sources_in_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    sources: &[R8GrainSourceSpec],
) -> Result<(), CrdtStoreError> {
    validate_r8_source_budget(
        sources,
        STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_ENCODED_BYTES,
        STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_DECODED_BYTES,
    )?;
    let asset_ids: Vec<String> = sources.iter().map(|s| s.asset_id.clone()).collect();
    // 1단계: 메타데이터만 선조회해 예산·계약 불일치 시 대용량 bytea를 절대 읽지 않는다.
    let meta_rows = tx
        .query(SELECT_WORK_ASSET_META_IN_SQL, &[&work_id, &asset_ids])
        .await
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
    if meta_rows.len() != sources.len() {
        return Err(CrdtStoreError::InvalidPayload);
    }
    let mut by_id: BTreeMap<String, &tokio_postgres::Row> = BTreeMap::new();
    for row in &meta_rows {
        let aid: String = row.try_get(0).map_err(|_| CrdtStoreError::InvalidPayload)?;
        if by_id.insert(aid, row).is_some() {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }
    for src in sources {
        let Some(row) = by_id.get(&src.asset_id) else {
            return Err(CrdtStoreError::InvalidPayload);
        };
        let element_type: String = row.try_get(1).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let mime_type: String = row.try_get(2).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let descriptor: Value = row.try_get(3).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let byte_size: i32 = row.try_get(4).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let sha256: String = row.try_get(5).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let intrinsic_w: Option<i32> = row.try_get(6).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let intrinsic_h: Option<i32> = row.try_get(7).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let decoded_rgba: Option<i32> =
            row.try_get(8).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let expected_rgba = u64::from(src.width) * u64::from(src.height) * 4;
        let desc_id = descriptor.pointer("/element/id").and_then(Value::as_str);
        let desc_type = descriptor.pointer("/element/type").and_then(Value::as_str);
        let meta_ok = element_type == "image"
            && desc_id == Some(src.asset_id.as_str())
            && desc_type == Some("image")
            && mime_type == "image/png"
            && u64::try_from(byte_size).ok() == Some(src.byte_length)
            && sha256 == src.encoded_sha256_hex
            && intrinsic_w.and_then(|v| u32::try_from(v).ok()) == Some(src.width)
            && intrinsic_h.and_then(|v| u32::try_from(v).ok()) == Some(src.height)
            && decoded_rgba.and_then(|v| u64::try_from(v).ok()) == Some(expected_rgba);
        if !meta_ok {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }

    // 2단계: payload를 1건씩 직렬 조회·해시·디코드하고 즉시 0으로 소거한다.
    for src in sources {
        let Some(row) = tx
            .query_opt(SELECT_WORK_ASSET_PAYLOAD_SQL, &[&work_id, &src.asset_id])
            .await
            .map_err(|_| CrdtStoreError::InvalidPayload)?
        else {
            return Err(CrdtStoreError::InvalidPayload);
        };
        let raw_bytes: Vec<u8> = row.try_get(0).map_err(|_| CrdtStoreError::InvalidPayload)?;
        let payload = ZeroizeBuf::new(raw_bytes);
        if (payload.as_slice().len() as u64) != src.byte_length
            || sha256_hex(payload.as_slice()) != src.encoded_sha256_hex
        {
            return Err(CrdtStoreError::InvalidPayload);
        }
        verify_r8_grain_png_hash(
            payload.as_slice(),
            src.width,
            src.height,
            src.channel,
            &src.decoded_sha256_hex,
        )
        .map_err(|_| CrdtStoreError::InvalidPayload)?;
        drop(payload);
    }
    Ok(())
}

/// 신규 추가된 작품 소재 참조 및 R8 그레인 참조를 단일 트랜잭션에서 검증한다.
pub(crate) async fn verify_appended_work_assets_and_r8_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    actor_user_id: &str,
    before: &YjsUpdate,
    merged: &YjsUpdate,
    allow_scoped_view: bool,
) -> Result<(), CrdtStoreError> {
    let before_doc =
        MaterializedDoc::from_update(before).map_err(|_| CrdtStoreError::StorageCorruption)?;
    let merged_doc =
        MaterializedDoc::from_update(merged).map_err(|_| CrdtStoreError::InvalidPayload)?;

    let before_work = snapshot_studio_work_asset_references(&before_doc);
    let merged_work = snapshot_studio_work_asset_references(&merged_doc);
    let before_r8 = snapshot_r8_grain_sources(&before_doc);
    let merged_r8 = snapshot_r8_grain_sources(&merged_doc);
    if merged_r8.has_conflict {
        return Err(CrdtStoreError::InvalidPayload);
    }
    for (aid, prev_src) in &before_r8.by_asset_id {
        if merged_r8.by_asset_id.get(aid) != Some(prev_src) {
            return Err(CrdtStoreError::InvalidPayload);
        }
    }

    // 작품 소재 + R8 그레인 결합 내구성 자산 ID 상한(250건) 강제.
    let mut combined_ids: BTreeSet<&str> = BTreeSet::new();
    for r in merged_work.admitted_references.values() {
        combined_ids.insert(r.asset_id.as_str());
    }
    for aid in merged_r8.by_asset_id.keys() {
        combined_ids.insert(aid.as_str());
    }
    if combined_ids.len() > WORK_ASSET_MAX_ASSETS_PER_WORK {
        return Err(CrdtStoreError::InvalidPayload);
    }

    let appended_work: Vec<StudioWorkAssetReference> = merged_work
        .admitted_references
        .iter()
        .filter(|(key, _)| !before_work.admitted_references.contains_key(*key))
        .map(|(_, r)| r.clone())
        .collect();
    let appended_r8: Vec<R8GrainSourceSpec> = merged_r8
        .by_asset_id
        .iter()
        .filter(|(aid, _)| !before_r8.by_asset_id.contains_key(*aid))
        .map(|(_, src)| src.clone())
        .collect();

    if appended_work.is_empty() && appended_r8.is_empty() {
        return Ok(());
    }

    let env_val = std::env::var(WORK_ASSET_ADMISSION_ENV).ok();
    if !is_work_asset_admission_enabled(env_val.as_deref()) {
        return Err(CrdtStoreError::InvalidPayload);
    }
    require_actor_edit_access_tx(tx, actor_user_id, work_id, allow_scoped_view).await?;

    if !appended_work.is_empty() {
        verify_work_asset_refs_in_tx(tx, work_id, &appended_work).await?;
    }
    if !appended_r8.is_empty() {
        verify_r8_grain_sources_in_tx(tx, work_id, &appended_r8).await?;
    }
    Ok(())
}
