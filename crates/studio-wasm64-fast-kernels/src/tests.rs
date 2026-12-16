use super::*;
use alloc::vec;

#[test]
fn meijster_edt2d_matches_brute_force_exact_sq_dist() {
    let w = 19u32;
    let h = 15u32;
    let mut mask = vec![0u8; (w * h) as usize];
    mask[3 * (w as usize) + 4] = 1;
    mask[11 * (w as usize) + 14] = 255;
    mask[7 * (w as usize) + 2] = 1;

    let mut edt = vec![0.0f32; (w * h) as usize];
    let count = meijster_edt2d_sq_f32(&mask, w, h, &mut edt).expect("edt ok");
    assert_eq!(count, (w * h) as usize);

    for y in 0..h as i32 {
        for x in 0..w as i32 {
            let mut best = i32::MAX;
            for oy in 0..h as i32 {
                for ox in 0..w as i32 {
                    if mask[(oy * (w as i32) + ox) as usize] != 0 {
                        let d2 = (x - ox) * (x - ox) + (y - oy) * (y - oy);
                        if d2 < best {
                            best = d2;
                        }
                    }
                }
            }
            assert_eq!(edt[(y * (w as i32) + x) as usize], best as f32);
        }
    }
}

#[test]
fn sdf_gap_close_seals_gap_and_traps_1px_halo() {
    let w = 64u32;
    let h = 64u32;
    let mut lineart = vec![0u8; (w * h) as usize];
    // (12..=51, 12..=51) 사각 테두리 + 오른쪽 변 중앙에 6px 틈새(y=29..34)
    for x in 12..=51 {
        lineart[12 * 64 + x] = 255;
        lineart[51 * 64 + x] = 255;
    }
    for y in 12..=51 {
        lineart[y * 64 + 12] = 255;
        if !(29..=34).contains(&y) {
            lineart[y * 64 + 51] = 255;
        }
    }

    let mut dist_sq = vec![0.0f32; (w * h) as usize];
    meijster_edt2d_sq_f32(&lineart, w, h, &mut dist_sq).expect("edt ok");

    let mut out_closed = vec![0u8; (w * h) as usize];
    let filled =
        sdf_gap_close_flood_fill_u8(&lineart, &dist_sq, w, h, 30, 30, 4.0, &mut out_closed)
            .expect("sdf fill ok");
    assert!(filled > 1000);
    // 외부 코너(2, 2)로 누출되지 않아야 한다.
    assert_eq!(out_closed[2 * 64 + 2], 0);
    // 내부(30, 30)는 본체 채색(1), 내벽 선화(12, 30)는 1px 트래핑(2)이어야 한다.
    assert_eq!(out_closed[30 * 64 + 30], 1);
    assert_eq!(out_closed[30 * 64 + 12], 2);
}

#[test]
fn pack_bc1_tile_packs_exact_64bit_blocks() {
    let w = 16u32;
    let h = 16u32;
    let mut rgba = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let off = ((y * w + x) * 4) as usize;
            rgba[off] = (x * 16) as u8;
            rgba[off + 1] = (y * 16) as u8;
            rgba[off + 2] = ((x + y) * 8) as u8;
            rgba[off + 3] = 255;
        }
    }
    let mut bc1 = vec![0u8; ((w / 4) * (h / 4) * 8) as usize];
    let blocks = pack_bc1_tile_rgba_to_64bit(&rgba, w, h, &mut bc1).expect("bc1 ok");
    assert_eq!(blocks, 16);
    assert!(bc1.iter().any(|&b| b != 0));
}

#[test]
fn oil_bristle_stamp_accumulates_pickup_and_decay() {
    let w = 64u32;
    let h = 64u32;
    let mut canvas = vec![0u8; (w * h * 4) as usize];
    // 좌측 절반에 노란 밑색 배치
    for y in 0..h {
        for x in 0..32 {
            let off = ((y * w + x) * 4) as usize;
            canvas[off] = 240;
            canvas[off + 1] = 200;
            canvas[off + 2] = 40;
            canvas[off + 3] = 255;
        }
    }
    let stamps = [
        16.0f32, 32.0, 8.0, 0.9, 24.0, 32.0, 8.0, 0.9, 36.0, 32.0, 8.0, 0.9, 46.0, 32.0, 8.0, 0.9,
    ];
    let blended = oil_bristle_stamp_accumulate_rgba(
        &mut canvas,
        w,
        h,
        &stamps,
        OilBristleConfig {
            brush_r: 30,
            brush_g: 80,
            brush_b: 220,
            brush_a: 220,
            pickup_q8: 160,
            wetness_q8: 240,
            decay_q8: 230,
            hardness_q8: 140,
            bristle_count: 6,
        },
    )
    .expect("oil ok");
    assert!(blended > 200);
    // 우측 빈 영역(46, 32)에 노란색 픽업이 섞여 R/G가 원색(30, 80)보다 올라가 있어야 한다.
    let probe = (32 * 64 + 46) * 4;
    assert!(canvas[probe + 3] > 0);
    assert!(canvas[probe] > 35);
}

#[test]
fn exp_neg_f32_matches_std_exp_within_tight_tolerance() {
    for i in 0..=800 {
        let x = (i as f32) * 0.1;
        let approx = extra_kernels::exp_neg_f32(x);
        let exact = (-x).exp();
        let err = (approx - exact).abs();
        let rel = if exact > 1e-30 { err / exact } else { err };
        assert!(
            rel < 1e-5,
            "x={x}: approx={approx}, exact={exact}, rel={rel}"
        );
    }
    assert_eq!(extra_kernels::exp_neg_f32(0.0), 1.0);
    assert_eq!(extra_kernels::exp_neg_f32(-5.0), 1.0);
    assert_eq!(extra_kernels::exp_neg_f32(100.0), 0.0);
    assert_eq!(extra_kernels::exp_neg_f32(f32::NAN), 0.0);
}

#[test]
fn atrous_denoise_smooths_flat_noise_while_preserving_crisp_ink_edge() {
    let w = 32usize;
    let h = 32usize;
    let mut src = vec![0u8; w * h * 4];
    // 좌측 절반(x < 16): 밝은 종이(240 ± 노이즈 14), 우측 절반(x >= 16): 어두운 잉크(20 ± 노이즈 6)
    for y in 0..h {
        for x in 0..w {
            let off = (y * w + x) * 4;
            let checker = if (x + y) % 2 == 0 { 1i32 } else { -1i32 };
            if x < 16 {
                let v = (240 + checker * 14).clamp(0, 255) as u8;
                src[off] = v;
                src[off + 1] = v;
                src[off + 2] = v;
                src[off + 3] = 255;
            } else {
                let v = (20 + checker * 6).clamp(0, 255) as u8;
                src[off] = v;
                src[off + 1] = v;
                src[off + 2] = v;
                src[off + 3] = 255;
            }
        }
    }

    let mut dst = vec![0u8; src.len()];
    let processed =
        atrous_denoise_step_rgba(&src, &mut dst, w, h, 1, 28.0, 1.8).expect("atrous ok");
    assert_eq!(processed, w * h);

    // 평탄 노이즈 영역(x=4..12, y=4..28)의 분산이 현저히 감소해야 한다.
    let mut src_abs_err = 0i32;
    let mut dst_abs_err = 0i32;
    for y in 4..28 {
        for x in 4..12 {
            let off = (y * w + x) * 4;
            src_abs_err += (i32::from(src[off]) - 240).abs();
            dst_abs_err += (i32::from(dst[off]) - 240).abs();
        }
    }
    assert!(
        dst_abs_err * 3 < src_abs_err,
        "noise not smoothed enough: src={src_abs_err}, dst={dst_abs_err}"
    );

    // 잉크 경계(x=15 밝은 쪽 vs x=16 어두운 쪽)는 색 번짐 없이 선명하게 유지되어야 한다.
    for y in 4..28 {
        let bright_edge = dst[(y * w + 15) * 4];
        let dark_edge = dst[(y * w + 16) * 4];
        assert!(
            bright_edge >= 230,
            "bright edge bled at y={y}: {bright_edge}"
        );
        assert!(dark_edge <= 30, "dark edge bled at y={y}: {dark_edge}");
    }
}

#[test]
fn atrous_denoise_multi_octave_step_size_is_safe_and_validates_params() {
    let mut src = vec![128u8; 8 * 8 * 4];
    let mut dst = vec![0u8; src.len()];
    assert_eq!(
        atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 4, 20.0, 2.0),
        Ok(64)
    );
    // 단색 버퍼는 그대로 보존되어야 한다.
    assert_eq!(dst, src);

    assert_eq!(
        atrous_denoise_step_rgba(&src, &mut dst, 0, 8, 1, 20.0, 2.0),
        Err(FastKernelError::InvalidDimensions)
    );
    assert_eq!(
        atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 0, 20.0, 2.0),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 1, -1.0, 2.0),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 1, 20.0, f32::NAN),
        Err(FastKernelError::InvalidParameter)
    );
    src.pop();
    assert_eq!(
        atrous_denoise_step_rgba(&src, &mut dst, 8, 8, 1, 20.0, 2.0),
        Err(FastKernelError::BufferLengthMismatch)
    );
}

#[test]
fn hairline_dark_ridge_preserves_faint_4_orientation_hairlines_and_blocks_parallel_fusion() {
    let w = 48usize;
    let h = 48usize;
    let mut gray = vec![255u8; w * h];

    // 1) 수평 0° 희미한 안티앨리어싱 세선 2가닥 (y=8, y=10, 밝기 178, 사이 골짜기 y=9 밝기 215)
    for x in 4..44 {
        gray[8 * w + x] = 178;
        gray[9 * w + x] = 215;
        gray[10 * w + x] = 178;
    }
    // 2) 수직 90° 희미한 세선 (x=8, y=18..42, 밝기 196)
    for y in 18..42 {
        gray[y * w + 8] = 196;
    }
    // 3) 대각선 45° 세선 (밝기 185)
    for t in 0..16 {
        gray[(18 + t) * w + (16 + t)] = 185;
    }
    // 4) 대각선 135° 세선 (밝기 192)
    for t in 0..16 {
        gray[(36 - t) * w + (28 + t)] = 192;
    }
    // 5) 고립 1px 먼지 점 (x=42, y=42, 밝기 165) — 잉크로 승격되면 안 된다.
    gray[42 * w + 42] = 165;

    let mut bits = vec![0u8; w * h];
    let ink_count =
        hairline_dark_ridge_binarize_u8(&gray, &mut bits, w, h, 128, 20).expect("hairline ok");
    assert!(ink_count >= 100);

    // 평행 수평선 두 가닥은 100% 생존하되, 중간 골짜기(y=9)는 단 1px도 유착되지 않아야 한다.
    for x in 6..42 {
        assert_eq!(bits[8 * w + x], 1, "top parallel strand dropped at x={x}");
        assert_eq!(bits[9 * w + x], 0, "parallel strands fused at x={x}");
        assert_eq!(
            bits[10 * w + x],
            1,
            "bottom parallel strand dropped at x={x}"
        );
    }
    // 수직 90° 희미한 세선(196) 생존
    for y in 20..40 {
        assert_eq!(bits[y * w + 8], 1, "vertical hairline dropped at y={y}");
    }
    // 대각선 45° · 135° 희미한 세선 생존
    for t in 2..14 {
        assert_eq!(
            bits[(18 + t) * w + (16 + t)],
            1,
            "45deg hairline dropped at t={t}"
        );
        assert_eq!(
            bits[(36 - t) * w + (28 + t)],
            1,
            "135deg hairline dropped at t={t}"
        );
    }
    // 고립 1px 먼지는 억제되어야 한다.
    assert_eq!(bits[42 * w + 42], 0);
}

#[test]
fn hairline_dark_ridge_handles_shaded_paper_uniform_gray_and_errors() {
    let w = 24usize;
    let h = 24usize;
    // 1) 균일한 중간 회색(160) 배경은 전역 임계(128) 위에서 잉크 0픽셀이어야 한다.
    let uniform = vec![160u8; w * h];
    let mut bits = vec![1u8; w * h];
    let ink =
        hairline_dark_ridge_binarize_u8(&uniform, &mut bits, w, h, 128, 20).expect("uniform ok");
    assert_eq!(ink, 0);
    assert!(bits.iter().all(|&b| b == 0));

    // 2) 어두운 음영 종이(186) 위 2px 굵기 펜선(138): 전역 128 초과지만 국소 대비로 복구되어야 한다.
    let mut shaded = vec![186u8; w * h];
    for x in 4..20 {
        shaded[10 * w + x] = 138;
        shaded[11 * w + x] = 138;
    }
    let ink_shaded =
        hairline_dark_ridge_binarize_u8(&shaded, &mut bits, w, h, 128, 20).expect("shaded ok");
    assert!(ink_shaded >= 24);
    assert_eq!(bits[10 * w + 12], 1);
    assert_eq!(bits[11 * w + 12], 1);
    assert_eq!(bits[2 * w + 2], 0);

    // 3) 파라미터/버퍼 오류 검증
    assert_eq!(
        hairline_dark_ridge_binarize_u8(&shaded, &mut bits, 0, h, 128, 20),
        Err(FastKernelError::InvalidDimensions)
    );
    assert_eq!(
        hairline_dark_ridge_binarize_u8(&shaded, &mut bits, w, h, 128, 0),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        hairline_dark_ridge_binarize_u8(&shaded[..10], &mut bits, w, h, 128, 20),
        Err(FastKernelError::BufferLengthMismatch)
    );
}

#[test]
fn subink_antibleed_diagonal_edge_and_radius_zero_and_errors() {
    let w = 8usize;
    let h = 8usize;
    let mut ink = vec![0u8; w * h];
    let mut labels_in = vec![0u8; w * h];
    labels_in[2 * w + 2] = 4;
    // 대각선 인접 반투명 잉크 픽셀 (3, 3)만 잉크가 있고 직교 이웃은 비할당
    ink[3 * w + 3] = 64;
    let mut labels_out = vec![0u8; w * h];

    // max_radius=0이면 원본만 복사하고 확장 수 0 반환
    assert_eq!(
        subink_antibleed_dilate_u8(&ink, &labels_in, &mut labels_out, w, h, 16, 0),
        Ok(0)
    );
    assert_eq!(labels_out, labels_in);

    // max_radius=1이면 대각선 반투명 잉크(3,3)가 4로 채워짐
    assert_eq!(
        subink_antibleed_dilate_u8(&ink, &labels_in, &mut labels_out, w, h, 16, 1),
        Ok(1)
    );
    assert_eq!(labels_out[3 * w + 3], 4);
    assert_eq!(labels_out[4 * w + 4], 0);

    assert_eq!(
        subink_antibleed_dilate_u8(&ink, &labels_in, &mut labels_out, w, h, 0, 1),
        Err(FastKernelError::InvalidParameter)
    );
    assert_eq!(
        subink_antibleed_dilate_u8(&ink[..4], &labels_in, &mut labels_out, w, h, 16, 1),
        Err(FastKernelError::BufferLengthMismatch)
    );
}

#[test]
fn subink_antibleed_dilates_under_ink_with_depth_priority_and_zero_cross_bleed() {
    let w = 24usize;
    let h = 16usize;
    let mut ink = vec![0u8; w * h];
    let mut labels_in = vec![0u8; w * h];

    // x=0..9: 영역 1 (배경 피부), x=10..12: 3px 잉크 선(AA 80 | 불투명 255 | AA 80),
    // x=13..18: 영역 3 (전경 머리카락), x=19: 불투명 잉크 240, x=20..23: 미할당 비선화 배경(0)
    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            if x <= 9 {
                labels_in[idx] = 1;
            } else if x == 10 || x == 12 {
                ink[idx] = 80;
            } else if x == 11 {
                ink[idx] = 255;
            } else if (13..=18).contains(&x) {
                labels_in[idx] = 3;
            } else if x == 19 {
                ink[idx] = 240;
            }
        }
    }

    let mut labels_out = vec![0u8; w * h];
    let filled = subink_antibleed_dilate_u8(&ink, &labels_in, &mut labels_out, w, h, 16, 4)
        .expect("antibleed ok");
    assert_eq!(filled, h * 4); // x=10, 11, 12, 19 총 4열

    for y in 0..h {
        // 기존 열린 코어 영역(0..=9, 13..=18)은 100% 무변조
        for x in 0..=9 {
            assert_eq!(labels_out[y * w + x], 1);
        }
        for x in 13..=18 {
            assert_eq!(labels_out[y * w + x], 3);
        }
        // 좌측 AA 가장자리(x=10)는 영역 1, 우측 AA 가장자리(x=12)는 영역 3 -> 교차 번짐 0
        assert_eq!(labels_out[y * w + 10], 1);
        assert_eq!(labels_out[y * w + 12], 3);
        // 중앙 불투명 잉크(x=11)는 2단계에서 1 vs 3 경합 -> 전경 깊이 우선(3) 승리
        assert_eq!(labels_out[y * w + 11], 3);
        // 우측 잉크(x=19)는 영역 3으로 채워지되, 그 너머 비선화 영역(x=20..23)으로는 절대 누출 0건
        assert_eq!(labels_out[y * w + 19], 3);
        for x in 20..w {
            assert_eq!(labels_out[y * w + x], 0, "leaked past ink at x={x}, y={y}");
        }
    }
}

#[test]
#[allow(unsafe_code)]
fn ffi_ext_entrypoints_enforce_null_alias_and_bounds_safety() {
    assert_eq!(wasm_ffi::wasm_fast_kernels_capabilities(), 0x0F);
    assert_eq!(wasm_ffi::wasm_fast_kernels_ext_capabilities(), 0x07);

    let mut buf_a = vec![100u8; 4 * 4 * 4];
    let mut buf_b = vec![0u8; 4 * 4 * 4];

    // null 포인터 및 별칭(overlap) 거부
    unsafe {
        assert_eq!(
            wasm_ffi::wasm_atrous_denoise_step_rgba(
                core::ptr::null(),
                buf_b.as_mut_ptr(),
                4,
                4,
                1,
                20.0,
                1.5
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::wasm_atrous_denoise_step_rgba(
                buf_a.as_ptr(),
                buf_a.as_mut_ptr(),
                4,
                4,
                1,
                20.0,
                1.5
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::wasm_atrous_denoise_step_rgba(
                buf_a.as_ptr(),
                buf_b.as_mut_ptr(),
                4,
                4,
                1,
                20.0,
                1.5
            ),
            16
        );

        let mut gray = vec![255u8; 16];
        let mut bits = vec![0u8; 16];
        assert_eq!(
            wasm_ffi::wasm_hairline_dark_ridge_binarize_u8(
                gray.as_ptr(),
                gray.as_mut_ptr(),
                4,
                4,
                128,
                20
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::wasm_hairline_dark_ridge_binarize_u8(
                gray.as_ptr(),
                bits.as_mut_ptr(),
                4,
                4,
                256,
                20
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        assert_eq!(
            wasm_ffi::wasm_hairline_dark_ridge_binarize_u8(
                gray.as_ptr(),
                bits.as_mut_ptr(),
                4,
                4,
                128,
                0
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        gray[5] = 40;
        assert_eq!(
            wasm_ffi::wasm_hairline_dark_ridge_binarize_u8(
                gray.as_ptr(),
                bits.as_mut_ptr(),
                4,
                4,
                128,
                20
            ),
            1
        );

        let ink = [200u8; 16];
        let mut labels_in = vec![0u8; 16];
        labels_in[0] = 2;
        let mut labels_out = vec![0u8; 16];
        assert_eq!(
            wasm_ffi::wasm_subink_antibleed_dilate_u8(
                ink.as_ptr(),
                labels_in.as_ptr(),
                labels_in.as_mut_ptr(),
                4,
                4,
                16,
                2
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::wasm_subink_antibleed_dilate_u8(
                ink.as_ptr(),
                labels_in.as_ptr(),
                labels_out.as_mut_ptr(),
                4,
                4,
                0,
                2
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        assert_eq!(
            wasm_ffi::wasm_subink_antibleed_dilate_u8(
                ink.as_ptr(),
                labels_in.as_ptr(),
                labels_out.as_mut_ptr(),
                4,
                4,
                256,
                2
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        assert!(
            wasm_ffi::wasm_subink_antibleed_dilate_u8(
                ink.as_ptr(),
                labels_in.as_ptr(),
                labels_out.as_mut_ptr(),
                4,
                4,
                16,
                2
            ) > 0
        );
    }
}

#[test]
fn fable52_ffi_range_and_overlap_guards_reject_overflow_and_isize_max() {
    // 포인터 덧셈 랩어라운드는 겹침(true) 및 범위 초과(false)로 Fail-Closed 차단해야 한다.
    assert!(ranges_overlap(usize::MAX - 8, 16, 0, 16));
    assert!(ranges_overlap(0, 16, usize::MAX - 8, 16));
    assert!(!ffi_range_valid(usize::MAX - 8, 16));
    assert!(!ffi_range_valid(
        16,
        (isize::MAX as usize).saturating_add(1)
    ));
    assert!(ffi_range_valid(64, 128));
}

#[test]
#[allow(unsafe_code)]
fn codec_and_qa_ffi_roundtrip_and_pointer_guards() {
    unsafe {
        assert_eq!(wasm_ffi::wasm_crc32_ieee_u8(core::ptr::null(), 0, 0), 0);
        assert_eq!(wasm_ffi::wasm_crc32_ieee_u8(core::ptr::null(), 4, 0), 0);
        let vec_bytes = b"123456789";
        assert_eq!(
            wasm_ffi::wasm_crc32_ieee_u8(vec_bytes.as_ptr(), vec_bytes.len() as u32, 0),
            0xCBF4_3926
        );

        let scanlines = [0u8, 10, 20, 30, 40];
        let mut png_out = [0u8; 4];
        assert_eq!(
            wasm_ffi::wasm_png_unfilter_scanlines_u8(
                core::ptr::null(),
                png_out.as_mut_ptr(),
                1,
                1,
                4
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::wasm_png_unfilter_scanlines_u8(
                scanlines.as_ptr(),
                png_out.as_mut_ptr(),
                1,
                1,
                4
            ),
            4
        );
        assert_eq!(png_out, [10, 20, 30, 40]);

        let rgba = vec![128u8; 8 * 8 * 4];
        let mut metrics = [0.0f32; 3];
        assert_eq!(
            wasm_ffi::wasm_ycbcr_ssim_windowed_f32(
                rgba.as_ptr(),
                rgba.as_ptr(),
                8,
                8,
                metrics.as_mut_ptr()
            ),
            1
        );
        assert!((metrics[0] - 1.0).abs() < 1e-6);

        let mask = [0u8; 8 * 8];
        let mut out_xy = [0i32; 2];
        assert_eq!(
            wasm_ffi::wasm_tile_ssd_inpaint_match_rgba(
                rgba.as_ptr(),
                mask.as_ptr(),
                8,
                8,
                4,
                4,
                1,
                2,
                out_xy.as_mut_ptr()
            ),
            1
        );
        assert!(out_xy[0] >= 1 && out_xy[1] >= 1);
    }
}

#[test]
#[allow(unsafe_code)]
fn rcas_ffi_rejects_alias_and_sharpens_valid_tile() {
    let src = vec![96u8; 4 * 4 * 4];
    let mut dst = vec![0u8; src.len()];
    // SAFETY: 유효 길이 비중첩 버퍼 및 동일 버퍼 별칭 거부 테스트
    unsafe {
        assert_eq!(
            wasm_ffi::toonstudio_rcas_sharpen_tile_rgba(
                src.as_ptr(),
                src.as_ptr().cast_mut(),
                4,
                4,
                0.5
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_rcas_sharpen_tile_rgba(src.as_ptr(), dst.as_mut_ptr(), 4, 4, 0.75),
            16
        );
    }
    assert_eq!(dst, src);
}
