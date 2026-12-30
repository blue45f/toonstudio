//! Glow Bloom 융합 블러+LUT 및 2.5D 실물 질감 물리 셰이딩 커널 C-ABI.

use crate::{
    count_to_i32, ffi_range_valid, glow_bloom_alpha_blur_lut_rgba,
    glow_bloom_alpha_blur_lut_rgba_inplace, map_kernel_error, ranges_overlap,
    apply_tactile_relief_rgba_inplace, TactileReliefParams, FFI_ERR_INVALID_DIMENSIONS,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS,
};
use core::{mem, slice};

/// Glow/Soft-Glow 알파 추출 + 3패스 분리형 박스 블러 + 256 LUT 색조 기록 + 외곽 1px 투명화.
///
/// `mask_rgba_ptr == out_rgba_ptr` 제자리 호출과 완전 비중첩 호출을 모두 지원한다.
/// `scratch_u8_ptr`는 최소 `width * height * 2` 바이트 비중첩 버퍼여야 한다.
///
/// # Safety
/// 호출자는 모든 포인터가 검증된 길이만큼 유효한 선형 메모리 영역을 가리킴을 보장해야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_glow_bloom_alpha_blur_lut_rgba(
    mask_rgba_ptr: *const u8,
    out_rgba_ptr: *mut u8,
    alpha_lut_ptr: *const u8,
    scratch_u8_ptr: *mut u8,
    width: u32,
    height: u32,
    sigma: f32,
    ink_rgb: u32,
    ink_alpha: f32,
) -> i32 {
    if mask_rgba_ptr.is_null()
        || out_rgba_ptr.is_null()
        || alpha_lut_ptr.is_null()
        || scratch_u8_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    let (Some(rgba_bytes), Some(scratch_bytes)) = (pixels.checked_mul(4), pixels.checked_mul(2)) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(mask_rgba_ptr as usize, rgba_bytes)
        || !ffi_range_valid(out_rgba_ptr as usize, rgba_bytes)
        || !ffi_range_valid(alpha_lut_ptr as usize, 256)
        || !ffi_range_valid(scratch_u8_ptr as usize, scratch_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    let in_place = mask_rgba_ptr as usize == out_rgba_ptr as usize;
    if !in_place
        && ranges_overlap(mask_rgba_ptr as usize, rgba_bytes, out_rgba_ptr as usize, rgba_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if ranges_overlap(out_rgba_ptr as usize, rgba_bytes, alpha_lut_ptr as usize, 256)
        || ranges_overlap(out_rgba_ptr as usize, rgba_bytes, scratch_u8_ptr as usize, scratch_bytes)
        || ranges_overlap(mask_rgba_ptr as usize, rgba_bytes, scratch_u8_ptr as usize, scratch_bytes)
        || ranges_overlap(alpha_lut_ptr as usize, 256, scratch_u8_ptr as usize, scratch_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let lut = unsafe { slice::from_raw_parts(alpha_lut_ptr, 256) };
    let scratch = unsafe { slice::from_raw_parts_mut(scratch_u8_ptr, scratch_bytes) };
    let result = if in_place {
        let rgba = unsafe { slice::from_raw_parts_mut(out_rgba_ptr, rgba_bytes) };
        glow_bloom_alpha_blur_lut_rgba_inplace(
            rgba, lut, scratch, width, height, sigma, ink_rgb, ink_alpha,
        )
    } else {
        let mask_rgba = unsafe { slice::from_raw_parts(mask_rgba_ptr, rgba_bytes) };
        let out_rgba = unsafe { slice::from_raw_parts_mut(out_rgba_ptr, rgba_bytes) };
        glow_bloom_alpha_blur_lut_rgba(
            mask_rgba, out_rgba, lut, scratch, width, height, sigma, ink_rgb, ink_alpha,
        )
    };
    match result {
        Ok(processed) => count_to_i32(processed),
        Err(err) => map_kernel_error(err),
    }
}

/// 2.5D 실물 질감 물리 셰이딩 단일 패스 제자리 FFI 진입점.
///
/// `scratch_f32_ptr`는 4바이트 정렬된 최소 `width * height * 2` 개의 `f32` 비중첩 버퍼여야 한다.
/// `paper_seed`는 `i32` 정수로 전달해 JS `Math.imul`과 비트 단위로 일치시킨다.
///
/// # Safety
/// 호출자는 `rgba_ptr`와 `scratch_f32_ptr`가 검증된 길이만큼 유효하고 겹치지 않음을 보장해야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_apply_tactile_relief_rgba_inplace(
    rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    profile_id: u32,
    mode_id: u32,
    paper_kind_id: u32,
    paper_seed: i32,
    metallic_id: u32,
    world_origin_x: f64,
    world_origin_y: f64,
    inv_scale: f64,
    light_azimuth_deg: f32,
    light_elevation_deg: f32,
    inner_x: u32,
    inner_y: u32,
    inner_w: u32,
    inner_h: u32,
    scratch_f32_ptr: *mut f32,
) -> i32 {
    if rgba_ptr.is_null() || scratch_f32_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !(scratch_f32_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    let (Some(rgba_bytes), Some(scratch_floats)) = (pixels.checked_mul(4), pixels.checked_mul(2)) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(scratch_bytes) = scratch_floats.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(rgba_ptr as usize, rgba_bytes)
        || !ffi_range_valid(scratch_f32_ptr as usize, scratch_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(rgba_ptr as usize, rgba_bytes, scratch_f32_ptr as usize, scratch_bytes) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba = unsafe { slice::from_raw_parts_mut(rgba_ptr, rgba_bytes) };
    let scratch = unsafe { slice::from_raw_parts_mut(scratch_f32_ptr, scratch_floats) };
    match apply_tactile_relief_rgba_inplace(
        rgba,
        scratch,
        TactileReliefParams {
            width,
            height,
            profile_id,
            mode_id,
            paper_kind_id,
            paper_seed,
            metallic_id,
            world_origin_x,
            world_origin_y,
            inv_scale,
            light_azimuth_deg,
            light_elevation_deg,
            inner_x,
            inner_y,
            inner_w,
            inner_h,
        },
    ) {
        Ok(touched) => count_to_i32(touched),
        Err(err) => map_kernel_error(err),
    }
}
