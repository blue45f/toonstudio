//! ToonStudio Native64 + WebAssembly 겸용 초고속 실시간 협업 CRDT & 로컬 스코프 Undo/Redo 커널.
//!
//! - 64-bit HLC(Hybrid Logical Clock: 상위 48-bit 물리 밀리초 + 하위 16-bit 논리 카운터) 기반 LWW-Element-Map으로
//!   교환법칙·결합법칙·멱등성(Strong Eventual Consistency)을 보장한다.
//! - 직군별 범위 잠금(`ScopedRoleGuard`: 콘티·선화·채색·식자·배경3D)을 O(1) 비트마스크로 검증한다.
//! - `LOCAL_USER_ORIGIN` 전용 Undo/Redo 스택을 분리해 원격 동료의 동시 스트로크 편집이 들어와도
//!   로컬 작가의 `Cmd+Z` 히스토리가 절대 오염되지 않는다.

#![deny(unsafe_code)]

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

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

#[derive(Debug, Clone)]
struct UndoEntry {
    element_id: String,
    cut_id: String,
    layer_kind: LayerDomainKind,
    previous_value: Option<String>,
    applied_value: Option<String>,
}

/// 실시간 동시 편집 문서 + State Vector 차분 동기화 + `LOCAL_USER_ORIGIN` 전용 Undo/Redo 엔진.
#[derive(Debug, Clone)]
pub struct StudioCrdtDocument {
    local_actor_id: u32,
    clock: HlcClock,
    elements: BTreeMap<String, CrdtElementOp>,
    /// `actor_id -> 해당 액터로부터 수신한 최대 packed HLC` (State Vector)
    state_vector: HashMap<u32, u64>,
    /// `actor_id -> 허용된 레이어 비트마스크`
    actor_permissions: HashMap<u32, u8>,
    local_undo_stack: Vec<UndoEntry>,
    local_redo_stack: Vec<UndoEntry>,
}

impl StudioCrdtDocument {
    pub fn new(local_actor_id: u32) -> Self {
        let mut actor_permissions = HashMap::new();
        actor_permissions.insert(local_actor_id, LAYER_MASK_ALL);
        Self {
            local_actor_id,
            clock: HlcClock::new(local_actor_id),
            elements: BTreeMap::new(),
            state_vector: HashMap::new(),
            actor_permissions,
            local_undo_stack: Vec::new(),
            local_redo_stack: Vec::new(),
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
        self.elements.retain(|_, op| {
            op.value.is_some() || op.timestamp.physical_ms() >= cutoff_physical_ms
        });
        before - self.elements.len()
    }
}

#[cfg(target_arch = "wasm32")]
pub mod wasm_bindings {
    use super::*;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub struct WasmStudioCrdtDocument {
        inner: StudioCrdtDocument,
    }

    #[wasm_bindgen]
    impl WasmStudioCrdtDocument {
        #[wasm_bindgen(constructor)]
        pub fn new(local_actor_id: u32) -> Self {
            Self {
                inner: StudioCrdtDocument::new(local_actor_id),
            }
        }

        pub fn apply_remote_delta_json(&mut self, ops_json: &str, wall_ms: f64) -> Result<usize, JsValue> {
            let ops: Vec<CrdtElementOp> = serde_json::from_str(ops_json)
                .map_err(|e| JsValue::from_str(&format!("CRDT 델타 파싱 실패: {e}")))?;
            self.inner
                .apply_remote_delta_batch(&ops, wall_ms as u64)
                .map_err(|e| JsValue::from_str(&e))
        }

        pub fn get_live_value(&self, element_id: &str) -> Option<String> {
            self.inner.get_live_value(element_id).map(ToOwned::to_owned)
        }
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
            .apply_local_edit("stroke-1".into(), "cut-01".into(), LayerDomainKind::Lineart, Some("ink-a".into()), 1_000)
            .unwrap();
        let op_b = peer_b
            .apply_local_edit("stroke-1".into(), "cut-01".into(), LayerDomainKind::Lineart, Some("ink-b".into()), 1_000)
            .unwrap();
        let op_c = peer_c
            .apply_local_edit("balloon-1".into(), "cut-01".into(), LayerDomainKind::Lettering, Some("대사!".into()), 1_005)
            .unwrap();

        // 서로 다른 순서로 브로드캐스트 수신 (교환·결합·멱등성 검증)
        peer_a.apply_remote_delta_batch(&[op_b.clone(), op_c.clone(), op_b.clone()], 1_010).unwrap();
        peer_b.apply_remote_delta_batch(&[op_c.clone(), op_a.clone()], 1_010).unwrap();
        peer_c.apply_remote_delta_batch(&[op_a, op_b], 1_010).unwrap();

        assert_eq!(peer_a.get_live_value("stroke-1"), Some("ink-b"));
        assert_eq!(peer_b.get_live_value("stroke-1"), Some("ink-b"));
        assert_eq!(peer_c.get_live_value("stroke-1"), Some("ink-b"));
        assert_eq!(peer_a.get_live_value("balloon-1"), Some("대사!"));
    }

    #[test]
    fn remote_peer_edits_never_corrupt_local_user_origin_undo_redo_stack() {
        let mut artist = StudioCrdtDocument::new(10);
        let mut letterer = StudioCrdtDocument::new(20);

        artist
            .apply_local_edit("line-1".into(), "cut-02".into(), LayerDomainKind::Lineart, Some("v-first".into()), 100)
            .unwrap();
        artist
            .apply_local_edit("line-1".into(), "cut-02".into(), LayerDomainKind::Lineart, Some("v-second".into()), 200)
            .unwrap();

        // 원격 식자 담당자의 대사 추가가 중간에 끼어듦
        let remote_op = letterer
            .apply_local_edit("text-9".into(), "cut-02".into(), LayerDomainKind::Lettering, Some("쾅!".into()), 250)
            .unwrap();
        artist.apply_remote_delta_batch(&[remote_op], 260).unwrap();

        // 아티스트가 Cmd+Z 실행 시 원격 식자("text-9")는 그대로 유지되고 본인 선화("line-1")만 직전 상태로 복원됨!
        artist.undo_local(300).unwrap();
        assert_eq!(artist.get_live_value("line-1"), Some("v-first"));
        assert_eq!(artist.get_live_value("text-9"), Some("쾅!"));

        artist.redo_local(310).unwrap();
        assert_eq!(artist.get_live_value("line-1"), Some("v-second"));
    }

    #[test]
    fn scoped_role_guard_blocks_unauthorized_layer_writes_and_delta_sync_sends_only_unseen() {
        let mut doc = StudioCrdtDocument::new(1);
        // 액터 50번은 식자(Lettering) 전용 권한만 부여
        doc.set_actor_layer_mask(50, LAYER_MASK_LETTERING);

        let unauthorized_lineart = CrdtElementOp {
            element_id: "illegal-stroke".into(),
            cut_id: "cut-01".into(),
            layer_kind: LayerDomainKind::Lineart,
            timestamp: HlcTimestamp::new(500, 0, 50),
            value: Some("hack".into()),
        };
        assert!(doc.apply_remote_delta_batch(&[unauthorized_lineart], 510).is_err());

        doc.apply_local_edit("s1".into(), "cut-01".into(), LayerDomainKind::Coloring, Some("base".into()), 600).unwrap();
        let peer_sv = doc.state_vector().clone();
        doc.apply_local_edit("s2".into(), "cut-01".into(), LayerDomainKind::Coloring, None, 700).unwrap();

        let delta = doc.encode_delta_since(&peer_sv);
        assert_eq!(delta.len(), 1);
        assert_eq!(delta[0].element_id, "s2");

        assert_eq!(doc.compact_tombstones_before(800), 1);
    }
}
