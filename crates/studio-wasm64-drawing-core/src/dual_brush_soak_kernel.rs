//! 절차적 이중 브러시 질감·합성, 수채 모세관 스며들기·웨트 엣지, 임파스토 브리슬·Sobel 광원,
//! 이종 매체(왁스 레지스트·떡지우개·찰필) 및 웹툰 핀홀·컬러 블리드 자동 검수·봉합 순수 안전 Rust 커널.

#![deny(unsafe_code)]

use std::f32::consts::PI;

use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch_result};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

const INV_U32_MAX: f32 = 1.0 / 4_294_967_295.0;
const INV_255_F32: f32 = 1.0 / 255.0;

#[inline]
fn clamp01_f32(v: f32) -> f32 {
    if !v.is_finite() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}

#[inline]
fn js_clamp_byte_f32(v: f32) -> u8 {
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
fn hash2_dual(x: i32, y: i32, seed: i32) -> f32 {
    let mut h = seed
        .wrapping_add(x.wrapping_mul(374_761_393))
        .wrapping_add(y.wrapping_mul(668_265_263));
    h = (h ^ ((h as u32 >> 13) as i32)).wrapping_mul(1_274_126_177);
    h ^= (h as u32 >> 16) as i32;
    (h as u32) as f32 * INV_U32_MAX
}

#[inline]
fn value_noise_dual(x: f32, y: f32, seed: i32) -> f32 {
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

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32 as wasm_simd;
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64 as wasm_simd;

#[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
#[inline]
fn hash2_dual_x4(x: wasm_simd::v128, y: wasm_simd::v128, seed: wasm_simd::v128) -> wasm_simd::v128 {
    use wasm_simd::*;
    let mut h = i32x4_add(
        i32x4_add(seed, i32x4_mul(x, i32x4_splat(374_761_393))),
        i32x4_mul(y, i32x4_splat(668_265_263)),
    );
    h = i32x4_mul(v128_xor(h, u32x4_shr(h, 13)), i32x4_splat(1_274_126_177));
    h = v128_xor(h, u32x4_shr(h, 16));
    f32x4_mul(f32x4_convert_u32x4(h), f32x4_splat(INV_U32_MAX))
}

#[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
#[inline]
fn value_noise_dual_x4(x: wasm_simd::v128, y: f32, seed: i32) -> wasm_simd::v128 {
    use wasm_simd::*;
    let xi = f32x4_floor(x);
    let yi = y.floor();
    let xf = f32x4_sub(x, xi);
    let yf = y - yi;
    let ix = i32x4_trunc_sat_f32x4(xi);
    let ix1 = i32x4_add(ix, i32x4_splat(1));
    let iy_s = yi as i32;
    let iy = i32x4_splat(iy_s);
    let iy1 = i32x4_splat(iy_s.wrapping_add(1));
    let seed_v = i32x4_splat(seed);
    let three = f32x4_splat(3.0);
    let two = f32x4_splat(2.0);
    let u = f32x4_mul(f32x4_mul(xf, xf), f32x4_sub(three, f32x4_mul(two, xf)));
    let v = f32x4_splat(yf * yf * (3.0 - 2.0 * yf));
    let a = hash2_dual_x4(ix, iy, seed_v);
    let b = hash2_dual_x4(ix1, iy, seed_v);
    let c = hash2_dual_x4(ix, iy1, seed_v);
    let d = hash2_dual_x4(ix1, iy1, seed_v);
    let ab = f32x4_sub(b, a);
    let ac = f32x4_sub(c, a);
    let abcd = f32x4_add(f32x4_sub(f32x4_sub(a, b), c), d);
    f32x4_add(
        f32x4_add(a, f32x4_mul(ab, u)),
        f32x4_add(f32x4_mul(ac, v), f32x4_mul(f32x4_mul(abcd, u), v)),
    )
}

#[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
#[inline]
fn fbm_dual_x4(x: wasm_simd::v128, y: f32, seed: i32, octaves: usize) -> wasm_simd::v128 {
    use wasm_simd::*;
    let inv_total = match octaves {
        1 => 1.0_f32,
        2 => 1.0 / 0.75,
        3 => 1.0 / 0.875,
        _ => 1.0 / 0.9375,
    };
    let mut value = f32x4_splat(0.0);
    let mut amp = 0.5_f32;
    let mut freq = 1.0_f32;
    for i in 0..octaves {
        let oct_seed = seed.wrapping_add((i as i32).wrapping_mul(1013));
        let n = value_noise_dual_x4(f32x4_mul(x, f32x4_splat(freq)), y * freq, oct_seed);
        value = f32x4_add(value, f32x4_mul(n, f32x4_splat(amp)));
        amp *= 0.5;
        freq *= 2.0;
    }
    f32x4_mul(value, f32x4_splat(inv_total))
}

#[inline]
fn fbm_dual(x: f32, y: f32, seed: i32, octaves: usize) -> f32 {
    let inv_total = match octaves {
        1 => 1.0_f32,
        2 => 1.0 / 0.75,
        3 => 1.0 / 0.875,
        _ => 1.0 / 0.9375,
    };
    let mut value = 0.0_f32;
    let mut amplitude = 0.5_f32;
    let mut frequency = 1.0_f32;
    for i in 0..octaves {
        let oct_seed = seed.wrapping_add((i as i32).wrapping_mul(1013));
        value += amplitude * value_noise_dual(x * frequency, y * frequency, oct_seed);
        amplitude *= 0.5;
        frequency *= 2.0;
    }
    value * inv_total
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
    let inv_sz = 1.0_f32 / (sz as f32);

    with_kernel_scratch_result(|pool| {
        let x_trig = if texture_kind == 1 || texture_kind == 5 {
            let buf = pool.slice_f32_a(sz, false);
            let freq = if texture_kind == 1 {
                PI * 24.0 * inv_sz
            } else {
                PI * 16.0 * inv_sz
            };
            for (x, slot) in buf.iter_mut().enumerate() {
                let s = (x as f32 * freq).sin();
                *slot = if texture_kind == 1 { s } else { s.abs() };
            }
            Some(buf)
        } else {
            None
        };

        for y in 0..sz {
            let ny = (y as f32) * inv_sz;
            let row_slice = &mut out_tile[y * sz..(y + 1) * sz];
            let y_trig = match texture_kind {
                1 => (ny * PI * 24.0).sin(),
                5 => (ny * PI * 16.0).sin().abs(),
                _ => 0.0,
            };

            #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
            let x_tail = {
                use wasm_simd::*;
                let offs = f32x4(0.0, 1.0, 2.0, 3.0);
                let inv_sz_v = f32x4_splat(inv_sz);
                let half = f32x4_splat(0.5);
                let seed2 = seed.wrapping_add(4099);
                let mut x = 0usize;
                while x + 4 <= sz {
                    let nx = f32x4_mul(f32x4_add(f32x4_splat(x as f32), offs), inv_sz_v);
                    let v = match texture_kind {
                        0 => {
                            let m = fbm_dual_x4(f32x4_mul(nx, f32x4_splat(5.0)), ny * 5.0, seed, 3);
                            let t = fbm_dual_x4(f32x4_mul(nx, f32x4_splat(22.0)), ny * 22.0, seed2, 2);
                            let mix = f32x4_add(f32x4_mul(m, f32x4_splat(0.54)), f32x4_mul(t, f32x4_splat(0.46)));
                            f32x4_add(half, f32x4_mul(f32x4_sub(mix, half), f32x4_splat(1.18)))
                        }
                        1 => {
                            let xt = x_trig.as_deref().unwrap_or(&[]);
                            let weave = f32x4_mul(f32x4(xt[x], xt[x + 1], xt[x + 2], xt[x + 3]), f32x4_splat(y_trig));
                            let n = fbm_dual_x4(f32x4_mul(nx, f32x4_splat(8.0)), ny * 8.0, seed, 2);
                            f32x4_add(f32x4_add(half, f32x4_mul(weave, f32x4_splat(0.22))), f32x4_mul(f32x4_sub(n, half), f32x4_splat(0.18)))
                        }
                        2 => {
                            let n = value_noise_dual_x4(f32x4_mul(nx, f32x4_splat(64.0)), ny * 64.0, seed);
                            f32x4_add(half, f32x4_mul(f32x4_sub(n, half), half))
                        }
                        3 => {
                            let n = fbm_dual_x4(f32x4_mul(nx, f32x4_splat(3.0)), ny * 28.0, seed, 4);
                            f32x4_add(half, f32x4_mul(f32x4_sub(n, half), f32x4_splat(0.62)))
                        }
                        4 => {
                            let n = fbm_dual_x4(f32x4_mul(nx, f32x4_splat(16.0)), ny * 16.0, seed, 3);
                            f32x4_add(half, f32x4_mul(f32x4_sub(n, half), f32x4_splat(0.8)))
                        }
                        5 => {
                            let xt = x_trig.as_deref().unwrap_or(&[]);
                            let grid = f32x4_pmin(f32x4(xt[x], xt[x + 1], xt[x + 2], xt[x + 3]), f32x4_splat(y_trig));
                            let n = fbm_dual_x4(f32x4_mul(nx, f32x4_splat(6.0)), ny * 6.0, seed, 2);
                            f32x4_add(f32x4_add(f32x4_splat(0.45), f32x4_mul(grid, f32x4_splat(0.4))), f32x4_mul(f32x4_sub(n, half), f32x4_splat(0.12)))
                        }
                        _ => fbm_dual_x4(f32x4_mul(nx, f32x4_splat(8.0)), ny * 8.0, seed, 3),
                    };
                    let vc = f32x4_pmin(f32x4_pmax(v, f32x4_splat(0.0)), f32x4_splat(1.0));
                    row_slice[x] = f32x4_extract_lane::<0>(vc);
                    row_slice[x + 1] = f32x4_extract_lane::<1>(vc);
                    row_slice[x + 2] = f32x4_extract_lane::<2>(vc);
                    row_slice[x + 3] = f32x4_extract_lane::<3>(vc);
                    x += 4;
                }
                x
            };
            #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
            let x_tail = 0usize;

            for x in x_tail..sz {
                let nx = (x as f32) * inv_sz;
                let v = match texture_kind {
                    0 => {
                        let macro_n = fbm_dual(nx * 5.0, ny * 5.0, seed, 3);
                        let tooth = fbm_dual(nx * 22.0, ny * 22.0, seed.wrapping_add(4099), 2);
                        0.5 + (macro_n * 0.54 + tooth * 0.46 - 0.5) * 1.18
                    }
                    1 => {
                        let xt = x_trig.as_deref().map_or(0.0, |t| t[x]);
                        let weave = xt * y_trig;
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
                        let xt = x_trig.as_deref().map_or(0.0, |t| t[x]);
                        let grid = xt.min(y_trig);
                        let n = fbm_dual(nx * 6.0, ny * 6.0, seed, 2);
                        0.45 + grid * 0.4 + (n - 0.5) * 0.12
                    }
                    _ => fbm_dual(nx * 8.0, ny * 8.0, seed, 3),
                };
                row_slice[x] = clamp01_f32(v);
            }
        }
    });
    Ok(total)
}

struct DualCompositeParams {
    safe_tile: usize,
    w: usize,
    h: usize,
    scale: f64,
    eff_strength: f32,
}

#[inline]
fn composite_dual_rows(
    base_mask: &[f32],
    texture_tile: &[f32],
    wrapped_x: &[u32],
    p: DualCompositeParams,
    out_mask: &mut [f32],
    blend: impl Fn(f32, f32) -> f32,
) {
    let tile_i = p.safe_tile as isize;
    for y in 0..p.h {
        let ty = ((y as f64) / p.scale).floor() as isize;
        let tile_row = &texture_tile[(ty.rem_euclid(tile_i) as usize) * p.safe_tile..];
        let row_off = y * p.w;
        let base_row = &base_mask[row_off..row_off + p.w];
        let out_row = &mut out_mask[row_off..row_off + p.w];
        for x in 0..p.w {
            let raw_b = base_row[x];
            let b = if raw_b.is_finite() { raw_b } else { 0.0 };
            if b <= 0.0 {
                out_row[x] = 0.0;
                continue;
            }
            let bc = clamp01_f32(b);
            let tc = clamp01_f32(tile_row[wrapped_x[x] as usize]);
            let blended = blend(bc, tc);
            out_row[x] = b + (blended - b) * p.eff_strength;
        }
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
        scale
    } else {
        1.0
    };
    let eff_scale = f64::from(raw_scale).clamp(0.25, 4.0);
    let eff_strength = clamp01_f32(strength);
    let w = width as usize;
    let h = height as usize;
    let tile_i = safe_tile as isize;
    let params = DualCompositeParams {
        safe_tile,
        w,
        h,
        scale: eff_scale,
        eff_strength,
    };

    with_kernel_scratch_result(|pool| {
        let wrapped_x = pool.slice_u32_a(w, false);
        for (x, slot) in wrapped_x.iter_mut().enumerate() {
            let tx = ((x as f64) / eff_scale).floor() as isize;
            *slot = tx.rem_euclid(tile_i) as u32;
        }
        match blend_mode {
            0 => composite_dual_rows(base_mask, texture_tile, wrapped_x, params, out_mask, |b, t| b * t),
            1 => composite_dual_rows(base_mask, texture_tile, wrapped_x, params, out_mask, |b, t| 1.0 - (1.0 - b) * (1.0 - t)),
            2 => composite_dual_rows(base_mask, texture_tile, wrapped_x, params, out_mask, |b, t| if b < 0.5 { 2.0 * b * t } else { 1.0 - 2.0 * (1.0 - b) * (1.0 - t) }),
            3 => composite_dual_rows(base_mask, texture_tile, wrapped_x, params, out_mask, |b, t| (b + t - 1.0).max(0.0)),
            4 => composite_dual_rows(base_mask, texture_tile, wrapped_x, params, out_mask, |b, t| if t < 0.5 { 2.0 * b * t } else { 1.0 - 2.0 * (1.0 - b) * (1.0 - t) }),
            _ => composite_dual_rows(base_mask, texture_tile, wrapped_x, params, out_mask, |b, _| b),
        }
    });
    Ok(n)
}

#[inline]
fn optical_density_f32(r: u8, g: u8, b: u8, a: u8, paper_rgb: [f32; 3]) -> f32 {
    if a == 0 {
        return 0.0;
    }
    let dr = (paper_rgb[0] - f32::from(r)).abs() * INV_255_F32;
    let dg = (paper_rgb[1] - f32::from(g)).abs() * INV_255_F32;
    let db = (paper_rgb[2] - f32::from(b)).abs() * INV_255_F32;
    let max_d = dr.max(dg).max(db);
    clamp01_f32((0.3 * dr + 0.5 * dg + 0.2 * db + max_d * 0.55) * (f32::from(a) * INV_255_F32))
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
    let paper_rgb = [params_7[0], params_7[1], params_7[2]];
    let absorbency = clamp01_f32(params_7[3]);
    let soak_strength = clamp01_f32(params_7[4]);
    let wet_edge_strength = clamp01_f32(params_7[5]);
    let granulation_strength = clamp01_f32(params_7[6]);
    let iters = iterations.clamp(1, 8) as usize;
    let base_transfer = soak_strength * (0.28 + 0.52 * absorbency) * 0.24;
    let w = width as usize;
    let h = height as usize;

    let pool_a_len = pixel_count
        .checked_mul(5)
        .ok_or(DrawingCoreError::InvalidDimensions { width, height })?;
    let pool_bc_len = pixel_count
        .checked_mul(4)
        .ok_or(DrawingCoreError::InvalidDimensions { width, height })?;

    let metrics = with_kernel_scratch_result(|pool| {
        let a_all = ensure_aligned_slice(&mut pool.f32_a, pool_a_len, false);
        let (mut cur_dens, rest_a) = a_all.split_at_mut(pixel_count);
        let (mut nxt_dens, rest_a) = rest_a.split_at_mut(pixel_count);
        let (mut cur_wet, rest_a) = rest_a.split_at_mut(pixel_count);
        let (mut nxt_wet, mass_r) = rest_a.split_at_mut(pixel_count);

        let b_all = ensure_aligned_slice(&mut pool.f32_b, pool_bc_len, false);
        let (mut cur_r, rest_b) = b_all.split_at_mut(pixel_count);
        let (mut nxt_r, rest_b) = rest_b.split_at_mut(pixel_count);
        let (mut cur_g, mut nxt_g) = rest_b.split_at_mut(pixel_count);

        let c_all = ensure_aligned_slice(&mut pool.f32_c, pool_bc_len, false);
        let (mut cur_b, rest_c) = c_all.split_at_mut(pixel_count);
        let (mut nxt_b, rest_c) = rest_c.split_at_mut(pixel_count);
        let (mass_g, mass_b) = rest_c.split_at_mut(pixel_count);

        for idx in 0..pixel_count {
            let off = idx * 4;
            let (r, g, b, a) = (src_rgba[off], src_rgba[off + 1], src_rgba[off + 2], src_rgba[off + 3]);
            let dens = optical_density_f32(r, g, b, a, paper_rgb);
            cur_dens[idx] = dens;
            cur_wet[idx] = match init_wetness {
                Some(wm) => clamp01_f32(wm[idx]),
                None => clamp01_f32(dens * 1.45),
            };
            if dens > 0.015 {
                let inv_mix = 1.0_f32 / (dens * 1.25).clamp(0.25, 1.0);
                cur_r[idx] = f32::from(js_clamp_byte_f32(paper_rgb[0] + (f32::from(r) - paper_rgb[0]) * inv_mix));
                cur_g[idx] = f32::from(js_clamp_byte_f32(paper_rgb[1] + (f32::from(g) - paper_rgb[1]) * inv_mix));
                cur_b[idx] = f32::from(js_clamp_byte_f32(paper_rgb[2] + (f32::from(b) - paper_rgb[2]) * inv_mix));
            } else {
                cur_r[idx] = paper_rgb[0];
                cur_g[idx] = paper_rgb[1];
                cur_b[idx] = paper_rgb[2];
            }
        }

        for _ in 0..iters {
            nxt_dens.copy_from_slice(cur_dens);
            nxt_wet.copy_from_slice(cur_wet);
            nxt_r.copy_from_slice(cur_r);
            nxt_g.copy_from_slice(cur_g);
            nxt_b.copy_from_slice(cur_b);
            for i in 0..pixel_count {
                let m = cur_dens[i];
                mass_r[i] = cur_r[i] * m;
                mass_g[i] = cur_g[i] * m;
                mass_b[i] = cur_b[i] * m;
            }
            if w >= 3 && h >= 3 {
                for y in 1..(h - 1) {
                    let row = y * w;
                    for x in 1..(w - 1) {
                        let idx = row + x;
                        let w_cur = cur_wet[idx];
                        let d_cur = cur_dens[idx];
                        if w_cur <= 0.02 || d_cur <= 0.005 {
                            continue;
                        }
                        let n_ids = [idx - 1, idx + 1, idx - w, idx + w];
                        let nw = [
                            0.25 + 0.75 * (1.0 - paper_heights[n_ids[0]]),
                            0.25 + 0.75 * (1.0 - paper_heights[n_ids[1]]),
                            0.25 + 0.75 * (1.0 - paper_heights[n_ids[2]]),
                            0.25 + 0.75 * (1.0 - paper_heights[n_ids[3]]),
                        ];
                        let inv_w_sum = 1.0_f32 / (nw[0] + nw[1] + nw[2] + nw[3]);
                        let out_flow = base_transfer * w_cur;
                        let lost_d = d_cur * out_flow;
                        let lost_w = w_cur * out_flow * 0.85;
                        let (c_r, c_g, c_b) = (cur_r[idx], cur_g[idx], cur_b[idx]);
                        nxt_dens[idx] -= lost_d;
                        nxt_wet[idx] -= lost_w;
                        mass_r[idx] -= c_r * lost_d;
                        mass_g[idx] -= c_g * lost_d;
                        mass_b[idx] -= c_b * lost_d;
                        for k in 0..4 {
                            let n_idx = n_ids[k];
                            let share = nw[k] * inv_w_sum;
                            let add_d = lost_d * share;
                            nxt_dens[n_idx] += add_d;
                            nxt_wet[n_idx] = (nxt_wet[n_idx] + lost_w * share).min(1.0);
                            mass_r[n_idx] += c_r * add_d;
                            mass_g[n_idx] += c_g * add_d;
                            mass_b[n_idx] += c_b * add_d;
                        }
                    }
                }
            }
            for i in 0..pixel_count {
                let m = nxt_dens[i];
                if m > 0.004 {
                    let inv_m = 1.0_f32 / m;
                    nxt_r[i] = f32::from(js_clamp_byte_f32(mass_r[i] * inv_m));
                    nxt_g[i] = f32::from(js_clamp_byte_f32(mass_g[i] * inv_m));
                    nxt_b[i] = f32::from(js_clamp_byte_f32(mass_b[i] * inv_m));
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
                let dens = cur_dens[idx];
                let wet = cur_wet[idx];
                if dens <= 0.005 {
                    continue;
                }
                let off = idx * 4;
                let orig_dens = optical_density_f32(src_rgba[off], src_rgba[off + 1], src_rgba[off + 2], src_rgba[off + 3], paper_rgb);
                if orig_dens <= 0.01 && dens > 0.015 {
                    diffused_px += 1;
                }
                let w_l = if x > 0 { cur_wet[idx - 1] } else { 0.0 };
                let w_r = if x + 1 < w { cur_wet[idx + 1] } else { 0.0 };
                let w_t = if y > 0 { cur_wet[idx - w] } else { 0.0 };
                let w_b = if y + 1 < h { cur_wet[idx + w] } else { 0.0 };
                let min_w = w_l.min(w_r).min(w_t).min(w_b);
                let gdx = w_r - w_l;
                let gdy = w_b - w_t;
                let edge_factor = clamp01_f32(((gdx * gdx + gdy * gdy).sqrt() * 0.775).max(clamp01_f32((wet - min_w) * 1.45)));
                let is_wet_edge = wet > 0.07 && edge_factor > 0.22 && min_w < wet * 0.85;

                let mut final_dens = if is_wet_edge && wet_edge_strength > 0.0 {
                    wet_edge_px += 1;
                    dens * (1.0 + wet_edge_strength * edge_factor * 0.92)
                } else if wet > 0.18 && wet_edge_strength > 0.0 {
                    dens * (1.0 - wet_edge_strength * 0.16)
                } else {
                    dens
                };
                final_dens *= 1.0 + granulation_strength * (0.5 - paper_heights[idx]) * 0.48;

                let absorb_alpha = clamp01_f32(1.0 - (-final_dens * 2.05).exp());
                let inv_abs = 1.0 - absorb_alpha;
                let deepen = if final_dens > 0.42 { (1.0 - (final_dens - 0.42) * 0.38).max(0.58) } else { 1.0 };
                let deep_abs = deepen * absorb_alpha;
                let out_r = js_clamp_byte_f32(paper_rgb[0] * inv_abs + cur_r[idx] * deep_abs);
                let out_g = js_clamp_byte_f32(paper_rgb[1] * inv_abs + cur_g[idx] * deep_abs);
                let out_b = js_clamp_byte_f32(paper_rgb[2] * inv_abs + cur_b[idx] * deep_abs);
                let out_a = src_rgba[off + 3].max(js_clamp_byte_f32(absorb_alpha * 255.0));
                out_rgba[off] = out_r;
                out_rgba[off + 1] = out_g;
                out_rgba[off + 2] = out_b;
                out_rgba[off + 3] = out_a;

                let measured = f64::from(optical_density_f32(out_r, out_g, out_b, out_a, paper_rgb));
                if is_wet_edge {
                    edge_sum += measured;
                    edge_cnt += 1;
                } else if wet > 0.25 {
                    interior_sum += measured;
                    interior_cnt += 1;
                }
            }
        }

        out_wetness[..pixel_count].copy_from_slice(cur_wet);
        let mean_int = if interior_cnt > 0 { interior_sum / f64::from(interior_cnt) } else { 0.0 };
        let mean_edge = if edge_cnt > 0 { edge_sum / f64::from(edge_cnt) } else { mean_int };
        let ring_ratio = if mean_int > 1e-4 { mean_edge / mean_int } else { 1.0 };
        [diffused_px as f32, wet_edge_px as f32, mean_int as f32, mean_edge as f32, ring_ratio as f32]
    });

    Ok(metrics)
}

#[cfg(test)]
mod dual_texture_index_regression {
    use super::*;

    #[test]
    fn fractional_scale_preserves_original_texel_boundary_on_both_axes() {
        let dim = 8usize;
        let tile: Vec<f32> = (0..dim * dim).map(|i| ((i / dim + i % dim) % 2) as f32).collect();
        let base = [1.0; 64];
        let mut out = [0.0; 64];
        let scale = 1.2_f32;
        composite_dual_brush_f32(&base, &tile, 8, 8, 8, 0, 1.0, scale, &mut out).unwrap();
        for y in 0..dim {
            for x in 0..dim {
                let tx = ((x as f64) / f64::from(scale)).floor() as usize % dim;
                let ty = ((y as f64) / f64::from(scale)).floor() as usize % dim;
                assert_eq!(out[y * dim + x], tile[ty * dim + tx]);
            }
        }
    }
}
