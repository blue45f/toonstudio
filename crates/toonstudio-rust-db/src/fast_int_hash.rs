#![forbid(unsafe_code)]
//! 신뢰된 내부 정수 키(`PageId`, `u32`, `u64`, `TxnId`) 전용 고속 결정론적 해시.
//!
//! HashDoS 방지를 위해 외부·사용자 입력 `String` 키에는 절대 사용하지 않는다.

use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasher, Hasher};

const GOLDEN: u64 = 0x9e37_79b9_7f4a_7c15;
const MIX_A: u64 = 0xbf58_476d_1ce4_e5b9;
const MIX_B: u64 = 0x94d0_49bb_1331_11eb;

#[inline]
fn splitmix_step(state: u64, value: u64) -> u64 {
    let mut z = state.rotate_left(5).wrapping_add(value).wrapping_add(GOLDEN);
    z = (z ^ (z >> 30)).wrapping_mul(MIX_A);
    z = (z ^ (z >> 27)).wrapping_mul(MIX_B);
    z ^ (z >> 31)
}

#[derive(Debug, Clone, Copy, Default)]
pub struct FastIntBuildHasher;

impl BuildHasher for FastIntBuildHasher {
    type Hasher = FastIntHasher;

    #[inline]
    fn build_hasher(&self) -> Self::Hasher {
        FastIntHasher { state: 0 }
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub struct FastIntHasher {
    state: u64,
}

impl Hasher for FastIntHasher {
    #[inline]
    fn finish(&self) -> u64 {
        self.state
    }

    #[inline]
    fn write(&mut self, bytes: &[u8]) {
        let (chunks, rem) = bytes.as_chunks::<8>();
        for &chunk in chunks {
            self.state = splitmix_step(self.state, u64::from_ne_bytes(chunk));
        }
        if !rem.is_empty() {
            let mut tail = 0u64;
            for (i, &b) in rem.iter().enumerate() {
                tail |= u64::from(b) << (i * 8);
            }
            self.state = splitmix_step(self.state, tail);
        }
    }

    #[inline]
    fn write_u32(&mut self, i: u32) {
        self.state = splitmix_step(self.state, u64::from(i));
    }

    #[inline]
    fn write_u64(&mut self, i: u64) {
        self.state = splitmix_step(self.state, i);
    }

    #[inline]
    fn write_usize(&mut self, i: usize) {
        self.state = splitmix_step(self.state, i as u64);
    }
}

pub type FastIntMap<K, V> = HashMap<K, V, FastIntBuildHasher>;
pub type FastIntSet<K> = HashSet<K, FastIntBuildHasher>;
