//! `vrm_body_shape_morphs.rs` 단위 테스트.

use super::*;

fn sample_layout() -> (
    [f64; VRM_BODY_SHAPE_LAYOUT_F64_LEN],
    [u8; VRM_BODY_SHAPE_LAYOUT_META_LEN],
) {
    let mut f = [0.0_f64; VRM_BODY_SHAPE_LAYOUT_F64_LEN];
    let mut m = [0u8; VRM_BODY_SHAPE_LAYOUT_META_LEN];
    f[0..3].copy_from_slice(&[0.0, 0.95, 0.0]);
    f[3..6].copy_from_slice(&[1.0, 0.0, 0.0]);
    f[6..9].copy_from_slice(&[0.0, 1.0, 0.0]);
    f[9..12].copy_from_slice(&[0.0, 0.0, 1.0]);
    f[12] = 0.37;
    f[13] = 0.056;
    f[14] = 0.09;
    f[15] = 0.18;
    f[16..20].copy_from_slice(&[0.36, 0.16, 0.36, 0.16]);
    f[20..23].copy_from_slice(&[0.0, 0.95, 0.0]);
    f[23..26].copy_from_slice(&[0.0, 1.06, 0.0]);
    f[26..29].copy_from_slice(&[0.0, 1.16, 0.0]);
    f[29..32].copy_from_slice(&[0.0, 1.26, 0.0]);
    f[32..35].copy_from_slice(&[0.0, 1.32, 0.0]);
    m[1] = 0x1f;
    m[5] = 2;
    m[14] = 1;
    m[15] = 2;
    f[40] = 0.11;
    f[41] = 0.21;
    let s5 = 60 + 5 * 7;
    f[s5..s5 + 7].copy_from_slice(&[0.09, 0.90, 0.0, 0.0, -1.0, 0.0, 0.42]);
    m[2] = 1 << 5;
    (f, m)
}

#[test]
fn computes_morphs_validates_meta_and_preserves_zero_mutation_on_error() {
    let (f, mut m) = sample_layout();
    let pos = [0.12_f64, 1.11, 0.08, 0.15, 0.72, 0.0];
    let nrm = [1.0_f64, 0.0, 0.0, 1.0, 0.0, 0.0];
    let s_idx = [0u32, 99, 1, 0];
    let s_w = [1.0_f64, 0.5, 1.0, 0.0];
    let j_reg = [1u8, 11u8];
    let keys = [4u8, 8u8, 5u8];
    let mut out_p = [55.0_f32; 18];
    let mut out_n = [66.0_f32; 18];
    let mut out_t = [7u8; 3];

    m[4] = 6;
    assert_eq!(
        vrm_body_shape_morphs_f64(
            &pos,
            Some(&nrm),
            &s_idx,
            &s_w,
            2,
            &j_reg,
            &f,
            &m,
            &keys,
            &mut out_p,
            Some(&mut out_n),
            &mut out_t,
        ),
        Err(Scene3dKernelError::InvalidParameter),
    );
    assert!(out_p.iter().all(|&v| v == 55.0) && out_t.iter().all(|&v| v == 7));
    m[4] = 0;

    let touched = vrm_body_shape_morphs_f64(
        &pos,
        Some(&nrm),
        &s_idx,
        &s_w,
        2,
        &j_reg,
        &f,
        &m,
        &keys,
        &mut out_p,
        Some(&mut out_n),
        &mut out_t,
    )
    .unwrap();
    assert_eq!(touched, 3);
    assert_eq!(out_t, [1, 1, 1]);
    assert!((out_p[0] - 0.06).abs() < 1e-6);
    assert!((out_p[2] - 0.02).abs() < 1e-6);
    assert!((out_p[9] - 0.06).abs() < 1e-6);
}
