//! 드로잉 핫패스 커널 C-ABI. 선형 메모리 포인터 검증만 이 모듈의 최소 `unsafe`에 둔다.

use crate::{
    count_to_i32, ffi_range_valid, map_kernel_error, ranges_overlap, FFI_ERR_INVALID_DIMENSIONS,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS,
};
use core::{mem, slice};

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
    let out_slice =
        unsafe { slice::from_raw_parts_mut(out_cap_ptr, crate::LUMINOUS_ROUND_CAP_FLOATS) };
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
    if ranges_overlap(
        out_bands_ptr as usize,
        i8_bytes,
        loads_ptr as usize,
        f_bytes,
    ) || ranges_overlap(
        out_bands_ptr as usize,
        i8_bytes,
        widths_ptr as usize,
        f_bytes,
    ) || ranges_overlap(
        out_buckets_ptr as usize,
        i8_bytes,
        loads_ptr as usize,
        f_bytes,
    ) || ranges_overlap(
        out_buckets_ptr as usize,
        i8_bytes,
        widths_ptr as usize,
        f_bytes,
    ) || ranges_overlap(
        out_bands_ptr as usize,
        i8_bytes,
        out_buckets_ptr as usize,
        i8_bytes,
    ) {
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

/// Batch evaluates current CPU media dab modulation (`mode 1..6`).
///
/// # Safety
/// Caller must ensure `inputs_ptr` (`sample_count * 5`) and `out_ptr` (`sample_count * 2`)
/// are valid, non-overlapping slices.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_fast_media_dab_modulate_batch_f32(
    mode: u32,
    seed: u32,
    paper_tooth_threshold: f32,
    bristle_rake_count: f32,
    wet_edge_strength: f32,
    relief_lighting_strength: f32,
    pressure: f32,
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
    if ranges_overlap(inputs_ptr as usize, in_bytes, out_ptr as usize, out_bytes) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let inputs = unsafe { slice::from_raw_parts(inputs_ptr, in_len) };
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, out_len) };
    match crate::media_dab_modulate_batch_f32(
        mode,
        seed,
        paper_tooth_threshold,
        bristle_rake_count,
        wet_edge_strength,
        relief_lighting_strength,
        pressure,
        inputs,
        out,
    ) {
        Ok(processed) => count_to_i32(processed),
        Err(err) => map_kernel_error(err),
    }
}

/// Batch mixes current 16-band, 5-pigment Kubelka-Munk pairs.
///
/// # Safety
/// Caller must ensure `inputs_ptr` (`sample_count * 7`) and `out_ptr` (`sample_count * 3`)
/// are valid, non-overlapping `f64` slices.
#[no_mangle]
pub unsafe extern "C" fn wasm_fast_km16_mix_batch_f64(
    inputs_ptr: *const f64,
    sample_count: usize,
    out_ptr: *mut f64,
) -> i32 {
    if sample_count == 0 {
        return 0;
    }
    if inputs_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(in_len) = sample_count.checked_mul(crate::KM16_MIX_INPUT_STRIDE_F64) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_len) = sample_count.checked_mul(crate::KM16_MIX_OUTPUT_STRIDE_F64) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let (Some(in_bytes), Some(out_bytes)) = (
        in_len.checked_mul(mem::size_of::<f64>()),
        out_len.checked_mul(mem::size_of::<f64>()),
    ) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(inputs_ptr as usize, in_bytes)
        || !ffi_range_valid(out_ptr as usize, out_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(inputs_ptr as usize, in_bytes, out_ptr as usize, out_bytes) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let inputs = unsafe { slice::from_raw_parts(inputs_ptr, in_len) };
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, out_len) };
    match crate::mix_km16_pigments_batch_f64(inputs, sample_count, out) {
        Ok(processed) => count_to_i32(processed),
        Err(err) => map_kernel_error(err),
    }
}

/// Applies vivid watercolor edge pigment pooling in-place using a 2-row alpha ring scratch buffer.
///
/// Returns `vivid_edge_pixel_count` (`>= 0`) or negative `FFI_ERR_*`.
/// If `out_contrast_ptr` is non-null, writes `edge_to_interior_contrast_ratio`.
///
/// # Safety
/// Caller must ensure `rgba_ptr` points to `width * height * 4` valid writable bytes, and
/// `out_contrast_ptr` (when non-null) is 4-byte aligned and does not overlap `rgba_ptr`.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_vivid_watercolor_edge_rgba_inplace(
    rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    strength01: f32,
    chroma_boost01: f32,
    interior_clarify01: f32,
    out_contrast_ptr: *mut f32,
) -> i32 {
    if rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !out_contrast_ptr.is_null()
        && !(out_contrast_ptr as usize).is_multiple_of(mem::align_of::<f32>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    let Some(byte_len) = pixels.checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(rgba_ptr as usize, byte_len) {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if !out_contrast_ptr.is_null() {
        let stat_bytes = mem::size_of::<f32>();
        if !ffi_range_valid(out_contrast_ptr as usize, stat_bytes) {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(rgba_ptr as usize, byte_len, out_contrast_ptr as usize, stat_bytes) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let rgba = unsafe { slice::from_raw_parts_mut(rgba_ptr, byte_len) };
    match crate::vivid_watercolor_edge_rgba_inplace(
        rgba,
        width as usize,
        height as usize,
        strength01,
        chroma_boost01,
        interior_clarify01,
    ) {
        Ok(stats) => {
            if !out_contrast_ptr.is_null() {
                unsafe {
                    *out_contrast_ptr = stats.edge_to_interior_contrast_ratio;
                }
            }
            count_to_i32(stats.vivid_edge_pixel_count)
        }
        Err(err) => map_kernel_error(err),
    }
}

#[cfg(test)]
mod watercolor_ffi_tests {
    use super::*;
    use crate::FFI_ERR_INVALID_DIMENSIONS;

    #[test]
    fn validates_pointers_alignment_overlap_and_runs_in_place() {
        let mut buf = [0_u8; 5 * 3 * 4];
        let mut contrast = -1.0_f32;
        unsafe {
            assert_eq!(
                wasm_vivid_watercolor_edge_rgba_inplace(
                    core::ptr::null_mut(),
                    5,
                    3,
                    0.8,
                    0.35,
                    0.22,
                    &mut contrast
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            assert_eq!(
                wasm_vivid_watercolor_edge_rgba_inplace(
                    buf.as_mut_ptr(),
                    0,
                    3,
                    0.8,
                    0.35,
                    0.22,
                    &mut contrast
                ),
                FFI_ERR_INVALID_DIMENSIONS
            );
            let unaligned = buf.as_mut_ptr().add(1).cast::<f32>();
            assert_eq!(
                wasm_vivid_watercolor_edge_rgba_inplace(
                    buf.as_mut_ptr(),
                    5,
                    3,
                    0.8,
                    0.35,
                    0.22,
                    unaligned
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            let overlapping = buf.as_mut_ptr().cast::<f32>();
            assert_eq!(
                wasm_vivid_watercolor_edge_rgba_inplace(
                    buf.as_mut_ptr(),
                    5,
                    3,
                    0.8,
                    0.35,
                    0.22,
                    overlapping
                ),
                FFI_ERR_NULL_OR_ALIAS
            );
            assert_eq!(
                wasm_vivid_watercolor_edge_rgba_inplace(
                    buf.as_mut_ptr(),
                    5,
                    3,
                    0.8,
                    0.35,
                    0.22,
                    core::ptr::null_mut()
                ),
                0
            );
            assert_eq!(
                wasm_vivid_watercolor_edge_rgba_inplace(
                    buf.as_mut_ptr(),
                    5,
                    3,
                    0.8,
                    0.35,
                    0.22,
                    &mut contrast
                ),
                0
            );
            assert_eq!(contrast, 1.0);
        }
    }
}
