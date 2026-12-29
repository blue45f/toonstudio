//! 프로덕션 톤 보정 · CIELAB · 히스토그램 · Clarity · 공간 픽셀 필터 C-ABI FFI 진입점.

use std::mem;
use std::slice;

use crate::checked_rgba_len;
use crate::production_spatial_filter_kernel::apply_spatial_pixel_filter;
use crate::production_tonal_filter_kernel::{
    apply_glow_bloom_rgba_in_place, apply_rgb_lut256_in_place, apply_tonal_color_op_in_place,
    box_blur_rgb_stride4, cielab_to_srgb_rgba_batch, compute_histogram_256,
    srgb_rgba_to_cielab_batch,
};

use super::{
    count_to_i32, error_to_ffi_code, ranges_overlap, FFI_ERR_INVALID_PARAMETER,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OVERFLOW, MAX_WASM_SINGLE_ALLOC_BYTES,
};

/// 256단 RGB LUT 제자리 적용 (Levels / Curves / Gradient Map).
///
/// # Safety
/// `rgba_ptr`은 `pixel_count * 4`바이트, `lut_ptr`은 비중첩 `768`바이트 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_rgb_lut256_rgba(
    rgba_ptr: *mut u8,
    pixel_count: u32,
    lut_ptr: *const u8,
    luma_indexed: u32,
) -> i32 {
    if pixel_count == 0 {
        return 0;
    }
    if rgba_ptr.is_null() || lut_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(byte_len) = (pixel_count as usize).checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if byte_len > MAX_WASM_SINGLE_ALLOC_BYTES
        || byte_len > isize::MAX as usize
        || ranges_overlap(rgba_ptr as usize, byte_len, lut_ptr as usize, 768)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·오버플로·비중첩 검증 완료.
    let (rgba, lut) = unsafe {
        (
            slice::from_raw_parts_mut(rgba_ptr, byte_len),
            slice::from_raw_parts(lut_ptr, 768),
        )
    };
    match apply_rgb_lut256_in_place(rgba, lut, luma_indexed != 0) {
        Ok(px) => count_to_i32(px),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 통합 톤/컬러 연산 제자리 실행 (`ColorBalance=0`, `ChannelMixer=1`, `ClarityDehaze=2`, `Temperature=3`, `Sharpen=4`, `InkThreshold=5`, `Duotone=6`).
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `params_ptr`은 4바이트 정렬된 `params_len`개 `f32` 비중첩 유효 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_tonal_color_op_rgba(
    rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    op_kind: u32,
    params_ptr: *const f32,
    params_len: u32,
) -> i32 {
    if params_len > 1024 {
        return FFI_ERR_OVERFLOW;
    }
    if rgba_ptr.is_null() || (params_len > 0 && params_ptr.is_null()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if params_len > 0 && !(params_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let p_bytes = (params_len as usize) * 4;
    if p_bytes > isize::MAX as usize
        || (p_bytes > 0
            && ranges_overlap(rgba_ptr as usize, rgba_len, params_ptr as usize, p_bytes))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·크기·비중첩 검증 완료.
    let (rgba, params) = unsafe {
        let p = if params_len == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(params_ptr, params_len as usize)
        };
        (slice::from_raw_parts_mut(rgba_ptr, rgba_len), p)
    };
    match apply_tonal_color_op_in_place(rgba, width, height, op_kind, params) {
        Ok(px) => count_to_i32(px),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 공간 픽셀 필터 실행 (`Morphology=0`, `PixelOffset=1`, `Convolution=2`, `EdgeDetect=3`, `HistEqualize=4`, `Clouds=5`).
///
/// # Safety
/// `src_ptr`·`dst_ptr`은 `width * height * 4`바이트 비중첩 유효 버퍼, `params_ptr`은 4바이트 정렬된 `params_len`개 `f32`여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_spatial_pixel_filter_rgba(
    src_ptr: *const u8,
    dst_ptr: *mut u8,
    width: u32,
    height: u32,
    filter_kind: u32,
    params_ptr: *const f32,
    params_len: u32,
) -> i32 {
    if params_len > 1024 {
        return FFI_ERR_OVERFLOW;
    }
    if src_ptr.is_null() || dst_ptr.is_null() || (params_len > 0 && params_ptr.is_null()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if params_len > 0 && !(params_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let p_bytes = (params_len as usize) * 4;
    if p_bytes > isize::MAX as usize
        || ranges_overlap(src_ptr as usize, rgba_len, dst_ptr as usize, rgba_len)
        || (p_bytes > 0 && ranges_overlap(params_ptr as usize, p_bytes, dst_ptr as usize, rgba_len))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·크기·출력 비중첩 검증 완료.
    let (src, dst, params) = unsafe {
        let p = if params_len == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(params_ptr, params_len as usize)
        };
        (
            slice::from_raw_parts(src_ptr, rgba_len),
            slice::from_raw_parts_mut(dst_ptr, rgba_len),
            p,
        )
    };
    match apply_spatial_pixel_filter(src, dst, width, height, filter_kind, params) {
        Ok(px) => count_to_i32(px),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 256-빈 히스토그램 + 통계 (`out_bins_ptr`: `u32[256]`, `out_stats_ptr`: `f64[6]`).
///
/// # Safety
/// `rgba_ptr`(`w*h*4`), `out_bins_ptr`(`1024 B`, 4B 정렬), `out_stats_ptr`(`48 B`, 8B 정렬)은 비중첩 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_compute_histogram_256(
    rgba_ptr: *const u8,
    width: u32,
    height: u32,
    channel: u32,
    stride: u32,
    out_bins_ptr: *mut u32,
    out_stats_ptr: *mut f64,
) -> i32 {
    if rgba_ptr.is_null() || out_bins_ptr.is_null() || out_stats_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !(out_bins_ptr as usize).is_multiple_of(mem::align_of::<u32>())
        || !(out_stats_ptr as usize).is_multiple_of(mem::align_of::<f64>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    if ranges_overlap(rgba_ptr as usize, rgba_len, out_bins_ptr as usize, 1024)
        || ranges_overlap(rgba_ptr as usize, rgba_len, out_stats_ptr as usize, 48)
        || ranges_overlap(out_bins_ptr as usize, 1024, out_stats_ptr as usize, 48)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·크기·비중첩 검증 완료.
    let (rgba, bins, stats) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, rgba_len),
            &mut *out_bins_ptr.cast::<[u32; 256]>(),
            &mut *out_stats_ptr.cast::<[f64; 6]>(),
        )
    };
    match compute_histogram_256(rgba, width, height, channel, stride, bins, stats) {
        Ok(sampled) => count_to_i32(sampled as usize),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 양방향 CIELAB D65 배치 변환 (`direction = 0`: `rgba u8 -> laba f32`, `direction = 1`: `laba f32 -> rgba u8`).
///
/// # Safety
/// `in_ptr` 및 `out_ptr`은 각각 `pixel_count * 4`개 원소(`u8` 또는 4바이트 정렬 `f32`)의 비중첩 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_cielab_batch_convert(
    in_ptr: *const u8,
    out_ptr: *mut u8,
    pixel_count: u32,
    direction: u32,
) -> i32 {
    if direction > 1 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if pixel_count == 0 {
        return 0;
    }
    if in_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(elem_count) = (pixel_count as usize).checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(f32_bytes) = elem_count.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if f32_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || f32_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }

    if direction == 0 {
        if !(out_ptr as usize).is_multiple_of(mem::align_of::<f32>())
            || ranges_overlap(in_ptr as usize, elem_count, out_ptr as usize, f32_bytes)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null·정렬·비중첩 검증 완료.
        let (rgba, out_laba) = unsafe {
            (
                slice::from_raw_parts(in_ptr, elem_count),
                slice::from_raw_parts_mut(out_ptr.cast::<f32>(), elem_count),
            )
        };
        match srgb_rgba_to_cielab_batch(rgba, out_laba) {
            Ok(px) => count_to_i32(px),
            Err(ref e) => error_to_ffi_code(e),
        }
    } else {
        if !(in_ptr as usize).is_multiple_of(mem::align_of::<f32>())
            || ranges_overlap(in_ptr as usize, f32_bytes, out_ptr as usize, elem_count)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: null·정렬·비중첩 검증 완료.
        let (in_laba, out_rgba) = unsafe {
            (
                slice::from_raw_parts(in_ptr.cast::<f32>(), elem_count),
                slice::from_raw_parts_mut(out_ptr, elem_count),
            )
        };
        match cielab_to_srgb_rgba_batch(in_laba, out_rgba) {
            Ok(px) => count_to_i32(px),
            Err(ref e) => error_to_ffi_code(e),
        }
    }
}

/// 분리형 RGB 박스 블러 (`studio-image-blur.ts` `boxBlurRgb` 호환).
///
/// # Safety
/// `src_f32_ptr`·`dst_f32_ptr`은 4바이트 정렬된 `width * height * 4`개 `f32` 비중첩 유효 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_box_blur_rgb_f32(
    src_f32_ptr: *const f32,
    dst_f32_ptr: *mut f32,
    width: u32,
    height: u32,
    radius: u32,
) -> i32 {
    if src_f32_ptr.is_null() || dst_f32_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !(src_f32_ptr as usize).is_multiple_of(mem::align_of::<f32>())
        || !(dst_f32_ptr as usize).is_multiple_of(mem::align_of::<f32>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let elem_len = match checked_rgba_len(width, height) {
        Ok(n) => n,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let Some(byte_len) = elem_len.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if byte_len > MAX_WASM_SINGLE_ALLOC_BYTES || byte_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if ranges_overlap(
        src_f32_ptr as usize,
        byte_len,
        dst_f32_ptr as usize,
        byte_len,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (src, dst) = unsafe {
        (
            slice::from_raw_parts(src_f32_ptr, elem_len),
            slice::from_raw_parts_mut(dst_f32_ptr, elem_len),
        )
    };
    match box_blur_rgb_stride4(src, dst, width, height, radius) {
        Ok(px) => count_to_i32(px),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 융합 3패스 글로우/블룸 제자리 적용 (`glow.ts` `applyGlow` 호환, `u8` RGBA 단일 왕복).
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_apply_glow_bloom_rgba(
    rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    strength: f32,
    size: u32,
    threshold: f32,
    tint_packed: u32,
    use_tint: u32,
) -> i32 {
    if rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES / 12 && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let tint = if use_tint != 0 {
        let [r, g, b, _] = tint_packed.to_le_bytes();
        Some([r, g, b])
    } else {
        None
    };
    // SAFETY: null 및 오버플로 검증 완료.
    let rgba = unsafe { slice::from_raw_parts_mut(rgba_ptr, rgba_len) };
    match apply_glow_bloom_rgba_in_place(rgba, width, height, strength, size, threshold, tint) {
        Ok(px) => count_to_i32(px),
        Err(ref e) => error_to_ffi_code(e),
    }
}
