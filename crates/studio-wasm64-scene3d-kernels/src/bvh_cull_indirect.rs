//! 6평면 Gribb-Hartmann 절두체 컬링, 카메라↔타깃 시선 가림 자동 투명화(Cutaway),
//! 4단 거리 LOD, WebGPU 20바이트 `DrawIndexedIndirect` 그룹별 패킹,
//! 그리고 3D AABB Binned-SAH Flat-BVH 구축·레이캐스트 커널.
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use alloc::vec::Vec;

use crate::scalar_clamp_sort::{clamp_isize, heapsort_u32_by};
use crate::simd_math::frustum_cull_and_dist_sq_4;
use crate::{clamp01_f32, sqrt_f32, Scene3dKernelError};

/// `cull_frustum_cutaway_and_pack_indirect` 플래그 비트.
pub const CULL_FLAG_AUTO_CUTAWAY: u32 = 1 << 0;
pub const CULL_FLAG_NDC_ZERO_TO_ONE: u32 = 1 << 1;

/// 건축 부재 역할 코드 (`studio-3d-scene-auto-culling.ts` 일치).
pub const ARCH_ROLE_GENERIC: u32 = 0;
pub const ARCH_ROLE_CEILING: u32 = 1;
pub const ARCH_ROLE_WALL_FRONT: u32 = 2;
pub const ARCH_ROLE_WALL_LEFT: u32 = 3;
pub const ARCH_ROLE_WALL_RIGHT: u32 = 4;
pub const ARCH_ROLE_WALL_BACK: u32 = 5;
pub const ARCH_ROLE_FLOOR: u32 = 6;
pub const ARCH_ROLE_DOOR_DYNAMIC: u32 = 7;
pub const ARCH_ROLE_WINDOW_DYNAMIC: u32 = 8;
pub const ARCH_ROLE_PILLAR: u32 = 9;

/// 가시성 상태 코드.
pub const VIS_CULLED: u8 = 0;
pub const VIS_OPAQUE: u8 = 1;
pub const VIS_CUTAWAY_TRANSLUCENT: u8 = 2;

/// 객체당 경계+법선 stride (`[min_x, min_y, min_z, max_x, max_y, max_z, nx, ny, nz]`).
pub const CULL_BOUNDS_NORMAL_STRIDE: usize = 9;
/// 객체당 역할+재질 그룹 stride (`[arch_role, material_group_id]`).
pub const CULL_ROLE_GROUP_STRIDE: usize = 2;
/// WebGPU `DrawIndexedIndirect` 20바이트 명령 stride (`[indexCount, instanceCount, firstIndex, baseVertex, firstInstance]`).
pub const INDIRECT_DRAW_U32_STRIDE: usize = 5;
/// 그룹별 스팬 stride (`[material_group_id, first_draw_offset, draw_count]`).
pub const GROUP_SPAN_U32_STRIDE: usize = 3;

/// BVH 노드 경계 stride (`[min_x, min_y, min_z, max_x, max_y, max_z]`).
pub const BVH_NODE_BOUNDS_STRIDE: usize = 6;
/// BVH 노드 메타 stride (`[left_or_first_prim, right_or_leaf_count_tagged]`).
pub const BVH_NODE_META_STRIDE: usize = 2;
/// BVH 리프 노드 식별 MSB 태그.
pub const BVH_LEAF_BIT: u32 = 0x8000_0000;

const BVH_SAH_BINS: usize = 8;
const BVH_LEAF_MAX_PRIMS: usize = 4;
const BVH_MAX_STACK_DEPTH: usize = 64;

/// 절두체 컬링 + Cutaway + Indirect 패킹 요약 결과.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CullIndirectSummary {
    pub visible_draw_count: usize,
    pub cutaway_count: usize,
    pub group_count: usize,
}

/// 카메라·LOD·Cutaway 파라미터.
#[derive(Debug, Clone, Copy)]
pub struct FrustumCutawayParams {
    pub camera_pos: [f32; 3],
    pub target_pos: [f32; 3],
    pub lod_distances_m: [f32; 3],
    pub cutaway_opacity: f32,
    pub flags: u32,
}

#[inline]
fn normalize_plane(p: [f32; 4]) -> [f32; 4] {
    let len = sqrt_f32(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
    if len > 1e-12 {
        let inv = 1.0 / len;
        [p[0] * inv, p[1] * inv, p[2] * inv, p[3] * inv]
    } else {
        [0.0, 0.0, 0.0, 1.0]
    }
}

/// Column-major 4x4 View-Projection 행렬에서 6개 Gribb-Hartmann 절두체 평면을 추출한다.
#[inline]
fn extract_gribb_hartmann_planes(m: &[f32; 16], ndc_zero_to_one: bool) -> [[f32; 4]; 6] {
    let r0 = [m[0], m[4], m[8], m[12]];
    let r1 = [m[1], m[5], m[9], m[13]];
    let r2 = [m[2], m[6], m[10], m[14]];
    let r3 = [m[3], m[7], m[11], m[15]];

    let add = |a: [f32; 4], b: [f32; 4]| [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
    let sub = |a: [f32; 4], b: [f32; 4]| [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];

    let near = if ndc_zero_to_one { r2 } else { add(r3, r2) };
    [
        normalize_plane(add(r3, r0)), // Left
        normalize_plane(sub(r3, r0)), // Right
        normalize_plane(add(r3, r1)), // Bottom
        normalize_plane(sub(r3, r1)), // Top
        normalize_plane(near),        // Near
        normalize_plane(sub(r3, r2)), // Far
    ]
}

#[inline]
fn aabb_in_frustum(planes: &[[f32; 4]; 6], min: [f32; 3], max: [f32; 3]) -> bool {
    for p in planes {
        let px = if p[0] >= 0.0 { max[0] } else { min[0] };
        let py = if p[1] >= 0.0 { max[1] } else { min[1] };
        let pz = if p[2] >= 0.0 { max[2] } else { min[2] };
        if p[0] * px + p[1] * py + p[2] * pz + p[3] < 0.0 {
            return false;
        }
    }
    true
}

/// 6평면 Gribb-Hartmann 절두체 컬링 + 시선 가림 천장/벽 자동 Cutaway + 4단 거리 LOD +
/// 20바이트 WebGPU `DrawIndexedIndirect` 그룹별 패킹을 단일 호출로 수행한다.
#[allow(clippy::too_many_arguments)]
pub fn cull_frustum_cutaway_and_pack_indirect(
    view_proj: &[f32; 16],
    params: &FrustumCutawayParams,
    bounds_and_normals: &[f32],
    roles_and_groups: &[u32],
    draw_templates: &[u32],
    out_visibility: &mut [u8],
    out_opacity: &mut [f32],
    out_lod: &mut [u8],
    out_indirect: &mut [u32],
    mut out_group_spans: Option<&mut [u32]>,
) -> Result<CullIndirectSummary, Scene3dKernelError> {
    if !bounds_and_normals
        .len()
        .is_multiple_of(CULL_BOUNDS_NORMAL_STRIDE)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let object_count = bounds_and_normals.len() / CULL_BOUNDS_NORMAL_STRIDE;
    if roles_and_groups.len() != object_count * CULL_ROLE_GROUP_STRIDE
        || draw_templates.len() != object_count * INDIRECT_DRAW_U32_STRIDE
        || out_visibility.len() != object_count
        || out_opacity.len() != object_count
        || out_lod.len() != object_count
        || out_indirect.len() < object_count * INDIRECT_DRAW_U32_STRIDE
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !params.cutaway_opacity.is_finite()
        || !params
            .lod_distances_m
            .iter()
            .all(|d| d.is_finite() && *d >= 0.0)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let ndc_z01 = (params.flags & CULL_FLAG_NDC_ZERO_TO_ONE) != 0;
    let auto_cutaway = (params.flags & CULL_FLAG_AUTO_CUTAWAY) != 0;
    let cutaway_alpha = clamp01_f32(params.cutaway_opacity);
    let planes = extract_gribb_hartmann_planes(view_proj, ndc_z01);

    let cam = params.camera_pos;
    let tar = params.target_pos;
    let view_dx = tar[0] - cam[0];
    let view_dz = tar[2] - cam[2];

    let lod0_sq = params.lod_distances_m[0] * params.lod_distances_m[0];
    let lod1_sq = params.lod_distances_m[1] * params.lod_distances_m[1];
    let lod2_sq = params.lod_distances_m[2] * params.lod_distances_m[2];

    // 가시 오브젝트 인덱스 목록 (정렬 시 `roles_and_groups`·`out_lod` 참조)
    let mut visible_entries: Vec<u32> = Vec::with_capacity(object_count);
    let mut cutaway_count = 0usize;

    let mut classify_object = |i: usize, inside_frustum: bool, dist_sq: f32| {
        let b = i * CULL_BOUNDS_NORMAL_STRIDE;
        let lod: u8 = if dist_sq <= lod0_sq {
            0
        } else if dist_sq <= lod1_sq {
            1
        } else if dist_sq <= lod2_sq {
            2
        } else {
            3
        };
        out_lod[i] = lod;
        if !inside_frustum {
            out_visibility[i] = VIS_CULLED;
            out_opacity[i] = 0.0;
            return;
        }
        let cx = (bounds_and_normals[b] + bounds_and_normals[b + 3]) * 0.5;
        let cy = (bounds_and_normals[b + 1] + bounds_and_normals[b + 4]) * 0.5;
        let cz = (bounds_and_normals[b + 2] + bounds_and_normals[b + 5]) * 0.5;
        let role = roles_and_groups[i * CULL_ROLE_GROUP_STRIDE];

        let mut is_cutaway = false;
        if auto_cutaway {
            if role == ARCH_ROLE_CEILING {
                if cam[1] > cy && tar[1] <= cy {
                    is_cutaway = true;
                }
            } else if role == ARCH_ROLE_WALL_FRONT
                || role == ARCH_ROLE_WALL_LEFT
                || role == ARCH_ROLE_WALL_RIGHT
            {
                let to_wall_dot = (cx - cam[0]) * view_dx + (cz - cam[2]) * view_dz;
                let normal_dot =
                    bounds_and_normals[b + 6] * view_dx + bounds_and_normals[b + 8] * view_dz;
                if to_wall_dot > 0.0 && normal_dot > 0.0 {
                    is_cutaway = true;
                }
            }
        }
        if is_cutaway {
            cutaway_count += 1;
            out_opacity[i] = cutaway_alpha;
            if cutaway_alpha <= 1e-4 {
                out_visibility[i] = VIS_CULLED;
                return;
            }
            out_visibility[i] = VIS_CUTAWAY_TRANSLUCENT;
        } else {
            out_visibility[i] = VIS_OPAQUE;
            out_opacity[i] = 1.0;
        }
        visible_entries.push(i as u32);
    };

    // 4-인스턴스 동시 f32x4 SIMD128 절두체 판정 + 거리 제곱 계산
    let simd_groups = object_count / 4;
    for g in 0..simd_groups {
        let base_i = g * 4;
        let mut min_x = [0.0f32; 4];
        let mut min_y = [0.0f32; 4];
        let mut min_z = [0.0f32; 4];
        let mut max_x = [0.0f32; 4];
        let mut max_y = [0.0f32; 4];
        let mut max_z = [0.0f32; 4];
        for lane in 0..4 {
            let b = (base_i + lane) * CULL_BOUNDS_NORMAL_STRIDE;
            min_x[lane] = bounds_and_normals[b];
            min_y[lane] = bounds_and_normals[b + 1];
            min_z[lane] = bounds_and_normals[b + 2];
            max_x[lane] = bounds_and_normals[b + 3];
            max_y[lane] = bounds_and_normals[b + 4];
            max_z[lane] = bounds_and_normals[b + 5];
        }
        let (inside4, dist_sq4) =
            frustum_cull_and_dist_sq_4(&planes, cam, min_x, min_y, min_z, max_x, max_y, max_z);
        for lane in 0..4 {
            classify_object(base_i + lane, inside4[lane], dist_sq4[lane]);
        }
    }
    for i in (simd_groups * 4)..object_count {
        let b = i * CULL_BOUNDS_NORMAL_STRIDE;
        let min = [
            bounds_and_normals[b],
            bounds_and_normals[b + 1],
            bounds_and_normals[b + 2],
        ];
        let max = [
            bounds_and_normals[b + 3],
            bounds_and_normals[b + 4],
            bounds_and_normals[b + 5],
        ];
        let dx = (min[0] + max[0]) * 0.5 - cam[0];
        let dy = (min[1] + max[1]) * 0.5 - cam[1];
        let dz = (min[2] + max[2]) * 0.5 - cam[2];
        classify_object(
            i,
            aabb_in_frustum(&planes, min, max),
            dx * dx + dy * dy + dz * dz,
        );
    }

    // 재질 그룹 오름차순 → LOD 오름차순 → 원본 인덱스 순으로 안정 패킹
    heapsort_u32_by(&mut visible_entries, &|a, b| {
        let (ai, bi) = (a as usize, b as usize);
        roles_and_groups[ai * CULL_ROLE_GROUP_STRIDE + 1]
            .cmp(&roles_and_groups[bi * CULL_ROLE_GROUP_STRIDE + 1])
            .then_with(|| out_lod[ai].cmp(&out_lod[bi]))
            .then_with(|| a.cmp(&b))
    });

    let mut group_count = 0usize;
    let mut prev_group: Option<u32> = None;
    let mut group_start = 0usize;

    for (draw_idx, &obj_u32) in visible_entries.iter().enumerate() {
        let obj_idx = obj_u32 as usize;
        let group_id = roles_and_groups[obj_idx * CULL_ROLE_GROUP_STRIDE + 1];
        let src = obj_idx * INDIRECT_DRAW_U32_STRIDE;
        let dst = draw_idx * INDIRECT_DRAW_U32_STRIDE;
        let instance_count = draw_templates[src + 1].max(1);
        out_indirect[dst] = draw_templates[src]; // indexCount
        out_indirect[dst + 1] = instance_count; // instanceCount
        out_indirect[dst + 2] = draw_templates[src + 2]; // firstIndex
        out_indirect[dst + 3] = draw_templates[src + 3]; // baseVertex
        out_indirect[dst + 4] = draw_templates[src + 4]; // firstInstance

        match prev_group {
            None => {
                prev_group = Some(group_id);
                group_start = draw_idx;
            }
            Some(pg) if pg != group_id => {
                if let Some(spans) = out_group_spans.as_deref_mut() {
                    let s_off = group_count * GROUP_SPAN_U32_STRIDE;
                    if s_off + GROUP_SPAN_U32_STRIDE <= spans.len() {
                        spans[s_off] = pg;
                        spans[s_off + 1] = group_start as u32;
                        spans[s_off + 2] = (draw_idx - group_start) as u32;
                    }
                }
                group_count += 1;
                prev_group = Some(group_id);
                group_start = draw_idx;
            }
            _ => {}
        }
    }

    if let Some(pg) = prev_group {
        if let Some(spans) = out_group_spans {
            let s_off = group_count * GROUP_SPAN_U32_STRIDE;
            if s_off + GROUP_SPAN_U32_STRIDE <= spans.len() {
                spans[s_off] = pg;
                spans[s_off + 1] = group_start as u32;
                spans[s_off + 2] = (visible_entries.len() - group_start) as u32;
            }
        }
        group_count += 1;
    }

    Ok(CullIndirectSummary {
        visible_draw_count: visible_entries.len(),
        cutaway_count,
        group_count,
    })
}

#[derive(Clone, Copy)]
struct Aabb3 {
    min: [f32; 3],
    max: [f32; 3],
}

impl Aabb3 {
    #[inline]
    fn empty() -> Self {
        Self {
            min: [f32::INFINITY; 3],
            max: [f32::NEG_INFINITY; 3],
        }
    }

    #[inline]
    fn grow_aabb(&mut self, other: Self) {
        for a in 0..3 {
            if other.min[a] < self.min[a] {
                self.min[a] = other.min[a];
            }
            if other.max[a] > self.max[a] {
                self.max[a] = other.max[a];
            }
        }
    }

    #[inline]
    fn grow_point(&mut self, p: [f32; 3]) {
        for (a, &val) in p.iter().enumerate() {
            if val < self.min[a] {
                self.min[a] = val;
            }
            if val > self.max[a] {
                self.max[a] = val;
            }
        }
    }

    #[inline]
    fn half_area(self) -> f32 {
        let ex = (self.max[0] - self.min[0]).max(0.0);
        let ey = (self.max[1] - self.min[1]).max(0.0);
        let ez = (self.max[2] - self.min[2]).max(0.0);
        ex * ey + ey * ez + ez * ex
    }
}

#[inline]
fn read_prim_aabb(prim_aabbs: &[f32], prim: usize) -> Aabb3 {
    let o = prim * 6;
    Aabb3 {
        min: [prim_aabbs[o], prim_aabbs[o + 1], prim_aabbs[o + 2]],
        max: [prim_aabbs[o + 3], prim_aabbs[o + 4], prim_aabbs[o + 5]],
    }
}

#[inline]
fn prim_centroid(aabb: Aabb3) -> [f32; 3] {
    [
        (aabb.min[0] + aabb.max[0]) * 0.5,
        (aabb.min[1] + aabb.max[1]) * 0.5,
        (aabb.min[2] + aabb.max[2]) * 0.5,
    ]
}

/// 3D AABB 배열로 8-Bin SAH Flat-BVH를 구축한다. 반환값은 생성된 총 노드 수.
#[inline(never)]
pub fn build_flat_bvh_3d(
    prim_aabbs: &[f32],
    out_nodes_bounds: &mut [f32],
    out_nodes_meta: &mut [u32],
    out_prim_indices: &mut [u32],
) -> Result<usize, Scene3dKernelError> {
    if !prim_aabbs.len().is_multiple_of(6) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let prim_count = prim_aabbs.len() / 6;
    if prim_count == 0 {
        return Ok(0);
    }
    let max_nodes = prim_count
        .checked_mul(2)
        .and_then(|v| v.checked_sub(1))
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if out_prim_indices.len() < prim_count
        || out_nodes_bounds.len() < max_nodes * BVH_NODE_BOUNDS_STRIDE
        || out_nodes_meta.len() < max_nodes * BVH_NODE_META_STRIDE
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let mut centroids: Vec<f32> = Vec::with_capacity(prim_count * 3);
    for (i, dst) in out_prim_indices[..prim_count].iter_mut().enumerate() {
        *dst = i as u32;
        let c = prim_centroid(read_prim_aabb(prim_aabbs, i));
        centroids.push(c[0]);
        centroids.push(c[1]);
        centroids.push(c[2]);
    }

    let mut node_count = 1usize;
    // 평탄 스택 [node_idx, start_prim, end_prim, ...]로 Vec<(usize,usize,usize)> 모노모피즘을 제거한다.
    let mut stack: Vec<u32> = Vec::with_capacity(96);
    stack.push(0);
    stack.push(0);
    stack.push(prim_count as u32);

    while stack.len() >= 3 {
        let end = stack.pop().unwrap_or(0) as usize;
        let start = stack.pop().unwrap_or(0) as usize;
        let node_idx = stack.pop().unwrap_or(0) as usize;
        let count = end - start;
        let mut node_bounds = Aabb3::empty();
        let mut cent_bounds = Aabb3::empty();
        for &p_u32 in &out_prim_indices[start..end] {
            let p = p_u32 as usize;
            let cb = p * 3;
            node_bounds.grow_aabb(read_prim_aabb(prim_aabbs, p));
            cent_bounds.grow_point([centroids[cb], centroids[cb + 1], centroids[cb + 2]]);
        }

        let b_off = node_idx * BVH_NODE_BOUNDS_STRIDE;
        out_nodes_bounds[b_off] = node_bounds.min[0];
        out_nodes_bounds[b_off + 1] = node_bounds.min[1];
        out_nodes_bounds[b_off + 2] = node_bounds.min[2];
        out_nodes_bounds[b_off + 3] = node_bounds.max[0];
        out_nodes_bounds[b_off + 4] = node_bounds.max[1];
        out_nodes_bounds[b_off + 5] = node_bounds.max[2];

        let m_off = node_idx * BVH_NODE_META_STRIDE;
        if count <= BVH_LEAF_MAX_PRIMS || node_count + 2 > max_nodes {
            out_nodes_meta[m_off] = start as u32;
            out_nodes_meta[m_off + 1] = BVH_LEAF_BIT | (count as u32);
            continue;
        }

        let parent_area = node_bounds.half_area().max(1e-12);
        let mut best_cost = f32::INFINITY;
        let mut best_axis = 0usize;
        let mut best_split_pos = 0.0f32;

        #[allow(clippy::needless_range_loop)]
        for axis in 0..3 {
            let c_min = cent_bounds.min[axis];
            let c_max = cent_bounds.max[axis];
            let extent = c_max - c_min;
            if extent <= 1e-6 || !extent.is_finite() {
                continue;
            }
            let mut bin_bounds = [Aabb3::empty(); BVH_SAH_BINS];
            let mut bin_counts = [0u32; BVH_SAH_BINS];
            let scale = (BVH_SAH_BINS as f32) / extent;
            for &p_u32 in &out_prim_indices[start..end] {
                let p = p_u32 as usize;
                let b = clamp_isize(
                    ((centroids[p * 3 + axis] - c_min) * scale) as isize,
                    0,
                    (BVH_SAH_BINS - 1) as isize,
                ) as usize;
                bin_counts[b] += 1;
                bin_bounds[b].grow_aabb(read_prim_aabb(prim_aabbs, p));
            }

            let mut left_area = [0.0f32; BVH_SAH_BINS - 1];
            let mut left_count = [0u32; BVH_SAH_BINS - 1];
            let mut acc_box = Aabb3::empty();
            let mut acc_cnt = 0u32;
            for i in 0..(BVH_SAH_BINS - 1) {
                if bin_counts[i] > 0 {
                    acc_box.grow_aabb(bin_bounds[i]);
                    acc_cnt += bin_counts[i];
                }
                left_area[i] = acc_box.half_area();
                left_count[i] = acc_cnt;
            }

            let mut right_box = Aabb3::empty();
            let mut right_cnt = 0u32;
            for i in (0..(BVH_SAH_BINS - 1)).rev() {
                let rb = i + 1;
                if bin_counts[rb] > 0 {
                    right_box.grow_aabb(bin_bounds[rb]);
                    right_cnt += bin_counts[rb];
                }
                if left_count[i] > 0 && right_cnt > 0 {
                    let cost = 0.5
                        + (left_area[i] * (left_count[i] as f32)
                            + right_box.half_area() * (right_cnt as f32))
                            / parent_area;
                    if cost < best_cost {
                        best_cost = cost;
                        best_axis = axis;
                        best_split_pos = c_min + extent * ((i + 1) as f32 / BVH_SAH_BINS as f32);
                    }
                }
            }
        }

        let mid = if best_cost.is_finite() {
            let mut i = start;
            let mut j = end;
            while i < j {
                let p = out_prim_indices[i] as usize;
                if centroids[p * 3 + best_axis] < best_split_pos {
                    i += 1;
                } else {
                    j -= 1;
                    out_prim_indices.swap(i, j);
                }
            }
            if i == start || i == end {
                start + count / 2
            } else {
                i
            }
        } else {
            start + count / 2
        };

        let left_idx = node_count;
        let right_idx = node_count + 1;
        node_count += 2;
        out_nodes_meta[m_off] = left_idx as u32;
        out_nodes_meta[m_off + 1] = right_idx as u32;
        stack.push(right_idx as u32);
        stack.push(mid as u32);
        stack.push(end as u32);
        stack.push(left_idx as u32);
        stack.push(start as u32);
        stack.push(mid as u32);
    }

    Ok(node_count)
}

#[inline]
fn ray_aabb_hit_t(
    bounds: &[f32],
    node_idx: usize,
    origin: [f32; 3],
    dir: [f32; 3],
    t_min: f32,
    t_max: f32,
) -> Option<f32> {
    let o = node_idx * BVH_NODE_BOUNDS_STRIDE;
    let mut tmin = t_min;
    let mut tmax = t_max;
    for a in 0..3 {
        let bmin = bounds[o + a];
        let bmax = bounds[o + 3 + a];
        let d = dir[a];
        if d.abs() <= 1e-12 {
            if origin[a] < bmin || origin[a] > bmax {
                return None;
            }
        } else {
            let inv_d = 1.0 / d;
            let mut t0 = (bmin - origin[a]) * inv_d;
            let mut t1 = (bmax - origin[a]) * inv_d;
            if t0 > t1 {
                core::mem::swap(&mut t0, &mut t1);
            }
            if t0 > tmin {
                tmin = t0;
            }
            if t1 < tmax {
                tmax = t1;
            }
            if tmax < tmin {
                return None;
            }
        }
    }
    Some(tmin)
}

/// 구축된 Flat-BVH에 대해 광선 교차 후보 프리미티브 인덱스를 무할당 반환한다.
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn raycast_flat_bvh_3d(
    nodes_bounds: &[f32],
    nodes_meta: &[u32],
    node_count: usize,
    prim_indices: &[u32],
    ray_origin: [f32; 3],
    ray_dir: [f32; 3],
    t_min: f32,
    t_max: f32,
    out_hit_prims: &mut [u32],
) -> Result<usize, Scene3dKernelError> {
    if node_count == 0 {
        return Ok(0);
    }
    if nodes_bounds.len() < node_count * BVH_NODE_BOUNDS_STRIDE
        || nodes_meta.len() < node_count * BVH_NODE_META_STRIDE
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !ray_origin.iter().all(|v| v.is_finite())
        || !ray_dir.iter().all(|v| v.is_finite())
        || !t_min.is_finite()
        || !t_max.is_finite()
        || t_max < t_min
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if ray_aabb_hit_t(nodes_bounds, 0, ray_origin, ray_dir, t_min, t_max).is_none() {
        return Ok(0);
    }

    let mut stack = [0u32; BVH_MAX_STACK_DEPTH];
    let mut sp = 1usize;
    let mut hit_count = 0usize;

    while sp > 0 {
        sp -= 1;
        let node_idx = stack[sp] as usize;
        if node_idx >= node_count {
            return Err(Scene3dKernelError::OutOfBounds);
        }
        let m_off = node_idx * BVH_NODE_META_STRIDE;
        let first_or_left = nodes_meta[m_off];
        let count_or_right = nodes_meta[m_off + 1];

        if (count_or_right & BVH_LEAF_BIT) != 0 {
            let start = first_or_left as usize;
            let count = (count_or_right & !BVH_LEAF_BIT) as usize;
            let end = start.saturating_add(count).min(prim_indices.len());
            for &prim in &prim_indices[start..end] {
                if hit_count < out_hit_prims.len() {
                    out_hit_prims[hit_count] = prim;
                    hit_count += 1;
                }
            }
        } else {
            let left = first_or_left as usize;
            let right = count_or_right as usize;
            let hit_l = if left < node_count {
                ray_aabb_hit_t(nodes_bounds, left, ray_origin, ray_dir, t_min, t_max)
            } else {
                None
            };
            let hit_r = if right < node_count {
                ray_aabb_hit_t(nodes_bounds, right, ray_origin, ray_dir, t_min, t_max)
            } else {
                None
            };
            match (hit_l, hit_r) {
                (Some(tl), Some(tr)) => {
                    let (near, far) = if tl <= tr {
                        (left as u32, right as u32)
                    } else {
                        (right as u32, left as u32)
                    };
                    if sp + 2 <= BVH_MAX_STACK_DEPTH {
                        stack[sp] = far;
                        stack[sp + 1] = near;
                        sp += 2;
                    }
                }
                (Some(_), None) => {
                    if sp < BVH_MAX_STACK_DEPTH {
                        stack[sp] = left as u32;
                        sp += 1;
                    }
                }
                (None, Some(_)) => {
                    if sp < BVH_MAX_STACK_DEPTH {
                        stack[sp] = right as u32;
                        sp += 1;
                    }
                }
                (None, None) => {}
            }
        }
    }

    Ok(hit_count)
}

/// 3D AABB Binned-SAH Flat-BVH를 구축하고 즉시 레이 교차 후보를 반환한다.
#[allow(clippy::too_many_arguments)]
pub fn build_and_raycast_flat_bvh_3d(
    prim_aabbs: &[f32],
    ray_origin: [f32; 3],
    ray_dir: [f32; 3],
    t_min: f32,
    t_max: f32,
    out_nodes_bounds: &mut [f32],
    out_nodes_meta: &mut [u32],
    out_prim_indices: &mut [u32],
    out_hit_prims: &mut [u32],
) -> Result<(usize, usize), Scene3dKernelError> {
    let node_count = build_flat_bvh_3d(
        prim_aabbs,
        out_nodes_bounds,
        out_nodes_meta,
        out_prim_indices,
    )?;
    let hit_count = raycast_flat_bvh_3d(
        out_nodes_bounds,
        out_nodes_meta,
        node_count,
        out_prim_indices,
        ray_origin,
        ray_dir,
        t_min,
        t_max,
        out_hit_prims,
    )?;
    Ok((node_count, hit_count))
}
