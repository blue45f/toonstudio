#![forbid(unsafe_code)]
//! 컷 감지용 단일 패스 다운샘플 잉크 마스크 및 행/열 투영 프로파일 계산 커널.
//!
//! `panel-detect-raster.ts`의 `buildInkMask` 및 `panel-detect-profile.ts`의 `rowInkCounts`/`colInkCounts`와
//! 동일한 임계·블록 다운샘플 규칙(`alpha > 16`, 블록 내 10% 이상)을 단일 패스로 수행한다.

use crate::auto_color_regions::WorkflowKernelError;
use crate::simd_ops::panel_ink_s1_transparent_row_dispatch;

pub const PANEL_TRANSPARENT_ALPHA: u8 = 16;

#[derive(Clone, Copy)]
struct GutterRule {
    mode: u32,
    r: u32,
    g: u32,
    b: u32,
    tolerance: u32,
}

impl GutterRule {
    /// `mode == 0`: 투명/없음 여백 (`alpha > 16` 이면 잉크)
    /// `mode == 1`: 색상 여백 (`alpha > 16` 이고 RGB 채널 중 하나라도 `tolerance` 초과 차이)
    #[inline(always)]
    fn is_pixel_ink(self, rgba: &[u8], off: usize) -> bool {
        if rgba[off + 3] <= PANEL_TRANSPARENT_ALPHA {
            return false;
        }
        if self.mode == 0 {
            return true;
        }
        u32::from(rgba[off]).abs_diff(self.r) > self.tolerance
            || u32::from(rgba[off + 1]).abs_diff(self.g) > self.tolerance
            || u32::from(rgba[off + 2]).abs_diff(self.b) > self.tolerance
    }
}

/// 단일 패스로 다운샘플 잉크 마스크(`analysisW × analysisH`), 행별 잉크 수(`out_row_counts`),
/// 열별 잉크 수(`out_col_counts`)를 계산하고 전체 잉크 블록 수를 반환한다.
#[allow(clippy::too_many_arguments)]
pub fn panel_ink_projection(
    rgba: &[u8],
    width: u32,
    height: u32,
    step: u32,
    gutter_mode: u32,
    gutter_r: u32,
    gutter_g: u32,
    gutter_b: u32,
    tolerance: u32,
    out_mask: &mut [u8],
    mut out_row_counts: Option<&mut [u32]>,
    mut out_col_counts: Option<&mut [u32]>,
) -> Result<usize, WorkflowKernelError> {
    if width == 0 || height == 0 || step == 0 {
        return Err(WorkflowKernelError::InvalidDimensions);
    }
    if gutter_mode > 1 || gutter_r > 255 || gutter_g > 255 || gutter_b > 255 || tolerance > 255 {
        return Err(WorkflowKernelError::InvalidParameter);
    }

    let w = width as usize;
    let h = height as usize;
    let s = step as usize;
    let pixel_count = w
        .checked_mul(h)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    let rgba_len = pixel_count
        .checked_mul(4)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    let analysis_w = w.div_ceil(s);
    let analysis_h = h.div_ceil(s);
    let mask_len = analysis_w
        .checked_mul(analysis_h)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;

    if rgba.len() != rgba_len || out_mask.len() != mask_len {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    if let Some(ref rows) = out_row_counts {
        if rows.len() < analysis_h {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
    }
    if let Some(ref cols) = out_col_counts {
        if cols.len() < analysis_w {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
        // 열 카운트는 행 순회 중 누적되므로 시작 전에 초기화한다.
    }
    if let Some(cols) = out_col_counts.as_deref_mut() {
        cols[..analysis_w].fill(0);
    }

    let rule = GutterRule {
        mode: gutter_mode,
        r: gutter_r,
        g: gutter_g,
        b: gutter_b,
        tolerance,
    };
    let mut total_ink = 0usize;

    if s == 1 {
        for y in 0..h {
            let row_off = y * w;
            let row_ink = if rule.mode == 0 {
                panel_ink_s1_transparent_row_dispatch(
                    &rgba[row_off * 4..(row_off + w) * 4],
                    w,
                    &mut out_mask[row_off..row_off + w],
                    out_col_counts.as_deref_mut(),
                )
            } else {
                let mut acc = 0u32;
                for x in 0..w {
                    let p = (row_off + x) * 4;
                    if rule.is_pixel_ink(rgba, p) {
                        out_mask[row_off + x] = 1;
                        acc += 1;
                        if let Some(cols) = out_col_counts.as_deref_mut() {
                            cols[x] += 1;
                        }
                    } else {
                        out_mask[row_off + x] = 0;
                    }
                }
                acc
            };
            total_ink += row_ink as usize;
            if let Some(rows) = out_row_counts.as_deref_mut() {
                rows[y] = row_ink;
            }
        }
        return Ok(total_ink);
    }

    for ay in 0..analysis_h {
        let y0 = ay * s;
        let y1 = h.min(y0 + s);
        let mask_row_off = ay * analysis_w;
        let mut row_ink = 0u32;

        for ax in 0..analysis_w {
            let x0 = ax * s;
            let x1 = w.min(x0 + s);
            let mut ink = 0usize;
            for y in y0..y1 {
                let mut p = (y * w + x0) * 4;
                for _x in x0..x1 {
                    if rule.is_pixel_ink(rgba, p) {
                        ink += 1;
                    }
                    p += 4;
                }
            }
            let total = (y1 - y0) * (x1 - x0);
            let threshold = total.div_ceil(10).max(1);
            let bit = u8::from(ink >= threshold);
            out_mask[mask_row_off + ax] = bit;
            if bit != 0 {
                row_ink += 1;
                total_ink += 1;
                if let Some(cols) = out_col_counts.as_deref_mut() {
                    cols[ax] += 1;
                }
            }
        }
        if let Some(rows) = out_row_counts.as_deref_mut() {
            rows[ay] = row_ink;
        }
    }

    Ok(total_ink)
}
