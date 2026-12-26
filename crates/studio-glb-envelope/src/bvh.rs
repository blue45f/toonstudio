//! 순수 Rust BVH(Bounding Volume Hierarchy) 가속 구조 & Möller–Trumbore 레이-삼각형 교차 엔진.

use alloc::vec::Vec;

use crate::mesh_integrity::{
    compute_aabb, cross, dot, is_finite_vec3, normalize_or_up, sub, Aabb, Vec3,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ray {
    pub origin: Vec3,
    pub dir: Vec3,
}

impl Ray {
    pub fn new(origin: Vec3, dir: Vec3) -> Self {
        Self { origin, dir }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RayHit {
    pub triangle_index: usize,
    pub distance: f32,
    pub u: f32,
    pub v: f32,
    pub position: Vec3,
    pub normal: Vec3,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BvhStats {
    pub node_count: usize,
    pub leaf_count: usize,
    pub triangle_count: usize,
    pub max_depth: usize,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct TriEntry {
    tri_idx: u32,
    bounds: Aabb,
    centroid: Vec3,
}

#[derive(Clone, Debug, PartialEq)]
struct BvhNode {
    bounds: Aabb,
    left_or_first: u32,
    count_or_right: u32,
    is_leaf: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct MeshBvh {
    nodes: Vec<BvhNode>,
    tri_order: Vec<u32>,
    max_depth: usize,
    leaf_count: usize,
}

const LEAF_THRESHOLD: usize = 4;
const TRAVERSAL_STACK_CAP: usize = 128;

/// Möller–Trumbore 양면 레이-삼각형 교차 테스트.
/// 교차 시 `(distance_t, barycentric_u, barycentric_v)`를 반환한다.
pub fn ray_triangle_moller_trumbore(
    ray: Ray,
    v0: Vec3,
    v1: Vec3,
    v2: Vec3,
    max_distance: f32,
) -> Option<(f32, f32, f32)> {
    const EPSILON: f32 = 1e-7;
    let edge1 = sub(v1, v0);
    let edge2 = sub(v2, v0);
    let pvec = cross(ray.dir, edge2);
    let det = dot(edge1, pvec);
    if !det.is_finite() || det.abs() < EPSILON {
        return None;
    }
    let inv_det = 1.0 / det;
    let tvec = sub(ray.origin, v0);
    let u = dot(tvec, pvec) * inv_det;
    if !(0.0..=1.0).contains(&u) {
        return None;
    }
    let qvec = cross(tvec, edge1);
    let v = dot(ray.dir, qvec) * inv_det;
    if v < 0.0 || u + v > 1.0 {
        return None;
    }
    let t = dot(edge2, qvec) * inv_det;
    if t > EPSILON && t <= max_distance && t.is_finite() {
        Some((t, u, v))
    } else {
        None
    }
}

/// 슬랩(Slab) 방식으로 레이와 AABB의 교차 진입 거리 `t_min`을 계산한다.
#[inline]
pub fn intersect_ray_aabb(
    ray: Ray,
    inv_dir: Vec3,
    bounds: &Aabb,
    max_distance: f32,
) -> Option<f32> {
    if !bounds.is_valid() {
        return None;
    }
    let mut t_min = 0.0f32;
    let mut t_max = max_distance;

    for (axis, &inv) in inv_dir.iter().enumerate() {
        if !inv.is_finite() {
            if ray.origin[axis] < bounds.min[axis] || ray.origin[axis] > bounds.max[axis] {
                return None;
            }
            continue;
        }
        let t0 = (bounds.min[axis] - ray.origin[axis]) * inv;
        let t1 = (bounds.max[axis] - ray.origin[axis]) * inv;
        let (near, far) = if t0 <= t1 { (t0, t1) } else { (t1, t0) };
        t_min = t_min.max(near);
        t_max = t_max.min(far);
        if t_min > t_max {
            return None;
        }
    }

    Some(t_min)
}

fn safe_inv_dir(dir: Vec3) -> Vec3 {
    [
        if dir[0].abs() > 1e-12 {
            1.0 / dir[0]
        } else {
            f32::INFINITY
        },
        if dir[1].abs() > 1e-12 {
            1.0 / dir[1]
        } else {
            f32::INFINITY
        },
        if dir[2].abs() > 1e-12 {
            1.0 / dir[2]
        } else {
            f32::INFINITY
        },
    ]
}

impl MeshBvh {
    pub fn build(positions: &[Vec3], indices: &[u32]) -> Self {
        let mut entries = Vec::with_capacity(indices.len() / 3);
        for (tri_idx, tri) in indices.as_chunks::<3>().0.iter().enumerate() {
            let a = tri[0] as usize;
            let b = tri[1] as usize;
            let c = tri[2] as usize;
            if a >= positions.len() || b >= positions.len() || c >= positions.len() {
                continue;
            }
            let va = positions[a];
            let vb = positions[b];
            let vc = positions[c];
            if !is_finite_vec3(va) || !is_finite_vec3(vb) || !is_finite_vec3(vc) {
                continue;
            }
            let bounds = compute_aabb(&[va, vb, vc]);
            if !bounds.is_valid() {
                continue;
            }
            let centroid = [
                (va[0] + vb[0] + vc[0]) / 3.0,
                (va[1] + vb[1] + vc[1]) / 3.0,
                (va[2] + vb[2] + vc[2]) / 3.0,
            ];
            entries.push(TriEntry {
                tri_idx: tri_idx as u32,
                bounds,
                centroid,
            });
        }

        let mut bvh = Self {
            nodes: Vec::with_capacity(entries.len().saturating_mul(2).max(1)),
            tri_order: Vec::with_capacity(entries.len()),
            max_depth: 0,
            leaf_count: 0,
        };
        if !entries.is_empty() {
            bvh.build_recursive(&mut entries, 1);
        }
        bvh
    }

    fn build_recursive(&mut self, slice: &mut [TriEntry], depth: usize) -> u32 {
        if depth > self.max_depth {
            self.max_depth = depth;
        }
        let mut bounds = Aabb::EMPTY;
        let mut centroid_bounds = Aabb::EMPTY;
        for item in slice.iter() {
            bounds = bounds.merge(&item.bounds);
            centroid_bounds.include_point(item.centroid);
        }

        let node_idx = self.nodes.len() as u32;
        if slice.len() <= LEAF_THRESHOLD || depth >= 48 {
            let first = self.tri_order.len() as u32;
            for item in slice.iter() {
                self.tri_order.push(item.tri_idx);
            }
            self.leaf_count += 1;
            self.nodes.push(BvhNode {
                bounds,
                left_or_first: first,
                count_or_right: slice.len() as u32,
                is_leaf: true,
            });
            return node_idx;
        }

        let c_ext = centroid_bounds.extents();
        let axis = if c_ext[0] >= c_ext[1] && c_ext[0] >= c_ext[2] {
            0
        } else if c_ext[1] >= c_ext[2] {
            1
        } else {
            2
        };

        if c_ext[axis] <= 1e-7 {
            let first = self.tri_order.len() as u32;
            for item in slice.iter() {
                self.tri_order.push(item.tri_idx);
            }
            self.leaf_count += 1;
            self.nodes.push(BvhNode {
                bounds,
                left_or_first: first,
                count_or_right: slice.len() as u32,
                is_leaf: true,
            });
            return node_idx;
        }

        let mid = slice.len() / 2;
        slice.select_nth_unstable_by(mid, |a, b| {
            a.centroid[axis]
                .total_cmp(&b.centroid[axis])
                .then_with(|| a.tri_idx.cmp(&b.tri_idx))
        });

        // 자리 예약 후 자식 서브트리를 구성해 전위(pre-order) 배치 유지
        self.nodes.push(BvhNode {
            bounds,
            left_or_first: 0,
            count_or_right: 0,
            is_leaf: false,
        });
        let (left_slice, right_slice) = slice.split_at_mut(mid);
        let left_idx = self.build_recursive(left_slice, depth + 1);
        let right_idx = self.build_recursive(right_slice, depth + 1);
        self.nodes[node_idx as usize].left_or_first = left_idx;
        self.nodes[node_idx as usize].count_or_right = right_idx;
        node_idx
    }

    pub fn stats(&self) -> BvhStats {
        BvhStats {
            node_count: self.nodes.len(),
            leaf_count: self.leaf_count,
            triangle_count: self.tri_order.len(),
            max_depth: self.max_depth,
        }
    }

    pub fn raycast_closest(
        &self,
        positions: &[Vec3],
        indices: &[u32],
        ray: Ray,
        max_distance: f32,
    ) -> Option<RayHit> {
        if self.nodes.is_empty() || !is_finite_vec3(ray.origin) || !is_finite_vec3(ray.dir) {
            return None;
        }
        let inv_dir = safe_inv_dir(ray.dir);
        let mut best_t = max_distance;
        let mut best_hit: Option<(usize, f32, f32, f32, Vec3)> = None;

        let mut stack = [0u32; TRAVERSAL_STACK_CAP];
        let mut sp = 1usize;
        stack[0] = 0;

        while sp > 0 {
            sp -= 1;
            let node = &self.nodes[stack[sp] as usize];
            if intersect_ray_aabb(ray, inv_dir, &node.bounds, best_t).is_none() {
                continue;
            }
            if node.is_leaf {
                let start = node.left_or_first as usize;
                let end = start + node.count_or_right as usize;
                for &tri_idx in &self.tri_order[start..end] {
                    let base = (tri_idx as usize) * 3;
                    let v0 = positions[indices[base] as usize];
                    let v1 = positions[indices[base + 1] as usize];
                    let v2 = positions[indices[base + 2] as usize];
                    if let Some((t, u, v)) = ray_triangle_moller_trumbore(ray, v0, v1, v2, best_t) {
                        best_t = t;
                        let face_normal = normalize_or_up(cross(sub(v1, v0), sub(v2, v0)));
                        best_hit = Some((tri_idx as usize, t, u, v, face_normal));
                    }
                }
            } else if sp + 2 <= TRAVERSAL_STACK_CAP {
                let left_idx = node.left_or_first;
                let right_idx = node.count_or_right;
                let t_left =
                    intersect_ray_aabb(ray, inv_dir, &self.nodes[left_idx as usize].bounds, best_t);
                let t_right = intersect_ray_aabb(
                    ray,
                    inv_dir,
                    &self.nodes[right_idx as usize].bounds,
                    best_t,
                );
                match (t_left, t_right) {
                    (Some(tl), Some(tr)) => {
                        // 가까운 자식을 스택 위에 올려 먼저 탐색
                        if tl <= tr {
                            stack[sp] = right_idx;
                            stack[sp + 1] = left_idx;
                        } else {
                            stack[sp] = left_idx;
                            stack[sp + 1] = right_idx;
                        }
                        sp += 2;
                    }
                    (Some(_), None) => {
                        stack[sp] = left_idx;
                        sp += 1;
                    }
                    (None, Some(_)) => {
                        stack[sp] = right_idx;
                        sp += 1;
                    }
                    (None, None) => {}
                }
            }
        }

        best_hit.map(|(triangle_index, distance, u, v, normal)| RayHit {
            triangle_index,
            distance,
            u,
            v,
            position: [
                ray.origin[0] + ray.dir[0] * distance,
                ray.origin[1] + ray.dir[1] * distance,
                ray.origin[2] + ray.dir[2] * distance,
            ],
            normal,
        })
    }

    pub fn raycast_any(
        &self,
        positions: &[Vec3],
        indices: &[u32],
        ray: Ray,
        max_distance: f32,
    ) -> bool {
        if self.nodes.is_empty() || !is_finite_vec3(ray.origin) || !is_finite_vec3(ray.dir) {
            return false;
        }
        let inv_dir = safe_inv_dir(ray.dir);
        let mut stack = [0u32; TRAVERSAL_STACK_CAP];
        let mut sp = 1usize;
        stack[0] = 0;

        while sp > 0 {
            sp -= 1;
            let node = &self.nodes[stack[sp] as usize];
            if intersect_ray_aabb(ray, inv_dir, &node.bounds, max_distance).is_none() {
                continue;
            }
            if node.is_leaf {
                let start = node.left_or_first as usize;
                let end = start + node.count_or_right as usize;
                for &tri_idx in &self.tri_order[start..end] {
                    let base = (tri_idx as usize) * 3;
                    let v0 = positions[indices[base] as usize];
                    let v1 = positions[indices[base + 1] as usize];
                    let v2 = positions[indices[base + 2] as usize];
                    if ray_triangle_moller_trumbore(ray, v0, v1, v2, max_distance).is_some() {
                        return true;
                    }
                }
            } else if sp + 2 <= TRAVERSAL_STACK_CAP {
                stack[sp] = node.left_or_first;
                stack[sp + 1] = node.count_or_right;
                sp += 2;
            }
        }
        false
    }
}
