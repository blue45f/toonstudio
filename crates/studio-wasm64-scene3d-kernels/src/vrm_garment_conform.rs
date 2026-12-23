//! VRM 3D 의상 버텍스 체형 컨폼, 피부 관통 밀어내기(Pushout) 및 언더메시 트리밍 마스크 커널.
//!
//! - 순수 안전 `#![forbid(unsafe_code)]`, `#![no_std] + alloc`, 외부 크레이트 의존성 0개.
//! - 고정 용량 2의 거듭제곱 버킷-해시 CSR 3D 공간 격자(SoA 좌표 레이아웃) + WASM SIMD128 `f32x4`
//!   1차 거리 필터링 + `f64` 2차 정밀 검증으로 극단·퇴화 좌표에서도 OOM/패닉 없이
//!   JS 브루트포스 정본과 100% 동등한 결과를 산출한다.

#![forbid(unsafe_code)]

use alloc::vec::Vec;
use core::ops::Range;

use crate::scalar_clamp_sort::clamp_i32;
use crate::{floor_f64, round_js_f64, sqrt_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f32x4, f32x4_add, f32x4_le, f32x4_mul, f32x4_splat, f32x4_sub, i32x4_bitmask};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f32x4, f32x4_add, f32x4_le, f32x4_mul, f32x4_splat, f32x4_sub, i32x4_bitmask};

const MM_TO_M: f64 = 0.001;
const MIN_CLEARANCE_M: f64 = 0.0005;
const MIN_PUSHOUT_RADIUS_M: f64 = 0.01;
const MIN_TRIM_RADIUS_M: f64 = 0.005;
const TRIM_NORMAL_DOT_EPS: f64 = -0.005;
const REMAINING_PENETRATION_EPS_M: f64 = 1e-4;
const MIN_NORMAL_LEN: f64 = 1e-8;
const CELL_COORD_LIMIT: f64 = 1_073_741_824.0; // 2^30: i32 ±1 안전 및 f64 반올림 여유 확보
const CELL_MARGIN_RATIO: f64 = 1.0001;
const CELL_PRUNE_EPS_RATIO: f64 = 1e-5;
const MIN_HASH_BUCKETS: usize = 64;
const MAX_HASH_BUCKETS: usize = 65_536;

/// 중심 셀 우선(맨해튼 거리 0 -> 1 -> 2 -> 3) 27개 이웃 셀 오프셋.
const NEIGHBOR_OFFSETS_27: [(i32, i32, i32); 27] = [
    (0, 0, 0),
    (-1, 0, 0), (1, 0, 0), (0, -1, 0), (0, 1, 0), (0, 0, -1), (0, 0, 1),
    (-1, -1, 0), (-1, 1, 0), (1, -1, 0), (1, 1, 0),
    (-1, 0, -1), (-1, 0, 1), (1, 0, -1), (1, 0, 1),
    (0, -1, -1), (0, -1, 1), (0, 1, -1), (0, 1, 1),
    (-1, -1, -1), (-1, -1, 1), (-1, 1, -1), (-1, 1, 1),
    (1, -1, -1), (1, -1, 1), (1, 1, -1), (1, 1, 1),
];

/// 타깃 캐릭터 4구간 체형 비율 및 기준 신장 파라미터.
#[derive(Debug, Clone, Copy)]
pub struct VrmBodyZoneFitProfile {
    pub height_scale: f64,
    pub shoulder_width_scale: f64,
    pub chest_depth_scale: f64,
    pub waist_width_scale: f64,
    pub hip_width_scale: f64,
    pub reference_height_m: f64,
}

/// 피부 관통 밀어내기 실행 옵션.
#[derive(Debug, Clone, Copy)]
pub struct VrmGarmentPushoutOptions {
    pub min_clearance_mm: f64,
    pub pushout_iterations: u32,
    pub collision_search_radius_m: f64,
}

/// 피부 관통 밀어내기 결과 요약.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VrmGarmentPushoutSummary {
    pub initial_penetration_count: u32,
    pub remaining_penetration_count: u32,
    pub max_pushout_mm: f64,
}

#[derive(Clone, Copy)]
struct QueryPoint {
    f: [f32; 3],
    d: [f64; 3],
}

impl QueryPoint {
    #[inline]
    fn from_f32(x: f32, y: f32, z: f32) -> Option<Self> {
        let d = [f64::from(x), f64::from(y), f64::from(z)];
        (d[0].is_finite() && d[1].is_finite() && d[2].is_finite()).then_some(Self { f: [x, y, z], d })
    }
}

struct PointSoa {
    x: Vec<f32>,
    y: Vec<f32>,
    z: Vec<f32>,
    idx: Vec<u32>,
}

impl PointSoa {
    fn try_zeroed(len: usize) -> Result<Self, Scene3dKernelError> {
        Ok(Self {
            x: try_vec_zeroed(len, 0.0)?,
            y: try_vec_zeroed(len, 0.0)?,
            z: try_vec_zeroed(len, 0.0)?,
            idx: try_vec_zeroed(len, 0)?,
        })
    }

    fn empty() -> Self {
        Self { x: Vec::new(), y: Vec::new(), z: Vec::new(), idx: Vec::new() }
    }

    #[inline]
    fn try_push(&mut self, p: [f32; 3], idx: u32) -> Result<(), Scene3dKernelError> {
        self.x.try_reserve(1).map_err(|_| Scene3dKernelError::AllocationFailed)?;
        self.y.try_reserve(1).map_err(|_| Scene3dKernelError::AllocationFailed)?;
        self.z.try_reserve(1).map_err(|_| Scene3dKernelError::AllocationFailed)?;
        self.idx.try_reserve(1).map_err(|_| Scene3dKernelError::AllocationFailed)?;
        self.x.push(p[0]); self.y.push(p[1]); self.z.push(p[2]); self.idx.push(idx);
        Ok(())
    }
}

struct NearestAcc {
    best_d_sq: f64,
    best_b: u32,
    thresh_f32: f32,
}

impl NearestAcc {
    #[inline]
    fn update(&mut self, q: QueryPoint, x: f32, y: f32, z: f32, b: u32) {
        let (dx, dy, dz) = (q.d[0] - f64::from(x), q.d[1] - f64::from(y), q.d[2] - f64::from(z));
        let d_sq = dx * dx + dy * dy + dz * dz;
        if d_sq < self.best_d_sq || (self.best_b != u32::MAX && d_sq == self.best_d_sq && b < self.best_b) {
            self.best_d_sq = d_sq;
            self.best_b = b;
            self.thresh_f32 = dist_sq_f32_upper_bound(d_sq);
        }
    }
}

#[inline]
fn clamp_finite_f64(value: f64, min: f64, max: f64) -> f64 {
    if !value.is_finite() || value < min { min } else if value > max { max } else { value }
}

/// Cody-Waite 범위 축소 + 12차 테일러 다항식 기반 `exp(x)` (`x <= 0`, 상대 오차 `< 1e-14`).
#[inline]
pub(crate) fn exp_nonpos_f64(x: f64) -> f64 {
    const INV_LN2: f64 = core::f64::consts::LOG2_E;
    const LN2_HI: f64 = f64::from_bits(0x3fe6_2e42_fee0_0000);
    const LN2_LO: f64 = 1.908_214_929_270_587_7e-10;
    if !x.is_finite() || x <= -708.0 { return 0.0; }
    if x >= 0.0 { return 1.0; }
    let k = round_js_f64(x * INV_LN2) as i32;
    let kf = f64::from(k);
    let r = (x - kf * LN2_HI) - kf * LN2_LO;
    let p = 1.0
        + r * (1.0 + r * (0.5 + r * (1.0 / 6.0 + r * (1.0 / 24.0
            + r * (1.0 / 120.0 + r * (1.0 / 720.0 + r * (1.0 / 5_040.0
                + r * (1.0 / 40_320.0 + r * (1.0 / 362_880.0
                    + r * (1.0 / 3_628_800.0 + r * (1.0 / 39_916_800.0
                        + r * (1.0 / 479_001_600.0))))))))))));
    p * f64::from_bits((clamp_i32(k + 1023, 1, 2046) as u64) << 52)
}

#[inline]
fn gaussian_weight_f64(value: f64, center: f64, sigma: f64) -> f64 {
    let d = (value - center) / sigma;
    exp_nonpos_f64(-0.5 * d * d)
}

#[inline]
fn hash_cell(ix: i32, iy: i32, iz: i32) -> usize {
    let h = (ix as u32).wrapping_mul(73_856_093)
        ^ (iy as u32).wrapping_mul(19_349_663)
        ^ (iz as u32).wrapping_mul(83_492_791);
    let h = (h ^ (h >> 16)).wrapping_mul(0x045d_9f3b);
    (h ^ (h >> 16)) as usize
}

#[inline]
fn try_vec_zeroed<T: Copy>(len: usize, zero: T) -> Result<Vec<T>, Scene3dKernelError> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| Scene3dKernelError::AllocationFailed)?;
    v.resize(len, zero);
    Ok(v)
}

#[inline]
fn dist_sq_f32_upper_bound(best_d_sq: f64) -> f32 {
    if !best_d_sq.is_finite() || best_d_sq >= 1e34 { f32::INFINITY } else { (best_d_sq * 1.0001 + 1e-12) as f32 }
}

/// 4개 정점과 쿼리 점 간 거리 제곱 `<= thresh` 판정 비트마스크(WASM SIMD128 `f32x4` + 스칼라 폴백).
#[inline(always)]
fn dist_sq_le_mask_4(q: [f32; 3], thresh: f32, x: [f32; 4], y: [f32; 4], z: [f32; 4]) -> u8 {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let dx = f32x4_sub(f32x4(x[0], x[1], x[2], x[3]), f32x4_splat(q[0]));
        let dy = f32x4_sub(f32x4(y[0], y[1], y[2], y[3]), f32x4_splat(q[1]));
        let dz = f32x4_sub(f32x4(z[0], z[1], z[2], z[3]), f32x4_splat(q[2]));
        let d2 = f32x4_add(f32x4_add(f32x4_mul(dx, dx), f32x4_mul(dy, dy)), f32x4_mul(dz, dz));
        i32x4_bitmask(f32x4_le(d2, f32x4_splat(thresh)))
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        let mut mask = 0u8;
        for lane in 0..4 {
            let (dx, dy, dz) = (x[lane] - q[0], y[lane] - q[1], z[lane] - q[2]);
            if dx * dx + dy * dy + dz * dz <= thresh { mask |= 1u8 << lane; }
        }
        mask
    }
}

/// 고정 용량 2의 거듭제곱 버킷 해시 CSR 3D 균일 격자 (SoA 좌표 저장).
struct SpatialHashGrid {
    cell_size: f64,
    inv_cell_size: f64,
    prune_margin: f64,
    bucket_mask: usize,
    offsets: Vec<u32>,
    cells: PointSoa,
    overflow: PointSoa,
}

impl SpatialHashGrid {
    fn build(positions: &[f32], search_radius_m: f64) -> Result<Self, Scene3dKernelError> {
        let vert_count = positions.len() / 3;
        let cell_size = search_radius_m * CELL_MARGIN_RATIO;
        let inv_cell_size = if cell_size.is_finite() && cell_size > 0.0 {
            let inv = 1.0 / cell_size;
            if inv.is_finite() { inv } else { 0.0 }
        } else { 0.0 };
        let prune_margin = if cell_size.is_finite() { cell_size * CELL_PRUNE_EPS_RATIO } else { 0.0 };
        let table_size = vert_count.saturating_mul(2).clamp(MIN_HASH_BUCKETS, MAX_HASH_BUCKETS).next_power_of_two().min(MAX_HASH_BUCKETS);
        let bucket_mask = table_size - 1;

        let mut counts = try_vec_zeroed::<u32>(table_size, 0)?;
        let mut overflow = PointSoa::empty();
        let mut grid_count = 0usize;
        for v in 0..vert_count {
            let v3 = v * 3;
            let Some(pt) = QueryPoint::from_f32(positions[v3], positions[v3 + 1], positions[v3 + 2]) else { continue };
            if let Some((ix, iy, iz)) = Self::coord_to_cell(pt.d, inv_cell_size) {
                counts[hash_cell(ix, iy, iz) & bucket_mask] += 1;
                grid_count += 1;
            } else {
                overflow.try_push(pt.f, v as u32)?;
            }
        }
        let mut offsets = try_vec_zeroed::<u32>(table_size + 1, 0)?;
        let mut running = 0u32;
        for i in 0..table_size { offsets[i] = running; running += counts[i]; }
        offsets[table_size] = running;

        let mut cursor = try_vec_zeroed::<u32>(table_size, 0)?;
        cursor.copy_from_slice(&offsets[..table_size]);
        let mut cells = PointSoa::try_zeroed(grid_count)?;
        for v in 0..vert_count {
            let v3 = v * 3;
            let Some(pt) = QueryPoint::from_f32(positions[v3], positions[v3 + 1], positions[v3 + 2]) else { continue };
            if let Some((ix, iy, iz)) = Self::coord_to_cell(pt.d, inv_cell_size) {
                let b = hash_cell(ix, iy, iz) & bucket_mask;
                let dst = cursor[b] as usize;
                cursor[b] += 1;
                cells.x[dst] = pt.f[0]; cells.y[dst] = pt.f[1]; cells.z[dst] = pt.f[2]; cells.idx[dst] = v as u32;
            }
        }
        Ok(Self { cell_size, inv_cell_size, prune_margin, bucket_mask, offsets, cells, overflow })
    }

    #[inline]
    fn coord_to_cell(p: [f64; 3], inv_cell_size: f64) -> Option<(i32, i32, i32)> {
        if inv_cell_size == 0.0 { return Some((0, 0, 0)); }
        let (sx, sy, sz) = (p[0] * inv_cell_size, p[1] * inv_cell_size, p[2] * inv_cell_size);
        if sx.is_finite() && sy.is_finite() && sz.is_finite()
            && sx.abs() < CELL_COORD_LIMIT && sy.abs() < CELL_COORD_LIMIT && sz.abs() < CELL_COORD_LIMIT
        {
            Some((floor_f64(sx) as i32, floor_f64(sy) as i32, floor_f64(sz) as i32))
        } else {
            None
        }
    }

    #[inline]
    fn cell_min_dist_sq(&self, p: [f64; 3], c: (i32, i32, i32), o: (i32, i32, i32)) -> f64 {
        if self.inv_cell_size == 0.0 { return 0.0; }
        let axis = |q: f64, ci: i32, oi: i32| -> f64 {
            if oi == 0 { return 0.0; }
            let raw = if oi < 0 { q - f64::from(ci) * self.cell_size } else { f64::from(ci + 1) * self.cell_size - q };
            (raw - self.prune_margin).max(0.0)
        };
        let (dx, dy, dz) = (axis(p[0], c.0, o.0), axis(p[1], c.1, o.1), axis(p[2], c.2, o.2));
        dx * dx + dy * dy + dz * dz
    }

    /// 27개 이웃 셀(중심 우선 + 거리 하한 가지치기 + 버킷 중복 방문 방지)과 오버플로 영역을 순회한다.
    /// `visit`이 `true`를 반환하면 즉시 조기 종료한다.
    #[inline]
    fn visit_candidates(
        &self,
        q: QueryPoint,
        mut visit: impl FnMut(&PointSoa, Range<usize>) -> (bool, f64),
        initial_limit_d_sq: f64,
    ) -> bool {
        let mut limit_d_sq = initial_limit_d_sq;
        if let Some(c) = Self::coord_to_cell(q.d, self.inv_cell_size) {
            let (mut visited, mut visited_len) = ([0u32; 27], 0usize);
            for &o in &NEIGHBOR_OFFSETS_27 {
                if (o.0 != 0 || o.1 != 0 || o.2 != 0) && self.cell_min_dist_sq(q.d, c, o) > limit_d_sq {
                    continue;
                }
                let bucket = (hash_cell(c.0 + o.0, c.1 + o.1, c.2 + o.2) & self.bucket_mask) as u32;
                let (start, end) = (self.offsets[bucket as usize] as usize, self.offsets[bucket as usize + 1] as usize);
                if start == end || visited[..visited_len].contains(&bucket) { continue; }
                visited[visited_len] = bucket;
                visited_len += 1;
                let (stop, next_limit) = visit(&self.cells, start..end);
                if stop { return true; }
                limit_d_sq = next_limit;
            }
        } else {
            let (stop, _) = visit(&self.cells, 0..self.cells.idx.len());
            if stop { return true; }
        }
        if !self.overflow.idx.is_empty() {
            let (stop, _) = visit(&self.overflow, 0..self.overflow.idx.len());
            if stop { return true; }
        }
        false
    }

    #[inline]
    fn scan_nearest(soa: &PointSoa, range: Range<usize>, q: QueryPoint, acc: &mut NearestAcc) {
        let (xs, ys, zs, idxs) = (&soa.x[range.clone()], &soa.y[range.clone()], &soa.z[range.clone()], &soa.idx[range]);
        let ((xc, xr), (yc, yr), (zc, zr)) = (xs.as_chunks::<4>(), ys.as_chunks::<4>(), zs.as_chunks::<4>());
        for ci in 0..xc.len() {
            let mut mask = dist_sq_le_mask_4(q.f, acc.thresh_f32, xc[ci], yc[ci], zc[ci]);
            while mask != 0 {
                let lane = mask.trailing_zeros() as usize;
                mask &= mask - 1;
                let k = ci * 4 + lane;
                acc.update(q, xs[k], ys[k], zs[k], idxs[k]);
            }
        }
        let rem_base = xc.len() * 4;
        for r in 0..xr.len() {
            let (dx32, dy32, dz32) = (xr[r] - q.f[0], yr[r] - q.f[1], zr[r] - q.f[2]);
            if dx32 * dx32 + dy32 * dy32 + dz32 * dz32 <= acc.thresh_f32 {
                acc.update(q, xr[r], yr[r], zr[r], idxs[rem_base + r]);
            }
        }
    }

    fn find_nearest_strict(&self, q: QueryPoint, max_radius_sq: f64) -> Option<usize> {
        let mut acc = NearestAcc { best_d_sq: max_radius_sq, best_b: u32::MAX, thresh_f32: dist_sq_f32_upper_bound(max_radius_sq) };
        self.visit_candidates(q, |soa, range| { Self::scan_nearest(soa, range, q, &mut acc); (false, acc.best_d_sq) }, max_radius_sq);
        (acc.best_b != u32::MAX).then_some(acc.best_b as usize)
    }

    #[inline]
    fn scan_covered(soa: &PointSoa, range: Range<usize>, q: QueryPoint, n: [f64; 3], radius_sq: f64, thresh_f32: f32) -> bool {
        let (xs, ys, zs) = (&soa.x[range.clone()], &soa.y[range.clone()], &soa.z[range]);
        let ((xc, xr), (yc, yr), (zc, zr)) = (xs.as_chunks::<4>(), ys.as_chunks::<4>(), zs.as_chunks::<4>());
        let hit_at = |k: usize| -> bool {
            let (dx, dy, dz) = (f64::from(xs[k]) - q.d[0], f64::from(ys[k]) - q.d[1], f64::from(zs[k]) - q.d[2]);
            dx * dx + dy * dy + dz * dz <= radius_sq && dx * n[0] + dy * n[1] + dz * n[2] >= TRIM_NORMAL_DOT_EPS
        };
        for ci in 0..xc.len() {
            let mut mask = dist_sq_le_mask_4(q.f, thresh_f32, xc[ci], yc[ci], zc[ci]);
            while mask != 0 {
                let lane = mask.trailing_zeros() as usize;
                mask &= mask - 1;
                if hit_at(ci * 4 + lane) { return true; }
            }
        }
        let rem_base = xc.len() * 4;
        for r in 0..xr.len() {
            let (dx32, dy32, dz32) = (xr[r] - q.f[0], yr[r] - q.f[1], zr[r] - q.f[2]);
            if dx32 * dx32 + dy32 * dy32 + dz32 * dz32 <= thresh_f32 && hit_at(rem_base + r) { return true; }
        }
        false
    }

    fn is_covered(&self, q: QueryPoint, n: [f64; 3], radius_sq: f64, thresh_f32: f32) -> bool {
        self.visit_candidates(q, |soa, range| (Self::scan_covered(soa, range, q, n, radius_sq, thresh_f32), radius_sq), radius_sq)
    }
}

/// 1단계: 4구간(어깨·가슴·허리·골반) 가우시안 체형 비율 및 신장 스케일을 의상 정점에 적용한다.
pub fn conform_vrm_garment_to_body_f32(
    garment_positions: &[f32],
    profile: &VrmBodyZoneFitProfile,
    out_positions: &mut [f32],
) -> Result<usize, Scene3dKernelError> {
    if !garment_positions.len().is_multiple_of(3) || out_positions.len() != garment_positions.len() {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !profile.height_scale.is_finite()
        || !profile.shoulder_width_scale.is_finite()
        || !profile.chest_depth_scale.is_finite()
        || !profile.waist_width_scale.is_finite()
        || !profile.hip_width_scale.is_finite()
        || !profile.reference_height_m.is_finite()
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let h_scale = clamp_finite_f64(profile.height_scale, 0.65, 1.35);
    let sh_scale = clamp_finite_f64(profile.shoulder_width_scale, 0.75, 1.35);
    let ch_scale = clamp_finite_f64(profile.chest_depth_scale, 0.75, 1.35);
    let wa_scale = clamp_finite_f64(profile.waist_width_scale, 0.75, 1.35);
    let hi_scale = clamp_finite_f64(profile.hip_width_scale, 0.75, 1.35);
    let safe_ref_h = profile.reference_height_m.max(0.5);

    let vert_count = garment_positions.len() / 3;
    for v in 0..vert_count {
        let base = v * 3;
        let (x, y, z) = (f64::from(garment_positions[base]), f64::from(garment_positions[base + 1]), f64::from(garment_positions[base + 2]));
        let norm_y = clamp_finite_f64(y / safe_ref_h, 0.0, 1.0);
        let w_shoulder = gaussian_weight_f64(norm_y, 0.81, 0.1);
        let w_chest = gaussian_weight_f64(norm_y, 0.72, 0.1);
        let w_waist = gaussian_weight_f64(norm_y, 0.61, 0.08);
        let w_hip = gaussian_weight_f64(norm_y, 0.51, 0.1);

        let scale_x = 1.0 + (sh_scale - 1.0) * w_shoulder + (wa_scale - 1.0) * w_waist + (hi_scale - 1.0) * w_hip;
        let scale_z = 1.0 + (ch_scale - 1.0) * w_chest + (wa_scale - 1.0) * w_waist * 0.7 + (hi_scale - 1.0) * w_hip * 0.8;

        out_positions[base] = (x * scale_x) as f32;
        out_positions[base + 1] = (y * h_scale) as f32;
        out_positions[base + 2] = (z * scale_z) as f32;
    }
    Ok(vert_count)
}

#[inline]
fn evaluate_penetration_at(
    q: QueryPoint, grid: &SpatialHashGrid, body_positions: &[f32], body_normals: &[f32], max_radius_sq: f64,
) -> Option<(f64, [f64; 3])> {
    let b3 = grid.find_nearest_strict(q, max_radius_sq)? * 3;
    let (nx, ny, nz) = (f64::from(body_normals[b3]), f64::from(body_normals[b3 + 1]), f64::from(body_normals[b3 + 2]));
    let n_len_sq = nx * nx + ny * ny + nz * nz;
    if !n_len_sq.is_finite() { return None; }
    let n_len = sqrt_f64(n_len_sq);
    if !n_len.is_finite() || n_len <= MIN_NORMAL_LEN { return None; }
    let inv_n = 1.0 / n_len;
    let u = [nx * inv_n, ny * inv_n, nz * inv_n];
    let sd = (q.d[0] - f64::from(body_positions[b3])) * u[0]
        + (q.d[1] - f64::from(body_positions[b3 + 1])) * u[1]
        + (q.d[2] - f64::from(body_positions[b3 + 2])) * u[2];
    sd.is_finite().then_some((sd, u))
}

/// 2단계: 3D 공간 해시 격자 + SIMD128 1차 필터링으로 피부 관통 의상 정점을 여유 간격 밖으로 밀어낸다.
pub fn resolve_vrm_garment_skin_pushout_f32(
    garment_positions: &[f32],
    body_positions: &[f32],
    body_normals: &[f32],
    options: &VrmGarmentPushoutOptions,
    out_positions: &mut [f32],
) -> Result<VrmGarmentPushoutSummary, Scene3dKernelError> {
    if !garment_positions.len().is_multiple_of(3)
        || out_positions.len() != garment_positions.len()
        || !body_positions.len().is_multiple_of(3)
        || body_normals.len() != body_positions.len()
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !options.min_clearance_mm.is_finite() || !options.collision_search_radius_m.is_finite() {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    out_positions.copy_from_slice(garment_positions);
    let (g_cnt, b_cnt) = (garment_positions.len() / 3, body_positions.len() / 3);
    if b_cnt == 0 || g_cnt == 0 {
        return Ok(VrmGarmentPushoutSummary { initial_penetration_count: 0, remaining_penetration_count: 0, max_pushout_mm: 0.0 });
    }

    let clearance_m = (options.min_clearance_mm * MM_TO_M).max(MIN_CLEARANCE_M);
    let search_radius_m = options.collision_search_radius_m.max(MIN_PUSHOUT_RADIUS_M);
    let max_radius_sq = search_radius_m * search_radius_m;
    let iterations = options.pushout_iterations.clamp(1, 6);
    let grid = SpatialHashGrid::build(body_positions, search_radius_m)?;
    let (mut initial_penetration_count, mut max_pushout_m) = (0u32, 0.0_f64);

    for iter in 0..iterations {
        for g in 0..g_cnt {
            let g3 = g * 3;
            let Some(q) = QueryPoint::from_f32(out_positions[g3], out_positions[g3 + 1], out_positions[g3 + 2]) else { continue };
            let Some((signed_dist, u)) = evaluate_penetration_at(q, &grid, body_positions, body_normals, max_radius_sq) else { continue };
            if signed_dist < clearance_m {
                if iter == 0 { initial_penetration_count += 1; }
                let push = clearance_m - signed_dist;
                out_positions[g3] = (q.d[0] + u[0] * push) as f32;
                out_positions[g3 + 1] = (q.d[1] + u[1] * push) as f32;
                out_positions[g3 + 2] = (q.d[2] + u[2] * push) as f32;
                if push > max_pushout_m { max_pushout_m = push; }
            }
        }
    }
    let mut remaining_penetration_count = 0u32;
    let remain_limit = clearance_m - REMAINING_PENETRATION_EPS_M;
    for g in 0..g_cnt {
        let g3 = g * 3;
        let Some(q) = QueryPoint::from_f32(out_positions[g3], out_positions[g3 + 1], out_positions[g3 + 2]) else { continue };
        if let Some((sd, _)) = evaluate_penetration_at(q, &grid, body_positions, body_normals, max_radius_sq) {
            if sd < remain_limit { remaining_penetration_count += 1; }
        }
    }
    Ok(VrmGarmentPushoutSummary { initial_penetration_count, remaining_penetration_count, max_pushout_mm: max_pushout_m / MM_TO_M })
}

/// 3단계: 의상 정점에 근접·덮인 캐릭터 피부 정점을 자동 탐지해 언더메시 트리밍 마스크(`0`/`1`)를 생성한다.
pub fn build_vrm_undermesh_trim_mask_u8(
    body_positions: &[f32],
    body_normals: &[f32],
    garment_positions: &[f32],
    cover_radius_m: f64,
    out_hidden_flags: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if !body_positions.len().is_multiple_of(3)
        || body_normals.len() != body_positions.len()
        || !garment_positions.len().is_multiple_of(3)
        || out_hidden_flags.len() != body_positions.len() / 3
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !cover_radius_m.is_finite() {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    out_hidden_flags.fill(0);
    if out_hidden_flags.is_empty() || garment_positions.is_empty() {
        return Ok(0);
    }

    let radius = cover_radius_m.max(MIN_TRIM_RADIUS_M);
    let radius_sq = radius * radius;
    let thresh_f32 = dist_sq_f32_upper_bound(radius_sq);
    let grid = SpatialHashGrid::build(garment_positions, radius)?;

    let mut hidden_count = 0usize;
    for (b, flag) in out_hidden_flags.iter_mut().enumerate() {
        let b3 = b * 3;
        let Some(q) = QueryPoint::from_f32(body_positions[b3], body_positions[b3 + 1], body_positions[b3 + 2]) else { continue };
        let n = [f64::from(body_normals[b3]), f64::from(body_normals[b3 + 1]), f64::from(body_normals[b3 + 2])];
        if grid.is_covered(q, n, radius_sq, thresh_f32) {
            *flag = 1;
            hidden_count += 1;
        }
    }
    Ok(hidden_count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    fn next_f32(seed: &mut u32, lo: f32, hi: f32) -> f32 {
        let mut x = *seed;
        x ^= x << 13; x ^= x >> 17; x ^= x << 5;
        *seed = x;
        (f64::from(lo) + (f64::from(x) / f64::from(u32::MAX)) * f64::from(hi - lo)) as f32
    }

    fn brute_force_pushout(
        garment: &[f32], body_pos: &[f32], body_nrm: &[f32], opts: &VrmGarmentPushoutOptions,
    ) -> (Vec<f32>, VrmGarmentPushoutSummary) {
        let mut out = garment.to_vec();
        let (b_cnt, g_cnt) = (body_pos.len() / 3, out.len() / 3);
        let clearance_m = (opts.min_clearance_mm * MM_TO_M).max(MIN_CLEARANCE_M);
        let max_r_sq = opts.collision_search_radius_m.max(MIN_PUSHOUT_RADIUS_M).powi(2);
        let eval = |buf: &[f32], g3: usize| -> Option<(f64, [f64; 3])> {
            let (gx, gy, gz) = (f64::from(buf[g3]), f64::from(buf[g3 + 1]), f64::from(buf[g3 + 2]));
            let (mut best_d, mut best_b3) = (max_r_sq, None);
            for b in 0..b_cnt {
                let b3 = b * 3;
                let (dx, dy, dz) = (gx - f64::from(body_pos[b3]), gy - f64::from(body_pos[b3 + 1]), gz - f64::from(body_pos[b3 + 2]));
                let d_sq = dx * dx + dy * dy + dz * dz;
                if d_sq < best_d { best_d = d_sq; best_b3 = Some(b3); }
            }
            let b3 = best_b3?;
            let (nx, ny, nz) = (f64::from(body_nrm[b3]), f64::from(body_nrm[b3 + 1]), f64::from(body_nrm[b3 + 2]));
            let n_len = (nx * nx + ny * ny + nz * nz).sqrt();
            if !n_len.is_finite() || n_len <= MIN_NORMAL_LEN { return None; }
            let u = [nx / n_len, ny / n_len, nz / n_len];
            let sd = (gx - f64::from(body_pos[b3])) * u[0] + (gy - f64::from(body_pos[b3 + 1])) * u[1] + (gz - f64::from(body_pos[b3 + 2])) * u[2];
            sd.is_finite().then_some((sd, u))
        };
        let (mut initial, mut max_push) = (0u32, 0.0_f64);
        for iter in 0..opts.pushout_iterations.clamp(1, 6) {
            for g in 0..g_cnt {
                let g3 = g * 3;
                let Some((sd, u)) = eval(&out, g3) else { continue };
                if sd < clearance_m {
                    if iter == 0 { initial += 1; }
                    let push = clearance_m - sd;
                    for k in 0..3 { out[g3 + k] = (f64::from(out[g3 + k]) + u[k] * push) as f32; }
                    max_push = max_push.max(push);
                }
            }
        }
        let mut remaining = 0u32;
        for g in 0..g_cnt {
            if let Some((sd, _)) = eval(&out, g * 3) {
                if sd < clearance_m - REMAINING_PENETRATION_EPS_M { remaining += 1; }
            }
        }
        (out, VrmGarmentPushoutSummary { initial_penetration_count: initial, remaining_penetration_count: remaining, max_pushout_mm: max_push / MM_TO_M })
    }

    fn brute_force_trim(body_pos: &[f32], body_nrm: &[f32], garment: &[f32], radius_m: f64) -> Vec<u8> {
        let mut flags = vec![0u8; body_pos.len() / 3];
        let r_sq = radius_m.max(MIN_TRIM_RADIUS_M).powi(2);
        let g_cnt = garment.len() / 3;
        for (b, flag) in flags.iter_mut().enumerate() {
            let b3 = b * 3;
            let (bx, by, bz) = (f64::from(body_pos[b3]), f64::from(body_pos[b3 + 1]), f64::from(body_pos[b3 + 2]));
            let (nx, ny, nz) = (f64::from(body_nrm[b3]), f64::from(body_nrm[b3 + 1]), f64::from(body_nrm[b3 + 2]));
            for g in 0..g_cnt {
                let g3 = g * 3;
                let (dx, dy, dz) = (f64::from(garment[g3]) - bx, f64::from(garment[g3 + 1]) - by, f64::from(garment[g3 + 2]) - bz);
                if dx * dx + dy * dy + dz * dz <= r_sq && dx * nx + dy * ny + dz * nz >= TRIM_NORMAL_DOT_EPS {
                    *flag = 1;
                    break;
                }
            }
        }
        flags
    }

    #[test]
    fn exp_nonpos_and_offsets_and_conform_match_reference_within_1_ulp() {
        for i in 0..=4000 {
            let x = -(i as f64) * 0.015;
            let (got, want) = (exp_nonpos_f64(x), x.exp());
            let rel = if want > 0.0 { (got - want).abs() / want } else { (got - want).abs() };
            assert!(rel < 1e-13, "x={x}, rel={rel}");
        }
        let mut seen = [false; 27];
        for &(ox, oy, oz) in &NEIGHBOR_OFFSETS_27 {
            let idx = ((ox + 1) * 9 + (oy + 1) * 3 + (oz + 1)) as usize;
            assert!(!seen[idx]);
            seen[idx] = true;
        }
        let mut seed = 0x5EED_1234_u32;
        let count = 512;
        let mut pos = Vec::with_capacity(count * 3);
        for _ in 0..count {
            pos.extend_from_slice(&[next_f32(&mut seed, -0.4, 0.4), next_f32(&mut seed, -0.1, 2.0), next_f32(&mut seed, -0.3, 0.3)]);
        }
        let prof = VrmBodyZoneFitProfile {
            height_scale: 1.18, shoulder_width_scale: 1.27, chest_depth_scale: 0.88,
            waist_width_scale: 0.81, hip_width_scale: 1.14, reference_height_m: 1.65,
        };
        let mut out = vec![0.0_f32; pos.len()];
        assert_eq!(conform_vrm_garment_to_body_f32(&pos, &prof, &mut out).unwrap(), count);
        for v in 0..count {
            let b = v * 3;
            let (x, y, z) = (f64::from(pos[b]), f64::from(pos[b + 1]), f64::from(pos[b + 2]));
            let ny = (y / 1.65).clamp(0.0, 1.0);
            let w_sh = (-0.5 * ((ny - 0.81) / 0.1).powi(2)).exp();
            let w_ch = (-0.5 * ((ny - 0.72) / 0.1).powi(2)).exp();
            let w_wa = (-0.5 * ((ny - 0.61) / 0.08).powi(2)).exp();
            let w_hi = (-0.5 * ((ny - 0.51) / 0.1).powi(2)).exp();
            let sx = 1.0 + 0.27 * w_sh - 0.19 * w_wa + 0.14 * w_hi;
            let sz = 1.0 - 0.12 * w_ch - 0.19 * w_wa * 0.7 + 0.14 * w_hi * 0.8;
            for (k, exp_v) in [(x * sx) as f32, (y * 1.18) as f32, (z * sz) as f32].into_iter().enumerate() {
                assert!(out[b + k].to_bits().abs_diff(exp_v.to_bits()) <= 1);
            }
        }
    }

    #[test]
    fn pushout_and_trim_match_brute_force_on_random_and_adversarial_meshes() {
        let mut seed = 0xC0FF_EE42_u32;
        let (mut body_pos, mut body_nrm, mut garment_pos) = (Vec::new(), Vec::new(), Vec::new());
        for i in 0..360 {
            let (sa, ca) = crate::sin_cos_f64(f64::from(next_f32(&mut seed, 0.0, core::f32::consts::TAU)));
            let r = f64::from(0.14 + next_f32(&mut seed, -0.02, 0.02));
            body_pos.extend_from_slice(&[(r * ca) as f32, next_f32(&mut seed, 0.4, 1.5), (r * sa) as f32]);
            if i % 29 == 0 { body_nrm.extend_from_slice(&[0.0, 0.0, 0.0]); }
            else { body_nrm.extend_from_slice(&[ca as f32, next_f32(&mut seed, -0.15, 0.15), sa as f32]); }
        }
        // 동거리 타이브레이크 + 극단 좌표 + 비유한 좌표
        body_pos.extend_from_slice(&[0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 1e20, 1e20, 1e20, f32::NAN, 1.0, 0.0, f32::INFINITY, 1.0, 0.0]);
        body_nrm.extend_from_slice(&[0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
        for _ in 0..280 {
            let (sa, ca) = crate::sin_cos_f64(f64::from(next_f32(&mut seed, 0.0, core::f32::consts::TAU)));
            let r = f64::from(0.132 + next_f32(&mut seed, -0.025, 0.025));
            garment_pos.extend_from_slice(&[(r * ca) as f32, next_f32(&mut seed, 0.35, 1.55), (r * sa) as f32]);
        }
        garment_pos.extend_from_slice(&[0.0, 1.0, -0.004, 0.0, 1.0, 0.12, 1e20, 1e20, 1e20, f32::NAN, 0.0, 0.0]);

        let opts = VrmGarmentPushoutOptions { min_clearance_mm: 3.5, pushout_iterations: 3, collision_search_radius_m: 0.12 };
        let (ref_pos, ref_sum) = brute_force_pushout(&garment_pos, &body_pos, &body_nrm, &opts);
        let mut got_pos = vec![0.0_f32; garment_pos.len()];
        let got_sum = resolve_vrm_garment_skin_pushout_f32(&garment_pos, &body_pos, &body_nrm, &opts, &mut got_pos).unwrap();
        assert_eq!(got_sum.initial_penetration_count, ref_sum.initial_penetration_count);
        assert_eq!(got_sum.remaining_penetration_count, ref_sum.remaining_penetration_count);
        assert!((got_sum.max_pushout_mm - ref_sum.max_pushout_mm).abs() <= 1e-12);
        for i in 0..ref_pos.len() {
            if ref_pos[i].is_nan() { assert!(got_pos[i].is_nan()); }
            else { assert_eq!(got_pos[i].to_bits(), ref_pos[i].to_bits(), "pos mismatch at {i}"); }
        }

        let ref_mask = brute_force_trim(&body_pos, &body_nrm, &garment_pos, 0.05);
        let mut got_mask = vec![0u8; body_pos.len() / 3];
        let hidden = build_vrm_undermesh_trim_mask_u8(&body_pos, &body_nrm, &garment_pos, 0.05, &mut got_mask).unwrap();
        assert_eq!(got_mask, ref_mask);
        assert_eq!(hidden, ref_mask.iter().filter(|&&f| f == 1).count());
    }

    #[test]
    fn empty_and_invalid_inputs_are_handled_safely() {
        let (mut empty_f32, mut empty_u8) = ([0.0_f32; 0], [0u8; 0]);
        let prof = VrmBodyZoneFitProfile {
            height_scale: 1.0, shoulder_width_scale: 1.0, chest_depth_scale: 1.0,
            waist_width_scale: 1.0, hip_width_scale: 1.0, reference_height_m: 1.7,
        };
        let opts = VrmGarmentPushoutOptions { min_clearance_mm: 3.5, pushout_iterations: 2, collision_search_radius_m: 0.12 };
        assert_eq!(conform_vrm_garment_to_body_f32(&[], &prof, &mut empty_f32).unwrap(), 0);
        assert_eq!(resolve_vrm_garment_skin_pushout_f32(&[], &[], &[], &opts, &mut empty_f32).unwrap().initial_penetration_count, 0);
        assert_eq!(build_vrm_undermesh_trim_mask_u8(&[], &[], &[], 0.045, &mut empty_u8).unwrap(), 0);
        assert_eq!(conform_vrm_garment_to_body_f32(&[], &VrmBodyZoneFitProfile { height_scale: f64::NAN, ..prof }, &mut empty_f32), Err(Scene3dKernelError::InvalidParameter));
        assert_eq!(resolve_vrm_garment_skin_pushout_f32(&[], &[], &[], &VrmGarmentPushoutOptions { collision_search_radius_m: f64::INFINITY, ..opts }, &mut empty_f32), Err(Scene3dKernelError::InvalidParameter));
        assert_eq!(build_vrm_undermesh_trim_mask_u8(&[], &[], &[], f64::NAN, &mut empty_u8), Err(Scene3dKernelError::InvalidParameter));
    }
}
