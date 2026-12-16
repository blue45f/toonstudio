use super::*;
/// 1. Meijster 2-Pass 정확 2D 유클리드 제곱 거리 변환 FFI 진입점.
///
/// # Safety
/// - `mask_ptr`는 `width * height` 바이트 이상의 읽기 가능 선형 메모리여야 한다.
/// - `out_dist_sq_ptr`는 `width * height` 개의 `f32`(4바이트 정렬) 쓰기 가능 비중첩 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_meijster_edt2d_sq_f32(
    mask_ptr: *const u8,
    width: u32,
    height: u32,
    out_dist_sq_ptr: *mut f32,
) -> i32 {
    if mask_ptr.is_null() || out_dist_sq_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !(out_dist_sq_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_bytes) = pixels.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if !ffi_range_valid(mask_ptr as usize, pixels)
        || !ffi_range_valid(out_dist_sq_ptr as usize, out_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        mask_ptr as usize,
        pixels,
        out_dist_sq_ptr as usize,
        out_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
    let (mask, out_dist) = unsafe {
        (
            slice::from_raw_parts(mask_ptr, pixels),
            slice::from_raw_parts_mut(out_dist_sq_ptr, pixels),
        )
    };
    match meijster_edt2d_sq_f32(mask, width, height, out_dist) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}

/// 2. SDF 거리장 기반 틈새 봉합 4-연결 시드 채색 + `1px` Halo-Free 트래핑 FFI 진입점.
///
/// # Safety
/// `lineart_ptr`, `dist_sq_ptr`, `out_fill_ptr`는 각각 `width * height` 길이의 유효 메모리여야 하며
/// `out_fill_ptr`는 입력 버퍼들과 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_sdf_gap_close_flood_fill_u8(
    lineart_ptr: *const u8,
    dist_sq_ptr: *const f32,
    width: u32,
    height: u32,
    seed_x: u32,
    seed_y: u32,
    gap_close_radius_px: f32,
    out_fill_ptr: *mut u8,
) -> i32 {
    if lineart_ptr.is_null() || dist_sq_ptr.is_null() || out_fill_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !(dist_sq_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(dist_bytes) = pixels.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if !ffi_range_valid(lineart_ptr as usize, pixels)
        || !ffi_range_valid(dist_sq_ptr as usize, dist_bytes)
        || !ffi_range_valid(out_fill_ptr as usize, pixels)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(lineart_ptr as usize, pixels, out_fill_ptr as usize, pixels)
        || ranges_overlap(
            dist_sq_ptr as usize,
            dist_bytes,
            out_fill_ptr as usize,
            pixels,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 검증했다.
    let (lineart, dist_sq, out_fill) = unsafe {
        (
            slice::from_raw_parts(lineart_ptr, pixels),
            slice::from_raw_parts(dist_sq_ptr, pixels),
            slice::from_raw_parts_mut(out_fill_ptr, pixels),
        )
    };
    match sdf_gap_close_flood_fill_u8(
        lineart,
        dist_sq,
        width,
        height,
        seed_x,
        seed_y,
        gap_close_radius_px,
        out_fill,
    ) {
        Ok(filled) => count_to_i32(filled),
        Err(err) => map_kernel_error(err),
    }
}

/// 3. RGBA8 타일 -> BC1 64비트 블록 스트림 패킹 FFI 진입점.
///
/// # Safety
/// `rgba_ptr`는 `width * height * 4`바이트, `out_bc1_ptr`는 `(width/4) * (height/4) * 8`바이트의
/// 유효 비중첩 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_pack_bc1_tile_rgba_to_64bit(
    rgba_ptr: *const u8,
    width: u32,
    height: u32,
    out_bc1_ptr: *mut u8,
) -> i32 {
    if rgba_ptr.is_null() || out_bc1_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if width == 0 || height == 0 || (width & 3) != 0 || (height & 3) != 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    let Some(rgba_len) = (width as usize)
        .checked_mul(height as usize)
        .and_then(|p| p.checked_mul(4))
    else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(bc1_len) = ((width / 4) as usize)
        .checked_mul((height / 4) as usize)
        .and_then(|b| b.checked_mul(8))
    else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(rgba_ptr as usize, rgba_len)
        || !ffi_range_valid(out_bc1_ptr as usize, bc1_len)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(rgba_ptr as usize, rgba_len, out_bc1_ptr as usize, bc1_len) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/4배수 크기/오버플로/선형 메모리 경계/비중첩을 검증했다.
    let (rgba, out_bc1) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(out_bc1_ptr, bc1_len),
        )
    };
    match pack_bc1_tile_rgba_to_64bit(rgba, width, height, out_bc1) {
        Ok(blocks) => count_to_i32(blocks),
        Err(err) => map_kernel_error(err),
    }
}

/// 4. 오일·수채 브러시 스탬프 외곽 누적 블렌딩 FFI 진입점.
///
/// # Safety
/// `canvas_ptr`는 `width * height * 4`바이트, `stamps_ptr`는 `stamp_count * 4`개의 `f32`(4바이트 정렬)
/// 유효 비중첩 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_oil_bristle_stamp_accumulate_rgba(
    canvas_ptr: *mut u8,
    width: u32,
    height: u32,
    stamps_ptr: *const f32,
    stamp_count: u32,
    brush_rgba_packed: u32,
    pickup_q8: u32,
    wetness_q8: u32,
    decay_q8: u32,
    hardness_q8: u32,
    bristle_count: u32,
) -> i32 {
    if canvas_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(canvas_len) = (width as usize)
        .checked_mul(height as usize)
        .and_then(|p| p.checked_mul(4))
    else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if canvas_len == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    let Some(stamps_f32_len) = (stamp_count as usize).checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(stamps_bytes) = stamps_f32_len.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(canvas_ptr as usize, canvas_len) {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if stamps_f32_len > 0 {
        if stamps_ptr.is_null() || !(stamps_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !ffi_range_valid(stamps_ptr as usize, stamps_bytes) {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(
            canvas_ptr as usize,
            canvas_len,
            stamps_ptr as usize,
            stamps_bytes,
        ) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 검증했다.
    let canvas = unsafe { slice::from_raw_parts_mut(canvas_ptr, canvas_len) };
    let stamps = if stamps_f32_len == 0 {
        &[]
    } else {
        // SAFETY: `stamps_f32_len > 0`일 때 `stamps_ptr`의 null/정렬/비중첩을 위에서 검증했다.
        unsafe { slice::from_raw_parts(stamps_ptr, stamps_f32_len) }
    };

    let rgba_bytes = brush_rgba_packed.to_le_bytes();
    let config = OilBristleConfig {
        brush_r: rgba_bytes[0],
        brush_g: rgba_bytes[1],
        brush_b: rgba_bytes[2],
        brush_a: rgba_bytes[3],
        pickup_q8,
        wetness_q8,
        decay_q8,
        hardness_q8,
        bristle_count,
    };

    match oil_bristle_stamp_accumulate_rgba(canvas, width, height, stamps, config) {
        Ok(blended) => count_to_i32(blended),
        Err(err) => map_kernel_error(err),
    }
}

/// 5. 5×5 B3-스플라인 엣지 보존 양방향 À-Trous 디노이즈 1패스 FFI 진입점.
///
/// # Safety
/// `src_rgba_ptr`와 `dst_rgba_ptr`는 각각 `width * height * 4`바이트의 유효 비중첩 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_atrous_denoise_step_rgba(
    src_rgba_ptr: *const u8,
    dst_rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    step_size: u32,
    sigma_color: f32,
    sigma_spatial: f32,
) -> i32 {
    if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(rgba_len) = pixels.checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if !ffi_range_valid(src_rgba_ptr as usize, rgba_len)
        || !ffi_range_valid(dst_rgba_ptr as usize, rgba_len)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        src_rgba_ptr as usize,
        rgba_len,
        dst_rgba_ptr as usize,
        rgba_len,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
    let (src, dst) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(dst_rgba_ptr, rgba_len),
        )
    };
    match atrous_denoise_step_rgba(
        src,
        dst,
        width as usize,
        height as usize,
        step_size as usize,
        sigma_color,
        sigma_spatial,
    ) {
        Ok(processed) => count_to_i32(processed),
        Err(err) => map_kernel_error(err),
    }
}

/// 6. 600DPI 흑백 펜선 4방향 어두운 능선 응답 + 국소 대비 적응형 1비트 이진화 FFI 진입점.
///
/// # Safety
/// `gray_ptr`와 `out_bits_ptr`는 각각 `width * height`바이트의 유효 비중첩 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_hairline_dark_ridge_binarize_u8(
    gray_ptr: *const u8,
    out_bits_ptr: *mut u8,
    width: u32,
    height: u32,
    global_threshold: u32,
    ridge_threshold: u32,
) -> i32 {
    if gray_ptr.is_null() || out_bits_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if global_threshold > 255 || ridge_threshold > 255 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if !ffi_range_valid(gray_ptr as usize, pixels)
        || !ffi_range_valid(out_bits_ptr as usize, pixels)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(gray_ptr as usize, pixels, out_bits_ptr as usize, pixels) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/오버플로/선형 메모리 경계/파라미터 범위/비중첩을 위에서 검증했다.
    let (gray, out_bits) = unsafe {
        (
            slice::from_raw_parts(gray_ptr, pixels),
            slice::from_raw_parts_mut(out_bits_ptr, pixels),
        )
    };
    match hairline_dark_ridge_binarize_u8(
        gray,
        out_bits,
        width as usize,
        height as usize,
        global_threshold as u8,
        ridge_threshold as u8,
    ) {
        Ok(ink_pixels) => count_to_i32(ink_pixels),
        Err(err) => map_kernel_error(err),
    }
}

/// 7. 깊이 우선 서브-잉크 안티-블리드 팽창 FFI 진입점.
///
/// # Safety
/// `ink_alpha_ptr`, `labels_in_ptr`, `labels_out_ptr`는 각각 `width * height`바이트의 유효 메모리이며
/// `labels_out_ptr`는 입력 버퍼들과 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_subink_antibleed_dilate_u8(
    ink_alpha_ptr: *const u8,
    labels_in_ptr: *const u8,
    labels_out_ptr: *mut u8,
    width: u32,
    height: u32,
    ink_floor: u32,
    max_radius: u32,
) -> i32 {
    if ink_alpha_ptr.is_null() || labels_in_ptr.is_null() || labels_out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if pixels == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if ink_floor > 255 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if !ffi_range_valid(ink_alpha_ptr as usize, pixels)
        || !ffi_range_valid(labels_in_ptr as usize, pixels)
        || !ffi_range_valid(labels_out_ptr as usize, pixels)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        ink_alpha_ptr as usize,
        pixels,
        labels_out_ptr as usize,
        pixels,
    ) || ranges_overlap(
        labels_in_ptr as usize,
        pixels,
        labels_out_ptr as usize,
        pixels,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/오버플로/선형 메모리 경계/파라미터 범위/비중첩을 위에서 검증했다.
    let (ink_alpha, labels_in, labels_out) = unsafe {
        (
            slice::from_raw_parts(ink_alpha_ptr, pixels),
            slice::from_raw_parts(labels_in_ptr, pixels),
            slice::from_raw_parts_mut(labels_out_ptr, pixels),
        )
    };
    match subink_antibleed_dilate_u8(
        ink_alpha,
        labels_in,
        labels_out,
        width as usize,
        height as usize,
        ink_floor as u8,
        max_radius as usize,
    ) {
        Ok(filled) => count_to_i32(filled),
        Err(err) => map_kernel_error(err),
    }
}
