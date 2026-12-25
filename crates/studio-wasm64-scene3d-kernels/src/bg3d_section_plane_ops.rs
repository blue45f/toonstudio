//! 3D 배경 단면 평면 AABB 엡실론 · 교차 선분 추출 · Sutherland-Hodgman 반공간 클리핑 SIMD128(`f64x2`) 커널 (Export #62).
//!
//! `apps/web/src/domains/creator/bg3d/studio-bg3d-section-mesh.ts` 및
//! `studio-bg3d-section-plane-caps.ts`와 0-ULP 결정론(`f64x2` AABB 축소 + 월드 한계 검사,
//! `f64x2` 2D `(u, v)` 투영, 공면 `coplanarSide` `-1/0/+1` 선분 추출, Sutherland-Hodgman 클리핑)으로 일치한다.
//! 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use alloc::vec::Vec;

use crate::scalar_clamp_sort::{clamp_f64, copy_slice_prefix};
use crate::simd_math::hypot3_f64;
use crate::xpbd_cloth_capsules::all_finite_f64;
use crate::Scene3dKernelError;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{
    f64x2, f64x2_add, f64x2_extract_lane, f64x2_max, f64x2_min, f64x2_mul, f64x2_splat,
};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{
    f64x2, f64x2_add, f64x2_extract_lane, f64x2_max, f64x2_min, f64x2_mul, f64x2_splat,
};

/// `flags` 비트: AABB 검증 + 엡실론 계산 수행.
pub const SECTION_FLAG_COMPUTE_EPSILON: u32 = 1 << 0;
/// `flags` 비트: 단면 2D 교차 선분 및 `coplanarSide` 추출 수행.
pub const SECTION_FLAG_INTERSECT: u32 = 1 << 1;
/// `flags` 비트: Sutherland-Hodgman 보존 반공간 삼각형 클리핑(`f32`) 수행.
pub const SECTION_FLAG_CLIP_KEPT: u32 = 1 << 2;
/// `plane_f64` 길이: `[ox, oy, oz, nx, ny, nz, ux, uy, uz, vx, vy, vz]`.
pub const SECTION_PLANE_F64_LEN: usize = 12;
/// `out_stats_u32` 길이: `[segment_count, kept_triangle_count]`.
pub const SECTION_STATS_U32_LEN: usize = 2;

#[inline(never)]
fn tri_plane_dists_into(tri: &[f64; 9], plane: &[f64; SECTION_PLANE_F64_LEN], d: &mut [f64; 3]) {
    for (j, slot) in d.iter_mut().enumerate() {
        let b = j * 3;
        *slot = ((tri[b] - plane[0]) * plane[3] + (tri[b + 1] - plane[1]) * plane[4])
            + (tri[b + 2] - plane[2]) * plane[5];
    }
}

#[inline(always)]
fn lerp_edge(tri: &[f64; 9], j: usize, k: usize, t: f64) -> [f64; 3] {
    let (a, b) = (j * 3, k * 3);
    [
        tri[a] + (tri[b] - tri[a]) * t,
        tri[a + 1] + (tri[b + 1] - tri[a + 1]) * t,
        tri[a + 2] + (tri[b + 2] - tri[a + 2]) * t,
    ]
}

#[inline(never)]
fn push_project_2d_f64x2(p: &[f64; 3], plane: &[f64; SECTION_PLANE_F64_LEN], out: &mut Vec<f64>) {
    let (rx, ry, rz) = (p[0] - plane[0], p[1] - plane[1], p[2] - plane[2]);
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let px = f64x2_mul(f64x2_splat(rx), f64x2(plane[6], plane[9]));
        let py = f64x2_mul(f64x2_splat(ry), f64x2(plane[7], plane[10]));
        let pz = f64x2_mul(f64x2_splat(rz), f64x2(plane[8], plane[11]));
        let s = f64x2_add(f64x2_add(px, py), pz);
        out.push(f64x2_extract_lane::<0>(s));
        out.push(f64x2_extract_lane::<1>(s));
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        out.push((rx * plane[6] + ry * plane[7]) + rz * plane[8]);
        out.push((rx * plane[9] + ry * plane[10]) + rz * plane[11]);
    }
}

#[inline(never)]
fn compute_aabb_epsilon_f64x2(
    triangles: &[f64],
    world_limit: f64,
) -> Result<f64, Scene3dKernelError> {
    if triangles.is_empty() {
        return Ok(1e-4);
    }
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    let (min_x, min_y, min_z, max_x, max_y, max_z) = {
        let mut vmin_xy = f64x2_splat(f64::INFINITY);
        let mut vmax_xy = f64x2_splat(f64::NEG_INFINITY);
        let (mut min_z, mut max_z) = (f64::INFINITY, f64::NEG_INFINITY);
        for v in triangles.as_chunks::<3>().0 {
            let (x, y, z) = (v[0], v[1], v[2]);
            if !(x.abs() <= world_limit && y.abs() <= world_limit && z.abs() <= world_limit) {
                return Err(Scene3dKernelError::InvalidParameter);
            }
            let xy = f64x2(x, y);
            vmin_xy = f64x2_min(vmin_xy, xy);
            vmax_xy = f64x2_max(vmax_xy, xy);
            if z < min_z {
                min_z = z;
            }
            if z > max_z {
                max_z = z;
            }
        }
        (
            f64x2_extract_lane::<0>(vmin_xy),
            f64x2_extract_lane::<1>(vmin_xy),
            min_z,
            f64x2_extract_lane::<0>(vmax_xy),
            f64x2_extract_lane::<1>(vmax_xy),
            max_z,
        )
    };
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    let (min_x, min_y, min_z, max_x, max_y, max_z) = {
        let (mut mn, mut mx) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        for v in triangles.as_chunks::<3>().0 {
            for a in 0..3 {
                let val = v[a];
                if !val.is_finite() || val.abs() > world_limit {
                    return Err(Scene3dKernelError::InvalidParameter);
                }
                if val < mn[a] {
                    mn[a] = val;
                }
                if val > mx[a] {
                    mx[a] = val;
                }
            }
        }
        (mn[0], mn[1], mn[2], mx[0], mx[1], mx[2])
    };
    Ok(clamp_f64(
        hypot3_f64(max_x - min_x, max_y - min_y, max_z - min_z) * 1e-8,
        1e-7,
        1e-4,
    ))
}

/// 단면 평면 AABB 엡실론·교차 선분 추출·Sutherland-Hodgman 반공간 클리핑 통합 커널.
#[allow(clippy::too_many_arguments)]
pub fn section_plane_clip_and_intersect_f64(
    triangles: &[f64],
    plane_f64: &[f64],
    world_limit: f64,
    override_epsilon: f64,
    flags: u32,
    max_segments: usize,
    out_segments_f64: Option<&mut [f64]>,
    out_coplanar_i8: Option<&mut [i8]>,
    out_kept_f32: Option<&mut [f32]>,
    out_stats_u32: &mut [u32],
    out_epsilon_f64: &mut [f64],
) -> Result<usize, Scene3dKernelError> {
    if !triangles.len().is_multiple_of(9)
        || out_stats_u32.len() < SECTION_STATS_U32_LEN
        || out_epsilon_f64.is_empty()
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if flags > (SECTION_FLAG_COMPUTE_EPSILON | SECTION_FLAG_INTERSECT | SECTION_FLAG_CLIP_KEPT)
        || !world_limit.is_finite()
        || world_limit <= 0.0
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let do_eps = (flags & SECTION_FLAG_COMPUTE_EPSILON) != 0;
    let do_intersect = (flags & SECTION_FLAG_INTERSECT) != 0;
    let do_clip = (flags & SECTION_FLAG_CLIP_KEPT) != 0;
    let tri_count = triangles.len() / 9;

    if do_intersect && max_segments > 0 {
        let seg_req = max_segments
            .checked_mul(4)
            .ok_or(Scene3dKernelError::InvalidDimensions)?;
        if out_segments_f64
            .as_deref()
            .is_none_or(|b| b.len() < seg_req)
            || out_coplanar_i8
                .as_deref()
                .is_none_or(|b| b.len() < max_segments)
        {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    }
    if do_clip && tri_count > 0 {
        let kept_req = tri_count
            .checked_mul(18)
            .ok_or(Scene3dKernelError::InvalidDimensions)?;
        if out_kept_f32.as_deref().is_none_or(|b| b.len() < kept_req) {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    }
    let plane_arr: Option<&[f64; SECTION_PLANE_F64_LEN]> = if do_intersect || do_clip {
        let arr: &[f64; SECTION_PLANE_F64_LEN] = plane_f64
            .try_into()
            .map_err(|_| Scene3dKernelError::BufferLengthMismatch)?;
        if !all_finite_f64(arr) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        Some(arr)
    } else {
        None
    };

    let epsilon = if do_eps {
        compute_aabb_epsilon_f64x2(triangles, world_limit)?
    } else {
        if !override_epsilon.is_finite() || override_epsilon < 0.0 || !all_finite_f64(triangles) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        override_epsilon
    };

    // 기존 Vec<f64>/Vec<u8> 타입만 재사용해 RawVec 모노모피즘을 방지한다.
    let mut seg_buf: Vec<f64> = Vec::new();
    let mut cop_buf: Vec<u8> = Vec::new();
    let mut d = [0.0_f64; 3];
    if let (true, Some(plane_ref)) = (do_intersect, plane_arr) {
        for tri in triangles.as_chunks::<9>().0 {
            tri_plane_dists_into(tri, plane_ref, &mut d);
            let (mut sides, mut zeros, mut z_cnt) = ([0i8; 3], [0usize; 3], 0usize);
            let (mut has_pos, mut has_neg) = (false, false);
            for j in 0..3 {
                if d[j].abs() <= epsilon {
                    zeros[z_cnt] = j;
                    z_cnt += 1;
                } else if d[j] > 0.0 {
                    sides[j] = 1;
                    has_pos = true;
                } else {
                    sides[j] = -1;
                    has_neg = true;
                }
            }
            let mut end_a = [0.0_f64; 3];
            let mut end_b = [0.0_f64; 3];
            let mut emit = false;
            let mut cop = 0i8;
            if z_cnt == 2 {
                let other = sides[3 - zeros[0] - zeros[1]];
                if other == 1 || other == -1 {
                    let (a0, b0) = (zeros[0] * 3, zeros[1] * 3);
                    end_a = [tri[a0], tri[a0 + 1], tri[a0 + 2]];
                    end_b = [tri[b0], tri[b0 + 1], tri[b0 + 2]];
                    cop = other;
                    emit = true;
                }
            } else if has_pos && has_neg {
                let mut hits = [[0.0_f64; 3]; 3];
                let mut h_cnt = 0usize;
                for &zi in &zeros[..z_cnt] {
                    let b = zi * 3;
                    hits[h_cnt] = [tri[b], tri[b + 1], tri[b + 2]];
                    h_cnt += 1;
                }
                for j in 0..3 {
                    let k = (j + 1) % 3;
                    if sides[j] * sides[k] < 0 {
                        hits[h_cnt] = lerp_edge(tri, j, k, d[j] / (d[j] - d[k]));
                        h_cnt += 1;
                    }
                }
                if h_cnt == 2 {
                    end_a = hits[0];
                    end_b = hits[1];
                    emit = true;
                }
            }
            if emit {
                if cop_buf.len() >= max_segments {
                    return Err(Scene3dKernelError::BudgetExceeded);
                }
                push_project_2d_f64x2(&end_a, plane_ref, &mut seg_buf);
                push_project_2d_f64x2(&end_b, plane_ref, &mut seg_buf);
                cop_buf.push(cop as u8);
            }
        }
    }

    let seg_count = cop_buf.len();
    if let (Some(out_seg), Some(out_cop)) = (out_segments_f64, out_coplanar_i8) {
        copy_slice_prefix(out_seg, &seg_buf);
        let cop_n = out_cop.len().min(cop_buf.len());
        for i in 0..cop_n {
            out_cop[i] = cop_buf[i] as i8;
        }
    }

    let mut kept_tris = 0usize;
    if let (true, Some(out_kept), Some(plane_ref)) = (do_clip, out_kept_f32, plane_arr) {
        let mut write = 0usize;
        for tri in triangles.as_chunks::<9>().0 {
            tri_plane_dists_into(tri, plane_ref, &mut d);
            let mut poly = [[0.0_f64; 3]; 4];
            let mut p_len = 0usize;
            for j in 0..3 {
                let k = (j + 1) % 3;
                if d[j] >= 0.0 {
                    let b = j * 3;
                    poly[p_len] = [tri[b], tri[b + 1], tri[b + 2]];
                    p_len += 1;
                }
                if (d[j] < 0.0) != (d[k] < 0.0) {
                    poly[p_len] = lerp_edge(tri, j, k, d[j] / (d[j] - d[k]));
                    p_len += 1;
                }
            }
            for j in 1..p_len.saturating_sub(1) {
                for v3 in [poly[0], poly[j], poly[j + 1]] {
                    out_kept[write] = v3[0] as f32;
                    out_kept[write + 1] = v3[1] as f32;
                    out_kept[write + 2] = v3[2] as f32;
                    write += 3;
                }
                kept_tris += 1;
            }
        }
    }

    out_stats_u32[0] = seg_count as u32;
    out_stats_u32[1] = kept_tris as u32;
    out_epsilon_f64[0] = epsilon;
    Ok(tri_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clips_intersects_and_enforces_world_limit_and_segment_budget_zero_mutation() {
        let tris = [0.0_f64, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 2.0, 0.0];
        let plane = [
            0.0_f64, 1.0, 0.0, 0.0, -1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, -1.0,
        ];
        let mut segs = [99.0_f64; 4];
        let mut cop = [9i8; 1];
        let mut kept = [99.0_f32; 18];
        let mut stats = [7u32; 2];
        let mut eps = [7.0_f64; 1];

        assert_eq!(
            section_plane_clip_and_intersect_f64(
                &tris,
                &plane,
                10_000.0,
                0.0,
                7,
                0,
                None,
                None,
                Some(&mut kept),
                &mut stats,
                &mut eps,
            ),
            Err(Scene3dKernelError::BudgetExceeded),
        );
        assert!(kept.iter().all(|&v| v == 99.0) && stats == [7, 7]);

        let bad = [20_000.0_f64, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 2.0, 0.0];
        assert_eq!(
            section_plane_clip_and_intersect_f64(
                &bad,
                &plane,
                10_000.0,
                0.0,
                7,
                1,
                Some(&mut segs),
                Some(&mut cop),
                Some(&mut kept),
                &mut stats,
                &mut eps,
            ),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert!(segs.iter().all(|&v| v == 99.0));

        assert_eq!(
            section_plane_clip_and_intersect_f64(
                &tris,
                &plane,
                10_000.0,
                0.0,
                7,
                1,
                Some(&mut segs),
                Some(&mut cop),
                Some(&mut kept),
                &mut stats,
                &mut eps,
            )
            .unwrap(),
            1,
        );
        assert_eq!(stats, [1, 2]);
        assert_eq!(cop[0], 0);
        assert!((segs[0] - 1.0).abs() < 1e-12 && (segs[2] - 0.0).abs() < 1e-12);

        // Empty mesh with do_clip=true and out_kept=None must succeed cleanly (0 tris).
        assert_eq!(
            section_plane_clip_and_intersect_f64(
                &[],
                &plane,
                10_000.0,
                0.0,
                7,
                0,
                None,
                None,
                None,
                &mut stats,
                &mut eps,
            )
            .unwrap(),
            0,
        );
        assert_eq!(stats, [0, 0]);
    }
}
