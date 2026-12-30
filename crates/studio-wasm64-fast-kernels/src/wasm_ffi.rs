use crate::pool_and_spatial_kernels::{
    batch_trs_obb_3d, spatial_hash_hit_test_2d, PoolSpatialError, HALF_EXT_3D_STRIDE,
    MAT4_3D_STRIDE, SLAB_DEFAULT_CAP_BYTES, TRS_3D_STRIDE,
};
use core::{mem, slice};
use studio_wasm_ffi_core::{ExclusiveCell, FrameSlabArena};

const SLAB_MAX_BYTES: usize = 16 * 1024 * 1024;
static SLAB: ExclusiveCell<FrameSlabArena> =
    ExclusiveCell::new(FrameSlabArena::new(SLAB_DEFAULT_CAP_BYTES, SLAB_MAX_BYTES));

/// Zero-GC 범프 + 오버플로 슬랩 할당자(`byte_len` 바이트, `align` 정렬, 프레임 내 포인터 비겹침 보장).
/// # Safety
/// Check for null; never free the result or use it after an arena reset.
#[no_mangle]
pub unsafe extern "C" fn wasm_alloc_slab(byte_len: u32, align: u32) -> *mut u8 {
    SLAB.lock().alloc(byte_len as usize, align as usize)
}

/// 사전 할당 슬랩 아레나 커서와 오버플로 청크를 O(1)로 정리한다.
/// # Safety
/// All previous slab pointers must be retired before reset.
#[no_mangle]
pub unsafe extern "C" fn wasm_reset_arena() -> u32 {
    SLAB.lock().reset()
}

/// 사전 할당 슬랩 아레나 커서와 오버플로 청크를 O(1)로 정리한다 (`wasm_reset_arena` 호환 별칭).
/// # Safety
/// All previous slab pointers must be retired before reset.
#[no_mangle]
pub unsafe extern "C" fn wasm_reset_slab_arena() -> u32 {
    unsafe { wasm_reset_arena() }
}

/// 현재 슬랩 아레나 사용 바이트(주 버퍼 + 오버플로 청크)를 반환한다.
/// # Safety
/// Do not re-enter while the slab lock is held.
#[no_mangle]
pub unsafe extern "C" fn wasm_slab_arena_used_bytes() -> u32 {
    SLAB.lock().used_bytes().min(u32::MAX as usize) as u32
}

use crate::{
    atrous_denoise_step_rgba, composite_rgba_fixed_simd, count_to_i32, crc32_ieee_u8,
    eval_catmull_rom_batch_simd, ffi_range_valid, foley_biquad_friction_block,
    hairline_dark_ridge_binarize_u8, map_kernel_error, meijster_edt2d_sq_f32,
    oil_bristle_stamp_accumulate_rgba, pack_bc1_tile_rgba_to_64bit, photo_sketch_extract_lines,
    png_unfilter_scanlines_u8, ranges_overlap, rcas_sharpen_tile_rgba_simd,
    sdf_gap_close_flood_fill_u8, stamp_soft_dab_rgba_simd, subink_antibleed_dilate_u8,
    tile_ssd_inpaint_match_rgba, wet_paper_capillary_step, xpbd_cloth_distance_step,
    ycbcr_ssim_windowed_f32, FastBlendMode, OilBristleConfig, FAST_KERNELS_ABI_VERSION,
    FAST_KERNELS_CAPABILITIES, FAST_KERNELS_EXT_CAPABILITIES, FAST_KERNELS_WAVE2_CAPABILITIES,
    FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS,
    FFI_ERR_OUT_OF_BOUNDS, FOLEY_MAX_SAMPLES, FOLEY_STATE_LEN, WASM_ALLOC_ALIGN,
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
    studio_wasm_ffi_core::alloc_linear_buffer(byte_len, WASM_ALLOC_ALIGN, false)
}

/// `wasm_alloc`으로 할당한 선형 메모리 버퍼를 해제한다.
///
/// # Safety
/// `ptr`은 동일 `byte_len`으로 `wasm_alloc`이 반환한 포인터이거나 null이어야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_free(ptr: *mut u8, byte_len: usize) {
    // SAFETY: the caller supplied the original allocation and size.
    unsafe { studio_wasm_ffi_core::free_linear_buffer(ptr, byte_len, WASM_ALLOC_ALIGN) }
}

mod imaging_kernels;
pub use imaging_kernels::*;

mod simulation_and_media;
pub use simulation_and_media::*;

mod simd_spatial_codec;
pub use simd_spatial_codec::*;

mod drawing_hotpath;
pub use drawing_hotpath::*;

mod inkwash_fluid;
pub use inkwash_fluid::*;

mod tactile_glow_ffi;
pub use tactile_glow_ffi::*;
