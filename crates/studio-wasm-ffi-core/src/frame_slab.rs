//! 프레임 단위 범프 슬랩 아레나.
//!
//! 한 프레임 동안 필요한 임시 버퍼를 주 슬랩에서 O(1)로 잘라 주고, `reset` 한 번으로 전부 되돌린다.
//!
//! - 주 슬랩이 모자라면 독립 오버플로 청크로 떼어 주므로, 같은 프레임에서 이미 내준 포인터는
//!   옮겨지지 않는다.
//! - 프레임 최대 사용량(high-water)을 기억해 두었다가, 아레나가 비어 있는 다음 첫 할당 때 주 슬랩을
//!   그 크기로 다시 잡는다. 이후 프레임은 오버플로 청크 할당·해제 없이 주 슬랩만으로 처리된다.
//! - 반환한 포인터는 다음 `reset` 전까지만 유효하다.

#![allow(unsafe_code)]

use alloc::alloc::{alloc, dealloc, Layout};
use alloc::vec::Vec;
use core::ptr;

/// 슬랩 할당의 최소 정렬.
pub const FRAME_SLAB_MIN_ALIGN: usize = 16;
/// 슬랩 할당의 최대 정렬(한 페이지).
pub const FRAME_SLAB_MAX_ALIGN: usize = 4096;

/// 프레임 범프 슬랩 아레나 상태.
pub struct FrameSlabArena {
    initial_bytes: usize,
    max_bytes: usize,
    primary_ptr: usize,
    primary_cap: usize,
    cursor: usize,
    overflow_chunks: Vec<(usize, Layout)>,
    overflow_bytes: usize,
    high_water_bytes: usize,
    reset_count: u32,
}

impl FrameSlabArena {
    /// `initial_bytes` 크기로 시작해 `max_bytes`까지 자라는 빈 아레나를 만든다.
    ///
    /// 실제 메모리는 첫 `alloc`에서 잡는다. 단일 요청도 `max_bytes`를 넘을 수 없다.
    #[must_use]
    pub const fn new(initial_bytes: usize, max_bytes: usize) -> Self {
        Self {
            initial_bytes,
            max_bytes,
            primary_ptr: 0,
            primary_cap: 0,
            cursor: 0,
            overflow_chunks: Vec::new(),
            overflow_bytes: 0,
            high_water_bytes: initial_bytes,
            reset_count: 0,
        }
    }

    /// 현재 프레임에서 사용한 바이트 수(주 슬랩 커서 + 오버플로 청크).
    #[inline]
    #[must_use]
    pub fn used_bytes(&self) -> usize {
        self.cursor.saturating_add(self.overflow_bytes)
    }

    /// 현재 주 슬랩 용량(바이트). 아직 잡지 않았으면 0이다.
    #[inline]
    #[must_use]
    pub fn primary_capacity(&self) -> usize {
        self.primary_cap
    }

    /// 누적 `reset` 횟수.
    #[inline]
    #[must_use]
    pub fn reset_count(&self) -> u32 {
        self.reset_count
    }

    /// `align` 정렬된 `byte_len` 바이트를 내준다. 요청이 0이거나 상한을 넘거나 메모리가 부족하면 null.
    ///
    /// `align`이 2의 거듭제곱이 아니면 최소 정렬을 쓰고, 범위를 벗어나면
    /// [`FRAME_SLAB_MIN_ALIGN`]`..=`[`FRAME_SLAB_MAX_ALIGN`]으로 맞춘다.
    pub fn alloc(&mut self, byte_len: usize, align: usize) -> *mut u8 {
        if byte_len == 0 || byte_len > self.max_bytes {
            return ptr::null_mut();
        }
        let eff_align = if align.is_power_of_two() {
            align.clamp(FRAME_SLAB_MIN_ALIGN, FRAME_SLAB_MAX_ALIGN)
        } else {
            FRAME_SLAB_MIN_ALIGN
        };
        if !self.ensure_primary(byte_len) {
            return ptr::null_mut();
        }
        if let Some(addr) = self.bump_primary(byte_len, eff_align) {
            return addr as *mut u8;
        }
        self.alloc_overflow_chunk(byte_len, eff_align)
    }

    /// 주 슬랩이 없거나, 아레나가 비어 있고 목표 용량이 더 크면 주 슬랩을 (다시) 잡는다.
    fn ensure_primary(&mut self, byte_len: usize) -> bool {
        let lower = self.initial_bytes.min(self.max_bytes);
        let grow_target = self
            .high_water_bytes
            .max(byte_len)
            .clamp(lower, self.max_bytes);
        let arena_idle = self.cursor == 0 && self.overflow_chunks.is_empty();
        if self.primary_ptr != 0 && !(arena_idle && grow_target > self.primary_cap) {
            return true;
        }
        self.release_primary();
        let Ok(layout) = Layout::from_size_align(grow_target, FRAME_SLAB_MIN_ALIGN) else {
            return false;
        };
        if layout.size() == 0 {
            return false;
        }
        // SAFETY: 크기가 0이 아닌 유효한 레이아웃이다.
        let base = unsafe { alloc(layout) };
        if base.is_null() {
            return false;
        }
        self.primary_ptr = base as usize;
        self.primary_cap = grow_target;
        self.high_water_bytes = self.high_water_bytes.max(grow_target);
        true
    }

    /// 주 슬랩 커서를 정렬해 `byte_len`만큼 전진시키고 시작 주소를 반환한다.
    fn bump_primary(&mut self, byte_len: usize, eff_align: usize) -> Option<usize> {
        let mask = eff_align - 1;
        let cur_addr = self.primary_ptr.checked_add(self.cursor)?;
        let aligned_addr = cur_addr.checked_add(mask)? & !mask;
        let aligned = aligned_addr - self.primary_ptr;
        let end = aligned.checked_add(byte_len)?;
        if end > self.primary_cap {
            return None;
        }
        self.cursor = end;
        self.high_water_bytes = self.high_water_bytes.max(end);
        Some(aligned_addr)
    }

    /// 주 슬랩에 들어가지 않는 요청을 독립 청크로 할당한다.
    fn alloc_overflow_chunk(&mut self, byte_len: usize, eff_align: usize) -> *mut u8 {
        let Ok(layout) = Layout::from_size_align(byte_len, eff_align) else {
            return ptr::null_mut();
        };
        // SAFETY: `byte_len > 0`인 유효한 레이아웃이다. 활성 프레임 중에는 주 슬랩을 옮기지 않고
        // 별도 청크를 쓰므로 이미 내준 포인터가 무효화되지 않는다.
        let chunk = unsafe { alloc(layout) };
        if chunk.is_null() {
            return ptr::null_mut();
        }
        self.overflow_chunks.push((chunk as usize, layout));
        self.overflow_bytes = self.overflow_bytes.saturating_add(byte_len);
        self.high_water_bytes = self
            .high_water_bytes
            .max(self.used_bytes().min(self.max_bytes));
        chunk
    }

    /// 커서와 오버플로 청크를 정리하고 누적 리셋 횟수를 반환한다.
    ///
    /// 이 호출 뒤에는 이전에 내준 모든 포인터가 무효다.
    pub fn reset(&mut self) -> u32 {
        let peak = self.used_bytes();
        if peak > self.high_water_bytes {
            self.high_water_bytes = peak.min(self.max_bytes);
        }
        self.cursor = 0;
        self.overflow_bytes = 0;
        self.release_overflow_chunks();
        self.reset_count = self.reset_count.wrapping_add(1);
        self.reset_count
    }

    fn release_overflow_chunks(&mut self) {
        while let Some((addr, layout)) = self.overflow_chunks.pop() {
            // SAFETY: `overflow_chunks`의 각 원소는 `alloc(layout)`으로 만들었고 여기서 한 번만 해제한다.
            unsafe { dealloc(addr as *mut u8, layout) };
        }
    }

    fn release_primary(&mut self) {
        if self.primary_ptr == 0 {
            return;
        }
        if let Ok(layout) = Layout::from_size_align(self.primary_cap, FRAME_SLAB_MIN_ALIGN) {
            // SAFETY: 주 슬랩은 같은 `(primary_cap, FRAME_SLAB_MIN_ALIGN)` 레이아웃으로 할당했다.
            unsafe { dealloc(self.primary_ptr as *mut u8, layout) };
        }
        self.primary_ptr = 0;
        self.primary_cap = 0;
        self.cursor = 0;
    }
}

impl Drop for FrameSlabArena {
    fn drop(&mut self) {
        self.release_overflow_chunks();
        self.release_primary();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const INITIAL: usize = 4096;
    const MAX: usize = 64 * 1024;

    #[test]
    fn bump_allocations_are_aligned_disjoint_and_reset_in_o1() {
        let mut arena = FrameSlabArena::new(INITIAL, MAX);
        assert_eq!((arena.used_bytes(), arena.primary_capacity()), (0, 0));

        let a = arena.alloc(256, 16) as usize;
        let b = arena.alloc(128, 64) as usize;
        let c = arena.alloc(10, 3) as usize; // 2의 거듭제곱이 아닌 정렬은 최소 정렬로 처리한다.
        assert!(a != 0 && b != 0 && c != 0);
        assert_eq!(a % 16, 0);
        assert_eq!(b % 64, 0);
        assert_eq!(c % FRAME_SLAB_MIN_ALIGN, 0);
        assert!(b >= a + 256 && c >= b + 128);
        assert!(arena.used_bytes() >= 256 + 128 + 10);
        assert_eq!(arena.primary_capacity(), INITIAL);

        assert_eq!(arena.reset(), 1);
        assert_eq!(arena.used_bytes(), 0);
        // 리셋 뒤 첫 할당은 주 슬랩 시작 주소를 다시 쓴다.
        assert_eq!(arena.alloc(64, 16) as usize, a);
        assert_eq!(arena.reset(), 2);
        assert_eq!(arena.reset_count(), 2);
    }

    #[test]
    fn rejects_zero_and_over_limit_requests() {
        let mut arena = FrameSlabArena::new(INITIAL, MAX);
        assert!(arena.alloc(0, 16).is_null());
        assert!(arena.alloc(MAX + 1, 16).is_null());
        assert_eq!(arena.used_bytes(), 0);
    }

    #[test]
    fn overflow_keeps_earlier_pointers_stable_then_high_water_resizes_primary() {
        let mut arena = FrameSlabArena::new(INITIAL, MAX);
        let first = core::ptr::NonNull::new(arena.alloc(1024, 16))
            .expect("초기 슬랩 1024바이트 할당에 성공해야 한다");
        // SAFETY: 방금 받은 1024바이트 슬랩 영역이다.
        unsafe { core::slice::from_raw_parts_mut(first.as_ptr(), 1024) }.fill(0x5A);

        // 주 슬랩(4 KiB)에 들어가지 않는 요청은 오버플로 청크로 간다.
        let big = arena.alloc(8192, 16);
        assert!(!big.is_null());
        assert_eq!(arena.primary_capacity(), INITIAL);
        assert_eq!(arena.used_bytes(), 1024 + 8192);
        // SAFETY: 오버플로 할당이 주 슬랩을 옮기지 않았으므로 `first`는 여전히 유효하다.
        let still_valid = unsafe { core::slice::from_raw_parts(first.as_ptr(), 1024) };
        assert!(still_valid.iter().all(|&b| b == 0x5A));

        arena.reset();
        // 다음 프레임 첫 할당에서 주 슬랩이 직전 최대 사용량 이상으로 커진다.
        let again = arena.alloc(1024, 16) as usize;
        assert!(arena.primary_capacity() >= 1024 + 8192);
        let big_again = arena.alloc(8192, 16) as usize;
        let primary_end = again + arena.primary_capacity();
        assert!(
            big_again >= again + 1024 && big_again + 8192 <= primary_end,
            "두 번째 프레임의 큰 요청은 주 슬랩 안에서 처리되어야 한다"
        );
        assert_eq!(arena.used_bytes(), 1024 + 8192);
    }

    #[test]
    fn high_water_never_exceeds_the_configured_maximum() {
        let mut arena = FrameSlabArena::new(INITIAL, MAX);
        for _ in 0..3 {
            assert!(!arena.alloc(MAX, 16).is_null());
            assert!(!arena.alloc(MAX, 16).is_null());
            arena.reset();
            assert!(arena.primary_capacity() <= MAX);
        }
        assert!(!arena.alloc(16, 16).is_null());
        assert_eq!(arena.primary_capacity(), MAX);
    }

    #[test]
    fn initial_size_larger_than_maximum_is_clamped() {
        let mut arena = FrameSlabArena::new(MAX * 4, MAX);
        assert!(!arena.alloc(64, 16).is_null());
        assert_eq!(arena.primary_capacity(), MAX);
    }
}
