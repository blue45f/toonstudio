//! 데스크톱 컴패니언 전용 런타임 디스패치 네이티브 SIMD 타일 합성 커널.
//!
//! - `x86_64`: 런타임 `is_x86_feature_detected!("avx512bw")` (512비트 8픽셀 병렬) →
//!   `is_x86_feature_detected!("avx2")` (256비트 4픽셀 병렬) → 4픽셀 언롤 고정소수점 스칼라 폴백
//! - `aarch64`: Apple Silicon / Arm64 NEON (`vld4_u8`/`vst4_u8` 8픽셀 하드웨어 디인터리빙)
//! - Zero-GC: 타일·스트로크당 힙 할당 0회로 호출자 버퍼에 제자리 기록한다.

use crate::BridgeError;

/// 네이티브 SIMD 타일 합성 블렌드 모드 (프리멀티플라이드 RGBA8).
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeBlendMode {
    Normal = 0,
    Multiply = 1,
    Screen = 2,
    Overlay = 3,
}

/// `x in 0..=65025` 범위에서 `round(x / 255.0)`과 100% 일치하는 나눗셈 없는 고정소수점 축소.
#[inline(always)]
const fn div255_round_u16(x: u16) -> u16 {
    let t = x + 128;
    (t + (t >> 8)) >> 8
}

#[inline(always)]
fn composite_pixel_scalar(d: &mut [u8; 4], s: [u8; 4], mode: NativeBlendMode, opacity_u8: u8) {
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
            NativeBlendMode::Normal => (sc + div255_round_u16(dc * inv_sa)).min(255),
            NativeBlendMode::Multiply => {
                div255_round_u16(sc * inv_da + dc * inv_sa + sc * dc).min(255)
            }
            NativeBlendMode::Screen => (sc + dc).saturating_sub(div255_round_u16(sc * dc)).min(255),
            NativeBlendMode::Overlay => {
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

/// 4픽셀 언롤 고정소수점 스칼라 기준 구현 (폴백·꼬리·동등성 테스트 공용).
#[inline]
pub fn composite_tile_native_scalar(
    dst_rgba: &mut [u8],
    src_rgba: &[u8],
    mode: NativeBlendMode,
    opacity_u8: u8,
) {
    let (dst_px, _) = dst_rgba.as_chunks_mut::<4>();
    let (src_px, _) = src_rgba.as_chunks::<4>();
    let len = dst_px.len();
    let unroll = len & !3usize;
    let mut i = 0usize;
    while i < unroll {
        composite_pixel_scalar(&mut dst_px[i], src_px[i], mode, opacity_u8);
        composite_pixel_scalar(&mut dst_px[i + 1], src_px[i + 1], mode, opacity_u8);
        composite_pixel_scalar(&mut dst_px[i + 2], src_px[i + 2], mode, opacity_u8);
        composite_pixel_scalar(&mut dst_px[i + 3], src_px[i + 3], mode, opacity_u8);
        i += 4;
    }
    while i < len {
        composite_pixel_scalar(&mut dst_px[i], src_px[i], mode, opacity_u8);
        i += 1;
    }
}

#[cfg(target_arch = "aarch64")]
#[allow(unsafe_code)]
mod arch_impl {
    use core::arch::aarch64::*;

    use super::{composite_pixel_scalar, NativeBlendMode};

    pub(super) fn active_backend_name() -> &'static str {
        "aarch64-neon"
    }

    #[inline(always)]
    unsafe fn div255_u16x8(x: uint16x8_t) -> uint16x8_t {
        let t = vaddq_u16(x, vdupq_n_u16(128));
        vshrq_n_u16::<8>(vaddq_u16(t, vshrq_n_u16::<8>(t)))
    }

    #[inline(always)]
    unsafe fn blend_ch_u16x8(
        mode: NativeBlendMode,
        dc: uint16x8_t,
        sc: uint16x8_t,
        da: uint16x8_t,
        sa: uint16x8_t,
        inv_da: uint16x8_t,
        inv_sa: uint16x8_t,
    ) -> uint8x8_t {
        let out_u16 = match mode {
            NativeBlendMode::Normal => vaddq_u16(sc, div255_u16x8(vmulq_u16(dc, inv_sa))),
            NativeBlendMode::Multiply => div255_u16x8(vaddq_u16(
                vaddq_u16(vmulq_u16(sc, inv_da), vmulq_u16(dc, inv_sa)),
                vmulq_u16(sc, dc),
            )),
            NativeBlendMode::Screen => {
                vqsubq_u16(vaddq_u16(sc, dc), div255_u16x8(vmulq_u16(sc, dc)))
            }
            NativeBlendMode::Overlay => {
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
    fn composite_neon_mode(
        dst_rgba: &mut [u8],
        src_rgba: &[u8],
        mode: NativeBlendMode,
        opacity_u8: u8,
    ) {
        let (dst_bytes, src_bytes) = (dst_rgba.len(), src_rgba.len());
        let (dst_px, _) = dst_rgba.as_chunks_mut::<4>();
        let (src_px, _) = src_rgba.as_chunks::<4>();
        let len = dst_px.len().min(src_px.len());
        let vec_len = len & !7usize;
        debug_assert!(vec_len
            .checked_mul(4)
            .is_some_and(|bytes| bytes <= dst_bytes && bytes <= src_bytes));
        let dst_ptr = dst_px.as_mut_ptr().cast::<u8>();
        let src_ptr = src_px.as_ptr().cast::<u8>();

        // SAFETY: `aarch64` NEON은 필수 기능이며 `i + 8 <= vec_len <= len` 경계를 보장한다.
        unsafe {
            let v255 = vdupq_n_u16(255);
            let op_v = vdupq_n_u16(u16::from(opacity_u8));
            let fast_opaque_normal = mode == NativeBlendMode::Normal && opacity_u8 == 255;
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
                let sa_nz8 = vmovn_u16(vtstq_u16(vmovl_u8(s.3), v255));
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
            composite_pixel_scalar(d, s, mode, opacity_u8);
        }
    }

    pub(super) fn composite_dispatch(
        dst_rgba: &mut [u8],
        src_rgba: &[u8],
        mode: NativeBlendMode,
        opacity_u8: u8,
    ) {
        if opacity_u8 == 0 {
            return;
        }
        match mode {
            NativeBlendMode::Normal => {
                composite_neon_mode(dst_rgba, src_rgba, NativeBlendMode::Normal, opacity_u8);
            }
            NativeBlendMode::Multiply => {
                composite_neon_mode(dst_rgba, src_rgba, NativeBlendMode::Multiply, opacity_u8);
            }
            NativeBlendMode::Screen => {
                composite_neon_mode(dst_rgba, src_rgba, NativeBlendMode::Screen, opacity_u8);
            }
            NativeBlendMode::Overlay => {
                composite_neon_mode(dst_rgba, src_rgba, NativeBlendMode::Overlay, opacity_u8);
            }
        }
    }
}

#[cfg(target_arch = "x86_64")]
#[allow(unsafe_code)]
mod arch_impl {
    use core::arch::x86_64::*;

    use super::{composite_pixel_scalar, composite_tile_native_scalar, NativeBlendMode};

    pub(super) fn active_backend_name() -> &'static str {
        if std::is_x86_feature_detected!("avx512f")
            && std::is_x86_feature_detected!("avx512bw")
            && std::is_x86_feature_detected!("avx512vl")
        {
            "x86_64-avx512bw"
        } else if std::is_x86_feature_detected!("avx2") {
            "x86_64-avx2"
        } else {
            "x86_64-scalar"
        }
    }

    #[target_feature(enable = "avx2")]
    #[inline]
    unsafe fn div255_u16x16(x: __m256i) -> __m256i {
        let t = _mm256_add_epi16(x, _mm256_set1_epi16(128));
        _mm256_srli_epi16(_mm256_add_epi16(t, _mm256_srli_epi16(t, 8)), 8)
    }

    #[target_feature(enable = "avx2")]
    unsafe fn composite_4px_avx2(
        d16: __m256i,
        s16_raw: __m256i,
        mode: NativeBlendMode,
        opacity_u8: u8,
    ) -> __m256i {
        let v255 = _mm256_set1_epi16(255);
        let sa0 = _mm256_shufflehi_epi16(_mm256_shufflelo_epi16(s16_raw, 0xFF), 0xFF);
        let sa_nz = _mm256_cmpgt_epi16(sa0, _mm256_setzero_si256());

        let s16_scaled = if opacity_u8 == 255 {
            s16_raw
        } else {
            div255_u16x16(_mm256_mullo_epi16(
                s16_raw,
                _mm256_set1_epi16(i16::from(opacity_u8)),
            ))
        };
        let sa = _mm256_shufflehi_epi16(_mm256_shufflelo_epi16(s16_scaled, 0xFF), 0xFF);
        let da = _mm256_shufflehi_epi16(_mm256_shufflelo_epi16(d16, 0xFF), 0xFF);
        let sc = _mm256_min_epu16(s16_scaled, sa);
        let dc = _mm256_min_epu16(d16, da);
        let inv_sa = _mm256_sub_epi16(v255, sa);
        let inv_da = _mm256_sub_epi16(v255, da);

        let out_rgb = match mode {
            NativeBlendMode::Normal => {
                _mm256_add_epi16(sc, div255_u16x16(_mm256_mullo_epi16(dc, inv_sa)))
            }
            NativeBlendMode::Multiply => div255_u16x16(_mm256_add_epi16(
                _mm256_add_epi16(
                    _mm256_mullo_epi16(sc, inv_da),
                    _mm256_mullo_epi16(dc, inv_sa),
                ),
                _mm256_mullo_epi16(sc, dc),
            )),
            NativeBlendMode::Screen => _mm256_subs_epu16(
                _mm256_add_epi16(sc, dc),
                div255_u16x16(_mm256_mullo_epi16(sc, dc)),
            ),
            NativeBlendMode::Overlay => {
                let base_term = _mm256_add_epi16(
                    div255_u16x16(_mm256_mullo_epi16(sc, inv_da)),
                    div255_u16x16(_mm256_mullo_epi16(dc, inv_sa)),
                );
                let gt_mask = _mm256_cmpgt_epi16(_mm256_slli_epi16(dc, 1), da);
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
        let alpha_mask = _mm256_setr_epi16(0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1);
        let merged = _mm256_blendv_epi8(out_rgb, out_a, alpha_mask);
        let clamped = _mm256_min_epu16(merged, v255);
        _mm256_blendv_epi8(d16, clamped, sa_nz)
    }

    #[target_feature(enable = "avx2")]
    unsafe fn composite_avx2(
        dst_rgba: &mut [u8],
        src_rgba: &[u8],
        mode: NativeBlendMode,
        opacity_u8: u8,
    ) {
        let (dst_bytes, src_bytes) = (dst_rgba.len(), src_rgba.len());
        let (dst_px, _) = dst_rgba.as_chunks_mut::<4>();
        let (src_px, _) = src_rgba.as_chunks::<4>();
        let len = dst_px.len().min(src_px.len());
        let vec_len = len & !7usize;
        debug_assert!(vec_len
            .checked_mul(4)
            .is_some_and(|bytes| bytes <= dst_bytes && bytes <= src_bytes));
        let dst_ptr = dst_px.as_mut_ptr().cast::<u8>();
        let src_ptr = src_px.as_ptr().cast::<u8>();
        let mut i = 0usize;
        while i < vec_len {
            let off = i * 4;
            let s_lo = _mm256_cvtepu8_epi16(_mm_loadu_si128(src_ptr.add(off).cast::<__m128i>()));
            let d_lo = _mm256_cvtepu8_epi16(_mm_loadu_si128(dst_ptr.add(off).cast::<__m128i>()));
            let o_lo = composite_4px_avx2(d_lo, s_lo, mode, opacity_u8);

            let s_hi =
                _mm256_cvtepu8_epi16(_mm_loadu_si128(src_ptr.add(off + 16).cast::<__m128i>()));
            let d_hi =
                _mm256_cvtepu8_epi16(_mm_loadu_si128(dst_ptr.add(off + 16).cast::<__m128i>()));
            let o_hi = composite_4px_avx2(d_hi, s_hi, mode, opacity_u8);

            let p_lo = _mm_packus_epi16(
                _mm256_castsi256_si128(o_lo),
                _mm256_extracti128_si256(o_lo, 1),
            );
            let p_hi = _mm_packus_epi16(
                _mm256_castsi256_si128(o_hi),
                _mm256_extracti128_si256(o_hi, 1),
            );
            _mm_storeu_si128(dst_ptr.add(off).cast::<__m128i>(), p_lo);
            _mm_storeu_si128(dst_ptr.add(off + 16).cast::<__m128i>(), p_hi);
            i += 8;
        }
        for (d, &s) in dst_px[vec_len..].iter_mut().zip(src_px[vec_len..].iter()) {
            composite_pixel_scalar(d, s, mode, opacity_u8);
        }
    }

    #[target_feature(enable = "avx512f", enable = "avx512bw", enable = "avx512vl")]
    #[inline]
    unsafe fn div255_u16x32(x: __m512i) -> __m512i {
        let t = _mm512_add_epi16(x, _mm512_set1_epi16(128));
        _mm512_srli_epi16(_mm512_add_epi16(t, _mm512_srli_epi16(t, 8)), 8)
    }

    #[target_feature(enable = "avx512f", enable = "avx512bw", enable = "avx512vl")]
    unsafe fn composite_avx512bw(
        dst_rgba: &mut [u8],
        src_rgba: &[u8],
        mode: NativeBlendMode,
        opacity_u8: u8,
    ) {
        let (dst_bytes, src_bytes) = (dst_rgba.len(), src_rgba.len());
        let (dst_px, _) = dst_rgba.as_chunks_mut::<4>();
        let (src_px, _) = src_rgba.as_chunks::<4>();
        let len = dst_px.len().min(src_px.len());
        let vec_len = len & !7usize;
        debug_assert!(vec_len
            .checked_mul(4)
            .is_some_and(|bytes| bytes <= dst_bytes && bytes <= src_bytes));
        let dst_ptr = dst_px.as_mut_ptr().cast::<u8>();
        let src_ptr = src_px.as_ptr().cast::<u8>();
        let v255 = _mm512_set1_epi16(255);
        let alpha_mask: __mmask32 = 0x8888_8888;
        let mut i = 0usize;
        while i < vec_len {
            let off = i * 4;
            let s8 = _mm256_loadu_si256(src_ptr.add(off).cast::<__m256i>());
            let d8 = _mm256_loadu_si256(dst_ptr.add(off).cast::<__m256i>());
            let s16_raw = _mm512_cvtepu8_epi16(s8);
            let d16 = _mm512_cvtepu8_epi16(d8);

            let sa0 = _mm512_shufflehi_epi16(_mm512_shufflelo_epi16(s16_raw, 0xFF), 0xFF);
            let sa_nz = _mm512_cmpgt_epu16_mask(sa0, _mm512_setzero_si512());

            let s16_scaled = if opacity_u8 == 255 {
                s16_raw
            } else {
                div255_u16x32(_mm512_mullo_epi16(
                    s16_raw,
                    _mm512_set1_epi16(i16::from(opacity_u8)),
                ))
            };
            let sa = _mm512_shufflehi_epi16(_mm512_shufflelo_epi16(s16_scaled, 0xFF), 0xFF);
            let da = _mm512_shufflehi_epi16(_mm512_shufflelo_epi16(d16, 0xFF), 0xFF);
            let sc = _mm512_min_epu16(s16_scaled, sa);
            let dc = _mm512_min_epu16(d16, da);
            let inv_sa = _mm512_sub_epi16(v255, sa);
            let inv_da = _mm512_sub_epi16(v255, da);

            let out_rgb = match mode {
                NativeBlendMode::Normal => {
                    _mm512_add_epi16(sc, div255_u16x32(_mm512_mullo_epi16(dc, inv_sa)))
                }
                NativeBlendMode::Multiply => div255_u16x32(_mm512_add_epi16(
                    _mm512_add_epi16(
                        _mm512_mullo_epi16(sc, inv_da),
                        _mm512_mullo_epi16(dc, inv_sa),
                    ),
                    _mm512_mullo_epi16(sc, dc),
                )),
                NativeBlendMode::Screen => _mm512_subs_epu16(
                    _mm512_add_epi16(sc, dc),
                    div255_u16x32(_mm512_mullo_epi16(sc, dc)),
                ),
                NativeBlendMode::Overlay => {
                    let base_term = _mm512_add_epi16(
                        div255_u16x32(_mm512_mullo_epi16(sc, inv_da)),
                        div255_u16x32(_mm512_mullo_epi16(dc, inv_sa)),
                    );
                    let gt_mask = _mm512_cmpgt_epu16_mask(_mm512_slli_epi16(dc, 1), da);
                    let low = div255_u16x32(_mm512_slli_epi16(_mm512_mullo_epi16(sc, dc), 1));
                    let rem_d = _mm512_sub_epi16(da, dc);
                    let rem_s = _mm512_sub_epi16(sa, sc);
                    let high = div255_u16x32(_mm512_sub_epi16(
                        _mm512_mullo_epi16(sa, da),
                        _mm512_slli_epi16(_mm512_mullo_epi16(rem_d, rem_s), 1),
                    ));
                    _mm512_add_epi16(base_term, _mm512_mask_blend_epi16(gt_mask, low, high))
                }
            };
            let out_a = _mm512_add_epi16(sa, div255_u16x32(_mm512_mullo_epi16(da, inv_sa)));
            let merged = _mm512_mask_blend_epi16(alpha_mask, out_rgb, out_a);
            let clamped = _mm512_min_epu16(merged, v255);
            let final_v = _mm512_mask_blend_epi16(sa_nz, d16, clamped);
            _mm256_storeu_si256(
                dst_ptr.add(off).cast::<__m256i>(),
                _mm512_cvtepi16_epi8(final_v),
            );
            i += 8;
        }
        for (d, &s) in dst_px[vec_len..].iter_mut().zip(src_px[vec_len..].iter()) {
            composite_pixel_scalar(d, s, mode, opacity_u8);
        }
    }

    pub(super) fn composite_dispatch(
        dst_rgba: &mut [u8],
        src_rgba: &[u8],
        mode: NativeBlendMode,
        opacity_u8: u8,
    ) {
        if opacity_u8 == 0 {
            return;
        }
        if std::is_x86_feature_detected!("avx512f")
            && std::is_x86_feature_detected!("avx512bw")
            && std::is_x86_feature_detected!("avx512vl")
        {
            // SAFETY: 런타임 `is_x86_feature_detected!`로 AVX-512F/BW/VL 지원을 확인했다.
            unsafe { composite_avx512bw(dst_rgba, src_rgba, mode, opacity_u8) };
        } else if std::is_x86_feature_detected!("avx2") {
            // SAFETY: 런타임 `is_x86_feature_detected!("avx2")`로 AVX2 지원을 확인했다.
            unsafe { composite_avx2(dst_rgba, src_rgba, mode, opacity_u8) };
        } else {
            composite_tile_native_scalar(dst_rgba, src_rgba, mode, opacity_u8);
        }
    }
}

#[cfg(not(any(target_arch = "aarch64", target_arch = "x86_64")))]
mod arch_impl {
    use super::{composite_tile_native_scalar, NativeBlendMode};

    pub(super) fn active_backend_name() -> &'static str {
        "scalar-4px"
    }

    pub(super) fn composite_dispatch(
        dst_rgba: &mut [u8],
        src_rgba: &[u8],
        mode: NativeBlendMode,
        opacity_u8: u8,
    ) {
        composite_tile_native_scalar(dst_rgba, src_rgba, mode, opacity_u8);
    }
}

/// 현재 런타임에서 활성화된 네이티브 SIMD 백엔드 식별자를 반환한다.
#[must_use]
pub fn active_simd_backend_name() -> &'static str {
    arch_impl::active_backend_name()
}

/// 호스트 최적 네이티브 SIMD 경로(`AVX-512BW` / `AVX2` / `NEON` / 4px 스칼라)로 프리멀티플라이드 RGBA8 타일을 합성한다.
pub fn composite_tile_native_simd(
    dst_rgba: &mut [u8],
    src_rgba: &[u8],
    mode: NativeBlendMode,
    opacity_u8: u8,
) -> Result<usize, BridgeError> {
    if dst_rgba.len() != src_rgba.len() || (dst_rgba.len() & 3) != 0 {
        return Err(BridgeError::PacketLengthMismatch {
            expected_bytes: dst_rgba.len(),
            actual_bytes: src_rgba.len(),
        });
    }
    // 8픽셀 벡터 로드가 입력 범위를 넘지 않도록 4~7픽셀 꼬리만 패딩한다.
    let tail = dst_rgba.len() % 32;
    if tail >= 16 {
        let end = dst_rgba.len() - tail;
        if end > 0 {
            arch_impl::composite_dispatch(&mut dst_rgba[..end], &src_rgba[..end], mode, opacity_u8);
        }
        let mut src = [0; 32];
        let mut dst = [0; 32];
        src[..tail].copy_from_slice(&src_rgba[end..]);
        dst[..tail].copy_from_slice(&dst_rgba[end..]);
        arch_impl::composite_dispatch(&mut dst, &src, mode, opacity_u8);
        dst_rgba[end..].copy_from_slice(&dst[..tail]);
    } else {
        arch_impl::composite_dispatch(dst_rgba, src_rgba, mode, opacity_u8);
    }
    Ok(dst_rgba.len() / 4)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_simd_compositor_matches_scalar_bit_for_bit_across_all_modes_and_unaligned_tails() {
        let mut base_dst = vec![0u8; 29 * 4];
        let mut src = vec![0u8; 29 * 4];
        let mut st = 0xCAFE_1234u32;
        for i in 0..29 {
            st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let da = if i == 0 {
                0
            } else if i == 1 {
                255
            } else {
                (st & 0xFF) as u8
            };
            let sa = if i == 2 {
                0
            } else if i == 3 {
                255
            } else {
                ((st >> 8) & 0xFF) as u8
            };
            for c in 0..3 {
                st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                base_dst[i * 4 + c] = (((st & 0xFF) * u32::from(da) + 127) / 255) as u8;
                src[i * 4 + c] = ((((st >> 8) & 0xFF) * u32::from(sa) + 127) / 255) as u8;
            }
            base_dst[i * 4 + 3] = da;
            src[i * 4 + 3] = sa;
        }

        for mode in [
            NativeBlendMode::Normal,
            NativeBlendMode::Multiply,
            NativeBlendMode::Screen,
            NativeBlendMode::Overlay,
        ] {
            for op in [0u8, 1, 128, 204, 255] {
                let mut simd_out = base_dst.clone();
                let mut scalar_out = base_dst.clone();
                let n = composite_tile_native_simd(&mut simd_out, &src, mode, op).expect("simd");
                composite_tile_native_scalar(&mut scalar_out, &src, mode, op);
                assert_eq!(n, 29);
                assert_eq!(simd_out, scalar_out, "mode={mode:?} op={op} mismatch");
            }
        }
        assert!(!active_simd_backend_name().is_empty());
    }
}
