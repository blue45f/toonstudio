//! `#![no_std]` 소형 결정론 수학 보조 함수 (외부 `libm` 미의존).

#![forbid(unsafe_code)]

use core::f32::consts::{FRAC_PI_2, LN_2, PI, SQRT_2, TAU};

#[inline(always)]
pub fn clamp01(v: f32) -> f32 {
    if !v.is_finite() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}

#[inline(always)]
pub fn clamp_range(v: f32, min: f32, max: f32) -> f32 {
    if !v.is_finite() {
        min
    } else if v < min {
        min
    } else if v > max {
        max
    } else {
        v
    }
}

#[inline(always)]
pub fn clamp_channel(v: f32) -> f32 {
    clamp_range(v, 0.0, 255.0)
}

#[inline(always)]
pub fn clamp_byte(v: f32) -> u8 {
    // JS `Uint8ClampedArray`는 반올림 후 0..255 클램프한다(오차 <= 1 LSB 허용, round-half-away).
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        (v + 0.5) as u8
    }
}

#[inline(always)]
pub fn floor_f32(x: f32) -> f32 {
    let i = x as i32;
    let f = i as f32;
    if f > x {
        f - 1.0
    } else {
        f
    }
}

#[inline(always)]
pub fn ceil_f32(x: f32) -> f32 {
    let i = x as i32;
    let f = i as f32;
    if f < x {
        f + 1.0
    } else {
        f
    }
}

#[inline(always)]
pub fn round_f32(x: f32) -> f32 {
    if !x.is_finite() {
        return 0.0;
    }
    floor_f32(x + 0.5)
}

#[inline(always)]
pub fn sqrt_f32(x: f32) -> f32 {
    if x <= 0.0 || !x.is_finite() {
        return 0.0;
    }
    #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
    {
        use core::arch::wasm64::{f32x4_extract_lane, f32x4_splat, f32x4_sqrt};
        f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(x)))
    }
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        use core::arch::wasm32::{f32x4_extract_lane, f32x4_splat, f32x4_sqrt};
        f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(x)))
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        // Fast bit initial guess + 3 Newton iterations for host/scalar builds.
        let mut y = f32::from_bits((x.to_bits() >> 1) + 0x1fbd_1df5);
        y = 0.5 * (y + x / y);
        y = 0.5 * (y + x / y);
        0.5 * (y + x / y)
    }
}

#[inline]
pub fn hypot_f32(x: f32, y: f32) -> f32 {
    sqrt_f32(x * x + y * y)
}

/// 범위 축소 + 미니맥스 다항식 기반 소형 `sin_cos_f32` (오차 `< 1e-6`).
pub fn sin_cos_f32(x: f32) -> (f32, f32) {
    if !x.is_finite() {
        return (0.0, 1.0);
    }
    // x = k * pi/2 + r, |r| <= pi/4
    let kf = round_f32(x / FRAC_PI_2);
    let r = x - kf * FRAC_PI_2;
    let r2 = r * r;
    let s = r * (1.0 + r2 * (-1.0 / 6.0 + r2 * (1.0 / 120.0 + r2 * (-1.0 / 5040.0))));
    let c = 1.0 + r2 * (-0.5 + r2 * (1.0 / 24.0 + r2 * (-1.0 / 720.0 + r2 * (1.0 / 40320.0))));
    let q = (kf as i32) & 3;
    match q {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}

#[inline]
pub fn sin_f32(x: f32) -> f32 {
    let rem = x - floor_f32(x / TAU) * TAU;
    let shifted = if rem > PI { rem - TAU } else { rem };
    sin_cos_f32(shifted).0
}

#[inline]
pub fn cos_f32(x: f32) -> f32 {
    let rem = x - floor_f32(x / TAU) * TAU;
    let shifted = if rem > PI { rem - TAU } else { rem };
    sin_cos_f32(shifted).1
}

/// 양수 `x > 0`에 대한 소형 자연로그 `ln_f32` (오차 `< 1e-6`).
pub fn ln_f32(x: f32) -> f32 {
    if x <= 0.0 || !x.is_finite() {
        return f32::NEG_INFINITY;
    }
    let bits = x.to_bits();
    let mut exp = ((bits >> 23) as i32) - 127;
    let mut m = f32::from_bits((bits & 0x007f_ffff) | 0x3f80_0000);
    if m > SQRT_2 {
        m *= 0.5;
        exp += 1;
    }
    let t = (m - 1.0) / (m + 1.0);
    let t2 = t * t;
    let poly = 2.0
        * t
        * (1.0
            + t2 * (1.0 / 3.0
                + t2 * (1.0 / 5.0 + t2 * (1.0 / 7.0 + t2 * (1.0 / 9.0)))));
    poly + (exp as f32) * LN_2
}

/// 소형 `exp_f32` (오차 `< 1e-6`, 오버플로·언더플로 포화).
pub fn exp_f32(x: f32) -> f32 {
    if !x.is_finite() {
        return if x > 0.0 { f32::MAX } else { 0.0 };
    }
    if x <= -87.0 {
        return 0.0;
    }
    if x >= 88.0 {
        return f32::MAX;
    }
    let kf = round_f32(x / LN_2);
    let r = x - kf * LN_2;
    let poly = 1.0
        + r * (1.0
            + r * (0.5
                + r * (1.0 / 6.0
                    + r * (1.0 / 24.0 + r * (1.0 / 120.0 + r * (1.0 / 720.0))))));
    let k = kf as i32;
    let bits = ((k + 127).clamp(1, 254) as u32) << 23;
    poly * f32::from_bits(bits)
}

/// 비음수 기저 `base >= 0`에 대한 소형 `pow_f32(base, exp)`.
#[inline]
pub fn pow_f32(base: f32, exp: f32) -> f32 {
    if exp == 0.0 {
        return 1.0;
    }
    if base <= 0.0 || !base.is_finite() || !exp.is_finite() {
        return 0.0;
    }
    if (base - 1.0).abs() < 1e-7 {
        return 1.0;
    }
    exp_f32(exp * ln_f32(base))
}

/// 비음수 `x >= 0`에 대한 소형 세제곱근 `cbrt_f32` (비트 초기 추정 + 뉴턴 3회).
pub fn cbrt_f32(x: f32) -> f32 {
    if x <= 0.0 || !x.is_finite() {
        return 0.0;
    }
    let mut y = f32::from_bits(x.to_bits() / 3 + 0x2a51_37a0);
    for _ in 0..3 {
        let y2 = y * y;
        y = (2.0 * y + x / y2) * (1.0 / 3.0);
    }
    y
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_std_math_matches_std_tightly() {
        for i in 1..=200 {
            let x = (i as f32) / 200.0;
            assert!((pow_f32(x, 2.4) - x.powf(2.4)).abs() < 2e-5);
            assert!((pow_f32(x, 1.0 / 2.4) - x.powf(1.0 / 2.4)).abs() < 2e-5);
            assert!((cbrt_f32(x) - x.cbrt()).abs() < 2e-6);
            let angle = (i as f32 - 100.0) * 0.13;
            assert!((sin_f32(angle) - angle.sin()).abs() < 2e-5);
            assert!((cos_f32(angle) - angle.cos()).abs() < 2e-5);
        }
    }
}
