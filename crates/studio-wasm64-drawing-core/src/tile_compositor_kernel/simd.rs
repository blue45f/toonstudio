//! 256×256 희소 타일 12종 블렌드 합성기용 명시적 SIMD 백엔드.
//!
//! - `wasm32`/`wasm64` (`+simd128`): `v128` (`f32x4`) 4픽셀 병렬 비-FMA IEEE-754 연산
//! - `aarch64` (Apple Silicon / Arm64): NEON `vld4_u8`/`vst4_u8` 하드웨어 디인터리빙 + `float32x4_t` + `vrndaq_f32`
//! - `x86_64`: 런타임 `is_x86_feature_detected!("avx512f")` / `is_x86_feature_detected!("avx2")` 디스패치
//!
//! 모든 SIMD 경로는 스칼라 IEEE-754 `f32` 및 JS `Math.fround` 참조 오라클과 **0-diff 비트 단위 동등성**을
//! 보장하기 위해 FMA 융합을 사용하지 않고 동일한 연산 순서·반올림 규칙(round half away from zero)을 유지한다.

#![allow(unsafe_code)]

use super::{compose_channel, to_u8_clamped, TileBlendMode};

/// 스칼라 1픽셀 기준 합성(꼬리 픽셀·폴백·동치 검증 테스트 공용).
#[inline]
#[allow(dead_code)]
pub(super) fn composite_pixel_scalar(
    d: &mut [u8; 4],
    s: [u8; 4],
    mode: TileBlendMode,
    opacity_f: f32,
) {
    if s[3] == 0 {
        return;
    }
    let inv_255 = 1.0_f32 / 255.0;
    let as_eff = f32::from(s[3]) * inv_255 * opacity_f;
    let ab = f32::from(d[3]) * inv_255;
    let inv_as = 1.0 - as_eff;
    let out_a = as_eff + ab * inv_as;
    if out_a <= 1e-6 {
        *d = [0, 0, 0, 0];
        return;
    }
    let inv_out_a = 1.0 / out_a;
    for c in 0..3 {
        d[c] = compose_channel(d[c], s[c], mode, ab, as_eff, inv_out_a);
    }
    d[3] = to_u8_clamped(out_a);
}

/// 스칼라 행 구간 합성(꼬리 픽셀·비-SIMD 타깃·동치 검증 테스트 공용).
#[inline]
#[allow(dead_code)]
pub(super) fn composite_span_scalar(
    dst_px: &mut [[u8; 4]],
    src_px: &[[u8; 4]],
    mode: TileBlendMode,
    opacity_u8: u8,
) {
    let inv_255 = 1.0_f32 / 255.0;
    let opacity_f = f32::from(opacity_u8) * inv_255;
    for (d, &s) in dst_px.iter_mut().zip(src_px.iter()) {
        composite_pixel_scalar(d, s, mode, opacity_f);
    }
}

#[cfg(target_arch = "aarch64")]
mod backend {
    use core::arch::aarch64::*;

    use super::{composite_pixel_scalar, TileBlendMode};

    #[inline(always)]
    unsafe fn blend_f32x4(mode: TileBlendMode, b: float32x4_t, s: float32x4_t) -> float32x4_t {
        let zero = vdupq_n_f32(0.0);
        let one = vdupq_n_f32(1.0);
        let half = vdupq_n_f32(0.5);
        let two = vdupq_n_f32(2.0);
        match mode {
            TileBlendMode::Normal => s,
            TileBlendMode::Multiply => vmulq_f32(b, s),
            TileBlendMode::Screen => vsubq_f32(vaddq_f32(b, s), vmulq_f32(b, s)),
            TileBlendMode::Overlay => {
                let le_half = vcleq_f32(b, half);
                let low = vmulq_f32(vmulq_f32(two, b), s);
                let high = vsubq_f32(
                    one,
                    vmulq_f32(vmulq_f32(two, vsubq_f32(one, b)), vsubq_f32(one, s)),
                );
                vbslq_f32(le_half, low, high)
            }
            TileBlendMode::HardLight => {
                let le_half = vcleq_f32(s, half);
                let low = vmulq_f32(vmulq_f32(two, s), b);
                let high = vsubq_f32(
                    one,
                    vmulq_f32(vmulq_f32(two, vsubq_f32(one, s)), vsubq_f32(one, b)),
                );
                vbslq_f32(le_half, low, high)
            }
            TileBlendMode::SoftLight => {
                let le_half = vcleq_f32(s, half);
                let two_s = vmulq_f32(two, s);
                let low = vsubq_f32(
                    b,
                    vmulq_f32(vmulq_f32(vsubq_f32(one, two_s), b), vsubq_f32(one, b)),
                );
                let le_quarter = vcleq_f32(b, vdupq_n_f32(0.25));
                let poly_d = vmulq_f32(
                    vaddq_f32(
                        vmulq_f32(
                            vsubq_f32(vmulq_f32(vdupq_n_f32(16.0), b), vdupq_n_f32(12.0)),
                            b,
                        ),
                        vdupq_n_f32(4.0),
                    ),
                    b,
                );
                let sqrt_d = vsqrtq_f32(b);
                let d_val = vbslq_f32(le_quarter, poly_d, sqrt_d);
                let high = vaddq_f32(b, vmulq_f32(vsubq_f32(two_s, one), vsubq_f32(d_val, b)));
                vbslq_f32(le_half, low, high)
            }
            TileBlendMode::ColorDodge => {
                let b_le0 = vcleq_f32(b, zero);
                let s_ge1 = vcgeq_f32(s, one);
                let denom = vbslq_f32(s_ge1, one, vsubq_f32(one, s));
                let div = vminq_f32(vdivq_f32(b, denom), one);
                vbslq_f32(b_le0, zero, vbslq_f32(s_ge1, one, div))
            }
            TileBlendMode::ColorBurn => {
                let b_ge1 = vcgeq_f32(b, one);
                let s_le0 = vcleq_f32(s, zero);
                let denom = vbslq_f32(s_le0, one, s);
                let div = vminq_f32(vdivq_f32(vsubq_f32(one, b), denom), one);
                let res = vsubq_f32(one, div);
                vbslq_f32(b_ge1, one, vbslq_f32(s_le0, zero, res))
            }
            TileBlendMode::Darken => vminq_f32(b, s),
            TileBlendMode::Lighten => vmaxq_f32(b, s),
            TileBlendMode::LinearBurn => vmaxq_f32(vsubq_f32(vaddq_f32(b, s), one), zero),
            TileBlendMode::Add => vminq_f32(vaddq_f32(b, s), one),
        }
    }

    #[inline(always)]
    unsafe fn to_u32_clamped_f32x4(v: float32x4_t) -> uint32x4_t {
        let clamped = vminq_f32(vmaxq_f32(v, vdupq_n_f32(0.0)), vdupq_n_f32(1.0));
        // ARMv8 `vrndaq_f32`는 Rust `f32::round()`(round half away from zero)와 비트 단위 일치.
        vcvtq_u32_f32(vrndaq_f32(vmulq_f32(clamped, vdupq_n_f32(255.0))))
    }

    #[inline(always)]
    unsafe fn u16x4_to_f32x4_norm(v: uint16x4_t, inv_255: float32x4_t) -> float32x4_t {
        vmulq_f32(vcvtq_f32_u32(vmovl_u16(v)), inv_255)
    }

    #[inline(always)]
    unsafe fn compose_4px_neon(
        dr: uint16x4_t,
        dg: uint16x4_t,
        db: uint16x4_t,
        da: uint16x4_t,
        sr: uint16x4_t,
        sg: uint16x4_t,
        sb: uint16x4_t,
        sa: uint16x4_t,
        mode: TileBlendMode,
        opacity_v: float32x4_t,
    ) -> (uint16x4_t, uint16x4_t, uint16x4_t, uint16x4_t) {
        let inv_255 = vdupq_n_f32(1.0_f32 / 255.0);
        let one = vdupq_n_f32(1.0);
        let eps = vdupq_n_f32(1e-6);

        let sa_u32 = vmovl_u16(sa);
        let sa_nonzero = vcgtq_u32(sa_u32, vdupq_n_u32(0));

        let as_eff = vmulq_f32(vmulq_f32(vcvtq_f32_u32(sa_u32), inv_255), opacity_v);
        let ab = u16x4_to_f32x4_norm(da, inv_255);
        let inv_as = vsubq_f32(one, as_eff);
        let dst_w = vmulq_f32(ab, inv_as);
        let out_a = vaddq_f32(as_eff, dst_w);
        let out_a_gt_eps = vcgtq_f32(out_a, eps);
        let safe_out_a = vbslq_f32(out_a_gt_eps, out_a, one);
        let inv_out_a = vdivq_f32(one, safe_out_a);
        let inv_ab = vsubq_f32(one, ab);

        let compose_ch = |d_u16: uint16x4_t, s_u16: uint16x4_t| -> uint16x4_t {
            let b = u16x4_to_f32x4_norm(d_u16, inv_255);
            let s = u16x4_to_f32x4_norm(s_u16, inv_255);
            let bv = blend_f32x4(mode, b, s);
            let c_mix = vaddq_f32(vmulq_f32(inv_ab, s), vmulq_f32(ab, bv));
            let numer = vaddq_f32(vmulq_f32(as_eff, c_mix), vmulq_f32(dst_w, b));
            let res_u32 = to_u32_clamped_f32x4(vmulq_f32(numer, inv_out_a));
            let masked_zero = vandq_u32(res_u32, out_a_gt_eps);
            let final_u32 = vbslq_u32(sa_nonzero, masked_zero, vmovl_u16(d_u16));
            vqmovn_u32(final_u32)
        };

        let out_r = compose_ch(dr, sr);
        let out_g = compose_ch(dg, sg);
        let out_b = compose_ch(db, sb);
        let out_a_u32 = vandq_u32(to_u32_clamped_f32x4(out_a), out_a_gt_eps);
        let final_a = vqmovn_u32(vbslq_u32(sa_nonzero, out_a_u32, vmovl_u16(da)));
        (out_r, out_g, out_b, final_a)
    }

    #[inline(never)]
    fn composite_span_neon_mode(
        dst_px: &mut [[u8; 4]],
        src_px: &[[u8; 4]],
        mode: TileBlendMode,
        opacity_u8: u8,
    ) {
        let len = dst_px.len();
        let vec_len = len & !7usize;
        let inv_255 = 1.0_f32 / 255.0;
        let opacity_f = f32::from(opacity_u8) * inv_255;
        let fast_opaque_normal = mode == TileBlendMode::Normal && opacity_u8 == 255;

        // SAFETY: `aarch64`에서 NEON은 필수 ISA이며, `i + 8 <= vec_len <= dst_px.len() == src_px.len()`
        // 범위 내에서 32바이트(8 RGBA 픽셀) 단위로 로드·스토어한다.
        unsafe {
            let opacity_v = vdupq_n_f32(opacity_f);
            let dst_base = dst_px.as_mut_ptr().cast::<u8>();
            let src_base = src_px.as_ptr().cast::<u8>();
            let mut i = 0usize;
            while i < vec_len {
                let off = i * 4;
                let s = vld4_u8(src_base.add(off));
                if vmaxv_u8(s.3) == 0 {
                    i += 8;
                    continue;
                }
                if fast_opaque_normal && vminv_u8(s.3) == 255 {
                    vst4_u8(dst_base.add(off), s);
                    i += 8;
                    continue;
                }
                let d = vld4_u8(dst_base.add(off));

                let dr16 = vmovl_u8(d.0);
                let dg16 = vmovl_u8(d.1);
                let db16 = vmovl_u8(d.2);
                let da16 = vmovl_u8(d.3);
                let sr16 = vmovl_u8(s.0);
                let sg16 = vmovl_u8(s.1);
                let sb16 = vmovl_u8(s.2);
                let sa16 = vmovl_u8(s.3);

                let (r_lo, g_lo, b_lo, a_lo) = compose_4px_neon(
                    vget_low_u16(dr16),
                    vget_low_u16(dg16),
                    vget_low_u16(db16),
                    vget_low_u16(da16),
                    vget_low_u16(sr16),
                    vget_low_u16(sg16),
                    vget_low_u16(sb16),
                    vget_low_u16(sa16),
                    mode,
                    opacity_v,
                );
                let (r_hi, g_hi, b_hi, a_hi) = compose_4px_neon(
                    vget_high_u16(dr16),
                    vget_high_u16(dg16),
                    vget_high_u16(db16),
                    vget_high_u16(da16),
                    vget_high_u16(sr16),
                    vget_high_u16(sg16),
                    vget_high_u16(sb16),
                    vget_high_u16(sa16),
                    mode,
                    opacity_v,
                );

                let out = uint8x8x4_t(
                    vqmovn_u16(vcombine_u16(r_lo, r_hi)),
                    vqmovn_u16(vcombine_u16(g_lo, g_hi)),
                    vqmovn_u16(vcombine_u16(b_lo, b_hi)),
                    vqmovn_u16(vcombine_u16(a_lo, a_hi)),
                );
                vst4_u8(dst_base.add(off), out);
                i += 8;
            }
        }
        for (d, &s) in dst_px[vec_len..].iter_mut().zip(src_px[vec_len..].iter()) {
            composite_pixel_scalar(d, s, mode, opacity_f);
        }
    }

    /// 12종 블렌드 모드를 루프 밖으로 호이스팅해 컴파일 타임 특수화된 NEON 파이프라인을 실행한다.
    pub(super) fn composite_span_dispatch(
        dst_px: &mut [[u8; 4]],
        src_px: &[[u8; 4]],
        mode: TileBlendMode,
        opacity_u8: u8,
    ) {
        macro_rules! run_const_mode {
            ($m:expr) => {{
                // 모드를 상수로 전파해 `blend_f32x4` 분기를 완전 제거한다.
                #[inline(never)]
                fn specialized(dst_px: &mut [[u8; 4]], src_px: &[[u8; 4]], opacity_u8: u8) {
                    let len = dst_px.len();
                    let vec_len = len & !7usize;
                    let inv_255 = 1.0_f32 / 255.0;
                    let opacity_f = f32::from(opacity_u8) * inv_255;
                    let fast_opaque_normal = $m == TileBlendMode::Normal && opacity_u8 == 255;
                    // SAFETY: `aarch64` NEON 필수 지원 및 `i + 8 <= vec_len <= len` 경계 보장.
                    unsafe {
                        let opacity_v = vdupq_n_f32(opacity_f);
                        let dst_base = dst_px.as_mut_ptr().cast::<u8>();
                        let src_base = src_px.as_ptr().cast::<u8>();
                        let mut i = 0usize;
                        while i < vec_len {
                            let off = i * 4;
                            let s = vld4_u8(src_base.add(off));
                            if vmaxv_u8(s.3) == 0 {
                                i += 8;
                                continue;
                            }
                            if fast_opaque_normal && vminv_u8(s.3) == 255 {
                                vst4_u8(dst_base.add(off), s);
                                i += 8;
                                continue;
                            }
                            let d = vld4_u8(dst_base.add(off));
                            let dr16 = vmovl_u8(d.0);
                            let dg16 = vmovl_u8(d.1);
                            let db16 = vmovl_u8(d.2);
                            let da16 = vmovl_u8(d.3);
                            let sr16 = vmovl_u8(s.0);
                            let sg16 = vmovl_u8(s.1);
                            let sb16 = vmovl_u8(s.2);
                            let sa16 = vmovl_u8(s.3);
                            let (r_lo, g_lo, b_lo, a_lo) = compose_4px_neon(
                                vget_low_u16(dr16),
                                vget_low_u16(dg16),
                                vget_low_u16(db16),
                                vget_low_u16(da16),
                                vget_low_u16(sr16),
                                vget_low_u16(sg16),
                                vget_low_u16(sb16),
                                vget_low_u16(sa16),
                                $m,
                                opacity_v,
                            );
                            let (r_hi, g_hi, b_hi, a_hi) = compose_4px_neon(
                                vget_high_u16(dr16),
                                vget_high_u16(dg16),
                                vget_high_u16(db16),
                                vget_high_u16(da16),
                                vget_high_u16(sr16),
                                vget_high_u16(sg16),
                                vget_high_u16(sb16),
                                vget_high_u16(sa16),
                                $m,
                                opacity_v,
                            );
                            vst4_u8(
                                dst_base.add(off),
                                uint8x8x4_t(
                                    vqmovn_u16(vcombine_u16(r_lo, r_hi)),
                                    vqmovn_u16(vcombine_u16(g_lo, g_hi)),
                                    vqmovn_u16(vcombine_u16(b_lo, b_hi)),
                                    vqmovn_u16(vcombine_u16(a_lo, a_hi)),
                                ),
                            );
                            i += 8;
                        }
                    }
                    for (d, &s) in dst_px[vec_len..].iter_mut().zip(src_px[vec_len..].iter()) {
                        composite_pixel_scalar(d, s, $m, opacity_f);
                    }
                }
                specialized(dst_px, src_px, opacity_u8);
            }};
        }

        match mode {
            TileBlendMode::Normal => run_const_mode!(TileBlendMode::Normal),
            TileBlendMode::Multiply => run_const_mode!(TileBlendMode::Multiply),
            TileBlendMode::Screen => run_const_mode!(TileBlendMode::Screen),
            TileBlendMode::Overlay => run_const_mode!(TileBlendMode::Overlay),
            TileBlendMode::Darken => run_const_mode!(TileBlendMode::Darken),
            TileBlendMode::Lighten => run_const_mode!(TileBlendMode::Lighten),
            TileBlendMode::LinearBurn => run_const_mode!(TileBlendMode::LinearBurn),
            TileBlendMode::Add => run_const_mode!(TileBlendMode::Add),
            other => composite_span_neon_mode(dst_px, src_px, other, opacity_u8),
        }
    }
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
mod backend {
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
}

#[cfg(target_arch = "x86_64")]
mod backend {
    use core::arch::x86_64::*;

    use super::{composite_pixel_scalar, composite_span_scalar, TileBlendMode};

    #[target_feature(enable = "avx2")]
    unsafe fn round_u32x8_exact(v: __m256) -> __m256i {
        let zero = _mm256_setzero_ps();
        let one = _mm256_set1_ps(1.0);
        let clamped = _mm256_min_ps(_mm256_max_ps(v, zero), one);
        let scaled = _mm256_mul_ps(clamped, _mm256_set1_ps(255.0));
        let truncated = _mm256_round_ps(scaled, _MM_FROUND_TO_ZERO | _MM_FROUND_NO_EXC);
        let frac = _mm256_sub_ps(scaled, truncated);
        let cmp = _mm256_cmp_ps(frac, _mm256_set1_ps(0.5), _CMP_GE_OQ);
        let round_up = _mm256_and_ps(cmp, one);
        _mm256_cvttps_epi32(_mm256_add_ps(truncated, round_up))
    }

    #[target_feature(enable = "avx2")]
    unsafe fn blend_f32x8(mode: TileBlendMode, b: __m256, s: __m256) -> __m256 {
        let zero = _mm256_setzero_ps();
        let one = _mm256_set1_ps(1.0);
        let half = _mm256_set1_ps(0.5);
        let two = _mm256_set1_ps(2.0);
        match mode {
            TileBlendMode::Normal => s,
            TileBlendMode::Multiply => _mm256_mul_ps(b, s),
            TileBlendMode::Screen => _mm256_sub_ps(_mm256_add_ps(b, s), _mm256_mul_ps(b, s)),
            TileBlendMode::Overlay => {
                let le_half = _mm256_cmp_ps(b, half, _CMP_LE_OQ);
                let low = _mm256_mul_ps(_mm256_mul_ps(two, b), s);
                let high = _mm256_sub_ps(
                    one,
                    _mm256_mul_ps(_mm256_mul_ps(two, _mm256_sub_ps(one, b)), _mm256_sub_ps(one, s)),
                );
                _mm256_blendv_ps(high, low, le_half)
            }
            TileBlendMode::HardLight => {
                let le_half = _mm256_cmp_ps(s, half, _CMP_LE_OQ);
                let low = _mm256_mul_ps(_mm256_mul_ps(two, s), b);
                let high = _mm256_sub_ps(
                    one,
                    _mm256_mul_ps(_mm256_mul_ps(two, _mm256_sub_ps(one, s)), _mm256_sub_ps(one, b)),
                );
                _mm256_blendv_ps(high, low, le_half)
            }
            TileBlendMode::SoftLight => {
                let le_half = _mm256_cmp_ps(s, half, _CMP_LE_OQ);
                let two_s = _mm256_mul_ps(two, s);
                let low = _mm256_sub_ps(
                    b,
                    _mm256_mul_ps(_mm256_mul_ps(_mm256_sub_ps(one, two_s), b), _mm256_sub_ps(one, b)),
                );
                let le_q = _mm256_cmp_ps(b, _mm256_set1_ps(0.25), _CMP_LE_OQ);
                let poly_d = _mm256_mul_ps(
                    _mm256_add_ps(
                        _mm256_mul_ps(
                            _mm256_sub_ps(_mm256_mul_ps(_mm256_set1_ps(16.0), b), _mm256_set1_ps(12.0)),
                            b,
                        ),
                        _mm256_set1_ps(4.0),
                    ),
                    b,
                );
                let d_val = _mm256_blendv_ps(_mm256_sqrt_ps(b), poly_d, le_q);
                let high = _mm256_add_ps(b, _mm256_mul_ps(_mm256_sub_ps(two_s, one), _mm256_sub_ps(d_val, b)));
                _mm256_blendv_ps(high, low, le_half)
            }
            TileBlendMode::ColorDodge => {
                let b_le0 = _mm256_cmp_ps(b, zero, _CMP_LE_OQ);
                let s_ge1 = _mm256_cmp_ps(s, one, _CMP_GE_OQ);
                let denom = _mm256_blendv_ps(_mm256_sub_ps(one, s), one, s_ge1);
                let div = _mm256_min_ps(_mm256_div_ps(b, denom), one);
                _mm256_blendv_ps(_mm256_blendv_ps(div, one, s_ge1), zero, b_le0)
            }
            TileBlendMode::ColorBurn => {
                let b_ge1 = _mm256_cmp_ps(b, one, _CMP_GE_OQ);
                let s_le0 = _mm256_cmp_ps(s, zero, _CMP_LE_OQ);
                let denom = _mm256_blendv_ps(s, one, s_le0);
                let div = _mm256_min_ps(_mm256_div_ps(_mm256_sub_ps(one, b), denom), one);
                let res = _mm256_sub_ps(one, div);
                _mm256_blendv_ps(_mm256_blendv_ps(res, zero, s_le0), one, b_ge1)
            }
            TileBlendMode::Darken => _mm256_min_ps(b, s),
            TileBlendMode::Lighten => _mm256_max_ps(b, s),
            TileBlendMode::LinearBurn => _mm256_max_ps(_mm256_sub_ps(_mm256_add_ps(b, s), one), zero),
            TileBlendMode::Add => _mm256_min_ps(_mm256_add_ps(b, s), one),
        }
    }

    #[target_feature(enable = "avx2")]
    unsafe fn composite_span_avx2(
        dst_px: &mut [[u8; 4]],
        src_px: &[[u8; 4]],
        mode: TileBlendMode,
        opacity_u8: u8,
    ) {
        let len = dst_px.len();
        let vec_len = len & !7usize;
        let inv_255_s = 1.0_f32 / 255.0;
        let opacity_f = f32::from(opacity_u8) * inv_255_s;
        let inv_255 = _mm256_set1_ps(inv_255_s);
        let opacity_v = _mm256_set1_ps(opacity_f);
        let one = _mm256_set1_ps(1.0);
        let eps = _mm256_set1_ps(1e-6);
        let mask_ff = _mm256_set1_epi32(0xFF);
        let mask_alpha = _mm256_set1_epi32(0xFF00_0000u32 as i32);
        let fast_opaque_normal = mode == TileBlendMode::Normal && opacity_u8 == 255;

        let dst_base = dst_px.as_mut_ptr().cast::<u8>();
        let src_base = src_px.as_ptr().cast::<u8>();
        let mut i = 0usize;
        while i < vec_len {
            let off = i * 4;
            let s_vec = _mm256_loadu_si256(src_base.add(off).cast::<__m256i>());
            let s_alpha_bits = _mm256_and_si256(s_vec, mask_alpha);
            if _mm256_testz_si256(s_alpha_bits, s_alpha_bits) != 0 {
                i += 8;
                continue;
            }
            if fast_opaque_normal
                && _mm256_movemask_epi8(_mm256_cmpeq_epi32(s_alpha_bits, mask_alpha)) == -1
            {
                _mm256_storeu_si256(dst_base.add(off).cast::<__m256i>(), s_vec);
                i += 8;
                continue;
            }
            let d_vec = _mm256_loadu_si256(dst_base.add(off).cast::<__m256i>());
            let sa_i32 = _mm256_srli_epi32(s_vec, 24);
            let da_i32 = _mm256_srli_epi32(d_vec, 24);
            let sa_nonzero = _mm256_cmpgt_epi32(sa_i32, _mm256_setzero_si256());

            let as_eff = _mm256_mul_ps(_mm256_mul_ps(_mm256_cvtepi32_ps(sa_i32), inv_255), opacity_v);
            let ab = _mm256_mul_ps(_mm256_cvtepi32_ps(da_i32), inv_255);
            let inv_as = _mm256_sub_ps(one, as_eff);
            let dst_w = _mm256_mul_ps(ab, inv_as);
            let out_a = _mm256_add_ps(as_eff, dst_w);
            let out_a_gt_eps = _mm256_cmp_ps(out_a, eps, _CMP_GT_OQ);
            let safe_out_a = _mm256_blendv_ps(one, out_a, out_a_gt_eps);
            let inv_out_a = _mm256_div_ps(one, safe_out_a);
            let inv_ab = _mm256_sub_ps(one, ab);
            let out_a_mask_i = _mm256_castps_si256(out_a_gt_eps);

            let compose_ch = |d_ch: __m256i, s_ch: __m256i| -> __m256i {
                let b = _mm256_mul_ps(_mm256_cvtepi32_ps(d_ch), inv_255);
                let s = _mm256_mul_ps(_mm256_cvtepi32_ps(s_ch), inv_255);
                let bv = blend_f32x8(mode, b, s);
                let c_mix = _mm256_add_ps(_mm256_mul_ps(inv_ab, s), _mm256_mul_ps(ab, bv));
                let numer = _mm256_add_ps(_mm256_mul_ps(as_eff, c_mix), _mm256_mul_ps(dst_w, b));
                _mm256_and_si256(round_u32x8_exact(_mm256_mul_ps(numer, inv_out_a)), out_a_mask_i)
            };

            let r_i = compose_ch(_mm256_and_si256(d_vec, mask_ff), _mm256_and_si256(s_vec, mask_ff));
            let g_i = compose_ch(
                _mm256_and_si256(_mm256_srli_epi32(d_vec, 8), mask_ff),
                _mm256_and_si256(_mm256_srli_epi32(s_vec, 8), mask_ff),
            );
            let b_i = compose_ch(
                _mm256_and_si256(_mm256_srli_epi32(d_vec, 16), mask_ff),
                _mm256_and_si256(_mm256_srli_epi32(s_vec, 16), mask_ff),
            );
            let a_i = _mm256_and_si256(round_u32x8_exact(out_a), out_a_mask_i);

            let packed = _mm256_or_si256(
                _mm256_or_si256(r_i, _mm256_slli_epi32(g_i, 8)),
                _mm256_or_si256(_mm256_slli_epi32(b_i, 16), _mm256_slli_epi32(a_i, 24)),
            );
            let final_vec = _mm256_blendv_epi8(d_vec, packed, sa_nonzero);
            _mm256_storeu_si256(dst_base.add(off).cast::<__m256i>(), final_vec);
            i += 8;
        }
        for (d, &s) in dst_px[vec_len..].iter_mut().zip(src_px[vec_len..].iter()) {
            composite_pixel_scalar(d, s, mode, opacity_f);
        }
    }

    pub(super) fn composite_span_dispatch(
        dst_px: &mut [[u8; 4]],
        src_px: &[[u8; 4]],
        mode: TileBlendMode,
        opacity_u8: u8,
    ) {
        if std::is_x86_feature_detected!("avx2") {
            // SAFETY: 런타임 `is_x86_feature_detected!("avx2")`로 AVX2 지원을 확인했다.
            unsafe { composite_span_avx2(dst_px, src_px, mode, opacity_u8) }
        } else {
            composite_span_scalar(dst_px, src_px, mode, opacity_u8);
        }
    }
}

#[cfg(not(any(
    all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ),
    target_arch = "aarch64",
    target_arch = "x86_64"
)))]
mod backend {
    use super::{composite_span_scalar, TileBlendMode};

    pub(super) fn composite_span_dispatch(
        dst_px: &mut [[u8; 4]],
        src_px: &[[u8; 4]],
        mode: TileBlendMode,
        opacity_u8: u8,
    ) {
        composite_span_scalar(dst_px, src_px, mode, opacity_u8);
    }
}

/// 현재 타깃의 최적 SIMD(NEON / WASM SIMD128 / x86 AVX2) 또는 스칼라 경로로 RGBA8 스팬을 합성한다.
#[inline]
pub(super) fn composite_span_simd(
    dst_px: &mut [[u8; 4]],
    src_px: &[[u8; 4]],
    mode: TileBlendMode,
    opacity_u8: u8,
) {
    backend::composite_span_dispatch(dst_px, src_px, mode, opacity_u8);
}
