//! Persistent linear-memory + SIMD128 InkWash zero-velocity fluid solver & Beer–Lambert rasterizer.
//!
//! Keeps `wet`, `wet_scratch`, `pigment`, `pigment_scratch`, `fixed`, 16px block bitmaps,
//! and 1D stencil tables resident inside WASM linear memory so each simulation tick performs
//! zero full-field JS↔WASM copies and `read_dirty_rgba` transfers only the requested clip.

#![deny(unsafe_code)]

use alloc::vec::Vec;
use studio_wasm_ffi_core::ExclusiveCell;

use crate::kernels::FastKernelError;

#[path = "inkwash_fluid_kernel/passes.rs"]
mod passes;

pub const INKWASH_MAX_DIMENSION: usize = 4_096;
const BS: usize = 4;
const BM: usize = 15;
const W_MIN: f64 = 0.015;
const W_MAX: f64 = 0.46;
const IW: f64 = 1.0 / (W_MAX - W_MIN);
const CREEP_REACH_GAIN: f64 = 3.0;
const CREEP_FAR_REACH: f64 = 1.4;
const CREEP_BLEND_GAIN: f64 = 0.29;
const CREEP_BLEND_CEILING: f64 = 0.38;
const FRONT_ADVANCE_GAIN: f64 = 0.105;
const WET_CEILING: f64 = 4.0;
const PIGMENT_CAPILLARY_BASE: f64 = 0.22;
const PIGMENT_CAPILLARY_GAIN: f64 = 0.68;
const PIGMENT_TRANSPORT_BASE: f64 = 6.0;
const PIGMENT_TRANSPORT_BLEED_GAIN: f64 = 9.0;
const PIGMENT_TRANSPORT_CEILING: f64 = 0.24;
const CHROMA_SHIFT_SCALE: f64 = 20.0;
const CHROMA_GREEN_SHIFT_SCALE: f64 = 0.15;
const CHROMA_BLUE_SHIFT_SCALE: f64 = 1.35;
const PIGMENT_DIFFUSION_DT_SCALE: f64 = 9.0;
const PIGMENT_DIFFUSION_CEILING: f64 = 0.28;
const PIGMENT_CHANNEL_CEILING: f64 = 0.92;
const PIGMENT_WHITE_CHANNEL_GAIN: f64 = 1.05;
const MIN_DRY_TIME_S: f64 = 2.0;
const MAX_DRY_TIME_S: f64 = 18.0;
const FIXING_DRY_TIME_S: f64 = 0.25;

const EXP_LUT_MAX: f64 = 12.0;
const EXP_LUT_SIZE: usize = 4_096;
const EXP_LUT_H: f64 = EXP_LUT_MAX / EXP_LUT_SIZE as f64;
const EXP_LUT_SCALE: f64 = EXP_LUT_SIZE as f64 / EXP_LUT_MAX;
const EXP_LUT_H2_HALF: f64 = 0.5 * EXP_LUT_H * EXP_LUT_H;

const HASH_OFFSET: u32 = 0x811c_9dc5;
const HASH_PRIME: u32 = 0x0100_0193;

pub const INKWASH_STEP_FLAG_FIXING: u32 = 1 << 0;
pub const INKWASH_STEP_FLAG_TRANSPORT: u32 = 1 << 1;
pub const INKWASH_STEP_FLAG_HAS_REGION: u32 = 1 << 2;

static EXP_LUT_CELL: ExclusiveCell<Vec<f64>> = ExclusiveCell::new(Vec::new());

#[inline]
pub(super) fn clamp_f64(v: f64, lo: f64, hi: f64) -> f64 {
    if !v.is_finite() || v < lo { lo } else if v > hi { hi } else { v }
}

#[inline]
fn floor_f64(x: f64) -> f64 {
    if !x.is_finite() || x == 0.0 || x.abs() >= 4_503_599_627_370_496.0 {
        return x;
    }
    let f = (x as i64) as f64;
    if f > x { f - 1.0 } else { f }
}

#[inline]
fn ceil_f64(x: f64) -> f64 {
    let f = floor_f64(x);
    if f < x { f + 1.0 } else { f }
}

#[inline]
pub(crate) fn exp_f64(x: f64) -> f64 {
    if x.is_nan() { return f64::NAN; }
    if x >= 709.782_712_893_384 { return f64::INFINITY; }
    if x <= -745.133_219_101_941_2 { return 0.0; }
    if x == 0.0 { return 1.0; }
    const INV_LN2: f64 = core::f64::consts::LOG2_E;
    const LN2_HI: f64 = 6.931_471_803_691_238e-1;
    const LN2_LO: f64 = 1.908_214_929_270_587_7e-10;
    let kf = floor_f64(x * INV_LN2 + 0.5);
    let k = kf as i64;
    let r = (x - kf * LN2_HI) - kf * LN2_LO;
    let mut p = 1.0 / 479_001_600.0;
    p = p * r + 1.0 / 39_916_800.0;
    p = p * r + 1.0 / 3_628_800.0;
    p = p * r + 1.0 / 362_880.0;
    p = p * r + 1.0 / 40_320.0;
    p = p * r + 1.0 / 5_040.0;
    p = p * r + 1.0 / 720.0;
    p = p * r + 1.0 / 120.0;
    p = p * r + 1.0 / 24.0;
    p = p * r + 1.0 / 6.0;
    p = p * r + 0.5;
    p = p * r + 1.0;
    p = p * r + 1.0;
    if k >= -1022 {
        p * f64::from_bits(((k + 1023) as u64) << 52)
    } else {
        let rem = k + 1022;
        if rem < -53 { 0.0 } else { (p * f64::from_bits(1u64 << 52)) * f64::from_bits(((rem + 1023) as u64) << 52) }
    }
}

#[inline]
pub(super) fn sqrt_pair_f64(a: f64, b: f64) -> (f64, f64) {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        #[cfg(target_arch = "wasm32")]
        use core::arch::wasm32::{f64x2, f64x2_extract_lane, f64x2_sqrt};
        #[cfg(target_arch = "wasm64")]
        use core::arch::wasm64::{f64x2, f64x2_extract_lane, f64x2_sqrt};
        let v = f64x2_sqrt(f64x2(a, b));
        return (f64x2_extract_lane::<0>(v), f64x2_extract_lane::<1>(v));
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        (sqrt_scalar_f64(a), sqrt_scalar_f64(b))
    }
}

#[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
#[inline]
fn sqrt_scalar_f64(x: f64) -> f64 {
    if !x.is_finite() || x <= 0.0 { return 0.0; }
    let mut y = f64::from(f32::from_bits(((x as f32).to_bits() >> 1).wrapping_add(0x1fc0_0000)));
    if !y.is_finite() || y <= 0.0 { y = 1.0; }
    for _ in 0..5 { y = 0.5 * (y + x / y); }
    y
}

#[inline]
pub(super) fn byte_clamp(v: f64) -> u8 {
    if !(v > 0.0) { 0 } else if v >= 255.0 { 255 } else { (v + 0.5) as u8 }
}

#[inline]
fn try_zero_vec<T: Copy + Default>(len: usize) -> Result<Vec<T>, FastKernelError> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| FastKernelError::InvalidDimensions)?;
    v.resize(len, T::default());
    Ok(v)
}

#[inline]
fn ensure_len<T: Copy + Default>(v: &mut Vec<T>, len: usize) -> Result<(), FastKernelError> {
    if v.len() < len {
        v.try_reserve(len - v.len()).map_err(|_| FastKernelError::InvalidDimensions)?;
        v.resize(len, T::default());
    }
    Ok(())
}

pub(super) fn with_exp_lut<R>(f: impl FnOnce(&[f64]) -> R) -> Result<R, FastKernelError> {
    let mut lut = EXP_LUT_CELL.lock();
    if lut.len() != EXP_LUT_SIZE {
        lut.try_reserve_exact(EXP_LUT_SIZE).map_err(|_| FastKernelError::InvalidDimensions)?;
        lut.clear();
        for i in 0..EXP_LUT_SIZE {
            lut.push(exp_f64(-(i as f64) * EXP_LUT_H));
        }
    }
    Ok(f(&lut))
}

#[derive(Default)]
pub(super) struct Stencil1D {
    pub(super) a: Vec<usize>,
    pub(super) b: Vec<usize>,
    pub(super) f: Vec<f32>,
}

impl Stencil1D {
    fn build(&mut self, s: usize, e: usize, sz: usize, offset: f64, stride: usize) -> Result<(), FastKernelError> {
        let n = e.saturating_sub(s);
        ensure_len(&mut self.a, n)?;
        ensure_len(&mut self.b, n)?;
        ensure_len(&mut self.f, n)?;
        let inv = 1.0 / sz as f64;
        let max_idx = (sz - 1) as f64;
        for i in 0..n {
            let u = clamp_f64(((s + i) as f64 + 0.5) * inv + offset, 0.0, 1.0);
            let p = clamp_f64(u * sz as f64 - 0.5, 0.0, max_idx);
            let k = floor_f64(p) as usize;
            self.a[i] = k * stride;
            self.b[i] = (k + 1).min(sz - 1) * stride;
            self.f[i] = (p - k as f64) as f32;
        }
        Ok(())
    }
}

#[derive(Default)]
struct InkwashScratch {
    m_c: Vec<u32>,
    a_c: Vec<u32>,
    v_s: Vec<usize>,
    v_e: Vec<usize>,
    p_b: Vec<u8>,
    n_b: Vec<u8>,
    r_o: Vec<u8>,
    p_r: Vec<u8>,
    n_r: Vec<u8>,
    st: [Stencil1D; 8],
}

#[derive(Clone, Copy)]
pub struct InkwashStepParams {
    pub dt: f64,
    pub bleed: f64,
    pub dry_rate: f64,
    pub chromatic_separation: f64,
    pub capillary_creep: f64,
    pub fixing: bool,
    pub transport: bool,
    pub region: Option<(i32, i32, i32, i32)>,
}

#[derive(Clone, Copy)]
pub struct InkwashDisplayParams {
    pub paper: [f64; 3],
    pub strength: f64,
    pub sheen: [f64; 3],
    pub lo: f64,
    pub hi: f64,
}

pub struct InkwashFluidSession {
    pub width: usize,
    pub height: usize,
    pub wet: Vec<f32>,
    pub wet_scratch: Vec<f32>,
    pub pigment: Vec<f32>,
    pub pigment_scratch: Vec<f32>,
    pub fixed: Vec<f32>,
    scratch: InkwashScratch,
}

impl InkwashFluidSession {
    pub fn try_new(width: usize, height: usize) -> Result<Self, FastKernelError> {
        if width == 0 || height == 0 || width > INKWASH_MAX_DIMENSION || height > INKWASH_MAX_DIMENSION {
            return Err(FastKernelError::InvalidDimensions);
        }
        let cells = width.checked_mul(height).ok_or(FastKernelError::InvalidDimensions)?;
        let rgba_len = cells.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
        Ok(Self {
            width,
            height,
            wet: try_zero_vec(cells)?,
            wet_scratch: try_zero_vec(cells)?,
            pigment: try_zero_vec(rgba_len)?,
            pigment_scratch: try_zero_vec(rgba_len)?,
            fixed: try_zero_vec(rgba_len)?,
            scratch: InkwashScratch::default(),
        })
    }

    pub fn retained_bytes(&self) -> usize {
        let mut total = (self.wet.capacity()
            + self.wet_scratch.capacity()
            + self.pigment.capacity()
            + self.pigment_scratch.capacity()
            + self.fixed.capacity())
            * core::mem::size_of::<f32>()
            + (self.scratch.m_c.capacity() + self.scratch.a_c.capacity()) * 4
            + (self.scratch.v_s.capacity() + self.scratch.v_e.capacity()) * core::mem::size_of::<usize>()
            + self.scratch.p_b.capacity()
            + self.scratch.n_b.capacity()
            + self.scratch.r_o.capacity()
            + self.scratch.p_r.capacity()
            + self.scratch.n_r.capacity();
        for s in &self.scratch.st {
            total += (s.a.capacity() + s.b.capacity()) * core::mem::size_of::<usize>() + s.f.capacity() * 4;
        }
        total
    }

    pub fn field_mut_ptr(&mut self, field_id: u32) -> *mut f32 {
        match field_id {
            0 => self.wet.as_mut_ptr(),
            1 => self.wet_scratch.as_mut_ptr(),
            2 => self.pigment.as_mut_ptr(),
            3 => self.pigment_scratch.as_mut_ptr(),
            4 => self.fixed.as_mut_ptr(),
            _ => core::ptr::null_mut(),
        }
    }

    pub fn resize(&mut self, new_width: usize, new_height: usize, offset_x: i32, offset_y: i32) -> Result<(), FastKernelError> {
        if new_width == 0 || new_height == 0 || new_width > INKWASH_MAX_DIMENSION || new_height > INKWASH_MAX_DIMENSION {
            return Err(FastKernelError::InvalidDimensions);
        }
        let cells = new_width.checked_mul(new_height).ok_or(FastKernelError::InvalidDimensions)?;
        let rgba_len = cells.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
        let mut wet = try_zero_vec::<f32>(cells)?;
        let wet_scratch = try_zero_vec::<f32>(cells)?;
        let mut pigment = try_zero_vec::<f32>(rgba_len)?;
        let pigment_scratch = try_zero_vec::<f32>(rgba_len)?;
        let mut fixed = try_zero_vec::<f32>(rgba_len)?;

        let dx = i64::from(offset_x);
        let dy = i64::from(offset_y);
        let src_start_x = 0i64.max(-dx);
        let src_start_y = 0i64.max(-dy);
        let copy_w = (self.width as i64 - src_start_x).min(new_width as i64 - (src_start_x + dx));
        let copy_h = (self.height as i64 - src_start_y).min(new_height as i64 - (src_start_y + dy));
        if copy_w > 0 && copy_h > 0 {
            let dst_x = (src_start_x + dx) as usize;
            let src_x = src_start_x as usize;
            let cw = copy_w as usize;
            let cw4 = cw * 4;
            for row in 0..(copy_h as usize) {
                let sr = (src_start_y as usize + row) * self.width + src_x;
                let dst_y = (src_start_y + row as i64 + dy) as usize;
                let dr = dst_y * new_width + dst_x;
                wet[dr..dr + cw].copy_from_slice(&self.wet[sr..sr + cw]);
                pigment[dr * 4..dr * 4 + cw4].copy_from_slice(&self.pigment[sr * 4..sr * 4 + cw4]);
                fixed[dr * 4..dr * 4 + cw4].copy_from_slice(&self.fixed[sr * 4..sr * 4 + cw4]);
            }
        }
        self.width = new_width;
        self.height = new_height;
        self.wet = wet;
        self.wet_scratch = wet_scratch;
        self.pigment = pigment;
        self.pigment_scratch = pigment_scratch;
        self.fixed = fixed;
        Ok(())
    }

    pub fn deposit_stamp(&mut self, x: f64, y: f64, radius: f64, p0: f64, p1: f64, p2: f64, wetness: f64) -> usize {
        if !x.is_finite() || !y.is_finite() { return 0; }
        let r = if radius.is_finite() && radius > 0.5 { radius } else { 0.5 };
        let reach = r * 2.0;
        let (w, h) = (self.width, self.height);
        if x + reach < 0.0 || y + reach < 0.0 || x - reach > (w - 1) as f64 || y - reach > (h - 1) as f64 {
            return 0;
        }
        let left = clamp_f64(floor_f64(x - reach), 0.0, (w - 1) as f64) as isize;
        let right = clamp_f64(ceil_f64(x + reach), 0.0, (w - 1) as f64) as isize;
        let bottom = clamp_f64(floor_f64(y - reach), 0.0, (h - 1) as f64) as isize;
        let top = clamp_f64(ceil_f64(y + reach), 0.0, (h - 1) as f64) as isize;
        let c0 = if p0.is_finite() { p0 } else { 0.0 };
        let c1 = if p1.is_finite() { p1 } else { 0.0 };
        let c2 = if p2.is_finite() { p2 } else { 0.0 };
        let has_pigment = c0 > 0.0 || c1 > 0.0 || c2 > 0.0;
        let wet_load = if wetness.is_finite() { clamp_f64(wetness, 0.0, WET_CEILING) } else { 0.0 };
        let inv_r2 = 1.0 / (r * r).max(1e-4);
        let mut touched = 0usize;
        for py in bottom..=top {
            let dy = py as f64 + 0.5 - y;
            let dy2 = dy * dy;
            let row = py as usize * w;
            for px in left..=right {
                let dx = px as f64 + 0.5 - x;
                let weight = exp_f64(-(dx * dx + dy2) * inv_r2);
                if weight < 1e-4 { continue; }
                let cell = row + px as usize;
                if has_pigment {
                    let b = cell * 4;
                    self.pigment[b] = (f64::from(self.pigment[b]) + c0 * weight) as f32;
                    self.pigment[b + 1] = (f64::from(self.pigment[b + 1]) + c1 * weight) as f32;
                    self.pigment[b + 2] = (f64::from(self.pigment[b + 2]) + c2 * weight) as f32;
                }
                if wet_load > 0.0 {
                    let next_w = (wet_load * weight) as f32;
                    if next_w > self.wet[cell] { self.wet[cell] = next_w; }
                }
                touched += 1;
            }
        }
        touched
    }

    pub fn fix(&mut self) {
        for i in 0..self.pigment.len() {
            let mobile = self.pigment[i];
            if mobile > 0.0 {
                self.fixed[i] += mobile;
                self.pigment[i] = 0.0;
            }
        }
        self.wet.fill(0.0);
    }

    pub fn read_cell(&self, x: i32, y: i32, out: &mut [f32; 7]) -> bool {
        if x < 0 || y < 0 || x as usize >= self.width || y as usize >= self.height { return false; }
        let cell = y as usize * self.width + x as usize;
        let b = cell * 4;
        out[0] = self.wet[cell];
        out[1..4].copy_from_slice(&self.pigment[b..b + 3]);
        out[4..7].copy_from_slice(&self.fixed[b..b + 3]);
        true
    }

    pub fn digest(&self, simulation_step: u32, revision: u32) -> u32 {
        #[inline]
        fn feed(mut hash: u32, value: f32) -> u32 {
            for b in value.to_bits().to_be_bytes() {
                hash = (hash ^ u32::from(b)).wrapping_mul(HASH_PRIME);
            }
            hash
        }
        let mut h = feed(feed(HASH_OFFSET, simulation_step as f32), revision as f32);
        let mut i = 0usize;
        while i < self.wet.len() { h = feed(h, self.wet[i]); i += 8; }
        i = 0;
        while i < self.pigment.len() { h = feed(h, self.pigment[i]); i += 16; }
        i = 0;
        while i < self.fixed.len() { h = feed(h, self.fixed[i]); i += 16; }
        h
    }

    pub fn read_dirty_rgba(&self, x0: i32, y0: i32, out_w: usize, out_h: usize, dp: InkwashDisplayParams, out_rgba: &mut [u8]) -> Result<usize, FastKernelError> {
        passes::read_dirty_rgba_impl(self, x0, y0, out_w, out_h, dp, out_rgba)
    }

    pub fn step_zero_velocity(&mut self, steps: u32, pm: InkwashStepParams) -> Result<usize, FastKernelError> {
        if steps == 0 { return Ok(0); }
        let (w, h) = (self.width, self.height);
        let (x0, y0, x1, y1) = match pm.region {
            Some((rx0, ry0, rx1, ry1)) => {
                let cx0 = clamp_f64(f64::from(rx0), 0.0, w as f64) as usize;
                let cy0 = clamp_f64(f64::from(ry0), 0.0, h as f64) as usize;
                let cx1 = clamp_f64(f64::from(rx1), cx0 as f64, w as f64) as usize;
                let cy1 = clamp_f64(f64::from(ry1), cy0 as f64, h as f64) as usize;
                (cx0, cy0, cx1, cy1)
            }
            None => (0, 0, w, h),
        };
        if x0 >= x1 || y0 >= y1 { return Ok(0); }

        let dt = if pm.dt.is_finite() && pm.dt > 0.0 { pm.dt } else { 0.0 };
        let bleed = if pm.bleed.is_finite() && pm.bleed > 0.0 { pm.bleed } else { 0.0 };
        let cr = clamp_f64(pm.capillary_creep, 0.0, 1.0);
        let dry_window = if pm.fixing {
            FIXING_DRY_TIME_S
        } else {
            MIN_DRY_TIME_S + (1.0 - clamp_f64(pm.dry_rate, 0.0, 1.0)) * (MAX_DRY_TIME_S - MIN_DRY_TIME_S)
        };
        let ev = exp_f64(-dt / dry_window.max(1e-3)) as f32;
        let sep = clamp_f64(pm.chromatic_separation, 0.0, 1.0);
        let (c0, c1, c2) = (1.0 + 0.85 * sep, 1.0 + 0.15 * sep, (1.0 - 0.65 * sep).max(0.25));
        let (rx, ry) = ((1.0 + cr * CREEP_REACH_GAIN) / w as f64, (1.0 + cr * CREEP_REACH_GAIN) / h as f64);
        let (fx, fy) = (rx * CREEP_FAR_REACH, ry * CREEP_FAR_REACH);
        let bl = clamp_f64(cr * CREEP_BLEND_GAIN, 0.0, CREEP_BLEND_CEILING) as f32;
        let fg = (cr * FRONT_ADVANCE_GAIN) as f32;
        let (hx, hy) = (ceil_f64(fx * w as f64) as usize + 1, ceil_f64(fy * h as f64) as usize + 1);
        let (px0, px1, py0, py1) = (x0.saturating_sub(hx), (x1 + hx).min(w), y0.saturating_sub(hy), (y1 + hy).min(h));
        let (pbx0, pbx1) = (px0 >> BS, (px1 + BM) >> BS);
        let (gb_w, gr_h) = ((pbx1 - pbx0).max(1), (py1 - py0).max(1));
        let (ibx0, ibx1) = (x0 >> BS, (x1 + BM) >> BS);
        let grid_len = gr_h * gb_w;

        let sc = &mut self.scratch;
        ensure_len(&mut sc.p_b, grid_len)?;
        ensure_len(&mut sc.n_b, grid_len)?;
        ensure_len(&mut sc.r_o, gb_w)?;
        ensure_len(&mut sc.p_r, gr_h)?;
        ensure_len(&mut sc.n_r, gr_h)?;
        sc.p_b[..grid_len].fill(0);
        sc.p_r[..gr_h].fill(0);
        for y in py0..py1 {
            let (r, gb) = (y * w, (y - py0) * gb_w);
            let mut a = 0u8;
            for x in px0..px1 {
                if self.wet[r + x] > 0.0 { sc.p_b[gb + ((x >> BS) - pbx0)] = 1; a = 1; }
            }
            sc.p_r[y - py0] = a;
        }
        sc.st[0].build(x0, x1, w, rx, 1)?;
        sc.st[1].build(x0, x1, w, -rx, 1)?;
        sc.st[2].build(x0, x1, w, fx, 1)?;
        sc.st[3].build(x0, x1, w, -fx, 1)?;
        sc.st[4].build(y0, y1, h, ry, w)?;
        sc.st[5].build(y0, y1, h, -ry, w)?;
        sc.st[6].build(y0, y1, h, fy, w)?;
        sc.st[7].build(y0, y1, h, -fy, w)?;

        let max_c = ((x1 - x0) * (y1 - y0)).min(65_536);
        ensure_len(&mut sc.m_c, max_c)?;
        ensure_len(&mut sc.a_c, max_c)?;
        let v_cap = ((y1 - y0) * (ibx1 - ibx0).max(1)).min(16_384);
        ensure_len(&mut sc.v_s, v_cap)?;
        ensure_len(&mut sc.v_e, v_cap)?;

        let tp_g = PIGMENT_TRANSPORT_BASE + bleed * PIGMENT_TRANSPORT_BLEED_GAIN;
        let cap_c = PIGMENT_CAPILLARY_BASE + cr * PIGMENT_CAPILLARY_GAIN;
        let (g_sh, b_sh) = (c1 * CHROMA_GREEN_SHIFT_SCALE, c2 * CHROMA_BLUE_SHIFT_SCALE);
        let df_s = bleed * dt * PIGMENT_DIFFUSION_DT_SCALE;
        let (mw, mh) = (w - 1, h - 1);
        let mut total_mobile = 0usize;

        for _ in 0..steps {
            let (mut m_n, mut v_n) = (0usize, 0usize);
            sc.n_b[..grid_len].fill(0);
            sc.n_r[..gr_h].fill(0);
            for y in y0..y1 {
                let (sy0, sy1) = (y.saturating_sub(hy).max(py0), (y + hy).min(py1 - 1));
                if !(sy0..=sy1).any(|sy| sc.p_r[sy - py0] != 0) { continue; }
                sc.r_o[..gb_w].fill(0);
                for sy in sy0..=sy1 {
                    if sc.p_r[sy - py0] != 0 {
                        let bs = (sy - py0) * gb_w;
                        for g in 0..gb_w { if sc.p_b[bs + g] != 0 { sc.r_o[g] = 1; } }
                    }
                }
                let (ry_i, d_r, o_g) = (y - y0, y * w, (y - py0) * gb_w);
                let y_idx = [
                    sc.st[4].a[ry_i], sc.st[4].b[ry_i], sc.st[5].a[ry_i], sc.st[5].b[ry_i],
                    sc.st[6].a[ry_i], sc.st[6].b[ry_i], sc.st[7].a[ry_i], sc.st[7].b[ry_i],
                ];
                let y_f = [sc.st[4].f[ry_i], sc.st[5].f[ry_i], sc.st[6].f[ry_i], sc.st[7].f[ry_i]];
                let mut o_r = 0u8;
                let r_len = x1 - x0;
                let st_v = passes::StencilViews {
                    ex_a: &sc.st[0].a[..r_len], ex_b: &sc.st[0].b[..r_len], ex_f: &sc.st[0].f[..r_len],
                    wx_a: &sc.st[1].a[..r_len], wx_b: &sc.st[1].b[..r_len], wx_f: &sc.st[1].f[..r_len],
                    fe_a: &sc.st[2].a[..r_len], fe_b: &sc.st[2].b[..r_len], fe_f: &sc.st[2].f[..r_len],
                    fw_a: &sc.st[3].a[..r_len], fw_b: &sc.st[3].b[..r_len], fw_f: &sc.st[3].f[..r_len],
                };
                for bx in ibx0..ibx1 {
                    let gbx = bx - pbx0;
                    let left_b = if gbx > 0 { sc.r_o[gbx - 1] } else { 0 };
                    let right_b = if gbx + 1 < gb_w { sc.r_o[gbx + 1] } else { 0 };
                    if (left_b | sc.r_o[gbx] | right_b) == 0 { continue; }
                    let (bsx, bex) = ((bx << BS).max(x0), ((bx + 1) << BS).min(x1));
                    let b_w = passes::wet_block_step(&self.wet, &mut self.wet_scratch, st_v, &mut sc.m_c, &mut m_n, y, w, x0, bsx, bex, y_idx, y_f, bl, fg, ev)?;
                    if v_n >= sc.v_s.len() {
                        sc.v_s.try_reserve(1).map_err(|_| FastKernelError::InvalidDimensions)?;
                        sc.v_e.try_reserve(1).map_err(|_| FastKernelError::InvalidDimensions)?;
                        sc.v_s.push(d_r + bsx);
                        sc.v_e.push(d_r + bex);
                    } else {
                        sc.v_s[v_n] = d_r + bsx;
                        sc.v_e[v_n] = d_r + bex;
                    }
                    v_n += 1;
                    if b_w { sc.n_b[o_g + gbx] = 1; o_r = 1; }
                }
                sc.n_r[y - py0] = o_r;
            }
            for i in 0..v_n {
                let (s_idx, e_idx) = (sc.v_s[i], sc.v_e[i]);
                self.wet[s_idx..e_idx].copy_from_slice(&self.wet_scratch[s_idx..e_idx]);
            }
            for y in py0..py1 {
                let gb = (y - py0) * gb_w;
                if y < y0 || y >= y1 {
                    sc.n_b[gb..gb + gb_w].copy_from_slice(&sc.p_b[gb..gb + gb_w]);
                    sc.n_r[y - py0] = sc.p_r[y - py0];
                    continue;
                }
                for g in 0..gb_w {
                    let bx = pbx0 + g;
                    if bx < ibx0 || bx >= ibx1 {
                        let v = sc.p_b[gb + g];
                        sc.n_b[gb + g] = v;
                        if v != 0 { sc.n_r[y - py0] = 1; }
                    }
                }
            }
            core::mem::swap(&mut sc.p_b, &mut sc.n_b);
            core::mem::swap(&mut sc.p_r, &mut sc.n_r);
            if m_n > 0 && pm.transport {
                let a_n = passes::transport_pigment(&self.wet, &self.pigment, &mut self.pigment_scratch, &sc.m_c[..m_n], &mut sc.a_c, w, mw, mh, cap_c, sep, dt, tp_g, [c0, g_sh, b_sh])?;
                for i in 0..a_n {
                    let b = sc.a_c[i] as usize;
                    self.pigment[b] = self.pigment_scratch[b];
                    self.pigment[b + 1] = self.pigment_scratch[b + 1];
                    self.pigment[b + 2] = self.pigment_scratch[b + 2];
                    self.pigment[b + 3] = self.pigment_scratch[b + 3];
                }
            }
            if m_n > 0 {
                passes::diffuse_pigment(&self.wet, &self.pigment, &mut self.pigment_scratch, &sc.m_c[..m_n], w, mw, mh, df_s, [c0 as f32, c1 as f32, c2 as f32, PIGMENT_WHITE_CHANNEL_GAIN as f32]);
                for i in 0..m_n {
                    let packed = sc.m_c[i];
                    let b = (((packed >> 16) as usize) * w + ((packed & 0xFFFF) as usize)) * 4;
                    self.pigment[b] = self.pigment_scratch[b];
                    self.pigment[b + 1] = self.pigment_scratch[b + 1];
                    self.pigment[b + 2] = self.pigment_scratch[b + 2];
                    self.pigment[b + 3] = self.pigment_scratch[b + 3];
                }
            }
            total_mobile = total_mobile.saturating_add(m_n);
        }
        Ok(total_mobile)
    }
}
