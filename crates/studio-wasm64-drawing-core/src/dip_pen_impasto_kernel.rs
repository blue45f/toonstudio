//! 만화 딥펜 스프링-댐퍼·레일로딩, 유화 Kubelka-Munk 임파스토(침착·이류·나이프·Bingham·법선),
//! 2D↔3D Linked-Ink 바리센트릭 재투영 및 Möller–Trumbore 은선 가림 순수 안전 Rust 커널.

#![deny(unsafe_code)]

use std::f64::consts::PI;

use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch};
use crate::{checked_pixel_count, DrawingCoreError};

const MAX_SUBSTEP_MS: f64 = 2.0;
const KM_R_MIN: f64 = 1e-4;
const OIL_YIELD_SCALE: f64 = 1.2;
const OIL_LEVEL_RATE: f64 = 0.12;
const OIL_EPS: f64 = 1e-6;


/// 딥펜 닙 물리 사양 (`spec_f32` 길이 7).
#[derive(Debug, Clone, Copy)]
pub struct DipPenNibSpec {
    pub stiffness: f32,
    pub damping: f32,
    pub threshold: f32,
    pub gap_max: f32,
    pub width_gain: f32,
    pub base_width: f32,
    pub aspect: f32,
}

impl DipPenNibSpec {
    #[must_use]
    pub fn from_slice(s: &[f32; 7]) -> Self {
        Self {
            stiffness: s[0],
            damping: s[1],
            threshold: s[2],
            gap_max: s[3],
            width_gain: s[4],
            base_width: s[5],
            aspect: s[6],
        }
    }
}

/// 필압에 대응하는 정상 상태 목표 닙 벌어짐(px).
#[must_use]
pub fn compute_dip_pen_nib_target(pressure: f32, spec: &DipPenNibSpec) -> f32 {
    let safe_p = if pressure.is_finite() {
        f64::from(pressure)
    } else {
        0.0
    };
    let t = (safe_p - f64::from(spec.threshold)).clamp(0.0, 1.0);
    (t * f64::from(spec.gap_max).max(0.0)) as f32
}

/// 2차 스프링-댐퍼 계로 닙 벌어짐 배치를 전진시킨다 (`out_quads`: 샘플당 `[nib_gap, width, rx, ry]`).
pub fn step_dip_pen_nib_flex_batch(
    state: &mut [f32; 2],
    pressures: &[f32],
    dt_ms_list: &[f32],
    spec: &DipPenNibSpec,
    out_quads: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    let count = pressures.len();
    if dt_ms_list.len() != count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: count,
            actual: dt_ms_list.len(),
        });
    }
    let expected_out = count
        .checked_mul(4)
        .ok_or(DrawingCoreError::InvalidParameter { name: "count" })?;
    if out_quads.len() < expected_out {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_out,
            actual: out_quads.len(),
        });
    }

    let wn = if spec.stiffness.is_finite() {
        f64::from(spec.stiffness).max(1.0)
    } else {
        180.0
    };
    let zeta = if spec.damping.is_finite() && spec.damping > 0.0 {
        f64::from(spec.damping)
    } else {
        1.0
    };
    let wn2 = wn * wn;
    let damp_term = 2.0 * zeta * wn;
    let base_w = f64::from(spec.base_width);
    let w_gain = f64::from(spec.width_gain);
    let aspect = f64::from(spec.aspect).max(0.1);

    let mut g = if state[0].is_finite() { state[0] } else { 0.0 };
    let mut v = if state[1].is_finite() { state[1] } else { 0.0 };

    for i in 0..count {
        let dt_raw = dt_ms_list[i];
        let safe_dt = if dt_raw.is_finite() {
            f64::from(dt_raw).clamp(0.0, 250.0)
        } else {
            0.0
        };
        let target = f64::from(compute_dip_pen_nib_target(pressures[i], spec));
        let steps = ((safe_dt / MAX_SUBSTEP_MS).ceil() as usize).max(1);
        let h = safe_dt / (steps as f64) / 1000.0;

        for _ in 0..steps {
            let acc = wn2 * (target - f64::from(g)) - damp_term * f64::from(v);
            v = (f64::from(v) + acc * h) as f32;
            g = (f64::from(g) + f64::from(v) * h) as f32;
        }
        if g < 0.0 {
            g = 0.0;
            v = 0.0;
        }
        let width = (base_w + f64::from(g) * w_gain).max(0.05) as f32;
        let rx = (f64::from(width) * 0.5) as f32;
        let ry = (f64::from(width) * aspect * 0.5) as f32;
        let base = i * 4;
        out_quads[base] = g;
        out_quads[base + 1] = width;
        out_quads[base + 2] = rx;
        out_quads[base + 3] = ry;
    }

    state[0] = g;
    state[1] = v;
    Ok(count)
}

/// 딥펜 레일로딩 단면 프로파일 `[split_ratio, center_alpha, outer_track_alpha, cross_section_alpha]`.
#[must_use]
pub fn evaluate_dip_pen_railroading_profile(
    nib_gap: f32,
    gap_max: f32,
    railroad_threshold_ratio: f32,
    cross_pos: f32,
) -> [f32; 4] {
    let safe_gap_max = if gap_max.is_finite() {
        f64::from(gap_max).max(1e-4)
    } else {
        1e-4
    };
    let gap_val = if nib_gap.is_finite() {
        f64::from(nib_gap)
    } else {
        0.0
    };
    let gap_ratio = (gap_val / safe_gap_max).clamp(0.0, 1.5);
    let thresh = if railroad_threshold_ratio.is_finite() {
        f64::from(railroad_threshold_ratio).clamp(0.2, 0.98)
    } else {
        0.72
    };
    let split_ratio = if gap_ratio <= thresh {
        0.0_f32
    } else {
        (((gap_ratio - thresh) / (1.0 - thresh).max(0.05)).min(1.0)) as f32
    };
    let sr = f64::from(split_ratio);
    let center_alpha = (1.0 - sr * 0.82).max(0.08) as f32;
    let outer_track_alpha = (0.88 + sr * 0.12).min(1.0) as f32;

    let abs_x = if cross_pos.is_finite() {
        f64::from(cross_pos).abs().min(1.0)
    } else {
        0.0
    };
    let d = (abs_x - 0.72).abs();
    let tine_ridge = (-(d * d) / 0.045).exp();
    let intact = (abs_x * PI * 0.45).cos();
    let split_prof = f64::from(center_alpha) * (1.0 - abs_x * 0.5)
        + sr * tine_ridge * (f64::from(outer_track_alpha) - f64::from(center_alpha) * 0.5);
    let raw_cross = intact * (1.0 - sr) + split_prof * sr;
    let cross_alpha = raw_cross.clamp(0.0, 1.0) as f32;

    [split_ratio, center_alpha, outer_track_alpha, cross_alpha]
}

/// 1D 횡단 알파 LUT (`[-1, 1]` 균등 샘플, 최소 3샘플) 생성.
pub fn sample_dip_pen_cross_section_lut(
    nib_gap: f32,
    gap_max: f32,
    railroad_threshold_ratio: f32,
    out_lut: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    if out_lut.len() < 3 {
        return Err(DrawingCoreError::InvalidParameter {
            name: "sample_count",
        });
    }
    let count = out_lut.len();
    let denom = (count - 1) as f64;
    for (i, slot) in out_lut.iter_mut().enumerate() {
        let cross_pos = ((i as f64) / denom * 2.0 - 1.0) as f32;
        *slot = evaluate_dip_pen_railroading_profile(
            nib_gap,
            gap_max,
            railroad_threshold_ratio,
            cross_pos,
        )[3];
    }
    Ok(count)
}

#[inline]
fn reflectance_to_ks_ratio(r: f32) -> f32 {
    let rr = r.clamp(KM_R_MIN as f32, 1.0);
    ((1.0 - rr) * (1.0 - rr)) / (2.0 * rr)
}

#[inline]
fn ks_ratio_to_reflectance(q: f32) -> f32 {
    let qq = q.max(0.0);
    (1.0 + qq - (qq * (qq + 2.0)).sqrt()).clamp(KM_R_MIN as f32, 1.0)
}

#[inline(never)]
fn km_mix_rgb_f32(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    let tt = t.clamp(0.0, 1.0);
    let mix_ch = |ra: f32, rb: f32| -> f32 {
        let qa = reflectance_to_ks_ratio(ra);
        let qb = reflectance_to_ks_ratio(rb);
        ks_ratio_to_reflectance(qa * (1.0 - tt) + qb * tt)
    };
    [mix_ch(a[0], b[0]), mix_ch(a[1], b[1]), mix_ch(a[2], b[2])]
}

fn validate_oil_planes(
    n: usize,
    height: &[f32],
    base: &[f32],
    wet: &[f32],
    cr: &[f32],
    cg: &[f32],
    cb: &[f32],
) -> Result<(), DrawingCoreError> {
    for plane in [height, base, wet, cr, cg, cb] {
        if plane.len() < n {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: n,
                actual: plane.len(),
            });
        }
    }
    Ok(())
}

/// 유화 물감 침착 + 하부 젖은 물감 Kubelka-Munk 감산 혼색.
#[allow(clippy::too_many_arguments)]
pub fn deposit_impasto_oil_window(
    width: u32,
    height_px: u32,
    height: &mut [f32],
    base: &[f32],
    wet: &mut [f32],
    cr: &mut [f32],
    cg: &mut [f32],
    cb: &mut [f32],
    dep: &[f32],
    color_rgb: [f32; 3],
    mixing: f32,
) -> Result<usize, DrawingCoreError> {
    let n = checked_pixel_count(width, height_px)?;
    validate_oil_planes(n, height, base, wet, cr, cg, cb)?;
    let len = dep.len().min(n);
    let mix_k = if mixing.is_finite() {
        mixing.clamp(0.0, 1.0)
    } else {
        0.55
    };
    let eps = OIL_EPS as f32;
    let mut touched = 0usize;

    for o in 0..len {
        let dv = dep[o];
        if !(dv > 0.0) {
            continue;
        }
        let v0 = (height[o] - base[o]).max(0.0);
        let m0 = wet[o];
        let mut c = color_rgb;
        if v0 > eps && m0 > eps {
            let t = dv / (dv + mix_k * m0 + 1e-9);
            let inv_v0 = 1.0 / v0;
            c = km_mix_rgb_f32([cr[o] * inv_v0, cg[o] * inv_v0, cb[o] * inv_v0], color_rgb, t);
        }
        let v1 = v0 + dv;
        height[o] += dv;
        wet[o] = m0 + dv;
        cr[o] = c[0] * v1;
        cg[o] = c[1] * v1;
        cb[o] = c[2] * v1;
        touched += 1;
    }
    Ok(touched)
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
fn push_oil_cell_from_scratch(
    o: usize,
    x: isize,
    y: isize,
    w: isize,
    h: isize,
    mv: &[f32],
    target: &[i32],
    in_h: &[f32],
    base: &[f32],
    in_wet: &[f32],
    in_r: &[f32],
    in_g: &[f32],
    in_b: &[f32],
    mix_f: f32,
    out_h: &mut [f32],
    out_wet: &mut [f32],
    out_r: &mut [f32],
    out_g: &mut [f32],
    out_b: &mut [f32],
    interior: bool,
) {
    let mut incoming = 0.0_f32;
    let eps = OIL_EPS as f32;
    let own = mv[o];
    let w_usize = w as usize;
    let v0 = (in_h[o] - base[o]).max(0.0);
    let vr = v0 - own;
    let mr = in_wet[o] - own;
    let mut c = if v0 > eps {
        let inv_v0 = 1.0 / v0;
        [in_r[o] * inv_v0, in_g[o] * inv_v0, in_b[o] * inv_v0]
    } else {
        [0.0; 3]
    };

    let mut push_neighbor = |so: usize| {
        if target[so] != o as i32 {
            return;
        }
        let q = mv[so];
        if !(q > 0.0) {
            return;
        }
        let sv = (in_h[so] - base[so]).max(0.0);
        if sv <= eps {
            return;
        }
        let inv_sv = 1.0 / sv;
        let qc = [in_r[so] * inv_sv, in_g[so] * inv_sv, in_b[so] * inv_sv];
        if vr + incoming <= eps {
            c = qc;
        } else {
            let t = q / (q + mix_f * (mr + incoming) + 1e-9);
            c = km_mix_rgb_f32(c, qc, t);
        }
        incoming += q;
    };

    let mut nb_arr = [0usize; 4];
    let nb_len = if interior {
        nb_arr = [o - 1, o + 1, o - w_usize, o + w_usize];
        4
    } else {
        const NB_DX: [isize; 4] = [-1, 1, 0, 0];
        const NB_DY: [isize; 4] = [0, 0, -1, 1];
        let mut k_out = 0usize;
        for k in 0..4 {
            let sx = x + NB_DX[k];
            let sy = y + NB_DY[k];
            if sx >= 0 && sy >= 0 && sx < w && sy < h {
                nb_arr[k_out] = (sy * w + sx) as usize;
                k_out += 1;
            }
        }
        k_out
    };
    for &so in &nb_arr[..nb_len] {
        push_neighbor(so);
    }

    if own <= 0.0 && incoming <= 0.0 {
        return;
    }
    let v_new = vr + incoming;
    out_h[o] = base[o] + v_new;
    out_wet[o] = mr + incoming;
    out_r[o] = c[0] * v_new;
    out_g[o] = c[1] * v_new;
    out_b[o] = c[2] * v_new;
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
fn push_impasto_oil_roi_with_scratch(
    w: usize,
    h: usize,
    x0: usize,
    y0: usize,
    x1: usize,
    y1: usize,
    height: &mut [f32],
    base: &[f32],
    wet: &mut [f32],
    cr: &mut [f32],
    cg: &mut [f32],
    cb: &mut [f32],
    amount: &[f32],
    dir_x: &[i8],
    dir_y: &[i8],
    mix_f: f32,
    f32_slab: &mut [f32],
    target: &mut [i32],
) -> usize {
    let n = w * h;
    let (mv, rest) = f32_slab.split_at_mut(n);
    let (in_h, rest) = rest.split_at_mut(n);
    let (in_wet, rest) = rest.split_at_mut(n);
    let (in_r, rest) = rest.split_at_mut(n);
    let (in_g, in_b) = rest.split_at_mut(n);

    let copy_y0 = y0.saturating_sub(1);
    let copy_y1 = (y1 + 1).min(h - 1);
    let copy_start = copy_y0 * w;
    let copy_end = (copy_y1 + 1) * w;
    mv[copy_start..copy_end].fill(0.0);
    target[copy_start..copy_end].fill(-1);
    in_h[copy_start..copy_end].copy_from_slice(&height[copy_start..copy_end]);
    in_wet[copy_start..copy_end].copy_from_slice(&wet[copy_start..copy_end]);
    in_r[copy_start..copy_end].copy_from_slice(&cr[copy_start..copy_end]);
    in_g[copy_start..copy_end].copy_from_slice(&cg[copy_start..copy_end]);
    in_b[copy_start..copy_end].copy_from_slice(&cb[copy_start..copy_end]);

    let wi = w as isize;
    let hi = h as isize;
    let eps = OIL_EPS as f32;
    let mut moved_cells = 0usize;
    for y in y0..=y1 {
        let row = y * w;
        for x in x0..=x1 {
            let o = row + x;
            let a = amount[o];
            if !(a > 0.0) {
                continue;
            }
            let nx = x as isize + isize::from(dir_x[o]);
            let ny = y as isize + isize::from(dir_y[o]);
            if nx < 0 || ny < 0 || nx >= wi || ny >= hi || (nx == x as isize && ny == y as isize) {
                continue;
            }
            let m = in_wet[o];
            if m <= eps {
                continue;
            }
            mv[o] = m * a.min(1.0);
            target[o] = (ny * wi + nx) as i32;
            moved_cells += 1;
        }
    }

    if moved_cells == 0 {
        return 0;
    }

    for y in y0..=y1 {
        let y_int = y > 0 && y + 1 < h;
        let row = y * w;
        for x in x0..=x1 {
            let interior = y_int && x > 0 && x + 1 < w;
            push_oil_cell_from_scratch(
                row + x,
                x as isize,
                y as isize,
                wi,
                hi,
                mv,
                &target[..n],
                in_h,
                base,
                in_wet,
                in_r,
                in_g,
                in_b,
                mix_f,
                height,
                wet,
                cr,
                cg,
                cb,
                interior,
            );
        }
    }
    moved_cells
}

/// 부피 보존 no-flux gather 이류 밀기(젖은 물감 + 색질량 이동 및 KM 혼색).
#[allow(clippy::too_many_arguments)]
pub fn push_impasto_oil_window(
    width: u32,
    height_px: u32,
    height: &mut [f32],
    base: &[f32],
    wet: &mut [f32],
    cr: &mut [f32],
    cg: &mut [f32],
    cb: &mut [f32],
    amount: &[f32],
    dir_x: &[i8],
    dir_y: &[i8],
    mixing: f32,
) -> Result<usize, DrawingCoreError> {
    let n = checked_pixel_count(width, height_px)?;
    validate_oil_planes(n, height, base, wet, cr, cg, cb)?;
    if amount.len() < n || dir_x.len() < n || dir_y.len() < n {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: n,
            actual: amount.len().min(dir_x.len()).min(dir_y.len()),
        });
    }
    let w = width as usize;
    let h = height_px as usize;
    let mix_k = if mixing.is_finite() {
        mixing.clamp(0.0, 1.0)
    } else {
        0.55_f32
    };
    let mut moved_cells = 0usize;
    with_kernel_scratch(|pool| {
        let f32_slab = ensure_aligned_slice(&mut pool.f32_a, n * 6, false);
        let target = ensure_aligned_slice(&mut pool.i32_a, n, false);
        moved_cells = push_impasto_oil_roi_with_scratch(
            w,
            h,
            0,
            0,
            w - 1,
            h - 1,
            height,
            base,
            wet,
            cr,
            cg,
            cb,
            amount,
            dir_x,
            dir_y,
            mix_k,
            f32_slab,
            target,
        );
    });
    Ok(moved_cells)
}

#[inline]
fn js_round_i32(x: f64) -> i32 {
    (x + 0.5).floor() as i32
}

/// 유화 팔레트 나이프 임파스토 스크레이프(주축 밀기 + 양 측면 둑 형성 다중 패스).
#[allow(clippy::too_many_arguments)]
pub fn scrape_impasto_palette_knife(
    width: u32,
    height_px: u32,
    height: &mut [f32],
    base: &[f32],
    wet: &mut [f32],
    cr: &mut [f32],
    cg: &mut [f32],
    cb: &mut [f32],
    params: &[f32; 7],
) -> Result<usize, DrawingCoreError> {
    let n = checked_pixel_count(width, height_px)?;
    validate_oil_planes(n, height, base, wet, cr, cg, cb)?;
    let center_x = f64::from(params[0]);
    let center_y = f64::from(params[1]);
    let radius = f64::from(params[2]);
    let angle_rad = f64::from(params[3]);
    if !(radius > 0.0) || !center_x.is_finite() || !center_y.is_finite() || !angle_rad.is_finite()
    {
        return Ok(0);
    }
    let strength = f64::from(params[4]).clamp(0.0, 0.95);
    let mixing = params[5].clamp(0.0, 1.0);
    let ridge_thresh = f64::from(params[6]).clamp(0.15, 0.85);

    let cos_a = angle_rad.cos();
    let sin_a = angle_rad.sin();
    let step_x = js_round_i32(cos_a).clamp(-1, 1) as i8;
    let step_y = js_round_i32(sin_a).clamp(-1, 1) as i8;
    let (primary_dx, primary_dy) = if step_x == 0 && step_y == 0 {
        (1_i8, 0_i8)
    } else {
        (step_x, step_y)
    };
    let (lat_x, lat_y) = if primary_dx == 0 {
        (1_i8, 0_i8)
    } else {
        (0_i8, 1_i8)
    };

    let w = width as usize;
    let h = height_px as usize;
    let passes = js_round_i32(radius * 0.4).clamp(1, 4) as usize;
    let x0 = ((center_x - radius).floor().max(0.0) as usize).min(w - 1);
    let x1 = ((center_x + radius).ceil().max(0.0) as usize).min(w - 1);
    let y0 = ((center_y - radius).floor().max(0.0) as usize).min(h - 1);
    let y1 = ((center_y + radius).ceil().max(0.0) as usize).min(h - 1);
    let roi_x0 = x0.saturating_sub(passes);
    let roi_x1 = (x1 + passes).min(w - 1);
    let roi_y0 = y0.saturating_sub(passes);
    let roi_y1 = (y1 + passes).min(h - 1);

    let inv_radius = 1.0 / radius;
    let radius_sq = radius * radius;
    let ridge_dist = radius * ridge_thresh;
    let mix_k = mixing;

    let mut total_moved = 0usize;
    with_kernel_scratch(|pool| {
        let amount = ensure_aligned_slice(&mut pool.f32_b, n, false);
        let dir_x = ensure_aligned_slice(&mut pool.i8_a, n, false);
        let dir_y = ensure_aligned_slice(&mut pool.i8_b, n, false);
        let clear_start = roi_y0.saturating_sub(1) * w;
        let clear_end = ((roi_y1 + 1).min(h - 1) + 1) * w;
        amount[clear_start..clear_end].fill(0.0);
        dir_x[clear_start..clear_end].fill(0);
        dir_y[clear_start..clear_end].fill(0);

        let (cx_f, cy_f) = (center_x as f32, center_y as f32);
        let (sin_f, cos_f) = (sin_a as f32, cos_a as f32);
        let (inv_r_f, r_sq_f, ridge_d_f, str_f) = (
            inv_radius as f32,
            radius_sq as f32,
            ridge_dist as f32,
            strength as f32,
        );
        for y in y0..=y1 {
            let dy = (y as f32) - cy_f;
            let row = y * w;
            for x in x0..=x1 {
                let dx = (x as f32) - cx_f;
                let dist_sq = dx * dx + dy * dy;
                if dist_sq > r_sq_f {
                    continue;
                }
                let dist = dist_sq.sqrt();
                let o = row + x;
                amount[o] = str_f * (1.0 - (dist * inv_r_f) * 0.65);
                let cross = -dx * sin_f + dy * cos_f;
                if cross.abs() > ridge_d_f {
                    let sign: i8 = if cross >= 0.0 { 1 } else { -1 };
                    dir_x[o] = lat_x * sign;
                    dir_y[o] = lat_y * sign;
                } else {
                    dir_x[o] = primary_dx;
                    dir_y[o] = primary_dy;
                }
            }
        }

        let f32_slab = ensure_aligned_slice(&mut pool.f32_a, n * 6, false);
        let target = ensure_aligned_slice(&mut pool.i32_a, n, false);
        for _ in 0..passes {
            total_moved += push_impasto_oil_roi_with_scratch(
                w,
                h,
                roi_x0,
                roi_y0,
                roi_x1,
                roi_y1,
                height,
                base,
                wet,
                cr,
                cg,
                cb,
                amount,
                dir_x,
                dir_y,
                mix_k,
                f32_slab,
                target,
            );
        }
    });
    Ok(total_moved)
}

/// Bingham 항복 문턱 레벨링 + 건조 감쇠 1스텝 (`moved_volume` 반환).
#[allow(clippy::too_many_arguments)]
pub fn step_impasto_bingham_leveling(
    width: u32,
    height_px: u32,
    height: &mut [f32],
    base: &[f32],
    wet: &mut [f32],
    cr: &mut [f32],
    cg: &mut [f32],
    cb: &mut [f32],
    viscosity: f32,
    oil_yield: f32,
    drying_ms: f32,
    dt_ms: f32,
) -> Result<f32, DrawingCoreError> {
    let n = checked_pixel_count(width, height_px)?;
    validate_oil_planes(n, height, base, wet, cr, cg, cb)?;

    let safe_dt = if dt_ms.is_finite() { dt_ms.max(0.0) } else { 0.0 };
    let safe_visc = if viscosity.is_finite() { viscosity } else { 1.0 };
    let rate = (OIL_LEVEL_RATE as f32) * (1.0 - safe_visc).max(0.0) * (safe_dt / (1000.0 / 60.0));
    let yield_h = oil_yield.max(0.0) * (OIL_YIELD_SCALE as f32);
    let safe_dry = if drying_ms.is_finite() { drying_ms.max(1.0) } else { 1.0 };
    let decay = 1.0 - (safe_dt / safe_dry).min(1.0);
    let eps = OIL_EPS as f32;
    let mut moved_volume = 0.0_f32;

    if rate > 0.0 {
        let w = width as usize;
        let h = height_px as usize;
        with_kernel_scratch(|pool| {
            let slab = ensure_aligned_slice(&mut pool.f32_a, n * 5, false);
            let (in_h, rest) = slab.split_at_mut(n);
            let (in_wet, rest) = rest.split_at_mut(n);
            let (in_r, rest) = rest.split_at_mut(n);
            let (in_g, in_b) = rest.split_at_mut(n);
            in_h.copy_from_slice(&height[..n]);
            in_wet.copy_from_slice(&wet[..n]);
            in_r.copy_from_slice(&cr[..n]);
            in_g.copy_from_slice(&cg[..n]);
            in_b.copy_from_slice(&cb[..n]);

            const NB_DX: [isize; 4] = [-1, 1, 0, 0];
            const NB_DY: [isize; 4] = [0, 0, -1, 1];
            let wi = w as isize;
            let hi = h as isize;

            for y in 0..h {
                let y_int = y > 0 && y + 1 < h;
                let row = y * w;
                for x in 0..w {
                    let o = row + x;
                    let ho = in_h[o];
                    let mo = in_wet[o];
                    let mut out_v = 0.0_f32;
                    let mut in_v = 0.0_f32;
                    let mut in_rc = 0.0_f32;
                    let mut in_gc = 0.0_f32;
                    let mut in_bc = 0.0_f32;

                    let mut nb_arr = [0usize; 4];
                    let nb_len = if y_int && x > 0 && x + 1 < w {
                        nb_arr = [o - 1, o + 1, o - w, o + w];
                        4
                    } else {
                        let mut k_out = 0usize;
                        for k in 0..4 {
                            let nx = x as isize + NB_DX[k];
                            let ny = y as isize + NB_DY[k];
                            if nx >= 0 && ny >= 0 && nx < wi && ny < hi {
                                nb_arr[k_out] = (ny * wi + nx) as usize;
                                k_out += 1;
                            }
                        }
                        k_out
                    };
                    for &no in &nb_arr[..nb_len] {
                        let hn = in_h[no];
                        let d_out = ho - hn - yield_h;
                        if d_out > 0.0 && mo > eps {
                            out_v += (rate * d_out).min(0.25 * mo);
                        }
                        let d_in = hn - ho - yield_h;
                        let mn = in_wet[no];
                        if d_in > 0.0 && mn > eps {
                            let fl = (rate * d_in).min(0.25 * mn);
                            let inv_vn = 1.0 / (hn - base[no]).max(eps);
                            in_v += fl;
                            in_rc += fl * in_r[no] * inv_vn;
                            in_gc += fl * in_g[no] * inv_vn;
                            in_bc += fl * in_b[no] * inv_vn;
                        }
                    }

                    if out_v <= 0.0 && in_v <= 0.0 {
                        if mo > 0.0 {
                            let next_m = mo * decay;
                            wet[o] = if next_m < eps { 0.0 } else { next_m };
                        }
                        continue;
                    }
                    moved_volume += out_v + in_v;
                    let vo = (ho - base[o]).max(0.0);
                    let inv_vo = if vo > eps { 1.0 / vo } else { 0.0 };
                    height[o] = ho - out_v + in_v;
                    let next_m = (mo - out_v + in_v) * decay;
                    wet[o] = if next_m < eps { 0.0 } else { next_m };
                    cr[o] = in_r[o] - out_v * in_r[o] * inv_vo + in_rc;
                    cg[o] = in_g[o] - out_v * in_g[o] * inv_vo + in_gc;
                    cb[o] = in_b[o] - out_v * in_b[o] * inv_vo + in_bc;
                }
            }
        });
    } else {
        for slot in wet.iter_mut().take(n) {
            let m = *slot;
            if m > 0.0 {
                let next_m = m * decay;
                *slot = if next_m < eps { 0.0 } else { next_m };
            }
        }
    }

    Ok(moved_volume)
}

/// 유화 높이장 중앙차분 단위 법선 벡터(`nx, ny, nz`) 산출.
pub fn compute_impasto_relief_normals(
    width: u32,
    height_px: u32,
    height: &[f32],
    relief_scale: f32,
    out_normals: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    let n = checked_pixel_count(width, height_px)?;
    if height.len() < n {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: n,
            actual: height.len(),
        });
    }
    let expected_out = n
        .checked_mul(3)
        .ok_or(DrawingCoreError::InvalidDimensions {
            width,
            height: height_px,
        })?;
    if out_normals.len() < expected_out {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_out,
            actual: out_normals.len(),
        });
    }
    let w = width as usize;
    let h = height_px as usize;
    let half_scale = if relief_scale.is_finite() {
        0.5 * relief_scale
    } else {
        1.0
    };

    let write_normal = |dhdx: f32, dhdy: f32, dst: &mut [f32]| {
        let sq = dhdx * dhdx + dhdy * dhdy;
        if sq <= 1.0e-6 {
            dst[0] = 0.0;
            dst[1] = 0.0;
            dst[2] = 1.0;
            return;
        }
        let inv_len = 1.0 / (sq + 1.0).sqrt();
        dst[0] = -dhdx * inv_len;
        dst[1] = -dhdy * inv_len;
        dst[2] = inv_len;
    };

    for y in 0..h {
        let ym = y.saturating_sub(1);
        let yp = (y + 1).min(h - 1);
        let row_top = &height[ym * w..(ym + 1) * w];
        let row_mid = &height[y * w..(y + 1) * w];
        let row_bot = &height[yp * w..(yp + 1) * w];
        let out_row = &mut out_normals[y * w * 3..(y + 1) * w * 3];

        write_normal(
            (row_mid[1.min(w - 1)] - row_mid[0]) * half_scale,
            (row_bot[0] - row_top[0]) * half_scale,
            &mut out_row[..3],
        );
        if w > 2 {
            let mid_windows = row_mid.windows(3);
            let top_iter = row_top[1..w - 1].iter();
            let bot_iter = row_bot[1..w - 1].iter();
            let out_chunks = out_row[3..(w - 1) * 3].chunks_exact_mut(3);
            for (((w3, &ht), &hb), dst) in mid_windows.zip(top_iter).zip(bot_iter).zip(out_chunks) {
                write_normal((w3[2] - w3[0]) * half_scale, (hb - ht) * half_scale, dst);
            }
        }
        if w > 1 {
            let x = w - 1;
            write_normal(
                (row_mid[x] - row_mid[w - 2]) * half_scale,
                (row_bot[x] - row_top[x]) * half_scale,
                &mut out_row[x * 3..],
            );
        }
    }
    Ok(n)
}

