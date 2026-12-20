//! 영속 프레임 슬랩 아레나 상태 및 잠금 관리 (`workflow-kernels`).

#![allow(unsafe_code)]

use alloc::alloc::{alloc as raw_alloc, dealloc as raw_dealloc, Layout};
use alloc::vec::Vec;
use core::cell::UnsafeCell;
use core::ptr;
use core::sync::atomic::{AtomicBool, Ordering};

use crate::WASM_ALLOC_MIN_ALIGN;

const SLAB_INITIAL_BYTES: usize = 256 * 1024;
const SLAB_MAX_BYTES: usize = 16 * 1024 * 1024;

struct FrameSlabState {
    primary_ptr: usize,
    primary_cap: usize,
    cursor: usize,
    overflow_chunks: Vec<(usize, Layout)>,
    overflow_bytes: usize,
    high_water_bytes: usize,
    reset_count: u32,
}

impl FrameSlabState {
    const fn new() -> Self {
        Self {
            primary_ptr: 0,
            primary_cap: 0,
            cursor: 0,
            overflow_chunks: Vec::new(),
            overflow_bytes: 0,
            high_water_bytes: SLAB_INITIAL_BYTES,
            reset_count: 0,
        }
    }

    #[inline]
    fn used_bytes(&self) -> usize {
        self.cursor.saturating_add(self.overflow_bytes)
    }

    unsafe fn alloc(&mut self, byte_len: usize, align: usize) -> *mut u8 {
        if byte_len == 0 || byte_len > SLAB_MAX_BYTES {
            return ptr::null_mut();
        }
        let eff_align = if align.is_power_of_two() {
            align.clamp(WASM_ALLOC_MIN_ALIGN, 4096)
        } else {
            WASM_ALLOC_MIN_ALIGN
        };
        let mask = eff_align - 1;
        let grow_target = self
            .high_water_bytes
            .max(byte_len)
            .clamp(SLAB_INITIAL_BYTES, SLAB_MAX_BYTES);

        if self.primary_ptr == 0
            || (self.cursor == 0
                && self.overflow_chunks.is_empty()
                && grow_target > self.primary_cap)
        {
            if self.primary_ptr != 0 {
                if let Ok(old_layout) =
                    Layout::from_size_align(self.primary_cap, WASM_ALLOC_MIN_ALIGN)
                {
                    // SAFETY: `cursor == 0`이고 `overflow_chunks`가 비어 있어 활성 슬랩 포인터가 없다.
                    unsafe { raw_dealloc(self.primary_ptr as *mut u8, old_layout) };
                }
                self.primary_ptr = 0;
                self.primary_cap = 0;
            }
            let Ok(layout) = Layout::from_size_align(grow_target, WASM_ALLOC_MIN_ALIGN) else {
                return ptr::null_mut();
            };
            // SAFETY: 유효한 비-영 레이아웃이다.
            let base = unsafe { raw_alloc(layout) };
            if base.is_null() {
                return ptr::null_mut();
            }
            self.primary_ptr = base as usize;
            self.primary_cap = grow_target;
            self.high_water_bytes = self.high_water_bytes.max(grow_target);
        }

        if let Some(cur_addr) = self.primary_ptr.checked_add(self.cursor) {
            if let Some(aligned_addr) = cur_addr.checked_add(mask).map(|v| v & !mask) {
                let aligned = aligned_addr - self.primary_ptr;
                if let Some(end) = aligned.checked_add(byte_len) {
                    if end <= self.primary_cap {
                        self.cursor = end;
                        self.high_water_bytes = self.high_water_bytes.max(end);
                        return aligned_addr as *mut u8;
                    }
                }
            }
        }

        let Ok(chunk_layout) = Layout::from_size_align(byte_len, eff_align) else {
            return ptr::null_mut();
        };
        // SAFETY: 활성 프레임 중 주 슬랩을 재할당하지 않고 독립 오버플로 청크로 분리한다.
        let chunk_ptr = unsafe { raw_alloc(chunk_layout) };
        if chunk_ptr.is_null() {
            return ptr::null_mut();
        }
        self.overflow_chunks
            .push((chunk_ptr as usize, chunk_layout));
        self.overflow_bytes = self.overflow_bytes.saturating_add(byte_len);
        self.high_water_bytes = self.high_water_bytes.max(
            self.cursor
                .saturating_add(self.overflow_bytes)
                .min(SLAB_MAX_BYTES),
        );
        chunk_ptr
    }

    unsafe fn reset(&mut self) -> u32 {
        let peak = self.used_bytes();
        if peak > self.high_water_bytes {
            self.high_water_bytes = peak.min(SLAB_MAX_BYTES);
        }
        self.cursor = 0;
        self.overflow_bytes = 0;
        while let Some((addr, layout)) = self.overflow_chunks.pop() {
            // SAFETY: `overflow_chunks` 각 원소는 `raw_alloc(layout)`으로 생성되었다.
            unsafe { raw_dealloc(addr as *mut u8, layout) };
        }
        self.reset_count = self.reset_count.wrapping_add(1);
        self.reset_count
    }
}

#[repr(transparent)]
struct SyncSlabCell(UnsafeCell<FrameSlabState>);
// SAFETY: WASM 단일 스레드 + AtomicBool CAS 스핀락으로 단독 접근한다.
unsafe impl Sync for SyncSlabCell {}

static SLAB_LOCK: AtomicBool = AtomicBool::new(false);
static SLAB_STATE: SyncSlabCell = SyncSlabCell(UnsafeCell::new(FrameSlabState::new()));

#[inline]
fn lock_slab() {
    while SLAB_LOCK
        .compare_exchange_weak(false, true, Ordering::Acquire, Ordering::Relaxed)
        .is_err()
    {}
}

#[inline]
fn unlock_slab() {
    SLAB_LOCK.store(false, Ordering::Release);
}

pub(crate) unsafe fn slab_alloc_locked(byte_len: u32, align: u32) -> *mut u8 {
    lock_slab();
    // SAFETY: `SLAB_LOCK` 점유 중 단독 접근한다.
    let ptr = unsafe { (*SLAB_STATE.0.get()).alloc(byte_len as usize, align as usize) };
    unlock_slab();
    ptr
}

pub(crate) fn slab_reset_locked() -> u32 {
    lock_slab();
    // SAFETY: `SLAB_LOCK` 점유 중 단독 접근한다.
    let count = unsafe { (*SLAB_STATE.0.get()).reset() };
    unlock_slab();
    count
}

pub(crate) fn slab_used_bytes_locked() -> u32 {
    lock_slab();
    // SAFETY: `SLAB_LOCK` 점유 중 단독 접근한다.
    let used = unsafe { (*SLAB_STATE.0.get()).used_bytes() };
    unlock_slab();
    u32::try_from(used).unwrap_or(u32::MAX)
}
