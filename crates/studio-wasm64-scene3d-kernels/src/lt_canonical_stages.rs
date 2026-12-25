//! 정본 LT(Line & Tone) 5종 스테이지 및 WebGPU RGBA 리드백 정규화 커널.
//!
//! 1. `extract_lt_depth_edge_channels`  ↔ `studio-bg3d-lt-depth-edges.ts`
//! 2. `extract_lt_normal_edges`         ↔ `studio-bg3d-lt-normal-edges.ts`
//! 3. `build_lt_outline_proximity`      ↔ `studio-bg3d-lt-line-suppression.ts`
//! 4. `stroke_lt_line_response`         ↔ `studio-bg3d-lt-line-stroke.ts` / `studio-bg3d-lt-variable-stroke.ts`
//! 5. `normalize_webgpu_rgba_readback`  ↔ `studio-bg3d-readback-normalize.ts`
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use alloc::vec;

use crate::scalar_clamp_sort::clamp_f64;
use crate::simd_math::sqrt_f64;
use crate::{sin_cos_f64, Scene3dKernelError};

/// `[0, +inf)` 비음수 정규화 응답을 `Math.round(clamp01(v) * 255)`와 비트 동등하게 `u8` 변환.
#[inline]
pub(crate) fn round_unit_u8(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 1.0 {
        255
    } else {
        let x = v * 255.0;
        if x < 0.5 {
            0
        } else {
            (x + 0.5) as u8
        }
    }
}

pub const LT_DEPTH_EDGE_MAX_PIXELS: usize = 8_388_608;
pub const LT_OUTLINE_BAND_PX: usize = 3;
pub const LT_OUTLINE_BAND_WEIGHTS: [u32; 4] = [256, 192, 128, 64];

pub const LT_DEPTH_FLAG_ORTHO_OFFSET: u32 = 1 << 0;
pub const LT_DEPTH_FLAG_INCLUDE_CREASES: u32 = 1 << 1;
pub const LT_STROKE_FLAG_DIAGONAL_MIDPOINTS: u32 = 1 << 0;
pub const READBACK_FLAG_FLIP_Y: u32 = 1 << 0;
pub const READBACK_FLAG_ZERO_TRANSPARENT_RGB: u32 = 1 << 1;

const MINIMUM_DEPTH_RANGE: f64 = 1.0 / 1_024.0;
const LARGE_DISCONTINUITY: f64 = 0.125;
const DIAGONAL_DISTANCE_WEIGHT: f64 = core::f64::consts::FRAC_1_SQRT_2;
pub(crate) const WEIGHT_SCALE: f64 = 256.0;

#[inline]
fn lt_depth_range(center: f64, ortho_offset: Option<f64>) -> f64 {
    match ortho_offset {
        None => (1.0 - center).max(MINIMUM_DEPTH_RANGE),
        Some(offset) => (center + offset).max(f64::EPSILON),
    }
}

#[inline]
fn validate_depth_samples(depth: &[f32]) -> Result<(), Scene3dKernelError> {
    for &s in depth {
        if !s.is_finite() || s < 0.0 || s > 1.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    Ok(())
}

#[inline]
fn validate_ortho_offset(ortho_offset: Option<f64>) -> Result<(), Scene3dKernelError> {
    if let Some(off) = ortho_offset {
        if !off.is_finite() || off < 0.0 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    Ok(())
}

#[inline]
fn directional_depth_features(
    center: f64,
    first: f64,
    second: f64,
    inv_range: f64,
    weight: f64,
) -> (f64, f64, f64) {
    let d1 = (first - center) * inv_range * weight;
    let d2 = (second - center) * inv_range * weight;
    (
        d1.max(d2).max(0.0),
        (-d1).max(-d2).max(0.0),
        (d1 + d2).abs(),
    )
}

#[inline(never)]
pub(crate) fn count_nonzero(buf: &[u8]) -> usize {
    let mut n = 0usize;
    for &v in buf {
        if v > 0 {
            n += 1;
        }
    }
    n
}

/// 1) 깊이 윤곽(`contour`)·굴곡(`crease`)·가림 후면(`occluded`) 3채널을 단일 패스로 추출한다.
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn extract_lt_depth_edge_channels(
    width: usize,
    height: usize,
    depth: &[f32],
    ortho_offset: Option<f64>,
    include_creases: bool,
    out_contour: &mut [u8],
    mut out_crease: Option<&mut [u8]>,
    mut out_occluded: Option<&mut [u8]>,
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if pixels > LT_DEPTH_EDGE_MAX_PIXELS {
        return Err(Scene3dKernelError::BudgetExceeded);
    }
    if depth.len() != pixels
        || out_contour.len() != pixels
        || out_crease.as_deref().is_some_and(|b| b.len() != pixels)
        || out_occluded.as_deref().is_some_and(|b| b.len() != pixels)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    validate_ortho_offset(ortho_offset)?;
    validate_depth_samples(depth)?;

    out_contour.fill(0);
    if let Some(cr) = out_crease.as_deref_mut() {
        cr.fill(0);
    }
    if let Some(occ) = out_occluded.as_deref_mut() {
        occ.fill(0);
    }
    if width < 3 || height < 3 {
        return Ok(0);
    }

    let merge_crease = out_crease.is_none() && include_creases;
    let has_ortho = ortho_offset.is_some();
    let ortho_val = ortho_offset.unwrap_or(0.0);
    let mut active_contour = 0usize;
    for y in 1..height - 1 {
        let row = y * width;
        let prev_row = row - width;
        let next_row = row + width;
        for x in 1..width - 1 {
            let idx = row + x;
            let c_f32 = depth[idx];
            // 3x3 완전 평탄 영역(배경·단일 평면 등)은 f64 연산 없이 즉시 스킵 (출력은 이미 0)
            let d_l = depth[idx - 1];
            let d_r = depth[idx + 1];
            let d_u = depth[prev_row + x];
            let d_d = depth[next_row + x];
            let d_ul = depth[prev_row + x - 1];
            let d_dr = depth[next_row + x + 1];
            let d_ur = depth[prev_row + x + 1];
            let d_dl = depth[next_row + x - 1];
            if d_l == c_f32
                && d_r == c_f32
                && d_u == c_f32
                && d_d == c_f32
                && d_ul == c_f32
                && d_dr == c_f32
                && d_ur == c_f32
                && d_dl == c_f32
            {
                continue;
            }
            let center = f64::from(c_f32);
            let range = if has_ortho {
                (center + ortho_val).max(f64::EPSILON)
            } else {
                (1.0 - center).max(MINIMUM_DEPTH_RANGE)
            };
            let inv_range = 1.0 / range;
            let (f0, n0, c0) =
                directional_depth_features(center, f64::from(d_l), f64::from(d_r), inv_range, 1.0);
            let (f1, n1, c1) =
                directional_depth_features(center, f64::from(d_u), f64::from(d_d), inv_range, 1.0);
            let (f2, n2, c2) = directional_depth_features(
                center,
                f64::from(d_ul),
                f64::from(d_dr),
                inv_range,
                DIAGONAL_DISTANCE_WEIGHT,
            );
            let (f3, n3, c3) = directional_depth_features(
                center,
                f64::from(d_ur),
                f64::from(d_dl),
                inv_range,
                DIAGONAL_DISTANCE_WEIGHT,
            );

            let farther = f0.max(f1).max(f2).max(f3);
            let nearer = n0.max(n1).max(n2).max(n3);
            let curvature = c0.max(c1).max(c2).max(c3);
            let fg = (farther - nearer).max(0.0);
            let mut c_byte = round_unit_u8(fg);
            if let Some(occ) = out_occluded.as_deref_mut() {
                if nearer > farther {
                    occ[idx] = round_unit_u8(nearer - farther);
                }
            }
            let crease_feat = if farther.max(nearer) < LARGE_DISCONTINUITY || fg > 0.0 {
                curvature
            } else {
                0.0
            };
            let cr_byte = round_unit_u8(crease_feat);
            if let Some(cr) = out_crease.as_deref_mut() {
                if include_creases && cr_byte > 0 {
                    cr[idx] = cr_byte;
                }
            } else if merge_crease && cr_byte > c_byte {
                c_byte = cr_byte;
            }
            if c_byte > 0 {
                out_contour[idx] = c_byte;
                active_contour += 1;
            }
        }
    }
    Ok(active_contour)
}

/// 2) 법선 꺾임 크리즈(우측/하단 단방향 비교, `threshold_cos - 0.0001`, 차폐 경계 제외) 추출.
#[inline(never)]
pub fn extract_lt_normal_edges(
    width: usize,
    height: usize,
    normal_rgba: &[u8],
    depth: &[f32],
    ortho_offset: Option<f64>,
    crease_angle_degrees: f64,
    out_edges: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if pixels > LT_DEPTH_EDGE_MAX_PIXELS {
        return Err(Scene3dKernelError::BudgetExceeded);
    }
    let rgba_bytes = pixels
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if normal_rgba.len() != rgba_bytes || depth.len() != pixels || out_edges.len() != pixels {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !crease_angle_degrees.is_finite()
        || crease_angle_degrees < 0.0
        || crease_angle_degrees > 180.0
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    validate_ortho_offset(ortho_offset)?;
    validate_depth_samples(depth)?;

    out_edges.fill(0);
    let (_, threshold_cos) = sin_cos_f64(crease_angle_degrees * core::f64::consts::PI / 180.0);
    let threshold = threshold_cos - 0.0001;

    let compare = |a: usize, b: usize, response: &mut [u8]| {
        let (oa, ob) = (a * 4, b * 4);
        if normal_rgba[oa + 3] == 0 || normal_rgba[ob + 3] == 0 {
            return;
        }
        // 동일 RGB 법선은 내적 1.0 > threshold(<= 0.9999)이므로 즉시 스킵 (비트 동등).
        if normal_rgba[oa] == normal_rgba[ob]
            && normal_rgba[oa + 1] == normal_rgba[ob + 1]
            && normal_rgba[oa + 2] == normal_rgba[ob + 2]
        {
            return;
        }
        let (za, zb) = (f64::from(depth[a]), f64::from(depth[b]));
        if za >= 1.0
            || zb >= 1.0
            || (za - zb).abs() > LARGE_DISCONTINUITY * lt_depth_range(za.min(zb), ortho_offset)
        {
            return;
        }
        let (ax, ay, az) = (
            f64::from(normal_rgba[oa]) * 2.0 - 255.0,
            f64::from(normal_rgba[oa + 1]) * 2.0 - 255.0,
            f64::from(normal_rgba[oa + 2]) * 2.0 - 255.0,
        );
        let (bx, by, bz) = (
            f64::from(normal_rgba[ob]) * 2.0 - 255.0,
            f64::from(normal_rgba[ob + 1]) * 2.0 - 255.0,
            f64::from(normal_rgba[ob + 2]) * 2.0 - 255.0,
        );
        let len_prod = sqrt_f64((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz));
        if len_prod == 0.0 {
            return;
        }
        let cosine = clamp_f64((ax * bx + ay * by + az * bz) / len_prod, -1.0, 1.0);
        if cosine < threshold {
            response[if za <= zb { a } else { b }] = 255;
        }
    };

    for y in 0..height {
        let row = y * width;
        for x in 0..width {
            let p = row + x;
            if x + 1 < width {
                compare(p, p + 1, out_edges);
            }
            if y + 1 < height {
                compare(p, p + width, out_edges);
            }
        }
    }
    Ok(count_nonzero(out_edges))
}

/// 3) 내부선 억제용 윤곽 근접도(`BAND_PX=3`, `[256, 192, 128, 64]` 정수 분리 확산).
#[inline(never)]
pub fn build_lt_outline_proximity(
    evidence: &[u8],
    width: usize,
    height: usize,
    out_proximity: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixels = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if evidence.len() != pixels || out_proximity.len() != pixels {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }

    let mut horizontal = vec![0u8; pixels];
    for y in 0..height {
        let row = y * width;
        for x in 0..width {
            let val = u32::from(evidence[row + x]);
            if val == 0 {
                continue;
            }
            for t in x.saturating_sub(LT_OUTLINE_BAND_PX)..=(x + LT_OUTLINE_BAND_PX).min(width - 1)
            {
                let cand = ((val * LT_OUTLINE_BAND_WEIGHTS[t.abs_diff(x)] + 128) >> 8) as u8;
                if cand > horizontal[row + t] {
                    horizontal[row + t] = cand;
                }
            }
        }
    }

    out_proximity.fill(0);
    for y in 0..height {
        let row = y * width;
        for x in 0..width {
            let val = u32::from(horizontal[row + x]);
            if val == 0 {
                continue;
            }
            for t in y.saturating_sub(LT_OUTLINE_BAND_PX)..=(y + LT_OUTLINE_BAND_PX).min(height - 1)
            {
                let idx = t * width + x;
                let cand = ((val * LT_OUTLINE_BAND_WEIGHTS[t.abs_diff(y)] + 128) >> 8) as u8;
                if cand > out_proximity[idx] {
                    out_proximity[idx] = cand;
                }
            }
        }
    }
    Ok(count_nonzero(out_proximity))
}

pub use crate::lt_stroke_splat::{normalize_webgpu_rgba_readback, stroke_lt_line_response};
pub(crate) use crate::lt_stroke_splat::{stroke_lt_const_into, stroke_lt_variable_with_fn};
