//! 6-mode procedural media dab modulation kernel (`#![forbid(unsafe_code)]`, `no_std` safe).
//!
//! Matches `evaluateStudioWebGpuMediaDabModulation` in
//! `apps/web/src/domains/creator/render/studio-webgpu-media-dab-wgsl.ts`.

#![forbid(unsafe_code)]

use crate::FastKernelError;

pub const MEDIA_DAB_INPUT_STRIDE_F32: usize = 5; // [doc_x, doc_y, local_x, local_y, angle]
pub const MEDIA_DAB_OUTPUT_STRIDE_F32: usize = 2; // [coverage_mul, tint_mul]

#[inline(always)]
fn clamp_f32(value: f32, min: f32, max: f32) -> f32 {
    if value < min {
        min
    } else if value > max {
        max
    } else {
        value
    }
}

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
    let denom = edge1 - edge0;
    let t = clamp_f32(
        if denom == 0.0 {
            0.0
        } else {
            (x - edge0) / denom
        },
        0.0,
        1.0,
    );
    t * t * (3.0 - 2.0 * t)
}

#[inline(always)]
fn mix_f32(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

/// Matches TypeScript `hash2Cpu`.
#[inline(always)]
pub fn hash2_u32(ix: i32, iy: i32, seed: u32) -> f32 {
    let mut h =
        seed ^ (ix as u32).wrapping_mul(0x9e37_79b1) ^ (iy as u32).wrapping_mul(0x85eb_ca77);
    h ^= h >> 16;
    h = h.wrapping_mul(0x7feb_352d);
    h ^= h >> 15;
    h = h.wrapping_mul(0x846c_a68b);
    h ^= h >> 16;
    (h as f32) / 4_294_967_296.0
}

#[inline(always)]
pub fn value_noise_2d(x: f32, y: f32, seed: u32) -> f32 {
    let ix = floor_f32(x) as i32;
    let iy = floor_f32(y) as i32;
    let fx = x - ix as f32;
    let fy = y - iy as f32;
    let ux = fx * fx * (3.0 - 2.0 * fx);
    let uy = fy * fy * (3.0 - 2.0 * fy);
    let a = hash2_u32(ix, iy, seed);
    let b = hash2_u32(ix + 1, iy, seed);
    let c = hash2_u32(ix, iy + 1, seed);
    let d = hash2_u32(ix + 1, iy + 1, seed);
    a + (b - a) * ux + ((c - a) + (a - b - c + d) * ux) * uy
}

#[inline(always)]
pub fn fbm_2d(x: f32, y: f32, seed: u32) -> f32 {
    let n0 = value_noise_2d(x, y, seed);
    let n1 = value_noise_2d(x * 2.07 + 13.1, y * 2.07 + 7.7, seed ^ 0x517c_c1b7);
    let n2 = value_noise_2d(x * 4.19 - 5.3, y * 4.19 + 19.4, seed ^ 0x27d4_eb2f);
    n0 * 0.56 + n1 * 0.3 + n2 * 0.14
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
    angle_rad: f32,
    paper_tooth_threshold: f32,
    bristle_rake_count: f32,
    wet_edge_strength: f32,
    relief_lighting_strength: f32,
    pressure: f32,
) -> MediaDabModulation {
    let p = clamp_f32(pressure, 0.05, 1.0);

    match mode {
        1 => {
            let dist = crate::fast_sqrt_f32(local_x * local_x + local_y * local_y);
            let tooth = fbm_2d(doc_x * 0.24, doc_y * 0.24, seed);
            let edge_warp =
                (value_noise_2d(doc_x * 0.16, doc_y * 0.16, seed ^ 0x9e37_79b1) - 0.5) * 0.16;
            let warped_dist = clamp_f32(dist + edge_warp, 0.0, 1.0);
            let wet_rim = smoothstep_f32(0.54, 0.92, warped_dist)
                * (1.0 - smoothstep_f32(0.92, 1.0, warped_dist));
            let strength = clamp_f32(wet_edge_strength, 0.0, 1.5);
            MediaDabModulation {
                coverage_mul: mix_f32(0.72, 1.18, 1.0 - tooth) * (1.0 + strength * 0.78 * wet_rim),
                tint_mul: mix_f32(1.0, 0.80, wet_rim * strength) * mix_f32(0.94, 1.04, tooth),
            }
        }
        2 => {
            let dist = crate::fast_sqrt_f32(local_x * local_x + local_y * local_y);
            let (sa, ca) = crate::sin_cos_f32(angle_rad);
            let along = local_x * ca + local_y * sa;
            let rot_y = -local_x * sa + local_y * ca;
            let rake_freq = bristle_rake_count.max(5.0);
            let drag_noise =
                value_noise_2d(along * 2.5 + doc_x * 0.08, rot_y * 0.6 + doc_y * 0.08, seed);
            let phase1 = rot_y * rake_freq * core::f32::consts::PI + drag_noise * 2.3;
            let phase2 =
                rot_y * rake_freq * 2.13 * core::f32::consts::PI - drag_noise * 1.4 + along * 0.9;
            let (sin1, cos1) = crate::sin_cos_f32(phase1);
            let (sin2, cos2) = crate::sin_cos_f32(phase2);
            let ridge = clamp_f32(
                0.62 * (0.5 + 0.5 * sin1) + 0.38 * (0.5 + 0.5 * sin2),
                0.0,
                1.0,
            );
            let ridge_slope = clamp_f32(0.62 * cos1 + 0.38 * cos2, -1.0, 1.0);
            let normal_shade =
                1.0 + ridge_slope * relief_lighting_strength * clamp_f32(p, 0.25, 1.0);
            let tuft_mask = smoothstep_f32(0.08, 0.42, ridge + p * 0.28);
            MediaDabModulation {
                coverage_mul: mix_f32(0.48, 1.0, tuft_mask)
                    * (1.0 - smoothstep_f32(0.76, 1.0, dist)),
                tint_mul: clamp_f32(normal_shade * mix_f32(0.90, 1.08, ridge), 0.72, 1.18),
            }
        }
        3 => {
            let tooth = fbm_2d(doc_x * 0.32, doc_y * 0.44, seed);
            let threshold = clamp_f32(paper_tooth_threshold * (1.12 - p * 0.76), 0.10, 0.88);
            MediaDabModulation {
                coverage_mul: smoothstep_f32(threshold - 0.24, threshold + 0.20, tooth),
                tint_mul: mix_f32(0.92, 1.04, tooth),
            }
        }
        5 => {
            let dist = crate::fast_sqrt_f32(local_x * local_x + local_y * local_y);
            let (sa, ca) = crate::sin_cos_f32(angle_rad);
            let along = local_x * ca + local_y * sa;
            let rot_y = -local_x * sa + local_y * ca;
            let felt = value_noise_2d(
                along * 0.85 + doc_x * 0.12,
                rot_y * 6.5 + doc_y * 0.12,
                seed,
            );
            let bleed_rim =
                smoothstep_f32(0.74, 0.96, dist) * (1.0 - smoothstep_f32(0.96, 1.0, dist));
            MediaDabModulation {
                coverage_mul: mix_f32(0.92, 1.03, felt) * (1.0 + bleed_rim * 0.14),
                tint_mul: mix_f32(0.96, 1.02, felt) * (1.0 - bleed_rim * 0.06),
            }
        }
        6 => {
            let dither =
                (hash2_u32(floor_f32(doc_x) as i32, floor_f32(doc_y) as i32, seed) - 0.5) * 0.08;
            MediaDabModulation {
                coverage_mul: clamp_f32(1.0 + dither, 0.0, 1.0),
                tint_mul: 1.0 + dither * 0.25,
            }
        }
        _ => {
            let (sa, ca) = crate::sin_cos_f32(angle_rad);
            let along = local_x * ca + local_y * sa;
            let rot_y = -local_x * sa + local_y * ca;
            let dir_x = along * 0.62 + doc_x * 0.52;
            let dir_y = rot_y * 0.95 + doc_y * 0.68;
            let tooth = value_noise_2d(dir_x, dir_y, seed) * 0.55
                + value_noise_2d(dir_x * 2.41 + 3.7, dir_y * 2.41 - 9.1, seed ^ 0x517c_c1b7) * 0.45;
            let threshold = clamp_f32(paper_tooth_threshold * (1.06 - p * 0.68), 0.06, 0.86);
            MediaDabModulation {
                coverage_mul: smoothstep_f32(threshold - 0.12, threshold + 0.12, tooth),
                tint_mul: clamp_f32(1.0 + (tooth - 0.5) * 0.12 * p, 0.88, 1.08),
            }
        }
    }
}

/// Batch evaluates current CPU media dab modulation (`mode 1..6`).
/// `inputs_5f32`: `[doc_x, doc_y, local_x, local_y, angle]` per sample.
/// `out_2f32`: `[coverage_mul, tint_mul]` per sample.
#[allow(clippy::too_many_arguments)]
pub fn media_dab_modulate_batch_f32(
    mode: u32,
    seed: u32,
    paper_tooth_threshold: f32,
    bristle_rake_count: f32,
    wet_edge_strength: f32,
    relief_lighting_strength: f32,
    pressure: f32,
    inputs_5f32: &[f32],
    out_2f32: &mut [f32],
) -> Result<usize, FastKernelError> {
    if !inputs_5f32.len().is_multiple_of(MEDIA_DAB_INPUT_STRIDE_F32) {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let count = inputs_5f32.len() / MEDIA_DAB_INPUT_STRIDE_F32;
    if out_2f32.len() < count * MEDIA_DAB_OUTPUT_STRIDE_F32 {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    if crate::simd_drawing_hotpath::wasm_simd::media_dab_modulate_batch_simd_no_trig(
        mode,
        seed,
        paper_tooth_threshold,
        wet_edge_strength,
        pressure,
        inputs_5f32,
        out_2f32,
    ) {
        return Ok(count);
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
            paper_tooth_threshold,
            bristle_rake_count,
            wet_edge_strength,
            relief_lighting_strength,
            pressure,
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
                mode, 101, 14.5, 22.25, 0.35, 0.42, 0.4, 0.48, 11.0, 0.78, 0.14, 0.55,
            );
            assert!(m.coverage_mul.is_finite());
            assert!(m.tint_mul.is_finite());
            sigs[(mode - 1) as usize] = (m.coverage_mul, m.tint_mul);
        }
        let mut distinct = 0;
        for i in 0..6 {
            for j in (i + 1)..6 {
                if (sigs[i].0 - sigs[j].0).abs() > 1e-3 || (sigs[i].1 - sigs[j].1).abs() > 1e-3 {
                    distinct += 1;
                }
            }
        }
        assert!(
            distinct >= 12,
            "expected distinct signatures across 6 modes, got {distinct}"
        );
    }
}
