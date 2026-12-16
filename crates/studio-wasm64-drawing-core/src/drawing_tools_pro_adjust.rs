//! Wave-4 프로 드로잉 툴 — 래스터 보정 9종(`BrightnessContrast`..`SelectiveColor`) 및 `.cube` 3D LUT 삼선형 보간 커널.

use crate::drawing_tools_pro_kernel::f64_to_u8_clamped_ties_even;
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

/// `wasm_apply_raster_adjustment_rgba` 파라미터 슬롯 고정 길이 (`f32[40]`).
pub const RASTER_ADJUST_PARAM_LEN: usize = 40;

/// 래스터 비파괴 보정 종류 (`wasm64-extended-suite-drawing-pro.ts` `resolveAdjustmentKindCode` 동치).
#[repr(u32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RasterAdjustmentKind {
    BrightnessContrast = 0,
    Exposure = 1,
    Vibrance = 2,
    Invert = 3,
    Posterize = 4,
    Threshold = 5,
    BlackWhite = 6,
    PhotoFilter = 7,
    SelectiveColor = 8,
}

impl RasterAdjustmentKind {
    #[must_use]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::BrightnessContrast),
            1 => Some(Self::Exposure),
            2 => Some(Self::Vibrance),
            3 => Some(Self::Invert),
            4 => Some(Self::Posterize),
            5 => Some(Self::Threshold),
            6 => Some(Self::BlackWhite),
            7 => Some(Self::PhotoFilter),
            8 => Some(Self::SelectiveColor),
            _ => None,
        }
    }
}

#[inline]
fn param_at(params: &[f32], idx: usize) -> f64 {
    params
        .get(idx)
        .copied()
        .map_or(0.0, |v| if v.is_finite() { f64::from(v) } else { 0.0 })
}

fn validate_rgba_slice(rgba: &[u8], width: u32, height: u32) -> Result<usize, DrawingCoreError> {
    let pixels = checked_pixel_count(width, height)?;
    let expected = checked_rgba_len(width, height)?;
    if rgba.len() < expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected,
            actual: rgba.len(),
        });
    }
    Ok(pixels)
}

#[inline]
fn apply_black_white_pixel(r: f64, g: f64, b: f64, params: &[f32]) -> [u8; 3] {
    let mx = r.max(g).max(b);
    let mn = r.min(g).min(b);
    let chroma = mx - mn;
    let gray = if chroma <= 1e-9 {
        mn
    } else {
        let (w_primary, w_secondary, ratio) = if (b - mn).abs() <= 1e-9 {
            if r >= g {
                (param_at(params, 0), param_at(params, 1), (g - mn) / chroma)
            } else {
                (param_at(params, 2), param_at(params, 1), (r - mn) / chroma)
            }
        } else if (r - mn).abs() <= 1e-9 {
            if g >= b {
                (param_at(params, 2), param_at(params, 3), (b - mn) / chroma)
            } else {
                (param_at(params, 4), param_at(params, 3), (g - mn) / chroma)
            }
        } else if b >= r {
            (param_at(params, 4), param_at(params, 5), (r - mn) / chroma)
        } else {
            (param_at(params, 0), param_at(params, 5), (b - mn) / chroma)
        };
        let weight = ((1.0 - ratio) * w_primary + ratio * w_secondary) / 100.0;
        mn + chroma * weight
    };
    if param_at(params, 6) > 0.5 {
        [
            f64_to_u8_clamped_ties_even(gray * (0.4 + 1.2 * (param_at(params, 7) / 255.0))),
            f64_to_u8_clamped_ties_even(gray * (0.4 + 1.2 * (param_at(params, 8) / 255.0))),
            f64_to_u8_clamped_ties_even(gray * (0.4 + 1.2 * (param_at(params, 9) / 255.0))),
        ]
    } else {
        let u = f64_to_u8_clamped_ties_even(gray);
        [u, u, u]
    }
}

#[inline]
fn apply_selective_color_pixel(r: f64, g: f64, b: f64, params: &[f32]) -> [u8; 3] {
    let absolute = param_at(params, 0) > 0.5;
    let mx = r.max(g).max(b);
    let mn = r.min(g).min(b);
    let lum = (mx + mn) / 510.0;
    let bucket = if mx - mn < 12.0 {
        if lum > 0.8 {
            6
        } else if lum < 0.2 {
            8
        } else {
            7
        }
    } else {
        let d = mx - mn;
        let mut h = if (mx - r).abs() <= 1e-9 {
            ((g - b) / d).rem_euclid(6.0)
        } else if (mx - g).abs() <= 1e-9 {
            (b - r) / d + 2.0
        } else {
            (r - g) / d + 4.0
        } * 60.0;
        if h < 0.0 {
            h += 360.0;
        }
        if !(30.0..330.0).contains(&h) {
            0
        } else if h < 90.0 {
            1
        } else if h < 150.0 {
            2
        } else if h < 210.0 {
            3
        } else if h < 270.0 {
            4
        } else {
            5
        }
    };
    let base = 1 + bucket * 4;
    let (ac, am, ay, ak) = (
        param_at(params, base),
        param_at(params, base + 1),
        param_at(params, base + 2),
        param_at(params, base + 3),
    );
    let delta = |ch: f64, adj: f64| -> f64 {
        if absolute {
            (adj / 100.0) * 255.0
        } else {
            (adj / 100.0) * ch
        }
    };
    let c = (255.0 - r + delta(255.0 - r, ac)).clamp(0.0, 255.0);
    let m = (255.0 - g + delta(255.0 - g, am)).clamp(0.0, 255.0);
    let y = (255.0 - b + delta(255.0 - b, ay)).clamp(0.0, 255.0);
    let k_base = (255.0 - (255.0 - c).max(255.0 - m).max(255.0 - y)).max(0.0);
    let k_shift = delta(k_base, ak);
    [
        f64_to_u8_clamped_ties_even(255.0 - c - k_shift),
        f64_to_u8_clamped_ties_even(255.0 - m - k_shift),
        f64_to_u8_clamped_ties_even(255.0 - y - k_shift),
    ]
}

/// 래스터 보정 9종을 제자리 실행하고 처리된 픽셀 수를 반환한다 (알파 보존).
pub fn apply_raster_adjustment_in_place(
    rgba: &mut [u8],
    width: u32,
    height: u32,
    kind: RasterAdjustmentKind,
    params: &[f32],
) -> Result<usize, DrawingCoreError> {
    let pixels = validate_rgba_slice(rgba, width, height)?;
    for px in rgba[..pixels * 4].as_chunks_mut::<4>().0 {
        let (r, g, b) = (f64::from(px[0]), f64::from(px[1]), f64::from(px[2]));
        let [nr, ng, nb] = match kind {
            RasterAdjustmentKind::BrightnessContrast => {
                let shift = (param_at(params, 0) / 150.0) * 127.5;
                let factor = 1.0 + param_at(params, 1) / 100.0;
                [
                    f64_to_u8_clamped_ties_even((r - 127.5) * factor + 127.5 + shift),
                    f64_to_u8_clamped_ties_even((g - 127.5) * factor + 127.5 + shift),
                    f64_to_u8_clamped_ties_even((b - 127.5) * factor + 127.5 + shift),
                ]
            }
            RasterAdjustmentKind::Exposure => {
                let mult = 2.0_f64.powf(param_at(params, 0));
                let gamma_raw = param_at(params, 1);
                let gamma = if gamma_raw == 0.0 {
                    1.0
                } else {
                    gamma_raw.clamp(0.1, 3.0)
                };
                let inv_gamma = 1.0 / gamma;
                let offset = param_at(params, 2);
                let map = |c: f64| {
                    f64_to_u8_clamped_ties_even(
                        255.0
                            * ((c / 255.0) * mult + offset)
                                .clamp(0.0, 1.0)
                                .powf(inv_gamma),
                    )
                };
                [map(r), map(g), map(b)]
            }
            RasterAdjustmentKind::Vibrance => {
                let vib_unit = param_at(params, 0) / 100.0;
                let sat_scale = 1.0 + param_at(params, 1) / 100.0;
                let cur_sat = (r.max(g).max(b) - r.min(g).min(b)) / 255.0;
                let scale = sat_scale * (1.0 + vib_unit * (1.0 - cur_sat));
                let l = 0.299 * r + 0.587 * g + 0.114 * b;
                [
                    f64_to_u8_clamped_ties_even(l + (r - l) * scale),
                    f64_to_u8_clamped_ties_even(l + (g - l) * scale),
                    f64_to_u8_clamped_ties_even(l + (b - l) * scale),
                ]
            }
            RasterAdjustmentKind::Invert => [255 - px[0], 255 - px[1], 255 - px[2]],
            RasterAdjustmentKind::Posterize => {
                let levels = param_at(params, 0).round().clamp(2.0, 255.0);
                let band = 256.0 / levels;
                let scale = 255.0 / (levels - 1.0);
                let map = |c: f64| {
                    f64_to_u8_clamped_ties_even((c / band).floor().min(levels - 1.0) * scale)
                };
                [map(r), map(g), map(b)]
            }
            RasterAdjustmentKind::Threshold => {
                let level = param_at(params, 0);
                let lum = (0.299 * r + 0.587 * g + 0.114 * b).round();
                let v = if lum < level { 0 } else { 255 };
                [v, v, v]
            }
            RasterAdjustmentKind::BlackWhite => apply_black_white_pixel(r, g, b, params),
            RasterAdjustmentKind::PhotoFilter => {
                let (fr, fg, fb) = (
                    param_at(params, 0),
                    param_at(params, 1),
                    param_at(params, 2),
                );
                let d = (param_at(params, 3) / 100.0).clamp(0.0, 1.0);
                let preserve_lum = param_at(params, 4) > 0.5;
                let mut nr = r * ((1.0 - d) + (fr / 255.0) * d);
                let mut ng = g * ((1.0 - d) + (fg / 255.0) * d);
                let mut nb = b * ((1.0 - d) + (fb / 255.0) * d);
                if preserve_lum {
                    let orig_lum = 0.299 * r + 0.587 * g + 0.114 * b;
                    let new_lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
                    if new_lum > 1e-6 {
                        let k = orig_lum / new_lum;
                        nr *= k;
                        ng *= k;
                        nb *= k;
                    }
                }
                [
                    f64_to_u8_clamped_ties_even(nr),
                    f64_to_u8_clamped_ties_even(ng),
                    f64_to_u8_clamped_ties_even(nb),
                ]
            }
            RasterAdjustmentKind::SelectiveColor => apply_selective_color_pixel(r, g, b, params),
        };
        px[0] = nr;
        px[1] = ng;
        px[2] = nb;
    }
    Ok(pixels)
}

/// `.cube` 3D LUT 삼선형 보간을 제자리 적용하고 처리된 픽셀 수를 반환한다.
pub fn apply_cube_lut_3d_in_place(
    rgba: &mut [u8],
    width: u32,
    height: u32,
    lut: &[f32],
    lut_size: u32,
    bgr_order: bool,
) -> Result<usize, DrawingCoreError> {
    let pixels = validate_rgba_slice(rgba, width, height)?;
    let n = lut_size as usize;
    if !(2..=64).contains(&n) {
        return Err(DrawingCoreError::InvalidParameter { name: "lut_size" });
    }
    let expected = n
        .checked_mul(n)
        .and_then(|v| v.checked_mul(n))
        .and_then(|v| v.checked_mul(3))
        .ok_or(DrawingCoreError::InvalidParameter { name: "lut_size" })?;
    if lut.len() < expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected,
            actual: lut.len(),
        });
    }
    let scale = (n - 1) as f64 / 255.0;
    let max_idx = n - 1;
    let sample = |ri: usize, gi: usize, bi: usize, ch: usize| -> f64 {
        let v = lut[((bi * n + gi) * n + ri) * 3 + ch];
        if v.is_finite() {
            f64::from(v)
        } else {
            0.0
        }
    };
    for px in rgba[..pixels * 4].as_chunks_mut::<4>().0 {
        let (in0, in1, in2) = if bgr_order {
            (f64::from(px[2]), f64::from(px[1]), f64::from(px[0]))
        } else {
            (f64::from(px[0]), f64::from(px[1]), f64::from(px[2]))
        };
        let (rf, gf, bf) = (in0 * scale, in1 * scale, in2 * scale);
        let (r0, g0, b0) = (
            (rf.floor() as usize).min(max_idx),
            (gf.floor() as usize).min(max_idx),
            (bf.floor() as usize).min(max_idx),
        );
        let (r1, g1, b1) = (
            (r0 + 1).min(max_idx),
            (g0 + 1).min(max_idx),
            (b0 + 1).min(max_idx),
        );
        let (dr, dg, db) = (rf - r0 as f64, gf - g0 as f64, bf - b0 as f64);
        let mut out = [0u8; 3];
        for (ch, slot) in out.iter_mut().enumerate() {
            let c00 = sample(r0, g0, b0, ch) * (1.0 - dr) + sample(r1, g0, b0, ch) * dr;
            let c01 = sample(r0, g0, b1, ch) * (1.0 - dr) + sample(r1, g0, b1, ch) * dr;
            let c10 = sample(r0, g1, b0, ch) * (1.0 - dr) + sample(r1, g1, b0, ch) * dr;
            let c11 = sample(r0, g1, b1, ch) * (1.0 - dr) + sample(r1, g1, b1, ch) * dr;
            let c0 = c00 * (1.0 - dg) + c10 * dg;
            let c1 = c01 * (1.0 - dg) + c11 * dg;
            *slot = f64_to_u8_clamped_ties_even((c0 * (1.0 - db) + c1 * db) * 255.0);
        }
        px[0] = out[0];
        px[1] = out[1];
        px[2] = out[2];
    }
    Ok(pixels)
}
