//! WASM 바이너리 팽창(`core::fmt` 클램프·`copy_from_slice` 패닉 메시지 · `driftsort`/제네릭 정렬 코드)을
//! 제거하는 순수 안전 패닉 없는 스칼라 클램프·복사·비제네릭 힙 정렬·공유 정수 용접 해시맵·대칭 조합 유틸리티.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;
use core::cmp::Ordering;

/// Rust `core::f32::clamp`와 비트 동등(`NaN` 전파 · `-0.0` 보존), 패닉 경로 없음.
#[inline]
#[allow(clippy::manual_clamp)]
pub(crate) fn clamp_f32(x: f32, lo: f32, hi: f32) -> f32 {
    if x.is_nan() {
        return x;
    }
    let hi = if hi < lo { lo } else { hi };
    let mut v = x;
    if v < lo {
        v = lo;
    }
    if v > hi {
        v = hi;
    }
    v
}

/// Rust `core::f64::clamp`와 비트 동등(`NaN` 전파 · `-0.0` 보존), 패닉 경로 없음.
#[inline]
#[allow(clippy::manual_clamp)]
pub(crate) fn clamp_f64(x: f64, lo: f64, hi: f64) -> f64 {
    if x.is_nan() {
        return x;
    }
    let hi = if hi < lo { lo } else { hi };
    let mut v = x;
    if v < lo {
        v = lo;
    }
    if v > hi {
        v = hi;
    }
    v
}

/// 패닉 없는 `i32` 클램프(`hi < lo`이면 `lo`로 수렴).
#[inline]
#[allow(clippy::manual_clamp)]
pub(crate) const fn clamp_i32(val: i32, lo: i32, hi: i32) -> i32 {
    let hi = if hi < lo { lo } else { hi };
    if val < lo {
        lo
    } else if val > hi {
        hi
    } else {
        val
    }
}

/// 패닉 없는 `isize` 클램프(`hi < lo`이면 `lo`로 수렴).
#[inline]
#[allow(clippy::manual_clamp)]
pub(crate) const fn clamp_isize(val: isize, lo: isize, hi: isize) -> isize {
    let hi = if hi < lo { lo } else { hi };
    if val < lo {
        lo
    } else if val > hi {
        hi
    } else {
        val
    }
}

/// 패닉 없는 `u32` 클램프(`hi < lo`이면 `lo`로 수렴).
#[inline]
#[allow(clippy::manual_clamp)]
pub(crate) const fn clamp_u32(val: u32, lo: u32, hi: u32) -> u32 {
    let hi = if hi < lo { lo } else { hi };
    if val < lo {
        lo
    } else if val > hi {
        hi
    } else {
        val
    }
}

/// 패닉 없는 `usize` 클램프(`hi < lo`이면 `lo`로 수렴).
#[inline]
#[allow(clippy::manual_clamp)]
pub(crate) const fn clamp_usize(val: usize, lo: usize, hi: usize) -> usize {
    let hi = if hi < lo { lo } else { hi };
    if val < lo {
        lo
    } else if val > hi {
        hi
    } else {
        val
    }
}

/// 비제네릭 0 초기화 `Vec` 할당 헬퍼 (모노모피즘·`capacity_overflow` 패닉 스텁 중복 제거).
#[inline(never)]
pub(crate) fn try_vec_zeroed_u32(len: usize) -> Result<Vec<u32>, crate::Scene3dKernelError> {
    let mut v = Vec::new();
    v.try_reserve_exact(len)
        .map_err(|_| crate::Scene3dKernelError::AllocationFailed)?;
    v.resize(len, 0u32);
    Ok(v)
}

#[inline(never)]
pub(crate) fn try_vec_zeroed_f32(len: usize) -> Result<Vec<f32>, crate::Scene3dKernelError> {
    let mut v = Vec::new();
    v.try_reserve_exact(len)
        .map_err(|_| crate::Scene3dKernelError::AllocationFailed)?;
    v.resize(len, 0.0_f32);
    Ok(v)
}

/// `#[track_caller]` `copy_from_slice` 패닉 스텁과 `.rs` 경로 문자열을 유발하지 않는 안전 슬라이스 복사.
#[inline]
pub(crate) fn copy_slice_prefix<T: Copy>(dst: &mut [T], src: &[T]) {
    let n = dst.len().min(src.len());
    let mut i = 0;
    while i < n {
        dst[i] = src[i];
        i += 1;
    }
}

/// 범위 경계 패닉 없는 부분 슬라이스 복사 (`dst[dst_start..+len] <- src[src_start..+len]`).
#[inline]
pub(crate) fn copy_slice_range<T: Copy>(
    dst: &mut [T],
    dst_start: usize,
    src: &[T],
    src_start: usize,
    len: usize,
) {
    if let (Some(d), Some(s)) = (
        dst_start
            .checked_add(len)
            .and_then(|end| dst.get_mut(dst_start..end)),
        src_start
            .checked_add(len)
            .and_then(|end| src.get(src_start..end)),
    ) {
        copy_slice_prefix(d, s);
    }
}

#[inline(never)]
fn sift_down_u32_by(
    slice: &mut [u32],
    mut root: usize,
    end: usize,
    cmp: &dyn Fn(u32, u32) -> Ordering,
) {
    loop {
        let Some(mut child) = root.checked_mul(2).and_then(|v| v.checked_add(1)) else {
            return;
        };
        if child >= end {
            return;
        }
        if child + 1 < end && cmp(slice[child + 1], slice[child]).is_gt() {
            child += 1;
        }
        if !cmp(slice[child], slice[root]).is_gt() {
            return;
        }
        slice.swap(root, child);
        root = child;
    }
}

/// 비제네릭·패닉 없는 `O(n log n)` 제자리 `u32` 인덱스 힙 정렬 (모노모피즘 코드 중복 제거).
#[inline(never)]
pub(crate) fn heapsort_u32_by(idx: &mut [u32], cmp: &dyn Fn(u32, u32) -> Ordering) {
    let n = idx.len();
    if n < 2 {
        return;
    }
    let mut start = n / 2;
    while start > 0 {
        start -= 1;
        sift_down_u32_by(idx, start, n, cmp);
    }
    let mut end = n;
    while end > 1 {
        end -= 1;
        idx.swap(0, end);
        sift_down_u32_by(idx, 0, end, cmp);
    }
}

#[inline(never)]
fn sift_down_u64(slice: &mut [u64], mut root: usize, end: usize) {
    loop {
        let Some(mut child) = root.checked_mul(2).and_then(|v| v.checked_add(1)) else {
            return;
        };
        if child >= end {
            return;
        }
        if child + 1 < end && slice[child + 1] > slice[child] {
            child += 1;
        }
        if slice[child] <= slice[root] {
            return;
        }
        slice.swap(root, child);
        root = child;
    }
}

/// 비제네릭·패닉 없는 `O(n log n)` 제자리 `u64` 오름차순 힙 정렬.
#[inline(never)]
pub(crate) fn heapsort_u64(slice: &mut [u64]) {
    let n = slice.len();
    if n < 2 {
        return;
    }
    let mut start = n / 2;
    while start > 0 {
        start -= 1;
        sift_down_u64(slice, start, n);
    }
    let mut end = n;
    while end > 1 {
        end -= 1;
        slice.swap(0, end);
        sift_down_u64(slice, 0, end);
    }
}

/// `[i64; 3]` 공간 격자 키용 SplitMix64 해시.
#[inline]
pub(crate) fn hash_int3(k: [i64; 3]) -> usize {
    let mut h = (k[0] as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    h ^= (k[1] as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h ^= (k[2] as u64).wrapping_mul(0x94D0_49BB_1331_11EB);
    h ^= h >> 30;
    h = h.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    (h ^ (h >> 27)) as usize
}

/// 공유 개방 주소법 `[i64; 3] -> u32` 공간 용접·격자 해시맵 (비인라인 단일 구현, `Vec<i64>` 평탄화).
pub(crate) struct Int3WeldMap {
    slots: Vec<u32>,
    keys: Vec<i64>,
    vals: Vec<u32>,
}

impl Int3WeldMap {
    #[inline(never)]
    pub(crate) fn with_capacity(expected: usize) -> Self {
        let cap = (expected.saturating_mul(2)).next_power_of_two().max(16);
        Self {
            slots: vec![u32::MAX; cap],
            keys: Vec::with_capacity(expected.saturating_mul(3)),
            vals: Vec::with_capacity(expected),
        }
    }

    #[inline(never)]
    pub(crate) fn try_with_capacity(expected: usize) -> Result<Self, crate::Scene3dKernelError> {
        let cap = expected
            .checked_mul(2)
            .and_then(|v| v.max(16).checked_next_power_of_two())
            .ok_or(crate::Scene3dKernelError::InvalidDimensions)?;
        let mut slots = Vec::new();
        slots
            .try_reserve_exact(cap)
            .map_err(|_| crate::Scene3dKernelError::AllocationFailed)?;
        slots.resize(cap, u32::MAX);
        Ok(Self {
            slots,
            keys: Vec::new(),
            vals: Vec::new(),
        })
    }

    #[inline(never)]
    fn grow(&mut self) {
        let new_cap = (self.slots.len().saturating_mul(2)).max(64);
        let mask = new_cap - 1;
        let mut rebuilt = vec![u32::MAX; new_cap];
        let count = self.vals.len();
        for id in 0..count {
            let b = id * 3;
            let mut slot = hash_int3([self.keys[b], self.keys[b + 1], self.keys[b + 2]]) & mask;
            while rebuilt[slot] != u32::MAX {
                slot = (slot + 1) & mask;
            }
            rebuilt[slot] = id as u32;
        }
        self.slots = rebuilt;
    }

    /// 키가 있으면 `(기존 값, false)`, 없으면 `new_val`을 삽입하고 `(new_val, true)`를 반환한다.
    #[inline(never)]
    pub(crate) fn get_or_insert(&mut self, key: [i64; 3], new_val: u32) -> (u32, bool) {
        if self.vals.len().saturating_mul(2) >= self.slots.len() {
            self.grow();
        }
        let mask = self.slots.len() - 1;
        let mut slot = hash_int3(key) & mask;
        loop {
            let cur = self.slots[slot];
            if cur == u32::MAX {
                let id = self.vals.len() as u32;
                self.slots[slot] = id;
                self.keys.push(key[0]);
                self.keys.push(key[1]);
                self.keys.push(key[2]);
                self.vals.push(new_val);
                return (new_val, true);
            }
            let idx = cur as usize;
            let b = idx * 3;
            if self.keys[b] == key[0] && self.keys[b + 1] == key[1] && self.keys[b + 2] == key[2] {
                return (self.vals[idx], false);
            }
            slot = (slot + 1) & mask;
        }
    }

    /// 순차 ID(`0, 1, 2, ...`)를 부여하며 조회·삽입한다.
    #[inline]
    pub(crate) fn get_or_insert_seq(&mut self, key: [i64; 3]) -> (u32, bool) {
        let next_id = self.vals.len() as u32;
        self.get_or_insert(key, next_id)
    }

    #[inline(never)]
    pub(crate) fn get(&self, key: [i64; 3]) -> Option<u32> {
        let mask = self.slots.len() - 1;
        let mut slot = hash_int3(key) & mask;
        loop {
            let cur = self.slots[slot];
            if cur == u32::MAX {
                return None;
            }
            let idx = cur as usize;
            let b = idx * 3;
            if self.keys[b] == key[0] && self.keys[b + 1] == key[1] && self.keys[b + 2] == key[2] {
                return Some(self.vals[idx]);
            }
            slot = (slot + 1) & mask;
        }
    }

    #[inline]
    pub(crate) fn len(&self) -> usize {
        self.vals.len()
    }
}

/// 최대 8축 대칭 부호 조합 생성기 (`x_outer=true`: Z→Y→X 확장, `false`: X→Y→Z 확장).
#[inline(never)]
pub(crate) fn build_axis_mirror_signs(active_mask: u32, x_outer: bool) -> ([[f32; 3]; 8], usize) {
    let mut signs = [[1.0_f32; 3]; 8];
    let mut count = 1usize;
    let axes: [usize; 3] = if x_outer { [2, 1, 0] } else { [0, 1, 2] };
    for axis in axes {
        if (active_mask & (1 << axis)) != 0 {
            for i in 0..count {
                let mut flipped = signs[i];
                flipped[axis] = -flipped[axis];
                signs[count + i] = flipped;
            }
            count *= 2;
        }
    }
    (signs, count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamp_helpers_preserve_nan_neg_zero_and_bounds() {
        assert!(clamp_f32(f32::NAN, 0.0, 1.0).is_nan());
        assert_eq!(
            clamp_f32(-0.0_f32, 0.0, 1.0).to_bits(),
            (-0.0_f32).to_bits()
        );
        assert_eq!(clamp_f32(-2.0, 0.0, 1.0), 0.0);
        assert_eq!(clamp_f32(3.0, 0.0, 1.0), 1.0);
        assert_eq!(clamp_f32(0.5, 2.0, 1.0), 2.0);

        assert!(clamp_f64(f64::NAN, -1.0, 1.0).is_nan());
        assert_eq!(
            clamp_f64(-0.0_f64, 0.0, 1.0).to_bits(),
            (-0.0_f64).to_bits()
        );
        assert_eq!(clamp_f64(-5.0, -1.0, 1.0), -1.0);
        assert_eq!(clamp_f64(5.0, -1.0, 1.0), 1.0);

        assert_eq!(clamp_i32(-10, 1, 2046), 1);
        assert_eq!(clamp_i32(3000, 1, 2046), 2046);
        assert_eq!(clamp_i32(512, 1, 2046), 512);
        assert_eq!(clamp_isize(-3, 0, 7), 0);
        assert_eq!(clamp_isize(9, 0, 7), 7);
    }

    #[test]
    fn heapsort_and_int3_map_work_deterministically() {
        let mut empty: [u32; 0] = [];
        heapsort_u32_by(&mut empty, &|a, b| a.cmp(&b));
        let mut one = [42u32];
        heapsort_u32_by(&mut one, &|a, b| a.cmp(&b));
        assert_eq!(one, [42]);

        let mut vals = [9u32, 3, 7, 1, 3, 8, 2, 0, 5, 4, 6, 3];
        heapsort_u32_by(&mut vals, &|a, b| a.cmp(&b));
        assert_eq!(vals, [0, 1, 2, 3, 3, 3, 4, 5, 6, 7, 8, 9]);

        let mut u64s = [9u64, 2, 100, 2, 0, 7];
        heapsort_u64(&mut u64s);
        assert_eq!(u64s, [0, 2, 2, 7, 9, 100]);

        let mut map = Int3WeldMap::with_capacity(2);
        for i in 0..40i64 {
            assert_eq!(map.get_or_insert_seq([i, -i, i * 2]), (i as u32, true));
        }
        assert_eq!(map.len(), 40);
        assert_eq!(map.get([15, -15, 30]), Some(15));
        assert_eq!(map.get_or_insert_seq([15, -15, 30]), (15, false));
        assert_eq!(map.get([99, 99, 99]), None);
    }
}
