//! ToonStudio 3D 전용 순수 안전 Rust `#![no_std] + alloc` WASM64(`memory64`) + WASM32 가속 커널.
//!
//! - 외부 `crates.io` 의존성 0개 (`studio-wasm-ffi-core` 로컬 워크스페이스 경로만 의존).
//! - 5개 핵심 알고리즘 모듈(`mesh_sculpt_and_skp`, `live_ink_lt`, `bvh_cull_indirect`,
//!   `vrm_springbone_morph`, `tile_vram_budget`)은 모두 `#![forbid(unsafe_code)]`로 유지한다.
//! - C-ABI 선형 메모리 포인터 경계와 최소 `unsafe`는 `wasm_ffi` 모듈에만 격리한다.

#![cfg_attr(target_family = "wasm", no_std)]
#![cfg_attr(target_arch = "wasm64", feature(simd_wasm64))]
#![deny(unsafe_code)]

extern crate alloc;

#[cfg(target_family = "wasm")]
mod allocator;

pub mod bvh_cull_indirect;
pub mod hlr_occlusion;
pub mod lift3d_depth_and_symmetry;
pub mod lift3d_mask_and_grid;
pub mod live_ink_lt;
pub mod lt_canonical_stages;
pub mod lt_fused_pipeline;
pub mod lt_six_pass_compositor;
pub mod mesh_sculpt_and_skp;
pub mod pathtrace_sah_bvh;
pub mod pose_ik_kinematics;
pub(crate) mod scalar_clamp_sort;
pub mod simd_math;
pub mod skp_topology_and_hybrid_sculpt;
pub mod tile_vram_budget;
pub mod vrm_body_shape_morphs;
pub mod vrm_garment_conform;
pub mod vrm_skin_floor;
pub mod vrm_skin_transfer;
pub mod vrm_springbone_morph;
pub mod vrm_texture_paint;
pub mod vrm_welded_normals;
pub mod xpbd_cloth_capsules;
pub mod xpbd_self_and_finalize;
pub mod xpbd_substep_and_broadphase;

/// FFI 경계 모듈 (선형 메모리 포인터 검증·슬라이스 변환 전용 최소 `unsafe` 격리).
#[allow(unsafe_code)]
pub mod wasm_ffi;

/// 확장 3D 커널 FFI 경계 모듈 (정본 LT 5종·SKP 토폴로지/병합·Hybrid 8브러시·배치 IK/시선).
#[allow(unsafe_code)]
pub mod wasm_ffi_extended;

/// BVH 빌드·Lift3D 마스크/리샘플/사각형·6패스 LT 합성 FFI 경계 모듈.
#[allow(unsafe_code)]
pub mod wasm_ffi_bvh_lift3d_lt;

/// VRM 의상 버텍스 컨폼·피부 관통 밀어내기·언더메시 트리밍 FFI 경계 모듈.
#[allow(unsafe_code)]
pub mod wasm_ffi_vrm_garment;

/// XPBD 의상 거리 제약·스웹 캡슐 충돌·인체 캡슐 접촉 투영 FFI 경계 모듈.
#[allow(unsafe_code)]
pub mod wasm_ffi_xpbd_cloth;

/// XPBD 의상 단일 호출 융합 서브스텝·정수 공간 해시 자가충돌 브로드페이즈 FFI 경계 모듈.
#[allow(unsafe_code)]
pub mod wasm_ffi_xpbd_substep;

/// VRM 스킨 가중치 전이·텍스처 페인트 배치·3D 벡터 선화 HLR FFI 경계 모듈.
#[allow(unsafe_code)]
pub mod wasm_ffi_vrm_paint_hlr;

/// VRM 살갗 바닥 투영·체형 모프 12키·용접 스무스 법선 FFI 경계 모듈.
#[allow(unsafe_code)]
pub mod wasm_ffi_vrm_body_shape;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_bvh_lift3d_lt;

/// 3D 가속 커널 ABI 버전.
pub const SCENE3D_KERNELS_ABI_VERSION: u32 = 1;

/// 5대 3D 가속 모듈 기능 비트마스크 (`0b1_1111 = 0x1F`).
pub const CAP_MESH_SCULPT_SKP: u32 = 1 << 0;
pub const CAP_LIVE_INK_LT: u32 = 1 << 1;
pub const CAP_BVH_CULL_INDIRECT: u32 = 1 << 2;
pub const CAP_VRM_SPRINGBONE_MORPH: u32 = 1 << 3;
pub const CAP_TILE_VRAM_BUDGET: u32 = 1 << 4;
pub const SCENE3D_KERNELS_CAPABILITIES: u32 = CAP_MESH_SCULPT_SKP
    | CAP_LIVE_INK_LT
    | CAP_BVH_CULL_INDIRECT
    | CAP_VRM_SPRINGBONE_MORPH
    | CAP_TILE_VRAM_BUDGET;

/// 확장 3D 커널 기능 비트마스크 (`0b1_1111 = 0x1F`).
pub const EXT_CAP_SIMD128_ACCEL: u32 = 1 << 0;
pub const EXT_CAP_LT_CANONICAL_STAGES: u32 = 1 << 1;
pub const EXT_CAP_SKP_TOPOLOGY_MERGE: u32 = 1 << 2;
pub const EXT_CAP_HYBRID_SCULPT_8BRUSH: u32 = 1 << 3;
pub const EXT_CAP_POSE_IK_GAZE: u32 = 1 << 4;
pub const SCENE3D_KERNELS_EXT_CAPABILITIES: u32 = EXT_CAP_SIMD128_ACCEL
    | EXT_CAP_LT_CANONICAL_STAGES
    | EXT_CAP_SKP_TOPOLOGY_MERGE
    | EXT_CAP_HYBRID_SCULPT_8BRUSH
    | EXT_CAP_POSE_IK_GAZE;

/// FFI 오류 코드 규약 (음수는 오류, 0 이상은 정상 결과 수).
pub const FFI_ERR_NULL_OR_ALIAS: i32 = -1;
pub const FFI_ERR_INVALID_DIMENSIONS: i32 = -2;
pub const FFI_ERR_INVALID_PARAMETER: i32 = -3;
pub const FFI_ERR_BUFFER_LENGTH: i32 = -4;
pub const FFI_ERR_OUT_OF_BOUNDS: i32 = -5;
pub const FFI_ERR_BUDGET_EXCEEDED: i32 = -6;
pub const FFI_ERR_ALLOC_FAILED: i32 = -7;

/// 3D 커널 공통 오류 열거형.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scene3dKernelError {
    InvalidDimensions,
    InvalidParameter,
    BufferLengthMismatch,
    OutOfBounds,
    BudgetExceeded,
    AllocationFailed,
}

pub(crate) const fn map_kernel_error(err: Scene3dKernelError) -> i32 {
    match err {
        Scene3dKernelError::InvalidDimensions => FFI_ERR_INVALID_DIMENSIONS,
        Scene3dKernelError::InvalidParameter => FFI_ERR_INVALID_PARAMETER,
        Scene3dKernelError::BufferLengthMismatch => FFI_ERR_BUFFER_LENGTH,
        Scene3dKernelError::OutOfBounds => FFI_ERR_OUT_OF_BOUNDS,
        Scene3dKernelError::BudgetExceeded => FFI_ERR_BUDGET_EXCEEDED,
        Scene3dKernelError::AllocationFailed => FFI_ERR_ALLOC_FAILED,
    }
}

/// `#![no_std]` 하드웨어 SIMD128 `f64x2.sqrt` / 결정론 `f64` 제곱근.
#[inline]
pub(crate) fn sqrt_f64(x: f64) -> f64 {
    simd_math::sqrt_f64(x)
}

/// `#![no_std]` 하드웨어 SIMD128 `f32x4.sqrt` / 결정론 `f32` 제곱근.
#[inline]
pub(crate) fn sqrt_f32(x: f32) -> f32 {
    simd_math::sqrt_f32(x)
}

/// `#![no_std]` 결정론적 `floor(f64)`.
#[inline]
pub(crate) fn floor_f64(x: f64) -> f64 {
    if !x.is_finite() || x.abs() >= 4_503_599_627_370_496.0 {
        return x;
    }
    let trunc = (x as i64) as f64;
    if x < trunc {
        trunc - 1.0
    } else {
        trunc
    }
}

/// `#![no_std]` JS `Math.round` 동등 반올림 (`floor(x + 0.5)`).
#[inline]
pub(crate) fn round_js_f64(x: f64) -> f64 {
    floor_f64(x + 0.5)
}

#[inline]
pub(crate) fn clamp01_f64(v: f64) -> f64 {
    if !v.is_finite() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}

#[inline]
pub(crate) fn clamp01_f32(v: f32) -> f32 {
    if !v.is_finite() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}

#[inline]
pub(crate) fn round_clamp_u8_f64(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        round_js_f64(v) as u8
    }
}

/// `#![no_std]` 고정밀 `(sin(x), cos(x))` (`f64` 범위 축소 + 13차 다항식, 오차 `< 1e-13`).
pub(crate) fn sin_cos_f64(x: f64) -> (f64, f64) {
    if !x.is_finite() {
        return (0.0, 1.0);
    }
    const PI: f64 = core::f64::consts::PI;
    const TAU: f64 = core::f64::consts::TAU;
    const HALF_PI: f64 = core::f64::consts::FRAC_PI_2;
    const QUARTER_PI: f64 = core::f64::consts::FRAC_PI_4;

    let k = floor_f64(x / TAU);
    let mut a = x - k * TAU;
    if a < 0.0 {
        a += TAU;
    }

    let mut sin_sign = 1.0_f64;
    let mut cos_sign = 1.0_f64;
    if a > PI {
        a -= PI;
        sin_sign = -1.0;
        cos_sign = -1.0;
    }
    if a > HALF_PI {
        a = PI - a;
        cos_sign = -cos_sign;
    }

    let swap = a > QUARTER_PI;
    let u = if swap { HALF_PI - a } else { a };
    let u2 = u * u;

    // sin(u) = u * (1 - u^2/3! + u^4/5! - u^6/7! + u^8/9! - u^10/11! + u^12/13!)
    let s = u
        * (1.0
            + u2 * (-1.0 / 6.0
                + u2 * (1.0 / 120.0
                    + u2 * (-1.0 / 5040.0
                        + u2 * (1.0 / 362_880.0
                            + u2 * (-1.0 / 39_916_800.0 + u2 * (1.0 / 6_227_020_800.0)))))));
    // cos(u) = 1 - u^2/2! + u^4/4! - u^6/6! + u^8/8! - u^10/10! + u^12/12!
    let c = 1.0
        + u2 * (-0.5
            + u2 * (1.0 / 24.0
                + u2 * (-1.0 / 720.0
                    + u2 * (1.0 / 40_320.0
                        + u2 * (-1.0 / 3_628_800.0 + u2 * (1.0 / 479_001_600.0))))));

    if swap {
        (sin_sign * c, cos_sign * s)
    } else {
        (sin_sign * s, cos_sign * c)
    }
}

/// `#![no_std]` 결정론적 `ln(x)` (`x > 0.0`).
pub(crate) fn ln_f64(x: f64) -> f64 {
    const LN2: f64 = core::f64::consts::LN_2;
    const SQRT2: f64 = core::f64::consts::SQRT_2;
    if !x.is_finite() || x <= 0.0 {
        return f64::NEG_INFINITY;
    }
    let bits = x.to_bits();
    let mut exp = ((bits >> 52) & 0x7FF) as i32 - 1023;
    let mut m = f64::from_bits((bits & 0x000F_FFFF_FFFF_FFFF) | (1023u64 << 52));
    if m > SQRT2 {
        m *= 0.5;
        exp += 1;
    }
    let t = (m - 1.0) / (m + 1.0);
    let t2 = t * t;
    let poly = 2.0
        * t
        * (1.0
            + t2 * (1.0 / 3.0
                + t2 * (1.0 / 5.0
                    + t2 * (1.0 / 7.0
                        + t2 * (1.0 / 9.0 + t2 * (1.0 / 11.0 + t2 * (1.0 / 13.0)))))));
    poly + f64::from(exp) * LN2
}

/// `#![no_std]` 결정론적 `exp(x)` (스크린톤 감마·보간용).
pub(crate) fn exp_f64(x: f64) -> f64 {
    const LN2: f64 = core::f64::consts::LN_2;
    if !x.is_finite() {
        return if x.is_sign_positive() {
            f64::INFINITY
        } else {
            0.0
        };
    }
    if x < -708.0 {
        return 0.0;
    }
    if x > 709.0 {
        return f64::INFINITY;
    }
    let k = round_js_f64(x / LN2) as i32;
    let r = x - f64::from(k) * LN2;
    let p = 1.0
        + r * (1.0
            + r * (0.5
                + r * (1.0 / 6.0
                    + r * (1.0 / 24.0
                        + r * (1.0 / 120.0
                            + r * (1.0 / 720.0
                                + r * (1.0 / 5040.0
                                    + r * (1.0 / 40_320.0
                                        + r * (1.0 / 362_880.0 + r * (1.0 / 3_628_800.0))))))))));
    let scale_exp = scalar_clamp_sort::clamp_i32(k + 1023, 1, 2046) as u64;
    p * f64::from_bits(scale_exp << 52)
}

/// `#![no_std]` `base^exponent` (`base >= 0.0`).
#[inline]
pub(crate) fn pow_unit_f64(base: f64, exponent: f64) -> f64 {
    if !base.is_finite() || base <= 0.0 {
        return 0.0;
    }
    if base >= 1.0 {
        return 1.0;
    }
    exp_f64(exponent * ln_f64(base))
}
