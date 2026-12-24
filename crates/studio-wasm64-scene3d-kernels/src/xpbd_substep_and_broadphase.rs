//! XPBD 의상 단일 호출 융합 서브스텝 및 무문자열 정수 공간 해시 자가충돌 브로드페이즈 커널.
//!
//! - 순수 안전 `#![forbid(unsafe_code)]`, `#![no_std] + alloc`, 외부 크레이트 의존성 0개.
//! - `cloth-xpbd-kernel.ts`의 `stepStudioClothXpbdV2` 및 `buildSelfCollisionPairs`와
//!   **0-ULP** 결정론 및 비트 동등 `receiptSha256`을 유지한다.
//! - 모든 입력·스칼라·인덱스 검증을 출력 변형 전에 끝내고, 작업 버퍼에서 계산한 뒤 마지막에만
//!   원자적으로 커밋해 오류 시 출력 슬라이스를 전혀 건드리지 않는다(Fail-Closed).

#![forbid(unsafe_code)]

use alloc::vec::Vec;

use crate::scalar_clamp_sort::heapsort_by;
use crate::xpbd_cloth_capsules::{
    all_finite_f32, all_finite_f64, all_nonneg_finite_f32, xpbd_solve_distance_constraints_f32,
    xpbd_solve_sampled_capsules_f32, XPBD_SAMPLED_CAPSULE_F64_STRIDE,
    XPBD_SELECTED_CONTACT_F32_STRIDE,
};
use crate::xpbd_self_and_finalize::{
    xpbd_finalize_velocity_friction_and_metrics_f32, xpbd_solve_self_collision_f32,
    XPBD_FINALIZE_METRICS_F32_LEN, XPBD_PIN_FRAME_F64_STRIDE,
};
use crate::{floor_f64, Scene3dKernelError};

/// Export #51 (`xpbd_step_substep_f32`) 스칼라 파라미터 길이 (`9 × f64`).
/// `[0] step_seconds`, `[1] damping`, `[2..5] gravity_xyz`, `[5] structural_compliance`,
/// `[6] bend_compliance`, `[7] self_collision_compliance`, `[8] self_collision_cell_size`.
pub const XPBD_SUBSTEP_PARAMS_F64_LEN: usize = 9;
/// Export #51 요약 카운트 출력 길이 (`5 × u32`).
/// `[0] capsule_contact_count`, `[1] self_pair_count`, `[2] candidate_check_count`,
/// `[3] broadphase_work_units`, `[4] budget_status`.
pub const XPBD_SUBSTEP_COUNTS_U32_LEN: usize = 5;
/// Export #51 플래그: 자가충돌 브로드페이즈 + 자가충돌 제약 활성화.
pub const XPBD_SUBSTEP_FLAG_SELF_COLLISION: u32 = 1 << 0;

/// Export #52 (`xpbd_build_self_collision_pairs_f32`) 통계 출력 길이 (`4 × u32`).
/// `[0] pair_count`, `[1] candidate_check_count`, `[2] broadphase_work_units`, `[3] status_flag`.
pub const XPBD_SELF_COLLISION_STATS_U32_LEN: usize = 4;

/// 브로드페이즈 예산 상태 코드 (`0 = 정상`, `1 = 작업량 예산 초과`, `2 = 쌍 개수 예산 초과`).
pub const XPBD_BUDGET_STATUS_OK: u32 = 0;
pub const XPBD_BUDGET_STATUS_WORK_EXCEEDED: u32 = 1;
pub const XPBD_BUDGET_STATUS_PAIRS_EXCEEDED: u32 = 2;

/// `floor(pos / cell_size)`가 IEEE-754 `f64` 정확 정수 및 `i64 ± 1` 안전 범위 안에 드는 상한 (`2^52 - 1`).
const MAX_CELL_COORD_F64: f64 = 4_503_599_627_370_495.0;

#[derive(Clone, Copy)]
struct CellSlot {
    kx: i64,
    ky: i64,
    kz: i64,
    head: i32,
    tail: i32,
}

impl CellSlot {
    const EMPTY: Self = Self { kx: 0, ky: 0, kz: 0, head: -1, tail: -1 };
}

struct BroadphaseInternal {
    pairs: Vec<u64>,
    candidate_checks: u64,
    broadphase_work: u64,
    status: u32,
}

#[inline]
fn broadphase_abort(candidate_checks: u64, broadphase_work: u64, status: u32) -> BroadphaseInternal {
    BroadphaseInternal { pairs: Vec::new(), candidate_checks, broadphase_work, status }
}

#[inline]
fn hash_cell(kx: i64, ky: i64, kz: i64) -> usize {
    let mut h = (kx as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (ky as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9)
        ^ (kz as u64).wrapping_mul(0x94D0_49BB_1331_11EB);
    h ^= h >> 30;
    h = h.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h ^= h >> 27;
    h = h.wrapping_mul(0x94D0_49BB_1331_11EB);
    (h ^ (h >> 31)) as usize
}

fn insert_cell(
    table: &mut [CellSlot],
    next_in_cell: &mut [i32],
    mask: usize,
    kx: i64,
    ky: i64,
    kz: i64,
    particle: i32,
) {
    let mut slot = hash_cell(kx, ky, kz) & mask;
    loop {
        let entry = &mut table[slot];
        if entry.head < 0 {
            *entry = CellSlot { kx, ky, kz, head: particle, tail: particle };
            return;
        }
        if entry.kx == kx && entry.ky == ky && entry.kz == kz {
            next_in_cell[entry.tail as usize] = particle;
            entry.tail = particle;
            return;
        }
        slot = (slot + 1) & mask;
    }
}

#[inline]
fn lookup_cell(table: &[CellSlot], mask: usize, kx: i64, ky: i64, kz: i64) -> i32 {
    let mut slot = hash_cell(kx, ky, kz) & mask;
    loop {
        let entry = &table[slot];
        if entry.head < 0 {
            return -1;
        }
        if entry.kx == kx && entry.ky == ky && entry.kz == kz {
            return entry.head;
        }
        slot = (slot + 1) & mask;
    }
}

#[inline]
fn pack_pair(a: u32, b: u32) -> u64 {
    let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
    (u64::from(lo) << 32) | u64::from(hi)
}

#[inline]
fn saturating_u64_to_u32(v: u64) -> u32 {
    v.min(u64::from(u32::MAX)) as u32
}

fn try_alloc_vec_filled<T: Copy>(len: usize, value: T) -> Result<Vec<T>, Scene3dKernelError> {
    let mut out = Vec::new();
    out.try_reserve_exact(len).map_err(|_| Scene3dKernelError::AllocationFailed)?;
    out.resize(len, value);
    Ok(out)
}

fn try_clone_vec<T: Copy>(src: &[T]) -> Result<Vec<T>, Scene3dKernelError> {
    let mut out = Vec::new();
    out.try_reserve_exact(src.len()).map_err(|_| Scene3dKernelError::AllocationFailed)?;
    out.extend_from_slice(src);
    Ok(out)
}

/// 무문자열 개방 주소 정수 공간 해시 자가충돌 브로드페이즈 내부 구현 (Export #51/#52 공용).
#[inline(never)]
fn build_self_collision_pairs_inner(
    positions: &[f32],
    particle_radii: &[f32],
    exclusion_pairs: &[u32],
    cell_size: f64,
    available_work_units: u32,
    solver_iterations: u32,
    max_self_collision_pairs: u32,
) -> Result<BroadphaseInternal, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3) || !exclusion_pairs.len().is_multiple_of(2) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let p_cnt = positions.len() / 3;
    if p_cnt > (i32::MAX as usize) {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    if particle_radii.len() != p_cnt {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !cell_size.is_finite() || cell_size <= 0.0 || !all_nonneg_finite_f32(particle_radii) {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    for &c in positions {
        if !c.is_finite() {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        let q = f64::from(c) / cell_size;
        if !q.is_finite() || q.abs() > MAX_CELL_COORD_F64 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }

    let excl_cnt = exclusion_pairs.len() / 2;
    let mut excl_packed = Vec::new();
    excl_packed.try_reserve_exact(excl_cnt).map_err(|_| Scene3dKernelError::AllocationFailed)?;
    let (mut excl_sorted, mut prev_excl) = (true, 0_u64);
    let (excl_chunks, _) = exclusion_pairs.as_chunks::<2>();
    for (idx, pair) in excl_chunks.iter().enumerate() {
        if (pair[0] as usize) >= p_cnt || (pair[1] as usize) >= p_cnt {
            return Err(Scene3dKernelError::OutOfBounds);
        }
        let key = pack_pair(pair[0], pair[1]);
        if idx > 0 && key < prev_excl {
            excl_sorted = false;
        }
        prev_excl = key;
        excl_packed.push(key);
    }
    if !excl_sorted {
        heapsort_by(&mut excl_packed, u64::cmp);
    }

    let (avail, solver_iters, max_pairs) =
        (u64::from(available_work_units), u64::from(solver_iterations), max_self_collision_pairs as usize);
    let (mut candidate_checks, mut broadphase_work, mut reserved_solver) = (0_u64, excl_cnt as u64, 0_u64);
    if broadphase_work > avail {
        return Ok(broadphase_abort(0, broadphase_work, XPBD_BUDGET_STATUS_WORK_EXCEEDED));
    }
    if p_cnt == 0 {
        return Ok(broadphase_abort(0, broadphase_work, XPBD_BUDGET_STATUS_OK));
    }

    let table_cap = p_cnt
        .checked_mul(2)
        .and_then(|v| v.max(16).checked_next_power_of_two())
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let mask = table_cap - 1;
    let mut table = try_alloc_vec_filled(table_cap, CellSlot::EMPTY)?;
    let mut next_in_cell = try_alloc_vec_filled(p_cnt, -1_i32)?;
    let mut cell_coords = Vec::new();
    cell_coords.try_reserve_exact(p_cnt).map_err(|_| Scene3dKernelError::AllocationFailed)?;

    let (pos_v, _) = positions.as_chunks::<3>();
    for (p, pos) in pos_v.iter().enumerate() {
        let ix = floor_f64(f64::from(pos[0]) / cell_size) as i64;
        let iy = floor_f64(f64::from(pos[1]) / cell_size) as i64;
        let iz = floor_f64(f64::from(pos[2]) / cell_size) as i64;
        cell_coords.push([ix, iy, iz]);
        broadphase_work += 1;
        if broadphase_work + reserved_solver > avail {
            return Ok(broadphase_abort(candidate_checks, broadphase_work, XPBD_BUDGET_STATUS_WORK_EXCEEDED));
        }
        insert_cell(&mut table, &mut next_in_cell, mask, ix, iy, iz, p as i32);
    }

    let mut found_pairs: Vec<u64> = Vec::new();
    for a in 0..p_cnt {
        let [cx, cy, cz] = cell_coords[a];
        let (pa, rad_a) = (pos_v[a], f64::from(particle_radii[a]));
        for dz in -1_i64..=1 {
            for dy in -1_i64..=1 {
                for dx in -1_i64..=1 {
                    broadphase_work += 1;
                    if broadphase_work + reserved_solver > avail {
                        return Ok(broadphase_abort(candidate_checks, broadphase_work, XPBD_BUDGET_STATUS_WORK_EXCEEDED));
                    }
                    let mut cur = lookup_cell(&table, mask, cx + dx, cy + dy, cz + dz);
                    while cur >= 0 {
                        let b = cur as usize;
                        cur = next_in_cell[b];
                        candidate_checks += 1;
                        broadphase_work += 1;
                        if broadphase_work + reserved_solver > avail {
                            return Ok(broadphase_abort(candidate_checks, broadphase_work, XPBD_BUDGET_STATUS_WORK_EXCEEDED));
                        }
                        if b <= a {
                            continue;
                        }
                        broadphase_work += 1;
                        if broadphase_work + reserved_solver > avail {
                            return Ok(broadphase_abort(candidate_checks, broadphase_work, XPBD_BUDGET_STATUS_WORK_EXCEEDED));
                        }
                        let key = (u64::from(a as u32) << 32) | u64::from(b as u32);
                        if !excl_packed.is_empty() && excl_packed.binary_search(&key).is_ok() {
                            continue;
                        }
                        let pb = pos_v[b];
                        let sep_x = f64::from(pb[0]) - f64::from(pa[0]);
                        let sep_y = f64::from(pb[1]) - f64::from(pa[1]);
                        let sep_z = f64::from(pb[2]) - f64::from(pa[2]);
                        let min_dist = rad_a + f64::from(particle_radii[b]);
                        if (sep_x * sep_x + sep_y * sep_y) + sep_z * sep_z >= min_dist * min_dist {
                            continue;
                        }
                        reserved_solver = reserved_solver.saturating_add(solver_iters);
                        if broadphase_work + reserved_solver > avail {
                            return Ok(broadphase_abort(candidate_checks, broadphase_work, XPBD_BUDGET_STATUS_WORK_EXCEEDED));
                        }
                        if found_pairs.len() >= max_pairs {
                            return Ok(broadphase_abort(candidate_checks, broadphase_work, XPBD_BUDGET_STATUS_PAIRS_EXCEEDED));
                        }
                        found_pairs.try_reserve(1).map_err(|_| Scene3dKernelError::AllocationFailed)?;
                        found_pairs.push(key);
                    }
                }
            }
        }
    }

    let pair_count = found_pairs.len();
    let ordering_work: u64 = if pair_count > 1 {
        let ceil_log2 = u64::from(usize::BITS - (pair_count - 1).leading_zeros());
        (pair_count as u64).saturating_mul(1 + ceil_log2)
    } else {
        pair_count as u64
    };
    broadphase_work = broadphase_work.saturating_add(ordering_work);
    if broadphase_work + reserved_solver > avail {
        return Ok(broadphase_abort(candidate_checks, broadphase_work, XPBD_BUDGET_STATUS_WORK_EXCEEDED));
    }
    heapsort_by(&mut found_pairs, u64::cmp);
    Ok(BroadphaseInternal {
        pairs: found_pairs,
        candidate_checks,
        broadphase_work,
        status: XPBD_BUDGET_STATUS_OK,
    })
}

/// Export #52 안전 커널: 무문자열 정수 공간 해시 자가충돌 쌍 구축 (`cloth-xpbd-kernel.ts:buildSelfCollisionPairs` 동등).
#[allow(clippy::too_many_arguments)]
pub fn xpbd_build_self_collision_pairs_f32(
    positions: &[f32],
    particle_radii: &[f32],
    exclusion_pairs: &[u32],
    cell_size: f64,
    available_work_units: u32,
    solver_iterations: u32,
    max_self_collision_pairs: u32,
    out_pairs: &mut [u32],
    out_stats: &mut [u32],
) -> Result<usize, Scene3dKernelError> {
    if !out_pairs.len().is_multiple_of(2) || out_stats.len() != XPBD_SELF_COLLISION_STATS_U32_LEN {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let res = build_self_collision_pairs_inner(
        positions, particle_radii, exclusion_pairs, cell_size,
        available_work_units, solver_iterations, max_self_collision_pairs,
    )?;
    if res.status == XPBD_BUDGET_STATUS_OK {
        if res.pairs.len() > out_pairs.len() / 2 {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        for (i, &key) in res.pairs.iter().enumerate() {
            out_pairs[i * 2] = (key >> 32) as u32;
            out_pairs[i * 2 + 1] = key as u32;
        }
    }
    let written = if res.status == XPBD_BUDGET_STATUS_OK { res.pairs.len() } else { 0 };
    out_stats[0] = written.min(u32::MAX as usize) as u32;
    out_stats[1] = saturating_u64_to_u32(res.candidate_checks);
    out_stats[2] = saturating_u64_to_u32(res.broadphase_work);
    out_stats[3] = res.status;
    Ok(written)
}

fn restore_fixed_and_kinematic_positions(
    work_pos: &mut [f32],
    rest_positions: &[f32],
    fixed_mask: &[u8],
    pin_indices: &[u32],
    pin_frames_f64: &[f64],
) {
    let (pos_v, _) = work_pos.as_chunks_mut::<3>();
    let (rest_v, _) = rest_positions.as_chunks::<3>();
    for ((pos, &rest), &fixed) in pos_v.iter_mut().zip(rest_v.iter()).zip(fixed_mask.iter()) {
        if fixed != 0 {
            *pos = rest;
        }
    }
    let (pin_chunks, _) = pin_frames_f64.as_chunks::<XPBD_PIN_FRAME_F64_STRIDE>();
    for (&pi, frame) in pin_indices.iter().zip(pin_chunks.iter()) {
        pos_v[pi as usize] = [frame[3] as f32, frame[4] as f32, frame[5] as f32];
    }
}

/// Export #51 안전 커널: 단일 호출 융합 XPBD 서브스텝 (예측 → 고정/핀 복원 → 선택적 자가충돌 브로드페이즈
/// → `0..iterations` 구조/굽힘/솔기/캡슐/자가충돌 반복 해결 → 후처리 속도/마찰 및 10종 메트릭 집계).
#[allow(clippy::too_many_arguments)]
pub fn xpbd_step_substep_f32(
    positions: &mut [f32],
    velocities: &mut [f32],
    rest_positions: &[f32],
    inverse_masses: &[f32],
    particle_radii: &[f32],
    fixed_mask: &[u8],
    pin_indices: &[u32],
    pin_frames_f64: &[f64],
    dist_pairs: &[u32],
    dist_rest_lengths: &[f32],
    dist_counts: [usize; 3],
    seam_compliances: &[f32],
    capsules_f64: &[f64],
    exclusion_pairs: &[u32],
    params_f64: &[f64],
    iterations: u32,
    flags: u32,
    available_work_units: u32,
    max_self_collision_pairs: u32,
    out_metrics_f32: &mut [f32],
    out_counts_u32: &mut [u32],
) -> Result<usize, Scene3dKernelError> {
    if (flags & !XPBD_SUBSTEP_FLAG_SELF_COLLISION) != 0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if !positions.len().is_multiple_of(3)
        || velocities.len() != positions.len()
        || rest_positions.len() != positions.len()
        || !capsules_f64.len().is_multiple_of(XPBD_SAMPLED_CAPSULE_F64_STRIDE)
        || !exclusion_pairs.len().is_multiple_of(2)
        || params_f64.len() != XPBD_SUBSTEP_PARAMS_F64_LEN
        || out_metrics_f32.len() != XPBD_FINALIZE_METRICS_F32_LEN
        || out_counts_u32.len() != XPBD_SUBSTEP_COUNTS_U32_LEN
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let p_cnt = positions.len() / 3;
    if p_cnt > (i32::MAX as usize) {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let (s_cnt, b_cnt, m_cnt) = (dist_counts[0], dist_counts[1], dist_counts[2]);
    let total_dist = s_cnt
        .checked_add(b_cnt)
        .and_then(|v| v.checked_add(m_cnt))
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let (pin_cnt, cap_cnt) = (pin_indices.len(), capsules_f64.len() / XPBD_SAMPLED_CAPSULE_F64_STRIDE);
    if inverse_masses.len() != p_cnt
        || particle_radii.len() != p_cnt
        || fixed_mask.len() != p_cnt
        || pin_frames_f64.len() != pin_cnt.checked_mul(XPBD_PIN_FRAME_F64_STRIDE).ok_or(Scene3dKernelError::InvalidDimensions)?
        || dist_pairs.len() != total_dist.checked_mul(2).ok_or(Scene3dKernelError::InvalidDimensions)?
        || dist_rest_lengths.len() != total_dist
        || seam_compliances.len() != m_cnt
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let self_enabled = (flags & XPBD_SUBSTEP_FLAG_SELF_COLLISION) != 0;
    let (step_seconds, damping) = (params_f64[0], params_f64[1]);
    let gravity = [params_f64[2], params_f64[3], params_f64[4]];
    let (structural_compliance, bend_compliance, self_compliance, cell_size) =
        (params_f64[5], params_f64[6], params_f64[7], params_f64[8]);
    if !all_finite_f64(params_f64)
        || step_seconds <= 0.0 || damping < 0.0
        || structural_compliance < 0.0 || bend_compliance < 0.0 || self_compliance < 0.0
        || (self_enabled && cell_size <= 0.0) || (!self_enabled && cell_size < 0.0)
        || !all_finite_f32(positions) || !all_finite_f32(velocities) || !all_finite_f32(rest_positions)
        || !all_nonneg_finite_f32(inverse_masses) || !all_nonneg_finite_f32(particle_radii)
        || !all_nonneg_finite_f32(dist_rest_lengths) || !all_nonneg_finite_f32(seam_compliances)
        || !all_finite_f64(pin_frames_f64) || !all_finite_f64(capsules_f64)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let (pin_chunks, _) = pin_frames_f64.as_chunks::<XPBD_PIN_FRAME_F64_STRIDE>();
    for frame in pin_chunks {
        if !(frame[3] as f32).is_finite() || !(frame[4] as f32).is_finite() || !(frame[5] as f32).is_finite() {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    let (cap_chunks, _) = capsules_f64.as_chunks::<XPBD_SAMPLED_CAPSULE_F64_STRIDE>();
    for cap in cap_chunks {
        if cap[12] < 0.0 || cap[13] < 0.0 || cap[13] > 1.0 || cap[14] < 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    for &idx in pin_indices.iter().chain(dist_pairs.iter()).chain(exclusion_pairs.iter()) {
        if (idx as usize) >= p_cnt {
            return Err(Scene3dKernelError::OutOfBounds);
        }
    }

    let mut kinematic_mask = try_alloc_vec_filled(p_cnt, 0_u8)?;
    for &pi in pin_indices {
        kinematic_mask[pi as usize] = 1;
    }
    let mut work_pos = try_clone_vec(positions)?;
    let mut work_vel = try_clone_vec(velocities)?;

    // Step 1: 외력 적분 + JS Float32Array 경계 0-ULP 양자화 예측
    {
        let (pos_v, _) = work_pos.as_chunks_mut::<3>();
        let (vel_v, _) = work_vel.as_chunks_mut::<3>();
        for p in 0..p_cnt {
            if inverse_masses[p] == 0.0 || kinematic_mask[p] != 0 {
                continue;
            }
            let vx = ((f64::from(vel_v[p][0]) + gravity[0] * step_seconds) * damping) as f32;
            let vy = ((f64::from(vel_v[p][1]) + gravity[1] * step_seconds) * damping) as f32;
            let vz = ((f64::from(vel_v[p][2]) + gravity[2] * step_seconds) * damping) as f32;
            let px = (f64::from(pos_v[p][0]) + f64::from(vx) * step_seconds) as f32;
            let py = (f64::from(pos_v[p][1]) + f64::from(vy) * step_seconds) as f32;
            let pz = (f64::from(pos_v[p][2]) + f64::from(vz) * step_seconds) as f32;
            if !vx.is_finite() || !vy.is_finite() || !vz.is_finite()
                || !px.is_finite() || !py.is_finite() || !pz.is_finite()
            {
                return Err(Scene3dKernelError::InvalidParameter);
            }
            vel_v[p] = [vx, vy, vz];
            pos_v[p] = [px, py, pz];
        }
    }

    // Step 2: 고정·키네마틱 핀 위치 복원
    restore_fixed_and_kinematic_positions(&mut work_pos, rest_positions, fixed_mask, pin_indices, pin_frames_f64);

    // Step 2.5: 선택적 자가충돌 공간 해시 브로드페이즈
    let (self_pairs, candidate_checks, broadphase_work) = if self_enabled {
        let bp = build_self_collision_pairs_inner(
            &work_pos, particle_radii, exclusion_pairs, cell_size,
            available_work_units, iterations, max_self_collision_pairs,
        )?;
        if bp.status != XPBD_BUDGET_STATUS_OK {
            out_counts_u32.copy_from_slice(&[
                0, 0, saturating_u64_to_u32(bp.candidate_checks),
                saturating_u64_to_u32(bp.broadphase_work), bp.status,
            ]);
            return Ok(0);
        }
        let pair_u32_len = bp.pairs.len().checked_mul(2).ok_or(Scene3dKernelError::InvalidDimensions)?;
        let mut unpacked = Vec::new();
        unpacked.try_reserve_exact(pair_u32_len).map_err(|_| Scene3dKernelError::AllocationFailed)?;
        for &key in &bp.pairs {
            unpacked.push((key >> 32) as u32);
            unpacked.push(key as u32);
        }
        (unpacked, bp.candidate_checks, bp.broadphase_work)
    } else {
        (Vec::new(), 0_u64, 0_u64)
    };
    let self_pair_cnt = self_pairs.len() / 2;

    // Step 3: `0..iterations` 메모리 내 제약 반복 해결 (FFI 왕복 0회)
    let mut dist_lambdas = try_alloc_vec_filled(total_dist, 0.0_f32)?;
    let mut self_lambdas = try_alloc_vec_filled(self_pair_cnt, 0.0_f32)?;
    let cap_lam_len = p_cnt.checked_mul(cap_cnt).ok_or(Scene3dKernelError::InvalidDimensions)?;
    let mut cap_lambdas = try_alloc_vec_filled(cap_lam_len, 0.0_f32)?;
    let mut cap_contact_mask = try_alloc_vec_filled(cap_lam_len, 0_u8)?;
    let (mut sel_idx, mut sel_f32) = if cap_cnt > 0 {
        let sel_len = p_cnt.checked_mul(XPBD_SELECTED_CONTACT_F32_STRIDE).ok_or(Scene3dKernelError::InvalidDimensions)?;
        (try_alloc_vec_filled(p_cnt, -1_i32)?, try_alloc_vec_filled(sel_len, 0.0_f32)?)
    } else {
        (Vec::new(), Vec::new())
    };

    let (s_end, b_end, m_end) = (s_cnt, s_cnt + b_cnt, total_dist);
    for _ in 0..iterations {
        if s_cnt > 0 {
            xpbd_solve_distance_constraints_f32(
                &mut work_pos, inverse_masses, &kinematic_mask,
                &dist_pairs[0..s_end * 2], &dist_rest_lengths[0..s_end],
                None, structural_compliance, &mut dist_lambdas[0..s_end], 1,
            )?;
        }
        if b_cnt > 0 {
            xpbd_solve_distance_constraints_f32(
                &mut work_pos, inverse_masses, &kinematic_mask,
                &dist_pairs[s_end * 2..b_end * 2], &dist_rest_lengths[s_end..b_end],
                None, bend_compliance, &mut dist_lambdas[s_end..b_end], 1,
            )?;
        }
        if m_cnt > 0 {
            xpbd_solve_distance_constraints_f32(
                &mut work_pos, inverse_masses, &kinematic_mask,
                &dist_pairs[b_end * 2..m_end * 2], &dist_rest_lengths[b_end..m_end],
                Some(seam_compliances), 0.0, &mut dist_lambdas[b_end..m_end], 1,
            )?;
        }
        if cap_cnt > 0 {
            xpbd_solve_sampled_capsules_f32(
                &mut work_pos, inverse_masses, particle_radii, &kinematic_mask,
                capsules_f64, &mut cap_lambdas, &mut cap_contact_mask, &mut sel_idx, &mut sel_f32,
            )?;
        }
        if self_pair_cnt > 0 {
            xpbd_solve_self_collision_f32(
                &mut work_pos, inverse_masses, Some(particle_radii), 0.0,
                &kinematic_mask, &self_pairs, self_compliance, &mut self_lambdas, 1,
            )?;
        }
        restore_fixed_and_kinematic_positions(&mut work_pos, rest_positions, fixed_mask, pin_indices, pin_frames_f64);
    }

    // Step 4: 후처리 속도/마찰 및 10종 진단 메트릭 일괄 계산
    let mut metrics_tmp = [0.0_f32; XPBD_FINALIZE_METRICS_F32_LEN];
    let sel_idx_opt = (cap_cnt > 0).then_some(sel_idx.as_slice());
    let sel_f32_opt = (cap_cnt > 0).then_some(sel_f32.as_slice());
    xpbd_finalize_velocity_friction_and_metrics_f32(
        &work_pos, positions, inverse_masses, Some(particle_radii), &kinematic_mask,
        pin_indices, pin_frames_f64, sel_idx_opt, sel_f32_opt, step_seconds, &mut work_vel,
        dist_pairs, dist_rest_lengths, &dist_lambdas, dist_counts,
        &self_pairs, &self_lambdas, capsules_f64, &cap_lambdas, &mut metrics_tmp,
    )?;

    let mut capsule_contacts: usize = 0;
    for &flag in &cap_contact_mask {
        capsule_contacts += usize::from(flag);
    }

    // Step 5: 전체 성공 시에만 호출자 슬라이스에 원자적 커밋
    positions.copy_from_slice(&work_pos);
    velocities.copy_from_slice(&work_vel);
    out_metrics_f32.copy_from_slice(&metrics_tmp);
    out_counts_u32.copy_from_slice(&[
        capsule_contacts.min(u32::MAX as usize) as u32,
        self_pair_cnt.min(u32::MAX as usize) as u32,
        saturating_u64_to_u32(candidate_checks),
        saturating_u64_to_u32(broadphase_work),
        XPBD_BUDGET_STATUS_OK,
    ]);
    Ok(p_cnt)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::xpbd_cloth_capsules::XPBD_FIXED_DT_F64;

    #[test]
    fn broadphase_matches_exact_ordering_exclusions_budgets_and_rejects_bad_inputs() {
        let pos = [
            0.0_f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0,
            0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0,
        ];
        let radii = [0.1_f32; 6];
        let excl = [0u32, 1, 1, 2, 0, 2, 3, 4, 4, 5, 3, 5];
        let (mut out_pairs, mut out_stats) = ([99u32; 32], [77u32; XPBD_SELF_COLLISION_STATS_U32_LEN]);

        let cnt = xpbd_build_self_collision_pairs_f32(
            &pos, &radii, &excl, 0.2, 100_000, 8, 1024, &mut out_pairs, &mut out_stats,
        ).unwrap();
        assert_eq!(cnt, 3);
        assert_eq!(&out_pairs[0..6], &[0, 3, 1, 4, 2, 5]);
        assert_eq!((out_stats[0], out_stats[3]), (3, XPBD_BUDGET_STATUS_OK));
        assert!(out_stats[1] > 0 && out_stats[2] > out_stats[1]);

        let pairs_snap = out_pairs;
        assert_eq!(
            xpbd_build_self_collision_pairs_f32(&pos, &radii, &excl, 0.2, 100_000, 8, 2, &mut out_pairs, &mut out_stats).unwrap(),
            0,
        );
        assert_eq!(out_stats[3], XPBD_BUDGET_STATUS_PAIRS_EXCEEDED);
        assert_eq!(out_pairs, pairs_snap);

        assert_eq!(
            xpbd_build_self_collision_pairs_f32(&pos, &radii, &excl, 0.2, 5, 8, 1024, &mut out_pairs, &mut out_stats).unwrap(),
            0,
        );
        assert_eq!(out_stats[3], XPBD_BUDGET_STATUS_WORK_EXCEEDED);

        let stats_snap = out_stats;
        assert_eq!(
            xpbd_build_self_collision_pairs_f32(&pos, &radii, &excl, -0.1, 1000, 8, 64, &mut out_pairs, &mut out_stats),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert_eq!(
            xpbd_build_self_collision_pairs_f32(&[1e30_f32, 0.0, 0.0, 0.0, 0.0, 0.0], &[0.1, 0.1], &[], 1e-6, 1000, 8, 64, &mut out_pairs, &mut out_stats),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert_eq!(
            xpbd_build_self_collision_pairs_f32(&pos, &radii, &[0, 99], 0.2, 1000, 8, 64, &mut out_pairs, &mut out_stats),
            Err(Scene3dKernelError::OutOfBounds),
        );
        assert_eq!(out_stats, stats_snap);
    }

    #[test]
    fn fused_substep_solves_full_pipeline_and_fails_closed_without_mutation() {
        let rest = [
            0.0_f32, 0.2, 0.0, 0.2, 0.2, 0.0, 0.0, 0.0, 0.0, 0.2, 0.0, 0.0,
            0.01, 0.2, 0.01, 0.21, 0.2, 0.01,
        ];
        let (mut pos, mut vel) = (rest, [0.0_f32; 18]);
        let (inv_m, radii, fixed) = ([0.0_f32, 1.0, 1.0, 1.0, 1.0, 1.0], [0.06_f32; 6], [1u8, 0, 0, 0, 0, 0]);
        let (pins, pin_frames) = ([4u32], [0.01_f64, 0.2, 0.01, 0.02, 0.21, 0.01]);
        let (dist_pairs, dist_rest, seam_comp) = ([0u32, 1, 0, 2, 1, 3, 2, 3, 1, 5], [0.2_f32, 0.2, 0.2, 0.2, 0.05], [0.0001_f32]);
        let caps = [0.1_f64, -0.1, -0.05, 0.1, 0.3, -0.05, 0.12, -0.09, 0.01, 0.12, 0.31, 0.01, 0.07, 0.5, 0.00001];
        let excl = [0u32, 1, 0, 2, 1, 3, 2, 3, 1, 5];
        let params = [XPBD_FIXED_DT_F64, 0.995_842_007_782_000_2, 0.0, -9.81, 0.0, 0.0, 0.00001, 0.0, 0.12];
        let (mut metrics, mut counts) = ([0.0_f32; XPBD_FINALIZE_METRICS_F32_LEN], [0u32; XPBD_SUBSTEP_COUNTS_U32_LEN]);

        let rc = xpbd_step_substep_f32(
            &mut pos, &mut vel, &rest, &inv_m, &radii, &fixed, &pins, &pin_frames,
            &dist_pairs, &dist_rest, [4, 0, 1], &seam_comp, &caps, &excl, &params,
            6, XPBD_SUBSTEP_FLAG_SELF_COLLISION, 500_000, 1024, &mut metrics, &mut counts,
        ).unwrap();
        assert_eq!(rc, 6);
        assert_eq!((&pos[0..3], &vel[0..3]), (&[0.0, 0.2, 0.0][..], &[0.0, 0.0, 0.0][..]));
        assert!((pos[12] - 0.02).abs() < 1e-6 && (vel[12] - 1.2).abs() < 1e-4);
        assert!(counts[0] > 0 && counts[1] > 0 && counts[4] == XPBD_BUDGET_STATUS_OK);

        let snap = (pos, vel, metrics, counts);
        let mut bad_params = params;
        bad_params[1] = f64::NAN;
        assert_eq!(
            xpbd_step_substep_f32(
                &mut pos, &mut vel, &rest, &inv_m, &radii, &fixed, &pins, &pin_frames,
                &dist_pairs, &dist_rest, [4, 0, 1], &seam_comp, &caps, &excl, &bad_params,
                6, XPBD_SUBSTEP_FLAG_SELF_COLLISION, 500_000, 1024, &mut metrics, &mut counts,
            ),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert_eq!((pos, vel, metrics, counts), snap);
    }
}
