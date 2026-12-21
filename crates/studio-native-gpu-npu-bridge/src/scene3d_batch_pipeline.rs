//! 로컬 Native64 사이드카 전용 3D 멀티샷 G-Buffer LT 배치 베이커 및 대량 GLB 프리플라이트 파이프라인.
//!
//! - 외부 `crates.io` 의존성 0개, `#![deny(unsafe_code)]`, panic 없는 `Result` 기반 바이너리 파싱.
//! - 멀티샷 G-Buffer 타일(RGBA + 깊이 + 법선 RGBA)에서 실루엣(은선 제거)·법선 크리즈·셀/망점 레이어를 추출하고
//!   네이티브 SIMD 타일 합성기(`composite_tile_native_simd`)로 일괄 합성한다.
//! - GLB 바이너리 헤더·청크·glTF 2.0 JSON·BIN 정점 바운딩·바닥 접지(`|min_y| <= 1e-3`)·프로필 예산을 일괄 검증한다.

#![deny(unsafe_code)]

use std::time::Instant;

use crate::ipc_protocol::crc32_ieee;
use crate::simd_compositor::{active_simd_backend_name, composite_tile_native_simd, NativeBlendMode};
use crate::BridgeError;

mod glb_preflight;
mod wire_codec;

pub use glb_preflight::{build_minimal_test_glb, execute_batch3d_glb_preflight};
pub use wire_codec::{
    decode_batch3d_glb_preflight_request, decode_batch3d_glb_preflight_response,
    decode_batch3d_lt_bake_request, decode_batch3d_lt_bake_response,
    encode_batch3d_glb_preflight_request, encode_batch3d_glb_preflight_response,
    encode_batch3d_lt_bake_request, encode_batch3d_lt_bake_response,
    run_batch3d_ipc_self_test_json,
};

pub const BATCH3D_PAYLOAD_VERSION: u16 = 1;
pub const BATCH3D_LT_REQUEST_MAGIC: [u8; 4] = *b"B3LT";
pub const BATCH3D_LT_RESPONSE_MAGIC: [u8; 4] = *b"R3LT";
pub const BATCH3D_GLB_REQUEST_MAGIC: [u8; 4] = *b"B3GP";
pub const BATCH3D_GLB_RESPONSE_MAGIC: [u8; 4] = *b"R3GP";

pub const BATCH3D_LT_OUTPUT_FLAG_COMPOSITE_RGBA: u8 = 1 << 0;
pub const BATCH3D_LT_OUTPUT_FLAG_LINE_RGBA: u8 = 1 << 1;
pub const BATCH3D_LT_OUTPUT_FLAG_TONE_RGBA: u8 = 1 << 2;

pub const BATCH3D_MAX_LT_SHOTS: usize = 64;
pub const BATCH3D_MAX_LT_SHOT_PIXELS: usize = 1_048_576;
pub const BATCH3D_MAX_GLB_ITEMS: usize = 128;
pub const BATCH3D_GLB_GROUND_Y_TOLERANCE_M: f32 = 1e-3;

/// GLB 프리플라이트 위반 비트마스크 상수.
pub struct Batch3dGlbPreflightViolationMask;

impl Batch3dGlbPreflightViolationMask {
    pub const INVALID_GLB_HEADER: u32 = 1 << 0;
    pub const INVALID_GLB_CHUNKS: u32 = 1 << 1;
    pub const INVALID_GLTF_JSON: u32 = 1 << 2;
    pub const MISSING_GEOMETRY_BOUNDS: u32 = 1 << 3;
    pub const GROUND_Y_OFFSET: u32 = 1 << 4;
    pub const TRIANGLES_OVER_BUDGET: u32 = 1 << 5;
    pub const DRAW_CALLS_OVER_BUDGET: u32 = 1 << 6;
    pub const TEXTURE_DIM_OVER_BUDGET: u32 = 1 << 7;
    pub const TEXTURE_VRAM_OVER_BUDGET: u32 = 1 << 8;
    pub const FILE_SIZE_OVER_BUDGET: u32 = 1 << 9;
    pub const MATERIALS_OVER_BUDGET: u32 = 1 << 10;
}

/// 3D LT 톤/망점 생성 모드.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Batch3dLtToneMode {
    None = 0,
    Flat = 1,
    Cel = 2,
    Screentone = 3,
}

impl Batch3dLtToneMode {
    pub const fn to_wire_id(self) -> u8 {
        self as u8
    }

    pub const fn from_wire_id(id: u8) -> Option<Self> {
        match id {
            0 => Some(Self::None),
            1 => Some(Self::Flat),
            2 => Some(Self::Cel),
            3 => Some(Self::Screentone),
            _ => None,
        }
    }
}

/// 멀티샷 G-Buffer LT 베이크 단일 컷 입력.
#[derive(Debug, Clone, PartialEq)]
pub struct Batch3dLtShotInput {
    pub shot_id: String,
    pub width: u32,
    pub height: u32,
    pub window_x: u32,
    pub window_y: u32,
    pub depth_threshold: f32,
    pub crease_angle_deg: f32,
    pub line_strength: f32,
    pub hidden_line_removal: bool,
    pub tone_mode: Batch3dLtToneMode,
    pub tone_levels: u8,
    pub tone_opacity_u8: u8,
    pub tone_frequency: f32,
    pub tone_angle_deg: f32,
    pub ink_color_rgb: [u8; 3],
    pub output_flags: u8,
    pub color_rgba: Vec<u8>,
    pub depth_f32: Vec<f32>,
    pub normal_rgba: Vec<u8>,
}

/// 멀티샷 G-Buffer LT 베이크 단일 컷 출력 및 무결성 요약.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Batch3dLtShotOutput {
    pub shot_id: String,
    pub width: u32,
    pub height: u32,
    pub processing_us: u32,
    pub active_ink_pixels: u32,
    pub silhouette_pixels: u32,
    pub crease_pixels: u32,
    pub line_layer_crc32: u32,
    pub tone_layer_crc32: u32,
    pub composite_crc32: u32,
    pub composite_rgba: Vec<u8>,
    pub line_rgba: Vec<u8>,
    pub tone_rgba: Vec<u8>,
}

/// 멀티샷 G-Buffer LT 일괄 실행 요약.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Batch3dLtBakeBatchResult {
    pub simd_backend: String,
    pub total_processing_us: u32,
    pub total_active_ink_pixels: u32,
    pub batch_crc32: u32,
    pub shots: Vec<Batch3dLtShotOutput>,
}

/// GLB 품질 게이트 예산 프로필.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Batch3dGlbPreflightProfile {
    DesktopHero = 0,
    MobileHero = 1,
    WebtoonSceneCluster = 2,
}

/// GLB 프로필별 상한 예산.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Batch3dGlbPreflightBudget {
    pub max_triangles: u32,
    pub max_draw_calls: u32,
    pub max_texture_dimension: u32,
    pub max_texture_vram_bytes: u64,
    pub max_file_bytes: u32,
    pub max_materials: u32,
}

impl Batch3dGlbPreflightProfile {
    pub const fn to_wire_id(self) -> u8 {
        self as u8
    }

    pub const fn from_wire_id(id: u8) -> Option<Self> {
        match id {
            0 => Some(Self::DesktopHero),
            1 => Some(Self::MobileHero),
            2 => Some(Self::WebtoonSceneCluster),
            _ => None,
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::DesktopHero => "desktop-hero",
            Self::MobileHero => "mobile-hero",
            Self::WebtoonSceneCluster => "webtoon-scene-cluster",
        }
    }

    pub const fn budget(self) -> Batch3dGlbPreflightBudget {
        match self {
            Self::DesktopHero => Batch3dGlbPreflightBudget {
                max_triangles: 500_000,
                max_draw_calls: 8,
                max_texture_dimension: 4_096,
                max_texture_vram_bytes: 256 * 1024 * 1024,
                max_file_bytes: 20 * 1024 * 1024,
                max_materials: 4,
            },
            Self::MobileHero => Batch3dGlbPreflightBudget {
                max_triangles: 150_000,
                max_draw_calls: 4,
                max_texture_dimension: 2_048,
                max_texture_vram_bytes: 128 * 1024 * 1024,
                max_file_bytes: 6 * 1024 * 1024,
                max_materials: 2,
            },
            Self::WebtoonSceneCluster => Batch3dGlbPreflightBudget {
                max_triangles: 40_000,
                max_draw_calls: 2,
                max_texture_dimension: 1_024,
                max_texture_vram_bytes: 32 * 1024 * 1024,
                max_file_bytes: 2 * 1024 * 1024,
                max_materials: 3,
            },
        }
    }
}

/// GLB 프리플라이트 입력 항목.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Batch3dGlbPreflightItem {
    pub asset_id: String,
    pub profile: Batch3dGlbPreflightProfile,
    pub declared_max_texture_dim: u32,
    pub declared_texture_vram_bytes: u64,
    pub glb_bytes: Vec<u8>,
}

/// GLB 프리플라이트 단건 검증 결과.
#[derive(Debug, Clone, PartialEq)]
pub struct Batch3dGlbPreflightItemResult {
    pub asset_id: String,
    pub profile: Batch3dGlbPreflightProfile,
    pub passed: bool,
    pub violation_mask: u32,
    pub file_bytes: u32,
    pub triangle_count: u32,
    pub draw_call_count: u32,
    pub material_count: u32,
    pub max_texture_dimension: u32,
    pub estimated_texture_vram_bytes: u64,
    pub bounds_min: [f32; 3],
    pub bounds_max: [f32; 3],
    pub ground_y_offset_m: f32,
    pub glb_crc32: u32,
    pub processing_us: u32,
}

/// GLB 프리플라이트 배치 검증 결과.
#[derive(Debug, Clone, PartialEq)]
pub struct Batch3dGlbPreflightBatchResult {
    pub passed_count: u32,
    pub failed_count: u32,
    pub total_processing_us: u32,
    pub batch_crc32: u32,
    pub items: Vec<Batch3dGlbPreflightItemResult>,
}

pub(crate) fn bad_payload(field: &'static str, reason: impl Into<String>) -> BridgeError {
    BridgeError::InvalidBatchPayload {
        field,
        reason: reason.into(),
    }
}

#[inline]
fn mul255(ch: u8, alpha: u8) -> u8 {
    let prod = u16::from(ch) * u16::from(alpha) + 128;
    ((prod + (prod >> 8)) >> 8) as u8
}

#[inline]
fn decode_unit_normal(normal_rgba: &[u8], pixel_index: usize) -> Option<[f32; 3]> {
    let off = pixel_index * 4;
    if normal_rgba[off + 3] == 0 {
        return None;
    }
    let nx = (f32::from(normal_rgba[off]) / 255.0) * 2.0 - 1.0;
    let ny = (f32::from(normal_rgba[off + 1]) / 255.0) * 2.0 - 1.0;
    let nz = (f32::from(normal_rgba[off + 2]) / 255.0) * 2.0 - 1.0;
    let len_sq = nx * nx + ny * ny + nz * nz;
    if len_sq < 1e-6 {
        return None;
    }
    let inv = len_sq.sqrt().recip();
    Some([nx * inv, ny * inv, nz * inv])
}

pub(crate) fn validate_lt_shot_input(shot: &Batch3dLtShotInput) -> Result<usize, BridgeError> {
    if shot.shot_id.is_empty() || shot.shot_id.len() > 128 {
        return Err(bad_payload("shot_id", "shot_id는 1..=128 바이트 UTF-8이어야 합니다"));
    }
    if shot.width == 0 || shot.height == 0 {
        return Err(bad_payload("dimensions", "타일 width·height는 1 이상이어야 합니다"));
    }
    let pixels = (shot.width as usize)
        .checked_mul(shot.height as usize)
        .filter(|&n| n <= BATCH3D_MAX_LT_SHOT_PIXELS)
        .ok_or_else(|| bad_payload("dimensions", "타일 픽셀 수가 허용 상한을 초과했습니다"))?;
    let rgba_bytes = pixels
        .checked_mul(4)
        .ok_or_else(|| bad_payload("dimensions", "RGBA 바이트 수 오버플로"))?;
    if shot.color_rgba.len() != rgba_bytes {
        return Err(bad_payload("color_rgba", "color_rgba 길이가 width*height*4와 다릅니다"));
    }
    if shot.depth_f32.len() != pixels {
        return Err(bad_payload("depth_f32", "depth_f32 길이가 width*height와 다릅니다"));
    }
    if shot.normal_rgba.len() != rgba_bytes {
        return Err(bad_payload("normal_rgba", "normal_rgba 길이가 width*height*4와 다릅니다"));
    }
    if !shot.depth_threshold.is_finite() || shot.depth_threshold <= 0.0 || shot.depth_threshold > 1.0 {
        return Err(bad_payload("depth_threshold", "depth_threshold는 (0, 1] 유한값이어야 합니다"));
    }
    if !shot.crease_angle_deg.is_finite() || !(1.0..=179.0).contains(&shot.crease_angle_deg) {
        return Err(bad_payload("crease_angle_deg", "crease_angle_deg는 1..=179 범위여야 합니다"));
    }
    if !shot.line_strength.is_finite() || !(0.0..=1.0).contains(&shot.line_strength) {
        return Err(bad_payload("line_strength", "line_strength는 0..=1 범위여야 합니다"));
    }
    if !(2..=8).contains(&shot.tone_levels) {
        return Err(bad_payload("tone_levels", "tone_levels는 2..=8 정수여야 합니다"));
    }
    if !shot.tone_frequency.is_finite() || !(1.0..=200.0).contains(&shot.tone_frequency) {
        return Err(bad_payload("tone_frequency", "tone_frequency는 1..=200 범위여야 합니다"));
    }
    if !shot.tone_angle_deg.is_finite() || !(-180.0..=180.0).contains(&shot.tone_angle_deg) {
        return Err(bad_payload("tone_angle_deg", "tone_angle_deg는 -180..=180 범위여야 합니다"));
    }
    Ok(pixels)
}

fn bake_single_lt_shot(shot: &Batch3dLtShotInput) -> Result<Batch3dLtShotOutput, BridgeError> {
    let pixels = validate_lt_shot_input(shot)?;
    let started = Instant::now();
    let (w, h) = (shot.width as usize, shot.height as usize);
    let byte_len = pixels * 4;

    let mut line_rgba = vec![0u8; byte_len];
    let mut tone_rgba = vec![0u8; byte_len];
    let mut composite_rgba = vec![0u8; byte_len];

    let crease_cos = shot.crease_angle_deg.to_radians().cos();
    let angle_rad = shot.tone_angle_deg.to_radians();
    let (sin_a, cos_a) = (angle_rad.sin(), angle_rad.cos());
    let cell_px = (64.0 / shot.tone_frequency).max(2.0);
    let levels_m1 = f32::from(shot.tone_levels - 1);
    let depth_t = shot.depth_threshold;
    let depth_span = (depth_t * 1.5).max(1e-4);
    let crease_denom = (1.0 - crease_cos).max(0.05);

    let (mut active_ink_pixels, mut silhouette_pixels, mut crease_pixels) = (0u32, 0u32, 0u32);

    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            let idx = row + x;
            let off = idx * 4;
            let (r, g, b, a) = (
                shot.color_rgba[off],
                shot.color_rgba[off + 1],
                shot.color_rgba[off + 2],
                shot.color_rgba[off + 3],
            );
            composite_rgba[off] = mul255(r, a);
            composite_rgba[off + 1] = mul255(g, a);
            composite_rgba[off + 2] = mul255(b, a);
            composite_rgba[off + 3] = a;
            if a == 0 {
                continue;
            }

            let luma = (0.2126 * f32::from(r) + 0.7152 * f32::from(g) + 0.0722 * f32::from(b)) / 255.0;
            match shot.tone_mode {
                Batch3dLtToneMode::None => {}
                Batch3dLtToneMode::Flat => {
                    tone_rgba[off..off + 4].copy_from_slice(&composite_rgba[off..off + 4]);
                }
                Batch3dLtToneMode::Cel => {
                    let q_luma = ((luma * levels_m1).round() / levels_m1).clamp(0.0, 1.0);
                    let scale = if luma > 1e-4 { (q_luma / luma).clamp(0.0, 2.2) } else { 0.0 };
                    tone_rgba[off] = mul255((f32::from(r) * scale).round().clamp(0.0, 255.0) as u8, a);
                    tone_rgba[off + 1] = mul255((f32::from(g) * scale).round().clamp(0.0, 255.0) as u8, a);
                    tone_rgba[off + 2] = mul255((f32::from(b) * scale).round().clamp(0.0, 255.0) as u8, a);
                    tone_rgba[off + 3] = a;
                }
                Batch3dLtToneMode::Screentone => {
                    let gx = (shot.window_x as f32) + (x as f32);
                    let gy = (shot.window_y as f32) + (y as f32);
                    let u = ((gx * cos_a - gy * sin_a) / cell_px).rem_euclid(1.0);
                    let v = ((gx * sin_a + gy * cos_a) / cell_px).rem_euclid(1.0);
                    let dist = (u - 0.5).hypot(v - 0.5) * std::f32::consts::SQRT_2;
                    let radius = (1.0 - luma).clamp(0.0, 1.0).sqrt() * 0.72;
                    let dot_cov = ((radius - dist) * 4.0 + 0.5).clamp(0.0, 1.0);
                    let ta = (dot_cov * f32::from(a)).round().clamp(0.0, 255.0) as u8;
                    tone_rgba[off] = mul255(shot.ink_color_rgb[0], ta);
                    tone_rgba[off + 1] = mul255(shot.ink_color_rgb[1], ta);
                    tone_rgba[off + 2] = mul255(shot.ink_color_rgb[2], ta);
                    tone_rgba[off + 3] = ta;
                }
            }

            let d0 = shot.depth_f32[idx].clamp(0.0, 1.0);
            let n0 = decode_unit_normal(&shot.normal_rgba, idx);
            let (mut alpha_sil, mut max_depth_jump, mut occluded_far, mut min_dot) = (0.0f32, 0.0f32, false, 1.0f32);
            let neighbors = [
                x.checked_sub(1).map(|nx| row + nx),
                (x + 1 < w).then_some(row + x + 1),
                y.checked_sub(1).map(|ny| ny * w + x),
                (y + 1 < h).then_some((y + 1) * w + x),
            ];
            for n_idx in neighbors.into_iter().flatten() {
                if shot.color_rgba[n_idx * 4 + 3] == 0 {
                    alpha_sil = 1.0;
                    continue;
                }
                let diff = shot.depth_f32[n_idx].clamp(0.0, 1.0) - d0;
                if shot.hidden_line_removal {
                    if diff > depth_t {
                        max_depth_jump = max_depth_jump.max(diff);
                    } else if diff < -depth_t {
                        occluded_far = true;
                    }
                } else if diff.abs() > depth_t {
                    max_depth_jump = max_depth_jump.max(diff.abs());
                }
                if diff.abs() <= depth_t * 2.0 {
                    if let (Some(a_n), Some(b_n)) = (n0, decode_unit_normal(&shot.normal_rgba, n_idx)) {
                        let dot = (a_n[0] * b_n[0] + a_n[1] * b_n[1] + a_n[2] * b_n[2]).clamp(-1.0, 1.0);
                        min_dot = min_dot.min(dot);
                    }
                }
            }

            let depth_sil = if max_depth_jump > depth_t {
                ((max_depth_jump - depth_t) / depth_span).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let sil_eff = alpha_sil.max(depth_sil) * shot.line_strength;
            let crease_eff = if !occluded_far && min_dot < crease_cos {
                ((crease_cos - min_dot) / crease_denom).clamp(0.0, 1.0) * shot.line_strength
            } else {
                0.0
            };
            if sil_eff > 0.05 {
                silhouette_pixels = silhouette_pixels.saturating_add(1);
            }
            if crease_eff > 0.05 {
                crease_pixels = crease_pixels.saturating_add(1);
            }
            let ink_a = (sil_eff.max(crease_eff).clamp(0.0, 1.0) * f32::from(a)).round().clamp(0.0, 255.0) as u8;
            if ink_a > 0 {
                active_ink_pixels = active_ink_pixels.saturating_add(1);
                line_rgba[off] = mul255(shot.ink_color_rgb[0], ink_a);
                line_rgba[off + 1] = mul255(shot.ink_color_rgb[1], ink_a);
                line_rgba[off + 2] = mul255(shot.ink_color_rgb[2], ink_a);
                line_rgba[off + 3] = ink_a;
            }
        }
    }

    if shot.tone_opacity_u8 > 0 {
        match shot.tone_mode {
            Batch3dLtToneMode::None => {}
            Batch3dLtToneMode::Flat | Batch3dLtToneMode::Cel => {
                composite_tile_native_simd(&mut composite_rgba, &tone_rgba, NativeBlendMode::Normal, shot.tone_opacity_u8)?;
            }
            Batch3dLtToneMode::Screentone => {
                composite_tile_native_simd(&mut composite_rgba, &tone_rgba, NativeBlendMode::Multiply, shot.tone_opacity_u8)?;
            }
        }
    }
    composite_tile_native_simd(&mut composite_rgba, &line_rgba, NativeBlendMode::Normal, 255)?;

    let (line_layer_crc32, tone_layer_crc32, composite_crc32) = (
        crc32_ieee(&line_rgba),
        crc32_ieee(&tone_rgba),
        crc32_ieee(&composite_rgba),
    );
    let processing_us = u32::try_from(started.elapsed().as_micros().max(1)).unwrap_or(u32::MAX);
    Ok(Batch3dLtShotOutput {
        shot_id: shot.shot_id.clone(),
        width: shot.width,
        height: shot.height,
        processing_us,
        active_ink_pixels,
        silhouette_pixels,
        crease_pixels,
        line_layer_crc32,
        tone_layer_crc32,
        composite_crc32,
        composite_rgba: if (shot.output_flags & BATCH3D_LT_OUTPUT_FLAG_COMPOSITE_RGBA) != 0 { composite_rgba } else { Vec::new() },
        line_rgba: if (shot.output_flags & BATCH3D_LT_OUTPUT_FLAG_LINE_RGBA) != 0 { line_rgba } else { Vec::new() },
        tone_rgba: if (shot.output_flags & BATCH3D_LT_OUTPUT_FLAG_TONE_RGBA) != 0 { tone_rgba } else { Vec::new() },
    })
}

/// 다중 카메라 컷 G-Buffer 타일을 네이티브 SIMD 타일 합성 경로로 일괄 베이킹한다.
pub fn execute_batch3d_lt_bake(
    shots: &[Batch3dLtShotInput],
) -> Result<Batch3dLtBakeBatchResult, BridgeError> {
    if shots.len() > BATCH3D_MAX_LT_SHOTS {
        return Err(bad_payload("shot_count", "한 번에 처리할 수 있는 최대 샷 수(64)를 초과했습니다"));
    }
    let started = Instant::now();
    let mut outputs = Vec::with_capacity(shots.len());
    let mut total_ink = 0u32;
    let mut crc_feed = Vec::with_capacity(shots.len() * 12);
    for shot in shots {
        let out = bake_single_lt_shot(shot)?;
        total_ink = total_ink.saturating_add(out.active_ink_pixels);
        crc_feed.extend_from_slice(&out.line_layer_crc32.to_le_bytes());
        crc_feed.extend_from_slice(&out.tone_layer_crc32.to_le_bytes());
        crc_feed.extend_from_slice(&out.composite_crc32.to_le_bytes());
        outputs.push(out);
    }
    let total_processing_us = if shots.is_empty() {
        0
    } else {
        u32::try_from(started.elapsed().as_micros().max(1)).unwrap_or(u32::MAX)
    };
    Ok(Batch3dLtBakeBatchResult {
        simd_backend: String::from(active_simd_backend_name()),
        total_processing_us,
        total_active_ink_pixels: total_ink,
        batch_crc32: crc32_ieee(&crc_feed),
        shots: outputs,
    })
}
