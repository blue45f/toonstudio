//! 프로 드로잉 툴 안전 Rust 커널 (`studio-wasm64-drawing-core`, Wave-4).
//!
//! - 스머지(문지르기·핑거페인팅) 및 닷지·번·스펀지(발광 색온도 시프트 포함) 스트로크 커널을
//!   100% 안전 Rust로 제공하며, 복구·리퀴파이·플러드 스캔(`drawing_tools_pro_heal_liquify`) 및
//!   스트로크 보정·들로네 삼각분할(`drawing_tools_pro_geom`)을 통합 재익스포트한다.

use crate::scratch_arena::with_kernel_scratch_result;
use crate::{checked_rgba_len, DrawingCoreError};

pub use crate::drawing_tools_pro_geom::{
    delaunay_triangulate_2d, stabilize_stroke_samples_xyt, StabilizerKernelMode,
};
pub use crate::drawing_tools_pro_heal_liquify::{
    apply_heal_clone_dabs_rgba, apply_liquify_displacement_field_rgba,
    scan_flood_region_mask_euclidean, HealCloneDabSpec, LiquifyFieldApplySpec,
};

const SMUDGE_STEP_RATIO: f64 = 0.35;
const SMUDGE_MAX_RESAMPLED_POINTS: usize = 2_000;
const SMUDGE_PREMULTIPLY_EPSILON: f64 = 1.0 / 1020.0;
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

/// 스머지 브러시 설정.
#[derive(Debug, Clone, Copy)]
pub struct SmudgeStrokeConfig {
    pub radius_px: f32,
    pub strength: f32,
    /// 음수이면 기본 2차 감쇠(`t^2`), `0..=1`이면 중심 코어 유지 감쇠.
    pub hardness: f32,
    pub finger_rgba: [u8; 4],
    pub finger_amount: f32,
    pub finger_decay: f32,
}

#[inline]
fn f32_to_u8_clamped_ties_even(v: f32) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        v.round_ties_even() as u8
    }
}

#[inline]
fn smudge_brush_weight_f32(
    dx: f32,
    dy2: f32,
    r_sq: f32,
    inv_r: f32,
    core_ratio: Option<(f32, f32)>,
) -> f32 {
    let dist2 = dx * dx + dy2;
    if dist2 >= r_sq {
        return 0.0;
    }
    let norm_dist = dist2.sqrt() * inv_r;
    match core_ratio {
        None => {
            let t = 1.0 - norm_dist;
            t * t
        }
        Some((core, inv_span)) => {
            if norm_dist <= core {
                1.0
            } else {
                let u = 1.0 - (norm_dist - core) * inv_span;
                u * u
            }
        }
    }
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline]
#[allow(clippy::too_many_arguments)]
fn smudge_blend_row_simd128(
    rgba_row: &mut [u8],
    snap_row: &[u8],
    min_x: usize,
    sx_start: usize,
    sx_end: usize,
    curr_x: f32,
    dy2: f32,
    r_sq: f32,
    inv_r: f32,
    core_ratio: Option<(f32, f32)>,
    strength: f32,
) -> usize {
    use core::arch::wasm32::*;
    const INV_255: f32 = 1.0 / 255.0;
    let zero = f32x4_splat(0.0);
    let one = f32x4_splat(1.0);
    let r_sq_v = f32x4_splat(r_sq);
    let inv_r_v = f32x4_splat(inv_r);
    let dy2_v = f32x4_splat(dy2);
    let str_v = f32x4_splat(strength);
    let inv_255_v = f32x4_splat(INV_255);
    let eps_v = f32x4_splat(SMUDGE_PREMULTIPLY_EPSILON as f32);
    let lane_offs = f32x4(0.0, 1.0, 2.0, 3.0);

    let mut sx = sx_start;
    while sx + 4 <= sx_end {
        let dest_x = min_x + sx;
        let dx = f32x4_add(f32x4_splat(dest_x as f32 - curr_x), lane_offs);
        let d2 = f32x4_add(f32x4_mul(dx, dx), dy2_v);
        let inside = f32x4_lt(d2, r_sq_v);
        if !v128_any_true(inside) {
            sx += 4;
            continue;
        }
        let norm = f32x4_mul(f32x4_sqrt(d2), inv_r_v);
        let w = match core_ratio {
            None => {
                let t = f32x4_sub(one, norm);
                f32x4_mul(t, t)
            }
            Some((core, inv_span)) => {
                let core_v = f32x4_splat(core);
                let u = f32x4_sub(one, f32x4_mul(f32x4_sub(norm, core_v), f32x4_splat(inv_span)));
                v128_bitselect(one, f32x4_mul(u, u), f32x4_le(norm, core_v))
            }
        };
        let amt = v128_and(f32x4_mul(str_v, w), inside);
        let active = f32x4_gt(amt, zero);
        if !v128_any_true(active) {
            sx += 4;
            continue;
        }
        let d0 = dest_x * 4;
        let s0 = sx * 4;
        let da_raw = f32x4(
            f32::from(rgba_row[d0 + 3]),
            f32::from(rgba_row[d0 + 7]),
            f32::from(rgba_row[d0 + 11]),
            f32::from(rgba_row[d0 + 15]),
        );
        let sa_raw = f32x4(
            f32::from(snap_row[s0 + 3]),
            f32::from(snap_row[s0 + 7]),
            f32::from(snap_row[s0 + 11]),
            f32::from(snap_row[s0 + 15]),
        );
        let da = f32x4_mul(da_raw, inv_255_v);
        let sa = f32x4_mul(sa_raw, inv_255_v);
        let out_a = f32x4_add(da, f32x4_mul(f32x4_sub(sa, da), amt));
        let a_ok = f32x4_gt(out_a, eps_v);
        let inv_a = f32x4_div(one, v128_bitselect(out_a, one, a_ok));
        let a_out = f32x4_add(da_raw, f32x4_mul(f32x4_sub(sa_raw, da_raw), amt));
        let mask = i32x4_bitmask(active);
        let ok_mask = i32x4_bitmask(a_ok);

        for c in 0..3 {
            let dc = f32x4(
                f32::from(rgba_row[d0 + c]),
                f32::from(rgba_row[d0 + 4 + c]),
                f32::from(rgba_row[d0 + 8 + c]),
                f32::from(rgba_row[d0 + 12 + c]),
            );
            let sc = f32x4(
                f32::from(snap_row[s0 + c]),
                f32::from(snap_row[s0 + 4 + c]),
                f32::from(snap_row[s0 + 8 + c]),
                f32::from(snap_row[s0 + 12 + c]),
            );
            let dp = f32x4_mul(dc, da);
            let sp = f32x4_mul(sc, sa);
            let out_c = f32x4_mul(f32x4_add(dp, f32x4_mul(f32x4_sub(sp, dp), amt)), inv_a);
            if (mask & ok_mask & 1) != 0 { rgba_row[d0 + c] = f32_to_u8_clamped_ties_even(f32x4_extract_lane::<0>(out_c)); }
            if (mask & ok_mask & 2) != 0 { rgba_row[d0 + 4 + c] = f32_to_u8_clamped_ties_even(f32x4_extract_lane::<1>(out_c)); }
            if (mask & ok_mask & 4) != 0 { rgba_row[d0 + 8 + c] = f32_to_u8_clamped_ties_even(f32x4_extract_lane::<2>(out_c)); }
            if (mask & ok_mask & 8) != 0 { rgba_row[d0 + 12 + c] = f32_to_u8_clamped_ties_even(f32x4_extract_lane::<3>(out_c)); }
        }
        if (mask & 1) != 0 { rgba_row[d0 + 3] = f32_to_u8_clamped_ties_even(f32x4_extract_lane::<0>(a_out)); }
        if (mask & 2) != 0 { rgba_row[d0 + 7] = f32_to_u8_clamped_ties_even(f32x4_extract_lane::<1>(a_out)); }
        if (mask & 4) != 0 { rgba_row[d0 + 11] = f32_to_u8_clamped_ties_even(f32x4_extract_lane::<2>(a_out)); }
        if (mask & 8) != 0 { rgba_row[d0 + 15] = f32_to_u8_clamped_ties_even(f32x4_extract_lane::<3>(a_out)); }
        sx += 4;
    }
    sx
}

/// 스머지(문지르기·핑거페인팅) 스트로크를 제자리 실행하고 처리된 dab 수를 반환한다.
pub fn smudge_stroke_rgba_in_place(
    rgba: &mut [u8],
    width: u32,
    height: u32,
    points_xy: &[[f32; 2]],
    cfg: &SmudgeStrokeConfig,
) -> Result<usize, DrawingCoreError> {
    let expected = checked_rgba_len(width, height)?;
    if rgba.len() != expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected,
            actual: rgba.len(),
        });
    }
    let strength_f64 = f64::from(cfg.strength);
    if points_xy.len() < 2 || !strength_f64.is_finite() || strength_f64 <= 0.0 {
        return Ok(0);
    }
    let safe_radius = if cfg.radius_px.is_finite() {
        f64::from(cfg.radius_px).max(1.0)
    } else {
        1.0
    };
    let resampled = resample_polyline_uniform(points_xy, safe_radius * SMUDGE_STEP_RATIO);
    if resampled.len() < 2 {
        return Ok(0);
    }

    let safe_r_f32 = safe_radius as f32;
    let r_sq = safe_r_f32 * safe_r_f32;
    let inv_r = 1.0_f32 / safe_r_f32;
    let strength = strength_f64 as f32;
    let core_ratio = if cfg.hardness.is_finite() && cfg.hardness >= 0.0 {
        let core = (clamp01(f64::from(cfg.hardness)) * 0.8) as f32;
        Some((core, 1.0_f32 / (1.0 - core).max(1e-6)))
    } else {
        None
    };
    const INV_255: f32 = 1.0 / 255.0;
    let finger_amount0 = clamp01(f64::from(cfg.finger_amount));
    let one_minus_decay = 1.0_f64 - clamp01(f64::from(cfg.finger_decay));
    let [fr, fg, fb, fa] = cfg.finger_rgba.map(f32::from);
    let fg_a = fa * INV_255;
    let (fg_rp, fg_gp, fg_bp) = (fr * fg_a, fg * fg_a, fb * fg_a);

    let w_i = width as i64;
    let h_i = height as i64;
    let w_u = width as usize;
    let row_bytes = w_u * 4;
    let r_ceil = safe_radius.ceil() as i64;
    let max_snap_w = (w_i.min(r_ceil * 2 + 2)).max(1) as usize;
    let max_snap_h = (h_i.min(r_ceil * 2 + 2)).max(1) as usize;
    let snap_bytes = max_snap_w * max_snap_h * 4;
    with_kernel_scratch_result(|pool| {
        let snapshot = pool.slice_u8_a(snap_bytes, false);
        let mut applied_dabs = 0usize;
        let mut cur_finger_mix = finger_amount0;

        for i in 1..resampled.len() {
            let prev = resampled[i - 1];
            let curr = resampled[i];
            let off_x = prev[0] - curr[0];
            let off_y = prev[1] - curr[1];
            let min_x = ((curr[0] - r_ceil as f64).floor() as i64).clamp(0, w_i - 1);
            let max_x = ((curr[0] + r_ceil as f64).ceil() as i64).clamp(0, w_i - 1);
            let min_y = ((curr[1] - r_ceil as f64).floor() as i64).clamp(0, h_i - 1);
            let max_y = ((curr[1] + r_ceil as f64).ceil() as i64).clamp(0, h_i - 1);
            if min_x > max_x || min_y > max_y {
                cur_finger_mix *= one_minus_decay;
                continue;
            }
            let box_w = (max_x - min_x + 1) as usize;
            let box_h = (max_y - min_y + 1) as usize;
            let step_finger_mix = cur_finger_mix as f32;
            cur_finger_mix *= one_minus_decay;
            let box_row_bytes = box_w * 4;

            if step_finger_mix <= 1e-5 {
                let src_x_lo_f = min_x as f64 + off_x;
                let src_x_lo_i = src_x_lo_f.round() as i64;
                let src_x_hi_i = (max_x as f64 + off_x).round() as i64;
                let can_bulk_copy_x = src_x_lo_f >= 0.0
                    && src_x_lo_i >= 0
                    && src_x_hi_i < w_i
                    && (src_x_hi_i - src_x_lo_i) == (max_x - min_x);
                for sy in 0..box_h {
                    let src_y = ((min_y + sy as i64) as f64 + off_y).round() as i64;
                    let src_row_off = (src_y.clamp(0, h_i - 1) as usize) * row_bytes;
                    let dst_row_off = sy * box_row_bytes;
                    if can_bulk_copy_x {
                        let s_off = src_row_off + (src_x_lo_i as usize) * 4;
                        snapshot[dst_row_off..dst_row_off + box_row_bytes]
                            .copy_from_slice(&rgba[s_off..s_off + box_row_bytes]);
                    } else {
                        for sx in 0..box_w {
                            let src_x =
                                ((min_x + sx as i64) as f64 + off_x).round().clamp(0.0, (w_i - 1) as f64) as usize;
                            let src_idx = src_row_off + src_x * 4;
                            let out_idx = dst_row_off + sx * 4;
                            snapshot[out_idx..out_idx + 4].copy_from_slice(&rgba[src_idx..src_idx + 4]);
                        }
                    }
                }
            } else {
                let inv_fmix = 1.0 - step_finger_mix;
                let fg_rp_m = fg_rp * step_finger_mix;
                let fg_gp_m = fg_gp * step_finger_mix;
                let fg_bp_m = fg_bp * step_finger_mix;
                let fg_a_m = fg_a * step_finger_mix;
                let fa_m = fa * step_finger_mix;
                for sy in 0..box_h {
                    let src_y = ((min_y + sy as i64) as f64 + off_y).round() as i64;
                    let src_row_off = (src_y.clamp(0, h_i - 1) as usize) * row_bytes;
                    let dst_row_off = sy * box_row_bytes;
                    for sx in 0..box_w {
                        let src_x = ((min_x + sx as i64) as f64 + off_x)
                            .round()
                            .clamp(0.0, (w_i - 1) as f64) as usize;
                        let src_idx = src_row_off + src_x * 4;
                        let out_idx = dst_row_off + sx * 4;
                        let base_a_raw = f32::from(rgba[src_idx + 3]);
                        let base_a = base_a_raw * INV_255;
                        let mixed_a = base_a * inv_fmix + fg_a_m;
                        if mixed_a > SMUDGE_PREMULTIPLY_EPSILON as f32 {
                            let inv = 1.0_f32 / mixed_a;
                            let bw = base_a * inv_fmix;
                            snapshot[out_idx] =
                                f32_to_u8_clamped_ties_even((f32::from(rgba[src_idx]) * bw + fg_rp_m) * inv);
                            snapshot[out_idx + 1] = f32_to_u8_clamped_ties_even(
                                (f32::from(rgba[src_idx + 1]) * bw + fg_gp_m) * inv,
                            );
                            snapshot[out_idx + 2] = f32_to_u8_clamped_ties_even(
                                (f32::from(rgba[src_idx + 2]) * bw + fg_bp_m) * inv,
                            );
                        } else {
                            snapshot[out_idx] = 0;
                            snapshot[out_idx + 1] = 0;
                            snapshot[out_idx + 2] = 0;
                        }
                        snapshot[out_idx + 3] =
                            f32_to_u8_clamped_ties_even(base_a_raw * inv_fmix + fa_m);
                    }
                }
            }

            let curr_x_f = curr[0] as f32;
            let curr_y_f = curr[1] as f32;
            let min_x_u = min_x as usize;
            for sy in 0..box_h {
                let dest_y = (min_y + sy as i64) as usize;
                let dy = dest_y as f32 - curr_y_f;
                let dy2 = dy * dy;
                if dy2 >= r_sq {
                    continue;
                }
                let half_w = (r_sq - dy2).sqrt();
                let sx_start = (((curr_x_f - half_w).ceil() as i64).max(min_x) - min_x) as usize;
                let sx_end = ((((curr_x_f + half_w).floor() as i64).min(max_x) - min_x) + 1) as usize;
                if sx_start >= sx_end || sx_end > box_w {
                    continue;
                }
                let rgba_row = &mut rgba[dest_y * row_bytes..(dest_y + 1) * row_bytes];
                let snap_row = &snapshot[sy * box_row_bytes..(sy + 1) * box_row_bytes];

                #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
                let sx_tail = smudge_blend_row_simd128(
                    rgba_row, snap_row, min_x_u, sx_start, sx_end, curr_x_f, dy2, r_sq, inv_r,
                    core_ratio, strength,
                );
                #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
                let sx_tail = sx_start;

                for sx in sx_tail..sx_end {
                    let dest_x = min_x_u + sx;
                    let weight = smudge_brush_weight_f32(
                        dest_x as f32 - curr_x_f,
                        dy2,
                        r_sq,
                        inv_r,
                        core_ratio,
                    );
                    if weight <= 0.0 {
                        continue;
                    }
                    let amount = strength * weight;
                    if amount <= 0.0 {
                        continue;
                    }
                    let dest_idx = dest_x * 4;
                    let src_idx = sx * 4;
                    let dest_a_raw = f32::from(rgba_row[dest_idx + 3]);
                    let src_a_raw = f32::from(snap_row[src_idx + 3]);
                    let dest_alpha = dest_a_raw * INV_255;
                    let src_alpha = src_a_raw * INV_255;
                    let out_alpha = dest_alpha + (src_alpha - dest_alpha) * amount;
                    if out_alpha > SMUDGE_PREMULTIPLY_EPSILON as f32 {
                        let inv = 1.0_f32 / out_alpha;
                        for c in 0..3 {
                            let dp = f32::from(rgba_row[dest_idx + c]) * dest_alpha;
                            let sp = f32::from(snap_row[src_idx + c]) * src_alpha;
                            rgba_row[dest_idx + c] =
                                f32_to_u8_clamped_ties_even((dp + (sp - dp) * amount) * inv);
                        }
                    }
                    rgba_row[dest_idx + 3] =
                        f32_to_u8_clamped_ties_even(dest_a_raw + (src_a_raw - dest_a_raw) * amount);
                }
            }
            applied_dabs += 1;
        }

        Ok(applied_dabs)
    })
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
