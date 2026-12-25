//! VRM 3D 의상 버텍스 체형 컨폼, 피부 관통 밀어내기(Pushout) 및 언더메시 트리밍 마스크 커널.
//!
//! - 순수 안전 `#![forbid(unsafe_code)]`, `#![no_std] + alloc`, 외부 크레이트 의존성 0개.
//! - 고정 용량 2의 거듭제곱 버킷-해시 CSR 3D 공간 격자(SoA 좌표 레이아웃) + WASM SIMD128 `f32x4`
//!   1차 거리 필터링 + `f64` 2차 정밀 검증으로 극단·퇴화 좌표에서도 OOM/패닉 없이
//!   JS 브루트포스 정본과 100% 동등한 결과를 산출한다.

#![forbid(unsafe_code)]

use crate::scalar_clamp_sort::copy_slice_prefix;
use crate::{sqrt_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{
    f32x4, f32x4_add, f32x4_le, f32x4_mul, f32x4_splat, f32x4_sub, i32x4_bitmask,
};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{
    f32x4, f32x4_add, f32x4_le, f32x4_mul, f32x4_splat, f32x4_sub, i32x4_bitmask,
};

const MM_TO_M: f64 = 0.001;
const MIN_CLEARANCE_M: f64 = 0.0005;
const MIN_PUSHOUT_RADIUS_M: f64 = 0.01;
const MIN_TRIM_RADIUS_M: f64 = 0.005;
pub(crate) const TRIM_NORMAL_DOT_EPS: f64 = -0.005;
const REMAINING_PENETRATION_EPS_M: f64 = 1e-4;
const MIN_NORMAL_LEN: f64 = 1e-8;
pub(crate) const CELL_COORD_LIMIT: f64 = 1_073_741_824.0; // 2^30: i32 ±1 안전 및 f64 반올림 여유 확보
pub(crate) const CELL_MARGIN_RATIO: f64 = 1.0001;
pub(crate) const CELL_PRUNE_EPS_RATIO: f64 = 1e-5;
pub(crate) const MIN_HASH_BUCKETS: usize = 64;
pub(crate) const MAX_HASH_BUCKETS: usize = 65_536;

/// 중심 셀 우선(맨해튼 거리 0 -> 1 -> 2 -> 3) 27개 이웃 셀 오프셋.
pub(crate) const NEIGHBOR_OFFSETS_27: [(i32, i32, i32); 27] = [
    (0, 0, 0),
    (-1, 0, 0),
    (1, 0, 0),
    (0, -1, 0),
    (0, 1, 0),
    (0, 0, -1),
    (0, 0, 1),
    (-1, -1, 0),
    (-1, 1, 0),
    (1, -1, 0),
    (1, 1, 0),
    (-1, 0, -1),
    (-1, 0, 1),
    (1, 0, -1),
    (1, 0, 1),
    (0, -1, -1),
    (0, -1, 1),
    (0, 1, -1),
    (0, 1, 1),
    (-1, -1, -1),
    (-1, -1, 1),
    (-1, 1, -1),
    (-1, 1, 1),
    (1, -1, -1),
    (1, -1, 1),
    (1, 1, -1),
    (1, 1, 1),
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

use crate::vrm_garment_spatial_hash::{
    clamp_finite_f64, dist_sq_f32_upper_bound, gaussian_weight_f64, QueryPoint, SpatialHashGrid,
};

/// 1단계: 4구간(어깨·가슴·허리·골반) 가우시안 체형 비율 및 신장 스케일을 의상 정점에 적용한다.
pub fn conform_vrm_garment_to_body_f32(
    garment_positions: &[f32],
    profile: &VrmBodyZoneFitProfile,
    out_positions: &mut [f32],
) -> Result<usize, Scene3dKernelError> {
    if !garment_positions.len().is_multiple_of(3) || out_positions.len() != garment_positions.len()
    {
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
        let (x, y, z) = (
            f64::from(garment_positions[base]),
            f64::from(garment_positions[base + 1]),
            f64::from(garment_positions[base + 2]),
        );
        let norm_y = clamp_finite_f64(y / safe_ref_h, 0.0, 1.0);
        let w_shoulder = gaussian_weight_f64(norm_y, 0.81, 0.1);
        let w_chest = gaussian_weight_f64(norm_y, 0.72, 0.1);
        let w_waist = gaussian_weight_f64(norm_y, 0.61, 0.08);
        let w_hip = gaussian_weight_f64(norm_y, 0.51, 0.1);

        let scale_x = 1.0
            + (sh_scale - 1.0) * w_shoulder
            + (wa_scale - 1.0) * w_waist
            + (hi_scale - 1.0) * w_hip;
        let scale_z = 1.0
            + (ch_scale - 1.0) * w_chest
            + (wa_scale - 1.0) * w_waist * 0.7
            + (hi_scale - 1.0) * w_hip * 0.8;

        out_positions[base] = (x * scale_x) as f32;
        out_positions[base + 1] = (y * h_scale) as f32;
        out_positions[base + 2] = (z * scale_z) as f32;
    }
    Ok(vert_count)
}

#[inline]
fn evaluate_penetration_at(
    q: QueryPoint,
    grid: &SpatialHashGrid,
    body_positions: &[f32],
    body_normals: &[f32],
    max_radius_sq: f64,
) -> Option<(f64, [f64; 3])> {
    let b3 = grid.find_nearest_strict(q, max_radius_sq)? * 3;
    let (nx, ny, nz) = (
        f64::from(body_normals[b3]),
        f64::from(body_normals[b3 + 1]),
        f64::from(body_normals[b3 + 2]),
    );
    let n_len_sq = nx * nx + ny * ny + nz * nz;
    if !n_len_sq.is_finite() {
        return None;
    }
    let n_len = sqrt_f64(n_len_sq);
    if !n_len.is_finite() || n_len <= MIN_NORMAL_LEN {
        return None;
    }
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

    copy_slice_prefix(out_positions, garment_positions);
    let (g_cnt, b_cnt) = (garment_positions.len() / 3, body_positions.len() / 3);
    if b_cnt == 0 || g_cnt == 0 {
        return Ok(VrmGarmentPushoutSummary {
            initial_penetration_count: 0,
            remaining_penetration_count: 0,
            max_pushout_mm: 0.0,
        });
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
            let Some(q) = QueryPoint::from_f32(
                out_positions[g3],
                out_positions[g3 + 1],
                out_positions[g3 + 2],
            ) else {
                continue;
            };
            let Some((signed_dist, u)) =
                evaluate_penetration_at(q, &grid, body_positions, body_normals, max_radius_sq)
            else {
                continue;
            };
            if signed_dist < clearance_m {
                if iter == 0 {
                    initial_penetration_count += 1;
                }
                let push = clearance_m - signed_dist;
                out_positions[g3] = (q.d[0] + u[0] * push) as f32;
                out_positions[g3 + 1] = (q.d[1] + u[1] * push) as f32;
                out_positions[g3 + 2] = (q.d[2] + u[2] * push) as f32;
                if push > max_pushout_m {
                    max_pushout_m = push;
                }
            }
        }
    }
    let mut remaining_penetration_count = 0u32;
    let remain_limit = clearance_m - REMAINING_PENETRATION_EPS_M;
    for g in 0..g_cnt {
        let g3 = g * 3;
        let Some(q) = QueryPoint::from_f32(
            out_positions[g3],
            out_positions[g3 + 1],
            out_positions[g3 + 2],
        ) else {
            continue;
        };
        if let Some((sd, _)) =
            evaluate_penetration_at(q, &grid, body_positions, body_normals, max_radius_sq)
        {
            if sd < remain_limit {
                remaining_penetration_count += 1;
            }
        }
    }
    Ok(VrmGarmentPushoutSummary {
        initial_penetration_count,
        remaining_penetration_count,
        max_pushout_mm: max_pushout_m / MM_TO_M,
    })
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
        let Some(q) = QueryPoint::from_f32(
            body_positions[b3],
            body_positions[b3 + 1],
            body_positions[b3 + 2],
        ) else {
            continue;
        };
        let n = [
            f64::from(body_normals[b3]),
            f64::from(body_normals[b3 + 1]),
            f64::from(body_normals[b3 + 2]),
        ];
        if grid.is_covered(q, n, radius_sq, thresh_f32) {
            *flag = 1;
            hidden_count += 1;
        }
    }
    Ok(hidden_count)
}

#[cfg(test)]
#[path = "vrm_garment_conform_tests.rs"]
mod tests;
