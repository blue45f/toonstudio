//! 프로덕션 공간 픽셀 필터(모폴로지 · 오프셋 · 3x3 컨볼루션 · 엣지 검출 · 히스토그램 평활화 · 구름 노이즈) 커널.
//!
//! - `studio-advanced-pixel-filters.ts` 6종 공간 픽셀 연산과 0-LSB 일치하는 `#![deny(unsafe_code)]` 안전 Rust 커널.

use crate::production_tonal_filter_kernel::clamp_u8_ties_even_f32;
use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32 as wasm_simd;
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64 as wasm_simd;

const LUMA_R_F32: f32 = 0.299;
const LUMA_G_F32: f32 = 0.587;
const LUMA_B_F32: f32 = 0.114;

fn fold_byte_slice_in_place(dst: &mut [u8], src: &[u8], dilate: bool) {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        use wasm_simd::*;
        let n = dst.len().min(src.len());
        let (d_chunks, d_tail) = dst[..n].as_chunks_mut::<16>();
        let (s_chunks, s_tail) = src[..n].as_chunks::<16>();
        for (dc, sc) in d_chunks.iter_mut().zip(s_chunks.iter()) {
            let dv = u8x16(
                dc[0], dc[1], dc[2], dc[3], dc[4], dc[5], dc[6], dc[7],
                dc[8], dc[9], dc[10], dc[11], dc[12], dc[13], dc[14], dc[15],
            );
            let sv = u8x16(
                sc[0], sc[1], sc[2], sc[3], sc[4], sc[5], sc[6], sc[7],
                sc[8], sc[9], sc[10], sc[11], sc[12], sc[13], sc[14], sc[15],
            );
            let r = if dilate { u8x16_max(dv, sv) } else { u8x16_min(dv, sv) };
            *dc = [
                u8x16_extract_lane::<0>(r), u8x16_extract_lane::<1>(r),
                u8x16_extract_lane::<2>(r), u8x16_extract_lane::<3>(r),
                u8x16_extract_lane::<4>(r), u8x16_extract_lane::<5>(r),
                u8x16_extract_lane::<6>(r), u8x16_extract_lane::<7>(r),
                u8x16_extract_lane::<8>(r), u8x16_extract_lane::<9>(r),
                u8x16_extract_lane::<10>(r), u8x16_extract_lane::<11>(r),
                u8x16_extract_lane::<12>(r), u8x16_extract_lane::<13>(r),
                u8x16_extract_lane::<14>(r), u8x16_extract_lane::<15>(r),
            ];
        }
        if dilate {
            for (d, &s) in d_tail.iter_mut().zip(s_tail.iter()) {
                *d = (*d).max(s);
            }
        } else {
            for (d, &s) in d_tail.iter_mut().zip(s_tail.iter()) {
                *d = (*d).min(s);
            }
        }
        return;
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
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

fn morph_horiz_3tap(out: &mut [u8], a: &[u8], b: &[u8], c: &[u8], dilate: bool) {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        use wasm_simd::*;
        let n = out.len().min(a.len()).min(b.len()).min(c.len());
        let (o_chunks, o_tail) = out[..n].as_chunks_mut::<16>();
        let (a_chunks, a_tail) = a[..n].as_chunks::<16>();
        let (b_chunks, b_tail) = b[..n].as_chunks::<16>();
        let (c_chunks, c_tail) = c[..n].as_chunks::<16>();
        for (((oc, ac), bc), cc) in o_chunks.iter_mut().zip(a_chunks.iter()).zip(b_chunks.iter()).zip(c_chunks.iter()) {
            let va = u8x16(
                ac[0], ac[1], ac[2], ac[3], ac[4], ac[5], ac[6], ac[7],
                ac[8], ac[9], ac[10], ac[11], ac[12], ac[13], ac[14], ac[15],
            );
            let vb = u8x16(
                bc[0], bc[1], bc[2], bc[3], bc[4], bc[5], bc[6], bc[7],
                bc[8], bc[9], bc[10], bc[11], bc[12], bc[13], bc[14], bc[15],
            );
            let vc = u8x16(
                cc[0], cc[1], cc[2], cc[3], cc[4], cc[5], cc[6], cc[7],
                cc[8], cc[9], cc[10], cc[11], cc[12], cc[13], cc[14], cc[15],
            );
            let r = if dilate { u8x16_max(u8x16_max(va, vb), vc) } else { u8x16_min(u8x16_min(va, vb), vc) };
            *oc = [
                u8x16_extract_lane::<0>(r), u8x16_extract_lane::<1>(r),
                u8x16_extract_lane::<2>(r), u8x16_extract_lane::<3>(r),
                u8x16_extract_lane::<4>(r), u8x16_extract_lane::<5>(r),
                u8x16_extract_lane::<6>(r), u8x16_extract_lane::<7>(r),
                u8x16_extract_lane::<8>(r), u8x16_extract_lane::<9>(r),
                u8x16_extract_lane::<10>(r), u8x16_extract_lane::<11>(r),
                u8x16_extract_lane::<12>(r), u8x16_extract_lane::<13>(r),
                u8x16_extract_lane::<14>(r), u8x16_extract_lane::<15>(r),
            ];
        }
        if dilate {
            for (((d, &av), &bv), &cv) in o_tail.iter_mut().zip(a_tail.iter()).zip(b_tail.iter()).zip(c_tail.iter()) {
                *d = av.max(bv).max(cv);
            }
        } else {
            for (((d, &av), &bv), &cv) in o_tail.iter_mut().zip(a_tail.iter()).zip(b_tail.iter()).zip(c_tail.iter()) {
                *d = av.min(bv).min(cv);
            }
        }
        return;
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    if dilate {
        for (((d, &av), &bv), &cv) in out.iter_mut().zip(a.iter()).zip(b.iter()).zip(c.iter()) {
            *d = av.max(bv).max(cv);
        }
    } else {
        for (((d, &av), &bv), &cv) in out.iter_mut().zip(a.iter()).zip(b.iter()).zip(c.iter()) {
            *d = av.min(bv).min(cv);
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
        morph_horiz_3tap(
            out,
            &pad[..row_bytes],
            &pad[4..4 + row_bytes],
            &pad[8..8 + row_bytes],
            dilate,
        );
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
    let (dst_px_all, _) = dst_row.as_chunks_mut::<4>();
    let (src_px_all, _) = src_row.as_chunks::<4>();
    let w = dst_px_all.len();
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    let x_start = {
        use wasm_simd::*;
        let wm = f32x4_splat(w_mid);
        let zero = f32x4_splat(0.0);
        let c255 = f32x4_splat(255.0);
        let thresh_v = f32x4_splat(threshold);
        let thresh_sq_v = f32x4_splat(thresh_sq);
        let use_thresh = f32x4_le(thresh_v, zero);
        let mut x = 0usize;
        while x + 4 <= w {
            let tw = &top[x..x + 6];
            let mw = &mid[x..x + 6];
            let bw = &bot[x..x + 6];
            let t0 = f32x4(tw[0], tw[1], tw[2], tw[3]);
            let t1 = f32x4(tw[1], tw[2], tw[3], tw[4]);
            let t2 = f32x4(tw[2], tw[3], tw[4], tw[5]);
            let m0 = f32x4(mw[0], mw[1], mw[2], mw[3]);
            let m2 = f32x4(mw[2], mw[3], mw[4], mw[5]);
            let b0 = f32x4(bw[0], bw[1], bw[2], bw[3]);
            let b1 = f32x4(bw[1], bw[2], bw[3], bw[4]);
            let b2 = f32x4(bw[2], bw[3], bw[4], bw[5]);
            let sx = f32x4_add(f32x4_add(f32x4_sub(t2, t0), f32x4_mul(wm, f32x4_sub(m2, m0))), f32x4_sub(b2, b0));
            let sy = f32x4_sub(
                f32x4_add(f32x4_add(b0, f32x4_mul(wm, b1)), b2),
                f32x4_add(f32x4_add(t0, f32x4_mul(wm, t1)), t2),
            );
            let mag_sq = f32x4_add(f32x4_mul(sx, sx), f32x4_mul(sy, sy));
            let keep = v128_or(use_thresh, f32x4_ge(mag_sq, thresh_sq_v));
            let edge = v128_and(f32x4_pmin(f32x4_sqrt(mag_sq), c255), keep);
            let fin = if invert { f32x4_sub(c255, edge) } else { edge };
            let q = i32x4_max(i32x4_min(i32x4_trunc_sat_f32x4(f32x4_nearest(fin)), i32x4_splat(255)), i32x4_splat(0));
            let v0 = i32x4_extract_lane::<0>(q) as u8;
            let v1 = i32x4_extract_lane::<1>(q) as u8;
            let v2 = i32x4_extract_lane::<2>(q) as u8;
            let v3 = i32x4_extract_lane::<3>(q) as u8;
            dst_px_all[x] = [v0, v0, v0, src_px_all[x][3]];
            dst_px_all[x + 1] = [v1, v1, v1, src_px_all[x + 1][3]];
            dst_px_all[x + 2] = [v2, v2, v2, src_px_all[x + 2][3]];
            dst_px_all[x + 3] = [v3, v3, v3, src_px_all[x + 3][3]];
            x += 4;
        }
        x
    };
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    let x_start = 0usize;
    for x in x_start..w {
        let sx = (top[x + 2] - top[x]) + w_mid * (mid[x + 2] - mid[x]) + (bot[x + 2] - bot[x]);
        let sy = (bot[x] + w_mid * bot[x + 1] + bot[x + 2]) - (top[x] + w_mid * top[x + 1] + top[x + 2]);
        let mag_sq = sx * sx + sy * sy;
        let edge_v = if threshold <= 0.0 || mag_sq >= thresh_sq {
            mag_sq.sqrt().min(255.0)
        } else {
            0.0
        };
        let final_v = if invert { 255.0 - edge_v } else { edge_v };
        let v = clamp_u8_ties_even_f32(final_v);
        dst_px_all[x] = [v, v, v, src_px_all[x][3]];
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
