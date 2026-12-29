//! 분리형 RGB 박스 블러 및 3패스 융합 글로우/블룸 안전 Rust 커널.
//!
//! - `image-blur.ts` (`boxBlurRgb`) 및 `glow.ts` (`applyGlow`) 동치.
//! - `wasm32`/`wasm64` `+simd128` 타깃에서는 수평 슬라이딩 합·수직 `col_sums`·밝기 추출·스크린 합성을
//!   안전 `f32x4` 레인 연산으로 단일 패스 처리한다.
//! - `apply_glow_bloom_rgba_in_place`는 `KernelScratchPool`의 `f32_a` / `f32_b` / `f32_c`를 재사용해
//!   `u8` RGBA 단일 왕복만으로 3패스 블룸을 완결한다(JS↔WASM `f32` 복사 0회).

use crate::production_tonal_filter_kernel::clamp_u8_ties_even_f32;
use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32 as wasm_simd;
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64 as wasm_simd;

const LUMA_R_F32: f32 = 0.299;
const LUMA_G_F32: f32 = 0.587;
const LUMA_B_F32: f32 = 0.114;
const GLOW_KNEE_F32: f32 = 32.0;
const INV_GLOW_KNEE_F32: f32 = 1.0 / GLOW_KNEE_F32;
const INV_255_F32: f32 = 1.0 / 255.0;

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
fn box_blur_horiz_row_simd(src_row: &[f32], tmp_row: &mut [f32], w: usize, r: usize, inv: f32) {
    use wasm_simd::*;
    let inv_v = f32x4_splat(inv);
    let (src_px, _) = src_row.as_chunks::<4>();
    let (tmp_px, _) = tmp_row.as_chunks_mut::<4>();
    let mut sum = f32x4_splat(0.0);
    let wi = w as isize;
    let ri = r as isize;
    for k in -ri..=ri {
        let p = src_px[k.clamp(0, wi - 1) as usize];
        sum = f32x4_add(sum, f32x4(p[0], p[1], p[2], 0.0));
    }
    let avg0 = f32x4_mul(sum, inv_v);
    tmp_px[0] = [f32x4_extract_lane::<0>(avg0), f32x4_extract_lane::<1>(avg0), f32x4_extract_lane::<2>(avg0), 0.0];
    for x in 1..w {
        let ap = src_px[(x + r).min(w - 1)];
        let sp = src_px[x.saturating_sub(r + 1)];
        sum = f32x4_add(sum, f32x4_sub(f32x4(ap[0], ap[1], ap[2], 0.0), f32x4(sp[0], sp[1], sp[2], 0.0)));
        let avg = f32x4_mul(sum, inv_v);
        tmp_px[x] = [f32x4_extract_lane::<0>(avg), f32x4_extract_lane::<1>(avg), f32x4_extract_lane::<2>(avg), 0.0];
    }
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
fn box_blur_vert_simd(
    tmp: &[f32],
    dst: &mut [f32],
    col_sums: &mut [f32],
    w: usize,
    h: usize,
    r: usize,
    inv: f32,
) {
    use wasm_simd::*;
    let row_stride = w * 4;
    let inv_v = f32x4_splat(inv);
    let r1_v = f32x4_splat((r + 1) as f32);
    for (acc_px, v_px) in col_sums
        .as_chunks_mut::<4>()
        .0
        .iter_mut()
        .zip(tmp[..row_stride].as_chunks::<4>().0.iter())
    {
        let prod = f32x4_mul(f32x4(v_px[0], v_px[1], v_px[2], 0.0), r1_v);
        acc_px[0] = f32x4_extract_lane::<0>(prod);
        acc_px[1] = f32x4_extract_lane::<1>(prod);
        acc_px[2] = f32x4_extract_lane::<2>(prod);
        acc_px[3] = 0.0;
    }
    for ky in 1..=r {
        let sy = ky.min(h - 1) * row_stride;
        for (acc_px, v_px) in col_sums
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(tmp[sy..sy + row_stride].as_chunks::<4>().0.iter())
        {
            let sum = f32x4_add(
                f32x4(acc_px[0], acc_px[1], acc_px[2], 0.0),
                f32x4(v_px[0], v_px[1], v_px[2], 0.0),
            );
            acc_px[0] = f32x4_extract_lane::<0>(sum);
            acc_px[1] = f32x4_extract_lane::<1>(sum);
            acc_px[2] = f32x4_extract_lane::<2>(sum);
        }
    }
    for y in 0..h {
        let out_row = &mut dst[y * row_stride..(y + 1) * row_stride];
        for (out_px, acc_px) in out_row
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(col_sums.as_chunks::<4>().0.iter())
        {
            let avg = f32x4_mul(f32x4(acc_px[0], acc_px[1], acc_px[2], 0.0), inv_v);
            out_px[0] = f32x4_extract_lane::<0>(avg);
            out_px[1] = f32x4_extract_lane::<1>(avg);
            out_px[2] = f32x4_extract_lane::<2>(avg);
        }
        if y + 1 < h {
            let sub_y = y.saturating_sub(r) * row_stride;
            let add_y = (y + r + 1).min(h - 1) * row_stride;
            for ((acc_px, add_px), sub_px) in col_sums
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(tmp[add_y..add_y + row_stride].as_chunks::<4>().0.iter())
                .zip(tmp[sub_y..sub_y + row_stride].as_chunks::<4>().0.iter())
            {
                let next = f32x4_add(
                    f32x4(acc_px[0], acc_px[1], acc_px[2], 0.0),
                    f32x4_sub(
                        f32x4(add_px[0], add_px[1], add_px[2], 0.0),
                        f32x4(sub_px[0], sub_px[1], sub_px[2], 0.0),
                    ),
                );
                acc_px[0] = f32x4_extract_lane::<0>(next);
                acc_px[1] = f32x4_extract_lane::<1>(next);
                acc_px[2] = f32x4_extract_lane::<2>(next);
            }
        }
    }
}

pub(crate) fn box_blur_rgb_stride4_with_scratch(
    src_rgba_f32: &[f32],
    dst_rgba_f32: &mut [f32],
    w: usize,
    h: usize,
    r: usize,
    tmp: &mut [f32],
    col_sums: &mut [f32],
) {
    let row_stride = w * 4;
    let inv = 1.0_f32 / ((2 * r + 1) as f32);

    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        for y in 0..h {
            let row = y * row_stride;
            box_blur_horiz_row_simd(
                &src_rgba_f32[row..row + row_stride],
                &mut tmp[row..row + row_stride],
                w,
                r,
                inv,
            );
        }
        box_blur_vert_simd(tmp, dst_rgba_f32, col_sums, w, h, r, inv);
    }

    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        for y in 0..h {
            let row = y * row_stride;
            let src_row = &src_rgba_f32[row..row + row_stride];
            let tmp_row = &mut tmp[row..row + row_stride];
            let mut sum = [0.0_f32; 3];
            let wi = w as isize;
            let ri = r as isize;
            for k in -ri..=ri {
                let sx = (k.clamp(0, wi - 1) as usize) * 4;
                sum[0] += src_row[sx];
                sum[1] += src_row[sx + 1];
                sum[2] += src_row[sx + 2];
            }
            tmp_row[0] = sum[0] * inv;
            tmp_row[1] = sum[1] * inv;
            tmp_row[2] = sum[2] * inv;
            for x in 1..w {
                let add_x = (x + r).min(w - 1) * 4;
                let sub_x = x.saturating_sub(r + 1) * 4;
                sum[0] += src_row[add_x] - src_row[sub_x];
                sum[1] += src_row[add_x + 1] - src_row[sub_x + 1];
                sum[2] += src_row[add_x + 2] - src_row[sub_x + 2];
                let d = x * 4;
                tmp_row[d] = sum[0] * inv;
                tmp_row[d + 1] = sum[1] * inv;
                tmp_row[d + 2] = sum[2] * inv;
            }
        }

        let r1 = (r + 1) as f32;
        for (acc, &v) in col_sums.iter_mut().zip(tmp[..row_stride].iter()) {
            *acc = v * r1;
        }
        for ky in 1..=r {
            let sy = ky.min(h - 1) * row_stride;
            for (acc, &v) in col_sums.iter_mut().zip(tmp[sy..sy + row_stride].iter()) {
                *acc += v;
            }
        }
        for y in 0..h {
            let out_row = &mut dst_rgba_f32[y * row_stride..(y + 1) * row_stride];
            for (out_px, acc_px) in out_row
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(col_sums.as_chunks::<4>().0.iter())
            {
                out_px[0] = acc_px[0] * inv;
                out_px[1] = acc_px[1] * inv;
                out_px[2] = acc_px[2] * inv;
            }
            if y + 1 < h {
                let sub_y = y.saturating_sub(r) * row_stride;
                let add_y = (y + r + 1).min(h - 1) * row_stride;
                for ((acc, &add_v), &sub_v) in col_sums
                    .iter_mut()
                    .zip(tmp[add_y..add_y + row_stride].iter())
                    .zip(tmp[sub_y..sub_y + row_stride].iter())
                {
                    *acc += add_v - sub_v;
                }
            }
        }
    }
}

/// 분리형 RGB 박스 블러 (`image-blur.ts` `boxBlurRgb` 4-채널 스트라이드 `f32` 호환).
pub fn box_blur_rgb_stride4(
    src_rgba_f32: &[f32],
    dst_rgba_f32: &mut [f32],
    width: u32,
    height: u32,
    radius: u32,
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let len = checked_rgba_len(width, height)?;
    if src_rgba_f32.len() < len || dst_rgba_f32.len() < len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: len,
            actual: dst_rgba_f32.len().min(src_rgba_f32.len()),
        });
    }
    let w = width as usize;
    let h = height as usize;
    let r = radius.min(128) as usize;
    let row_stride = w * 4;
    if r == 0 {
        for (dst_px, src_px) in dst_rgba_f32[..len]
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(src_rgba_f32[..len].as_chunks::<4>().0.iter())
        {
            dst_px[0] = src_px[0];
            dst_px[1] = src_px[1];
            dst_px[2] = src_px[2];
        }
        return Ok(pixel_count);
    }

    with_kernel_scratch(|pool| {
        let tmp = ensure_aligned_slice(&mut pool.f32_a, len, false);
        let col_sums = ensure_aligned_slice(&mut pool.f32_b, row_stride, false);
        box_blur_rgb_stride4_with_scratch(
            &src_rgba_f32[..len],
            &mut dst_rgba_f32[..len],
            w,
            h,
            r,
            tmp,
            col_sums,
        );
    });
    Ok(pixel_count)
}

#[inline]
const fn bloom_pass_radii(size: usize) -> [usize; 3] {
    let r1 = (size + 1) / 3;
    let r2 = (size - r1).div_ceil(2);
    let r3 = size - r1 - r2;
    [r1, r2, r3]
}

fn screen_composite_glow_in_place(rgba: &mut [u8], bloom: &[f32], k: f32) {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        use wasm_simd::*;
        let c255 = f32x4_splat(255.0);
        let inv255 = f32x4_splat(INV_255_F32);
        let k_v = f32x4_splat(k);
        for (px, bp) in rgba
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(bloom.as_chunks::<4>().0.iter())
        {
            let orig = f32x4(f32::from(px[0]), f32::from(px[1]), f32::from(px[2]), 0.0);
            let bl = f32x4(bp[0], bp[1], bp[2], 0.0);
            let out = f32x4_sub(
                c255,
                f32x4_mul(
                    f32x4_mul(f32x4_sub(c255, orig), f32x4_sub(c255, f32x4_mul(bl, k_v))),
                    inv255,
                ),
            );
            px[0] = clamp_u8_ties_even_f32(f32x4_extract_lane::<0>(out));
            px[1] = clamp_u8_ties_even_f32(f32x4_extract_lane::<1>(out));
            px[2] = clamp_u8_ties_even_f32(f32x4_extract_lane::<2>(out));
        }
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        for (px, bp) in rgba
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(bloom.as_chunks::<4>().0.iter())
        {
            for ch in 0..3 {
                let orig = f32::from(px[ch]);
                let out = 255.0 - ((255.0 - orig) * (255.0 - bp[ch] * k)) * INV_255_F32;
                px[ch] = clamp_u8_ties_even_f32(out);
            }
        }
    }
}

/// 융합 3패스 글로우/블룸 제자리 실행기 (`glow.ts` `applyGlow` 동치, `u8` RGBA 단일 왕복).
///
/// `size`는 `0..=128`로 제한되며 `strength <= 0` 또는 밝은 픽셀이 없는 경우 원본 버퍼를 수정하지 않고 조기 반환한다.
pub fn apply_glow_bloom_rgba_in_place(
    rgba: &mut [u8],
    width: u32,
    height: u32,
    strength: f32,
    size: u32,
    threshold: f32,
    tint_rgb: Option<[u8; 3]>,
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let len = checked_rgba_len(width, height)?;
    if rgba.len() < len {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: len,
            actual: rgba.len(),
        });
    }
    if !threshold.is_finite() {
        return Err(DrawingCoreError::InvalidParameter { name: "threshold" });
    }
    if !strength.is_finite() || strength <= 0.0 {
        return Ok(pixel_count);
    }
    let w = width as usize;
    let h = height as usize;
    let Some(c_elems) = w.checked_mul(4).and_then(|rs| {
        let ce = len.checked_add(rs)?;
        let total = ce.checked_mul(4)?.checked_add(len.checked_mul(8)?)?.checked_add(64)?;
        (total <= crate::wasm_ffi::MAX_WASM_SINGLE_ALLOC_BYTES).then_some(ce)
    }) else {
        return Err(DrawingCoreError::VirtualAddressSpaceExhausted);
    };
    let clamped_size = size.min(128) as usize;
    let cut = (threshold / 100.0) * 255.0;
    let knee_lo = cut - GLOW_KNEE_F32;
    let k = strength / 100.0;

    with_kernel_scratch(|pool| {
        let bright = ensure_aligned_slice(&mut pool.f32_a, len, false);
        let blurred = ensure_aligned_slice(&mut pool.f32_b, len, false);
        let c_all = ensure_aligned_slice(&mut pool.f32_c, c_elems, false);
        let (tmp, col_sums) = c_all.split_at_mut(len);

        let mut has_bright = false;
        let tint_f = tint_rgb.map(|t| [f32::from(t[0]), f32::from(t[1]), f32::from(t[2])]);
        for (px, dst) in rgba[..len]
            .as_chunks::<4>()
            .0
            .iter()
            .zip(bright.as_chunks_mut::<4>().0.iter_mut())
        {
            let r = f32::from(px[0]);
            let g = f32::from(px[1]);
            let b = f32::from(px[2]);
            let lum = LUMA_R_F32 * r + LUMA_G_F32 * g + LUMA_B_F32 * b;
            if lum <= knee_lo {
                dst[0] = 0.0;
                dst[1] = 0.0;
                dst[2] = 0.0;
                dst[3] = 0.0;
                continue;
            }
            has_bright = true;
            let c = ((lum - knee_lo) * INV_GLOW_KNEE_F32).clamp(0.0, 1.0);
            let weight = c * c * (3.0 - 2.0 * c);
            if let Some(t) = tint_f {
                let s = (lum * INV_255_F32) * weight;
                dst[0] = t[0] * s;
                dst[1] = t[1] * s;
                dst[2] = t[2] * s;
            } else {
                dst[0] = r * weight;
                dst[1] = g * weight;
                dst[2] = b * weight;
            }
            dst[3] = 0.0;
        }
        if !has_bright {
            return;
        }

        let mut bloom_in_b = false;
        for r in bloom_pass_radii(clamped_size) {
            if r == 0 {
                continue;
            }
            if !bloom_in_b {
                box_blur_rgb_stride4_with_scratch(bright, blurred, w, h, r, tmp, col_sums);
                bloom_in_b = true;
            } else {
                box_blur_rgb_stride4_with_scratch(blurred, bright, w, h, r, tmp, col_sums);
                bloom_in_b = false;
            }
        }

        let bloom: &[f32] = if bloom_in_b { blurred } else { bright };
        screen_composite_glow_in_place(&mut rgba[..len], bloom, k);
    });
    Ok(pixel_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn glow_rejects_non_finite_threshold_and_huge_dims() {
        let mut buf = vec![0u8; 16];
        assert!(matches!(
            apply_glow_bloom_rgba_in_place(&mut buf, 2, 2, 50.0, 4, f32::NAN, None),
            Err(DrawingCoreError::InvalidParameter { name: "threshold" })
        ));
        assert!(matches!(
            apply_glow_bloom_rgba_in_place(&mut buf, 16384, 16384, 50.0, 4, 40.0, None),
            Err(DrawingCoreError::BufferLengthMismatch { .. })
        ));
    }
}
