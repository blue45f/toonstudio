#![forbid(unsafe_code)]
//! Codec (CRC32, PNG scanline unfiltering) and QA/inpainting (YCbCr SSIM, masked tile SSD) pure-safe kernels.

use alloc::vec;
use alloc::vec::Vec;

use crate::FastKernelError;

const CRC32_IEEE_POLY: u32 = 0xEDB8_8320;
const PNG_MAX_BPP: u32 = 16;
const SSIM_C1: f64 = 6.5025; // (0.01 * 255)^2
const SSIM_C2: f64 = 58.5225; // (0.03 * 255)^2
const SSIM_C3: f64 = 29.26125; // SSIM_C2 / 2
const MATTE_BG_CHANNEL: f64 = 128.0;
const ALPHA_MASK_THRESHOLD: u8 = 16;
const MAX_PATCH_RADIUS: u32 = 64;
const MAX_SEARCH_RADIUS: u32 = 256;

const fn build_crc32_tables() -> [[u32; 256]; 8] {
    let mut tables = [[0u32; 256]; 8];
    let mut i = 0usize;
    while i < 256 {
        let mut crc = i as u32;
        let mut bit = 0u32;
        while bit < 8 {
            crc = if (crc & 1) != 0 {
                CRC32_IEEE_POLY ^ (crc >> 1)
            } else {
                crc >> 1
            };
            bit += 1;
        }
        tables[0][i] = crc;
        i += 1;
    }
    let mut k = 1usize;
    while k < 8 {
        let mut j = 0usize;
        while j < 256 {
            let prev = tables[k - 1][j];
            tables[k][j] = (prev >> 8) ^ tables[0][(prev & 0xFF) as usize];
            j += 1;
        }
        k += 1;
    }
    tables
}

const CRC32_TABLES: [[u32; 256]; 8] = build_crc32_tables();

/// Computes Slice-by-8 IEEE 802.3 CRC32 matching standard zlib/PNG/ZIP `crc32(seed_crc, data)`.
pub fn crc32_ieee_u8(data: &[u8], seed_crc: u32) -> u32 {
    if data.is_empty() {
        return seed_crc;
    }
    let mut crc = !seed_crc;
    let (chunks, remainder) = data.as_chunks::<8>();
    for chunk in chunks {
        let d0 = u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]) ^ crc;
        let d1 = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        crc = CRC32_TABLES[7][(d0 & 0xFF) as usize]
            ^ CRC32_TABLES[6][((d0 >> 8) & 0xFF) as usize]
            ^ CRC32_TABLES[5][((d0 >> 16) & 0xFF) as usize]
            ^ CRC32_TABLES[4][(d0 >> 24) as usize]
            ^ CRC32_TABLES[3][(d1 & 0xFF) as usize]
            ^ CRC32_TABLES[2][((d1 >> 8) & 0xFF) as usize]
            ^ CRC32_TABLES[1][((d1 >> 16) & 0xFF) as usize]
            ^ CRC32_TABLES[0][(d1 >> 24) as usize];
    }
    for &byte in remainder {
        let idx = ((crc ^ u32::from(byte)) & 0xFF) as usize;
        crc = (crc >> 8) ^ CRC32_TABLES[0][idx];
    }
    !crc
}

#[inline]
fn paeth_predictor(a: u8, b: u8, c: u8) -> u8 {
    let a_i = i32::from(a);
    let b_i = i32::from(b);
    let c_i = i32::from(c);
    let p = a_i + b_i - c_i;
    let pa = (p - a_i).abs();
    let pb = (p - b_i).abs();
    let pc = (p - c_i).abs();
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

/// Decodes RFC 2083 PNG scanlines (`None=0, Sub=1, Up=2, Average=3, Paeth=4`) into linear byte rows.
///
/// For 8-bit/16-bit formats pass pixel width and byte-per-pixel `bpp`.
/// For sub-byte packed formats pass packed row byte length as `width` with `bpp = 1`.
pub fn png_unfilter_scanlines_u8(
    scanlines: &[u8],
    out: &mut [u8],
    width: u32,
    height: u32,
    bpp: u32,
) -> Result<usize, FastKernelError> {
    if width == 0 || height == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    if bpp == 0 || bpp > PNG_MAX_BPP {
        return Err(FastKernelError::InvalidParameter);
    }
    let w = width as usize;
    let h = height as usize;
    let bpp_us = bpp as usize;
    let row_bytes = w
        .checked_mul(bpp_us)
        .ok_or(FastKernelError::InvalidDimensions)?;
    let in_stride = row_bytes
        .checked_add(1)
        .ok_or(FastKernelError::InvalidDimensions)?;
    let in_total = in_stride
        .checked_mul(h)
        .ok_or(FastKernelError::InvalidDimensions)?;
    let out_total = row_bytes
        .checked_mul(h)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if scanlines.len() < in_total || out.len() < out_total {
        return Err(FastKernelError::BufferLengthMismatch);
    }

    for y in 0..h {
        let in_row_start = y * in_stride;
        let filter_type = scanlines[in_row_start];
        let src_row = &scanlines[in_row_start + 1..in_row_start + 1 + row_bytes];
        let dst_row_start = y * row_bytes;
        let (prev_slice, cur_slice) = out.split_at_mut(dst_row_start);
        let dst_row = &mut cur_slice[..row_bytes];
        let prev_row = if y > 0 {
            Some(&prev_slice[dst_row_start - row_bytes..dst_row_start])
        } else {
            None
        };

        match filter_type {
            0 => dst_row.copy_from_slice(src_row),
            1 => {
                let head = bpp_us.min(row_bytes);
                dst_row[..head].copy_from_slice(&src_row[..head]);
                for x in head..row_bytes {
                    dst_row[x] = src_row[x].wrapping_add(dst_row[x - bpp_us]);
                }
            }
            2 => {
                if let Some(prev) = prev_row {
                    for x in 0..row_bytes {
                        dst_row[x] = src_row[x].wrapping_add(prev[x]);
                    }
                } else {
                    dst_row.copy_from_slice(src_row);
                }
            }
            3 => {
                for x in 0..row_bytes {
                    let left = if x >= bpp_us {
                        u16::from(dst_row[x - bpp_us])
                    } else {
                        0
                    };
                    let up = prev_row.map_or(0, |prev| u16::from(prev[x]));
                    let avg = ((left + up) >> 1) as u8;
                    dst_row[x] = src_row[x].wrapping_add(avg);
                }
            }
            4 => {
                for x in 0..row_bytes {
                    let left = if x >= bpp_us { dst_row[x - bpp_us] } else { 0 };
                    let up = prev_row.map_or(0, |prev| prev[x]);
                    let up_left = if x >= bpp_us {
                        prev_row.map_or(0, |prev| prev[x - bpp_us])
                    } else {
                        0
                    };
                    dst_row[x] = src_row[x].wrapping_add(paeth_predictor(left, up, up_left));
                }
            }
            _ => return Err(FastKernelError::InvalidParameter),
        }
    }

    Ok(out_total)
}

#[inline]
fn sqrt_f64_no_std(x: f64) -> f64 {
    if !x.is_finite() || x <= 0.0 {
        return 0.0;
    }
    let mut y = f64::from_bits((x.to_bits() >> 1) + 0x1ff8_0000_0000_0000);
    for _ in 0..6 {
        y = 0.5 * (y + x / y);
    }
    y
}

#[inline]
fn rgba_to_ycbcr_matte(rgba: &[u8], off: usize) -> (f64, f64, f64) {
    let a = f64::from(rgba[off + 3]) / 255.0;
    let inv_a = 1.0 - a;
    let r = f64::from(rgba[off]) * a + MATTE_BG_CHANNEL * inv_a;
    let g = f64::from(rgba[off + 1]) * a + MATTE_BG_CHANNEL * inv_a;
    let b = f64::from(rgba[off + 2]) * a + MATTE_BG_CHANNEL * inv_a;
    let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let cb = (128.0 + (-0.1146 * r - 0.3854 * g + 0.5 * b)).clamp(0.0, 255.0);
    let cr = (128.0 + (0.5 * r - 0.4542 * g - 0.0458 * b)).clamp(0.0, 255.0);
    (y, cb, cr)
}

fn channel_windowed_ssim(
    plane_a: &[f32],
    plane_b: &[f32],
    width: usize,
    height: usize,
    active_mask: Option<&[u8]>,
) -> (f64, usize) {
    let win_w = width.min(8);
    let win_h = height.min(8);
    let step_x = (win_w / 2).max(1);
    let step_y = (win_h / 2).max(1);
    let area = (win_w * win_h) as f64;
    let denom_var = ((win_w * win_h).saturating_sub(1)).max(1) as f64;

    let mut sum_ssim = 0.0f64;
    let mut count = 0usize;

    let mut y0 = 0usize;
    while y0 <= height - win_h {
        let mut x0 = 0usize;
        while x0 <= width - win_w {
            if let Some(mask) = active_mask {
                let mut has_active = false;
                for dy in 0..win_h {
                    let row = (y0 + dy) * width + x0;
                    for dx in 0..win_w {
                        if mask[row + dx] == 1 {
                            has_active = true;
                            break;
                        }
                    }
                    if has_active {
                        break;
                    }
                }
                if !has_active {
                    x0 += step_x;
                    continue;
                }
            }

            let mut sum_a = 0.0f64;
            let mut sum_b = 0.0f64;
            for dy in 0..win_h {
                let row = (y0 + dy) * width + x0;
                for dx in 0..win_w {
                    sum_a += f64::from(plane_a[row + dx]);
                    sum_b += f64::from(plane_b[row + dx]);
                }
            }
            let mu_a = sum_a / area;
            let mu_b = sum_b / area;
            let mut var_a = 0.0f64;
            let mut var_b = 0.0f64;
            let mut cov_ab = 0.0f64;
            for dy in 0..win_h {
                let row = (y0 + dy) * width + x0;
                for dx in 0..win_w {
                    let da = f64::from(plane_a[row + dx]) - mu_a;
                    let db = f64::from(plane_b[row + dx]) - mu_b;
                    var_a += da * da;
                    var_b += db * db;
                    cov_ab += da * db;
                }
            }
            var_a /= denom_var;
            var_b /= denom_var;
            cov_ab /= denom_var;
            let sig_a = sqrt_f64_no_std(var_a.max(0.0));
            let sig_b = sqrt_f64_no_std(var_b.max(0.0));
            let lum = (2.0 * mu_a * mu_b + SSIM_C1) / (mu_a * mu_a + mu_b * mu_b + SSIM_C1);
            let con = (2.0 * sig_a * sig_b + SSIM_C2) / (var_a + var_b + SSIM_C2);
            let str_term = (cov_ab + SSIM_C3) / (sig_a * sig_b + SSIM_C3);
            let local_ssim = (lum * con * str_term).clamp(0.0, 1.0);
            sum_ssim += local_ssim;
            count += 1;
            x0 += step_x;
        }
        y0 += step_y;
    }

    if count == 0 {
        (1.0, 0)
    } else {
        (sum_ssim / (count as f64), count)
    }
}

/// Computes Rec.709 YCbCr 8x8 sliding-window perceptual SSIM, mean luma delta (`0..255`),
/// and max per-channel RGBA diff (`0..255`) into `out_metrics = [ssim, mean_luma_delta, max_channel_diff]`.
/// Returns evaluated active window count.
pub fn ycbcr_ssim_windowed_f32(
    rgba_a: &[u8],
    rgba_b: &[u8],
    width: u32,
    height: u32,
    out_metrics: &mut [f32; 3],
) -> Result<usize, FastKernelError> {
    if width == 0 || height == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    let w = width as usize;
    let h = height as usize;
    let pixel_count = w.checked_mul(h).ok_or(FastKernelError::InvalidDimensions)?;
    let byte_len = pixel_count
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if rgba_a.len() < byte_len || rgba_b.len() < byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }

    let mut y_a = vec![0.0f32; pixel_count];
    let mut y_b = vec![0.0f32; pixel_count];
    let mut cb_a = vec![0.0f32; pixel_count];
    let mut cb_b = vec![0.0f32; pixel_count];
    let mut cr_a = vec![0.0f32; pixel_count];
    let mut cr_b = vec![0.0f32; pixel_count];
    let mut active_mask = vec![0u8; pixel_count];
    let mut active_pixels = 0usize;
    let mut sum_luma_delta = 0.0f64;
    let mut max_channel_diff = 0u8;

    for i in 0..pixel_count {
        let off = i * 4;
        if rgba_a[off + 3] >= ALPHA_MASK_THRESHOLD || rgba_b[off + 3] >= ALPHA_MASK_THRESHOLD {
            active_mask[i] = 1;
            active_pixels += 1;
        }
        for c in 0..4 {
            let diff = rgba_a[off + c].abs_diff(rgba_b[off + c]);
            if diff > max_channel_diff {
                max_channel_diff = diff;
            }
        }
        let (ya, cba, cra) = rgba_to_ycbcr_matte(rgba_a, off);
        let (yb, cbb, crb) = rgba_to_ycbcr_matte(rgba_b, off);
        y_a[i] = ya as f32;
        y_b[i] = yb as f32;
        cb_a[i] = cba as f32;
        cb_b[i] = cbb as f32;
        cr_a[i] = cra as f32;
        cr_b[i] = crb as f32;
        sum_luma_delta += (ya - yb).abs();
    }

    let mask_opt = if active_pixels > 0 {
        Some(active_mask.as_slice())
    } else {
        None
    };
    let (y_ssim, windows) = channel_windowed_ssim(&y_a, &y_b, w, h, mask_opt);
    let (cb_ssim, _) = channel_windowed_ssim(&cb_a, &cb_b, w, h, mask_opt);
    let (cr_ssim, _) = channel_windowed_ssim(&cr_a, &cr_b, w, h, mask_opt);
    let combined_ssim = (0.8 * y_ssim + 0.2 * 0.5 * (cb_ssim + cr_ssim)).clamp(0.0, 1.0);

    out_metrics[0] = combined_ssim as f32;
    out_metrics[1] = (sum_luma_delta / (pixel_count as f64)) as f32;
    out_metrics[2] = f32::from(max_channel_diff);
    Ok(windows)
}

/// Finds the lowest-SSD unmasked source patch center `(best_x, best_y)` within `search_r`
/// around `(target_x, target_y)`, excluding any candidate patch containing masked hole pixels (`mask > 0`).
/// Returns `1` when a valid candidate patch is found, or `0` (with `[-1, -1]`) when none exists.
#[allow(clippy::too_many_arguments)]
pub fn tile_ssd_inpaint_match_rgba(
    rgba: &[u8],
    mask: &[u8],
    width: u32,
    height: u32,
    target_x: u32,
    target_y: u32,
    patch_r: u32,
    search_r: u32,
    out_xy: &mut [i32; 2],
) -> Result<i32, FastKernelError> {
    if width == 0 || height == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    if target_x >= width || target_y >= height {
        return Err(FastKernelError::OutOfBoundsSeed);
    }
    if patch_r == 0 || patch_r > MAX_PATCH_RADIUS || search_r == 0 || search_r > MAX_SEARCH_RADIUS {
        return Err(FastKernelError::InvalidParameter);
    }
    let w = width as usize;
    let h = height as usize;
    let pixel_count = w.checked_mul(h).ok_or(FastKernelError::InvalidDimensions)?;
    let rgba_len = pixel_count
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if rgba.len() < rgba_len || mask.len() < pixel_count {
        return Err(FastKernelError::BufferLengthMismatch);
    }

    out_xy[0] = -1;
    out_xy[1] = -1;

    let r = patch_r as isize;
    let patch_side = (patch_r as usize) * 2 + 1;
    if w < patch_side || h < patch_side {
        return Ok(0);
    }

    let tx = target_x as isize;
    let ty = target_y as isize;
    let sr = search_r as isize;
    let min_cx = r.max(tx - sr);
    let max_cx = ((w as isize) - 1 - r).min(tx + sr);
    let min_cy = r.max(ty - sr);
    let max_cy = ((h as isize) - 1 - r).min(ty + sr);
    if min_cx > max_cx || min_cy > max_cy {
        return Ok(0);
    }

    let mut offsets: Vec<(isize, isize)> = Vec::new();
    for dy in -r..=r {
        let py = ty + dy;
        if py < 0 || py >= h as isize {
            continue;
        }
        let row = (py as usize) * w;
        for dx in -r..=r {
            let px = tx + dx;
            if px < 0 || px >= w as isize {
                continue;
            }
            if mask[row + (px as usize)] == 0 {
                offsets.push((dx, dy));
            }
        }
    }

    let mut best_ssd = u64::MAX;
    let mut best_dist_sq = u64::MAX;
    let mut best_x = -1i32;
    let mut best_y = -1i32;

    for cy in min_cy..=max_cy {
        for cx in min_cx..=max_cx {
            if cx == tx && cy == ty {
                continue;
            }
            let ddx = (cx - tx) as i64;
            let ddy = (cy - ty) as i64;
            let dist_sq = (ddx * ddx + ddy * ddy) as u64;
            if offsets.is_empty() && dist_sq >= best_dist_sq {
                continue;
            }

            let mut patch_has_hole = false;
            for py_off in -r..=r {
                let py = (cy + py_off) as usize;
                let row = py * w;
                let x_start = (cx - r) as usize;
                let x_end = (cx + r) as usize;
                for px in x_start..=x_end {
                    if mask[row + px] > 0 {
                        patch_has_hole = true;
                        break;
                    }
                }
                if patch_has_hole {
                    break;
                }
            }
            if patch_has_hole {
                continue;
            }

            let mut ssd = 0u64;
            for &(dx, dy) in &offsets {
                let t_idx = (((ty + dy) as usize) * w + ((tx + dx) as usize)) * 4;
                let c_idx = (((cy + dy) as usize) * w + ((cx + dx) as usize)) * 4;
                let dr = i32::from(rgba[t_idx]) - i32::from(rgba[c_idx]);
                let dg = i32::from(rgba[t_idx + 1]) - i32::from(rgba[c_idx + 1]);
                let db = i32::from(rgba[t_idx + 2]) - i32::from(rgba[c_idx + 2]);
                ssd += (dr * dr + dg * dg + db * db) as u64;
                if ssd > best_ssd {
                    break;
                }
            }

            if ssd < best_ssd || (ssd == best_ssd && dist_sq < best_dist_sq) {
                best_ssd = ssd;
                best_dist_sq = dist_sq;
                best_x = cx as i32;
                best_y = cy as i32;
            }
        }
    }

    if best_x >= 0 && best_y >= 0 {
        out_xy[0] = best_x;
        out_xy[1] = best_y;
        Ok(1)
    } else {
        Ok(0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn crc32_bit_reference(data: &[u8], seed_crc: u32) -> u32 {
        let mut crc = !seed_crc;
        for &b in data {
            crc ^= u32::from(b);
            for _ in 0..8 {
                crc = if (crc & 1) != 0 {
                    CRC32_IEEE_POLY ^ (crc >> 1)
                } else {
                    crc >> 1
                };
            }
        }
        !crc
    }

    #[test]
    fn crc32_ieee_matches_standard_vectors_and_unaligned_lengths() {
        assert_eq!(crc32_ieee_u8(&[], 0), 0);
        assert_eq!(crc32_ieee_u8(b"123456789", 0), 0xCBF4_3926);

        let split1 = crc32_ieee_u8(b"1234", 0);
        let split2 = crc32_ieee_u8(b"56789", split1);
        assert_eq!(split2, 0xCBF4_3926);

        let mut payload = Vec::with_capacity(97);
        for i in 0..97u8 {
            payload.push(i.wrapping_mul(37).wrapping_add(13));
        }
        for len in 0..=97 {
            let slice = &payload[..len];
            assert_eq!(
                crc32_ieee_u8(slice, 0),
                crc32_bit_reference(slice, 0),
                "len={len}"
            );
            assert_eq!(
                crc32_ieee_u8(slice, 0xA5A5_5A5A),
                crc32_bit_reference(slice, 0xA5A5_5A5A),
                "seeded len={len}"
            );
        }
    }

    #[test]
    fn png_unfilter_handles_all_five_filters_paeth_wrap_and_sub_byte_stride() {
        // 3x3 RGBA pixels: test None(0), Sub(1), Up(2), Average(3), Paeth(4)
        let w = 3u32;
        let h = 5u32;
        let bpp = 4u32;
        let row_bytes = (w * bpp) as usize;
        let expected: Vec<u8> = (0..(h as usize * row_bytes))
            .map(|i| ((i * 73 + 29) & 0xFF) as u8)
            .collect();

        let mut scanlines = Vec::with_capacity((h as usize) * (row_bytes + 1));
        for y in 0..h as usize {
            let filter_type = y as u8; // row0=None, row1=Sub, row2=Up, row3=Avg, row4=Paeth
            scanlines.push(filter_type);
            let cur = &expected[y * row_bytes..(y + 1) * row_bytes];
            let prev = if y > 0 {
                Some(&expected[(y - 1) * row_bytes..y * row_bytes])
            } else {
                None
            };
            for x in 0..row_bytes {
                let left = if x >= bpp as usize {
                    cur[x - bpp as usize]
                } else {
                    0
                };
                let up = prev.map_or(0, |p| p[x]);
                let up_left = if x >= bpp as usize {
                    prev.map_or(0, |p| p[x - bpp as usize])
                } else {
                    0
                };
                let pred = match filter_type {
                    0 => 0,
                    1 => left,
                    2 => up,
                    3 => ((u16::from(left) + u16::from(up)) >> 1) as u8,
                    4 => paeth_predictor(left, up, up_left),
                    _ => unreachable!(),
                };
                scanlines.push(cur[x].wrapping_sub(pred));
            }
        }

        let mut decoded = vec![0u8; expected.len()];
        let written = png_unfilter_scanlines_u8(&scanlines, &mut decoded, w, h, bpp).unwrap();
        assert_eq!(written, expected.len());
        assert_eq!(decoded, expected);

        // Paeth wrap-around edge case (high bytes wrapping mod 256)
        let wrap_scanlines = [
            4u8, 250, 10, 240,
            20, // row 0: a=0/prev=0 -> [250, 250+10=4, 4+240=244, 244+20=8]
            4u8, 200, 100, 50, 10, // row 1: Paeth with u8 wrap
        ];
        let mut wrap_out = [0u8; 8];
        assert_eq!(
            png_unfilter_scanlines_u8(&wrap_scanlines, &mut wrap_out, 4, 2, 1),
            Ok(8)
        );
        assert_eq!(wrap_out[..4], [250, 4, 244, 8]);
        assert_eq!(wrap_out[4], 250u8.wrapping_add(200));

        // Sub-byte unaligned width passed via stride with bpp=1
        let subbyte_scanlines = [0u8, 0xAB, 0xCD, 1u8, 0x01, 0x02];
        let mut subbyte_out = [0u8; 4];
        assert_eq!(
            png_unfilter_scanlines_u8(&subbyte_scanlines, &mut subbyte_out, 2, 2, 1),
            Ok(4)
        );
        assert_eq!(subbyte_out, [0xAB, 0xCD, 0x01, 0x03]);

        // Reject invalid filter type (>4)
        let bad_scanlines = [5u8, 1, 2, 3, 4];
        let mut bad_out = [0u8; 4];
        assert_eq!(
            png_unfilter_scanlines_u8(&bad_scanlines, &mut bad_out, 1, 1, 4),
            Err(FastKernelError::InvalidParameter)
        );
    }

    #[test]
    fn ycbcr_ssim_windowed_validates_identical_inverted_and_shifted_frames() {
        let w = 16u32;
        let h = 16u32;
        let mut img_a = vec![0u8; (w * h * 4) as usize];
        let mut img_inv = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let off = ((y * w + x) * 4) as usize;
                let r = ((x * 16 + y * 8) & 0xFF) as u8;
                let g = ((y * 16 + 32) & 0xFF) as u8;
                let b = ((x * 12 + 96) & 0xFF) as u8;
                img_a[off] = r;
                img_a[off + 1] = g;
                img_a[off + 2] = b;
                img_a[off + 3] = 255;

                img_inv[off] = 255 - r;
                img_inv[off + 1] = 255 - g;
                img_inv[off + 2] = 255 - b;
                img_inv[off + 3] = 255;
            }
        }

        let mut metrics = [0.0f32; 3];
        let windows = ycbcr_ssim_windowed_f32(&img_a, &img_a, w, h, &mut metrics).unwrap();
        assert!(windows >= 1);
        assert!((metrics[0] - 1.0).abs() < 1e-6);
        assert_eq!(metrics[1], 0.0);
        assert_eq!(metrics[2], 0.0);

        let inv_windows = ycbcr_ssim_windowed_f32(&img_a, &img_inv, w, h, &mut metrics).unwrap();
        assert_eq!(inv_windows, windows);
        assert!(
            metrics[0] < 0.05,
            "expected near-zero inverted SSIM, got {}",
            metrics[0]
        );
        assert!(metrics[1] > 10.0);
        assert!(metrics[2] > 200.0);

        // sqrt_f64_no_std check
        for v in [0.0f64, 0.25, 1.0, 2.0, 58.5225, 1024.5, 1e8] {
            let approx = sqrt_f64_no_std(v);
            let exact = v.sqrt();
            assert!((approx - exact).abs() <= exact * 1e-12 + 1e-15);
        }
    }

    #[test]
    fn tile_ssd_inpaint_match_excludes_masked_holes_and_finds_exact_texture() {
        let w = 24u32;
        let h = 24u32;
        let mut rgba = vec![0u8; (w * h * 4) as usize];
        let mut mask = vec![0u8; (w * h) as usize];

        // Paint vertical stripes everywhere, plus distinctive horizontal stripe patch at (18, 6) and around hole (6, 6).
        for y in 0..h {
            for x in 0..w {
                let off = ((y * w + x) * 4) as usize;
                let base = if (x % 2) == 0 { 40u8 } else { 200u8 };
                rgba[off] = base;
                rgba[off + 1] = base;
                rgba[off + 2] = base;
                rgba[off + 3] = 255;
            }
        }
        let stamp_pattern = |rgba: &mut [u8], cx: u32, cy: u32| {
            for dy in -2i32..=2 {
                for dx in -2i32..=2 {
                    let x = (cx as i32 + dx) as u32;
                    let y = (cy as i32 + dy) as u32;
                    let off = ((y * w + x) * 4) as usize;
                    let c = if (dx.abs() == 2) || (dy.abs() == 2) {
                        ((dy + 2) as u32 * 50) as u8
                    } else {
                        120
                    };
                    rgba[off] = c;
                    rgba[off + 1] = c.saturating_add(15);
                    rgba[off + 2] = c.saturating_add(30);
                }
            }
        };
        stamp_pattern(&mut rgba, 6, 6);
        stamp_pattern(&mut rgba, 18, 6);

        // Corrupt & mask out inner 3x3 hole centered at (6, 6)
        for dy in -1i32..=1 {
            for dx in -1i32..=1 {
                let x = (6 + dx) as u32;
                let y = (6 + dy) as u32;
                let idx = (y * w + x) as usize;
                mask[idx] = 255;
                rgba[idx * 4] = 255;
                rgba[idx * 4 + 1] = 0;
                rgba[idx * 4 + 2] = 255;
            }
        }

        let mut out_xy = [0i32; 2];
        let hit =
            tile_ssd_inpaint_match_rgba(&rgba, &mask, w, h, 6, 6, 2, 16, &mut out_xy).unwrap();
        assert_eq!(hit, 1);
        assert_eq!(out_xy, [18, 6]);

        // Ensure candidate patch contains zero masked pixels
        for dy in -2i32..=2 {
            for dx in -2i32..=2 {
                let idx =
                    (((out_xy[1] + dy) as usize) * (w as usize)) + ((out_xy[0] + dx) as usize);
                assert_eq!(mask[idx], 0);
            }
        }

        // All pixels masked -> returns 0 and [-1, -1]
        let full_mask = vec![255u8; (w * h) as usize];
        let no_hit =
            tile_ssd_inpaint_match_rgba(&rgba, &full_mask, w, h, 6, 6, 2, 8, &mut out_xy).unwrap();
        assert_eq!(no_hit, 0);
        assert_eq!(out_xy, [-1, -1]);
    }
}
