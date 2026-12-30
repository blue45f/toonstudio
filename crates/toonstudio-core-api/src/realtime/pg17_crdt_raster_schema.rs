#![forbid(unsafe_code)]
//! `StudioCrdtService` 래스터 루트 정규 JSON/스키마 검증 및
//! `parseStudioCrdtDeletionTarget` 구문 검증기.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Map, Value};

use super::pg17_crdt_raster_guards::checkpoint::{
    canonical_studio_raster_json, parse_and_validate_checkpoints, ParsedCheckpoint,
};
use super::room_types::{has_control_char, is_valid_rfc_uuid, utf16_len};
use crate::routes::studio_raster_asset::crdt_refs::{
    RESERVED_CHECKPOINTS_ROOT, RESERVED_OPERATIONS_ROOT, RESERVED_SURFACES_ROOT,
    RESERVED_UNDO_ACKS_ROOT, RESERVED_UNDO_OPS_ROOT,
};

const STUDIO_CRDT_DELETION_TARGET_MAX_UTF16: usize = 384;
const STUDIO_CRDT_ID_MAX_UTF16: usize = 160;

pub(super) const RASTER_CRDT_VERSION: u64 = 1;
const RASTER_KERNEL: &str = "toonstudio-raster-v1";
const RASTER_MIN_TILE_SIZE: u64 = 128;
const RASTER_MAX_TILE_SIZE: u64 = 1_024;
const RASTER_MAX_SURFACE_DIMENSION: u64 = 131_072;
pub(super) const RASTER_MAX_SURFACE_TILES: usize = 8_192;
const RASTER_MAX_PATCHES_PER_OPERATION: usize = 128;
pub(super) const RASTER_MAX_OPERATIONS: usize = 50_000;
pub(super) const RASTER_MAX_UNDO_OPERATIONS: usize = 100_000;
const RASTER_MAX_CHECKPOINTS: usize = 50_000;
const RASTER_MAX_TOTAL_PATCHES: usize = 250_000;
const RASTER_MAX_ASSET_BYTES: u64 = 16 * 1_024 * 1_024;
const RASTER_MAX_OPERATION_REFERENCED_BYTES: u64 = 64 * 1_024 * 1_024;
pub(super) const RASTER_MAX_DOCUMENT_REFERENCED_BYTES: u64 = 2 * 1_024 * 1_024 * 1_024;
const RASTER_MAX_OPERATION_DESCRIPTOR_BYTES: usize = 40 * 1_024;
const MAX_ID_LENGTH: usize = 160;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum StudioCrdtDeletionTarget {
    Stroke(String),
    Scene(String),
    Page(String),
    Group { page_id: String, id: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RasterGuardError {
    Mutation,
    InvalidPayload,
    Forbidden,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct EventKey {
    pub(super) logical_clock: u64,
    pub(super) actor_id: String,
    pub(super) event_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RasterAssetRef {
    pub asset_id: String,
    pub sha256: String,
    pub byte_length: i32,
    pub media_type: String,
    pub width: i32,
    pub height: i32,
}

fn is_bounded_studio_crdt_id(value: &str) -> bool {
    let len = utf16_len(value);
    len > 0 && len <= STUDIO_CRDT_ID_MAX_UTF16 && !has_control_char(value)
}

/// `studio-crdt-root-schema.ts`의 `parseStudioCrdtDeletionTarget` 정규 JSON 구문 검증.
pub(crate) fn parse_studio_crdt_deletion_target(value: &str) -> Option<StudioCrdtDeletionTarget> {
    let len = utf16_len(value);
    if len == 0 || len > STUDIO_CRDT_DELETION_TARGET_MAX_UTF16 {
        return None;
    }
    let Value::Array(items) = serde_json::from_str::<Value>(value).ok()? else {
        return None;
    };
    match items.as_slice() {
        [Value::String(kind), Value::String(id)] if is_bounded_studio_crdt_id(id) => {
            if serde_json::to_string(&json!([kind, id])).ok()? != value {
                return None;
            }
            match kind.as_str() {
                "stroke" => Some(StudioCrdtDeletionTarget::Stroke(id.clone())),
                "scene" => Some(StudioCrdtDeletionTarget::Scene(id.clone())),
                "page" => Some(StudioCrdtDeletionTarget::Page(id.clone())),
                _ => None,
            }
        }
        [Value::String(kind), Value::String(page_id), Value::String(id)]
            if kind == "group"
                && is_bounded_studio_crdt_id(page_id)
                && is_bounded_studio_crdt_id(id)
                && id != "page-root" =>
        {
            let encoded = serde_json::to_string(&json!(["group", page_id, id])).ok()?;
            (encoded == value).then(|| StudioCrdtDeletionTarget::Group {
                page_id: page_id.clone(),
                id: id.clone(),
            })
        }
        _ => None,
    }
}

pub(super) fn is_safe_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || bytes.len() > MAX_ID_LENGTH || !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'@' | b'-'))
}

pub(super) fn is_lowercase_rfc_uuid(value: &str) -> bool {
    is_valid_rfc_uuid(value) && value.bytes().all(|b| !b.is_ascii_uppercase())
}

pub(super) fn is_lowercase_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub(super) fn parse_decimal_u64_clock(value: &str) -> Option<u64> {
    if value == "0" {
        return Some(0);
    }
    let bytes = value.as_bytes();
    if bytes.is_empty()
        || bytes.len() > 20
        || !(b'1'..=b'9').contains(&bytes[0])
        || !bytes.iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    value.parse::<u64>().ok()
}

pub(super) fn parse_canonical_object(raw: &str) -> Option<Map<String, Value>> {
    if raw.is_empty() {
        return None;
    }
    let val: Value = serde_json::from_str(raw).ok()?;
    if canonical_studio_raster_json(&val)? != raw {
        return None;
    }
    match val {
        Value::Object(map) => Some(map),
        _ => None,
    }
}

pub(super) fn require_exact_keys<'a>(
    val: &'a Value,
    required: &[&str],
    optional: &[&str],
) -> Option<&'a Map<String, Value>> {
    let obj = val.as_object()?;
    if !required.iter().all(|k| obj.contains_key(*k))
        || obj
            .keys()
            .any(|k| !required.contains(&k.as_str()) && !optional.contains(&k.as_str()))
    {
        return None;
    }
    Some(obj)
}

pub(super) fn require_exact_map_keys(obj: &Map<String, Value>, required: &[&str]) -> bool {
    obj.len() == required.len() && required.iter().all(|k| obj.contains_key(*k))
}

pub(super) fn require_strict_u64(val: &Value, min: u64, max: u64) -> Option<u64> {
    if val.is_f64() {
        return None;
    }
    let num = val.as_u64()?;
    (min..=max).contains(&num).then_some(num)
}

pub(super) fn require_str<'a>(obj: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    obj.get(key)?.as_str()
}

fn is_valid_intent(intent: &str) -> bool {
    matches!(
        intent,
        "paint"
            | "erase"
            | "fill"
            | "clear"
            | "selection-fill"
            | "selection-clear"
            | "filter"
            | "selection-filter"
            | "transform"
            | "merge"
            | "flatten"
    )
}

fn is_valid_media_type(media_type: &str) -> bool {
    matches!(
        media_type,
        "image/png"
            | "image/webp"
            | "application/x-toonstudio-rgba-zstd"
            | "application/x-toonstudio-alpha-zstd"
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct SurfaceSpec {
    pub(super) width: u64,
    pub(super) height: u64,
    pub(super) tile_size: u64,
}

pub(super) struct ParsedOperation {
    pub(super) surface_id: String,
    pub(super) page_id: String,
    pub(super) layer_id: String,
    pub(super) order: EventKey,
    pub(super) patch_count: usize,
    pub(super) assets: Vec<RasterAssetRef>,
}

pub(super) struct ParsedUndo {
    pub(super) surface_id: String,
    pub(super) target_operation_id: String,
    pub(super) order: EventKey,
}

pub(super) struct ParsedUndoAck {
    pub(super) surface_id: String,
    pub(super) undo_operation_id: String,
    #[allow(dead_code)]
    pub(super) target_operation_id: String,
    pub(super) order: EventKey,
}

pub(super) struct ParsedRasterDocument {
    pub(super) surfaces: BTreeMap<String, SurfaceSpec>,
    pub(super) operations: BTreeMap<String, ParsedOperation>,
    pub(super) undos: BTreeMap<String, ParsedUndo>,
    pub(super) acks: BTreeMap<String, ParsedUndoAck>,
    pub(super) checkpoints: Vec<ParsedCheckpoint>,
}

fn parse_event_order(val: &Value, event_id: &str) -> Option<EventKey> {
    let obj = require_exact_keys(val, &["logicalClock", "actorId"], &[])?;
    let logical_clock = parse_decimal_u64_clock(require_str(obj, "logicalClock")?)?;
    let actor_id = require_str(obj, "actorId")?;
    if !is_safe_id(actor_id) {
        return None;
    }
    Some(EventKey {
        logical_clock,
        actor_id: actor_id.to_owned(),
        event_id: event_id.to_owned(),
    })
}

fn parse_surface_spec_map(obj: &Map<String, Value>) -> Option<(String, SurfaceSpec)> {
    if !require_exact_map_keys(obj, &["version", "surfaceId", "width", "height", "tileSize"])
        || require_strict_u64(obj.get("version")?, RASTER_CRDT_VERSION, RASTER_CRDT_VERSION)
            .is_none()
    {
        return None;
    }
    let surface_id = require_str(obj, "surfaceId")?;
    if !is_safe_id(surface_id) {
        return None;
    }
    let width = require_strict_u64(obj.get("width")?, 1, RASTER_MAX_SURFACE_DIMENSION)?;
    let height = require_strict_u64(obj.get("height")?, 1, RASTER_MAX_SURFACE_DIMENSION)?;
    let tile_size =
        require_strict_u64(obj.get("tileSize")?, RASTER_MIN_TILE_SIZE, RASTER_MAX_TILE_SIZE)?;
    if !tile_size.is_power_of_two()
        || width.div_ceil(tile_size).checked_mul(height.div_ceil(tile_size))?
            > RASTER_MAX_SURFACE_TILES as u64
    {
        return None;
    }
    Some((
        surface_id.to_owned(),
        SurfaceSpec {
            width,
            height,
            tile_size,
        },
    ))
}

pub(super) fn parse_surface_spec_val(val: &Value) -> Option<(String, SurfaceSpec)> {
    parse_surface_spec_map(val.as_object()?)
}

fn parse_surface_spec(key: &str, raw: &str) -> Option<SurfaceSpec> {
    let obj = parse_canonical_object(raw)?;
    let (surface_id, spec) = parse_surface_spec_map(&obj)?;
    (surface_id == key).then_some(spec)
}

pub(super) fn parse_asset_ref(val: &Value) -> Option<RasterAssetRef> {
    let obj = require_exact_keys(
        val,
        &[
            "scope",
            "assetId",
            "sha256",
            "byteLength",
            "mediaType",
            "width",
            "height",
        ],
        &[],
    )?;
    let asset_id = require_str(obj, "assetId")?;
    let sha256 = require_str(obj, "sha256")?;
    let media_type = require_str(obj, "mediaType")?;
    if require_str(obj, "scope")? != "work"
        || !is_safe_id(asset_id)
        || !is_lowercase_sha256(sha256)
        || !is_valid_media_type(media_type)
    {
        return None;
    }
    let byte_length = require_strict_u64(obj.get("byteLength")?, 1, RASTER_MAX_ASSET_BYTES)?;
    let width = require_strict_u64(obj.get("width")?, 1, RASTER_MAX_TILE_SIZE)?;
    let height = require_strict_u64(obj.get("height")?, 1, RASTER_MAX_TILE_SIZE)?;
    Some(RasterAssetRef {
        asset_id: asset_id.to_owned(),
        sha256: sha256.to_owned(),
        byte_length: i32::try_from(byte_length).ok()?,
        media_type: media_type.to_owned(),
        width: i32::try_from(width).ok()?,
        height: i32::try_from(height).ok()?,
    })
}

pub(super) fn actual_tile_dim(full: u64, tile_size: u64, tile_idx: u64) -> u64 {
    tile_size.min(full.saturating_sub(tile_idx.saturating_mul(tile_size)))
}

pub(super) fn record_asset(
    by_id: &mut BTreeMap<String, RasterAssetRef>,
    asset: &RasterAssetRef,
) -> Option<u64> {
    if let Some(existing) = by_id.get(&asset.asset_id) {
        return (existing == asset).then_some(0);
    }
    let byte_len = u64::try_from(asset.byte_length).ok()?;
    by_id.insert(asset.asset_id.clone(), asset.clone());
    Some(byte_len)
}

fn parse_patch(
    val: &Value,
    surface: SurfaceSpec,
    intent: &str,
    replace_bases: &mut BTreeMap<(u64, u64), String>,
    op_assets: &mut Vec<RasterAssetRef>,
) -> Option<()> {
    let obj = require_exact_keys(
        val,
        &["tileX", "tileY", "region", "effect"],
        &["selectionMask"],
    )?;
    let cols = surface.width.div_ceil(surface.tile_size);
    let rows = surface.height.div_ceil(surface.tile_size);
    let tile_x = require_strict_u64(obj.get("tileX")?, 0, cols.checked_sub(1)?)?;
    let tile_y = require_strict_u64(obj.get("tileY")?, 0, rows.checked_sub(1)?)?;
    let region = require_exact_keys(obj.get("region")?, &["x", "y", "width", "height"], &[])?;
    let rx = require_strict_u64(region.get("x")?, 0, RASTER_MAX_TILE_SIZE - 1)?;
    let ry = require_strict_u64(region.get("y")?, 0, RASTER_MAX_TILE_SIZE - 1)?;
    let rw = require_strict_u64(region.get("width")?, 1, RASTER_MAX_TILE_SIZE)?;
    let rh = require_strict_u64(region.get("height")?, 1, RASTER_MAX_TILE_SIZE)?;
    if rx.checked_add(rw)? > actual_tile_dim(surface.width, surface.tile_size, tile_x)
        || ry.checked_add(rh)? > actual_tile_dim(surface.height, surface.tile_size, tile_y)
    {
        return None;
    }

    let effect_val = obj.get("effect")?;
    let effect = effect_val.as_object()?;
    let requires_replace = matches!(
        intent,
        "filter" | "selection-filter" | "transform" | "merge" | "flatten"
    );
    let payload_val = match require_str(effect, "kind")? {
        "composite" if !requires_replace => {
            require_exact_keys(effect_val, &["kind", "blendMode", "payload"], &[])?;
            let expected_blend = if matches!(intent, "erase" | "clear" | "selection-clear") {
                "destination-out"
            } else {
                "source-over"
            };
            if require_str(effect, "blendMode")? != expected_blend {
                return None;
            }
            effect.get("payload")?
        }
        "replace" if requires_replace => {
            require_exact_keys(effect_val, &["kind", "baseTileSha256", "payload"], &[])?;
            let base = require_str(effect, "baseTileSha256")?;
            if !is_lowercase_sha256(base) {
                return None;
            }
            if let Some(prev) = replace_bases.get(&(tile_x, tile_y)) {
                if prev != base {
                    return None;
                }
            } else {
                replace_bases.insert((tile_x, tile_y), base.to_owned());
            }
            effect.get("payload")?
        }
        _ => return None,
    };
    let payload_asset = parse_asset_ref(payload_val)?;
    if u64::try_from(payload_asset.width).ok()? != rw
        || u64::try_from(payload_asset.height).ok()? != rh
    {
        return None;
    }
    op_assets.push(payload_asset);

    let mask_val = obj.get("selectionMask");
    if intent.starts_with("selection-") != mask_val.is_some() {
        return None;
    }
    if let Some(mask) = mask_val {
        let mask_asset = parse_asset_ref(mask)?;
        if u64::try_from(mask_asset.width).ok()? != rw
            || u64::try_from(mask_asset.height).ok()? != rh
        {
            return None;
        }
        op_assets.push(mask_asset);
    }
    Some(())
}

fn parse_operation_entry(
    key: &str,
    raw: &str,
    surfaces: &BTreeMap<String, SurfaceSpec>,
) -> Option<ParsedOperation> {
    let outer = parse_canonical_object(raw)?;
    if !require_exact_map_keys(&outer, &["surfaceId", "operation"]) {
        return None;
    }
    let surface_id = require_str(&outer, "surfaceId")?;
    let surface = *surfaces.get(surface_id)?;
    let op_val = outer.get("operation")?;
    let op = require_exact_keys(
        op_val,
        &[
            "version",
            "operationId",
            "order",
            "pageId",
            "layerId",
            "intent",
            "kernel",
            "semanticParametersSha256",
            "patches",
        ],
        &[],
    )?;
    let op_id = require_str(op, "operationId")?;
    let page_id = require_str(op, "pageId")?;
    let layer_id = require_str(op, "layerId")?;
    let intent = require_str(op, "intent")?;
    if require_strict_u64(op.get("version")?, RASTER_CRDT_VERSION, RASTER_CRDT_VERSION).is_none()
        || op_id != key
        || !is_lowercase_rfc_uuid(op_id)
        || !is_safe_id(page_id)
        || !is_safe_id(layer_id)
        || !is_valid_intent(intent)
        || require_str(op, "kernel")? != RASTER_KERNEL
        || !is_lowercase_sha256(require_str(op, "semanticParametersSha256")?)
    {
        return None;
    }
    let order = parse_event_order(op.get("order")?, op_id)?;
    let patches = op.get("patches")?.as_array()?;
    if patches.is_empty() || patches.len() > RASTER_MAX_PATCHES_PER_OPERATION {
        return None;
    }
    let mut replace_bases = BTreeMap::new();
    let mut op_assets = Vec::with_capacity(patches.len());
    for patch in patches {
        parse_patch(patch, surface, intent, &mut replace_bases, &mut op_assets)?;
    }
    if canonical_studio_raster_json(op_val)?.len() > RASTER_MAX_OPERATION_DESCRIPTOR_BYTES {
        return None;
    }
    let mut by_id = BTreeMap::new();
    let mut referenced_bytes = 0u64;
    for asset in &op_assets {
        referenced_bytes = referenced_bytes.checked_add(record_asset(&mut by_id, asset)?)?;
    }
    if referenced_bytes > RASTER_MAX_OPERATION_REFERENCED_BYTES {
        return None;
    }
    Some(ParsedOperation {
        surface_id: surface_id.to_owned(),
        page_id: page_id.to_owned(),
        layer_id: layer_id.to_owned(),
        order,
        patch_count: patches.len(),
        assets: op_assets,
    })
}

fn parse_undo_entry(
    key: &str,
    raw: &str,
    surfaces: &BTreeMap<String, SurfaceSpec>,
) -> Option<ParsedUndo> {
    let outer = parse_canonical_object(raw)?;
    if !require_exact_map_keys(&outer, &["surfaceId", "undoOperation"]) {
        return None;
    }
    let surface_id = require_str(&outer, "surfaceId")?;
    if !surfaces.contains_key(surface_id) {
        return None;
    }
    let undo = require_exact_keys(
        outer.get("undoOperation")?,
        &["version", "undoOperationId", "targetOperationId", "order"],
        &[],
    )?;
    let undo_id = require_str(undo, "undoOperationId")?;
    let target_id = require_str(undo, "targetOperationId")?;
    if require_strict_u64(
        undo.get("version")?,
        RASTER_CRDT_VERSION,
        RASTER_CRDT_VERSION,
    )
    .is_none()
        || undo_id != key
        || !is_lowercase_rfc_uuid(undo_id)
        || !is_lowercase_rfc_uuid(target_id)
    {
        return None;
    }
    Some(ParsedUndo {
        surface_id: surface_id.to_owned(),
        target_operation_id: target_id.to_owned(),
        order: parse_event_order(undo.get("order")?, undo_id)?,
    })
}

fn parse_undo_ack_entry(
    key: &str,
    raw: &str,
    surfaces: &BTreeMap<String, SurfaceSpec>,
) -> Option<ParsedUndoAck> {
    let outer = parse_canonical_object(raw)?;
    if !require_exact_map_keys(&outer, &["surfaceId", "acknowledgement"]) {
        return None;
    }
    let surface_id = require_str(&outer, "surfaceId")?;
    if !surfaces.contains_key(surface_id) {
        return None;
    }
    let ack = require_exact_keys(
        outer.get("acknowledgement")?,
        &[
            "version",
            "acknowledgementId",
            "undoOperationId",
            "targetOperationId",
            "order",
        ],
        &[],
    )?;
    let ack_id = require_str(ack, "acknowledgementId")?;
    let undo_id = require_str(ack, "undoOperationId")?;
    let target_id = require_str(ack, "targetOperationId")?;
    if require_strict_u64(
        ack.get("version")?,
        RASTER_CRDT_VERSION,
        RASTER_CRDT_VERSION,
    )
    .is_none()
        || ack_id != key
        || !is_lowercase_rfc_uuid(ack_id)
        || !is_lowercase_rfc_uuid(undo_id)
        || !is_lowercase_rfc_uuid(target_id)
    {
        return None;
    }
    Some(ParsedUndoAck {
        surface_id: surface_id.to_owned(),
        undo_operation_id: undo_id.to_owned(),
        target_operation_id: target_id.to_owned(),
        order: parse_event_order(ack.get("order")?, ack_id)?,
    })
}

pub(super) fn parse_raster_document(
    entries: &BTreeMap<(&str, &str), String>,
) -> Result<ParsedRasterDocument, RasterGuardError> {
    let mut surfaces: BTreeMap<String, SurfaceSpec> = BTreeMap::new();
    let mut raw_ops: Vec<(&str, &str)> = Vec::new();
    let mut raw_undos: Vec<(&str, &str)> = Vec::new();
    let mut raw_acks: Vec<(&str, &str)> = Vec::new();
    let mut raw_checkpoints: Vec<(&str, &str)> = Vec::new();
    let mut seen_ids: BTreeSet<&str> = BTreeSet::new();

    for (&(root, key), val) in entries {
        match root {
            RESERVED_SURFACES_ROOT => {
                surfaces.insert(
                    key.to_owned(),
                    parse_surface_spec(key, val).ok_or(RasterGuardError::InvalidPayload)?,
                );
            }
            RESERVED_OPERATIONS_ROOT => raw_ops.push((key, val.as_str())),
            RESERVED_UNDO_OPS_ROOT => raw_undos.push((key, val.as_str())),
            RESERVED_UNDO_ACKS_ROOT => raw_acks.push((key, val.as_str())),
            RESERVED_CHECKPOINTS_ROOT => raw_checkpoints.push((key, val.as_str())),
            _ => {}
        }
    }
    if surfaces.len() > RASTER_MAX_SURFACE_TILES
        || raw_ops.len() > RASTER_MAX_OPERATIONS
        || raw_undos.len() > RASTER_MAX_UNDO_OPERATIONS
        || raw_acks.len() > RASTER_MAX_UNDO_OPERATIONS
        || raw_checkpoints.len() > RASTER_MAX_CHECKPOINTS
    {
        return Err(RasterGuardError::InvalidPayload);
    }

    let mut ops: BTreeMap<String, ParsedOperation> = BTreeMap::new();
    let mut undos: BTreeMap<String, ParsedUndo> = BTreeMap::new();
    let mut acks: BTreeMap<String, ParsedUndoAck> = BTreeMap::new();
    let mut total_patches = 0usize;
    let mut doc_assets: BTreeMap<String, RasterAssetRef> = BTreeMap::new();
    let mut total_asset_bytes = 0u64;

    for (key, raw) in raw_ops {
        if !seen_ids.insert(key) {
            return Err(RasterGuardError::InvalidPayload);
        }
        let op = parse_operation_entry(key, raw, &surfaces)
            .ok_or(RasterGuardError::InvalidPayload)?;
        total_patches = total_patches
            .checked_add(op.patch_count)
            .filter(|&n| n <= RASTER_MAX_TOTAL_PATCHES)
            .ok_or(RasterGuardError::InvalidPayload)?;
        for asset in &op.assets {
            let add = record_asset(&mut doc_assets, asset)
                .ok_or(RasterGuardError::InvalidPayload)?;
            total_asset_bytes = total_asset_bytes
                .checked_add(add)
                .filter(|&n| n <= RASTER_MAX_DOCUMENT_REFERENCED_BYTES)
                .ok_or(RasterGuardError::InvalidPayload)?;
        }
        ops.insert(key.to_owned(), op);
    }

    for (key, raw) in raw_undos {
        if !seen_ids.insert(key) {
            return Err(RasterGuardError::InvalidPayload);
        }
        let undo = parse_undo_entry(key, raw, &surfaces).ok_or(RasterGuardError::InvalidPayload)?;
        let target = ops
            .get(&undo.target_operation_id)
            .ok_or(RasterGuardError::InvalidPayload)?;
        if target.surface_id != undo.surface_id
            || undo.order.actor_id != target.order.actor_id
            || undo.order <= target.order
        {
            return Err(RasterGuardError::InvalidPayload);
        }
        undos.insert(key.to_owned(), undo);
    }

    for (key, raw) in raw_acks {
        if !seen_ids.insert(key) {
            return Err(RasterGuardError::InvalidPayload);
        }
        let ack =
            parse_undo_ack_entry(key, raw, &surfaces).ok_or(RasterGuardError::InvalidPayload)?;
        let undo = undos
            .get(&ack.undo_operation_id)
            .ok_or(RasterGuardError::InvalidPayload)?;
        if undo.surface_id != ack.surface_id
            || ack.target_operation_id != undo.target_operation_id
            || ack.order.actor_id != undo.order.actor_id
            || ack.order <= undo.order
        {
            return Err(RasterGuardError::InvalidPayload);
        }
        acks.insert(key.to_owned(), ack);
    }

    let checkpoints = parse_and_validate_checkpoints(
        &raw_checkpoints,
        &surfaces,
        &ops,
        &undos,
        &acks,
        &mut seen_ids,
        &mut doc_assets,
        &mut total_asset_bytes,
    )?;

    Ok(ParsedRasterDocument {
        surfaces,
        operations: ops,
        undos,
        acks,
        checkpoints,
    })
}
