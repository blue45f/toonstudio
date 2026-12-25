//! SIMD `Vec4f` 바운즈 누적과 f64 사원수·벡터 정규화.

#![forbid(unsafe_code)]

use crate::simd_math::sqrt_f64;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f32x4, f32x4_extract_lane, f32x4_pmax, f32x4_pmin, f32x4_splat, v128};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f32x4, f32x4_extract_lane, f32x4_pmax, f32x4_pmin, f32x4_splat, v128};

/// `pmin(cur, val)` = `if val < cur { val } else { cur }`, `pmax(cur, val)` = `if val > cur { val } else { cur }`로
/// IEEE-754 `-0.0`·`NaN` 순서까지 스칼라 비교와 100% 비트 동등하다.
#[derive(Clone, Copy)]
#[repr(transparent)]
pub(crate) struct Vec4f(
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    v128,
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    [f32; 4],
);

impl Vec4f {
    #[inline(always)]
    pub(crate) fn new(x: f32, y: f32, z: f32, w: f32) -> Self {
        #[cfg(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        ))]
        {
            Self(f32x4(x, y, z, w))
        }
        #[cfg(not(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        )))]
        {
            Self([x, y, z, w])
        }
    }

    #[inline(always)]
    pub(crate) fn splat(v: f32) -> Self {
        #[cfg(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        ))]
        {
            Self(f32x4_splat(v))
        }
        #[cfg(not(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        )))]
        {
            Self([v; 4])
        }
    }

    /// 레인별 `if val < self { val } else { self }` (`f32x4.pmin` 하드웨어 단일 명령).
    #[inline(always)]
    pub(crate) fn pmin(self, val: Self) -> Self {
        #[cfg(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        ))]
        {
            Self(f32x4_pmin(self.0, val.0))
        }
        #[cfg(not(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        )))]
        {
            Self([
                if val.0[0] < self.0[0] {
                    val.0[0]
                } else {
                    self.0[0]
                },
                if val.0[1] < self.0[1] {
                    val.0[1]
                } else {
                    self.0[1]
                },
                if val.0[2] < self.0[2] {
                    val.0[2]
                } else {
                    self.0[2]
                },
                if val.0[3] < self.0[3] {
                    val.0[3]
                } else {
                    self.0[3]
                },
            ])
        }
    }

    /// 레인별 `if val > self { val } else { self }` (`f32x4.pmax` 하드웨어 단일 명령).
    #[inline(always)]
    pub(crate) fn pmax(self, val: Self) -> Self {
        #[cfg(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        ))]
        {
            Self(f32x4_pmax(self.0, val.0))
        }
        #[cfg(not(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        )))]
        {
            Self([
                if val.0[0] > self.0[0] {
                    val.0[0]
                } else {
                    self.0[0]
                },
                if val.0[1] > self.0[1] {
                    val.0[1]
                } else {
                    self.0[1]
                },
                if val.0[2] > self.0[2] {
                    val.0[2]
                } else {
                    self.0[2]
                },
                if val.0[3] > self.0[3] {
                    val.0[3]
                } else {
                    self.0[3]
                },
            ])
        }
    }

    #[inline(always)]
    pub(crate) fn to_xyz(self) -> [f32; 3] {
        #[cfg(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        ))]
        {
            [
                f32x4_extract_lane::<0>(self.0),
                f32x4_extract_lane::<1>(self.0),
                f32x4_extract_lane::<2>(self.0),
            ]
        }
        #[cfg(not(all(
            any(target_arch = "wasm32", target_arch = "wasm64"),
            target_feature = "simd128"
        )))]
        {
            [self.0[0], self.0[1], self.0[2]]
        }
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
#[inline(never)]
pub(crate) fn vec3_normalize_f64(v: [f64; 3], fallback: [f64; 3]) -> [f64; 3] {
    let len = vec3_len_f64(v);
    if len > QUAT_VEC_ZERO_EPS {
        let inv = 1.0 / len;
        [v[0] * inv, v[1] * inv, v[2] * inv]
    } else {
        fallback
    }
}

/// 단위 사원수 정규화(`len <= 1e-12`이면 항등 `[0, 0, 0, 1]`).
#[inline(never)]
pub(crate) fn quat_norm_f64(q: [f64; 4]) -> [f64; 4] {
    let len = sqrt_f64(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
    if len > QUAT_VEC_ZERO_EPS {
        let inv = 1.0 / len;
        [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv]
    } else {
        [0.0, 0.0, 0.0, 1.0]
    }
}

/// 사원수 곱 `a * b` (`[x, y, z, w]`).
#[inline(never)]
pub(crate) fn quat_mul_f64(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    [
        a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
        a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
        a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

/// 사원수 `q`로 3D 벡터 `v`를 회전한다.
#[inline(never)]
pub(crate) fn quat_rotate_f64(q: [f64; 4], v: [f64; 3]) -> [f64; 3] {
    let tx = 2.0 * (q[1] * v[2] - q[2] * v[1]);
    let ty = 2.0 * (q[2] * v[0] - q[0] * v[2]);
    let tz = 2.0 * (q[0] * v[1] - q[1] * v[0]);
    [
        v[0] + q[3] * tx + q[1] * tz - q[2] * ty,
        v[1] + q[3] * ty + q[2] * tx - q[0] * tz,
        v[2] + q[3] * tz + q[0] * ty - q[1] * tx,
    ]
}

/// 두 단위 벡터 `from -> to` 회전 사원수 (`three.js Quaternion.setFromUnitVectors` 비트 동등).
#[inline(never)]
pub(crate) fn quat_from_unit_vectors_f64(
    from: [f64; 3],
    to: [f64; 3],
    fallback: [f64; 3],
) -> [f64; 4] {
    let f = vec3_normalize_f64(from, fallback);
    let t = vec3_normalize_f64(to, fallback);
    let mut r = f[0] * t[0] + f[1] * t[1] + f[2] * t[2] + 1.0;
    let (x, y, z) = if r < QUAT_VEC_ZERO_EPS {
        r = 0.0;
        if f[0].abs() > f[2].abs() {
            (-f[1], f[0], 0.0)
        } else {
            (0.0, -f[2], f[1])
        }
    } else {
        (
            f[1] * t[2] - f[2] * t[1],
            f[2] * t[0] - f[0] * t[2],
            f[0] * t[1] - f[1] * t[0],
        )
    };
    quat_norm_f64([x, y, z, r])
}
