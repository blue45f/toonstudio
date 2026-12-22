use alloc::vec;
use alloc::vec::Vec;

use crate::bvh_cull_indirect::{
    build_and_raycast_flat_bvh_3d, cull_frustum_cutaway_and_pack_indirect, FrustumCutawayParams,
    ARCH_ROLE_CEILING, ARCH_ROLE_FLOOR, ARCH_ROLE_GENERIC, ARCH_ROLE_WALL_FRONT,
    BVH_NODE_BOUNDS_STRIDE, BVH_NODE_META_STRIDE, CULL_FLAG_AUTO_CUTAWAY, GROUP_SPAN_U32_STRIDE,
    INDIRECT_DRAW_U32_STRIDE, VIS_CULLED, VIS_CUTAWAY_TRANSLUCENT, VIS_OPAQUE,
};
use crate::live_ink_lt::{
    decode_three_rgba_depth_and_luma, extract_gbuffer_live_ink_u8, render_cel_and_screentone_rgba,
    LiveInkGbufferConfig, LtScreentonePattern, LtToneMode, LtToneRenderConfig,
    DECODE_FLAG_FLIP_DEPTH_Y,
};
use crate::lt_canonical_stages::{
    build_lt_outline_proximity, extract_lt_depth_edge_channels, extract_lt_normal_edges,
    normalize_webgpu_rgba_readback, stroke_lt_line_response,
};
use crate::mesh_sculpt_and_skp::{
    recompute_area_weighted_normals_f32, sculpt_deform_symmetric_f32, skp_dedup_oriented_triangles,
    weld_quantized_vertices_f32, SculptDeformMode, SculptDeformParams,
};
use crate::pose_ik_kinematics::{
    distribute_quat_twist_and_gaze_f32, solve_batch_two_bone_ik_f32, GAZE_OUT_STRIDE,
    IK_FLAG_CLAMP_FLOOR, IK_LIMB_OUT_STRIDE, IK_STATUS_FLOOR_CLAMPED, IK_STATUS_REACHABLE,
};
use crate::simd_math::{
    acos_f64, atan2_f64, decode_rec709_luma_4px, decode_three_rgba_depth_4px,
    frustum_cull_and_dist_sq_4, sculpt_dist_sq_and_falloff_4, sqrt_f32, sqrt_f64,
};
use crate::skp_topology_and_hybrid_sculpt::{
    analyze_skp_mesh_topology, build_sculpt_csr_adjacency, hybrid_sculpt_deform_f32,
    merge_skp_indexed_primitives, HybridSculptBrushKind, HybridSculptParams,
};
use crate::tile_vram_budget::{
    plan_vram_residency_actions, stitch_halo_tile_rgba, VRAM_ACTION_COMPRESS_BC1,
    VRAM_ACTION_DOWNSAMPLE_MIP, VRAM_ACTION_EVICT, VRAM_ACTION_KEEP_FULL,
};
use crate::vrm_springbone_morph::{
    accumulate_sparse_morph_targets_simd, settle_vrm_springbone_chains_f32, SpringBoneSettleConfig,
};
use crate::wasm_ffi::{
    wasm_alloc_slab, wasm_pointer_width_bits, wasm_reset_slab_arena,
    wasm_scene3d_kernels_abi_version, wasm_scene3d_kernels_capabilities,
    wasm_slab_arena_used_bytes,
};
use crate::wasm_ffi_extended::{
    studio_scene3d_lt_fused_line_responses, wasm_scene3d_kernels_ext_capabilities,
};
use crate::{
    SCENE3D_KERNELS_ABI_VERSION, SCENE3D_KERNELS_CAPABILITIES, SCENE3D_KERNELS_EXT_CAPABILITIES,
};

#[test]
fn skp_dedup_matches_contract_for_zero_bits_cyclic_shift_backface_degenerate_and_bucket_overflow() {
    // 0,1,2: 원본 삼각형, 3,4,5: -0.0 포함 동일 정점(순환 쉬프트 1) → 제거 대상
    // 6,7,8: 동일 정점 반대 방향(뒷면) → 보존
    // 9,10,11: 퇴화 삼각형(면적 0) → 보존
    let positions = [
        0.0f32, 0.0, 0.0, // v0
        1.0, 0.0, 0.0, // v1
        0.0, 1.0, 0.0, // v2
        -0.0, 0.0, -0.0, // v3 (-0.0)
        1.0, -0.0, 0.0, // v4
        0.0, 1.0, -0.0, // v5
        2.0, 2.0, 0.0, // v6 (퇴화용)
    ];
    let normals = [
        0.0f32, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0,
        1.0, 0.0, 0.0, 1.0,
    ];
    let uvs = [0.0f32, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.5, 0.5];
    let indices = [
        0u32, 1, 2, // 유지 (원본)
        4, 5, 3, // 제거 (순환 쉬프트 + -0.0 정규화 일치)
        0, 2, 1, // 유지 (반대 방향 뒷면)
        6, 6, 6, // 유지 (퇴화 삼각형)
    ];
    let mut out = vec![0u32; indices.len()];
    let summary = skp_dedup_oriented_triangles(&positions, &normals, &uvs, &indices, 0, &mut out)
        .expect("skp dedup ok");
    assert!(!summary.skipped);
    assert_eq!(summary.removed_triangles, 1);
    assert_eq!(summary.kept_index_count, 9);
    assert_eq!(&out[..9], &[0, 1, 2, 0, 2, 1, 6, 6, 6]);

    // 버킷 체인 > 32 초과 시 skipped = true 검증 (동일 위치, 서로 다른 UV로 해시 충돌 유도)
    let mut col_pos = Vec::new();
    let mut col_nrm = Vec::new();
    let mut col_uv = Vec::new();
    let mut col_idx = Vec::new();
    for t in 0..35u32 {
        let base_v = t * 3;
        col_pos.extend_from_slice(&[0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0]);
        col_nrm.extend_from_slice(&[0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
        let uv_tag = t as f32 * 0.01;
        col_uv.extend_from_slice(&[uv_tag, 0.0, 1.0, uv_tag, 0.0, 1.0]);
        col_idx.extend_from_slice(&[base_v, base_v + 1, base_v + 2]);
    }
    let mut col_out = vec![0u32; col_idx.len()];
    let skipped =
        skp_dedup_oriented_triangles(&col_pos, &col_nrm, &col_uv, &col_idx, 0, &mut col_out)
            .expect("overflow returns skipped");
    assert!(skipped.skipped);
    assert_eq!(skipped.removed_triangles, 0);
}

#[test]
fn sculpt_deform_supports_all_five_modes_and_symmetry_and_normals_and_weld() {
    // Grab + X 대칭
    let mut pos = vec![1.0f32, 0.0, 0.0, -1.0, 0.0, 0.0, 5.0, 0.0, 0.0];
    let grab = SculptDeformParams {
        mode: SculptDeformMode::Grab,
        symmetry_mask: 1, // X 대칭
        center: [1.0, 0.0, 0.0],
        delta: [0.2, 0.5, 0.0],
        brush_normal: [0.0, 1.0, 0.0],
        radius: 0.5,
        strength: 1.0,
    };
    let hits = sculpt_deform_symmetric_f32(&mut pos, None, None, None, &grab).expect("grab ok");
    assert_eq!(hits, 2);
    assert!((pos[0] - 1.2).abs() < 1e-5 && (pos[1] - 0.5).abs() < 1e-5);
    assert!((pos[3] - (-1.2)).abs() < 1e-5 && (pos[4] - 0.5).abs() < 1e-5);
    assert!((pos[6] - 5.0).abs() < 1e-6);

    // Inflate / Flatten / Pinch / Smooth(CSR)
    let mut mesh = vec![0.0f32, 1.0, 0.0, -1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let nrms = vec![0.0f32, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0];
    let csr_offsets = [0u32, 2, 3, 4];
    let csr_neighbors = [1u32, 2, 0, 0];

    let smooth = SculptDeformParams {
        mode: SculptDeformMode::Smooth,
        symmetry_mask: 0,
        center: [0.0, 1.0, 0.0],
        delta: [0.0; 3],
        brush_normal: [0.0, 1.0, 0.0],
        radius: 0.5,
        strength: 0.5,
    };
    sculpt_deform_symmetric_f32(
        &mut mesh,
        Some(&nrms),
        Some(&csr_offsets),
        Some(&csr_neighbors),
        &smooth,
    )
    .expect("smooth ok");
    // v0=(0,1,0)의 이웃 평균은 (0,0,0)이므로 strength=0.5에서 y=0.5로 내려온다.
    assert!((mesh[1] - 0.5).abs() < 1e-5);

    let inflate = SculptDeformParams {
        mode: SculptDeformMode::Inflate,
        center: [0.0, 0.5, 0.0],
        strength: 0.25,
        ..smooth
    };
    sculpt_deform_symmetric_f32(&mut mesh, Some(&nrms), None, None, &inflate).expect("inflate");
    assert!((mesh[1] - 0.75).abs() < 1e-5);
    let flatten = SculptDeformParams {
        mode: SculptDeformMode::Flatten,
        center: [0.0, 0.0, 0.0],
        radius: 2.0,
        strength: 1.0,
        ..smooth
    };
    let y_before_flatten = mesh[1];
    sculpt_deform_symmetric_f32(&mut mesh, Some(&nrms), None, None, &flatten).expect("flatten");
    assert!(
        mesh[1] >= 0.0 && mesh[1] < y_before_flatten * 0.4,
        "flatten 후 평면(y=0)에 가까워져야 한다: {}",
        mesh[1]
    );

    let pinch = SculptDeformParams {
        mode: SculptDeformMode::Pinch,
        center: [0.0, 0.0, 0.0],
        radius: 2.0,
        strength: 0.5,
        ..smooth
    };
    sculpt_deform_symmetric_f32(&mut mesh, None, None, None, &pinch).expect("pinch");
    assert!(mesh[3].abs() < 1.0 && mesh[6].abs() < 1.0);

    // 면적 가중 법선 + 양자화 용접
    let quad_pos = [
        0.0f32, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0001, 0.0, 0.0,
    ];
    let quad_idx = [0u32, 1, 2, 3, 1, 2];
    let mut out_nrm = vec![0.0f32; quad_pos.len()];
    recompute_area_weighted_normals_f32(&quad_pos, &quad_idx, &mut out_nrm).expect("normals");
    assert!((out_nrm[2] - 1.0).abs() < 1e-5);

    let mut welded_pos = vec![0.0f32; quad_pos.len()];
    let mut welded_idx = vec![0u32; quad_idx.len()];
    let mut remap = vec![0u32; 4];
    let uniq = weld_quantized_vertices_f32(
        &quad_pos,
        &quad_idx,
        1e-3,
        &mut welded_pos,
        &mut welded_idx,
        Some(&mut remap),
    )
    .expect("weld");
    assert_eq!(uniq, 3);
    assert_eq!(remap[0], remap[3]);
    assert_eq!(welded_idx[0], welded_idx[3]);
}

#[test]
fn live_ink_depth_decode_gbuffer_extract_and_screentone_tile_phase() {
    // 1. RGBADepthPacking + flip_y + Rec.709 휘도
    let depth_rgba = [
        128u8, 0, 0, 0, 64, 0, 0, 0, // y=0 (bottom when flip_y=true)
        255, 255, 255, 255, 0, 0, 0, 0, // y=1 (top when flip_y=true)
    ];
    let color_rgba = [255u8, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255];
    let mut out_depth = [0.0f32; 4];
    let mut out_luma = [0.0f32; 4];
    decode_three_rgba_depth_and_luma(
        2,
        2,
        Some(&depth_rgba),
        Some(&color_rgba),
        DECODE_FLAG_FLIP_DEPTH_Y,
        Some(&mut out_depth),
        Some(&mut out_luma),
    )
    .expect("decode ok");
    assert!((out_depth[0] - 1.0).abs() < 1e-5);
    assert!(out_depth[1].abs() < 1e-6);
    assert!((out_depth[2] - 0.5).abs() < 1e-5);
    assert!((out_luma[0] - 1.0).abs() < 1e-5);
    assert!((out_luma[2] - 0.2126).abs() < 1e-4);

    // 2. G-Buffer Live Ink: 은선 제거(앞면만 실루엣) + 법선 90도 크리즈
    let w = 8usize;
    let h = 8usize;
    let mut depth = vec![0.8f32; w * h];
    let mut normal_rgba = vec![128u8; w * h * 4];
    for p in 0..(w * h) {
        normal_rgba[p * 4] = 128;
        normal_rgba[p * 4 + 1] = 128;
        normal_rgba[p * 4 + 2] = 255; // +Z
        normal_rgba[p * 4 + 3] = 255;
    }
    // 왼쪽 절반(x < 4)을 가까운 물체(0.2)로 배치 → 은선 제거 시 x=3(전면)에 선, x=4(후면)은 0
    for y in 0..h {
        for x in 0..4 {
            depth[y * w + x] = 0.2;
        }
    }
    let cfg = LiveInkGbufferConfig {
        depth_threshold: 0.05,
        depth_softness: 0.1,
        crease_cos: 0.85,
        line_strength: 1.0,
        near_width_px: 1.0,
        far_width_px: 1.0,
        luma_weight: 0.0,
        hidden_line_removal: true,
    };
    let mut out_ink = vec![0u8; w * h];
    let active = extract_gbuffer_live_ink_u8(w, h, &depth, &normal_rgba, None, &cfg, &mut out_ink)
        .expect("live ink ok");
    assert!(active > 0);
    assert!(out_ink[4 * w + 3] > 200, "전면 경계(x=3)에 선화가 있어야 한다");
    assert_eq!(out_ink[4 * w + 4], 0, "가려진 후면 경계(x=4)는 은선 제거되어야 한다");

    // 3. 셀 양자화 + 스크린톤 타일 위상(window_x/window_y) 일관성 검증
    let full_rgba = [120u8, 120, 120, 255].repeat(16 * 16);
    let full_luma = vec![0.47f32; 16 * 16];
    let mut full_tone = vec![0u8; 16 * 16 * 4];
    let tone_cfg = LtToneRenderConfig {
        mode: LtToneMode::Screentone,
        pattern: LtScreentonePattern::Dot,
        levels: 4,
        opacity: 1.0,
        frequency: 60.0,
        angle_degrees: 45.0,
        wave_amount: 0.0,
        ink_strength: 1.0,
        window_x: 0,
        window_y: 0,
    };
    render_cel_and_screentone_rgba(16, 16, &full_rgba, &full_luma, &tone_cfg, &mut full_tone)
        .expect("full tone ok");

    // (8, 8) 시작 8x8 타일을 window_x=8, window_y=8로 렌더하면 전체 프레임 우하단과 바이트 동일해야 한다.
    let tile_rgba = [120u8, 120, 120, 255].repeat(8 * 8);
    let tile_luma = vec![0.47f32; 8 * 8];
    let mut tile_tone = vec![0u8; 8 * 8 * 4];
    let tile_cfg = LtToneRenderConfig {
        window_x: 8,
        window_y: 8,
        ..tone_cfg
    };
    render_cel_and_screentone_rgba(8, 8, &tile_rgba, &tile_luma, &tile_cfg, &mut tile_tone)
        .expect("tile tone ok");
    for y in 0..8 {
        for x in 0..8 {
            let f_off = ((y + 8) * 16 + (x + 8)) * 4;
            let t_off = (y * 8 + x) * 4;
            assert_eq!(tile_tone[t_off..t_off + 4], full_tone[f_off..f_off + 4]);
        }
    }
}

#[test]
fn frustum_cutaway_indirect_packing_and_flat_bvh_raycast() {
    // 단순 직교 투영 ViewProj ([-10, 10]^3 을 [-1, 1]^3 로 매핑)
    let vp: [f32; 16] = [
        0.1, 0.0, 0.0, 0.0, // col 0
        0.0, 0.1, 0.0, 0.0, // col 1
        0.0, 0.0, 0.1, 0.0, // col 2
        0.0, 0.0, 0.0, 1.0, // col 3
    ];
    let params = FrustumCutawayParams {
        camera_pos: [0.0, 5.0, -5.0],
        target_pos: [0.0, 1.0, 0.0],
        lod_distances_m: [4.0, 8.0, 14.0],
        cutaway_opacity: 0.2,
        flags: CULL_FLAG_AUTO_CUTAWAY,
    };
    // obj0: ceiling at y=3 (cam.y=5 > 3 && tar.y=1 <= 3 → cutaway translucent 0.2)
    // obj1: floor at y=0 (visible, group 2)
    // obj2: wall-front at z=-2 normal (0,0,1) (between cam and tar, cutaway!)
    // obj3: outside frustum at x=50 (culled!)
    // obj4: generic inside frustum at (1,1,1), group 1
    let bounds_and_normals: Vec<f32> = vec![
        -2.0, 2.8, -2.0, 2.0, 3.2, 2.0, 0.0, -1.0, 0.0, // obj0 ceiling
        -2.0, -0.2, -2.0, 2.0, 0.2, 2.0, 0.0, 1.0, 0.0, // obj1 floor
        -2.0, 0.0, -2.2, 2.0, 3.0, -1.8, 0.0, 0.0, 1.0, // obj2 front wall
        48.0, 0.0, 0.0, 52.0, 2.0, 2.0, 0.0, 1.0, 0.0, // obj3 out of frustum
        0.0, 0.5, 0.5, 2.0, 1.5, 1.5, 0.0, 1.0, 0.0, // obj4 generic
    ];
    let roles_and_groups = [
        ARCH_ROLE_CEILING,
        10,
        ARCH_ROLE_FLOOR,
        2,
        ARCH_ROLE_WALL_FRONT,
        10,
        ARCH_ROLE_GENERIC,
        1,
        ARCH_ROLE_GENERIC,
        1,
    ];
    let draw_templates = [
        36u32, 1, 0, 0, 0, 12, 1, 36, 8, 1, 24, 1, 48, 12, 2, 18, 1, 72, 16, 3, 60, 2, 90, 20, 4,
    ];
    let mut vis = [0u8; 5];
    let mut opa = [0.0f32; 5];
    let mut lod = [0u8; 5];
    let mut indirect = [0u32; 5 * INDIRECT_DRAW_U32_STRIDE];
    let mut spans = [0u32; 5 * GROUP_SPAN_U32_STRIDE];

    let summary = cull_frustum_cutaway_and_pack_indirect(
        &vp,
        &params,
        &bounds_and_normals,
        &roles_and_groups,
        &draw_templates,
        &mut vis,
        &mut opa,
        &mut lod,
        &mut indirect,
        Some(&mut spans),
    )
    .expect("cull ok");

    assert_eq!(vis[0], VIS_CUTAWAY_TRANSLUCENT);
    assert_eq!(vis[1], VIS_OPAQUE);
    assert_eq!(vis[2], VIS_CUTAWAY_TRANSLUCENT);
    assert_eq!(vis[3], VIS_CULLED);
    assert_eq!(vis[4], VIS_OPAQUE);
    assert!((opa[0] - 0.2).abs() < 1e-6);
    assert_eq!(summary.cutaway_count, 2);
    assert_eq!(summary.visible_draw_count, 4);
    assert_eq!(summary.group_count, 3); // groups 1, 2, 10
    assert_eq!(&spans[0..9], &[1, 0, 1, 2, 1, 1, 10, 2, 2]);
    // group 1 첫 드로우는 obj4 (indexCount=60, instanceCount=2)
    assert_eq!(&indirect[0..5], &[60, 2, 90, 20, 4]);

    // 32개 AABB로 Flat-BVH 구축 + 레이 교차 검증
    let prim_count = 32usize;
    let mut aabbs = Vec::with_capacity(prim_count * 6);
    for i in 0..prim_count {
        let x = (i as f32) * 2.0;
        aabbs.extend_from_slice(&[x, 0.0, 0.0, x + 1.0, 1.0, 1.0]);
    }
    let max_nodes = prim_count * 2 - 1;
    let mut nb = vec![0.0f32; max_nodes * BVH_NODE_BOUNDS_STRIDE];
    let mut nm = vec![0u32; max_nodes * BVH_NODE_META_STRIDE];
    let mut pi = vec![0u32; prim_count];
    let mut hits = vec![0u32; prim_count];

    let (nodes, hit_cnt) = build_and_raycast_flat_bvh_3d(
        &aabbs,
        [10.5, 0.5, -5.0],
        [0.0, 0.0, 1.0],
        0.0,
        100.0,
        &mut nb,
        &mut nm,
        &mut pi,
        &mut hits,
    )
    .expect("bvh raycast ok");
    assert!(nodes >= 1 && nodes <= max_nodes);
    assert!(hit_cnt >= 1);
    assert!(hits[..hit_cnt].contains(&5), "x=[10..11] 인 프리미티브 5가 적중해야 한다");
}

#[test]
fn vrm_springbone_settle_and_sparse_morph_simd_kernel() {
    // 1체인 2조인트 머리카락 + 구 콜라이더
    let chain_meta = [0u32, 2];
    let chain_roots = [0.0f32, 1.5, 0.0, 0.0, 0.0, 0.0, 1.0];
    let joint_params = [
        0.0f32, -1.0, 0.0, 0.2, 0.8, 0.4, 1.0, 0.0, -1.0, 0.0, 0.02, // j0
        0.0, -1.0, 0.0, 0.2, 0.8, 0.4, 1.0, 0.0, -1.0, 0.0, 0.02, // j1
    ];
    // 초기 tail을 옆으로 살짝 밀어 놓고 정착 확인
    let mut joint_state = [
        0.2f32, 1.5, 0.0, 0.2, 1.5, 0.0, // j0
        0.4, 1.5, 0.0, 0.4, 1.5, 0.0, // j1
    ];
    let colliders = [0.0f32, 0.0, 1.35, 0.0, 0.0, 0.0, 0.0, 0.08, 0.0]; // sphere
    let mut world_quats = [0.0f32; 8];
    let cfg = SpringBoneSettleConfig {
        dt: 1.0 / 60.0,
        settle_eps: 1e-4,
        max_steps: 240,
        start_step_index: 0,
        collision_iterations: 4,
        wind_dir: [1.0, 0.0, 0.0],
        wind_strength: 0.0,
        wind_turbulence: 0.0,
        wind_seed: 1,
        wind_phase: 0.0,
        wind_phase_step: 0.0,
    };
    let res = settle_vrm_springbone_chains_f32(
        &chain_meta,
        &chain_roots,
        &joint_params,
        &mut joint_state,
        &colliders,
        &cfg,
        Some(&mut world_quats),
    )
    .expect("springbone settle ok");
    assert!(res.settled, "충분한 감쇠 조건에서 정착에 수렴해야 한다");
    assert!(res.steps_executed > 1 && res.steps_executed < 240);
    // 첫 조인트 길이 보존 검증 (0.2m)
    let dx = joint_state[0] - chain_roots[0];
    let dy = joint_state[1] - chain_roots[1];
    let dz = joint_state[2] - chain_roots[2];
    let len0 = (dx * dx + dy * dy + dz * dz).sqrt();
    assert!((len0 - 0.2).abs() < 1e-4);

    // 희소 모프 타깃 누적 (9개 원소 = 2x SIMD4 + 1 스칼라 꼬리)
    let base = [1.0f32, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0];
    let deltas = [
        10.0f32, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, // target 0 (weight 0.5 → 활성)
        99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, // target 1 (weight 1e-6 → 스킵)
        0.0, 2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -4.0, // target 2 (weight -0.25 → 활성)
    ];
    let weights = [0.5f32, 1e-6, -0.25];
    let mut out = [0.0f32; 9];
    let active = accumulate_sparse_morph_targets_simd(&base, &deltas, &weights, 1e-5, &mut out)
        .expect("morph ok");
    assert_eq!(active, 2);
    assert!((out[0] - 6.0).abs() < 1e-5);
    assert!((out[1] - 1.5).abs() < 1e-5);
    assert!((out[8] - 10.5).abs() < 1e-5);
}

#[test]
fn vram_residency_planner_and_halo_tile_stitching_and_ffi_metadata() {
    // 텍스처 4종: pinned(4MB), invisible(4MB), far visible(4MB), near visible(4MB), 예산 5MB
    let tex_bytes = [4_000_000u32, 4_000_000, 4_000_000, 4_000_000];
    let distances = [2.0f32, 30.0, 25.0, 5.0];
    let visible = [1u8, 0, 1, 1];
    let ticks = [100u32, 10, 80, 95];
    let pinned = [1u8, 0, 0, 0];
    let mut actions = [0u8; 4];
    let mut saved = [0u32; 4];
    let summary = plan_vram_residency_actions(
        &tex_bytes,
        &distances,
        &visible,
        &ticks,
        &pinned,
        100,
        5_600_000,
        &mut actions,
        &mut saved,
    )
    .expect("vram plan ok");

    assert_eq!(actions[0], VRAM_ACTION_KEEP_FULL);
    assert_eq!(actions[1], VRAM_ACTION_EVICT);
    assert_eq!(actions[2], VRAM_ACTION_DOWNSAMPLE_MIP);
    assert_eq!(actions[3], VRAM_ACTION_COMPRESS_BC1);
    assert!(summary.final_resident_bytes <= 5_600_000);
    assert_eq!(
        summary.initial_bytes - summary.final_resident_bytes,
        summary.total_saved_bytes
    );

    // 헤일로 타일 스티칭 (6x6 타일 중 halo=1 → 중앙 4x4 크롭해 8x8 출력의 (2,2)에 배치)
    let mut tile = vec![0u8; 6 * 6 * 4];
    for y in 0..6 {
        for x in 0..6 {
            let o = (y * 6 + x) * 4;
            tile[o] = (x * 10) as u8;
            tile[o + 1] = (y * 10) as u8;
            tile[o + 2] = 200;
            tile[o + 3] = 255;
        }
    }
    let mut full = vec![0u8; 8 * 8 * 4];
    let stitched =
        stitch_halo_tile_rgba(&tile, 6, 6, 1, 1, 4, 4, &mut full, 8, 8, 2, 2).expect("stitch ok");
    assert_eq!(stitched, 16);
    let check_off = (2 * 8 + 2) * 4;
    assert_eq!(&full[check_off..check_off + 4], &[10, 10, 200, 255]);
    assert_eq!(full[0], 0);

    // FFI 메타데이터 & 슬랩 아레나 검증
    assert_eq!(wasm_scene3d_kernels_abi_version(), SCENE3D_KERNELS_ABI_VERSION);
    assert_eq!(wasm_scene3d_kernels_capabilities(), SCENE3D_KERNELS_CAPABILITIES);
    assert_eq!(wasm_scene3d_kernels_capabilities(), 0x1F);
    assert_eq!(wasm_pointer_width_bits(), usize::BITS);

    let _ = wasm_reset_slab_arena();
    assert_eq!(wasm_slab_arena_used_bytes(), 0);
    #[allow(unsafe_code)]
    let ptr = unsafe { wasm_alloc_slab(256, 32) };
    assert!(!ptr.is_null());
    assert_eq!((ptr as usize) % 32, 0);
    assert!(wasm_slab_arena_used_bytes() >= 256);
    let resets = wasm_reset_slab_arena();
    assert!(resets >= 1);
    assert_eq!(wasm_slab_arena_used_bytes(), 0);
    assert_eq!(wasm_scene3d_kernels_ext_capabilities(), SCENE3D_KERNELS_EXT_CAPABILITIES);
    assert_eq!(wasm_scene3d_kernels_ext_capabilities(), 0x1F);
}

#[test]
fn simd_math_and_canonical_lt_five_stages_and_readback_parity() {
    assert!((sqrt_f64(2.0) - core::f64::consts::SQRT_2).abs() < 1e-14);
    assert!((sqrt_f32(9.0) - 3.0).abs() < 1e-6);
    assert!((acos_f64(0.5) - core::f64::consts::FRAC_PI_3).abs() < 1e-12);
    assert!((atan2_f64(1.0, 1.0) - core::f64::consts::FRAC_PI_4).abs() < 1e-12);

    let d_blk = [48u8, 114, 4, 32, 48, 116, 8, 32, 128, 0, 0, 0, 255, 255, 255, 255];
    let d4 = decode_three_rgba_depth_4px(&d_blk);
    let exp_d0 = (48.0 / 256.0 + 114.0 / 65_536.0 + 4.0 / 16_777_216.0 + 32.0 / (255.0 * 16_777_216.0)) as f32;
    let exp_d1 = (48.0 / 256.0 + 116.0 / 65_536.0 + 8.0 / 16_777_216.0 + 32.0 / (255.0 * 16_777_216.0)) as f32;
    assert_eq!(d4[0].to_bits(), exp_d0.to_bits());
    assert_eq!(d4[1].to_bits(), exp_d1.to_bits());
    assert_eq!(d4[2].to_bits(), 0.5f32.to_bits());
    assert_eq!(d4[3].to_bits(), 1.0f32.to_bits());
    let l_blk = [48u8, 113, 187, 255, 14, 15, 29, 255, 255, 255, 255, 255, 255, 0, 0, 255];
    let l4 = decode_rec709_luma_4px(&l_blk);
    let exp_l0 = ((48.0 * 0.2126 + 113.0 * 0.7152 + 187.0 * 0.0722) / 255.0) as f32;
    let exp_l1 = ((14.0 * 0.2126 + 15.0 * 0.7152 + 29.0 * 0.0722) / 255.0) as f32;
    assert_eq!(l4[0].to_bits(), exp_l0.to_bits());
    assert_eq!(l4[1].to_bits(), exp_l1.to_bits());
    assert_eq!(l4[2].to_bits(), 1.0f32.to_bits());

    let planes = [[1.0f32, 0.0, 0.0, 10.0]; 6];
    let (in4, dsq4) = frustum_cull_and_dist_sq_4(
        &planes, [0.0; 3], [-1.0, -20.0, 0.0, 1.0], [0.0; 4], [0.0; 4],
        [1.0, -15.0, 2.0, 3.0], [1.0; 4], [1.0; 4],
    );
    assert_eq!(in4, [true, false, true, true]);
    assert!(dsq4[1] > dsq4[0]);
    let (sc_d2, sc_f) = sculpt_dist_sq_and_falloff_4(
        [0.0, 0.5, 1.0, 2.0], [0.0; 4], [0.0; 4], [0.0; 3], 1.0,
    );
    assert!(sc_d2[0] == 0.0 && (sc_f[0] - 1.0).abs() < 1e-6 && (sc_f[1] - 0.5).abs() < 1e-5 && sc_f[3] == 0.0);

    // 1) 정본 깊이 3채널 + 2) 법선 에지 + 3) 윤곽 근접도 + 4) 고정/가변 선폭 스탬프 + 5) WebGPU 리드백
    let (w, h) = (7usize, 7usize);
    let mut depth = vec![0.8f32; w * h];
    let mut normal_rgba = vec![0u8; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            if x < 3 {
                depth[i] = 0.2;
            }
            let o = i * 4;
            normal_rgba[o] = if y < 3 { 128 } else { 255 };
            normal_rgba[o + 1] = 128;
            normal_rgba[o + 2] = if y < 3 { 255 } else { 128 };
            normal_rgba[o + 3] = 255;
        }
    }
    let (mut c, mut cr, mut occ) = (vec![0u8; w * h], vec![0u8; w * h], vec![0u8; w * h]);
    extract_lt_depth_edge_channels(w, h, &depth, None, true, &mut c, Some(&mut cr), Some(&mut occ))
        .expect("depth channels ok");
    assert!(c[3 * w + 2] > 180 && c[3 * w + 3] == 0, "전면 윤곽만 검출");
    assert!(occ[3 * w + 3] > 100 && occ[3 * w + 2] == 0, "후면 차폐만 검출");

    let mut n_edges = vec![0u8; w * h];
    let n_cnt = extract_lt_normal_edges(w, h, &normal_rgba, &depth, None, 30.0, &mut n_edges)
        .expect("normal edges ok");
    assert!(n_cnt > 0 && n_edges[2 * w + 1] == 255);

    let mut prox = vec![0u8; w * h];
    build_lt_outline_proximity(&c, w, h, &mut prox).expect("proximity ok");
    assert_eq!(prox[3 * w + 2], c[3 * w + 2]);
    assert!(prox[3 * w + 3] > 0 && prox[3 * w + 3] < prox[3 * w + 2]);

    let mut stroked = vec![0u8; w * h];
    stroke_lt_line_response(&c, w, h, 2.5, None, true, &mut stroked).expect("const stroke ok");
    assert!(stroked[3 * w + 3] > 0);
    let var_w = vec![2.5f32; w * h];
    let mut stroked_var = vec![0u8; w * h];
    stroke_lt_line_response(&c, w, h, 2.5, Some(&var_w), true, &mut stroked_var)
        .expect("var stroke ok");
    assert!(stroked_var[3 * w + 2] == stroked[3 * w + 2]);

    // WebGPU 256B 행 정렬 패딩 제거 + flip_y + 투명 RGB 0화
    let mut padded = vec![0u8; 256 * 2];
    padded[0..8].copy_from_slice(&[10, 20, 30, 0, 40, 50, 60, 255]); // bottom row
    padded[256..264].copy_from_slice(&[70, 80, 90, 255, 11, 22, 33, 0]); // top row
    let mut packed = vec![0u8; 16];
    normalize_webgpu_rgba_readback(2, 2, &padded, 0, true, true, &mut packed).expect("readback ok");
    assert_eq!(&packed[0..8], &[70, 80, 90, 255, 0, 0, 0, 0]);
    assert_eq!(&packed[8..16], &[0, 0, 0, 0, 40, 50, 60, 255]);
}

#[test]
fn skp_topology_merge_hybrid_8brush_sculpt_and_batch_ik_gaze() {
    // 1) OpenSKP 토폴로지 분석(정방향 공유 + 충돌 + 비다양체) 및 프리미티브 병합
    let pos = [
        0.0f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0,
        0.0, 0.0, 1.0,
    ];
    let idx = [
        0u32, 1, 2, // t0: edge 1->2
        1, 2, 3, // t1: same direction edge 1->2 => conflicting!
        2, 1, 4, // t2: 3rd face on edge (1,2) => non-manifold!
    ];
    let topo = analyze_skp_mesh_topology(&pos, &idx, 100).expect("topo ok");
    assert!(!topo.has_non_finite && topo.orientation_checked);
    assert_eq!(topo.non_manifold_edges, 1);

    let mut mp = vec![0.0f32; 6 * 3];
    let mut mn = vec![0.0f32; 6 * 3];
    let mut muv = vec![0.0f32; 6 * 2];
    let mut mi = vec![0u32; 6];
    let (mv, mc) = merge_skp_indexed_primitives(
        &[3, 3], &[3, 3],
        &[0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 0.0, 3.0, 0.0, 0.0, 2.0, 1.0, 0.0],
        &[0.0, 0.0, 1.0].repeat(6),
        &[0.0, 0.0].repeat(6),
        &[0, 1, 2, 0, 1, 2],
        &mut mp, &mut mn, &mut muv, &mut mi,
    ).expect("merge ok");
    assert_eq!((mv, mc), (6, 6));
    assert_eq!(&mi, &[0, 1, 2, 3, 4, 5]);

    // 2) Hybrid 8브러시 + CSR 인접 + 마스크 + 대칭
    let base_mesh = [
        -1.0f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.2, 1.0,
    ];
    let mesh_idx = [0u32, 1, 2, 0, 3, 1, 1, 3, 2, 2, 3, 0];
    let mut csr_off = vec![0u32; 5];
    let mut csr_nbr = vec![0u32; mesh_idx.len() * 2];
    let nbr_cnt = build_sculpt_csr_adjacency(&mesh_idx, 4, false, &mut csr_off, &mut csr_nbr)
        .expect("csr ok");
    assert!(nbr_cnt > 0 && csr_off[4] as usize == nbr_cnt);

    for code in 0..8u32 {
        let mut p = base_mesh.to_vec();
        let mask = [1.0f32, 1.0, 0.0, 1.0]; // v2 고정
        let cfg = HybridSculptParams {
            brush: HybridSculptBrushKind::from_u32(code).expect("brush"),
            symmetry_mask: 1,
            center: [1.0, 0.0, 0.0],
            direction: Some([0.0, 1.0, 0.0]),
            radius: 1.5,
            strength: 0.4,
        };
        let hits = hybrid_sculpt_deform_f32(
            &mut p,
            Some(&mesh_idx),
            None,
            Some(&mask),
            Some(&csr_off),
            Some(&csr_nbr[..nbr_cnt]),
            &cfg,
        )
        .expect("hybrid brush ok");
        assert!(hits > 0 || code == 6, "brush {} applied", code);
        assert_eq!(p[6..9], base_mesh[6..9], "마스크 0 정점은 이동 금지");
    }

    // 3) 배치 Two-Bone IK (폴 롤 모드 0/1/2 + 발 접지 클램프) + 반각 트위스트 & 4분절 시선
    let limbs_in = [
        0.0f32, 1.0, 0.0, 0.0, 0.5, 1.0, 0.0, -0.2, 0.2, 0.5, 0.5, 0.0, 0.0, 0.05, IK_FLAG_CLAMP_FLOOR as f32, 0.999,
        0.0, 1.0, 0.0, 0.0, 0.5, 1.0, 0.0, 0.2, 0.2, 0.5, 0.5, 1.0, 0.0, 0.0, 0.0, 0.999,
    ];
    let mut limbs_out = vec![0.0f32; 2 * IK_LIMB_OUT_STRIDE];
    let solved = solve_batch_two_bone_ik_f32(&limbs_in, &mut limbs_out).expect("ik ok");
    assert_eq!(solved, 2);
    let st0 = limbs_out[17] as u32;
    assert!((st0 & IK_STATUS_FLOOR_CLAMPED) != 0 && (st0 & IK_STATUS_REACHABLE) != 0);
    assert!((limbs_out[4] - 0.05).abs() < 1e-4, "발 접지 클램프 Y=0.05");
    let q0_len = (limbs_out[6].powi(2) + limbs_out[7].powi(2) + limbs_out[8].powi(2) + limbs_out[9].powi(2)).sqrt();
    assert!((q0_len - 1.0).abs() < 1e-5, "단위 사원수 출력");

    // 반각 트위스트(90° Y회전 → 45° Y회전) + 4분절 시선(45° yaw)
    let s45 = (core::f32::consts::FRAC_PI_4).sin();
    let twist_in = [0.0f32, s45, 0.0, s45, 0.5];
    let mut twist_out = [0.0f32; 4];
    let gaze_in = [0.0f32, 1.6, 0.0, 1.0, 1.6, 1.0];
    let mut gaze_out = [0.0f32; GAZE_OUT_STRIDE];
    let cnt = distribute_quat_twist_and_gaze_f32(
        Some(&twist_in), Some(&mut twist_out), Some(&gaze_in), Some(&mut gaze_out),
    ).expect("twist+gaze ok");
    assert_eq!(cnt, 2);
    assert!((twist_out[1] - (core::f32::consts::FRAC_PI_8).sin()).abs() < 1e-5);
    assert!((gaze_out[0] - 45.0).abs() < 1e-3 && gaze_out[2] == 1.0);
    assert!((gaze_out[3] - 45.0 * 0.15).abs() < 1e-3 && (gaze_out[7] - 45.0 * 0.35).abs() < 1e-3);

    // 4) 단일 호출 융합 정본 LT FFI 스모크 검증
    let (lw, lh) = (8usize, 8usize);
    let rgba = vec![255u8; lw * lh * 4];
    let mut lum = vec![0.1f32; lw * lh];
    for y in 0..lh {
        for x in 4..lw {
            lum[y * lw + x] = 0.9;
        }
    }
    let params = [
        1.5_f64, 1.0, 0.8, 1.0, 1.0, 0.0, 0.5, 45.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    ];
    let mut main_out = vec![0u8; lw * lh];
    let mut tex_out = vec![0u8; lw * lh];
    #[allow(unsafe_code)]
    let rc = unsafe {
        studio_scene3d_lt_fused_line_responses(
            lw as u32, lh as u32, lw as u32, lh as u32,
            rgba.as_ptr(), lum.as_ptr(), core::ptr::null(), core::ptr::null(),
            core::ptr::null(), params.as_ptr(), 1 << 6, main_out.as_mut_ptr(), tex_out.as_mut_ptr(),
        )
    };
    assert!(rc > 0 && main_out.iter().any(|&v| v > 0));
}
