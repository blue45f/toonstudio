//! 프로덕션 공간 픽셀 필터(모폴로지 · 오프셋 · 3x3 컨볼루션 · 엣지 검출 · 히스토그램 평활화 · 구름 노이즈) 커널.
//!
//! - `studio-advanced-pixel-filters.ts` 6종 공간 픽셀 연산과 0-LSB 일치하는 `#![deny(unsafe_code)]` 안전 Rust 커널.

use crate::production_tonal_filter_kernel::clamp_u8_ties_even_f32;
use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

const LUMA_R_F32: f32 = 0.299;
const LUMA_G_F32: f32 = 0.587;
const LUMA_B_F32: f32 = 0.114;

fn fold_byte_slice_in_place(dst: &mut [u8], src: &[u8], dilate: bool) {
    if dilate {
        for (d, &s) in dst.iter_mut().zip(src.iter()) {
            *d = (*d).max(s);
        }
    } else {
        for (d, &s) in dst.iter_mut().zip(src.iter()) {
            *d = (*d).min(s);
        }
    }
}

fn fill_morph_horiz_row(
    src_row: &[u8],
    w: usize,
    r: usize,
    dilate: bool,
    work: &mut [u8],
    dst_row: &mut [u8],
) {
    let row_bytes = w * 4;
    let pad_bytes = (w + 2) * 4;
    let (pad, tmp) = work.split_at_mut(pad_bytes);
    let tmp = &mut tmp[..row_bytes];

    pad[4..4 + row_bytes].copy_from_slice(&src_row[..row_bytes]);
    for pass in 0..r {
        if pass > 0 {
            pad[4..4 + row_bytes].copy_from_slice(tmp);
        }
        let first = [pad[4], pad[5], pad[6], pad[7]];
        pad[0..4].copy_from_slice(&first);
        let last_off = row_bytes;
        let last = [
            pad[last_off],
            pad[last_off + 1],
            pad[last_off + 2],
            pad[last_off + 3],
        ];
        pad[4 + row_bytes..8 + row_bytes].copy_from_slice(&last);

        let out = if pass + 1 == r {
            &mut dst_row[..row_bytes]
        } else {
            &mut tmp[..row_bytes]
        };
        if dilate {
            for (((d, &a), &b), &c) in out
                .iter_mut()
                .zip(pad[..row_bytes].iter())
                .zip(pad[4..4 + row_bytes].iter())
                .zip(pad[8..8 + row_bytes].iter())
            {
                *d = a.max(b).max(c);
            }
        } else {
            for (((d, &a), &b), &c) in out
                .iter_mut()
                .zip(pad[..row_bytes].iter())
                .zip(pad[4..4 + row_bytes].iter())
                .zip(pad[8..8 + row_bytes].iter())
            {
                *d = a.min(b).min(c);
            }
        }
    }
}

fn apply_morphology_separable(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    w: usize,
    h: usize,
    r: usize,
    dilate: bool,
) {
    let row_bytes = w * 4;
    let win_rows = 2 * r + 1;
    let work_bytes = (w + 2) * 4 + row_bytes;

    with_kernel_scratch(|pool| {
        let ring = ensure_aligned_slice(&mut pool.u8_a, win_rows * row_bytes, false);
        let work = ensure_aligned_slice(&mut pool.u8_b, work_bytes, false);

        let mut next_fill = 0usize;
        for y in 0..h {
            let need_end = (y + r).min(h - 1);
            while next_fill <= need_end {
                let s_off = next_fill * row_bytes;
                let r_off = (next_fill % win_rows) * row_bytes;
                fill_morph_horiz_row(
                    &src_rgba[s_off..s_off + row_bytes],
                    w,
                    r,
                    dilate,
                    work,
                    &mut ring[r_off..r_off + row_bytes],
                );
                next_fill += 1;
            }

            let y0 = y.saturating_sub(r);
            let y1 = (y + r).min(h - 1);
            let out_row = &mut dst_rgba[y * row_bytes..(y + 1) * row_bytes];
            let first_off = (y0 % win_rows) * row_bytes;
            out_row.copy_from_slice(&ring[first_off..first_off + row_bytes]);
            for sy in (y0 + 1)..=y1 {
                let r_off = (sy % win_rows) * row_bytes;
                fold_byte_slice_in_place(out_row, &ring[r_off..r_off + row_bytes], dilate);
            }
        }
    });
}

#[inline]
fn fill_padded_luma_row(src_row: &[u8], w: usize, out_padded: &mut [f32]) {
    for (dst, px) in out_padded[1..=w]
        .iter_mut()
        .zip(src_row.as_chunks::<4>().0.iter())
    {
        *dst = LUMA_R_F32 * f32::from(px[0])
            + LUMA_G_F32 * f32::from(px[1])
            + LUMA_B_F32 * f32::from(px[2]);
    }
    out_padded[0] = out_padded[1];
    out_padded[w + 1] = out_padded[w];
}

#[allow(clippy::too_many_arguments)]
fn edge_detect_row(
    top: &[f32],
    mid: &[f32],
    bot: &[f32],
    src_row: &[u8],
    dst_row: &mut [u8],
    threshold: f32,
    thresh_sq: f32,
    sobel: bool,
    invert: bool,
) {
    let w_mid = if sobel { 2.0_f32 } else { 1.0_f32 };
    for ((((t, m), b), dst_px), src_px) in top
        .windows(3)
        .zip(mid.windows(3))
        .zip(bot.windows(3))
        .zip(dst_row.as_chunks_mut::<4>().0.iter_mut())
        .zip(src_row.as_chunks::<4>().0.iter())
    {
        let sx = (t[2] - t[0]) + w_mid * (m[2] - m[0]) + (b[2] - b[0]);
        let sy = (b[0] + w_mid * b[1] + b[2]) - (t[0] + w_mid * t[1] + t[2]);
        let mag_sq = sx * sx + sy * sy;
        let edge_v = if threshold <= 0.0 || mag_sq >= thresh_sq {
            mag_sq.sqrt().min(255.0)
        } else {
            0.0
        };
        let final_v = if invert { 255.0 - edge_v } else { edge_v };
        let v = clamp_u8_ties_even_f32(final_v);
        dst_px[0] = v;
        dst_px[1] = v;
        dst_px[2] = v;
        dst_px[3] = src_px[3];
    }
}

#[inline(always)]
fn fast_luma_round_u8(r: u8, g: u8, b: u8) -> usize {
    let s = 299u32 * u32::from(r) + 587u32 * u32::from(g) + 114u32 * u32::from(b) + 500;
    (((u64::from(s) * 2_199_023_256u64) >> 41) as usize).min(255)
}

#[inline]
fn hash_noise_clouds(x: i32, y: i32, seed: i32) -> f64 {
    let mut h = x.wrapping_mul(374_761_393) ^ y.wrapping_mul(668_265_263) ^ seed;
    h = (h ^ ((h as u32 >> 13) as i32)).wrapping_mul(1_274_126_177);
    let u = (h as u32) ^ ((h as u32) >> 16);
    f64::from(u) / 4_294_967_295.0
}

#[inline]
fn value_noise_clouds(x: f64, y: f64, seed: i32) -> f64 {
    let x0 = x.floor();
    let y0 = y.floor();
    let xi = x0 as i32;
    let yi = y0 as i32;
    let fx = x - x0;
    let fy = y - y0;
    let tx = fx * fx * (3.0 - 2.0 * fx);
    let ty = fy * fy * (3.0 - 2.0 * fy);
    let top = hash_noise_clouds(xi, yi, seed) * (1.0 - tx)
        + hash_noise_clouds(xi.wrapping_add(1), yi, seed) * tx;
    let bot = hash_noise_clouds(xi, yi.wrapping_add(1), seed) * (1.0 - tx)
        + hash_noise_clouds(xi.wrapping_add(1), yi.wrapping_add(1), seed) * tx;
    top * (1.0 - ty) + bot * ty
}

#[inline]
fn fractal_noise_clouds(x: f64, y: f64, seed: i32) -> f64 {
    let mut total = 0.0;
    let mut amp = 0.57;
    let mut freq = 1.0;
    let mut amp_sum = 0.0;
    for oct in 0..3i32 {
        total += value_noise_clouds(x * freq, y * freq, seed.wrapping_add(oct * 1_013)) * amp;
        amp_sum += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    total / amp_sum
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
fn conv_border_px(
    src_rgba: &[u8],
    kf: &[f32; 9],
    bias: f32,
    w: isize,
    h: isize,
    row_stride: usize,
    y: isize,
    x: isize,
    dst: &mut [u8],
    o: usize,
) {
    let mut sr = bias;
    let mut sg = bias;
    let mut sb = bias;
    let mut ki = 0usize;
    for ky in -1..=1 {
        let sy = (y + ky).clamp(0, h - 1) as usize;
        let row = sy * row_stride;
        for kx in -1..=1 {
            let sx = (x + kx).clamp(0, w - 1) as usize * 4;
            let kv = kf[ki];
            ki += 1;
            sr += f32::from(src_rgba[row + sx]) * kv;
            sg += f32::from(src_rgba[row + sx + 1]) * kv;
            sb += f32::from(src_rgba[row + sx + 2]) * kv;
        }
    }
    let o_px = &mut dst[o..o + 4];
    o_px[0] = clamp_u8_ties_even_f32(sr);
    o_px[1] = clamp_u8_ties_even_f32(sg);
    o_px[2] = clamp_u8_ties_even_f32(sb);
    o_px[3] = src_rgba[(y as usize) * row_stride + (x as usize) * 4 + 3];
}

/// 공간 픽셀 필터 커널 (`studio-advanced-pixel-filters.ts` 6종 0-diff 호환).
pub fn apply_spatial_pixel_filter(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    width: u32,
    height: u32,
    filter_kind: u32,
    params: &[f32],
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if src_rgba.len() < rgba_len || dst_rgba.len() < rgba_len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: dst_rgba.len().min(src_rgba.len()),
        });
    }
    let w_px = width as usize;
    let h_px = height as usize;
    let w = width as isize;
    let h = height as isize;

    match filter_kind {
        0 => {
            let dilate = params.first().copied().unwrap_or(0.0) >= 0.5;
            let r = (params.get(1).copied().unwrap_or(1.0).round() as usize).clamp(1, 4);
            apply_morphology_separable(
                &src_rgba[..rgba_len],
                &mut dst_rgba[..rgba_len],
                w_px,
                h_px,
                r,
                dilate,
            );
        }
        1 => {
            if params.len() < 3 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let dx = f64::from(params[0]).round() as isize;
            let dy = f64::from(params[1]).round() as isize;
            let wrap_mode = params[2] as u32;
            dst_rgba[..rgba_len].fill(0);
            for y in 0..h {
                for x in 0..w {
                    let mut sx = x - dx;
                    let mut sy = y - dy;
                    let o = ((y * w + x) as usize) * 4;
                    if wrap_mode == 1 {
                        sx = sx.rem_euclid(w);
                        sy = sy.rem_euclid(h);
                    } else if wrap_mode == 2 {
                        sx = sx.clamp(0, w - 1);
                        sy = sy.clamp(0, h - 1);
                    } else if sx < 0 || sx >= w || sy < 0 || sy >= h {
                        continue;
                    }
                    let si = ((sy * w + sx) as usize) * 4;
                    dst_rgba[o..o + 4].copy_from_slice(&src_rgba[si..si + 4]);
                }
            }
        }
        2 => {
            if params.len() < 11 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let raw_div = params[9];
            let inv_div = if raw_div.abs() < 1e-4 {
                1.0
            } else {
                1.0 / raw_div
            };
            let kf = [
                params[0] * inv_div,
                params[1] * inv_div,
                params[2] * inv_div,
                params[3] * inv_div,
                params[4] * inv_div,
                params[5] * inv_div,
                params[6] * inv_div,
                params[7] * inv_div,
                params[8] * inv_div,
            ];
            let bias = params[10];
            let row_stride = w_px * 4;
            if w_px < 3 || h_px < 3 {
                for y in 0..h {
                    for x in 0..w {
                        conv_border_px(
                            src_rgba,
                            &kf,
                            bias,
                            w,
                            h,
                            row_stride,
                            y,
                            x,
                            dst_rgba,
                            ((y * w + x) as usize) * 4,
                        );
                    }
                }
            } else {
                for &(by, row_off) in &[(0isize, 0usize), (h - 1, (h_px - 1) * row_stride)] {
                    for x in 0..w {
                        conv_border_px(
                            src_rgba,
                            &kf,
                            bias,
                            w,
                            h,
                            row_stride,
                            by,
                            x,
                            dst_rgba,
                            row_off + (x as usize) * 4,
                        );
                    }
                }
                for y in 1..h_px - 1 {
                    let top = &src_rgba[(y - 1) * row_stride..y * row_stride];
                    let mid = &src_rgba[y * row_stride..(y + 1) * row_stride];
                    let bot = &src_rgba[(y + 1) * row_stride..(y + 2) * row_stride];
                    let out_row = &mut dst_rgba[y * row_stride..(y + 1) * row_stride];
                    for &(bx, out_off) in &[(0isize, 0usize), (w - 1, (w_px - 1) * 4)] {
                        conv_border_px(
                            src_rgba, &kf, bias, w, h, row_stride, y as isize, bx, out_row, out_off,
                        );
                    }
                    for x in 1..w_px - 1 {
                        let c0 = (x - 1) * 4;
                        let c1 = x * 4;
                        let t = &top[c0..c0 + 12];
                        let m = &mid[c0..c0 + 12];
                        let b = &bot[c0..c0 + 12];
                        let out_px = &mut out_row[c1..c1 + 4];
                        for c in 0..3usize {
                            let s = bias
                                + f32::from(t[c]) * kf[0]
                                + f32::from(t[4 + c]) * kf[1]
                                + f32::from(t[8 + c]) * kf[2]
                                + f32::from(m[c]) * kf[3]
                                + f32::from(m[4 + c]) * kf[4]
                                + f32::from(m[8 + c]) * kf[5]
                                + f32::from(b[c]) * kf[6]
                                + f32::from(b[4 + c]) * kf[7]
                                + f32::from(b[8 + c]) * kf[8];
                            out_px[c] = clamp_u8_ties_even_f32(s);
                        }
                        out_px[3] = m[7];
                    }
                }
            }
        }
        3 => {
            if params.len() < 3 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let sobel = params[0] < 0.5;
            let threshold = params[1].clamp(0.0, 255.0);
            let thresh_sq = threshold * threshold;
            let invert = params[2] >= 0.5;
            let row_stride = w_px * 4;
            let luma_stride = w_px + 2;

            with_kernel_scratch(|pool| {
                let buf = pool.slice_f32_a(luma_stride * 3, false);
                let (mut r0, rest) = buf.split_at_mut(luma_stride);
                let (mut r1, mut r2) = rest.split_at_mut(luma_stride);

                fill_padded_luma_row(&src_rgba[..row_stride], w_px, r0);
                r1.copy_from_slice(r0);
                if h_px > 1 {
                    fill_padded_luma_row(&src_rgba[row_stride..row_stride * 2], w_px, r2);
                } else {
                    r2.copy_from_slice(r0);
                }

                for y in 0..h_px {
                    let src_row = &src_rgba[y * row_stride..(y + 1) * row_stride];
                    let dst_row = &mut dst_rgba[y * row_stride..(y + 1) * row_stride];
                    edge_detect_row(
                        r0, r1, r2, src_row, dst_row, threshold, thresh_sq, sobel, invert,
                    );
                    if y + 1 < h_px {
                        (r0, r1, r2) = (r1, r2, r0);
                        let next_y = (y + 2).min(h_px - 1);
                        if y + 2 < h_px {
                            fill_padded_luma_row(
                                &src_rgba[next_y * row_stride..(next_y + 1) * row_stride],
                                w_px,
                                r2,
                            );
                        } else {
                            r2.copy_from_slice(r1);
                        }
                    }
                }
            });
        }
        4 => {
            let strength = params.first().copied().unwrap_or(1.0).clamp(0.0, 1.0);
            let mut hist = [0u32; 256];
            let src_active = &src_rgba[..rgba_len];
            let dst_active = &mut dst_rgba[..rgba_len];
            for px in src_active.as_chunks::<4>().0 {
                hist[fast_luma_round_u8(px[0], px[1], px[2])] += 1;
            }
            let mut cdf = [0u32; 256];
            let mut acc = 0u32;
            let mut cdf_min = 0u32;
            for i in 0..256 {
                acc += hist[i];
                cdf[i] = acc;
                if cdf_min == 0 && acc > 0 {
                    cdf_min = acc;
                }
            }
            let denom = (pixel_count as i32) - (cdf_min as i32);
            let mut scale_lut = [1.0f32; 256];
            if denom > 0 {
                let inv_denom = 255.0_f32 / (denom as f32);
                scale_lut[0] = 1.0 - strength;
                for i in 1..256 {
                    let eq_v = ((cdf[i].saturating_sub(cdf_min) as f32) * inv_denom + 0.5)
                        .floor()
                        .clamp(0.0, 255.0);
                    let ratio = eq_v / (i as f32);
                    scale_lut[i] = 1.0 + (ratio - 1.0) * strength;
                }
            }
            for (dst_px, src_px) in dst_active
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(src_active.as_chunks::<4>().0.iter())
            {
                let scale = scale_lut[fast_luma_round_u8(src_px[0], src_px[1], src_px[2])];
                dst_px[0] = clamp_u8_ties_even_f32(f32::from(src_px[0]) * scale);
                dst_px[1] = clamp_u8_ties_even_f32(f32::from(src_px[1]) * scale);
                dst_px[2] = clamp_u8_ties_even_f32(f32::from(src_px[2]) * scale);
                dst_px[3] = src_px[3];
            }
        }
        5 => {
            if params.len() < 4 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let scale = f64::from(params[0]).clamp(8.0, 512.0);
            let inv_scale = 1.0 / scale;
            let seed = params[1].round() as i32;
            let amount = params[2].clamp(0.0, 1.0);
            let blend_mode = params[3] as u32;
            let active_src = &src_rgba[..rgba_len];
            let active_dst = &mut dst_rgba[..rgba_len];
            for y in 0..h_px {
                let yf = (y as f64) * inv_scale;
                let row_s = &active_src[y * w_px * 4..(y + 1) * w_px * 4];
                let row_d = &mut active_dst[y * w_px * 4..(y + 1) * w_px * 4];
                for (x, (dp, sp)) in row_d
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                    .zip(row_s.as_chunks::<4>().0.iter())
                    .enumerate()
                {
                    let noise = fractal_noise_clouds((x as f64) * inv_scale, yf, seed) as f32;
                    for c in 0..3 {
                        let orig = f32::from(sp[c]);
                        let base = orig * (1.0 / 255.0);
                        let blended = if blend_mode == 1 {
                            255.0 * base * (0.5 + noise * 0.5)
                        } else if blend_mode == 2 {
                            255.0 * (1.0 - (1.0 - base) * (1.0 - noise))
                        } else if base < 0.5 {
                            255.0 * (2.0 * base * noise)
                        } else {
                            255.0 * (1.0 - 2.0 * (1.0 - base) * (1.0 - noise))
                        };
                        dp[c] = clamp_u8_ties_even_f32(orig + (blended - orig) * amount);
                    }
                    dp[3] = sp[3];
                }
            }
        }
        _ => {
            return Err(DrawingCoreError::InvalidParameter {
                name: "filter_kind",
            })
        }
    }
    Ok(pixel_count)
}
