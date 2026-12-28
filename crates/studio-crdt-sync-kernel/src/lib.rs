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

mod state_digest;
pub mod tsh1_wire;
pub mod wasm_c_abi;
mod zigzag_leb128;

use state_digest::{
    compute_canonical_digest_fnv1a64, CachedDigest, StrokeOrderKey, StrokeOrderKeyLike,
    StrokeOrderProbe,
};

pub use tsh1_wire::{
    crc32_ieee_tsh1, decode_zigzag_leb128_i64, derive_tsh1_stroke_id, encode_raw_tsh1_frame,
    encode_tsh1_samples_wire, encode_tshb_wire_batch, encode_tsht_tombstone_wire,
    encode_zigzag_leb128_i64, validate_tshb_wire_batch_with, verify_and_decode_tsh1_samples_wire,
    verify_and_decode_tshb_wire_batch, verify_and_decode_tsht_tombstone_wire,
    verify_and_parse_tsh1_wire, zigzag_decode_u64, zigzag_encode_i64, Tsh1StrokeSample,
    Tsh1WireHeader, TshbBatchEntryInput, TshbBatchEntryRef, TshtTombstoneRef, TSH1_CRC_BYTES,
    TSH1_HEADER_BYTES, TSH1_MIN_FRAME_BYTES, TSH1_WIRE_MAGIC, TSH1_WIRE_VERSION,
    TSHB_ENTRY_HEADER_BYTES, TSHB_HEADER_BYTES, TSHB_MIN_FRAME_BYTES, TSHB_WIRE_MAGIC,
    TSHB_WIRE_VERSION, TSHT_HEADER_BYTES, TSHT_MIN_FRAME_BYTES, TSHT_WIRE_MAGIC,
    TSHT_WIRE_VERSION,
};

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::ops::Bound;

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
    stroke_order: BTreeSet<StrokeOrderKey>,
    live_element_count: usize,
    tombstone_element_count: usize,
    live_stroke_count: usize,
    tombstone_stroke_count: usize,
    cached_digest: CachedDigest,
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
            stroke_order: BTreeSet::new(),
            live_element_count: 0,
            tombstone_element_count: 0,
            live_stroke_count: 0,
            tombstone_stroke_count: 0,
            cached_digest: CachedDigest::new(),
            state_vector: HashMap::new(),
            actor_permissions,
            local_undo_stack: Vec::new(),
            local_redo_stack: Vec::new(),
            local_stroke_undo_stack: Vec::new(),
            local_stroke_redo_stack: Vec::new(),
        }
    }

    #[inline]
    pub const fn live_element_count(&self) -> usize {
        self.live_element_count
    }

    #[inline]
    pub const fn tombstone_element_count(&self) -> usize {
        self.tombstone_element_count
    }

    #[inline]
    pub const fn live_stroke_count(&self) -> usize {
        self.live_stroke_count
    }

    #[inline]
    pub const fn tombstone_stroke_count(&self) -> usize {
        self.tombstone_stroke_count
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
        self.merge_single_op_ref(&op);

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

    /// 원격 동료 델타 배치 병합 — 무할당 권한 사전 검증 후 원자적으로 반영하며 로컬 Undo/Redo 스택을 건드리지 않는다.
    pub fn apply_remote_delta_batch(
        &mut self,
        ops: &[CrdtElementOp],
        wall_ms: u64,
    ) -> Result<usize, String> {
        for op in ops {
            if !self.is_authorized(op.timestamp.actor_id, op.layer_kind) {
                return Err(format!(
                    "원격 권한 거부: actor {}의 {:?} 편집 차단",
                    op.timestamp.actor_id, op.layer_kind
                ));
            }
        }
        let mut applied = 0_usize;
        for op in ops {
            self.clock.observe_remote(op.timestamp, wall_ms);
            if self.merge_single_op_ref(op) {
                applied += 1;
            }
        }
        Ok(applied)
    }

    fn merge_single_op_ref(&mut self, op: &CrdtElementOp) -> bool {
        let sv_entry = self.state_vector.entry(op.timestamp.actor_id).or_insert(0);
        if op.timestamp.packed > *sv_entry {
            *sv_entry = op.timestamp.packed;
        }

        let new_is_live = op.value.is_some();
        if let Some(existing) = self.elements.get_mut(&op.element_id) {
            if existing.timestamp >= op.timestamp {
                return false;
            }
            let old_is_live = existing.value.is_some();
            if old_is_live != new_is_live {
                if new_is_live {
                    self.tombstone_element_count -= 1;
                    self.live_element_count += 1;
                } else {
                    self.live_element_count -= 1;
                    self.tombstone_element_count += 1;
                }
            }
            existing.cut_id.clone_from(&op.cut_id);
            existing.layer_kind = op.layer_kind;
            existing.timestamp = op.timestamp;
            existing.value.clone_from(&op.value);
        } else {
            if new_is_live {
                self.live_element_count += 1;
            } else {
                self.tombstone_element_count += 1;
            }
            self.elements.insert(op.element_id.clone(), op.clone());
        }
        self.cached_digest.invalidate();
        true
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
        self.merge_single_stroke_op_ref(&op);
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

    /// 원격 피어의 HLC 스트로크 청크 배치를 무할당 사전 검증 후 역순·중복에 무관하게 병합한다.
    pub fn apply_remote_stroke_batch(
        &mut self,
        ops: &[HlcStrokeChunkOp],
        wall_ms: u64,
    ) -> Result<usize, String> {
        for op in ops {
            if !self.is_authorized(op.mutation_hlc.actor_id, op.layer_kind) {
                return Err(format!(
                    "원격 스트로크 권한 거부: actor {}의 {:?} 차단",
                    op.mutation_hlc.actor_id, op.layer_kind
                ));
            }
        }
        let mut applied = 0usize;
        for op in ops {
            if self.apply_verified_remote_stroke_op(op, wall_ms) {
                applied += 1;
            }
        }
        Ok(applied)
    }

    pub(crate) fn apply_verified_remote_stroke_op(
        &mut self,
        op: &HlcStrokeChunkOp,
        wall_ms: u64,
    ) -> bool {
        self.clock.observe_remote(op.mutation_hlc, wall_ms);
        self.merge_single_stroke_op_ref(op)
    }

    fn merge_single_stroke_op_ref(&mut self, op: &HlcStrokeChunkOp) -> bool {
        let sv_entry = self
            .state_vector
            .entry(op.mutation_hlc.actor_id)
            .or_insert(0);
        if op.mutation_hlc.packed > *sv_entry {
            *sv_entry = op.mutation_hlc.packed;
        }
        let new_is_live = op.payload_leb128.is_some();
        if let Some(existing) = self.stroke_chunks.get_mut(&op.stroke_id) {
            if existing.mutation_hlc >= op.mutation_hlc {
                return false;
            }
            let old_is_live = existing.payload_leb128.is_some();
            if old_is_live != new_is_live {
                if new_is_live {
                    self.tombstone_stroke_count -= 1;
                    self.live_stroke_count += 1;
                } else {
                    self.live_stroke_count -= 1;
                    self.tombstone_stroke_count += 1;
                }
            }
            let order_changed = existing.material_domain_id != op.material_domain_id
                || existing.fencing_epoch != op.fencing_epoch
                || existing.creation_hlc != op.creation_hlc;
            if order_changed {
                let old_probe = StrokeOrderProbe {
                    material_domain_id: existing.material_domain_id.as_str(),
                    fencing_epoch: existing.fencing_epoch,
                    creation_hlc: existing.creation_hlc,
                    stroke_id: existing.stroke_id.as_str(),
                };
                self.stroke_order
                    .remove(&old_probe as &dyn StrokeOrderKeyLike);
                self.stroke_order.insert(StrokeOrderKey::from_op(op));
            }
            if existing.material_domain_id != op.material_domain_id {
                existing
                    .material_domain_id
                    .clone_from(&op.material_domain_id);
            }
            existing.layer_kind = op.layer_kind;
            existing.fencing_epoch = op.fencing_epoch;
            existing.creation_hlc = op.creation_hlc;
            existing.mutation_hlc = op.mutation_hlc;
            existing.payload_leb128.clone_from(&op.payload_leb128);
        } else {
            if new_is_live {
                self.live_stroke_count += 1;
            } else {
                self.tombstone_stroke_count += 1;
            }
            self.stroke_order.insert(StrokeOrderKey::from_op(op));
            self.stroke_chunks.insert(op.stroke_id.clone(), op.clone());
        }
        self.cached_digest.invalidate();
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
        self.merge_single_stroke_op_ref(&op);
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
        self.merge_single_stroke_op_ref(&op);
        self.local_stroke_undo_stack.push(entry);
        Some(op)
    }

    /// 지정 `MaterialDomain` 내 활성 획들을 `(fencing_epoch, creation_hlc, stroke_id)` 정본 직렬 순서로 반환한다 (`D07`/`T26`).
    pub fn ordered_material_domain_strokes(&self, material_domain_id: &str) -> Vec<&HlcStrokeChunkOp> {
        if self.live_stroke_count == 0 {
            return Vec::new();
        }
        let start = StrokeOrderProbe {
            material_domain_id,
            fencing_epoch: 0,
            creation_hlc: HlcTimestamp {
                packed: 0,
                actor_id: 0,
            },
            stroke_id: "",
        };
        let start_ref: &dyn StrokeOrderKeyLike = &start;
        self.stroke_order
            .range::<dyn StrokeOrderKeyLike, _>((Bound::Included(start_ref), Bound::Unbounded))
            .take_while(|k| k.material_domain_id == material_domain_id)
            .filter_map(|k| {
                self.stroke_chunks
                    .get(&k.stroke_id)
                    .filter(|op| op.payload_leb128.is_some())
            })
            .collect()
    }

    /// 문서 전체의 요소 + HLC 스트로크 원장에 대한 결정론적 64비트 FNV-1a 상태 다이제스트를 산출한다 (`NFR-SYNC`).
    /// 캐시가 유효하면 O(1)에 반환하고, 변경 후 재계산 시에도 정렬된 `stroke_order`를 순회해 O(N log N) 정렬을 생략한다.
    pub fn canonical_state_digest_fnv1a64(&self) -> u64 {
        if let Some(cached) = self.cached_digest.get() {
            return cached;
        }
        let digest =
            compute_canonical_digest_fnv1a64(&self.elements, &self.stroke_chunks, &self.stroke_order);
        self.cached_digest.store(digest);
        digest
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
        let _ = self.merge_single_op_ref(&op);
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
        let _ = self.merge_single_op_ref(&op);
        self.local_undo_stack.push(entry);
        Some(op)
    }

    /// 상대 피어의 State Vector 이후에 발생한 차분 델타만 추출한다 (네트워크 대역폭 최소화).
    pub fn encode_delta_since(&self, peer_state_vector: &HashMap<u32, u64>) -> Vec<CrdtElementOp> {
        let mut out = Vec::new();
        if peer_state_vector.is_empty() {
            out.reserve(self.elements.len());
        }
        for op in self.elements.values() {
            let seen = peer_state_vector
                .get(&op.timestamp.actor_id)
                .copied()
                .unwrap_or(0);
            if op.timestamp.packed > seen {
                out.push(op.clone());
            }
        }
        out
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
        if self.tombstone_element_count == 0 {
            return 0;
        }
        let before = self.elements.len();
        self.elements
            .retain(|_, op| op.value.is_some() || op.timestamp.physical_ms() >= cutoff_physical_ms);
        let removed = before - self.elements.len();
        if removed > 0 {
            self.tombstone_element_count -= removed;
            self.cached_digest.invalidate();
        }
        removed
    }
}

#[cfg(test)]
mod tests;
