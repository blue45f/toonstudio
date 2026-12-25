//! `lt_fused_pipeline.rs` 단위 테스트.

use super::*;

#[test]
fn blur_ridge_occlusion_and_fused_render_smoke() {
    let (w, h) = (7usize, 5usize);
    assert!(box_blur_f32(&vec![0.42_f32; w * h], w, h, 2)
        .iter()
        .all(|&v| (v - 0.42_f32).abs() < 1e-6));
    let (mut rgba, mut lum) = (vec![255_u8; w * h * 4], vec![0.8_f32; w * h]);
    for y in 0..h {
        rgba[(y * w) * 4 + 3] = 0;
        lum[y * w] = 0.0;
    }
    assert!((alpha_weighted_box_blur_f32(&lum, &rgba, w, h, 1)[2 * w + 1] - 0.8_f32).abs() < 1e-5);

    let (rw, rh) = (8usize, 6usize);
    let (mut field, mut rdepth, rrgba) = (
        vec![0.1_f32; rw * rh],
        vec![0.8_f32; rw * rh],
        vec![255_u8; rw * rh * 4],
    );
    for y in 0..rh {
        for x in 0..4 {
            field[y * rw + x] = 0.9;
            rdepth[y * rw + x] = 0.2;
        }
    }
    let (mut mag, mut ridge) = extract_lt_ridge_field(rw, rh, &field, &rrgba, 0.05, false);
    let mut occ = vec![0_u8; rw * rh];
    for y in 0..rh {
        occ[y * rw + 4] = 255;
    }
    let mut vis = [1.0_f32; 256];
    vis[255] = 0.0;
    relocate_lt_occluded_ridges(rw, rh, &mut mag, &mut ridge, &rdepth, &occ, &vis);
    assert_eq!((ridge[3 * rw + 4], ridge[3 * rw + 3]), (0, 1));

    let (fw, fh) = (16usize, 14usize);
    let (mut frgba, mut flum, mut fdepth, mut fnorm) = (
        vec![255_u8; fw * fh * 4],
        vec![0.2_f32; fw * fh],
        vec![0.85_f32; fw * fh],
        vec![128_u8; fw * fh * 4],
    );
    for y in 0..fh {
        for x in 0..fw {
            let (i, o) = (y * fw + x, (y * fw + x) * 4);
            if x < 2 || x >= fw - 2 {
                frgba[o + 3] = 0;
            }
            if x >= 8 {
                flum[i] = 0.85;
                fdepth[i] = 0.25;
            } else if (x + y) % 2 == 0 {
                flum[i] = 0.35;
            }
            fnorm[o] = if y < 7 { 128 } else { 245 };
            fnorm[o + 2] = if y < 7 { 255 } else { 130 };
            fnorm[o + 3] = 255;
        }
    }
    let params = [
        2.0, 1.0, 0.75, 1.0, 1.0, 0.5, 0.8, 35.0, 0.6, 0.0, 0.5, 50.5, 3.5, 1.0, 20.0,
    ];
    let flags = LT_FUSED_FLAG_MASKED
        | LT_FUSED_FLAG_SCALE_AWARE_ACCURACY
        | LT_FUSED_FLAG_DEPTH_ENABLED
        | LT_FUSED_FLAG_HIDDEN_LINE_REMOVAL
        | LT_FUSED_FLAG_INTERIOR_SUPPRESSION
        | LT_FUSED_FLAG_TEXTURE_LINE_ENABLED
        | LT_FUSED_FLAG_HAS_DEPTH_PROJECTION
        | LT_FUSED_FLAG_ORTHO_PROJECTION
        | LT_FUSED_FLAG_HAS_DISTANCE_WIDTH;
    let cfg = LtFusedLineConfig::from_ffi_params(fw, fh, &params, flags).expect("cfg ok");
    let (mut out_main, mut out_tex) = (vec![0_u8; fw * fh], vec![0_u8; fw * fh]);
    let active = render_lt_fused_line_responses(
        fw,
        fh,
        &frgba,
        &flum,
        Some(&fdepth),
        Some(&fnorm),
        None,
        &cfg,
        &mut out_main,
        Some(&mut out_tex),
    )
    .expect("fused render ok");
    assert!(active > 0 && out_main.iter().any(|&v| v > 0));
}
