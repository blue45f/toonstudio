//! 스머지(문지르기·핑거페인팅) 안전 Rust 커널 (`smudge.ts` / `smudge-ground.ts` / `smudge-path.ts` 동치).
//!
//! - 1/256 서브-LSB 잔차(`SmudgeRestTiles`, 64×64 지연 할당 `i8` 페이지)
//! - 2-tap 평균 `smudge-ground` (`near` + `far` + `behind`, `comesStraight` + `halfShift` 2의 거듭제곱 배가)
//! - `amount > 0.5` 시 `stuck = (2 * amount - 1)^2` 끌기 항 (스칼라·SIMD128 공통)
//! - `nearestPixel(v) = floor(v + 0.5 + 1e-6)`, `smudgeStride`, `smudgeFingerMix`, 불투명 단색 조기 건너뛰기

use crate::scratch_arena::with_kernel_scratch_result;
use crate::{checked_rgba_len, DrawingCoreError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32 as wasm_simd;
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64 as wasm_simd;

mod ground;

use ground::{
    clamp01, comes_straight, exactly_f64, nearest_pixel, quantize_rest_f64, resample_smudge_dabs,
    smudge_finger_mix, smudge_stride, take_smudge_ground, GroundOffsets, SmudgeRestTiles,
    SMUDGE_GROUND_OPAQUE, SMUDGE_GROUND_SCALE, SMUDGE_GROUND_SHARE,
};

const SMUDGE_LEAST_AMOUNT: f64 = 1.0 / 512.0;
const SMUDGE_MAX_RADIUS_PX: f64 = 256.0;
const SMUDGE_MAX_GROUND_CELLS: usize = 4 * 1024 * 1024;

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
fn smudge_brush_weight_f64(
    dx: f64,
    dy: f64,
    r_sq: f64,
    inv_r: f64,
    core_ratio: Option<(f64, f64)>,
) -> f64 {
    let dist2 = dx * dx + dy * dy;
    if dist2 >= r_sq {
        return 0.0;
    }
    let norm = dist2.sqrt() * inv_r;
    match core_ratio {
        None => {
            let t = 1.0 - norm;
            t * t
        }
        Some((core, inv_span)) => {
            if norm <= core {
                1.0
            } else {
                let u = 1.0 - (norm - core) * inv_span;
                u * u
            }
        }
    }
}

struct SmudgeDabState<'a> {
    held: &'a [u8],
    red_blue: &'a [u32],
    green_alpha: &'a [u32],
    ground: GroundOffsets,
    curr_x: f64,
    curr_y: f64,
    r_sq: f64,
    inv_r: f64,
    core_ratio: Option<(f64, f64)>,
    strength: f64,
    finger_mix: f64,
    finger_rgb: [f64; 3],
    finger_a: f64,
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
fn smudge_blend_row_simd128(
    rgba_row: &mut [u8],
    rest: &mut SmudgeRestTiles,
    st: &SmudgeDabState<'_>,
    dest_y: usize,
    x_start: usize,
    x_end: usize,
) -> usize {
    use wasm_simd::*;
    let zero = f32x4_splat(0.0);
    let half = f32x4_splat(0.5);
    let one = f32x4_splat(1.0);
    let two = f32x4_splat(2.0);
    let c255 = f32x4_splat(255.0);
    let c256 = f32x4_splat(256.0);
    let inv255 = f32x4_splat(1.0 / 255.0);
    let inv256 = f32x4_splat(1.0 / 256.0);
    let g_share = f32x4_splat(SMUDGE_GROUND_SHARE as f32);
    let g_half_share = f32x4_splat((SMUDGE_GROUND_SHARE * 0.5) as f32);
    let r_sq_v = f32x4_splat(st.r_sq as f32);
    let inv_r_v = f32x4_splat(st.inv_r as f32);
    let dy = (dest_y as f64 - st.curr_y) as f32;
    let dy2_v = f32x4_splat(dy * dy);
    let str_v = f32x4_splat(st.strength as f32);
    let least_v = f32x4_splat(SMUDGE_LEAST_AMOUNT as f32);
    let offs = f32x4(0.0, 1.0, 2.0, 3.0);
    let row_base = ((dest_y as i64 - st.ground.top) as usize) * st.ground.across;
    let left_i = st.ground.left as isize;
    let plain = st.finger_mix <= 0.0;
    let fx_v = f32x4_splat((st.finger_rgb[0] * st.finger_a) as f32);
    let fy_v = f32x4_splat((st.finger_rgb[1] * st.finger_a) as f32);
    let fz_v = f32x4_splat((st.finger_rgb[2] * st.finger_a) as f32);
    let fa_v = f32x4_splat(st.finger_a as f32);
    let fmix_v = f32x4_splat(st.finger_mix as f32);

    let mut x = x_start;
    while x + 4 <= x_end {
        let mut at = [0usize; 4];
        let mut near_rb = [0u32; 4];
        let mut near_ga = [0u32; 4];
        let mut far_rb = [0u32; 4];
        let mut far_ga = [0u32; 4];
        let mut skip_mask = 0u32;
        let mut all_opaque_plain = plain;
        for k in 0..4 {
            let a_idx = row_base + ((x + k) as isize - left_i) as usize;
            at[k] = a_idx;
            let ni = (a_idx as isize + st.ground.near) as usize;
            let fi = (a_idx as isize + st.ground.far) as usize;
            let nrb = st.red_blue[ni];
            let nga = st.green_alpha[ni];
            let frb = st.red_blue[fi];
            let fga = st.green_alpha[fi];
            near_rb[k] = nrb;
            near_ga[k] = nga;
            far_rb[k] = frb;
            far_ga[k] = fga;
            let h_off = a_idx * 4;
            let own = u32::from_le_bytes([
                st.held[h_off],
                st.held[h_off + 1],
                st.held[h_off + 2],
                st.held[h_off + 3],
            ]);
            if plain
                && nrb == frb
                && nga == fga
                && nrb == (own & 0x00ff_00ff) * SMUDGE_GROUND_SCALE
                && nga == ((own >> 8) & 0x00ff_00ff) * SMUDGE_GROUND_SCALE
                && own >= 0xff00_0000
            {
                skip_mask |= 1 << k;
            } else if all_opaque_plain
                && (own < 0xff00_0000
                    || (nga >> 16) != SMUDGE_GROUND_OPAQUE
                    || (fga >> 16) != SMUDGE_GROUND_OPAQUE)
            {
                all_opaque_plain = false;
            }
        }
        if skip_mask == 0xF {
            x += 4;
            continue;
        }
        let dx = f32x4_add(f32x4_splat((x as f64 - st.curr_x) as f32), offs);
        let d2 = f32x4_add(f32x4_mul(dx, dx), dy2_v);
        let inside = f32x4_lt(d2, r_sq_v);
        if !v128_any_true(inside) {
            x += 4;
            continue;
        }
        let norm = f32x4_mul(f32x4_sqrt(d2), inv_r_v);
        let w = match st.core_ratio {
            None => {
                let t = f32x4_sub(one, norm);
                f32x4_mul(t, t)
            }
            Some((core, inv_span)) => {
                let cv = f32x4_splat(core as f32);
                let u = f32x4_sub(
                    one,
                    f32x4_mul(f32x4_sub(norm, cv), f32x4_splat(inv_span as f32)),
                );
                v128_bitselect(one, f32x4_mul(u, u), f32x4_le(norm, cv))
            }
        };
        let amt = v128_and(f32x4_mul(str_v, w), inside);
        let active = f32x4_ge(amt, least_v);
        let act_bits = (i32x4_bitmask(active) as u32) & !skip_mask;
        if act_bits == 0 {
            x += 4;
            continue;
        }

        let gt_half = f32x4_gt(amt, half);
        let has_gt_half = v128_any_true(gt_half);
        let stuck_s = f32x4_sub(f32x4_mul(two, amt), one);
        let stuck = v128_and(f32x4_mul(stuck_s, stuck_s), gt_half);

        let mut behind_ok = true;
        let mut b_px = [[0u8; 4]; 4];
        if has_gt_half {
            for k in 0..4 {
                let b_idx = ((at[k] as isize + st.ground.behind) as usize) * 4;
                let s = &st.held[b_idx..b_idx + 4];
                b_px[k] = [s[0], s[1], s[2], s[3]];
                if all_opaque_plain && (act_bits & (1 << k)) != 0 && s[3] != 255 {
                    behind_ok = false;
                }
            }
        }

        let mut rem_in = [[0i8; 4]; 4];
        for k in 0..4 {
            if (act_bits & (1 << k)) != 0 {
                rem_in[k] = rest.read_rem4(x + k, dest_y);
            }
        }
        let px4 = &mut rgba_row[x * 4..x * 4 + 16];
        let own_ch = |ch: usize| -> v128 {
            let b = f32x4(
                f32::from(px4[ch]),
                f32::from(px4[4 + ch]),
                f32::from(px4[8 + ch]),
                f32::from(px4[12 + ch]),
            );
            let rm = f32x4(
                f32::from(rem_in[0][ch]),
                f32::from(rem_in[1][ch]),
                f32::from(rem_in[2][ch]),
                f32::from(rem_in[3][ch]),
            );
            f32x4_mul(f32x4_add(f32x4_mul(b, c256), rm), inv256)
        };
        let b_ch = |ch: usize| -> v128 {
            f32x4(
                f32::from(b_px[0][ch]),
                f32::from(b_px[1][ch]),
                f32::from(b_px[2][ch]),
                f32::from(b_px[3][ch]),
            )
        };
        let quantize = |val: v128| -> (v128, v128) {
            let vc = f32x4_pmin(f32x4_pmax(val, zero), c255);
            let fine = i32x4_trunc_sat_f32x4(f32x4_add(f32x4_mul(vc, c256), half));
            let whole = i32x4_shr(i32x4_add(fine, i32x4_splat(128)), 8);
            let rem = i32x4_sub(fine, i32x4_shl(whole, 8));
            (i32x4_max(i32x4_min(whole, i32x4_splat(255)), i32x4_splat(0)), rem)
        };
        let sum_pair = |a: &[u32; 4], b: &[u32; 4], shift: u32| -> v128 {
            f32x4(
                (((a[0] >> shift) & 0xffff) + ((b[0] >> shift) & 0xffff)) as f32,
                (((a[1] >> shift) & 0xffff) + ((b[1] >> shift) & 0xffff)) as f32,
                (((a[2] >> shift) & 0xffff) + ((b[2] >> shift) & 0xffff)) as f32,
                (((a[3] >> shift) & 0xffff) + ((b[3] >> shift) & 0xffff)) as f32,
            )
        };
        let avg_r = f32x4_mul(sum_pair(&near_rb, &far_rb, 0), g_half_share);
        let avg_g = f32x4_mul(sum_pair(&near_ga, &far_ga, 0), g_half_share);
        let avg_b = f32x4_mul(sum_pair(&near_rb, &far_rb, 16), g_half_share);
        let extract_i32x4 = |v: v128| -> [i32; 4] {
            [
                i32x4_extract_lane::<0>(v),
                i32x4_extract_lane::<1>(v),
                i32x4_extract_lane::<2>(v),
                i32x4_extract_lane::<3>(v),
            ]
        };

        if all_opaque_plain && behind_ok {
            let mut srcs = [avg_r, avg_g, avg_b];
            if has_gt_half {
                for (ch, src) in srcs.iter_mut().enumerate() {
                    *src = f32x4_add(*src, f32x4_mul(f32x4_sub(b_ch(ch), *src), stuck));
                }
            }
            let (wr, rr) = quantize({ let o = own_ch(0); f32x4_add(o, f32x4_mul(f32x4_sub(srcs[0], o), amt)) });
            let (wg, rg) = quantize({ let o = own_ch(1); f32x4_add(o, f32x4_mul(f32x4_sub(srcs[1], o), amt)) });
            let (wb, rb) = quantize({ let o = own_ch(2); f32x4_add(o, f32x4_mul(f32x4_sub(srcs[2], o), amt)) });
            let (wr, wg, wb) = (extract_i32x4(wr), extract_i32x4(wg), extract_i32x4(wb));
            let (rr, rg, rb) = (extract_i32x4(rr), extract_i32x4(rg), extract_i32x4(rb));
            for k in 0..4 {
                if (act_bits & (1 << k)) != 0 {
                    let o = k * 4;
                    px4[o] = wr[k] as u8;
                    px4[o + 1] = wg[k] as u8;
                    px4[o + 2] = wb[k] as u8;
                    rest.write_rem_rgb(x + k, dest_y, [rr[k] as i8, rg[k] as i8, rb[k] as i8]);
                }
            }
        } else {
            let (mut sr, mut sg, mut sb) = (avg_r, avg_g, avg_b);
            let mut sa = f32x4_mul(
                f32x4_mul(sum_pair(&near_ga, &far_ga, 16), f32x4_mul(g_share, half)),
                inv255,
            );
            if has_gt_half {
                let pa = f32x4_mul(b_ch(3), inv255);
                let pr = f32x4_mul(b_ch(0), pa);
                let pg = f32x4_mul(b_ch(1), pa);
                let pb = f32x4_mul(b_ch(2), pa);
                sr = f32x4_add(sr, f32x4_mul(f32x4_sub(pr, sr), stuck));
                sg = f32x4_add(sg, f32x4_mul(f32x4_sub(pg, sg), stuck));
                sb = f32x4_add(sb, f32x4_mul(f32x4_sub(pb, sb), stuck));
                sa = f32x4_add(sa, f32x4_mul(f32x4_sub(pa, sa), stuck));
            }
            if !plain {
                sr = f32x4_add(sr, f32x4_mul(f32x4_sub(fx_v, sr), fmix_v));
                sg = f32x4_add(sg, f32x4_mul(f32x4_sub(fy_v, sg), fmix_v));
                sb = f32x4_add(sb, f32x4_mul(f32x4_sub(fz_v, sb), fmix_v));
                sa = f32x4_add(sa, f32x4_mul(f32x4_sub(fa_v, sa), fmix_v));
            }
            let da = f32x4_mul(own_ch(3), inv255);
            let out_a = f32x4_add(da, f32x4_mul(f32x4_sub(sa, da), amt));
            let a_ok = f32x4_gt(out_a, zero);
            let ok_bits = i32x4_bitmask(a_ok) as u32;
            let inv_a = f32x4_div(one, v128_bitselect(out_a, one, a_ok));
            let dr = f32x4_mul(own_ch(0), da);
            let dg = f32x4_mul(own_ch(1), da);
            let db = f32x4_mul(own_ch(2), da);
            let (wr, rr) = quantize(f32x4_mul(f32x4_add(dr, f32x4_mul(f32x4_sub(sr, dr), amt)), inv_a));
            let (wg, rg) = quantize(f32x4_mul(f32x4_add(dg, f32x4_mul(f32x4_sub(sg, dg), amt)), inv_a));
            let (wb, rb) = quantize(f32x4_mul(f32x4_add(db, f32x4_mul(f32x4_sub(sb, db), amt)), inv_a));
            let (wa, ra) = quantize(f32x4_mul(out_a, c255));
            let (wr, wg, wb, wa) = (extract_i32x4(wr), extract_i32x4(wg), extract_i32x4(wb), extract_i32x4(wa));
            let (rr, rg, rb, ra) = (extract_i32x4(rr), extract_i32x4(rg), extract_i32x4(rb), extract_i32x4(ra));
            for k in 0..4 {
                if (act_bits & (1 << k)) != 0 {
                    let o = k * 4;
                    if (ok_bits & (1 << k)) != 0 {
                        px4[o] = wr[k] as u8;
                        px4[o + 1] = wg[k] as u8;
                        px4[o + 2] = wb[k] as u8;
                        px4[o + 3] = wa[k] as u8;
                        rest.write_rem_rgba(x + k, dest_y, [rr[k] as i8, rg[k] as i8, rb[k] as i8, ra[k] as i8]);
                    } else {
                        px4[o + 3] = wa[k] as u8;
                        let (ti, ta) = rest.tile_index_and_offset(x + k, dest_y);
                        rest.write_rem_ch(ti, ta + 3, ra[k] as i8);
                    }
                }
            }
        }
        x += 4;
    }
    x
}

fn smudge_blend_row_scalar(
    rgba_row: &mut [u8],
    rest: &mut SmudgeRestTiles,
    st: &SmudgeDabState<'_>,
    dest_y: usize,
    x_start: usize,
    x_end: usize,
) {
    let dy = dest_y as f64 - st.curr_y;
    let row_base = ((dest_y as i64 - st.ground.top) as usize) * st.ground.across;
    let left_i = st.ground.left as isize;
    let plain = st.finger_mix <= 0.0;

    for x in x_start..x_end {
        let at = row_base + (x as isize - left_i) as usize;
        let ni = (at as isize + st.ground.near) as usize;
        let fi = (at as isize + st.ground.far) as usize;
        let near_rb = st.red_blue[ni];
        let near_ga = st.green_alpha[ni];
        let far_rb = st.red_blue[fi];
        let far_ga = st.green_alpha[fi];
        let h_off = at * 4;
        let own = u32::from_le_bytes([
            st.held[h_off],
            st.held[h_off + 1],
            st.held[h_off + 2],
            st.held[h_off + 3],
        ]);
        if plain
            && near_rb == far_rb
            && near_ga == far_ga
            && near_rb == (own & 0x00ff_00ff) * SMUDGE_GROUND_SCALE
            && near_ga == ((own >> 8) & 0x00ff_00ff) * SMUDGE_GROUND_SCALE
            && own >= 0xff00_0000
        {
            continue;
        }
        let weight = smudge_brush_weight_f64(x as f64 - st.curr_x, dy, st.r_sq, st.inv_r, st.core_ratio);
        let amount = st.strength * weight;
        if amount < SMUDGE_LEAST_AMOUNT {
            continue;
        }

        let to = x * 4;
        let rem_in = rest.read_rem4(x, dest_y);
        let behind_off = ((at as isize + st.ground.behind) as usize) * 4;

        if plain
            && own >= 0xff00_0000
            && (near_ga >> 16) == SMUDGE_GROUND_OPAQUE
            && (far_ga >> 16) == SMUDGE_GROUND_OPAQUE
            && (amount <= 0.5 || st.held[behind_off + 3] == 255)
        {
            let stuck = if amount > 0.5 {
                let s = 2.0 * amount - 1.0;
                s * s
            } else {
                0.0
            };
            let r = (((near_rb & 0xffff) + (far_rb & 0xffff)) as f64) * SMUDGE_GROUND_SHARE * 0.5;
            let g = (((near_ga & 0xffff) + (far_ga & 0xffff)) as f64) * SMUDGE_GROUND_SHARE * 0.5;
            let b = (((near_rb >> 16) + (far_rb >> 16)) as f64) * SMUDGE_GROUND_SHARE * 0.5;
            let src = [
                r + (f64::from(st.held[behind_off]) - r) * stuck,
                g + (f64::from(st.held[behind_off + 1]) - g) * stuck,
                b + (f64::from(st.held[behind_off + 2]) - b) * stuck,
            ];
            let mut rem_out = [0i8; 3];
            for c in 0..3 {
                let own_c = exactly_f64(rgba_row[to + c], rem_in[c]);
                let (w, rm) = quantize_rest_f64(own_c + (src[c] - own_c) * amount);
                rgba_row[to + c] = w;
                rem_out[c] = rm;
            }
            rest.write_rem_rgb(x, dest_y, rem_out);
            continue;
        }

        let near_r = ((near_rb & 0xffff) as f64) * SMUDGE_GROUND_SHARE;
        let near_g = ((near_ga & 0xffff) as f64) * SMUDGE_GROUND_SHARE;
        let near_b = ((near_rb >> 16) as f64) * SMUDGE_GROUND_SHARE;
        let far_r = ((far_rb & 0xffff) as f64) * SMUDGE_GROUND_SHARE;
        let far_g = ((far_ga & 0xffff) as f64) * SMUDGE_GROUND_SHARE;
        let far_b = ((far_rb >> 16) as f64) * SMUDGE_GROUND_SHARE;
        let near_a = (((near_ga >> 16) as f64) * SMUDGE_GROUND_SHARE) / 255.0;
        let far_a = (((far_ga >> 16) as f64) * SMUDGE_GROUND_SHARE) / 255.0;
        let mut r = (near_r + far_r) * 0.5;
        let mut g = (near_g + far_g) * 0.5;
        let mut b = (near_b + far_b) * 0.5;
        let mut a = (near_a + far_a) * 0.5;
        if amount > 0.5 {
            let s = 2.0 * amount - 1.0;
            let stuck = s * s;
            let pa = f64::from(st.held[behind_off + 3]) / 255.0;
            r += (f64::from(st.held[behind_off]) * pa - r) * stuck;
            g += (f64::from(st.held[behind_off + 1]) * pa - g) * stuck;
            b += (f64::from(st.held[behind_off + 2]) * pa - b) * stuck;
            a += (pa - a) * stuck;
        }
        if !plain {
            r += (st.finger_rgb[0] * st.finger_a - r) * st.finger_mix;
            g += (st.finger_rgb[1] * st.finger_a - g) * st.finger_mix;
            b += (st.finger_rgb[2] * st.finger_a - b) * st.finger_mix;
            a += (st.finger_a - a) * st.finger_mix;
        }
        let dest_a = exactly_f64(rgba_row[to + 3], rem_in[3]) / 255.0;
        let out_a = dest_a + (a - dest_a) * amount;
        if out_a > 0.0 {
            let inv = 1.0 / out_a;
            let dr = exactly_f64(rgba_row[to], rem_in[0]) * dest_a;
            let dg = exactly_f64(rgba_row[to + 1], rem_in[1]) * dest_a;
            let db = exactly_f64(rgba_row[to + 2], rem_in[2]) * dest_a;
            let (wr, rr) = quantize_rest_f64((dr + (r - dr) * amount) * inv);
            let (wg, rg) = quantize_rest_f64((dg + (g - dg) * amount) * inv);
            let (wb, rb) = quantize_rest_f64((db + (b - db) * amount) * inv);
            let (wa, ra) = quantize_rest_f64(out_a * 255.0);
            rgba_row[to] = wr;
            rgba_row[to + 1] = wg;
            rgba_row[to + 2] = wb;
            rgba_row[to + 3] = wa;
            rest.write_rem_rgba(x, dest_y, [rr, rg, rb, ra]);
        } else {
            let (wa, ra) = quantize_rest_f64(out_a * 255.0);
            rgba_row[to + 3] = wa;
            let (ti, ta) = rest.tile_index_and_offset(x, dest_y);
            rest.write_rem_ch(ti, ta + 3, ra);
        }
    }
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
    let strength = f64::from(cfg.strength);
    if points_xy.len() < 2 || !strength.is_finite() || strength <= 0.0 {
        return Ok(0);
    }
    let raw_radius = f64::from(cfg.radius_px);
    if !raw_radius.is_finite() || raw_radius.abs() > SMUDGE_MAX_RADIUS_PX {
        return Err(DrawingCoreError::InvalidParameter { name: "radius_px" });
    }
    let safe_radius = raw_radius.max(1.0);
    let stride = smudge_stride(safe_radius);
    let dabs = resample_smudge_dabs(points_xy, stride)?;
    if dabs.len() < 2 {
        return Ok(0);
    }

    let r_sq = safe_radius * safe_radius;
    let inv_r = 1.0 / safe_radius;
    let reach = safe_radius.ceil() as i64;
    let core_ratio = if cfg.hardness.is_finite() && cfg.hardness >= 0.0 {
        let core = clamp01(f64::from(cfg.hardness)) * 0.8;
        Some((core, 1.0 / (1.0 - core).max(1e-6)))
    } else {
        None
    };
    let finger_amount0 = clamp01(f64::from(cfg.finger_amount));
    let finger_decay = clamp01(f64::from(cfg.finger_decay));
    let finger_rgb = [
        f64::from(cfg.finger_rgba[0]),
        f64::from(cfg.finger_rgba[1]),
        f64::from(cfg.finger_rgba[2]),
    ];
    let finger_a = f64::from(cfg.finger_rgba[3]) / 255.0;

    let w_i = width as i64;
    let h_i = height as i64;
    let w_u = width as usize;
    let h_u = height as usize;
    let row_bytes = w_u * 4;
    let dab_dim = (reach as usize).saturating_mul(2).saturating_add(2);
    let behind_cap = (stride.ceil() as usize).saturating_add(1).saturating_mul(2);
    let max_cells = w_u
        .min(dab_dim)
        .saturating_add(behind_cap)
        .saturating_mul(h_u.min(dab_dim).saturating_add(behind_cap))
        .min(SMUDGE_MAX_GROUND_CELLS);
    let mut rest = SmudgeRestTiles::new(w_u, h_u)?;

    with_kernel_scratch_result(|pool| {
        let mut applied_dabs = 0usize;
        for i in 1..dabs.len() {
            let prev = dabs[i - 1];
            let curr = dabs[i];
            let shift_x = nearest_pixel(prev[0]) - nearest_pixel(curr[0]);
            let shift_y = nearest_pixel(prev[1]) - nearest_pixel(curr[1]);
            let finger_mix = if finger_amount0 > 0.0 {
                smudge_finger_mix(
                    finger_amount0,
                    finger_decay,
                    ((i - 1) as f64) * stride,
                    stride,
                    safe_radius,
                )
            } else {
                0.0
            };
            if shift_x == 0 && shift_y == 0 && finger_mix <= 0.0 {
                continue;
            }
            let min_x = ((curr[0] - reach as f64).floor() as i64).clamp(0, w_i - 1);
            let max_x = ((curr[0] + reach as f64).ceil() as i64).clamp(0, w_i - 1);
            let min_y = ((curr[1] - reach as f64).floor() as i64).clamp(0, h_i - 1);
            let max_y = ((curr[1] + reach as f64).ceil() as i64).clamp(0, h_i - 1);
            if min_x > max_x || min_y > max_y {
                continue;
            }
            let before = if i >= 2 { Some(dabs[i - 2]) } else { None };
            let straight = comes_straight(before, prev, curr);
            let Some(need) = shift_x
                .checked_mul(2)
                .and_then(i64::checked_abs)
                .zip(shift_y.checked_mul(2).and_then(i64::checked_abs))
                .and_then(|(sx2, sy2)| {
                    let na = usize::try_from((max_x - min_x + 1).checked_add(sx2)?).ok()?;
                    let nd = usize::try_from((max_y - min_y + 1).checked_add(sy2)?).ok()?;
                    na.checked_mul(nd)
                })
            else {
                return Err(DrawingCoreError::VirtualAddressSpaceExhausted);
            };
            let cells_cap = max_cells.max(need);
            if cells_cap > SMUDGE_MAX_GROUND_CELLS {
                return Err(DrawingCoreError::VirtualAddressSpaceExhausted);
            }
            let held_bytes = cells_cap * 4;
            let held = crate::scratch_arena::ensure_aligned_slice(&mut pool.u8_a, held_bytes, false);
            let red_blue = crate::scratch_arena::ensure_aligned_slice(&mut pool.u32_a, cells_cap, false);
            let green_alpha = crate::scratch_arena::ensure_aligned_slice(&mut pool.u32_b, cells_cap, false);
            let ground = take_smudge_ground(
                rgba,
                w_i,
                h_i,
                min_x,
                min_y,
                max_x,
                max_y,
                shift_x,
                shift_y,
                straight,
                held,
                red_blue,
                green_alpha,
            )?;
            let st = SmudgeDabState {
                held,
                red_blue,
                green_alpha,
                ground,
                curr_x: curr[0],
                curr_y: curr[1],
                r_sq,
                inv_r,
                core_ratio,
                strength,
                finger_mix,
                finger_rgb,
                finger_a,
            };
            let min_x_u = min_x as usize;
            let max_x_u = max_x as usize + 1;
            for dest_y in (min_y as usize)..=(max_y as usize) {
                let dy = dest_y as f64 - curr[1];
                let dy2 = dy * dy;
                if dy2 >= r_sq {
                    continue;
                }
                let rgba_row = &mut rgba[dest_y * row_bytes..(dest_y + 1) * row_bytes];
                #[cfg(all(
                    any(target_arch = "wasm32", target_arch = "wasm64"),
                    target_feature = "simd128"
                ))]
                let x_tail = smudge_blend_row_simd128(rgba_row, &mut rest, &st, dest_y, min_x_u, max_x_u);
                #[cfg(not(all(
                    any(target_arch = "wasm32", target_arch = "wasm64"),
                    target_feature = "simd128"
                )))]
                let x_tail = min_x_u;
                smudge_blend_row_scalar(rgba_row, &mut rest, &st, dest_y, x_tail, max_x_u);
            }
            applied_dabs += 1;
        }
        Ok(applied_dabs)
    })
}
