//! 3D 텍스처 VRAM 레지던시 예산 플래너 및 오버랩 헤일로 타일 RGBA 무이음새 스티칭 커널.
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use alloc::vec::Vec;

use crate::scalar_clamp_sort::{copy_slice_range, heapsort_u32_by};
use crate::Scene3dKernelError;

/// VRAM 레지던시 액션 코드.
pub const VRAM_ACTION_KEEP_FULL: u8 = 0;
pub const VRAM_ACTION_COMPRESS_BC1: u8 = 1;
pub const VRAM_ACTION_DOWNSAMPLE_MIP: u8 = 2;
pub const VRAM_ACTION_EVICT: u8 = 3;

/// 원거리 밉 다운샘플 우선 임계 거리(미터).
const FAR_MIP_DISTANCE_M: f32 = 15.0;

/// VRAM 레지던시 계획 요약.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VramResidencyPlanSummary {
    pub initial_bytes: u64,
    pub final_resident_bytes: u64,
    pub total_saved_bytes: u64,
    pub action_counts: [u32; 4],
}

#[inline]
const fn retained_bytes_for_action(bytes: u32, action: u8) -> u32 {
    if bytes == 0 {
        return 0;
    }
    match action {
        VRAM_ACTION_KEEP_FULL => bytes,
        VRAM_ACTION_COMPRESS_BC1 => {
            let b = bytes.div_ceil(8);
            if b < 8 && bytes >= 8 {
                8
            } else {
                b
            }
        }
        VRAM_ACTION_DOWNSAMPLE_MIP => {
            let b = bytes.div_ceil(4);
            if b < 4 && bytes >= 4 {
                4
            } else {
                b
            }
        }
        _ => 0,
    }
}

#[inline(never)]
fn sort_vram_candidates(
    indices: &mut [u32],
    distances_m: &[f32],
    last_used_ticks: &[u32],
    tex_bytes: &[u32],
    current_tick: u32,
    age_first: bool,
) {
    heapsort_u32_by(indices, &|a_u32, b_u32| {
        let (a, b) = (a_u32 as usize, b_u32 as usize);
        let age_a = current_tick.saturating_sub(last_used_ticks[a]);
        let age_b = current_tick.saturating_sub(last_used_ticks[b]);
        let da = if distances_m[a].is_finite() {
            distances_m[a]
        } else {
            0.0
        };
        let db = if distances_m[b].is_finite() {
            distances_m[b]
        } else {
            0.0
        };
        let primary = if age_first {
            age_b.cmp(&age_a).then_with(|| db.total_cmp(&da))
        } else {
            db.total_cmp(&da).then_with(|| age_b.cmp(&age_a))
        };
        primary
            .then_with(|| tex_bytes[b].cmp(&tex_bytes[a]))
            .then_with(|| a.cmp(&b))
    });
}

/// 텍스처별 `(bytes, distance_m, visible_flag, last_used_tick, pinned_flag)`와 `budget_bytes`로
/// `0=KeepFull, 1=CompressBc1, 2=DownsampleMip, 3=Evict` 액션과 절감 바이트를 결정론적으로 산출한다.
#[allow(clippy::too_many_arguments)]
pub fn plan_vram_residency_actions(
    tex_bytes: &[u32],
    distances_m: &[f32],
    visible_flags: &[u8],
    last_used_ticks: &[u32],
    pinned_flags: &[u8],
    current_tick: u32,
    budget_bytes: u64,
    out_actions: &mut [u8],
    out_saved_bytes: &mut [u32],
) -> Result<VramResidencyPlanSummary, Scene3dKernelError> {
    let n = tex_bytes.len();
    if distances_m.len() != n
        || visible_flags.len() != n
        || last_used_ticks.len() != n
        || pinned_flags.len() != n
        || out_actions.len() != n
        || out_saved_bytes.len() != n
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    out_actions.fill(VRAM_ACTION_KEEP_FULL);
    out_saved_bytes.fill(0);

    let mut initial_bytes = 0u64;
    for &b in tex_bytes {
        initial_bytes = initial_bytes.saturating_add(u64::from(b));
    }

    if initial_bytes <= budget_bytes {
        return Ok(VramResidencyPlanSummary {
            initial_bytes,
            final_resident_bytes: initial_bytes,
            total_saved_bytes: 0,
            action_counts: [n as u32, 0, 0, 0],
        });
    }

    let mut resident = initial_bytes;
    let mut invisible_candidates: Vec<u32> = Vec::new();
    let mut far_visible: Vec<u32> = Vec::new();
    let mut near_visible: Vec<u32> = Vec::new();

    for i in 0..n {
        if pinned_flags[i] != 0 || tex_bytes[i] == 0 {
            continue;
        }
        let idx_u32 = i as u32;
        if visible_flags[i] == 0 {
            invisible_candidates.push(idx_u32);
        } else {
            let d = if distances_m[i].is_finite() {
                distances_m[i].max(0.0)
            } else {
                0.0
            };
            if d >= FAR_MIP_DISTANCE_M {
                far_visible.push(idx_u32);
            } else {
                near_visible.push(idx_u32);
            }
        }
    }

    // 비가시: 오래 미사용 → 원거리 → 대용량 순, 가시: 원거리 → 오래 미사용 → 대용량 순
    sort_vram_candidates(
        &mut invisible_candidates,
        distances_m,
        last_used_ticks,
        tex_bytes,
        current_tick,
        true,
    );
    sort_vram_candidates(
        &mut far_visible,
        distances_m,
        last_used_ticks,
        tex_bytes,
        current_tick,
        false,
    );
    sort_vram_candidates(
        &mut near_visible,
        distances_m,
        last_used_ticks,
        tex_bytes,
        current_tick,
        false,
    );

    let mut apply_action = |idx_u32: u32, new_action: u8, cur_resident: &mut u64| {
        let idx = idx_u32 as usize;
        let cur_retained = retained_bytes_for_action(tex_bytes[idx], out_actions[idx]);
        let next_retained = retained_bytes_for_action(tex_bytes[idx], new_action);
        if next_retained < cur_retained {
            let delta = u64::from(cur_retained - next_retained);
            *cur_resident = cur_resident.saturating_sub(delta);
            out_actions[idx] = new_action;
            out_saved_bytes[idx] = tex_bytes[idx].saturating_sub(next_retained);
        }
    };

    // 1단계: 비가시 비고정 텍스처 즉시 퇴거(Evict)
    for &idx in &invisible_candidates {
        if resident <= budget_bytes {
            break;
        }
        apply_action(idx, VRAM_ACTION_EVICT, &mut resident);
    }

    // 2단계: 원거리 가시 텍스처 밉 다운샘플(DownsampleMip)
    for &idx in &far_visible {
        if resident <= budget_bytes {
            break;
        }
        apply_action(idx, VRAM_ACTION_DOWNSAMPLE_MIP, &mut resident);
    }

    // 3단계: 근거리 가시 텍스처 해상도 유지 BC1 압축(CompressBc1)
    for &idx in &near_visible {
        if resident <= budget_bytes {
            break;
        }
        apply_action(idx, VRAM_ACTION_COMPRESS_BC1, &mut resident);
    }

    // 4단계: 여전히 예산 초과 시 원거리 텍스처 BC1 추가 압축 → 최종 퇴거
    for &idx in &far_visible {
        if resident <= budget_bytes {
            break;
        }
        apply_action(idx, VRAM_ACTION_COMPRESS_BC1, &mut resident);
    }
    for list in [&far_visible, &near_visible] {
        for &idx in list {
            if resident <= budget_bytes {
                break;
            }
            apply_action(idx, VRAM_ACTION_EVICT, &mut resident);
        }
    }

    let mut action_counts = [0u32; 4];
    let mut total_saved_bytes = 0u64;
    for i in 0..n {
        let act = out_actions[i] as usize;
        if act < 4 {
            action_counts[act] += 1;
        }
        total_saved_bytes = total_saved_bytes.saturating_add(u64::from(out_saved_bytes[i]));
    }

    Ok(VramResidencyPlanSummary {
        initial_bytes,
        final_resident_bytes: resident,
        total_saved_bytes,
        action_counts,
    })
}

/// `halo_px` 오버랩 영역을 제외한 타일 RGBA 내부 영역(`[crop_x..crop_x+copy_w, crop_y..crop_y+copy_h]`)을
/// 최종 출력 버퍼(`full_w × full_h`)의 `(dst_x, dst_y)` 위치로 무이음새 크롭·스티칭한다.
#[allow(clippy::too_many_arguments)]
pub fn stitch_halo_tile_rgba(
    tile_rgba: &[u8],
    tile_w: usize,
    tile_h: usize,
    crop_x: usize,
    crop_y: usize,
    copy_w: usize,
    copy_h: usize,
    dst_rgba: &mut [u8],
    full_w: usize,
    full_h: usize,
    dst_x: usize,
    dst_y: usize,
) -> Result<usize, Scene3dKernelError> {
    if tile_w == 0 || tile_h == 0 || full_w == 0 || full_h == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let tile_bytes = tile_w
        .checked_mul(tile_h)
        .and_then(|p| p.checked_mul(4))
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let full_bytes = full_w
        .checked_mul(full_h)
        .and_then(|p| p.checked_mul(4))
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if tile_rgba.len() != tile_bytes || dst_rgba.len() != full_bytes {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if crop_x.checked_add(copy_w).is_none_or(|e| e > tile_w)
        || crop_y.checked_add(copy_h).is_none_or(|e| e > tile_h)
        || dst_x.checked_add(copy_w).is_none_or(|e| e > full_w)
        || dst_y.checked_add(copy_h).is_none_or(|e| e > full_h)
    {
        return Err(Scene3dKernelError::OutOfBounds);
    }
    if copy_w == 0 || copy_h == 0 {
        return Ok(0);
    }

    let row_bytes = copy_w * 4;
    let src_stride = tile_w * 4;
    let dst_stride = full_w * 4;
    let src_x_off = crop_x * 4;
    let dst_x_off = dst_x * 4;

    for row in 0..copy_h {
        let src_start = (crop_y + row) * src_stride + src_x_off;
        let dst_start = (dst_y + row) * dst_stride + dst_x_off;
        copy_slice_range(dst_rgba, dst_start, tile_rgba, src_start, row_bytes);
    }

    Ok(copy_w * copy_h)
}
