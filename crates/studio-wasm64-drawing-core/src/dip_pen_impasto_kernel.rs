//! 만화 딥펜 스프링-댐퍼·레일로딩, 유화 Kubelka-Munk 임파스토(침착·이류·나이프·Bingham·법선),
//! 2D↔3D Linked-Ink 바리센트릭 재투영 및 Möller–Trumbore 은선 가림 순수 안전 Rust 커널.

#![deny(unsafe_code)]

use std::f64::consts::PI;

use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch};
use crate::{checked_pixel_count, DrawingCoreError};

const MAX_SUBSTEP_MS: f64 = 2.0;
const KM_R_MIN: f64 = 1e-4;
const OIL_YIELD_SCALE: f64 = 1.2;
const OIL_LEVEL_RATE: f64 = 0.12;
const OIL_EPS: f64 = 1e-6;

/// 딥펜 닙 물리 사양 (`spec_f32` 길이 7).
#[derive(Debug, Clone, Copy)]
pub struct DipPenNibSpec {
    pub stiffness: f32,
    pub damping: f32,
    pub threshold: f32,
    pub gap_max: f32,
    pub width_gain: f32,
    pub base_width: f32,
    pub aspect: f32,
}

impl DipPenNibSpec {
    #[must_use]
    pub fn from_slice(s: &[f32; 7]) -> Self {
        Self {
            stiffness: s[0],
            damping: s[1],
            threshold: s[2],
            gap_max: s[3],
            width_gain: s[4],
            base_width: s[5],
            aspect: s[6],
        }
    }
}

/// 필압에 대응하는 정상 상태 목표 닙 벌어짐(px).
#[must_use]
pub fn compute_dip_pen_nib_target(pressure: f32, spec: &DipPenNibSpec) -> f32 {
    let safe_p = if pressure.is_finite() {
        f64::from(pressure)
    } else {
        0.0
    };
    let t = (safe_p - f64::from(spec.threshold)).clamp(0.0, 1.0);
    (t * f64::from(spec.gap_max).max(0.0)) as f32
}

/// 2차 스프링-댐퍼 계로 닙 벌어짐 배치를 전진시킨다 (`out_quads`: 샘플당 `[nib_gap, width, rx, ry]`).
pub fn step_dip_pen_nib_flex_batch(
    state: &mut [f32; 2],
    pressures: &[f32],
    dt_ms_list: &[f32],
    spec: &DipPenNibSpec,
    out_quads: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    let count = pressures.len();
    if dt_ms_list.len() != count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: count,
            actual: dt_ms_list.len(),
        });
    }
    let expected_out = count
        .checked_mul(4)
        .ok_or(DrawingCoreError::InvalidParameter { name: "count" })?;
    if out_quads.len() < expected_out {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_out,
            actual: out_quads.len(),
        });
    }

    let wn = if spec.stiffness.is_finite() {
        f64::from(spec.stiffness).max(1.0)
    } else {
        180.0
    };
    let zeta = if spec.damping.is_finite() && spec.damping > 0.0 {
        f64::from(spec.damping)
    } else {
        1.0
    };
    let wn2 = wn * wn;
    let damp_term = 2.0 * zeta * wn;
    let base_w = f64::from(spec.base_width);
    let w_gain = f64::from(spec.width_gain);
    let aspect = f64::from(spec.aspect).max(0.1);

    let mut g = if state[0].is_finite() { state[0] } else { 0.0 };
    let mut v = if state[1].is_finite() { state[1] } else { 0.0 };

    for i in 0..count {
        let dt_raw = dt_ms_list[i];
        let safe_dt = if dt_raw.is_finite() {
            f64::from(dt_raw).clamp(0.0, 250.0)
        } else {
            0.0
        };
        let target = f64::from(compute_dip_pen_nib_target(pressures[i], spec));
        let steps = ((safe_dt / MAX_SUBSTEP_MS).ceil() as usize).max(1);
        let h = safe_dt / (steps as f64) / 1000.0;

        for _ in 0..steps {
            let acc = wn2 * (target - f64::from(g)) - damp_term * f64::from(v);
            v = (f64::from(v) + acc * h) as f32;
            g = (f64::from(g) + f64::from(v) * h) as f32;
        }
        if g < 0.0 {
            g = 0.0;
            v = 0.0;
        }
        let width = (base_w + f64::from(g) * w_gain).max(0.05) as f32;
        let rx = (f64::from(width) * 0.5) as f32;
        let ry = (f64::from(width) * aspect * 0.5) as f32;
        let base = i * 4;
        out_quads[base] = g;
        out_quads[base + 1] = width;
        out_quads[base + 2] = rx;
        out_quads[base + 3] = ry;
    }

    state[0] = g;
    state[1] = v;
    Ok(count)
}

/// 딥펜 레일로딩 단면 프로파일 `[split_ratio, center_alpha, outer_track_alpha, cross_section_alpha]`.
#[must_use]
pub fn evaluate_dip_pen_railroading_profile(
    nib_gap: f32,
    gap_max: f32,
    railroad_threshold_ratio: f32,
    cross_pos: f32,
) -> [f32; 4] {
    let safe_gap_max = if gap_max.is_finite() {
        f64::from(gap_max).max(1e-4)
    } else {
        1e-4
    };
    let gap_val = if nib_gap.is_finite() {
        f64::from(nib_gap)
    } else {
        0.0
    };
    let gap_ratio = (gap_val / safe_gap_max).clamp(0.0, 1.5);
    let thresh = if railroad_threshold_ratio.is_finite() {
        f64::from(railroad_threshold_ratio).clamp(0.2, 0.98)
    } else {
        0.72
    };
    let split_ratio = if gap_ratio <= thresh {
        0.0_f32
    } else {
        (((gap_ratio - thresh) / (1.0 - thresh).max(0.05)).min(1.0)) as f32
    };
    let sr = f64::from(split_ratio);
    let center_alpha = (1.0 - sr * 0.82).max(0.08) as f32;
    let outer_track_alpha = (0.88 + sr * 0.12).min(1.0) as f32;

    let abs_x = if cross_pos.is_finite() {
        f64::from(cross_pos).abs().min(1.0)
    } else {
        0.0
    };
    let d = (abs_x - 0.72).abs();
    let tine_ridge = (-(d * d) / 0.045).exp();
    let intact = (abs_x * PI * 0.45).cos();
    let split_prof = f64::from(center_alpha) * (1.0 - abs_x * 0.5)
        + sr * tine_ridge * (f64::from(outer_track_alpha) - f64::from(center_alpha) * 0.5);
    let raw_cross = intact * (1.0 - sr) + split_prof * sr;
    let cross_alpha = raw_cross.clamp(0.0, 1.0) as f32;

    [split_ratio, center_alpha, outer_track_alpha, cross_alpha]
}

/// 1D 횡단 알파 LUT (`[-1, 1]` 균등 샘플, 최소 3샘플) 생성.
pub fn sample_dip_pen_cross_section_lut(
    nib_gap: f32,
    gap_max: f32,
    railroad_threshold_ratio: f32,
    out_lut: &mut [f32],
) -> Result<usize, DrawingCoreError> {
    if out_lut.len() < 3 {
        return Err(DrawingCoreError::InvalidParameter {
            name: "sample_count",
        });
    }
    let count = out_lut.len();
    let denom = (count - 1) as f64;
    for (i, slot) in out_lut.iter_mut().enumerate() {
        let cross_pos = ((i as f64) / denom * 2.0 - 1.0) as f32;
        *slot = evaluate_dip_pen_railroading_profile(
            nib_gap,
            gap_max,
            railroad_threshold_ratio,
            cross_pos,
        )[3];
    }
    Ok(count)
}

mod impasto_oil;
pub use impasto_oil::*;
