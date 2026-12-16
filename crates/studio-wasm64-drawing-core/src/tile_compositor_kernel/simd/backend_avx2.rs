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
                _mm256_mul_ps(
                    _mm256_mul_ps(two, _mm256_sub_ps(one, b)),
                    _mm256_sub_ps(one, s),
                ),
            );
            _mm256_blendv_ps(high, low, le_half)
        }
        TileBlendMode::HardLight => {
            let le_half = _mm256_cmp_ps(s, half, _CMP_LE_OQ);
            let low = _mm256_mul_ps(_mm256_mul_ps(two, s), b);
            let high = _mm256_sub_ps(
                one,
                _mm256_mul_ps(
                    _mm256_mul_ps(two, _mm256_sub_ps(one, s)),
                    _mm256_sub_ps(one, b),
                ),
            );
            _mm256_blendv_ps(high, low, le_half)
        }
        TileBlendMode::SoftLight => {
            let le_half = _mm256_cmp_ps(s, half, _CMP_LE_OQ);
            let two_s = _mm256_mul_ps(two, s);
            let low = _mm256_sub_ps(
                b,
                _mm256_mul_ps(
                    _mm256_mul_ps(_mm256_sub_ps(one, two_s), b),
                    _mm256_sub_ps(one, b),
                ),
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
            let high = _mm256_add_ps(
                b,
                _mm256_mul_ps(_mm256_sub_ps(two_s, one), _mm256_sub_ps(d_val, b)),
            );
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

        let as_eff = _mm256_mul_ps(
            _mm256_mul_ps(_mm256_cvtepi32_ps(sa_i32), inv_255),
            opacity_v,
        );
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
            _mm256_and_si256(
                round_u32x8_exact(_mm256_mul_ps(numer, inv_out_a)),
                out_a_mask_i,
            )
        };

        let r_i = compose_ch(
            _mm256_and_si256(d_vec, mask_ff),
            _mm256_and_si256(s_vec, mask_ff),
        );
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
