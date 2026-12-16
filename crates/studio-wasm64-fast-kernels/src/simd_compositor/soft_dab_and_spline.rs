use super::*;
#[inline]
fn floor_i32_fast(v: f32) -> i32 {
    let i = v as i32;
    if (i as f32) > v {
        i.saturating_sub(1)
    } else {
        i
    }
}

#[inline]
fn ceil_i32_fast(v: f32) -> i32 {
    let i = v as i32;
    if (i as f32) < v {
        i.saturating_add(1)
    } else {
        i
    }
}

#[inline]
fn sqrt_f32_no_std(v: f32) -> f32 {
    if v <= 0.0 {
        return 0.0;
    }
    #[cfg(target_arch = "wasm32")]
    {
        #[cfg(target_feature = "simd128")]
        {
            use core::arch::wasm32::*;
            f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(v)))
        }
        #[cfg(not(target_feature = "simd128"))]
        {
            let mut x = v * 0.5 + 0.5;
            for _ in 0..6 {
                x = 0.5 * (x + v / x);
            }
            x
        }
    }
    #[cfg(target_arch = "wasm64")]
    {
        #[cfg(target_feature = "simd128")]
        {
            use core::arch::wasm64::*;
            f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(v)))
        }
        #[cfg(not(target_feature = "simd128"))]
        {
            let mut x = v * 0.5 + 0.5;
            for _ in 0..6 {
                x = 0.5 * (x + v / x);
            }
            x
        }
    }
    #[cfg(not(any(target_arch = "wasm32", target_arch = "wasm64")))]
    {
        v.sqrt()
    }
}

/// 2. Zero-GC 방사형 소프트 브러시 스탬프 알파 합성기 (프리멀티플라이드 RGBA8).
///
/// 행별 정확한 원 현(chord) 클리핑으로 코너 빈 픽셀 계산을 생략하고,
/// 4픽셀 단위 스팬에서 고정소수점 Source-Over 합성을 힙 할당 없이 수행한다.
#[allow(clippy::too_many_arguments)]
pub fn stamp_soft_dab_rgba_simd(
    canvas_rgba: &mut [u8],
    width: u32,
    height: u32,
    cx: f32,
    cy: f32,
    radius_px: f32,
    hardness: f32,
    rgba: [u8; 4],
) -> Result<usize, FastKernelError> {
    if width == 0 || height == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|p| p.checked_mul(4))
        .ok_or(FastKernelError::InvalidDimensions)?;
    if canvas_rgba.len() != expected {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !cx.is_finite() || !cy.is_finite() || !radius_px.is_finite() || !hardness.is_finite() {
        return Err(FastKernelError::InvalidParameter);
    }
    if radius_px <= 0.0 || rgba[3] == 0 {
        return Ok(0);
    }

    let w = width as i32;
    let h = height as i32;
    let min_y = floor_i32_fast(cy - radius_px).max(0);
    let max_y = ceil_i32_fast(cy + radius_px).min(h - 1);
    if min_y > max_y {
        return Ok(0);
    }

    let hard = hardness.clamp(0.0, 1.0);
    let r_sq = radius_px * radius_px;
    let inv_r_sq = 1.0 / r_sq;
    let src_r = u16::from(rgba[0]);
    let src_g = u16::from(rgba[1]);
    let src_b = u16::from(rgba[2]);
    let src_a_f = f32::from(rgba[3]);

    let mut stamped = 0usize;
    let mut row_src_scratch = [0u8; 4 * 4];

    for py in min_y..=max_y {
        let dy = (py as f32) + 0.5 - cy;
        let dy_sq = dy * dy;
        let rem_sq = r_sq - dy_sq;
        if rem_sq <= 0.0 {
            continue;
        }
        let max_dx = sqrt_f32_no_std(rem_sq);
        let min_x = floor_i32_fast(cx - max_dx).max(0);
        let max_x = ceil_i32_fast(cx + max_dx).min(w - 1);
        if min_x > max_x {
            continue;
        }

        let row_base = (py as usize) * (width as usize) * 4;
        let mut px = min_x;
        while px + 3 <= max_x {
            let mut any_nz = false;
            for lane in 0..4 {
                let dx = ((px + lane as i32) as f32) + 0.5 - cx;
                let dist_sq = dx * dx + dy_sq;
                let off = lane * 4;
                if dist_sq >= r_sq {
                    row_src_scratch[off] = 0;
                    row_src_scratch[off + 1] = 0;
                    row_src_scratch[off + 2] = 0;
                    row_src_scratch[off + 3] = 0;
                    continue;
                }
                let falloff = 1.0 - dist_sq * inv_r_sq;
                let soft = falloff * falloff;
                let shaped = soft + (falloff - soft) * hard;
                let alpha = ((shaped * src_a_f + 0.5) as i32).clamp(0, 255) as u16;
                if alpha == 0 {
                    row_src_scratch[off] = 0;
                    row_src_scratch[off + 1] = 0;
                    row_src_scratch[off + 2] = 0;
                    row_src_scratch[off + 3] = 0;
                    continue;
                }
                any_nz = true;
                stamped += 1;
                row_src_scratch[off] = div255_round_u16(src_r * alpha) as u8;
                row_src_scratch[off + 1] = div255_round_u16(src_g * alpha) as u8;
                row_src_scratch[off + 2] = div255_round_u16(src_b * alpha) as u8;
                row_src_scratch[off + 3] = alpha as u8;
            }
            if any_nz {
                let dst_off = row_base + (px as usize) * 4;
                simd_backend::composite_rgba_premul_dispatch(
                    &mut canvas_rgba[dst_off..dst_off + 16],
                    &row_src_scratch,
                    FastBlendMode::Normal,
                    255,
                );
            }
            px += 4;
        }
        while px <= max_x {
            let dx = (px as f32) + 0.5 - cx;
            let dist_sq = dx * dx + dy_sq;
            if dist_sq < r_sq {
                let falloff = 1.0 - dist_sq * inv_r_sq;
                let soft = falloff * falloff;
                let shaped = soft + (falloff - soft) * hard;
                let alpha = ((shaped * src_a_f + 0.5) as i32).clamp(0, 255) as u16;
                if alpha > 0 {
                    let s_px = [
                        div255_round_u16(src_r * alpha) as u8,
                        div255_round_u16(src_g * alpha) as u8,
                        div255_round_u16(src_b * alpha) as u8,
                        alpha as u8,
                    ];
                    let dst_off = row_base + (px as usize) * 4;
                    let mut d_px = [
                        canvas_rgba[dst_off],
                        canvas_rgba[dst_off + 1],
                        canvas_rgba[dst_off + 2],
                        canvas_rgba[dst_off + 3],
                    ];
                    composite_pixel_premul_scalar(&mut d_px, s_px, FastBlendMode::Normal, 255);
                    canvas_rgba[dst_off..dst_off + 4].copy_from_slice(&d_px);
                    stamped += 1;
                }
            }
            px += 1;
        }
    }

    Ok(stamped)
}

/// 3. Zero-GC 4-와이드 SIMD Catmull-Rom 2D 스트로크 스플라인 배치 보간기.
///
/// - `control_xy`: `[x0, y0, x1, y1, ...]` 평탄 제어점 슬라이스 (`>= 2`점, 짝수 길이).
/// - `steps_per_segment`: 세그먼트당 보간 스텝 수 (`>= 1`).
/// - `out_xy`: 호출자 소유 출력 슬라이스 (최소 `((point_count - 1) * steps_per_segment + 1) * 2` 길이).
/// - 반환값: 기록된 출력 점 개수.
pub fn eval_catmull_rom_batch_simd(
    control_xy: &[f32],
    steps_per_segment: u32,
    out_xy: &mut [f32],
) -> Result<usize, FastKernelError> {
    if (control_xy.len() & 1) != 0 || steps_per_segment == 0 {
        return Err(FastKernelError::InvalidParameter);
    }
    let point_count = control_xy.len() / 2;
    if point_count < 2 {
        return Err(FastKernelError::InvalidDimensions);
    }
    let steps = steps_per_segment as usize;
    let total_points = (point_count - 1)
        .checked_mul(steps)
        .and_then(|n| n.checked_add(1))
        .ok_or(FastKernelError::InvalidDimensions)?;
    let required_f32 = total_points
        .checked_mul(2)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if out_xy.len() < required_f32 {
        return Err(FastKernelError::BufferLengthMismatch);
    }

    let inv_steps = 1.0_f32 / (steps as f32);
    let mut write_pt = 0usize;

    for seg in 0..(point_count - 1) {
        let i0 = seg.saturating_sub(1) * 2;
        let i1 = seg * 2;
        let i2 = (seg + 1) * 2;
        let i3 = (seg + 2).min(point_count - 1) * 2;

        let (p0x, p0y) = (control_xy[i0], control_xy[i0 + 1]);
        let (p1x, p1y) = (control_xy[i1], control_xy[i1 + 1]);
        let (p2x, p2y) = (control_xy[i2], control_xy[i2 + 1]);
        let (p3x, p3y) = (control_xy[i3], control_xy[i3 + 1]);

        let c0x = 2.0 * p1x;
        let c1x = -p0x + p2x;
        let c2x = 2.0 * p0x - 5.0 * p1x + 4.0 * p2x - p3x;
        let c3x = -p0x + 3.0 * p1x - 3.0 * p2x + p3x;

        let c0y = 2.0 * p1y;
        let c1y = -p0y + p2y;
        let c2y = 2.0 * p0y - 5.0 * p1y + 4.0 * p2y - p3y;
        let c3y = -p0y + 3.0 * p1y - 3.0 * p2y + p3y;

        let mut s = 0usize;
        let mut block = [0.0_f32; 8];
        while s + 4 <= steps {
            let t_vals = [
                (s as f32) * inv_steps,
                ((s + 1) as f32) * inv_steps,
                ((s + 2) as f32) * inv_steps,
                ((s + 3) as f32) * inv_steps,
            ];
            simd_backend::eval_catmull_rom_segment_4x(
                c0x, c1x, c2x, c3x, c0y, c1y, c2y, c3y, t_vals, &mut block,
            );
            let out_off = write_pt * 2;
            out_xy[out_off..out_off + 8].copy_from_slice(&block);
            write_pt += 4;
            s += 4;
        }
        while s < steps {
            let t = (s as f32) * inv_steps;
            let out_off = write_pt * 2;
            out_xy[out_off] = 0.5 * (c0x + t * (c1x + t * (c2x + t * c3x)));
            out_xy[out_off + 1] = 0.5 * (c0y + t * (c1y + t * (c2y + t * c3y)));
            write_pt += 1;
            s += 1;
        }
    }

    // 마지막 끝점 정확 기록
    let last_in = (point_count - 1) * 2;
    let last_out = write_pt * 2;
    out_xy[last_out] = control_xy[last_in];
    out_xy[last_out + 1] = control_xy[last_in + 1];
    Ok(write_pt + 1)
}

#[cfg(test)]
mod tests {
    use super::*;
    const CASES: [f32; 14] = [
        f32::NAN,
        f32::NEG_INFINITY,
        f32::INFINITY,
        f32::MAX,
        f32::MIN,
        i32::MIN as f32,
        i32::MAX as f32,
        -1.9,
        -1.,
        -0.01,
        0.,
        0.01,
        1.,
        1.9,
    ];
    #[test]
    fn floor_i32_fast_clamps() {
        for v in CASES {
            assert_eq!(floor_i32_fast(v), v.floor() as i32);
        }
    }
    #[test]
    fn ceil_i32_fast_clamps() {
        for v in CASES {
            assert_eq!(ceil_i32_fast(v), v.ceil() as i32);
        }
    }
}
