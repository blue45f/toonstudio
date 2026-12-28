//! 결정적 12-bin Binned-SAH BVH 빌더 (`studio-pathtrace-bvh.ts` 바이트 동등).
//!
//! - `Vec<TriPrecomp>`를 `tri_id`와 함께 제자리 공분할해 순차 L1 스트리밍·바운드 체크 제거를 달성한다.
//! - SIMD128 `f32x4.pmin`/`f32x4.pmax`(`Vec4f`)로 3축 융합 1패스 빈닝 및 분할 중 자식 바운즈를 누적한다.
//! - 명시적 스택으로 재귀를 제거하고, 중앙값 폴백은 힙 정렬(`total_cmp` + 인덱스 타이브레이크).

#![forbid(unsafe_code)]

use alloc::vec::Vec;

use crate::scalar_clamp_sort::heapsort_u32_by;
use crate::simd_math::Vec4f;
use crate::Scene3dKernelError;

pub const PATHTRACE_BVH_BINS: usize = 12;
pub const PATHTRACE_BVH_MIN_LEAF: usize = 2;
pub const PATHTRACE_BVH_MAX_LEAF: usize = 8;
pub const PATHTRACE_BVH_MAX_DEPTH: u32 = 30;
pub const PATHTRACE_BVH_TRAVERSAL_COST: f64 = 1.2;

#[repr(C)]
#[derive(Clone, Copy)]
struct TriPrecomp {
    bmin: Vec4f,
    bmax: Vec4f,
    c: [f32; 3],
    tri_id: u32,
}

#[derive(Clone, Copy)]
struct BinBox {
    bmin: Vec4f,
    bmax: Vec4f,
}

impl BinBox {
    #[inline(always)]
    fn empty() -> Self {
        Self {
            bmin: Vec4f::splat(f32::INFINITY),
            bmax: Vec4f::splat(f32::NEG_INFINITY),
        }
    }
}

#[derive(Clone, Copy)]
struct NodeBounds4 {
    bmin: Vec4f,
    bmax: Vec4f,
    cmin: Vec4f,
    cmax: Vec4f,
}

impl NodeBounds4 {
    #[inline(always)]
    fn empty() -> Self {
        let inf = Vec4f::splat(f32::INFINITY);
        let ninf = Vec4f::splat(f32::NEG_INFINITY);
        Self {
            bmin: inf,
            bmax: ninf,
            cmin: inf,
            cmax: ninf,
        }
    }

    fn add(&mut self, td: &TriPrecomp) {
        let c = Vec4f::new(td.c[0], td.c[1], td.c[2], 0.0);
        self.bmin = self.bmin.pmin(td.bmin);
        self.bmax = self.bmax.pmax(td.bmax);
        self.cmin = self.cmin.pmin(c);
        self.cmax = self.cmax.pmax(c);
    }

    /// 역순 누적 시 `-0.0`/`+0.0` 동점 가능성만 배제해 전방 순회와 100% 비트 동등을 보장한다.
    #[inline(never)]
    fn has_no_zero(self) -> bool {
        let a = self.bmin.to_xyz();
        let b = self.bmax.to_xyz();
        let c = self.cmin.to_xyz();
        let d = self.cmax.to_xyz();
        a[0] != 0.0
            && a[1] != 0.0
            && a[2] != 0.0
            && b[0] != 0.0
            && b[1] != 0.0
            && b[2] != 0.0
            && c[0] != 0.0
            && c[1] != 0.0
            && c[2] != 0.0
            && d[0] != 0.0
            && d[1] != 0.0
            && d[2] != 0.0
    }
}

#[derive(Clone, Copy)]
struct BuildTask {
    node: u32,
    start: u32,
    end: u32,
    depth: u32,
    precomp: NodeBounds4,
}

const BVH_STACK_CAP: usize = 32;

#[inline(never)]
fn scan_sah_bins(
    boxes: &[BinBox; PATHTRACE_BVH_BINS],
    cnts: &[i32; PATHTRACE_BVH_BINS],
    reverse: bool,
    out_area: &mut [f64; PATHTRACE_BVH_BINS],
    out_count: &mut [i32; PATHTRACE_BVH_BINS],
) {
    let empty_bin = BinBox::empty();
    let (mut amin, mut amax, mut acc) = (empty_bin.bmin, empty_bin.bmax, 0i32);
    for step in 0..PATHTRACE_BVH_BINS {
        let bi = if reverse {
            PATHTRACE_BVH_BINS - 1 - step
        } else {
            step
        };
        let c = cnts[bi];
        if c > 0 {
            amin = amin.pmin(boxes[bi].bmin);
            amax = amax.pmax(boxes[bi].bmax);
            acc += c;
        }
        out_count[bi] = acc;
        out_area[bi] = if acc > 0 {
            surface_area(amin.to_xyz(), amax.to_xyz())
        } else {
            0.0
        };
    }
}

#[inline(never)]
fn surface_area(lo: [f32; 3], hi: [f32; 3]) -> f64 {
    let dx = f64::from(hi[0]) - f64::from(lo[0]);
    let dy = f64::from(hi[1]) - f64::from(lo[1]);
    let dz = f64::from(hi[2]) - f64::from(lo[2]);
    if dx < 0.0 || dy < 0.0 || dz < 0.0 {
        0.0
    } else {
        2.0 * (dx * dy + dy * dz + dz * dx)
    }
}

/// `(c - c_min) * scale >= 0`인 비음수 입력에서 `floor`와 `as usize` 절삭은 비트 동등하다.
fn bin_of(c: f64, c_min: f64, scale: f64) -> usize {
    let v = (c - c_min) * scale;
    if v <= 0.0 || v.is_nan() {
        0
    } else if v >= 11.0 {
        11
    } else {
        (v as usize).min(PATHTRACE_BVH_BINS - 1)
    }
}

#[inline(never)]
fn heapsort_tris(slice: &mut [TriPrecomp], axis: usize) {
    let n = slice.len();
    if n < 2 {
        return;
    }
    let mut order = Vec::with_capacity(n);
    for i in 0..n {
        order.push(i as u32);
    }
    heapsort_u32_by(&mut order, &|a, b| {
        let ta = &slice[a as usize];
        let tb = &slice[b as usize];
        ta.c[axis]
            .total_cmp(&tb.c[axis])
            .then_with(|| ta.tri_id.cmp(&tb.tri_id))
    });
    // 순열 사이클 제자리 적용으로 보조 `Vec<TriPrecomp>` 할당·모노모피즘을 완전히 제거한다.
    let mut pos = alloc::vec![0u32; n];
    for (dst, &src) in order.iter().enumerate() {
        pos[src as usize] = dst as u32;
    }
    for i in 0..n {
        while (pos[i] as usize) != i {
            let target = pos[i] as usize;
            slice.swap(i, target);
            pos.swap(i, target);
        }
    }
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
    if tri_count > (i32::MAX as usize) / 2 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let max_nodes = tri_count
        .checked_mul(2)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let req_bounds = max_nodes
        .checked_mul(6)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let req_meta = max_nodes
        .checked_mul(2)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if out_node_bounds.len() < req_bounds
        || out_node_meta.len() < req_meta
        || out_tri_index.len() < tri_count
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let pos_len = positions.len();
    let max_pos_base = pos_len
        .checked_sub(3)
        .ok_or(Scene3dKernelError::OutOfBounds)?;
    let mut tri_data: Vec<TriPrecomp> = Vec::with_capacity(tri_count);
    let mut root_bounds = NodeBounds4::empty();

    for (t, tri) in indices[..tri_count * 3]
        .as_chunks::<3>()
        .0
        .iter()
        .enumerate()
    {
        let i0 = (tri[0] as usize)
            .checked_mul(3)
            .ok_or(Scene3dKernelError::OutOfBounds)?;
        let i1 = (tri[1] as usize)
            .checked_mul(3)
            .ok_or(Scene3dKernelError::OutOfBounds)?;
        let i2 = (tri[2] as usize)
            .checked_mul(3)
            .ok_or(Scene3dKernelError::OutOfBounds)?;
        if i0 > max_pos_base || i1 > max_pos_base || i2 > max_pos_base {
            return Err(Scene3dKernelError::OutOfBounds);
        }
        let (ax, ay, az) = (positions[i0], positions[i0 + 1], positions[i0 + 2]);
        let (bx, by, bz) = (positions[i1], positions[i1 + 1], positions[i1 + 2]);
        let (cx_v, cy_v, cz_v) = (positions[i2], positions[i2 + 1], positions[i2 + 2]);
        let (bx0, by0, bz0) = (
            ax.min(bx.min(cx_v)),
            ay.min(by.min(cy_v)),
            az.min(bz.min(cz_v)),
        );
        let (bx1, by1, bz1) = (
            ax.max(bx.max(cx_v)),
            ay.max(by.max(cy_v)),
            az.max(bz.max(cz_v)),
        );
        let cx = ((f64::from(bx0) + f64::from(bx1)) * 0.5) as f32;
        let cy = ((f64::from(by0) + f64::from(by1)) * 0.5) as f32;
        let cz = ((f64::from(bz0) + f64::from(bz1)) * 0.5) as f32;
        let td = TriPrecomp {
            bmin: Vec4f::new(bx0, by0, bz0, 0.0),
            bmax: Vec4f::new(bx1, by1, bz1, 0.0),
            c: [cx, cy, cz],
            tri_id: t as u32,
        };
        root_bounds.add(&td);
        tri_data.push(td);
    }

    let mut node_count = 1usize;
    let mut max_depth = 0u32;
    // 최대 깊이 30 이진 트리 DFS 스택은 31개를 넘지 않으므로 단일 `[BuildTask; 32]` + 비트마스크로 바운드 체크·`Option` 태그를 1회로 축약한다.
    let mut stack = [BuildTask {
        node: 0,
        start: 0,
        end: 0,
        depth: 0,
        precomp: NodeBounds4::empty(),
    }; BVH_STACK_CAP];
    stack[0] = BuildTask {
        node: 0,
        start: 0,
        end: tri_count as u32,
        depth: 0,
        precomp: root_bounds,
    };
    let mut stack_has_precomp = 1u32;
    let mut stack_len = 1usize;

    let empty_bin = BinBox::empty();
    let mut bin_box = [[empty_bin; PATHTRACE_BVH_BINS]; 3];
    let mut bin_cnt = [[0i32; PATHTRACE_BVH_BINS]; 3];
    let mut prefix_area = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut prefix_count = [0i32; PATHTRACE_BVH_BINS];
    let mut suffix_area = [0.0_f64; PATHTRACE_BVH_BINS];
    let mut suffix_count = [0i32; PATHTRACE_BVH_BINS];

    while stack_len > 0 {
        stack_len -= 1;
        let task = stack[stack_len];
        let node = task.node as usize;
        let start = task.start as usize;
        let end = task.end as usize;
        let depth = task.depth;
        let has_precomp = (stack_has_precomp & (1u32 << stack_len)) != 0;
        if depth > max_depth {
            max_depth = depth;
        }
        let count = end - start;
        let nb4 = if has_precomp {
            task.precomp
        } else {
            let mut b = NodeBounds4::empty();
            for td in &tri_data[start..end] {
                b.add(td);
            }
            b
        };

        let n_lo = nb4.bmin.to_xyz();
        let n_hi = nb4.bmax.to_xyz();
        let nb = &mut out_node_bounds[node * 6..node * 6 + 6];
        nb[0] = n_lo[0];
        nb[1] = n_lo[1];
        nb[2] = n_lo[2];
        nb[3] = n_hi[0];
        nb[4] = n_hi[1];
        nb[5] = n_hi[2];

        if count <= PATHTRACE_BVH_MIN_LEAF || depth >= PATHTRACE_BVH_MAX_DEPTH {
            out_node_meta[node * 2] = start as u32;
            out_node_meta[node * 2 + 1] = count as u32;
            continue;
        }

        let c_lo = nb4.cmin.to_xyz();
        let c_hi = nb4.cmax.to_xyz();
        let (cx0, cy0, cz0) = (f64::from(c_lo[0]), f64::from(c_lo[1]), f64::from(c_lo[2]));
        let (cx1, cy1, cz1) = (f64::from(c_hi[0]), f64::from(c_hi[1]), f64::from(c_hi[2]));

        let parent_area = surface_area(n_lo, n_hi);
        let inv_parent = if parent_area > 0.0 {
            1.0 / parent_area
        } else {
            0.0
        };
        let leaf_cost = count as f64;
        let (mut best_axis, mut best_bin, mut best_cost) = (-1i32, 0usize, f64::INFINITY);
        let c_mins = [cx0, cy0, cz0];
        let (ext_x, ext_y, ext_z) = (cx1 - cx0, cy1 - cy0, cz1 - cz0);
        let (act_x, act_y, act_z) = (
            !ext_x.is_nan() && ext_x > 0.0,
            !ext_y.is_nan() && ext_y > 0.0,
            !ext_z.is_nan() && ext_z > 0.0,
        );
        let scale_x = if act_x {
            (PATHTRACE_BVH_BINS as f64) / ext_x
        } else {
            0.0
        };
        let scale_y = if act_y {
            (PATHTRACE_BVH_BINS as f64) / ext_y
        } else {
            0.0
        };
        let scale_z = if act_z {
            (PATHTRACE_BVH_BINS as f64) / ext_z
        } else {
            0.0
        };

        let active = [act_x, act_y, act_z];
        let scales = [scale_x, scale_y, scale_z];

        if act_x || act_y || act_z {
            for axis in 0..3 {
                if active[axis] {
                    bin_box[axis] = [empty_bin; PATHTRACE_BVH_BINS];
                    bin_cnt[axis] = [0; PATHTRACE_BVH_BINS];
                }
            }
            for td in &tri_data[start..end] {
                let (bmin, bmax) = (td.bmin, td.bmax);
                for axis in 0..3 {
                    if !active[axis] {
                        continue;
                    }
                    let bi = bin_of(f64::from(td.c[axis]), c_mins[axis], scales[axis]);
                    bin_cnt[axis][bi] += 1;
                    bin_box[axis][bi].bmin = bin_box[axis][bi].bmin.pmin(bmin);
                    bin_box[axis][bi].bmax = bin_box[axis][bi].bmax.pmax(bmax);
                }
            }

            for axis in 0..3 {
                if !active[axis] {
                    continue;
                }
                let (boxes, cnts) = (&bin_box[axis], &bin_cnt[axis]);
                scan_sah_bins(boxes, cnts, false, &mut prefix_area, &mut prefix_count);
                scan_sah_bins(boxes, cnts, true, &mut suffix_area, &mut suffix_count);

                for bi in 0..(PATHTRACE_BVH_BINS - 1) {
                    let (lc, rc) = (prefix_count[bi], suffix_count[bi + 1]);
                    if lc == 0 || rc == 0 {
                        continue;
                    }
                    let cost = PATHTRACE_BVH_TRAVERSAL_COST
                        + (prefix_area[bi] * f64::from(lc) + suffix_area[bi + 1] * f64::from(rc))
                            * inv_parent;
                    if cost < best_cost {
                        best_cost = cost;
                        best_axis = axis as i32;
                        best_bin = bi;
                    }
                }
            }
        }

        if count <= PATHTRACE_BVH_MAX_LEAF && (best_axis < 0 || best_cost >= leaf_cost) {
            out_node_meta[node * 2] = start as u32;
            out_node_meta[node * 2 + 1] = count as u32;
            continue;
        }

        let mut mid = start;
        let (mut left_precomp, mut right_precomp) = (None, None);
        if best_axis >= 0 {
            let ax = best_axis as usize;
            let cm = c_mins[ax];
            let scale = scales[ax];
            let mut lb = NodeBounds4::empty();
            let mut rb = NodeBounds4::empty();
            let slice = &mut tri_data[start..end];
            let (mut i, mut j) = (0usize, slice.len() - 1);
            while i <= j {
                let td = slice[i];
                if bin_of(f64::from(td.c[ax]), cm, scale) <= best_bin {
                    lb.add(&td);
                    i += 1;
                } else {
                    rb.add(&td);
                    slice[i] = slice[j];
                    slice[j] = td;
                    if j == 0 {
                        break;
                    }
                    j -= 1;
                }
            }
            mid = start + i;
            if mid > start && mid < end {
                left_precomp = Some(lb);
                if rb.has_no_zero() {
                    right_precomp = Some(rb);
                }
            }
        }

        if mid <= start || mid >= end {
            let mut axis = usize::from(ext_y > ext_x);
            if ext_z > if axis == 0 { ext_x } else { ext_y } {
                axis = 2;
            }
            heapsort_tris(&mut tri_data[start..end], axis);
            mid = start + (count >> 1);
        }

        let left = node_count;
        if left + 1 >= max_nodes {
            return Err(Scene3dKernelError::OutOfBounds);
        }
        node_count += 2;
        out_node_meta[node * 2] = left as u32;
        out_node_meta[node * 2 + 1] = 0;
        let next_depth = depth + 1;
        let r_slot = stack_len;
        let (r_precomp, r_has) = match right_precomp {
            Some(rb) => (rb, true),
            None => (NodeBounds4::empty(), false),
        };
        stack[r_slot] = BuildTask {
            node: (left + 1) as u32,
            start: mid as u32,
            end: end as u32,
            depth: next_depth,
            precomp: r_precomp,
        };
        if r_has {
            stack_has_precomp |= 1u32 << r_slot;
        } else {
            stack_has_precomp &= !(1u32 << r_slot);
        }
        let l_slot = r_slot + 1;
        let (l_precomp, l_has) = match left_precomp {
            Some(lb) => (lb, true),
            None => (NodeBounds4::empty(), false),
        };
        stack[l_slot] = BuildTask {
            node: left as u32,
            start: start as u32,
            end: mid as u32,
            depth: next_depth,
            precomp: l_precomp,
        };
        if l_has {
            stack_has_precomp |= 1u32 << l_slot;
        } else {
            stack_has_precomp &= !(1u32 << l_slot);
        }
        stack_len = l_slot + 1;
    }

    for i in 0..tri_count {
        out_tri_index[i] = tri_data[i].tri_id;
    }
    Ok((node_count, max_depth))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_wasm32_wrapping_vertex_index_without_panic() {
        let positions = [0.0_f32; 9];
        let indices = [0x5555_5555_u32, 0, 0];
        let mut node_bounds = [0.0_f32; 12];
        let mut node_meta = [0_u32; 4];
        let mut tri_index = [0_u32; 1];
        assert_eq!(
            build_pathtrace_sah_bvh(
                &positions,
                &indices,
                &mut node_bounds,
                &mut node_meta,
                &mut tri_index
            ),
            Err(Scene3dKernelError::OutOfBounds)
        );
    }
}
