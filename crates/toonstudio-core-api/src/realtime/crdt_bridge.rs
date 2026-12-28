#![forbid(unsafe_code)]
//! `TSCR` CRDT 바이너리 봉투 코덱 · `lib0`/`y-protocols` 동기화 프레이밍 · State Vector 병합 브리지.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use studio_crdt_sync_kernel::{
    CrdtElementOp, LayerDomainKind, StudioCrdtDocument, TSH1_WIRE_MAGIC, TSHB_WIRE_MAGIC,
    TSHT_WIRE_MAGIC,
};
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

pub const TSCR_MAGIC: u32 = 0x5453_4352;
pub const TSCR_FORMAT_VERSION: u8 = 1;
pub const TSCR_HEADER_LEN: usize = 24;
pub const TSCR_CODEC_RAW: u8 = 0;

pub const MAX_CRDT_UPDATE_BYTES: usize = 48 * 1024;
pub const MAX_CRDT_STATE_VECTOR_BYTES: usize = 256 * 1024;
pub const MAX_CRDT_SYNC_DIFF_BYTES: usize = 16 * 1024 * 1024;

pub const YJS_SYNC_STEP_1: u64 = 0;
pub const YJS_SYNC_STEP_2: u64 = 1;
pub const YJS_SYNC_UPDATE: u64 = 2;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TscrKind {
    Update = 1,
    StateVector = 2,
    SyncDiff = 3,
}

impl TscrKind {
    pub fn from_u8(raw: u8) -> Result<Self, CrdtBridgeError> {
        match raw {
            1 => Ok(Self::Update),
            2 => Ok(Self::StateVector),
            3 => Ok(Self::SyncDiff),
            _ => Err(CrdtBridgeError::InvalidKind(raw)),
        }
    }

    pub const fn max_payload_bytes(self) -> usize {
        match self {
            Self::Update => MAX_CRDT_UPDATE_BYTES,
            Self::StateVector => MAX_CRDT_STATE_VECTOR_BYTES,
            Self::SyncDiff => MAX_CRDT_SYNC_DIFF_BYTES,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CrdtBridgeError {
    TruncatedHeader,
    InvalidMagic(u32),
    UnsupportedVersion(u8),
    InvalidKind(u8),
    UnsupportedCodec(u8),
    InvalidHeaderLength(u8),
    LengthMismatch { stored: usize, actual: usize },
    DecodedLengthMismatch { stored: u32, decoded: u32 },
    PayloadTooLarge { kind: TscrKind, len: usize },
    CrcMismatch { expected: u32, actual: u32 },
    MalformedVarInt,
    TruncatedPayload,
    InvalidSyncMessageType(u64),
    KernelError(String),
}

impl std::fmt::Display for CrdtBridgeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::TruncatedHeader => write!(f, "TSCR envelope truncated"),
            Self::InvalidMagic(m) => write!(f, "Invalid TSCR magic 0x{m:08x}"),
            Self::UnsupportedVersion(v) => write!(f, "Unsupported TSCR version {v}"),
            Self::InvalidKind(k) => write!(f, "Unsupported TSCR kind {k}"),
            Self::UnsupportedCodec(c) => write!(f, "Unsupported TSCR codec {c}"),
            Self::InvalidHeaderLength(h) => write!(f, "Invalid TSCR header length {h}"),
            Self::LengthMismatch { stored, actual } => {
                write!(
                    f,
                    "TSCR payload length mismatch: header={stored}, actual={actual}"
                )
            }
            Self::DecodedLengthMismatch { stored, decoded } => {
                write!(
                    f,
                    "TSCR decoded length mismatch: stored={stored}, decoded={decoded}"
                )
            }
            Self::PayloadTooLarge { kind, len } => {
                write!(f, "TSCR payload too large for {kind:?}: {len} bytes")
            }
            Self::CrcMismatch { expected, actual } => {
                write!(
                    f,
                    "TSCR CRC32 mismatch: expected=0x{expected:08x}, actual=0x{actual:08x}"
                )
            }
            Self::MalformedVarInt => write!(f, "Malformed lib0 unsigned varint"),
            Self::TruncatedPayload => write!(f, "Truncated lib0 binary payload"),
            Self::InvalidSyncMessageType(t) => write!(f, "Unsupported y-protocols sync type {t}"),
            Self::KernelError(msg) => write!(f, "CRDT kernel error: {msg}"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TscrEnvelope {
    pub kind: TscrKind,
    pub payload: Vec<u8>,
}

pub fn encode_tscr_envelope(kind: TscrKind, payload: &[u8]) -> Result<Vec<u8>, CrdtBridgeError> {
    if payload.len() > kind.max_payload_bytes() {
        return Err(CrdtBridgeError::PayloadTooLarge {
            kind,
            len: payload.len(),
        });
    }
    let len_u32 = u32::try_from(payload.len()).map_err(|_| CrdtBridgeError::PayloadTooLarge {
        kind,
        len: payload.len(),
    })?;
    let crc = crc32_ieee(payload);
    let mut out = Vec::with_capacity(TSCR_HEADER_LEN + payload.len());
    out.extend_from_slice(&TSCR_MAGIC.to_be_bytes());
    out.push(TSCR_FORMAT_VERSION);
    out.push(kind as u8);
    out.push(TSCR_CODEC_RAW);
    out.push(0);
    out.extend_from_slice(&(TSCR_HEADER_LEN as u16).to_be_bytes());
    out.extend_from_slice(&[0u8; 2]);
    out.extend_from_slice(&len_u32.to_be_bytes());
    out.extend_from_slice(&len_u32.to_be_bytes());
    out.extend_from_slice(&crc.to_be_bytes());
    out.extend_from_slice(payload);
    Ok(out)
}

pub fn decode_tscr_envelope(bytes: &[u8]) -> Result<TscrEnvelope, CrdtBridgeError> {
    if bytes.len() < TSCR_HEADER_LEN {
        return Err(CrdtBridgeError::TruncatedHeader);
    }
    let magic = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    if magic != TSCR_MAGIC {
        return Err(CrdtBridgeError::InvalidMagic(magic));
    }
    let version = bytes[4];
    if version != TSCR_FORMAT_VERSION {
        return Err(CrdtBridgeError::UnsupportedVersion(version));
    }
    let kind = TscrKind::from_u8(bytes[5])?;
    let codec = bytes[6];
    if codec != TSCR_CODEC_RAW {
        return Err(CrdtBridgeError::UnsupportedCodec(codec));
    }
    let hdr_len_u8 = bytes[8] as usize;
    let hdr_len_be = u16::from_be_bytes([bytes[8], bytes[9]]) as usize;
    if hdr_len_u8 != TSCR_HEADER_LEN && hdr_len_be != TSCR_HEADER_LEN {
        return Err(CrdtBridgeError::InvalidHeaderLength(bytes[8]));
    }
    let stored_len = u32::from_be_bytes([bytes[12], bytes[13], bytes[14], bytes[15]]);
    let decoded_len = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let expected_crc = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    if stored_len != decoded_len {
        return Err(CrdtBridgeError::DecodedLengthMismatch {
            stored: stored_len,
            decoded: decoded_len,
        });
    }
    let stored = stored_len as usize;
    if stored > kind.max_payload_bytes() {
        return Err(CrdtBridgeError::PayloadTooLarge { kind, len: stored });
    }
    let payload = &bytes[TSCR_HEADER_LEN..];
    if payload.len() != stored {
        return Err(CrdtBridgeError::LengthMismatch {
            stored,
            actual: payload.len(),
        });
    }
    let actual_crc = crc32_ieee(payload);
    if actual_crc != expected_crc {
        return Err(CrdtBridgeError::CrcMismatch {
            expected: expected_crc,
            actual: actual_crc,
        });
    }
    Ok(TscrEnvelope {
        kind,
        payload: payload.to_vec(),
    })
}

/// `TSH1` · `TSHB` · `TSHT` 바이너리 스트로크 페이로드를 크기에 맞춰 `TSCR` 봉투로 감싼다.
pub fn wrap_stroke_wire_in_tscr_envelope(
    stroke_wire: &[u8],
) -> Result<Vec<u8>, CrdtBridgeError> {
    if stroke_wire.len() <= MAX_CRDT_UPDATE_BYTES {
        encode_tscr_envelope(TscrKind::Update, stroke_wire)
    } else {
        let sync_payload = YjsSyncMessage::Update(stroke_wire.to_vec()).encode();
        encode_tscr_envelope(TscrKind::SyncDiff, &sync_payload)
    }
}

/// `TSCR` 봉투의 CRC-32를 검증하고 내부 `TSH1` · `TSHB` · `TSHT` 스트로크 바이트를 추출한다.
pub fn unwrap_tscr_stroke_wire(tscr_bytes: &[u8]) -> Result<Vec<u8>, CrdtBridgeError> {
    let env = decode_tscr_envelope(tscr_bytes)?;
    match env.kind {
        TscrKind::Update => Ok(env.payload),
        TscrKind::SyncDiff => match YjsSyncMessage::decode(&env.payload)? {
            YjsSyncMessage::Update(inner) | YjsSyncMessage::SyncStep2(inner) => Ok(inner),
            YjsSyncMessage::SyncStep1(_) => Err(CrdtBridgeError::InvalidSyncMessageType(0)),
        },
        TscrKind::StateVector => Err(CrdtBridgeError::InvalidKind(env.kind as u8)),
    }
}

pub fn encode_var_uint(mut value: u64, out: &mut Vec<u8>) {
    loop {
        let mut byte = (value & 0x7F) as u8;
        value >>= 7;
        if value != 0 {
            byte |= 0x80;
        }
        out.push(byte);
        if value == 0 {
            break;
        }
    }
}

pub fn decode_var_uint(input: &[u8], cursor: &mut usize) -> Result<u64, CrdtBridgeError> {
    let mut result = 0u64;
    let mut shift = 0u32;
    loop {
        let byte = *input
            .get(*cursor)
            .ok_or(CrdtBridgeError::TruncatedPayload)?;
        *cursor += 1;
        if shift >= 64 {
            return Err(CrdtBridgeError::MalformedVarInt);
        }
        result |= u64::from(byte & 0x7F) << shift;
        if (byte & 0x80) == 0 {
            return Ok(result);
        }
        shift += 7;
    }
}

pub fn encode_var_bytes(bytes: &[u8], out: &mut Vec<u8>) {
    encode_var_uint(bytes.len() as u64, out);
    out.extend_from_slice(bytes);
}

pub fn decode_var_bytes<'a>(
    input: &'a [u8],
    cursor: &mut usize,
) -> Result<&'a [u8], CrdtBridgeError> {
    let len = usize::try_from(decode_var_uint(input, cursor)?)
        .map_err(|_| CrdtBridgeError::MalformedVarInt)?;
    let end = cursor
        .checked_add(len)
        .ok_or(CrdtBridgeError::TruncatedPayload)?;
    let slice = input
        .get(*cursor..end)
        .ok_or(CrdtBridgeError::TruncatedPayload)?;
    *cursor = end;
    Ok(slice)
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct YjsStateVector {
    pub clocks: BTreeMap<u64, u64>,
}

impl YjsStateVector {
    pub fn decode(bytes: &[u8]) -> Result<Self, CrdtBridgeError> {
        let mut cursor = 0usize;
        let count = usize::try_from(decode_var_uint(bytes, &mut cursor)?)
            .map_err(|_| CrdtBridgeError::MalformedVarInt)?;
        if count > 100_000 {
            return Err(CrdtBridgeError::MalformedVarInt);
        }
        let mut clocks = BTreeMap::new();
        for _ in 0..count {
            let client = decode_var_uint(bytes, &mut cursor)?;
            let clock = decode_var_uint(bytes, &mut cursor)?;
            clocks
                .entry(client)
                .and_modify(|prev: &mut u64| *prev = (*prev).max(clock))
                .or_insert(clock);
        }
        Ok(Self { clocks })
    }

    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(1 + self.clocks.len() * 4);
        encode_var_uint(self.clocks.len() as u64, &mut out);
        for (&client, &clock) in &self.clocks {
            encode_var_uint(client, &mut out);
            encode_var_uint(clock, &mut out);
        }
        out
    }

    pub fn merge_max(&mut self, other: &Self) {
        for (&client, &clock) in &other.clocks {
            self.clocks
                .entry(client)
                .and_modify(|prev| *prev = (*prev).max(clock))
                .or_insert(clock);
        }
    }

    pub fn dominates(&self, other: &Self) -> bool {
        other
            .clocks
            .iter()
            .all(|(client, &clock)| self.clocks.get(client).copied().unwrap_or(0) >= clock)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum YjsSyncMessage {
    SyncStep1(Vec<u8>),
    SyncStep2(Vec<u8>),
    Update(Vec<u8>),
}

impl YjsSyncMessage {
    pub fn decode(bytes: &[u8]) -> Result<Self, CrdtBridgeError> {
        let mut cursor = 0usize;
        let kind = decode_var_uint(bytes, &mut cursor)?;
        let payload = decode_var_bytes(bytes, &mut cursor)?.to_vec();
        match kind {
            YJS_SYNC_STEP_1 => Ok(Self::SyncStep1(payload)),
            YJS_SYNC_STEP_2 => Ok(Self::SyncStep2(payload)),
            YJS_SYNC_UPDATE => Ok(Self::Update(payload)),
            other => Err(CrdtBridgeError::InvalidSyncMessageType(other)),
        }
    }

    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::new();
        match self {
            Self::SyncStep1(sv) => {
                encode_var_uint(YJS_SYNC_STEP_1, &mut out);
                encode_var_bytes(sv, &mut out);
            }
            Self::SyncStep2(diff) => {
                encode_var_uint(YJS_SYNC_STEP_2, &mut out);
                encode_var_bytes(diff, &mut out);
            }
            Self::Update(update) => {
                encode_var_uint(YJS_SYNC_UPDATE, &mut out);
                encode_var_bytes(update, &mut out);
            }
        }
        out
    }
}

#[derive(Debug, Clone)]
struct RecordedUpdate {
    seq: u64,
    payload: Vec<u8>,
    clocks: YjsStateVector,
}

#[derive(Debug, Clone)]
pub struct CrdtRoomState {
    pub state_version: u64,
    pub state_vector: YjsStateVector,
    pub kernel: StudioCrdtDocument,
    updates: Vec<RecordedUpdate>,
}

impl CrdtRoomState {
    pub fn new(local_actor_id: u32) -> Self {
        Self {
            state_version: 0,
            state_vector: YjsStateVector::default(),
            kernel: StudioCrdtDocument::new(local_actor_id),
            updates: Vec::new(),
        }
    }

    pub fn record_tscr_update(
        &mut self,
        tscr_bytes: &[u8],
        wall_ms: u64,
    ) -> Result<Option<Vec<u8>>, CrdtBridgeError> {
        let env = decode_tscr_envelope(tscr_bytes)?;
        self.record_decoded_tscr_envelope(env, wall_ms)
    }

    pub fn record_decoded_tscr_envelope(
        &mut self,
        env: TscrEnvelope,
        wall_ms: u64,
    ) -> Result<Option<Vec<u8>>, CrdtBridgeError> {
        match env.kind {
            TscrKind::Update => {
                self.push_binary_update(env.payload, wall_ms);
                Ok(None)
            }
            TscrKind::StateVector => {
                let peer_sv = YjsStateVector::decode(&env.payload)?;
                let diff = self.build_diff_envelope(&peer_sv)?;
                Ok(Some(diff))
            }
            TscrKind::SyncDiff => {
                let sync_msg = YjsSyncMessage::decode(&env.payload)?;
                match sync_msg {
                    YjsSyncMessage::SyncStep1(sv_bytes) => {
                        let peer_sv = YjsStateVector::decode(&sv_bytes)?;
                        Ok(Some(self.build_diff_envelope(&peer_sv)?))
                    }
                    YjsSyncMessage::SyncStep2(diff) | YjsSyncMessage::Update(diff) => {
                        if !diff.is_empty() {
                            self.push_binary_update(diff, wall_ms);
                        }
                        Ok(None)
                    }
                }
            }
        }
    }

    fn push_binary_update(&mut self, update: Vec<u8>, wall_ms: u64) {
        self.state_version += 1;
        let inferred_sv = extract_optional_sv_or_ops(&update, &mut self.kernel, wall_ms);
        let mut entry_clocks = inferred_sv;
        if entry_clocks.clocks.is_empty() {
            entry_clocks.clocks.insert(0, self.state_version);
        }
        self.state_vector.merge_max(&entry_clocks);
        if self.updates.len() >= 1024 {
            let drain = self.updates.len() - 511;
            self.updates.drain(0..drain);
        }
        self.updates.push(RecordedUpdate {
            seq: self.state_version,
            payload: update,
            clocks: entry_clocks,
        });
    }

    fn build_diff_envelope(&self, peer_sv: &YjsStateVector) -> Result<Vec<u8>, CrdtBridgeError> {
        let missing: Vec<&RecordedUpdate> = self
            .updates
            .iter()
            .filter(|entry| {
                !peer_sv.dominates(&entry.clocks)
                    || entry.seq > *peer_sv.clocks.get(&0).unwrap_or(&0)
            })
            .collect();
        let mut combined = Vec::new();
        if missing.len() == 1 {
            combined.extend_from_slice(&missing[0].payload);
        } else if !missing.is_empty() {
            encode_var_uint(missing.len() as u64, &mut combined);
            for item in missing {
                encode_var_bytes(&item.payload, &mut combined);
            }
        }
        let msg = YjsSyncMessage::SyncStep2(combined).encode();
        encode_tscr_envelope(TscrKind::SyncDiff, &msg)
    }

    pub fn encoded_state_vector_envelope(&self) -> Result<Vec<u8>, CrdtBridgeError> {
        encode_tscr_envelope(TscrKind::StateVector, &self.state_vector.encode())
    }
}

fn extract_optional_sv_or_ops(
    payload: &[u8],
    kernel: &mut StudioCrdtDocument,
    wall_ms: u64,
) -> YjsStateVector {
    // 무JSON 패스트패스: TSHT 바이너리 Undo Tombstone 직접 병합
    if payload.len() >= 36 && payload[0..4] == TSHT_WIRE_MAGIC {
        if let Ok(op) = kernel.ingest_binary_tsht_tombstone(LayerDomainKind::Coloring, payload, wall_ms) {
            let mut sv = YjsStateVector::default();
            sv.clocks
                .insert(u64::from(op.mutation_hlc.actor_id), op.mutation_hlc.packed);
            return sv;
        }
    }
    // 무JSON 패스트패스: TSHB 멀티 스트로크 바이너리 배치 직접 병합
    if payload.len() >= 16 && payload[0..4] == TSHB_WIRE_MAGIC {
        if let Ok(batch) = kernel.ingest_binary_tshb_batch(
            "tscr-default-domain",
            LayerDomainKind::Coloring,
            payload,
            wall_ms,
        ) {
            let mut sv = YjsStateVector::default();
            for (hdr, _) in batch {
                sv.clocks
                    .entry(u64::from(hdr.actor_id))
                    .and_modify(|prev| *prev = (*prev).max(hdr.hlc_packed))
                    .or_insert(hdr.hlc_packed);
            }
            return sv;
        }
    }
    // 무JSON 패스트패스: TSH1 64-bit HLC 2차 평면 ZigZag-LEB128 바이너리 스트로크 프레임 직접 병합
    if payload.len() >= 28 && payload[0..4] == TSH1_WIRE_MAGIC {
        if let Ok((hdr, _)) = kernel.ingest_binary_tsh1_stroke(
            None,
            "tscr-default-domain".to_string(),
            LayerDomainKind::Coloring,
            0,
            payload,
            wall_ms,
        ) {
            let mut sv = YjsStateVector::default();
            sv.clocks.insert(u64::from(hdr.actor_id), hdr.hlc_packed);
            return sv;
        }
    }
    if let Ok(ops) = serde_json::from_slice::<Vec<CrdtElementOp>>(payload) {
        let _ = kernel.apply_remote_delta_batch(&ops, wall_ms);
        let mut sv = YjsStateVector::default();
        for op in ops {
            sv.clocks
                .entry(u64::from(op.timestamp.actor_id))
                .and_modify(|prev| *prev = (*prev).max(op.timestamp.packed))
                .or_insert(op.timestamp.packed);
        }
        return sv;
    }
    YjsStateVector::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tscr_envelope_roundtrip_and_crc_tamper_detection() {
        let raw = vec![1, 2, 3, 4, 5, 42];
        let encoded = encode_tscr_envelope(TscrKind::Update, &raw).unwrap();
        assert_eq!(&encoded[0..4], b"TSCR");
        let decoded = decode_tscr_envelope(&encoded).unwrap();
        assert_eq!(decoded.kind, TscrKind::Update);
        assert_eq!(decoded.payload, raw);

        let mut tampered = encoded.clone();
        tampered[TSCR_HEADER_LEN] ^= 0xFF;
        assert!(matches!(
            decode_tscr_envelope(&tampered),
            Err(CrdtBridgeError::CrcMismatch { .. })
        ));
    }

    #[test]
    fn tscr_rejects_oversized_update_budget() {
        let big = vec![0xAA; MAX_CRDT_UPDATE_BYTES + 1];
        assert!(matches!(
            encode_tscr_envelope(TscrKind::Update, &big),
            Err(CrdtBridgeError::PayloadTooLarge {
                kind: TscrKind::Update,
                ..
            })
        ));
    }

    #[test]
    fn yjs_state_vector_merge_and_sync_step_roundtrip() {
        let mut sv_a = YjsStateVector::default();
        sv_a.clocks.insert(101, 4);
        sv_a.clocks.insert(202, 2);

        let mut sv_b = YjsStateVector::default();
        sv_b.clocks.insert(101, 7);
        sv_b.clocks.insert(303, 1);

        let bytes_b = sv_b.encode();
        let parsed_b = YjsStateVector::decode(&bytes_b).unwrap();
        assert_eq!(parsed_b, sv_b);

        sv_a.merge_max(&parsed_b);
        assert_eq!(sv_a.clocks.get(&101), Some(&7));
        assert_eq!(sv_a.clocks.get(&202), Some(&2));
        assert_eq!(sv_a.clocks.get(&303), Some(&1));

        let step1 = YjsSyncMessage::SyncStep1(sv_b.encode()).encode();
        assert_eq!(
            YjsSyncMessage::decode(&step1).unwrap(),
            YjsSyncMessage::SyncStep1(sv_b.encode())
        );
    }

    #[test]
    fn crdt_room_replays_missing_updates_for_empty_peer_sv() {
        let mut room = CrdtRoomState::new(1);
        let u1 = encode_tscr_envelope(TscrKind::Update, b"stroke-a").unwrap();
        assert!(room.record_tscr_update(&u1, 1_000).unwrap().is_none());
        assert_eq!(room.state_version, 1);

        let empty_sv = YjsStateVector::default().encode();
        let sync1 = YjsSyncMessage::SyncStep1(empty_sv).encode();
        let req = encode_tscr_envelope(TscrKind::SyncDiff, &sync1).unwrap();
        let resp_bytes = room.record_tscr_update(&req, 1_001).unwrap().unwrap();
        let resp_env = decode_tscr_envelope(&resp_bytes).unwrap();
        assert_eq!(resp_env.kind, TscrKind::SyncDiff);
        match YjsSyncMessage::decode(&resp_env.payload).unwrap() {
            YjsSyncMessage::SyncStep2(diff) => assert_eq!(diff, b"stroke-a"),
            other => panic!("unexpected sync msg: {other:?}"),
        }
    }

    #[test]
    fn tscr_ingests_binary_tsh1_hlc_stroke_zero_json() {
        let tsh1 = studio_crdt_sync_kernel::encode_raw_tsh1_frame(
            (2_500_u64 << 16) | 3,
            77,
            1,
            24,
            &[0x04, 0x08, 0x10],
        );
        let env = encode_tscr_envelope(TscrKind::Update, &tsh1).unwrap();
        let mut room_a = CrdtRoomState::new(1);
        let mut room_b = CrdtRoomState::new(2);
        assert!(room_a.record_tscr_update(&env, 2_510).unwrap().is_none());
        assert!(room_b.record_tscr_update(&env, 2_512).unwrap().is_none());
        assert_eq!(room_a.state_vector.clocks.get(&77), Some(&((2_500_u64 << 16) | 3)));
        assert_eq!(
            room_a.kernel.canonical_state_digest_fnv1a64(),
            room_b.kernel.canonical_state_digest_fnv1a64()
        );
        assert_eq!(
            room_a.kernel.ordered_material_domain_strokes("tscr-default-domain").len(),
            1
        );
    }
}
