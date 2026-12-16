//! 재사용 스크래치 버퍼 대여.
//!
//! 핫 커널이 호출마다 대용량 `Vec`를 새로 할당·해제하지 않도록 정착된 버퍼를 빌려 쓰고,
//! [`MAX_RETAINED_SCRATCH_BYTES`]를 넘긴 버퍼는 반환할 때 회수한다. 이 모듈은 전부 안전 Rust다.

use alloc::vec::Vec;
use core::mem;

use crate::exclusive_cell::ExclusiveCell;

/// 평상시 유지할 버퍼 하나의 최대 크기(4 MiB). 초대형 호출 뒤 메모리 점유를 되돌린다.
pub const MAX_RETAINED_SCRATCH_BYTES: usize = 4 * 1024 * 1024;

/// 최소 `len` 길이의 스크래치 슬라이스를 반환한다. `zero_fill`이면 기본값으로 채운다.
#[inline]
pub fn ensure_vec_len<T: Copy + Default>(v: &mut Vec<T>, len: usize, zero_fill: bool) -> &mut [T] {
    if v.len() < len {
        v.resize(len, T::default());
    }
    let slice = &mut v[..len];
    if zero_fill {
        slice.fill(T::default());
    }
    slice
}

/// `ptr_addr`에서 다음 16바이트 경계까지 건너뛸 `T` 원소 수를 계산한다.
///
/// `T`의 정렬은 16의 약수여야 한다.
#[inline]
#[must_use]
pub fn aligned_start_offset<T>(ptr_addr: usize) -> usize {
    let elem_bytes = mem::size_of::<T>();
    debug_assert!(elem_bytes > 0 && 16usize.is_multiple_of(mem::align_of::<T>()));
    let misalign = (16 - (ptr_addr & 15)) & 15;
    misalign / elem_bytes
}

/// 시작 주소가 16바이트 경계에 놓인 최소 `len` 길이의 스크래치 슬라이스를 반환한다.
pub fn ensure_aligned_slice<T: Copy + Default>(
    storage: &mut Vec<T>,
    len: usize,
    zero_fill: bool,
) -> &mut [T] {
    let pad = 16 / mem::size_of::<T>().max(1);
    let needed = len.saturating_add(pad);
    if storage.len() < needed {
        storage.resize(needed, T::default());
    }
    let off = aligned_start_offset::<T>(storage.as_ptr() as usize);
    let slice = &mut storage[off..off + len];
    if zero_fill {
        slice.fill(T::default());
    }
    slice
}

/// 버퍼 용량(바이트)을 반환한다.
#[inline]
#[must_use]
pub fn retained_vec_bytes<T>(v: &Vec<T>) -> usize {
    v.capacity().saturating_mul(mem::size_of::<T>())
}

/// 용량이 [`MAX_RETAINED_SCRATCH_BYTES`]를 넘긴 버퍼를 비워 메모리를 돌려준다.
#[inline]
pub fn shrink_if_oversized<T>(v: &mut Vec<T>) {
    if retained_vec_bytes(v) > MAX_RETAINED_SCRATCH_BYTES {
        *v = Vec::new();
    }
}

/// 커널별 스크래치 버퍼 묶음이 구현하는 계약.
pub trait ScratchPool: Sized {
    /// 버퍼를 하나도 쥐지 않은 풀을 만든다.
    fn empty() -> Self;
    /// 상한을 넘긴 버퍼만 회수한다.
    fn trim_oversized(&mut self);
    /// 풀이 쥐고 있는 총 용량(바이트). 누수 검증·진단용이다.
    fn retained_bytes(&self) -> usize;
}

impl<P: ScratchPool> ExclusiveCell<P> {
    /// 풀을 빌려 `f`를 실행하고, 끝나면 상한을 넘긴 버퍼를 회수한다.
    ///
    /// 풀이 이미 대여 중(커널 재진입)이면 임시 풀로 실행하므로 panic하지 않는다.
    #[inline]
    pub fn lease<R>(&self, f: impl FnOnce(&mut P) -> R) -> R {
        match self.try_lock() {
            Some(mut pool) => {
                let out = f(&mut pool);
                pool.trim_oversized();
                out
            }
            None => f(&mut P::empty()),
        }
    }

    /// 현재 풀이 쥐고 있는 총 용량(바이트). 대여 중이면 0을 반환한다.
    #[must_use]
    pub fn retained_bytes(&self) -> usize {
        self.try_lock().map_or(0, |pool| pool.retained_bytes())
    }

    /// 풀을 비운다(테스트 격리용). 대여 중이면 아무것도 하지 않는다.
    pub fn reset(&self) {
        if let Some(mut pool) = self.try_lock() {
            *pool = P::empty();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct TestPool {
        bytes: Vec<u8>,
        words: Vec<u32>,
    }

    impl ScratchPool for TestPool {
        fn empty() -> Self {
            Self::default()
        }

        fn trim_oversized(&mut self) {
            shrink_if_oversized(&mut self.bytes);
            shrink_if_oversized(&mut self.words);
        }

        fn retained_bytes(&self) -> usize {
            retained_vec_bytes(&self.bytes) + retained_vec_bytes(&self.words)
        }
    }

    #[test]
    fn ensure_vec_len_grows_reuses_and_zero_fills() {
        let mut v: Vec<u32> = Vec::new();
        ensure_vec_len(&mut v, 8, false).fill(9);
        assert_eq!(v.len(), 8);
        // 더 짧은 요청은 기존 버퍼를 재사용하고 요청 범위만 0으로 채운다.
        let slice = ensure_vec_len(&mut v, 4, true);
        assert_eq!(slice, &[0, 0, 0, 0]);
        assert_eq!(&v[4..], &[9, 9, 9, 9]);
    }

    #[test]
    fn ensure_aligned_slice_starts_on_16_byte_boundary_for_every_element_width() {
        for len in [0usize, 1, 3, 17, 255] {
            let mut bytes: Vec<u8> = Vec::new();
            let slice = ensure_aligned_slice(&mut bytes, len, true);
            assert_eq!(slice.len(), len);
            assert_eq!(slice.as_ptr() as usize % 16, 0);

            let mut floats: Vec<f32> = Vec::new();
            let slice = ensure_aligned_slice(&mut floats, len, true);
            assert_eq!(slice.len(), len);
            assert_eq!(slice.as_ptr() as usize % 16, 0);

            let mut doubles: Vec<f64> = Vec::new();
            let slice = ensure_aligned_slice(&mut doubles, len, false);
            assert_eq!(slice.len(), len);
            assert_eq!(slice.as_ptr() as usize % 16, 0);
        }
    }

    #[test]
    fn lease_reuses_normal_buffers_and_trims_oversized_ones() {
        let cell = ExclusiveCell::new(TestPool::empty());
        cell.lease(|pool| {
            ensure_vec_len(&mut pool.words, 1024, true);
        });
        assert!(cell.retained_bytes() >= 4096);

        cell.lease(|pool| {
            ensure_vec_len(&mut pool.bytes, MAX_RETAINED_SCRATCH_BYTES + 4096, false)[0] = 7;
        });
        // 상한을 넘긴 `bytes`만 회수되고 `words`는 남는다.
        let retained = cell.retained_bytes();
        assert!((4096..=MAX_RETAINED_SCRATCH_BYTES).contains(&retained));

        cell.reset();
        assert_eq!(cell.retained_bytes(), 0);
    }

    #[test]
    fn reentrant_lease_falls_back_to_temporary_pool() {
        let cell = ExclusiveCell::new(TestPool::empty());
        let inner_len = cell.lease(|outer| {
            ensure_vec_len(&mut outer.bytes, 64, false);
            // 바깥 대여가 살아 있는 동안의 재진입은 빈 임시 풀을 받는다.
            assert_eq!(cell.retained_bytes(), 0);
            cell.lease(|inner| {
                assert_eq!(inner.retained_bytes(), 0);
                ensure_vec_len(&mut inner.bytes, 16, true).len()
            })
        });
        assert_eq!(inner_len, 16);
        assert!(cell.retained_bytes() >= 64);
    }
}
