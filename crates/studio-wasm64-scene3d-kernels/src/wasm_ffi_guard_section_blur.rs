//! VRM 의상 캡슐 가드(#61) · 3D 단면 평면 클리핑/교차(#62) ·
//! 선화 보존 선택적 가우시안 양방향 필터(#63) C-ABI 선형 메모리 FFI 경계.
//!
//! 모든 포인터는 `RawReg` + `check_regions`로 null·정렬·길이 오버플로·선형 메모리 경계·쓰기 비중첩을
//! 검증한 뒤에만 슬라이스로 변환한다.

use crate::bg3d_section_plane_ops::{
    section_plane_clip_and_intersect_f64, SECTION_FLAG_CLIP_KEPT, SECTION_FLAG_INTERSECT,
    SECTION_PLANE_F64_LEN, SECTION_STATS_U32_LEN,
};
use crate::selective_gaussian_bilateral::{
    selective_gaussian_bilateral_rgba, SELECTIVE_BLUR_MAX_RADIUS, SELECTIVE_BLUR_META_U32_LEN,
};
use crate::vrm_garment_capsule_guard::{
    vrm_guard_garment_capsule_clipping_f32, VRM_GUARD_CAPSULE_F64_STRIDE,
    VRM_GUARD_CAP_METRIC_STRIDE, VRM_GUARD_SUMMARY_U32_LEN,
};
use crate::wasm_ffi::{
    check_regions, cmul_const, cmul_u32, finish_count, opt_ro, opt_rw, reg_r, reg_w, ro, run_ffi,
    rw,
};
use crate::FFI_ERR_INVALID_PARAMETER;

/// Export #61: VRM 의상-신체 바운딩 캡슐 관통 탐지 · 2mm Push-Out(`f32x4` SIMD128) FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_vrm_guard_garment_capsule_clipping_f32(
    in_positions_ptr: *const f32,
    vertex_count: u32,
    garment_normals_ptr: *const f32,
    normal_vertex_count: u32,
    capsules_f64_ptr: *const f64,
    capsule_count: u32,
    push_out_offset_m: f64,
    max_iterations: u32,
    out_positions_ptr: *mut f32,
    out_cap_counts_ptr: *mut u32,
    out_cap_order_ptr: *mut u32,
    out_cap_metrics_f64_ptr: *mut f64,
    out_summary_u32_ptr: *mut u32,
    out_max_pen_f64_ptr: *mut f64,
) -> i32 {
    run_ffi(|| {
        if garment_normals_ptr.is_null() && normal_vertex_count > 0 {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let pos_len = cmul_u32(vertex_count, 3)?;
        let nrm_len = if garment_normals_ptr.is_null() {
            0
        } else {
            cmul_u32(normal_vertex_count, 3)?
        };
        let cap_cnt = capsule_count as usize;
        let cap_f64_len = cmul_u32(capsule_count, VRM_GUARD_CAPSULE_F64_STRIDE as u32)?;
        let cap_met_len = cmul_u32(capsule_count, VRM_GUARD_CAP_METRIC_STRIDE as u32)?;
        check_regions(&[
            reg_r(in_positions_ptr, pos_len),
            reg_r(garment_normals_ptr, nrm_len),
            reg_r(capsules_f64_ptr, cap_f64_len),
            reg_w(out_positions_ptr, pos_len),
            reg_w(out_cap_counts_ptr, cap_cnt),
            reg_w(out_cap_order_ptr, cap_cnt),
            reg_w(out_cap_metrics_f64_ptr, cap_met_len),
            reg_w(out_summary_u32_ptr, VRM_GUARD_SUMMARY_U32_LEN),
            reg_w(out_max_pen_f64_ptr, 1),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (in_p, nrm, caps, out_p, o_cnt, o_ord, o_met, o_sum, o_max) = unsafe {
            (
                ro(in_positions_ptr, pos_len),
                opt_ro(garment_normals_ptr, nrm_len),
                ro(capsules_f64_ptr, cap_f64_len),
                rw(out_positions_ptr, pos_len),
                rw(out_cap_counts_ptr, cap_cnt),
                rw(out_cap_order_ptr, cap_cnt),
                rw(out_cap_metrics_f64_ptr, cap_met_len),
                rw(out_summary_u32_ptr, VRM_GUARD_SUMMARY_U32_LEN),
                rw(out_max_pen_f64_ptr, 1),
            )
        };
        finish_count(vrm_guard_garment_capsule_clipping_f32(
            in_p,
            nrm,
            caps,
            push_out_offset_m,
            max_iterations,
            out_p,
            o_cnt,
            o_ord,
            o_met,
            o_sum,
            o_max,
        ))
    })
}

/// Export #62: 3D 배경 단면 평면 AABB 엡실론 · 교차선 추출 · Sutherland-Hodgman 클리핑(`f64x2` SIMD128) FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_section_plane_clip_and_intersect_f64(
    triangles_ptr: *const f64,
    tri_count: u32,
    plane_f64_ptr: *const f64,
    world_limit: f64,
    override_epsilon: f64,
    flags: u32,
    max_segments: u32,
    out_segments_f64_ptr: *mut f64,
    out_coplanar_i8_ptr: *mut i8,
    out_kept_f32_ptr: *mut f32,
    out_stats_u32_ptr: *mut u32,
    out_epsilon_f64_ptr: *mut f64,
) -> i32 {
    run_ffi(|| {
        let tri_len = cmul_u32(tri_count, 9)?;
        let do_int = (flags & SECTION_FLAG_INTERSECT) != 0;
        let do_clip = (flags & SECTION_FLAG_CLIP_KEPT) != 0;
        let plane_len = if do_int || do_clip {
            SECTION_PLANE_F64_LEN
        } else {
            0
        };
        let seg_len = if do_int {
            cmul_u32(max_segments, 4)?
        } else {
            0
        };
        let cop_len = if do_int { max_segments as usize } else { 0 };
        let kept_len = if do_clip { cmul_u32(tri_count, 18)? } else { 0 };
        check_regions(&[
            reg_r(triangles_ptr, tri_len),
            reg_r(plane_f64_ptr, plane_len),
            reg_w(out_segments_f64_ptr, seg_len),
            reg_w(out_coplanar_i8_ptr, cop_len),
            reg_w(out_kept_f32_ptr, kept_len),
            reg_w(out_stats_u32_ptr, SECTION_STATS_U32_LEN),
            reg_w(out_epsilon_f64_ptr, 1),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (tris, plane, o_seg, o_cop, o_kept, o_stats, o_eps) = unsafe {
            (
                ro(triangles_ptr, tri_len),
                ro(plane_f64_ptr, plane_len),
                opt_rw(out_segments_f64_ptr, seg_len),
                opt_rw(out_coplanar_i8_ptr, cop_len),
                opt_rw(out_kept_f32_ptr, kept_len),
                rw(out_stats_u32_ptr, SECTION_STATS_U32_LEN),
                rw(out_epsilon_f64_ptr, 1),
            )
        };
        finish_count(section_plane_clip_and_intersect_f64(
            tris,
            plane,
            world_limit,
            override_epsilon,
            flags,
            max_segments as usize,
            o_seg,
            o_cop,
            o_kept,
            o_stats,
            o_eps,
        ))
    })
}

/// Export #63: 선화 보존 선택적 가우시안 양방향 RGBA 필터(`f64x2` SIMD128) FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_selective_gaussian_bilateral_rgba(
    src_rgba_ptr: *const u8,
    width: u32,
    height: u32,
    radius: u32,
    spatial_lut_ptr: *const f32,
    range_lut_ptr: *const f32,
    out_rgba_ptr: *mut u8,
    out_meta_u32_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let r = radius as usize;
        if r.wrapping_sub(1) >= SELECTIVE_BLUR_MAX_RADIUS {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let pixels = cmul_u32(width, height)?;
        let bytes = cmul_const(pixels, 4)?;
        let diam = r * 2 + 1;
        let spatial_len = diam * diam;
        check_regions(&[
            reg_r(src_rgba_ptr, bytes),
            reg_r(spatial_lut_ptr, spatial_len),
            reg_r(range_lut_ptr, 256),
            reg_w(out_rgba_ptr, bytes),
            reg_w(out_meta_u32_ptr, SELECTIVE_BLUR_META_U32_LEN),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (src, s_lut, r_lut, out, meta) = unsafe {
            (
                ro(src_rgba_ptr, bytes),
                ro(spatial_lut_ptr, spatial_len),
                ro(range_lut_ptr, 256),
                rw(out_rgba_ptr, bytes),
                rw(out_meta_u32_ptr, SELECTIVE_BLUR_META_U32_LEN),
            )
        };
        finish_count(selective_gaussian_bilateral_rgba(
            src,
            width as usize,
            height as usize,
            r,
            s_lut,
            r_lut,
            out,
            meta,
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{FFI_ERR_BUDGET_EXCEEDED, FFI_ERR_NULL_OR_ALIAS};

    #[test]
    fn ffi_exports_61_62_63_64_validate_alias_bounds_and_happy_paths() {
        unsafe {
            // #61
            let mut pos = [0.1_f32, 1.2, 0.0];
            let cap = [0.0_f64, 1.0, 0.0, 0.0, 1.4, 0.0, 0.12];
            let (mut out_p, mut c_cnt, mut c_ord, mut c_met, mut sum, mut max_p) = (
                [0.0_f32; 3],
                [0u32; 1],
                [0u32; 1],
                [0.0_f64; 2],
                [0u32; 3],
                [0.0_f64; 1],
            );
            assert_eq!(
                wasm_scene3d_vrm_guard_garment_capsule_clipping_f32(
                    pos.as_ptr(),
                    1,
                    core::ptr::null(),
                    0,
                    cap.as_ptr(),
                    1,
                    0.002,
                    3,
                    pos.as_mut_ptr(),
                    c_cnt.as_mut_ptr(),
                    c_ord.as_mut_ptr(),
                    c_met.as_mut_ptr(),
                    sum.as_mut_ptr(),
                    max_p.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_vrm_guard_garment_capsule_clipping_f32(
                    pos.as_ptr(),
                    1,
                    core::ptr::null(),
                    0,
                    cap.as_ptr(),
                    1,
                    0.002,
                    3,
                    out_p.as_mut_ptr(),
                    c_cnt.as_mut_ptr(),
                    c_ord.as_mut_ptr(),
                    c_met.as_mut_ptr(),
                    sum.as_mut_ptr(),
                    max_p.as_mut_ptr(),
                ),
                1,
            );
            assert_eq!(sum, [1, 1, 0]);

            // #62
            let tris = [0.0_f64, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 2.0, 0.0];
            let plane = [
                0.0_f64, 1.0, 0.0, 0.0, -1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, -1.0,
            ];
            let (mut segs, mut cop, mut kept, mut st, mut eps) = (
                [0.0_f64; 4],
                [0i8; 1],
                [0.0_f32; 18],
                [0u32; 2],
                [0.0_f64; 1],
            );
            assert_eq!(
                wasm_scene3d_section_plane_clip_and_intersect_f64(
                    tris.as_ptr(),
                    1,
                    plane.as_ptr(),
                    10_000.0,
                    0.0,
                    7,
                    0,
                    core::ptr::null_mut(),
                    core::ptr::null_mut(),
                    kept.as_mut_ptr(),
                    st.as_mut_ptr(),
                    eps.as_mut_ptr(),
                ),
                FFI_ERR_BUDGET_EXCEEDED,
            );
            assert_eq!(
                wasm_scene3d_section_plane_clip_and_intersect_f64(
                    tris.as_ptr(),
                    1,
                    plane.as_ptr(),
                    10_000.0,
                    0.0,
                    7,
                    1,
                    segs.as_mut_ptr(),
                    cop.as_mut_ptr(),
                    kept.as_mut_ptr(),
                    st.as_mut_ptr(),
                    eps.as_mut_ptr(),
                ),
                1,
            );
            assert_eq!(st, [1, 2]);

            // #63 (selective gaussian bilateral)
            let mut src = [
                200u8, 100, 50, 255, 220, 110, 60, 255, 200, 100, 50, 255, 220, 110, 60, 255,
            ];
            let mut out = [0u8; 16];
            let mut meta = [0u32; 5];
            let s_lut = [1.0_f32; 9];
            let r_lut = [1.0_f32; 256];
            assert_eq!(
                wasm_scene3d_selective_gaussian_bilateral_rgba(
                    src.as_ptr(),
                    2,
                    2,
                    1,
                    s_lut.as_ptr(),
                    r_lut.as_ptr(),
                    src.as_mut_ptr(),
                    meta.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_selective_gaussian_bilateral_rgba(
                    src.as_ptr(),
                    2,
                    2,
                    1,
                    s_lut.as_ptr(),
                    r_lut.as_ptr(),
                    out.as_mut_ptr(),
                    meta.as_mut_ptr(),
                ),
                4,
            );
            assert_eq!(out[3], 255);
        }
    }
}
