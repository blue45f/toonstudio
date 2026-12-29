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
fn js_clamp_byte_f32(v: f32) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        (v + 0.5).floor() as u8
    }
}
#[inline]
fn smoothstep_f32(edge0: f32, inv_span: f32, x: f32) -> f32 {
    let t = ((x - edge0) * inv_span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
#[inline]
fn pow22_f32(x: f32) -> f32 {
    let p2 = x * x;
    let p4 = p2 * p2;
    let p8 = p4 * p4;
    let p16 = p8 * p8;
    p16 * p4 * p2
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
    let opacity = clamp01(f64::from(params_11[10])) as f32;
    if opacity <= 0.01 {
        return Ok(0);
    }
    let (x0, y0, x1, y1) = (params_11[0], params_11[1], params_11[2], params_11[3]);
    let dx = x1 - x0;
    let dy = y1 - y0;
    let length = dx.hypot(dy);
    let steps = ((length * 1.4).ceil() as usize).max(1);
    let inv_steps = 1.0_f32 / (steps as f32);
    let (nx, ny) = if length > 1e-4 {
        (-dy / length, dx / length)
    } else {
        (0.0_f32, 1.0_f32)
    };
    let radius = params_11[4].max(1.5);
    let radius_sq = radius * radius;
    let inv_radius = 1.0_f32 / radius;
    let (pig_r, pig_g, pig_b) = (params_11[5], params_11[6], params_11[7]);
    let thickness = params_11[8].max(0.1);
    let bristles = ((params_11[9] + 0.5).floor()).max(3.0);
    let furrow_freq = std::f32::consts::PI * bristles * inv_radius;
    let nx_freq = nx * furrow_freq;
    let ny_freq = ny * furrow_freq;
    const INV_SH_SIGMA: f32 = 1.0 / 0.16;
    const INV_SPAN_H: f32 = 1.0 / (1.0 - 0.86);
    const INV_SPAN_A: f32 = 1.0 / (1.0 - 0.78);
    let w_u = width as usize;
    let w_i = width as isize;
    let h_i = height as isize;
    let r_ceil = radius.ceil() + 1.0;
    let mut touched = 0usize;

    for s in 0..=steps {
        let t = (s as f32) * inv_steps;
        let cx = x0 + dx * t;
        let cy = y0 + dy * t;
        let min_y = ((cy - r_ceil).floor() as isize).max(0);
        let max_y = ((cy + r_ceil).ceil() as isize).min(h_i - 1);

        for py in min_y..=max_y {
            let ry = (py as f32) + 0.5 - cy;
            let ry_sq = ry * ry;
            if ry_sq > radius_sq {
                continue;
            }
            let half_w = (radius_sq - ry_sq).sqrt();
            let min_x = ((cx - half_w - 0.5).ceil() as isize).max(0);
            let max_x = ((cx + half_w - 0.5).floor() as isize).min(w_i - 1);
            if min_x > max_x {
                continue;
            }
            let ry_ny_freq = ry * ny_freq;
            let row = (py as usize) * w_u;
            for px in min_x..=max_x {
                let rx = (px as f32) + 0.5 - cx;
                let dist_sq = rx * rx + ry_sq;
                if dist_sq > radius_sq {
                    continue;
                }
                let norm = dist_sq.sqrt() * inv_radius;
                let alpha = if norm <= 0.78 {
                    opacity
                } else {
                    opacity * (1.0 - smoothstep_f32(0.78, INV_SPAN_A, norm))
                };
                if alpha <= 0.01 {
                    continue;
                }
                let furrow = 0.62 + 0.38 * (rx * nx_freq + ry_ny_freq).cos();
                let sh_d = (norm - 0.72) * INV_SH_SIGMA;
                let shoulder = 1.0 - norm * norm * 0.55 + (-(sh_d * sh_d)).exp() * 0.45;
                let edge_h = if norm <= 0.86 {
                    1.0
                } else {
                    1.0 - smoothstep_f32(0.86, INV_SPAN_H, norm)
                };
                let local_h = thickness * shoulder * furrow * edge_h;
                let idx = row + (px as usize);
                if local_h > height_field[idx] {
                    height_field[idx] = local_h.min(2.5);
                }
                let inv_a = 1.0 - alpha;
                let off = idx * 4;
                rgba[off] = js_clamp_byte_f32(pig_r * alpha + f32::from(rgba[off]) * inv_a);
                rgba[off + 1] = js_clamp_byte_f32(pig_g * alpha + f32::from(rgba[off + 1]) * inv_a);
                rgba[off + 2] = js_clamp_byte_f32(pig_b * alpha + f32::from(rgba[off + 2]) * inv_a);
                rgba[off + 3] = 255;
                touched += 1;
            }
        }
    }
    Ok(touched)
}

#[derive(Clone, Copy)]
struct SobelReliefParams {
    relief_scale_sq: f32,
    lx_s: f32, ly_s: f32, lz_f: f32,
    hx_s: f32, hy_s: f32, hz_f: f32,
    relief_depth_f: f32, spec_str_f: f32, shd_str_f: f32,
}

#[derive(Default)]
struct SobelReliefAccum { lit_px: u32, hi_px: u32, sh_px: u32, max_boost: f32, max_drop: f32 }

impl SobelReliefAccum {
    #[inline]
    fn write_pixel(&mut self, sr_px: &[u8; 4], out_px: &mut [u8; 4], shift: f32) {
        let (sr, sg, sb) = (sr_px[0], sr_px[1], sr_px[2]);
        let adj = shift + 0.5;
        let or = (f32::from(sr) + adj).floor().clamp(0.0, 255.0) as u8;
        let og = (f32::from(sg) + adj).floor().clamp(0.0, 255.0) as u8;
        let ob = (f32::from(sb) + adj).floor().clamp(0.0, 255.0) as u8;
        out_px[0] = or; out_px[1] = og; out_px[2] = ob;
        let luma_diff = 0.2126 * (f32::from(or) - f32::from(sr))
            + 0.7152 * (f32::from(og) - f32::from(sg))
            + 0.0722 * (f32::from(ob) - f32::from(sb));
        self.lit_px += 1;
        if luma_diff > 2.5 {
            self.hi_px += 1;
            self.max_boost = self.max_boost.max(luma_diff);
        } else if luma_diff < -2.5 {
            self.sh_px += 1;
            self.max_drop = self.max_drop.max(-luma_diff);
        }
    }
}

#[inline]
fn shade_sobel_scalar(
    gx: f32, gy: f32, center_h: f32, p: &SobelReliefParams,
    sr_px: &[u8; 4], out_px: &mut [u8; 4], acc: &mut SobelReliefAccum,
) {
    let slope_sq = gx * gx + gy * gy;
    if center_h <= 0.002 && slope_sq <= 4.0e-6 { return; }
    let slope_mag = slope_sq.sqrt();
    let inv_n = 1.0 / (slope_sq * p.relief_scale_sq + 1.0).sqrt();
    let diffuse_delta = ((gx * p.lx_s + gy * p.ly_s + p.lz_f) * inv_n).clamp(0.0, 1.0) - p.lz_f;
    let ndoth = ((gx * p.hx_s + gy * p.hy_s + p.hz_f) * inv_n).clamp(0.0, 1.0);
    let spec = pow22_f32(ndoth) * p.spec_str_f
        * (slope_mag * 1.45).clamp(0.0, 1.0) * (center_h * 1.35 + 0.15).clamp(0.0, 1.0);
    let diff_shift = if diffuse_delta >= 0.0 { diffuse_delta * 68.0 } else { diffuse_delta * 82.0 * p.shd_str_f };
    acc.write_pixel(sr_px, out_px, diff_shift * p.relief_depth_f + spec * 104.0);
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline]
#[allow(clippy::too_many_arguments)]
fn shade_sobel_interior_simd128(
    top_h: &[f32], mid_h: &[f32], bot_h: &[f32], raw_row: &[f32],
    src_px: &[[u8; 4]], out_px: &mut [[u8; 4]], p: &SobelReliefParams, acc: &mut SobelReliefAccum,
) -> usize {
    use core::arch::wasm32::*;
    let w_u = raw_row.len();
    let (zero, one, two) = (f32x4_splat(0.0), f32x4_splat(1.0), f32x4_splat(2.0));
    let (eps_h, eps_s, rel_sq) = (f32x4_splat(0.002), f32x4_splat(4.0e-6), f32x4_splat(p.relief_scale_sq));
    let (lx_s, ly_s, lz_v) = (f32x4_splat(p.lx_s), f32x4_splat(p.ly_s), f32x4_splat(p.lz_f));
    let (hx_s, hy_s, hz_v) = (f32x4_splat(p.hx_s), f32x4_splat(p.hy_s), f32x4_splat(p.hz_f));
    let (spec_v, rel_d) = (f32x4_splat(p.spec_str_f), f32x4_splat(p.relief_depth_f));
    let (pos_g, neg_g) = (f32x4_splat(68.0), f32x4_splat(82.0 * p.shd_str_f));
    let mut x = 1usize;
    while x + 4 < w_u {
        let ch = f32x4(raw_row[x], raw_row[x + 1], raw_row[x + 2], raw_row[x + 3]);
        let tl = f32x4(top_h[x - 1], top_h[x], top_h[x + 1], top_h[x + 2]);
        let tc = f32x4(top_h[x], top_h[x + 1], top_h[x + 2], top_h[x + 3]);
        let tr = f32x4(top_h[x + 1], top_h[x + 2], top_h[x + 3], top_h[x + 4]);
        let ml = f32x4(mid_h[x - 1], mid_h[x], mid_h[x + 1], mid_h[x + 2]);
        let mr = f32x4(mid_h[x + 1], mid_h[x + 2], mid_h[x + 3], mid_h[x + 4]);
        let bl = f32x4(bot_h[x - 1], bot_h[x], bot_h[x + 1], bot_h[x + 2]);
        let bc = f32x4(bot_h[x], bot_h[x + 1], bot_h[x + 2], bot_h[x + 3]);
        let br = f32x4(bot_h[x + 1], bot_h[x + 2], bot_h[x + 3], bot_h[x + 4]);
        let gx = f32x4_sub(f32x4_add(f32x4_add(tr, br), f32x4_mul(two, mr)), f32x4_add(f32x4_add(tl, bl), f32x4_mul(two, ml)));
        let gy = f32x4_sub(f32x4_add(f32x4_add(bl, br), f32x4_mul(two, bc)), f32x4_add(f32x4_add(tl, tr), f32x4_mul(two, tc)));
        let slope_sq = f32x4_add(f32x4_mul(gx, gx), f32x4_mul(gy, gy));
        let active = v128_or(f32x4_gt(ch, eps_h), f32x4_gt(slope_sq, eps_s));
        if !v128_any_true(active) { x += 4; continue; }
        let slope_mag = f32x4_sqrt(slope_sq);
        let inv_n = f32x4_div(one, f32x4_sqrt(f32x4_add(f32x4_mul(slope_sq, rel_sq), one)));
        let dot_l = f32x4_mul(f32x4_add(f32x4_add(f32x4_mul(gx, lx_s), f32x4_mul(gy, ly_s)), lz_v), inv_n);
        let diff_d = f32x4_sub(f32x4_pmin(f32x4_pmax(dot_l, zero), one), lz_v);
        let dot_h = f32x4_mul(f32x4_add(f32x4_add(f32x4_mul(gx, hx_s), f32x4_mul(gy, hy_s)), hz_v), inv_n);
        let nh = f32x4_pmin(f32x4_pmax(dot_h, zero), one);
        let nh2 = f32x4_mul(nh, nh);
        let nh4 = f32x4_mul(nh2, nh2);
        let nh8 = f32x4_mul(nh4, nh4);
        let nh22 = f32x4_mul(f32x4_mul(f32x4_mul(nh8, nh8), nh4), nh2);
        let s_f = f32x4_pmin(f32x4_pmax(f32x4_mul(slope_mag, f32x4_splat(1.45)), zero), one);
        let h_f = f32x4_pmin(f32x4_pmax(f32x4_add(f32x4_mul(ch, f32x4_splat(1.35)), f32x4_splat(0.15)), zero), one);
        let spec = f32x4_mul(f32x4_mul(f32x4_mul(nh22, spec_v), s_f), h_f);
        let gain = v128_bitselect(pos_g, neg_g, f32x4_ge(diff_d, zero));
        let shift = f32x4_add(f32x4_mul(f32x4_mul(diff_d, gain), rel_d), f32x4_mul(spec, f32x4_splat(104.0)));
        let m = i32x4_bitmask(active);
        if (m & 1) != 0 { acc.write_pixel(&src_px[x], &mut out_px[x], f32x4_extract_lane::<0>(shift)); }
        if (m & 2) != 0 { acc.write_pixel(&src_px[x + 1], &mut out_px[x + 1], f32x4_extract_lane::<1>(shift)); }
        if (m & 4) != 0 { acc.write_pixel(&src_px[x + 2], &mut out_px[x + 2], f32x4_extract_lane::<2>(shift)); }
        if (m & 8) != 0 { acc.write_pixel(&src_px[x + 3], &mut out_px[x + 3], f32x4_extract_lane::<3>(shift)); }
        x += 4;
    }
    x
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
    let params = SobelReliefParams {
        relief_scale_sq: relief_scale * relief_scale,
        lx_s: -relief_scale * lx as f32,
        ly_s: -relief_scale * ly as f32,
        lz_f: lz as f32,
        hx_s: -relief_scale * hx as f32,
        hy_s: -relief_scale * hy as f32,
        hz_f: hz as f32,
        relief_depth_f: relief_depth as f32,
        spec_str_f: specular_strength as f32,
        shd_str_f: shadow_strength as f32,
    };

    let w_u = width as usize;
    let h_u = height as usize;
    let mut acc = SobelReliefAccum::default();

    for y in 0..h_u {
        let ym = y.saturating_sub(1);
        let yp = (y + 1).min(h_u - 1);
        let top_h = &effective_height[ym * w_u..ym * w_u + w_u];
        let mid_h = &effective_height[y * w_u..y * w_u + w_u];
        let bot_h = &effective_height[yp * w_u..yp * w_u + w_u];
        let row = y * w_u;
        let raw_row = &raw_height[row..row + w_u];
        let rgba_row_off = row * 4;
        let (src_px, _) = src_rgba[rgba_row_off..rgba_row_off + w_u * 4].as_chunks::<4>();
        let (out_px, _) = out_rgba[rgba_row_off..rgba_row_off + w_u * 4].as_chunks_mut::<4>();

        if w_u >= 2 {
            let gx0 = top_h[1] + 2.0 * mid_h[1] + bot_h[1] - (top_h[0] + 2.0 * mid_h[0] + bot_h[0]);
            let gy0 = bot_h[0] + 2.0 * bot_h[0] + bot_h[1] - (top_h[0] + 2.0 * top_h[0] + top_h[1]);
            shade_sobel_scalar(gx0, gy0, raw_row[0], &params, &src_px[0], &mut out_px[0], &mut acc);
        } else {
            let gy = 4.0 * (bot_h[0] - top_h[0]);
            shade_sobel_scalar(0.0, gy, raw_row[0], &params, &src_px[0], &mut out_px[0], &mut acc);
            continue;
        }

        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        let x_start = shade_sobel_interior_simd128(
            top_h, mid_h, bot_h, raw_row, src_px, out_px, &params, &mut acc,
        );
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        let x_start = 1usize;

        for x in x_start..(w_u - 1) {
            let gx = top_h[x + 1] + 2.0 * mid_h[x + 1] + bot_h[x + 1]
                - (top_h[x - 1] + 2.0 * mid_h[x - 1] + bot_h[x - 1]);
            let gy = bot_h[x - 1] + 2.0 * bot_h[x] + bot_h[x + 1]
                - (top_h[x - 1] + 2.0 * top_h[x] + top_h[x + 1]);
            shade_sobel_scalar(gx, gy, raw_row[x], &params, &src_px[x], &mut out_px[x], &mut acc);
        }

        let xr = w_u - 1;
        let gxr = top_h[xr] + 2.0 * mid_h[xr] + bot_h[xr]
            - (top_h[xr - 1] + 2.0 * mid_h[xr - 1] + bot_h[xr - 1]);
        let gyr = bot_h[xr - 1] + 2.0 * bot_h[xr] + bot_h[xr]
            - (top_h[xr - 1] + 2.0 * top_h[xr] + top_h[xr]);
        shade_sobel_scalar(gxr, gyr, raw_row[xr], &params, &src_px[xr], &mut out_px[xr], &mut acc);
    }

    Ok([
        acc.lit_px as f32,
        acc.hi_px as f32,
        acc.sh_px as f32,
        acc.max_boost,
        acc.max_drop,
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

#[cfg(test)]
mod single_column_sobel_regression {
    use super::*;

    #[test]
    fn vertical_height_gradient_matches_a_constant_width_two_column_image() {
        let height = [0.0, 0.5, 1.0];
        let expanded = [0.0, 0.0, 0.5, 0.5, 1.0, 1.0];
        let src = [128, 128, 128, 255].repeat(3);
        let src_wide = [128, 128, 128, 255].repeat(6);
        let mut out = [0; 12];
        let mut wide = [0; 24];
        let params = [90.0, 45.0, 1.0, 0.5, 1.0];
        apply_impasto_sobel_relief_rgba(&src, &height, &height, 1, 3, &params, &mut out).unwrap();
        apply_impasto_sobel_relief_rgba(&src_wide, &expanded, &expanded, 2, 3, &params, &mut wide).unwrap();
        for y in 0..3 { assert_eq!(&out[y * 4..y * 4 + 4], &wide[y * 8..y * 8 + 4]); }
        assert_ne!(out[0], 128);
    }
}
