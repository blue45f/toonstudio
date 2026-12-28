#![forbid(unsafe_code)]
//! 물리 파티클 커널용 `#![no_std]` 결정론 PRNG·초월함수(`exp`, `sin_cos`, `hypot`) 헬퍼.

use core::f64::consts::{FRAC_2_PI, FRAC_PI_4, LOG2_E};

use crate::geometry_and_crc::sqrt_f64_no_std;

#[inline]
pub(crate) fn f32_finite(value: f64) -> f32 {
    if value.is_finite() {
        value as f32
    } else {
        0.0
    }
}

#[inline]
pub(crate) fn clamp01(value: f64) -> f64 {
    value.clamp(0.0, 1.0)
}

#[inline]
pub fn mix32(value: u32) -> u32 {
    let mut mixed = value;
    mixed ^= mixed >> 16;
    mixed = mixed.wrapping_mul(0x7feb_352d);
    mixed ^= mixed >> 15;
    mixed = mixed.wrapping_mul(0x846c_a68b);
    mixed ^= mixed >> 16;
    mixed
}

#[inline]
pub fn prng_spawn_hash(seed: u32, spawn: u32) -> u32 {
    mix32(seed ^ spawn.wrapping_add(1).wrapping_mul(0x9e37_79b1))
}

#[inline]
pub fn deterministic_unit_from_spawn(h_spawn: u32, particle: u32, step: u32, channel: u32) -> f64 {
    let h_p = mix32(h_spawn ^ particle.wrapping_add(1).wrapping_mul(0x85eb_ca77));
    let h_s = mix32(h_p ^ step.wrapping_add(1).wrapping_mul(0xc2b2_ae3d));
    let v = mix32(h_s ^ channel.wrapping_add(1).wrapping_mul(0x27d4_eb2f));
    (v as f64) / 4_294_967_296.0
}

#[inline]
pub fn deterministic_signed_pair(h_spawn: u32, particle: u32, step_term: u32, ch_a: u32, ch_b: u32) -> (f64, f64) {
    let h_p = mix32(h_spawn ^ particle.wrapping_add(1).wrapping_mul(0x85eb_ca77));
    let h_s = mix32(h_p ^ step_term);
    let a = mix32(h_s ^ ch_a.wrapping_add(1).wrapping_mul(0x27d4_eb2f));
    let b = mix32(h_s ^ ch_b.wrapping_add(1).wrapping_mul(0x27d4_eb2f));
    (
        (a as f64) / 4_294_967_296.0 * 2.0 - 1.0,
        (b as f64) / 4_294_967_296.0 * 2.0 - 1.0,
    )
}

#[inline]
pub fn deterministic_unit(seed: u32, spawn: u32, particle: u32, step: u32, channel: u32) -> f64 {
    deterministic_unit_from_spawn(prng_spawn_hash(seed, spawn), particle, step, channel)
}

#[inline]
pub fn deterministic_signed(seed: u32, spawn: u32, particle: u32, step: u32, channel: u32) -> f64 {
    deterministic_unit(seed, spawn, particle, step, channel) * 2.0 - 1.0
}

/// 플로우 필드 높이 격자 선형 보간 (`gx`, `gy`는 격자 좌표계).
#[inline]
pub(crate) fn sample_flow_grid(
    heights: &[f32],
    w: usize,
    h: usize,
    max_x: f64,
    max_y: f64,
    gx_raw: f64,
    gy_raw: f64,
) -> f64 {
    if !gx_raw.is_finite() || !gy_raw.is_finite() {
        return f64::NAN;
    }
    let gx = gx_raw.clamp(0.0, max_x);
    let gy = gy_raw.clamp(0.0, max_y);
    let x0 = gx as usize;
    let y0 = gy as usize;
    let x1 = (x0 + 1).min(w - 1);
    let y1 = (y0 + 1).min(h - 1);
    let tx = gx - (x0 as f64);
    let ty = gy - (y0 as f64);
    let row0 = y0 * w;
    let row1 = y1 * w;
    let tl = f64::from(heights[row0 + x0]);
    let tr = f64::from(heights[row0 + x1]);
    let bl = f64::from(heights[row1 + x0]);
    let br = f64::from(heights[row1 + x1]);
    let top = tl + (tr - tl) * tx;
    let bottom = bl + (br - bl) * tx;
    top + (bottom - top) * ty
}

#[inline]
pub(crate) fn pow2_f64(k: i32) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// `#![no_std]` 고정밀 `exp(x)` (fdlibm `e_exp` 코디-웨이트 + 5차 근사, 전 구간 < 1e-14 오차).
pub(crate) fn exp_f64_no_std(x: f64) -> f64 {
    const LN2_HI: f64 = 6.931_471_803_691_238e-1;
    const LN2_LO: f64 = 1.908_214_929_270_587_7e-10;
    const P1: f64 = 1.666_666_666_666_660_2e-1;
    const P2: f64 = -2.777_777_777_701_559_3e-3;
    const P3: f64 = 6.613_756_321_437_934e-5;
    const P4: f64 = -1.653_390_220_546_525_2e-6;
    const P5: f64 = 4.138_136_797_057_238_5e-8;

    if x.is_nan() {
        return x;
    }
    if x > 709.782_712_893_384 {
        return f64::INFINITY;
    }
    if x < -745.133_219_101_941_2 {
        return 0.0;
    }
    if x == 0.0 {
        return 1.0;
    }
    let k = if x >= 0.0 {
        (x * LOG2_E + 0.5) as i32
    } else {
        (x * LOG2_E - 0.5) as i32
    };
    let kf = f64::from(k);
    let hi = x - kf * LN2_HI;
    let lo = kf * LN2_LO;
    let r = hi - lo;
    let t = r * r;
    let c = r - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
    let y = 1.0 - ((lo - (r * c) / (2.0 - c)) - hi);
    let k1 = k / 2;
    let k2 = k - k1;
    (y * pow2_f64(k1)) * pow2_f64(k2)
}

#[inline]
fn kernel_sin(x: f64, y: f64) -> f64 {
    const S1: f64 = -1.666_666_666_666_663_2e-1;
    const S2: f64 = 8.333_333_333_322_49e-3;
    const S3: f64 = -1.984_126_982_985_795e-4;
    const S4: f64 = 2.755_731_370_707_006_8e-6;
    const S5: f64 = -2.505_076_025_340_686_3e-8;
    const S6: f64 = 1.589_690_995_211_55e-10;
    let z = x * x;
    let w = z * z;
    let r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6);
    let v = z * x;
    x - ((z * (0.5 * y - v * r) - y) - v * S1)
}

#[inline]
fn kernel_cos(x: f64, y: f64) -> f64 {
    const C1: f64 = 4.166_666_666_666_66e-2;
    const C2: f64 = -1.388_888_888_887_411e-3;
    const C3: f64 = 2.480_158_728_947_673e-5;
    const C4: f64 = -2.755_731_435_139_066_3e-7;
    const C5: f64 = 2.087_572_321_298_175e-9;
    const C6: f64 = -1.135_964_755_778_819_5e-11;
    let z = x * x;
    let w = z * z;
    let r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
    let hz = 0.5 * z;
    let t = 1.0 - hz;
    t + (((1.0 - t) - hz) + (z * r - x * y))
}

#[inline]
fn two_sum_sub(a: f64, b: f64) -> (f64, f64) {
    let s = a - b;
    let err = if a.abs() >= b.abs() {
        (a - s) - b
    } else {
        a - (s + b)
    };
    (s, err)
}

/// `#![no_std]` 고정밀 `sin_cos(x)` (fdlibm 3단 코디-웨이트 + 커널 다항식).
pub(crate) fn sin_cos_f64_no_std(x: f64) -> (f64, f64) {
    const PIO2_1: f64 = 1.570_796_326_734_125_6;
    const PIO2_2: f64 = 6.077_100_506_303_966e-11;
    const PIO2_3: f64 = 2.022_266_248_711_166_5e-21;
    const PIO2_3T: f64 = 8.478_427_660_368_9e-32;

    if !x.is_finite() {
        return (f64::NAN, f64::NAN);
    }
    if x.abs() <= FRAC_PI_4 {
        return (kernel_sin(x, 0.0), kernel_cos(x, 0.0));
    }
    let scaled = x * FRAC_2_PI;
    let n = if scaled >= 0.0 {
        (scaled + 0.5) as i64
    } else {
        (scaled - 0.5) as i64
    };
    let fn_val = n as f64;
    let r1 = x - fn_val * PIO2_1;
    let (r2, e2) = two_sum_sub(r1, fn_val * PIO2_2);
    let (r3, e3) = two_sum_sub(r2, fn_val * PIO2_3);
    let y = (e2 + e3) - fn_val * PIO2_3T;
    let s = kernel_sin(r3, y);
    let c = kernel_cos(r3, y);
    match n & 3 {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}

#[inline]
pub(crate) fn hypot_f64_no_std(dx: f64, dy: f64) -> f64 {
    let ax = dx.abs();
    let ay = dy.abs();
    if ax.is_infinite() || ay.is_infinite() {
        return f64::INFINITY;
    }
    if ax.is_nan() || ay.is_nan() {
        return f64::NAN;
    }
    let (hi, lo) = if ax >= ay { (ax, ay) } else { (ay, ax) };
    if hi == 0.0 {
        return 0.0;
    }
    if (1e-150..=1e150).contains(&hi) {
        sqrt_f64_no_std(dx * dx + dy * dy)
    } else {
        let r = lo / hi;
        hi * sqrt_f64_no_std(1.0 + r * r)
    }
}
