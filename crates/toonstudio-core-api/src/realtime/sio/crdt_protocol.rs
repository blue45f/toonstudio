#![forbid(unsafe_code)]
//! 실시간 CRDT 전송 형식 협상(`studio:crdt:wire:select`), `binary-v1` 및 `base64-v4` 핸들러,
//! 사용자·작품 단위 쿼터 제한기, 영속성 저장소 주입 경계(`CrdtPersistenceStore`).
//!
//! ## 영속성 경계 메모
//! PG17 정본 마이그레이션 `0005`(`creator_work_crdt_update`, `creator_work_crdt_update_receipt`,
//! `creator_work_crdt_snapshot`) 저장소는 `crate::realtime::sio::pg17_crdt_store::Pg17CrdtPersistenceStore`가
//! 순수 Rust Yjs v1 코덱(`crate::realtime::yjs_protocol_v1`)과 결합해 구현하며, `studio-live` PG17 도메인 활성 시
//! `CoreState::try_with_storage`에서 `RealtimeHub::set_crdt_store`로 자동 주입된다.
//! 외부 저장소가 주입되지 않으면(`RealtimeHub::has_durable_crdt_store() == false`) 인메모리
//! `CrdtRoomState`와 연결 수명 기준 멱등 영수증으로만 동작하며, `edit` 권한이 없거나 검증되지
//! 않은 `writeContext`가 실린 쓰기 요청은 모두 fail-closed(`forbidden`)로 거절한다.

use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::Arc;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::bg3d_bundle_chain::parse_scoped_write_context;
use crate::realtime::crdt_bridge::{
    decode_tscr_envelope, encode_tscr_envelope, TscrKind, YjsStateVector,
    MAX_CRDT_STATE_VECTOR_BYTES, MAX_CRDT_UPDATE_BYTES, TSCR_HEADER_LEN,
};
use crate::realtime::signal::relay::room_key_for_work;
pub use crate::realtime::sio::crdt_state::{
    CrdtApplyUpdateInput, CrdtApplyUpdateOutput, CrdtPersistenceStore, CrdtQuotaLimiter,
    CrdtStoreError, CrdtSyncPayload,
};
pub(crate) use crate::realtime::sio::crdt_state::{
    cleanup_crdt_wire_connection_locked, cleanup_crdt_wire_for_work_locked,
    clear_crdt_receipts_for_empty_room_locked, execute_apply_update_with_admission_locked,
    execute_sync_with_admission_locked, issue_join_crdt_wire_epoch_locked, map_store_error,
    sync_crdt_node_load_counts_locked, CrdtWireState,
};
use crate::realtime::sio::packet::{resolve_binary_placeholder, SioPacket, SioPacketKind};
use crate::realtime::sio::room_types::{
    ack_err, ack_ok, is_valid_rfc_uuid, parse_bounded_identifier, require_strict_object,
    utf16_len, SioHandlerAck, MAX_WORK_ID_LEN,
};
use crate::realtime::sio::screen_voice::room_members;
use crate::realtime::sio::server::{HubInner, RealtimeHub};
use crate::realtime::sio::sink::{ClientSink, OutboundFrame};
use crate::realtime::ws::frame::{encode_server_frame, OpCode};
use crate::realtime::ws::handshake::{base64_std_decode, base64_std_encode};

pub const STUDIO_CRDT_PROTOCOL_VERSION: u64 = 8;
pub const STUDIO_CRDT_BINARY_WIRE_VERSION: u64 = 1;
pub const STUDIO_CRDT_BINARY_WIRE_FORMAT: &str = "binary-v1";
pub const STUDIO_CRDT_LEGACY_WIRE_FORMAT: &str = "base64-v4";
pub const STUDIO_CRDT_SUPPORTED_WIRE_FORMATS: [&str; 2] = [
    STUDIO_CRDT_BINARY_WIRE_FORMAT,
    STUDIO_CRDT_LEGACY_WIRE_FORMAT,
];

pub const STUDIO_CRDT_WIRE_SELECT_EVENT: &str = "studio:crdt:wire:select";
pub const STUDIO_CRDT_BINARY_SYNC_EVENT: &str = "studio:crdt:sync:binary:v1";
pub const STUDIO_CRDT_BINARY_UPDATE_EVENT: &str = "studio:crdt:update:binary:v1";
pub const STUDIO_CRDT_BINARY_REMOTE_EVENT: &str = "studio:crdt:remote:binary:v1";
pub const STUDIO_CRDT_SYNC_EVENT: &str = "studio:crdt:sync";
pub const STUDIO_CRDT_UPDATE_EVENT: &str = "studio:crdt:update";

pub const STUDIO_CRDT_SYNC_CHUNK_MAX_BYTES: usize = 40 * 1_024;
pub const STUDIO_CRDT_BINARY_SYNC_FRAGMENT_MAX_BYTES: usize = 40 * 1_024;
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;
const MAX_REQUEST_ID_LEN: usize = 160;
const MAX_READER_CAPABILITIES: usize = 16;
const MAX_READER_CAPABILITY_LEN: usize = 64;

pub fn is_crdt_wire_event(event_name: &str) -> bool {
    matches!(
        event_name,
        STUDIO_CRDT_WIRE_SELECT_EVENT
            | STUDIO_CRDT_BINARY_SYNC_EVENT
            | STUDIO_CRDT_BINARY_UPDATE_EVENT
            | STUDIO_CRDT_SYNC_EVENT
            | STUDIO_CRDT_UPDATE_EVENT
    )
}

#[cfg(test)]
pub(crate) fn dispatch_crdt_wire_event_at_ms(
    guard: &mut HubInner,
    conn_id: &str,
    event_name: &str,
    payload: &Value,
    binaries: &[Vec<u8>],
    now_ms: u64,
    broadcasts: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> SioHandlerAck {
    dispatch_crdt_wire_event_with_admission_at_ms(
        guard, conn_id, event_name, payload, binaries, now_ms, false, broadcasts,
    )
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn dispatch_crdt_wire_event_with_admission_at_ms(
    guard: &mut HubInner,
    conn_id: &str,
    event_name: &str,
    payload: &Value,
    binaries: &[Vec<u8>],
    now_ms: u64,
    already_admitted: bool,
    broadcasts: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> SioHandlerAck {
    match event_name {
        STUDIO_CRDT_WIRE_SELECT_EVENT => {
            SioHandlerAck::Json(handle_wire_select_locked(guard, conn_id, payload))
        }
        STUDIO_CRDT_BINARY_SYNC_EVENT => {
            handle_binary_sync_locked(guard, conn_id, payload, binaries, now_ms, already_admitted)
        }
        STUDIO_CRDT_BINARY_UPDATE_EVENT => SioHandlerAck::Json(handle_binary_update_locked(
            guard, conn_id, payload, binaries, now_ms, already_admitted, broadcasts,
        )),
        STUDIO_CRDT_SYNC_EVENT => {
            SioHandlerAck::Json(handle_legacy_sync_locked(guard, conn_id, payload, now_ms, already_admitted))
        }
        STUDIO_CRDT_UPDATE_EVENT => SioHandlerAck::Json(handle_legacy_update_locked(
            guard, conn_id, payload, now_ms, already_admitted, broadcasts,
        )),
        _ => SioHandlerAck::Json(ack_err(
            "invalid_payload",
            "지원하지 않는 CRDT 이벤트예요.",
        )),
    }
}

fn handle_wire_select_locked(guard: &mut HubInner, conn_id: &str, payload: &Value) -> Value {
    let Some(obj) = require_strict_object(
        payload,
        &[
            "protocolVersion",
            "wireVersion",
            "workId",
            "format",
            "selectionEpoch",
            "readerCapabilities",
        ],
    ) else {
        return ack_err("invalid_payload", "CRDT 전송 형식 선택 정보가 올바르지 않아요.");
    };
    let (Some(work_id), Some(epoch)) = (
        parse_common_binary_work_id(obj),
        obj.get("selectionEpoch")
            .and_then(Value::as_str)
            .filter(|s| is_valid_rfc_uuid(s))
            .map(str::to_string),
    ) else {
        return ack_err("invalid_payload", "CRDT 전송 형식 선택 정보가 올바르지 않아요.");
    };
    if obj.get("format").and_then(Value::as_str) != Some(STUDIO_CRDT_BINARY_WIRE_FORMAT)
        || parse_optional_reader_capabilities(obj.get("readerCapabilities")).is_none()
    {
        return ack_err("invalid_payload", "CRDT 전송 형식 선택 정보가 올바르지 않아요.");
    }
    let room_key = room_key_for_work(&work_id);
    let in_room = guard
        .connections
        .get(conn_id)
        .is_some_and(|c| c.rooms.contains(&room_key));
    let epoch_matches = guard
        .crdt_wire
        .selections
        .get(conn_id)
        .is_some_and(|s| s.work_id == work_id && s.selection_epoch == epoch);
    if !in_room || !epoch_matches {
        return ack_err("not_joined", "최신 작업실 참가 정보로 다시 연결해 주세요.");
    }
    if let Some(sel) = guard.crdt_wire.selections.get_mut(conn_id) {
        sel.selected = true;
    }
    guard
        .crdt_wire
        .binary_rooms
        .entry(work_id.clone())
        .or_default()
        .insert(conn_id.to_string());
    sync_crdt_node_load_counts_locked(guard);
    ack_ok(json!({
        "protocolVersion": STUDIO_CRDT_PROTOCOL_VERSION,
        "wireVersion": STUDIO_CRDT_BINARY_WIRE_VERSION,
        "workId": work_id,
        "format": STUDIO_CRDT_BINARY_WIRE_FORMAT,
        "selectionEpoch": epoch,
        "selected": true,
    }))
}

fn handle_binary_sync_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    binaries: &[Vec<u8>],
    now_ms: u64,
    already_admitted: bool,
) -> SioHandlerAck {
    let Some(obj) = require_strict_object(
        payload,
        &[
            "protocolVersion",
            "wireVersion",
            "workId",
            "requestId",
            "stateVector",
            "readerCapabilities",
        ],
    ) else {
        return SioHandlerAck::Json(ack_err(
            "invalid_payload",
            "바이너리 CRDT 동기화 요청이 올바르지 않아요.",
        ));
    };
    let (Some(work_id), Some(request_id), Some(readers), Some(sv_bytes)) = (
        parse_common_binary_work_id(obj),
        parse_bounded_identifier(obj.get("requestId"), MAX_REQUEST_ID_LEN),
        parse_optional_reader_capabilities(obj.get("readerCapabilities")),
        decode_placeholder_tscr(obj.get("stateVector"), binaries, TscrKind::StateVector),
    ) else {
        return SioHandlerAck::Json(ack_err(
            "invalid_payload",
            "바이너리 CRDT 동기화 요청이 올바르지 않아요.",
        ));
    };
    let Some(user_id) = require_joined_crdt_user(guard, conn_id, &work_id, true) else {
        return SioHandlerAck::Json(ack_err(
            "not_joined",
            "바이너리 공동 편집 채널을 다시 선택해 주세요.",
        ));
    };
    if !guard.crdt_wire.quota.consume_sync(&user_id, &work_id, now_ms) {
        return SioHandlerAck::Json(ack_err(
            "rate_limited",
            "CRDT 전체 동기화 요청이 너무 많아요.",
        ));
    }
    let sync = match execute_sync_with_admission_locked(guard, &work_id, &sv_bytes, &readers, already_admitted) {
        Ok(res) => res,
        Err(err) => return SioHandlerAck::Json(map_store_error(err)),
    };
    let (Ok(diff_env), Ok(sv_env)) = (
        encode_tscr_envelope(TscrKind::SyncDiff, &sync.diff),
        encode_tscr_envelope(TscrKind::StateVector, &sync.server_state_vector),
    ) else {
        return SioHandlerAck::Json(ack_err(
            "internal_error",
            "CRDT 동기화 응답을 구성하지 못했어요.",
        ));
    };
    let mut fragments: Vec<Vec<u8>> = diff_env
        .chunks(STUDIO_CRDT_BINARY_SYNC_FRAGMENT_MAX_BYTES)
        .map(|chunk| chunk.to_vec())
        .collect();
    let fragment_placeholders: Vec<Value> = (0..fragments.len())
        .map(|num| json!({ "_placeholder": true, "num": num }))
        .collect();
    let sv_placeholder_num = fragments.len();
    let wire_bytes = diff_env.len();
    let total_bytes = sync.diff.len();
    let fragment_count = fragments.len();
    fragments.push(sv_env);
    let mut data = serde_json::Map::new();
    data.insert("protocolVersion".into(), json!(STUDIO_CRDT_PROTOCOL_VERSION));
    data.insert("wireVersion".into(), json!(STUDIO_CRDT_BINARY_WIRE_VERSION));
    data.insert("workId".into(), json!(work_id));
    data.insert("requestId".into(), json!(request_id));
    data.insert("transferId".into(), json!(random_uuid_v4()));
    data.insert("fragments".into(), Value::Array(fragment_placeholders));
    data.insert("fragmentCount".into(), json!(fragment_count));
    data.insert("wireBytes".into(), json!(wire_bytes));
    data.insert("totalBytes".into(), json!(total_bytes));
    data.insert(
        "serverStateVector".into(),
        json!({ "_placeholder": true, "num": sv_placeholder_num }),
    );
    data.insert("serverSequence".into(), json!(sync.server_sequence.to_string()));
    if !sync.required_reader_capabilities.is_empty() {
        data.insert(
            "requiredReaderCapabilities".into(),
            json!(sync.required_reader_capabilities),
        );
    }
    SioHandlerAck::Binary {
        attachments: fragments.len(),
        payload: json!({ "ok": true, "data": Value::Object(data) }),
        binaries: fragments,
    }
}

fn handle_binary_update_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    binaries: &[Vec<u8>],
    now_ms: u64,
    already_admitted: bool,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) = require_strict_object(
        payload,
        &[
            "protocolVersion",
            "wireVersion",
            "workId",
            "updateId",
            "clientSequence",
            "update",
            "writeContext",
            "readerCapabilities",
        ],
    ) else {
        return ack_err("invalid_payload", "바이너리 CRDT 편집 업데이트가 올바르지 않아요.");
    };
    let (Some(work_id), Some(update_id), Some(_client_seq), Some(readers), Some(update_bytes)) = (
        parse_common_binary_work_id(obj),
        obj.get("updateId")
            .and_then(Value::as_str)
            .filter(|s| is_valid_rfc_uuid(s))
            .map(str::to_string),
        parse_positive_safe_int(obj.get("clientSequence")),
        parse_optional_reader_capabilities(obj.get("readerCapabilities")),
        decode_placeholder_tscr(obj.get("update"), binaries, TscrKind::Update),
    ) else {
        return ack_err("invalid_payload", "바이너리 CRDT 편집 업데이트가 올바르지 않아요.");
    };
    let write_context_raw = match obj.get("writeContext") {
        None => None,
        Some(v) if v.is_object() => Some(v),
        Some(_) => return ack_err("invalid_payload", "바이너리 CRDT 편집 업데이트가 올바르지 않아요."),
    };
    let Some((user_id, can_edit)) = require_joined_crdt_actor(guard, conn_id, &work_id, true) else {
        return ack_err("not_joined", "바이너리 공동 편집 채널을 다시 선택해 주세요.");
    };
    if !guard
        .crdt_wire
        .quota
        .consume_update(&user_id, &work_id, update_bytes.len(), now_ms)
    {
        return ack_err("rate_limited", "CRDT 편집 업데이트 전송이 너무 빨라요.");
    }
    let store_supports_scoped = guard
        .crdt_wire
        .store
        .as_ref()
        .is_some_and(|s| s.supports_scoped_write());
    if (!can_edit && write_context_raw.is_none()) || (write_context_raw.is_some() && !store_supports_scoped) {
        return ack_err("forbidden", "이 작품을 편집할 권한이 없어요.");
    }
    let write_context = match write_context_raw {
        None => None,
        Some(v) => match parse_scoped_write_context(v) {
            Ok(validated) => Some(validated),
            Err(_) => {
                return ack_err("invalid_payload", "바이너리 CRDT 편집 업데이트가 올바르지 않아요.");
            }
        },
    };
    let applied = match execute_apply_update_with_admission_locked(
        guard,
        CrdtApplyUpdateInput {
            work_id: work_id.clone(),
            update_id,
            actor_user_id: user_id,
            payload: update_bytes,
            reader_capabilities: readers,
            write_context,
            now_ms,
        },
        already_admitted,
    ) {
        Ok(res) => res,
        Err(err) => return map_store_error(err),
    };
    let mut ack_data = serde_json::Map::new();
    ack_data.insert("protocolVersion".into(), json!(STUDIO_CRDT_PROTOCOL_VERSION));
    ack_data.insert("wireVersion".into(), json!(STUDIO_CRDT_BINARY_WIRE_VERSION));
    ack_data.insert("workId".into(), json!(work_id));
    ack_data.insert("updateId".into(), json!(applied.update_id));
    ack_data.insert("serverSequence".into(), json!(applied.server_sequence.to_string()));
    ack_data.insert("duplicate".into(), json!(applied.duplicate));
    if !applied.required_reader_capabilities.is_empty() {
        ack_data.insert(
            "requiredReaderCapabilities".into(),
            json!(applied.required_reader_capabilities),
        );
    }
    if !applied.duplicate {
        broadcast_legacy_update_locked(guard, conn_id, &work_id, &applied, outgoing);
        broadcast_binary_remote_locked(guard, conn_id, &work_id, &applied, outgoing);
    }
    ack_ok(Value::Object(ack_data))
}

fn handle_legacy_sync_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    already_admitted: bool,
) -> Value {
    let Some(obj) = require_strict_object(
        payload,
        &[
            "protocolVersion",
            "workId",
            "requestId",
            "stateVector",
            "readerCapabilities",
        ],
    ) else {
        return ack_err("invalid_payload", "CRDT 동기화 요청이 올바르지 않아요.");
    };
    let (Some(work_id), Some(request_id), Some(readers), Some(sv_bytes)) = (
        parse_common_legacy_work_id(obj),
        parse_bounded_identifier(obj.get("requestId"), MAX_REQUEST_ID_LEN),
        parse_optional_reader_capabilities(obj.get("readerCapabilities")),
        decode_canonical_b64_bounded(obj.get("stateVector"), MAX_CRDT_STATE_VECTOR_BYTES),
    ) else {
        return ack_err("invalid_payload", "CRDT 동기화 요청이 올바르지 않아요.");
    };
    if YjsStateVector::decode(&sv_bytes).is_err() {
        return ack_err("invalid_payload", "CRDT 동기화 요청이 올바르지 않아요.");
    }
    let Some(user_id) = require_joined_crdt_user(guard, conn_id, &work_id, false) else {
        return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
    };
    if !guard.crdt_wire.quota.consume_sync(&user_id, &work_id, now_ms) {
        return ack_err("rate_limited", "CRDT 전체 동기화 요청이 너무 많아요.");
    }
    let sync = match execute_sync_with_admission_locked(guard, &work_id, &sv_bytes, &readers, already_admitted) {
        Ok(res) => res,
        Err(err) => return map_store_error(err),
    };
    let chunks: Vec<String> = sync
        .diff
        .chunks(STUDIO_CRDT_SYNC_CHUNK_MAX_BYTES)
        .map(base64_std_encode)
        .collect();
    let mut data = serde_json::Map::new();
    data.insert("protocolVersion".into(), json!(STUDIO_CRDT_PROTOCOL_VERSION));
    data.insert("workId".into(), json!(work_id));
    data.insert("requestId".into(), json!(request_id));
    data.insert("transferId".into(), json!(random_uuid_v4()));
    data.insert("chunkCount".into(), json!(chunks.len()));
    data.insert("chunks".into(), json!(chunks));
    data.insert("totalBytes".into(), json!(sync.diff.len()));
    data.insert(
        "serverStateVector".into(),
        json!(base64_std_encode(&sync.server_state_vector)),
    );
    data.insert("serverSequence".into(), json!(sync.server_sequence.to_string()));
    if !sync.required_reader_capabilities.is_empty() {
        data.insert(
            "requiredReaderCapabilities".into(),
            json!(sync.required_reader_capabilities),
        );
    }
    ack_ok(Value::Object(data))
}

fn handle_legacy_update_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    already_admitted: bool,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) = require_strict_object(
        payload,
        &[
            "protocolVersion",
            "workId",
            "updateId",
            "clientSequence",
            "update",
            "writeContext",
            "readerCapabilities",
        ],
    ) else {
        return ack_err("invalid_payload", "CRDT 편집 업데이트가 올바르지 않아요.");
    };
    let (Some(work_id), Some(update_id), Some(_client_seq), Some(readers), Some(update_bytes)) = (
        parse_common_legacy_work_id(obj),
        obj.get("updateId")
            .and_then(Value::as_str)
            .filter(|s| is_valid_rfc_uuid(s))
            .map(str::to_string),
        parse_positive_safe_int(obj.get("clientSequence")),
        parse_optional_reader_capabilities(obj.get("readerCapabilities")),
        decode_canonical_b64_bounded(obj.get("update"), MAX_CRDT_UPDATE_BYTES),
    ) else {
        return ack_err("invalid_payload", "CRDT 편집 업데이트가 올바르지 않아요.");
    };
    let write_context_raw = match obj.get("writeContext") {
        None => None,
        Some(v) if v.is_object() => Some(v),
        Some(_) => return ack_err("invalid_payload", "CRDT 편집 업데이트가 올바르지 않아요."),
    };
    let Some((user_id, can_edit)) = require_joined_crdt_actor(guard, conn_id, &work_id, false) else {
        return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
    };
    if !guard
        .crdt_wire
        .quota
        .consume_update(&user_id, &work_id, update_bytes.len(), now_ms)
    {
        return ack_err("rate_limited", "CRDT 편집 업데이트 전송이 너무 빨라요.");
    }
    let store_supports_scoped = guard
        .crdt_wire
        .store
        .as_ref()
        .is_some_and(|s| s.supports_scoped_write());
    if (!can_edit && write_context_raw.is_none()) || (write_context_raw.is_some() && !store_supports_scoped) {
        return ack_err("forbidden", "이 작품을 편집할 권한이 없어요.");
    }
    let write_context = match write_context_raw {
        None => None,
        Some(v) => match parse_scoped_write_context(v) {
            Ok(validated) => Some(validated),
            Err(_) => {
                return ack_err("invalid_payload", "CRDT 편집 업데이트가 올바르지 않아요.");
            }
        },
    };
    let applied = match execute_apply_update_with_admission_locked(
        guard,
        CrdtApplyUpdateInput {
            work_id: work_id.clone(),
            update_id,
            actor_user_id: user_id,
            payload: update_bytes,
            reader_capabilities: readers,
            write_context,
            now_ms,
        },
        already_admitted,
    ) {
        Ok(res) => res,
        Err(err) => return map_store_error(err),
    };
    let mut ack_data = serde_json::Map::new();
    ack_data.insert("protocolVersion".into(), json!(STUDIO_CRDT_PROTOCOL_VERSION));
    ack_data.insert("workId".into(), json!(work_id));
    ack_data.insert("updateId".into(), json!(applied.update_id));
    ack_data.insert("serverSequence".into(), json!(applied.server_sequence.to_string()));
    ack_data.insert(
        "serverStateVector".into(),
        json!(base64_std_encode(&applied.server_state_vector)),
    );
    ack_data.insert("duplicate".into(), json!(applied.duplicate));
    if !applied.required_reader_capabilities.is_empty() {
        ack_data.insert(
            "requiredReaderCapabilities".into(),
            json!(applied.required_reader_capabilities),
        );
    }
    if !applied.duplicate {
        broadcast_legacy_update_locked(guard, conn_id, &work_id, &applied, outgoing);
    }
    ack_ok(Value::Object(ack_data))
}

fn broadcast_legacy_update_locked(
    guard: &HubInner,
    sender_conn_id: &str,
    work_id: &str,
    applied: &CrdtApplyUpdateOutput,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) {
    let nsp = guard
        .connections
        .get(sender_conn_id)
        .map(|c| c.nsp.clone())
        .unwrap_or_else(|| "/studio-live".to_string());
    let mut remote = serde_json::Map::new();
    remote.insert("protocolVersion".into(), json!(STUDIO_CRDT_PROTOCOL_VERSION));
    remote.insert("workId".into(), json!(work_id));
    remote.insert("updateId".into(), json!(applied.update_id));
    remote.insert("serverSequence".into(), json!(applied.server_sequence.to_string()));
    remote.insert("update".into(), json!(base64_std_encode(&applied.applied_payload)));
    if !applied.required_reader_capabilities.is_empty() {
        remote.insert(
            "requiredReaderCapabilities".into(),
            json!(applied.required_reader_capabilities),
        );
    }
    let room_key = room_key_for_work(work_id);
    let members = room_members(guard, &room_key);
    let ev = SioPacket::event(&nsp, None, STUDIO_CRDT_UPDATE_EVENT, vec![Value::Object(remote)]);
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, Some(sender_conn_id), ev, outgoing);
}

fn broadcast_binary_remote_locked(
    guard: &HubInner,
    sender_conn_id: &str,
    work_id: &str,
    applied: &CrdtApplyUpdateOutput,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) {
    let Some(targets) = guard.crdt_wire.binary_rooms.get(work_id) else {
        return;
    };
    let Ok(envelope) = encode_tscr_envelope(TscrKind::Update, &applied.applied_payload) else {
        return;
    };
    let nsp = guard
        .connections
        .get(sender_conn_id)
        .map(|c| c.nsp.clone())
        .unwrap_or_else(|| "/studio-live".to_string());
    let mut remote = serde_json::Map::new();
    remote.insert("protocolVersion".into(), json!(STUDIO_CRDT_PROTOCOL_VERSION));
    remote.insert("wireVersion".into(), json!(STUDIO_CRDT_BINARY_WIRE_VERSION));
    remote.insert("workId".into(), json!(work_id));
    remote.insert("updateId".into(), json!(applied.update_id));
    remote.insert("serverSequence".into(), json!(applied.server_sequence.to_string()));
    remote.insert("update".into(), json!({ "_placeholder": true, "num": 0 }));
    if !applied.required_reader_capabilities.is_empty() {
        remote.insert(
            "requiredReaderCapabilities".into(),
            json!(applied.required_reader_capabilities),
        );
    }
    let relay_header: Arc<str> = Arc::from(
        SioPacket {
            kind: SioPacketKind::BinaryEvent,
            attachments: 1,
            nsp: nsp.clone(),
            id: None,
            data: Some(json!([STUDIO_CRDT_BINARY_REMOTE_EVENT, Value::Object(remote)])),
        }
        .encode(),
    );
    let head_eio = format!("4{relay_header}");
    let head_ws = Bytes::from(encode_server_frame(OpCode::Text, head_eio.as_bytes()));
    let bin_ws = Bytes::from(encode_server_frame(OpCode::Binary, &envelope));
    let shared_bin = Bytes::from(envelope);
    RealtimeHub::publish_binary_room_broadcast(
        guard,
        &room_key_for_work(work_id),
        &nsp,
        Some(sender_conn_id),
        true,
        Some(work_id),
        &relay_header,
        &shared_bin,
    );
    for pid in targets {
        if pid == sender_conn_id {
            continue;
        }
        if let Some(peer) = guard.connections.get(pid) {
            outgoing.push((
                peer.sink.clone(),
                vec![OutboundFrame::PreencodedBinaryEvent {
                    head_ws: head_ws.clone(),
                    bin_ws: bin_ws.clone(),
                    header_sio_text: Arc::clone(&relay_header),
                    binary: shared_bin.clone(),
                }],
            ));
        }
    }
}

fn require_joined_crdt_user(
    guard: &HubInner,
    conn_id: &str,
    work_id: &str,
    require_binary: bool,
) -> Option<String> {
    let room_key = room_key_for_work(work_id);
    let conn = guard.connections.get(conn_id)?;
    if !conn.rooms.contains(&room_key) {
        return None;
    }
    if require_binary
        && !guard
            .crdt_wire
            .selections
            .get(conn_id)
            .is_some_and(|s| s.work_id == work_id && s.selected)
    {
        return None;
    }
    Some(conn.user_id.clone())
}

fn require_joined_crdt_actor(
    guard: &HubInner,
    conn_id: &str,
    work_id: &str,
    require_binary: bool,
) -> Option<(String, bool)> {
    let user_id = require_joined_crdt_user(guard, conn_id, work_id, require_binary)?;
    let can_edit = guard
        .connections
        .get(conn_id)
        .is_some_and(|c| c.meta.capabilities.edit);
    Some((user_id, can_edit))
}

pub(crate) fn parse_common_legacy_work_id(obj: &serde_json::Map<String, Value>) -> Option<String> {
    if obj.get("protocolVersion").and_then(Value::as_u64) != Some(STUDIO_CRDT_PROTOCOL_VERSION) {
        return None;
    }
    parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN)
}

pub(crate) fn parse_common_binary_work_id(obj: &serde_json::Map<String, Value>) -> Option<String> {
    if obj.get("wireVersion").and_then(Value::as_u64) != Some(STUDIO_CRDT_BINARY_WIRE_VERSION) {
        return None;
    }
    parse_common_legacy_work_id(obj)
}

fn parse_positive_safe_int(value: Option<&Value>) -> Option<u64> {
    let num = value?.as_u64()?;
    (1..=MAX_SAFE_INTEGER).contains(&num).then_some(num)
}

fn parse_optional_reader_capabilities(value: Option<&Value>) -> Option<Vec<String>> {
    let Some(raw) = value else {
        return Some(Vec::new());
    };
    let arr = raw.as_array()?;
    if arr.len() > MAX_READER_CAPABILITIES {
        return None;
    }
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let cap = item.as_str()?;
        let len = utf16_len(cap);
        if len == 0 || len > MAX_READER_CAPABILITY_LEN {
            return None;
        }
        let mut chars = cap.bytes();
        let first_ok = chars
            .next()
            .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
        let rest_ok = chars.all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-'
        });
        if !first_ok || !rest_ok || out.iter().any(|existing| existing == cap) {
            return None;
        }
        out.push(cap.to_string());
    }
    Some(out)
}

fn decode_canonical_b64_bounded(value: Option<&Value>, max_bytes: usize) -> Option<Vec<u8>> {
    let raw = value?.as_str()?;
    let max_b64_len = max_bytes.div_ceil(3) * 4;
    if raw.len() < 4 || raw.len() > max_b64_len {
        return None;
    }
    let decoded = base64_std_decode(raw)?;
    (!decoded.is_empty() && decoded.len() <= max_bytes).then_some(decoded)
}

fn decode_placeholder_tscr(
    field: Option<&Value>,
    binaries: &[Vec<u8>],
    expected_kind: TscrKind,
) -> Option<Vec<u8>> {
    if binaries.len() != 1 {
        return None;
    }
    let raw = resolve_binary_placeholder(field?, binaries)?;
    if raw.len() < TSCR_HEADER_LEN || raw[7] != 0 || raw[10] != 0 || raw[11] != 0 {
        return None;
    }
    if u16::from_be_bytes([raw[8], raw[9]]) as usize != TSCR_HEADER_LEN {
        return None;
    }
    let env = decode_tscr_envelope(&raw).ok()?;
    if env.kind != expected_kind || env.payload.is_empty() {
        return None;
    }
    if matches!(expected_kind, TscrKind::StateVector)
        && YjsStateVector::decode(&env.payload).is_err()
    {
        return None;
    }
    Some(env.payload)
}
