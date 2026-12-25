//! 순수 Rust 3D 메시 무결성 검증·복구 및 바닥 접지(Y=0) 정규화 유틸리티.

use alloc::vec;
use alloc::vec::Vec;

#[derive(Clone, Copy)]
struct EdgeSlot {
    key: u64,
    fwd: u32,
    rev: u32,
}

struct FlatEdgeMap {
    slots: Vec<EdgeSlot>,
    len: usize,
}

impl FlatEdgeMap {
    fn with_expected_edges(expected: usize) -> Self {
        let cap = expected.saturating_mul(2).max(16).next_power_of_two();
        Self {
            slots: vec![
                EdgeSlot {
                    key: 0,
                    fwd: 0,
                    rev: 0,
                };
                cap
            ],
            len: 0,
        }
    }

    #[inline]
    fn hash_key(mut x: u64) -> usize {
        x ^= x >> 30;
        x = x.wrapping_mul(0xbf58_476d_1ce4_e5b9);
        x ^= x >> 27;
        x = x.wrapping_mul(0x94d0_49bb_1331_11eb);
        x ^= x >> 31;
        x as usize
    }

    fn grow(&mut self) {
        let new_cap = (self.slots.len() * 2).max(16);
        let mask = new_cap - 1;
        let mut next = vec![
            EdgeSlot {
                key: 0,
                fwd: 0,
                rev: 0,
            };
            new_cap
        ];
        for slot in &self.slots {
            if slot.key == 0 {
                continue;
            }
            let mut idx = Self::hash_key(slot.key) & mask;
            while next[idx].key != 0 {
                idx = (idx + 1) & mask;
            }
            next[idx] = *slot;
        }
        self.slots = next;
    }

    #[inline]
    fn record(&mut self, lo: u32, hi: u32, is_forward: bool) {
        if self.len * 2 >= self.slots.len() {
            self.grow();
        }
        // Valid non-degenerate triangles satisfy lo < hi => hi >= 1 => key != 0.
        let key = (u64::from(lo) << 32) | u64::from(hi);
        let mask = self.slots.len() - 1;
        let mut idx = Self::hash_key(key) & mask;
        loop {
            let slot = &mut self.slots[idx];
            if slot.key == key {
                if is_forward {
                    slot.fwd += 1;
                } else {
                    slot.rev += 1;
                }
                return;
            }
            if slot.key == 0 {
                slot.key = key;
                if is_forward {
                    slot.fwd = 1;
                } else {
                    slot.rev = 1;
                }
                self.len += 1;
                return;
            }
            idx = (idx + 1) & mask;
        }
    }
}

pub type Vec3 = [f32; 3];

pub const DEFAULT_MIN_TRIANGLE_AREA_SQ: f32 = 1e-12;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Aabb {
    pub min: Vec3,
    pub max: Vec3,
}

impl Aabb {
    pub const EMPTY: Self = Self {
        min: [f32::INFINITY, f32::INFINITY, f32::INFINITY],
        max: [f32::NEG_INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY],
    };

    pub fn is_valid(&self) -> bool {
        self.min[0].is_finite()
            && self.min[1].is_finite()
            && self.min[2].is_finite()
            && self.max[0].is_finite()
            && self.max[1].is_finite()
            && self.max[2].is_finite()
            && self.min[0] <= self.max[0]
            && self.min[1] <= self.max[1]
            && self.min[2] <= self.max[2]
    }

    pub fn include_point(&mut self, p: Vec3) {
        if !is_finite_vec3(p) {
            return;
        }
        if p[0] < self.min[0] {
            self.min[0] = p[0];
        }
        if p[1] < self.min[1] {
            self.min[1] = p[1];
        }
        if p[2] < self.min[2] {
            self.min[2] = p[2];
        }
        if p[0] > self.max[0] {
            self.max[0] = p[0];
        }
        if p[1] > self.max[1] {
            self.max[1] = p[1];
        }
        if p[2] > self.max[2] {
            self.max[2] = p[2];
        }
    }

    pub fn merge(&self, other: &Self) -> Self {
        Self {
            min: [
                self.min[0].min(other.min[0]),
                self.min[1].min(other.min[1]),
                self.min[2].min(other.min[2]),
            ],
            max: [
                self.max[0].max(other.max[0]),
                self.max[1].max(other.max[1]),
                self.max[2].max(other.max[2]),
            ],
        }
    }

    pub fn extents(&self) -> Vec3 {
        if !self.is_valid() {
            return [0.0, 0.0, 0.0];
        }
        [
            self.max[0] - self.min[0],
            self.max[1] - self.min[1],
            self.max[2] - self.min[2],
        ]
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MeshIntegrityReport {
    pub vertex_count: usize,
    pub triangle_count: usize,
    pub valid_triangle_count: usize,
    pub degenerate_triangle_count: usize,
    pub out_of_range_index_count: usize,
    pub non_manifold_edge_count: usize,
    pub boundary_edge_count: usize,
    pub winding_conflict_edge_count: usize,
    pub loose_vertex_count: usize,
    pub bounds: Aabb,
    pub ground_y_offset: f32,
    pub is_watertight_manifold: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MeshRepairOptions {
    pub min_triangle_area_sq: f32,
    pub ground_to_floor_y0: bool,
    pub prune_loose_vertices: bool,
    pub recompute_normals: bool,
}

impl Default for MeshRepairOptions {
    fn default() -> Self {
        Self {
            min_triangle_area_sq: DEFAULT_MIN_TRIANGLE_AREA_SQ,
            ground_to_floor_y0: true,
            prune_loose_vertices: true,
            recompute_normals: true,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct RepairedMesh {
    pub positions: Vec<Vec3>,
    pub normals: Vec<Vec3>,
    pub indices: Vec<u32>,
    pub before: MeshIntegrityReport,
    pub after: MeshIntegrityReport,
}

#[inline]
pub(crate) fn is_finite_vec3(v: Vec3) -> bool {
    v[0].is_finite() && v[1].is_finite() && v[2].is_finite()
}

#[inline]
pub(crate) fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
pub(crate) fn add(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

#[inline]
pub(crate) fn dot(a: Vec3, b: Vec3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
pub(crate) fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

/// `#![no_std]` 환경에서 `unsafe` 없이 IEEE-754 비트 근사 + 뉴턴-랩슨 반복으로 `sqrt`를 계산한다.
#[inline]
pub(crate) fn sqrt_f32(x: f32) -> f32 {
    if !x.is_finite() || x <= 0.0 {
        return if x == 0.0 { 0.0 } else { f32::NAN };
    }
    let mut y = f32::from_bits((x.to_bits() >> 1) + 0x1fc0_0000);
    // 5회 뉴턴-랩슨으로 f32 정밀도 수렴
    y = 0.5 * (y + x / y);
    y = 0.5 * (y + x / y);
    y = 0.5 * (y + x / y);
    y = 0.5 * (y + x / y);
    y = 0.5 * (y + x / y);
    y
}

#[inline]
pub(crate) fn normalize_or_up(v: Vec3) -> Vec3 {
    let len_sq = dot(v, v);
    if !len_sq.is_finite() || len_sq <= 1e-20 {
        return [0.0, 1.0, 0.0];
    }
    let inv = 1.0 / sqrt_f32(len_sq);
    [v[0] * inv, v[1] * inv, v[2] * inv]
}

pub fn compute_aabb(positions: &[Vec3]) -> Aabb {
    let mut bounds = Aabb::EMPTY;
    for &p in positions {
        bounds.include_point(p);
    }
    bounds
}

/// 리틀엔디안 GLB BIN 버퍼에서 `Vec3` 정점 배열(`f32` × 3)을 안전하게 디코딩한다.
pub fn decode_vec3_f32_le(bytes: &[u8], count: usize) -> Option<Vec<Vec3>> {
    let required = count.checked_mul(12)?;
    let slice = bytes.get(..required)?;
    let mut out = Vec::with_capacity(count);
    for chunk in slice.as_chunks::<12>().0 {
        let x = f32::from_le_bytes(chunk[0..4].try_into().ok()?);
        let y = f32::from_le_bytes(chunk[4..8].try_into().ok()?);
        let z = f32::from_le_bytes(chunk[8..12].try_into().ok()?);
        out.push([x, y, z]);
    }
    Some(out)
}

/// 리틀엔디안 GLB BIN 버퍼에서 `u16` 또는 `u32` 인덱스 배열을 `u32`로 디코딩한다.
pub fn decode_u16_indices_le(bytes: &[u8], count: usize) -> Option<Vec<u32>> {
    let required = count.checked_mul(2)?;
    let slice = bytes.get(..required)?;
    let mut out = Vec::with_capacity(count);
    for chunk in slice.as_chunks::<2>().0 {
        out.push(u16::from_le_bytes([chunk[0], chunk[1]]) as u32);
    }
    Some(out)
}

pub fn decode_u32_indices_le(bytes: &[u8], count: usize) -> Option<Vec<u32>> {
    let required = count.checked_mul(4)?;
    let slice = bytes.get(..required)?;
    let mut out = Vec::with_capacity(count);
    for chunk in slice.as_chunks::<4>().0 {
        out.push(u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Some(out)
}

pub fn inspect_mesh_integrity(
    positions: &[Vec3],
    indices: &[u32],
    min_triangle_area_sq: f32,
) -> MeshIntegrityReport {
    let vertex_count = positions.len();
    let triangle_count = indices.len() / 3;
    let area_threshold_4x = (min_triangle_area_sq.max(0.0)) * 4.0;

    let mut used_vertices = vec![false; vertex_count];
    // key: (min_v, max_v) -> (fwd, rev); total = fwd + rev
    let mut edge_counts = FlatEdgeMap::with_expected_edges(triangle_count.saturating_mul(2));

    let mut valid_triangle_count = 0usize;
    let mut degenerate_triangle_count = 0usize;
    let mut out_of_range_index_count = 0usize;

    for tri in indices.as_chunks::<3>().0 {
        let a = tri[0] as usize;
        let b = tri[1] as usize;
        let c = tri[2] as usize;
        if a >= vertex_count || b >= vertex_count || c >= vertex_count {
            out_of_range_index_count += 1;
            continue;
        }
        if a == b || b == c || c == a {
            degenerate_triangle_count += 1;
            continue;
        }
        let pa = positions[a];
        let pb = positions[b];
        let pc = positions[c];
        if !is_finite_vec3(pa) || !is_finite_vec3(pb) || !is_finite_vec3(pc) {
            degenerate_triangle_count += 1;
            continue;
        }
        let ab = sub(pb, pa);
        let ac = sub(pc, pa);
        let area2_vec = cross(ab, ac);
        let area2_sq = dot(area2_vec, area2_vec);
        if !area2_sq.is_finite() || area2_sq <= area_threshold_4x {
            degenerate_triangle_count += 1;
            continue;
        }

        valid_triangle_count += 1;
        used_vertices[a] = true;
        used_vertices[b] = true;
        used_vertices[c] = true;

        for (u, v) in [(tri[0], tri[1]), (tri[1], tri[2]), (tri[2], tri[0])] {
            let (lo, hi, is_forward) = if u < v { (u, v, true) } else { (v, u, false) };
            edge_counts.record(lo, hi, is_forward);
        }
    }

    let mut non_manifold_edge_count = 0usize;
    let mut boundary_edge_count = 0usize;
    let mut winding_conflict_edge_count = 0usize;
    for slot in &edge_counts.slots {
        if slot.key == 0 {
            continue;
        }
        let total = slot.fwd + slot.rev;
        if total == 1 {
            boundary_edge_count += 1;
        } else if total > 2 {
            non_manifold_edge_count += 1;
        } else if total == 2 && (slot.fwd == 2 || slot.rev == 2) {
            winding_conflict_edge_count += 1;
        }
    }

    let loose_vertex_count = used_vertices.iter().filter(|used| !**used).count();
    let bounds = compute_aabb(positions);
    let ground_y_offset = if bounds.is_valid() {
        -bounds.min[1]
    } else {
        0.0
    };
    let trailing_orphan_indices = if indices.len().is_multiple_of(3) {
        0
    } else {
        1
    };
    let is_watertight_manifold = valid_triangle_count > 0
        && degenerate_triangle_count == 0
        && out_of_range_index_count == 0
        && trailing_orphan_indices == 0
        && non_manifold_edge_count == 0
        && boundary_edge_count == 0
        && winding_conflict_edge_count == 0
        && loose_vertex_count == 0;

    MeshIntegrityReport {
        vertex_count,
        triangle_count,
        valid_triangle_count,
        degenerate_triangle_count,
        out_of_range_index_count,
        non_manifold_edge_count,
        boundary_edge_count,
        winding_conflict_edge_count,
        loose_vertex_count,
        bounds,
        ground_y_offset,
        is_watertight_manifold,
    }
}

pub fn compute_smooth_vertex_normals(positions: &[Vec3], indices: &[u32]) -> Vec<Vec3> {
    let mut accum = vec![[0.0f32, 0.0f32, 0.0f32]; positions.len()];
    for tri in indices.as_chunks::<3>().0 {
        let a = tri[0] as usize;
        let b = tri[1] as usize;
        let c = tri[2] as usize;
        if a >= positions.len() || b >= positions.len() || c >= positions.len() {
            continue;
        }
        let pa = positions[a];
        let pb = positions[b];
        let pc = positions[c];
        if !is_finite_vec3(pa) || !is_finite_vec3(pb) || !is_finite_vec3(pc) {
            continue;
        }
        // 면적 가중 법선 벡터(cross product) 합산
        let weighted = cross(sub(pb, pa), sub(pc, pa));
        if !is_finite_vec3(weighted) {
            continue;
        }
        accum[a] = add(accum[a], weighted);
        accum[b] = add(accum[b], weighted);
        accum[c] = add(accum[c], weighted);
    }
    accum.into_iter().map(normalize_or_up).collect()
}

pub fn repair_mesh_and_ground(
    positions: &[Vec3],
    indices: &[u32],
    options: MeshRepairOptions,
) -> RepairedMesh {
    let before = inspect_mesh_integrity(positions, indices, options.min_triangle_area_sq);
    let area_threshold_4x = (options.min_triangle_area_sq.max(0.0)) * 4.0;
    let vertex_count = positions.len();

    let mut clean_indices = Vec::with_capacity(indices.len());
    let mut used = vec![false; vertex_count];

    for tri in indices.as_chunks::<3>().0 {
        let a = tri[0] as usize;
        let b = tri[1] as usize;
        let c = tri[2] as usize;
        if a >= vertex_count || b >= vertex_count || c >= vertex_count {
            continue;
        }
        if a == b || b == c || c == a {
            continue;
        }
        let pa = positions[a];
        let pb = positions[b];
        let pc = positions[c];
        if !is_finite_vec3(pa) || !is_finite_vec3(pb) || !is_finite_vec3(pc) {
            continue;
        }
        let area2_vec = cross(sub(pb, pa), sub(pc, pa));
        let area2_sq = dot(area2_vec, area2_vec);
        if !area2_sq.is_finite() || area2_sq <= area_threshold_4x {
            continue;
        }
        used[a] = true;
        used[b] = true;
        used[c] = true;
        clean_indices.push(tri[0]);
        clean_indices.push(tri[1]);
        clean_indices.push(tri[2]);
    }

    let (mut next_positions, final_indices) = if options.prune_loose_vertices {
        let mut remap = vec![u32::MAX; vertex_count];
        let mut compacted = Vec::with_capacity(vertex_count);
        for (old_idx, &pos) in positions.iter().enumerate() {
            if used[old_idx] && is_finite_vec3(pos) {
                remap[old_idx] = compacted.len() as u32;
                compacted.push(pos);
            }
        }
        let remapped_indices: Vec<u32> = clean_indices
            .iter()
            .map(|&idx| remap[idx as usize])
            .collect();
        (compacted, remapped_indices)
    } else {
        (positions.to_vec(), clean_indices)
    };

    if options.ground_to_floor_y0 && !next_positions.is_empty() {
        let bounds = compute_aabb(&next_positions);
        if bounds.is_valid() && bounds.min[1] != 0.0 {
            let offset_y = -bounds.min[1];
            for pos in &mut next_positions {
                if is_finite_vec3(*pos) {
                    pos[1] += offset_y;
                }
            }
        }
    }

    let normals = if options.recompute_normals {
        compute_smooth_vertex_normals(&next_positions, &final_indices)
    } else {
        Vec::new()
    };

    let after = inspect_mesh_integrity(
        &next_positions,
        &final_indices,
        options.min_triangle_area_sq,
    );

    RepairedMesh {
        positions: next_positions,
        normals,
        indices: final_indices,
        before,
        after,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flat_edge_map_scales_across_large_grid_and_detects_non_manifold_and_winding() {
        // 32x32 grid = 2048 triangles -> triggers FlatEdgeMap growth and heavy probing
        let side = 33usize;
        let mut positions = Vec::with_capacity(side * side);
        for z in 0..side {
            for x in 0..side {
                positions.push([x as f32, 0.0, z as f32]);
            }
        }
        let mut indices = Vec::with_capacity(32 * 32 * 6);
        for z in 0..32 {
            for x in 0..32 {
                let i0 = (z * side + x) as u32;
                let i1 = i0 + 1;
                let i2 = ((z + 1) * side + x) as u32;
                let i3 = i2 + 1;
                indices.extend_from_slice(&[i0, i2, i1, i1, i2, i3]);
            }
        }
        let report = inspect_mesh_integrity(&positions, &indices, DEFAULT_MIN_TRIANGLE_AREA_SQ);
        assert_eq!(report.valid_triangle_count, 2048);
        assert_eq!(report.non_manifold_edge_count, 0);
        assert_eq!(report.winding_conflict_edge_count, 0);
        assert_eq!(report.boundary_edge_count, 32 * 4);
        assert_eq!(report.loose_vertex_count, 0);

        // Add a third face sharing edge (0, 1) -> non-manifold, and flip one face -> winding conflict
        let mut bad_indices = indices.clone();
        bad_indices.extend_from_slice(&[0, 1, 35]); // edge (0,1) already used once, wait: add twice to reach 3
        bad_indices.extend_from_slice(&[0, 1, 36]);
        // Flip winding on interior triangle sharing (1, side+1)
        bad_indices[6] = 1;
        bad_indices[7] = 2;
        bad_indices[8] = side as u32 + 1;
        let bad = inspect_mesh_integrity(&positions, &bad_indices, DEFAULT_MIN_TRIANGLE_AREA_SQ);
        assert!(bad.non_manifold_edge_count >= 1);
        assert!(bad.winding_conflict_edge_count >= 1);
        assert!(!bad.is_watertight_manifold);
    }
}
