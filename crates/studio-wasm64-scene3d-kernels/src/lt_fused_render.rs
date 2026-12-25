//! 융합 LT 재질선 스테이지와 단일 호출 선 반응 렌더링.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::lt_canonical_stages::{
    build_lt_outline_proximity, extract_lt_depth_edge_channels, extract_lt_normal_edges,
    round_unit_u8, stroke_lt_const_into, LT_DEPTH_EDGE_MAX_PIXELS,
};
use crate::lt_fused_pipeline::{
    alpha_gradient, alpha_weighted_box_blur_f32, box_blur_f32, extract_lt_ridge_field,
    relocate_lt_occluded_ridges, smooth_response, stroke_lt_outline_variable,
    stroke_uniform_or_scaled, LtFusedLineConfig, ALPHA_EDGE_FLOOR, LT_FUSED_FLAG_DEPTH_ENABLED,
    LT_FUSED_FLAG_DEPTH_OUTLINE_ONLY, LT_FUSED_FLAG_HAS_DEPTH_PROJECTION,
    LT_FUSED_FLAG_HAS_DISTANCE_WIDTH, LT_FUSED_FLAG_HIDDEN_LINE_REMOVAL,
    LT_FUSED_FLAG_INTERIOR_SUPPRESSION, LT_FUSED_FLAG_MASKED, LT_FUSED_FLAG_ORTHO_PROJECTION,
    LT_FUSED_FLAG_SCALE_AWARE_ACCURACY, LT_FUSED_FLAG_TEXTURE_LINE_ENABLED,
};
use crate::round_js_f64;
use crate::scalar_clamp_sort::clamp_f64;
use crate::simd_math::sqrt_f64;
use crate::{clamp01_f64, round_clamp_u8_f64, Scene3dKernelError};

#[allow(clippy::too_many_arguments)]
fn render_texture_line_stage(
    width: usize,
    height: usize,
    rgba: &[u8],
    luminance: &[f32],
    main_thin: &[u8],
    blurred_edge_field: Option<&[f32]>,
    smoothing_radius: usize,
    width_scale: f64,
    all_opaque: bool,
    suppression_active: bool,
    occ_slice: Option<&[u8]>,
    visibility_by_byte: &[f32; 256],
    cfg: &LtFusedLineConfig,
    tex_out: &mut [u8],
) -> Result<(), Scene3dKernelError> {
    let (p, pixels, masked) = (&cfg.params, width * height, cfg.has(LT_FUSED_FLAG_MASKED));
    let tex_radius = if p[5] > 0.66 { 2 } else { 1 };
    let owned_avg = if tex_radius == smoothing_radius && blurred_edge_field.is_some() {
        None
    } else if masked {
        Some(alpha_weighted_box_blur_f32(
            luminance, rgba, width, height, tex_radius,
        ))
    } else {
        Some(box_blur_f32(luminance, width, height, tex_radius))
    };
    let local_avg = owned_avg
        .as_deref()
        .or(blurred_edge_field)
        .unwrap_or(luminance);
    let interior_factor = if suppression_active { 1.0 - p[8] } else { 1.0 };

    let mut separation = vec![0_u8; pixels];
    stroke_uniform_or_scaled(
        main_thin,
        width,
        height,
        clamp_f64(p[0] + 2.0, 3.0, 8.0),
        width_scale,
        true,
        true,
        &mut separation,
    )?;

    let tex_threshold = 0.012 + (p[7] / 180.0) * 0.2 + p[5] * 0.025 + (1.0 - p[2]) * 0.035;
    let tex_softness = 0.08 + p[5] * 0.08;
    let width2 = (p[0] - 2.0).max(1.0);
    let mut tex_thin_owned = (width_scale != 1.0 || width2 > 1.0).then(|| vec![0_u8; pixels]);
    let tex_dst: &mut [u8] = match tex_thin_owned.as_deref_mut() {
        Some(buf) => buf,
        None => {
            tex_out.fill(0);
            tex_out
        }
    };
    let (last_x, last_y) = (width - 1, height - 1);

    for y in 0..height {
        let (r0, r1, r2) = (
            y.saturating_sub(1) * width,
            y * width,
            (y + 1).min(last_y) * width,
        );
        for x in 0..width {
            let idx = r1 + x;
            if !all_opaque && rgba[idx * 4 + 3] == 0 {
                continue;
            }
            let center = f64::from(luminance[idx]);
            let residual = (center - f64::from(local_avg[idx])).abs() * 3.0;
            let (xm, xp) = (x.saturating_sub(1), (x + 1).min(last_x));
            let nb = |ni: usize| {
                if masked && rgba[ni * 4 + 3] == 0 {
                    center
                } else {
                    f64::from(luminance[ni])
                }
            };
            let laplacian =
                (center * 4.0 - nb(r1 + xm) - nb(r1 + xp) - nb(r0 + x) - nb(r2 + x)).abs();
            let hf = clamp01_f64(residual.max(laplacian * 0.5));
            if hf <= tex_threshold {
                continue;
            }
            let mut intensity = smooth_response(hf, tex_threshold, tex_softness)
                * (1.0 - (f64::from(separation[idx]) / 255.0) * 0.85)
                * p[6]
                * p[1]
                * interior_factor;
            if let Some(occ) = occ_slice {
                intensity *= f64::from(visibility_by_byte[usize::from(occ[idx])]);
            }
            tex_dst[idx] = round_unit_u8(intensity);
        }
    }
    if let Some(tex_thin) = tex_thin_owned.as_deref() {
        stroke_uniform_or_scaled(
            tex_thin,
            width,
            height,
            width2,
            width_scale,
            false,
            true,
            tex_out,
        )?;
    }
    Ok(())
}

/// 단일 호출 융합 정본 LT 선 반응(주선 + 선택적 재질선) 렌더링.
#[allow(clippy::too_many_arguments)]
pub fn render_lt_fused_line_responses(
    width: usize,
    height: usize,
    rgba: &[u8],
    luminance: &[f32],
    depth: Option<&[f32]>,
    normal_rgba: Option<&[u8]>,
    outline_widths: Option<&[f32]>,
    cfg: &LtFusedLineConfig,
    out_main: &mut [u8],
    out_texture: Option<&mut [u8]>,
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 || cfg.full_width == 0 || cfg.full_height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if pixels > LT_DEPTH_EDGE_MAX_PIXELS {
        return Err(Scene3dKernelError::BudgetExceeded);
    }
    let rgba_bytes = pixels
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if rgba.len() != rgba_bytes
        || luminance.len() != pixels
        || out_main.len() != pixels
        || depth.is_some_and(|d| d.len() != pixels)
        || normal_rgba.is_some_and(|n| n.len() != rgba_bytes)
        || outline_widths.is_some_and(|w| w.len() != pixels)
        || out_texture.as_deref().is_some_and(|t| t.len() != pixels)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let p = &cfg.params;
    let (masked, depth_en) = (
        cfg.has(LT_FUSED_FLAG_MASKED),
        cfg.has(LT_FUSED_FLAG_DEPTH_ENABLED),
    );
    let (outline_only, hidden_rem) = (
        cfg.has(LT_FUSED_FLAG_DEPTH_OUTLINE_ONLY),
        cfg.has(LT_FUSED_FLAG_HIDDEN_LINE_REMOVAL),
    );
    let has_dist_cfg = cfg.has(LT_FUSED_FLAG_HAS_DISTANCE_WIDTH);
    let has_distance_width = has_dist_cfg || outline_widths.is_some();
    let suppression_active = cfg.has(LT_FUSED_FLAG_INTERIOR_SUPPRESSION) && p[8] > 0.0;
    let render_texture =
        cfg.has(LT_FUSED_FLAG_TEXTURE_LINE_ENABLED) && p[6] > 0.0 && out_texture.is_some();
    let width_scale = if p[9] > 0.0 {
        cfg.full_height as f64 / p[9]
    } else {
        1.0
    };
    let active_depth = if depth_en || has_distance_width || suppression_active {
        depth
    } else {
        None
    };
    let ortho_offset = (cfg.has(LT_FUSED_FLAG_HAS_DEPTH_PROJECTION)
        && cfg.has(LT_FUSED_FLAG_ORTHO_PROJECTION))
    .then(|| p[10] / (p[11] - p[10]));
    // 스크래치 Vec 할당 전에 깊이/오르토/크리즈/선폭 입력을 선검증해 drop-glue 분기를 줄인다.
    if let Some(off) = ortho_offset {
        if !off.is_finite() || off < 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    if let Some(d) = active_depth {
        for &s in d {
            if !s.is_finite() || s < 0.0 || s > 1.0 {
                return Err(Scene3dKernelError::InvalidParameter);
            }
        }
    }
    if depth_en
        && !outline_only
        && normal_rgba.is_some()
        && depth.is_some()
        && (!p[7].is_finite() || p[7] < 0.0 || p[7] > 180.0)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if width_scale == 1.0 && (!p[0].is_finite() || p[0] < 0.25 || p[0] > 16.0) {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let mut all_opaque = !masked;
    if all_opaque {
        let mut idx = 3usize;
        while idx < rgba_bytes {
            if rgba[idx] != 255 {
                all_opaque = false;
                break;
            }
            idx += 4;
        }
    }

    let smoothing_radius = round_js_f64(p[5] * 2.0).max(0.0) as usize;
    let blurred_edge_field = (smoothing_radius >= 1).then(|| {
        if masked {
            alpha_weighted_box_blur_f32(luminance, rgba, width, height, smoothing_radius)
        } else {
            box_blur_f32(luminance, width, height, smoothing_radius)
        }
    });
    let edge_field = blurred_edge_field.as_deref().unwrap_or(luminance);

    let scale_factor = if cfg.has(LT_FUSED_FLAG_SCALE_AWARE_ACCURACY) {
        clamp_f64(
            sqrt_f64(640.0 / (cfg.full_width.max(cfg.full_height) as f64)),
            0.65,
            1.35,
        )
    } else {
        1.0
    };
    let (threshold, softness) = ((0.16 - p[2] * 0.12) * scale_factor, 0.22 - p[2] * 0.1);
    let depth_threshold = threshold * 0.5;

    let include_creases = depth_en && !outline_only && normal_rgba.is_none();

    let (mut depth_contour, mut depth_crease, mut depth_occluded) = (None, None, None);
    if let Some(d) = active_depth {
        let (mut c, mut cr, mut occ) = (
            vec![0_u8; pixels],
            include_creases.then(|| vec![0_u8; pixels]),
            hidden_rem.then(|| vec![0_u8; pixels]),
        );
        extract_lt_depth_edge_channels(
            width,
            height,
            d,
            ortho_offset,
            include_creases,
            &mut c,
            cr.as_deref_mut(),
            occ.as_deref_mut(),
        )?;
        (depth_contour, depth_crease, depth_occluded) = (Some(c), cr, occ);
    }

    let (mut ridge_mag, mut ridge_mask) = extract_lt_ridge_field(
        width,
        height,
        edge_field,
        rgba,
        threshold,
        masked && smoothing_radius == 0,
    );

    let mut depth_smooth_lut = [0.0_f64; 256];
    if depth_contour.is_some() {
        for (b, slot) in depth_smooth_lut.iter_mut().enumerate() {
            *slot = smooth_response(f64::from(b as u32) / 255.0, depth_threshold, softness);
        }
    }
    let mut visibility_by_byte = [0.0_f32; 256];
    let has_occlusion = hidden_rem && active_depth.is_some() && depth_occluded.is_some();
    if has_occlusion {
        for (b, slot) in visibility_by_byte.iter_mut().enumerate() {
            *slot = (1.0 - depth_smooth_lut[b]) as f32;
        }
        relocate_lt_occluded_ridges(
            width,
            height,
            &mut ridge_mag,
            &mut ridge_mask,
            active_depth.unwrap_or(&[]),
            depth_occluded.as_deref().unwrap_or(&[]),
            &visibility_by_byte,
        );
    }

    let normal_response = if depth_en && !outline_only {
        if let (Some(n_rgba), Some(d)) = (normal_rgba, depth) {
            let mut n_out = vec![0_u8; pixels];
            extract_lt_normal_edges(width, height, n_rgba, d, ortho_offset, p[7], &mut n_out)?;
            Some(n_out)
        } else {
            None
        }
    } else {
        None
    };

    let max_dist_px = if has_dist_cfg { p[12].max(p[13]) } else { 0.0 };
    let want_ext = !all_opaque && p[0].max(max_dist_px) * width_scale > 1.0 && p[3] > 0.0;
    let mut response = vec![0_u8; pixels];
    let mut exterior_thin = want_ext.then(|| vec![0_u8; pixels]);
    let mut has_exterior_thin = false;
    let mut interior = (suppression_active || has_distance_width).then(|| vec![0_u8; pixels]);
    let mut evidence = suppression_active.then(|| vec![0_u8; pixels]);
    let draw_depth = (depth_en || has_distance_width) && depth_contour.is_some();
    let dc_weight = if depth_en { p[4] } else { p[3] };
    let (last_x, last_y) = (width - 1, height - 1);

    for y in 0..height {
        let (r0, r1, r2) = (
            y.saturating_sub(1) * width,
            y * width,
            (y + 1).min(last_y) * width,
        );
        for x in 0..width {
            let idx = r1 + x;
            if !all_opaque && rgba[idx * 4 + 3] == 0 {
                continue;
            }
            let lum_edge = if ridge_mask[idx] != 0 {
                smooth_response(f64::from(ridge_mag[idx]), threshold, softness)
            } else {
                0.0
            };
            let ext_ev = if all_opaque {
                0.0
            } else {
                let a = alpha_gradient(
                    rgba,
                    r0,
                    r1,
                    r2,
                    x,
                    x.saturating_sub(1),
                    (x + 1).min(last_x),
                );
                if a > ALPHA_EDGE_FLOOR {
                    a
                } else {
                    0.0
                }
            };
            let ext_edge = ext_ev * p[3];
            let (mut dc_ev, mut dc_edge, mut dcr_edge) = (0.0, 0.0, 0.0);
            if let Some(dc) = depth_contour.as_deref() {
                dc_ev = depth_smooth_lut[usize::from(dc[idx])];
                if draw_depth {
                    dc_edge = dc_ev * dc_weight;
                    if let Some(dcr) = depth_crease.as_deref() {
                        dcr_edge = depth_smooth_lut[usize::from(dcr[idx])] * p[4];
                    }
                }
            }
            let norm_edge = match normal_response.as_deref() {
                Some(nr) if nr[idx] != 0 => (f64::from(nr[idx]) / 255.0) * p[4],
                _ => 0.0,
            };
            if let Some(ext_buf) = exterior_thin.as_deref_mut() {
                let b = round_unit_u8(ext_edge * p[1]);
                if b != 0 {
                    ext_buf[idx] = b;
                    has_exterior_thin = true;
                }
            }
            let outline = ext_edge.max(dc_edge);
            let inner = if has_distance_width && (ext_ev > 0.0 || dc_ev > 0.0) {
                0.0
            } else {
                lum_edge.max(dcr_edge).max(norm_edge)
            };
            if let Some(int_buf) = interior.as_deref_mut() {
                response[idx] = round_unit_u8(outline * p[1]);
                int_buf[idx] = round_unit_u8(inner * p[1]);
                if let Some(ev_buf) = evidence.as_deref_mut() {
                    ev_buf[idx] = round_unit_u8(ext_ev.max(dc_ev));
                }
            } else {
                response[idx] = round_unit_u8(outline.max(inner) * p[1]);
            }
        }
    }
    drop(ridge_mag);
    drop(ridge_mask);
    drop(normal_response);
    drop(depth_contour);
    drop(depth_crease);

    let mut unsuppressed: Option<Vec<u8>> = None;
    if let Some(int_buf) = interior.as_deref_mut() {
        let proximity = if let Some(ev_buf) = evidence.as_deref() {
            let mut prox = vec![0_u8; pixels];
            build_lt_outline_proximity(ev_buf, width, height, &mut prox)?;
            Some(prox)
        } else {
            None
        };
        drop(evidence);
        let mut thin_buf = render_texture.then(|| vec![0_u8; pixels]);
        for idx in 0..pixels {
            let val = int_buf[idx];
            if let Some(tb) = thin_buf.as_deref_mut() {
                tb[idx] = response[idx].max(val);
            }
            if val == 0 {
                continue;
            }
            let kept = match proximity.as_deref() {
                Some(prox) => round_clamp_u8_f64(
                    f64::from(val) * (1.0 - p[8] * (1.0 - f64::from(prox[idx]) / 255.0)),
                ),
                None => val,
            };
            int_buf[idx] = kept;
            if !has_distance_width && kept > response[idx] {
                response[idx] = kept;
            }
        }
        unsuppressed = thin_buf;
    }

    let base_source = if has_distance_width {
        interior.as_deref().unwrap_or(&response)
    } else {
        &response
    };
    let mut main_active = stroke_uniform_or_scaled(
        base_source,
        width,
        height,
        p[0],
        width_scale,
        true,
        true,
        out_main,
    )?;
    if has_distance_width {
        main_active = stroke_lt_outline_variable(
            &response,
            width,
            height,
            outline_widths,
            depth,
            cfg,
            width_scale,
            false,
            out_main,
        )?;
    }
    if has_exterior_thin {
        if let Some(ext_buf) = exterior_thin.as_deref() {
            main_active = if has_distance_width || width_scale != 1.0 {
                stroke_lt_outline_variable(
                    ext_buf,
                    width,
                    height,
                    outline_widths,
                    depth,
                    cfg,
                    width_scale,
                    true,
                    out_main,
                )?
            } else {
                stroke_lt_const_into(
                    ext_buf,
                    width,
                    height,
                    p[0].max(2.0 * p[0] - 1.0),
                    true,
                    false,
                    out_main,
                )?
            };
        }
    }

    if let Some(tex_out) = out_texture {
        if !render_texture {
            tex_out.fill(0);
        } else {
            render_texture_line_stage(
                width,
                height,
                rgba,
                luminance,
                unsuppressed.as_deref().unwrap_or(&response),
                blurred_edge_field.as_deref(),
                smoothing_radius,
                width_scale,
                all_opaque,
                suppression_active,
                if has_occlusion {
                    depth_occluded.as_deref()
                } else {
                    None
                },
                &visibility_by_byte,
                cfg,
                tex_out,
            )?;
        }
    }
    Ok(main_active)
}
