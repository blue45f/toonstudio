#![forbid(unsafe_code)]
//! 자동 채색 힌트용 연결 요소 라벨링 및 요약 레코드 추출 커널.
//!
//! - `studio-auto-color-hints.ts`의 `isBoundaryInk`(Rec.709 근사 루미넌스 + 알파 가중) 및
//!   좌상→우하 발견 순서 BFS(4연결 / 8연결)와 100% 동일한 라벨·요약을 생성한다.
//! - 경계 픽셀 라벨은 `0xFFFF_FFFF`, 컴포넌트 라벨은 `1..=N`으로 기록한다.

use alloc::vec::Vec;

use crate::scratch_pool::with_workflow_scratch_result;
use crate::simd_ops::label_boundary_pixels_dispatch;

pub const BOUNDARY_LABEL: u32 = 0xFFFF_FFFF;
pub const COMPONENT_SUMMARY_STRIDE: usize = 9;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkflowKernelError {
    InvalidDimensions,
    InvalidParameter,
    BufferLengthMismatch,
    ComponentBudgetExceeded,
    AllocationFailed,
}

#[inline(always)]
fn div255_round_u16(x: u16) -> u16 {
    let t = x + 128;
    (t + (t >> 8)) >> 8
}

/// JS `Math.round(((255 - lum) * alpha) / 255) >= threshold`와 비트 단위 일치하는 경계 잉크 판정.
#[inline(always)]
pub fn is_boundary_ink_pixel(r: u8, g: u8, b: u8, a: u8, threshold: u32) -> bool {
    let lum = (54 * u32::from(r) + 183 * u32::from(g) + 19 * u32::from(b) + 128) >> 8;
    let ink_strength = div255_round_u16(((255 - lum) * u32::from(a)) as u16);
    u32::from(ink_strength) >= threshold
}

#[inline]
fn push_neighbor(
    pos: usize,
    label: u32,
    out_labels: &mut [u32],
    queue: &mut Vec<u32>,
) -> Result<(), WorkflowKernelError> {
    if out_labels[pos] != 0 {
        return Ok(());
    }
    out_labels[pos] = label;
    queue
        .try_reserve(1)
        .map_err(|_| WorkflowKernelError::AllocationFailed)?;
    queue.push(pos as u32);
    Ok(())
}

/// RGBA8 이미지에서 경계 잉크를 분리하고 연결 요소 라벨(`out_labels`) 및
/// 컴포넌트별 9-요소 요약 레코드(`out_summaries`: `[area, minX, minY, maxX, maxY, repX, repY, edgeFlag, transparentArea]`)를 계산한다.
#[allow(clippy::too_many_arguments)]
pub fn label_auto_color_regions(
    rgba: &[u8],
    width: u32,
    height: u32,
    boundary_ink_threshold: u32,
    transparent_alpha_threshold: u32,
    connectivity: u32,
    max_components: u32,
    out_labels: &mut [u32],
    out_summaries: &mut [u32],
) -> Result<(usize, u32), WorkflowKernelError> {
    if width == 0 || height == 0 {
        return Err(WorkflowKernelError::InvalidDimensions);
    }
    if !(1..=255).contains(&boundary_ink_threshold)
        || transparent_alpha_threshold > 255
        || (connectivity != 4 && connectivity != 8)
        || max_components == 0
    {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    let w = width as usize;
    let h = height as usize;
    let pixel_count = w
        .checked_mul(h)
        .filter(|&n| n <= u32::MAX as usize)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    let rgba_len = pixel_count
        .checked_mul(4)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    let summary_cap = (max_components as usize).min(pixel_count);
    let required_summaries = summary_cap
        .checked_mul(COMPONENT_SUMMARY_STRIDE)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;

    if rgba.len() != rgba_len
        || out_labels.len() != pixel_count
        || out_summaries.len() < required_summaries
    {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }

    let boundary_count = label_boundary_pixels_dispatch(
        rgba,
        pixel_count,
        boundary_ink_threshold,
        out_labels,
    );

    let eight_conn = connectivity == 8;
    let max_comp_usize = max_components as usize;

    let component_count = with_workflow_scratch_result(|pool| {
        let queue = &mut pool.queue_u32;
        let mut component_count = 0usize;

        for start in 0..pixel_count {
            if out_labels[start] != 0 {
                continue;
            }
            if component_count >= max_comp_usize {
                return Err(WorkflowKernelError::ComponentBudgetExceeded);
            }

            let label = (component_count + 1) as u32;
            queue.clear();
            out_labels[start] = label;
            queue
                .try_reserve(1)
                .map_err(|_| WorkflowKernelError::AllocationFailed)?;
            queue.push(start as u32);

            let mut head = 0usize;
            let mut area = 0u32;
            let mut transparent_area = 0u32;
            let mut min_x = width;
            let mut min_y = height;
            let mut max_x = 0u32;
            let mut max_y = 0u32;
            let mut edge_flag = 0u32;

            while head < queue.len() {
                let pos = queue[head] as usize;
                head += 1;
                let x = (pos % w) as u32;
                let y = (pos / w) as u32;

                area += 1;
                if u32::from(rgba[pos * 4 + 3]) <= transparent_alpha_threshold {
                    transparent_area += 1;
                }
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
                if x == 0 || x + 1 == width || y == 0 || y + 1 == height {
                    edge_flag = 1;
                }

                if x > 0 {
                    push_neighbor(pos - 1, label, out_labels, queue)?;
                }
                if x + 1 < width {
                    push_neighbor(pos + 1, label, out_labels, queue)?;
                }
                if y > 0 {
                    push_neighbor(pos - w, label, out_labels, queue)?;
                }
                if y + 1 < height {
                    push_neighbor(pos + w, label, out_labels, queue)?;
                }
                if eight_conn {
                    if x > 0 && y > 0 {
                        push_neighbor(pos - w - 1, label, out_labels, queue)?;
                    }
                    if x + 1 < width && y > 0 {
                        push_neighbor(pos - w + 1, label, out_labels, queue)?;
                    }
                    if x > 0 && y + 1 < height {
                        push_neighbor(pos + w - 1, label, out_labels, queue)?;
                    }
                    if x + 1 < width && y + 1 < height {
                        push_neighbor(pos + w + 1, label, out_labels, queue)?;
                    }
                }
            }

            let rep_x = (start % w) as u32;
            let rep_y = (start / w) as u32;
            let base = component_count * COMPONENT_SUMMARY_STRIDE;
            out_summaries[base] = area;
            out_summaries[base + 1] = min_x;
            out_summaries[base + 2] = min_y;
            out_summaries[base + 3] = max_x;
            out_summaries[base + 4] = max_y;
            out_summaries[base + 5] = rep_x;
            out_summaries[base + 6] = rep_y;
            out_summaries[base + 7] = edge_flag;
            out_summaries[base + 8] = transparent_area;
            component_count += 1;
        }
        Ok(component_count)
    })?;

    Ok((component_count, boundary_count))
}
