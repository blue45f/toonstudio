//! `#![no_std]` + 호스트 스레드-로컬 영속 스크래치 풀 (`workflow-kernels`).

#![allow(unsafe_code)]

use alloc::vec::Vec;
use core::mem;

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
