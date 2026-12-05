//! 절차적 이중 브러시 질감·합성, 수채 모세관 스며들기·웨트 엣지, 임파스토 브리슬·Sobel 광원,
//! 이종 매체(왁스 레지스트·떡지우개·찰필) 및 웹툰 핀홀·컬러 블리드 자동 검수·봉합 순수 안전 Rust 커널.

#![deny(unsafe_code)]

use std::f64::consts::PI;

use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

#[inline]
fn clamp01(v: f64) -> f64 {
    if !v.is_finite() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}

#[inline]
fn js_clamp_byte(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        (v + 0.5).floor() as u8
    }
}

/* -------------------------------------------------------------------------- */
/* 1. 듀얼 브러시 절차적 질감 타일 생성(6종) & Float32 5모드 합성             */
/* -------------------------------------------------------------------------- */

#[inline]
fn hash2_dual(x: i32, y: i32, seed: i32) -> f64 {
    let mut h = seed
        .wrapping_add(x.wrapping_mul(374_761_393))
        .wrapping_add(y.wrapping_mul(668_265_263));
    h = (h ^ ((h as u32 >> 13) as i32)).wrapping_mul(1_274_126_177);
    h ^= (h as u32 >> 16) as i32;
    f64::from(h as u32) / 4_294_967_295.0
}

#[inline]
fn value_noise_dual(x: f64, y: f64, seed: i32) -> f64 {
    let xi = x.floor();
    let yi = y.floor();
    let xf = x - xi;
    let yf = y - yi;
    let ix = xi as i32;
    let iy = yi as i32;
    let u = xf * xf * (3.0 - 2.0 * xf);
    let v = yf * yf * (3.0 - 2.0 * yf);
    let a = hash2_dual(ix, iy, seed);
    let b = hash2_dual(ix.wrapping_add(1), iy, seed);
    let c = hash2_dual(ix, iy.wrapping_add(1), seed);
    let d = hash2_dual(ix.wrapping_add(1), iy.wrapping_add(1), seed);
    a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

#[inline]
fn fbm_dual(x: f64, y: f64, seed: i32, octaves: usize) -> f64 {
    let mut value = 0.0;
    let mut amplitude = 0.5;
    let mut frequency = 1.0;
    let mut total = 0.0;
    for i in 0..octaves {
        let oct_seed = seed.wrapping_add((i as i32).wrapping_mul(1013));
        value += amplitude * value_noise_dual(x * frequency, y * frequency, oct_seed);
        total += amplitude;
        amplitude *= 0.5;
        frequency *= 2.0;
    }
    value / total
}

/// 절차적 듀얼 브러시 질감 6종(`0=paper..5=mesh`) 그레이스케일 `0..1` 타일을 생성한다.
pub fn generate_dual_brush_texture_tile(
    texture_kind: u32,
    size: u32,
    seed: i32,
    out_tile: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    if !(8..=512).contains(&size) {
        return Err(DrawingCoreError::InvalidDimensions {
            width: size,
            height: size,
        });
    }
    let sz = size as usize;
    let total = sz * sz;
    if out_tile.len() < total {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: total,
            actual: out_tile.len(),
        });
    }
    let inv_sz = 1.0 / (sz as f64);

    for y in 0..sz {
        let ny = (y as f64) * inv_sz;
        let row = y * sz;
        for x in 0..sz {
            let nx = (x as f64) * inv_sz;
            let v = match texture_kind {
                0 => {
                    let macro_n = fbm_dual(nx * 5.0, ny * 5.0, seed, 3);
                    let tooth = fbm_dual(nx * 22.0, ny * 22.0, seed.wrapping_add(4099), 2);
                    0.5 + (macro_n * 0.54 + tooth * 0.46 - 0.5) * 1.18
                }
                1 => {
                    let weave = (nx * PI * 24.0).sin() * (ny * PI * 24.0).sin();
                    let n = fbm_dual(nx * 8.0, ny * 8.0, seed, 2);
                    0.5 + weave * 0.22 + (n - 0.5) * 0.18
                }
                2 => {
                    let n = value_noise_dual(nx * 64.0, ny * 64.0, seed);
                    0.5 + (n - 0.5) * 0.5
                }
                3 => {
                    let n = fbm_dual(nx * 3.0, ny * 28.0, seed, 4);
                    0.5 + (n - 0.5) * 0.62
                }
                4 => {
                    let n = fbm_dual(nx * 16.0, ny * 16.0, seed, 3);
                    0.5 + (n - 0.5) * 0.8
                }
                5 => {
                    let gx = (nx * PI * 16.0).sin().abs();
                    let gy = (ny * PI * 16.0).sin().abs();
                    let grid = gx.min(gy);
                    let n = fbm_dual(nx * 6.0, ny * 6.0, seed, 2);
                    0.45 + grid * 0.4 + (n - 0.5) * 0.12
                }
                _ => fbm_dual(nx * 8.0, ny * 8.0, seed, 3),
            };
            out_tile[row + x] = clamp01(v) as f32;
        }
    }
    Ok(total)
}

#[inline]
fn blend_dual_value(base: f64, tex: f64, mode: u32) -> f64 {
    let b = clamp01(base);
    let t = clamp01(tex);
    match mode {
        0 => b * t,
        1 => 1.0 - (1.0 - b) * (1.0 - t),
        2 => {
            if b < 0.5 {
                2.0 * b * t
            } else {
                1.0 - 2.0 * (1.0 - b) * (1.0 - t)
            }
        }
        3 => (b + t - 1.0).max(0.0),
        4 => {
            if t < 0.5 {
                2.0 * b * t
            } else {
                1.0 - 2.0 * (1.0 - b) * (1.0 - t)
            }
        }
        _ => b,
    }
}

/// Float32 듀얼 브러시 스트로크 버퍼 5종 블렌드 합성기.
#[allow(clippy::too_many_arguments)]
pub fn composite_dual_brush_f32(
    base_mask: &[f32],
    texture_tile: &[f32],
    tile_size: u32,
    width: u32,
    height: u32,
    blend_mode: u32,
    strength: f32,
    scale: f32,
    out_mask: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    let n = checked_pixel_count(width, height)?;
    let safe_tile = tile_size.max(1) as usize;
    let tile_total = safe_tile
        .checked_mul(safe_tile)
        .ok_or(DrawingCoreError::InvalidParameter { name: "tile_size" })?;
    if base_mask.len() < n || out_mask.len() < n || texture_tile.len() < tile_total {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: n,
            actual: base_mask.len().min(out_mask.len()),
        });
    }

    let raw_scale = if scale.is_finite() && scale != 0.0 {
        f64::from(scale)
    } else {
        1.0
    };
    let eff_scale = raw_scale.clamp(0.25, 4.0);
    let eff_strength = clamp01(f64::from(strength));
    let w = width as usize;
    let h = height as usize;
    let tile_i = safe_tile as isize;

    let mut wrapped_x_lut = vec![0usize; w];
    for (x, slot) in wrapped_x_lut.iter_mut().enumerate() {
        let tx = ((x as f64) / eff_scale).floor() as isize;
        *slot = tx.rem_euclid(tile_i) as usize;
    }

    for y in 0..h {
        let ty = ((y as f64) / eff_scale).floor() as isize;
        let row_tile = (ty.rem_euclid(tile_i) as usize) * safe_tile;
        let row_mask = y * w;
        for x in 0..w {
            let idx = row_mask + x;
            let raw_b = base_mask[idx];
            let b = if raw_b.is_finite() {
                f64::from(raw_b)
            } else {
                0.0
            };
            if b <= 0.0 {
                out_mask[idx] = 0.0;
                continue;
            }
            let t = f64::from(texture_tile[row_tile + wrapped_x_lut[x]]);
            let blended = blend_dual_value(b, t, blend_mode);
            out_mask[idx] = (b + (blended - b) * eff_strength) as f32;
        }
    }
    Ok(n)
}

#[inline]
fn optical_density(r: u8, g: u8, b: u8, a: u8, paper_rgb: [f64; 3]) -> f64 {
    if a == 0 {
        return 0.0;
    }
    let dr = (paper_rgb[0] - f64::from(r)).abs() / 255.0;
    let dg = (paper_rgb[1] - f64::from(g)).abs() / 255.0;
    let db = (paper_rgb[2] - f64::from(b)).abs() / 255.0;
    let max_d = dr.max(dg).max(db);
    clamp01((0.3 * dr + 0.5 * dg + 0.2 * db + max_d * 0.55) * (f64::from(a) / 255.0))
}

/// 수채/잉크 모세관 확산 및 웨트 엣지 링 시뮬레이션.
#[allow(clippy::too_many_arguments)]
pub fn simulate_capillary_soak_rgba(
    src_rgba: &[u8],
    paper_heights: &[f32],
    init_wetness: Option<&[f32]>,
    width: u32,
    height: u32,
    iterations: u32,
    params_7: &[f32; 7],
    out_rgba: &mut [u8],
    out_wetness: &mut [f32],
) -> Result<[f32; 5], DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if src_rgba.len() < rgba_len
        || out_rgba.len() < rgba_len
        || paper_heights.len() < pixel_count
        || out_wetness.len() < pixel_count
    {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: src_rgba.len().min(out_rgba.len()),
        });
    }
    if let Some(w_map) = init_wetness {
        if w_map.len() < pixel_count {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: pixel_count,
                actual: w_map.len(),
            });
        }
    }

    out_rgba[..rgba_len].copy_from_slice(&src_rgba[..rgba_len]);
    let paper_rgb = [
        f64::from(params_7[0]),
        f64::from(params_7[1]),
        f64::from(params_7[2]),
    ];
    let absorbency = clamp01(f64::from(params_7[3]));
    let soak_strength = clamp01(f64::from(params_7[4]));
    let wet_edge_strength = clamp01(f64::from(params_7[5]));
    let granulation_strength = clamp01(f64::from(params_7[6]));
    let iters = iterations.clamp(1, 8) as usize;

    let mut cur_dens = vec![0.0_f32; pixel_count];
    let mut nxt_dens = vec![0.0_f32; pixel_count];
    let mut cur_wet = vec![0.0_f32; pixel_count];
    let mut nxt_wet = vec![0.0_f32; pixel_count];
    let mut cur_r = vec![0.0_f32; pixel_count];
    let mut nxt_r = vec![0.0_f32; pixel_count];
    let mut cur_g = vec![0.0_f32; pixel_count];
    let mut nxt_g = vec![0.0_f32; pixel_count];
    let mut cur_b = vec![0.0_f32; pixel_count];
    let mut nxt_b = vec![0.0_f32; pixel_count];

    for idx in 0..pixel_count {
        let off = idx * 4;
        let (r, g, b, a) = (
            src_rgba[off],
            src_rgba[off + 1],
            src_rgba[off + 2],
            src_rgba[off + 3],
        );
        let dens = optical_density(r, g, b, a, paper_rgb);
        cur_dens[idx] = dens as f32;
        cur_wet[idx] = match init_wetness {
            Some(wm) => clamp01(f64::from(wm[idx])) as f32,
            None => clamp01(dens * 1.45) as f32,
        };
        let inv_mix = if dens > 0.015 {
            1.0 / (dens * 1.25).clamp(0.25, 1.0)
        } else {
            0.0
        };
        cur_r[idx] = if inv_mix > 0.0 {
            f32::from(js_clamp_byte(
                paper_rgb[0] + (f64::from(r) - paper_rgb[0]) * inv_mix,
            ))
        } else {
            paper_rgb[0] as f32
        };
        cur_g[idx] = if inv_mix > 0.0 {
            f32::from(js_clamp_byte(
                paper_rgb[1] + (f64::from(g) - paper_rgb[1]) * inv_mix,
            ))
        } else {
            paper_rgb[1] as f32
        };
        cur_b[idx] = if inv_mix > 0.0 {
            f32::from(js_clamp_byte(
                paper_rgb[2] + (f64::from(b) - paper_rgb[2]) * inv_mix,
            ))
        } else {
            paper_rgb[2] as f32
        };
    }

    let base_transfer = soak_strength * (0.28 + 0.52 * absorbency) * 0.24;
    let mut mass_r = vec![0.0_f32; pixel_count];
    let mut mass_g = vec![0.0_f32; pixel_count];
    let mut mass_b = vec![0.0_f32; pixel_count];
    let w = width as usize;
    let h = height as usize;

    for _ in 0..iters {
        nxt_dens.copy_from_slice(&cur_dens);
        nxt_wet.copy_from_slice(&cur_wet);
        nxt_r.copy_from_slice(&cur_r);
        nxt_g.copy_from_slice(&cur_g);
        nxt_b.copy_from_slice(&cur_b);
        for i in 0..pixel_count {
            let m = f64::from(cur_dens[i]);
            mass_r[i] = (f64::from(cur_r[i]) * m) as f32;
            mass_g[i] = (f64::from(cur_g[i]) * m) as f32;
            mass_b[i] = (f64::from(cur_b[i]) * m) as f32;
        }
        if w >= 3 && h >= 3 {
            for y in 1..(h - 1) {
                let row = y * w;
                for x in 1..(w - 1) {
                    let idx = row + x;
                    let w_cur = f64::from(cur_wet[idx]);
                    let d_cur = f64::from(cur_dens[idx]);
                    if w_cur <= 0.02 || d_cur <= 0.005 {
                        continue;
                    }
                    let n_ids = [idx - 1, idx + 1, idx - w, idx + w];
                    let nw = [
                        0.25 + 0.75 * (1.0 - f64::from(paper_heights[n_ids[0]])),
                        0.25 + 0.75 * (1.0 - f64::from(paper_heights[n_ids[1]])),
                        0.25 + 0.75 * (1.0 - f64::from(paper_heights[n_ids[2]])),
                        0.25 + 0.75 * (1.0 - f64::from(paper_heights[n_ids[3]])),
                    ];
                    let inv_w_sum = 1.0 / (nw[0] + nw[1] + nw[2] + nw[3]);
                    let out_flow = base_transfer * w_cur;
                    let lost_d = d_cur * out_flow;
                    let lost_w = w_cur * out_flow * 0.85;
                    let (c_r, c_g, c_b) = (
                        f64::from(cur_r[idx]),
                        f64::from(cur_g[idx]),
                        f64::from(cur_b[idx]),
                    );
                    nxt_dens[idx] = (f64::from(nxt_dens[idx]) - lost_d) as f32;
                    nxt_wet[idx] = (f64::from(nxt_wet[idx]) - lost_w) as f32;
                    mass_r[idx] = (f64::from(mass_r[idx]) - c_r * lost_d) as f32;
                    mass_g[idx] = (f64::from(mass_g[idx]) - c_g * lost_d) as f32;
                    mass_b[idx] = (f64::from(mass_b[idx]) - c_b * lost_d) as f32;
                    for k in 0..4 {
                        let n_idx = n_ids[k];
                        let share = nw[k] * inv_w_sum;
                        let add_d = lost_d * share;
                        nxt_dens[n_idx] = (f64::from(nxt_dens[n_idx]) + add_d) as f32;
                        nxt_wet[n_idx] =
                            (f64::from(nxt_wet[n_idx]) + lost_w * share).min(1.0) as f32;
                        mass_r[n_idx] = (f64::from(mass_r[n_idx]) + c_r * add_d) as f32;
                        mass_g[n_idx] = (f64::from(mass_g[n_idx]) + c_g * add_d) as f32;
                        mass_b[n_idx] = (f64::from(mass_b[n_idx]) + c_b * add_d) as f32;
                    }
                }
            }
        }
        for i in 0..pixel_count {
            let m = f64::from(nxt_dens[i]);
            if m > 0.004 {
                nxt_r[i] = f32::from(js_clamp_byte(f64::from(mass_r[i]) / m));
                nxt_g[i] = f32::from(js_clamp_byte(f64::from(mass_g[i]) / m));
                nxt_b[i] = f32::from(js_clamp_byte(f64::from(mass_b[i]) / m));
            }
        }
        std::mem::swap(&mut cur_dens, &mut nxt_dens);
        std::mem::swap(&mut cur_wet, &mut nxt_wet);
        std::mem::swap(&mut cur_r, &mut nxt_r);
        std::mem::swap(&mut cur_g, &mut nxt_g);
        std::mem::swap(&mut cur_b, &mut nxt_b);
    }

    let mut diffused_px = 0u32;
    let mut wet_edge_px = 0u32;
    let mut interior_sum = 0.0_f64;
    let mut interior_cnt = 0u32;
    let mut edge_sum = 0.0_f64;
    let mut edge_cnt = 0u32;

    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            let idx = row + x;
            let dens = f64::from(cur_dens[idx]);
            let wet = f64::from(cur_wet[idx]);
            if dens <= 0.005 {
                continue;
            }
            let off = idx * 4;
            let orig_dens = optical_density(
                src_rgba[off],
                src_rgba[off + 1],
                src_rgba[off + 2],
                src_rgba[off + 3],
                paper_rgb,
            );
            if orig_dens <= 0.01 && dens > 0.015 {
                diffused_px += 1;
            }
            let w_l = if x > 0 {
                f64::from(cur_wet[idx - 1])
            } else {
                0.0
            };
            let w_r = if x + 1 < w {
                f64::from(cur_wet[idx + 1])
            } else {
                0.0
            };
            let w_t = if y > 0 {
                f64::from(cur_wet[idx - w])
            } else {
                0.0
            };
            let w_b = if y + 1 < h {
                f64::from(cur_wet[idx + w])
            } else {
                0.0
            };
            let min_w = w_l.min(w_r).min(w_t).min(w_b);
            let edge_factor = clamp01(
                ((w_r - w_l).hypot(w_b - w_t) * 0.775).max(clamp01((wet - min_w) * 1.45)),
            );
            let is_wet_edge = wet > 0.07 && edge_factor > 0.22 && min_w < wet * 0.85;

            let mut final_dens = if is_wet_edge && wet_edge_strength > 0.0 {
                wet_edge_px += 1;
                dens * (1.0 + wet_edge_strength * edge_factor * 0.92)
            } else if wet > 0.18 && wet_edge_strength > 0.0 {
                dens * (1.0 - wet_edge_strength * 0.16)
            } else {
                dens
            };
            final_dens *=
                1.0 + granulation_strength * (0.5 - f64::from(paper_heights[idx])) * 0.48;

            let absorb_alpha = clamp01(1.0 - (-final_dens * 2.05).exp());
            let deepen = if final_dens > 0.42 {
                (1.0 - (final_dens - 0.42) * 0.38).max(0.58)
            } else {
                1.0
            };
            let out_r = js_clamp_byte(
                paper_rgb[0] * (1.0 - absorb_alpha)
                    + f64::from(cur_r[idx]) * deepen * absorb_alpha,
            );
            let out_g = js_clamp_byte(
                paper_rgb[1] * (1.0 - absorb_alpha)
                    + f64::from(cur_g[idx]) * deepen * absorb_alpha,
            );
            let out_b = js_clamp_byte(
                paper_rgb[2] * (1.0 - absorb_alpha)
                    + f64::from(cur_b[idx]) * deepen * absorb_alpha,
            );
            let out_a = src_rgba[off + 3].max(js_clamp_byte(absorb_alpha * 255.0));
            out_rgba[off] = out_r;
            out_rgba[off + 1] = out_g;
            out_rgba[off + 2] = out_b;
            out_rgba[off + 3] = out_a;

            let measured = optical_density(out_r, out_g, out_b, out_a, paper_rgb);
            if is_wet_edge {
                edge_sum += measured;
                edge_cnt += 1;
            } else if wet > 0.25 {
                interior_sum += measured;
                interior_cnt += 1;
            }
        }
    }

    out_wetness[..pixel_count].copy_from_slice(&cur_wet);
    let mean_int = if interior_cnt > 0 {
        interior_sum / f64::from(interior_cnt)
    } else {
        0.0
    };
    let mean_edge = if edge_cnt > 0 {
        edge_sum / f64::from(edge_cnt)
    } else {
        mean_int
    };
    let ring_ratio = if mean_int > 1e-4 {
        mean_edge / mean_int
    } else {
        1.0
    };

    Ok([
        diffused_px as f32,
        wet_edge_px as f32,
        mean_int as f32,
        mean_edge as f32,
        ring_ratio as f32,
    ])
}

