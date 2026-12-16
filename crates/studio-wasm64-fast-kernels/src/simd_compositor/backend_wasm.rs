#[cfg(target_arch = "wasm32")]
use core::arch::wasm32::*;
#[cfg(target_arch = "wasm64")]
use core::arch::wasm64::*;

use super::{composite_pixel_premul_scalar, FastBlendMode};

#[inline(always)]
fn div255_u16x8(x: v128) -> v128 {
    let t = u16x8_add(x, u16x8_splat(128));
    u16x8_shr(u16x8_add(t, u16x8_shr(t, 8)), 8)
}

/// 2픽셀(8×u16: `[R0,G0,B0,A0, R1,G1,B1,A1]`)을 고정소수점 SIMD128으로 동시 합성한다.
#[inline(always)]
fn composite_2px_u16x8(d16: v128, s16_raw: v128, mode: FastBlendMode, opacity_u8: u8) -> v128 {
    let v255 = u16x8_splat(255);
    let sa0_bcast = i16x8_shuffle::<3, 3, 3, 3, 7, 7, 7, 7>(s16_raw, s16_raw);
    let sa_nonzero = u16x8_gt(sa0_bcast, u16x8_splat(0));

    let s16_scaled = if opacity_u8 == 255 {
        s16_raw
    } else {
        div255_u16x8(u16x8_mul(s16_raw, u16x8_splat(u16::from(opacity_u8))))
    };
    let sa = i16x8_shuffle::<3, 3, 3, 3, 7, 7, 7, 7>(s16_scaled, s16_scaled);
    let da = i16x8_shuffle::<3, 3, 3, 3, 7, 7, 7, 7>(d16, d16);
    let sc = u16x8_min(s16_scaled, sa);
    let dc = u16x8_min(d16, da);
    let inv_sa = u16x8_sub(v255, sa);
    let inv_da = u16x8_sub(v255, da);

    let out_rgb = match mode {
        FastBlendMode::Normal => u16x8_add(sc, div255_u16x8(u16x8_mul(dc, inv_sa))),
        FastBlendMode::Multiply => div255_u16x8(u16x8_add(
            u16x8_add(u16x8_mul(sc, inv_da), u16x8_mul(dc, inv_sa)),
            u16x8_mul(sc, dc),
        )),
        FastBlendMode::Screen => u16x8_sub_sat(u16x8_add(sc, dc), div255_u16x8(u16x8_mul(sc, dc))),
        FastBlendMode::Overlay => {
            let base_term = u16x8_add(
                div255_u16x8(u16x8_mul(sc, inv_da)),
                div255_u16x8(u16x8_mul(dc, inv_sa)),
            );
            let low_mask = u16x8_le(u16x8_shl(dc, 1), da);
            let low = div255_u16x8(u16x8_shl(u16x8_mul(sc, dc), 1));
            let rem_d = u16x8_sub(da, dc);
            let rem_s = u16x8_sub(sa, sc);
            let high = div255_u16x8(u16x8_sub(
                u16x8_mul(sa, da),
                u16x8_shl(u16x8_mul(rem_d, rem_s), 1),
            ));
            u16x8_add(base_term, v128_bitselect(low, high, low_mask))
        }
    };
    let out_a = u16x8_add(sa, div255_u16x8(u16x8_mul(da, inv_sa)));
    let alpha_lane_mask = u16x8(0, 0, 0, 0xFFFF, 0, 0, 0, 0xFFFF);
    let merged = v128_bitselect(out_a, out_rgb, alpha_lane_mask);
    let clamped = u16x8_min(merged, v255);
    v128_bitselect(clamped, d16, sa_nonzero)
}

pub(super) fn composite_rgba_premul_dispatch(
    dst_rgba: &mut [u8],
    src_rgba: &[u8],
    mode: FastBlendMode,
    opacity_u8: u8,
) {
    if opacity_u8 == 0 {
        return;
    }
    let (dst_px, _) = dst_rgba.as_chunks_mut::<4>();
    let (src_px, _) = src_rgba.as_chunks::<4>();
    let len = dst_px.len();
    let vec_len = len & !3usize;
    let alpha_mask = u32x4_splat(0xFF00_0000);
    let fast_opaque_normal = mode == FastBlendMode::Normal && opacity_u8 == 255;
    let dst_ptr = dst_px.as_mut_ptr().cast::<u8>();
    let src_ptr = src_px.as_ptr().cast::<u8>();

    let mut i = 0usize;
    while i < vec_len {
        let off = i * 4;
        // SAFETY: `i + 4 <= vec_len <= len`이며 `v128_load`/`v128_store`는 비정렬 접근을 지원한다.
        unsafe {
            let s8 = v128_load(src_ptr.add(off).cast::<v128>());
            let s_alpha = v128_and(s8, alpha_mask);
            if !v128_any_true(s_alpha) {
                i += 4;
                continue;
            }
            if fast_opaque_normal && i32x4_all_true(i32x4_eq(s_alpha, alpha_mask)) {
                v128_store(dst_ptr.add(off).cast::<v128>(), s8);
                i += 4;
                continue;
            }
            let d8 = v128_load(dst_ptr.add(off).cast::<v128>());
            let lo = composite_2px_u16x8(
                u16x8_extend_low_u8x16(d8),
                u16x8_extend_low_u8x16(s8),
                mode,
                opacity_u8,
            );
            let hi = composite_2px_u16x8(
                u16x8_extend_high_u8x16(d8),
                u16x8_extend_high_u8x16(s8),
                mode,
                opacity_u8,
            );
            v128_store(dst_ptr.add(off).cast::<v128>(), u8x16_narrow_i16x8(lo, hi));
        }
        i += 4;
    }
    for (d, &s) in dst_px[vec_len..].iter_mut().zip(src_px[vec_len..].iter()) {
        composite_pixel_premul_scalar(d, s, mode, opacity_u8);
    }
}

pub(super) fn eval_catmull_rom_segment_4x(
    c0x: f32,
    c1x: f32,
    c2x: f32,
    c3x: f32,
    c0y: f32,
    c1y: f32,
    c2y: f32,
    c3y: f32,
    t_vals: [f32; 4],
    out_xy: &mut [f32; 8],
) {
    let t = f32x4(t_vals[0], t_vals[1], t_vals[2], t_vals[3]);
    let half = f32x4_splat(0.5);
    let x = f32x4_mul(
        half,
        f32x4_add(
            f32x4_splat(c0x),
            f32x4_mul(
                t,
                f32x4_add(
                    f32x4_splat(c1x),
                    f32x4_mul(
                        t,
                        f32x4_add(f32x4_splat(c2x), f32x4_mul(t, f32x4_splat(c3x))),
                    ),
                ),
            ),
        ),
    );
    let y = f32x4_mul(
        half,
        f32x4_add(
            f32x4_splat(c0y),
            f32x4_mul(
                t,
                f32x4_add(
                    f32x4_splat(c1y),
                    f32x4_mul(
                        t,
                        f32x4_add(f32x4_splat(c2y), f32x4_mul(t, f32x4_splat(c3y))),
                    ),
                ),
            ),
        ),
    );
    let lo = u32x4_shuffle::<0, 4, 1, 5>(x, y);
    let hi = u32x4_shuffle::<2, 6, 3, 7>(x, y);
    // SAFETY: `out_xy`는 8개 `f32`(32바이트) 고정 크기 배열이다.
    unsafe {
        v128_store(out_xy.as_mut_ptr().cast::<v128>(), lo);
        v128_store(out_xy.as_mut_ptr().add(4).cast::<v128>(), hi);
    }
}
