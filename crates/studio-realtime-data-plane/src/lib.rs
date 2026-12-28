//! ToonStudio 64-bit Native 통합 실시간 데이터 플레인 (`studio-realtime-data-plane`).

#![forbid(unsafe_code)]

mod wire_framing;

pub use wire_framing::{
    AgentBranchCommand, CrdtRoomApplyRequest, CrdtRoomDeltaQuery, GlbBinaryPreflightReport,
    LocalRoomEditItem, MeshPreflightPayload, Sq8SearchRequest, Sq8UpsertRequest,
    TshbBatchApplySummary, TSHA_ACK_BYTES, TSHA_ACK_MAGIC,
};

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::sync::{Arc, RwLock};
use studio_crdt_sync_kernel::{
    verify_and_decode_tshb_wire_batch, verify_and_parse_tsh1_wire, CrdtElementOp, HlcStrokeChunkOp,
    LayerDomainKind, StudioCrdtDocument, TSHB_WIRE_MAGIC,
};
use studio_glb_envelope::{
    inspect_glb_envelope, repair_mesh_and_ground, MeshBvh, MeshRepairOptions, MAX_JSON_BYTES,
};
use studio_llm_hybrid_store::{AgentBranchMemoryStore, ScalarQuantizedVectorStore};
use wire_framing::{
    write_binary_frame, write_json, CrdtApplyResponse, CrdtDeltaResponse, HealthLiveResponse,
    Tsh1AckJson, TshbAckJson,
};

pub const CRDT_SHARD_COUNT: usize = 16;
const MAX_WIRE_BODY_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_GLB_WIRE_BODY_BYTES: usize = 200 * 1024 * 1024;

/// 룸 차분 스냅샷 결과 (`(delta_ops, state_vector)`).
pub type RoomDeltaSnapshot = (Vec<CrdtElementOp>, HashMap<u32, u64>);

pub struct RealtimeDataPlaneState {
    auth_token: String,
    crdt_shards: [RwLock<HashMap<String, StudioCrdtDocument>>; CRDT_SHARD_COUNT],
    sq8_store: RwLock<ScalarQuantizedVectorStore>,
    agent_branches: RwLock<AgentBranchMemoryStore>,
}

impl RealtimeDataPlaneState {
    pub fn new(auth_token: String, sq8_dimension: usize) -> Result<Self, String> {
        let sq8 = ScalarQuantizedVectorStore::new(sq8_dimension)?;
        let shards = std::array::from_fn(|_| RwLock::new(HashMap::new()));
        Ok(Self {
            auth_token,
            crdt_shards: shards,
            sq8_store: RwLock::new(sq8),
            agent_branches: RwLock::new(AgentBranchMemoryStore::new()),
        })
    }

    #[inline]
    fn shard_index(room_id: &str) -> usize {
        let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
        for &b in room_id.as_bytes() {
            hash ^= u64::from(b);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
        (hash as usize) & (CRDT_SHARD_COUNT - 1)
    }

    pub fn verify_token(&self, candidate: &str) -> bool {
        if self.auth_token.is_empty() || candidate.len() != self.auth_token.len() {
            return false;
        }
        let mut diff = 0_u8;
        for (&a, &b) in self.auth_token.as_bytes().iter().zip(candidate.as_bytes()) {
            diff |= a ^ b;
        }
        diff == 0
    }

    /// 16-샤드 읽기 락(`.read()`)으로 동시 스냅샷/조회를 병렬 처리한다.
    pub fn active_room_count(&self) -> usize {
        self.crdt_shards
            .iter()
            .filter_map(|s| s.read().ok().map(|m| m.len()))
            .sum()
    }

    /// 샤드 읽기 락(`.read()`)으로 룸의 정본 FNV-1a 다이제스트를 동시 조회한다.
    pub fn read_room_digest(&self, room_id: &str) -> Result<Option<u64>, String> {
        let shard_idx = Self::shard_index(room_id);
        let shard = self.crdt_shards[shard_idx]
            .read()
            .map_err(|_| "realtime data plane crdt shard lock poisoned".to_string())?;
        Ok(shard
            .get(room_id)
            .map(StudioCrdtDocument::canonical_state_digest_fnv1a64))
    }

    /// 샤드 읽기 락(`.read()`)으로 상대 피어의 State Vector 이후 차분 델타를 병렬 스냅샷한다.
    pub fn read_room_delta(
        &self,
        room_id: &str,
        peer_state_vector: &HashMap<u32, u64>,
    ) -> Result<Option<RoomDeltaSnapshot>, String> {
        let shard_idx = Self::shard_index(room_id);
        let shard = self.crdt_shards[shard_idx]
            .read()
            .map_err(|_| "realtime data plane crdt shard lock poisoned".to_string())?;
        let Some(doc) = shard.get(room_id) else {
            return Ok(None);
        };
        Ok(Some((
            doc.encode_delta_since(peer_state_vector),
            doc.state_vector().clone(),
        )))
    }

    /// Core API 프로세스 내 제로-TCP 직접 미러링 경로 (16-샤드 룸 격리 쓰기 락).
    pub fn mirror_stroke_ops(
        &self,
        room_id: &str,
        ops: &[HlcStrokeChunkOp],
        wall_ms: u64,
    ) -> Result<u64, String> {
        let shard_idx = Self::shard_index(room_id);
        let mut shard = self.crdt_shards[shard_idx]
            .write()
            .map_err(|_| "realtime data plane crdt shard lock poisoned".to_string())?;
        let doc = shard
            .entry(room_id.to_string())
            .or_insert_with(|| StudioCrdtDocument::new(1));
        doc.apply_remote_stroke_batch(ops, wall_ms)?;
        Ok(doc.canonical_state_digest_fnv1a64())
    }

    /// 다이제스트 계산이 필요 없는 호출자용 제로-TCP 미러링 고속 경로 (`let _ =` 폐기 호출 제거).
    pub fn mirror_stroke_ops_no_digest(
        &self,
        room_id: &str,
        ops: &[HlcStrokeChunkOp],
        wall_ms: u64,
    ) -> Result<(), String> {
        let shard_idx = Self::shard_index(room_id);
        let mut shard = self.crdt_shards[shard_idx]
            .write()
            .map_err(|_| "realtime data plane crdt shard lock poisoned".to_string())?;
        let doc = shard
            .entry(room_id.to_string())
            .or_insert_with(|| StudioCrdtDocument::new(1));
        doc.apply_remote_stroke_batch(ops, wall_ms)?;
        Ok(())
    }

    /// `TSHB` 멀티 스트로크 바이너리 배치를 JSON 왕복 없이 16-샤드 룸에 직접 병합한다.
    ///
    /// 외곽·내부 CRC-32 및 프레임 디코딩을 샤드 락 바깥에서 완료한 뒤 최소 임계 구간만 쓰기 락을 점유한다.
    pub fn apply_binary_tshb_batch(
        &self,
        room_id: &str,
        default_domain_id: &str,
        layer_kind: LayerDomainKind,
        tshb_bytes: &[u8],
        wall_ms: u64,
    ) -> Result<TshbBatchApplySummary, String> {
        let (_flags, entries) =
            verify_and_decode_tshb_wire_batch(tshb_bytes).map_err(str::to_string)?;
        let shard_idx = Self::shard_index(room_id);
        let mut shard = self.crdt_shards[shard_idx]
            .write()
            .map_err(|_| "realtime data plane crdt shard lock poisoned".to_string())?;
        let doc = shard
            .entry(room_id.to_string())
            .or_insert_with(|| StudioCrdtDocument::new(1));
        let (ingested_count, sample_count) =
            doc.apply_prevalidated_tshb_entries(default_domain_id, layer_kind, &entries, wall_ms)?;
        let canonical_digest = doc.canonical_state_digest_fnv1a64();
        Ok(TshbBatchApplySummary {
            shard_index: shard_idx,
            ingested_count,
            sample_count,
            canonical_digest,
        })
    }
}

pub fn handle_data_plane_connection(stream: TcpStream, state: &Arc<RealtimeDataPlaneState>) {
    let Ok(reader_stream) = stream.try_clone() else {
        return;
    };
    handle_data_plane_stream(reader_stream, stream, state);
}

fn write_lock_poisoned<W: Write>(writer: &mut W, lock_name: &str) {
    let _ = write_json(
        writer,
        500,
        &json!({"error":"internal_lock_poisoned","lock": lock_name}),
    );
}

pub fn handle_data_plane_stream<R: Read, W: Write>(
    raw_reader: R,
    mut writer: W,
    state: &Arc<RealtimeDataPlaneState>,
) {
    let mut reader = BufReader::new(raw_reader);
    let mut req_line = String::with_capacity(96);
    if reader.read_line(&mut req_line).unwrap_or(0) == 0 {
        return;
    }
    let mut req_parts = req_line.split_whitespace();
    let (Some(method), Some(path)) = (req_parts.next(), req_parts.next()) else {
        let _ = write_json(&mut writer, 400, &json!({"error":"bad_request"}));
        return;
    };

    let mut content_length: usize = 0;
    let mut content_type = String::new();
    let mut token = String::new();
    let mut room_header = String::new();
    let mut material_domain_header = String::new();
    let mut fencing_epoch_header: u64 = 0;
    let mut wants_binary_ack = false;
    let mut line = String::with_capacity(128);
    loop {
        line.clear();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim();
            let val = v.trim();
            if key.eq_ignore_ascii_case("content-length") {
                content_length = val.parse::<usize>().unwrap_or(0);
            } else if key.eq_ignore_ascii_case("content-type") {
                content_type.clear();
                content_type.push_str(val);
                content_type.make_ascii_lowercase();
            } else if key.eq_ignore_ascii_case("x-toonstudio-gateway-token")
                || key.eq_ignore_ascii_case("authorization")
            {
                token.clear();
                token.push_str(val.strip_prefix("Bearer ").unwrap_or(val).trim());
            } else if key.eq_ignore_ascii_case("x-toonstudio-room-id") {
                room_header.clear();
                room_header.push_str(val);
            } else if key.eq_ignore_ascii_case("x-toonstudio-material-domain") {
                material_domain_header.clear();
                material_domain_header.push_str(val);
            } else if key.eq_ignore_ascii_case("x-toonstudio-fencing-epoch") {
                fencing_epoch_header = val.parse::<u64>().unwrap_or(0);
            } else if key.eq_ignore_ascii_case("accept") {
                if val
                    .as_bytes()
                    .windows(24)
                    .any(|w| w.eq_ignore_ascii_case(b"application/octet-stream"))
                {
                    wants_binary_ack = true;
                }
            } else if key.eq_ignore_ascii_case("x-toonstudio-binary-ack") && val == "1" {
                wants_binary_ack = true;
            }
        }
    }

    if method == "GET" && (path == "/health/live" || path == "/api/health/live") {
        let sq8_bytes = state
            .sq8_store
            .read()
            .map(|s| s.memory_footprint_bytes())
            .unwrap_or(0);
        let resp = HealthLiveResponse {
            status: "ok",
            runtime: "studio-realtime-data-plane-rs",
            arch: std::env::consts::ARCH,
            pointer_bits: usize::BITS,
            crdt_shards: CRDT_SHARD_COUNT,
            active_rooms: state.active_room_count(),
            sq8_footprint_bytes: sq8_bytes,
        };
        let _ = write_json(&mut writer, 200, &resp);
        return;
    }

    if !state.verify_token(&token) {
        let _ = write_json(&mut writer, 401, &json!({"error":"unauthorized"}));
        return;
    }
    let is_glb_binary_preflight = method == "POST"
        && path == "/v1/glb/preflight"
        && (content_type.contains("application/octet-stream")
            || content_type.contains("model/gltf-binary"));
    let max_body_limit = if is_glb_binary_preflight {
        MAX_GLB_WIRE_BODY_BYTES
    } else {
        MAX_WIRE_BODY_BYTES
    };
    if content_length > max_body_limit {
        let _ = write_json(
            &mut writer,
            413,
            &json!({"error":"payload_too_large","maxBytes": max_body_limit}),
        );
        return;
    }

    let mut body = vec![0_u8; content_length];
    if content_length > 0 && reader.read_exact(&mut body).is_err() {
        return;
    }

    match (method, path) {
        ("POST", "/v1/crdt/rooms/apply") => {
            let Ok(req) = serde_json::from_slice::<CrdtRoomApplyRequest>(&body) else {
                let _ = write_json(&mut writer, 400, &json!({"error":"invalid_crdt_request"}));
                return;
            };
            let shard_idx = RealtimeDataPlaneState::shard_index(&req.room_id);
            let outcome = {
                let Ok(mut shard) = state.crdt_shards[shard_idx].write() else {
                    write_lock_poisoned(&mut writer, "crdt_shard");
                    return;
                };
                let doc = shard
                    .entry(req.room_id.clone())
                    .or_insert_with(|| StudioCrdtDocument::new(req.local_actor_id));
                for (actor, mask) in req.role_masks {
                    doc.set_actor_layer_mask(actor, mask);
                }
                let mut emitted_local = Vec::with_capacity(req.local_edits.len());
                let mut err_msg: Option<String> = None;
                for edit in req.local_edits {
                    match doc.apply_local_edit(
                        edit.element_id,
                        edit.cut_id,
                        edit.layer_kind,
                        edit.value,
                        req.wall_ms,
                    ) {
                        Ok(op) => emitted_local.push(op),
                        Err(msg) => {
                            err_msg = Some(msg);
                            break;
                        }
                    }
                }
                if let Some(msg) = err_msg {
                    Err(msg)
                } else {
                    let remote_res = if req.remote_ops.is_empty() {
                        Ok(0)
                    } else {
                        doc.apply_remote_delta_batch(&req.remote_ops, req.wall_ms)
                    };
                    match remote_res {
                        Ok(remote_applied) => {
                            let compacted = req
                                .compact_before_ms
                                .map(|cutoff| doc.compact_tombstones_before(cutoff))
                                .unwrap_or(0);
                            Ok((
                                emitted_local,
                                remote_applied,
                                compacted,
                                doc.state_vector().clone(),
                            ))
                        }
                        Err(msg) => Err(msg),
                    }
                }
            };
            match outcome {
                Ok((emitted_local, remote_applied, compacted, state_vector)) => {
                    let resp = CrdtApplyResponse {
                        room_id: &req.room_id,
                        shard_index: shard_idx,
                        emitted_local_ops: &emitted_local,
                        remote_applied_count: remote_applied,
                        compacted_tombstones: compacted,
                        state_vector: &state_vector,
                    };
                    let _ = write_json(&mut writer, 200, &resp);
                }
                Err(msg) => {
                    let _ = write_json(
                        &mut writer,
                        403,
                        &json!({"error":"role_guard_denied","message": msg}),
                    );
                }
            }
        }
        ("POST", "/v1/crdt/rooms/delta") => {
            let Ok(req) = serde_json::from_slice::<CrdtRoomDeltaQuery>(&body) else {
                let _ = write_json(&mut writer, 400, &json!({"error":"invalid_delta_query"}));
                return;
            };
            match state.read_room_delta(&req.room_id, &req.peer_state_vector) {
                Ok(Some((delta, sv))) => {
                    let resp = CrdtDeltaResponse {
                        room_id: &req.room_id,
                        delta_ops: &delta,
                        state_vector: Some(&sv),
                    };
                    let _ = write_json(&mut writer, 200, &resp);
                }
                Ok(None) => {
                    let resp = CrdtDeltaResponse {
                        room_id: &req.room_id,
                        delta_ops: &[],
                        state_vector: None,
                    };
                    let _ = write_json(&mut writer, 200, &resp);
                }
                Err(msg) => {
                    let _ = write_json(
                        &mut writer,
                        500,
                        &json!({"error":"internal_lock_poisoned","message": msg}),
                    );
                }
            }
        }
        ("POST", "/v1/glb/preflight") => {
            if content_type.contains("application/octet-stream")
                || content_type.contains("model/gltf-binary")
            {
                match inspect_glb_envelope(&body, MAX_JSON_BYTES) {
                    Ok(env) => {
                        let bin_len = env.bin.map(|r| r.len()).unwrap_or(0);
                        let report = GlbBinaryPreflightReport {
                            valid: true,
                            json_byte_length: env.json.len(),
                            bin_byte_length: bin_len,
                            pointer_bits: usize::BITS,
                        };
                        let _ = write_json(&mut writer, 200, &report);
                    }
                    Err(err) => {
                        let _ = write_json(
                            &mut writer,
                            422,
                            &json!({"valid": false, "code": err.code()}),
                        );
                    }
                }
                return;
            }
            let Ok(mesh) = serde_json::from_slice::<MeshPreflightPayload>(&body) else {
                let _ = write_json(&mut writer, 400, &json!({"error":"invalid_mesh_payload"}));
                return;
            };
            let repaired = repair_mesh_and_ground(
                &mesh.positions,
                &mesh.indices,
                MeshRepairOptions::default(),
            );
            let bvh = MeshBvh::build(&repaired.positions, &repaired.indices);
            let stats = bvh.stats();
            let _ = write_json(
                &mut writer,
                200,
                &json!({
                    "isWatertightManifold": repaired.after.is_watertight_manifold,
                    "repairedVertexCount": repaired.positions.len(),
                    "repairedTriangleCount": repaired.after.valid_triangle_count,
                    "removedDegenerateTriangles": repaired.before.degenerate_triangle_count,
                    "removedLooseVertices": repaired.before.loose_vertex_count,
                    "groundedMinY": repaired.after.bounds.min[1],
                    "bvh": {
                        "nodeCount": stats.node_count,
                        "leafCount": stats.leaf_count,
                        "triangleCount": stats.triangle_count
                    }
                }),
            );
        }
        ("POST", "/v1/vector/sq8/upsert") => {
            let Ok(req) = serde_json::from_slice::<Sq8UpsertRequest>(&body) else {
                let _ = write_json(&mut writer, 400, &json!({"error":"invalid_sq8_upsert"}));
                return;
            };
            let res = {
                let Ok(mut store) = state.sq8_store.write() else {
                    write_lock_poisoned(&mut writer, "sq8_store");
                    return;
                };
                store
                    .insert(req.doc_id, &req.embedding)
                    .map(|()| store.memory_footprint_bytes())
            };
            match res {
                Ok(footprint) => {
                    let _ = write_json(
                        &mut writer,
                        200,
                        &json!({"status": "indexed", "footprintBytes": footprint}),
                    );
                }
                Err(msg) => {
                    let _ = write_json(&mut writer, 422, &json!({"error": msg}));
                }
            }
        }
        ("POST", "/v1/vector/sq8/search") => {
            let Ok(req) = serde_json::from_slice::<Sq8SearchRequest>(&body) else {
                let _ = write_json(&mut writer, 400, &json!({"error":"invalid_sq8_search"}));
                return;
            };
            let res = {
                let Ok(store) = state.sq8_store.read() else {
                    write_lock_poisoned(&mut writer, "sq8_store");
                    return;
                };
                store.search(&req.query_embedding, req.top_k)
            };
            match res {
                Ok(hits) => {
                    let _ = write_json(&mut writer, 200, &json!({ "hits": hits }));
                }
                Err(msg) => {
                    let _ = write_json(&mut writer, 422, &json!({"error": msg}));
                }
            }
        }
        ("POST", "/v1/agent-branch/op") => {
            let Ok(cmd) = serde_json::from_slice::<AgentBranchCommand>(&body) else {
                let _ = write_json(&mut writer, 400, &json!({"error":"invalid_branch_command"}));
                return;
            };
            let result: Result<Value, String> = match cmd {
                AgentBranchCommand::Get { branch, key } => {
                    let Ok(store) = state.agent_branches.read() else {
                        write_lock_poisoned(&mut writer, "agent_branches");
                        return;
                    };
                    store
                        .get_fact(&branch, &key)
                        .map(|fact| json!({"ok": true, "fact": fact}))
                }
                other => {
                    let Ok(mut store) = state.agent_branches.write() else {
                        write_lock_poisoned(&mut writer, "agent_branches");
                        return;
                    };
                    match other {
                        AgentBranchCommand::Put {
                            branch,
                            key,
                            value_json,
                        } => store
                            .put_fact(&branch, key, value_json)
                            .map(|()| json!({"ok": true})),
                        AgentBranchCommand::Fork { parent, child } => store
                            .fork_branch(&parent, &child)
                            .map(|()| json!({"ok": true})),
                        AgentBranchCommand::Merge { child } => store
                            .merge_into_parent(&child)
                            .map(|merged| json!({"ok": true, "mergedFacts": merged})),
                        AgentBranchCommand::Rollback { branch } => {
                            store.rollback_branch(&branch).map(|()| json!({"ok": true}))
                        }
                        AgentBranchCommand::Get { .. } => unreachable!(),
                    }
                }
            };
            match result {
                Ok(val) => {
                    let _ = write_json(&mut writer, 200, &val);
                }
                Err(msg) => {
                    let _ = write_json(&mut writer, 422, &json!({"ok": false, "error": msg}));
                }
            }
        }
        ("POST", "/v1/crdt/strokes/tsh1") => {
            let room_id = if room_header.is_empty() {
                "default-room".to_string()
            } else {
                room_header
            };
            let domain_id = if material_domain_header.is_empty() {
                "default-material-domain".to_string()
            } else {
                material_domain_header
            };
            if body.len() >= 16 && body[0..4] == TSHB_WIRE_MAGIC {
                match state.apply_binary_tshb_batch(
                    &room_id,
                    &domain_id,
                    LayerDomainKind::Coloring,
                    &body,
                    0,
                ) {
                    Ok(summary) if wants_binary_ack => {
                        let ack = summary.encode_tsha_ack_bytes();
                        let _ = write_binary_frame(
                            &mut writer,
                            200,
                            "application/octet-stream",
                            &ack,
                        );
                    }
                    Ok(summary) => {
                        let resp = TshbAckJson {
                            room_id: &room_id,
                            shard_index: summary.shard_index,
                            material_domain_id: &domain_id,
                            wire_format: "tshb",
                            ingested_count: summary.ingested_count,
                            sample_count: summary.sample_count,
                            canonical_digest_hex: format!("{:016x}", summary.canonical_digest),
                        };
                        let _ = write_json(&mut writer, 200, &resp);
                    }
                    Err(msg) if msg.contains("lock poisoned") => {
                        let _ = write_json(
                            &mut writer,
                            500,
                            &json!({"error":"internal_lock_poisoned","message": msg}),
                        );
                    }
                    Err(msg) => {
                        let _ = write_json(
                            &mut writer,
                            422,
                            &json!({"error":"invalid_tshb_batch","message": msg}),
                        );
                    }
                }
            } else {
                let header = match verify_and_parse_tsh1_wire(&body) {
                    Ok(hdr) => hdr,
                    Err(msg) => {
                        let _ = write_json(
                            &mut writer,
                            422,
                            &json!({"error":"invalid_tsh1_frame","message": msg}),
                        );
                        return;
                    }
                };
                let shard_idx = RealtimeDataPlaneState::shard_index(&room_id);
                let outcome = {
                    let Ok(mut shard) = state.crdt_shards[shard_idx].write() else {
                        write_lock_poisoned(&mut writer, "crdt_shard");
                        return;
                    };
                    let doc = shard
                        .entry(room_id.clone())
                        .or_insert_with(|| StudioCrdtDocument::new(1));
                    doc.apply_prevalidated_tsh1_stroke(
                        header,
                        None,
                        domain_id.clone(),
                        LayerDomainKind::Coloring,
                        fencing_epoch_header,
                        &body,
                        0,
                    )
                    .map(|op| (op.stroke_id, doc.canonical_state_digest_fnv1a64()))
                };
                match outcome {
                    Ok((stroke_id, digest)) => {
                        let resp = Tsh1AckJson {
                            room_id: &room_id,
                            shard_index: shard_idx,
                            material_domain_id: &domain_id,
                            wire_format: "tsh1",
                            stroke_id: &stroke_id,
                            actor_id: header.actor_id,
                            hlc_packed: header.hlc_packed,
                            sample_count: header.sample_count,
                            canonical_digest_hex: format!("{digest:016x}"),
                        };
                        let _ = write_json(&mut writer, 200, &resp);
                    }
                    Err(msg) => {
                        let _ = write_json(
                            &mut writer,
                            422,
                            &json!({"error":"invalid_tsh1_frame","message": msg}),
                        );
                    }
                }
            }
        }
        _ => {
            let _ = write_json(&mut writer, 404, &json!({"error":"not_found"}));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use studio_crdt_sync_kernel::{encode_tsh1_samples_wire, Tsh1StrokeSample};

    fn send_req(state: &Arc<RealtimeDataPlaneState>, path: &str, ct: &str, body: &[u8]) -> String {
        let mut raw = format!(
            "POST {path} HTTP/1.1\r\nHost: localhost\r\nx-toonstudio-gateway-token: test-tok\r\nx-toonstudio-room-id: poison-room\r\nContent-Type: {ct}\r\nContent-Length: {}\r\n\r\n",
            body.len()
        )
        .into_bytes();
        raw.extend_from_slice(body);
        let mut out = Vec::new();
        handle_data_plane_stream(Cursor::new(raw), &mut out, state);
        String::from_utf8(out).expect("utf8 http response")
    }

    #[test]
    fn poisoned_rwlocks_return_http_500_json_instead_of_dropping_connection() {
        let state = Arc::new(RealtimeDataPlaneState::new("test-tok".into(), 4).unwrap());
        let idx = RealtimeDataPlaneState::shard_index("poison-room");
        let _ = std::thread::spawn({
            let s = Arc::clone(&state);
            move || {
                let _g = s.crdt_shards[idx].write().unwrap();
                panic!("poison crdt");
            }
        })
        .join();
        let _ = std::thread::spawn({
            let s = Arc::clone(&state);
            move || {
                let _g = s.sq8_store.write().unwrap();
                panic!("poison sq8");
            }
        })
        .join();
        let _ = std::thread::spawn({
            let s = Arc::clone(&state);
            move || {
                let _g = s.agent_branches.write().unwrap();
                panic!("poison branch");
            }
        })
        .join();

        let tsh1 = encode_tsh1_samples_wire(
            1 << 16,
            1,
            0,
            &[Tsh1StrokeSample { x: 1.0, y: 2.0, t_ms: 0.0, pressure: 0.5 }],
        )
        .unwrap();
        for (path, ct, body) in [
            ("/v1/crdt/rooms/apply", "application/json", br#"{"roomId":"poison-room","localActorId":1,"wallMs":1}"#.as_slice()),
            ("/v1/crdt/rooms/delta", "application/json", br#"{"roomId":"poison-room"}"#.as_slice()),
            ("/v1/crdt/strokes/tsh1", "application/octet-stream", tsh1.as_slice()),
            ("/v1/vector/sq8/upsert", "application/json", br#"{"docId":1,"embedding":[1,0,0,0]}"#.as_slice()),
            ("/v1/vector/sq8/search", "application/json", br#"{"queryEmbedding":[1,0,0,0],"topK":1}"#.as_slice()),
            ("/v1/agent-branch/op", "application/json", br#"{"action":"get","branch":"main","key":"k"}"#.as_slice()),
        ] {
            let res = send_req(&state, path, ct, body);
            assert!(res.starts_with("HTTP/1.1 500 Internal Server Error"), "{path}: {res}");
            assert!(res.contains("internal_lock_poisoned"), "{path}: {res}");
        }
    }
}
