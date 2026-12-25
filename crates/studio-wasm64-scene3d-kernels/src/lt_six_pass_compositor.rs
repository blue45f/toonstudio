//! 웹툰 6패스 LT 단일 패스 합성기 (`studio-bg3d-six-pass-lt-render.ts` 바이트 동등).
//!
//! - `wasm32`/`wasm64` (`+simd128`)에서는 `f32x4`로 4픽셀 깊이 범위를 단일 명령으로 검증하고,
//!   4바이트 단위 워드 입출력·구간별 조기 분기로 `floor` 연산을 최소화한다.
//! - `linear_depth[p]`가 비유한이거나 `[0.0, 1.0]` 밖이면 즉시 `OutOfBounds` 오류를 반환한다.

#![forbid(unsafe_code)]

use crate::{floor_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f32x4, f32x4_ge, f32x4_le, f32x4_splat, i32x4_all_true, v128_and};

#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f32x4, f32x4_ge, f32x4_le, f32x4_splat, i32x4_all_true, v128_and};

#[inline]
fn round_js_fog_u8(v: f64) -> u8 {
    if v <= 0.0 {
        return 0;
    }
    let f = floor_f64(v);
    let r = if v - f >= 0.5 { f + 1.0 } else { f };
    if r >= 255.0 {
        255
    } else {
        r as u8
    }
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn write_px(
    c_in: &[u8; 4],
    s_in: &[u8; 4],
    d: f32,
    near: f64,
    depth_range: f64,
    fog_near: f64,
    fog_far: f64,
    inv_fog_range: f64,
    tint: u32,
    c_out: &mut [u8; 4],
    s_out: &mut [u8; 4],
    d_out: &mut [u8; 4],
) {
    let sa = c_in[3];
    if sa == 0 {
        *c_out = [0; 4];
        *s_out = [0; 4];
        *d_out = [0; 4];
        return;
    }
    *c_out = *c_in;
    let sha = s_in[3];
    let out_sha = if sha != 0 {
        let ph = u32::from(sha) * u32::from(sa) + 128;
        ((ph + (ph >> 8)) >> 8) as u8
    } else {
        0
    };
    *s_out = [0, 0, 0, out_sha];

    let distance = near + f64::from(d) * depth_range;
    let da = if distance <= fog_near {
        0
    } else if distance >= fog_far {
        sa
    } else {
        round_js_fog_u8((distance - fog_near) * inv_fog_range * f64::from(sa))
    };
    *d_out = (tint | (u32::from(da) << 24)).to_le_bytes();
}

/// 6패스 LT의 밑색·그림자·공기원근 3개 레이어를 단일 패스로 합성한다.
#[allow(clippy::too_many_arguments)]
pub fn assemble_six_pass_lt_layers(
    flat_color: &[u8],
    shadow_in: &[u8],
    linear_depth: &[f32],
    near: f64,
    far: f64,
    fog_near: f64,
    fog_far: f64,
    tint_rgb_u32: u32,
    out_color: &mut [u8],
    out_shadow: &mut [u8],
    out_depth: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if !near.is_finite()
        || near < 0.0
        || !far.is_finite()
        || far <= near
        || !fog_near.is_finite()
        || !fog_far.is_finite()
        || fog_far <= fog_near
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let pixels = linear_depth.len();
    let rgba_len = pixels
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if flat_color.len() != rgba_len
        || shadow_in.len() != rgba_len
        || out_color.len() != rgba_len
        || out_shadow.len() != rgba_len
        || out_depth.len() != rgba_len
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let depth_range = far - near;
    let inv_fog_range = 1.0 / (fog_far - fog_near);
    let tint = tint_rgb_u32 & 0x00FF_FFFF;

    let (fc, _) = flat_color.as_chunks::<4>();
    let (sc, _) = shadow_in.as_chunks::<4>();
    let (oc, _) = out_color.as_chunks_mut::<4>();
    let (os, _) = out_shadow.as_chunks_mut::<4>();
    let (od, _) = out_depth.as_chunks_mut::<4>();

    let mut p = 0usize;
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let (v0, v1) = (f32x4_splat(0.0), f32x4_splat(1.0));
        while p + 4 <= pixels {
            let (d0, d1, d2, d3) = (
                linear_depth[p],
                linear_depth[p + 1],
                linear_depth[p + 2],
                linear_depth[p + 3],
            );
            let vd = f32x4(d0, d1, d2, d3);
            if !i32x4_all_true(v128_and(f32x4_ge(vd, v0), f32x4_le(vd, v1))) {
                return Err(Scene3dKernelError::OutOfBounds);
            }
            write_px(
                &fc[p],
                &sc[p],
                d0,
                near,
                depth_range,
                fog_near,
                fog_far,
                inv_fog_range,
                tint,
                &mut oc[p],
                &mut os[p],
                &mut od[p],
            );
            write_px(
                &fc[p + 1],
                &sc[p + 1],
                d1,
                near,
                depth_range,
                fog_near,
                fog_far,
                inv_fog_range,
                tint,
                &mut oc[p + 1],
                &mut os[p + 1],
                &mut od[p + 1],
            );
            write_px(
                &fc[p + 2],
                &sc[p + 2],
                d2,
                near,
                depth_range,
                fog_near,
                fog_far,
                inv_fog_range,
                tint,
                &mut oc[p + 2],
                &mut os[p + 2],
                &mut od[p + 2],
            );
            write_px(
                &fc[p + 3],
                &sc[p + 3],
                d3,
                near,
                depth_range,
                fog_near,
                fog_far,
                inv_fog_range,
                tint,
                &mut oc[p + 3],
                &mut os[p + 3],
                &mut od[p + 3],
            );
            p += 4;
        }
    }

    while p < pixels {
        let d = linear_depth[p];
        if !d.is_finite() || d < 0.0 || d > 1.0 {
            return Err(Scene3dKernelError::OutOfBounds);
        }
        write_px(
            &fc[p],
            &sc[p],
            d,
            near,
            depth_range,
            fog_near,
            fog_far,
            inv_fog_range,
            tint,
            &mut oc[p],
            &mut os[p],
            &mut od[p],
        );
        p += 1;
    }
    Ok(pixels)
}
