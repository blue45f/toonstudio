//! ToonStudio 순수 Rust 드로잉 코어 엔진 (`studio-wasm64-drawing-core`).
//!
//! - 크레이트 전역 `#![deny(unsafe_code)]`로 모든 핵심 연산 커널을 100% 안전 Rust로 유지하며,
//!   선형 메모리 C-ABI 포인터 경계만 `wasm_ffi` 모듈에 최소 범위로 격리한다.
//! - 외부 `crates.io` 의존성 없이 표준 라이브러리(`std`)만으로 동작하여 오프라인·재현 가능 빌드를 보장한다.
//! - 모든 공개 함수는 panic 대신 `Result<T, DrawingCoreError>` 또는 안정적인 FFI 오류 코드를 반환한다.

#![cfg_attr(
    all(target_arch = "wasm64", target_feature = "simd128"),
    feature(simd_wasm64)
)]
#![deny(unsafe_code)]

use std::error::Error;
use std::fmt;

#[cfg(feature = "extended-3d")]
pub mod atelier_stage_3d_kernel;
#[cfg(feature = "extended-suite")]
pub mod audio_dsp_mixer_kernel;
pub mod brush_kernel;
#[cfg(feature = "extended-3d")]
pub mod bvh3d_sah_raycast_kernel;
#[cfg(feature = "extended-suite")]
pub mod color_cmyk_oklch_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod color_halftone_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod dip_pen_impasto_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod drawing_tools_pro_adjust;
#[cfg(feature = "pro-raster-tools")]
pub mod drawing_tools_pro_geom;
#[cfg(feature = "pro-raster-tools")]
pub mod drawing_tools_pro_heal_liquify;
#[cfg(feature = "pro-raster-tools")]
pub mod drawing_tools_pro_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod drawing_tools_pro_smudge;
#[cfg(feature = "pro-raster-tools")]
pub mod dual_brush_soak_kernel;
pub mod filter_warp_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod flood_fill_selection_kernel;
#[cfg(feature = "extended-3d")]
pub mod humanoid_body_ik_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod impasto_cross_media_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod linked_ink_barycentric_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod pinhole_bleed_qa_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod production_brush_promotion_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod production_selection_fill_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod production_selection_segment_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod production_spatial_filter_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod production_tonal_blur_glow;
#[cfg(feature = "pro-raster-tools")]
pub mod production_tonal_filter_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod production_vector_trace_kernel;
#[cfg(feature = "pro-raster-tools")]
pub mod psd_psb_codec_kernel;
#[cfg(any(feature = "pro-raster-tools", feature = "extended-3d"))]
pub mod scratch_arena;
pub mod simd_bvh_skinning_kernel;
pub mod spectral_km_kernel;
pub mod tactile_texture_kernel;
pub mod tile_compositor_kernel;
pub mod tile_delta_kernel;
#[cfg(feature = "extended-suite")]
pub mod vector_path_kernel;
pub mod vector_psd_tile_kernel;
#[cfg(feature = "virtual-3d-physics")]
pub mod virtual_3d_physics_kernel;
#[cfg(feature = "virtual-3d-physics")]
pub mod virtual_space_sim_kernel;
pub mod wasm_ffi;
#[cfg(feature = "extended-suite")]
pub mod webtoon_slicer_dedup_kernel;

#[cfg(feature = "extended-3d")]
pub use atelier_stage_3d_kernel::{
    build_stage_view_proj_rh, cull_raw_aabbs_frustum_and_hiz_into, cull_scene_frustum_and_hiz,
    cull_scene_frustum_and_hiz_into, evaluate_raw_stage_acoustics_and_lighting,
    evaluate_stage_acoustics_and_lighting, hash_cell_3d, resolve_raw_sphere_overlaps_reused,
    resolve_sphere_overlaps, AtelierAudioEval, AtelierAudioSource, AtelierCastSample,
    AtelierLightKind, AtelierLightingEval, AtelierListenerPose, AtelierSphereBody,
    AtelierStageLight, SpatialHashGrid3D, SphereOverlapStats, StageAcousticsLightingStats,
    StageCullingConfig, StageCullingResult, StageCullingStats, StageDepthRange, StageObjectAabb,
    DEFAULT_SPATIAL_BUCKET_COUNT, DEFAULT_SPATIAL_CELL_SIZE, HIZ_CELLS, HIZ_HEIGHT, HIZ_LEVELS,
    HIZ_WIDTH, MAX_STAGE_AUDIO_SOURCES, MAX_STAGE_CAST_SAMPLES, MAX_STAGE_LIGHTS,
    MAX_STAGE_OBJECTS, MAX_STAGE_OCCLUDERS,
};
pub use brush_kernel::{
    apply_impasto_lighting_rgba, mix_pigments_km, mix_pigments_km_strip, sample_world_paper_height,
    ImpastoLightConfig, ImpastoShadingStats, PaperGrainConfig,
};
pub use filter_warp_kernel::{
    gaussian_blur_rgba_into, gaussian_blur_rgba_masked, unsharp_mask_rgba, unsharp_mask_rgba_into,
    warp_mesh_rigid_mls, WarpPin,
};
pub use simd_bvh_skinning_kernel::{
    build_morton_bvh_2d, encode_morton_2d_u32, encode_morton_3d_u32,
    extract_lt_lineart_from_gbuffer, query_morton_bvh_aabb, skin_vrm_mesh_4bone_soa, Aabb2D,
    LtLineArtConfig, LtLineArtStats, MortonBvh2D, MortonBvhNode2D, SkinningStats, VrmMeshSoaInput,
    VrmMeshSoaOutput, IDENTITY_MAT4, MORTON_BVH_LEAF_CAPACITY,
};
pub use spectral_km_kernel::{mix_pigments_km16, mix_pigments_km16_strip, KM_SPECTRAL_BANDS};
pub use tactile_texture_kernel::{
    generate_paper_tile_lut, stamp_tactile_bristle_rgba, PaperKind, PaperLutStats, PaperTileLut,
    TactileBrushParams, TactileStampStats, MAX_BRISTLE_COUNT, MIN_BRISTLE_COUNT, PAPER_TILE_DIM,
    PAPER_TILE_LEN,
};
pub use tile_compositor_kernel::{
    composite_tile_dirty_rect, AddressSpaceMode, DirtyRect, SparseTileArenaConfig,
    SparseTileArenaPlan, TileBlendMode, COMPOSITOR_TILE_DIM, COMPOSITOR_TILE_RGBA_BYTES,
    WASM32_ADDRESS_LIMIT_BYTES, WASM64_DEFAULT_BUDGET_BYTES,
};
pub use tile_delta_kernel::{
    apply_xor_tile_delta_in_place, fnv1a_checksum_32, xor_tile_delta_bytes,
};
pub use vector_psd_tile_kernel::{
    parse_psd_header_streaming, vectorize_stroke_to_cubic_beziers, CubicBezierSegment,
    PsdColorMode, PsdHeaderInfo, StrokePoint2D, SwapperStats, TileKey, TileResidencyState,
    VectorizedStroke, VirtualTileSwapper64, TILE_DIM, TILE_RGBA_BYTES,
};
pub use wasm_ffi::{
    wasm_alloc, wasm_apply_impasto_lighting_rgba, wasm_composite_tile_dirty_rect,
    wasm_drawing_core_abi_version, wasm_fnv1a_checksum, wasm_free, wasm_gaussian_blur_rgba,
    wasm_hotpath_capabilities, wasm_mix_pigments_km16_packed, wasm_mix_pigments_km16_strip,
    wasm_mix_pigments_km_packed, wasm_sample_world_paper_height, wasm_stamp_tactile_bristle,
    wasm_unsharp_mask_rgba, wasm_xor_tile_delta_bytes, TACTILE_BRUSH_FFI_PARAM_COUNT,
    WASM_HOTPATH_CAPABILITIES,
};
#[cfg(feature = "extended-3d")]
pub use wasm_ffi::{
    wasm_atelier_stage_3d_capabilities, wasm_cull_stage_frustum_hiz, wasm_encode_morton_2d_u32,
    wasm_encode_morton_3d_u32, wasm_evaluate_stage_acoustics_and_lighting,
    wasm_extended_3d_capabilities, wasm_extract_lt_lineart_from_gbuffer,
    wasm_resolve_stage_sphere_overlaps, wasm_skin_vrm_mesh_4bone_soa,
    wasm_solve_crowd_avatars_batch_3d, CROWD_BATCH_SUMMARY_FFI_LEN, CROWD_STEP_PARAM_FFI_LEN,
    LT_LINEART_FFI_PARAM_COUNT, STAGE_AUDIO_OUT_STRIDE, STAGE_AUDIO_SOURCE_STRIDE,
    STAGE_CAST_SAMPLE_STRIDE, STAGE_CULL_AABB_STRIDE, STAGE_CULL_CAMERA_FFI_LEN,
    STAGE_CULL_STATS_FFI_LEN, STAGE_LIGHTING_OUT_STRIDE, STAGE_LIGHT_STRIDE,
    STAGE_LISTENER_FFI_LEN, STAGE_SPHERE_BODY_STRIDE, WASM_ATELIER_STAGE_3D_CAPABILITIES,
    WASM_EXTENDED_3D_CAPABILITIES,
};

/// 코어 드로잉 엔진의 모든 연산이 공유하는 panic 없는 오류 모델.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DrawingCoreError {
    /// 가로 또는 세로 해상도가 0이거나 크기 계산이 오버플로된 경우.
    InvalidDimensions { width: u32, height: u32 },
    /// RGBA 또는 마스크 버퍼 길이가 예상 크기와 다른 경우.
    BufferLengthMismatch { expected: usize, actual: usize },
    /// NaN, 무한대, 음수 반경 등 허용 범위를 벗어난 파라미터.
    InvalidParameter { name: &'static str },
    /// PSD/PSB 바이너리 시그니처(`8BPS`)가 일치하지 않는 경우.
    InvalidPsdSignature,
    /// PSD 버전이 1(PSD) 또는 2(PSB)가 아닌 경우.
    UnsupportedPsdVersion(u16),
    /// 바이너리 스트림이 필수 헤더 길이보다 짧은 경우.
    TruncatedInput { expected_min: usize, actual: usize },
    /// 256x256 RGBA 타일 바이트 길이가 규격과 다른 경우.
    TileSizeMismatch { expected: usize, actual: usize },
    /// 가상 타일 스와퍼의 상주 예산이 타일 1개 크기보다 작은 경우.
    TileMemoryBudgetTooSmall { min_bytes: u64, requested: u64 },
    /// 모든 상주 타일이 고정(pin)되어 LRU 퇴거가 불가능한 경우.
    AllResidentTilesPinned,
    /// 64비트 글로벌 가상 주소가 표현 범위를 초과한 경우.
    VirtualAddressSpaceExhausted,
}

impl fmt::Display for DrawingCoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidDimensions { width, height } => {
                write!(f, "잘못된 캔버스 크기입니다: {width}x{height}")
            }
            Self::BufferLengthMismatch { expected, actual } => {
                write!(
                    f,
                    "버퍼 길이 불일치: 예상 {expected}바이트, 실제 {actual}바이트"
                )
            }
            Self::InvalidParameter { name } => {
                write!(f, "유효하지 않은 파라미터 값입니다: {name}")
            }
            Self::InvalidPsdSignature => write!(f, "유효한 PSD/PSB 시그니처(8BPS)가 아닙니다"),
            Self::UnsupportedPsdVersion(ver) => {
                write!(f, "지원하지 않는 PSD 버전입니다: {ver}")
            }
            Self::TruncatedInput {
                expected_min,
                actual,
            } => write!(
                f,
                "입력 바이너리가 잘렸습니다: 최소 {expected_min}바이트 필요, 실제 {actual}바이트"
            ),
            Self::TileSizeMismatch { expected, actual } => {
                write!(f, "타일 바이트 크기 불일치: 예상 {expected}, 실제 {actual}")
            }
            Self::TileMemoryBudgetTooSmall {
                min_bytes,
                requested,
            } => write!(
                f,
                "상주 메모리 예산이 너무 작습니다: 최소 {min_bytes}바이트, 요청 {requested}바이트"
            ),
            Self::AllResidentTilesPinned => {
                write!(
                    f,
                    "모든 상주 타일이 고정되어 있어 LRU 스왑아웃을 수행할 수 없습니다"
                )
            }
            Self::VirtualAddressSpaceExhausted => {
                write!(f, "64비트 가상 타일 주소 공간이 고갈되었습니다")
            }
        }
    }
}

impl Error for DrawingCoreError {}

/// 버퍼 크기 계산 시 오버플로를 방지하는 내부 공용 도우미.
pub(crate) fn checked_pixel_count(width: u32, height: u32) -> Result<usize, DrawingCoreError> {
    if width == 0 || height == 0 {
        return Err(DrawingCoreError::InvalidDimensions { width, height });
    }
    let w = usize::try_from(width)
        .map_err(|_| DrawingCoreError::InvalidDimensions { width, height })?;
    let h = usize::try_from(height)
        .map_err(|_| DrawingCoreError::InvalidDimensions { width, height })?;
    w.checked_mul(h)
        .ok_or(DrawingCoreError::InvalidDimensions { width, height })
}

/// RGBA 버퍼의 예상 바이트 길이를 오버플로 없이 계산한다.
pub(crate) fn checked_rgba_len(width: u32, height: u32) -> Result<usize, DrawingCoreError> {
    let pixels = checked_pixel_count(width, height)?;
    pixels
        .checked_mul(4)
        .ok_or(DrawingCoreError::InvalidDimensions { width, height })
}

#[cfg(feature = "pro-raster-tools")]
pub use color_halftone_kernel::{
    liquify_displace_rgba, oklch_to_rgba_batch, render_halftone_screentone_rgba,
    rgba_to_cmyk_u8_batch, rgba_to_oklch_batch, HalftoneConfig, HalftonePattern,
    LiquifyBrushConfig, LiquifyMode, LiquifyStats, MAX_HALFTONE_PITCH_PX, MIN_HALFTONE_PITCH_PX,
};
#[cfg(feature = "pro-raster-tools")]
pub use flood_fill_selection_kernel::{
    extract_marching_ants_segments, extract_marching_ants_segments_with_threshold,
    flood_fill_rgba_scanline, magic_wand_select_mask, magic_wand_select_mask_into, FloodFillConfig,
    FloodFillResult, MagicWandConfig, MagicWandSelection, MagicWandStats, MarchingAntSegment,
    EMPTY_DIRTY_RECT, MAX_GAP_CLOSING_RADIUS,
};
#[cfg(feature = "virtual-3d-physics")]
pub use virtual_3d_physics_kernel::{
    render_foley_biquad_block, solve_finger_fabrik_chain, solve_hand_fabrik_15joints,
    step_verlet_spring_chains_soa, FingerAngleLimits, FingerFabrikConfig, FingerIkResult,
    FoleyBiquadState, FoleyBlockStats, FoleyDspConfig, FoleyFilterMode, HandIkResult,
    SphereCollider, VerletSpringChainsSoa, VerletSpringConfig, VerletStepStats,
    AUDIOWORKLET_BLOCK_FRAMES, FINGER_JOINT_COUNT, FINGER_POINT_COUNT, FOLEY_PEAK_CEILING,
    FOLEY_TARGET_LUFS, HAND_FINGER_COUNT, HAND_TOTAL_JOINTS,
};
#[cfg(feature = "virtual-3d-physics")]
pub use virtual_space_sim_kernel::{
    batch_transform_and_obb_3d, eval_spatial_audio_occlusion_2d, interpolate_stroke_catmull_rom_2d,
    segment_intersects_wall_slab_2d, solve_multi_actor_stage_aabb_3d, spatial_hash_hit_test_2d,
    step_npc_crowd_steering_soa, step_office2d_physics_soa, MultiActorStageSolveStats,
    NpcCrowdSteerParams, Office2dPhysicsParams, Office2dPhysicsStats, RingSlabPool,
    SpatialAudioEvalParams, AUDIO_PEER_IN_STRIDE, AUDIO_PEER_OUT_STRIDE, AUDIO_WALL_STRIDE,
    BATCH_HALF_EXTENTS_STRIDE, BATCH_MAT4_OUT_STRIDE, BATCH_TRS_IN_STRIDE, NPC_STEER_PARAM_LEN,
    NPC_STEER_STRIDE, OBSTACLE_AABB_STRIDE, OFFICE2D_BODY_STRIDE, OFFICE2D_WALL_STRIDE,
    RING_SLAB_CAPACITY_BYTES, STAGE_ACTOR_3D_STRIDE, STAGE_PROP_3D_STRIDE,
};
#[cfg(feature = "virtual-3d-physics")]
pub use wasm_ffi::{
    wasm_alloc_slab, wasm_batch_bone_transform_obb_3d, wasm_eval_spatial_audio_occlusion_2d,
    wasm_interpolate_stroke_path_2d, wasm_render_foley_biquad_block, wasm_reset_slab_arena,
    wasm_slab_arena_used_bytes, wasm_solve_finger_fabrik_chain,
    wasm_solve_multi_actor_stage_aabb_3d, wasm_spatial_hash_hit_test_2d,
    wasm_step_office2d_physics_soa, wasm_step_verlet_spring_chains_soa,
    wasm_step_virtual_space_npc_steering, wasm_virtual_space_sim_capabilities,
    FABRIK_FINGER_FFI_PARAM_COUNT, FOLEY_DSP_FFI_PARAM_COUNT, FOLEY_DSP_FFI_STATE_LEN,
    NPC_STEER_FFI_PARAM_LEN, OFFICE2D_PHYSICS_FFI_PARAM_LEN, OFFICE2D_PHYSICS_FFI_STATS_LEN,
    SPATIAL_AUDIO_FFI_PARAM_LEN, STAGE_3D_FFI_STATS_LEN, VERLET_SPRING_FFI_PARAM_COUNT,
    WASM_VIRTUAL_SPACE_SIM_CAPABILITIES,
};
#[cfg(any(
    feature = "extended-3d",
    feature = "virtual-3d-physics",
    feature = "pro-raster-tools"
))]
pub use wasm_ffi::{wasm_extended_capabilities, WASM_EXTENDED_CAPABILITIES};
#[cfg(feature = "pro-raster-tools")]
pub use wasm_ffi::{
    wasm_extract_marching_ants_segments, wasm_flood_fill_rgba, wasm_liquify_displace_rgba,
    wasm_magic_wand_mask, wasm_oklch_to_rgba_batch, wasm_parse_psd_header,
    wasm_render_halftone_screentone, wasm_rgba_to_cmyk_batch, wasm_rgba_to_oklch_batch,
    wasm_vectorize_stroke_cubic, wasm_warp_mesh_rigid_mls, DIRTY_RECT_FFI_U32_LEN,
    HALFTONE_FFI_PARAM_COUNT, LIQUIFY_FFI_PARAM_COUNT, MARCHING_ANT_SEGMENT_STRIDE,
    MLS_WARP_PIN_STRIDE, PSD_HEADER_FFI_U64_LEN, VECTORIZE_POINT_STRIDE, VECTORIZE_SEGMENT_STRIDE,
    VECTORIZE_STATS_LEN,
};

#[cfg(feature = "extended-suite")]
pub use audio_dsp_mixer_kernel::{
    measure_loudness_true_peak, mix_and_master_stereo, mix_tracks_stereo, process_biquad_in_place,
    process_biquad_stereo_in_place, process_dynamics_stereo, process_schroeder_reverb_stereo,
    resample_mono, BiquadCoeffs, BiquadFilterKind, BiquadState, DynamicsConfig, DynamicsState,
    DynamicsStats, LoudnessMetrics, MixMasterReport, MixTrackParams, ResampleInterpolation,
    SchroederReverbConfig, MAX_AUDIO_SAMPLE_RATE, MIN_AUDIO_SAMPLE_RATE, SILENCE_LUFS_FLOOR,
};
#[cfg(feature = "extended-3d")]
pub use bvh3d_sah_raycast_kernel::{
    build_sah_bvh_3d, closest_point_on_triangle_3d, query_sphere_sah_bvh_3d, raycast_sah_bvh_3d,
    Aabb3D, Ray3D, RaycastHit3D, SahBvh3D, SahBvhConfig, SahBvhNode3D, SphereOverlapHit3D,
    SphereQueryResult3D, BVH3D_DEFAULT_LEAF_TRIANGLES, BVH3D_MAX_DEPTH, SAH_BIN_COUNT,
};
#[cfg(feature = "extended-suite")]
pub use color_cmyk_oklch_kernel::{
    cmyk_to_rgba_proof_batch, display_p3_to_oklch_batch, display_p3_to_srgb_rgba_batch,
    extract_palette_median_cut, oklch_f32_to_srgb_rgba_batch, oklch_to_display_p3_batch,
    rgba_to_cmyk_tac_batch, srgb_rgba_to_display_p3_batch, srgb_rgba_to_oklch_f32_batch,
    CmykTacConfig, CmykTacStats, PaletteSwatch, DEFAULT_CMYK_TAC_LIMIT_PCT, MAX_MEDIAN_CUT_COLORS,
};
#[cfg(feature = "pro-raster-tools")]
pub use drawing_tools_pro_adjust::{
    apply_cube_lut_3d_in_place, apply_raster_adjustment_in_place, RasterAdjustmentKind,
    RASTER_ADJUST_PARAM_LEN,
};
#[cfg(feature = "pro-raster-tools")]
pub use drawing_tools_pro_kernel::{
    apply_heal_clone_dabs_rgba, apply_liquify_displacement_field_rgba, delaunay_triangulate_2d,
    dodge_burn_stroke_rgba_in_place, resample_polyline_uniform, scan_flood_region_mask_euclidean,
    smudge_stroke_rgba_in_place, stabilize_stroke_samples_xyt, DodgeBurnKernelMode,
    DodgeBurnStrokeConfig, DodgeBurnTonalRange, HealCloneDabSpec, LiquifyFieldApplySpec,
    SmudgeStrokeConfig, StabilizerKernelMode,
};
#[cfg(feature = "extended-3d")]
pub use humanoid_body_ik_kernel::{
    clamp_foot_contact_floor_3d, solve_ccd_chain_3d, solve_ccd_chain_batch_flat,
    solve_two_bone_ik_3d, solve_two_bone_ik_batch_flat, CcdChainConfig, CcdChainResult,
    TwoBoneIkConfig, TwoBoneIkResult, MAX_CCD_CHAIN_JOINTS, MAX_CCD_ITERATIONS,
    MIN_CCD_CHAIN_JOINTS,
};
#[cfg(feature = "pro-raster-tools")]
pub use psd_psb_codec_kernel::{
    decode_packbits_rle, decode_packbits_rle_into, decode_psd_layer_channel_8bit,
    encode_packbits_rle, encode_packbits_rle_into, packbits_max_encoded_len,
    parse_psd_psb_layers_metadata, write_psd_psb_header_and_channels, PsdChannelMetadata,
    PsdCompression, PsdDocumentLayersMetadata, PsdDocumentWriteSpec, PsdFormatVersion,
    PsdLayerChannelInput, PsdLayerMetadata, PsdLayerWriteSpec, PSB_V2_MAX_DIM, PSD_CHANNEL_ALPHA,
    PSD_CHANNEL_BLUE, PSD_CHANNEL_GREEN, PSD_CHANNEL_RED, PSD_CHANNEL_USER_MASK, PSD_V1_MAX_DIM,
};
#[cfg(feature = "extended-suite")]
pub use vector_path_kernel::{
    build_arc_length_table, expand_variable_width_stroke, flatten_cubic_bezier_adaptive,
    hit_test_polygon_2d, hit_test_polygon_batch_2d, polygon_winding_number_2d,
    sample_polyline_at_arc_length, simplify_polyline_rdp, simplify_polyline_rdp_indices,
    smooth_polyline_chaikin, ExpandedStrokeOutline, FlattenedBezierCurve, StrokeJoinStyle,
    WindingFillRule, MAX_BEZIER_SUBDIV_DEPTH, MAX_CHAIKIN_ITERATIONS,
};
#[cfg(feature = "pro-raster-tools")]
pub use wasm_ffi::{
    wasm_apply_cube_lut_3d_rgba, wasm_apply_raster_adjustment_rgba, wasm_delaunay_triangulate_2d,
    wasm_dodge_burn_stroke_rgba, wasm_drawing_tools_pro_capabilities, wasm_heal_clone_dabs_rgba,
    wasm_liquify_field_rgba, wasm_scan_flood_region_mask, wasm_smudge_stroke_rgba,
    wasm_stabilize_stroke_samples, DODGE_BURN_FFI_PARAM_LEN, HEAL_CLONE_DAB_STRIDE,
    LIQUIFY_FIELD_SPEC_LEN, SMUDGE_FFI_PARAM_LEN, WASM_DRAWING_TOOLS_PRO_CAPABILITIES,
};
#[cfg(feature = "extended-suite")]
pub use wasm_ffi::{
    wasm_audio_biquad_eq_stereo, wasm_audio_mix_master_stereo, wasm_audio_resample_mono,
    wasm_audio_schroeder_reverb_stereo, wasm_color_extract_palette_median_cut,
    wasm_color_p3_to_srgb_batch, wasm_color_rgba_to_cmyk_tac_batch, wasm_color_srgb_to_p3_batch,
    wasm_vector_expand_stroke_outline, wasm_vector_flatten_bezier_arc_len,
    wasm_vector_hit_test_batch, wasm_vector_simplify_rdp, wasm_vector_smooth_chaikin,
    wasm_wave3_capabilities, wasm_webtoon_dedup_tiles_fnv64, wasm_webtoon_plan_smart_slices,
    WASM_WAVE3_CAPABILITIES, WAVE3_BEZIER_CTRL_LEN, WAVE3_BIQUAD_PARAM_LEN, WAVE3_BIQUAD_STATE_LEN,
    WAVE3_CMYK_TAC_PARAM_LEN, WAVE3_CMYK_TAC_STATS_LEN, WAVE3_DEDUP_ENTRY_U64_STRIDE,
    WAVE3_DEDUP_SUMMARY_LEN, WAVE3_DYNAMICS_PARAM_LEN, WAVE3_MIX_METRICS_LEN,
    WAVE3_MIX_TRACK_STRIDE, WAVE3_PALETTE_SWATCH_U32_STRIDE, WAVE3_REVERB_PARAM_LEN,
    WAVE3_SLICE_PARAM_LEN, WAVE3_SLICE_SPAN_STRIDE,
};
#[cfg(feature = "pro-raster-tools")]
pub use wasm_ffi::{wasm_packbits_rle_decode, wasm_packbits_rle_encode};
#[cfg(feature = "extended-3d")]
pub use wasm_ffi::{
    wasm_raycast_mesh_sah_bvh_3d, wasm_solve_ccd_spine_ik_3d, wasm_solve_two_bone_ik_3d,
    CCD_SPINE_IK_FFI_PARAM_LEN, SAH_BVH_HIT_FFI_LEN, SAH_BVH_RAY_FFI_LEN, TWO_BONE_IK_FFI_OUT_LEN,
    TWO_BONE_IK_FFI_PARAM_LEN,
};
#[cfg(any(feature = "pro-raster-tools", feature = "extended-3d"))]
pub use wasm_ffi::{wasm_wave2_capabilities, WASM_WAVE2_CAPABILITIES};
#[cfg(feature = "extended-suite")]
pub use webtoon_slicer_dedup_kernel::{
    analyze_webtoon_row_energies, classify_and_dedup_tiles, fnv1a_hash_64,
    plan_webtoon_smart_slices, RowCutMetrics, TileClass, TileDedupEntry, TileDedupReport,
    WebtoonSliceConfig, WebtoonSliceSpan, FNV1A_64_OFFSET_BASIS, FNV1A_64_PRIME,
};

#[cfg(feature = "pro-raster-tools")]
pub use dip_pen_impasto_kernel::{
    compute_dip_pen_nib_target, compute_impasto_relief_normals, deposit_impasto_oil_window,
    evaluate_dip_pen_railroading_profile, push_impasto_oil_window,
    sample_dip_pen_cross_section_lut, scrape_impasto_palette_knife, step_dip_pen_nib_flex_batch,
    step_impasto_bingham_leveling, DipPenNibSpec,
};
#[cfg(feature = "pro-raster-tools")]
pub use dual_brush_soak_kernel::{
    composite_dual_brush_f32, generate_dual_brush_texture_tile, simulate_capillary_soak_rgba,
};
#[cfg(feature = "pro-raster-tools")]
pub use impasto_cross_media_kernel::{
    apply_cross_media_rgba, apply_impasto_sobel_relief_rgba, deposit_impasto_bristle_ridge,
};
#[cfg(feature = "pro-raster-tools")]
pub use linked_ink_barycentric_kernel::{
    evaluate_linked_ink_barycentric_batch, project_world_points_screen_batch,
};
#[cfg(feature = "pro-raster-tools")]
pub use pinhole_bleed_qa_kernel::{
    scan_and_seal_pinhole_bleed_rgba, PINHOLE_BLEED_RECORD_STRIDE, PINHOLE_BLEED_SUMMARY_LEN,
};
#[cfg(feature = "pro-raster-tools")]
pub use production_brush_promotion_kernel::{
    mix_pigments_km38, mix_pigments_km38_batch, promoted_sumi_bin_dabs, promoted_sumi_coverage,
    promoted_sumi_raster_tile_16x16, rasterize_soft_falloff_mask_rgba, KM38_BANDS,
    PROMOTED_DAB_STRIDE_F32, PROMOTED_STROKE_TILE_F32_LEN, PROMOTED_TILE_DIM,
    PROMOTED_WET_TILE_F32_LEN,
};
#[cfg(feature = "pro-raster-tools")]
pub use production_selection_fill_kernel::{
    apply_alpha_lock_raster_rgba, apply_color_to_alpha_rgba, build_color_range_mask_redmean,
    rasterize_lasso_polygon_mask,
};
#[cfg(feature = "pro-raster-tools")]
pub use production_selection_segment_kernel::{
    compute_shrink_selection_inward_mask, run_grabcut_potts_segmentation,
};
#[cfg(feature = "pro-raster-tools")]
pub use production_spatial_filter_kernel::apply_spatial_pixel_filter;
#[cfg(feature = "pro-raster-tools")]
pub use production_tonal_filter_kernel::{
    apply_glow_bloom_rgba_in_place, apply_rgb_lut256_in_place, apply_tonal_color_op_in_place,
    box_blur_rgb_stride4, cielab_to_srgb_rgba_batch, compute_histogram_256,
    srgb_rgba_to_cielab_batch,
};
#[cfg(feature = "pro-raster-tools")]
pub use production_vector_trace_kernel::{
    apply_geometric_distort_rgba, apply_mesh_liquify_points, expand_dihedral_symmetry_points,
    quantize_image_trace_layers, smooth_polyline_around_anchor,
};
#[cfg(feature = "pro-raster-tools")]
pub use wasm_ffi::{
    wasm_apply_alpha_lock_rgba, wasm_apply_color_to_alpha_rgba, wasm_apply_geometric_distort_rgba,
    wasm_apply_glow_bloom_rgba, wasm_apply_mesh_liquify_points, wasm_apply_rgb_lut256_rgba,
    wasm_apply_spatial_pixel_filter_rgba, wasm_apply_tonal_color_op_rgba, wasm_box_blur_rgb_f32,
    wasm_cielab_batch_convert, wasm_color_range_mask_redmean, wasm_compute_histogram_256,
    wasm_expand_dihedral_symmetry_points, wasm_grabcut_potts_segment, wasm_mix_pigments_km38_batch,
    wasm_mix_pigments_km38_packed, wasm_production_wave5_capabilities,
    wasm_promoted_brush_bin_dabs, wasm_promoted_brush_raster_tile,
    wasm_quantize_image_trace_layers, wasm_rasterize_lasso_polygon_mask,
    wasm_rasterize_soft_falloff_stamp_rgba, wasm_shrink_selection_inward_mask,
    wasm_smooth_polyline_around_anchor, WASM_PRODUCTION_WAVE5_CAPABILITIES,
};
#[cfg(feature = "pro-raster-tools")]
pub use wasm_ffi::{
    wasm_apply_cross_media_rgba, wasm_apply_impasto_sobel_relief_rgba,
    wasm_composite_dual_brush_f32, wasm_deposit_impasto_bristle_ridge, wasm_dip_pen_nib_flex_batch,
    wasm_dip_pen_railroad_lut, wasm_generate_dual_brush_texture_tile,
    wasm_impasto_bingham_and_normals, wasm_impasto_oil_deposit_and_push,
    wasm_linked_ink_barycentric_eval, wasm_natural_media_qa_capabilities,
    wasm_project_world_points_screen, wasm_scan_and_seal_pinhole_bleed_rgba,
    wasm_simulate_capillary_soak_rgba, WASM_NATURAL_MEDIA_QA_CAPABILITIES,
};
