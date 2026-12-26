//! ToonStudio 64-bit Native 통합 실시간 데이터 플레인 (`studio-realtime-data-plane`).

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::sync::{Arc, Mutex};
use studio_crdt_sync_kernel::{
    CrdtElementOp, HlcStrokeChunkOp, LayerDomainKind, StudioCrdtDocument, TSHB_WIRE_MAGIC,
};
use studio_glb_envelope::{
    inspect_glb_envelope, repair_mesh_and_ground, MeshBvh, MeshRepairOptions, MAX_JSON_BYTES,
};
use studio_llm_hybrid_store::{AgentBranchMemoryStore, ScalarQuantizedVectorStore};

pub const CRDT_SHARD_COUNT: usize = 16;
const MAX_WIRE_BODY_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_GLB_WIRE_BODY_BYTES: usize = 200 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrdtRoomApplyRequest {
    pub room_id: String,
    pub local_actor_id: u32,
    #[serde(default)]
    pub role_masks: HashMap<u32, u8>,
    #[serde(default)]
    pub local_edits: Vec<LocalRoomEditItem>,
    #[serde(default)]
    pub remote_ops: Vec<CrdtElementOp>,
    pub wall_ms: u64,
    pub compact_before_ms: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalRoomEditItem {
    pub element_id: String,
    pub cut_id: String,
    pub layer_kind: LayerDomainKind,
    pub value: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrdtRoomDeltaQuery {
    pub room_id: String,
    #[serde(default)]
    pub peer_state_vector: HashMap<u32, u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshPreflightPayload {
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlbBinaryPreflightReport {
    pub valid: bool,
    pub json_byte_length: usize,
    pub bin_byte_length: usize,
    pub pointer_bits: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sq8UpsertRequest {
    pub doc_id: u64,
    pub embedding: Vec<f32>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sq8SearchRequest {
    pub query_embedding: Vec<f32>,
    pub top_k: usize,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum AgentBranchCommand {
    Put {
        branch: String,
        key: String,
        value_json: String,
    },
    Get {
        branch: String,
        key: String,
    },
    Fork {
        parent: String,
        child: String,
    },
    Merge {
        child: String,
    },
    Rollback {
        branch: String,
    },
}

pub struct RealtimeDataPlaneState {
    auth_token: String,
    crdt_shards: [Mutex<HashMap<String, StudioCrdtDocument>>; CRDT_SHARD_COUNT],
    sq8_store: Mutex<ScalarQuantizedVectorStore>,
    agent_branches: Mutex<AgentBranchMemoryStore>,
}

impl RealtimeDataPlaneState {
    pub fn new(auth_token: String, sq8_dimension: usize) -> Result<Self, String> {
        let sq8 = ScalarQuantizedVectorStore::new(sq8_dimension)?;
        let shards = std::array::from_fn(|_| Mutex::new(HashMap::new()));
        Ok(Self {
            auth_token,
            crdt_shards: shards,
            sq8_store: Mutex::new(sq8),
            agent_branches: Mutex::new(AgentBranchMemoryStore::new()),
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

    pub fn active_room_count(&self) -> usize {
        self.crdt_shards
            .iter()
            .filter_map(|s| s.lock().ok().map(|m| m.len()))
            .sum()
    }

    /// Core API 프로세스 내 제로-TCP 직접 미러링 경로 (16-샤드 룸 격리 락).
    pub fn mirror_stroke_ops(
        &self,
        room_id: &str,
        ops: &[HlcStrokeChunkOp],
        wall_ms: u64,
    ) -> Result<u64, String> {
        let shard_idx = Self::shard_index(room_id);
        let mut shard = self.crdt_shards[shard_idx]
            .lock()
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
            .lock()
            .map_err(|_| "realtime data plane crdt shard lock poisoned".to_string())?;
        let doc = shard
            .entry(room_id.to_string())
            .or_insert_with(|| StudioCrdtDocument::new(1));
        doc.apply_remote_stroke_batch(ops, wall_ms)?;
        Ok(())
    }
}

pub fn handle_data_plane_connection(stream: TcpStream, state: &Arc<RealtimeDataPlaneState>) {
    let Ok(reader_stream) = stream.try_clone() else {
        return;
    };
    handle_data_plane_stream(reader_stream, stream, state);
}

pub fn handle_data_plane_stream<R: Read, W: Write>(
    raw_reader: R,
    mut writer: W,
    state: &Arc<RealtimeDataPlaneState>,
) {
    let mut reader = BufReader::new(raw_reader);
    let mut req_line = String::new();
    if reader.read_line(&mut req_line).unwrap_or(0) == 0 {
        return;
    }
    let parts: Vec<&str> = req_line.split_whitespace().collect();
    if parts.len() < 2 {
        let _ = write_json(&mut writer, 400, &json!({"error":"bad_request"}));
        return;
    }
    let method = parts[0];
    let path = parts[1];

    let mut content_length: usize = 0;
    let mut content_type = String::new();
    let mut token = String::new();
    let mut room_header = String::new();
    let mut material_domain_header = String::new();
    let mut fencing_epoch_header: u64 = 0;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if key == "content-length" {
                content_length = val.parse::<usize>().unwrap_or(0);
            } else if key == "content-type" {
                content_type = val.to_ascii_lowercase();
            } else if key == "x-toonstudio-gateway-token" || key == "authorization" {
                token = val
                    .strip_prefix("Bearer ")
                    .unwrap_or(val)
                    .trim()
                    .to_string();
            } else if key == "x-toonstudio-room-id" {
                room_header = val.to_string();
            } else if key == "x-toonstudio-material-domain" {
                material_domain_header = val.to_string();
            } else if key == "x-toonstudio-fencing-epoch" {
                fencing_epoch_header = val.parse::<u64>().unwrap_or(0);
            }
        }
    }

    if method == "GET" && (path == "/health/live" || path == "/api/health/live") {
        let sq8_bytes = state
            .sq8_store
            .lock()
            .map(|s| s.memory_footprint_bytes())
            .unwrap_or(0);
        let _ = write_json(
            &mut writer,
            200,
            &json!({
                "status": "ok",
                "runtime": "studio-realtime-data-plane-rs",
                "arch": std::env::consts::ARCH,
                "pointerBits": usize::BITS,
                "crdtShards": CRDT_SHARD_COUNT,
                "activeRooms": state.active_room_count(),
                "sq8FootprintBytes": sq8_bytes
            }),
        );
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
            let Ok(mut shard) = state.crdt_shards[shard_idx].lock() else {
                return;
            };
            let doc = shard
                .entry(req.room_id.clone())
                .or_insert_with(|| StudioCrdtDocument::new(req.local_actor_id));

            for (actor, mask) in req.role_masks {
                doc.set_actor_layer_mask(actor, mask);
            }

            let mut emitted_local = Vec::with_capacity(req.local_edits.len());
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
                        let _ = write_json(
                            &mut writer,
                            403,
                            &json!({"error":"role_guard_denied","message": msg}),
                        );
                        return;
                    }
                }
            }

            let remote_applied = if req.remote_ops.is_empty() {
                0
            } else {
                match doc.apply_remote_delta_batch(&req.remote_ops, req.wall_ms) {
                    Ok(n) => n,
                    Err(msg) => {
                        let _ = write_json(
                            &mut writer,
                            403,
                            &json!({"error":"role_guard_denied","message": msg}),
                        );
                        return;
                    }
                }
            };

            let compacted = req
                .compact_before_ms
                .map(|cutoff| doc.compact_tombstones_before(cutoff))
                .unwrap_or(0);

            let _ = write_json(
                &mut writer,
                200,
                &json!({
                    "roomId": req.room_id,
                    "shardIndex": shard_idx,
                    "emittedLocalOps": emitted_local,
                    "remoteAppliedCount": remote_applied,
                    "compactedTombstones": compacted,
                    "stateVector": doc.state_vector()
                }),
            );
        }
        ("POST", "/v1/crdt/rooms/delta") => {
            let Ok(req) = serde_json::from_slice::<CrdtRoomDeltaQuery>(&body) else {
                let _ = write_json(&mut writer, 400, &json!({"error":"invalid_delta_query"}));
                return;
            };
            let shard_idx = RealtimeDataPlaneState::shard_index(&req.room_id);
            let Ok(shard) = state.crdt_shards[shard_idx].lock() else {
                return;
            };
            let Some(doc) = shard.get(&req.room_id) else {
                let _ = write_json(
                    &mut writer,
                    200,
                    &json!({"roomId": req.room_id, "deltaOps": []}),
                );
                return;
            };
            let delta = doc.encode_delta_since(&req.peer_state_vector);
            let _ = write_json(
                &mut writer,
                200,
                &json!({
                    "roomId": req.room_id,
                    "deltaOps": delta,
                    "stateVector": doc.state_vector()
                }),
            );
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
                        let _ = write_json(
                            &mut writer,
                            200,
                            &serde_json::to_value(report).unwrap_or_else(|_| json!({})),
                        );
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
            let Ok(mut store) = state.sq8_store.lock() else {
                return;
            };
            match store.insert(req.doc_id, &req.embedding) {
                Ok(()) => {
                    let _ = write_json(
                        &mut writer,
                        200,
                        &json!({
                            "status": "indexed",
                            "footprintBytes": store.memory_footprint_bytes()
                        }),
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
            let Ok(store) = state.sq8_store.lock() else {
                return;
            };
            match store.search(&req.query_embedding, req.top_k) {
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
            let Ok(mut store) = state.agent_branches.lock() else {
                return;
            };
            let result: Result<Value, String> = match cmd {
                AgentBranchCommand::Put {
                    branch,
                    key,
                    value_json,
                } => store
                    .put_fact(&branch, key, value_json)
                    .map(|()| json!({"ok": true})),
                AgentBranchCommand::Get { branch, key } => store
                    .get_fact(&branch, &key)
                    .map(|fact| json!({"ok": true, "fact": fact})),
                AgentBranchCommand::Fork { parent, child } => store
                    .fork_branch(&parent, &child)
                    .map(|()| json!({"ok": true})),
                AgentBranchCommand::Merge { child } => store
                    .merge_into_parent(&child)
                    .map(|merged| json!({"ok": true, "mergedFacts": merged})),
                AgentBranchCommand::Rollback { branch } => {
                    store.rollback_branch(&branch).map(|()| json!({"ok": true}))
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
            let shard_idx = RealtimeDataPlaneState::shard_index(&room_id);
            let Ok(mut shard) = state.crdt_shards[shard_idx].lock() else {
                return;
            };
            let doc = shard
                .entry(room_id.clone())
                .or_insert_with(|| StudioCrdtDocument::new(1));
            if body.len() >= 16 && body[0..4] == TSHB_WIRE_MAGIC {
                match doc.ingest_binary_tshb_batch(
                    &domain_id,
                    LayerDomainKind::Coloring,
                    &body,
                    0,
                ) {
                    Ok(batch) => {
                        let total_samples: u32 = batch.iter().map(|(h, _)| h.sample_count).sum();
                        let digest = doc.canonical_state_digest_fnv1a64();
                        let _ = write_json(
                            &mut writer,
                            200,
                            &json!({
                                "roomId": room_id,
                                "shardIndex": shard_idx,
                                "materialDomainId": domain_id,
                                "wireFormat": "tshb",
                                "ingestedCount": batch.len(),
                                "sampleCount": total_samples,
                                "canonicalDigestHex": format!("{digest:016x}")
                            }),
                        );
                    }
                    Err(msg) => {
                        let _ = write_json(&mut writer, 422, &json!({"error":"invalid_tshb_batch","message": msg}));
                    }
                }
            } else {
                match doc.ingest_binary_tsh1_stroke(
                    None,
                    domain_id.clone(),
                    LayerDomainKind::Coloring,
                    fencing_epoch_header,
                    &body,
                    0,
                ) {
                    Ok((hdr, op)) => {
                        let digest = doc.canonical_state_digest_fnv1a64();
                        let _ = write_json(
                            &mut writer,
                            200,
                            &json!({
                                "roomId": room_id,
                                "shardIndex": shard_idx,
                                "materialDomainId": domain_id,
                                "wireFormat": "tsh1",
                                "strokeId": op.stroke_id,
                                "actorId": hdr.actor_id,
                                "hlcPacked": hdr.hlc_packed,
                                "sampleCount": hdr.sample_count,
                                "canonicalDigestHex": format!("{digest:016x}")
                            }),
                        );
                    }
                    Err(msg) => {
                        let _ = write_json(&mut writer, 422, &json!({"error":"invalid_tsh1_frame","message": msg}));
                    }
                }
            }
        }
        _ => {
            let _ = write_json(&mut writer, 404, &json!({"error":"not_found"}));
        }
    }
}

fn write_json<W: Write>(writer: &mut W, status: u16, body: &Value) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        413 => "Payload Too Large",
        422 => "Unprocessable Entity",
        _ => "Error",
    };
    let bytes = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        bytes.len()
    );
    writer.write_all(head.as_bytes())?;
    writer.write_all(&bytes)?;
    writer.flush()
}
