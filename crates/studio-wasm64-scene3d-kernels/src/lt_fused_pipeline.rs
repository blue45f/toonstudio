//! 단일 호출 Zero-Copy 융합 정본 LT 선 반응 파이프라인 (`render_lt_fused_line_responses`).
//!
//! `studio-bg3d-lt-raster-math.ts`, `studio-bg3d-lt-line-ridge.ts`,
//! `studio-bg3d-lt-line-response.ts`, `studio-bg3d-lt-distance-style.ts`와
//! `Float32Array`(`as f32`) 저장 반올림 경계 및 `f64` 연산 순서를 100% 일치시킨다.
//! 기존 `lt_canonical_stages.rs` 함수를 직접 재사용해 코드 중복과 바이너리 팽창을 막는다.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::lt_canonical_stages::{stroke_lt_const_into, stroke_lt_variable_with_fn};
use crate::scalar_clamp_sort::{clamp_isize, copy_slice_prefix};
use crate::simd_math::hypot_f64;
use crate::{clamp01_f64, Scene3dKernelError};

pub const LT_FUSED_PARAMS_LEN: usize = 15;
pub const LT_FUSED_FLAG_MASKED: u32 = 1 << 0;
pub const LT_FUSED_FLAG_SCALE_AWARE_ACCURACY: u32 = 1 << 1;
pub const LT_FUSED_FLAG_DEPTH_ENABLED: u32 = 1 << 2;
pub const LT_FUSED_FLAG_DEPTH_OUTLINE_ONLY: u32 = 1 << 3;
pub const LT_FUSED_FLAG_HIDDEN_LINE_REMOVAL: u32 = 1 << 4;
pub const LT_FUSED_FLAG_INTERIOR_SUPPRESSION: u32 = 1 << 5;
pub const LT_FUSED_FLAG_TEXTURE_LINE_ENABLED: u32 = 1 << 6;
pub const LT_FUSED_FLAG_ORTHO_PROJECTION: u32 = 1 << 7;
pub const LT_FUSED_FLAG_HAS_DEPTH_PROJECTION: u32 = 1 << 8;
pub const LT_FUSED_FLAG_HAS_DISTANCE_WIDTH: u32 = 1 << 9;

const TAN_22_5_DEG: f64 = 0.414_213_562_373_095_03_f64;
pub(crate) const ALPHA_EDGE_FLOOR: f64 = 0.01_f64;
const NEIGHBOR_PRIORITY: [(i8, i8); 8] = [
    (-1, 0),
    (1, 0),
    (0, -1),
    (0, 1),
    (-1, -1),
    (1, -1),
    (-1, 1),
    (1, 1),
];

/// 융합 LT 선 반응 설정 (`params`: 15×f64 정본 계수, `flags`: `LT_FUSED_FLAG_*` 비트마스크).
#[derive(Debug, Clone, Copy)]
pub struct LtFusedLineConfig {
    pub full_width: usize,
    pub full_height: usize,
    pub params: [f64; LT_FUSED_PARAMS_LEN],
    pub flags: u32,
}

impl LtFusedLineConfig {
    /// FFI `params_f64` (`[f64; 15]`) 및 `flags` 비트마스크를 검증해 설정을 생성한다.
    pub fn from_ffi_params(
        full_width: usize,
        full_height: usize,
        p: &[f64],
        flags: u32,
    ) -> Result<Self, Scene3dKernelError> {
        if p.len() < LT_FUSED_PARAMS_LEN || full_width == 0 || full_height == 0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        let mut params = [0.0_f64; LT_FUSED_PARAMS_LEN];
        copy_slice_prefix(&mut params, p);
        if !params.iter().all(|v| v.is_finite()) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        if (flags & LT_FUSED_FLAG_HAS_DEPTH_PROJECTION) != 0 {
            let ortho = (flags & LT_FUSED_FLAG_ORTHO_PROJECTION) != 0;
            if params[10] < 0.0 || (!ortho && params[10] <= 0.0) || params[11] <= params[10] {
                return Err(Scene3dKernelError::InvalidParameter);
            }
        }
        if (flags & LT_FUSED_FLAG_HAS_DISTANCE_WIDTH) != 0 && params[14] <= 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        Ok(Self {
            full_width,
            full_height,
            params,
            flags,
        })
    }

    #[inline]
    pub(crate) fn has(&self, bit: u32) -> bool {
        (self.flags & bit) != 0
    }
}

#[inline(never)]
pub(crate) fn smooth_response(value: f64, threshold: f64, softness: f64) -> f64 {
    let n = clamp01_f64((value - threshold) / softness.max(0.000_001));
    n * n * (3.0 - 2.0 * n)
}

#[inline(never)]
fn hypot_div4_clamp(h: f64, v: f64) -> f64 {
    clamp01_f64(hypot_f64(h, v) / 4.0)
}

fn clamp_coord(v: isize, max_index: isize) -> usize {
    clamp_isize(v, 0, max_index) as usize
}

/// 분리 클램프 박스 블러 (`studio-bg3d-lt-raster-math.ts::boxBlur` 0-ULP 동등).
#[inline(never)]
pub fn box_blur_f32(field: &[f32], width: usize, height: usize, radius: usize) -> Vec<f32> {
    if radius < 1 || width == 0 || height == 0 {
        return field.to_vec();
    }
    let pixels = width * height;
    let mut horiz = vec![0.0_f32; pixels];
    let span_f = (radius * 2 + 1) as f64;
    let r_i = radius as isize;
    let (last_x, last_y) = ((width - 1) as isize, (height - 1) as isize);

    for y in 0..height {
        let row = y * width;
        let mut sum = 0.0_f64;
        for offset in -r_i..=r_i {
            sum += f64::from(field[row + clamp_coord(offset, last_x)]);
        }
        for x in 0..width {
            horiz[row + x] = (sum / span_f) as f32;
            let rem = clamp_coord(x as isize - r_i, last_x);
            let add = clamp_coord(x as isize + r_i + 1, last_x);
            sum += f64::from(field[row + add]) - f64::from(field[row + rem]);
        }
    }

    // 세로 패스: 열별 f64 가산 순서 동일 + 행 순차 접근으로 L1 캐시 효율 극대화.
    let mut col_sums = vec![0.0_f64; width];
    for offset in -r_i..=r_i {
        let src_row = clamp_coord(offset, last_y) * width;
        for x in 0..width {
            col_sums[x] += f64::from(horiz[src_row + x]);
        }
    }
    let mut output = vec![0.0_f32; pixels];
    for y in 0..height {
        let out_row = y * width;
        let rem_row = clamp_coord(y as isize - r_i, last_y) * width;
        let add_row = clamp_coord(y as isize + r_i + 1, last_y) * width;
        for x in 0..width {
            output[out_row + x] = (col_sums[x] / span_f) as f32;
            col_sums[x] += f64::from(horiz[add_row + x]) - f64::from(horiz[rem_row + x]);
        }
    }
    output
}

/// 알파 가중 박스 블러 (`studio-bg3d-lt-raster-math.ts::alphaWeightedBoxBlur` 0-ULP 동등).
#[inline(never)]
pub fn alpha_weighted_box_blur_f32(
    field: &[f32],
    rgba: &[u8],
    width: usize,
    height: usize,
    radius: usize,
) -> Vec<f32> {
    if radius < 1 || width == 0 || height == 0 {
        return field.to_vec();
    }
    let span = radius * 2 + 1;
    let scale = 255.0_f64 * (span as f64);
    let (r_i, h_i) = (radius as isize, height as isize);
    let (last_x, last_y) = ((width - 1) as isize, (height - 1) as isize);

    let mut output = vec![0.0_f32; width * height];
    let mut rows = vec![0.0_f32; span * width];
    let mut weights = vec![0_u32; span * width];
    let mut sums = vec![0.0_f64; width];
    let mut totals = vec![0_u32; width];

    for y in -r_i..(h_i + r_i) {
        let row = clamp_coord(y, last_y) * width;
        let slot = (((y + r_i) as usize) % span) * width;
        let (mut sum, mut weight) = (0.0_f64, 0_i32);
        for dx in -r_i..=r_i {
            let idx = row + clamp_coord(dx, last_x);
            let alpha = rgba[idx * 4 + 3];
            sum += f64::from(field[idx]) * f64::from(alpha);
            weight += i32::from(alpha);
        }
        for x in 0..width {
            let idx = slot + x;
            let value_f32 = (sum / scale) as f32;
            sums[x] = sums[x] + f64::from(value_f32) - f64::from(rows[idx]);
            let w16 = u32::from(weight as u16);
            totals[x] = (totals[x].wrapping_add(w16).wrapping_sub(weights[idx])) & 0xffff;
            rows[idx] = value_f32;
            weights[idx] = w16;
            if y >= r_i && totals[x] > 0 {
                output[((y - r_i) as usize) * width + x] =
                    (sums[x] * scale / f64::from(totals[x])) as f32;
            }
            let rem_idx = row + clamp_coord(x as isize - r_i, last_x);
            let add_idx = row + clamp_coord(x as isize + r_i + 1, last_x);
            let (a, b) = (rgba[add_idx * 4 + 3], rgba[rem_idx * 4 + 3]);
            sum +=
                f64::from(field[add_idx]) * f64::from(a) - f64::from(field[rem_idx]) * f64::from(b);
            weight += i32::from(a) - i32::from(b);
        }
    }
    output
}

/// 4섹터 Sobel 기울기 비최대 억제 능선 추출 (`studio-bg3d-lt-line-ridge.ts` 동등).
#[inline(never)]
pub fn extract_lt_ridge_field(
    width: usize,
    height: usize,
    field: &[f32],
    rgba: &[u8],
    floor: f64,
    ignore_transparent_neighbors: bool,
) -> (Vec<f32>, Vec<u8>) {
    let pixels = width * height;
    let mut magnitude = vec![0.0_f32; pixels];
    let mut sector = vec![0_u8; pixels];
    let (last_x, last_y) = (width - 1, height - 1);

    for y in 0..height {
        let (r0, r1, r2) = (
            y.saturating_sub(1) * width,
            y * width,
            (y + 1).min(last_y) * width,
        );
        for x in 0..width {
            let idx = r1 + x;
            if rgba[idx * 4 + 3] == 0 {
                continue;
            }
            let (xm, xp) = (x.saturating_sub(1), (x + 1).min(last_x));
            let at = |i: usize| {
                if ignore_transparent_neighbors && rgba[i * 4 + 3] == 0 {
                    f64::from(field[idx])
                } else {
                    f64::from(field[i])
                }
            };
            let (tl, t, tr) = (at(r0 + xm), at(r0 + x), at(r0 + xp));
            let (l, r) = (at(r1 + xm), at(r1 + xp));
            let (bl, b, br) = (at(r2 + xm), at(r2 + x), at(r2 + xp));
            let horiz = -tl + tr - 2.0 * l + 2.0 * r - bl + br;
            let vert = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
            if horiz == 0.0 && vert == 0.0 {
                continue;
            }
            magnitude[idx] = hypot_div4_clamp(horiz, vert) as f32;
            let (ax, ay) = (horiz.abs(), vert.abs());
            sector[idx] = if ay <= ax * TAN_22_5_DEG {
                0
            } else if ax <= ay * TAN_22_5_DEG {
                1
            } else if horiz * vert > 0.0 {
                2
            } else {
                3
            };
        }
    }

    let mut ridge = vec![0_u8; pixels];
    for y in 0..height {
        let (r0, r1, r2) = (
            y.saturating_sub(1) * width,
            y * width,
            (y + 1).min(last_y) * width,
        );
        for x in 0..width {
            let idx = r1 + x;
            let val = magnitude[idx];
            if f64::from(val) <= floor {
                continue;
            }
            let (xm, xp) = (x.saturating_sub(1), (x + 1).min(last_x));
            let (prev, next) = match sector[idx] {
                0 => (magnitude[r1 + xm], magnitude[r1 + xp]),
                1 => (magnitude[r0 + x], magnitude[r2 + x]),
                2 => (magnitude[r0 + xm], magnitude[r2 + xp]),
                _ => (magnitude[r2 + xm], magnitude[r0 + xp]),
            };
            if val >= prev && val > next {
                ridge[idx] = 1;
            }
        }
    }
    (magnitude, ridge)
}

/// 가려진 선 제거: 먼 면(차폐 측) 능선을 8이웃 중 가장 가까운 픽셀로 이동한다.
#[inline(never)]
pub fn relocate_lt_occluded_ridges(
    width: usize,
    height: usize,
    magnitude: &mut [f32],
    ridge: &mut [u8],
    depth: &[f32],
    occluded: &[u8],
    visibility_by_byte: &[f32; 256],
) {
    let pixels = width * height;
    let (wi, hi) = (width as isize, height as isize);
    let mut moved: Option<Vec<f32>> = None;

    for y in 0..height {
        let (row, yi) = (y * width, y as isize);
        for x in 0..width {
            let idx = row + x;
            let hidden = occluded[idx];
            if hidden == 0 || ridge[idx] == 0 {
                continue;
            }
            let visibility = f64::from(visibility_by_byte[usize::from(hidden)]);
            if visibility >= 1.0 {
                continue;
            }
            let xi = x as isize;
            let (mut nearest, mut nearest_depth) = (None, depth[idx]);
            for (dx, dy) in NEIGHBOR_PRIORITY {
                let (nx, ny) = (xi + isize::from(dx), yi + isize::from(dy));
                if nx < 0 || nx >= wi || ny < 0 || ny >= hi {
                    continue;
                }
                let n_idx = (ny as usize) * width + (nx as usize);
                if depth[n_idx] < nearest_depth {
                    nearest_depth = depth[n_idx];
                    nearest = Some(n_idx);
                }
            }
            let Some(n_idx) = nearest else {
                continue;
            };
            let moved_buf = moved.get_or_insert_with(|| vec![0.0_f32; pixels]);
            let share = f64::from(magnitude[idx]) * (1.0 - visibility);
            if share > f64::from(moved_buf[n_idx]) {
                moved_buf[n_idx] = share as f32;
            }
            magnitude[idx] = (f64::from(magnitude[idx]) * visibility) as f32;
            if magnitude[idx] == 0.0 {
                ridge[idx] = 0;
            }
        }
    }

    if let Some(moved_buf) = moved {
        for idx in 0..pixels {
            let share = moved_buf[idx];
            if share == 0.0 {
                continue;
            }
            magnitude[idx] = if ridge[idx] != 0 {
                magnitude[idx].max(share)
            } else {
                share
            };
            ridge[idx] = 1;
        }
    }
}

pub(crate) fn alpha_gradient(
    rgba: &[u8],
    r0: usize,
    r1: usize,
    r2: usize,
    x: usize,
    xm: usize,
    xp: usize,
) -> f64 {
    let a = |i: usize| i32::from(rgba[i * 4 + 3]);
    let (tl, t, tr) = (a(r0 + xm), a(r0 + x), a(r0 + xp));
    let (l, r) = (a(r1 + xm), a(r1 + xp));
    let (bl, b, br) = (a(r2 + xm), a(r2 + x), a(r2 + xp));
    let h = -tl + tr - 2 * l + 2 * r - bl + br;
    let v = -tl - 2 * t - tr + bl + 2 * b + br;
    if h == 0 && v == 0 {
        0.0
    } else {
        hypot_div4_clamp(f64::from(h) / 255.0, f64::from(v) / 255.0)
    }
}

#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub(crate) fn stroke_uniform_or_scaled(
    source: &[u8],
    width: usize,
    height: usize,
    pixels_width: f64,
    width_scale: f64,
    diagonal_midpoints: bool,
    clear_output: bool,
    out: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width_scale == 1.0 {
        stroke_lt_const_into(
            source,
            width,
            height,
            pixels_width,
            diagonal_midpoints,
            clear_output,
            out,
        )
    } else {
        let scaled = pixels_width * width_scale;
        stroke_lt_variable_with_fn(
            source,
            width,
            height,
            diagonal_midpoints,
            clear_output,
            out,
            &|_| scaled,
        )
    }
}

#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub(crate) fn stroke_lt_outline_variable(
    source: &[u8],
    width: usize,
    height: usize,
    outline_widths: Option<&[f32]>,
    depth: Option<&[f32]>,
    cfg: &LtFusedLineConfig,
    width_scale: f64,
    exterior_boost: bool,
    out: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    let p = &cfg.params;
    let has_dist_cfg = cfg.has(LT_FUSED_FLAG_HAS_DISTANCE_WIDTH);
    let has_proj = cfg.has(LT_FUSED_FLAG_HAS_DEPTH_PROJECTION);
    let is_ortho = cfg.has(LT_FUSED_FLAG_ORTHO_PROJECTION);
    stroke_lt_variable_with_fn(source, width, height, true, false, out, &|idx| {
        let w = if let Some(widths) = outline_widths {
            f64::from(widths[idx])
        } else if has_dist_cfg {
            let meters = match (depth, has_proj) {
                (Some(d), true) if is_ortho => p[10] + f64::from(d[idx]) * (p[11] - p[10]),
                (Some(d), true) => p[10] * p[11] / (p[11] - f64::from(d[idx]) * (p[11] - p[10])),
                _ => 0.0,
            };
            width_scale * (p[12] + (p[13] - p[12]) * clamp01_f64(meters / p[14]))
        } else {
            width_scale * p[0]
        };
        if exterior_boost {
            w.max(2.0 * w - 1.0)
        } else {
            w
        }
    })
}

pub use crate::lt_fused_render::render_lt_fused_line_responses;

#[cfg(test)]
#[path = "lt_fused_pipeline_tests.rs"]
mod tests;
