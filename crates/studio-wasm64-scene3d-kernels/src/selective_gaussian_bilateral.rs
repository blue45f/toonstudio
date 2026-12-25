//! 선화 보존 선택적 가우시안 양방향(Bilateral) RGBA 필터 SIMD128(`f64x2`) 커널 (Export #64).
//!
//! `apps/web/src/domains/creator/filter/advanced-blur-filter-kernels.ts::selectiveGaussianRgb`
//! 와 0-ULP 비트 동등(Pass 1 `O(W*H)` SIMD Rec.709 정수 휘도 사전 계산 + 스택 알파 LUT,
//! Pass 2 내부/경계 분할 + `f64x2` 가중 누적 + 원본 알파 100% 보존 + `changedPixelCount`·`changedBounds` 집계)
//! 으로 일치한다. 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use alloc::vec;

use crate::scalar_clamp_sort::clamp_isize;
use crate::xpbd_cloth_capsules::all_finite_f32;
use crate::{round_clamp_u8_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_splat};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_splat};

/// 선택적 가우시안 최대 반경 (`MAX_SELECTIVE_RADIUS = 10`).
pub const SELECTIVE_BLUR_MAX_RADIUS: usize = 10;
/// 출력 메타 길이: `[changed_pixel_count, min_x, min_y, max_x, max_y]`.
pub const SELECTIVE_BLUR_META_U32_LEN: usize = 5;

const LUMA_R: f64 = 0.2126;
const LUMA_G: f64 = 0.7152;
const LUMA_B: f64 = 0.0722;

/// Pass 1: 2픽셀 동시 `f64x2` SIMD128 Rec.709 정수 휘도 사전 계산(`O(W*H)`).
#[inline(never)]
fn precompute_luma_u8(src_rgba: &[u8], out_luma: &mut [u8]) {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let pixels = out_luma.len();
        let vr = f64x2_splat(LUMA_R);
        let vg = f64x2_splat(LUMA_G);
        let vb = f64x2_splat(LUMA_B);
        let (chunks, rem) = src_rgba.as_chunks::<8>();
        for (p, c) in chunks.iter().enumerate() {
            let s = f64x2_add(
                f64x2_add(
                    f64x2_mul(f64x2(f64::from(c[0]), f64::from(c[4])), vr),
                    f64x2_mul(f64x2(f64::from(c[1]), f64::from(c[5])), vg),
                ),
                f64x2_mul(f64x2(f64::from(c[2]), f64::from(c[6])), vb),
            );
            out_luma[p * 2] = round_clamp_u8_f64(f64x2_extract_lane::<0>(s));
            out_luma[p * 2 + 1] = round_clamp_u8_f64(f64x2_extract_lane::<1>(s));
        }
        if rem.len() >= 4 {
            out_luma[pixels - 1] = round_clamp_u8_f64(
                (f64::from(rem[0]) * LUMA_R + f64::from(rem[1]) * LUMA_G)
                    + f64::from(rem[2]) * LUMA_B,
            );
        }
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        for (i, slot) in out_luma.iter_mut().enumerate() {
            let o = i * 4;
            *slot = round_clamp_u8_f64(
                (f64::from(src_rgba[o]) * LUMA_R + f64::from(src_rgba[o + 1]) * LUMA_G)
                    + f64::from(src_rgba[o + 2]) * LUMA_B,
            );
        }
    }
}

/// 선택적 가우시안 양방향 필터 (0-ULP 동등, 원본 알파 보존, 변경 픽셀·바운즈 동시 집계).
#[allow(clippy::too_many_arguments)]
pub fn selective_gaussian_bilateral_rgba(
    src_rgba: &[u8],
    width: usize,
    height: usize,
    radius: usize,
    spatial_lut: &[f32],
    range_lut: &[f32],
    out_rgba: &mut [u8],
    out_meta_u32: &mut [u32],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    if radius.wrapping_sub(1) >= SELECTIVE_BLUR_MAX_RADIUS {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let pixels = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let bytes = pixels
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let diameter = radius * 2 + 1;
    if src_rgba.len() != bytes
        || out_rgba.len() != bytes
        || spatial_lut.len() != diameter * diameter
        || range_lut.len() != 256
        || out_meta_u32.len() < SELECTIVE_BLUR_META_U32_LEN
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !all_finite_f32(spatial_lut) || !all_finite_f32(range_lut) {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let mut luma = vec![0u8; pixels];
    precompute_luma_u8(src_rgba, &mut luma);

    // 0-ULP 동등 알파 LUT(`a / 255.0`) 및 f64 확장 LUT로 내부 루프 나눗셈·변환 제거
    let mut alpha_lut = [0.0_f64; 256];
    let mut range_f64 = [0.0_f64; 256];
    for i in 0..256 {
        alpha_lut[i] = f64::from(i as u32) / 255.0;
        range_f64[i] = f64::from(range_lut[i]);
    }
    let mut spatial_f64 =
        [0.0_f64; (SELECTIVE_BLUR_MAX_RADIUS * 2 + 1) * (SELECTIVE_BLUR_MAX_RADIUS * 2 + 1)];
    for (k, dst) in spatial_f64[..diameter * diameter].iter_mut().enumerate() {
        *dst = f64::from(spatial_lut[k]);
    }

    let mut changed = 0u32;
    let mut bounds = [width, height, 0usize, 0usize];
    let (r_i, max_x, max_y) = (radius as isize, (width - 1) as isize, (height - 1) as isize);
    let mut row_starts = [0usize; SELECTIVE_BLUR_MAX_RADIUS * 2 + 1];
    let mut col_idx = [0usize; SELECTIVE_BLUR_MAX_RADIUS * 2 + 1];

    for y in 0..height {
        let row_base = y * width;
        for (ky, slot) in row_starts[..diameter].iter_mut().enumerate() {
            *slot = (clamp_isize(y as isize + ky as isize - r_i, 0, max_y) as usize) * width;
        }
        for x in 0..width {
            let center_luma = luma[row_base + x];
            let interior_x = x >= radius && x + radius < width;
            if !interior_x {
                for (kx, slot) in col_idx[..diameter].iter_mut().enumerate() {
                    *slot = clamp_isize(x as isize + kx as isize - r_i, 0, max_x) as usize;
                }
            }

            #[cfg(all(
                any(target_arch = "wasm32", target_arch = "wasm64"),
                target_feature = "simd128"
            ))]
            let (acc_r, acc_g, acc_b, acc_w) = {
                let mut v_rg = f64x2_splat(0.0);
                let mut v_bw = f64x2_splat(0.0);
                for (ky, &r_px) in row_starts[..diameter].iter().enumerate() {
                    let s_row = ky * diameter;
                    if interior_x {
                        let base_px = r_px + x - radius;
                        for kx in 0..diameter {
                            let s_idx = base_px + kx;
                            let off = s_idx * 4;
                            let w = spatial_f64[s_row + kx]
                                * range_f64[usize::from(luma[s_idx].abs_diff(center_luma))]
                                * alpha_lut[usize::from(src_rgba[off + 3])];
                            let vw = f64x2_splat(w);
                            v_rg = f64x2_add(
                                v_rg,
                                f64x2_mul(
                                    f64x2(f64::from(src_rgba[off]), f64::from(src_rgba[off + 1])),
                                    vw,
                                ),
                            );
                            v_bw = f64x2_add(
                                v_bw,
                                f64x2_mul(f64x2(f64::from(src_rgba[off + 2]), 1.0), vw),
                            );
                        }
                    } else {
                        for (kx, &cx) in col_idx[..diameter].iter().enumerate() {
                            let s_idx = r_px + cx;
                            let off = s_idx * 4;
                            let w = spatial_f64[s_row + kx]
                                * range_f64[usize::from(luma[s_idx].abs_diff(center_luma))]
                                * alpha_lut[usize::from(src_rgba[off + 3])];
                            let vw = f64x2_splat(w);
                            v_rg = f64x2_add(
                                v_rg,
                                f64x2_mul(
                                    f64x2(f64::from(src_rgba[off]), f64::from(src_rgba[off + 1])),
                                    vw,
                                ),
                            );
                            v_bw = f64x2_add(
                                v_bw,
                                f64x2_mul(f64x2(f64::from(src_rgba[off + 2]), 1.0), vw),
                            );
                        }
                    }
                }
                (
                    f64x2_extract_lane::<0>(v_rg),
                    f64x2_extract_lane::<1>(v_rg),
                    f64x2_extract_lane::<0>(v_bw),
                    f64x2_extract_lane::<1>(v_bw),
                )
            };
            #[cfg(not(all(
                any(target_arch = "wasm32", target_arch = "wasm64"),
                target_feature = "simd128"
            )))]
            let (acc_r, acc_g, acc_b, acc_w) = {
                let (mut ar, mut ag, mut ab, mut aw) = (0.0_f64, 0.0_f64, 0.0_f64, 0.0_f64);
                for (ky, &r_px) in row_starts[..diameter].iter().enumerate() {
                    let s_row = ky * diameter;
                    for kx in 0..diameter {
                        let cx = if interior_x {
                            x - radius + kx
                        } else {
                            col_idx[kx]
                        };
                        let s_idx = r_px + cx;
                        let off = s_idx * 4;
                        let w = spatial_f64[s_row + kx]
                            * range_f64[usize::from(luma[s_idx].abs_diff(center_luma))]
                            * alpha_lut[usize::from(src_rgba[off + 3])];
                        ar += f64::from(src_rgba[off]) * w;
                        ag += f64::from(src_rgba[off + 1]) * w;
                        ab += f64::from(src_rgba[off + 2]) * w;
                        aw += w;
                    }
                }
                (ar, ag, ab, aw)
            };

            let offset = (row_base + x) * 4;
            let (sr, sg, sb, sa) = (
                src_rgba[offset],
                src_rgba[offset + 1],
                src_rgba[offset + 2],
                src_rgba[offset + 3],
            );
            let (nr, ng, nb) = if acc_w > f64::EPSILON {
                (
                    round_clamp_u8_f64(acc_r / acc_w),
                    round_clamp_u8_f64(acc_g / acc_w),
                    round_clamp_u8_f64(acc_b / acc_w),
                )
            } else {
                (sr, sg, sb)
            };
            out_rgba[offset] = nr;
            out_rgba[offset + 1] = ng;
            out_rgba[offset + 2] = nb;
            out_rgba[offset + 3] = sa;
            if nr != sr || ng != sg || nb != sb {
                changed += 1;
                if x < bounds[0] {
                    bounds[0] = x;
                }
                if y < bounds[1] {
                    bounds[1] = y;
                }
                if x > bounds[2] {
                    bounds[2] = x;
                }
                if y > bounds[3] {
                    bounds[3] = y;
                }
            }
        }
    }

    out_meta_u32[0] = changed;
    out_meta_u32[1] = if changed > 0 {
        bounds[0] as u32
    } else {
        width as u32
    };
    out_meta_u32[2] = if changed > 0 {
        bounds[1] as u32
    } else {
        height as u32
    };
    out_meta_u32[3] = if changed > 0 { bounds[2] as u32 } else { 0 };
    out_meta_u32[4] = if changed > 0 { bounds[3] as u32 } else { 0 };
    Ok(pixels)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_ink_edge_alpha_and_rejects_invalid_with_zero_mutation() {
        let (w, h) = (9usize, 5usize);
        let mut src = vec![0u8; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let o = (y * w + x) * 4;
                if x == 4 {
                    src[o] = 0;
                    src[o + 1] = 0;
                    src[o + 2] = 0;
                    src[o + 3] = (50 + y * 40) as u8;
                } else {
                    let v = if (x + y) % 2 == 0 { 190 } else { 210 };
                    src[o] = v;
                    src[o + 1] = v - 5;
                    src[o + 2] = v - 10;
                    src[o + 3] = 200;
                }
            }
        }
        let mut spatial = [0.0_f32; 25];
        for oy in -2i32..=2 {
            for ox in -2i32..=2 {
                spatial[((oy + 2) * 5 + (ox + 2)) as usize] =
                    crate::exp_f64(-f64::from(ox * ox + oy * oy) / (2.0 * 1.4 * 1.4)) as f32;
            }
        }
        let mut range = [0.0_f32; 256];
        for (d, slot) in range.iter_mut().enumerate() {
            *slot = if d <= 25 { 1.0 } else { 0.0 };
        }
        let mut out = vec![77u8; w * h * 4];
        let mut meta = [99u32; 5];

        assert_eq!(
            selective_gaussian_bilateral_rgba(&src, w, h, 0, &spatial, &range, &mut out, &mut meta),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert!(out.iter().all(|&b| b == 77));

        assert_eq!(
            selective_gaussian_bilateral_rgba(&src, w, h, 2, &spatial, &range, &mut out, &mut meta)
                .unwrap(),
            w * h,
        );
        assert_eq!(out[(2 * w + 4) * 4], 0);
        assert!(out[(2 * w + 3) * 4] > 150);
        for i in 0..(w * h) {
            assert_eq!(out[i * 4 + 3], src[i * 4 + 3]);
        }
        assert!(meta[0] > 0);
    }
}
