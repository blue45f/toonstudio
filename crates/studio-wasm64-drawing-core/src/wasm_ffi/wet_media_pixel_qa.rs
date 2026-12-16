//! 듀얼 브러시·수채 모세관 번짐·임파스토 브리슬/Sobel·이종 매체·웹툰 핀홀/블리드 QA C-ABI FFI 진입점.

use std::mem;
use std::slice;

use crate::dual_brush_soak_kernel::{
    composite_dual_brush_f32, generate_dual_brush_texture_tile, simulate_capillary_soak_rgba,
};
use crate::impasto_cross_media_kernel::{
    apply_cross_media_rgba, apply_impasto_sobel_relief_rgba, deposit_impasto_bristle_ridge,
};
use crate::pinhole_bleed_qa_kernel::{
    scan_and_seal_pinhole_bleed_rgba, PINHOLE_BLEED_RECORD_STRIDE, PINHOLE_BLEED_SUMMARY_LEN,
};

use super::{
    checked_pixel_count, checked_rgba_len, count_to_i32, error_to_ffi_code, ranges_overlap,
    FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OVERFLOW,
    MAX_WASM_SINGLE_ALLOC_BYTES,
};

#[inline]
fn aligned_non_null<T>(addr: usize) -> bool {
    addr != 0 && addr.is_multiple_of(mem::align_of::<T>())
}

#[inline]
fn pairwise_disjoint(ranges: &[(usize, usize)]) -> bool {
    for i in 0..ranges.len() {
        for j in (i + 1)..ranges.len() {
            if ranges_overlap(ranges[i].0, ranges[i].1, ranges[j].0, ranges[j].1) {
                return false;
            }
        }
    }
    true
}

/// 듀얼 브러시 절차적 질감 6종(`0=paper..5=mesh`) 타일 생성 FFI 진입점.
///
/// # Safety
/// `out_tile_f32_ptr`은 4바이트 정렬된 `size * size`개 `f32` 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_generate_dual_brush_texture_tile(
    texture_kind: u32,
    size: u32,
    seed: i32,
    out_tile_f32_ptr: *mut f32,
) -> i32 {
    if !(8..=512).contains(&size) {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if !aligned_non_null::<f32>(out_tile_f32_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let total = (size as usize) * (size as usize);
    // SAFETY: `size` 8..=512 범위 및 4바이트 정렬 검증 완료.
    let out = unsafe { slice::from_raw_parts_mut(out_tile_f32_ptr, total) };
    match generate_dual_brush_texture_tile(texture_kind, size, seed, out) {
        Ok(done) => count_to_i32(done),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// Float32 듀얼 브러시 5종 블렌드 마스크 합성 FFI 진입점.
///
/// # Safety
/// 모든 포인터는 4바이트 정렬 유효 버퍼이며 `out_mask_ptr`은 입력들과 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_composite_dual_brush_f32(
    base_mask_ptr: *const f32,
    tile_ptr: *const f32,
    tile_size: u32,
    width: u32,
    height: u32,
    blend_mode: u32,
    strength: f32,
    scale: f32,
    out_mask_ptr: *mut f32,
) -> i32 {
    let Ok(n) = checked_pixel_count(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if tile_size == 0 || tile_size > 4096 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    for addr in [
        base_mask_ptr as usize,
        tile_ptr as usize,
        out_mask_ptr as usize,
    ] {
        if !aligned_non_null::<f32>(addr) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let tile_len = (tile_size as usize) * (tile_size as usize);
    let Some(mask_bytes) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    let tile_bytes = tile_len * 4;
    if mask_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
        || mask_bytes > isize::MAX as usize
        || ranges_overlap(
            base_mask_ptr as usize,
            mask_bytes,
            out_mask_ptr as usize,
            mask_bytes,
        )
        || ranges_overlap(
            tile_ptr as usize,
            tile_bytes,
            out_mask_ptr as usize,
            mask_bytes,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: 정렬·상한·출력 비중첩 검증 완료.
    let (base_s, tile_s, out_s) = unsafe {
        (
            slice::from_raw_parts(base_mask_ptr, n),
            slice::from_raw_parts(tile_ptr, tile_len),
            slice::from_raw_parts_mut(out_mask_ptr, n),
        )
    };
    match composite_dual_brush_f32(
        base_s, tile_s, tile_size, width, height, blend_mode, strength, scale, out_s,
    ) {
        Ok(done) => count_to_i32(done),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 수채 모세관 확산 및 웨트 엣지 시뮬레이션 FFI 진입점.
///
/// # Safety
/// 비-null 포인터는 타입 정렬 유효 메모리이며 출력 버퍼(`out_rgba`, `out_wetness`, `out_metrics`)는 상호·입력 간 비중첩이어야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_simulate_capillary_soak_rgba(
    src_rgba_ptr: *const u8,
    paper_heights_ptr: *const f32,
    init_wetness_ptr: *const f32,
    width: u32,
    height: u32,
    iterations: u32,
    params_f32_ptr: *const f32,
    out_rgba_ptr: *mut u8,
    out_wetness_ptr: *mut f32,
    out_metrics_f32_ptr: *mut f32,
) -> i32 {
    let Ok(pixel_count) = checked_pixel_count(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Ok(rgba_len) = checked_rgba_len(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if rgba_len > MAX_WASM_SINGLE_ALLOC_BYTES || rgba_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if src_rgba_ptr.is_null()
        || paper_heights_ptr.is_null()
        || params_f32_ptr.is_null()
        || out_rgba_ptr.is_null()
        || out_wetness_ptr.is_null()
        || out_metrics_f32_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for addr in [
        paper_heights_ptr as usize,
        params_f32_ptr as usize,
        out_wetness_ptr as usize,
        out_metrics_f32_ptr as usize,
    ] {
        if !aligned_non_null::<f32>(addr) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    if !init_wetness_ptr.is_null()
        && !(init_wetness_ptr as usize).is_multiple_of(mem::align_of::<f32>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let f32_bytes = pixel_count * 4;
    let mut_ranges = [
        (out_rgba_ptr as usize, rgba_len),
        (out_wetness_ptr as usize, f32_bytes),
        (out_metrics_f32_ptr as usize, 20),
    ];
    if !pairwise_disjoint(&mut_ranges) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for &(ma, ml) in &mut_ranges {
        if ranges_overlap(ma, ml, src_rgba_ptr as usize, rgba_len)
            || ranges_overlap(ma, ml, paper_heights_ptr as usize, f32_bytes)
            || ranges_overlap(ma, ml, params_f32_ptr as usize, 28)
            || (!init_wetness_ptr.is_null()
                && ranges_overlap(ma, ml, init_wetness_ptr as usize, f32_bytes))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }

    // SAFETY: 모든 입출력 슬라이스 정렬·비중첩·크기 검증 완료.
    let (src, ph, iw, params_slice, out_rgba, out_wet, out_m) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, rgba_len),
            slice::from_raw_parts(paper_heights_ptr, pixel_count),
            if init_wetness_ptr.is_null() {
                None
            } else {
                Some(slice::from_raw_parts(init_wetness_ptr, pixel_count))
            },
            slice::from_raw_parts(params_f32_ptr, 7),
            slice::from_raw_parts_mut(out_rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(out_wetness_ptr, pixel_count),
            slice::from_raw_parts_mut(out_metrics_f32_ptr, 5),
        )
    };
    let Ok(p7) = <&[f32; 7]>::try_from(params_slice) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    match simulate_capillary_soak_rgba(
        src, ph, iw, width, height, iterations, p7, out_rgba, out_wet,
    ) {
        Ok(metrics) => {
            out_m.copy_from_slice(&metrics);
            count_to_i32(pixel_count)
        }
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 임파스토 브리슬 고랑·어깨 둑 침착 FFI 진입점 (`params_f32_ptr[11]`).
///
/// # Safety
/// `rgba_ptr`, `height_field_ptr`, `params_f32_ptr`은 정렬된 상호 비중첩 유효 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_deposit_impasto_bristle_ridge(
    rgba_ptr: *mut u8,
    height_field_ptr: *mut f32,
    width: u32,
    height: u32,
    params_f32_ptr: *const f32,
) -> i32 {
    let Ok(pixel_count) = checked_pixel_count(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Ok(rgba_len) = checked_rgba_len(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if rgba_len > MAX_WASM_SINGLE_ALLOC_BYTES || rgba_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if rgba_ptr.is_null()
        || height_field_ptr.is_null()
        || params_f32_ptr.is_null()
        || !aligned_non_null::<f32>(height_field_ptr as usize)
        || !aligned_non_null::<f32>(params_f32_ptr as usize)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let hf_bytes = pixel_count * 4;
    if ranges_overlap(
        rgba_ptr as usize,
        rgba_len,
        height_field_ptr as usize,
        hf_bytes,
    ) || ranges_overlap(rgba_ptr as usize, rgba_len, params_f32_ptr as usize, 44)
        || ranges_overlap(
            height_field_ptr as usize,
            hf_bytes,
            params_f32_ptr as usize,
            44,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·상한·비중첩 검증 완료.
    let (rgba, hf, params_slice) = unsafe {
        (
            slice::from_raw_parts_mut(rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(height_field_ptr, pixel_count),
            slice::from_raw_parts(params_f32_ptr, 11),
        )
    };
    let Ok(p11) = <&[f32; 11]>::try_from(params_slice) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    match deposit_impasto_bristle_ridge(rgba, hf, width, height, p11) {
        Ok(touched) => count_to_i32(touched),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 2.5D 임파스토 3×3 Sobel 실시간 광원 하이라이트·그림자 합성 FFI 진입점.
///
/// # Safety
/// 모든 포인터는 정렬 유효 메모리이며 출력(`out_rgba`, `out_metrics`)은 입력/상호 비중첩이어야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_apply_impasto_sobel_relief_rgba(
    src_rgba_ptr: *const u8,
    effective_height_ptr: *const f32,
    raw_height_ptr: *const f32,
    width: u32,
    height: u32,
    params_f32_ptr: *const f32,
    out_rgba_ptr: *mut u8,
    out_metrics_f32_ptr: *mut f32,
) -> i32 {
    let Ok(pixel_count) = checked_pixel_count(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Ok(rgba_len) = checked_rgba_len(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if rgba_len > MAX_WASM_SINGLE_ALLOC_BYTES || rgba_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if src_rgba_ptr.is_null()
        || effective_height_ptr.is_null()
        || raw_height_ptr.is_null()
        || params_f32_ptr.is_null()
        || out_rgba_ptr.is_null()
        || out_metrics_f32_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for addr in [
        effective_height_ptr as usize,
        raw_height_ptr as usize,
        params_f32_ptr as usize,
        out_metrics_f32_ptr as usize,
    ] {
        if !aligned_non_null::<f32>(addr) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let hf_bytes = pixel_count * 4;
    let mut_ranges = [
        (out_rgba_ptr as usize, rgba_len),
        (out_metrics_f32_ptr as usize, 20),
    ];
    if !pairwise_disjoint(&mut_ranges) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for &(ma, ml) in &mut_ranges {
        if ranges_overlap(ma, ml, src_rgba_ptr as usize, rgba_len)
            || ranges_overlap(ma, ml, effective_height_ptr as usize, hf_bytes)
            || ranges_overlap(ma, ml, raw_height_ptr as usize, hf_bytes)
            || ranges_overlap(ma, ml, params_f32_ptr as usize, 20)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    // SAFETY: 읽기 전용 높이장 에일리어싱 허용 및 가변 출력 완전 비중첩 검증 완료.
    let (src, eff_h, raw_h, params_slice, out_rgba, out_m) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, rgba_len),
            slice::from_raw_parts(effective_height_ptr, pixel_count),
            slice::from_raw_parts(raw_height_ptr, pixel_count),
            slice::from_raw_parts(params_f32_ptr, 5),
            slice::from_raw_parts_mut(out_rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(out_metrics_f32_ptr, 5),
        )
    };
    let Ok(p5) = <&[f32; 5]>::try_from(params_slice) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    match apply_impasto_sobel_relief_rgba(src, eff_h, raw_h, width, height, p5, out_rgba) {
        Ok(metrics) => {
            out_m.copy_from_slice(&metrics);
            count_to_i32(metrics[0] as usize)
        }
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 이종 매체 상호작용 3종(`0=wax-resist`, `1=kneaded-eraser`, `2=blending-stump`) FFI 진입점.
///
/// # Safety
/// 비-null 포인터는 정렬 유효 메모리이며 출력 버퍼는 입력 및 상호 간 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_apply_cross_media_rgba(
    mode: u32,
    base_rgba_ptr: *const u8,
    paper_heights_ptr: *const f32,
    aux_mask_ptr: *const f32,
    watercolor_rgba_ptr: *const u8,
    watercolor_mask_ptr: *const f32,
    width: u32,
    height: u32,
    params_f32_ptr: *const f32,
    out_rgba_ptr: *mut u8,
    out_metrics_f32_ptr: *mut f32,
) -> i32 {
    if mode > 2 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let Ok(pixel_count) = checked_pixel_count(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Ok(rgba_len) = checked_rgba_len(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if rgba_len > MAX_WASM_SINGLE_ALLOC_BYTES || rgba_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if base_rgba_ptr.is_null()
        || paper_heights_ptr.is_null()
        || params_f32_ptr.is_null()
        || out_rgba_ptr.is_null()
        || out_metrics_f32_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for addr in [
        paper_heights_ptr as usize,
        params_f32_ptr as usize,
        out_metrics_f32_ptr as usize,
    ] {
        if !aligned_non_null::<f32>(addr) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    for opt_f32 in [aux_mask_ptr as usize, watercolor_mask_ptr as usize] {
        if opt_f32 != 0 && !opt_f32.is_multiple_of(mem::align_of::<f32>()) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let f32_bytes = pixel_count * 4;
    let mut_ranges = [
        (out_rgba_ptr as usize, rgba_len),
        (out_metrics_f32_ptr as usize, 36),
    ];
    if !pairwise_disjoint(&mut_ranges) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for &(ma, ml) in &mut_ranges {
        if ranges_overlap(ma, ml, base_rgba_ptr as usize, rgba_len)
            || ranges_overlap(ma, ml, paper_heights_ptr as usize, f32_bytes)
            || ranges_overlap(ma, ml, params_f32_ptr as usize, 36)
            || (!aux_mask_ptr.is_null() && ranges_overlap(ma, ml, aux_mask_ptr as usize, f32_bytes))
            || (!watercolor_rgba_ptr.is_null()
                && ranges_overlap(ma, ml, watercolor_rgba_ptr as usize, rgba_len))
            || (!watercolor_mask_ptr.is_null()
                && ranges_overlap(ma, ml, watercolor_mask_ptr as usize, f32_bytes))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }

    // SAFETY: 모든 선택적/필수 포인터 정렬·상한·가변 비중첩 검증 완료.
    let (base, ph, aux, wc_rgba, wc_mask, params_slice, out_rgba, out_m) = unsafe {
        (
            slice::from_raw_parts(base_rgba_ptr, rgba_len),
            slice::from_raw_parts(paper_heights_ptr, pixel_count),
            if aux_mask_ptr.is_null() {
                None
            } else {
                Some(slice::from_raw_parts(aux_mask_ptr, pixel_count))
            },
            if watercolor_rgba_ptr.is_null() {
                None
            } else {
                Some(slice::from_raw_parts(watercolor_rgba_ptr, rgba_len))
            },
            if watercolor_mask_ptr.is_null() {
                None
            } else {
                Some(slice::from_raw_parts(watercolor_mask_ptr, pixel_count))
            },
            slice::from_raw_parts(params_f32_ptr, 9),
            slice::from_raw_parts_mut(out_rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(out_metrics_f32_ptr, 9),
        )
    };
    let Ok(p9) = <&[f32; 9]>::try_from(params_slice) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    match apply_cross_media_rgba(
        mode, base, ph, aux, wc_rgba, wc_mask, width, height, p9, out_rgba,
    ) {
        Ok(metrics) => {
            out_m.copy_from_slice(&metrics);
            count_to_i32(metrics[0] as usize)
        }
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 웹툰 핀홀·컬러 블리드 스캔(`mode=0`) 및 원클릭 Auto-Seal/Auto-Trim(`mode=1`) FFI 진입점.
///
/// # Safety
/// 모든 비-null 포인터는 정렬 유효 메모리이며 출력 버퍼끼리 및 입력 버퍼와 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scan_and_seal_pinhole_bleed_rgba(
    mode: u32,
    lineart_rgba_ptr: *const u8,
    flat_rgba_ptr: *const u8,
    width: u32,
    height: u32,
    opts_f32_ptr: *const f32,
    out_defect_map_i32_ptr: *mut i32,
    out_defect_records_f32_ptr: *mut f32,
    max_defects: u32,
    out_rgba_ptr: *mut u8,
    out_summary_u32_ptr: *mut u32,
) -> i32 {
    if mode > 1 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let Ok(total_px) = checked_pixel_count(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Ok(rgba_len) = checked_rgba_len(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if rgba_len > MAX_WASM_SINGLE_ALLOC_BYTES || rgba_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if lineart_rgba_ptr.is_null()
        || flat_rgba_ptr.is_null()
        || opts_f32_ptr.is_null()
        || out_defect_map_i32_ptr.is_null()
        || out_summary_u32_ptr.is_null()
        || (max_defects > 0 && out_defect_records_f32_ptr.is_null())
        || !aligned_non_null::<f32>(opts_f32_ptr as usize)
        || !aligned_non_null::<i32>(out_defect_map_i32_ptr as usize)
        || !aligned_non_null::<u32>(out_summary_u32_ptr as usize)
        || (max_defects > 0 && !aligned_non_null::<f32>(out_defect_records_f32_ptr as usize))
        || (mode == 1 && out_rgba_ptr.is_null())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let Some(rec_floats) = (max_defects as usize).checked_mul(PINHOLE_BLEED_RECORD_STRIDE) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(rec_bytes) = rec_floats.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if rec_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || rec_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }

    let map_bytes = total_px * 4;
    let sum_bytes = PINHOLE_BLEED_SUMMARY_LEN * 4;
    let mut mut_ranges: Vec<(usize, usize)> = vec![
        (out_defect_map_i32_ptr as usize, map_bytes),
        (out_summary_u32_ptr as usize, sum_bytes),
    ];
    if rec_bytes > 0 {
        mut_ranges.push((out_defect_records_f32_ptr as usize, rec_bytes));
    }
    if !out_rgba_ptr.is_null() {
        mut_ranges.push((out_rgba_ptr as usize, rgba_len));
    }
    if !pairwise_disjoint(&mut_ranges) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for &(ma, ml) in &mut_ranges {
        if ranges_overlap(ma, ml, lineart_rgba_ptr as usize, rgba_len)
            || ranges_overlap(ma, ml, flat_rgba_ptr as usize, rgba_len)
            || ranges_overlap(ma, ml, opts_f32_ptr as usize, 36)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }

    // SAFETY: 모든 입출력 슬라이스 정렬·상한·가변 비중첩 검증 완료.
    let (lineart, flat, opts_slice, out_map, out_rec, out_rgba, out_sum) = unsafe {
        let recs = if rec_floats == 0 {
            &mut [][..]
        } else {
            slice::from_raw_parts_mut(out_defect_records_f32_ptr, rec_floats)
        };
        let dst_opt = if out_rgba_ptr.is_null() {
            None
        } else {
            Some(slice::from_raw_parts_mut(out_rgba_ptr, rgba_len))
        };
        (
            slice::from_raw_parts(lineart_rgba_ptr, rgba_len),
            slice::from_raw_parts(flat_rgba_ptr, rgba_len),
            slice::from_raw_parts(opts_f32_ptr, 9),
            slice::from_raw_parts_mut(out_defect_map_i32_ptr, total_px),
            recs,
            dst_opt,
            slice::from_raw_parts_mut(out_summary_u32_ptr, PINHOLE_BLEED_SUMMARY_LEN),
        )
    };
    let Ok(opts9) = <&[f32; 9]>::try_from(opts_slice) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    match scan_and_seal_pinhole_bleed_rgba(
        mode == 1,
        lineart,
        flat,
        width,
        height,
        opts9,
        out_map,
        out_rec,
        out_rgba,
    ) {
        Ok(summary) => {
            out_sum.copy_from_slice(&summary);
            count_to_i32((summary[2] + summary[3]) as usize)
        }
        Err(ref e) => error_to_ffi_code(e),
    }
}
