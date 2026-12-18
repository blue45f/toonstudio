//! Zero-allocation hybrid stroke & packed dab pipeline kernel (`no_std` + `simd128` + `memory64`-ready).
//!
//! Frozen 32-byte (`8 x f32`) packed dab layout matching TypeScript `SharedArrayBuffer` SPSC ring
//! and WebGPU WGSL storage buffers 1:1:
//! - `[0]` `x` (doc px)
//! - `[1]` `y` (doc px)
//! - `[2]` `radius` (doc px, `>= 0.25`)
//! - `[3]` `pressure` (`[0.05..=1.0]`)
//! - `[4]` `tilt_x` (`[-1.0..=1.0]`)
//! - `[5]` `tilt_y` (`[-1.0..=1.0]`)
//! - `[6]` `angle` (radians, stroke tangent / twist)
//! - `[7]` `seed_flags` (deterministic packed seed + flags)

#![forbid(unsafe_code)]

use crate::kernels::FastKernelError;

/// Packed dab stride in `f32` elements (`8 x 4 = 32 bytes`, 32B aligned).
pub const PACKED_DAB_STRIDE_F32: usize = 8;

/// Input pointer sample stride in `f32` elements: `[x, y, pressure, tilt_x, tilt_y, dt_sec]`.
pub const INPUT_POINT_STRIDE_F32: usize = 6;

/// Virtual tile edge dimension in pixels (`256x256`).
pub const DIRTY_TILE_SIZE_PX: u32 = 256;

/// Packed 32-byte dab instance matching WebGPU WGSL vertex/storage buffer layout.
#[repr(C, align(32))]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct PackedDabInstance {
    pub x: f32,
    pub y: f32,
    pub radius: f32,
    pub pressure: f32,
    pub tilt_x: f32,
    pub tilt_y: f32,
    pub angle: f32,
    pub seed_flags: f32,
}

/// Configuration for the isotropic 1-Euro filter, spline, taper, and dab emitter.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HybridStrokeConfig {
    pub base_radius: f32,
    pub spacing_ratio: f32,
    pub min_cutoff_hz: f32,
    pub beta_speed: f32,
    pub d_cutoff_hz: f32,
    pub pressure_gamma: f32,
    pub velocity_thinning: f32,
    pub taper_start_px: f32,
    pub taper_end_px: f32,
    pub subdivisions_per_span: u32,
    pub base_seed: u32,
    pub mode_flags: u32,
}

impl Default for HybridStrokeConfig {
    fn default() -> Self {
        Self {
            base_radius: 8.0,
            spacing_ratio: 0.22,
            min_cutoff_hz: 1.5,
            beta_speed: 0.025,
            d_cutoff_hz: 1.0,
            pressure_gamma: 1.0,
            velocity_thinning: 0.12,
            taper_start_px: 0.0,
            taper_end_px: 0.0,
            subdivisions_per_span: 4,
            base_seed: 101,
            mode_flags: 0,
        }
    }
}

/// Streaming isotropic 2D 1-Euro filter state (zero heap allocation).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct OneEuroState2D {
    pub initialized: bool,
    pub prev_x: f32,
    pub prev_y: f32,
    pub prev_dx: f32,
    pub prev_dy: f32,
}

impl OneEuroState2D {
    #[inline]
    pub const fn new() -> Self {
        Self {
            initialized: false,
            prev_x: 0.0,
            prev_y: 0.0,
            prev_dx: 0.0,
            prev_dy: 0.0,
        }
    }

    #[inline]
    fn smoothing_alpha(cutoff_hz: f32, dt_sec: f32) -> f32 {
        let tau = 1.0 / (core::f32::consts::TAU * cutoff_hz.max(0.05));
        let dt = dt_sec.max(1e-4);
        1.0 / (1.0 + tau / dt)
    }

    /// Filters a single `(x, y)` sample isotropically using 2D velocity magnitude.
    #[inline]
    pub fn filter(&mut self, x: f32, y: f32, dt_sec: f32, cfg: &HybridStrokeConfig) -> (f32, f32) {
        if !self.initialized {
            self.initialized = true;
            self.prev_x = x;
            self.prev_y = y;
            self.prev_dx = 0.0;
            self.prev_dy = 0.0;
            return (x, y);
        }
        let dt = dt_sec.clamp(1e-4, 0.25);
        let raw_dx = (x - self.prev_x) / dt;
        let raw_dy = (y - self.prev_y) / dt;
        let a_d = Self::smoothing_alpha(cfg.d_cutoff_hz, dt);
        let edx = self.prev_dx + a_d * (raw_dx - self.prev_dx);
        let edy = self.prev_dy + a_d * (raw_dy - self.prev_dy);
        let speed = sqrt_fast(edx * edx + edy * edy);
        let cutoff = cfg.min_cutoff_hz.max(0.05) + cfg.beta_speed.max(0.0) * speed;
        let alpha = Self::smoothing_alpha(cutoff, dt);
        let fx = self.prev_x + alpha * (x - self.prev_x);
        let fy = self.prev_y + alpha * (y - self.prev_y);
        self.prev_x = fx;
        self.prev_y = fy;
        self.prev_dx = edx;
        self.prev_dy = edy;
        (fx, fy)
    }
}

#[inline]
fn sqrt_fast(v: f32) -> f32 {
    if v <= 0.0 {
        return 0.0;
    }
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        use core::arch::wasm32::{f32x4_extract_lane, f32x4_splat, f32x4_sqrt};
        f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(v)))
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        let mut x = v * 0.5 + 0.5;
        x = 0.5 * (x + v / x);
        x = 0.5 * (x + v / x);
        x = 0.5 * (x + v / x);
        x = 0.5 * (x + v / x);
        x = 0.5 * (x + v / x);
        0.5 * (x + v / x)
    }
}

#[inline]
fn atan2_fast(y: f32, x: f32) -> f32 {
    #[cfg(not(target_family = "wasm"))]
    {
        y.atan2(x)
    }
    #[cfg(target_family = "wasm")]
    {
        // Fast polynomial approximation (|err| < 0.005 rad), zero libm dependency on no_std wasm.
        let abs_y = if y < 0.0 { -y } else { y } + 1e-10;
        let angle = if x >= 0.0 {
            let r = (x - abs_y) / (x + abs_y);
            core::f32::consts::FRAC_PI_4 - core::f32::consts::FRAC_PI_4 * r + 0.273 * r * (1.0 - r.abs())
        } else {
            let r = (x + abs_y) / (abs_y - x);
            3.0 * core::f32::consts::FRAC_PI_4 - core::f32::consts::FRAC_PI_4 * r
        };
        if y < 0.0 { -angle } else { angle }
    }
}

#[inline]
fn powf_positive_fast(base: f32, exp: f32) -> f32 {
    let b = base.clamp(1e-4, 1e6);
    if (exp - 1.0).abs() < 1e-5 {
        return b;
    }
    if (exp - 0.5).abs() < 1e-5 {
        return sqrt_fast(b);
    }
    if (exp - 0.25).abs() < 1e-5 {
        return sqrt_fast(sqrt_fast(b));
    }
    #[cfg(not(target_family = "wasm"))]
    {
        b.powf(exp)
    }
    #[cfg(target_family = "wasm")]
    {
        // Fallback monotone approximation for no_std wasm without libm.
        let t = b.clamp(0.05, 1.0);
        if exp > 1.0 {
            t * t
        } else {
            sqrt_fast(t)
        }
    }
}

/// Evaluates a single centripetal Catmull-Rom (`alpha = 0.5`) span using Barry-Goldman formulation.
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn eval_centripetal_catmull_rom_point(
    p0x: f32, p0y: f32,
    p1x: f32, p1y: f32,
    p2x: f32, p2y: f32,
    p3x: f32, p3y: f32,
    t_norm: f32,
) -> (f32, f32) {
    let d01 = sqrt_fast((p1x - p0x) * (p1x - p0x) + (p1y - p0y) * (p1y - p0y));
    let d12 = sqrt_fast((p2x - p1x) * (p2x - p1x) + (p2y - p1y) * (p2y - p1y));
    let d23 = sqrt_fast((p3x - p2x) * (p3x - p2x) + (p3y - p2y) * (p3y - p2y));
    let dt01 = sqrt_fast(d01).max(1e-4);
    let dt12 = sqrt_fast(d12).max(1e-4);
    let dt23 = sqrt_fast(d23).max(1e-4);

    let t0 = 0.0f32;
    let t1 = t0 + dt01;
    let t2 = t1 + dt12;
    let t3 = t2 + dt23;
    let t = t1 + t_norm.clamp(0.0, 1.0) * (t2 - t1);

    let a1x = ((t1 - t) * p0x + (t - t0) * p1x) / (t1 - t0);
    let a1y = ((t1 - t) * p0y + (t - t0) * p1y) / (t1 - t0);
    let a2x = ((t2 - t) * p1x + (t - t1) * p2x) / (t2 - t1);
    let a2y = ((t2 - t) * p1y + (t - t1) * p2y) / (t2 - t1);
    let a3x = ((t3 - t) * p2x + (t - t2) * p3x) / (t3 - t2);
    let a3y = ((t3 - t) * p2y + (t - t2) * p3y) / (t3 - t2);

    let b1x = ((t2 - t) * a1x + (t - t0) * a2x) / (t2 - t0);
    let b1y = ((t2 - t) * a1y + (t - t0) * a2y) / (t2 - t0);
    let b2x = ((t3 - t) * a2x + (t - t1) * a3x) / (t3 - t1);
    let b2y = ((t3 - t) * a2y + (t - t1) * a3y) / (t3 - t1);

    let cx = ((t2 - t) * b1x + (t - t1) * b2x) / (t2 - t1);
    let cy = ((t2 - t) * b1y + (t - t1) * b2y) / (t2 - t1);
    (cx, cy)
}

/// Sparse `256x256` dirty-tile bounding tracker with zero heap allocation per dab.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct SparseDirtyTileBounds {
    pub has_dirty: bool,
    pub min_tx: i32,
    pub min_ty: i32,
    pub max_tx: i32,
    pub max_ty: i32,
    pub dirty_count: u32,
}

impl SparseDirtyTileBounds {
    #[inline]
    pub const fn new() -> Self {
        Self {
            has_dirty: false,
            min_tx: 0,
            min_ty: 0,
            max_tx: 0,
            max_ty: 0,
            dirty_count: 0,
        }
    }

    #[inline]
    pub fn mark_dab(&mut self, x: f32, y: f32, radius: f32) {
        let r = radius.max(0.25) + 1.0;
        let inv = 1.0 / (DIRTY_TILE_SIZE_PX as f32);
        let x0 = floor_to_i32_no_std((x - r) * inv);
        let y0 = floor_to_i32_no_std((y - r) * inv);
        let x1 = floor_to_i32_no_std((x + r) * inv);
        let y1 = floor_to_i32_no_std((y + r) * inv);
        if !self.has_dirty {
            self.has_dirty = true;
            self.min_tx = x0;
            self.min_ty = y0;
            self.max_tx = x1;
            self.max_ty = y1;
        } else {
            if x0 < self.min_tx { self.min_tx = x0; }
            if y0 < self.min_ty { self.min_ty = y0; }
            if x1 > self.max_tx { self.max_tx = x1; }
            if y1 > self.max_ty { self.max_ty = y1; }
        }
        let span_x = (self.max_tx - self.min_tx + 1).max(0) as u32;
        let span_y = (self.max_ty - self.min_ty + 1).max(0) as u32;
        self.dirty_count = span_x.saturating_mul(span_y);
    }
}

/// Evaluates effective dab radius from base size, pressure, velocity thinning, and arc taper.
#[inline]
pub fn evaluate_dab_radius(
    base_radius: f32,
    pressure: f32,
    speed_px_per_sec: f32,
    arc_dist: f32,
    total_arc_dist: f32,
    cfg: &HybridStrokeConfig,
) -> f32 {
    let p_shaped = powf_positive_fast(pressure.clamp(0.05, 1.0), cfg.pressure_gamma.max(0.25));
    let v_norm = (speed_px_per_sec / 2400.0).clamp(0.0, 1.0);
    let v_scale = 1.0 - cfg.velocity_thinning.clamp(0.0, 0.85) * v_norm;
    let mut taper = 1.0f32;
    if cfg.taper_start_px > 0.0 && arc_dist < cfg.taper_start_px {
        taper = taper.min((arc_dist / cfg.taper_start_px).clamp(0.15, 1.0));
    }
    if cfg.taper_end_px > 0.0 && total_arc_dist > 0.0 {
        let remain = total_arc_dist - arc_dist;
        if remain < cfg.taper_end_px {
            taper = taper.min((remain / cfg.taper_end_px).clamp(0.15, 1.0));
        }
    }
    (base_radius * p_shaped * v_scale * taper).max(0.25)
}

/// Filters raw pointer batches via isotropic 1-Euro, evaluates centripetal Catmull-Rom spans,
/// emits arc-length spaced packed 32-byte dabs into `out_dabs`, and updates `dirty_bounds`.
///
/// Zero heap allocations occur inside this hot loop.
pub fn hybrid_stroke_emit_packed_dabs_f32(
    input_points: &[f32],
    point_count: usize,
    cfg: &HybridStrokeConfig,
    out_dabs: &mut [f32],
    dirty_bounds: &mut SparseDirtyTileBounds,
) -> Result<usize, FastKernelError> {
    if point_count == 0 {
        return Ok(0);
    }
    let required_in = point_count
        .checked_mul(INPUT_POINT_STRIDE_F32)
        .ok_or(FastKernelError::BufferLengthMismatch)?;
    if input_points.len() < required_in {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    let max_dabs = out_dabs.len() / PACKED_DAB_STRIDE_F32;
    if max_dabs == 0 {
        return Ok(0);
    }

    let subs = cfg.subdivisions_per_span.clamp(1, 16) as usize;
    let base_r = cfg.base_radius.max(0.25);
    let spacing_px = (base_r * 2.0 * cfg.spacing_ratio.clamp(0.05, 2.0)).max(0.5);

    let mut filter = OneEuroState2D::new();
    let mut ring_x = [0.0f32; 4];
    let mut ring_y = [0.0f32; 4];
    let mut ring_p = [0.5f32; 4];
    let mut ring_tx = [0.0f32; 4];
    let mut ring_ty = [0.0f32; 4];
    let mut ring_dt = [0.008f32; 4];

    let mut out_count = 0usize;
    let mut arc_accum = spacing_px; // emit initial dab immediately
    let mut total_arc = 0.0f32;
    let mut last_x = 0.0f32;
    let mut last_y = 0.0f32;
    let mut has_last = false;

    for i in 0..point_count {
        let base = i * INPUT_POINT_STRIDE_F32;
        let rx = input_points[base];
        let ry = input_points[base + 1];
        let rp = input_points[base + 2].clamp(0.05, 1.0);
        let rtx = input_points[base + 3].clamp(-1.0, 1.0);
        let rty = input_points[base + 4].clamp(-1.0, 1.0);
        let dt = input_points[base + 5].clamp(1e-4, 0.25);
        if !rx.is_finite() || !ry.is_finite() {
            return Err(FastKernelError::InvalidParameter);
        }

        let (fx, fy) = filter.filter(rx, ry, dt, cfg);
        if i == 0 {
            for k in 0..4 {
                ring_x[k] = fx;
                ring_y[k] = fy;
                ring_p[k] = rp;
                ring_tx[k] = rtx;
                ring_ty[k] = rty;
                ring_dt[k] = dt;
            }
        } else {
            ring_x[0] = ring_x[1];
            ring_x[1] = ring_x[2];
            ring_x[2] = ring_x[3];
            ring_x[3] = fx;
            ring_y[0] = ring_y[1];
            ring_y[1] = ring_y[2];
            ring_y[2] = ring_y[3];
            ring_y[3] = fy;
            ring_p[0] = ring_p[1];
            ring_p[1] = ring_p[2];
            ring_p[2] = ring_p[3];
            ring_p[3] = rp;
            ring_tx[0] = ring_tx[1];
            ring_tx[1] = ring_tx[2];
            ring_tx[2] = ring_tx[3];
            ring_tx[3] = rtx;
            ring_ty[0] = ring_ty[1];
            ring_ty[1] = ring_ty[2];
            ring_ty[2] = ring_ty[3];
            ring_ty[3] = rty;
            ring_dt[0] = ring_dt[1];
            ring_dt[1] = ring_dt[2];
            ring_dt[2] = ring_dt[3];
            ring_dt[3] = dt;
        }

        let span_steps = if i == 0 { 1 } else { subs };
        for s in 0..span_steps {
            let t = if i == 0 { 1.0 } else { (s + 1) as f32 / (span_steps as f32) };
            let (sx, sy) = if i == 0 {
                (fx, fy)
            } else {
                eval_centripetal_catmull_rom_point(
                    ring_x[0], ring_y[0],
                    ring_x[1], ring_y[1],
                    ring_x[2], ring_y[2],
                    ring_x[3], ring_y[3],
                    t,
                )
            };
            let sp = ring_p[1] + (ring_p[2] - ring_p[1]) * t;
            let stx = ring_tx[1] + (ring_tx[2] - ring_tx[1]) * t;
            let sty = ring_ty[1] + (ring_ty[2] - ring_ty[1]) * t;

            let dx = if has_last { sx - last_x } else { 0.0 };
            let dy = if has_last { sy - last_y } else { 0.0 };
            let seg_len = sqrt_fast(dx * dx + dy * dy);
            let seg_dt = (ring_dt[2] / (span_steps as f32)).max(1e-4);
            let speed = if has_last { seg_len / seg_dt } else { 0.0 };
            total_arc += seg_len;
            arc_accum += seg_len;

            if arc_accum >= spacing_px && out_count < max_dabs {
                let angle = if seg_len > 1e-4 { atan2_fast(dy, dx) } else { 0.0 };
                let radius = evaluate_dab_radius(base_r, sp, speed, total_arc, 0.0, cfg);
                let out_base = out_count * PACKED_DAB_STRIDE_F32;
                let seed_val = cfg.base_seed.wrapping_add(out_count as u32) ^ cfg.mode_flags;
                out_dabs[out_base] = sx;
                out_dabs[out_base + 1] = sy;
                out_dabs[out_base + 2] = radius;
                out_dabs[out_base + 3] = sp;
                out_dabs[out_base + 4] = stx;
                out_dabs[out_base + 5] = sty;
                out_dabs[out_base + 6] = angle;
                out_dabs[out_base + 7] = (seed_val & 0x00ff_ffff) as f32;
                dirty_bounds.mark_dab(sx, sy, radius);
                out_count += 1;
                arc_accum = 0.0;
            }
            last_x = sx;
            last_y = sy;
            has_last = true;
        }
    }

    Ok(out_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emits_packed_dabs_and_tracks_dirty_tiles() {
        let cfg = HybridStrokeConfig::default();
        let mut input = [0.0f32; 8 * INPUT_POINT_STRIDE_F32];
        for i in 0..8 {
            let b = i * INPUT_POINT_STRIDE_F32;
            input[b] = i as f32 * 48.0;
            input[b + 1] = (i as f32 * 0.4).sin() * 12.0 + 128.0;
            input[b + 2] = 0.5 + 0.05 * i as f32;
            input[b + 3] = 0.1;
            input[b + 4] = -0.1;
            input[b + 5] = 0.008;
        }
        let mut out = [0.0f32; 256 * PACKED_DAB_STRIDE_F32];
        let mut dirty = SparseDirtyTileBounds::new();
        let count = hybrid_stroke_emit_packed_dabs_f32(&input, 8, &cfg, &mut out, &mut dirty).unwrap();
        assert!(count >= 8, "expected continuous dab emission, got {count}");
        assert!(dirty.has_dirty);
        assert!(dirty.dirty_count >= 2);
        assert!(out[2] >= 0.25);
    }

    #[test]
    fn one_euro_reduces_high_frequency_jitter() {
        let cfg = HybridStrokeConfig::default();
        let mut state = OneEuroState2D::new();
        let mut raw_energy = 0.0f32;
        let mut filt_energy = 0.0f32;
        let mut prev_r = 0.0f32;
        let mut prev_f = 0.0f32;
        for i in 0..60 {
            let jitter = if i % 2 == 0 { 1.5 } else { -1.5 };
            let rx = i as f32 * 0.5;
            let ry = jitter;
            let (_, fy) = state.filter(rx, ry, 0.004, &cfg);
            if i > 2 {
                raw_energy += (ry - prev_r).abs();
                filt_energy += (fy - prev_f).abs();
            }
            prev_r = ry;
            prev_f = fy;
        }
        assert!(filt_energy < raw_energy * 0.35, "expected significant jitter attenuation");
    }

    #[test]
    fn centripetal_catmull_rom_interpolates_endpoints() {
        let (x0, y0) = eval_centripetal_catmull_rom_point(0.0, 0.0, 10.0, 20.0, 40.0, 25.0, 60.0, 5.0, 0.0);
        let (x1, y1) = eval_centripetal_catmull_rom_point(0.0, 0.0, 10.0, 20.0, 40.0, 25.0, 60.0, 5.0, 1.0);
        assert!((x0 - 10.0).abs() < 1e-3 && (y0 - 20.0).abs() < 1e-3);
        assert!((x1 - 40.0).abs() < 1e-3 && (y1 - 25.0).abs() < 1e-3);
    }
}

#[inline]
fn floor_to_i32_no_std(v: f32) -> i32 {
    let i = v as i32;
    if (i as f32) > v { i - 1 } else { i }
}
