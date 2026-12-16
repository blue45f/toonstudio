use std::slice;
use std::sync::Mutex;

use super::{
    error_to_ffi_code, ranges_overlap, FFI_ERR_BUFFER_LENGTH, FFI_ERR_INVALID_PARAMETER,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OVERFLOW,
};
use crate::virtual_space_sim_kernel::{
    batch_transform_and_obb_3d, eval_spatial_audio_occlusion_2d, interpolate_stroke_catmull_rom_2d,
    solve_multi_actor_stage_aabb_3d, spatial_hash_hit_test_2d, step_npc_crowd_steering_soa,
    step_office2d_physics_soa, FrameSlabTarget, MultiActorStageSolveStats, NpcCrowdSteerParams,
    Office2dPhysicsParams, RingSlabPool, SpatialAudioEvalParams, AUDIO_PEER_IN_STRIDE,
    AUDIO_PEER_OUT_STRIDE, AUDIO_WALL_STRIDE, BATCH_HALF_EXTENTS_STRIDE, BATCH_MAT4_OUT_STRIDE,
    BATCH_TRS_IN_STRIDE, NPC_STEER_STRIDE, OBSTACLE_AABB_STRIDE, OFFICE2D_BODY_STRIDE,
    OFFICE2D_WALL_STRIDE, RING_SLAB_CAPACITY_BYTES, STAGE_ACTOR_3D_STRIDE, STAGE_PROP_3D_STRIDE,
};

static RING_SLAB_POOL: Mutex<Option<RingSlabPool>> = Mutex::new(None);

#[no_mangle]
pub unsafe extern "C" fn wasm_alloc_slab(byte_len: u32, align: u32) -> *mut u8 {
    let Ok(mut guard) = RING_SLAB_POOL.lock() else {
        return core::ptr::null_mut();
    };
    let pool = guard.get_or_insert_with(|| RingSlabPool::with_capacity(RING_SLAB_CAPACITY_BYTES));
    match pool.alloc_frame_target(byte_len as usize, align as usize) {
        Some(FrameSlabTarget::Primary(offset)) => {
            let (base_ptr, _) = pool.slice_mut_ptr_parts();
            base_ptr.add(offset)
        }
        Some(FrameSlabTarget::Overflow { chunk_idx, offset }) => {
            let Some((base_ptr, _)) = pool.overflow_chunk_mut_ptr_parts(chunk_idx) else {
                return core::ptr::null_mut();
            };
            base_ptr.add(offset)
        }
        None => core::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "C" fn wasm_reset_slab_arena() -> u32 {
    let Ok(mut guard) = RING_SLAB_POOL.lock() else {
        return 0;
    };
    match guard.as_mut() {
        Some(pool) => pool.reset(),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn wasm_slab_arena_used_bytes() -> u32 {
    let Ok(guard) = RING_SLAB_POOL.lock() else {
        return 0;
    };
    match guard.as_ref() {
        Some(pool) => u32::try_from(pool.used_bytes()).unwrap_or(u32::MAX),
        None => 0,
    }
}

pub const WASM_VIRTUAL_SPACE_SIM_CAPABILITIES: u32 = 0x0F;
pub const OFFICE2D_PHYSICS_FFI_PARAM_LEN: usize = 6;
pub const OFFICE2D_PHYSICS_FFI_STATS_LEN: usize = 4;
pub const SPATIAL_AUDIO_FFI_PARAM_LEN: usize = 6;
pub const NPC_STEER_FFI_PARAM_LEN: usize = 10;
pub const STAGE_3D_FFI_STATS_LEN: usize = 3;

#[no_mangle]
pub extern "C" fn wasm_virtual_space_sim_capabilities() -> u32 {
    WASM_VIRTUAL_SPACE_SIM_CAPABILITIES
}

#[inline]
unsafe fn slice_from_raw_checked<'a, T>(ptr: *const T, len: usize) -> Result<&'a [T], i32> {
    if len == 0 {
        return Ok(&[]);
    }
    if ptr.is_null() {
        return Err(FFI_ERR_NULL_OR_ALIAS);
    }
    let byte_len = len
        .checked_mul(core::mem::size_of::<T>())
        .ok_or(FFI_ERR_OVERFLOW)?;
    if byte_len > isize::MAX as usize {
        return Err(FFI_ERR_OVERFLOW);
    }
    Ok(slice::from_raw_parts(ptr, len))
}

#[inline]
unsafe fn slice_from_raw_mut_checked<'a, T>(ptr: *mut T, len: usize) -> Result<&'a mut [T], i32> {
    if len == 0 {
        return Ok(&mut []);
    }
    if ptr.is_null() {
        return Err(FFI_ERR_NULL_OR_ALIAS);
    }
    let byte_len = len
        .checked_mul(core::mem::size_of::<T>())
        .ok_or(FFI_ERR_OVERFLOW)?;
    if byte_len > isize::MAX as usize {
        return Err(FFI_ERR_OVERFLOW);
    }
    Ok(slice::from_raw_parts_mut(ptr, len))
}

#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_step_office2d_physics_soa(
    bodies_ptr: *mut f32,
    body_count: u32,
    walls_ptr: *const f32,
    wall_count: u32,
    params_ptr: *const f32,
    params_len: u32,
    collided_wall_flags_ptr: *mut u32,
    collided_wall_flags_len: u32,
    pushed_prop_flags_ptr: *mut u32,
    pushed_prop_flags_len: u32,
    out_stats_ptr: *mut f32,
    out_stats_len: u32,
) -> i32 {
    let body_count_usize = body_count as usize;
    let wall_count_usize = wall_count as usize;
    let params_len_usize = params_len as usize;
    let wall_flags_len = collided_wall_flags_len as usize;
    let prop_flags_len = pushed_prop_flags_len as usize;
    let stats_len = out_stats_len as usize;

    if body_count_usize == 0
        || params_len_usize < OFFICE2D_PHYSICS_FFI_PARAM_LEN
        || stats_len < OFFICE2D_PHYSICS_FFI_STATS_LEN
        || wall_flags_len < wall_count_usize
        || prop_flags_len < body_count_usize.saturating_sub(1)
    {
        return FFI_ERR_BUFFER_LENGTH;
    }

    let bodies_len = match body_count_usize.checked_mul(OFFICE2D_BODY_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };
    let walls_len = match wall_count_usize.checked_mul(OFFICE2D_WALL_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };

    let bodies_addr = bodies_ptr as usize;
    let bodies_bytes = match bodies_len.checked_mul(4) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };
    let stats_addr = out_stats_ptr as usize;
    let stats_bytes = OFFICE2D_PHYSICS_FFI_STATS_LEN * 4;
    if bodies_ptr.is_null()
        || out_stats_ptr.is_null()
        || ranges_overlap(bodies_addr, bodies_bytes, stats_addr, stats_bytes)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let bodies = match slice_from_raw_mut_checked(bodies_ptr, bodies_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let walls = match slice_from_raw_checked(walls_ptr, walls_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let params = match slice_from_raw_checked(params_ptr, params_len_usize) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let wall_flags = match slice_from_raw_mut_checked(collided_wall_flags_ptr, wall_flags_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let prop_flags = match slice_from_raw_mut_checked(pushed_prop_flags_ptr, prop_flags_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let out_stats = match slice_from_raw_mut_checked(out_stats_ptr, stats_len) {
        Ok(s) => s,
        Err(code) => return code,
    };

    match step_office2d_physics_soa(
        bodies,
        body_count_usize,
        walls,
        wall_count_usize,
        Office2dPhysicsParams {
            world_width: params[0],
            world_height: params[1],
            dt_sec: params[2],
            move_x: params[3],
            move_y: params[4],
            sprint: params[5] >= 0.5,
        },
        wall_flags,
        prop_flags,
    ) {
        Ok(stats) => {
            out_stats[0] = stats.substeps as f32;
            out_stats[1] = stats.avatar_moved_distance_px;
            out_stats[2] = stats.collided_wall_count as f32;
            out_stats[3] = stats.pushed_prop_count as f32;
            0
        }
        Err(err) => error_to_ffi_code(&err),
    }
}

#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_eval_spatial_audio_occlusion_2d(
    peers_in_ptr: *const f32,
    peer_count: u32,
    walls_ptr: *const f32,
    wall_count: u32,
    params_ptr: *const f32,
    params_len: u32,
    out_audio_ptr: *mut f32,
    out_audio_len: u32,
) -> i32 {
    let peer_count_usize = peer_count as usize;
    let wall_count_usize = wall_count as usize;
    let params_len_usize = params_len as usize;
    let out_len_usize = out_audio_len as usize;

    if params_len_usize < SPATIAL_AUDIO_FFI_PARAM_LEN {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let peers_len = match peer_count_usize.checked_mul(AUDIO_PEER_IN_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };
    let walls_len = match wall_count_usize.checked_mul(AUDIO_WALL_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };
    let needed_out = match peer_count_usize.checked_mul(AUDIO_PEER_OUT_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };
    if out_len_usize < needed_out {
        return FFI_ERR_BUFFER_LENGTH;
    }

    if peer_count_usize > 0
        && ranges_overlap(
            peers_in_ptr as usize,
            peers_len * 4,
            out_audio_ptr as usize,
            needed_out * 4,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let peers_in = match slice_from_raw_checked(peers_in_ptr, peers_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let walls = match slice_from_raw_checked(walls_ptr, walls_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let params = match slice_from_raw_checked(params_ptr, params_len_usize) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let out_audio = match slice_from_raw_mut_checked(out_audio_ptr, out_len_usize) {
        Ok(s) => s,
        Err(code) => return code,
    };

    match eval_spatial_audio_occlusion_2d(
        peers_in,
        peer_count_usize,
        walls,
        wall_count_usize,
        SpatialAudioEvalParams {
            listener_x: params[0],
            listener_y: params[1],
            listener_room_idx: params[2].round() as i32,
            talk_radius_px: params[3],
            max_hear_radius_px: params[4],
            cell_size_px: params[5],
        },
        out_audio,
    ) {
        Ok(nearby_count) => i32::try_from(nearby_count).unwrap_or(i32::MAX),
        Err(err) => error_to_ffi_code(&err),
    }
}

#[no_mangle]
pub unsafe extern "C" fn wasm_step_virtual_space_npc_steering(
    npcs_ptr: *mut f32,
    npc_count: u32,
    obstacles_ptr: *const f32,
    obstacle_count: u32,
    params_ptr: *const f32,
    params_len: u32,
) -> i32 {
    let npc_count_usize = npc_count as usize;
    let obstacle_count_usize = obstacle_count as usize;
    let params_len_usize = params_len as usize;

    if params_len_usize < NPC_STEER_FFI_PARAM_LEN {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let npcs_len = match npc_count_usize.checked_mul(NPC_STEER_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };
    let obstacles_len = match obstacle_count_usize.checked_mul(OBSTACLE_AABB_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };

    let npcs = match slice_from_raw_mut_checked(npcs_ptr, npcs_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let obstacles = match slice_from_raw_checked(obstacles_ptr, obstacles_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let params = match slice_from_raw_checked(params_ptr, params_len_usize) {
        Ok(s) => s,
        Err(code) => return code,
    };

    match step_npc_crowd_steering_soa(
        npcs,
        npc_count_usize,
        obstacles,
        obstacle_count_usize,
        NpcCrowdSteerParams {
            dt_sec: params[0],
            max_speed: params[1],
            accel: params[2],
            damping: params[3],
            arrival_radius: params[4],
            separation_radius: params[5],
            separation_weight: params[6],
            obstacle_avoid_weight: params[7],
            world_half_x: params[8],
            world_half_z: params[9],
        },
    ) {
        Ok(active) => i32::try_from(active).unwrap_or(i32::MAX),
        Err(err) => error_to_ffi_code(&err),
    }
}

#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_solve_multi_actor_stage_aabb_3d(
    actors_ptr: *mut f32,
    actor_count: u32,
    props_ptr: *mut f32,
    prop_count: u32,
    snap_ground: u32,
    max_iterations: u32,
    out_stats_ptr: *mut u32,
    out_stats_len: u32,
) -> i32 {
    let actor_count_usize = actor_count as usize;
    let prop_count_usize = prop_count as usize;
    let stats_len = out_stats_len as usize;

    if stats_len < STAGE_3D_FFI_STATS_LEN {
        return FFI_ERR_BUFFER_LENGTH;
    }
    let actors_len = match actor_count_usize.checked_mul(STAGE_ACTOR_3D_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };
    let props_len = match prop_count_usize.checked_mul(STAGE_PROP_3D_STRIDE) {
        Some(v) => v,
        None => return FFI_ERR_OVERFLOW,
    };

    if actor_count_usize > 0
        && prop_count_usize > 0
        && ranges_overlap(
            actors_ptr as usize,
            actors_len * 4,
            props_ptr as usize,
            props_len * 4,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let actors = match slice_from_raw_mut_checked(actors_ptr, actors_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let props = match slice_from_raw_mut_checked(props_ptr, props_len) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let out_stats = match slice_from_raw_mut_checked(out_stats_ptr, stats_len) {
        Ok(s) => s,
        Err(code) => return code,
    };

    match solve_multi_actor_stage_aabb_3d(
        actors,
        actor_count_usize,
        props,
        prop_count_usize,
        snap_ground != 0,
        max_iterations,
    ) {
        Ok(MultiActorStageSolveStats {
            iterations,
            resolved_pairs,
            remaining_overlaps,
        }) => {
            out_stats[0] = iterations;
            out_stats[1] = resolved_pairs;
            out_stats[2] = remaining_overlaps;
            i32::try_from(resolved_pairs).unwrap_or(i32::MAX)
        }
        Err(err) => error_to_ffi_code(&err),
    }
}

#[no_mangle]
pub unsafe extern "C" fn wasm_batch_bone_transform_obb_3d(
    transforms_ptr: *mut f32,
    half_extents_ptr: *const f32,
    count: u32,
    snap_ground: u32,
    out_mats_ptr: *mut f32,
    out_overlap_flags_ptr: *mut u32,
) -> i32 {
    let n = count as usize;
    let Some(trs_len) = n.checked_mul(BATCH_TRS_IN_STRIDE) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(he_len) = n.checked_mul(BATCH_HALF_EXTENTS_STRIDE) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(mats_len) = n.checked_mul(BATCH_MAT4_OUT_STRIDE) else {
        return FFI_ERR_OVERFLOW;
    };
    if n > 0
        && ranges_overlap(
            transforms_ptr as usize,
            trs_len * 4,
            out_mats_ptr as usize,
            mats_len * 4,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let trs = match slice_from_raw_mut_checked(transforms_ptr, trs_len) {
        Ok(s) => s,
        Err(c) => return c,
    };
    let he = match slice_from_raw_checked(half_extents_ptr, he_len) {
        Ok(s) => s,
        Err(c) => return c,
    };
    let mats = match slice_from_raw_mut_checked(out_mats_ptr, mats_len) {
        Ok(s) => s,
        Err(c) => return c,
    };
    let flags = match slice_from_raw_mut_checked(out_overlap_flags_ptr, n) {
        Ok(s) => s,
        Err(c) => return c,
    };
    match batch_transform_and_obb_3d(trs, he, n, snap_ground != 0, mats, flags) {
        Ok(overlaps) => i32::try_from(overlaps).unwrap_or(i32::MAX),
        Err(err) => error_to_ffi_code(&err),
    }
}

#[no_mangle]
pub unsafe extern "C" fn wasm_interpolate_stroke_path_2d(
    ctrl_xy_ptr: *const f32,
    point_count: u32,
    subdiv_per_seg: u32,
    out_xy_ptr: *mut f32,
    out_len: u32,
) -> i32 {
    let pts = point_count as usize;
    let subdiv = subdiv_per_seg as usize;
    let Some(in_len) = pts.checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let out_cap = out_len as usize;
    if pts > 0
        && ranges_overlap(
            ctrl_xy_ptr as usize,
            in_len * 4,
            out_xy_ptr as usize,
            out_cap * 4,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let ctrl = match slice_from_raw_checked(ctrl_xy_ptr, in_len) {
        Ok(s) => s,
        Err(c) => return c,
    };
    let out = match slice_from_raw_mut_checked(out_xy_ptr, out_cap) {
        Ok(s) => s,
        Err(c) => return c,
    };
    match interpolate_stroke_catmull_rom_2d(ctrl, pts, subdiv, out) {
        Ok(written) => i32::try_from(written).unwrap_or(i32::MAX),
        Err(err) => error_to_ffi_code(&err),
    }
}

#[no_mangle]
pub unsafe extern "C" fn wasm_spatial_hash_hit_test_2d(
    points_xy_ptr: *const f32,
    point_count: u32,
    qx: f32,
    qy: f32,
    radius: f32,
    cell_size: f32,
    out_indices_ptr: *mut u32,
    max_out: u32,
) -> i32 {
    let n = point_count as usize;
    let Some(in_len) = n.checked_mul(2) else {
        return FFI_ERR_OVERFLOW;
    };
    let out_cap = max_out as usize;
    let pts = match slice_from_raw_checked(points_xy_ptr, in_len) {
        Ok(s) => s,
        Err(c) => return c,
    };
    let out = match slice_from_raw_mut_checked(out_indices_ptr, out_cap) {
        Ok(s) => s,
        Err(c) => return c,
    };
    match spatial_hash_hit_test_2d(pts, n, qx, qy, radius, cell_size, out) {
        Ok(hits) => i32::try_from(hits).unwrap_or(i32::MAX),
        Err(err) => error_to_ffi_code(&err),
    }
}
