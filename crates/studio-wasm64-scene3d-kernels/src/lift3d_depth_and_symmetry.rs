//! Studio Lift 3D 깊이장(2패스 3/4 챔퍼 거리·명암 부조·4종 프로파일·마스크 평활화) 및
//! 좌우대칭 축 탐색·대칭 높이 혼합 순수 안전 `#![no_std]+alloc` 커널 (`#![forbid(unsafe_code)]`).

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{
    f64x2, f64x2_abs, f64x2_extract_lane, f64x2_lt, f64x2_mul, f64x2_pmax, f64x2_pmin, f64x2_splat,
    f64x2_sub, i32x4, i32x4_abs, i32x4_all_true, i32x4_bitmask, i32x4_extract_lane, i32x4_ge,
    i32x4_gt, i32x4_ne, i32x4_splat, i32x4_sub, u8x16, u8x16_bitmask, u8x16_eq, u8x16_splat,
    v128_and,
};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{
    f64x2, f64x2_abs, f64x2_extract_lane, f64x2_lt, f64x2_mul, f64x2_pmax, f64x2_pmin, f64x2_splat,
    f64x2_sub, i32x4, i32x4_abs, i32x4_all_true, i32x4_bitmask, i32x4_extract_lane, i32x4_ge,
    i32x4_gt, i32x4_ne, i32x4_splat, i32x4_sub, u8x16, u8x16_bitmask, u8x16_eq, u8x16_splat,
    v128_and,
};

use crate::scalar_clamp_sort::clamp_f64;
use crate::{clamp01_f64, pow_unit_f64, sqrt_f64, Scene3dKernelError};

const CHAMFER_ORTHO: i32 = 3;
const CHAMFER_DIAG: i32 = 4;
const SLAB_BEVEL: f64 = 0.18;
pub(crate) const AXIS_STEP: f64 = 0.5;
pub(crate) const AXIS_SPAN_RATIO: f64 = 0.15;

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
pub(crate) fn validate_dims(width: usize, height: usize) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)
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
    for i in 0..size {
        if cells[i] == 1 {
            dist[i] = far;
        }
    }
    // Pass 1: 좌상단 → 우하단
    for d in &mut dist[..width] {
        if *d != 0 {
            *d = (*d).min(CHAMFER_ORTHO);
        }
    }
    for y in 1..height {
        let (prev, cur) = ((y - 1) * width, y * width);
        if dist[cur] != 0 {
            dist[cur] = dist[cur].min(CHAMFER_ORTHO);
        }
        for x in 1..width.saturating_sub(1) {
            let idx = cur + x;
            let best = dist[idx];
            if best == 0 {
                continue;
            }
            let p = prev + x;
            dist[idx] = best
                .min(dist[p - 1] + CHAMFER_DIAG)
                .min(dist[p] + CHAMFER_ORTHO)
                .min(dist[p + 1] + CHAMFER_DIAG)
                .min(dist[idx - 1] + CHAMFER_ORTHO);
        }
        if width > 1 {
            let (idx, p) = (cur + width - 1, prev + width - 1);
            if dist[idx] != 0 {
                dist[idx] = dist[idx]
                    .min(dist[p - 1] + CHAMFER_DIAG)
                    .min(dist[p] + CHAMFER_ORTHO)
                    .min(CHAMFER_DIAG)
                    .min(dist[idx - 1] + CHAMFER_ORTHO);
            }
        }
    }
    // Pass 2: 우하단 → 좌상단 + 최대 거리 수집
    let mut max_d = 0i32;
    let last_row = (height - 1) * width;
    for d in dist[last_row..last_row + width].iter_mut().rev() {
        if *d != 0 {
            *d = (*d).min(CHAMFER_ORTHO);
            max_d = max_d.max(*d);
        }
    }
    for y in (0..height.saturating_sub(1)).rev() {
        let (next, cur) = ((y + 1) * width, y * width);
        let right = cur + width - 1;
        if dist[right] != 0 {
            dist[right] = dist[right].min(CHAMFER_ORTHO);
            max_d = max_d.max(dist[right]);
        }
        for x in (1..width.saturating_sub(1)).rev() {
            let idx = cur + x;
            let best = dist[idx];
            if best == 0 {
                continue;
            }
            let n = next + x;
            let v = best
                .min(dist[n + 1] + CHAMFER_DIAG)
                .min(dist[n] + CHAMFER_ORTHO)
                .min(dist[n - 1] + CHAMFER_DIAG)
                .min(dist[idx + 1] + CHAMFER_ORTHO);
            dist[idx] = v;
            max_d = max_d.max(v);
        }
        if width > 1 && dist[cur] != 0 {
            let v = dist[cur]
                .min(dist[next + 1] + CHAMFER_DIAG)
                .min(dist[next] + CHAMFER_ORTHO)
                .min(CHAMFER_DIAG)
                .min(dist[cur + 1] + CHAMFER_ORTHO);
            dist[cur] = v;
            max_d = max_d.max(v);
        }
    }
    Ok((dist, max_d))
}

#[inline]
fn smooth_cell_checked(
    cur: &[f64],
    nxt: &mut [f64],
    cells: &[u8],
    w: usize,
    h: usize,
    x: usize,
    y: usize,
) {
    let idx = y * w + x;
    if cells[idx] == 0 {
        return;
    }
    let (mut sum, mut cnt) = (0.0, 0u32);
    if x > 0 && cells[idx - 1] == 1 {
        sum += cur[idx - 1];
        cnt += 1;
    }
    if x + 1 < w && cells[idx + 1] == 1 {
        sum += cur[idx + 1];
        cnt += 1;
    }
    if y > 0 && cells[idx - w] == 1 {
        sum += cur[idx - w];
        cnt += 1;
    }
    if y + 1 < h && cells[idx + w] == 1 {
        sum += cur[idx + w];
        cnt += 1;
    }
    if cnt > 0 {
        nxt[idx] = (cur[idx] + sum / f64::from(cnt)) / 2.0;
    }
}

/// 마스크 내부 4-이웃 라플라시안 평활화(`0..=24` 패스, 좌→우→상→하 가산 순서 0-ULP 일치).
fn smooth_heights_in_place(
    heights: &mut [f64],
    cells: &[u8],
    w: usize,
    h: usize,
    iterations: u32,
    pin_rim: bool,
) {
    let passes = iterations.min(LIFT3D_MAX_SMOOTHING);
    if passes == 0 || heights.is_empty() {
        return;
    }
    let mut scratch = heights.to_vec();
    for pass in 0..passes {
        let (cur, nxt): (&[f64], &mut [f64]) = if (pass & 1) == 0 {
            (&*heights, &mut scratch)
        } else {
            (&scratch, &mut *heights)
        };
        if !pin_rim {
            for x in 0..w {
                smooth_cell_checked(cur, nxt, cells, w, h, x, 0);
            }
            if h > 1 {
                for x in 0..w {
                    smooth_cell_checked(cur, nxt, cells, w, h, x, h - 1);
                }
            }
        }
        for y in 1..h.saturating_sub(1) {
            if !pin_rim {
                smooth_cell_checked(cur, nxt, cells, w, h, 0, y);
                if w > 1 {
                    smooth_cell_checked(cur, nxt, cells, w, h, w - 1, y);
                }
            }
            let (row, prev_row, next_row) = (y * w, (y - 1) * w, (y + 1) * w);
            for x in 1..w.saturating_sub(1) {
                let idx = row + x;
                if cells[idx] == 0 {
                    continue;
                }
                let all4 = cells[idx - 1] == 1
                    && cells[idx + 1] == 1
                    && cells[prev_row + x] == 1
                    && cells[next_row + x] == 1;
                if all4 {
                    let sum =
                        ((cur[idx - 1] + cur[idx + 1]) + cur[prev_row + x]) + cur[next_row + x];
                    nxt[idx] = (cur[idx] + sum / 4.0) / 2.0;
                } else if !pin_rim {
                    smooth_cell_checked(cur, nxt, cells, w, h, x, y);
                }
            }
        }
    }
    if (passes & 1) == 1 {
        crate::scalar_clamp_sort::copy_slice_prefix(heights, &scratch);
    }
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
        if lum.len() != size {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        if !cfg.relief_gamma.is_finite() {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        let gamma = clamp_f64(cfg.relief_gamma, 0.2, 4.0);
        let taper = clamp01_f64(cfg.edge_taper);
        let (mut min_l, mut max_l) = (f64::INFINITY, f64::NEG_INFINITY);
        for i in 0..size {
            if cells[i] == 0 {
                continue;
            }
            let v = lum[i];
            if v < min_l {
                min_l = v;
            }
            if v > max_l {
                max_l = v;
            }
        }
        let flat = !min_l.is_finite() || !max_l.is_finite() || (max_l - min_l) < 1e-6;
        let inv_range = if flat { 0.0 } else { 1.0 / (max_l - min_l) };
        for i in 0..size {
            let c = cells[i];
            if c == 0 {
                out_heights[i] = 0.0;
                continue;
            }
            let sh = if c != 1 {
                0.0
            } else if flat {
                0.5
            } else {
                clamp01_f64((lum[i] - min_l) * inv_range)
            };
            let u = clamp01_f64(if cfg.invert_relief { 1.0 - sh } else { sh });
            let base = if gamma == 1.0 {
                u
            } else if gamma == 2.0 {
                u * u
            } else if gamma == 0.5 {
                sqrt_f64(u)
            } else {
                pow_unit_f64(u, gamma)
            };
            let edge = clamp01_f64((f64::from(dist[i]) / f64::from(CHAMFER_ORTHO) - 1.0) / span);
            out_heights[i] = base * (1.0 - taper) + base * taper * edge;
        }
    } else {
        for i in 0..size {
            if cells[i] == 0 {
                out_heights[i] = 0.0;
                continue;
            }
            let t = clamp01_f64((f64::from(dist[i]) / f64::from(CHAMFER_ORTHO) - 1.0) / span);
            out_heights[i] = match cfg.profile {
                Lift3dDepthProfile::Round => {
                    let arg = 2.0 * t - t * t;
                    if arg <= 0.0 {
                        0.0
                    } else {
                        sqrt_f64(arg)
                    }
                }
                Lift3dDepthProfile::Soft => (t * t) * (3.0 - 2.0 * t),
                Lift3dDepthProfile::Slab => (t / SLAB_BEVEL).min(1.0),
                Lift3dDepthProfile::Relief => t,
            };
        }
    }
    smooth_heights_in_place(
        out_heights,
        cells,
        width,
        height,
        cfg.smoothing,
        cfg.pin_rim,
    );
    Ok(max_distance)
}

pub use crate::lift3d_symmetry_and_normalize::{
    apply_lift3d_symmetry_heights_f64, count_lift3d_card_depth_gaps,
    find_lift3d_symmetry_axis_and_apply_f64, find_lift3d_symmetry_axis_f64,
    normalize_lift3d_positions_f64,
};

#[cfg(test)]
#[path = "lift3d_depth_and_symmetry_tests.rs"]
mod tests;
