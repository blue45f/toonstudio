//! WASM 바이너리 팽창(`core::fmt` 클램프 패닉 메시지 · `driftsort` 코드)을 제거하는
//! 순수 안전 패닉 없는 스칼라 클램프 및 제자리 힙 정렬 유틸리티.

#![forbid(unsafe_code)]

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

#[inline(never)]
fn sift_down<T, F: FnMut(&T, &T) -> Ordering>(
    slice: &mut [T],
    mut root: usize,
    end: usize,
    cmp: &mut F,
) {
    loop {
        let Some(mut child) = root.checked_mul(2).and_then(|v| v.checked_add(1)) else {
            return;
        };
        if child >= end {
            return;
        }
        if child + 1 < end && cmp(&slice[child + 1], &slice[child]).is_gt() {
            child += 1;
        }
        if !cmp(&slice[child], &slice[root]).is_gt() {
            return;
        }
        slice.swap(root, child);
        root = child;
    }
}

/// 패닉·동적 할당 없는 `O(n log n)` 제자리 힙 정렬.
pub(crate) fn heapsort_by<T, F: FnMut(&T, &T) -> Ordering>(slice: &mut [T], mut cmp: F) {
    let n = slice.len();
    if n < 2 {
        return;
    }
    let mut start = n / 2;
    while start > 0 {
        start -= 1;
        sift_down(slice, start, n, &mut cmp);
    }
    let mut end = n;
    while end > 1 {
        end -= 1;
        slice.swap(0, end);
        sift_down(slice, 0, end, &mut cmp);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamp_helpers_preserve_nan_neg_zero_and_bounds() {
        assert!(clamp_f32(f32::NAN, 0.0, 1.0).is_nan());
        assert_eq!(clamp_f32(-0.0_f32, 0.0, 1.0).to_bits(), (-0.0_f32).to_bits());
        assert_eq!(clamp_f32(-2.0, 0.0, 1.0), 0.0);
        assert_eq!(clamp_f32(3.0, 0.0, 1.0), 1.0);
        assert_eq!(clamp_f32(0.5, 2.0, 1.0), 2.0);

        assert!(clamp_f64(f64::NAN, -1.0, 1.0).is_nan());
        assert_eq!(clamp_f64(-0.0_f64, 0.0, 1.0).to_bits(), (-0.0_f64).to_bits());
        assert_eq!(clamp_f64(-5.0, -1.0, 1.0), -1.0);
        assert_eq!(clamp_f64(5.0, -1.0, 1.0), 1.0);

        assert_eq!(clamp_i32(-10, 1, 2046), 1);
        assert_eq!(clamp_i32(3000, 1, 2046), 2046);
        assert_eq!(clamp_i32(512, 1, 2046), 512);
        assert_eq!(clamp_isize(-3, 0, 7), 0);
        assert_eq!(clamp_isize(9, 0, 7), 7);
    }

    #[test]
    fn heapsort_by_sorts_deterministically() {
        let mut empty: [u32; 0] = [];
        heapsort_by(&mut empty, u32::cmp);
        let mut one = [42u32];
        heapsort_by(&mut one, u32::cmp);
        assert_eq!(one, [42]);

        let mut vals = [9u32, 3, 7, 1, 3, 8, 2, 0, 5, 4, 6, 3];
        heapsort_by(&mut vals, u32::cmp);
        assert_eq!(vals, [0, 1, 2, 3, 3, 3, 4, 5, 6, 7, 8, 9]);
    }
}
