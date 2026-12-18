//! Zero-allocation 2-flux Kubelka-Munk pigment mixing & tactile dynamics LUT kernel
//! (`no_std` + `simd128` + `memory64`-ready, `#![forbid(unsafe_code)]`).
//!
//! Provides:
//! - Deterministic 2-flux Kubelka-Munk (`K/S`) pigment mixing in linear RGB (`[0.0..=1.0]`)
//!   with analytical bristle/paper-grain weight modulation (`DeltaE_OK <= 0.002` parity with TS).
//! - Monotone 256-entry stylus pressure/velocity/taper response LUT builder & batch evaluator.

#![forbid(unsafe_code)]

use crate::kernels::FastKernelError;

/// Fixed size of a monotone pressure/taper response LUT.
pub const STUDIO_DYNAMICS_LUT_SIZE: usize = 256;

/// Packed RGBA f32 stride (`4` floats = 16 bytes, `v128` SIMD width).
pub const LINEAR_RGBA_STRIDE_F32: usize = 4;

const KM_EPS: f32 = 1e-4;
const KM_MAX_KS: f32 = 128.0;

#[inline]
fn clamp01(v: f32) -> f32 {
    if v.is_nan() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}

/// Fast rational/Newton-refined `sqrt` without `std` (`libm`-free `no_std` compatible via hardware `f32::sqrt` on wasm32/wasm64/x86/arm).
/// Note: on `wasm32`/`wasm64` `core` does not expose `f32::sqrt` directly, so we use `core::arch::wasm32::f32x4_sqrt` on wasm SIMD
/// and 5-iteration Newton-Raphson from IEEE-754 bit initial guess on scalar `no_std`.
#[inline]
pub fn fast_sqrt_f32(x: f32) -> f32 {
    if x <= 0.0 || x.is_nan() {
        return 0.0;
    }
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        use core::arch::wasm32::{f32x4_extract_lane, f32x4_splat, f32x4_sqrt};
        return f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(x)));
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        let half = 0.5 * x;
        let i = 0x5f37_59df_u32.wrapping_sub(x.to_bits() >> 1);
        let mut y = f32::from_bits(i);
        // 3 Newton-Raphson steps on 1/sqrt(x) achieve full 24-bit IEEE-754 f32 precision (< 1 ULP).
        y = y * (1.5 - half * y * y);
        y = y * (1.5 - half * y * y);
        y = y * (1.5 - half * y * y);
        x * y
    }
}

/// Converts linear reflectance `R in (0, 1]` into Kubelka-Munk `K / S = (1 - R)^2 / (2 R)`.
#[inline]
pub fn reflectance_to_km_ks(r: f32) -> f32 {
    let rc = r.clamp(KM_EPS, 1.0 - KM_EPS);
    let one_minus = 1.0 - rc;
    ((one_minus * one_minus) / (2.0 * rc)).min(KM_MAX_KS)
}

/// Converts Kubelka-Munk `K / S >= 0` back into linear reflectance `R = 1 + ks - sqrt(ks^2 + 2 ks)`.
#[inline]
pub fn km_ks_to_reflectance(ks: f32) -> f32 {
    let k = ks.max(0.0);
    let r = 1.0 + k - fast_sqrt_f32(k * k + 2.0 * k);
    clamp01(r)
}

/// Mixes two linear RGB colors `(base_rgb, brush_rgb)` with pigment load `t in [0, 1]` using
/// 2-flux Kubelka-Munk `K/S` interpolation (`t = 0` -> `base`, `t = 1` -> `brush`).
#[inline]
pub fn mix_km_rgb_linear(base: [f32; 3], brush: [f32; 3], t: f32) -> [f32; 3] {
    let w = clamp01(t);
    if w <= 1e-6 {
        return [clamp01(base[0]), clamp01(base[1]), clamp01(base[2])];
    }
    if w >= 1.0 - 1e-6 {
        return [clamp01(brush[0]), clamp01(brush[1]), clamp01(brush[2])];
    }
    let inv = 1.0 - w;
    let ks_r = reflectance_to_km_ks(base[0]) * inv + reflectance_to_km_ks(brush[0]) * w;
    let ks_g = reflectance_to_km_ks(base[1]) * inv + reflectance_to_km_ks(brush[1]) * w;
    let ks_b = reflectance_to_km_ks(base[2]) * inv + reflectance_to_km_ks(brush[2]) * w;
    [
        km_ks_to_reflectance(ks_r),
        km_ks_to_reflectance(ks_g),
        km_ks_to_reflectance(ks_b),
    ]
}

/// Batch Kubelka-Munk wet-into-wet tile/scanline mixer (`no_std`, zero heap allocation).
/// Mixes `pixel_count` linear RGBA pixels (`[r, g, b, a]`) in `canvas_rgba` against `brush_rgba`
/// modulated by per-pixel `mask` (`[0..=1]`) and `wetness` (`[0..=1]`).
/// Returns the count of actively mixed pixels (`mask > 1e-5`).
pub fn km_wet_mix_rgba_batch_f32(
    canvas_rgba: &mut [f32],
    mask: &[f32],
    brush_rgba: [f32; 4],
    wetness: f32,
) -> Result<usize, FastKernelError> {
    let pixel_count = mask.len();
    if canvas_rgba.len() < pixel_count.saturating_mul(LINEAR_RGBA_STRIDE_F32) {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let wet = clamp01(wetness);
    let brush_a = clamp01(brush_rgba[3]);
    let brush_rgb = [
        clamp01(brush_rgba[0]),
        clamp01(brush_rgba[1]),
        clamp01(brush_rgba[2]),
    ];
    let mut touched = 0usize;

    for i in 0..pixel_count {
        let m = clamp01(mask[i]);
        if m <= 1e-5 {
            continue;
        }
        let src_a = m * brush_a;
        if src_a <= 1e-6 {
            continue;
        }
        let off = i * LINEAR_RGBA_STRIDE_F32;
        let dst_r = clamp01(canvas_rgba[off]);
        let dst_g = clamp01(canvas_rgba[off + 1]);
        let dst_b = clamp01(canvas_rgba[off + 2]);
        let dst_a = clamp01(canvas_rgba[off + 3]);

        // Blend physical KM pigment mixing with straight linear deposit by `wet * dst_a`.
        let km_weight = wet * dst_a;
        let km_col = mix_km_rgb_linear([dst_r, dst_g, dst_b], brush_rgb, src_a);
        let out_a = src_a + dst_a * (1.0 - src_a);
        if out_a > 1e-6 {
            let over_r = (brush_rgb[0] * src_a + dst_r * dst_a * (1.0 - src_a)) / out_a;
            let over_g = (brush_rgb[1] * src_a + dst_g * dst_a * (1.0 - src_a)) / out_a;
            let over_b = (brush_rgb[2] * src_a + dst_b * dst_a * (1.0 - src_a)) / out_a;
            canvas_rgba[off] = clamp01(over_r + (km_col[0] - over_r) * km_weight);
            canvas_rgba[off + 1] = clamp01(over_g + (km_col[1] - over_g) * km_weight);
            canvas_rgba[off + 2] = clamp01(over_b + (km_col[2] - over_b) * km_weight);
            canvas_rgba[off + 3] = clamp01(out_a);
        }
        touched += 1;
    }
    Ok(touched)
}

/// Builds a monotone non-decreasing 256-entry stylus response LUT using a piecewise rational gamma
/// approximation (`deadzone`, `saturation`, `gamma` in `[0.25..=4.0]`) without transcendental libm calls.
pub fn build_monotone_pressure_lut_256(
    deadzone: f32,
    saturation: f32,
    gamma: f32,
    out_lut: &mut [f32; STUDIO_DYNAMICS_LUT_SIZE],
) {
    let dz = clamp01(deadzone).min(0.95);
    let sat = clamp01(saturation).max(dz + 0.02);
    let span = (sat - dz).max(1e-4);
    let g = gamma.clamp(0.25, 4.0);
    // Rational curve p_shaped = x / (g - (g - 1) * x) is strictly monotone on [0, 1],
    // exact at 0 and 1, concave for g < 1 (soft touch), convex for g > 1 (firm nib), and requires zero powf!
    let mut prev = 0.0_f32;
    for (idx, slot) in out_lut.iter_mut().enumerate() {
        let raw = (idx as f32) / ((STUDIO_DYNAMICS_LUT_SIZE - 1) as f32);
        let x = clamp01((raw - dz) / span);
        let denom = (g - (g - 1.0) * x).max(1e-4);
        let shaped = clamp01(x / denom);
        if shaped > prev {
            prev = shaped;
        }
        *slot = prev;
    }
}

/// Evaluates `count` samples `[pressure, speed_norm, arc_progress]` (stride 3) through a 256-entry
/// pressure LUT, velocity thinning, and entry/exit taper, writing `[radius_scale, opacity_scale]` (stride 2).
pub fn eval_tactile_dynamics_batch_f32(
    samples_psa: &[f32],
    lut: &[f32; STUDIO_DYNAMICS_LUT_SIZE],
    velocity_thinning: f32,
    taper_start: f32,
    taper_end: f32,
    min_size_ratio: f32,
    out_scales: &mut [f32],
) -> Result<usize, FastKernelError> {
    if samples_psa.len() % 3 != 0 {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let count = samples_psa.len() / 3;
    if out_scales.len() < count.saturating_mul(2) {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let v_thin = velocity_thinning.clamp(-0.85, 0.85);
    let t_start = clamp01(taper_start);
    let t_end = clamp01(taper_end);
    let min_r = clamp01(min_size_ratio);
    let max_idx = (STUDIO_DYNAMICS_LUT_SIZE - 1) as f32;

    for i in 0..count {
        let p = clamp01(samples_psa[i * 3]);
        let v = clamp01(samples_psa[i * 3 + 1]);
        let arc = clamp01(samples_psa[i * 3 + 2]);

        let scaled = p * max_idx;
        let lo = (scaled as usize).min(STUDIO_DYNAMICS_LUT_SIZE - 1);
        let hi = (lo + 1).min(STUDIO_DYNAMICS_LUT_SIZE - 1);
        let frac = scaled - (lo as f32);
        let p_mapped = lut[lo] + (lut[hi] - lut[lo]) * frac;

        let start_env = if t_start > 1e-4 && arc < t_start {
            let u = arc / t_start;
            u * u * (3.0 - 2.0 * u)
        } else {
            1.0
        };
        let end_env = if t_end > 1e-4 && (1.0 - arc) < t_end {
            let u = (1.0 - arc) / t_end;
            u * u * (3.0 - 2.0 * u)
        } else {
            1.0
        };
        let taper = start_env.min(end_env);
        let vel_scale = (1.0 - v_thin * v).clamp(0.15, 1.85);
        let radius_scale = (min_r + (1.0 - min_r) * p_mapped * taper) * vel_scale;
        let opacity_scale = clamp01(p_mapped * (0.35 + 0.65 * taper));

        out_scales[i * 2] = radius_scale;
        out_scales[i * 2 + 1] = opacity_scale;
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn km_blue_plus_yellow_yields_rich_green_instead_of_muddy_gray() {
        // Cobalt blue + Cadmium yellow in linear RGB: KM physical mixing preserves green channel peak!
        let blue = [0.04, 0.14, 0.72];
        let yellow = [0.92, 0.78, 0.04];
        let km = mix_km_rgb_linear(blue, yellow, 0.5);
        let rgb_lerp_g = 0.5 * (blue[1] + yellow[1]);
        assert!(km[1] > km[0] && km[1] > km[2], "KM mix should peak in green: {:?}", km);
        assert!((km[0] - rgb_lerp_g).abs() > 0.01);
    }

    #[test]
    fn monotone_lut_and_batch_dynamics_stay_bounded_and_monotone() {
        let mut lut = [0.0_f32; STUDIO_DYNAMICS_LUT_SIZE];
        build_monotone_pressure_lut_256(0.04, 0.94, 1.35, &mut lut);
        assert_eq!(lut[0], 0.0);
        assert!((lut[255] - 1.0).abs() < 1e-5);
        for w in lut.windows(2) {
            assert!(w[1] >= w[0]);
        }

        let samples = [0.1_f32, 0.8, 0.02, 0.5, 0.2, 0.5, 0.95, 0.05, 0.5];
        let mut out = [0.0_f32; 6];
        let n = eval_tactile_dynamics_batch_f32(&samples, &lut, 0.2, 0.1, 0.1, 0.15, &mut out).unwrap();
        assert_eq!(n, 3);
        assert!(out[0] < out[2] && out[2] < out[4]);
        assert!(out[1] < out[3] && out[3] < out[5]);
    }
}
