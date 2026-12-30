#![forbid(unsafe_code)]
//! R8 텍스처 그레인 참조 스냅샷·계약 검증·불변성 가드.
//!
//! TS 정본 `studio-brush-r8-grain-asset-contract.ts`, `studio-crdt-r8-reference-snapshot.ts`,
//! `studio-crdt-root-schema-stroke-paint.ts`(`rendererSignificantR8GrainAdmission`),
//! `studio-crdt-stroke-root-validator.ts`, `studio-crdt.service.ts`와 1:1 동등 계약을 구현한다.

use std::collections::BTreeMap;

use super::ymap_view::{RootMapState, YDocMaps, YVal};
use super::{is_bounded_studio_crdt_id, Shared3dGuardError};
use crate::pg_rw::creator::work_asset_contract::WORK_ASSET_MAX_ASSETS_PER_WORK;

const MAX_ASSET_ID_LEN: usize = 160;
const MAX_DIMENSION: u64 = 16_384;
const MAX_ENCODED_BYTES: u64 = 64 * 1_024 * 1_024;
const MAX_DECODED_BYTES: u64 = 64 * 1_024 * 1_024;

const SOURCE_KEYS: [&str; 2] = ["kind", "asset"];
const ASSET_KEYS: [&str; 9] = [
    "assetId",
    "encodedSha256",
    "decodedSha256",
    "byteLength",
    "mediaType",
    "width",
    "height",
    "channel",
    "encoding",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct R8GrainAssetRef {
    pub(super) asset_id: String,
    pub(super) encoded_sha256: String,
    pub(super) decoded_sha256: String,
    pub(super) byte_length: u64,
    pub(super) width: u64,
    pub(super) height: u64,
    pub(super) channel: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct R8TextureGrainSource {
    pub(super) asset: R8GrainAssetRef,
}

impl R8TextureGrainSource {
    pub(super) fn serialize_canonical(&self) -> String {
        let a = &self.asset;
        let asset_id = serde_json::to_string(&a.asset_id).unwrap_or_default();
        format!(
            concat!(
                r#"{{"kind":"r8-texture-v1","asset":{{"assetId":{},"#,
                r#""encodedSha256":"{}","decodedSha256":"{}","byteLength":{},"#,
                r#""mediaType":"image/png","width":{},"height":{},"#,
                r#""channel":"{}","encoding":"r8-unorm"}}}}"#
            ),
            asset_id, a.encoded_sha256, a.decoded_sha256, a.byte_length, a.width, a.height, a.channel
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum R8GrainAdmission {
    Absent,
    Valid(R8TextureGrainSource),
    Invalid,
}

pub(super) struct R8GrainReferenceSnapshot {
    pub(super) by_stroke_id: BTreeMap<String, R8TextureGrainSource>,
    pub(super) by_asset_id: BTreeMap<String, R8TextureGrainSource>,
    pub(super) has_conflicting_asset_id: bool,
}

fn valid_asset_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty()
        || bytes.len() > MAX_ASSET_ID_LEN
        || value.trim() != value
        || matches!(value, "__proto__" | "constructor" | "prototype")
        || !bytes[0].is_ascii_alphanumeric()
    {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

fn canonical_sha256(value: &str) -> Option<String> {
    let hex = if value.len() == 71 && value[..7].eq_ignore_ascii_case("sha256:") {
        &value[7..]
    } else if value.len() == 64 {
        value
    } else {
        return None;
    };
    if hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(format!("sha256:{}", hex.to_ascii_lowercase()))
    } else {
        None
    }
}

fn positive_safe_u64(val: &YVal, max: u64) -> Option<u64> {
    val.as_safe_u64().filter(|n| (1..=max).contains(n))
}

fn has_exact_keys(entries: &[(String, YVal)], expected: &[&str]) -> bool {
    entries.len() == expected.len()
        && expected
            .iter()
            .all(|k| entries.iter().any(|(ek, _)| ek == k))
}

fn has_exact_key_order(entries: &[(String, YVal)], expected: &[&str]) -> bool {
    entries.len() == expected.len()
        && entries
            .iter()
            .zip(expected.iter())
            .all(|((k, _), ek)| k == ek)
}

pub(super) fn normalize_r8_texture_grain_source(val: &YVal) -> Option<R8TextureGrainSource> {
    let outer = val.as_obj()?;
    if !has_exact_keys(outer, &SOURCE_KEYS) || val.obj_get("kind")?.as_str()? != "r8-texture-v1" {
        return None;
    }
    let asset_val = val.obj_get("asset")?;
    let asset = asset_val.as_obj()?;
    if !has_exact_keys(asset, &ASSET_KEYS) {
        return None;
    }
    let asset_id = asset_val.obj_get("assetId")?.as_str()?;
    if !valid_asset_id(asset_id) {
        return None;
    }
    let encoded_sha256 = canonical_sha256(asset_val.obj_get("encodedSha256")?.as_str()?)?;
    let decoded_sha256 = canonical_sha256(asset_val.obj_get("decodedSha256")?.as_str()?)?;
    let byte_length = positive_safe_u64(asset_val.obj_get("byteLength")?, MAX_ENCODED_BYTES)?;
    let width = positive_safe_u64(asset_val.obj_get("width")?, MAX_DIMENSION)?;
    let height = positive_safe_u64(asset_val.obj_get("height")?, MAX_DIMENSION)?;
    if width.checked_mul(height)? > MAX_DECODED_BYTES
        || asset_val.obj_get("mediaType")?.as_str()? != "image/png"
        || asset_val.obj_get("encoding")?.as_str()? != "r8-unorm"
    {
        return None;
    }
    let channel = match asset_val.obj_get("channel")?.as_str()? {
        "alpha" => "alpha",
        "luminance" => "luminance",
        _ => return None,
    };
    Some(R8TextureGrainSource {
        asset: R8GrainAssetRef {
            asset_id: asset_id.to_owned(),
            encoded_sha256,
            decoded_sha256,
            byte_length,
            width,
            height,
            channel,
        },
    })
}

/// `rendererSignificantR8GrainAdmission` 1:1 포트.
pub(super) fn renderer_significant_r8_grain_admission(brush_dynamics: &YVal) -> R8GrainAdmission {
    if brush_dynamics.as_obj().is_none() {
        return R8GrainAdmission::Absent;
    }
    let Some(grain) = brush_dynamics.obj_get("grain") else {
        return R8GrainAdmission::Absent;
    };
    if grain.as_obj().is_none() {
        return R8GrainAdmission::Absent;
    }
    let Some(source) = grain.obj_get("source") else {
        return R8GrainAdmission::Absent;
    };
    if matches!(source, YVal::Null | YVal::Undefined) {
        return R8GrainAdmission::Absent;
    }
    let Some(normalized) = normalize_r8_texture_grain_source(source) else {
        return R8GrainAdmission::Invalid;
    };
    let (Some(outer), Some(asset_val)) = (source.as_obj(), source.obj_get("asset")) else {
        return R8GrainAdmission::Invalid;
    };
    let Some(asset) = asset_val.as_obj() else {
        return R8GrainAdmission::Invalid;
    };
    let canonical_raw_ok = has_exact_key_order(outer, &SOURCE_KEYS)
        && has_exact_key_order(asset, &ASSET_KEYS)
        && asset_val.obj_get("encodedSha256").and_then(YVal::as_str)
            == Some(normalized.asset.encoded_sha256.as_str())
        && asset_val.obj_get("decodedSha256").and_then(YVal::as_str)
            == Some(normalized.asset.decoded_sha256.as_str());
    if canonical_raw_ok {
        R8GrainAdmission::Valid(normalized)
    } else {
        R8GrainAdmission::Invalid
    }
}

fn stroke_payload_supports_continuation(version: Option<u64>) -> bool {
    matches!(version, Some(4..=7))
}

pub(super) fn snapshot_r8_grain_references(maps: &YDocMaps<'_>) -> R8GrainReferenceSnapshot {
    let mut by_stroke_id = BTreeMap::new();
    let mut by_asset_id: BTreeMap<String, R8TextureGrainSource> = BTreeMap::new();
    let mut has_conflicting_asset_id = false;

    let RootMapState::Map(strokes) = maps.materialize_map_root("strokes") else {
        return R8GrainReferenceSnapshot {
            by_stroke_id,
            by_asset_id,
            has_conflicting_asset_id,
        };
    };
    for (&stroke_id, &stroke_item) in &strokes {
        if !is_bounded_studio_crdt_id(stroke_id) {
            continue;
        }
        let Some(stroke_map) = maps.nested_map_for_item(stroke_item) else {
            continue;
        };
        let Some(&bd_item) = stroke_map.get("brushDynamics") else {
            continue;
        };
        let bd = YVal::from_item_content(&bd_item.content);
        let Some(source) = bd
            .obj_get("grain")
            .and_then(|g| g.obj_get("source"))
            .and_then(normalize_r8_texture_grain_source)
        else {
            continue;
        };
        by_stroke_id.insert(stroke_id.to_owned(), source.clone());
        if let Some(existing) = by_asset_id.get(&source.asset.asset_id) {
            if existing.serialize_canonical() != source.serialize_canonical() {
                has_conflicting_asset_id = true;
            }
            continue;
        }
        by_asset_id.insert(source.asset.asset_id.clone(), source);
    }

    R8GrainReferenceSnapshot {
        by_stroke_id,
        by_asset_id,
        has_conflicting_asset_id,
    }
}

pub(super) fn validate_r8_grain_state(
    maps: &YDocMaps<'_>,
) -> Result<R8GrainReferenceSnapshot, Shared3dGuardError> {
    let strokes = match maps.materialize_map_root("strokes") {
        RootMapState::WrongType => return Err(Shared3dGuardError::InvalidR8GrainReference),
        RootMapState::Absent => {
            return Ok(R8GrainReferenceSnapshot {
                by_stroke_id: BTreeMap::new(),
                by_asset_id: BTreeMap::new(),
                has_conflicting_asset_id: false,
            })
        }
        RootMapState::Map(m) => m,
    };

    for (&stroke_id, &stroke_item) in &strokes {
        if !is_bounded_studio_crdt_id(stroke_id) {
            continue;
        }
        let Some(stroke_map) = maps.nested_map_for_item(stroke_item) else {
            continue;
        };
        let Some(&bd_item) = stroke_map.get("brushDynamics") else {
            continue;
        };
        let bd = YVal::from_item_content(&bd_item.content);
        match renderer_significant_r8_grain_admission(&bd) {
            R8GrainAdmission::Absent => {}
            R8GrainAdmission::Invalid => return Err(Shared3dGuardError::InvalidR8GrainReference),
            R8GrainAdmission::Valid(_) => {
                let pv = stroke_map
                    .get("payloadVersion")
                    .and_then(|it| YVal::from_item_content(&it.content).as_safe_u64());
                if !stroke_payload_supports_continuation(pv) {
                    return Err(Shared3dGuardError::InvalidR8GrainReference);
                }
            }
        }
    }

    let snap = snapshot_r8_grain_references(maps);
    if snap.has_conflicting_asset_id {
        return Err(Shared3dGuardError::R8GrainAssetConflict);
    }
    if snap.by_asset_id.len() > WORK_ASSET_MAX_ASSETS_PER_WORK {
        return Err(Shared3dGuardError::InvalidR8GrainReference);
    }
    Ok(snap)
}

pub(super) fn check_r8_grain_transition(
    before: &YDocMaps<'_>,
    merged: &YDocMaps<'_>,
) -> Result<(), Shared3dGuardError> {
    let prev = snapshot_r8_grain_references(before);
    let next = validate_r8_grain_state(merged)?;

    for (stroke_id, old_source) in &prev.by_stroke_id {
        match next.by_stroke_id.get(stroke_id) {
            Some(curr) if curr == old_source => {}
            _ => return Err(Shared3dGuardError::R8GrainMutation),
        }
    }
    for (asset_id, old_source) in &prev.by_asset_id {
        match next.by_asset_id.get(asset_id) {
            Some(curr) if curr == old_source => {}
            _ => return Err(Shared3dGuardError::R8GrainMutation),
        }
    }
    Ok(())
}
