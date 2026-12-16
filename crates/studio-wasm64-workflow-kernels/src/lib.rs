//! ToonStudio 순수 `#![no_std] + alloc` 워크플로우 가속 커널 (`wasm64` memory64 + `wasm32`).
//!
//! - 외부 크레이트 의존성 0개 (`[dependencies]` 비어 있음).
//! - 핵심 알고리즘 모듈(`auto_color_regions`, `panel_projection`, `geometry_and_crc`)은 `#![forbid(unsafe_code)]`로 유지하고,
//!   C-ABI 선형 메모리 포인터 경계만 `wasm_ffi` 모듈의 최소 `unsafe` 블록에 격리한다.

#![cfg_attr(target_family = "wasm", no_std)]
#![cfg_attr(target_arch = "wasm64", feature(simd_wasm64))]
#![deny(unsafe_code)]

extern crate alloc;

#[cfg(target_family = "wasm")]
mod allocator;

#[cfg(any(target_family = "wasm", test))]
mod free_list_validation;

pub mod auto_color_regions;
pub mod geometry_and_crc;
pub mod panel_projection;
mod scratch_pool;
mod simd_ops;

pub use auto_color_regions::{
    is_boundary_ink_pixel, label_auto_color_regions, WorkflowKernelError, BOUNDARY_LABEL,
    COMPONENT_SUMMARY_STRIDE,
};
pub use geometry_and_crc::{aabb_overlap_sweep, crc32_ieee_slice, eval_catmull_rom_batch};
pub use panel_projection::{panel_ink_projection, PANEL_TRANSPARENT_ALPHA};

/// FFI ABI 버전 번호.
pub const WORKFLOW_KERNELS_ABI_VERSION: u32 = 1;

/// 최소 선형 메모리 할당 정렬(16바이트).
const WASM_ALLOC_MIN_ALIGN: usize = 16;

/// FFI 오류 코드 규약 (음수는 오류, 0 이상은 정상 결과 수).
pub const FFI_ERR_NULL_OR_ALIAS: i32 = -1;
pub const FFI_ERR_INVALID_DIMENSIONS: i32 = -2;
pub const FFI_ERR_INVALID_PARAMETER: i32 = -3;
pub const FFI_ERR_BUFFER_LENGTH: i32 = -4;
pub const FFI_ERR_OUT_OF_BOUNDS: i32 = -5;
pub const FFI_ERR_COMPONENT_BUDGET_EXCEEDED: i32 = -6;
pub const FFI_ERR_ALLOC_FAILED: i32 = -7;

pub(crate) fn map_kernel_error(err: WorkflowKernelError) -> i32 {
    match err {
        WorkflowKernelError::InvalidDimensions => FFI_ERR_INVALID_DIMENSIONS,
        WorkflowKernelError::InvalidParameter => FFI_ERR_INVALID_PARAMETER,
        WorkflowKernelError::BufferLengthMismatch => FFI_ERR_BUFFER_LENGTH,
        WorkflowKernelError::ComponentBudgetExceeded => FFI_ERR_COMPONENT_BUDGET_EXCEEDED,
        WorkflowKernelError::AllocationFailed => FFI_ERR_ALLOC_FAILED,
    }
}

#[inline]
pub(crate) fn ranges_overlap(a_start: usize, a_len: usize, b_start: usize, b_len: usize) -> bool {
    if a_len == 0 || b_len == 0 {
        return false;
    }
    let Some(a_end) = a_start.checked_add(a_len) else {
        return true;
    };
    let Some(b_end) = b_start.checked_add(b_len) else {
        return true;
    };
    a_start < b_end && b_start < a_end
}

/// FFI 슬라이스 생성 전 `isize::MAX` 상한, 주소 덧셈 오버플로 및 WASM 선형 메모리 경계를 검증한다.
#[inline]
pub(crate) fn ffi_range_valid(ptr_addr: usize, bytes: usize) -> bool {
    if bytes > isize::MAX as usize {
        return false;
    }
    let Some(end) = ptr_addr.checked_add(bytes) else {
        return false;
    };
    #[cfg(target_family = "wasm")]
    {
        #[cfg(target_arch = "wasm64")]
        let pages = core::arch::wasm64::memory_size::<0>() as u64;
        #[cfg(target_arch = "wasm32")]
        let pages = core::arch::wasm32::memory_size::<0>() as u64;
        let mem_bytes_u64 = pages.saturating_mul(65_536);
        if (end as u64) > mem_bytes_u64 {
            return false;
        }
    }
    #[cfg(not(target_family = "wasm"))]
    {
        let _ = end;
    }
    true
}

#[inline]
pub(crate) fn count_to_i32(count: usize) -> i32 {
    i32::try_from(count).unwrap_or(i32::MAX)
}

/// FFI 경계 모듈 (선형 메모리 포인터 검증·슬라이스 변환 전용 최소 `unsafe` 격리).
#[allow(unsafe_code)]
pub mod wasm_ffi {
    use alloc::alloc::{alloc as raw_alloc, dealloc as raw_dealloc, Layout};
    use alloc::vec::Vec;
    use core::cell::UnsafeCell;
    use core::mem;
    use core::ptr;
    use core::slice;
    use core::sync::atomic::{AtomicBool, Ordering};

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

    use crate::{
        aabb_overlap_sweep, count_to_i32, crc32_ieee_slice, eval_catmull_rom_batch,
        ffi_range_valid, label_auto_color_regions, map_kernel_error, panel_ink_projection,
        ranges_overlap, COMPONENT_SUMMARY_STRIDE, FFI_ERR_INVALID_DIMENSIONS,
        FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS,
        WASM_ALLOC_MIN_ALIGN, WORKFLOW_KERNELS_ABI_VERSION,
    };

    /// 워크플로우 커널 ABI 버전(`1`)을 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_workflow_kernels_abi_version() -> u32 {
        WORKFLOW_KERNELS_ABI_VERSION
    }

    /// 선형 메모리 포인터 비트폭(`wasm64` = 64, `wasm32` = 32)을 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_pointer_width_bits() -> u32 {
        usize::BITS
    }

    /// `bytes` 크기, `align` 정렬(최소 16바이트, 2의 거듭제곱)의 선형 메모리 버퍼를 할당한다.
    #[no_mangle]
    pub extern "C" fn wasm_alloc(bytes: usize, align: usize) -> *mut u8 {
        if bytes == 0
            || bytes > isize::MAX as usize
            || align == 0
            || !align.is_power_of_two()
            || align > 4096
        {
            return ptr::null_mut();
        }
        let Ok(layout) = Layout::from_size_align(bytes, align.max(WASM_ALLOC_MIN_ALIGN)) else {
            return ptr::null_mut();
        };
        // SAFETY: `bytes > 0`이고 `align`이 2의 거듭제곱이며 `Layout::from_size_align`이 유효성을 검증했다.
        unsafe { raw_alloc(layout) }
    }

    /// `wasm_alloc`으로 할당한 선형 메모리 버퍼를 해제한다.
    ///
    /// # Safety
    /// `ptr`은 동일한 `(bytes, align)`으로 `wasm_alloc`이 반환한 주소이거나 null이어야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_free(ptr: *mut u8, bytes: usize, align: usize) {
        if ptr.is_null()
            || bytes == 0
            || bytes > isize::MAX as usize
            || align == 0
            || !align.is_power_of_two()
            || align > 4096
        {
            return;
        }
        let Ok(layout) = Layout::from_size_align(bytes, align.max(WASM_ALLOC_MIN_ALIGN)) else {
            return;
        };
        // SAFETY: 호출자가 `wasm_alloc`과 동일한 `(bytes, align)` 레이아웃을 전달했다.
        unsafe { raw_dealloc(ptr, layout) };
    }

    /// 영속 범프/프레임 슬랩 아레나에서 `align` 정렬된 `byte_len` 바이트를 할당한다.
    /// # Safety
    /// Check for null; never free the result or use it after an arena reset.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_alloc_slab(byte_len: u32, align: u32) -> *mut u8 {
        lock_slab();
        // SAFETY: `SLAB_LOCK` 점유 중 단독 접근한다.
        let ptr = unsafe { (*SLAB_STATE.0.get()).alloc(byte_len as usize, align as usize) };
        unlock_slab();
        ptr
    }

    /// 영속 프레임 슬랩 아레나를 O(1) 리셋하고 누적 리셋 횟수를 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_reset_slab_arena() -> u32 {
        lock_slab();
        // SAFETY: `SLAB_LOCK` 점유 중 단독 접근한다.
        let count = unsafe { (*SLAB_STATE.0.get()).reset() };
        unlock_slab();
        count
    }

    /// 현재 프레임 슬랩 아레나의 사용 바이트 수를 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_slab_arena_used_bytes() -> u32 {
        lock_slab();
        // SAFETY: `SLAB_LOCK` 점유 중 단독 접근한다.
        let used = unsafe { (*SLAB_STATE.0.get()).used_bytes() };
        unlock_slab();
        u32::try_from(used).unwrap_or(u32::MAX)
    }

    /// 자동 채색 힌트 연결 요소 라벨(`0xFFFF_FFFF`=경계, `1..=N`=영역)과 9-필드 요약을 계산한다.
    ///
    /// # Safety
    /// - `rgba_ptr`는 `width * height * 4`바이트의 유효 읽기 메모리여야 한다.
    /// - `out_labels_ptr`는 `width * height`개의 `u32`(4바이트 정렬) 비중첩 쓰기 메모리여야 한다.
    /// - `out_summaries_ptr`는 `min(max_components, width * height) * 9`개의 `u32`(4바이트 정렬) 비중첩 쓰기 메모리여야 한다.
    /// - `out_boundary_count_ptr`는 null이거나 4바이트 정렬된 1개의 `u32` 쓰기 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn wasm_workflow_label_auto_color_regions(
        rgba_ptr: *const u8,
        width: u32,
        height: u32,
        boundary_ink_threshold: u32,
        transparent_alpha_threshold: u32,
        connectivity: u32,
        max_components: u32,
        out_labels_ptr: *mut u32,
        out_summaries_ptr: *mut u32,
        out_boundary_count_ptr: *mut u32,
    ) -> i32 {
        if width == 0 || height == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if !(1..=255).contains(&boundary_ink_threshold)
            || transparent_alpha_threshold > 255
            || (connectivity != 4 && connectivity != 8)
            || max_components == 0
        {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if rgba_ptr.is_null() || out_labels_ptr.is_null() || out_summaries_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !(out_labels_ptr as usize).is_multiple_of(mem::align_of::<u32>())
            || !(out_summaries_ptr as usize).is_multiple_of(mem::align_of::<u32>())
            || (!out_boundary_count_ptr.is_null()
                && !(out_boundary_count_ptr as usize).is_multiple_of(mem::align_of::<u32>()))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize)
            .checked_mul(height as usize)
            .filter(|&n| n <= u32::MAX as usize)
        else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(rgba_bytes) = pixels.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(summary_u32_len) = (max_components as usize)
            .min(pixels)
            .checked_mul(COMPONENT_SUMMARY_STRIDE)
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(summary_bytes) = summary_u32_len.checked_mul(4) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };

        if !ffi_range_valid(rgba_ptr as usize, rgba_bytes)
            || !ffi_range_valid(out_labels_ptr as usize, rgba_bytes)
            || !ffi_range_valid(out_summaries_ptr as usize, summary_bytes)
            || (!out_boundary_count_ptr.is_null()
                && !ffi_range_valid(out_boundary_count_ptr as usize, 4))
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }

        let r_addr = rgba_ptr as usize;
        let l_addr = out_labels_ptr as usize;
        let s_addr = out_summaries_ptr as usize;
        if ranges_overlap(r_addr, rgba_bytes, l_addr, rgba_bytes)
            || ranges_overlap(r_addr, rgba_bytes, s_addr, summary_bytes)
            || ranges_overlap(l_addr, rgba_bytes, s_addr, summary_bytes)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !out_boundary_count_ptr.is_null() {
            let b_addr = out_boundary_count_ptr as usize;
            if ranges_overlap(r_addr, rgba_bytes, b_addr, 4)
                || ranges_overlap(l_addr, rgba_bytes, b_addr, 4)
                || ranges_overlap(s_addr, summary_bytes, b_addr, 4)
            {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }

        // SAFETY: null·정렬·오버플로·선형 메모리 경계·비중첩을 모두 검증했다.
        let (rgba, out_labels, out_summaries) = unsafe {
            (
                slice::from_raw_parts(rgba_ptr, rgba_bytes),
                slice::from_raw_parts_mut(out_labels_ptr, pixels),
                slice::from_raw_parts_mut(out_summaries_ptr, summary_u32_len),
            )
        };
        match label_auto_color_regions(
            rgba,
            width,
            height,
            boundary_ink_threshold,
            transparent_alpha_threshold,
            connectivity,
            max_components,
            out_labels,
            out_summaries,
        ) {
            Ok((component_count, boundary_count)) => {
                if !out_boundary_count_ptr.is_null() {
                    // SAFETY: 비중첩·4바이트 정렬·선형 메모리 경계를 위에서 검증했다.
                    unsafe { *out_boundary_count_ptr = boundary_count };
                }
                count_to_i32(component_count)
            }
            Err(err) => map_kernel_error(err),
        }
    }

    /// 컷 감지용 다운샘플 잉크 마스크와 행/열 투영 카운트를 단일 패스로 계산한다.
    ///
    /// # Safety
    /// - `rgba_ptr`는 `width * height * 4`바이트의 유효 읽기 메모리여야 한다.
    /// - `out_mask_ptr`는 `ceil(width/step) * ceil(height/step)`바이트의 비중첩 쓰기 메모리여야 한다.
    /// - `out_row_counts_ptr`와 `out_col_counts_ptr`는 각각 null이거나 `ceil(height/step)` / `ceil(width/step)` 길이의
    ///   4바이트 정렬 비중첩 쓰기 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn wasm_workflow_panel_ink_projection(
        rgba_ptr: *const u8,
        width: u32,
        height: u32,
        step: u32,
        gutter_mode: u32,
        gutter_r: u32,
        gutter_g: u32,
        gutter_b: u32,
        tolerance: u32,
        out_mask_ptr: *mut u8,
        out_row_counts_ptr: *mut u32,
        out_col_counts_ptr: *mut u32,
    ) -> i32 {
        if width == 0 || height == 0 || step == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if gutter_mode > 1 || gutter_r > 255 || gutter_g > 255 || gutter_b > 255 || tolerance > 255
        {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if rgba_ptr.is_null() || out_mask_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if (!out_row_counts_ptr.is_null()
            && !(out_row_counts_ptr as usize).is_multiple_of(mem::align_of::<u32>()))
            || (!out_col_counts_ptr.is_null()
                && !(out_col_counts_ptr as usize).is_multiple_of(mem::align_of::<u32>()))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        let w = width as usize;
        let h = height as usize;
        let s = step as usize;
        let Some(rgba_bytes) = w.checked_mul(h).and_then(|p| p.checked_mul(4)) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let aw = w.div_ceil(s);
        let ah = h.div_ceil(s);
        let Some(mask_bytes) = aw.checked_mul(ah) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(row_bytes) = ah.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(col_bytes) = aw.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };

        if !ffi_range_valid(rgba_ptr as usize, rgba_bytes)
            || !ffi_range_valid(out_mask_ptr as usize, mask_bytes)
            || (!out_row_counts_ptr.is_null()
                && !ffi_range_valid(out_row_counts_ptr as usize, row_bytes))
            || (!out_col_counts_ptr.is_null()
                && !ffi_range_valid(out_col_counts_ptr as usize, col_bytes))
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }

        let r_addr = rgba_ptr as usize;
        let m_addr = out_mask_ptr as usize;
        let rc_addr = out_row_counts_ptr as usize;
        let cc_addr = out_col_counts_ptr as usize;
        if ranges_overlap(r_addr, rgba_bytes, m_addr, mask_bytes)
            || (!out_row_counts_ptr.is_null()
                && (ranges_overlap(r_addr, rgba_bytes, rc_addr, row_bytes)
                    || ranges_overlap(m_addr, mask_bytes, rc_addr, row_bytes)))
            || (!out_col_counts_ptr.is_null()
                && (ranges_overlap(r_addr, rgba_bytes, cc_addr, col_bytes)
                    || ranges_overlap(m_addr, mask_bytes, cc_addr, col_bytes)))
            || (!out_row_counts_ptr.is_null()
                && !out_col_counts_ptr.is_null()
                && ranges_overlap(rc_addr, row_bytes, cc_addr, col_bytes))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null·정렬·선형 메모리 경계·비중첩을 모두 검증했다.
        let (rgba, out_mask, out_rows, out_cols) = unsafe {
            (
                slice::from_raw_parts(rgba_ptr, rgba_bytes),
                slice::from_raw_parts_mut(out_mask_ptr, mask_bytes),
                if out_row_counts_ptr.is_null() {
                    None
                } else {
                    Some(slice::from_raw_parts_mut(out_row_counts_ptr, ah))
                },
                if out_col_counts_ptr.is_null() {
                    None
                } else {
                    Some(slice::from_raw_parts_mut(out_col_counts_ptr, aw))
                },
            )
        };
        match panel_ink_projection(
            rgba,
            width,
            height,
            step,
            gutter_mode,
            gutter_r,
            gutter_g,
            gutter_b,
            tolerance,
            out_mask,
            out_rows,
            out_cols,
        ) {
            Ok(total_ink) => count_to_i32(total_ink),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 후보 사각형(`rects`: `[x, y, w, h, ...]`)과 보호 사각형(`protected`) 간 AABB 겹침 수·면적을 계산한다.
    ///
    /// # Safety
    /// - `rects_ptr`는 `rect_count > 0`일 때 `rect_count * 4`개의 `f32`(4바이트 정렬) 읽기 메모리여야 한다.
    /// - `protected_ptr`는 `protected_count > 0`일 때 `protected_count * 4`개의 `f32`(4바이트 정렬) 읽기 메모리여야 한다.
    /// - 출력 포인터는 null이거나 `rect_count` 길이의 4바이트 정렬 비중첩 쓰기 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn wasm_workflow_aabb_overlap_sweep(
        rects_ptr: *const f32,
        rect_count: u32,
        protected_ptr: *const f32,
        protected_count: u32,
        padding: f32,
        flags: u32,
        out_overlap_counts_ptr: *mut u32,
        out_overlap_areas_ptr: *mut f32,
    ) -> i32 {
        if !padding.is_finite() || padding < 0.0 || flags > 1 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        let r_cnt = rect_count as usize;
        let p_cnt = protected_count as usize;
        let Some(r_floats) = r_cnt.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(r_bytes) = r_floats.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(p_floats) = p_cnt.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(p_bytes) = p_floats.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(out_bytes) = r_cnt.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };

        if (r_cnt > 0 && rects_ptr.is_null()) || (p_cnt > 0 && protected_ptr.is_null()) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if (r_cnt > 0 && !(rects_ptr as usize).is_multiple_of(4))
            || (p_cnt > 0 && !(protected_ptr as usize).is_multiple_of(4))
            || (!out_overlap_counts_ptr.is_null()
                && !(out_overlap_counts_ptr as usize).is_multiple_of(4))
            || (!out_overlap_areas_ptr.is_null()
                && !(out_overlap_areas_ptr as usize).is_multiple_of(4))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if (r_cnt > 0 && !ffi_range_valid(rects_ptr as usize, r_bytes))
            || (p_cnt > 0 && !ffi_range_valid(protected_ptr as usize, p_bytes))
            || (!out_overlap_counts_ptr.is_null()
                && !ffi_range_valid(out_overlap_counts_ptr as usize, out_bytes))
            || (!out_overlap_areas_ptr.is_null()
                && !ffi_range_valid(out_overlap_areas_ptr as usize, out_bytes))
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }

        let r_addr = rects_ptr as usize;
        let p_addr = protected_ptr as usize;
        let c_addr = out_overlap_counts_ptr as usize;
        let a_addr = out_overlap_areas_ptr as usize;
        if (!out_overlap_counts_ptr.is_null()
            && (ranges_overlap(r_addr, r_bytes, c_addr, out_bytes)
                || ranges_overlap(p_addr, p_bytes, c_addr, out_bytes)))
            || (!out_overlap_areas_ptr.is_null()
                && (ranges_overlap(r_addr, r_bytes, a_addr, out_bytes)
                    || ranges_overlap(p_addr, p_bytes, a_addr, out_bytes)))
            || (!out_overlap_counts_ptr.is_null()
                && !out_overlap_areas_ptr.is_null()
                && ranges_overlap(c_addr, out_bytes, a_addr, out_bytes))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null·정렬·경계·비중첩을 모두 검증했다.
        let (rects, protected, out_counts, out_areas) = unsafe {
            (
                if r_cnt == 0 {
                    &[]
                } else {
                    slice::from_raw_parts(rects_ptr, r_floats)
                },
                if p_cnt == 0 {
                    &[]
                } else {
                    slice::from_raw_parts(protected_ptr, p_floats)
                },
                if out_overlap_counts_ptr.is_null() || r_cnt == 0 {
                    None
                } else {
                    Some(slice::from_raw_parts_mut(out_overlap_counts_ptr, r_cnt))
                },
                if out_overlap_areas_ptr.is_null() || r_cnt == 0 {
                    None
                } else {
                    Some(slice::from_raw_parts_mut(out_overlap_areas_ptr, r_cnt))
                },
            )
        };
        match aabb_overlap_sweep(rects, protected, padding, flags, out_counts, out_areas) {
            Ok(total) => count_to_i32(total),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 4-포인트 세그먼트 배치에 대해 Barry-Goldman Centripetal Catmull-Rom 좌표를 보간한다.
    ///
    /// # Safety
    /// - `segments_ptr`는 `segment_count * 8`개 `f32`(4바이트 정렬) 읽기 메모리여야 한다.
    /// - `out_xy_ptr`는 `segment_count * (steps_per_segment + (include_endpoint != 0)) * 2`개 `f32`
    ///   비중첩 쓰기 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_workflow_eval_catmull_rom_batch(
        segments_ptr: *const f32,
        segment_count: u32,
        steps_per_segment: u32,
        include_endpoint: u32,
        out_xy_ptr: *mut f32,
    ) -> i32 {
        if segment_count == 0 || steps_per_segment == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if include_endpoint > 1 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if segments_ptr.is_null() || out_xy_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !(segments_ptr as usize).is_multiple_of(4) || !(out_xy_ptr as usize).is_multiple_of(4) {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        let seg_cnt = segment_count as usize;
        let Some(pts_per_seg) =
            (steps_per_segment as usize).checked_add(usize::from(include_endpoint != 0))
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(in_floats) = seg_cnt.checked_mul(8) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(in_bytes) = in_floats.checked_mul(4) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(out_floats) = seg_cnt
            .checked_mul(pts_per_seg)
            .and_then(|p| p.checked_mul(2))
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(out_bytes) = out_floats.checked_mul(4) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        if !ffi_range_valid(segments_ptr as usize, in_bytes)
            || !ffi_range_valid(out_xy_ptr as usize, out_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(
            segments_ptr as usize,
            in_bytes,
            out_xy_ptr as usize,
            out_bytes,
        ) {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null·정렬·오버플로·선형 메모리 경계·비중첩을 검증했다.
        let (segments, out_xy) = unsafe {
            (
                slice::from_raw_parts(segments_ptr, in_floats),
                slice::from_raw_parts_mut(out_xy_ptr, out_floats),
            )
        };
        match eval_catmull_rom_batch(
            segments,
            segment_count,
            steps_per_segment,
            include_endpoint,
            out_xy,
        ) {
            Ok(written_pts) => count_to_i32(written_pts),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 8x-unrolled Slice-by-8 IEEE 802.3 CRC-32 업데이트를 수행한다.
    ///
    /// # Safety
    /// `byte_len > 0`일 때 `data_ptr`은 `byte_len` 바이트 이상의 유효 읽기 선형 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_workflow_crc32_ieee_slice(
        data_ptr: *const u8,
        byte_len: usize,
        seed_crc: u32,
    ) -> u32 {
        if byte_len == 0 || data_ptr.is_null() || !ffi_range_valid(data_ptr as usize, byte_len) {
            return seed_crc;
        }
        // SAFETY: `byte_len > 0`, null 아님, `ffi_range_valid` 경계 검증을 통과했다.
        let data = unsafe { slice::from_raw_parts(data_ptr, byte_len) };
        crc32_ieee_slice(data, seed_crc)
    }
}

#[cfg(test)]
mod tests;
