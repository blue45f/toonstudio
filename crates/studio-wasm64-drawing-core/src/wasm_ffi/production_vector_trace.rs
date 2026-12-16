//! 프로덕션 곡선 스무딩 · 이면군 대칭 · 기하 왜곡 · 메시 리퀴파이 · 이미지 트레이스 양자화 C-ABI FFI 진입점.

use std::mem;
use std::slice;

use crate::production_vector_trace_kernel::{
    apply_geometric_distort_rgba, apply_mesh_liquify_points, expand_dihedral_symmetry_points,
    quantize_image_trace_layers, smooth_polyline_around_anchor,
};
use crate::{checked_pixel_count, checked_rgba_len};

use super::{
    count_to_i32, error_to_ffi_code, ranges_overlap, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OVERFLOW,
    MAX_WASM_SINGLE_ALLOC_BYTES,
};

/// 앵커 주변 호길이 반경 Catmull-Rom 곡선 스무딩 (`studio-curve-smoothing.ts`).
///
/// # Safety
/// `pts_ptr` 및 `out_ptr`은 8바이트 정렬된 `point_count * 2`개의 `f64` 비중첩 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_smooth_polyline_around_anchor(
    pts_ptr: *const f64,
    point_count: u32,
    anchor_index: u32,
    strength: f64,
    radius: f64,
    out_ptr: *mut f64,
) -> i32 {
    if point_count == 0 {
        return 0;
    }
    if pts_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align = mem::align_of::<f64>();
    if !(pts_ptr as usize).is_multiple_of(align) || !(out_ptr as usize).is_multiple_of(align) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(elem_len) = (point_count as usize).checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(byte_len) = elem_len.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    if byte_len > MAX_WASM_SINGLE_ALLOC_BYTES || byte_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if ranges_overlap(pts_ptr as usize, byte_len, out_ptr as usize, byte_len) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (pts, out) = unsafe {
        (
            slice::from_raw_parts(pts_ptr, elem_len),
            slice::from_raw_parts_mut(out_ptr, elem_len),
        )
    };
    match smooth_polyline_around_anchor(pts, anchor_index as usize, strength, radius, out) {
        Ok(n) => count_to_i32(n),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 이면군 $D_N$ 대칭/칼레이도스코프 좌표 일괄 확장 (`flags`: bit0=`mirror`, bit1=`include_primary`).
///
/// # Safety
/// `pts_ptr`은 `point_count * 2`개의 `f64`, `out_ptr`은 `out_point_cap * 2`개의 `f64` 비중첩 유효 버퍼여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_expand_dihedral_symmetry_points(
    pts_ptr: *const f64,
    point_count: u32,
    cx: f64,
    cy: f64,
    segments: u32,
    flags: u32,
    out_ptr: *mut f64,
    out_point_cap: u32,
) -> i32 {
    if point_count == 0 {
        return 0;
    }
    if pts_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align = mem::align_of::<f64>();
    if !(pts_ptr as usize).is_multiple_of(align) || !(out_ptr as usize).is_multiple_of(align) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(in_elems) = (point_count as usize).checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(out_elems) = (out_point_cap as usize).checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(in_bytes) = in_elems.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(out_bytes) = out_elems.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    if in_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
        || out_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
        || in_bytes > isize::MAX as usize
        || out_bytes > isize::MAX as usize
        || ranges_overlap(pts_ptr as usize, in_bytes, out_ptr as usize, out_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (pts, out) = unsafe {
        (
            slice::from_raw_parts(pts_ptr, in_elems),
            slice::from_raw_parts_mut(out_ptr, out_elems),
        )
    };
    match expand_dihedral_symmetry_points(
        pts,
        cx,
        cy,
        segments,
        (flags & 1) != 0,
        (flags & 2) != 0,
        out,
    ) {
        Ok(total_pts) => count_to_i32(total_pts),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 기하 왜곡 필터 (`0=twirl`, `1=ripple`, `2=pinch`, `3=wave`).
///
/// # Safety
/// `src_ptr` 및 `dst_ptr`은 `width * height * 4`바이트 비중첩 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_geometric_distort_rgba(
    src_ptr: *const u8,
    dst_ptr: *mut u8,
    width: u32,
    height: u32,
    mode: u32,
    amount: f64,
    scale: f64,
) -> i32 {
    if src_ptr.is_null() || dst_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    if ranges_overlap(src_ptr as usize, rgba_len, dst_ptr as usize, rgba_len) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·크기·비중첩 검증 완료.
    let (src, dst) = unsafe {
        (
            slice::from_raw_parts(src_ptr, rgba_len),
            slice::from_raw_parts_mut(dst_ptr, rgba_len),
        )
    };
    match apply_geometric_distort_rgba(src, dst, width, height, mode, amount, scale) {
        Ok(px) => count_to_i32(px),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 메시 워프·벡터 점군 리퀴파이 브러시 (`params_ptr`: `f64[6]` = `[cx, cy, prev_x, prev_y, radius, strength]`).
///
/// # Safety
/// `pts_ptr`, `params_ptr`, `out_ptr`은 8바이트 정렬된 유효 `f64` 버퍼이며 `out_ptr`은 입력들과 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_mesh_liquify_points(
    pts_ptr: *const f64,
    point_count: u32,
    params_ptr: *const f64,
    mode: u32,
    out_ptr: *mut f64,
) -> i32 {
    if point_count == 0 {
        return 0;
    }
    if pts_ptr.is_null() || params_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align = mem::align_of::<f64>();
    if !(pts_ptr as usize).is_multiple_of(align)
        || !(params_ptr as usize).is_multiple_of(align)
        || !(out_ptr as usize).is_multiple_of(align)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(elem_len) = (point_count as usize).checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(byte_len) = elem_len.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    if byte_len > MAX_WASM_SINGLE_ALLOC_BYTES || byte_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if ranges_overlap(pts_ptr as usize, byte_len, out_ptr as usize, byte_len)
        || ranges_overlap(params_ptr as usize, 48, out_ptr as usize, byte_len)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·출력 비중첩 검증 완료.
    let (pts, p, out) = unsafe {
        (
            slice::from_raw_parts(pts_ptr, elem_len),
            &*params_ptr.cast::<[f64; 6]>(),
            slice::from_raw_parts_mut(out_ptr, elem_len),
        )
    };
    match apply_mesh_liquify_points(pts, p[0], p[1], p[2], p[3], p[4], p[5], mode, out) {
        Ok(cnt) => count_to_i32(cnt),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 이미지 트레이스 색상 레이어 양자화 (`flags_and_min_px`: bit0=`lineart_mode`, upper 31 bits=`min_layer_pixels`).
///
/// # Safety
/// `rgba_ptr`(`w*h*4`), `out_masks_ptr`(`w*h*max_layers_cap`), `out_meta_ptr`(4B 정렬 `u32[max_layers_cap*4]`)은 비중첩 유효 버퍼여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_quantize_image_trace_layers(
    rgba_ptr: *const u8,
    width: u32,
    height: u32,
    max_colors: u32,
    flags_and_min_px: u32,
    ink_luma_threshold: f64,
    out_masks_ptr: *mut u8,
    max_layers_cap: u32,
    out_meta_ptr: *mut u32,
) -> i32 {
    if rgba_ptr.is_null()
        || out_masks_ptr.is_null()
        || out_meta_ptr.is_null()
        || max_layers_cap == 0
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !(out_meta_ptr as usize).is_multiple_of(mem::align_of::<u32>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pixel_total = match checked_pixel_count(width, height) {
        Ok(n) => n,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= MAX_WASM_SINGLE_ALLOC_BYTES && n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let Some(masks_len) = pixel_total.checked_mul(max_layers_cap as usize) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(meta_elems) = (max_layers_cap as usize).checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(meta_bytes) = meta_elems.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if masks_len > MAX_WASM_SINGLE_ALLOC_BYTES
        || masks_len > isize::MAX as usize
        || meta_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
        || meta_bytes > isize::MAX as usize
    {
        return FFI_ERR_OVERFLOW;
    }
    if ranges_overlap(
        rgba_ptr as usize,
        rgba_len,
        out_masks_ptr as usize,
        masks_len,
    ) || ranges_overlap(
        rgba_ptr as usize,
        rgba_len,
        out_meta_ptr as usize,
        meta_bytes,
    ) || ranges_overlap(
        out_masks_ptr as usize,
        masks_len,
        out_meta_ptr as usize,
        meta_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (rgba, masks, meta) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(out_masks_ptr, masks_len),
            slice::from_raw_parts_mut(out_meta_ptr, meta_elems),
        )
    };
    let lineart = (flags_and_min_px & 1) != 0;
    let min_px = flags_and_min_px >> 1;
    match quantize_image_trace_layers(
        rgba,
        width,
        height,
        max_colors,
        lineart,
        ink_luma_threshold,
        min_px,
        masks,
        meta,
    ) {
        Ok(layers) => count_to_i32(layers),
        Err(ref e) => error_to_ffi_code(e),
    }
}
