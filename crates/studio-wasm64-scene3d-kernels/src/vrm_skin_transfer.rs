//! VRM 체형 살갗 스킨 가중치 전이 SIMD128(`f64x2`) 가속 커널 (Export #55).
//!
//! `apps/web/src/domains/creator/vrm/studio-vrm-body-shape-transfer.ts::createStudioVrmSkinWeightTransfer`
//! 와 0-ULP 결정론(오름차순 가산 순서·동률 관절 번호 오름차순 타이브레이크·smoothstep reach 감쇠·
//! `f32` 가중치 반올림)으로 완전 일치한다. 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::simd_math::sqrt_f64;
use crate::xpbd_cloth_capsules::{all_finite_f32, all_finite_f64};
use crate::Scene3dKernelError;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{
    f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_pmin, f64x2_splat, f64x2_sub,
};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{
    f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_pmin, f64x2_splat, f64x2_sub,
};

/// 정점당 출력 스킨 영향 칸 수 (`STUDIO_VRM_SKIN_TRANSFER_INFLUENCES = 8`).
pub const VRM_SKIN_TRANSFER_INFLUENCES: usize = 8;

/// `f64x2` SIMD128(또는 호스트 스칼라 동등)로 타깃 점 `(x, y, z)`에서 모든 몸 정점까지의
/// 제곱 거리를 `((dx*dx) + (dy*dy)) + (dz*dz)` 순서로 계산하고 최솟값을 반환한다.
#[inline]
fn scan_squared_distances_f64x2(
    bx: &[f64],
    by: &[f64],
    bz: &[f64],
    x: f64,
    y: f64,
    z: f64,
    squared: &mut [f64],
) -> f64 {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let vx = f64x2_splat(x);
        let vy = f64x2_splat(y);
        let vz = f64x2_splat(z);
        let mut vmin = f64x2_splat(f64::INFINITY);
        let (bx_c, bx_r) = bx.as_chunks::<2>();
        let (by_c, by_r) = by.as_chunks::<2>();
        let (bz_c, bz_r) = bz.as_chunks::<2>();
        let (sq_c, sq_r) = squared.as_chunks_mut::<2>();
        for i in 0..bx_c.len() {
            let (px, py, pz) = (bx_c[i], by_c[i], bz_c[i]);
            let dx = f64x2_sub(f64x2(px[0], px[1]), vx);
            let dy = f64x2_sub(f64x2(py[0], py[1]), vy);
            let dz = f64x2_sub(f64x2(pz[0], pz[1]), vz);
            let d = f64x2_add(
                f64x2_add(f64x2_mul(dx, dx), f64x2_mul(dy, dy)),
                f64x2_mul(dz, dz),
            );
            sq_c[i][0] = f64x2_extract_lane::<0>(d);
            sq_c[i][1] = f64x2_extract_lane::<1>(d);
            vmin = f64x2_pmin(vmin, d);
        }
        let m0 = f64x2_extract_lane::<0>(vmin);
        let m1 = f64x2_extract_lane::<1>(vmin);
        let mut nearest_sq = if m1 < m0 { m1 } else { m0 };
        if !bx_r.is_empty() {
            let (dx, dy, dz) = (bx_r[0] - x, by_r[0] - y, bz_r[0] - z);
            let d = (dx * dx + dy * dy) + dz * dz;
            sq_r[0] = d;
            if d < nearest_sq {
                nearest_sq = d;
            }
        }
        nearest_sq
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        let mut nearest_sq = f64::INFINITY;
        for i in 0..bx.len() {
            let (dx, dy, dz) = (bx[i] - x, by[i] - y, bz[i] - z);
            let d = (dx * dx + dy * dy) + dz * dz;
            squared[i] = d;
            if d < nearest_sq {
                nearest_sq = d;
            }
        }
        nearest_sq
    }
}

/// 몸 정점 스킨 가중치(`body_count × 4`)를 대상 점(`target_count × 3`)에 `band`·`reach` 기준으로
/// 8슬롯 전이한다. 비유한 입력·길이 불일치 시 출력 버퍼를 전혀 변경하지 않고 오류를 반환한다.
#[allow(clippy::too_many_arguments)]
pub fn vrm_transfer_skin_weights_f64(
    body_pos: &[f64],
    body_joints: &[u16],
    body_weights: &[f32],
    target_pts: &[f64],
    band: f64,
    reach_full: f64,
    reach_zero: f64,
    has_reach: bool,
    out_joints: &mut [u16],
    out_weights: &mut [f32],
) -> Result<usize, Scene3dKernelError> {
    if !body_pos.len().is_multiple_of(3) || !target_pts.len().is_multiple_of(3) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let body_count = body_pos.len() / 3;
    let target_count = target_pts.len() / 3;
    let body_slot_len = body_count
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let out_slot_len = target_count
        .checked_mul(VRM_SKIN_TRANSFER_INFLUENCES)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if body_joints.len() != body_slot_len
        || body_weights.len() != body_slot_len
        || out_joints.len() != out_slot_len
        || out_weights.len() != out_slot_len
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !band.is_finite()
        || (has_reach && (!reach_full.is_finite() || !reach_zero.is_finite()))
        || !all_finite_f64(body_pos)
        || !all_finite_f32(body_weights)
        || !all_finite_f64(target_pts)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    out_joints.fill(0);
    out_weights.fill(0.0);
    if target_count == 0 || body_count == 0 {
        return Ok(target_count);
    }

    let width = if band > 0.0 { band } else { 0.0 };
    let reach_denom = if has_reach {
        (reach_zero - reach_full).max(1e-9)
    } else {
        1.0
    };

    // 단일 평탄 SoA 패킹으로 `f64x2` 거리 스캔 연속 로드 및 drop glue 축소
    let mut b_coords = vec![0.0_f64; body_count * 3];
    for (i, tri) in body_pos.as_chunks::<3>().0.iter().enumerate() {
        b_coords[i] = tri[0];
        b_coords[body_count + i] = tri[1];
        b_coords[body_count * 2 + i] = tri[2];
    }
    let (bx, b_yz) = b_coords.split_at(body_count);
    let (by, bz) = b_yz.split_at(body_count);
    let mut squared = vec![0.0_f64; body_count];
    // 기존 Vec<u32>/Vec<f64>만 재사용해 Vec<(u16, f64)> RawVec 모노모피즘을 제거한다.
    let mut mix_joints: Vec<u32> = Vec::with_capacity(16);
    let mut mix_weights: Vec<f64> = Vec::with_capacity(16);

    for target in 0..target_count {
        let t_off = target * 3;
        let (x, y, z) = (
            target_pts[t_off],
            target_pts[t_off + 1],
            target_pts[t_off + 2],
        );
        let nearest_sq = scan_squared_distances_f64x2(bx, by, bz, x, y, z, &mut squared);
        let nearest = sqrt_f64(nearest_sq);
        let limit = (nearest + width) * (nearest + width);

        let keep = if has_reach {
            let t = (nearest - reach_full) / reach_denom;
            if t <= 0.0 {
                1.0
            } else if t >= 1.0 {
                0.0
            } else {
                1.0 - t * t * (3.0 - 2.0 * t)
            }
        } else {
            1.0
        };
        if keep <= 0.0 {
            continue;
        }

        mix_joints.clear();
        mix_weights.clear();
        let mut sum = 0.0_f64;
        for (index, &d_sq) in squared.iter().enumerate() {
            if d_sq > limit {
                continue;
            }
            let over = sqrt_f64(d_sq) - nearest;
            if over > width {
                continue;
            }
            let t = if width > 0.0 { over / width } else { 0.0 };
            let one_m = 1.0 - t * t;
            let share = one_m * one_m;
            if share <= 0.0 {
                continue;
            }
            sum += share;
            let base4 = index * 4;
            for slot in 0..4 {
                let weight = f64::from(body_weights[base4 + slot]);
                if weight <= 0.0 {
                    continue;
                }
                let joint = u32::from(body_joints[base4 + slot]);
                let contrib = share * weight;
                if let Some(idx) = mix_joints.iter().position(|&j| j == joint) {
                    mix_weights[idx] += contrib;
                } else {
                    mix_joints.push(joint);
                    mix_weights.push(contrib);
                }
            }
        }

        // 상위 8개 결정론 부분 선택 정렬: 가중치 내림차순 → 동률 시 관절 번호 오름차순
        let mix_len = mix_joints.len();
        let take = mix_len.min(VRM_SKIN_TRANSFER_INFLUENCES);
        for pos in 0..take {
            let mut best = pos;
            for j in (pos + 1)..mix_len {
                let ord = mix_weights[j]
                    .total_cmp(&mix_weights[best])
                    .then_with(|| mix_joints[best].cmp(&mix_joints[j]));
                if ord.is_gt() {
                    best = j;
                }
            }
            mix_joints.swap(pos, best);
            mix_weights.swap(pos, best);
        }

        let mut kept_sum = 0.0_f64;
        for &w in &mix_weights[..take] {
            kept_sum += w;
        }
        if sum <= 0.0 || kept_sum <= 0.0 {
            continue;
        }
        let scale = keep / kept_sum;
        let out_base = target * VRM_SKIN_TRANSFER_INFLUENCES;
        for slot in 0..take {
            out_joints[out_base + slot] = mix_joints[slot] as u16;
            out_weights[out_base + slot] = (mix_weights[slot] * scale) as f32;
        }
    }

    Ok(target_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transfers_weights_with_band_reach_tie_break_and_zero_mutation_on_error() {
        let body_pos = [0.0_f64, 0.0, 0.0, 0.05, 0.0, 0.0, 1.0, 0.0, 0.0];
        // 정점 0과 1에 동일 가중치로 joint 9와 joint 3을 배치해 동률 오름차순 타이브레이크 검증
        let body_joints = [9u16, 3, 0, 0, 5, 3, 0, 0, 7, 0, 0, 0];
        let body_weights = [
            0.5_f32, 0.5, 0.0, 0.0, 0.25, 0.75, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0,
        ];
        let target_pts = [0.0_f64, 0.0, 0.0, 0.0, 0.5, 0.0];
        let mut out_j = [99u16; 16];
        let mut out_w = [99.0_f32; 16];

        // 비유한 입력은 출력 버퍼를 전혀 변경하지 않는다.
        assert_eq!(
            vrm_transfer_skin_weights_f64(
                &body_pos,
                &body_joints,
                &body_weights,
                &target_pts,
                f64::NAN,
                0.0,
                1.0,
                false,
                &mut out_j,
                &mut out_w,
            ),
            Err(Scene3dKernelError::InvalidParameter)
        );
        assert!(out_j.iter().all(|&v| v == 99) && out_w.iter().all(|&v| v == 99.0));

        // band=0, reach 없음: 첫 타깃은 정점 0만 정확 일치(joint 3 먼저, joint 9 다음)
        let n = vrm_transfer_skin_weights_f64(
            &body_pos,
            &body_joints,
            &body_weights,
            &target_pts,
            0.0,
            0.0,
            0.0,
            false,
            &mut out_j,
            &mut out_w,
        )
        .unwrap();
        assert_eq!(n, 2);
        assert_eq!(&out_j[0..4], &[3, 9, 0, 0]);
        assert_eq!(&out_w[0..4], &[0.5, 0.5, 0.0, 0.0]);

        // reach=[0.1, 0.5]: 두 번째 타깃(거리 0.5)은 keep=0으로 0 출력
        vrm_transfer_skin_weights_f64(
            &body_pos,
            &body_joints,
            &body_weights,
            &target_pts,
            0.1,
            0.1,
            0.5,
            true,
            &mut out_j,
            &mut out_w,
        )
        .unwrap();
        assert_eq!(out_j[0], 3);
        assert!(out_w[0] > out_w[1] && (out_w[0] + out_w[1] + out_w[2] - 1.0).abs() < 1e-6);
        assert_eq!(&out_j[8..16], &[0u16; 8]);
        assert_eq!(&out_w[8..16], &[0.0f32; 8]);
    }
}
