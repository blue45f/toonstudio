//! `studio-realtime-data-plane` 재사용 응답 프레이밍 스크래치 버퍼 및 요청/응답 DTO.

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::HashMap;
use std::io::Write;
use studio_crdt_sync_kernel::{CrdtElementOp, LayerDomainKind};

/// 무JSON 바이너리 `TSHB` 배치 응답 프레임 매직(`b"TSHA"`) 및 고정 길이(20바이트).
pub const TSHA_ACK_MAGIC: [u8; 4] = *b"TSHA";
pub const TSHA_ACK_BYTES: usize = 20;

const INITIAL_BODY_SCRATCH_CAP: usize = 4096;
const INITIAL_FRAME_SCRATCH_CAP: usize = 4352;
const MAX_RETAINED_SCRATCH_BYTES: usize = 256 * 1024;

struct ResponseFrameScratch {
    body_buf: Vec<u8>,
    frame_buf: Vec<u8>,
}

impl ResponseFrameScratch {
    fn new() -> Self {
        Self {
            body_buf: Vec::with_capacity(INITIAL_BODY_SCRATCH_CAP),
            frame_buf: Vec::with_capacity(INITIAL_FRAME_SCRATCH_CAP),
        }
    }

    #[inline]
    fn reset_bounded(&mut self) {
        self.body_buf.clear();
        if self.body_buf.capacity() > MAX_RETAINED_SCRATCH_BYTES {
            self.body_buf = Vec::with_capacity(INITIAL_BODY_SCRATCH_CAP);
        }
        self.frame_buf.clear();
        if self.frame_buf.capacity() > MAX_RETAINED_SCRATCH_BYTES {
            self.frame_buf = Vec::with_capacity(INITIAL_FRAME_SCRATCH_CAP);
        }
    }
}

thread_local! {
    static RESPONSE_SCRATCH: RefCell<ResponseFrameScratch> =
        RefCell::new(ResponseFrameScratch::new());
}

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

/// 바이너리 `TSHB` 배치 고속 병합 결과 요약 (JSON 직렬화 없이 직접 반환 가능).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TshbBatchApplySummary {
    pub shard_index: usize,
    pub ingested_count: usize,
    pub sample_count: u32,
    pub canonical_digest: u64,
}

impl TshbBatchApplySummary {
    /// 20바이트 무JSON `TSHA` 응답 프레임을 인코딩한다:
    /// `[b"TSHA", ingested_count: u32 LE, sample_count: u32 LE, canonical_digest: u64 LE]`.
    #[inline]
    pub fn encode_tsha_ack_bytes(self) -> [u8; TSHA_ACK_BYTES] {
        let mut out = [0_u8; TSHA_ACK_BYTES];
        out[0..4].copy_from_slice(&TSHA_ACK_MAGIC);
        out[4..8].copy_from_slice(&(self.ingested_count as u32).to_le_bytes());
        out[8..12].copy_from_slice(&self.sample_count.to_le_bytes());
        out[12..20].copy_from_slice(&self.canonical_digest.to_le_bytes());
        out
    }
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HealthLiveResponse {
    pub(crate) status: &'static str,
    pub(crate) runtime: &'static str,
    pub(crate) arch: &'static str,
    pub(crate) pointer_bits: u32,
    pub(crate) crdt_shards: usize,
    pub(crate) active_rooms: usize,
    pub(crate) sq8_footprint_bytes: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CrdtApplyResponse<'a> {
    pub(crate) room_id: &'a str,
    pub(crate) shard_index: usize,
    pub(crate) emitted_local_ops: &'a [CrdtElementOp],
    pub(crate) remote_applied_count: usize,
    pub(crate) compacted_tombstones: usize,
    pub(crate) state_vector: &'a HashMap<u32, u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CrdtDeltaResponse<'a> {
    pub(crate) room_id: &'a str,
    pub(crate) delta_ops: &'a [CrdtElementOp],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) state_vector: Option<&'a HashMap<u32, u64>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TshbAckJson<'a> {
    pub(crate) room_id: &'a str,
    pub(crate) shard_index: usize,
    pub(crate) material_domain_id: &'a str,
    pub(crate) wire_format: &'static str,
    pub(crate) ingested_count: usize,
    pub(crate) sample_count: u32,
    pub(crate) canonical_digest_hex: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Tsh1AckJson<'a> {
    pub(crate) room_id: &'a str,
    pub(crate) shard_index: usize,
    pub(crate) material_domain_id: &'a str,
    pub(crate) wire_format: &'static str,
    pub(crate) stroke_id: &'a str,
    pub(crate) actor_id: u32,
    pub(crate) hlc_packed: u64,
    pub(crate) sample_count: u32,
    pub(crate) canonical_digest_hex: String,
}

#[inline]
fn http_reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        413 => "Payload Too Large",
        422 => "Unprocessable Entity",
        500 => "Internal Server Error",
        _ => "Error",
    }
}

/// 스레드 로컬 사전 예약 버퍼에 HTTP 헤더+JSON 본문을 단일 병합 프레이밍해 송신한다.
pub(crate) fn write_json<W: Write, T: Serialize>(
    writer: &mut W,
    status: u16,
    body: &T,
) -> std::io::Result<()> {
    let reason = http_reason(status);
    RESPONSE_SCRATCH.with(|cell| {
        let mut scratch = cell.borrow_mut();
        scratch.reset_bounded();
        let ResponseFrameScratch {
            body_buf,
            frame_buf,
        } = &mut *scratch;
        if serde_json::to_writer(&mut *body_buf, body).is_err() {
            body_buf.clear();
            body_buf.extend_from_slice(b"{}");
        }
        let body_len = body_buf.len();
        let _ = write!(
            &mut *frame_buf,
            "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: {body_len}\r\nConnection: close\r\n\r\n"
        );
        frame_buf.extend_from_slice(body_buf);
        writer.write_all(frame_buf)?;
        writer.flush()
    })
}

/// 스레드 로컬 사전 예약 버퍼에 HTTP 헤더+바이너리 본문을 단일 병합 프레이밍해 송신한다.
pub(crate) fn write_binary_frame<W: Write>(
    writer: &mut W,
    status: u16,
    content_type: &str,
    payload: &[u8],
) -> std::io::Result<()> {
    let reason = http_reason(status);
    RESPONSE_SCRATCH.with(|cell| {
        let mut scratch = cell.borrow_mut();
        scratch.reset_bounded();
        let _ = write!(
            &mut scratch.frame_buf,
            "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            payload.len()
        );
        scratch.frame_buf.extend_from_slice(payload);
        writer.write_all(&scratch.frame_buf)?;
        writer.flush()
    })
}
