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
#[path = "simd/backend_neon.rs"]
mod backend;
#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
#[path = "simd/backend_wasm.rs"]
mod backend;
#[cfg(target_arch = "x86_64")]
#[path = "simd/backend_avx2.rs"]
mod backend;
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
    #[cfg(any(target_arch = "aarch64", target_arch = "x86_64"))]
    {
        // NEON vld4_u8 / AVX2는 8픽셀을 읽는다. 4~7픽셀 꼬리는 별도 32B에 패딩한다.
        let tail = dst_px.len() % 8;
        if tail >= 4 {
            let end = dst_px.len() - tail;
            if end > 0 {
                backend::composite_span_dispatch(
                    &mut dst_px[..end],
                    &src_px[..end],
                    mode,
                    opacity_u8,
                );
            }
            let mut dst = [[0; 4]; 8];
            let mut src = [[0; 4]; 8];
            dst[..tail].copy_from_slice(&dst_px[end..]);
            src[..tail].copy_from_slice(&src_px[end..]);
            backend::composite_span_dispatch(&mut dst, &src, mode, opacity_u8);
            dst_px[end..].copy_from_slice(&dst[..tail]);
            return;
        }
    }
    backend::composite_span_dispatch(dst_px, src_px, mode, opacity_u8);
}
