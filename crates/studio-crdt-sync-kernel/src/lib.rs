//! ToonStudio Native64 + WebAssembly 겸용 초고속 실시간 협업 CRDT & 로컬 스코프 Undo/Redo 커널.
//!
//! - 64-bit HLC(Hybrid Logical Clock: 상위 48-bit 물리 밀리초 + 하위 16-bit 논리 카운터) 기반 LWW-Element-Map으로
//!   교환법칙·결합법칙·멱등성(Strong Eventual Consistency)을 보장한다.
//! - 습식 물감 `MaterialDomain` 펜싱 에포크(`fencing_epoch`)와 HLC 타임스탬프 기반 직렬 스트로크 원장을 제공해
//!   비가환(non-commutative) 광학·픽업 획이 네트워크 역순/중복 수신에도 100% 동일한 재생 순서로 수렴한다.
//! - 직군별 범위 잠금(`ScopedRoleGuard`: 콘티·선화·채색·식자·배경3D)을 O(1) 비트마스크로 검증한다.
//! - `LOCAL_USER_ORIGIN` 전용 Undo/Redo 스택을 분리해 원격 동료의 동시 스트로크 편집이 들어와도
//!   로컬 작가의 `Cmd+Z` 히스토리가 절대 오염되지 않는다.

#![deny(unsafe_code)]

pub mod tsh1_wire;
pub mod wasm_c_abi;

pub use tsh1_wire::{
    crc32_ieee_tsh1, derive_tsh1_stroke_id, encode_raw_tsh1_frame, encode_tshb_wire_batch,
    encode_tsht_tombstone_wire, verify_and_decode_tshb_wire_batch,
    verify_and_decode_tsht_tombstone_wire, verify_and_parse_tsh1_wire, Tsh1WireHeader,
    TshbBatchEntryInput, TshbBatchEntryRef, TshtTombstoneRef, TSH1_CRC_BYTES, TSH1_HEADER_BYTES,
    TSH1_MIN_FRAME_BYTES, TSH1_WIRE_MAGIC, TSH1_WIRE_VERSION, TSHB_ENTRY_HEADER_BYTES,
    TSHB_HEADER_BYTES, TSHB_MIN_FRAME_BYTES, TSHB_WIRE_MAGIC, TSHB_WIRE_VERSION,
    TSHT_HEADER_BYTES, TSHT_MIN_FRAME_BYTES, TSHT_WIRE_MAGIC, TSHT_WIRE_VERSION,
};

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

const FNV1A_64_OFFSET: u64 = 0xCBF2_9CE4_8422_2325;
const FNV1A_64_PRIME: u64 = 0x0000_0100_0000_01B3;

#[inline]
fn fnv1a64_mix(mut hash: u64, bytes: &[u8]) -> u64 {
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(FNV1A_64_PRIME);
    }
    hash
}

/// 64-bit Hybrid Logical Clock 타임스탬프 (물리 시각 48-bit << 16 | 논리 카운터 16-bit).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct HlcTimestamp {
    pub packed: u64,
    pub actor_id: u32,
}

impl HlcTimestamp {
    #[inline]
    pub const fn new(physical_ms: u64, logical: u16, actor_id: u32) -> Self {
        let clamped_ms = physical_ms & 0x0000_FFFF_FFFF_FFFF;
        Self {
            packed: (clamped_ms << 16) | (logical as u64),
            actor_id,
        }
    }

    #[inline]
    pub const fn physical_ms(self) -> u64 {
        self.packed >> 16
    }

    #[inline]
    pub const fn logical(self) -> u16 {
        (self.packed & 0xFFFF) as u16
    }
}

#[derive(Debug, Clone)]
pub struct HlcClock {
    actor_id: u32,
    last_physical_ms: u64,
    logical: u16,
}

impl HlcClock {
    pub const fn new(actor_id: u32) -> Self {
        Self {
            actor_id,
            last_physical_ms: 0,
            logical: 0,
        }
    }

    pub fn tick_local(&mut self, wall_ms: u64) -> HlcTimestamp {
        if wall_ms > self.last_physical_ms {
            self.last_physical_ms = wall_ms;
            self.logical = 0;
        } else {
            self.logical = self.logical.saturating_add(1);
        }
        HlcTimestamp::new(self.last_physical_ms, self.logical, self.actor_id)
    }

    pub fn observe_remote(&mut self, remote: HlcTimestamp, wall_ms: u64) -> HlcTimestamp {
        let remote_ms = remote.physical_ms();
        let max_ms = wall_ms.max(self.last_physical_ms).max(remote_ms);
        if max_ms == self.last_physical_ms && max_ms == remote_ms {
            self.logical = self.logical.max(remote.logical()).saturating_add(1);
        } else if max_ms == self.last_physical_ms {
            self.logical = self.logical.saturating_add(1);
        } else if max_ms == remote_ms {
            self.logical = remote.logical().saturating_add(1);
        } else {
            self.logical = 0;
        }
        self.last_physical_ms = max_ms;
        HlcTimestamp::new(self.last_physical_ms, self.logical, self.actor_id)
    }
}

/// 웹툰 제작 파이프라인 직군별 레이어 종류 비트마스크 (O(1) 권한 검증).
pub const LAYER_MASK_STORYBOARD: u8 = 1 << 0;
pub const LAYER_MASK_LINEART: u8 = 1 << 1;
pub const LAYER_MASK_COLORING: u8 = 1 << 2;
pub const LAYER_MASK_LETTERING: u8 = 1 << 3;
pub const LAYER_MASK_BG3D: u8 = 1 << 4;
pub const LAYER_MASK_ALL: u8 = 0x1F;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LayerDomainKind {
    Storyboard,
    Lineart,
    Coloring,
    Lettering,
    Bg3d,
}

impl LayerDomainKind {
    #[inline]
    pub const fn bit(self) -> u8 {
        match self {
            Self::Storyboard => LAYER_MASK_STORYBOARD,
            Self::Lineart => LAYER_MASK_LINEART,
            Self::Coloring => LAYER_MASK_COLORING,
            Self::Lettering => LAYER_MASK_LETTERING,
            Self::Bg3d => LAYER_MASK_BG3D,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrdtElementOp {
    pub element_id: String,
    pub cut_id: String,
    pub layer_kind: LayerDomainKind,
    pub timestamp: HlcTimestamp,
    /// `Some(payload_json)` = Upsert, `None` = Tombstone(삭제).
    pub value: Option<String>,
}

/// 비가환(습식 안료 혼합·픽업) 및 선화 브러시 획을 위한 불변 HLC 평면 `ZigZag-LEB128` 스트로크 청크 연산 (`D07`/`T26`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HlcStrokeChunkOp {
    pub stroke_id: String,
    pub material_domain_id: String,
    pub layer_kind: LayerDomainKind,
    pub fencing_epoch: u64,
    pub creation_hlc: HlcTimestamp,
    pub mutation_hlc: HlcTimestamp,
    /// `Some(leb128_bytes)` = 활성 획 청크, `None` = Tombstone(Undo 취소됨).
    pub payload_leb128: Option<Vec<u8>>,
}

#[derive(Debug, Clone)]
struct UndoEntry {
    element_id: String,
    cut_id: String,
    layer_kind: LayerDomainKind,
    previous_value: Option<String>,
    applied_value: Option<String>,
}

#[derive(Debug, Clone)]
struct StrokeUndoEntry {
    stroke_id: String,
    material_domain_id: String,
    layer_kind: LayerDomainKind,
    fencing_epoch: u64,
    creation_hlc: HlcTimestamp,
    previous_payload: Option<Vec<u8>>,
    applied_payload: Option<Vec<u8>>,
}

/// 실시간 동시 편집 문서 + State Vector 차분 동기화 + `MaterialDomain` 스트로크 원장 + `LOCAL_USER_ORIGIN` Undo/Redo 엔진.
#[derive(Debug, Clone)]
pub struct StudioCrdtDocument {
    local_actor_id: u32,
    clock: HlcClock,
    elements: BTreeMap<String, CrdtElementOp>,
    stroke_chunks: BTreeMap<String, HlcStrokeChunkOp>,
    /// `actor_id -> 해당 액터로부터 수신한 최대 packed HLC` (State Vector)
    state_vector: HashMap<u32, u64>,
    /// `actor_id -> 허용된 레이어 비트마스크`
    actor_permissions: HashMap<u32, u8>,
    local_undo_stack: Vec<UndoEntry>,
    local_redo_stack: Vec<UndoEntry>,
    local_stroke_undo_stack: Vec<StrokeUndoEntry>,
    local_stroke_redo_stack: Vec<StrokeUndoEntry>,
}

impl StudioCrdtDocument {
    pub fn new(local_actor_id: u32) -> Self {
        let mut actor_permissions = HashMap::new();
        actor_permissions.insert(local_actor_id, LAYER_MASK_ALL);
        Self {
            local_actor_id,
            clock: HlcClock::new(local_actor_id),
            elements: BTreeMap::new(),
            stroke_chunks: BTreeMap::new(),
            state_vector: HashMap::new(),
            actor_permissions,
            local_undo_stack: Vec::new(),
            local_redo_stack: Vec::new(),
            local_stroke_undo_stack: Vec::new(),
            local_stroke_redo_stack: Vec::new(),
        }
    }

    pub fn set_actor_layer_mask(&mut self, actor_id: u32, allowed_mask: u8) {
        self.actor_permissions.insert(actor_id, allowed_mask);
    }

    #[inline]
    pub fn is_authorized(&self, actor_id: u32, layer_kind: LayerDomainKind) -> bool {
        let mask = self
            .actor_permissions
            .get(&actor_id)
            .copied()
            .unwrap_or(LAYER_MASK_ALL);
        (mask & layer_kind.bit()) != 0
    }

    /// 로컬 사용자 편집 (`LOCAL_USER_ORIGIN`) — Undo 스택에 기록되며 Redo 스택을 초기화한다.
    pub fn apply_local_edit(
        &mut self,
        element_id: String,
        cut_id: String,
        layer_kind: LayerDomainKind,
        value: Option<String>,
        wall_ms: u64,
    ) -> Result<CrdtElementOp, String> {
        if !self.is_authorized(self.local_actor_id, layer_kind) {
            return Err(format!(
                "직군 권한 거부: actor {}는 {:?} 레이어를 수정할 수 없습니다.",
                self.local_actor_id, layer_kind
            ));
        }
        let previous_value = self
            .elements
            .get(&element_id)
            .and_then(|existing| existing.value.clone());

        let ts = self.clock.tick_local(wall_ms);
        let op = CrdtElementOp {
            element_id: element_id.clone(),
            cut_id: cut_id.clone(),
            layer_kind,
            timestamp: ts,
            value: value.clone(),
        };
        self.merge_single_op(op.clone())?;

        self.local_undo_stack.push(UndoEntry {
            element_id,
            cut_id,
            layer_kind,
            previous_value,
            applied_value: value,
        });
        self.local_redo_stack.clear();
        Ok(op)
    }

    /// 원격 동료 델타 배치 병합 — 로컬 Undo/Redo 스택을 절대 건드리지 않는다.
    pub fn apply_remote_delta_batch(
        &mut self,
        ops: &[CrdtElementOp],
        wall_ms: u64,
    ) -> Result<usize, String> {
        let mut applied = 0_usize;
        for op in ops {
            if !self.is_authorized(op.timestamp.actor_id, op.layer_kind) {
                return Err(format!(
                    "원격 권한 거부: actor {}의 {:?} 편집 차단",
                    op.timestamp.actor_id, op.layer_kind
                ));
            }
            self.clock.observe_remote(op.timestamp, wall_ms);
            if self.merge_single_op(op.clone())? {
                applied += 1;
            }
        }
        Ok(applied)
    }

    fn merge_single_op(&mut self, op: CrdtElementOp) -> Result<bool, String> {
        let sv_entry = self.state_vector.entry(op.timestamp.actor_id).or_insert(0);
        if op.timestamp.packed > *sv_entry {
            *sv_entry = op.timestamp.packed;
        }

        if let Some(existing) = self.elements.get(&op.element_id) {
            if existing.timestamp >= op.timestamp {
                return Ok(false);
            }
        }
        self.elements.insert(op.element_id.clone(), op);
        Ok(true)
    }

    /// `pointerup` 시 확정된 불변 HLC `ZigZag-LEB128` 브러시 스트로크 청크를 로컬 커밋한다 (`LOCAL_USER_ORIGIN`).
    pub fn apply_local_stroke_chunk(
        &mut self,
        stroke_id: String,
        material_domain_id: String,
        layer_kind: LayerDomainKind,
        fencing_epoch: u64,
        payload_leb128: Vec<u8>,
        wall_ms: u64,
    ) -> Result<HlcStrokeChunkOp, String> {
        if !self.is_authorized(self.local_actor_id, layer_kind) {
            return Err(format!(
                "직군 권한 거부: actor {}는 {:?} 스트로크를 기록할 수 없습니다.",
                self.local_actor_id, layer_kind
            ));
        }
        let previous = self.stroke_chunks.get(&stroke_id);
        let previous_payload = previous.and_then(|s| s.payload_leb128.clone());
        let ts = self.clock.tick_local(wall_ms);
        let creation_hlc = previous.map_or(ts, |s| s.creation_hlc);
        let op = HlcStrokeChunkOp {
            stroke_id: stroke_id.clone(),
            material_domain_id: material_domain_id.clone(),
            layer_kind,
            fencing_epoch,
            creation_hlc,
            mutation_hlc: ts,
            payload_leb128: Some(payload_leb128.clone()),
        };
        self.merge_single_stroke_op(op.clone());
        self.local_stroke_undo_stack.push(StrokeUndoEntry {
            stroke_id,
            material_domain_id,
            layer_kind,
            fencing_epoch,
            creation_hlc,
            previous_payload,
            applied_payload: Some(payload_leb128),
        });
        self.local_stroke_redo_stack.clear();
        Ok(op)
    }

    /// 원격 피어의 HLC 스트로크 청크 배치를 역순·중복에 무관하게 결정론적으로 병합한다.
    pub fn apply_remote_stroke_batch(
        &mut self,
        ops: &[HlcStrokeChunkOp],
        wall_ms: u64,
    ) -> Result<usize, String> {
        let mut applied = 0usize;
        for op in ops {
            if !self.is_authorized(op.mutation_hlc.actor_id, op.layer_kind) {
                return Err(format!(
                    "원격 스트로크 권한 거부: actor {}의 {:?} 차단",
                    op.mutation_hlc.actor_id, op.layer_kind
                ));
            }
            self.clock.observe_remote(op.mutation_hlc, wall_ms);
            if self.merge_single_stroke_op(op.clone()) {
                applied += 1;
            }
        }
        Ok(applied)
    }

    fn merge_single_stroke_op(&mut self, op: HlcStrokeChunkOp) -> bool {
        let sv_entry = self
            .state_vector
            .entry(op.mutation_hlc.actor_id)
            .or_insert(0);
        if op.mutation_hlc.packed > *sv_entry {
            *sv_entry = op.mutation_hlc.packed;
        }
        if let Some(existing) = self.stroke_chunks.get(&op.stroke_id) {
            if existing.mutation_hlc >= op.mutation_hlc {
                return false;
            }
        }
        self.stroke_chunks.insert(op.stroke_id.clone(), op);
        true
    }

    /// 로컬 작가 전용 브러시 스트로크 `Cmd+Z` (원격 피어의 동시 획은 보존).
    pub fn undo_local_stroke(&mut self, wall_ms: u64) -> Option<HlcStrokeChunkOp> {
        let entry = self.local_stroke_undo_stack.pop()?;
        let ts = self.clock.tick_local(wall_ms);
        let op = HlcStrokeChunkOp {
            stroke_id: entry.stroke_id.clone(),
            material_domain_id: entry.material_domain_id.clone(),
            layer_kind: entry.layer_kind,
            fencing_epoch: entry.fencing_epoch,
            creation_hlc: entry.creation_hlc,
            mutation_hlc: ts,
            payload_leb128: entry.previous_payload.clone(),
        };
        self.merge_single_stroke_op(op.clone());
        self.local_stroke_redo_stack.push(entry);
        Some(op)
    }

    /// 로컬 작가 전용 브러시 스트로크 `Cmd+Shift+Z`.
    pub fn redo_local_stroke(&mut self, wall_ms: u64) -> Option<HlcStrokeChunkOp> {
        let entry = self.local_stroke_redo_stack.pop()?;
        let ts = self.clock.tick_local(wall_ms);
        let op = HlcStrokeChunkOp {
            stroke_id: entry.stroke_id.clone(),
            material_domain_id: entry.material_domain_id.clone(),
            layer_kind: entry.layer_kind,
            fencing_epoch: entry.fencing_epoch,
            creation_hlc: entry.creation_hlc,
            mutation_hlc: ts,
            payload_leb128: entry.applied_payload.clone(),
        };
        self.merge_single_stroke_op(op.clone());
        self.local_stroke_undo_stack.push(entry);
        Some(op)
    }

    /// 지정 `MaterialDomain` 내 활성 획들을 `(fencing_epoch, creation_hlc, stroke_id)` 정본 직렬 순서로 반환한다 (`D07`/`T26`).
    pub fn ordered_material_domain_strokes(&self, material_domain_id: &str) -> Vec<&HlcStrokeChunkOp> {
        let mut list: Vec<&HlcStrokeChunkOp> = self
            .stroke_chunks
            .values()
            .filter(|op| op.material_domain_id == material_domain_id && op.payload_leb128.is_some())
            .collect();
        list.sort_by(|a, b| {
            a.fencing_epoch
                .cmp(&b.fencing_epoch)
                .then_with(|| a.creation_hlc.cmp(&b.creation_hlc))
                .then_with(|| a.stroke_id.cmp(&b.stroke_id))
        });
        list
    }

    /// 문서 전체의 요소 + HLC 스트로크 원장에 대한 결정론적 64비트 FNV-1a 상태 다이제스트를 산출한다 (`NFR-SYNC`).
    pub fn canonical_state_digest_fnv1a64(&self) -> u64 {
        let mut h = FNV1A_64_OFFSET;
        for (id, op) in &self.elements {
            h = fnv1a64_mix(h, id.as_bytes());
            h = fnv1a64_mix(h, &op.timestamp.packed.to_le_bytes());
            h = fnv1a64_mix(h, &op.timestamp.actor_id.to_le_bytes());
            match &op.value {
                Some(v) => {
                    h = fnv1a64_mix(h, &[1]);
                    h = fnv1a64_mix(h, v.as_bytes());
                }
                None => h = fnv1a64_mix(h, &[0]),
            }
        }
        let mut strokes: Vec<&HlcStrokeChunkOp> = self.stroke_chunks.values().collect();
        strokes.sort_by(|a, b| {
            a.material_domain_id
                .cmp(&b.material_domain_id)
                .then_with(|| a.fencing_epoch.cmp(&b.fencing_epoch))
                .then_with(|| a.creation_hlc.cmp(&b.creation_hlc))
                .then_with(|| a.stroke_id.cmp(&b.stroke_id))
        });
        for s in strokes {
            h = fnv1a64_mix(h, s.material_domain_id.as_bytes());
            h = fnv1a64_mix(h, &s.fencing_epoch.to_le_bytes());
            h = fnv1a64_mix(h, &s.creation_hlc.packed.to_le_bytes());
            h = fnv1a64_mix(h, &s.creation_hlc.actor_id.to_le_bytes());
            h = fnv1a64_mix(h, &s.mutation_hlc.packed.to_le_bytes());
            h = fnv1a64_mix(h, &s.mutation_hlc.actor_id.to_le_bytes());
            h = fnv1a64_mix(h, s.stroke_id.as_bytes());
            match &s.payload_leb128 {
                Some(bytes) => {
                    h = fnv1a64_mix(h, &[1]);
                    h = fnv1a64_mix(h, bytes);
                }
                None => h = fnv1a64_mix(h, &[0]),
            }
        }
        h
    }

    /// 로컬 사용자 전용 `Cmd+Z` (원격 피어가 다른 요소를 편집했어도 로컬 변경만 정확히 되돌림).
    pub fn undo_local(&mut self, wall_ms: u64) -> Option<CrdtElementOp> {
        let entry = self.local_undo_stack.pop()?;
        let ts = self.clock.tick_local(wall_ms);
        let op = CrdtElementOp {
            element_id: entry.element_id.clone(),
            cut_id: entry.cut_id.clone(),
            layer_kind: entry.layer_kind,
            timestamp: ts,
            value: entry.previous_value.clone(),
        };
        let _ = self.merge_single_op(op.clone());
        self.local_redo_stack.push(entry);
        Some(op)
    }

    /// 로컬 사용자 전용 `Cmd+Shift+Z`.
    pub fn redo_local(&mut self, wall_ms: u64) -> Option<CrdtElementOp> {
        let entry = self.local_redo_stack.pop()?;
        let ts = self.clock.tick_local(wall_ms);
        let op = CrdtElementOp {
            element_id: entry.element_id.clone(),
            cut_id: entry.cut_id.clone(),
            layer_kind: entry.layer_kind,
            timestamp: ts,
            value: entry.applied_value.clone(),
        };
        let _ = self.merge_single_op(op.clone());
        self.local_undo_stack.push(entry);
        Some(op)
    }

    /// 상대 피어의 State Vector 이후에 발생한 차분 델타만 추출한다 (네트워크 대역폭 최소화).
    pub fn encode_delta_since(&self, peer_state_vector: &HashMap<u32, u64>) -> Vec<CrdtElementOp> {
        self.elements
            .values()
            .filter(|op| {
                let seen = peer_state_vector
                    .get(&op.timestamp.actor_id)
                    .copied()
                    .unwrap_or(0);
                op.timestamp.packed > seen
            })
            .cloned()
            .collect()
    }

    pub fn state_vector(&self) -> &HashMap<u32, u64> {
        &self.state_vector
    }

    pub fn get_live_value(&self, element_id: &str) -> Option<&str> {
        self.elements
            .get(element_id)
            .and_then(|op| op.value.as_deref())
    }

    /// 기준 물리 시각 이전의 삭제 툼스톤을 메모리에서 회수한다.
    pub fn compact_tombstones_before(&mut self, cutoff_physical_ms: u64) -> usize {
        let before = self.elements.len();
        self.elements
            .retain(|_, op| op.value.is_some() || op.timestamp.physical_ms() >= cutoff_physical_ms);
        before - self.elements.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn three_peer_concurrent_edits_converge_identically_regardless_of_arrival_order() {
        let mut peer_a = StudioCrdtDocument::new(1);
        let mut peer_b = StudioCrdtDocument::new(2);
        let mut peer_c = StudioCrdtDocument::new(3);

        let op_a = peer_a
            .apply_local_edit(
                "stroke-1".into(),
                "cut-01".into(),
                LayerDomainKind::Lineart,
                Some("ink-a".into()),
                1_000,
            )
            .unwrap();
        let op_b = peer_b
            .apply_local_edit(
                "stroke-1".into(),
                "cut-01".into(),
                LayerDomainKind::Lineart,
                Some("ink-b".into()),
                1_000,
            )
            .unwrap();
        let op_c = peer_c
            .apply_local_edit(
                "balloon-1".into(),
                "cut-01".into(),
                LayerDomainKind::Lettering,
                Some("대사!".into()),
                1_005,
            )
            .unwrap();

        peer_a
            .apply_remote_delta_batch(&[op_b.clone(), op_c.clone(), op_b.clone()], 1_010)
            .unwrap();
        peer_b
            .apply_remote_delta_batch(&[op_c.clone(), op_a.clone()], 1_010)
            .unwrap();
        peer_c
            .apply_remote_delta_batch(&[op_a, op_b], 1_010)
            .unwrap();

        assert_eq!(peer_a.get_live_value("stroke-1"), Some("ink-b"));
        assert_eq!(peer_b.get_live_value("stroke-1"), Some("ink-b"));
        assert_eq!(peer_c.get_live_value("stroke-1"), Some("ink-b"));
        assert_eq!(peer_a.get_live_value("balloon-1"), Some("대사!"));
        assert_eq!(
            peer_a.canonical_state_digest_fnv1a64(),
            peer_b.canonical_state_digest_fnv1a64()
        );
        assert_eq!(
            peer_b.canonical_state_digest_fnv1a64(),
            peer_c.canonical_state_digest_fnv1a64()
        );
    }

    #[test]
    fn remote_peer_edits_never_corrupt_local_user_origin_undo_redo_stack() {
        let mut artist = StudioCrdtDocument::new(10);
        let mut letterer = StudioCrdtDocument::new(20);

        artist
            .apply_local_edit(
                "line-1".into(),
                "cut-02".into(),
                LayerDomainKind::Lineart,
                Some("v-first".into()),
                100,
            )
            .unwrap();
        artist
            .apply_local_edit(
                "line-1".into(),
                "cut-02".into(),
                LayerDomainKind::Lineart,
                Some("v-second".into()),
                200,
            )
            .unwrap();

        let remote_op = letterer
            .apply_local_edit(
                "text-9".into(),
                "cut-02".into(),
                LayerDomainKind::Lettering,
                Some("쾅!".into()),
                250,
            )
            .unwrap();
        artist.apply_remote_delta_batch(&[remote_op], 260).unwrap();

        artist.undo_local(300).unwrap();
        assert_eq!(artist.get_live_value("line-1"), Some("v-first"));
        assert_eq!(artist.get_live_value("text-9"), Some("쾅!"));

        artist.redo_local(310).unwrap();
        assert_eq!(artist.get_live_value("line-1"), Some("v-second"));
    }

    #[test]
    fn scoped_role_guard_blocks_unauthorized_layer_writes_and_delta_sync_sends_only_unseen() {
        let mut doc = StudioCrdtDocument::new(1);
        doc.set_actor_layer_mask(50, LAYER_MASK_LETTERING);

        let unauthorized_lineart = CrdtElementOp {
            element_id: "illegal-stroke".into(),
            cut_id: "cut-01".into(),
            layer_kind: LayerDomainKind::Lineart,
            timestamp: HlcTimestamp::new(500, 0, 50),
            value: Some("hack".into()),
        };
        assert!(doc
            .apply_remote_delta_batch(&[unauthorized_lineart], 510)
            .is_err());

        doc.apply_local_edit(
            "s1".into(),
            "cut-01".into(),
            LayerDomainKind::Coloring,
            Some("base".into()),
            600,
        )
        .unwrap();
        let peer_sv = doc.state_vector().clone();
        doc.apply_local_edit(
            "s2".into(),
            "cut-01".into(),
            LayerDomainKind::Coloring,
            None,
            700,
        )
        .unwrap();

        let delta = doc.encode_delta_since(&peer_sv);
        assert_eq!(delta.len(), 1);
        assert_eq!(delta[0].element_id, "s2");

        assert_eq!(doc.compact_tombstones_before(800), 1);
    }

    #[test]
    fn ten_thousand_seed_randomized_hlc_stroke_chunks_converge_100_percent() {
        let mut rng_state = 0x9E37_79B9_7F4A_7C15_u64;
        let mut next_u64 = || -> u64 {
            rng_state ^= rng_state << 13;
            rng_state ^= rng_state >> 7;
            rng_state ^= rng_state << 17;
            rng_state
        };

        for seed in 0..10_000_u32 {
            let mut p1 = StudioCrdtDocument::new(1);
            let mut p2 = StudioCrdtDocument::new(2);
            let mut p3 = StudioCrdtDocument::new(3);

            let s1 = p1
                .apply_local_stroke_chunk(
                    format!("st-a-{seed}"),
                    "wet-domain-1".into(),
                    LayerDomainKind::Coloring,
                    u64::from(seed % 3),
                    vec![1, 2, (seed & 0xFF) as u8],
                    1_000 + u64::from(seed % 7),
                )
                .unwrap();
            let s2 = p2
                .apply_local_stroke_chunk(
                    format!("st-b-{seed}"),
                    "wet-domain-1".into(),
                    LayerDomainKind::Coloring,
                    u64::from((seed + 1) % 3),
                    vec![3, 4, ((seed >> 4) & 0xFF) as u8],
                    1_000 + u64::from((seed + 3) % 7),
                )
                .unwrap();
            let s3_undo_cand = p3
                .apply_local_stroke_chunk(
                    format!("st-c-{seed}"),
                    "wet-domain-1".into(),
                    LayerDomainKind::Coloring,
                    u64::from((seed + 2) % 3),
                    vec![5, 6, 7],
                    1_002,
                )
                .unwrap();
            let maybe_tombstone = if (seed & 3) == 0 {
                p3.undo_local_stroke(1_009)
            } else {
                None
            };

            let mut pool = vec![s1, s2, s3_undo_cand];
            if let Some(tomb) = maybe_tombstone {
                pool.push(tomb);
            }
            // 중복 패킷 삽입
            let dup_idx = (next_u64() as usize) % pool.len();
            pool.push(pool[dup_idx].clone());

            // 피어마다 서로 다른 무작위 셔플 순서로 수신
            for peer in [&mut p1, &mut p2, &mut p3] {
                let mut shuffled = pool.clone();
                for i in (1..shuffled.len()).rev() {
                    let j = (next_u64() as usize) % (i + 1);
                    shuffled.swap(i, j);
                }
                peer.apply_remote_stroke_batch(&shuffled, 1_020).unwrap();
            }

            let d1 = p1.canonical_state_digest_fnv1a64();
            let d2 = p2.canonical_state_digest_fnv1a64();
            let d3 = p3.canonical_state_digest_fnv1a64();
            assert_eq!(d1, d2, "seed {seed} 에서 peer1/peer2 다이제스트 불일치");
            assert_eq!(d2, d3, "seed {seed} 에서 peer2/peer3 다이제스트 불일치");
        }
    }
}
