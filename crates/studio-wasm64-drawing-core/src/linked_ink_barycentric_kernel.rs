//! 2D↔3D Linked-Ink 바리센트릭 재투영, 핀홀 원근 카메라 변환 및
//! Möller–Trumbore Z-Bias 은선 가림 + Bridge Reliability Index(BRI) 순수 안전 Rust 커널.

#![deny(unsafe_code)]

use std::f64::consts::PI;

use crate::DrawingCoreError;

const SUBPIXEL_LOCK_DEADBAND_PX: f64 = 0.1;
const SYNC_SUBQUARTER_FRAME_DEADBAND_MS: f64 = 2.0;
const BRI_TAU_LIMIT_MS: f64 = 150.0;
const BRI_ALPHA: f64 = 0.045;
const BRI_BETA: f64 = 4.2;
const BRI_GAMMA: f64 = 0.055;

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
fn normalize3(a: [f64; 3]) -> [f64; 3] {
    let len = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt();
    if len < 1e-9 {
        [0.0, 0.0, 1.0]
    } else {
        [a[0] / len, a[1] / len, a[2] / len]
    }
}

#[inline]
fn clamp_finite(v: f64, lo: f64, hi: f64) -> f64 {
    if !v.is_finite() {
        lo
    } else {
        v.clamp(lo, hi)
    }
}

struct CameraBasis {
    eye: [f64; 3],
    right: [f64; 3],
    up: [f64; 3],
    forward: [f64; 3],
    tan_half_fov_y: f64,
    aspect: f64,
    viewport_w: f64,
    viewport_h: f64,
    near: f64,
    far: f64,
}

impl CameraBasis {
    fn from_slice14(c: &[f64]) -> Self {
        let eye = [c[0], c[1], c[2]];
        let target = [c[3], c[4], c[5]];
        let up_hint = [c[6], c[7], c[8]];
        let forward = normalize3(sub3(target, eye));
        let right = normalize3(cross3(forward, up_hint));
        let up = normalize3(cross3(right, forward));
        let fov_rad = clamp_finite(c[9], 10.0, 140.0) * PI / 180.0;
        let tan_half_fov_y = (fov_rad * 0.5).tan();
        let viewport_w = c[10];
        let viewport_h = c[11];
        let safe_w = viewport_w.max(1.0);
        let safe_h = viewport_h.max(1.0);
        let near = if c[12].is_finite() {
            c[12].max(0.01)
        } else {
            0.1
        };
        let far = if c[13].is_finite() {
            c[13].max(1.0)
        } else {
            200.0
        };
        Self {
            eye,
            right,
            up,
            forward,
            tan_half_fov_y,
            aspect: safe_w / safe_h,
            viewport_w,
            viewport_h,
            near,
            far,
        }
    }

    #[inline]
    fn project(&self, world_pos: [f64; 3]) -> [f64; 4] {
        let rel = sub3(world_pos, self.eye);
        let x_cam = dot3(rel, self.right);
        let y_cam = dot3(rel, self.up);
        let z_cam = dot3(rel, self.forward).max(self.near);
        let ndc_x = x_cam / (z_cam * self.tan_half_fov_y * self.aspect);
        let ndc_y = y_cam / (z_cam * self.tan_half_fov_y);
        let ndc_z = clamp_finite(
            (z_cam - self.near) / (self.far - self.near).max(1e-6),
            0.0,
            1.0,
        );
        [
            (ndc_x * 0.5 + 0.5) * self.viewport_w,
            (0.5 - ndc_y * 0.5) * self.viewport_h,
            z_cam,
            ndc_z,
        ]
    }
}

/// 3D 월드 좌표 배치(`count * 3`)를 스크린 투영 좌표(`[screen_x, screen_y, view_depth, ndc_z]`)로 변환한다.
pub fn project_world_points_screen_batch(
    points_xyz: &[f64],
    camera_14: &[f64],
    out_proj_4: &mut [f64],
) -> Result<usize, DrawingCoreError> {
    if camera_14.len() < 14 {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: 14,
            actual: camera_14.len(),
        });
    }
    if !points_xyz.len().is_multiple_of(3) {
        return Err(DrawingCoreError::InvalidParameter { name: "points_xyz" });
    }
    let count = points_xyz.len() / 3;
    let expected_out = count
        .checked_mul(4)
        .ok_or(DrawingCoreError::InvalidParameter { name: "count" })?;
    if out_proj_4.len() < expected_out {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_out,
            actual: out_proj_4.len(),
        });
    }
    let basis = CameraBasis::from_slice14(camera_14);
    for i in 0..count {
        let src = i * 3;
        let dst = i * 4;
        let proj = basis.project([points_xyz[src], points_xyz[src + 1], points_xyz[src + 2]]);
        out_proj_4[dst..dst + 4].copy_from_slice(&proj);
    }
    Ok(count)
}

#[inline]
fn ray_intersects_triangle_closer(
    ray_origin: [f64; 3],
    ray_dir: [f64; 3],
    anchor_dist: f64,
    v0: [f64; 3],
    v1: [f64; 3],
    v2: [f64; 3],
    depth_bias_m: f64,
) -> bool {
    let e1 = sub3(v1, v0);
    let e2 = sub3(v2, v0);
    let pvec = cross3(ray_dir, e2);
    let det = dot3(e1, pvec);
    if det.abs() < 1e-8 {
        return false;
    }
    let inv_det = 1.0 / det;
    let tvec = sub3(ray_origin, v0);
    let u = dot3(tvec, pvec) * inv_det;
    if !(-1e-5..=1.0 + 1e-5).contains(&u) {
        return false;
    }
    let qvec = cross3(tvec, e1);
    let v = dot3(ray_dir, qvec) * inv_det;
    if v < -1e-5 || u + v > 1.0 + 1e-5 {
        return false;
    }
    let t = dot3(e2, qvec) * inv_det;
    t > 1e-4 && t < anchor_dist - depth_bias_m
}

#[inline]
fn round_dp(v: f64, factor: f64) -> f64 {
    (v * factor).round() / factor
}

/// 2D↔3D Linked-Ink 바리센트릭 재투영, Möller–Trumbore 은선 가림 판정 및 BRI 평가.
pub fn evaluate_linked_ink_barycentric_batch(
    triangles_9: &[f64],
    anchors_8: &[f64],
    camera_16: &[f64],
    out_samples_7: &mut [f64],
    out_summary_8: &mut [f64],
) -> Result<usize, DrawingCoreError> {
    if camera_16.len() < 16 || out_summary_8.len() < 8 {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: 16,
            actual: camera_16.len().min(out_summary_8.len()),
        });
    }
    if !triangles_9.len().is_multiple_of(9) || !anchors_8.len().is_multiple_of(8) {
        return Err(DrawingCoreError::InvalidParameter {
            name: "linked_ink_stride",
        });
    }
    let tri_count = triangles_9.len() / 9;
    let anchor_count = anchors_8.len() / 8;
    let expected_samples =
        anchor_count
            .checked_mul(7)
            .ok_or(DrawingCoreError::InvalidParameter {
                name: "anchor_count",
            })?;
    if out_samples_7.len() < expected_samples {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_samples,
            actual: out_samples_7.len(),
        });
    }

    let basis = CameraBasis::from_slice14(&camera_16[..14]);
    let sync_latency_ms = if camera_16[14].is_finite() {
        camera_16[14].max(0.0)
    } else {
        150.0
    };
    let depth_bias_m = if camera_16[15].is_finite() {
        camera_16[15].max(0.0) * 2.0
    } else {
        0.001
    };

    let mut valid_count = 0usize;
    let mut err_sum = 0.0_f64;
    let mut max_err = 0.0_f64;
    let mut occluded_count = 0usize;
    let mut leaked_count = 0usize;

    for a_idx in 0..anchor_count {
        let a = &anchors_8[a_idx * 8..a_idx * 8 + 8];
        let tri_idx_f = a[0];
        if !tri_idx_f.is_finite() || tri_idx_f < 0.0 {
            continue;
        }
        let tri_idx = tri_idx_f as usize;
        if tri_idx >= tri_count {
            continue;
        }
        let t_base = tri_idx * 9;
        let v0 = [
            triangles_9[t_base],
            triangles_9[t_base + 1],
            triangles_9[t_base + 2],
        ];
        let v1 = [
            triangles_9[t_base + 3],
            triangles_9[t_base + 4],
            triangles_9[t_base + 5],
        ];
        let v2 = [
            triangles_9[t_base + 6],
            triangles_9[t_base + 7],
            triangles_9[t_base + 8],
        ];

        let safe_u = clamp_finite(a[1], 0.0, 1.0);
        let safe_v = clamp_finite(a[2], 0.0, 1.0 - safe_u);
        let w = (1.0 - safe_u - safe_v).max(0.0);
        let mut world_pt = [
            safe_u * v0[0] + safe_v * v1[0] + w * v2[0],
            safe_u * v0[1] + safe_v * v1[1] + w * v2[1],
            safe_u * v0[2] + safe_v * v1[2] + w * v2[2],
        ];
        let normal_offset = if a[3].is_finite() { a[3] } else { 0.0 };
        if normal_offset != 0.0 {
            let n = normalize3(cross3(sub3(v1, v0), sub3(v2, v0)));
            world_pt[0] += n[0] * normal_offset;
            world_pt[1] += n[1] * normal_offset;
            world_pt[2] += n[2] * normal_offset;
        }

        let proj = basis.project(world_pt);
        let gt_x = proj[0];
        let gt_y = proj[1];
        let (obs_x, obs_y) = if a[4] > 0.5 {
            (a[5], a[6])
        } else {
            (gt_x, gt_y)
        };
        let err_px = (obs_x - gt_x).hypot(obs_y - gt_y);

        let ray_vec = sub3(world_pt, basis.eye);
        let anchor_dist =
            (ray_vec[0] * ray_vec[0] + ray_vec[1] * ray_vec[1] + ray_vec[2] * ray_vec[2]).sqrt();
        let ray_dir = normalize3(ray_vec);

        let mut occluded = false;
        for cand_idx in 0..tri_count {
            if cand_idx == tri_idx {
                continue;
            }
            let cb = cand_idx * 9;
            if ray_intersects_triangle_closer(
                basis.eye,
                ray_dir,
                anchor_dist,
                [triangles_9[cb], triangles_9[cb + 1], triangles_9[cb + 2]],
                [
                    triangles_9[cb + 3],
                    triangles_9[cb + 4],
                    triangles_9[cb + 5],
                ],
                [
                    triangles_9[cb + 6],
                    triangles_9[cb + 7],
                    triangles_9[cb + 8],
                ],
                depth_bias_m,
            ) {
                occluded = true;
                break;
            }
        }

        let drawn_visible = if a[7] < -0.5 { !occluded } else { a[7] > 0.5 };
        let leaked = occluded && drawn_visible;
        if occluded {
            occluded_count += 1;
        }
        if leaked {
            leaked_count += 1;
        }
        err_sum += err_px;
        if err_px > max_err {
            max_err = err_px;
        }

        let flags = (u32::from(occluded) | (u32::from(leaked) << 1)) as f64;
        let out_off = valid_count * 7;
        out_samples_7[out_off] = tri_idx as f64;
        out_samples_7[out_off + 1] = round_dp(gt_x, 1_000.0);
        out_samples_7[out_off + 2] = round_dp(gt_y, 1_000.0);
        out_samples_7[out_off + 3] = round_dp(obs_x, 1_000.0);
        out_samples_7[out_off + 4] = round_dp(obs_y, 1_000.0);
        out_samples_7[out_off + 5] = round_dp(err_px, 10_000.0);
        out_samples_7[out_off + 6] = flags;
        valid_count += 1;
    }

    let mean_err = if valid_count > 0 {
        round_dp(err_sum / (valid_count as f64), 10_000.0)
    } else {
        0.0
    };
    let max_err_rounded = round_dp(max_err, 10_000.0);
    let leak_ratio = if valid_count > 0 {
        round_dp((leaked_count as f64) / (valid_count as f64), 1_000_000.0)
    } else {
        0.0
    };
    let eff_err = (mean_err - SUBPIXEL_LOCK_DEADBAND_PX).max(0.0);
    let eff_tau = (sync_latency_ms - SYNC_SUBQUARTER_FRAME_DEADBAND_MS).max(0.0);
    let exponent =
        -BRI_ALPHA * eff_err - BRI_BETA * leak_ratio - BRI_GAMMA * (eff_tau / BRI_TAU_LIMIT_MS);
    let bri = round_dp(clamp_finite(100.0 * exponent.exp(), 0.0, 100.0), 10.0);
    let mode_code = if bri >= 90.0 {
        0.0
    } else if bri >= 75.0 {
        1.0
    } else {
        2.0
    };

    out_summary_8[0] = valid_count as f64;
    out_summary_8[1] = mean_err;
    out_summary_8[2] = max_err_rounded;
    out_summary_8[3] = leak_ratio;
    out_summary_8[4] = occluded_count as f64;
    out_summary_8[5] = leaked_count as f64;
    out_summary_8[6] = bri;
    out_summary_8[7] = mode_code;
    Ok(valid_count)
}
