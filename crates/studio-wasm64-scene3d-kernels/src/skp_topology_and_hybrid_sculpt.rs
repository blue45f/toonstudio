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

use crate::scalar_clamp_sort::{clamp_f64, heapsort_by};
use crate::simd_math::{hypot3_f64, sculpt_dist_sq_4, sqrt_f64};
use crate::{round_js_f64, Scene3dKernelError};

const WELD_GRID_PER_METER: f64 = 10_000.0;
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
            0 => Some(Self::Grab), 1 => Some(Self::Smooth),
            2 => Some(Self::Inflate), 3 => Some(Self::Clay),
            4 => Some(Self::Crease), 5 => Some(Self::Flatten),
            6 => Some(Self::Scrape), 7 => Some(Self::SnakeHook),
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
fn hash_i64x3(k: [i64; 3]) -> usize {
    let mut h = (k[0] as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    h ^= (k[1] as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h ^= (k[2] as u64).wrapping_mul(0x94D0_49BB_1331_11EB);
    h = (h ^ (h >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    (h ^ (h >> 27)) as usize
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
fn quant_grid(v: f64, scale: f64) -> i64 {
    let s = v * scale;
    if !s.is_finite() { 0 } else { clamp_f64(round_js_f64(s), i64::MIN as f64 / 2.0, i64::MAX as f64 / 2.0) as i64 }
}

#[inline]
fn tri_cross_f64(positions: &[f32], tri: &[u32; 3]) -> ([f64; 3], [f64; 3], [f64; 3], [f64; 3]) {
    let (a, b, c) = ((tri[0] as usize) * 3, (tri[1] as usize) * 3, (tri[2] as usize) * 3);
    let pa = [f64::from(positions[a]), f64::from(positions[a + 1]), f64::from(positions[a + 2])];
    let pb = [f64::from(positions[b]), f64::from(positions[b + 1]), f64::from(positions[b + 2])];
    let pc = [f64::from(positions[c]), f64::from(positions[c + 1]), f64::from(positions[c + 2])];
    let e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    let e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    let cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    (pa, pb, pc, cr)
}

struct GridPointMap {
    slots: Vec<u32>,
    keys: Vec<[i64; 3]>,
    vals: Vec<u32>,
    mask: usize,
}

impl GridPointMap {
    fn with_capacity(count: usize) -> Self {
        let cap = (count * 2).next_power_of_two().max(16);
        Self { slots: vec![u32::MAX; cap], keys: Vec::with_capacity(count), vals: Vec::with_capacity(count), mask: cap - 1 }
    }
    fn get_or_insert(&mut self, key: [i64; 3], new_val: u32) -> u32 {
        let mut slot = hash_i64x3(key) & self.mask;
        loop {
            let cur = self.slots[slot];
            if cur == u32::MAX {
                let id = self.keys.len() as u32;
                self.slots[slot] = id;
                self.keys.push(key);
                self.vals.push(new_val);
                return new_val;
            }
            if self.keys[cur as usize] == key { return self.vals[cur as usize]; }
            slot = (slot + 1) & self.mask;
        }
    }
    fn get(&self, key: [i64; 3]) -> Option<u32> {
        let mut slot = hash_i64x3(key) & self.mask;
        loop {
            let cur = self.slots[slot];
            if cur == u32::MAX { return None; }
            if self.keys[cur as usize] == key { return Some(self.vals[cur as usize]); }
            slot = (slot + 1) & self.mask;
        }
    }
}

#[derive(Clone, Copy)]
struct CoplanarTri {
    pts: [[f64; 2]; 3],
    bounds: [f64; 4], // [min_u, min_v, max_u, max_v]
    center: [f64; 2],
}

#[inline]
fn cross2d(a: [f64; 2], b: [f64; 2], c: [f64; 2]) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

#[inline]
fn point_in_tri_2d(p: [f64; 2], t: &CoplanarTri) -> bool {
    let (c0, c1, c2) = (cross2d(t.pts[0], t.pts[1], p), cross2d(t.pts[1], t.pts[2], p), cross2d(t.pts[2], t.pts[0], p));
    (c0 > STRICT_EPS && c1 > STRICT_EPS && c2 > STRICT_EPS) || (c0 < -STRICT_EPS && c1 < -STRICT_EPS && c2 < -STRICT_EPS)
}

#[inline]
fn segs_intersect_2d(a: [f64; 2], b: [f64; 2], c: [f64; 2], d: [f64; 2]) -> bool {
    let (o1, o2, o3, o4) = (cross2d(a, b, c), cross2d(a, b, d), cross2d(c, d, a), cross2d(c, d, b));
    ((o1 > STRICT_EPS && o2 < -STRICT_EPS) || (o1 < -STRICT_EPS && o2 > STRICT_EPS))
        && ((o3 > STRICT_EPS && o4 < -STRICT_EPS) || (o3 < -STRICT_EPS && o4 > STRICT_EPS))
}

fn triangles_overlap_2d(l: &CoplanarTri, r: &CoplanarTri) -> bool {
    if l.bounds[2] <= r.bounds[0] + STRICT_EPS || r.bounds[2] <= l.bounds[0] + STRICT_EPS
        || l.bounds[3] <= r.bounds[1] + STRICT_EPS || r.bounds[3] <= l.bounds[1] + STRICT_EPS
    {
        return false;
    }
    if ((l.center[0] - r.center[0]).abs() <= 1e-3 && (l.center[1] - r.center[1]).abs() <= 1e-3)
        || point_in_tri_2d(l.center, r) || point_in_tri_2d(r.center, l)
        || l.pts.iter().any(|&p| point_in_tri_2d(p, r))
        || r.pts.iter().any(|&p| point_in_tri_2d(p, l))
    {
        return true;
    }
    for i in 0..3 {
        let (a, b) = (l.pts[i], l.pts[(i + 1) % 3]);
        for j in 0..3 {
            if segs_intersect_2d(a, b, r.pts[j], r.pts[(j + 1) % 3]) { return true; }
        }
    }
    false
}

fn count_coplanar_z_fighting(positions: &[f32], indices: &[u32]) -> u32 {
    let tri_count = indices.len() / 3;
    if tri_count < 2 { return 0; }
    let cap = (tri_count * 2).next_power_of_two().max(16);
    let mask = cap - 1;
    let (mut keys, mut lists, mut slots) = (Vec::<[i64; 4]>::new(), Vec::<Vec<CoplanarTri>>::new(), vec![u32::MAX; cap]);

    for tri in indices.as_chunks::<3>().0 {
        let (pa, pb, pc, cr) = tri_cross_f64(positions, tri);
        let len_sq = cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2];
        if len_sq < DEGENERATE_AREA_SQUARED { continue; }
        let inv = 1.0 / sqrt_f64(len_sq);
        let (mut nx, mut ny, mut nz) = (cr[0] * inv, cr[1] * inv, cr[2] * inv);
        if nx < -1e-4 || (nx.abs() <= 1e-4 && (ny < -1e-4 || (ny.abs() <= 1e-4 && nz < 0.0))) {
            nx = -nx; ny = -ny; nz = -nz;
        }
        let key = [
            quant_grid(nx, PLANE_NORMAL_QUANT), quant_grid(ny, PLANE_NORMAL_QUANT),
            quant_grid(nz, PLANE_NORMAL_QUANT), quant_grid(nx * pa[0] + ny * pa[1] + nz * pa[2], PLANE_OFFSET_QUANT),
        ];
        let (ax, ay, az) = (nx.abs(), ny.abs(), nz.abs());
        let pts = if ax >= ay && ax >= az { [[pa[1], pa[2]], [pb[1], pb[2]], [pc[1], pc[2]]] }
            else if ay >= az { [[pa[0], pa[2]], [pb[0], pb[2]], [pc[0], pc[2]]] }
            else { [[pa[0], pa[1]], [pb[0], pb[1]], [pc[0], pc[1]]] };
        let entry = CoplanarTri {
            pts,
            bounds: [
                pts[0][0].min(pts[1][0]).min(pts[2][0]), pts[0][1].min(pts[1][1]).min(pts[2][1]),
                pts[0][0].max(pts[1][0]).max(pts[2][0]), pts[0][1].max(pts[1][1]).max(pts[2][1]),
            ],
            center: [(pts[0][0] + pts[1][0] + pts[2][0]) / 3.0, (pts[0][1] + pts[1][1] + pts[2][1]) / 3.0],
        };
        let mut slot = hash_i64x4(key) & mask;
        loop {
            let cur = slots[slot];
            if cur == u32::MAX {
                slots[slot] = keys.len() as u32;
                keys.push(key);
                lists.push(vec![entry]);
                break;
            }
            if keys[cur as usize] == key {
                if lists[cur as usize].len() < COPLANAR_BUCKET_PAIR_CAP { lists[cur as usize].push(entry); }
                break;
            }
            slot = (slot + 1) & mask;
        }
    }

    let mut pairs = 0u32;
    for list in &lists {
        for i in 0..list.len() {
            for j in (i + 1)..list.len() {
                if triangles_overlap_2d(&list[i], &list[j]) { pairs = pairs.saturating_add(1); }
            }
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
        vertex_count: vertex_count as u32, triangle_count: triangle_count as u32,
        degenerate_triangles: 0, shared_edges: 0, conflicting_edges: 0,
        non_manifold_edges: 0, coplanar_z_fighting_pairs: 0,
        orientation_checked: false, has_non_finite: false,
        bounds_min: [0.0; 3], bounds_max: [0.0; 3],
    };
    let (mut bmin, mut bmax) = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
    for v in positions.as_chunks::<3>().0 {
        if !v[0].is_finite() || !v[1].is_finite() || !v[2].is_finite() {
            summary.has_non_finite = true;
            return Ok(summary);
        }
        for a in 0..3 { bmin[a] = bmin[a].min(v[a]); bmax[a] = bmax[a].max(v[a]); }
    }
    if vertex_count > 0 { summary.bounds_min = bmin; summary.bounds_max = bmax; }
    for tri in indices.as_chunks::<3>().0 {
        let (_, _, _, cr) = tri_cross_f64(positions, tri);
        if cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2] < DEGENERATE_AREA_SQUARED { summary.degenerate_triangles += 1; }
    }
    if orientation_triangle_budget > 0 && triangle_count > orientation_triangle_budget {
        return Ok(summary);
    }

    let mut weld_map = GridPointMap::with_capacity(vertex_count);
    let mut welded = vec![0u32; vertex_count];
    for (vi, w_out) in welded.iter_mut().enumerate() {
        let b = vi * 3;
        let key = [
            quant_grid(f64::from(positions[b]), WELD_GRID_PER_METER),
            quant_grid(f64::from(positions[b + 1]), WELD_GRID_PER_METER),
            quant_grid(f64::from(positions[b + 2]), WELD_GRID_PER_METER),
        ];
        *w_out = weld_map.get_or_insert(key, weld_map.keys.len() as u32);
    }

    let e_cap = (triangle_count * 6).next_power_of_two().max(16);
    let e_mask = e_cap - 1;
    let (mut edge_keys, mut edge_counts) = (vec![u64::MAX; e_cap], vec![0u32; e_cap]);
    let mut visit_edge = |from: u32, to: u32| {
        if from == to { return; }
        let fwd_flag = from < to;
        let key = if fwd_flag { ((from as u64) << 32) | (to as u64) } else { ((to as u64) << 32) | (from as u64) };
        let mut slot = hash_u64(key) & e_mask;
        loop {
            let cur = edge_keys[slot];
            if cur == u64::MAX { edge_keys[slot] = key; edge_counts[slot] = if fwd_flag { 1 } else { 1 << 16 }; break; }
            if cur == key {
                let (f, b) = (edge_counts[slot] & COUNTER_CAP, edge_counts[slot] >> 16);
                edge_counts[slot] = if fwd_flag { (f + 1).min(COUNTER_CAP) | (b << 16) } else { f | ((b + 1).min(COUNTER_CAP) << 16) };
                break;
            }
            slot = (slot + 1) & e_mask;
        }
    };
    for tri in indices.as_chunks::<3>().0 {
        let (a, b, c) = (welded[tri[0] as usize], welded[tri[1] as usize], welded[tri[2] as usize]);
        if a != b && b != c && a != c { visit_edge(a, b); visit_edge(b, c); visit_edge(c, a); }
    }
    for (&k, &packed) in edge_keys.iter().zip(edge_counts.iter()) {
        if k == u64::MAX { continue; }
        let (f, b) = (packed & COUNTER_CAP, packed >> 16);
        if f + b > 2 { summary.non_manifold_edges += 1; }
        else if f + b == 2 { summary.shared_edges += 1; if f == 2 || b == 2 { summary.conflicting_edges += 1; } }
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
    for (&vc, &ic) in prim_vertex_counts.iter().zip(prim_index_counts.iter()) {
        if !(ic as usize).is_multiple_of(3) { return Err(Scene3dKernelError::InvalidParameter); }
        exp_v = exp_v.checked_add(vc as usize).ok_or(Scene3dKernelError::InvalidDimensions)?;
        exp_i = exp_i.checked_add(ic as usize).ok_or(Scene3dKernelError::InvalidDimensions)?;
    }
    let pos_len = exp_v.checked_mul(3).ok_or(Scene3dKernelError::InvalidDimensions)?;
    let uv_len = exp_v.checked_mul(2).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if in_positions.len() != pos_len || in_normals.len() != pos_len || in_uvs.len() != uv_len
        || in_indices.len() != exp_i || out_positions.len() < pos_len
        || out_normals.len() < pos_len || out_uvs.len() < uv_len || out_indices.len() < exp_i
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let (mut src_v, mut src_i, mut dst_v, mut dst_i) = (0usize, 0usize, 0usize, 0usize);
    for (&vc_u32, &ic_u32) in prim_vertex_counts.iter().zip(prim_index_counts.iter()) {
        let (vc, ic) = (vc_u32 as usize, ic_u32 as usize);
        let local = &in_indices[src_i..src_i + ic];
        if local.iter().any(|&idx| (idx as usize) >= vc) { return Err(Scene3dKernelError::InvalidParameter); }
        if vc > 0 && ic > 0 {
            let v_base = u32::try_from(dst_v).map_err(|_| Scene3dKernelError::BudgetExceeded)?;
            if dst_v.checked_add(vc).is_none_or(|s| s > u32::MAX as usize) { return Err(Scene3dKernelError::BudgetExceeded); }
            out_positions[dst_v * 3..(dst_v + vc) * 3].copy_from_slice(&in_positions[src_v * 3..(src_v + vc) * 3]);
            out_normals[dst_v * 3..(dst_v + vc) * 3].copy_from_slice(&in_normals[src_v * 3..(src_v + vc) * 3]);
            out_uvs[dst_v * 2..(dst_v + vc) * 2].copy_from_slice(&in_uvs[src_v * 2..(src_v + vc) * 2]);
            let (sc, sr) = local.as_chunks::<4>();
            let (dc, dr) = out_indices[dst_i..dst_i + ic].as_chunks_mut::<4>();
            for (d, s) in dc.iter_mut().zip(sc.iter()) {
                d[0] = s[0] + v_base; d[1] = s[1] + v_base; d[2] = s[2] + v_base; d[3] = s[3] + v_base;
            }
            for (d, &s) in dr.iter_mut().zip(sr.iter()) { *d = s + v_base; }
            dst_v += vc; dst_i += ic;
        }
        src_v += vc; src_i += ic;
    }
    Ok((dst_v, dst_i))
}

fn fill_raw_csr_neighbors(indices: &[u32], cursor: &mut [u32], out: &mut [u32]) {
    for tri in indices.as_chunks::<3>().0 {
        for (corner, &v_u32) in tri.iter().enumerate() {
            if tri[..corner].contains(&v_u32) { continue; }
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
            if tri[..corner].contains(&v_u32) { continue; }
            raw_offsets[v_u32 as usize + 1] += tri.iter().filter(|&&nbr| nbr != v_u32).count() as u32;
        }
    }
    for v in 0..vertex_count { raw_offsets[v + 1] += raw_offsets[v]; }
    let total_raw = raw_offsets[vertex_count] as usize;
    let mut cursor = raw_offsets[..vertex_count].to_vec();

    if !dedup_sorted {
        if out_neighbors.len() < total_raw { return Err(Scene3dKernelError::BufferLengthMismatch); }
        out_offsets[..=vertex_count].copy_from_slice(&raw_offsets);
        fill_raw_csr_neighbors(indices, &mut cursor, out_neighbors);
        return Ok(total_raw);
    }

    let mut raw = vec![0u32; total_raw];
    fill_raw_csr_neighbors(indices, &mut cursor, &mut raw);
    let mut write = 0usize;
    for v in 0..vertex_count {
        out_offsets[v] = write as u32;
        let slice = &mut raw[raw_offsets[v] as usize..raw_offsets[v + 1] as usize];
        heapsort_by(slice, |a, b| a.cmp(b));
        let mut prev = u32::MAX;
        for &nbr in slice.iter() {
            if nbr == v as u32 || nbr == prev { continue; }
            if write >= out_neighbors.len() { return Err(Scene3dKernelError::BufferLengthMismatch); }
            out_neighbors[write] = nbr; write += 1; prev = nbr;
        }
    }
    out_offsets[vertex_count] = write as u32;
    Ok(write)
}

fn compute_sculpt_vertex_normals_f64(positions: &[f32], indices: &[u32]) -> Vec<f64> {
    let mut normals = vec![0.0_f64; positions.len()];
    for tri in indices.as_chunks::<3>().0 {
        let (_, _, _, cr) = tri_cross_f64(positions, tri);
        for &idx in tri {
            let b = (idx as usize) * 3;
            normals[b] += cr[0]; normals[b + 1] += cr[1]; normals[b + 2] += cr[2];
        }
    }
    for n in normals.as_chunks_mut::<3>().0 {
        let len_sq = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
        if len_sq > 0.0 {
            let inv = 1.0 / sqrt_f64(len_sq);
            n[0] *= inv; n[1] *= inv; n[2] *= inv;
        }
    }
    normals
}

fn build_hybrid_mirror_signs(center: [f32; 3], symmetry_mask: u32) -> ([[f64; 3]; 8], usize) {
    let mut signs = [[1.0_f64; 3]; 8];
    let mut count = 1usize;
    for axis in 0..3 {
        if (symmetry_mask & (1 << axis)) != 0 && center[axis].abs() > 1e-6 {
            for i in 0..count {
                let mut flipped = signs[i];
                flipped[axis] = -flipped[axis];
                signs[count + i] = flipped;
            }
            count *= 2;
        }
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
    if !positions.len().is_multiple_of(3) { return Err(Scene3dKernelError::BufferLengthMismatch); }
    let n = positions.len() / 3;
    if !params.radius.is_finite() || params.radius <= 0.0 || !params.strength.is_finite() || params.symmetry_mask > 7 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if mask.is_some_and(|m| m.len() != n) || normals.is_some_and(|nr| nr.len() != positions.len()) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(idx) = indices {
        if !idx.len().is_multiple_of(3) { return Err(Scene3dKernelError::BufferLengthMismatch); }
        if idx.iter().any(|&v| (v as usize) >= n) { return Err(Scene3dKernelError::InvalidParameter); }
    }
    if let (Some(off), Some(nbr)) = (csr_offsets, csr_neighbors) {
        if !off.is_empty() && off.len() != n + 1 { return Err(Scene3dKernelError::BufferLengthMismatch); }
        if off.last().is_some_and(|&last| (last as usize) > nbr.len()) { return Err(Scene3dKernelError::OutOfBounds); }
    }
    if n == 0 { return Ok(0); }

    let uses_v_nrm = matches!(
        params.brush,
        HybridSculptBrushKind::Inflate | HybridSculptBrushKind::Clay | HybridSculptBrushKind::Crease
    );
    let vertex_normals: Option<Vec<f64>> = if uses_v_nrm {
        if let Some(idx) = indices { Some(compute_sculpt_vertex_normals_f64(positions, idx)) }
        else if let Some(nr) = normals { Some(nr.iter().map(|&v| f64::from(v)).collect()) }
        else { return Err(Scene3dKernelError::InvalidParameter); }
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
                s[0] += cr[0]; s[1] += cr[1]; s[2] += cr[2];
            }
        }
        let len = hypot3_f64(s[0], s[1], s[2]);
        if len > 1e-6 { [s[0] / len, s[1] / len, s[2] / len] } else { [0.0, 1.0, 0.0] }
    } else {
        [0.0, 1.0, 0.0]
    };
    let dl = { let r = hypot3_f64(dir[0], dir[1], dir[2]); if r == 0.0 { 1.0 } else { r } };

    let (mirror_signs, mirror_count) = build_hybrid_mirror_signs(params.center, params.symmetry_mask);
    let snapshot: Option<Vec<f32>> = if mirror_count > 1 { Some(positions.to_vec()) } else { None };
    let spatial_map: Option<GridPointMap> = if uses_v_nrm && mirror_count > 1 {
        let src_ref = snapshot.as_deref().unwrap_or(positions);
        let mut gm = GridPointMap::with_capacity(n);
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
    if params.brush == HybridSculptBrushKind::Smooth && (csr_offsets.is_none() || csr_neighbors.is_none()) {
        if let Some(idx) = indices {
            built_off = vec![0u32; n + 1];
            built_nbr = vec![0u32; idx.len() * 2];
            let used = build_sculpt_csr_adjacency(idx, n, false, &mut built_off, &mut built_nbr)?;
            built_nbr.truncate(used);
        }
    }
    let (smooth_off, smooth_nbr) = (csr_offsets.unwrap_or(&built_off), csr_neighbors.unwrap_or(&built_nbr));
    let (rad_f64, str_f64) = (f64::from(params.radius), f64::from(params.strength));
    let broad_r2 = (params.radius * 1.001 + 1e-4) * (params.radius * 1.001 + 1e-4);
    let mut hits = 0usize;

    for sign in &mirror_signs[..mirror_count] {
        let (sx_s, sy_s, sz_s) = (sign[0], sign[1], sign[2]);
        let (dcx, dcy, dcz) = (f64::from(params.center[0]) * sx_s, f64::from(params.center[1]) * sy_s, f64::from(params.center[2]) * sz_s);
        let (ddx, ddy, ddz) = ((dir[0] * sx_s) / dl, (dir[1] * sy_s) / dl, (dir[2] * sz_s) / dl);
        let mirrored = sx_s != 1.0 || sy_s != 1.0 || sz_s != 1.0;
        let center_f32 = [dcx as f32, dcy as f32, dcz as f32];

        let mut i = 0usize;
        while i < n {
            if i + 4 <= n {
                let s = snapshot.as_deref().unwrap_or(positions);
                let b = i * 3;
                let d2 = sculpt_dist_sq_4(
                    [s[b], s[b + 3], s[b + 6], s[b + 9]], [s[b + 1], s[b + 4], s[b + 7], s[b + 10]],
                    [s[b + 2], s[b + 5], s[b + 8], s[b + 11]], center_f32,
                );
                if d2[0] > broad_r2 && d2[1] > broad_r2 && d2[2] > broad_r2 && d2[3] > broad_r2 { i += 4; continue; }
            }
            let block_end = (i + 4).min(n);
            for v in i..block_end {
                let m = mask.map_or(1.0, |ms| f64::from(ms[v]));
                if m <= 0.0 { continue; }
                let b = v * 3;
                let sr_v = snapshot.as_deref().unwrap_or(positions);
                let (sx, sy, sz) = (f64::from(sr_v[b]), f64::from(sr_v[b + 1]), f64::from(sr_v[b + 2]));
                let dist = hypot3_f64(sx - dcx, sy - dcy, sz - dcz);
                if dist >= rad_f64 { continue; }
                let t = 1.0 - dist / rad_f64;
                let w = t * t * (3.0 - 2.0 * t) * str_f64 * m;
                if w == 0.0 { continue; }
                let (x, y, z) = (f64::from(positions[b]), f64::from(positions[b + 1]), f64::from(positions[b + 2]));

                match params.brush {
                    HybridSculptBrushKind::Grab | HybridSculptBrushKind::SnakeHook => {
                        positions[b] = (x + ddx * w) as f32; positions[b + 1] = (y + ddy * w) as f32; positions[b + 2] = (z + ddz * w) as f32;
                        hits += 1;
                    }
                    HybridSculptBrushKind::Inflate | HybridSculptBrushKind::Clay | HybridSculptBrushKind::Crease => {
                        let vn = vertex_normals.as_deref().ok_or(Scene3dKernelError::InvalidParameter)?;
                        let (mut nx, mut ny, mut nz) = (vn[b], vn[b + 1], vn[b + 2]);
                        if mirrored {
                            if let Some(gm) = spatial_map.as_ref() {
                                let pk = [quant_grid(sx * sx_s, WELD_GRID_PER_METER), quant_grid(sy * sy_s, WELD_GRID_PER_METER), quant_grid(sz * sz_s, WELD_GRID_PER_METER)];
                                if let Some(si) = gm.get(pk) {
                                    let sb = (si as usize) * 3;
                                    nx = vn[sb] * sx_s; ny = vn[sb + 1] * sy_s; nz = vn[sb + 2] * sz_s;
                                }
                            }
                        }
                        let amt = match params.brush { HybridSculptBrushKind::Clay => w * 0.5, HybridSculptBrushKind::Crease => -w * 0.5, _ => w };
                        positions[b] = (x + nx * amt) as f32; positions[b + 1] = (y + ny * amt) as f32; positions[b + 2] = (z + nz * amt) as f32;
                        hits += 1;
                    }
                    HybridSculptBrushKind::Flatten | HybridSculptBrushKind::Scrape => {
                        let signed = (sx - dcx) * ddx + (sy - dcy) * ddy + (sz - dcz) * ddz;
                        if params.brush == HybridSculptBrushKind::Flatten || signed > 0.0 {
                            let step = if params.brush == HybridSculptBrushKind::Scrape { signed.max(0.0) * w } else { signed * w };
                            positions[b] = (x - ddx * step) as f32; positions[b + 1] = (y - ddy * step) as f32; positions[b + 2] = (z - ddz * step) as f32;
                            hits += 1;
                        }
                    }
                    HybridSculptBrushKind::Smooth => {
                        if smooth_off.len() == n + 1 {
                            let (st, en) = (smooth_off[v] as usize, (smooth_off[v + 1] as usize).min(smooth_nbr.len()));
                            let (mut ax, mut ay, mut az, mut cnt) = (0.0_f64, 0.0_f64, 0.0_f64, 0u32);
                            for &nbr in &smooth_nbr[st..en] {
                                let j = (nbr as usize) * 3;
                                if j + 2 < positions.len() {
                                    let sr = snapshot.as_deref().unwrap_or(positions);
                                    ax += f64::from(sr[j]); ay += f64::from(sr[j + 1]); az += f64::from(sr[j + 2]);
                                    cnt += 1;
                                }
                            }
                            if cnt > 0 {
                                let inv = 1.0 / f64::from(cnt);
                                positions[b] = (x + (ax * inv - sx) * w) as f32;
                                positions[b + 1] = (y + (ay * inv - sy) * w) as f32;
                                positions[b + 2] = (z + (az * inv - sz) * w) as f32;
                                hits += 1;
                            }
                        }
                    }
                }
            }
            i = block_end;
        }
    }
    Ok(hits)
}
