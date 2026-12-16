use super::*;
use alloc::vec;

#[test]
fn div255_round_u16_is_exact_for_all_65026_products() {
    for x in 0u16..=65_025u16 {
        let expected = ((u32::from(x) + 127) / 255) as u16;
        // (x + 128)/255 반올림 기준과 비교 (x=127 -> 0, x=128 -> 1)
        let round_nearest = ((f64::from(x) / 255.0).round()) as u16;
        assert_eq!(
            div255_round_u16(x),
            round_nearest,
            "x={x}, expected={expected}"
        );
    }
}

#[test]
fn composite_rgba_fixed_simd_matches_scalar_bit_exact_and_f64_oracle_within_1_lsb() {
    let modes = [
        FastBlendMode::Normal,
        FastBlendMode::Multiply,
        FastBlendMode::Screen,
        FastBlendMode::Overlay,
    ];
    let opacities = [0u8, 1, 64, 128, 200, 255];

    // 19픽셀(비정렬 꼬리 포함) 프리멀티플라이드 테스트 패턴
    let mut base_dst = vec![0u8; 19 * 4];
    let mut src = vec![0u8; 19 * 4];
    let mut st = 0x1357_9BDFu32;
    for i in 0..19 {
        st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let da = if i == 0 {
            0
        } else if i == 1 {
            255
        } else {
            (st & 0xFF) as u8
        };
        let sa = if i == 2 {
            0
        } else if i == 3 {
            255
        } else {
            ((st >> 8) & 0xFF) as u8
        };
        for c in 0..3 {
            st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            base_dst[i * 4 + c] = (((st & 0xFF) * u32::from(da) + 127) / 255) as u8;
            src[i * 4 + c] = ((((st >> 8) & 0xFF) * u32::from(sa) + 127) / 255) as u8;
        }
        base_dst[i * 4 + 3] = da;
        src[i * 4 + 3] = sa;
    }

    for mode in modes {
        for op in opacities {
            let mut dst_simd = base_dst.clone();
            let mut dst_scalar = base_dst.clone();
            composite_rgba_fixed_simd(&mut dst_simd, &src, mode, op).expect("simd");
            composite_rgba_premul_scalar(&mut dst_scalar, &src, mode, op);
            assert_eq!(
                dst_simd, dst_scalar,
                "mode={mode:?} op={op} SIMD vs scalar mismatch"
            );

            // f64 W3C premultiplied 오라클 검증:
            // - op == 255 (단일 고정소수점 합성): Normal/Multiply/Screen <= 1.0 LSB, Overlay <= 1.5 LSB
            // - op < 255 (2단계 u8 양자화: src*op 후 합성): Normal/Multiply/Screen <= 1.5 LSB, Overlay <= 2.0 LSB
            let tol = match (mode, op == 255) {
                (FastBlendMode::Overlay, true) => 1.5_f64,
                (FastBlendMode::Overlay, false) => 2.0_f64,
                (_, true) => 1.0_f64,
                (_, false) => 1.5_f64,
            };
            for i in 0..19 {
                let da = f64::from(base_dst[i * 4 + 3]) / 255.0;
                let sa = (f64::from(src[i * 4 + 3]) / 255.0) * (f64::from(op) / 255.0);
                let exp_a = (sa + da * (1.0 - sa)).clamp(0.0, 1.0) * 255.0;
                assert!(
                    (f64::from(dst_simd[i * 4 + 3]) - exp_a).abs() <= 1.0 + 1e-6,
                    "alpha diff > 1 LSB mode={mode:?} op={op} i={i}"
                );
                for c in 0..3 {
                    let dc = f64::from(base_dst[i * 4 + c]) / 255.0;
                    let sc = (f64::from(src[i * 4 + c]) / 255.0) * (f64::from(op) / 255.0);
                    let exp_c = match mode {
                        FastBlendMode::Normal => sc + dc * (1.0 - sa),
                        FastBlendMode::Multiply => sc * (1.0 - da) + dc * (1.0 - sa) + sc * dc,
                        FastBlendMode::Screen => sc + dc - sc * dc,
                        FastBlendMode::Overlay => {
                            let b = if 2.0 * dc <= da {
                                2.0 * sc * dc
                            } else {
                                sa * da - 2.0 * (da - dc) * (sa - sc)
                            };
                            sc * (1.0 - da) + dc * (1.0 - sa) + b
                        }
                    }
                    .clamp(0.0, 1.0)
                        * 255.0;
                    assert!(
                        (f64::from(dst_simd[i * 4 + c]) - exp_c).abs() <= tol + 1e-6,
                        "ch={c} diff > {tol} LSB mode={mode:?} op={op} i={i} got={} exp={exp_c}",
                        dst_simd[i * 4 + c]
                    );
                }
            }
        }
    }
}

#[test]
fn stamp_soft_dab_and_catmull_rom_batch_are_accurate_and_zero_oob() {
    let mut canvas = vec![0u8; 64 * 64 * 4];
    let count = stamp_soft_dab_rgba_simd(
        &mut canvas,
        64,
        64,
        32.0,
        32.0,
        12.0,
        0.35,
        [220, 80, 40, 200],
    )
    .expect("stamp ok");
    assert!(count > 300);
    // 중심 픽셀이 최대 알파 근처, 모서리(0,0)는 0 유지
    let center_a = canvas[(32 * 64 + 32) * 4 + 3];
    assert!(center_a >= 195);
    assert_eq!(canvas[3], 0);

    let control = [0.0_f32, 0.0, 10.0, 20.0, 30.0, 10.0, 50.0, 40.0];
    let mut out = [0.0_f32; (3 * 8 + 1) * 2];
    let written = eval_catmull_rom_batch_simd(&control, 8, &mut out).expect("spline ok");
    assert_eq!(written, 25);
    assert!((out[0] - 0.0).abs() < 1e-5 && (out[1] - 0.0).abs() < 1e-5);
    assert!((out[16] - 10.0).abs() < 1e-5 && (out[17] - 20.0).abs() < 1e-5);
    assert!((out[48] - 50.0).abs() < 1e-5 && (out[49] - 40.0).abs() < 1e-5);
}

#[test]
fn rcas_sharpen_tile_rgba_preserves_flat_regions_and_sharpens_edges_without_ringing() {
    let w = 8u32;
    let h = 8u32;
    let flat = vec![120u8; (w * h * 4) as usize];
    let mut out_flat = vec![0u8; flat.len()];
    let count = rcas_sharpen_tile_rgba_simd(&flat, &mut out_flat, w, h, 0.85).expect("flat ok");
    assert_eq!(count, 64);
    assert_eq!(out_flat, flat);

    // 소프트 블러된 수직 엣지(좌=40, 중앙경계=96, 우=220)가 링잉 없이 선명해져야 한다.
    let mut edge = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let v = if x < 3 {
                40u8
            } else if x == 3 {
                96u8
            } else {
                220u8
            };
            let off = ((y * w + x) * 4) as usize;
            edge[off] = v;
            edge[off + 1] = v;
            edge[off + 2] = v;
            edge[off + 3] = 255;
        }
    }
    let mut sharp = vec![0u8; edge.len()];
    rcas_sharpen_tile_rgba_simd(&edge, &mut sharp, w, h, 0.9).expect("edge ok");
    let center = ((3 * w + 3) * 4) as usize;
    assert!(
        sharp[center] < 96 && sharp[center] >= 40,
        "got {}",
        sharp[center]
    );
}

#[test]
fn four_pixel_scanlines_match_scalar_without_touching_guards() {
    for mode in [
        FastBlendMode::Normal,
        FastBlendMode::Multiply,
        FastBlendMode::Screen,
        FastBlendMode::Overlay,
    ] {
        for opacity in [1, 127, 255] {
            for len in [4, 5, 6, 7, 12, 15] {
                let src = [
                    30, 22, 60, 130, 0, 0, 0, 0, 180, 180, 100, 255, 22, 30, 9, 64,
                ]
                .repeat(4);
                let mut dst = [23, 55, 76, 190].repeat(len + 2);
                let mut expected = dst.clone();
                let row = 4..4 + len * 4;
                composite_rgba_premul_scalar(
                    &mut expected[row.clone()],
                    &src[..len * 4],
                    mode,
                    opacity,
                );
                composite_rgba_fixed_simd(&mut dst[row], &src[..len * 4], mode, opacity).unwrap();
                assert_eq!(dst, expected);
            }
        }
    }
}
