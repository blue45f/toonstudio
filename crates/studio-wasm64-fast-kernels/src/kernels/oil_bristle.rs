use super::*;
/// 오일·수채 브러시 스탬프 외곽 누적 설정 파라미터.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OilBristleConfig {
    pub brush_r: u8,
    pub brush_g: u8,
    pub brush_b: u8,
    pub brush_a: u8,
    pub pickup_q8: u32,
    pub wetness_q8: u32,
    pub decay_q8: u32,
    pub hardness_q8: u32,
    pub bristle_count: u32,
}

/// 4. 오일·수채 브러시 스탬프 외곽 누적 블렌딩 루프.
///
/// - `canvas_rgba`: `width * height * 4` 제자리 누적 RGBA8 캔버스.
/// - `stamps`: 스탬프당 4개 `f32` (`[cx, cy, radius_px, pressure]`)로 패킹된 연속 스트로크 배열.
/// - 각 스탬프마다 브러시 저장조(색상 픽업)·습도 감쇠·강모 결 변조·Porter-Duff Source-Over 알파 합성을 수행한다.
/// - 반환값: 실제 합성된 픽셀 누적 횟수.
pub fn oil_bristle_stamp_accumulate_rgba(
    canvas_rgba: &mut [u8],
    width: u32,
    height: u32,
    stamps: &[f32],
    config: OilBristleConfig,
) -> Result<usize, FastKernelError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let expected_rgba = pixel_count
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if canvas_rgba.len() != expected_rgba || (stamps.len() & 3) != 0 {
        return Err(FastKernelError::BufferLengthMismatch);
    }

    let w = width as i32;
    let h = height as i32;
    let stamp_count = stamps.len() / 4;
    let pickup_q8 = config.pickup_q8.min(256) as i32;
    let decay_q8 = config.decay_q8.min(256) as i32;
    let hardness_q8 = config.hardness_q8.min(256) as i32;
    let bristle_count = config.bristle_count.clamp(1, 16) as i32;
    let brush_a = i32::from(config.brush_a);

    let mut load_r_q8 = i32::from(config.brush_r) << 8;
    let mut load_g_q8 = i32::from(config.brush_g) << 8;
    let mut load_b_q8 = i32::from(config.brush_b) << 8;
    let mut wet_q8 = config.wetness_q8.min(256) as i32;

    let mut prev_cx_q4: i32 = 0;
    let mut prev_cy_q4: i32 = 0;
    let mut has_prev = false;
    let mut total_blended: usize = 0;

    for s in 0..stamp_count {
        if wet_q8 <= 0 {
            break;
        }
        let base = s * 4;
        let cx_f = stamps[base];
        let cy_f = stamps[base + 1];
        let rad_f = stamps[base + 2];
        let pres_f = stamps[base + 3];
        if !cx_f.is_finite() || !cy_f.is_finite() || !rad_f.is_finite() || !pres_f.is_finite() {
            return Err(FastKernelError::InvalidParameter);
        }

        let cx_q4 = (cx_f * 16.0) as i32;
        let cy_q4 = (cy_f * 16.0) as i32;
        let radius_q4 = ((rad_f * 16.0) as i32).max(0);
        let pressure_q8 = ((pres_f * 256.0) as i32).clamp(0, 256);

        // 스트로크 진행 법선 벡터(정수 방향 코사인) 산출
        let (norm_x, norm_y) = if has_prev {
            let mv_x = cx_q4 - prev_cx_q4;
            let mv_y = cy_q4 - prev_cy_q4;
            let mag = mv_x.abs().max(mv_y.abs());
            if mag > 0 {
                ((-mv_y * 16) / mag, (mv_x * 16) / mag)
            } else {
                (16, 0)
            }
        } else {
            (16, 0)
        };
        prev_cx_q4 = cx_q4;
        prev_cy_q4 = cy_q4;
        has_prev = true;

        if radius_q4 <= 0 || pressure_q8 <= 0 || brush_a <= 0 {
            wet_q8 = (wet_q8 * decay_q8) >> 8;
            continue;
        }

        let r_sq_q8 = i64::from(radius_q4) * i64::from(radius_q4);
        let rad_px = (radius_q4 + 15) >> 4;
        let min_x = ((cx_q4 >> 4) - rad_px - 1).max(0);
        let max_x = ((cx_q4 >> 4) + rad_px + 1).min(w - 1);
        let min_y = ((cy_q4 >> 4) - rad_px - 1).max(0);
        let max_y = ((cy_q4 >> 4) + rad_px + 1).min(h - 1);

        if min_x > max_x || min_y > max_y {
            wet_q8 = (wet_q8 * decay_q8) >> 8;
            continue;
        }

        let src_r = (load_r_q8 >> 8).clamp(0, 255);
        let src_g = (load_g_q8 >> 8).clamp(0, 255);
        let src_b = (load_b_q8 >> 8).clamp(0, 255);
        let mix_w = (pickup_q8 * wet_q8) >> 8;
        let alpha_scale = brush_a * wet_q8;

        let mut sample_r: i64 = 0;
        let mut sample_g: i64 = 0;
        let mut sample_b: i64 = 0;
        let mut sample_w: i64 = 0;

        for py in min_y..=max_y {
            let dy_q4 = (py << 4) + 8 - cy_q4;
            let dy_sq = i64::from(dy_q4) * i64::from(dy_q4);
            if dy_sq >= r_sq_q8 {
                continue;
            }
            let row_off = (py as usize) * (w as usize);
            let dy_norm = dy_q4 * norm_y;

            for px in min_x..=max_x {
                let dx_q4 = (px << 4) + 8 - cx_q4;
                let dist_sq_q8 = i64::from(dx_q4) * i64::from(dx_q4) + dy_sq;
                if dist_sq_q8 >= r_sq_q8 {
                    continue;
                }

                let norm_sq_q8 = ((dist_sq_q8 * 256) / r_sq_q8) as i32;
                let falloff_q8 = 256 - norm_sq_q8;
                let soft_q8 = (falloff_q8 * falloff_q8) >> 8;
                let shaped_q8 = soft_q8 + (((falloff_q8 - soft_q8) * hardness_q8) >> 8);

                let cross = (dx_q4 * norm_x + dy_norm).abs();
                let wave = ((cross * bristle_count) >> 6) & 31;
                let tri = if wave < 16 { wave } else { 31 - wave };
                let bristle_q8 = 160 + tri * 6;

                let alpha_mid = (((shaped_q8 * bristle_q8) >> 8) * pressure_q8) >> 8;
                let alpha = ((alpha_mid * alpha_scale) >> 16).clamp(0, 255);
                if alpha <= 0 {
                    continue;
                }

                let off = (row_off + (px as usize)) * 4;
                let dst_r = i32::from(canvas_rgba[off]);
                let dst_g = i32::from(canvas_rgba[off + 1]);
                let dst_b = i32::from(canvas_rgba[off + 2]);
                let dst_a = i32::from(canvas_rgba[off + 3]);

                let (eff_r, eff_g, eff_b) = if dst_a > 0 {
                    let w_pick = (alpha * dst_a) >> 8;
                    if w_pick > 0 {
                        sample_r += i64::from(dst_r * w_pick);
                        sample_g += i64::from(dst_g * w_pick);
                        sample_b += i64::from(dst_b * w_pick);
                        sample_w += i64::from(w_pick);
                    }
                    (
                        (src_r + (((dst_r - src_r) * mix_w) >> 9)).clamp(0, 255),
                        (src_g + (((dst_g - src_g) * mix_w) >> 9)).clamp(0, 255),
                        (src_b + (((dst_b - src_b) * mix_w) >> 9)).clamp(0, 255),
                    )
                } else {
                    (src_r, src_g, src_b)
                };

                let inv_a = 255 - alpha;
                let out_a = (alpha + ((dst_a * inv_a + 127) / 255)).clamp(1, 255);
                let denom = out_a * 255;
                let half = denom >> 1;
                let src_w = alpha * 255;
                let dst_w = dst_a * inv_a;
                let out_r = ((eff_r * src_w + dst_r * dst_w + half) / denom).clamp(0, 255);
                let out_g = ((eff_g * src_w + dst_g * dst_w + half) / denom).clamp(0, 255);
                let out_b = ((eff_b * src_w + dst_b * dst_w + half) / denom).clamp(0, 255);

                canvas_rgba[off] = out_r as u8;
                canvas_rgba[off + 1] = out_g as u8;
                canvas_rgba[off + 2] = out_b as u8;
                canvas_rgba[off + 3] = out_a as u8;
                total_blended += 1;
            }
        }

        // 브러시 저장조 색상 픽업 갱신
        if sample_w > 0 && pickup_q8 > 0 {
            let avg_r_q8 = ((sample_r * 256) / sample_w) as i32;
            let avg_g_q8 = ((sample_g * 256) / sample_w) as i32;
            let avg_b_q8 = ((sample_b * 256) / sample_w) as i32;
            load_r_q8 += ((avg_r_q8 - load_r_q8) * mix_w) >> 8;
            load_g_q8 += ((avg_g_q8 - load_g_q8) * mix_w) >> 8;
            load_b_q8 += ((avg_b_q8 - load_b_q8) * mix_w) >> 8;
        }

        // 스탬프당 습도 감쇠
        wet_q8 = (wet_q8 * decay_q8) >> 8;
    }

    Ok(total_blended)
}
