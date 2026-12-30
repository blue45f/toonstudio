//! Glow/Soft-Glow 결정론적 3-패스 분리형 박스 블러 + 256-엔트리 알파 LUT 융합 커널.
//!
//! - `#![forbid(unsafe_code)]`, `#![no_std]` 호환, 힙 할당 0회(호출자 제공 `2 * w * h` 바이트 `u8` 스크래치 재사용).
//! - `studio-fx-glow-bloom-runtime.ts`의 `boxesForGauss(sigma, 3)` 및 `(sum + half) / diameter`
//!   제로 패딩 반올림 규약과 비트 단위로 일치한다.
//! - `wasm32`/`wasm64` `+simd128`에서는 수직 패스를 4열 병렬 `i32x4` 누산기로 처리해 반경 크기와 무관하게
//!   오버플로 없이 고속 실행한다.

#![forbid(unsafe_code)]

use crate::FastKernelError;

const MAX_U32_EDGE: u32 = 16_384;
const MAX_BLUR_SIGMA: f32 = 16_384.0;

#[inline]
fn floor_f64(x: f64) -> f64 {
    let i = x as i64;
    let f = i as f64;
    if f > x {
        f - 1.0
    } else {
        f
    }
}

#[inline]
fn sqrt_f64(x: f64) -> f64 {
    if !x.is_finite() || x <= 0.0 {
        return 0.0;
    }
    let mut y = f64::from_bits((x.to_bits() >> 1).wrapping_add(0x1ff8_0000_0000_0000));
    if !y.is_finite() || y <= 0.0 {
        y = 1.0;
    }
    for _ in 0..6 {
        y = 0.5 * (y + x / y);
    }
    y
}

/// JS `boxesForGauss(sigma, 3)`와 동일한 3개 박스 반경을 반환한다.
#[inline]
pub fn boxes_for_gauss_3_radii(sigma: f64) -> [usize; 3] {
    if !(sigma > 0.1) {
        return [0, 0, 0];
    }
    let s2_12 = 12.0 * sigma * sigma;
    let mut wl = floor_f64(sqrt_f64(s2_12 / 3.0 + 1.0)) as i64;
    if wl & 1 == 0 {
        wl -= 1;
    }
    if wl < 1 {
        wl = 1;
    }
    let wu = wl + 2;
    let wf = wl as f64;
    let m_raw = (s2_12 - 3.0 * wf * wf - 12.0 * wf - 9.0) / (-4.0 * wf - 4.0);
    // JS `Math.round(x)` == `Math.floor(x + 0.5)`
    let m = floor_f64(m_raw + 0.5) as i64;
    let r_l = ((wl - 1) / 2).max(0) as usize;
    let r_u = ((wu - 1) / 2).max(0) as usize;
    [
        if 0 < m { r_l } else { r_u },
        if 1 < m { r_l } else { r_u },
        if 2 < m { r_l } else { r_u },
    ]
}

#[inline(never)]
fn box_blur_h_u8(src: &[u8], dst: &mut [u8], w: usize, h: usize, radius: usize) {
    let diameter = (radius * 2 + 1) as u32;
    let half = radius as u32;
    for y in 0..h {
        let base = y * w;
        let s_row = &src[base..base + w];
        let d_row = &mut dst[base..base + w];
        let mut sum: u32 = 0;
        let init_end = radius.saturating_add(1).min(w);
        for &v in &s_row[..init_end] {
            sum += u32::from(v);
        }
        for x in 0..w {
            d_row[x] = ((sum + half) / diameter) as u8;
            if x >= radius {
                sum -= u32::from(s_row[x - radius]);
            }
            let in_idx = x.saturating_add(radius).saturating_add(1);
            if in_idx < w {
                sum += u32::from(s_row[in_idx]);
            }
        }
    }
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
#[inline(never)]
fn box_blur_v_4col_simd(src: &[u8], dst: &mut [u8], w: usize, h: usize, radius: usize, x: usize) {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32::*;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64::*;

    let diameter = (radius * 2 + 1) as u32;
    let half = i32x4_splat(radius as i32);
    let mut sum = i32x4_splat(0);
    let init_end = radius.saturating_add(1).min(h);
    for y in 0..init_end {
        let p = y * w + x;
        let vals = i32x4(
            i32::from(src[p]),
            i32::from(src[p + 1]),
            i32::from(src[p + 2]),
            i32::from(src[p + 3]),
        );
        sum = i32x4_add(sum, vals);
    }
    for y in 0..h {
        let sh = i32x4_add(sum, half);
        let d_off = y * w + x;
        dst[d_off] = ((i32x4_extract_lane::<0>(sh) as u32) / diameter) as u8;
        dst[d_off + 1] = ((i32x4_extract_lane::<1>(sh) as u32) / diameter) as u8;
        dst[d_off + 2] = ((i32x4_extract_lane::<2>(sh) as u32) / diameter) as u8;
        dst[d_off + 3] = ((i32x4_extract_lane::<3>(sh) as u32) / diameter) as u8;
        if y >= radius {
            let op = (y - radius) * w + x;
            let out_v = i32x4(
                i32::from(src[op]),
                i32::from(src[op + 1]),
                i32::from(src[op + 2]),
                i32::from(src[op + 3]),
            );
            sum = i32x4_sub(sum, out_v);
        }
        let in_y = y.saturating_add(radius).saturating_add(1);
        if in_y < h {
            let ip = in_y * w + x;
            let in_v = i32x4(
                i32::from(src[ip]),
                i32::from(src[ip + 1]),
                i32::from(src[ip + 2]),
                i32::from(src[ip + 3]),
            );
            sum = i32x4_add(sum, in_v);
        }
    }
}

#[inline(never)]
fn box_blur_v_u8(src: &[u8], dst: &mut [u8], w: usize, h: usize, radius: usize) {
    let diameter = (radius * 2 + 1) as u32;
    let half = radius as u32;
    let mut x = 0usize;
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        while x + 4 <= w {
            box_blur_v_4col_simd(src, dst, w, h, radius, x);
            x += 4;
        }
    }
    while x < w {
        let mut sum: u32 = 0;
        let init_end = radius.saturating_add(1).min(h);
        for y in 0..init_end {
            sum += u32::from(src[y * w + x]);
        }
        for y in 0..h {
            dst[y * w + x] = ((sum + half) / diameter) as u8;
            if y >= radius {
                sum -= u32::from(src[(y - radius) * w + x]);
            }
            let in_y = y.saturating_add(radius).saturating_add(1);
            if in_y < h {
                sum += u32::from(src[in_y * w + x]);
            }
        }
        x += 1;
    }
}

#[inline(never)]
fn blur_and_lut_write(
    buf_a: &mut [u8],
    buf_b: &mut [u8],
    alpha_lut: &[u8],
    out_rgba: &mut [u8],
    w: usize,
    h: usize,
    sigma: f32,
    ink_rgb: u32,
    ink_alpha: f32,
) {
    let radii = boxes_for_gauss_3_radii(f64::from(sigma));
    for r in radii {
        if r == 0 {
            continue;
        }
        box_blur_h_u8(buf_a, buf_b, w, h, r);
        box_blur_v_u8(buf_b, buf_a, w, h, r);
    }
    let cr = (ink_rgb & 0xff) as u8;
    let cg = ((ink_rgb >> 8) & 0xff) as u8;
    let cb = ((ink_rgb >> 16) & 0xff) as u8;
    let scale_alpha = ink_alpha < 0.999_f32;
    let ca64 = f64::from(if ink_alpha <= 0.0 {
        0.0
    } else if ink_alpha >= 1.0 {
        1.0
    } else {
        ink_alpha
    });
    let (out_px, _) = out_rgba.as_chunks_mut::<4>();
    for (px, &raw) in out_px.iter_mut().zip(buf_a.iter()) {
        let a = alpha_lut[usize::from(raw)];
        px[0] = cr;
        px[1] = cg;
        px[2] = cb;
        px[3] = if scale_alpha {
            (f64::from(a) * ca64 + 0.5) as u8
        } else {
            a
        };
    }
    if w > 2 && h > 2 {
        for x in 0..w {
            out_px[x][3] = 0;
            out_px[(h - 1) * w + x][3] = 0;
        }
        for y in 0..h {
            out_px[y * w][3] = 0;
            out_px[y * w + w - 1][3] = 0;
        }
    }
}

fn validate_dims(width: u32, height: u32, lut_len: usize, scratch_len: usize) -> Result<(usize, usize, usize), FastKernelError> {
    if width == 0 || height == 0 || width > MAX_U32_EDGE || height > MAX_U32_EDGE {
        return Err(FastKernelError::InvalidDimensions);
    }
    let w = width as usize;
    let h = height as usize;
    let pixels = w.checked_mul(h).ok_or(FastKernelError::InvalidDimensions)?;
    if lut_len < 256 || scratch_len < pixels.checked_mul(2).ok_or(FastKernelError::InvalidDimensions)? {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    Ok((w, h, pixels))
}

/// 알파 추출 → 3패스 박스 블러 → 256 LUT 색조 기록 → 외곽 1px 투명화를 제자리(`rgba`)로 수행한다.
#[allow(clippy::too_many_arguments)]
pub fn glow_bloom_alpha_blur_lut_rgba_inplace(
    rgba: &mut [u8],
    alpha_lut: &[u8],
    scratch_u8: &mut [u8],
    width: u32,
    height: u32,
    sigma: f32,
    ink_rgb: u32,
    ink_alpha: f32,
) -> Result<usize, FastKernelError> {
    let (w, h, pixels) = validate_dims(width, height, alpha_lut.len(), scratch_u8.len())?;
    let byte_len = pixels.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
    if rgba.len() < byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !sigma.is_finite() || sigma > MAX_BLUR_SIGMA || !ink_alpha.is_finite() {
        return Err(FastKernelError::InvalidParameter);
    }
    let (buf_a, tail) = scratch_u8.split_at_mut(pixels);
    let buf_b = &mut tail[..pixels];
    let (src_px, _) = rgba[..byte_len].as_chunks::<4>();
    for (slot, px) in buf_a.iter_mut().zip(src_px.iter()) {
        *slot = px[3];
    }
    blur_and_lut_write(buf_a, buf_b, &alpha_lut[..256], &mut rgba[..byte_len], w, h, sigma, ink_rgb, ink_alpha);
    Ok(pixels)
}

/// 비중첩 입력(`mask_rgba`)과 출력(`out_rgba`) 버퍼에 대해 융합 Glow Bloom 블러+LUT를 수행한다.
#[allow(clippy::too_many_arguments)]
pub fn glow_bloom_alpha_blur_lut_rgba(
    mask_rgba: &[u8],
    out_rgba: &mut [u8],
    alpha_lut: &[u8],
    scratch_u8: &mut [u8],
    width: u32,
    height: u32,
    sigma: f32,
    ink_rgb: u32,
    ink_alpha: f32,
) -> Result<usize, FastKernelError> {
    let (w, h, pixels) = validate_dims(width, height, alpha_lut.len(), scratch_u8.len())?;
    let byte_len = pixels.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
    if mask_rgba.len() < byte_len || out_rgba.len() < byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !sigma.is_finite() || sigma > MAX_BLUR_SIGMA || !ink_alpha.is_finite() {
        return Err(FastKernelError::InvalidParameter);
    }
    let (buf_a, tail) = scratch_u8.split_at_mut(pixels);
    let buf_b = &mut tail[..pixels];
    let (src_px, _) = mask_rgba[..byte_len].as_chunks::<4>();
    for (slot, px) in buf_a.iter_mut().zip(src_px.iter()) {
        *slot = px[3];
    }
    blur_and_lut_write(buf_a, buf_b, &alpha_lut[..256], &mut out_rgba[..byte_len], w, h, sigma, ink_rgb, ink_alpha);
    Ok(pixels)
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    #[test]
    fn matches_js_boxes_and_zero_padded_blur_lut_exact() {
        assert_eq!(boxes_for_gauss_3_radii(0.05), [0, 0, 0]);
        assert_eq!(boxes_for_gauss_3_radii(3.0), [2, 2, 3]);
        assert_eq!(boxes_for_gauss_3_radii(6.0), [5, 5, 6]);

        let (w, h) = (31u32, 31u32);
        let px = (w * h) as usize;
        let mut rgba = vec![0u8; px * 4];
        rgba[(15 * w as usize + 15) * 4 + 3] = 255;
        let mut lut = [0u8; 256];
        for (i, slot) in lut.iter_mut().enumerate() {
            *slot = i as u8;
        }
        let mut scratch = vec![0u8; px * 2];
        let mut out = vec![0u8; px * 4];
        assert_eq!(
            glow_bloom_alpha_blur_lut_rgba(&rgba, &mut out, &lut, &mut scratch, w, h, 3.0, 0x0088_44ff, 1.0).unwrap(),
            px
        );
        // Symmetric zero-padded impulse response
        let a = |x: usize, y: usize| out[(y * w as usize + x) * 4 + 3];
        assert!(a(15, 15) > a(18, 15));
        assert_eq!(a(12, 15), a(18, 15));
        assert_eq!(a(15, 12), a(15, 18));
        assert_eq!(a(0, 0), 0);
        assert_eq!(out[0], 0xff);
        assert_eq!(out[1], 0x44);
        assert_eq!(out[2], 0x88);

        // In-place path produces identical bytes
        glow_bloom_alpha_blur_lut_rgba_inplace(&mut rgba, &lut, &mut scratch, w, h, 3.0, 0x0088_44ff, 1.0).unwrap();
        assert_eq!(rgba, out);
    }

    #[test]
    fn preserves_tiny_surface_without_blanking_and_applies_ink_alpha() {
        let mut rgba = vec![0, 0, 0, 200, 0, 0, 0, 200, 0, 0, 0, 200, 0, 0, 0, 200];
        let mut lut = [0u8; 256];
        for (i, slot) in lut.iter_mut().enumerate() {
            *slot = i as u8;
        }
        let mut scratch = vec![0u8; 8];
        glow_bloom_alpha_blur_lut_rgba_inplace(&mut rgba, &lut, &mut scratch, 2, 2, 0.05, 0x0011_2233, 0.5).unwrap();
        assert_eq!(&rgba[0..4], &[0x33, 0x22, 0x11, 100]);
    }

    #[test]
    fn rejects_excessive_sigma_without_overflow() {
        let mut rgba = vec![0u8; 4 * 4 * 4];
        let mut out = vec![0u8; 4 * 4 * 4];
        let lut = [0u8; 256];
        let mut scratch = vec![0u8; 4 * 4 * 2];
        for bad_sigma in [1e20_f32, 16_384.5_f32] {
            assert_eq!(
                glow_bloom_alpha_blur_lut_rgba_inplace(&mut rgba, &lut, &mut scratch, 4, 4, bad_sigma, 0, 1.0),
                Err(FastKernelError::InvalidParameter)
            );
            assert_eq!(
                glow_bloom_alpha_blur_lut_rgba(&rgba, &mut out, &lut, &mut scratch, 4, 4, bad_sigma, 0, 1.0),
                Err(FastKernelError::InvalidParameter)
            );
        }
    }
}
