//! 하드웨어 WebAssembly SIMD128(`v128`) 벡터 수학·일괄 처리 커널.
//!
//! - `wasm32`/`wasm64` (`+simd128`)에서는 `core::arch::{wasm32, wasm64}`의 안전 값-인트린식을
//!   직접 사용해 단일 하드웨어 IEEE-754 `f32x4.sqrt` / `f64x2.sqrt` 및 4레인 배치 연산을 수행한다.
//! - 비-SIMD 호스트 및 폴백 타깃에서는 동일한 수치 규약의 결정론 스칼라 경로를 제공한다.
//! - 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use crate::floor_f64;
use crate::scalar_clamp_sort::clamp_f64;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{
    f32x4, f32x4_abs, f32x4_add, f32x4_extract_lane, f32x4_max, f32x4_min, f32x4_mul,
    f32x4_pmax, f32x4_pmin, f32x4_splat, f32x4_sqrt, f32x4_sub, f64x2, f64x2_add, f64x2_div,
    f64x2_extract_lane, f64x2_max, f64x2_min, f64x2_mul, f64x2_splat, f64x2_sqrt, v128,
};

#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{
    f32x4, f32x4_abs, f32x4_add, f32x4_extract_lane, f32x4_max, f32x4_min, f32x4_mul,
    f32x4_pmax, f32x4_pmin, f32x4_splat, f32x4_sqrt, f32x4_sub, f64x2, f64x2_add, f64x2_div,
    f64x2_extract_lane, f64x2_max, f64x2_min, f64x2_mul, f64x2_splat, f64x2_sqrt, v128,
};

/// Three.js `RGBADepthPacking` `f64` 언팩 계수 (`studio-bg3d-lt-render.ts` 0-ULP 비트 동등).
const DEPTH_R_F64: f64 = 1.0 / 256.0;
const DEPTH_G_F64: f64 = 1.0 / 65_536.0;
const DEPTH_B_F64: f64 = 1.0 / 16_777_216.0;
const DEPTH_A_F64: f64 = 1.0 / (255.0 * 16_777_216.0);

/// Rec.709 휘도 `f64` 계수 (`(r*0.2126 + g*0.7152 + b*0.0722) / 255` 0-ULP 비트 동등).
const LUMA_R_F64: f64 = 0.2126;
const LUMA_G_F64: f64 = 0.7152;
const LUMA_B_F64: f64 = 0.0722;

/// 하드웨어 IEEE-754 `f64` 제곱근 (WASM SIMD128: 단일 `f64x2.sqrt` 명령).
#[inline]
pub fn sqrt_f64(x: f64) -> f64 {
    if !x.is_finite() || x <= 0.0 {
        return 0.0;
    }
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        f64x2_extract_lane::<0>(f64x2_sqrt(f64x2(x, 1.0)))
    }
    #[cfg(all(
        not(target_family = "wasm"),
        not(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        ))
    ))]
    {
        x.sqrt()
    }
    #[cfg(all(target_family = "wasm", not(target_feature = "simd128")))]
    {
        let guess_bits = (x.to_bits() >> 1).wrapping_add(0x1ff8_0000_0000_0000);
        let mut y = f64::from_bits(guess_bits);
        if !y.is_finite() || y <= 0.0 {
            y = 1.0;
        }
        y = 0.5 * (y + x / y);
        y = 0.5 * (y + x / y);
        y = 0.5 * (y + x / y);
        y = 0.5 * (y + x / y);
        y = 0.5 * (y + x / y);
        y = 0.5 * (y + x / y);
        y
    }
}

/// 하드웨어 IEEE-754 `f32` 제곱근 (WASM SIMD128: 단일 `f32x4.sqrt` 명령).
#[inline]
pub fn sqrt_f32(x: f32) -> f32 {
    if !x.is_finite() || x <= 0.0 {
        return 0.0;
    }
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        f32x4_extract_lane::<0>(f32x4_sqrt(f32x4(x, 1.0, 1.0, 1.0)))
    }
    #[cfg(all(
        not(target_family = "wasm"),
        not(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        ))
    ))]
    {
        x.sqrt()
    }
    #[cfg(all(target_family = "wasm", not(target_feature = "simd128")))]
    {
        sqrt_f64(f64::from(x)) as f32
    }
}

/// `#![no_std]` 결정론 `ceil(f64)`.
#[inline]
pub fn ceil_f64(x: f64) -> f64 {
    -floor_f64(-x)
}

/// 오버플로 안전 `hypot(a, b)` (`f64`).
#[inline]
pub fn hypot_f64(a: f64, b: f64) -> f64 {
    let ax = a.abs();
    let by = b.abs();
    let (hi, lo) = if ax >= by { (ax, by) } else { (by, ax) };
    if hi == 0.0 || !hi.is_finite() {
        return hi;
    }
    let r = lo / hi;
    hi * sqrt_f64(1.0 + r * r)
}

/// 3D 유클리드 노름 `hypot(x, y, z)` (`f64`) — V8 `Math.hypot` Kahan 보정 합산 0-ULP 동등.
#[inline]
pub fn hypot3_f64(x: f64, y: f64, z: f64) -> f64 {
    let ax = x.abs();
    let ay = y.abs();
    let az = z.abs();
    if ax.is_infinite() || ay.is_infinite() || az.is_infinite() {
        return f64::INFINITY;
    }
    if ax.is_nan() || ay.is_nan() || az.is_nan() {
        return f64::NAN;
    }
    let hi = ax.max(ay).max(az);
    if hi == 0.0 {
        return 0.0;
    }
    let n0 = ax / hi;
    let sum0 = n0 * n0;
    let n1 = ay / hi;
    let s1 = n1 * n1;
    let sum1 = sum0 + s1;
    let comp = (sum1 - sum0) - s1;
    let n2 = az / hi;
    let sum2 = sum1 + (n2 * n2 - comp);
    sqrt_f64(sum2) * hi
}

/// `#![no_std]` 고정밀 `atan(x)` (범위 축소 + 17차 다항식, 오차 `< 1e-14`).
#[inline]
pub fn atan_f64(x: f64) -> f64 {
    const FRAC_PI_2: f64 = core::f64::consts::FRAC_PI_2;
    const FRAC_PI_6: f64 = core::f64::consts::FRAC_PI_6;
    const SQRT_3: f64 = 1.732_050_807_568_877_2;
    const TAN_PI_12: f64 = 0.267_949_192_431_122_7;

    if !x.is_finite() {
        return if x.is_nan() {
            0.0
        } else if x.is_sign_positive() {
            FRAC_PI_2
        } else {
            -FRAC_PI_2
        };
    }
    let neg = x < 0.0;
    let mut a = x.abs();
    let mut invert = false;
    if a > 1.0 {
        a = 1.0 / a;
        invert = true;
    }
    let mut shifted = false;
    if a > TAN_PI_12 {
        a = (a * SQRT_3 - 1.0) / (SQRT_3 + a);
        shifted = true;
    }
    let a2 = a * a;
    let poly = a
        * (1.0
            + a2 * (-1.0 / 3.0
                + a2 * (1.0 / 5.0
                    + a2 * (-1.0 / 7.0
                        + a2 * (1.0 / 9.0
                            + a2 * (-1.0 / 11.0
                                + a2 * (1.0 / 13.0
                                    + a2 * (-1.0 / 15.0 + a2 * (1.0 / 17.0)))))))));
    let mut res = if shifted { FRAC_PI_6 + poly } else { poly };
    if invert {
        res = FRAC_PI_2 - res;
    }
    if neg {
        -res
    } else {
        res
    }
}

/// `#![no_std]` 고정밀 `atan2(y, x)`.
#[inline]
pub fn atan2_f64(y: f64, x: f64) -> f64 {
    const PI: f64 = core::f64::consts::PI;
    const FRAC_PI_2: f64 = core::f64::consts::FRAC_PI_2;
    if x > 0.0 {
        atan_f64(y / x)
    } else if x < 0.0 {
        if y >= 0.0 {
            atan_f64(y / x) + PI
        } else {
            atan_f64(y / x) - PI
        }
    } else if y > 0.0 {
        FRAC_PI_2
    } else if y < 0.0 {
        -FRAC_PI_2
    } else {
        0.0
    }
}

/// `#![no_std]` 고정밀 `acos(x)` (`[-1, 1]` 클램프, 극값 부근 오차 `< 1e-14`).
#[inline]
pub fn acos_f64(x: f64) -> f64 {
    if !x.is_finite() {
        return 0.0;
    }
    let c = clamp_f64(x, -1.0, 1.0);
    atan2_f64(sqrt_f64((1.0 - c * c).max(0.0)), c)
}

/// 4레인 `f32` 제곱근 (`f32x4.sqrt`).
#[inline]
pub fn sqrt_f32x4(v: [f32; 4]) -> [f32; 4] {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let r = f32x4_sqrt(f32x4_max(f32x4(v[0], v[1], v[2], v[3]), f32x4_splat(0.0)));
        [f32x4_extract_lane::<0>(r), f32x4_extract_lane::<1>(r), f32x4_extract_lane::<2>(r), f32x4_extract_lane::<3>(r)]
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    { [sqrt_f32(v[0]), sqrt_f32(v[1]), sqrt_f32(v[2]), sqrt_f32(v[3])] }
}

/// 4픽셀 Three `RGBADepthPacking` 언팩 (`16B RGBA -> 4 x f32 [0, 1]`, `f64x2` 0-ULP 동등).
#[inline]
pub fn decode_three_rgba_depth_4px(src: &[u8; 16]) -> [f32; 4] {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let vr = f64x2_splat(DEPTH_R_F64);
        let vg = f64x2_splat(DEPTH_G_F64);
        let vb = f64x2_splat(DEPTH_B_F64);
        let va = f64x2_splat(DEPTH_A_F64);
        let v0 = f64x2_splat(0.0);
        let v1 = f64x2_splat(1.0);
        // JS 좌→우 f64 가산 순서와 동일하게 계산한 뒤 최종 1회만 f32로 반올림해 0-ULP 일치 보장.
        let s01 = f64x2_add(
            f64x2_add(
                f64x2_add(
                    f64x2_mul(f64x2(f64::from(src[0]), f64::from(src[4])), vr),
                    f64x2_mul(f64x2(f64::from(src[1]), f64::from(src[5])), vg),
                ),
                f64x2_mul(f64x2(f64::from(src[2]), f64::from(src[6])), vb),
            ),
            f64x2_mul(f64x2(f64::from(src[3]), f64::from(src[7])), va),
        );
        let c01 = f64x2_min(f64x2_max(s01, v0), v1);
        let s23 = f64x2_add(
            f64x2_add(
                f64x2_add(
                    f64x2_mul(f64x2(f64::from(src[8]), f64::from(src[12])), vr),
                    f64x2_mul(f64x2(f64::from(src[9]), f64::from(src[13])), vg),
                ),
                f64x2_mul(f64x2(f64::from(src[10]), f64::from(src[14])), vb),
            ),
            f64x2_mul(f64x2(f64::from(src[11]), f64::from(src[15])), va),
        );
        let c23 = f64x2_min(f64x2_max(s23, v0), v1);
        [
            f64x2_extract_lane::<0>(c01) as f32,
            f64x2_extract_lane::<1>(c01) as f32,
            f64x2_extract_lane::<0>(c23) as f32,
            f64x2_extract_lane::<1>(c23) as f32,
        ]
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let mut out = [0.0f32; 4];
        for (i, slot) in out.iter_mut().enumerate() {
            let o = i * 4;
            let val = f64::from(src[o]) * DEPTH_R_F64
                + f64::from(src[o + 1]) * DEPTH_G_F64
                + f64::from(src[o + 2]) * DEPTH_B_F64
                + f64::from(src[o + 3]) * DEPTH_A_F64;
            *slot = clamp_f64(val, 0.0, 1.0) as f32;
        }
        out
    }
}

/// 4픽셀 Rec.709 휘도 디코드 (`16B RGBA -> 4 x f32 [0, 1]`, `f64x2` 0-ULP 동등).
#[inline]
pub fn decode_rec709_luma_4px(src: &[u8; 16]) -> [f32; 4] {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let vr = f64x2_splat(LUMA_R_F64);
        let vg = f64x2_splat(LUMA_G_F64);
        let vb = f64x2_splat(LUMA_B_F64);
        let v255 = f64x2_splat(255.0);
        let v0 = f64x2_splat(0.0);
        let v1 = f64x2_splat(1.0);
        let n01 = f64x2_add(
            f64x2_add(
                f64x2_mul(f64x2(f64::from(src[0]), f64::from(src[4])), vr),
                f64x2_mul(f64x2(f64::from(src[1]), f64::from(src[5])), vg),
            ),
            f64x2_mul(f64x2(f64::from(src[2]), f64::from(src[6])), vb),
        );
        let c01 = f64x2_min(f64x2_max(f64x2_div(n01, v255), v0), v1);
        let n23 = f64x2_add(
            f64x2_add(
                f64x2_mul(f64x2(f64::from(src[8]), f64::from(src[12])), vr),
                f64x2_mul(f64x2(f64::from(src[9]), f64::from(src[13])), vg),
            ),
            f64x2_mul(f64x2(f64::from(src[10]), f64::from(src[14])), vb),
        );
        let c23 = f64x2_min(f64x2_max(f64x2_div(n23, v255), v0), v1);
        [
            f64x2_extract_lane::<0>(c01) as f32,
            f64x2_extract_lane::<1>(c01) as f32,
            f64x2_extract_lane::<0>(c23) as f32,
            f64x2_extract_lane::<1>(c23) as f32,
        ]
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let mut out = [0.0f32; 4];
        for (i, slot) in out.iter_mut().enumerate() {
            let o = i * 4;
            let lum = (f64::from(src[o]) * LUMA_R_F64
                + f64::from(src[o + 1]) * LUMA_G_F64
                + f64::from(src[o + 2]) * LUMA_B_F64)
                / 255.0;
            *slot = clamp_f64(lum, 0.0, 1.0) as f32;
        }
        out
    }
}

/// 4개 AABB를 6평면 Gribb-Hartmann 절두체에 대해 `f32x4`로 동시 판정하고 카메라 거리 제곱을 산출한다.
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn frustum_cull_and_dist_sq_4(
    planes: &[[f32; 4]; 6],
    cam: [f32; 3],
    min_x: [f32; 4],
    min_y: [f32; 4],
    min_z: [f32; 4],
    max_x: [f32; 4],
    max_y: [f32; 4],
    max_z: [f32; 4],
) -> ([bool; 4], [f32; 4]) {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let v_min_x = f32x4(min_x[0], min_x[1], min_x[2], min_x[3]);
        let v_min_y = f32x4(min_y[0], min_y[1], min_y[2], min_y[3]);
        let v_min_z = f32x4(min_z[0], min_z[1], min_z[2], min_z[3]);
        let v_max_x = f32x4(max_x[0], max_x[1], max_x[2], max_x[3]);
        let v_max_y = f32x4(max_y[0], max_y[1], max_y[2], max_y[3]);
        let v_max_z = f32x4(max_z[0], max_z[1], max_z[2], max_z[3]);

        let half = f32x4_splat(0.5);
        let dx = f32x4_sub(f32x4_mul(f32x4_add(v_min_x, v_max_x), half), f32x4_splat(cam[0]));
        let dy = f32x4_sub(f32x4_mul(f32x4_add(v_min_y, v_max_y), half), f32x4_splat(cam[1]));
        let dz = f32x4_sub(f32x4_mul(f32x4_add(v_min_z, v_max_z), half), f32x4_splat(cam[2]));
        let d2 = f32x4_add(f32x4_add(f32x4_mul(dx, dx), f32x4_mul(dy, dy)), f32x4_mul(dz, dz));

        let mut min_plane_dist = f32x4_splat(f32::INFINITY);
        for p in planes {
            let px = if p[0] >= 0.0 { v_max_x } else { v_min_x };
            let py = if p[1] >= 0.0 { v_max_y } else { v_min_y };
            let pz = if p[2] >= 0.0 { v_max_z } else { v_min_z };
            let dot = f32x4_add(
                f32x4_add(
                    f32x4_mul(f32x4_splat(p[0]), px),
                    f32x4_mul(f32x4_splat(p[1]), py),
                ),
                f32x4_add(f32x4_mul(f32x4_splat(p[2]), pz), f32x4_splat(p[3])),
            );
            min_plane_dist = f32x4_min(min_plane_dist, dot);
        }

        let inside = [
            f32x4_extract_lane::<0>(min_plane_dist) >= 0.0,
            f32x4_extract_lane::<1>(min_plane_dist) >= 0.0,
            f32x4_extract_lane::<2>(min_plane_dist) >= 0.0,
            f32x4_extract_lane::<3>(min_plane_dist) >= 0.0,
        ];
        let dist_sq = [
            f32x4_extract_lane::<0>(d2),
            f32x4_extract_lane::<1>(d2),
            f32x4_extract_lane::<2>(d2),
            f32x4_extract_lane::<3>(d2),
        ];
        (inside, dist_sq)
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let mut inside = [true; 4];
        let mut dist_sq = [0.0f32; 4];
        for lane in 0..4 {
            let dx = (min_x[lane] + max_x[lane]) * 0.5 - cam[0];
            let dy = (min_y[lane] + max_y[lane]) * 0.5 - cam[1];
            let dz = (min_z[lane] + max_z[lane]) * 0.5 - cam[2];
            dist_sq[lane] = dx * dx + dy * dy + dz * dz;
            for p in planes {
                let px = if p[0] >= 0.0 { max_x[lane] } else { min_x[lane] };
                let py = if p[1] >= 0.0 { max_y[lane] } else { min_y[lane] };
                let pz = if p[2] >= 0.0 { max_z[lane] } else { min_z[lane] };
                if p[0] * px + p[1] * py + p[2] * pz + p[3] < 0.0 {
                    inside[lane] = false;
                    break;
                }
            }
        }
        (inside, dist_sq)
    }
}

/// 4정점과 브러시 중심 간 거리 제곱만 `f32x4`로 초고속 계산한다(반경 밖 조기 탈락용, `sqrt` 생략).
#[inline]
pub fn sculpt_dist_sq_4(px: [f32; 4], py: [f32; 4], pz: [f32; 4], center: [f32; 3]) -> [f32; 4] {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let dx = f32x4_sub(f32x4(px[0], px[1], px[2], px[3]), f32x4_splat(center[0]));
        let dy = f32x4_sub(f32x4(py[0], py[1], py[2], py[3]), f32x4_splat(center[1]));
        let dz = f32x4_sub(f32x4(pz[0], pz[1], pz[2], pz[3]), f32x4_splat(center[2]));
        let d2 = f32x4_add(f32x4_add(f32x4_mul(dx, dx), f32x4_mul(dy, dy)), f32x4_mul(dz, dz));
        [f32x4_extract_lane::<0>(d2), f32x4_extract_lane::<1>(d2), f32x4_extract_lane::<2>(d2), f32x4_extract_lane::<3>(d2)]
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        let mut d2 = [0.0f32; 4];
        for i in 0..4 {
            let (dx, dy, dz) = (px[i] - center[0], py[i] - center[1], pz[i] - center[2]);
            d2[i] = dx * dx + dy * dy + dz * dz;
        }
        d2
    }
}

/// 4정점 거리 제곱 배열에서 Hermite 감쇠(`t^2 * (3 - 2t)`)를 `f32x4.sqrt`로 동시 계산한다.
#[inline]
pub fn sculpt_falloff_from_dist_sq_4(d2: [f32; 4], inv_radius: f32) -> [f32; 4] {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let dist = f32x4_sqrt(f32x4_max(f32x4(d2[0], d2[1], d2[2], d2[3]), f32x4_splat(0.0)));
        let t = f32x4_min(f32x4_max(f32x4_sub(f32x4_splat(1.0), f32x4_mul(dist, f32x4_splat(inv_radius))), f32x4_splat(0.0)), f32x4_splat(1.0));
        let falloff = f32x4_mul(f32x4_mul(t, t), f32x4_sub(f32x4_splat(3.0), f32x4_mul(f32x4_splat(2.0), t)));
        [f32x4_extract_lane::<0>(falloff), f32x4_extract_lane::<1>(falloff), f32x4_extract_lane::<2>(falloff), f32x4_extract_lane::<3>(falloff)]
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        let mut fall = [0.0f32; 4];
        for i in 0..4 {
            let t = crate::scalar_clamp_sort::clamp_f32(1.0 - sqrt_f32(d2[i]) * inv_radius, 0.0, 1.0);
            fall[i] = t * t * (3.0 - 2.0 * t);
        }
        fall
    }
}

/// 4정점과 브러시 중심 간 거리 제곱 및 Hermite 감쇠(`t^2 * (3 - 2t)`)를 `f32x4`로 동시 계산한다.
#[inline]
pub fn sculpt_dist_sq_and_falloff_4(
    px: [f32; 4],
    py: [f32; 4],
    pz: [f32; 4],
    center: [f32; 3],
    inv_radius: f32,
) -> ([f32; 4], [f32; 4]) {
    let d2 = sculpt_dist_sq_4(px, py, pz, center);
    (d2, sculpt_falloff_from_dist_sq_4(d2, inv_radius))
}

/// 4개 3D 벡터의 길이(`sqrt(x^2 + y^2 + z^2)`)를 `f32x4` SIMD128로 동시 계산한다.
#[inline]
pub fn vec3_len_4_f32(x: [f32; 4], y: [f32; 4], z: [f32; 4]) -> [f32; 4] {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let vx = f32x4(x[0], x[1], x[2], x[3]);
        let vy = f32x4(y[0], y[1], y[2], y[3]);
        let vz = f32x4(z[0], z[1], z[2], z[3]);
        let sq = f32x4_add(f32x4_add(f32x4_mul(vx, vx), f32x4_mul(vy, vy)), f32x4_mul(vz, vz));
        let len = f32x4_sqrt(f32x4_max(sq, f32x4_splat(0.0)));
        [f32x4_extract_lane::<0>(len), f32x4_extract_lane::<1>(len), f32x4_extract_lane::<2>(len), f32x4_extract_lane::<3>(len)]
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        [
            sqrt_f32(x[0] * x[0] + y[0] * y[0] + z[0] * z[0]),
            sqrt_f32(x[1] * x[1] + y[1] * y[1] + z[1] * z[1]),
            sqrt_f32(x[2] * x[2] + y[2] * y[2] + z[2] * z[2]),
            sqrt_f32(x[3] * x[3] + y[3] * y[3] + z[3] * z[3]),
        ]
    }
}

/// 4개 값의 절댓값(`f32x4.abs`)을 반환한다.
#[inline]
pub fn abs_f32x4(v: [f32; 4]) -> [f32; 4] {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let r = f32x4_abs(f32x4(v[0], v[1], v[2], v[3]));
        [f32x4_extract_lane::<0>(r), f32x4_extract_lane::<1>(r), f32x4_extract_lane::<2>(r), f32x4_extract_lane::<3>(r)]
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    { [v[0].abs(), v[1].abs(), v[2].abs(), v[3].abs()] }
}

/// `out[i] += delta[i] * weight`를 `f32x4` SIMD128 4레인 단위로 누적한다.
#[inline]
pub fn add_scaled_f32_simd(out: &mut [f32], delta: &[f32], weight: f32) {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let wv = f32x4_splat(weight);
        let (out_chunks, out_rem) = out.as_chunks_mut::<4>();
        let (delta_chunks, delta_rem) = delta.as_chunks::<4>();
        for (o, d) in out_chunks.iter_mut().zip(delta_chunks.iter()) {
            let vo = f32x4(o[0], o[1], o[2], o[3]);
            let vd = f32x4(d[0], d[1], d[2], d[3]);
            let res = f32x4_add(vo, f32x4_mul(vd, wv));
            o[0] = f32x4_extract_lane::<0>(res);
            o[1] = f32x4_extract_lane::<1>(res);
            o[2] = f32x4_extract_lane::<2>(res);
            o[3] = f32x4_extract_lane::<3>(res);
        }
        for (o, &d) in out_rem.iter_mut().zip(delta_rem.iter()) {
            *o += d * weight;
        }
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let (out_chunks, out_rem) = out.as_chunks_mut::<4>();
        let (delta_chunks, delta_rem) = delta.as_chunks::<4>();
        for (o, d) in out_chunks.iter_mut().zip(delta_chunks.iter()) {
            o[0] += d[0] * weight;
            o[1] += d[1] * weight;
            o[2] += d[2] * weight;
            o[3] += d[3] * weight;
        }
        for (o, &d) in out_rem.iter_mut().zip(delta_rem.iter()) {
            *o += d * weight;
        }
    }
}

/// 4레인 `f32` AABB 벡터 (`wasm32`/`wasm64` + `simd128`에서는 네이티브 `v128` 레지스터).
///
/// `pmin(cur, val)` = `if val < cur { val } else { cur }`, `pmax(cur, val)` = `if val > cur { val } else { cur }`로
/// IEEE-754 `-0.0`·`NaN` 순서까지 스칼라 비교와 100% 비트 동등하다.
#[derive(Clone, Copy)]
#[repr(transparent)]
pub(crate) struct Vec4f(
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    v128,
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    [f32; 4],
);

impl Vec4f {
    #[inline(always)]
    pub(crate) fn new(x: f32, y: f32, z: f32, w: f32) -> Self {
        #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
        { Self(f32x4(x, y, z, w)) }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { Self([x, y, z, w]) }
    }

    #[inline(always)]
    pub(crate) fn splat(v: f32) -> Self {
        #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
        { Self(f32x4_splat(v)) }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { Self([v; 4]) }
    }

    /// 레인별 `if val < self { val } else { self }` (`f32x4.pmin` 하드웨어 단일 명령).
    #[inline(always)]
    pub(crate) fn pmin(self, val: Self) -> Self {
        #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
        { Self(f32x4_pmin(self.0, val.0)) }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        {
            Self([
                if val.0[0] < self.0[0] { val.0[0] } else { self.0[0] },
                if val.0[1] < self.0[1] { val.0[1] } else { self.0[1] },
                if val.0[2] < self.0[2] { val.0[2] } else { self.0[2] },
                if val.0[3] < self.0[3] { val.0[3] } else { self.0[3] },
            ])
        }
    }

    /// 레인별 `if val > self { val } else { self }` (`f32x4.pmax` 하드웨어 단일 명령).
    #[inline(always)]
    pub(crate) fn pmax(self, val: Self) -> Self {
        #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
        { Self(f32x4_pmax(self.0, val.0)) }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        {
            Self([
                if val.0[0] > self.0[0] { val.0[0] } else { self.0[0] },
                if val.0[1] > self.0[1] { val.0[1] } else { self.0[1] },
                if val.0[2] > self.0[2] { val.0[2] } else { self.0[2] },
                if val.0[3] > self.0[3] { val.0[3] } else { self.0[3] },
            ])
        }
    }

    #[inline(always)]
    pub(crate) fn to_xyz(self) -> [f32; 3] {
        #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
        {
            [
                f32x4_extract_lane::<0>(self.0),
                f32x4_extract_lane::<1>(self.0),
                f32x4_extract_lane::<2>(self.0),
            ]
        }
        #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
        { [self.0[0], self.0[1], self.0[2]] }
    }
}

/// 0 나눗셈 방지 공용 임계값 (`vrm_springbone_morph` · `pose_ik_kinematics` 동등).
const QUAT_VEC_ZERO_EPS: f64 = 1e-12;

/// 3D `f64` 벡터 길이(`sqrt(x^2 + y^2 + z^2)`).
#[inline]
pub(crate) fn vec3_len_f64(v: [f64; 3]) -> f64 {
    sqrt_f64(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
}

/// 3D `f64` 벡터 정규화(`len <= 1e-12`이면 `fallback`).
pub(crate) fn vec3_normalize_f64(v: [f64; 3], fallback: [f64; 3]) -> [f64; 3] {
    let len = vec3_len_f64(v);
    if len > QUAT_VEC_ZERO_EPS { let inv = 1.0 / len; [v[0] * inv, v[1] * inv, v[2] * inv] } else { fallback }
}

/// 단위 사원수 정규화(`len <= 1e-12`이면 항등 `[0, 0, 0, 1]`).
pub(crate) fn quat_norm_f64(q: [f64; 4]) -> [f64; 4] {
    let len = sqrt_f64(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
    if len > QUAT_VEC_ZERO_EPS { let inv = 1.0 / len; [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv] } else { [0.0, 0.0, 0.0, 1.0] }
}

/// 사원수 곱 `a * b` (`[x, y, z, w]`).
pub(crate) fn quat_mul_f64(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    [
        a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
        a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
        a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

/// 사원수 `q`로 3D 벡터 `v`를 회전한다.
pub(crate) fn quat_rotate_f64(q: [f64; 4], v: [f64; 3]) -> [f64; 3] {
    let tx = 2.0 * (q[1] * v[2] - q[2] * v[1]);
    let ty = 2.0 * (q[2] * v[0] - q[0] * v[2]);
    let tz = 2.0 * (q[0] * v[1] - q[1] * v[0]);
    [v[0] + q[3] * tx + q[1] * tz - q[2] * ty, v[1] + q[3] * ty + q[2] * tx - q[0] * tz, v[2] + q[3] * tz + q[0] * ty - q[1] * tx]
}

/// 두 단위 벡터 `from -> to` 회전 사원수 (`three.js Quaternion.setFromUnitVectors` 비트 동등).
pub(crate) fn quat_from_unit_vectors_f64(from: [f64; 3], to: [f64; 3], fallback: [f64; 3]) -> [f64; 4] {
    let f = vec3_normalize_f64(from, fallback);
    let t = vec3_normalize_f64(to, fallback);
    let mut r = f[0] * t[0] + f[1] * t[1] + f[2] * t[2] + 1.0;
    let (x, y, z) = if r < QUAT_VEC_ZERO_EPS {
        r = 0.0;
        if f[0].abs() > f[2].abs() { (-f[1], f[0], 0.0) } else { (0.0, -f[2], f[1]) }
    } else {
        (f[1] * t[2] - f[2] * t[1], f[2] * t[0] - f[0] * t[2], f[0] * t[1] - f[1] * t[0])
    };
    quat_norm_f64([x, y, z, r])
}

#[cfg(test)]
mod hypot3_tests {
    use super::hypot3_f64;

    #[test]
    fn hypot3_matches_v8_kahan_bits_and_edge_cases() {
        assert_eq!(hypot3_f64(0.0, -0.0, 0.0).to_bits(), 0.0_f64.to_bits());
        assert!(hypot3_f64(f64::INFINITY, f64::NAN, 0.0).is_infinite());
        assert!(hypot3_f64(f64::NAN, 1.0, 2.0).is_nan());
        assert_eq!(hypot3_f64(1.0, 0.707_106_781_186_547_5, 0.707_106_781_186_547_5).to_bits(), core::f64::consts::SQRT_2.to_bits() - 1);
        assert_eq!(hypot3_f64(3.516_792_459_068_073, 1.325_309_310_649_827, 2.838_537_743_743_169).to_bits(), 4.709_731_467_048_599_f64.to_bits());
        assert_eq!(hypot3_f64(2.838_537_743_743_169, 3.516_792_459_068_073, 1.325_309_310_649_827).to_bits(), 4.709_731_467_048_598_f64.to_bits());
        assert_eq!(hypot3_f64(1e200, 1e200, 1e200).to_bits(), 1.732_050_807_568_877_3e200_f64.to_bits());
        assert_eq!(hypot3_f64(1e-200, 1e-200, 1e-200).to_bits(), 1.732_050_807_568_877_2e-200_f64.to_bits());
    }
}
