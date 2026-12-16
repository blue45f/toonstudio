#![forbid(unsafe_code)]
//! AABB 겹침 스윕, Barry-Goldman Centripetal Catmull-Rom 배치 보간, Slice-by-8 IEEE CRC-32 커널.

use crate::auto_color_regions::WorkflowKernelError;
use crate::scratch_pool::with_workflow_scratch_result;
use crate::simd_ops::eval_catmull_rom_sample_dispatch;

const CRC32_IEEE_POLY: u32 = 0xEDB8_8320;
const SWEEP_PRUNE_THRESHOLD: usize = 32;

const fn build_crc32_tables() -> [[u32; 256]; 8] {
    let mut tables = [[0u32; 256]; 8];
    let mut i = 0usize;
    while i < 256 {
        let mut crc = i as u32;
        let mut bit = 0u32;
        while bit < 8 {
            crc = if (crc & 1) != 0 {
                CRC32_IEEE_POLY ^ (crc >> 1)
            } else {
                crc >> 1
            };
            bit += 1;
        }
        tables[0][i] = crc;
        i += 1;
    }
    let mut k = 1usize;
    while k < 8 {
        let mut j = 0usize;
        while j < 256 {
            let prev = tables[k - 1][j];
            tables[k][j] = (prev >> 8) ^ tables[0][(prev & 0xFF) as usize];
            j += 1;
        }
        k += 1;
    }
    tables
}

const CRC32_TABLES: [[u32; 256]; 8] = build_crc32_tables();

/// Slice-by-8 IEEE 802.3 CRC-32 업데이트 (`seed_crc` 이어받기 지원).
pub fn crc32_ieee_slice(data: &[u8], seed_crc: u32) -> u32 {
    if data.is_empty() {
        return seed_crc;
    }
    let mut crc = !seed_crc;
    let (chunks, remainder) = data.as_chunks::<8>();
    for chunk in chunks {
        let d0 = u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]) ^ crc;
        let d1 = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        crc = CRC32_TABLES[7][(d0 & 0xFF) as usize]
            ^ CRC32_TABLES[6][((d0 >> 8) & 0xFF) as usize]
            ^ CRC32_TABLES[5][((d0 >> 16) & 0xFF) as usize]
            ^ CRC32_TABLES[4][(d0 >> 24) as usize]
            ^ CRC32_TABLES[3][(d1 & 0xFF) as usize]
            ^ CRC32_TABLES[2][((d1 >> 8) & 0xFF) as usize]
            ^ CRC32_TABLES[1][((d1 >> 16) & 0xFF) as usize]
            ^ CRC32_TABLES[0][(d1 >> 24) as usize];
    }
    for &byte in remainder {
        let idx = ((crc ^ u32::from(byte)) & 0xFF) as usize;
        crc = (crc >> 8) ^ CRC32_TABLES[0][idx];
    }
    !crc
}

#[inline]
pub(crate) fn sqrt_f64_no_std(v: f64) -> f64 {
    if v <= 0.0 {
        return 0.0;
    }
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        use core::arch::wasm32::*;
        f64x2_extract_lane::<0>(f64x2_sqrt(f64x2_splat(v)))
    }
    #[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
    {
        use core::arch::wasm64::*;
        f64x2_extract_lane::<0>(f64x2_sqrt(f64x2_splat(v)))
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let mut x = f64::from_bits((v.to_bits() >> 1) + 0x1FF8_0000_0000_0000);
        for _ in 0..6 {
            x = 0.5 * (x + v / x);
        }
        x
    }
}

#[derive(Clone, Copy)]
struct ExpandedAabb {
    x0: f64,
    y0: f64,
    x1: f64,
    y1: f64,
}

impl ExpandedAabb {
    #[inline(always)]
    fn overlap_area(self, bx: f32, by: f32, bw: f32, bh: f32) -> Option<f64> {
        if bw <= 0.0 || bh <= 0.0 {
            return None;
        }
        let bx0 = f64::from(bx);
        let by0 = f64::from(by);
        let bx1 = bx0 + f64::from(bw);
        let by1 = by0 + f64::from(bh);
        let ox = self.x1.min(bx1) - self.x0.max(bx0);
        if ox <= 0.0 {
            return None;
        }
        let oy = self.y1.min(by1) - self.y0.max(by0);
        if oy <= 0.0 {
            return None;
        }
        Some(ox * oy)
    }
}

fn validate_rect_slice(rects: &[f32]) -> Result<usize, WorkflowKernelError> {
    if !rects.len().is_multiple_of(4) {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    for &v in rects {
        if !v.is_finite() {
            return Err(WorkflowKernelError::InvalidParameter);
        }
    }
    Ok(rects.len() / 4)
}

/// 후보 사각형(`rects`: `[x, y, w, h, ...]`)과 보호 사각형(`protected`)에 대해
/// 겹침 수(`out_counts`)와 총 겹침 면적(`out_areas`)을 계산한다.
/// `flags == 0`: 보호 사각형과만 비교, `flags == 1`: 보호 사각형 + 다른 후보 사각형(`j != i`) 비교.
pub fn aabb_overlap_sweep(
    rects: &[f32],
    protected: &[f32],
    padding: f32,
    flags: u32,
    mut out_counts: Option<&mut [u32]>,
    mut out_areas: Option<&mut [f32]>,
) -> Result<usize, WorkflowKernelError> {
    if !padding.is_finite() || padding < 0.0 || flags > 1 {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    let rect_count = validate_rect_slice(rects)?;
    let protected_count = validate_rect_slice(protected)?;
    if let Some(ref counts) = out_counts {
        if counts.len() < rect_count {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
    }
    if let Some(ref areas) = out_areas {
        if areas.len() < rect_count {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
    }
    if rect_count == 0 {
        return Ok(0);
    }

    let pad = f64::from(padding);
    let include_self = flags == 1;

    let mut run_sweep = |sorted: Option<&[(f32, usize)]>| -> usize {
        let mut total_overlaps = 0usize;
        for i in 0..rect_count {
            let r_off = i * 4;
            let ax = rects[r_off];
            let ay = rects[r_off + 1];
            let aw = rects[r_off + 2];
            let ah = rects[r_off + 3];
            let mut count = 0u32;
            let mut area_sum = 0.0f64;

            if aw > 0.0 && ah > 0.0 {
                let box_a = ExpandedAabb {
                    x0: f64::from(ax) - pad,
                    y0: f64::from(ay) - pad,
                    x1: f64::from(ax) + f64::from(aw) + pad,
                    y1: f64::from(ay) + f64::from(ah) + pad,
                };

                if let Some(sorted) = sorted {
                    for &(bx, p_idx) in sorted {
                        if f64::from(bx) >= box_a.x1 {
                            break;
                        }
                        let p_off = p_idx * 4;
                        if let Some(area) = box_a.overlap_area(
                            bx,
                            protected[p_off + 1],
                            protected[p_off + 2],
                            protected[p_off + 3],
                        ) {
                            count = count.saturating_add(1);
                            area_sum += area;
                        }
                    }
                } else {
                    for p_idx in 0..protected_count {
                        let p_off = p_idx * 4;
                        if let Some(area) = box_a.overlap_area(
                            protected[p_off],
                            protected[p_off + 1],
                            protected[p_off + 2],
                            protected[p_off + 3],
                        ) {
                            count = count.saturating_add(1);
                            area_sum += area;
                        }
                    }
                }

                if include_self {
                    for j in 0..rect_count {
                        if j == i {
                            continue;
                        }
                        let q_off = j * 4;
                        if let Some(area) = box_a.overlap_area(
                            rects[q_off],
                            rects[q_off + 1],
                            rects[q_off + 2],
                            rects[q_off + 3],
                        ) {
                            count = count.saturating_add(1);
                            area_sum += area;
                        }
                    }
                }
            }

            if let Some(counts) = out_counts.as_deref_mut() {
                counts[i] = count;
            }
            if let Some(areas) = out_areas.as_deref_mut() {
                areas[i] = area_sum as f32;
            }
            total_overlaps = total_overlaps.saturating_add(count as usize);
        }
        total_overlaps
    };

    if protected_count > SWEEP_PRUNE_THRESHOLD {
        with_workflow_scratch_result(|pool| {
            let indices = &mut pool.rect_sort;
            indices.clear();
            if indices.capacity() < protected_count {
                indices
                    .try_reserve(protected_count - indices.capacity())
                    .map_err(|_| WorkflowKernelError::AllocationFailed)?;
            }
            for idx in 0..protected_count {
                indices.push((protected[idx * 4], idx));
            }
            indices.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
            Ok(run_sweep(Some(indices.as_slice())))
        })
    } else {
        Ok(run_sweep(None))
    }
}

#[inline(always)]
fn centripetal_knot_step(ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    let dx = bx - ax;
    let dy = by - ay;
    let dist = sqrt_f64_no_std(dx * dx + dy * dy);
    sqrt_f64_no_std(dist).max(1e-3)
}

/// 4-포인트 세그먼트(`segment_count × 8 f32`: `[p0x,p0y, p1x,p1y, p2x,p2y, p3x,p3y]`)에 대해
/// Barry-Goldman Centripetal Catmull-Rom(`alpha = 0.5`) 보간 좌표를 일괄 계산한다.
pub fn eval_catmull_rom_batch(
    segments: &[f32],
    segment_count: u32,
    steps_per_segment: u32,
    include_endpoint: u32,
    out_xy: &mut [f32],
) -> Result<usize, WorkflowKernelError> {
    if segment_count == 0 || steps_per_segment == 0 {
        return Err(WorkflowKernelError::InvalidDimensions);
    }
    if include_endpoint > 1 {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    let seg_count = segment_count as usize;
    let steps = steps_per_segment as usize;
    let pts_per_seg = steps
        .checked_add(usize::from(include_endpoint != 0))
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    let required_in = seg_count
        .checked_mul(8)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    let total_points = seg_count
        .checked_mul(pts_per_seg)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    let required_out = total_points
        .checked_mul(2)
        .ok_or(WorkflowKernelError::InvalidDimensions)?;
    if segments.len() < required_in || out_xy.len() < required_out {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    for &v in &segments[..required_in] {
        if !v.is_finite() {
            return Err(WorkflowKernelError::InvalidParameter);
        }
    }

    let inv_steps = 1.0_f64 / (steps as f64);
    let mut write_idx = 0usize;

    for seg in 0..seg_count {
        let base = seg * 8;
        let (p0x, p0y) = (f64::from(segments[base]), f64::from(segments[base + 1]));
        let (p1x, p1y) = (f64::from(segments[base + 2]), f64::from(segments[base + 3]));
        let (p2x, p2y) = (f64::from(segments[base + 4]), f64::from(segments[base + 5]));
        let (p3x, p3y) = (f64::from(segments[base + 6]), f64::from(segments[base + 7]));

        let t0 = 0.0_f64;
        let t1 = t0 + centripetal_knot_step(p0x, p0y, p1x, p1y);
        let t2 = t1 + centripetal_knot_step(p1x, p1y, p2x, p2y);
        let t3 = t2 + centripetal_knot_step(p2x, p2y, p3x, p3y);
        let span = t2 - t1;

        for i in 0..pts_per_seg {
            let t = t1 + ((i as f64) * inv_steps) * span;
            let [cx, cy] = eval_catmull_rom_sample_dispatch(
                [p0x, p0y],
                [p1x, p1y],
                [p2x, p2y],
                [p3x, p3y],
                t0,
                t1,
                t2,
                t3,
                t,
            );
            out_xy[write_idx] = cx;
            out_xy[write_idx + 1] = cy;
            write_idx += 2;
        }
    }

    Ok(total_points)
}
