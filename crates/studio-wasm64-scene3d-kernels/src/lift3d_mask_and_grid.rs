//! Studio Lift 3D 알파 가중 박스 리샘플러 및 마스크 정제·사각형 격자(핀치 제거) 커널.
//!
//! `studio-lift3d-mask.ts` 및 `studio-lift3d-mesh.ts`와 비트/바이트 단위로 동일한 결과를 낸다.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::scalar_clamp_sort::copy_slice_prefix;
use crate::Scene3dKernelError;

pub const LIFT3D_MASK_FLAG_FLOOD_BACKGROUND: u32 = 1 << 0;
pub const LIFT3D_MASK_FLAG_DESPECKLE: u32 = 1 << 1;
pub const LIFT3D_MASK_FLAG_KEEP_LARGEST: u32 = 1 << 2;
pub const LIFT3D_MASK_FLAG_BUILD_QUADS: u32 = 1 << 3;

#[inline]
fn check_grid_dims(w: usize, h: usize) -> Result<usize, Scene3dKernelError> {
    if w == 0 || h == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    w.checked_mul(h)
        .filter(|&px| px <= u32::MAX as usize)
        .ok_or(Scene3dKernelError::InvalidDimensions)
}

/// 원본 RGBA를 알파 가중 박스 필터로 작업 격자에 내려받는다.
#[allow(clippy::too_many_arguments)]
pub fn resample_lift3d_box_grid(
    src_rgba: &[u8],
    src_w: usize,
    src_h: usize,
    dst_w: usize,
    dst_h: usize,
    out_color: &mut [f64],
    out_alpha: &mut [f64],
    out_luminance: &mut [f64],
) -> Result<usize, Scene3dKernelError> {
    let src_px = check_grid_dims(src_w, src_h)?;
    let dst_px = check_grid_dims(dst_w, dst_h)?;
    let src_bytes = src_px
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let color_len = dst_px
        .checked_mul(3)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if src_rgba.len() != src_bytes
        || out_color.len() != color_len
        || out_alpha.len() != dst_px
        || out_luminance.len() != dst_px
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let (sw64, sh64, dw64, dh64) = (src_w as u64, src_h as u64, dst_w as u64, dst_h as u64);
    let row_stride = src_w * 4;
    // 평탄 Vec<u32>([x0, x1, ...])로 Vec<(usize, usize)> 모노모피즘을 제거한다.
    let mut x_bounds: Vec<u32> = Vec::with_capacity(dst_w * 2);
    for gx in 0..dst_w {
        let g = gx as u64;
        let x0 = (((g * sw64) / dw64) as usize).min(src_w - 1);
        let x1 = ((((g + 1) * sw64) / dw64).max((x0 + 1) as u64) as usize)
            .min(src_w)
            .max(x0 + 1);
        x_bounds.push(x0 as u32);
        x_bounds.push(x1 as u32);
    }

    let (mut idx, mut co) = (0usize, 0usize);
    for gy in 0..dst_h {
        let g = gy as u64;
        let y0 = (((g * sh64) / dh64) as usize).min(src_h - 1);
        let y1 = ((((g + 1) * sh64) / dh64).max((y0 + 1) as u64) as usize)
            .min(src_h)
            .max(y0 + 1);
        let y_count = (y1 - y0) as u64;
        for pair in x_bounds.as_chunks::<2>().0 {
            let (x0, x1) = (pair[0] as usize, pair[1] as usize);
            let samples = y_count * ((x1 - x0) as u64);
            let (mut sum_a, mut sum_r, mut sum_g, mut sum_b) = (0u64, 0u64, 0u64, 0u64);
            for y in y0..y1 {
                let row = y * row_stride;
                let (mut p, p_end) = (row + x0 * 4, row + x1 * 4);
                while p < p_end {
                    let a = src_rgba[p + 3] as u64;
                    if a != 0 {
                        sum_a += a;
                        sum_r += (src_rgba[p] as u64) * a;
                        sum_g += (src_rgba[p + 1] as u64) * a;
                        sum_b += (src_rgba[p + 2] as u64) * a;
                    }
                    p += 4;
                }
            }
            let mean_alpha = if samples == 0 {
                0.0
            } else {
                (sum_a as f64) / ((samples * 255) as f64)
            };
            let (r, g, b) = if sum_a > 0 {
                let denom = (sum_a * 255) as f64;
                (
                    (sum_r as f64) / denom,
                    (sum_g as f64) / denom,
                    (sum_b as f64) / denom,
                )
            } else {
                (0.5, 0.5, 0.5)
            };
            out_color[co] = r;
            out_color[co + 1] = g;
            out_color[co + 2] = b;
            out_alpha[idx] = mean_alpha;
            out_luminance[idx] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            idx += 1;
            co += 3;
        }
    }
    Ok(dst_px)
}

#[inline]
fn push_flood(i: usize, cand: &[u8], outside: &mut [u8], stack: &mut Vec<u32>) {
    if cand[i] == 1 && outside[i] == 0 {
        outside[i] = 1;
        stack.push(i as u32);
    }
}

fn flood_background_into(cand: &[u8], w: usize, h: usize, dst: &mut [u8]) {
    let mut outside = vec![0u8; w * h];
    let mut stack: Vec<u32> = Vec::new();
    for x in 0..w {
        push_flood(x, cand, &mut outside, &mut stack);
        push_flood((h - 1) * w + x, cand, &mut outside, &mut stack);
    }
    for y in 0..h {
        push_flood(y * w, cand, &mut outside, &mut stack);
        push_flood(y * w + w - 1, cand, &mut outside, &mut stack);
    }
    while let Some(i_u32) = stack.pop() {
        let i = i_u32 as usize;
        let (x, y) = (i % w, i / w);
        if x > 0 {
            push_flood(i - 1, cand, &mut outside, &mut stack);
        }
        if x + 1 < w {
            push_flood(i + 1, cand, &mut outside, &mut stack);
        }
        if y > 0 {
            push_flood(i - w, cand, &mut outside, &mut stack);
        }
        if y + 1 < h {
            push_flood(i + w, cand, &mut outside, &mut stack);
        }
    }
    for i in 0..dst.len() {
        dst[i] = u8::from(outside[i] != 1);
    }
}

fn erode4(src: &[u8], w: usize, h: usize, dst: &mut [u8]) {
    dst.fill(0);
    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            let i = row + x;
            if src[i] == 0 {
                continue;
            }
            if (x == 0 || src[i - 1] != 0)
                && (x + 1 == w || src[i + 1] != 0)
                && (y == 0 || src[i - w] != 0)
                && (y + 1 == h || src[i + w] != 0)
            {
                dst[i] = 1;
            }
        }
    }
}

fn dilate4(src: &[u8], w: usize, h: usize, dst: &mut [u8]) {
    copy_slice_prefix(dst, src);
    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            let i = row + x;
            if src[i] == 0 {
                continue;
            }
            if x > 0 {
                dst[i - 1] = 1;
            }
            if x + 1 < w {
                dst[i + 1] = 1;
            }
            if y > 0 {
                dst[i - w] = 1;
            }
            if y + 1 < h {
                dst[i + w] = 1;
            }
        }
    }
}

fn keep_largest_part(cells: &mut [u8], w: usize, h: usize) -> usize {
    let n = cells.len();
    let mut label = vec![-1i32; n];
    let mut sizes: Vec<u32> = Vec::new();
    let mut stack: Vec<u32> = Vec::new();
    for seed in 0..n {
        if cells[seed] == 0 || label[seed] != -1 {
            continue;
        }
        let id = sizes.len() as i32;
        let mut size = 0u32;
        label[seed] = id;
        stack.push(seed as u32);
        while let Some(i_u32) = stack.pop() {
            let i = i_u32 as usize;
            size += 1;
            let (x, y) = (i % w, i / w);
            if x > 0 && cells[i - 1] == 1 && label[i - 1] == -1 {
                label[i - 1] = id;
                stack.push((i - 1) as u32);
            }
            if x + 1 < w && cells[i + 1] == 1 && label[i + 1] == -1 {
                label[i + 1] = id;
                stack.push((i + 1) as u32);
            }
            if y > 0 && cells[i - w] == 1 && label[i - w] == -1 {
                label[i - w] = id;
                stack.push((i - w) as u32);
            }
            if y + 1 < h && cells[i + w] == 1 && label[i + w] == -1 {
                label[i + w] = id;
                stack.push((i + w) as u32);
            }
        }
        sizes.push(size);
    }
    let (mut total, mut best) = (0usize, 0usize);
    for (id, &sz) in sizes.iter().enumerate() {
        total += sz as usize;
        if sz > sizes[best] {
            best = id;
        }
    }
    if sizes.len() <= 1 {
        return total;
    }
    let best_id = best as i32;
    for i in 0..cells.len() {
        cells[i] = u8::from(label[i] == best_id);
    }
    total
}

fn build_quads_and_remove_pinches(cells: &[u8], w: usize, h: usize, quads: &mut [u8]) -> usize {
    if w < 2 || h < 2 {
        return 0;
    }
    let (qw, qh) = (w - 1, h - 1);
    for j in 0..qh {
        let (r0, r1, qr) = (j * w, (j + 1) * w, j * qw);
        for i in 0..qw {
            quads[qr + i] = u8::from(
                cells[r0 + i] == 1
                    && cells[r0 + i + 1] == 1
                    && cells[r1 + i + 1] == 1
                    && cells[r1 + i] == 1,
            );
        }
    }
    let mut dropped = 0usize;
    for y in 1..qh {
        let (prev, cur) = ((y - 1) * qw, y * qw);
        for x in 1..qw {
            let (nw, ne, sw, se) = (
                quads[prev + x - 1],
                quads[prev + x],
                quads[cur + x - 1],
                quads[cur + x],
            );
            if nw == 1 && se == 1 && ne == 0 && sw == 0 {
                quads[cur + x] = 0;
                dropped += 1;
            } else if ne == 1 && sw == 1 && nw == 0 && se == 0 {
                quads[cur + x - 1] = 0;
                dropped += 1;
            }
        }
    }
    dropped
}

/// 테두리 플러드 필·3×3 열림/닫힘·최대 성분 보존·바운즈·핀치 제거 사각형 격자를 일괄 실행한다.
///
/// `out_bounds_u32`: `[min_x, min_y, max_x, max_y, filled, total_before_drop]`.
pub fn refine_lift3d_mask_and_quads(
    cells_in: &[u8],
    w: usize,
    h: usize,
    flags: u32,
    out_cells: &mut [u8],
    out_bounds_u32: Option<&mut [u32]>,
    out_quads: Option<&mut [u8]>,
) -> Result<usize, Scene3dKernelError> {
    let n = check_grid_dims(w, h)?;
    if cells_in.len() != n || out_cells.len() != n {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(ref b) = out_bounds_u32 {
        if b.len() < 6 {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    }
    let build_quads = (flags & LIFT3D_MASK_FLAG_BUILD_QUADS) != 0;
    if build_quads {
        if let Some(ref q) = out_quads {
            if q.len() != w.saturating_sub(1).saturating_mul(h.saturating_sub(1)) {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
        }
    }

    if (flags & LIFT3D_MASK_FLAG_FLOOD_BACKGROUND) != 0 {
        flood_background_into(cells_in, w, h, out_cells);
    } else {
        copy_slice_prefix(out_cells, cells_in);
    }
    if (flags & LIFT3D_MASK_FLAG_DESPECKLE) != 0 {
        let mut tmp = vec![0u8; n];
        erode4(out_cells, w, h, &mut tmp);
        dilate4(&tmp, w, h, out_cells);
        dilate4(out_cells, w, h, &mut tmp);
        erode4(&tmp, w, h, out_cells);
    }
    let has_keep = (flags & LIFT3D_MASK_FLAG_KEEP_LARGEST) != 0;
    let total_before = if has_keep {
        keep_largest_part(out_cells, w, h)
    } else {
        0
    };

    if let Some(bounds) = out_bounds_u32 {
        let (mut min_x, mut min_y, mut max_x, mut max_y, mut filled) =
            (w, h, 0usize, 0usize, 0usize);
        for y in 0..h {
            let row = y * w;
            for x in 0..w {
                let v = out_cells[row + x];
                if v == 0 {
                    continue;
                }
                filled += v as usize;
                if x < min_x {
                    min_x = x;
                }
                if x > max_x {
                    max_x = x;
                }
                if y < min_y {
                    min_y = y;
                }
                if y > max_y {
                    max_y = y;
                }
            }
        }
        bounds[0] = min_x as u32;
        bounds[1] = min_y as u32;
        bounds[2] = max_x as u32;
        bounds[3] = max_y as u32;
        bounds[4] = filled as u32;
        bounds[5] = (if has_keep { total_before } else { filled }) as u32;
    }

    Ok(if build_quads {
        out_quads.map_or(0, |q| build_quads_and_remove_pinches(out_cells, w, h, q))
    } else {
        0
    })
}
