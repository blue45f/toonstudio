//! 프로 드로잉 툴 안전 Rust 커널 (`studio-wasm64-drawing-core`, Wave-4).
//!
//! - 스머지(문지르기·핑거페인팅) 및 닷지·번·스펀지(발광 색온도 시프트 포함) 스트로크 커널을
//!   100% 안전 Rust로 제공하며, 복구·리퀴파이·플러드 스캔(`drawing_tools_pro_heal_liquify`) 및
//!   스트로크 보정·들로네 삼각분할(`drawing_tools_pro_geom`)을 통합 재익스포트한다.

use crate::{checked_rgba_len, DrawingCoreError};

pub use crate::drawing_tools_pro_geom::{
    delaunay_triangulate_2d, stabilize_stroke_samples_xyt, StabilizerKernelMode,
};
pub use crate::drawing_tools_pro_heal_liquify::{
    apply_heal_clone_dabs_rgba, apply_liquify_displacement_field_rgba,
    scan_flood_region_mask_euclidean, HealCloneDabSpec, LiquifyFieldApplySpec,
};
pub use crate::drawing_tools_pro_smudge::{smudge_stroke_rgba_in_place, SmudgeStrokeConfig};

const SMUDGE_STEP_RATIO: f64 = 0.35;
const SMUDGE_MAX_RESAMPLED_POINTS: usize = 2_000;
const DODGE_BURN_DAB_GAIN: f64 = 0.16;
const DODGE_BURN_RANGE_SIGMA: f64 = 0.22;
const GLOW_DODGE_WARM_HUE_DEG: f64 = 45.0;
const AMBIENT_BURN_COOL_HUE_DEG: f64 = 235.0;
pub(crate) const MAX_STABILIZER_SAMPLES: usize = 262_144;
pub(crate) const MAX_DELAUNAY_POINTS: usize = 4_096;

#[inline]
pub(crate) fn f64_to_u8_clamped_ties_even(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        v.round_ties_even() as u8
    }
}

#[inline]
pub(crate) fn clamp01(v: f64) -> f64 {
    if !v.is_finite() {
        0.0
    } else {
        v.clamp(0.0, 1.0)
    }
}

/// 폴리라인을 일정 간격(`step`)으로 균등 리샘플한다 (`studio-smudge.ts` `resampleSmudgePath` 동치).
pub fn resample_polyline_uniform(points_xy: &[[f32; 2]], step: f64) -> Vec<[f64; 2]> {
    if points_xy.len() < 2 {
        return points_xy
            .iter()
            .map(|p| [f64::from(p[0]), f64::from(p[1])])
            .collect();
    }
    let safe_step = if step.is_finite() && step > 0.0 {
        step
    } else {
        1.0
    };
    let first = [f64::from(points_xy[0][0]), f64::from(points_xy[0][1])];
    let mut out = Vec::with_capacity(points_xy.len().min(SMUDGE_MAX_RESAMPLED_POINTS));
    out.push(first);
    let mut prev = first;
    let mut carried = 0.0_f64;

    for pt in &points_xy[1..] {
        let curr = [f64::from(pt[0]), f64::from(pt[1])];
        let seg_len = (curr[0] - prev[0]).hypot(curr[1] - prev[1]);
        if seg_len == 0.0 || !seg_len.is_finite() {
            continue;
        }
        let mut traveled = safe_step - carried;
        while traveled <= seg_len {
            let t = traveled / seg_len;
            out.push([
                prev[0] + (curr[0] - prev[0]) * t,
                prev[1] + (curr[1] - prev[1]) * t,
            ]);
            if out.len() >= SMUDGE_MAX_RESAMPLED_POINTS {
                return out;
            }
            traveled += safe_step;
        }
        carried = seg_len - (traveled - safe_step);
        prev = curr;
    }

    if let (Some(&last), Some(final_raw)) = (out.last(), points_xy.last()) {
        let fp = [f64::from(final_raw[0]), f64::from(final_raw[1])];
        if (last[0] != fp[0] || last[1] != fp[1]) && out.len() < SMUDGE_MAX_RESAMPLED_POINTS {
            out.push(fp);
        }
    }
    out
}

/// 닷지·번·스펀지 모드.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DodgeBurnKernelMode {
    Dodge,
    Burn,
    SpongeSaturate,
    SpongeDesaturate,
}

impl DodgeBurnKernelMode {
    #[must_use]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Dodge),
            1 => Some(Self::Burn),
            2 => Some(Self::SpongeSaturate),
            3 => Some(Self::SpongeDesaturate),
            _ => None,
        }
    }
}

/// 닷지·번 톤 영역.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DodgeBurnTonalRange {
    Shadows,
    Midtones,
    Highlights,
}

impl DodgeBurnTonalRange {
    #[must_use]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Shadows),
            1 => Some(Self::Midtones),
            2 => Some(Self::Highlights),
            _ => None,
        }
    }

    const fn center(self) -> f64 {
        match self {
            Self::Shadows => 0.15,
            Self::Midtones => 0.5,
            Self::Highlights => 0.85,
        }
    }
}

/// 닷지·번·스펀지 스트로크 설정.
#[derive(Debug, Clone, Copy)]
pub struct DodgeBurnStrokeConfig {
    pub radius_px: f32,
    pub hardness: f32,
    pub exposure: f32,
    pub mode: DodgeBurnKernelMode,
    pub range: DodgeBurnTonalRange,
    pub protect_tones: bool,
    pub color_glow_shift: f32,
}

#[inline]
fn rgb_to_hsl(r: u8, g: u8, b: u8) -> (f64, f64, f64) {
    let rf = f64::from(r) / 255.0;
    let gf = f64::from(g) / 255.0;
    let bf = f64::from(b) / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let l = (max + min) * 0.5;
    let d = max - min;
    if d == 0.0 {
        return (0.0, 0.0, l);
    }
    let s = if l > 0.5 {
        d / (2.0 - max - min)
    } else {
        d / (max + min)
    };
    let mut h = if max == rf {
        ((gf - bf) / d) + if gf < bf { 6.0 } else { 0.0 }
    } else if max == gf {
        (bf - rf) / d + 2.0
    } else {
        (rf - gf) / d + 4.0
    };
    h *= 60.0;
    (h, s, l)
}

#[inline]
fn hue_to_rgb(p: f64, q: f64, mut t: f64) -> f64 {
    if t < 0.0 {
        t += 1.0;
    }
    if t > 1.0 {
        t -= 1.0;
    }
    if t < 1.0 / 6.0 {
        p + (q - p) * 6.0 * t
    } else if t < 0.5 {
        q
    } else if t < 2.0 / 3.0 {
        p + (q - p) * (2.0 / 3.0 - t) * 6.0
    } else {
        p
    }
}

#[inline]
fn hsl_to_rgb(h_deg: f64, s: f64, l: f64) -> [u8; 3] {
    let sc = clamp01(s);
    let lc = clamp01(l);
    if sc == 0.0 {
        let gray = (lc * 255.0).round() as u8;
        return [gray, gray, gray];
    }
    let hn = (((h_deg % 360.0) + 360.0) % 360.0) / 360.0;
    let q = if lc < 0.5 {
        lc * (1.0 + sc)
    } else {
        lc + sc - lc * sc
    };
    let p = 2.0 * lc - q;
    [
        (hue_to_rgb(p, q, hn + 1.0 / 3.0) * 255.0)
            .round()
            .clamp(0.0, 255.0) as u8,
        (hue_to_rgb(p, q, hn) * 255.0).round().clamp(0.0, 255.0) as u8,
        (hue_to_rgb(p, q, hn - 1.0 / 3.0) * 255.0)
            .round()
            .clamp(0.0, 255.0) as u8,
    ]
}

#[inline]
fn shift_hue_shortest_arc(hue_deg: f64, target_deg: f64, t: f64) -> f64 {
    let safe_h = ((hue_deg % 360.0) + 360.0) % 360.0;
    let safe_target = ((target_deg % 360.0) + 360.0) % 360.0;
    let blend = clamp01(t);
    if blend <= 0.0 {
        return safe_h;
    }
    let delta = ((safe_target - safe_h + 540.0) % 360.0) - 180.0;
    (safe_h + delta * blend + 360.0) % 360.0
}

/// 닷지·번·스펀지 스트로크를 제자리 적용하고 처리된 도장(dab) 수를 반환한다.
pub fn dodge_burn_stroke_rgba_in_place(
    rgba: &mut [u8],
    width: u32,
    height: u32,
    points_xy: &[[f32; 2]],
    cfg: &DodgeBurnStrokeConfig,
) -> Result<usize, DrawingCoreError> {
    let expected = checked_rgba_len(width, height)?;
    if rgba.len() != expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected,
            actual: rgba.len(),
        });
    }
    let exposure = f64::from(cfg.exposure);
    if points_xy.is_empty() || !exposure.is_finite() || exposure <= 0.0 {
        return Ok(0);
    }
    let r = if cfg.radius_px.is_finite() {
        f64::from(cfg.radius_px).max(1.0)
    } else {
        1.0
    };
    let gain = (exposure / 100.0).min(1.0) * DODGE_BURN_DAB_GAIN;
    if gain <= 0.0 {
        return Ok(0);
    }
    let hardness = clamp01(f64::from(cfg.hardness));
    let edge_start = r * hardness;
    let span = (r - edge_start).max(1e-6);
    let glow_shift = clamp01(f64::from(cfg.color_glow_shift));
    let w_i = width as i64;
    let h_i = height as i64;
    let w_u = width as usize;

    let resampled = resample_polyline_uniform(points_xy, r * SMUDGE_STEP_RATIO);
    let mut dab_count = 0usize;
    for center in resampled.iter().take(SMUDGE_MAX_RESAMPLED_POINTS) {
        if !center[0].is_finite() || !center[1].is_finite() {
            continue;
        }
        let min_x = ((center[0] - r).floor() as i64).clamp(0, w_i - 1);
        let max_x = ((center[0] + r).ceil() as i64).clamp(0, w_i - 1);
        let min_y = ((center[1] - r).floor() as i64).clamp(0, h_i - 1);
        let max_y = ((center[1] + r).ceil() as i64).clamp(0, h_i - 1);
        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let dx = x as f64 - center[0];
                let dy = y as f64 - center[1];
                let d2 = dx * dx + dy * dy;
                if d2 > r * r {
                    continue;
                }
                let dist = d2.sqrt();
                let falloff = if dist <= edge_start {
                    1.0
                } else {
                    (1.0 - (dist - edge_start) / span).max(0.0)
                };
                if falloff <= 0.0 {
                    continue;
                }
                let idx = (y as usize * w_u + x as usize) * 4;
                if rgba[idx + 3] == 0 {
                    continue;
                }
                let (h_cur, s_cur, l_cur) = rgb_to_hsl(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
                let (mut next_h, mut next_s, mut next_l) = (h_cur, s_cur, l_cur);
                match cfg.mode {
                    DodgeBurnKernelMode::SpongeSaturate | DodgeBurnKernelMode::SpongeDesaturate => {
                        if s_cur <= 0.0 {
                            continue;
                        }
                        let amt = gain * falloff;
                        next_s = if cfg.mode == DodgeBurnKernelMode::SpongeSaturate {
                            clamp01(s_cur + amt)
                        } else {
                            clamp01(s_cur - amt)
                        };
                        if (next_s - s_cur).abs() <= f64::EPSILON {
                            continue;
                        }
                    }
                    DodgeBurnKernelMode::Dodge | DodgeBurnKernelMode::Burn => {
                        let d_l = clamp01(l_cur) - cfg.range.center();
                        let tonal_w = (-(d_l * d_l)
                            / (2.0 * DODGE_BURN_RANGE_SIGMA * DODGE_BURN_RANGE_SIGMA))
                            .exp();
                        let amt = gain * falloff * tonal_w;
                        if amt <= 0.0 {
                            continue;
                        }
                        let is_dodge = cfg.mode == DodgeBurnKernelMode::Dodge;
                        next_l = if is_dodge {
                            clamp01(l_cur + (1.0 - l_cur) * amt)
                        } else {
                            clamp01(l_cur - l_cur * amt)
                        };
                        if s_cur > 0.0 && (cfg.protect_tones || glow_shift > 0.0) {
                            let boost =
                                (if cfg.protect_tones { 0.65 } else { 0.0 }) + glow_shift * 0.85;
                            next_s = clamp01(s_cur + (1.0 - s_cur) * amt * boost.min(1.2));
                            if glow_shift > 0.0 {
                                let target = if is_dodge {
                                    GLOW_DODGE_WARM_HUE_DEG
                                } else {
                                    AMBIENT_BURN_COOL_HUE_DEG
                                };
                                next_h =
                                    shift_hue_shortest_arc(h_cur, target, amt * glow_shift * 0.75);
                            }
                        }
                    }
                }
                let [nr, ng, nb] = hsl_to_rgb(next_h, next_s, next_l);
                rgba[idx] = nr;
                rgba[idx + 1] = ng;
                rgba[idx + 2] = nb;
            }
        }
        dab_count += 1;
    }
    Ok(dab_count)
}
