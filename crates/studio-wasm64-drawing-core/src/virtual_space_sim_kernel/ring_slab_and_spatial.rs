//! Zero-GC 고정 크기 링/범프 슬랩 아레나, 3D 행렬·쿼터니언 배치 OBB/지형 스냅, 2D 스트로크 보간 & 공간 해시 히트 테스트 커널.

use crate::DrawingCoreError;

use super::safe_finite;

/// 사전 할당 고정 크기 Zero-GC 슬랩 아레나 기본 용량 (2 MiB).
pub const RING_SLAB_CAPACITY_BYTES: usize = 2 * 1024 * 1024;
/// 프레임 슬랩 아레나 자동 확장 상한 (16 MiB).
pub const MAX_FRAME_SLAB_BYTES: usize = 16 * 1024 * 1024;
/// 3D 배치 트랜스폼 입력 스트라이드: `[tx, ty, tz, qx, qy, qz, qw, sx, sy, sz]`.
pub const BATCH_TRS_IN_STRIDE: usize = 10;
/// 3D AABB/OBB 반치수 입력 스트라이드: `[hx, hy, hz]`.
pub const BATCH_HALF_EXTENTS_STRIDE: usize = 3;
/// 4x4 열-우선(column-major) 스키닝·월드 행렬 출력 스트라이드.
pub const BATCH_MAT4_OUT_STRIDE: usize = 16;

const OBB3D_FLAT_STRIDE: usize = 15;

/// 프레임 슬랩 할당 대상 버퍼 위치 (기존 포인터 무효화 없이 오버플로 청크 분리).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FrameSlabTarget {
    Primary(usize),
    Overflow { chunk_idx: usize, offset: usize },
}

/// Zero-GC 고정 크기·점진 확장형 슬랩/링 범프 풀(외부 힙 할당·해제 스파이크 제거).
pub struct RingSlabPool {
    buffer: Vec<u8>,
    overflow_chunks: Vec<Vec<u8>>,
    cursor: usize,
    overflow_bytes: usize,
    high_water_bytes: usize,
    alloc_count: u64,
    reset_count: u64,
}

impl RingSlabPool {
    pub fn with_capacity(capacity_bytes: usize) -> Self {
        let cap = capacity_bytes.clamp(4096, MAX_FRAME_SLAB_BYTES);
        Self {
            buffer: vec![0_u8; cap],
            overflow_chunks: Vec::new(),
            cursor: 0,
            overflow_bytes: 0,
            high_water_bytes: cap,
            alloc_count: 0,
            reset_count: 0,
        }
    }

    pub fn capacity(&self) -> usize {
        self.buffer.len()
    }

    pub fn used_bytes(&self) -> usize {
        self.cursor.saturating_add(self.overflow_bytes)
    }

    pub fn stats(&self) -> (usize, usize, u64, u64) {
        (
            self.used_bytes(),
            self.buffer.len(),
            self.alloc_count,
            self.reset_count,
        )
    }

    pub fn reset(&mut self) -> u32 {
        let frame_peak = self.cursor.saturating_add(self.overflow_bytes);
        if frame_peak > self.high_water_bytes {
            self.high_water_bytes = frame_peak.min(MAX_FRAME_SLAB_BYTES);
        }
        self.cursor = 0;
        if !self.overflow_chunks.is_empty() {
            self.overflow_chunks.clear();
        }
        self.overflow_bytes = 0;
        if self.high_water_bytes > self.buffer.len() {
            self.buffer.resize(self.high_water_bytes, 0);
        }
        self.reset_count = self.reset_count.saturating_add(1);
        (self.reset_count & 0xFFFF_FFFF) as u32
    }

    /// 정렬된 슬랩 오프셋 범위 `(offset, byte_len)`를 반환한다. 링 여유가 부족하면 선두로 래핑한다.
    pub fn alloc_range(&mut self, byte_len: usize, align: usize) -> Option<(usize, usize)> {
        if byte_len == 0 || byte_len > self.buffer.len() {
            return None;
        }
        let eff_align = if align.is_power_of_two() {
            align.max(16)
        } else {
            16
        };
        let mask = eff_align - 1;
        let aligned = self.cursor.checked_add(mask).map(|v| v & !mask)?;
        if let Some(end) = aligned.checked_add(byte_len) {
            if end <= self.buffer.len() {
                self.cursor = end;
                self.alloc_count = self.alloc_count.saturating_add(1);
                return Some((aligned, byte_len));
            }
        }
        // 링 랩어라운드: 단일 프레임 내 일시 버퍼가 꽉 차면 0번 오프셋부터 순환 재사용한다.
        self.cursor = byte_len;
        self.alloc_count = self.alloc_count.saturating_add(1);
        self.reset_count = self.reset_count.saturating_add(1);
        Some((0, byte_len))
    }

    /// 단일 프레임 내 기존 포인터를 보존하면서 범프 할당하거나 오버플로 청크로 분리한다.
    pub fn alloc_frame_target(&mut self, byte_len: usize, align: usize) -> Option<FrameSlabTarget> {
        if byte_len == 0 || byte_len > MAX_FRAME_SLAB_BYTES {
            return None;
        }
        let eff_align = if align.is_power_of_two() {
            align.clamp(16, 4096)
        } else {
            16
        };
        let mask = eff_align - 1;
        if self.cursor == 0 && self.overflow_chunks.is_empty() && byte_len > self.buffer.len() {
            let grown = byte_len.min(MAX_FRAME_SLAB_BYTES);
            self.buffer.resize(grown, 0);
            self.high_water_bytes = self.high_water_bytes.max(grown);
        }
        let primary_base = self.buffer.as_ptr() as usize;
        if let Some(cur_addr) = primary_base.checked_add(self.cursor) {
            if let Some(aligned_addr) = cur_addr.checked_add(mask).map(|v| v & !mask) {
                let aligned = aligned_addr - primary_base;
                if let Some(end) = aligned.checked_add(byte_len) {
                    if end <= self.buffer.len() {
                        self.cursor = end;
                        self.alloc_count = self.alloc_count.saturating_add(1);
                        self.high_water_bytes = self.high_water_bytes.max(end);
                        return Some(FrameSlabTarget::Primary(aligned));
                    }
                }
            }
        }
        let needed = byte_len.checked_add(eff_align)?;
        let chunk = vec![0_u8; needed];
        let base_addr = chunk.as_ptr() as usize;
        let offset = (eff_align - (base_addr & mask)) & mask;
        let chunk_idx = self.overflow_chunks.len();
        self.overflow_chunks.push(chunk);
        self.overflow_bytes = self.overflow_bytes.saturating_add(byte_len);
        self.alloc_count = self.alloc_count.saturating_add(1);
        self.high_water_bytes = self.high_water_bytes.max(
            self.cursor
                .saturating_add(self.overflow_bytes)
                .min(MAX_FRAME_SLAB_BYTES),
        );
        Some(FrameSlabTarget::Overflow { chunk_idx, offset })
    }

    pub fn slice_mut_ptr_parts(&mut self) -> (*mut u8, usize) {
        (self.buffer.as_mut_ptr(), self.buffer.len())
    }

    pub fn overflow_chunk_mut_ptr_parts(&mut self, chunk_idx: usize) -> Option<(*mut u8, usize)> {
        self.overflow_chunks
            .get_mut(chunk_idx)
            .map(|c| (c.as_mut_ptr(), c.len()))
    }
}

#[inline]
fn normalize_quat(qx: f32, qy: f32, qz: f32, qw: f32) -> (f32, f32, f32, f32) {
    let x = safe_finite(qx, 0.0);
    let y = safe_finite(qy, 0.0);
    let z = safe_finite(qz, 0.0);
    let w = safe_finite(qw, 1.0);
    let len_sq = x * x + y * y + z * z + w * w;
    if len_sq < 1e-8 {
        return (0.0, 0.0, 0.0, 1.0);
    }
    let inv = 1.0 / len_sq.sqrt();
    (x * inv, y * inv, z * inv, w * inv)
}

#[derive(Clone, Copy)]
struct Obb3D {
    center: [f32; 3],
    axes: [[f32; 3]; 3],
    half: [f32; 3],
}

fn sat_obb_overlap(a: &Obb3D, b: &Obb3D) -> bool {
    let t = [
        b.center[0] - a.center[0],
        b.center[1] - a.center[1],
        b.center[2] - a.center[2],
    ];
    let mut r = [[0.0_f32; 3]; 3];
    let mut abs_r = [[0.0_f32; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            let dot = a.axes[i][0] * b.axes[j][0]
                + a.axes[i][1] * b.axes[j][1]
                + a.axes[i][2] * b.axes[j][2];
            r[i][j] = dot;
            abs_r[i][j] = dot.abs() + 1e-5;
        }
    }

    // A 축 3개
    for ((axis, &ra), abs_row) in a.axes.iter().zip(a.half.iter()).zip(abs_r.iter()) {
        let proj = (t[0] * axis[0] + t[1] * axis[1] + t[2] * axis[2]).abs();
        let rb = b.half[0] * abs_row[0] + b.half[1] * abs_row[1] + b.half[2] * abs_row[2];
        if proj > ra + rb {
            return false;
        }
    }

    // B 축 3개
    for (j, (axis, &rb)) in b.axes.iter().zip(b.half.iter()).enumerate() {
        let proj = (t[0] * axis[0] + t[1] * axis[1] + t[2] * axis[2]).abs();
        let ra = a.half[0] * abs_r[0][j] + a.half[1] * abs_r[1][j] + a.half[2] * abs_r[2][j];
        if proj > ra + rb {
            return false;
        }
    }

    // 교차축 9개 (A_i x B_j)
    let ta = [
        t[0] * a.axes[0][0] + t[1] * a.axes[0][1] + t[2] * a.axes[0][2],
        t[0] * a.axes[1][0] + t[1] * a.axes[1][1] + t[2] * a.axes[1][2],
        t[0] * a.axes[2][0] + t[1] * a.axes[2][1] + t[2] * a.axes[2][2],
    ];
    for i in 0..3 {
        let i1 = (i + 1) % 3;
        let i2 = (i + 2) % 3;
        for j in 0..3 {
            let j1 = (j + 1) % 3;
            let j2 = (j + 2) % 3;
            let proj = (ta[i2] * r[i1][j] - ta[i1] * r[i2][j]).abs();
            let ra = a.half[i1] * abs_r[i2][j] + a.half[i2] * abs_r[i1][j];
            let rb = b.half[j1] * abs_r[i][j2] + b.half[j2] * abs_r[i][j1];
            if proj > ra + rb {
                return false;
            }
        }
    }
    true
}

/// 3D TRS 배치(위치+쿼터니언+스케일)를 열-우선 4x4 행렬로 변환하고 15축 SAT OBB 겹침을 판정한다.
pub fn batch_transform_and_obb_3d(
    transforms_soa: &mut [f32],
    half_extents_soa: &[f32],
    count: usize,
    snap_ground: bool,
    out_mats4x4: &mut [f32],
    out_overlap_flags: &mut [u32],
) -> Result<u32, DrawingCoreError> {
    let expected_tr = count * BATCH_TRS_IN_STRIDE;
    if transforms_soa.len() < expected_tr {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_tr,
            actual: transforms_soa.len(),
        });
    }
    let expected_he = count * BATCH_HALF_EXTENTS_STRIDE;
    if half_extents_soa.len() < expected_he {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_he,
            actual: half_extents_soa.len(),
        });
    }
    let expected_mats = count * BATCH_MAT4_OUT_STRIDE;
    if out_mats4x4.len() < expected_mats {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_mats,
            actual: out_mats4x4.len(),
        });
    }
    if out_overlap_flags.len() < count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: count,
            actual: out_overlap_flags.len(),
        });
    }

    out_overlap_flags[..count].fill(0);
    if count == 0 {
        return Ok(0);
    }

    let read_obb = |flat: &[f32], idx: usize| -> Obb3D {
        let base = idx * OBB3D_FLAT_STRIDE;
        Obb3D {
            center: [flat[base], flat[base + 1], flat[base + 2]],
            axes: [
                [flat[base + 3], flat[base + 4], flat[base + 5]],
                [flat[base + 6], flat[base + 7], flat[base + 8]],
                [flat[base + 9], flat[base + 10], flat[base + 11]],
            ],
            half: [flat[base + 12], flat[base + 13], flat[base + 14]],
        }
    };

    let overlap_pairs = crate::scratch_arena::with_kernel_scratch_result(|pool| {
        let flat_obbs = pool.slice_f32_a(count * OBB3D_FLAT_STRIDE, false);
        for i in 0..count {
            let tb = i * BATCH_TRS_IN_STRIDE;
            let hb = i * BATCH_HALF_EXTENTS_STRIDE;
            let mb = i * BATCH_MAT4_OUT_STRIDE;

            let tx = safe_finite(transforms_soa[tb], 0.0);
            let mut ty = safe_finite(transforms_soa[tb + 1], 0.0);
            let tz = safe_finite(transforms_soa[tb + 2], 0.0);
            let (qx, qy, qz, qw) = normalize_quat(
                transforms_soa[tb + 3],
                transforms_soa[tb + 4],
                transforms_soa[tb + 5],
                transforms_soa[tb + 6],
            );
            let sx = safe_finite(transforms_soa[tb + 7], 1.0).clamp(0.05, 25.0);
            let sy = safe_finite(transforms_soa[tb + 8], 1.0).clamp(0.05, 25.0);
            let sz = safe_finite(transforms_soa[tb + 9], 1.0).clamp(0.05, 25.0);

            let xx = qx * qx;
            let yy = qy * qy;
            let zz = qz * qz;
            let xy = qx * qy;
            let xz = qx * qz;
            let yz = qy * qz;
            let wx = qw * qx;
            let wy = qw * qy;
            let wz = qw * qz;

            let ax0 = [1.0 - 2.0 * (yy + zz), 2.0 * (xy + wz), 2.0 * (xz - wy)];
            let ax1 = [2.0 * (xy - wz), 1.0 - 2.0 * (xx + zz), 2.0 * (yz + wx)];
            let ax2 = [2.0 * (xz + wy), 2.0 * (yz - wx), 1.0 - 2.0 * (xx + yy)];

            let hx = safe_finite(half_extents_soa[hb], 0.35).abs().max(0.02) * sx;
            let hy = safe_finite(half_extents_soa[hb + 1], 0.85).abs().max(0.02) * sy;
            let hz = safe_finite(half_extents_soa[hb + 2], 0.25).abs().max(0.02) * sz;

            if snap_ground {
                let extent_y = ax0[1].abs() * hx + ax1[1].abs() * hy + ax2[1].abs() * hz;
                ty = extent_y;
                transforms_soa[tb + 1] = ty;
            }

            // 열-우선 4x4 행렬 기록
            out_mats4x4[mb] = ax0[0] * sx;
            out_mats4x4[mb + 1] = ax0[1] * sx;
            out_mats4x4[mb + 2] = ax0[2] * sx;
            out_mats4x4[mb + 3] = 0.0;
            out_mats4x4[mb + 4] = ax1[0] * sy;
            out_mats4x4[mb + 5] = ax1[1] * sy;
            out_mats4x4[mb + 6] = ax1[2] * sy;
            out_mats4x4[mb + 7] = 0.0;
            out_mats4x4[mb + 8] = ax2[0] * sz;
            out_mats4x4[mb + 9] = ax2[1] * sz;
            out_mats4x4[mb + 10] = ax2[2] * sz;
            out_mats4x4[mb + 11] = 0.0;
            out_mats4x4[mb + 12] = tx;
            out_mats4x4[mb + 13] = ty;
            out_mats4x4[mb + 14] = tz;
            out_mats4x4[mb + 15] = 1.0;

            let base = i * OBB3D_FLAT_STRIDE;
            flat_obbs[base] = tx;
            flat_obbs[base + 1] = ty;
            flat_obbs[base + 2] = tz;
            flat_obbs[base + 3..base + 6].copy_from_slice(&ax0);
            flat_obbs[base + 6..base + 9].copy_from_slice(&ax1);
            flat_obbs[base + 9..base + 12].copy_from_slice(&ax2);
            flat_obbs[base + 12] = hx;
            flat_obbs[base + 13] = hy;
            flat_obbs[base + 14] = hz;
        }

        let mut pairs = 0_u32;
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
    Ok(overlap_pairs)
}

/// 2D 스트로크/경로 Catmull-Rom 곡선 보간 (출력 포인트 수 반환).
pub fn interpolate_stroke_catmull_rom_2d(
    ctrl_xy: &[f32],
    point_count: usize,
    subdiv_per_seg: usize,
    out_xy: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    if point_count < 2 || subdiv_per_seg == 0 {
        return Err(DrawingCoreError::InvalidParameter {
            name: "stroke_interpolation_params",
        });
    }
    let expected_in = point_count * 2;
    if ctrl_xy.len() < expected_in {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_in,
            actual: ctrl_xy.len(),
        });
    }
    let out_pts = (point_count - 1) * subdiv_per_seg + 1;
    let needed_out = out_pts * 2;
    if out_xy.len() < needed_out {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: needed_out,
            actual: out_xy.len(),
        });
    }

    let pt = |idx: isize| -> (f32, f32) {
        let clamped = idx.clamp(0, (point_count - 1) as isize) as usize;
        (
            safe_finite(ctrl_xy[clamped * 2], 0.0),
            safe_finite(ctrl_xy[clamped * 2 + 1], 0.0),
        )
    };

    let mut write_idx = 0_usize;
    for seg in 0..(point_count - 1) {
        let (x0, y0) = pt(seg as isize - 1);
        let (x1, y1) = pt(seg as isize);
        let (x2, y2) = pt(seg as isize + 1);
        let (x3, y3) = pt(seg as isize + 2);
        let steps = if seg + 1 == point_count - 1 {
            subdiv_per_seg + 1
        } else {
            subdiv_per_seg
        };
        for s in 0..steps {
            let t = (s as f32) / (subdiv_per_seg as f32);
            let t2 = t * t;
            let t3 = t2 * t;
            let x = 0.5
                * ((2.0 * x1)
                    + (-x0 + x2) * t
                    + (2.0 * x0 - 5.0 * x1 + 4.0 * x2 - x3) * t2
                    + (-x0 + 3.0 * x1 - 3.0 * x2 + x3) * t3);
            let y = 0.5
                * ((2.0 * y1)
                    + (-y0 + y2) * t
                    + (2.0 * y0 - 5.0 * y1 + 4.0 * y2 - y3) * t2
                    + (-y0 + 3.0 * y1 - 3.0 * y2 + y3) * t3);
            out_xy[write_idx * 2] = x;
            out_xy[write_idx * 2 + 1] = y;
            write_idx += 1;
        }
    }
    Ok(write_idx)
}

/// 2D 공간 해시 버킷 필터 + 거리순 히트 테스트 (Zero-HashMap 평탄 버킷 인덱스).
pub fn spatial_hash_hit_test_2d(
    points_xy: &[f32],
    point_count: usize,
    qx: f32,
    qy: f32,
    radius: f32,
    cell_size: f32,
    out_indices: &mut [u32],
) -> Result<usize, DrawingCoreError> {
    let expected = point_count * 2;
    if points_xy.len() < expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected,
            actual: points_xy.len(),
        });
    }
    if point_count == 0 || !qx.is_finite() || !qy.is_finite() || !radius.is_finite() || radius < 0.0
    {
        return Ok(0);
    }
    let cell = safe_finite(cell_size, radius.max(1.0)).max(1e-3);
    let min_cx = ((qx - radius) / cell).floor() as i32;
    let max_cx = ((qx + radius) / cell).floor() as i32;
    let min_cy = ((qy - radius) / cell).floor() as i32;
    let max_cy = ((qy + radius) / cell).floor() as i32;
    let r_sq = radius * radius;

    let write_count = crate::scratch_arena::with_kernel_scratch_result(|pool| {
        let packed = pool.slice_u64_a(point_count, false);
        let mut match_len = 0usize;
        for i in 0..point_count {
            let px = safe_finite(points_xy[i * 2], 0.0);
            let py = safe_finite(points_xy[i * 2 + 1], 0.0);
            let cx = (px / cell).floor() as i32;
            let cy = (py / cell).floor() as i32;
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
    Ok(write_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_slab_pool_allocates_aligned_and_resets_without_realloc() {
        let mut pool = RingSlabPool::with_capacity(4096);
        let (off0, len0) = pool.alloc_range(64, 32).expect("first slab alloc");
        assert_eq!(off0, 0);
        assert_eq!(len0, 64);
        let (off1, _) = pool.alloc_range(128, 64).expect("second slab alloc");
        assert_eq!(off1 % 64, 0);
        assert!(pool.used_bytes() >= 192);
        pool.reset();
        assert_eq!(pool.used_bytes(), 0);
        assert!(pool.alloc_range(8192, 16).is_none());
    }

    #[test]
    fn batch_transform_and_obb_3d_detects_rotated_overlap_and_snaps_floor() {
        let s45 = core::f32::consts::FRAC_1_SQRT_2;
        let mut trs = vec![
            0.0, 2.0, 0.0, 0.0, s45, 0.0, s45, 1.0, 1.0, 1.0, 0.3, 2.0, 0.0, 0.0, 0.0, 0.0, 1.0,
            1.0, 1.0, 1.0,
        ];
        let he = vec![0.4, 0.9, 0.3, 0.4, 0.9, 0.3];
        let mut mats = vec![0.0_f32; 32];
        let mut flags = vec![0_u32; 2];

        let overlaps = batch_transform_and_obb_3d(&mut trs, &he, 2, true, &mut mats, &mut flags)
            .expect("OBB eval should succeed");
        assert_eq!(overlaps, 1);
        assert_eq!(flags, [1, 1]);
        assert!((trs[1] - 0.9).abs() < 1e-4);
        assert!((mats[15] - 1.0).abs() < 1e-6);
    }

    #[test]
    fn catmull_rom_and_spatial_hash_hit_test_work_accurately() {
        let ctrl = [0.0_f32, 0.0, 10.0, 5.0, 20.0, 0.0];
        let mut out_xy = vec![0.0_f32; 18];
        let n = interpolate_stroke_catmull_rom_2d(&ctrl, 3, 4, &mut out_xy).expect("interp");
        assert_eq!(n, 9);
        assert!((out_xy[0] - 0.0).abs() < 1e-5);
        assert!((out_xy[16] - 20.0).abs() < 1e-5);

        let mut hits = vec![0_u32; 4];
        let hit_n =
            spatial_hash_hit_test_2d(&out_xy, n, 10.0, 5.0, 2.5, 4.0, &mut hits).expect("hit");
        assert!(hit_n >= 1);
        assert_eq!(hits[0], 4);
    }

    #[test]
    fn frame_slab_target_overflow_never_aliases_and_grows_after_reset() {
        let mut pool = RingSlabPool::with_capacity(4096);
        let first = pool.alloc_frame_target(3072, 16);
        assert_eq!(first, Some(FrameSlabTarget::Primary(0)));
        let base_before = pool.slice_mut_ptr_parts().0;

        let second = pool.alloc_frame_target(2048, 32);
        assert!(matches!(
            second,
            Some(FrameSlabTarget::Overflow { chunk_idx: 0, .. })
        ));
        assert_eq!(pool.slice_mut_ptr_parts().0, base_before);
        assert!(pool.used_bytes() >= 5120);

        pool.reset();
        assert_eq!(pool.used_bytes(), 0);
        assert!(pool.capacity() >= 5120);
        assert_eq!(
            pool.alloc_frame_target(4096, 16),
            Some(FrameSlabTarget::Primary(0))
        );
    }
}
