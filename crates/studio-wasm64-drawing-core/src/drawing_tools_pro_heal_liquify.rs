//! 프로 드로잉 툴 — 복구·복제 도장, 리퀴파이 2D 변위 필드 역매핑, 유클리드 플러드 영역 스캔 커널.

use crate::drawing_tools_pro_kernel::{clamp01, f64_to_u8_clamped_ties_even};
use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch_result};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

/// 복구 브러시·복제 도장 dab 좌표(`[src_x, src_y, dest_x, dest_y]`).
#[derive(Debug, Clone, Copy)]
pub struct HealCloneDabSpec {
    pub src_x: f32,
    pub src_y: f32,
    pub dest_x: f32,
    pub dest_y: f32,
}

fn local_alpha_weighted_mean(
    rgba: &[u8],
    width: u32,
    height: u32,
    cx: f64,
    cy: f64,
    radius: f64,
) -> Option<[f64; 3]> {
    if !cx.is_finite() || !cy.is_finite() || radius <= 0.0 || width == 0 || height == 0 {
        return None;
    }
    let w_i = width as i64;
    let h_i = height as i64;
    let min_x = (cx - radius).floor().max(0.0) as i64;
    let max_x = ((cx + radius).ceil() as i64).min(w_i - 1);
    let min_y = (cy - radius).floor().max(0.0) as i64;
    let max_y = ((cy + radius).ceil() as i64).min(h_i - 1);
    if min_x > max_x || min_y > max_y {
        return None;
    }
    let r_sq = radius * radius;
    let w_u = width as usize;
    let (mut sr, mut sg, mut sb, mut sw) = (0.0_f64, 0.0_f64, 0.0_f64, 0.0_f64);
    for y in min_y..=max_y {
        for x in min_x..=max_x {
            let dx = x as f64 - cx;
            let dy = y as f64 - cy;
            if dx * dx + dy * dy > r_sq {
                continue;
            }
            let idx = (y as usize * w_u + x as usize) * 4;
            let wt = f64::from(rgba[idx + 3]);
            sr += f64::from(rgba[idx]) * wt;
            sg += f64::from(rgba[idx + 1]) * wt;
            sb += f64::from(rgba[idx + 2]) * wt;
            sw += wt;
        }
    }
    if sw <= 0.0 {
        None
    } else {
        Some([sr / sw, sg / sw, sb / sw])
    }
}

/// 복구 브러시(`heal_mode = true`) 또는 복제 도장(`heal_mode = false`) dab 목록을 적용한다.
#[allow(clippy::too_many_arguments)]
pub fn apply_heal_clone_dabs_rgba(
    src_rgba: &[u8],
    src_width: u32,
    src_height: u32,
    dst_rgba: &mut [u8],
    dst_width: u32,
    dst_height: u32,
    dabs: &[HealCloneDabSpec],
    radius_px: f32,
    hardness: f32,
    opacity: f32,
    heal_mode: bool,
    mean_from_src_for_dest: bool,
) -> Result<usize, DrawingCoreError> {
    let src_expected = checked_rgba_len(src_width, src_height)?;
    let dst_expected = checked_rgba_len(dst_width, dst_height)?;
    if src_rgba.len() != src_expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: src_expected,
            actual: src_rgba.len(),
        });
    }
    if dst_rgba.len() != dst_expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: dst_expected,
            actual: dst_rgba.len(),
        });
    }
    let r = if radius_px.is_finite() {
        f64::from(radius_px).max(0.0)
    } else {
        0.0
    };
    let op = clamp01(f64::from(opacity));
    if r <= 0.0 || op <= 0.0 || dabs.is_empty() {
        return Ok(0);
    }

    let mean_r = (r * 0.6).round().max(2.0);
    let shifts: Vec<[f64; 3]> = if heal_mode {
        dabs.iter()
            .map(|d| {
                let sm = local_alpha_weighted_mean(
                    src_rgba,
                    src_width,
                    src_height,
                    f64::from(d.src_x),
                    f64::from(d.src_y),
                    mean_r,
                );
                let dm =
                    if mean_from_src_for_dest && src_width == dst_width && src_height == dst_height
                    {
                        local_alpha_weighted_mean(
                            src_rgba,
                            src_width,
                            src_height,
                            f64::from(d.dest_x),
                            f64::from(d.dest_y),
                            mean_r,
                        )
                    } else {
                        local_alpha_weighted_mean(
                            dst_rgba,
                            dst_width,
                            dst_height,
                            f64::from(d.dest_x),
                            f64::from(d.dest_y),
                            mean_r,
                        )
                    };
                match (sm, dm) {
                    (Some(s), Some(t)) => [t[0] - s[0], t[1] - s[1], t[2] - s[2]],
                    _ => [0.0, 0.0, 0.0],
                }
            })
            .collect()
    } else {
        Vec::new()
    };

    let hard = clamp01(f64::from(hardness));
    let edge_start = r * hard;
    let span = (r - edge_start).max(1e-6);
    let r_ceil = r.ceil() as i64;
    let (sw_i, sh_i) = (src_width as i64, src_height as i64);
    let (dw_i, dh_i) = (dst_width as i64, dst_height as i64);
    let (sw_u, dw_u) = (src_width as usize, dst_width as usize);
    let mut stamped = 0usize;

    for (idx_d, dab) in dabs.iter().enumerate() {
        let (sx_c, sy_c, dx_c, dy_c) = (
            f64::from(dab.src_x),
            f64::from(dab.src_y),
            f64::from(dab.dest_x),
            f64::from(dab.dest_y),
        );
        if !sx_c.is_finite() || !sy_c.is_finite() || !dx_c.is_finite() || !dy_c.is_finite() {
            continue;
        }
        let shift = shifts.get(idx_d).copied().unwrap_or([0.0, 0.0, 0.0]);
        for oy in -r_ceil..=r_ceil {
            for ox in -r_ceil..=r_ceil {
                let dist = (ox as f64).hypot(oy as f64);
                if dist > r {
                    continue;
                }
                let alpha = if dist <= edge_start {
                    op
                } else {
                    op * (1.0 - (dist - edge_start) / span)
                };
                if alpha <= 0.0 {
                    continue;
                }
                let sx = (sx_c + ox as f64).round() as i64;
                let sy = (sy_c + oy as f64).round() as i64;
                let dx = (dx_c + ox as f64).round() as i64;
                let dy = (dy_c + oy as f64).round() as i64;
                if sx < 0 || sy < 0 || sx >= sw_i || sy >= sh_i {
                    continue;
                }
                if dx < 0 || dy < 0 || dx >= dw_i || dy >= dh_i {
                    continue;
                }
                let s_idx = (sy as usize * sw_u + sx as usize) * 4;
                let d_idx = (dy as usize * dw_u + dx as usize) * 4;
                for c in 0..3 {
                    let shifted = (f64::from(src_rgba[s_idx + c]) + shift[c]).clamp(0.0, 255.0);
                    let blended = f64::from(dst_rgba[d_idx + c]) * (1.0 - alpha) + shifted * alpha;
                    dst_rgba[d_idx + c] = f64_to_u8_clamped_ties_even(blended);
                }
                let blended_a = f64::from(dst_rgba[d_idx + 3]) * (1.0 - alpha)
                    + f64::from(src_rgba[s_idx + 3]) * alpha;
                dst_rgba[d_idx + 3] = f64_to_u8_clamped_ties_even(blended_a);
            }
        }
        stamped += 1;
    }

    Ok(stamped)
}

/// 리퀴파이 2D 변위 필드 역매핑 설정(전역 캔버스 및 ROI 좌표계 보존).
#[derive(Debug, Clone, Copy)]
pub struct LiquifyFieldApplySpec {
    pub field_origin_x: i32,
    pub field_origin_y: i32,
    pub field_width: u32,
    pub field_height: u32,
    pub region_origin_x: i32,
    pub region_origin_y: i32,
    pub canvas_width: u32,
    pub canvas_height: u32,
}

/// 누적된 리퀴파이 `(dx, dy)` 변위 필드를 양선형 역매핑으로 적용한다 (`studio-liquify.ts` `applyLiquifyDisplacement` 동치).
pub fn apply_liquify_displacement_field_rgba(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    buf_width: u32,
    buf_height: u32,
    dx_field: &[f32],
    dy_field: &[f32],
    spec: &LiquifyFieldApplySpec,
) -> Result<usize, DrawingCoreError> {
    let rgba_len = checked_rgba_len(buf_width, buf_height)?;
    if src_rgba.len() != rgba_len || dst_rgba.len() != rgba_len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: src_rgba.len().min(dst_rgba.len()),
        });
    }
    let cells = checked_pixel_count(spec.field_width, spec.field_height)?;
    if dx_field.len() < cells || dy_field.len() < cells {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: cells,
            actual: dx_field.len().min(dy_field.len()),
        });
    }
    if spec.canvas_width == 0 || spec.canvas_height == 0 {
        return Err(DrawingCoreError::InvalidDimensions {
            width: spec.canvas_width,
            height: spec.canvas_height,
        });
    }

    let cw_max = (spec.canvas_width - 1) as f64;
    let ch_max = (spec.canvas_height - 1) as f64;
    let bw_i = buf_width as i64;
    let bh_i = buf_height as i64;
    let bw_u = buf_width as usize;
    let fw_u = spec.field_width as usize;
    let reg_ox = i64::from(spec.region_origin_x);
    let reg_oy = i64::from(spec.region_origin_y);
    let reg_end_x = reg_ox + bw_i;
    let reg_end_y = reg_oy + bh_i;
    let cw_i = i64::from(spec.canvas_width);
    let ch_i = i64::from(spec.canvas_height);
    let mut modified = 0usize;

    for ly in 0..spec.field_height as usize {
        let y = i64::from(spec.field_origin_y) + ly as i64;
        if y < 0 || y >= ch_i || y < reg_oy || y >= reg_end_y {
            continue;
        }
        let row_off = ly * fw_u;
        for lx in 0..fw_u {
            let x = i64::from(spec.field_origin_x) + lx as i64;
            if x < 0 || x >= cw_i || x < reg_ox || x >= reg_end_x {
                continue;
            }
            let idx = row_off + lx;
            let ddx = f64::from(dx_field[idx]);
            let ddy = f64::from(dy_field[idx]);
            if !ddx.is_finite() || !ddy.is_finite() || (ddx == 0.0 && ddy == 0.0) {
                continue;
            }
            let sx = (x as f64 - ddx).clamp(0.0, cw_max);
            let sy = (y as f64 - ddy).clamp(0.0, ch_max);
            let gx0 = sx.floor() as i64;
            let gy0 = sy.floor() as i64;
            let gx1 = (gx0 + 1).min(cw_i - 1);
            let gy1 = (gy0 + 1).min(ch_i - 1);
            let tx = sx - gx0 as f64;
            let ty = sy - gy0 as f64;

            let x0 = (gx0 - reg_ox).clamp(0, bw_i - 1) as usize;
            let y0 = (gy0 - reg_oy).clamp(0, bh_i - 1) as usize;
            let x1 = (gx1 - reg_ox).clamp(0, bw_i - 1) as usize;
            let y1 = (gy1 - reg_oy).clamp(0, bh_i - 1) as usize;

            let i00 = (y0 * bw_u + x0) * 4;
            let i10 = (y0 * bw_u + x1) * 4;
            let i01 = (y1 * bw_u + x0) * 4;
            let i11 = (y1 * bw_u + x1) * 4;
            let dst_idx = ((y - reg_oy) as usize * bw_u + (x - reg_ox) as usize) * 4;

            for c in 0..4 {
                let p00 = f64::from(src_rgba[i00 + c]);
                let p10 = f64::from(src_rgba[i10 + c]);
                let p01 = f64::from(src_rgba[i01 + c]);
                let p11 = f64::from(src_rgba[i11 + c]);
                let top = p00 + (p10 - p00) * tx;
                let bot = p01 + (p11 - p01) * tx;
                dst_rgba[dst_idx + c] = f64_to_u8_clamped_ties_even(top + (bot - top) * ty);
            }
            modified += 1;
        }
    }

    Ok(modified)
}

/// `studio-flood-fill.ts` `scanFloodRegionMask`와 비트 단위 동일한 유클리드 4연결 영역 스캔(`0`/`1` 마스크 출력).
pub fn scan_flood_region_mask_euclidean(
    rgba: &[u8],
    width: u32,
    height: u32,
    start_x: u32,
    start_y: u32,
    tolerance: u32,
    out_mask: &mut [u8],
) -> Result<usize, DrawingCoreError> {
    let pixels = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if rgba.len() != rgba_len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: rgba.len(),
        });
    }
    if out_mask.len() != pixels {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: pixels,
            actual: out_mask.len(),
        });
    }
    if start_x >= width || start_y >= height {
        return Err(DrawingCoreError::InvalidParameter {
            name: "seed_out_of_bounds",
        });
    }

    out_mask.fill(0);
    let w_u = width as usize;
    let h_u = height as usize;
    let start_pos = start_y as usize * w_u + start_x as usize;
    let s_idx = start_pos * 4;
    let sr = i64::from(rgba[s_idx]);
    let sg = i64::from(rgba[s_idx + 1]);
    let sb = i64::from(rgba[s_idx + 2]);
    let sa = i64::from(rgba[s_idx + 3]);
    let tol = i64::from(tolerance.min(255));
    let tol2 = tol * tol * 3;

    let matched_count = with_kernel_scratch_result(|pool| {
        let visited = ensure_aligned_slice(&mut pool.u8_a, pixels, true);
        let stack = &mut pool.u32_a;
        stack.clear();
        let cap_hint = w_u.saturating_add(h_u).saturating_mul(2);
        if stack.capacity() < cap_hint {
            stack.reserve(cap_hint - stack.capacity());
        }
        visited[start_pos] = 1;
        stack.push(start_pos as u32);
        let mut count = 0usize;

        while let Some(pos_u32) = stack.pop() {
            let pos = pos_u32 as usize;
            let idx = pos * 4;
            let dr = i64::from(rgba[idx]) - sr;
            let dg = i64::from(rgba[idx + 1]) - sg;
            let db = i64::from(rgba[idx + 2]) - sb;
            let da = i64::from(rgba[idx + 3]) - sa;
            if dr * dr + dg * dg + db * db + da * da > tol2 {
                continue;
            }
            out_mask[pos] = 1;
            count += 1;
            let px = pos % w_u;
            let py = pos / w_u;
            if px > 0 && visited[pos - 1] == 0 {
                visited[pos - 1] = 1;
                stack.push((pos - 1) as u32);
            }
            if px + 1 < w_u && visited[pos + 1] == 0 {
                visited[pos + 1] = 1;
                stack.push((pos + 1) as u32);
            }
            if py > 0 && visited[pos - w_u] == 0 {
                visited[pos - w_u] = 1;
                stack.push((pos - w_u) as u32);
            }
            if py + 1 < h_u && visited[pos + w_u] == 0 {
                visited[pos + w_u] = 1;
                stack.push((pos + w_u) as u32);
            }
        }
        count
    });

    Ok(matched_count)
}
