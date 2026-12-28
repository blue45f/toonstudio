//! 물리 파티클 브러시 배치 통합 C-ABI 진입점 (`wasm32` / `wasm64`).

#![allow(unsafe_code)]

use core::mem;
use core::slice;

use crate::physics_particle_kernel::{
    simulate_physics_particle_batch, spring_edge_count, PhysicsExpressionConfig,
    PhysicsExpressionSource, PhysicsFlowField, PhysicsParticleConfig, PhysicsParticleMode,
    PhysicsSpringTopology, MAX_PHYSICS_FLOW_CELLS, MAX_PHYSICS_PARTICLES,
    PHYSICS_CONNECTOR_F32_STRIDE, PHYSICS_FLAG_INIT_SPAWN_STATE, PHYSICS_FLAG_MASK,
    PHYSICS_FLAG_USE_FLOW_FIELD, PHYSICS_POINT_OUTPUT_F32_STRIDE, PHYSICS_STATE_LANE_COUNT,
    PHYSICS_STATION_STRIDE,
};
use crate::{
    count_to_i32, ffi_range_valid, map_kernel_error, ranges_overlap, FFI_ERR_INVALID_DIMENSIONS,
    FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS,
};

/// `config_u32_ptr` 배열 길이.
/// `[mode, seed, particle_count, steps_per_spawn, spawn_start, spawn_count, spring_topology,`
/// ` emit_connectors, flags, expr_radius, expr_alpha, expr_weight, expr_glow, expr_force,`
/// ` expr_chaos, flow_width, flow_height, step_start, step_count]`
pub const PHYSICS_CONFIG_U32_LEN: usize = 19;

/// `config_f64_ptr` 배열 길이.
pub const PHYSICS_CONFIG_F64_LEN: usize = 47;

/// `out_global_chaos_xy_ptr` 배열 길이.
pub const PHYSICS_GLOBAL_CHAOS_OUT_LEN: usize = 2;

fn decode_expr(
    packed: u32,
    minimum: f64,
    maximum: f64,
) -> Result<PhysicsExpressionConfig, i32> {
    let source_raw = packed & 0xFF;
    let invert_raw = packed >> 8;
    if invert_raw > 1 {
        return Err(FFI_ERR_INVALID_PARAMETER);
    }
    let source = PhysicsExpressionSource::from_u32(source_raw).map_err(map_kernel_error)?;
    Ok(PhysicsExpressionConfig {
        source,
        minimum,
        maximum,
        invert: invert_raw == 1,
    })
}

fn check_no_overlap(ranges: &[(usize, usize)]) -> bool {
    for i in 0..ranges.len() {
        for j in (i + 1)..ranges.len() {
            if ranges_overlap(ranges[i].0, ranges[i].1, ranges[j].0, ranges[j].1) {
                return false;
            }
        }
    }
    true
}

/// 물리 파티클 브러시(`orbital` · `flow` · `spring-net`) 다중 스폰·스텝 배치를 실행한다.
///
/// 반환값: `0` 이상은 `out_points_f32_ptr`에 기록된 파티클 포인트 수, 음수는 `FFI_ERR_*`.
///
/// # Safety
/// - 모든 비-null 포인터는 타입 정렬(u32/f32=4B, f64=8B), 유효 선형 메모리 경계, 상호 비중첩을 만족해야 한다.
/// - `config_u32_ptr`는 `19`개 `u32`, `config_f64_ptr`는 `47`개 `f64` 길이여야 한다.
/// - `out_points_f32_ptr`는 SoA `[xy(2*P), radius(P), alpha(P), weight(P), glow(P)]` (`6*P` `f32`) 공간이 필요하다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_workflow_physics_particle_step_batch(
    config_u32_ptr: *const u32,
    config_f64_ptr: *const f64,
    stations_ptr: *const f32,
    flow_heights_ptr: *const f32,
    state_f64_ptr: *mut f64,
    out_points_f32_ptr: *mut f32,
    out_connectors_f32_ptr: *mut f32,
    out_global_chaos_xy_ptr: *mut f64,
) -> i32 {
    if config_u32_ptr.is_null() || config_f64_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align4 = mem::align_of::<u32>();
    let align8 = mem::align_of::<f64>();
    if !(config_u32_ptr as usize).is_multiple_of(align4)
        || !(config_f64_ptr as usize).is_multiple_of(align8)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let cfg_u32_bytes = PHYSICS_CONFIG_U32_LEN * 4;
    let cfg_f64_bytes = PHYSICS_CONFIG_F64_LEN * 8;
    if !ffi_range_valid(config_u32_ptr as usize, cfg_u32_bytes)
        || !ffi_range_valid(config_f64_ptr as usize, cfg_f64_bytes)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    // SAFETY: null·정렬·경계 검증 완료.
    let (u, f) = unsafe {
        (
            slice::from_raw_parts(config_u32_ptr, PHYSICS_CONFIG_U32_LEN),
            slice::from_raw_parts(config_f64_ptr, PHYSICS_CONFIG_F64_LEN),
        )
    };

    let mode = match PhysicsParticleMode::from_u32(u[0]) {
        Ok(m) => m,
        Err(e) => return map_kernel_error(e),
    };
    let spring_topology = match PhysicsSpringTopology::from_u32(u[6]) {
        Ok(t) => t,
        Err(e) => return map_kernel_error(e),
    };
    if u[7] > 1 || (u[8] & !PHYSICS_FLAG_MASK) != 0 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let emit_connectors = u[7] == 1;
    let init_spawn_state = (u[8] & PHYSICS_FLAG_INIT_SPAWN_STATE) != 0;
    let use_flow_field = (u[8] & PHYSICS_FLAG_USE_FLOW_FIELD) != 0;

    let radius_expr = match decode_expr(u[9], f[13], f[14]) {
        Ok(v) => v,
        Err(rc) => return rc,
    };
    let alpha_expr = match decode_expr(u[10], f[15], f[16]) {
        Ok(v) => v,
        Err(rc) => return rc,
    };
    let weight_expr = match decode_expr(u[11], f[17], f[18]) {
        Ok(v) => v,
        Err(rc) => return rc,
    };
    let glow_expr = match decode_expr(u[12], f[19], f[20]) {
        Ok(v) => v,
        Err(rc) => return rc,
    };
    let force_expr = match decode_expr(u[13], f[21], f[22]) {
        Ok(v) => v,
        Err(rc) => return rc,
    };
    let chaos_expr = match decode_expr(u[14], f[23], f[24]) {
        Ok(v) => v,
        Err(rc) => return rc,
    };

    let particle_count = u[2];
    let steps_per_spawn = u[3];
    let spawn_start = u[4];
    let spawn_count = u[5];
    let flow_width = u[15];
    let flow_height = u[16];
    let step_start = u[17];
    let step_count = u[18];

    let n = particle_count as usize;
    let spawns = spawn_count as usize;
    let steps = step_count as usize;
    if n > MAX_PHYSICS_PARTICLES || steps_per_spawn == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if step_start >= steps_per_spawn
        || step_start
            .checked_add(step_count)
            .is_none_or(|end| end > steps_per_spawn)
    {
        return FFI_ERR_INVALID_DIMENSIONS;
    }

    let flow_len = if use_flow_field {
        if flow_width == 0 || flow_height == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        let Some(cells) = (flow_width as usize)
            .checked_mul(flow_height as usize)
            .filter(|&c| c <= MAX_PHYSICS_FLOW_CELLS)
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        if flow_heights_ptr.is_null() || !(flow_heights_ptr as usize).is_multiple_of(align4) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(bytes) = cells.checked_mul(4) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        if !ffi_range_valid(flow_heights_ptr as usize, bytes) {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        cells
    } else {
        0
    };

    let active = n > 0 && spawns > 0 && steps > 0;
    let total_points = if active {
        let Some(tp) = spawns
            .checked_mul(steps)
            .and_then(|v| v.checked_mul(n))
            .filter(|&v| v <= i32::MAX as usize)
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        tp
    } else {
        0
    };
    let station_len = if active {
        let Some(len) = spawns.checked_mul(PHYSICS_STATION_STRIDE) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        len
    } else {
        0
    };
    let out_f32_len = if active {
        let Some(len) = total_points.checked_mul(PHYSICS_POINT_OUTPUT_F32_STRIDE) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        len
    } else {
        0
    };
    let state_f64_len = if active && !state_f64_ptr.is_null() {
        let Some(len) = n.checked_mul(PHYSICS_STATE_LANE_COUNT) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        len
    } else {
        0
    };
    let edge_count = if active && mode == PhysicsParticleMode::SpringNet {
        spring_edge_count(spring_topology, n)
    } else {
        0
    };
    let conn_f32_len = if active && emit_connectors && edge_count > 0 {
        let Some(len) = spawns
            .checked_mul(steps)
            .and_then(|v| v.checked_mul(edge_count))
            .and_then(|v| v.checked_mul(PHYSICS_CONNECTOR_F32_STRIDE))
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        len
    } else {
        0
    };

    let Some(station_bytes) = station_len.checked_mul(4) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let Some(out_bytes) = out_f32_len.checked_mul(4) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let Some(state_bytes) = state_f64_len.checked_mul(8) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let Some(conn_bytes) = conn_f32_len.checked_mul(4) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let chaos_bytes = if !out_global_chaos_xy_ptr.is_null() {
        PHYSICS_GLOBAL_CHAOS_OUT_LEN * 8
    } else {
        0
    };

    if active && (stations_ptr.is_null() || out_points_f32_ptr.is_null()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if active && !init_spawn_state && state_f64_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if conn_f32_len > 0 && out_connectors_f32_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if (station_bytes > 0 && !(stations_ptr as usize).is_multiple_of(align4))
        || (out_bytes > 0 && !(out_points_f32_ptr as usize).is_multiple_of(align4))
        || (state_bytes > 0 && !(state_f64_ptr as usize).is_multiple_of(align8))
        || (conn_bytes > 0 && !(out_connectors_f32_ptr as usize).is_multiple_of(align4))
        || (chaos_bytes > 0 && !(out_global_chaos_xy_ptr as usize).is_multiple_of(align8))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if (station_bytes > 0 && !ffi_range_valid(stations_ptr as usize, station_bytes))
        || (out_bytes > 0 && !ffi_range_valid(out_points_f32_ptr as usize, out_bytes))
        || (state_bytes > 0 && !ffi_range_valid(state_f64_ptr as usize, state_bytes))
        || (conn_bytes > 0 && !ffi_range_valid(out_connectors_f32_ptr as usize, conn_bytes))
        || (chaos_bytes > 0 && !ffi_range_valid(out_global_chaos_xy_ptr as usize, chaos_bytes))
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }

    let range_list = [
        (config_u32_ptr as usize, cfg_u32_bytes),
        (config_f64_ptr as usize, cfg_f64_bytes),
        (stations_ptr as usize, station_bytes),
        (flow_heights_ptr as usize, flow_len * 4),
        (state_f64_ptr as usize, state_bytes),
        (out_points_f32_ptr as usize, out_bytes),
        (out_connectors_f32_ptr as usize, conn_bytes),
        (out_global_chaos_xy_ptr as usize, chaos_bytes),
    ];
    if !check_no_overlap(&range_list) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let cfg = PhysicsParticleConfig {
        mode,
        seed: u[1],
        particle_count,
        steps_per_spawn,
        spawn_start,
        spawn_count,
        step_start,
        step_count,
        spring_topology,
        emit_connectors,
        init_spawn_state,
        fixed_time_step_seconds: f[0],
        global_chaos: f[1],
        local_chaos: f[2],
        chaos_smoothing: f[3],
        damping: f[4],
        damping_jitter: f[5],
        directional_force: f[6],
        force_direction_radians: f[7],
        base_radius: f[8],
        base_alpha: f[9],
        base_weight: f[10],
        base_glow: f[11],
        max_coordinate_magnitude: f[12],
        radius_expr,
        alpha_expr,
        weight_expr,
        glow_expr,
        force_expr,
        chaos_expr,
        orbital_velocity: f[25],
        orbital_acceleration: f[26],
        orbital_spin: f[27],
        orbital_orbit_radius: f[28],
        orbital_orbit_radius_jitter: f[29],
        flow_velocity: f[30],
        flow_position_jitter: f[31],
        flow_height_gain: f[32],
        flow_tangent_gain: f[33],
        spring_initial_radius: f[34],
        spring_stiffness: f[35],
        spring_damping: f[36],
        spring_rest_length: f[37],
        spring_rest_length_jitter: f[38],
        spring_connector_alpha: f[39],
        spring_connector_weight: f[40],
        spring_connector_glow: f[41],
        init_global_chaos_x: f[45],
        init_global_chaos_y: f[46],
    };

    // SAFETY: 모든 비-null 버퍼의 정렬·오버플로·선형 메모리 경계·상호 비중첩 검증 완료.
    let (stations, flow_heights, ext_state, out_points, out_conn) = unsafe {
        (
            if station_len == 0 {
                &[][..]
            } else {
                slice::from_raw_parts(stations_ptr, station_len)
            },
            if flow_len == 0 {
                &[][..]
            } else {
                slice::from_raw_parts(flow_heights_ptr, flow_len)
            },
            if state_f64_len == 0 {
                None
            } else {
                Some(slice::from_raw_parts_mut(state_f64_ptr, state_f64_len))
            },
            if out_f32_len == 0 {
                &mut [][..]
            } else {
                slice::from_raw_parts_mut(out_points_f32_ptr, out_f32_len)
            },
            if conn_f32_len == 0 {
                None
            } else {
                Some(slice::from_raw_parts_mut(
                    out_connectors_f32_ptr,
                    conn_f32_len,
                ))
            },
        )
    };
    let flow_field = if use_flow_field {
        Some(PhysicsFlowField {
            width: flow_width,
            height: flow_height,
            origin_x: f[42],
            origin_y: f[43],
            cell_size: f[44],
            heights: flow_heights,
        })
    } else {
        None
    };

    match simulate_physics_particle_batch(
        &cfg,
        stations,
        flow_field.as_ref(),
        ext_state,
        out_points,
        out_conn,
    ) {
        Ok((written_points, g_cx, g_cy)) => {
            if chaos_bytes > 0 {
                // SAFETY: 비중첩·8B 정렬·경계 검증 완료.
                let out_g = unsafe {
                    slice::from_raw_parts_mut(out_global_chaos_xy_ptr, PHYSICS_GLOBAL_CHAOS_OUT_LEN)
                };
                out_g[0] = g_cx;
                out_g[1] = g_cy;
            }
            count_to_i32(written_points)
        }
        Err(err) => map_kernel_error(err),
    }
}
