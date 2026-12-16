//! ToonStudio Wave-54 `fast-anything` 외곽 루프 4종 Rust WASM64(memory64) + WASM32 가속 크레이트.
//!
//! - `target_family = "wasm"` 빌드에서는 `#![no_std]` + `extern crate alloc`로 컴파일되어
//!   `-Z build-std=core,alloc`로 실제 `wasm64-unknown-unknown` (`memory64`, Section 5 `flags = 0x04`)과
//!   `wasm32-unknown-unknown` (`flags = 0x00`) 바이너리를 모두 생성한다.
//! - 모든 핵심 알고리즘(`kernels` 모듈)은 `#![forbid(unsafe_code)]` 순수 안전 Rust이며,
//!   C-ABI 선형 메모리 포인터 경계만 이 파일의 최소 `unsafe` 블록에 격리한다.

#![cfg_attr(target_family = "wasm", no_std)]
#![cfg_attr(target_arch = "wasm64", feature(simd_wasm64))]
#![deny(unsafe_code)]

extern crate alloc;

#[cfg(target_family = "wasm")]
mod allocator;

/// 프리리스트 노드 주소 검증 순수 함수 (호스트 테스트 가능).
#[cfg(any(target_family = "wasm", test))]
mod free_list_validation;

pub mod codec_and_qa_kernels;
pub mod extra_kernels;
pub mod kernels;
pub mod extended_kernels;
pub mod pool_and_spatial_kernels;
mod scratch_pool;
pub mod simd_compositor;
pub mod supergap_drawing_kernels;
mod supergap_drawing_ffi;
pub use supergap_drawing_kernels::{halftone_rot_screen_u8, kuwahara_ink_smooth_rgba, polyline_intersect_erase_spans_f32, rgba_to_cmyk_gcr_u8};
pub use codec_and_qa_kernels::{
    crc32_ieee_u8, png_unfilter_scanlines_u8, tile_ssd_inpaint_match_rgba,
    ycbcr_ssim_windowed_f32,
};
pub use extra_kernels::{
    atrous_denoise_step_rgba, hairline_dark_ridge_binarize_u8, subink_antibleed_dilate_u8,
};
pub use kernels::{
    meijster_edt2d_sq_f32, oil_bristle_stamp_accumulate_rgba, pack_bc1_tile_rgba_to_64bit,
    sdf_gap_close_flood_fill_u8, FastKernelError, OilBristleConfig,
};
pub use extended_kernels::{
    foley_biquad_friction_block, photo_sketch_extract_lines, wet_paper_capillary_step,
    xpbd_cloth_distance_step, FOLEY_DEFAULT_SEED, FOLEY_MAX_SAMPLES, FOLEY_STATE_LEN,
    PHOTO_SKETCH_MAX_RADIUS, XPBD_MAX_ITERATIONS,
};
pub use pool_and_spatial_kernels::{
    batch_trs_obb_3d, spatial_hash_hit_test_2d, PoolSpatialError, RingSlabOffsetPool,
    HALF_EXT_3D_STRIDE, MAT4_3D_STRIDE, SLAB_DEFAULT_CAP_BYTES, TRS_3D_STRIDE,
};
pub use simd_compositor::{
    composite_rgba_fixed_simd, composite_rgba_premul_scalar, eval_catmull_rom_batch_simd,
    rcas_sharpen_tile_rgba_simd, stamp_soft_dab_rgba_simd, FastBlendMode,
};

/// FFI ABI 버전 번호.
pub const FAST_KERNELS_ABI_VERSION: u32 = 1;
/// 기본 4종 외곽 루프 커널 기능 비트마스크 (`0b1111 = 0x0F`, Wave-54 하위 호환 유지).
pub const FAST_KERNELS_CAPABILITIES: u32 = 0x0F;
/// 확장 3종 커널 기능 비트마스크 (`0b0111 = 0x07`: À-Trous | 600DPI Hairline | Sub-Ink Anti-Bleed).
pub const FAST_KERNELS_EXT_CAPABILITIES: u32 = 0x07;
/// Wave-2 커널 기능 비트 (`1 << 3`, Track-14 2차 커널 군 식별 비트).
pub const CAP_WAVE2_KERNELS: u32 = 1 << 3;
/// Wave-2 4종 커널 기능 비트마스크 (`0b1111 = 0x0F`: XPBD | Wet-Paper | Sketch-Extract | Foley-DSP, `CAP_WAVE2_KERNELS` 포함).
pub const FAST_KERNELS_WAVE2_CAPABILITIES: u32 = 0x0F;

/// 선형 메모리 할당 정렬(16바이트).
const WASM_ALLOC_ALIGN: usize = 16;

/// FFI 오류 코드 규약 (음수는 오류, 0 이상은 처리된 픽셀/블록 수).
pub const FFI_ERR_NULL_OR_ALIAS: i32 = -1;
pub const FFI_ERR_INVALID_DIMENSIONS: i32 = -2;
pub const FFI_ERR_INVALID_PARAMETER: i32 = -3;
pub const FFI_ERR_BUFFER_LENGTH: i32 = -4;
pub const FFI_ERR_OUT_OF_BOUNDS: i32 = -5;

pub(crate) fn map_kernel_error(err: FastKernelError) -> i32 {
    match err {
        FastKernelError::InvalidDimensions => FFI_ERR_INVALID_DIMENSIONS,
        FastKernelError::BufferLengthMismatch => FFI_ERR_BUFFER_LENGTH,
        FastKernelError::InvalidParameter => FFI_ERR_INVALID_PARAMETER,
        FastKernelError::OutOfBoundsSeed => FFI_ERR_OUT_OF_BOUNDS,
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
/// FFI 슬라이스 생성 전 `isize::MAX` 상한, 포인터 덧셈 오버플로 및 WASM 선형 메모리 경계를 검증한다.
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

/// FFI 경계 모듈 (선형 메모리 포인터 검증 및 슬라이스 변환 전용 최소 `unsafe` 격리).
#[allow(unsafe_code)]
pub mod wasm_ffi {
    use ::alloc::alloc::{alloc as raw_alloc, dealloc as raw_dealloc, Layout};
    use ::alloc::vec::Vec;
    use core::cell::UnsafeCell;
    use core::mem;
    use core::ptr;
    use core::slice;
    use core::sync::atomic::{AtomicBool, Ordering};

    use crate::pool_and_spatial_kernels::{
        batch_trs_obb_3d, spatial_hash_hit_test_2d, PoolSpatialError, HALF_EXT_3D_STRIDE,
        MAT4_3D_STRIDE, SLAB_DEFAULT_CAP_BYTES, TRS_3D_STRIDE,
    };

    const SLAB_MAX_BYTES: usize = 16 * 1024 * 1024;
    const SLAB_MIN_ALIGN: usize = 16;

    struct FrameSlabState {
        primary_ptr: usize,
        primary_cap: usize,
        cursor: usize,
        overflow_bytes: usize,
        overflow_chunks: Vec<(usize, Layout)>,
        reset_count: u32,
    }

    impl FrameSlabState {
        const fn new() -> Self {
            Self {
                primary_ptr: 0,
                primary_cap: 0,
                cursor: 0,
                overflow_bytes: 0,
                overflow_chunks: Vec::new(),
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
                align.clamp(SLAB_MIN_ALIGN, 4096)
            } else {
                SLAB_MIN_ALIGN
            };
            let mask = eff_align - 1;
            if self.primary_ptr == 0 {
                let Ok(layout) = Layout::from_size_align(SLAB_DEFAULT_CAP_BYTES, SLAB_MIN_ALIGN) else {
                    return ptr::null_mut();
                };
                // SAFETY: 유효한 비-영 레이아웃이다.
                let ptr = unsafe { raw_alloc(layout) };
                if ptr.is_null() {
                    return ptr::null_mut();
                }
                self.primary_ptr = ptr as usize;
                self.primary_cap = SLAB_DEFAULT_CAP_BYTES;
            }
            if let Some(cur_addr) = self.primary_ptr.checked_add(self.cursor) {
                if let Some(aligned_addr) = cur_addr.checked_add(mask).map(|v| v & !mask) {
                    let aligned = aligned_addr - self.primary_ptr;
                    if let Some(end) = aligned.checked_add(byte_len) {
                        if end <= self.primary_cap {
                            self.cursor = end;
                            return aligned_addr as *mut u8;
                        }
                    }
                }
            }
            let Ok(chunk_layout) = Layout::from_size_align(byte_len, eff_align) else {
                return ptr::null_mut();
            };
            // SAFETY: 동일 프레임 내 기존 포인터와 겹치지 않도록 독립 오버플로 청크로 분리한다.
            let chunk_ptr = unsafe { raw_alloc(chunk_layout) };
            if chunk_ptr.is_null() {
                return ptr::null_mut();
            }
            self.overflow_chunks.push((chunk_ptr as usize, chunk_layout));
            self.overflow_bytes = self.overflow_bytes.saturating_add(byte_len);
            chunk_ptr
        }

        unsafe fn reset(&mut self) -> u32 {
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
    unsafe fn lock_slab() {
        while SLAB_LOCK
            .compare_exchange_weak(false, true, Ordering::Acquire, Ordering::Relaxed)
            .is_err()
        {}
    }

    #[inline]
    unsafe fn unlock_slab() {
        SLAB_LOCK.store(false, Ordering::Release);
    }

    /// Zero-GC 범프 + 오버플로 슬랩 할당자(`byte_len` 바이트, `align` 정렬, 프레임 내 포인터 비겹침 보장).
    #[no_mangle]
    pub unsafe extern "C" fn wasm_alloc_slab(byte_len: u32, align: u32) -> *mut u8 {
        if byte_len == 0 {
            return ptr::null_mut();
        }
        unsafe { lock_slab() };
        let res = unsafe { (&mut *SLAB_STATE.0.get()).alloc(byte_len as usize, align as usize) };
        unsafe { unlock_slab() };
        res
    }

    /// 사전 할당 슬랩 아레나 커서와 오버플로 청크를 O(1)로 정리한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_reset_arena() -> u32 {
        unsafe { lock_slab() };
        let count = unsafe { (&mut *SLAB_STATE.0.get()).reset() };
        unsafe { unlock_slab() };
        count
    }

    /// 사전 할당 슬랩 아레나 커서와 오버플로 청크를 O(1)로 정리한다 (`wasm_reset_arena` 호환 별칭).
    #[no_mangle]
    pub unsafe extern "C" fn wasm_reset_slab_arena() -> u32 {
        unsafe { wasm_reset_arena() }
    }

    /// 현재 슬랩 아레나 사용 바이트(주 버퍼 + 오버플로 청크)를 반환한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_slab_arena_used_bytes() -> u32 {
        unsafe { lock_slab() };
        let used = unsafe { (&*SLAB_STATE.0.get()).used_bytes().min(u32::MAX as usize) as u32 };
        unsafe { unlock_slab() };
        used
    }

    use crate::{
        atrous_denoise_step_rgba, composite_rgba_fixed_simd, count_to_i32, crc32_ieee_u8,
        eval_catmull_rom_batch_simd, ffi_range_valid, foley_biquad_friction_block,
        hairline_dark_ridge_binarize_u8, map_kernel_error, meijster_edt2d_sq_f32,
        oil_bristle_stamp_accumulate_rgba, pack_bc1_tile_rgba_to_64bit, photo_sketch_extract_lines,
        png_unfilter_scanlines_u8, ranges_overlap, rcas_sharpen_tile_rgba_simd, sdf_gap_close_flood_fill_u8,
        stamp_soft_dab_rgba_simd, subink_antibleed_dilate_u8, tile_ssd_inpaint_match_rgba,
        wet_paper_capillary_step, xpbd_cloth_distance_step, ycbcr_ssim_windowed_f32,
        FastBlendMode, OilBristleConfig, FAST_KERNELS_ABI_VERSION, FAST_KERNELS_CAPABILITIES,
        FAST_KERNELS_EXT_CAPABILITIES, FAST_KERNELS_WAVE2_CAPABILITIES, FFI_ERR_INVALID_DIMENSIONS,
        FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS, FOLEY_MAX_SAMPLES,
        FOLEY_STATE_LEN, WASM_ALLOC_ALIGN,
    };

    /// ABI 버전(`1`)을 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_fast_kernels_abi_version() -> u32 {
        FAST_KERNELS_ABI_VERSION
    }

    /// 기본 4종 커널 기능 비트마스크(`0x0F`)를 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_fast_kernels_capabilities() -> u32 {
        FAST_KERNELS_CAPABILITIES
    }

    /// 확장 3종 커널 기능 비트마스크(`0x07`)를 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_fast_kernels_ext_capabilities() -> u32 {
        FAST_KERNELS_EXT_CAPABILITIES
    }

    /// 2차 실물 커널 4종 기능 비트마스크(`0x0F`, `CAP_WAVE2_KERNELS` 포함)를 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_fast_kernels_wave2_capabilities() -> u32 {
        FAST_KERNELS_WAVE2_CAPABILITIES
    }

    /// 컴파일된 타깃의 선형 메모리 포인터 비트폭(`wasm64` = 64, `wasm32` = 32)을 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_pointer_width_bits() -> u32 {
        usize::BITS
    }

    /// 16바이트 정렬 선형 메모리 버퍼를 할당한다 (`wasm64`에서는 `i64` 길이/포인터).
    #[no_mangle]
    pub extern "C" fn wasm_alloc(byte_len: usize) -> *mut u8 {
        if byte_len == 0 {
            return ptr::null_mut();
        }
        let Ok(layout) = Layout::from_size_align(byte_len, WASM_ALLOC_ALIGN) else {
            return ptr::null_mut();
        };
        // SAFETY: `byte_len > 0`이고 `Layout::from_size_align`이 유효성을 검증했다.
        unsafe { raw_alloc(layout) }
    }

    /// `wasm_alloc`으로 할당한 선형 메모리 버퍼를 해제한다.
    ///
    /// # Safety
    /// `ptr`은 동일 `byte_len`으로 `wasm_alloc`이 반환한 포인터이거나 null이어야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_free(ptr: *mut u8, byte_len: usize) {
        if ptr.is_null() || byte_len == 0 {
            return;
        }
        let Ok(layout) = Layout::from_size_align(byte_len, WASM_ALLOC_ALIGN) else {
            return;
        };
        // SAFETY: 호출자가 `wasm_alloc(byte_len)`에서 받은 포인터와 동일 레이아웃을 전달했다.
        unsafe { raw_dealloc(ptr, layout) };
    }

    /// 1. Meijster 2-Pass 정확 2D 유클리드 제곱 거리 변환 FFI 진입점.
    ///
    /// # Safety
    /// - `mask_ptr`는 `width * height` 바이트 이상의 읽기 가능 선형 메모리여야 한다.
    /// - `out_dist_sq_ptr`는 `width * height` 개의 `f32`(4바이트 정렬) 쓰기 가능 비중첩 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_meijster_edt2d_sq_f32(
        mask_ptr: *const u8,
        width: u32,
        height: u32,
        out_dist_sq_ptr: *mut f32,
    ) -> i32 {
        if mask_ptr.is_null() || out_dist_sq_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !(out_dist_sq_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(out_bytes) = pixels.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if pixels == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if !ffi_range_valid(mask_ptr as usize, pixels)
            || !ffi_range_valid(out_dist_sq_ptr as usize, out_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(mask_ptr as usize, pixels, out_dist_sq_ptr as usize, out_bytes) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
        let (mask, out_dist) = unsafe {
            (
                slice::from_raw_parts(mask_ptr, pixels),
                slice::from_raw_parts_mut(out_dist_sq_ptr, pixels),
            )
        };
        match meijster_edt2d_sq_f32(mask, width, height, out_dist) {
            Ok(n) => count_to_i32(n),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 2. SDF 거리장 기반 틈새 봉합 4-연결 시드 채색 + `1px` Halo-Free 트래핑 FFI 진입점.
    ///
    /// # Safety
    /// `lineart_ptr`, `dist_sq_ptr`, `out_fill_ptr`는 각각 `width * height` 길이의 유효 메모리여야 하며
    /// `out_fill_ptr`는 입력 버퍼들과 겹치지 않아야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn wasm_sdf_gap_close_flood_fill_u8(
        lineart_ptr: *const u8,
        dist_sq_ptr: *const f32,
        width: u32,
        height: u32,
        seed_x: u32,
        seed_y: u32,
        gap_close_radius_px: f32,
        out_fill_ptr: *mut u8,
    ) -> i32 {
        if lineart_ptr.is_null() || dist_sq_ptr.is_null() || out_fill_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !(dist_sq_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(dist_bytes) = pixels.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if pixels == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if !ffi_range_valid(lineart_ptr as usize, pixels)
            || !ffi_range_valid(dist_sq_ptr as usize, dist_bytes)
            || !ffi_range_valid(out_fill_ptr as usize, pixels)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(lineart_ptr as usize, pixels, out_fill_ptr as usize, pixels)
            || ranges_overlap(dist_sq_ptr as usize, dist_bytes, out_fill_ptr as usize, pixels)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 검증했다.
        let (lineart, dist_sq, out_fill) = unsafe {
            (
                slice::from_raw_parts(lineart_ptr, pixels),
                slice::from_raw_parts(dist_sq_ptr, pixels),
                slice::from_raw_parts_mut(out_fill_ptr, pixels),
            )
        };
        match sdf_gap_close_flood_fill_u8(
            lineart,
            dist_sq,
            width,
            height,
            seed_x,
            seed_y,
            gap_close_radius_px,
            out_fill,
        ) {
            Ok(filled) => count_to_i32(filled),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 3. RGBA8 타일 -> BC1 64비트 블록 스트림 패킹 FFI 진입점.
    ///
    /// # Safety
    /// `rgba_ptr`는 `width * height * 4`바이트, `out_bc1_ptr`는 `(width/4) * (height/4) * 8`바이트의
    /// 유효 비중첩 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_pack_bc1_tile_rgba_to_64bit(
        rgba_ptr: *const u8,
        width: u32,
        height: u32,
        out_bc1_ptr: *mut u8,
    ) -> i32 {
        if rgba_ptr.is_null() || out_bc1_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if width == 0 || height == 0 || (width & 3) != 0 || (height & 3) != 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        let Some(rgba_len) = (width as usize)
            .checked_mul(height as usize)
            .and_then(|p| p.checked_mul(4))
        else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(bc1_len) = ((width / 4) as usize)
            .checked_mul((height / 4) as usize)
            .and_then(|b| b.checked_mul(8))
        else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if !ffi_range_valid(rgba_ptr as usize, rgba_len)
            || !ffi_range_valid(out_bc1_ptr as usize, bc1_len)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(rgba_ptr as usize, rgba_len, out_bc1_ptr as usize, bc1_len) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/4배수 크기/오버플로/선형 메모리 경계/비중첩을 검증했다.
        let (rgba, out_bc1) = unsafe {
            (
                slice::from_raw_parts(rgba_ptr, rgba_len),
                slice::from_raw_parts_mut(out_bc1_ptr, bc1_len),
            )
        };
        match pack_bc1_tile_rgba_to_64bit(rgba, width, height, out_bc1) {
            Ok(blocks) => count_to_i32(blocks),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 4. 오일·수채 브러시 스탬프 외곽 누적 블렌딩 FFI 진입점.
    ///
    /// # Safety
    /// `canvas_ptr`는 `width * height * 4`바이트, `stamps_ptr`는 `stamp_count * 4`개의 `f32`(4바이트 정렬)
    /// 유효 비중첩 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn wasm_oil_bristle_stamp_accumulate_rgba(
        canvas_ptr: *mut u8,
        width: u32,
        height: u32,
        stamps_ptr: *const f32,
        stamp_count: u32,
        brush_rgba_packed: u32,
        pickup_q8: u32,
        wetness_q8: u32,
        decay_q8: u32,
        hardness_q8: u32,
        bristle_count: u32,
    ) -> i32 {
        if canvas_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(canvas_len) = (width as usize)
            .checked_mul(height as usize)
            .and_then(|p| p.checked_mul(4))
        else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if canvas_len == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        let Some(stamps_f32_len) = (stamp_count as usize).checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(stamps_bytes) = stamps_f32_len.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if !ffi_range_valid(canvas_ptr as usize, canvas_len) {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if stamps_f32_len > 0 {
            if stamps_ptr.is_null()
                || !(stamps_ptr as usize).is_multiple_of(mem::align_of::<f32>())
            {
                return FFI_ERR_NULL_OR_ALIAS;
            }
            if !ffi_range_valid(stamps_ptr as usize, stamps_bytes) {
                return FFI_ERR_OUT_OF_BOUNDS;
            }
            if ranges_overlap(canvas_ptr as usize, canvas_len, stamps_ptr as usize, stamps_bytes) {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }
        // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 검증했다.
        let canvas = unsafe { slice::from_raw_parts_mut(canvas_ptr, canvas_len) };
        let stamps = if stamps_f32_len == 0 {
            &[]
        } else {
            // SAFETY: `stamps_f32_len > 0`일 때 `stamps_ptr`의 null/정렬/비중첩을 위에서 검증했다.
            unsafe { slice::from_raw_parts(stamps_ptr, stamps_f32_len) }
        };

        let rgba_bytes = brush_rgba_packed.to_le_bytes();
        let config = OilBristleConfig {
            brush_r: rgba_bytes[0],
            brush_g: rgba_bytes[1],
            brush_b: rgba_bytes[2],
            brush_a: rgba_bytes[3],
            pickup_q8,
            wetness_q8,
            decay_q8,
            hardness_q8,
            bristle_count,
        };

        match oil_bristle_stamp_accumulate_rgba(canvas, width, height, stamps, config) {
            Ok(blended) => count_to_i32(blended),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 5. 5×5 B3-스플라인 엣지 보존 양방향 À-Trous 디노이즈 1패스 FFI 진입점.
    ///
    /// # Safety
    /// `src_rgba_ptr`와 `dst_rgba_ptr`는 각각 `width * height * 4`바이트의 유효 비중첩 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_atrous_denoise_step_rgba(
        src_rgba_ptr: *const u8,
        dst_rgba_ptr: *mut u8,
        width: u32,
        height: u32,
        step_size: u32,
        sigma_color: f32,
        sigma_spatial: f32,
    ) -> i32 {
        if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(rgba_len) = pixels.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if pixels == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if !ffi_range_valid(src_rgba_ptr as usize, rgba_len)
            || !ffi_range_valid(dst_rgba_ptr as usize, rgba_len)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(
            src_rgba_ptr as usize,
            rgba_len,
            dst_rgba_ptr as usize,
            rgba_len,
        ) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
        let (src, dst) = unsafe {
            (
                slice::from_raw_parts(src_rgba_ptr, rgba_len),
                slice::from_raw_parts_mut(dst_rgba_ptr, rgba_len),
            )
        };
        match atrous_denoise_step_rgba(
            src,
            dst,
            width as usize,
            height as usize,
            step_size as usize,
            sigma_color,
            sigma_spatial,
        ) {
            Ok(processed) => count_to_i32(processed),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 6. 600DPI 흑백 펜선 4방향 어두운 능선 응답 + 국소 대비 적응형 1비트 이진화 FFI 진입점.
    ///
    /// # Safety
    /// `gray_ptr`와 `out_bits_ptr`는 각각 `width * height`바이트의 유효 비중첩 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_hairline_dark_ridge_binarize_u8(
        gray_ptr: *const u8,
        out_bits_ptr: *mut u8,
        width: u32,
        height: u32,
        global_threshold: u32,
        ridge_threshold: u32,
    ) -> i32 {
        if gray_ptr.is_null() || out_bits_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if pixels == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if global_threshold > 255 || ridge_threshold > 255 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if !ffi_range_valid(gray_ptr as usize, pixels)
            || !ffi_range_valid(out_bits_ptr as usize, pixels)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(gray_ptr as usize, pixels, out_bits_ptr as usize, pixels) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/오버플로/선형 메모리 경계/파라미터 범위/비중첩을 위에서 검증했다.
        let (gray, out_bits) = unsafe {
            (
                slice::from_raw_parts(gray_ptr, pixels),
                slice::from_raw_parts_mut(out_bits_ptr, pixels),
            )
        };
        match hairline_dark_ridge_binarize_u8(
            gray,
            out_bits,
            width as usize,
            height as usize,
            global_threshold as u8,
            ridge_threshold as u8,
        ) {
            Ok(ink_pixels) => count_to_i32(ink_pixels),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 7. 깊이 우선 서브-잉크 안티-블리드 팽창 FFI 진입점.
    ///
    /// # Safety
    /// `ink_alpha_ptr`, `labels_in_ptr`, `labels_out_ptr`는 각각 `width * height`바이트의 유효 메모리이며
    /// `labels_out_ptr`는 입력 버퍼들과 겹치지 않아야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_subink_antibleed_dilate_u8(
        ink_alpha_ptr: *const u8,
        labels_in_ptr: *const u8,
        labels_out_ptr: *mut u8,
        width: u32,
        height: u32,
        ink_floor: u32,
        max_radius: u32,
    ) -> i32 {
        if ink_alpha_ptr.is_null() || labels_in_ptr.is_null() || labels_out_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if pixels == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if ink_floor > 255 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if !ffi_range_valid(ink_alpha_ptr as usize, pixels)
            || !ffi_range_valid(labels_in_ptr as usize, pixels)
            || !ffi_range_valid(labels_out_ptr as usize, pixels)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(ink_alpha_ptr as usize, pixels, labels_out_ptr as usize, pixels)
            || ranges_overlap(labels_in_ptr as usize, pixels, labels_out_ptr as usize, pixels)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/오버플로/선형 메모리 경계/파라미터 범위/비중첩을 위에서 검증했다.
        let (ink_alpha, labels_in, labels_out) = unsafe {
            (
                slice::from_raw_parts(ink_alpha_ptr, pixels),
                slice::from_raw_parts(labels_in_ptr, pixels),
                slice::from_raw_parts_mut(labels_out_ptr, pixels),
            )
        };
        match subink_antibleed_dilate_u8(
            ink_alpha,
            labels_in,
            labels_out,
            width as usize,
            height as usize,
            ink_floor as u8,
            max_radius as usize,
        ) {
            Ok(filled) => count_to_i32(filled),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 8. XPBD 의상·헤어 거리 제약 다중 반복 제자리 솔버 FFI 진입점.
    ///
    /// # Safety
    /// - `positions_ptr`는 `vertex_count * 3`개 `f32`(4바이트 정렬)의 쓰기 가능 메모리여야 한다.
    /// - `inv_mass_ptr`는 `vertex_count`개 `f32`, `edges_ptr`는 `edge_count * 2`개 `u32`,
    ///   `rest_lengths_ptr`는 `edge_count`개 `f32`, `lambdas_ptr`는 `edge_count`개 `f32`의
    ///   유효 메모리여야 하며 쓰기 버퍼(`positions_ptr`, `lambdas_ptr`)는 다른 버퍼와 겹치지 않아야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn toonstudio_xpbd_cloth_distance_step(
        positions_ptr: *mut f32,
        inv_mass_ptr: *const f32,
        edges_ptr: *const u32,
        rest_lengths_ptr: *const f32,
        lambdas_ptr: *mut f32,
        vertex_count: u32,
        edge_count: u32,
        iterations: u32,
        compliance: f32,
        dt: f32,
    ) -> i32 {
        if positions_ptr.is_null() || inv_mass_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !(positions_ptr as usize).is_multiple_of(mem::align_of::<f32>())
            || !(inv_mass_ptr as usize).is_multiple_of(mem::align_of::<f32>())
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let v_count = vertex_count as usize;
        let e_count = edge_count as usize;
        if v_count == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        let Some(pos_len) = v_count.checked_mul(3) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(pos_bytes) = pos_len.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(mass_bytes) = v_count.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(edge_idx_len) = e_count.checked_mul(2) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(edge_bytes) = edge_idx_len.checked_mul(mem::size_of::<u32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(rest_bytes) = e_count.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };

        if !ffi_range_valid(positions_ptr as usize, pos_bytes)
            || !ffi_range_valid(inv_mass_ptr as usize, mass_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(
            positions_ptr as usize,
            pos_bytes,
            inv_mass_ptr as usize,
            mass_bytes,
        ) {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        if e_count > 0 {
            if edges_ptr.is_null()
                || rest_lengths_ptr.is_null()
                || lambdas_ptr.is_null()
                || !(edges_ptr as usize).is_multiple_of(mem::align_of::<u32>())
                || !(rest_lengths_ptr as usize).is_multiple_of(mem::align_of::<f32>())
                || !(lambdas_ptr as usize).is_multiple_of(mem::align_of::<f32>())
            {
                return FFI_ERR_NULL_OR_ALIAS;
            }
            if !ffi_range_valid(edges_ptr as usize, edge_bytes)
                || !ffi_range_valid(rest_lengths_ptr as usize, rest_bytes)
                || !ffi_range_valid(lambdas_ptr as usize, rest_bytes)
            {
                return FFI_ERR_OUT_OF_BOUNDS;
            }
            if ranges_overlap(
                positions_ptr as usize,
                pos_bytes,
                edges_ptr as usize,
                edge_bytes,
            ) || ranges_overlap(
                positions_ptr as usize,
                pos_bytes,
                rest_lengths_ptr as usize,
                rest_bytes,
            ) || ranges_overlap(
                lambdas_ptr as usize,
                rest_bytes,
                positions_ptr as usize,
                pos_bytes,
            ) || ranges_overlap(
                lambdas_ptr as usize,
                rest_bytes,
                inv_mass_ptr as usize,
                mass_bytes,
            ) || ranges_overlap(
                lambdas_ptr as usize,
                rest_bytes,
                edges_ptr as usize,
                edge_bytes,
            ) || ranges_overlap(
                lambdas_ptr as usize,
                rest_bytes,
                rest_lengths_ptr as usize,
                rest_bytes,
            ) {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }

        // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
        let positions = unsafe { slice::from_raw_parts_mut(positions_ptr, pos_len) };
        let inv_mass = unsafe { slice::from_raw_parts(inv_mass_ptr, v_count) };
        let edges = if e_count == 0 {
            &[]
        } else {
            // SAFETY: `e_count > 0`일 때 `edges_ptr`의 null/정렬/경계/비중첩을 검증했다.
            unsafe { slice::from_raw_parts(edges_ptr, edge_idx_len) }
        };
        let rest_lengths = if e_count == 0 {
            &[]
        } else {
            // SAFETY: `e_count > 0`일 때 `rest_lengths_ptr`의 null/정렬/경계/비중첩을 검증했다.
            unsafe { slice::from_raw_parts(rest_lengths_ptr, e_count) }
        };
        let lambdas = if e_count == 0 {
            &mut []
        } else {
            // SAFETY: `e_count > 0`일 때 `lambdas_ptr`의 null/정렬/경계/전 버퍼 비중첩을 검증했다.
            unsafe { slice::from_raw_parts_mut(lambdas_ptr, e_count) }
        };

        match xpbd_cloth_distance_step(
            positions,
            inv_mass,
            edges,
            rest_lengths,
            lambdas,
            v_count,
            e_count,
            iterations as usize,
            compliance,
            dt,
        ) {
            Ok(solved) => count_to_i32(solved),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 9. 2D 가변 점성 수채 모세관 확산·증발·커피링 역류 스텝 FFI 진입점.
    ///
    /// # Safety
    /// 모든 포인터는 4바이트 정렬된 유효 선형 메모리여야 하며, 출력 버퍼(`pigment_out_ptr`, `wetness_out_ptr`)는
    /// 입력 버퍼 및 서로 간에 겹치지 않아야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn toonstudio_wet_paper_capillary_step(
        pigment_in_ptr: *const f32,
        wetness_in_ptr: *const f32,
        paper_grain_ptr: *const f32,
        pigment_out_ptr: *mut f32,
        wetness_out_ptr: *mut f32,
        width: u32,
        height: u32,
        diffusion_rate: f32,
        evaporation_rate: f32,
        backrun_strength: f32,
    ) -> i32 {
        if pigment_in_ptr.is_null()
            || wetness_in_ptr.is_null()
            || paper_grain_ptr.is_null()
            || pigment_out_ptr.is_null()
            || wetness_out_ptr.is_null()
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let f32_align = mem::align_of::<f32>();
        if !(pigment_in_ptr as usize).is_multiple_of(f32_align)
            || !(wetness_in_ptr as usize).is_multiple_of(f32_align)
            || !(paper_grain_ptr as usize).is_multiple_of(f32_align)
            || !(pigment_out_ptr as usize).is_multiple_of(f32_align)
            || !(wetness_out_ptr as usize).is_multiple_of(f32_align)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if pixels == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        let Some(rgba_floats) = pixels.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(rgba_bytes) = rgba_floats.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(scalar_bytes) = pixels.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };

        let p_in = pigment_in_ptr as usize;
        let w_in = wetness_in_ptr as usize;
        let grain = paper_grain_ptr as usize;
        let p_out = pigment_out_ptr as usize;
        let w_out = wetness_out_ptr as usize;

        if !ffi_range_valid(p_in, rgba_bytes)
            || !ffi_range_valid(w_in, scalar_bytes)
            || !ffi_range_valid(grain, scalar_bytes)
            || !ffi_range_valid(p_out, rgba_bytes)
            || !ffi_range_valid(w_out, scalar_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(p_out, rgba_bytes, p_in, rgba_bytes)
            || ranges_overlap(p_out, rgba_bytes, w_in, scalar_bytes)
            || ranges_overlap(p_out, rgba_bytes, grain, scalar_bytes)
            || ranges_overlap(p_out, rgba_bytes, w_out, scalar_bytes)
            || ranges_overlap(w_out, scalar_bytes, p_in, rgba_bytes)
            || ranges_overlap(w_out, scalar_bytes, w_in, scalar_bytes)
            || ranges_overlap(w_out, scalar_bytes, grain, scalar_bytes)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
        let (pigment_in, wetness_in, paper_grain, pigment_out, wetness_out) = unsafe {
            (
                slice::from_raw_parts(pigment_in_ptr, rgba_floats),
                slice::from_raw_parts(wetness_in_ptr, pixels),
                slice::from_raw_parts(paper_grain_ptr, pixels),
                slice::from_raw_parts_mut(pigment_out_ptr, rgba_floats),
                slice::from_raw_parts_mut(wetness_out_ptr, pixels),
            )
        };

        match wet_paper_capillary_step(
            pigment_in,
            wetness_in,
            paper_grain,
            pigment_out,
            wetness_out,
            width as usize,
            height as usize,
            diffusion_rate,
            evaporation_rate,
            backrun_strength,
        ) {
            Ok(processed) => count_to_i32(processed),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 10. Photo-to-ToonStack 적응형 그림자 제거 및 선화 추출기 FFI 진입점.
    ///
    /// # Safety
    /// `src_rgba_ptr`, `dst_rgba_ptr`는 각각 `width * height * 4`바이트의 유효 비중첩 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn toonstudio_photo_sketch_extract_lines(
        src_rgba_ptr: *const u8,
        dst_rgba_ptr: *mut u8,
        width: u32,
        height: u32,
        radius: u32,
        sensitivity: f32,
        black_point: f32,
    ) -> i32 {
        if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(rgba_bytes) = pixels.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if pixels == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if !ffi_range_valid(src_rgba_ptr as usize, rgba_bytes)
            || !ffi_range_valid(dst_rgba_ptr as usize, rgba_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(
            src_rgba_ptr as usize,
            rgba_bytes,
            dst_rgba_ptr as usize,
            rgba_bytes,
        ) {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
        let (src_rgba, dst_rgba) = unsafe {
            (
                slice::from_raw_parts(src_rgba_ptr, rgba_bytes),
                slice::from_raw_parts_mut(dst_rgba_ptr, rgba_bytes),
            )
        };

        match photo_sketch_extract_lines(
            src_rgba,
            dst_rgba,
            width as usize,
            height as usize,
            radius as usize,
            sensitivity,
            black_point,
        ) {
            Ok(ink_pixels) => count_to_i32(ink_pixels),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 11. 실시간 펜-종이 마찰 Foley Biquad DSP 블록 FFI 진입점.
    ///
    /// # Safety
    /// - `out_ptr`는 `sample_count * channels`개 `f32`(4바이트 정렬)의 쓰기 가능 메모리여야 한다.
    /// - `state_ptr`는 8개 `f32`(32바이트, 4바이트 정렬)의 쓰기 가능 비중첩 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn toonstudio_foley_biquad_friction_block(
        out_ptr: *mut f32,
        state_ptr: *mut f32,
        sample_count: u32,
        channels: u32,
        stroke_speed: f32,
        pressure: f32,
        tilt_rad: f32,
        substrate_roughness: f32,
        sample_rate: f32,
    ) -> i32 {
        if out_ptr.is_null() || state_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let f32_align = mem::align_of::<f32>();
        if !(out_ptr as usize).is_multiple_of(f32_align)
            || !(state_ptr as usize).is_multiple_of(f32_align)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let frames = sample_count as usize;
        let ch = channels as usize;
        if frames == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if frames > FOLEY_MAX_SAMPLES || (ch != 1 && ch != 2) {
            return FFI_ERR_INVALID_PARAMETER;
        }
        let Some(out_floats) = frames.checked_mul(ch) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(out_bytes) = out_floats.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let state_bytes = FOLEY_STATE_LEN * mem::size_of::<f32>();

        if !ffi_range_valid(out_ptr as usize, out_bytes)
            || !ffi_range_valid(state_ptr as usize, state_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(
            out_ptr as usize,
            out_bytes,
            state_ptr as usize,
            state_bytes,
        ) {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null/정렬/범위/비중첩을 위에서 검증했다.
        let (out, state) = unsafe {
            (
                slice::from_raw_parts_mut(out_ptr, out_floats),
                slice::from_raw_parts_mut(state_ptr, FOLEY_STATE_LEN),
            )
        };

        match foley_biquad_friction_block(
            out,
            state,
            frames,
            ch,
            stroke_speed,
            pressure,
            tilt_rad,
            substrate_roughness,
            sample_rate,
        ) {
            Ok(rendered) => count_to_i32(rendered),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 12. 고정소수점 SIMD 프리멀티플라이드 RGBA8 레이어 합성 FFI 진입점.
    ///
    /// # Safety
    /// `dst_rgba_ptr`와 `src_rgba_ptr`는 각각 `pixel_count * 4`바이트의 유효 비중첩 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn toonstudio_composite_rgba_fixed_simd(
        dst_rgba_ptr: *mut u8,
        src_rgba_ptr: *const u8,
        pixel_count: u32,
        blend_mode: u32,
        opacity_u8: u32,
    ) -> i32 {
        if dst_rgba_ptr.is_null() || src_rgba_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(mode) = FastBlendMode::from_u32(blend_mode) else {
            return FFI_ERR_INVALID_PARAMETER;
        };
        if opacity_u8 > 255 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        let Some(byte_len) = (pixel_count as usize).checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if byte_len == 0 {
            return 0;
        }
        if !ffi_range_valid(dst_rgba_ptr as usize, byte_len)
            || !ffi_range_valid(src_rgba_ptr as usize, byte_len)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(dst_rgba_ptr as usize, byte_len, src_rgba_ptr as usize, byte_len) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
        let (dst, src) = unsafe {
            (
                slice::from_raw_parts_mut(dst_rgba_ptr, byte_len),
                slice::from_raw_parts(src_rgba_ptr, byte_len),
            )
        };
        match composite_rgba_fixed_simd(dst, src, mode, opacity_u8 as u8) {
            Ok(n) => count_to_i32(n),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 13. Zero-GC 방사형 소프트 브러시 스탬프 SIMD FFI 진입점.
    ///
    /// # Safety
    /// `canvas_ptr`는 `width * height * 4`바이트의 유효 쓰기 가능 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn toonstudio_stamp_soft_dab_rgba_simd(
        canvas_ptr: *mut u8,
        width: u32,
        height: u32,
        cx: f32,
        cy: f32,
        radius_px: f32,
        hardness: f32,
        rgba_packed: u32,
    ) -> i32 {
        if canvas_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(byte_len) = (width as usize)
            .checked_mul(height as usize)
            .and_then(|p| p.checked_mul(4))
        else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if byte_len == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if !ffi_range_valid(canvas_ptr as usize, byte_len) {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        // SAFETY: null/오버플로/선형 메모리 경계를 위에서 검증했다.
        let canvas = unsafe { slice::from_raw_parts_mut(canvas_ptr, byte_len) };
        match stamp_soft_dab_rgba_simd(
            canvas,
            width,
            height,
            cx,
            cy,
            radius_px,
            hardness,
            rgba_packed.to_le_bytes(),
        ) {
            Ok(n) => count_to_i32(n),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 14. Zero-GC 4-와이드 SIMD Catmull-Rom 배치 평가 FFI 진입점.
    ///
    /// # Safety
    /// `control_xy_ptr`는 `point_count * 2`개 `f32`, `out_xy_ptr`는
    /// `((point_count - 1) * steps_per_segment + 1) * 2`개 `f32`의 정렬 비중첩 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn toonstudio_eval_catmull_rom_batch_simd(
        control_xy_ptr: *const f32,
        point_count: u32,
        steps_per_segment: u32,
        out_xy_ptr: *mut f32,
    ) -> i32 {
        if control_xy_ptr.is_null() || out_xy_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let align = mem::align_of::<f32>();
        if !(control_xy_ptr as usize).is_multiple_of(align)
            || !(out_xy_ptr as usize).is_multiple_of(align)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let pts = point_count as usize;
        let steps = steps_per_segment as usize;
        if pts < 2 || steps == 0 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        let Some(in_len) = pts.checked_mul(2) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(out_pts) = (pts - 1).checked_mul(steps).and_then(|n| n.checked_add(1)) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(out_len) = out_pts.checked_mul(2) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(in_bytes) = in_len.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(out_bytes) = out_len.checked_mul(mem::size_of::<f32>()) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if !ffi_range_valid(control_xy_ptr as usize, in_bytes)
            || !ffi_range_valid(out_xy_ptr as usize, out_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(control_xy_ptr as usize, in_bytes, out_xy_ptr as usize, out_bytes) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
        let (control, out) = unsafe {
            (
                slice::from_raw_parts(control_xy_ptr, in_len),
                slice::from_raw_parts_mut(out_xy_ptr, out_len),
            )
        };
        match eval_catmull_rom_batch_simd(control, steps_per_segment, out) {
            Ok(n) => count_to_i32(n),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 15. 3D TRS·쿼터니언 배치 스키닝 행렬 + 15축 SAT OBB 겹침 검사.
    #[no_mangle]
    pub unsafe extern "C" fn toonstudio_batch_trs_obb_3d(
        trs_ptr: *mut f32,
        half_extents_ptr: *const f32,
        count: u32,
        snap_ground: u32,
        out_mats_ptr: *mut f32,
        out_overlap_flags_ptr: *mut u32,
    ) -> i32 {
        let n = count as usize;
        if n == 0 {
            return 0;
        }
        if trs_ptr.is_null() || half_extents_ptr.is_null() || out_mats_ptr.is_null() || out_overlap_flags_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(trs_len) = n.checked_mul(TRS_3D_STRIDE) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(he_len) = n.checked_mul(HALF_EXT_3D_STRIDE) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(mats_len) = n.checked_mul(MAT4_3D_STRIDE) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if !ffi_range_valid(trs_ptr as usize, trs_len * 4)
            || !ffi_range_valid(half_extents_ptr as usize, he_len * 4)
            || !ffi_range_valid(out_mats_ptr as usize, mats_len * 4)
            || !ffi_range_valid(out_overlap_flags_ptr as usize, n * 4)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(trs_ptr as usize, trs_len * 4, out_mats_ptr as usize, mats_len * 4) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let (trs, he, mats, flags) = unsafe {
            (
                slice::from_raw_parts_mut(trs_ptr, trs_len),
                slice::from_raw_parts(half_extents_ptr, he_len),
                slice::from_raw_parts_mut(out_mats_ptr, mats_len),
                slice::from_raw_parts_mut(out_overlap_flags_ptr, n),
            )
        };
        match batch_trs_obb_3d(trs, he, n, snap_ground != 0, mats, flags) {
            Ok(overlaps) => count_to_i32(overlaps),
            Err(PoolSpatialError::InvalidParameter) => FFI_ERR_INVALID_PARAMETER,
            Err(PoolSpatialError::BufferLengthMismatch) => FFI_ERR_INVALID_DIMENSIONS,
        }
    }

    /// 16. 2D 공간 해시 버킷 히트 테스트 (Zero-HashMap 정렬 결과 반환).
    #[no_mangle]
    pub unsafe extern "C" fn toonstudio_spatial_hash_hit_test_2d(
        points_xy_ptr: *const f32,
        point_count: u32,
        qx: f32,
        qy: f32,
        radius: f32,
        cell_size: f32,
        out_indices_ptr: *mut u32,
        max_out: u32,
    ) -> i32 {
        let n = point_count as usize;
        let cap = max_out as usize;
        if n == 0 || cap == 0 {
            return 0;
        }
        if points_xy_ptr.is_null() || out_indices_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(in_len) = n.checked_mul(2) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if !ffi_range_valid(points_xy_ptr as usize, in_len * 4)
            || !ffi_range_valid(out_indices_ptr as usize, cap * 4)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        let (pts, out) = unsafe {
            (
                slice::from_raw_parts(points_xy_ptr, in_len),
                slice::from_raw_parts_mut(out_indices_ptr, cap),
            )
        };
        match spatial_hash_hit_test_2d(pts, n, qx, qy, radius, cell_size, out) {
            Ok(hits) => count_to_i32(hits),
            Err(PoolSpatialError::InvalidParameter) => FFI_ERR_INVALID_PARAMETER,
            Err(PoolSpatialError::BufferLengthMismatch) => FFI_ERR_INVALID_DIMENSIONS,
        }
    }

    /// 17. Slice-by-8 IEEE 802.3 CRC32 (zlib/PNG/ZIP 호환).
    #[no_mangle]
    pub unsafe extern "C" fn wasm_crc32_ieee_u8(
        data_ptr: *const u8,
        byte_len: u32,
        seed_crc: u32,
    ) -> u32 {
        let len = byte_len as usize;
        if len == 0 {
            return seed_crc;
        }
        if data_ptr.is_null() || !ffi_range_valid(data_ptr as usize, len) {
            return 0;
        }
        let data = unsafe { slice::from_raw_parts(data_ptr, len) };
        crc32_ieee_u8(data, seed_crc)
    }

    /// 18. RFC 2083 PNG 스캔라인 5종 필터 역해제 (None/Sub/Up/Average/Paeth).
    #[no_mangle]
    pub unsafe extern "C" fn wasm_png_unfilter_scanlines_u8(
        scanlines_ptr: *const u8,
        out_ptr: *mut u8,
        width: u32,
        height: u32,
        bpp: u32,
    ) -> i32 {
        if width == 0 || height == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if bpp == 0 || bpp > 16 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if scanlines_ptr.is_null() || out_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(row_bytes) = (width as usize).checked_mul(bpp as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(in_stride) = row_bytes.checked_add(1) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(in_len) = in_stride.checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(out_len) = row_bytes.checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if !ffi_range_valid(scanlines_ptr as usize, in_len)
            || !ffi_range_valid(out_ptr as usize, out_len)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(scanlines_ptr as usize, in_len, out_ptr as usize, out_len) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let (scanlines, out) = unsafe {
            (
                slice::from_raw_parts(scanlines_ptr, in_len),
                slice::from_raw_parts_mut(out_ptr, out_len),
            )
        };
        match png_unfilter_scanlines_u8(scanlines, out, width, height, bpp) {
            Ok(written) => count_to_i32(written),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 19. 8x8 슬라이딩 윈도우 기반 Rec.709 YCbCr SSIM + 평균 휘도차 + 최대 채널차 측정.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_ycbcr_ssim_windowed_f32(
        rgba_a_ptr: *const u8,
        rgba_b_ptr: *const u8,
        width: u32,
        height: u32,
        out_metrics_ptr: *mut f32,
    ) -> i32 {
        if width == 0 || height == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if rgba_a_ptr.is_null()
            || rgba_b_ptr.is_null()
            || out_metrics_ptr.is_null()
            || (out_metrics_ptr as usize) % core::mem::align_of::<f32>() != 0
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixel_count) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(rgba_bytes) = pixel_count.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if !ffi_range_valid(rgba_a_ptr as usize, rgba_bytes)
            || !ffi_range_valid(rgba_b_ptr as usize, rgba_bytes)
            || !ffi_range_valid(out_metrics_ptr as usize, 12)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(rgba_a_ptr as usize, rgba_bytes, out_metrics_ptr as usize, 12)
            || ranges_overlap(rgba_b_ptr as usize, rgba_bytes, out_metrics_ptr as usize, 12)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let (a, b, metrics_slice) = unsafe {
            (
                slice::from_raw_parts(rgba_a_ptr, rgba_bytes),
                slice::from_raw_parts(rgba_b_ptr, rgba_bytes),
                slice::from_raw_parts_mut(out_metrics_ptr, 3),
            )
        };
        let mut metrics = [0.0f32; 3];
        match ycbcr_ssim_windowed_f32(a, b, width, height, &mut metrics) {
            Ok(windows) => {
                metrics_slice.copy_from_slice(&metrics);
                count_to_i32(windows)
            }
            Err(err) => map_kernel_error(err),
        }
    }

    /// 20. 마스크 제외 2D 패치 SSD 최적 정합 좌표 탐색 (내용 인식 채우기 / 말풍선 지우기).
    #[no_mangle]
    pub unsafe extern "C" fn wasm_tile_ssd_inpaint_match_rgba(
        rgba_ptr: *const u8,
        mask_ptr: *const u8,
        width: u32,
        height: u32,
        target_x: u32,
        target_y: u32,
        patch_r: u32,
        search_r: u32,
        out_xy_ptr: *mut i32,
    ) -> i32 {
        if width == 0 || height == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if rgba_ptr.is_null()
            || mask_ptr.is_null()
            || out_xy_ptr.is_null()
            || (out_xy_ptr as usize) % core::mem::align_of::<i32>() != 0
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixel_count) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(rgba_bytes) = pixel_count.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if !ffi_range_valid(rgba_ptr as usize, rgba_bytes)
            || !ffi_range_valid(mask_ptr as usize, pixel_count)
            || !ffi_range_valid(out_xy_ptr as usize, 8)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(rgba_ptr as usize, rgba_bytes, out_xy_ptr as usize, 8)
            || ranges_overlap(mask_ptr as usize, pixel_count, out_xy_ptr as usize, 8)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let (rgba, mask, out_slice) = unsafe {
            (
                slice::from_raw_parts(rgba_ptr, rgba_bytes),
                slice::from_raw_parts(mask_ptr, pixel_count),
                slice::from_raw_parts_mut(out_xy_ptr, 2),
            )
        };
        let mut out_xy = [-1i32; 2];
        match tile_ssd_inpaint_match_rgba(
            rgba, mask, width, height, target_x, target_y, patch_r, search_r, &mut out_xy,
        ) {
            Ok(hit) => {
                out_slice.copy_from_slice(&out_xy);
                hit
            }
            Err(err) => map_kernel_error(err),
        }
    }

    /// 15. FidelityFX RCAS 스타일 타일 엣지 샤프닝 FFI 진입점.
    ///
    /// # Safety
    /// `src_rgba_ptr`와 `dst_rgba_ptr`는 각각 `width * height * 4`바이트의 비중첩 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn toonstudio_rcas_sharpen_tile_rgba(
        src_rgba_ptr: *const u8,
        dst_rgba_ptr: *mut u8,
        width: u32,
        height: u32,
        sharpness: f32,
    ) -> i32 {
        if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize).checked_mul(height as usize) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(byte_len) = pixels.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        if byte_len == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if !ffi_range_valid(src_rgba_ptr as usize, byte_len)
            || !ffi_range_valid(dst_rgba_ptr as usize, byte_len)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(src_rgba_ptr as usize, byte_len, dst_rgba_ptr as usize, byte_len) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null/오버플로/선형 메모리 경계/비중첩을 검증했다.
        let (src, dst) = unsafe {
            (
                slice::from_raw_parts(src_rgba_ptr, byte_len),
                slice::from_raw_parts_mut(dst_rgba_ptr, byte_len),
            )
        };
        match rcas_sharpen_tile_rgba_simd(src, dst, width, height, sharpness) {
            Ok(n) => count_to_i32(n),
            Err(err) => map_kernel_error(err),
        }
    }
}

#[cfg(test)]
mod extended_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    #[test]
    fn meijster_edt2d_matches_brute_force_exact_sq_dist() {
        let w = 19u32;
        let h = 15u32;
        let mut mask = vec![0u8; (w * h) as usize];
        mask[3 * (w as usize) + 4] = 1;
        mask[11 * (w as usize) + 14] = 255;
        mask[7 * (w as usize) + 2] = 1;

        let mut edt = vec![0.0f32; (w * h) as usize];
        let count = meijster_edt2d_sq_f32(&mask, w, h, &mut edt).expect("edt ok");
        assert_eq!(count, (w * h) as usize);

        for y in 0..h as i32 {
            for x in 0..w as i32 {
                let mut best = i32::MAX;
                for oy in 0..h as i32 {
                    for ox in 0..w as i32 {
                        if mask[(oy * (w as i32) + ox) as usize] != 0 {
                            let d2 = (x - ox) * (x - ox) + (y - oy) * (y - oy);
                            if d2 < best {
                                best = d2;
                            }
                        }
                    }
                }
                assert_eq!(edt[(y * (w as i32) + x) as usize], best as f32);
            }
        }
    }

    #[test]
    fn sdf_gap_close_seals_gap_and_traps_1px_halo() {
        let w = 64u32;
        let h = 64u32;
        let mut lineart = vec![0u8; (w * h) as usize];
        // (12..=51, 12..=51) 사각 테두리 + 오른쪽 변 중앙에 6px 틈새(y=29..34)
        for x in 12..=51 {
            lineart[12 * 64 + x] = 255;
            lineart[51 * 64 + x] = 255;
        }
        for y in 12..=51 {
            lineart[y * 64 + 12] = 255;
            if !(29..=34).contains(&y) {
                lineart[y * 64 + 51] = 255;
            }
        }

        let mut dist_sq = vec![0.0f32; (w * h) as usize];
        meijster_edt2d_sq_f32(&lineart, w, h, &mut dist_sq).expect("edt ok");

        let mut out_closed = vec![0u8; (w * h) as usize];
        let filled = sdf_gap_close_flood_fill_u8(&lineart, &dist_sq, w, h, 30, 30, 4.0, &mut out_closed)
            .expect("sdf fill ok");
        assert!(filled > 1000);
        // 외부 코너(2, 2)로 누출되지 않아야 한다.
        assert_eq!(out_closed[2 * 64 + 2], 0);
        // 내부(30, 30)는 본체 채색(1), 내벽 선화(12, 30)는 1px 트래핑(2)이어야 한다.
        assert_eq!(out_closed[30 * 64 + 30], 1);
        assert_eq!(out_closed[30 * 64 + 12], 2);
    }

    #[test]
    fn pack_bc1_tile_packs_exact_64bit_blocks() {
        let w = 16u32;
        let h = 16u32;
        let mut rgba = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let off = ((y * w + x) * 4) as usize;
                rgba[off] = (x * 16) as u8;
                rgba[off + 1] = (y * 16) as u8;
                rgba[off + 2] = ((x + y) * 8) as u8;
                rgba[off + 3] = 255;
            }
        }
        let mut bc1 = vec![0u8; ((w / 4) * (h / 4) * 8) as usize];
        let blocks = pack_bc1_tile_rgba_to_64bit(&rgba, w, h, &mut bc1).expect("bc1 ok");
        assert_eq!(blocks, 16);
        assert!(bc1.iter().any(|&b| b != 0));
    }

    #[test]
    fn oil_bristle_stamp_accumulates_pickup_and_decay() {
        let w = 64u32;
        let h = 64u32;
        let mut canvas = vec![0u8; (w * h * 4) as usize];
        // 좌측 절반에 노란 밑색 배치
        for y in 0..h {
            for x in 0..32 {
                let off = ((y * w + x) * 4) as usize;
                canvas[off] = 240;
                canvas[off + 1] = 200;
                canvas[off + 2] = 40;
                canvas[off + 3] = 255;
            }
        }
        let stamps = [
            16.0f32, 32.0, 8.0, 0.9,
            24.0, 32.0, 8.0, 0.9,
            36.0, 32.0, 8.0, 0.9,
            46.0, 32.0, 8.0, 0.9,
        ];
        let blended = oil_bristle_stamp_accumulate_rgba(
            &mut canvas,
            w,
            h,
            &stamps,
            OilBristleConfig {
                brush_r: 30,
                brush_g: 80,
                brush_b: 220,
                brush_a: 220,
                pickup_q8: 160,
                wetness_q8: 240,
                decay_q8: 230,
                hardness_q8: 140,
                bristle_count: 6,
            },
        )
        .expect("oil ok");
        assert!(blended > 200);
        // 우측 빈 영역(46, 32)에 노란색 픽업이 섞여 R/G가 원색(30, 80)보다 올라가 있어야 한다.
        let probe = (32 * 64 + 46) * 4;
        assert!(canvas[probe + 3] > 0);
        assert!(canvas[probe] > 35);
    }

    #[test]
    fn exp_neg_f32_matches_std_exp_within_tight_tolerance() {
        for i in 0..=800 {
            let x = (i as f32) * 0.1;
            let approx = extra_kernels::exp_neg_f32(x);
            let exact = (-x).exp();
            let err = (approx - exact).abs();
            let rel = if exact > 1e-30 { err / exact } else { err };
            assert!(
                rel < 1e-5,
                "x={x}: approx={approx}, exact={exact}, rel={rel}"
            );
        }
        assert_eq!(extra_kernels::exp_neg_f32(0.0), 1.0);
        assert_eq!(extra_kernels::exp_neg_f32(-5.0), 1.0);
        assert_eq!(extra_kernels::exp_neg_f32(100.0), 0.0);
        assert_eq!(extra_kernels::exp_neg_f32(f32::NAN), 0.0);
    }

    #[test]
    fn atrous_denoise_smooths_flat_noise_while_preserving_crisp_ink_edge() {
        let w = 32usize;
        let h = 32usize;
        let mut src = vec![0u8; w * h * 4];
        // 좌측 절반(x < 16): 밝은 종이(240 ± 노이즈 14), 우측 절반(x >= 16): 어두운 잉크(20 ± 노이즈 6)
        for y in 0..h {
            for x in 0..w {
                let off = (y * w + x) * 4;
                let checker = if (x + y) % 2 == 0 { 1i32 } else { -1i32 };
                if x < 16 {
                    let v = (240 + checker * 14).clamp(0, 255) as u8;
                    src[off] = v;
                    src[off + 1] = v;
                    src[off + 2] = v;
                    src[off + 3] = 255;
                } else {
                    let v = (20 + checker * 6).clamp(0, 255) as u8;
                    src[off] = v;
                    src[off + 1] = v;
                    src[off + 2] = v;
                    src[off + 3] = 255;
                }
            }
        }

        let mut dst = vec![0u8; src.len()];
        let processed = atrous_denoise_step_rgba(&src, &mut dst, w, h, 1, 28.0, 1.8)
            .expect("atrous ok");
        assert_eq!(processed, w * h);

        // 평탄 노이즈 영역(x=4..12, y=4..28)의 분산이 현저히 감소해야 한다.
        let mut src_abs_err = 0i32;
        let mut dst_abs_err = 0i32;
        for y in 4..28 {
            for x in 4..12 {
                let off = (y * w + x) * 4;
                src_abs_err += (i32::from(src[off]) - 240).abs();
                dst_abs_err += (i32::from(dst[off]) - 240).abs();
            }
        }
        assert!(
            dst_abs_err * 3 < src_abs_err,
            "noise not smoothed enough: src={src_abs_err}, dst={dst_abs_err}"
        );

        // 잉크 경계(x=15 밝은 쪽 vs x=16 어두운 쪽)는 색 번짐 없이 선명하게 유지되어야 한다.
        for y in 4..28 {
            let bright_edge = dst[(y * w + 15) * 4];
            let dark_edge = dst[(y * w + 16) * 4];
            assert!(bright_edge >= 230, "bright edge bled at y={y}: {bright_edge}");
            assert!(dark_edge <= 30, "dark edge bled at y={y}: {dark_edge}");
        }
    }

    #[test]
    fn atrous_denoise_multi_octave_step_size_is_safe_and_validates_params() {
        let mut src = vec![128u8; 8 * 8 * 4];
        let mut dst = vec![0u8; src.len()];
        assert_eq!(
            atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 4, 20.0, 2.0),
            Ok(64)
        );
        // 단색 버퍼는 그대로 보존되어야 한다.
        assert_eq!(dst, src);

        assert_eq!(
            atrous_denoise_step_rgba(&src, &mut dst, 0, 8, 1, 20.0, 2.0),
            Err(FastKernelError::InvalidDimensions)
        );
        assert_eq!(
            atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 0, 20.0, 2.0),
            Err(FastKernelError::InvalidParameter)
        );
        assert_eq!(
            atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 1, -1.0, 2.0),
            Err(FastKernelError::InvalidParameter)
        );
        assert_eq!(
            atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 1, 20.0, f32::NAN),
            Err(FastKernelError::InvalidParameter)
        );
        src.pop();
        assert_eq!(
            atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 1, 20.0, 2.0),
            Err(FastKernelError::BufferLengthMismatch)
        );
    }

    #[test]
    fn hairline_dark_ridge_preserves_faint_4_orientation_hairlines_and_blocks_parallel_fusion() {
        let w = 48usize;
        let h = 48usize;
        let mut gray = vec![255u8; w * h];

        // 1) 수평 0° 희미한 안티앨리어싱 세선 2가닥 (y=8, y=10, 밝기 178, 사이 골짜기 y=9 밝기 215)
        for x in 4..44 {
            gray[8 * w + x] = 178;
            gray[9 * w + x] = 215;
            gray[10 * w + x] = 178;
        }
        // 2) 수직 90° 희미한 세선 (x=8, y=18..42, 밝기 196)
        for y in 18..42 {
            gray[y * w + 8] = 196;
        }
        // 3) 대각선 45° 세선 (밝기 185)
        for t in 0..16 {
            gray[(18 + t) * w + (16 + t)] = 185;
        }
        // 4) 대각선 135° 세선 (밝기 192)
        for t in 0..16 {
            gray[(36 - t) * w + (28 + t)] = 192;
        }
        // 5) 고립 1px 먼지 점 (x=42, y=42, 밝기 165) — 잉크로 승격되면 안 된다.
        gray[42 * w + 42] = 165;

        let mut bits = vec![0u8; w * h];
        let ink_count = hairline_dark_ridge_binarize_u8(&gray, &mut bits, w, h, 128, 20)
            .expect("hairline ok");
        assert!(ink_count >= 100);

        // 평행 수평선 두 가닥은 100% 생존하되, 중간 골짜기(y=9)는 단 1px도 유착되지 않아야 한다.
        for x in 6..42 {
            assert_eq!(bits[8 * w + x], 1, "top parallel strand dropped at x={x}");
            assert_eq!(bits[9 * w + x], 0, "parallel strands fused at x={x}");
            assert_eq!(bits[10 * w + x], 1, "bottom parallel strand dropped at x={x}");
        }
        // 수직 90° 희미한 세선(196) 생존
        for y in 20..40 {
            assert_eq!(bits[y * w + 8], 1, "vertical hairline dropped at y={y}");
        }
        // 대각선 45° · 135° 희미한 세선 생존
        for t in 2..14 {
            assert_eq!(bits[(18 + t) * w + (16 + t)], 1, "45deg hairline dropped at t={t}");
            assert_eq!(bits[(36 - t) * w + (28 + t)], 1, "135deg hairline dropped at t={t}");
        }
        // 고립 1px 먼지는 억제되어야 한다.
        assert_eq!(bits[42 * w + 42], 0);
    }

    #[test]
    fn hairline_dark_ridge_handles_shaded_paper_uniform_gray_and_errors() {
        let w = 24usize;
        let h = 24usize;
        // 1) 균일한 중간 회색(160) 배경은 전역 임계(128) 위에서 잉크 0픽셀이어야 한다.
        let uniform = vec![160u8; w * h];
        let mut bits = vec![1u8; w * h];
        let ink = hairline_dark_ridge_binarize_u8(&uniform, &mut bits, w, h, 128, 20)
            .expect("uniform ok");
        assert_eq!(ink, 0);
        assert!(bits.iter().all(|&b| b == 0));

        // 2) 어두운 음영 종이(186) 위 2px 굵기 펜선(138): 전역 128 초과지만 국소 대비로 복구되어야 한다.
        let mut shaded = vec![186u8; w * h];
        for x in 4..20 {
            shaded[10 * w + x] = 138;
            shaded[11 * w + x] = 138;
        }
        let ink_shaded = hairline_dark_ridge_binarize_u8(&shaded, &mut bits, w, h, 128, 20)
            .expect("shaded ok");
        assert!(ink_shaded >= 24);
        assert_eq!(bits[10 * w + 12], 1);
        assert_eq!(bits[11 * w + 12], 1);
        assert_eq!(bits[2 * w + 2], 0);

        // 3) 파라미터/버퍼 오류 검증
        assert_eq!(
            hairline_dark_ridge_binarize_u8(&shaded, &mut bits, 0, h, 128, 20),
            Err(FastKernelError::InvalidDimensions)
        );
        assert_eq!(
            hairline_dark_ridge_binarize_u8(&shaded, &mut bits, w, h, 128, 0),
            Err(FastKernelError::InvalidParameter)
        );
        assert_eq!(
            hairline_dark_ridge_binarize_u8(&shaded[..10], &mut bits, w, h, 128, 20),
            Err(FastKernelError::BufferLengthMismatch)
        );
    }

    #[test]
    fn subink_antibleed_diagonal_edge_and_radius_zero_and_errors() {
        let w = 8usize;
        let h = 8usize;
        let mut ink = vec![0u8; w * h];
        let mut labels_in = vec![0u8; w * h];
        labels_in[2 * w + 2] = 4;
        // 대각선 인접 반투명 잉크 픽셀 (3, 3)만 잉크가 있고 직교 이웃은 비할당
        ink[3 * w + 3] = 64;
        let mut labels_out = vec![0u8; w * h];

        // max_radius=0이면 원본만 복사하고 확장 수 0 반환
        assert_eq!(
            subink_antibleed_dilate_u8(&ink, &labels_in, &mut labels_out, w, h, 16, 0),
            Ok(0)
        );
        assert_eq!(labels_out, labels_in);

        // max_radius=1이면 대각선 반투명 잉크(3,3)가 4로 채워짐
        assert_eq!(
            subink_antibleed_dilate_u8(&ink, &labels_in, &mut labels_out, w, h, 16, 1),
            Ok(1)
        );
        assert_eq!(labels_out[3 * w + 3], 4);
        assert_eq!(labels_out[4 * w + 4], 0);

        assert_eq!(
            subink_antibleed_dilate_u8(&ink, &labels_in, &mut labels_out, w, h, 0, 1),
            Err(FastKernelError::InvalidParameter)
        );
        assert_eq!(
            subink_antibleed_dilate_u8(&ink[..4], &labels_in, &mut labels_out, w, h, 16, 1),
            Err(FastKernelError::BufferLengthMismatch)
        );
    }

    #[test]
    fn subink_antibleed_dilates_under_ink_with_depth_priority_and_zero_cross_bleed() {
        let w = 24usize;
        let h = 16usize;
        let mut ink = vec![0u8; w * h];
        let mut labels_in = vec![0u8; w * h];

        // x=0..9: 영역 1 (배경 피부), x=10..12: 3px 잉크 선(AA 80 | 불투명 255 | AA 80),
        // x=13..18: 영역 3 (전경 머리카락), x=19: 불투명 잉크 240, x=20..23: 미할당 비선화 배경(0)
        for y in 0..h {
            for x in 0..w {
                let idx = y * w + x;
                if x <= 9 {
                    labels_in[idx] = 1;
                } else if x == 10 || x == 12 {
                    ink[idx] = 80;
                } else if x == 11 {
                    ink[idx] = 255;
                } else if (13..=18).contains(&x) {
                    labels_in[idx] = 3;
                } else if x == 19 {
                    ink[idx] = 240;
                }
            }
        }

        let mut labels_out = vec![0u8; w * h];
        let filled = subink_antibleed_dilate_u8(&ink, &labels_in, &mut labels_out, w, h, 16, 4)
            .expect("antibleed ok");
        assert_eq!(filled, h * 4); // x=10, 11, 12, 19 총 4열

        for y in 0..h {
            // 기존 열린 코어 영역(0..=9, 13..=18)은 100% 무변조
            for x in 0..=9 {
                assert_eq!(labels_out[y * w + x], 1);
            }
            for x in 13..=18 {
                assert_eq!(labels_out[y * w + x], 3);
            }
            // 좌측 AA 가장자리(x=10)는 영역 1, 우측 AA 가장자리(x=12)는 영역 3 -> 교차 번짐 0
            assert_eq!(labels_out[y * w + 10], 1);
            assert_eq!(labels_out[y * w + 12], 3);
            // 중앙 불투명 잉크(x=11)는 2단계에서 1 vs 3 경합 -> 전경 깊이 우선(3) 승리
            assert_eq!(labels_out[y * w + 11], 3);
            // 우측 잉크(x=19)는 영역 3으로 채워지되, 그 너머 비선화 영역(x=20..23)으로는 절대 누출 0건
            assert_eq!(labels_out[y * w + 19], 3);
            for x in 20..w {
                assert_eq!(labels_out[y * w + x], 0, "leaked past ink at x={x}, y={y}");
            }
        }
    }

    #[test]
    #[allow(unsafe_code)]
    fn ffi_ext_entrypoints_enforce_null_alias_and_bounds_safety() {
        assert_eq!(wasm_ffi::wasm_fast_kernels_capabilities(), 0x0F);
        assert_eq!(wasm_ffi::wasm_fast_kernels_ext_capabilities(), 0x07);

        let mut buf_a = vec![100u8; 4 * 4 * 4];
        let mut buf_b = vec![0u8; 4 * 4 * 4];

        // null 포인터 및 별칭(overlap) 거부
        unsafe {
            assert_eq!(
                wasm_ffi::wasm_atrous_denoise_step_rgba(
                    core::ptr::null(),
                    buf_b.as_mut_ptr(),
                    4,
                    4,
                    1,
                    20.0,
                    1.5
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            assert_eq!(
                wasm_ffi::wasm_atrous_denoise_step_rgba(
                    buf_a.as_ptr(),
                    buf_a.as_mut_ptr(),
                    4,
                    4,
                    1,
                    20.0,
                    1.5
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            assert_eq!(
                wasm_ffi::wasm_atrous_denoise_step_rgba(
                    buf_a.as_ptr(),
                    buf_b.as_mut_ptr(),
                    4,
                    4,
                    1,
                    20.0,
                    1.5
                ),
                16
            );

            let mut gray = vec![255u8; 16];
            let mut bits = vec![0u8; 16];
            assert_eq!(
                wasm_ffi::wasm_hairline_dark_ridge_binarize_u8(
                    gray.as_ptr(),
                    gray.as_mut_ptr(),
                    4,
                    4,
                    128,
                    20
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            assert_eq!(
                wasm_ffi::wasm_hairline_dark_ridge_binarize_u8(
                    gray.as_ptr(),
                    bits.as_mut_ptr(),
                    4,
                    4,
                    256,
                    20
                ),
                FFI_ERR_INVALID_PARAMETER
            );
            assert_eq!(
                wasm_ffi::wasm_hairline_dark_ridge_binarize_u8(
                    gray.as_ptr(),
                    bits.as_mut_ptr(),
                    4,
                    4,
                    128,
                    0
                ),
                FFI_ERR_INVALID_PARAMETER
            );
            gray[5] = 40;
            assert_eq!(
                wasm_ffi::wasm_hairline_dark_ridge_binarize_u8(
                    gray.as_ptr(),
                    bits.as_mut_ptr(),
                    4,
                    4,
                    128,
                    20
                ),
                1
            );

            let ink = vec![200u8; 16];
            let mut labels_in = vec![0u8; 16];
            labels_in[0] = 2;
            let mut labels_out = vec![0u8; 16];
            assert_eq!(
                wasm_ffi::wasm_subink_antibleed_dilate_u8(
                    ink.as_ptr(),
                    labels_in.as_ptr(),
                    labels_in.as_mut_ptr(),
                    4,
                    4,
                    16,
                    2
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            assert_eq!(
                wasm_ffi::wasm_subink_antibleed_dilate_u8(
                    ink.as_ptr(),
                    labels_in.as_ptr(),
                    labels_out.as_mut_ptr(),
                    4,
                    4,
                    0,
                    2
                ),
                FFI_ERR_INVALID_PARAMETER
            );
            assert_eq!(
                wasm_ffi::wasm_subink_antibleed_dilate_u8(
                    ink.as_ptr(),
                    labels_in.as_ptr(),
                    labels_out.as_mut_ptr(),
                    4,
                    4,
                    256,
                    2
                ),
                FFI_ERR_INVALID_PARAMETER
            );
            assert!(
                wasm_ffi::wasm_subink_antibleed_dilate_u8(
                    ink.as_ptr(),
                    labels_in.as_ptr(),
                    labels_out.as_mut_ptr(),
                    4,
                    4,
                    16,
                    2
                ) > 0
            );
        }
    }

    #[test]
    fn fable52_ffi_range_and_overlap_guards_reject_overflow_and_isize_max() {
        // 포인터 덧셈 랩어라운드는 겹침(true) 및 범위 초과(false)로 Fail-Closed 차단해야 한다.
        assert!(ranges_overlap(usize::MAX - 8, 16, 0, 16));
        assert!(ranges_overlap(0, 16, usize::MAX - 8, 16));
        assert!(!ffi_range_valid(usize::MAX - 8, 16));
        assert!(!ffi_range_valid(16, (isize::MAX as usize).saturating_add(1)));
        assert!(ffi_range_valid(64, 128));
    }

    #[test]
    #[allow(unsafe_code)]
    fn codec_and_qa_ffi_roundtrip_and_pointer_guards() {
        unsafe {
            assert_eq!(wasm_ffi::wasm_crc32_ieee_u8(core::ptr::null(), 0, 0), 0);
            assert_eq!(wasm_ffi::wasm_crc32_ieee_u8(core::ptr::null(), 4, 0), 0);
            let vec_bytes = b"123456789";
            assert_eq!(
                wasm_ffi::wasm_crc32_ieee_u8(vec_bytes.as_ptr(), vec_bytes.len() as u32, 0),
                0xCBF4_3926
            );

            let scanlines = [0u8, 10, 20, 30, 40];
            let mut png_out = [0u8; 4];
            assert_eq!(
                wasm_ffi::wasm_png_unfilter_scanlines_u8(
                    core::ptr::null(),
                    png_out.as_mut_ptr(),
                    1,
                    1,
                    4
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            assert_eq!(
                wasm_ffi::wasm_png_unfilter_scanlines_u8(
                    scanlines.as_ptr(),
                    png_out.as_mut_ptr(),
                    1,
                    1,
                    4
                ),
                4
            );
            assert_eq!(png_out, [10, 20, 30, 40]);

            let rgba = vec![128u8; 8 * 8 * 4];
            let mut metrics = [0.0f32; 3];
            assert_eq!(
                wasm_ffi::wasm_ycbcr_ssim_windowed_f32(
                    rgba.as_ptr(),
                    rgba.as_ptr(),
                    8,
                    8,
                    metrics.as_mut_ptr()
                ),
                1
            );
            assert!((metrics[0] - 1.0).abs() < 1e-6);

            let mask = vec![0u8; 8 * 8];
            let mut out_xy = [0i32; 2];
            assert_eq!(
                wasm_ffi::wasm_tile_ssd_inpaint_match_rgba(
                    rgba.as_ptr(),
                    mask.as_ptr(),
                    8,
                    8,
                    4,
                    4,
                    1,
                    2,
                    out_xy.as_mut_ptr()
                ),
                1
            );
            assert!(out_xy[0] >= 1 && out_xy[1] >= 1);
        }
    }

    #[test]
    #[allow(unsafe_code)]
    fn rcas_ffi_rejects_alias_and_sharpens_valid_tile() {
        let src = vec![96u8; 4 * 4 * 4];
        let mut dst = vec![0u8; src.len()];
        // SAFETY: 유효 길이 비중첩 버퍼 및 동일 버퍼 별칭 거부 테스트
        unsafe {
            assert_eq!(
                wasm_ffi::toonstudio_rcas_sharpen_tile_rgba(
                    src.as_ptr(),
                    src.as_ptr().cast_mut(),
                    4,
                    4,
                    0.5
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            assert_eq!(
                wasm_ffi::toonstudio_rcas_sharpen_tile_rgba(
                    src.as_ptr(),
                    dst.as_mut_ptr(),
                    4,
                    4,
                    0.75
                ),
                16
            );
        }
        assert_eq!(dst, src);
    }
}
