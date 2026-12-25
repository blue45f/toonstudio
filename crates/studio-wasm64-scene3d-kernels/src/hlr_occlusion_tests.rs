//! `hlr_occlusion.rs` 단위 테스트.

use super::*;

fn identity_ortho_cam_params(hlr: bool) -> [f64; HLR_CAM_PARAMS_LEN] {
    let mut p = [0.0_f64; HLR_CAM_PARAMS_LEN];
    // viewProj = identity (ortho NDC [-1,1]^3), viewMatrix = identity (camera looks down -Z)
    p[0] = 1.0;
    p[5] = 1.0;
    p[10] = -1.0;
    p[15] = 1.0;
    p[16] = 1.0;
    p[21] = 1.0;
    p[26] = 1.0;
    p[31] = 1.0;
    p[32] = 0.0;
    p[33] = 0.0;
    p[34] = 5.0; // cam pos
    p[35] = 0.0;
    p[36] = 0.0;
    p[37] = -1.0; // cam fwd
    p[38] = 1.0; // isOrthographic
    p[39] = 0.0; // neg-one-to-one
    p[40] = 200.0;
    p[41] = 200.0;
    p[42] = if hlr { 1.0 } else { 0.0 };
    p[43] = 4.0;
    p[44] = 1e-3;
    p[45] = 1.0;
    p
}

#[test]
fn splits_partially_occluded_edge_and_enforces_budget_zero_mutation() {
    // 앞면 사각형(x in [-0.5, 0.0], z = 0.5)이 뒤쪽 수평 엣지(x in [-0.8, 0.8], z = -0.2)를 부분 가림
    let tri_verts = [
        -0.5, -0.5, 0.5, 0.0, -0.5, 0.5, 0.0, 0.5, 0.5, -0.5, -0.5, 0.5, 0.0, 0.5, 0.5, -0.5, 0.5,
        0.5,
    ];
    let tri_aabb = [48.0, 102.0, 48.0, 152.0, 48.0, 102.0, 48.0, 152.0];
    let tri_occ = [1u8, 1];
    let edges = [-0.8, 0.0, -0.2, 0.8, 0.0, -0.2];
    let owners: [u32; 0] = [];
    let offsets = [0u32, 0];
    let cam = identity_ortho_cam_params(true);

    // 용량 1 초과 시 BudgetExceeded 및 출력 무변경 검증
    let mut out_seg_small = [77.0_f64; 12];
    let mut out_idx_small = [77u32; 1];
    let mut out_stats = [77u32; 2];
    assert_eq!(
        hlr_extract_visible_segments_f64(
            &tri_verts,
            &tri_aabb,
            &tri_occ,
            &edges,
            &owners,
            &offsets,
            &cam,
            &mut out_seg_small,
            &mut out_idx_small,
            &mut out_stats,
        ),
        Err(Scene3dKernelError::BudgetExceeded)
    );
    assert_eq!(out_seg_small[0], 77.0);
    assert_eq!(out_stats, [77, 77]);

    // 용량 4: 좌측(-0.8..-0.5)과 우측(0.0..0.8) 2개 가시 선분 산출
    let mut out_seg = [0.0_f64; 4 * 12];
    let mut out_idx = [0u32; 4];
    let emitted = hlr_extract_visible_segments_f64(
        &tri_verts,
        &tri_aabb,
        &tri_occ,
        &edges,
        &owners,
        &offsets,
        &cam,
        &mut out_seg,
        &mut out_idx,
        &mut out_stats,
    )
    .unwrap();
    assert_eq!(emitted, 2);
    assert_eq!(out_stats, [2, 0]);
    assert!(out_seg[3] < -0.45 && out_seg[12] > -0.05);
}
