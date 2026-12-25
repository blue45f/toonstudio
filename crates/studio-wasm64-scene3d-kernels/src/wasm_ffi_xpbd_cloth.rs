//! XPBD 의상 거리 제약 · 스웹 캡슐 충돌 · 다중 패스 인체 캡슐 접촉 투영 C-ABI FFI 경계.
//!
//! 모든 포인터는 `reg_r`·`reg_w`·`check_alias`로 null·정렬·길이 오버플로·비중첩을
//! 검증한 뒤에만 슬라이스로 변환한다.

use studio_wasm_ffi_core::count_to_i32;

use crate::wasm_ffi::{check_regions, cmul_const, cmul_u32, opt_ro, reg_r, reg_w, ro, run_ffi, rw};
use crate::xpbd_cloth_capsules::{
    xpbd_project_body_capsule_contacts_f32, xpbd_solve_distance_constraints_f32,
    xpbd_solve_sampled_capsules_f32, XPBD_BODY_CAPSULE_F64_STRIDE, XPBD_SAMPLED_CAPSULE_F64_STRIDE,
    XPBD_SELECTED_CONTACT_F32_STRIDE,
};
use crate::xpbd_self_and_finalize::{
    xpbd_finalize_velocity_friction_and_metrics_f32, xpbd_solve_self_collision_f32,
    XPBD_FINALIZE_METRICS_F32_LEN, XPBD_PIN_FRAME_F64_STRIDE,
};
use crate::{
    map_kernel_error, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS,
};

/// 1) 순차 Gauss-Seidel XPBD 거리 제약 해결 FFI.
///
/// `compliances_ptr`가 null이면 `uniform_compliance`를 사용하고, 비-null이면 제약별
/// `compliances[c]`를 사용한다.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_xpbd_solve_distance_constraints_f32(
    positions_ptr: *mut f32,
    particle_count: u32,
    inverse_masses_ptr: *const f32,
    kinematic_mask_ptr: *const u8,
    pairs_ptr: *const u32,
    rest_lengths_ptr: *const f32,
    compliances_ptr: *const f32,
    uniform_compliance: f64,
    constraint_count: u32,
    lambdas_ptr: *mut f32,
    iterations: u32,
) -> i32 {
    run_ffi(|| {
        if !uniform_compliance.is_finite()
            || (compliances_ptr.is_null() && uniform_compliance < 0.0)
        {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let p_cnt = particle_count as usize;
        let c_cnt = constraint_count as usize;
        let pos_len = cmul_u32(particle_count, 3)?;
        let pair_len = cmul_u32(constraint_count, 2)?;
        let comp_len = if compliances_ptr.is_null() { 0 } else { c_cnt };
        check_regions(&[
            reg_w(positions_ptr, pos_len),
            reg_r(inverse_masses_ptr, p_cnt),
            reg_r(kinematic_mask_ptr, p_cnt),
            reg_r(pairs_ptr, pair_len),
            reg_r(rest_lengths_ptr, c_cnt),
            reg_r(compliances_ptr, comp_len),
            reg_w(lambdas_ptr, c_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, inv_masses, kin_mask, pairs, rest_lengths, compliances, lambdas) = unsafe {
            (
                rw(positions_ptr, pos_len),
                ro(inverse_masses_ptr, p_cnt),
                ro(kinematic_mask_ptr, p_cnt),
                ro(pairs_ptr, pair_len),
                ro(rest_lengths_ptr, c_cnt),
                opt_ro(compliances_ptr, comp_len),
                rw(lambdas_ptr, c_cnt),
            )
        };
        xpbd_solve_distance_constraints_f32(
            positions,
            inv_masses,
            kin_mask,
            pairs,
            rest_lengths,
            compliances,
            uniform_compliance,
            lambdas,
            iterations,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

/// 2) 3점 샘플링(`0, 0.5, 1`) 스웹 캡슐 충돌 해결 FFI.
///
/// `capsules_f64_ptr`: stride 15×`f64` (`[prevHead(3), prevTail(3), curHead(3), curTail(3), radius, friction, compliance]`).
/// `selected_contact_f32_ptr`: stride 8×`f32` (`[penetration, nx, ny, nz, friction, colliderVx, colliderVy, colliderVz]`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_xpbd_solve_sampled_capsules_f32(
    positions_ptr: *mut f32,
    particle_count: u32,
    inverse_masses_ptr: *const f32,
    particle_radii_ptr: *const f32,
    kinematic_mask_ptr: *const u8,
    capsules_f64_ptr: *const f64,
    capsule_count: u32,
    lambdas_ptr: *mut f32,
    contact_mask_ptr: *mut u8,
    selected_capsule_idx_ptr: *mut i32,
    selected_contact_f32_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let p_cnt = particle_count as usize;
        let pos_len = cmul_u32(particle_count, 3)?;
        let cap_len = cmul_u32(capsule_count, XPBD_SAMPLED_CAPSULE_F64_STRIDE as u32)?;
        let lam_len = cmul_u32(particle_count, capsule_count)?;
        let sel_f32_len = cmul_u32(particle_count, XPBD_SELECTED_CONTACT_F32_STRIDE as u32)?;
        check_regions(&[
            reg_w(positions_ptr, pos_len),
            reg_r(inverse_masses_ptr, p_cnt),
            reg_r(particle_radii_ptr, p_cnt),
            reg_r(kinematic_mask_ptr, p_cnt),
            reg_r(capsules_f64_ptr, cap_len),
            reg_w(lambdas_ptr, lam_len),
            reg_w(contact_mask_ptr, lam_len),
            reg_w(selected_capsule_idx_ptr, p_cnt),
            reg_w(selected_contact_f32_ptr, sel_f32_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (
            positions,
            inv_masses,
            particle_radii,
            kin_mask,
            capsules,
            lambdas,
            contact_mask,
            selected_idx,
            selected_f32,
        ) = unsafe {
            (
                rw(positions_ptr, pos_len),
                ro(inverse_masses_ptr, p_cnt),
                ro(particle_radii_ptr, p_cnt),
                ro(kinematic_mask_ptr, p_cnt),
                ro(capsules_f64_ptr, cap_len),
                rw(lambdas_ptr, lam_len),
                rw(contact_mask_ptr, lam_len),
                rw(selected_capsule_idx_ptr, p_cnt),
                rw(selected_contact_f32_ptr, sel_f32_len),
            )
        };
        xpbd_solve_sampled_capsules_f32(
            positions,
            inv_masses,
            particle_radii,
            kin_mask,
            capsules,
            lambdas,
            contact_mask,
            selected_idx,
            selected_f32,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

/// 3) 다중 패스 인체 캡슐 접촉 투영 + 캡슐별 최종 관통량 측정 통합 FFI.
///
/// `capsules_f64_ptr`: stride 7×`f64` (`[currentHead(3), currentTail(3), radius]`).
/// `out_summary_f64_ptr`: 2×`f64` (`[maxDisplacementM, maxPenetrationM]`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_xpbd_project_body_capsule_contacts_f32(
    positions_ptr: *mut f32,
    particle_count: u32,
    pinned_mask_ptr: *const u8,
    particle_radii_ptr: *const f32,
    capsules_f64_ptr: *const f64,
    capsule_count: u32,
    fallback_dir_f64_ptr: *const f64,
    passes: u32,
    out_summary_f64_ptr: *mut f64,
    out_per_capsule_pen_f32_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let p_cnt = particle_count as usize;
        let c_cnt = capsule_count as usize;
        let pos_len = cmul_u32(particle_count, 3)?;
        let cap_len = cmul_u32(capsule_count, XPBD_BODY_CAPSULE_F64_STRIDE as u32)?;
        check_regions(&[
            reg_w(positions_ptr, pos_len),
            reg_r(pinned_mask_ptr, p_cnt),
            reg_r(particle_radii_ptr, p_cnt),
            reg_r(capsules_f64_ptr, cap_len),
            reg_r(fallback_dir_f64_ptr, 3),
            reg_w(out_summary_f64_ptr, 2),
            reg_w(out_per_capsule_pen_f32_ptr, c_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, pinned, radii, capsules, fb, out_summary, out_per_cap) = unsafe {
            (
                rw(positions_ptr, pos_len),
                ro(pinned_mask_ptr, p_cnt),
                ro(particle_radii_ptr, p_cnt),
                ro(capsules_f64_ptr, cap_len),
                ro(fallback_dir_f64_ptr, 3),
                rw(out_summary_f64_ptr, 2),
                rw(out_per_capsule_pen_f32_ptr, c_cnt),
            )
        };
        let summary = xpbd_project_body_capsule_contacts_f32(
            positions,
            pinned,
            radii,
            capsules,
            [fb[0], fb[1], fb[2]],
            passes,
            out_per_cap,
        )
        .map_err(map_kernel_error)?;
        out_summary[0] = summary.max_displacement_m;
        out_summary[1] = summary.max_penetration_m;
        Ok(count_to_i32(p_cnt))
    })
}

/// 4) 순차 Gauss-Seidel XPBD 자가충돌 쌍 부등식 거리 투영 FFI.
///
/// `particle_radii_ptr`가 비-null이면 `radii[a] + radii[b]`, null이면 `uniform_min_distance`를 사용한다.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_xpbd_solve_self_collision_f32(
    positions_ptr: *mut f32,
    particle_count: u32,
    inverse_masses_ptr: *const f32,
    particle_radii_ptr: *const f32,
    uniform_min_distance: f64,
    kinematic_mask_ptr: *const u8,
    pairs_ptr: *const u32,
    pair_count: u32,
    compliance: f64,
    lambdas_ptr: *mut f32,
    iterations: u32,
) -> i32 {
    run_ffi(|| {
        if !compliance.is_finite()
            || compliance < 0.0
            || !uniform_min_distance.is_finite()
            || (particle_radii_ptr.is_null() && uniform_min_distance < 0.0)
        {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let p_cnt = particle_count as usize;
        let pair_cnt = pair_count as usize;
        let pos_len = cmul_u32(particle_count, 3)?;
        let rad_len = if particle_radii_ptr.is_null() { 0 } else { p_cnt };
        let pair_len = cmul_u32(pair_count, 2)?;
        check_regions(&[
            reg_w(positions_ptr, pos_len),
            reg_r(inverse_masses_ptr, p_cnt),
            reg_r(particle_radii_ptr, rad_len),
            reg_r(kinematic_mask_ptr, p_cnt),
            reg_r(pairs_ptr, pair_len),
            reg_w(lambdas_ptr, pair_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, inv_masses, radii, kin_mask, pairs, lambdas) = unsafe {
            (
                rw(positions_ptr, pos_len),
                ro(inverse_masses_ptr, p_cnt),
                opt_ro(particle_radii_ptr, rad_len),
                ro(kinematic_mask_ptr, p_cnt),
                ro(pairs_ptr, pair_len),
                rw(lambdas_ptr, pair_cnt),
            )
        };
        xpbd_solve_self_collision_f32(
            positions,
            inv_masses,
            radii,
            uniform_min_distance,
            kin_mask,
            pairs,
            compliance,
            lambdas,
            iterations,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

/// 5) 후처리 속도 도출 · 접촉 법선 클램프 및 마찰 감쇠 · 10종 진단 메트릭 일괄 계산 FFI.
///
/// `dist_counts_ptr`: `[structural_cnt, bend_cnt, seam_cnt]` (null이면 모두 0).
/// `out_metrics_f32_ptr`: 10×`f32` (`maxStructural/Bend/SeamError`, `maxCapsule/SelfPen`, `5×LambdaL1`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32(
    positions_ptr: *const f32,
    old_positions_ptr: *const f32,
    particle_count: u32,
    inverse_masses_ptr: *const f32,
    particle_radii_ptr: *const f32,
    kinematic_mask_ptr: *const u8,
    pin_indices_ptr: *const u32,
    pin_frames_f64_ptr: *const f64,
    pin_count: u32,
    selected_capsule_idx_ptr: *const i32,
    selected_contact_f32_ptr: *const f32,
    dt: f64,
    velocities_ptr: *mut f32,
    dist_pairs_ptr: *const u32,
    dist_rest_lengths_ptr: *const f32,
    dist_lambdas_ptr: *const f32,
    dist_counts_ptr: *const u32,
    self_pairs_ptr: *const u32,
    self_lambdas_ptr: *const f32,
    self_pair_count: u32,
    capsules_f64_ptr: *const f64,
    capsule_lambdas_ptr: *const f32,
    capsule_count: u32,
    out_metrics_f32_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        if !dt.is_finite() || dt <= 0.0 {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        if selected_capsule_idx_ptr.is_null() != selected_contact_f32_ptr.is_null() {
            return Err(FFI_ERR_NULL_OR_ALIAS);
        }
        let p_cnt = particle_count as usize;
        let pin_cnt = pin_count as usize;
        let self_cnt = self_pair_count as usize;
        let cap_cnt = capsule_count as usize;
        if (self_cnt > 0 || cap_cnt > 0) && particle_radii_ptr.is_null() {
            return Err(FFI_ERR_NULL_OR_ALIAS);
        }
        let pos_len = cmul_u32(particle_count, 3)?;
        let rad_len = if particle_radii_ptr.is_null() { 0 } else { p_cnt };
        let pin_frame_len = cmul_u32(pin_count, XPBD_PIN_FRAME_F64_STRIDE as u32)?;
        let sel_idx_len = if selected_capsule_idx_ptr.is_null() { 0 } else { p_cnt };
        let sel_f32_len = if selected_contact_f32_ptr.is_null() {
            0
        } else {
            cmul_u32(particle_count, XPBD_SELECTED_CONTACT_F32_STRIDE as u32)?
        };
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
        let self_pair_len = cmul_u32(self_pair_count, 2)?;
        let cap_len = cmul_u32(capsule_count, XPBD_SAMPLED_CAPSULE_F64_STRIDE as u32)?;
        let cap_lam_len = cmul_u32(particle_count, capsule_count)?;

        check_regions(&[
            reg_r(positions_ptr, pos_len),
            reg_r(old_positions_ptr, pos_len),
            reg_r(inverse_masses_ptr, p_cnt),
            reg_r(particle_radii_ptr, rad_len),
            reg_r(kinematic_mask_ptr, p_cnt),
            reg_r(pin_indices_ptr, pin_cnt),
            reg_r(pin_frames_f64_ptr, pin_frame_len),
            reg_r(selected_capsule_idx_ptr, sel_idx_len),
            reg_r(selected_contact_f32_ptr, sel_f32_len),
            reg_w(velocities_ptr, pos_len),
            reg_r(dist_pairs_ptr, dist_pair_len),
            reg_r(dist_rest_lengths_ptr, total_dist),
            reg_r(dist_lambdas_ptr, total_dist),
            dist_counts_reg,
            reg_r(self_pairs_ptr, self_pair_len),
            reg_r(self_lambdas_ptr, self_cnt),
            reg_r(capsules_f64_ptr, cap_len),
            reg_r(capsule_lambdas_ptr, cap_lam_len),
            reg_w(out_metrics_f32_ptr, XPBD_FINALIZE_METRICS_F32_LEN),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (
            positions, old_positions, inv_masses, radii, kin_mask,
            pin_indices, pin_frames, sel_idx, sel_f32, velocities,
            dist_pairs, dist_rest, dist_lam, self_pairs, self_lam,
            capsules, cap_lam, out_metrics,
        ) = unsafe {
            (
                ro(positions_ptr, pos_len),
                ro(old_positions_ptr, pos_len),
                ro(inverse_masses_ptr, p_cnt),
                opt_ro(particle_radii_ptr, rad_len),
                ro(kinematic_mask_ptr, p_cnt),
                ro(pin_indices_ptr, pin_cnt),
                ro(pin_frames_f64_ptr, pin_frame_len),
                opt_ro(selected_capsule_idx_ptr, sel_idx_len),
                opt_ro(selected_contact_f32_ptr, sel_f32_len),
                rw(velocities_ptr, pos_len),
                ro(dist_pairs_ptr, dist_pair_len),
                ro(dist_rest_lengths_ptr, total_dist),
                ro(dist_lambdas_ptr, total_dist),
                ro(self_pairs_ptr, self_pair_len),
                ro(self_lambdas_ptr, self_cnt),
                ro(capsules_f64_ptr, cap_len),
                ro(capsule_lambdas_ptr, cap_lam_len),
                rw(out_metrics_f32_ptr, XPBD_FINALIZE_METRICS_F32_LEN),
            )
        };
        xpbd_finalize_velocity_friction_and_metrics_f32(
            positions, old_positions, inv_masses, radii, kin_mask,
            pin_indices, pin_frames, sel_idx, sel_f32, dt, velocities,
            dist_pairs, dist_rest, dist_lam, dist_counts,
            self_pairs, self_lam, capsules, cap_lam, out_metrics,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS};

    #[test]
    fn ffi_validates_null_aliasing_nan_oob_and_happy_paths() {
        let mut pos = [0.0_f32, 0.0, 0.0, 2.0, 0.0, 0.0];
        let inv_m = [0.0_f32, 1.0];
        let radii = [0.05_f32, 0.05];
        let kin = [0u8, 0];
        let pairs = [0u32, 1];
        let bad_pairs = [0u32, 4];
        let rest = [1.0_f32];
        let mut d_lam = [0.0_f32];

        // SAFETY: 테스트용 스택 버퍼로 FFI 경계 오류·정상 경로를 검증한다.
        unsafe {
            // Distance constraints: null / alias / NaN / OOB / happy
            assert_eq!(
                wasm_scene3d_xpbd_solve_distance_constraints_f32(
                    core::ptr::null_mut(), 2, inv_m.as_ptr(), kin.as_ptr(), pairs.as_ptr(),
                    rest.as_ptr(), core::ptr::null(), 0.0, 1, d_lam.as_mut_ptr(), 1,
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_xpbd_solve_distance_constraints_f32(
                    pos.as_mut_ptr(), 2, inv_m.as_ptr(), kin.as_ptr(), pairs.as_ptr(),
                    rest.as_ptr(), core::ptr::null(), 0.0, 1, pos.as_mut_ptr(), 1,
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_xpbd_solve_distance_constraints_f32(
                    pos.as_mut_ptr(), 2, inv_m.as_ptr(), kin.as_ptr(), pairs.as_ptr(),
                    rest.as_ptr(), core::ptr::null(), f64::NAN, 1, d_lam.as_mut_ptr(), 1,
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(
                wasm_scene3d_xpbd_solve_distance_constraints_f32(
                    pos.as_mut_ptr(), 2, inv_m.as_ptr(), kin.as_ptr(), bad_pairs.as_ptr(),
                    rest.as_ptr(), core::ptr::null(), 0.0, 1, d_lam.as_mut_ptr(), 1,
                ),
                FFI_ERR_OUT_OF_BOUNDS,
            );
            assert_eq!(
                wasm_scene3d_xpbd_solve_distance_constraints_f32(
                    pos.as_mut_ptr(), 2, inv_m.as_ptr(), kin.as_ptr(), pairs.as_ptr(),
                    rest.as_ptr(), core::ptr::null(), 0.0, 1, d_lam.as_mut_ptr(), 4,
                ),
                1,
            );
            assert!((pos[3] - 1.0).abs() < 1e-6);

            // Sampled capsules: alias / happy
            let mut c_pos = [0.05_f32, 0.0, 0.0, 0.5, 0.0, 0.0];
            let c_inv = [1.0_f32, 1.0];
            let caps = [
                0.0_f64, -0.5, 0.0, 0.0, 0.5, 0.0, 0.02, -0.5, 0.0, 0.02, 0.5, 0.0, 0.2, 0.5, 0.0,
            ];
            let mut c_lam = [0.0_f32; 2];
            let mut c_mask = [0u8; 2];
            let mut sel_idx = [-1i32; 2];
            let mut sel_f32 = [0.0_f32; 16];
            assert_eq!(
                wasm_scene3d_xpbd_solve_sampled_capsules_f32(
                    c_pos.as_mut_ptr(), 2, c_inv.as_ptr(), radii.as_ptr(), kin.as_ptr(),
                    caps.as_ptr(), 1, c_pos.as_mut_ptr(), c_mask.as_mut_ptr(),
                    sel_idx.as_mut_ptr(), sel_f32.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_xpbd_solve_sampled_capsules_f32(
                    c_pos.as_mut_ptr(), 2, c_inv.as_ptr(), radii.as_ptr(), kin.as_ptr(),
                    caps.as_ptr(), 1, c_lam.as_mut_ptr(), c_mask.as_mut_ptr(),
                    sel_idx.as_mut_ptr(), sel_f32.as_mut_ptr(),
                ),
                2,
            );
            assert!(c_pos[0] >= 0.249);
            assert_eq!(c_mask, [1, 0]);
            assert_eq!(sel_idx, [0, -1]);

            // Body capsule contact projection: null / happy
            let mut b_pos = [0.0_f32, 0.0, 0.0, 0.02, 0.0, 0.0];
            let pinned = [1u8, 0];
            let b_rad = [0.01_f32, 0.01];
            let b_caps = [0.0_f64, -0.5, 0.0, 0.0, 0.5, 0.0, 0.1];
            let fb = [1.0_f64, 0.0, 0.0];
            let mut summary = [0.0_f64; 2];
            let mut per_cap = [0.0_f32; 1];
            assert_eq!(
                wasm_scene3d_xpbd_project_body_capsule_contacts_f32(
                    b_pos.as_mut_ptr(), 2, pinned.as_ptr(), b_rad.as_ptr(), b_caps.as_ptr(), 1,
                    fb.as_ptr(), 8, core::ptr::null_mut(), per_cap.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_xpbd_project_body_capsule_contacts_f32(
                    b_pos.as_mut_ptr(), 2, pinned.as_ptr(), b_rad.as_ptr(), b_caps.as_ptr(), 1,
                    fb.as_ptr(), 8, summary.as_mut_ptr(), per_cap.as_mut_ptr(),
                ),
                2,
            );
            assert_eq!(&b_pos[0..3], &[0.0, 0.0, 0.0]);
            assert!((b_pos[3] - 0.11).abs() < 1e-6);
            assert!(summary[1] <= 1e-6);
            assert!(per_cap[0] <= 1e-6);

            // Self-collision pairs: alias / NaN / happy
            let mut sc_pos = [0.0_f32, 0.0, 0.0, 0.05, 0.0, 0.0];
            let sc_inv = [1.0_f32, 1.0];
            let sc_rad = [0.1_f32, 0.1];
            let mut sc_lam = [0.0_f32];
            assert_eq!(
                wasm_scene3d_xpbd_solve_self_collision_f32(
                    sc_pos.as_mut_ptr(), 2, sc_inv.as_ptr(), sc_rad.as_ptr(), 0.0,
                    kin.as_ptr(), pairs.as_ptr(), 1, 0.0, sc_pos.as_mut_ptr(), 1,
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_xpbd_solve_self_collision_f32(
                    sc_pos.as_mut_ptr(), 2, sc_inv.as_ptr(), sc_rad.as_ptr(), 0.0,
                    kin.as_ptr(), pairs.as_ptr(), 1, f64::NAN, sc_lam.as_mut_ptr(), 1,
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(
                wasm_scene3d_xpbd_solve_self_collision_f32(
                    sc_pos.as_mut_ptr(), 2, sc_inv.as_ptr(), sc_rad.as_ptr(), 0.0,
                    kin.as_ptr(), pairs.as_ptr(), 1, 0.0, sc_lam.as_mut_ptr(), 2,
                ),
                1,
            );
            assert!(((sc_pos[3] - sc_pos[0]).abs() - 0.2).abs() < 1e-5);

            // Finalize velocity/friction/metrics: null metrics / bad dt / happy
            let f_old = [0.0_f32, 0.0, 0.0, 1.0, 0.0, 0.0];
            let f_pos = [0.0_f32, 0.0, 0.0, 1.1, 0.0, 0.0];
            let mut f_vel = [0.0_f32; 6];
            let d_counts = [1u32, 0, 0];
            let mut f_metrics = [0.0_f32; XPBD_FINALIZE_METRICS_F32_LEN];
            assert_eq!(
                wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32(
                    f_pos.as_ptr(), f_old.as_ptr(), 2, inv_m.as_ptr(), core::ptr::null(), kin.as_ptr(),
                    core::ptr::null(), core::ptr::null(), 0, core::ptr::null(), core::ptr::null(),
                    1.0 / 120.0, f_vel.as_mut_ptr(), pairs.as_ptr(), rest.as_ptr(), d_lam.as_ptr(),
                    d_counts.as_ptr(), core::ptr::null(), core::ptr::null(), 0,
                    core::ptr::null(), core::ptr::null(), 0, core::ptr::null_mut(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32(
                    f_pos.as_ptr(), f_old.as_ptr(), 2, inv_m.as_ptr(), core::ptr::null(), kin.as_ptr(),
                    core::ptr::null(), core::ptr::null(), 0, core::ptr::null(), core::ptr::null(),
                    0.0, f_vel.as_mut_ptr(), pairs.as_ptr(), rest.as_ptr(), d_lam.as_ptr(),
                    d_counts.as_ptr(), core::ptr::null(), core::ptr::null(), 0,
                    core::ptr::null(), core::ptr::null(), 0, f_metrics.as_mut_ptr(),
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(
                wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32(
                    f_pos.as_ptr(), f_old.as_ptr(), 2, inv_m.as_ptr(), core::ptr::null(), kin.as_ptr(),
                    core::ptr::null(), core::ptr::null(), 0, core::ptr::null(), core::ptr::null(),
                    1.0 / 120.0, f_vel.as_mut_ptr(), pairs.as_ptr(), rest.as_ptr(), d_lam.as_ptr(),
                    d_counts.as_ptr(), core::ptr::null(), core::ptr::null(), 0,
                    core::ptr::null(), core::ptr::null(), 0, f_metrics.as_mut_ptr(),
                ),
                2,
            );
            assert_eq!(&f_vel[0..3], &[0.0, 0.0, 0.0]);
            assert!((f_vel[3] - 12.0).abs() < 1e-4 && (f_metrics[0] - 0.1).abs() < 1e-5);
        }
    }
}
