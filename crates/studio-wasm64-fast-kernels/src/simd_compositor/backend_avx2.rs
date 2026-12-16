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
        FastBlendMode::Normal => {
            _mm256_add_epi16(sc, div255_u16x16(_mm256_mullo_epi16(dc, inv_sa)))
        }
        FastBlendMode::Multiply => div255_u16x16(_mm256_add_epi16(
            _mm256_add_epi16(
                _mm256_mullo_epi16(sc, inv_da),
                _mm256_mullo_epi16(dc, inv_sa),
            ),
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
    let alpha_mask = _mm256_setr_epi16(0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1);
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
    let vec_len = len & !3usize;
    let dst_ptr = dst_px.as_mut_ptr().cast::<u8>();
    let src_ptr = src_px.as_ptr().cast::<u8>();
    let mut i = 0usize;
    while i < vec_len {
        let off = i * 4;
        let s_lo = _mm256_cvtepu8_epi16(_mm_loadu_si128(src_ptr.add(off).cast::<__m128i>()));
        let d_lo = _mm256_cvtepu8_epi16(_mm_loadu_si128(dst_ptr.add(off).cast::<__m128i>()));
        let o_lo = composite_4px_u16x16(d_lo, s_lo, mode, opacity_u8);

        let packed_lo = _mm_packus_epi16(
            _mm256_castsi256_si128(o_lo),
            _mm256_extracti128_si256(o_lo, 1),
        );
        _mm_storeu_si128(dst_ptr.add(off).cast::<__m128i>(), packed_lo);
        i += 4;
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
