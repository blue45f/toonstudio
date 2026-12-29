#![forbid(unsafe_code)]
//! 래스터 CRDT 정규 JSON 직렬화, `studio-raster-checkpoints` 스키마/로그 정합성 검증,
//! 체크포인트 horizon 강제 및 잠긴 레이어 그룹 쓰기 차단 가드.

use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use super::RasterTransition;
use crate::crypto::sha256_hex;
use crate::realtime::sio::pg17_crdt_raster_schema::{
    actual_tile_dim, is_lowercase_rfc_uuid, is_lowercase_sha256, is_safe_id, parse_asset_ref,
    parse_canonical_object, parse_decimal_u64_clock, parse_surface_spec_val, record_asset,
    require_exact_keys, require_exact_map_keys, require_str, require_strict_u64, EventKey,
    ParsedOperation, ParsedUndo, ParsedUndoAck, RasterAssetRef, RasterGuardError, SurfaceSpec,
    RASTER_CRDT_VERSION, RASTER_MAX_DOCUMENT_REFERENCED_BYTES, RASTER_MAX_OPERATIONS,
    RASTER_MAX_SURFACE_TILES, RASTER_MAX_UNDO_OPERATIONS,
};
use crate::realtime::sio::pg17_crdt_root_schema::doc_model::{MaterializedDoc, YVal};
use crate::realtime::sio::pg17_crdt_root_schema::primitives::{
    js_encode_uri_component, STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX,
};
use crate::realtime::sio::room_types::utf16_len;
use crate::realtime::yjs_protocol_v1::YjsUpdate;

const MAX_CANONICAL_JSON_DEPTH: usize = 128;
const MAX_SAFE_INTEGER_F64: f64 = 9_007_199_254_740_991.0;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::realtime::sio) struct ParsedCheckpoint {
    pub(in crate::realtime::sio) checkpoint_id: String,
    #[allow(dead_code)]
    pub(in crate::realtime::sio) proof_id: String,
    pub(in crate::realtime::sio) surface_id: String,
    pub(in crate::realtime::sio) through: EventKey,
    #[allow(dead_code)]
    pub(in crate::realtime::sio) tile_manifest_sha256: String,
    pub(in crate::realtime::sio) tile_assets: Vec<RasterAssetRef>,
    pub(in crate::realtime::sio) sealed_operation_ids: Vec<String>,
    pub(in crate::realtime::sio) sealed_undo_operation_ids: Vec<String>,
    pub(in crate::realtime::sio) sealed_undo_acknowledgement_ids: Vec<String>,
}

/// JS `Array.prototype.sort()`와 동일한 UTF-16 코드 유닛 사전식 비교.
pub(crate) fn cmp_utf16(left: &str, right: &str) -> Ordering {
    if left.is_ascii() && right.is_ascii() {
        return left.as_bytes().cmp(right.as_bytes());
    }
    left.encode_utf16().cmp(right.encode_utf16())
}

fn write_canonical_json(value: &Value, out: &mut String, depth: usize) -> Option<()> {
    if depth > MAX_CANONICAL_JSON_DEPTH {
        return None;
    }
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(true) => out.push_str("true"),
        Value::Bool(false) => out.push_str("false"),
        Value::String(s) => out.push_str(&serde_json::to_string(s).ok()?),
        Value::Number(num) => {
            if let Some(u) = num.as_u64() {
                let mut buf = itoa::Buffer::new();
                out.push_str(buf.format(u));
            } else if let Some(i) = num.as_i64() {
                let mut buf = itoa::Buffer::new();
                out.push_str(buf.format(i));
            } else {
                let f = num.as_f64()?;
                if !f.is_finite() {
                    return None;
                }
                if f == 0.0 {
                    out.push('0');
                } else if f.fract() == 0.0 && f.abs() <= MAX_SAFE_INTEGER_F64 {
                    let mut buf = itoa::Buffer::new();
                    out.push_str(buf.format(f as i64));
                } else {
                    out.push_str(&serde_json::to_string(&f).ok()?);
                }
            }
        }
        Value::Array(items) => {
            out.push('[');
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_canonical_json(item, out, depth + 1)?;
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut keys: Vec<&str> = map.keys().map(String::as_str).collect();
            keys.sort_unstable_by(|a, b| cmp_utf16(a, b));
            out.push('{');
            for (idx, key) in keys.into_iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(key).ok()?);
                out.push(':');
                write_canonical_json(map.get(key)?, out, depth + 1)?;
            }
            out.push('}');
        }
    }
    Some(())
}

/// `studio-crdt-raster-json.ts`의 `canonicalStudioRasterJson` 1:1 구현.
/// 객체 키를 UTF-16 코드 유닛 순으로 정렬하고 유한 JSON 숫자만 허용한다.
pub(crate) fn canonical_studio_raster_json(value: &Value) -> Option<String> {
    let mut out = String::new();
    write_canonical_json(value, &mut out, 0)?;
    Some(out)
}

fn parse_order_key(val: &Value) -> Option<EventKey> {
    let obj = require_exact_keys(val, &["logicalClock", "actorId", "eventId"], &[])?;
    let logical_clock = parse_decimal_u64_clock(require_str(obj, "logicalClock")?)?;
    let actor_id = require_str(obj, "actorId")?;
    let event_id = require_str(obj, "eventId")?;
    if !is_safe_id(actor_id) || !is_lowercase_rfc_uuid(event_id) {
        return None;
    }
    Some(EventKey {
        logical_clock,
        actor_id: actor_id.to_owned(),
        event_id: event_id.to_owned(),
    })
}

fn parse_sorted_unique_uuid_list(val: &Value, max_len: usize) -> Option<Vec<String>> {
    let items = val.as_array()?;
    if items.len() > max_len {
        return None;
    }
    let mut out: Vec<String> = Vec::with_capacity(items.len());
    for item in items {
        let id = item.as_str()?;
        if !is_lowercase_rfc_uuid(id) {
            return None;
        }
        if let Some(prev) = out.last() {
            if id <= prev.as_str() {
                return None;
            }
        }
        out.push(id.to_owned());
    }
    Some(out)
}

fn parse_checkpoint_tiles(val: &Value, surface: &SurfaceSpec) -> Option<(Vec<RasterAssetRef>, String)> {
    let items = val.as_array()?;
    if items.len() > RASTER_MAX_SURFACE_TILES {
        return None;
    }
    let cols = surface.width.div_ceil(surface.tile_size);
    let rows = surface.height.div_ceil(surface.tile_size);
    let mut prev_pos: Option<(u64, u64)> = None;
    let mut cp_assets: BTreeMap<String, RasterAssetRef> = BTreeMap::new();
    let mut total_bytes = 0u64;
    let mut tile_assets = Vec::with_capacity(items.len());

    for tile in items {
        let obj = require_exact_keys(tile, &["tileX", "tileY", "asset"], &[])?;
        let tile_x = require_strict_u64(obj.get("tileX")?, 0, cols.checked_sub(1)?)?;
        let tile_y = require_strict_u64(obj.get("tileY")?, 0, rows.checked_sub(1)?)?;
        let pos = (tile_y, tile_x);
        if let Some(prev) = prev_pos {
            if pos <= prev {
                return None;
            }
        }
        prev_pos = Some(pos);

        let asset = parse_asset_ref(obj.get("asset")?)?;
        let expected_w = actual_tile_dim(surface.width, surface.tile_size, tile_x);
        let expected_h = actual_tile_dim(surface.height, surface.tile_size, tile_y);
        if u64::try_from(asset.width).ok()? != expected_w
            || u64::try_from(asset.height).ok()? != expected_h
        {
            return None;
        }
        let add = record_asset(&mut cp_assets, &asset)?;
        total_bytes = total_bytes.checked_add(add)?;
        if total_bytes > RASTER_MAX_DOCUMENT_REFERENCED_BYTES {
            return None;
        }
        tile_assets.push(asset);
    }

    let canonical_tiles = canonical_studio_raster_json(val)?;
    Some((tile_assets, sha256_hex(canonical_tiles.as_bytes())))
}

/// `createStudioRasterCompactionCheckpoint` + `parseStudioCrdtRasterDocumentRoots` 체크포인트 항목 검증.
/// - 정확히 10개 필드 + 정규 JSON 인코딩(`canonical_studio_raster_json(&parsed) == raw`)
/// - 등록된 `surface`와의 정본 일치
/// - `(tileY, tileX)` 정렬·중복 금지·가장자리 타일 실측 치수·`tileManifestSha256` 해시 검증
/// - 3종 `sealed*Ids` 정렬·무중복·교차 비중복 및 `through.eventId` 포함 검증
pub(in crate::realtime::sio) fn parse_checkpoint_entry(
    key: &str,
    raw: &str,
    surfaces: &BTreeMap<String, SurfaceSpec>,
) -> Option<ParsedCheckpoint> {
    let obj = parse_canonical_object(raw)?;
    if !require_exact_map_keys(
        &obj,
        &[
            "version",
            "checkpointId",
            "proofId",
            "surface",
            "through",
            "tileManifestSha256",
            "tiles",
            "sealedOperationIds",
            "sealedUndoOperationIds",
            "sealedUndoAcknowledgementIds",
        ],
    ) || require_strict_u64(obj.get("version")?, RASTER_CRDT_VERSION, RASTER_CRDT_VERSION)
        .is_none()
    {
        return None;
    }

    let checkpoint_id = require_str(&obj, "checkpointId")?;
    let proof_id = require_str(&obj, "proofId")?;
    if checkpoint_id != key
        || !is_lowercase_rfc_uuid(checkpoint_id)
        || !is_lowercase_rfc_uuid(proof_id)
    {
        return None;
    }

    let (surface_id, cp_surface) = parse_surface_spec_val(obj.get("surface")?)?;
    if surfaces.get(&surface_id) != Some(&cp_surface) {
        return None;
    }

    let through = parse_order_key(obj.get("through")?)?;
    let tile_manifest_sha256 = require_str(&obj, "tileManifestSha256")?;
    if !is_lowercase_sha256(tile_manifest_sha256) {
        return None;
    }
    let (tile_assets, computed_manifest_sha256) =
        parse_checkpoint_tiles(obj.get("tiles")?, &cp_surface)?;
    if computed_manifest_sha256 != tile_manifest_sha256 {
        return None;
    }

    let sealed_operation_ids =
        parse_sorted_unique_uuid_list(obj.get("sealedOperationIds")?, RASTER_MAX_OPERATIONS)?;
    let sealed_undo_operation_ids = parse_sorted_unique_uuid_list(
        obj.get("sealedUndoOperationIds")?,
        RASTER_MAX_UNDO_OPERATIONS,
    )?;
    let sealed_undo_acknowledgement_ids = parse_sorted_unique_uuid_list(
        obj.get("sealedUndoAcknowledgementIds")?,
        RASTER_MAX_UNDO_OPERATIONS,
    )?;

    let mut all_sealed: BTreeSet<&str> = BTreeSet::new();
    for id in sealed_operation_ids
        .iter()
        .chain(sealed_undo_operation_ids.iter())
        .chain(sealed_undo_acknowledgement_ids.iter())
    {
        if !all_sealed.insert(id.as_str()) {
            return None;
        }
    }
    if !all_sealed.contains(through.event_id.as_str()) {
        return None;
    }

    Some(ParsedCheckpoint {
        checkpoint_id: checkpoint_id.to_owned(),
        proof_id: proof_id.to_owned(),
        surface_id,
        through,
        tile_manifest_sha256: tile_manifest_sha256.to_owned(),
        tile_assets,
        sealed_operation_ids,
        sealed_undo_operation_ids,
        sealed_undo_acknowledgement_ids,
    })
}

fn str_slice_matches_strings(expected: &[&str], actual: &[String]) -> bool {
    expected.len() == actual.len()
        && expected
            .iter()
            .zip(actual.iter())
            .all(|(lhs, rhs)| *lhs == rhs.as_str())
}

/// `assertCheckpointMatchesLog` 1:1 구현:
/// `through`가 실제 이벤트와 일치하는지, 봉인 집합이 `order <= through` 안정 prefix와
/// 정확히 같은지, `order > through`의 실행 취소·복원 확인이 봉인 대상을 침범하지 않는지 검증한다.
pub(in crate::realtime::sio) fn assert_checkpoint_matches_log(
    checkpoint: &ParsedCheckpoint,
    ops: &[&ParsedOperation],
    undos: &[&ParsedUndo],
    acks: &[&ParsedUndoAck],
) -> Result<(), RasterGuardError> {
    let has_frontier = ops.iter().any(|op| op.order == checkpoint.through)
        || undos.iter().any(|u| u.order == checkpoint.through)
        || acks.iter().any(|a| a.order == checkpoint.through);
    if !has_frontier {
        return Err(RasterGuardError::InvalidPayload);
    }

    let mut expected_ops: Vec<&str> = ops
        .iter()
        .filter(|op| op.order <= checkpoint.through)
        .map(|op| op.order.event_id.as_str())
        .collect();
    expected_ops.sort_unstable();

    let mut expected_undos: Vec<&str> = undos
        .iter()
        .filter(|u| u.order <= checkpoint.through)
        .map(|u| u.order.event_id.as_str())
        .collect();
    expected_undos.sort_unstable();

    let mut expected_acks: Vec<&str> = acks
        .iter()
        .filter(|a| a.order <= checkpoint.through)
        .map(|a| a.order.event_id.as_str())
        .collect();
    expected_acks.sort_unstable();

    if !str_slice_matches_strings(&expected_ops, &checkpoint.sealed_operation_ids)
        || !str_slice_matches_strings(&expected_undos, &checkpoint.sealed_undo_operation_ids)
        || !str_slice_matches_strings(&expected_acks, &checkpoint.sealed_undo_acknowledgement_ids)
    {
        return Err(RasterGuardError::InvalidPayload);
    }

    let sealed_ops: BTreeSet<&str> = expected_ops.into_iter().collect();
    let sealed_undos: BTreeSet<&str> = expected_undos.into_iter().collect();
    let undo_crosses = undos.iter().any(|u| {
        u.order > checkpoint.through && sealed_ops.contains(u.target_operation_id.as_str())
    });
    let ack_crosses = acks.iter().any(|a| {
        a.order > checkpoint.through && sealed_undos.contains(a.undo_operation_id.as_str())
    });
    if undo_crosses || ack_crosses {
        return Err(RasterGuardError::InvalidPayload);
    }
    Ok(())
}

/// 문서 내 모든 `studio-raster-checkpoints` 항목을 파싱·로그 대조·전역 자산 예산에 통합한다.
#[allow(clippy::too_many_arguments)]
pub(in crate::realtime::sio) fn parse_and_validate_checkpoints<'a>(
    raw_checkpoints: &[(&'a str, &'a str)],
    surfaces: &BTreeMap<String, SurfaceSpec>,
    ops: &BTreeMap<String, ParsedOperation>,
    undos: &BTreeMap<String, ParsedUndo>,
    acks: &BTreeMap<String, ParsedUndoAck>,
    seen_ids: &mut BTreeSet<&'a str>,
    doc_assets: &mut BTreeMap<String, RasterAssetRef>,
    total_asset_bytes: &mut u64,
) -> Result<Vec<ParsedCheckpoint>, RasterGuardError> {
    if raw_checkpoints.is_empty() {
        return Ok(Vec::new());
    }
    let mut ops_by_surface: BTreeMap<&str, Vec<&ParsedOperation>> = BTreeMap::new();
    let mut undos_by_surface: BTreeMap<&str, Vec<&ParsedUndo>> = BTreeMap::new();
    let mut acks_by_surface: BTreeMap<&str, Vec<&ParsedUndoAck>> = BTreeMap::new();
    for op in ops.values() {
        ops_by_surface.entry(op.surface_id.as_str()).or_default().push(op);
    }
    for u in undos.values() {
        undos_by_surface.entry(u.surface_id.as_str()).or_default().push(u);
    }
    for a in acks.values() {
        acks_by_surface.entry(a.surface_id.as_str()).or_default().push(a);
    }

    let mut checkpoints = Vec::with_capacity(raw_checkpoints.len());
    for &(key, raw) in raw_checkpoints {
        if !seen_ids.insert(key) {
            return Err(RasterGuardError::InvalidPayload);
        }
        let cp =
            parse_checkpoint_entry(key, raw, surfaces).ok_or(RasterGuardError::InvalidPayload)?;
        let sid = cp.surface_id.as_str();
        assert_checkpoint_matches_log(
            &cp,
            ops_by_surface.get(sid).map_or(&[], Vec::as_slice),
            undos_by_surface.get(sid).map_or(&[], Vec::as_slice),
            acks_by_surface.get(sid).map_or(&[], Vec::as_slice),
        )?;
        for asset in &cp.tile_assets {
            let add =
                record_asset(doc_assets, asset).ok_or(RasterGuardError::InvalidPayload)?;
            *total_asset_bytes = total_asset_bytes
                .checked_add(add)
                .filter(|&n| n <= RASTER_MAX_DOCUMENT_REFERENCED_BYTES)
                .ok_or(RasterGuardError::InvalidPayload)?;
        }
        checkpoints.push(cp);
    }
    checkpoints.sort_by(|lhs, rhs| {
        lhs.through
            .cmp(&rhs.through)
            .then_with(|| lhs.checkpoint_id.cmp(&rhs.checkpoint_id))
    });
    Ok(checkpoints)
}

/// `assertStudioCrdtRasterAppendedEventsAfterCheckpointHorizon` +
/// `if ((rasterRootsBefore?.checkpoints.size ?? 0) > 0)` 1:1 구현.
#[allow(dead_code)]
pub(crate) fn assert_raster_appended_events_after_checkpoint_horizon(
    transition: &RasterTransition,
) -> Result<(), RasterGuardError> {
    if !transition.before_has_checkpoints {
        return Ok(());
    }
    let mut latest_by_surface: BTreeMap<&str, &ParsedCheckpoint> = BTreeMap::new();
    for cp in &transition.document.checkpoints {
        let replace = latest_by_surface
            .get(cp.surface_id.as_str())
            .is_none_or(|prev| {
                (&cp.through, cp.checkpoint_id.as_str())
                    > (&prev.through, prev.checkpoint_id.as_str())
            });
        if replace {
            latest_by_surface.insert(cp.surface_id.as_str(), cp);
        }
    }
    if latest_by_surface.is_empty() {
        return Ok(());
    }

    for (op_id, op) in &transition.document.operations {
        if transition.before_event_ids.contains(op_id) {
            continue;
        }
        let Some(latest) = latest_by_surface.get(op.surface_id.as_str()) else {
            continue;
        };
        if op.order <= latest.through {
            return Err(RasterGuardError::InvalidPayload);
        }
    }
    for (undo_id, undo) in &transition.document.undos {
        if transition.before_event_ids.contains(undo_id) {
            continue;
        }
        let Some(latest) = latest_by_surface.get(undo.surface_id.as_str()) else {
            continue;
        };
        if undo.order <= latest.through
            || latest
                .sealed_operation_ids
                .binary_search(&undo.target_operation_id)
                .is_ok()
        {
            return Err(RasterGuardError::InvalidPayload);
        }
    }
    for (ack_id, ack) in &transition.document.acks {
        if transition.before_event_ids.contains(ack_id) {
            continue;
        }
        let Some(latest) = latest_by_surface.get(ack.surface_id.as_str()) else {
            continue;
        };
        if ack.order <= latest.through
            || latest
                .sealed_undo_operation_ids
                .binary_search(&ack.undo_operation_id)
                .is_ok()
        {
            return Err(RasterGuardError::InvalidPayload);
        }
    }
    Ok(())
}

pub(crate) fn layer_group_root_name(page_id: &str, layer_id: &str) -> String {
    let key = format!(
        "{}:{}{}:{}",
        utf16_len(page_id),
        page_id,
        utf16_len(layer_id),
        layer_id
    );
    format!(
        "{}{}",
        STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX,
        js_encode_uri_component(&key)
    )
}

fn is_layer_group_locked(doc: &MaterializedDoc, page_id: &str, layer_id: &str) -> bool {
    if layer_id == "page-root" {
        return false;
    }
    let root_name = layer_group_root_name(page_id, layer_id);
    let Some(Some(record)) = doc.get_map_root(&root_name) else {
        return false;
    };
    if record.get("deleted").and_then(YVal::as_bool) == Some(true) {
        return false;
    }
    if record.get("unset:locked").and_then(YVal::as_bool) == Some(true) {
        return false;
    }
    if let Some(current) = record.get("prop:locked").and_then(YVal::as_bool) {
        return current;
    }
    record.get("base:locked").and_then(YVal::as_bool) == Some(true)
}

/// `studio-crdt.service.ts`의 `assertStudioCrdtAppendedRasterLayersWritable` 1:1 구현.
#[allow(dead_code)]
pub(crate) fn assert_appended_raster_layers_writable(
    transition: &RasterTransition,
    merged: &YjsUpdate,
) -> Result<(), RasterGuardError> {
    let mut candidate_layers: BTreeSet<(&str, &str)> = BTreeSet::new();
    for (op_id, op) in &transition.document.operations {
        if transition.before_event_ids.contains(op_id) || op.layer_id == "page-root" {
            continue;
        }
        candidate_layers.insert((op.page_id.as_str(), op.layer_id.as_str()));
    }
    if candidate_layers.is_empty() {
        return Ok(());
    }
    let doc = MaterializedDoc::from_update(merged).map_err(|_| RasterGuardError::InvalidPayload)?;
    for (page_id, layer_id) in candidate_layers {
        if is_layer_group_locked(&doc, page_id, layer_id) {
            return Err(RasterGuardError::InvalidPayload);
        }
    }
    Ok(())
}
