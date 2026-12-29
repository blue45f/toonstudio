//! 물리 기반 브러시 광학·질감 커널.
//!
//! 1. Kubelka-Munk 스펙트럼 광학 혼색 (`mix_pigments_km`)
//! 2. 월드 좌표 고정 2층 종이 높이장 (`sample_world_paper_height`)
//! 3. 2.5D 임파스토 Sobel 법선 광원 셰이딩 (`apply_impasto_lighting_rgba`)

use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

/// 반사율 경계 클램프: `K/S = (1 - R)^2 / (2R)` 계산 시 0 나눗셈을 차단한다.
const KM_REFLECTANCE_MIN: f32 = 0.003;
const KM_REFLECTANCE_MAX: f32 = 0.997;

/// 월드 좌표 고정 2층 종이 질감 파라미터.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PaperGrainConfig {
    /// 저주파 콜드프레스 종이 요철(tooth) 주기 스케일(px).
    pub macro_scale: f32,
    /// 고주파 면섬유(fiber weave) 주기 스케일(px).
    pub micro_scale: f32,
    /// 저주파 층 가중치(0 이상).
    pub macro_weight: f32,
    /// 고주파 층 가중치(0 이상).
    pub micro_weight: f32,
    /// 결정론적 시드.
    pub seed: u32,
}

impl Default for PaperGrainConfig {
    fn default() -> Self {
        Self {
            macro_scale: 24.0,
            micro_scale: 6.0,
            macro_weight: 0.65,
            micro_weight: 0.35,
            seed: 2026,
        }
    }
}

/// 2.5D 임파스토 Sobel 광원 셰이딩 설정.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ImpastoLightConfig {
    /// 광원 방위각(라디안).
    pub azimuth_rad: f32,
    /// 광원 고도각(라디안, `0..PI/2`).
    pub elevation_rad: f32,
    /// 높이장 기울기 증폭 계수(양수).
    pub relief_strength: f32,
    /// 주변광 강도(0..1).
    pub ambient: f32,
    /// 확산광 강도(0..2).
    pub diffuse_strength: f32,
    /// 스페큘러 하이라이트 강도(0..1).
    pub specular_strength: f32,
    /// Blinn-Phong 광택 지수(1..128).
    pub shininess: f32,
}

impl Default for ImpastoLightConfig {
    fn default() -> Self {
        Self {
            azimuth_rad: std::f32::consts::FRAC_PI_4,
            elevation_rad: 0.959_931_1, // 55 deg
            relief_strength: 1.8,
            ambient: 0.35,
            diffuse_strength: 0.75,
            specular_strength: 0.22,
            shininess: 24.0,
        }
    }
}

/// 임파스토 셰이딩 실행 통계.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ImpastoShadingStats {
    /// 알파가 0보다 커서 셰이딩이 적용된 픽셀 수.
    pub shaded_pixels: usize,
    /// 평균 Sobel 경사 크기.
    pub avg_slope: f32,
    /// 최대 스페큘러 기여도.
    pub peak_specular: f32,
}

#[inline]
fn reflectance_to_ks(reflectance: f32) -> f32 {
    let r = reflectance.clamp(KM_REFLECTANCE_MIN, KM_REFLECTANCE_MAX);
    let one_minus_r = 1.0 - r;
    (one_minus_r * one_minus_r) / (2.0 * r)
}

/// 수치 안정 역변환: `R = 1 / (1 + ks + sqrt(ks^2 + 2*ks))`.
#[inline]
fn ks_to_reflectance(ks: f32) -> f32 {
    let safe_ks = ks.max(0.0);
    let denom = 1.0 + safe_ks + (safe_ks * safe_ks + 2.0 * safe_ks).sqrt();
    (1.0 / denom).clamp(0.0, 1.0)
}

/// 48 KiB 이하 스칼라 `wasm32` 기본 번들용 무-`powf`·무-`OnceLock` 가중 최소자승 다항 근사.
/// `0..=255` 왕복 오차 0 LSB, `[0, 1]` 65,537표본 최대 오차 `<= 1` LSB.
#[cfg(any(test, all(target_family = "wasm", not(target_feature = "simd128"), not(feature = "pro-raster-tools"))))]
mod km_poly {
    use super::{ks_to_reflectance, reflectance_to_ks};
    #[cfg_attr(all(target_family = "wasm", not(target_feature = "simd128"), not(feature = "pro-raster-tools")), inline(never))]
    pub(super) fn srgb_u8_to_ks(channel: u8) -> f32 {
        let lin = if channel <= 10 {
            f32::from(channel) * (1.0 / (255.0 * 12.92))
        } else {
            let x = f32::from(channel) * (1.0 / (255.0 * 1.055)) + (0.055 / 1.055);
            (((-0.129_780_24 * x + 0.617_399_16) * x + 0.545_404_2) * x - 0.034_946_3) * x + 0.001_445_867_7
        };
        reflectance_to_ks(lin)
    }
    #[cfg_attr(all(target_family = "wasm", not(target_feature = "simd128"), not(feature = "pro-raster-tools")), inline(never))]
    pub(super) fn linear_to_srgb_u8(linear: f32) -> u8 {
        let s = if linear <= 0.003_130_8 { linear * 12.92 } else {
            let t = linear.sqrt().sqrt();
            ((-0.118_981_25 * t + 0.916_089_4) * t + 0.279_024_45) * t - 0.076_258_1
        };
        (s.clamp(0.0, 1.0) * 255.0).round() as u8
    }
    #[cfg(test)]
    pub(super) fn srgb_u8_to_linear(channel: u8) -> f32 {
        let s = f32::from(channel) * (1.0 / 255.0);
        if s <= 0.04045 { return s * (1.0 / 12.92); }
        let x = (s + 0.055) * (1.0 / 1.055);
        (((-0.129_780_24 * x + 0.617_399_16) * x + 0.545_404_2) * x - 0.034_946_3) * x + 0.001_445_867_7
    }
    #[inline]
    #[allow(dead_code)]
    pub(super) fn mix_pixel(a: [u8; 4], b: [u8; 4], t: f32, inv_t: f32) -> [u8; 4] {
        let mut px = [0u8; 4];
        for ch in 0..3 {
            px[ch] = linear_to_srgb_u8(ks_to_reflectance(inv_t * srgb_u8_to_ks(a[ch]) + t * srgb_u8_to_ks(b[ch])));
        }
        px[3] = (inv_t * f32::from(a[3]) + t * f32::from(b[3])).clamp(0.0, 255.0).round() as u8;
        px
    }
}

/// 256-entry `sRGB -> K/S` 및 `linear -> sRGB u8` 보정 LUT (`.rodata` 0 B, 최초 1회 초기화).
#[cfg(not(all(target_family = "wasm", not(target_feature = "simd128"), not(feature = "pro-raster-tools"))))]
mod km_lut {
    use super::{ks_to_reflectance, reflectance_to_ks};
    use std::sync::OnceLock;

    pub(super) struct KmLuts {
        pub(super) srgb_u8_to_ks: [f32; 256],
        pub(super) linear_thresholds: [f32; 256],
        pub(super) linear_to_srgb: [u8; 4096],
    }
    #[inline]
    pub(super) fn srgb_f32_to_linear(s: f32) -> f32 {
        if s <= 0.04045 { s / 12.92 } else { ((s + 0.055) / 1.055).powf(2.4) }
    }
    #[inline]
    pub(super) fn srgb_u8_to_linear(channel: u8) -> f32 { srgb_f32_to_linear(f32::from(channel) / 255.0) }
    #[inline(never)]
    fn init_km_luts() -> Box<KmLuts> {
        let mut srgb_u8_to_ks = [0.0_f32; 256];
        for (i, slot) in srgb_u8_to_ks.iter_mut().enumerate() {
            *slot = reflectance_to_ks(srgb_u8_to_linear(i as u8));
        }
        let mut linear_thresholds = [f32::INFINITY; 256];
        for (u, slot) in linear_thresholds.iter_mut().take(255).enumerate() {
            *slot = srgb_f32_to_linear((u as f32 + 0.5) / 255.0);
        }
        let mut linear_to_srgb = [0u8; 4096];
        let mut cur_u = 0usize;
        for (i, slot) in linear_to_srgb.iter_mut().enumerate() {
            let lin = i as f32 / 4095.0;
            while cur_u < 255 && lin >= linear_thresholds[cur_u] { cur_u += 1; }
            *slot = cur_u as u8;
        }
        Box::new(KmLuts { srgb_u8_to_ks, linear_thresholds, linear_to_srgb })
    }
    #[inline]
    pub(super) fn with_luts<R>(f: impl FnOnce(&KmLuts) -> R) -> R {
        static LUTS: OnceLock<Box<KmLuts>> = OnceLock::new();
        f(LUTS.get_or_init(init_km_luts))
    }
    #[inline]
    pub(super) fn linear_to_srgb_u8(linear: f32, luts: &KmLuts) -> u8 {
        let clamped = linear.clamp(0.0, 1.0);
        if clamped <= 0.003_130_8 { return (clamped * (12.92 * 255.0)).round() as u8; }
        let idx = (clamped * 4095.0) as usize;
        let mut u = usize::from(luts.linear_to_srgb[idx]);
        if u > 0 && clamped < luts.linear_thresholds[u - 1] { u -= 1; }
        else if clamped >= luts.linear_thresholds[u] { u += 1; }
        u as u8
    }
    #[inline]
    pub(super) fn mix_pixel(a: [u8; 4], b: [u8; 4], t: f32, inv_t: f32, luts: &KmLuts) -> [u8; 4] {
        let mut px = [0u8; 4];
        for ch in 0..3 {
            let ks = inv_t * luts.srgb_u8_to_ks[usize::from(a[ch])] + t * luts.srgb_u8_to_ks[usize::from(b[ch])];
            px[ch] = linear_to_srgb_u8(ks_to_reflectance(ks), luts);
        }
        px[3] = (inv_t * f32::from(a[3]) + t * f32::from(b[3])).clamp(0.0, 255.0).round() as u8;
        px
    }
}

#[cfg(test)]
#[inline]
fn linear_to_srgb_u8_ref(linear: f32) -> u8 {
    let clamped = linear.clamp(0.0, 1.0);
    let s = if clamped <= 0.003_130_8 { clamped * 12.92 } else { 1.055 * clamped.powf(1.0 / 2.4) - 0.055 };
    (s.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// Kubelka-Munk 감산 광학 혼색 커널.
///
/// `ratio == 0.0`이면 `color_a`, `ratio == 1.0`이면 `color_b`를 반환하며,
/// 파랑+노랑 안료 혼합 시 탁한 회색 대신 자연스러운 녹색 계열을 보존한다.
pub fn mix_pigments_km(
    color_a: [u8; 4],
    color_b: [u8; 4],
    ratio: f32,
) -> Result<[u8; 4], DrawingCoreError> {
    if !ratio.is_finite() {
        return Err(DrawingCoreError::InvalidParameter { name: "ratio" });
    }
    let t = ratio.clamp(0.0, 1.0);
    if t == 0.0 { return Ok(color_a); }
    if t == 1.0 { return Ok(color_b); }
    let inv_t = 1.0 - t;
    #[cfg(not(all(target_family = "wasm", not(target_feature = "simd128"), not(feature = "pro-raster-tools"))))]
    let out = km_lut::with_luts(|luts| km_lut::mix_pixel(color_a, color_b, t, inv_t, luts));
    #[cfg(all(target_family = "wasm", not(target_feature = "simd128"), not(feature = "pro-raster-tools")))]
    let out = km_poly::mix_pixel(color_a, color_b, t, inv_t);
    Ok(out)
}

/// RGBA8 버퍼 구간에 대해 Kubelka-Munk 광학 혼색을 일괄 수행한다.
pub fn mix_pigments_km_strip(
    dst_rgba: &mut [u8],
    src_rgba: &[u8],
    ratio: f32,
) -> Result<usize, DrawingCoreError> {
    if !ratio.is_finite() {
        return Err(DrawingCoreError::InvalidParameter { name: "ratio" });
    }
    if dst_rgba.len() != src_rgba.len() || !dst_rgba.len().is_multiple_of(4) {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: dst_rgba.len(),
            actual: src_rgba.len(),
        });
    }
    let (dst_chunks, _) = dst_rgba.as_chunks_mut::<4>();
    let (src_chunks, _) = src_rgba.as_chunks::<4>();
    let t = ratio.clamp(0.0, 1.0);
    if t == 0.0 {
        return Ok(dst_chunks.len());
    }
    if t == 1.0 {
        dst_rgba.copy_from_slice(src_rgba);
        return Ok(src_chunks.len());
    }
    let inv_t = 1.0 - t;
    #[cfg(not(all(target_family = "wasm", not(target_feature = "simd128"), not(feature = "pro-raster-tools"))))]
    km_lut::with_luts(|luts| {
        for (dst_px, &src_px) in dst_chunks.iter_mut().zip(src_chunks.iter()) {
            *dst_px = km_lut::mix_pixel(*dst_px, src_px, t, inv_t, luts);
        }
    });
    #[cfg(all(target_family = "wasm", not(target_feature = "simd128"), not(feature = "pro-raster-tools")))]
    for (dst_px, &src_px) in dst_chunks.iter_mut().zip(src_chunks.iter()) {
        *dst_px = km_poly::mix_pixel(*dst_px, src_px, t, inv_t);
    }
    Ok(dst_chunks.len())
}

#[inline]
fn hash_grid_u32(ix: i32, iy: i32, seed: u32) -> f32 {
    let mut h = (ix as u32).wrapping_mul(0x9E37_79B1)
        ^ (iy as u32).wrapping_mul(0x85EB_CA77)
        ^ seed.wrapping_mul(0xC2B2_AE3D);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2C1B_3C6D);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297A_2D39);
    h ^= h >> 15;
    (h as f32) / (u32::MAX as f32)
}

#[inline]
fn quintic(t: f32) -> f32 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

fn value_noise_2d(x: f32, y: f32, seed: u32) -> f32 {
    let fx = x.floor();
    let fy = y.floor();
    let ix = fx as i32;
    let iy = fy as i32;
    let tx = quintic((x - fx).clamp(0.0, 1.0));
    let ty = quintic((y - fy).clamp(0.0, 1.0));

    let v00 = hash_grid_u32(ix, iy, seed);
    let v10 = hash_grid_u32(ix.wrapping_add(1), iy, seed);
    let v01 = hash_grid_u32(ix, iy.wrapping_add(1), seed);
    let v11 = hash_grid_u32(ix.wrapping_add(1), iy.wrapping_add(1), seed);

    let nx0 = v00 + (v10 - v00) * tx;
    let nx1 = v01 + (v11 - v01) * tx;
    nx0 + (nx1 - nx0) * ty
}

/// 월드 좌표에 고정된 2층 종이 높이장(매크로 요철 + 마이크로 섬유 직조)을 결정론적으로 샘플링한다.
///
/// 반환값은 `[0.0, 1.0]` 범위이며, 캔버스 팬/줌이나 스트로크 분할에 관계없이 동일 월드 좌표에서
/// 항상 동일한 높이를 반환한다.
pub fn sample_world_paper_height(
    world_x: f32,
    world_y: f32,
    config: &PaperGrainConfig,
) -> Result<f32, DrawingCoreError> {
    if !world_x.is_finite() || !world_y.is_finite() {
        return Err(DrawingCoreError::InvalidParameter {
            name: "world_coord",
        });
    }
    if !config.macro_scale.is_finite() || config.macro_scale <= 0.0 {
        return Err(DrawingCoreError::InvalidParameter {
            name: "macro_scale",
        });
    }
    if !config.micro_scale.is_finite() || config.micro_scale <= 0.0 {
        return Err(DrawingCoreError::InvalidParameter {
            name: "micro_scale",
        });
    }
    if !config.macro_weight.is_finite()
        || !config.micro_weight.is_finite()
        || config.macro_weight < 0.0
        || config.micro_weight < 0.0
    {
        return Err(DrawingCoreError::InvalidParameter {
            name: "grain_weight",
        });
    }
    let weight_sum = config.macro_weight + config.micro_weight;
    if weight_sum <= 0.0 {
        return Err(DrawingCoreError::InvalidParameter {
            name: "grain_weight",
        });
    }

    // 1층: 매크로 종이 요철 (2옥타브 fBM)
    let mx = world_x / config.macro_scale;
    let my = world_y / config.macro_scale;
    let macro_oct1 = value_noise_2d(mx, my, config.seed);
    let macro_oct2 = value_noise_2d(
        mx * 2.03 + 17.3,
        my * 2.03 - 11.7,
        config.seed.wrapping_add(101),
    );
    let macro_layer = macro_oct1 * 0.68 + macro_oct2 * 0.32;

    // 2층: 마이크로 면섬유 (회전 격자 노이즈 + 직교 섬유 하모닉)
    let ux = world_x / config.micro_scale;
    let uy = world_y / config.micro_scale;
    let rot_x = ux * 0.866_025_4 - uy * 0.5;
    let rot_y = ux * 0.5 + uy * 0.866_025_4;
    let fiber_noise = value_noise_2d(rot_x, rot_y, config.seed.wrapping_add(313));
    let weave_harmonic =
        0.5 + 0.25 * (ux * std::f32::consts::TAU).sin() + 0.25 * (uy * std::f32::consts::TAU).cos();
    let micro_layer = fiber_noise * 0.72 + weave_harmonic * 0.28;

    let combined =
        (macro_layer * config.macro_weight + micro_layer * config.micro_weight) / weight_sum;
    Ok(combined.clamp(0.0, 1.0))
}

#[inline]
fn pow_shininess_f32(base: f32, exp: f32) -> f32 {
    if (exp - exp.trunc()).abs() == 0.0 && (0.0..=256.0).contains(&exp) {
        let mut n = exp as u32;
        let mut acc = 1.0_f32;
        let mut factor = base;
        while n > 0 {
            if (n & 1) != 0 {
                acc *= factor;
            }
            n >>= 1;
            if n > 0 {
                factor *= factor;
            }
        }
        acc
    } else {
        base.powf(exp)
    }
}

/// 2.5D 임파스토 높이장에 3x3 Sobel 법선을 계산해 Blinn-Phong 광원 셰이딩을 RGBA8 버퍼에 적용한다.
pub fn apply_impasto_lighting_rgba(
    rgba: &mut [u8],
    height_map: &[f32],
    width: u32,
    height: u32,
    light: &ImpastoLightConfig,
) -> Result<ImpastoShadingStats, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let expected_rgba = checked_rgba_len(width, height)?;
    if rgba.len() != expected_rgba {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_rgba,
            actual: rgba.len(),
        });
    }
    if height_map.len() != pixel_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: pixel_count,
            actual: height_map.len(),
        });
    }
    if !light.azimuth_rad.is_finite()
        || !light.elevation_rad.is_finite()
        || !light.relief_strength.is_finite()
        || light.relief_strength < 0.0
        || !light.ambient.is_finite()
        || !light.diffuse_strength.is_finite()
        || !light.specular_strength.is_finite()
        || !light.shininess.is_finite()
        || light.shininess <= 0.0
    {
        return Err(DrawingCoreError::InvalidParameter {
            name: "impasto_light",
        });
    }

    let w = width as usize;
    let h = height as usize;
    let cos_el = light.elevation_rad.cos();
    let lx = light.azimuth_rad.cos() * cos_el;
    let ly = light.azimuth_rad.sin() * cos_el;
    let lz = light.elevation_rad.sin().max(0.01);
    let l_len = (lx * lx + ly * ly + lz * lz).sqrt();
    let (lx, ly, lz) = (lx / l_len, ly / l_len, lz / l_len);

    // 시선 벡터 V = (0, 0, 1) 기준 Blinn-Phong 하프 벡터 H = normalize(L + V)
    let hx = lx;
    let hy = ly;
    let hz = lz + 1.0;
    let h_len = (hx * hx + hy * hy + hz * hz).sqrt();
    let (hx, hy, hz) = (hx / h_len, hy / h_len, hz / h_len);

    let mut shaded_pixels = 0usize;
    let mut slope_sum = 0.0_f64;
    let mut peak_specular = 0.0_f32;
    const INV_255: f32 = 1.0 / 255.0;
    let relief = light.relief_strength;
    #[cfg(not(all(target_family = "wasm", not(target_feature = "simd128"))))]
    {
        let relief_sq = relief * relief;
        let (lx_s, ly_s, hx_s, hy_s) = (-relief * lx, -relief * ly, -relief * hx, -relief * hy);
        let sample_f = |v: f32| if v.is_finite() { v } else { 0.0 };
        for y in 0..h {
            let ym = y.saturating_sub(1);
            let yp = (y + 1).min(h - 1);
            let top_row = &height_map[ym * w..ym * w + w];
            let mid_row = &height_map[y * w..y * w + w];
            let bot_row = &height_map[yp * w..yp * w + w];
            let (px_row, _) = rgba[y * w * 4..(y + 1) * w * 4].as_chunks_mut::<4>();
            for (x, px) in px_row.iter_mut().enumerate() {
                let alpha_u8 = px[3];
                if alpha_u8 == 0 { continue; }
                let (xm, xp) = (x.saturating_sub(1), (x + 1).min(w - 1));
                let (tl, tc, tr) = (sample_f(top_row[xm]), sample_f(top_row[x]), sample_f(top_row[xp]));
                let (ml, mr) = (sample_f(mid_row[xm]), sample_f(mid_row[xp]));
                let (bl, bc, br) = (sample_f(bot_row[xm]), sample_f(bot_row[x]), sample_f(bot_row[xp]));
                let gx = (-tl + tr) + 2.0 * (-ml + mr) + (-bl + br);
                let gy = (-tl - 2.0 * tc - tr) + (bl + 2.0 * bc + br);
                let grad_sq = gx * gx + gy * gy;
                let inv_norm = 1.0 / (grad_sq * relief_sq + 1.0).sqrt();
                let ndotl = ((gx * lx_s + gy * ly_s + lz) * inv_norm).max(0.0);
                let ndoth = ((gx * hx_s + gy * hy_s + hz) * inv_norm).max(0.0);
                let diffuse = (light.ambient + light.diffuse_strength * ndotl).max(0.0);
                let spec = light.specular_strength * pow_shininess_f32(ndoth, light.shininess) * (f32::from(alpha_u8) * INV_255);
                for ch in &mut px[..3] {
                    *ch = ((f32::from(*ch) * INV_255 * diffuse + spec).clamp(0.0, 1.0) * 255.0).round() as u8;
                }
                shaded_pixels += 1;
                slope_sum += f64::from((gx * relief).hypot(gy * relief));
                peak_specular = peak_specular.max(spec);
            }
        }
    }
    #[cfg(all(target_family = "wasm", not(target_feature = "simd128")))]
    {
        let sample_h = |x: usize, y: usize| -> f32 {
            let v = height_map.get(y * w + x).copied().unwrap_or(0.0);
            if v.is_finite() { v } else { 0.0 }
        };
        for y in 0..h {
            let (ym, yp) = (y.saturating_sub(1), (y + 1).min(h - 1));
            for x in 0..w {
                let idx = (y * w + x) * 4;
                let alpha_u8 = rgba[idx + 3];
                if alpha_u8 == 0 { continue; }
                let (xm, xp) = (x.saturating_sub(1), (x + 1).min(w - 1));
                let (tl, tc, tr) = (sample_h(xm, ym), sample_h(x, ym), sample_h(xp, ym));
                let (ml, mr) = (sample_h(xm, y), sample_h(xp, y));
                let (bl, bc, br) = (sample_h(xm, yp), sample_h(x, yp), sample_h(xp, yp));
                let gx = ((-tl + tr) + 2.0 * (-ml + mr) + (-bl + br)) * relief;
                let gy = ((-tl - 2.0 * tc - tr) + (bl + 2.0 * bc + br)) * relief;
                let grad_sq = gx * gx + gy * gy;
                let inv_norm = 1.0 / (grad_sq + 1.0).sqrt();
                let (nx, ny, nz) = (-gx * inv_norm, -gy * inv_norm, inv_norm);
                let ndotl = (nx * lx + ny * ly + nz * lz).max(0.0);
                let ndoth = (nx * hx + ny * hy + nz * hz).max(0.0);
                let diffuse = (light.ambient + light.diffuse_strength * ndotl).max(0.0);
                let spec = light.specular_strength * pow_shininess_f32(ndoth, light.shininess) * (f32::from(alpha_u8) * INV_255);
                for ch in 0..3 {
                    rgba[idx + ch] = ((f32::from(rgba[idx + ch]) * INV_255 * diffuse + spec).clamp(0.0, 1.0) * 255.0).round() as u8;
                }
                shaded_pixels += 1;
                slope_sum += f64::from(grad_sq.sqrt());
                peak_specular = peak_specular.max(spec);
            }
        }
    }

    let avg_slope = if shaded_pixels > 0 {
        (slope_sum / shaded_pixels as f64) as f32
    } else {
        0.0
    };

    Ok(ImpastoShadingStats {
        shaded_pixels,
        avg_slope,
        peak_specular,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn km_mix_blue_and_yellow_yields_green_dominant_pigment() {
        let ultramarine = [24, 92, 214, 255];
        let cadmium_yellow = [245, 212, 28, 255];
        let mixed = mix_pigments_km(ultramarine, cadmium_yellow, 0.5).expect("valid km mix");
        assert!(
            mixed[1] > mixed[0] && mixed[1] > mixed[2],
            "Kubelka-Munk 파랑+노랑 혼색은 녹색 채널이 우세해야 한다: {mixed:?}"
        );
        assert_eq!(mixed[3], 255);
    }

    #[test]
    fn km_mix_endpoints_and_error_guards() {
        let a = [180, 40, 20, 200];
        let b = [10, 140, 220, 100];
        assert_eq!(mix_pigments_km(a, b, 0.0).expect("t=0"), a);
        assert_eq!(mix_pigments_km(a, b, 1.0).expect("t=1"), b);
        assert_eq!(
            mix_pigments_km(a, b, f32::NAN),
            Err(DrawingCoreError::InvalidParameter { name: "ratio" })
        );

        let mut strip = [180, 40, 20, 255, 24, 92, 214, 255];
        let src = [10, 140, 220, 255, 245, 212, 28, 255];
        let count = mix_pigments_km_strip(&mut strip, &src, 0.5).expect("strip ok");
        assert_eq!(count, 2);
        assert!(strip[5] > strip[4] && strip[5] > strip[6]);
    }

    #[test]
    fn world_paper_height_is_deterministic_and_bounded() {
        let cfg = PaperGrainConfig::default();
        let h1 = sample_world_paper_height(128.5, -42.25, &cfg).expect("sample 1");
        let h2 = sample_world_paper_height(128.5, -42.25, &cfg).expect("sample 2");
        assert_eq!(h1, h2);
        assert!((0.0..=1.0).contains(&h1));

        let other_seed = PaperGrainConfig { seed: 9999, ..cfg };
        let h3 = sample_world_paper_height(128.5, -42.25, &other_seed).expect("other seed");
        assert_ne!(h1, h3);

        assert!(sample_world_paper_height(f32::INFINITY, 0.0, &cfg).is_err());
        assert!(sample_world_paper_height(
            0.0,
            0.0,
            &PaperGrainConfig {
                macro_scale: 0.0,
                ..cfg
            }
        )
        .is_err());
    }

    #[test]
    fn impasto_sobel_lighting_shades_slopes_and_preserves_transparent_pixels() {
        let w = 5u32;
        let h = 5u32;
        let mut rgba = vec![140u8; (w * h * 4) as usize];
        for i in 0..(w * h) as usize {
            rgba[i * 4 + 3] = 255;
        }
        // (0, 0) 픽셀은 완전 투명 -> 셰이딩에 의해 변경되지 않아야 한다.
        rgba[0] = 11;
        rgba[1] = 22;
        rgba[2] = 33;
        rgba[3] = 0;

        // 중앙이 솟아오른 임파스토 덩어리 높이장
        let mut heights = vec![0.0_f32; (w * h) as usize];
        heights[2 * 5 + 2] = 1.0;
        heights[2 * 5 + 1] = 0.5;
        heights[2 * 5 + 3] = 0.5;
        heights[5 + 2] = 0.5;
        heights[3 * 5 + 2] = 0.5;

        let light = ImpastoLightConfig {
            azimuth_rad: 0.0, // +X 방향에서 비춤
            elevation_rad: std::f32::consts::FRAC_PI_4,
            relief_strength: 2.0,
            ambient: 0.25,
            diffuse_strength: 0.85,
            specular_strength: 0.25,
            shininess: 16.0,
        };

        let stats = apply_impasto_lighting_rgba(&mut rgba, &heights, w, h, &light)
            .expect("impasto shading ok");
        assert_eq!(stats.shaded_pixels, 24);
        assert!(stats.avg_slope > 0.0);
        // 투명 픽셀 무손실 보존 확인
        assert_eq!(&rgba[0..4], &[11, 22, 33, 0]);
        // 광원(+X)을 마주보는 오른쪽 경사면(x=3,y=2)이 반대쪽(x=1,y=2)보다 밝아야 한다.
        let lit_side = rgba[(2 * 5 + 3) * 4];
        let shadow_side = rgba[(2 * 5 + 1) * 4];
        assert!(
            lit_side > shadow_side,
            "광원 정면 경사({lit_side})가 그림자 경사({shadow_side})보다 밝아야 한다"
        );
    }

    #[test]
    fn km_luts_match_reference_linear_to_srgb_and_ks_across_range() {
        km_lut::with_luts(|luts| {
            for u in 0..=255u8 {
                let lin = km_lut::srgb_u8_to_linear(u);
                assert_eq!(luts.srgb_u8_to_ks[usize::from(u)], reflectance_to_ks(lin));
                assert_eq!(km_lut::linear_to_srgb_u8(lin, luts), u);
                assert_eq!(km_lut::linear_to_srgb_u8(lin, luts), linear_to_srgb_u8_ref(lin));
            }
            for step in 0..=16_384u32 {
                let lin = step as f32 / 16_384.0;
                assert_eq!(km_lut::linear_to_srgb_u8(lin, luts), linear_to_srgb_u8_ref(lin));
            }
        });
        for u in 0..=255u8 {
            assert_eq!(km_poly::linear_to_srgb_u8(km_poly::srgb_u8_to_linear(u)), u);
        }
        km_lut::with_luts(|luts| {
            for u in 0..=255u8 {
                let ref_ks = luts.srgb_u8_to_ks[usize::from(u)];
                let poly_ks = km_poly::srgb_u8_to_ks(u);
                let rel_err = (poly_ks - ref_ks).abs() / ref_ks.max(1.0e-3);
                assert!(
                    rel_err <= 0.03,
                    "km_poly::srgb_u8_to_ks({u}) rel_err={rel_err} ({poly_ks} vs {ref_ks})"
                );
            }
            for i in 0..512u32 {
                let a = [
                    ((i * 53) % 256) as u8,
                    ((i * 97) % 256) as u8,
                    ((i * 151) % 256) as u8,
                    255,
                ];
                let b = [
                    ((i * 29) % 256) as u8,
                    ((i * 199) % 256) as u8,
                    ((i * 71) % 256) as u8,
                    200,
                ];
                let t = ((i * 17) % 101) as f32 / 100.0;
                let inv_t = 1.0 - t;
                let ref_px = km_lut::mix_pixel(a, b, t, inv_t, luts);
                let poly_px = km_poly::mix_pixel(a, b, t, inv_t);
                for ch in 0..4 {
                    assert!(
                        poly_px[ch].abs_diff(ref_px[ch]) <= 1,
                        "km_poly::mix_pixel mismatch at i={i} ch={ch}: {poly_px:?} vs {ref_px:?}"
                    );
                }
            }
        });
        for step in 0..=16_384u32 {
            let lin = step as f32 / 16_384.0;
            assert!(km_poly::linear_to_srgb_u8(lin).abs_diff(linear_to_srgb_u8_ref(lin)) <= 1);
        }
        // Strip fast-paths and general blend match single-pixel mix_pigments_km exactly
        let src: Vec<u8> = (0..1024).map(|i| ((i * 73) % 256) as u8).collect();
        for ratio in [0.0_f32, 0.25, 0.5, 0.78, 1.0] {
            let mut dst: Vec<u8> = (0..1024).map(|i| ((i * 41 + 19) % 256) as u8).collect();
            let mut expected = dst.clone();
            for (d, s) in expected
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(src.as_chunks::<4>().0)
            {
                *d = mix_pigments_km(*d, *s, ratio).expect("mix");
            }
            let n = mix_pigments_km_strip(&mut dst, &src, ratio).expect("strip");
            assert_eq!(n, 256);
            assert_eq!(dst, expected);
        }
    }
}
