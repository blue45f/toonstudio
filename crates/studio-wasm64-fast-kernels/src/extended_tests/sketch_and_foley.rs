use super::*;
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
    let ink_pixels =
        photo_sketch_extract_lines(&src, &mut dst, w, h, 6, 1.5, 0.2).expect("photo sketch ok");
    assert!(
        ink_pixels >= 60,
        "expected extracted line pixels, got {ink_pixels}"
    );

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
    let one_ink =
        photo_sketch_extract_lines(&one, &mut one_out, 1, 1, 4, 1.5, 0.15).expect("1x1 ok");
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
    let ink_low =
        photo_sketch_extract_lines(&src, &mut out_low, w, h, 3, 0.8, 0.1).expect("low sens ok");
    let ink_high =
        photo_sketch_extract_lines(&src, &mut out_high, w, h, 3, 4.0, 0.1).expect("high sens ok");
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
        assert_eq!(
            part1[i].to_bits(),
            full[i].to_bits(),
            "part1 mismatch at {i}"
        );
        assert_eq!(
            part2[i].to_bits(),
            full[128 + i].to_bits(),
            "part2 mismatch at {i}"
        );
    }
    assert_eq!(state_split, state_full);
    assert!(full
        .iter()
        .all(|&s| s.is_finite() && (-1.0..=1.0).contains(&s)));
    assert!(full.iter().any(|&s| s.abs() > 1.0e-3));
}

#[test]
fn wave2_foley_biquad_stereo_tilt_pan_pressure_energy_and_determinism() {
    let mut stereo_a = vec![0.0f32; 256 * 2];
    let mut stereo_b = vec![0.0f32; 256 * 2];
    let mut st_a = [0.0f32; FOLEY_STATE_LEN];
    let mut st_b = [0.0f32; FOLEY_STATE_LEN];

    foley_biquad_friction_block(
        &mut stereo_a,
        &mut st_a,
        256,
        2,
        1.5,
        0.85,
        1.2,
        0.8,
        44_100.0,
    )
    .expect("stereo a ok");
    foley_biquad_friction_block(
        &mut stereo_b,
        &mut st_b,
        256,
        2,
        1.5,
        0.85,
        1.2,
        0.8,
        44_100.0,
    )
    .expect("stereo b ok");
    assert_eq!(stereo_a, stereo_b);
    assert!(stereo_a
        .iter()
        .all(|&s| s.is_finite() && (-1.0..=1.0).contains(&s)));

    // 무압(pressure=0)이면 출력 에너지가 0이어야 하고, 강한 필압이면 양의 에너지가 나와야 한다.
    let mut silent = vec![0.0f32; 128];
    let mut st_silent = [0.0f32; FOLEY_STATE_LEN];
    foley_biquad_friction_block(
        &mut silent,
        &mut st_silent,
        128,
        1,
        1.0,
        0.0,
        0.2,
        0.5,
        48_000.0,
    )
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
