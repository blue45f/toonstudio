//! 3D 배경 Live Ink · LT(Line & Tone) 고속 래스터 커널.
//!
//! - `decode_three_rgba_depth_and_luma`: Three `RGBADepthPacking` + Rec.709 휘도 단일 패스 디코드
//! - `extract_gbuffer_live_ink_u8`: packed `normal_rgba` 직접 소비 + 전면 깊이 실루엣(은선 제거)
//!   + 법선 크리즈 + 거리 비례 선폭 스케일 선화 응답 생성
//! - `render_cel_and_screentone_rgba`: 채도 보존 셀 양자화 + 회전 안티에일리어싱 망점(`dot/line/crosshatch/noise`)
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use alloc::vec;

use crate::scalar_clamp_sort::{clamp_f32, clamp_f64};
use crate::simd_math::{decode_rec709_luma_4px, decode_three_rgba_depth_4px};
use crate::{
    clamp01_f32, clamp01_f64, floor_f64, pow_unit_f64, round_clamp_u8_f64, round_js_f64,
    sin_cos_f64, sqrt_f32, sqrt_f64, Scene3dKernelError,
};

/// Three.js `RGBADepthPacking` 바이트 언팩 계수 (`studio-bg3d-lt-render.ts` 계약 일치).
const THREE_RGBA_DEPTH_RED: f64 = 1.0 / 256.0;
const THREE_RGBA_DEPTH_GREEN: f64 = 1.0 / 65_536.0;
const THREE_RGBA_DEPTH_BLUE: f64 = 1.0 / 16_777_216.0;
const THREE_RGBA_DEPTH_ALPHA: f64 = 1.0 / (255.0 * 16_777_216.0);

const MINIMUM_DEPTH_RANGE: f64 = 1.0 / 1_024.0;
const LARGE_DISCONTINUITY: f64 = 0.125;
const SQRT1_2_F64: f64 = core::f64::consts::FRAC_1_SQRT_2;

/// `decode_three_rgba_depth_and_luma` 상하 반전 플래그 비트.
pub const DECODE_FLAG_FLIP_DEPTH_Y: u32 = 1 << 0;
pub const DECODE_FLAG_FLIP_COLOR_Y: u32 = 1 << 1;

/// `extract_gbuffer_live_ink_u8` 설정 파라미터.
#[derive(Debug, Clone, Copy)]
pub struct LiveInkGbufferConfig {
    pub depth_threshold: f32,
    pub depth_softness: f32,
    pub crease_cos: f32,
    pub line_strength: f32,
    pub near_width_px: f32,
    pub far_width_px: f32,
    pub luma_weight: f32,
    pub hidden_line_removal: bool,
}

/// 톤 합성 모드.
#[repr(u32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LtToneMode {
    FlatColor = 0,
    CelColor = 1,
    GrayscaleCel = 2,
    Screentone = 3,
}

impl LtToneMode {
    #[inline]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::FlatColor),
            1 => Some(Self::CelColor),
            2 => Some(Self::GrayscaleCel),
            3 => Some(Self::Screentone),
            _ => None,
        }
    }
}

/// 스크린톤 망점 패턴 종류.
#[repr(u32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LtScreentonePattern {
    Dot = 0,
    Line = 1,
    Crosshatch = 2,
    Noise = 3,
}

impl LtScreentonePattern {
    #[inline]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Dot),
            1 => Some(Self::Line),
            2 => Some(Self::Crosshatch),
            3 => Some(Self::Noise),
            _ => None,
        }
    }
}

/// 셀/스크린톤 렌더 설정 (`studio-bg3d-lt-render.ts` 위상·계수 계약 일치).
#[derive(Debug, Clone, Copy)]
pub struct LtToneRenderConfig {
    pub mode: LtToneMode,
    pub pattern: LtScreentonePattern,
    pub levels: u32,
    pub opacity: f32,
    pub frequency: f32,
    pub angle_degrees: f32,
    pub wave_amount: f32,
    pub ink_strength: f32,
    pub window_x: u32,
    pub window_y: u32,
}

/// Three `RGBADepthPacking` 깊이와 Rec.709 휘도를 단일 패스로 디코드한다.
///
/// `flip_flags`: `bit0 = flip_depth_y`, `bit1 = flip_color_y`.
pub fn decode_three_rgba_depth_and_luma(
    width: usize,
    height: usize,
    depth_rgba: Option<&[u8]>,
    color_rgba: Option<&[u8]>,
    flip_flags: u32,
    mut out_depth: Option<&mut [f32]>,
    mut out_luma: Option<&mut [f32]>,
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixel_count = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let rgba_bytes = pixel_count
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;

    if let (Some(src), Some(dst)) = (depth_rgba, out_depth.as_deref()) {
        if src.len() != rgba_bytes || dst.len() != pixel_count {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    } else if depth_rgba.is_some() != out_depth.is_some() {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    if let (Some(src), Some(dst)) = (color_rgba, out_luma.as_deref()) {
        if src.len() != rgba_bytes || dst.len() != pixel_count {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    } else if color_rgba.is_some() != out_luma.is_some() {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let flip_depth = (flip_flags & DECODE_FLAG_FLIP_DEPTH_Y) != 0;
    let flip_color = (flip_flags & DECODE_FLAG_FLIP_COLOR_Y) != 0;

    for target_y in 0..height {
        let depth_src_y = if flip_depth {
            height - 1 - target_y
        } else {
            target_y
        };
        let color_src_y = if flip_color {
            height - 1 - target_y
        } else {
            target_y
        };
        let target_row = target_y * width;
        let depth_row = depth_src_y * width;
        let color_row = color_src_y * width;

        if let (Some(src), Some(dst)) = (depth_rgba, out_depth.as_deref_mut()) {
            let src_row = &src[depth_row * 4..(depth_row + width) * 4];
            let dst_row = &mut dst[target_row..target_row + width];
            let simd_blocks = width / 4;
            for b in 0..simd_blocks {
                let s_off = b * 16;
                let mut block = [0u8; 16];
                block.copy_from_slice(&src_row[s_off..s_off + 16]);
                let vals = decode_three_rgba_depth_4px(&block);
                let d_off = b * 4;
                dst_row[d_off] = vals[0];
                dst_row[d_off + 1] = vals[1];
                dst_row[d_off + 2] = vals[2];
                dst_row[d_off + 3] = vals[3];
            }
            for (x, dst_px) in dst_row.iter_mut().enumerate().skip(simd_blocks * 4) {
                let off = x * 4;
                let value = f64::from(src_row[off]) * THREE_RGBA_DEPTH_RED
                    + f64::from(src_row[off + 1]) * THREE_RGBA_DEPTH_GREEN
                    + f64::from(src_row[off + 2]) * THREE_RGBA_DEPTH_BLUE
                    + f64::from(src_row[off + 3]) * THREE_RGBA_DEPTH_ALPHA;
                *dst_px = clamp01_f64(value) as f32;
            }
        }
        if let (Some(src), Some(dst)) = (color_rgba, out_luma.as_deref_mut()) {
            let src_row = &src[color_row * 4..(color_row + width) * 4];
            let dst_row = &mut dst[target_row..target_row + width];
            let simd_blocks = width / 4;
            for b in 0..simd_blocks {
                let s_off = b * 16;
                let mut block = [0u8; 16];
                block.copy_from_slice(&src_row[s_off..s_off + 16]);
                let vals = decode_rec709_luma_4px(&block);
                let d_off = b * 4;
                dst_row[d_off] = vals[0];
                dst_row[d_off + 1] = vals[1];
                dst_row[d_off + 2] = vals[2];
                dst_row[d_off + 3] = vals[3];
            }
            for (x, dst_px) in dst_row.iter_mut().enumerate().skip(simd_blocks * 4) {
                let off = x * 4;
                let lum = (f64::from(src_row[off]) * 0.2126
                    + f64::from(src_row[off + 1]) * 0.7152
                    + f64::from(src_row[off + 2]) * 0.0722)
                    / 255.0;
                *dst_px = clamp01_f64(lum) as f32;
            }
        }
    }

    Ok(pixel_count)
}

#[inline]
fn smooth_response(value: f64, threshold: f64, softness: f64) -> f64 {
    if value <= threshold {
        return 0.0;
    }
    let span = softness.max(1e-5);
    let t = clamp01_f64((value - threshold) / span);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn directional_depth_pair(
    center: f64,
    first: f64,
    second: f64,
    inv_range: f64,
    weight: f64,
) -> (f64, f64) {
    let d1 = (first - center) * inv_range * weight;
    let d2 = (second - center) * inv_range * weight;
    let farther = d1.max(d2).max(0.0);
    let nearer = (-d1).max(-d2).max(0.0);
    (farther, nearer)
}

/// packed `normal_rgba`를 직접 소비하고 전면 깊이 실루엣(은선 제거)·법선 크리즈·거리 비례 선폭을 적용해
/// Live Ink 선화 응답(`u8`)을 생성한다.
pub fn extract_gbuffer_live_ink_u8(
    width: usize,
    height: usize,
    depth: &[f32],
    normal_rgba: &[u8],
    luma: Option<&[f32]>,
    config: &LiveInkGbufferConfig,
    out_ink: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixel_count = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let rgba_bytes = pixel_count
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if depth.len() != pixel_count
        || normal_rgba.len() != rgba_bytes
        || out_ink.len() != pixel_count
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if let Some(l) = luma {
        if l.len() != pixel_count {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    }
    if !config.depth_threshold.is_finite()
        || !config.depth_softness.is_finite()
        || !config.crease_cos.is_finite()
        || !config.line_strength.is_finite()
        || !config.near_width_px.is_finite()
        || !config.far_width_px.is_finite()
        || config.line_strength < 0.0
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    let strength = clamp01_f64(f64::from(config.line_strength));
    let depth_thr = f64::from(config.depth_threshold).max(0.0);
    let depth_soft = f64::from(config.depth_softness).max(1e-4);
    let crease_cos = clamp_f64(f64::from(config.crease_cos), -1.0, 1.0);
    let luma_weight = clamp01_f64(f64::from(config.luma_weight));
    let needs_dilation = config.near_width_px.max(config.far_width_px) > 1.05;

    let mut thin = if needs_dilation {
        vec![0u8; pixel_count]
    } else {
        vec![]
    };
    let thin_buf: &mut [u8] = if needs_dilation {
        &mut thin
    } else {
        out_ink.fill(0);
        out_ink
    };

    if width >= 3 && height >= 3 {
        for y in 1..height - 1 {
            let row = y * width;
            for x in 1..width - 1 {
                let idx = row + x;
                let center = f64::from(depth[idx]);
                if !center.is_finite() {
                    continue;
                }
                let inv_range = 1.0 / (1.0 - center).max(MINIMUM_DEPTH_RANGE);
                let mut farther = 0.0_f64;
                let mut nearer = 0.0_f64;

                let pairs = [
                    (depth[idx - 1], depth[idx + 1], 1.0),
                    (depth[idx - width], depth[idx + width], 1.0),
                    (depth[idx - width - 1], depth[idx + width + 1], SQRT1_2_F64),
                    (depth[idx - width + 1], depth[idx + width - 1], SQRT1_2_F64),
                ];
                for (a, b, w) in pairs {
                    let (f, n) =
                        directional_depth_pair(center, f64::from(a), f64::from(b), inv_range, w);
                    if f > farther {
                        farther = f;
                    }
                    if n > nearer {
                        nearer = n;
                    }
                }

                let depth_edge = if config.hidden_line_removal {
                    (farther - nearer).max(0.0)
                } else {
                    farther.max(nearer)
                };
                let mut resp = smooth_response(depth_edge, depth_thr, depth_soft);

                if let Some(lum) = luma {
                    if luma_weight > 0.0 {
                        let gx = -f64::from(lum[idx - width - 1])
                            + f64::from(lum[idx - width + 1])
                            - 2.0 * f64::from(lum[idx - 1])
                            + 2.0 * f64::from(lum[idx + 1])
                            - f64::from(lum[idx + width - 1])
                            + f64::from(lum[idx + width + 1]);
                        let gy = -f64::from(lum[idx - width - 1])
                            - 2.0 * f64::from(lum[idx - width])
                            - f64::from(lum[idx - width + 1])
                            + f64::from(lum[idx + width - 1])
                            + 2.0 * f64::from(lum[idx + width])
                            + f64::from(lum[idx + width + 1]);
                        let mag = sqrt_f64(gx * gx + gy * gy) * 0.25;
                        let lum_resp =
                            smooth_response(mag, depth_thr * 1.5, depth_soft) * luma_weight;
                        if lum_resp > resp {
                            resp = lum_resp;
                        }
                    }
                }

                let byte = round_clamp_u8_f64(resp * strength * 255.0);
                if byte > thin_buf[idx] {
                    thin_buf[idx] = byte;
                }
            }
        }
    }

    // Packed normal_rgba 직접 크리즈 추출 (단방향 비교로 1px 선폭 유지)
    let crease_byte = round_clamp_u8_f64(strength * 255.0);
    if crease_byte > 0 {
        for y in 0..height {
            let row = y * width;
            for x in 0..width {
                let a = row + x;
                let off_a = a * 4;
                if normal_rgba[off_a + 3] == 0 {
                    continue;
                }
                let za = f64::from(depth[a]);
                if za >= 1.0 {
                    continue;
                }
                let ax = f64::from(normal_rgba[off_a]) * 2.0 - 255.0;
                let ay = f64::from(normal_rgba[off_a + 1]) * 2.0 - 255.0;
                let az = f64::from(normal_rgba[off_a + 2]) * 2.0 - 255.0;
                let len_a_sq = ax * ax + ay * ay + az * az;
                if len_a_sq <= 0.0 {
                    continue;
                }

                let mut neighbors = [usize::MAX; 2];
                let mut n_count = 0usize;
                if x + 1 < width {
                    neighbors[n_count] = a + 1;
                    n_count += 1;
                }
                if y + 1 < height {
                    neighbors[n_count] = a + width;
                    n_count += 1;
                }

                for &b in &neighbors[..n_count] {
                    let off_b = b * 4;
                    if normal_rgba[off_b + 3] == 0 {
                        continue;
                    }
                    let zb = f64::from(depth[b]);
                    if zb >= 1.0 {
                        continue;
                    }
                    let min_z = za.min(zb);
                    let range = (1.0 - min_z).max(MINIMUM_DEPTH_RANGE);
                    if config.hidden_line_removal && (za - zb).abs() > LARGE_DISCONTINUITY * range {
                        continue;
                    }
                    let bx = f64::from(normal_rgba[off_b]) * 2.0 - 255.0;
                    let by = f64::from(normal_rgba[off_b + 1]) * 2.0 - 255.0;
                    let bz = f64::from(normal_rgba[off_b + 2]) * 2.0 - 255.0;
                    let len_b_sq = bx * bx + by * by + bz * bz;
                    let prod = sqrt_f64(len_a_sq * len_b_sq);
                    if prod <= 0.0 {
                        continue;
                    }
                    let cosine = clamp_f64((ax * bx + ay * by + az * bz) / prod, -1.0, 1.0);
                    if cosine < crease_cos - 0.0001 {
                        let target = if za <= zb { a } else { b };
                        if crease_byte > thin_buf[target] {
                            thin_buf[target] = crease_byte;
                        }
                    }
                }
            }
        }
    }

    if needs_dilation {
        out_ink.fill(0);
        let near_w = clamp_f32(config.near_width_px, 0.25, 8.0);
        let far_w = clamp_f32(config.far_width_px, 0.25, 8.0);
        for y in 0..height {
            let row = y * width;
            for x in 0..width {
                let idx = row + x;
                let base_ink = thin[idx];
                if base_ink == 0 {
                    continue;
                }
                let d = clamp01_f32(depth[idx]);
                let width_px = near_w + (far_w - near_w) * d;
                let radius = clamp_f32((width_px - 1.0) * 0.5, 0.0, 4.0);
                if radius <= 0.05 {
                    if base_ink > out_ink[idx] {
                        out_ink[idx] = base_ink;
                    }
                    continue;
                }
                let r_ceil = (radius + 0.5) as isize;
                let y0 = (y as isize - r_ceil).max(0) as usize;
                let y1 = (y as isize + r_ceil).min(height as isize - 1) as usize;
                let x0 = (x as isize - r_ceil).max(0) as usize;
                let x1 = (x as isize + r_ceil).min(width as isize - 1) as usize;
                for ny in y0..=y1 {
                    let dy = (ny as f32) - (y as f32);
                    let dst_row = ny * width;
                    for nx in x0..=x1 {
                        let dx = (nx as f32) - (x as f32);
                        let dist = sqrt_f32(dx * dx + dy * dy);
                        let cov = clamp01_f32(radius + 0.5 - dist);
                        if cov <= 0.0 {
                            continue;
                        }
                        let val = ((f32::from(base_ink) * cov) + 0.5) as u8;
                        let dst_idx = dst_row + nx;
                        if val > out_ink[dst_idx] {
                            out_ink[dst_idx] = val;
                        }
                    }
                }
            }
        }
    }

    let mut active_pixels = 0usize;
    for &v in out_ink.iter() {
        if v > 0 {
            active_pixels += 1;
        }
    }
    Ok(active_pixels)
}

#[inline]
fn fractional_f64(value: f64) -> f64 {
    value - floor_f64(value)
}

#[inline]
fn noise_rank(cell_x: i32, cell_y: i32) -> f64 {
    let mut hash =
        cell_x.wrapping_mul(374_761_393) ^ cell_y.wrapping_mul(668_265_263);
    hash = (hash ^ ((hash as u32) >> 13) as i32).wrapping_mul(1_274_126_177);
    let unsigned = ((hash as u32) ^ ((hash as u32) >> 16)) as f64;
    unsigned / 4_294_967_296.0
}

#[inline]
fn screentone_pattern_rank(
    pattern: LtScreentonePattern,
    x: f64,
    y: f64,
    period: f64,
    cosine: f64,
    sine: f64,
    wave_amount: f64,
) -> f64 {
    let horizontal = (x + 0.5) * cosine + (y + 0.5) * sine;
    let wave = if wave_amount.abs() > 1e-9 {
        let (s, _) = sin_cos_f64(horizontal * core::f64::consts::PI / (period * 2.0));
        s * wave_amount * period * 0.5
    } else {
        0.0
    };
    let vertical = -(x + 0.5) * sine + (y + 0.5) * cosine + wave;
    let inv_period = 1.0 / period;
    let u = fractional_f64(horizontal * inv_period);
    let v = fractional_f64(vertical * inv_period);
    match pattern {
        LtScreentonePattern::Line => ((v - 0.5).abs() * 2.0).min(1.0),
        LtScreentonePattern::Crosshatch => {
            let lu = ((u - 0.5).abs() * 2.0).min(1.0);
            let lv = ((v - 0.5).abs() * 2.0).min(1.0);
            lu.min(lv)
        }
        LtScreentonePattern::Noise => {
            let cx = floor_f64(horizontal * inv_period) as i32;
            let cy = floor_f64(vertical * inv_period) as i32;
            noise_rank(cx, cy)
        }
        LtScreentonePattern::Dot => {
            let dx = u - 0.5;
            let dy = v - 0.5;
            (core::f64::consts::PI * (dx * dx + dy * dy)).min(1.0)
        }
    }
}

/// 채도 보존 셀 양자화 및 안티에일리어싱 회전 망점(`dot/line/crosshatch/noise`, `window_x/window_y` 위상 유지)
/// RGBA 레이어를 생성한다.
pub fn render_cel_and_screentone_rgba(
    width: usize,
    height: usize,
    color_rgba: &[u8],
    luma: &[f32],
    config: &LtToneRenderConfig,
    out_rgba: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if width == 0 || height == 0 {
        return Err(Scene3dKernelError::InvalidDimensions);
    }
    let pixel_count = width
        .checked_mul(height)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let rgba_bytes = pixel_count
        .checked_mul(4)
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    if color_rgba.len() != rgba_bytes
        || luma.len() != pixel_count
        || out_rgba.len() != rgba_bytes
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !(2..=8).contains(&config.levels)
        || !config.opacity.is_finite()
        || config.opacity < 0.0
        || config.opacity > 1.0
        || !config.frequency.is_finite()
        || config.frequency < 1.0
        || !config.angle_degrees.is_finite()
        || !config.wave_amount.is_finite()
        || !config.ink_strength.is_finite()
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    out_rgba.fill(0);
    if config.opacity <= 0.0 {
        return Ok(0);
    }

    let steps = f64::from(config.levels - 1);
    let opacity = f64::from(config.opacity);
    let ink_strength = clamp01_f64(f64::from(config.ink_strength));
    let period = clamp_f64(600.0 / f64::from(config.frequency), 2.0, 256.0);
    let aa_width = clamp_f64(1.0 / period, 0.03, 0.2);
    let angle_rad = f64::from(config.angle_degrees) * core::f64::consts::PI / 180.0;
    let (sine, cosine) = sin_cos_f64(angle_rad);
    let wave_amount = f64::from(config.wave_amount);
    let win_x = f64::from(config.window_x);
    let win_y = f64::from(config.window_y);

    let mut visible_pixels = 0usize;

    for y in 0..height {
        let global_y = (y as f64) + win_y;
        let row = y * width;
        for x in 0..width {
            let idx = row + x;
            let off = idx * 4;
            let src_a = color_rgba[off + 3];
            if src_a == 0 {
                continue;
            }
            let lum = clamp01_f64(f64::from(luma[idx]));
            let adjusted = if config.mode == LtToneMode::CelColor {
                clamp01_f64((lum - 0.5) * 1.35 + 0.5)
            } else {
                lum
            };
            let gray = round_js_f64(adjusted * steps) / steps;

            match config.mode {
                LtToneMode::FlatColor => {
                    let alpha = round_clamp_u8_f64(f64::from(src_a) * opacity);
                    if alpha == 0 {
                        continue;
                    }
                    out_rgba[off] = color_rgba[off];
                    out_rgba[off + 1] = color_rgba[off + 1];
                    out_rgba[off + 2] = color_rgba[off + 2];
                    out_rgba[off + 3] = alpha;
                    visible_pixels += 1;
                }
                LtToneMode::CelColor => {
                    let alpha = round_clamp_u8_f64(f64::from(src_a) * opacity);
                    if alpha == 0 {
                        continue;
                    }
                    let src_lum = lum.max(1.0 / 255.0);
                    let scale = gray / src_lum;
                    out_rgba[off] = round_clamp_u8_f64(
                        clamp01_f64((f64::from(color_rgba[off]) / 255.0) * scale) * 255.0,
                    );
                    out_rgba[off + 1] = round_clamp_u8_f64(
                        clamp01_f64((f64::from(color_rgba[off + 1]) / 255.0) * scale) * 255.0,
                    );
                    out_rgba[off + 2] = round_clamp_u8_f64(
                        clamp01_f64((f64::from(color_rgba[off + 2]) / 255.0) * scale) * 255.0,
                    );
                    out_rgba[off + 3] = alpha;
                    visible_pixels += 1;
                }
                LtToneMode::GrayscaleCel => {
                    let alpha = round_clamp_u8_f64(f64::from(src_a) * opacity);
                    if alpha == 0 {
                        continue;
                    }
                    let g = round_clamp_u8_f64(gray * 255.0);
                    out_rgba[off] = g;
                    out_rgba[off + 1] = g;
                    out_rgba[off + 2] = g;
                    out_rgba[off + 3] = alpha;
                    visible_pixels += 1;
                }
                LtToneMode::Screentone => {
                    let coverage = pow_unit_f64(1.0 - gray, 0.85);
                    let rank = screentone_pattern_rank(
                        config.pattern,
                        (x as f64) + win_x,
                        global_y,
                        period,
                        cosine,
                        sine,
                        wave_amount,
                    );
                    let ink = clamp01_f64((coverage - rank) / aa_width + 0.5);
                    let alpha =
                        round_clamp_u8_f64(f64::from(src_a) * opacity * ink_strength * ink);
                    if alpha == 0 {
                        continue;
                    }
                    // 검정 망점 잉크 (RGB = 0, alpha = 망점 커버리지)
                    out_rgba[off + 3] = alpha;
                    visible_pixels += 1;
                }
            }
        }
    }

    Ok(visible_pixels)
}
