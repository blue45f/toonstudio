//! Zero-GC 고정 크기 링/범프 슬랩 인덱스 풀, 3D TRS·쿼터니언 OBB 충돌, 2D 공간 해시 히트 커널 (`#![no_std]` + `#![forbid(unsafe_code)]`).

#![forbid(unsafe_code)]

use crate::scratch_pool::{ensure_vec_len, with_fast_scratch_result};

pub const SLAB_DEFAULT_CAP_BYTES: usize = 1024 * 1024;
const OBB3_FLAT_STRIDE: usize = 15;
pub const TRS_3D_STRIDE: usize = 10;
pub const HALF_EXT_3D_STRIDE: usize = 3;
pub const MAT4_3D_STRIDE: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PoolSpatialError {
    InvalidParameter,
    BufferLengthMismatch,
}

/// Zero-GC 고정 용량 링/범프 슬랩 오프셋 상태 머신.
pub struct RingSlabOffsetPool {
    capacity: usize,
    cursor: usize,
    allocs: u32,
    resets: u32,
}

impl RingSlabOffsetPool {
    pub const fn new(capacity: usize) -> Self {
        Self {
            capacity,
            cursor: 0,
            allocs: 0,
            resets: 0,
        }
    }

    pub const fn capacity(&self) -> usize {
        self.capacity
    }

    pub const fn used_bytes(&self) -> usize {
        self.cursor
    }

    pub fn reset(&mut self) -> u32 {
        self.cursor = 0;
        self.resets = self.resets.wrapping_add(1);
        self.resets
    }

    pub fn alloc_range(&mut self, byte_len: usize, align: usize) -> Option<usize> {
        if byte_len == 0 || byte_len > self.capacity {
            return None;
        }
        let eff_align = if align.is_power_of_two() && align >= 16 {
            align
        } else {
            16
        };
        let mask = eff_align - 1;
        let aligned = self.cursor.checked_add(mask).map(|v| v & !mask)?;
        if let Some(end) = aligned.checked_add(byte_len) {
            if end <= self.capacity {
                self.cursor = end;
                self.allocs = self.allocs.wrapping_add(1);
                return Some(aligned);
            }
        }
        // 한 프레임을 초과한 할당은 같은 프레임의 살아 있는 포인터와 겹치지 않도록 실패(None)를 반환한다.
        None
    }
}

#[inline]
fn f32_abs(v: f32) -> f32 {
    if v < 0.0 {
        -v
    } else {
        v
    }
}

#[inline]
fn f32_sqrt_nr(x: f32) -> f32 {
    if !x.is_finite() || x <= 0.0 {
        return 0.0;
    }
    let mut y = if x > 1.0 { x * 0.5 } else { 0.5 };
    for _ in 0..8 {
        if y <= 0.0 {
            return 0.0;
        }
        y = 0.5 * (y + x / y);
    }
    y
}

#[inline]
fn f32_floor(x: f32) -> i32 {
    let t = x as i32;
    if (t as f32) > x {
        t - 1
    } else {
        t
    }
}

#[inline]
fn safe_finite(v: f32, fallback: f32) -> f32 {
    if v.is_finite() {
        v
    } else {
        fallback
    }
}

#[derive(Clone, Copy)]
struct Obb3 {
    c: [f32; 3],
    u: [[f32; 3]; 3],
    e: [f32; 3],
}

fn sat_obb_overlap(a: &Obb3, b: &Obb3) -> bool {
    let t = [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]];
    let mut r = [[0.0_f32; 3]; 3];
    let mut ar = [[0.0_f32; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            let d = a.u[i][0] * b.u[j][0] + a.u[i][1] * b.u[j][1] + a.u[i][2] * b.u[j][2];
            r[i][j] = d;
            ar[i][j] = f32_abs(d) + 1e-5;
        }
    }
    for ((axis, &ra), ar_row) in a.u.iter().zip(a.e.iter()).zip(ar.iter()) {
        let proj = f32_abs(t[0] * axis[0] + t[1] * axis[1] + t[2] * axis[2]);
        let rb = b.e[0] * ar_row[0] + b.e[1] * ar_row[1] + b.e[2] * ar_row[2];
        if proj > ra + rb {
            return false;
        }
    }
    for (j, (axis, &rb)) in b.u.iter().zip(b.e.iter()).enumerate() {
        let proj = f32_abs(t[0] * axis[0] + t[1] * axis[1] + t[2] * axis[2]);
        let ra = a.e[0] * ar[0][j] + a.e[1] * ar[1][j] + a.e[2] * ar[2][j];
        if proj > ra + rb {
            return false;
        }
    }
    let ta = [
        t[0] * a.u[0][0] + t[1] * a.u[0][1] + t[2] * a.u[0][2],
        t[0] * a.u[1][0] + t[1] * a.u[1][1] + t[2] * a.u[1][2],
        t[0] * a.u[2][0] + t[1] * a.u[2][1] + t[2] * a.u[2][2],
    ];
    for i in 0..3 {
        let i1 = (i + 1) % 3;
        let i2 = (i + 2) % 3;
        for j in 0..3 {
            let j1 = (j + 1) % 3;
            let j2 = (j + 2) % 3;
            let proj = f32_abs(ta[i2] * r[i1][j] - ta[i1] * r[i2][j]);
            let ra = a.e[i1] * ar[i2][j] + a.e[i2] * ar[i1][j];
            let rb = b.e[j1] * ar[i][j2] + b.e[j2] * ar[i][j1];
            if proj > ra + rb {
                return false;
            }
        }
    }
    true
}

/// 3D 배치 TRS + 쿼터니언 정규화 + 열우선 4x4 행렬 + 15축 SAT OBB 겹침 검사.
pub fn batch_trs_obb_3d(
    trs_soa: &mut [f32],
    half_extents: &[f32],
    count: usize,
    snap_ground: bool,
    out_mats: &mut [f32],
    out_overlap_flags: &mut [u32],
) -> Result<usize, PoolSpatialError> {
    if trs_soa.len() < count * TRS_3D_STRIDE
        || half_extents.len() < count * HALF_EXT_3D_STRIDE
        || out_mats.len() < count * MAT4_3D_STRIDE
        || out_overlap_flags.len() < count
    {
        return Err(PoolSpatialError::BufferLengthMismatch);
    }
    out_overlap_flags[..count].fill(0);
    if count == 0 {
        return Ok(0);
    }

    let read_obb = |flat: &[f32], idx: usize| -> Obb3 {
        let base = idx * OBB3_FLAT_STRIDE;
        Obb3 {
            c: [flat[base], flat[base + 1], flat[base + 2]],
            u: [
                [flat[base + 3], flat[base + 4], flat[base + 5]],
                [flat[base + 6], flat[base + 7], flat[base + 8]],
                [flat[base + 9], flat[base + 10], flat[base + 11]],
            ],
            e: [flat[base + 12], flat[base + 13], flat[base + 14]],
        }
    };

    let pairs = with_fast_scratch_result(|pool| {
        let flat_obbs = ensure_vec_len(&mut pool.f32_a, count * OBB3_FLAT_STRIDE, false);
        for i in 0..count {
            let tb = i * TRS_3D_STRIDE;
            let hb = i * HALF_EXT_3D_STRIDE;
            let mb = i * MAT4_3D_STRIDE;

            let tx = safe_finite(trs_soa[tb], 0.0);
            let mut ty = safe_finite(trs_soa[tb + 1], 0.0);
            let tz = safe_finite(trs_soa[tb + 2], 0.0);

            let rx = safe_finite(trs_soa[tb + 3], 0.0);
            let ry = safe_finite(trs_soa[tb + 4], 0.0);
            let rz = safe_finite(trs_soa[tb + 5], 0.0);
            let rw = safe_finite(trs_soa[tb + 6], 1.0);
            let q_len_sq = rx * rx + ry * ry + rz * rz + rw * rw;
            let (qx, qy, qz, qw) = if q_len_sq > 1e-8 {
                let inv = 1.0 / f32_sqrt_nr(q_len_sq);
                (rx * inv, ry * inv, rz * inv, rw * inv)
            } else {
                (0.0, 0.0, 0.0, 1.0)
            };

            let sx = safe_finite(trs_soa[tb + 7], 1.0).clamp(0.05, 25.0);
            let sy = safe_finite(trs_soa[tb + 8], 1.0).clamp(0.05, 25.0);
            let sz = safe_finite(trs_soa[tb + 9], 1.0).clamp(0.05, 25.0);

            let xx = qx * qx;
            let yy = qy * qy;
            let zz = qz * qz;
            let xy = qx * qy;
            let xz = qx * qz;
            let yz = qy * qz;
            let wx = qw * qx;
            let wy = qw * qy;
            let wz = qw * qz;

            let u0 = [1.0 - 2.0 * (yy + zz), 2.0 * (xy + wz), 2.0 * (xz - wy)];
            let u1 = [2.0 * (xy - wz), 1.0 - 2.0 * (xx + zz), 2.0 * (yz + wx)];
            let u2 = [2.0 * (xz + wy), 2.0 * (yz - wx), 1.0 - 2.0 * (xx + yy)];

            let hx = f32_abs(safe_finite(half_extents[hb], 0.35)).max(0.02) * sx;
            let hy = f32_abs(safe_finite(half_extents[hb + 1], 0.85)).max(0.02) * sy;
            let hz = f32_abs(safe_finite(half_extents[hb + 2], 0.25)).max(0.02) * sz;

            if snap_ground {
                ty = f32_abs(u0[1]) * hx + f32_abs(u1[1]) * hy + f32_abs(u2[1]) * hz;
                trs_soa[tb + 1] = ty;
            }

            out_mats[mb] = u0[0] * sx;
            out_mats[mb + 1] = u0[1] * sx;
            out_mats[mb + 2] = u0[2] * sx;
            out_mats[mb + 3] = 0.0;
            out_mats[mb + 4] = u1[0] * sy;
            out_mats[mb + 5] = u1[1] * sy;
            out_mats[mb + 6] = u1[2] * sy;
            out_mats[mb + 7] = 0.0;
            out_mats[mb + 8] = u2[0] * sz;
            out_mats[mb + 9] = u2[1] * sz;
            out_mats[mb + 10] = u2[2] * sz;
            out_mats[mb + 11] = 0.0;
            out_mats[mb + 12] = tx;
            out_mats[mb + 13] = ty;
            out_mats[mb + 14] = tz;
            out_mats[mb + 15] = 1.0;

            let base = i * OBB3_FLAT_STRIDE;
            flat_obbs[base] = tx;
            flat_obbs[base + 1] = ty;
            flat_obbs[base + 2] = tz;
            flat_obbs[base + 3..base + 6].copy_from_slice(&u0);
            flat_obbs[base + 6..base + 9].copy_from_slice(&u1);
            flat_obbs[base + 9..base + 12].copy_from_slice(&u2);
            flat_obbs[base + 12] = hx;
            flat_obbs[base + 13] = hy;
            flat_obbs[base + 14] = hz;
        }

        let mut pairs = 0_usize;
        for i in 0..count {
            let obb_i = read_obb(flat_obbs, i);
            for j in (i + 1)..count {
                let obb_j = read_obb(flat_obbs, j);
                if sat_obb_overlap(&obb_i, &obb_j) {
                    out_overlap_flags[i] = 1;
                    out_overlap_flags[j] = 1;
                    pairs += 1;
                }
            }
        }
        pairs
    });
    Ok(pairs)
}

/// 2D 공간 해시 버킷 필터 기반 최근접 히트 테스트 (`#![no_std]` 평탄 정렬).
pub fn spatial_hash_hit_test_2d(
    points_xy: &[f32],
    point_count: usize,
    qx: f32,
    qy: f32,
    radius: f32,
    cell_size: f32,
    out_indices: &mut [u32],
) -> Result<usize, PoolSpatialError> {
    if points_xy.len() < point_count * 2 {
        return Err(PoolSpatialError::BufferLengthMismatch);
    }
    if point_count == 0 || !qx.is_finite() || !qy.is_finite() || !radius.is_finite() || radius < 0.0
    {
        return Ok(0);
    }
    let cell = safe_finite(cell_size, radius.max(1.0)).max(1e-3);
    let min_cx = f32_floor((qx - radius) / cell);
    let max_cx = f32_floor((qx + radius) / cell);
    let min_cy = f32_floor((qy - radius) / cell);
    let max_cy = f32_floor((qy + radius) / cell);
    let r_sq = radius * radius;

    let n = with_fast_scratch_result(|pool| {
        let packed = ensure_vec_len(&mut pool.u64_a, point_count, false);
        let mut match_len = 0usize;
        for i in 0..point_count {
            let px = safe_finite(points_xy[i * 2], 0.0);
            let py = safe_finite(points_xy[i * 2 + 1], 0.0);
            let cx = f32_floor(px / cell);
            let cy = f32_floor(py / cell);
            if cx < min_cx || cx > max_cx || cy < min_cy || cy > max_cy {
                continue;
            }
            let dx = px - qx;
            let dy = py - qy;
            let d_sq = dx * dx + dy * dy;
            if d_sq <= r_sq {
                let d_bits = if d_sq == 0.0 { 0u32 } else { d_sq.to_bits() };
                packed[match_len] = (u64::from(d_bits) << 32) | (i as u64 & 0xFFFF_FFFF);
                match_len += 1;
            }
        }
        let slice = &mut packed[..match_len];
        slice.sort_unstable();
        let count = match_len.min(out_indices.len());
        for (k, &entry) in slice.iter().take(count).enumerate() {
            out_indices[k] = (entry & 0xFFFF_FFFF) as u32;
        }
        count
    });
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    #[test]
    fn slab_offset_pool_rejects_intra_frame_overflow_and_resets_deterministically() {
        let mut pool = RingSlabOffsetPool::new(512);
        assert_eq!(pool.alloc_range(64, 16), Some(0));
        assert_eq!(pool.alloc_range(128, 32), Some(64));
        assert_eq!(pool.alloc_range(400, 16), None);
        assert_eq!(pool.used_bytes(), 192);
        pool.reset();
        assert_eq!(pool.used_bytes(), 0);
        assert_eq!(pool.alloc_range(400, 16), Some(0));
        assert_eq!(pool.used_bytes(), 400);
        pool.reset();
        assert_eq!(pool.alloc_range(1024, 16), None);
    }

    #[test]
    fn batch_trs_obb_detects_overlap_and_snaps_y() {
        let mut trs = vec![
            0.0, 2.0, 0.0, 0.0, 0.70710677, 0.0, 0.70710677, 1.0, 1.0, 1.0, 0.3, 2.0, 0.0, 0.0,
            0.0, 0.0, 1.0, 1.0, 1.0, 1.0,
        ];
        let he = vec![0.4, 0.9, 0.3, 0.4, 0.9, 0.3];
        let mut mats = vec![0.0_f32; 32];
        let mut flags = vec![0_u32; 2];

        let overlaps =
            batch_trs_obb_3d(&mut trs, &he, 2, true, &mut mats, &mut flags).expect("obb");
        assert_eq!(overlaps, 1);
        assert_eq!(flags, [1, 1]);
        assert!((trs[1] - 0.9).abs() < 1e-3);
    }

    #[test]
    fn spatial_hash_returns_nearest_indices() {
        let pts = [0.0, 0.0, 5.0, 0.0, 1.0, 0.0, 100.0, 100.0];
        let mut out = [0_u32; 4];
        let count = spatial_hash_hit_test_2d(&pts, 4, 0.8, 0.0, 1.5, 2.0, &mut out).expect("hit");
        assert_eq!(count, 2);
        assert_eq!(out[0], 2);
        assert_eq!(out[1], 0);
    }
}
