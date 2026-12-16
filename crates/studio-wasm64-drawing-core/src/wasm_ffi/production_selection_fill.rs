//! 프로덕션 선택 영역·올가미 스캔라인·ColorToAlpha·AlphaLock·Shrink·GrabCut C-ABI FFI 진입점.

use std::mem;
use std::slice;

use crate::production_selection_fill_kernel::{
    apply_alpha_lock_raster_rgba, apply_color_to_alpha_rgba, build_color_range_mask_redmean,
    rasterize_lasso_polygon_mask,
};
use crate::production_selection_segment_kernel::{
    compute_shrink_selection_inward_mask, run_grabcut_potts_segmentation,
};
use crate::{checked_pixel_count, checked_rgba_len};

use super::{
    count_to_i32, error_to_ffi_code, ranges_overlap, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OVERFLOW,
    MAX_WASM_SINGLE_ALLOC_BYTES,
};

/// Redmean 색상 범위 마스크 생성 (`flags`: bit0=`invert`, bit1=`anti_alias`).
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `out_mask_ptr`은 비중첩 `width * height`바이트 유효 버퍼여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_color_range_mask_redmean(
    rgba_ptr: *const u8,
    width: u32,
    height: u32,
    sr: f32,
    sg: f32,
    sb: f32,
    fuzziness: f32,
    flags: u32,
    out_mask_ptr: *mut u8,
) -> i32 {
    if rgba_ptr.is_null() || out_mask_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pixel_count = match checked_pixel_count(width, height) {
        Ok(n) => n,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    if ranges_overlap(
        rgba_ptr as usize,
        rgba_len,
        out_mask_ptr as usize,
        pixel_count,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·크기·비중첩 검증 완료.
    let (rgba, out_mask) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(out_mask_ptr, pixel_count),
        )
    };
    match build_color_range_mask_redmean(
        rgba,
        width,
        height,
        sr,
        sg,
        sb,
        fuzziness,
        (flags & 1) != 0,
        (flags & 2) != 0,
        out_mask,
    ) {
        Ok(nz) => count_to_i32(nz),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 올가미 다각형 스캔라인 채움 마스크 래스터화 (`fill_rule`: `0=even-odd`, `1=non-zero`).
/// `out_bounds_ptr`: null 또는 4바이트 정렬 `i32[4]` (`[min_x, min_y, max_x, max_y]`).
///
/// # Safety
/// `pts_ptr`은 `point_count * 2`개의 `f32`, `out_mask_ptr`은 `width * height`바이트 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_rasterize_lasso_polygon_mask(
    pts_ptr: *const f32,
    point_count: u32,
    width: u32,
    height: u32,
    fill_rule: u32,
    out_mask_ptr: *mut u8,
    out_bounds_ptr: *mut i32,
) -> i32 {
    if out_mask_ptr.is_null() || (point_count > 0 && pts_ptr.is_null()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if (point_count > 0 && !(pts_ptr as usize).is_multiple_of(mem::align_of::<f32>()))
        || (!out_bounds_ptr.is_null()
            && !(out_bounds_ptr as usize).is_multiple_of(mem::align_of::<i32>()))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pixel_count = match checked_pixel_count(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let Some(pt_floats) = (point_count as usize).checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(pt_bytes) = pt_floats.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if pt_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || pt_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if (pt_bytes > 0
        && ranges_overlap(
            pts_ptr as usize,
            pt_bytes,
            out_mask_ptr as usize,
            pixel_count,
        ))
        || (!out_bounds_ptr.is_null()
            && ranges_overlap(
                out_bounds_ptr as usize,
                16,
                out_mask_ptr as usize,
                pixel_count,
            ))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·출력 비중첩 검증 완료.
    let (pts, out_mask) = unsafe {
        let p = if pt_floats == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(pts_ptr, pt_floats)
        };
        (p, slice::from_raw_parts_mut(out_mask_ptr, pixel_count))
    };
    match rasterize_lasso_polygon_mask(pts, width, height, fill_rule != 0, out_mask) {
        Ok(res) => {
            if !out_bounds_ptr.is_null() {
                // SAFETY: null 및 4바이트 정렬·비중첩 검증 완료.
                let bounds = unsafe { slice::from_raw_parts_mut(out_bounds_ptr, 4) };
                bounds.copy_from_slice(&res[1..5]);
            }
            res[0]
        }
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 색상을 투명도로 변환 (`studio-color-to-alpha.ts` 제자리 변환).
///
/// # Safety
/// `rgba_ptr`은 `pixel_count * 4`바이트 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_color_to_alpha_rgba(
    rgba_ptr: *mut u8,
    pixel_count: u32,
    kr: f32,
    kg: f32,
    kb: f32,
    strength: f32,
) -> i32 {
    if pixel_count == 0 {
        return 0;
    }
    if rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(byte_len) = (pixel_count as usize).checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if byte_len > MAX_WASM_SINGLE_ALLOC_BYTES || byte_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    // SAFETY: null·오버플로 검증 완료.
    let rgba = unsafe { slice::from_raw_parts_mut(rgba_ptr, byte_len) };
    match apply_color_to_alpha_rgba(rgba, kr, kg, kb, strength) {
        Ok(px) => count_to_i32(px),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 알파 잠금 픽셀 합성 (`studio-alpha-lock.ts`).
///
/// # Safety
/// `lock_ptr`, `before_ptr`, `edited_ptr`, `out_ptr`은 `pixel_count * 4`바이트 유효 메모리이며 `out_ptr`은 입력들과 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_alpha_lock_rgba(
    lock_ptr: *const u8,
    before_ptr: *const u8,
    edited_ptr: *const u8,
    out_ptr: *mut u8,
    pixel_count: u32,
) -> i32 {
    if pixel_count == 0 {
        return 0;
    }
    if lock_ptr.is_null() || before_ptr.is_null() || edited_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(byte_len) = (pixel_count as usize).checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if byte_len > MAX_WASM_SINGLE_ALLOC_BYTES
        || byte_len > isize::MAX as usize
        || ranges_overlap(lock_ptr as usize, byte_len, out_ptr as usize, byte_len)
        || ranges_overlap(before_ptr as usize, byte_len, out_ptr as usize, byte_len)
        || ranges_overlap(edited_ptr as usize, byte_len, out_ptr as usize, byte_len)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·오버플로·출력 비중첩 검증 완료.
    let (lock_s, before_s, edited_s, out_s) = unsafe {
        (
            slice::from_raw_parts(lock_ptr, byte_len),
            slice::from_raw_parts(before_ptr, byte_len),
            slice::from_raw_parts(edited_ptr, byte_len),
            slice::from_raw_parts_mut(out_ptr, byte_len),
        )
    };
    match apply_alpha_lock_raster_rgba(lock_s, before_s, edited_s, out_s) {
        Ok(changed) => count_to_i32(changed),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// CSP 축소 선택 내부 범람 커널 (`packed_opts`: `color_tol | (alpha_thresh << 8) | (close_gap << 16) | (target_mode << 24) | (cutout << 28)`).
///
/// # Safety
/// `rgba_ptr`(`w*h*4`), `lasso_ptr`(`w*h`), `holes_ptr`(null 또는 `w*h`), `out_mask_ptr`(`w*h`), `out_stats_ptr`(null 또는 `u32[2]`)는 비중첩 유효 버퍼여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_shrink_selection_inward_mask(
    rgba_ptr: *const u8,
    lasso_ptr: *const u8,
    holes_ptr: *const u8,
    width: u32,
    height: u32,
    packed_opts: u32,
    min_hole_area: u32,
    out_mask_ptr: *mut u8,
    out_stats_ptr: *mut u32,
) -> i32 {
    if rgba_ptr.is_null() || lasso_ptr.is_null() || out_mask_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !out_stats_ptr.is_null() && !(out_stats_ptr as usize).is_multiple_of(mem::align_of::<u32>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let total = match checked_pixel_count(width, height) {
        Ok(n) => n,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    if ranges_overlap(rgba_ptr as usize, rgba_len, out_mask_ptr as usize, total)
        || ranges_overlap(lasso_ptr as usize, total, out_mask_ptr as usize, total)
        || (!holes_ptr.is_null()
            && ranges_overlap(holes_ptr as usize, total, out_mask_ptr as usize, total))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·크기·비중첩 검증 완료.
    let (rgba, lasso, holes, out_mask) = unsafe {
        let h = if holes_ptr.is_null() {
            &[][..]
        } else {
            slice::from_raw_parts(holes_ptr, total)
        };
        (
            slice::from_raw_parts(rgba_ptr, rgba_len),
            slice::from_raw_parts(lasso_ptr, total),
            h,
            slice::from_raw_parts_mut(out_mask_ptr, total),
        )
    };
    let color_tol = (packed_opts & 0xff) as u8;
    let alpha_thresh = ((packed_opts >> 8) & 0xff) as u8;
    let close_gap = ((packed_opts >> 16) & 0xff) as u8;
    let target_mode = ((packed_opts >> 24) & 0x0f) as u8;
    let cutout = ((packed_opts >> 28) & 1) != 0;

    match compute_shrink_selection_inward_mask(
        rgba,
        lasso,
        holes,
        width,
        height,
        color_tol,
        alpha_thresh,
        close_gap,
        target_mode,
        cutout,
        min_hole_area,
        out_mask,
    ) {
        Ok(stats) => {
            if !out_stats_ptr.is_null() {
                // SAFETY: null 및 정렬 검증 완료.
                let st = unsafe { slice::from_raw_parts_mut(out_stats_ptr, 2) };
                st.copy_from_slice(&stats);
            }
            count_to_i32(stats[0] as usize)
        }
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 결정적 대각 GMM + Potts 인접 평활화 GrabCut 전경/배경 분할.
///
/// # Safety
/// `rgb_ptr`은 `width * height * 3`바이트, `out_labels_ptr`은 비중첩 `width * height`바이트 유효 버퍼여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_grabcut_potts_segment(
    rgb_ptr: *const u8,
    width: u32,
    height: u32,
    rx: u32,
    ry: u32,
    rw: u32,
    rh: u32,
    iter_count: u32,
    rng_seed: i32,
    out_labels_ptr: *mut u8,
) -> i32 {
    if rgb_ptr.is_null() || out_labels_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pixel_count = match checked_pixel_count(width, height) {
        Ok(n) => n,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let Some(rgb_len) = pixel_count.checked_mul(3) else {
        return FFI_ERR_OVERFLOW;
    };
    if rgb_len > MAX_WASM_SINGLE_ALLOC_BYTES || rgb_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if ranges_overlap(
        rgb_ptr as usize,
        rgb_len,
        out_labels_ptr as usize,
        pixel_count,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·오버플로·비중첩 검증 완료.
    let (rgb, out_labels) = unsafe {
        (
            slice::from_raw_parts(rgb_ptr, rgb_len),
            slice::from_raw_parts_mut(out_labels_ptr, pixel_count),
        )
    };
    match run_grabcut_potts_segmentation(
        rgb,
        width,
        height,
        [rx, ry, rw, rh],
        iter_count,
        rng_seed,
        out_labels,
    ) {
        Ok(fg_count) => count_to_i32(fg_count),
        Err(ref e) => error_to_ffi_code(e),
    }
}
