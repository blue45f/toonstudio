//! LT 가변·고정 선폭 스탬프와 WebGPU RGBA 리드백 정규화.

#![forbid(unsafe_code)]

use alloc::vec::Vec;

use crate::lt_canonical_stages::{count_nonzero, WEIGHT_SCALE};
use crate::simd_math::{ceil_f64, hypot_f64, sqrt_f64};
use crate::{clamp01_f64, floor_f64, round_js_f64, Scene3dKernelError};

fn stroke_coverage(distance: f64, width_px: f64) -> f64 {
    let geometric = clamp01_f64(width_px.max(1.0) * 0.5 + 0.5 - distance);
    if width_px < 1.0 {
        geometric * width_px
    } else {
        geometric
    }
}

#[inline]
fn quantized_stroke_weight(distance: f64, width_px: f64) -> u32 {
    u32::from(round_js_f64(stroke_coverage(distance, width_px) * WEIGHT_SCALE) as u16)
}

struct SplatTable {
    dx: Vec<i32>,
    dy: Vec<i32>,
    weight: Vec<u32>,
}

impl SplatTable {
    fn new() -> Self {
        Self {
            dx: Vec::new(),
            dy: Vec::new(),
            weight: Vec::new(),
        }
    }
    fn push(&mut self, dx: isize, dy: isize, w: u32) {
        self.dx.push(dx as i32);
        self.dy.push(dy as i32);
        self.weight.push(w);
    }
    fn margin(&self) -> usize {
        let mut m = 0usize;
        for k in 0..self.dx.len() {
            m = m
                .max(self.dx[k].unsigned_abs() as usize)
                .max(self.dy[k].unsigned_abs() as usize);
        }
        m
    }
    fn linear_offsets(&self, width: isize) -> Vec<i32> {
        let mut out = Vec::with_capacity(self.dx.len());
        let w32 = width as i32;
        for k in 0..self.dx.len() {
            out.push(self.dy[k].wrapping_mul(w32).wrapping_add(self.dx[k]));
        }
        out
    }
}

fn build_center_table(width_px: f64, reach: isize) -> SplatTable {
    let mut table = SplatTable::new();
    for dy in -reach..=reach {
        for dx in -reach..=reach {
            let w = quantized_stroke_weight(hypot_f64(dx as f64, dy as f64), width_px);
            if w > 0 {
                table.push(dx, dy, w);
            }
        }
    }
    table
}

fn build_midpoint_table(width_px: f64, reach: isize, sideways: isize) -> SplatTable {
    let mut table = SplatTable::new();
    let mid_x = (sideways as f64) * 0.5;
    for dy in -reach..=(reach + 1) {
        for dx in (-reach - 1)..=(reach + 1) {
            let w = quantized_stroke_weight(
                hypot_f64((dx as f64) - mid_x, (dy as f64) - 0.5),
                width_px,
            );
            if w == 0 {
                continue;
            }
            let end_a = quantized_stroke_weight(hypot_f64(dx as f64, dy as f64), width_px);
            let end_b = quantized_stroke_weight(
                hypot_f64((dx - sideways) as f64, (dy - 1) as f64),
                width_px,
            );
            if w > end_a.max(end_b) {
                table.push(dx, dy, w);
            }
        }
    }
    table
}

#[inline]
fn splat_interior(output: &mut [u8], offsets: &[i32], weights: &[u32], base: usize, value: u8) {
    let v = u32::from(value);
    let n = offsets.len().min(weights.len());
    for i in 0..n {
        let cand = ((v * weights[i] + 128) >> 8) as u8;
        let target = (base as isize + offsets[i] as isize) as usize;
        if cand > output[target] {
            output[target] = cand;
        }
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
    let (v, xi, yi, wi, hi) = (
        u32::from(value),
        x as isize,
        y as isize,
        width as isize,
        height as isize,
    );
    for k in 0..table.weight.len() {
        let (tx, ty) = (xi + table.dx[k] as isize, yi + table.dy[k] as isize);
        if tx < 0 || tx >= wi || ty < 0 || ty >= hi {
            continue;
        }
        let cand = ((v * table.weight[k] + 128) >> 8) as u8;
        let target = (ty as usize) * width + (tx as usize);
        if cand > output[target] {
            output[target] = cand;
        }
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
    if top_f > bottom_f {
        return Ok(());
    }
    let v = u32::from(value);
    for y in (top_f as usize)..=(bottom_f as usize) {
        let dy = (y as f64) - cy;
        let extent = sqrt_f64((radius * radius - dy * dy).max(0.0));
        let solid = sqrt_f64((full_radius * full_radius - dy * dy).max(0.0));
        let left_f = ceil_f64(cx - extent).max(0.0);
        let right_f = floor_f64(cx + extent).min((width - 1) as f64);
        if left_f > right_f {
            continue;
        }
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
            if cand > output[idx] {
                output[idx] = cand;
            }
        }
    }
    Ok(())
}

/// 가변 선폭 스탬프 내부 구현 (`clear_output=false`면 `out_stroked`에 최대값 누적).
#[inline(never)]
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
    let pixels = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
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
            if val == 0 {
                continue;
            }
            let lw = width_at(idx);
            paint_variable_disc(out_stroked, width, height, x as f64, y as f64, val, lw)?;
            if !diagonal_midpoints || y + 1 >= height {
                continue;
            }
            for dx_i in [-1isize, 1isize] {
                let nx = x as isize + dx_i;
                if nx < 0 || nx >= width as isize {
                    continue;
                }
                let n_idx = (idx as isize + width as isize + dx_i) as usize;
                let nbr = response[n_idx];
                if nbr != 0 {
                    let mean = ((u16::from(val) + u16::from(nbr)) >> 1) as u8;
                    paint_variable_disc(
                        out_stroked,
                        width,
                        height,
                        (x as f64) + (dx_i as f64) * 0.5,
                        (y as f64) + 0.5,
                        mean,
                        (lw + width_at(n_idx)) * 0.5,
                    )?;
                }
            }
        }
    }
    Ok(count_nonzero(out_stroked))
}

/// 고정 선폭 스탬프 내부 구현 (`clear_output=false`면 `out_stroked`에 최대값 누적).
#[inline(never)]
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
    let pixels = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if response.len() != pixels || out_stroked.len() != pixels {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !width_px.is_finite() || width_px < 0.25 || width_px > 16.0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if clear_output {
        out_stroked.fill(0);
    }
    let reach = (ceil_f64(width_px.max(1.0) * 0.5 + 0.5) as isize - 1).max(0);
    let center = build_center_table(width_px, reach);
    let diag = if diagonal_midpoints {
        build_midpoint_table(width_px, reach, 1)
    } else {
        SplatTable::new()
    };
    let anti = if diagonal_midpoints {
        build_midpoint_table(width_px, reach, -1)
    } else {
        SplatTable::new()
    };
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
            if val == 0 {
                continue;
            }
            let interior = row_int && x >= margin && x + margin < width;
            if interior {
                splat_interior(out_stroked, &c_off, &center.weight, idx, val);
            } else {
                splat_checked(out_stroked, &center, width, height, x, y, val);
            }
            if y + 1 >= height {
                continue;
            }
            if !diag.weight.is_empty() && x + 1 < width {
                let other = response[idx + width + 1];
                if other != 0 {
                    let mean = ((u16::from(val) + u16::from(other)) >> 1) as u8;
                    if interior {
                        splat_interior(out_stroked, &d_off, &diag.weight, idx, mean);
                    } else {
                        splat_checked(out_stroked, &diag, width, height, x, y, mean);
                    }
                }
            }
            if !anti.weight.is_empty() && x >= 1 {
                let other = response[idx + width - 1];
                if other != 0 {
                    let mean = ((u16::from(val) + u16::from(other)) >> 1) as u8;
                    if interior {
                        splat_interior(out_stroked, &a_off, &anti.weight, idx, mean);
                    } else {
                        splat_checked(out_stroked, &anti, width, height, x, y, mean);
                    }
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
        let pixels = width
            .checked_mul(height)
            .ok_or(Scene3dKernelError::InvalidDimensions)?;
        if widths.len() != pixels {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        stroke_lt_variable_with_fn(
            response,
            width,
            height,
            diagonal_midpoints,
            true,
            out_stroked,
            &|i| f64::from(widths[i]),
        )
    } else {
        stroke_lt_const_into(
            response,
            width,
            height,
            width_px,
            diagonal_midpoints,
            true,
            out_stroked,
        )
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
    let pixels = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let tight = width
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let out_bytes = pixels
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if out_rgba.len() != out_bytes {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let check_stride = |st: usize| -> Result<bool, Scene3dKernelError> {
        let min_len = (height - 1)
            .checked_mul(st)
            .and_then(|v| v.checked_add(tight))
            .ok_or(Scene3dKernelError::InvalidDimensions)?;
        let full_len = height
            .checked_mul(st)
            .ok_or(Scene3dKernelError::InvalidDimensions)?;
        Ok(src_rgba.len() == min_len || src_rgba.len() == full_len)
    };
    let stride = if row_stride_bytes == 0 {
        if src_rgba.len() == out_bytes {
            tight
        } else {
            let webgpu = tight
                .div_ceil(256)
                .checked_mul(256)
                .ok_or(Scene3dKernelError::InvalidDimensions)?;
            if check_stride(webgpu)? {
                webgpu
            } else {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
        }
    } else {
        if row_stride_bytes < tight {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        if !check_stride(row_stride_bytes)? {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        row_stride_bytes
    };

    for target_y in 0..height {
        let source_y = if flip_y {
            height - 1 - target_y
        } else {
            target_y
        };
        let src_row = &src_rgba[source_y * stride..source_y * stride + tight];
        let dst_row = &mut out_rgba[target_y * tight..(target_y + 1) * tight];
        if !zero_transparent_rgb {
            crate::scalar_clamp_sort::copy_slice_prefix(dst_row, src_row);
        } else {
            let sc = src_row.as_chunks::<4>().0;
            let dc = dst_row.as_chunks_mut::<4>().0;
            for i in 0..sc.len() {
                dc[i] = if sc[i][3] == 0 { [0, 0, 0, 0] } else { sc[i] };
            }
        }
    }
    Ok(pixels)
}
