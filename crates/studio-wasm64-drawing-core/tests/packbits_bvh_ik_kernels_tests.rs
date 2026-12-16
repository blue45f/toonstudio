//! Wave-2 순수 Rust 네이티브 커널 통합·경계·NaN/Inf·C-ABI FFI 테스트 스위트.
//!
//! - `psd_psb_codec_kernel`: PackBits RLE 왕복·오버런 차단, PSD(v1)/PSB(v2, >4 GiB 64비트) 다중 레이어 코덱
//! - `bvh3d_sah_raycast_kernel`: 32B 캐시 정렬 SAH BVH, Slab+Möller-Trumbore 레이캐스트, 구체 겹침 Voronoi 쿼리
//! - `humanoid_body_ik_kernel`: 2-Bone 폴 벡터/소프트 과신전/바닥 접지 IK, 감쇠 다관절 척추 CCD IK
//! - `wasm_ffi::wave2_native_kernels`: 6종 C-ABI FFI 진입점 정상·오류·별칭·정렬 경계 검증

#[cfg(feature = "extended-3d")]
#[path = "packbits_bvh_ik_kernels_tests/bvh3d_and_humanoid_ik_tests.rs"]
mod bvh3d_and_humanoid_ik_tests;
#[cfg(feature = "pro-raster-tools")]
#[path = "packbits_bvh_ik_kernels_tests/psd_psb_codec_tests.rs"]
mod psd_psb_codec_tests;
#[cfg(all(feature = "pro-raster-tools", feature = "extended-3d"))]
#[test]
fn wave2_capabilities_preserves_existing_extended_capabilities_mask() {
    use studio_wasm64_drawing_core::{
        wasm_extended_capabilities, wasm_wave2_capabilities, WASM_EXTENDED_CAPABILITIES,
        WASM_WAVE2_CAPABILITIES,
    };
    // 기존 확장 스위트 마스크(0x7FFFF) 무변경 호환성 + Wave-2 비트마스크(0x1F) 검증
    assert_eq!(wasm_extended_capabilities(), 0x7_FFFF);
    assert_eq!(WASM_EXTENDED_CAPABILITIES, 0x7_FFFF);
    assert_eq!(wasm_wave2_capabilities(), 0x1F);
    assert_eq!(WASM_WAVE2_CAPABILITIES, 0x1F);
}
