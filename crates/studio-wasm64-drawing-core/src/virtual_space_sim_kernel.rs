//! Virtual Studio 2D/3D 물리, 공간 해시 음향 차폐, NPC 군중 조향, 다중 캐릭터 3D 배치 커널.
//!
//! WASM32/WASM64 SIMD 선형 메모리 경로와 순수 TypeScript 폴백이 동일한 수치 계약을 공유하도록
//! 결정론적 SoA 스트라이드와 고정 클램프 상수를 사용한다.

mod crowd_and_stage;
mod ring_slab_and_spatial;

pub use crowd_and_stage::{
    solve_multi_actor_stage_aabb_3d, step_npc_crowd_steering_soa, MultiActorStageSolveStats,
    NpcCrowdSteerParams,
};
pub use ring_slab_and_spatial::{
    batch_transform_and_obb_3d, interpolate_stroke_catmull_rom_2d, spatial_hash_hit_test_2d,
    FrameSlabTarget, RingSlabPool, BATCH_HALF_EXTENTS_STRIDE, BATCH_MAT4_OUT_STRIDE,
    BATCH_TRS_IN_STRIDE, RING_SLAB_CAPACITY_BYTES,
};

use crate::DrawingCoreError;

/// `office2d-physics-soa-and-fixtures.ts`의 `OFFICE2D_WASM64_BODY_STRIDE`와 동일한 바디 스트라이드.
pub const OFFICE2D_BODY_STRIDE: usize = 11;
/// 벽체 AABB 물리 슬롯 스트라이드: `[min_x, min_y, max_x, max_y, blocks_movement]`.
pub const OFFICE2D_WALL_STRIDE: usize = 5;
/// 벽체 음향 차폐 슬롯 스트라이드: `[min_x, min_y, max_x, max_y, attenuation_db]`.
pub const AUDIO_WALL_STRIDE: usize = 5;
/// 피어 입력 슬롯 스트라이드: `[x, y, room_id_i32_as_f32]`.
pub const AUDIO_PEER_IN_STRIDE: usize = 3;
/// 피어 음향 출력 스트라이드: `[dist_px, audible, in_talk_radius, gain, pan, wall_count, lowpass_hz]`.
pub const AUDIO_PEER_OUT_STRIDE: usize = 7;
/// NPC 군중 조향 SoA 스트라이드: `[x, z_or_y, vx, vz_or_vy, radius, goal_x, goal_z_or_y, yaw_rad]`.
pub const NPC_STEER_STRIDE: usize = 8;
/// NPC 조향 설정 길이: `[dt, max_speed, accel, damping, arrival_radius, sep_radius, sep_weight, avoid_weight, half_x, half_z]`.
pub const NPC_STEER_PARAM_LEN: usize = 10;
/// 2D/XZ 장애물 AABB 스트라이드: `[min_x, min_z, max_x, max_z]`.
pub const OBSTACLE_AABB_STRIDE: usize = 4;
/// 다중 캐릭터 3D 스테이지 스트라이드: `[x, y, z, hx, hy, hz, pinned, floor_y]`.
pub const STAGE_ACTOR_3D_STRIDE: usize = 8;
/// 다중 소품 3D 스테이지 스트라이드: `[x, y, z, hx, hy, hz, attached_actor_idx, pinned]`.
pub const STAGE_PROP_3D_STRIDE: usize = 8;

pub const OFFICE2D_MAX_SUBSTEP_DT: f32 = 1.0 / 60.0;
pub const OFFICE2D_MAX_STEP_DT: f32 = 0.05;
pub const OFFICE2D_STOP_SPEED_EPS: f32 = 0.75;
pub const AUDIO_DEFAULT_WALL_DB: f32 = 9.0;
pub const AUDIO_MAX_HEAR_RADIUS_PX: f32 = 10_000.0;
pub const AUDIO_MAX_HASH_SCAN_CELLS: i32 = 256;
pub const AUDIO_RAYCAST_GRAZE_EPS: f32 = 1e-6;
pub const AUDIO_AUDIBLE_GAIN_THRESHOLD: f32 = 0.015;
pub const STAGE_3D_COLLISION_PADDING_M: f32 = 0.04;

/// `office2d` 물리 스텝 파라미터.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Office2dPhysicsParams {
    pub world_width: f32,
    pub world_height: f32,
    pub dt_sec: f32,
    pub move_x: f32,
    pub move_y: f32,
    pub sprint: bool,
}

/// `office2d` 물리 스텝 요약 통계.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Office2dPhysicsStats {
    pub substeps: u32,
    pub avatar_moved_distance_px: f32,
    pub collided_wall_count: u32,
    pub pushed_prop_count: u32,
}

/// 2D 공간 음향 차폐 평가 파라미터.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpatialAudioEvalParams {
    pub listener_x: f32,
    pub listener_y: f32,
    pub listener_room_idx: i32,
    pub talk_radius_px: f32,
    pub max_hear_radius_px: f32,
    pub cell_size_px: f32,
}

#[inline]
pub(crate) fn safe_finite(value: f32, fallback: f32) -> f32 {
    if value.is_finite() {
        value
    } else {
        fallback
    }
}

#[inline]
fn normalize_wall_box(raw: &[f32]) -> (f32, f32, f32, f32) {
    let x0 = safe_finite(raw[0], 0.0);
    let y0 = safe_finite(raw[1], 0.0);
    let x1 = safe_finite(raw[2], x0);
    let y1 = safe_finite(raw[3], y0);
    (x0.min(x1), y0.min(y1), x0.max(x1), y0.max(y1))
}

#[inline]
pub(crate) fn clamp_speed(vx: &mut f32, vy: &mut f32, max_speed: f32) {
    let speed = (*vx * *vx + *vy * *vy).sqrt();
    if speed > max_speed && speed > 1e-8 {
        let scale = max_speed / speed;
        *vx *= scale;
        *vy *= scale;
    }
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn clamp_to_world_bounds(
    x: &mut f32,
    y: &mut f32,
    vx: &mut f32,
    vy: &mut f32,
    radius: f32,
    restitution: f32,
    width: f32,
    height: f32,
    bounce: bool,
) {
    let min_x = radius;
    let max_x = (width - radius).max(radius);
    let min_y = radius;
    let max_y = (height - radius).max(radius);
    let e = if bounce {
        restitution.clamp(0.0, 1.0)
    } else {
        0.0
    };

    if *x < min_x {
        *x = min_x;
        if *vx < 0.0 {
            *vx = if bounce { -*vx * e } else { 0.0 };
        }
    } else if *x > max_x {
        *x = max_x;
        if *vx > 0.0 {
            *vx = if bounce { -*vx * e } else { 0.0 };
        }
    }
    if *y < min_y {
        *y = min_y;
        if *vy < 0.0 {
            *vy = if bounce { -*vy * e } else { 0.0 };
        }
    } else if *y > max_y {
        *y = max_y;
        if *vy > 0.0 {
            *vy = if bounce { -*vy * e } else { 0.0 };
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn resolve_circle_vs_wall_aabb(
    x: &mut f32,
    y: &mut f32,
    vx: &mut f32,
    vy: &mut f32,
    radius: f32,
    restitution: f32,
    friction: f32,
    wall: &[f32],
    slide_only: bool,
    prev_x: f32,
    prev_y: f32,
) -> bool {
    if safe_finite(wall[4], 0.0) <= 0.5 {
        return false;
    }
    let (min_x, min_y, max_x, max_y) = normalize_wall_box(wall);
    let closest_x = (*x).clamp(min_x, max_x);
    let closest_y = (*y).clamp(min_y, max_y);
    let dx = *x - closest_x;
    let dy = *y - closest_y;
    let dist_sq = dx * dx + dy * dy;
    if dist_sq >= radius * radius {
        return false;
    }

    let (nx, ny, penetration) = if dist_sq > 1e-8 {
        let dist = dist_sq.sqrt();
        (dx / dist, dy / dist, radius - dist)
    } else if prev_x <= min_x {
        (-1.0, 0.0, *x - min_x + radius)
    } else if prev_x >= max_x {
        (1.0, 0.0, max_x - *x + radius)
    } else if prev_y <= min_y {
        (0.0, -1.0, *y - min_y + radius)
    } else if prev_y >= max_y {
        (0.0, 1.0, max_y - *y + radius)
    } else {
        let left_pen = *x - min_x;
        let right_pen = max_x - *x;
        let top_pen = *y - min_y;
        let bottom_pen = max_y - *y;
        let min_pen = left_pen.min(right_pen).min(top_pen).min(bottom_pen);
        if min_pen == left_pen {
            (-1.0, 0.0, left_pen + radius)
        } else if min_pen == right_pen {
            (1.0, 0.0, right_pen + radius)
        } else if min_pen == top_pen {
            (0.0, -1.0, top_pen + radius)
        } else {
            (0.0, 1.0, bottom_pen + radius)
        }
    };

    *x += nx * penetration;
    *y += ny * penetration;

    let vn = *vx * nx + *vy * ny;
    if vn < 0.0 {
        if slide_only {
            *vx -= vn * nx;
            *vy -= vn * ny;
        } else {
            let e = restitution.clamp(0.0, 1.0);
            let tx = -ny;
            let ty = nx;
            let vt = *vx * tx + *vy * ty;
            let damped_vt = vt * (1.0 - friction.clamp(0.0, 1.0) * 0.45).max(0.0);
            let bounced_vn = -vn * e;
            *vx = nx * bounced_vn + tx * damped_vt;
            *vy = ny * bounced_vn + ty * damped_vt;
        }
    }
    true
}

/// Office2D SoA 바디 버퍼(`0`번 = 아바타, `1..` = 소품)를 서브스텝 물리 적분한다.
pub fn step_office2d_physics_soa(
    bodies_soa: &mut [f32],
    body_count: usize,
    walls_soa: &[f32],
    wall_count: usize,
    params: Office2dPhysicsParams,
    collided_wall_flags: &mut [u32],
    pushed_prop_flags: &mut [u32],
) -> Result<Office2dPhysicsStats, DrawingCoreError> {
    let expected_bodies = body_count * OFFICE2D_BODY_STRIDE;
    if body_count == 0 || bodies_soa.len() < expected_bodies {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_bodies,
            actual: bodies_soa.len(),
        });
    }
    let expected_walls = wall_count * OFFICE2D_WALL_STRIDE;
    if walls_soa.len() < expected_walls {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_walls,
            actual: walls_soa.len(),
        });
    }
    if collided_wall_flags.len() < wall_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: wall_count,
            actual: collided_wall_flags.len(),
        });
    }
    let prop_count = body_count - 1;
    if pushed_prop_flags.len() < prop_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: prop_count,
            actual: pushed_prop_flags.len(),
        });
    }

    collided_wall_flags[..wall_count].fill(0);
    pushed_prop_flags[..prop_count].fill(0);

    let world_width = safe_finite(params.world_width, 960.0).max(160.0);
    let world_height = safe_finite(params.world_height, 560.0).max(160.0);

    let raw_dt = params.dt_sec;
    if !raw_dt.is_finite() || raw_dt <= 0.0 {
        return Ok(Office2dPhysicsStats {
            substeps: 0,
            avatar_moved_distance_px: 0.0,
            collided_wall_count: 0,
            pushed_prop_count: 0,
        });
    }

    let clamped_dt = raw_dt.min(OFFICE2D_MAX_STEP_DT);
    let substeps = ((clamped_dt / OFFICE2D_MAX_SUBSTEP_DT).ceil() as u32).max(1);
    let sub_dt = clamped_dt / (substeps as f32);

    let raw_mx = safe_finite(params.move_x, 0.0);
    let raw_my = safe_finite(params.move_y, 0.0);
    let in_mag = (raw_mx * raw_mx + raw_my * raw_my).sqrt();
    let (dir_x, dir_y) = if in_mag > 1e-6 {
        (raw_mx / in_mag.max(1.0), raw_my / in_mag.max(1.0))
    } else {
        (0.0, 0.0)
    };

    {
        let r = safe_finite(bodies_soa[4], 15.0).max(4.0);
        bodies_soa[4] = r;
        bodies_soa[5] = safe_finite(bodies_soa[5], 2.0).max(0.05);
        bodies_soa[8] = 1.0 / bodies_soa[5];
        let mut x = safe_finite(bodies_soa[0], world_width * 0.5);
        let mut y = safe_finite(bodies_soa[1], world_height * 0.5);
        let mut vx = safe_finite(bodies_soa[2], 0.0);
        let mut vy = safe_finite(bodies_soa[3], 0.0);
        clamp_to_world_bounds(
            &mut x,
            &mut y,
            &mut vx,
            &mut vy,
            r,
            0.0,
            world_width,
            world_height,
            false,
        );
        bodies_soa[0] = x;
        bodies_soa[1] = y;
        bodies_soa[2] = vx;
        bodies_soa[3] = vy;
    }

    for i in 1..body_count {
        let b = i * OFFICE2D_BODY_STRIDE;
        let r = safe_finite(bodies_soa[b + 4], 12.0).max(4.0);
        let m = safe_finite(bodies_soa[b + 5], 1.0).max(0.05);
        bodies_soa[b + 4] = r;
        bodies_soa[b + 5] = m;
        bodies_soa[b + 6] = safe_finite(bodies_soa[b + 6], 0.4).clamp(0.0, 1.0);
        bodies_soa[b + 7] = safe_finite(bodies_soa[b + 7], 0.3).clamp(0.0, 1.0);
        bodies_soa[b + 8] = 1.0 / m;
        bodies_soa[b + 10] = safe_finite(bodies_soa[b + 10], 2.5).max(0.2);
        let mut x = safe_finite(bodies_soa[b], world_width * 0.5);
        let mut y = safe_finite(bodies_soa[b + 1], world_height * 0.5);
        let mut vx = safe_finite(bodies_soa[b + 2], 0.0);
        let mut vy = safe_finite(bodies_soa[b + 3], 0.0);
        clamp_to_world_bounds(
            &mut x,
            &mut y,
            &mut vx,
            &mut vy,
            r,
            bodies_soa[b + 6],
            world_width,
            world_height,
            false,
        );
        bodies_soa[b] = x;
        bodies_soa[b + 1] = y;
        bodies_soa[b + 2] = vx;
        bodies_soa[b + 3] = vy;
    }

    let start_ax = bodies_soa[0];
    let start_ay = bodies_soa[1];
    let base_max_speed = safe_finite(bodies_soa[10], 235.0).max(20.0);
    let target_speed = base_max_speed * if params.sprint { 1.45 } else { 1.0 };

    for _step in 0..substeps {
        let prev_ax = bodies_soa[0];
        let prev_ay = bodies_soa[1];
        let blend = 1.0 - (-18.0 * sub_dt).exp();

        let mut ax = bodies_soa[0];
        let mut ay = bodies_soa[1];
        let mut avx = bodies_soa[2] + (dir_x * target_speed - bodies_soa[2]) * blend;
        let mut avy = bodies_soa[3] + (dir_y * target_speed - bodies_soa[3]) * blend;
        let ar = bodies_soa[4];
        let amass = bodies_soa[5];

        if in_mag <= 1e-6 && (avx * avx + avy * avy).sqrt() < OFFICE2D_STOP_SPEED_EPS {
            avx = 0.0;
            avy = 0.0;
        }
        clamp_speed(&mut avx, &mut avy, (ar * 0.5) / sub_dt);
        ax += avx * sub_dt;
        ay += avy * sub_dt;

        for w in 0..wall_count {
            let wall = &walls_soa[w * OFFICE2D_WALL_STRIDE..(w + 1) * OFFICE2D_WALL_STRIDE];
            if resolve_circle_vs_wall_aabb(
                &mut ax, &mut ay, &mut avx, &mut avy, ar, 0.0, 0.15, wall, true, prev_ax, prev_ay,
            ) {
                collided_wall_flags[w] = 1;
            }
        }
        clamp_to_world_bounds(
            &mut ax,
            &mut ay,
            &mut avx,
            &mut avy,
            ar,
            0.0,
            world_width,
            world_height,
            false,
        );

        for (p, pushed_flag) in pushed_prop_flags[..prop_count].iter_mut().enumerate() {
            let b = (p + 1) * OFFICE2D_BODY_STRIDE;
            let prev_px = bodies_soa[b];
            let prev_py = bodies_soa[b + 1];
            let mut px = prev_px;
            let mut py = prev_py;
            let mut pvx = bodies_soa[b + 2];
            let mut pvy = bodies_soa[b + 3];
            let pr = bodies_soa[b + 4];
            let pmass = bodies_soa[b + 5];
            let prest = bodies_soa[b + 6];
            let pfric = bodies_soa[b + 7];

            let dx = px - ax;
            let dy = py - ay;
            let min_dist = ar + pr;
            let dist_sq = dx * dx + dy * dy;
            if dist_sq < min_dist * min_dist {
                let dist = if dist_sq > 1e-8 { dist_sq.sqrt() } else { 1.0 };
                let nx = if dist_sq > 1e-8 { dx / dist } else { 1.0 };
                let ny = if dist_sq > 1e-8 { dy / dist } else { 0.0 };
                let overlap = min_dist - dist;
                let total_mass = amass + pmass;
                let a_share = pmass / total_mass;
                let p_share = amass / total_mass;

                ax -= nx * overlap * a_share;
                ay -= ny * overlap * a_share;
                px += nx * overlap * p_share;
                py += ny * overlap * p_share;

                let avatar_vn = avx * nx + avy * ny;
                let prop_vn = pvx * nx + pvy * ny;
                let rel_vn = prop_vn - avatar_vn;
                if rel_vn < 0.0 {
                    let j = (-(1.0 + prest) * rel_vn) / (1.0 / amass + 1.0 / pmass);
                    let dv = (j / pmass).max(35.0);
                    pvx += nx * dv;
                    pvy += ny * dv;
                    if avx * nx + avy * ny > 0.0 {
                        let dv_a = (avatar_vn - prop_vn).min(42.0);
                        avx -= nx * dv_a * 0.25;
                        avy -= ny * dv_a * 0.25;
                    }
                }
                *pushed_flag = 1;
                for w in 0..wall_count {
                    let wall = &walls_soa[w * OFFICE2D_WALL_STRIDE..(w + 1) * OFFICE2D_WALL_STRIDE];
                    resolve_circle_vs_wall_aabb(
                        &mut px, &mut py, &mut pvx, &mut pvy, pr, prest, pfric, wall, false,
                        prev_px, prev_py,
                    );
                }
                clamp_to_world_bounds(
                    &mut px,
                    &mut py,
                    &mut pvx,
                    &mut pvy,
                    pr,
                    prest,
                    world_width,
                    world_height,
                    true,
                );
            }
            bodies_soa[b] = px;
            bodies_soa[b + 1] = py;
            bodies_soa[b + 2] = pvx;
            bodies_soa[b + 3] = pvy;
        }

        for i in 0..prop_count {
            let bi = (i + 1) * OFFICE2D_BODY_STRIDE;
            for j in (i + 1)..prop_count {
                let bj = (j + 1) * OFFICE2D_BODY_STRIDE;
                let dx = bodies_soa[bj] - bodies_soa[bi];
                let dy = bodies_soa[bj + 1] - bodies_soa[bi + 1];
                let min_dist = bodies_soa[bi + 4] + bodies_soa[bj + 4];
                let dist_sq = dx * dx + dy * dy;
                if dist_sq >= min_dist * min_dist {
                    continue;
                }
                let dist = if dist_sq > 1e-8 { dist_sq.sqrt() } else { 1.0 };
                let nx = if dist_sq > 1e-8 { dx / dist } else { 1.0 };
                let ny = if dist_sq > 1e-8 { dy / dist } else { 0.0 };
                let overlap = min_dist - dist;
                let inv_a = bodies_soa[bi + 8];
                let inv_b = bodies_soa[bj + 8];
                let inv_sum = inv_a + inv_b;
                bodies_soa[bi] -= nx * overlap * (inv_a / inv_sum);
                bodies_soa[bi + 1] -= ny * overlap * (inv_a / inv_sum);
                bodies_soa[bj] += nx * overlap * (inv_b / inv_sum);
                bodies_soa[bj + 1] += ny * overlap * (inv_b / inv_sum);

                let rel_vn = (bodies_soa[bj + 2] - bodies_soa[bi + 2]) * nx
                    + (bodies_soa[bj + 3] - bodies_soa[bi + 3]) * ny;
                if rel_vn < 0.0 {
                    let e = bodies_soa[bi + 6].max(bodies_soa[bj + 6]);
                    let imp = (-(1.0 + e) * rel_vn) / inv_sum;
                    bodies_soa[bi + 2] -= imp * inv_a * nx;
                    bodies_soa[bi + 3] -= imp * inv_a * ny;
                    bodies_soa[bj + 2] += imp * inv_b * nx;
                    bodies_soa[bj + 3] += imp * inv_b * ny;
                }
            }
        }

        for p in 0..prop_count {
            let b = (p + 1) * OFFICE2D_BODY_STRIDE;
            let prev_px = bodies_soa[b];
            let prev_py = bodies_soa[b + 1];
            let pr = bodies_soa[b + 4];
            let prest = bodies_soa[b + 6];
            let pfric = bodies_soa[b + 7];
            let damp = (-bodies_soa[b + 10] * sub_dt).exp();
            let mut pvx = bodies_soa[b + 2] * damp;
            let mut pvy = bodies_soa[b + 3] * damp;
            if (pvx * pvx + pvy * pvy).sqrt() < OFFICE2D_STOP_SPEED_EPS {
                pvx = 0.0;
                pvy = 0.0;
            }
            clamp_speed(&mut pvx, &mut pvy, (pr * 0.5) / sub_dt);
            let mut px = prev_px + pvx * sub_dt;
            let mut py = prev_py + pvy * sub_dt;
            for w in 0..wall_count {
                let wall = &walls_soa[w * OFFICE2D_WALL_STRIDE..(w + 1) * OFFICE2D_WALL_STRIDE];
                resolve_circle_vs_wall_aabb(
                    &mut px, &mut py, &mut pvx, &mut pvy, pr, prest, pfric, wall, false, prev_px,
                    prev_py,
                );
            }
            clamp_to_world_bounds(
                &mut px,
                &mut py,
                &mut pvx,
                &mut pvy,
                pr,
                prest,
                world_width,
                world_height,
                true,
            );
            bodies_soa[b] = px;
            bodies_soa[b + 1] = py;
            bodies_soa[b + 2] = pvx;
            bodies_soa[b + 3] = pvy;
        }

        for w in 0..wall_count {
            let wall = &walls_soa[w * OFFICE2D_WALL_STRIDE..(w + 1) * OFFICE2D_WALL_STRIDE];
            if resolve_circle_vs_wall_aabb(
                &mut ax, &mut ay, &mut avx, &mut avy, ar, 0.0, 0.15, wall, true, prev_ax, prev_ay,
            ) {
                collided_wall_flags[w] = 1;
            }
        }
        clamp_to_world_bounds(
            &mut ax,
            &mut ay,
            &mut avx,
            &mut avy,
            ar,
            0.0,
            world_width,
            world_height,
            false,
        );

        bodies_soa[0] = ax;
        bodies_soa[1] = ay;
        bodies_soa[2] = avx;
        bodies_soa[3] = avy;
    }

    let moved_dx = bodies_soa[0] - start_ax;
    let moved_dy = bodies_soa[1] - start_ay;
    let collided_wall_count = collided_wall_flags[..wall_count]
        .iter()
        .filter(|&&v| v != 0)
        .count() as u32;
    let pushed_prop_count = pushed_prop_flags[..prop_count]
        .iter()
        .filter(|&&v| v != 0)
        .count() as u32;

    Ok(Office2dPhysicsStats {
        substeps,
        avatar_moved_distance_px: (moved_dx * moved_dx + moved_dy * moved_dy).sqrt(),
        collided_wall_count,
        pushed_prop_count,
    })
}

#[inline]
fn point_inside_box_2d(x: f32, y: f32, box_bounds: (f32, f32, f32, f32)) -> bool {
    x > box_bounds.0 && x < box_bounds.2 && y > box_bounds.1 && y < box_bounds.3
}

/// Kay-Kajiya 슬랩 선분 vs 2D AABB 교차 판정 (스치기 `<= 1e-6` 및 끝점 내부 오탐 방지).
#[inline]
pub fn segment_intersects_wall_slab_2d(
    ax: f32,
    ay: f32,
    bx: f32,
    by: f32,
    box_bounds: (f32, f32, f32, f32),
) -> bool {
    if point_inside_box_2d(ax, ay, box_bounds) || point_inside_box_2d(bx, by, box_bounds) {
        return false;
    }
    let dx = bx - ax;
    let dy = by - ay;
    let mut t_min = 0.0_f32;
    let mut t_max = 1.0_f32;

    if dx.abs() < 1e-8 {
        if ax <= box_bounds.0 || ax >= box_bounds.2 {
            return false;
        }
    } else {
        let inv_d = 1.0 / dx;
        let mut t1 = (box_bounds.0 - ax) * inv_d;
        let mut t2 = (box_bounds.2 - ax) * inv_d;
        if t1 > t2 {
            core::mem::swap(&mut t1, &mut t2);
        }
        t_min = t_min.max(t1);
        t_max = t_max.min(t2);
        if t_max - t_min <= AUDIO_RAYCAST_GRAZE_EPS {
            return false;
        }
    }

    if dy.abs() < 1e-8 {
        if ay <= box_bounds.1 || ay >= box_bounds.3 {
            return false;
        }
    } else {
        let inv_d = 1.0 / dy;
        let mut t1 = (box_bounds.1 - ay) * inv_d;
        let mut t2 = (box_bounds.3 - ay) * inv_d;
        if t1 > t2 {
            core::mem::swap(&mut t1, &mut t2);
        }
        t_min = t_min.max(t1);
        t_max = t_max.min(t2);
        if t_max - t_min <= AUDIO_RAYCAST_GRAZE_EPS {
            return false;
        }
    }

    t_max > 0.0 && t_min < 1.0 && (t_max - t_min) > AUDIO_RAYCAST_GRAZE_EPS
}

/// 2D 공간 해시 근접 필터 + 프라이빗 룸 방음 격리 + 벽체 슬랩 음향 차폐 계산.
pub fn eval_spatial_audio_occlusion_2d(
    peers_in_soa: &[f32],
    peer_count: usize,
    walls_soa: &[f32],
    wall_count: usize,
    params: SpatialAudioEvalParams,
    out_audio_soa: &mut [f32],
) -> Result<u32, DrawingCoreError> {
    let expected_peers = peer_count * AUDIO_PEER_IN_STRIDE;
    if peers_in_soa.len() < expected_peers {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_peers,
            actual: peers_in_soa.len(),
        });
    }
    let expected_walls = wall_count * AUDIO_WALL_STRIDE;
    if walls_soa.len() < expected_walls {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_walls,
            actual: walls_soa.len(),
        });
    }
    let expected_out = peer_count * AUDIO_PEER_OUT_STRIDE;
    if out_audio_soa.len() < expected_out {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_out,
            actual: out_audio_soa.len(),
        });
    }

    let talk_radius =
        safe_finite(params.talk_radius_px, 160.0).clamp(24.0, AUDIO_MAX_HEAR_RADIUS_PX);
    let max_hear = safe_finite(params.max_hear_radius_px, talk_radius * 2.25)
        .clamp(talk_radius, AUDIO_MAX_HEAR_RADIUS_PX);
    let cell_size = safe_finite(params.cell_size_px, talk_radius).max(32.0);
    let lx = safe_finite(params.listener_x, 0.0);
    let ly = safe_finite(params.listener_y, 0.0);
    let l_room = params.listener_room_idx;
    let l_mismatch = l_room < -1;

    let min_cx = ((lx - max_hear) / cell_size).floor() as i32;
    let max_cx = ((lx + max_hear) / cell_size).floor() as i32;
    let min_cy = ((ly - max_hear) / cell_size).floor() as i32;
    let max_cy = ((ly + max_hear) / cell_size).floor() as i32;
    let span_x = max_cx - min_cx + 1;
    let span_y = max_cy - min_cy + 1;
    let use_cell_range = span_x > 0 && span_y > 0 && span_x * span_y <= AUDIO_MAX_HASH_SCAN_CELLS;

    let lowpass_lut = [20_000.0_f32, 1_400.0_f32, 680.0_f32, 360.0_f32];
    let intimate_radius = talk_radius * 0.45;
    let max_hear_sq = max_hear * max_hear;
    let mut nearby_count = 0_u32;

    for i in 0..peer_count {
        let in_base = i * AUDIO_PEER_IN_STRIDE;
        let out_base = i * AUDIO_PEER_OUT_STRIDE;
        let px = safe_finite(peers_in_soa[in_base], 0.0);
        let py = safe_finite(peers_in_soa[in_base + 1], 0.0);
        let p_room = peers_in_soa[in_base + 2].round() as i32;
        let dx = px - lx;
        let dy = py - ly;
        let dist_sq = dx * dx + dy * dy;
        let dist_px = dist_sq.sqrt();
        let pan = (dx / talk_radius).clamp(-1.0, 1.0);

        if l_mismatch || p_room < -1 || l_room != p_room {
            out_audio_soa[out_base] = dist_px;
            out_audio_soa[out_base + 1] = 0.0;
            out_audio_soa[out_base + 2] = 0.0;
            out_audio_soa[out_base + 3] = 0.0;
            out_audio_soa[out_base + 4] = 0.0;
            out_audio_soa[out_base + 5] = 0.0;
            out_audio_soa[out_base + 6] = 200.0;
            continue;
        }

        let in_hash_candidate = if use_cell_range {
            let cx = (px / cell_size).floor() as i32;
            let cy = (py / cell_size).floor() as i32;
            cx >= min_cx && cx <= max_cx && cy >= min_cy && cy <= max_cy && dist_sq <= max_hear_sq
        } else {
            dist_sq <= max_hear_sq
        };

        if !in_hash_candidate {
            out_audio_soa[out_base] = dist_px;
            out_audio_soa[out_base + 1] = 0.0;
            out_audio_soa[out_base + 2] = 0.0;
            out_audio_soa[out_base + 3] = 0.0;
            out_audio_soa[out_base + 4] = pan;
            out_audio_soa[out_base + 5] = 0.0;
            out_audio_soa[out_base + 6] = lowpass_lut[0];
            continue;
        }

        let mut occluded_walls = 0_usize;
        let mut occlusion_factor = 1.0_f32;
        for w in 0..wall_count {
            let wall = &walls_soa[w * AUDIO_WALL_STRIDE..(w + 1) * AUDIO_WALL_STRIDE];
            let box_bounds = normalize_wall_box(wall);
            if segment_intersects_wall_slab_2d(lx, ly, px, py, box_bounds) {
                occluded_walls += 1;
                let db = safe_finite(wall[4], AUDIO_DEFAULT_WALL_DB).clamp(0.0, 48.0);
                occlusion_factor *= 10.0_f32.powf(-db / 20.0);
            }
        }

        let distance_gain = if dist_px > intimate_radius {
            let t = ((dist_px - intimate_radius) / (max_hear - intimate_radius).max(1.0))
                .clamp(0.0, 1.0);
            0.5 * (1.0 + (core::f32::consts::PI * t).cos())
        } else {
            1.0
        };

        let gain = (distance_gain * occlusion_factor).clamp(0.0, 1.0);
        let audible = gain > AUDIO_AUDIBLE_GAIN_THRESHOLD;
        let in_talk = audible && dist_px <= talk_radius;
        if in_talk {
            nearby_count += 1;
        }
        let lowpass_hz = lowpass_lut[occluded_walls.min(lowpass_lut.len() - 1)];

        out_audio_soa[out_base] = dist_px;
        out_audio_soa[out_base + 1] = if audible { 1.0 } else { 0.0 };
        out_audio_soa[out_base + 2] = if in_talk { 1.0 } else { 0.0 };
        out_audio_soa[out_base + 3] = gain;
        out_audio_soa[out_base + 4] = pan;
        out_audio_soa[out_base + 5] = occluded_walls as f32;
        out_audio_soa[out_base + 6] = lowpass_hz;
    }

    Ok(nearby_count)
}
