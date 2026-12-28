#![forbid(unsafe_code)]
//! `/api/studio/strokes/tsh1` 실서비스 바이너리 스트로크 동기화 및 `toonstudio-rust-db` HLC WAL 영속화 라우트.
//!
//! - 브라우저(`apps/web`)가 전송한 단일 `TSH1` 프레임 또는 `TSHB` 멀티 스트로크 바이너리 배치를 무JSON으로 검증한다.
//! - `toonstudio-rust-db::hlc_stroke_store::HlcStrokeWalStore`에 그룹 커밋(`append_tsh1_batch`) 및 증분 디스크 WAL(`flush_to_file`)로 기록한다.
//! - 16-샤드 격리 `CrdtRoomState` 및 `RealtimeDataPlaneState`에 동시 미러링해 모든 실시간 협업 피어가 동일한 `MaterialDomain` 상태 해시로 수렴하도록 보장한다.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::json;
use studio_crdt_sync_kernel::{
    derive_tsh1_stroke_id, encode_tshb_wire_batch, encode_tsht_tombstone_wire,
    verify_and_decode_tshb_wire_batch, verify_and_decode_tsht_tombstone_wire,
    verify_and_parse_tsh1_wire, HlcStrokeChunkOp, HlcTimestamp, LayerDomainKind,
    TshbBatchEntryInput, TSH1_WIRE_MAGIC, TSHB_WIRE_MAGIC, TSHT_WIRE_MAGIC,
};
use studio_realtime_data_plane::RealtimeDataPlaneState;
use toonstudio_rust_db::hlc_stroke_store::{HlcStrokeBatchItem, HlcStrokeWalStore};

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::realtime::crdt_bridge::{wrap_stroke_wire_in_tscr_envelope, CrdtRoomState};
use crate::realtime::sio::server::RealtimeHub;
use crate::security_middleware::{ApiError, RequestContext};

const STROKE_API_PATH: &str = "/api/studio/strokes/tsh1";
const MAX_TSH1_WIRE_BODY_BYTES: usize = 8 * 1024 * 1024;
const ROOM_SHARD_COUNT: usize = 16;

pub struct StudioStrokeTsh1Service {
    wal_store: Mutex<HlcStrokeWalStore>,
    wal_path: Option<PathBuf>,
    recovered_truncated_bytes: usize,
    room_shards: [Mutex<BTreeMap<String, CrdtRoomState>>; ROOM_SHARD_COUNT],
}

impl Default for StudioStrokeTsh1Service {
    fn default() -> Self {
        Self::new_in_memory()
    }
}

impl StudioStrokeTsh1Service {
    pub fn new_in_memory() -> Self {
        Self {
            wal_store: Mutex::new(HlcStrokeWalStore::new()),
            wal_path: None,
            recovered_truncated_bytes: 0,
            room_shards: std::array::from_fn(|_| Mutex::new(BTreeMap::new())),
        }
    }

    pub fn open_with_file(path: impl AsRef<Path>) -> Result<Self, String> {
        let wal_path = path.as_ref().to_path_buf();
        let (store, truncated) = HlcStrokeWalStore::open_or_recover_file(&wal_path)
            .map_err(|_| "failed to open HLC stroke WAL".to_string())?;
        Ok(Self {
            wal_store: Mutex::new(store),
            wal_path: Some(wal_path),
            recovered_truncated_bytes: truncated,
            room_shards: std::array::from_fn(|_| Mutex::new(BTreeMap::new())),
        })
    }

    pub fn open_from_env() -> Result<Self, String> {
        if let Ok(explicit) = std::env::var("TOONSTUDIO_STROKE_WAL_PATH") {
            let trimmed = explicit.trim();
            if !trimmed.is_empty() {
                return Self::open_with_file(trimmed);
            }
        }
        if let Ok(db_path) = std::env::var("TOONSTUDIO_RUST_DB_PATH") {
            let trimmed = db_path.trim();
            if !trimmed.is_empty() {
                let derived = format!("{trimmed}.strokes.tshs");
                return Self::open_with_file(derived);
            }
        }
        Ok(Self::new_in_memory())
    }

    pub fn recovered_truncated_bytes(&self) -> usize {
        self.recovered_truncated_bytes
    }

    #[inline]
    fn room_shard_index(room_id: &str) -> usize {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        for &b in room_id.as_bytes() {
            h ^= u64::from(b);
            h = h.wrapping_mul(0x0100_0000_01b3);
        }
        (h as usize) & (ROOM_SHARD_COUNT - 1)
    }

    fn scoped_domain_key(room_id: &str, domain_id: &str) -> String {
        format!("{}:{room_id}{domain_id}", room_id.len())
    }

    /// 순수 바이너리 WebSocket(`TSCR` 내부 `TSHB`·`TSHT`) 프레임을 WAL 및 16-샤드 CRDT에 즉시 반영한다.
    pub fn ingest_raw_binary_wire(
        &self,
        room_id: &str,
        default_domain: &str,
        wire_bytes: &[u8],
        realtime_plane: Option<&RealtimeDataPlaneState>,
    ) -> Result<(), String> {
        if wire_bytes.len() > MAX_TSH1_WIRE_BODY_BYTES {
            return Err("stroke frame exceeds limit".into());
        }
        let wall_ms = unix_timestamp_ms();
        if wire_bytes.len() >= 36 && wire_bytes[0..4] == TSHT_WIRE_MAGIC {
            let t = verify_and_decode_tsht_tombstone_wire(wire_bytes).map_err(str::to_string)?;
            let scoped = Self::scoped_domain_key(room_id, t.material_domain_id);
            {
                let mut wal = self.wal_store.lock().map_err(|_| "stroke storage unavailable".to_string())?;
                wal.append_tombstone(
                    &scoped,
                    t.fencing_epoch,
                    t.hlc_packed,
                    t.actor_id,
                    t.stroke_id,
                )
                .map_err(|_| "stroke tombstone rejected".to_string())?;
                if let Some(p) = self.wal_path.as_deref() {
                    wal.flush_to_file(p).map_err(|_| "stroke storage write failed".to_string())?;
                }
            }
            let ts = HlcTimestamp {
                packed: t.hlc_packed,
                actor_id: t.actor_id,
            };
            let op = HlcStrokeChunkOp {
                stroke_id: t.stroke_id.to_string(),
                material_domain_id: t.material_domain_id.to_string(),
                layer_kind: LayerDomainKind::Coloring,
                fencing_epoch: t.fencing_epoch,
                creation_hlc: ts,
                mutation_hlc: ts,
                payload_leb128: None,
            };
            if let Ok(mut shard) = self.room_shards[Self::room_shard_index(room_id)].lock() {
                let room = shard
                    .entry(room_id.to_string())
                    .or_insert_with(|| CrdtRoomState::new(1));
                let _ = room
                    .kernel
                    .apply_remote_stroke_batch(std::slice::from_ref(&op), wall_ms);
                room.state_version += 1;
            }
            if let Some(p) = realtime_plane {
                let _ = p.mirror_stroke_ops_no_digest(room_id, std::slice::from_ref(&op), wall_ms);
            }
        } else if wire_bytes.len() >= 16 && wire_bytes[0..4] == TSHB_WIRE_MAGIC {
            let (_, entries) =
                verify_and_decode_tshb_wire_batch(wire_bytes).map_err(str::to_string)?;
            let mut scoped_keys = Vec::with_capacity(entries.len());
            let mut sids = Vec::with_capacity(entries.len());
            let mut ops = Vec::with_capacity(entries.len());
            for e in &entries {
                let dom = if e.material_domain_id.is_empty() {
                    default_domain
                } else {
                    e.material_domain_id
                };
                let sid = if e.stroke_id.is_empty() {
                    derive_tsh1_stroke_id(&e.header)
                } else {
                    e.stroke_id.to_string()
                };
                let ts = HlcTimestamp {
                    packed: e.header.hlc_packed,
                    actor_id: e.header.actor_id,
                };
                scoped_keys.push(Self::scoped_domain_key(room_id, dom));
                ops.push(HlcStrokeChunkOp {
                    stroke_id: sid.clone(),
                    material_domain_id: dom.to_string(),
                    layer_kind: LayerDomainKind::Coloring,
                    fencing_epoch: e.fencing_epoch,
                    creation_hlc: ts,
                    mutation_hlc: ts,
                    payload_leb128: Some(e.tsh1_bytes.to_vec()),
                });
                sids.push(sid);
            }
            {
                let mut wal = self.wal_store.lock().map_err(|_| "stroke storage unavailable".to_string())?;
                let items: Vec<HlcStrokeBatchItem<'_>> = entries
                    .iter()
                    .enumerate()
                    .map(|(i, e)| HlcStrokeBatchItem {
                        material_domain_id: scoped_keys[i].as_str(),
                        fencing_epoch: e.fencing_epoch,
                        stroke_id: sids[i].as_str(),
                        tsh1_frame: e.tsh1_bytes,
                    })
                    .collect();
                wal.append_tsh1_batch(&items).map_err(|_| "stroke batch rejected".to_string())?;
                if let Some(p) = self.wal_path.as_deref() {
                    wal.flush_to_file(p).map_err(|_| "stroke storage write failed".to_string())?;
                }
            }
            if let Ok(mut shard) = self.room_shards[Self::room_shard_index(room_id)].lock() {
                let room = shard
                    .entry(room_id.to_string())
                    .or_insert_with(|| CrdtRoomState::new(1));
                let _ = room.kernel.apply_remote_stroke_batch(&ops, wall_ms);
                room.state_version += 1;
            }
        } else {
            return Err("unsupported stroke frame".into());
        }
        Ok(())
    }
}

pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &super::CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let pg17 = super::studio_stroke_access::is_pg17_stroke_access_active(&state.config);
    handle_inner(req, ctx, &state.stroke_tsh1, state.realtime_plane.as_ref(), Some(&state.realtime_hub), &state.creator_studio, pg17, state.pg_rw.as_deref())
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    service: &StudioStrokeTsh1Service,
    realtime_plane: Option<&RealtimeDataPlaneState>,
    realtime_hub: Option<&RealtimeHub>,
    creator_state: &super::creator_studio_store::CreatorStudioState,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_inner(req, ctx, service, realtime_plane, realtime_hub, creator_state, false, None)
}

#[allow(clippy::too_many_arguments)]
fn handle_inner(
    req: &HttpRequest,
    ctx: &RequestContext,
    service: &StudioStrokeTsh1Service,
    realtime_plane: Option<&RealtimeDataPlaneState>,
    realtime_hub: Option<&RealtimeHub>,
    creator_state: &super::creator_studio_store::CreatorStudioState,
    pg17_active: bool,
    pg_rw: Option<&crate::pg_rw::PgRwPool>,
) -> Result<Option<HttpResponse>, ApiError> {
    if req.path != STROKE_API_PATH || !matches!(req.method, HttpMethod::Get | HttpMethod::Post | HttpMethod::Delete) {
        return Ok(None);
    }
    let uid = require_authenticated_user(ctx)?;
    let (room_id, default_domain) = resolve_room_and_domain(req)?;
    super::studio_stroke_access::require_access_with_mode(
        pg17_active,
        pg_rw,
        creator_state,
        uid,
        &room_id,
        req.method != HttpMethod::Get,
    )?;
    match req.method {
        HttpMethod::Post => post_strokes(req, room_id, default_domain, service, realtime_plane, realtime_hub, creator_state, pg17_active, pg_rw).map(Some),
        HttpMethod::Get => get_strokes(req, ctx, room_id, default_domain, service).map(Some),
        HttpMethod::Delete => delete_stroke_tombstone(req, room_id, default_domain, service, realtime_plane, realtime_hub, creator_state, pg17_active, pg_rw).map(Some),
        _ => Ok(None),
    }
}

fn internal_wal_err(message: &str) -> ApiError {
    ApiError::new(
        500,
        json!({
            "statusCode": 500,
            "error": "Internal Server Error",
            "code": "STROKE_WAL_INTERNAL_ERROR",
            "message": message,
        }),
    )
}

fn require_authenticated_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn is_valid_identifier(raw: &str, max_len: usize) -> bool {
    !raw.is_empty()
        && raw.len() <= max_len
        && raw.bytes().all(|b| {
            b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b':' | b'.' | b'@' | b'/')
        })
}

fn resolve_room_and_domain(req: &HttpRequest) -> Result<(String, String), ApiError> {
    let room_raw = req
        .query_first("roomId")
        .or_else(|| req.single_header("x-toonstudio-room-id"))
        .map(str::trim)
        .unwrap_or("");
    if !is_valid_identifier(room_raw, 160) {
        return Err(ApiError::bad_request(
            "유효한 roomId 식별자(1~160자)가 필요해요.",
        ));
    }
    let domain_raw = req
        .query_first("materialDomainId")
        .or_else(|| req.single_header("x-toonstudio-material-domain"))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("default-canvas-domain");
    if !is_valid_identifier(domain_raw, 160) {
        return Err(ApiError::bad_request(
            "유효한 materialDomainId 식별자(1~160자)가 아니에요.",
        ));
    }
    Ok((room_raw.to_string(), domain_raw.to_string()))
}

fn parse_layer_kind(req: &HttpRequest) -> LayerDomainKind {
    match req
        .query_first("layerKind")
        .map(str::trim)
        .unwrap_or("coloring")
    {
        "storyboard" => LayerDomainKind::Storyboard,
        "lineart" => LayerDomainKind::Lineart,
        "lettering" => LayerDomainKind::Lettering,
        "bg3d" => LayerDomainKind::Bg3d,
        _ => LayerDomainKind::Coloring,
    }
}

fn parse_u64_param(
    req: &HttpRequest,
    query_key: &str,
    header_key: &str,
    default_val: u64,
) -> Result<u64, ApiError> {
    let Some(raw) = req
        .query_first(query_key)
        .or_else(|| req.single_header(header_key))
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return Ok(default_val);
    };
    raw.parse::<u64>().map_err(|_| {
        ApiError::bad_request(&format!("{query_key} 값이 유효한 64비트 정수가 아니에요."))
    })
}

fn private_json(status: u16, body: &serde_json::Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

struct PreparedStrokeEntry {
    scoped_domain: String,
    raw_domain: String,
    stroke_id: String,
    fencing_epoch: u64,
    hlc_packed: u64,
    actor_id: u32,
    tsh1_bytes: Vec<u8>,
}

#[allow(clippy::too_many_arguments)]
fn post_strokes(
    req: &HttpRequest,
    room_id: String,
    default_domain: String,
    service: &StudioStrokeTsh1Service,
    realtime_plane: Option<&RealtimeDataPlaneState>,
    realtime_hub: Option<&RealtimeHub>,
    creator_state: &super::creator_studio_store::CreatorStudioState,
    pg17_active: bool,
    pg_rw: Option<&crate::pg_rw::PgRwPool>,
) -> Result<HttpResponse, ApiError> {
    if req.body.len() > MAX_TSH1_WIRE_BODY_BYTES {
        return Err(ApiError::new(
            413,
            json!({
                "code": "stroke_payload_too_large",
                "message": "스트로크 바이너리 페이로드가 8MiB 상한을 초과했어요."
            }),
        ));
    }
    if req.body.len() < 16 {
        return Err(ApiError::bad_request(
            "TSH1 또는 TSHB 바이너리 프레임 길이가 너무 짧아요.",
        ));
    }

    let default_epoch = parse_u64_param(req, "fencingEpoch", "x-toonstudio-fencing-epoch", 0)?;
    let layer_kind = parse_layer_kind(req);
    let explicit_stroke_id = req
        .query_first("strokeId")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(sid) = explicit_stroke_id {
        if !is_valid_identifier(sid, 160) {
            return Err(ApiError::bad_request("strokeId 형식이 올바르지 않아요."));
        }
    }

    let body_bytes = req.body.as_ref();
    let (wire_format, prepared): (&'static str, Vec<PreparedStrokeEntry>) = if body_bytes[0..4]
        == TSHB_WIRE_MAGIC
    {
        let (_flags, entries) =
            verify_and_decode_tshb_wire_batch(body_bytes).map_err(ApiError::bad_request)?;
        let mut list = Vec::with_capacity(entries.len());
        for entry in entries {
            let raw_dom = if entry.material_domain_id.is_empty() {
                default_domain.as_str()
            } else {
                if !is_valid_identifier(entry.material_domain_id, 160) {
                    return Err(ApiError::bad_request(
                        "TSHB 엔트리 내 materialDomainId 형식이 올바르지 않아요.",
                    ));
                }
                entry.material_domain_id
            };
            let sid = if entry.stroke_id.is_empty() {
                derive_tsh1_stroke_id(&entry.header)
            } else {
                if !is_valid_identifier(entry.stroke_id, 160) {
                    return Err(ApiError::bad_request(
                        "TSHB 엔트리 내 strokeId 형식이 올바르지 않아요.",
                    ));
                }
                entry.stroke_id.to_string()
            };
            list.push(PreparedStrokeEntry {
                scoped_domain: StudioStrokeTsh1Service::scoped_domain_key(&room_id, raw_dom),
                raw_domain: raw_dom.to_string(),
                stroke_id: sid,
                fencing_epoch: entry.fencing_epoch,
                hlc_packed: entry.header.hlc_packed,
                actor_id: entry.header.actor_id,
                tsh1_bytes: entry.tsh1_bytes.to_vec(),
            });
        }
        ("tshb", list)
    } else if body_bytes.len() >= 28 && body_bytes[0..4] == TSH1_WIRE_MAGIC {
        let header = verify_and_parse_tsh1_wire(body_bytes).map_err(ApiError::bad_request)?;
        let sid = explicit_stroke_id
            .map(str::to_string)
            .unwrap_or_else(|| derive_tsh1_stroke_id(&header));
        let scoped_domain = StudioStrokeTsh1Service::scoped_domain_key(&room_id, &default_domain);
        (
            "tsh1",
            vec![PreparedStrokeEntry {
                scoped_domain,
                raw_domain: default_domain.clone(),
                stroke_id: sid,
                fencing_epoch: default_epoch,
                hlc_packed: header.hlc_packed,
                actor_id: header.actor_id,
                tsh1_bytes: body_bytes.to_vec(),
            }],
        )
    } else {
        return Err(ApiError::bad_request(
            "지원하지 않는 바이너리 스트로크 매직 헤더예요 (TSH1 또는 TSHB 필요).",
        ));
    };

    // 1) toonstudio-rust-db HlcStrokeWalStore 원자 그룹 커밋 + 증분 디스크 플러시
    let (total_samples, committed_wal_records, ordered_domain_count) = {
        let mut wal = service
            .wal_store
            .lock()
            .map_err(|_| internal_wal_err("스트로크 저장소를 일시적으로 사용할 수 없어요."))?;
        let batch_refs: Vec<HlcStrokeBatchItem<'_>> = prepared
            .iter()
            .map(|p| HlcStrokeBatchItem {
                material_domain_id: p.scoped_domain.as_str(),
                fencing_epoch: p.fencing_epoch,
                stroke_id: p.stroke_id.as_str(),
                tsh1_frame: p.tsh1_bytes.as_slice(),
            })
            .collect();
        let samples = wal
            .append_tsh1_batch(&batch_refs)
            .map_err(|_| ApiError::bad_request("스트로크 WAL 기록 요청이 올바르지 않아요."))?;
        if let Some(path) = service.wal_path.as_deref() {
            wal.flush_to_file(path)
                .map_err(|_| internal_wal_err("스트로크 저장소에 기록하지 못했어요."))?;
        }
        let target_scoped = StudioStrokeTsh1Service::scoped_domain_key(&room_id, &default_domain);
        let ordered_cnt = wal.active_domain_stroke_count(&target_scoped);
        (samples, wal.committed_records(), ordered_cnt)
    };

    // 2) 16-샤드 CrdtRoomState 무JSON 병합 (tsh1_bytes 소유권 이동으로 복제 제거)
    let ingested_count = prepared.len();
    let wall_ms = unix_timestamp_ms();
    let mut actor_clocks: Vec<(u64, u64)> = Vec::with_capacity(prepared.len());
    let ops: Vec<HlcStrokeChunkOp> = prepared
        .into_iter()
        .map(|p| {
            let ts = HlcTimestamp {
                packed: p.hlc_packed,
                actor_id: p.actor_id,
            };
            actor_clocks.push((u64::from(p.actor_id), p.hlc_packed));
            HlcStrokeChunkOp {
                stroke_id: p.stroke_id,
                material_domain_id: p.raw_domain,
                layer_kind,
                fencing_epoch: p.fencing_epoch,
                creation_hlc: ts,
                mutation_hlc: ts,
                payload_leb128: Some(p.tsh1_bytes),
            }
        })
        .collect();

    let shard_idx = StudioStrokeTsh1Service::room_shard_index(&room_id);
    let (state_version, canonical_digest) = {
        let mut shard = service.room_shards[shard_idx]
            .lock()
            .map_err(|_| internal_wal_err("스트로크 동기화 상태를 일시적으로 사용할 수 없어요."))?;
        let room = shard
            .entry(room_id.clone())
            .or_insert_with(|| CrdtRoomState::new(1));
        if !ops.is_empty() {
            room.kernel
                .apply_remote_stroke_batch(&ops, wall_ms)
                .map_err(|_| ApiError::bad_request("스트로크 동기화 배치를 적용할 수 없어요."))?;
            room.state_version += 1;
            for (actor, hlc) in actor_clocks {
                room.state_vector
                    .clocks
                    .entry(actor)
                    .and_modify(|prev| *prev = (*prev).max(hlc))
                    .or_insert(hlc);
            }
        }
        (
            room.state_version,
            room.kernel.canonical_state_digest_fnv1a64(),
        )
    };

    // 3) RealtimeDataPlaneState 인메모리 미러링 + WebSocket TSCR 실시간 바이너리 브로드캐스트
    if let Some(plane) = realtime_plane {
        if !ops.is_empty() {
            let _ = plane.mirror_stroke_ops_no_digest(&room_id, &ops, wall_ms);
        }
    }
    let broadcast_peers = realtime_hub
        .and_then(|hub| {
            wrap_stroke_wire_in_tscr_envelope(body_bytes).ok().map(|tscr| {
                hub.stroke_stream.fanout_raw_ws_tscr_with_mode(
                    &room_id,
                    &tscr,
                    None,
                    pg17_active,
                    pg_rw,
                    creator_state,
                )
            })
        })
        .unwrap_or(0);

    Ok(private_json(
        200,
        &json!({
            "roomId": room_id,
            "materialDomainId": default_domain,
            "wireFormat": wire_format,
            "ingestedCount": ingested_count,
            "totalSamples": total_samples,
            "committedWalRecords": committed_wal_records,
            "orderedDomainCount": ordered_domain_count,
            "stateVersion": state_version,
            "canonicalDigestHex": format!("{canonical_digest:016x}"),
            "durableFileBacked": service.wal_path.is_some(),
            "broadcastPeers": broadcast_peers,
        }),
    ))
}

fn get_strokes(
    req: &HttpRequest,
    ctx: &RequestContext,
    room_id: String,
    domain_id: String,
    service: &StudioStrokeTsh1Service,
) -> Result<HttpResponse, ApiError> {
    let _uid = require_authenticated_user(ctx)?;
    let scoped_domain = StudioStrokeTsh1Service::scoped_domain_key(&room_id, &domain_id);
    let format_mode = req.query_first("format").unwrap_or("tshb");

    let shard_idx = StudioStrokeTsh1Service::room_shard_index(&room_id);
    let canonical_digest = {
        let shard = service.room_shards[shard_idx]
            .lock()
            .map_err(|_| internal_wal_err("스트로크 동기화 상태를 일시적으로 사용할 수 없어요."))?;
        shard
            .get(&room_id)
            .map(|r| r.kernel.canonical_state_digest_fnv1a64())
            .unwrap_or(0xcbf2_9ce4_8422_2325)
    };
    let digest_hex = format!("{canonical_digest:016x}");

    let wal = service
        .wal_store
        .lock()
        .map_err(|_| internal_wal_err("스트로크 저장소를 일시적으로 사용할 수 없어요."))?;
    let active = wal.scan_active_domain_strokes(&scoped_domain);

    if format_mode == "json" {
        let stroke_ids: Vec<&str> = active.iter().map(|r| r.key.stroke_id.as_str()).collect();
        let total_samples: u32 = active.iter().map(|r| r.sample_count).sum();
        return Ok(private_json(
            200,
            &json!({
                "roomId": room_id,
                "materialDomainId": domain_id,
                "strokeCount": active.len(),
                "totalSamples": total_samples,
                "orderedStrokeIds": stroke_ids,
                "committedWalRecords": wal.committed_records(),
                "canonicalDigestHex": digest_hex,
            }),
        ));
    }

    let entries: Vec<TshbBatchEntryInput<'_>> = active
        .iter()
        .filter_map(|rec| {
            rec.tsh1_frame.as_deref().map(|frame| TshbBatchEntryInput {
                material_domain_id: domain_id.as_str(),
                stroke_id: rec.key.stroke_id.as_str(),
                fencing_epoch: rec.key.fencing_epoch,
                tsh1_bytes: frame,
            })
        })
        .collect();
    let stroke_count = entries.len();
    let tshb_bytes = encode_tshb_wire_batch(0, &entries)
        .map_err(|_| internal_wal_err("스트로크 응답을 생성하지 못했어요."))?;

    let mut res = HttpResponse::text(200, "application/octet-stream", tshb_bytes);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res.set_header("X-ToonStudio-Stroke-Count", &stroke_count.to_string());
    res.set_header("X-ToonStudio-Canonical-Digest", &digest_hex);
    Ok(res)
}

#[allow(clippy::too_many_arguments)]
fn delete_stroke_tombstone(
    req: &HttpRequest,
    room_id: String,
    domain_id: String,
    service: &StudioStrokeTsh1Service,
    realtime_plane: Option<&RealtimeDataPlaneState>,
    realtime_hub: Option<&RealtimeHub>,
    creator_state: &super::creator_studio_store::CreatorStudioState,
    pg17_active: bool,
    pg_rw: Option<&crate::pg_rw::PgRwPool>,
) -> Result<HttpResponse, ApiError> {
    let stroke_id = req
        .query_first("strokeId")
        .map(str::trim)
        .filter(|s| is_valid_identifier(s, 160))
        .ok_or_else(|| ApiError::bad_request("삭제할 strokeId가 필요해요."))?;
    let fencing_epoch = parse_u64_param(req, "fencingEpoch", "x-toonstudio-fencing-epoch", 0)?;
    let actor_id_u64 = parse_u64_param(req, "actorId", "x-toonstudio-actor-id", 1)?;
    let actor_id = u32::try_from(actor_id_u64)
        .map_err(|_| ApiError::bad_request("actorId가 u32 범위를 초과했어요."))?;
    let wall_ms = unix_timestamp_ms();
    let hlc_packed = parse_u64_param(req, "hlc", "x-toonstudio-hlc", (wall_ms << 16) | 1)?;
    let layer_kind = parse_layer_kind(req);
    let scoped_domain = StudioStrokeTsh1Service::scoped_domain_key(&room_id, &domain_id);

    let (committed_wal_records, remaining_active) = {
        let mut wal = service
            .wal_store
            .lock()
            .map_err(|_| internal_wal_err("스트로크 저장소를 일시적으로 사용할 수 없어요."))?;
        wal.append_tombstone(
            &scoped_domain,
            fencing_epoch,
            hlc_packed,
            actor_id,
            stroke_id,
        )
        .map_err(|_| ApiError::bad_request("스트로크 삭제 기록 요청이 올바르지 않아요."))?;
        if let Some(path) = service.wal_path.as_deref() {
            wal.flush_to_file(path)
                .map_err(|_| internal_wal_err("스트로크 저장소에 기록하지 못했어요."))?;
        }
        (
            wal.committed_records(),
            wal.active_domain_stroke_count(&scoped_domain),
        )
    };

    let ts = HlcTimestamp {
        packed: hlc_packed,
        actor_id,
    };
    let tomb_op = HlcStrokeChunkOp {
        stroke_id: stroke_id.to_string(),
        material_domain_id: domain_id.clone(),
        layer_kind,
        fencing_epoch,
        creation_hlc: ts,
        mutation_hlc: ts,
        payload_leb128: None,
    };

    let shard_idx = StudioStrokeTsh1Service::room_shard_index(&room_id);
    let canonical_digest = {
        let mut shard = service.room_shards[shard_idx]
            .lock()
            .map_err(|_| internal_wal_err("스트로크 동기화 상태를 일시적으로 사용할 수 없어요."))?;
        let room = shard
            .entry(room_id.clone())
            .or_insert_with(|| CrdtRoomState::new(1));
        room.kernel
            .apply_remote_stroke_batch(std::slice::from_ref(&tomb_op), wall_ms)
            .map_err(|_| ApiError::bad_request("스트로크 삭제 상태를 적용할 수 없어요."))?;
        room.state_version += 1;
        room.kernel.canonical_state_digest_fnv1a64()
    };

    if let Some(plane) = realtime_plane {
        let _ = plane.mirror_stroke_ops_no_digest(&room_id, std::slice::from_ref(&tomb_op), wall_ms);
    }
    let broadcast_peers = realtime_hub
        .and_then(|hub| {
            encode_tsht_tombstone_wire(0, fencing_epoch, hlc_packed, actor_id, &domain_id, stroke_id)
                .ok()
                .and_then(|tsht| wrap_stroke_wire_in_tscr_envelope(&tsht).ok())
                .map(|tscr| {
                    hub.stroke_stream.fanout_raw_ws_tscr_with_mode(
                        &room_id,
                        &tscr,
                        None,
                        pg17_active,
                        pg_rw,
                        creator_state,
                    )
                })
        })
        .unwrap_or(0);

    Ok(private_json(
        200,
        &json!({
            "roomId": room_id,
            "materialDomainId": domain_id,
            "strokeId": stroke_id,
            "tombstoned": true,
            "remainingActiveCount": remaining_active,
            "committedWalRecords": committed_wal_records,
            "canonicalDigestHex": format!("{canonical_digest:016x}"),
            "broadcastPeers": broadcast_peers,
        }),
    ))
}

#[cfg(test)]
#[path = "studio_strokes_tsh1_tests.rs"]
mod tests;
