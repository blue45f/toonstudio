//! 단일 ROI 연속 `&[u8]`/`&mut [u8]` 전용 고속 도장·샘플·질감·SIMD128 상자 흐림 커널.
//!
//! - `#![forbid(unsafe_code)]`: `core::arch::wasm32`/`wasm64` 안전 `f32x4` 연산만 사용.
//! - 행 단위 현(chord) 분할로 원 밖 픽셀·평탄 코어 `sqrt`·불투명 나눗셈을 제거한다.
//! - 강모 결(`bristleStreak`)은 행당 1회(+64px 재고정) 삼각함수 + 복소수 회전(phasor) 전진,
//!   종이 요철(`paperGrainDepth`)은 공유 4,096엔트리 `WeaveTables` 슬라이스 직접 조회로 계산한다.

#![forbid(unsafe_code)]

use alloc::vec::Vec;
use core::f32::consts::PI;

use crate::dab::{wet_mix_blur_radius, DabParams, DabTextureParams, WeaveTables, MAX_RADIUS_PX, WEAVE_TABLE_SIZE};
use crate::math::{ceil_f32, clamp01, clamp_byte, clamp_channel, floor_f32, sin_cos_f32, sqrt_f32};

const WET_MIX_SAMPLE_EPSILON: f32 = 1e-6;
const INV_255: f32 = 1.0 / 255.0;
const PHASOR_REANCHOR_MASK: i32 = 63;

#[derive(Clone, Copy)]
pub struct F32x4 {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    v: core::arch::wasm32::v128,
    #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
    v: core::arch::wasm64::v128,
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    v: [f32; 4],
}

/// 세션 상주 `f32x4` 흐림 작업 버퍼 (도장당 힙 할당 0회).
#[derive(Default)]
pub struct BlurSimdScratch {
    planes: Vec<F32x4>,
    line: Vec<F32x4>,
}

impl BlurSimdScratch {
    pub const fn new() -> Self {
        Self { planes: Vec::new(), line: Vec::new() }
    }

    pub fn retained_bytes(&self) -> usize {
        self.planes.capacity()
            .saturating_add(self.line.capacity())
            .saturating_mul(core::mem::size_of::<F32x4>())
    }

    pub fn shrink_if_oversized(&mut self, max_pixels: usize, max_line: usize) {
        if self.planes.capacity() > max_pixels {
            self.planes.clear();
            self.planes.shrink_to_fit();
        }
        if self.line.capacity() > max_line {
            self.line.clear();
            self.line.shrink_to_fit();
        }
    }
}

impl F32x4 {
    #[inline(always)]
    fn splat(x: f32) -> Self {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        { Self { v: core::arch::wasm32::f32x4_splat(x) } }
        #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
        { Self { v: core::arch::wasm64::f32x4_splat(x) } }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { Self { v: [x, x, x, x] } }
    }

    #[inline(always)]
    fn from_arr(a: [f32; 4]) -> Self {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        { Self { v: core::arch::wasm32::f32x4(a[0], a[1], a[2], a[3]) } }
        #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
        { Self { v: core::arch::wasm64::f32x4(a[0], a[1], a[2], a[3]) } }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { Self { v: a } }
    }

    #[inline(always)]
    fn to_arr(self) -> [f32; 4] {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        {
            use core::arch::wasm32::f32x4_extract_lane;
            [f32x4_extract_lane::<0>(self.v), f32x4_extract_lane::<1>(self.v),
             f32x4_extract_lane::<2>(self.v), f32x4_extract_lane::<3>(self.v)]
        }
        #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
        {
            use core::arch::wasm64::f32x4_extract_lane;
            [f32x4_extract_lane::<0>(self.v), f32x4_extract_lane::<1>(self.v),
             f32x4_extract_lane::<2>(self.v), f32x4_extract_lane::<3>(self.v)]
        }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { self.v }
    }

    #[inline(always)]
    fn add(self, rhs: Self) -> Self {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        { Self { v: core::arch::wasm32::f32x4_add(self.v, rhs.v) } }
        #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
        { Self { v: core::arch::wasm64::f32x4_add(self.v, rhs.v) } }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { Self { v: [self.v[0] + rhs.v[0], self.v[1] + rhs.v[1], self.v[2] + rhs.v[2], self.v[3] + rhs.v[3]] } }
    }

    #[inline(always)]
    fn sub(self, rhs: Self) -> Self {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        { Self { v: core::arch::wasm32::f32x4_sub(self.v, rhs.v) } }
        #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
        { Self { v: core::arch::wasm64::f32x4_sub(self.v, rhs.v) } }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { Self { v: [self.v[0] - rhs.v[0], self.v[1] - rhs.v[1], self.v[2] - rhs.v[2], self.v[3] - rhs.v[3]] } }
    }

    #[inline(always)]
    fn mul(self, rhs: Self) -> Self {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        { Self { v: core::arch::wasm32::f32x4_mul(self.v, rhs.v) } }
        #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
        { Self { v: core::arch::wasm64::f32x4_mul(self.v, rhs.v) } }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { Self { v: [self.v[0] * rhs.v[0], self.v[1] * rhs.v[1], self.v[2] * rhs.v[2], self.v[3] * rhs.v[3]] } }
    }
}

#[inline(always)]
fn chord_bounds(cx: f32, dx_max: f32, min_x: i32, max_x: i32, dy_sq: f32, r_sq: f32) -> Option<(i32, i32)> {
    let mut xs = (floor_f32(cx - dx_max) as i32).max(min_x);
    let mut xe = (ceil_f32(cx + dx_max) as i32).min(max_x);
    while xs <= xe {
        let dx = xs as f32 - cx;
        if dx * dx + dy_sq <= r_sq { break; }
        xs += 1;
    }
    while xe >= xs {
        let dx = xe as f32 - cx;
        if dx * dx + dy_sq <= r_sq { break; }
        xe -= 1;
    }
    if xs <= xe { Some((xs, xe)) } else { None }
}

#[inline(always)]
fn dab_box(cx: f32, cy: f32, r: f32, w: i32, h: i32) -> Option<(i32, i32, i32, i32)> {
    if !r.is_finite() || r <= 0.0 || w <= 0 || h <= 0 || !cx.is_finite() || !cy.is_finite() {
        return None;
    }
    let r = r.min(MAX_RADIUS_PX);
    let min_x = (floor_f32(cx - r) as i32).clamp(0, w - 1);
    let max_x = (ceil_f32(cx + r) as i32).clamp(0, w - 1);
    let min_y = (floor_f32(cy - r) as i32).clamp(0, h - 1);
    let max_y = (ceil_f32(cy + r) as i32).clamp(0, h - 1);
    if min_x > max_x || min_y > max_y { None } else { Some((min_x, max_x, min_y, max_y)) }
}

/// 단일 ROI 연속 바이트 슬라이스에서 도장 발자국 가중 평균을 구한다.
pub fn sample_wet_mix_dab_average_roi(roi: &[u8], w: usize, h: usize, dab: DabParams) -> Option<[f32; 3]> {
    let (min_x, max_x, min_y, max_y) = dab_box(dab.cx, dab.cy, dab.radius, w as i32, h as i32)?;
    let r = dab.radius;
    let r_sq = r * r;
    let edge_start = r * clamp01(dab.hardness);
    let edge_start_sq = edge_start * edge_start;
    let inv_span = 1.0 / (r - edge_start).max(1e-6);

    let mut sum_r = 0.0f64;
    let mut sum_g = 0.0f64;
    let mut sum_b = 0.0f64;
    let mut sum_w = 0.0f64;
    let mut core_r = 0u64;
    let mut core_g = 0u64;
    let mut core_b = 0u64;
    let mut core_n = 0u64;

    for y in min_y..=max_y {
        let dy = y as f32 - dab.cy;
        let dy_sq = dy * dy;
        let rem = r_sq - dy_sq;
        if rem < 0.0 { continue; }
        let Some((xs, xe)) = chord_bounds(dab.cx, sqrt_f32(rem), min_x, max_x, dy_sq, r_sq) else { continue; };
        let row_start = (y as usize * w + xs as usize) * 4;
        let row = &roi[row_start..row_start + (xe - xs + 1) as usize * 4];
        let inner = if dy_sq <= edge_start_sq {
            chord_bounds(dab.cx, sqrt_f32(edge_start_sq - dy_sq), xs, xe, dy_sq, edge_start_sq)
        } else {
            None
        };
        let span = (xe - xs + 1) as usize;
        let (c0, c1) = match inner {
            Some((in_s, in_e)) => ((in_s - xs) as usize, (in_e - xs + 1) as usize),
            None => (0, 0),
        };
        let left_end = if c1 > c0 { c0 } else { span };
        for i in 0..left_end {
            let off = i * 4;
            let a = row[off + 3];
            if a == 0 { continue; }
            let dx = (xs + i as i32) as f32 - dab.cx;
            let falloff = (1.0 - (sqrt_f32(dx * dx + dy_sq) - edge_start) * inv_span).max(0.0);
            if falloff <= 0.0 { continue; }
            let wt = (falloff * (a as f32 * INV_255)) as f64;
            sum_r += row[off] as f64 * wt;
            sum_g += row[off + 1] as f64 * wt;
            sum_b += row[off + 2] as f64 * wt;
            sum_w += wt;
        }
        if c1 > c0 {
            for px in row[c0 * 4..c1 * 4].chunks_exact(4) {
                let a = px[3];
                if a == 255 {
                    core_r += px[0] as u64;
                    core_g += px[1] as u64;
                    core_b += px[2] as u64;
                    core_n += 1;
                } else if a != 0 {
                    let wt = (a as f32 * INV_255) as f64;
                    sum_r += px[0] as f64 * wt;
                    sum_g += px[1] as f64 * wt;
                    sum_b += px[2] as f64 * wt;
                    sum_w += wt;
                }
            }
            for i in c1..span {
                let off = i * 4;
                let a = row[off + 3];
                if a == 0 { continue; }
                let dx = (xs + i as i32) as f32 - dab.cx;
                let falloff = (1.0 - (sqrt_f32(dx * dx + dy_sq) - edge_start) * inv_span).max(0.0);
                if falloff <= 0.0 { continue; }
                let wt = (falloff * (a as f32 * INV_255)) as f64;
                sum_r += row[off] as f64 * wt;
                sum_g += row[off + 1] as f64 * wt;
                sum_b += row[off + 2] as f64 * wt;
                sum_w += wt;
            }
        }
    }
    let total_w = sum_w + core_n as f64;
    if total_w <= WET_MIX_SAMPLE_EPSILON as f64 { return None; }
    Some([
        ((sum_r + core_r as f64) / total_w) as f32,
        ((sum_g + core_g as f64) / total_w) as f32,
        ((sum_b + core_b as f64) / total_w) as f32,
    ])
}

#[inline(always)]
fn blend_px(px: &mut [u8], dep_r: f32, dep_g: f32, dep_b: f32, src_a: f32) {
    if src_a <= 0.0 { return; }
    let da = px[3];
    if da == 255 {
        let dst_w = 1.0 - src_a;
        px[0] = (dep_r * src_a + px[0] as f32 * dst_w + 0.5) as u8;
        px[1] = (dep_g * src_a + px[1] as f32 * dst_w + 0.5) as u8;
        px[2] = (dep_b * src_a + px[2] as f32 * dst_w + 0.5) as u8;
        return;
    }
    let dest_a = da as f32 * INV_255;
    let inv_src = 1.0 - src_a;
    let out_a = src_a + dest_a * inv_src;
    if out_a <= 0.0 { return; }
    let inv_out_a = 1.0 / out_a;
    let dest_w = dest_a * inv_src * inv_out_a;
    let src_w = src_a * inv_out_a;
    px[0] = clamp_byte(dep_r * src_w + px[0] as f32 * dest_w);
    px[1] = clamp_byte(dep_g * src_w + px[1] as f32 * dest_w);
    px[2] = clamp_byte(dep_b * src_w + px[2] as f32 * dest_w);
    px[3] = clamp_byte(out_a * 255.0);
}

struct BristlePhasor {
    s1: f32, c1: f32, ds1: f32, dc1: f32,
    s2: f32, c2: f32, ds2: f32, dc2: f32,
    k1: f32, k2: f32,
}

impl BristlePhasor {
    #[inline]
    fn new(t: &DabTextureParams) -> Self {
        let dx_nc = t.nx / t.span;
        let k1 = 6.0 * PI;
        let k2 = 13.0 * PI;
        let (ds1, dc1) = sin_cos_f32(dx_nc * k1);
        let (ds2, dc2) = sin_cos_f32(dx_nc * k2);
        Self { s1: 0.0, c1: 1.0, ds1, dc1, s2: 0.0, c2: 1.0, ds2, dc2, k1, k2 }
    }

    #[inline(always)]
    fn reanchor(&mut self, t: &DabTextureParams, x: i32, y: i32) {
        let nc = ((x as f32 - t.cx) * t.nx + (y as f32 - t.cy) * t.ny) / t.span;
        (self.s1, self.c1) = sin_cos_f32(nc * self.k1);
        (self.s2, self.c2) = sin_cos_f32(nc * self.k2 + 0.7);
    }

    #[inline(always)]
    fn next_tine(&mut self) -> f32 {
        let wave = 0.5 + 0.35 * self.c1 + 0.15 * self.s2;
        let ns1 = self.s1 * self.dc1 + self.c1 * self.ds1;
        self.c1 = self.c1 * self.dc1 - self.s1 * self.ds1;
        self.s1 = ns1;
        let ns2 = self.s2 * self.dc2 + self.c2 * self.ds2;
        self.c2 = self.c2 * self.dc2 - self.s2 * self.ds2;
        self.s2 = ns2;
        clamp01(wave)
    }
}

/// 단일 ROI 연속 바이트 슬라이스에 단일 도장을 직접 합성한다.
pub fn apply_wet_mix_dab_roi(
    roi: &mut [u8], w: usize, h: usize, dab: DabParams, deposit: [f32; 3],
    tex: Option<&DabTextureParams>, weave: Option<&WeaveTables>,
) {
    let s = clamp01(dab.strength);
    if s <= 0.0 { return; }
    let Some((min_x, max_x, min_y, max_y)) = dab_box(dab.cx, dab.cy, dab.radius, w as i32, h as i32) else { return; };
    let dep_r = clamp_channel(deposit[0]);
    let dep_g = clamp_channel(deposit[1]);
    let dep_b = clamp_channel(deposit[2]);
    let r = dab.radius;
    let r_sq = r * r;
    let edge_start = r * clamp01(dab.hardness);
    let edge_start_sq = edge_start * edge_start;
    let inv_span = 1.0 / (r - edge_start).max(1e-6);

    let mut phasor = tex.filter(|t| t.streak > 0.0).map(BristlePhasor::new);
    let grain_on = tex.is_some_and(|t| t.grain > 0.0);
    let streak = tex.map_or(0.0, |t| t.streak);
    let grain = tex.map_or(0.0, |t| t.grain);

    for y in min_y..=max_y {
        let dy = y as f32 - dab.cy;
        let dy_sq = dy * dy;
        let rem = r_sq - dy_sq;
        if rem < 0.0 { continue; }
        let Some((xs, xe)) = chord_bounds(dab.cx, sqrt_f32(rem), min_x, max_x, dy_sq, r_sq) else { continue; };
        let row_start = (y as usize * w + xs as usize) * 4;
        let span = (xe - xs + 1) as usize;
        let row = &mut roi[row_start..row_start + span * 4];
        let inner = if dy_sq <= edge_start_sq {
            chord_bounds(dab.cx, sqrt_f32(edge_start_sq - dy_sq), xs, xe, dy_sq, edge_start_sq)
        } else {
            None
        };
        let (in_s, in_e) = inner.unwrap_or((xe + 1, xe));

        if let Some(t) = tex {
            if let Some(ph) = phasor.as_mut() { ph.reanchor(t, xs, y); }
            let fast_weave = if grain_on {
                weave.filter(|_| y >= 0 && xs >= 0 && (xe + y) < WEAVE_TABLE_SIZE as i32)
            } else {
                None
            };
            let (cos_y, sin_xs, cos_ds) = if let Some(wv) = fast_weave {
                let xu = xs as usize;
                let du = (xs + y) as usize;
                (wv.cos_y_at(y), &wv.sin_x[xu..xu + span], &wv.cos_diag[du..du + span])
            } else {
                (0.0, &[][..], &[][..])
            };
            for i in 0..span {
                let x = xs + i as i32;
                let falloff = if x >= in_s && x <= in_e {
                    1.0
                } else {
                    let dx = x as f32 - dab.cx;
                    (1.0 - (sqrt_f32(dx * dx + dy_sq) - edge_start) * inv_span).max(0.0)
                };
                let mut mod_w = 1.0f32;
                if let Some(ph) = phasor.as_mut() {
                    if i > 0 && ((i as i32) & PHASOR_REANCHOR_MASK) == 0 {
                        ph.reanchor(t, x, y);
                    }
                    mod_w *= 1.0 - streak * (1.0 - ph.next_tine());
                }
                if grain_on {
                    let height = if fast_weave.is_some() {
                        0.5 + 0.25 * sin_xs[i] * cos_y + 0.25 * cos_ds[i]
                    } else {
                        crate::dab::eval_weave_grain_at(x, y, weave)
                    };
                    mod_w *= 1.0 - grain * (1.0 - clamp01(height));
                }
                let src_a = s * falloff * clamp01(mod_w);
                blend_px(&mut row[i * 4..i * 4 + 4], dep_r, dep_g, dep_b, src_a);
            }
        } else {
            let (c0, c1) = match inner {
                Some((s_in, e_in)) => ((s_in - xs) as usize, (e_in - xs + 1) as usize),
                None => (0, 0),
            };
            let left_end = if c1 > c0 { c0 } else { span };
            for i in 0..left_end {
                let dx = (xs + i as i32) as f32 - dab.cx;
                let falloff = (1.0 - (sqrt_f32(dx * dx + dy_sq) - edge_start) * inv_span).max(0.0);
                blend_px(&mut row[i * 4..i * 4 + 4], dep_r, dep_g, dep_b, s * falloff);
            }
            if c1 > c0 {
                let dep_rs = dep_r * s;
                let dep_gs = dep_g * s;
                let dep_bs = dep_b * s;
                let dst_w = 1.0 - s;
                for px in row[c0 * 4..c1 * 4].chunks_exact_mut(4) {
                    if px[3] == 255 {
                        px[0] = (dep_rs + px[0] as f32 * dst_w + 0.5) as u8;
                        px[1] = (dep_gs + px[1] as f32 * dst_w + 0.5) as u8;
                        px[2] = (dep_bs + px[2] as f32 * dst_w + 0.5) as u8;
                    } else {
                        blend_px(px, dep_r, dep_g, dep_b, s);
                    }
                }
                for i in c1..span {
                    let dx = (xs + i as i32) as f32 - dab.cx;
                    let falloff = (1.0 - (sqrt_f32(dx * dx + dy_sq) - edge_start) * inv_span).max(0.0);
                    blend_px(&mut row[i * 4..i * 4 + 4], dep_r, dep_g, dep_b, s * falloff);
                }
            }
        }
    }
}

/// 4채널 RGBA를 단일 `f32x4` 레지스터로 상자 흐림(수평·수직 공용).
fn box_blur_line_f32x4(
    planes: &mut [F32x4], start: usize, stride: usize, length: usize, radius: usize, line: &mut [F32x4],
) {
    let inv_win = F32x4::splat(1.0 / (2 * radius + 1) as f32);
    let last = length - 1;
    let mut sum = F32x4::splat(0.0);
    for k in -(radius as i32)..=(radius as i32) {
        let idx = k.clamp(0, last as i32) as usize;
        sum = sum.add(planes[start + idx * stride]);
    }
    if length > 2 * radius + 1 {
        let mid_end = last - radius;
        let p_first = planes[start];
        let p_last = planes[start + last * stride];
        for i in 0..radius {
            line[i] = sum.mul(inv_win);
            sum = sum.add(planes[start + (i + radius + 1) * stride]).sub(p_first);
        }
        for i in radius..mid_end {
            line[i] = sum.mul(inv_win);
            sum = sum.add(planes[start + (i + radius + 1) * stride]).sub(planes[start + (i - radius) * stride]);
        }
        for i in mid_end..length {
            line[i] = sum.mul(inv_win);
            sum = sum.add(p_last).sub(planes[start + (i - radius) * stride]);
        }
    } else {
        for i in 0..length {
            line[i] = sum.mul(inv_win);
            let add_idx = (i + radius + 1).min(last);
            let sub_idx = i.saturating_sub(radius);
            sum = sum.add(planes[start + add_idx * stride]).sub(planes[start + sub_idx * stride]);
        }
    }
    for i in 0..length {
        planes[start + i * stride] = line[i];
    }
}

/// 단일 ROI 전용 `f32x4` SIMD128 발자국 상자 흐림(수평·수직 1패스, 도장당 힙 할당 0회).
pub fn blur_wet_mix_footprint_roi(
    roi: &mut [u8], w: usize, h: usize, dab: DabParams, amount: f32, scratch: &mut BlurSimdScratch,
) -> bool {
    let amt = clamp01(amount);
    if amt <= 0.0 || !dab.radius.is_finite() || dab.radius <= 0.0 || w == 0 || h == 0 || !dab.cx.is_finite() || !dab.cy.is_finite() {
        return true;
    }
    let wi = w as i32;
    let hi = h as i32;
    let r = dab.radius.min(MAX_RADIUS_PX);
    let blur_r = wet_mix_blur_radius(r);
    let min_x = (floor_f32(dab.cx - r) as i32 - blur_r).clamp(0, wi - 1);
    let max_x = (ceil_f32(dab.cx + r) as i32 + blur_r).clamp(0, wi - 1);
    let min_y = (floor_f32(dab.cy - r) as i32 - blur_r).clamp(0, hi - 1);
    let max_y = (ceil_f32(dab.cy + r) as i32 + blur_r).clamp(0, hi - 1);
    if min_x > max_x || min_y > max_y { return true; }
    let bw = (max_x - min_x + 1) as usize;
    let bh = (max_y - min_y + 1) as usize;
    let Some(plane_len) = bw.checked_mul(bh) else { return false; };
    let line_len = bw.max(bh);
    if scratch.planes.len() < plane_len {
        if scratch.planes.try_reserve(plane_len - scratch.planes.len()).is_err() { return false; }
        scratch.planes.resize(plane_len, F32x4::splat(0.0));
    }
    if scratch.line.len() < line_len {
        if scratch.line.try_reserve(line_len - scratch.line.len()).is_err() { return false; }
        scratch.line.resize(line_len, F32x4::splat(0.0));
    }
    let work = &mut scratch.planes[..plane_len];
    let line_v = &mut scratch.line[..line_len];
    for y in 0..bh {
        let row_start = ((min_y as usize + y) * w + min_x as usize) * 4;
        let row = &roi[row_start..row_start + bw * 4];
        let out_row = &mut work[y * bw..(y + 1) * bw];
        for x in 0..bw {
            let off = x * 4;
            let a = row[off + 3] as f32 * INV_255;
            out_row[x] = F32x4::from_arr([row[off] as f32 * a, row[off + 1] as f32 * a, row[off + 2] as f32 * a, a]);
        }
    }
    let blur_ru = blur_r as usize;
    for y in 0..bh {
        box_blur_line_f32x4(work, y * bw, 1, bw, blur_ru, line_v);
    }
    for x in 0..bw {
        box_blur_line_f32x4(work, x, bw, bh, blur_ru, line_v);
    }
    let r_sq = r * r;
    let edge_start = r * clamp01(dab.hardness);
    let edge_start_sq = edge_start * edge_start;
    let inv_span = 1.0 / (r - edge_start).max(1e-6);

    for y in 0..bh {
        let py = min_y + y as i32;
        let dy = py as f32 - dab.cy;
        let dy_sq = dy * dy;
        let rem = r_sq - dy_sq;
        if rem < 0.0 { continue; }
        let Some((xs, xe)) = chord_bounds(dab.cx, sqrt_f32(rem), min_x, max_x, dy_sq, r_sq) else { continue; };
        let inner = if dy_sq <= edge_start_sq {
            chord_bounds(dab.cx, sqrt_f32(edge_start_sq - dy_sq), xs, xe, dy_sq, edge_start_sq)
        } else {
            None
        };
        let (in_s, in_e) = inner.unwrap_or((xe + 1, xe));
        let row_start = (py as usize * w + xs as usize) * 4;
        let row = &mut roi[row_start..row_start + (xe - xs + 1) as usize * 4];
        let base_k = y * bw + (xs - min_x) as usize;
        for i in 0..(xe - xs + 1) as usize {
            let x = xs + i as i32;
            let falloff = if x >= in_s && x <= in_e {
                1.0
            } else {
                let dx = x as f32 - dab.cx;
                (1.0 - (sqrt_f32(dx * dx + dy_sq) - edge_start) * inv_span).max(0.0)
            };
            let f = falloff * amt;
            if f <= 0.0 { continue; }
            let off = i * 4;
            let a = row[off + 3] as f32 * INV_255;
            let own = F32x4::from_arr([row[off] as f32 * a, row[off + 1] as f32 * a, row[off + 2] as f32 * a, a]);
            let blr = work[base_k + i];
            let out = own.add(blr.sub(own).mul(F32x4::splat(f))).to_arr();
            if out[3] <= WET_MIX_SAMPLE_EPSILON {
                row[off + 3] = 0;
            } else {
                let inv_a = 1.0 / out[3];
                row[off] = clamp_byte(out[0] * inv_a);
                row[off + 1] = clamp_byte(out[1] * inv_a);
                row[off + 2] = clamp_byte(out[2] * inv_a);
                row[off + 3] = clamp_byte(out[3] * 255.0);
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dab::{
        apply_wet_mix_dab, blur_wet_mix_footprint, sample_wet_mix_dab_average, PixelBuffer,
    };
    use crate::session::{OilWetMixSession, SessionMode};
    use alloc::vec;

    struct SliceBuf<'a> {
        w: u32,
        h: u32,
        data: &'a mut [u8],
    }

    impl PixelBuffer for SliceBuf<'_> {
        fn width(&self) -> u32 { self.w }
        fn height(&self) -> u32 { self.h }
        fn get_px(&self, x: i32, y: i32) -> [u8; 4] {
            if x < 0 || y < 0 || x >= self.w as i32 || y >= self.h as i32 {
                return [0; 4];
            }
            let off = ((y as usize * self.w as usize) + x as usize) * 4;
            [self.data[off], self.data[off + 1], self.data[off + 2], self.data[off + 3]]
        }
        fn set_px(&mut self, x: i32, y: i32, rgba: [u8; 4]) {
            if x < 0 || y < 0 || x >= self.w as i32 || y >= self.h as i32 {
                return;
            }
            let off = ((y as usize * self.w as usize) + x as usize) * 4;
            self.data[off..off + 4].copy_from_slice(&rgba);
        }
    }

    fn pattern_canvas(w: usize, h: usize) -> Vec<u8> {
        let mut data = vec![0u8; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let off = (y * w + x) * 4;
                data[off] = ((x * 7 + y * 3) & 255) as u8;
                data[off + 1] = ((x * 3 + y * 11) & 255) as u8;
                data[off + 2] = ((x ^ y) * 5 & 255) as u8;
                data[off + 3] = if (x + y) % 5 == 0 { 160 } else { 255 };
            }
        }
        data
    }

    #[test]
    fn roi_simd_matches_reference_across_phasor_reanchor_and_blur() {
        let (w, h) = (320usize, 320usize);
        let base = pattern_canvas(w, h);
        let weave = WeaveTables::try_new().expect("weave tables");
        let dab = DabParams { cx: 160.25, cy: 159.75, radius: 128.0, hardness: 0.55, strength: 0.8 };
        let tex = DabTextureParams::build(dab.cx, dab.cy, dab.radius, 0.8, 0.6, 0.65, 0.45);

        let mut ref_data = base.clone();
        let mut roi_data = base.clone();
        let ref_avg = sample_wet_mix_dab_average(&SliceBuf { w: w as u32, h: h as u32, data: &mut ref_data }, dab).unwrap();
        let roi_avg = sample_wet_mix_dab_average_roi(&roi_data, w, h, dab).unwrap();
        for ch in 0..3 {
            assert!((ref_avg[ch] - roi_avg[ch]).abs() < 0.01, "avg mismatch ch={ch}: {} vs {}", ref_avg[ch], roi_avg[ch]);
        }

        let deposit = [217.0, 72.0, 15.0];
        apply_wet_mix_dab(&mut SliceBuf { w: w as u32, h: h as u32, data: &mut ref_data }, dab, deposit, tex.as_ref());
        apply_wet_mix_dab_roi(&mut roi_data, w, h, dab, deposit, tex.as_ref(), Some(&weave));
        let max_tex_lsb = ref_data.iter().zip(roi_data.iter()).map(|(a, b)| a.abs_diff(*b)).max().unwrap_or(0);
        assert!(max_tex_lsb <= 1, "textured max_lsb={max_tex_lsb}");

        let plain_dab = DabParams { cx: 100.5, cy: 110.5, radius: 32.0, hardness: 0.4, strength: 0.72 };
        let mut ref_plain = base.clone();
        let mut roi_plain = base.clone();
        apply_wet_mix_dab(&mut SliceBuf { w: w as u32, h: h as u32, data: &mut ref_plain }, plain_dab, deposit, None);
        apply_wet_mix_dab_roi(&mut roi_plain, w, h, plain_dab, deposit, None, None);
        let max_plain_lsb = ref_plain.iter().zip(roi_plain.iter()).map(|(a, b)| a.abs_diff(*b)).max().unwrap_or(0);
        assert!(max_plain_lsb <= 1, "plain max_lsb={max_plain_lsb}");

        let mut planes = Vec::new();
        let mut line = Vec::new();
        let mut scratch = BlurSimdScratch::new();
        assert!(blur_wet_mix_footprint(&mut SliceBuf { w: w as u32, h: h as u32, data: &mut ref_plain }, plain_dab, 0.5, &mut planes, &mut line));
        assert!(blur_wet_mix_footprint_roi(&mut roi_plain, w, h, plain_dab, 0.5, &mut scratch));
        let max_blur_lsb = ref_plain.iter().zip(roi_plain.iter()).map(|(a, b)| a.abs_diff(*b)).max().unwrap_or(0);
        assert!(max_blur_lsb <= 1, "blur max_lsb={max_blur_lsb}");
    }

    #[test]
    fn spare_roi_reuse_never_leaks_previous_session_pixels() {
        let mut spare = Vec::new();
        let mut s1 = OilWetMixSession::try_new_with_spare(32, 32, SessionMode::SingleRoi, 0, &mut spare).unwrap();
        let red = vec![255u8; 32 * 32 * 4];
        s1.upload_tile(0, 0, 32, 32, &red).unwrap();
        spare = s1.into_spare_roi();

        let mut s2 = OilWetMixSession::try_new_with_spare(32, 32, SessionMode::SingleRoi, 0, &mut spare).unwrap();
        let params = crate::session::WetMixParams {
            radius_px: 4.0, hardness: 1.0, strength: 1.0, wetness: 1.0, pickup: 1.0,
            paint_r: 0.0, paint_g: 0.0, paint_b: 0.0,
            load_depletion: 0.0, bristle_streak: 0.0, paper_grain_depth: 0.0, solvent_dilution: 0.0,
            blur: 0.0, blur_jitter: 0.0, wetness_jitter: 0.0,
            km7: crate::km7::Km7Options::default(), initial_load: 1.0,
            mix_model: crate::km7::MixModel::Lerp, jitter_seed: 0, dab_index_base: 0, flags: 0,
            has_trailing_lookahead: false,
        };
        let dabs = [16.0f32, 16.0, 1.0, 1.0];
        assert_eq!(s2.stamp_dabs_packed(&dabs, &params).unwrap(), 1);
        let snap = s2.state_snapshot();
        assert!(!snap.has_well, "reused spare buffer must behave as transparent [0,0,0,0] before upload");
    }
}
