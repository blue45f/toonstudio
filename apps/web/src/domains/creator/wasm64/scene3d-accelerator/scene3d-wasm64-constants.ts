/**
 * `studio-wasm64-scene3d-kernels` 공용 상수 · 프로브 · 타입 선언.
 * `scene3d-wasm64-loader.ts`에서 재수출되어 기존 import 경로가 유지된다.
 */

export const MINIMAL_WASM64_PROBE_MODULE: Uint8Array = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x05, 0x04, 0x01, 0x05, 0x01, 0x02,
  0x07, 0x0a, 0x01, 0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x00,
]);

export const SCENE3D_WASM64_URL = "/wasm/studio-wasm64-scene3d-kernels-memory64.wasm";
export const SCENE3D_WASM32_URL = "/wasm/studio-wasm64-scene3d-kernels.wasm";
export const SCENE3D_KERNELS_EXPECTED_ABI = 1;
export const SCENE3D_KERNELS_EXPECTED_CAPABILITIES = 0x1f;
export const SCENE3D_WASM_MEMORY64_FLAG = 0x04;

export const SCENE3D_SCULPT_MODE = Object.freeze({ Grab: 0, Inflate: 1, Flatten: 2, Pinch: 3, Smooth: 4 } as const);
export const SCENE3D_SYMMETRY_AXIS = Object.freeze({ None: 0, X: 1, Y: 2, Z: 4 } as const);
export const SCENE3D_DECODE_FLAG = Object.freeze({ None: 0, FlipDepthY: 1, FlipColorY: 2 } as const);
export const SCENE3D_TONE_MODE = Object.freeze({ FlatColor: 0, CelColor: 1, GrayscaleCel: 2, Screentone: 3 } as const);
export const SCENE3D_SCREENTONE_PATTERN = Object.freeze({ Dot: 0, Line: 1, Crosshatch: 2, Noise: 3 } as const);
export const SCENE3D_CULL_FLAG = Object.freeze({ None: 0, AutoCutaway: 1, NdcZeroToOne: 2 } as const);
export const SCENE3D_ARCH_ROLE = Object.freeze({
  Generic: 0, Ceiling: 1, WallFront: 2, WallLeft: 3, WallRight: 4,
  WallBack: 5, Floor: 6, DoorDynamic: 7, WindowDynamic: 8, Pillar: 9,
} as const);
export const SCENE3D_VRAM_ACTION = Object.freeze({ KeepFull: 0, CompressBc1: 1, DownsampleMip: 2, Evict: 3 } as const);
export const SCENE3D_LT_FUSED_EXPORT_NAME = "studio_scene3d_lt_fused_line_responses";
export const SCENE3D_LT_FUSED_PARAMS_LEN = 15 as const;
export const SCENE3D_LT_FUSED_FLAG = Object.freeze({
  Masked: 1 << 0, ScaleAwareAccuracy: 1 << 1, DepthEnabled: 1 << 2, DepthOutlineOnly: 1 << 3,
  HiddenLineRemoval: 1 << 4, InteriorSuppression: 1 << 5, TextureLineEnabled: 1 << 6,
  OrthoProjection: 1 << 7, HasDepthProjection: 1 << 8, HasDistanceWidth: 1 << 9,
} as const);
export const SCENE3D_LIFT3D_EXPORT_NAME = "wasm_scene3d_lift3d_build_depth_and_symmetry";
export const SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME = "wasm_scene3d_conform_vrm_garment_to_body_f32";
export const SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME = "wasm_scene3d_resolve_vrm_garment_skin_pushout_f32";
export const SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME = "wasm_scene3d_build_vrm_undermesh_trim_mask_u8";
export const SCENE3D_LIFT3D_PARAMS_LEN = 5 as const;
export const SCENE3D_LIFT3D_SUMMARY_LEN = 6 as const;
export const SCENE3D_LIFT3D_PROFILE = Object.freeze({ Round: 0, Soft: 1, Slab: 2, Relief: 3 } as const);
export const SCENE3D_LIFT3D_FLAG = Object.freeze({
  RunDepth: 1 << 0, RunFindSymmetry: 1 << 1, RunApplySymmetry: 1 << 2,
  InvertRelief: 1 << 3, PinRim: 1 << 4, RequireConfident: 1 << 5,
} as const);
export const SCENE3D_REQUIRED_EXPORTS: readonly string[] = Object.freeze([
  "memory", "wasm_scene3d_kernels_abi_version", "wasm_scene3d_kernels_capabilities",
  "wasm_pointer_width_bits", "wasm_alloc", "wasm_free",
  "wasm_alloc_slab", "wasm_reset_slab_arena", "wasm_slab_arena_used_bytes",
  "wasm_scene3d_skp_dedup_oriented_triangles", "wasm_scene3d_sculpt_deform_symmetric_f32",
  "wasm_scene3d_recompute_area_weighted_normals_f32", "wasm_scene3d_weld_quantized_vertices_f32",
  "wasm_scene3d_decode_three_rgba_depth_and_luma", "wasm_scene3d_extract_gbuffer_live_ink_u8",
  "wasm_scene3d_render_cel_and_screentone_rgba", "wasm_scene3d_cull_frustum_cutaway_and_pack_indirect",
  "wasm_scene3d_build_flat_bvh_3d", "wasm_scene3d_raycast_flat_bvh_3d",
  "wasm_scene3d_build_and_raycast_flat_bvh_3d", "wasm_scene3d_settle_vrm_springbone_chains_f32",
  "wasm_scene3d_accumulate_sparse_morph_targets_simd", "wasm_scene3d_plan_vram_residency_actions",
  "wasm_scene3d_stitch_halo_tile_rgba",
  SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME, SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME, SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME,
]);
