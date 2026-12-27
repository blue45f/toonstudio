//! Luminous ribbon geometry kernel (`#![forbid(unsafe_code)]`, `no_std` safe).
//!
//! Matches `apps/web/src/domains/creator/brush/studio-fx-brush-luminous-geometry.ts`:
//! - Precomputed 24-gon round-cap cos/sin LUT (zero runtime trig per cap).
//! - Stroke-extruded quad emission with winding normalization for `nonzero` union fills.
//! - Fixed-point 1/10,000 quantization avoiding negative zero.

#![forbid(unsafe_code)]

use crate::FastKernelError;

pub const LUMINOUS_ROUND_STEPS: usize = 24;
pub const LUMINOUS_ROUND_CAP_FLOATS: usize = LUMINOUS_ROUND_STEPS * 2;
pub const LUMINOUS_QUAD_FLOATS: usize = 8;
pub const LUMINOUS_QUANTIZE_SCALE: f32 = 10_000.0;
const POINT_EPS: f32 = 1e-6;

/// Precomputed `cos(2*pi*i/24)` for `i = 0..24`.
#[allow(clippy::approx_constant, clippy::excessive_precision)]
pub const LUMINOUS_ROUND_COS_24: [f32; LUMINOUS_ROUND_STEPS] = [
    1.000_000_0,
    0.965_925_8,
    0.866_025_4,
    0.707_106_8,
    0.500_000_0,
    0.258_819_04,
    0.000_000_0,
    -0.258_819_04,
    -0.500_000_0,
    -0.707_106_8,
    -0.866_025_4,
    -0.965_925_8,
    -1.000_000_0,
    -0.965_925_8,
    -0.866_025_4,
    -0.707_106_8,
    -0.500_000_0,
    -0.258_819_04,
    0.000_000_0,
    0.258_819_04,
    0.500_000_0,
    0.707_106_8,
    0.866_025_4,
    0.965_925_8,
];

/// Precomputed `sin(2*pi*i/24)` for `i = 0..24`.
#[allow(clippy::approx_constant, clippy::excessive_precision)]
pub const LUMINOUS_ROUND_SIN_24: [f32; LUMINOUS_ROUND_STEPS] = [
    0.000_000_0,
    0.258_819_04,
    0.500_000_0,
    0.707_106_8,
    0.866_025_4,
    0.965_925_8,
    1.000_000_0,
    0.965_925_8,
    0.866_025_4,
    0.707_106_8,
    0.500_000_0,
    0.258_819_04,
    0.000_000_0,
    -0.258_819_04,
    -0.500_000_0,
    -0.707_106_8,
    -0.866_025_4,
    -0.965_925_8,
    -1.000_000_0,
    -0.965_925_8,
    -0.866_025_4,
    -0.707_106_8,
    -0.500_000_0,
    -0.258_819_04,
];

#[inline(always)]
fn round_nearest_ties_to_pos(v: f32) -> f32 {
    if !v.is_finite() {
        return 0.0;
    }
    // Finite f32 with |v| >= 2^23 is already an exact integer; avoids i64 saturation/wrap.
    if v >= 8_388_608.0 || v <= -8_388_608.0 {
        return v;
    }
    let truncated = v as i64;
    let frac = v - truncated as f32;
    if frac >= 0.5 {
        (truncated + 1) as f32
    } else if frac < -0.5 {
        (truncated - 1) as f32
    } else {
        truncated as f32
    }
}

#[inline(always)]
pub fn quantize_luminous_f32(value: f32) -> f32 {
    if !value.is_finite() {
        return 0.0;
    }
    let result =
        round_nearest_ties_to_pos(value * LUMINOUS_QUANTIZE_SCALE) / LUMINOUS_QUANTIZE_SCALE;
    if result == 0.0 {
        0.0
    } else {
        result
    }
}

#[inline(always)]
pub fn signed_polygon_area_f32(points: &[f32]) -> f32 {
    let n = points.len() / 2;
    if n < 3 {
        return 0.0;
    }
    let mut sum = 0.0_f32;
    for i in 0..n {
        let j = (i + 1) % n;
        let x0 = points[i * 2];
        let y0 = points[i * 2 + 1];
        let x1 = points[j * 2];
        let y1 = points[j * 2 + 1];
        sum += x0 * y1 - x1 * y0;
    }
    0.5 * sum
}

/// Ensures polygon vertex winding has non-negative signed area (CCW).
#[inline]
pub fn normalize_ccw_in_place_f32(points: &mut [f32]) {
    if signed_polygon_area_f32(points) < 0.0 {
        let n = points.len() / 2;
        for i in 0..(n / 2) {
            let j = n - 1 - i;
            points.swap(i * 2, j * 2);
            points.swap(i * 2 + 1, j * 2 + 1);
        }
    }
}

/// Extrudes a single tapered ribbon section into an 8-float CCW quad (`[x0,y0,x1,y1,x2,y2,x3,y3]`).
/// Returns `Ok(true)` if emitted, `Ok(false)` if degenerate (length <= `POINT_EPS` or non-positive radii).
pub fn luminous_extrude_section_quad_f32(
    x0: f32,
    y0: f32,
    r0: f32,
    x1: f32,
    y1: f32,
    r1: f32,
    out_xy: &mut [f32; LUMINOUS_QUAD_FLOATS],
) -> Result<bool, FastKernelError> {
    if !x0.is_finite()
        || !y0.is_finite()
        || !r0.is_finite()
        || !x1.is_finite()
        || !y1.is_finite()
        || !r1.is_finite()
    {
        return Err(FastKernelError::InvalidParameter);
    }
    let dx = x1 - x0;
    let dy = y1 - y0;
    let len_sq = dx * dx + dy * dy;
    let safe_r0 = r0.max(0.0);
    let safe_r1 = r1.max(0.0);
    if len_sq <= POINT_EPS * POINT_EPS || (safe_r0 <= POINT_EPS && safe_r1 <= POINT_EPS) {
        return Ok(false);
    }
    let inv_len = 1.0 / crate::fast_sqrt_f32(len_sq);
    let nx = -dy * inv_len;
    let ny = dx * inv_len;

    out_xy[0] = quantize_luminous_f32(x0 + nx * safe_r0);
    out_xy[1] = quantize_luminous_f32(y0 + ny * safe_r0);
    out_xy[2] = quantize_luminous_f32(x1 + nx * safe_r1);
    out_xy[3] = quantize_luminous_f32(y1 + ny * safe_r1);
    out_xy[4] = quantize_luminous_f32(x1 - nx * safe_r1);
    out_xy[5] = quantize_luminous_f32(y1 - ny * safe_r1);
    out_xy[6] = quantize_luminous_f32(x0 - nx * safe_r0);
    out_xy[7] = quantize_luminous_f32(y0 - ny * safe_r0);
    normalize_ccw_in_place_f32(out_xy);
    Ok(true)
}

/// Emits a 24-vertex CCW round cap polygon (`48` floats) using the precomputed LUT.
/// Returns `Ok(true)` if emitted, `Ok(false)` if `radius <= POINT_EPS`.
pub fn luminous_emit_round_cap_f32(
    cx: f32,
    cy: f32,
    radius: f32,
    out_xy: &mut [f32; LUMINOUS_ROUND_CAP_FLOATS],
) -> Result<bool, FastKernelError> {
    if !cx.is_finite() || !cy.is_finite() || !radius.is_finite() {
        return Err(FastKernelError::InvalidParameter);
    }
    if radius <= POINT_EPS {
        return Ok(false);
    }
    for i in 0..LUMINOUS_ROUND_STEPS {
        out_xy[i * 2] = quantize_luminous_f32(cx + LUMINOUS_ROUND_COS_24[i] * radius);
        out_xy[i * 2 + 1] = quantize_luminous_f32(cy + LUMINOUS_ROUND_SIN_24[i] * radius);
    }
    normalize_ccw_in_place_f32(out_xy);
    Ok(true)
}

/// Batch extrudes `N` sections (`stride = 6`: `[x0, y0, r0, x1, y1, r1]`) into `N * 8` floats.
/// Returns the count of emitted non-degenerate quads.
pub fn luminous_extrude_sections_batch_f32(
    sections_6f32: &[f32],
    out_quads_8f32: &mut [f32],
) -> Result<usize, FastKernelError> {
    if !sections_6f32.len().is_multiple_of(6) {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let count = sections_6f32.len() / 6;
    if out_quads_8f32.len() < count * LUMINOUS_QUAD_FLOATS {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        return crate::simd_drawing_hotpath::wasm_simd::luminous_extrude_sections_batch_simd(
            sections_6f32,
            out_quads_8f32,
        );
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let mut emitted = 0usize;
        let mut tmp = [0.0_f32; LUMINOUS_QUAD_FLOATS];
        for i in 0..count {
            let s = i * 6;
            let ok = luminous_extrude_section_quad_f32(
                sections_6f32[s],
                sections_6f32[s + 1],
                sections_6f32[s + 2],
                sections_6f32[s + 3],
                sections_6f32[s + 4],
                sections_6f32[s + 5],
                &mut tmp,
            )?;
            if ok {
                let dst = emitted * LUMINOUS_QUAD_FLOATS;
                out_quads_8f32[dst..dst + LUMINOUS_QUAD_FLOATS].copy_from_slice(&tmp);
                emitted += 1;
            }
        }
        Ok(emitted)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extrudes_ccw_quad_and_skips_degenerate() {
        let mut q = [0.0_f32; LUMINOUS_QUAD_FLOATS];
        let emitted =
            luminous_extrude_section_quad_f32(0.0, 0.0, 5.0, 10.0, 0.0, 5.0, &mut q).unwrap();
        assert!(emitted);
        assert!(signed_polygon_area_f32(&q) > 0.0);

        let skipped =
            luminous_extrude_section_quad_f32(3.0, 3.0, 5.0, 3.0, 3.0, 5.0, &mut q).unwrap();
        assert!(!skipped);
    }

    #[test]
    fn emits_24_gon_round_cap_ccw() {
        let mut cap = [0.0_f32; LUMINOUS_ROUND_CAP_FLOATS];
        let emitted = luminous_emit_round_cap_f32(10.0, 20.0, 4.0, &mut cap).unwrap();
        assert!(emitted);
        assert!((cap[0] - 14.0).abs() < 1e-3);
        assert!((cap[1] - 20.0).abs() < 1e-3);
        assert!(signed_polygon_area_f32(&cap) > 0.0);
    }

    #[test]
    fn batch_preserves_large_y_and_mixed_vertex_coordinates() {
        let sections = [
            // Lane 0: normal
            0.0_f32, 0.0, 1.0, 10.0, 0.0, 1.0,
            // Lane 1: small x, large y (must not collapse y to 0 on SIMD path)
            10.0, 300_000.0, 1.0, 20.0, 300_000.0, 1.0,
            // Lane 2: small x0/y0, large x1
            10.0, 0.0, 1.0, 250_000.0, 0.0, 1.0,
            // Lane 3: x0 below threshold, x0 + r0 crosses i32 quantization boundary
            214_747.0, 0.0, 2.0, 214_747.0, 10.0, 2.0,
        ];
        let mut out = [0.0_f32; 4 * LUMINOUS_QUAD_FLOATS];
        let emitted = luminous_extrude_sections_batch_f32(&sections, &mut out).unwrap();
        assert_eq!(emitted, 4);
        for lane in 0..4 {
            let mut expected = [0.0_f32; LUMINOUS_QUAD_FLOATS];
            let s = lane * 6;
            assert!(luminous_extrude_section_quad_f32(
                sections[s],
                sections[s + 1],
                sections[s + 2],
                sections[s + 3],
                sections[s + 4],
                sections[s + 5],
                &mut expected,
            )
            .unwrap());
            assert_eq!(&out[lane * 8..(lane + 1) * 8], &expected);
        }
        for vi in 0..4 {
            assert!((out[8 + vi * 2 + 1] - 300_000.0).abs() <= 2.0);
        }
    }

    #[test]
    fn round_and_quantize_handle_large_and_non_finite_values_without_wrap() {
        assert_eq!(round_nearest_ties_to_pos(1e15), 1e15);
        assert_eq!(round_nearest_ties_to_pos(-1e15), -1e15);
        assert_eq!(round_nearest_ties_to_pos(8_388_608.0), 8_388_608.0);
        assert_eq!(round_nearest_ties_to_pos(-8_388_608.0), -8_388_608.0);
        assert_eq!(round_nearest_ties_to_pos(8_388_607.5), 8_388_608.0);
        assert_eq!(round_nearest_ties_to_pos(-8_388_607.5), -8_388_607.0);
        assert_eq!(round_nearest_ties_to_pos(0.5), 1.0);
        assert_eq!(round_nearest_ties_to_pos(-0.5), 0.0);
        assert_eq!(round_nearest_ties_to_pos(f32::NAN), 0.0);
        assert_eq!(round_nearest_ties_to_pos(f32::INFINITY), 0.0);
        assert_eq!(round_nearest_ties_to_pos(f32::NEG_INFINITY), 0.0);

        let pos_big = quantize_luminous_f32(1e15);
        assert!(pos_big.is_finite() && pos_big > 0.0);
        assert!((pos_big - 1e15).abs() <= 1e15 * 1e-6);

        let neg_big = quantize_luminous_f32(-1e15);
        assert!(neg_big.is_finite() && neg_big < 0.0);
        assert!((neg_big + 1e15).abs() <= 1e15 * 1e-6);

        assert_eq!(quantize_luminous_f32(8_388_608.0), 8_388_608.0);
        assert_eq!(quantize_luminous_f32(-8_388_608.0), -8_388_608.0);
        // `8_388_607.5 * 10_000.0` rounds in f32 (ULP 8192) to `83_886_071_808.0`, so `/ 10_000.0` yields `±8_388_607.0`.
        assert_eq!(quantize_luminous_f32(8_388_607.5), 8_388_607.0);
        assert_eq!(quantize_luminous_f32(-8_388_607.5), -8_388_607.0);
        assert_eq!(quantize_luminous_f32(0.5), 0.5);
        assert_eq!(quantize_luminous_f32(-0.5), -0.5);
        assert_eq!(quantize_luminous_f32(f32::NAN), 0.0);
        assert_eq!(quantize_luminous_f32(f32::INFINITY), 0.0);
        assert_eq!(quantize_luminous_f32(f32::NEG_INFINITY), 0.0);
        assert_eq!(quantize_luminous_f32(-0.0).to_bits(), 0.0_f32.to_bits());
        assert_eq!(
            quantize_luminous_f32(-0.000_01).to_bits(),
            0.0_f32.to_bits()
        );
    }
}
