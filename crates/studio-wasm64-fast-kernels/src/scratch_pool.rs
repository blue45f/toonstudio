//! `#![no_std]` + 호스트 스레드-로컬 공용 영속 스크래치 풀 (`fast-kernels` 0-힙 할당 재사용).
//!
//! 핫 래스터·EDT·플러드·공간 해시 커널이 매 호출마다 `Vec`를 새로 힙 할당·해제하지 않고
//! 정착된 스크래치 슬랩을 재사용하며, `MAX_RETAINED_SCRATCH_BYTES` 초과 버퍼는 반환 시 회수한다.

#![allow(unsafe_code)]

use alloc::vec::Vec;
use core::mem;

pub const MAX_RETAINED_SCRATCH_BYTES: usize = 4 * 1024 * 1024;

#[derive(Default)]
pub struct FastScratchPool {
    pub u8_a: Vec<u8>,
    pub u8_b: Vec<u8>,
    pub u32_a: Vec<u32>,
    pub u32_b: Vec<u32>,
    pub u32_c: Vec<u32>,
    pub usize_a: Vec<usize>,
    pub i32_a: Vec<i32>,
    pub i64_a: Vec<i64>,
    pub u64_a: Vec<u64>,
    pub u64_b: Vec<u64>,
    pub f32_a: Vec<f32>,
    pub f32_b: Vec<f32>,
}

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

fn shrink_if_oversized<T>(v: &mut Vec<T>) {
    if v.capacity().saturating_mul(mem::size_of::<T>()) > MAX_RETAINED_SCRATCH_BYTES {
        *v = Vec::new();
    }
}

impl FastScratchPool {
    pub const fn new() -> Self {
        Self {
            u8_a: Vec::new(),
            u8_b: Vec::new(),
            u32_a: Vec::new(),
            u32_b: Vec::new(),
            u32_c: Vec::new(),
            usize_a: Vec::new(),
            i32_a: Vec::new(),
            i64_a: Vec::new(),
            u64_a: Vec::new(),
            u64_b: Vec::new(),
            f32_a: Vec::new(),
            f32_b: Vec::new(),
        }
    }

    pub fn trim_oversized(&mut self) {
        shrink_if_oversized(&mut self.u8_a);
        shrink_if_oversized(&mut self.u8_b);
        shrink_if_oversized(&mut self.u32_a);
        shrink_if_oversized(&mut self.u32_b);
        shrink_if_oversized(&mut self.u32_c);
        shrink_if_oversized(&mut self.usize_a);
        shrink_if_oversized(&mut self.i32_a);
        shrink_if_oversized(&mut self.i64_a);
        shrink_if_oversized(&mut self.u64_a);
        shrink_if_oversized(&mut self.u64_b);
        shrink_if_oversized(&mut self.f32_a);
        shrink_if_oversized(&mut self.f32_b);
    }

    pub fn retained_bytes(&self) -> usize {
        self.u8_a.capacity()
            + self.u8_b.capacity()
            + (self.u32_a.capacity() + self.u32_b.capacity() + self.u32_c.capacity()) * 4
            + self.usize_a.capacity() * mem::size_of::<usize>()
            + self.i32_a.capacity() * 4
            + (self.i64_a.capacity() + self.u64_a.capacity() + self.u64_b.capacity()) * 8
            + (self.f32_a.capacity() + self.f32_b.capacity()) * 4
    }
}

#[cfg(target_family = "wasm")]
mod imp {
    use alloc::boxed::Box;
    use core::cell::UnsafeCell;
    use core::sync::atomic::{AtomicBool, Ordering};

    use super::FastScratchPool;

    #[repr(transparent)]
    struct SyncPoolCell(UnsafeCell<FastScratchPool>);

    // SAFETY: WASM 타깃(`+atomics` 미활성 단일 스레드) + AtomicBool CAS 임계구역으로 단독 점유한다.
    unsafe impl Sync for SyncPoolCell {}

    static LOCK: AtomicBool = AtomicBool::new(false);
    static POOL: SyncPoolCell = SyncPoolCell(UnsafeCell::new(FastScratchPool::new()));

    pub fn with_fast_scratch_result<R>(f: impl FnOnce(&mut FastScratchPool) -> R) -> R {
        if LOCK
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .is_ok()
        {
            struct Guard;
            impl Drop for Guard {
                fn drop(&mut self) {
                    // SAFETY: Guard 보유 중 유일한 가변 참조를 가진다.
                    unsafe { (*POOL.0.get()).trim_oversized() };
                    LOCK.store(false, Ordering::Release);
                }
            }
            let _guard = Guard;
            // SAFETY: CAS 성공 후 Drop 전까지 단독 접근한다.
            let pool = unsafe { &mut *POOL.0.get() };
            f(pool)
        } else {
            let mut fallback = Box::new(FastScratchPool::new());
            f(&mut fallback)
        }
    }

    #[allow(dead_code)]
    pub fn current_fast_scratch_retained_bytes() -> usize {
        if LOCK
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .is_ok()
        {
            // SAFETY: CAS 성공 직후 읽기 전용 조회 후 즉시 해제한다.
            let bytes = unsafe { (*POOL.0.get()).retained_bytes() };
            LOCK.store(false, Ordering::Release);
            bytes
        } else {
            0
        }
    }
}

#[cfg(not(target_family = "wasm"))]
mod imp {
    use core::cell::RefCell;

    use super::FastScratchPool;

    std::thread_local! {
        static POOL: RefCell<FastScratchPool> = const { RefCell::new(FastScratchPool::new()) };
    }

    pub fn with_fast_scratch_result<R>(f: impl FnOnce(&mut FastScratchPool) -> R) -> R {
        POOL.with(|cell| {
            if let Ok(mut guard) = cell.try_borrow_mut() {
                let out = f(&mut guard);
                guard.trim_oversized();
                out
            } else {
                let mut fallback = FastScratchPool::new();
                f(&mut fallback)
            }
        })
    }

    #[allow(dead_code)]
    pub fn current_fast_scratch_retained_bytes() -> usize {
        POOL.with(|cell| cell.try_borrow().map_or(0, |g| g.retained_bytes()))
    }
}

pub use imp::with_fast_scratch_result;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fast_scratch_pool_reuses_normal_and_trims_oversized_buffers() {
        with_fast_scratch_result(|pool| {
            let s = ensure_vec_len(&mut pool.u32_a, 1024, true);
            assert_eq!(s.len(), 1024);
        });
        assert!(imp::current_fast_scratch_retained_bytes() >= 4096);

        with_fast_scratch_result(|pool| {
            let huge = ensure_vec_len(&mut pool.u8_a, MAX_RETAINED_SCRATCH_BYTES + 4096, false);
            huge[0] = 7;
        });
        assert!(imp::current_fast_scratch_retained_bytes() <= MAX_RETAINED_SCRATCH_BYTES);
    }
}
