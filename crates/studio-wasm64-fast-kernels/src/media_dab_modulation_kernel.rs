//! 6-mode procedural media dab modulation kernel (`#![forbid(unsafe_code)]`, `no_std` safe, `libm`-free).
//!
//! Exact mathematical parity with WGSL fragment kernel `mode 1..6` in
//! `apps/web/src/domains/creator/render/studio-webgpu-media-dab-wgsl.ts`:
//! - `1`: fluid (wet rim + granulation)
//! - `2`: oil (dual-phase bristle rake + ridge slope normal shading + tuft mask)
//! - `3`: crayon (canvas weave fBm tooth threshold)
//! - `4`: pencil (directional graphite tooth + sheen)
//! - `5`: marker (felt streaking + subtle bleed rim)
//! - `6`: airbrush (Gaussian falloff + blue-ish hash dither)

#![forbid(unsafe_code)]

use crate::FastKernelError;

pub const MEDIA_DAB_INPUT_STRIDE_F32: usize = 5; // [doc_x, doc_y, local_x, local_y, along]
pub const MEDIA_DAB_OUTPUT_STRIDE_F32: usize = 2; // [coverage_mul, tint_mul]

const PI: f32 = core::f32::consts::PI;
const TAU: f32 = core::f32::consts::TAU;

#[inline(always)]
fn floor_f32(x: f32) -> f32 {
    let i = x as i32;
    if (i as f32) > x {
        (i - 1) as f32
    } else {
        i as f32
    }
}

#[inline(always)]
fn smoothstep_f32(edge0: f32, edge1: f32, x: f32) -> f32 {
    if edge1 == edge0 {
        return if x >= edge1 { 1.0 } else { 0.0 };
    }
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline(always)]
fn mix_f32(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

/// Fast `no_std` polynomial `sin(x)` accurate to ~1e-4 across all finite angles.
#[inline(always)]
fn sin_approx(x: f32) -> f32 {
    let mut t = x - floor_f32((x + PI) / TAU) * TAU;
    if t > PI * 0.5 {
        t = PI - t;
    } else if t < -PI * 0.5 {
        t = -PI - t;
    }
    let t2 = t * t;
    t * (1.0 - t2 * (1.0 / 6.0 - t2 * (1.0 / 120.0 - t2 / 5040.0)))
}

#[inline(always)]
fn cos_approx(x: f32) -> f32 {
    sin_approx(x + PI * 0.5)
}

/// Fast `no_std` `exp(-x)` for `x >= 0`.
#[inline(always)]
fn exp_neg_approx(x: f32) -> f32 {
    if x <= 0.0 {
        return 1.0;
    }
    if x >= 16.0 {
        return 0.0;
    }
    let mut y = 1.0 + x * (1.0 / 16.0);
    y *= y;
    y *= y;
    y *= y;
    y *= y;
    1.0 / y
}

/// Exact integer hash parity with WGSL `hash2_u32`.
#[inline(always)]
pub fn hash2_u32(px: f32, py: f32, seed: u32) -> f32 {
    let ix = floor_f32(px) as i32 as u32;
    let iy = floor_f32(py) as i32 as u32;
    let mut h = ix.wrapping_mul(374_761_393u32)
        ^ iy.wrapping_mul(668_265_263u32)
        ^ seed.wrapping_mul(2_246_822_519u32);
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177u32);
    h ^= h >> 16;
    (h & 0x00ff_ffffu32) as f32 / 16_777_215.0_f32
}

#[inline(always)]
pub fn value_noise_2d(px: f32, py: f32, seed: u32) -> f32 {
    let ix = floor_f32(px);
    let iy = floor_f32(py);
    let fx = px - ix;
    let fy = py - iy;
    let ux = fx * fx * (3.0 - 2.0 * fx);
    let uy = fy * fy * (3.0 - 2.0 * fy);
    let a = hash2_u32(ix, iy, seed);
    let b = hash2_u32(ix + 1.0, iy, seed);
    let c = hash2_u32(ix, iy + 1.0, seed);
    let d = hash2_u32(ix + 1.0, iy + 1.0, seed);
    mix_f32(mix_f32(a, b, ux), mix_f32(c, d, ux), uy)
}

#[inline(always)]
pub fn fbm_2d(px: f32, py: f32, seed: u32) -> f32 {
    let mut value = 0.0_f32;
    let mut amp = 0.5_f32;
    let mut freq = 1.0_f32;
    for i in 0..3u32 {
        value += amp * value_noise_2d(px * freq, py * freq, seed.wrapping_add(i.wrapping_mul(17)));
        freq *= 2.07;
        amp *= 0.5;
    }
    value
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MediaDabModulation {
    pub coverage_mul: f32,
    pub tint_mul: f32,
}

#[allow(clippy::too_many_arguments)]
#[inline]
pub fn media_dab_modulate_sample(
    mode: u32,
    seed: u32,
    doc_x: f32,
    doc_y: f32,
    local_x: f32,
    local_y: f32,
    along: f32,
    param_y: f32,
    param_z: f32,
    strength: f32,
    pressure: f32,
    flow: f32,
    hardness: f32,
) -> MediaDabModulation {
    let dist = crate::fast_sqrt_f32(local_x * local_x + local_y * local_y);
    let s = strength.clamp(0.0, 1.0);
    let p = pressure.clamp(0.0, 1.0);

    match mode {
        // 1: fluid
        1 => {
            let tooth = fbm_2d(doc_x * 0.24, doc_y * 0.24, seed);
            let edge_warp = (value_noise_2d(doc_x * 0.16, doc_y * 0.16, seed ^ 0x9e37_79b1u32) - 0.5) * 0.16;
            let warped_dist = dist + edge_warp;
            let wet_rim = smoothstep_f32(0.54, 0.92, warped_dist) * (1.0 - smoothstep_f32(0.92, 1.0, warped_dist));
            let granulation = mix_f32(0.72, 1.18, 1.0 - tooth);
            let edge_gain = 1.0 + s * 0.78 * wet_rim;
            let cov = (granulation * edge_gain).clamp(0.0, 2.0);
            let tint = mix_f32(1.0, 0.80, wet_rim * s) * mix_f32(0.94, 1.04, tooth);
            MediaDabModulation { coverage_mul: cov, tint_mul: tint }
        }
        // 2: oil
        2 => {
            let rake_freq = param_z.max(5.0);
            let drag_noise = value_noise_2d(
                along * 2.5 + doc_x * 0.08,
                local_y * 0.6 + doc_y * 0.08,
                seed,
            );
            let phase1 = local_y * rake_freq * PI + drag_noise * 2.3;
            let phase2 = local_y * rake_freq * 2.13 * PI - drag_noise * 1.4 + along * 0.9;
            let ridge = (0.62 * (0.5 + 0.5 * sin_approx(phase1))
                + 0.38 * (0.5 + 0.5 * sin_approx(phase2)))
            .clamp(0.0, 1.0);
            let ridge_slope = (0.62 * cos_approx(phase1) + 0.38 * cos_approx(phase2)).clamp(-1.0, 1.0);
            let normal_shade = 1.0 + ridge_slope * 0.14 * p.clamp(0.25, 1.0);
            let tuft_mask = smoothstep_f32(0.08, 0.42, ridge + p * 0.28);
            let cov = mix_f32(0.48, 1.0, tuft_mask) * (1.0 - smoothstep_f32(0.76, 1.0, dist));
            let tint = (normal_shade * mix_f32(0.90, 1.08, ridge)).clamp(0.72, 1.18);
            MediaDabModulation { coverage_mul: cov, tint_mul: tint }
        }
        // 3: crayon
        3 => {
            let tooth = fbm_2d(doc_x * 0.32, doc_y * 0.44, seed);
            let threshold = (param_y * (1.12 - p * 0.76)).clamp(0.10, 0.88);
            let grain_mask = smoothstep_f32(threshold - 0.24, threshold + 0.20, tooth);
            let tint = mix_f32(0.92, 1.04, tooth);
            MediaDabModulation { coverage_mul: grain_mask, tint_mul: tint }
        }
        // 4: pencil
        4 => {
            let dir_x = along * 0.62 + doc_x * 0.52;
            let dir_y = local_y * 0.95 + doc_y * 0.68;
            let tooth = value_noise_2d(dir_x, dir_y, seed) * 0.55
                + value_noise_2d(dir_x * 2.41 + 3.7, dir_y * 2.41 - 9.1, seed ^ 0x517c_c1b7u32) * 0.45;
            let threshold = (param_y * (1.06 - p * 0.68)).clamp(0.06, 0.86);
            let grain_mask = smoothstep_f32(threshold - 0.12, threshold + 0.12, tooth);
            let graphite_sheen = (1.0 + (tooth - 0.5) * 0.12 * p).clamp(0.88, 1.08);
            MediaDabModulation { coverage_mul: grain_mask, tint_mul: graphite_sheen }
        }
        // 5: marker
        5 => {
            let felt = value_noise_2d(
                along * 0.85 + doc_x * 0.12,
                local_y * 6.5 + doc_y * 0.12,
                seed,
            );
            let bleed_rim = smoothstep_f32(0.74, 0.96, dist) * (1.0 - smoothstep_f32(0.96, 1.0, dist));
            let cov = mix_f32(0.92, 1.03, felt) * (1.0 + bleed_rim * 0.14);
            let tint = mix_f32(0.96, 1.02, felt) * (1.0 - bleed_rim * 0.06);
            MediaDabModulation { coverage_mul: cov, tint_mul: tint }
        }
        // 6: airbrush
        6 => {
            let f = flow.clamp(0.0, 1.0);
            let h = hardness.clamp(0.0, 1.0);
            let gauss = exp_neg_approx(dist * dist * (2.6 + (1.0 - h) * 2.2));
            let dither = (hash2_u32(doc_x, doc_y, seed) - 0.5) * 0.08;
            let cov = (gauss * f + dither * f).clamp(0.0, 1.0);
            let tint = 1.0 + dither * 0.25;
            MediaDabModulation { coverage_mul: cov, tint_mul: tint }
        }
        _ => MediaDabModulation { coverage_mul: 1.0, tint_mul: 1.0 },
    }
}

/// Batch evaluates WGSL-parity procedural dab modulation (`mode 1..6`).
/// `inputs_5f32`: `[doc_x, doc_y, local_x, local_y, along]` per sample.
/// `out_2f32`: `[coverage_mul, tint_mul]` per sample.
#[allow(clippy::too_many_arguments)]
pub fn media_dab_modulate_batch_f32(
    mode: u32,
    seed: u32,
    param_y: f32,
    param_z: f32,
    strength: f32,
    pressure: f32,
    flow: f32,
    hardness: f32,
    inputs_5f32: &[f32],
    out_2f32: &mut [f32],
) -> Result<usize, FastKernelError> {
    if inputs_5f32.len() % MEDIA_DAB_INPUT_STRIDE_F32 != 0 {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let count = inputs_5f32.len() / MEDIA_DAB_INPUT_STRIDE_F32;
    if out_2f32.len() < count * MEDIA_DAB_OUTPUT_STRIDE_F32 {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    for i in 0..count {
        let s = i * MEDIA_DAB_INPUT_STRIDE_F32;
        let m = media_dab_modulate_sample(
            mode,
            seed,
            inputs_5f32[s],
            inputs_5f32[s + 1],
            inputs_5f32[s + 2],
            inputs_5f32[s + 3],
            inputs_5f32[s + 4],
            param_y,
            param_z,
            strength,
            pressure,
            flow,
            hardness,
        );
        let d = i * MEDIA_DAB_OUTPUT_STRIDE_F32;
        out_2f32[d] = m.coverage_mul;
        out_2f32[d + 1] = m.tint_mul;
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_six_modes_produce_distinct_finite_signatures() {
        let mut sigs = [(0.0_f32, 0.0_f32); 6];
        for mode in 1..=6u32 {
            let m = media_dab_modulate_sample(
                mode,
                0x1234_5678,
                14.5,
                22.25,
                0.35,
                0.42,
                1.2,
                0.48,
                9.0,
                0.7,
                0.65,
                0.8,
                0.4,
            );
            assert!(m.coverage_mul.is_finite());
            assert!(m.tint_mul.is_finite());
            sigs[(mode - 1) as usize] = (m.coverage_mul, m.tint_mul);
        }
        // Modes should not collapse to identical defaults.
        let mut distinct = 0;
        for i in 0..6 {
            for j in (i + 1)..6 {
                if (sigs[i].0 - sigs[j].0).abs() > 1e-3 || (sigs[i].1 - sigs[j].1).abs() > 1e-3 {
                    distinct += 1;
                }
            }
        }
        assert!(distinct >= 12, "expected distinct signatures across 6 modes, got {distinct}");
    }
}
