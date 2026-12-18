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


/// Hybrid zero-allocation stroke -> 32-byte packed dab emitter (both wasm32 & wasm64 ABI via `usize`).
/// Writes up to `max_dabs * 8` floats to `out_dabs_ptr` and optionally writes `[min_tx, min_ty, max_tx, max_ty, count]`
/// to `out_dirty_bounds_ptr` (5 x `i32`). Returns emitted dab count or negative FFI error code.
///
/// # Safety
/// Caller must ensure input/output buffers are non-overlapping, aligned, and valid for the specified lengths.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_fast_hybrid_stroke_emit_dabs_f32(
    input_ptr: *const f32,
    point_count: u32,
    base_radius: f32,
    spacing_ratio: f32,
    min_cutoff_hz: f32,
    beta_speed: f32,
    pressure_gamma: f32,
    velocity_thinning: f32,
    subdivisions_per_span: u32,
    base_seed: u32,
    mode_flags: u32,
    out_dabs_ptr: *mut f32,
    max_dabs: u32,
    out_dirty_bounds_ptr: *mut i32,
) -> i32 {
    if point_count == 0 || max_dabs == 0 {
        return 0;
    }
    let Some(in_len) = (point_count as usize).checked_mul(crate::INPUT_POINT_STRIDE_F32) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_len) = (max_dabs as usize).checked_mul(crate::PACKED_DAB_STRIDE_F32) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let (Some(in_bytes), Some(out_bytes)) = (
        in_len.checked_mul(mem::size_of::<f32>()),
        out_len.checked_mul(mem::size_of::<f32>()),
    ) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let dirty_bytes = 5usize * mem::size_of::<i32>();
    if input_ptr.is_null() || out_dabs_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !ffi_range_valid(input_ptr as usize, in_bytes)
        || !ffi_range_valid(out_dabs_ptr as usize, out_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        input_ptr as usize,
        in_bytes,
        out_dabs_ptr as usize,
        out_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let write_dirty = !out_dirty_bounds_ptr.is_null();
    if write_dirty {
        if !ffi_range_valid(out_dirty_bounds_ptr as usize, dirty_bytes) {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(out_dirty_bounds_ptr as usize, dirty_bytes, input_ptr as usize, in_bytes)
            || ranges_overlap(
                out_dirty_bounds_ptr as usize,
                dirty_bytes,
                out_dabs_ptr as usize,
                out_bytes,
            )
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let cfg = crate::HybridStrokeConfig {
        base_radius,
        spacing_ratio,
        min_cutoff_hz,
        beta_speed,
        pressure_gamma,
        velocity_thinning,
        subdivisions_per_span,
        base_seed,
        mode_flags,
        ..crate::HybridStrokeConfig::default()
    };
    let input = unsafe { slice::from_raw_parts(input_ptr, in_len) };
    let out_dabs = unsafe { slice::from_raw_parts_mut(out_dabs_ptr, out_len) };
    let mut dirty = crate::SparseDirtyTileBounds::new();
    match crate::hybrid_stroke_emit_packed_dabs_f32(input, point_count as usize, &cfg, out_dabs, &mut dirty) {
        Ok(emitted) => {
            if write_dirty {
                let bounds = unsafe { slice::from_raw_parts_mut(out_dirty_bounds_ptr, 5) };
                if dirty.has_dirty {
                    bounds[0] = dirty.min_tx;
                    bounds[1] = dirty.min_ty;
                    bounds[2] = dirty.max_tx;
                    bounds[3] = dirty.max_ty;
                    bounds[4] = dirty.dirty_count.min(i32::MAX as u32) as i32;
                } else {
                    bounds.fill(0);
                }
            }
            count_to_i32(emitted)
        }
        Err(err) => map_kernel_error(err),
    }
}

/// Batch 2-flux Kubelka-Munk wet-into-wet linear RGBA mixer (`wasm32` & `wasm64` C-ABI).
/// Returns actively mixed pixel count or negative FFI error code.
///
/// # Safety
/// Caller must pass valid non-overlapping pointers for `canvas_rgba_ptr` (`pixel_count * 4` floats)
/// and `mask_ptr` (`pixel_count` floats).
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_fast_km_wet_mix_rgba_f32(
    canvas_rgba_ptr: *mut f32,
    mask_ptr: *const f32,
    pixel_count: u32,
    brush_r: f32,
    brush_g: f32,
    brush_b: f32,
    brush_a: f32,
    wetness: f32,
) -> i32 {
    if pixel_count == 0 {
        return 0;
    }
    let px = pixel_count as usize;
    let Some(rgba_len) = px.checked_mul(crate::LINEAR_RGBA_STRIDE_F32) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let (Some(rgba_bytes), Some(mask_bytes)) = (
        rgba_len.checked_mul(mem::size_of::<f32>()),
        px.checked_mul(mem::size_of::<f32>()),
    ) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if canvas_rgba_ptr.is_null() || mask_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !ffi_range_valid(canvas_rgba_ptr as usize, rgba_bytes)
        || !ffi_range_valid(mask_ptr as usize, mask_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        canvas_rgba_ptr as usize,
        rgba_bytes,
        mask_ptr as usize,
        mask_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let canvas_rgba = unsafe { slice::from_raw_parts_mut(canvas_rgba_ptr, rgba_len) };
    let mask = unsafe { slice::from_raw_parts(mask_ptr, px) };
    match crate::km_wet_mix_rgba_batch_f32(
        canvas_rgba,
        mask,
        [brush_r, brush_g, brush_b, brush_a],
        wetness,
    ) {
        Ok(touched) => count_to_i32(touched),
        Err(err) => map_kernel_error(err),
    }
}

/// Builds a monotone 256-entry stylus response LUT into `out_lut_ptr` (`256 x f32`).
///
/// # Safety
/// Caller must ensure `out_lut_ptr` points to at least 256 valid `f32` elements.
#[no_mangle]
pub unsafe extern "C" fn wasm_fast_build_pressure_lut_256(
    deadzone: f32,
    saturation: f32,
    gamma: f32,
    out_lut_ptr: *mut f32,
) -> i32 {
    if out_lut_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let lut_bytes = crate::STUDIO_DYNAMICS_LUT_SIZE * mem::size_of::<f32>();
    if !ffi_range_valid(out_lut_ptr as usize, lut_bytes) {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    let slice_mut = unsafe { slice::from_raw_parts_mut(out_lut_ptr, crate::STUDIO_DYNAMICS_LUT_SIZE) };
    let mut lut = [0.0_f32; crate::STUDIO_DYNAMICS_LUT_SIZE];
    crate::build_monotone_pressure_lut_256(deadzone, saturation, gamma, &mut lut);
    slice_mut.copy_from_slice(&lut);
    crate::STUDIO_DYNAMICS_LUT_SIZE as i32
}

/// Batch extrudes `section_count` luminous ribbon sections (`stride = 6`: `[x0,y0,r0,x1,y1,r1]`)
/// into `out_quads_ptr` (`section_count * 8` floats, CCW winding normalized).
///
/// # Safety
/// Caller must ensure `sections_ptr` and `out_quads_ptr` are valid, non-overlapping slices.
#[no_mangle]
pub unsafe extern "C" fn wasm_fast_luminous_extrude_section_f32(
    sections_ptr: *const f32,
    section_count: usize,
    out_quads_ptr: *mut f32,
) -> i32 {
    if section_count == 0 {
        return 0;
    }
    if sections_ptr.is_null() || out_quads_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(in_len) = section_count.checked_mul(6) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_len) = section_count.checked_mul(crate::LUMINOUS_QUAD_FLOATS) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let (Some(in_bytes), Some(out_bytes)) = (
        in_len.checked_mul(mem::size_of::<f32>()),
        out_len.checked_mul(mem::size_of::<f32>()),
    ) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(sections_ptr as usize, in_bytes)
        || !ffi_range_valid(out_quads_ptr as usize, out_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        sections_ptr as usize,
        in_bytes,
        out_quads_ptr as usize,
        out_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let sections = unsafe { slice::from_raw_parts(sections_ptr, in_len) };
    let out_quads = unsafe { slice::from_raw_parts_mut(out_quads_ptr, out_len) };
    match crate::luminous_extrude_sections_batch_f32(sections, out_quads) {
        Ok(emitted) => count_to_i32(emitted),
        Err(err) => map_kernel_error(err),
    }
}

/// Emits a 24-vertex CCW round cap polygon (`48` floats) into `out_cap_ptr`.
///
/// # Safety
/// Caller must ensure `out_cap_ptr` points to at least 48 valid `f32` elements.
#[no_mangle]
pub unsafe extern "C" fn wasm_fast_luminous_round_cap_f32(
    cx: f32,
    cy: f32,
    radius: f32,
    out_cap_ptr: *mut f32,
) -> i32 {
    if out_cap_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let cap_bytes = crate::LUMINOUS_ROUND_CAP_FLOATS * mem::size_of::<f32>();
    if !ffi_range_valid(out_cap_ptr as usize, cap_bytes) {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    let out_slice = unsafe { slice::from_raw_parts_mut(out_cap_ptr, crate::LUMINOUS_ROUND_CAP_FLOATS) };
    let mut tmp = [0.0_f32; crate::LUMINOUS_ROUND_CAP_FLOATS];
    match crate::luminous_emit_round_cap_f32(cx, cy, radius, &mut tmp) {
        Ok(true) => {
            out_slice.copy_from_slice(&tmp);
            crate::LUMINOUS_ROUND_STEPS as i32
        }
        Ok(false) => 0,
        Err(err) => map_kernel_error(err),
    }
}

/// Computes oil bristle Schmitt-trigger hysteresis bands and width buckets (`i8`).
///
/// # Safety
/// Caller must ensure all four pointers are valid and output buffers do not overlap inputs or each other.
#[no_mangle]
pub unsafe extern "C" fn wasm_fast_oil_band_runs_i8(
    loads_ptr: *const f32,
    widths_ptr: *const f32,
    count: usize,
    load_bands: i32,
    dry_liftoff: f32,
    hysteresis: f32,
    out_bands_ptr: *mut i8,
    out_buckets_ptr: *mut i8,
) -> i32 {
    if count == 0 {
        return 0;
    }
    if loads_ptr.is_null()
        || widths_ptr.is_null()
        || out_bands_ptr.is_null()
        || out_buckets_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (Some(f_bytes), Some(i8_bytes)) = (
        count.checked_mul(mem::size_of::<f32>()),
        count.checked_mul(mem::size_of::<i8>()),
    ) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(loads_ptr as usize, f_bytes)
        || !ffi_range_valid(widths_ptr as usize, f_bytes)
        || !ffi_range_valid(out_bands_ptr as usize, i8_bytes)
        || !ffi_range_valid(out_buckets_ptr as usize, i8_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(out_bands_ptr as usize, i8_bytes, loads_ptr as usize, f_bytes)
        || ranges_overlap(out_bands_ptr as usize, i8_bytes, widths_ptr as usize, f_bytes)
        || ranges_overlap(out_buckets_ptr as usize, i8_bytes, loads_ptr as usize, f_bytes)
        || ranges_overlap(out_buckets_ptr as usize, i8_bytes, widths_ptr as usize, f_bytes)
        || ranges_overlap(out_bands_ptr as usize, i8_bytes, out_buckets_ptr as usize, i8_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let loads = unsafe { slice::from_raw_parts(loads_ptr, count) };
    let widths = unsafe { slice::from_raw_parts(widths_ptr, count) };
    let out_bands = unsafe { slice::from_raw_parts_mut(out_bands_ptr, count) };
    let out_buckets = unsafe { slice::from_raw_parts_mut(out_buckets_ptr, count) };
    match crate::oil_band_runs_i8(
        loads,
        widths,
        load_bands,
        dry_liftoff,
        hysteresis,
        out_bands,
        out_buckets,
    ) {
        Ok(active) => count_to_i32(active),
        Err(err) => map_kernel_error(err),
    }
}

/// Batch evaluates WGSL-parity 6-mode procedural media dab modulation (`mode 1..6`).
///
/// # Safety
/// Caller must ensure `inputs_ptr` (`sample_count * 5`) and `out_ptr` (`sample_count * 2`)
/// are valid, non-overlapping slices.
#[no_mangle]
pub unsafe extern "C" fn wasm_fast_media_dab_modulate_batch_f32(
    mode: u32,
    seed: u32,
    param_y: f32,
    param_z: f32,
    strength: f32,
    pressure: f32,
    flow: f32,
    hardness: f32,
    inputs_ptr: *const f32,
    sample_count: usize,
    out_ptr: *mut f32,
) -> i32 {
    if sample_count == 0 {
        return 0;
    }
    if inputs_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(in_len) = sample_count.checked_mul(crate::MEDIA_DAB_INPUT_STRIDE_F32) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_len) = sample_count.checked_mul(crate::MEDIA_DAB_OUTPUT_STRIDE_F32) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let (Some(in_bytes), Some(out_bytes)) = (
        in_len.checked_mul(mem::size_of::<f32>()),
        out_len.checked_mul(mem::size_of::<f32>()),
    ) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(inputs_ptr as usize, in_bytes)
        || !ffi_range_valid(out_ptr as usize, out_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        inputs_ptr as usize,
        in_bytes,
        out_ptr as usize,
        out_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let inputs = unsafe { slice::from_raw_parts(inputs_ptr, in_len) };
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, out_len) };
    match crate::media_dab_modulate_batch_f32(
        mode,
        seed,
        param_y,
        param_z,
        strength,
        pressure,
        flow,
        hardness,
        inputs,
        out,
    ) {
        Ok(processed) => count_to_i32(processed),
        Err(err) => map_kernel_error(err),
    }
}
