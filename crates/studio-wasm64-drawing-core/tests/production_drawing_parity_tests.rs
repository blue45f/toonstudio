#![cfg(feature = "pro-raster-tools")]

use studio_wasm64_drawing_core::*;

#[test]
fn km38_blue_and_yellow_yields_vivid_subtractive_green_and_batch_matches_scalar() {
    let blue = [0u8, 71, 171, 255];
    let yellow = [255u8, 211, 0, 255];
    let mixed = mix_pigments_km38(blue, yellow, 0.5, 1.15, 0.90);
    assert!(
        mixed[1] > mixed[0] && mixed[1] > mixed[2],
        "expected green-dominant mix, got {mixed:?}"
    );
    assert_eq!(mixed[3], 255);

    let packed_a = u32::from_le_bytes(blue);
    let packed_b = u32::from_le_bytes(yellow);
    let ffi_packed = wasm_mix_pigments_km38_packed(packed_a, packed_b, 0.5, 1.15, 0.90);
    assert_eq!(ffi_packed.to_le_bytes(), mixed);

    let mut batch_out = [0u8; 8];
    let src_a = [0, 71, 171, 255, 220, 30, 40, 200];
    let src_b = [255, 211, 0, 255, 20, 120, 240, 100];
    let ratios = [0.5f32, 0.25f32];
    let rc = unsafe {
        wasm_mix_pigments_km38_batch(
            src_a.as_ptr(),
            src_b.as_ptr(),
            ratios.as_ptr(),
            2,
            1.15,
            0.90,
            batch_out.as_mut_ptr(),
        )
    };
    assert_eq!(rc, 2);
    assert_eq!(&batch_out[0..4], &mixed);
    let second = mix_pigments_km38([220, 30, 40, 200], [20, 120, 240, 100], 0.25, 1.15, 0.90);
    assert_eq!(&batch_out[4..8], &second);
}

#[test]
fn promoted_brush_csr_binner_and_9model_tile_rasterizer_work_and_guard_nan() {
    assert_eq!(
        wasm_production_wave5_capabilities(),
        WASM_PRODUCTION_WAVE5_CAPABILITIES
    );

    let mut dabs = vec![0.0f32; PROMOTED_DAB_STRIDE_F32 * 3];
    // Dab 0: wet-flow at (10, 10)
    dabs[0] = 10.0;
    dabs[1] = 10.0;
    dabs[2] = 6.0;
    dabs[3] = 0.8;
    dabs[4] = 0.9;
    dabs[5] = 1.0;
    dabs[7] = 2.0;
    dabs[9] = 0.7;
    dabs[10] = 0.2;
    dabs[11] = 0.5;
    dabs[12] = 0.9;
    dabs[13] = 1.0;
    dabs[14] = 7.0; // wet-flow
    dabs[20] = 16.0;
    // Dab 1: NaN dab -> safely skipped
    dabs[PROMOTED_DAB_STRIDE_F32] = f32::NAN;
    dabs[PROMOTED_DAB_STRIDE_F32 + 1] = 8.0;
    dabs[PROMOTED_DAB_STRIDE_F32 + 2] = 5.0;
    // Dab 2: bristle at (12, 12)
    let b2 = PROMOTED_DAB_STRIDE_F32 * 2;
    dabs[b2] = 12.0;
    dabs[b2 + 1] = 12.0;
    dabs[b2 + 2] = 5.0;
    dabs[b2 + 3] = 0.7;
    dabs[b2 + 4] = 0.85;
    dabs[b2 + 5] = 0.8;
    dabs[b2 + 7] = 2.0;
    dabs[b2 + 10] = 0.8;
    dabs[b2 + 11] = 0.2;
    dabs[b2 + 12] = 0.1;
    dabs[b2 + 13] = 1.0;
    dabs[b2 + 14] = 3.0; // bristle
    dabs[b2 + 15] = 12.0;
    dabs[b2 + 16] = 0.3;
    dabs[b2 + 17] = 0.2;

    let mut counts = [0u32; 16];
    let mut offsets = [0u32; 17];
    let mut refs = [0u32; 32];
    let mut dirty = [0u32; 16];
    let mut stats = [0u32; 3];
    let dirty_rc = unsafe {
        wasm_promoted_brush_bin_dabs(
            dabs.as_ptr(),
            3,
            4,
            4,
            counts.as_mut_ptr(),
            offsets.as_mut_ptr(),
            refs.as_mut_ptr(),
            32,
            dirty.as_mut_ptr(),
            stats.as_mut_ptr(),
        )
    };
    assert!(dirty_rc >= 1);
    assert_eq!(stats[2], 0); // zero overflow

    let mut stroke_tile = vec![0.0f32; PROMOTED_STROKE_TILE_F32_LEN];
    let mut wet_tile = vec![0.0f32; PROMOTED_WET_TILE_F32_LEN];
    let touched = unsafe {
        wasm_promoted_brush_raster_tile(
            0,
            0,
            dabs.as_ptr(),
            3,
            refs.as_ptr(),
            stats[0],
            offsets[0],
            offsets[1],
            stroke_tile.as_mut_ptr(),
            wet_tile.as_mut_ptr(),
        )
    };
    assert!(touched > 20);
    assert!(stroke_tile.iter().all(|v| v.is_finite()));
    assert!(wet_tile.iter().any(|&v| v > 0.0));
}

#[test]
fn soft_falloff_stamp_linear_tone_and_center_peak_hold() {
    let res = 33u32;
    let surf = (res + 2) as usize;
    let mut out_legacy = vec![0u8; surf * surf * 4];
    let mut out_linear = vec![0u8; surf * surf * 4];
    let rc1 = unsafe {
        wasm_rasterize_soft_falloff_stamp_rgba(
            2.4,
            res,
            1,
            0,
            0,
            0,
            out_legacy.as_mut_ptr(),
            out_legacy.len() as u32,
        )
    };
    let rc2 = unsafe {
        wasm_rasterize_soft_falloff_stamp_rgba(
            2.4,
            res,
            1,
            1,
            0x80ff_4020,
            1,
            out_linear.as_mut_ptr(),
            out_linear.len() as u32,
        )
    };
    assert_eq!(rc1 as usize, surf * surf);
    assert_eq!(rc2 as usize, surf * surf);
    let center_idx = ((surf / 2) * surf + (surf / 2)) * 4;
    assert_eq!(out_legacy[center_idx + 3], 255);
    assert_eq!(out_linear[center_idx], 0x20);
    assert_eq!(out_linear[center_idx + 1], 0x40);
    assert_eq!(out_linear[center_idx + 2], 0xff);
    assert_eq!(out_linear[center_idx + 3], 0x80);
    assert_eq!(out_legacy[3], 0); // 1px gutter stays transparent
}

#[test]
fn selection_fill_color_range_lasso_colortoalpha_alphalock_shrink_and_grabcut() {
    let w = 16u32;
    let h = 16u32;
    let n = (w * h) as usize;
    let mut rgba = vec![0u8; n * 4];
    for y in 0..h as usize {
        for x in 0..w as usize {
            let i = (y * w as usize + x) * 4;
            if (4..12).contains(&x) && (4..12).contains(&y) {
                rgba[i] = 220;
                rgba[i + 1] = 40;
                rgba[i + 2] = 50;
                rgba[i + 3] = 255;
            } else {
                rgba[i] = 250;
                rgba[i + 1] = 250;
                rgba[i + 2] = 250;
                rgba[i + 3] = 255;
            }
        }
    }

    // 1. Color range redmean
    let mut cr_mask = vec![0u8; n];
    let nz = unsafe {
        wasm_color_range_mask_redmean(
            rgba.as_ptr(),
            w,
            h,
            220.0,
            40.0,
            50.0,
            30.0,
            2,
            cr_mask.as_mut_ptr(),
        )
    };
    assert_eq!(nz, 64);

    // 2. Lasso scanline even-odd vs non-zero
    let poly = [2.0f32, 2.0, 14.0, 2.0, 14.0, 14.0, 2.0, 14.0];
    let mut lasso_mask = vec![0u8; n];
    let mut bounds = [0i32; 4];
    let covered = unsafe {
        wasm_rasterize_lasso_polygon_mask(
            poly.as_ptr(),
            4,
            w,
            h,
            0,
            lasso_mask.as_mut_ptr(),
            bounds.as_mut_ptr(),
        )
    };
    assert_eq!(covered, 144);
    assert_eq!(bounds, [2, 2, 13, 13]);

    // 3. Shrink selection inward flood onto the 8x8 red square
    let mut shrunk = vec![0u8; n];
    let mut shrink_stats = [0u32; 2];
    let packed_opts = 24u32 | (16u32 << 8) | (1u32 << 16) | (2u32 << 24);
    let sel_px = unsafe {
        wasm_shrink_selection_inward_mask(
            rgba.as_ptr(),
            lasso_mask.as_ptr(),
            std::ptr::null(),
            w,
            h,
            packed_opts,
            9,
            shrunk.as_mut_ptr(),
            shrink_stats.as_mut_ptr(),
        )
    };
    assert_eq!(sel_px, 64);

    // 4. Color-to-alpha removes white background cleanly
    let mut c2a = rgba.clone();
    let c2a_rc = unsafe {
        wasm_apply_color_to_alpha_rgba(c2a.as_mut_ptr(), w * h, 250.0, 250.0, 250.0, 100.0)
    };
    assert_eq!(c2a_rc as usize, n);
    assert_eq!(c2a[3], 0); // exterior white pixel became fully transparent
    assert!(c2a[(6 * 16 + 6) * 4 + 3] > 200); // red square remained opaque

    // 5. Alpha-lock preserves zero-alpha exterior
    let edited = vec![128u8; n * 4];
    let mut al_out = vec![0u8; n * 4];
    let changed = unsafe {
        wasm_apply_alpha_lock_rgba(
            c2a.as_ptr(),
            c2a.as_ptr(),
            edited.as_ptr(),
            al_out.as_mut_ptr(),
            w * h,
        )
    };
    assert_eq!(changed, 64);
    assert_eq!(al_out[3], 0);

    // 6. GrabCut 5-GMM + Potts segments the 8x8 foreground square
    let mut rgb = Vec::with_capacity(n * 3);
    for px in rgba.as_chunks::<4>().0 {
        rgb.extend_from_slice(&px[0..3]);
    }
    let mut labels = vec![0u8; n];
    let fg = unsafe {
        wasm_grabcut_potts_segment(rgb.as_ptr(), w, h, 2, 2, 12, 12, 3, 42, labels.as_mut_ptr())
    };
    assert_eq!(fg, 64);
}

#[test]
fn tonal_cielab_histogram_clarity_and_spatial_filters_execute_cleanly() {
    let w = 16u32;
    let h = 16u32;
    let n = (w * h) as usize;
    let mut rgba = vec![0u8; n * 4];
    for i in 0..n {
        rgba[i * 4] = ((i * 7) & 255) as u8;
        rgba[i * 4 + 1] = ((i * 13) & 255) as u8;
        rgba[i * 4 + 2] = ((i * 29) & 255) as u8;
        rgba[i * 4 + 3] = 255;
    }

    // 1. LUT256 invert test
    let mut lut = [0u8; 768];
    for c in 0..3 {
        for v in 0..256 {
            lut[c * 256 + v] = (255 - v) as u8;
        }
    }
    let mut inv = rgba.clone();
    assert_eq!(
        unsafe { wasm_apply_rgb_lut256_rgba(inv.as_mut_ptr(), w * h, lut.as_ptr(), 0) } as usize,
        n
    );
    assert_eq!(inv[0], 255 - rgba[0]);

    // 2. Clarity + Dehaze (op = 2)
    let mut clar = rgba.clone();
    let clar_params = [45.0f32, 25.0f32];
    assert_eq!(
        unsafe {
            wasm_apply_tonal_color_op_rgba(
                clar.as_mut_ptr(),
                w,
                h,
                2,
                clar_params.as_ptr(),
                clar_params.len() as u32,
            )
        } as usize,
        n
    );

    // 3. Spatial filters (Morphology=0..Clouds=5)
    let mut dst = vec![0u8; n * 4];
    let cloud_params = [16.0f32, 7.0, 50.0, 0.0];
    assert_eq!(
        unsafe {
            wasm_apply_spatial_pixel_filter_rgba(
                rgba.as_ptr(),
                dst.as_mut_ptr(),
                w,
                h,
                5,
                cloud_params.as_ptr(),
                4,
            )
        } as usize,
        n
    );

    // 4. Histogram 256
    let mut bins = [0u32; 256];
    let mut stats = [0.0f64; 6];
    let sampled = unsafe {
        wasm_compute_histogram_256(
            rgba.as_ptr(),
            w,
            h,
            0,
            1,
            bins.as_mut_ptr(),
            stats.as_mut_ptr(),
        )
    };
    assert_eq!(sampled as usize, n);
    assert_eq!(bins.iter().sum::<u32>() as usize, n);

    // 5. CIELAB roundtrip
    let mut laba = vec![0.0f32; n * 4];
    let mut back = vec![0u8; n * 4];
    assert_eq!(
        unsafe {
            wasm_cielab_batch_convert(rgba.as_ptr(), laba.as_mut_ptr().cast::<u8>(), w * h, 0)
        } as usize,
        n
    );
    assert_eq!(
        unsafe {
            wasm_cielab_batch_convert(laba.as_ptr().cast::<u8>(), back.as_mut_ptr(), w * h, 1)
        } as usize,
        n
    );
    for i in 0..16 {
        assert!((i32::from(rgba[i]) - i32::from(back[i])).abs() <= 2);
    }
}

#[test]
fn vector_smoothing_symmetry_distort_liquify_and_image_trace_quantizer_hold() {
    // 1. Curve smoothing preserves endpoints
    let pts = [
        0.0f64, 0.0, 2.0, 4.0, 4.0, -3.0, 6.0, 3.0, 8.0, 0.0, 10.0, 0.0,
    ];
    let mut smoothed = [0.0f64; 12];
    let rc = unsafe {
        wasm_smooth_polyline_around_anchor(pts.as_ptr(), 6, 2, 0.75, 10.0, smoothed.as_mut_ptr())
    };
    assert_eq!(rc, 6);
    assert_eq!(smoothed[0], 0.0);
    assert_eq!(smoothed[10], 10.0);

    // 2. Dihedral D_6 with mirror + primary -> 12 arms
    let stroke = [12.0f64, 4.0, 18.0, 8.0];
    let mut sym_out = vec![0.0f64; 2 * 12 * 2];
    let total_pts = unsafe {
        wasm_expand_dihedral_symmetry_points(
            stroke.as_ptr(),
            2,
            0.0,
            0.0,
            6,
            3,
            sym_out.as_mut_ptr(),
            24,
        )
    };
    assert_eq!(total_pts, 24);

    // 3. Geometric distort twirl
    let src = vec![180u8; 16 * 16 * 4];
    let mut dist_out = vec![0u8; 16 * 16 * 4];
    assert_eq!(
        unsafe {
            wasm_apply_geometric_distort_rgba(
                src.as_ptr(),
                dist_out.as_mut_ptr(),
                16,
                16,
                0,
                45.0,
                12.0,
            )
        },
        256
    );

    // 4. Mesh liquify points
    let mesh = [5.0f64, 5.0, 50.0, 50.0];
    let params = [6.0f64, 6.0, 4.0, 4.0, 10.0, 0.8];
    let mut mesh_out = [0.0f64; 4];
    assert_eq!(
        unsafe {
            wasm_apply_mesh_liquify_points(
                mesh.as_ptr(),
                2,
                params.as_ptr(),
                0,
                mesh_out.as_mut_ptr(),
            )
        },
        2
    );
    assert!(mesh_out[0] > 5.0);
    assert_eq!(mesh_out[2], 50.0); // outside radius unchanged

    // 5. Image trace quantizer + FFI overlap negative test
    let mut trace_img = vec![0u8; 8 * 8 * 4];
    for p in 0..64 {
        let off = p * 4;
        if p < 32 {
            trace_img[off] = 20;
            trace_img[off + 1] = 30;
            trace_img[off + 2] = 220;
            trace_img[off + 3] = 255;
        } else {
            trace_img[off] = 240;
            trace_img[off + 1] = 180;
            trace_img[off + 2] = 10;
            trace_img[off + 3] = 255;
        }
    }
    let mut masks = vec![0u8; 64 * 4];
    let mut meta = [0u32; 16];
    let layers = unsafe {
        wasm_quantize_image_trace_layers(
            trace_img.as_ptr(),
            8,
            8,
            4,
            8 << 1,
            200.0,
            masks.as_mut_ptr(),
            4,
            meta.as_mut_ptr(),
        )
    };
    assert_eq!(layers, 2);
    assert_eq!(meta[3] + meta[7], 64);

    // Aliasing / overlap guard must reject with FFI_ERR_NULL_OR_ALIAS (-1)
    let alias_err = unsafe {
        wasm_apply_geometric_distort_rgba(
            dist_out.as_ptr(),
            dist_out.as_mut_ptr(),
            16,
            16,
            0,
            20.0,
            10.0,
        )
    };
    assert_eq!(alias_err, -1);
}
