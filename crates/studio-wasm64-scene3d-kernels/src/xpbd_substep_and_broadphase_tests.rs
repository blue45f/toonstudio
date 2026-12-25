//! `xpbd_substep_and_broadphase.rs` 단위 테스트.

use super::*;
use crate::xpbd_cloth_capsules::XPBD_FIXED_DT_F64;

#[test]
fn broadphase_matches_exact_ordering_exclusions_budgets_and_rejects_bad_inputs() {
    let pos = [
        0.0_f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0,
        0.0,
    ];
    let radii = [0.1_f32; 6];
    let excl = [0u32, 1, 1, 2, 0, 2, 3, 4, 4, 5, 3, 5];
    let (mut out_pairs, mut out_stats) = ([99u32; 32], [77u32; XPBD_SELF_COLLISION_STATS_U32_LEN]);

    let cnt = xpbd_build_self_collision_pairs_f32(
        &pos,
        &radii,
        &excl,
        0.2,
        100_000,
        8,
        1024,
        &mut out_pairs,
        &mut out_stats,
    )
    .unwrap();
    assert_eq!(cnt, 3);
    assert_eq!(&out_pairs[0..6], &[0, 3, 1, 4, 2, 5]);
    assert_eq!((out_stats[0], out_stats[3]), (3, XPBD_BUDGET_STATUS_OK));
    assert!(out_stats[1] > 0 && out_stats[2] > out_stats[1]);

    let pairs_snap = out_pairs;
    assert_eq!(
        xpbd_build_self_collision_pairs_f32(
            &pos,
            &radii,
            &excl,
            0.2,
            100_000,
            8,
            2,
            &mut out_pairs,
            &mut out_stats
        )
        .unwrap(),
        0,
    );
    assert_eq!(out_stats[3], XPBD_BUDGET_STATUS_PAIRS_EXCEEDED);
    assert_eq!(out_pairs, pairs_snap);

    assert_eq!(
        xpbd_build_self_collision_pairs_f32(
            &pos,
            &radii,
            &excl,
            0.2,
            5,
            8,
            1024,
            &mut out_pairs,
            &mut out_stats
        )
        .unwrap(),
        0,
    );
    assert_eq!(out_stats[3], XPBD_BUDGET_STATUS_WORK_EXCEEDED);

    let stats_snap = out_stats;
    assert_eq!(
        xpbd_build_self_collision_pairs_f32(
            &pos,
            &radii,
            &excl,
            -0.1,
            1000,
            8,
            64,
            &mut out_pairs,
            &mut out_stats
        ),
        Err(Scene3dKernelError::InvalidParameter),
    );
    assert_eq!(
        xpbd_build_self_collision_pairs_f32(
            &[1e30_f32, 0.0, 0.0, 0.0, 0.0, 0.0],
            &[0.1, 0.1],
            &[],
            1e-6,
            1000,
            8,
            64,
            &mut out_pairs,
            &mut out_stats
        ),
        Err(Scene3dKernelError::InvalidParameter),
    );
    assert_eq!(
        xpbd_build_self_collision_pairs_f32(
            &pos,
            &radii,
            &[0, 99],
            0.2,
            1000,
            8,
            64,
            &mut out_pairs,
            &mut out_stats
        ),
        Err(Scene3dKernelError::OutOfBounds),
    );
    assert_eq!(out_stats, stats_snap);
}

#[test]
fn fused_substep_solves_full_pipeline_and_fails_closed_without_mutation() {
    let rest = [
        0.0_f32, 0.2, 0.0, 0.2, 0.2, 0.0, 0.0, 0.0, 0.0, 0.2, 0.0, 0.0, 0.01, 0.2, 0.01, 0.21, 0.2,
        0.01,
    ];
    let (mut pos, mut vel) = (rest, [0.0_f32; 18]);
    let (inv_m, radii, fixed) = (
        [0.0_f32, 1.0, 1.0, 1.0, 1.0, 1.0],
        [0.06_f32; 6],
        [1u8, 0, 0, 0, 0, 0],
    );
    let (pins, pin_frames) = ([4u32], [0.01_f64, 0.2, 0.01, 0.02, 0.21, 0.01]);
    let (dist_pairs, dist_rest, seam_comp) = (
        [0u32, 1, 0, 2, 1, 3, 2, 3, 1, 5],
        [0.2_f32, 0.2, 0.2, 0.2, 0.05],
        [0.0001_f32],
    );
    let caps = [
        0.1_f64, -0.1, -0.05, 0.1, 0.3, -0.05, 0.12, -0.09, 0.01, 0.12, 0.31, 0.01, 0.07, 0.5,
        0.00001,
    ];
    let excl = [0u32, 1, 0, 2, 1, 3, 2, 3, 1, 5];
    let params = [
        XPBD_FIXED_DT_F64,
        0.995_842_007_782_000_2,
        0.0,
        -9.81,
        0.0,
        0.0,
        0.00001,
        0.0,
        0.12,
    ];
    let (mut metrics, mut counts) = (
        [0.0_f32; XPBD_FINALIZE_METRICS_F32_LEN],
        [0u32; XPBD_SUBSTEP_COUNTS_U32_LEN],
    );

    let rc = xpbd_step_substep_f32(
        &mut pos,
        &mut vel,
        &rest,
        &inv_m,
        &radii,
        &fixed,
        &pins,
        &pin_frames,
        &dist_pairs,
        &dist_rest,
        [4, 0, 1],
        &seam_comp,
        &caps,
        &excl,
        &params,
        6,
        XPBD_SUBSTEP_FLAG_SELF_COLLISION,
        500_000,
        1024,
        &mut metrics,
        &mut counts,
    )
    .unwrap();
    assert_eq!(rc, 6);
    assert_eq!(
        (&pos[0..3], &vel[0..3]),
        (&[0.0, 0.2, 0.0][..], &[0.0, 0.0, 0.0][..])
    );
    assert!((pos[12] - 0.02).abs() < 1e-6 && (vel[12] - 1.2).abs() < 1e-4);
    assert!(counts[0] > 0 && counts[1] > 0 && counts[4] == XPBD_BUDGET_STATUS_OK);

    let snap = (pos, vel, metrics, counts);
    let mut bad_params = params;
    bad_params[1] = f64::NAN;
    assert_eq!(
        xpbd_step_substep_f32(
            &mut pos,
            &mut vel,
            &rest,
            &inv_m,
            &radii,
            &fixed,
            &pins,
            &pin_frames,
            &dist_pairs,
            &dist_rest,
            [4, 0, 1],
            &seam_comp,
            &caps,
            &excl,
            &bad_params,
            6,
            XPBD_SUBSTEP_FLAG_SELF_COLLISION,
            500_000,
            1024,
            &mut metrics,
            &mut counts,
        ),
        Err(Scene3dKernelError::InvalidParameter),
    );
    assert_eq!((pos, vel, metrics, counts), snap);
}
