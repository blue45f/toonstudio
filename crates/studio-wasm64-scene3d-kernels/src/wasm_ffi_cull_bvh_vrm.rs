//! 절두체 컬링·BVH·스프링본·VRAM C-ABI 진입점.

use crate::wasm_ffi::{
    check_regions, cmul_const, cmul_u32, opt_rw, reg_r, reg_w, ro, run_ffi, rw, FfiCountExt,
};
use crate::{map_kernel_error, FFI_ERR_INVALID_DIMENSIONS};
use studio_wasm_ffi_core::count_to_i32;

use crate::bvh_cull_indirect::{
    build_and_raycast_flat_bvh_3d, build_flat_bvh_3d, cull_frustum_cutaway_and_pack_indirect,
    raycast_flat_bvh_3d, FrustumCutawayParams, BVH_NODE_BOUNDS_STRIDE, BVH_NODE_META_STRIDE,
    CULL_BOUNDS_NORMAL_STRIDE, CULL_ROLE_GROUP_STRIDE, GROUP_SPAN_U32_STRIDE,
    INDIRECT_DRAW_U32_STRIDE,
};
use crate::tile_vram_budget::{plan_vram_residency_actions, stitch_halo_tile_rgba};
use crate::vrm_springbone_morph::{
    accumulate_sparse_morph_targets_simd, settle_vrm_springbone_chains_f32, SpringBoneSettleConfig,
    SPRING_CHAIN_META_STRIDE, SPRING_CHAIN_ROOT_STRIDE, SPRING_COLLIDER_STRIDE,
    SPRING_JOINT_PARAM_STRIDE, SPRING_JOINT_STATE_STRIDE,
};

/// 6평면 절두체 컬링 + 시선 가림 Cutaway + 4단 LOD + WebGPU `DrawIndexedIndirect` 패킹 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_cull_frustum_cutaway_and_pack_indirect(
    view_proj_ptr: *const f32,
    cam_lod_ptr: *const f32,
    flags: u32,
    object_count: u32,
    bounds_and_normals_ptr: *const f32,
    roles_and_groups_ptr: *const u32,
    draw_templates_ptr: *const u32,
    out_visibility_ptr: *mut u8,
    out_opacity_ptr: *mut f32,
    out_lod_ptr: *mut u8,
    out_indirect_ptr: *mut u32,
    out_group_spans_ptr: *mut u32,
    max_group_spans: u32,
    out_stats_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let n = object_count as usize;
        let bn_len = cmul_u32(object_count, CULL_BOUNDS_NORMAL_STRIDE as u32)?;
        let rg_len = cmul_u32(object_count, CULL_ROLE_GROUP_STRIDE as u32)?;
        let ind_len = cmul_u32(object_count, INDIRECT_DRAW_U32_STRIDE as u32)?;
        let spans_len = if out_group_spans_ptr.is_null() {
            0
        } else {
            cmul_u32(max_group_spans, GROUP_SPAN_U32_STRIDE as u32)?
        };
        let stats_len = if out_stats_ptr.is_null() { 0 } else { 3 };
        check_regions(&[
            reg_r(view_proj_ptr, 16),
            reg_r(cam_lod_ptr, 10),
            reg_r(bounds_and_normals_ptr, bn_len),
            reg_r(roles_and_groups_ptr, rg_len),
            reg_r(draw_templates_ptr, ind_len),
            reg_w(out_visibility_ptr, n),
            reg_w(out_opacity_ptr, n),
            reg_w(out_lod_ptr, n),
            reg_w(out_indirect_ptr, ind_len),
            reg_w(out_group_spans_ptr, spans_len),
            reg_w(out_stats_ptr, stats_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (vp_s, cl_s, bn_s, rg_s, dt_s, vis_s, op_s, lod_s, ind_s, sp_s, st_s) = unsafe {
            (
                ro(view_proj_ptr, 16),
                ro(cam_lod_ptr, 10),
                ro(bounds_and_normals_ptr, bn_len),
                ro(roles_and_groups_ptr, rg_len),
                ro(draw_templates_ptr, ind_len),
                rw(out_visibility_ptr, n),
                rw(out_opacity_ptr, n),
                rw(out_lod_ptr, n),
                rw(out_indirect_ptr, ind_len),
                opt_rw(out_group_spans_ptr, spans_len),
                rw(out_stats_ptr, stats_len),
            )
        };
        let mut vp = [0.0f32; 16];
        crate::scalar_clamp_sort::copy_slice_prefix(&mut vp, vp_s);
        let cfg = FrustumCutawayParams {
            camera_pos: [cl_s[0], cl_s[1], cl_s[2]],
            target_pos: [cl_s[3], cl_s[4], cl_s[5]],
            lod_distances_m: [cl_s[6], cl_s[7], cl_s[8]],
            cutaway_opacity: cl_s[9],
            flags,
        };
        let s = cull_frustum_cutaway_and_pack_indirect(
            &vp, &cfg, bn_s, rg_s, dt_s, vis_s, op_s, lod_s, ind_s, sp_s,
        )
        .map_err(map_kernel_error)?;
        if st_s.len() == 3 {
            st_s[0] = s.visible_draw_count as u32;
            st_s[1] = s.cutaway_count as u32;
            st_s[2] = s.group_count as u32;
        }
        Ok(count_to_i32(s.visible_draw_count))
    })
}

/// 3D AABB Binned-SAH Flat-BVH 단독 구축 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_build_flat_bvh_3d(
    prim_aabbs_ptr: *const f32,
    prim_count: u32,
    out_nodes_bounds_ptr: *mut f32,
    out_nodes_meta_ptr: *mut u32,
    out_prim_indices_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let p_cnt = prim_count as usize;
        if p_cnt == 0 {
            return Ok(0);
        }
        let aabb_len = cmul_u32(prim_count, 6)?;
        let max_nodes = cmul_u32(prim_count, 2)?
            .checked_sub(1)
            .ok_or(FFI_ERR_INVALID_DIMENSIONS)?;
        let nb_len = cmul_const(max_nodes, BVH_NODE_BOUNDS_STRIDE)?;
        let nm_len = cmul_const(max_nodes, BVH_NODE_META_STRIDE)?;
        check_regions(&[
            reg_r(prim_aabbs_ptr, aabb_len),
            reg_w(out_nodes_bounds_ptr, nb_len),
            reg_w(out_nodes_meta_ptr, nm_len),
            reg_w(out_prim_indices_ptr, p_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (aabbs, nb, nm, pi) = unsafe {
            (
                ro(prim_aabbs_ptr, aabb_len),
                rw(out_nodes_bounds_ptr, nb_len),
                rw(out_nodes_meta_ptr, nm_len),
                rw(out_prim_indices_ptr, p_cnt),
            )
        };
        build_flat_bvh_3d(aabbs, nb, nm, pi).ffi_count()
    })
}

/// 구축된 Flat-BVH 레이캐스트 FFI (`ray_params_ptr`: 8×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_raycast_flat_bvh_3d(
    nodes_bounds_ptr: *const f32,
    nodes_meta_ptr: *const u32,
    node_count: u32,
    prim_indices_ptr: *const u32,
    prim_count: u32,
    ray_params_ptr: *const f32,
    out_hit_prims_ptr: *mut u32,
    max_hits: u32,
) -> i32 {
    run_ffi(|| {
        let n_cnt = node_count as usize;
        let nb_len = cmul_u32(node_count, BVH_NODE_BOUNDS_STRIDE as u32)?;
        let nm_len = cmul_u32(node_count, BVH_NODE_META_STRIDE as u32)?;
        let p_cnt = prim_count as usize;
        let h_cap = max_hits as usize;
        check_regions(&[
            reg_r(nodes_bounds_ptr, nb_len),
            reg_r(nodes_meta_ptr, nm_len),
            reg_r(prim_indices_ptr, p_cnt),
            reg_r(ray_params_ptr, 8),
            reg_w(out_hit_prims_ptr, h_cap),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (nb, nm, pi, ray, hits) = unsafe {
            (
                ro(nodes_bounds_ptr, nb_len),
                ro(nodes_meta_ptr, nm_len),
                ro(prim_indices_ptr, p_cnt),
                ro(ray_params_ptr, 8),
                rw(out_hit_prims_ptr, h_cap),
            )
        };
        raycast_flat_bvh_3d(
            nb,
            nm,
            n_cnt,
            pi,
            [ray[0], ray[1], ray[2]],
            [ray[3], ray[4], ray[5]],
            ray[6],
            ray[7],
            hits,
        )
        .ffi_count()
    })
}

/// 3D AABB Binned-SAH Flat-BVH 원샷 구축+레이캐스트 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_build_and_raycast_flat_bvh_3d(
    prim_aabbs_ptr: *const f32,
    prim_count: u32,
    ray_params_ptr: *const f32,
    out_nodes_bounds_ptr: *mut f32,
    out_nodes_meta_ptr: *mut u32,
    out_prim_indices_ptr: *mut u32,
    out_hit_prims_ptr: *mut u32,
    max_hits: u32,
    out_node_count_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let p_cnt = prim_count as usize;
        if p_cnt == 0 {
            return Ok(0);
        }
        let aabb_len = cmul_u32(prim_count, 6)?;
        let max_nodes = cmul_u32(prim_count, 2)?
            .checked_sub(1)
            .ok_or(FFI_ERR_INVALID_DIMENSIONS)?;
        let nb_len = cmul_const(max_nodes, BVH_NODE_BOUNDS_STRIDE)?;
        let nm_len = cmul_const(max_nodes, BVH_NODE_META_STRIDE)?;
        let h_cap = max_hits as usize;
        let nc_len = if out_node_count_ptr.is_null() { 0 } else { 1 };
        check_regions(&[
            reg_r(prim_aabbs_ptr, aabb_len),
            reg_r(ray_params_ptr, 8),
            reg_w(out_nodes_bounds_ptr, nb_len),
            reg_w(out_nodes_meta_ptr, nm_len),
            reg_w(out_prim_indices_ptr, p_cnt),
            reg_w(out_hit_prims_ptr, h_cap),
            reg_w(out_node_count_ptr, nc_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (aabbs, ray, nb, nm, pi, hits, nc) = unsafe {
            (
                ro(prim_aabbs_ptr, aabb_len),
                ro(ray_params_ptr, 8),
                rw(out_nodes_bounds_ptr, nb_len),
                rw(out_nodes_meta_ptr, nm_len),
                rw(out_prim_indices_ptr, p_cnt),
                rw(out_hit_prims_ptr, h_cap),
                rw(out_node_count_ptr, nc_len),
            )
        };
        let (nodes, hit_cnt) = build_and_raycast_flat_bvh_3d(
            aabbs,
            [ray[0], ray[1], ray[2]],
            [ray[3], ray[4], ray[5]],
            ray[6],
            ray[7],
            nb,
            nm,
            pi,
            hits,
        )
        .map_err(map_kernel_error)?;
        if nc.len() == 1 {
            nc[0] = nodes as u32;
        }
        Ok(count_to_i32(hit_cnt))
    })
}

/// VRM 스프링본 다중 스텝 일괄 정착 FFI (`sim_params_ptr`: 9×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_settle_vrm_springbone_chains_f32(
    chain_meta_ptr: *const u32,
    chain_roots_ptr: *const f32,
    chain_count: u32,
    joint_params_ptr: *const f32,
    joint_state_ptr: *mut f32,
    joint_count: u32,
    colliders_ptr: *const f32,
    collider_count: u32,
    sim_params_ptr: *const f32,
    max_steps: u32,
    start_step_index: u32,
    collision_iterations: u32,
    wind_seed: i32,
    out_world_quats_ptr: *mut f32,
    out_summary_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let cm_len = cmul_u32(chain_count, SPRING_CHAIN_META_STRIDE as u32)?;
        let cr_len = cmul_u32(chain_count, SPRING_CHAIN_ROOT_STRIDE as u32)?;
        let jp_len = cmul_u32(joint_count, SPRING_JOINT_PARAM_STRIDE as u32)?;
        let js_len = cmul_u32(joint_count, SPRING_JOINT_STATE_STRIDE as u32)?;
        let col_len = cmul_u32(collider_count, SPRING_COLLIDER_STRIDE as u32)?;
        let q_len = if out_world_quats_ptr.is_null() {
            0
        } else {
            cmul_u32(joint_count, 4)?
        };
        let sum_len = if out_summary_ptr.is_null() { 0 } else { 2 };
        check_regions(&[
            reg_r(chain_meta_ptr, cm_len),
            reg_r(chain_roots_ptr, cr_len),
            reg_r(joint_params_ptr, jp_len),
            reg_w(joint_state_ptr, js_len),
            reg_r(colliders_ptr, col_len),
            reg_r(sim_params_ptr, 9),
            reg_w(out_world_quats_ptr, q_len),
            reg_w(out_summary_ptr, sum_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (cm, cr, jp, js, cols, sp, quats, summary_out) = unsafe {
            (
                ro(chain_meta_ptr, cm_len),
                ro(chain_roots_ptr, cr_len),
                ro(joint_params_ptr, jp_len),
                rw(joint_state_ptr, js_len),
                ro(colliders_ptr, col_len),
                ro(sim_params_ptr, 9),
                opt_rw(out_world_quats_ptr, q_len),
                rw(out_summary_ptr, sum_len),
            )
        };
        let cfg = SpringBoneSettleConfig {
            dt: f64::from(sp[0]),
            settle_eps: f64::from(sp[1]),
            max_steps,
            start_step_index,
            collision_iterations,
            wind_dir: [f64::from(sp[2]), f64::from(sp[3]), f64::from(sp[4])],
            wind_strength: f64::from(sp[5]),
            wind_turbulence: f64::from(sp[6]),
            wind_seed,
            wind_phase: f64::from(sp[7]),
            wind_phase_step: f64::from(sp[8]),
        };
        let res = settle_vrm_springbone_chains_f32(cm, cr, jp, js, cols, &cfg, quats)
            .map_err(map_kernel_error)?;
        if summary_out.len() == 2 {
            summary_out[0] = res.max_delta;
            summary_out[1] = if res.settled { 1.0 } else { 0.0 };
        }
        Ok(count_to_i32(res.steps_executed as usize))
    })
}

/// 활성 가중치 희소 모프 타깃 델타 SIMD128 누적 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_accumulate_sparse_morph_targets_simd(
    base_positions_ptr: *const f32,
    coord_count: u32,
    target_deltas_ptr: *const f32,
    weights_ptr: *const f32,
    target_count: u32,
    weight_eps: f32,
    out_positions_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let c_cnt = coord_count as usize;
        let t_cnt = target_count as usize;
        let delta_len = cmul_u32(coord_count, target_count)?;
        check_regions(&[
            reg_r(base_positions_ptr, c_cnt),
            reg_r(target_deltas_ptr, delta_len),
            reg_r(weights_ptr, t_cnt),
            reg_w(out_positions_ptr, c_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (base, deltas, weights, out) = unsafe {
            (
                ro(base_positions_ptr, c_cnt),
                ro(target_deltas_ptr, delta_len),
                ro(weights_ptr, t_cnt),
                rw(out_positions_ptr, c_cnt),
            )
        };
        accumulate_sparse_morph_targets_simd(base, deltas, weights, weight_eps, out).ffi_count()
    })
}

/// 텍스처 VRAM 레지던시 액션 플래너 FFI (`out_totals_ptr`: 3×u64).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_plan_vram_residency_actions(
    tex_bytes_ptr: *const u32,
    distances_m_ptr: *const f32,
    visible_flags_ptr: *const u8,
    last_used_ticks_ptr: *const u32,
    pinned_flags_ptr: *const u8,
    texture_count: u32,
    current_tick: u32,
    budget_bytes: u64,
    out_actions_ptr: *mut u8,
    out_saved_bytes_ptr: *mut u32,
    out_totals_ptr: *mut u64,
) -> i32 {
    run_ffi(|| {
        let n = texture_count as usize;
        let totals_len = if out_totals_ptr.is_null() { 0 } else { 3 };
        check_regions(&[
            reg_r(tex_bytes_ptr, n),
            reg_r(distances_m_ptr, n),
            reg_r(visible_flags_ptr, n),
            reg_r(last_used_ticks_ptr, n),
            reg_r(pinned_flags_ptr, n),
            reg_w(out_actions_ptr, n),
            reg_w(out_saved_bytes_ptr, n),
            reg_w(out_totals_ptr, totals_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (tb, dist, vis, ticks, pin, acts, saved, totals) = unsafe {
            (
                ro(tex_bytes_ptr, n),
                ro(distances_m_ptr, n),
                ro(visible_flags_ptr, n),
                ro(last_used_ticks_ptr, n),
                ro(pinned_flags_ptr, n),
                rw(out_actions_ptr, n),
                rw(out_saved_bytes_ptr, n),
                rw(out_totals_ptr, totals_len),
            )
        };
        let res = plan_vram_residency_actions(
            tb,
            dist,
            vis,
            ticks,
            pin,
            current_tick,
            budget_bytes,
            acts,
            saved,
        )
        .map_err(map_kernel_error)?;
        if totals.len() == 3 {
            totals[0] = res.initial_bytes;
            totals[1] = res.final_resident_bytes;
            totals[2] = res.total_saved_bytes;
        }
        let downgraded =
            (res.action_counts[1] + res.action_counts[2] + res.action_counts[3]) as usize;
        Ok(count_to_i32(downgraded))
    })
}

/// 오버랩 헤일로 타일 RGBA 무이음새 크롭·스티칭 FFI.
///
/// # Safety
/// 입출력 포인터는 지정 크기·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_stitch_halo_tile_rgba(
    tile_rgba_ptr: *const u8,
    tile_w: u32,
    tile_h: u32,
    crop_x: u32,
    crop_y: u32,
    copy_w: u32,
    copy_h: u32,
    dst_rgba_ptr: *mut u8,
    full_w: u32,
    full_h: u32,
    dst_x: u32,
    dst_y: u32,
) -> i32 {
    run_ffi(|| {
        let tile_bytes = cmul_const(cmul_u32(tile_w, tile_h)?, 4)?;
        let full_bytes = cmul_const(cmul_u32(full_w, full_h)?, 4)?;
        check_regions(&[
            reg_r(tile_rgba_ptr, tile_bytes),
            reg_w(dst_rgba_ptr, full_bytes),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (tile, dst) = unsafe { (ro(tile_rgba_ptr, tile_bytes), rw(dst_rgba_ptr, full_bytes)) };
        stitch_halo_tile_rgba(
            tile,
            tile_w as usize,
            tile_h as usize,
            crop_x as usize,
            crop_y as usize,
            copy_w as usize,
            copy_h as usize,
            dst,
            full_w as usize,
            full_h as usize,
            dst_x as usize,
            dst_y as usize,
        )
        .ffi_count()
    })
}
