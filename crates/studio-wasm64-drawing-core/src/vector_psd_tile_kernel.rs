//! 실시간 벡터라이저 · 스트리밍 PSD/PSB 헤더 파서 · 64비트 256×256 타일 가상 메모리 스와퍼.

use std::collections::{HashMap, HashSet};

use crate::DrawingCoreError;

/// 기본 캔버스 타일 한 변 크기(px).
pub const TILE_DIM: u32 = 256;
/// 256×256 RGBA8 타일 1개의 비압축 바이트 크기(256 KiB).
pub const TILE_RGBA_BYTES: u64 = (TILE_DIM as u64) * (TILE_DIM as u64) * 4;
/// WebAssembly 32비트 주소 공간 경계(4 GiB).
const WASM32_LIMIT_BYTES: u64 = 1u64 << 32;

// ---------------------------------------------------------------------------
// 1. 실시간 Ramer-Douglas-Peucker + 3차 베지어 곡선 피팅 벡터라이저
// ---------------------------------------------------------------------------

/// 필압이 포함된 2D 입력 스트로크 샘플.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct StrokePoint2D {
    pub x: f32,
    pub y: f32,
    pub pressure: f32,
}

/// 피팅된 3차 베지어 곡선 세그먼트.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CubicBezierSegment {
    pub p0: [f32; 2],
    pub c1: [f32; 2],
    pub c2: [f32; 2],
    pub p3: [f32; 2],
    pub width_start: f32,
    pub width_end: f32,
}

impl CubicBezierSegment {
    /// 매개변수 `t ∈ [0, 1]`에서 3차 베지어 곡선 좌표를 평가한다.
    #[must_use]
    pub fn eval(&self, t: f32) -> [f32; 2] {
        let u = 1.0 - t;
        let b0 = u * u * u;
        let b1 = 3.0 * u * u * t;
        let b2 = 3.0 * u * t * t;
        let b3 = t * t * t;
        [
            b0 * self.p0[0] + b1 * self.c1[0] + b2 * self.c2[0] + b3 * self.p3[0],
            b0 * self.p0[1] + b1 * self.c1[1] + b2 * self.c2[1] + b3 * self.p3[1],
        ]
    }
}

/// 벡터라이징 완료 결과.
#[derive(Debug, Clone, PartialEq)]
pub struct VectorizedStroke {
    pub simplified_points: Vec<StrokePoint2D>,
    pub segments: Vec<CubicBezierSegment>,
    pub max_fit_error: f32,
    pub compression_ratio: f32,
}

#[inline]
fn point_segment_distance(pt: StrokePoint2D, a: StrokePoint2D, b: StrokePoint2D) -> f32 {
    let abx = b.x - a.x;
    let aby = b.y - a.y;
    let apx = pt.x - a.x;
    let apy = pt.y - a.y;
    let ab_len_sq = abx * abx + aby * aby;
    if ab_len_sq <= 1e-12 {
        return apx.hypot(apy);
    }
    let t = ((apx * abx + apy * aby) / ab_len_sq).clamp(0.0, 1.0);
    let proj_x = a.x + t * abx;
    let proj_y = a.y + t * aby;
    (pt.x - proj_x).hypot(pt.y - proj_y)
}

/// 스택 기반 비재귀 Ramer-Douglas-Peucker 폴리라인 단순화.
fn simplify_rdp(points: &[StrokePoint2D], epsilon: f32) -> Vec<StrokePoint2D> {
    let n = points.len();
    if n <= 2 || epsilon <= 0.0 {
        return points.to_vec();
    }

    let mut keep = vec![false; n];
    keep[0] = true;
    keep[n - 1] = true;

    let mut stack = vec![(0usize, n - 1)];
    while let Some((start, end)) = stack.pop() {
        if end <= start + 1 {
            continue;
        }
        let mut max_dist = -1.0_f32;
        let mut split_idx = start;
        let a = points[start];
        let b = points[end];
        for (idx, &pt) in points.iter().enumerate().take(end).skip(start + 1) {
            let d = point_segment_distance(pt, a, b);
            if d > max_dist {
                max_dist = d;
                split_idx = idx;
            }
        }
        if max_dist > epsilon && split_idx > start && split_idx < end {
            keep[split_idx] = true;
            stack.push((start, split_idx));
            stack.push((split_idx, end));
        }
    }

    points
        .iter()
        .enumerate()
        .filter_map(|(i, &p)| if keep[i] { Some(p) } else { None })
        .collect()
}

#[inline]
fn normalize_vec2(dx: f32, dy: f32) -> [f32; 2] {
    let len = dx.hypot(dy);
    if len > 1e-6 {
        [dx / len, dy / len]
    } else {
        [1.0, 0.0]
    }
}

/// Schneider 최소제곱 3차 베지어 단일 세그먼트 피팅.
fn fit_single_cubic(
    pts: &[StrokePoint2D],
    tan_left: [f32; 2],
    tan_right: [f32; 2],
) -> (CubicBezierSegment, Vec<f32>) {
    let first = pts[0];
    let last = pts[pts.len() - 1];
    let n = pts.len();

    // 현 길이(chord-length) 매개변수화
    let mut u = vec![0.0_f32; n];
    let mut total_len = 0.0_f32;
    for i in 1..n {
        total_len += (pts[i].x - pts[i - 1].x).hypot(pts[i].y - pts[i - 1].y);
        u[i] = total_len;
    }
    if total_len > 1e-6 {
        for v in &mut u {
            *v /= total_len;
        }
    } else {
        for (i, v) in u.iter_mut().enumerate() {
            *v = i as f32 / (n.saturating_sub(1).max(1) as f32);
        }
    }

    let chord = (last.x - first.x).hypot(last.y - first.y);
    let default_alpha = (chord / 3.0).max(1e-3);

    if n <= 2 {
        let seg = CubicBezierSegment {
            p0: [first.x, first.y],
            c1: [
                first.x + tan_left[0] * default_alpha,
                first.y + tan_left[1] * default_alpha,
            ],
            c2: [
                last.x + tan_right[0] * default_alpha,
                last.y + tan_right[1] * default_alpha,
            ],
            p3: [last.x, last.y],
            width_start: first.pressure.clamp(0.0, 1.0),
            width_end: last.pressure.clamp(0.0, 1.0),
        };
        return (seg, u);
    }

    let mut c00 = 0.0_f64;
    let mut c01 = 0.0_f64;
    let mut c11 = 0.0_f64;
    let mut x0 = 0.0_f64;
    let mut x1 = 0.0_f64;

    for (i, &pt) in pts.iter().enumerate() {
        let t = f64::from(u[i]);
        let inv = 1.0 - t;
        let b0 = inv * inv * inv;
        let b1 = 3.0 * inv * inv * t;
        let b2 = 3.0 * inv * t * t;
        let b3 = t * t * t;

        let a1x = f64::from(tan_left[0]) * b1;
        let a1y = f64::from(tan_left[1]) * b1;
        let a2x = f64::from(tan_right[0]) * b2;
        let a2y = f64::from(tan_right[1]) * b2;

        c00 += a1x * a1x + a1y * a1y;
        c01 += a1x * a2x + a1y * a2y;
        c11 += a2x * a2x + a2y * a2y;

        let base_x = (b0 + b1) * f64::from(first.x) + (b2 + b3) * f64::from(last.x);
        let base_y = (b0 + b1) * f64::from(first.y) + (b2 + b3) * f64::from(last.y);
        let rx = f64::from(pt.x) - base_x;
        let ry = f64::from(pt.y) - base_y;

        x0 += a1x * rx + a1y * ry;
        x1 += a2x * rx + a2y * ry;
    }

    let det = c00 * c11 - c01 * c01;
    let (mut alpha_l, mut alpha_r) = if det.abs() > 1e-12 {
        (
            ((x0 * c11 - x1 * c01) / det) as f32,
            ((c00 * x1 - c01 * x0) / det) as f32,
        )
    } else {
        (default_alpha, default_alpha)
    };

    let seg_eps = 1e-6 * chord;
    if !alpha_l.is_finite()
        || !alpha_r.is_finite()
        || alpha_l < seg_eps
        || alpha_r < seg_eps
        || alpha_l > chord * 2.0
        || alpha_r > chord * 2.0
    {
        alpha_l = default_alpha;
        alpha_r = default_alpha;
    }

    let seg = CubicBezierSegment {
        p0: [first.x, first.y],
        c1: [
            first.x + tan_left[0] * alpha_l,
            first.y + tan_left[1] * alpha_l,
        ],
        c2: [
            last.x + tan_right[0] * alpha_r,
            last.y + tan_right[1] * alpha_r,
        ],
        p3: [last.x, last.y],
        width_start: first.pressure.clamp(0.0, 1.0),
        width_end: last.pressure.clamp(0.0, 1.0),
    };
    (seg, u)
}

fn max_cubic_fit_error(pts: &[StrokePoint2D], seg: &CubicBezierSegment, u: &[f32]) -> (f32, usize) {
    let mut max_err = 0.0_f32;
    let mut split_idx = pts.len() / 2;
    for (i, (&pt, &t)) in pts.iter().zip(u.iter()).enumerate() {
        let eval = seg.eval(t);
        let err = (pt.x - eval[0]).hypot(pt.y - eval[1]);
        if err > max_err {
            max_err = err;
            split_idx = i;
        }
    }
    (max_err, split_idx)
}

/// Ramer-Douglas-Peucker 단순화 후 최소제곱 3차 베지어 곡선으로 선화를 실시간 벡터라이징한다.
pub fn vectorize_stroke_to_cubic_beziers(
    points: &[StrokePoint2D],
    rdp_epsilon: f32,
    bezier_error_tolerance: f32,
) -> Result<VectorizedStroke, DrawingCoreError> {
    if !rdp_epsilon.is_finite() || rdp_epsilon < 0.0 {
        return Err(DrawingCoreError::InvalidParameter {
            name: "rdp_epsilon",
        });
    }
    if !bezier_error_tolerance.is_finite() || bezier_error_tolerance <= 0.0 {
        return Err(DrawingCoreError::InvalidParameter {
            name: "bezier_error_tolerance",
        });
    }
    for pt in points {
        if !pt.x.is_finite() || !pt.y.is_finite() || !pt.pressure.is_finite() {
            return Err(DrawingCoreError::InvalidParameter {
                name: "stroke_point",
            });
        }
    }

    if points.len() < 2 {
        return Ok(VectorizedStroke {
            simplified_points: points.to_vec(),
            segments: Vec::new(),
            max_fit_error: 0.0,
            compression_ratio: 1.0,
        });
    }

    let simplified = simplify_rdp(points, rdp_epsilon);
    if simplified.len() < 2 {
        return Ok(VectorizedStroke {
            simplified_points: simplified,
            segments: Vec::new(),
            max_fit_error: 0.0,
            compression_ratio: 1.0,
        });
    }

    // 스택 기반 분할 정복 3차 베지어 피팅 (재귀 오버플로 방지)
    let mut segments = Vec::new();
    let mut max_error = 0.0_f32;
    let init_tan_l = normalize_vec2(
        simplified[1].x - simplified[0].x,
        simplified[1].y - simplified[0].y,
    );
    let last_i = simplified.len() - 1;
    let init_tan_r = normalize_vec2(
        simplified[last_i - 1].x - simplified[last_i].x,
        simplified[last_i - 1].y - simplified[last_i].y,
    );

    let mut stack = vec![(0usize, last_i, init_tan_l, init_tan_r, 0u8)];
    while let Some((start, end, tan_l, tan_r, depth)) = stack.pop() {
        let slice = &simplified[start..=end];
        let (seg, u) = fit_single_cubic(slice, tan_l, tan_r);
        let (err, local_split) = max_cubic_fit_error(slice, &seg, &u);
        let global_split = start + local_split;

        if err <= bezier_error_tolerance
            || end <= start + 2
            || depth >= 10
            || global_split <= start
            || global_split >= end
        {
            if err > max_error {
                max_error = err;
            }
            segments.push(seg);
        } else {
            let prev = simplified[global_split - 1];
            let next = simplified[global_split + 1];
            let tan_center_right = normalize_vec2(prev.x - next.x, prev.y - next.y);
            let tan_center_left = [-tan_center_right[0], -tan_center_right[1]];
            // 오른쪽을 먼저 push해야 왼쪽 세그먼트가 순서대로 출력된다.
            stack.push((global_split, end, tan_center_left, tan_r, depth + 1));
            stack.push((start, global_split, tan_l, tan_center_right, depth + 1));
        }
    }

    let compression_ratio = if segments.is_empty() {
        1.0
    } else {
        points.len() as f32 / segments.len() as f32
    };

    Ok(VectorizedStroke {
        simplified_points: simplified,
        segments,
        max_fit_error: max_error,
        compression_ratio,
    })
}

// ---------------------------------------------------------------------------
// 2. 스트리밍 대용량 PSD/PSB 바이너리 헤더 고속 파서
// ---------------------------------------------------------------------------

/// Adobe PSD/PSB 컬러 모드 식별자.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PsdColorMode {
    Bitmap,
    Grayscale,
    Indexed,
    Rgb,
    Cmyk,
    Multichannel,
    Duotone,
    Lab,
    Unknown(u16),
}

impl PsdColorMode {
    fn from_u16(code: u16) -> Self {
        match code {
            0 => Self::Bitmap,
            1 => Self::Grayscale,
            2 => Self::Indexed,
            3 => Self::Rgb,
            4 => Self::Cmyk,
            7 => Self::Multichannel,
            8 => Self::Duotone,
            9 => Self::Lab,
            other => Self::Unknown(other),
        }
    }
}

/// 스트리밍 파싱된 PSD/PSB 헤더 및 섹션 64비트 오프셋 메타데이터.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PsdHeaderInfo {
    pub version: u16,
    pub is_psb: bool,
    pub channels: u16,
    pub height: u32,
    pub width: u32,
    pub depth_bits: u16,
    pub color_mode: PsdColorMode,
    pub color_mode_data_offset: u64,
    pub color_mode_data_length: u64,
    pub image_resources_offset: u64,
    pub image_resources_length: u64,
    pub layer_and_mask_offset: u64,
    pub layer_and_mask_length: u64,
    pub image_data_offset: u64,
    pub estimated_uncompressed_rgba_bytes: u64,
    pub requires_memory64: bool,
}

fn read_be_u16(bytes: &[u8], offset: usize) -> Result<u16, DrawingCoreError> {
    let slice = bytes
        .get(offset..offset + 2)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: offset + 2,
            actual: bytes.len(),
        })?;
    Ok(u16::from_be_bytes([slice[0], slice[1]]))
}

fn read_be_u32(bytes: &[u8], offset: usize) -> Result<u32, DrawingCoreError> {
    let slice = bytes
        .get(offset..offset + 4)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: offset + 4,
            actual: bytes.len(),
        })?;
    Ok(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_be_u64(bytes: &[u8], offset: usize) -> Result<u64, DrawingCoreError> {
    let slice = bytes
        .get(offset..offset + 8)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: offset + 8,
            actual: bytes.len(),
        })?;
    Ok(u64::from_be_bytes([
        slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
    ]))
}

/// Adobe PSD(`version=1`) 및 PSB 대용량 문서(`version=2`)의 26바이트 헤더와 섹션 오프셋을
/// 전체 파일 복사 없이 64비트 오프셋 산술로 스트리밍 파싱한다.
pub fn parse_psd_header_streaming(bytes: &[u8]) -> Result<PsdHeaderInfo, DrawingCoreError> {
    if bytes.len() < 26 {
        return Err(DrawingCoreError::TruncatedInput {
            expected_min: 26,
            actual: bytes.len(),
        });
    }
    if &bytes[0..4] != b"8BPS" {
        return Err(DrawingCoreError::InvalidPsdSignature);
    }

    let version = read_be_u16(bytes, 4)?;
    if version != 1 && version != 2 {
        return Err(DrawingCoreError::UnsupportedPsdVersion(version));
    }
    let is_psb = version == 2;

    let channels = read_be_u16(bytes, 12)?;
    let height = read_be_u32(bytes, 14)?;
    let width = read_be_u32(bytes, 18)?;
    let depth_bits = read_be_u16(bytes, 22)?;
    let color_mode_raw = read_be_u16(bytes, 24)?;

    if channels == 0 || channels > 56 {
        return Err(DrawingCoreError::InvalidParameter { name: "channels" });
    }
    let max_dim = if is_psb { 300_000 } else { 30_000 };
    if width == 0 || height == 0 || width > max_dim || height > max_dim {
        return Err(DrawingCoreError::InvalidDimensions { width, height });
    }
    if !matches!(depth_bits, 1 | 8 | 16 | 32) {
        return Err(DrawingCoreError::InvalidParameter { name: "depth_bits" });
    }

    // 섹션 2: Color Mode Data (offset 26)
    let color_mode_data_offset = 26u64;
    let color_mode_data_length = u64::from(read_be_u32(bytes, 26)?);
    let image_resources_offset = color_mode_data_offset
        .checked_add(4)
        .and_then(|v| v.checked_add(color_mode_data_length))
        .ok_or(DrawingCoreError::InvalidParameter {
            name: "color_mode_data_length",
        })?;

    // 섹션 3: Image Resources
    let ir_off_usize =
        usize::try_from(image_resources_offset).map_err(|_| DrawingCoreError::TruncatedInput {
            expected_min: usize::MAX,
            actual: bytes.len(),
        })?;
    let image_resources_length = u64::from(read_be_u32(bytes, ir_off_usize)?);
    let layer_and_mask_offset = image_resources_offset
        .checked_add(4)
        .and_then(|v| v.checked_add(image_resources_length))
        .ok_or(DrawingCoreError::InvalidParameter {
            name: "image_resources_length",
        })?;

    // 섹션 4: Layer and Mask Information (PSD: u32 길이, PSB: u64 길이)
    let lm_off_usize =
        usize::try_from(layer_and_mask_offset).map_err(|_| DrawingCoreError::TruncatedInput {
            expected_min: usize::MAX,
            actual: bytes.len(),
        })?;
    let (lm_len_field_size, layer_and_mask_length) = if is_psb {
        (8u64, read_be_u64(bytes, lm_off_usize)?)
    } else {
        (4u64, u64::from(read_be_u32(bytes, lm_off_usize)?))
    };

    let image_data_offset = layer_and_mask_offset
        .checked_add(lm_len_field_size)
        .and_then(|v| v.checked_add(layer_and_mask_length))
        .ok_or(DrawingCoreError::InvalidParameter {
            name: "layer_and_mask_length",
        })?;

    let estimated_uncompressed_rgba_bytes = u64::from(width)
        .saturating_mul(u64::from(height))
        .saturating_mul(4);
    let requires_memory64 = is_psb || estimated_uncompressed_rgba_bytes >= WASM32_LIMIT_BYTES;

    Ok(PsdHeaderInfo {
        version,
        is_psb,
        channels,
        height,
        width,
        depth_bits,
        color_mode: PsdColorMode::from_u16(color_mode_raw),
        color_mode_data_offset,
        color_mode_data_length,
        image_resources_offset,
        image_resources_length,
        layer_and_mask_offset,
        layer_and_mask_length,
        image_data_offset,
        estimated_uncompressed_rgba_bytes,
        requires_memory64,
    })
}

mod virtual_tiles;
pub use virtual_tiles::*;
#[cfg(test)]
mod tests;
