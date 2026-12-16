//! NPC 군중 조향 및 다중 캐릭터 3D 스테이지 배치 서브모듈.

use crate::DrawingCoreError;

use super::{
    clamp_speed, safe_finite, NPC_STEER_STRIDE, OBSTACLE_AABB_STRIDE, STAGE_3D_COLLISION_PADDING_M,
    STAGE_ACTOR_3D_STRIDE, STAGE_PROP_3D_STRIDE,
};

/// 2D/3D NPC 군중 조향 파라미터.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NpcCrowdSteerParams {
    pub dt_sec: f32,
    pub max_speed: f32,
    pub accel: f32,
    pub damping: f32,
    pub arrival_radius: f32,
    pub separation_radius: f32,
    pub separation_weight: f32,
    pub obstacle_avoid_weight: f32,
    pub world_half_x: f32,
    pub world_half_z: f32,
}

/// 다중 캐릭터 3D AABB 배치 솔버 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MultiActorStageSolveStats {
    pub iterations: u32,
    pub resolved_pairs: u32,
    pub remaining_overlaps: u32,
}

/// 2D/3D NPC 군중 조향(목표 추적, 군중 분리 반발, AABB 장애물 회피·슬라이딩) SoA 커널.
pub fn step_npc_crowd_steering_soa(
    npcs_soa: &mut [f32],
    npc_count: usize,
    obstacles_soa: &[f32],
    obstacle_count: usize,
    params: NpcCrowdSteerParams,
) -> Result<u32, DrawingCoreError> {
    let expected_npcs = npc_count * NPC_STEER_STRIDE;
    if npcs_soa.len() < expected_npcs {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_npcs,
            actual: npcs_soa.len(),
        });
    }
    let expected_obs = obstacle_count * OBSTACLE_AABB_STRIDE;
    if obstacles_soa.len() < expected_obs {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_obs,
            actual: obstacles_soa.len(),
        });
    }
    if npc_count == 0 || !params.dt_sec.is_finite() || params.dt_sec <= 0.0 {
        return Ok(0);
    }

    let dt = params.dt_sec.min(0.05);
    let max_speed = params.max_speed.clamp(0.1, 500.0);
    let accel = params.accel.clamp(0.1, 2000.0);
    let damping = params.damping.clamp(0.0, 40.0);
    let arrival_radius = params.arrival_radius.max(0.05);
    let sep_radius = params.separation_radius.max(0.2);
    let sep_weight = params.separation_weight.max(0.0);
    let avoid_weight = params.obstacle_avoid_weight.max(0.0);
    let half_x = params.world_half_x.max(1.0);
    let half_z = params.world_half_z.max(1.0);

    let mut active_moving = 0_u32;

    for i in 0..npc_count {
        let base = i * NPC_STEER_STRIDE;
        let x = safe_finite(npcs_soa[base], 0.0);
        let z = safe_finite(npcs_soa[base + 1], 0.0);
        let mut vx = safe_finite(npcs_soa[base + 2], 0.0);
        let mut vz = safe_finite(npcs_soa[base + 3], 0.0);
        let radius = safe_finite(npcs_soa[base + 4], 0.35).max(0.05);
        let gx = safe_finite(npcs_soa[base + 5], x);
        let gz = safe_finite(npcs_soa[base + 6], z);

        let to_gx = gx - x;
        let to_gz = gz - z;
        let goal_dist = (to_gx * to_gx + to_gz * to_gz).sqrt();
        let (mut seek_vx, mut seek_vz) = if goal_dist > 1e-4 {
            let speed_scale = if goal_dist < arrival_radius {
                (goal_dist / arrival_radius).clamp(0.0, 1.0)
            } else {
                1.0
            };
            (
                (to_gx / goal_dist) * max_speed * speed_scale,
                (to_gz / goal_dist) * max_speed * speed_scale,
            )
        } else {
            (0.0, 0.0)
        };

        let mut sep_fx = 0.0_f32;
        let mut sep_fz = 0.0_f32;
        for j in 0..npc_count {
            if i == j {
                continue;
            }
            let ob = j * NPC_STEER_STRIDE;
            let ox = safe_finite(npcs_soa[ob], 0.0);
            let oz = safe_finite(npcs_soa[ob + 1], 0.0);
            let oradius = safe_finite(npcs_soa[ob + 4], 0.35).max(0.05);
            let dx = x - ox;
            let dz = z - oz;
            let d_sq = dx * dx + dz * dz;
            let range = sep_radius.max(radius + oradius);
            if d_sq > 1e-8 && d_sq < range * range {
                let d = d_sq.sqrt();
                let push = (range - d) / range;
                sep_fx += (dx / d) * push * max_speed;
                sep_fz += (dz / d) * push * max_speed;
            }
        }

        let mut avoid_fx = 0.0_f32;
        let mut avoid_fz = 0.0_f32;
        let probe_pad = radius * 1.8;
        for w in 0..obstacle_count {
            let obs = &obstacles_soa[w * OBSTACLE_AABB_STRIDE..(w + 1) * OBSTACLE_AABB_STRIDE];
            let min_x = safe_finite(obs[0], 0.0).min(safe_finite(obs[2], 0.0));
            let min_z = safe_finite(obs[1], 0.0).min(safe_finite(obs[3], 0.0));
            let max_x = safe_finite(obs[0], 0.0).max(safe_finite(obs[2], 0.0));
            let max_z = safe_finite(obs[1], 0.0).max(safe_finite(obs[3], 0.0));
            let cx = x.clamp(min_x, max_x);
            let cz = z.clamp(min_z, max_z);
            let dx = x - cx;
            let dz = z - cz;
            let d_sq = dx * dx + dz * dz;
            if d_sq > 1e-8 && d_sq < probe_pad * probe_pad {
                let d = d_sq.sqrt();
                let strength = (probe_pad - d) / probe_pad;
                avoid_fx += (dx / d) * strength * max_speed;
                avoid_fz += (dz / d) * strength * max_speed;
            }
        }

        seek_vx += sep_fx * sep_weight + avoid_fx * avoid_weight;
        seek_vz += sep_fz * sep_weight + avoid_fz * avoid_weight;

        let blend = (accel * dt).min(1.0);
        vx += (seek_vx - vx) * blend;
        vz += (seek_vz - vz) * blend;
        let damp = (-damping * dt).exp();
        if goal_dist <= arrival_radius * 0.15 {
            vx *= damp;
            vz *= damp;
        }
        clamp_speed(&mut vx, &mut vz, max_speed);

        let mut nx = (x + vx * dt).clamp(-half_x + radius, half_x - radius);
        let mut nz = (z + vz * dt).clamp(-half_z + radius, half_z - radius);

        for w in 0..obstacle_count {
            let obs = &obstacles_soa[w * OBSTACLE_AABB_STRIDE..(w + 1) * OBSTACLE_AABB_STRIDE];
            let min_x = safe_finite(obs[0], 0.0).min(safe_finite(obs[2], 0.0));
            let min_z = safe_finite(obs[1], 0.0).min(safe_finite(obs[3], 0.0));
            let max_x = safe_finite(obs[0], 0.0).max(safe_finite(obs[2], 0.0));
            let max_z = safe_finite(obs[1], 0.0).max(safe_finite(obs[3], 0.0));
            let cx = nx.clamp(min_x, max_x);
            let cz = nz.clamp(min_z, max_z);
            let dx = nx - cx;
            let dz = nz - cz;
            let d_sq = dx * dx + dz * dz;
            if d_sq < radius * radius {
                let (pen_x, pen_z, pen) = if d_sq > 1e-8 {
                    let d = d_sq.sqrt();
                    (dx / d, dz / d, radius - d)
                } else {
                    (1.0, 0.0, radius)
                };
                nx += pen_x * pen;
                nz += pen_z * pen;
                let vn = vx * pen_x + vz * pen_z;
                if vn < 0.0 {
                    vx -= vn * pen_x;
                    vz -= vn * pen_z;
                }
            }
        }

        npcs_soa[base] = nx;
        npcs_soa[base + 1] = nz;
        npcs_soa[base + 2] = vx;
        npcs_soa[base + 3] = vz;
        let speed = (vx * vx + vz * vz).sqrt();
        if speed > 0.02 {
            npcs_soa[base + 7] = vx.atan2(vz);
            active_moving += 1;
        }
    }

    for i in 0..npc_count {
        let bi = i * NPC_STEER_STRIDE;
        for j in (i + 1)..npc_count {
            let bj = j * NPC_STEER_STRIDE;
            let dx = npcs_soa[bj] - npcs_soa[bi];
            let dz = npcs_soa[bj + 1] - npcs_soa[bi + 1];
            let min_d = npcs_soa[bi + 4] + npcs_soa[bj + 4];
            let d_sq = dx * dx + dz * dz;
            if d_sq < min_d * min_d {
                let d = if d_sq > 1e-8 { d_sq.sqrt() } else { 1.0 };
                let nx = if d_sq > 1e-8 { dx / d } else { 1.0 };
                let dz_n = if d_sq > 1e-8 { dz / d } else { 0.0 };
                let half_push = (min_d - d) * 0.5;
                npcs_soa[bi] -= nx * half_push;
                npcs_soa[bi + 1] -= dz_n * half_push;
                npcs_soa[bj] += nx * half_push;
                npcs_soa[bj + 1] += dz_n * half_push;
            }
        }
    }

    Ok(active_moving)
}

#[inline]
fn round3_f32(value: f32) -> f32 {
    (value * 1000.0).round() / 1000.0
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn compute_stage_aabb_overlap(
    ax: f32,
    ay: f32,
    az: f32,
    ahx: f32,
    ahy: f32,
    ahz: f32,
    bx: f32,
    by: f32,
    bz: f32,
    bhx: f32,
    bhy: f32,
    bhz: f32,
) -> Option<(f32, f32, f32)> {
    let ox = (ax + ahx).min(bx + bhx) - (ax - ahx).max(bx - bhx);
    if ox <= 0.002 {
        return None;
    }
    let oy = (ay + ahy * 2.0).min(by + bhy * 2.0) - ay.max(by);
    if oy <= 0.002 {
        return None;
    }
    let oz = (az + ahz).min(bz + bhz) - (az - ahz).max(bz - bhz);
    if oz <= 0.002 {
        return None;
    }
    Some((ox, oy, oz))
}

/// 다중 캐릭터·소품 3D 스테이지 비관통 AABB 충돌 해소 + 바닥 밀착(`snap_ground`) 솔버.
pub fn solve_multi_actor_stage_aabb_3d(
    actors_soa: &mut [f32],
    actor_count: usize,
    props_soa: &mut [f32],
    prop_count: usize,
    snap_ground: bool,
    max_iterations: u32,
) -> Result<MultiActorStageSolveStats, DrawingCoreError> {
    let expected_actors = actor_count * STAGE_ACTOR_3D_STRIDE;
    if actors_soa.len() < expected_actors {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_actors,
            actual: actors_soa.len(),
        });
    }
    let expected_props = prop_count * STAGE_PROP_3D_STRIDE;
    if props_soa.len() < expected_props {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_props,
            actual: props_soa.len(),
        });
    }

    if snap_ground {
        for i in 0..actor_count {
            let b = i * STAGE_ACTOR_3D_STRIDE;
            if actors_soa[b + 6] < 0.5 {
                let floor_y = safe_finite(actors_soa[b + 7], 0.0).clamp(-4.0, 4.0);
                actors_soa[b + 1] = round3_f32(floor_y);
            }
        }
    }

    let iters = max_iterations.clamp(1, 32);
    let mut resolved_pairs = 0_u32;
    let mut executed_iters = 0_u32;

    for iter in 0..iters {
        let mut moved_any = false;
        executed_iters = iter + 1;

        for i in 0..actor_count {
            let bi = i * STAGE_ACTOR_3D_STRIDE;
            for j in (i + 1)..actor_count {
                let bj = j * STAGE_ACTOR_3D_STRIDE;
                let Some((ox, _oy, oz)) = compute_stage_aabb_overlap(
                    actors_soa[bi],
                    actors_soa[bi + 1],
                    actors_soa[bi + 2],
                    actors_soa[bi + 3],
                    actors_soa[bi + 4],
                    actors_soa[bi + 5],
                    actors_soa[bj],
                    actors_soa[bj + 1],
                    actors_soa[bj + 2],
                    actors_soa[bj + 3],
                    actors_soa[bj + 4],
                    actors_soa[bj + 5],
                ) else {
                    continue;
                };
                let pin_i = actors_soa[bi + 6] >= 0.5;
                let pin_j = actors_soa[bj + 6] >= 0.5;
                if pin_i && pin_j {
                    continue;
                }
                moved_any = true;
                resolved_pairs += 1;
                let sep_x = ox <= oz;
                let axis = if sep_x { 0 } else { 2 };
                let dir = if actors_soa[bj + axis] >= actors_soa[bi + axis] {
                    1.0_f32
                } else {
                    -1.0_f32
                };
                let total_push = (if sep_x { ox } else { oz }) + STAGE_3D_COLLISION_PADDING_M;
                match (pin_i, pin_j) {
                    (false, false) => {
                        let half = total_push * 0.5;
                        actors_soa[bi + axis] = round3_f32(actors_soa[bi + axis] - dir * half);
                        actors_soa[bj + axis] = round3_f32(actors_soa[bj + axis] + dir * half);
                    }
                    (true, false) => {
                        actors_soa[bj + axis] =
                            round3_f32(actors_soa[bj + axis] + dir * total_push);
                    }
                    (false, true) => {
                        actors_soa[bi + axis] =
                            round3_f32(actors_soa[bi + axis] - dir * total_push);
                    }
                    (true, true) => {}
                }
            }
        }

        for i in 0..actor_count {
            let bi = i * STAGE_ACTOR_3D_STRIDE;
            if actors_soa[bi + 6] >= 0.5 {
                continue;
            }
            for p in 0..prop_count {
                let bp = p * STAGE_PROP_3D_STRIDE;
                let attached = props_soa[bp + 6].round() as i32;
                if attached == i as i32 {
                    continue;
                }
                let Some((ox, _oy, oz)) = compute_stage_aabb_overlap(
                    actors_soa[bi],
                    actors_soa[bi + 1],
                    actors_soa[bi + 2],
                    actors_soa[bi + 3],
                    actors_soa[bi + 4],
                    actors_soa[bi + 5],
                    props_soa[bp],
                    props_soa[bp + 1],
                    props_soa[bp + 2],
                    props_soa[bp + 3],
                    props_soa[bp + 4],
                    props_soa[bp + 5],
                ) else {
                    continue;
                };
                moved_any = true;
                resolved_pairs += 1;
                let sep_x = ox <= oz;
                let axis = if sep_x { 0 } else { 2 };
                let dir = if actors_soa[bi + axis] >= props_soa[bp + axis] {
                    1.0_f32
                } else {
                    -1.0_f32
                };
                let push = (if sep_x { ox } else { oz }) + STAGE_3D_COLLISION_PADDING_M;
                actors_soa[bi + axis] = round3_f32(actors_soa[bi + axis] + dir * push);
            }
        }

        if !moved_any {
            break;
        }
    }

    let mut remaining_overlaps = 0_u32;
    for i in 0..actor_count {
        let bi = i * STAGE_ACTOR_3D_STRIDE;
        for j in (i + 1)..actor_count {
            let bj = j * STAGE_ACTOR_3D_STRIDE;
            if compute_stage_aabb_overlap(
                actors_soa[bi],
                actors_soa[bi + 1],
                actors_soa[bi + 2],
                actors_soa[bi + 3],
                actors_soa[bi + 4],
                actors_soa[bi + 5],
                actors_soa[bj],
                actors_soa[bj + 1],
                actors_soa[bj + 2],
                actors_soa[bj + 3],
                actors_soa[bj + 4],
                actors_soa[bj + 5],
            )
            .is_some()
            {
                remaining_overlaps += 1;
            }
        }
    }

    Ok(MultiActorStageSolveStats {
        iterations: executed_iters,
        resolved_pairs,
        remaining_overlaps,
    })
}

#[cfg(test)]
mod tests {
    use super::super::{
        eval_spatial_audio_occlusion_2d, step_office2d_physics_soa, Office2dPhysicsParams,
        SpatialAudioEvalParams, AUDIO_PEER_OUT_STRIDE, OFFICE2D_BODY_STRIDE,
    };
    use super::*;

    #[test]
    fn office2d_physics_pushes_prop_and_slides_against_wall() {
        let mut bodies = vec![
            100.0, 100.0, 0.0, 0.0, 15.0, 2.0, 0.0, 0.15, 0.5, 1.0, 235.0, 132.0, 100.0, 0.0, 0.0,
            12.0, 1.0, 0.4, 0.3, 1.0, 2.0, 2.5,
        ];
        let walls = vec![180.0, 40.0, 200.0, 220.0, 1.0];
        let mut wall_flags = vec![0_u32; 1];
        let mut prop_flags = vec![0_u32; 1];

        for _ in 0..10 {
            let stats = step_office2d_physics_soa(
                &mut bodies,
                2,
                &walls,
                1,
                Office2dPhysicsParams {
                    world_width: 960.0,
                    world_height: 560.0,
                    dt_sec: 0.05,
                    move_x: 1.0,
                    move_y: 0.0,
                    sprint: false,
                },
                &mut wall_flags,
                &mut prop_flags,
            )
            .expect("physics step should succeed");
            assert!(stats.substeps >= 1);
        }

        assert_eq!(prop_flags[0], 1);
        assert!(bodies[OFFICE2D_BODY_STRIDE] > 132.0);
        assert!(bodies[OFFICE2D_BODY_STRIDE] <= 180.0 - 11.9);
    }

    #[test]
    fn spatial_audio_handles_wall_occlusion_and_room_isolation() {
        let peers = vec![300.0, 100.0, -1.0, 150.0, 100.0, 2.0];
        let walls = vec![200.0, 40.0, 220.0, 180.0, 12.0];
        let mut out = vec![0.0_f32; 2 * AUDIO_PEER_OUT_STRIDE];

        let nearby = eval_spatial_audio_occlusion_2d(
            &peers,
            2,
            &walls,
            1,
            SpatialAudioEvalParams {
                listener_x: 100.0,
                listener_y: 100.0,
                listener_room_idx: -1,
                talk_radius_px: 260.0,
                max_hear_radius_px: 600.0,
                cell_size_px: 160.0,
            },
            &mut out,
        )
        .expect("audio eval should succeed");

        assert_eq!(nearby, 1);
        assert_eq!(out[5], 1.0);
        assert_eq!(out[6], 1_400.0);
        assert!(out[3] > 0.0 && out[3] < 0.35);

        let p1 = AUDIO_PEER_OUT_STRIDE;
        assert_eq!(out[p1 + 1], 0.0);
        assert_eq!(out[p1 + 3], 0.0);
        assert_eq!(out[p1 + 6], 200.0);
    }

    #[test]
    fn npc_crowd_steering_separates_and_advances_toward_goals() {
        let mut npcs = vec![
            0.0, 0.0, 0.0, 0.0, 0.4, 4.0, 0.0, 0.0, 0.2, 0.0, 0.0, 0.0, 0.4, -4.0, 0.0, 0.0,
        ];
        let moving = step_npc_crowd_steering_soa(
            &mut npcs,
            2,
            &[],
            0,
            NpcCrowdSteerParams {
                dt_sec: 0.04,
                max_speed: 2.0,
                accel: 8.0,
                damping: 4.0,
                arrival_radius: 0.5,
                separation_radius: 1.2,
                separation_weight: 0.8,
                obstacle_avoid_weight: 1.0,
                world_half_x: 12.0,
                world_half_z: 12.0,
            },
        )
        .expect("steering should succeed");

        assert!(moving >= 1);
        let dx = npcs[NPC_STEER_STRIDE] - npcs[0];
        let dz = npcs[NPC_STEER_STRIDE + 1] - npcs[1];
        assert!((dx * dx + dz * dz).sqrt() >= 0.79);
    }

    #[test]
    fn multi_actor_stage_aabb_separates_overlapping_actors_and_snaps_floor() {
        let mut actors = vec![
            0.0, 0.4, 0.0, 0.35, 0.85, 0.25, 0.0, 0.0, 0.1, 0.2, 0.0, 0.35, 0.85, 0.25, 0.0, 0.0,
        ];
        let mut props = Vec::new();
        let stats = solve_multi_actor_stage_aabb_3d(&mut actors, 2, &mut props, 0, true, 16)
            .expect("3D stage solve should succeed");

        assert_eq!(stats.remaining_overlaps, 0);
        assert!(stats.resolved_pairs >= 1);
        assert_eq!(actors[1], 0.0);
        assert_eq!(actors[STAGE_ACTOR_3D_STRIDE + 1], 0.0);
        let sep_dx = (actors[STAGE_ACTOR_3D_STRIDE] - actors[0]).abs();
        let sep_dz = (actors[STAGE_ACTOR_3D_STRIDE + 2] - actors[2]).abs();
        assert!(sep_dx >= 0.70 || sep_dz >= 0.50);
    }
}
