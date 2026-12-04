#![cfg(feature = "pro-raster-tools")]

use studio_wasm64_drawing_core::{
    apply_cube_lut_3d_in_place, apply_heal_clone_dabs_rgba,
    apply_liquify_displacement_field_rgba, apply_raster_adjustment_in_place,
    delaunay_triangulate_2d, dodge_burn_stroke_rgba_in_place, scan_flood_region_mask_euclidean,
    smudge_stroke_rgba_in_place, stabilize_stroke_samples_xyt, wasm_apply_cube_lut_3d_rgba,
    wasm_apply_raster_adjustment_rgba, wasm_delaunay_triangulate_2d, wasm_dodge_burn_stroke_rgba,
    wasm_drawing_tools_pro_capabilities, wasm_heal_clone_dabs_rgba, wasm_liquify_field_rgba,
    wasm_scan_flood_region_mask, wasm_smudge_stroke_rgba, wasm_stabilize_stroke_samples,
    DodgeBurnKernelMode, DodgeBurnStrokeConfig, DodgeBurnTonalRange, HealCloneDabSpec,
    LiquifyFieldApplySpec, RasterAdjustmentKind, SmudgeStrokeConfig, StabilizerKernelMode,
    RASTER_ADJUST_PARAM_LEN, WASM_DRAWING_TOOLS_PRO_CAPABILITIES,
};

#[test]
fn smudge_stroke_blends_and_supports_finger_painting() {
    let (w, h) = (32u32, 32u32);
    let mut rgba = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            rgba[i] = if x < 16 { 240 } else { 20 };
            rgba[i + 1] = 80;
            rgba[i + 2] = 120;
            rgba[i + 3] = 255;
        }
    }
    let pts = [[10.0_f32, 16.0], [22.0, 16.0]];
    let cfg = SmudgeStrokeConfig {
        radius_px: 6.0,
        strength: 0.65,
        hardness: -1.0,
        finger_rgba: [255, 220, 40, 255],
        finger_amount: 0.4,
        finger_decay: 0.2,
    };
    let dabs = smudge_stroke_rgba_in_place(&mut rgba, w, h, &pts, &cfg).expect("smudge ok");
    assert!(dabs > 0);
    let mid_right = ((16 * w + 19) * 4) as usize;
    assert!(rgba[mid_right] > 20, "smudge carried color across boundary");

    let params = [6.0_f32, 0.5, 0.4, 0.0, 0.18];
    let rc = unsafe {
        wasm_smudge_stroke_rgba(
            rgba.as_mut_ptr(),
            w,
            h,
            pts.as_ptr().cast::<f32>(),
            pts.len() as u32,
            0xFF00_80FF,
            params.as_ptr(),
        )
    };
    assert!(rc > 0);
}

#[test]
fn dodge_burn_sponge_and_glow_shift_preserve_alpha() {
    let (w, h) = (24u32, 24u32);
    let mut rgba = vec![0u8; (w * h * 4) as usize];
    for px in rgba.chunks_exact_mut(4) {
        px.copy_from_slice(&[120, 90, 160, 200]);
    }
    let pts = [[12.0_f32, 12.0], [14.0, 12.0]];
    let cfg = DodgeBurnStrokeConfig {
        radius_px: 5.0,
        hardness: 0.5,
        exposure: 60.0,
        mode: DodgeBurnKernelMode::Dodge,
        range: DodgeBurnTonalRange::Midtones,
        protect_tones: true,
        color_glow_shift: 0.5,
    };
    let dabs = dodge_burn_stroke_rgba_in_place(&mut rgba, w, h, &pts, &cfg).expect("dodge ok");
    assert!(dabs > 0);
    let center = ((12 * w + 12) * 4) as usize;
    assert!(rgba[center] > 120);
    assert_eq!(rgba[center + 3], 200);

    let params = [5.0_f32, 0.5, 50.0, 0.25];
    let rc = unsafe {
        wasm_dodge_burn_stroke_rgba(
            rgba.as_mut_ptr(),
            w,
            h,
            pts.as_ptr().cast::<f32>(),
            pts.len() as u32,
            1,
            1,
            1,
            params.as_ptr(),
        )
    };
    assert!(rc > 0);
}

#[test]
fn heal_clone_and_liquify_field_and_euclidean_flood_mask_work() {
    let (w, h) = (16u32, 16u32);
    let mut src = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            let v = if x < 8 { 40 } else { 200 };
            src[i..i + 4].copy_from_slice(&[v, v, v, 255]);
        }
    }
    let mut dst = src.clone();
    let dabs = [HealCloneDabSpec {
        src_x: 3.0,
        src_y: 8.0,
        dest_x: 12.0,
        dest_y: 8.0,
    }];
    let stamped = apply_heal_clone_dabs_rgba(
        &src, w, h, &mut dst, w, h, &dabs, 3.0, 0.7, 1.0, true, true,
    )
    .expect("heal ok");
    assert_eq!(stamped, 1);

    let raw_dabs = [3.0_f32, 8.0, 12.0, 8.0];
    let hc_rc = unsafe {
        wasm_heal_clone_dabs_rgba(
            src.as_ptr(),
            w,
            h,
            dst.as_mut_ptr(),
            w,
            h,
            raw_dabs.as_ptr(),
            1,
            3.0,
            0.7,
            1.0,
            0b11,
        )
    };
    assert_eq!(hc_rc, 1);

    let dx = vec![4.0_f32; 16];
    let dy = vec![0.0_f32; 16];
    let spec = LiquifyFieldApplySpec {
        field_origin_x: 6,
        field_origin_y: 6,
        field_width: 4,
        field_height: 4,
        region_origin_x: 0,
        region_origin_y: 0,
        canvas_width: w,
        canvas_height: h,
    };
    let mut liq_dst = src.clone();
    let liq_mod =
        apply_liquify_displacement_field_rgba(&src, &mut liq_dst, w, h, &dx, &dy, &spec).unwrap();
    assert_eq!(liq_mod, 16);

    let spec_arr = [6_i32, 6, 4, 4, 0, 0, w as i32, h as i32];
    let mut liq_ffi = src.clone();
    let liq_rc = unsafe {
        wasm_liquify_field_rgba(
            src.as_ptr(),
            liq_ffi.as_mut_ptr(),
            w,
            h,
            dx.as_ptr(),
            dy.as_ptr(),
            spec_arr.as_ptr(),
        )
    };
    assert_eq!(liq_rc, 16);
    assert_eq!(liq_dst, liq_ffi);

    let mut mask = vec![0u8; (w * h) as usize];
    let matched = scan_flood_region_mask_euclidean(&src, w, h, 2, 2, 10, &mut mask).unwrap();
    assert_eq!(matched, 8 * 16);
    let mut mask_ffi = vec![0u8; (w * h) as usize];
    let m_rc = unsafe {
        wasm_scan_flood_region_mask(src.as_ptr(), mask_ffi.as_mut_ptr(), w, h, 2, 2, 10)
    };
    assert_eq!(m_rc, 128);
    assert_eq!(mask, mask_ffi);
}

#[test]
fn raster_adjustments_cube_lut_stabilizer_and_delaunay_match_contracts() {
    assert_eq!(
        wasm_drawing_tools_pro_capabilities(),
        WASM_DRAWING_TOOLS_PRO_CAPABILITIES
    );

    let mut rgba = vec![
        200u8, 60, 40, 255, // red-ish
        40, 180, 70, 200, // green-ish
        120, 120, 120, 128, // neutral
        20, 30, 210, 255, // blue-ish
    ];
    let mut params = [0.0_f32; RASTER_ADJUST_PARAM_LEN];
    params[0] = 20.0;
    params[1] = 15.0;
    for code in 0..=8u32 {
        let mut copy = rgba.clone();
        let kind = RasterAdjustmentKind::from_u32(code).unwrap();
        let px = apply_raster_adjustment_in_place(&mut copy, 2, 2, kind, &params).unwrap();
        assert_eq!(px, 4);
        let mut copy_ffi = rgba.clone();
        let rc = unsafe {
            wasm_apply_raster_adjustment_rgba(copy_ffi.as_mut_ptr(), 2, 2, code, params.as_ptr())
        };
        assert_eq!(rc, 4);
        assert_eq!(copy, copy_ffi);
    }

    // Identity 2x2x2 3D LUT
    let mut lut = Vec::with_capacity(24);
    for b in 0..2 {
        for g in 0..2 {
            for r in 0..2 {
                lut.extend_from_slice(&[r as f32, g as f32, b as f32]);
            }
        }
    }
    let orig = rgba.clone();
    apply_cube_lut_3d_in_place(&mut rgba, 2, 2, &lut, 2, false).unwrap();
    assert_eq!(rgba, orig);
    let lut_rc =
        unsafe { wasm_apply_cube_lut_3d_rgba(rgba.as_mut_ptr(), 2, 2, lut.as_ptr(), 2, 0) };
    assert_eq!(lut_rc, 4);

    // Stabilizer preserves exact start and exact pen-up endpoint
    let samples = [
        [0.0_f64, 0.0, 0.0],
        [10.0, 4.0, 8.0],
        [20.0, -3.0, 16.0],
        [30.0, 2.0, 24.0],
        [40.0, 0.0, 32.0],
    ];
    let mut out_xy = [[0.0_f64; 2]; 5];
    stabilize_stroke_samples_xyt(&samples, StabilizerKernelMode::Spring, 0.75, &mut out_xy)
        .unwrap();
    assert_eq!(out_xy[0], [0.0, 0.0]);
    assert_eq!(out_xy[4], [40.0, 0.0]);
    let mut out_ffi = [0.0_f64; 10];
    let s_rc = unsafe {
        wasm_stabilize_stroke_samples(
            samples.as_ptr().cast::<f64>(),
            5,
            2,
            0.75,
            out_ffi.as_mut_ptr(),
        )
    };
    assert_eq!(s_rc, 5);

    // Delaunay 4 corners + center pin -> 4 triangles
    let pts = [
        [0.0_f64, 0.0],
        [1.0, 0.0],
        [1.0, 1.0],
        [0.0, 1.0],
        [0.5, 0.5],
    ];
    let tris = delaunay_triangulate_2d(&pts).unwrap();
    assert_eq!(tris.len(), 4);
    let need = unsafe {
        wasm_delaunay_triangulate_2d(pts.as_ptr().cast::<f64>(), 5, core::ptr::null_mut(), 0)
    };
    assert_eq!(need, 4);
    let mut tri_buf = [0u32; 12];
    let got = unsafe {
        wasm_delaunay_triangulate_2d(pts.as_ptr().cast::<f64>(), 5, tri_buf.as_mut_ptr(), 4)
    };
    assert_eq!(got, 4);
}
