//! 정본 LT(Line & Tone) 5종 스테이지 및 WebGPU RGBA 리드백 정규화 커널.
//!
//! 1. `extract_lt_depth_edge_channels`  ↔ `studio-bg3d-lt-depth-edges.ts`
//! 2. `extract_lt_normal_edges`         ↔ `studio-bg3d-lt-normal-edges.ts`
//! 3. `build_lt_outline_proximity`      ↔ `studio-bg3d-lt-line-suppression.ts`
//! 4. `stroke_lt_line_response`         ↔ `studio-bg3d-lt-line-stroke.ts` / `studio-bg3d-lt-variable-stroke.ts`
//! 5. `normalize_webgpu_rgba_readback`  ↔ `studio-bg3d-readback-normalize.ts`
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::scalar_clamp_sort::clamp_f64;
use crate::simd_math::{ceil_f64, hypot_f64, sqrt_f64};
use crate::{
    clamp01_f64, floor_f64, round_js_f64, sin_cos_f64, Scene3dKernelError,
};

/// `[0, +inf)` 비음수 정규화 응답을 `Math.round(clamp01(v) * 255)`와 비트 동등하게 `u8` 변환.
#[inline]
pub(crate) fn round_unit_u8(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 1.0 {
        255
    } else {
        let x = v * 255.0;
        if x < 0.5 { 0 } else { (x + 0.5) as u8 }
    }
}

pub const LT_DEPTH_EDGE_MAX_PIXELS: usize = 8_388_608;
pub const LT_OUTLINE_BAND_PX: usize = 3;
pub const LT_OUTLINE_BAND_WEIGHTS: [u32; 4] = [256, 192, 128, 64];

pub const LT_DEPTH_FLAG_ORTHO_OFFSET: u32 = 1 << 0;
pub const LT_DEPTH_FLAG_INCLUDE_CREASES: u32 = 1 << 1;
pub const LT_STROKE_FLAG_DIAGONAL_MIDPOINTS: u32 = 1 << 0;
pub const READBACK_FLAG_FLIP_Y: u32 = 1 << 0;
pub const READBACK_FLAG_ZERO_TRANSPARENT_RGB: u32 = 1 << 1;

const MINIMUM_DEPTH_RANGE: f64 = 1.0 / 1_024.0;
const LARGE_DISCONTINUITY: f64 = 0.125;
const DIAGONAL_DISTANCE_WEIGHT: f64 = core::f64::consts::FRAC_1_SQRT_2;
const WEIGHT_SCALE: f64 = 256.0;

#[inline]
fn lt_depth_range(center: f64, ortho_offset: Option<f64>) -> f64 {
    match ortho_offset {
        None => (1.0 - center).max(MINIMUM_DEPTH_RANGE),
        Some(offset) => (center + offset).max(f64::EPSILON),
    }
}

#[inline]
fn validate_depth_samples(depth: &[f32]) -> Result<(), Scene3dKernelError> {
    if depth.iter().all(|&s| s.is_finite() && (0.0..=1.0).contains(&s)) {
        Ok(())
    } else {
        Err(Scene3dKernelError::InvalidParameter)
    }
}

#[inline]
fn validate_ortho_offset(ortho_offset: Option<f64>) -> Result<(), Scene3dKernelError> {
    if let Some(off) = ortho_offset {
        if !off.is_finite() || off < 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    Ok(())
}

#[inline]
fn directional_depth_features(
    center: f64,
    first: f64,
    second: f64,
    inv_range: f64,
    weight: f64,
) -> (f64, f64, f64) {
    let d1 = (first - center) * inv_range * weight;
    let d2 = (second - center) * inv_range * weight;
    (d1.max(d2).max(0.0), (-d1).max(-d2).max(0.0), (d1 + d2).abs())
}

#[inline]
fn count_nonzero(buf: &[u8]) -> usize {
    buf.iter().filter(|&&v| v > 0).count()
}

/// 1) 깊이 윤곽(`contour`)·굴곡(`crease`)·가림 후면(`occluded`) 3채널을 단일 패스로 추출한다.
#[allow(clippy::too_many_arguments)]
pub fn extract_lt_depth_edge_channels(
    width: usize,
    height: usize,
    depth: &[f32],
    ortho_offset: Option<f64>,
    include_creases: bool,
    out_contour: &mut [u8],
    mut out_crease: Option<&mut [u8]>,
    mut out_occluded: Option<&mut [u8]>,
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if pixels > LT_DEPTH_EDGE_MAX_PIXELS {
        return Err(Scene3dKernelError::BudgetExceeded);
    }
    if depth.len() != pixels
        || out_contour.len() != pixels
        || out_crease.as_deref().is_some_and(|b| b.len() != pixels)
        || out_occluded.as_deref().is_some_and(|b| b.len() != pixels)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    validate_ortho_offset(ortho_offset)?;
    validate_depth_samples(depth)?;

    out_contour.fill(0);
    if let Some(cr) = out_crease.as_deref_mut() { cr.fill(0); }
    if let Some(occ) = out_occluded.as_deref_mut() { occ.fill(0); }
    if width < 3 || height < 3 {
        return Ok(0);
    }

    let merge_crease = out_crease.is_none() && include_creases;
    let has_ortho = ortho_offset.is_some();
    let ortho_val = ortho_offset.unwrap_or(0.0);
    let mut active_contour = 0usize;
    for y in 1..height - 1 {
        let row = y * width;
        let prev_row = row - width;
        let next_row = row + width;
        for x in 1..width - 1 {
            let idx = row + x;
            let c_f32 = depth[idx];
            // 3x3 완전 평탄 영역(배경·단일 평면 등)은 f64 연산 없이 즉시 스킵 (출력은 이미 0)
            let d_l = depth[idx - 1];
            let d_r = depth[idx + 1];
            let d_u = depth[prev_row + x];
            let d_d = depth[next_row + x];
            let d_ul = depth[prev_row + x - 1];
            let d_dr = depth[next_row + x + 1];
            let d_ur = depth[prev_row + x + 1];
            let d_dl = depth[next_row + x - 1];
            if d_l == c_f32 && d_r == c_f32 && d_u == c_f32 && d_d == c_f32
                && d_ul == c_f32 && d_dr == c_f32 && d_ur == c_f32 && d_dl == c_f32
            {
                continue;
            }
            let center = f64::from(c_f32);
            let range = if has_ortho {
                (center + ortho_val).max(f64::EPSILON)
            } else {
                (1.0 - center).max(MINIMUM_DEPTH_RANGE)
            };
            let inv_range = 1.0 / range;
            let (f0, n0, c0) = directional_depth_features(
                center, f64::from(d_l), f64::from(d_r), inv_range, 1.0,
            );
            let (f1, n1, c1) = directional_depth_features(
                center, f64::from(d_u), f64::from(d_d), inv_range, 1.0,
            );
            let (f2, n2, c2) = directional_depth_features(
                center, f64::from(d_ul), f64::from(d_dr), inv_range, DIAGONAL_DISTANCE_WEIGHT,
            );
            let (f3, n3, c3) = directional_depth_features(
                center, f64::from(d_ur), f64::from(d_dl), inv_range, DIAGONAL_DISTANCE_WEIGHT,
            );

            let farther = f0.max(f1).max(f2).max(f3);
            let nearer = n0.max(n1).max(n2).max(n3);
            let curvature = c0.max(c1).max(c2).max(c3);
            let fg = (farther - nearer).max(0.0);
            let mut c_byte = round_unit_u8(fg);
            if let Some(occ) = out_occluded.as_deref_mut() {
                if nearer > farther {
                    occ[idx] = round_unit_u8(nearer - farther);
                }
            }
            let crease_feat = if farther.max(nearer) < LARGE_DISCONTINUITY || fg > 0.0 {
                curvature
            } else {
                0.0
            };
            let cr_byte = round_unit_u8(crease_feat);
            if let Some(cr) = out_crease.as_deref_mut() {
                if include_creases && cr_byte > 0 { cr[idx] = cr_byte; }
            } else if merge_crease && cr_byte > c_byte {
                c_byte = cr_byte;
            }
            if c_byte > 0 {
                out_contour[idx] = c_byte;
                active_contour += 1;
            }
        }
    }
    Ok(active_contour)
}

/// 2) 법선 꺾임 크리즈(우측/하단 단방향 비교, `threshold_cos - 0.0001`, 차폐 경계 제외) 추출.
pub fn extract_lt_normal_edges(
    width: usize,
    height: usize,
    normal_rgba: &[u8],
    depth: &[f32],
    ortho_offset: Option<f64>,
    crease_angle_degrees: f64,
    out_edges: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if pixels > LT_DEPTH_EDGE_MAX_PIXELS {
        return Err(Scene3dKernelError::BudgetExceeded);
    }
    let rgba_bytes = pixels.checked_mul(4).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if normal_rgba.len() != rgba_bytes || depth.len() != pixels || out_edges.len() != pixels {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !crease_angle_degrees.is_finite() || !(0.0..=180.0).contains(&crease_angle_degrees) {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    validate_ortho_offset(ortho_offset)?;
    validate_depth_samples(depth)?;

    out_edges.fill(0);
    let (_, threshold_cos) = sin_cos_f64(crease_angle_degrees * core::f64::consts::PI / 180.0);
    let threshold = threshold_cos - 0.0001;

    let compare = |a: usize, b: usize, response: &mut [u8]| {
        let (oa, ob) = (a * 4, b * 4);
        if normal_rgba[oa + 3] == 0 || normal_rgba[ob + 3] == 0 { return; }
        // 동일 RGB 법선은 내적 1.0 > threshold(<= 0.9999)이므로 즉시 스킵 (비트 동등).
        if normal_rgba[oa] == normal_rgba[ob]
            && normal_rgba[oa + 1] == normal_rgba[ob + 1]
            && normal_rgba[oa + 2] == normal_rgba[ob + 2]
        {
            return;
        }
        let (za, zb) = (f64::from(depth[a]), f64::from(depth[b]));
        if za >= 1.0 || zb >= 1.0
            || (za - zb).abs() > LARGE_DISCONTINUITY * lt_depth_range(za.min(zb), ortho_offset)
        {
            return;
        }
        let (ax, ay, az) = (
            f64::from(normal_rgba[oa]) * 2.0 - 255.0,
            f64::from(normal_rgba[oa + 1]) * 2.0 - 255.0,
            f64::from(normal_rgba[oa + 2]) * 2.0 - 255.0,
        );
        let (bx, by, bz) = (
            f64::from(normal_rgba[ob]) * 2.0 - 255.0,
            f64::from(normal_rgba[ob + 1]) * 2.0 - 255.0,
            f64::from(normal_rgba[ob + 2]) * 2.0 - 255.0,
        );
        let len_prod = sqrt_f64((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz));
        if len_prod == 0.0 { return; }
        let cosine = clamp_f64((ax * bx + ay * by + az * bz) / len_prod, -1.0, 1.0);
        if cosine < threshold {
            response[if za <= zb { a } else { b }] = 255;
        }
    };

    for y in 0..height {
        let row = y * width;
        for x in 0..width {
            let p = row + x;
            if x + 1 < width { compare(p, p + 1, out_edges); }
            if y + 1 < height { compare(p, p + width, out_edges); }
        }
    }
    Ok(count_nonzero(out_edges))
}

/// 3) 내부선 억제용 윤곽 근접도(`BAND_PX=3`, `[256, 192, 128, 64]` 정수 분리 확산).
pub fn build_lt_outline_proximity(
    evidence: &[u8],
    width: usize,
    height: usize,
    out_proximity: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if evidence.len() != pixels || out_proximity.len() != pixels {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let mut horizontal = vec![0u8; pixels];
    for y in 0..height {
        let row = y * width;
        for x in 0..width {
            let val = u32::from(evidence[row + x]);
            if val == 0 { continue; }
            for t in x.saturating_sub(LT_OUTLINE_BAND_PX)..=(x + LT_OUTLINE_BAND_PX).min(width - 1) {
                let cand = ((val * LT_OUTLINE_BAND_WEIGHTS[t.abs_diff(x)] + 128) >> 8) as u8;
                if cand > horizontal[row + t] { horizontal[row + t] = cand; }
            }
        }
    }

    out_proximity.fill(0);
    for y in 0..height {
        let row = y * width;
        for x in 0..width {
            let val = u32::from(horizontal[row + x]);
            if val == 0 { continue; }
            for t in y.saturating_sub(LT_OUTLINE_BAND_PX)..=(y + LT_OUTLINE_BAND_PX).min(height - 1) {
                let idx = t * width + x;
                let cand = ((val * LT_OUTLINE_BAND_WEIGHTS[t.abs_diff(y)] + 128) >> 8) as u8;
                if cand > out_proximity[idx] { out_proximity[idx] = cand; }
            }
        }
    }
    Ok(count_nonzero(out_proximity))
}

#[inline]
fn stroke_coverage(distance: f64, width_px: f64) -> f64 {
    let geometric = clamp01_f64(width_px.max(1.0) * 0.5 + 0.5 - distance);
    if width_px < 1.0 { geometric * width_px } else { geometric }
}

#[inline]
fn quantized_stroke_weight(distance: f64, width_px: f64) -> u16 {
    round_js_f64(stroke_coverage(distance, width_px) * WEIGHT_SCALE) as u16
}

struct SplatTable {
    dx: Vec<i8>,
    dy: Vec<i8>,
    weight: Vec<u16>,
}

impl SplatTable {
    fn new() -> Self {
        Self { dx: Vec::new(), dy: Vec::new(), weight: Vec::new() }
    }
    fn push(&mut self, dx: isize, dy: isize, w: u16) {
        self.dx.push(dx as i8);
        self.dy.push(dy as i8);
        self.weight.push(w);
    }
    fn margin(&self) -> usize {
        self.dx.iter().zip(self.dy.iter()).fold(0usize, |m, (&dx, &dy)| {
            m.max(dx.unsigned_abs() as usize).max(dy.unsigned_abs() as usize)
        })
    }
    fn linear_offsets(&self, width: isize) -> Vec<isize> {
        self.dx.iter().zip(self.dy.iter()).map(|(&dx, &dy)| isize::from(dy) * width + isize::from(dx)).collect()
    }
}

fn build_center_table(width_px: f64, reach: isize) -> SplatTable {
    let mut table = SplatTable::new();
    for dy in -reach..=reach {
        for dx in -reach..=reach {
            let w = quantized_stroke_weight(hypot_f64(dx as f64, dy as f64), width_px);
            if w > 0 { table.push(dx, dy, w); }
        }
    }
    table
}

fn build_midpoint_table(width_px: f64, reach: isize, sideways: isize) -> SplatTable {
    let mut table = SplatTable::new();
    let mid_x = (sideways as f64) * 0.5;
    for dy in -reach..=(reach + 1) {
        for dx in (-reach - 1)..=(reach + 1) {
            let w = quantized_stroke_weight(hypot_f64((dx as f64) - mid_x, (dy as f64) - 0.5), width_px);
            if w == 0 { continue; }
            let end_a = quantized_stroke_weight(hypot_f64(dx as f64, dy as f64), width_px);
            let end_b = quantized_stroke_weight(hypot_f64((dx - sideways) as f64, (dy - 1) as f64), width_px);
            if w > end_a.max(end_b) { table.push(dx, dy, w); }
        }
    }
    table
}

#[inline]
fn splat_interior(output: &mut [u8], offsets: &[isize], weights: &[u16], base: usize, value: u8) {
    let v = u32::from(value);
    for (&off, &w) in offsets.iter().zip(weights.iter()) {
        let cand = ((v * u32::from(w) + 128) >> 8) as u8;
        let target = (base as isize + off) as usize;
        if cand > output[target] { output[target] = cand; }
    }
}

#[inline]
fn splat_checked(
    output: &mut [u8],
    table: &SplatTable,
    width: usize,
    height: usize,
    x: usize,
    y: usize,
    value: u8,
) {
    let (v, xi, yi, wi, hi) = (u32::from(value), x as isize, y as isize, width as isize, height as isize);
    for k in 0..table.weight.len() {
        let (tx, ty) = (xi + isize::from(table.dx[k]), yi + isize::from(table.dy[k]));
        if tx < 0 || tx >= wi || ty < 0 || ty >= hi { continue; }
        let cand = ((v * u32::from(table.weight[k]) + 128) >> 8) as u8;
        let target = (ty as usize) * width + (tx as usize);
        if cand > output[target] { output[target] = cand; }
    }
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn paint_variable_disc(
    output: &mut [u8],
    width: usize,
    height: usize,
    cx: f64,
    cy: f64,
    value: u8,
    line_width: f64,
) -> Result<(), Scene3dKernelError> {
    if !line_width.is_finite() || line_width <= 0.0 || line_width > 1024.0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let radius = line_width.max(1.0) * 0.5 + 0.5;
    let full_radius = (radius - 1.0).max(0.0);
    let top_f = ceil_f64(cy - radius).max(0.0);
    let bottom_f = floor_f64(cy + radius).min((height - 1) as f64);
    if top_f > bottom_f { return Ok(()); }
    let v = u32::from(value);
    for y in (top_f as usize)..=(bottom_f as usize) {
        let dy = (y as f64) - cy;
        let extent = sqrt_f64((radius * radius - dy * dy).max(0.0));
        let solid = sqrt_f64((full_radius * full_radius - dy * dy).max(0.0));
        let left_f = ceil_f64(cx - extent).max(0.0);
        let right_f = floor_f64(cx + extent).min((width - 1) as f64);
        if left_f > right_f { continue; }
        let row = y * width;
        let dy_abs = dy.abs();
        for x in (left_f as usize)..=(right_f as usize) {
            let dx = ((x as f64) - cx).abs();
            let cov = if line_width >= 1.0 && dy_abs <= full_radius && dx <= solid {
                1.0
            } else {
                stroke_coverage(hypot_f64(dx, dy), line_width)
            };
            let cand = ((v * (round_js_f64(cov * WEIGHT_SCALE) as u32) + 128) >> 8) as u8;
            let idx = row + x;
            if cand > output[idx] { output[idx] = cand; }
        }
    }
    Ok(())
}

/// 가변 선폭 스탬프 내부 구현 (`clear_output=false`면 `out_stroked`에 최대값 누적).
#[allow(clippy::too_many_arguments)]
pub(crate) fn stroke_lt_variable_with_fn(
    response: &[u8],
    width: usize,
    height: usize,
    diagonal_midpoints: bool,
    clear_output: bool,
    out_stroked: &mut [u8],
    width_at: &dyn Fn(usize) -> f64,
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if response.len() != pixels || out_stroked.len() != pixels {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if clear_output {
        out_stroked.fill(0);
    }
    for y in 0..height {
        let row = y * width;
        for x in 0..width {
            let idx = row + x;
            let val = response[idx];
            if val == 0 { continue; }
            let lw = width_at(idx);
            paint_variable_disc(out_stroked, width, height, x as f64, y as f64, val, lw)?;
            if !diagonal_midpoints || y + 1 >= height { continue; }
            for dx_i in [-1isize, 1isize] {
                let nx = x as isize + dx_i;
                if nx < 0 || nx >= width as isize { continue; }
                let n_idx = (idx as isize + width as isize + dx_i) as usize;
                let nbr = response[n_idx];
                if nbr != 0 {
                    let mean = ((u16::from(val) + u16::from(nbr)) >> 1) as u8;
                    paint_variable_disc(
                        out_stroked, width, height, (x as f64) + (dx_i as f64) * 0.5,
                        (y as f64) + 0.5, mean, (lw + width_at(n_idx)) * 0.5,
                    )?;
                }
            }
        }
    }
    Ok(count_nonzero(out_stroked))
}

/// 고정 선폭 스탬프 내부 구현 (`clear_output=false`면 `out_stroked`에 최대값 누적).
#[allow(clippy::too_many_arguments)]
pub(crate) fn stroke_lt_const_into(
    response: &[u8],
    width: usize,
    height: usize,
    width_px: f64,
    diagonal_midpoints: bool,
    clear_output: bool,
    out_stroked: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if response.len() != pixels || out_stroked.len() != pixels {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !width_px.is_finite() || !(0.25..=16.0).contains(&width_px) {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if clear_output {
        out_stroked.fill(0);
    }
    let reach = (ceil_f64(width_px.max(1.0) * 0.5 + 0.5) as isize - 1).max(0);
    let center = build_center_table(width_px, reach);
    let diag = if diagonal_midpoints { build_midpoint_table(width_px, reach, 1) } else { SplatTable::new() };
    let anti = if diagonal_midpoints { build_midpoint_table(width_px, reach, -1) } else { SplatTable::new() };
    let margin = center.margin().max(diag.margin()).max(anti.margin());
    let (c_off, d_off, a_off) = (
        center.linear_offsets(width as isize),
        diag.linear_offsets(width as isize),
        anti.linear_offsets(width as isize),
    );
    for y in 0..height {
        let row = y * width;
        let row_int = y >= margin && y + margin < height;
        for x in 0..width {
            let idx = row + x;
            let val = response[idx];
            if val == 0 { continue; }
            let interior = row_int && x >= margin && x + margin < width;
            if interior { splat_interior(out_stroked, &c_off, &center.weight, idx, val); }
            else { splat_checked(out_stroked, &center, width, height, x, y, val); }
            if y + 1 >= height { continue; }
            if !diag.weight.is_empty() && x + 1 < width {
                let other = response[idx + width + 1];
                if other != 0 {
                    let mean = ((u16::from(val) + u16::from(other)) >> 1) as u8;
                    if interior { splat_interior(out_stroked, &d_off, &diag.weight, idx, mean); }
                    else { splat_checked(out_stroked, &diag, width, height, x, y, mean); }
                }
            }
            if !anti.weight.is_empty() && x >= 1 {
                let other = response[idx + width - 1];
                if other != 0 {
                    let mean = ((u16::from(val) + u16::from(other)) >> 1) as u8;
                    if interior { splat_interior(out_stroked, &a_off, &anti.weight, idx, mean); }
                    else { splat_checked(out_stroked, &anti, width, height, x, y, mean); }
                }
            }
        }
    }
    Ok(count_nonzero(out_stroked))
}

/// 4) LT 연속 폭 선화 스탬프(고정 선폭 `width_px` 또는 가변 `variable_widths` + 선택적 대각 중점 보간).
#[allow(clippy::too_many_arguments)]
pub fn stroke_lt_line_response(
    response: &[u8],
    width: usize,
    height: usize,
    width_px: f64,
    variable_widths: Option<&[f32]>,
    diagonal_midpoints: bool,
    out_stroked: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if let Some(widths) = variable_widths {
        let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
        if widths.len() != pixels {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        stroke_lt_variable_with_fn(
            response, width, height, diagonal_midpoints, true, out_stroked,
            &|i| f64::from(widths[i]),
        )
    } else {
        stroke_lt_const_into(response, width, height, width_px, diagonal_midpoints, true, out_stroked)
    }
}

/// 5) WebGPU 256B 행 정렬 패딩 제거 + 상하 반전(`flip_y`) + 선택적 투명 픽셀 RGB 0 정규화.
pub fn normalize_webgpu_rgba_readback(
    width: usize,
    height: usize,
    src_rgba: &[u8],
    row_stride_bytes: usize,
    flip_y: bool,
    zero_transparent_rgb: bool,
    out_rgba: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
    let tight = width.checked_mul(4).ok_or(Scene3dKernelError::InvalidDimensions)?;
    let out_bytes = pixels.checked_mul(4).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if out_rgba.len() != out_bytes {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let check_stride = |st: usize| -> Result<bool, Scene3dKernelError> {
        let min_len = (height - 1)
            .checked_mul(st)
            .and_then(|v| v.checked_add(tight))
            .ok_or(Scene3dKernelError::InvalidDimensions)?;
        let full_len = height.checked_mul(st).ok_or(Scene3dKernelError::InvalidDimensions)?;
        Ok(src_rgba.len() == min_len || src_rgba.len() == full_len)
    };
    let stride = if row_stride_bytes == 0 {
        if src_rgba.len() == out_bytes {
            tight
        } else {
            let webgpu = tight.div_ceil(256).checked_mul(256).ok_or(Scene3dKernelError::InvalidDimensions)?;
            if check_stride(webgpu)? { webgpu } else { return Err(Scene3dKernelError::BufferLengthMismatch); }
        }
    } else {
        if row_stride_bytes < tight { return Err(Scene3dKernelError::InvalidParameter); }
        if !check_stride(row_stride_bytes)? { return Err(Scene3dKernelError::BufferLengthMismatch); }
        row_stride_bytes
    };

    for target_y in 0..height {
        let source_y = if flip_y { height - 1 - target_y } else { target_y };
        let src_row = &src_rgba[source_y * stride..source_y * stride + tight];
        let dst_row = &mut out_rgba[target_y * tight..(target_y + 1) * tight];
        if !zero_transparent_rgb {
            dst_row.copy_from_slice(src_row);
        } else {
            for (s, d) in src_row.as_chunks::<4>().0.iter().zip(dst_row.as_chunks_mut::<4>().0.iter_mut()) {
                *d = if s[3] == 0 { [0, 0, 0, 0] } else { *s };
            }
        }
    }
    Ok(pixels)
}
