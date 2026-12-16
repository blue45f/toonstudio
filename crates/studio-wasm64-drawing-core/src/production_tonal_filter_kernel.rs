//! 프로덕션 톤 보정 · 색공간(CIELAB) · 256빈 히스토그램 · 선명도/디헤이즈 · 박스 블러 커널.
//!
//! - `studio-levels.ts`, `studio-curves.ts`, `studio-gradient-map.ts`, `studio-color-balance.ts`,
//!   `studio-channel-mixer.ts`, `studio-lab-color.ts`, `studio-histogram.ts`, `studio-clarity.ts`,
//!   `studio-image-blur.ts`, `studio-filters.ts` 호환 안전 Rust 커널.

use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

const LUMA_R: f64 = 0.299;
const LUMA_G: f64 = 0.587;
const LUMA_B: f64 = 0.114;

const LUMA_R_F32: f32 = 0.299;
const LUMA_G_F32: f32 = 0.587;
const LUMA_B_F32: f32 = 0.114;

const D65_XN: f64 = 0.95047;
const D65_YN: f64 = 1.0;
const D65_ZN: f64 = 1.08883;

#[inline(always)]
pub(crate) fn clamp_u8_ties_even_f32(v: f32) -> u8 {
    // trunc_sat(round_ties_even)로 NaN·±Inf 처리와 0..=255 클램프를 4명령어로 축약한다.
    (v.round_ties_even() as i32).clamp(0, 255) as u8
}

#[inline]
pub(crate) fn js_math_round_u8(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        return 0;
    }
    if v >= 255.0 {
        return 255;
    }
    (v + 0.5).floor() as u8
}

/// 256단 RGB LUT 제자리 적용 (`luma_indexed == false`: Levels/Curves, `true`: GradientMap).
pub fn apply_rgb_lut256_in_place(
    rgba: &mut [u8],
    lut_rgb_768: &[u8],
    luma_indexed: bool,
) -> Result<usize, DrawingCoreError> {
    if !rgba.len().is_multiple_of(4) || lut_rgb_768.len() < 768 {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: 768,
            actual: lut_rgb_768.len(),
        });
    }
    let pixels = rgba.len() / 4;
    if !luma_indexed {
        let lut_r = &lut_rgb_768[0..256];
        let lut_g = &lut_rgb_768[256..512];
        let lut_b = &lut_rgb_768[512..768];
        for p in 0..pixels {
            let i = p * 4;
            rgba[i] = lut_r[rgba[i] as usize];
            rgba[i + 1] = lut_g[rgba[i + 1] as usize];
            rgba[i + 2] = lut_b[rgba[i + 2] as usize];
        }
    } else {
        for p in 0..pixels {
            let i = p * 4;
            let lum = LUMA_R * f64::from(rgba[i])
                + LUMA_G * f64::from(rgba[i + 1])
                + LUMA_B * f64::from(rgba[i + 2]);
            let idx = (js_math_round_u8(lum) as usize) * 3;
            rgba[i] = lut_rgb_768[idx];
            rgba[i + 1] = lut_rgb_768[idx + 1];
            rgba[i + 2] = lut_rgb_768[idx + 2];
        }
    }
    Ok(pixels)
}

#[inline(always)]
fn fast_luma_idx_u8(r: u8, g: u8, b: u8) -> usize {
    // 19595 + 38470 + 7471 == 65536 이므로 0..=255 범위가 컴파일 타임에 보장된다.
    (((19_595u32 * u32::from(r) + 38_470u32 * u32::from(g) + 7_471u32 * u32::from(b) + 32_768)
        >> 16) as usize)
        & 255
}

#[inline(never)]
fn fill_clarity_horiz_row_u16(src_row: &[u8], w: usize, r: usize, dst: &mut [u16]) {
    let mut sr = 0u16;
    let mut sg = 0u16;
    let mut sb = 0u16;
    let wi = w as isize;
    let ri = r as isize;
    for k in -ri..=ri {
        let sx = k.clamp(0, wi - 1) as usize * 4;
        sr += u16::from(src_row[sx]);
        sg += u16::from(src_row[sx + 1]);
        sb += u16::from(src_row[sx + 2]);
    }
    dst[0] = sr;
    dst[1] = sg;
    dst[2] = sb;
    for x in 1..w {
        let add = (x + r).min(w - 1) * 4;
        let sub = x.saturating_sub(r + 1) * 4;
        sr = sr + u16::from(src_row[add]) - u16::from(src_row[sub]);
        sg = sg + u16::from(src_row[add + 1]) - u16::from(src_row[sub + 1]);
        sb = sb + u16::from(src_row[add + 2]) - u16::from(src_row[sub + 2]);
        let d = x * 3;
        dst[d] = sr;
        dst[d + 1] = sg;
        dst[d + 2] = sb;
    }
}

#[allow(clippy::too_many_arguments)]
fn apply_clarity_dehaze_sliding_in_place(
    rgba: &mut [u8],
    w: usize,
    h: usize,
    clarity: f32,
    dehaze: f32,
) {
    const R: usize = 5;
    const WIN_ROWS: usize = 2 * R + 1;
    const INV_WIN_SQ: f32 = 1.0 / ((WIN_ROWS * WIN_ROWS) as f32);
    let row_stride_rgba = w * 4;
    let row_stride_rgb = w * 3;

    let amount = clarity * 0.01;
    let do_dehaze = dehaze > 0.0;
    let unit = dehaze * 0.01;
    let contrast = 1.0 + unit * 0.6;
    let sat = 1.0 + unit * 0.3;

    with_kernel_scratch(|pool| {
        let ring = ensure_aligned_slice(&mut pool.u16_a, WIN_ROWS * row_stride_rgb, false);
        let col_sums = ensure_aligned_slice(&mut pool.i32_a, row_stride_rgb, false);

        col_sums.fill(0);
        let mut max_computed_y: isize = -1;
        for ky in -(R as isize)..=(R as isize) {
            let sy = ky.clamp(0, (h - 1) as isize) as usize;
            let slot = (sy % WIN_ROWS) * row_stride_rgb;
            if (sy as isize) > max_computed_y {
                let s_off = sy * row_stride_rgba;
                fill_clarity_horiz_row_u16(
                    &rgba[s_off..s_off + row_stride_rgba],
                    w,
                    R,
                    &mut ring[slot..slot + row_stride_rgb],
                );
                max_computed_y = sy as isize;
            }
            for (acc, &v) in col_sums
                .iter_mut()
                .zip(ring[slot..slot + row_stride_rgb].iter())
            {
                *acc += i32::from(v);
            }
        }
        let mut max_computed_y = max_computed_y as usize;

        for y in 0..h {
            let row_off = y * row_stride_rgba;
            let row_rgba = &mut rgba[row_off..row_off + row_stride_rgba];
            for (px, sum3) in row_rgba
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(col_sums.as_chunks::<3>().0.iter())
            {
                let r = f32::from(px[0]);
                let g = f32::from(px[1]);
                let b = f32::from(px[2]);
                let lum = LUMA_R_F32 * r + LUMA_G_F32 * g + LUMA_B_F32 * b;
                let mid_w = 1.0 - (lum * (2.0 / 255.0) - 1.0).abs();
                let k = amount * mid_w;
                let cr = clamp_u8_ties_even_f32(r + (r - (sum3[0] as f32) * INV_WIN_SQ) * k);
                let cg = clamp_u8_ties_even_f32(g + (g - (sum3[1] as f32) * INV_WIN_SQ) * k);
                let cb = clamp_u8_ties_even_f32(b + (b - (sum3[2] as f32) * INV_WIN_SQ) * k);
                if do_dehaze {
                    let dr = (f32::from(cr) - 128.0) * contrast + 128.0;
                    let dg = (f32::from(cg) - 128.0) * contrast + 128.0;
                    let db = (f32::from(cb) - 128.0) * contrast + 128.0;
                    let l = LUMA_R_F32 * dr + LUMA_G_F32 * dg + LUMA_B_F32 * db;
                    px[0] = clamp_u8_ties_even_f32(l + (dr - l) * sat);
                    px[1] = clamp_u8_ties_even_f32(l + (dg - l) * sat);
                    px[2] = clamp_u8_ties_even_f32(l + (db - l) * sat);
                } else {
                    px[0] = cr;
                    px[1] = cg;
                    px[2] = cb;
                }
            }

            if y + 1 < h {
                let sub_y = y.saturating_sub(R);
                let sub_slot = (sub_y % WIN_ROWS) * row_stride_rgb;
                let add_y = (y + R + 1).min(h - 1);
                let add_slot = (add_y % WIN_ROWS) * row_stride_rgb;
                if add_y > max_computed_y {
                    let s_off = add_y * row_stride_rgba;
                    fill_clarity_horiz_row_u16(
                        &rgba[s_off..s_off + row_stride_rgba],
                        w,
                        R,
                        &mut ring[add_slot..add_slot + row_stride_rgb],
                    );
                    max_computed_y = add_y;
                }
                for ((acc, &av), &sv) in col_sums
                    .iter_mut()
                    .zip(ring[add_slot..add_slot + row_stride_rgb].iter())
                    .zip(ring[sub_slot..sub_slot + row_stride_rgb].iter())
                {
                    *acc += i32::from(av) - i32::from(sv);
                }
            }
        }
    });
}

/// 분리형 RGB 박스 블러 (`studio-image-blur.ts` `boxBlurRgb` 4-채널 스트라이드 `f32` 호환).
pub fn box_blur_rgb_stride4(
    src_rgba_f32: &[f32],
    dst_rgba_f32: &mut [f32],
    width: u32,
    height: u32,
    radius: u32,
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let len = checked_rgba_len(width, height)?;
    if src_rgba_f32.len() < len || dst_rgba_f32.len() < len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: len,
            actual: dst_rgba_f32.len().min(src_rgba_f32.len()),
        });
    }
    let w = width as usize;
    let h = height as usize;
    let r = (radius.min(128)) as usize;
    let inv = 1.0f32 / ((2 * r + 1) as f32);
    let row_stride = w * 4;

    with_kernel_scratch(|pool| {
        let tmp = ensure_aligned_slice(&mut pool.f32_a, len, false);
        let col_sums = ensure_aligned_slice(&mut pool.f32_b, row_stride, false);

        for y in 0..h {
            let row = y * row_stride;
            let src_row = &src_rgba_f32[row..row + row_stride];
            let tmp_row = &mut tmp[row..row + row_stride];
            for ch in 0..3usize {
                let mut sum = 0.0f32;
                for k in -(r as isize)..=(r as isize) {
                    let sx = k.clamp(0, (w - 1) as isize) as usize;
                    sum += src_row[sx * 4 + ch];
                }
                tmp_row[ch] = sum * inv;
                for x in 1..w {
                    let add_x = (x + r).min(w - 1);
                    let sub_x = x.saturating_sub(r + 1);
                    sum += src_row[add_x * 4 + ch] - src_row[sub_x * 4 + ch];
                    tmp_row[x * 4 + ch] = sum * inv;
                }
            }
        }

        // 행 단위 스캔으로 수직 패스 열 스트라이드 캐시 미스를 제거한다.
        let r1 = (r + 1) as f32;
        for (acc, &v) in col_sums.iter_mut().zip(tmp[..row_stride].iter()) {
            *acc = v * r1;
        }
        for ky in 1..=r {
            let sy = ky.min(h - 1) * row_stride;
            for (acc, &v) in col_sums.iter_mut().zip(tmp[sy..sy + row_stride].iter()) {
                *acc += v;
            }
        }
        for y in 0..h {
            let out_row = &mut dst_rgba_f32[y * row_stride..(y + 1) * row_stride];
            for (out_px, acc_px) in out_row
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(col_sums.as_chunks::<4>().0.iter())
            {
                out_px[0] = acc_px[0] * inv;
                out_px[1] = acc_px[1] * inv;
                out_px[2] = acc_px[2] * inv;
            }
            if y + 1 < h {
                let sub_y = y.saturating_sub(r) * row_stride;
                let add_y = (y + r + 1).min(h - 1) * row_stride;
                for ((acc, &add_v), &sub_v) in col_sums
                    .iter_mut()
                    .zip(tmp[add_y..add_y + row_stride].iter())
                    .zip(tmp[sub_y..sub_y + row_stride].iter())
                {
                    *acc += add_v - sub_v;
                }
            }
        }
    });
    Ok(pixel_count)
}

/// 통합 톤/컬러 연산 제자리 실행기 (`ColorBalance=0`, `ChannelMixer=1`, `ClarityDehaze=2`, `Temperature=3`, `Sharpen=4`, `InkThreshold=5`, `Duotone=6`).
pub fn apply_tonal_color_op_in_place(
    rgba: &mut [u8],
    width: u32,
    height: u32,
    op_kind: u32,
    params: &[f32],
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if rgba.len() < rgba_len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: rgba.len(),
        });
    }

    match op_kind {
        0 => {
            if params.len() < 10 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let preserve_lum = params[9] >= 0.5;
            const SCALE: f32 = 1.275;
            let active = &mut rgba[..rgba_len];
            let curve_weights = |idx: usize| -> (f32, f32, f32) {
                let t = (idx as f32) * (1.0 / 255.0);
                let u = 1.0 - t;
                let mid = 2.0 * t - 1.0;
                (u * u, (1.0 - mid * mid).max(0.0), t * t)
            };

            if !preserve_lum {
                let mut lut = [[0i32; 3]; 256];
                for (idx, dst) in lut.iter_mut().enumerate() {
                    let (sw, mw, hw) = curve_weights(idx);
                    dst[0] = ((sw * params[0] + mw * params[3] + hw * params[6]) * SCALE * 65_536.0)
                        .round_ties_even() as i32;
                    dst[1] = ((sw * params[1] + mw * params[4] + hw * params[7]) * SCALE * 65_536.0)
                        .round_ties_even() as i32;
                    dst[2] = ((sw * params[2] + mw * params[5] + hw * params[8]) * SCALE * 65_536.0)
                        .round_ties_even() as i32;
                }
                for px in active.as_chunks_mut::<4>().0 {
                    let d = lut[fast_luma_idx_u8(px[0], px[1], px[2])];
                    px[0] = (((i32::from(px[0]) << 16) + d[0] + 32_768) >> 16).clamp(0, 255) as u8;
                    px[1] = (((i32::from(px[1]) << 16) + d[1] + 32_768) >> 16).clamp(0, 255) as u8;
                    px[2] = (((i32::from(px[2]) << 16) + d[2] + 32_768) >> 16).clamp(0, 255) as u8;
                }
            } else {
                let mut lut = [[0.0f32; 3]; 256];
                for (idx, dst) in lut.iter_mut().enumerate() {
                    let (sw, mw, hw) = curve_weights(idx);
                    dst[0] = (sw * params[0] + mw * params[3] + hw * params[6]) * SCALE;
                    dst[1] = (sw * params[1] + mw * params[4] + hw * params[7]) * SCALE;
                    dst[2] = (sw * params[2] + mw * params[5] + hw * params[8]) * SCALE;
                }
                for px in active.as_chunks_mut::<4>().0 {
                    let r = f32::from(px[0]);
                    let g = f32::from(px[1]);
                    let b = f32::from(px[2]);
                    let luma = LUMA_R_F32 * r + LUMA_G_F32 * g + LUMA_B_F32 * b;
                    let li = ((luma.round_ties_even() as usize).min(255)) & 255;
                    let d = lut[li];
                    let mut nr = r + d[0];
                    let mut ng = g + d[1];
                    let mut nb = b + d[2];
                    let shifted = LUMA_R_F32 * nr + LUMA_G_F32 * ng + LUMA_B_F32 * nb;
                    if shifted > 0.0 {
                        let k = luma / shifted;
                        nr *= k;
                        ng *= k;
                        nb *= k;
                    }
                    px[0] = clamp_u8_ties_even_f32(nr);
                    px[1] = clamp_u8_ties_even_f32(ng);
                    px[2] = clamp_u8_ties_even_f32(nb);
                }
            }
        }
        1 => {
            if params.len() < 13 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let mono = params[12] >= 0.5;
            let (rr, rg, rb, rc) = (params[0], params[1], params[2], params[3] * 255.0);
            let (gr, gg, gb, gc) = if mono {
                (rr, rg, rb, rc)
            } else {
                (params[4], params[5], params[6], params[7] * 255.0)
            };
            let (br, bg, bb, bc) = if mono {
                (rr, rg, rb, rc)
            } else {
                (params[8], params[9], params[10], params[11] * 255.0)
            };
            for px in rgba[..rgba_len].as_chunks_mut::<4>().0 {
                let r = f32::from(px[0]);
                let g = f32::from(px[1]);
                let b = f32::from(px[2]);
                px[0] = clamp_u8_ties_even_f32(r * rr + g * rg + b * rb + rc);
                px[1] = clamp_u8_ties_even_f32(r * gr + g * gg + b * gb + gc);
                px[2] = clamp_u8_ties_even_f32(r * br + g * bg + b * bb + bc);
            }
        }
        2 => {
            if params.len() < 2 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let clarity = params[0].clamp(-100.0, 100.0);
            let dehaze = params[1].clamp(0.0, 100.0);
            if clarity != 0.0 {
                apply_clarity_dehaze_sliding_in_place(
                    &mut rgba[..rgba_len],
                    width as usize,
                    height as usize,
                    clarity,
                    dehaze,
                );
            } else if dehaze > 0.0 {
                let unit = dehaze * 0.01;
                let contrast = 1.0 + unit * 0.6;
                let sat = 1.0 + unit * 0.3;
                for px in rgba[..rgba_len].as_chunks_mut::<4>().0 {
                    let r = (f32::from(px[0]) - 128.0) * contrast + 128.0;
                    let g = (f32::from(px[1]) - 128.0) * contrast + 128.0;
                    let b = (f32::from(px[2]) - 128.0) * contrast + 128.0;
                    let l = LUMA_R_F32 * r + LUMA_G_F32 * g + LUMA_B_F32 * b;
                    px[0] = clamp_u8_ties_even_f32(l + (r - l) * sat);
                    px[1] = clamp_u8_ties_even_f32(l + (g - l) * sat);
                    px[2] = clamp_u8_ties_even_f32(l + (b - l) * sat);
                }
            }
        }
        3 => {
            let shift = params.first().copied().unwrap_or(0.0) * 0.6;
            if shift != 0.0 {
                let mut r_lut = [0u8; 256];
                let mut b_lut = [0u8; 256];
                for i in 0..256 {
                    let vf = i as f32;
                    r_lut[i] = clamp_u8_ties_even_f32(vf + shift);
                    b_lut[i] = clamp_u8_ties_even_f32(vf - shift);
                }
                for px in rgba[..rgba_len].as_chunks_mut::<4>().0 {
                    px[0] = r_lut[px[0] as usize];
                    px[2] = b_lut[px[2] as usize];
                }
            }
        }
        4 => {
            let a = params.first().copied().unwrap_or(0.0).max(0.0);
            if a > 0.0 && width >= 3 && height >= 3 {
                let center = 1.0 + 4.0 * a;
                let w = width as usize;
                let h = height as usize;
                let row_stride = w * 4;
                let active = &mut rgba[..rgba_len];
                with_kernel_scratch(|pool| {
                    let prev_row = ensure_aligned_slice(&mut pool.u8_a, row_stride, false);
                    let curr_row = ensure_aligned_slice(&mut pool.u8_b, row_stride, false);
                    prev_row.copy_from_slice(&active[..row_stride]);
                    curr_row.copy_from_slice(&active[row_stride..row_stride * 2]);
                    for y in 1..h - 1 {
                        let next_off = (y + 1) * row_stride;
                        let out_off = y * row_stride;
                        let (before_next, next_and_after) = active.split_at_mut(next_off);
                        let out_row = &mut before_next[out_off..out_off + row_stride];
                        let next_row = &next_and_after[..row_stride];
                        for x in 1..w - 1 {
                            let i = x * 4;
                            for c in 0..3usize {
                                let v = f32::from(curr_row[i + c]) * center
                                    - a * (f32::from(curr_row[i - 4 + c])
                                        + f32::from(curr_row[i + 4 + c])
                                        + f32::from(prev_row[i + c])
                                        + f32::from(next_row[i + c]));
                                out_row[i + c] = clamp_u8_ties_even_f32(v);
                            }
                        }
                        prev_row.copy_from_slice(curr_row);
                        curr_row.copy_from_slice(next_row);
                    }
                });
            }
        }
        5 => {
            let level = params.first().copied().unwrap_or(0.5).min(1.0);
            if level > 0.0 {
                let cutoff = level * 255.0;
                for px in rgba[..rgba_len].as_chunks_mut::<4>().0 {
                    let lum = LUMA_R_F32 * f32::from(px[0])
                        + LUMA_G_F32 * f32::from(px[1])
                        + LUMA_B_F32 * f32::from(px[2]);
                    let v = if lum < cutoff { 0 } else { 255 };
                    px[0] = v;
                    px[1] = v;
                    px[2] = v;
                }
            }
        }
        6 => {
            if params.len() < 6 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let (lr, lg, lb) = (params[0], params[1], params[2]);
            let (hr, hg, hb) = (params[3], params[4], params[5]);
            let mut lut = [[0u8; 4]; 256];
            for (idx, entry) in lut.iter_mut().enumerate() {
                let t = (idx as f32) * (1.0 / 255.0);
                entry[0] = clamp_u8_ties_even_f32(lr + (hr - lr) * t);
                entry[1] = clamp_u8_ties_even_f32(lg + (hg - lg) * t);
                entry[2] = clamp_u8_ties_even_f32(lb + (hb - lb) * t);
            }
            for px in rgba[..rgba_len].as_chunks_mut::<4>().0 {
                let d = lut[fast_luma_idx_u8(px[0], px[1], px[2])];
                px[0] = d[0];
                px[1] = d[1];
                px[2] = d[2];
            }
        }
        _ => return Err(DrawingCoreError::InvalidParameter { name: "op_kind" }),
    }
    Ok(pixel_count)
}

/// 256-빈 히스토그램 + 통계 (`studio-histogram.ts` 0-diff 호환).
pub fn compute_histogram_256(
    rgba: &[u8],
    width: u32,
    height: u32,
    channel: u32,
    stride: u32,
    out_bins: &mut [u32; 256],
    out_stats: &mut [f64; 6],
) -> Result<u32, DrawingCoreError> {
    let rgba_len = checked_rgba_len(width, height)?;
    if rgba.len() < rgba_len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: rgba.len(),
        });
    }
    if channel > 3 {
        return Err(DrawingCoreError::InvalidParameter { name: "channel" });
    }
    out_bins.fill(0);
    let step = stride.max(1) as usize;
    let w = width as usize;
    let h = height as usize;
    let mut sampled = 0u32;

    let mut y = 0usize;
    while y < h {
        let row = y * w * 4;
        let mut x = 0usize;
        while x < w {
            let i = row + x * 4;
            if rgba[i + 3] != 0 {
                let bin = match channel {
                    1 => rgba[i] as usize,
                    2 => rgba[i + 1] as usize,
                    3 => rgba[i + 2] as usize,
                    _ => js_math_round_u8(
                        LUMA_R * f64::from(rgba[i])
                            + LUMA_G * f64::from(rgba[i + 1])
                            + LUMA_B * f64::from(rgba[i + 2]),
                    ) as usize,
                };
                out_bins[bin] += 1;
                sampled += 1;
            }
            x += step;
        }
        y += step;
    }

    if sampled == 0 {
        *out_stats = [0.0; 6];
        return Ok(0);
    }

    let mut max_v = 0u32;
    let mut weighted_sum = 0.0f64;
    for (v, &cnt) in out_bins.iter().enumerate() {
        if cnt > max_v {
            max_v = cnt;
        }
        weighted_sum += (v as f64) * f64::from(cnt);
    }
    let half = sampled.div_ceil(2);
    let mut acc = 0u32;
    let mut median = 0u32;
    for (v, &cnt) in out_bins.iter().enumerate() {
        acc += cnt;
        if acc >= half {
            median = v as u32;
            break;
        }
    }

    *out_stats = [
        f64::from(max_v),
        weighted_sum / f64::from(sampled),
        f64::from(median),
        f64::from(out_bins[0]),
        f64::from(out_bins[255]),
        f64::from(sampled),
    ];
    Ok(sampled)
}

#[inline]
fn srgb_u8_to_linear(c: u8) -> f64 {
    let v = f64::from(c) / 255.0;
    if v > 0.04045 {
        ((v + 0.055) / 1.055).powf(2.4)
    } else {
        v / 12.92
    }
}

#[inline]
fn linear_to_srgb_u8(v: f64) -> u8 {
    let c = v.clamp(0.0, 1.0);
    let comp = if c > 0.003_130_8 {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    } else {
        12.92 * c
    };
    js_math_round_u8(comp * 255.0)
}

/// sRGB RGBA8 → CIELAB D65 (`[L*, a*, b*, alpha_01]`, `studio-lab-color.ts` 호환).
pub fn srgb_rgba_to_cielab_batch(
    rgba: &[u8],
    out_laba_f32: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    if !rgba.len().is_multiple_of(4) || out_laba_f32.len() < rgba.len() {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba.len(),
            actual: out_laba_f32.len(),
        });
    }
    let pixels = rgba.len() / 4;
    let f = |t: f64| -> f64 {
        if t > 0.008_856 {
            t.powf(1.0 / 3.0)
        } else {
            7.787 * t + 16.0 / 116.0
        }
    };
    for p in 0..pixels {
        let i = p * 4;
        let lr = srgb_u8_to_linear(rgba[i]);
        let lg = srgb_u8_to_linear(rgba[i + 1]);
        let lb = srgb_u8_to_linear(rgba[i + 2]);
        let x = lr * 0.412_456_4 + lg * 0.357_576_1 + lb * 0.180_437_5;
        let y = lr * 0.212_672_9 + lg * 0.715_152_2 + lb * 0.072_175;
        let z = lr * 0.019_333_9 + lg * 0.119_192 + lb * 0.950_304_1;
        let fx = f(x / D65_XN);
        let fy = f(y / D65_YN);
        let fz = f(z / D65_ZN);
        let l = (116.0 * fy - 16.0).clamp(0.0, 100.0);
        let a = 500.0 * (fx - fy);
        let b = 200.0 * (fy - fz);
        out_laba_f32[i] = (((l * 10.0).round()) / 10.0) as f32;
        out_laba_f32[i + 1] = (((a * 10.0).round()) / 10.0) as f32;
        out_laba_f32[i + 2] = (((b * 10.0).round()) / 10.0) as f32;
        out_laba_f32[i + 3] = f32::from(rgba[i + 3]) / 255.0;
    }
    Ok(pixels)
}

/// CIELAB D65 `[L*, a*, b*, alpha_01]` → sRGB RGBA8 (`studio-lab-color.ts` 호환).
pub fn cielab_to_srgb_rgba_batch(
    laba_f32: &[f32],
    out_rgba: &mut [u8],
) -> Result<usize, DrawingCoreError> {
    if !laba_f32.len().is_multiple_of(4) || out_rgba.len() < laba_f32.len() {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: laba_f32.len(),
            actual: out_rgba.len(),
        });
    }
    let pixels = laba_f32.len() / 4;
    let inv_f = |t: f64| -> f64 {
        let t3 = t * t * t;
        if t3 > 0.008_856 {
            t3
        } else {
            (t - 16.0 / 116.0) / 7.787
        }
    };
    for p in 0..pixels {
        let i = p * 4;
        let l = f64::from(laba_f32[i]).clamp(0.0, 100.0);
        let a = f64::from(laba_f32[i + 1]).clamp(-128.0, 127.0);
        let b = f64::from(laba_f32[i + 2]).clamp(-128.0, 127.0);
        let alpha = f64::from(laba_f32[i + 3]).clamp(0.0, 1.0);
        let fy = (l + 16.0) / 116.0;
        let fx = a / 500.0 + fy;
        let fz = fy - b / 200.0;
        let x = D65_XN * inv_f(fx);
        let y = D65_YN * inv_f(fy);
        let z = D65_ZN * inv_f(fz);
        let lr = x * 3.240_454_2 + y * -1.537_138_5 + z * -0.498_531_4;
        let lg = x * -0.969_266 + y * 1.876_010_8 + z * 0.041_556;
        let lb = x * 0.055_643_4 + y * -0.204_025_9 + z * 1.057_225_2;
        out_rgba[i] = linear_to_srgb_u8(lr);
        out_rgba[i + 1] = linear_to_srgb_u8(lg);
        out_rgba[i + 2] = linear_to_srgb_u8(lb);
        out_rgba[i + 3] = js_math_round_u8(alpha * 255.0);
    }
    Ok(pixels)
}
