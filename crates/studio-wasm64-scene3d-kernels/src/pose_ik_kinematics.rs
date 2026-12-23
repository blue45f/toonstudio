//! 배치 Two-Bone 해석적 IK 및 반각 Slerp 트위스트 · 4분절 시선(LookAt) 분배 커널.
//!
//! - `solve_batch_two_bone_ik_f32`: 다중 사지(팔·다리·발 접지) 해석적 2-본 IK + 폴 롤 모드 `0/1/2` + 단위 사원수 출력.
//! - `distribute_quat_twist_and_gaze_f32`: `character-pose-rig-kinematics.ts` 반각 Slerp 트위스트 분배 및
//!   `character-stage-ik-duo-solver.ts` 4분절 시선(spine/neck/head/eyes) 일괄 회전 계산.
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use crate::scalar_clamp_sort::clamp_f64;
use crate::simd_math::{acos_f64, atan2_f64, hypot_f64, sqrt_f64};
use crate::{sin_cos_f64, Scene3dKernelError};

/// 사지 입력 stride (16 × f32):
/// `[root(3), pole(3), target(3), upper_len, lower_len, pole_roll_mode(0|1|2), floor_y, foot_sole_offset, flags, soft_ratio]`.
pub const IK_LIMB_IN_STRIDE: usize = 16;

/// 사지 출력 stride (18 × f32):
/// `[mid(3), end(3), upper_quat(4), lower_quat(4), bend_angle_rad, target_error, clamped_target_y, status_bits]`.
pub const IK_LIMB_OUT_STRIDE: usize = 18;

/// `solve_batch_two_bone_ik_f32` 입력 플래그 비트.
pub const IK_FLAG_CLAMP_FLOOR: u32 = 1 << 0;
pub const IK_FLAG_SOFT_EXTENSION: u32 = 1 << 1;

/// `solve_batch_two_bone_ik_f32` 출력 상태 비트.
pub const IK_STATUS_REACHABLE: u32 = 1 << 0;
pub const IK_STATUS_FLOOR_CLAMPED: u32 = 1 << 1;
pub const IK_STATUS_SOFT_CLAMPED: u32 = 1 << 2;

/// 트위스트 입력 stride (`[qx, qy, qz, qw, weight]`).
pub const TWIST_IN_STRIDE: usize = 5;
/// 트위스트 출력 stride (`[qx, qy, qz, qw]`).
pub const TWIST_OUT_STRIDE: usize = 4;

/// 4분절 시선 입력 stride (`[head_x, head_y, head_z, target_x, target_y, target_z]`).
pub const GAZE_IN_STRIDE: usize = 6;
/// 4분절 시선 출력 stride (27 × f32):
/// `[raw_yaw_deg, raw_pitch_deg, in_comfort_cone,
///   spine_yaw, spine_pitch, neck_yaw, neck_pitch, head_yaw, head_pitch, eyes_yaw, eyes_pitch,
///   spine_quat(4), neck_quat(4), head_quat(4), eyes_quat(4)]`.
pub const GAZE_OUT_STRIDE: usize = 27;

const ZERO_EPS: f64 = 1e-12;
const DEG_TO_RAD: f64 = core::f64::consts::PI / 180.0;
const RAD_TO_DEG: f64 = 180.0 / core::f64::consts::PI;

#[inline]
fn v3_sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
fn v3_dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn v3_cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
fn v3_len(v: [f64; 3]) -> f64 {
    sqrt_f64(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
}

#[inline]
fn v3_norm(v: [f64; 3], fallback: [f64; 3]) -> [f64; 3] {
    let len = v3_len(v);
    if len > ZERO_EPS {
        let inv = 1.0 / len;
        [v[0] * inv, v[1] * inv, v[2] * inv]
    } else {
        fallback
    }
}

#[inline]
fn quat_norm(q: [f64; 4]) -> [f64; 4] {
    let len = sqrt_f64(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
    if len > ZERO_EPS {
        let inv = 1.0 / len;
        [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv]
    } else {
        [0.0, 0.0, 0.0, 1.0]
    }
}

#[inline]
fn quat_mul(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    [
        a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
        a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
        a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

#[inline]
fn quat_rotate(q: [f64; 4], v: [f64; 3]) -> [f64; 3] {
    let tx = 2.0 * (q[1] * v[2] - q[2] * v[1]);
    let ty = 2.0 * (q[2] * v[0] - q[0] * v[2]);
    let tz = 2.0 * (q[0] * v[1] - q[1] * v[0]);
    [
        v[0] + q[3] * tx + q[1] * tz - q[2] * ty,
        v[1] + q[3] * ty + q[2] * tx - q[0] * tz,
        v[2] + q[3] * tz + q[0] * ty - q[1] * tx,
    ]
}

#[inline]
fn quat_from_unit_vectors(from: [f64; 3], to: [f64; 3]) -> [f64; 4] {
    let f = v3_norm(from, [0.0, -1.0, 0.0]);
    let t = v3_norm(to, [0.0, -1.0, 0.0]);
    let mut r = v3_dot(f, t) + 1.0;
    let (x, y, z) = if r < ZERO_EPS {
        r = 0.0;
        if f[0].abs() > f[2].abs() {
            (-f[1], f[0], 0.0)
        } else {
            (0.0, -f[2], f[1])
        }
    } else {
        let c = v3_cross(f, t);
        (c[0], c[1], c[2])
    };
    quat_norm([x, y, z, r])
}

/// 본 방향(`bone_dir`, 기본 `-Y` 축 매핑)과 폴 법선(`pole_dir`, `+Z` 정렬)으로부터
/// 트위스트가 안정된 단위 사원수를 생성한다.
#[inline]
fn quat_from_bone_and_pole(bone_dir: [f64; 3], pole_dir: [f64; 3]) -> [f64; 4] {
    let swing = quat_from_unit_vectors([0.0, -1.0, 0.0], bone_dir);
    let local_z = quat_rotate(swing, [0.0, 0.0, 1.0]);
    let proj_cur = v3_sub(local_z, [
        bone_dir[0] * v3_dot(local_z, bone_dir),
        bone_dir[1] * v3_dot(local_z, bone_dir),
        bone_dir[2] * v3_dot(local_z, bone_dir),
    ]);
    let proj_tgt = v3_sub(pole_dir, [
        bone_dir[0] * v3_dot(pole_dir, bone_dir),
        bone_dir[1] * v3_dot(pole_dir, bone_dir),
        bone_dir[2] * v3_dot(pole_dir, bone_dir),
    ]);
    let cur_len = v3_len(proj_cur);
    let tgt_len = v3_len(proj_tgt);
    if cur_len <= 1e-6 || tgt_len <= 1e-6 {
        return swing;
    }
    let a = [proj_cur[0] / cur_len, proj_cur[1] / cur_len, proj_cur[2] / cur_len];
    let b = [proj_tgt[0] / tgt_len, proj_tgt[1] / tgt_len, proj_tgt[2] / tgt_len];
    let cos_a = clamp_f64(v3_dot(a, b), -1.0, 1.0);
    let sin_a = v3_dot(v3_cross(a, b), bone_dir);
    let half = atan2_f64(sin_a, cos_a) * 0.5;
    let (sh, ch) = sin_cos_f64(half);
    let twist = [bone_dir[0] * sh, bone_dir[1] * sh, bone_dir[2] * sh, ch];
    quat_norm(quat_mul(twist, swing))
}

#[inline]
fn quat_from_yaw_pitch_deg(yaw_deg: f64, pitch_deg: f64) -> [f64; 4] {
    let (sy, cy) = sin_cos_f64(yaw_deg * DEG_TO_RAD * 0.5);
    let (sp, cp) = sin_cos_f64(pitch_deg * DEG_TO_RAD * 0.5);
    // YXZ (yaw around Y, then pitch around X)
    quat_norm([cy * sp, sy * cp, -sy * sp, cy * cp])
}

/// 1) 다중 사지(팔·다리·발 접지) 배치 해석적 2-본 IK 솔버 (폴 롤 모드 `0/1/2` + 단위 사원수 출력).
pub fn solve_batch_two_bone_ik_f32(
    limbs_in: &[f32],
    limbs_out: &mut [f32],
) -> Result<usize, Scene3dKernelError> {
    if !limbs_in.len().is_multiple_of(IK_LIMB_IN_STRIDE)
        || !limbs_out.len().is_multiple_of(IK_LIMB_OUT_STRIDE)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let limb_count = limbs_in.len() / IK_LIMB_IN_STRIDE;
    if limbs_out.len() / IK_LIMB_OUT_STRIDE < limb_count {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    for i in 0..limb_count {
        let s = i * IK_LIMB_IN_STRIDE;
        let d = i * IK_LIMB_OUT_STRIDE;
        let inp = &limbs_in[s..s + IK_LIMB_IN_STRIDE];
        if !inp.iter().all(|v| v.is_finite()) {
            return Err(Scene3dKernelError::InvalidParameter);
        }

        let root = [f64::from(inp[0]), f64::from(inp[1]), f64::from(inp[2])];
        let pole = [f64::from(inp[3]), f64::from(inp[4]), f64::from(inp[5])];
        let mut target = [f64::from(inp[6]), f64::from(inp[7]), f64::from(inp[8])];
        let upper_len = f64::from(inp[9]);
        let lower_len = f64::from(inp[10]);
        if upper_len <= 1e-6 || lower_len <= 1e-6 {
            return Err(Scene3dKernelError::InvalidParameter);
        }

        let pole_roll_mode = ((inp[11] + 0.5) as i32).rem_euclid(3) as u32;
        let floor_y = f64::from(inp[12]);
        let foot_sole_offset = f64::from(inp[13]);
        let flags = inp[14].max(0.0) as u32;
        let soft_ratio_raw = f64::from(inp[15]);

        let mut status = 0u32;
        if (flags & IK_FLAG_CLAMP_FLOOR) != 0 {
            let min_y = floor_y + foot_sole_offset;
            if target[1] < min_y {
                target[1] = min_y;
                status |= IK_STATUS_FLOOR_CLAMPED;
            }
        }

        let total_len = upper_len + lower_len;
        let min_reach = (upper_len - lower_len).abs().max(1e-4);
        let max_reach = if (flags & IK_FLAG_SOFT_EXTENSION) != 0
            && soft_ratio_raw > 0.5
            && soft_ratio_raw < 1.0
        {
            total_len * soft_ratio_raw
        } else {
            (total_len - 1e-5).max(min_reach)
        };

        let delta = v3_sub(target, root);
        let dist = v3_len(delta);
        if dist <= total_len + 1e-5 && dist >= min_reach - 1e-5 {
            status |= IK_STATUS_REACHABLE;
        }
        if dist > max_reach {
            status |= IK_STATUS_SOFT_CLAMPED;
        }
        let clamped_dist = clamp_f64(dist, min_reach, max_reach);
        let dir = v3_norm(delta, [0.0, -1.0, 0.0]);

        let cos_root = clamp_f64(
            (upper_len * upper_len + clamped_dist * clamped_dist - lower_len * lower_len)
                / (2.0 * upper_len * clamped_dist),
            -1.0,
            1.0,
        );
        let sin_root = sqrt_f64((1.0 - cos_root * cos_root).max(0.0));
        let cos_mid = clamp_f64(
            (upper_len * upper_len + lower_len * lower_len - clamped_dist * clamped_dist)
                / (2.0 * upper_len * lower_len),
            -1.0,
            1.0,
        );
        let bend_angle_rad = core::f64::consts::PI - acos_f64(cos_mid);

        let to_pole = v3_sub(pole, root);
        let proj = v3_dot(to_pole, dir);
        let mut bend_normal = [
            to_pole[0] - dir[0] * proj,
            to_pole[1] - dir[1] * proj,
            to_pole[2] - dir[2] * proj,
        ];
        if v3_len(bend_normal) < 1e-5 {
            let up = if dir[1].abs() < 0.9 {
                [0.0, 1.0, 0.0]
            } else {
                [1.0, 0.0, 0.0]
            };
            bend_normal = v3_cross(dir, up);
        }
        let base_bend = v3_norm(bend_normal, [0.0, 0.0, 1.0]);
        // 폴 롤 모드: 0 = 0°, 1 = +90° (dir 축 회전), 2 = +180° 반전
        let bend_dir = match pole_roll_mode {
            1 => v3_norm(v3_cross(dir, base_bend), base_bend),
            2 => [-base_bend[0], -base_bend[1], -base_bend[2]],
            _ => base_bend,
        };

        let mid = [
            root[0] + dir[0] * (upper_len * cos_root) + bend_dir[0] * (upper_len * sin_root),
            root[1] + dir[1] * (upper_len * cos_root) + bend_dir[1] * (upper_len * sin_root),
            root[2] + dir[2] * (upper_len * cos_root) + bend_dir[2] * (upper_len * sin_root),
        ];
        let end = [
            root[0] + dir[0] * clamped_dist,
            root[1] + dir[1] * clamped_dist,
            root[2] + dir[2] * clamped_dist,
        ];
        let target_error = v3_len(v3_sub(end, target));

        let upper_dir = v3_norm(v3_sub(mid, root), dir);
        let lower_dir = v3_norm(v3_sub(end, mid), dir);
        let upper_q = quat_from_bone_and_pole(upper_dir, bend_dir);
        let lower_q = quat_from_bone_and_pole(lower_dir, bend_dir);

        let out = &mut limbs_out[d..d + IK_LIMB_OUT_STRIDE];
        out[0] = mid[0] as f32;
        out[1] = mid[1] as f32;
        out[2] = mid[2] as f32;
        out[3] = end[0] as f32;
        out[4] = end[1] as f32;
        out[5] = end[2] as f32;
        out[6] = upper_q[0] as f32;
        out[7] = upper_q[1] as f32;
        out[8] = upper_q[2] as f32;
        out[9] = upper_q[3] as f32;
        out[10] = lower_q[0] as f32;
        out[11] = lower_q[1] as f32;
        out[12] = lower_q[2] as f32;
        out[13] = lower_q[3] as f32;
        out[14] = bend_angle_rad as f32;
        out[15] = target_error as f32;
        out[16] = target[1] as f32;
        out[17] = status as f32;
    }

    Ok(limb_count)
}

#[inline]
fn solve_weighted_twist_slerp(q: [f64; 4], weight: f64) -> [f64; 4] {
    let mut u = quat_norm(q);
    if u[3] < 0.0 {
        u = [-u[0], -u[1], -u[2], -u[3]];
    }
    let t = clamp_f64(weight, 0.0, 1.0);
    if (t - 0.5).abs() <= 1e-6 {
        // `solveHalfAngleTwistSlerp` 정본 공식과 비트 동등
        return quat_norm([u[0] * 0.5, u[1] * 0.5, u[2] * 0.5, 0.5 + u[3] * 0.5]);
    }
    let theta = acos_f64(u[3]);
    let sin_theta = sqrt_f64((1.0 - u[3] * u[3]).max(0.0));
    if sin_theta <= 1e-6 {
        return quat_norm([u[0] * t, u[1] * t, u[2] * t, (1.0 - t) + u[3] * t]);
    }
    let (sin_wt, cos_wt) = sin_cos_f64(theta * t);
    let scale = sin_wt / sin_theta;
    quat_norm([u[0] * scale, u[1] * scale, u[2] * scale, cos_wt])
}

/// 2) 반각/가중 Quaternion Slerp 트위스트 분배 및 4분절 시선(LookAt) 일괄 회전 계산.
pub fn distribute_quat_twist_and_gaze_f32(
    twist_in: Option<&[f32]>,
    out_twist: Option<&mut [f32]>,
    gaze_in: Option<&[f32]>,
    out_gaze: Option<&mut [f32]>,
) -> Result<usize, Scene3dKernelError> {
    let mut processed = 0usize;

    match (twist_in, out_twist) {
        (Some(src), Some(dst)) => {
            if !src.len().is_multiple_of(TWIST_IN_STRIDE)
                || !dst.len().is_multiple_of(TWIST_OUT_STRIDE)
            {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
            let count = src.len() / TWIST_IN_STRIDE;
            if dst.len() / TWIST_OUT_STRIDE < count {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
            for i in 0..count {
                let s = i * TWIST_IN_STRIDE;
                let d = i * TWIST_OUT_STRIDE;
                if !src[s..s + TWIST_IN_STRIDE].iter().all(|v| v.is_finite()) {
                    return Err(Scene3dKernelError::InvalidParameter);
                }
                let q = solve_weighted_twist_slerp(
                    [
                        f64::from(src[s]),
                        f64::from(src[s + 1]),
                        f64::from(src[s + 2]),
                        f64::from(src[s + 3]),
                    ],
                    f64::from(src[s + 4]),
                );
                dst[d] = q[0] as f32;
                dst[d + 1] = q[1] as f32;
                dst[d + 2] = q[2] as f32;
                dst[d + 3] = q[3] as f32;
            }
            processed += count;
        }
        (None, None) => {}
        _ => return Err(Scene3dKernelError::InvalidParameter),
    }

    match (gaze_in, out_gaze) {
        (Some(src), Some(dst)) => {
            if !src.len().is_multiple_of(GAZE_IN_STRIDE)
                || !dst.len().is_multiple_of(GAZE_OUT_STRIDE)
            {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
            let count = src.len() / GAZE_IN_STRIDE;
            if dst.len() / GAZE_OUT_STRIDE < count {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
            for i in 0..count {
                let s = i * GAZE_IN_STRIDE;
                let d = i * GAZE_OUT_STRIDE;
                if !src[s..s + GAZE_IN_STRIDE].iter().all(|v| v.is_finite()) {
                    return Err(Scene3dKernelError::InvalidParameter);
                }
                let dx = f64::from(src[s + 3]) - f64::from(src[s]);
                let dy = f64::from(src[s + 4]) - f64::from(src[s + 1]);
                let dz = f64::from(src[s + 5]) - f64::from(src[s + 2]);
                let horiz = hypot_f64(dx, dz).max(1e-5);
                let raw_yaw = atan2_f64(dx, dz) * RAD_TO_DEG;
                let raw_pitch = atan2_f64(dy, horiz) * RAD_TO_DEG;
                let in_comfort = raw_yaw.abs() <= 75.0 && raw_pitch.abs() <= 50.0;

                let cy = clamp_f64(raw_yaw, -85.0, 85.0);
                let cp = clamp_f64(raw_pitch, -55.0, 55.0);
                let spine = (cy * 0.15, cp * 0.15);
                let neck = (cy * 0.25, cp * 0.25);
                let head = (cy * 0.35, cp * 0.35);
                let eyes = (
                    clamp_f64(cy * 0.25, -28.0, 28.0),
                    clamp_f64(cp * 0.25, -22.0, 22.0),
                );

                let q_spine = quat_from_yaw_pitch_deg(spine.0, spine.1);
                let q_neck = quat_from_yaw_pitch_deg(neck.0, neck.1);
                let q_head = quat_from_yaw_pitch_deg(head.0, head.1);
                let q_eyes = quat_from_yaw_pitch_deg(eyes.0, eyes.1);

                let out = &mut dst[d..d + GAZE_OUT_STRIDE];
                out[0] = raw_yaw as f32;
                out[1] = raw_pitch as f32;
                out[2] = if in_comfort { 1.0 } else { 0.0 };
                out[3] = spine.0 as f32;
                out[4] = spine.1 as f32;
                out[5] = neck.0 as f32;
                out[6] = neck.1 as f32;
                out[7] = head.0 as f32;
                out[8] = head.1 as f32;
                out[9] = eyes.0 as f32;
                out[10] = eyes.1 as f32;
                for (seg_idx, q) in [q_spine, q_neck, q_head, q_eyes].iter().enumerate() {
                    let q_off = 11 + seg_idx * 4;
                    out[q_off] = q[0] as f32;
                    out[q_off + 1] = q[1] as f32;
                    out[q_off + 2] = q[2] as f32;
                    out[q_off + 3] = q[3] as f32;
                }
            }
            processed += count;
        }
        (None, None) => {}
        _ => return Err(Scene3dKernelError::InvalidParameter),
    }

    Ok(processed)
}
