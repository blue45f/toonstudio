use super::*;

use crate::drawing_tools_pro_adjust::{
    apply_cube_lut_3d_in_place, apply_raster_adjustment_in_place, RasterAdjustmentKind,
    RASTER_ADJUST_PARAM_LEN,
};
use crate::drawing_tools_pro_kernel::{
    apply_heal_clone_dabs_rgba, apply_liquify_displacement_field_rgba, delaunay_triangulate_2d,
    dodge_burn_stroke_rgba_in_place, scan_flood_region_mask_euclidean, smudge_stroke_rgba_in_place,
    stabilize_stroke_samples_xyt, DodgeBurnKernelMode, DodgeBurnStrokeConfig, DodgeBurnTonalRange,
    HealCloneDabSpec, LiquifyFieldApplySpec, SmudgeStrokeConfig, StabilizerKernelMode,
};

/// Wave-4 프로 드로잉 툴 C-ABI 기능 비트마스크 (`0x1FF` = 9종 커널 활성).
pub const WASM_DRAWING_TOOLS_PRO_CAPABILITIES: u32 = 0x01FF;
/// `wasm_smudge_stroke_rgba` `params_ptr` `f32` 길이(`[radius_px, strength, hardness, finger_amount, finger_decay]`).
pub const SMUDGE_FFI_PARAM_LEN: usize = 5;
/// `wasm_dodge_burn_stroke_rgba` `params_ptr` `f32` 길이(`[radius_px, hardness, exposure, color_glow_shift]`).
pub const DODGE_BURN_FFI_PARAM_LEN: usize = 4;
/// `wasm_heal_clone_dabs_rgba` dab 1개 `f32` 길이(`[src_x, src_y, dest_x, dest_y]`).
pub const HEAL_CLONE_DAB_STRIDE: usize = 4;
/// `wasm_liquify_field_rgba` `spec_i32_ptr` 길이(`[field_ox, field_oy, field_w, field_h, reg_ox, reg_oy, canvas_w, canvas_h]`).
pub const LIQUIFY_FIELD_SPEC_LEN: usize = 8;

#[inline]
fn aligned_non_null<T>(ptr_addr: usize) -> bool {
    ptr_addr != 0 && ptr_addr.is_multiple_of(mem::align_of::<T>())
}

#[inline]
fn checked_bytes(count: usize, elem_size: usize) -> Result<usize, i32> {
    let b = count.checked_mul(elem_size).ok_or(FFI_ERR_OVERFLOW)?;
    if b > isize::MAX as usize {
        return Err(FFI_ERR_OVERFLOW);
    }
    Ok(b)
}

/// 컴파일된 Wave-4 프로 드로잉 툴 기능 비트마스크를 반환한다.
#[no_mangle]
#[must_use]
pub extern "C" fn wasm_drawing_tools_pro_capabilities() -> u32 {
    WASM_DRAWING_TOOLS_PRO_CAPABILITIES
}

/// 스머지(문지르기·핑거페인팅) 스트로크 C-ABI 진입점.
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `points_xy_ptr`은 4바이트 정렬된 `point_count * 2`개의 `f32`,
/// `params_ptr`은 4바이트 정렬된 5개 `f32` 유효 메모리이며 서로 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_smudge_stroke_rgba(
    rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    points_xy_ptr: *const f32,
    point_count: u32,
    finger_rgba_packed: u32,
    params_ptr: *const f32,
) -> i32 {
    let np = point_count as usize;
    if rgba_ptr.is_null() || !aligned_non_null::<f32>(params_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if np > 0 && !aligned_non_null::<f32>(points_xy_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let Some(p_f32_len) = np.checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let Ok(p_bytes) = checked_bytes(p_f32_len, mem::size_of::<f32>()) else {
        return FFI_ERR_OVERFLOW;
    };
    let param_bytes = SMUDGE_FFI_PARAM_LEN * mem::size_of::<f32>();
    if ranges_overlap(rgba_ptr as usize, rgba_len, points_xy_ptr as usize, p_bytes)
        || ranges_overlap(
            rgba_ptr as usize,
            rgba_len,
            params_ptr as usize,
            param_bytes,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (rgba, pts_raw, p) = unsafe {
        (
            slice::from_raw_parts_mut(rgba_ptr, rgba_len),
            if np == 0 {
                &[][..]
            } else {
                slice::from_raw_parts(points_xy_ptr, p_f32_len)
            },
            *params_ptr.cast::<[f32; SMUDGE_FFI_PARAM_LEN]>(),
        )
    };
    let pts: Vec<[f32; 2]> = pts_raw.as_chunks::<2>().0.to_vec();
    let cfg = SmudgeStrokeConfig {
        radius_px: p[0],
        strength: p[1],
        hardness: p[2],
        finger_rgba: finger_rgba_packed.to_le_bytes(),
        finger_amount: p[3],
        finger_decay: p[4],
    };
    match smudge_stroke_rgba_in_place(rgba, width, height, &pts, &cfg) {
        Ok(dabs) => count_to_i32(dabs),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// 닷지·번·스펀지 스트로크 C-ABI 진입점.
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `points_xy_ptr`은 4바이트 정렬된 `point_count * 2`개의 `f32`,
/// `params_ptr`은 4바이트 정렬된 4개 `f32` 유효 메모리이며 서로 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_dodge_burn_stroke_rgba(
    rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    points_xy_ptr: *const f32,
    point_count: u32,
    mode: u32,
    tonal_range: u32,
    protect_tones: u32,
    params_ptr: *const f32,
) -> i32 {
    let (Some(db_mode), Some(db_range)) = (
        DodgeBurnKernelMode::from_u32(mode),
        DodgeBurnTonalRange::from_u32(tonal_range),
    ) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    let np = point_count as usize;
    if rgba_ptr.is_null() || !aligned_non_null::<f32>(params_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if np > 0 && !aligned_non_null::<f32>(points_xy_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let Some(p_f32_len) = np.checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let Ok(p_bytes) = checked_bytes(p_f32_len, mem::size_of::<f32>()) else {
        return FFI_ERR_OVERFLOW;
    };
    let param_bytes = DODGE_BURN_FFI_PARAM_LEN * mem::size_of::<f32>();
    if ranges_overlap(rgba_ptr as usize, rgba_len, points_xy_ptr as usize, p_bytes)
        || ranges_overlap(
            rgba_ptr as usize,
            rgba_len,
            params_ptr as usize,
            param_bytes,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (rgba, pts_raw, p) = unsafe {
        (
            slice::from_raw_parts_mut(rgba_ptr, rgba_len),
            if np == 0 {
                &[][..]
            } else {
                slice::from_raw_parts(points_xy_ptr, p_f32_len)
            },
            *params_ptr.cast::<[f32; DODGE_BURN_FFI_PARAM_LEN]>(),
        )
    };
    let pts: Vec<[f32; 2]> = pts_raw.as_chunks::<2>().0.to_vec();
    let cfg = DodgeBurnStrokeConfig {
        radius_px: p[0],
        hardness: p[1],
        exposure: p[2],
        mode: db_mode,
        range: db_range,
        protect_tones: protect_tones != 0,
        color_glow_shift: p[3],
    };
    match dodge_burn_stroke_rgba_in_place(rgba, width, height, &pts, &cfg) {
        Ok(dabs) => count_to_i32(dabs),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// 복구 브러시·복제 도장 dab 배치 C-ABI 진입점 (`flags`: bit0=`heal_mode`, bit1=`mean_from_src_for_dest`).
///
/// # Safety
/// `src_rgba_ptr`은 `src_width * src_height * 4`바이트, `dst_rgba_ptr`은 `dst_width * dst_height * 4`바이트,
/// `dabs_ptr`은 4바이트 정렬된 `dab_count * 4`개의 `f32`이며 출력은 입력과 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_heal_clone_dabs_rgba(
    src_rgba_ptr: *const u8,
    src_width: u32,
    src_height: u32,
    dst_rgba_ptr: *mut u8,
    dst_width: u32,
    dst_height: u32,
    dabs_ptr: *const f32,
    dab_count: u32,
    radius_px: f32,
    hardness: f32,
    opacity: f32,
    flags: u32,
) -> i32 {
    let nd = dab_count as usize;
    if src_rgba_ptr.is_null() || dst_rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if nd > 0 && !aligned_non_null::<f32>(dabs_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (Ok(src_len), Ok(dst_len)) = (
        checked_rgba_len(src_width, src_height),
        checked_rgba_len(dst_width, dst_height),
    ) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if src_len > isize::MAX as usize || dst_len > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    let Some(dab_f32_len) = nd.checked_mul(HEAL_CLONE_DAB_STRIDE) else {
        return FFI_ERR_OVERFLOW;
    };
    let Ok(dab_bytes) = checked_bytes(dab_f32_len, mem::size_of::<f32>()) else {
        return FFI_ERR_OVERFLOW;
    };
    if ranges_overlap(
        dst_rgba_ptr as usize,
        dst_len,
        src_rgba_ptr as usize,
        src_len,
    ) || ranges_overlap(dst_rgba_ptr as usize, dst_len, dabs_ptr as usize, dab_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (src, dst, dabs_raw) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, src_len),
            slice::from_raw_parts_mut(dst_rgba_ptr, dst_len),
            if nd == 0 {
                &[][..]
            } else {
                slice::from_raw_parts(dabs_ptr, dab_f32_len)
            },
        )
    };
    let dabs: Vec<HealCloneDabSpec> = dabs_raw
        .as_chunks::<HEAL_CLONE_DAB_STRIDE>()
        .0
        .iter()
        .map(|c| HealCloneDabSpec {
            src_x: c[0],
            src_y: c[1],
            dest_x: c[2],
            dest_y: c[3],
        })
        .collect();

    match apply_heal_clone_dabs_rgba(
        src,
        src_width,
        src_height,
        dst,
        dst_width,
        dst_height,
        &dabs,
        radius_px,
        hardness,
        opacity,
        (flags & 1) != 0,
        (flags & 2) != 0,
    ) {
        Ok(done) => count_to_i32(done),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// 리퀴파이 2D 변위 필드 역매핑 C-ABI 진입점.
///
/// # Safety
/// `src_rgba_ptr`·`dst_rgba_ptr`은 `buf_width * buf_height * 4`바이트 비중첩 버퍼,
/// `dx_ptr`·`dy_ptr`은 4바이트 정렬된 `field_w * field_h`개의 `f32`, `spec_i32_ptr`은 4바이트 정렬된 `i32[8]`이어야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_liquify_field_rgba(
    src_rgba_ptr: *const u8,
    dst_rgba_ptr: *mut u8,
    buf_width: u32,
    buf_height: u32,
    dx_ptr: *const f32,
    dy_ptr: *const f32,
    spec_i32_ptr: *const i32,
) -> i32 {
    if !aligned_non_null::<f32>(dx_ptr as usize)
        || !aligned_non_null::<f32>(dy_ptr as usize)
        || !aligned_non_null::<i32>(spec_i32_ptr as usize)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match validate_rgba_pair(
        dst_rgba_ptr as usize,
        src_rgba_ptr as usize,
        buf_width,
        buf_height,
    ) {
        Ok(n) => n,
        Err(code) => return code,
    };
    // SAFETY: `spec_i32_ptr`은 정렬 검증된 `i32[8]`이다.
    let s = unsafe { *spec_i32_ptr.cast::<[i32; LIQUIFY_FIELD_SPEC_LEN]>() };
    if s[2] <= 0 || s[3] <= 0 || s[6] <= 0 || s[7] <= 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    let spec = LiquifyFieldApplySpec {
        field_origin_x: s[0],
        field_origin_y: s[1],
        field_width: s[2] as u32,
        field_height: s[3] as u32,
        region_origin_x: s[4],
        region_origin_y: s[5],
        canvas_width: s[6] as u32,
        canvas_height: s[7] as u32,
    };
    let Ok(cells) = checked_pixel_count(spec.field_width, spec.field_height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Ok(field_bytes) = checked_bytes(cells, mem::size_of::<f32>()) else {
        return FFI_ERR_OVERFLOW;
    };
    let spec_bytes = LIQUIFY_FIELD_SPEC_LEN * mem::size_of::<i32>();
    if ranges_overlap(
        dst_rgba_ptr as usize,
        rgba_len,
        dx_ptr as usize,
        field_bytes,
    ) || ranges_overlap(
        dst_rgba_ptr as usize,
        rgba_len,
        dy_ptr as usize,
        field_bytes,
    ) || ranges_overlap(
        dst_rgba_ptr as usize,
        rgba_len,
        spec_i32_ptr as usize,
        spec_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (src, dst, dx, dy) = unsafe {
        (
            slice::from_raw_parts(src_rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(dst_rgba_ptr, rgba_len),
            slice::from_raw_parts(dx_ptr, cells),
            slice::from_raw_parts(dy_ptr, cells),
        )
    };
    match apply_liquify_displacement_field_rgba(src, dst, buf_width, buf_height, dx, dy, &spec) {
        Ok(modified) => count_to_i32(modified),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// 유클리드 4연결 플러드/마술봉 영역 스캔(`0`/`1` 마스크) C-ABI 진입점.
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `out_mask_ptr`은 `width * height`바이트 비중첩 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scan_flood_region_mask(
    rgba_ptr: *const u8,
    out_mask_ptr: *mut u8,
    width: u32,
    height: u32,
    start_x: u32,
    start_y: u32,
    tolerance: u32,
) -> i32 {
    if rgba_ptr.is_null() || out_mask_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (Ok(pixels), Ok(rgba_len)) = (
        checked_pixel_count(width, height),
        checked_rgba_len(width, height),
    ) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if rgba_len > isize::MAX as usize
        || ranges_overlap(out_mask_ptr as usize, pixels, rgba_ptr as usize, rgba_len)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·오버플로·비중첩 검증 완료.
    let (rgba, out_mask) = unsafe {
        (
            slice::from_raw_parts(rgba_ptr, rgba_len),
            slice::from_raw_parts_mut(out_mask_ptr, pixels),
        )
    };
    match scan_flood_region_mask_euclidean(
        rgba, width, height, start_x, start_y, tolerance, out_mask,
    ) {
        Ok(matched) => count_to_i32(matched),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// 래스터 보정 9종(`BrightnessContrast`..`SelectiveColor`) 일괄 제자리 실행 C-ABI 진입점.
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `params_ptr`은 4바이트 정렬된 `f32[40]` 비중첩 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_raster_adjustment_rgba(
    rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    kind: u32,
    params_ptr: *const f32,
) -> i32 {
    let Some(adj_kind) = RasterAdjustmentKind::from_u32(kind) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    if rgba_ptr.is_null() || !aligned_non_null::<f32>(params_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let param_bytes = RASTER_ADJUST_PARAM_LEN * mem::size_of::<f32>();
    if ranges_overlap(
        rgba_ptr as usize,
        rgba_len,
        params_ptr as usize,
        param_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (rgba, params) = unsafe {
        (
            slice::from_raw_parts_mut(rgba_ptr, rgba_len),
            &*params_ptr.cast::<[f32; RASTER_ADJUST_PARAM_LEN]>(),
        )
    };
    match apply_raster_adjustment_in_place(rgba, width, height, adj_kind, params) {
        Ok(px) => count_to_i32(px),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// `.cube` 3D LUT 삼선형 보간 C-ABI 진입점.
///
/// # Safety
/// `rgba_ptr`은 `width * height * 4`바이트, `lut_ptr`은 4바이트 정렬된 `lut_size^3 * 3`개 `f32` 비중첩 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_apply_cube_lut_3d_rgba(
    rgba_ptr: *mut u8,
    width: u32,
    height: u32,
    lut_ptr: *const f32,
    lut_size: u32,
    bgr_order: u32,
) -> i32 {
    if !(2..=64).contains(&lut_size) {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if rgba_ptr.is_null() || !aligned_non_null::<f32>(lut_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let rgba_len = match checked_rgba_len(width, height) {
        Ok(n) if n <= isize::MAX as usize => n,
        Ok(_) => return FFI_ERR_OVERFLOW,
        Err(ref e) => return error_to_ffi_code(e),
    };
    let sz = lut_size as usize;
    let lut_len = sz * sz * sz * 3;
    let Ok(lut_bytes) = checked_bytes(lut_len, mem::size_of::<f32>()) else {
        return FFI_ERR_OVERFLOW;
    };
    if ranges_overlap(rgba_ptr as usize, rgba_len, lut_ptr as usize, lut_bytes) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (rgba, lut) = unsafe {
        (
            slice::from_raw_parts_mut(rgba_ptr, rgba_len),
            slice::from_raw_parts(lut_ptr, lut_len),
        )
    };
    match apply_cube_lut_3d_in_place(rgba, width, height, lut, lut_size, bgr_order != 0) {
        Ok(px) => count_to_i32(px),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// 브러시 스트로크 손떨림 보정(`EMA`·`Spring` + 종점 수렴) C-ABI 진입점.
///
/// # Safety
/// `samples_xyt_f64_ptr`은 8바이트 정렬된 `sample_count * 3`개 `f64`,
/// `out_xy_f64_ptr`은 8바이트 정렬된 `sample_count * 2`개 `f64` 비중첩 유효 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_stabilize_stroke_samples(
    samples_xyt_f64_ptr: *const f64,
    sample_count: u32,
    mode: u32,
    strength: f64,
    out_xy_f64_ptr: *mut f64,
) -> i32 {
    let Some(stab_mode) = StabilizerKernelMode::from_u32(mode) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    let n = sample_count as usize;
    if n == 0 {
        return 0;
    }
    if !aligned_non_null::<f64>(samples_xyt_f64_ptr as usize)
        || !aligned_non_null::<f64>(out_xy_f64_ptr as usize)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (Some(in_len), Some(out_len)) = (n.checked_mul(3), n.checked_mul(2)) else {
        return FFI_ERR_OVERFLOW;
    };
    let (Ok(in_bytes), Ok(out_bytes)) = (
        checked_bytes(in_len, mem::size_of::<f64>()),
        checked_bytes(out_len, mem::size_of::<f64>()),
    ) else {
        return FFI_ERR_OVERFLOW;
    };
    if ranges_overlap(
        out_xy_f64_ptr as usize,
        out_bytes,
        samples_xyt_f64_ptr as usize,
        in_bytes,
    ) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let (in_raw, out_raw) = unsafe {
        (
            slice::from_raw_parts(samples_xyt_f64_ptr, in_len),
            slice::from_raw_parts_mut(out_xy_f64_ptr, out_len),
        )
    };
    let samples: Vec<[f64; 3]> = in_raw.as_chunks::<3>().0.to_vec();
    let out_pairs = out_raw.as_chunks_mut::<2>().0;
    match stabilize_stroke_samples_xyt(&samples, stab_mode, strength, out_pairs) {
        Ok(done) => count_to_i32(done),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// Bowyer-Watson 2D 들로네 삼각분할 C-ABI 진입점.
/// `out_triangles_u32_ptr == null`이고 `max_triangles == 0`이면 필요한 삼각형 개수만 반환한다.
///
/// # Safety
/// `points_xy_f64_ptr`은 8바이트 정렬된 `point_count * 2`개 `f64`,
/// `out_triangles_u32_ptr`은 null 또는 4바이트 정렬된 `max_triangles * 3`개 `u32` 비중첩 버퍼여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_delaunay_triangulate_2d(
    points_xy_f64_ptr: *const f64,
    point_count: u32,
    out_triangles_u32_ptr: *mut u32,
    max_triangles: u32,
) -> i32 {
    let n = point_count as usize;
    let cap = max_triangles as usize;
    if n > 0 && !aligned_non_null::<f64>(points_xy_f64_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if out_triangles_u32_ptr.is_null() {
        if cap > 0 {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    } else if !aligned_non_null::<u32>(out_triangles_u32_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (Some(p_len), Some(t_len)) = (n.checked_mul(2), cap.checked_mul(3)) else {
        return FFI_ERR_OVERFLOW;
    };
    let (Ok(p_bytes), Ok(t_bytes)) = (
        checked_bytes(p_len, mem::size_of::<f64>()),
        checked_bytes(t_len, mem::size_of::<u32>()),
    ) else {
        return FFI_ERR_OVERFLOW;
    };
    if !out_triangles_u32_ptr.is_null()
        && ranges_overlap(
            out_triangles_u32_ptr as usize,
            t_bytes,
            points_xy_f64_ptr as usize,
            p_bytes,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·비중첩 검증 완료.
    let pts_raw = unsafe {
        if n == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(points_xy_f64_ptr, p_len)
        }
    };
    let pts: Vec<[f64; 2]> = pts_raw.as_chunks::<2>().0.to_vec();
    match delaunay_triangulate_2d(&pts) {
        Ok(tris) => {
            if out_triangles_u32_ptr.is_null() {
                return count_to_i32(tris.len());
            }
            if tris.len() > cap {
                return FFI_ERR_BUFFER_LENGTH;
            }
            if !tris.is_empty() {
                // SAFETY: `tris.len() <= cap`, 비중첩 검증 완료.
                let out_u32 =
                    unsafe { slice::from_raw_parts_mut(out_triangles_u32_ptr, tris.len() * 3) };
                for (dst, src) in out_u32.as_chunks_mut::<3>().0.iter_mut().zip(tris.iter()) {
                    *dst = *src;
                }
            }
            count_to_i32(tris.len())
        }
        Err(ref err) => error_to_ffi_code(err),
    }
}
