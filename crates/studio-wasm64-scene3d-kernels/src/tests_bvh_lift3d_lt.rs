use alloc::vec;
use alloc::vec::Vec;

use crate::lift3d_mask_and_grid::{
    refine_lift3d_mask_and_quads, resample_lift3d_box_grid, LIFT3D_MASK_FLAG_BUILD_QUADS,
    LIFT3D_MASK_FLAG_DESPECKLE, LIFT3D_MASK_FLAG_FLOOD_BACKGROUND, LIFT3D_MASK_FLAG_KEEP_LARGEST,
};
use crate::lt_six_pass_compositor::assemble_six_pass_lt_layers;
use crate::pathtrace_sah_bvh::build_pathtrace_sah_bvh;

#[test]
fn pathtrace_sah_bvh_lift3d_mask_quads_and_six_pass_lt_kernels() {
    // 1) SAH BVH: 일반 16삼각형 + 동중심 퇴화 16삼각형 (중앙값 폴백 경로)
    let mut pos = Vec::new();
    let mut idx = Vec::new();
    for t in 0..16u32 {
        let x = (t as f32) * 1.5;
        pos.extend_from_slice(&[x, 0.0, 0.0, x + 1.0, 0.0, 0.0, x + 0.5, 1.0, 0.0]);
        idx.extend_from_slice(&[t * 3, t * 3 + 1, t * 3 + 2]);
    }
    let mut nb = vec![0.0f32; 32 * 6];
    let mut nm = vec![0u32; 32 * 2];
    let mut ti = vec![0u32; 16];
    let (nodes, depth) = build_pathtrace_sah_bvh(&pos, &idx, &mut nb, &mut nm, &mut ti).unwrap();
    assert!(nodes > 1 && nodes <= 31 && depth <= 30);
    let mut seen = [0u32; 16];
    for &t in &ti {
        seen[t as usize] += 1;
    }
    assert!(seen.iter().all(|&c| c == 1));

    let mut dpos = Vec::new();
    for t in 0..16u32 {
        let s = 1.0 + (t as f32) * 0.01;
        dpos.extend_from_slice(&[-s, -s, 0.0, s, -s, 0.0, 0.0, s, 0.0]);
    }
    let (dnodes, _) = build_pathtrace_sah_bvh(&dpos, &idx, &mut nb, &mut nm, &mut ti).unwrap();
    assert!(dnodes > 1);

    // 2) Lift3D 알파 가중 박스 리샘플 (투명 픽셀 중립 0.5 + 불투명 가중 평균)
    let src = [
        0u8, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255,
        0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255,
    ];
    let mut oc = [0.0f64; 6];
    let mut oa = [0.0f64; 2];
    let mut ol = [0.0f64; 2];
    assert_eq!(resample_lift3d_box_grid(&src, 4, 2, 2, 1, &mut oc, &mut oa, &mut ol).unwrap(), 2);
    assert_eq!(oa, [0.0, 1.0]);
    assert_eq!(&oc[0..3], &[0.5, 0.5, 0.5]);
    assert_eq!(&oc[3..6], &[1.0, 0.0, 0.0]);
    assert!((ol[1] - 0.2126).abs() < 1e-12);

    // 3) Lift3D 마스크 정제 + 핀치 제거 사각형 격자
    let cand = [
        1u8, 1, 1, 1, 1,
        1, 0, 0, 0, 1,
        1, 0, 1, 0, 1,
        1, 0, 0, 0, 1,
        1, 1, 1, 1, 1,
    ];
    let mut out_cells = [0u8; 25];
    let mut bounds = [0u32; 6];
    let mut quads = [0u8; 16];
    let flags = LIFT3D_MASK_FLAG_FLOOD_BACKGROUND | LIFT3D_MASK_FLAG_KEEP_LARGEST | LIFT3D_MASK_FLAG_BUILD_QUADS;
    let _ = refine_lift3d_mask_and_quads(&cand, 5, 5, flags, &mut out_cells, Some(&mut bounds), Some(&mut quads)).unwrap();
    assert_eq!(&bounds[0..5], &[1, 1, 3, 3, 9]);
    assert_eq!(quads.iter().filter(|&&q| q == 1).count(), 4);
    let _ = refine_lift3d_mask_and_quads(&cand, 5, 5, flags | LIFT3D_MASK_FLAG_DESPECKLE, &mut out_cells, Some(&mut bounds), None).unwrap();
    assert_eq!(bounds[4], 5);

    // 대각 핀치 1곳 제거 검증 (4x4 셀 -> 3x3 사각형 중 (0,0)과 (1,1)만 1)
    let pinch = [
        1u8, 1, 0, 0,
        1, 1, 1, 0,
        0, 1, 1, 0,
        0, 0, 0, 0,
    ];
    let mut p_out = [0u8; 16];
    let mut p_quads = [0u8; 9];
    let dropped = refine_lift3d_mask_and_quads(&pinch, 4, 4, LIFT3D_MASK_FLAG_BUILD_QUADS, &mut p_out, None, Some(&mut p_quads)).unwrap();
    assert_eq!(dropped, 1);
    assert_eq!(p_quads[4], 0);

    // 4) 6패스 LT 합성기 + 범위 밖 깊이 거부
    let flat = [200u8, 30, 20, 255, 20, 200, 30, 255, 30, 20, 200, 0];
    let sh = [0u8, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 255];
    let lin = [0.0f32, 0.5, 1.0];
    let (mut oc6, mut os6, mut od6) = ([0u8; 12], [0u8; 12], [0u8; 12]);
    let tint = 254u32 | (215u32 << 8) | (170u32 << 16);
    assert_eq!(
        assemble_six_pass_lt_layers(&flat, &sh, &lin, 1.0, 9.0, 3.0, 7.0, tint, &mut oc6, &mut os6, &mut od6).unwrap(),
        3
    );
    assert_eq!(&os6[4..8], &[0, 0, 0, 128]);
    assert_eq!(&od6[4..8], &[254, 215, 170, 128]);
    assert_eq!(&oc6[8..12], &[0, 0, 0, 0]);
    assert_eq!(&od6[8..12], &[0, 0, 0, 0]);
    assert!(assemble_six_pass_lt_layers(&flat, &sh, &[0.0, f32::NAN, 1.0], 1.0, 9.0, 3.0, 7.0, tint, &mut oc6, &mut os6, &mut od6).is_err());
    assert!(assemble_six_pass_lt_layers(&flat, &sh, &[0.0, 1.01, 1.0], 1.0, 9.0, 3.0, 7.0, tint, &mut oc6, &mut os6, &mut od6).is_err());
}
