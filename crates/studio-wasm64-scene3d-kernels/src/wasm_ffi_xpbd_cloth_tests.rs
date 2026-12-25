//! `wasm_ffi_xpbd_cloth.rs` 단위 테스트.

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
                core::ptr::null_mut(),
                2,
                inv_m.as_ptr(),
                kin.as_ptr(),
                pairs.as_ptr(),
                rest.as_ptr(),
                core::ptr::null(),
                0.0,
                1,
                d_lam.as_mut_ptr(),
                1,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_scene3d_xpbd_solve_distance_constraints_f32(
                pos.as_mut_ptr(),
                2,
                inv_m.as_ptr(),
                kin.as_ptr(),
                pairs.as_ptr(),
                rest.as_ptr(),
                core::ptr::null(),
                0.0,
                1,
                pos.as_mut_ptr(),
                1,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_scene3d_xpbd_solve_distance_constraints_f32(
                pos.as_mut_ptr(),
                2,
                inv_m.as_ptr(),
                kin.as_ptr(),
                pairs.as_ptr(),
                rest.as_ptr(),
                core::ptr::null(),
                f64::NAN,
                1,
                d_lam.as_mut_ptr(),
                1,
            ),
            FFI_ERR_INVALID_PARAMETER,
        );
        assert_eq!(
            wasm_scene3d_xpbd_solve_distance_constraints_f32(
                pos.as_mut_ptr(),
                2,
                inv_m.as_ptr(),
                kin.as_ptr(),
                bad_pairs.as_ptr(),
                rest.as_ptr(),
                core::ptr::null(),
                0.0,
                1,
                d_lam.as_mut_ptr(),
                1,
            ),
            FFI_ERR_OUT_OF_BOUNDS,
        );
        assert_eq!(
            wasm_scene3d_xpbd_solve_distance_constraints_f32(
                pos.as_mut_ptr(),
                2,
                inv_m.as_ptr(),
                kin.as_ptr(),
                pairs.as_ptr(),
                rest.as_ptr(),
                core::ptr::null(),
                0.0,
                1,
                d_lam.as_mut_ptr(),
                4,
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
                c_pos.as_mut_ptr(),
                2,
                c_inv.as_ptr(),
                radii.as_ptr(),
                kin.as_ptr(),
                caps.as_ptr(),
                1,
                c_pos.as_mut_ptr(),
                c_mask.as_mut_ptr(),
                sel_idx.as_mut_ptr(),
                sel_f32.as_mut_ptr(),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_scene3d_xpbd_solve_sampled_capsules_f32(
                c_pos.as_mut_ptr(),
                2,
                c_inv.as_ptr(),
                radii.as_ptr(),
                kin.as_ptr(),
                caps.as_ptr(),
                1,
                c_lam.as_mut_ptr(),
                c_mask.as_mut_ptr(),
                sel_idx.as_mut_ptr(),
                sel_f32.as_mut_ptr(),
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
                b_pos.as_mut_ptr(),
                2,
                pinned.as_ptr(),
                b_rad.as_ptr(),
                b_caps.as_ptr(),
                1,
                fb.as_ptr(),
                8,
                core::ptr::null_mut(),
                per_cap.as_mut_ptr(),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_scene3d_xpbd_project_body_capsule_contacts_f32(
                b_pos.as_mut_ptr(),
                2,
                pinned.as_ptr(),
                b_rad.as_ptr(),
                b_caps.as_ptr(),
                1,
                fb.as_ptr(),
                8,
                summary.as_mut_ptr(),
                per_cap.as_mut_ptr(),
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
                sc_pos.as_mut_ptr(),
                2,
                sc_inv.as_ptr(),
                sc_rad.as_ptr(),
                0.0,
                kin.as_ptr(),
                pairs.as_ptr(),
                1,
                0.0,
                sc_pos.as_mut_ptr(),
                1,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_scene3d_xpbd_solve_self_collision_f32(
                sc_pos.as_mut_ptr(),
                2,
                sc_inv.as_ptr(),
                sc_rad.as_ptr(),
                0.0,
                kin.as_ptr(),
                pairs.as_ptr(),
                1,
                f64::NAN,
                sc_lam.as_mut_ptr(),
                1,
            ),
            FFI_ERR_INVALID_PARAMETER,
        );
        assert_eq!(
            wasm_scene3d_xpbd_solve_self_collision_f32(
                sc_pos.as_mut_ptr(),
                2,
                sc_inv.as_ptr(),
                sc_rad.as_ptr(),
                0.0,
                kin.as_ptr(),
                pairs.as_ptr(),
                1,
                0.0,
                sc_lam.as_mut_ptr(),
                2,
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
                f_pos.as_ptr(),
                f_old.as_ptr(),
                2,
                inv_m.as_ptr(),
                core::ptr::null(),
                kin.as_ptr(),
                core::ptr::null(),
                core::ptr::null(),
                0,
                core::ptr::null(),
                core::ptr::null(),
                1.0 / 120.0,
                f_vel.as_mut_ptr(),
                pairs.as_ptr(),
                rest.as_ptr(),
                d_lam.as_ptr(),
                d_counts.as_ptr(),
                core::ptr::null(),
                core::ptr::null(),
                0,
                core::ptr::null(),
                core::ptr::null(),
                0,
                core::ptr::null_mut(),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32(
                f_pos.as_ptr(),
                f_old.as_ptr(),
                2,
                inv_m.as_ptr(),
                core::ptr::null(),
                kin.as_ptr(),
                core::ptr::null(),
                core::ptr::null(),
                0,
                core::ptr::null(),
                core::ptr::null(),
                0.0,
                f_vel.as_mut_ptr(),
                pairs.as_ptr(),
                rest.as_ptr(),
                d_lam.as_ptr(),
                d_counts.as_ptr(),
                core::ptr::null(),
                core::ptr::null(),
                0,
                core::ptr::null(),
                core::ptr::null(),
                0,
                f_metrics.as_mut_ptr(),
            ),
            FFI_ERR_INVALID_PARAMETER,
        );
        assert_eq!(
            wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32(
                f_pos.as_ptr(),
                f_old.as_ptr(),
                2,
                inv_m.as_ptr(),
                core::ptr::null(),
                kin.as_ptr(),
                core::ptr::null(),
                core::ptr::null(),
                0,
                core::ptr::null(),
                core::ptr::null(),
                1.0 / 120.0,
                f_vel.as_mut_ptr(),
                pairs.as_ptr(),
                rest.as_ptr(),
                d_lam.as_ptr(),
                d_counts.as_ptr(),
                core::ptr::null(),
                core::ptr::null(),
                0,
                core::ptr::null(),
                core::ptr::null(),
                0,
                f_metrics.as_mut_ptr(),
            ),
            2,
        );
        assert_eq!(&f_vel[0..3], &[0.0, 0.0, 0.0]);
        assert!((f_vel[3] - 12.0).abs() < 1e-4 && (f_metrics[0] - 0.1).abs() < 1e-5);
    }
}
