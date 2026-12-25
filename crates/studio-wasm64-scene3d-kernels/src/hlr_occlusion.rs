//! 3D→웹툰 벡터 선화 2D `32×32` CSR 그리드 + `f32x4` SIMD128 보수 AABB 컬링 +
//! 정밀 `f64` Möller–Trumbore 은선 제거(HLR) 커널 (Export #57).
//!
//! `apps/web/src/domains/creator/scene-3d/vector-lineart/studio-3d-vector-lineart-hlr.ts` 및
//! `studio-3d-vector-lineart-math.ts`와 0-ULP 결정론으로 완전 일치한다. 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::scalar_clamp_sort::clamp_f64;
use crate::simd_math::{ceil_f64, hypot3_f64, hypot_f64};
use crate::xpbd_cloth_capsules::all_finite_f64;
use crate::{clamp01_f64, floor_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f32x4, f32x4_gt, f32x4_lt, f32x4_splat, i32x4_bitmask, v128_or};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f32x4, f32x4_gt, f32x4_lt, f32x4_splat, i32x4_bitmask, v128_or};

/// 카메라·HLR 옵션 파라미터 길이 (`16 viewProj + 16 viewMatrix + 3 pos + 3 fwd + 8 scalars`).
pub const HLR_CAM_PARAMS_LEN: usize = 46;
/// 가시 선분 출력 스트라이드 (`[wx0,wy0,wz0, wx1,wy1,wz1, sax,say,saDepth, sbx,sby,sbDepth]`).
pub const HLR_OUT_SEGMENT_STRIDE: usize = 12;

const OCCLUSION_GRID_RES: usize = 32;
const OCCLUSION_GRID_CELLS: usize = OCCLUSION_GRID_RES * OCCLUSION_GRID_RES;
const HLR_BINARY_SEARCH_ITERS: usize = 6;
const ORTHO_RAY_BACK_OFFSET: f64 = 500.0;
const MAX_GRID_ENTRIES: usize = 16_000_000;

#[inline]
fn f32_down(v: f64) -> f32 {
    let f = v as f32;
    if f.is_finite() && f64::from(f) > v { f.next_down() } else { f }
}

#[inline]
fn f32_up(v: f64) -> f32 {
    let f = v as f32;
    if f.is_finite() && f64::from(f) < v { f.next_up() } else { f }
}

/// 4개 삼각형의 보수 `f32` AABB가 쿼리 화면점 `(sx, sy)` 바깥인지 `f32x4` SIMD128로 4-wide 판정한다.
/// 비트 `k == 1`이면 레인 `k`는 `f64` 정확 AABB 바깥임이 수학적으로 보장된다(거짓 거절 0건).
#[inline]
#[allow(clippy::too_many_arguments)]
fn aabb_outside_mask_4(
    sx_lo: f32,
    sx_hi: f32,
    sy_lo: f32,
    sy_hi: f32,
    min_x: &[f32; 4],
    max_x: &[f32; 4],
    min_y: &[f32; 4],
    max_y: &[f32; 4],
) -> u32 {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let out_x = v128_or(
            f32x4_lt(f32x4_splat(sx_hi), f32x4(min_x[0], min_x[1], min_x[2], min_x[3])),
            f32x4_gt(f32x4_splat(sx_lo), f32x4(max_x[0], max_x[1], max_x[2], max_x[3])),
        );
        let out_y = v128_or(
            f32x4_lt(f32x4_splat(sy_hi), f32x4(min_y[0], min_y[1], min_y[2], min_y[3])),
            f32x4_gt(f32x4_splat(sy_lo), f32x4(max_y[0], max_y[1], max_y[2], max_y[3])),
        );
        u32::from(i32x4_bitmask(v128_or(out_x, out_y)))
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        let mut mask = 0u32;
        for lane in 0..4 {
            if sx_hi < min_x[lane] || sx_lo > max_x[lane] || sy_hi < min_y[lane] || sy_lo > max_y[lane] {
                mask |= 1u32 << lane;
            }
        }
        mask
    }
}

#[inline]
fn transform_to_clip(vp: &[f64], x: f64, y: f64, z: f64) -> [f64; 4] {
    [
        vp[0] * x + vp[4] * y + vp[8] * z + vp[12],
        vp[1] * x + vp[5] * y + vp[9] * z + vp[13],
        vp[2] * x + vp[6] * y + vp[10] * z + vp[14],
        vp[3] * x + vp[7] * y + vp[11] * z + vp[15],
    ]
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn clip_segment_to_frustum(
    ax: f64,
    ay: f64,
    az: f64,
    bx: f64,
    by: f64,
    bz: f64,
    vp: &[f64],
    zero_to_one: bool,
) -> Option<(f64, f64)> {
    let [cax, cay, caz, caw] = transform_to_clip(vp, ax, ay, az);
    let [cbx, cby, cbz, cbw] = transform_to_clip(vp, bx, by, bz);
    let near = if zero_to_one { (caz, cbz) } else { (caw + caz, cbw + cbz) };
    let planes = [
        (caw - 1e-5, cbw - 1e-5),
        (caw + cax, cbw + cbx),
        (caw - cax, cbw - cbx),
        (caw + cay, cbw + cby),
        (caw - cay, cbw - cby),
        near,
        (caw - caz, cbw - cbz),
    ];
    let (mut t0, mut t1) = (0.0_f64, 1.0_f64);
    for (da, db) in planes {
        if da < 0.0 && db < 0.0 {
            return None;
        }
        if da >= 0.0 && db >= 0.0 {
            continue;
        }
        let denom = da - db;
        if denom.abs() <= 1e-12 {
            continue;
        }
        let t = da / denom;
        if da < 0.0 {
            if t > t0 { t0 = t; }
        } else if t < t1 {
            t1 = t;
        }
        if t0 > t1 {
            return None;
        }
    }
    Some((clamp01_f64(t0), clamp01_f64(t1)))
}

#[inline]
fn project_world_point(
    x: f64,
    y: f64,
    z: f64,
    vp: &[f64],
    view_m: &[f64],
    vw: f64,
    vh: f64,
) -> Option<(f64, f64, f64)> {
    let [cx, cy, _cz, cw] = transform_to_clip(vp, x, y, z);
    if !cw.is_finite() || cw <= 1e-6 {
        return None;
    }
    let inv_w = 1.0 / cw;
    let ndc_x = cx * inv_w;
    let ndc_y = cy * inv_w;
    let view_z = view_m[2] * x + view_m[6] * y + view_m[10] * z + view_m[14];
    Some(((ndc_x * 0.5 + 0.5) * vw, (0.5 - ndc_y * 0.5) * vh, (-view_z).max(0.0)))
}

#[inline(always)]
#[allow(clippy::too_many_arguments)]
fn ray_triangle_hits(
    ox: f64,
    oy: f64,
    oz: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    tv: &[f64; 9],
    min_dist: f64,
    max_dist: f64,
) -> bool {
    let (v0x, v0y, v0z) = (tv[0], tv[1], tv[2]);
    let (e1x, e1y, e1z) = (tv[3] - v0x, tv[4] - v0y, tv[5] - v0z);
    let (e2x, e2y, e2z) = (tv[6] - v0x, tv[7] - v0y, tv[8] - v0z);
    let px = dy * e2z - dz * e2y;
    let py = dz * e2x - dx * e2z;
    let pz = dx * e2y - dy * e2x;
    let det = e1x * px + e1y * py + e1z * pz;
    if det.abs() < 1e-10 {
        return false;
    }
    let inv_det = 1.0 / det;
    let (tx, ty, tz) = (ox - v0x, oy - v0y, oz - v0z);
    let u = (tx * px + ty * py + tz * pz) * inv_det;
    if !(-1e-5..=1.0 + 1e-5).contains(&u) {
        return false;
    }
    let qx = ty * e1z - tz * e1y;
    let qy = tz * e1x - tx * e1z;
    let qz = tx * e1y - ty * e1x;
    let v = (dx * qx + dy * qy + dz * qz) * inv_det;
    if v < -1e-5 || u + v > 1.0 + 1e-5 {
        return false;
    }
    let t = (e2x * qx + e2y * qy + e2z * qz) * inv_det;
    t > min_dist && t < max_dist
}

struct CsrOcclusionGrid {
    offsets: [u32; OCCLUSION_GRID_CELLS + 1],
    tri_ids: Vec<u32>,
    min_x: Vec<f32>,
    max_x: Vec<f32>,
    min_y: Vec<f32>,
    max_y: Vec<f32>,
}

impl CsrOcclusionGrid {
    fn build(
        tri_screen_aabb: &[f64],
        tri_can_occlude: &[u8],
        vw: f64,
        vh: f64,
    ) -> Result<Self, Scene3dKernelError> {
        let inv_w = (OCCLUSION_GRID_RES as f64) / vw.max(1.0);
        let inv_h = (OCCLUSION_GRID_RES as f64) / vh.max(1.0);
        let max_cell = (OCCLUSION_GRID_RES - 1) as f64;

        let mut counts = [0u32; OCCLUSION_GRID_CELLS];
        let mut total = 0usize;
        for (tid, &can_occ) in tri_can_occlude.iter().enumerate() {
            if can_occ == 0 {
                continue;
            }
            let b = tid * 4;
            let x0 = clamp_f64(floor_f64(tri_screen_aabb[b] * inv_w), 0.0, max_cell) as usize;
            let x1 = clamp_f64(floor_f64(tri_screen_aabb[b + 1] * inv_w), 0.0, max_cell) as usize;
            let y0 = clamp_f64(floor_f64(tri_screen_aabb[b + 2] * inv_h), 0.0, max_cell) as usize;
            let y1 = clamp_f64(floor_f64(tri_screen_aabb[b + 3] * inv_h), 0.0, max_cell) as usize;
            if x1 < x0 || y1 < y0 {
                continue;
            }
            let added = (x1 - x0 + 1) * (y1 - y0 + 1);
            total = total.checked_add(added).ok_or(Scene3dKernelError::BudgetExceeded)?;
            if total > MAX_GRID_ENTRIES {
                return Err(Scene3dKernelError::BudgetExceeded);
            }
            for cy in y0..=y1 {
                let row = cy * OCCLUSION_GRID_RES;
                for cx in x0..=x1 {
                    counts[row + cx] += 1;
                }
            }
        }

        let mut offsets = [0u32; OCCLUSION_GRID_CELLS + 1];
        let mut acc = 0u32;
        for c in 0..OCCLUSION_GRID_CELLS {
            offsets[c] = acc;
            acc += counts[c];
        }
        offsets[OCCLUSION_GRID_CELLS] = acc;

        let mut cursor = [0u32; OCCLUSION_GRID_CELLS];
        cursor.copy_from_slice(&offsets[..OCCLUSION_GRID_CELLS]);
        let mut tri_ids = vec![0u32; total];
        let mut min_x = vec![0.0_f32; total];
        let mut max_x = vec![0.0_f32; total];
        let mut min_y = vec![0.0_f32; total];
        let mut max_y = vec![0.0_f32; total];

        for (tid, &can_occ) in tri_can_occlude.iter().enumerate() {
            if can_occ == 0 {
                continue;
            }
            let b = tid * 4;
            let (smin_x, smax_x, smin_y, smax_y) = (
                tri_screen_aabb[b],
                tri_screen_aabb[b + 1],
                tri_screen_aabb[b + 2],
                tri_screen_aabb[b + 3],
            );
            let x0 = clamp_f64(floor_f64(smin_x * inv_w), 0.0, max_cell) as usize;
            let x1 = clamp_f64(floor_f64(smax_x * inv_w), 0.0, max_cell) as usize;
            let y0 = clamp_f64(floor_f64(smin_y * inv_h), 0.0, max_cell) as usize;
            let y1 = clamp_f64(floor_f64(smax_y * inv_h), 0.0, max_cell) as usize;
            if x1 < x0 || y1 < y0 {
                continue;
            }
            let (fmin_x, fmax_x, fmin_y, fmax_y) =
                (f32_down(smin_x), f32_up(smax_x), f32_down(smin_y), f32_up(smax_y));
            for cy in y0..=y1 {
                let row = cy * OCCLUSION_GRID_RES;
                for cx in x0..=x1 {
                    let cell = row + cx;
                    let dst = cursor[cell] as usize;
                    cursor[cell] += 1;
                    tri_ids[dst] = tid as u32;
                    min_x[dst] = fmin_x;
                    max_x[dst] = fmax_x;
                    min_y[dst] = fmin_y;
                    max_y[dst] = fmax_y;
                }
            }
        }

        Ok(Self { offsets, tri_ids, min_x, max_x, min_y, max_y })
    }

    #[allow(clippy::too_many_arguments)]
    fn is_world_point_visible(
        &self,
        px: f64,
        py: f64,
        pz: f64,
        screen_x: f64,
        screen_y: f64,
        owners: &[u32],
        tri_verts: &[[f64; 9]],
        tri_screen_aabb: &[[f64; 4]],
        cam_pos: [f64; 3],
        cam_fwd: [f64; 3],
        is_ortho: bool,
        vw_safe: f64,
        vh_safe: f64,
        depth_bias: f64,
    ) -> bool {
        let max_cell = (OCCLUSION_GRID_RES - 1) as f64;
        let gx = clamp_f64(floor_f64((screen_x / vw_safe) * (OCCLUSION_GRID_RES as f64)), 0.0, max_cell) as usize;
        let gy = clamp_f64(floor_f64((screen_y / vh_safe) * (OCCLUSION_GRID_RES as f64)), 0.0, max_cell) as usize;
        let cell = gy * OCCLUSION_GRID_RES + gx;
        let start = self.offsets[cell] as usize;
        let end = self.offsets[cell + 1] as usize;
        if start == end {
            return true;
        }

        let (ox, oy, oz, dx, dy, dz, target_dist) = if is_ortho {
            let (fx, fy, fz) = (cam_fwd[0], cam_fwd[1], cam_fwd[2]);
            (
                px - fx * ORTHO_RAY_BACK_OFFSET,
                py - fy * ORTHO_RAY_BACK_OFFSET,
                pz - fz * ORTHO_RAY_BACK_OFFSET,
                fx,
                fy,
                fz,
                ORTHO_RAY_BACK_OFFSET,
            )
        } else {
            let (cx, cy, cz) = (cam_pos[0], cam_pos[1], cam_pos[2]);
            let (rx, ry, rz) = (px - cx, py - cy, pz - cz);
            let td = hypot3_f64(rx, ry, rz);
            if td <= 1e-6 {
                return true;
            }
            (cx, cy, cz, rx / td, ry / td, rz / td, td)
        };

        let max_hit_dist = target_dist - depth_bias.max(target_dist * 2.5e-4);
        if max_hit_dist <= 1e-5 {
            return true;
        }

        let (sx_lo, sx_hi, sy_lo, sy_hi) =
            (f32_down(screen_x), f32_up(screen_x), f32_down(screen_y), f32_up(screen_y));

        let test_one = |tid: u32| -> bool {
            if owners.contains(&tid) {
                return false;
            }
            let t_idx = tid as usize;
            let ab = &tri_screen_aabb[t_idx];
            if screen_x < ab[0] || screen_x > ab[1] || screen_y < ab[2] || screen_y > ab[3] {
                return false;
            }
            ray_triangle_hits(ox, oy, oz, dx, dy, dz, &tri_verts[t_idx], 1e-5, max_hit_dist)
        };

        let (mx0_c, _) = self.min_x[start..end].as_chunks::<4>();
        let (mx1_c, _) = self.max_x[start..end].as_chunks::<4>();
        let (my0_c, _) = self.min_y[start..end].as_chunks::<4>();
        let (my1_c, _) = self.max_y[start..end].as_chunks::<4>();
        let (tid_c, tid_r) = self.tri_ids[start..end].as_chunks::<4>();
        for ((((mx0, mx1), my0), my1), tids) in mx0_c.iter().zip(mx1_c).zip(my0_c).zip(my1_c).zip(tid_c) {
            let out_mask = aabb_outside_mask_4(sx_lo, sx_hi, sy_lo, sy_hi, mx0, mx1, my0, my1);
            if out_mask != 0xF {
                for (lane, &tid) in tids.iter().enumerate() {
                    if (out_mask & (1u32 << lane)) == 0 && test_one(tid) {
                        return false;
                    }
                }
            }
        }
        for &tid in tid_r {
            if test_one(tid) {
                return false;
            }
        }
        true
    }
}

/// 3D 특징 엣지 후보에 대해 프러스텀 클리핑 + 2D `32×32` CSR 그리드 HLR + 6회 이진 탐색 분할을
/// 수행해 가시 선분 목록을 산출한다. 오류 또는 `max_segments` 초과 시 출력 버퍼 무변경(Fail-Closed).
#[allow(clippy::too_many_arguments)]
pub fn hlr_extract_visible_segments_f64(
    tri_verts: &[f64],
    tri_screen_aabb: &[f64],
    tri_can_occlude: &[u8],
    edges: &[f64],
    edge_owners: &[u32],
    edge_owner_offsets: &[u32],
    cam_params: &[f64],
    out_segments: &mut [f64],
    out_edge_indices: &mut [u32],
    out_stats: &mut [u32],
) -> Result<usize, Scene3dKernelError> {
    let tri_count = tri_can_occlude.len();
    if tri_verts.len() != tri_count.checked_mul(9).ok_or(Scene3dKernelError::InvalidDimensions)?
        || tri_screen_aabb.len() != tri_count.checked_mul(4).ok_or(Scene3dKernelError::InvalidDimensions)?
        || !edges.len().is_multiple_of(6)
        || cam_params.len() != HLR_CAM_PARAMS_LEN
        || out_stats.len() != 2
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let edge_count = edges.len() / 6;
    let max_segments = out_edge_indices.len();
    if edge_owner_offsets.len() != edge_count + 1
        || out_segments.len()
            != max_segments
                .checked_mul(HLR_OUT_SEGMENT_STRIDE)
                .ok_or(Scene3dKernelError::InvalidDimensions)?
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !all_finite_f64(cam_params)
        || !all_finite_f64(tri_verts)
        || !all_finite_f64(tri_screen_aabb)
        || !all_finite_f64(edges)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let (vw, vh) = (cam_params[40], cam_params[41]);
    let sample_step_px = cam_params[43];
    let depth_bias = cam_params[44];
    let min_seg_px = cam_params[45];
    if vw <= 0.0 || vh <= 0.0 || sample_step_px <= 0.0 || depth_bias < 0.0 || min_seg_px < 0.0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if edge_owner_offsets[0] != 0
        || (edge_owner_offsets[edge_count] as usize) != edge_owners.len()
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    for e in 0..edge_count {
        if edge_owner_offsets[e] > edge_owner_offsets[e + 1] {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }

    if edge_count == 0 {
        out_stats[0] = 0;
        out_stats[1] = 0;
        return Ok(0);
    }

    let vp = &cam_params[0..16];
    let view_m = &cam_params[16..32];
    let cam_pos = [cam_params[32], cam_params[33], cam_params[34]];
    let cam_fwd = [cam_params[35], cam_params[36], cam_params[37]];
    let is_ortho = cam_params[38] >= 0.5;
    let zero_to_one = cam_params[39] >= 0.5;
    let hlr_enabled = cam_params[42] >= 0.5;
    let (vw_safe, vh_safe) = (vw.max(1.0), vh.max(1.0));

    let grid = if hlr_enabled && tri_count > 0 {
        Some(CsrOcclusionGrid::build(tri_screen_aabb, tri_can_occlude, vw, vh)?)
    } else {
        None
    };
    let tri_verts_9 = tri_verts.as_chunks::<9>().0;
    let tri_aabb_4 = tri_screen_aabb.as_chunks::<4>().0;

    let mut seg_buf: Vec<[f64; HLR_OUT_SEGMENT_STRIDE]> = Vec::new();
    let mut edge_idx_buf: Vec<u32> = Vec::new();
    let mut occluded_count = 0u32;

    for e_idx in 0..edge_count {
        let eb = e_idx * 6;
        let (ax, ay, az, bx, by, bz) = (
            edges[eb], edges[eb + 1], edges[eb + 2], edges[eb + 3], edges[eb + 4], edges[eb + 5],
        );
        let Some((t0, t1)) = clip_segment_to_frustum(ax, ay, az, bx, by, bz, vp, zero_to_one) else {
            continue;
        };
        if t1 - t0 < 1e-6 {
            continue;
        }
        let (p0x, p0y, p0z) = (ax + (bx - ax) * t0, ay + (by - ay) * t0, az + (bz - az) * t0);
        let (p1x, p1y, p1z) = (ax + (bx - ax) * t1, ay + (by - ay) * t1, az + (bz - az) * t1);

        let Some((sp0x, sp0y, _)) = project_world_point(p0x, p0y, p0z, vp, view_m, vw, vh) else {
            continue;
        };
        let Some((sp1x, sp1y, _)) = project_world_point(p1x, p1y, p1z, vp, view_m, vw, vh) else {
            continue;
        };
        let screen_len = hypot_f64(sp1x - sp0x, sp1y - sp0y);
        if screen_len < min_seg_px {
            continue;
        }

        let mut emit_sub = |u_start: f64, u_end: f64| -> Result<bool, Scene3dKernelError> {
            let wx0 = p0x + (p1x - p0x) * u_start;
            let wy0 = p0y + (p1y - p0y) * u_start;
            let wz0 = p0z + (p1z - p0z) * u_start;
            let wx1 = p0x + (p1x - p0x) * u_end;
            let wy1 = p0y + (p1y - p0y) * u_end;
            let wz1 = p0z + (p1z - p0z) * u_end;
            let Some((q0x, q0y, q0d)) = project_world_point(wx0, wy0, wz0, vp, view_m, vw, vh) else {
                return Ok(false);
            };
            let Some((q1x, q1y, q1d)) = project_world_point(wx1, wy1, wz1, vp, view_m, vw, vh) else {
                return Ok(false);
            };
            if hypot_f64(q1x - q0x, q1y - q0y) < min_seg_px {
                return Ok(false);
            }
            if seg_buf.len() >= max_segments {
                return Err(Scene3dKernelError::BudgetExceeded);
            }
            seg_buf.push([wx0, wy0, wz0, wx1, wy1, wz1, q0x, q0y, q0d, q1x, q1y, q1d]);
            edge_idx_buf.push(e_idx as u32);
            Ok(true)
        };

        if !hlr_enabled {
            emit_sub(0.0, 1.0)?;
            continue;
        }

        let o_start = edge_owner_offsets[e_idx] as usize;
        let o_end = edge_owner_offsets[e_idx + 1] as usize;
        let owners = &edge_owners[o_start..o_end];

        let test_at = |u: f64| -> bool {
            let eval_u = clamp_f64(u, 0.015, 0.985);
            let (wx, wy, wz) = (
                p0x + (p1x - p0x) * eval_u,
                p0y + (p1y - p0y) * eval_u,
                p0z + (p1z - p0z) * eval_u,
            );
            let Some((sx, sy, _)) = project_world_point(wx, wy, wz, vp, view_m, vw, vh) else {
                return false;
            };
            match grid.as_ref() {
                Some(g) => g.is_world_point_visible(
                    wx, wy, wz, sx, sy, owners, tri_verts_9, tri_aabb_4,
                    cam_pos, cam_fwd, is_ortho, vw_safe, vh_safe, depth_bias,
                ),
                None => true,
            }
        };

        let refine = |u_vis: f64, u_occ: f64| -> f64 {
            let (mut vis, mut occ) = (u_vis, u_occ);
            for _ in 0..HLR_BINARY_SEARCH_ITERS {
                let mid = (vis + occ) * 0.5;
                if test_at(mid) { vis = mid; } else { occ = mid; }
            }
            vis
        };

        let steps = clamp_f64(ceil_f64(screen_len / sample_step_px), 4.0, 64.0) as usize;
        let steps_f = steps as f64;
        let mut vis_flags = [false; 65];
        for (k, slot) in vis_flags.iter_mut().take(steps + 1).enumerate() {
            *slot = test_at((k as f64) / steps_f);
        }

        let mut emitted_any = false;
        let mut run_start_u: Option<f64> = None;
        for (k, &cur_vis) in vis_flags.iter().take(steps + 1).enumerate() {
            let u = (k as f64) / steps_f;
            if cur_vis && run_start_u.is_none() {
                run_start_u = Some(if k == 0 { 0.0 } else { refine(u, ((k - 1) as f64) / steps_f) });
            } else if !cur_vis {
                if let Some(start_u) = run_start_u.take() {
                    if emit_sub(start_u, refine(((k - 1) as f64) / steps_f, u))? {
                        emitted_any = true;
                    }
                }
            }
        }
        if let Some(start_u) = run_start_u {
            if emit_sub(start_u, 1.0)? {
                emitted_any = true;
            }
        }
        if !emitted_any {
            occluded_count += 1;
        }
    }

    let emitted = seg_buf.len();
    for (i, seg) in seg_buf.iter().enumerate() {
        out_segments[i * HLR_OUT_SEGMENT_STRIDE..(i + 1) * HLR_OUT_SEGMENT_STRIDE]
            .copy_from_slice(seg);
        out_edge_indices[i] = edge_idx_buf[i];
    }
    out_stats[0] = emitted as u32;
    out_stats[1] = occluded_count;
    Ok(emitted)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn identity_ortho_cam_params(hlr: bool) -> [f64; HLR_CAM_PARAMS_LEN] {
        let mut p = [0.0_f64; HLR_CAM_PARAMS_LEN];
        // viewProj = identity (ortho NDC [-1,1]^3), viewMatrix = identity (camera looks down -Z)
        p[0] = 1.0; p[5] = 1.0; p[10] = -1.0; p[15] = 1.0;
        p[16] = 1.0; p[21] = 1.0; p[26] = 1.0; p[31] = 1.0;
        p[32] = 0.0; p[33] = 0.0; p[34] = 5.0; // cam pos
        p[35] = 0.0; p[36] = 0.0; p[37] = -1.0; // cam fwd
        p[38] = 1.0; // isOrthographic
        p[39] = 0.0; // neg-one-to-one
        p[40] = 200.0; p[41] = 200.0;
        p[42] = if hlr { 1.0 } else { 0.0 };
        p[43] = 4.0; p[44] = 1e-3; p[45] = 1.0;
        p
    }

    #[test]
    fn splits_partially_occluded_edge_and_enforces_budget_zero_mutation() {
        // 앞면 사각형(x in [-0.5, 0.0], z = 0.5)이 뒤쪽 수평 엣지(x in [-0.8, 0.8], z = -0.2)를 부분 가림
        let tri_verts = [
            -0.5, -0.5, 0.5, 0.0, -0.5, 0.5, 0.0, 0.5, 0.5,
            -0.5, -0.5, 0.5, 0.0, 0.5, 0.5, -0.5, 0.5, 0.5,
        ];
        let tri_aabb = [48.0, 102.0, 48.0, 152.0, 48.0, 102.0, 48.0, 152.0];
        let tri_occ = [1u8, 1];
        let edges = [-0.8, 0.0, -0.2, 0.8, 0.0, -0.2];
        let owners: [u32; 0] = [];
        let offsets = [0u32, 0];
        let cam = identity_ortho_cam_params(true);

        // 용량 1 초과 시 BudgetExceeded 및 출력 무변경 검증
        let mut out_seg_small = [77.0_f64; 12];
        let mut out_idx_small = [77u32; 1];
        let mut out_stats = [77u32; 2];
        assert_eq!(
            hlr_extract_visible_segments_f64(
                &tri_verts, &tri_aabb, &tri_occ, &edges, &owners, &offsets, &cam,
                &mut out_seg_small, &mut out_idx_small, &mut out_stats,
            ),
            Err(Scene3dKernelError::BudgetExceeded)
        );
        assert_eq!(out_seg_small[0], 77.0);
        assert_eq!(out_stats, [77, 77]);

        // 용량 4: 좌측(-0.8..-0.5)과 우측(0.0..0.8) 2개 가시 선분 산출
        let mut out_seg = [0.0_f64; 4 * 12];
        let mut out_idx = [0u32; 4];
        let emitted = hlr_extract_visible_segments_f64(
            &tri_verts, &tri_aabb, &tri_occ, &edges, &owners, &offsets, &cam,
            &mut out_seg, &mut out_idx, &mut out_stats,
        )
        .unwrap();
        assert_eq!(emitted, 2);
        assert_eq!(out_stats, [2, 0]);
        assert!(out_seg[3] < -0.45 && out_seg[12] > -0.05);
    }
}
