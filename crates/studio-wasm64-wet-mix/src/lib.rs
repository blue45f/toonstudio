//! ToonStudio 순수 `#![no_std] + alloc` 유화·혼색 세션 가속 커널 (`wasm64` memory64 + `wasm32`).
//!
//! - 외부 크레이트 의존성 0개 (`studio-wasm-ffi-core` 경로 의존성만 사용).
//! - 핵심 연산(`math`, `km7`, `dab`, `session`)은 `#![forbid(unsafe_code)]` 순수 안전 Rust다.
//! - 선형 메모리 포인터 경계와 전역 세션 핸들 테이블만 `ffi` 모듈에 최소 격리한다.

#![cfg_attr(target_family = "wasm", no_std)]
#![cfg_attr(target_arch = "wasm64", feature(simd_wasm64))]
#![deny(unsafe_code)]

extern crate alloc;
#[cfg(test)]
extern crate std;

#[cfg(target_family = "wasm")]
mod allocator;
pub mod dab;
pub mod ffi;
pub mod km7;
pub mod math;
mod roi_simd;
pub mod session;

pub use dab::{
    apply_wet_mix_dab, blur_wet_mix_footprint, eval_wet_mix_dab_texture,
    sample_wet_mix_dab_average, wet_mix_blur_radius, wet_mix_dab_unit, DabParams, DabTextureParams,
    PixelBuffer,
};
pub use km7::{mix_km7_srgb8, mix_ryb_srgb8, Km7Options, MixModel, KM7_REFLECTANCE_FLOOR};
pub use session::{
    OilWetMixSession, SessionMode, WetMixDabInput, WetMixError, WetMixParams, WetMixStateSnapshot,
    DEFAULT_TILE_DIM, MAX_TILE_AXIS, TILE_BITMAP_BYTES,
};

/// FFI ABI 버전 번호.
pub const WET_MIX_ABI_VERSION: u32 = 1;

/// FFI 오류 코드 규약 (음수는 오류, 0 이상은 정상 결과 수).
pub const FFI_ERR_NULL_OR_ALIAS: i32 = -1;
pub const FFI_ERR_INVALID_DIMENSIONS: i32 = -2;
pub const FFI_ERR_INVALID_PARAMETER: i32 = -3;
pub const FFI_ERR_BUFFER_LENGTH: i32 = -4;
pub const FFI_ERR_OUT_OF_BOUNDS: i32 = -5;
pub const FFI_ERR_ALLOC_FAILED: i32 = -6;
pub const FFI_ERR_TILE_NOT_LOADED: i32 = -7;
pub const FFI_ERR_INVALID_HANDLE: i32 = -8;

pub(crate) fn map_error(err: WetMixError) -> i32 {
    match err {
        WetMixError::InvalidDimensions => FFI_ERR_INVALID_DIMENSIONS,
        WetMixError::InvalidParameter => FFI_ERR_INVALID_PARAMETER,
        WetMixError::BufferLengthMismatch => FFI_ERR_BUFFER_LENGTH,
        WetMixError::OutOfBounds => FFI_ERR_OUT_OF_BOUNDS,
        WetMixError::AllocationFailed => FFI_ERR_ALLOC_FAILED,
        WetMixError::TileNotLoaded => FFI_ERR_TILE_NOT_LOADED,
    }
}
