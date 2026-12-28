//! Oil bristle fixed-anchor banding & wet-into-wet envelope kernel (`#![forbid(unsafe_code)]`, `no_std` safe).
//!
//! Matches `apps/web/src/domains/creator/brush/studio-oil-ribbon-fixed-anchor.ts`:
//! - Schmitt-trigger hysteresis band assignment (`Int8Array` compatible `-1` on dry liftoff).
//! - Fixed width bucket binning (`WIDTH_BUCKET = 4.0`, `WIDTH_BUCKETS = 8`).
//! - Wet-into-wet deposit & pickup envelope computation with zero heap allocations.

#![forbid(unsafe_code)]

use crate::FastKernelError;

pub const OIL_FIXED_MAX_LOAD: f32 = 0.62;
pub const OIL_WIDTH_BUCKET_SIZE: f32 = 4.0;
pub const OIL_WIDTH_BUCKETS: usize = 8;

/// Computes Schmitt-trigger hysteresis load bands and width buckets for a single bristle hair.
///
/// Output semantics:
/// - `out_bands[i] == -1` and `out_width_buckets[i] == -1` when normalized load `< dry_liftoff`.
/// - Otherwise `out_bands[i]` is in `0..load_bands` and `out_width_buckets[i]` is in `0..OIL_WIDTH_BUCKETS`.
///
/// Returns the number of active (non-liftoff) runs.
pub fn oil_band_runs_i8(
    loads: &[f32],
    widths: &[f32],
    load_bands: i32,
    dry_liftoff: f32,
    hysteresis: f32,
    out_bands: &mut [i8],
    out_width_buckets: &mut [i8],
) -> Result<usize, FastKernelError> {
    let n = loads.len();
    if widths.len() != n || out_bands.len() < n || out_width_buckets.len() < n {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if load_bands <= 0 || load_bands > 64 || !dry_liftoff.is_finite() || !hysteresis.is_finite() {
        return Err(FastKernelError::InvalidParameter);
    }
    let inv = 1.0_f32 / OIL_FIXED_MAX_LOAD;
    let max_band = load_bands - 1;
    let mut held: i32 = -1;
    let mut active = 0usize;

    for i in 0..n {
        let load = loads[i];
        let width = widths[i];
        if !load.is_finite() || !width.is_finite() {
            return Err(FastKernelError::InvalidParameter);
        }
        let norm = load * inv;
        if norm < dry_liftoff {
            held = -1;
            out_bands[i] = -1;
            out_width_buckets[i] = -1;
            continue;
        }
        let sc = norm * load_bands as f32;
        let raw_i = if sc <= 0.0 {
            0
        } else if sc >= max_band as f32 {
            max_band
        } else {
            sc as i32
        };
        let band = if held < 0
            || (raw_i > held && sc >= (held + 1) as f32 + hysteresis)
            || (raw_i < held && sc <= held as f32 - hysteresis)
        {
            raw_i
        } else {
            held
        };
        held = band;

        let wb_f = width.max(0.0) / OIL_WIDTH_BUCKET_SIZE;
        let wb = if wb_f >= (OIL_WIDTH_BUCKETS - 1) as f32 {
            (OIL_WIDTH_BUCKETS - 1) as i8
        } else {
            wb_f as i8
        };

        out_bands[i] = band as i8;
        out_width_buckets[i] = wb;
        active += 1;
    }

    Ok(active)
}

/// Computes oil wet-into-wet deposit & pickup envelope scalars per run.
pub fn oil_wet_into_wet_envelope_f32(
    loads: &[f32],
    pressures: &[f32],
    wetness: f32,
    out_deposit: &mut [f32],
    out_pickup: &mut [f32],
) -> Result<usize, FastKernelError> {
    let n = loads.len();
    if pressures.len() != n || out_deposit.len() < n || out_pickup.len() < n {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !wetness.is_finite() {
        return Err(FastKernelError::InvalidParameter);
    }
    let w = wetness.clamp(0.0, 1.0);
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        crate::simd_drawing_hotpath::wasm_simd::oil_wet_into_wet_envelope_simd(
            loads,
            pressures,
            w,
            &mut out_deposit[..n],
            &mut out_pickup[..n],
        );
        return Ok(n);
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        for i in 0..n {
            let load = (loads[i] / OIL_FIXED_MAX_LOAD).clamp(0.0, 1.0);
            let p = pressures[i].clamp(0.0, 1.0);
            let deposit = (load * (0.45 + 0.55 * p) * (1.0 - 0.25 * w)).clamp(0.0, 1.0);
            let pickup = (w * (0.35 + 0.65 * p) * (1.0 - 0.50 * load)).clamp(0.0, 1.0);
            out_deposit[i] = deposit;
            out_pickup[i] = pickup;
        }
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hysteresis_prevents_band_chatter_and_resets_on_dry_liftoff() {
        let loads = [0.02, 0.30, 0.32, 0.45, 0.01, 0.31];
        let widths = [1.0, 5.0, 9.0, 40.0, 3.0, 2.0];
        let mut bands = [0_i8; 6];
        let mut buckets = [0_i8; 6];
        let active =
            oil_band_runs_i8(&loads, &widths, 4, 0.08, 0.15, &mut bands, &mut buckets).unwrap();
        assert_eq!(active, 4);
        assert_eq!(bands[0], -1);
        assert_eq!(buckets[0], -1);
        assert_eq!(buckets[3], (OIL_WIDTH_BUCKETS - 1) as i8);
        assert_eq!(bands[4], -1);
        assert!(bands[1] >= 0 && bands[1] == bands[2]);
    }
}
