use core::arch::aarch64::*;

use super::{composite_pixel_premul_scalar, FastBlendMode};

#[inline(always)]
unsafe fn div255_u16x8(x: uint16x8_t) -> uint16x8_t {
    let t = vaddq_u16(x, vdupq_n_u16(128));
    vshrq_n_u16::<8>(vaddq_u16(t, vshrq_n_u16::<8>(t)))
}

#[inline(always)]
unsafe fn blend_ch_u16x8(
    mode: FastBlendMode,
    dc: uint16x8_t,
    sc: uint16x8_t,
    da: uint16x8_t,
    sa: uint16x8_t,
    inv_da: uint16x8_t,
    inv_sa: uint16x8_t,
) -> uint8x8_t {
    let out_u16 = match mode {
        FastBlendMode::Normal => vaddq_u16(sc, div255_u16x8(vmulq_u16(dc, inv_sa))),
        FastBlendMode::Multiply => div255_u16x8(vaddq_u16(
            vaddq_u16(vmulq_u16(sc, inv_da), vmulq_u16(dc, inv_sa)),
            vmulq_u16(sc, dc),
        )),
        FastBlendMode::Screen => vqsubq_u16(vaddq_u16(sc, dc), div255_u16x8(vmulq_u16(sc, dc))),
        FastBlendMode::Overlay => {
            let base_term = vaddq_u16(
                div255_u16x8(vmulq_u16(sc, inv_da)),
                div255_u16x8(vmulq_u16(dc, inv_sa)),
            );
            let low_mask = vcleq_u16(vshlq_n_u16::<1>(dc), da);
            let low = div255_u16x8(vshlq_n_u16::<1>(vmulq_u16(sc, dc)));
            let rem_d = vsubq_u16(da, dc);
            let rem_s = vsubq_u16(sa, sc);
            let high = div255_u16x8(vsubq_u16(
                vmulq_u16(sa, da),
                vshlq_n_u16::<1>(vmulq_u16(rem_d, rem_s)),
            ));
            vaddq_u16(base_term, vbslq_u16(low_mask, low, high))
        }
    };
    vqmovn_u16(out_u16)
}

#[inline(never)]
fn composite_neon_specialized(
    dst_rgba: &mut [u8],
    src_rgba: &[u8],
    mode: FastBlendMode,
    opacity_u8: u8,
) {
    let (dst_px, _) = dst_rgba.as_chunks_mut::<4>();
    let (src_px, _) = src_rgba.as_chunks::<4>();
    let len = dst_px.len();
    let vec_len = len & !7usize;
    composite_blocks(&mut dst_px[..vec_len], &src_px[..vec_len], mode, opacity_u8);
    let mut i = vec_len;
    if i + 4 <= len {
        // vld4_u8 / vst4_u8 always touch 32 bytes, even on a 16-byte dab row.
        let mut src = [0u8; 32];
        let mut dst = [0u8; 32];
        src[..16].copy_from_slice(src_px[i..i + 4].as_flattened());
        dst[..16].copy_from_slice(dst_px[i..i + 4].as_flattened());
        composite_blocks(
            dst.as_chunks_mut::<4>().0,
            src.as_chunks::<4>().0,
            mode,
            opacity_u8,
        );
        dst_px[i..i + 4]
            .as_flattened_mut()
            .copy_from_slice(&dst[..16]);
        i += 4;
    }
    for (d, &s) in dst_px[i..].iter_mut().zip(src_px[i..].iter()) {
        composite_pixel_premul_scalar(d, s, mode, opacity_u8);
    }
}

#[inline(always)]
fn composite_blocks(
    dst_px: &mut [[u8; 4]],
    src_px: &[[u8; 4]],
    mode: FastBlendMode,
    opacity_u8: u8,
) {
    let vec_len = dst_px.len();
    assert!(vec_len.is_multiple_of(8) && src_px.len() >= vec_len);
    let dst_ptr = dst_px.as_mut_ptr().cast::<u8>();
    let src_ptr = src_px.as_ptr().cast::<u8>();

    // SAFETY: `aarch64` NEON은 필수 ISA이며 `i + 8 <= vec_len <= len` 경계를 보장한다.
    unsafe {
        let v255 = vdupq_n_u16(255);
        let op_v = vdupq_n_u16(u16::from(opacity_u8));
        let fast_opaque_normal = mode == FastBlendMode::Normal && opacity_u8 == 255;
        let mut i = 0usize;
        while i < vec_len {
            let off = i * 4;
            let s = vld4_u8(src_ptr.add(off));
            if vmaxv_u8(s.3) == 0 {
                i += 8;
                continue;
            }
            if fast_opaque_normal && vminv_u8(s.3) == 255 {
                vst4_u8(dst_ptr.add(off), s);
                i += 8;
                continue;
            }
            let d = vld4_u8(dst_ptr.add(off));
            let sa0_mask = vtstq_u16(vmovl_u8(s.3), v255);

            let (sr_raw, sg_raw, sb_raw, sa) = if opacity_u8 == 255 {
                (vmovl_u8(s.0), vmovl_u8(s.1), vmovl_u8(s.2), vmovl_u8(s.3))
            } else {
                (
                    div255_u16x8(vmulq_u16(vmovl_u8(s.0), op_v)),
                    div255_u16x8(vmulq_u16(vmovl_u8(s.1), op_v)),
                    div255_u16x8(vmulq_u16(vmovl_u8(s.2), op_v)),
                    div255_u16x8(vmulq_u16(vmovl_u8(s.3), op_v)),
                )
            };
            let sr = vminq_u16(sr_raw, sa);
            let sg = vminq_u16(sg_raw, sa);
            let sb = vminq_u16(sb_raw, sa);

            let da = vmovl_u8(d.3);
            let dr = vminq_u16(vmovl_u8(d.0), da);
            let dg = vminq_u16(vmovl_u8(d.1), da);
            let db = vminq_u16(vmovl_u8(d.2), da);

            let inv_sa = vsubq_u16(v255, sa);
            let inv_da = vsubq_u16(v255, da);

            let out_r = blend_ch_u16x8(mode, dr, sr, da, sa, inv_da, inv_sa);
            let out_g = blend_ch_u16x8(mode, dg, sg, da, sa, inv_da, inv_sa);
            let out_b = blend_ch_u16x8(mode, db, sb, da, sa, inv_da, inv_sa);
            let out_a = vqmovn_u16(vaddq_u16(sa, div255_u16x8(vmulq_u16(da, inv_sa))));

            let sa_nz8 = vmovn_u16(sa0_mask);
            vst4_u8(
                dst_ptr.add(off),
                uint8x8x4_t(
                    vbsl_u8(sa_nz8, out_r, d.0),
                    vbsl_u8(sa_nz8, out_g, d.1),
                    vbsl_u8(sa_nz8, out_b, d.2),
                    vbsl_u8(sa_nz8, out_a, d.3),
                ),
            );
            i += 8;
        }
    }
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
    match mode {
        FastBlendMode::Normal => {
            composite_neon_specialized(dst_rgba, src_rgba, FastBlendMode::Normal, opacity_u8);
        }
        FastBlendMode::Multiply => {
            composite_neon_specialized(dst_rgba, src_rgba, FastBlendMode::Multiply, opacity_u8);
        }
        FastBlendMode::Screen => {
            composite_neon_specialized(dst_rgba, src_rgba, FastBlendMode::Screen, opacity_u8);
        }
        FastBlendMode::Overlay => {
            composite_neon_specialized(dst_rgba, src_rgba, FastBlendMode::Overlay, opacity_u8);
        }
    }
}

/// 4샘플 병렬 NEON Catmull-Rom 큐빅 스플라인 평가기.
#[allow(clippy::too_many_arguments)]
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
    // SAFETY: `aarch64` NEON 필수 지원, 고정 크기 스택 배열 경계 보장.
    unsafe {
        let t = vld1q_f32(t_vals.as_ptr());
        let half = vdupq_n_f32(0.5);
        let x = vmulq_f32(
            half,
            vaddq_f32(
                vdupq_n_f32(c0x),
                vmulq_f32(
                    t,
                    vaddq_f32(
                        vdupq_n_f32(c1x),
                        vmulq_f32(
                            t,
                            vaddq_f32(vdupq_n_f32(c2x), vmulq_f32(t, vdupq_n_f32(c3x))),
                        ),
                    ),
                ),
            ),
        );
        let y = vmulq_f32(
            half,
            vaddq_f32(
                vdupq_n_f32(c0y),
                vmulq_f32(
                    t,
                    vaddq_f32(
                        vdupq_n_f32(c1y),
                        vmulq_f32(
                            t,
                            vaddq_f32(vdupq_n_f32(c2y), vmulq_f32(t, vdupq_n_f32(c3y))),
                        ),
                    ),
                ),
            ),
        );
        vst2q_f32(out_xy.as_mut_ptr(), float32x4x2_t(x, y));
    }
}
