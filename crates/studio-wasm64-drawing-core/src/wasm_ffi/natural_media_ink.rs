//! 만화 딥펜·유화 임파스토·2D↔3D Linked-Ink 바리센트릭 C-ABI FFI 진입점.

use std::mem;
use std::slice;

use crate::dip_pen_impasto_kernel::{
    compute_impasto_relief_normals, deposit_impasto_oil_window,
    evaluate_dip_pen_railroading_profile, push_impasto_oil_window,
    sample_dip_pen_cross_section_lut, scrape_impasto_palette_knife, step_dip_pen_nib_flex_batch,
    step_impasto_bingham_leveling, DipPenNibSpec,
};
use crate::linked_ink_barycentric_kernel::{
    evaluate_linked_ink_barycentric_batch, project_world_points_screen_batch,
};

use super::{
    checked_pixel_count, count_to_i32, error_to_ffi_code, ranges_overlap,
    FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OVERFLOW,
    MAX_WASM_SINGLE_ALLOC_BYTES,
};

/// 내추럴 미디어·듀얼브러시·Linked-Ink·픽셀 QA 확장 기능 비트마스크 (`13`종 커널 활성 = `0x1FFF`).
pub const WASM_NATURAL_MEDIA_QA_CAPABILITIES: u32 = 0x1FFF;

#[no_mangle]
#[must_use]
pub extern "C" fn wasm_natural_media_qa_capabilities() -> u32 {
    WASM_NATURAL_MEDIA_QA_CAPABILITIES
}

#[inline]
fn check_align_and_non_null<T>(ptr_addr: usize) -> bool {
    ptr_addr != 0 && ptr_addr.is_multiple_of(mem::align_of::<T>())
}

#[inline]
fn check_pairwise_disjoint(ranges: &[(usize, usize)]) -> bool {
    for i in 0..ranges.len() {
        for j in (i + 1)..ranges.len() {
            if ranges_overlap(ranges[i].0, ranges[i].1, ranges[j].0, ranges[j].1) {
                return false;
            }
        }
    }
    true
}

/// 딥펜 2차 스프링-댐퍼 배치 시뮬레이터 (`state_f32_ptr[2]`, `spec_f32_ptr[7]`, `out_f32_ptr[count*4]`).
///
/// # Safety
/// 모든 포인터는 4바이트 정렬 유효 선형 메모리이며 가변 버퍼(`state`, `out`)는 다른 버퍼와 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_dip_pen_nib_flex_batch(
    state_f32_ptr: *mut f32,
    pressures_ptr: *const f32,
    dt_ms_ptr: *const f32,
    count: u32,
    spec_f32_ptr: *const f32,
    out_f32_ptr: *mut f32,
) -> i32 {
    if count == 0 {
        return 0;
    }
    if state_f32_ptr.is_null()
        || pressures_ptr.is_null()
        || dt_ms_ptr.is_null()
        || spec_f32_ptr.is_null()
        || out_f32_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for addr in [
        state_f32_ptr as usize,
        pressures_ptr as usize,
        dt_ms_ptr as usize,
        spec_f32_ptr as usize,
        out_f32_ptr as usize,
    ] {
        if !check_align_and_non_null::<f32>(addr) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let n = count as usize;
    let Some(in_bytes) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(out_floats) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(out_bytes) = out_floats.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if out_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || out_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }

    let mut_ranges = [
        (state_f32_ptr as usize, 8),
        (out_f32_ptr as usize, out_bytes),
    ];
    let const_ranges = [
        (pressures_ptr as usize, in_bytes),
        (dt_ms_ptr as usize, in_bytes),
        (spec_f32_ptr as usize, 28),
    ];
    if !check_pairwise_disjoint(&mut_ranges) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for &(ma, ml) in &mut_ranges {
        for &(ca, cl) in &const_ranges {
            if ranges_overlap(ma, ml, ca, cl) {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }
    }

    // SAFETY: null·정렬·상한·가변 슬라이스 비중첩 검증 완료.
    let (state_slice, pressures, dts, spec_slice, out_quads) = unsafe {
        (
            slice::from_raw_parts_mut(state_f32_ptr, 2),
            slice::from_raw_parts(pressures_ptr, n),
            slice::from_raw_parts(dt_ms_ptr, n),
            slice::from_raw_parts(spec_f32_ptr, 7),
            slice::from_raw_parts_mut(out_f32_ptr, out_floats),
        )
    };
    let (Ok(state_arr), Ok(spec_arr)) = (
        <&mut [f32; 2]>::try_from(state_slice),
        <&[f32; 7]>::try_from(spec_slice),
    ) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    let spec = DipPenNibSpec::from_slice(spec_arr);
    match step_dip_pen_nib_flex_batch(state_arr, pressures, dts, &spec, out_quads) {
        Ok(done) => count_to_i32(done),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 딥펜 레일로딩 프로파일(`out_meta_ptr[4]`) 및 1D 단면 LUT(`out_lut_ptr[sample_count]`) 생성.
///
/// # Safety
/// 비-null 포인터는 4바이트 정렬 유효 메모리이며 `out_lut_ptr`과 `out_meta_ptr`은 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_dip_pen_railroad_lut(
    nib_gap: f32,
    gap_max: f32,
    railroad_threshold_ratio: f32,
    cross_pos: f32,
    sample_count: u32,
    out_lut_ptr: *mut f32,
    out_meta_ptr: *mut f32,
) -> i32 {
    if out_lut_ptr.is_null() && out_meta_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if (!out_lut_ptr.is_null() && !(out_lut_ptr as usize).is_multiple_of(mem::align_of::<f32>()))
        || (!out_meta_ptr.is_null()
            && !(out_meta_ptr as usize).is_multiple_of(mem::align_of::<f32>()))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let lut_len = sample_count as usize;
    let Some(lut_bytes) = lut_len.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if lut_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || lut_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    if sample_count > 0 && out_lut_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !out_lut_ptr.is_null()
        && !out_meta_ptr.is_null()
        && lut_bytes > 0
        && ranges_overlap(out_lut_ptr as usize, lut_bytes, out_meta_ptr as usize, 16)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    if !out_meta_ptr.is_null() {
        let meta = evaluate_dip_pen_railroading_profile(
            nib_gap,
            gap_max,
            railroad_threshold_ratio,
            cross_pos,
        );
        // SAFETY: 정렬·비중첩 검증 완료, 4개 `f32` 쓰기.
        unsafe {
            slice::from_raw_parts_mut(out_meta_ptr, 4).copy_from_slice(&meta);
        }
    }
    if sample_count == 0 {
        return 1;
    }
    // SAFETY: `sample_count > 0`, null·정렬·상한 검증 완료.
    let lut = unsafe { slice::from_raw_parts_mut(out_lut_ptr, lut_len) };
    match sample_dip_pen_cross_section_lut(nib_gap, gap_max, railroad_threshold_ratio, lut) {
        Ok(done) => count_to_i32(done),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 유화 임파스토 윈도우 침착(`mode=0`), 부피 보존 이류(`mode=1`), 팔레트 나이프(`mode=2`).
///
/// # Safety
/// 모든 평면 포인터(`height`, `base`, `wet`, `cr`, `cg`, `cb`)는 `width*height`개 `f32` 정렬 유효 버퍼이며 서로 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_impasto_oil_deposit_and_push(
    mode: u32,
    width: u32,
    height: u32,
    height_ptr: *mut f32,
    base_ptr: *const f32,
    wet_ptr: *mut f32,
    cr_ptr: *mut f32,
    cg_ptr: *mut f32,
    cb_ptr: *mut f32,
    aux_f32_ptr: *const f32,
    dir_xy_i8_ptr: *const i8,
    params_f32_ptr: *const f32,
) -> i32 {
    let Ok(n) = checked_pixel_count(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(plane_bytes) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if plane_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || plane_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    let param_floats = match mode {
        0 => 4usize,
        1 => 1usize,
        2 => 7usize,
        _ => return FFI_ERR_INVALID_PARAMETER,
    };
    if height_ptr.is_null()
        || base_ptr.is_null()
        || wet_ptr.is_null()
        || cr_ptr.is_null()
        || cg_ptr.is_null()
        || cb_ptr.is_null()
        || params_f32_ptr.is_null()
        || ((mode == 0 || mode == 1) && aux_f32_ptr.is_null())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for addr in [
        height_ptr as usize,
        base_ptr as usize,
        wet_ptr as usize,
        cr_ptr as usize,
        cg_ptr as usize,
        cb_ptr as usize,
        params_f32_ptr as usize,
    ] {
        if !check_align_and_non_null::<f32>(addr) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    if (mode == 0 || mode == 1) && !check_align_and_non_null::<f32>(aux_f32_ptr as usize) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if mode == 1 && dir_xy_i8_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let mut_planes = [
        (height_ptr as usize, plane_bytes),
        (wet_ptr as usize, plane_bytes),
        (cr_ptr as usize, plane_bytes),
        (cg_ptr as usize, plane_bytes),
        (cb_ptr as usize, plane_bytes),
    ];
    if !check_pairwise_disjoint(&mut_planes) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for &(ma, ml) in &mut_planes {
        if ranges_overlap(ma, ml, base_ptr as usize, plane_bytes)
            || ranges_overlap(ma, ml, params_f32_ptr as usize, param_floats * 4)
            || ((mode == 0 || mode == 1)
                && ranges_overlap(ma, ml, aux_f32_ptr as usize, plane_bytes))
            || (mode == 1 && ranges_overlap(ma, ml, dir_xy_i8_ptr as usize, n.saturating_mul(2)))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }

    // SAFETY: 모든 가변·불변 슬라이스의 null·정렬·상한·비중첩 검증 완료.
    let (h_s, b_s, w_s, r_s, g_s, bl_s, params) = unsafe {
        (
            slice::from_raw_parts_mut(height_ptr, n),
            slice::from_raw_parts(base_ptr, n),
            slice::from_raw_parts_mut(wet_ptr, n),
            slice::from_raw_parts_mut(cr_ptr, n),
            slice::from_raw_parts_mut(cg_ptr, n),
            slice::from_raw_parts_mut(cb_ptr, n),
            slice::from_raw_parts(params_f32_ptr, param_floats),
        )
    };

    let res = match mode {
        0 => {
            // SAFETY: `mode == 0`에서 `aux_f32_ptr` 정렬 및 비중첩 검증 완료.
            let dep = unsafe { slice::from_raw_parts(aux_f32_ptr, n) };
            deposit_impasto_oil_window(
                width,
                height,
                h_s,
                b_s,
                w_s,
                r_s,
                g_s,
                bl_s,
                dep,
                [params[0], params[1], params[2]],
                params[3],
            )
        }
        1 => {
            let Some(dir_bytes) = n.checked_mul(2) else {
                return FFI_ERR_OVERFLOW;
            };
            // SAFETY: `mode == 1`에서 `aux_f32_ptr` 및 `dir_xy_i8_ptr` 검증 완료.
            let (amt, dirs) = unsafe {
                (
                    slice::from_raw_parts(aux_f32_ptr, n),
                    slice::from_raw_parts(dir_xy_i8_ptr, dir_bytes),
                )
            };
            push_impasto_oil_window(
                width,
                height,
                h_s,
                b_s,
                w_s,
                r_s,
                g_s,
                bl_s,
                amt,
                &dirs[..n],
                &dirs[n..],
                params[0],
            )
        }
        _ => {
            let p7 = [
                params[0], params[1], params[2], params[3], params[4], params[5], params[6],
            ];
            scrape_impasto_palette_knife(width, height, h_s, b_s, w_s, r_s, g_s, bl_s, &p7)
        }
    };
    match res {
        Ok(done) => count_to_i32(done),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// Bingham 항복 문턱 레벨링(`mode=0`) 및 높이장 단위 법선 계산(`mode=1`).
///
/// # Safety
/// 모든 비-null 포인터는 4바이트 정렬 유효 버퍼이며 가변 버퍼 간 겹침이 없어야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_impasto_bingham_and_normals(
    mode: u32,
    width: u32,
    height: u32,
    height_ptr: *mut f32,
    base_ptr: *const f32,
    wet_ptr: *mut f32,
    cr_ptr: *mut f32,
    cg_ptr: *mut f32,
    cb_ptr: *mut f32,
    params_f32_ptr: *const f32,
    out_f32_ptr: *mut f32,
) -> i32 {
    let Ok(n) = checked_pixel_count(width, height) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    let Some(plane_bytes) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if plane_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || plane_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }

    if mode == 1 {
        if height_ptr.is_null() || params_f32_ptr.is_null() || out_f32_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        for addr in [
            height_ptr as usize,
            params_f32_ptr as usize,
            out_f32_ptr as usize,
        ] {
            if !check_align_and_non_null::<f32>(addr) {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }
        let Some(norm_floats) = n.checked_mul(3) else {
            return FFI_ERR_OVERFLOW;
        };
        let Some(norm_bytes) = norm_floats.checked_mul(4) else {
            return FFI_ERR_OVERFLOW;
        };
        if norm_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
            || norm_bytes > isize::MAX as usize
            || ranges_overlap(
                height_ptr as usize,
                plane_bytes,
                out_f32_ptr as usize,
                norm_bytes,
            )
            || ranges_overlap(params_f32_ptr as usize, 4, out_f32_ptr as usize, norm_bytes)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        // SAFETY: `height_ptr`, `params_f32_ptr`, `out_f32_ptr` 정렬·상한·비중첩 검증 완료.
        let (h_s, scale, out_n) = unsafe {
            (
                slice::from_raw_parts(height_ptr as *const f32, n),
                slice::from_raw_parts(params_f32_ptr, 1)[0],
                slice::from_raw_parts_mut(out_f32_ptr, norm_floats),
            )
        };
        return match compute_impasto_relief_normals(width, height, h_s, scale, out_n) {
            Ok(done) => count_to_i32(done),
            Err(ref e) => error_to_ffi_code(e),
        };
    }

    if mode != 0 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if height_ptr.is_null()
        || base_ptr.is_null()
        || wet_ptr.is_null()
        || cr_ptr.is_null()
        || cg_ptr.is_null()
        || cb_ptr.is_null()
        || params_f32_ptr.is_null()
        || out_f32_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for addr in [
        height_ptr as usize,
        base_ptr as usize,
        wet_ptr as usize,
        cr_ptr as usize,
        cg_ptr as usize,
        cb_ptr as usize,
        params_f32_ptr as usize,
        out_f32_ptr as usize,
    ] {
        if !check_align_and_non_null::<f32>(addr) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let mut_ranges = [
        (height_ptr as usize, plane_bytes),
        (wet_ptr as usize, plane_bytes),
        (cr_ptr as usize, plane_bytes),
        (cg_ptr as usize, plane_bytes),
        (cb_ptr as usize, plane_bytes),
        (out_f32_ptr as usize, 4),
    ];
    if !check_pairwise_disjoint(&mut_ranges) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    for &(ma, ml) in &mut_ranges {
        if ranges_overlap(ma, ml, base_ptr as usize, plane_bytes)
            || ranges_overlap(ma, ml, params_f32_ptr as usize, 16)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }

    // SAFETY: 모든 슬라이스 정렬·비중첩 검증 완료.
    let (h_s, b_s, w_s, r_s, g_s, bl_s, p4, out_slot) = unsafe {
        (
            slice::from_raw_parts_mut(height_ptr, n),
            slice::from_raw_parts(base_ptr, n),
            slice::from_raw_parts_mut(wet_ptr, n),
            slice::from_raw_parts_mut(cr_ptr, n),
            slice::from_raw_parts_mut(cg_ptr, n),
            slice::from_raw_parts_mut(cb_ptr, n),
            slice::from_raw_parts(params_f32_ptr, 4),
            slice::from_raw_parts_mut(out_f32_ptr, 1),
        )
    };
    match step_impasto_bingham_leveling(
        width, height, h_s, b_s, w_s, r_s, g_s, bl_s, p4[0], p4[1], p4[2], p4[3],
    ) {
        Ok(moved) => {
            out_slot[0] = moved;
            count_to_i32(n)
        }
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 3D 월드 좌표를 핀홀 원근 카메라 스크린 좌표(`[screenX, screenY, viewDepth, ndcZ]`)로 배치 투영한다.
///
/// # Safety
/// 모든 포인터는 8바이트(`f64`) 정렬 유효 선형 메모리이며 `out_proj_f64_ptr`은 입력과 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_project_world_points_screen(
    points_f64_ptr: *const f64,
    count: u32,
    camera_f64_ptr: *const f64,
    out_proj_f64_ptr: *mut f64,
) -> i32 {
    if count == 0 {
        return 0;
    }
    for addr in [
        points_f64_ptr as usize,
        camera_f64_ptr as usize,
        out_proj_f64_ptr as usize,
    ] {
        if !check_align_and_non_null::<f64>(addr) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let n = count as usize;
    let Some(in_f64) = n.checked_mul(3) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(out_f64) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(in_bytes) = in_f64.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(out_bytes) = out_f64.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    if out_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
        || out_bytes > isize::MAX as usize
        || ranges_overlap(
            points_f64_ptr as usize,
            in_bytes,
            out_proj_f64_ptr as usize,
            out_bytes,
        )
        || ranges_overlap(
            camera_f64_ptr as usize,
            14 * 8,
            out_proj_f64_ptr as usize,
            out_bytes,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: 8바이트 정렬·상한·출력 비중첩 검증 완료.
    let (pts, cam, out) = unsafe {
        (
            slice::from_raw_parts(points_f64_ptr, in_f64),
            slice::from_raw_parts(camera_f64_ptr, 14),
            slice::from_raw_parts_mut(out_proj_f64_ptr, out_f64),
        )
    };
    match project_world_points_screen_batch(pts, cam, out) {
        Ok(done) => count_to_i32(done),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 2D↔3D Linked-Ink 바리센트릭 재투영 + Möller–Trumbore 은선 가림 + BRI 평가 FFI 진입점.
///
/// # Safety
/// 모든 비-null 포인터는 8바이트(`f64`) 정렬 유효 선형 메모리이며 출력 슬라이스는 입력/상호 간 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_linked_ink_barycentric_eval(
    triangles_f64_ptr: *const f64,
    tri_count: u32,
    anchors_f64_ptr: *const f64,
    anchor_count: u32,
    camera_f64_ptr: *const f64,
    out_samples_f64_ptr: *mut f64,
    out_summary_f64_ptr: *mut f64,
) -> i32 {
    if !check_align_and_non_null::<f64>(camera_f64_ptr as usize)
        || !check_align_and_non_null::<f64>(out_summary_f64_ptr as usize)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if (tri_count > 0 && !check_align_and_non_null::<f64>(triangles_f64_ptr as usize))
        || (anchor_count > 0
            && (!check_align_and_non_null::<f64>(anchors_f64_ptr as usize)
                || !check_align_and_non_null::<f64>(out_samples_f64_ptr as usize)))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(tri_f64) = (tri_count as usize).checked_mul(9) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(anc_f64) = (anchor_count as usize).checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(smp_f64) = (anchor_count as usize).checked_mul(7) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(tri_bytes) = tri_f64.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(anc_bytes) = anc_f64.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(smp_bytes) = smp_f64.checked_mul(8) else {
        return FFI_ERR_OVERFLOW;
    };
    if tri_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
        || anc_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
        || smp_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
    {
        return FFI_ERR_OVERFLOW;
    }

    let sum_addr = out_summary_f64_ptr as usize;
    let sum_bytes = 64usize;
    let smp_addr = out_samples_f64_ptr as usize;
    if (smp_bytes > 0 && ranges_overlap(smp_addr, smp_bytes, sum_addr, sum_bytes))
        || ranges_overlap(camera_f64_ptr as usize, 128, sum_addr, sum_bytes)
        || (smp_bytes > 0 && ranges_overlap(camera_f64_ptr as usize, 128, smp_addr, smp_bytes))
        || (tri_bytes > 0
            && (ranges_overlap(triangles_f64_ptr as usize, tri_bytes, sum_addr, sum_bytes)
                || (smp_bytes > 0
                    && ranges_overlap(triangles_f64_ptr as usize, tri_bytes, smp_addr, smp_bytes))))
        || (anc_bytes > 0
            && (ranges_overlap(anchors_f64_ptr as usize, anc_bytes, sum_addr, sum_bytes)
                || (smp_bytes > 0
                    && ranges_overlap(anchors_f64_ptr as usize, anc_bytes, smp_addr, smp_bytes))))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: 모든 `f64` 포인터 정렬·상한·출력 비중첩 검증 완료.
    let (tris, ancs, cam, out_smp, out_sum) = unsafe {
        let ts = if tri_f64 == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(triangles_f64_ptr, tri_f64)
        };
        let as_ = if anc_f64 == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(anchors_f64_ptr, anc_f64)
        };
        let os = if smp_f64 == 0 {
            &mut [][..]
        } else {
            slice::from_raw_parts_mut(out_samples_f64_ptr, smp_f64)
        };
        (
            ts,
            as_,
            slice::from_raw_parts(camera_f64_ptr, 16),
            os,
            slice::from_raw_parts_mut(out_summary_f64_ptr, 8),
        )
    };
    match evaluate_linked_ink_barycentric_batch(tris, ancs, cam, out_smp, out_sum) {
        Ok(valid) => count_to_i32(valid),
        Err(ref e) => error_to_ffi_code(e),
    }
}
