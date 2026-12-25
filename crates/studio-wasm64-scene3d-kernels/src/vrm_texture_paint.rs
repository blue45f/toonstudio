//! VRM 텍스처 페인팅 RGBA8 배치 래스터 합성 SIMD128(`f64x2`) 가속 커널 (Export #56).
//!
//! `apps/web/src/domains/creator/vrm/studio-vrm-texture-paint-ops.ts`의
//! `studioVrmDabCoverage`, `blendStudioVrmTexel`, `wrapTextureIndex`, `applyStudioVrmTexturePaintOps`
//! 와 0-ULP·바이트 단위 완전 일치한다. 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use crate::simd_math::{ceil_f64, hypot_f64};
use crate::xpbd_cloth_capsules::all_finite_f64;
use crate::{clamp01_f64, floor_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_splat};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_splat};

/// 페인트 op `f64` 스트라이드 (`[x, y, radius, hardness, opacity, src_r, src_g, src_b]`).
pub const VRM_PAINT_OP_F64_STRIDE: usize = 8;
pub const VRM_PAINT_WRAP_CLAMP: u32 = 0;
pub const VRM_PAINT_WRAP_REPEAT: u32 = 1;
pub const VRM_PAINT_WRAP_MIRROR: u32 = 2;

pub const VRM_PAINT_BLEND_NORMAL: u8 = 0;
pub const VRM_PAINT_BLEND_MULTIPLY: u8 = 1;
pub const VRM_PAINT_BLEND_SCREEN: u8 = 2;
pub const VRM_PAINT_BLEND_OVERLAY: u8 = 3;
pub const VRM_PAINT_BLEND_ERASE: u8 = 4;

const MAX_NONCLAMP_COORD_ABS: f64 = 1.0e12;
const MAX_NONCLAMP_SPAN: f64 = 1.0e7;

/// JS `Math.round(v)` + `Uint8ClampedArray` `[0, 255]` 클램프와 모든 `f64`에서 비트 동등.
#[inline(always)]
fn round_js_clamped_u8(v: f64) -> u8 {
    if !v.is_finite() || v < 0.5 {
        0
    } else if v >= 255.0 {
        255
    } else {
        (v + 0.5) as u8
    }
}

/// `wrapTextureIndex` 동등: `repeat` (`rem_euclid`), `mirror` (`period = 2 * extent`).
#[inline]
fn wrap_index(index: i64, extent: i64, mode: u32) -> usize {
    if mode == VRM_PAINT_WRAP_REPEAT {
        index.rem_euclid(extent) as usize
    } else {
        let period = extent * 2;
        let mirrored = index.rem_euclid(period);
        (if mirrored < extent { mirrored } else { period - mirrored - 1 }) as usize
    }
}

/// `f64x2` SIMD128로 연속 2텍셀의 원 반경 제곱 거리 `[dx0^2 + dy^2, dx1^2 + dy^2]`를 동시 산출한다.
#[inline]
fn pair_dist_sq_f64x2(dx0: f64, dx1: f64, dy_sq: f64) -> (f64, f64) {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let vx = f64x2(dx0, dx1);
        let d2 = f64x2_add(f64x2_mul(vx, vx), f64x2_splat(dy_sq));
        (f64x2_extract_lane::<0>(d2), f64x2_extract_lane::<1>(d2))
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        (dx0 * dx0 + dy_sq, dx1 * dx1 + dy_sq)
    }
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn apply_single_texel(
    target_rgba: &mut [u8],
    original_rgba: Option<&[u8]>,
    offset: usize,
    blend: u8,
    cs: [f64; 3],
    dx: f64,
    dy: f64,
    radius: f64,
    inner: f64,
    one_minus_inner: f64,
    opacity: f64,
) -> usize {
    let dist = hypot_f64(dx, dy);
    let normalized = dist / radius;
    if normalized >= 1.0 {
        return 0;
    }
    let coverage = if normalized <= inner {
        1.0
    } else {
        let t = (normalized - inner) / one_minus_inner;
        1.0 - t * t * (3.0 - 2.0 * t)
    };
    if coverage <= 0.0 {
        return 0;
    }
    let src_a = coverage * opacity;
    if src_a <= 0.0 {
        return 0;
    }

    if blend == VRM_PAINT_BLEND_ERASE {
        if let Some(orig) = original_rgba {
            for c in 0..4 {
                let dst = f64::from(target_rgba[offset + c]);
                let base = f64::from(orig[offset + c]);
                target_rgba[offset + c] = round_js_clamped_u8(dst + (base - dst) * src_a);
            }
            return 1;
        }
        let sa = clamp01_f64(src_a);
        let da = f64::from(target_rgba[offset + 3]) / 255.0;
        let alpha = da * (1.0 - sa);
        if alpha <= 0.0 {
            target_rgba[offset..offset + 4].fill(0);
        } else {
            target_rgba[offset + 3] = round_js_clamped_u8(alpha * 255.0);
        }
        return 1;
    }

    let sa = clamp01_f64(src_a);
    let da = f64::from(target_rgba[offset + 3]) / 255.0;
    let out_a = sa + da * (1.0 - sa);
    if out_a <= 0.0 {
        target_rgba[offset..offset + 4].fill(0);
        return 1;
    }
    let w_s = sa * (1.0 - da);
    let w_b = sa * da;
    let w_d = (1.0 - sa) * da;
    for (c, &cs_c) in cs.iter().enumerate() {
        let cd_c = f64::from(target_rgba[offset + c]) / 255.0;
        let blended = match blend {
            VRM_PAINT_BLEND_MULTIPLY => cs_c * cd_c,
            VRM_PAINT_BLEND_SCREEN => cs_c + cd_c - cs_c * cd_c,
            VRM_PAINT_BLEND_OVERLAY => {
                if cd_c <= 0.5 {
                    2.0 * cs_c * cd_c
                } else {
                    1.0 - 2.0 * (1.0 - cs_c) * (1.0 - cd_c)
                }
            }
            _ => cs_c,
        };
        let premul = w_s * cs_c + w_b * blended + w_d * cd_c;
        target_rgba[offset + c] = round_js_clamped_u8(clamp01_f64(premul / out_a) * 255.0);
    }
    target_rgba[offset + 3] = round_js_clamped_u8(out_a * 255.0);
    1
}

/// 여러 페인트 dab을 스트레이트 RGBA8 텍스처에 순서대로 합성하고 누적 변경 텍셀 수를 반환한다.
/// 비유한·오류 입력 시 출력 버퍼를 전혀 변경하지 않는다(Fail-Closed).
#[allow(clippy::too_many_arguments)]
pub fn vrm_apply_texture_paint_ops_rgba(
    target_rgba: &mut [u8],
    original_rgba: Option<&[u8]>,
    width: usize,
    height: usize,
    wrap_u: u32,
    wrap_v: u32,
    ops_f64: &[f64],
    ops_blend: &[u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width.checked_mul(height).ok_or(Scene3dKernelError::InvalidDimensions)?;
    let rgba_bytes = pixels.checked_mul(4).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if target_rgba.len() != rgba_bytes
        || original_rgba.is_some_and(|o| o.len() != rgba_bytes)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if wrap_u > VRM_PAINT_WRAP_MIRROR || wrap_v > VRM_PAINT_WRAP_MIRROR {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let op_count = ops_blend.len();
    let expected_f64 = op_count
        .checked_mul(VRM_PAINT_OP_F64_STRIDE)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if ops_f64.len() != expected_f64 {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !all_finite_f64(ops_f64) || ops_blend.iter().any(|&b| b > VRM_PAINT_BLEND_ERASE) {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    // 비-클램프 축에서 극단적 반경·좌표로 i64/루프 폭주가 나지 않도록 선검증
    for i in 0..op_count {
        let base = i * VRM_PAINT_OP_F64_STRIDE;
        let (ox, oy, r) = (ops_f64[base], ops_f64[base + 1], ops_f64[base + 2]);
        if r <= 0.0 {
            continue;
        }
        if wrap_u != VRM_PAINT_WRAP_CLAMP {
            let (lo, hi) = (floor_f64(ox - r - 0.5), ceil_f64(ox + r + 0.5));
            if lo.abs() > MAX_NONCLAMP_COORD_ABS
                || hi.abs() > MAX_NONCLAMP_COORD_ABS
                || (hi - lo) > MAX_NONCLAMP_SPAN
            {
                return Err(Scene3dKernelError::BudgetExceeded);
            }
        }
        if wrap_v != VRM_PAINT_WRAP_CLAMP {
            let (lo, hi) = (floor_f64(oy - r - 0.5), ceil_f64(oy + r + 0.5));
            if lo.abs() > MAX_NONCLAMP_COORD_ABS
                || hi.abs() > MAX_NONCLAMP_COORD_ABS
                || (hi - lo) > MAX_NONCLAMP_SPAN
            {
                return Err(Scene3dKernelError::BudgetExceeded);
            }
        }
    }

    let (w_i64, h_i64) = (width as i64, height as i64);
    let (w_max_f, h_max_f) = ((width - 1) as f64, (height - 1) as f64);
    let mut touched = 0usize;

    for (op_idx, &blend) in ops_blend.iter().enumerate() {
        let base = op_idx * VRM_PAINT_OP_F64_STRIDE;
        let (ox, oy, radius) = (ops_f64[base], ops_f64[base + 1], ops_f64[base + 2]);
        if radius <= 0.0 {
            continue;
        }
        let opacity = clamp01_f64(ops_f64[base + 4]);
        if opacity <= 0.0 {
            continue;
        }
        let hardness = ops_f64[base + 3];
        let cs = [
            clamp01_f64(ops_f64[base + 5]),
            clamp01_f64(ops_f64[base + 6]),
            clamp01_f64(ops_f64[base + 7]),
        ];

        let min_x_raw = floor_f64(ox - radius - 0.5);
        let max_x_raw = ceil_f64(ox + radius + 0.5);
        let min_y_raw = floor_f64(oy - radius - 0.5);
        let max_y_raw = ceil_f64(oy + radius + 0.5);

        let (min_x, max_x) = if wrap_u == VRM_PAINT_WRAP_CLAMP {
            let lo = min_x_raw.max(0.0);
            let hi = max_x_raw.min(w_max_f);
            if hi < lo { continue; }
            (lo as i64, hi as i64)
        } else {
            (min_x_raw as i64, max_x_raw as i64)
        };
        let (min_y, max_y) = if wrap_v == VRM_PAINT_WRAP_CLAMP {
            let lo = min_y_raw.max(0.0);
            let hi = max_y_raw.min(h_max_f);
            if hi < lo { continue; }
            (lo as i64, hi as i64)
        } else {
            (min_y_raw as i64, max_y_raw as i64)
        };

        let minimum_feather = 0.5_f64.min(radius * 0.5) / radius;
        let inner = clamp01_f64(hardness).min(1.0 - minimum_feather);
        let one_minus_inner = 1.0 - inner;
        let r2_guard = if radius < 1.0e150 {
            radius * radius * (1.0 + 1.0e-9)
        } else {
            f64::INFINITY
        };
        let orig_for_op = if blend == VRM_PAINT_BLEND_ERASE { original_rgba } else { None };

        for py in min_y..=max_y {
            let dy = (py as f64) + 0.5 - oy;
            if dy.abs() >= radius {
                continue;
            }
            let dy_sq = dy * dy;
            let ty = if wrap_v == VRM_PAINT_WRAP_CLAMP {
                py as usize
            } else {
                wrap_index(py, h_i64, wrap_v)
            };
            let row_base = ty * width;

            let mut px = min_x;
            while px < max_x {
                let dx0 = (px as f64) + 0.5 - ox;
                let dx1 = ((px + 1) as f64) + 0.5 - ox;
                let (d2_0, d2_1) = pair_dist_sq_f64x2(dx0, dx1, dy_sq);
                if d2_0 <= r2_guard {
                    let tx0 = if wrap_u == VRM_PAINT_WRAP_CLAMP {
                        px as usize
                    } else {
                        wrap_index(px, w_i64, wrap_u)
                    };
                    touched += apply_single_texel(
                        target_rgba, orig_for_op, (row_base + tx0) * 4,
                        blend, cs, dx0, dy, radius, inner, one_minus_inner, opacity,
                    );
                }
                if d2_1 <= r2_guard {
                    let tx1 = if wrap_u == VRM_PAINT_WRAP_CLAMP {
                        (px + 1) as usize
                    } else {
                        wrap_index(px + 1, w_i64, wrap_u)
                    };
                    touched += apply_single_texel(
                        target_rgba, orig_for_op, (row_base + tx1) * 4,
                        blend, cs, dx1, dy, radius, inner, one_minus_inner, opacity,
                    );
                }
                px += 2;
            }
            if px <= max_x {
                let dx0 = (px as f64) + 0.5 - ox;
                if dx0 * dx0 + dy_sq <= r2_guard {
                    let tx0 = if wrap_u == VRM_PAINT_WRAP_CLAMP {
                        px as usize
                    } else {
                        wrap_index(px, w_i64, wrap_u)
                    };
                    touched += apply_single_texel(
                        target_rgba, orig_for_op, (row_base + tx0) * 4,
                        blend, cs, dx0, dy, radius, inner, one_minus_inner, opacity,
                    );
                }
            }
        }
    }

    Ok(touched)
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    #[test]
    fn paints_blends_wraps_erases_and_preserves_zero_mutation_on_error() {
        let mut target = vec![0u8; 16 * 16 * 4];
        let mut orig = vec![0u8; 16 * 16 * 4];
        for px in orig.as_chunks_mut::<4>().0 {
            px.copy_from_slice(&[20, 100, 180, 255]);
        }
        target.copy_from_slice(&orig);

        // 비유한 op 거부 시 무변경 검증
        let bad_ops = [f64::NAN, 8.0, 3.0, 1.0, 1.0, 1.0, 0.0, 0.0];
        assert_eq!(
            vrm_apply_texture_paint_ops_rgba(
                &mut target, None, 16, 16, 0, 0, &bad_ops, &[VRM_PAINT_BLEND_NORMAL],
            ),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert_eq!(target, orig);

        // normal red dab + partial erase restore toward original
        let ops = [
            8.0, 8.0, 3.0, 1.0, 1.0, 1.0, 0.0, 0.0,
            8.0, 8.0, 3.0, 1.0, 0.25, 0.0, 0.0, 0.0,
        ];
        let touched = vrm_apply_texture_paint_ops_rgba(
            &mut target,
            Some(&orig),
            16,
            16,
            VRM_PAINT_WRAP_CLAMP,
            VRM_PAINT_WRAP_CLAMP,
            &ops,
            &[VRM_PAINT_BLEND_NORMAL, VRM_PAINT_BLEND_ERASE],
        )
        .unwrap();
        assert!(touched > 0);
        let center = (8 * 16 + 8) * 4;
        assert_eq!(&target[center..center + 4], &[196, 25, 45, 255]);

        // repeat U + mirror V 음수 좌표 감김 검증
        let mut wrap_buf = vec![0u8; 16 * 16 * 4];
        let edge_op = [0.5, 0.5, 2.0, 1.0, 1.0, 1.0, 1.0, 1.0];
        vrm_apply_texture_paint_ops_rgba(
            &mut wrap_buf, None, 16, 16, VRM_PAINT_WRAP_REPEAT, VRM_PAINT_WRAP_MIRROR,
            &edge_op, &[VRM_PAINT_BLEND_NORMAL],
        ).unwrap();
        assert!(wrap_buf[15 * 4 + 3] > 0);
        assert_eq!(wrap_buf[(15 * 16) * 4 + 3], 0);
    }
}
