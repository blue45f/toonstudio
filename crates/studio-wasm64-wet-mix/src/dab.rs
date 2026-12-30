//! 혼색 브러시 단일 도장(dab) 샘플링·도포·질감 변조·상자 흐림 (`studio-wet-mix.ts` 일치).

#![forbid(unsafe_code)]

use alloc::vec::Vec;
use core::f32::consts::PI;

use crate::math::{ceil_f32, clamp01, clamp_byte, clamp_channel, cos_f32, floor_f32, hypot_f32, round_f32, sin_f32, sqrt_f32};

const WET_MIX_SAMPLE_EPSILON: f32 = 1e-6;
const WEAVE_AXIS_FREQUENCY: f32 = 1.570_796;
const WEAVE_DIAGONAL_FREQUENCY: f32 = 1.110_72;
pub const MAX_RADIUS_PX: f32 = 512.0;
pub const MAX_BLUR_RADIUS: i32 = 128;
pub const MAX_RETAINED_BLUR_FLOATS: usize = 1024 * 1024; // 4 MiB high-water cap
pub const WEAVE_TABLE_SIZE: usize = 4096;

/// 캔버스 평직 요철(`paperGrainDepth`)용 4,096엔트리 지연 힙 LUT (`.data` 0B, 48 KiB).
pub struct WeaveTables {
    pub(crate) sin_x: Vec<f32>,
    pub(crate) cos_y: Vec<f32>,
    pub(crate) cos_diag: Vec<f32>,
}

impl WeaveTables {
    pub fn try_new() -> Option<Self> {
        let mut sin_x = Vec::new();
        let mut cos_y = Vec::new();
        let mut cos_diag = Vec::new();
        sin_x.try_reserve_exact(WEAVE_TABLE_SIZE).ok()?;
        cos_y.try_reserve_exact(WEAVE_TABLE_SIZE).ok()?;
        cos_diag.try_reserve_exact(WEAVE_TABLE_SIZE).ok()?;
        for at in 0..WEAVE_TABLE_SIZE {
            let f = at as f32;
            sin_x.push(sin_f32(f * WEAVE_AXIS_FREQUENCY));
            cos_y.push(cos_f32(f * WEAVE_AXIS_FREQUENCY));
            cos_diag.push(cos_f32(f * WEAVE_DIAGONAL_FREQUENCY));
        }
        Some(Self { sin_x, cos_y, cos_diag })
    }

    #[inline(always)]
    pub(crate) fn cos_y_at(&self, y: i32) -> f32 {
        if y >= 0 && (y as usize) < WEAVE_TABLE_SIZE {
            self.cos_y[y as usize]
        } else {
            cos_f32(y as f32 * WEAVE_AXIS_FREQUENCY)
        }
    }
}

#[inline(always)]
pub(crate) fn eval_weave_grain_at(x: i32, y: i32, weave: Option<&WeaveTables>) -> f32 {
    if let Some(wv) = weave {
        let sx = if x >= 0 && (x as usize) < WEAVE_TABLE_SIZE { wv.sin_x[x as usize] } else { sin_f32(x as f32 * WEAVE_AXIS_FREQUENCY) };
        let cy = wv.cos_y_at(y);
        let d = x.wrapping_add(y);
        let cd = if d >= 0 && (d as usize) < WEAVE_TABLE_SIZE { wv.cos_diag[d as usize] } else { cos_f32(d as f32 * WEAVE_DIAGONAL_FREQUENCY) };
        return 0.5 + 0.25 * sx * cy + 0.25 * cd;
    }
    let fx = x as f32;
    let fy = y as f32;
    0.5 + 0.25 * sin_f32(fx * WEAVE_AXIS_FREQUENCY) * cos_f32(fy * WEAVE_AXIS_FREQUENCY)
        + 0.25 * cos_f32((fx + fy) * WEAVE_DIAGONAL_FREQUENCY)
}

#[derive(Clone, Copy, Debug)]
pub struct DabParams {
    pub cx: f32,
    pub cy: f32,
    pub radius: f32,
    pub hardness: f32,
    pub strength: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct DabTextureParams {
    pub streak: f32,
    pub grain: f32,
    pub cx: f32,
    pub cy: f32,
    pub nx: f32,
    pub ny: f32,
    pub span: f32,
}

impl DabTextureParams {
    pub fn build(cx: f32, cy: f32, radius: f32, tx: f32, ty: f32, bristle_streak: f32, paper_grain_depth: f32) -> Option<Self> {
        let streak = if radius > 0.0 { clamp01(bristle_streak) } else { 0.0 };
        let grain = clamp01(paper_grain_depth);
        if streak <= 0.0 && grain <= 0.0 {
            return None;
        }
        let stx = if tx.is_finite() { tx } else { 1.0 };
        let sty = if ty.is_finite() { ty } else { 0.0 };
        let len = hypot_f32(stx, sty);
        let t_len = if len > 0.0 { len } else { 1.0 };
        Some(Self {
            streak,
            grain,
            cx,
            cy,
            nx: -sty / t_len,
            ny: stx / t_len,
            span: radius.max(2.0),
        })
    }
}

/// 단일 ROI 또는 희소 타일 저장소가 공통으로 구현하는 픽셀 접근 계약.
pub trait PixelBuffer {
    fn width(&self) -> u32;
    fn height(&self) -> u32;
    fn get_px(&self, x: i32, y: i32) -> [u8; 4];
    fn set_px(&mut self, x: i32, y: i32, rgba: [u8; 4]);
}

/// JS `wetMixDabUnit`과 비트 단위로 동일한 `[0, 1)` 정수 해시.
#[inline]
pub fn wet_mix_dab_unit(seed: u32, index: u32, channel_mix: u32) -> f32 {
    let mut value = seed ^ index.wrapping_add(1).wrapping_mul(0x9e37_79b1) ^ channel_mix;
    value ^= value >> 16;
    value = value.wrapping_mul(0x7feb_352d);
    value ^= value >> 15;
    value = value.wrapping_mul(0x846c_a68b);
    value ^= value >> 16;
    (value as f64 / 4_294_967_296.0) as f32
}

#[inline]
pub fn wet_mix_blur_radius(radius_px: f32) -> i32 {
    let clamped = if radius_px.is_finite() { radius_px.clamp(0.0, MAX_RADIUS_PX) } else { 0.0 };
    let r = round_f32(clamped * 0.25) as i32;
    r.clamp(1, MAX_BLUR_RADIUS)
}

#[inline]
pub fn eval_wet_mix_dab_texture(p: &DabTextureParams, x: i32, y: i32) -> f32 {
    eval_wet_mix_dab_texture_cached(p, x, y, None)
}

#[inline]
pub fn eval_wet_mix_dab_texture_cached(p: &DabTextureParams, x: i32, y: i32, weave: Option<&WeaveTables>) -> f32 {
    let mut weight = 1.0f32;
    let fx = x as f32;
    let fy = y as f32;
    if p.streak > 0.0 {
        let norm_cross = ((fx - p.cx) * p.nx + (fy - p.cy) * p.ny) / p.span;
        let tine_wave = 0.5
            + 0.35 * cos_f32(norm_cross * PI * 6.0)
            + 0.15 * sin_f32(norm_cross * PI * 13.0 + 0.7);
        weight *= 1.0 - p.streak * (1.0 - clamp01(tine_wave));
    }
    if p.grain > 0.0 {
        let height = eval_weave_grain_at(x, y, weave);
        weight *= 1.0 - p.grain * (1.0 - clamp01(height));
    }
    clamp01(weight)
}

#[inline]
fn dab_bounds(cx: f32, cy: f32, r: f32, w: i32, h: i32) -> Option<(i32, i32, i32, i32)> {
    if !r.is_finite() || r <= 0.0 || w <= 0 || h <= 0 || !cx.is_finite() || !cy.is_finite() {
        return None;
    }
    let r = r.min(MAX_RADIUS_PX);
    let min_x = (floor_f32(cx - r) as i32).clamp(0, w - 1);
    let max_x = (ceil_f32(cx + r) as i32).clamp(0, w - 1);
    let min_y = (floor_f32(cy - r) as i32).clamp(0, h - 1);
    let max_y = (ceil_f32(cy + r) as i32).clamp(0, h - 1);
    if min_x > max_x || min_y > max_y {
        return None;
    }
    Some((min_x, max_x, min_y, max_y))
}

#[inline]
fn falloff_at(d_sq: f32, r_sq: f32, edge_start: f32, edge_start_sq: f32, inv_span: f32) -> f32 {
    if d_sq > r_sq {
        return 0.0;
    }
    if d_sq <= edge_start_sq {
        1.0
    } else {
        (1.0 - (sqrt_f32(d_sq) - edge_start) * inv_span).max(0.0)
    }
}

/// 발자국 아래 바닥색의 감쇠 × 알파 가중 평균(`0..255`).
pub fn sample_wet_mix_dab_average<B: PixelBuffer>(buf: &B, dab: DabParams) -> Option<[f32; 3]> {
    let w = buf.width() as i32;
    let h = buf.height() as i32;
    let (min_x, max_x, min_y, max_y) = dab_bounds(dab.cx, dab.cy, dab.radius, w, h)?;
    let r = dab.radius;
    let r_sq = r * r;
    let edge_start = r * clamp01(dab.hardness);
    let edge_start_sq = edge_start * edge_start;
    let inv_span = 1.0 / (r - edge_start).max(1e-6);

    let mut sum_r = 0.0f64;
    let mut sum_g = 0.0f64;
    let mut sum_b = 0.0f64;
    let mut sum_w = 0.0f64;

    for y in min_y..=max_y {
        let dy = (y as f32) - dab.cy;
        let dy_sq = dy * dy;
        for x in min_x..=max_x {
            let px = buf.get_px(x, y);
            let a = px[3];
            if a == 0 {
                continue;
            }
            let dx = (x as f32) - dab.cx;
            let d_sq = dx * dx + dy_sq;
            let falloff = falloff_at(d_sq, r_sq, edge_start, edge_start_sq, inv_span);
            if falloff <= 0.0 {
                continue;
            }
            let weight = (falloff * (a as f32 / 255.0)) as f64;
            sum_r += (px[0] as f64) * weight;
            sum_g += (px[1] as f64) * weight;
            sum_b += (px[2] as f64) * weight;
            sum_w += weight;
        }
    }
    if sum_w <= WET_MIX_SAMPLE_EPSILON as f64 {
        return None;
    }
    Some([
        (sum_r / sum_w) as f32,
        (sum_g / sum_w) as f32,
        (sum_b / sum_w) as f32,
    ])
}

/// 단일 도장을 소스-오버 합성한다.
pub fn apply_wet_mix_dab<B: PixelBuffer>(
    buf: &mut B,
    dab: DabParams,
    deposit: [f32; 3],
    tex: Option<&DabTextureParams>,
) {
    apply_wet_mix_dab_cached(buf, dab, deposit, tex, None);
}

/// 공유 `WeaveTables`를 사용해 단일 도장을 소스-오버 합성한다.
pub fn apply_wet_mix_dab_cached<B: PixelBuffer>(
    buf: &mut B,
    dab: DabParams,
    deposit: [f32; 3],
    tex: Option<&DabTextureParams>,
    weave: Option<&WeaveTables>,
) {
    let s = clamp01(dab.strength);
    if s <= 0.0 {
        return;
    }
    let w = buf.width() as i32;
    let h = buf.height() as i32;
    let Some((min_x, max_x, min_y, max_y)) = dab_bounds(dab.cx, dab.cy, dab.radius, w, h) else {
        return;
    };
    let dep_r = clamp_channel(deposit[0]);
    let dep_g = clamp_channel(deposit[1]);
    let dep_b = clamp_channel(deposit[2]);
    let r = dab.radius;
    let r_sq = r * r;
    let edge_start = r * clamp01(dab.hardness);
    let edge_start_sq = edge_start * edge_start;
    let inv_span = 1.0 / (r - edge_start).max(1e-6);

    for y in min_y..=max_y {
        let dy = (y as f32) - dab.cy;
        let dy_sq = dy * dy;
        for x in min_x..=max_x {
            let dx = (x as f32) - dab.cx;
            let d_sq = dx * dx + dy_sq;
            let falloff = falloff_at(d_sq, r_sq, edge_start, edge_start_sq, inv_span);
            if falloff <= 0.0 {
                continue;
            }
            let mod_w = match tex {
                Some(t) => eval_wet_mix_dab_texture_cached(t, x, y, weave),
                None => 1.0,
            };
            let src_a = s * falloff * mod_w;
            if src_a <= 0.0 {
                continue;
            }
            let cur = buf.get_px(x, y);
            let dest_a = cur[3] as f32 / 255.0;
            let out_a = src_a + dest_a * (1.0 - src_a);
            if out_a <= 0.0 {
                continue;
            }
            let inv_out_a = 1.0 / out_a;
            let dest_w = dest_a * (1.0 - src_a) * inv_out_a;
            let src_w = src_a * inv_out_a;
            let r_out = dep_r * src_w + (cur[0] as f32) * dest_w;
            let g_out = dep_g * src_w + (cur[1] as f32) * dest_w;
            let b_out = dep_b * src_w + (cur[2] as f32) * dest_w;
            buf.set_px(x, y, [clamp_byte(r_out), clamp_byte(g_out), clamp_byte(b_out), clamp_byte(out_a * 255.0)]);
        }
    }
}

fn box_blur_line(planes: &mut [f32], start: usize, stride: usize, length: usize, radius: usize, line: &mut [f32]) {
    let window = (2 * radius + 1) as f32;
    let last = length - 1;
    for ch in 0..4 {
        let mut sum = 0.0f32;
        for k in -(radius as i32)..=(radius as i32) {
            let idx = k.clamp(0, last as i32) as usize;
            sum += planes[start + idx * stride + ch];
        }
        for i in 0..length {
            line[i * 4 + ch] = sum / window;
            let add_idx = (i + radius + 1).min(last);
            let sub_idx = i.saturating_sub(radius);
            sum += planes[start + add_idx * stride + ch] - planes[start + sub_idx * stride + ch];
        }
    }
    for i in 0..length {
        let dst = start + i * stride;
        let src = i * 4;
        planes[dst..dst + 4].copy_from_slice(&line[src..src + 4]);
    }
}

/// 상주 `planes`·`line` 버퍼를 재사용해 도장 발자국 내부 물감을 상자 흐림한다(도장당 힙 할당 0회).
pub fn blur_wet_mix_footprint<B: PixelBuffer>(
    buf: &mut B,
    dab: DabParams,
    amount: f32,
    planes: &mut Vec<f32>,
    line: &mut Vec<f32>,
) -> bool {
    let amt = clamp01(amount);
    if amt <= 0.0 {
        return true;
    }
    let w = buf.width() as i32;
    let h = buf.height() as i32;
    if !dab.radius.is_finite() || dab.radius <= 0.0 || w <= 0 || h <= 0 || !dab.cx.is_finite() || !dab.cy.is_finite() {
        return true;
    }
    let r = dab.radius.min(MAX_RADIUS_PX);
    let blur_r = wet_mix_blur_radius(r);
    let min_x = (floor_f32(dab.cx - r) as i32 - blur_r).clamp(0, w - 1);
    let max_x = (ceil_f32(dab.cx + r) as i32 + blur_r).clamp(0, w - 1);
    let min_y = (floor_f32(dab.cy - r) as i32 - blur_r).clamp(0, h - 1);
    let max_y = (ceil_f32(dab.cy + r) as i32 + blur_r).clamp(0, h - 1);
    if min_x > max_x || min_y > max_y {
        return true;
    }
    let bw = (max_x - min_x + 1) as usize;
    let bh = (max_y - min_y + 1) as usize;
    let Some(plane_len) = bw.checked_mul(bh).and_then(|v| v.checked_mul(4)) else {
        return false;
    };
    let Some(line_len) = bw.max(bh).checked_mul(4) else {
        return false;
    };
    if planes.len() < plane_len {
        let extra = plane_len - planes.len();
        if planes.try_reserve(extra).is_err() {
            return false;
        }
        planes.resize(plane_len, 0.0);
    }
    if line.len() < line_len {
        let extra = line_len - line.len();
        if line.try_reserve(extra).is_err() {
            return false;
        }
        line.resize(line_len, 0.0);
    }

    for y in 0..bh {
        let py = min_y + y as i32;
        let mut k = y * bw * 4;
        for x in 0..bw {
            let px = buf.get_px(min_x + x as i32, py);
            let a = px[3] as f32 / 255.0;
            planes[k] = px[0] as f32 * a;
            planes[k + 1] = px[1] as f32 * a;
            planes[k + 2] = px[2] as f32 * a;
            planes[k + 3] = a;
            k += 4;
        }
    }
    let blur_ru = blur_r as usize;
    for y in 0..bh {
        box_blur_line(&mut planes[..plane_len], y * bw * 4, 4, bw, blur_ru, &mut line[..line_len]);
    }
    for x in 0..bw {
        box_blur_line(&mut planes[..plane_len], x * 4, bw * 4, bh, blur_ru, &mut line[..line_len]);
    }

    let r_sq = r * r;
    let edge_start = r * clamp01(dab.hardness);
    let edge_start_sq = edge_start * edge_start;
    let inv_span = 1.0 / (r - edge_start).max(1e-6);

    for y in 0..bh {
        let py = min_y + y as i32;
        let dy = py as f32 - dab.cy;
        let dy_sq = dy * dy;
        let mut k = y * bw * 4;
        for x in 0..bw {
            let px_x = min_x + x as i32;
            let dx = px_x as f32 - dab.cx;
            let d_sq = dx * dx + dy_sq;
            let falloff = falloff_at(d_sq, r_sq, edge_start, edge_start_sq, inv_span);
            let f = falloff * amt;
            if f > 0.0 {
                let mut cur = buf.get_px(px_x, py);
                let a = cur[3] as f32 / 255.0;
                let out_a = a + (planes[k + 3] - a) * f;
                if out_a <= WET_MIX_SAMPLE_EPSILON {
                    cur[3] = 0;
                    buf.set_px(px_x, py, cur);
                } else {
                    let r_own = cur[0] as f32 * a;
                    let g_own = cur[1] as f32 * a;
                    let b_own = cur[2] as f32 * a;
                    cur[0] = clamp_byte((r_own + (planes[k] - r_own) * f) / out_a);
                    cur[1] = clamp_byte((g_own + (planes[k + 1] - g_own) * f) / out_a);
                    cur[2] = clamp_byte((b_own + (planes[k + 2] - b_own) * f) / out_a);
                    cur[3] = clamp_byte(out_a * 255.0);
                    buf.set_px(px_x, py, cur);
                }
            }
            k += 4;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::wet_mix_dab_unit;

    #[test]
    fn wet_mix_dab_unit_matches_js_bits_and_separates_channels() {
        const WETNESS_MIX: u32 = 0x5bd1_e995;
        const BLUR_MIX: u32 = 0x68e3_1da4;
        let expected = [
            (0_u32, 0_u32, WETNESS_MIX, 0x3ea9_db3f_u32),
            (0, 0, BLUR_MIX, 0x3e87_9091),
            (0x1234_5678, 7, WETNESS_MIX, 0x3f28_3c1e),
            (0x1234_5678, 7, BLUR_MIX, 0x3f55_4ea2),
            (u32::MAX, 42, WETNESS_MIX, 0x3f34_fba4),
        ];
        for (seed, idx, mix, bits) in expected {
            let v = wet_mix_dab_unit(seed, idx, mix);
            assert_eq!(v.to_bits(), bits);
            assert_eq!(wet_mix_dab_unit(seed, idx, mix).to_bits(), bits);
            assert!((0.0..1.0).contains(&v));
        }
        for i in 0..32_u32 {
            let a = wet_mix_dab_unit(0x0a0b_0c0d, i, WETNESS_MIX);
            let b = wet_mix_dab_unit(0x0a0b_0c0d, i, BLUR_MIX);
            assert!((0.0..1.0).contains(&a) && (0.0..1.0).contains(&b));
            assert_ne!(a.to_bits(), b.to_bits());
        }
    }
}
