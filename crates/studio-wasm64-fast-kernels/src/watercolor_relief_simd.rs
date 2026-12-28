//! 선명 수채 경계(`applyVividWatercolorEdgeRgba`) Zero-Allocation 인플레이스 Rust/WASM64 SIMD128 커널.
//!
//! - 전체 모듈 `#![forbid(unsafe_code)]`, `#![no_std]` 호환.
//! - 전체 `w * h * 4` 복제 대신 2행 `u8` 알파 링 버퍼(`2 * width` 바이트)만 사용한다.
//!   (`width <= 2048`은 4 KiB 스택 버퍼로 힙 할당·잠금 없이 즉시 처리하고, 초과 폭만 `Vec` 사용)
//! - `wasm32`/`wasm64` `+simd128` 타깃에서는 안전한 `v128`/`f32x4` 레인 연산과 하드웨어 `f32x4.sqrt`를 사용한다.

#![forbid(unsafe_code)]

use crate::FastKernelError;

const INV_255_F32: f32 = 1.0 / 255.0;
const STACK_RING_BYTES: usize = 4096;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VividWatercolorEdgeStats {
    pub vivid_edge_pixel_count: usize,
    pub edge_to_interior_contrast_ratio: f32,
}

#[inline(never)]
fn clamp01(v: f32) -> f32 {
    if v.is_finite() && v > 0.0 {
        if v < 1.0 { v } else { 1.0 }
    } else {
        0.0
    }
}

#[inline(always)]
fn clamp_byte(v: f32) -> u8 {
    // Rust `f32 as u8`는 NaN/음수 -> 0, >= 255 -> 255 포화 캐스트다.
    (v + 0.5) as u8
}

#[inline(always)]
fn edge_alpha_below_ratio(a0: u8, min_n: u8) -> bool {
    let lhs = u32::from(min_n) * 10;
    let rhs = u32::from(a0) * 9;
    // JS f64 `minN < (a0 / 255) * 0.9` 경계에서 반올림이 true가 되는 5개 값과 일치시킨다.
    lhs < rhs || (lhs == rhs && matches!(a0, 70 | 90 | 140 | 180 | 190))
}

#[inline(always)]
fn copy_row_alpha(row_rgba: &[[u8; 4]], dst: &mut [u8]) {
    for (slot, px) in dst.iter_mut().zip(row_rgba.iter()) {
        *slot = px[3];
    }
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
#[inline(always)]
fn rim_scores_4x(
    a0: [i32; 4],
    al: [i32; 4],
    ar: [i32; 4],
    at: [i32; 4],
    ab: [i32; 4],
) -> ([f32; 4], [u8; 4]) {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32::*;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64::*;

    let v0 = i32x4(a0[0], a0[1], a0[2], a0[3]);
    let vl = i32x4(al[0], al[1], al[2], al[3]);
    let vr = i32x4(ar[0], ar[1], ar[2], ar[3]);
    let vt = i32x4(at[0], at[1], at[2], at[3]);
    let vb = i32x4(ab[0], ab[1], ab[2], ab[3]);
    let vmin = i32x4_min(i32x4_min(vl, vr), i32x4_min(vt, vb));
    let dx = f32x4_convert_i32x4(i32x4_sub(vr, vl));
    let dy = f32x4_convert_i32x4(i32x4_sub(vb, vt));
    let drop = f32x4_mul(f32x4_convert_i32x4(i32x4_sub(v0, vmin)), f32x4_splat(1.6));
    let grad = f32x4_mul(
        f32x4_sqrt(f32x4_add(f32x4_mul(dx, dx), f32x4_mul(dy, dy))),
        f32x4_splat(0.7),
    );
    let rim_v = f32x4_min(
        f32x4_mul(f32x4_max(grad, drop), f32x4_splat(INV_255_F32)),
        f32x4_splat(1.0),
    );
    (
        [
            f32x4_extract_lane::<0>(rim_v),
            f32x4_extract_lane::<1>(rim_v),
            f32x4_extract_lane::<2>(rim_v),
            f32x4_extract_lane::<3>(rim_v),
        ],
        [
            i32x4_extract_lane::<0>(vmin) as u8,
            i32x4_extract_lane::<1>(vmin) as u8,
            i32x4_extract_lane::<2>(vmin) as u8,
            i32x4_extract_lane::<3>(vmin) as u8,
        ],
    )
}

#[cfg(not(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
)))]
#[inline(always)]
fn rim_scores_4x(
    a0: [i32; 4],
    al: [i32; 4],
    ar: [i32; 4],
    at: [i32; 4],
    ab: [i32; 4],
) -> ([f32; 4], [u8; 4]) {
    let mut rims = [0.0_f32; 4];
    let mut mns = [0_u8; 4];
    for lane in 0..4 {
        let mn = al[lane].min(ar[lane]).min(at[lane]).min(ab[lane]);
        let dx = (ar[lane] - al[lane]) as f32;
        let dy = (ab[lane] - at[lane]) as f32;
        let grad = crate::fast_sqrt_f32(dx * dx + dy * dy) * 0.7;
        let drop = (a0[lane] - mn) as f32 * 1.6;
        rims[lane] = clamp01(grad.max(drop) * INV_255_F32);
        mns[lane] = mn as u8;
    }
    (rims, mns)
}

#[inline(never)]
fn run_vivid_watercolor_rows(
    pixels: &mut [[u8; 4]],
    width: usize,
    height: usize,
    strength: f32,
    chroma_boost: f32,
    interior_mul: f32,
    ring_2rows: &mut [u8],
) -> VividWatercolorEdgeStats {
    let (mut prev_row, mut curr_row) = ring_2rows[..width * 2].split_at_mut(width);
    copy_row_alpha(&pixels[..width], prev_row);
    copy_row_alpha(&pixels[width..width * 2], curr_row);

    let mut edge_count = 0usize;
    let mut interior_count = 0usize;
    let mut edge_alpha_sum = 0.0_f64;
    let mut interior_alpha_sum = 0.0_f64;
    let x_end = width - 1;

    for y in 1..height - 1 {
        let (_, tail) = pixels.split_at_mut(y * width);
        let (row_px, below) = tail.split_at_mut(width);
        let bot_px = &below[..width];
        let mut x = 1usize;

        while x < x_end {
            let chunk = (x_end - x).min(4);
            let mut a0 = [0_i32; 4];
            let mut any_active = false;
            for lane in 0..chunk {
                let av = i32::from(curr_row[x + lane]);
                a0[lane] = av;
                any_active |= av > 5;
            }
            if any_active {
                let mut al = [0_i32; 4];
                let mut ar = [0_i32; 4];
                let mut at = [0_i32; 4];
                let mut ab = [0_i32; 4];
                for lane in 0..chunk {
                    let xi = x + lane;
                    al[lane] = i32::from(curr_row[xi - 1]);
                    ar[lane] = i32::from(curr_row[xi + 1]);
                    at[lane] = i32::from(prev_row[xi]);
                    ab[lane] = i32::from(bot_px[xi][3]);
                }
                let (rims, mns) = rim_scores_4x(a0, al, ar, at, ab);
                for (lane, px) in row_px[x..x + chunk].iter_mut().enumerate() {
                    let av = a0[lane] as u8;
                    if av <= 5 {
                        continue;
                    }
                    let a_norm = f32::from(av) * INV_255_F32;
                    let rim = rims[lane];
                    if rim > 0.16 && edge_alpha_below_ratio(av, mns[lane]) {
                        edge_count += 1;
                        let next_a = (a_norm * (1.0 + strength * rim * 0.55)).min(1.0);
                        let (r, g, b) = (f32::from(px[0]), f32::from(px[1]), f32::from(px[2]));
                        let mean = (r + g + b) * (1.0 / 3.0);
                        let sat_gain = 1.0 + chroma_boost * rim * 0.48;
                        let darken = 1.0 - strength * rim * 0.22;
                        px[0] = clamp_byte((mean + (r - mean) * sat_gain) * darken);
                        px[1] = clamp_byte((mean + (g - mean) * sat_gain) * darken);
                        px[2] = clamp_byte((mean + (b - mean) * sat_gain) * darken);
                        px[3] = clamp_byte(next_a * 255.0);
                        edge_alpha_sum += f64::from(next_a);
                    } else {
                        interior_count += 1;
                        let next_a = a_norm * interior_mul;
                        px[3] = clamp_byte(next_a * 255.0);
                        interior_alpha_sum += f64::from(next_a);
                    }
                }
            }
            x += chunk;
        }

        core::mem::swap(&mut prev_row, &mut curr_row);
        if y + 2 < height {
            copy_row_alpha(bot_px, curr_row);
        }
    }

    let mean_interior = if interior_count > 0 {
        interior_alpha_sum / (interior_count as f64)
    } else {
        0.0
    };
    let contrast = if mean_interior > 1e-4 {
        let mean_edge = if edge_count > 0 {
            edge_alpha_sum / (edge_count as f64)
        } else {
            0.0
        };
        (mean_edge / mean_interior) as f32
    } else {
        1.0
    };
    VividWatercolorEdgeStats {
        vivid_edge_pixel_count: edge_count,
        edge_to_interior_contrast_ratio: contrast,
    }
}

/// 선명 수채 경계(`applyVividWatercolorEdgeRgba`) 인플레이스 가속 커널.
///
/// 2행 `u8` 알파 링 버퍼(`2 * width` 바이트)로 전체 이미지 복제를 제거한다.
pub fn vivid_watercolor_edge_rgba_inplace(
    rgba: &mut [u8],
    width: usize,
    height: usize,
    strength01: f32,
    chroma_boost01: f32,
    interior_clarify01: f32,
) -> Result<VividWatercolorEdgeStats, FastKernelError> {
    let pixel_count = width
        .checked_mul(height)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if pixel_count == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    let byte_len = pixel_count
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if rgba.len() < byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let strength = clamp01(strength01);
    if strength <= 0.0 || width < 3 || height < 3 {
        return Ok(VividWatercolorEdgeStats {
            vivid_edge_pixel_count: 0,
            edge_to_interior_contrast_ratio: 1.0,
        });
    }
    let chroma_boost = clamp01(chroma_boost01) * strength;
    let clarify = clamp01(interior_clarify01) * strength;
    let interior_mul = 1.0 - clarify * 0.24;
    let ring_len = width
        .checked_mul(2)
        .ok_or(FastKernelError::InvalidDimensions)?;
    let (pixels, _) = rgba[..byte_len].as_chunks_mut::<4>();
    let mut stack_ring = [0_u8; STACK_RING_BYTES];
    let mut heap_ring;
    let ring: &mut [u8] = if ring_len <= STACK_RING_BYTES {
        &mut stack_ring[..ring_len]
    } else {
        heap_ring = alloc::vec![0_u8; ring_len];
        &mut heap_ring
    };
    Ok(run_vivid_watercolor_rows(
        pixels,
        width,
        height,
        strength,
        chroma_boost,
        interior_mul,
        ring,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;
    use alloc::vec::Vec;

    fn js_reference(
        rgba: &[u8],
        width: usize,
        height: usize,
        strength01: f64,
        chroma_boost01: f64,
        interior_clarify01: f64,
    ) -> (Vec<u8>, usize, f64) {
        let c01 = |v: f64| {
            if !v.is_finite() || v <= 0.0 {
                0.0
            } else if v >= 1.0 {
                1.0
            } else {
                v
            }
        };
        let cb = |v: f64| {
            if !v.is_finite() || v <= 0.0 {
                0u8
            } else if v >= 255.0 {
                255u8
            } else {
                (v + 0.5) as u8
            }
        };
        let mut out = rgba[..width * height * 4].to_vec();
        let strength = c01(strength01);
        if strength <= 0.0 || width < 3 || height < 3 {
            return (out, 0, 1.0);
        }
        let chroma = c01(chroma_boost01) * strength;
        let clarify = c01(interior_clarify01) * strength;
        let (mut ec, mut ic, mut es, mut is_) = (0usize, 0usize, 0.0_f64, 0.0_f64);
        for y in 1..height - 1 {
            for x in 1..width - 1 {
                let off = (y * width + x) * 4;
                let a0 = f64::from(rgba[off + 3]) / 255.0;
                if a0 <= 0.02 {
                    continue;
                }
                let al = f64::from(rgba[off - 1]) / 255.0;
                let ar = f64::from(rgba[off + 7]) / 255.0;
                let at = f64::from(rgba[((y - 1) * width + x) * 4 + 3]) / 255.0;
                let ab = f64::from(rgba[((y + 1) * width + x) * 4 + 3]) / 255.0;
                let min_n = al.min(ar).min(at).min(ab);
                let grad = (ar - al).hypot(ab - at) * 0.7;
                let rim = c01(grad.max((a0 - min_n) * 1.6));
                let (mut r, mut g, mut b) = (
                    f64::from(rgba[off]),
                    f64::from(rgba[off + 1]),
                    f64::from(rgba[off + 2]),
                );
                let next_a;
                if rim > 0.16 && min_n < a0 * 0.9 {
                    ec += 1;
                    next_a = c01(a0 * (1.0 + strength * rim * 0.55));
                    let mean = (r + g + b) / 3.0;
                    let sat = 1.0 + chroma * rim * 0.48;
                    let dk = 1.0 - strength * rim * 0.22;
                    r = f64::from(cb((mean + (r - mean) * sat) * dk));
                    g = f64::from(cb((mean + (g - mean) * sat) * dk));
                    b = f64::from(cb((mean + (b - mean) * sat) * dk));
                    es += next_a;
                } else {
                    ic += 1;
                    next_a = c01(a0 * (1.0 - clarify * 0.24));
                    is_ += next_a;
                }
                out[off] = r as u8;
                out[off + 1] = g as u8;
                out[off + 2] = b as u8;
                out[off + 3] = cb(next_a * 255.0);
            }
        }
        let me = if ec > 0 { es / ec as f64 } else { 0.0 };
        let mi = if ic > 0 { is_ / ic as f64 } else { 0.0 };
        (out, ec, if mi > 1e-4 { me / mi } else { 1.0 })
    }

    fn make_noisy_rgba(w: usize, h: usize, mut seed: u32) -> Vec<u8> {
        let mut buf = vec![0_u8; w * h * 4];
        for b in &mut buf {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            *b = (seed >> 24) as u8;
        }
        buf
    }

    #[test]
    fn rejects_zero_dimensions_and_short_buffer() {
        let mut buf = [0_u8; 64];
        assert_eq!(
            vivid_watercolor_edge_rgba_inplace(&mut buf, 0, 4, 0.8, 0.35, 0.22),
            Err(FastKernelError::InvalidDimensions)
        );
        assert_eq!(
            vivid_watercolor_edge_rgba_inplace(&mut buf, 4, 0, 0.8, 0.35, 0.22),
            Err(FastKernelError::InvalidDimensions)
        );
        assert_eq!(
            vivid_watercolor_edge_rgba_inplace(&mut buf[..12], 4, 4, 0.8, 0.35, 0.22),
            Err(FastKernelError::BufferLengthMismatch)
        );
    }

    #[test]
    fn preserves_tiny_dims_zero_strength_and_degenerate_alpha() {
        let src = make_noisy_rgba(2, 5, 11);
        let mut buf = src.clone();
        let st = vivid_watercolor_edge_rgba_inplace(&mut buf, 2, 5, 0.9, 0.4, 0.3).unwrap();
        assert_eq!(st.vivid_edge_pixel_count, 0);
        assert_eq!(st.edge_to_interior_contrast_ratio, 1.0);
        assert_eq!(buf, src);

        let mut buf_s = make_noisy_rgba(7, 7, 13);
        let snap = buf_s.clone();
        for s in [0.0, -3.0, f32::NAN, f32::NEG_INFINITY] {
            let st = vivid_watercolor_edge_rgba_inplace(&mut buf_s, 7, 7, s, 0.35, 0.22).unwrap();
            assert_eq!(st.vivid_edge_pixel_count, 0);
            assert_eq!(buf_s, snap);
        }

        // alpha <= 5 (0.02 * 255 = 5.1) pixels must stay completely untouched.
        let mut low_a = vec![180_u8; 9 * 9 * 4];
        for px in low_a.as_chunks_mut::<4>().0 {
            px[3] = 5;
        }
        let low_snap = low_a.clone();
        let st = vivid_watercolor_edge_rgba_inplace(&mut low_a, 9, 9, 1.0, 1.0, 1.0).unwrap();
        assert_eq!(st.vivid_edge_pixel_count, 0);
        assert_eq!(st.edge_to_interior_contrast_ratio, 1.0);
        assert_eq!(low_a, low_snap);
    }

    #[test]
    fn matches_reference_on_odd_dims_huge_strength_and_heap_ring_fallback() {
        for &(w, h, s, c, cl) in &[
            (13, 11, 0.78_f32, 0.35_f32, 0.22_f32),
            (513, 17, 1.0, 1.0, 1.0),
            (29, 19, 99.0, f32::INFINITY, -4.0),
            (2051, 5, 0.85, 0.4, 0.25),
        ] {
            let src = make_noisy_rgba(w, h, (w * 31 + h * 17) as u32);
            let mut got = src.clone();
            let stats = vivid_watercolor_edge_rgba_inplace(&mut got, w, h, s, c, cl).unwrap();
            let (exp, exp_ec, exp_cr) =
                js_reference(&src, w, h, f64::from(s), f64::from(c), f64::from(cl));
            assert_eq!(stats.vivid_edge_pixel_count, exp_ec, "w={w} h={h} s={s}");
            assert!(
                (f64::from(stats.edge_to_interior_contrast_ratio) - exp_cr).abs() < 1e-5,
                "contrast mismatch w={w} h={h}: got={} exp={exp_cr}",
                stats.edge_to_interior_contrast_ratio
            );
            let max_diff = got
                .iter()
                .zip(exp.iter())
                .map(|(a, b)| a.abs_diff(*b))
                .max()
                .unwrap_or(0);
            assert!(
                max_diff <= 1,
                "max_diff={max_diff} w={w} h={h} s={s} got_ec={} exp_ec={exp_ec}",
                stats.vivid_edge_pixel_count
            );
            // Border pixels must be preserved byte-for-byte.
            for x in 0..w {
                let top = x * 4;
                let bot = ((h - 1) * w + x) * 4;
                assert_eq!(&got[top..top + 4], &src[top..top + 4]);
                assert_eq!(&got[bot..bot + 4], &src[bot..bot + 4]);
            }
            for y in 0..h {
                let l = (y * w) * 4;
                let r = (y * w + w - 1) * 4;
                assert_eq!(&got[l..l + 4], &src[l..l + 4]);
                assert_eq!(&got[r..r + 4], &src[r..r + 4]);
            }
        }
    }

    #[test]
    fn matches_js_f64_boundary_alphas_70_90_140_180_190() {
        let vals = [70_u8, 90, 140, 180, 190];
        let w = vals.len() * 3 + 1;
        let h = 3;
        let mut src = vec![0_u8; w * h * 4];
        for (i, &a0) in vals.iter().enumerate() {
            let mn = ((u32::from(a0) * 9) / 10) as u8;
            let x = 1 + i * 3;
            let off = (w + x) * 4;
            src[off] = 200;
            src[off + 1] = 80;
            src[off + 2] = 40;
            src[off + 3] = a0;
            src[x * 4 + 3] = mn;
            src[(2 * w + x) * 4 + 3] = 255;
            src[(w + x - 1) * 4 + 3] = mn;
            src[(w + x + 1) * 4 + 3] = 255;
        }
        let mut got = src.clone();
        let st = vivid_watercolor_edge_rgba_inplace(&mut got, w, h, 0.85, 0.4, 0.25).unwrap();
        let (exp, exp_ec, _) = js_reference(&src, w, h, 0.85, 0.4, 0.25);
        assert_eq!(st.vivid_edge_pixel_count, exp_ec);
        assert_eq!(got, exp);
        for (i, &a0) in vals.iter().enumerate() {
            let off = (w + 1 + i * 3) * 4;
            assert!(got[off + 3] > a0, "expected edge alpha boost at a0={a0}");
        }
    }
}
