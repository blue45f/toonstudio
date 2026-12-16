use super::*;
/// 2. O(W×H) 적분 영상 기반 4사분면 Kuwahara 엣지 보존 평활 필터.
#[inline(never)]
pub fn kuwahara_ink_smooth_rgba(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    width: u32,
    height: u32,
    radius: u32,
) -> Result<usize, FastKernelError> {
    let pixels = checked_pixels(width, height)?;
    let byte_len = pixels
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if src_rgba.len() != byte_len || dst_rgba.len() != byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if radius > KUWAHARA_MAX_RADIUS {
        return Err(FastKernelError::InvalidParameter);
    }
    if radius == 0 {
        dst_rgba.copy_from_slice(src_rgba);
        return Ok(pixels);
    }
    let (w, h, r, sw) = (
        width as usize,
        height as usize,
        radius as usize,
        width as usize + 1,
    );
    let mut sat = vec![
        0u64;
        sw.checked_mul(h + 1)
            .ok_or(FastKernelError::InvalidDimensions)?
            * 5
    ];
    for y in 0..h {
        let mut acc = [0u64; 5];
        for x in 0..w {
            let off = (y * w + x) * 4;
            let (rv, gv, bv) = (
                u64::from(src_rgba[off]),
                u64::from(src_rgba[off + 1]),
                u64::from(src_rgba[off + 2]),
            );
            let yv = (77 * rv + 150 * gv + 29 * bv + 128) >> 8;
            acc[0] += rv;
            acc[1] += gv;
            acc[2] += bv;
            acc[3] += yv;
            acc[4] += yv * yv;
            let (dst_i, up_i) = (((y + 1) * sw + x + 1) * 5, (y * sw + x + 1) * 5);
            for c in 0..5 {
                sat[dst_i + c] = sat[up_i + c] + acc[c];
            }
        }
    }
    for y in 0..h {
        let (y_lo, y_hi) = (y.saturating_sub(r), (y + r).min(h - 1));
        for x in 0..w {
            let (x_lo, x_hi) = (x.saturating_sub(r), (x + r).min(w - 1));
            let (mut best_var, mut best_rgb) = (f64::INFINITY, [0u8; 3]);
            for (qx0, qy0, qx1, qy1) in [
                (x_lo, y_lo, x, y),
                (x, y_lo, x_hi, y),
                (x_lo, y, x, y_hi),
                (x, y, x_hi, y_hi),
            ] {
                let cnt = ((qx1 - qx0 + 1) * (qy1 - qy0 + 1)) as u64;
                let (ia, ib, ic, id) = (
                    (qy0 * sw + qx0) * 5,
                    (qy0 * sw + qx1 + 1) * 5,
                    ((qy1 + 1) * sw + qx0) * 5,
                    ((qy1 + 1) * sw + qx1 + 1) * 5,
                );
                let sy = sat[id + 3] + sat[ia + 3] - sat[ib + 3] - sat[ic + 3];
                let sy2 = sat[id + 4] + sat[ia + 4] - sat[ib + 4] - sat[ic + 4];
                let var = (sy2
                    .saturating_mul(cnt)
                    .saturating_sub(sy.saturating_mul(sy)) as f64)
                    / ((cnt * cnt) as f64);
                if var < best_var {
                    best_var = var;
                    let half = cnt >> 1;
                    for c in 0..3 {
                        best_rgb[c] = ((sat[id + c] + sat[ia + c] - sat[ib + c] - sat[ic + c]
                            + half)
                            / cnt) as u8;
                    }
                }
            }
            let off = (y * w + x) * 4;
            dst_rgba[off..off + 4].copy_from_slice(&[
                best_rgb[0],
                best_rgb[1],
                best_rgb[2],
                src_rgba[off + 3],
            ]);
        }
    }
    Ok(pixels)
}

/// 3. 흰 종이 합성 GCR 100% + 선택적 TAC(240~400%) RGBA -> CMYK 배치 변환.
#[inline(never)]
pub fn rgba_to_cmyk_gcr_u8(
    rgba: &[u8],
    out_cmyk: &mut [u8],
    pixel_count: u32,
    tac_limit_pct: u32,
) -> Result<usize, FastKernelError> {
    let n = pixel_count as usize;
    if n == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    if !(240..=400).contains(&tac_limit_pct) {
        return Err(FastKernelError::InvalidParameter);
    }
    let byte_len = n.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
    if rgba.len() != byte_len || out_cmyk.len() != byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let (apply_tac, tac_max) = (tac_limit_pct < 400, f64::from(tac_limit_pct) * 0.01_f64);
    for i in 0..n {
        let off = i * 4;
        let a_u8 = rgba[off + 3];
        if a_u8 == 0 {
            out_cmyk[off..off + 4].fill(0);
            continue;
        }
        let alpha = f64::from(a_u8) / 255.0_f64;
        let inv_a = 1.0 - alpha;
        let (r, g, b) = (
            (f64::from(rgba[off]) / 255.0_f64) * alpha + inv_a,
            (f64::from(rgba[off + 1]) / 255.0_f64) * alpha + inv_a,
            (f64::from(rgba[off + 2]) / 255.0_f64) * alpha + inv_a,
        );
        let mut k = 1.0 - r.max(g).max(b);
        let (mut c, mut m, mut y) = if k >= 1.0 {
            k = 1.0;
            (0.0, 0.0, 0.0)
        } else {
            let denom = 1.0 - k;
            (
                (1.0 - r - k) / denom,
                (1.0 - g - k) / denom,
                (1.0 - b - k) / denom,
            )
        };
        if apply_tac && c + m + y + k > tac_max {
            k = k.min(tac_max);
            let cmy_sum = c + m + y;
            if cmy_sum > 1e-12 {
                let sc = ((tac_max - k).max(0.0) / cmy_sum).min(1.0);
                c *= sc;
                m *= sc;
                y *= sc;
            }
        }
        out_cmyk[off..off + 4].copy_from_slice(&[
            (c * 255.0 + 0.5).clamp(0.0, 255.0) as u8,
            (m * 255.0 + 0.5).clamp(0.0, 255.0) as u8,
            (y * 255.0 + 0.5).clamp(0.0, 255.0) as u8,
            (k * 255.0 + 0.5).clamp(0.0, 255.0) as u8,
        ]);
    }
    Ok(n)
}

/// 4. 회전 격자 셀 평균 + 1px AA 망점 스크린 (JS `Math.cos`/`Math.floor`와 f64 좌표 일치).
#[inline(never)]
fn screen_channel_f32(
    cov: &[f32],
    width: usize,
    height: usize,
    cell: f32,
    angle_deg: f32,
    pattern: u32,
    out_ink: &mut [f32],
) {
    let (sin64, cos64) = sin_cos_f64(f64::from(angle_deg) * (core::f64::consts::PI / 180.0));
    let (cell64, r_max) = (f64::from(cell), (f64::from(cell) * SQRT_PI_INV_F64) as f32);
    let (mut min_iu, mut min_iv, mut max_iu, mut max_iv) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
    for (cx, cy) in [
        (0.0_f64, 0.0_f64),
        (width as f64, 0.0),
        (0.0, height as f64),
        (width as f64, height as f64),
    ] {
        let (iu, iv) = (
            floor_i32_f64((cx * cos64 + cy * sin64) / cell64),
            floor_i32_f64((-cx * sin64 + cy * cos64) / cell64),
        );
        min_iu = min_iu.min(iu);
        min_iv = min_iv.min(iv);
        max_iu = max_iu.max(iu);
        max_iv = max_iv.max(iv);
    }
    let (cols, rows) = (
        (max_iu - min_iu + 1).max(1) as usize,
        (max_iv - min_iv + 1).max(1) as usize,
    );
    let cells = cols * rows;
    let (mut sum, mut cnt) = (vec![0.0_f32; cells], vec![0u32; cells]);
    for y in 0..height {
        let yf = y as f64;
        for x in 0..width {
            let xf = x as f64;
            let iu = (floor_i32_f64((xf * cos64 + yf * sin64) / cell64) - min_iu) as usize;
            let iv = (floor_i32_f64((-xf * sin64 + yf * cos64) / cell64) - min_iv) as usize;
            let ci = iv * cols + iu;
            sum[ci] += cov[y * width + x];
            cnt[ci] += 1;
        }
    }
    for i in 0..cells {
        if cnt[i] > 0 {
            sum[i] /= cnt[i] as f32;
        }
    }
    for y in 0..height {
        let yf = y as f64;
        for x in 0..width {
            let xf = x as f64;
            let (u, v) = (xf * cos64 + yf * sin64, -xf * sin64 + yf * cos64);
            let (biu, biv) = (floor_i32_f64(u / cell64), floor_i32_f64(v / cell64));
            let mut coverage = 0.0_f32;
            'nbr: for dv in -1..=1 {
                let iv = biv + dv - min_iv;
                if iv < 0 || (iv as usize) >= rows {
                    continue;
                }
                let ddv = (v - (f64::from(biv + dv) + 0.5) * cell64) as f32;
                for du in -1..=1 {
                    let iu = biu + du - min_iu;
                    if iu < 0 || (iu as usize) >= cols {
                        continue;
                    }
                    let ci = (iv as usize) * cols + (iu as usize);
                    if cnt[ci] == 0 {
                        continue;
                    }
                    let c = sum[ci];
                    if c <= 0.0 {
                        continue;
                    }
                    let ddu = (u - (f64::from(biu + du) + 0.5) * cell64) as f32;
                    let cov_val = match pattern {
                        HALFTONE_PATTERN_LINE => (c * cell) * 0.5 - ddv.abs() + 0.5,
                        HALFTONE_PATTERN_DIAMOND => {
                            sqrt_f32(c) * cell * DIAMOND_AXIS_SCALE
                                - (ddu.abs() + ddv.abs()) * DIAMOND_AXIS_SCALE
                                + 0.5
                        }
                        HALFTONE_PATTERN_CROSS => {
                            let h = (c * cell) * 0.35_f32;
                            (h - ddu.abs() + 0.5).max(h - ddv.abs() + 0.5)
                        }
                        HALFTONE_PATTERN_STAR => {
                            let (ax, ay) = (ddu.abs(), ddv.abs());
                            sqrt_f32(c) * cell * 0.78_f32
                                - (ax + ay * 1.45_f32).max(ay + ax * 1.45_f32) * 0.58_f32
                                + 0.5
                        }
                        _ => sqrt_f32(c) * r_max - sqrt_f32(ddu * ddu + ddv * ddv) + 0.5,
                    };
                    if cov_val >= 1.0 {
                        coverage = 1.0;
                        break 'nbr;
                    }
                    if cov_val > coverage {
                        coverage = cov_val;
                    }
                }
            }
            out_ink[y * width + x] = coverage.clamp(0.0, 1.0);
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
pub fn halftone_rot_screen_u8(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    width: u32,
    height: u32,
    dot_size: f32,
    angle_deg: f32,
    strength_pct: f32,
    mode_and_flags: u32,
) -> Result<usize, FastKernelError> {
    let pixels = checked_pixels(width, height)?;
    let byte_len = pixels
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if src_rgba.len() != byte_len || dst_rgba.len() != byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let pattern = mode_and_flags & 0x07;
    if pattern > HALFTONE_PATTERN_STAR
        || !dot_size.is_finite()
        || !angle_deg.is_finite()
        || !strength_pct.is_finite()
        || dot_size < 1.0
    {
        return Err(FastKernelError::InvalidParameter);
    }
    let (is_mono, invert, alpha_mask) = (
        (mode_and_flags & HALFTONE_FLAG_MONO) != 0,
        (mode_and_flags & HALFTONE_FLAG_INVERT) != 0,
        (mode_and_flags & HALFTONE_FLAG_ALPHA_MASK) != 0,
    );
    let blend = (strength_pct * 0.01_f32).clamp(0.0, 1.0);
    if blend <= 0.0 && !alpha_mask {
        dst_rgba.copy_from_slice(src_rgba);
        return Ok(pixels);
    }
    let (cell, w, h, inv255) = (
        (((dot_size + 0.5) as i32).max(2)) as f32,
        width as usize,
        height as usize,
        1.0_f32 / 255.0_f32,
    );
    if is_mono || alpha_mask {
        let (mut cov, mut ink) = (vec![0.0_f32; pixels], vec![0.0_f32; pixels]);
        for (i, cov_px) in cov.iter_mut().enumerate() {
            let j = i * 4;
            *cov_px = 1.0
                - (0.299_f32 * f32::from(src_rgba[j])
                    + 0.587_f32 * f32::from(src_rgba[j + 1])
                    + 0.114_f32 * f32::from(src_rgba[j + 2]))
                    * inv255;
        }
        screen_channel_f32(&cov, w, h, cell, 45.0 + angle_deg, pattern, &mut ink);
        for (i, &ink_px) in ink.iter().enumerate() {
            let (j, eff) = (i * 4, if invert { 1.0 - ink_px } else { ink_px });
            if alpha_mask {
                dst_rgba[j..j + 4].copy_from_slice(&[
                    0,
                    0,
                    0,
                    clamp_round_u8_even(eff * f32::from(src_rgba[j + 3])),
                ]);
            } else {
                let v = 255.0 * (1.0 - eff);
                for c in 0..3 {
                    let s = f32::from(src_rgba[j + c]);
                    dst_rgba[j + c] = clamp_round_u8_even(s + (v - s) * blend);
                }
                dst_rgba[j + 3] = src_rgba[j + 3];
            }
        }
        return Ok(pixels);
    }
    let (mut ch, mut inks) = (vec![0.0_f32; pixels * 4], vec![0.0_f32; pixels * 4]);
    for i in 0..pixels {
        let j = i * 4;
        let (r, g, b) = (
            f32::from(src_rgba[j]) * inv255,
            f32::from(src_rgba[j + 1]) * inv255,
            f32::from(src_rgba[j + 2]) * inv255,
        );
        let k = 1.0 - r.max(g).max(b);
        let inv = 1.0 - k;
        if inv <= 1e-6 {
            ch[pixels * 3 + i] = 1.0;
        } else {
            ch[i] = (1.0 - r - k) / inv;
            ch[pixels + i] = (1.0 - g - k) / inv;
            ch[pixels * 2 + i] = (1.0 - b - k) / inv;
            ch[pixels * 3 + i] = k;
        }
    }
    for (ci, base_ang) in [15.0_f32, 75.0, 0.0, 45.0].iter().enumerate() {
        let off = ci * pixels;
        screen_channel_f32(
            &ch[off..off + pixels],
            w,
            h,
            cell,
            *base_ang + angle_deg,
            pattern,
            &mut inks[off..off + pixels],
        );
    }
    for i in 0..pixels {
        let j = i * 4;
        let (ec, em, ey, ek) = (
            if invert { 1.0 - inks[i] } else { inks[i] },
            if invert {
                1.0 - inks[pixels + i]
            } else {
                inks[pixels + i]
            },
            if invert {
                1.0 - inks[pixels * 2 + i]
            } else {
                inks[pixels * 2 + i]
            },
            if invert {
                1.0 - inks[pixels * 3 + i]
            } else {
                inks[pixels * 3 + i]
            },
        );
        let kk = 1.0 - ek;
        let vals = [
            (1.0 - ec) * kk * 255.0,
            (1.0 - em) * kk * 255.0,
            (1.0 - ey) * kk * 255.0,
        ];
        for c in 0..3 {
            let s = f32::from(src_rgba[j + c]);
            dst_rgba[j + c] = clamp_round_u8_even(s + (vals[c] - s) * blend);
        }
        dst_rgba[j + 3] = src_rgba[j + 3];
    }
    Ok(pixels)
}
