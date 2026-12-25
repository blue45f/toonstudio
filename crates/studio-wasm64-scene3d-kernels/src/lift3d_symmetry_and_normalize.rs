//! Lift3D 좌우대칭 축 탐색·대칭 높이 혼합·카드 깊이 간격·위치 정규화 커널.

#![forbid(unsafe_code)]

use alloc::vec::Vec;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{
    f64x2, f64x2_abs, f64x2_extract_lane, f64x2_lt, f64x2_mul, f64x2_pmax, f64x2_pmin, f64x2_splat,
    f64x2_sub, i32x4, i32x4_abs, i32x4_all_true, i32x4_bitmask, i32x4_extract_lane, i32x4_ge,
    i32x4_gt, i32x4_ne, i32x4_splat, i32x4_sub, u8x16, u8x16_bitmask, u8x16_eq, u8x16_splat,
    v128_and,
};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{
    f64x2, f64x2_abs, f64x2_extract_lane, f64x2_lt, f64x2_mul, f64x2_pmax, f64x2_pmin, f64x2_splat,
    f64x2_sub, i32x4, i32x4_abs, i32x4_all_true, i32x4_bitmask, i32x4_extract_lane, i32x4_ge,
    i32x4_gt, i32x4_ne, i32x4_splat, i32x4_sub, u8x16, u8x16_bitmask, u8x16_eq, u8x16_splat,
    v128_and,
};

use crate::lift3d_depth_and_symmetry::{
    validate_dims, Lift3dSymmetryResult, AXIS_SPAN_RATIO, AXIS_STEP, LIFT3D_DEFAULT_CONFIDENT_SCORE,
};
use crate::{clamp01_f64, floor_f64, round_js_f64, Scene3dKernelError};

/// 무게중심 기준 `0.5` 간격 IoU(`!inGrid` 합집합 보정 포함)로 최적 좌우대칭 축을 탐색한다.
pub fn find_lift3d_symmetry_axis_f64(
    cells: &[u8],
    width: usize,
    height: usize,
    confident_threshold: f64,
) -> Result<Lift3dSymmetryResult, Scene3dKernelError> {
    let size = validate_dims(width, height)?;
    if cells.len() != size {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let (mut sum_x, mut total_ones) = (0u64, 0usize);
    let (mut min_x, mut max_x, mut min_y, mut max_y) = (width, 0usize, height, 0usize);
    for y in 0..height {
        let row = &cells[y * width..(y + 1) * width];
        for (x, &c) in row.iter().enumerate() {
            if c == 1 {
                sum_x += x as u64;
                total_ones += 1;
                min_x = min_x.min(x);
                max_x = max_x.max(x);
                min_y = min_y.min(y);
                max_y = max_y.max(y);
            }
        }
    }
    if total_ones == 0 {
        return Ok(Lift3dSymmetryResult {
            found: false,
            axis_x: 0.0,
            score: 0.0,
            confident: false,
            applied: false,
        });
    }

    let centroid = (sum_x as f64) / (total_ones as f64);
    let reach = ((max_x - min_x).max(1) as f64 * AXIS_SPAN_RATIO).max(AXIS_STEP);
    let first = (round_js_f64((centroid - reach) / AXIS_STEP) * AXIS_STEP).max(0.0);
    let last = ((width - 1) as f64).min(centroid + reach);

    let (mut best_axis, mut best_score) = (centroid, -1.0_f64);
    let mut k = round_js_f64(first * 2.0) as usize;
    while (k as f64) * 0.5 <= last {
        let (x_min, x_max) = (k.saturating_sub(width - 1), k.min(width - 1));
        let mut intersection = 0usize;
        if x_min <= x_max {
            let span_len = x_max - x_min + 1;
            let (half_pairs, has_mid, mid) =
                (span_len / 2, (span_len & 1) == 1, x_min + span_len / 2);
            for y in min_y..=max_y {
                let row = &cells[y * width..(y + 1) * width];
                let mut pairs = 0usize;
                for p in 0..half_pairs {
                    pairs += usize::from((row[x_min + p] == 1) & (row[x_max - p] == 1));
                }
                intersection += pairs * 2 + usize::from(has_mid && row[mid] == 1);
            }
        }
        // 포함-배제: 격자 밖 거울상 셀의 합집합 보정은 `2 * total_ones - intersection`과 항등.
        let union = 2 * total_ones - intersection;
        let score = if union == 0 {
            0.0
        } else {
            (intersection as f64) / (union as f64)
        };
        if score > best_score {
            best_score = score;
            best_axis = (k as f64) * 0.5;
        }
        k += 1;
    }

    let score = clamp01_f64(best_score);
    let thresh = if confident_threshold.is_finite() {
        confident_threshold
    } else {
        LIFT3D_DEFAULT_CONFIDENT_SCORE
    };
    Ok(Lift3dSymmetryResult {
        found: true,
        axis_x: best_axis,
        score,
        confident: score >= thresh,
        applied: false,
    })
}

/// 지정 축 `axis_x`와 혼합 강도 `strength`로 좌우 높이를 대칭 평균한다(`in_heights == None`이면 제자리).
pub fn apply_lift3d_symmetry_heights_f64(
    cells: &[u8],
    width: usize,
    height: usize,
    in_heights: Option<&[f64]>,
    out_heights: &mut [f64],
    axis_x: f64,
    strength: f64,
) -> Result<bool, Scene3dKernelError> {
    let size = validate_dims(width, height)?;
    if cells.len() != size || out_heights.len() != size {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(src) = in_heights {
        if src.len() != size {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        crate::scalar_clamp_sort::copy_slice_prefix(out_heights, src);
    }
    let mix = clamp01_f64(strength);
    if mix <= 0.0 {
        return Ok(false);
    }
    if !axis_x.is_finite() {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let (one_minus_mix, two_axis) = (1.0 - mix, 2.0 * axis_x);
    if two_axis == floor_f64(two_axis) && two_axis.abs() <= 1.0e9 {
        let k_i = two_axis as isize;
        let max_k = (width - 1).saturating_mul(2) as isize;
        if k_i >= 0 && k_i <= max_k {
            let k = k_i as usize;
            let (x_min, x_max) = (k.saturating_sub(width - 1), k.min(width - 1));
            let span_len = x_max - x_min + 1;
            let (half_pairs, has_mid, mid) =
                (span_len / 2, (span_len & 1) == 1, x_min + span_len / 2);
            for y in 0..height {
                let rs = y * width;
                let (rc, rh) = (&cells[rs..rs + width], &mut out_heights[rs..rs + width]);
                for off in 0..half_pairs {
                    let (lx, rx) = (x_min + off, x_max - off);
                    if rc[lx] != 0 && rc[rx] != 0 {
                        let (hl, hr) = (rh[lx], rh[rx]);
                        let avg = (hl + hr) / 2.0;
                        rh[lx] = hl * one_minus_mix + avg * mix;
                        rh[rx] = hr * one_minus_mix + avg * mix;
                    }
                }
                if has_mid && rc[mid] != 0 {
                    let hm = rh[mid];
                    rh[mid] = hm * one_minus_mix + ((hm + hm) / 2.0) * mix;
                }
            }
        }
    } else {
        let snapshot = out_heights.to_vec();
        for y in 0..height {
            let rs = y * width;
            for x in 0..width {
                if cells[rs + x] == 0 {
                    continue;
                }
                let mx = round_js_f64(two_axis - (x as f64)) as isize;
                if mx < 0 || (mx as usize) >= width || cells[rs + mx as usize] == 0 {
                    continue;
                }
                let hx = snapshot[rs + x];
                let avg = (hx + snapshot[rs + mx as usize]) / 2.0;
                out_heights[rs + x] = hx * one_minus_mix + avg * mix;
            }
        }
    }
    Ok(true)
}

/// 대칭 축 탐색과 조건부 대칭 높이 혼합을 한 번에 수행한다.
#[allow(clippy::too_many_arguments)]
pub fn find_lift3d_symmetry_axis_and_apply_f64(
    cells: &[u8],
    width: usize,
    height: usize,
    in_heights: Option<&[f64]>,
    out_heights: Option<&mut [f64]>,
    strength: f64,
    confident_threshold: f64,
    require_confident: bool,
) -> Result<Lift3dSymmetryResult, Scene3dKernelError> {
    let mut sym = find_lift3d_symmetry_axis_f64(cells, width, height, confident_threshold)?;
    if let Some(out) = out_heights {
        if sym.found && (!require_confident || sym.confident) && strength > 0.0 {
            sym.applied = apply_lift3d_symmetry_heights_f64(
                cells, width, height, in_heights, out, sym.axis_x, strength,
            )?;
        } else if let Some(src) = in_heights {
            if src.len() != out.len() {
                return Err(Scene3dKernelError::BufferLengthMismatch);
            }
            crate::scalar_clamp_sort::copy_slice_prefix(out, src);
        }
    }
    Ok(sym)
}

#[inline(never)]
fn compare_card_owner_strips(
    left: &[i32],
    right: &[i32],
    crossings: &mut u32,
    gaps: &mut u32,
    max_gap: &mut u32,
) {
    #[cfg(all(target_family = "wasm", target_feature = "simd128"))]
    let (a_rem, b_rem) = {
        let (zero, one) = (i32x4_splat(0), i32x4_splat(1));
        let ((ac_all, a_tail), (bc_all, b_tail)) = (left.as_chunks::<4>(), right.as_chunks::<4>());
        for i in 0..ac_all.len() {
            let (ac, bc) = (ac_all[i], bc_all[i]);
            let (va, vb) = (
                i32x4(ac[0], ac[1], ac[2], ac[3]),
                i32x4(bc[0], bc[1], bc[2], bc[3]),
            );
            let cross = v128_and(
                v128_and(i32x4_ge(va, zero), i32x4_ge(vb, zero)),
                i32x4_ne(va, vb),
            );
            let cm = i32x4_bitmask(cross) as u32;
            if cm == 0 {
                continue;
            }
            *crossings += cm.count_ones();
            let dist = i32x4_abs(i32x4_sub(va, vb));
            let mut gm = i32x4_bitmask(v128_and(cross, i32x4_gt(dist, one))) as u32;
            if gm != 0 {
                *gaps += gm.count_ones();
                let ds = [
                    i32x4_extract_lane::<0>(dist) as u32,
                    i32x4_extract_lane::<1>(dist) as u32,
                    i32x4_extract_lane::<2>(dist) as u32,
                    i32x4_extract_lane::<3>(dist) as u32,
                ];
                while gm != 0 {
                    let lane = gm.trailing_zeros() as usize;
                    if ds[lane] > *max_gap {
                        *max_gap = ds[lane];
                    }
                    gm &= gm - 1;
                }
            }
        }
        (a_tail, b_tail)
    };
    #[cfg(not(all(target_family = "wasm", target_feature = "simd128")))]
    let (a_rem, b_rem) = (left, right);

    for i in 0..a_rem.len() {
        let (ha, hb) = (a_rem[i], b_rem[i]);
        if ha >= 0 && hb >= 0 && ha != hb {
            *crossings += 1;
            let dist = ha.abs_diff(hb);
            if dist >= 2 {
                *gaps += 1;
                if dist > *max_gap {
                    *max_gap = dist;
                }
            }
        }
    }
}

/// 시차 카드 배열(`card_count * width * height`)의 인접 카드 경계·깊이 틈(`[crossings, gaps, max_gap]`)을 계산한다.
pub fn count_lift3d_card_depth_gaps(
    cards: &[u8],
    card_count: usize,
    width: usize,
    height: usize,
) -> Result<[u32; 3], Scene3dKernelError> {
    let face_count = validate_dims(width, height)?;
    if face_count > i32::MAX as usize || card_count > i32::MAX as usize {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let total_len = card_count
        .checked_mul(face_count)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if cards.len() != total_len {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if card_count <= 1 {
        return Ok([0, 0, 0]);
    }

    let mut owner = Vec::new();
    owner
        .try_reserve_exact(face_count)
        .map_err(|_| Scene3dKernelError::AllocationFailed)?;
    owner.resize(face_count, -1i32);

    // Pass 1: 소유자 맵 구축 (WASM SIMD128: u8x16_eq + bitmask로 빈 16셀 런 1분기 스킵)
    for card_idx in 0..card_count {
        let present = &cards[card_idx * face_count..(card_idx + 1) * face_count];
        let cid = card_idx as i32;
        #[cfg(all(target_family = "wasm", target_feature = "simd128"))]
        {
            let ones = u8x16_splat(1);
            let (chunks, tail) = present.as_chunks::<16>();
            for (ci, c) in chunks.iter().enumerate() {
                let v = u8x16(
                    c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10], c[11],
                    c[12], c[13], c[14], c[15],
                );
                let mut mask = u8x16_bitmask(u8x16_eq(v, ones)) as u32;
                if mask == 0 {
                    continue;
                }
                let base = ci * 16;
                if mask == 0xFFFF {
                    owner[base..base + 16].fill(cid);
                } else {
                    while mask != 0 {
                        owner[base + mask.trailing_zeros() as usize] = cid;
                        mask &= mask - 1;
                    }
                }
            }
            let tb = chunks.len() * 16;
            for (off, &cell) in tail.iter().enumerate() {
                if cell == 1 {
                    owner[tb + off] = cid;
                }
            }
        }
        #[cfg(not(all(target_family = "wasm", target_feature = "simd128")))]
        for i in 0..face_count {
            if present[i] == 1 {
                owner[i] = cid;
            }
        }
    }

    // Pass 2: 오른쪽·아래 인접 경계 비교
    let (mut crossings, mut gaps, mut max_gap) = (0u32, 0u32, 0u32);
    for y in 0..height {
        let row = &owner[y * width..(y + 1) * width];
        if width > 1 {
            compare_card_owner_strips(
                &row[..width - 1],
                &row[1..width],
                &mut crossings,
                &mut gaps,
                &mut max_gap,
            );
        }
        if y + 1 < height {
            compare_card_owner_strips(
                row,
                &owner[(y + 1) * width..(y + 2) * width],
                &mut crossings,
                &mut gaps,
                &mut max_gap,
            );
        }
    }
    Ok([crossings, gaps, max_gap])
}

/// 인터리브 `f64` 정점 좌표를 `target_height` 기준 균일 스케일·XZ 중심·`y = 0` 접지 정규화한다(0-ULP JS 동등, 0-mutation 검증).
pub fn normalize_lift3d_positions_f64(
    in_positions: &[f64],
    target_height: f64,
    out_positions: &mut [f64],
    out_bounds: &mut [f64],
) -> Result<usize, Scene3dKernelError> {
    if !target_height.is_finite() || target_height <= 0.0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if in_positions.is_empty() || !in_positions.len().is_multiple_of(3) {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    if out_positions.len() != in_positions.len() || out_bounds.len() != 6 {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let vertex_count = in_positions.len() / 3;

    // Pass 1: AABB + 전 좌표 유한성 검증 (출력 버퍼 쓰기 전)
    #[cfg(all(target_family = "wasm", target_feature = "simd128"))]
    let (min_x, min_y, min_z, max_x, max_y, max_z) = {
        let (v_inf, v_ninf) = (f64x2_splat(f64::INFINITY), f64x2_splat(f64::NEG_INFINITY));
        let (mut vmin_x, mut vmin_y, mut vmin_z) = (v_inf, v_inf, v_inf);
        let (mut vmax_x, mut vmax_y, mut vmax_z) = (v_ninf, v_ninf, v_ninf);
        let mut finite_acc = i32x4_splat(-1);
        let (pairs, tail) = in_positions.as_chunks::<6>();
        for p in pairs {
            let (vx, vy, vz) = (f64x2(p[0], p[3]), f64x2(p[1], p[4]), f64x2(p[2], p[5]));
            finite_acc = v128_and(
                finite_acc,
                v128_and(
                    f64x2_lt(f64x2_abs(vx), v_inf),
                    v128_and(
                        f64x2_lt(f64x2_abs(vy), v_inf),
                        f64x2_lt(f64x2_abs(vz), v_inf),
                    ),
                ),
            );
            vmin_x = f64x2_pmin(vmin_x, vx);
            vmax_x = f64x2_pmax(vmax_x, vx);
            vmin_y = f64x2_pmin(vmin_y, vy);
            vmax_y = f64x2_pmax(vmax_y, vy);
            vmin_z = f64x2_pmin(vmin_z, vz);
            vmax_z = f64x2_pmax(vmax_z, vz);
        }
        if !i32x4_all_true(finite_acc) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        let reduce_lane = |a: f64, b: f64, axis: usize, is_max: bool| -> f64 {
            if a == 0.0 && b == 0.0 && a.to_bits() != b.to_bits() {
                in_positions
                    .as_chunks::<3>()
                    .0
                    .iter()
                    .map(|v| v[axis])
                    .find(|&c| c == 0.0)
                    .unwrap_or(0.0)
            } else if is_max {
                if a < b {
                    b
                } else {
                    a
                }
            } else if b < a {
                b
            } else {
                a
            }
        };
        let (mut mx, mut my, mut mz) = (
            reduce_lane(
                f64x2_extract_lane::<0>(vmin_x),
                f64x2_extract_lane::<1>(vmin_x),
                0,
                false,
            ),
            reduce_lane(
                f64x2_extract_lane::<0>(vmin_y),
                f64x2_extract_lane::<1>(vmin_y),
                1,
                false,
            ),
            reduce_lane(
                f64x2_extract_lane::<0>(vmin_z),
                f64x2_extract_lane::<1>(vmin_z),
                2,
                false,
            ),
        );
        let (mut xx, mut xy, mut xz) = (
            reduce_lane(
                f64x2_extract_lane::<0>(vmax_x),
                f64x2_extract_lane::<1>(vmax_x),
                0,
                true,
            ),
            reduce_lane(
                f64x2_extract_lane::<0>(vmax_y),
                f64x2_extract_lane::<1>(vmax_y),
                1,
                true,
            ),
            reduce_lane(
                f64x2_extract_lane::<0>(vmax_z),
                f64x2_extract_lane::<1>(vmax_z),
                2,
                true,
            ),
        );
        if tail.len() == 3 {
            let (x, y, z) = (tail[0], tail[1], tail[2]);
            if !x.is_finite() || !y.is_finite() || !z.is_finite() {
                return Err(Scene3dKernelError::InvalidParameter);
            }
            (mx, my, mz) = (
                if x < mx { x } else { mx },
                if y < my { y } else { my },
                if z < mz { z } else { mz },
            );
            (xx, xy, xz) = (
                if x > xx { x } else { xx },
                if y > xy { y } else { xy },
                if z > xz { z } else { xz },
            );
        }
        (mx, my, mz, xx, xy, xz)
    };
    #[cfg(not(all(target_family = "wasm", target_feature = "simd128")))]
    let (min_x, min_y, min_z, max_x, max_y, max_z) = {
        let (mut mx, mut my, mut mz) = (f64::INFINITY, f64::INFINITY, f64::INFINITY);
        let (mut xx, mut xy, mut xz) = (f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for &[x, y, z] in in_positions.as_chunks::<3>().0 {
            if !x.is_finite() || !y.is_finite() || !z.is_finite() {
                return Err(Scene3dKernelError::InvalidParameter);
            }
            (mx, my, mz) = (
                if x < mx { x } else { mx },
                if y < my { y } else { my },
                if z < mz { z } else { mz },
            );
            (xx, xy, xz) = (
                if x > xx { x } else { xx },
                if y > xy { y } else { xy },
                if z > xz { z } else { xz },
            );
        }
        (mx, my, mz, xx, xy, xz)
    };

    let extent_y = max_y - min_y;
    let scale = if extent_y > 1e-9 {
        target_height / extent_y
    } else {
        1.0
    };
    let (offset_x, offset_z) = ((min_x + max_x) / 2.0, (min_z + max_z) / 2.0);
    let (min_x_out, max_x_out, max_y_out) = (
        (min_x - offset_x) * scale,
        (max_x - offset_x) * scale,
        extent_y * scale,
    );
    let (min_z_out, max_z_out) = ((min_z - offset_z) * scale, (max_z - offset_z) * scale);
    if ![
        extent_y, offset_x, offset_z, scale, min_x_out, max_x_out, max_y_out, min_z_out, max_z_out,
    ]
    .iter()
    .all(|v| v.is_finite())
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    // Pass 2: 정확한 `(p - off) * scale` IEEE-754 순서 변환
    #[cfg(all(target_family = "wasm", target_feature = "simd128"))]
    {
        let (v_scale, off0, off1, off2) = (
            f64x2_splat(scale),
            f64x2(offset_x, min_y),
            f64x2(offset_z, offset_x),
            f64x2(min_y, offset_z),
        );
        let ((in_pairs, in_tail), (out_pairs, out_tail)) = (
            in_positions.as_chunks::<6>(),
            out_positions.as_chunks_mut::<6>(),
        );
        for i in 0..in_pairs.len() {
            let ip = &in_pairs[i];
            let r0 = f64x2_mul(f64x2_sub(f64x2(ip[0], ip[1]), off0), v_scale);
            let r1 = f64x2_mul(f64x2_sub(f64x2(ip[2], ip[3]), off1), v_scale);
            let r2 = f64x2_mul(f64x2_sub(f64x2(ip[4], ip[5]), off2), v_scale);
            out_pairs[i] = [
                f64x2_extract_lane::<0>(r0),
                f64x2_extract_lane::<1>(r0),
                f64x2_extract_lane::<0>(r1),
                f64x2_extract_lane::<1>(r1),
                f64x2_extract_lane::<0>(r2),
                f64x2_extract_lane::<1>(r2),
            ];
        }
        if in_tail.len() == 3 {
            out_tail[0] = (in_tail[0] - offset_x) * scale;
            out_tail[1] = (in_tail[1] - min_y) * scale;
            out_tail[2] = (in_tail[2] - offset_z) * scale;
        }
    }
    #[cfg(not(all(target_family = "wasm", target_feature = "simd128")))]
    {
        let ic = in_positions.as_chunks::<3>().0;
        let oc = out_positions.as_chunks_mut::<3>().0;
        for i in 0..ic.len() {
            let [x, y, z] = ic[i];
            oc[i] = [
                (x - offset_x) * scale,
                (y - min_y) * scale,
                (z - offset_z) * scale,
            ];
        }
    }

    crate::scalar_clamp_sort::copy_slice_prefix(
        out_bounds,
        &[min_x_out, 0.0, min_z_out, max_x_out, max_y_out, max_z_out],
    );
    Ok(vertex_count)
}
