//! 프로덕션 공간 픽셀 필터(모폴로지 · 오프셋 · 3x3 컨볼루션 · 엣지 검출 · 히스토그램 평활화 · 구름 노이즈) 커널.
//!
//! - `studio-advanced-pixel-filters.ts` 6종 공간 픽셀 연산과 0-LSB 일치하는 `#![deny(unsafe_code)]` 안전 Rust 커널.

use crate::production_tonal_filter_kernel::{clamp_u8_ties_even, js_math_round_u8};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

const LUMA_R: f64 = 0.299;
const LUMA_G: f64 = 0.587;
const LUMA_B: f64 = 0.114;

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
    let w = width as isize;
    let h = height as isize;

    match filter_kind {
        0 => {
            let dilate = params.first().copied().unwrap_or(0.0) >= 0.5;
            let r = (params.get(1).copied().unwrap_or(1.0).round() as isize).clamp(1, 4);
            let mut horiz = vec![0u8; rgba_len];
            for y in 0..h {
                for x in 0..w {
                    let x0 = (x - r).max(0);
                    let x1 = (x + r).min(w - 1);
                    let mut best = if dilate { [0u8; 4] } else { [255u8; 4] };
                    for sx in x0..=x1 {
                        let i = ((y * w + sx) as usize) * 4;
                        for c in 0..4 {
                            best[c] = if dilate {
                                best[c].max(src_rgba[i + c])
                            } else {
                                best[c].min(src_rgba[i + c])
                            };
                        }
                    }
                    let o = ((y * w + x) as usize) * 4;
                    horiz[o..o + 4].copy_from_slice(&best);
                }
            }
            for y in 0..h {
                let y0 = (y - r).max(0);
                let y1 = (y + r).min(h - 1);
                for x in 0..w {
                    let mut best = if dilate { [0u8; 4] } else { [255u8; 4] };
                    for sy in y0..=y1 {
                        let i = ((sy * w + x) as usize) * 4;
                        for c in 0..4 {
                            best[c] = if dilate {
                                best[c].max(horiz[i + c])
                            } else {
                                best[c].min(horiz[i + c])
                            };
                        }
                    }
                    let o = ((y * w + x) as usize) * 4;
                    dst_rgba[o..o + 4].copy_from_slice(&best);
                }
            }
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
            let mut k = [0.0f64; 9];
            for idx in 0..9 {
                k[idx] = f64::from(params[idx]);
            }
            let raw_div = f64::from(params[9]);
            let div = if raw_div.abs() < 1e-4 { 1.0 } else { raw_div };
            let bias = f64::from(params[10]);
            for y in 0..h {
                for x in 0..w {
                    let mut sr = 0.0;
                    let mut sg = 0.0;
                    let mut sb = 0.0;
                    let mut ki = 0usize;
                    for ky in -1..=1 {
                        let sy = (y + ky).clamp(0, h - 1);
                        for kx in -1..=1 {
                            let sx = (x + kx).clamp(0, w - 1);
                            let idx = ((sy * w + sx) as usize) * 4;
                            let kv = k[ki];
                            ki += 1;
                            sr += f64::from(src_rgba[idx]) * kv;
                            sg += f64::from(src_rgba[idx + 1]) * kv;
                            sb += f64::from(src_rgba[idx + 2]) * kv;
                        }
                    }
                    let o = ((y * w + x) as usize) * 4;
                    dst_rgba[o] = clamp_u8_ties_even(sr / div + bias);
                    dst_rgba[o + 1] = clamp_u8_ties_even(sg / div + bias);
                    dst_rgba[o + 2] = clamp_u8_ties_even(sb / div + bias);
                    dst_rgba[o + 3] = src_rgba[o + 3];
                }
            }
        }
        3 => {
            if params.len() < 3 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let sobel = params[0] < 0.5;
            let threshold = f64::from(params[1]).clamp(0.0, 255.0);
            let invert = params[2] >= 0.5;
            let gx = if sobel {
                [-1.0, 0.0, 1.0, -2.0, 0.0, 2.0, -1.0, 0.0, 1.0]
            } else {
                [-1.0, 0.0, 1.0, -1.0, 0.0, 1.0, -1.0, 0.0, 1.0]
            };
            let gy = if sobel {
                [-1.0, -2.0, -1.0, 0.0, 0.0, 0.0, 1.0, 2.0, 1.0]
            } else {
                [-1.0, -1.0, -1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0]
            };
            for y in 0..h {
                for x in 0..w {
                    let mut sx = 0.0;
                    let mut sy_acc = 0.0;
                    let mut ki = 0usize;
                    for ky in -1..=1 {
                        let py = (y + ky).clamp(0, h - 1);
                        for kx in -1..=1 {
                            let px = (x + kx).clamp(0, w - 1);
                            let idx = ((py * w + px) as usize) * 4;
                            let l = LUMA_R * f64::from(src_rgba[idx])
                                + LUMA_G * f64::from(src_rgba[idx + 1])
                                + LUMA_B * f64::from(src_rgba[idx + 2]);
                            sx += l * gx[ki];
                            sy_acc += l * gy[ki];
                            ki += 1;
                        }
                    }
                    let mag = sx.hypot(sy_acc);
                    let mut edge_v = if mag >= threshold { mag } else { 0.0 };
                    if invert {
                        edge_v = 255.0 - edge_v;
                    }
                    let v = clamp_u8_ties_even(edge_v.clamp(0.0, 255.0));
                    let o = ((y * w + x) as usize) * 4;
                    dst_rgba[o] = v;
                    dst_rgba[o + 1] = v;
                    dst_rgba[o + 2] = v;
                    dst_rgba[o + 3] = src_rgba[o + 3];
                }
            }
        }
        4 => {
            let strength = f64::from(params.first().copied().unwrap_or(1.0)).clamp(0.0, 1.0);
            let mut hist = [0u32; 256];
            let mut luma_u8 = vec![0u8; pixel_count];
            for p in 0..pixel_count {
                let i = p * 4;
                let l = js_math_round_u8(
                    LUMA_R * f64::from(src_rgba[i])
                        + LUMA_G * f64::from(src_rgba[i + 1])
                        + LUMA_B * f64::from(src_rgba[i + 2]),
                );
                luma_u8[p] = l;
                hist[l as usize] += 1;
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
            let denom = (pixel_count as i64) - i64::from(cdf_min);
            let mut eq = [0u8; 256];
            if denom > 0 {
                for i in 0..256 {
                    eq[i] = js_math_round_u8(
                        ((i64::from(cdf[i]) - i64::from(cdf_min)) as f64 / denom as f64) * 255.0,
                    );
                }
            } else {
                for (i, slot) in eq.iter_mut().enumerate() {
                    *slot = i as u8;
                }
            }
            for p in 0..pixel_count {
                let i = p * 4;
                let old_l = luma_u8[p];
                let new_l = eq[old_l as usize];
                let ratio = if old_l > 0 {
                    f64::from(new_l) / f64::from(old_l)
                } else {
                    0.0
                };
                for c in 0..3 {
                    let v = f64::from(src_rgba[i + c]);
                    dst_rgba[i + c] =
                        clamp_u8_ties_even((v + (v * ratio - v) * strength).clamp(0.0, 255.0));
                }
                dst_rgba[i + 3] = src_rgba[i + 3];
            }
        }
        5 => {
            if params.len() < 4 {
                return Err(DrawingCoreError::InvalidParameter { name: "params" });
            }
            let scale = f64::from(params[0]).clamp(8.0, 512.0);
            let seed = params[1].round() as i32;
            let amount = f64::from(params[2]).clamp(0.0, 1.0);
            let blend_mode = params[3] as u32;
            for y in 0..h {
                for x in 0..w {
                    let noise =
                        fractal_noise_clouds((x as f64) / scale, (y as f64) / scale, seed);
                    let i = ((y * w + x) as usize) * 4;
                    for c in 0..3 {
                        let orig = f64::from(src_rgba[i + c]);
                        let base = orig / 255.0;
                        let blended = if blend_mode == 1 {
                            255.0 * base * (0.5 + noise * 0.5)
                        } else if blend_mode == 2 {
                            255.0 * (1.0 - (1.0 - base) * (1.0 - noise))
                        } else if base < 0.5 {
                            255.0 * (2.0 * base * noise)
                        } else {
                            255.0 * (1.0 - 2.0 * (1.0 - base) * (1.0 - noise))
                        };
                        dst_rgba[i + c] = clamp_u8_ties_even(orig + (blended - orig) * amount);
                    }
                    dst_rgba[i + 3] = src_rgba[i + 3];
                }
            }
        }
        _ => return Err(DrawingCoreError::InvalidParameter { name: "filter_kind" }),
    }
    Ok(pixel_count)
}
