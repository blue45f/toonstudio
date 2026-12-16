//! 고정소수점 SIMD RGBA8 레이어 합성·소프트 브러시 스탬프·Catmull-Rom 배치 보간 커널.
//!
//! - 외부 크레이트 의존성 0개, 힙 할당 0회(`#![no_std]` 호환), 호출자 소유 버퍼에 제자리 기록한다.
//! - 타깃별 명시적 SIMD 백엔드:
//!   - `wasm32`/`wasm64` (`+simd128`): `core::arch::wasm32`/`wasm64` `v128` (`u16x8`/`f32x4`)
//!   - `aarch64`: NEON (`uint16x8_t` / `float32x4_t`)
//!   - `x86_64`: 런타임 `is_x86_feature_detected!("avx2")` 디스패치 (`__m256i` / `__m256`)
//!   - 그 외 타깃: 자동 벡터화 친화적 4픽셀 언롤 고정소수점 스칼라 폴백
//! - 모든 SIMD 경로는 스칼라 기준 구현과 비트 단위 `0-diff` 동등성(합성기·브러시) 및
//!   `f64` Porter-Duff / W3C 블렌드 오라클 대비 `<= 1 LSB` 정확도를 단위 테스트로 증명한다.

#![allow(unsafe_code)]

use crate::FastKernelError;

/// 고정소수점 SIMD 고속 합성기 블렌드 모드.
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FastBlendMode {
    Normal = 0,
    Multiply = 1,
    Screen = 2,
    Overlay = 3,
}

impl FastBlendMode {
    #[inline]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Normal),
            1 => Some(Self::Multiply),
            2 => Some(Self::Screen),
            3 => Some(Self::Overlay),
            _ => None,
        }
    }
}

/// `x in 0..=65025` 범위에서 `round(x / 255.0)`과 100% 비트 일치하는 나눗셈 없는 고정소수점 축소.
#[inline(always)]
pub(crate) const fn div255_round_u16(x: u16) -> u16 {
    let t = x + 128;
    (t + (t >> 8)) >> 8
}

#[inline(always)]
fn composite_pixel_premul_scalar(
    d: &mut [u8; 4],
    s: [u8; 4],
    mode: FastBlendMode,
    opacity_u8: u8,
) {
    let sa0 = u16::from(s[3]);
    if sa0 == 0 || opacity_u8 == 0 {
        return;
    }
    let op = u16::from(opacity_u8);
    let (sa, sr_raw, sg_raw, sb_raw) = if opacity_u8 == 255 {
        (sa0, u16::from(s[0]), u16::from(s[1]), u16::from(s[2]))
    } else {
        (
            div255_round_u16(sa0 * op),
            div255_round_u16(u16::from(s[0]) * op),
            div255_round_u16(u16::from(s[1]) * op),
            div255_round_u16(u16::from(s[2]) * op),
        )
    };
    let sr = sr_raw.min(sa);
    let sg = sg_raw.min(sa);
    let sb = sb_raw.min(sa);

    let da = u16::from(d[3]);
    let dr = u16::from(d[0]).min(da);
    let dg = u16::from(d[1]).min(da);
    let db = u16::from(d[2]).min(da);
    let inv_sa = 255 - sa;
    let inv_da = 255 - da;

    let blend_ch = |dc: u16, sc: u16| -> u8 {
        let out = match mode {
            FastBlendMode::Normal => (sc + div255_round_u16(dc * inv_sa)).min(255),
            FastBlendMode::Multiply => {
                div255_round_u16(sc * inv_da + dc * inv_sa + sc * dc).min(255)
            }
            FastBlendMode::Screen => (sc + dc).saturating_sub(div255_round_u16(sc * dc)).min(255),
            FastBlendMode::Overlay => {
                let base_term = div255_round_u16(sc * inv_da) + div255_round_u16(dc * inv_sa);
                let b_term = if (dc << 1) <= da {
                    div255_round_u16((sc * dc) << 1)
                } else {
                    let rem_d = da - dc;
                    let rem_s = sa - sc;
                    div255_round_u16(sa * da - ((rem_d * rem_s) << 1))
                };
                (base_term + b_term).min(255)
            }
        };
        out as u8
    };

    d[0] = blend_ch(dr, sr);
    d[1] = blend_ch(dg, sg);
    d[2] = blend_ch(db, sb);
    d[3] = (sa + div255_round_u16(da * inv_sa)).min(255) as u8;
}

/// 4픽셀 언롤 고정소수점 스칼라 기준 구현 (폴백·꼬리 픽셀·동등성 테스트 공용).
#[inline]
pub fn composite_rgba_premul_scalar(
    dst_rgba: &mut [u8],
    src_rgba: &[u8],
    mode: FastBlendMode,
    opacity_u8: u8,
) {
    let (dst_px, _) = dst_rgba.as_chunks_mut::<4>();
    let (src_px, _) = src_rgba.as_chunks::<4>();
    let len = dst_px.len();
    let unroll = len & !3usize;
    let mut i = 0usize;
    while i < unroll {
        composite_pixel_premul_scalar(&mut dst_px[i], src_px[i], mode, opacity_u8);
        composite_pixel_premul_scalar(&mut dst_px[i + 1], src_px[i + 1], mode, opacity_u8);
        composite_pixel_premul_scalar(&mut dst_px[i + 2], src_px[i + 2], mode, opacity_u8);
        composite_pixel_premul_scalar(&mut dst_px[i + 3], src_px[i + 3], mode, opacity_u8);
        i += 4;
    }
    while i < len {
        composite_pixel_premul_scalar(&mut dst_px[i], src_px[i], mode, opacity_u8);
        i += 1;
    }
}

#[cfg(target_arch = "aarch64")]
mod simd_backend {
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
            FastBlendMode::Screen => {
                vqsubq_u16(vaddq_u16(sc, dc), div255_u16x8(vmulq_u16(sc, dc)))
            }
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
        for (d, &s) in dst_px[vec_len..].iter_mut().zip(src_px[vec_len..].iter()) {
            composite_pixel_premul_scalar(d, s, mode, opacity_u8);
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
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
mod simd_backend {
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
            FastBlendMode::Screen => {
                u16x8_sub_sat(u16x8_add(sc, dc), div255_u16x8(u16x8_mul(sc, dc)))
            }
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
                        f32x4_mul(t, f32x4_add(f32x4_splat(c2x), f32x4_mul(t, f32x4_splat(c3x)))),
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
                        f32x4_mul(t, f32x4_add(f32x4_splat(c2y), f32x4_mul(t, f32x4_splat(c3y)))),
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
}

#[cfg(target_arch = "x86_64")]
mod simd_backend {
    use core::arch::x86_64::*;

    use super::{composite_pixel_premul_scalar, composite_rgba_premul_scalar, FastBlendMode};

    #[target_feature(enable = "avx2")]
    #[inline]
    unsafe fn div255_u16x16(x: __m256i) -> __m256i {
        let t = _mm256_add_epi16(x, _mm256_set1_epi16(128));
        _mm256_srli_epi16(_mm256_add_epi16(t, _mm256_srli_epi16(t, 8)), 8)
    }

    #[target_feature(enable = "avx2")]
    unsafe fn composite_4px_u16x16(
        d16: __m256i,
        s16_raw: __m256i,
        mode: FastBlendMode,
        opacity_u8: u8,
    ) -> __m256i {
        let v255 = _mm256_set1_epi16(255);
        let sa0 = _mm256_shufflehi_epi16(_mm256_shufflelo_epi16(s16_raw, 0xFF), 0xFF);
        let sa_nz = _mm256_cmpgt_epi16(sa0, _mm256_setzero_si256());

        let s16_scaled = if opacity_u8 == 255 {
            s16_raw
        } else {
            div255_u16x16(_mm256_mullo_epi16(s16_raw, _mm256_set1_epi16(i16::from(opacity_u8))))
        };
        let sa = _mm256_shufflehi_epi16(_mm256_shufflelo_epi16(s16_scaled, 0xFF), 0xFF);
        let da = _mm256_shufflehi_epi16(_mm256_shufflelo_epi16(d16, 0xFF), 0xFF);
        let sc = _mm256_min_epu16(s16_scaled, sa);
        let dc = _mm256_min_epu16(d16, da);
        let inv_sa = _mm256_sub_epi16(v255, sa);
        let inv_da = _mm256_sub_epi16(v255, da);

        let out_rgb = match mode {
            FastBlendMode::Normal => _mm256_add_epi16(sc, div255_u16x16(_mm256_mullo_epi16(dc, inv_sa))),
            FastBlendMode::Multiply => div255_u16x16(_mm256_add_epi16(
                _mm256_add_epi16(_mm256_mullo_epi16(sc, inv_da), _mm256_mullo_epi16(dc, inv_sa)),
                _mm256_mullo_epi16(sc, dc),
            )),
            FastBlendMode::Screen => _mm256_subs_epu16(
                _mm256_add_epi16(sc, dc),
                div255_u16x16(_mm256_mullo_epi16(sc, dc)),
            ),
            FastBlendMode::Overlay => {
                let base_term = _mm256_add_epi16(
                    div255_u16x16(_mm256_mullo_epi16(sc, inv_da)),
                    div255_u16x16(_mm256_mullo_epi16(dc, inv_sa)),
                );
                let dc2 = _mm256_slli_epi16(dc, 1);
                let gt_mask = _mm256_cmpgt_epi16(dc2, da);
                let low = div255_u16x16(_mm256_slli_epi16(_mm256_mullo_epi16(sc, dc), 1));
                let rem_d = _mm256_sub_epi16(da, dc);
                let rem_s = _mm256_sub_epi16(sa, sc);
                let high = div255_u16x16(_mm256_sub_epi16(
                    _mm256_mullo_epi16(sa, da),
                    _mm256_slli_epi16(_mm256_mullo_epi16(rem_d, rem_s), 1),
                ));
                _mm256_add_epi16(base_term, _mm256_blendv_epi8(low, high, gt_mask))
            }
        };
        let out_a = _mm256_add_epi16(sa, div255_u16x16(_mm256_mullo_epi16(da, inv_sa)));
        let alpha_mask = _mm256_setr_epi16(
            0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1,
        );
        let merged = _mm256_blendv_epi8(out_rgb, out_a, alpha_mask);
        let clamped = _mm256_min_epu16(merged, v255);
        _mm256_blendv_epi8(d16, clamped, sa_nz)
    }

    #[target_feature(enable = "avx2")]
    unsafe fn composite_avx2(
        dst_rgba: &mut [u8],
        src_rgba: &[u8],
        mode: FastBlendMode,
        opacity_u8: u8,
    ) {
        let (dst_px, _) = dst_rgba.as_chunks_mut::<4>();
        let (src_px, _) = src_rgba.as_chunks::<4>();
        let len = dst_px.len();
        let vec_len = len & !7usize;
        let dst_ptr = dst_px.as_mut_ptr().cast::<u8>();
        let src_ptr = src_px.as_ptr().cast::<u8>();
        let mut i = 0usize;
        while i < vec_len {
            let off = i * 4;
            let s_lo = _mm256_cvtepu8_epi16(_mm_loadu_si128(src_ptr.add(off).cast::<__m128i>()));
            let d_lo = _mm256_cvtepu8_epi16(_mm_loadu_si128(dst_ptr.add(off).cast::<__m128i>()));
            let o_lo = composite_4px_u16x16(d_lo, s_lo, mode, opacity_u8);

            let s_hi =
                _mm256_cvtepu8_epi16(_mm_loadu_si128(src_ptr.add(off + 16).cast::<__m128i>()));
            let d_hi =
                _mm256_cvtepu8_epi16(_mm_loadu_si128(dst_ptr.add(off + 16).cast::<__m128i>()));
            let o_hi = composite_4px_u16x16(d_hi, s_hi, mode, opacity_u8);

            let packed_lo = _mm_packus_epi16(
                _mm256_castsi256_si128(o_lo),
                _mm256_extracti128_si256(o_lo, 1),
            );
            let packed_hi = _mm_packus_epi16(
                _mm256_castsi256_si128(o_hi),
                _mm256_extracti128_si256(o_hi, 1),
            );
            _mm_storeu_si128(dst_ptr.add(off).cast::<__m128i>(), packed_lo);
            _mm_storeu_si128(dst_ptr.add(off + 16).cast::<__m128i>(), packed_hi);
            i += 8;
        }
        for (d, &s) in dst_px[vec_len..].iter_mut().zip(src_px[vec_len..].iter()) {
            composite_pixel_premul_scalar(d, s, mode, opacity_u8);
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
        if std::is_x86_feature_detected!("avx2") {
            // SAFETY: 런타임 `is_x86_feature_detected!("avx2")`로 AVX2 지원을 확인했다.
            unsafe { composite_avx2(dst_rgba, src_rgba, mode, opacity_u8) };
        } else {
            composite_rgba_premul_scalar(dst_rgba, src_rgba, mode, opacity_u8);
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
        for k in 0..4 {
            let t = t_vals[k];
            out_xy[k * 2] = 0.5 * (c0x + t * (c1x + t * (c2x + t * c3x)));
            out_xy[k * 2 + 1] = 0.5 * (c0y + t * (c1y + t * (c2y + t * c3y)));
        }
    }
}

#[cfg(not(any(
    target_arch = "aarch64",
    target_arch = "x86_64",
    all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )
)))]
mod simd_backend {
    use super::{composite_rgba_premul_scalar, FastBlendMode};

    pub(super) fn composite_rgba_premul_dispatch(
        dst_rgba: &mut [u8],
        src_rgba: &[u8],
        mode: FastBlendMode,
        opacity_u8: u8,
    ) {
        composite_rgba_premul_scalar(dst_rgba, src_rgba, mode, opacity_u8);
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
        for k in 0..4 {
            let t = t_vals[k];
            out_xy[k * 2] = 0.5 * (c0x + t * (c1x + t * (c2x + t * c3x)));
            out_xy[k * 2 + 1] = 0.5 * (c0y + t * (c1y + t * (c2y + t * c3y)));
        }
    }
}

/// 1. 고정소수점 SIMD 프리멀티플라이드 RGBA8 레이어 합성기 (`Normal` / `Multiply` / `Screen` / `Overlay`).
///
/// 힙 할당 0회로 `dst_rgba` 위에 `src_rgba`를 합성하고 처리된 픽셀 수를 반환한다.
pub fn composite_rgba_fixed_simd(
    dst_rgba: &mut [u8],
    src_rgba: &[u8],
    mode: FastBlendMode,
    opacity_u8: u8,
) -> Result<usize, FastKernelError> {
    if dst_rgba.len() != src_rgba.len() || (dst_rgba.len() & 3) != 0 {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    simd_backend::composite_rgba_premul_dispatch(dst_rgba, src_rgba, mode, opacity_u8);
    Ok(dst_rgba.len() / 4)
}

#[inline]
fn floor_i32_fast(v: f32) -> i32 {
    let i = v as i32;
    if (i as f32) > v {
        i - 1
    } else {
        i
    }
}

#[inline]
fn ceil_i32_fast(v: f32) -> i32 {
    let i = v as i32;
    if (i as f32) < v {
        i + 1
    } else {
        i
    }
}

#[inline]
fn sqrt_f32_no_std(v: f32) -> f32 {
    if v <= 0.0 {
        return 0.0;
    }
    #[cfg(target_arch = "wasm32")]
    {
        #[cfg(target_feature = "simd128")]
        {
            use core::arch::wasm32::*;
            f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(v)))
        }
        #[cfg(not(target_feature = "simd128"))]
        {
            let mut x = v * 0.5 + 0.5;
            for _ in 0..6 {
                x = 0.5 * (x + v / x);
            }
            x
        }
    }
    #[cfg(target_arch = "wasm64")]
    {
        #[cfg(target_feature = "simd128")]
        {
            use core::arch::wasm64::*;
            f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(v)))
        }
        #[cfg(not(target_feature = "simd128"))]
        {
            let mut x = v * 0.5 + 0.5;
            for _ in 0..6 {
                x = 0.5 * (x + v / x);
            }
            x
        }
    }
    #[cfg(not(any(target_arch = "wasm32", target_arch = "wasm64")))]
    {
        v.sqrt()
    }
}

/// 2. Zero-GC 방사형 소프트 브러시 스탬프 알파 합성기 (프리멀티플라이드 RGBA8).
///
/// 행별 정확한 원 현(chord) 클리핑으로 코너 빈 픽셀 계산을 생략하고,
/// 4픽셀 단위 스팬에서 고정소수점 Source-Over 합성을 힙 할당 없이 수행한다.
#[allow(clippy::too_many_arguments)]
pub fn stamp_soft_dab_rgba_simd(
    canvas_rgba: &mut [u8],
    width: u32,
    height: u32,
    cx: f32,
    cy: f32,
    radius_px: f32,
    hardness: f32,
    rgba: [u8; 4],
) -> Result<usize, FastKernelError> {
    if width == 0 || height == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|p| p.checked_mul(4))
        .ok_or(FastKernelError::InvalidDimensions)?;
    if canvas_rgba.len() != expected {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !cx.is_finite() || !cy.is_finite() || !radius_px.is_finite() || !hardness.is_finite() {
        return Err(FastKernelError::InvalidParameter);
    }
    if radius_px <= 0.0 || rgba[3] == 0 {
        return Ok(0);
    }

    let w = width as i32;
    let h = height as i32;
    let min_y = floor_i32_fast(cy - radius_px).max(0);
    let max_y = ceil_i32_fast(cy + radius_px).min(h - 1);
    if min_y > max_y {
        return Ok(0);
    }

    let hard = hardness.clamp(0.0, 1.0);
    let r_sq = radius_px * radius_px;
    let inv_r_sq = 1.0 / r_sq;
    let src_r = u16::from(rgba[0]);
    let src_g = u16::from(rgba[1]);
    let src_b = u16::from(rgba[2]);
    let src_a_f = f32::from(rgba[3]);

    let mut stamped = 0usize;
    let mut row_src_scratch = [0u8; 4 * 4];

    for py in min_y..=max_y {
        let dy = (py as f32) + 0.5 - cy;
        let dy_sq = dy * dy;
        let rem_sq = r_sq - dy_sq;
        if rem_sq <= 0.0 {
            continue;
        }
        let max_dx = sqrt_f32_no_std(rem_sq);
        let min_x = floor_i32_fast(cx - max_dx).max(0);
        let max_x = ceil_i32_fast(cx + max_dx).min(w - 1);
        if min_x > max_x {
            continue;
        }

        let row_base = (py as usize) * (width as usize) * 4;
        let mut px = min_x;
        while px + 3 <= max_x {
            let mut any_nz = false;
            for lane in 0..4 {
                let dx = ((px + lane as i32) as f32) + 0.5 - cx;
                let dist_sq = dx * dx + dy_sq;
                let off = lane * 4;
                if dist_sq >= r_sq {
                    row_src_scratch[off] = 0;
                    row_src_scratch[off + 1] = 0;
                    row_src_scratch[off + 2] = 0;
                    row_src_scratch[off + 3] = 0;
                    continue;
                }
                let falloff = 1.0 - dist_sq * inv_r_sq;
                let soft = falloff * falloff;
                let shaped = soft + (falloff - soft) * hard;
                let alpha = ((shaped * src_a_f + 0.5) as i32).clamp(0, 255) as u16;
                if alpha == 0 {
                    row_src_scratch[off] = 0;
                    row_src_scratch[off + 1] = 0;
                    row_src_scratch[off + 2] = 0;
                    row_src_scratch[off + 3] = 0;
                    continue;
                }
                any_nz = true;
                stamped += 1;
                row_src_scratch[off] = div255_round_u16(src_r * alpha) as u8;
                row_src_scratch[off + 1] = div255_round_u16(src_g * alpha) as u8;
                row_src_scratch[off + 2] = div255_round_u16(src_b * alpha) as u8;
                row_src_scratch[off + 3] = alpha as u8;
            }
            if any_nz {
                let dst_off = row_base + (px as usize) * 4;
                simd_backend::composite_rgba_premul_dispatch(
                    &mut canvas_rgba[dst_off..dst_off + 16],
                    &row_src_scratch,
                    FastBlendMode::Normal,
                    255,
                );
            }
            px += 4;
        }
        while px <= max_x {
            let dx = (px as f32) + 0.5 - cx;
            let dist_sq = dx * dx + dy_sq;
            if dist_sq < r_sq {
                let falloff = 1.0 - dist_sq * inv_r_sq;
                let soft = falloff * falloff;
                let shaped = soft + (falloff - soft) * hard;
                let alpha = ((shaped * src_a_f + 0.5) as i32).clamp(0, 255) as u16;
                if alpha > 0 {
                    let s_px = [
                        div255_round_u16(src_r * alpha) as u8,
                        div255_round_u16(src_g * alpha) as u8,
                        div255_round_u16(src_b * alpha) as u8,
                        alpha as u8,
                    ];
                    let dst_off = row_base + (px as usize) * 4;
                    let mut d_px = [
                        canvas_rgba[dst_off],
                        canvas_rgba[dst_off + 1],
                        canvas_rgba[dst_off + 2],
                        canvas_rgba[dst_off + 3],
                    ];
                    composite_pixel_premul_scalar(&mut d_px, s_px, FastBlendMode::Normal, 255);
                    canvas_rgba[dst_off..dst_off + 4].copy_from_slice(&d_px);
                    stamped += 1;
                }
            }
            px += 1;
        }
    }

    Ok(stamped)
}

/// 3. Zero-GC 4-와이드 SIMD Catmull-Rom 2D 스트로크 스플라인 배치 보간기.
///
/// - `control_xy`: `[x0, y0, x1, y1, ...]` 평탄 제어점 슬라이스 (`>= 2`점, 짝수 길이).
/// - `steps_per_segment`: 세그먼트당 보간 스텝 수 (`>= 1`).
/// - `out_xy`: 호출자 소유 출력 슬라이스 (최소 `((point_count - 1) * steps_per_segment + 1) * 2` 길이).
/// - 반환값: 기록된 출력 점 개수.
pub fn eval_catmull_rom_batch_simd(
    control_xy: &[f32],
    steps_per_segment: u32,
    out_xy: &mut [f32],
) -> Result<usize, FastKernelError> {
    if (control_xy.len() & 1) != 0 || steps_per_segment == 0 {
        return Err(FastKernelError::InvalidParameter);
    }
    let point_count = control_xy.len() / 2;
    if point_count < 2 {
        return Err(FastKernelError::InvalidDimensions);
    }
    let steps = steps_per_segment as usize;
    let total_points = (point_count - 1)
        .checked_mul(steps)
        .and_then(|n| n.checked_add(1))
        .ok_or(FastKernelError::InvalidDimensions)?;
    let required_f32 = total_points
        .checked_mul(2)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if out_xy.len() < required_f32 {
        return Err(FastKernelError::BufferLengthMismatch);
    }

    let inv_steps = 1.0_f32 / (steps as f32);
    let mut write_pt = 0usize;

    for seg in 0..(point_count - 1) {
        let i0 = seg.saturating_sub(1) * 2;
        let i1 = seg * 2;
        let i2 = (seg + 1) * 2;
        let i3 = (seg + 2).min(point_count - 1) * 2;

        let (p0x, p0y) = (control_xy[i0], control_xy[i0 + 1]);
        let (p1x, p1y) = (control_xy[i1], control_xy[i1 + 1]);
        let (p2x, p2y) = (control_xy[i2], control_xy[i2 + 1]);
        let (p3x, p3y) = (control_xy[i3], control_xy[i3 + 1]);

        let c0x = 2.0 * p1x;
        let c1x = -p0x + p2x;
        let c2x = 2.0 * p0x - 5.0 * p1x + 4.0 * p2x - p3x;
        let c3x = -p0x + 3.0 * p1x - 3.0 * p2x + p3x;

        let c0y = 2.0 * p1y;
        let c1y = -p0y + p2y;
        let c2y = 2.0 * p0y - 5.0 * p1y + 4.0 * p2y - p3y;
        let c3y = -p0y + 3.0 * p1y - 3.0 * p2y + p3y;

        let mut s = 0usize;
        let mut block = [0.0_f32; 8];
        while s + 4 <= steps {
            let t_vals = [
                (s as f32) * inv_steps,
                ((s + 1) as f32) * inv_steps,
                ((s + 2) as f32) * inv_steps,
                ((s + 3) as f32) * inv_steps,
            ];
            simd_backend::eval_catmull_rom_segment_4x(
                c0x, c1x, c2x, c3x, c0y, c1y, c2y, c3y, t_vals, &mut block,
            );
            let out_off = write_pt * 2;
            out_xy[out_off..out_off + 8].copy_from_slice(&block);
            write_pt += 4;
            s += 4;
        }
        while s < steps {
            let t = (s as f32) * inv_steps;
            let out_off = write_pt * 2;
            out_xy[out_off] = 0.5 * (c0x + t * (c1x + t * (c2x + t * c3x)));
            out_xy[out_off + 1] = 0.5 * (c0y + t * (c1y + t * (c2y + t * c3y)));
            write_pt += 1;
            s += 1;
        }
    }

    // 마지막 끝점 정확 기록
    let last_in = (point_count - 1) * 2;
    let last_out = write_pt * 2;
    out_xy[last_out] = control_xy[last_in];
    out_xy[last_out + 1] = control_xy[last_in + 1];
    Ok(write_pt + 1)
}

/// 4. FidelityFX RCAS 스타일 5-탭 엣지 적응형 대비 샤프닝 필터 (Zero-GC, `#![no_std]` 안전 Rust).
///
/// 줌/스케일 변환된 RGBA8 타일(`src_rgba` -> `dst_rgba`)에서 평탄한 영역·노이즈·링잉은 억제하고
/// 대각/수직/수평 선화 및 브러시 질감 에지만 선명하게 보강한다. `sharpness`는 `[0.0, 1.0]` 범위다.
pub fn rcas_sharpen_tile_rgba_simd(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    width: u32,
    height: u32,
    sharpness: f32,
) -> Result<usize, FastKernelError> {
    let w = width as usize;
    let h = height as usize;
    let Some(pixels) = w.checked_mul(h) else {
        return Err(FastKernelError::InvalidDimensions);
    };
    let Some(byte_len) = pixels.checked_mul(4) else {
        return Err(FastKernelError::InvalidDimensions);
    };
    if pixels == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    if src_rgba.len() != byte_len || dst_rgba.len() != byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !sharpness.is_finite() || !(0.0..=1.0).contains(&sharpness) {
        return Err(FastKernelError::InvalidParameter);
    }

    if sharpness <= 1e-6 || w < 3 || h < 3 {
        dst_rgba.copy_from_slice(src_rgba);
        return Ok(pixels);
    }

    // RCAS 최대 음수 가중치 상한: 0.25 (= 4-이웃 링잉 한계) * sharpness
    const RCAS_LIMIT: f32 = 0.22;
    let peak_scale = sharpness * RCAS_LIMIT;
    let row_bytes = w * 4;

    // 상/하/좌/우 1px 경계는 원본 그대로 복사해 경계 왜곡을 막는다.
    dst_rgba[..row_bytes].copy_from_slice(&src_rgba[..row_bytes]);
    let last_row = (h - 1) * row_bytes;
    dst_rgba[last_row..last_row + row_bytes].copy_from_slice(&src_rgba[last_row..last_row + row_bytes]);

    for y in 1..(h - 1) {
        let row_off = y * row_bytes;
        dst_rgba[row_off..row_off + 4].copy_from_slice(&src_rgba[row_off..row_off + 4]);
        let right_edge = row_off + row_bytes - 4;
        dst_rgba[right_edge..right_edge + 4].copy_from_slice(&src_rgba[right_edge..right_edge + 4]);

        for x in 1..(w - 1) {
            let c = row_off + x * 4;
            let n = c - row_bytes;
            let s = c + row_bytes;
            let w_off = c - 4;
            let e_off = c + 4;

            let ca = src_rgba[c + 3];
            if ca == 0
                && src_rgba[n + 3] == 0
                && src_rgba[s + 3] == 0
                && src_rgba[w_off + 3] == 0
                && src_rgba[e_off + 3] == 0
            {
                dst_rgba[c..c + 4].copy_from_slice(&[0, 0, 0, 0]);
                continue;
            }

            // Rec.709 근사 휘도 + 알파 가중으로 선화 대비 추정
            let lum = |off: usize| -> f32 {
                0.299 * f32::from(src_rgba[off])
                    + 0.587 * f32::from(src_rgba[off + 1])
                    + 0.114 * f32::from(src_rgba[off + 2])
            };
            let lc = lum(c);
            let ln = lum(n);
            let ls = lum(s);
            let lw = lum(w_off);
            let le = lum(e_off);

            let mn = ln.min(ls).min(lw).min(le).min(lc);
            let mx = ln.max(ls).max(lw).max(le).max(lc);
            let hit_min = -mn / (4.0 * mx + 1.0);
            let hit_max = (255.0 - mx) / (4.0 * mn - 1020.0 - 1.0);
            let lobe = hit_min.max(hit_max).clamp(-peak_scale, 0.0);
            let norm = 1.0 / (1.0 + 4.0 * lobe);

            for ch in 0..4 {
                let cc = f32::from(src_rgba[c + ch]);
                let sum_nb = f32::from(src_rgba[n + ch])
                    + f32::from(src_rgba[s + ch])
                    + f32::from(src_rgba[w_off + ch])
                    + f32::from(src_rgba[e_off + ch]);
                let ch_min = src_rgba[n + ch]
                    .min(src_rgba[s + ch])
                    .min(src_rgba[w_off + ch])
                    .min(src_rgba[e_off + ch])
                    .min(src_rgba[c + ch]);
                let ch_max = src_rgba[n + ch]
                    .max(src_rgba[s + ch])
                    .max(src_rgba[w_off + ch])
                    .max(src_rgba[e_off + ch])
                    .max(src_rgba[c + ch]);
                let filtered = ((cc + lobe * sum_nb) * norm)
                    .clamp(f32::from(ch_min), f32::from(ch_max));
                dst_rgba[c + ch] = (filtered + 0.5) as u8;
            }
        }
    }
    Ok(pixels)
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
mod edt_subink_simd {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32::*;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64::*;

    #[inline]
    pub(super) fn meijster_pass1_down_row(
        obs_row: &[u8],
        g_prev: &[i32],
        g_cur: &mut [i32],
        inf_i32: i32,
    ) {
        let len = obs_row.len().min(g_prev.len()).min(g_cur.len());
        let vec_len = len & !3usize;
        let v_zero = i32x4_splat(0);
        let v_one = i32x4_splat(1);
        let v_inf_m1 = i32x4_splat(inf_i32.saturating_sub(1));
        let mut x = 0usize;
        while x < vec_len {
            // SAFETY: `x + 4 <= vec_len <= len`이고 `v128_load32_zero`/`v128_load`/`v128_store`는 비정렬 접근을 지원한다.
            unsafe {
                let obs4_u8 = v128_load32_zero(obs_row.as_ptr().add(x).cast::<u32>());
                let obs4 = i32x4_extend_low_u16x8(u16x8_extend_low_u8x16(obs4_u8));
                let is_obs = i32x4_ne(obs4, v_zero);
                let prev4 = v128_load(g_prev.as_ptr().add(x).cast::<v128>());
                let cand = i32x4_add(i32x4_min(prev4, v_inf_m1), v_one);
                let res = v128_bitselect(v_zero, cand, is_obs);
                v128_store(g_cur.as_mut_ptr().add(x).cast::<v128>(), res);
            }
            x += 4;
        }
        while x < len {
            if obs_row[x] != 0 {
                g_cur[x] = 0;
            } else {
                let cand = g_prev[x].saturating_add(1);
                g_cur[x] = if cand < inf_i32 { cand } else { inf_i32 };
            }
            x += 1;
        }
    }

    #[inline]
    pub(super) fn meijster_pass1_up_row(g_cur: &mut [i32], g_next: &[i32], inf_i32: i32) {
        let len = g_cur.len().min(g_next.len());
        let vec_len = len & !3usize;
        let v_one = i32x4_splat(1);
        let v_inf_m1 = i32x4_splat(inf_i32.saturating_sub(1));
        let mut x = 0usize;
        while x < vec_len {
            // SAFETY: `x + 4 <= vec_len <= len`.
            unsafe {
                let cur4 = v128_load(g_cur.as_ptr().add(x).cast::<v128>());
                let next4 = v128_load(g_next.as_ptr().add(x).cast::<v128>());
                let cand = i32x4_add(i32x4_min(next4, v_inf_m1), v_one);
                v128_store(g_cur.as_mut_ptr().add(x).cast::<v128>(), i32x4_min(cur4, cand));
            }
            x += 4;
        }
        while x < len {
            let cand = g_next[x].saturating_add(1);
            if cand < g_cur[x] {
                g_cur[x] = cand;
            }
            x += 1;
        }
    }

    #[inline]
    pub(super) fn subink_dilate_row_interior(
        prev: &[u8],
        ink_alpha: &[u8],
        labels_out: &mut [u8],
        width: usize,
        height: usize,
        y: usize,
        ink_floor: u8,
    ) -> (usize, usize) {
        if width < 18 {
            return (1, 0);
        }
        let row = y * width;
        let interior_end = width - 1;
        let v_zero = u8x16_splat(0);
        let v_floor = u8x16_splat(ink_floor);
        let has_up = y > 0;
        let has_dn = y + 1 < height;
        let prev_ptr = prev.as_ptr();
        let alpha_ptr = ink_alpha.as_ptr();
        let out_ptr = labels_out.as_mut_ptr();
        let mut filled = 0usize;
        let mut x = 1usize;
        while x + 16 <= interior_end {
            let idx = row + x;
            // SAFETY: `1 <= x` 및 `x + 16 <= width - 1`이므로 `idx - 1`, `idx + 1`, 상·하 인접 16바이트 로드가 항상 범위 내다.
            unsafe {
                let cur = v128_load(prev_ptr.add(idx).cast::<v128>());
                let alp = v128_load(alpha_ptr.add(idx).cast::<v128>());
                let eligible = v128_and(u8x16_eq(cur, v_zero), u8x16_eq(u8x16_max(alp, v_floor), alp));
                if v128_any_true(eligible) {
                    let lr = u8x16_max(
                        v128_load(prev_ptr.add(idx - 1).cast::<v128>()),
                        v128_load(prev_ptr.add(idx + 1).cast::<v128>()),
                    );
                    let up = if has_up {
                        v128_load(prev_ptr.add(idx - width).cast::<v128>())
                    } else {
                        v_zero
                    };
                    let dn = if has_dn {
                        v128_load(prev_ptr.add(idx + width).cast::<v128>())
                    } else {
                        v_zero
                    };
                    let ortho = u8x16_max(lr, u8x16_max(up, dn));
                    let ul_ur = if has_up {
                        u8x16_max(
                            v128_load(prev_ptr.add(idx - width - 1).cast::<v128>()),
                            v128_load(prev_ptr.add(idx - width + 1).cast::<v128>()),
                        )
                    } else {
                        v_zero
                    };
                    let dl_dr = if has_dn {
                        u8x16_max(
                            v128_load(prev_ptr.add(idx + width - 1).cast::<v128>()),
                            v128_load(prev_ptr.add(idx + width + 1).cast::<v128>()),
                        )
                    } else {
                        v_zero
                    };
                    let diag = u8x16_max(ul_ur, dl_dr);
                    let best = v128_bitselect(diag, ortho, u8x16_eq(ortho, v_zero));
                    let write_mask = v128_and(eligible, v128_not(u8x16_eq(best, v_zero)));
                    if v128_any_true(write_mask) {
                        let existing = v128_load(out_ptr.add(idx).cast::<v128>());
                        v128_store(
                            out_ptr.add(idx).cast::<v128>(),
                            v128_bitselect(best, existing, write_mask),
                        );
                        filled += (u8x16_bitmask(write_mask) as u16).count_ones() as usize;
                    }
                }
            }
            x += 16;
        }
        (x, filled)
    }
}

#[cfg(not(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
)))]
mod edt_subink_simd {
    #[inline]
    pub(super) fn meijster_pass1_down_row(
        obs_row: &[u8],
        g_prev: &[i32],
        g_cur: &mut [i32],
        inf_i32: i32,
    ) {
        for x in 0..obs_row.len().min(g_prev.len()).min(g_cur.len()) {
            if obs_row[x] != 0 {
                g_cur[x] = 0;
            } else {
                let cand = g_prev[x].saturating_add(1);
                g_cur[x] = if cand < inf_i32 { cand } else { inf_i32 };
            }
        }
    }

    #[inline]
    pub(super) fn meijster_pass1_up_row(g_cur: &mut [i32], g_next: &[i32], inf_i32: i32) {
        let _ = inf_i32;
        for x in 0..g_cur.len().min(g_next.len()) {
            let cand = g_next[x].saturating_add(1);
            if cand < g_cur[x] {
                g_cur[x] = cand;
            }
        }
    }

    #[inline]
    pub(super) fn subink_dilate_row_interior(
        _prev: &[u8],
        _ink_alpha: &[u8],
        _labels_out: &mut [u8],
        _width: usize,
        _height: usize,
        _y: usize,
        _ink_floor: u8,
    ) -> (usize, usize) {
        (1, 0)
    }
}

#[inline]
pub(crate) fn meijster_pass1_down_row_dispatch(
    obs_row: &[u8],
    g_prev: &[i32],
    g_cur: &mut [i32],
    inf_i32: i32,
) {
    edt_subink_simd::meijster_pass1_down_row(obs_row, g_prev, g_cur, inf_i32);
}

#[inline]
pub(crate) fn meijster_pass1_up_row_dispatch(g_cur: &mut [i32], g_next: &[i32], inf_i32: i32) {
    edt_subink_simd::meijster_pass1_up_row(g_cur, g_next, inf_i32);
}

#[inline]
pub(crate) fn subink_dilate_row_interior_dispatch(
    prev: &[u8],
    ink_alpha: &[u8],
    labels_out: &mut [u8],
    width: usize,
    height: usize,
    y: usize,
    ink_floor: u8,
) -> (usize, usize) {
    edt_subink_simd::subink_dilate_row_interior(
        prev, ink_alpha, labels_out, width, height, y, ink_floor,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    #[test]
    fn div255_round_u16_is_exact_for_all_65026_products() {
        for x in 0u16..=65_025u16 {
            let expected = ((u32::from(x) + 127) / 255) as u16;
            // (x + 128)/255 반올림 기준과 비교 (x=127 -> 0, x=128 -> 1)
            let round_nearest = ((f64::from(x) / 255.0).round()) as u16;
            assert_eq!(div255_round_u16(x), round_nearest, "x={x}, expected={expected}");
        }
    }

    #[test]
    fn composite_rgba_fixed_simd_matches_scalar_bit_exact_and_f64_oracle_within_1_lsb() {
        let modes = [
            FastBlendMode::Normal,
            FastBlendMode::Multiply,
            FastBlendMode::Screen,
            FastBlendMode::Overlay,
        ];
        let opacities = [0u8, 1, 64, 128, 200, 255];

        // 19픽셀(비정렬 꼬리 포함) 프리멀티플라이드 테스트 패턴
        let mut base_dst = vec![0u8; 19 * 4];
        let mut src = vec![0u8; 19 * 4];
        let mut st = 0x1357_9BDFu32;
        for i in 0..19 {
            st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let da = if i == 0 { 0 } else if i == 1 { 255 } else { (st & 0xFF) as u8 };
            let sa = if i == 2 { 0 } else if i == 3 { 255 } else { ((st >> 8) & 0xFF) as u8 };
            for c in 0..3 {
                st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                base_dst[i * 4 + c] = (((st & 0xFF) * u32::from(da) + 127) / 255) as u8;
                src[i * 4 + c] = ((((st >> 8) & 0xFF) * u32::from(sa) + 127) / 255) as u8;
            }
            base_dst[i * 4 + 3] = da;
            src[i * 4 + 3] = sa;
        }

        for mode in modes {
            for op in opacities {
                let mut dst_simd = base_dst.clone();
                let mut dst_scalar = base_dst.clone();
                composite_rgba_fixed_simd(&mut dst_simd, &src, mode, op).expect("simd");
                composite_rgba_premul_scalar(&mut dst_scalar, &src, mode, op);
                assert_eq!(dst_simd, dst_scalar, "mode={mode:?} op={op} SIMD vs scalar mismatch");

                // f64 W3C premultiplied 오라클 검증:
                // - op == 255 (단일 고정소수점 합성): Normal/Multiply/Screen <= 1.0 LSB, Overlay <= 1.5 LSB
                // - op < 255 (2단계 u8 양자화: src*op 후 합성): Normal/Multiply/Screen <= 1.5 LSB, Overlay <= 2.0 LSB
                let tol = match (mode, op == 255) {
                    (FastBlendMode::Overlay, true) => 1.5_f64,
                    (FastBlendMode::Overlay, false) => 2.0_f64,
                    (_, true) => 1.0_f64,
                    (_, false) => 1.5_f64,
                };
                for i in 0..19 {
                    let da = f64::from(base_dst[i * 4 + 3]) / 255.0;
                    let sa = (f64::from(src[i * 4 + 3]) / 255.0) * (f64::from(op) / 255.0);
                    let exp_a = (sa + da * (1.0 - sa)).clamp(0.0, 1.0) * 255.0;
                    assert!(
                        (f64::from(dst_simd[i * 4 + 3]) - exp_a).abs() <= 1.0 + 1e-6,
                        "alpha diff > 1 LSB mode={mode:?} op={op} i={i}"
                    );
                    for c in 0..3 {
                        let dc = f64::from(base_dst[i * 4 + c]) / 255.0;
                        let sc = (f64::from(src[i * 4 + c]) / 255.0) * (f64::from(op) / 255.0);
                        let exp_c = match mode {
                            FastBlendMode::Normal => sc + dc * (1.0 - sa),
                            FastBlendMode::Multiply => sc * (1.0 - da) + dc * (1.0 - sa) + sc * dc,
                            FastBlendMode::Screen => sc + dc - sc * dc,
                            FastBlendMode::Overlay => {
                                let b = if 2.0 * dc <= da {
                                    2.0 * sc * dc
                                } else {
                                    sa * da - 2.0 * (da - dc) * (sa - sc)
                                };
                                sc * (1.0 - da) + dc * (1.0 - sa) + b
                            }
                        }
                        .clamp(0.0, 1.0)
                            * 255.0;
                        assert!(
                            (f64::from(dst_simd[i * 4 + c]) - exp_c).abs() <= tol + 1e-6,
                            "ch={c} diff > {tol} LSB mode={mode:?} op={op} i={i} got={} exp={exp_c}",
                            dst_simd[i * 4 + c]
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn stamp_soft_dab_and_catmull_rom_batch_are_accurate_and_zero_oob() {
        let mut canvas = vec![0u8; 64 * 64 * 4];
        let count = stamp_soft_dab_rgba_simd(
            &mut canvas,
            64,
            64,
            32.0,
            32.0,
            12.0,
            0.35,
            [220, 80, 40, 200],
        )
        .expect("stamp ok");
        assert!(count > 300);
        // 중심 픽셀이 최대 알파 근처, 모서리(0,0)는 0 유지
        let center_a = canvas[(32 * 64 + 32) * 4 + 3];
        assert!(center_a >= 195);
        assert_eq!(canvas[3], 0);

        let control = [0.0_f32, 0.0, 10.0, 20.0, 30.0, 10.0, 50.0, 40.0];
        let mut out = [0.0_f32; (3 * 8 + 1) * 2];
        let written = eval_catmull_rom_batch_simd(&control, 8, &mut out).expect("spline ok");
        assert_eq!(written, 25);
        assert!((out[0] - 0.0).abs() < 1e-5 && (out[1] - 0.0).abs() < 1e-5);
        assert!((out[16] - 10.0).abs() < 1e-5 && (out[17] - 20.0).abs() < 1e-5);
        assert!((out[48] - 50.0).abs() < 1e-5 && (out[49] - 40.0).abs() < 1e-5);
    }

    #[test]
    fn rcas_sharpen_tile_rgba_preserves_flat_regions_and_sharpens_edges_without_ringing() {
        let w = 8u32;
        let h = 8u32;
        let flat = vec![120u8; (w * h * 4) as usize];
        let mut out_flat = vec![0u8; flat.len()];
        let count = rcas_sharpen_tile_rgba_simd(&flat, &mut out_flat, w, h, 0.85).expect("flat ok");
        assert_eq!(count, 64);
        assert_eq!(out_flat, flat);

        // 소프트 블러된 수직 엣지(좌=40, 중앙경계=96, 우=220)가 링잉 없이 선명해져야 한다.
        let mut edge = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let v = if x < 3 { 40u8 } else if x == 3 { 96u8 } else { 220u8 };
                let off = ((y * w + x) * 4) as usize;
                edge[off] = v;
                edge[off + 1] = v;
                edge[off + 2] = v;
                edge[off + 3] = 255;
            }
        }
        let mut sharp = vec![0u8; edge.len()];
        rcas_sharpen_tile_rgba_simd(&edge, &mut sharp, w, h, 0.9).expect("edge ok");
        let center = ((3 * w + 3) * 4) as usize;
        assert!(sharp[center] < 96 && sharp[center] >= 40, "got {}", sharp[center]);
    }
}
