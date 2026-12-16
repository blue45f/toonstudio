//! 내추럴 미디어(딥펜·유화 임파스토·Linked-Ink) 및 습식 매체·픽셀 QA 커널 & FFI 통합 검증.

#![cfg(feature = "pro-raster-tools")]

use studio_wasm64_drawing_core::{
    apply_cross_media_rgba, apply_impasto_sobel_relief_rgba, composite_dual_brush_f32,
    compute_impasto_relief_normals, deposit_impasto_bristle_ridge, deposit_impasto_oil_window,
    evaluate_dip_pen_railroading_profile, evaluate_linked_ink_barycentric_batch,
    generate_dual_brush_texture_tile, project_world_points_screen_batch, push_impasto_oil_window,
    sample_dip_pen_cross_section_lut, scan_and_seal_pinhole_bleed_rgba,
    scrape_impasto_palette_knife, simulate_capillary_soak_rgba, step_dip_pen_nib_flex_batch,
    step_impasto_bingham_leveling, wasm_apply_cross_media_rgba,
    wasm_apply_impasto_sobel_relief_rgba, wasm_composite_dual_brush_f32,
    wasm_deposit_impasto_bristle_ridge, wasm_dip_pen_nib_flex_batch, wasm_dip_pen_railroad_lut,
    wasm_generate_dual_brush_texture_tile, wasm_impasto_bingham_and_normals,
    wasm_impasto_oil_deposit_and_push, wasm_linked_ink_barycentric_eval,
    wasm_natural_media_qa_capabilities, wasm_project_world_points_screen,
    wasm_scan_and_seal_pinhole_bleed_rgba, wasm_simulate_capillary_soak_rgba, DipPenNibSpec,
    PINHOLE_BLEED_RECORD_STRIDE, PINHOLE_BLEED_SUMMARY_LEN, WASM_NATURAL_MEDIA_QA_CAPABILITIES,
};

#[test]
fn dip_pen_flex_and_railroading_match_expected_physics() {
    let g_pen = DipPenNibSpec {
        stiffness: 180.0,
        damping: 0.65,
        threshold: 0.04,
        gap_max: 6.5,
        width_gain: 1.15,
        base_width: 0.55,
        aspect: 0.92,
    };
    let mut state = [0.0_f32, 0.0_f32];
    let pressures = [0.15_f32, 0.55, 0.92, 0.95];
    let dts = [8.0_f32, 8.0, 8.0, 8.0];
    let mut out = [0.0_f32; 16];
    let done = step_dip_pen_nib_flex_batch(&mut state, &pressures, &dts, &g_pen, &mut out).unwrap();
    assert_eq!(done, 4);
    assert!(out[13] > out[1]);
    assert!(state[0] > 2.5);

    let intact = evaluate_dip_pen_railroading_profile(1.2, 6.5, 0.72, 0.0);
    assert_eq!(intact[0], 0.0);
    let split = evaluate_dip_pen_railroading_profile(6.3, 6.5, 0.72, 0.0);
    assert!(split[0] > 0.7);
    assert!(split[3] < intact[3]);

    let mut lut = [0.0_f32; 33];
    sample_dip_pen_cross_section_lut(6.3, 6.5, 0.72, &mut lut).unwrap();
    assert!((lut[0] - lut[32]).abs() < 1e-5);
}

#[test]
fn impasto_oil_conserves_volume_under_push_scrape_and_bingham() {
    let (w, h) = (24u32, 24u32);
    let n = (w * h) as usize;
    let base = vec![0.1_f32; n];
    let mut height = base.clone();
    let mut wet = vec![0.0_f32; n];
    let mut cr = vec![0.0_f32; n];
    let mut cg = vec![0.0_f32; n];
    let mut cb = vec![0.0_f32; n];

    let mut dep = vec![0.0_f32; n];
    for y in 8..16usize {
        for x in 8..16usize {
            dep[y * 24 + x] = 0.85;
        }
    }
    deposit_impasto_oil_window(
        w,
        h,
        &mut height,
        &base,
        &mut wet,
        &mut cr,
        &mut cg,
        &mut cb,
        &dep,
        [0.85, 0.25, 0.15],
        0.55,
    )
    .unwrap();

    let vol_before: f64 = height
        .iter()
        .zip(&base)
        .map(|(&hh, &bb)| f64::from(hh - bb))
        .sum();

    let amount = vec![0.5_f32; n];
    let dir_x = vec![1_i8; n];
    let dir_y = vec![0_i8; n];
    push_impasto_oil_window(
        w,
        h,
        &mut height,
        &base,
        &mut wet,
        &mut cr,
        &mut cg,
        &mut cb,
        &amount,
        &dir_x,
        &dir_y,
        0.55,
    )
    .unwrap();

    scrape_impasto_palette_knife(
        w,
        h,
        &mut height,
        &base,
        &mut wet,
        &mut cr,
        &mut cg,
        &mut cb,
        &[12.0, 12.0, 6.0, 0.3, 0.72, 0.55, 0.45],
    )
    .unwrap();

    let vol_after_scrape: f64 = height
        .iter()
        .zip(&base)
        .map(|(&hh, &bb)| f64::from((hh - bb).max(0.0)))
        .sum();
    assert!((vol_before - vol_after_scrape).abs() < 1e-2);

    let moved = step_impasto_bingham_leveling(
        w,
        h,
        &mut height,
        &base,
        &mut wet,
        &mut cr,
        &mut cg,
        &mut cb,
        0.35,
        0.05,
        2000.0,
        16.0,
    )
    .unwrap();
    assert!(moved > 0.0);

    let mut normals = vec![0.0_f32; n * 3];
    compute_impasto_relief_normals(w, h, &height, 2.0, &mut normals).unwrap();
    for tri in normals.as_chunks::<3>().0 {
        let len = (tri[0] * tri[0] + tri[1] * tri[1] + tri[2] * tri[2]).sqrt();
        assert!((len - 1.0).abs() < 1e-4);
    }
}

#[test]
fn linked_ink_barycentric_detects_hidden_line_occlusion_and_computes_bri() {
    let yaw = 22.0_f64.to_radians();
    let r = 4.2_f64;
    let cam16 = [
        yaw.sin() * r,
        1.45,
        yaw.cos() * r,
        0.0,
        1.2,
        0.0,
        0.0,
        1.0,
        0.0,
        38.0,
        1920.0,
        1080.0,
        0.1,
        200.0,
        1.2,
        0.0005,
    ];
    let tris = [
        -0.35, 1.55, 0.2, 0.35, 1.55, 0.2, 0.0, 1.05, 0.28, -0.28, 1.48, -0.35, 0.28, 1.48, -0.35,
        0.0, 1.12, -0.32,
    ];
    let anchors = [
        0.0, 0.33, 0.33, 0.0004, 0.0, 0.0, 0.0, -1.0, 1.0, 0.33, 0.33, 0.0004, 0.0, 0.0, 0.0, 1.0,
    ];
    let mut samples = [0.0_f64; 14];
    let mut summary = [0.0_f64; 8];
    let cnt =
        evaluate_linked_ink_barycentric_batch(&tris, &anchors, &cam16, &mut samples, &mut summary)
            .unwrap();
    assert_eq!(cnt, 2);
    assert_eq!(summary[4] as usize, 1);
    assert_eq!(summary[5] as usize, 1);
    assert!(summary[6] > 10.0 && summary[6] < 95.0);

    let mut proj = [0.0_f64; 4];
    project_world_points_screen_batch(&[0.0, 1.3, 0.2], &cam16[..14], &mut proj).unwrap();
    assert!(proj[0] > 400.0 && proj[0] < 1520.0);
}

#[test]
fn dual_brush_soak_impasto_and_cross_media_run_cleanly() {
    for kind in 0..6u32 {
        let mut tile = vec![0.0_f32; 32 * 32];
        generate_dual_brush_texture_tile(kind, 32, 1337, &mut tile).unwrap();
        assert!(tile.iter().all(|&v| (0.0..=1.0).contains(&v)));
    }

    let mut tile = vec![0.0_f32; 32 * 32];
    generate_dual_brush_texture_tile(0, 32, 99, &mut tile).unwrap();
    let base_mask = vec![0.75_f32; 16 * 16];
    let mut out_mask = vec![0.0_f32; 16 * 16];
    composite_dual_brush_f32(&base_mask, &tile, 32, 16, 16, 2, 0.65, 1.0, &mut out_mask).unwrap();
    assert!(out_mask.iter().any(|&v| (v - 0.75).abs() > 1e-3));

    let (w, h) = (24u32, 24u32);
    let px = (w * h) as usize;
    let mut src_rgba = [248u8, 244, 236, 255].repeat(px);
    for y in 8..16usize {
        for x in 8..16usize {
            let off = (y * 24 + x) * 4;
            src_rgba[off..off + 4].copy_from_slice(&[36, 98, 182, 255]);
        }
    }
    let paper_h: Vec<f32> = (0..px).map(|i| ((i * 37) % 100) as f32 / 100.0).collect();
    let mut soak_rgba = vec![0u8; px * 4];
    let mut soak_wet = vec![0.0_f32; px];
    let soak_m = simulate_capillary_soak_rgba(
        &src_rgba,
        &paper_h,
        None,
        w,
        h,
        3,
        &[248.0, 244.0, 236.0, 0.75, 0.7, 0.8, 0.45],
        &mut soak_rgba,
        &mut soak_wet,
    )
    .unwrap();
    assert!(soak_m[0] > 0.0);

    let mut ridge_rgba = vec![245u8; px * 4];
    let mut hf = vec![0.0_f32; px];
    let touched = deposit_impasto_bristle_ridge(
        &mut ridge_rgba,
        &mut hf,
        w,
        h,
        &[
            4.0, 12.0, 20.0, 12.0, 4.0, 210.0, 72.0, 48.0, 0.95, 7.0, 0.94,
        ],
    )
    .unwrap();
    assert!(touched > 20);

    let mut lit_rgba = vec![0u8; px * 4];
    let lit_m = apply_impasto_sobel_relief_rgba(
        &ridge_rgba,
        &hf,
        &hf,
        w,
        h,
        &[35.0, 38.0, 1.1, 0.75, 0.8],
        &mut lit_rgba,
    )
    .unwrap();
    assert!(lit_m[0] > 10.0);

    let wax_mask: Vec<f32> = (0..px)
        .map(|i| if i % 24 < 12 { 0.92 } else { 0.0 })
        .collect();
    let mut cross_rgba = vec![0u8; px * 4];
    let cross_m = apply_cross_media_rgba(
        0,
        &[248u8, 244, 236, 255].repeat(px),
        &paper_h,
        Some(&wax_mask),
        None,
        None,
        w,
        h,
        &[248.0, 244.0, 236.0, 38.0, 108.0, 178.0, 0.75, 0.95, 3.0],
        &mut cross_rgba,
    )
    .unwrap();
    assert!(cross_m[3] > 0.6);
}

#[test]
fn pinhole_bleed_scanner_and_ffi_guardrails_work_end_to_end() {
    let (w, h) = (48u32, 48u32);
    let px = (w * h) as usize;
    let mut lineart = vec![0u8; px * 4];
    let mut flat = vec![0u8; px * 4];

    for y in 10..=36usize {
        for x in 10..=36usize {
            let border = y <= 11 || y >= 35 || x <= 11 || x >= 35;
            let off = (y * 48 + x) * 4;
            if border {
                lineart[off..off + 4].copy_from_slice(&[20, 20, 24, 255]);
            } else {
                flat[off..off + 4].copy_from_slice(&[64, 92, 168, 255]);
            }
        }
    }
    for y in 20..22usize {
        for x in 20..22usize {
            let off = (y * 48 + x) * 4;
            flat[off..off + 4].copy_from_slice(&[0, 0, 0, 0]);
        }
    }
    for x in 37..40usize {
        let off = (22 * 48 + x) * 4;
        flat[off..off + 4].copy_from_slice(&[64, 92, 168, 255]);
    }

    let opts = [96.0_f32, 0.78, 16.0, 0.97, 1.0, 24.0, 1.0, 8.0, 2.0];
    let mut defect_map = vec![0i32; px];
    let mut records = vec![0.0_f32; 16 * PINHOLE_BLEED_RECORD_STRIDE];
    let mut sealed_rgba = vec![0u8; px * 4];
    let summary = scan_and_seal_pinhole_bleed_rgba(
        true,
        &lineart,
        &flat,
        w,
        h,
        &opts,
        &mut defect_map,
        &mut records,
        Some(&mut sealed_rgba),
    )
    .unwrap();
    assert_eq!(summary[2], 1);
    assert_eq!(summary[3], 1);
    assert_eq!(summary[7], 4);
    assert_eq!(summary[9], 3);

    assert_eq!(
        wasm_natural_media_qa_capabilities(),
        WASM_NATURAL_MEDIA_QA_CAPABILITIES
    );
    unsafe {
        assert!(
            wasm_dip_pen_nib_flex_batch(
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                2,
                std::ptr::null(),
                std::ptr::null_mut(),
            ) < 0
        );
        assert!(
            wasm_dip_pen_railroad_lut(
                1.0,
                5.0,
                0.7,
                0.0,
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) < 0
        );
        assert!(
            wasm_impasto_oil_deposit_and_push(
                0,
                4,
                4,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
            ) < 0
        );
        assert!(
            wasm_impasto_bingham_and_normals(
                0,
                4,
                4,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null_mut(),
            ) < 0
        );
        assert!(
            wasm_project_world_points_screen(
                std::ptr::null(),
                1,
                std::ptr::null(),
                std::ptr::null_mut(),
            ) < 0
        );
        assert!(
            wasm_linked_ink_barycentric_eval(
                std::ptr::null(),
                1,
                std::ptr::null(),
                1,
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) < 0
        );
        assert!(wasm_generate_dual_brush_texture_tile(0, 32, 1, std::ptr::null_mut()) < 0);
        assert!(
            wasm_composite_dual_brush_f32(
                std::ptr::null(),
                std::ptr::null(),
                32,
                8,
                8,
                0,
                0.5,
                1.0,
                std::ptr::null_mut(),
            ) < 0
        );
        assert!(
            wasm_simulate_capillary_soak_rgba(
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                8,
                8,
                2,
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) < 0
        );
        assert!(
            wasm_deposit_impasto_bristle_ridge(
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                8,
                8,
                std::ptr::null(),
            ) < 0
        );
        assert!(
            wasm_apply_impasto_sobel_relief_rgba(
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                8,
                8,
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) < 0
        );
        assert!(
            wasm_apply_cross_media_rgba(
                0,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                8,
                8,
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) < 0
        );

        let mut f_map = vec![0i32; px];
        let mut f_rec = vec![0.0_f32; 8 * PINHOLE_BLEED_RECORD_STRIDE];
        let mut f_sum = [0u32; PINHOLE_BLEED_SUMMARY_LEN];
        let rc = wasm_scan_and_seal_pinhole_bleed_rgba(
            0,
            lineart.as_ptr(),
            flat.as_ptr(),
            w,
            h,
            opts.as_ptr(),
            f_map.as_mut_ptr(),
            f_rec.as_mut_ptr(),
            8,
            std::ptr::null_mut(),
            f_sum.as_mut_ptr(),
        );
        assert_eq!(rc, 2);
        assert_eq!(f_sum[2], 1);
        assert_eq!(f_sum[3], 1);
    }
}
