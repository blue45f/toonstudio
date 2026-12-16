//! 프로덕션 곡선 스무딩 · 이면군(Dihedral $D_N$) 대칭/칼레이도스코프 · 기하 왜곡 · 메시 리퀴파이 · 이미지 트레이스 양자화 커널.
//!
//! - `studio-curve-smoothing.ts`, `studio-kaleidoscope.ts`, `studio-brush-symmetry.ts`,
//!   `studio-distort.ts`, `studio-mesh-warp-liquify.ts`, `studio-image-trace.ts` 0-LSB 일치 안전 Rust 커널.

use std::f64::consts::PI;

use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

const NODE_SMOOTH_MIN_WINDOW_POINTS: usize = 5;
const NODE_SMOOTH_KEY_DIVISOR: f64 = 4.0;
const NODE_SMOOTH_MIN_KEY_POINTS: usize = 3;

#[inline]
fn clamp_u8_ties_even(v: f64) -> u8 {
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
fn js_math_round_u8(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        return 0;
    }
    if v >= 255.0 {
        return 255;
    }
    (v + 0.5).floor() as u8
}

#[inline]
fn js_math_round_usize(v: f64) -> usize {
    if !v.is_finite() || v <= 0.0 {
        0
    } else {
        (v + 0.5).floor() as usize
    }
}

#[inline]
fn catmull_rom_1d(p0: f64, p1: f64, p2: f64, p3: f64, t: f64) -> f64 {
    let t2 = t * t;
    let t3 = t2 * t;
    0.5 * (2.0 * p1
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3)
}

fn select_control_point_indices(lo: usize, hi: usize, anchor_index: usize) -> Vec<usize> {
    if hi <= lo {
        return vec![lo];
    }
    let window_count = hi - lo + 1;
    let desired_key_count = window_count.min(NODE_SMOOTH_MIN_KEY_POINTS.max(js_math_round_usize(
        (window_count as f64) / NODE_SMOOTH_KEY_DIVISOR,
    )));
    let interior_wanted = desired_key_count.saturating_sub(2);
    let mut candidates = Vec::with_capacity(window_count.saturating_sub(2));
    for i in (lo + 1)..hi {
        if i != anchor_index {
            candidates.push(i);
        }
    }
    if interior_wanted == 0 || candidates.is_empty() {
        return vec![lo, hi];
    }
    if interior_wanted >= candidates.len() {
        let mut out = Vec::with_capacity(candidates.len() + 2);
        out.push(lo);
        out.extend_from_slice(&candidates);
        out.push(hi);
        return out;
    }

    let mut picked = Vec::with_capacity(interior_wanted);
    if interior_wanted == 1 {
        let mid = js_math_round_usize(((candidates.len() - 1) as f64) * 0.5);
        picked.push(candidates[mid]);
    } else {
        let step = ((candidates.len() - 1) as f64) / ((interior_wanted - 1) as f64);
        for k in 0..interior_wanted {
            let idx = js_math_round_usize((k as f64) * step);
            picked.push(candidates[idx]);
        }
    }
    let mut out = Vec::with_capacity(picked.len() + 2);
    out.push(lo);
    for &v in &picked {
        if out.last().copied() != Some(v) {
            out.push(v);
        }
    }
    out.push(hi);
    out
}

/// 앵커 주변 호길이 반경 Catmull-Rom 곡선 스무딩 (`studio-curve-smoothing.ts` `smoothPointsAroundIndex` 0-diff 호환).
pub fn smooth_polyline_around_anchor(
    points_xy: &[f64],
    anchor_index: usize,
    strength: f64,
    radius: f64,
    out_xy: &mut [f64],
) -> Result<usize, DrawingCoreError> {
    if !points_xy.len().is_multiple_of(2) || out_xy.len() < points_xy.len() {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: points_xy.len(),
            actual: out_xy.len(),
        });
    }
    let n = points_xy.len() / 2;
    out_xy[..points_xy.len()].copy_from_slice(points_xy);
    if n == 0 || anchor_index >= n {
        return Ok(n);
    }
    let s = if strength.is_finite() {
        strength.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let rad = if radius.is_finite() && radius > 0.0 {
        radius
    } else {
        60.0
    };
    if s <= 0.0 {
        return Ok(n);
    }

    let mut lo = anchor_index;
    let mut acc = 0.0;
    while lo > 0 {
        let seg = (points_xy[lo * 2] - points_xy[(lo - 1) * 2])
            .hypot(points_xy[lo * 2 + 1] - points_xy[(lo - 1) * 2 + 1]);
        if acc + seg > rad {
            break;
        }
        acc += seg;
        lo -= 1;
    }

    let mut hi = anchor_index;
    acc = 0.0;
    while hi + 1 < n {
        let seg = (points_xy[hi * 2] - points_xy[(hi + 1) * 2])
            .hypot(points_xy[hi * 2 + 1] - points_xy[(hi + 1) * 2 + 1]);
        if acc + seg > rad {
            break;
        }
        acc += seg;
        hi += 1;
    }

    if hi - lo + 1 < NODE_SMOOTH_MIN_WINDOW_POINTS {
        return Ok(n);
    }

    let key_indices = select_control_point_indices(lo, hi, anchor_index);
    let m = key_indices.len();
    if m == 1 {
        let k0 = key_indices[0] * 2;
        let (tx, ty) = (points_xy[k0], points_xy[k0 + 1]);
        for idx in lo..=hi {
            let off = idx * 2;
            let (ox, oy) = (points_xy[off], points_xy[off + 1]);
            out_xy[off] = ox + (tx - ox) * s;
            out_xy[off + 1] = oy + (ty - oy) * s;
        }
        return Ok(n);
    }

    let mut seg = 0usize;
    for idx in lo..=hi {
        while seg + 2 < m && idx > key_indices[seg + 1] {
            seg += 1;
        }
        let a = key_indices[seg];
        let b = key_indices[seg + 1];
        let span = b - a;
        let t = if span == 0 {
            0.0
        } else {
            (idx - a) as f64 / (span as f64)
        };
        let k1 = a * 2;
        let k2 = b * 2;
        let k0 = (if seg > 0 { key_indices[seg - 1] } else { a }) * 2;
        let k3 = (if seg + 2 < m { key_indices[seg + 2] } else { b }) * 2;

        let tx = catmull_rom_1d(
            points_xy[k0],
            points_xy[k1],
            points_xy[k2],
            points_xy[k3],
            t,
        );
        let ty = catmull_rom_1d(
            points_xy[k0 + 1],
            points_xy[k1 + 1],
            points_xy[k2 + 1],
            points_xy[k3 + 1],
            t,
        );
        let off = idx * 2;
        let (ox, oy) = (points_xy[off], points_xy[off + 1]);
        out_xy[off] = ox + (tx - ox) * s;
        out_xy[off + 1] = oy + (ty - oy) * s;
    }
    Ok(n)
}

/// 이면군 $D_N$ 회전·반사 대칭 스트로크/좌표 일괄 확장 (`studio-kaleidoscope.ts` / `studio-brush-symmetry.ts` 호환).
#[allow(clippy::too_many_arguments)]
pub fn expand_dihedral_symmetry_points(
    points_xy: &[f64],
    center_x: f64,
    center_y: f64,
    segments: u32,
    mirror: bool,
    include_primary: bool,
    out_xy: &mut [f64],
) -> Result<usize, DrawingCoreError> {
    if !points_xy.len().is_multiple_of(2) {
        return Err(DrawingCoreError::InvalidParameter { name: "points_xy" });
    }
    let pt_count = points_xy.len() / 2;
    let n = segments.clamp(1, 32) as usize;
    let arm_count = if include_primary {
        if mirror {
            n * 2
        } else {
            n
        }
    } else if mirror {
        (n - 1) + n
    } else {
        n.saturating_sub(1)
    };
    let total_points = pt_count
        .checked_mul(arm_count)
        .ok_or(DrawingCoreError::InvalidParameter { name: "segments" })?;
    if out_xy.len() < total_points * 2 {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: total_points * 2,
            actual: out_xy.len(),
        });
    }

    let mut write_arm = 0usize;
    let start_rot = usize::from(!include_primary);
    for s in start_rot..n {
        let theta = (2.0 * PI * (s as f64)) / (n as f64);
        let (sin_t, cos_t) = theta.sin_cos();
        let arm_off = write_arm * pt_count * 2;
        for i in 0..pt_count {
            let dx = points_xy[i * 2] - center_x;
            let dy = points_xy[i * 2 + 1] - center_y;
            out_xy[arm_off + i * 2] = center_x + dx * cos_t - dy * sin_t;
            out_xy[arm_off + i * 2 + 1] = center_y + dx * sin_t + dy * cos_t;
        }
        write_arm += 1;
    }

    if mirror {
        for s in 0..n {
            let two_alpha = (2.0 * PI * (s as f64)) / (n as f64);
            let (sin_2a, cos_2a) = two_alpha.sin_cos();
            let arm_off = write_arm * pt_count * 2;
            for i in 0..pt_count {
                let dx = points_xy[i * 2] - center_x;
                let dy = points_xy[i * 2 + 1] - center_y;
                out_xy[arm_off + i * 2] = center_x + dx * cos_2a + dy * sin_2a;
                out_xy[arm_off + i * 2 + 1] = center_y + dx * sin_2a - dy * cos_2a;
            }
            write_arm += 1;
        }
    }

    Ok(total_points)
}

#[inline]
fn sample_bilinear_clamped(src: &[u8], w: usize, h: usize, sx: f64, sy: f64) -> [u8; 4] {
    let fx = if sx.is_finite() { sx } else { 0.0 }.clamp(0.0, (w - 1) as f64);
    let fy = if sy.is_finite() { sy } else { 0.0 }.clamp(0.0, (h - 1) as f64);
    let x0 = fx.floor() as usize;
    let y0 = fy.floor() as usize;
    let x1 = if x0 + 1 < w { x0 + 1 } else { x0 };
    let y1 = if y0 + 1 < h { y0 + 1 } else { y0 };
    let tx = fx - (x0 as f64);
    let ty = fy - (y0 as f64);

    let i00 = (y0 * w + x0) * 4;
    let i10 = (y0 * w + x1) * 4;
    let i01 = (y1 * w + x0) * 4;
    let i11 = (y1 * w + x1) * 4;

    let w00 = (1.0 - tx) * (1.0 - ty);
    let w10 = tx * (1.0 - ty);
    let w01 = (1.0 - tx) * ty;
    let w11 = tx * ty;

    let mut out = [0u8; 4];
    for c in 0..4 {
        let v = f64::from(src[i00 + c]) * w00
            + f64::from(src[i10 + c]) * w10
            + f64::from(src[i01 + c]) * w01
            + f64::from(src[i11 + c]) * w11;
        out[c] = clamp_u8_ties_even(v);
    }
    out
}

/// 기하 왜곡 필터 (`studio-distort.ts`: `0=twirl`, `1=ripple`, `2=pinch`, `3=wave` 0-diff 호환).
pub fn apply_geometric_distort_rgba(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    width: u32,
    height: u32,
    mode: u32,
    amount: f64,
    scale: f64,
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if src_rgba.len() < rgba_len || dst_rgba.len() < rgba_len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: dst_rgba.len().min(src_rgba.len()),
        });
    }
    if mode > 3 {
        return Err(DrawingCoreError::InvalidParameter { name: "mode" });
    }
    let amt = if amount.is_finite() {
        amount.clamp(-100.0, 100.0)
    } else {
        0.0
    };
    let scl = if scale.is_finite() {
        scale.clamp(1.0, 50.0)
    } else {
        20.0
    };
    if amt == 0.0 {
        dst_rgba[..rgba_len].copy_from_slice(&src_rgba[..rgba_len]);
        return Ok(pixel_count);
    }

    let w = width as usize;
    let h = height as usize;
    let cx = f64::from(width) * 0.5;
    let cy = f64::from(height) * 0.5;
    let image_radius = f64::from(width.min(height)) * 0.5;
    let effect_r = image_radius.min(scl);
    let a = amt / 100.0;

    for y in 0..h {
        let yf = y as f64;
        let dy = yf - cy;
        for x in 0..w {
            let xf = x as f64;
            let dx = xf - cx;
            let (sx, sy) = match mode {
                0 => {
                    let r = dx.hypot(dy);
                    if effect_r <= 0.0 || r >= effect_r {
                        (xf, yf)
                    } else {
                        let f = 1.0 - r / effect_r;
                        let angle_offset = a * PI * f;
                        let src_angle = dy.atan2(dx) - angle_offset;
                        (cx + r * src_angle.cos(), cy + r * src_angle.sin())
                    }
                }
                1 => {
                    let r = dx.hypot(dy);
                    if r == 0.0 {
                        (xf, yf)
                    } else {
                        let src_r = r + (r / scl).sin() * a * scl;
                        let ratio = src_r / r;
                        (cx + dx * ratio, cy + dy * ratio)
                    }
                }
                2 => {
                    let r = dx.hypot(dy);
                    if r == 0.0 || effect_r <= 0.0 || r >= effect_r {
                        (xf, yf)
                    } else {
                        let falloff = (1.0 - r / effect_r).max(0.0);
                        let src_r = (r * (1.0 + a * falloff)).max(0.0);
                        let ratio = src_r / r;
                        (cx + dx * ratio, cy + dy * ratio)
                    }
                }
                _ => {
                    let span = a * scl;
                    (xf + (yf / scl).sin() * span, yf + (xf / scl).sin() * span)
                }
            };
            let px = sample_bilinear_clamped(src_rgba, w, h, sx, sy);
            let o = (y * w + x) * 4;
            dst_rgba[o..o + 4].copy_from_slice(&px);
        }
    }
    Ok(pixel_count)
}

/// 메시 워프·벡터 점군 리퀴파이 브러시 (`studio-mesh-warp-liquify.ts` `applyLiquifyBrush` 0-diff 호환).
#[allow(clippy::too_many_arguments)]
pub fn apply_mesh_liquify_points(
    points_xy: &[f64],
    center_x: f64,
    center_y: f64,
    prev_x: f64,
    prev_y: f64,
    radius: f64,
    strength: f64,
    mode: u32,
    out_xy: &mut [f64],
) -> Result<usize, DrawingCoreError> {
    if !points_xy.len().is_multiple_of(2) || out_xy.len() < points_xy.len() {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: points_xy.len(),
            actual: out_xy.len(),
        });
    }
    if mode > 3 {
        return Err(DrawingCoreError::InvalidParameter { name: "mode" });
    }
    let count = points_xy.len() / 2;
    if radius <= 0.0 {
        out_xy[..points_xy.len()].copy_from_slice(points_xy);
        return Ok(count);
    }
    let s = strength.clamp(0.0, 1.0);
    let dir_x = center_x - prev_x;
    let dir_y = center_y - prev_y;

    for i in 0..count {
        let px = points_xy[i * 2];
        let py = points_xy[i * 2 + 1];
        let dx = px - center_x;
        let dy = py - center_y;
        let dist = dx.hypot(dy);
        if dist >= radius {
            out_xy[i * 2] = px;
            out_xy[i * 2 + 1] = py;
            continue;
        }
        let t = dist / radius;
        let falloff = (1.0 - t * t * (3.0 - 2.0 * t)) * s;
        let (nx, ny) = match mode {
            0 => (px + dir_x * falloff, py + dir_y * falloff),
            1 => {
                let factor = 1.0 + falloff * 0.5;
                (center_x + dx * factor, center_y + dy * factor)
            }
            2 => {
                let factor = 1.0 - falloff * 0.5;
                (center_x + dx * factor, center_y + dy * factor)
            }
            _ => {
                let angle = falloff * PI * 0.5;
                let (sn, cs) = angle.sin_cos();
                (center_x + dx * cs - dy * sn, center_y + dx * sn + dy * cs)
            }
        };
        out_xy[i * 2] = nx;
        out_xy[i * 2 + 1] = ny;
    }
    Ok(count)
}

#[derive(Clone, Copy)]
struct ColorBucket4Bit {
    key: u16,
    count: u32,
    sum_r: u64,
    sum_g: u64,
    sum_b: u64,
}

/// 이미지 트레이스 결정적 색상 레이어 양자화 (`studio-image-trace.ts` `buildStudioImageTraceLayers` 0-diff 호환).
#[allow(clippy::too_many_arguments)]
pub fn quantize_image_trace_layers(
    rgba: &[u8],
    width: u32,
    height: u32,
    max_colors: u32,
    lineart_mode: bool,
    ink_luma_threshold: f64,
    min_layer_pixels: u32,
    out_masks: &mut [u8],
    out_meta_u32: &mut [u32],
) -> Result<usize, DrawingCoreError> {
    let pixel_total = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if rgba.len() < rgba_len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: rgba.len(),
        });
    }

    if lineart_mode {
        if out_masks.len() < pixel_total || out_meta_u32.len() < 4 {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: pixel_total,
                actual: out_masks.len(),
            });
        }
        out_masks[..pixel_total].fill(0);
        let mut count = 0u64;
        let mut sr = 0u64;
        let mut sg = 0u64;
        let mut sb = 0u64;
        for (p, mask_px) in out_masks[..pixel_total].iter_mut().enumerate() {
            let i = p * 4;
            let (r, g, b, a) = (rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]);
            let lum = 0.2126 * f64::from(r) + 0.7152 * f64::from(g) + 0.0722 * f64::from(b);
            if a >= 32 && (lum <= ink_luma_threshold || a < 245) {
                *mask_px = 255;
                count += 1;
                sr += u64::from(r);
                sg += u64::from(g);
                sb += u64::from(b);
            }
        }
        if count == 0 {
            return Ok(0);
        }
        out_meta_u32[0] = u32::from(js_math_round_u8(sr as f64 / count as f64));
        out_meta_u32[1] = u32::from(js_math_round_u8(sg as f64 / count as f64));
        out_meta_u32[2] = u32::from(js_math_round_u8(sb as f64 / count as f64));
        out_meta_u32[3] = count as u32;
        return Ok(1);
    }

    let k_max = max_colors.clamp(1, 16) as usize;
    if out_masks.len() < pixel_total * k_max || out_meta_u32.len() < k_max * 4 {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: pixel_total * k_max,
            actual: out_masks.len(),
        });
    }

    let mut buckets = [ColorBucket4Bit {
        key: 0,
        count: 0,
        sum_r: 0,
        sum_g: 0,
        sum_b: 0,
    }; 4096];
    for (idx, b) in buckets.iter_mut().enumerate() {
        b.key = idx as u16;
    }

    let mut any_opaque = false;
    for p in 0..pixel_total {
        let i = p * 4;
        if rgba[i + 3] < 128 {
            continue;
        }
        any_opaque = true;
        let (r, g, b) = (rgba[i], rgba[i + 1], rgba[i + 2]);
        let key =
            (((usize::from(r) >> 4) << 8) | ((usize::from(g) >> 4) << 4) | (usize::from(b) >> 4))
                & 0x0fff;
        let bkt = &mut buckets[key];
        bkt.count += 1;
        bkt.sum_r += u64::from(r);
        bkt.sum_g += u64::from(g);
        bkt.sum_b += u64::from(b);
    }
    if !any_opaque {
        return Ok(0);
    }

    let mut non_empty: Vec<ColorBucket4Bit> = buckets.into_iter().filter(|b| b.count > 0).collect();
    non_empty.sort_by(|l, r| r.count.cmp(&l.count).then_with(|| l.key.cmp(&r.key)));
    non_empty.truncate(k_max);

    let seeds: Vec<(f64, f64, f64)> = non_empty
        .iter()
        .map(|b| {
            let c = f64::from(b.count);
            (b.sum_r as f64 / c, b.sum_g as f64 / c, b.sum_b as f64 / c)
        })
        .collect();
    let seed_len = seeds.len();
    let mut temp_masks = vec![vec![0u8; pixel_total]; seed_len];
    let mut sums = vec![(0u32, 0u64, 0u64, 0u64); seed_len];

    for (p, px) in rgba[..pixel_total * 4]
        .as_chunks::<4>()
        .0
        .iter()
        .enumerate()
    {
        if px[3] < 128 {
            continue;
        }
        let (r, g, b) = (f64::from(px[0]), f64::from(px[1]), f64::from(px[2]));
        let mut best = 0usize;
        let mut best_d = f64::INFINITY;
        for (s_idx, &(sr, sg, sb)) in seeds.iter().enumerate() {
            let d = (r - sr) * (r - sr) + (g - sg) * (g - sg) + (b - sb) * (b - sb);
            if d < best_d {
                best_d = d;
                best = s_idx;
            }
        }
        temp_masks[best][p] = 255;
        let entry = &mut sums[best];
        entry.0 += 1;
        entry.1 += u64::from(px[0]);
        entry.2 += u64::from(px[1]);
        entry.3 += u64::from(px[2]);
    }

    let mut layers: Vec<(usize, u32, [u8; 3])> = Vec::with_capacity(seed_len);
    for (s_idx, &(cnt, sr, sg, sb)) in sums.iter().enumerate() {
        if cnt == 0 {
            continue;
        }
        let cf = f64::from(cnt);
        layers.push((
            s_idx,
            cnt,
            [
                js_math_round_u8(sr as f64 / cf),
                js_math_round_u8(sg as f64 / cf),
                js_math_round_u8(sb as f64 / cf),
            ],
        ));
    }
    layers.sort_by_key(|layer| core::cmp::Reverse(layer.1));
    let kept: Vec<(usize, u32, [u8; 3])> = layers
        .iter()
        .copied()
        .filter(|l| l.1 >= min_layer_pixels)
        .collect();
    let final_layers = if kept.is_empty() {
        layers.into_iter().take(1).collect()
    } else {
        kept
    };

    for (out_idx, (seed_idx, cnt, rgb)) in final_layers.iter().enumerate() {
        let mask_dst = &mut out_masks[out_idx * pixel_total..(out_idx + 1) * pixel_total];
        mask_dst.copy_from_slice(&temp_masks[*seed_idx]);
        let m_off = out_idx * 4;
        out_meta_u32[m_off] = u32::from(rgb[0]);
        out_meta_u32[m_off + 1] = u32::from(rgb[1]);
        out_meta_u32[m_off + 2] = u32::from(rgb[2]);
        out_meta_u32[m_off + 3] = *cnt;
    }
    Ok(final_layers.len())
}
