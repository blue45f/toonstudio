//! OpenSKP 메시 토폴로지 분석·인덱스 병합 및 Hybrid DCC 8브러시 스컬프트·CSR 인접 커널.
//!
//! - `analyze_skp_mesh_topology` ↔ `studio-bg3d-skp-mesh-analysis.ts`
//! - `merge_skp_indexed_primitives` ↔ `studio-bg3d-skp-mesh-merge.ts`
//! - `build_sculpt_csr_adjacency` + `hybrid_sculpt_deform_f32` ↔ `studio-hybrid-sculpt-kernel.ts`
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::scalar_clamp_sort::{
    clamp_f64, copy_slice_prefix, copy_slice_range, heapsort_u32_by, Int3WeldMap,
};
use crate::simd_math::sqrt_f64;
use crate::{round_js_f64, Scene3dKernelError};

pub(crate) const WELD_GRID_PER_METER: f64 = 10_000.0;
const DEGENERATE_AREA_SQUARED: f64 = 1e-24;
const COUNTER_CAP: u32 = 0xffff;
const PLANE_NORMAL_QUANT: f64 = 1_000.0;
const PLANE_OFFSET_QUANT: f64 = 10_000.0;
const COPLANAR_BUCKET_PAIR_CAP: usize = 64;
const STRICT_EPS: f64 = 1e-4;

pub const SCULPT_CSR_FLAG_DEDUP_SORTED: u32 = 1 << 0;
pub const HYBRID_SCULPT_FLAG_HAS_DIRECTION: u32 = 1 << 0;

/// Hybrid DCC 8종 스컬프트 브러시 코드 (`studio-hybrid-sculpt-kernel.ts` 일치).
#[repr(u32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HybridSculptBrushKind {
    Grab = 0,
    Smooth = 1,
    Inflate = 2,
    Clay = 3,
    Crease = 4,
    Flatten = 5,
    Scrape = 6,
    SnakeHook = 7,
}

impl HybridSculptBrushKind {
    #[inline]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Grab),
            1 => Some(Self::Smooth),
            2 => Some(Self::Inflate),
            3 => Some(Self::Clay),
            4 => Some(Self::Crease),
            5 => Some(Self::Flatten),
            6 => Some(Self::Scrape),
            7 => Some(Self::SnakeHook),
            _ => None,
        }
    }
}

/// OpenSKP 메시 토폴로지·무결성 분석 요약.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SkpTopologySummary {
    pub vertex_count: u32,
    pub triangle_count: u32,
    pub degenerate_triangles: u32,
    pub shared_edges: u32,
    pub conflicting_edges: u32,
    pub non_manifold_edges: u32,
    pub coplanar_z_fighting_pairs: u32,
    pub orientation_checked: bool,
    pub has_non_finite: bool,
    pub bounds_min: [f32; 3],
    pub bounds_max: [f32; 3],
}

/// Hybrid 8브러시 스컬프트 파라미터.
#[derive(Debug, Clone, Copy)]
pub struct HybridSculptParams {
    pub brush: HybridSculptBrushKind,
    pub symmetry_mask: u32,
    pub center: [f32; 3],
    pub direction: Option<[f32; 3]>,
    pub radius: f32,
    pub strength: f32,
}

#[inline]
fn hash_i64x4(k: [i64; 4]) -> usize {
    let mut h = (k[0] as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    h ^= (k[1] as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h ^= (k[2] as u64).wrapping_mul(0x94D0_49BB_1331_11EB);
    h ^= (k[3] as u64).wrapping_mul(0x517C_C1B7_2722_0A95);
    h = (h ^ (h >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    (h ^ (h >> 27)) as usize
}

#[inline]
fn hash_u64(mut h: u64) -> usize {
    h = (h ^ (h >> 33)).wrapping_mul(0xff51_afd7_ed55_8ccd);
    h = (h ^ (h >> 33)).wrapping_mul(0xc4ce_b9fe_1a85_ec53);
    (h ^ (h >> 33)) as usize
}

#[inline]
pub(crate) fn quant_grid(v: f64, scale: f64) -> i64 {
    let s = v * scale;
    if !s.is_finite() {
        0
    } else {
        clamp_f64(
            round_js_f64(s),
            i64::MIN as f64 / 2.0,
            i64::MAX as f64 / 2.0,
        ) as i64
    }
}

#[inline]
pub(crate) fn tri_cross_f64(
    positions: &[f32],
    tri: &[u32; 3],
) -> ([f64; 3], [f64; 3], [f64; 3], [f64; 3]) {
    let (a, b, c) = (
        (tri[0] as usize) * 3,
        (tri[1] as usize) * 3,
        (tri[2] as usize) * 3,
    );
    let pa = [
        f64::from(positions[a]),
        f64::from(positions[a + 1]),
        f64::from(positions[a + 2]),
    ];
    let pb = [
        f64::from(positions[b]),
        f64::from(positions[b + 1]),
        f64::from(positions[b + 2]),
    ];
    let pc = [
        f64::from(positions[c]),
        f64::from(positions[c + 1]),
        f64::from(positions[c + 2]),
    ];
    let e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    let e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    let cr = [
        e1[1] * e2[2] - e1[2] * e2[1],
        e1[2] * e2[0] - e1[0] * e2[2],
        e1[0] * e2[1] - e1[1] * e2[0],
    ];
    (pa, pb, pc, cr)
}

#[inline]
fn cross2d(ax: f64, ay: f64, bx: f64, by: f64, cx: f64, cy: f64) -> f64 {
    (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
}

#[inline]
fn point_in_tri_2d(px: f64, py: f64, t: &[f64]) -> bool {
    let c0 = cross2d(t[0], t[1], t[2], t[3], px, py);
    let c1 = cross2d(t[2], t[3], t[4], t[5], px, py);
    let c2 = cross2d(t[4], t[5], t[0], t[1], px, py);
    (c0 > STRICT_EPS && c1 > STRICT_EPS && c2 > STRICT_EPS)
        || (c0 < -STRICT_EPS && c1 < -STRICT_EPS && c2 < -STRICT_EPS)
}

#[inline]
fn segs_intersect_2d(a: [f64; 2], b: [f64; 2], c: [f64; 2], d: [f64; 2]) -> bool {
    let (o1, o2) = (
        cross2d(a[0], a[1], b[0], b[1], c[0], c[1]),
        cross2d(a[0], a[1], b[0], b[1], d[0], d[1]),
    );
    let (o3, o4) = (
        cross2d(c[0], c[1], d[0], d[1], a[0], a[1]),
        cross2d(c[0], c[1], d[0], d[1], b[0], b[1]),
    );
    ((o1 > STRICT_EPS && o2 < -STRICT_EPS) || (o1 < -STRICT_EPS && o2 > STRICT_EPS))
        && ((o3 > STRICT_EPS && o4 < -STRICT_EPS) || (o3 < -STRICT_EPS && o4 > STRICT_EPS))
}

#[inline(never)]
fn triangles_overlap_2d(l: &[f64], r: &[f64]) -> bool {
    if l[8] <= r[6] + STRICT_EPS
        || r[8] <= l[6] + STRICT_EPS
        || l[9] <= r[7] + STRICT_EPS
        || r[9] <= l[7] + STRICT_EPS
    {
        return false;
    }
    if ((l[10] - r[10]).abs() <= 1e-3 && (l[11] - r[11]).abs() <= 1e-3)
        || point_in_tri_2d(l[10], l[11], r)
        || point_in_tri_2d(r[10], r[11], l)
        || (0..3).any(|i| point_in_tri_2d(l[i * 2], l[i * 2 + 1], r))
        || (0..3).any(|i| point_in_tri_2d(r[i * 2], r[i * 2 + 1], l))
    {
        return true;
    }
    for i in 0..3 {
        let ni = (i + 1) % 3;
        let (a, b) = ([l[i * 2], l[i * 2 + 1]], [l[ni * 2], l[ni * 2 + 1]]);
        for j in 0..3 {
            let nj = (j + 1) % 3;
            if segs_intersect_2d(a, b, [r[j * 2], r[j * 2 + 1]], [r[nj * 2], r[nj * 2 + 1]]) {
                return true;
            }
        }
    }
    false
}

#[inline(never)]
fn count_coplanar_z_fighting(positions: &[f32], indices: &[u32]) -> u32 {
    let tri_count = indices.len() / 3;
    if tri_count < 2 {
        return 0;
    }
    let cap = (tri_count * 2).next_power_of_two().max(16);
    let mask = cap - 1;
    // 평탄 Vec<i64>/Vec<f64>/Vec<u32>만 사용해 커스텀 RawVec 모노모피즘을 0개 추가한다.
    let mut keys: Vec<i64> = Vec::new();
    let mut heads: Vec<u32> = Vec::new();
    let mut counts: Vec<u8> = Vec::new();
    let mut tris_f64: Vec<f64> = Vec::new();
    let mut next_tri: Vec<u32> = Vec::new();
    let mut slots = vec![u32::MAX; cap];

    for tri in indices.as_chunks::<3>().0 {
        let (pa, pb, pc, cr) = tri_cross_f64(positions, tri);
        let len_sq = cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2];
        if len_sq < DEGENERATE_AREA_SQUARED {
            continue;
        }
        let inv = 1.0 / sqrt_f64(len_sq);
        let (mut nx, mut ny, mut nz) = (cr[0] * inv, cr[1] * inv, cr[2] * inv);
        if nx < -1e-4 || (nx.abs() <= 1e-4 && (ny < -1e-4 || (ny.abs() <= 1e-4 && nz < 0.0))) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
        }
        let key = [
            quant_grid(nx, PLANE_NORMAL_QUANT),
            quant_grid(ny, PLANE_NORMAL_QUANT),
            quant_grid(nz, PLANE_NORMAL_QUANT),
            quant_grid(nx * pa[0] + ny * pa[1] + nz * pa[2], PLANE_OFFSET_QUANT),
        ];
        let mut slot = hash_i64x4(key) & mask;
        let bucket = loop {
            let cur = slots[slot];
            if cur == u32::MAX {
                let b = heads.len() as u32;
                slots[slot] = b;
                for kv in key {
                    keys.push(kv);
                }
                heads.push(u32::MAX);
                counts.push(0);
                break b as usize;
            }
            let kb = (cur as usize) * 4;
            if keys[kb] == key[0]
                && keys[kb + 1] == key[1]
                && keys[kb + 2] == key[2]
                && keys[kb + 3] == key[3]
            {
                break cur as usize;
            }
            slot = (slot + 1) & mask;
        };
        if usize::from(counts[bucket]) >= COPLANAR_BUCKET_PAIR_CAP {
            continue;
        }
        let (ax, ay, az) = (nx.abs(), ny.abs(), nz.abs());
        let pts = if ax >= ay && ax >= az {
            [[pa[1], pa[2]], [pb[1], pb[2]], [pc[1], pc[2]]]
        } else if ay >= az {
            [[pa[0], pa[2]], [pb[0], pb[2]], [pc[0], pc[2]]]
        } else {
            [[pa[0], pa[1]], [pb[0], pb[1]], [pc[0], pc[1]]]
        };
        let tid = next_tri.len() as u32;
        for p in pts {
            tris_f64.push(p[0]);
            tris_f64.push(p[1]);
        }
        tris_f64.push(pts[0][0].min(pts[1][0]).min(pts[2][0]));
        tris_f64.push(pts[0][1].min(pts[1][1]).min(pts[2][1]));
        tris_f64.push(pts[0][0].max(pts[1][0]).max(pts[2][0]));
        tris_f64.push(pts[0][1].max(pts[1][1]).max(pts[2][1]));
        tris_f64.push((pts[0][0] + pts[1][0] + pts[2][0]) / 3.0);
        tris_f64.push((pts[0][1] + pts[1][1] + pts[2][1]) / 3.0);
        next_tri.push(heads[bucket]);
        heads[bucket] = tid;
        counts[bucket] += 1;
    }

    let mut pairs = 0u32;
    for &head in &heads {
        let mut a = head;
        while a != u32::MAX {
            let mut b = next_tri[a as usize];
            let la = &tris_f64[(a as usize) * 12..(a as usize) * 12 + 12];
            while b != u32::MAX {
                let lb = &tris_f64[(b as usize) * 12..(b as usize) * 12 + 12];
                if triangles_overlap_2d(la, lb) {
                    pairs = pairs.saturating_add(1);
                }
                b = next_tri[b as usize];
            }
            a = next_tri[a as usize];
        }
    }
    pairs
}

/// 1) OpenSKP 메시 NaN/Inf 검사, AABB, 퇴화 삼각형, 용접 반변 토폴로지 및 공면 Z-fighting 집계.
pub fn analyze_skp_mesh_topology(
    positions: &[f32],
    indices: &[u32],
    orientation_triangle_budget: usize,
) -> Result<SkpTopologySummary, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3) || !indices.len().is_multiple_of(3) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let vertex_count = positions.len() / 3;
    let triangle_count = indices.len() / 3;
    if indices.iter().any(|&i| (i as usize) >= vertex_count) {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let mut summary = SkpTopologySummary {
        vertex_count: vertex_count as u32,
        triangle_count: triangle_count as u32,
        degenerate_triangles: 0,
        shared_edges: 0,
        conflicting_edges: 0,
        non_manifold_edges: 0,
        coplanar_z_fighting_pairs: 0,
        orientation_checked: false,
        has_non_finite: false,
        bounds_min: [0.0; 3],
        bounds_max: [0.0; 3],
    };
    let (mut bmin, mut bmax) = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
    for v in positions.as_chunks::<3>().0 {
        if !v[0].is_finite() || !v[1].is_finite() || !v[2].is_finite() {
            summary.has_non_finite = true;
            return Ok(summary);
        }
        for a in 0..3 {
            bmin[a] = bmin[a].min(v[a]);
            bmax[a] = bmax[a].max(v[a]);
        }
    }
    if vertex_count > 0 {
        summary.bounds_min = bmin;
        summary.bounds_max = bmax;
    }
    for tri in indices.as_chunks::<3>().0 {
        let (_, _, _, cr) = tri_cross_f64(positions, tri);
        if cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2] < DEGENERATE_AREA_SQUARED {
            summary.degenerate_triangles += 1;
        }
    }
    if orientation_triangle_budget > 0 && triangle_count > orientation_triangle_budget {
        return Ok(summary);
    }

    let mut weld_map = Int3WeldMap::with_capacity(vertex_count);
    let mut welded = vec![0u32; vertex_count];
    for (vi, w_out) in welded.iter_mut().enumerate() {
        let b = vi * 3;
        let key = [
            quant_grid(f64::from(positions[b]), WELD_GRID_PER_METER),
            quant_grid(f64::from(positions[b + 1]), WELD_GRID_PER_METER),
            quant_grid(f64::from(positions[b + 2]), WELD_GRID_PER_METER),
        ];
        *w_out = weld_map.get_or_insert_seq(key).0;
    }

    let e_cap = (triangle_count * 6).next_power_of_two().max(16);
    let e_mask = e_cap - 1;
    let (mut edge_keys, mut edge_counts) = (vec![u64::MAX; e_cap], vec![0u32; e_cap]);
    let mut visit_edge = |from: u32, to: u32| {
        if from == to {
            return;
        }
        let fwd_flag = from < to;
        let key = if fwd_flag {
            ((from as u64) << 32) | (to as u64)
        } else {
            ((to as u64) << 32) | (from as u64)
        };
        let mut slot = hash_u64(key) & e_mask;
        loop {
            let cur = edge_keys[slot];
            if cur == u64::MAX {
                edge_keys[slot] = key;
                edge_counts[slot] = if fwd_flag { 1 } else { 1 << 16 };
                break;
            }
            if cur == key {
                let (f, b) = (edge_counts[slot] & COUNTER_CAP, edge_counts[slot] >> 16);
                edge_counts[slot] = if fwd_flag {
                    (f + 1).min(COUNTER_CAP) | (b << 16)
                } else {
                    f | ((b + 1).min(COUNTER_CAP) << 16)
                };
                break;
            }
            slot = (slot + 1) & e_mask;
        }
    };
    for tri in indices.as_chunks::<3>().0 {
        let (a, b, c) = (
            welded[tri[0] as usize],
            welded[tri[1] as usize],
            welded[tri[2] as usize],
        );
        if a != b && b != c && a != c {
            visit_edge(a, b);
            visit_edge(b, c);
            visit_edge(c, a);
        }
    }
    for slot in 0..edge_keys.len() {
        let k = edge_keys[slot];
        if k == u64::MAX {
            continue;
        }
        let packed = edge_counts[slot];
        let (f, b) = (packed & COUNTER_CAP, packed >> 16);
        if f + b > 2 {
            summary.non_manifold_edges += 1;
        } else if f + b == 2 {
            summary.shared_edges += 1;
            if f == 2 || b == 2 {
                summary.conflicting_edges += 1;
            }
        }
    }
    summary.coplanar_z_fighting_pairs = count_coplanar_z_fighting(positions, indices);
    summary.orientation_checked = true;
    Ok(summary)
}

/// 2) 다중 OpenSKP 프리미티브 정점/법선/UV/오프셋 인덱스를 단일 패스로 병합한다.
#[allow(clippy::too_many_arguments)]
pub fn merge_skp_indexed_primitives(
    prim_vertex_counts: &[u32],
    prim_index_counts: &[u32],
    in_positions: &[f32],
    in_normals: &[f32],
    in_uvs: &[f32],
    in_indices: &[u32],
    out_positions: &mut [f32],
    out_normals: &mut [f32],
    out_uvs: &mut [f32],
    out_indices: &mut [u32],
) -> Result<(usize, usize), Scene3dKernelError> {
    if prim_vertex_counts.len() != prim_index_counts.len() {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let (mut exp_v, mut exp_i) = (0usize, 0usize);
    for p in 0..prim_vertex_counts.len() {
        let (vc, ic) = (prim_vertex_counts[p], prim_index_counts[p]);
        if !(ic as usize).is_multiple_of(3) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        exp_v = exp_v
            .checked_add(vc as usize)
            .ok_or(Scene3dKernelError::InvalidDimensions)?;
        exp_i = exp_i
            .checked_add(ic as usize)
            .ok_or(Scene3dKernelError::InvalidDimensions)?;
    }
    let pos_len = exp_v
        .checked_mul(3)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let uv_len = exp_v
        .checked_mul(2)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if in_positions.len() != pos_len
        || in_normals.len() != pos_len
        || in_uvs.len() != uv_len
        || in_indices.len() != exp_i
        || out_positions.len() < pos_len
        || out_normals.len() < pos_len
        || out_uvs.len() < uv_len
        || out_indices.len() < exp_i
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let (mut src_v, mut src_i, mut dst_v, mut dst_i) = (0usize, 0usize, 0usize, 0usize);
    for p in 0..prim_vertex_counts.len() {
        let (vc, ic) = (
            prim_vertex_counts[p] as usize,
            prim_index_counts[p] as usize,
        );
        let local = &in_indices[src_i..src_i + ic];
        if local.iter().any(|&idx| (idx as usize) >= vc) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        if vc > 0 && ic > 0 {
            let v_base = u32::try_from(dst_v).map_err(|_| Scene3dKernelError::BudgetExceeded)?;
            if dst_v.checked_add(vc).is_none_or(|s| s > u32::MAX as usize) {
                return Err(Scene3dKernelError::BudgetExceeded);
            }
            copy_slice_range(out_positions, dst_v * 3, in_positions, src_v * 3, vc * 3);
            copy_slice_range(out_normals, dst_v * 3, in_normals, src_v * 3, vc * 3);
            copy_slice_range(out_uvs, dst_v * 2, in_uvs, src_v * 2, vc * 2);
            let dst_slice = &mut out_indices[dst_i..dst_i + ic];
            for k in 0..ic {
                dst_slice[k] = local[k] + v_base;
            }
            dst_v += vc;
            dst_i += ic;
        }
        src_v += vc;
        src_i += ic;
    }
    Ok((dst_v, dst_i))
}

#[inline]
fn tri_has_prior(tri: &[u32; 3], corner: usize, v: u32) -> bool {
    (corner >= 1 && tri[0] == v) || (corner >= 2 && tri[1] == v)
}

fn fill_raw_csr_neighbors(indices: &[u32], cursor: &mut [u32], out: &mut [u32]) {
    for tri in indices.as_chunks::<3>().0 {
        for (corner, &v_u32) in tri.iter().enumerate() {
            if tri_has_prior(tri, corner, v_u32) {
                continue;
            }
            let vi = v_u32 as usize;
            for &nbr in tri {
                if nbr != v_u32 {
                    out[cursor[vi] as usize] = nbr;
                    cursor[vi] += 1;
                }
            }
        }
    }
}

/// 3) 스컬프트 Smooth/라플라시안용 정점 인접 CSR 구축 (`dedup_sorted`: 정렬·중복 제거 여부).
#[inline(never)]
pub fn build_sculpt_csr_adjacency(
    indices: &[u32],
    vertex_count: usize,
    dedup_sorted: bool,
    out_offsets: &mut [u32],
    out_neighbors: &mut [u32],
) -> Result<usize, Scene3dKernelError> {
    if !indices.len().is_multiple_of(3) || out_offsets.len() < vertex_count + 1 {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if indices.iter().any(|&i| (i as usize) >= vertex_count) {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let mut raw_offsets = vec![0u32; vertex_count + 1];
    for tri in indices.as_chunks::<3>().0 {
        for (corner, &v_u32) in tri.iter().enumerate() {
            if tri_has_prior(tri, corner, v_u32) {
                continue;
            }
            let mut deg = 0u32;
            for &nbr in tri {
                if nbr != v_u32 {
                    deg += 1;
                }
            }
            raw_offsets[v_u32 as usize + 1] += deg;
        }
    }
    for v in 0..vertex_count {
        raw_offsets[v + 1] += raw_offsets[v];
    }
    let total_raw = raw_offsets[vertex_count] as usize;
    let mut cursor = raw_offsets[..vertex_count].to_vec();

    if !dedup_sorted {
        if out_neighbors.len() < total_raw {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        copy_slice_prefix(out_offsets, &raw_offsets);
        fill_raw_csr_neighbors(indices, &mut cursor, out_neighbors);
        return Ok(total_raw);
    }

    let mut raw = vec![0u32; total_raw];
    fill_raw_csr_neighbors(indices, &mut cursor, &mut raw);
    let mut write = 0usize;
    for v in 0..vertex_count {
        out_offsets[v] = write as u32;
        let slice = &mut raw[raw_offsets[v] as usize..raw_offsets[v + 1] as usize];
        heapsort_u32_by(slice, &|a, b| a.cmp(&b));
        let mut prev = u32::MAX;
        for &nbr in slice.iter() {
            if nbr == v as u32 || nbr == prev {
                continue;
            }
            if write >= out_neighbors.len() {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
            out_neighbors[write] = nbr;
            write += 1;
            prev = nbr;
        }
    }
    out_offsets[vertex_count] = write as u32;
    Ok(write)
}

pub use crate::hybrid_sculpt_deform::hybrid_sculpt_deform_f32;
