//! `#![no_std]` + 호스트 스레드-로컬 영속 스크래치 풀 (`workflow-kernels`).

#![allow(unsafe_code)]

use alloc::collections::TryReserveError;
use alloc::vec::Vec;
use core::mem;

/// 길이를 0으로 비운 뒤 최소 `required` 원소를 담을 용량을 fallible 예약한다.
/// `Vec::try_reserve(n)`은 현재 길이(0) 기준 추가분이므로 `required - capacity`가 아닌 `required` 전체를 전달한다.
pub fn reset_and_try_reserve<T>(buf: &mut Vec<T>, required: usize) -> Result<(), TryReserveError> {
    buf.clear();
    if buf.capacity() < required {
        buf.try_reserve(required)?;
    }
    Ok(())
}

pub const MAX_RETAINED_SCRATCH_BYTES: usize = 4 * 1024 * 1024;

#[derive(Default)]
pub struct WorkflowScratchPool {
    pub queue_u32: Vec<u32>,
    pub rect_sort: Vec<(f32, usize)>,
    pub stroke_f64: Vec<f64>,
    pub corner_flags: Vec<u8>,
}

impl WorkflowScratchPool {
    pub const fn new() -> Self {
        Self {
            queue_u32: Vec::new(),
            rect_sort: Vec::new(),
            stroke_f64: Vec::new(),
            corner_flags: Vec::new(),
        }
    }

    pub fn trim_oversized(&mut self) {
        if self.queue_u32.capacity().saturating_mul(4) > MAX_RETAINED_SCRATCH_BYTES {
            self.queue_u32 = Vec::new();
        }
        if self
            .rect_sort
            .capacity()
            .saturating_mul(mem::size_of::<(f32, usize)>())
            > MAX_RETAINED_SCRATCH_BYTES
        {
            self.rect_sort = Vec::new();
        }
        if self
            .stroke_f64
            .capacity()
            .saturating_mul(mem::size_of::<f64>())
            > MAX_RETAINED_SCRATCH_BYTES
        {
            self.stroke_f64 = Vec::new();
        }
        if self.corner_flags.capacity() > MAX_RETAINED_SCRATCH_BYTES {
            self.corner_flags = Vec::new();
        }
    }
}

#[cfg(target_family = "wasm")]
mod imp {
    use alloc::boxed::Box;
    use core::cell::UnsafeCell;
    use core::sync::atomic::{AtomicBool, Ordering};

    use super::WorkflowScratchPool;

    #[repr(transparent)]
    struct SyncPoolCell(UnsafeCell<WorkflowScratchPool>);

    // SAFETY: WASM 타깃(`+atomics` 미활성 단일 스레드) + AtomicBool CAS 임계구역으로 단독 점유한다.
    unsafe impl Sync for SyncPoolCell {}

    static LOCK: AtomicBool = AtomicBool::new(false);
    static POOL: SyncPoolCell = SyncPoolCell(UnsafeCell::new(WorkflowScratchPool::new()));

    pub fn with_workflow_scratch_result<R>(f: impl FnOnce(&mut WorkflowScratchPool) -> R) -> R {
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
            let mut fallback = Box::new(WorkflowScratchPool::new());
            f(&mut fallback)
        }
    }
}

#[cfg(not(target_family = "wasm"))]
mod imp {
    use core::cell::RefCell;

    use super::WorkflowScratchPool;

    std::thread_local! {
        static POOL: RefCell<WorkflowScratchPool> = const { RefCell::new(WorkflowScratchPool::new()) };
    }

    pub fn with_workflow_scratch_result<R>(f: impl FnOnce(&mut WorkflowScratchPool) -> R) -> R {
        POOL.with(|cell| {
            if let Ok(mut guard) = cell.try_borrow_mut() {
                let out = f(&mut guard);
                guard.trim_oversized();
                out
            } else {
                let mut fallback = WorkflowScratchPool::new();
                f(&mut fallback)
            }
        })
    }
}

pub use imp::with_workflow_scratch_result;

#[cfg(test)]
mod tests {
    use super::reset_and_try_reserve;

    #[test]
    fn reset_and_try_reserve_reserves_full_required_capacity_after_clear() {
        let mut buf: alloc::vec::Vec<f64> = alloc::vec::Vec::with_capacity(48);
        buf.extend((0..12).map(|i| i as f64));
        reset_and_try_reserve(&mut buf, 50).expect("reserve should succeed");
        assert!(buf.is_empty());
        assert!(
            buf.capacity() >= 50,
            "capacity {} must cover required 50",
            buf.capacity()
        );

        let stable_cap = buf.capacity();
        buf.resize(4, 1.0);
        reset_and_try_reserve(&mut buf, 50).expect("reuse should succeed");
        assert!(buf.is_empty());
        assert_eq!(buf.capacity(), stable_cap);
    }

    #[test]
    fn reset_and_try_reserve_returns_err_instead_of_trapping_on_impossible_size() {
        let mut buf: alloc::vec::Vec<f64> = alloc::vec::Vec::with_capacity(16);
        buf.push(1.0);
        assert!(reset_and_try_reserve(&mut buf, isize::MAX as usize).is_err());
        assert!(buf.is_empty());
    }
}
