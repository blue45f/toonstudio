//! VRM 의상-신체 바운딩 캡슐 관통 탐지 · 2mm Push-Out 가드 SIMD128(`f32x4`) 커널 (Export #61).
//!
//! `apps/web/src/domains/creator/vrm/vrm-anatomy-garment-guard.ts::detectAndGuardGarmentCapsuleClipping`
//! 와 0-ULP 결정론(`f32x4` 4캡슐 SoA 확장 AABB 브로드페이즈 + `f64` 정확 축 투영 `hypot3_f64`,
//! `1e-5` 중심축 퇴화 법선 폴백, `as f32` 쓰기, 비트셋 기반 고유 정점·캡슐별 첫 충돌 순서 집계)으로 일치한다.
//! 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use alloc::vec;

use crate::scalar_clamp_sort::{clamp_f64, copy_slice_prefix};
use crate::simd_math::hypot3_f64;
use crate::xpbd_cloth_capsules::all_finite_f32;
use crate::Scene3dKernelError;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f32x4, f32x4_ge, f32x4_le, f32x4_splat, i32x4_bitmask, v128_and};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f32x4, f32x4_ge, f32x4_le, f32x4_splat, i32x4_bitmask, v128_and};

/// 캡슐 1개당 입력 `f64` 스트라이드: `[sx, sy, sz, ex, ey, ez, radius]`.
pub const VRM_GUARD_CAPSULE_F64_STRIDE: usize = 7;
/// 캡슐 1개당 출력 메트릭 `f64` 스트라이드: `[max_penetration_m, max_push_m]`.
pub const VRM_GUARD_CAP_METRIC_STRIDE: usize = 2;
/// 전역 요약 `u32` 길이: `[penetrated_count, pushed_count, remaining_penetration_count]`.
pub const VRM_GUARD_SUMMARY_U32_LEN: usize = 3;
/// 캡슐별 고유 정점 비트셋 워드 상한 (`1,048,576 × 8 B = 8 MiB`).
const MAX_BITSET_WORDS: usize = 1_048_576;
/// 내부 활성 캡슐 `f64` 스트라이드: `[sx,sy,sz, abx,aby,abz, ab_len_sq, radius, req_r, req_thresh, pfx,pfy,pfz]`.
const ACT_F64_STRIDE: usize = 13;
/// 내부 4-캡슐 SoA AABB `f32` 스트라이드: `[minX*4, maxX*4, minY*4, maxY*4, minZ*4, maxZ*4]`.
const BLK_F32_STRIDE: usize = 24;

#[inline(never)]
fn perp_fallback_normal(ab: [f64; 3]) -> [f64; 3] {
    let axis_len = hypot3_f64(ab[0], ab[1], ab[2]);
    if axis_len < 1e-8 {
        return [0.0, 0.0, 1.0];
    }
    let (ux, uy, uz) = (ab[0] / axis_len, ab[1] / axis_len, ab[2] / axis_len);
    let (ref_x, ref_z) = if uz.abs() < 0.9 {
        (0.0, 1.0)
    } else {
        (1.0, 0.0)
    };
    let (cx, cy, cz) = (uy * ref_z, uz * ref_x - ux * ref_z, -uy * ref_x);
    let c_len = hypot3_f64(cx, cy, cz);
    if c_len > 1e-8 {
        [cx / c_len, cy / c_len, cz / c_len]
    } else {
        [0.0, 0.0, 1.0]
    }
}

#[inline(never)]
fn aabb_contains_4_f32(px: f32, py: f32, pz: f32, b: &[f32; BLK_F32_STRIDE]) -> u8 {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let vx = f32x4_splat(px);
        let vy = f32x4_splat(py);
        let vz = f32x4_splat(pz);
        let mx = v128_and(
            f32x4_ge(vx, f32x4(b[0], b[1], b[2], b[3])),
            f32x4_le(vx, f32x4(b[4], b[5], b[6], b[7])),
        );
        let my = v128_and(
            f32x4_ge(vy, f32x4(b[8], b[9], b[10], b[11])),
            f32x4_le(vy, f32x4(b[12], b[13], b[14], b[15])),
        );
        let mz = v128_and(
            f32x4_ge(vz, f32x4(b[16], b[17], b[18], b[19])),
            f32x4_le(vz, f32x4(b[20], b[21], b[22], b[23])),
        );
        i32x4_bitmask(v128_and(v128_and(mx, my), mz))
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let mut mask = 0u8;
        for lane in 0..4 {
            if px >= b[lane]
                && px <= b[4 + lane]
                && py >= b[8 + lane]
                && py <= b[12 + lane]
                && pz >= b[16 + lane]
                && pz <= b[20 + lane]
            {
                mask |= 1u8 << lane;
            }
        }
        mask
    }
}

#[inline(never)]
fn axis_projection_into(
    px: f64,
    py: f64,
    pz: f64,
    cap: &[f64; ACT_F64_STRIDE],
    out: &mut [f64; 6],
) -> f64 {
    let t = if cap[6] > 1e-12 {
        let dot = (px - cap[0]) * cap[3] + (py - cap[1]) * cap[4] + (pz - cap[2]) * cap[5];
        clamp_f64(dot / cap[6], 0.0, 1.0)
    } else {
        0.0
    };
    out[0] = cap[0] + cap[3] * t;
    out[1] = cap[1] + cap[4] * t;
    out[2] = cap[2] + cap[5] * t;
    out[3] = px - out[0];
    out[4] = py - out[1];
    out[5] = pz - out[2];
    hypot3_f64(out[3], out[4], out[5])
}

#[inline(never)]
fn in_union(px: f32, py: f32, pz: f32, lo: &[f32; 3], hi: &[f32; 3]) -> bool {
    px >= lo[0] && px <= hi[0] && py >= lo[1] && py <= hi[1] && pz >= lo[2] && pz <= hi[2]
}

#[inline]
fn set_bit(words: &mut [u64], base: usize, idx: usize) {
    words[base + (idx >> 6)] |= 1u64 << (idx & 63);
}

#[inline(never)]
fn count_bits(words: &[u64]) -> u32 {
    let mut sum = 0u32;
    for &w in words {
        sum += w.count_ones();
    }
    sum
}

/// 의상 정점 버퍼와 신체 바운딩 캡슐 집합의 관통을 탐지하고 표면 바깥 `push_out_offset_m` 위치로 밀어낸다.
///
/// 오류 시 모든 출력 버퍼를 전혀 변경하지 않는다(0-mutation fail-closed).
#[allow(clippy::too_many_arguments)]
pub fn vrm_guard_garment_capsule_clipping_f32(
    in_positions: &[f32],
    garment_normals: Option<&[f32]>,
    capsules_f64: &[f64],
    push_out_offset_m: f64,
    max_iterations: u32,
    out_positions: &mut [f32],
    out_cap_counts: &mut [u32],
    out_cap_order: &mut [u32],
    out_cap_metrics_f64: &mut [f64],
    out_summary_u32: &mut [u32],
    out_max_pen_f64: &mut [f64],
) -> Result<usize, Scene3dKernelError> {
    if !in_positions.len().is_multiple_of(3)
        || out_positions.len() != in_positions.len()
        || !capsules_f64
            .len()
            .is_multiple_of(VRM_GUARD_CAPSULE_F64_STRIDE)
        || out_summary_u32.len() < VRM_GUARD_SUMMARY_U32_LEN
        || out_max_pen_f64.is_empty()
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let vertex_count = in_positions.len() / 3;
    let cap_count = capsules_f64.len() / VRM_GUARD_CAPSULE_F64_STRIDE;
    if out_cap_counts.len() != cap_count
        || out_cap_order.len() != cap_count
        || out_cap_metrics_f64.len() != cap_count * VRM_GUARD_CAP_METRIC_STRIDE
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(nrm) = garment_normals {
        if !nrm.len().is_multiple_of(3) || nrm.len() > in_positions.len() || !all_finite_f32(nrm) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    if !push_out_offset_m.is_finite()
        || push_out_offset_m < 0.0
        || max_iterations.wrapping_sub(1) >= 8
        || !all_finite_f32(in_positions)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    // 모든 캡슐 유효성과 비트셋 예산을 Vec 할당 전에 검증해 중복 RawVec::drop 경로를 제거한다.
    let mut active_count = 0usize;
    for c in capsules_f64.as_chunks::<VRM_GUARD_CAPSULE_F64_STRIDE>().0 {
        let radius = c[6];
        if !radius.is_finite() || radius <= 0.0 {
            continue;
        }
        let ab = [c[3] - c[0], c[4] - c[1], c[5] - c[2]];
        if !(c[0].is_finite()
            && c[1].is_finite()
            && c[2].is_finite()
            && c[3].is_finite()
            && c[4].is_finite()
            && c[5].is_finite()
            && (ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]).is_finite()
            && (radius + push_out_offset_m).is_finite())
        {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        active_count += 1;
    }
    let words = vertex_count.div_ceil(64);
    let total_words = if words == 0 {
        0
    } else if active_count + 2 > MAX_BITSET_WORDS / words {
        return Err(Scene3dKernelError::BudgetExceeded);
    } else {
        (active_count + 2) * words
    };

    copy_slice_prefix(out_positions, in_positions);
    out_cap_counts.fill(0);
    out_cap_order.fill(0);
    out_cap_metrics_f64.fill(0.0);
    out_summary_u32[0..3].fill(0);
    out_max_pen_f64[0] = 0.0;
    if vertex_count == 0 || active_count == 0 {
        return Ok(vertex_count);
    }

    let groups = active_count.div_ceil(4);
    let mut act_f64 = vec![0.0_f64; active_count * ACT_F64_STRIDE];
    let mut act_orig = vec![0u32; active_count];
    let mut blocks = vec![f32::INFINITY; groups * BLK_F32_STRIDE];
    for blk in blocks.as_chunks_mut::<BLK_F32_STRIDE>().0 {
        for axis in 0..3 {
            let off = axis * 8 + 4;
            blk[off] = f32::NEG_INFINITY;
            blk[off + 1] = f32::NEG_INFINITY;
            blk[off + 2] = f32::NEG_INFINITY;
            blk[off + 3] = f32::NEG_INFINITY;
        }
    }
    let mut union_min = [f32::INFINITY; 3];
    let mut union_max = [f32::NEG_INFINITY; 3];
    let mut act_idx = 0usize;
    let blk_mut = blocks.as_chunks_mut::<BLK_F32_STRIDE>().0;
    let cap_mut = act_f64.as_chunks_mut::<ACT_F64_STRIDE>().0;
    for (orig_idx, c) in capsules_f64
        .as_chunks::<VRM_GUARD_CAPSULE_F64_STRIDE>()
        .0
        .iter()
        .enumerate()
    {
        let radius = c[6];
        if !radius.is_finite() || radius <= 0.0 {
            continue;
        }
        let ab = [c[3] - c[0], c[4] - c[1], c[5] - c[2]];
        let ab_len_sq = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
        let required_r = radius + push_out_offset_m;
        let blk = &mut blk_mut[act_idx >> 2];
        let lane = act_idx & 3;
        for axis in 0..3 {
            let mn = c[axis].min(c[3 + axis]) - required_r;
            let mx = c[axis].max(c[3 + axis]) + required_r;
            let pad = (mn.abs().max(mx.abs()) * 1e-5) + 1e-4;
            let (lo, hi) = ((mn - pad) as f32, (mx + pad) as f32);
            blk[axis * 8 + lane] = lo;
            blk[axis * 8 + 4 + lane] = hi;
            if lo < union_min[axis] {
                union_min[axis] = lo;
            }
            if hi > union_max[axis] {
                union_max[axis] = hi;
            }
        }
        let pf = perp_fallback_normal(ab);
        cap_mut[act_idx] = [
            c[0],
            c[1],
            c[2],
            ab[0],
            ab[1],
            ab[2],
            ab_len_sq,
            radius,
            required_r,
            required_r - 1e-7,
            pf[0],
            pf[1],
            pf[2],
        ];
        act_orig[act_idx] = orig_idx as u32;
        act_idx += 1;
    }

    let blk_chunks = blocks.as_chunks::<BLK_F32_STRIDE>().0;
    let cap_chunks = act_f64.as_chunks::<ACT_F64_STRIDE>().0;
    let mut bits = vec![0u64; total_words];
    let mut max_pen_depth = 0.0_f64;
    let mut next_order = 1u32;
    let nrm_verts = garment_normals.map_or(0, |n| n.len() / 3);
    let mut proj = [0.0_f64; 6];

    for _iter in 0..max_iterations {
        let mut any_moved = false;
        for v in 0..vertex_count {
            let i3 = v * 3;
            let (mut px, mut py, mut pz) = (
                out_positions[i3],
                out_positions[i3 + 1],
                out_positions[i3 + 2],
            );
            if !in_union(px, py, pz, &union_min, &union_max) {
                continue;
            }
            for (g, blk) in blk_chunks.iter().enumerate() {
                let mut mask = aabb_contains_4_f32(px, py, pz, blk);
                while mask != 0 {
                    let lane = mask.trailing_zeros() as usize;
                    mask &= mask - 1;
                    let a_idx = g * 4 + lane;
                    let cap = &cap_chunks[a_idx];
                    let dist = axis_projection_into(
                        f64::from(px),
                        f64::from(py),
                        f64::from(pz),
                        cap,
                        &mut proj,
                    );
                    if dist >= cap[9] {
                        continue;
                    }
                    let normal = if dist > 1e-5 {
                        [proj[3] / dist, proj[4] / dist, proj[5] / dist]
                    } else if v < nrm_verts {
                        let nrm = garment_normals.unwrap_or(&[]);
                        let (fx, fy, fz) = (
                            f64::from(nrm[i3]),
                            f64::from(nrm[i3 + 1]),
                            f64::from(nrm[i3 + 2]),
                        );
                        let f_len = hypot3_f64(fx, fy, fz);
                        if f_len > 1e-8 {
                            [fx / f_len, fy / f_len, fz / f_len]
                        } else {
                            [cap[10], cap[11], cap[12]]
                        }
                    } else {
                        [cap[10], cap[11], cap[12]]
                    };

                    let pen_depth = (cap[7] - dist).max(0.0);
                    let push_dist = cap[8] - dist;
                    if pen_depth > 1e-7 {
                        set_bit(&mut bits, 0, v);
                        if pen_depth > max_pen_depth {
                            max_pen_depth = pen_depth;
                        }
                    }
                    set_bit(&mut bits, words, v);

                    px = (proj[0] + normal[0] * cap[8]) as f32;
                    py = (proj[1] + normal[1] * cap[8]) as f32;
                    pz = (proj[2] + normal[2] * cap[8]) as f32;
                    out_positions[i3] = px;
                    out_positions[i3 + 1] = py;
                    out_positions[i3 + 2] = pz;
                    any_moved = true;

                    let orig = act_orig[a_idx] as usize;
                    if out_cap_order[orig] == 0 {
                        out_cap_order[orig] = next_order;
                        next_order += 1;
                    }
                    set_bit(&mut bits, (2 + a_idx) * words, v);
                    let m_off = orig * VRM_GUARD_CAP_METRIC_STRIDE;
                    if pen_depth > out_cap_metrics_f64[m_off] {
                        out_cap_metrics_f64[m_off] = pen_depth;
                    }
                    if push_dist > out_cap_metrics_f64[m_off + 1] {
                        out_cap_metrics_f64[m_off + 1] = push_dist;
                    }

                    if lane < 3 {
                        mask = aabb_contains_4_f32(px, py, pz, blk)
                            & (0x0Fu8 & !((1u8 << (lane + 1)) - 1));
                    }
                }
            }
        }
        if !any_moved {
            break;
        }
    }

    let mut remaining = 0u32;
    for v in 0..vertex_count {
        let i3 = v * 3;
        let (px, py, pz) = (
            out_positions[i3],
            out_positions[i3 + 1],
            out_positions[i3 + 2],
        );
        if !in_union(px, py, pz, &union_min, &union_max) {
            continue;
        }
        'cap_check: for (g, blk) in blk_chunks.iter().enumerate() {
            let mut mask = aabb_contains_4_f32(px, py, pz, blk);
            while mask != 0 {
                let lane = mask.trailing_zeros() as usize;
                mask &= mask - 1;
                let cap = &cap_chunks[g * 4 + lane];
                if axis_projection_into(f64::from(px), f64::from(py), f64::from(pz), cap, &mut proj)
                    - cap[7]
                    < -1e-4
                {
                    remaining += 1;
                    break 'cap_check;
                }
            }
        }
    }

    for (act_idx, &orig) in act_orig.iter().enumerate() {
        let c_base = (2 + act_idx) * words;
        out_cap_counts[orig as usize] = count_bits(&bits[c_base..c_base + words]);
    }
    out_summary_u32[0] = count_bits(&bits[0..words]);
    out_summary_u32[1] = count_bits(&bits[words..words * 2]);
    out_summary_u32[2] = remaining;
    out_max_pen_f64[0] = max_pen_depth;
    Ok(vertex_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pushes_penetrating_and_centerline_vertices_and_fails_closed_without_mutation() {
        let pos = [
            0.1_f32, 1.2, 0.0, 0.1205, 1.2, 0.0, 0.15, 1.2, 0.0, 0.0, 1.2, 0.0,
        ];
        let nrm = [
            0.0_f32, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0,
        ];
        let cap = [0.0_f64, 1.0, 0.0, 0.0, 1.4, 0.0, 0.12];
        let mut out_pos = [99.0_f32; 12];
        let mut c_cnt = [7u32; 1];
        let mut c_ord = [7u32; 1];
        let mut c_met = [7.0_f64; 2];
        let mut sum = [7u32; 3];
        let mut max_p = [7.0_f64; 1];

        assert_eq!(
            vrm_guard_garment_capsule_clipping_f32(
                &pos,
                Some(&nrm),
                &cap,
                f64::NAN,
                3,
                &mut out_pos,
                &mut c_cnt,
                &mut c_ord,
                &mut c_met,
                &mut sum,
                &mut max_p,
            ),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert!(out_pos.iter().all(|&v| v == 99.0) && sum == [7, 7, 7]);

        assert_eq!(
            vrm_guard_garment_capsule_clipping_f32(
                &pos,
                Some(&nrm),
                &cap,
                0.002,
                3,
                &mut out_pos,
                &mut c_cnt,
                &mut c_ord,
                &mut c_met,
                &mut sum,
                &mut max_p,
            )
            .unwrap(),
            4,
        );
        assert_eq!(sum, [2, 3, 0]);
        assert_eq!(c_cnt, [3]);
        assert_eq!(c_ord, [1]);
        assert!((out_pos[0] - 0.122).abs() < 1e-6);
        assert!((out_pos[3] - 0.122).abs() < 1e-6);
        assert_eq!(out_pos[6], 0.15);
        assert!((out_pos[11] - 0.122).abs() < 1e-6);
    }
}
