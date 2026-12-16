use super::*;
/// 선형 메모리 제로카피 비재귀 스캔라인 RGBA8 플러드 필 C-ABI 진입점 (`pro-raster-tools` 피처 전용).
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `boundary_mask_ptr`은 null 또는 `width * height`바이트,
/// `out_dirty_rect_ptr`은 null 또는 4바이트 정렬된 `u32[4]` 버퍼이며 서로 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_flood_fill_rgba(
    rgba_ptr: *mut u8,
    boundary_mask_ptr: *const u8,
    width: u32,
    height: u32,
    seed_x: u32,
    seed_y: u32,
    fill_rgba_packed: u32,
    tolerance: u32,
    gap_closing_radius: u32,
    out_dirty_rect_ptr: *mut u32,
) -> i32 {
    if tolerance > 255 || gap_closing_radius > u32::from(MAX_GAP_CLOSING_RADIUS) {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if rgba_ptr.is_null()
        || (!out_dirty_rect_ptr.is_null() && !aligned_non_null::<u32>(out_dirty_rect_ptr as usize))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pixel_count = match checked_pixel_count(width, height) {
        Ok(p) => p,
        Err(ref err) => return pro_error_to_ffi_code(err),
    };
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref err) => return pro_error_to_ffi_code(err),
    };
    let rect_bytes = if out_dirty_rect_ptr.is_null() {
        0
    } else {
        DIRTY_RECT_FFI_U32_LEN * mem::size_of::<u32>()
    };
    let mask_bytes = if boundary_mask_ptr.is_null() {
        0
    } else {
        pixel_count
    };
    if ranges_overlap(
        rgba_ptr as usize,
        rgba_len,
        boundary_mask_ptr as usize,
        mask_bytes,
    ) || ranges_overlap(
        rgba_ptr as usize,
        rgba_len,
        out_dirty_rect_ptr as usize,
        rect_bytes,
    ) || ranges_overlap(
        boundary_mask_ptr as usize,
        mask_bytes,
        out_dirty_rect_ptr as usize,
        rect_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (rgba, mask_opt) = unsafe {
        (
            slice::from_raw_parts_mut(rgba_ptr, rgba_len),
            if boundary_mask_ptr.is_null() {
                None
            } else {
                Some(slice::from_raw_parts(boundary_mask_ptr, pixel_count))
            },
        )
    };
    let cfg = FloodFillConfig {
        tolerance: tolerance as u8,
        gap_closing_radius: gap_closing_radius as u8,
    };
    match flood_fill_rgba_scanline(
        rgba,
        width,
        height,
        seed_x,
        seed_y,
        fill_rgba_packed.to_le_bytes(),
        &cfg,
        mask_opt,
    ) {
        Ok(res) => {
            if !out_dirty_rect_ptr.is_null() {
                // SAFETY: `out_dirty_rect_ptr`은 정렬·비중첩 검증 완료된 `u32[4]` 버퍼다.
                unsafe {
                    *out_dirty_rect_ptr.cast::<[u32; DIRTY_RECT_FFI_U32_LEN]>() = [
                        res.dirty_rect.x,
                        res.dirty_rect.y,
                        res.dirty_rect.width,
                        res.dirty_rect.height,
                    ];
                }
            }
            count_to_i32(res.filled_pixels)
        }
        Err(ref err) => pro_error_to_ffi_code(err),
    }
}

/// 선형 메모리 제로카피 매직 완드 연속 영역 선택 마스크 C-ABI 진입점 (`pro-raster-tools` 피처 전용).
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `out_mask_ptr`은 `width * height`바이트,
/// `boundary_mask_ptr`은 null 또는 `width * height`바이트, `out_dirty_rect_ptr`은 null 또는 4바이트 정렬된 `u32[4]` 버퍼이며 출력 버퍼는 입력 및 서로 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_magic_wand_mask(
    rgba_ptr: *const u8,
    boundary_mask_ptr: *const u8,
    out_mask_ptr: *mut u8,
    width: u32,
    height: u32,
    seed_x: u32,
    seed_y: u32,
    tolerance: u32,
    gap_closing_radius: u32,
    anti_alias: u32,
    out_dirty_rect_ptr: *mut u32,
) -> i32 {
    if tolerance > 255 || gap_closing_radius > u32::from(MAX_GAP_CLOSING_RADIUS) || anti_alias > 1 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if rgba_ptr.is_null()
        || out_mask_ptr.is_null()
        || (!out_dirty_rect_ptr.is_null() && !aligned_non_null::<u32>(out_dirty_rect_ptr as usize))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pixel_count = match checked_pixel_count(width, height) {
        Ok(p) => p,
        Err(ref err) => return pro_error_to_ffi_code(err),
    };
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref err) => return pro_error_to_ffi_code(err),
    };
    let mask_in_bytes = if boundary_mask_ptr.is_null() {
        0
    } else {
        pixel_count
    };
    let rect_bytes = if out_dirty_rect_ptr.is_null() {
        0
    } else {
        DIRTY_RECT_FFI_U32_LEN * mem::size_of::<u32>()
    };
    let (om_a, dr_a) = (out_mask_ptr as usize, out_dirty_rect_ptr as usize);
    if ranges_overlap(om_a, pixel_count, rgba_ptr as usize, rgba_len)
        || ranges_overlap(om_a, pixel_count, boundary_mask_ptr as usize, mask_in_bytes)
        || ranges_overlap(om_a, pixel_count, dr_a, rect_bytes)
        || ranges_overlap(dr_a, rect_bytes, rgba_ptr as usize, rgba_len)
        || ranges_overlap(dr_a, rect_bytes, boundary_mask_ptr as usize, mask_in_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (rgba, bmask_opt, out_mask) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, rgba_len),
            if boundary_mask_ptr.is_null() {
                None
            } else {
                Some(slice::from_raw_parts(boundary_mask_ptr, pixel_count))
            },
            slice::from_raw_parts_mut(out_mask_ptr, pixel_count),
        )
    };
    let cfg = MagicWandConfig {
        tolerance: tolerance as u8,
        gap_closing_radius: gap_closing_radius as u8,
        anti_alias: anti_alias != 0,
    };
    match magic_wand_select_mask_into(
        rgba, width, height, seed_x, seed_y, &cfg, bmask_opt, out_mask,
    ) {
        Ok(stats) => {
            if !out_dirty_rect_ptr.is_null() {
                // SAFETY: `out_dirty_rect_ptr`은 정렬·비중첩 검증 완료된 `u32[4]` 버퍼다.
                unsafe {
                    *out_dirty_rect_ptr.cast::<[u32; DIRTY_RECT_FFI_U32_LEN]>() = [
                        stats.dirty_rect.x,
                        stats.dirty_rect.y,
                        stats.dirty_rect.width,
                        stats.dirty_rect.height,
                    ];
                }
            }
            count_to_i32(stats.selected_pixels)
        }
        Err(ref err) => pro_error_to_ffi_code(err),
    }
}

/// 선형 메모리 제로카피 마칭 앤츠(Marching Ants) 선택 윤곽선 추출 C-ABI 진입점 (`pro-raster-tools` 피처 전용).
///
/// `out_segments_ptr == null`이고 `max_segments == 0`이면 필요한 선분 개수만 반환한다.
///
/// # Safety
/// `mask_ptr`은 `width * height`바이트 유효 선형 메모리, `out_segments_ptr`은 null 또는
/// 4바이트 정렬된 `max_segments * 4`개의 `u32` 비중첩 유효 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_extract_marching_ants_segments(
    mask_ptr: *const u8,
    width: u32,
    height: u32,
    threshold: u32,
    out_segments_ptr: *mut u32,
    max_segments: u32,
) -> i32 {
    if threshold == 0 || threshold > 255 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if mask_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let cap = max_segments as usize;
    if out_segments_ptr.is_null() {
        if cap > 0 {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    } else if !(out_segments_ptr as usize).is_multiple_of(mem::align_of::<u32>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pixel_count = match checked_pixel_count(width, height) {
        Ok(p) if p <= isize::MAX as usize => p,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref err) => return pro_error_to_ffi_code(err),
    };
    let Some(seg_u32_len) = cap.checked_mul(MARCHING_ANT_SEGMENT_STRIDE) else {
        return FFI_ERR_OVERFLOW;
    };
    let seg_bytes = match checked_byte_len(seg_u32_len, mem::size_of::<u32>()) {
        Ok(b) => b,
        Err(code) => return code,
    };
    if !out_segments_ptr.is_null()
        && ranges_overlap(
            out_segments_ptr as usize,
            seg_bytes,
            mask_ptr as usize,
            pixel_count,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let mask = unsafe { slice::from_raw_parts(mask_ptr, pixel_count) };
    match extract_marching_ants_segments_with_threshold(mask, width, height, threshold as u8) {
        Ok(segments) => {
            if out_segments_ptr.is_null() {
                return count_to_i32(segments.len());
            }
            if segments.len() > cap {
                return FFI_ERR_BUFFER_LENGTH;
            }
            if !segments.is_empty() {
                // SAFETY: `segments.len() <= cap`이고 `out_segments_ptr`은 검증된 쓰기 가능 버퍼다.
                let out_seg = unsafe {
                    slice::from_raw_parts_mut(
                        out_segments_ptr,
                        segments.len() * MARCHING_ANT_SEGMENT_STRIDE,
                    )
                };
                for (dst, s) in out_seg
                    .as_chunks_mut::<MARCHING_ANT_SEGMENT_STRIDE>()
                    .0
                    .iter_mut()
                    .zip(segments.iter())
                {
                    dst[0] = s.x0;
                    dst[1] = s.y0;
                    dst[2] = s.x1;
                    dst[3] = s.y1;
                }
            }
            count_to_i32(segments.len())
        }
        Err(ref err) => pro_error_to_ffi_code(err),
    }
}
