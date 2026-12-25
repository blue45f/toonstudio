//! VRM 의상 컨폼용 3D 공간 해시 격자와 최근접 질의 누적기.

#![forbid(unsafe_code)]

use alloc::vec::Vec;
use core::ops::Range;

use crate::scalar_clamp_sort::copy_slice_prefix;
use crate::vrm_garment_conform::{
    CELL_COORD_LIMIT, CELL_MARGIN_RATIO, CELL_PRUNE_EPS_RATIO, MAX_HASH_BUCKETS, MIN_HASH_BUCKETS,
    NEIGHBOR_OFFSETS_27, TRIM_NORMAL_DOT_EPS,
};
use crate::{exp_f64, floor_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{
    f32x4, f32x4_add, f32x4_le, f32x4_mul, f32x4_splat, f32x4_sub, i32x4_bitmask,
};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{
    f32x4, f32x4_add, f32x4_le, f32x4_mul, f32x4_splat, f32x4_sub, i32x4_bitmask,
};

#[derive(Clone, Copy)]
pub(crate) struct QueryPoint {
    pub(crate) f: [f32; 3],
    pub(crate) d: [f64; 3],
}

impl QueryPoint {
    #[inline]
    pub(crate) fn from_f32(x: f32, y: f32, z: f32) -> Option<Self> {
        let d = [f64::from(x), f64::from(y), f64::from(z)];
        (d[0].is_finite() && d[1].is_finite() && d[2].is_finite())
            .then_some(Self { f: [x, y, z], d })
    }
}

pub(crate) struct PointSoa {
    /// 연속 SoA 패킹: `[x_0..x_{n-1}, y_0..y_{n-1}, z_0..z_{n-1}]` (단일 `Vec<f32>`로 drop glue 축소).
    coords: Vec<f32>,
    idx: Vec<u32>,
}

impl PointSoa {
    #[inline(never)]
    pub(crate) fn try_zeroed(len: usize) -> Result<Self, Scene3dKernelError> {
        let coords_len = len
            .checked_mul(3)
            .ok_or(Scene3dKernelError::AllocationFailed)?;
        Ok(Self {
            coords: try_vec_f32(coords_len)?,
            idx: try_vec_u32(len)?,
        })
    }

    #[inline]
    pub(crate) fn planes(&self) -> (&[f32], &[f32], &[f32]) {
        let n = self.idx.len();
        (
            &self.coords[..n],
            &self.coords[n..2 * n],
            &self.coords[2 * n..3 * n],
        )
    }
}

pub(crate) struct OverflowAoS {
    /// `[x, y, z, ...]` (거의 항상 비어 있는 극단 좌표 오버플로 전용).
    xyz: Vec<f32>,
    idx: Vec<u32>,
}

impl OverflowAoS {
    pub(crate) fn empty() -> Self {
        Self {
            xyz: Vec::new(),
            idx: Vec::new(),
        }
    }

    #[inline(never)]
    pub(crate) fn try_push(&mut self, p: [f32; 3], idx: u32) -> Result<(), Scene3dKernelError> {
        self.xyz
            .try_reserve(3)
            .map_err(|_| Scene3dKernelError::AllocationFailed)?;
        self.idx
            .try_reserve(1)
            .map_err(|_| Scene3dKernelError::AllocationFailed)?;
        self.xyz.extend_from_slice(&p);
        self.idx.push(idx);
        Ok(())
    }
}

pub(crate) struct NearestAcc {
    best_d_sq: f64,
    best_b: u32,
    thresh_f32: f32,
}

impl NearestAcc {
    #[inline]
    pub(crate) fn update(&mut self, q: QueryPoint, x: f32, y: f32, z: f32, b: u32) {
        let (dx, dy, dz) = (
            q.d[0] - f64::from(x),
            q.d[1] - f64::from(y),
            q.d[2] - f64::from(z),
        );
        let d_sq = dx * dx + dy * dy + dz * dz;
        if d_sq < self.best_d_sq
            || (self.best_b != u32::MAX && d_sq == self.best_d_sq && b < self.best_b)
        {
            self.best_d_sq = d_sq;
            self.best_b = b;
            self.thresh_f32 = dist_sq_f32_upper_bound(d_sq);
        }
    }
}

#[inline]
pub(crate) fn clamp_finite_f64(value: f64, min: f64, max: f64) -> f64 {
    if !value.is_finite() || value < min {
        min
    } else if value > max {
        max
    } else {
        value
    }
}

/// 비양수 지수 `exp(x)` (`x <= 0`) — 공통 `crate::exp_f64`로 단일화.
#[inline]
pub(crate) fn exp_nonpos_f64(x: f64) -> f64 {
    if !x.is_finite() || x <= -708.0 {
        0.0
    } else if x >= 0.0 {
        1.0
    } else {
        exp_f64(x)
    }
}

#[inline]
pub(crate) fn gaussian_weight_f64(value: f64, center: f64, sigma: f64) -> f64 {
    let d = (value - center) / sigma;
    exp_nonpos_f64(-0.5 * d * d)
}

#[inline]
pub(crate) fn hash_cell(ix: i32, iy: i32, iz: i32) -> usize {
    let h = (ix as u32).wrapping_mul(73_856_093)
        ^ (iy as u32).wrapping_mul(19_349_663)
        ^ (iz as u32).wrapping_mul(83_492_791);
    let h = (h ^ (h >> 16)).wrapping_mul(0x045d_9f3b);
    (h ^ (h >> 16)) as usize
}

#[inline(never)]
pub(crate) fn try_vec_u32(len: usize) -> Result<Vec<u32>, Scene3dKernelError> {
    let mut v = Vec::new();
    v.try_reserve_exact(len)
        .map_err(|_| Scene3dKernelError::AllocationFailed)?;
    v.resize(len, 0);
    Ok(v)
}

#[inline(never)]
pub(crate) fn try_vec_f32(len: usize) -> Result<Vec<f32>, Scene3dKernelError> {
    let mut v = Vec::new();
    v.try_reserve_exact(len)
        .map_err(|_| Scene3dKernelError::AllocationFailed)?;
    v.resize(len, 0.0);
    Ok(v)
}

#[inline]
pub(crate) fn dist_sq_f32_upper_bound(best_d_sq: f64) -> f32 {
    if !best_d_sq.is_finite() || best_d_sq >= 1e34 {
        f32::INFINITY
    } else {
        (best_d_sq * 1.0001 + 1e-12) as f32
    }
}

/// 4개 정점과 쿼리 점 간 거리 제곱 `<= thresh` 판정 비트마스크(WASM SIMD128 `f32x4` + 스칼라 폴백).
#[inline(always)]
pub(crate) fn dist_sq_le_mask_4(
    q: [f32; 3],
    thresh: f32,
    x: [f32; 4],
    y: [f32; 4],
    z: [f32; 4],
) -> u8 {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let dx = f32x4_sub(f32x4(x[0], x[1], x[2], x[3]), f32x4_splat(q[0]));
        let dy = f32x4_sub(f32x4(y[0], y[1], y[2], y[3]), f32x4_splat(q[1]));
        let dz = f32x4_sub(f32x4(z[0], z[1], z[2], z[3]), f32x4_splat(q[2]));
        let d2 = f32x4_add(
            f32x4_add(f32x4_mul(dx, dx), f32x4_mul(dy, dy)),
            f32x4_mul(dz, dz),
        );
        i32x4_bitmask(f32x4_le(d2, f32x4_splat(thresh)))
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let mut mask = 0u8;
        for lane in 0..4 {
            let (dx, dy, dz) = (x[lane] - q[0], y[lane] - q[1], z[lane] - q[2]);
            if dx * dx + dy * dy + dz * dz <= thresh {
                mask |= 1u8 << lane;
            }
        }
        mask
    }
}

/// 고정 용량 2의 거듭제곱 버킷 해시 CSR 3D 균일 격자 (SoA 좌표 저장).
pub(crate) struct SpatialHashGrid {
    cell_size: f64,
    inv_cell_size: f64,
    prune_margin: f64,
    bucket_mask: usize,
    offsets: Vec<u32>,
    cells: PointSoa,
    overflow: OverflowAoS,
}

impl SpatialHashGrid {
    #[inline(never)]
    pub(crate) fn build(
        positions: &[f32],
        search_radius_m: f64,
    ) -> Result<Self, Scene3dKernelError> {
        let vert_count = positions.len() / 3;
        let cell_size = search_radius_m * CELL_MARGIN_RATIO;
        let inv_cell_size = if cell_size.is_finite() && cell_size > 0.0 {
            let inv = 1.0 / cell_size;
            if inv.is_finite() {
                inv
            } else {
                0.0
            }
        } else {
            0.0
        };
        let prune_margin = if cell_size.is_finite() {
            cell_size * CELL_PRUNE_EPS_RATIO
        } else {
            0.0
        };
        let table_size = vert_count
            .saturating_mul(2)
            .clamp(MIN_HASH_BUCKETS, MAX_HASH_BUCKETS)
            .next_power_of_two()
            .min(MAX_HASH_BUCKETS);
        let bucket_mask = table_size - 1;

        let mut counts = try_vec_u32(table_size)?;
        let mut overflow = OverflowAoS::empty();
        let mut grid_count = 0usize;
        for v in 0..vert_count {
            let v3 = v * 3;
            let Some(pt) =
                QueryPoint::from_f32(positions[v3], positions[v3 + 1], positions[v3 + 2])
            else {
                continue;
            };
            if let Some((ix, iy, iz)) = Self::coord_to_cell(pt.d, inv_cell_size) {
                counts[hash_cell(ix, iy, iz) & bucket_mask] += 1;
                grid_count += 1;
            } else {
                overflow.try_push(pt.f, v as u32)?;
            }
        }
        let mut offsets = try_vec_u32(table_size + 1)?;
        let mut running = 0u32;
        for i in 0..table_size {
            offsets[i] = running;
            running += counts[i];
        }
        offsets[table_size] = running;

        let mut cursor = try_vec_u32(table_size)?;
        copy_slice_prefix(&mut cursor, &offsets);
        let mut cells = PointSoa::try_zeroed(grid_count)?;
        for v in 0..vert_count {
            let v3 = v * 3;
            let Some(pt) =
                QueryPoint::from_f32(positions[v3], positions[v3 + 1], positions[v3 + 2])
            else {
                continue;
            };
            if let Some((ix, iy, iz)) = Self::coord_to_cell(pt.d, inv_cell_size) {
                let b = hash_cell(ix, iy, iz) & bucket_mask;
                let dst = cursor[b] as usize;
                cursor[b] += 1;
                cells.coords[dst] = pt.f[0];
                cells.coords[grid_count + dst] = pt.f[1];
                cells.coords[grid_count * 2 + dst] = pt.f[2];
                cells.idx[dst] = v as u32;
            }
        }
        Ok(Self {
            cell_size,
            inv_cell_size,
            prune_margin,
            bucket_mask,
            offsets,
            cells,
            overflow,
        })
    }

    #[inline]
    pub(crate) fn coord_to_cell(p: [f64; 3], inv_cell_size: f64) -> Option<(i32, i32, i32)> {
        if inv_cell_size == 0.0 {
            return Some((0, 0, 0));
        }
        let (sx, sy, sz) = (
            p[0] * inv_cell_size,
            p[1] * inv_cell_size,
            p[2] * inv_cell_size,
        );
        if sx.is_finite()
            && sy.is_finite()
            && sz.is_finite()
            && sx.abs() < CELL_COORD_LIMIT
            && sy.abs() < CELL_COORD_LIMIT
            && sz.abs() < CELL_COORD_LIMIT
        {
            Some((
                floor_f64(sx) as i32,
                floor_f64(sy) as i32,
                floor_f64(sz) as i32,
            ))
        } else {
            None
        }
    }

    #[inline]
    pub(crate) fn cell_min_dist_sq(
        &self,
        p: [f64; 3],
        c: (i32, i32, i32),
        o: (i32, i32, i32),
    ) -> f64 {
        if self.inv_cell_size == 0.0 {
            return 0.0;
        }
        let axis = |q: f64, ci: i32, oi: i32| -> f64 {
            if oi == 0 {
                return 0.0;
            }
            let raw = if oi < 0 {
                q - f64::from(ci) * self.cell_size
            } else {
                f64::from(ci + 1) * self.cell_size - q
            };
            (raw - self.prune_margin).max(0.0)
        };
        let (dx, dy, dz) = (
            axis(p[0], c.0, o.0),
            axis(p[1], c.1, o.1),
            axis(p[2], c.2, o.2),
        );
        dx * dx + dy * dy + dz * dz
    }

    /// 27개 이웃 셀(중심 우선 + 거리 하한 가지치기 + 버킷 중복 방문 방지)을 순회한다.
    /// `visit`이 `true`를 반환하면 즉시 조기 종료한다.
    #[inline(never)]
    #[allow(clippy::type_complexity)]
    pub(crate) fn visit_grid_cells(
        &self,
        q: QueryPoint,
        visit: &mut dyn FnMut(&PointSoa, Range<usize>) -> (bool, f64),
        initial_limit_d_sq: f64,
    ) -> bool {
        let mut limit_d_sq = initial_limit_d_sq;
        if let Some(c) = Self::coord_to_cell(q.d, self.inv_cell_size) {
            let (mut visited, mut visited_len) = ([0u32; 27], 0usize);
            for &o in &NEIGHBOR_OFFSETS_27 {
                if (o.0 != 0 || o.1 != 0 || o.2 != 0)
                    && self.cell_min_dist_sq(q.d, c, o) > limit_d_sq
                {
                    continue;
                }
                let bucket = (hash_cell(c.0 + o.0, c.1 + o.1, c.2 + o.2) & self.bucket_mask) as u32;
                let (start, end) = (
                    self.offsets[bucket as usize] as usize,
                    self.offsets[bucket as usize + 1] as usize,
                );
                if start == end {
                    continue;
                }
                let mut seen = false;
                for &vb in &visited[..visited_len] {
                    if vb == bucket {
                        seen = true;
                        break;
                    }
                }
                if seen {
                    continue;
                }
                visited[visited_len] = bucket;
                visited_len += 1;
                let (stop, next_limit) = visit(&self.cells, start..end);
                if stop {
                    return true;
                }
                limit_d_sq = next_limit;
            }
        } else {
            let (stop, _) = visit(&self.cells, 0..self.cells.idx.len());
            if stop {
                return true;
            }
        }
        false
    }

    #[inline(never)]
    #[allow(clippy::type_complexity)]
    pub(crate) fn scan_within_f32(
        soa: &PointSoa,
        range: Range<usize>,
        q: QueryPoint,
        thresh_f32: &mut f32,
        hit: &mut dyn FnMut(usize, f32, f32, f32, u32, &mut f32) -> bool,
    ) -> bool {
        let (ax, ay, az) = soa.planes();
        let (xs, ys, zs, idxs) = (
            &ax[range.clone()],
            &ay[range.clone()],
            &az[range.clone()],
            &soa.idx[range],
        );
        let ((xc, xr), (yc, yr), (zc, zr)) = (
            xs.as_chunks::<4>(),
            ys.as_chunks::<4>(),
            zs.as_chunks::<4>(),
        );
        for ci in 0..xc.len() {
            let mut mask = dist_sq_le_mask_4(q.f, *thresh_f32, xc[ci], yc[ci], zc[ci]);
            while mask != 0 {
                let lane = mask.trailing_zeros() as usize;
                mask &= mask - 1;
                let k = ci * 4 + lane;
                if hit(k, xs[k], ys[k], zs[k], idxs[k], thresh_f32) {
                    return true;
                }
            }
        }
        let rem_base = xc.len() * 4;
        for r in 0..xr.len() {
            let (dx32, dy32, dz32) = (xr[r] - q.f[0], yr[r] - q.f[1], zr[r] - q.f[2]);
            if dx32 * dx32 + dy32 * dy32 + dz32 * dz32 <= *thresh_f32 {
                let k = rem_base + r;
                if hit(k, xr[r], yr[r], zr[r], idxs[k], thresh_f32) {
                    return true;
                }
            }
        }
        false
    }

    pub(crate) fn find_nearest_strict(&self, q: QueryPoint, max_radius_sq: f64) -> Option<usize> {
        let mut acc = NearestAcc {
            best_d_sq: max_radius_sq,
            best_b: u32::MAX,
            thresh_f32: dist_sq_f32_upper_bound(max_radius_sq),
        };
        self.visit_grid_cells(
            q,
            &mut |soa, range| {
                let mut thresh = acc.thresh_f32;
                Self::scan_within_f32(soa, range, q, &mut thresh, &mut |_, x, y, z, b, t| {
                    acc.update(q, x, y, z, b);
                    *t = acc.thresh_f32;
                    false
                });
                (false, acc.best_d_sq)
            },
            max_radius_sq,
        );
        for i in 0..self.overflow.idx.len() {
            let p3 = i * 3;
            acc.update(
                q,
                self.overflow.xyz[p3],
                self.overflow.xyz[p3 + 1],
                self.overflow.xyz[p3 + 2],
                self.overflow.idx[i],
            );
        }
        (acc.best_b != u32::MAX).then_some(acc.best_b as usize)
    }

    pub(crate) fn is_covered(
        &self,
        q: QueryPoint,
        n: [f64; 3],
        radius_sq: f64,
        thresh_f32: f32,
    ) -> bool {
        let check = |x: f32, y: f32, z: f32| {
            let (dx, dy, dz) = (
                f64::from(x) - q.d[0],
                f64::from(y) - q.d[1],
                f64::from(z) - q.d[2],
            );
            dx * dx + dy * dy + dz * dz <= radius_sq
                && dx * n[0] + dy * n[1] + dz * n[2] >= TRIM_NORMAL_DOT_EPS
        };
        if self.visit_grid_cells(
            q,
            &mut |soa, range| {
                let mut thresh = thresh_f32;
                let hit =
                    Self::scan_within_f32(soa, range, q, &mut thresh, &mut |_, x, y, z, _, _| {
                        check(x, y, z)
                    });
                (hit, radius_sq)
            },
            radius_sq,
        ) {
            return true;
        }
        for i in 0..self.overflow.idx.len() {
            let p3 = i * 3;
            if check(
                self.overflow.xyz[p3],
                self.overflow.xyz[p3 + 1],
                self.overflow.xyz[p3 + 2],
            ) {
                return true;
            }
        }
        false
    }
}
