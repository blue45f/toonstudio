//! VRM 스프링본(`three-vrm 3.5.3` 결정론 Verlet 적분) 다중 스텝 일괄 정착 및
//! WASM SIMD128(`f32x4`) / 호스트 스칼라 동등 희소 모프 타깃 델타 누적 커널.
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use crate::scalar_clamp_sort::clamp_f64;
use crate::simd_math::{
    add_scaled_f32_simd, quat_from_unit_vectors_f64, quat_mul_f64, quat_rotate_f64, vec3_len_4_f32,
    vec3_len_f64, vec3_normalize_f64,
};
use crate::{floor_f64, Scene3dKernelError};

/// 0 나눗셈 방지 임계값 (`studio-vrm-springbone-core.ts` 일치).
pub const SPRING_ZERO_EPSILON: f64 = 1e-12;

/// 체인 메타 stride (`[joint_offset, joint_count]`).
pub const SPRING_CHAIN_META_STRIDE: usize = 2;
/// 체인 루트 변환 stride (`[origin_x, origin_y, origin_z, rot_x, rot_y, rot_z, rot_w]`).
pub const SPRING_CHAIN_ROOT_STRIDE: usize = 7;
/// 조인트 파라미터 stride (`[rest_dx, rest_dy, rest_dz, length, stiffness, drag, grav_power, grav_dx, grav_dy, grav_dz, hit_radius]`).
pub const SPRING_JOINT_PARAM_STRIDE: usize = 11;
/// 조인트 상태 stride (`[cur_x, cur_y, cur_z, prev_x, prev_y, prev_z]`).
pub const SPRING_JOINT_STATE_STRIDE: usize = 6;
/// 콜라이더 stride (`[kind(0=sphere,1=capsule), ax, ay, az, bx, by, bz, radius, inside(0|1)]`).
pub const SPRING_COLLIDER_STRIDE: usize = 9;

/// VRM 스프링본 정착 파라미터.
#[derive(Debug, Clone, Copy)]
pub struct SpringBoneSettleConfig {
    pub dt: f64,
    pub settle_eps: f64,
    pub max_steps: u32,
    pub start_step_index: u32,
    pub collision_iterations: u32,
    pub wind_dir: [f64; 3],
    pub wind_strength: f64,
    pub wind_turbulence: f64,
    pub wind_seed: i32,
    pub wind_phase: f64,
    pub wind_phase_step: f64,
}

/// VRM 스프링본 정착 결과 요약.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpringBoneSettleSummary {
    pub steps_executed: u32,
    pub max_delta: f32,
    pub settled: bool,
}

#[inline]
fn quat_from_unit_vectors(from: [f64; 3], to: [f64; 3]) -> [f64; 4] {
    quat_from_unit_vectors_f64(from, to, [0.0, 1.0, 0.0])
}

/// 32비트 결정론 해시 (`studio-vrm-springbone-core.ts::springHash01` 비트 일치).
#[inline]
fn spring_hash01(seed: i32, index: i32) -> f64 {
    let mut h = (seed.wrapping_mul(0x27d4_eb2d_u32 as i32)
        ^ index.wrapping_mul(0x9e37_79b1_u32 as i32)) as u32;
    h ^= h >> 16;
    h = h.wrapping_mul(0x21f0_aaad);
    h ^= h >> 15;
    h = h.wrapping_mul(0x735a_2d97);
    h ^= h >> 15;
    f64::from(h) / 4_294_967_296.0
}

#[inline]
fn spring_value_noise(seed: i32, t: f64) -> f64 {
    let safe_t = if t.is_finite() { t } else { 0.0 };
    let fi = floor_f64(safe_t);
    let i = fi as i32;
    let f = safe_t - fi;
    let s = f * f * (3.0 - 2.0 * f);
    let a = spring_hash01(seed, i);
    let b = spring_hash01(seed, i.wrapping_add(1));
    a + (b - a) * s
}

#[inline]
fn wind_at(
    config: &SpringBoneSettleConfig,
    step_index: u32,
    chain_idx: usize,
    joint_idx: usize,
) -> [f64; 3] {
    if !config.wind_strength.is_finite() || config.wind_strength <= 0.0 {
        return [0.0; 3];
    }
    let dir = vec3_normalize_f64(config.wind_dir, [1.0, 0.0, 0.0]);
    let turb = clamp_f64(config.wind_turbulence, 0.0, 1.0);
    if turb == 0.0 {
        return [
            dir[0] * config.wind_strength,
            dir[1] * config.wind_strength,
            dir[2] * config.wind_strength,
        ];
    }
    let t = config.wind_phase
        + f64::from(step_index) * config.wind_phase_step
        + (chain_idx as f64) * 0.61
        + (joint_idx as f64) * 0.37;
    let s =
        config.wind_strength * (1.0 + turb * (spring_value_noise(config.wind_seed, t) * 2.0 - 1.0));
    [dir[0] * s, dir[1] * s, dir[2] * s]
}

#[inline]
fn constrain_tail_length(head: [f64; 3], length: f64, tail: &mut [f64; 3], fallback_dir: [f64; 3]) {
    let dx = tail[0] - head[0];
    let dy = tail[1] - head[1];
    let dz = tail[2] - head[2];
    let len = vec3_len_f64([dx, dy, dz]);
    if len > SPRING_ZERO_EPSILON {
        let s = length / len;
        tail[0] = head[0] + dx * s;
        tail[1] = head[1] + dy * s;
        tail[2] = head[2] + dz * s;
    } else {
        tail[0] = head[0] + fallback_dir[0] * length;
        tail[1] = head[1] + fallback_dir[1] * length;
        tail[2] = head[2] + fallback_dir[2] * length;
    }
}

#[inline]
fn evaluate_collider(collider: &[f32], tail: [f64; 3], hit_radius: f64) -> (f64, [f64; 3]) {
    let is_capsule = collider[0] >= 0.5;
    let ax = f64::from(collider[1]);
    let ay = f64::from(collider[2]);
    let az = f64::from(collider[3]);
    let radius = f64::from(collider[7]).max(0.0);
    let inside = collider[8] >= 0.5;

    let mut ox = tail[0] - ax;
    let mut oy = tail[1] - ay;
    let mut oz = tail[2] - az;

    if is_capsule {
        let abx = f64::from(collider[4]) - ax;
        let aby = f64::from(collider[5]) - ay;
        let abz = f64::from(collider[6]) - az;
        let len_sq = abx * abx + aby * aby + abz * abz;
        let dot = abx * ox + aby * oy + abz * oz;
        if dot > 0.0 {
            if len_sq <= dot {
                ox -= abx;
                oy -= aby;
                oz -= abz;
            } else {
                let t = dot / len_sq;
                ox -= abx * t;
                oy -= aby * t;
                oz -= abz * t;
            }
        }
    }

    let len = vec3_len_f64([ox, oy, oz]);
    let distance = if inside {
        radius - hit_radius - len
    } else {
        len - hit_radius - radius
    };
    let mut normal = if len > SPRING_ZERO_EPSILON {
        let inv = 1.0 / len;
        [ox * inv, oy * inv, oz * inv]
    } else {
        [0.0, 1.0, 0.0]
    };
    if inside {
        normal[0] = -normal[0];
        normal[1] = -normal[1];
        normal[2] = -normal[2];
    }
    (distance, normal)
}

#[inline]
fn resolve_tail_constraints(
    head: [f64; 3],
    length: f64,
    tail: &mut [f64; 3],
    colliders: &[f32],
    hit_radius: f64,
    iterations: u32,
    fallback_dir: [f64; 3],
) {
    constrain_tail_length(head, length, tail, fallback_dir);
    if colliders.is_empty() {
        return;
    }
    let passes = iterations.max(1);
    let cols = colliders.as_chunks::<SPRING_COLLIDER_STRIDE>().0;
    let col_blocks = cols.len() / 4;
    let hit_r_f32 = hit_radius as f32;
    for _ in 0..passes {
        let mut penetrated = false;
        // 4-콜라이더 f32x4 광역 구 거리 판정 후 근접 후보만 정밀 f64 해석
        for blk in 0..col_blocks {
            let base = blk * 4;
            let (tx, ty, tz) = (tail[0] as f32, tail[1] as f32, tail[2] as f32);
            let mut dx = [0.0f32; 4];
            let mut dy = [0.0f32; 4];
            let mut dz = [0.0f32; 4];
            let mut fast_sphere = [false; 4];
            let mut thresh = [0.0f32; 4];
            for lane in 0..4 {
                let c = &cols[base + lane];
                dx[lane] = tx - c[1];
                dy[lane] = ty - c[2];
                dz[lane] = tz - c[3];
                fast_sphere[lane] = c[0] < 0.5 && c[8] < 0.5;
                thresh[lane] = c[7].max(0.0) + hit_r_f32 + 1e-3;
            }
            let dists = vec3_len_4_f32(dx, dy, dz);
            for lane in 0..4 {
                if fast_sphere[lane] && dists[lane] > thresh[lane] {
                    continue;
                }
                let (dist, normal) = evaluate_collider(&cols[base + lane], *tail, hit_radius);
                if dist < 0.0 {
                    let push = -dist;
                    tail[0] += normal[0] * push;
                    tail[1] += normal[1] * push;
                    tail[2] += normal[2] * push;
                    penetrated = true;
                }
            }
        }
        for col in &cols[(col_blocks * 4)..] {
            let (dist, normal) = evaluate_collider(col, *tail, hit_radius);
            if dist < 0.0 {
                let push = -dist;
                tail[0] += normal[0] * push;
                tail[1] += normal[1] * push;
                tail[2] += normal[2] * push;
                penetrated = true;
            }
        }
        constrain_tail_length(head, length, tail, fallback_dir);
        if !penetrated {
            break;
        }
    }
}

/// `studio-vrm-springbone-core.ts` (`three-vrm 3.5.3` Verlet) 적분식을
/// 다중 스텝 일괄 실행하고 `settle_eps` 수렴 시 조기 종료한다.
pub fn settle_vrm_springbone_chains_f32(
    chain_meta: &[u32],
    chain_roots: &[f32],
    joint_params: &[f32],
    joint_state: &mut [f32],
    colliders: &[f32],
    config: &SpringBoneSettleConfig,
    mut out_world_quats: Option<&mut [f32]>,
) -> Result<SpringBoneSettleSummary, Scene3dKernelError> {
    if !chain_meta.len().is_multiple_of(SPRING_CHAIN_META_STRIDE)
        || !chain_roots.len().is_multiple_of(SPRING_CHAIN_ROOT_STRIDE)
        || !joint_params.len().is_multiple_of(SPRING_JOINT_PARAM_STRIDE)
        || !joint_state.len().is_multiple_of(SPRING_JOINT_STATE_STRIDE)
        || !colliders.len().is_multiple_of(SPRING_COLLIDER_STRIDE)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let chain_count = chain_meta.len() / SPRING_CHAIN_META_STRIDE;
    if chain_roots.len() / SPRING_CHAIN_ROOT_STRIDE != chain_count {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let total_joints = joint_params.len() / SPRING_JOINT_PARAM_STRIDE;
    if joint_state.len() / SPRING_JOINT_STATE_STRIDE != total_joints {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(ref quats) = out_world_quats {
        if quats.len() != total_joints * 4 {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    }
    if !config.dt.is_finite() || config.dt <= 0.0 || !config.settle_eps.is_finite() {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    for ci in 0..chain_count {
        let j_off = chain_meta[ci * 2] as usize;
        let j_cnt = chain_meta[ci * 2 + 1] as usize;
        if j_off
            .checked_add(j_cnt)
            .is_none_or(|end| end > total_joints)
        {
            return Err(Scene3dKernelError::OutOfBounds);
        }
    }

    if config.max_steps == 0 {
        return Ok(SpringBoneSettleSummary {
            steps_executed: 0,
            max_delta: 0.0,
            settled: true,
        });
    }

    let dt = config.dt;
    let mut steps_executed = 0u32;
    let mut last_max_delta = 0.0_f64;

    for step in 0..config.max_steps {
        let step_index = config.start_step_index.wrapping_add(step);
        let mut max_delta = 0.0_f64;

        for ci in 0..chain_count {
            let j_off = chain_meta[ci * 2] as usize;
            let j_cnt = chain_meta[ci * 2 + 1] as usize;
            let r_off = ci * SPRING_CHAIN_ROOT_STRIDE;
            let mut head = [
                f64::from(chain_roots[r_off]),
                f64::from(chain_roots[r_off + 1]),
                f64::from(chain_roots[r_off + 2]),
            ];
            let mut accum = [
                f64::from(chain_roots[r_off + 3]),
                f64::from(chain_roots[r_off + 4]),
                f64::from(chain_roots[r_off + 5]),
                f64::from(chain_roots[r_off + 6]),
            ];

            for ji in 0..j_cnt {
                let g_idx = j_off + ji;
                let p_off = g_idx * SPRING_JOINT_PARAM_STRIDE;
                let s_off = g_idx * SPRING_JOINT_STATE_STRIDE;

                let rest_dir = vec3_normalize_f64(
                    [
                        f64::from(joint_params[p_off]),
                        f64::from(joint_params[p_off + 1]),
                        f64::from(joint_params[p_off + 2]),
                    ],
                    [0.0, -1.0, 0.0],
                );
                let length = f64::from(joint_params[p_off + 3]).max(0.0);
                let stiffness = f64::from(joint_params[p_off + 4]);
                let drag = clamp_f64(f64::from(joint_params[p_off + 5]), 0.0, 1.0);
                let grav_power = f64::from(joint_params[p_off + 6]);
                let grav_dir = vec3_normalize_f64(
                    [
                        f64::from(joint_params[p_off + 7]),
                        f64::from(joint_params[p_off + 8]),
                        f64::from(joint_params[p_off + 9]),
                    ],
                    [0.0, -1.0, 0.0],
                );
                let hit_radius = f64::from(joint_params[p_off + 10]).max(0.0);

                let rest_world =
                    vec3_normalize_f64(quat_rotate_f64(accum, rest_dir), [0.0, -1.0, 0.0]);
                let cur = [
                    f64::from(joint_state[s_off]),
                    f64::from(joint_state[s_off + 1]),
                    f64::from(joint_state[s_off + 2]),
                ];
                let prev = [
                    f64::from(joint_state[s_off + 3]),
                    f64::from(joint_state[s_off + 4]),
                    f64::from(joint_state[s_off + 5]),
                ];

                let inertia = 1.0 - drag;
                let stiff_dt = stiffness * dt;
                let grav_dt = grav_power * dt;
                let wind = wind_at(config, step_index, ci, ji);

                let mut next = [
                    cur[0]
                        + (cur[0] - prev[0]) * inertia
                        + rest_world[0] * stiff_dt
                        + grav_dir[0] * grav_dt
                        + wind[0] * dt,
                    cur[1]
                        + (cur[1] - prev[1]) * inertia
                        + rest_world[1] * stiff_dt
                        + grav_dir[1] * grav_dt
                        + wind[1] * dt,
                    cur[2]
                        + (cur[2] - prev[2]) * inertia
                        + rest_world[2] * stiff_dt
                        + grav_dir[2] * grav_dt
                        + wind[2] * dt,
                ];

                resolve_tail_constraints(
                    head,
                    length,
                    &mut next,
                    colliders,
                    hit_radius,
                    config.collision_iterations,
                    rest_world,
                );

                let delta = vec3_len_f64([next[0] - cur[0], next[1] - cur[1], next[2] - cur[2]]);
                if delta > max_delta {
                    max_delta = delta;
                }

                joint_state[s_off] = next[0] as f32;
                joint_state[s_off + 1] = next[1] as f32;
                joint_state[s_off + 2] = next[2] as f32;
                joint_state[s_off + 3] = cur[0] as f32;
                joint_state[s_off + 4] = cur[1] as f32;
                joint_state[s_off + 5] = cur[2] as f32;

                let actual_dir = vec3_normalize_f64(
                    [next[0] - head[0], next[1] - head[1], next[2] - head[2]],
                    rest_world,
                );
                let delta_q = quat_from_unit_vectors(rest_world, actual_dir);
                accum = quat_mul_f64(delta_q, accum);

                if let Some(quats) = out_world_quats.as_deref_mut() {
                    let q_off = g_idx * 4;
                    quats[q_off] = accum[0] as f32;
                    quats[q_off + 1] = accum[1] as f32;
                    quats[q_off + 2] = accum[2] as f32;
                    quats[q_off + 3] = accum[3] as f32;
                }
                head = next;
            }
        }

        steps_executed += 1;
        last_max_delta = max_delta;
        if config.settle_eps > 0.0 && max_delta <= config.settle_eps {
            return Ok(SpringBoneSettleSummary {
                steps_executed,
                max_delta: last_max_delta as f32,
                settled: true,
            });
        }
    }

    Ok(SpringBoneSettleSummary {
        steps_executed,
        max_delta: last_max_delta as f32,
        settled: config.settle_eps > 0.0 && last_max_delta <= config.settle_eps,
    })
}

/// 활성 가중치(`|w| > weight_eps`, 기본 `1e-5`) 모프 타깃 델타만 WASM SIMD128 `f32x4` / 호스트 스칼라
/// 동등 경로로 누적한다. 반환값은 실제 적용된 활성 타깃 수.
pub fn accumulate_sparse_morph_targets_simd(
    base_positions: &[f32],
    target_deltas: &[f32],
    weights: &[f32],
    weight_eps: f32,
    out_positions: &mut [f32],
) -> Result<usize, Scene3dKernelError> {
    let coord_count = base_positions.len();
    if out_positions.len() != coord_count {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let expected_deltas = coord_count
        .checked_mul(weights.len())
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if target_deltas.len() != expected_deltas {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !weight_eps.is_finite() || weight_eps < 0.0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    crate::scalar_clamp_sort::copy_slice_prefix(out_positions, base_positions);
    let mut active_targets = 0usize;

    for (t, &w) in weights.iter().enumerate() {
        if !w.is_finite() || w.abs() <= weight_eps {
            continue;
        }
        let start = t * coord_count;
        let delta_slice = &target_deltas[start..start + coord_count];
        add_scaled_f32_simd(out_positions, delta_slice, w);
        active_targets += 1;
    }

    Ok(active_targets)
}
