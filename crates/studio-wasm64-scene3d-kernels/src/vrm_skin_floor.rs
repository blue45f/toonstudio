//! VRM 체형 살갗 바닥(Skin Floor) 최근접 삼각형 투영 SIMD128(`f64x2`) 커널 (Export #58).
//!
//! `apps/web/src/domains/creator/vrm/studio-vrm-body-shape-transfer.ts::createStudioVrmSkinFloor`
//! 와 0-ULP 결정론(오름차순 `0..tri_count` CSR 격자 삽입 순서, `cx-1..=cx+1` 중첩 질의 순서,
//! Ericson 5.1.5 `closest_barycentric`, 법선 길이 `> 1e-9` 및 안쪽 `< -1e-4` 가드)으로 일치한다.
//! 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::mesh_sculpt_and_skp::hash_cell;
use crate::simd_math::{hypot3_f64, sqrt_f64};
use crate::xpbd_cloth_capsules::all_finite_f64;
use crate::{floor_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_splat};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_splat};

/// CSR 격자 셀-삼각형 삽입 총량 상한 (초과 시 출력 0-mutation `BudgetExceeded`).
pub const VRM_SKIN_FLOOR_MAX_CELL_INSERTIONS: usize = 2_000_000;

/// 안전한 정확 정수 격자 좌표 상한 (`2^52 - 2`, ±1 이웃 포함 무손실).
const SAFE_CELL_BOUND: f64 = 4_503_599_627_370_494.0;

#[inline(always)]
fn dot_pair_f64x2(ab: [f64; 3], ac: [f64; 3], p: [f64; 3]) -> (f64, f64) {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let vx = f64x2_mul(f64x2(ab[0], ac[0]), f64x2_splat(p[0]));
        let vy = f64x2_mul(f64x2(ab[1], ac[1]), f64x2_splat(p[1]));
        let vz = f64x2_mul(f64x2(ab[2], ac[2]), f64x2_splat(p[2]));
        let sum = f64x2_add(f64x2_add(vx, vy), vz);
        (f64x2_extract_lane::<0>(sum), f64x2_extract_lane::<1>(sum))
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        (
            (ab[0] * p[0] + ab[1] * p[1]) + ab[2] * p[2],
            (ac[0] * p[0] + ac[1] * p[1]) + ac[2] * p[2],
        )
    }
}

/// Ericson 5.1.5 삼각형 최근접 무게중심 좌표 `(u, v, w)` (`f64x2` 내적 쌍 병렬 계산).
#[inline(never)]
fn closest_barycentric(px: f64, py: f64, pz: f64, c: &[f64]) -> (f64, f64, f64) {
    let (ax, ay, az) = (c[0], c[1], c[2]);
    let ab = [c[3] - ax, c[4] - ay, c[5] - az];
    let ac = [c[6] - ax, c[7] - ay, c[8] - az];
    let ap = [px - ax, py - ay, pz - az];
    let (d1, d2) = dot_pair_f64x2(ab, ac, ap);
    if d1 <= 0.0 && d2 <= 0.0 {
        return (1.0, 0.0, 0.0);
    }
    let bp = [ap[0] - ab[0], ap[1] - ab[1], ap[2] - ab[2]];
    let (d3, d4) = dot_pair_f64x2(ab, ac, bp);
    if d3 >= 0.0 && d4 <= d3 {
        return (0.0, 1.0, 0.0);
    }
    let vc = d1 * d4 - d3 * d2;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        let v = d1 / (d1 - d3);
        return (1.0 - v, v, 0.0);
    }
    let cp = [ap[0] - ac[0], ap[1] - ac[1], ap[2] - ac[2]];
    let (d5, d6) = dot_pair_f64x2(ab, ac, cp);
    if d6 >= 0.0 && d5 <= d6 {
        return (0.0, 0.0, 1.0);
    }
    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        let w = d2 / (d2 - d6);
        return (1.0 - w, 0.0, w);
    }
    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0 {
        let w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
        return (0.0, 1.0 - w, w);
    }
    let denom = 1.0 / ((va + vb) + vc);
    let v = vb * denom;
    let w = vc * denom;
    ((1.0 - v) - w, v, w)
}

#[inline]
fn blend_tri_attr(arr: &[f64], i0: usize, i1: usize, i2: usize, u: f64, v: f64, w: f64) -> [f64; 3] {
    [
        (u * arr[i0] + v * arr[i1]) + w * arr[i2],
        (u * arr[i0 + 1] + v * arr[i1 + 1]) + w * arr[i2 + 1],
        (u * arr[i0 + 2] + v * arr[i1 + 2]) + w * arr[i2 + 2],
    ]
}

#[inline]
fn cell_index_checked(val: f64, radius: f64) -> Option<i64> {
    let q = floor_f64(val / radius);
    if !q.is_finite() || q.abs() > SAFE_CELL_BOUND { None } else { Some(q as i64) }
}

#[inline(never)]
fn count_cell(
    table: &mut Vec<u32>,
    cell_keys: &mut Vec<[i64; 3]>,
    cell_counts: &mut Vec<u32>,
    key: [i64; 3],
) {
    if cell_keys.len() * 2 >= table.len() {
        let new_cap = (table.len() * 2).max(64);
        let mask = new_cap - 1;
        let mut rebuilt = vec![u32::MAX; new_cap];
        for (cid, &k) in cell_keys.iter().enumerate() {
            let mut slot = hash_cell(k[0], k[1], k[2]) & mask;
            while rebuilt[slot] != u32::MAX {
                slot = (slot + 1) & mask;
            }
            rebuilt[slot] = cid as u32;
        }
        *table = rebuilt;
    }
    let mask = table.len() - 1;
    let mut slot = hash_cell(key[0], key[1], key[2]) & mask;
    loop {
        let entry = table[slot];
        if entry == u32::MAX {
            table[slot] = cell_keys.len() as u32;
            cell_keys.push(key);
            cell_counts.push(1);
            return;
        }
        let cid = entry as usize;
        if cell_keys[cid] == key {
            cell_counts[cid] += 1;
            return;
        }
        slot = (slot + 1) & mask;
    }
}

#[inline]
fn lookup_cell(table: &[u32], cell_keys: &[[i64; 3]], key: [i64; 3]) -> Option<usize> {
    let mask = table.len() - 1;
    let mut slot = hash_cell(key[0], key[1], key[2]) & mask;
    loop {
        let entry = table[slot];
        if entry == u32::MAX { return None; }
        let cid = entry as usize;
        if cell_keys[cid] == key { return Some(cid); }
        slot = (slot + 1) & mask;
    }
}

/// 몸 메시 삼각형 면의 구운 변위·법선 바닥으로 질의 점들의 추가 밀어내기 변위를 일괄 투영한다.
#[allow(clippy::too_many_arguments)]
pub fn vrm_skin_floor_project_f64(
    body_pos: &[f64],
    body_nrm: &[f64],
    body_disp: &[f64],
    body_indices: &[u32],
    query_pts: &[f64],
    query_moves: &[f64],
    radius: f64,
    out_extras: &mut [f64],
) -> Result<usize, Scene3dKernelError> {
    if !body_pos.len().is_multiple_of(3)
        || body_nrm.len() != body_pos.len()
        || body_disp.len() != body_pos.len()
        || !body_indices.len().is_multiple_of(3)
        || !query_pts.len().is_multiple_of(3)
        || query_moves.len() != query_pts.len()
        || out_extras.len() != query_pts.len()
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !radius.is_finite()
        || !all_finite_f64(body_pos)
        || !all_finite_f64(body_nrm)
        || !all_finite_f64(body_disp)
        || !all_finite_f64(query_pts)
        || !all_finite_f64(query_moves)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let body_v_count = body_pos.len() / 3;
    let tri_count = body_indices.len() / 3;
    let query_count = query_pts.len() / 3;
    if body_indices.iter().any(|&idx| (idx as usize) >= body_v_count) {
        return Err(Scene3dKernelError::OutOfBounds);
    }
    if query_count == 0 {
        return Ok(0);
    }
    if tri_count == 0 || radius <= 0.0 {
        out_extras.fill(0.0);
        return Ok(query_count);
    }

    // Pass 0: 삼각형 정점·경계구·격자 범위 사전 계산 및 총 삽입량 예산 검증(출력 변경 전 fail-closed)
    let mut corners = vec![0.0_f64; tri_count * 9];
    let mut spheres = vec![0.0_f64; tri_count * 4];
    let mut tri_bounds = vec![[0i64; 3]; tri_count * 2];
    let mut grid_min = [i64::MAX; 3];
    let mut grid_max = [i64::MIN; 3];
    let mut total_insertions = 0usize;

    for t in 0..tri_count {
        let c = &mut corners[t * 9..t * 9 + 9];
        for corner in 0..3 {
            let v_off = body_indices[t * 3 + corner] as usize * 3;
            c[corner * 3..corner * 3 + 3].copy_from_slice(&body_pos[v_off..v_off + 3]);
        }
        let s = &mut spheres[t * 4..t * 4 + 4];
        for axis in 0..3 {
            s[axis] = ((c[axis] + c[3 + axis]) + c[6 + axis]) / 3.0;
        }
        let mut reach = 0.0_f64;
        for corner in 0..3 {
            let d = hypot3_f64(c[corner * 3] - s[0], c[corner * 3 + 1] - s[1], c[corner * 3 + 2] - s[2]);
            if d > reach { reach = d; }
        }
        s[3] = reach;

        let (mut lo_v, mut hi_v) = ([0i64; 3], [0i64; 3]);
        let mut span = 1usize;
        for axis in 0..3 {
            let (v0, v1, v2) = (c[axis], c[3 + axis], c[6 + axis]);
            let lo = cell_index_checked(v0.min(v1).min(v2), radius)
                .ok_or(Scene3dKernelError::BudgetExceeded)?;
            let hi = cell_index_checked(v0.max(v1).max(v2), radius)
                .ok_or(Scene3dKernelError::BudgetExceeded)?;
            lo_v[axis] = lo;
            hi_v[axis] = hi;
            if lo < grid_min[axis] { grid_min[axis] = lo; }
            if hi > grid_max[axis] { grid_max[axis] = hi; }
            let axis_span = (hi - lo) as u64 + 1;
            if axis_span > VRM_SKIN_FLOOR_MAX_CELL_INSERTIONS as u64 {
                return Err(Scene3dKernelError::BudgetExceeded);
            }
            span = span
                .checked_mul(axis_span as usize)
                .filter(|&sp| sp <= VRM_SKIN_FLOOR_MAX_CELL_INSERTIONS)
                .ok_or(Scene3dKernelError::BudgetExceeded)?;
        }
        total_insertions = total_insertions
            .checked_add(span)
            .filter(|&tot| tot <= VRM_SKIN_FLOOR_MAX_CELL_INSERTIONS)
            .ok_or(Scene3dKernelError::BudgetExceeded)?;
        tri_bounds[t * 2] = lo_v;
        tri_bounds[t * 2 + 1] = hi_v;
    }

    // Pass 1: 고유 격자 셀 등록 및 셀당 삼각형 개수 집계
    let mut table = vec![u32::MAX; (tri_count * 2).next_power_of_two().max(64)];
    let mut cell_keys: Vec<[i64; 3]> = Vec::with_capacity(tri_count);
    let mut cell_counts: Vec<u32> = Vec::with_capacity(tri_count);
    for pair in tri_bounds.as_chunks::<2>().0 {
        let (lo_v, hi_v) = (pair[0], pair[1]);
        for x in lo_v[0]..=hi_v[0] {
            for y in lo_v[1]..=hi_v[1] {
                for z in lo_v[2]..=hi_v[2] {
                    count_cell(&mut table, &mut cell_keys, &mut cell_counts, [x, y, z]);
                }
            }
        }
    }

    // Pass 2: 오름차순 `0..tri_count` CSR 배열 구축 (`cell_counts`를 커서로 재활용)
    let cell_count = cell_keys.len();
    let mut cell_offsets = vec![0u32; cell_count + 1];
    let mut running = 0u32;
    for i in 0..cell_count {
        cell_offsets[i] = running;
        running += cell_counts[i];
    }
    cell_offsets[cell_count] = running;
    cell_counts.fill(0);

    let mut csr_tris = vec![0u32; total_insertions];
    for (t, pair) in tri_bounds.as_chunks::<2>().0.iter().enumerate() {
        let (lo_v, hi_v, t32) = (pair[0], pair[1], t as u32);
        for x in lo_v[0]..=hi_v[0] {
            for y in lo_v[1]..=hi_v[1] {
                for z in lo_v[2]..=hi_v[2] {
                    if let Some(cid) = lookup_cell(&table, &cell_keys, [x, y, z]) {
                        let dst = (cell_offsets[cid] + cell_counts[cid]) as usize;
                        csr_tris[dst] = t32;
                        cell_counts[cid] += 1;
                    }
                }
            }
        }
    }

    out_extras.fill(0.0);
    let mut seen = vec![0u32; tri_count];
    let radius_sq = radius * radius;
    let g_lo = [(grid_min[0] - 1) as f64, (grid_min[1] - 1) as f64, (grid_min[2] - 1) as f64];
    let g_hi = [(grid_max[0] + 1) as f64, (grid_max[1] + 1) as f64, (grid_max[2] + 1) as f64];

    for q in 0..query_count {
        let q_off = q * 3;
        let (px, py, pz) = (query_pts[q_off], query_pts[q_off + 1], query_pts[q_off + 2]);
        let (cx_f, cy_f, cz_f) = (floor_f64(px / radius), floor_f64(py / radius), floor_f64(pz / radius));
        if !cx_f.is_finite() || !cy_f.is_finite() || !cz_f.is_finite()
            || cx_f < g_lo[0] || cx_f > g_hi[0]
            || cy_f < g_lo[1] || cy_f > g_hi[1]
            || cz_f < g_lo[2] || cz_f > g_hi[2]
        {
            continue;
        }
        let (cx, cy, cz) = (cx_f as i64, cy_f as i64, cz_f as i64);
        let stamp = (q + 1) as u32;
        let mut best_sq = radius_sq;
        let mut found: i32 = -1;
        let (mut fu, mut fv, mut fw) = (0.0_f64, 0.0_f64, 0.0_f64);

        for x in (cx - 1)..=(cx + 1) {
            for y in (cy - 1)..=(cy + 1) {
                for z in (cz - 1)..=(cz + 1) {
                    let Some(cid) = lookup_cell(&table, &cell_keys, [x, y, z]) else { continue };
                    for &tri_u32 in &csr_tris[cell_offsets[cid] as usize..cell_offsets[cid + 1] as usize] {
                        let tri = tri_u32 as usize;
                        if seen[tri] == stamp { continue; }
                        seen[tri] = stamp;
                        let s = &spheres[tri * 4..tri * 4 + 4];
                        let (sx, sy, sz) = (px - s[0], py - s[1], pz - s[2]);
                        let gap = sqrt_f64((sx * sx + sy * sy) + sz * sz) - s[3];
                        if gap > 0.0 && gap * gap >= best_sq { continue; }
                        let c = &corners[tri * 9..tri * 9 + 9];
                        let (u, v, w) = closest_barycentric(px, py, pz, c);
                        let at = blend_tri_attr(c, 0, 3, 6, u, v, w);
                        let (dx, dy, dz) = (px - at[0], py - at[1], pz - at[2]);
                        let sq = (dx * dx + dy * dy) + dz * dz;
                        if sq < best_sq {
                            best_sq = sq;
                            found = tri as i32;
                            fu = u;
                            fv = v;
                            fw = w;
                        }
                    }
                }
            }
        }

        if found < 0 { continue; }
        let tri = found as usize;
        let i0 = body_indices[tri * 3] as usize * 3;
        let i1 = body_indices[tri * 3 + 1] as usize * 3;
        let i2 = body_indices[tri * 3 + 2] as usize * 3;
        let n = blend_tri_attr(body_nrm, i0, i1, i2, fu, fv, fw);
        let length = hypot3_f64(n[0], n[1], n[2]);
        if length <= 1e-9 || !length.is_finite() { continue; }
        let at = blend_tri_attr(&corners[tri * 9..tri * 9 + 9], 0, 3, 6, fu, fv, fw);
        if (((px - at[0]) * n[0] + (py - at[1]) * n[1]) + (pz - at[2]) * n[2]) / length < -1e-4 {
            continue;
        }
        let d = blend_tri_attr(body_disp, i0, i1, i2, fu, fv, fw);
        let deficit = (((d[0] - query_moves[q_off]) * n[0] + (d[1] - query_moves[q_off + 1]) * n[1])
            + (d[2] - query_moves[q_off + 2]) * n[2])
            / length;
        if deficit > 0.0 {
            out_extras[q_off] = (deficit * n[0]) / length;
            out_extras[q_off + 1] = (deficit * n[1]) / length;
            out_extras[q_off + 2] = (deficit * n[2]) / length;
        }
    }

    Ok(query_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_deficit_respects_inside_guard_zero_tri_and_budget() {
        let body_pos = [0.0_f64, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0];
        let body_nrm = [0.0_f64, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0];
        let body_disp = [0.0_f64, 0.0, 0.04, 0.0, 0.0, 0.04, 0.0, 0.0, 0.04];
        let body_idx = [0u32, 1, 2];
        let q_pts = [0.25_f64, 0.25, 0.01, 0.25, 0.25, -0.01, 0.25, 0.25, 0.5, 0.25, 0.25, 0.01];
        let q_mov = [0.0_f64, 0.0, 0.01, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.06];
        let mut out = [77.0_f64; 12];

        assert_eq!(
            vrm_skin_floor_project_f64(&body_pos, &body_nrm, &body_disp, &body_idx, &q_pts, &q_mov, f64::NAN, &mut out),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert!(out.iter().all(|&v| v == 77.0));

        assert_eq!(
            vrm_skin_floor_project_f64(&body_pos, &body_nrm, &body_disp, &body_idx, &q_pts, &q_mov, 0.05, &mut out).unwrap(),
            4,
        );
        assert!((out[2] - 0.03).abs() < 1e-15);
        assert_eq!(&out[3..12], &[0.0; 9]);

        out.fill(9.0);
        assert_eq!(
            vrm_skin_floor_project_f64(&body_pos, &body_nrm, &body_disp, &body_idx, &q_pts, &q_mov, 0.0, &mut out).unwrap(),
            4,
        );
        assert!(out.iter().all(|&v| v == 0.0));

        out.fill(42.0);
        assert_eq!(
            vrm_skin_floor_project_f64(&body_pos, &body_nrm, &body_disp, &body_idx, &q_pts, &q_mov, 1e-6, &mut out),
            Err(Scene3dKernelError::BudgetExceeded),
        );
        assert!(out.iter().all(|&v| v == 42.0));
    }
}
