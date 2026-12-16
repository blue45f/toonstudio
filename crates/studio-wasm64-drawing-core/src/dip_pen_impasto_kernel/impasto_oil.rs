use super::*;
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
        if dv.is_nan() || dv <= 0.0 {
            continue;
        }
        let v0 = (height[o] - base[o]).max(0.0);
        let m0 = wet[o];
        let mut c = color_rgb;
        if v0 > eps && m0 > eps {
            let t = dv / (dv + mix_k * m0 + 1e-9);
            let inv_v0 = 1.0 / v0;
            c = km_mix_rgb_f32(
                [cr[o] * inv_v0, cg[o] * inv_v0, cb[o] * inv_v0],
                color_rgb,
                t,
            );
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
        if q.is_nan() || q <= 0.0 {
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
            if a.is_nan() || a <= 0.0 {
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
    if radius.is_nan()
        || radius <= 0.0
        || !center_x.is_finite()
        || !center_y.is_finite()
        || !angle_rad.is_finite()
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
                w, h, roi_x0, roi_y0, roi_x1, roi_y1, height, base, wet, cr, cg, cb, amount, dir_x,
                dir_y, mix_k, f32_slab, target,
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

    let safe_dt = if dt_ms.is_finite() {
        dt_ms.max(0.0)
    } else {
        0.0
    };
    let safe_visc = if viscosity.is_finite() {
        viscosity
    } else {
        1.0
    };
    let rate = (OIL_LEVEL_RATE as f32) * (1.0 - safe_visc).max(0.0) * (safe_dt / (1000.0 / 60.0));
    let yield_h = oil_yield.max(0.0) * (OIL_YIELD_SCALE as f32);
    let safe_dry = if drying_ms.is_finite() {
        drying_ms.max(1.0)
    } else {
        1.0
    };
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
            let out_chunks = out_row[3..(w - 1) * 3].as_chunks_mut::<3>().0.iter_mut();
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
