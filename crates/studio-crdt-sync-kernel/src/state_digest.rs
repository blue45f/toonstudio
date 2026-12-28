//! 결정론적 64비트 FNV-1a 상태 다이제스트 캐시 및 직렬 스트로크 정렬 키.

use crate::{CrdtElementOp, HlcStrokeChunkOp, HlcTimestamp};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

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

/// 변경 시 무효화되고 읽기(`&self`) 시 1회 계산 후 O(1)로 재사용되는 스레드 안전 다이제스트 캐시.
#[derive(Debug, Default)]
pub(crate) struct CachedDigest {
    valid: AtomicBool,
    value: AtomicU64,
}

impl Clone for CachedDigest {
    fn clone(&self) -> Self {
        let valid = self.valid.load(Ordering::Acquire);
        let value = self.value.load(Ordering::Relaxed);
        Self {
            valid: AtomicBool::new(valid),
            value: AtomicU64::new(value),
        }
    }
}

impl CachedDigest {
    pub(crate) const fn new() -> Self {
        Self {
            valid: AtomicBool::new(false),
            value: AtomicU64::new(0),
        }
    }

    #[inline]
    pub(crate) fn get(&self) -> Option<u64> {
        if self.valid.load(Ordering::Acquire) {
            Some(self.value.load(Ordering::Relaxed))
        } else {
            None
        }
    }

    #[inline]
    pub(crate) fn store(&self, digest: u64) {
        self.value.store(digest, Ordering::Relaxed);
        self.valid.store(true, Ordering::Release);
    }

    #[inline]
    pub(crate) fn invalidate(&mut self) {
        *self.valid.get_mut() = false;
    }

    #[cfg(test)]
    pub(crate) fn is_valid(&self) -> bool {
        self.valid.load(Ordering::Acquire)
    }
}

/// `(material_domain_id, fencing_epoch, creation_hlc, stroke_id)` 정본 정렬 키.
/// 매 다이제스트 재계산마다 `Vec` 수집과 `O(N log N)` 정렬을 피하기 위해 증분 유지한다.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct StrokeOrderKey {
    pub(crate) material_domain_id: String,
    pub(crate) fencing_epoch: u64,
    pub(crate) creation_hlc: HlcTimestamp,
    pub(crate) stroke_id: String,
}

impl StrokeOrderKey {
    pub(crate) fn from_op(op: &HlcStrokeChunkOp) -> Self {
        Self {
            material_domain_id: op.material_domain_id.clone(),
            fencing_epoch: op.fencing_epoch,
            creation_hlc: op.creation_hlc,
            stroke_id: op.stroke_id.clone(),
        }
    }
}

/// 힙 할당 없이 `BTreeSet<StrokeOrderKey>` 범위 조회·제거를 수행하기 위한 키 뷰 트레이트.
pub(crate) trait StrokeOrderKeyLike {
    fn key_parts(&self) -> (&str, u64, HlcTimestamp, &str);
}

impl StrokeOrderKeyLike for StrokeOrderKey {
    #[inline]
    fn key_parts(&self) -> (&str, u64, HlcTimestamp, &str) {
        (
            self.material_domain_id.as_str(),
            self.fencing_epoch,
            self.creation_hlc,
            self.stroke_id.as_str(),
        )
    }
}

pub(crate) struct StrokeOrderProbe<'a> {
    pub(crate) material_domain_id: &'a str,
    pub(crate) fencing_epoch: u64,
    pub(crate) creation_hlc: HlcTimestamp,
    pub(crate) stroke_id: &'a str,
}

impl StrokeOrderKeyLike for StrokeOrderProbe<'_> {
    #[inline]
    fn key_parts(&self) -> (&str, u64, HlcTimestamp, &str) {
        (
            self.material_domain_id,
            self.fencing_epoch,
            self.creation_hlc,
            self.stroke_id,
        )
    }
}

impl<'a> std::borrow::Borrow<dyn StrokeOrderKeyLike + 'a> for StrokeOrderKey {
    #[inline]
    fn borrow(&self) -> &(dyn StrokeOrderKeyLike + 'a) {
        self
    }
}

impl PartialEq for dyn StrokeOrderKeyLike + '_ {
    #[inline]
    fn eq(&self, other: &Self) -> bool {
        self.key_parts() == other.key_parts()
    }
}

impl Eq for dyn StrokeOrderKeyLike + '_ {}

impl PartialOrd for dyn StrokeOrderKeyLike + '_ {
    #[inline]
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for dyn StrokeOrderKeyLike + '_ {
    #[inline]
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.key_parts().cmp(&other.key_parts())
    }
}

pub(crate) fn compute_canonical_digest_fnv1a64(
    elements: &BTreeMap<String, CrdtElementOp>,
    stroke_chunks: &BTreeMap<String, HlcStrokeChunkOp>,
    stroke_order: &BTreeSet<StrokeOrderKey>,
) -> u64 {
    let mut h = FNV1A_64_OFFSET;
    for (id, op) in elements {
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
    for key in stroke_order {
        let Some(s) = stroke_chunks.get(&key.stroke_id) else {
            continue;
        };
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
