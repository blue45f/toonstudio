//! 신규 4종 고속 드로잉 커널(`supergap_drawing_kernels`) C-ABI FFI 경계 모듈.

#![allow(unsafe_code)]

use core::mem;
use core::slice;

use crate::supergap_drawing_kernels::{
    halftone_rot_screen_u8, kuwahara_ink_smooth_rgba, polyline_intersect_erase_spans_f32,
    rgba_to_cmyk_gcr_u8, POLYLINE_ERASE_PARAM_LEN, POLYLINE_OUT_IX_STRIDE,
    POLYLINE_OUT_SPAN_STRIDE, POLYLINE_OUT_STATS_LEN, POLYLINE_STROKE_META_STRIDE,
};
use crate::{
    count_to_i32, ffi_range_valid, map_kernel_error, ranges_overlap, FFI_ERR_INVALID_DIMENSIONS,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS,
};

#[inline]
fn aligned_ok<T>(ptr_addr: usize) -> bool {
    ptr_addr == 0 || ptr_addr.is_multiple_of(mem::align_of::<T>())
}

/// 1. 2단 AABB 프리필터 평면 선분 교차 + 최근접 교차 구간 지우개 C-ABI 진입점.
///
/// # Safety
/// 모든 비-null 포인터는 타입 정렬·명시 길이·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_polyline_intersect_erase_spans_f32(
    pts_xy_ptr: *const f32,
    stroke_meta_ptr: *const u32,
    stroke_count: u32,
    total_points: u32,
    eraser_xy_ptr: *const f32,
    eraser_count: u32,
    half_widths_ptr: *const f32,
    params_ptr: *const f32,
    out_spans_ptr: *mut f32,
    out_span_cap: u32,
    out_ix_ptr: *mut f32,
    out_ix_cap: u32,
    out_stats_ptr: *mut u32,
) -> i32 {
    if params_ptr.is_null()
        || (stroke_count > 0 && stroke_meta_ptr.is_null())
        || (total_points > 0 && pts_xy_ptr.is_null())
        || (eraser_count > 0 && eraser_xy_ptr.is_null())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !aligned_ok::<f32>(pts_xy_ptr as usize)
        || !aligned_ok::<u32>(stroke_meta_ptr as usize)
        || !aligned_ok::<f32>(eraser_xy_ptr as usize)
        || !aligned_ok::<f32>(half_widths_ptr as usize)
        || !aligned_ok::<f32>(params_ptr as usize)
        || !aligned_ok::<f32>(out_spans_ptr as usize)
        || !aligned_ok::<f32>(out_ix_ptr as usize)
        || !aligned_ok::<u32>(out_stats_ptr as usize)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let Some(pts_f32_len) = (total_points as usize).checked_mul(2) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(pts_bytes) = pts_f32_len.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(meta_u32_len) = (stroke_count as usize).checked_mul(POLYLINE_STROKE_META_STRIDE) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(meta_bytes) = meta_u32_len.checked_mul(mem::size_of::<u32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(er_f32_len) = (eraser_count as usize).checked_mul(2) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(er_bytes) = er_f32_len.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(hw_bytes) = (total_points as usize).checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let param_bytes = POLYLINE_ERASE_PARAM_LEN * mem::size_of::<f32>();
    let Some(span_f32_len) = (out_span_cap as usize).checked_mul(POLYLINE_OUT_SPAN_STRIDE) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(span_bytes) = span_f32_len.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(ix_f32_len) = (out_ix_cap as usize).checked_mul(POLYLINE_OUT_IX_STRIDE) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(ix_bytes) = ix_f32_len.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let stats_bytes = POLYLINE_OUT_STATS_LEN * mem::size_of::<u32>();

    if (pts_bytes > 0 && !ffi_range_valid(pts_xy_ptr as usize, pts_bytes))
        || (meta_bytes > 0 && !ffi_range_valid(stroke_meta_ptr as usize, meta_bytes))
        || (er_bytes > 0 && !ffi_range_valid(eraser_xy_ptr as usize, er_bytes))
        || (!half_widths_ptr.is_null() && hw_bytes > 0 && !ffi_range_valid(half_widths_ptr as usize, hw_bytes))
        || !ffi_range_valid(params_ptr as usize, param_bytes)
        || (!out_spans_ptr.is_null() && span_bytes > 0 && !ffi_range_valid(out_spans_ptr as usize, span_bytes))
        || (!out_ix_ptr.is_null() && ix_bytes > 0 && !ffi_range_valid(out_ix_ptr as usize, ix_bytes))
        || (!out_stats_ptr.is_null() && !ffi_range_valid(out_stats_ptr as usize, stats_bytes))
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }

    let in_ranges = [
        (pts_xy_ptr as usize, pts_bytes),
        (stroke_meta_ptr as usize, meta_bytes),
        (eraser_xy_ptr as usize, er_bytes),
        (if half_widths_ptr.is_null() { 0 } else { half_widths_ptr as usize }, if half_widths_ptr.is_null() { 0 } else { hw_bytes }),
        (params_ptr as usize, param_bytes),
    ];
    let out_ranges = [
        (if out_spans_ptr.is_null() { 0 } else { out_spans_ptr as usize }, if out_spans_ptr.is_null() { 0 } else { span_bytes }),
        (if out_ix_ptr.is_null() { 0 } else { out_ix_ptr as usize }, if out_ix_ptr.is_null() { 0 } else { ix_bytes }),
        (if out_stats_ptr.is_null() { 0 } else { out_stats_ptr as usize }, if out_stats_ptr.is_null() { 0 } else { stats_bytes }),
    ];
    for &(oa, ol) in &out_ranges {
        if ol == 0 { continue; }
        for &(ia, il) in &in_ranges {
            if ranges_overlap(ia, il, oa, ol) {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }
    }
    if ranges_overlap(out_ranges[0].0, out_ranges[0].1, out_ranges[1].0, out_ranges[1].1)
        || ranges_overlap(out_ranges[0].0, out_ranges[0].1, out_ranges[2].0, out_ranges[2].1)
        || ranges_overlap(out_ranges[1].0, out_ranges[1].1, out_ranges[2].0, out_ranges[2].1)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: 모든 포인터의 null·정렬·범위·비중첩을 검증했다.
    let (pts, meta, eraser, hw, params, out_spans, out_ix, out_stats) = unsafe {
        let pts = if pts_f32_len == 0 { &[][..] } else { slice::from_raw_parts(pts_xy_ptr, pts_f32_len) };
        let meta = if meta_u32_len == 0 { &[][..] } else { slice::from_raw_parts(stroke_meta_ptr, meta_u32_len) };
        let eraser = if er_f32_len == 0 { &[][..] } else { slice::from_raw_parts(eraser_xy_ptr, er_f32_len) };
        let hw = if half_widths_ptr.is_null() || total_points == 0 {
            None
        } else {
            Some(slice::from_raw_parts(half_widths_ptr, total_points as usize))
        };
        let params = &*(params_ptr.cast::<[f32; POLYLINE_ERASE_PARAM_LEN]>());
        let out_spans = if out_spans_ptr.is_null() {
            None
        } else {
            Some(slice::from_raw_parts_mut(out_spans_ptr, span_f32_len))
        };
        let out_ix = if out_ix_ptr.is_null() || out_ix_cap == 0 {
            None
        } else {
            Some(slice::from_raw_parts_mut(out_ix_ptr, ix_f32_len))
        };
        let out_stats = if out_stats_ptr.is_null() {
            None
        } else {
            Some(slice::from_raw_parts_mut(out_stats_ptr, POLYLINE_OUT_STATS_LEN))
        };
        (pts, meta, eraser, hw, params, out_spans, out_ix, out_stats)
    };

    match polyline_intersect_erase_spans_f32(
        pts, meta, stroke_count, eraser, hw, params, out_spans, out_ix, out_stats,
    ) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}

#[cfg(test)]
mod tests {
    use alloc::vec;
    use crate::supergap_drawing_kernels::*;

    #[test]
    fn polyline_eraser_trims_overhang_at_intersection() {
        let pts = [0.0f32, 50.0, 100.0, 50.0, 50.0, 0.0, 50.0, 100.0];
        let meta = [0u32, 2, POLYLINE_FLAG_TARGET | POLYLINE_FLAG_REFER_OTHER, 0, 2, 2, POLYLINE_FLAG_TARGET | POLYLINE_FLAG_REFER_OTHER, 0];
        let (eraser, params) = ([80.0f32, 50.0], [4.0f32, 1e-6, 1e-3, 0.5, 0.0, 0.0]);
        let (mut out_spans, mut out_ix, mut stats) = ([0.0f32; 16], [0.0f32; 20], [0u32; 8]);
        let kept = polyline_intersect_erase_spans_f32(&pts, &meta, 2, &eraser, None, &params, Some(&mut out_spans), Some(&mut out_ix), Some(&mut stats)).unwrap();
        assert_eq!((kept, stats[1], stats[2]), (2, 1, 1));
        assert!((out_spans[2] - 50.0).abs() < 1e-4);
    }

    #[test]
    fn kuwahara_preserves_sharp_step_edge_and_smooths_flat() {
        let mut src = vec![0u8; 64 * 4];
        for y in 0..8usize {
            for x in 0..8usize {
                let v = if x < 4 { 30u8 } else { 220u8 };
                src[(y * 8 + x) * 4..(y * 8 + x) * 4 + 4].copy_from_slice(&[v, v, v, 255]);
            }
        }
        let mut dst = vec![0u8; src.len()];
        assert_eq!(kuwahara_ink_smooth_rgba(&src, &mut dst, 8, 8, 2).unwrap(), 64);
        assert_eq!((dst[(4 * 8 + 3) * 4], dst[(4 * 8 + 4) * 4]), (30, 220));
    }

    #[test]
    fn rgba_to_cmyk_gcr_and_tac_behave_exactly() {
        let rgba = [255u8, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 128, 20, 60, 120, 255];
        let (mut out400, mut out240) = ([0u8; 16], [0u8; 16]);
        assert_eq!(rgba_to_cmyk_gcr_u8(&rgba, &mut out400, 4, 400).unwrap(), 4);
        assert_eq!(&out400[0..8], &[0, 0, 0, 0, 0, 0, 0, 255]);
        assert_eq!(rgba_to_cmyk_gcr_u8(&rgba, &mut out240, 4, 240).unwrap(), 4);
        assert!((out240[12] as u32 + out240[13] as u32 + out240[14] as u32 + out240[15] as u32) * 100 / 255 <= 241);
    }

    #[test]
    fn halftone_supports_all_five_patterns_and_invert() {
        let mut src = vec![0u8; 256 * 4];
        for i in 0..256usize { src[i * 4..i * 4 + 4].copy_from_slice(&[120, 120, 120, 255]); }
        let (mut dst, mut dst_inv) = (vec![0u8; src.len()], vec![0u8; src.len()]);
        for pat in 0..=4u32 {
            assert_eq!(halftone_rot_screen_u8(&src, &mut dst, 16, 16, 4.0, 15.0, 100.0, pat | HALFTONE_FLAG_MONO).unwrap(), 256);
            assert_eq!(halftone_rot_screen_u8(&src, &mut dst_inv, 16, 16, 4.0, 15.0, 100.0, pat | HALFTONE_FLAG_MONO | HALFTONE_FLAG_INVERT).unwrap(), 256);
            assert_eq!(dst[0] as u16 + dst_inv[0] as u16, 255);
        }
    }
}

/// 2. O(W×H) 4사분면 Kuwahara 엣지 보존 평활 필터 C-ABI 진입점.
///
/// # Safety
/// `src_rgba_ptr`, `dst_rgba_ptr`는 `width * height * 4` 바이트의 비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_kuwahara_ink_smooth_rgba(
    src_rgba_ptr: *const u8,
    dst_rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    radius: u32,
) -> i32 {
    if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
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
    if !ffi_range_valid(src_rgba_ptr as usize, byte_len)
        || !ffi_range_valid(dst_rgba_ptr as usize, byte_len)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(src_rgba_ptr as usize, byte_len, dst_rgba_ptr as usize, byte_len) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·길이·범위·비중첩 검증 완료.
    let (src, dst) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, byte_len),
            slice::from_raw_parts_mut(dst_rgba_ptr, byte_len),
        )
    };
    match kuwahara_ink_smooth_rgba(src, dst, width, height, radius) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}

#[cfg(test)]
mod tests {
    use alloc::vec;
    use crate::supergap_drawing_kernels::*;

    #[test]
    fn polyline_eraser_trims_overhang_at_intersection() {
        let pts = [0.0f32, 50.0, 100.0, 50.0, 50.0, 0.0, 50.0, 100.0];
        let meta = [0u32, 2, POLYLINE_FLAG_TARGET | POLYLINE_FLAG_REFER_OTHER, 0, 2, 2, POLYLINE_FLAG_TARGET | POLYLINE_FLAG_REFER_OTHER, 0];
        let (eraser, params) = ([80.0f32, 50.0], [4.0f32, 1e-6, 1e-3, 0.5, 0.0, 0.0]);
        let (mut out_spans, mut out_ix, mut stats) = ([0.0f32; 16], [0.0f32; 20], [0u32; 8]);
        let kept = polyline_intersect_erase_spans_f32(&pts, &meta, 2, &eraser, None, &params, Some(&mut out_spans), Some(&mut out_ix), Some(&mut stats)).unwrap();
        assert_eq!((kept, stats[1], stats[2]), (2, 1, 1));
        assert!((out_spans[2] - 50.0).abs() < 1e-4);
    }

    #[test]
    fn kuwahara_preserves_sharp_step_edge_and_smooths_flat() {
        let mut src = vec![0u8; 64 * 4];
        for y in 0..8usize {
            for x in 0..8usize {
                let v = if x < 4 { 30u8 } else { 220u8 };
                src[(y * 8 + x) * 4..(y * 8 + x) * 4 + 4].copy_from_slice(&[v, v, v, 255]);
            }
        }
        let mut dst = vec![0u8; src.len()];
        assert_eq!(kuwahara_ink_smooth_rgba(&src, &mut dst, 8, 8, 2).unwrap(), 64);
        assert_eq!((dst[(4 * 8 + 3) * 4], dst[(4 * 8 + 4) * 4]), (30, 220));
    }

    #[test]
    fn rgba_to_cmyk_gcr_and_tac_behave_exactly() {
        let rgba = [255u8, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 128, 20, 60, 120, 255];
        let (mut out400, mut out240) = ([0u8; 16], [0u8; 16]);
        assert_eq!(rgba_to_cmyk_gcr_u8(&rgba, &mut out400, 4, 400).unwrap(), 4);
        assert_eq!(&out400[0..8], &[0, 0, 0, 0, 0, 0, 0, 255]);
        assert_eq!(rgba_to_cmyk_gcr_u8(&rgba, &mut out240, 4, 240).unwrap(), 4);
        assert!((out240[12] as u32 + out240[13] as u32 + out240[14] as u32 + out240[15] as u32) * 100 / 255 <= 241);
    }

    #[test]
    fn halftone_supports_all_five_patterns_and_invert() {
        let mut src = vec![0u8; 256 * 4];
        for i in 0..256usize { src[i * 4..i * 4 + 4].copy_from_slice(&[120, 120, 120, 255]); }
        let (mut dst, mut dst_inv) = (vec![0u8; src.len()], vec![0u8; src.len()]);
        for pat in 0..=4u32 {
            assert_eq!(halftone_rot_screen_u8(&src, &mut dst, 16, 16, 4.0, 15.0, 100.0, pat | HALFTONE_FLAG_MONO).unwrap(), 256);
            assert_eq!(halftone_rot_screen_u8(&src, &mut dst_inv, 16, 16, 4.0, 15.0, 100.0, pat | HALFTONE_FLAG_MONO | HALFTONE_FLAG_INVERT).unwrap(), 256);
            assert_eq!(dst[0] as u16 + dst_inv[0] as u16, 255);
        }
    }
}

/// 3. 흰 종이 알파 합성 GCR 100% + 선택적 TAC(240~400%) RGBA->CMYK 배치 변환 C-ABI 진입점.
///
/// # Safety
/// `rgba_ptr`, `out_cmyk_ptr`는 `pixel_count * 4` 바이트의 비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_rgba_to_cmyk_gcr_u8(
    rgba_ptr: *const u8,
    out_cmyk_ptr: *mut u8,
    pixel_count: u32,
    tac_limit_pct: u32,
) -> i32 {
    if rgba_ptr.is_null() || out_cmyk_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(byte_len) = (pixel_count as usize).checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if byte_len == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if !ffi_range_valid(rgba_ptr as usize, byte_len)
        || !ffi_range_valid(out_cmyk_ptr as usize, byte_len)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(rgba_ptr as usize, byte_len, out_cmyk_ptr as usize, byte_len) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·길이·범위·비중첩 검증 완료.
    let (src, dst) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, byte_len),
            slice::from_raw_parts_mut(out_cmyk_ptr, byte_len),
        )
    };
    match rgba_to_cmyk_gcr_u8(src, dst, pixel_count, tac_limit_pct) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}

#[cfg(test)]
mod tests {
    use alloc::vec;
    use crate::supergap_drawing_kernels::*;

    #[test]
    fn polyline_eraser_trims_overhang_at_intersection() {
        let pts = [0.0f32, 50.0, 100.0, 50.0, 50.0, 0.0, 50.0, 100.0];
        let meta = [0u32, 2, POLYLINE_FLAG_TARGET | POLYLINE_FLAG_REFER_OTHER, 0, 2, 2, POLYLINE_FLAG_TARGET | POLYLINE_FLAG_REFER_OTHER, 0];
        let (eraser, params) = ([80.0f32, 50.0], [4.0f32, 1e-6, 1e-3, 0.5, 0.0, 0.0]);
        let (mut out_spans, mut out_ix, mut stats) = ([0.0f32; 16], [0.0f32; 20], [0u32; 8]);
        let kept = polyline_intersect_erase_spans_f32(&pts, &meta, 2, &eraser, None, &params, Some(&mut out_spans), Some(&mut out_ix), Some(&mut stats)).unwrap();
        assert_eq!((kept, stats[1], stats[2]), (2, 1, 1));
        assert!((out_spans[2] - 50.0).abs() < 1e-4);
    }

    #[test]
    fn kuwahara_preserves_sharp_step_edge_and_smooths_flat() {
        let mut src = vec![0u8; 64 * 4];
        for y in 0..8usize {
            for x in 0..8usize {
                let v = if x < 4 { 30u8 } else { 220u8 };
                src[(y * 8 + x) * 4..(y * 8 + x) * 4 + 4].copy_from_slice(&[v, v, v, 255]);
            }
        }
        let mut dst = vec![0u8; src.len()];
        assert_eq!(kuwahara_ink_smooth_rgba(&src, &mut dst, 8, 8, 2).unwrap(), 64);
        assert_eq!((dst[(4 * 8 + 3) * 4], dst[(4 * 8 + 4) * 4]), (30, 220));
    }

    #[test]
    fn rgba_to_cmyk_gcr_and_tac_behave_exactly() {
        let rgba = [255u8, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 128, 20, 60, 120, 255];
        let (mut out400, mut out240) = ([0u8; 16], [0u8; 16]);
        assert_eq!(rgba_to_cmyk_gcr_u8(&rgba, &mut out400, 4, 400).unwrap(), 4);
        assert_eq!(&out400[0..8], &[0, 0, 0, 0, 0, 0, 0, 255]);
        assert_eq!(rgba_to_cmyk_gcr_u8(&rgba, &mut out240, 4, 240).unwrap(), 4);
        assert!((out240[12] as u32 + out240[13] as u32 + out240[14] as u32 + out240[15] as u32) * 100 / 255 <= 241);
    }

    #[test]
    fn halftone_supports_all_five_patterns_and_invert() {
        let mut src = vec![0u8; 256 * 4];
        for i in 0..256usize { src[i * 4..i * 4 + 4].copy_from_slice(&[120, 120, 120, 255]); }
        let (mut dst, mut dst_inv) = (vec![0u8; src.len()], vec![0u8; src.len()]);
        for pat in 0..=4u32 {
            assert_eq!(halftone_rot_screen_u8(&src, &mut dst, 16, 16, 4.0, 15.0, 100.0, pat | HALFTONE_FLAG_MONO).unwrap(), 256);
            assert_eq!(halftone_rot_screen_u8(&src, &mut dst_inv, 16, 16, 4.0, 15.0, 100.0, pat | HALFTONE_FLAG_MONO | HALFTONE_FLAG_INVERT).unwrap(), 256);
            assert_eq!(dst[0] as u16 + dst_inv[0] as u16, 255);
        }
    }
}

/// 4. 회전 격자 셀 평균 + 1px AA 망점 스크린 C-ABI 진입점.
///
/// # Safety
/// `src_rgba_ptr`, `dst_rgba_ptr`는 `width * height * 4` 바이트의 비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_halftone_rot_screen_u8(
    src_rgba_ptr: *const u8,
    dst_rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    dot_size: f32,
    angle_deg: f32,
    strength_pct: f32,
    mode_and_flags: u32,
) -> i32 {
    if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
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
    if !ffi_range_valid(src_rgba_ptr as usize, byte_len)
        || !ffi_range_valid(dst_rgba_ptr as usize, byte_len)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(src_rgba_ptr as usize, byte_len, dst_rgba_ptr as usize, byte_len) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·길이·범위·비중첩 검증 완료.
    let (src, dst) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, byte_len),
            slice::from_raw_parts_mut(dst_rgba_ptr, byte_len),
        )
    };
    match halftone_rot_screen_u8(
        src,
        dst,
        width,
        height,
        dot_size,
        angle_deg,
        strength_pct,
        mode_and_flags,
    ) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}

#[cfg(test)]
mod tests {
    use alloc::vec;
    use crate::supergap_drawing_kernels::*;

    #[test]
    fn polyline_eraser_trims_overhang_at_intersection() {
        let pts = [0.0f32, 50.0, 100.0, 50.0, 50.0, 0.0, 50.0, 100.0];
        let meta = [0u32, 2, POLYLINE_FLAG_TARGET | POLYLINE_FLAG_REFER_OTHER, 0, 2, 2, POLYLINE_FLAG_TARGET | POLYLINE_FLAG_REFER_OTHER, 0];
        let (eraser, params) = ([80.0f32, 50.0], [4.0f32, 1e-6, 1e-3, 0.5, 0.0, 0.0]);
        let (mut out_spans, mut out_ix, mut stats) = ([0.0f32; 16], [0.0f32; 20], [0u32; 8]);
        let kept = polyline_intersect_erase_spans_f32(&pts, &meta, 2, &eraser, None, &params, Some(&mut out_spans), Some(&mut out_ix), Some(&mut stats)).unwrap();
        assert_eq!((kept, stats[1], stats[2]), (2, 1, 1));
        assert!((out_spans[2] - 50.0).abs() < 1e-4);
    }

    #[test]
    fn kuwahara_preserves_sharp_step_edge_and_smooths_flat() {
        let mut src = vec![0u8; 64 * 4];
        for y in 0..8usize {
            for x in 0..8usize {
                let v = if x < 4 { 30u8 } else { 220u8 };
                src[(y * 8 + x) * 4..(y * 8 + x) * 4 + 4].copy_from_slice(&[v, v, v, 255]);
            }
        }
        let mut dst = vec![0u8; src.len()];
        assert_eq!(kuwahara_ink_smooth_rgba(&src, &mut dst, 8, 8, 2).unwrap(), 64);
        assert_eq!((dst[(4 * 8 + 3) * 4], dst[(4 * 8 + 4) * 4]), (30, 220));
    }

    #[test]
    fn rgba_to_cmyk_gcr_and_tac_behave_exactly() {
        let rgba = [255u8, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 128, 20, 60, 120, 255];
        let (mut out400, mut out240) = ([0u8; 16], [0u8; 16]);
        assert_eq!(rgba_to_cmyk_gcr_u8(&rgba, &mut out400, 4, 400).unwrap(), 4);
        assert_eq!(&out400[0..8], &[0, 0, 0, 0, 0, 0, 0, 255]);
        assert_eq!(rgba_to_cmyk_gcr_u8(&rgba, &mut out240, 4, 240).unwrap(), 4);
        assert!((out240[12] as u32 + out240[13] as u32 + out240[14] as u32 + out240[15] as u32) * 100 / 255 <= 241);
    }

    #[test]
    fn halftone_supports_all_five_patterns_and_invert() {
        let mut src = vec![0u8; 256 * 4];
        for i in 0..256usize { src[i * 4..i * 4 + 4].copy_from_slice(&[120, 120, 120, 255]); }
        let (mut dst, mut dst_inv) = (vec![0u8; src.len()], vec![0u8; src.len()]);
        for pat in 0..=4u32 {
            assert_eq!(halftone_rot_screen_u8(&src, &mut dst, 16, 16, 4.0, 15.0, 100.0, pat | HALFTONE_FLAG_MONO).unwrap(), 256);
            assert_eq!(halftone_rot_screen_u8(&src, &mut dst_inv, 16, 16, 4.0, 15.0, 100.0, pat | HALFTONE_FLAG_MONO | HALFTONE_FLAG_INVERT).unwrap(), 256);
            assert_eq!(dst[0] as u16 + dst_inv[0] as u16, 255);
        }
    }
}
