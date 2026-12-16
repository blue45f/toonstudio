use super::*;
use studio_wasm_ffi_core::{regions_alias_free, FfiRegion};
/// 12. 고정소수점 SIMD 프리멀티플라이드 RGBA8 레이어 합성 FFI 진입점.
///
/// # Safety
/// `dst_rgba_ptr`와 `src_rgba_ptr`는 각각 `pixel_count * 4`바이트의 유효 비중첩 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn toonstudio_composite_rgba_fixed_simd(
    dst_rgba_ptr: *mut u8,
    src_rgba_ptr: *const u8,
    pixel_count: u32,
    blend_mode: u32,
    opacity_u8: u32,
) -> i32 {
    if dst_rgba_ptr.is_null() || src_rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(mode) = FastBlendMode::from_u32(blend_mode) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    if opacity_u8 > 255 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let Some(byte_len) = (pixel_count as usize).checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if byte_len == 0 {
        return 0;
    }
    if !ffi_range_valid(dst_rgba_ptr as usize, byte_len)
        || !ffi_range_valid(src_rgba_ptr as usize, byte_len)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        dst_rgba_ptr as usize,
        byte_len,
        src_rgba_ptr as usize,
        byte_len,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
    let (dst, src) = unsafe {
        (
            slice::from_raw_parts_mut(dst_rgba_ptr, byte_len),
            slice::from_raw_parts(src_rgba_ptr, byte_len),
        )
    };
    match composite_rgba_fixed_simd(dst, src, mode, opacity_u8 as u8) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}

/// 13. Zero-GC 방사형 소프트 브러시 스탬프 SIMD FFI 진입점.
///
/// # Safety
/// `canvas_ptr`는 `width * height * 4`바이트의 유효 쓰기 가능 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn toonstudio_stamp_soft_dab_rgba_simd(
    canvas_ptr: *mut u8,
    width: u32,
    height: u32,
    cx: f32,
    cy: f32,
    radius_px: f32,
    hardness: f32,
    rgba_packed: u32,
) -> i32 {
    if canvas_ptr.is_null() {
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
    if !ffi_range_valid(canvas_ptr as usize, byte_len) {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    // SAFETY: null/오버플로/선형 메모리 경계를 위에서 검증했다.
    let canvas = unsafe { slice::from_raw_parts_mut(canvas_ptr, byte_len) };
    match stamp_soft_dab_rgba_simd(
        canvas,
        width,
        height,
        cx,
        cy,
        radius_px,
        hardness,
        rgba_packed.to_le_bytes(),
    ) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}

/// 14. Zero-GC 4-와이드 SIMD Catmull-Rom 배치 평가 FFI 진입점.
///
/// # Safety
/// `control_xy_ptr`는 `point_count * 2`개 `f32`, `out_xy_ptr`는
/// `((point_count - 1) * steps_per_segment + 1) * 2`개 `f32`의 정렬 비중첩 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn toonstudio_eval_catmull_rom_batch_simd(
    control_xy_ptr: *const f32,
    point_count: u32,
    steps_per_segment: u32,
    out_xy_ptr: *mut f32,
) -> i32 {
    if control_xy_ptr.is_null() || out_xy_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align = mem::align_of::<f32>();
    if !(control_xy_ptr as usize).is_multiple_of(align)
        || !(out_xy_ptr as usize).is_multiple_of(align)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pts = point_count as usize;
    let steps = steps_per_segment as usize;
    if pts < 2 || steps == 0 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let Some(in_len) = pts.checked_mul(2) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_pts) = (pts - 1).checked_mul(steps).and_then(|n| n.checked_add(1)) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_len) = out_pts.checked_mul(2) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(in_bytes) = in_len.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_bytes) = out_len.checked_mul(mem::size_of::<f32>()) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(control_xy_ptr as usize, in_bytes)
        || !ffi_range_valid(out_xy_ptr as usize, out_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        control_xy_ptr as usize,
        in_bytes,
        out_xy_ptr as usize,
        out_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/정렬/오버플로/선형 메모리 경계/비중첩을 위에서 검증했다.
    let (control, out) = unsafe {
        (
            slice::from_raw_parts(control_xy_ptr, in_len),
            slice::from_raw_parts_mut(out_xy_ptr, out_len),
        )
    };
    match eval_catmull_rom_batch_simd(control, steps_per_segment, out) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}

/// 15. 3D TRS·쿼터니언 배치 스키닝 행렬 + 15축 SAT OBB 겹침 검사.
/// # Safety
/// Provide disjoint aligned buffers for count TRS, extents, matrices and flags.
#[no_mangle]
pub unsafe extern "C" fn toonstudio_batch_trs_obb_3d(
    trs_ptr: *mut f32,
    half_extents_ptr: *const f32,
    count: u32,
    snap_ground: u32,
    out_mats_ptr: *mut f32,
    out_overlap_flags_ptr: *mut u32,
) -> i32 {
    let n = count as usize;
    if n == 0 {
        return 0;
    }
    if trs_ptr.is_null()
        || half_extents_ptr.is_null()
        || out_mats_ptr.is_null()
        || out_overlap_flags_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(trs_len) = n.checked_mul(TRS_3D_STRIDE) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(he_len) = n.checked_mul(HALF_EXT_3D_STRIDE) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(mats_len) = n.checked_mul(MAT4_3D_STRIDE) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let regions = [
        FfiRegion::writable(trs_ptr, trs_len),
        FfiRegion::readable(half_extents_ptr, he_len),
        FfiRegion::writable(out_mats_ptr, mats_len),
        FfiRegion::writable(out_overlap_flags_ptr, n),
    ];
    let [Ok(a), Ok(b), Ok(c), Ok(d)] = regions else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    if !regions_alias_free(&[a, b, c, d]) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: buffer validity is a caller precondition; ranges, alignment and aliasing checked above.
    let (trs, he, mats, flags) = unsafe {
        (
            slice::from_raw_parts_mut(trs_ptr, trs_len),
            slice::from_raw_parts(half_extents_ptr, he_len),
            slice::from_raw_parts_mut(out_mats_ptr, mats_len),
            slice::from_raw_parts_mut(out_overlap_flags_ptr, n),
        )
    };
    match batch_trs_obb_3d(trs, he, n, snap_ground != 0, mats, flags) {
        Ok(overlaps) => count_to_i32(overlaps),
        Err(PoolSpatialError::InvalidParameter) => FFI_ERR_INVALID_PARAMETER,
        Err(PoolSpatialError::BufferLengthMismatch) => FFI_ERR_INVALID_DIMENSIONS,
    }
}

/// 16. 2D 공간 해시 버킷 히트 테스트 (Zero-HashMap 정렬 결과 반환).
/// # Safety
/// Provide 2 * point_count floats and max_out disjoint writable indices.
#[no_mangle]
pub unsafe extern "C" fn toonstudio_spatial_hash_hit_test_2d(
    points_xy_ptr: *const f32,
    point_count: u32,
    qx: f32,
    qy: f32,
    radius: f32,
    cell_size: f32,
    out_indices_ptr: *mut u32,
    max_out: u32,
) -> i32 {
    let n = point_count as usize;
    let cap = max_out as usize;
    if n == 0 || cap == 0 {
        return 0;
    }
    if points_xy_ptr.is_null() || out_indices_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(in_len) = n.checked_mul(2) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let regions = [
        FfiRegion::readable(points_xy_ptr, in_len),
        FfiRegion::writable(out_indices_ptr, cap),
    ];
    let [Ok(a), Ok(b)] = regions else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    if !regions_alias_free(&[a, b]) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: buffer validity is a caller precondition; ranges, alignment and aliasing checked above.
    let (pts, out) = unsafe {
        (
            slice::from_raw_parts(points_xy_ptr, in_len),
            slice::from_raw_parts_mut(out_indices_ptr, cap),
        )
    };
    match spatial_hash_hit_test_2d(pts, n, qx, qy, radius, cell_size, out) {
        Ok(hits) => count_to_i32(hits),
        Err(PoolSpatialError::InvalidParameter) => FFI_ERR_INVALID_PARAMETER,
        Err(PoolSpatialError::BufferLengthMismatch) => FFI_ERR_INVALID_DIMENSIONS,
    }
}

/// 17. Slice-by-8 IEEE 802.3 CRC32 (zlib/PNG/ZIP 호환).
/// # Safety
/// The input must be readable for byte_len bytes.
#[no_mangle]
pub unsafe extern "C" fn wasm_crc32_ieee_u8(
    data_ptr: *const u8,
    byte_len: u32,
    seed_crc: u32,
) -> u32 {
    let len = byte_len as usize;
    if len == 0 {
        return seed_crc;
    }
    if data_ptr.is_null() || !ffi_range_valid(data_ptr as usize, len) {
        return 0;
    }
    let data = unsafe { slice::from_raw_parts(data_ptr, len) };
    crc32_ieee_u8(data, seed_crc)
}

/// 18. RFC 2083 PNG 스캔라인 5종 필터 역해제 (None/Sub/Up/Average/Paeth).
/// # Safety
/// Each input row includes a filter byte; supply disjoint output for width * height * bpp bytes.
#[no_mangle]
pub unsafe extern "C" fn wasm_png_unfilter_scanlines_u8(
    scanlines_ptr: *const u8,
    out_ptr: *mut u8,
    width: u32,
    height: u32,
    bpp: u32,
) -> i32 {
    if width == 0 || height == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if bpp == 0 || bpp > 16 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if scanlines_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(row_bytes) = (width as usize).checked_mul(bpp as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(in_stride) = row_bytes.checked_add(1) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(in_len) = in_stride.checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(out_len) = row_bytes.checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(scanlines_ptr as usize, in_len)
        || !ffi_range_valid(out_ptr as usize, out_len)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(scanlines_ptr as usize, in_len, out_ptr as usize, out_len) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (scanlines, out) = unsafe {
        (
            slice::from_raw_parts(scanlines_ptr, in_len),
            slice::from_raw_parts_mut(out_ptr, out_len),
        )
    };
    match png_unfilter_scanlines_u8(scanlines, out, width, height, bpp) {
        Ok(written) => count_to_i32(written),
        Err(err) => map_kernel_error(err),
    }
}

/// 19. 8x8 슬라이딩 윈도우 기반 Rec.709 YCbCr SSIM + 평균 휘도차 + 최대 채널차 측정.
/// # Safety
/// Supply two readable RGBA images and three disjoint writable f32 metrics.
#[no_mangle]
pub unsafe extern "C" fn wasm_ycbcr_ssim_windowed_f32(
    rgba_a_ptr: *const u8,
    rgba_b_ptr: *const u8,
    width: u32,
    height: u32,
    out_metrics_ptr: *mut f32,
) -> i32 {
    if width == 0 || height == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if rgba_a_ptr.is_null()
        || rgba_b_ptr.is_null()
        || out_metrics_ptr.is_null()
        || !(out_metrics_ptr as usize).is_multiple_of(core::mem::align_of::<f32>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixel_count) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(rgba_bytes) = pixel_count.checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(rgba_a_ptr as usize, rgba_bytes)
        || !ffi_range_valid(rgba_b_ptr as usize, rgba_bytes)
        || !ffi_range_valid(out_metrics_ptr as usize, 12)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        rgba_a_ptr as usize,
        rgba_bytes,
        out_metrics_ptr as usize,
        12,
    ) || ranges_overlap(
        rgba_b_ptr as usize,
        rgba_bytes,
        out_metrics_ptr as usize,
        12,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (a, b, metrics_slice) = unsafe {
        (
            slice::from_raw_parts(rgba_a_ptr, rgba_bytes),
            slice::from_raw_parts(rgba_b_ptr, rgba_bytes),
            slice::from_raw_parts_mut(out_metrics_ptr, 3),
        )
    };
    let mut metrics = [0.0f32; 3];
    match ycbcr_ssim_windowed_f32(a, b, width, height, &mut metrics) {
        Ok(windows) => {
            metrics_slice.copy_from_slice(&metrics);
            count_to_i32(windows)
        }
        Err(err) => map_kernel_error(err),
    }
}

/// 20. 마스크 제외 2D 패치 SSD 최적 정합 좌표 탐색 (내용 인식 채우기 / 말풍선 지우기).
/// # Safety
/// Supply full RGBA and mask planes and two disjoint writable i32 coordinates.
#[no_mangle]
pub unsafe extern "C" fn wasm_tile_ssd_inpaint_match_rgba(
    rgba_ptr: *const u8,
    mask_ptr: *const u8,
    width: u32,
    height: u32,
    target_x: u32,
    target_y: u32,
    patch_r: u32,
    search_r: u32,
    out_xy_ptr: *mut i32,
) -> i32 {
    if width == 0 || height == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if rgba_ptr.is_null()
        || mask_ptr.is_null()
        || out_xy_ptr.is_null()
        || !(out_xy_ptr as usize).is_multiple_of(core::mem::align_of::<i32>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixel_count) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(rgba_bytes) = pixel_count.checked_mul(4) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if !ffi_range_valid(rgba_ptr as usize, rgba_bytes)
        || !ffi_range_valid(mask_ptr as usize, pixel_count)
        || !ffi_range_valid(out_xy_ptr as usize, 8)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(rgba_ptr as usize, rgba_bytes, out_xy_ptr as usize, 8)
        || ranges_overlap(mask_ptr as usize, pixel_count, out_xy_ptr as usize, 8)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (rgba, mask, out_slice) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, rgba_bytes),
            slice::from_raw_parts(mask_ptr, pixel_count),
            slice::from_raw_parts_mut(out_xy_ptr, 2),
        )
    };
    let mut out_xy = [-1i32; 2];
    match tile_ssd_inpaint_match_rgba(
        rgba,
        mask,
        width,
        height,
        target_x,
        target_y,
        patch_r,
        search_r,
        &mut out_xy,
    ) {
        Ok(hit) => {
            out_slice.copy_from_slice(&out_xy);
            hit
        }
        Err(err) => map_kernel_error(err),
    }
}

/// 15. FidelityFX RCAS 스타일 타일 엣지 샤프닝 FFI 진입점.
///
/// # Safety
/// `src_rgba_ptr`와 `dst_rgba_ptr`는 각각 `width * height * 4`바이트의 비중첩 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn toonstudio_rcas_sharpen_tile_rgba(
    src_rgba_ptr: *const u8,
    dst_rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    sharpness: f32,
) -> i32 {
    if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(pixels) = (width as usize).checked_mul(height as usize) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(byte_len) = pixels.checked_mul(4) else {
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
    if ranges_overlap(
        src_rgba_ptr as usize,
        byte_len,
        dst_rgba_ptr as usize,
        byte_len,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null/오버플로/선형 메모리 경계/비중첩을 검증했다.
    let (src, dst) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, byte_len),
            slice::from_raw_parts_mut(dst_rgba_ptr, byte_len),
        )
    };
    match rcas_sharpen_tile_rgba_simd(src, dst, width, height, sharpness) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_kernel_error(err),
    }
}
