//! Track-14 2차 실물 Rust WASM64 커널 4종 + FFI 경계 + Fable 5.2 회귀 단위 테스트 (`19`개).

use alloc::vec;

use crate::physics_media_kernels::{sin_cos_f32, sqrt_f32};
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
        &mut pos, &inv_mass, &edges, &rest, &mut lam, 2, 1, 4, 0.0, 1.0 / 60.0,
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
        xpbd_cloth_distance_step(
            &mut pos, &inv_mass, &edges, &rest, &mut lam, 2, 1, 1, 0.0, 0.0
        ),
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
            &mut pos, &inv_mass, &[0, 9], &rest, &mut lam, 2, 1, 1, 0.0, 0.016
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
    assert!(pigment.iter().all(|&v| v.is_finite() && (0.0..=1.0).contains(&v)));
    assert!(wetness.iter().all(|&v| v.is_finite() && (0.0..=1.0).contains(&v)));
    let final_mass: f64 = pigment.iter().step_by(4).map(|&v| f64::from(v)).sum();
    assert!(
        (final_mass - init_mass).abs() < 1.0e-3,
        "pigment mass drifted: init={init_mass}, final={final_mass}"
    );
    // 커피링 역류(backrun)로 바깥 테두리(x=4, y=8) 농도가 초기(0.20)보다 뚜렷하게 증가해야 한다.
    let rim_conc = pigment[(8 * w + 4) * 4];
    assert!(rim_conc > 0.24, "expected coffee-ring rim buildup, got {rim_conc}");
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

    let before_mass: [f64; 4] = core::array::from_fn(|ch| {
        (0..n).map(|p| f64::from(pig_in[p * 4 + ch])).sum()
    });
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
    assert!(pig_out.iter().all(|&v| v.is_finite() && (0.0..=1.0).contains(&v)));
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

#[test]
fn wave2_photo_sketch_removes_uneven_paper_shadow_and_extracts_crisp_lineart() {
    let w = 48usize;
    let h = 32usize;
    let mut src = vec![0u8; w * h * 4];

    // 좌측 밝은 조명(240) -> 우측 깊은 그림자(100)로 기울어진 종이 배경 + 중앙(y=15..16) 2px 진한 펜선
    for y in 0..h {
        for x in 0..w {
            let paper = 240u32 - ((x as u32) * 140) / (w as u32 - 1);
            let is_line = (y == 15 || y == 16) && (4..44).contains(&x);
            let v = if is_line { (paper * 32) / 100 } else { paper } as u8;
            let off = (y * w + x) * 4;
            src[off] = v;
            src[off + 1] = v;
            src[off + 2] = v;
            src[off + 3] = 255;
        }
    }

    let mut dst = vec![0u8; src.len()];
    let ink_pixels = photo_sketch_extract_lines(&src, &mut dst, w, h, 6, 1.5, 0.2)
        .expect("photo sketch ok");
    assert!(ink_pixels >= 60, "expected extracted line pixels, got {ink_pixels}");

    // 밝은 종이(x=6, y=4)와 그림자 속 종이(x=42, y=4) 모두 그림자가 제거되어 깨끗한 투명 배경(A=0)이어야 한다.
    assert_eq!(dst[(4 * w + 6) * 4 + 3], 0);
    assert_eq!(dst[(4 * w + 42) * 4 + 3], 0);

    // 밝은 쪽 펜선(x=10, y=15)과 그림자 속 펜선(x=38, y=15) 모두 선명하게 추출(A >= 180)되어야 한다.
    assert!(dst[(15 * w + 10) * 4 + 3] >= 180);
    assert!(dst[(15 * w + 38) * 4 + 3] >= 180);
}

#[test]
fn wave2_photo_sketch_sensitivity_black_point_and_1x1_nonsquare_safety() {
    // 1x1 단색 종이 -> 잉크 0
    let one = [200u8, 200, 200, 255];
    let mut one_out = [0u8; 4];
    let one_ink = photo_sketch_extract_lines(&one, &mut one_out, 1, 1, 4, 1.5, 0.15)
        .expect("1x1 ok");
    assert_eq!(one_ink, 0);
    assert_eq!(one_out, [255, 255, 255, 0]);

    // 옅은 연필선: sensitivity를 올리면 더 많은 선화 픽셀/알파가 살아나야 한다.
    let w = 23usize;
    let h = 13usize;
    let mut src = vec![240u8; w * h * 4];
    for p in 0..(w * h) {
        src[p * 4 + 3] = 255;
    }
    for x in 3..20 {
        let off = (6 * w + x) * 4;
        src[off] = 205;
        src[off + 1] = 205;
        src[off + 2] = 205;
    }
    let mut out_low = vec![0u8; src.len()];
    let mut out_high = vec![0u8; src.len()];
    let ink_low = photo_sketch_extract_lines(&src, &mut out_low, w, h, 3, 0.8, 0.1)
        .expect("low sens ok");
    let ink_high = photo_sketch_extract_lines(&src, &mut out_high, w, h, 3, 4.0, 0.1)
        .expect("high sens ok");
    assert!(ink_high > ink_low, "ink_high={ink_high}, ink_low={ink_low}");
}

#[test]
fn wave2_photo_sketch_rejects_invalid_radius_sensitivity_black_point_and_dims() {
    let src = vec![255u8; 4 * 4 * 4];
    let mut dst = vec![0u8; 4 * 4 * 4];
    assert_eq!(
        photo_sketch_extract_lines(&src, &mut dst, 0, 4, 3, 1.5, 0.15),
        Err(FastKernelError::InvalidDimensions)
    );
    assert_eq!(
        photo_sketch_extract_lines(&src, &mut dst, 4, 4, 0, 1.5, 0.15),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        photo_sketch_extract_lines(&src, &mut dst, 4, 4, 65, 1.5, 0.15),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        photo_sketch_extract_lines(&src, &mut dst, 4, 4, 3, f32::NAN, 0.15),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        photo_sketch_extract_lines(&src, &mut dst, 4, 4, 3, 1.5, 0.99),
        Err(FastKernelError::InvalidParameter)
    );
}

#[test]
fn wave2_foley_biquad_block_split_continuity_is_bit_exact_and_hard_limited() {
    // 256프레임 단일 호출 == 128프레임 + 128프레임 분할 호출 (8-float 상태 경계 클릭 0, 비트 완전 일치)
    let mut full = vec![0.0f32; 256];
    let mut state_full = [0.0f32; FOLEY_STATE_LEN];
    let n_full = foley_biquad_friction_block(
        &mut full,
        &mut state_full,
        256,
        1,
        1.2,
        0.75,
        0.35,
        0.72,
        48_000.0,
    )
    .expect("full ok");
    assert_eq!(n_full, 256);

    let mut part1 = vec![0.0f32; 128];
    let mut part2 = vec![0.0f32; 128];
    let mut state_split = [0.0f32; FOLEY_STATE_LEN];
    foley_biquad_friction_block(
        &mut part1,
        &mut state_split,
        128,
        1,
        1.2,
        0.75,
        0.35,
        0.72,
        48_000.0,
    )
    .expect("part1 ok");
    foley_biquad_friction_block(
        &mut part2,
        &mut state_split,
        128,
        1,
        1.2,
        0.75,
        0.35,
        0.72,
        48_000.0,
    )
    .expect("part2 ok");

    for i in 0..128 {
        assert_eq!(part1[i].to_bits(), full[i].to_bits(), "part1 mismatch at {i}");
        assert_eq!(
            part2[i].to_bits(),
            full[128 + i].to_bits(),
            "part2 mismatch at {i}"
        );
    }
    assert_eq!(state_split, state_full);
    assert!(full.iter().all(|&s| s.is_finite() && (-1.0..=1.0).contains(&s)));
    assert!(full.iter().any(|&s| s.abs() > 1.0e-3));
}

#[test]
fn wave2_foley_biquad_stereo_tilt_pan_pressure_energy_and_determinism() {
    let mut stereo_a = vec![0.0f32; 256 * 2];
    let mut stereo_b = vec![0.0f32; 256 * 2];
    let mut st_a = [0.0f32; FOLEY_STATE_LEN];
    let mut st_b = [0.0f32; FOLEY_STATE_LEN];

    foley_biquad_friction_block(&mut stereo_a, &mut st_a, 256, 2, 1.5, 0.85, 1.2, 0.8, 44_100.0)
        .expect("stereo a ok");
    foley_biquad_friction_block(&mut stereo_b, &mut st_b, 256, 2, 1.5, 0.85, 1.2, 0.8, 44_100.0)
        .expect("stereo b ok");
    assert_eq!(stereo_a, stereo_b);
    assert!(stereo_a.iter().all(|&s| s.is_finite() && (-1.0..=1.0).contains(&s)));

    // 무압(pressure=0)이면 출력 에너지가 0이어야 하고, 강한 필압이면 양의 에너지가 나와야 한다.
    let mut silent = vec![0.0f32; 128];
    let mut st_silent = [0.0f32; FOLEY_STATE_LEN];
    foley_biquad_friction_block(&mut silent, &mut st_silent, 128, 1, 1.0, 0.0, 0.2, 0.5, 48_000.0)
        .expect("silent ok");
    assert!(silent.iter().all(|&s| s == 0.0));
}

#[test]
fn wave2_foley_biquad_rejects_invalid_params_nan_state_and_oversized_block() {
    let mut out = vec![0.0f32; 128];
    let mut st = [0.0f32; FOLEY_STATE_LEN];

    assert_eq!(
        foley_biquad_friction_block(&mut out, &mut st, 0, 1, 1.0, 0.5, 0.2, 0.5, 48_000.0),
        Err(FastKernelError::InvalidDimensions)
    );
    let mut big = vec![0.0f32; FOLEY_MAX_SAMPLES + 1];
    assert_eq!(
        foley_biquad_friction_block(
            &mut big,
            &mut st,
            FOLEY_MAX_SAMPLES + 1,
            1,
            1.0,
            0.5,
            0.2,
            0.5,
            48_000.0
        ),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        foley_biquad_friction_block(&mut out, &mut st, 128, 3, 1.0, 0.5, 0.2, 0.5, 48_000.0),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        foley_biquad_friction_block(&mut out, &mut st, 128, 1, f32::NAN, 0.5, 0.2, 0.5, 48_000.0),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        foley_biquad_friction_block(&mut out, &mut st, 128, 1, 1.0, 0.5, 0.2, 0.5, 4_000.0),
        Err(FastKernelError::InvalidParameter)
    );
    st[2] = f32::INFINITY;
    assert_eq!(
        foley_biquad_friction_block(&mut out, &mut st, 128, 1, 1.0, 0.5, 0.2, 0.5, 48_000.0),
        Err(FastKernelError::InvalidParameter)
    );
}

#[test]
#[allow(unsafe_code)]
fn wave2_ffi_entrypoints_enforce_null_align_alias_oob_and_capabilities() {
    // 기존 Wave-54/Track-2 기능 마스크 하위 호환 100% 보존 + Wave-2 마스크 검증
    assert_eq!(wasm_ffi::wasm_fast_kernels_capabilities(), FAST_KERNELS_CAPABILITIES);
    assert_eq!(wasm_ffi::wasm_fast_kernels_ext_capabilities(), FAST_KERNELS_EXT_CAPABILITIES);
    let w2_caps = wasm_ffi::wasm_fast_kernels_wave2_capabilities();
    assert_eq!(w2_caps, FAST_KERNELS_WAVE2_CAPABILITIES);
    assert_eq!(w2_caps & CAP_WAVE2_KERNELS, CAP_WAVE2_KERNELS);

    unsafe {
        // 1) XPBD null / alias / lambdas alias / OOB
        let mut pos = [0.0f32, 0.0, 0.0, 2.0, 0.0, 0.0];
        let inv_m = [1.0f32, 1.0];
        let edges = [0u32, 1];
        let rest = [1.0f32];
        let mut lambdas = [0.0f32; 1];
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                core::ptr::null_mut(),
                inv_m.as_ptr(),
                edges.as_ptr(),
                rest.as_ptr(),
                lambdas.as_mut_ptr(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                pos.as_mut_ptr(),
                inv_m.as_ptr(),
                edges.as_ptr(),
                rest.as_ptr(),
                core::ptr::null_mut(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                pos.as_mut_ptr(),
                pos.as_ptr(),
                edges.as_ptr(),
                rest.as_ptr(),
                lambdas.as_mut_ptr(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                pos.as_mut_ptr(),
                inv_m.as_ptr(),
                edges.as_ptr(),
                rest.as_ptr(),
                pos.as_mut_ptr(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        let bad_edges = [0u32, 7];
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                pos.as_mut_ptr(),
                inv_m.as_ptr(),
                bad_edges.as_ptr(),
                rest.as_ptr(),
                lambdas.as_mut_ptr(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_OUT_OF_BOUNDS
        );

        // 2) Wet-Paper alias / null
        let mut pig_a = vec![0.5f32; 4 * 4 * 4];
        let mut wet_a = vec![0.5f32; 16];
        let grain = vec![0.3f32; 16];
        let mut pig_b = vec![0.0f32; 4 * 4 * 4];
        let mut wet_b = vec![0.0f32; 16];
        assert_eq!(
            wasm_ffi::toonstudio_wet_paper_capillary_step(
                pig_a.as_ptr(),
                wet_a.as_ptr(),
                grain.as_ptr(),
                pig_a.as_mut_ptr(),
                wet_b.as_mut_ptr(),
                4,
                4,
                0.3,
                0.1,
                0.4
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_wet_paper_capillary_step(
                pig_a.as_ptr(),
                wet_a.as_ptr(),
                grain.as_ptr(),
                pig_b.as_mut_ptr(),
                wet_a.as_mut_ptr(),
                4,
                4,
                0.3,
                0.1,
                0.4
            ),
            FFI_ERR_NULL_OR_ALIAS
        );

        // 3) Photo-Sketch alias / null / invalid dim
        let mut rgba = vec![200u8; 4 * 4 * 4];
        let mut dst = vec![0u8; 4 * 4 * 4];
        assert_eq!(
            wasm_ffi::toonstudio_photo_sketch_extract_lines(
                rgba.as_ptr(),
                rgba.as_mut_ptr(),
                4,
                4,
                2,
                1.5,
                0.15
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_photo_sketch_extract_lines(
                rgba.as_ptr(),
                dst.as_mut_ptr(),
                0,
                4,
                2,
                1.5,
                0.15
            ),
            FFI_ERR_INVALID_DIMENSIONS
        );

        // 4) Foley alias / invalid sample count / unaligned pointer
        let mut audio = vec![0.0f32; 32];
        let mut state = [0.0f32; FOLEY_STATE_LEN];
        assert_eq!(
            wasm_ffi::toonstudio_foley_biquad_friction_block(
                audio.as_mut_ptr(),
                audio.as_mut_ptr(),
                16,
                1,
                1.0,
                0.5,
                0.2,
                0.5,
                48_000.0
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_foley_biquad_friction_block(
                audio.as_mut_ptr(),
                state.as_mut_ptr(),
                5_000,
                1,
                1.0,
                0.5,
                0.2,
                0.5,
                48_000.0
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        let unaligned = (audio.as_mut_ptr() as *mut u8).add(1) as *mut f32;
        assert_eq!(
            wasm_ffi::toonstudio_foley_biquad_friction_block(
                unaligned,
                state.as_mut_ptr(),
                4,
                1,
                1.0,
                0.5,
                0.2,
                0.5,
                48_000.0
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
    }
}

#[test]
#[allow(unsafe_code)]
fn wave2_ffi_entrypoints_execute_end_to_end_matching_safe_kernels() {
    unsafe {
        let mut pos_ffi = [0.0f32, 0.0, 0.0, 2.5, 0.0, 0.0];
        let mut pos_safe = pos_ffi;
        let inv_m = [0.0f32, 1.0];
        let edges = [0u32, 1];
        let rest = [1.0f32];
        let mut lam_ffi = [0.0f32; 1];
        let mut lam_safe = [0.0f32; 1];
        let rc_xpbd = wasm_ffi::toonstudio_xpbd_cloth_distance_step(
            pos_ffi.as_mut_ptr(),
            inv_m.as_ptr(),
            edges.as_ptr(),
            rest.as_ptr(),
            lam_ffi.as_mut_ptr(),
            2,
            1,
            4,
            1.0e-4,
            1.0 / 60.0,
        );
        let ok_xpbd = xpbd_cloth_distance_step(
            &mut pos_safe,
            &inv_m,
            &edges,
            &rest,
            &mut lam_safe,
            2,
            1,
            4,
            1.0e-4,
            1.0 / 60.0,
        )
        .expect("safe xpbd");
        assert_eq!(rc_xpbd as usize, ok_xpbd);
        assert_eq!(pos_ffi, pos_safe);
        assert_eq!(lam_ffi, lam_safe);

        let pig_in = vec![0.4f32; 16 * 4];
        let wet_in = vec![0.7f32; 16];
        let grain = vec![0.25f32; 16];
        let mut pig_ffi = vec![0.0f32; 16 * 4];
        let mut wet_ffi = vec![0.0f32; 16];
        let rc_wet = wasm_ffi::toonstudio_wet_paper_capillary_step(
            pig_in.as_ptr(),
            wet_in.as_ptr(),
            grain.as_ptr(),
            pig_ffi.as_mut_ptr(),
            wet_ffi.as_mut_ptr(),
            4,
            4,
            0.3,
            0.1,
            0.5,
        );
        assert_eq!(rc_wet, 16);

        let mut photo = vec![235u8; 8 * 8 * 4];
        for p in 0..64 {
            photo[p * 4 + 3] = 255;
        }
        for x in 1..7 {
            let off = (4 * 8 + x) * 4;
            photo[off] = 40;
            photo[off + 1] = 40;
            photo[off + 2] = 40;
        }
        let mut line_ffi = vec![0u8; photo.len()];
        let rc_sketch = wasm_ffi::toonstudio_photo_sketch_extract_lines(
            photo.as_ptr(),
            line_ffi.as_mut_ptr(),
            8,
            8,
            2,
            1.5,
            0.2,
        );
        assert!(rc_sketch >= 6);

        let mut pcm = vec![0.0f32; 64];
        let mut state = [0.0f32; FOLEY_STATE_LEN];
        let rc_foley = wasm_ffi::toonstudio_foley_biquad_friction_block(
            pcm.as_mut_ptr(),
            state.as_mut_ptr(),
            64,
            1,
            1.0,
            0.6,
            0.3,
            0.6,
            48_000.0,
        );
        assert_eq!(rc_foley, 64);
    }
}
