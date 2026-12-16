use super::*;
/// Möller-Trumbore 3D 광선-삼각형 교차 테스트. 적중 시 `(t, u, v, normal)` 반환.
#[inline]
fn intersect_triangle_moller_trumbore(
    origin: [f32; 3],
    dir: [f32; 3],
    tri: ([f32; 3], [f32; 3], [f32; 3]),
    t_range: (f32, f32),
    backface_cull: bool,
) -> Option<(f32, f32, f32, [f32; 3])> {
    let (v0, v1, v2) = tri;
    let (t_min, t_max) = t_range;
    let e1 = v3_sub(v1, v0);
    let e2 = v3_sub(v2, v0);
    let pvec = v3_cross(dir, e2);
    let det = v3_dot(e1, pvec);

    if backface_cull {
        if det <= RAY_EPS {
            return None;
        }
    } else if det.abs() <= RAY_EPS {
        return None;
    }

    let inv_det = 1.0 / det;
    let tvec = v3_sub(origin, v0);
    let u = v3_dot(tvec, pvec) * inv_det;
    if !(0.0..=1.0).contains(&u) {
        return None;
    }

    let qvec = v3_cross(tvec, e1);
    let v = v3_dot(dir, qvec) * inv_det;
    if v < 0.0 || (u + v) > 1.0 {
        return None;
    }

    let t = v3_dot(e2, qvec) * inv_det;
    if t < t_min || t > t_max {
        return None;
    }

    let raw_n = v3_cross(e1, e2);
    let n = v3_normalize_or(raw_n, [0.0, 1.0, 0.0]);
    Some((t, u, v, n))
}

/// 구축된 SAH BVH에 대해 근거리 우선(front-to-back) Slab AABB + Möller-Trumbore 레이캐스트를 수행한다.
pub fn raycast_sah_bvh_3d(
    bvh: &SahBvh3D,
    positions_xyz: &[f32],
    indices: &[u32],
    ray: &Ray3D,
    backface_cull: bool,
) -> Result<Option<RaycastHit3D>, DrawingCoreError> {
    if !all_finite3(ray.origin) || !all_finite3(ray.direction) {
        return Err(DrawingCoreError::InvalidParameter { name: "ray" });
    }
    let dir_len_sq = v3_len_sq(ray.direction);
    if !dir_len_sq.is_finite() || dir_len_sq <= AXIS_ZERO_EPS * AXIS_ZERO_EPS {
        return Err(DrawingCoreError::InvalidParameter {
            name: "ray_direction",
        });
    }
    if !ray.t_min.is_finite() || !ray.t_max.is_finite() || ray.t_min < 0.0 || ray.t_max <= ray.t_min
    {
        return Err(DrawingCoreError::InvalidParameter { name: "ray_range" });
    }

    let (_, tri_count) = validate_mesh_buffers(positions_xyz, indices)?;
    if bvh.nodes.is_empty() || tri_count == 0 {
        return Ok(None);
    }
    if bvh.tri_count != tri_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: bvh.tri_count,
            actual: tri_count,
        });
    }

    let inv_len = 1.0 / dir_len_sq.sqrt();
    let dir = v3_scale(ray.direction, inv_len);
    let inv_dir = [
        if dir[0].abs() < AXIS_ZERO_EPS {
            0.0
        } else {
            1.0 / dir[0]
        },
        if dir[1].abs() < AXIS_ZERO_EPS {
            0.0
        } else {
            1.0 / dir[1]
        },
        if dir[2].abs() < AXIS_ZERO_EPS {
            0.0
        } else {
            1.0 / dir[2]
        },
    ];

    let mut best_t = ray.t_max;
    let mut best_hit: Option<RaycastHit3D> = None;
    let mut nodes_visited = 0u32;
    let mut triangles_tested = 0u32;

    let Some(root_t) = bvh.nodes[0]
        .aabb()
        .intersects_ray_slab(ray.origin, dir, inv_dir, ray.t_min, best_t)
    else {
        return Ok(None);
    };

    let mut stack = [(0usize, 0.0_f32); BVH3D_MAX_DEPTH * 2];
    let mut sp = 1usize;
    stack[0] = (0, root_t);

    while sp > 0 {
        sp -= 1;
        let (node_idx, node_t) = stack[sp];
        if node_t > best_t {
            continue;
        }
        nodes_visited = nodes_visited.saturating_add(1);
        let node = bvh.nodes[node_idx];

        if node.is_leaf() {
            let first = node.left_or_first as usize;
            let count = node.tri_count as usize;
            let end = first.saturating_add(count).min(bvh.prim_indices.len());
            for &tri_u32 in &bvh.prim_indices[first..end] {
                triangles_tested = triangles_tested.saturating_add(1);
                let tri = fetch_triangle(positions_xyz, indices, tri_u32 as usize);
                if let Some((t, u, v, normal)) = intersect_triangle_moller_trumbore(
                    ray.origin,
                    dir,
                    tri,
                    (ray.t_min, best_t),
                    backface_cull,
                ) {
                    best_t = t;
                    best_hit = Some(RaycastHit3D {
                        triangle_index: tri_u32,
                        distance: t,
                        u,
                        v,
                        point: v3_add(ray.origin, v3_scale(dir, t)),
                        normal,
                        nodes_visited,
                        triangles_tested,
                    });
                }
            }
        } else {
            let left = node.left_or_first as usize;
            let right = left + 1;
            if right >= bvh.nodes.len() {
                continue;
            }
            let hit_l = bvh.nodes[left]
                .aabb()
                .intersects_ray_slab(ray.origin, dir, inv_dir, ray.t_min, best_t);
            let hit_r = bvh.nodes[right]
                .aabb()
                .intersects_ray_slab(ray.origin, dir, inv_dir, ray.t_min, best_t);

            match (hit_l, hit_r) {
                (Some(tl), Some(tr)) => {
                    // 가까운 자식을 스택 위에 올려 먼저 방문함으로써 `best_t`를 조기 축소한다.
                    if sp + 2 <= stack.len() {
                        if tl <= tr {
                            stack[sp] = (right, tr);
                            stack[sp + 1] = (left, tl);
                        } else {
                            stack[sp] = (left, tl);
                            stack[sp + 1] = (right, tr);
                        }
                        sp += 2;
                    }
                }
                (Some(tl), None) => {
                    if sp < stack.len() {
                        stack[sp] = (left, tl);
                        sp += 1;
                    }
                }
                (None, Some(tr)) => {
                    if sp < stack.len() {
                        stack[sp] = (right, tr);
                        sp += 1;
                    }
                }
                (None, None) => {}
            }
        }
    }

    if let Some(ref mut hit) = best_hit {
        hit.nodes_visited = nodes_visited;
        hit.triangles_tested = triangles_tested;
    }
    Ok(best_hit)
}

/// Christer Ericson(Real-Time Collision Detection §5.1.5) Voronoi 영역 분할 기반
/// 3D 점 `p`에서 삼각형 `(a, b, c)` 위의 정확 최근접점을 계산한다.
#[must_use]
pub fn closest_point_on_triangle_3d(
    p: [f32; 3],
    a: [f32; 3],
    b: [f32; 3],
    c: [f32; 3],
) -> [f32; 3] {
    let ab = v3_sub(b, a);
    let ac = v3_sub(c, a);
    let ap = v3_sub(p, a);

    let d1 = v3_dot(ab, ap);
    let d2 = v3_dot(ac, ap);
    if d1 <= 0.0 && d2 <= 0.0 {
        return a;
    }

    let bp = v3_sub(p, b);
    let d3 = v3_dot(ab, bp);
    let d4 = v3_dot(ac, bp);
    if d3 >= 0.0 && d4 <= d3 {
        return b;
    }

    let vc = d1 * d4 - d3 * d2;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        let denom = d1 - d3;
        let v = if denom.abs() > AXIS_ZERO_EPS {
            d1 / denom
        } else {
            0.0
        };
        return v3_add(a, v3_scale(ab, v));
    }

    let cp = v3_sub(p, c);
    let d5 = v3_dot(ab, cp);
    let d6 = v3_dot(ac, cp);
    if d6 >= 0.0 && d5 <= d6 {
        return c;
    }

    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        let denom = d2 - d6;
        let w = if denom.abs() > AXIS_ZERO_EPS {
            d2 / denom
        } else {
            0.0
        };
        return v3_add(a, v3_scale(ac, w));
    }

    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0 {
        let denom = (d4 - d3) + (d5 - d6);
        let w = if denom.abs() > AXIS_ZERO_EPS {
            (d4 - d3) / denom
        } else {
            0.0
        };
        return v3_add(b, v3_scale(v3_sub(c, b), w));
    }

    let denom = va + vb + vc;
    if denom.abs() <= AXIS_ZERO_EPS {
        return a;
    }
    let inv = 1.0 / denom;
    let v = vb * inv;
    let w = vc * inv;
    v3_add(a, v3_add(v3_scale(ab, v), v3_scale(ac, w)))
}

/// SAH BVH에서 중심 `center`, 반경 `radius` 구체와 겹치는 모든 삼각형과 최단 접촉 삼각형을 조회한다.
pub fn query_sphere_sah_bvh_3d(
    bvh: &SahBvh3D,
    positions_xyz: &[f32],
    indices: &[u32],
    center: [f32; 3],
    radius: f32,
) -> Result<SphereQueryResult3D, DrawingCoreError> {
    if !all_finite3(center) {
        return Err(DrawingCoreError::InvalidParameter { name: "center" });
    }
    if !radius.is_finite() || radius < 0.0 {
        return Err(DrawingCoreError::InvalidParameter { name: "radius" });
    }

    let (_, tri_count) = validate_mesh_buffers(positions_xyz, indices)?;
    if bvh.nodes.is_empty() || tri_count == 0 {
        return Ok(SphereQueryResult3D {
            hits: Vec::new(),
            closest: None,
            nodes_visited: 0,
            triangles_tested: 0,
        });
    }
    if bvh.tri_count != tri_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: bvh.tri_count,
            actual: tri_count,
        });
    }

    let radius_sq = radius * radius;
    let mut hits = Vec::new();
    let mut nodes_visited = 0u32;
    let mut triangles_tested = 0u32;

    if bvh.nodes[0].aabb().distance_sq_to_point(center) > radius_sq {
        return Ok(SphereQueryResult3D {
            hits,
            closest: None,
            nodes_visited: 1,
            triangles_tested: 0,
        });
    }

    let mut stack = [0usize; BVH3D_MAX_DEPTH * 2];
    let mut sp = 1usize;
    stack[0] = 0;

    while sp > 0 {
        sp -= 1;
        let node_idx = stack[sp];
        nodes_visited = nodes_visited.saturating_add(1);
        let node = bvh.nodes[node_idx];

        if node.is_leaf() {
            let first = node.left_or_first as usize;
            let count = node.tri_count as usize;
            let end = first.saturating_add(count).min(bvh.prim_indices.len());
            for &tri_u32 in &bvh.prim_indices[first..end] {
                triangles_tested = triangles_tested.saturating_add(1);
                let (v0, v1, v2) = fetch_triangle(positions_xyz, indices, tri_u32 as usize);
                let cp = closest_point_on_triangle_3d(center, v0, v1, v2);
                let d2 = v3_len_sq(v3_sub(cp, center));
                if d2 <= radius_sq {
                    let normal =
                        v3_normalize_or(v3_cross(v3_sub(v1, v0), v3_sub(v2, v0)), [0.0, 1.0, 0.0]);
                    hits.push(SphereOverlapHit3D {
                        triangle_index: tri_u32,
                        distance: d2.sqrt(),
                        closest_point: cp,
                        normal,
                    });
                }
            }
        } else {
            let left = node.left_or_first as usize;
            let right = left + 1;
            if right >= bvh.nodes.len() {
                continue;
            }
            if bvh.nodes[right].aabb().distance_sq_to_point(center) <= radius_sq && sp < stack.len()
            {
                stack[sp] = right;
                sp += 1;
            }
            if bvh.nodes[left].aabb().distance_sq_to_point(center) <= radius_sq && sp < stack.len()
            {
                stack[sp] = left;
                sp += 1;
            }
        }
    }

    hits.sort_by(|a, b| {
        a.distance
            .total_cmp(&b.distance)
            .then_with(|| a.triangle_index.cmp(&b.triangle_index))
    });
    let closest = hits.first().copied();

    Ok(SphereQueryResult3D {
        hits,
        closest,
        nodes_visited,
        triangles_tested,
    })
}
