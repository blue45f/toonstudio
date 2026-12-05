//! 만화 딥펜 스프링-댐퍼·레일로딩, 유화 Kubelka-Munk 임파스토(침착·이류·나이프·Bingham·법선),
//! 2D↔3D Linked-Ink 바리센트릭 재투영 및 Möller–Trumbore 은선 가림 순수 안전 Rust 커널.

#![deny(unsafe_code)]

use std::f64::consts::PI;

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
fn reflectance_to_ks_ratio(r: f64) -> f32 {
    let rr = r.clamp(KM_R_MIN, 1.0);
    (((1.0 - rr) * (1.0 - rr)) / (2.0 * rr)) as f32
}

#[inline]
fn ks_ratio_to_reflectance(q: f32) -> f32 {
    let qq = f64::from(q).max(0.0);
    (1.0 + qq - (qq * (qq + 2.0)).sqrt()).clamp(KM_R_MIN, 1.0) as f32
}

#[inline]
fn km_mix_rgb(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    let tt = t.clamp(0.0, 1.0);
    let mix_ch = |ra: f64, rb: f64| -> f64 {
        let qa = f64::from(reflectance_to_ks_ratio(ra));
        let qb = f64::from(reflectance_to_ks_ratio(rb));
        let q = (qa * (1.0 - tt) + qb * tt) as f32;
        f64::from(ks_ratio_to_reflectance(q))
    };
    [
        mix_ch(a[0], b[0]),
        mix_ch(a[1], b[1]),
        mix_ch(a[2], b[2]),
    ]
}

#[inline]
fn paint_volume_at(height: &[f32], base: &[f32], idx: usize) -> f64 {
    let v = f64::from(height[idx]) - f64::from(base[idx]);
    if v > 0.0 {
        v
    } else {
        0.0
    }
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
        f64::from(mixing).clamp(0.0, 1.0)
    } else {
        0.55
    };
    let col = [
        f64::from(color_rgb[0]),
        f64::from(color_rgb[1]),
        f64::from(color_rgb[2]),
    ];
    let mut touched = 0usize;

    for o in 0..len {
        let dv = f64::from(dep[o]);
        if !(dv > 0.0) {
            continue;
        }
        let v0 = paint_volume_at(height, base, o);
        let m0 = f64::from(wet[o]);
        let mut c = col;
        if v0 > OIL_EPS && m0 > OIL_EPS {
            let t = dv / (dv + mix_k * m0 + 1e-9);
            c = km_mix_rgb(
                [
                    f64::from(cr[o]) / v0,
                    f64::from(cg[o]) / v0,
                    f64::from(cb[o]) / v0,
                ],
                col,
                t,
            );
        }
        let v1 = v0 + dv;
        height[o] = (f64::from(height[o]) + dv) as f32;
        wet[o] = (m0 + dv) as f32;
        cr[o] = (c[0] * v1) as f32;
        cg[o] = (c[1] * v1) as f32;
        cb[o] = (c[2] * v1) as f32;
        touched += 1;
    }
    Ok(touched)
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

    let w = width as isize;
    let h = height_px as isize;
    let mix_k = if mixing.is_finite() {
        f64::from(mixing).clamp(0.0, 1.0)
    } else {
        0.55
    };
    let mut mv = vec![0.0_f32; n];
    let mut target = vec![-1_i32; n];
    let mut moved_cells = 0usize;

    for y in 0..h {
        for x in 0..w {
            let o = (y * w + x) as usize;
            let a = f64::from(amount[o]);
            if !(a > 0.0) {
                continue;
            }
            let nx = x + isize::from(dir_x[o]);
            let ny = y + isize::from(dir_y[o]);
            if nx < 0 || ny < 0 || nx >= w || ny >= h || (nx == x && ny == y) {
                continue;
            }
            let m = f64::from(wet[o]);
            if m <= OIL_EPS {
                continue;
            }
            mv[o] = (m * a.min(1.0)) as f32;
            target[o] = (ny * w + nx) as i32;
            moved_cells += 1;
        }
    }

    let mut out_h = height[..n].to_vec();
    let mut out_wet = wet[..n].to_vec();
    let mut out_r = cr[..n].to_vec();
    let mut out_g = cg[..n].to_vec();
    let mut out_b = cb[..n].to_vec();
    const NB_DX: [isize; 4] = [-1, 1, 0, 0];
    const NB_DY: [isize; 4] = [0, 0, -1, 1];

    for y in 0..h {
        for x in 0..w {
            let o = (y * w + x) as usize;
            let v0 = paint_volume_at(height, base, o);
            let own = f64::from(mv[o]);
            let vr = v0 - own;
            let mr = f64::from(wet[o]) - own;
            let mut c = if v0 > OIL_EPS {
                [
                    f64::from(cr[o]) / v0,
                    f64::from(cg[o]) / v0,
                    f64::from(cb[o]) / v0,
                ]
            } else {
                [0.0; 3]
            };
            let mut incoming = 0.0_f64;

            for k in 0..4 {
                let sx = x + NB_DX[k];
                let sy = y + NB_DY[k];
                if sx < 0 || sy < 0 || sx >= w || sy >= h {
                    continue;
                }
                let so = (sy * w + sx) as usize;
                if target[so] != o as i32 {
                    continue;
                }
                let q = f64::from(mv[so]);
                if !(q > 0.0) {
                    continue;
                }
                let sv = paint_volume_at(height, base, so);
                if sv <= OIL_EPS {
                    continue;
                }
                let qc = [
                    f64::from(cr[so]) / sv,
                    f64::from(cg[so]) / sv,
                    f64::from(cb[so]) / sv,
                ];
                if vr + incoming <= OIL_EPS {
                    c = qc;
                } else {
                    let t = q / (q + mix_k * (mr + incoming) + 1e-9);
                    c = km_mix_rgb(c, qc, t);
                }
                incoming += q;
            }

            let v_new = vr + incoming;
            out_h[o] = (f64::from(base[o]) + v_new) as f32;
            out_wet[o] = (mr + incoming) as f32;
            out_r[o] = (c[0] * v_new) as f32;
            out_g[o] = (c[1] * v_new) as f32;
            out_b[o] = (c[2] * v_new) as f32;
        }
    }

    height[..n].copy_from_slice(&out_h);
    wet[..n].copy_from_slice(&out_wet);
    cr[..n].copy_from_slice(&out_r);
    cg[..n].copy_from_slice(&out_g);
    cb[..n].copy_from_slice(&out_b);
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

    let mut amount = vec![0.0_f32; n];
    let mut dir_x = vec![0_i8; n];
    let mut dir_y = vec![0_i8; n];
    let w = width as usize;
    let h = height_px as usize;

    for y in 0..h {
        for x in 0..w {
            let dx = (x as f64) - center_x;
            let dy = (y as f64) - center_y;
            let dist = dx.hypot(dy);
            if dist > radius {
                continue;
            }
            let o = y * w + x;
            let radial_falloff = 1.0 - (dist / radius) * 0.65;
            amount[o] = (strength * radial_falloff) as f32;
            let cross = -dx * sin_a + dy * cos_a;
            if cross.abs() > radius * ridge_thresh {
                let sign: i8 = if cross >= 0.0 { 1 } else { -1 };
                dir_x[o] = lat_x * sign;
                dir_y[o] = lat_y * sign;
            } else {
                dir_x[o] = primary_dx;
                dir_y[o] = primary_dy;
            }
        }
    }

    let passes = js_round_i32(radius * 0.4).clamp(1, 4) as usize;
    let mut total_moved = 0usize;
    for _ in 0..passes {
        total_moved += push_impasto_oil_window(
            width, height_px, height, base, wet, cr, cg, cb, &amount, &dir_x, &dir_y, mixing,
        )?;
    }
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

    let safe_dt = if dt_ms.is_finite() {
        f64::from(dt_ms).max(0.0)
    } else {
        0.0
    };
    let safe_visc = if viscosity.is_finite() {
        f64::from(viscosity)
    } else {
        1.0
    };
    let rate = OIL_LEVEL_RATE * (1.0 - safe_visc).max(0.0) * (safe_dt / (1000.0 / 60.0));
    let yield_h = f64::from(oil_yield).max(0.0) * OIL_YIELD_SCALE;
    let mut moved_volume = 0.0_f64;

    if rate > 0.0 {
        let w = width as isize;
        let h = height_px as isize;
        let mut out_h = height[..n].to_vec();
        let mut out_wet = wet[..n].to_vec();
        let mut out_r = cr[..n].to_vec();
        let mut out_g = cg[..n].to_vec();
        let mut out_b = cb[..n].to_vec();
        const NB_DX: [isize; 4] = [-1, 1, 0, 0];
        const NB_DY: [isize; 4] = [0, 0, -1, 1];

        for y in 0..h {
            for x in 0..w {
                let o = (y * w + x) as usize;
                let ho = f64::from(height[o]);
                let mo = f64::from(wet[o]);
                let vo = paint_volume_at(height, base, o);
                let mut out_v = 0.0_f64;
                let mut in_v = 0.0_f64;
                let mut in_r = 0.0_f64;
                let mut in_g = 0.0_f64;
                let mut in_b = 0.0_f64;

                for k in 0..4 {
                    let nx = x + NB_DX[k];
                    let ny = y + NB_DY[k];
                    if nx < 0 || ny < 0 || nx >= w || ny >= h {
                        continue;
                    }
                    let no = (ny * w + nx) as usize;
                    let hn = f64::from(height[no]);
                    let d_out = ho - hn - yield_h;
                    if d_out > 0.0 && mo > OIL_EPS {
                        out_v += (rate * d_out).min(0.25 * mo);
                    }
                    let d_in = hn - ho - yield_h;
                    let mn = f64::from(wet[no]);
                    if d_in > 0.0 && mn > OIL_EPS {
                        let fl = (rate * d_in).min(0.25 * mn);
                        let vn = paint_volume_at(height, base, no).max(OIL_EPS);
                        in_v += fl;
                        in_r += (fl * f64::from(cr[no])) / vn;
                        in_g += (fl * f64::from(cg[no])) / vn;
                        in_b += (fl * f64::from(cb[no])) / vn;
                    }
                }
                if out_v <= 0.0 && in_v <= 0.0 {
                    continue;
                }
                moved_volume += out_v + in_v;
                let c_r = if vo > OIL_EPS {
                    f64::from(cr[o]) / vo
                } else {
                    0.0
                };
                let c_g = if vo > OIL_EPS {
                    f64::from(cg[o]) / vo
                } else {
                    0.0
                };
                let c_b = if vo > OIL_EPS {
                    f64::from(cb[o]) / vo
                } else {
                    0.0
                };
                out_h[o] = (ho - out_v + in_v) as f32;
                out_wet[o] = (mo - out_v + in_v) as f32;
                out_r[o] = (f64::from(cr[o]) - out_v * c_r + in_r) as f32;
                out_g[o] = (f64::from(cg[o]) - out_v * c_g + in_g) as f32;
                out_b[o] = (f64::from(cb[o]) - out_v * c_b + in_b) as f32;
            }
        }
        height[..n].copy_from_slice(&out_h);
        wet[..n].copy_from_slice(&out_wet);
        cr[..n].copy_from_slice(&out_r);
        cg[..n].copy_from_slice(&out_g);
        cb[..n].copy_from_slice(&out_b);
    }

    let safe_dry = if drying_ms.is_finite() {
        f64::from(drying_ms).max(1.0)
    } else {
        1.0
    };
    let decay = 1.0 - (safe_dt / safe_dry).min(1.0);
    for slot in wet.iter_mut().take(n) {
        let m = f64::from(*slot);
        if m > 0.0 {
            let next_m = m * decay;
            *slot = if next_m < OIL_EPS { 0.0 } else { next_m as f32 };
        }
    }

    Ok(moved_volume as f32)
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
    let scale = if relief_scale.is_finite() {
        f64::from(relief_scale)
    } else {
        2.0
    };

    for y in 0..h {
        let ym = y.saturating_sub(1);
        let yp = (y + 1).min(h - 1);
        for x in 0..w {
            let xm = x.saturating_sub(1);
            let xp = (x + 1).min(w - 1);
            let dhdx =
                (f64::from(height[y * w + xp]) - f64::from(height[y * w + xm])) * 0.5 * scale;
            let dhdy =
                (f64::from(height[yp * w + x]) - f64::from(height[ym * w + x])) * 0.5 * scale;
            let inv_len = 1.0 / ((-dhdx) * (-dhdx) + (-dhdy) * (-dhdy) + 1.0).sqrt();
            let dst = (y * w + x) * 3;
            out_normals[dst] = (-dhdx * inv_len) as f32;
            out_normals[dst + 1] = (-dhdy * inv_len) as f32;
            out_normals[dst + 2] = inv_len as f32;
        }
    }
    Ok(n)
}

