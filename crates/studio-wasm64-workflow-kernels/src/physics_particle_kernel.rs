#![forbid(unsafe_code)]
//! 물리 파티클 브러시 순수 결정론 커널 (`orbital` · `flow` · `spring-net`).
//!
//! `apps/web/src/domains/creator/brush/studio-physics-particle-kernel.ts`와 동일한
//! 수학 방정식·시드 해시 PRNG·반암시적 오일러 적분을 `#![no_std]` 무의존성으로 구현한다.

use core::f64::consts::TAU;

use crate::auto_color_regions::WorkflowKernelError;
use crate::geometry_and_crc::sqrt_f64_no_std;
use crate::physics_particle_math::{
    clamp01, deterministic_signed_pair, deterministic_unit_from_spawn, f32_finite, prng_spawn_hash,
    sample_flow_grid,
};
pub(crate) use crate::physics_particle_math::{
    exp_f64_no_std, hypot_f64_no_std, sin_cos_f64_no_std,
};
pub use crate::physics_particle_math::{deterministic_signed, deterministic_unit, mix32};
use crate::scratch_pool::with_workflow_scratch_result;
use crate::simd_ops::{fill_f32_splat_dispatch, integrate_particle_xy_dispatch};

/// 영벡터 나눗셈 방지 하한.
pub const PHYSICS_FLOAT_EPSILON: f64 = 1e-7;
/// 스테이션(`f32`) 1개당 스트라이드: `[emitterX, emitterY, tangentX, tangentY, pressure, speed, tiltX, tiltY]`.
pub const PHYSICS_STATION_STRIDE: usize = 8;
/// 파티클 상태 SoA(`f64`) 레인 수: `[x, y, vx, vy, damping, chaos_x, chaos_y]`.
pub const PHYSICS_STATE_LANE_COUNT: usize = 7;
/// 포인트 출력 SoA(`f32`) 필드 수: `[xy(2), radius(1), alpha(1), weight(1), glow(1)]`.
pub const PHYSICS_POINT_OUTPUT_F32_STRIDE: usize = 6;
/// 커넥터 선분 출력(`f32`) 스트라이드: `[x0, y0, x1, y1]`.
pub const PHYSICS_CONNECTOR_F32_STRIDE: usize = 4;
/// 단일 배치 최대 파티클 수.
pub const MAX_PHYSICS_PARTICLES: usize = 4_096;
/// 플로우 필드 최대 격자 셀 수.
pub const MAX_PHYSICS_FLOW_CELLS: usize = 16_777_216;
/// 배치 플래그: 각 스폰 시작 시 상태와 글로벌 카오스를 초기화한다.
pub const PHYSICS_FLAG_INIT_SPAWN_STATE: u32 = 1 << 0;
/// 배치 플래그: 플로우 필드 버퍼를 샘플링한다.
pub const PHYSICS_FLAG_USE_FLOW_FIELD: u32 = 1 << 1;
/// 허용된 플래그 비트 마스크.
pub const PHYSICS_FLAG_MASK: u32 = PHYSICS_FLAG_INIT_SPAWN_STATE | PHYSICS_FLAG_USE_FLOW_FIELD;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhysicsParticleMode { Orbital = 0, Flow = 1, SpringNet = 2 }

impl PhysicsParticleMode {
    pub fn from_u32(v: u32) -> Result<Self, WorkflowKernelError> {
        match v { 0 => Ok(Self::Orbital), 1 => Ok(Self::Flow), 2 => Ok(Self::SpringNet), _ => Err(WorkflowKernelError::InvalidParameter) }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhysicsExpressionSource { Constant = 0, Pressure = 1, Speed = 2, Tilt = 3 }

impl PhysicsExpressionSource {
    pub fn from_u32(v: u32) -> Result<Self, WorkflowKernelError> {
        match v { 0 => Ok(Self::Constant), 1 => Ok(Self::Pressure), 2 => Ok(Self::Speed), 3 => Ok(Self::Tilt), _ => Err(WorkflowKernelError::InvalidParameter) }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhysicsSpringTopology { Radial = 0, Chain = 1, Ring = 2 }

impl PhysicsSpringTopology {
    pub fn from_u32(v: u32) -> Result<Self, WorkflowKernelError> {
        match v { 0 => Ok(Self::Radial), 1 => Ok(Self::Chain), 2 => Ok(Self::Ring), _ => Err(WorkflowKernelError::InvalidParameter) }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct PhysicsExpressionConfig {
    pub source: PhysicsExpressionSource,
    pub minimum: f64,
    pub maximum: f64,
    pub invert: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct PhysicsParticleConfig {
    pub mode: PhysicsParticleMode,
    pub seed: u32,
    pub particle_count: u32,
    pub steps_per_spawn: u32,
    pub spawn_start: u32,
    pub spawn_count: u32,
    pub step_start: u32,
    pub step_count: u32,
    pub spring_topology: PhysicsSpringTopology,
    pub emit_connectors: bool,
    pub init_spawn_state: bool,
    pub fixed_time_step_seconds: f64,
    pub global_chaos: f64,
    pub local_chaos: f64,
    pub chaos_smoothing: f64,
    pub damping: f64,
    pub damping_jitter: f64,
    pub directional_force: f64,
    pub force_direction_radians: f64,
    pub base_radius: f64,
    pub base_alpha: f64,
    pub base_weight: f64,
    pub base_glow: f64,
    pub max_coordinate_magnitude: f64,
    pub radius_expr: PhysicsExpressionConfig,
    pub alpha_expr: PhysicsExpressionConfig,
    pub weight_expr: PhysicsExpressionConfig,
    pub glow_expr: PhysicsExpressionConfig,
    pub force_expr: PhysicsExpressionConfig,
    pub chaos_expr: PhysicsExpressionConfig,
    pub orbital_velocity: f64,
    pub orbital_acceleration: f64,
    pub orbital_spin: f64,
    pub orbital_orbit_radius: f64,
    pub orbital_orbit_radius_jitter: f64,
    pub flow_velocity: f64,
    pub flow_position_jitter: f64,
    pub flow_height_gain: f64,
    pub flow_tangent_gain: f64,
    pub spring_initial_radius: f64,
    pub spring_stiffness: f64,
    pub spring_damping: f64,
    pub spring_rest_length: f64,
    pub spring_rest_length_jitter: f64,
    pub spring_connector_alpha: f64,
    pub spring_connector_weight: f64,
    pub spring_connector_glow: f64,
    pub init_global_chaos_x: f64,
    pub init_global_chaos_y: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct PhysicsFlowField<'a> {
    pub width: u32,
    pub height: u32,
    pub origin_x: f64,
    pub origin_y: f64,
    pub cell_size: f64,
    pub heights: &'a [f32],
}

#[inline]
pub fn spring_edge_count(topology: PhysicsSpringTopology, count: usize) -> usize {
    if count < 2 {
        return 0;
    }
    match topology {
        PhysicsSpringTopology::Radial | PhysicsSpringTopology::Chain => count - 1,
        PhysicsSpringTopology::Ring => count,
    }
}

#[inline]
pub fn spring_edge_endpoints(topology: PhysicsSpringTopology, count: usize, edge_index: usize) -> (usize, usize) {
    match topology {
        PhysicsSpringTopology::Radial => (0, edge_index + 1),
        PhysicsSpringTopology::Chain => (edge_index, edge_index + 1),
        PhysicsSpringTopology::Ring => (edge_index, if edge_index + 1 == count { 0 } else { edge_index + 1 }),
    }
}

#[inline]
pub fn expression_value(expr: PhysicsExpressionConfig, station: &[f32]) -> f64 {
    let mut source = match expr.source {
        PhysicsExpressionSource::Constant => 1.0,
        PhysicsExpressionSource::Pressure => f64::from(station[4]),
        PhysicsExpressionSource::Speed => f64::from(station[5]),
        PhysicsExpressionSource::Tilt => clamp01(hypot_f64_no_std(f64::from(station[6]), f64::from(station[7]))),
    };
    if expr.invert { source = 1.0 - source; }
    expr.minimum + (expr.maximum - expr.minimum) * clamp01(source)
}

#[inline]
pub fn sample_flow_height(field: &PhysicsFlowField<'_>, x: f64, y: f64) -> f64 {
    if !x.is_finite() || !y.is_finite() {
        return f64::NAN;
    }
    let w = field.width as usize;
    let h = field.height as usize;
    sample_flow_grid(
        field.heights,
        w,
        h,
        f64::from(field.width - 1),
        f64::from(field.height - 1),
        (x - field.origin_x) / field.cell_size,
        (y - field.origin_y) / field.cell_size,
    )
}

#[inline]
pub fn sample_flow_vector(field: Option<&PhysicsFlowField<'_>>, x: f64, y: f64) -> (f64, f64, f64) {
    let Some(f) = field else {
        return (0.0, 0.0, 0.0);
    };
    let w = f.width as usize;
    let h = f.height as usize;
    let max_x = f64::from(f.width - 1);
    let max_y = f64::from(f.height - 1);
    let inv_cell = 1.0 / f.cell_size;
    let gx = (x - f.origin_x) * inv_cell;
    let gy = (y - f.origin_y) * inv_cell;
    let left = sample_flow_grid(f.heights, w, h, max_x, max_y, gx - 0.5, gy);
    let right = sample_flow_grid(f.heights, w, h, max_x, max_y, gx + 0.5, gy);
    let top = sample_flow_grid(f.heights, w, h, max_x, max_y, gx, gy - 0.5);
    let bottom = sample_flow_grid(f.heights, w, h, max_x, max_y, gx, gy + 0.5);
    let center = sample_flow_grid(f.heights, w, h, max_x, max_y, gx, gy);
    ((right - left) * inv_cell, (bottom - top) * inv_cell, center)
}

fn validate_config(
    cfg: &PhysicsParticleConfig,
    flow_field: Option<&PhysicsFlowField<'_>>,
) -> Result<(), WorkflowKernelError> {
    let count = cfg.particle_count as usize;
    if count > MAX_PHYSICS_PARTICLES || cfg.steps_per_spawn == 0 {
        return Err(WorkflowKernelError::InvalidDimensions);
    }
    let cfg_ok = cfg.step_start < cfg.steps_per_spawn
        && cfg.step_start.checked_add(cfg.step_count).is_some_and(|e| e <= cfg.steps_per_spawn)
        && (cfg.init_spawn_state || cfg.spawn_count <= 1)
        && (!cfg.init_spawn_state || cfg.step_start == 0);
    if !cfg_ok { return Err(WorkflowKernelError::InvalidDimensions); }
    let scalars = [
        cfg.fixed_time_step_seconds, cfg.global_chaos, cfg.local_chaos, cfg.chaos_smoothing,
        cfg.damping, cfg.damping_jitter, cfg.directional_force, cfg.force_direction_radians,
        cfg.base_radius, cfg.base_alpha, cfg.base_weight, cfg.base_glow,
        cfg.max_coordinate_magnitude,
        cfg.radius_expr.minimum, cfg.radius_expr.maximum,
        cfg.alpha_expr.minimum, cfg.alpha_expr.maximum,
        cfg.weight_expr.minimum, cfg.weight_expr.maximum,
        cfg.glow_expr.minimum, cfg.glow_expr.maximum,
        cfg.force_expr.minimum, cfg.force_expr.maximum,
        cfg.chaos_expr.minimum, cfg.chaos_expr.maximum,
        cfg.orbital_velocity, cfg.orbital_acceleration, cfg.orbital_spin,
        cfg.orbital_orbit_radius, cfg.orbital_orbit_radius_jitter,
        cfg.flow_velocity, cfg.flow_position_jitter, cfg.flow_height_gain, cfg.flow_tangent_gain,
        cfg.spring_initial_radius, cfg.spring_stiffness, cfg.spring_damping,
        cfg.spring_rest_length, cfg.spring_rest_length_jitter,
        cfg.spring_connector_alpha, cfg.spring_connector_weight, cfg.spring_connector_glow,
        cfg.init_global_chaos_x, cfg.init_global_chaos_y,
    ];
    if scalars.iter().any(|v| !v.is_finite()) || cfg.max_coordinate_magnitude <= 0.0 {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    if let Some(field) = flow_field {
        if field.width == 0 || field.height == 0 {
            return Err(WorkflowKernelError::InvalidDimensions);
        }
        let cells = (field.width as usize)
            .checked_mul(field.height as usize)
            .ok_or(WorkflowKernelError::InvalidDimensions)?;
        if cells > MAX_PHYSICS_FLOW_CELLS || field.heights.len() < cells {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
        if !field.origin_x.is_finite()
            || !field.origin_y.is_finite()
            || !field.cell_size.is_finite()
            || field.cell_size <= 0.0
        {
            return Err(WorkflowKernelError::InvalidParameter);
        }
    }
    Ok(())
}

fn initialize_spawn_state(
    cfg: &PhysicsParticleConfig,
    station: &[f32],
    spawn: u32,
    state: &mut [f64],
    rest_lengths: &mut [f64],
) {
    let n = cfg.particle_count as usize;
    let emitter_x = f64::from(station[0]);
    let emitter_y = f64::from(station[1]);
    let tangent_x = f64::from(station[2]);
    let tangent_y = f64::from(station[3]);
    let normal_x = -tangent_y;
    let normal_y = tangent_x;
    let (x, rest) = state.split_at_mut(n);
    let (y, rest) = rest.split_at_mut(n);
    let (vx, rest) = rest.split_at_mut(n);
    let (vy, rest) = rest.split_at_mut(n);
    let (damping, rest) = rest.split_at_mut(n);
    let (chaos_x, chaos_y) = rest.split_at_mut(n);
    let n_f = n as f64;
    let h_spawn = prng_spawn_hash(cfg.seed, spawn);

    for p in 0..n {
        let p_u = p as u32;
        let dv = deterministic_unit_from_spawn(h_spawn, p_u, 0, 1) * 2.0 - 1.0;
        damping[p] = (cfg.damping * (1.0 + cfg.damping_jitter * dv)).max(0.0);
        chaos_x[p] = 0.0;
        chaos_y[p] = 0.0;
        match cfg.mode {
            PhysicsParticleMode::Orbital => {
                let (j_ang, j_rad) = deterministic_signed_pair(h_spawn, p_u, 0xc2b2_ae3d, 2, 3);
                let angle = TAU * (p as f64) / n_f + j_ang * 0.2;
                let radius = cfg.orbital_orbit_radius * (1.0 + cfg.orbital_orbit_radius_jitter * j_rad);
                let (sin_a, cos_a) = sin_cos_f64_no_std(angle);
                x[p] = emitter_x + cos_a * radius;
                y[p] = emitter_y + sin_a * radius;
                vx[p] = tangent_x * cfg.orbital_velocity - sin_a * cfg.orbital_spin * radius;
                vy[p] = tangent_y * cfg.orbital_velocity + cos_a * cfg.orbital_spin * radius;
            }
            PhysicsParticleMode::Flow => {
                let angle = TAU * deterministic_unit_from_spawn(h_spawn, p_u, 0, 4);
                let radius = cfg.flow_position_jitter
                    * sqrt_f64_no_std(deterministic_unit_from_spawn(h_spawn, p_u, 0, 5));
                let (sin_a, cos_a) = sin_cos_f64_no_std(angle);
                x[p] = emitter_x + cos_a * radius;
                y[p] = emitter_y + sin_a * radius;
                let speed_abs = cfg.flow_velocity.abs() * 0.25;
                vx[p] = tangent_x * cfg.flow_velocity + cos_a * speed_abs;
                vy[p] = tangent_y * cfg.flow_velocity + sin_a * speed_abs;
            }
            PhysicsParticleMode::SpringNet => {
                match cfg.spring_topology {
                    PhysicsSpringTopology::Chain => {
                        let centered = (p as f64) - (n_f - 1.0) * 0.5;
                        x[p] = emitter_x + normal_x * centered * cfg.spring_rest_length;
                        y[p] = emitter_y + normal_y * centered * cfg.spring_rest_length;
                    }
                    PhysicsSpringTopology::Radial if p == 0 => {
                        x[p] = emitter_x;
                        y[p] = emitter_y;
                    }
                    _ => {
                        let is_rad = cfg.spring_topology == PhysicsSpringTopology::Radial;
                        let denom = if is_rad { (n.saturating_sub(1)).max(1) as f64 } else { n_f };
                        let ring_idx = if is_rad { (p - 1) as f64 } else { p as f64 };
                        let (sin_a, cos_a) = sin_cos_f64_no_std(TAU * ring_idx / denom);
                        x[p] = emitter_x + cos_a * cfg.spring_initial_radius;
                        y[p] = emitter_y + sin_a * cfg.spring_initial_radius;
                    }
                }
                let (jv_x, jv_y) = deterministic_signed_pair(h_spawn, p_u, 0xc2b2_ae3d, 6, 7);
                vx[p] = tangent_x * jv_x * 0.01;
                vy[p] = tangent_y * jv_y * 0.01;
            }
        }
    }

    if cfg.mode == PhysicsParticleMode::SpringNet {
        for (edge_idx, slot) in rest_lengths.iter_mut().enumerate() {
            let jv = deterministic_unit_from_spawn(h_spawn, edge_idx as u32, 0, 20) * 2.0 - 1.0;
            *slot = cfg.spring_rest_length * (1.0 + cfg.spring_rest_length_jitter * jv);
        }
    }
}

/// 다중 스폰·스텝 물리 파티클 배치를 실행하고 `(written_points, final_global_chaos_x, final_global_chaos_y)`를 반환한다.
#[allow(clippy::too_many_arguments)]
pub fn simulate_physics_particle_batch(
    cfg: &PhysicsParticleConfig,
    stations: &[f32],
    flow_field: Option<&PhysicsFlowField<'_>>,
    external_state: Option<&mut [f64]>,
    out_points_f32: &mut [f32],
    mut out_connectors_f32: Option<&mut [f32]>,
) -> Result<(usize, f64, f64), WorkflowKernelError> {
    validate_config(cfg, flow_field)?;
    let n = cfg.particle_count as usize;
    let spawn_count = cfg.spawn_count as usize;
    let step_count = cfg.step_count as usize;
    if n == 0 || spawn_count == 0 || step_count == 0 {
        return Ok((0, cfg.init_global_chaos_x, cfg.init_global_chaos_y));
    }
    let state_len = n * PHYSICS_STATE_LANE_COUNT;
    let req_stations = spawn_count
        .checked_mul(PHYSICS_STATION_STRIDE)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    if stations.len() < req_stations {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    let total_points = spawn_count
        .checked_mul(step_count)
        .and_then(|v| v.checked_mul(n))
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    let req_out_f32 = total_points
        .checked_mul(PHYSICS_POINT_OUTPUT_F32_STRIDE)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    if out_points_f32.len() < req_out_f32 {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    let edge_count = if cfg.mode == PhysicsParticleMode::SpringNet {
        spring_edge_count(cfg.spring_topology, n)
    } else {
        0
    };
    if cfg.emit_connectors && cfg.mode == PhysicsParticleMode::SpringNet && edge_count > 0 {
        let req_conn = spawn_count
            .checked_mul(step_count)
            .and_then(|v| v.checked_mul(edge_count))
            .and_then(|v| v.checked_mul(PHYSICS_CONNECTOR_F32_STRIDE))
            .ok_or(WorkflowKernelError::InvalidDimensions)?;
        if out_connectors_f32.as_deref().is_none_or(|buf| buf.len() < req_conn) {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
    }
    if let Some(ref ext) = external_state {
        if ext.len() < state_len {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
    } else if !cfg.init_spawn_state {
        return Err(WorkflowKernelError::InvalidParameter);
    }

    let (dir_sin, dir_cos) = sin_cos_f64_no_std(cfg.force_direction_radians);
    let (orb_sin, orb_cos) = sin_cos_f64_no_std(cfg.orbital_spin * cfg.fixed_time_step_seconds);
    let use_shared_damp = cfg.init_spawn_state && cfg.damping_jitter == 0.0;
    let shared_damping_factor = exp_f64_no_std(-cfg.damping.max(0.0) * cfg.fixed_time_step_seconds);
    let dt = cfg.fixed_time_step_seconds;
    let smoothing = cfg.chaos_smoothing;
    let one_minus_smooth = 1.0 - smoothing;
    let max_coord = cfg.max_coordinate_magnitude;
    let seed = cfg.seed;

    let (pos_buf, dep_rest) = out_points_f32.split_at_mut(total_points * 2);
    let (rad_buf, dep_rest) = dep_rest.split_at_mut(total_points);
    let (alpha_buf, dep_rest) = dep_rest.split_at_mut(total_points);
    let (weight_buf, dep_rest) = dep_rest.split_at_mut(total_points);
    let glow_buf = &mut dep_rest[..total_points];

    let flow_pre = flow_field.map(|f| {
        let w = f.width as usize;
        let h = f.height as usize;
        (f.heights, w, h, f64::from(f.width - 1), f64::from(f.height - 1), f.origin_x, f.origin_y, 1.0 / f.cell_size)
    });

    with_workflow_scratch_result(|pool| {
        let scratch_len = n * 2 + edge_count + if external_state.is_none() { state_len } else { 0 };
        pool.stroke_f64.clear();
        if pool.stroke_f64.capacity() < scratch_len {
            pool.stroke_f64
                .try_reserve(scratch_len - pool.stroke_f64.capacity())
                .map_err(|_| WorkflowKernelError::AllocationFailed)?;
        }
        pool.stroke_f64.resize(scratch_len, 0.0);
        let (acc_x, rem) = pool.stroke_f64.split_at_mut(n);
        let (acc_y, rem) = rem.split_at_mut(n);
        let (rest_lengths, internal_state) = rem.split_at_mut(edge_count);
        let state: &mut [f64] = match external_state {
            Some(ext) => &mut ext[..state_len],
            None => &mut internal_state[..state_len],
        };

        let mut g_cx = cfg.init_global_chaos_x;
        let mut g_cy = cfg.init_global_chaos_y;

        for local_spawn in 0..spawn_count {
            let spawn = cfg
                .spawn_start
                .checked_add(local_spawn as u32)
                .ok_or(WorkflowKernelError::InvalidDimensions)?;
            let station = &stations
                [local_spawn * PHYSICS_STATION_STRIDE..(local_spawn + 1) * PHYSICS_STATION_STRIDE];
            let h_spawn = prng_spawn_hash(seed, spawn);
            if cfg.init_spawn_state {
                initialize_spawn_state(cfg, station, spawn, state, rest_lengths);
                g_cx = 0.0;
                g_cy = 0.0;
            } else if cfg.mode == PhysicsParticleMode::SpringNet {
                for (edge_idx, slot) in rest_lengths.iter_mut().enumerate() {
                    let jv = deterministic_unit_from_spawn(h_spawn, edge_idx as u32, 0, 20) * 2.0 - 1.0;
                    *slot = cfg.spring_rest_length * (1.0 + cfg.spring_rest_length_jitter * jv);
                }
            }

            let emitter_x = f64::from(station[0]);
            let emitter_y = f64::from(station[1]);
            let force_expr = expression_value(cfg.force_expr, station);
            let chaos_expr = expression_value(cfg.chaos_expr, station);
            let base_ax = dir_cos * cfg.directional_force * force_expr;
            let base_ay = dir_sin * cfg.directional_force * force_expr;
            let rad_f32 = f32_finite(cfg.base_radius * expression_value(cfg.radius_expr, station));
            let alpha_base = cfg.base_alpha * expression_value(cfg.alpha_expr, station);
            let weight_val = f32_finite((cfg.base_weight * expression_value(cfg.weight_expr, station)).max(0.0));
            let glow_base = cfg.base_glow * expression_value(cfg.glow_expr, station);

            let (x, s_rest) = state.split_at_mut(n);
            let (y, s_rest) = s_rest.split_at_mut(n);
            let (vx, s_rest) = s_rest.split_at_mut(n);
            let (vy, s_rest) = s_rest.split_at_mut(n);
            let (damp, s_rest) = s_rest.split_at_mut(n);
            let (chaos_x, chaos_y) = s_rest.split_at_mut(n);

            for local_step in 0..step_count {
                let step = cfg.step_start + (local_step as u32);
                let step_term = step.wrapping_add(1).wrapping_mul(0xc2b2_ae3d);
                let (gc_sx, gc_sy) = deterministic_signed_pair(h_spawn, 0, step_term, 21, 22);
                g_cx = g_cx * smoothing + gc_sx * one_minus_smooth;
                g_cy = g_cy * smoothing + gc_sy * one_minus_smooth;

                for p in 0..n {
                    let (lc_sx, lc_sy) = deterministic_signed_pair(h_spawn, p as u32, step_term, 23, 24);
                    chaos_x[p] = chaos_x[p] * smoothing + lc_sx * one_minus_smooth;
                    chaos_y[p] = chaos_y[p] * smoothing + lc_sy * one_minus_smooth;
                    let mut ax = base_ax + (g_cx * cfg.global_chaos + chaos_x[p] * cfg.local_chaos) * chaos_expr;
                    let mut ay = base_ay + (g_cy * cfg.global_chaos + chaos_y[p] * cfg.local_chaos) * chaos_expr;

                    match cfg.mode {
                        PhysicsParticleMode::Orbital => {
                            let rx = x[p] - emitter_x;
                            let ry = y[p] - emitter_y;
                            let len = hypot_f64_no_std(rx, ry).max(PHYSICS_FLOAT_EPSILON);
                            ax += (rx / len) * cfg.orbital_acceleration;
                            ay += (ry / len) * cfg.orbital_acceleration;
                            let (pvx, pvy) = (vx[p], vy[p]);
                            vx[p] = pvx * orb_cos - pvy * orb_sin;
                            vy[p] = pvx * orb_sin + pvy * orb_cos;
                        }
                        PhysicsParticleMode::Flow => {
                            let (gx, gy, h) = if let Some((hs, w, hh, mx, my, ox, oy, ic)) = flow_pre {
                                let gxc = (x[p] - ox) * ic;
                                let gyc = (y[p] - oy) * ic;
                                let l = sample_flow_grid(hs, w, hh, mx, my, gxc - 0.5, gyc);
                                let r = sample_flow_grid(hs, w, hh, mx, my, gxc + 0.5, gyc);
                                let t = sample_flow_grid(hs, w, hh, mx, my, gxc, gyc - 0.5);
                                let b = sample_flow_grid(hs, w, hh, mx, my, gxc, gyc + 0.5);
                                let c = sample_flow_grid(hs, w, hh, mx, my, gxc, gyc);
                                ((r - l) * ic, (b - t) * ic, c)
                            } else {
                                (0.0, 0.0, 0.0)
                            };
                            let scale = 1.0 + h.abs() * 0.01;
                            ax += (gx * cfg.flow_height_gain - gy * cfg.flow_tangent_gain) * scale;
                            ay += (gy * cfg.flow_height_gain + gx * cfg.flow_tangent_gain) * scale;
                        }
                        PhysicsParticleMode::SpringNet => {}
                    }
                    acc_x[p] = ax;
                    acc_y[p] = ay;
                }

                if cfg.mode == PhysicsParticleMode::SpringNet {
                    let mut apply_edge = |l: usize, r: usize, rest_len: f64| {
                        let dx = x[r] - x[l];
                        let dy = y[r] - y[l];
                        let len = hypot_f64_no_std(dx, dy).max(PHYSICS_FLOAT_EPSILON);
                        let (dir_x, dir_y) = (dx / len, dy / len);
                        let rel_v = (vx[r] - vx[l]) * dir_x + (vy[r] - vy[l]) * dir_y;
                        let mag = cfg.spring_stiffness * (len - rest_len) + cfg.spring_damping * rel_v;
                        let (fx, fy) = (dir_x * mag, dir_y * mag);
                        acc_x[l] += fx;
                        acc_y[l] += fy;
                        acc_x[r] -= fx;
                        acc_y[r] -= fy;
                    };
                    match cfg.spring_topology {
                        PhysicsSpringTopology::Radial => {
                            for (e, &rl) in rest_lengths.iter().enumerate() {
                                apply_edge(0, e + 1, rl);
                            }
                        }
                        PhysicsSpringTopology::Chain => {
                            for (e, &rl) in rest_lengths.iter().enumerate() {
                                apply_edge(e, e + 1, rl);
                            }
                        }
                        PhysicsSpringTopology::Ring => {
                            for (e, &rl) in rest_lengths.iter().enumerate() {
                                apply_edge(e, if e + 1 == n { 0 } else { e + 1 }, rl);
                            }
                        }
                    }
                    let anchor_k = cfg.spring_stiffness * 0.05;
                    for p in 0..n {
                        acc_x[p] += (emitter_x - x[p]) * anchor_k;
                        acc_y[p] += (emitter_y - y[p]) * anchor_k;
                    }
                }

                let base_pt = (local_spawn * step_count + local_step) * n;
                let anchor_first = cfg.mode == PhysicsParticleMode::SpringNet
                    && matches!(
                        cfg.spring_topology,
                        PhysicsSpringTopology::Radial | PhysicsSpringTopology::Chain
                    );
                for p in 0..n {
                    let (px, py) = if anchor_first && p == 0 {
                        x[0] = emitter_x;
                        y[0] = emitter_y;
                        vx[0] = 0.0;
                        vy[0] = 0.0;
                        (emitter_x, emitter_y)
                    } else {
                        let df = if use_shared_damp {
                            shared_damping_factor
                        } else {
                            exp_f64_no_std(-damp[p] * dt)
                        };
                        let (nx, ny, nvx, nvy) =
                            integrate_particle_xy_dispatch(x[p], y[p], vx[p], vy[p], acc_x[p], acc_y[p], dt, df);
                        x[p] = nx;
                        y[p] = ny;
                        vx[p] = nvx;
                        vy[p] = nvy;
                        (nx, ny)
                    };
                    if !px.is_finite() || !py.is_finite() || px.abs() > max_coord || py.abs() > max_coord {
                        return Err(WorkflowKernelError::InvalidParameter);
                    }
                    let pos_off = (base_pt + p) * 2;
                    pos_buf[pos_off] = f32_finite(px);
                    pos_buf[pos_off + 1] = f32_finite(py);
                }

                let life = if cfg.mode == PhysicsParticleMode::Flow {
                    1.0 - (step as f64) / (cfg.steps_per_spawn as f64)
                } else {
                    1.0
                };
                let alpha_f32 = f32_finite(clamp01(alpha_base * life));
                let glow_f32 = f32_finite((glow_base * life).max(0.0));
                let slice_end = base_pt + n;
                fill_f32_splat_dispatch(&mut rad_buf[base_pt..slice_end], rad_f32);
                fill_f32_splat_dispatch(&mut alpha_buf[base_pt..slice_end], alpha_f32);
                fill_f32_splat_dispatch(&mut weight_buf[base_pt..slice_end], weight_val);
                fill_f32_splat_dispatch(&mut glow_buf[base_pt..slice_end], glow_f32);

                if cfg.emit_connectors && cfg.mode == PhysicsParticleMode::SpringNet && edge_count > 0 {
                    if let Some(conn) = out_connectors_f32.as_deref_mut() {
                        let c_base = (local_spawn * step_count + local_step) * edge_count * 4;
                        for edge_idx in 0..edge_count {
                            let (l, r) = spring_edge_endpoints(cfg.spring_topology, n, edge_idx);
                            let off = c_base + edge_idx * 4;
                            conn[off] = f32_finite(x[l]);
                            conn[off + 1] = f32_finite(y[l]);
                            conn[off + 2] = f32_finite(x[r]);
                            conn[off + 3] = f32_finite(y[r]);
                        }
                    }
                }
            }
        }

        Ok((total_points, g_cx, g_cy))
    })
}
