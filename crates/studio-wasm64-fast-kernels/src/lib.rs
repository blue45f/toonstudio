//! ToonStudio Wave-54 `fast-anything` 외곽 루프 4종 Rust WASM64(memory64) + WASM32 가속 크레이트.
//!
//! - `target_family = "wasm"` 빌드에서는 `#![no_std]` + `extern crate alloc`로 컴파일되어
//!   `-Z build-std=core,alloc`로 실제 `wasm64-unknown-unknown` (`memory64`, Section 5 `flags = 0x04`)과
//!   `wasm32-unknown-unknown` (`flags = 0x00`) 바이너리를 모두 생성한다.
//! - 모든 핵심 알고리즘(`kernels` 모듈)은 `#![forbid(unsafe_code)]` 순수 안전 Rust이며,
//!   C-ABI 선형 메모리 포인터 경계만 이 파일의 최소 `unsafe` 블록에 격리한다.

#![cfg_attr(target_family = "wasm", no_std)]
#![cfg_attr(target_arch = "wasm64", feature(simd_wasm64))]
#![deny(unsafe_code)]

extern crate alloc;

#[cfg(target_family = "wasm")]
mod allocator;

/// 프리리스트 노드 주소 검증 순수 함수 (호스트 테스트 가능).
#[cfg(test)]
mod free_list_validation;

pub mod codec_and_qa_kernels;
pub mod extended_kernels;
pub mod extra_kernels;
pub mod glow_bloom_blur_simd;
pub mod inkwash_fluid_kernel;
pub mod kernels;
pub mod luminous_ribbon_kernel;
pub mod media_dab_modulation_kernel;
pub mod oil_bristle_banding_kernel;
mod pigment_km16_conc_cache;
pub mod pigment_km16_mix_kernel;
pub mod pool_and_spatial_kernels;
mod scratch_pool;
pub mod simd_compositor;
mod simd_drawing_hotpath;
mod supergap_drawing_ffi;
pub mod supergap_drawing_kernels;
pub mod tactile_relief_simd;
pub mod watercolor_relief_simd;
pub use codec_and_qa_kernels::{
    crc32_ieee_u8, png_unfilter_scanlines_u8, tile_ssd_inpaint_match_rgba, ycbcr_ssim_windowed_f32,
};
pub use extended_kernels::{
    foley_biquad_friction_block, photo_sketch_extract_lines, wet_paper_capillary_step,
    xpbd_cloth_distance_step, FOLEY_DEFAULT_SEED, FOLEY_MAX_SAMPLES, FOLEY_STATE_LEN,
    PHOTO_SKETCH_MAX_RADIUS, XPBD_MAX_ITERATIONS,
};
pub(crate) use extended_kernels::{sin_cos_f32, sqrt_f32 as fast_sqrt_f32};
pub use extra_kernels::{
    atrous_denoise_step_rgba, hairline_dark_ridge_binarize_u8, subink_antibleed_dilate_u8,
};
pub use kernels::{
    meijster_edt2d_sq_f32, oil_bristle_stamp_accumulate_rgba, pack_bc1_tile_rgba_to_64bit,
    sdf_gap_close_flood_fill_u8, FastKernelError, OilBristleConfig,
};
pub use luminous_ribbon_kernel::{
    luminous_emit_round_cap_f32, luminous_extrude_section_quad_f32,
    luminous_extrude_sections_batch_f32, normalize_ccw_in_place_f32, quantize_luminous_f32,
    signed_polygon_area_f32, LUMINOUS_QUAD_FLOATS, LUMINOUS_QUANTIZE_SCALE,
    LUMINOUS_ROUND_CAP_FLOATS, LUMINOUS_ROUND_COS_24, LUMINOUS_ROUND_SIN_24, LUMINOUS_ROUND_STEPS,
};
pub use media_dab_modulation_kernel::{
    fbm_2d, hash2_u32, media_dab_modulate_batch_f32, media_dab_modulate_sample, value_noise_2d,
    MediaDabModulation, MEDIA_DAB_INPUT_STRIDE_F32, MEDIA_DAB_OUTPUT_STRIDE_F32,
};
pub use oil_bristle_banding_kernel::{
    oil_band_runs_i8, oil_wet_into_wet_envelope_f32, OIL_FIXED_MAX_LOAD, OIL_WIDTH_BUCKETS,
    OIL_WIDTH_BUCKET_SIZE,
};
pub use pigment_km16_mix_kernel::{
    mix_km16_pigments_batch_f64, mix_km16_pigments_srgb8, KM16_MIX_INPUT_STRIDE_F64,
    KM16_MIX_OUTPUT_STRIDE_F64,
};
pub use pool_and_spatial_kernels::{
    batch_trs_obb_3d, spatial_hash_hit_test_2d, PoolSpatialError, RingSlabOffsetPool,
    HALF_EXT_3D_STRIDE, MAT4_3D_STRIDE, SLAB_DEFAULT_CAP_BYTES, TRS_3D_STRIDE,
};
pub use simd_compositor::{
    composite_rgba_fixed_simd, composite_rgba_premul_scalar, eval_catmull_rom_batch_simd,
    rcas_sharpen_tile_rgba_simd, stamp_soft_dab_rgba_simd, FastBlendMode,
};
pub use supergap_drawing_kernels::{
    halftone_rot_screen_u8, kuwahara_ink_smooth_rgba, polyline_intersect_erase_spans_f32,
    rgba_to_cmyk_gcr_u8,
};
pub use glow_bloom_blur_simd::{
    boxes_for_gauss_3_radii, glow_bloom_alpha_blur_lut_rgba, glow_bloom_alpha_blur_lut_rgba_inplace,
};
pub use tactile_relief_simd::{apply_tactile_relief_rgba_inplace, TactileReliefParams};
pub use watercolor_relief_simd::{
    vivid_watercolor_edge_rgba_inplace, VividWatercolorEdgeStats,
};

/// FFI ABI 버전 번호.
pub const FAST_KERNELS_ABI_VERSION: u32 = 1;
/// 기본 4종 외곽 루프 커널 기능 비트마스크 (`0b1111 = 0x0F`, Wave-54 하위 호환 유지).
pub const FAST_KERNELS_CAPABILITIES: u32 = 0x0F;
/// 확장 3종 커널 기능 비트마스크 (`0b0111 = 0x07`: À-Trous | 600DPI Hairline | Sub-Ink Anti-Bleed).
pub const FAST_KERNELS_EXT_CAPABILITIES: u32 = 0x07;
/// Wave-2 커널 기능 비트 (`1 << 3`, Track-14 2차 커널 군 식별 비트).
pub const CAP_WAVE2_KERNELS: u32 = 1 << 3;
/// Wave-2 4종 커널 기능 비트마스크 (`0b1111 = 0x0F`: XPBD | Wet-Paper | Sketch-Extract | Foley-DSP, `CAP_WAVE2_KERNELS` 포함).
pub const FAST_KERNELS_WAVE2_CAPABILITIES: u32 = 0x0F;

/// 선형 메모리 할당 정렬(16바이트).
const WASM_ALLOC_ALIGN: usize = 16;

/// FFI 오류 코드 규약 (음수는 오류, 0 이상은 처리된 픽셀/블록 수).
pub const FFI_ERR_NULL_OR_ALIAS: i32 = -1;
pub const FFI_ERR_INVALID_DIMENSIONS: i32 = -2;
pub const FFI_ERR_INVALID_PARAMETER: i32 = -3;
pub const FFI_ERR_BUFFER_LENGTH: i32 = -4;
pub const FFI_ERR_OUT_OF_BOUNDS: i32 = -5;

pub(crate) fn map_kernel_error(err: FastKernelError) -> i32 {
    match err {
        FastKernelError::InvalidDimensions => FFI_ERR_INVALID_DIMENSIONS,
        FastKernelError::BufferLengthMismatch => FFI_ERR_BUFFER_LENGTH,
        FastKernelError::InvalidParameter => FFI_ERR_INVALID_PARAMETER,
        FastKernelError::OutOfBoundsSeed => FFI_ERR_OUT_OF_BOUNDS,
    }
}
pub(crate) use studio_wasm_ffi_core::{count_to_i32, ffi_range_valid, ranges_overlap};

/// FFI 경계 모듈 (선형 메모리 포인터 검증 및 슬라이스 변환 전용 최소 `unsafe` 격리).
#[allow(unsafe_code)]
pub mod wasm_ffi;

#[cfg(test)]
mod extended_tests;

#[cfg(test)]
mod tests;
