//! 2.5D 실물 질감 물리 셰이딩(`applyStudioTactilePhysicalReliefToRgba`) 단일 패스 SIMD128 커널.
//!
//! - 전체 `#![forbid(unsafe_code)]`, `#![no_std]` 호환, 힙 할당 0회(호출자 제공 `2 * w * h` `f32` 스크래치 재사용).
//! - 4종 프로파일(`impasto-oil`, `wet-bristle-ink`, `watercolor-granulation`, `dry-contact-tooth`),
//!   21종 `PaperGrainKind` 전체(18개 물리 계수 그룹), 5종 메탈릭 포일(`none`, `gold`, `silver`, `emerald`, `rose-gold`) 지원.
//! - `paper_seed: i32`를 정수 인자로 받아 `wrapping_mul(1_442_695_041)`로 JS `Math.imul`과 비트 단위 일치시킨다.

#![forbid(unsafe_code)]

use crate::FastKernelError;

const DETILE_RATIO: f64 = 0.618_033_988_749_895;
const COS_A: f64 = 0.965_925_826_289_068_3; // cos(0.2617993877991494)
const SIN_A: f64 = 0.258_819_045_102_520_74;
const COS_B: f64 = 0.798_635_112_734_207_2; // cos(0.6457725)
const SIN_B: f64 = 0.601_815_616_869_519_5;
const FIBRE_C0: f64 = 0.951_056_516_295_153_5; // cos(18°)
const FIBRE_S0: f64 = 0.309_016_994_374_947_4;
const FIBRE_C1: f64 = 0.798_635_510_047_292_8; // cos(-37°)
const FIBRE_S1: f64 = -0.601_815_023_152_048_3;
const FIBRE_C2: f64 = 0.438_371_146_789_077_4; // cos(64°)
const FIBRE_S2: f64 = 0.898_794_046_299_167;
const INV_SQRT2: f64 = core::f64::consts::FRAC_1_SQRT_2;
const WARM_KEY_G: f32 = 246.0 / 255.0;
const WARM_KEY_B: f32 = 229.0 / 255.0;
const SEED_MULT: i32 = 1_442_695_041;
const INV_U32_MAX: f32 = 1.0 / 4_294_967_295.0;

#[derive(Clone, Copy)]
pub struct TactileReliefParams {
    pub width: u32,
    pub height: u32,
    pub profile_id: u32,
    pub mode_id: u32,
    pub paper_kind_id: u32,
    pub paper_seed: i32,
    pub metallic_id: u32,
    pub world_origin_x: f64,
    pub world_origin_y: f64,
    pub inv_scale: f64,
    pub light_azimuth_deg: f32,
    pub light_elevation_deg: f32,
    pub inner_x: u32,
    pub inner_y: u32,
    pub inner_w: u32,
    pub inner_h: u32,
}

#[inline(always)]
fn clamp01(v: f32) -> f32 {
    if v.is_finite() && v > 0.0 {
        if v < 1.0 { v } else { 1.0 }
    } else {
        0.0
    }
}

#[inline(always)]
fn clamp_byte(v: f32) -> u8 {
    // Rust saturating cast maps NaN/<=0 -> 0, >=255 -> 255.
    (v + 0.5) as u8
}

#[inline(always)]
fn floor_f64(x: f64) -> f64 {
    let i = x as i64;
    let f = i as f64;
    if f > x { f - 1.0 } else { f }
}

#[inline(never)]
fn cos_f64_reduced(rad: f64) -> f32 {
    let tau = core::f64::consts::TAU;
    let rem = rad - floor_f64(rad / tau) * tau;
    crate::sin_cos_f32(rem as f32).1
}

/// 소형 `#![no_std]` `pow(x, e)` (단위 구간 `[0, 1]` 및 `e > 0`, 오차 `< 1e-6`).
#[inline(never)]
fn pow_unit_f32(x: f32, e: f32) -> f32 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    // x = m * 2^exp with m in [sqrt(0.5), sqrt(2)]
    let bits = x.to_bits();
    let mut exp = ((bits >> 23) as i32) - 127;
    let mut m = f32::from_bits((bits & 0x007f_ffff) | 0x3f80_0000);
    if m > core::f32::consts::SQRT_2 {
        m *= 0.5;
        exp += 1;
    }
    let t = (m - 1.0) / (m + 1.0);
    let t2 = t * t;
    let ln_m = 2.0 * t * (1.0 + t2 * (1.0 / 3.0 + t2 * (1.0 / 5.0 + t2 * (1.0 / 7.0 + t2 * (1.0 / 9.0)))));
    let y = e * (ln_m + (exp as f32) * core::f32::consts::LN_2);
    if y >= 0.0 {
        1.0
    } else {
        crate::extra_kernels::exp_neg_f32(-y)
    }
}

#[inline(always)]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    if edge1 <= edge0 {
        return if x >= edge1 { 1.0 } else { 0.0 };
    }
    let t = clamp01((x - edge0) / (edge1 - edge0));
    t * t * (3.0 - 2.0 * t)
}

#[cfg(not(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
)))]
#[inline(always)]
fn mix_corner_u32(v: i32) -> f32 {
    let m = (v ^ ((v as u32) >> 13) as i32).wrapping_mul(1_274_126_177);
    let u = ((m ^ ((m as u32) >> 16) as i32) as u32) as f32;
    u * INV_U32_MAX
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
#[inline(never)]
fn hash_noise_2d(x: f64, y: f64, seed_term: i32) -> f32 {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32::*;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64::*;

    let ix_f = floor_f64(x);
    let iy_f = floor_f64(y);
    let (ix, iy) = (ix_f as i32, iy_f as i32);
    let fx = (x - ix_f) as f32;
    let fy = (y - iy_f) as f32;
    let ux = fx * fx * (3.0 - 2.0 * fx);
    let uy = fy * fy * (3.0 - 2.0 * fy);
    let hx0 = ix.wrapping_mul(374_761_393);
    let hx1 = ix.wrapping_add(1).wrapping_mul(374_761_393);
    let hy0 = iy.wrapping_mul(668_265_263) ^ seed_term;
    let hy1 = iy.wrapping_add(1).wrapping_mul(668_265_263) ^ seed_term;
    let v = i32x4(hx0 ^ hy0, hx1 ^ hy0, hx0 ^ hy1, hx1 ^ hy1);
    let h1 = i32x4_mul(v128_xor(v, u32x4_shr(v, 13)), i32x4_splat(1_274_126_177));
    let h2 = v128_xor(h1, u32x4_shr(h1, 16));
    let norm = f32x4_mul(f32x4_convert_u32x4(h2), f32x4_splat(INV_U32_MAX));
    let a = f32x4_extract_lane::<0>(norm);
    let b = f32x4_extract_lane::<1>(norm);
    let c = f32x4_extract_lane::<2>(norm);
    let d = f32x4_extract_lane::<3>(norm);
    a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

#[cfg(not(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
)))]
#[inline(never)]
fn hash_noise_2d(x: f64, y: f64, seed_term: i32) -> f32 {
    let ix_f = floor_f64(x);
    let iy_f = floor_f64(y);
    let (ix, iy) = (ix_f as i32, iy_f as i32);
    let fx = (x - ix_f) as f32;
    let fy = (y - iy_f) as f32;
    let ux = fx * fx * (3.0 - 2.0 * fx);
    let uy = fy * fy * (3.0 - 2.0 * fy);
    let hx0 = ix.wrapping_mul(374_761_393);
    let hx1 = ix.wrapping_add(1).wrapping_mul(374_761_393);
    let hy0 = iy.wrapping_mul(668_265_263) ^ seed_term;
    let hy1 = iy.wrapping_add(1).wrapping_mul(668_265_263) ^ seed_term;
    let a = mix_corner_u32(hx0 ^ hy0);
    let b = mix_corner_u32(hx1 ^ hy0);
    let c = mix_corner_u32(hx0 ^ hy1);
    let d = mix_corner_u32(hx1 ^ hy1);
    a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

#[inline(never)]
fn sample_paper_tooth(wx: f64, wy: f64, kind_id: u32, sc: i32, sf: i32, sm: i32) -> f32 {
    match kind_id {
        0..=4 => {
            let (fa, amp) = match kind_id {
                0 => (0.96_f64, 0.16_f32), // marker-pad
                1 => (0.84, 0.24),        // bristol
                2 => (0.72, 0.30),        // manga-paper
                3 => (0.58, 0.36),        // vellum
                _ => (0.58, 0.40),        // hot-press
            };
            let fine = hash_noise_2d((wx * COS_A - wy * SIN_A) * fa, (wx * SIN_A + wy * COS_A) * fa, sf);
            let micro = hash_noise_2d(wx * fa * 1.72 - 3.7, wy * fa * 1.72 + 11.2, sm);
            clamp01(0.5 + (fine * 0.44 + micro * 0.56 - 0.5) * amp)
        }
        5..=7 => {
            let (f, gain) = match kind_id {
                5 => (0.13_f64, 1.48_f32), // charcoal
                6 => (0.145, 1.38),        // rough
                _ => (0.18, 1.24),         // pastel-board
            };
            let f2 = f / DETILE_RATIO;
            let c = hash_noise_2d((wx * COS_A - wy * SIN_A) * f, (wx * SIN_A + wy * COS_A) * f, sc);
            let m = hash_noise_2d((wx * COS_B - wy * SIN_B) * f2 + 19.3, (wx * SIN_B + wy * COS_B) * f2 - 7.1, sf);
            let hi = hash_noise_2d(wx * 0.52 - 3.7, wy * 0.52 + 11.2, sm);
            let base = pow_unit_f32(clamp01(c * 0.56 + m * 0.3 + hi * 0.14), 1.15);
            clamp01(0.5 + (base - 0.47) * gain)
        }
        8 | 9 => {
            let pitch = if kind_id == 8 { 5.5_f64 } else { 8.2_f64 }; // linen-canvas | canvas
            let gx = wx / pitch + f64::from(hash_noise_2d(wx * 0.09, wy * 0.09, sf) - 0.5) * 0.14;
            let gy = wy / pitch + f64::from(hash_noise_2d(wx * 0.09 + 7.3, wy * 0.09 - 4.1, sm) - 0.5) * 0.14;
            let ixf = floor_f64(gx);
            let iyf = floor_f64(gy);
            let (ix, iy) = (ixf as i32, iyf as i32);
            let lu = (gx - ixf) as f32;
            let lv = (gy - iyf) as f32;
            let over = ((ix.wrapping_add(iy)) & 1) == 0;
            let du = (lu - 0.5).abs() * 2.22;
            let dv = (lv - 0.5).abs() * 2.22;
            let cw = if du >= 1.0 { 0.0 } else { pow_unit_f32(1.0 - du * du, 0.65) };
            let cf = if dv >= 1.0 { 0.0 } else { pow_unit_f32(1.0 - dv * dv, 0.65) };
            let slv = crate::sin_cos_f32(core::f32::consts::PI * lv).0;
            let slu = crate::sin_cos_f32(core::f32::consts::PI * lu).0;
            let hw = cw * if over { 0.56 + 0.44 * slv } else { 0.18 + 0.24 * (1.0 - slv) };
            let hf = cf * if over { 0.18 + 0.24 * (1.0 - slu) } else { 0.56 + 0.44 * slu };
            let cover = cw.max(cf);
            clamp01(0.14 + hw.max(hf) * 0.78 - (1.0 - cover) * 0.22)
        }
        10..=12 => {
            let (freq, elong, lift) = match kind_id {
                10 => (0.54_f64, 0.11_f64, 0.48_f32), // rice-paper
                11 => (0.34, 0.16, 0.68),             // mulberry
                _ => (0.44, 0.13, 0.58),              // washi
            };
            let ridge = |n: f32| {
                let r = (1.0 - (n * 2.0 - 1.0).abs() * 2.15).max(0.0);
                r * r
            };
            let fe = freq * elong;
            let s0 = ridge(hash_noise_2d((wx * FIBRE_C0 - wy * FIBRE_S0) * fe, (wx * FIBRE_S0 + wy * FIBRE_C0) * freq, sc));
            let s1 = ridge(hash_noise_2d((wx * FIBRE_C1 - wy * FIBRE_S1) * fe + 11.4, (wx * FIBRE_S1 + wy * FIBRE_C1) * freq - 5.2, sf));
            let s2 = ridge(hash_noise_2d((wx * FIBRE_C2 - wy * FIBRE_S2) * fe - 8.7, (wx * FIBRE_S2 + wy * FIBRE_C2) * freq + 9.3, sm));
            let bed = hash_noise_2d(wx * 0.18, wy * 0.18, sc ^ 0x37);
            clamp01(0.24 + bed * 0.34 + (s0 * 0.4 + s1 * 0.33 + s2 * 0.27) * lift)
        }
        13 => {
            // sanded-pastel
            let grit_a = hash_noise_2d((wx * COS_A - wy * SIN_A) * 1.18, (wx * SIN_A + wy * COS_A) * 1.18, sf);
            let grit_b = hash_noise_2d((wx * COS_B - wy * SIN_B) * 1.94 + 5.1, (wx * SIN_B + wy * COS_B) * 1.94 - 9.2, sm);
            let plate = hash_noise_2d(wx * 0.22, wy * 0.22, sc);
            let sharp = pow_unit_f32(clamp01(grit_a * 0.58 + grit_b * 0.42), 1.32);
            clamp01(0.18 + sharp * 0.78 + (plate - 0.5) * 0.14)
        }
        _ => {
            let f_mul = match kind_id {
                14 => 0.88_f64, // cotton-rag
                15 => 1.38,     // newsprint
                16 => 1.12,     // kraft
                _ => 1.0,       // cold-press | watercolor-block | toned-tan | toned-gray
            };
            let f_a = 0.24 * f_mul;
            let f_b = (0.24 / DETILE_RATIO) * f_mul;
            let coarse = hash_noise_2d((wx * COS_A - wy * SIN_A) * f_a, (wx * SIN_A + wy * COS_A) * f_a, sc);
            let fine = hash_noise_2d((wx * COS_B - wy * SIN_B) * f_b + 19.3, (wx * SIN_B + wy * COS_B) * f_b - 7.1, sf);
            let micro = hash_noise_2d(wx * 0.78 * f_mul - 3.7, wy * 0.78 * f_mul + 11.2, sm);
            clamp01(coarse * 0.54 + fine * 0.31 + micro * 0.15)
        }
    }
}

#[inline(always)]
fn metallic_foil_preset(id: u32) -> Option<([f32; 3], [f32; 3], f32)> {
    match id {
        1 => Some(([0.98, 0.79, 0.27], [1.0, 0.91, 0.56], 0.85)), // gold
        2 => Some(([0.93, 0.94, 0.96], [0.88, 0.95, 1.0], 0.90)), // silver
        3 => Some(([0.22, 0.78, 0.56], [0.58, 1.0, 0.82], 0.78)), // emerald
        4 => Some(([0.94, 0.68, 0.62], [1.0, 0.84, 0.78], 0.82)), // rose-gold
        _ => None,
    }
}

#[inline(always)]
fn write_chromatic_impasto(px: &mut [u8; 4], shift: i32) {
    if shift == 0 {
        return;
    }
    let (r0, g0, b0) = (f32::from(px[0]), f32::from(px[1]), f32::from(px[2]));
    if shift > 0 {
        let sf = shift as f32;
        let pb = (sf / 255.0) * 0.65;
        let lift = sf * 0.72;
        px[0] = clamp_byte(r0 * (1.0 + pb) + lift);
        px[1] = clamp_byte(g0 * (1.0 + pb * WARM_KEY_G) + lift * WARM_KEY_G);
        px[2] = clamp_byte(b0 * (1.0 + pb * WARM_KEY_B) + lift * WARM_KEY_B);
    } else {
        let d = ((-shift as f32) / 135.0).min(0.88);
        px[0] = clamp_byte(r0 * (1.0 - d * 0.76));
        px[1] = clamp_byte(g0 * (1.0 - d * 0.66));
        px[2] = clamp_byte(b0 * (1.0 - d * 0.5));
    }
}

/// RGBA 버퍼에 단일 패스로 2.5D 실물 질감(4종 프로파일 + 21종 종이 + 메탈릭 포일)을 제자리 합성한다.
pub fn apply_tactile_relief_rgba_inplace(
    rgba: &mut [u8],
    scratch_f32: &mut [f32],
    params: TactileReliefParams,
) -> Result<usize, FastKernelError> {
    if params.profile_id == 0 {
        return Ok(0);
    }
    if params.profile_id > 4 || params.mode_id > 1 {
        return Err(FastKernelError::InvalidParameter);
    }
    let (w, h) = (params.width as usize, params.height as usize);
    if w < 3 || h < 3 {
        return Ok(0);
    }
    let total = w.checked_mul(h).ok_or(FastKernelError::InvalidDimensions)?;
    let byte_len = total.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
    let scratch_min = total.checked_mul(2).ok_or(FastKernelError::InvalidDimensions)?;
    if rgba.len() < byte_len || scratch_f32.len() < scratch_min {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !params.world_origin_x.is_finite()
        || !params.world_origin_y.is_finite()
        || !params.inv_scale.is_finite()
        || !params.light_azimuth_deg.is_finite()
        || !params.light_elevation_deg.is_finite()
    {
        return Err(FastKernelError::InvalidParameter);
    }

    let (field_a, tail) = scratch_f32.split_at_mut(total);
    let field_b = &mut tail[..total];
    let (pixels, _) = rgba[..byte_len].as_chunks_mut::<4>();
    let sc = params.paper_seed.wrapping_mul(SEED_MULT);
    let sf = (params.paper_seed ^ 0x51a7).wrapping_mul(SEED_MULT);
    let sm = (params.paper_seed ^ 0x9e37).wrapping_mul(SEED_MULT);
    let is_sobel = params.profile_id == 1 || params.profile_id == 2;
    let strength = if params.mode_id == 1 { 1.45_f32 } else { 1.0_f32 };
    let (mut touched, mut min_x, mut min_y, mut max_x, mut max_y) = (0usize, w, h, 0usize, 0usize);
    let mut any_hit = false;

    if is_sobel {
        // field_a = sf (alpha/luma proxy), field_b = hf (final height field)
        for y in 0..h {
            let row = y * w;
            for x in 0..w {
                let idx = row + x;
                let px = pixels[idx];
                if px[3] == 0 {
                    field_a[idx] = 0.0;
                    field_b[idx] = 0.0;
                    continue;
                }
                touched += 1;
                if !any_hit {
                    any_hit = true;
                    min_x = x; max_x = x; min_y = y; max_y = y;
                } else {
                    min_x = min_x.min(x); max_x = max_x.max(x);
                    min_y = min_y.min(y); max_y = max_y.max(y);
                }
                let a_norm = f32::from(px[3]) * (1.0 / 255.0);
                let luma = (0.299 * f32::from(px[0]) + 0.587 * f32::from(px[1]) + 0.114 * f32::from(px[2])) * (1.0 / 255.0);
                field_a[idx] = a_norm * (0.76 + 0.24 * luma);
            }
        }
        if touched == 0 {
            return Ok(0);
        }
        let (ridge_freq, a_w, g_w, t_w) = if params.profile_id == 1 {
            (1.35_f64, 0.72_f32, 0.18_f32, 0.14_f32)
        } else {
            (1.65_f64, 0.80_f32, 0.14_f32, 0.06_f32)
        };
        let (last_x, last_y) = (w - 1, h - 1);
        for y in min_y..=max_y {
            let wy = params.world_origin_y + (y as f64) * params.inv_scale;
            let row = y * w;
            let r_m1 = y.saturating_sub(1) * w;
            let r_p1 = (y + 1).min(last_y) * w;
            let r_m2 = y.saturating_sub(2) * w;
            let r_p2 = (y + 2).min(last_y) * w;
            for x in min_x..=max_x {
                let idx = row + x;
                let a = pixels[idx][3];
                if a == 0 {
                    continue;
                }
                let wx = params.world_origin_x + (x as f64) * params.inv_scale;
                let a_norm = f32::from(a) * (1.0 / 255.0);
                let x_m1 = x.saturating_sub(1);
                let x_p1 = (x + 1).min(last_x);
                let x_m2 = x.saturating_sub(2);
                let x_p2 = (x + 2).min(last_x);
                let gx1 = field_a[row + x_p1] - field_a[row + x_m1];
                let gy1 = field_a[r_p1 + x] - field_a[r_m1 + x];
                let gx2 = field_a[row + x_p2] - field_a[row + x_m2];
                let gy2 = field_a[r_p2 + x] - field_a[r_m2 + x];
                let jxx = gx1 * gx1 + 0.55 * gx2 * gx2;
                let jxy = gx1 * gy1 + 0.55 * gx2 * gy2;
                let jyy = gy1 * gy1 + 0.55 * gy2 * gy2;
                let trace = jxx + jyy;
                let d_diag = jxx - jyy;
                let t_xy = 2.0 * jxy;
                let aniso_mag = crate::fast_sqrt_f32(d_diag * d_diag + t_xy * t_xy);
                let mut ridge = 0.5_f32;
                if aniso_mag > 1e-6 {
                    let aniso = aniso_mag / (trace + 1e-6);
                    let u = d_diag / aniso_mag;
                    let v = t_xy / aniso_mag;
                    let mut wave = 0.0_f32;
                    let wave_dir = |coord: f64| {
                        let p = coord * ridge_freq;
                        0.72 * cos_f64_reduced(p) + 0.28 * cos_f64_reduced(p * 2.07)
                    };
                    if u > 0.0 { wave += (u * u) * wave_dir(wx); }
                    else if u < 0.0 { wave += (u * u) * wave_dir(wy); }
                    if v > 0.0 { wave += (v * v) * wave_dir((wx + wy) * INV_SQRT2); }
                    else if v < 0.0 { wave += (v * v) * wave_dir((wx - wy) * INV_SQRT2); }
                    let s_scale = (crate::fast_sqrt_f32(trace) * 6.0).min(1.0) * (0.35 + 0.65 * aniso);
                    ridge = 0.5 + 0.5 * wave * s_scale;
                }
                let tooth = sample_paper_tooth(wx, wy, params.paper_kind_id, sc, sf, sm);
                field_b[idx] = a_norm * a_w + ridge * a_norm * g_w + tooth * a_norm * t_w;
            }
        }
    } else {
        // field_a = alphaField, field_b = toothField
        for y in 0..h {
            let wy = params.world_origin_y + (y as f64) * params.inv_scale;
            let row = y * w;
            for x in 0..w {
                let idx = row + x;
                let a = pixels[idx][3];
                if a == 0 {
                    field_a[idx] = 0.0;
                    field_b[idx] = 0.0;
                    continue;
                }
                touched += 1;
                if !any_hit {
                    any_hit = true;
                    min_x = x; max_x = x; min_y = y; max_y = y;
                } else {
                    min_x = min_x.min(x); max_x = max_x.max(x);
                    min_y = min_y.min(y); max_y = max_y.max(y);
                }
                field_a[idx] = f32::from(a) * (1.0 / 255.0);
                let wx = params.world_origin_x + (x as f64) * params.inv_scale;
                field_b[idx] = sample_paper_tooth(wx, wy, params.paper_kind_id, sc, sf, sm);
            }
        }
        if touched == 0 {
            return Ok(0);
        }
    }

    let req_x0 = (params.inner_x as usize).min(w);
    let req_y0 = (params.inner_y as usize).min(h);
    let req_x1 = req_x0.saturating_add(params.inner_w as usize).min(w);
    let req_y1 = req_y0.saturating_add(params.inner_h as usize).min(h);
    let margin = usize::from(is_sobel);
    let x0 = req_x0.max(min_x.saturating_sub(margin));
    let y0 = req_y0.max(min_y.saturating_sub(margin));
    let x1 = req_x1.min((max_x + 1 + margin).min(w));
    let y1 = req_y1.min((max_y + 1 + margin).min(h));
    if x0 >= x1 || y0 >= y1 {
        return Ok(touched);
    }

    let (last_x, last_y) = (w - 1, h - 1);
    if is_sobel {
        let (relief_depth, spec_strength, shadow_strength) = match (params.profile_id, params.mode_id) {
            (1, 1) => (1.35_f32, 0.85_f32, 0.92_f32),
            (1, _) => (0.95, 0.68, 0.78),
            (_, 1) => (0.72, 0.44, 0.62),
            _ => (0.48, 0.28, 0.48),
        };
        let deg2rad = core::f32::consts::PI / 180.0;
        let (sin_az, cos_az) = crate::sin_cos_f32(params.light_azimuth_deg * deg2rad);
        let (sin_el, cos_el) = crate::sin_cos_f32(params.light_elevation_deg.clamp(12.0, 82.0) * deg2rad);
        let (lx, ly, lz) = (cos_el * cos_az, cos_el * sin_az, sin_el);
        let h_len = crate::fast_sqrt_f32(lx * lx + ly * ly + (lz + 1.0) * (lz + 1.0));
        let (hx, hy, hz) = (lx / h_len, ly / h_len, (lz + 1.0) / h_len);
        let relief_scale = 2.6 * relief_depth;
        let foil_opt = metallic_foil_preset(params.metallic_id);

        for y in y0..y1 {
            let row = y * w;
            let row_m1 = y.saturating_sub(1) * w;
            let row_p1 = (y + 1).min(last_y) * w;
            for x in x0..x1 {
                let idx = row + x;
                let px = &mut pixels[idx];
                if px[3] == 0 {
                    continue;
                }
                let center_h = field_b[idx];
                let xm1 = x.saturating_sub(1);
                let xp1 = (x + 1).min(last_x);
                let tl = field_b[row_m1 + xm1];
                let tc = field_b[row_m1 + x];
                let tr = field_b[row_m1 + xp1];
                let ml = field_b[row + xm1];
                let mr = field_b[row + xp1];
                let bl = field_b[row_p1 + xm1];
                let bc = field_b[row_p1 + x];
                let br = field_b[row_p1 + xp1];
                let gx = tr + 2.0 * mr + br - (tl + 2.0 * ml + bl);
                let gy = bl + 2.0 * bc + br - (tl + 2.0 * tc + tr);
                let slope_mag = crate::fast_sqrt_f32(gx * gx + gy * gy);
                if center_h > 0.002 || slope_mag > 0.002 {
                    let nx_raw = -gx * relief_scale;
                    let ny_raw = -gy * relief_scale;
                    let inv_n = 1.0 / crate::fast_sqrt_f32(nx_raw * nx_raw + ny_raw * ny_raw + 1.0);
                    let nx = nx_raw * inv_n;
                    let ny = ny_raw * inv_n;
                    let diff_delta = clamp01(nx * lx + ny * ly + inv_n * lz) - lz;
                    let ndoth = clamp01(nx * hx + ny * hy + inv_n * hz);
                    let n2 = ndoth * ndoth;
                    let n4 = n2 * n2;
                    let n8 = n4 * n4;
                    let spec = n8 * n8 * n4 * n2 * spec_strength * clamp01(slope_mag * 1.45) * clamp01(center_h * 1.35 + 0.15);
                    let diff_shift = if diff_delta >= 0.0 {
                        diff_delta * 68.0
                    } else {
                        diff_delta * 82.0 * shadow_strength
                    };
                    let shift = floor_f64(f64::from(diff_shift * relief_depth + spec * 104.0) + 0.5) as i32;
                    write_chromatic_impasto(px, shift);
                }
                if let Some((base_r, iri, sparkle)) = foil_opt {
                    let fgx = field_b[row + xp1] - field_b[row + xm1];
                    let fgy = field_b[row_p1 + x] - field_b[row_m1 + x];
                    let gxs = -fgx * 3.2;
                    let gys = -fgy * 3.2;
                    let inv_n = 1.0 / crate::fast_sqrt_f32(gxs * gxs + gys * gys + 1.0);
                    let ndoth = clamp01((gxs * hx + gys * hy + hz) * inv_n);
                    let n2 = ndoth * ndoth;
                    let n4 = n2 * n2;
                    let foil = n4 * n4 * n2 * (92.0 * sparkle);
                    px[0] = clamp_byte(f32::from(px[0]) * (0.72 + 0.38 * base_r[0]) + foil * iri[0]);
                    px[1] = clamp_byte(f32::from(px[1]) * (0.72 + 0.38 * base_r[1]) + foil * iri[1]);
                    px[2] = clamp_byte(f32::from(px[2]) * (0.72 + 0.38 * base_r[2]) + foil * iri[2]);
                }
            }
        }
    } else if params.profile_id == 3 {
        let (br_rgb, vl_rgb, br_a, vl_a) = (0.28 * strength, 0.15 * strength, 0.18 * strength, 0.08 * strength);
        for y in y0..y1 {
            let row = y * w;
            let row_m1 = y.saturating_sub(1) * w;
            let row_p1 = (y + 1).min(last_y) * w;
            for x in x0..x1 {
                let idx = row + x;
                let a_norm = field_a[idx];
                if a_norm <= 0.015 {
                    continue;
                }
                let dax = field_a[row + (x + 1).min(last_x)] - field_a[row + x.saturating_sub(1)];
                let day = field_a[row_p1 + x] - field_a[row_m1 + x];
                let backrun = clamp01(crate::fast_sqrt_f32(dax * dax + day * day) * 2.1) * smoothstep(0.06, 0.72, a_norm);
                let valley_bias = (0.5 - field_b[idx]) * 2.0;
                let mul = 1.0 - backrun * br_rgb - valley_bias * vl_rgb;
                let px = &mut pixels[idx];
                px[0] = clamp_byte(f32::from(px[0]) * mul);
                px[1] = clamp_byte(f32::from(px[1]) * mul);
                px[2] = clamp_byte(f32::from(px[2]) * mul);
                px[3] = clamp_byte(f32::from(px[3]) * (1.0 + backrun * br_a + valley_bias * vl_a));
            }
        }
    } else {
        let (sheen_s, valley_s, lift_s) = (22.0 * strength, 0.36 * strength, 0.22 * strength);
        for y in y0..y1 {
            let row = y * w;
            let row_m1 = y.saturating_sub(1) * w;
            let row_p1 = (y + 1).min(last_y) * w;
            for x in x0..x1 {
                let idx = row + x;
                let a_norm = field_a[idx];
                if a_norm <= 0.015 {
                    continue;
                }
                let tooth = field_b[idx];
                let slope = field_b[row + (x + 1).min(last_x)] - field_b[row + x.saturating_sub(1)]
                    + (field_b[row_p1 + x] - field_b[row_m1 + x]);
                let sheen = clamp01(-slope * 1.4) * sheen_s * smoothstep(0.12, 0.75, a_norm);
                let peak_mul = 1.0 + (tooth - 0.5) * lift_s;
                let valley_cut = (1.0 - a_norm * 0.72) * (1.0 - tooth) * valley_s;
                let px = &mut pixels[idx];
                px[0] = clamp_byte(f32::from(px[0]) * peak_mul + sheen);
                px[1] = clamp_byte(f32::from(px[1]) * peak_mul + sheen);
                px[2] = clamp_byte(f32::from(px[2]) * peak_mul + sheen);
                px[3] = clamp_byte(f32::from(px[3]) * clamp01(1.0 - valley_cut));
            }
        }
    }

    Ok(touched)
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    #[test]
    fn validates_params_and_runs_all_profiles_and_paper_groups() {
        let (w, h) = (24usize, 24usize);
        let mut base = vec![0u8; w * h * 4];
        for y in 4..20 {
            for x in 4..20 {
                let o = (y * w + x) * 4;
                base[o] = 160;
                base[o + 1] = 110;
                base[o + 2] = 75;
                base[o + 3] = 200;
            }
        }
        let mut scratch = vec![0.0_f32; w * h * 2];
        for profile_id in 1..=4 {
            for paper_kind_id in [0, 6, 8, 12, 13, 17] {
                let mut buf = base.clone();
                let touched = apply_tactile_relief_rgba_inplace(
                    &mut buf,
                    &mut scratch,
                    TactileReliefParams {
                        width: w as u32,
                        height: h as u32,
                        profile_id,
                        mode_id: 1,
                        paper_kind_id,
                        paper_seed: 17,
                        metallic_id: if profile_id == 1 { 1 } else { 0 },
                        world_origin_x: 10_000.0,
                        world_origin_y: 4_000.0,
                        inv_scale: 1.0,
                        light_azimuth_deg: -137.0,
                        light_elevation_deg: 35.0,
                        inner_x: 0,
                        inner_y: 0,
                        inner_w: w as u32,
                        inner_h: h as u32,
                    },
                )
                .unwrap();
                assert_eq!(touched, 256);
                assert_ne!(buf, base);
            }
        }
    }
}
