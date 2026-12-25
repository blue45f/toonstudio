//! VRM 의상 버텍스 컨폼 · 피부 관통 밀어내기 · 언더메시 트리밍 마스크 C-ABI FFI 경계.
//!
//! 모든 포인터는 `reg_r`·`reg_w`·`check_alias`로 null·정렬·길이 오버플로·비중첩을
//! 검증한 뒤에만 슬라이스로 변환한다.

use studio_wasm_ffi_core::count_to_i32;

use crate::vrm_garment_conform::{
    build_vrm_undermesh_trim_mask_u8, conform_vrm_garment_to_body_f32,
    resolve_vrm_garment_skin_pushout_f32, VrmBodyZoneFitProfile, VrmGarmentPushoutOptions,
};
use crate::wasm_ffi::{check_regions, cmul_u32, reg_r, reg_w, ro, run_ffi, rw, FfiCountExt};
use crate::{map_kernel_error, FFI_ERR_INVALID_PARAMETER};

/// 4구간(어깨·가슴·허리·골반) 가우시안 체형 비율 의상 정점 컨폼 FFI.
///
/// `profile_f64_ptr`: 6×`f64` (`[height_scale, shoulder_width_scale, chest_depth_scale,
/// waist_width_scale, hip_width_scale, reference_height_m]`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_conform_vrm_garment_to_body_f32(
    garment_positions_ptr: *const f32,
    garment_vertex_count: u32,
    profile_f64_ptr: *const f64,
    out_positions_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let pos_len = cmul_u32(garment_vertex_count, 3)?;
        check_regions(&[
            reg_r(garment_positions_ptr, pos_len),
            reg_r(profile_f64_ptr, 6),
            reg_w(out_positions_ptr, pos_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (garment_pos, p, out_pos) = unsafe {
            (
                ro(garment_positions_ptr, pos_len),
                ro(profile_f64_ptr, 6),
                rw(out_positions_ptr, pos_len),
            )
        };
        let profile = VrmBodyZoneFitProfile {
            height_scale: p[0],
            shoulder_width_scale: p[1],
            chest_depth_scale: p[2],
            waist_width_scale: p[3],
            hip_width_scale: p[4],
            reference_height_m: p[5],
        };
        conform_vrm_garment_to_body_f32(garment_pos, &profile, out_pos).ffi_count()
    })
}

/// 3D 공간 해시 격자 기반 피부 관통 밀어내기(Pushout) FFI.
///
/// `out_summary_f64_ptr`: 3×`f64` (`[initial_penetration_count, remaining_penetration_count, max_pushout_mm]`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_resolve_vrm_garment_skin_pushout_f32(
    garment_positions_ptr: *const f32,
    garment_vertex_count: u32,
    body_positions_ptr: *const f32,
    body_normals_ptr: *const f32,
    body_vertex_count: u32,
    min_clearance_mm: f64,
    pushout_iterations: u32,
    collision_search_radius_m: f64,
    out_positions_ptr: *mut f32,
    out_summary_f64_ptr: *mut f64,
) -> i32 {
    run_ffi(|| {
        if !min_clearance_mm.is_finite() || !collision_search_radius_m.is_finite() {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let g_len = cmul_u32(garment_vertex_count, 3)?;
        let b_len = cmul_u32(body_vertex_count, 3)?;
        let sum_len = if out_summary_f64_ptr.is_null() { 0 } else { 3 };
        check_regions(&[
            reg_r(garment_positions_ptr, g_len),
            reg_r(body_positions_ptr, b_len),
            reg_r(body_normals_ptr, b_len),
            reg_w(out_positions_ptr, g_len),
            reg_w(out_summary_f64_ptr, sum_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (garment_pos, body_pos, body_nrm, out_pos, summary_out) = unsafe {
            (
                ro(garment_positions_ptr, g_len),
                ro(body_positions_ptr, b_len),
                ro(body_normals_ptr, b_len),
                rw(out_positions_ptr, g_len),
                rw(out_summary_f64_ptr, sum_len),
            )
        };
        let opts = VrmGarmentPushoutOptions {
            min_clearance_mm,
            pushout_iterations,
            collision_search_radius_m,
        };
        let summary =
            resolve_vrm_garment_skin_pushout_f32(garment_pos, body_pos, body_nrm, &opts, out_pos)
                .map_err(map_kernel_error)?;
        if summary_out.len() == 3 {
            summary_out[0] = f64::from(summary.initial_penetration_count);
            summary_out[1] = f64::from(summary.remaining_penetration_count);
            summary_out[2] = summary.max_pushout_mm;
        }
        Ok(count_to_i32(garment_vertex_count as usize))
    })
}

/// 3D 공간 해시 격자 기반 자동 언더메시 트리밍 마스크(`0`/`1`) 생성 FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_build_vrm_undermesh_trim_mask_u8(
    body_positions_ptr: *const f32,
    body_normals_ptr: *const f32,
    body_vertex_count: u32,
    garment_positions_ptr: *const f32,
    garment_vertex_count: u32,
    cover_radius_m: f64,
    out_hidden_flags_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        if !cover_radius_m.is_finite() {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let b_cnt = body_vertex_count as usize;
        let b_len = cmul_u32(body_vertex_count, 3)?;
        let g_len = cmul_u32(garment_vertex_count, 3)?;
        check_regions(&[
            reg_r(body_positions_ptr, b_len),
            reg_r(body_normals_ptr, b_len),
            reg_r(garment_positions_ptr, g_len),
            reg_w(out_hidden_flags_ptr, b_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (body_pos, body_nrm, garment_pos, out_flags) = unsafe {
            (
                ro(body_positions_ptr, b_len),
                ro(body_normals_ptr, b_len),
                ro(garment_positions_ptr, g_len),
                rw(out_hidden_flags_ptr, b_cnt),
            )
        };
        build_vrm_undermesh_trim_mask_u8(body_pos, body_nrm, garment_pos, cover_radius_m, out_flags)
            .ffi_count()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::FFI_ERR_NULL_OR_ALIAS;

    #[test]
    fn ffi_validates_null_aliasing_and_non_finite_parameters() {
        let mut garment = [-0.1_f32, 1.3, -0.008, 0.1, 1.3, 0.015];
        let mut out = [0.0_f32; 6];
        let profile = [1.0_f64, 1.2, 1.0, 1.0, 1.0, 1.7];
        let body_pos = [-0.1_f32, 1.3, 0.0, 0.1, 1.3, 0.0];
        let body_nrm = [0.0_f32, 0.0, 1.0, 0.0, 0.0, 1.0];
        let mut summary = [0.0_f64; 3];
        let mut flags = [0u8; 2];

        // SAFETY: 테스트용 스택 버퍼로 정상 호출 및 오류 경로를 검증한다.
        unsafe {
            assert_eq!(
                wasm_scene3d_conform_vrm_garment_to_body_f32(
                    garment.as_ptr(),
                    2,
                    profile.as_ptr(),
                    garment.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_conform_vrm_garment_to_body_f32(
                    garment.as_ptr(),
                    2,
                    core::ptr::null(),
                    out.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_conform_vrm_garment_to_body_f32(
                    garment.as_ptr(),
                    2,
                    profile.as_ptr(),
                    out.as_mut_ptr(),
                ),
                2,
            );
            assert!(out[0].abs() > 0.1);

            assert_eq!(
                wasm_scene3d_resolve_vrm_garment_skin_pushout_f32(
                    garment.as_ptr(),
                    2,
                    body_pos.as_ptr(),
                    body_nrm.as_ptr(),
                    2,
                    f64::NAN,
                    2,
                    0.12,
                    out.as_mut_ptr(),
                    summary.as_mut_ptr(),
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(
                wasm_scene3d_resolve_vrm_garment_skin_pushout_f32(
                    garment.as_ptr(),
                    2,
                    body_pos.as_ptr(),
                    body_nrm.as_ptr(),
                    2,
                    3.5,
                    2,
                    0.12,
                    garment.as_mut_ptr(),
                    summary.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_resolve_vrm_garment_skin_pushout_f32(
                    garment.as_ptr(),
                    2,
                    body_pos.as_ptr(),
                    body_nrm.as_ptr(),
                    2,
                    3.5,
                    2,
                    0.12,
                    out.as_mut_ptr(),
                    summary.as_mut_ptr(),
                ),
                2,
            );
            assert_eq!(summary[0], 1.0);
            assert_eq!(summary[1], 0.0);
            assert!(summary[2] > 10.0);

            assert_eq!(
                wasm_scene3d_build_vrm_undermesh_trim_mask_u8(
                    body_pos.as_ptr(),
                    body_nrm.as_ptr(),
                    2,
                    garment.as_ptr(),
                    2,
                    f64::INFINITY,
                    flags.as_mut_ptr(),
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(
                wasm_scene3d_build_vrm_undermesh_trim_mask_u8(
                    body_pos.as_ptr(),
                    body_nrm.as_ptr(),
                    2,
                    garment.as_ptr(),
                    2,
                    0.08,
                    flags.as_mut_ptr(),
                ),
                1,
            );
            assert_eq!(flags, [0, 1]);
        }
    }
}
