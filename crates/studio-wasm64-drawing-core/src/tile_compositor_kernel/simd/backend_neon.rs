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
#[allow(clippy::too_many_arguments)]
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
