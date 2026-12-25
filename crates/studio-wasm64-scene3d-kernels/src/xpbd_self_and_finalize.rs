//! XPBD 의상 자가충돌 쌍 부등식 투영 · 후처리 속도/마찰 도출 · 진단 메트릭 집계 커널.
//!
//! - 순수 안전 `#![forbid(unsafe_code)]`, `#![no_std] + alloc`, 외부 크레이트 의존성 0개.
//! - `cloth-xpbd-kernel.ts`의 `solveSelfCollisionPairs`, 속도 도출/접촉 법선 클램프/접선 마찰 감쇠,
//!   `maximumDistanceError`, `maximumCapsulePenetration`, `maximumSelfCollisionPenetration`,
//!   `lambdaL1`과 **0-ULP** 결정론으로 일치한다.

#![forbid(unsafe_code)]

use alloc::vec::Vec;

use crate::simd_math::{abs_f32x4, hypot3_f64};
use crate::xpbd_cloth_capsules::{
    all_finite_f32, all_finite_f64, all_nonneg_finite_f32, capsule_best_distance,
    precompute_capsule_segments, stable_pair_normal, XPBD_INV_DT_SQ_F64, XPBD_MIN_DISTANCE_F64,
    XPBD_SAMPLED_CAPSULE_F64_STRIDE, XPBD_SELECTED_CONTACT_F32_STRIDE,
};
use crate::Scene3dKernelError;

/// 키네마틱 핀 프레임 입력 stride (`prevX, prevY, prevZ, curX, curY, curZ`).
pub const XPBD_PIN_FRAME_F64_STRIDE: usize = 6;
/// 후처리 진단 메트릭 출력 길이 (`10 × f32`).
/// `[0..3]` maxStructural/Bend/SeamError, `[3..5]` maxCapsule/SelfPen, `[5..10]` 5×LambdaL1.
pub const XPBD_FINALIZE_METRICS_F32_LEN: usize = 10;

/// 4레인 SIMD128 `f32x4.abs` + 엄격한 좌→우 `f64` 누적으로 JS `lambdaL1`과 0-ULP 일치.
#[inline]
pub(crate) fn lambda_l1_simd_f32(values: &[f32]) -> f32 {
    let mut total = 0.0_f64;
    let (chunks, rem) = values.as_chunks::<4>();
    for chunk in chunks {
        let a = abs_f32x4(*chunk);
        total += f64::from(a[0]);
        total += f64::from(a[1]);
        total += f64::from(a[2]);
        total += f64::from(a[3]);
    }
    for &v in rem {
        total += f64::from(v.abs());
    }
    total as f32
}

#[inline(never)]
fn maximum_distance_error_f32(pos_v: &[[f32; 3]], pairs: &[u32], rest_lengths: &[f32]) -> f32 {
    let mut maximum = 0.0_f64;
    let (pair_chunks, _) = pairs.as_chunks::<2>();
    for i in 0..pair_chunks.len() {
        let pair = pair_chunks[i];
        let (pa, pb) = (pos_v[pair[0] as usize], pos_v[pair[1] as usize]);
        let dist = hypot3_f64(
            f64::from(pb[0]) - f64::from(pa[0]),
            f64::from(pb[1]) - f64::from(pa[1]),
            f64::from(pb[2]) - f64::from(pa[2]),
        );
        let err = (dist - f64::from(rest_lengths[i])).abs();
        if err > maximum {
            maximum = err;
        }
    }
    maximum as f32
}

#[inline]
fn maximum_self_collision_penetration_f32(
    pos_v: &[[f32; 3]],
    particle_radii: &[f32],
    pairs: &[u32],
) -> f32 {
    let mut maximum = 0.0_f64;
    let (pair_chunks, _) = pairs.as_chunks::<2>();
    for pair in pair_chunks {
        let (ai, bi) = (pair[0] as usize, pair[1] as usize);
        let (pa, pb) = (pos_v[ai], pos_v[bi]);
        let dist = hypot3_f64(
            f64::from(pb[0]) - f64::from(pa[0]),
            f64::from(pb[1]) - f64::from(pa[1]),
            f64::from(pb[2]) - f64::from(pa[2]),
        );
        let pen = (f64::from(particle_radii[ai]) + f64::from(particle_radii[bi])) - dist;
        if pen > maximum {
            maximum = pen;
        }
    }
    maximum as f32
}

#[inline]
fn maximum_capsule_penetration_f32(
    pos_v: &[[f32; 3]],
    inverse_masses: &[f32],
    particle_radii: &[f32],
    kinematic_mask: &[u8],
    cap_chunks: &[[f64; XPBD_SAMPLED_CAPSULE_F64_STRIDE]],
) -> Result<f32, Scene3dKernelError> {
    let mut pre_caps = Vec::new();
    pre_caps
        .try_reserve_exact(cap_chunks.len())
        .map_err(|_| Scene3dKernelError::AllocationFailed)?;
    for cap in cap_chunks {
        pre_caps.push(precompute_capsule_segments(cap));
    }
    let mut maximum = 0.0_f64;
    for p in 0..pos_v.len() {
        if kinematic_mask[p] != 0 || inverse_masses[p] == 0.0 {
            continue;
        }
        let pos = pos_v[p];
        let pt = [f64::from(pos[0]), f64::from(pos[1]), f64::from(pos[2])];
        let p_rad = f64::from(particle_radii[p]);
        for pre in &pre_caps {
            let (best_dist, _, _) = capsule_best_distance(pt, pre);
            let min_dist = pre.radius + p_rad;
            let pen = if best_dist > XPBD_MIN_DISTANCE_F64 {
                min_dist - best_dist
            } else {
                min_dist
            };
            if pen > maximum {
                maximum = pen;
            }
        }
    }
    Ok(maximum as f32)
}

/// 4) 순차 Gauss-Seidel XPBD 자가충돌 쌍 부등식 거리 투영 (`cloth-xpbd-kernel.ts:solveSelfCollisionPairs` 동등).
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn xpbd_solve_self_collision_f32(
    positions: &mut [f32],
    inverse_masses: &[f32],
    particle_radii: Option<&[f32]>,
    uniform_min_distance: f64,
    kinematic_mask: &[u8],
    pairs: &[u32],
    compliance: f64,
    lambdas: &mut [f32],
    iterations: u32,
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let (p_cnt, pair_cnt) = (positions.len() / 3, lambdas.len());
    if inverse_masses.len() != p_cnt
        || kinematic_mask.len() != p_cnt
        || pairs.len()
            != pair_cnt
                .checked_mul(2)
                .ok_or(Scene3dKernelError::InvalidDimensions)?
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(radii) = particle_radii {
        if radii.len() != p_cnt {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        if !all_nonneg_finite_f32(radii) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    } else if !uniform_min_distance.is_finite() || uniform_min_distance < 0.0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if !uniform_min_distance.is_finite()
        || !compliance.is_finite()
        || compliance < 0.0
        || !all_finite_f32(positions)
        || !all_nonneg_finite_f32(inverse_masses)
        || !all_finite_f32(lambdas)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    for &idx in pairs {
        if (idx as usize) >= p_cnt {
            return Err(Scene3dKernelError::OutOfBounds);
        }
    }
    if pair_cnt == 0 || iterations == 0 {
        return Ok(0);
    }

    let alpha_tilde = compliance * XPBD_INV_DT_SQ_F64;
    let (pos_v, _) = positions.as_chunks_mut::<3>();
    let (pair_chunks, _) = pairs.as_chunks::<2>();
    for _ in 0..iterations {
        for (pair, lam_slot) in pair_chunks.iter().zip(lambdas.iter_mut()) {
            let (a, b) = (pair[0], pair[1]);
            let (ai, bi) = (a as usize, b as usize);
            let (Some(&pa_f), Some(&pb_f)) = (pos_v.get(ai), pos_v.get(bi)) else {
                return Err(Scene3dKernelError::OutOfBounds);
            };
            let dx = f64::from(pb_f[0]) - f64::from(pa_f[0]);
            let dy = f64::from(pb_f[1]) - f64::from(pa_f[1]);
            let dz = f64::from(pb_f[2]) - f64::from(pa_f[2]);
            let distance = hypot3_f64(dx, dy, dz);
            let min_distance = match particle_radii {
                Some(radii) => f64::from(radii[ai]) + f64::from(radii[bi]),
                None => uniform_min_distance,
            };
            let constraint_error = distance - min_distance;
            let prev_lambda = f64::from(*lam_slot);
            if constraint_error >= 0.0 && prev_lambda == 0.0 {
                continue;
            }
            let normal = if distance > XPBD_MIN_DISTANCE_F64 {
                [dx / distance, dy / distance, dz / distance]
            } else {
                stable_pair_normal(a, b)
            };
            let weight_a = if kinematic_mask[ai] == 0 {
                f64::from(inverse_masses[ai])
            } else {
                0.0
            };
            let weight_b = if kinematic_mask[bi] == 0 {
                f64::from(inverse_masses[bi])
            } else {
                0.0
            };
            let weight_sum = weight_a + weight_b;
            if weight_sum == 0.0 {
                continue;
            }
            let unclamped =
                (-constraint_error - alpha_tilde * prev_lambda) / (weight_sum + alpha_tilde);
            let raw_next = prev_lambda + unclamped;
            let next_lambda = if raw_next > 0.0 { raw_next } else { 0.0 };
            let delta_lambda = next_lambda - prev_lambda;
            *lam_slot = next_lambda as f32;
            if weight_a > 0.0 {
                if let Some(pa) = pos_v.get_mut(ai) {
                    pa[0] = (f64::from(pa[0]) - weight_a * normal[0] * delta_lambda) as f32;
                    pa[1] = (f64::from(pa[1]) - weight_a * normal[1] * delta_lambda) as f32;
                    pa[2] = (f64::from(pa[2]) - weight_a * normal[2] * delta_lambda) as f32;
                }
            }
            if weight_b > 0.0 {
                if let Some(pb) = pos_v.get_mut(bi) {
                    pb[0] = (f64::from(pb[0]) + weight_b * normal[0] * delta_lambda) as f32;
                    pb[1] = (f64::from(pb[1]) + weight_b * normal[1] * delta_lambda) as f32;
                    pb[2] = (f64::from(pb[2]) + weight_b * normal[2] * delta_lambda) as f32;
                }
            }
        }
    }
    Ok(pair_cnt)
}

#[inline]
fn derive_dynamic_particle_velocity_f32(
    pos: [f32; 3],
    old: [f32; 3],
    dt: f64,
    contact: Option<&[f32; XPBD_SELECTED_CONTACT_F32_STRIDE]>,
) -> Result<[f32; 3], Scene3dKernelError> {
    let mut vx = (f64::from(pos[0]) - f64::from(old[0])) / dt;
    let mut vy = (f64::from(pos[1]) - f64::from(old[1])) / dt;
    let mut vz = (f64::from(pos[2]) - f64::from(old[2])) / dt;
    if let Some(c) = contact {
        let friction = f64::from(c[4]);
        if friction > 0.0 {
            let (nx, ny, nz) = (f64::from(c[1]), f64::from(c[2]), f64::from(c[3]));
            let (cvx, cvy, cvz) = (f64::from(c[5]), f64::from(c[6]), f64::from(c[7]));
            let (mut rel_vx, mut rel_vy, mut rel_vz) = (vx - cvx, vy - cvy, vz - cvz);
            let normal_vel = rel_vx * nx + rel_vy * ny + rel_vz * nz;
            if normal_vel < 0.0 {
                rel_vx -= normal_vel * nx;
                rel_vy -= normal_vel * ny;
                rel_vz -= normal_vel * nz;
            }
            let adj_normal_vel = rel_vx * nx + rel_vy * ny + rel_vz * nz;
            rel_vx -= (rel_vx - adj_normal_vel * nx) * friction;
            rel_vy -= (rel_vy - adj_normal_vel * ny) * friction;
            rel_vz -= (rel_vz - adj_normal_vel * nz) * friction;
            vx = rel_vx + cvx;
            vy = rel_vy + cvy;
            vz = rel_vz + cvz;
        }
    }
    let (fx, fy, fz) = (vx as f32, vy as f32, vz as f32);
    if !fx.is_finite() || !fy.is_finite() || !fz.is_finite() {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    Ok([fx, fy, fz])
}

#[inline]
fn derive_pin_velocity_f32(
    frame: &[f64; XPBD_PIN_FRAME_F64_STRIDE],
    dt: f64,
) -> Result<[f32; 3], Scene3dKernelError> {
    let (fx, fy, fz) = (
        ((frame[3] - frame[0]) / dt) as f32,
        ((frame[4] - frame[1]) / dt) as f32,
        ((frame[5] - frame[2]) / dt) as f32,
    );
    if !fx.is_finite() || !fy.is_finite() || !fz.is_finite() {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    Ok([fx, fy, fz])
}

/// 5) 후처리 속도 도출(`(pos - oldPos) / dt`) · 접촉 법선 클램프 및 접선 마찰 감쇠 · 10종 진단 메트릭 일괄 계산.
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn xpbd_finalize_velocity_friction_and_metrics_f32(
    positions: &[f32],
    old_positions: &[f32],
    inverse_masses: &[f32],
    particle_radii: Option<&[f32]>,
    kinematic_mask: &[u8],
    pin_indices: &[u32],
    pin_frames_f64: &[f64],
    selected_capsule_idx: Option<&[i32]>,
    selected_contact_f32: Option<&[f32]>,
    dt: f64,
    velocities: &mut [f32],
    dist_pairs: &[u32],
    dist_rest_lengths: &[f32],
    dist_lambdas: &[f32],
    dist_counts: [usize; 3],
    self_pairs: &[u32],
    self_lambdas: &[f32],
    capsules_f64: &[f64],
    capsule_lambdas: &[f32],
    out_metrics_f32: &mut [f32],
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3)
        || old_positions.len() != positions.len()
        || velocities.len() != positions.len()
        || !capsules_f64
            .len()
            .is_multiple_of(XPBD_SAMPLED_CAPSULE_F64_STRIDE)
        || out_metrics_f32.len() != XPBD_FINALIZE_METRICS_F32_LEN
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let (p_cnt, pin_cnt) = (positions.len() / 3, pin_indices.len());
    let total_dist = dist_counts[0]
        .checked_add(dist_counts[1])
        .and_then(|v| v.checked_add(dist_counts[2]))
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let (self_cnt, cap_cnt) = (
        self_lambdas.len(),
        capsules_f64.len() / XPBD_SAMPLED_CAPSULE_F64_STRIDE,
    );
    let cap_lam_len = p_cnt
        .checked_mul(cap_cnt)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;

    if inverse_masses.len() != p_cnt
        || kinematic_mask.len() != p_cnt
        || pin_frames_f64.len()
            != pin_cnt
                .checked_mul(XPBD_PIN_FRAME_F64_STRIDE)
                .ok_or(Scene3dKernelError::InvalidDimensions)?
        || dist_pairs.len()
            != total_dist
                .checked_mul(2)
                .ok_or(Scene3dKernelError::InvalidDimensions)?
        || dist_rest_lengths.len() != total_dist
        || dist_lambdas.len() != total_dist
        || self_pairs.len()
            != self_cnt
                .checked_mul(2)
                .ok_or(Scene3dKernelError::InvalidDimensions)?
        || capsule_lambdas.len() != cap_lam_len
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(radii) = particle_radii {
        if radii.len() != p_cnt {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        if !all_nonneg_finite_f32(radii) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    } else if self_cnt > 0 || cap_cnt > 0 {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    match (selected_capsule_idx, selected_contact_f32) {
        (Some(sel_idx), Some(sel_f32)) => {
            let sel_len = p_cnt
                .checked_mul(XPBD_SELECTED_CONTACT_F32_STRIDE)
                .ok_or(Scene3dKernelError::InvalidDimensions)?;
            if sel_idx.len() != p_cnt || sel_f32.len() != sel_len {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
            let (sel_chunks, _) = sel_f32.as_chunks::<XPBD_SELECTED_CONTACT_F32_STRIDE>();
            for p in 0..p_cnt {
                let c = &sel_chunks[p];
                if sel_idx[p] >= 0 && (!all_finite_f32(&c[1..8]) || c[4] < 0.0 || c[4] > 1.0) {
                    return Err(Scene3dKernelError::InvalidParameter);
                }
            }
        }
        (None, None) => {}
        _ => return Err(Scene3dKernelError::BufferLengthMismatch),
    }

    if !dt.is_finite()
        || dt <= 0.0
        || !all_finite_f32(positions)
        || !all_finite_f32(old_positions)
        || !all_nonneg_finite_f32(inverse_masses)
        || !all_finite_f64(pin_frames_f64)
        || !all_nonneg_finite_f32(dist_rest_lengths)
        || !all_finite_f32(dist_lambdas)
        || !all_finite_f32(self_lambdas)
        || !all_finite_f64(capsules_f64)
        || !all_finite_f32(capsule_lambdas)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let (cap_chunks, _) = capsules_f64.as_chunks::<XPBD_SAMPLED_CAPSULE_F64_STRIDE>();
    for cap in cap_chunks {
        if cap[12] < 0.0 || cap[13] < 0.0 || cap[13] > 1.0 || cap[14] < 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    for s in [pin_indices, dist_pairs, self_pairs] {
        for &idx in s {
            if (idx as usize) >= p_cnt {
                return Err(Scene3dKernelError::OutOfBounds);
            }
        }
    }

    let (pos_v, _) = positions.as_chunks::<3>();
    let (old_v, _) = old_positions.as_chunks::<3>();
    let (vel_v, _) = velocities.as_chunks_mut::<3>();
    let sel_chunks =
        selected_contact_f32.map(|s| s.as_chunks::<XPBD_SELECTED_CONTACT_F32_STRIDE>().0);
    let (pin_chunks, _) = pin_frames_f64.as_chunks::<XPBD_PIN_FRAME_F64_STRIDE>();

    let max_cap_pen = if cap_cnt > 0 {
        maximum_capsule_penetration_f32(
            pos_v,
            inverse_masses,
            particle_radii.unwrap_or(&[]),
            kinematic_mask,
            cap_chunks,
        )?
    } else {
        0.0
    };

    // 사전 검증 패스: 후속 입자·핀 속도에서 f32 비유한 오버플로가 발생해도 vel_v를 부분 변형하지 않고 fail-closed.
    for p in 0..p_cnt {
        if inverse_masses[p] == 0.0 || kinematic_mask[p] != 0 {
            continue;
        }
        let contact = selected_capsule_idx
            .zip(sel_chunks)
            .and_then(|(sel_idx, sel_rows)| (sel_idx[p] >= 0).then_some(&sel_rows[p]));
        let _ = derive_dynamic_particle_velocity_f32(pos_v[p], old_v[p], dt, contact)?;
    }
    for i in 0..pin_indices.len() {
        let pi = pin_indices[i] as usize;
        if inverse_masses[pi] != 0.0 && kinematic_mask[pi] != 0 {
            let _ = derive_pin_velocity_f32(&pin_chunks[i], dt)?;
        }
    }

    for p in 0..p_cnt {
        if inverse_masses[p] == 0.0 {
            vel_v[p] = [0.0, 0.0, 0.0];
            continue;
        }
        if kinematic_mask[p] != 0 {
            continue;
        }
        let contact = selected_capsule_idx
            .zip(sel_chunks)
            .and_then(|(sel_idx, sel_rows)| (sel_idx[p] >= 0).then_some(&sel_rows[p]));
        vel_v[p] = derive_dynamic_particle_velocity_f32(pos_v[p], old_v[p], dt, contact)?;
    }

    for i in 0..pin_indices.len() {
        let pi = pin_indices[i] as usize;
        if inverse_masses[pi] != 0.0 && kinematic_mask[pi] != 0 {
            vel_v[pi] = derive_pin_velocity_f32(&pin_chunks[i], dt)?;
        }
    }

    let (s_end, b_end, m_end) = (dist_counts[0], dist_counts[0] + dist_counts[1], total_dist);
    out_metrics_f32[0] = maximum_distance_error_f32(
        pos_v,
        &dist_pairs[0..s_end * 2],
        &dist_rest_lengths[0..s_end],
    );
    out_metrics_f32[1] = maximum_distance_error_f32(
        pos_v,
        &dist_pairs[s_end * 2..b_end * 2],
        &dist_rest_lengths[s_end..b_end],
    );
    out_metrics_f32[2] = maximum_distance_error_f32(
        pos_v,
        &dist_pairs[b_end * 2..m_end * 2],
        &dist_rest_lengths[b_end..m_end],
    );
    out_metrics_f32[3] = max_cap_pen;
    out_metrics_f32[4] = if self_cnt > 0 {
        maximum_self_collision_penetration_f32(pos_v, particle_radii.unwrap_or(&[]), self_pairs)
    } else {
        0.0
    };
    out_metrics_f32[5] = lambda_l1_simd_f32(&dist_lambdas[0..s_end]);
    out_metrics_f32[6] = lambda_l1_simd_f32(&dist_lambdas[s_end..b_end]);
    out_metrics_f32[7] = lambda_l1_simd_f32(&dist_lambdas[b_end..m_end]);
    out_metrics_f32[8] = lambda_l1_simd_f32(capsule_lambdas);
    out_metrics_f32[9] = lambda_l1_simd_f32(self_lambdas);
    Ok(p_cnt)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::xpbd_cloth_capsules::XPBD_FIXED_DT_F64;

    #[test]
    fn self_collision_separates_overlapping_pairs_and_fails_closed() {
        let (mut pos, inv_m, radii, kin, pairs, mut lam) = (
            [0.0_f32, 0.0, 0.0, 0.05, 0.0, 0.0],
            [1.0_f32, 1.0],
            [0.1_f32, 0.1],
            [0u8, 0],
            [0u32, 1],
            [0.0_f32],
        );
        assert_eq!(
            xpbd_solve_self_collision_f32(
                &mut pos,
                &inv_m,
                Some(&radii),
                0.0,
                &kin,
                &pairs,
                0.0,
                &mut lam,
                2
            )
            .unwrap(),
            1
        );
        let dist = hypot3_f64(
            f64::from(pos[3] - pos[0]),
            f64::from(pos[4] - pos[1]),
            f64::from(pos[5] - pos[2]),
        );
        assert!((dist - 0.2).abs() < 1e-5 && lam[0] > 0.0);

        let (mut pos_u, mut lam_u) = ([0.0_f32; 6], [0.0_f32]);
        assert_eq!(
            xpbd_solve_self_collision_f32(
                &mut pos_u, &inv_m, None, 0.12, &kin, &pairs, 0.0, &mut lam_u, 1
            )
            .unwrap(),
            1
        );
        let dist_u = hypot3_f64(
            f64::from(pos_u[3] - pos_u[0]),
            f64::from(pos_u[4] - pos_u[1]),
            f64::from(pos_u[5] - pos_u[2]),
        );
        assert!((dist_u - 0.12).abs() < 1e-5);

        let snap = pos;
        assert_eq!(
            xpbd_solve_self_collision_f32(
                &mut pos,
                &inv_m,
                Some(&radii),
                0.0,
                &kin,
                &[0, 9],
                0.0,
                &mut lam,
                1
            ),
            Err(Scene3dKernelError::OutOfBounds)
        );
        assert_eq!(
            xpbd_solve_self_collision_f32(
                &mut pos,
                &inv_m,
                Some(&radii),
                0.0,
                &kin,
                &pairs,
                f64::NAN,
                &mut lam,
                1
            ),
            Err(Scene3dKernelError::InvalidParameter)
        );
        assert_eq!(pos, snap);
    }

    #[test]
    fn finalize_derives_velocity_friction_pins_and_all_ten_metrics() {
        let dt = XPBD_FIXED_DT_F64;
        let old_pos = [0.0_f32, 0.0, 0.0, 1.0, 1.0, 0.0, 0.2, 0.0, 0.0];
        let pos = [0.0_f32, 0.0, 0.0, 1.25, 1.5, 0.0, 0.25, 0.0, 0.01];
        let (inv_m, radii, kin) = ([0.0_f32, 1.0, 1.0], [0.05_f32, 0.05, 0.05], [0u8, 1, 0]);
        let (pin_idx, pin_frames) = ([1u32], [1.0_f64, 1.0, 0.0, 1.25, 1.5, 0.0]);
        let (sel_idx, sel_f32) = (
            [-1i32, -1, 0],
            [
                0.0_f32, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
                0.01, 1.0, 0.0, 0.0, 1.0, 0.0, 1.2, 0.0,
            ],
        );
        let (mut vel, dist_pairs, dist_rest, dist_lam) = (
            [9.0_f32; 9],
            [0u32, 2, 1, 2],
            [0.2_f32, 1.0],
            [-0.5_f32, 0.25],
        );
        let (self_pairs, self_lam, cap_lam) = ([0u32, 2], [0.125_f32], [0.0_f32, 0.0, 0.75]);
        let caps = [
            0.0_f64, -0.01, -1.0, 0.0, -0.01, 1.0, 0.0, 0.0, -1.0, 0.0, 0.0, 1.0, 0.2, 1.0, 0.0,
        ];
        let mut metrics = [0.0_f32; XPBD_FINALIZE_METRICS_F32_LEN];

        assert_eq!(
            xpbd_finalize_velocity_friction_and_metrics_f32(
                &pos,
                &old_pos,
                &inv_m,
                Some(&radii),
                &kin,
                &pin_idx,
                &pin_frames,
                Some(&sel_idx),
                Some(&sel_f32),
                dt,
                &mut vel,
                &dist_pairs,
                &dist_rest,
                &dist_lam,
                [1, 1, 0],
                &self_pairs,
                &self_lam,
                &caps,
                &cap_lam,
                &mut metrics,
            )
            .unwrap(),
            3,
        );
        assert_eq!(&vel[0..3], &[0.0, 0.0, 0.0]);
        assert!((vel[3] - 30.0).abs() < 1e-4 && (vel[4] - 60.0).abs() < 1e-4);
        assert!((vel[6] - 6.0).abs() < 1e-4 && (vel[7] - 1.2).abs() < 1e-4 && vel[8].abs() < 1e-5);
        assert!((metrics[5] - 0.5).abs() < 1e-6 && (metrics[6] - 0.25).abs() < 1e-6);
        assert!((metrics[8] - 0.75).abs() < 1e-6 && (metrics[9] - 0.125).abs() < 1e-6);
        assert!(metrics[0] > 0.04 && metrics[3] < 1e-6 && metrics[4] == 0.0);
        assert_eq!(
            xpbd_finalize_velocity_friction_and_metrics_f32(
                &pos,
                &old_pos,
                &inv_m,
                Some(&radii),
                &kin,
                &pin_idx,
                &pin_frames,
                Some(&sel_idx),
                Some(&sel_f32),
                0.0,
                &mut vel,
                &dist_pairs,
                &dist_rest,
                &dist_lam,
                [1, 1, 0],
                &self_pairs,
                &self_lam,
                &caps,
                &cap_lam,
                &mut metrics,
            ),
            Err(Scene3dKernelError::InvalidParameter),
        );
    }

    #[test]
    fn finalize_fails_closed_without_partial_velocity_mutation_on_later_overflow() {
        let dt = XPBD_FIXED_DT_F64;
        // p=0 은 정상 동적 입자, p=1 은 (pos - old) / dt 가 f32::MAX 를 초과해 비유한 오버플로 유발
        let old_pos = [0.0_f32, 0.0, 0.0, -f32::MAX, 0.0, 0.0];
        let pos = [0.25_f32, -0.5, 0.75, f32::MAX, 0.0, 0.0];
        let (inv_m, kin) = ([1.0_f32, 1.0], [0u8, 0]);
        let initial_vel = [11.25_f32, -22.5, 33.75, 44.0, -55.0, 66.0];
        let mut vel = initial_vel;
        let initial_metrics = [1.5_f32; XPBD_FINALIZE_METRICS_F32_LEN];
        let mut metrics = initial_metrics;

        assert_eq!(
            xpbd_finalize_velocity_friction_and_metrics_f32(
                &pos,
                &old_pos,
                &inv_m,
                None,
                &kin,
                &[],
                &[],
                None,
                None,
                dt,
                &mut vel,
                &[],
                &[],
                &[],
                [0, 0, 0],
                &[],
                &[],
                &[],
                &[],
                &mut metrics,
            ),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert_eq!(&vel[0..3], &initial_vel[0..3]);
        assert_eq!(vel, initial_vel);
        assert_eq!(metrics, initial_metrics);

        // p=0 은 정상 동적 입자, p=1 은 키네마틱 핀 속도 오버플로 유발
        let pos_pin = [0.25_f32, -0.5, 0.75, 1.0, 0.0, 0.0];
        let old_pin = [0.0_f32, 0.0, 0.0, 1.0, 0.0, 0.0];
        let kin_pin = [0u8, 1];
        let pin_idx = [1u32];
        let pin_frames = [-1e38_f64, 0.0, 0.0, 1e38_f64, 0.0, 0.0];
        assert_eq!(
            xpbd_finalize_velocity_friction_and_metrics_f32(
                &pos_pin,
                &old_pin,
                &inv_m,
                None,
                &kin_pin,
                &pin_idx,
                &pin_frames,
                None,
                None,
                dt,
                &mut vel,
                &[],
                &[],
                &[],
                [0, 0, 0],
                &[],
                &[],
                &[],
                &[],
                &mut metrics,
            ),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert_eq!(&vel[0..3], &initial_vel[0..3]);
        assert_eq!(vel, initial_vel);
        assert_eq!(metrics, initial_metrics);
    }
}
