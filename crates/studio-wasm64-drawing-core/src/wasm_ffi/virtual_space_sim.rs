use std::slice;
use std::sync::Mutex;

use super::{
    error_to_ffi_code, has_mut_alias, FFI_ERR_BUFFER_LENGTH, FFI_ERR_INVALID_PARAMETER,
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

/// 프레임 슬랩 아레나에서 정렬된 작업 버퍼를 할당한다.
///
/// # Safety
/// 반환된 포인터는 다음 `wasm_reset_slab_arena` 호출 전까지만 유효하다.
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

/// `f32`/`u32` (크기 4, 정렬 4) 원소 포인터의 null·정렬·바이트 오버플로를 단일 지점에서 검증한다.
#[inline(never)]
fn check_buf4(addr: usize, len: usize) -> Result<usize, i32> {
    if len == 0 {
        return Ok(0);
    }
    if addr == 0 || !addr.is_multiple_of(4) {
        return Err(FFI_ERR_NULL_OR_ALIAS);
    }
    let bytes = len.checked_mul(4).ok_or(FFI_ERR_OVERFLOW)?;
    if bytes > isize::MAX as usize {
        return Err(FFI_ERR_OVERFLOW);
    }
    Ok(bytes)
}

#[inline(never)]
fn check_all_buf4_and_alias(specs: &[(usize, usize)], mut_count: usize) -> Result<(), i32> {
    let mut ranges = [(0usize, 0usize); 6];
    let n = specs.len();
    for i in 0..n {
        let (addr, len) = specs[i];
        ranges[i] = (addr, check_buf4(addr, len)?);
    }
    if has_mut_alias(&ranges[..n], mut_count) {
        return Err(FFI_ERR_NULL_OR_ALIAS);
    }
    Ok(())
}

#[inline]
unsafe fn raw_slice<'a, T>(ptr: *const T, len: usize) -> &'a [T] {
    if len == 0 { &[] } else { slice::from_raw_parts(ptr, len) }
}

#[inline]
unsafe fn raw_slice_mut<'a, T>(ptr: *mut T, len: usize) -> &'a mut [T] {
    if len == 0 { &mut [] } else { slice::from_raw_parts_mut(ptr, len) }
}

/// Office 2D 물리 SoA 스텝을 실행한다.
///
/// # Safety
/// 각 포인터는 타입 정렬·명시 길이 이상의 유효·비중첩 선형 메모리여야 한다.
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

    if let Err(code) = check_all_buf4_and_alias(
        &[
            (bodies_ptr as usize, bodies_len),
            (collided_wall_flags_ptr as usize, wall_flags_len),
            (pushed_prop_flags_ptr as usize, prop_flags_len),
            (out_stats_ptr as usize, stats_len),
            (walls_ptr as usize, walls_len),
            (params_ptr as usize, params_len_usize),
        ],
        4,
    ) {
        return code;
    }

    let bodies = raw_slice_mut(bodies_ptr, bodies_len);
    let walls = raw_slice(walls_ptr, walls_len);
    let params = raw_slice(params_ptr, params_len_usize);
    let wall_flags = raw_slice_mut(collided_wall_flags_ptr, wall_flags_len);
    let prop_flags = raw_slice_mut(pushed_prop_flags_ptr, prop_flags_len);
    let out_stats = raw_slice_mut(out_stats_ptr, stats_len);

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

/// 2D 공간 오디오 벽 차폐를 계산한다.
///
/// # Safety
/// 각 포인터는 타입 정렬·명시 길이 이상의 유효·비중첩 선형 메모리여야 한다.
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

    if let Err(code) = check_all_buf4_and_alias(
        &[
            (out_audio_ptr as usize, out_len_usize),
            (peers_in_ptr as usize, peers_len),
            (walls_ptr as usize, walls_len),
            (params_ptr as usize, params_len_usize),
        ],
        1,
    ) {
        return code;
    }

    let peers_in = raw_slice(peers_in_ptr, peers_len);
    let walls = raw_slice(walls_ptr, walls_len);
    let params = raw_slice(params_ptr, params_len_usize);
    let out_audio = raw_slice_mut(out_audio_ptr, out_len_usize);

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

/// 가상공간 NPC 군중 조향 SoA 스텝을 실행한다.
///
/// # Safety
/// 각 포인터는 타입 정렬·명시 길이 이상의 유효·비중첩 선형 메모리여야 한다.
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

    if let Err(code) = check_all_buf4_and_alias(
        &[
            (npcs_ptr as usize, npcs_len),
            (obstacles_ptr as usize, obstacles_len),
            (params_ptr as usize, params_len_usize),
        ],
        1,
    ) {
        return code;
    }

    let npcs = raw_slice_mut(npcs_ptr, npcs_len);
    let obstacles = raw_slice(obstacles_ptr, obstacles_len);
    let params = raw_slice(params_ptr, params_len_usize);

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

/// 다중 액터 3D 스테이지 AABB 충돌을 해결한다.
///
/// # Safety
/// 각 포인터는 타입 정렬·명시 길이 이상의 유효·비중첩 선형 메모리여야 한다.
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

    if let Err(code) = check_all_buf4_and_alias(
        &[
            (actors_ptr as usize, actors_len),
            (props_ptr as usize, props_len),
            (out_stats_ptr as usize, stats_len),
        ],
        3,
    ) {
        return code;
    }

    let actors = raw_slice_mut(actors_ptr, actors_len);
    let props = raw_slice_mut(props_ptr, props_len);
    let out_stats = raw_slice_mut(out_stats_ptr, stats_len);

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

/// 3D 본 변환 및 OBB 겹침을 일괄 계산한다.
///
/// # Safety
/// 각 포인터는 타입 정렬·명시 길이 이상의 유효·비중첩 선형 메모리여야 한다.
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
    if let Err(code) = check_all_buf4_and_alias(
        &[
            (transforms_ptr as usize, trs_len),
            (out_mats_ptr as usize, mats_len),
            (out_overlap_flags_ptr as usize, n),
            (half_extents_ptr as usize, he_len),
        ],
        3,
    ) {
        return code;
    }
    let trs = raw_slice_mut(transforms_ptr, trs_len);
    let he = raw_slice(half_extents_ptr, he_len);
    let mats = raw_slice_mut(out_mats_ptr, mats_len);
    let flags = raw_slice_mut(out_overlap_flags_ptr, n);
    match batch_transform_and_obb_3d(trs, he, n, snap_ground != 0, mats, flags) {
        Ok(overlaps) => i32::try_from(overlaps).unwrap_or(i32::MAX),
        Err(err) => error_to_ffi_code(&err),
    }
}

/// 2D 스트로크 경로를 Catmull-Rom으로 보간한다.
///
/// # Safety
/// 각 포인터는 타입 정렬·명시 길이 이상의 유효·비중첩 선형 메모리여야 한다.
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
    if let Err(code) = check_all_buf4_and_alias(
        &[(out_xy_ptr as usize, out_cap), (ctrl_xy_ptr as usize, in_len)],
        1,
    ) {
        return code;
    }
    let ctrl = raw_slice(ctrl_xy_ptr, in_len);
    let out = raw_slice_mut(out_xy_ptr, out_cap);
    match interpolate_stroke_catmull_rom_2d(ctrl, pts, subdiv, out) {
        Ok(written) => i32::try_from(written).unwrap_or(i32::MAX),
        Err(err) => error_to_ffi_code(&err),
    }
}

/// 2D 공간 해시 반경 히트 테스트를 수행한다.
///
/// # Safety
/// 각 포인터는 타입 정렬·명시 길이 이상의 유효·비중첩 선형 메모리여야 한다.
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
    if let Err(code) = check_all_buf4_and_alias(
        &[(out_indices_ptr as usize, out_cap), (points_xy_ptr as usize, in_len)],
        1,
    ) {
        return code;
    }
    let pts = raw_slice(points_xy_ptr, in_len);
    let out = raw_slice_mut(out_indices_ptr, out_cap);
    match spatial_hash_hit_test_2d(pts, n, qx, qy, radius, cell_size, out) {
        Ok(hits) => i32::try_from(hits).unwrap_or(i32::MAX),
        Err(err) => error_to_ffi_code(&err),
    }
}

#[cfg(test)]
#[path = "virtual_space_sim_tests.rs"]
mod tests;
