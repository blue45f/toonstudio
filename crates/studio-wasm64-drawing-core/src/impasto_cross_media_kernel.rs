//! 2.5D 임파스토 브리슬 고랑 침착, 3×3 Sobel 광원 및 이종 매체 물리 순수 안전 Rust 커널.

#![deny(unsafe_code)]

use std::f64::consts::PI;

use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch_result};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

#[inline]
fn clamp01(v: f64) -> f64 {
    if !v.is_finite() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}
#[inline]
fn js_clamp_byte(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        (v + 0.5).floor() as u8
    }
}
#[inline]
fn smoothstep(edge0: f64, edge1: f64, x: f64) -> f64 {
    if edge1 <= edge0 {
        return if x >= edge1 { 1.0 } else { 0.0 };
    }
    let t = clamp01((x - edge0) / (edge1 - edge0));
    t * t * (3.0 - 2.0 * t)
}
#[inline]
fn pixel_luminance_255(r: u8, g: u8, b: u8) -> f64 {
    0.2126 * f64::from(r) + 0.7152 * f64::from(g) + 0.0722 * f64::from(b)
}

/// 유화/아크릴 붓모 고랑 + 어깨 둑(Shoulder)을 RGBA 및 높이장에 동시 기록한다.
pub fn deposit_impasto_bristle_ridge(
    rgba: &mut [u8],
    height_field: &mut [f32],
    width: u32,
    height: u32,
    params_11: &[f32; 11],
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if rgba.len() < rgba_len || height_field.len() < pixel_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: rgba.len(),
        });
    }
    let (x0, y0, x1, y1) = (
        f64::from(params_11[0]),
        f64::from(params_11[1]),
        f64::from(params_11[2]),
        f64::from(params_11[3]),
    );
    let dx = x1 - x0;
    let dy = y1 - y0;
    let length = dx.hypot(dy);
    let steps = ((length * 1.4).ceil() as usize).max(1);
    let (nx, ny) = if length > 1e-4 {
        (-dy / length, dx / length)
    } else {
        (0.0, 1.0)
    };
    let radius = f64::from(params_11[4]).max(1.5);
    let (pig_r, pig_g, pig_b) = (
        f64::from(params_11[5]),
        f64::from(params_11[6]),
        f64::from(params_11[7]),
    );
    let thickness = f64::from(params_11[8]).max(0.1);
    let bristles = ((f64::from(params_11[9]) + 0.5).floor()).max(3.0);
    let opacity = clamp01(f64::from(params_11[10]));
    let r_ceil = radius.ceil() + 1.0;
    let w_i = width as isize;
    let h_i = height as isize;
    let mut touched = 0usize;

    for s in 0..=steps {
        let t = (s as f64) / (steps as f64);
        let cx = x0 + dx * t;
        let cy = y0 + dy * t;
        let min_x = ((cx - r_ceil).floor() as isize).max(0);
        let max_x = ((cx + r_ceil).ceil() as isize).min(w_i - 1);
        let min_y = ((cy - r_ceil).floor() as isize).max(0);
        let max_y = ((cy + r_ceil).ceil() as isize).min(h_i - 1);

        for py in min_y..=max_y {
            let row = (py as usize) * (width as usize);
            for px in min_x..=max_x {
                let rx = (px as f64) + 0.5 - cx;
                let ry = (py as f64) + 0.5 - cy;
                let dist = rx.hypot(ry);
                if dist > radius {
                    continue;
                }
                let norm = dist / radius;
                let furrow = 0.62 + 0.38 * (((rx * nx + ry * ny) / radius) * PI * bristles).cos();
                let shoulder = 1.0 - norm * norm * 0.55
                    + (-(((norm - 0.72) / 0.16) * ((norm - 0.72) / 0.16))).exp() * 0.45;
                let local_h = thickness * shoulder * furrow * (1.0 - smoothstep(0.86, 1.0, norm));
                let alpha = opacity * (1.0 - smoothstep(0.78, 1.0, norm));
                if alpha <= 0.01 {
                    continue;
                }
                let idx = row + (px as usize);
                if local_h > f64::from(height_field[idx]) {
                    height_field[idx] = local_h.min(2.5) as f32;
                }
                let off = idx * 4;
                rgba[off] = js_clamp_byte(pig_r * alpha + f64::from(rgba[off]) * (1.0 - alpha));
                rgba[off + 1] =
                    js_clamp_byte(pig_g * alpha + f64::from(rgba[off + 1]) * (1.0 - alpha));
                rgba[off + 2] =
                    js_clamp_byte(pig_b * alpha + f64::from(rgba[off + 2]) * (1.0 - alpha));
                rgba[off + 3] = 255;
                touched += 1;
            }
        }
    }
    Ok(touched)
}

/// 2.5D 임파스토 3×3 Sobel 법선 실시간 광원 하이라이트·그림자 합성.
pub fn apply_impasto_sobel_relief_rgba(
    src_rgba: &[u8],
    effective_height: &[f32],
    raw_height: &[f32],
    width: u32,
    height: u32,
    params_5: &[f32; 5],
    out_rgba: &mut [u8],
) -> Result<[f32; 5], DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if src_rgba.len() < rgba_len
        || out_rgba.len() < rgba_len
        || effective_height.len() < pixel_count
        || raw_height.len() < pixel_count
    {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: src_rgba.len().min(out_rgba.len()),
        });
    }

    out_rgba[..rgba_len].copy_from_slice(&src_rgba[..rgba_len]);
    let az_rad = f64::from(params_5[0]) * PI / 180.0;
    let el_rad = f64::from(params_5[1]).clamp(12.0, 82.0) * PI / 180.0;
    let relief_depth = f64::from(params_5[2]).max(0.1);
    let specular_strength = clamp01(f64::from(params_5[3]));
    let shadow_strength = clamp01(f64::from(params_5[4]));

    let lx = el_rad.cos() * az_rad.cos();
    let ly = el_rad.cos() * az_rad.sin();
    let lz = el_rad.sin();
    let h_len = (lx * lx + ly * ly + (lz + 1.0) * (lz + 1.0)).sqrt();
    let (hx, hy, hz) = (lx / h_len, ly / h_len, (lz + 1.0) / h_len);
    let relief_scale = (2.6 * relief_depth) as f32;
    let relief_scale_sq = relief_scale * relief_scale;
    let (lx_f, ly_f, lz_f) = (lx as f32, ly as f32, lz as f32);
    let (hx_f, hy_f, hz_f) = (hx as f32, hy as f32, hz as f32);
    let relief_depth_f = relief_depth as f32;
    let spec_str_f = specular_strength as f32;
    let shd_str_f = shadow_strength as f32;

    let w_u = width as usize;
    let h_u = height as usize;

    let mut lit_px = 0u32;
    let mut hi_px = 0u32;
    let mut sh_px = 0u32;
    let mut max_boost = 0.0_f32;
    let mut max_drop = 0.0_f32;

    for y in 0..h_u {
        let ym = y.saturating_sub(1);
        let yp = (y + 1).min(h_u - 1);
        let top_h = &effective_height[ym * w_u..ym * w_u + w_u];
        let mid_h = &effective_height[y * w_u..y * w_u + w_u];
        let bot_h = &effective_height[yp * w_u..yp * w_u + w_u];
        let row = y * w_u;
        let raw_row = &raw_height[row..row + w_u];
        let rgba_row_off = row * 4;
        let src_row = &src_rgba[rgba_row_off..rgba_row_off + w_u * 4];
        let out_row = &mut out_rgba[rgba_row_off..rgba_row_off + w_u * 4];
        for (x, (sr_px, out_px)) in src_row
            .as_chunks::<4>()
            .0
            .iter()
            .zip(out_row.as_chunks_mut::<4>().0.iter_mut())
            .enumerate()
        {
            let center_h = raw_row[x];
            let xm = x.saturating_sub(1);
            let xp = (x + 1).min(w_u - 1);
            let gx =
                top_h[xp] + 2.0 * mid_h[xp] + bot_h[xp] - (top_h[xm] + 2.0 * mid_h[xm] + bot_h[xm]);
            let gy =
                bot_h[xm] + 2.0 * bot_h[x] + bot_h[xp] - (top_h[xm] + 2.0 * top_h[x] + top_h[xp]);
            let slope_sq = gx * gx + gy * gy;
            // slope_mag <= 0.002 동치 임계값으로 평탄 픽셀 제곱근 계산 자체를 건너뛴다.
            if center_h <= 0.002 && slope_sq <= 4.0e-6 {
                continue;
            }

            let slope_mag = slope_sq.sqrt();
            let inv_n = 1.0 / (slope_sq * relief_scale_sq + 1.0).sqrt();
            let nx = -gx * relief_scale * inv_n;
            let ny = -gy * relief_scale * inv_n;
            let diffuse_delta = (nx * lx_f + ny * ly_f + inv_n * lz_f).clamp(0.0, 1.0) - lz_f;
            let ndoth = (nx * hx_f + ny * hy_f + inv_n * hz_f).clamp(0.0, 1.0);
            let spec = ndoth.powi(22)
                * spec_str_f
                * (slope_mag * 1.45).clamp(0.0, 1.0)
                * (center_h * 1.35 + 0.15).clamp(0.0, 1.0);
            let diff_shift = if diffuse_delta >= 0.0 {
                diffuse_delta * 68.0
            } else {
                diffuse_delta * 82.0 * shd_str_f
            };
            let shift = diff_shift * relief_depth_f + spec * 104.0;

            let (sr, sg, sb) = (sr_px[0], sr_px[1], sr_px[2]);
            let or = (f32::from(sr) + shift + 0.5).floor().clamp(0.0, 255.0) as u8;
            let og = (f32::from(sg) + shift + 0.5).floor().clamp(0.0, 255.0) as u8;
            let ob = (f32::from(sb) + shift + 0.5).floor().clamp(0.0, 255.0) as u8;
            out_px[0] = or;
            out_px[1] = og;
            out_px[2] = ob;

            let luma_diff = 0.2126 * (f32::from(or) - f32::from(sr))
                + 0.7152 * (f32::from(og) - f32::from(sg))
                + 0.0722 * (f32::from(ob) - f32::from(sb));
            lit_px += 1;
            if luma_diff > 2.5 {
                hi_px += 1;
                if luma_diff > max_boost {
                    max_boost = luma_diff;
                }
            } else if luma_diff < -2.5 {
                sh_px += 1;
                if -luma_diff > max_drop {
                    max_drop = -luma_diff;
                }
            }
        }
    }

    Ok([
        lit_px as f32,
        hi_px as f32,
        sh_px as f32,
        max_boost,
        max_drop,
    ])
}

/// 이종 매체 물리 상호작용 3종 (`0=wax-resist`, `1=kneaded-eraser`, `2=blending-stump`).
#[allow(clippy::too_many_arguments)]
pub fn apply_cross_media_rgba(
    mode: u32,
    base_rgba: &[u8],
    paper_heights: &[f32],
    aux_mask: Option<&[f32]>,
    watercolor_rgba: Option<&[u8]>,
    watercolor_mask: Option<&[f32]>,
    width: u32,
    height: u32,
    params_9: &[f32; 9],
    out_rgba: &mut [u8],
) -> Result<[f32; 9], DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if base_rgba.len() < rgba_len || out_rgba.len() < rgba_len || paper_heights.len() < pixel_count
    {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: base_rgba.len().min(out_rgba.len()),
        });
    }
    if let Some(m) = aux_mask {
        if m.len() < pixel_count {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: pixel_count,
                actual: m.len(),
            });
        }
    }
    if let Some(wc) = watercolor_rgba {
        if wc.len() < rgba_len {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: rgba_len,
                actual: wc.len(),
            });
        }
    }
    if let Some(wm) = watercolor_mask {
        if wm.len() < pixel_count {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: pixel_count,
                actual: wm.len(),
            });
        }
    }

    out_rgba[..rgba_len].copy_from_slice(&base_rgba[..rgba_len]);
    let paper_rgb = [
        f64::from(params_9[0]),
        f64::from(params_9[1]),
        f64::from(params_9[2]),
    ];
    let w = width as usize;
    let h = height as usize;

    if mode == 0 {
        let def_rgb = [
            f64::from(params_9[3]),
            f64::from(params_9[4]),
            f64::from(params_9[5]),
        ];
        let def_cov = clamp01(f64::from(params_9[6]));
        let resist_strength = clamp01(f64::from(params_9[7]));
        let mut affected_px = 0u32;
        let mut wax_prot_px = 0u32;
        let mut open_val_px = 0u32;
        let mut wax_dep_sum = 0.0_f64;
        let mut wax_cnt = 0u32;
        let mut open_dep_sum = 0.0_f64;
        let mut open_cnt = 0u32;

        for y in 0..h {
            let row = y * w;
            for x in 0..w {
                let idx = row + x;
                let off = idx * 4;
                let p_h = f64::from(paper_heights[idx]);
                let wax = aux_mask.map_or(0.0, |m| clamp01(f64::from(m[idx])));
                let (w_r, w_g, w_b, w_cov) = match watercolor_rgba {
                    Some(wc) => {
                        let mul = watercolor_mask.map_or(1.0, |wm| clamp01(f64::from(wm[idx])));
                        (
                            f64::from(wc[off]),
                            f64::from(wc[off + 1]),
                            f64::from(wc[off + 2]),
                            (f64::from(wc[off + 3]) / 255.0) * mul,
                        )
                    }
                    None => {
                        let cov = watercolor_mask.map_or(def_cov, |wm| clamp01(f64::from(wm[idx])));
                        (def_rgb[0], def_rgb[1], def_rgb[2], cov)
                    }
                };
                if w_cov <= 0.005 {
                    continue;
                }

                let mut n_max_wax = 0.0_f64;
                if wax < 0.12 {
                    if let Some(m) = aux_mask {
                        if x > 0 {
                            n_max_wax = n_max_wax.max(f64::from(m[idx - 1]));
                        }
                        if x + 1 < w {
                            n_max_wax = n_max_wax.max(f64::from(m[idx + 1]));
                        }
                        if y > 0 {
                            n_max_wax = n_max_wax.max(f64::from(m[idx - w]));
                        }
                        if y + 1 < h {
                            n_max_wax = n_max_wax.max(f64::from(m[idx + w]));
                        }
                    }
                }
                let repel = clamp01(wax * resist_strength * (0.88 + 0.22 * p_h));
                let bead_boost = if n_max_wax > 0.35 { 0.16 } else { 0.0 };
                let accepted =
                    clamp01(w_cov * (1.0 - repel) * (0.72 + 0.52 * (1.0 - p_h) + bead_boost));
                let (br, bg, bb) = (
                    f64::from(base_rgba[off]),
                    f64::from(base_rgba[off + 1]),
                    f64::from(base_rgba[off + 2]),
                );
                let or = js_clamp_byte(
                    br * (1.0 - accepted) + (w_r * 0.45 + ((br * w_r) / 255.0) * 0.55) * accepted,
                );
                let og = js_clamp_byte(
                    bg * (1.0 - accepted) + (w_g * 0.45 + ((bg * w_g) / 255.0) * 0.55) * accepted,
                );
                let ob = js_clamp_byte(
                    bb * (1.0 - accepted) + (w_b * 0.45 + ((bb * w_b) / 255.0) * 0.55) * accepted,
                );
                out_rgba[off] = or;
                out_rgba[off + 1] = og;
                out_rgba[off + 2] = ob;
                out_rgba[off + 3] = base_rgba[off + 3].max(js_clamp_byte(accepted * 255.0));

                let dep = ((f64::from(or) - br).abs()
                    + (f64::from(og) - bg).abs()
                    + (f64::from(ob) - bb).abs())
                    / 765.0;
                if dep > 0.004 {
                    affected_px += 1;
                }
                if wax >= 0.45 {
                    wax_dep_sum += dep;
                    wax_cnt += 1;
                    if repel >= 0.5 {
                        wax_prot_px += 1;
                    }
                } else if wax <= 0.08 {
                    open_dep_sum += dep;
                    open_cnt += 1;
                    if accepted >= 0.25 {
                        open_val_px += 1;
                    }
                }
            }
        }
        let mean_open = if open_cnt > 0 {
            open_dep_sum / f64::from(open_cnt)
        } else {
            0.0
        };
        let mean_wax = if wax_cnt > 0 {
            wax_dep_sum / f64::from(wax_cnt)
        } else {
            0.0
        };
        let rejection = if mean_open > 1e-4 {
            clamp01(1.0 - mean_wax / mean_open)
        } else {
            0.0
        };
        return Ok([
            affected_px as f32,
            wax_prot_px as f32,
            open_val_px as f32,
            rejection as f32,
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
        ]);
    }

    let strength = clamp01(f64::from(params_9[7]));
    if mode == 1 {
        let mut affected_px = 0u32;
        let mut peak_sum = 0.0_f64;
        let mut peak_cnt = 0u32;
        let mut val_sum = 0.0_f64;
        let mut val_cnt = 0u32;

        for idx in 0..pixel_count {
            let m = aux_mask.map_or(1.0, |tm| clamp01(f64::from(tm[idx])));
            if m <= 0.01 {
                continue;
            }
            let p_h = f64::from(paper_heights[idx]);
            let lift = clamp01(m * strength * (0.12 + 0.88 * smoothstep(0.18, 0.84, p_h)));
            let off = idx * 4;
            let (sr, sg, sb) = (base_rgba[off], base_rgba[off + 1], base_rgba[off + 2]);
            let or = js_clamp_byte(f64::from(sr) + (paper_rgb[0] - f64::from(sr)) * lift);
            let og = js_clamp_byte(f64::from(sg) + (paper_rgb[1] - f64::from(sg)) * lift);
            let ob = js_clamp_byte(f64::from(sb) + (paper_rgb[2] - f64::from(sb)) * lift);
            out_rgba[off] = or;
            out_rgba[off + 1] = og;
            out_rgba[off + 2] = ob;
            let gain = pixel_luminance_255(or, og, ob) - pixel_luminance_255(sr, sg, sb);
            if gain.abs() > 0.5 {
                affected_px += 1;
            }
            if p_h >= 0.65 {
                peak_sum += gain;
                peak_cnt += 1;
            } else if p_h <= 0.35 {
                val_sum += gain;
                val_cnt += 1;
            }
        }
        return Ok([
            affected_px as f32,
            0.0,
            0.0,
            0.0,
            if peak_cnt > 0 {
                (peak_sum / f64::from(peak_cnt)) as f32
            } else {
                0.0
            },
            if val_cnt > 0 {
                (val_sum / f64::from(val_cnt)) as f32
            } else {
                0.0
            },
            0.0,
            0.0,
            0.0,
        ]);
    }

    if mode != 2 {
        return Err(DrawingCoreError::InvalidParameter { name: "mode" });
    }

    let radius = ((f64::from(params_9[8]) + 0.5).floor() as isize).clamp(1, 6);
    let r2_limit = (radius * radius) as f64 + 0.5;
    with_kernel_scratch_result(|pool| {
        let before_luma = ensure_aligned_slice(&mut pool.f32_a, pixel_count, true);
        let after_luma = ensure_aligned_slice(&mut pool.f32_b, pixel_count, true);
        let mut before_mean = 0.0_f64;
        let mut mask_cnt = 0u32;

        for idx in 0..pixel_count {
            let off = idx * 4;
            let l = pixel_luminance_255(base_rgba[off], base_rgba[off + 1], base_rgba[off + 2]);
            before_luma[idx] = l as f32;
            let m = aux_mask.map_or(1.0, |tm| f64::from(tm[idx]));
            if m > 0.1 {
                before_mean += f64::from(before_luma[idx]);
                mask_cnt += 1;
            }
        }
        if mask_cnt > 0 {
            before_mean /= f64::from(mask_cnt);
        }
        let mut var_before = 0.0_f64;
        for idx in 0..pixel_count {
            let m = aux_mask.map_or(1.0, |tm| f64::from(tm[idx]));
            if m > 0.1 {
                let d = f64::from(before_luma[idx]) - before_mean;
                var_before += d * d;
            }
        }

        let mut affected_px = 0u32;
        let mut val_darken_sum = 0.0_f64;
        let mut val_cnt = 0u32;
        let mut after_mean = 0.0_f64;
        let w_i = w as isize;
        let h_i = h as isize;

        for y in 0..h_i {
            let row = (y as usize) * w;
            for x in 0..w_i {
                let idx = row + (x as usize);
                let m = aux_mask.map_or(1.0, |tm| clamp01(f64::from(tm[idx])));
                if m <= 0.01 {
                    after_luma[idx] = before_luma[idx];
                    continue;
                }
                let p_h = f64::from(paper_heights[idx]);
                let val_aff = 1.0 - p_h;
                let (mut sum_r, mut sum_g, mut sum_b, mut w_total) = (0.0, 0.0, 0.0, 0.0);

                for ky in -radius..=radius {
                    let s_row = ((y + ky).clamp(0, h_i - 1) as usize) * w;
                    for kx in -radius..=radius {
                        let dist2 = (kx * kx + ky * ky) as f64;
                        if dist2 > r2_limit {
                            continue;
                        }
                        let n_idx = s_row + ((x + kx).clamp(0, w_i - 1) as usize);
                        let n_off = n_idx * 4;
                        let weight = (1.0 / (1.0 + dist2 * 0.45))
                            * (1.0
                                + clamp01(1.0 - f64::from(before_luma[n_idx]) / 255.0)
                                    * val_aff
                                    * 6.5);
                        sum_r += f64::from(base_rgba[n_off]) * weight;
                        sum_g += f64::from(base_rgba[n_off + 1]) * weight;
                        sum_b += f64::from(base_rgba[n_off + 2]) * weight;
                        w_total += weight;
                    }
                }

                let off = idx * 4;
                let (sr, sg, sb) = (
                    f64::from(base_rgba[off]),
                    f64::from(base_rgba[off + 1]),
                    f64::from(base_rgba[off + 2]),
                );
                let blend = clamp01(m * strength * (0.55 + 0.45 * val_aff));
                let or = js_clamp_byte(
                    sr * (1.0 - blend) + (if w_total > 0.0 { sum_r / w_total } else { sr }) * blend,
                );
                let og = js_clamp_byte(
                    sg * (1.0 - blend) + (if w_total > 0.0 { sum_g / w_total } else { sg }) * blend,
                );
                let ob = js_clamp_byte(
                    sb * (1.0 - blend) + (if w_total > 0.0 { sum_b / w_total } else { sb }) * blend,
                );
                out_rgba[off] = or;
                out_rgba[off + 1] = og;
                out_rgba[off + 2] = ob;

                let l_after = pixel_luminance_255(or, og, ob);
                after_luma[idx] = l_after as f32;
                if m > 0.1 {
                    after_mean += l_after;
                }
                let diff = f64::from(before_luma[idx]) - l_after;
                if diff.abs() > 0.4 {
                    affected_px += 1;
                }
                if p_h <= 0.35 {
                    val_darken_sum += diff;
                    val_cnt += 1;
                }
            }
        }

        if mask_cnt > 0 {
            after_mean /= f64::from(mask_cnt);
        }
        let mut var_after = 0.0_f64;
        for idx in 0..pixel_count {
            let m = aux_mask.map_or(1.0, |tm| f64::from(tm[idx]));
            if m > 0.1 {
                let d = f64::from(after_luma[idx]) - after_mean;
                var_after += d * d;
            }
        }

        Ok([
            affected_px as f32,
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            if val_cnt > 0 {
                (val_darken_sum / f64::from(val_cnt)) as f32
            } else {
                0.0
            },
            if mask_cnt > 0 {
                (var_before / f64::from(mask_cnt)) as f32
            } else {
                0.0
            },
            if mask_cnt > 0 {
                (var_after / f64::from(mask_cnt)) as f32
            } else {
                0.0
            },
        ])
    })
}
