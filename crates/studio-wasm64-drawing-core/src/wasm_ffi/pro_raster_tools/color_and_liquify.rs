use super::*;
/// 선형 메모리 제로카피 RGBA8 → OKLCH(`f32[4]`) 일괄 변환 C-ABI 진입점 (`pro-raster-tools` 피처 전용).
///
/// # Safety
/// `rgba_ptr`은 `pixel_count * 4`바이트, `out_oklch_ptr`은 4바이트 정렬된 `pixel_count * 4`개의 `f32` 비중첩 유효 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_rgba_to_oklch_batch(
    rgba_ptr: *const u8,
    out_oklch_ptr: *mut f32,
    pixel_count: u32,
) -> i32 {
    let n = pixel_count as usize;
    if n == 0 {
        return 0;
    }
    if rgba_ptr.is_null() || !aligned_non_null::<f32>(out_oklch_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(elem_len) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    let (rgba_bytes, oklch_bytes) = match (
        checked_byte_len(elem_len, 1),
        checked_byte_len(elem_len, mem::size_of::<f32>()),
    ) {
        (Ok(a), Ok(b)) => (a, b),
        _ => return FFI_ERR_OVERFLOW,
    };
    if ranges_overlap(
        rgba_ptr as usize,
        rgba_bytes,
        out_oklch_ptr as usize,
        oklch_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (rgba, out_oklch) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, elem_len),
            slice::from_raw_parts_mut(out_oklch_ptr, elem_len),
        )
    };
    match rgba_to_oklch_batch(rgba, out_oklch) {
        Ok(processed) => count_to_i32(processed),
        Err(ref err) => pro_error_to_ffi_code(err),
    }
}

/// 선형 메모리 제로카피 OKLCH(`f32[4]`) → RGBA8 일괄 변환 C-ABI 진입점 (`pro-raster-tools` 피처 전용).
///
/// # Safety
/// `oklch_ptr`은 4바이트 정렬된 `pixel_count * 4`개의 `f32`, `out_rgba_ptr`은 `pixel_count * 4`바이트 비중첩 유효 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_oklch_to_rgba_batch(
    oklch_ptr: *const f32,
    out_rgba_ptr: *mut u8,
    pixel_count: u32,
) -> i32 {
    let n = pixel_count as usize;
    if n == 0 {
        return 0;
    }
    if !aligned_non_null::<f32>(oklch_ptr as usize) || out_rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(elem_len) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    let (oklch_bytes, rgba_bytes) = match (
        checked_byte_len(elem_len, mem::size_of::<f32>()),
        checked_byte_len(elem_len, 1),
    ) {
        (Ok(a), Ok(b)) => (a, b),
        _ => return FFI_ERR_OVERFLOW,
    };
    if ranges_overlap(
        oklch_ptr as usize,
        oklch_bytes,
        out_rgba_ptr as usize,
        rgba_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (oklch, out_rgba) = unsafe {
        (
            slice::from_raw_parts(oklch_ptr, elem_len),
            slice::from_raw_parts_mut(out_rgba_ptr, elem_len),
        )
    };
    match oklch_to_rgba_batch(oklch, out_rgba) {
        Ok(processed) => count_to_i32(processed),
        Err(ref err) => pro_error_to_ffi_code(err),
    }
}

/// 선형 메모리 제로카피 인쇄 출판용 RGBA8 → CMYK8(UCR/GCR) 일괄 변환 C-ABI 진입점 (`pro-raster-tools` 피처 전용).
///
/// # Safety
/// `rgba_ptr`과 `out_cmyk_ptr`은 `pixel_count > 0`일 때 `pixel_count * 4`바이트 비중첩 유효 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_rgba_to_cmyk_batch(
    rgba_ptr: *const u8,
    out_cmyk_ptr: *mut u8,
    pixel_count: u32,
    gcr_factor: f32,
) -> i32 {
    let n = pixel_count as usize;
    if n == 0 {
        return match rgba_to_cmyk_u8_batch(&[], &mut [], gcr_factor) {
            Ok(_) => 0,
            Err(ref err) => pro_error_to_ffi_code(err),
        };
    }
    if rgba_ptr.is_null() || out_cmyk_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(byte_len) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if byte_len > isize::MAX as usize
        || ranges_overlap(rgba_ptr as usize, byte_len, out_cmyk_ptr as usize, byte_len)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (rgba, out_cmyk) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, byte_len),
            slice::from_raw_parts_mut(out_cmyk_ptr, byte_len),
        )
    };
    match rgba_to_cmyk_u8_batch(rgba, out_cmyk, gcr_factor) {
        Ok(processed) => count_to_i32(processed),
        Err(ref err) => pro_error_to_ffi_code(err),
    }
}

/// 선형 메모리 제로카피 절차적 하프톤/스크린톤 RGBA8 렌더링 C-ABI 진입점 (`pro-raster-tools` 피처 전용).
///
/// `params_ptr`은 null(기본값) 또는 4바이트 정렬된 4개 `f32` 배열
/// `[cell_pitch_px, angle_deg, tone_density, softness]`를 가리킨다.
///
/// # Safety
/// `out_rgba_ptr`은 `width * height * 4`바이트, `src_rgba_ptr`은 null 또는 `width * height * 4`바이트,
/// `params_ptr`은 null 또는 4바이트 정렬된 4개 `f32` 버퍼이며 출력은 입력과 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_render_halftone_screentone(
    src_rgba_ptr: *const u8,
    out_rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    pattern: u32,
    ink_rgba_packed: u32,
    paper_rgba_packed: u32,
    params_ptr: *const f32,
) -> i32 {
    let Some(pat) = HalftonePattern::from_u32(pattern) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    if out_rgba_ptr.is_null()
        || (!params_ptr.is_null() && !aligned_non_null::<f32>(params_ptr as usize))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref err) => return pro_error_to_ffi_code(err),
    };
    let src_bytes = if src_rgba_ptr.is_null() { 0 } else { rgba_len };
    let params_bytes = if params_ptr.is_null() {
        0
    } else {
        HALFTONE_FFI_PARAM_COUNT * mem::size_of::<f32>()
    };
    if ranges_overlap(
        out_rgba_ptr as usize,
        rgba_len,
        src_rgba_ptr as usize,
        src_bytes,
    ) || ranges_overlap(
        out_rgba_ptr as usize,
        rgba_len,
        params_ptr as usize,
        params_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (src_opt, out_rgba, cfg) = unsafe {
        let p = if params_ptr.is_null() {
            [8.0_f32, 45.0, 0.35, 0.06]
        } else {
            *params_ptr.cast::<[f32; HALFTONE_FFI_PARAM_COUNT]>()
        };
        let cfg = HalftoneConfig {
            pattern: pat,
            cell_pitch_px: p[0],
            angle_deg: p[1],
            tone_density: p[2],
            softness: p[3],
            ink_rgba: ink_rgba_packed.to_le_bytes(),
            paper_rgba: paper_rgba_packed.to_le_bytes(),
        };
        (
            if src_rgba_ptr.is_null() {
                None
            } else {
                Some(slice::from_raw_parts(src_rgba_ptr, rgba_len))
            },
            slice::from_raw_parts_mut(out_rgba_ptr, rgba_len),
            cfg,
        )
    };

    match render_halftone_screentone_rgba(src_opt, out_rgba, width, height, &cfg) {
        Ok(processed) => count_to_i32(processed),
        Err(ref err) => pro_error_to_ffi_code(err),
    }
}

/// 선형 메모리 제로카피 방사형 리퀴파이(Liquify) 브러시 변위 C-ABI 진입점 (`pro-raster-tools` 피처 전용).
///
/// `params_ptr`은 4바이트 정렬된 6개 `f32` 배열 `[cx, cy, radius, strength, dx, dy]`를 가리킨다.
///
/// # Safety
/// `src_rgba_ptr`, `dst_rgba_ptr`은 `width * height * 4`바이트, `params_ptr`은 4바이트 정렬된 6개 `f32`,
/// `out_dirty_rect_ptr`은 null 또는 4바이트 정렬된 `u32[4]` 버퍼이며 출력은 입력 및 서로 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_liquify_displace_rgba(
    src_rgba_ptr: *const u8,
    dst_rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    mode: u32,
    params_ptr: *const f32,
    out_dirty_rect_ptr: *mut u32,
) -> i32 {
    let Some(liquify_mode) = LiquifyMode::from_u32(mode) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    if !aligned_non_null::<f32>(params_ptr as usize)
        || (!out_dirty_rect_ptr.is_null() && !aligned_non_null::<u32>(out_dirty_rect_ptr as usize))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len =
        match validate_rgba_pair(dst_rgba_ptr as usize, src_rgba_ptr as usize, width, height) {
            Ok(n) => n,
            Err(code) => return code,
        };
    let params_bytes = LIQUIFY_FFI_PARAM_COUNT * mem::size_of::<f32>();
    let rect_bytes = if out_dirty_rect_ptr.is_null() {
        0
    } else {
        DIRTY_RECT_FFI_U32_LEN * mem::size_of::<u32>()
    };
    let (dst_a, dr_a) = (dst_rgba_ptr as usize, out_dirty_rect_ptr as usize);
    if ranges_overlap(dst_a, rgba_len, params_ptr as usize, params_bytes)
        || ranges_overlap(dst_a, rgba_len, dr_a, rect_bytes)
        || ranges_overlap(dr_a, rect_bytes, src_rgba_ptr as usize, rgba_len)
        || ranges_overlap(dr_a, rect_bytes, params_ptr as usize, params_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (src, dst, cfg) = unsafe {
        let p = *params_ptr.cast::<[f32; LIQUIFY_FFI_PARAM_COUNT]>();
        let cfg = LiquifyBrushConfig {
            mode: liquify_mode,
            cx: p[0],
            cy: p[1],
            radius: p[2],
            strength: p[3],
            dx: p[4],
            dy: p[5],
        };
        (
            slice::from_raw_parts(src_rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(dst_rgba_ptr, rgba_len),
            cfg,
        )
    };

    match liquify_displace_rgba(src, dst, width, height, &cfg) {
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
            count_to_i32(stats.affected_pixels)
        }
        Err(ref err) => pro_error_to_ffi_code(err),
    }
}
