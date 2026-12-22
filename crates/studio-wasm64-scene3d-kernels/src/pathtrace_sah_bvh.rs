//! 결정적 12-bin Binned-SAH BVH 빌더 (`studio-pathtrace-bvh.ts` 바이트 동등).
//!
//! - `tri_bounds`·`tri_centroid`는 `f32`, 노드·중심 바운즈 및 SAH 비용은 `f64`로 평가한다.
//! - 명시적 스택으로 재귀를 제거하고, 중앙값 폴백은 힙 정렬(`total_cmp` + 인덱스 타이브레이크).

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::Scene3dKernelError;

pub const PATHTRACE_BVH_BINS: usize = 12;
pub const PATHTRACE_BVH_MIN_LEAF: usize = 2;
pub const PATHTRACE_BVH_MAX_LEAF: usize = 8;
pub const PATHTRACE_BVH_MAX_DEPTH: u32 = 30;
pub const PATHTRACE_BVH_TRAVERSAL_COST: f64 = 1.2;

#[inline]
fn set_min(dst: &mut f64, v: f64) { if v < *dst { *dst = v; } }

#[inline]
fn set_max(dst: &mut f64, v: f64) { if v > *dst { *dst = v; } }

#[inline]
fn surface_area(x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64) -> f64 {
    let (dx, dy, dz) = (x1 - x0, y1 - y0, z1 - z0);
    if dx < 0.0 || dy < 0.0 || dz < 0.0 { 0.0 } else { 2.0 * (dx * dy + dy * dz + dz * dx) }
}

/// `(c - c_min) * scale >= 0`인 비음수 입력에서 `floor`와 `as usize` 절삭은 비트 동등하다.
#[inline]
fn bin_of(c: f64, c_min: f64, scale: f64) -> usize {
    let v = (c - c_min) * scale;
    if v <= 0.0 || v.is_nan() { 0 } else if v >= 11.0 { 11 } else { v as usize }
}

#[inline]
fn tri_gt(a: u32, b: u32, centroids: &[f32], axis: usize) -> bool {
    centroids[(a as usize) * 3 + axis]
        .total_cmp(&centroids[(b as usize) * 3 + axis])
        .then_with(|| a.cmp(&b))
        .is_gt()
}

fn sift_down(slice: &mut [u32], mut root: usize, end: usize, centroids: &[f32], axis: usize) {
    loop {
        let mut child = root * 2 + 1;
        if child >= end { return; }
        if child + 1 < end && tri_gt(slice[child + 1], slice[child], centroids, axis) { child += 1; }
        if !tri_gt(slice[child], slice[root], centroids, axis) { return; }
        slice.swap(root, child);
        root = child;
    }
}

fn heapsort_tris(slice: &mut [u32], centroids: &[f32], axis: usize) {
    let n = slice.len();
    if n < 2 { return; }
    let mut start = n / 2;
    while start > 0 { start -= 1; sift_down(slice, start, n, centroids, axis); }
    let mut end = n;
    while end > 1 { end -= 1; slice.swap(0, end); sift_down(slice, 0, end, centroids, axis); }
}

/// `buildStudioPathtraceBvh`와 바이트 단위로 동일한 평탄 SoA SAH BVH를 구축한다.
pub fn build_pathtrace_sah_bvh(
    positions: &[f32],
    indices: &[u32],
    out_node_bounds: &mut [f32],
    out_node_meta: &mut [u32],
    out_tri_index: &mut [u32],
) -> Result<(usize, u32), Scene3dKernelError> {
    let tri_count = indices.len() / 3;
    if tri_count == 0 {
        if out_node_bounds.len() < 6 || out_node_meta.len() < 2 {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        out_node_bounds[..6].fill(0.0);
        out_node_meta[..2].fill(0);
        return Ok((1, 0));
    }
    let max_nodes = tri_count.checked_mul(2).ok_or(Scene3dKernelError::InvalidDimensions)?;
    let req_bounds = max_nodes.checked_mul(6).ok_or(Scene3dKernelError::InvalidDimensions)?;
    let req_meta = max_nodes.checked_mul(2).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if out_node_bounds.len() < req_bounds || out_node_meta.len() < req_meta || out_tri_index.len() < tri_count {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let pos_len = positions.len();
    let mut tri_bounds = vec![0.0_f32; tri_count * 6];
    let mut tri_centroid = vec![0.0_f32; tri_count * 3];
    for t in 0..tri_count {
        let i0 = (indices[t * 3] as usize).checked_mul(3).ok_or(Scene3dKernelError::OutOfBounds)?;
        let i1 = (indices[t * 3 + 1] as usize).checked_mul(3).ok_or(Scene3dKernelError::OutOfBounds)?;
        let i2 = (indices[t * 3 + 2] as usize).checked_mul(3).ok_or(Scene3dKernelError::OutOfBounds)?;
        if i0 + 2 >= pos_len || i1 + 2 >= pos_len || i2 + 2 >= pos_len {
            return Err(Scene3dKernelError::OutOfBounds);
        }
        let tb = &mut tri_bounds[t * 6..t * 6 + 6];
        let tc = &mut tri_centroid[t * 3..t * 3 + 3];
        for a in 0..3 {
            let (v0, v1, v2) = (positions[i0 + a], positions[i1 + a], positions[i2 + a]);
            let lo = v0.min(v1.min(v2));
            let hi = v0.max(v1.max(v2));
            tb[a] = lo;
            tb[a + 3] = hi;
            tc[a] = ((f64::from(lo) + f64::from(hi)) * 0.5) as f32;
        }
        out_tri_index[t] = t as u32;
    }

    let mut node_count = 1usize;
    let mut max_depth = 0u32;
    let mut stack: Vec<(usize, usize, usize, u32)> = Vec::with_capacity(64);
    stack.push((0, 0, tri_count, 0));

    let mut bin_count = [0i32; PATHTRACE_BVH_BINS];
    let mut bin_x0 = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut bin_y0 = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut bin_z0 = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut bin_x1 = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut bin_y1 = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut bin_z1 = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut prefix_area = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut prefix_count = [0i32; PATHTRACE_BVH_BINS];
    let mut suffix_area = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut suffix_count = [0i32; PATHTRACE_BVH_BINS];

    while let Some((node, start, end, depth)) = stack.pop() {
        if depth > max_depth { max_depth = depth; }
        let count = end - start;
        let (mut nx0, mut ny0, mut nz0) = (f64::INFINITY, f64::INFINITY, f64::INFINITY);
        let (mut nx1, mut ny1, mut nz1) = (f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        let (mut cx0, mut cy0, mut cz0) = (f64::INFINITY, f64::INFINITY, f64::INFINITY);
        let (mut cx1, mut cy1, mut cz1) = (f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for &tri in &out_tri_index[start..end] {
            let t = tri as usize;
            let b = &tri_bounds[t * 6..t * 6 + 6];
            let c = &tri_centroid[t * 3..t * 3 + 3];
            let (bx0, by0, bz0) = (f64::from(b[0]), f64::from(b[1]), f64::from(b[2]));
            let (bx1, by1, bz1) = (f64::from(b[3]), f64::from(b[4]), f64::from(b[5]));
            let (tx, ty, tz) = (f64::from(c[0]), f64::from(c[1]), f64::from(c[2]));
            set_min(&mut nx0, bx0); set_min(&mut ny0, by0); set_min(&mut nz0, bz0);
            set_max(&mut nx1, bx1); set_max(&mut ny1, by1); set_max(&mut nz1, bz1);
            set_min(&mut cx0, tx); set_min(&mut cy0, ty); set_min(&mut cz0, tz);
            set_max(&mut cx1, tx); set_max(&mut cy1, ty); set_max(&mut cz1, tz);
        }
        let nb = &mut out_node_bounds[node * 6..node * 6 + 6];
        nb[0] = nx0 as f32; nb[1] = ny0 as f32; nb[2] = nz0 as f32;
        nb[3] = nx1 as f32; nb[4] = ny1 as f32; nb[5] = nz1 as f32;

        if count <= PATHTRACE_BVH_MIN_LEAF || depth >= PATHTRACE_BVH_MAX_DEPTH {
            out_node_meta[node * 2] = start as u32;
            out_node_meta[node * 2 + 1] = count as u32;
            continue;
        }

        let parent_area = surface_area(nx0, ny0, nz0, nx1, ny1, nz1);
        let inv_parent = if parent_area > 0.0 { 1.0 / parent_area } else { 0.0 };
        let leaf_cost = count as f64;
        let (mut best_axis, mut best_bin, mut best_cost) = (-1i32, 0usize, f64::INFINITY);
        let c_mins = [cx0, cy0, cz0];
        let c_maxs = [cx1, cy1, cz1];

        for axis in 0..3 {
            let cm = c_mins[axis];
            let extent = c_maxs[axis] - cm;
            if extent.is_nan() || extent <= 0.0 { continue; }
            let scale = (PATHTRACE_BVH_BINS as f64) / extent;
            bin_count.fill(0);
            bin_x0.fill(f64::INFINITY); bin_y0.fill(f64::INFINITY); bin_z0.fill(f64::INFINITY);
            bin_x1.fill(f64::NEG_INFINITY); bin_y1.fill(f64::NEG_INFINITY); bin_z1.fill(f64::NEG_INFINITY);

            for &tri in &out_tri_index[start..end] {
                let t = tri as usize;
                let bi = bin_of(f64::from(tri_centroid[t * 3 + axis]), cm, scale);
                let b = &tri_bounds[t * 6..t * 6 + 6];
                let (x0, y0, z0) = (f64::from(b[0]), f64::from(b[1]), f64::from(b[2]));
                let (x1, y1, z1) = (f64::from(b[3]), f64::from(b[4]), f64::from(b[5]));
                bin_count[bi] += 1;
                set_min(&mut bin_x0[bi], x0); set_min(&mut bin_y0[bi], y0); set_min(&mut bin_z0[bi], z0);
                set_max(&mut bin_x1[bi], x1); set_max(&mut bin_y1[bi], y1); set_max(&mut bin_z1[bi], z1);
            }

            let (mut ax0, mut ay0, mut az0) = (f64::INFINITY, f64::INFINITY, f64::INFINITY);
            let (mut ax1, mut ay1, mut az1) = (f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
            let mut acc = 0i32;
            for bi in 0..PATHTRACE_BVH_BINS {
                if bin_count[bi] > 0 {
                    set_min(&mut ax0, bin_x0[bi]); set_min(&mut ay0, bin_y0[bi]); set_min(&mut az0, bin_z0[bi]);
                    set_max(&mut ax1, bin_x1[bi]); set_max(&mut ay1, bin_y1[bi]); set_max(&mut az1, bin_z1[bi]);
                    acc += bin_count[bi];
                }
                prefix_count[bi] = acc;
                prefix_area[bi] = if acc > 0 { surface_area(ax0, ay0, az0, ax1, ay1, az1) } else { 0.0 };
            }

            let (mut ax0, mut ay0, mut az0) = (f64::INFINITY, f64::INFINITY, f64::INFINITY);
            let (mut ax1, mut ay1, mut az1) = (f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
            acc = 0;
            for bi in (0..PATHTRACE_BVH_BINS).rev() {
                if bin_count[bi] > 0 {
                    set_min(&mut ax0, bin_x0[bi]); set_min(&mut ay0, bin_y0[bi]); set_min(&mut az0, bin_z0[bi]);
                    set_max(&mut ax1, bin_x1[bi]); set_max(&mut ay1, bin_y1[bi]); set_max(&mut az1, bin_z1[bi]);
                    acc += bin_count[bi];
                }
                suffix_count[bi] = acc;
                suffix_area[bi] = if acc > 0 { surface_area(ax0, ay0, az0, ax1, ay1, az1) } else { 0.0 };
            }

            for bi in 0..(PATHTRACE_BVH_BINS - 1) {
                let (lc, rc) = (prefix_count[bi], suffix_count[bi + 1]);
                if lc == 0 || rc == 0 { continue; }
                let cost = PATHTRACE_BVH_TRAVERSAL_COST
                    + (prefix_area[bi] * f64::from(lc) + suffix_area[bi + 1] * f64::from(rc)) * inv_parent;
                if cost < best_cost { best_cost = cost; best_axis = axis as i32; best_bin = bi; }
            }
        }

        if count <= PATHTRACE_BVH_MAX_LEAF && (best_axis < 0 || best_cost >= leaf_cost) {
            out_node_meta[node * 2] = start as u32;
            out_node_meta[node * 2 + 1] = count as u32;
            continue;
        }

        let mut mid = start;
        if best_axis >= 0 {
            let ax = best_axis as usize;
            let cm = c_mins[ax];
            let scale = (PATHTRACE_BVH_BINS as f64) / (c_maxs[ax] - cm);
            let (mut i, mut j) = (start, end - 1);
            while i <= j {
                let t = out_tri_index[i];
                if bin_of(f64::from(tri_centroid[(t as usize) * 3 + ax]), cm, scale) <= best_bin {
                    i += 1;
                } else {
                    out_tri_index[i] = out_tri_index[j];
                    out_tri_index[j] = t;
                    if j == 0 { break; }
                    j -= 1;
                }
            }
            mid = i;
        }

        if mid <= start || mid >= end {
            let (ex, ey, ez) = (cx1 - cx0, cy1 - cy0, cz1 - cz0);
            let mut axis = usize::from(ey > ex);
            if ez > if axis == 0 { ex } else { ey } { axis = 2; }
            heapsort_tris(&mut out_tri_index[start..end], &tri_centroid, axis);
            mid = start + (count >> 1);
        }

        let left = node_count;
        if left + 1 >= max_nodes { return Err(Scene3dKernelError::OutOfBounds); }
        node_count += 2;
        out_node_meta[node * 2] = left as u32;
        out_node_meta[node * 2 + 1] = 0;
        stack.push((left + 1, mid, end, depth + 1));
        stack.push((left, start, mid, depth + 1));
    }
    Ok((node_count, max_depth))
}
