//! 프로덕션 톤 보정 · 색공간(CIELAB) · 256빈 히스토그램 · 선명도/디헤이즈 · 박스 블러 커널.
//!
//! - `studio-levels.ts`, `studio-curves.ts`, `studio-gradient-map.ts`, `studio-color-balance.ts`,
//!   `studio-channel-mixer.ts`, `studio-lab-color.ts`, `studio-histogram.ts`, `studio-clarity.ts`,
//!   `studio-image-blur.ts`, `studio-filters.ts` 호환 안전 Rust 커널.

use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

const LUMA_R: f64 = 0.299;
const LUMA_G: f64 = 0.587;
const LUMA_B: f64 = 0.114;

const D65_XN: f64 = 0.95047;
const D65_YN: f64 = 1.0;
const D65_ZN: f64 = 1.08883;

#[inline]
pub(crate) fn clamp_u8_ties_even(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        return 0;
    }
    if v >= 255.0 {
        return 255;
    }
    let f = v.floor();
    let diff = v - f;
    let base = f as u8;
    if diff > 0.5 {
        base + 1
    } else if diff < 0.5 {
        base
    } else if !base.is_multiple_of(2) {
        base + 1
    } else {
        base
    }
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
    let w = width as isize;
    let h = height as isize;
    let r = (radius.min(128)) as isize;
    let inv = 1.0f32 / ((2 * r + 1) as f32);
    let mut tmp = vec![0.0f32; len];

    for y in 0..h {
        let row = (y * w * 4) as usize;
        for ch in 0..3usize {
            let mut sum = 0.0f32;
            for k in -r..=r {
                let sx = k.clamp(0, w - 1) as usize;
                sum += src_rgba_f32[row + sx * 4 + ch];
            }
            tmp[row + ch] = sum * inv;
            for x in 1..w {
                let add_x = (x + r).min(w - 1) as usize;
                let sub_x = (x - r - 1).max(0) as usize;
                sum += src_rgba_f32[row + add_x * 4 + ch] - src_rgba_f32[row + sub_x * 4 + ch];
                tmp[row + (x as usize) * 4 + ch] = sum * inv;
            }
        }
    }

    let col_stride = (w * 4) as usize;
    for x in 0..w {
        let col = (x * 4) as usize;
        for ch in 0..3usize {
            let mut sum = 0.0f32;
            for k in -r..=r {
                let sy = k.clamp(0, h - 1) as usize;
                sum += tmp[sy * col_stride + col + ch];
            }
            dst_rgba_f32[col + ch] = sum * inv;
            for y in 1..h {
                let add_y = (y + r).min(h - 1) as usize;
                let sub_y = (y - r - 1).max(0) as usize;
                sum += tmp[add_y * col_stride + col + ch] - tmp[sub_y * col_stride + col + ch];
                dst_rgba_f32[(y as usize) * col_stride + col + ch] = sum * inv;
            }
        }
    }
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
            let (sr, sg, sb) = (f64::from(params[0]), f64::from(params[1]), f64::from(params[2]));
            let (mr, mg, mb) = (f64::from(params[3]), f64::from(params[4]), f64::from(params[5]));
            let (hr, hg, hb) = (f64::from(params[6]), f64::from(params[7]), f64::from(params[8]));
            let preserve_lum = params[9] >= 0.5;
            const SCALE: f64 = 1.275;
            for p in 0..pixel_count {
                let i = p * 4;
                let r = f64::from(rgba[i]);
                let g = f64::from(rgba[i + 1]);
                let b = f64::from(rgba[i + 2]);
                let luma = LUMA_R * r + LUMA_G * g + LUMA_B * b;
                let t = luma / 255.0;
                let sw = (1.0 - t) * (1.0 - t);
                let hw = t * t;
                let mw = (1.0 - (2.0 * t - 1.0) * (2.0 * t - 1.0)).max(0.0);
                let mut nr = r + (sw * sr + mw * mr + hw * hr) * SCALE;
                let mut ng = g + (sw * sg + mw * mg + hw * hg) * SCALE;
                let mut nb = b + (sw * sb + mw * mb + hw * hb) * SCALE;
                if preserve_lum {
                    let shifted = LUMA_R * nr + LUMA_G * ng + LUMA_B * nb;
                    if shifted > 0.0 {
                        let k = luma / shifted;
                        nr *= k;
                        ng *= k;
                        nb *= k;
                    }
                }
                rgba[i] = clamp_u8_ties_even(nr);
                rgba[i + 1] = clamp_u8_ties_even(ng);
                rgba[i + 2] = clamp_u8_ties_even(nb);
            }
        }
        1 => {
            if params.len() < 13 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let mono = params[12] >= 0.5;
            let (rr, rg, rb, rc) = (
                f64::from(params[0]),
                f64::from(params[1]),
                f64::from(params[2]),
                f64::from(params[3]) * 255.0,
            );
            let (gr, gg, gb, gc) = if mono {
                (rr, rg, rb, rc)
            } else {
                (
                    f64::from(params[4]),
                    f64::from(params[5]),
                    f64::from(params[6]),
                    f64::from(params[7]) * 255.0,
                )
            };
            let (br, bg, bb, bc) = if mono {
                (rr, rg, rb, rc)
            } else {
                (
                    f64::from(params[8]),
                    f64::from(params[9]),
                    f64::from(params[10]),
                    f64::from(params[11]) * 255.0,
                )
            };
            for p in 0..pixel_count {
                let i = p * 4;
                let r = f64::from(rgba[i]);
                let g = f64::from(rgba[i + 1]);
                let b = f64::from(rgba[i + 2]);
                rgba[i] = clamp_u8_ties_even(r * rr + g * rg + b * rb + rc);
                rgba[i + 1] = clamp_u8_ties_even(r * gr + g * gg + b * gb + gc);
                rgba[i + 2] = clamp_u8_ties_even(r * br + g * bg + b * bb + bc);
            }
        }
        2 => {
            if params.len() < 2 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let clarity = f64::from(params[0]).clamp(-100.0, 100.0);
            let dehaze = f64::from(params[1]).clamp(0.0, 100.0);
            if clarity != 0.0 {
                let src_f32: Vec<f32> = rgba[..rgba_len].iter().map(|&v| f32::from(v)).collect();
                let mut blurred = vec![0.0f32; rgba_len];
                box_blur_rgb_stride4(&src_f32, &mut blurred, width, height, 5)?;
                let amount = clarity / 100.0;
                for p in 0..pixel_count {
                    let i = p * 4;
                    let r = f64::from(rgba[i]);
                    let g = f64::from(rgba[i + 1]);
                    let b = f64::from(rgba[i + 2]);
                    let lum = LUMA_R * r + LUMA_G * g + LUMA_B * b;
                    let mid_w = 1.0 - ((2.0 * lum) / 255.0 - 1.0).abs();
                    let k = amount * mid_w;
                    rgba[i] = clamp_u8_ties_even(r + (r - f64::from(blurred[i])) * k);
                    rgba[i + 1] = clamp_u8_ties_even(g + (g - f64::from(blurred[i + 1])) * k);
                    rgba[i + 2] = clamp_u8_ties_even(b + (b - f64::from(blurred[i + 2])) * k);
                }
            }
            if dehaze > 0.0 {
                let unit = dehaze / 100.0;
                let contrast = 1.0 + unit * 0.6;
                let sat = 1.0 + unit * 0.3;
                for p in 0..pixel_count {
                    let i = p * 4;
                    let r = (f64::from(rgba[i]) - 128.0) * contrast + 128.0;
                    let g = (f64::from(rgba[i + 1]) - 128.0) * contrast + 128.0;
                    let b = (f64::from(rgba[i + 2]) - 128.0) * contrast + 128.0;
                    let l = LUMA_R * r + LUMA_G * g + LUMA_B * b;
                    rgba[i] = clamp_u8_ties_even(l + (r - l) * sat);
                    rgba[i + 1] = clamp_u8_ties_even(l + (g - l) * sat);
                    rgba[i + 2] = clamp_u8_ties_even(l + (b - l) * sat);
                }
            }
        }
        3 => {
            let shift = f64::from(params.first().copied().unwrap_or(0.0)) * 0.6;
            if shift != 0.0 {
                for p in 0..pixel_count {
                    let i = p * 4;
                    rgba[i] = clamp_u8_ties_even(f64::from(rgba[i]) + shift);
                    rgba[i + 2] = clamp_u8_ties_even(f64::from(rgba[i + 2]) - shift);
                }
            }
        }
        4 => {
            let a = f64::from(params.first().copied().unwrap_or(0.0)).max(0.0);
            if a > 0.0 && width >= 3 && height >= 3 {
                let src = rgba[..rgba_len].to_vec();
                let center = 1.0 + 4.0 * a;
                let w = width as usize;
                let h = height as usize;
                let row_stride = w * 4;
                for y in 1..h - 1 {
                    for x in 1..w - 1 {
                        let i = (y * w + x) * 4;
                        for c in 0..3usize {
                            let v = f64::from(src[i + c]) * center
                                - a * (f64::from(src[i - 4 + c])
                                    + f64::from(src[i + 4 + c])
                                    + f64::from(src[i - row_stride + c])
                                    + f64::from(src[i + row_stride + c]));
                            rgba[i + c] = clamp_u8_ties_even(v);
                        }
                    }
                }
            }
        }
        5 => {
            let level = f64::from(params.first().copied().unwrap_or(0.5)).min(1.0);
            if level > 0.0 {
                let cutoff = level * 255.0;
                for p in 0..pixel_count {
                    let i = p * 4;
                    let lum = LUMA_R * f64::from(rgba[i])
                        + LUMA_G * f64::from(rgba[i + 1])
                        + LUMA_B * f64::from(rgba[i + 2]);
                    let v = if lum < cutoff { 0 } else { 255 };
                    rgba[i] = v;
                    rgba[i + 1] = v;
                    rgba[i + 2] = v;
                }
            }
        }
        6 => {
            if params.len() < 6 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let (lr, lg, lb) = (f64::from(params[0]), f64::from(params[1]), f64::from(params[2]));
            let (hr, hg, hb) = (f64::from(params[3]), f64::from(params[4]), f64::from(params[5]));
            for p in 0..pixel_count {
                let i = p * 4;
                let t = (LUMA_R * f64::from(rgba[i])
                    + LUMA_G * f64::from(rgba[i + 1])
                    + LUMA_B * f64::from(rgba[i + 2]))
                    / 255.0;
                rgba[i] = clamp_u8_ties_even(lr + (hr - lr) * t);
                rgba[i + 1] = clamp_u8_ties_even(lg + (hg - lg) * t);
                rgba[i + 2] = clamp_u8_ties_even(lb + (hb - lb) * t);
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
        if t > 0.008_856 { t.powf(1.0 / 3.0) } else { 7.787 * t + 16.0 / 116.0 }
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
        if t3 > 0.008_856 { t3 } else { (t - 16.0 / 116.0) / 7.787 }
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
