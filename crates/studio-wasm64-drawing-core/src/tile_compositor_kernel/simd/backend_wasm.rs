#[cfg(target_arch = "wasm32")]
use core::arch::wasm32::*;
#[cfg(target_arch = "wasm64")]
use core::arch::wasm64::*;

use super::TileBlendMode;

/// `v.clamp(0.0, 1.0) * 255.0`의 round-half-away-from-zero (`f32::round()` 비트-동치).
#[inline(always)]
fn round_u32x4_exact(v: v128) -> v128 {
    let zero = f32x4_splat(0.0);
    let one = f32x4_splat(1.0);
    let clamped = f32x4_pmin(f32x4_pmax(v, zero), one);
    let scaled = f32x4_mul(clamped, f32x4_splat(255.0));
    let truncated = f32x4_trunc(scaled);
    let frac = f32x4_sub(scaled, truncated);
    let round_up = v128_and(f32x4_ge(frac, f32x4_splat(0.5)), one);
    u32x4_trunc_sat_f32x4(f32x4_add(truncated, round_up))
}

/// 12종 블렌드 함수를 단일 비인라인 SIMD 함수로 유지해 `< 56 KiB` 바이너리 예산을 준수한다.
#[inline(never)]
fn blend_f32x4(mode: TileBlendMode, b: v128, s: v128) -> v128 {
    let zero = f32x4_splat(0.0);
    let one = f32x4_splat(1.0);
    let half = f32x4_splat(0.5);
    let two = f32x4_splat(2.0);
    match mode {
        TileBlendMode::Normal => s,
        TileBlendMode::Multiply => f32x4_mul(b, s),
        TileBlendMode::Screen => f32x4_sub(f32x4_add(b, s), f32x4_mul(b, s)),
        TileBlendMode::Overlay => {
            let le_half = f32x4_le(b, half);
            let low = f32x4_mul(f32x4_mul(two, b), s);
            let high = f32x4_sub(
                one,
                f32x4_mul(f32x4_mul(two, f32x4_sub(one, b)), f32x4_sub(one, s)),
            );
            v128_bitselect(low, high, le_half)
        }
        TileBlendMode::HardLight => {
            let le_half = f32x4_le(s, half);
            let low = f32x4_mul(f32x4_mul(two, s), b);
            let high = f32x4_sub(
                one,
                f32x4_mul(f32x4_mul(two, f32x4_sub(one, s)), f32x4_sub(one, b)),
            );
            v128_bitselect(low, high, le_half)
        }
        TileBlendMode::SoftLight => {
            let le_half = f32x4_le(s, half);
            let two_s = f32x4_mul(two, s);
            let low = f32x4_sub(
                b,
                f32x4_mul(f32x4_mul(f32x4_sub(one, two_s), b), f32x4_sub(one, b)),
            );
            let le_q = f32x4_le(b, f32x4_splat(0.25));
            let poly_d = f32x4_mul(
                f32x4_add(
                    f32x4_mul(
                        f32x4_sub(f32x4_mul(f32x4_splat(16.0), b), f32x4_splat(12.0)),
                        b,
                    ),
                    f32x4_splat(4.0),
                ),
                b,
            );
            let d_val = v128_bitselect(poly_d, f32x4_sqrt(b), le_q);
            let high = f32x4_add(b, f32x4_mul(f32x4_sub(two_s, one), f32x4_sub(d_val, b)));
            v128_bitselect(low, high, le_half)
        }
        TileBlendMode::ColorDodge => {
            let b_le0 = f32x4_le(b, zero);
            let s_ge1 = f32x4_ge(s, one);
            let denom = v128_bitselect(one, f32x4_sub(one, s), s_ge1);
            let div = f32x4_pmin(f32x4_div(b, denom), one);
            v128_bitselect(zero, v128_bitselect(one, div, s_ge1), b_le0)
        }
        TileBlendMode::ColorBurn => {
            let b_ge1 = f32x4_ge(b, one);
            let s_le0 = f32x4_le(s, zero);
            let denom = v128_bitselect(one, s, s_le0);
            let div = f32x4_pmin(f32x4_div(f32x4_sub(one, b), denom), one);
            let res = f32x4_sub(one, div);
            v128_bitselect(one, v128_bitselect(zero, res, s_le0), b_ge1)
        }
        TileBlendMode::Darken => f32x4_pmin(b, s),
        TileBlendMode::Lighten => f32x4_pmax(b, s),
        TileBlendMode::LinearBurn => f32x4_pmax(f32x4_sub(f32x4_add(b, s), one), zero),
        TileBlendMode::Add => f32x4_pmin(f32x4_add(b, s), one),
    }
}

#[inline(always)]
fn extract_ch_u32x4(rgba4: v128, shift_bits: u32) -> v128 {
    let shifted = if shift_bits == 0 {
        rgba4
    } else {
        u32x4_shr(rgba4, shift_bits)
    };
    v128_and(shifted, u32x4_splat(0xFF))
}

/// 4픽셀(16바이트) 단위 WASM SIMD128 합성기 (`< 56 KiB` 바이너리 예산 준수를 위해 콤팩트 단일 루프 유지).
pub(super) fn composite_span_dispatch(
    dst_px: &mut [[u8; 4]],
    src_px: &[[u8; 4]],
    mode: TileBlendMode,
    opacity_u8: u8,
) {
    let len = dst_px.len();
    let vec_len = len & !3usize;
    let inv_255_s = 1.0_f32 / 255.0;
    let opacity_f = f32::from(opacity_u8) * inv_255_s;
    let inv_255 = f32x4_splat(inv_255_s);
    let opacity_v = f32x4_splat(opacity_f);
    let one = f32x4_splat(1.0);
    let eps = f32x4_splat(1e-6);
    let alpha_mask = u32x4_splat(0xFF00_0000);
    let fast_opaque_normal = mode == TileBlendMode::Normal && opacity_u8 == 255;

    let dst_base = dst_px.as_mut_ptr().cast::<u8>();
    let src_base = src_px.as_ptr().cast::<u8>();
    let mut i = 0usize;
    while i < vec_len {
        let off = i * 4;
        // SAFETY: `i + 4 <= vec_len <= dst_px.len() == src_px.len()`이며
        // `v128_load`/`v128_store`는 비정렬 선형 메모리 접근을 지원한다.
        unsafe {
            let s_vec = v128_load(src_base.add(off).cast::<v128>());
            let s_alpha_bits = v128_and(s_vec, alpha_mask);
            if !v128_any_true(s_alpha_bits) {
                i += 4;
                continue;
            }
            if fast_opaque_normal && i32x4_all_true(i32x4_eq(s_alpha_bits, alpha_mask)) {
                v128_store(dst_base.add(off).cast::<v128>(), s_vec);
                i += 4;
                continue;
            }
            let d_vec = v128_load(dst_base.add(off).cast::<v128>());

            let sa_u32 = u32x4_shr(s_vec, 24);
            let da_u32 = u32x4_shr(d_vec, 24);
            let sa_nonzero = u32x4_gt(sa_u32, u32x4_splat(0));

            let as_eff = f32x4_mul(f32x4_mul(f32x4_convert_i32x4(sa_u32), inv_255), opacity_v);
            let ab = f32x4_mul(f32x4_convert_i32x4(da_u32), inv_255);
            let inv_as = f32x4_sub(one, as_eff);
            let dst_w = f32x4_mul(ab, inv_as);
            let out_a = f32x4_add(as_eff, dst_w);
            let out_a_gt_eps = f32x4_gt(out_a, eps);
            let safe_out_a = v128_bitselect(out_a, one, out_a_gt_eps);
            let inv_out_a = f32x4_div(one, safe_out_a);
            let inv_ab = f32x4_sub(one, ab);

            let compose_ch = |shift: u32| -> v128 {
                let b = f32x4_mul(f32x4_convert_i32x4(extract_ch_u32x4(d_vec, shift)), inv_255);
                let s = f32x4_mul(f32x4_convert_i32x4(extract_ch_u32x4(s_vec, shift)), inv_255);
                let bv = blend_f32x4(mode, b, s);
                let c_mix = f32x4_add(f32x4_mul(inv_ab, s), f32x4_mul(ab, bv));
                let numer = f32x4_add(f32x4_mul(as_eff, c_mix), f32x4_mul(dst_w, b));
                v128_and(round_u32x4_exact(f32x4_mul(numer, inv_out_a)), out_a_gt_eps)
            };

            let r_u32 = compose_ch(0);
            let g_u32 = compose_ch(8);
            let b_u32 = compose_ch(16);
            let a_u32 = v128_and(round_u32x4_exact(out_a), out_a_gt_eps);

            let packed = v128_or(
                v128_or(r_u32, u32x4_shl(g_u32, 8)),
                v128_or(u32x4_shl(b_u32, 16), u32x4_shl(a_u32, 24)),
            );
            let final_vec = v128_bitselect(packed, d_vec, sa_nonzero);
            v128_store(dst_base.add(off).cast::<v128>(), final_vec);
        }
        i += 4;
    }
    if vec_len < len {
        let rem = len - vec_len;
        let mut d_tail = [[0u8; 4]; 4];
        let mut s_tail = [[0u8; 4]; 4];
        d_tail[..rem].copy_from_slice(&dst_px[vec_len..]);
        s_tail[..rem].copy_from_slice(&src_px[vec_len..]);
        composite_span_dispatch(&mut d_tail, &s_tail, mode, opacity_u8);
        dst_px[vec_len..].copy_from_slice(&d_tail[..rem]);
    }
}
