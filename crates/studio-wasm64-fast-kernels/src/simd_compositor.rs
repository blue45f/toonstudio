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
fn composite_pixel_premul_scalar(d: &mut [u8; 4], s: [u8; 4], mode: FastBlendMode, opacity_u8: u8) {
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
#[path = "simd_compositor/backend_neon.rs"]
mod simd_backend;
#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
#[path = "simd_compositor/backend_wasm.rs"]
mod simd_backend;
#[cfg(target_arch = "x86_64")]
#[path = "simd_compositor/backend_avx2.rs"]
mod simd_backend;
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

mod soft_dab_and_spline;
pub use soft_dab_and_spline::*;

mod rcas_and_edt;
pub use rcas_and_edt::*;
#[cfg(test)]
#[path = "simd_compositor/tests.rs"]
mod tests;
