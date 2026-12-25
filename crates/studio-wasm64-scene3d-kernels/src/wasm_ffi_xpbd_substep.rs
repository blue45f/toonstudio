//! XPBD 의상 단일 호출 융합 서브스텝(Export #51) 및 정수 공간 해시 자가충돌 브로드페이즈(Export #52)
//! C-ABI 선형 메모리 FFI 경계.
//!
//! 모든 포인터는 `reg_r`·`reg_w`·`check_alias`로 null·정렬·길이 오버플로·선형 메모리 경계·쓰기 비중첩을
//! 검증한 뒤에만 슬라이스로 변환한다.

use crate::wasm_ffi::{
    check_regions, cmul_const, cmul_u32, reg_r, reg_w, ro, run_ffi, rw, FfiCountExt,
};
use crate::xpbd_cloth_capsules::XPBD_SAMPLED_CAPSULE_F64_STRIDE;
use crate::xpbd_self_and_finalize::{XPBD_FINALIZE_METRICS_F32_LEN, XPBD_PIN_FRAME_F64_STRIDE};
use crate::xpbd_substep_and_broadphase::{
    xpbd_build_self_collision_pairs_f32, xpbd_step_substep_f32, XPBD_SELF_COLLISION_STATS_U32_LEN,
    XPBD_SUBSTEP_COUNTS_U32_LEN, XPBD_SUBSTEP_PARAMS_F64_LEN,
};
use crate::{FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER};

/// Export #51: 단일 호출 융합 XPBD 의상 서브스텝 FFI.
///
/// - `params_f64_ptr`: 9×`f64` (`[step_seconds, damping, gx, gy, gz, structural_compliance, bend_compliance, self_compliance, cell_size]`).
/// - `dist_counts_ptr`: 3×`u32` (`[structural_cnt, bend_cnt, seam_cnt]`, null이면 모두 0).
/// - `out_metrics_f32_ptr`: 10×`f32` (후처리 10종 진단 메트릭).
/// - `out_counts_u32_ptr`: 5×`u32` (`[capsule_contacts, self_pairs, candidate_checks, broadphase_work, budget_status]`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_xpbd_step_substep_f32(
    positions_ptr: *mut f32,
    velocities_ptr: *mut f32,
    rest_positions_ptr: *const f32,
    particle_count: u32,
    inverse_masses_ptr: *const f32,
    particle_radii_ptr: *const f32,
    fixed_mask_ptr: *const u8,
    pin_indices_ptr: *const u32,
    pin_frames_f64_ptr: *const f64,
    pin_count: u32,
    dist_pairs_ptr: *const u32,
    dist_rest_lengths_ptr: *const f32,
    dist_counts_ptr: *const u32,
    seam_compliances_ptr: *const f32,
    capsules_f64_ptr: *const f64,
    capsule_count: u32,
    exclusion_pairs_ptr: *const u32,
    exclusion_pair_count: u32,
    params_f64_ptr: *const f64,
    iterations: u32,
    flags: u32,
    available_work_units: u32,
    max_self_collision_pairs: u32,
    out_metrics_f32_ptr: *mut f32,
    out_counts_u32_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let p_cnt = particle_count as usize;
        let pin_cnt = pin_count as usize;
        let pos_len = cmul_u32(particle_count, 3)?;
        let pin_frame_len = cmul_u32(pin_count, XPBD_PIN_FRAME_F64_STRIDE as u32)?;
        let cap_len = cmul_u32(capsule_count, XPBD_SAMPLED_CAPSULE_F64_STRIDE as u32)?;
        let excl_len = cmul_u32(exclusion_pair_count, 2)?;

        let dist_counts_len = if dist_counts_ptr.is_null() { 0 } else { 3 };
        let dist_counts_reg = reg_r(dist_counts_ptr, dist_counts_len);
        let dist_counts = if dist_counts_len == 3 {
            check_regions(&[dist_counts_reg])?;
            // SAFETY: `check_regions(&[dist_counts_reg])`로 비-null·정렬·선형 메모리 경계를 검증했다.
            let c = unsafe { ro(dist_counts_ptr, 3) };
            [c[0] as usize, c[1] as usize, c[2] as usize]
        } else {
            [0, 0, 0]
        };
        let total_dist = dist_counts[0]
            .checked_add(dist_counts[1])
            .and_then(|v| v.checked_add(dist_counts[2]))
            .ok_or(FFI_ERR_INVALID_DIMENSIONS)?;
        let dist_pair_len = cmul_const(total_dist, 2)?;
        let seam_cnt = dist_counts[2];

        check_regions(&[
            reg_w(positions_ptr, pos_len),
            reg_w(velocities_ptr, pos_len),
            reg_r(rest_positions_ptr, pos_len),
            reg_r(inverse_masses_ptr, p_cnt),
            reg_r(particle_radii_ptr, p_cnt),
            reg_r(fixed_mask_ptr, p_cnt),
            reg_r(pin_indices_ptr, pin_cnt),
            reg_r(pin_frames_f64_ptr, pin_frame_len),
            reg_r(dist_pairs_ptr, dist_pair_len),
            reg_r(dist_rest_lengths_ptr, total_dist),
            dist_counts_reg,
            reg_r(seam_compliances_ptr, seam_cnt),
            reg_r(capsules_f64_ptr, cap_len),
            reg_r(exclusion_pairs_ptr, excl_len),
            reg_r(params_f64_ptr, XPBD_SUBSTEP_PARAMS_F64_LEN),
            reg_w(out_metrics_f32_ptr, XPBD_FINALIZE_METRICS_F32_LEN),
            reg_w(out_counts_u32_ptr, XPBD_SUBSTEP_COUNTS_U32_LEN),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (
            positions,
            velocities,
            rest_positions,
            inv_masses,
            radii,
            fixed_mask,
            pin_indices,
            pin_frames,
            dist_pairs,
            dist_rest,
            seam_comp,
            capsules,
            exclusions,
            params,
            out_metrics,
            out_counts,
        ) = unsafe {
            (
                rw(positions_ptr, pos_len),
                rw(velocities_ptr, pos_len),
                ro(rest_positions_ptr, pos_len),
                ro(inverse_masses_ptr, p_cnt),
                ro(particle_radii_ptr, p_cnt),
                ro(fixed_mask_ptr, p_cnt),
                ro(pin_indices_ptr, pin_cnt),
                ro(pin_frames_f64_ptr, pin_frame_len),
                ro(dist_pairs_ptr, dist_pair_len),
                ro(dist_rest_lengths_ptr, total_dist),
                ro(seam_compliances_ptr, seam_cnt),
                ro(capsules_f64_ptr, cap_len),
                ro(exclusion_pairs_ptr, excl_len),
                ro(params_f64_ptr, XPBD_SUBSTEP_PARAMS_F64_LEN),
                rw(out_metrics_f32_ptr, XPBD_FINALIZE_METRICS_F32_LEN),
                rw(out_counts_u32_ptr, XPBD_SUBSTEP_COUNTS_U32_LEN),
            )
        };
        xpbd_step_substep_f32(
            positions,
            velocities,
            rest_positions,
            inv_masses,
            radii,
            fixed_mask,
            pin_indices,
            pin_frames,
            dist_pairs,
            dist_rest,
            dist_counts,
            seam_comp,
            capsules,
            exclusions,
            params,
            iterations,
            flags,
            available_work_units,
            max_self_collision_pairs,
            out_metrics,
            out_counts,
        )
        .ffi_count()
    })
}

/// Export #52: 무문자열 정수 공간 해시 자가충돌 쌍 구축 FFI.
///
/// - `out_pairs_ptr`: 최대 `out_pair_capacity × 2` 개의 `u32` (정렬된 `[a0, b0, ...]`).
/// - `out_stats_ptr`: 4×`u32` (`[pair_count, candidate_check_count, broadphase_work_units, status_flag]`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_xpbd_build_self_collision_pairs_f32(
    positions_ptr: *const f32,
    particle_count: u32,
    particle_radii_ptr: *const f32,
    exclusion_pairs_ptr: *const u32,
    exclusion_pair_count: u32,
    cell_size: f64,
    available_work_units: u32,
    solver_iterations: u32,
    max_self_collision_pairs: u32,
    out_pairs_ptr: *mut u32,
    out_pair_capacity: u32,
    out_stats_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        if !cell_size.is_finite() || cell_size <= 0.0 {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let p_cnt = particle_count as usize;
        let pos_len = cmul_u32(particle_count, 3)?;
        let excl_len = cmul_u32(exclusion_pair_count, 2)?;
        let out_pairs_len = cmul_u32(out_pair_capacity, 2)?;
        check_regions(&[
            reg_r(positions_ptr, pos_len),
            reg_r(particle_radii_ptr, p_cnt),
            reg_r(exclusion_pairs_ptr, excl_len),
            reg_w(out_pairs_ptr, out_pairs_len),
            reg_w(out_stats_ptr, XPBD_SELF_COLLISION_STATS_U32_LEN),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, radii, exclusions, out_pairs, out_stats) = unsafe {
            (
                ro(positions_ptr, pos_len),
                ro(particle_radii_ptr, p_cnt),
                ro(exclusion_pairs_ptr, excl_len),
                rw(out_pairs_ptr, out_pairs_len),
                rw(out_stats_ptr, XPBD_SELF_COLLISION_STATS_U32_LEN),
            )
        };
        xpbd_build_self_collision_pairs_f32(
            positions,
            radii,
            exclusions,
            cell_size,
            available_work_units,
            solver_iterations,
            max_self_collision_pairs,
            out_pairs,
            out_stats,
        )
        .ffi_count()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::xpbd_cloth_capsules::XPBD_FIXED_DT_F64;
    use crate::xpbd_substep_and_broadphase::{
        XPBD_BUDGET_STATUS_OK, XPBD_SUBSTEP_FLAG_SELF_COLLISION,
    };
    use crate::{FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS};

    #[test]
    fn ffi_exports_validate_alias_nan_oob_cell_size_and_happy_paths() {
        let pos = [
            0.0_f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0,
            1.0, 0.0,
        ];
        let radii = [0.1_f32; 6];
        let excl = [0u32, 1, 1, 2, 0, 2, 3, 4, 4, 5, 3, 5];
        let mut out_pairs = [88u32; 16];
        let mut out_stats = [77u32; XPBD_SELF_COLLISION_STATS_U32_LEN];

        // SAFETY: 테스트용 스택 버퍼로 Export #52 및 #51의 FFI 오류·정상 경로를 검증한다.
        unsafe {
            assert_eq!(
                wasm_scene3d_xpbd_build_self_collision_pairs_f32(
                    pos.as_ptr(),
                    6,
                    radii.as_ptr(),
                    excl.as_ptr(),
                    6,
                    -0.2,
                    100_000,
                    8,
                    64,
                    out_pairs.as_mut_ptr(),
                    8,
                    out_stats.as_mut_ptr(),
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(
                wasm_scene3d_xpbd_build_self_collision_pairs_f32(
                    pos.as_ptr(),
                    6,
                    radii.as_ptr(),
                    excl.as_ptr(),
                    6,
                    0.2,
                    100_000,
                    8,
                    64,
                    out_pairs.as_mut_ptr(),
                    8,
                    out_pairs.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_xpbd_build_self_collision_pairs_f32(
                    pos.as_ptr(),
                    6,
                    radii.as_ptr(),
                    [0u32, 99].as_ptr(),
                    1,
                    0.2,
                    100_000,
                    8,
                    64,
                    out_pairs.as_mut_ptr(),
                    8,
                    out_stats.as_mut_ptr(),
                ),
                FFI_ERR_OUT_OF_BOUNDS,
            );
            assert_eq!(out_pairs[0], 88);
            assert_eq!(out_stats, [77u32; XPBD_SELF_COLLISION_STATS_U32_LEN]);

            assert_eq!(
                wasm_scene3d_xpbd_build_self_collision_pairs_f32(
                    pos.as_ptr(),
                    6,
                    radii.as_ptr(),
                    excl.as_ptr(),
                    6,
                    0.2,
                    100_000,
                    8,
                    64,
                    out_pairs.as_mut_ptr(),
                    8,
                    out_stats.as_mut_ptr(),
                ),
                3,
            );
            assert_eq!(&out_pairs[0..6], &[0, 3, 1, 4, 2, 5]);
            assert_eq!(out_stats[0], 3);
            assert_eq!(out_stats[3], XPBD_BUDGET_STATUS_OK);

            // Export #51 alias / NaN / happy
            let mut s_pos = pos;
            let mut s_vel = [0.0_f32; 18];
            let inv_m = [0.0_f32, 1.0, 1.0, 1.0, 1.0, 1.0];
            let fixed = [1u8, 0, 0, 0, 0, 0];
            let dist_counts = [6u32, 0, 0];
            let dist_rest = [1.0_f32; 6];
            let params = [
                XPBD_FIXED_DT_F64,
                0.995,
                0.0,
                -9.81,
                0.0,
                0.0,
                0.0,
                0.0,
                0.2,
            ];
            let mut metrics = [55.0_f32; XPBD_FINALIZE_METRICS_F32_LEN];
            let mut counts = [44u32; XPBD_SUBSTEP_COUNTS_U32_LEN];

            assert_eq!(
                wasm_scene3d_xpbd_step_substep_f32(
                    s_pos.as_mut_ptr(),
                    s_pos.as_mut_ptr(),
                    pos.as_ptr(),
                    6,
                    inv_m.as_ptr(),
                    radii.as_ptr(),
                    fixed.as_ptr(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    excl.as_ptr(),
                    dist_rest.as_ptr(),
                    dist_counts.as_ptr(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    excl.as_ptr(),
                    6,
                    params.as_ptr(),
                    4,
                    XPBD_SUBSTEP_FLAG_SELF_COLLISION,
                    500_000,
                    64,
                    metrics.as_mut_ptr(),
                    counts.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            let mut bad_p = params;
            bad_p[0] = f64::NAN;
            assert_eq!(
                wasm_scene3d_xpbd_step_substep_f32(
                    s_pos.as_mut_ptr(),
                    s_vel.as_mut_ptr(),
                    pos.as_ptr(),
                    6,
                    inv_m.as_ptr(),
                    radii.as_ptr(),
                    fixed.as_ptr(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    excl.as_ptr(),
                    dist_rest.as_ptr(),
                    dist_counts.as_ptr(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    excl.as_ptr(),
                    6,
                    bad_p.as_ptr(),
                    4,
                    XPBD_SUBSTEP_FLAG_SELF_COLLISION,
                    500_000,
                    64,
                    metrics.as_mut_ptr(),
                    counts.as_mut_ptr(),
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(s_pos, pos);
            assert_eq!(metrics[0], 55.0);
            assert_eq!(counts[0], 44);

            assert_eq!(
                wasm_scene3d_xpbd_step_substep_f32(
                    s_pos.as_mut_ptr(),
                    s_vel.as_mut_ptr(),
                    pos.as_ptr(),
                    6,
                    inv_m.as_ptr(),
                    radii.as_ptr(),
                    fixed.as_ptr(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    excl.as_ptr(),
                    dist_rest.as_ptr(),
                    dist_counts.as_ptr(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    excl.as_ptr(),
                    6,
                    params.as_ptr(),
                    4,
                    XPBD_SUBSTEP_FLAG_SELF_COLLISION,
                    500_000,
                    64,
                    metrics.as_mut_ptr(),
                    counts.as_mut_ptr(),
                ),
                6,
            );
            assert_eq!(&s_pos[0..3], &[0.0, 0.0, 0.0]);
            assert_eq!(counts[1], 3);
            assert_eq!(counts[4], XPBD_BUDGET_STATUS_OK);
        }
    }
}
