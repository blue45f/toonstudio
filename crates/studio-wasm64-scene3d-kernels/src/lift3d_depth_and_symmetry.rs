//! Studio Lift 3D 깊이장(2패스 3/4 챔퍼 거리·명암 부조·4종 프로파일·마스크 평활화) 및
//! 좌우대칭 축 탐색·대칭 높이 혼합 순수 안전 `#![no_std]+alloc` 커널 (`#![forbid(unsafe_code)]`).

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f64x2, f64x2_abs, f64x2_extract_lane, f64x2_lt, f64x2_mul, f64x2_pmax, f64x2_pmin, f64x2_splat, f64x2_sub, i32x4, i32x4_abs, i32x4_all_true, i32x4_bitmask, i32x4_extract_lane, i32x4_ge, i32x4_gt, i32x4_ne, i32x4_splat, i32x4_sub, u8x16, u8x16_bitmask, u8x16_eq, u8x16_splat, v128_and};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f64x2, f64x2_abs, f64x2_extract_lane, f64x2_lt, f64x2_mul, f64x2_pmax, f64x2_pmin, f64x2_splat, f64x2_sub, i32x4, i32x4_abs, i32x4_all_true, i32x4_bitmask, i32x4_extract_lane, i32x4_ge, i32x4_gt, i32x4_ne, i32x4_splat, i32x4_sub, u8x16, u8x16_bitmask, u8x16_eq, u8x16_splat, v128_and};

use crate::scalar_clamp_sort::clamp_f64;
use crate::{clamp01_f64, floor_f64, pow_unit_f64, round_js_f64, sqrt_f64, Scene3dKernelError};

const CHAMFER_ORTHO: i32 = 3;
const CHAMFER_DIAG: i32 = 4;
const SLAB_BEVEL: f64 = 0.18;
const AXIS_STEP: f64 = 0.5;
const AXIS_SPAN_RATIO: f64 = 0.15;

pub const LIFT3D_MAX_SMOOTHING: u32 = 24;
pub const LIFT3D_DEFAULT_CONFIDENT_SCORE: f64 = 0.82;
pub const LIFT3D_PARAMS_LEN: usize = 5;
pub const LIFT3D_SUMMARY_LEN: usize = 6;

pub const LIFT3D_FLAG_RUN_DEPTH: u32 = 1 << 0;
pub const LIFT3D_FLAG_RUN_FIND_SYMMETRY: u32 = 1 << 1;
pub const LIFT3D_FLAG_RUN_APPLY_SYMMETRY: u32 = 1 << 2;
pub const LIFT3D_FLAG_INVERT_RELIEF: u32 = 1 << 3;
pub const LIFT3D_FLAG_PIN_RIM: u32 = 1 << 4;
pub const LIFT3D_FLAG_REQUIRE_CONFIDENT: u32 = 1 << 5;

/// 정본 Lift3D 깊이 프로파일 (`studio-lift3d-contract.ts` 4종).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum Lift3dDepthProfile {
    Round = 0,
    Soft = 1,
    Slab = 2,
    Relief = 3,
}

impl Lift3dDepthProfile {
    #[inline]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Round),
            1 => Some(Self::Soft),
            2 => Some(Self::Slab),
            3 => Some(Self::Relief),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Lift3dDepthConfig {
    pub profile: Lift3dDepthProfile,
    pub relief_gamma: f64,
    pub invert_relief: bool,
    pub edge_taper: f64,
    pub smoothing: u32,
    pub pin_rim: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Lift3dSymmetryResult {
    pub found: bool,
    pub axis_x: f64,
    pub score: f64,
    pub confident: bool,
    pub applied: bool,
}

#[inline]
fn validate_dims(width: usize, height: usize) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)
}

/// 2패스 정수 3/4 챔퍼 거리장(격자 밖은 배경 0)과 최대 정수 거리를 반환한다.
fn compute_chamfer_distance_i32(
    cells: &[u8],
    width: usize,
    height: usize,
) -> Result<(Vec<i32>, i32), Scene3dKernelError> {
    let size = validate_dims(width, height)?;
    if cells.len() != size {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let far = i32::try_from(width)
        .ok()
        .and_then(|w| i32::try_from(height).ok().and_then(|h| w.checked_add(h)))
        .and_then(|s| s.checked_mul(CHAMFER_DIAG))
        .ok_or(Scene3dKernelError::InvalidDimensions)?;

    let mut dist = vec![0i32; size];
    for (d, &c) in dist.iter_mut().zip(cells.iter()) {
        if c == 1 { *d = far; }
    }
    // Pass 1: 좌상단 → 우하단
    for d in &mut dist[..width] {
        if *d != 0 { *d = (*d).min(CHAMFER_ORTHO); }
    }
    for y in 1..height {
        let (prev, cur) = ((y - 1) * width, y * width);
        if dist[cur] != 0 { dist[cur] = dist[cur].min(CHAMFER_ORTHO); }
        for x in 1..width.saturating_sub(1) {
            let idx = cur + x;
            let best = dist[idx];
            if best == 0 { continue; }
            let p = prev + x;
            dist[idx] = best
                .min(dist[p - 1] + CHAMFER_DIAG).min(dist[p] + CHAMFER_ORTHO)
                .min(dist[p + 1] + CHAMFER_DIAG).min(dist[idx - 1] + CHAMFER_ORTHO);
        }
        if width > 1 {
            let (idx, p) = (cur + width - 1, prev + width - 1);
            if dist[idx] != 0 {
                dist[idx] = dist[idx]
                    .min(dist[p - 1] + CHAMFER_DIAG).min(dist[p] + CHAMFER_ORTHO)
                    .min(CHAMFER_DIAG).min(dist[idx - 1] + CHAMFER_ORTHO);
            }
        }
    }
    // Pass 2: 우하단 → 좌상단 + 최대 거리 수집
    let mut max_d = 0i32;
    let last_row = (height - 1) * width;
    for d in dist[last_row..last_row + width].iter_mut().rev() {
        if *d != 0 { *d = (*d).min(CHAMFER_ORTHO); max_d = max_d.max(*d); }
    }
    for y in (0..height.saturating_sub(1)).rev() {
        let (next, cur) = ((y + 1) * width, y * width);
        let right = cur + width - 1;
        if dist[right] != 0 { dist[right] = dist[right].min(CHAMFER_ORTHO); max_d = max_d.max(dist[right]); }
        for x in (1..width.saturating_sub(1)).rev() {
            let idx = cur + x;
            let best = dist[idx];
            if best == 0 { continue; }
            let n = next + x;
            let v = best
                .min(dist[n + 1] + CHAMFER_DIAG).min(dist[n] + CHAMFER_ORTHO)
                .min(dist[n - 1] + CHAMFER_DIAG).min(dist[idx + 1] + CHAMFER_ORTHO);
            dist[idx] = v;
            max_d = max_d.max(v);
        }
        if width > 1 && dist[cur] != 0 {
            let v = dist[cur]
                .min(dist[next + 1] + CHAMFER_DIAG).min(dist[next] + CHAMFER_ORTHO)
                .min(CHAMFER_DIAG).min(dist[cur + 1] + CHAMFER_ORTHO);
            dist[cur] = v;
            max_d = max_d.max(v);
        }
    }
    Ok((dist, max_d))
}

#[inline]
fn smooth_cell_checked(cur: &[f64], nxt: &mut [f64], cells: &[u8], w: usize, h: usize, x: usize, y: usize) {
    let idx = y * w + x;
    if cells[idx] == 0 { return; }
    let (mut sum, mut cnt) = (0.0, 0u32);
    if x > 0 && cells[idx - 1] == 1 { sum += cur[idx - 1]; cnt += 1; }
    if x + 1 < w && cells[idx + 1] == 1 { sum += cur[idx + 1]; cnt += 1; }
    if y > 0 && cells[idx - w] == 1 { sum += cur[idx - w]; cnt += 1; }
    if y + 1 < h && cells[idx + w] == 1 { sum += cur[idx + w]; cnt += 1; }
    if cnt > 0 { nxt[idx] = (cur[idx] + sum / f64::from(cnt)) / 2.0; }
}

/// 마스크 내부 4-이웃 라플라시안 평활화(`0..=24` 패스, 좌→우→상→하 가산 순서 0-ULP 일치).
fn smooth_heights_in_place(heights: &mut [f64], cells: &[u8], w: usize, h: usize, iterations: u32, pin_rim: bool) {
    let passes = iterations.min(LIFT3D_MAX_SMOOTHING);
    if passes == 0 || heights.is_empty() { return; }
    let mut scratch = heights.to_vec();
    for pass in 0..passes {
        let (cur, nxt): (&[f64], &mut [f64]) =
            if (pass & 1) == 0 { (&*heights, &mut scratch) } else { (&scratch, &mut *heights) };
        if !pin_rim {
            for x in 0..w { smooth_cell_checked(cur, nxt, cells, w, h, x, 0); }
            if h > 1 { for x in 0..w { smooth_cell_checked(cur, nxt, cells, w, h, x, h - 1); } }
        }
        for y in 1..h.saturating_sub(1) {
            if !pin_rim {
                smooth_cell_checked(cur, nxt, cells, w, h, 0, y);
                if w > 1 { smooth_cell_checked(cur, nxt, cells, w, h, w - 1, y); }
            }
            let (row, prev_row, next_row) = (y * w, (y - 1) * w, (y + 1) * w);
            for x in 1..w.saturating_sub(1) {
                let idx = row + x;
                if cells[idx] == 0 { continue; }
                let all4 = cells[idx - 1] == 1 && cells[idx + 1] == 1
                    && cells[prev_row + x] == 1 && cells[next_row + x] == 1;
                if all4 {
                    let sum = ((cur[idx - 1] + cur[idx + 1]) + cur[prev_row + x]) + cur[next_row + x];
                    nxt[idx] = (cur[idx] + sum / 4.0) / 2.0;
                } else if !pin_rim {
                    smooth_cell_checked(cur, nxt, cells, w, h, x, y);
                }
            }
        }
    }
    if (passes & 1) == 1 { heights.copy_from_slice(&scratch); }
}

/// 2패스 챔퍼 거리장 + 명암 정규화(`relief`) + 4종 프로파일 + 마스크 평활화를 일괄 실행한다.
pub fn build_lift3d_depth_field_f64(
    cells: &[u8],
    luminance: Option<&[f64]>,
    width: usize,
    height: usize,
    cfg: &Lift3dDepthConfig,
    out_heights: &mut [f64],
) -> Result<f64, Scene3dKernelError> {
    let size = validate_dims(width, height)?;
    if cells.len() != size || out_heights.len() != size {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let (dist, max_d) = compute_chamfer_distance_i32(cells, width, height)?;
    let max_distance = f64::from(max_d) / f64::from(CHAMFER_ORTHO);
    let span = (max_distance - 1.0).max(1e-6);

    if cfg.profile == Lift3dDepthProfile::Relief {
        let lum = luminance.ok_or(Scene3dKernelError::BufferLengthMismatch)?;
        if lum.len() != size { return Err(Scene3dKernelError::BufferLengthMismatch); }
        if !cfg.relief_gamma.is_finite() { return Err(Scene3dKernelError::InvalidParameter); }
        let gamma = clamp_f64(cfg.relief_gamma, 0.2, 4.0);
        let taper = clamp01_f64(cfg.edge_taper);
        let (mut min_l, mut max_l) = (f64::INFINITY, f64::NEG_INFINITY);
        for (&c, &v) in cells.iter().zip(lum.iter()) {
            if c == 0 { continue; }
            if v < min_l { min_l = v; }
            if v > max_l { max_l = v; }
        }
        let flat = !min_l.is_finite() || !max_l.is_finite() || (max_l - min_l) < 1e-6;
        let inv_range = if flat { 0.0 } else { 1.0 / (max_l - min_l) };
        for i in 0..size {
            let c = cells[i];
            if c == 0 { out_heights[i] = 0.0; continue; }
            let sh = if c != 1 { 0.0 } else if flat { 0.5 } else { clamp01_f64((lum[i] - min_l) * inv_range) };
            let u = clamp01_f64(if cfg.invert_relief { 1.0 - sh } else { sh });
            let base = if gamma == 1.0 { u } else if gamma == 2.0 { u * u } else if gamma == 0.5 { sqrt_f64(u) } else { pow_unit_f64(u, gamma) };
            let edge = clamp01_f64((f64::from(dist[i]) / f64::from(CHAMFER_ORTHO) - 1.0) / span);
            out_heights[i] = base * (1.0 - taper) + base * taper * edge;
        }
    } else {
        for i in 0..size {
            if cells[i] == 0 { out_heights[i] = 0.0; continue; }
            let t = clamp01_f64((f64::from(dist[i]) / f64::from(CHAMFER_ORTHO) - 1.0) / span);
            out_heights[i] = match cfg.profile {
                Lift3dDepthProfile::Round => {
                    let arg = 2.0 * t - t * t;
                    if arg <= 0.0 { 0.0 } else { sqrt_f64(arg) }
                }
                Lift3dDepthProfile::Soft => (t * t) * (3.0 - 2.0 * t),
                Lift3dDepthProfile::Slab => (t / SLAB_BEVEL).min(1.0),
                Lift3dDepthProfile::Relief => t,
            };
        }
    }
    smooth_heights_in_place(out_heights, cells, width, height, cfg.smoothing, cfg.pin_rim);
    Ok(max_distance)
}

/// 무게중심 기준 `0.5` 간격 IoU(`!inGrid` 합집합 보정 포함)로 최적 좌우대칭 축을 탐색한다.
pub fn find_lift3d_symmetry_axis_f64(
    cells: &[u8],
    width: usize,
    height: usize,
    confident_threshold: f64,
) -> Result<Lift3dSymmetryResult, Scene3dKernelError> {
    let size = validate_dims(width, height)?;
    if cells.len() != size { return Err(Scene3dKernelError::BufferLengthMismatch); }

    let (mut sum_x, mut total_ones) = (0u64, 0usize);
    let (mut min_x, mut max_x, mut min_y, mut max_y) = (width, 0usize, height, 0usize);
    for y in 0..height {
        let row = &cells[y * width..(y + 1) * width];
        for (x, &c) in row.iter().enumerate() {
            if c == 1 {
                sum_x += x as u64; total_ones += 1;
                min_x = min_x.min(x); max_x = max_x.max(x);
                min_y = min_y.min(y); max_y = max_y.max(y);
            }
        }
    }
    if total_ones == 0 {
        return Ok(Lift3dSymmetryResult { found: false, axis_x: 0.0, score: 0.0, confident: false, applied: false });
    }

    let centroid = (sum_x as f64) / (total_ones as f64);
    let reach = ((max_x - min_x).max(1) as f64 * AXIS_SPAN_RATIO).max(AXIS_STEP);
    let first = (round_js_f64((centroid - reach) / AXIS_STEP) * AXIS_STEP).max(0.0);
    let last = ((width - 1) as f64).min(centroid + reach);

    let (mut best_axis, mut best_score) = (centroid, -1.0_f64);
    let mut k = round_js_f64(first * 2.0) as usize;
    while (k as f64) * 0.5 <= last {
        let (x_min, x_max) = (k.saturating_sub(width - 1), k.min(width - 1));
        let mut intersection = 0usize;
        if x_min <= x_max {
            let span_len = x_max - x_min + 1;
            let (half_pairs, has_mid, mid) = (span_len / 2, (span_len & 1) == 1, x_min + span_len / 2);
            for y in min_y..=max_y {
                let row = &cells[y * width..(y + 1) * width];
                let left = &row[x_min..x_min + half_pairs];
                let right = &row[x_max + 1 - half_pairs..=x_max];
                let mut pairs = 0usize;
                for (&a, &b) in left.iter().zip(right.iter().rev()) {
                    pairs += usize::from((a == 1) & (b == 1));
                }
                intersection += pairs * 2 + usize::from(has_mid && row[mid] == 1);
            }
        }
        // 포함-배제: 격자 밖 거울상 셀의 합집합 보정은 `2 * total_ones - intersection`과 항등.
        let union = 2 * total_ones - intersection;
        let score = if union == 0 { 0.0 } else { (intersection as f64) / (union as f64) };
        if score > best_score { best_score = score; best_axis = (k as f64) * 0.5; }
        k += 1;
    }

    let score = clamp01_f64(best_score);
    let thresh = if confident_threshold.is_finite() { confident_threshold } else { LIFT3D_DEFAULT_CONFIDENT_SCORE };
    Ok(Lift3dSymmetryResult { found: true, axis_x: best_axis, score, confident: score >= thresh, applied: false })
}

/// 지정 축 `axis_x`와 혼합 강도 `strength`로 좌우 높이를 대칭 평균한다(`in_heights == None`이면 제자리).
pub fn apply_lift3d_symmetry_heights_f64(
    cells: &[u8],
    width: usize,
    height: usize,
    in_heights: Option<&[f64]>,
    out_heights: &mut [f64],
    axis_x: f64,
    strength: f64,
) -> Result<bool, Scene3dKernelError> {
    let size = validate_dims(width, height)?;
    if cells.len() != size || out_heights.len() != size { return Err(Scene3dKernelError::BufferLengthMismatch); }
    if let Some(src) = in_heights {
        if src.len() != size { return Err(Scene3dKernelError::BufferLengthMismatch); }
        out_heights.copy_from_slice(src);
    }
    let mix = clamp01_f64(strength);
    if mix <= 0.0 { return Ok(false); }
    if !axis_x.is_finite() { return Err(Scene3dKernelError::InvalidParameter); }

    let (one_minus_mix, two_axis) = (1.0 - mix, 2.0 * axis_x);
    if two_axis == floor_f64(two_axis) && (-1.0e9..=1.0e9).contains(&two_axis) {
        let k_i = two_axis as isize;
        let max_k = (width - 1).saturating_mul(2) as isize;
        if k_i >= 0 && k_i <= max_k {
            let k = k_i as usize;
            let (x_min, x_max) = (k.saturating_sub(width - 1), k.min(width - 1));
            let span_len = x_max - x_min + 1;
            let (half_pairs, has_mid, mid) = (span_len / 2, (span_len & 1) == 1, x_min + span_len / 2);
            for y in 0..height {
                let rs = y * width;
                let (rc, rh) = (&cells[rs..rs + width], &mut out_heights[rs..rs + width]);
                for off in 0..half_pairs {
                    let (lx, rx) = (x_min + off, x_max - off);
                    if rc[lx] != 0 && rc[rx] != 0 {
                        let (hl, hr) = (rh[lx], rh[rx]);
                        let avg = (hl + hr) / 2.0;
                        rh[lx] = hl * one_minus_mix + avg * mix;
                        rh[rx] = hr * one_minus_mix + avg * mix;
                    }
                }
                if has_mid && rc[mid] != 0 {
                    let hm = rh[mid];
                    rh[mid] = hm * one_minus_mix + ((hm + hm) / 2.0) * mix;
                }
            }
        }
    } else {
        let snapshot = out_heights.to_vec();
        for y in 0..height {
            let rs = y * width;
            for x in 0..width {
                if cells[rs + x] == 0 { continue; }
                let mx = round_js_f64(two_axis - (x as f64)) as isize;
                if mx < 0 || (mx as usize) >= width || cells[rs + mx as usize] == 0 { continue; }
                let hx = snapshot[rs + x];
                let avg = (hx + snapshot[rs + mx as usize]) / 2.0;
                out_heights[rs + x] = hx * one_minus_mix + avg * mix;
            }
        }
    }
    Ok(true)
}

/// 대칭 축 탐색과 조건부 대칭 높이 혼합을 한 번에 수행한다.
#[allow(clippy::too_many_arguments)]
pub fn find_lift3d_symmetry_axis_and_apply_f64(
    cells: &[u8],
    width: usize,
    height: usize,
    in_heights: Option<&[f64]>,
    out_heights: Option<&mut [f64]>,
    strength: f64,
    confident_threshold: f64,
    require_confident: bool,
) -> Result<Lift3dSymmetryResult, Scene3dKernelError> {
    let mut sym = find_lift3d_symmetry_axis_f64(cells, width, height, confident_threshold)?;
    if let Some(out) = out_heights {
        if sym.found && (!require_confident || sym.confident) && strength > 0.0 {
            sym.applied = apply_lift3d_symmetry_heights_f64(
                cells, width, height, in_heights, out, sym.axis_x, strength,
            )?;
        } else if let Some(src) = in_heights {
            if src.len() != out.len() { return Err(Scene3dKernelError::BufferLengthMismatch); }
            out.copy_from_slice(src);
        }
    }
    Ok(sym)
}

#[inline]
fn compare_card_owner_strips(left: &[i32], right: &[i32], crossings: &mut u32, gaps: &mut u32, max_gap: &mut u32) {
    #[cfg(all(target_family = "wasm", target_feature = "simd128"))]
    let (a_rem, b_rem) = {
        let (zero, one) = (i32x4_splat(0), i32x4_splat(1));
        let ((ac_all, a_tail), (bc_all, b_tail)) = (left.as_chunks::<4>(), right.as_chunks::<4>());
        for (ac, bc) in ac_all.iter().zip(bc_all.iter()) {
            let (va, vb) = (i32x4(ac[0], ac[1], ac[2], ac[3]), i32x4(bc[0], bc[1], bc[2], bc[3]));
            let cross = v128_and(v128_and(i32x4_ge(va, zero), i32x4_ge(vb, zero)), i32x4_ne(va, vb));
            let cm = i32x4_bitmask(cross) as u32;
            if cm == 0 { continue; }
            *crossings += cm.count_ones();
            let dist = i32x4_abs(i32x4_sub(va, vb));
            let mut gm = i32x4_bitmask(v128_and(cross, i32x4_gt(dist, one))) as u32;
            if gm != 0 {
                *gaps += gm.count_ones();
                let ds = [
                    i32x4_extract_lane::<0>(dist) as u32, i32x4_extract_lane::<1>(dist) as u32,
                    i32x4_extract_lane::<2>(dist) as u32, i32x4_extract_lane::<3>(dist) as u32,
                ];
                while gm != 0 {
                    let lane = gm.trailing_zeros() as usize;
                    if ds[lane] > *max_gap { *max_gap = ds[lane]; }
                    gm &= gm - 1;
                }
            }
        }
        (a_tail, b_tail)
    };
    #[cfg(not(all(target_family = "wasm", target_feature = "simd128")))]
    let (a_rem, b_rem) = (left, right);

    for (&ha, &hb) in a_rem.iter().zip(b_rem.iter()) {
        if ha >= 0 && hb >= 0 && ha != hb {
            *crossings += 1;
            let dist = ha.abs_diff(hb);
            if dist >= 2 {
                *gaps += 1;
                if dist > *max_gap { *max_gap = dist; }
            }
        }
    }
}

/// 시차 카드 배열(`card_count * width * height`)의 인접 카드 경계·깊이 틈(`[crossings, gaps, max_gap]`)을 계산한다.
pub fn count_lift3d_card_depth_gaps(cards: &[u8], card_count: usize, width: usize, height: usize) -> Result<[u32; 3], Scene3dKernelError> {
    let face_count = validate_dims(width, height)?;
    if face_count > i32::MAX as usize || card_count > i32::MAX as usize {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let total_len = card_count.checked_mul(face_count).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if cards.len() != total_len { return Err(Scene3dKernelError::BufferLengthMismatch); }
    if card_count <= 1 { return Ok([0, 0, 0]); }

    let mut owner = Vec::new();
    owner.try_reserve_exact(face_count).map_err(|_| Scene3dKernelError::AllocationFailed)?;
    owner.resize(face_count, -1i32);

    // Pass 1: 소유자 맵 구축 (WASM SIMD128: u8x16_eq + bitmask로 빈 16셀 런 1분기 스킵)
    for card_idx in 0..card_count {
        let present = &cards[card_idx * face_count..(card_idx + 1) * face_count];
        let cid = card_idx as i32;
        #[cfg(all(target_family = "wasm", target_feature = "simd128"))]
        {
            let ones = u8x16_splat(1);
            let (chunks, tail) = present.as_chunks::<16>();
            for (ci, c) in chunks.iter().enumerate() {
                let v = u8x16(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10], c[11], c[12], c[13], c[14], c[15]);
                let mut mask = u8x16_bitmask(u8x16_eq(v, ones)) as u32;
                if mask == 0 { continue; }
                let base = ci * 16;
                if mask == 0xFFFF { owner[base..base + 16].fill(cid); } else {
                    while mask != 0 {
                        owner[base + mask.trailing_zeros() as usize] = cid;
                        mask &= mask - 1;
                    }
                }
            }
            let tb = chunks.len() * 16;
            for (off, &cell) in tail.iter().enumerate() { if cell == 1 { owner[tb + off] = cid; } }
        }
        #[cfg(not(all(target_family = "wasm", target_feature = "simd128")))]
        for (slot, &cell) in owner.iter_mut().zip(present.iter()) { if cell == 1 { *slot = cid; } }
    }

    // Pass 2: 오른쪽·아래 인접 경계 비교
    let (mut crossings, mut gaps, mut max_gap) = (0u32, 0u32, 0u32);
    for y in 0..height {
        let row = &owner[y * width..(y + 1) * width];
        if width > 1 { compare_card_owner_strips(&row[..width - 1], &row[1..width], &mut crossings, &mut gaps, &mut max_gap); }
        if y + 1 < height {
            compare_card_owner_strips(row, &owner[(y + 1) * width..(y + 2) * width], &mut crossings, &mut gaps, &mut max_gap);
        }
    }
    Ok([crossings, gaps, max_gap])
}

/// 인터리브 `f64` 정점 좌표를 `target_height` 기준 균일 스케일·XZ 중심·`y = 0` 접지 정규화한다(0-ULP JS 동등, 0-mutation 검증).
pub fn normalize_lift3d_positions_f64(
    in_positions: &[f64],
    target_height: f64,
    out_positions: &mut [f64],
    out_bounds: &mut [f64],
) -> Result<usize, Scene3dKernelError> {
    if !target_height.is_finite() || target_height <= 0.0 { return Err(Scene3dKernelError::InvalidParameter); }
    if in_positions.is_empty() || !in_positions.len().is_multiple_of(3) { return Err(Scene3dKernelError::InvalidDimensions); }
    if out_positions.len() != in_positions.len() || out_bounds.len() != 6 { return Err(Scene3dKernelError::BufferLengthMismatch); }
    let vertex_count = in_positions.len() / 3;

    // Pass 1: AABB + 전 좌표 유한성 검증 (출력 버퍼 쓰기 전)
    #[cfg(all(target_family = "wasm", target_feature = "simd128"))]
    let (min_x, min_y, min_z, max_x, max_y, max_z) = {
        let (v_inf, v_ninf) = (f64x2_splat(f64::INFINITY), f64x2_splat(f64::NEG_INFINITY));
        let (mut vmin_x, mut vmin_y, mut vmin_z) = (v_inf, v_inf, v_inf);
        let (mut vmax_x, mut vmax_y, mut vmax_z) = (v_ninf, v_ninf, v_ninf);
        let mut finite_acc = i32x4_splat(-1);
        let (pairs, tail) = in_positions.as_chunks::<6>();
        for p in pairs {
            let (vx, vy, vz) = (f64x2(p[0], p[3]), f64x2(p[1], p[4]), f64x2(p[2], p[5]));
            finite_acc = v128_and(finite_acc, v128_and(f64x2_lt(f64x2_abs(vx), v_inf), v128_and(f64x2_lt(f64x2_abs(vy), v_inf), f64x2_lt(f64x2_abs(vz), v_inf))));
            vmin_x = f64x2_pmin(vmin_x, vx); vmax_x = f64x2_pmax(vmax_x, vx);
            vmin_y = f64x2_pmin(vmin_y, vy); vmax_y = f64x2_pmax(vmax_y, vy);
            vmin_z = f64x2_pmin(vmin_z, vz); vmax_z = f64x2_pmax(vmax_z, vz);
        }
        if !i32x4_all_true(finite_acc) { return Err(Scene3dKernelError::InvalidParameter); }
        // 두 레인이 +0.0/-0.0으로 갈릴 때만 최초 0의 부호 비트를 복원해 순차 스칼라/JS와 0-ULP 비트를 일치시킨다.
        let first_zero = |axis: usize| -> f64 {
            in_positions.as_chunks::<3>().0.iter().map(|v| v[axis]).find(|&c| c == 0.0).unwrap_or(0.0)
        };
        let rmin = |v, axis: usize| {
            let (a, b) = (f64x2_extract_lane::<0>(v), f64x2_extract_lane::<1>(v));
            if a == 0.0 && b == 0.0 && a.to_bits() != b.to_bits() { first_zero(axis) } else if b < a { b } else { a }
        };
        let rmax = |v, axis: usize| {
            let (a, b) = (f64x2_extract_lane::<0>(v), f64x2_extract_lane::<1>(v));
            if a == 0.0 && b == 0.0 && a.to_bits() != b.to_bits() { first_zero(axis) } else if a < b { b } else { a }
        };
        let (mut mx, mut my, mut mz) = (rmin(vmin_x, 0), rmin(vmin_y, 1), rmin(vmin_z, 2));
        let (mut xx, mut xy, mut xz) = (rmax(vmax_x, 0), rmax(vmax_y, 1), rmax(vmax_z, 2));
        if tail.len() == 3 {
            let (x, y, z) = (tail[0], tail[1], tail[2]);
            if !x.is_finite() || !y.is_finite() || !z.is_finite() { return Err(Scene3dKernelError::InvalidParameter); }
            (mx, my, mz) = (if x < mx { x } else { mx }, if y < my { y } else { my }, if z < mz { z } else { mz });
            (xx, xy, xz) = (if x > xx { x } else { xx }, if y > xy { y } else { xy }, if z > xz { z } else { xz });
        }
        (mx, my, mz, xx, xy, xz)
    };
    #[cfg(not(all(target_family = "wasm", target_feature = "simd128")))]
    let (min_x, min_y, min_z, max_x, max_y, max_z) = {
        let (mut mx, mut my, mut mz) = (f64::INFINITY, f64::INFINITY, f64::INFINITY);
        let (mut xx, mut xy, mut xz) = (f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for &[x, y, z] in in_positions.as_chunks::<3>().0 {
            if !x.is_finite() || !y.is_finite() || !z.is_finite() { return Err(Scene3dKernelError::InvalidParameter); }
            (mx, my, mz) = (if x < mx { x } else { mx }, if y < my { y } else { my }, if z < mz { z } else { mz });
            (xx, xy, xz) = (if x > xx { x } else { xx }, if y > xy { y } else { xy }, if z > xz { z } else { xz });
        }
        (mx, my, mz, xx, xy, xz)
    };

    let extent_y = max_y - min_y;
    let scale = if extent_y > 1e-9 { target_height / extent_y } else { 1.0 };
    let (offset_x, offset_z) = ((min_x + max_x) / 2.0, (min_z + max_z) / 2.0);
    let (min_x_out, max_x_out, max_y_out) = ((min_x - offset_x) * scale, (max_x - offset_x) * scale, extent_y * scale);
    let (min_z_out, max_z_out) = ((min_z - offset_z) * scale, (max_z - offset_z) * scale);
    if ![extent_y, offset_x, offset_z, scale, min_x_out, max_x_out, max_y_out, min_z_out, max_z_out].iter().all(|v| v.is_finite()) {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    // Pass 2: 정확한 `(p - off) * scale` IEEE-754 순서 변환
    #[cfg(all(target_family = "wasm", target_feature = "simd128"))]
    {
        let (v_scale, off0, off1, off2) = (f64x2_splat(scale), f64x2(offset_x, min_y), f64x2(offset_z, offset_x), f64x2(min_y, offset_z));
        let ((in_pairs, in_tail), (out_pairs, out_tail)) = (in_positions.as_chunks::<6>(), out_positions.as_chunks_mut::<6>());
        for (ip, op) in in_pairs.iter().zip(out_pairs.iter_mut()) {
            let r0 = f64x2_mul(f64x2_sub(f64x2(ip[0], ip[1]), off0), v_scale);
            let r1 = f64x2_mul(f64x2_sub(f64x2(ip[2], ip[3]), off1), v_scale);
            let r2 = f64x2_mul(f64x2_sub(f64x2(ip[4], ip[5]), off2), v_scale);
            *op = [
                f64x2_extract_lane::<0>(r0), f64x2_extract_lane::<1>(r0), f64x2_extract_lane::<0>(r1),
                f64x2_extract_lane::<1>(r1), f64x2_extract_lane::<0>(r2), f64x2_extract_lane::<1>(r2),
            ];
        }
        if in_tail.len() == 3 {
            out_tail[0] = (in_tail[0] - offset_x) * scale;
            out_tail[1] = (in_tail[1] - min_y) * scale;
            out_tail[2] = (in_tail[2] - offset_z) * scale;
        }
    }
    #[cfg(not(all(target_family = "wasm", target_feature = "simd128")))]
    for (&[x, y, z], ov) in in_positions.as_chunks::<3>().0.iter().zip(out_positions.as_chunks_mut::<3>().0.iter_mut()) {
        *ov = [(x - offset_x) * scale, (y - min_y) * scale, (z - offset_z) * scale];
    }

    out_bounds.copy_from_slice(&[min_x_out, 0.0, min_z_out, max_x_out, max_y_out, max_z_out]);
    Ok(vertex_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn naive_chamfer_ref(cells: &[u8], w: usize, h: usize) -> Vec<i32> {
        let far = ((w + h) as i32) * 4;
        let mut d: Vec<i32> = cells.iter().map(|&c| if c == 1 { far } else { 0 }).collect();
        let at = |buf: &[i32], x: isize, y: isize| -> i32 {
            if x < 0 || y < 0 || x >= w as isize || y >= h as isize { 0 } else { buf[(y as usize) * w + (x as usize)] }
        };
        for y in 0..h as isize {
            for x in 0..w as isize {
                let i = (y as usize) * w + (x as usize);
                if d[i] == 0 { continue; }
                d[i] = d[i].min(at(&d, x - 1, y - 1) + 4).min(at(&d, x, y - 1) + 3)
                    .min(at(&d, x + 1, y - 1) + 4).min(at(&d, x - 1, y) + 3);
            }
        }
        for y in (0..h as isize).rev() {
            for x in (0..w as isize).rev() {
                let i = (y as usize) * w + (x as usize);
                if d[i] == 0 { continue; }
                d[i] = d[i].min(at(&d, x + 1, y + 1) + 4).min(at(&d, x, y + 1) + 3)
                    .min(at(&d, x - 1, y + 1) + 4).min(at(&d, x + 1, y) + 3);
            }
        }
        d
    }

    #[test]
    fn chamfer_matches_naive_across_boundary_shapes() {
        for &(w, h) in &[(1, 1), (1, 5), (5, 1), (2, 2), (2, 3), (3, 2), (9, 9), (21, 17)] {
            let ones = vec![1u8; w * h];
            let (got, max_d) = compute_chamfer_distance_i32(&ones, w, h).unwrap();
            let want = naive_chamfer_ref(&ones, w, h);
            assert_eq!(got, want, "all-ones {w}x{h}");
            assert_eq!(max_d, want.iter().copied().max().unwrap_or(0));

            let mut sparse = vec![0u8; w * h];
            let mut seed = (w * 31 + h * 17 + 7) as u64;
            for cell in &mut sparse {
                seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
                *cell = u8::from(!(seed >> 33).is_multiple_of(3));
            }
            let (got_s, max_s) = compute_chamfer_distance_i32(&sparse, w, h).unwrap();
            let want_s = naive_chamfer_ref(&sparse, w, h);
            assert_eq!(got_s, want_s, "sparse {w}x{h}");
            assert_eq!(max_s, want_s.iter().copied().max().unwrap_or(0));
        }
    }

    #[test]
    fn depth_profiles_relief_and_smoothing_preserve_contract() {
        let (w, h) = (25, 25);
        let mut cells = vec![0u8; w * h];
        for y in 2..23 { for x in 2..23 { cells[y * w + x] = 1; } }
        let mut out = vec![0.0; w * h];
        for profile in [Lift3dDepthProfile::Round, Lift3dDepthProfile::Soft, Lift3dDepthProfile::Slab] {
            let cfg = Lift3dDepthConfig { profile, relief_gamma: 1.0, invert_relief: false, edge_taper: 0.0, smoothing: 2, pin_rim: true };
            let max_d = build_lift3d_depth_field_f64(&cells, None, w, h, &cfg, &mut out).unwrap();
            assert!((max_d - 11.0).abs() < 1e-12);
            assert_eq!(out[2 * w + 2], 0.0);
            assert!(out[12 * w + 12] > 0.96);
        }
        let lum: Vec<f64> = (0..w * h).map(|i| (i / w) as f64 / (h - 1) as f64).collect();
        let relief = Lift3dDepthConfig { profile: Lift3dDepthProfile::Relief, relief_gamma: 1.0, invert_relief: false, edge_taper: 0.35, smoothing: 1, pin_rim: false };
        build_lift3d_depth_field_f64(&cells, Some(&lum), w, h, &relief, &mut out).unwrap();
        assert!(out[20 * w + 12] > out[4 * w + 12]);
    }

    #[test]
    fn symmetry_handles_out_of_grid_union_and_blending() {
        let (w, h) = (8, 4);
        let row = [0u8, 1, 0, 1, 1, 1, 1, 1];
        let mut cells = vec![0u8; w * h];
        for y in 0..h { cells[y * w..(y + 1) * w].copy_from_slice(&row); }
        let sym = find_lift3d_symmetry_axis_f64(&cells, w, h, 0.82).unwrap();
        assert!(sym.found && sym.score < 0.83 && !sym.confident);

        let sym_cells = vec![1u8; 7];
        let mut heights = vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0];
        let applied = apply_lift3d_symmetry_heights_f64(&sym_cells, 7, 1, None, &mut heights, 3.0, 1.0).unwrap();
        assert!(applied && heights[0] == 0.5 && heights[6] == 0.5 && heights[3] == 1.0);
    }

    #[test]
    fn card_depth_gaps_handles_empty_single_adjacent_and_multi_card_jumps() {
        assert_eq!(count_lift3d_card_depth_gaps(&[], 0, 3, 2).unwrap(), [0, 0, 0]);
        assert_eq!(count_lift3d_card_depth_gaps(&[1, 1, 1, 1], 1, 2, 2).unwrap(), [0, 0, 0]);
        assert_eq!(count_lift3d_card_depth_gaps(&[1, 0, 0, 1], 2, 2, 1).unwrap(), [1, 0, 0]);
        let mut cards = vec![0u8; 5 * 6];
        for (card, face) in [(0usize, 0usize), (3, 1), (4, 2), (1, 3), (0, 5)] { cards[card * 6 + face] = 1; }
        assert_eq!(count_lift3d_card_depth_gaps(&cards, 5, 3, 2).unwrap(), [4, 2, 4]);
        assert_eq!(count_lift3d_card_depth_gaps(&[], 0, 0, 2), Err(Scene3dKernelError::InvalidDimensions));
        assert_eq!(count_lift3d_card_depth_gaps(&[], 0, 65_536, 32_768), Err(Scene3dKernelError::InvalidDimensions));
        assert_eq!(count_lift3d_card_depth_gaps(&[], 0, 1, (i32::MAX as usize) + 1), Err(Scene3dKernelError::InvalidDimensions));
        assert_eq!(count_lift3d_card_depth_gaps(&[1, 0], 2, 2, 1), Err(Scene3dKernelError::BufferLengthMismatch));
    }

    #[test]
    fn normalize_positions_preserves_signed_zero_bits_across_mixed_parity_lanes() {
        let pos_first = [0.0, 1.0, -0.0, -0.0, 0.0, 0.0, 0.0, -0.0, -0.0, -0.0, 1.0, 0.0];
        let (mut out, mut bnd) = ([0.0; 12], [0.0; 6]);
        assert_eq!(normalize_lift3d_positions_f64(&pos_first, 2.0, &mut out, &mut bnd).unwrap(), 4);
        assert_eq!(out[4].to_bits(), 0.0_f64.to_bits());
        assert_eq!(out[7].to_bits(), (-0.0_f64).to_bits());
        assert_eq!(bnd[1].to_bits(), 0.0_f64.to_bits());
        assert_eq!(bnd[4].to_bits(), 2.0_f64.to_bits());

        let neg_first = [-0.0, 1.0, 0.0, 0.0, -0.0, -0.0, -0.0, 0.0, 0.0, 0.0, 1.0, -0.0];
        assert_eq!(normalize_lift3d_positions_f64(&neg_first, 2.0, &mut out, &mut bnd).unwrap(), 4);
        assert_eq!(out[4].to_bits(), 0.0_f64.to_bits());
        assert_eq!(out[7].to_bits(), 0.0_f64.to_bits());
    }

    #[test]
    fn normalize_positions_matches_js_and_rejects_invalid_without_mutation() {
        let (mut out, mut bnd) = ([-9.0; 6], [-9.0; 6]);
        assert_eq!(normalize_lift3d_positions_f64(&[10.0, 4.0, 0.0, 14.0, 8.0, 2.0], 2.0, &mut out, &mut bnd).unwrap(), 2);
        assert_eq!((out, bnd), ([-1.0, 0.0, -0.5, 1.0, 2.0, 0.5], [-1.0, 0.0, -0.5, 1.0, 2.0, 0.5]));
        let flat = [3.0, 5.0, -2.0, 7.0, 5.0 + 5e-10, 2.0];
        assert_eq!(normalize_lift3d_positions_f64(&flat, 4.0, &mut out, &mut bnd).unwrap(), 2);
        assert_eq!((out[0], out[3], bnd[4]), (-2.0, 2.0, flat[4] - flat[1]));
        let mut one = [0.0; 3];
        assert_eq!(normalize_lift3d_positions_f64(&[10.0, 4.0, 2.0], 2.0, &mut one, &mut bnd).unwrap(), 1);
        assert_eq!((one, bnd), ([0.0; 3], [0.0; 6]));

        let sentinel = [42.0; 6];
        let (mut g_out, mut g_bnd) = (sentinel, sentinel);
        for (bad, h) in [
            ([1.0, f64::NAN, 0.0, 2.0, 3.0, 0.0], 2.0), ([1.0, 0.0, f64::INFINITY, 2.0, 3.0, 0.0], 2.0),
            ([1.0, 0.0, 0.0, 2.0, 3.0, 0.0], 0.0), ([1.0, 0.0, 0.0, 2.0, 3.0, 0.0], f64::NAN),
            ([-1e308, 0.0, 0.0, 1e308, 1.0, 0.0], 100.0),
        ] {
            assert_eq!(normalize_lift3d_positions_f64(&bad, h, &mut g_out, &mut g_bnd), Err(Scene3dKernelError::InvalidParameter));
            assert_eq!((g_out, g_bnd), (sentinel, sentinel));
        }
        assert_eq!(normalize_lift3d_positions_f64(&[], 2.0, &mut [], &mut g_bnd), Err(Scene3dKernelError::InvalidDimensions));
    }
}
