//! 단일 호출 Zero-Copy 융합 정본 LT 선 반응 파이프라인 (`render_lt_fused_line_responses`).
//!
//! `studio-bg3d-lt-raster-math.ts`, `studio-bg3d-lt-line-ridge.ts`,
//! `studio-bg3d-lt-line-response.ts`, `studio-bg3d-lt-distance-style.ts`와
//! `Float32Array`(`as f32`) 저장 반올림 경계 및 `f64` 연산 순서를 100% 일치시킨다.
//! 기존 `lt_canonical_stages.rs` 함수를 직접 재사용해 코드 중복과 바이너리 팽창을 막는다.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::lt_canonical_stages::{
    build_lt_outline_proximity, extract_lt_depth_edge_channels, extract_lt_normal_edges,
    round_unit_u8, stroke_lt_const_into, stroke_lt_variable_with_fn, LT_DEPTH_EDGE_MAX_PIXELS,
};
use crate::scalar_clamp_sort::{clamp_f64, clamp_isize};
use crate::simd_math::{hypot_f64, sqrt_f64};
use crate::{clamp01_f64, round_js_f64, Scene3dKernelError};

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
const ALPHA_EDGE_FLOOR: f64 = 0.01_f64;
const NEIGHBOR_PRIORITY: [(isize, isize); 8] = [
    (-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, -1), (-1, 1), (1, 1),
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
        params.copy_from_slice(&p[..LT_FUSED_PARAMS_LEN]);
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
        Ok(Self { full_width, full_height, params, flags })
    }

    #[inline]
    fn has(&self, bit: u32) -> bool { (self.flags & bit) != 0 }
}

fn smooth_response(value: f64, threshold: f64, softness: f64) -> f64 {
    let n = clamp01_f64((value - threshold) / softness.max(0.000_001));
    n * n * (3.0 - 2.0 * n)
}

fn hypot_div4_clamp(h: f64, v: f64) -> f64 {
    clamp01_f64(hypot_f64(h, v) / 4.0)
}

fn round_clamped_u8(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 { 0 }
    else if v >= 255.0 { 255 }
    else if v < 0.5 { 0 }
    else { (v + 0.5) as u8 }
}

fn clamp_coord(v: isize, max_index: isize) -> usize {
    clamp_isize(v, 0, max_index) as usize
}

/// 분리 클램프 박스 블러 (`studio-bg3d-lt-raster-math.ts::boxBlur` 0-ULP 동등).
#[inline(never)]
pub fn box_blur_f32(field: &[f32], width: usize, height: usize, radius: usize) -> Vec<f32> {
    if radius < 1 || width == 0 || height == 0 { return field.to_vec(); }
    let pixels = width * height;
    let mut horiz = vec![0.0_f32; pixels];
    let span_f = (radius * 2 + 1) as f64;
    let r_i = radius as isize;
    let (last_x, last_y) = ((width - 1) as isize, (height - 1) as isize);

    for y in 0..height {
        let row = y * width;
        let mut sum = 0.0_f64;
        for offset in -r_i..=r_i { sum += f64::from(field[row + clamp_coord(offset, last_x)]); }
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
        for x in 0..width { col_sums[x] += f64::from(horiz[src_row + x]); }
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
    if radius < 1 || width == 0 || height == 0 { return field.to_vec(); }
    let span = radius * 2 + 1;
    let scale = 255.0_f64 * (span as f64);
    let (r_i, h_i) = (radius as isize, height as isize);
    let (last_x, last_y) = ((width - 1) as isize, (height - 1) as isize);

    let mut output = vec![0.0_f32; width * height];
    let mut rows = vec![0.0_f32; span * width];
    let mut weights = vec![0_u16; span * width];
    let mut sums = vec![0.0_f64; width];
    let mut totals = vec![0_u16; width];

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
            totals[x] = totals[x].wrapping_add(weight as u16).wrapping_sub(weights[idx]);
            rows[idx] = value_f32;
            weights[idx] = weight as u16;
            if y >= r_i && totals[x] > 0 {
                output[((y - r_i) as usize) * width + x] =
                    (sums[x] * scale / f64::from(totals[x])) as f32;
            }
            let rem_idx = row + clamp_coord(x as isize - r_i, last_x);
            let add_idx = row + clamp_coord(x as isize + r_i + 1, last_x);
            let (a, b) = (rgba[add_idx * 4 + 3], rgba[rem_idx * 4 + 3]);
            sum += f64::from(field[add_idx]) * f64::from(a) - f64::from(field[rem_idx]) * f64::from(b);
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
        let (r0, r1, r2) = (y.saturating_sub(1) * width, y * width, (y + 1).min(last_y) * width);
        for x in 0..width {
            let idx = r1 + x;
            if rgba[idx * 4 + 3] == 0 { continue; }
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
            if horiz == 0.0 && vert == 0.0 { continue; }
            magnitude[idx] = hypot_div4_clamp(horiz, vert) as f32;
            let (ax, ay) = (horiz.abs(), vert.abs());
            sector[idx] = if ay <= ax * TAN_22_5_DEG { 0 }
                else if ax <= ay * TAN_22_5_DEG { 1 }
                else if horiz * vert > 0.0 { 2 }
                else { 3 };
        }
    }

    let mut ridge = vec![0_u8; pixels];
    for y in 0..height {
        let (r0, r1, r2) = (y.saturating_sub(1) * width, y * width, (y + 1).min(last_y) * width);
        for x in 0..width {
            let idx = r1 + x;
            let val = magnitude[idx];
            if f64::from(val) <= floor { continue; }
            let (xm, xp) = (x.saturating_sub(1), (x + 1).min(last_x));
            let (prev, next) = match sector[idx] {
                0 => (magnitude[r1 + xm], magnitude[r1 + xp]),
                1 => (magnitude[r0 + x], magnitude[r2 + x]),
                2 => (magnitude[r0 + xm], magnitude[r2 + xp]),
                _ => (magnitude[r2 + xm], magnitude[r0 + xp]),
            };
            if val >= prev && val > next { ridge[idx] = 1; }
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
            if hidden == 0 || ridge[idx] == 0 { continue; }
            let visibility = f64::from(visibility_by_byte[usize::from(hidden)]);
            if visibility >= 1.0 { continue; }
            let xi = x as isize;
            let (mut nearest, mut nearest_depth) = (None, depth[idx]);
            for (dx, dy) in NEIGHBOR_PRIORITY {
                let (nx, ny) = (xi + dx, yi + dy);
                if nx < 0 || nx >= wi || ny < 0 || ny >= hi { continue; }
                let n_idx = (ny as usize) * width + (nx as usize);
                if depth[n_idx] < nearest_depth { nearest_depth = depth[n_idx]; nearest = Some(n_idx); }
            }
            let Some(n_idx) = nearest else { continue; };
            let moved_buf = moved.get_or_insert_with(|| vec![0.0_f32; pixels]);
            let share = f64::from(magnitude[idx]) * (1.0 - visibility);
            if share > f64::from(moved_buf[n_idx]) { moved_buf[n_idx] = share as f32; }
            magnitude[idx] = (f64::from(magnitude[idx]) * visibility) as f32;
            if magnitude[idx] == 0.0 { ridge[idx] = 0; }
        }
    }

    if let Some(moved_buf) = moved {
        for idx in 0..pixels {
            let share = moved_buf[idx];
            if share == 0.0 { continue; }
            magnitude[idx] = if ridge[idx] != 0 { magnitude[idx].max(share) } else { share };
            ridge[idx] = 1;
        }
    }
}

fn alpha_gradient(rgba: &[u8], r0: usize, r1: usize, r2: usize, x: usize, xm: usize, xp: usize) -> f64 {
    let a = |i: usize| i32::from(rgba[i * 4 + 3]);
    let (tl, t, tr) = (a(r0 + xm), a(r0 + x), a(r0 + xp));
    let (l, r) = (a(r1 + xm), a(r1 + xp));
    let (bl, b, br) = (a(r2 + xm), a(r2 + x), a(r2 + xp));
    let h = -tl + tr - 2 * l + 2 * r - bl + br;
    let v = -tl - 2 * t - tr + bl + 2 * b + br;
    if h == 0 && v == 0 { 0.0 } else { hypot_div4_clamp(f64::from(h) / 255.0, f64::from(v) / 255.0) }
}

#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn stroke_uniform_or_scaled(
    source: &[u8], width: usize, height: usize, pixels_width: f64, width_scale: f64,
    diagonal_midpoints: bool, clear_output: bool, out: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width_scale == 1.0 {
        stroke_lt_const_into(source, width, height, pixels_width, diagonal_midpoints, clear_output, out)
    } else {
        let scaled = pixels_width * width_scale;
        stroke_lt_variable_with_fn(source, width, height, diagonal_midpoints, clear_output, out, &|_| scaled)
    }
}

#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn render_texture_line_stage(
    width: usize, height: usize, rgba: &[u8], luminance: &[f32], main_thin: &[u8],
    blurred_edge_field: Option<&[f32]>, smoothing_radius: usize, width_scale: f64,
    all_opaque: bool, suppression_active: bool, occ_slice: Option<&[u8]>,
    visibility_by_byte: &[f32; 256], cfg: &LtFusedLineConfig, tex_out: &mut [u8],
) -> Result<(), Scene3dKernelError> {
    let (p, pixels, masked) = (&cfg.params, width * height, cfg.has(LT_FUSED_FLAG_MASKED));
    let tex_radius = if p[5] > 0.66 { 2 } else { 1 };
    let owned_avg = if tex_radius == smoothing_radius && blurred_edge_field.is_some() { None }
        else if masked { Some(alpha_weighted_box_blur_f32(luminance, rgba, width, height, tex_radius)) }
        else { Some(box_blur_f32(luminance, width, height, tex_radius)) };
    let local_avg = owned_avg.as_deref().or(blurred_edge_field).unwrap_or(luminance);
    let interior_factor = if suppression_active { 1.0 - p[8] } else { 1.0 };

    let mut separation = vec![0_u8; pixels];
    stroke_uniform_or_scaled(
        main_thin, width, height, clamp_f64(p[0] + 2.0, 3.0, 8.0), width_scale, true, true, &mut separation,
    )?;

    let tex_threshold = 0.012 + (p[7] / 180.0) * 0.2 + p[5] * 0.025 + (1.0 - p[2]) * 0.035;
    let tex_softness = 0.08 + p[5] * 0.08;
    let width2 = (p[0] - 2.0).max(1.0);
    let mut tex_thin_owned = (width_scale != 1.0 || width2 > 1.0).then(|| vec![0_u8; pixels]);
    let tex_dst: &mut [u8] = match tex_thin_owned.as_deref_mut() {
        Some(buf) => buf,
        None => { tex_out.fill(0); tex_out }
    };
    let (last_x, last_y) = (width - 1, height - 1);

    for y in 0..height {
        let (r0, r1, r2) = (y.saturating_sub(1) * width, y * width, (y + 1).min(last_y) * width);
        for x in 0..width {
            let idx = r1 + x;
            if !all_opaque && rgba[idx * 4 + 3] == 0 { continue; }
            let center = f64::from(luminance[idx]);
            let residual = (center - f64::from(local_avg[idx])).abs() * 3.0;
            let (xm, xp) = (x.saturating_sub(1), (x + 1).min(last_x));
            let nb = |ni: usize| if masked && rgba[ni * 4 + 3] == 0 { center } else { f64::from(luminance[ni]) };
            let laplacian = (center * 4.0 - nb(r1 + xm) - nb(r1 + xp) - nb(r0 + x) - nb(r2 + x)).abs();
            let hf = clamp01_f64(residual.max(laplacian * 0.5));
            if hf <= tex_threshold { continue; }
            let mut intensity = smooth_response(hf, tex_threshold, tex_softness)
                * (1.0 - (f64::from(separation[idx]) / 255.0) * 0.85)
                * p[6] * p[1] * interior_factor;
            if let Some(occ) = occ_slice { intensity *= f64::from(visibility_by_byte[usize::from(occ[idx])]); }
            tex_dst[idx] = round_unit_u8(intensity);
        }
    }
    if let Some(tex_thin) = tex_thin_owned.as_deref() {
        stroke_uniform_or_scaled(tex_thin, width, height, width2, width_scale, false, true, tex_out)?;
    }
    Ok(())
}

/// 단일 호출 융합 정본 LT 선 반응(주선 + 선택적 재질선) 렌더링.
#[allow(clippy::too_many_arguments)]
pub fn render_lt_fused_line_responses(
    width: usize, height: usize, rgba: &[u8], luminance: &[f32],
    depth: Option<&[f32]>, normal_rgba: Option<&[u8]>, outline_widths: Option<&[f32]>,
    cfg: &LtFusedLineConfig, out_main: &mut [u8], out_texture: Option<&mut [u8]>,
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 || cfg.full_width == 0 || cfg.full_height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if pixels > LT_DEPTH_EDGE_MAX_PIXELS { return Err(Scene3dKernelError::BudgetExceeded); }
    let rgba_bytes = pixels.checked_mul(4).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if rgba.len() != rgba_bytes || luminance.len() != pixels || out_main.len() != pixels
        || depth.is_some_and(|d| d.len() != pixels)
        || normal_rgba.is_some_and(|n| n.len() != rgba_bytes)
        || outline_widths.is_some_and(|w| w.len() != pixels)
        || out_texture.as_deref().is_some_and(|t| t.len() != pixels)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let p = &cfg.params;
    let (masked, depth_en) = (cfg.has(LT_FUSED_FLAG_MASKED), cfg.has(LT_FUSED_FLAG_DEPTH_ENABLED));
    let (outline_only, hidden_rem) = (cfg.has(LT_FUSED_FLAG_DEPTH_OUTLINE_ONLY), cfg.has(LT_FUSED_FLAG_HIDDEN_LINE_REMOVAL));
    let has_dist_cfg = cfg.has(LT_FUSED_FLAG_HAS_DISTANCE_WIDTH);
    let has_distance_width = has_dist_cfg || outline_widths.is_some();
    let suppression_active = cfg.has(LT_FUSED_FLAG_INTERIOR_SUPPRESSION) && p[8] > 0.0;
    let render_texture = cfg.has(LT_FUSED_FLAG_TEXTURE_LINE_ENABLED) && p[6] > 0.0 && out_texture.is_some();
    let width_scale = if p[9] > 0.0 { cfg.full_height as f64 / p[9] } else { 1.0 };
    let active_depth = if depth_en || has_distance_width || suppression_active { depth } else { None };
    let ortho_offset = (cfg.has(LT_FUSED_FLAG_HAS_DEPTH_PROJECTION) && cfg.has(LT_FUSED_FLAG_ORTHO_PROJECTION))
        .then(|| p[10] / (p[11] - p[10]));
    // 스크래치 Vec 할당 전에 깊이/오르토/크리즈/선폭 입력을 선검증해 drop-glue 분기를 줄인다.
    if let Some(off) = ortho_offset {
        if !off.is_finite() || off < 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    if let Some(d) = active_depth {
        if !d.iter().all(|&s| s.is_finite() && (0.0..=1.0).contains(&s)) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    if depth_en && !outline_only && normal_rgba.is_some() && depth.is_some()
        && (!p[7].is_finite() || !(0.0..=180.0).contains(&p[7]))
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if width_scale == 1.0 && (!p[0].is_finite() || !(0.25..=16.0).contains(&p[0])) {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let all_opaque = !masked && (3..rgba_bytes).step_by(4).all(|i| rgba[i] == 255);

    let smoothing_radius = round_js_f64(p[5] * 2.0).max(0.0) as usize;
    let blurred_edge_field = (smoothing_radius >= 1).then(|| {
        if masked { alpha_weighted_box_blur_f32(luminance, rgba, width, height, smoothing_radius) }
        else { box_blur_f32(luminance, width, height, smoothing_radius) }
    });
    let edge_field = blurred_edge_field.as_deref().unwrap_or(luminance);

    let scale_factor = if cfg.has(LT_FUSED_FLAG_SCALE_AWARE_ACCURACY) {
        clamp_f64(sqrt_f64(640.0 / (cfg.full_width.max(cfg.full_height) as f64)), 0.65, 1.35)
    } else { 1.0 };
    let (threshold, softness) = ((0.16 - p[2] * 0.12) * scale_factor, 0.22 - p[2] * 0.1);
    let depth_threshold = threshold * 0.5;

    let include_creases = depth_en && !outline_only && normal_rgba.is_none();

    let (mut depth_contour, mut depth_crease, mut depth_occluded) = (None, None, None);
    if let Some(d) = active_depth {
        let (mut c, mut cr, mut occ) = (
            vec![0_u8; pixels], include_creases.then(|| vec![0_u8; pixels]), hidden_rem.then(|| vec![0_u8; pixels]),
        );
        extract_lt_depth_edge_channels(
            width, height, d, ortho_offset, include_creases, &mut c, cr.as_deref_mut(), occ.as_deref_mut(),
        )?;
        (depth_contour, depth_crease, depth_occluded) = (Some(c), cr, occ);
    }

    let (mut ridge_mag, mut ridge_mask) = extract_lt_ridge_field(
        width, height, edge_field, rgba, threshold, masked && smoothing_radius == 0,
    );

    let mut depth_smooth_lut = [0.0_f64; 256];
    if depth_contour.is_some() {
        for (b, slot) in depth_smooth_lut.iter_mut().enumerate() {
            *slot = smooth_response(f64::from(b as u32) / 255.0, depth_threshold, softness);
        }
    }
    let mut visibility_by_byte = [0.0_f32; 256];
    let has_occlusion = hidden_rem && active_depth.is_some() && depth_occluded.is_some();
    if has_occlusion {
        for (b, slot) in visibility_by_byte.iter_mut().enumerate() { *slot = (1.0 - depth_smooth_lut[b]) as f32; }
        relocate_lt_occluded_ridges(
            width, height, &mut ridge_mag, &mut ridge_mask,
            active_depth.unwrap_or(&[]), depth_occluded.as_deref().unwrap_or(&[]), &visibility_by_byte,
        );
    }

    let normal_response = if depth_en && !outline_only {
        if let (Some(n_rgba), Some(d)) = (normal_rgba, depth) {
            let mut n_out = vec![0_u8; pixels];
            extract_lt_normal_edges(width, height, n_rgba, d, ortho_offset, p[7], &mut n_out)?;
            Some(n_out)
        } else { None }
    } else { None };

    let max_dist_px = if has_dist_cfg { p[12].max(p[13]) } else { 0.0 };
    let want_ext = !all_opaque && p[0].max(max_dist_px) * width_scale > 1.0 && p[3] > 0.0;
    let mut response = vec![0_u8; pixels];
    let mut exterior_thin = want_ext.then(|| vec![0_u8; pixels]);
    let mut has_exterior_thin = false;
    let mut interior = (suppression_active || has_distance_width).then(|| vec![0_u8; pixels]);
    let mut evidence = suppression_active.then(|| vec![0_u8; pixels]);
    let draw_depth = (depth_en || has_distance_width) && depth_contour.is_some();
    let dc_weight = if depth_en { p[4] } else { p[3] };
    let (last_x, last_y) = (width - 1, height - 1);

    for y in 0..height {
        let (r0, r1, r2) = (y.saturating_sub(1) * width, y * width, (y + 1).min(last_y) * width);
        for x in 0..width {
            let idx = r1 + x;
            if !all_opaque && rgba[idx * 4 + 3] == 0 { continue; }
            let lum_edge = if ridge_mask[idx] != 0 {
                smooth_response(f64::from(ridge_mag[idx]), threshold, softness)
            } else { 0.0 };
            let ext_ev = if all_opaque { 0.0 } else {
                let a = alpha_gradient(rgba, r0, r1, r2, x, x.saturating_sub(1), (x + 1).min(last_x));
                if a > ALPHA_EDGE_FLOOR { a } else { 0.0 }
            };
            let ext_edge = ext_ev * p[3];
            let (mut dc_ev, mut dc_edge, mut dcr_edge) = (0.0, 0.0, 0.0);
            if let Some(dc) = depth_contour.as_deref() {
                dc_ev = depth_smooth_lut[usize::from(dc[idx])];
                if draw_depth {
                    dc_edge = dc_ev * dc_weight;
                    if let Some(dcr) = depth_crease.as_deref() {
                        dcr_edge = depth_smooth_lut[usize::from(dcr[idx])] * p[4];
                    }
                }
            }
            let norm_edge = match normal_response.as_deref() {
                Some(nr) if nr[idx] != 0 => (f64::from(nr[idx]) / 255.0) * p[4],
                _ => 0.0,
            };
            if let Some(ext_buf) = exterior_thin.as_deref_mut() {
                let b = round_unit_u8(ext_edge * p[1]);
                if b != 0 { ext_buf[idx] = b; has_exterior_thin = true; }
            }
            let outline = ext_edge.max(dc_edge);
            let inner = if has_distance_width && (ext_ev > 0.0 || dc_ev > 0.0) { 0.0 }
                else { lum_edge.max(dcr_edge).max(norm_edge) };
            if let Some(int_buf) = interior.as_deref_mut() {
                response[idx] = round_unit_u8(outline * p[1]);
                int_buf[idx] = round_unit_u8(inner * p[1]);
                if let Some(ev_buf) = evidence.as_deref_mut() { ev_buf[idx] = round_unit_u8(ext_ev.max(dc_ev)); }
            } else {
                response[idx] = round_unit_u8(outline.max(inner) * p[1]);
            }
        }
    }
    drop(ridge_mag); drop(ridge_mask); drop(normal_response); drop(depth_contour); drop(depth_crease);

    let mut unsuppressed: Option<Vec<u8>> = None;
    if let Some(int_buf) = interior.as_deref_mut() {
        let proximity = if let Some(ev_buf) = evidence.as_deref() {
            let mut prox = vec![0_u8; pixels];
            build_lt_outline_proximity(ev_buf, width, height, &mut prox)?;
            Some(prox)
        } else { None };
        drop(evidence);
        let mut thin_buf = render_texture.then(|| vec![0_u8; pixels]);
        for idx in 0..pixels {
            let val = int_buf[idx];
            if let Some(tb) = thin_buf.as_deref_mut() { tb[idx] = response[idx].max(val); }
            if val == 0 { continue; }
            let kept = match proximity.as_deref() {
                Some(prox) => round_clamped_u8(f64::from(val) * (1.0 - p[8] * (1.0 - f64::from(prox[idx]) / 255.0))),
                None => val,
            };
            int_buf[idx] = kept;
            if !has_distance_width && kept > response[idx] { response[idx] = kept; }
        }
        unsuppressed = thin_buf;
    }

    let has_proj = cfg.has(LT_FUSED_FLAG_HAS_DEPTH_PROJECTION);
    let is_ortho = cfg.has(LT_FUSED_FLAG_ORTHO_PROJECTION);
    let outline_width_at = |idx: usize| -> f64 {
        if let Some(widths) = outline_widths { return f64::from(widths[idx]); }
        if has_dist_cfg {
            let meters = match (depth, has_proj) {
                (Some(d), true) if is_ortho => p[10] + f64::from(d[idx]) * (p[11] - p[10]),
                (Some(d), true) => p[10] * p[11] / (p[11] - f64::from(d[idx]) * (p[11] - p[10])),
                _ => 0.0,
            };
            return width_scale * (p[12] + (p[13] - p[12]) * clamp01_f64(meters / p[14]));
        }
        width_scale * p[0]
    };

    let base_source = if has_distance_width { interior.as_deref().unwrap_or(&response) } else { &response };
    let mut main_active = stroke_uniform_or_scaled(
        base_source, width, height, p[0], width_scale, true, true, out_main,
    )?;
    if has_distance_width {
        main_active = stroke_lt_variable_with_fn(&response, width, height, true, false, out_main, &outline_width_at)?;
    }
    if has_exterior_thin {
        if let Some(ext_buf) = exterior_thin.as_deref() {
            main_active = if has_distance_width || width_scale != 1.0 {
                stroke_lt_variable_with_fn(
                    ext_buf, width, height, true, false, out_main,
                    &|i| { let w = outline_width_at(i); w.max(2.0 * w - 1.0) },
                )?
            } else {
                stroke_lt_const_into(ext_buf, width, height, p[0].max(2.0 * p[0] - 1.0), true, false, out_main)?
            };
        }
    }

    if let Some(tex_out) = out_texture {
        if !render_texture {
            tex_out.fill(0);
        } else {
            render_texture_line_stage(
                width, height, rgba, luminance, unsuppressed.as_deref().unwrap_or(&response),
                blurred_edge_field.as_deref(), smoothing_radius, width_scale, all_opaque,
                suppression_active, if has_occlusion { depth_occluded.as_deref() } else { None },
                &visibility_by_byte, cfg, tex_out,
            )?;
        }
    }
    Ok(main_active)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blur_ridge_occlusion_and_fused_render_smoke() {
        let (w, h) = (7usize, 5usize);
        assert!(box_blur_f32(&vec![0.42_f32; w * h], w, h, 2).iter().all(|&v| (v - 0.42_f32).abs() < 1e-6));
        let (mut rgba, mut lum) = (vec![255_u8; w * h * 4], vec![0.8_f32; w * h]);
        for y in 0..h { rgba[(y * w) * 4 + 3] = 0; lum[y * w] = 0.0; }
        assert!((alpha_weighted_box_blur_f32(&lum, &rgba, w, h, 1)[2 * w + 1] - 0.8_f32).abs() < 1e-5);

        let (rw, rh) = (8usize, 6usize);
        let (mut field, mut rdepth, rrgba) = (vec![0.1_f32; rw * rh], vec![0.8_f32; rw * rh], vec![255_u8; rw * rh * 4]);
        for y in 0..rh { for x in 0..4 { field[y * rw + x] = 0.9; rdepth[y * rw + x] = 0.2; } }
        let (mut mag, mut ridge) = extract_lt_ridge_field(rw, rh, &field, &rrgba, 0.05, false);
        let mut occ = vec![0_u8; rw * rh];
        for y in 0..rh { occ[y * rw + 4] = 255; }
        let mut vis = [1.0_f32; 256];
        vis[255] = 0.0;
        relocate_lt_occluded_ridges(rw, rh, &mut mag, &mut ridge, &rdepth, &occ, &vis);
        assert_eq!((ridge[3 * rw + 4], ridge[3 * rw + 3]), (0, 1));

        let (fw, fh) = (16usize, 14usize);
        let (mut frgba, mut flum, mut fdepth, mut fnorm) =
            (vec![255_u8; fw * fh * 4], vec![0.2_f32; fw * fh], vec![0.85_f32; fw * fh], vec![128_u8; fw * fh * 4]);
        for y in 0..fh {
            for x in 0..fw {
                let (i, o) = (y * fw + x, (y * fw + x) * 4);
                if x < 2 || x >= fw - 2 { frgba[o + 3] = 0; }
                if x >= 8 { flum[i] = 0.85; fdepth[i] = 0.25; } else if (x + y) % 2 == 0 { flum[i] = 0.35; }
                fnorm[o] = if y < 7 { 128 } else { 245 };
                fnorm[o + 2] = if y < 7 { 255 } else { 130 };
                fnorm[o + 3] = 255;
            }
        }
        let params = [2.0, 1.0, 0.75, 1.0, 1.0, 0.5, 0.8, 35.0, 0.6, 0.0, 0.5, 50.5, 3.5, 1.0, 20.0];
        let flags = LT_FUSED_FLAG_MASKED | LT_FUSED_FLAG_SCALE_AWARE_ACCURACY | LT_FUSED_FLAG_DEPTH_ENABLED
            | LT_FUSED_FLAG_HIDDEN_LINE_REMOVAL | LT_FUSED_FLAG_INTERIOR_SUPPRESSION
            | LT_FUSED_FLAG_TEXTURE_LINE_ENABLED | LT_FUSED_FLAG_HAS_DEPTH_PROJECTION
            | LT_FUSED_FLAG_ORTHO_PROJECTION | LT_FUSED_FLAG_HAS_DISTANCE_WIDTH;
        let cfg = LtFusedLineConfig::from_ffi_params(fw, fh, &params, flags).expect("cfg ok");
        let (mut out_main, mut out_tex) = (vec![0_u8; fw * fh], vec![0_u8; fw * fh]);
        let active = render_lt_fused_line_responses(
            fw, fh, &frgba, &flum, Some(&fdepth), Some(&fnorm), None, &cfg, &mut out_main, Some(&mut out_tex),
        ).expect("fused render ok");
        assert!(active > 0 && out_main.iter().any(|&v| v > 0));
    }
}
