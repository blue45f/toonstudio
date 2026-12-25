//! Hybrid DCC 8브러시 스컬프트 변형 커널.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::scalar_clamp_sort::build_axis_mirror_signs;
use crate::scalar_clamp_sort::Int3WeldMap;
use crate::simd_math::{hypot3_f64, sculpt_dist_sq_4, sqrt_f64};
use crate::skp_topology_and_hybrid_sculpt::{
    build_sculpt_csr_adjacency, quant_grid, tri_cross_f64, HybridSculptBrushKind,
    HybridSculptParams, WELD_GRID_PER_METER,
};
use crate::Scene3dKernelError;

fn compute_sculpt_vertex_normals_f64(positions: &[f32], indices: &[u32]) -> Vec<f64> {
    let mut normals = vec![0.0_f64; positions.len()];
    for tri in indices.as_chunks::<3>().0 {
        let (_, _, _, cr) = tri_cross_f64(positions, tri);
        for &idx in tri {
            let b = (idx as usize) * 3;
            normals[b] += cr[0];
            normals[b + 1] += cr[1];
            normals[b + 2] += cr[2];
        }
    }
    for n in normals.as_chunks_mut::<3>().0 {
        let len_sq = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
        if len_sq > 0.0 {
            let inv = 1.0 / sqrt_f64(len_sq);
            n[0] *= inv;
            n[1] *= inv;
            n[2] *= inv;
        }
    }
    normals
}

fn build_hybrid_mirror_signs(center: [f32; 3], symmetry_mask: u32) -> ([[f64; 3]; 8], usize) {
    let mut active_mask = 0u32;
    for (axis, &c) in center.iter().enumerate() {
        if (symmetry_mask & (1 << axis)) != 0 && c.abs() > 1e-6 {
            active_mask |= 1 << axis;
        }
    }
    let (signs_f32, count) = build_axis_mirror_signs(active_mask, false);
    let mut signs = [[1.0_f64; 3]; 8];
    for i in 0..count {
        signs[i] = [
            f64::from(signs_f32[i][0]),
            f64::from(signs_f32[i][1]),
            f64::from(signs_f32[i][2]),
        ];
    }
    (signs, count)
}

/// 4) Hybrid DCC 8브러시(`Grab/Smooth/Inflate/Clay/Crease/Flatten/Scrape/SnakeHook`) 변형 커널.
///
/// Hermite 감쇠(`t^2 * (3 - 2t)`), 선택적 `mask`, X/Y/Z 대칭 및 CSR 라플라시안 스무딩을 지원한다.
#[allow(clippy::too_many_arguments)]
pub fn hybrid_sculpt_deform_f32(
    positions: &mut [f32],
    indices: Option<&[u32]>,
    normals: Option<&[f32]>,
    mask: Option<&[f32]>,
    csr_offsets: Option<&[u32]>,
    csr_neighbors: Option<&[u32]>,
    params: &HybridSculptParams,
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let n = positions.len() / 3;
    if !params.radius.is_finite()
        || params.radius <= 0.0
        || !params.strength.is_finite()
        || params.symmetry_mask > 7
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if mask.is_some_and(|m| m.len() != n) || normals.is_some_and(|nr| nr.len() != positions.len()) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(idx) = indices {
        if !idx.len().is_multiple_of(3) {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        if idx.iter().any(|&v| (v as usize) >= n) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    if let (Some(off), Some(nbr)) = (csr_offsets, csr_neighbors) {
        if !off.is_empty() && off.len() != n + 1 {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        if off.last().is_some_and(|&last| (last as usize) > nbr.len()) {
            return Err(Scene3dKernelError::OutOfBounds);
        }
    }
    if n == 0 {
        return Ok(0);
    }

    let uses_v_nrm = matches!(
        params.brush,
        HybridSculptBrushKind::Inflate
            | HybridSculptBrushKind::Clay
            | HybridSculptBrushKind::Crease
    );
    let vertex_normals: Option<Vec<f64>> = if uses_v_nrm {
        if let Some(idx) = indices {
            Some(compute_sculpt_vertex_normals_f64(positions, idx))
        } else if let Some(nr) = normals {
            let mut out = vec![0.0_f64; nr.len()];
            for i in 0..nr.len() {
                out[i] = f64::from(nr[i]);
            }
            Some(out)
        } else {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    } else {
        None
    };

    let dir = if let Some(d) = params.direction {
        [f64::from(d[0]), f64::from(d[1]), f64::from(d[2])]
    } else if !uses_v_nrm {
        let mut s = [0.0_f64; 3];
        if let Some(idx) = indices {
            for tri in idx.as_chunks::<3>().0 {
                let (_, _, _, cr) = tri_cross_f64(positions, tri);
                s[0] += cr[0];
                s[1] += cr[1];
                s[2] += cr[2];
            }
        }
        let len = hypot3_f64(s[0], s[1], s[2]);
        if len > 1e-6 {
            [s[0] / len, s[1] / len, s[2] / len]
        } else {
            [0.0, 1.0, 0.0]
        }
    } else {
        [0.0, 1.0, 0.0]
    };
    let dl = {
        let r = hypot3_f64(dir[0], dir[1], dir[2]);
        if r == 0.0 {
            1.0
        } else {
            r
        }
    };

    let (mirror_signs, mirror_count) =
        build_hybrid_mirror_signs(params.center, params.symmetry_mask);
    let snapshot: Option<Vec<f32>> = if mirror_count > 1 {
        Some(positions.to_vec())
    } else {
        None
    };
    let spatial_map: Option<Int3WeldMap> = if uses_v_nrm && mirror_count > 1 {
        let src_ref = snapshot.as_deref().unwrap_or(positions);
        let mut gm = Int3WeldMap::with_capacity(n);
        for k in 0..n {
            let b = k * 3;
            let key = [
                quant_grid(f64::from(src_ref[b]), WELD_GRID_PER_METER),
                quant_grid(f64::from(src_ref[b + 1]), WELD_GRID_PER_METER),
                quant_grid(f64::from(src_ref[b + 2]), WELD_GRID_PER_METER),
            ];
            let _ = gm.get_or_insert(key, k as u32);
        }
        Some(gm)
    } else {
        None
    };

    let (mut built_off, mut built_nbr) = (Vec::new(), Vec::new());
    if params.brush == HybridSculptBrushKind::Smooth
        && (csr_offsets.is_none() || csr_neighbors.is_none())
    {
        if let Some(idx) = indices {
            built_off = vec![0u32; n + 1];
            built_nbr = vec![0u32; idx.len() * 2];
            let used = build_sculpt_csr_adjacency(idx, n, false, &mut built_off, &mut built_nbr)?;
            built_nbr.truncate(used);
        }
    }
    let (smooth_off, smooth_nbr) = (
        csr_offsets.unwrap_or(&built_off),
        csr_neighbors.unwrap_or(&built_nbr),
    );
    let (rad_f64, str_f64) = (f64::from(params.radius), f64::from(params.strength));
    let broad_r2 = (params.radius * 1.001 + 1e-4) * (params.radius * 1.001 + 1e-4);
    let mut hits = 0usize;

    for sign in &mirror_signs[..mirror_count] {
        let (sx_s, sy_s, sz_s) = (sign[0], sign[1], sign[2]);
        let (dcx, dcy, dcz) = (
            f64::from(params.center[0]) * sx_s,
            f64::from(params.center[1]) * sy_s,
            f64::from(params.center[2]) * sz_s,
        );
        let (ddx, ddy, ddz) = (
            (dir[0] * sx_s) / dl,
            (dir[1] * sy_s) / dl,
            (dir[2] * sz_s) / dl,
        );
        let mirrored = sx_s != 1.0 || sy_s != 1.0 || sz_s != 1.0;
        let center_f32 = [dcx as f32, dcy as f32, dcz as f32];

        let mut i = 0usize;
        while i < n {
            if i + 4 <= n {
                let s = snapshot.as_deref().unwrap_or(positions);
                let b = i * 3;
                let d2 = sculpt_dist_sq_4(
                    [s[b], s[b + 3], s[b + 6], s[b + 9]],
                    [s[b + 1], s[b + 4], s[b + 7], s[b + 10]],
                    [s[b + 2], s[b + 5], s[b + 8], s[b + 11]],
                    center_f32,
                );
                if d2[0] > broad_r2 && d2[1] > broad_r2 && d2[2] > broad_r2 && d2[3] > broad_r2 {
                    i += 4;
                    continue;
                }
            }
            let block_end = (i + 4).min(n);
            for v in i..block_end {
                let m = mask.map_or(1.0, |ms| f64::from(ms[v]));
                if m <= 0.0 {
                    continue;
                }
                let b = v * 3;
                let sr_v = snapshot.as_deref().unwrap_or(positions);
                let (sx, sy, sz) = (
                    f64::from(sr_v[b]),
                    f64::from(sr_v[b + 1]),
                    f64::from(sr_v[b + 2]),
                );
                let dist = hypot3_f64(sx - dcx, sy - dcy, sz - dcz);
                if dist >= rad_f64 {
                    continue;
                }
                let t = 1.0 - dist / rad_f64;
                let w = t * t * (3.0 - 2.0 * t) * str_f64 * m;
                if w == 0.0 {
                    continue;
                }
                let (x, y, z) = (
                    f64::from(positions[b]),
                    f64::from(positions[b + 1]),
                    f64::from(positions[b + 2]),
                );

                let mut delta: Option<[f64; 3]> = None;
                match params.brush {
                    HybridSculptBrushKind::Grab | HybridSculptBrushKind::SnakeHook => {
                        delta = Some([ddx * w, ddy * w, ddz * w]);
                    }
                    HybridSculptBrushKind::Inflate
                    | HybridSculptBrushKind::Clay
                    | HybridSculptBrushKind::Crease => {
                        let vn = vertex_normals
                            .as_deref()
                            .ok_or(Scene3dKernelError::InvalidParameter)?;
                        let (mut nx, mut ny, mut nz) = (vn[b], vn[b + 1], vn[b + 2]);
                        if mirrored {
                            if let Some(gm) = spatial_map.as_ref() {
                                let pk = [
                                    quant_grid(sx * sx_s, WELD_GRID_PER_METER),
                                    quant_grid(sy * sy_s, WELD_GRID_PER_METER),
                                    quant_grid(sz * sz_s, WELD_GRID_PER_METER),
                                ];
                                if let Some(si) = gm.get(pk) {
                                    let sb = (si as usize) * 3;
                                    nx = vn[sb] * sx_s;
                                    ny = vn[sb + 1] * sy_s;
                                    nz = vn[sb + 2] * sz_s;
                                }
                            }
                        }
                        let amt = match params.brush {
                            HybridSculptBrushKind::Clay => w * 0.5,
                            HybridSculptBrushKind::Crease => -w * 0.5,
                            _ => w,
                        };
                        delta = Some([nx * amt, ny * amt, nz * amt]);
                    }
                    HybridSculptBrushKind::Flatten | HybridSculptBrushKind::Scrape => {
                        let signed = (sx - dcx) * ddx + (sy - dcy) * ddy + (sz - dcz) * ddz;
                        if params.brush == HybridSculptBrushKind::Flatten || signed > 0.0 {
                            let step = if params.brush == HybridSculptBrushKind::Scrape {
                                signed.max(0.0) * w
                            } else {
                                signed * w
                            };
                            delta = Some([-ddx * step, -ddy * step, -ddz * step]);
                        }
                    }
                    HybridSculptBrushKind::Smooth => {
                        if smooth_off.len() == n + 1 {
                            let (st, en) = (
                                smooth_off[v] as usize,
                                (smooth_off[v + 1] as usize).min(smooth_nbr.len()),
                            );
                            let (mut ax, mut ay, mut az, mut cnt) =
                                (0.0_f64, 0.0_f64, 0.0_f64, 0u32);
                            for &nbr in &smooth_nbr[st..en] {
                                let j = (nbr as usize) * 3;
                                if j + 2 < positions.len() {
                                    let sr = snapshot.as_deref().unwrap_or(positions);
                                    ax += f64::from(sr[j]);
                                    ay += f64::from(sr[j + 1]);
                                    az += f64::from(sr[j + 2]);
                                    cnt += 1;
                                }
                            }
                            if cnt > 0 {
                                let inv = 1.0 / f64::from(cnt);
                                delta = Some([
                                    (ax * inv - sx) * w,
                                    (ay * inv - sy) * w,
                                    (az * inv - sz) * w,
                                ]);
                            }
                        }
                    }
                }
                if let Some(d) = delta {
                    positions[b] = (x + d[0]) as f32;
                    positions[b + 1] = (y + d[1]) as f32;
                    positions[b + 2] = (z + d[2]) as f32;
                    hits += 1;
                }
            }
            i = block_end;
        }
    }
    Ok(hits)
}
