use super::*;
// ---------------------------------------------------------------------------
// 2. OKLab/OKLCH, CMYK, Halftone Screentone & Liquify Tests
// ---------------------------------------------------------------------------

#[test]
fn oklch_reference_primaries_and_full_grid_roundtrip_accuracy() {
    let primaries: Vec<u8> = vec![
        0, 0, 0, 255, // Black
        255, 255, 255, 255, // White
        255, 0, 0, 255, // Red
        0, 255, 0, 255, // Green
        0, 0, 255, 128, // Blue 50% alpha
    ];
    let mut oklch = vec![0.0_f32; primaries.len()];
    assert_eq!(rgba_to_oklch_batch(&primaries, &mut oklch).unwrap(), 5);

    // Black: L=0, C=0
    assert!(oklch[0] < 1e-4 && oklch[1] < 1e-4);
    // White: L≈1, C≈0
    assert!((oklch[4] - 1.0).abs() < 1e-3 && oklch[5] < 1e-4);
    // Red (Bjorn Ottosson reference: L≈0.62796, C≈0.25768, H≈29.23°)
    assert!((oklch[8] - 0.628).abs() < 0.005);
    assert!((oklch[9] - 0.258).abs() < 0.005);
    assert!((oklch[10] - 29.23).abs() < 0.5);
    // Green: L≈0.8664, H≈142.5°
    assert!((oklch[12] - 0.866).abs() < 0.005);
    assert!((oklch[14] - 142.5).abs() < 0.5);
    // Blue: L≈0.4520, H≈264.05°
    assert!((oklch[16] - 0.452).abs() < 0.005);
    assert!((oklch[18] - 264.05).abs() < 0.5);

    // 17^3 = 4,913색 전수 왕복 오차 <= 1 LSB 검증
    let mut grid = Vec::with_capacity(17 * 17 * 17 * 4);
    for r in (0..=255).step_by(15) {
        for g in (0..=255).step_by(15) {
            for b in (0..=255).step_by(15) {
                grid.extend_from_slice(&[r as u8, g as u8, b as u8, ((r + g + b) % 256) as u8]);
            }
        }
    }
    let mut grid_oklch = vec![0.0_f32; grid.len()];
    let mut restored = vec![0u8; grid.len()];
    rgba_to_oklch_batch(&grid, &mut grid_oklch).unwrap();
    oklch_to_rgba_batch(&grid_oklch, &mut restored).unwrap();
    for (&orig, &back) in grid.iter().zip(restored.iter()) {
        assert!(orig.abs_diff(back) <= 1, "orig={orig}, back={back}");
    }
}

#[test]
fn oklch_to_rgba_sanitizes_nan_inf_and_out_of_gamut_chroma() {
    let hostile = [
        f32::NAN,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::NAN,
        1.5,
        1.2,
        -720.0,
        2.0,
        -0.5,
        -0.3,
        45.0,
        -1.0,
    ];
    let mut out = vec![99u8; hostile.len()];
    assert_eq!(oklch_to_rgba_batch(&hostile, &mut out).unwrap(), 3);
    // 첫 픽셀은 모두 0으로 정규화
    assert_eq!(&out[0..4], &[0, 0, 0, 0]);
    // 둘째 픽셀은 sRGB 범위 및 알파 255로 클램프
    assert_eq!(out[7], 255);
    // 셋째 픽셀은 L=0, A=0으로 클램프
    assert_eq!(&out[8..12], &[0, 0, 0, 0]);
}

#[test]
fn cmyk_batch_preserves_primaries_and_gcr_colorimetric_invariant() {
    let samples: Vec<u8> = vec![
        255, 255, 255, 255, // White
        0, 0, 0, 0, // Transparent (over white paper => zero ink)
        0, 255, 255, 255, // Cyan
        255, 0, 255, 255, // Magenta
        255, 255, 0, 255, // Yellow
        0, 0, 0, 255, // Black
        128, 96, 64, 255, // Warm brown
    ];

    let mut cmyk_full = vec![0u8; samples.len()];
    assert_eq!(
        rgba_to_cmyk_u8_batch(&samples, &mut cmyk_full, 1.0).unwrap(),
        7
    );
    assert_eq!(&cmyk_full[0..4], &[0, 0, 0, 0]);
    assert_eq!(&cmyk_full[4..8], &[0, 0, 0, 0]);
    assert_eq!(&cmyk_full[8..12], &[255, 0, 0, 0]);
    assert_eq!(&cmyk_full[12..16], &[0, 255, 0, 0]);
    assert_eq!(&cmyk_full[16..20], &[0, 0, 255, 0]);
    assert_eq!(&cmyk_full[20..24], &[0, 0, 0, 255]);

    let mut cmyk_zero_gcr = vec![0u8; samples.len()];
    rgba_to_cmyk_u8_batch(&samples, &mut cmyk_zero_gcr, 0.0).unwrap();
    assert_eq!(&cmyk_zero_gcr[20..24], &[255, 255, 255, 0]);

    // 모든 gcr_factor에 대해 감산 색채 불변식 (1-C)*(1-K) == R 검증
    for &gcr in &[0.0_f32, 0.25, 0.5, 0.75, 1.0] {
        let mut out = vec![0u8; 4];
        let rgb = [180u8, 120, 75, 255];
        rgba_to_cmyk_u8_batch(&rgb, &mut out, gcr).unwrap();
        let k = f32::from(out[3]) / 255.0;
        let rec_r = (1.0 - f32::from(out[0]) / 255.0) * (1.0 - k);
        let rec_g = (1.0 - f32::from(out[1]) / 255.0) * (1.0 - k);
        let rec_b = (1.0 - f32::from(out[2]) / 255.0) * (1.0 - k);
        assert!((rec_r - 180.0 / 255.0).abs() < 0.015, "gcr={gcr}");
        assert!((rec_g - 120.0 / 255.0).abs() < 0.015, "gcr={gcr}");
        assert!((rec_b - 75.0 / 255.0).abs() < 0.015, "gcr={gcr}");
    }

    assert!(matches!(
        rgba_to_cmyk_u8_batch(&samples, &mut cmyk_full, f32::NAN),
        Err(DrawingCoreError::InvalidParameter { name: "gcr_factor" })
    ));
}

#[test]
fn halftone_screentone_matches_target_area_coverage_across_all_patterns() {
    let (w, h) = (128, 128);
    let mut out = vec![0u8; (w * h * 4) as usize];

    for pattern in [
        HalftonePattern::Dot,
        HalftonePattern::Line,
        HalftonePattern::Crosshatch,
        HalftonePattern::Diamond,
    ] {
        for &density in &[0.0_f32, 0.25, 0.5, 0.75, 1.0] {
            let cfg = HalftoneConfig {
                pattern,
                cell_pitch_px: 8.0,
                angle_deg: 45.0,
                tone_density: density,
                softness: 0.02,
                ink_rgba: [0, 0, 0, 255],
                paper_rgba: [255, 255, 255, 255],
            };
            let count = render_halftone_screentone_rgba(None, &mut out, w, h, &cfg).unwrap();
            assert_eq!(count, (w * h) as usize);

            let ink_sum: f64 = out
                .as_chunks::<4>()
                .0
                .iter()
                .map(|p| 1.0 - f64::from(p[0]) / 255.0)
                .sum();
            let avg_ink = ink_sum / f64::from(w * h);
            assert!(
                (avg_ink - f64::from(density)).abs() < 0.04,
                "pattern={pattern:?}, density={density}, avg_ink={avg_ink:.4}"
            );
        }
    }

    // 투명 배경([0,0,0,0]) + 빨강 잉크([255,0,0,255]) 조합에서 어두운 테두리 프린지 0% 검증
    let transparent_cfg = HalftoneConfig {
        pattern: HalftonePattern::Dot,
        cell_pitch_px: 8.0,
        angle_deg: 30.0,
        tone_density: 0.4,
        softness: 0.12,
        ink_rgba: [255, 0, 0, 255],
        paper_rgba: [0, 0, 0, 0],
    };
    render_halftone_screentone_rgba(None, &mut out, w, h, &transparent_cfg).unwrap();
    for px in out.as_chunks::<4>().0 {
        if px[3] > 0 {
            assert_eq!(px[0], 255);
            assert_eq!(px[1], 0);
            assert_eq!(px[2], 0);
        }
    }
}

#[test]
fn liquify_push_bloat_pinch_and_twirl_match_expected_kinematics() {
    let (w, h) = (32, 32);
    let bg = [0, 0, 0, 255];
    let fg = [255, 255, 255, 255];

    // 1) Push: (16, 16) 흰색 점(+4px 오른쪽으로 밀기) -> 무게중심 X 증가
    let mut dot = make_solid_rgba(w, h, bg);
    for y in 14..=18 {
        for x in 14..=18 {
            set_px(&mut dot, w, x, y, fg);
        }
    }
    let mut dst = vec![0u8; dot.len()];
    let push_stats = liquify_displace_rgba(
        &dot,
        &mut dst,
        w,
        h,
        &LiquifyBrushConfig {
            mode: LiquifyMode::Push,
            cx: 16.0,
            cy: 16.0,
            radius: 10.0,
            strength: 1.0,
            dx: 4.0,
            dy: 0.0,
        },
    )
    .unwrap();
    assert!(push_stats.affected_pixels > 200);
    let centroid_x = |buf: &[u8]| -> f64 {
        let mut sx = 0.0;
        let mut sw = 0.0;
        for y in 0..h {
            for x in 0..w {
                let v = f64::from(get_px(buf, w, x, y)[0]);
                sx += f64::from(x) * v;
                sw += v;
            }
        }
        sx / sw
    };
    assert!(centroid_x(&dst) > centroid_x(&dot) + 1.5);
    // 반경 외부 코너 픽셀은 bit-exact 유지
    assert_eq!(get_px(&dst, w, 0, 0), bg);

    // 2) Bloat vs Pinch: 원판 총 밝기 면적 증가(Bloat) vs 감소(Pinch)
    let sum_luma =
        |buf: &[u8]| -> f64 { buf.as_chunks::<4>().0.iter().map(|p| f64::from(p[0])).sum() };
    let base_luma = sum_luma(&dot);
    let mut bloated = vec![0u8; dot.len()];
    let mut pinched = vec![0u8; dot.len()];
    liquify_displace_rgba(
        &dot,
        &mut bloated,
        w,
        h,
        &LiquifyBrushConfig {
            mode: LiquifyMode::Bloat,
            cx: 16.0,
            cy: 16.0,
            radius: 12.0,
            strength: 0.9,
            dx: 0.0,
            dy: 0.0,
        },
    )
    .unwrap();
    liquify_displace_rgba(
        &dot,
        &mut pinched,
        w,
        h,
        &LiquifyBrushConfig {
            mode: LiquifyMode::Pinch,
            cx: 16.0,
            cy: 16.0,
            radius: 12.0,
            strength: 0.9,
            dx: 0.0,
            dy: 0.0,
        },
    )
    .unwrap();
    assert!(sum_luma(&bloated) > base_luma * 1.3);
    assert!(sum_luma(&pinched) < base_luma * 0.75);

    // 3) TwirlCw vs TwirlCcw: 3시 방향 마커(21, 16)가 CW에서는 아래(+Y), CCW에서는 위(-Y)로 이동
    let mut marker = make_solid_rgba(w, h, bg);
    for y in 15..=17 {
        for x in 20..=22 {
            set_px(&mut marker, w, x, y, fg);
        }
    }
    let centroid_y = |buf: &[u8]| -> f64 {
        let mut sy = 0.0;
        let mut sw = 0.0;
        for y in 0..h {
            for x in 0..w {
                let v = f64::from(get_px(buf, w, x, y)[0]);
                sy += f64::from(y) * v;
                sw += v;
            }
        }
        sy / sw
    };
    let mut cw = vec![0u8; marker.len()];
    let mut ccw = vec![0u8; marker.len()];
    liquify_displace_rgba(
        &marker,
        &mut cw,
        w,
        h,
        &LiquifyBrushConfig {
            mode: LiquifyMode::TwirlCw,
            cx: 16.0,
            cy: 16.0,
            radius: 12.0,
            strength: 1.0,
            dx: 0.0,
            dy: 0.0,
        },
    )
    .unwrap();
    liquify_displace_rgba(
        &marker,
        &mut ccw,
        w,
        h,
        &LiquifyBrushConfig {
            mode: LiquifyMode::TwirlCcw,
            cx: 16.0,
            cy: 16.0,
            radius: 12.0,
            strength: 1.0,
            dx: 0.0,
            dy: 0.0,
        },
    )
    .unwrap();
    assert!(centroid_y(&cw) > 17.5);
    assert!(centroid_y(&ccw) < 14.5);

    // NaN / 음수 반경 거부
    assert!(matches!(
        liquify_displace_rgba(
            &dot,
            &mut dst,
            w,
            h,
            &LiquifyBrushConfig {
                mode: LiquifyMode::Push,
                cx: 16.0,
                cy: 16.0,
                radius: f32::NAN,
                strength: 0.5,
                dx: 1.0,
                dy: 0.0,
            },
        ),
        Err(DrawingCoreError::InvalidParameter { name: "radius" })
    ));
}
