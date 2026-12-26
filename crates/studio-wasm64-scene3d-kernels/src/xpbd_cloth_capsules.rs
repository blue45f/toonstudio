//! XPBD 의상 거리 제약 · 스웹 캡슐 충돌 · 다중 패스 인체 캡슐 접촉 투영 커널.
//!
//! - 순수 안전 `#![forbid(unsafe_code)]`, `#![no_std] + alloc`, 외부 크레이트 의존성 0개.
//! - `cloth-xpbd-kernel.ts` 및 `studio-vrm-xpbd-garment-bake.ts`와 0-ULP 결정론으로
//!   일치하도록 `dt = 1/120`, `inv_dt_sq = 1/(dt*dt)`, `hypot3_f64`, 좌→우 부동소수 결합,
//!   `f32` 저장 규약을 그대로 따른다.

#![forbid(unsafe_code)]

use alloc::vec::Vec;

use crate::simd_math::hypot3_f64;
use crate::{clamp01_f64, Scene3dKernelError};

/// 고정 물리 스텝(`1 / 120`초)과 IEEE-754 `1 / (dt * dt)`.
pub const XPBD_FIXED_DT_F64: f64 = 1.0 / 120.0;
pub const XPBD_INV_DT_SQ_F64: f64 = 1.0 / (XPBD_FIXED_DT_F64 * XPBD_FIXED_DT_F64);
/// `cloth-xpbd-kernel.ts` 최소 거리 임계값 (`1e-8`).
pub const XPBD_MIN_DISTANCE_F64: f64 = 1e-8;
/// `studio-vrm-xpbd-garment-bake.ts` 최소 벡터 길이(`1e-6`) 및 제곱(`1e-12`).
pub const GARMENT_MIN_VECTOR_LEN_F64: f64 = 1e-6;
pub const GARMENT_MIN_VECTOR_LEN_SQ_F64: f64 =
    GARMENT_MIN_VECTOR_LEN_F64 * GARMENT_MIN_VECTOR_LEN_F64;

/// 스웹 캡슐 입력 stride (`prevHead(3), prevTail(3), curHead(3), curTail(3), radius, friction, compliance`).
pub const XPBD_SAMPLED_CAPSULE_F64_STRIDE: usize = 15;
/// 선택된 캡슐 접촉 출력 stride (`penetration, nx, ny, nz, friction, colliderVx, colliderVy, colliderVz`).
pub const XPBD_SELECTED_CONTACT_F32_STRIDE: usize = 8;
/// 인체 캡슐 접촉 투영 입력 stride (`currentHead(3), currentTail(3), radius`).
pub const XPBD_BODY_CAPSULE_F64_STRIDE: usize = 7;

/// 다중 패스 인체 캡슐 접촉 투영 요약 결과.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct XpbdBodyCapsuleProjectionSummary {
    pub max_displacement_m: f64,
    pub max_penetration_m: f64,
}

#[inline]
pub(crate) fn stable_pair_normal(a: u32, b: u32) -> [f64; 3] {
    let seed = (a.wrapping_add(1).wrapping_mul(73_856_093)
        ^ b.wrapping_add(1).wrapping_mul(19_349_663)) as i32;
    let axis = seed.unsigned_abs() % 3;
    let sign = if (seed & 4) == 0 { 1.0_f64 } else { -1.0_f64 };
    match axis {
        0 => [sign, 0.0, 0.0],
        1 => [0.0, sign, 0.0],
        _ => [0.0, 0.0, sign],
    }
}

fn closest_point_on_segment(
    p: [f64; 3],
    head: [f64; 3],
    tail: [f64; 3],
    min_len_sq: f64,
) -> ([f64; 3], f64) {
    let (sx, sy, sz) = (tail[0] - head[0], tail[1] - head[1], tail[2] - head[2]);
    let len_sq = sx * sx + sy * sy + sz * sz;
    let proj = if len_sq > min_len_sq {
        let dot = (p[0] - head[0]) * sx + (p[1] - head[1]) * sy + (p[2] - head[2]) * sz;
        clamp01_f64(dot / len_sq)
    } else {
        0.0
    };
    (
        [
            head[0] + sx * proj,
            head[1] + sy * proj,
            head[2] + sz * proj,
        ],
        proj,
    )
}

#[inline(never)]
pub(crate) fn all_finite_f32(values: &[f32]) -> bool {
    values.iter().all(|v| v.is_finite())
}

#[inline(never)]
pub(crate) fn all_nonneg_finite_f32(values: &[f32]) -> bool {
    values.iter().all(|&v| v.is_finite() && v >= 0.0)
}

#[inline(never)]
pub(crate) fn all_finite_f64(values: &[f64]) -> bool {
    values.iter().all(|v| v.is_finite())
}

/// 1) 순차 Gauss-Seidel XPBD 거리 제약 해결 (`cloth-xpbd-kernel.ts:solveDistanceConstraints` 동등).
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn xpbd_solve_distance_constraints_f32(
    positions: &mut [f32],
    inverse_masses: &[f32],
    kinematic_mask: &[u8],
    pairs: &[u32],
    rest_lengths: &[f32],
    compliances: Option<&[f32]>,
    uniform_compliance: f64,
    lambdas: &mut [f32],
    iterations: u32,
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let p_cnt = positions.len() / 3;
    let c_cnt = rest_lengths.len();
    if inverse_masses.len() != p_cnt
        || kinematic_mask.len() != p_cnt
        || pairs.len()
            != c_cnt
                .checked_mul(2)
                .ok_or(Scene3dKernelError::InvalidDimensions)?
        || lambdas.len() != c_cnt
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(comps) = compliances {
        if comps.len() != c_cnt {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        if !all_nonneg_finite_f32(comps) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    } else if !uniform_compliance.is_finite() || uniform_compliance < 0.0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if !uniform_compliance.is_finite()
        || !all_finite_f32(positions)
        || !all_nonneg_finite_f32(inverse_masses)
        || !all_nonneg_finite_f32(rest_lengths)
        || !all_finite_f32(lambdas)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    for &idx in pairs {
        if (idx as usize) >= p_cnt {
            return Err(Scene3dKernelError::OutOfBounds);
        }
    }
    if c_cnt == 0 || iterations == 0 {
        return Ok(0);
    }

    let (pos_v, _) = positions.as_chunks_mut::<3>();
    let (pair_chunks, _) = pairs.as_chunks::<2>();
    for _ in 0..iterations {
        for c in 0..c_cnt {
            let pair = pair_chunks[c];
            let rest_f = rest_lengths[c];
            let (a, b) = (pair[0], pair[1]);
            let (ai, bi) = (a as usize, b as usize);
            let (Some(&pa_f), Some(&pb_f)) = (pos_v.get(ai), pos_v.get(bi)) else {
                return Err(Scene3dKernelError::OutOfBounds);
            };
            let dx = f64::from(pb_f[0]) - f64::from(pa_f[0]);
            let dy = f64::from(pb_f[1]) - f64::from(pa_f[1]);
            let dz = f64::from(pb_f[2]) - f64::from(pa_f[2]);
            let distance = hypot3_f64(dx, dy, dz);
            let normal = if distance > XPBD_MIN_DISTANCE_F64 {
                [dx / distance, dy / distance, dz / distance]
            } else {
                stable_pair_normal(a, b)
            };
            let weight_a = if kinematic_mask.get(ai).copied().unwrap_or(1) == 0 {
                f64::from(inverse_masses.get(ai).copied().unwrap_or(0.0))
            } else {
                0.0
            };
            let weight_b = if kinematic_mask.get(bi).copied().unwrap_or(1) == 0 {
                f64::from(inverse_masses.get(bi).copied().unwrap_or(0.0))
            } else {
                0.0
            };
            let weight_sum = weight_a + weight_b;
            if weight_sum == 0.0 {
                continue;
            }
            let compliance = match compliances {
                Some(slice) => f64::from(slice.get(c).copied().unwrap_or(0.0)),
                None => uniform_compliance,
            };
            let alpha_tilde = compliance * XPBD_INV_DT_SQ_F64;
            let prev_lambda = f64::from(lambdas[c]);
            let delta_lambda = (-(distance - f64::from(rest_f)) - alpha_tilde * prev_lambda)
                / (weight_sum + alpha_tilde);
            lambdas[c] = (prev_lambda + delta_lambda) as f32;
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
    Ok(c_cnt)
}

/// 평탄 사전계산 스웹 캡슐 스트라이드 (`head[9] + seg[9] + len_sq[3] + radius[1] = 22`).
pub(crate) const XPBD_PRECOMPUTED_CAPSULE_F64_STRIDE: usize = 22;

#[inline(never)]
pub(crate) fn build_precomputed_capsules(
    cap_chunks: &[[f64; XPBD_SAMPLED_CAPSULE_F64_STRIDE]],
) -> Result<Vec<f64>, Scene3dKernelError> {
    let total = cap_chunks
        .len()
        .checked_mul(XPBD_PRECOMPUTED_CAPSULE_F64_STRIDE)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let mut pre_caps = Vec::new();
    pre_caps
        .try_reserve_exact(total)
        .map_err(|_| Scene3dKernelError::AllocationFailed)?;
    for cap in cap_chunks {
        let (prev_h, prev_t) = ([cap[0], cap[1], cap[2]], [cap[3], cap[4], cap[5]]);
        let (cur_h, cur_t) = ([cap[6], cap[7], cap[8]], [cap[9], cap[10], cap[11]]);
        let mut head = [0.0_f64; 9];
        let mut seg = [0.0_f64; 9];
        let mut len_sq = [0.0_f64; 3];
        for (k, alpha) in [0.0_f64, 0.5_f64, 1.0_f64].into_iter().enumerate() {
            let h = [
                prev_h[0] + (cur_h[0] - prev_h[0]) * alpha,
                prev_h[1] + (cur_h[1] - prev_h[1]) * alpha,
                prev_h[2] + (cur_h[2] - prev_h[2]) * alpha,
            ];
            let t = [
                prev_t[0] + (cur_t[0] - prev_t[0]) * alpha,
                prev_t[1] + (cur_t[1] - prev_t[1]) * alpha,
                prev_t[2] + (cur_t[2] - prev_t[2]) * alpha,
            ];
            let s = [t[0] - h[0], t[1] - h[1], t[2] - h[2]];
            let b = k * 3;
            head[b] = h[0];
            head[b + 1] = h[1];
            head[b + 2] = h[2];
            seg[b] = s[0];
            seg[b + 1] = s[1];
            seg[b + 2] = s[2];
            len_sq[k] = s[0] * s[0] + s[1] * s[1] + s[2] * s[2];
        }
        pre_caps.extend_from_slice(&head);
        pre_caps.extend_from_slice(&seg);
        pre_caps.extend_from_slice(&len_sq);
        pre_caps.push(cap[12]);
    }
    Ok(pre_caps)
}

#[inline]
pub(crate) fn capsule_best_distance(
    p: [f64; 3],
    pre: &[f64; XPBD_PRECOMPUTED_CAPSULE_F64_STRIDE],
) -> (f64, [f64; 3], f64) {
    let (mut best_dist, mut best_d, mut best_proj) = (f64::INFINITY, [0.0_f64; 3], 0.0_f64);
    for k in 0..3 {
        let b = k * 3;
        let h = [pre[b], pre[b + 1], pre[b + 2]];
        let s = [pre[9 + b], pre[10 + b], pre[11 + b]];
        let l2 = pre[18 + k];
        let proj = if l2 > XPBD_MIN_DISTANCE_F64 {
            let dot = (p[0] - h[0]) * s[0] + (p[1] - h[1]) * s[1] + (p[2] - h[2]) * s[2];
            clamp01_f64(dot / l2)
        } else {
            0.0
        };
        let d = [
            p[0] - (h[0] + s[0] * proj),
            p[1] - (h[1] + s[1] * proj),
            p[2] - (h[2] + s[2] * proj),
        ];
        let dist = hypot3_f64(d[0], d[1], d[2]);
        if dist < best_dist {
            best_dist = dist;
            best_d = d;
            best_proj = proj;
        }
    }
    (best_dist, best_d, best_proj)
}

#[inline]
fn capsule_velocity_at_proj(cap: &[f64; XPBD_SAMPLED_CAPSULE_F64_STRIDE], proj: f64) -> [f64; 3] {
    [
        ((cap[6] + (cap[9] - cap[6]) * proj) - (cap[0] + (cap[3] - cap[0]) * proj))
            / XPBD_FIXED_DT_F64,
        ((cap[7] + (cap[10] - cap[7]) * proj) - (cap[1] + (cap[4] - cap[1]) * proj))
            / XPBD_FIXED_DT_F64,
        ((cap[8] + (cap[11] - cap[8]) * proj) - (cap[2] + (cap[5] - cap[2]) * proj))
            / XPBD_FIXED_DT_F64,
    ]
}

/// 2) 3점 샘플링(`0, 0.5, 1`) 스웹 캡슐 충돌 해결 (`cloth-xpbd-kernel.ts:solveCapsules` 동등).
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn xpbd_solve_sampled_capsules_f32(
    positions: &mut [f32],
    inverse_masses: &[f32],
    particle_radii: &[f32],
    kinematic_mask: &[u8],
    capsules_f64: &[f64],
    lambdas: &mut [f32],
    contact_mask: &mut [u8],
    selected_capsule_idx: &mut [i32],
    selected_contact_f32: &mut [f32],
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3)
        || !capsules_f64
            .len()
            .is_multiple_of(XPBD_SAMPLED_CAPSULE_F64_STRIDE)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let p_cnt = positions.len() / 3;
    let c_cnt = capsules_f64.len() / XPBD_SAMPLED_CAPSULE_F64_STRIDE;
    let lam_len = p_cnt
        .checked_mul(c_cnt)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let sel_f32_len = p_cnt
        .checked_mul(XPBD_SELECTED_CONTACT_F32_STRIDE)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if inverse_masses.len() != p_cnt
        || particle_radii.len() != p_cnt
        || kinematic_mask.len() != p_cnt
        || lambdas.len() != lam_len
        || contact_mask.len() != lam_len
        || selected_capsule_idx.len() != p_cnt
        || selected_contact_f32.len() != sel_f32_len
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !all_finite_f32(positions)
        || !all_nonneg_finite_f32(inverse_masses)
        || !all_nonneg_finite_f32(particle_radii)
        || !all_finite_f64(capsules_f64)
        || !all_finite_f32(lambdas)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let (cap_chunks, _) = capsules_f64.as_chunks::<XPBD_SAMPLED_CAPSULE_F64_STRIDE>();
    for cap in cap_chunks {
        if cap[12] < 0.0 || cap[13] < 0.0 || cap[13] > 1.0 || cap[14] < 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    let (sel_chunks, _) = selected_contact_f32.as_chunks_mut::<XPBD_SELECTED_CONTACT_F32_STRIDE>();
    for p in 0..p_cnt {
        if selected_capsule_idx[p] >= 0 && !sel_chunks[p][0].is_finite() {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    if p_cnt == 0 || c_cnt == 0 {
        return Ok(p_cnt);
    }

    let pre_caps_raw = build_precomputed_capsules(cap_chunks)?;
    let (pre_caps, _) = pre_caps_raw.as_chunks::<XPBD_PRECOMPUTED_CAPSULE_F64_STRIDE>();

    let (pos_v, _) = positions.as_chunks_mut::<3>();
    for p in 0..p_cnt {
        let weight = if kinematic_mask[p] == 0 {
            f64::from(inverse_masses[p])
        } else {
            0.0
        };
        if weight == 0.0 {
            continue;
        }
        let p_rad = f64::from(particle_radii[p]);
        let row_base = p * c_cnt;
        for ci in 0..c_cnt {
            let cap = &cap_chunks[ci];
            let pre = &pre_caps[ci];
            let pt = [
                f64::from(pos_v[p][0]),
                f64::from(pos_v[p][1]),
                f64::from(pos_v[p][2]),
            ];
            let (best_dist, best_d, best_proj) = capsule_best_distance(pt, pre);
            let min_dist = pre[21] + p_rad;
            let penetration = if best_dist > XPBD_MIN_DISTANCE_F64 {
                min_dist - best_dist
            } else {
                min_dist
            };
            let prev_lambda = f64::from(lambdas[row_base + ci]);
            if penetration <= 0.0 && prev_lambda == 0.0 {
                continue;
            }
            let normal = if best_dist > XPBD_MIN_DISTANCE_F64 {
                [
                    best_d[0] / best_dist,
                    best_d[1] / best_dist,
                    best_d[2] / best_dist,
                ]
            } else {
                stable_pair_normal(p as u32, (ci as u32).wrapping_add(1_000_000))
            };
            let alpha_tilde = cap[14] * XPBD_INV_DT_SQ_F64;
            let unclamped = (penetration - alpha_tilde * prev_lambda) / (weight + alpha_tilde);
            let raw_next = prev_lambda + unclamped;
            let next_lambda = if raw_next > 0.0 { raw_next } else { 0.0 };
            let delta_lambda = next_lambda - prev_lambda;
            lambdas[row_base + ci] = next_lambda as f32;
            pos_v[p][0] = (pt[0] + weight * normal[0] * delta_lambda) as f32;
            pos_v[p][1] = (pt[1] + weight * normal[1] * delta_lambda) as f32;
            pos_v[p][2] = (pt[2] + weight * normal[2] * delta_lambda) as f32;
            if penetration > 0.0 {
                contact_mask[row_base + ci] = 1;
                let prev_idx = selected_capsule_idx[p];
                let prev_pen = f64::from(sel_chunks[p][0]);
                let ci_i32 = ci as i32;
                if prev_idx < 0
                    || penetration > prev_pen
                    || (penetration == prev_pen && ci_i32 < prev_idx)
                {
                    let vel = capsule_velocity_at_proj(cap, best_proj);
                    selected_capsule_idx[p] = ci_i32;
                    sel_chunks[p] = [
                        penetration as f32,
                        normal[0] as f32,
                        normal[1] as f32,
                        normal[2] as f32,
                        cap[13] as f32,
                        vel[0] as f32,
                        vel[1] as f32,
                        vel[2] as f32,
                    ];
                }
            }
        }
    }
    Ok(p_cnt)
}

/// 3) 다중 패스 인체 캡슐 접촉 투영 + 캡슐별 최종 관통량 통합 측정.
///
/// `studio-vrm-xpbd-garment-bake.ts`의 `projectParticleContacts` + `finalPenetrationByCapsule`과 동등하다.
#[allow(clippy::too_many_arguments)]
pub fn xpbd_project_body_capsule_contacts_f32(
    positions: &mut [f32],
    pinned_mask: &[u8],
    particle_radii: &[f32],
    capsules_f64: &[f64],
    fallback_dir: [f64; 3],
    passes: u32,
    out_per_capsule_pen_f32: &mut [f32],
) -> Result<XpbdBodyCapsuleProjectionSummary, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3)
        || !capsules_f64
            .len()
            .is_multiple_of(XPBD_BODY_CAPSULE_F64_STRIDE)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let p_cnt = positions.len() / 3;
    let c_cnt = capsules_f64.len() / XPBD_BODY_CAPSULE_F64_STRIDE;
    if pinned_mask.len() != p_cnt
        || particle_radii.len() != p_cnt
        || out_per_capsule_pen_f32.len() != c_cnt
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !all_finite_f32(positions)
        || !all_nonneg_finite_f32(particle_radii)
        || !all_finite_f64(capsules_f64)
        || !all_finite_f64(&fallback_dir)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let (cap_chunks, _) = capsules_f64.as_chunks::<XPBD_BODY_CAPSULE_F64_STRIDE>();
    for cap in cap_chunks {
        if cap[6] < 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }

    out_per_capsule_pen_f32.fill(0.0);
    if p_cnt == 0 {
        return Ok(XpbdBodyCapsuleProjectionSummary {
            max_displacement_m: 0.0,
            max_penetration_m: 0.0,
        });
    }

    let mut original = Vec::new();
    original
        .try_reserve_exact(positions.len())
        .map_err(|_| Scene3dKernelError::AllocationFailed)?;
    original.extend_from_slice(positions);

    let (pos_v, _) = positions.as_chunks_mut::<3>();
    for _ in 0..passes {
        for p in 0..p_cnt {
            if pinned_mask[p] != 0 {
                continue;
            }
            let p_rad = f64::from(particle_radii[p]);
            for cap in cap_chunks {
                let pt = [
                    f64::from(pos_v[p][0]),
                    f64::from(pos_v[p][1]),
                    f64::from(pos_v[p][2]),
                ];
                let target = cap[6] + p_rad;
                let (closest, _) = closest_point_on_segment(
                    pt,
                    [cap[0], cap[1], cap[2]],
                    [cap[3], cap[4], cap[5]],
                    GARMENT_MIN_VECTOR_LEN_SQ_F64,
                );
                let (dx, dy, dz) = (pt[0] - closest[0], pt[1] - closest[1], pt[2] - closest[2]);
                let dist = hypot3_f64(dx, dy, dz);
                if dist >= target {
                    continue;
                }
                let dir = if dist > GARMENT_MIN_VECTOR_LEN_F64 {
                    [dx / dist, dy / dist, dz / dist]
                } else {
                    fallback_dir
                };
                pos_v[p][0] = (closest[0] + dir[0] * target) as f32;
                pos_v[p][1] = (closest[1] + dir[1] * target) as f32;
                pos_v[p][2] = (closest[2] + dir[2] * target) as f32;
            }
        }
    }

    let mut per_capsule_max = Vec::new();
    per_capsule_max
        .try_reserve_exact(c_cnt)
        .map_err(|_| Scene3dKernelError::AllocationFailed)?;
    per_capsule_max.resize(c_cnt, 0.0_f64);
    let (mut max_displacement_m, mut max_penetration_m) = (0.0_f64, 0.0_f64);
    let (orig_v, _) = original.as_chunks::<3>();

    for p in 0..p_cnt {
        if pinned_mask[p] != 0 {
            continue;
        }
        let pt = [
            f64::from(pos_v[p][0]),
            f64::from(pos_v[p][1]),
            f64::from(pos_v[p][2]),
        ];
        let disp = hypot3_f64(
            pt[0] - f64::from(orig_v[p][0]),
            pt[1] - f64::from(orig_v[p][1]),
            pt[2] - f64::from(orig_v[p][2]),
        );
        if disp > max_displacement_m {
            max_displacement_m = disp;
        }
        let p_rad = f64::from(particle_radii[p]);
        for ci in 0..c_cnt {
            let cap = &cap_chunks[ci];
            let (closest, _) = closest_point_on_segment(
                pt,
                [cap[0], cap[1], cap[2]],
                [cap[3], cap[4], cap[5]],
                GARMENT_MIN_VECTOR_LEN_SQ_F64,
            );
            let dist = hypot3_f64(pt[0] - closest[0], pt[1] - closest[1], pt[2] - closest[2]);
            let pen = cap[6] + p_rad - dist;
            if pen > max_penetration_m {
                max_penetration_m = pen;
            }
            if pen > per_capsule_max[ci] {
                per_capsule_max[ci] = pen;
            }
        }
    }

    for ci in 0..c_cnt {
        out_per_capsule_pen_f32[ci] = (if per_capsule_max[ci] > 0.0 {
            per_capsule_max[ci]
        } else {
            0.0
        }) as f32;
    }
    Ok(XpbdBodyCapsuleProjectionSummary {
        max_displacement_m,
        max_penetration_m: if max_penetration_m > 0.0 {
            max_penetration_m
        } else {
            0.0
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inv_dt_sq_and_stable_normal_match_reference() {
        let dt = 1.0_f64 / 120.0_f64;
        assert_eq!(
            XPBD_INV_DT_SQ_F64.to_bits(),
            (1.0_f64 / (dt * dt)).to_bits()
        );
        assert_eq!(XPBD_FIXED_DT_F64.to_bits(), 0x3f81_1111_1111_1111);
        let n = stable_pair_normal(0, 1);
        assert_eq!(n, stable_pair_normal(0, 1));
        assert_eq!(n[0].abs() + n[1].abs() + n[2].abs(), 1.0);
    }

    #[test]
    fn distance_constraints_converge_and_reject_oob_and_nan() {
        let (inv_m, kin, pairs, rest) = ([0.0_f32, 1.0], [0u8, 0], [0u32, 1], [1.0_f32]);
        let (mut pos, mut lam) = ([0.0_f32, 0.0, 0.0, 2.0, 0.0, 0.0], [0.0_f32]);
        assert_eq!(
            xpbd_solve_distance_constraints_f32(
                &mut pos, &inv_m, &kin, &pairs, &rest, None, 0.0, &mut lam, 4
            )
            .unwrap(),
            1
        );
        assert!((pos[3] - 1.0).abs() < 1e-6 && pos[0] == 0.0 && lam[0] < 0.0);

        let (mut pos2, mut lam2, comps) =
            ([0.0_f32, 0.0, 0.0, 2.0, 0.0, 0.0], [0.0_f32], [0.001_f32]);
        assert_eq!(
            xpbd_solve_distance_constraints_f32(
                &mut pos2,
                &inv_m,
                &kin,
                &pairs,
                &rest,
                Some(&comps),
                0.0,
                &mut lam2,
                1
            )
            .unwrap(),
            1
        );
        assert!(pos2[3] > 1.0 && pos2[3] < 2.0);

        let snap = pos2;
        assert_eq!(
            xpbd_solve_distance_constraints_f32(
                &mut pos2,
                &inv_m,
                &kin,
                &[0, 9],
                &rest,
                None,
                0.0,
                &mut lam2,
                1
            ),
            Err(Scene3dKernelError::OutOfBounds)
        );
        assert_eq!(pos2, snap);
        assert_eq!(
            xpbd_solve_distance_constraints_f32(
                &mut pos2,
                &inv_m,
                &kin,
                &pairs,
                &rest,
                None,
                f64::NAN,
                &mut lam2,
                1
            ),
            Err(Scene3dKernelError::InvalidParameter)
        );
    }

    #[test]
    fn sampled_capsules_resolve_penetration_and_record_selected_contact() {
        let mut pos = [0.05_f32, 0.0, 0.0, 0.5, 0.0, 0.0];
        let (inv_m, radii, kin) = ([1.0_f32, 1.0], [0.05_f32, 0.05], [0u8, 0]);
        let caps = [
            0.0_f64, -0.5, 0.0, 0.0, 0.5, 0.0, 0.02, -0.5, 0.0, 0.02, 0.5, 0.0, 0.2, 0.5, 0.0,
        ];
        let (mut lam, mut mask, mut sel_idx, mut sel_f32) =
            ([0.0_f32; 2], [0u8; 2], [-1i32; 2], [0.0_f32; 16]);
        assert_eq!(
            xpbd_solve_sampled_capsules_f32(
                &mut pos,
                &inv_m,
                &radii,
                &kin,
                &caps,
                &mut lam,
                &mut mask,
                &mut sel_idx,
                &mut sel_f32
            )
            .unwrap(),
            2
        );
        assert!(pos[0] >= 0.249 && mask == [1, 0] && sel_idx == [0, -1]);
        assert!((sel_f32[4] - 0.5).abs() < 1e-6 && (sel_f32[5] - 2.4).abs() < 1e-4);

        let mut bad_caps = caps;
        bad_caps[12] = f64::NAN;
        assert_eq!(
            xpbd_solve_sampled_capsules_f32(
                &mut pos,
                &inv_m,
                &radii,
                &kin,
                &bad_caps,
                &mut lam,
                &mut mask,
                &mut sel_idx,
                &mut sel_f32
            ),
            Err(Scene3dKernelError::InvalidParameter)
        );
    }

    #[test]
    fn body_capsule_projection_eliminates_penetration_and_respects_pins() {
        let mut pos = [0.0_f32, 0.0, 0.0, 0.02, 0.0, 0.0];
        let (pinned, radii, caps) = (
            [1u8, 0],
            [0.01_f32, 0.01],
            [0.0_f64, -0.5, 0.0, 0.0, 0.5, 0.0, 0.1],
        );
        let mut per_cap = [0.0_f32; 1];
        let summary = xpbd_project_body_capsule_contacts_f32(
            &mut pos,
            &pinned,
            &radii,
            &caps,
            [1.0, 0.0, 0.0],
            8,
            &mut per_cap,
        )
        .unwrap();
        assert_eq!(&pos[0..3], &[0.0, 0.0, 0.0]);
        assert!(
            (pos[3] - 0.11).abs() < 1e-6 && summary.max_penetration_m <= 1e-6 && per_cap[0] <= 1e-6
        );
        assert!((summary.max_displacement_m - 0.09).abs() < 1e-5);
        assert_eq!(
            xpbd_project_body_capsule_contacts_f32(
                &mut pos,
                &pinned,
                &radii,
                &caps,
                [f64::NAN, 0.0, 0.0],
                8,
                &mut per_cap
            ),
            Err(Scene3dKernelError::InvalidParameter)
        );
    }
}
