//! Track-14 2차 실물 Rust WASM64 커널 4종 + FFI 경계 + Fable 5.2 회귀 단위 테스트 (`19`개).

use alloc::vec;

use crate::extended_kernels::{sin_cos_f32, sqrt_f32};
use crate::{
    foley_biquad_friction_block, photo_sketch_extract_lines, wasm_ffi, wet_paper_capillary_step,
    xpbd_cloth_distance_step, FastKernelError, CAP_WAVE2_KERNELS, FAST_KERNELS_CAPABILITIES,
    FAST_KERNELS_EXT_CAPABILITIES, FAST_KERNELS_WAVE2_CAPABILITIES, FFI_ERR_INVALID_DIMENSIONS,
    FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS, FOLEY_MAX_SAMPLES,
    FOLEY_STATE_LEN,
};

#[test]
fn wave2_sqrt_f32_and_sin_cos_f32_match_std_accuracy() {
    for i in 1..=500 {
        let x = (i as f32) * 0.037;
        let approx = sqrt_f32(x);
        let exact = x.sqrt();
        assert!(
            (approx - exact).abs() <= 1.0e-6 * exact.max(1.0),
            "sqrt mismatch x={x}: approx={approx}, exact={exact}"
        );
    }
    assert_eq!(sqrt_f32(0.0), 0.0);
    assert_eq!(sqrt_f32(-4.0), 0.0);
    assert_eq!(sqrt_f32(f32::NAN), 0.0);

    for i in 0..=360 {
        let angle = (i as f32) * (core::f32::consts::TAU / 360.0);
        let (s, c) = sin_cos_f32(angle);
        let (es, ec) = angle.sin_cos();
        assert!(
            (s - es).abs() < 1.0e-6 && (c - ec).abs() < 1.0e-6,
            "sincos mismatch angle={angle}: ({s},{c}) vs ({es},{ec})"
        );
    }
}

#[test]
fn wave2_xpbd_distance_step_converges_free_and_pinned_cloth_edges() {
    // 3개 정점 사슬: v0 고정 핀(0,0,0), v1(0, -1.6, 0), v2(0, -3.5, 0), 정지 길이 각각 1.0
    let mut positions = [0.0f32, 0.0, 0.0, 0.0, -1.6, 0.0, 0.0, -3.5, 0.0];
    let inv_mass = [0.0f32, 1.0, 1.0];
    let edges = [0u32, 1, 1, 2];
    let rest_lengths = [1.0f32, 1.0];
    let mut lambdas = [99.0f32; 2];

    let solved = xpbd_cloth_distance_step(
        &mut positions,
        &inv_mass,
        &edges,
        &rest_lengths,
        &mut lambdas,
        3,
        2,
        24,
        0.0,
        1.0 / 60.0,
    )
    .expect("xpbd ok");
    assert_eq!(solved, 48);
    // 핀 정점 v0은 절대 이동하지 않아야 한다.
    assert_eq!(&positions[0..3], &[0.0, 0.0, 0.0]);
    let d01 = (positions[4] - positions[1]).abs();
    let d12 = (positions[7] - positions[4]).abs();
    assert!((d01 - 1.0).abs() < 1.0e-3, "d01={d01}");
    assert!((d12 - 1.0).abs() < 1.0e-3, "d12={d12}");
}

#[test]
fn wave2_xpbd_distance_step_soft_compliance_scales_with_dt_and_is_deterministic() {
    let init = [0.0f32, 0.0, 0.0, 2.0, 0.0, 0.0];
    let inv_mass = [1.0f32, 1.0];
    let edges = [0u32, 1];
    let rest = [1.0f32];
    let mut lam = [0.0f32; 1];

    let mut stiff = init;
    xpbd_cloth_distance_step(
        &mut stiff,
        &inv_mass,
        &edges,
        &rest,
        &mut lam,
        2,
        1,
        1,
        0.0,
        1.0 / 60.0,
    )
    .expect("stiff ok");
    let mut soft_a = init;
    xpbd_cloth_distance_step(
        &mut soft_a,
        &inv_mass,
        &edges,
        &rest,
        &mut lam,
        2,
        1,
        1,
        1.0e-3,
        1.0 / 60.0,
    )
    .expect("soft a ok");
    let mut soft_b = init;
    xpbd_cloth_distance_step(
        &mut soft_b,
        &inv_mass,
        &edges,
        &rest,
        &mut lam,
        2,
        1,
        1,
        1.0e-3,
        1.0 / 60.0,
    )
    .expect("soft b ok");

    // 동일 입력은 비트 단위 결정론적이어야 한다.
    assert_eq!(soft_a, soft_b);
    let stiff_len = (stiff[3] - stiff[0]).abs();
    let soft_len = (soft_a[3] - soft_a[0]).abs();
    assert!((stiff_len - 1.0).abs() < 1.0e-6);
    // compliance > 0이면 1회 투영 후 강체보다 덜 수축되어야 한다.
    assert!(soft_len > 1.05 && soft_len < 1.99, "soft_len={soft_len}");
}

#[test]
fn wave2_xpbd_lambda_accumulation_is_iteration_independent() {
    // inv_mass=[1,1], 초기 거리=2.0, rest=1.0, alpha_tilde = compliance / dt^2 = 2.0
    // 진정한 XPBD 평형 거리 = rest + (dist - rest) * alpha_tilde / (w_sum + alpha_tilde) = 1.0 + 1.0 * 2 / 4 = 1.5
    let inv_mass = [1.0f32, 1.0];
    let edges = [0u32, 1];
    let rest = [1.0f32];
    for &iters in &[1usize, 8, 64] {
        let mut pos = [0.0f32, 0.0, 0.0, 2.0, 0.0, 0.0];
        let mut lam = [42.0f32; 1]; // 진입 시 0으로 초기화되는지 함께 확인
        let solved = xpbd_cloth_distance_step(
            &mut pos, &inv_mass, &edges, &rest, &mut lam, 2, 1, iters, 2.0, 1.0,
        )
        .expect("xpbd lambda ok");
        assert_eq!(solved, iters);
        let len = (pos[3] - pos[0]).abs();
        assert!(
            (len - 1.5).abs() < 1.0e-6,
            "iters={iters}: expected exact 1.5, got {len} (lambda={})",
            lam[0]
        );
        assert!((lam[0] - (-0.25)).abs() < 1.0e-6);
    }
}

#[test]
fn wave2_xpbd_coincident_vertices_recover_along_deterministic_x_axis() {
    // 두 정점이 [0,0,0, 0,0,0]으로 완전 붕괴했을 때 rest=1.0이면 +X 법선으로 정확히 1.0 복구되어야 한다.
    let mut pos = [0.0f32; 6];
    let inv_mass = [1.0f32, 1.0];
    let edges = [0u32, 1];
    let rest = [1.0f32];
    let mut lam = [0.0f32; 1];

    let solved = xpbd_cloth_distance_step(
        &mut pos,
        &inv_mass,
        &edges,
        &rest,
        &mut lam,
        2,
        1,
        4,
        0.0,
        1.0 / 60.0,
    )
    .expect("coincident recovery ok");
    assert_eq!(solved, 4);
    assert!(pos.iter().all(|v| v.is_finite()));
    let dx = pos[3] - pos[0];
    let dy = pos[4] - pos[1];
    let dz = pos[5] - pos[2];
    let dist = (dx * dx + dy * dy + dz * dz).sqrt();
    assert!((dist - 1.0).abs() < 1.0e-6, "dist={dist}, pos={pos:?}");
    assert!((pos[0] - (-0.5)).abs() < 1.0e-6 && (pos[3] - 0.5).abs() < 1.0e-6);
}

#[test]
fn wave2_xpbd_distance_step_handles_zero_rest_singularity_and_self_edge() {
    // v0 == v1 with rest=0.0 (영거리·영정지길이), v1-v1 (자기 엣지), v2-v3 (양쪽 핀)
    let mut positions = [
        1.0f32, 2.0, 3.0, 1.0, 2.0, 3.0, 0.0, 0.0, 0.0, 5.0, 0.0, 0.0,
    ];
    let before = positions;
    let inv_mass = [1.0f32, 1.0, 0.0, 0.0];
    let edges = [0u32, 1, 1, 1, 2, 3];
    let rest = [0.0f32, 0.5, 1.0];
    let mut lambdas = [0.0f32; 3];

    let solved = xpbd_cloth_distance_step(
        &mut positions,
        &inv_mass,
        &edges,
        &rest,
        &mut lambdas,
        4,
        3,
        4,
        0.0,
        1.0 / 60.0,
    )
    .expect("singularity ok");
    assert_eq!(solved, 0);
    assert_eq!(positions, before);
    assert!(positions.iter().all(|v| v.is_finite()));

    // edge_count == 0도 유효 무동작으로 0 반환
    let zero_edges = xpbd_cloth_distance_step(
        &mut positions,
        &inv_mass,
        &[],
        &[],
        &mut [],
        4,
        0,
        2,
        0.0,
        1.0 / 60.0,
    )
    .expect("zero edges ok");
    assert_eq!(zero_edges, 0);
}

#[test]
fn wave2_xpbd_distance_step_rejects_nan_inf_oob_and_negative_mass_without_mutation() {
    let base = [0.0f32, 0.0, 0.0, 2.0, 0.0, 0.0];
    let inv_mass = [1.0f32, 1.0];
    let edges = [0u32, 1];
    let rest = [1.0f32];
    let mut lam = [7.0f32; 1];

    let mut pos = base;
    assert_eq!(
        xpbd_cloth_distance_step(
            &mut pos,
            &inv_mass,
            &edges,
            &rest,
            &mut lam,
            2,
            1,
            1,
            f32::NAN,
            0.016
        ),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(pos, base);
    assert_eq!(lam, [7.0f32]);

    assert_eq!(
        xpbd_cloth_distance_step(&mut pos, &inv_mass, &edges, &rest, &mut lam, 2, 1, 1, 0.0, 0.0),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        xpbd_cloth_distance_step(
            &mut pos, &inv_mass, &edges, &rest, &mut lam, 2, 1, 1, 0.0, 1.0e-30
        ),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        xpbd_cloth_distance_step(
            &mut pos,
            &[-1.0, 1.0],
            &edges,
            &rest,
            &mut lam,
            2,
            1,
            1,
            0.0,
            0.016
        ),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        xpbd_cloth_distance_step(
            &mut pos,
            &inv_mass,
            &[0, 9],
            &rest,
            &mut lam,
            2,
            1,
            1,
            0.0,
            0.016
        ),
        Err(FastKernelError::OutOfBoundsSeed)
    );
    assert_eq!(pos, base);
    assert_eq!(lam, [7.0f32]);

    let mut nan_pos = [f32::NAN, 0.0, 0.0, 2.0, 0.0, 0.0];
    assert_eq!(
        xpbd_cloth_distance_step(
            &mut nan_pos,
            &inv_mass,
            &edges,
            &rest,
            &mut lam,
            2,
            1,
            1,
            0.0,
            0.016
        ),
        Err(FastKernelError::InvalidParameter)
    );
}

#[test]
fn wave2_wet_paper_capillary_conserves_pigment_mass_and_forms_coffee_ring_backrun() {
    let w = 16usize;
    let h = 16usize;
    let n = w * h;
    let mut pigment = vec![0.0f32; n * 4];
    let mut wetness = vec![0.0f32; n];
    let grain = vec![0.35f32; n];

    // 중앙 6x6 젖은 수채 웅덩이 (안료 0.45, 수분 0.9), 바로 바깥 1px 테두리는 반건조(수분 0.25)
    for y in 4..12 {
        for x in 4..12 {
            let p = y * w + x;
            let on_rim = x == 4 || x == 11 || y == 4 || y == 11;
            wetness[p] = if on_rim { 0.25 } else { 0.90 };
            let c = if on_rim { 0.20 } else { 0.45 };
            pigment[p * 4] = c;
            pigment[p * 4 + 1] = c * 0.5;
            pigment[p * 4 + 2] = c * 0.8;
            pigment[p * 4 + 3] = c;
        }
    }

    let init_mass: f64 = pigment.iter().step_by(4).map(|&v| f64::from(v)).sum();
    let mut pig_next = vec![0.0f32; n * 4];
    let mut wet_next = vec![0.0f32; n];

    for _ in 0..8 {
        let processed = wet_paper_capillary_step(
            &pigment,
            &wetness,
            &grain,
            &mut pig_next,
            &mut wet_next,
            w,
            h,
            0.35,
            0.05,
            0.85,
        )
        .expect("wet ok");
        assert_eq!(processed, n);
        core::mem::swap(&mut pigment, &mut pig_next);
        core::mem::swap(&mut wetness, &mut wet_next);
    }

    // 모든 출력이 [0.0, 1.0] 유한 범위이고 안료 총 질량이 보존되어야 한다.
    assert!(pigment
        .iter()
        .all(|&v| v.is_finite() && (0.0..=1.0).contains(&v)));
    assert!(wetness
        .iter()
        .all(|&v| v.is_finite() && (0.0..=1.0).contains(&v)));
    let final_mass: f64 = pigment.iter().step_by(4).map(|&v| f64::from(v)).sum();
    assert!(
        (final_mass - init_mass).abs() < 1.0e-3,
        "pigment mass drifted: init={init_mass}, final={final_mass}"
    );
    // 커피링 역류(backrun)로 바깥 테두리(x=4, y=8) 농도가 초기(0.20)보다 뚜렷하게 증가해야 한다.
    let rim_conc = pigment[(8 * w + 4) * 4];
    assert!(
        rim_conc > 0.24,
        "expected coffee-ring rim buildup, got {rim_conc}"
    );
}

#[test]
fn wave2_wet_paper_saturation_conserves_total_pigment_mass() {
    // 3x3 포화 회귀 테스트: 중앙(c=1, w=0), 4방향 변 이웃(c=1, w=1), 코너(c=0, w=1), backrun_strength=1.0
    let w = 3usize;
    let h = 3usize;
    let n = w * h;
    let mut pig_in = vec![0.0f32; n * 4];
    let mut wet_in = vec![1.0f32; n];
    let grain = vec![0.0f32; n];

    // 중앙 (1,1): c=1, w=0
    wet_in[4] = 0.0;
    for &idx in &[1usize, 3, 4, 5, 7] {
        for ch in 0..4 {
            pig_in[idx * 4 + ch] = 1.0;
        }
    }

    let before_mass: [f64; 4] =
        core::array::from_fn(|ch| (0..n).map(|p| f64::from(pig_in[p * 4 + ch])).sum());
    let mut pig_out = vec![0.0f32; n * 4];
    let mut wet_out = vec![0.0f32; n];

    let processed = wet_paper_capillary_step(
        &pig_in,
        &wet_in,
        &grain,
        &mut pig_out,
        &mut wet_out,
        w,
        h,
        0.0,
        0.0,
        1.0,
    )
    .expect("saturation step ok");
    assert_eq!(processed, n);
    assert!(pig_out
        .iter()
        .all(|&v| v.is_finite() && (0.0..=1.0).contains(&v)));
    for ch in 0..4 {
        let after: f64 = (0..n).map(|p| f64::from(pig_out[p * 4 + ch])).sum();
        assert!(
            (after - before_mass[ch]).abs() < 1.0e-5,
            "channel {ch} mass lost at saturation: before={}, after={after}",
            before_mass[ch]
        );
    }

    // 확산 + 백런 동시 활성 다중 스텝에서도 질량 보존 검증
    let mut p_cur = pig_in;
    let mut w_cur = wet_in;
    for _ in 0..6 {
        wet_paper_capillary_step(
            &p_cur,
            &w_cur,
            &grain,
            &mut pig_out,
            &mut wet_out,
            w,
            h,
            0.5,
            0.05,
            1.0,
        )
        .expect("multi saturation step ok");
        core::mem::swap(&mut p_cur, &mut pig_out);
        core::mem::swap(&mut w_cur, &mut wet_out);
    }
    for ch in 0..4 {
        let after: f64 = (0..n).map(|p| f64::from(p_cur[p * 4 + ch])).sum();
        assert!(
            (after - before_mass[ch]).abs() < 1.0e-5,
            "multi-step channel {ch} mass drifted: before={}, after={after}",
            before_mass[ch]
        );
    }
}

#[test]
fn wave2_wet_paper_capillary_locks_dry_cells_clamps_bounds_and_evaporates() {
    let w = 8usize;
    let h = 8usize;
    let n = w * h;
    let mut pigment_in = vec![0.0f32; n * 4];
    pigment_in[(3 * w + 3) * 4] = 0.75;
    let wetness_in = vec![0.0f32; n]; // 완전 건조 상태
    let grain = vec![0.5f32; n];
    let mut pigment_out = vec![1.0f32; n * 4];
    let mut wetness_out = vec![1.0f32; n];

    wet_paper_capillary_step(
        &pigment_in,
        &wetness_in,
        &grain,
        &mut pigment_out,
        &mut wetness_out,
        w,
        h,
        0.9,
        0.5,
        0.9,
    )
    .expect("dry ok");
    // 완전 건조한 안료는 1비트도 이동하지 않아야 한다.
    assert_eq!(pigment_out, pigment_in);
    assert!(wetness_out.iter().all(|&v| v == 0.0));

    // 증발률 1.0일 때 수분이 감소하고 [0, 1] 내로 유지된다.
    let wet_full = vec![0.8f32; n];
    wet_paper_capillary_step(
        &pigment_in,
        &wet_full,
        &grain,
        &mut pigment_out,
        &mut wetness_out,
        w,
        h,
        0.4,
        1.0,
        0.5,
    )
    .expect("evap ok");
    assert!(wetness_out.iter().all(|&v| v > 0.0 && v < 0.8));
}

#[test]
fn wave2_wet_paper_capillary_rejects_non_finite_and_out_of_range_params() {
    let mut pig_in = vec![0.2f32; 16 * 4];
    let wet_in = vec![0.5f32; 16];
    let grain = vec![0.3f32; 16];
    let mut pig_out = vec![0.0f32; 16 * 4];
    let mut wet_out = vec![0.0f32; 16];

    assert_eq!(
        wet_paper_capillary_step(
            &pig_in,
            &wet_in,
            &grain,
            &mut pig_out,
            &mut wet_out,
            4,
            4,
            1.5,
            0.1,
            0.2
        ),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        wet_paper_capillary_step(
            &pig_in,
            &wet_in,
            &grain,
            &mut pig_out,
            &mut wet_out,
            4,
            4,
            0.2,
            f32::NAN,
            0.2
        ),
        Err(FastKernelError::InvalidParameter)
    );
    pig_in[3] = f32::INFINITY;
    assert_eq!(
        wet_paper_capillary_step(
            &pig_in,
            &wet_in,
            &grain,
            &mut pig_out,
            &mut wet_out,
            4,
            4,
            0.2,
            0.1,
            0.2
        ),
        Err(FastKernelError::InvalidParameter)
    );
}

mod sketch_and_foley;

mod ffi_guards;
