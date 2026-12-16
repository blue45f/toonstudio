//! 프로덕션 선택 영역 · 올가미 스캔라인 채우기 · Color-to-Alpha · Alpha-Lock 안전 Rust 커널.
//!
//! - `studio-color-range.ts`, `studio-lasso-fill.ts`, `studio-color-to-alpha.ts`,
//!   `studio-alpha-lock.ts`의 핵심 픽셀/기하 연산을 `#![deny(unsafe_code)]` 안전 Rust로 구현한다.

use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

#[inline]
fn clamp_u8_ties_even(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        return 0;
    }
    if v >= 255.0 {
        return 255;
    }
    let f = v.floor();
    let diff = v - f;
    let base = f as u8;
    if diff > 0.5 {
        base + 1
    } else if diff < 0.5 {
        base
    } else if !base.is_multiple_of(2) {
        base + 1
    } else {
        base
    }
}

#[inline]
fn js_math_round_u8(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        return 0;
    }
    if v >= 255.0 {
        return 255;
    }
    (v + 0.5).floor() as u8
}

/// Redmean 지각 색차 기반 색상 범위 마스크 생성 (`studio-color-range.ts` 0-diff 호환).
#[allow(clippy::too_many_arguments)]
pub fn build_color_range_mask_redmean(
    rgba: &[u8],
    width: u32,
    height: u32,
    sample_r: f32,
    sample_g: f32,
    sample_b: f32,
    fuzziness: f32,
    invert: bool,
    anti_alias: bool,
    out_mask: &mut [u8],
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if rgba.len() < rgba_len || out_mask.len() < pixel_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: pixel_count,
            actual: out_mask.len(),
        });
    }
    let sr = f64::from(sample_r).clamp(0.0, 255.0);
    let sg = f64::from(sample_g).clamp(0.0, 255.0);
    let sb = f64::from(sample_b).clamp(0.0, 255.0);
    let fuzz = if fuzziness.is_finite() {
        f64::from(fuzziness).clamp(0.0, 200.0)
    } else {
        40.0
    };

    let mut nonzero = 0usize;
    for (p, mask_px) in out_mask[..pixel_count].iter_mut().enumerate() {
        let i = p * 4;
        let r = f64::from(rgba[i]);
        let g = f64::from(rgba[i + 1]);
        let b = f64::from(rgba[i + 2]);
        let a = f64::from(rgba[i + 3]) / 255.0;

        let rbar = (r + sr) * 0.5;
        let dr = r - sr;
        let dg = g - sg;
        let db = b - sb;
        let dist = ((2.0 + rbar / 256.0) * dr * dr
            + 4.0 * dg * dg
            + (2.0 + (255.0 - rbar) / 256.0) * db * db)
            .sqrt()
            / 3.0;

        let mut cov = if fuzz <= 0.0 {
            if dist == 0.0 {
                1.0
            } else {
                0.0
            }
        } else {
            let inner = fuzz * 0.5;
            if dist <= inner {
                1.0
            } else if dist >= fuzz {
                0.0
            } else {
                (fuzz - dist) / (fuzz - inner)
            }
        };
        cov *= a;
        if invert {
            cov = 1.0 - cov;
        }
        let m = if anti_alias {
            js_math_round_u8(cov * 255.0)
        } else if cov >= 0.5 {
            255
        } else {
            0
        };
        *mask_px = m;
        if m > 0 {
            nonzero += 1;
        }
    }
    Ok(nonzero)
}

/// 올가미 다각형 스캔라인 채움 마스크 래스터화 (`studio-lasso-fill.ts` `even-odd` / `non-zero` 0-diff 호환).
/// 반환값: `[covered_pixels, min_x, min_y, max_x, max_y]`.
pub fn rasterize_lasso_polygon_mask(
    points_xy: &[f32],
    width: u32,
    height: u32,
    fill_rule_nonzero: bool,
    out_mask: &mut [u8],
) -> Result<[i32; 5], DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    if out_mask.len() < pixel_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: pixel_count,
            actual: out_mask.len(),
        });
    }
    out_mask[..pixel_count].fill(0);
    let n = points_xy.len() / 2;
    if n < 3 {
        return Ok([0, 0, 0, -1, -1]);
    }

    let mut poly_min_y = f64::INFINITY;
    let mut poly_max_y = f64::NEG_INFINITY;
    for i in 0..n {
        let py = f64::from(points_xy[i * 2 + 1]);
        if !py.is_finite() || !points_xy[i * 2].is_finite() {
            return Err(DrawingCoreError::InvalidParameter { name: "points_xy" });
        }
        poly_min_y = poly_min_y.min(py);
        poly_max_y = poly_max_y.max(py);
    }

    let w_i32 = width as i32;
    let h_i32 = height as i32;
    let start_y = (poly_min_y.floor() as i32).max(0);
    let end_y = (poly_max_y.ceil() as i32).min(h_i32 - 1);
    if start_y > end_y {
        return Ok([0, 0, 0, -1, -1]);
    }

    let mut covered = 0i32;
    let mut b_min_x = w_i32;
    let mut b_min_y = h_i32;
    let mut b_max_x = -1i32;
    let mut b_max_y = -1i32;

    let mut even_odd_xs = Vec::with_capacity(n);
    let mut winding_crossings: Vec<(f64, i32)> = Vec::with_capacity(n);

    for y in start_y..=end_y {
        let center_y = f64::from(y) + 0.5;
        let row_offset = (y as usize) * (width as usize);

        if !fill_rule_nonzero {
            even_odd_xs.clear();
            for i in 0..n {
                let j = if i + 1 == n { 0 } else { i + 1 };
                let x1 = f64::from(points_xy[i * 2]);
                let y1 = f64::from(points_xy[i * 2 + 1]);
                let x2 = f64::from(points_xy[j * 2]);
                let y2 = f64::from(points_xy[j * 2 + 1]);
                if (y1 <= center_y && y2 > center_y) || (y2 <= center_y && y1 > center_y) {
                    let t = (center_y - y1) / (y2 - y1);
                    even_odd_xs.push(x1 + t * (x2 - x1));
                }
            }
            even_odd_xs.sort_by(|a, b| a.total_cmp(b));
            let mut k = 0;
            while k + 1 < even_odd_xs.len() {
                let sx = ((even_odd_xs[k] - 0.5).ceil() as i32).max(0);
                let ex = (((even_odd_xs[k + 1] - 0.5).ceil() as i32) - 1).min(w_i32 - 1);
                if sx <= ex {
                    b_min_x = b_min_x.min(sx);
                    b_max_x = b_max_x.max(ex);
                    b_min_y = b_min_y.min(y);
                    b_max_y = b_max_y.max(y);
                    for x in sx..=ex {
                        let idx = row_offset + x as usize;
                        if out_mask[idx] == 0 {
                            out_mask[idx] = 255;
                            covered += 1;
                        }
                    }
                }
                k += 2;
            }
        } else {
            winding_crossings.clear();
            for i in 0..n {
                let j = if i + 1 == n { 0 } else { i + 1 };
                let x1 = f64::from(points_xy[i * 2]);
                let y1 = f64::from(points_xy[i * 2 + 1]);
                let x2 = f64::from(points_xy[j * 2]);
                let y2 = f64::from(points_xy[j * 2 + 1]);
                if y1 <= center_y && y2 > center_y {
                    let t = (center_y - y1) / (y2 - y1);
                    winding_crossings.push((x1 + t * (x2 - x1), 1));
                } else if y2 <= center_y && y1 > center_y {
                    let t = (center_y - y1) / (y2 - y1);
                    winding_crossings.push((x1 + t * (x2 - x1), -1));
                }
            }
            winding_crossings.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut winding = 0i32;
            let mut span_start: Option<f64> = None;
            for &(cx, dir) in &winding_crossings {
                let prev = winding;
                winding += dir;
                if prev == 0 && winding != 0 {
                    span_start = Some(cx);
                } else if prev != 0 && winding == 0 {
                    if let Some(x0) = span_start.take() {
                        let sx = ((x0 - 0.5).ceil() as i32).max(0);
                        let ex = (((cx - 0.5).ceil() as i32) - 1).min(w_i32 - 1);
                        if sx <= ex {
                            b_min_x = b_min_x.min(sx);
                            b_max_x = b_max_x.max(ex);
                            b_min_y = b_min_y.min(y);
                            b_max_y = b_max_y.max(y);
                            for x in sx..=ex {
                                let idx = row_offset + x as usize;
                                if out_mask[idx] == 0 {
                                    out_mask[idx] = 255;
                                    covered += 1;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if covered == 0 {
        Ok([0, 0, 0, -1, -1])
    } else {
        Ok([covered, b_min_x, b_min_y, b_max_x, b_max_y])
    }
}

/// 색상을 투명도로 변환 (`studio-color-to-alpha.ts` 방향성 최대 이탈률 + `Uint8ClampedArray` ties-to-even 0-diff 호환).
pub fn apply_color_to_alpha_rgba(
    rgba: &mut [u8],
    key_r: f32,
    key_g: f32,
    key_b: f32,
    strength: f32,
) -> Result<usize, DrawingCoreError> {
    if !rgba.len().is_multiple_of(4) {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba.len() & !3,
            actual: rgba.len(),
        });
    }
    let pixel_count = rgba.len() / 4;
    let t = if strength.is_finite() {
        f64::from(strength).clamp(0.0, 100.0) / 100.0
    } else {
        0.0
    };
    if t <= 0.0 {
        return Ok(0);
    }

    let kr = f64::from(key_r).clamp(0.0, 255.0);
    let kg = f64::from(key_g).clamp(0.0, 255.0);
    let kb = f64::from(key_b).clamp(0.0, 255.0);
    let hi_r = (255.0 - kr).max(1.0);
    let lo_r = kr.max(1.0);
    let hi_g = (255.0 - kg).max(1.0);
    let lo_g = kg.max(1.0);
    let hi_b = (255.0 - kb).max(1.0);
    let lo_b = kb.max(1.0);

    for p in 0..pixel_count {
        let i = p * 4;
        let orig_a = rgba[i + 3];
        if orig_a == 0 {
            continue;
        }
        let r = f64::from(rgba[i]);
        let g = f64::from(rgba[i + 1]);
        let b = f64::from(rgba[i + 2]);

        let ar = if r > kr {
            (r - kr) / hi_r
        } else if r < kr {
            (kr - r) / lo_r
        } else {
            0.0
        };
        let ag = if g > kg {
            (g - kg) / hi_g
        } else if g < kg {
            (kg - g) / lo_g
        } else {
            0.0
        };
        let ab = if b > kb {
            (b - kb) / hi_b
        } else if b < kb {
            (kb - b) / lo_b
        } else {
            0.0
        };
        let alpha = ar.max(ag).max(ab).min(1.0);

        if alpha > 0.0 {
            let ur = kr + (r - kr) / alpha;
            let ug = kg + (g - kg) / alpha;
            let ub = kb + (b - kb) / alpha;
            rgba[i] = clamp_u8_ties_even(r + (ur - r) * t);
            rgba[i + 1] = clamp_u8_ties_even(g + (ug - g) * t);
            rgba[i + 2] = clamp_u8_ties_even(b + (ub - b) * t);
        }
        let out_a = (f64::from(orig_a) / 255.0) * (1.0 - t * (1.0 - alpha)) * 255.0;
        rgba[i + 3] = clamp_u8_ties_even(out_a);
    }
    Ok(pixel_count)
}

/// 투명 픽셀 잠금 합성 (`studio-alpha-lock.ts` `applyAlphaLockToRasterPixels` 0-diff 호환).
pub fn apply_alpha_lock_raster_rgba(
    lock_src: &[u8],
    before: &[u8],
    edited: &[u8],
    out_rgba: &mut [u8],
) -> Result<usize, DrawingCoreError> {
    let n = out_rgba.len();
    if !n.is_multiple_of(4) || lock_src.len() < n || before.len() < n || edited.len() < n {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: n,
            actual: lock_src.len().min(before.len()).min(edited.len()),
        });
    }
    let mut changed = 0usize;
    let pixels = n / 4;
    for p in 0..pixels {
        let i = p * 4;
        let locked_a = lock_src[i + 3];
        let (nr, ng, nb, na) = if locked_a == 0 {
            (before[i], before[i + 1], before[i + 2], before[i + 3])
        } else {
            (edited[i], edited[i + 1], edited[i + 2], locked_a)
        };
        out_rgba[i] = nr;
        out_rgba[i + 1] = ng;
        out_rgba[i + 2] = nb;
        out_rgba[i + 3] = na;
        if nr != before[i] || ng != before[i + 1] || nb != before[i + 2] || na != before[i + 3] {
            changed += 1;
        }
    }
    Ok(changed)
}
