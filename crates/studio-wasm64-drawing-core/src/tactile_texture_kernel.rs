//! 결정론적 64×64 타일링 종이 요철 LUT 및 5층 물리 브러시 질감 스탬퍼 커널.
//!
//! 1. 4종 무이음 64×64 종이 하이트맵 LUT (`PaperKind`: Hanji · Kent · ColdPress · LinenCanvas)
//!    + 비트마스크 O(1) 래핑 샘플링 + 중앙차분 법선(`nx, ny`)
//! 2. 5층 물리 브러시 스탬퍼 (`stamp_tactile_bristle_rgba`):
//!    타원 기울기 · 필압 종이 투과 · 3~16가닥 분기 갈필 · 모세관 습윤 에지 · 45° 임파스토 릴리프.

use std::f32::consts::{FRAC_1_SQRT_2, TAU};

use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

/// 64×64 타일링 종이 LUT 해상도·크기 및 갈필 필라멘트 범위 상수.
pub const PAPER_TILE_DIM: usize = 64;
const PAPER_TILE_MASK: usize = PAPER_TILE_DIM - 1;
pub const PAPER_TILE_LEN: usize = PAPER_TILE_DIM * PAPER_TILE_DIM;
pub const MIN_BRISTLE_COUNT: u8 = 3;
pub const MAX_BRISTLE_COUNT: u8 = 16;

/// 4종 물리 종이/캔버스 지지체 프리셋.
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PaperKind {
    Hanji = 0,
    Kent = 1,
    ColdPress = 2,
    LinenCanvas = 3,
}

impl PaperKind {
    #[must_use]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Hanji),
            1 => Some(Self::Kent),
            2 => Some(Self::ColdPress),
            3 => Some(Self::LinenCanvas),
            _ => None,
        }
    }
}

/// 64×64 종이 LUT 통계 요약.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PaperLutStats {
    pub min: f32,
    pub max: f32,
    pub mean: f32,
    pub std_dev: f32,
}

/// 결정론적 64×64 타일링 종이 하이트맵 LUT (`[0.0, 1.0]` 정규화).
#[derive(Debug, Clone, PartialEq)]
pub struct PaperTileLut {
    kind: PaperKind,
    seed: u32,
    heights: Vec<f32>,
}

impl PaperTileLut {
    #[must_use]
    pub const fn kind(&self) -> PaperKind {
        self.kind
    }
    #[must_use]
    pub const fn seed(&self) -> u32 {
        self.seed
    }
    #[must_use]
    pub fn heights(&self) -> &[f32] {
        &self.heights
    }

    /// 비트마스크를 사용해 음수·대형 정수 좌표에서도 O(1) 래핑 샘플링한다.
    #[inline(always)]
    #[must_use]
    pub fn sample_wrapped(&self, x: i32, y: i32) -> f32 {
        let idx = (((y as usize) & PAPER_TILE_MASK) << 6) | ((x as usize) & PAPER_TILE_MASK);
        self.heights.get(idx).copied().unwrap_or(0.0)
    }

    #[inline(never)]
    fn sample_bilinear_wrapped_inv(&self, world_x: f32, world_y: f32, inv_scale: f32) -> f32 {
        let (sx, sy) = (world_x * inv_scale, world_y * inv_scale);
        let (fx, fy) = (sx.floor(), sy.floor());
        let (ix, iy, tx, ty) = (fx as i32, fy as i32, clamp01(sx - fx), clamp01(sy - fy));
        let (h00, h10) = (
            self.sample_wrapped(ix, iy),
            self.sample_wrapped(ix.wrapping_add(1), iy),
        );
        let (h01, h11) = (
            self.sample_wrapped(ix, iy.wrapping_add(1)),
            self.sample_wrapped(ix.wrapping_add(1), iy.wrapping_add(1)),
        );
        let top = h00 + (h10 - h00) * tx;
        top + ((h01 + (h11 - h01) * tx) - top) * ty
    }

    /// 월드 좌표를 스케일링해 O(1) 이중선형 래핑 샘플링한다.
    #[inline]
    #[must_use]
    pub fn sample_bilinear_wrapped(&self, world_x: f32, world_y: f32, scale: f32) -> f32 {
        self.sample_bilinear_wrapped_inv(world_x, world_y, 1.0 / scale.max(1e-4))
    }

    /// 중앙차분으로 단위 법선의 `(nx, ny)` 성분을 O(1) 산출한다.
    #[inline(never)]
    #[must_use]
    pub fn sample_normal_xy(&self, x: i32, y: i32, relief: f32) -> [f32; 2] {
        let r = if relief.is_finite() {
            relief.max(0.0)
        } else {
            0.0
        };
        if r == 0.0 {
            return [0.0, 0.0];
        }
        let dx = (self.sample_wrapped(x.wrapping_add(1), y)
            - self.sample_wrapped(x.wrapping_sub(1), y))
            * 0.5
            * r;
        let dy = (self.sample_wrapped(x, y.wrapping_add(1))
            - self.sample_wrapped(x, y.wrapping_sub(1)))
            * 0.5
            * r;
        let inv = 1.0 / (dx * dx + dy * dy + 1.0).sqrt();
        [-dx * inv, -dy * inv]
    }

    /// LUT 전체의 최소·최대·평균·표준편차 통계를 반환한다.
    #[must_use]
    pub fn stats(&self) -> PaperLutStats {
        let (mut min, mut max, mut sum) = (f32::INFINITY, f32::NEG_INFINITY, 0.0_f64);
        for &h in &self.heights {
            min = min.min(h);
            max = max.max(h);
            sum += f64::from(h);
        }
        let mean = sum / (PAPER_TILE_LEN as f64);
        let var = self
            .heights
            .iter()
            .map(|&h| (f64::from(h) - mean).powi(2))
            .sum::<f64>()
            / (PAPER_TILE_LEN as f64);
        PaperLutStats {
            min,
            max,
            mean: mean as f32,
            std_dev: var.sqrt() as f32,
        }
    }
}

#[inline]
fn hash_u32(x: u32, y: u32, seed: u32) -> f32 {
    let mut h =
        x.wrapping_mul(0x9E37_79B1) ^ y.wrapping_mul(0x85EB_CA77) ^ seed.wrapping_mul(0xC2B2_AE3D);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2C1B_3C6D);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297A_2D39);
    ((h ^ (h >> 15)) as f32) * (1.0 / (u32::MAX as f32))
}

#[inline(never)]
fn clamp01(v: f32) -> f32 {
    v.clamp(0.0, 1.0)
}

#[inline(never)]
fn to_u8_clamped(v: f32) -> u8 {
    (v.clamp(0.0, 1.0) * 255.0).round() as u8
}

#[inline(never)]
fn smoothstep_inv(x_minus_edge0: f32, inv_denom: f32) -> f32 {
    let t = clamp01(x_minus_edge0 * inv_denom);
    t * t * (3.0 - 2.0 * t)
}

#[inline(never)]
fn periodic_torus_noise(x: usize, y: usize, px: usize, py: usize, seed: u32) -> f32 {
    let (sx, sy) = (x * px, y * py);
    let (ix0, iy0) = (sx >> 6, sy >> 6);
    let (ix1, iy1) = ((ix0 + 1) % px, (iy0 + 1) % py);
    let (ux, uy) = (
        (sx & 63) as f32 * (1.0 / 64.0),
        (sy & 63) as f32 * (1.0 / 64.0),
    );
    let tx = ux * ux * ux * (ux * (ux * 6.0 - 15.0) + 10.0);
    let ty = uy * uy * uy * (uy * (uy * 6.0 - 15.0) + 10.0);
    let (v00, v10) = (
        hash_u32(ix0 as u32, iy0 as u32, seed),
        hash_u32(ix1 as u32, iy0 as u32, seed),
    );
    let (v01, v11) = (
        hash_u32(ix0 as u32, iy1 as u32, seed),
        hash_u32(ix1 as u32, iy1 as u32, seed),
    );
    let nx0 = v00 + (v10 - v00) * tx;
    nx0 + ((v01 + (v11 - v01) * tx) - nx0) * ty
}

#[inline(never)]
fn fbm2(x: usize, y: usize, p0: usize, s0: u32, s1: u32, w0: f32) -> f32 {
    periodic_torus_noise(x, y, p0, p0, s0) * w0
        + periodic_torus_noise(x, y, p0 * 2, p0 * 2, s1) * (1.0 - w0)
}

#[inline(never)]
fn ridge_sq(n: f32) -> f32 {
    let r = 1.0 - (2.0 * n - 1.0).abs();
    r * r
}

#[inline(never)]
fn rational_bell(q: f32) -> f32 {
    1.0 / (1.0 + q + 0.5 * q * q)
}

#[inline]
fn finite_or_zero(v: f32) -> f32 {
    if v.is_finite() {
        v
    } else {
        0.0
    }
}

#[inline(never)]
fn clamp_u32(v: f32, max_v: u32) -> u32 {
    (v.max(0.0) as u32).min(max_v)
}

/// 4종 결정론적 64×64 무이음 타일링 종이 요철 하이트맵 LUT를 생성한다.
#[must_use]
pub fn generate_paper_tile_lut(kind: PaperKind, seed: u32) -> PaperTileLut {
    let mut heights = vec![0.0_f32; PAPER_TILE_LEN];
    let (s1, s2, s3) = (
        seed.wrapping_add(101),
        seed.wrapping_add(313),
        seed.wrapping_add(733),
    );
    for (idx, slot) in heights.iter_mut().enumerate() {
        let (x, y) = (idx & PAPER_TILE_MASK, idx >> 6);
        let h = match kind {
            PaperKind::Kent => 0.5 + (fbm2(x, y, 16, seed, s1, 0.55) - 0.5) * 0.24,
            PaperKind::Hanji => {
                let f1 = ridge_sq(periodic_torus_noise(
                    (x + 2 * y) & 63,
                    (2 * x + 64 - y) & 63,
                    2,
                    32,
                    seed,
                ));
                let f2 = ridge_sq(periodic_torus_noise(
                    (3 * x + 64 - y) & 63,
                    (x + 3 * y) & 63,
                    4,
                    16,
                    s1,
                ));
                let pulp = fbm2(x, y, 8, s2, s3, 0.65);
                0.5 + (pulp * 0.40 + f1 * 0.38 + f2 * 0.22 - 0.48) * 1.45
            }
            PaperKind::ColdPress => {
                let (o4, o8) = (
                    periodic_torus_noise(x, y, 4, 4, seed),
                    periodic_torus_noise(x, y, 8, 8, s1),
                );
                let hi = fbm2(x, y, 16, s2, s3, 0.70);
                let ridge = 1.0 - (2.0 * o8 - 1.0).abs();
                0.5 + (o4 * 0.44 + o8 * 0.26 + hi * 0.20 + ridge * 0.10 - 0.5) * 2.25
            }
            PaperKind::LinenCanvas => {
                let (fx, fy) = ((x as f32) * (TAU / 64.0), (y as f32) * (TAU / 64.0));
                let (warp, weft) = (0.5 + 0.5 * (8.0 * fx).sin(), 0.5 + 0.5 * (8.0 * fy).sin());
                let twill = 0.5 + 0.5 * (4.0 * (fx + fy)).cos();
                0.82 * (warp * twill + weft * (1.0 - twill)) + 0.18 * fbm2(x, y, 16, seed, s1, 0.60)
            }
        };
        *slot = clamp01(h);
    }
    PaperTileLut {
        kind,
        seed,
        heights,
    }
}

/// 5층 물리 브러시 질감 스탬퍼 입력 파라미터.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TactileBrushParams {
    pub cx: f32,
    pub cy: f32,
    pub radius: f32,
    pub color_rgba: [u8; 4],
    pub pressure: f32,
    pub speed: f32,
    pub tilt_x: f32,
    pub tilt_y: f32,
    pub direction_rad: f32,
    pub dryness: f32,
    pub bristle_count: u8,
    pub paper_tooth_strength: f32,
    pub paper_scale: f32,
    pub wet_edge_strength: f32,
    pub impasto_height: f32,
    pub seed: u32,
}

impl Default for TactileBrushParams {
    fn default() -> Self {
        Self {
            cx: 32.0,
            cy: 32.0,
            radius: 12.0,
            color_rgba: [42, 68, 124, 220],
            pressure: 0.72,
            speed: 0.35,
            tilt_x: 0.15,
            tilt_y: 0.0,
            direction_rad: 0.0,
            dryness: 0.25,
            bristle_count: 8,
            paper_tooth_strength: 0.65,
            paper_scale: 1.0,
            wet_edge_strength: 0.4,
            impasto_height: 0.55,
            seed: 2026,
        }
    }
}

/// 5층 물리 브러시 스탬프 실행 통계.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct TactileStampStats {
    pub touched_pixels: usize,
    pub avg_coverage: f32,
    pub peak_height: f32,
    pub peak_specular: f32,
    pub dirty_min_x: u32,
    pub dirty_min_y: u32,
    pub dirty_max_x: u32,
    pub dirty_max_y: u32,
}

fn validate_tactile_params(p: &TactileBrushParams) -> Result<(), DrawingCoreError> {
    let finite_check = p.cx * 0.0
        + p.cy * 0.0
        + p.radius * 0.0
        + p.pressure * 0.0
        + p.speed * 0.0
        + p.tilt_x * 0.0
        + p.tilt_y * 0.0
        + p.direction_rad * 0.0
        + p.dryness * 0.0
        + p.paper_tooth_strength * 0.0
        + p.paper_scale * 0.0
        + p.wet_edge_strength * 0.0
        + p.impasto_height * 0.0;
    if finite_check != 0.0
        || p.radius <= 0.0
        || p.paper_scale <= 0.0
        || p.impasto_height < 0.0
        || p.speed < 0.0
    {
        return Err(DrawingCoreError::InvalidParameter { name: "tactile" });
    }
    Ok(())
}

#[inline]
fn pow24(x: f32) -> f32 {
    let x2 = x * x;
    let x4 = x2 * x2;
    let x8 = x4 * x4;
    x8 * x8 * x8
}

#[inline(never)]
fn blend_pigment_over(px: &mut [u8; 4], src_rgb: [f32; 3], rim_darken: f32, eff_a: f32) {
    const INV_255: f32 = 1.0 / 255.0;
    let dst_a = f32::from(px[3]) * INV_255;
    let inv_eff = 1.0 - eff_a;
    let out_a = eff_a + dst_a * inv_eff;
    if out_a <= 1e-5 {
        return;
    }
    let inv_out = 1.0 / out_a;
    let dst_w = dst_a * inv_eff * INV_255 * inv_out;
    let src_w = rim_darken * eff_a * inv_out;
    for (ch, &sc) in px[..3].iter_mut().zip(src_rgb.iter()) {
        *ch = to_u8_clamped(sc * src_w + f32::from(*ch) * dst_w);
    }
    px[3] = to_u8_clamped(out_a);
}

#[derive(Clone, Copy, Default)]
struct BristleLane {
    pos: f32,
    load: f32,
    phase: f32,
}

#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn apply_impasto_relief_pass(
    rgba_px: &mut [[u8; 4]],
    height_buffer: &[f32],
    dab_weights: &[f32],
    width: usize,
    height: usize,
    bounds: [u32; 4],
    paper_lut: &PaperTileLut,
    tooth_strength: f32,
    paper_scale: f32,
    impasto_h: f32,
) -> f32 {
    let [min_x, min_y, max_x, max_y] = bounds;
    let bbox_w = (max_x - min_x + 1) as usize;
    // 45° 방위각·45° 고도각 광원 L=(0.5, 0.5, 1/sqrt(2)) 및 시선 V=(0,0,1) 기준 Blinn 하프벡터 H
    const LX: f32 = 0.5;
    const LY: f32 = 0.5;
    const LZ: f32 = FRAC_1_SQRT_2;
    const HX: f32 = 0.270_598_05;
    const HY: f32 = 0.270_598_05;
    const HZ: f32 = 0.923_879_5;
    let (relief_gain, impasto_mix, inv_scale) =
        (1.8 + impasto_h * 1.6, impasto_h.min(1.0), 1.0 / paper_scale);
    let spec_gain = 0.48 * (impasto_h.min(2.0) * 0.5 + 0.25);
    let mut peak_specular = 0.0_f32;
    let min_xu = min_x as usize;
    let max_xu = max_x as usize;
    let half_relief = 0.5 * relief_gain;
    let paper_tooth = tooth_strength * 0.45;
    const INV_255: f32 = 1.0 / 255.0;

    let sample_h = |sx: usize, sy: usize| -> f32 {
        finite_or_zero(height_buffer.get(sy * width + sx).copied().unwrap_or(0.0))
    };

    for y in min_y..=max_y {
        let yu = y as usize;
        let ym = yu.saturating_sub(1);
        let yp = (yu + 1).min(height - 1);
        let py = (y as f32 * inv_scale).floor() as i32;

        for x in min_xu..=max_xu {
            let w_dab = dab_weights
                .get((y - min_y) as usize * bbox_w + (x - min_xu))
                .copied()
                .unwrap_or(0.0);
            if w_dab <= 0.0 {
                continue;
            }
            let xm = x.saturating_sub(1);
            let xp = (x + 1).min(width - 1);
            let gx = (sample_h(xp, yu) - sample_h(xm, yu)) * half_relief;
            let gy = (sample_h(x, yp) - sample_h(x, ym)) * half_relief;
            let [pnx, pny] =
                paper_lut.sample_normal_xy((x as f32 * inv_scale).floor() as i32, py, paper_tooth);
            let (nx_r, ny_r) = (-gx + pnx, -gy + pny);
            let inv_n = 1.0 / (nx_r * nx_r + ny_r * ny_r + 1.0).sqrt();
            let (nx, ny, nz) = (nx_r * inv_n, ny_r * inv_n, inv_n);
            let lambert = 0.54 + 0.72 * (nx * LX + ny * LY + nz * LZ).max(0.0);
            let specular = pow24((nx * HX + ny * HY + nz * HZ).max(0.0)) * spec_gain * w_dab;
            peak_specular = peak_specular.max(specular);
            let blend_k = clamp01(w_dab * impasto_mix);
            if let Some(px) = rgba_px.get_mut(yu * width + x) {
                for ch in &mut px[..3] {
                    let base = f32::from(*ch) * INV_255;
                    let lit = clamp01(base * lambert + specular);
                    *ch = to_u8_clamped(base + (lit - base) * blend_k);
                }
            }
        }
    }
    peak_specular
}

/// 5층 물리 브러시 질감 스탬퍼: RGBA8 캔버스와 2.5D 임파스토 `height_buffer`를 동시 갱신한다.
pub fn stamp_tactile_bristle_rgba(
    rgba: &mut [u8],
    height_buffer: &mut [f32],
    width: u32,
    height: u32,
    paper_lut: &PaperTileLut,
    params: &TactileBrushParams,
) -> Result<TactileStampStats, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let expected_rgba = checked_rgba_len(width, height)?;
    if rgba.len() != expected_rgba {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_rgba,
            actual: rgba.len(),
        });
    }
    if height_buffer.len() != pixel_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: pixel_count,
            actual: height_buffer.len(),
        });
    }
    validate_tactile_params(params)?;
    if params.color_rgba[3] == 0 {
        return Ok(TactileStampStats::default());
    }

    let (pressure, dryness) = (clamp01(params.pressure), clamp01(params.dryness));
    let (tooth_strength, wet_edge_strength) = (
        clamp01(params.paper_tooth_strength),
        clamp01(params.wet_edge_strength),
    );
    let impasto_h = params.impasto_height.min(4.0);
    let tilt_mag = (params.tilt_x * params.tilt_x + params.tilt_y * params.tilt_y)
        .sqrt()
        .min(1.0);

    // 1층: 기울기 변형 타원 반경 및 Dirty-Rect 경계 클램프
    let (rx, ry) = (
        params.radius * (1.0 + tilt_mag * 0.65),
        params.radius * (1.0 - tilt_mag * 0.22).max(0.5),
    );
    let bound_r = rx.max(ry) + 1.0;
    let (min_xf, max_xf, min_yf, max_yf) = (
        (params.cx - bound_r).floor(),
        (params.cx + bound_r).ceil(),
        (params.cy - bound_r).floor(),
        (params.cy + bound_r).ceil(),
    );
    if max_xf < 0.0 || max_yf < 0.0 || min_xf >= width as f32 || min_yf >= height as f32 {
        return Ok(TactileStampStats::default());
    }
    let (min_x, max_x) = (clamp_u32(min_xf, width - 1), clamp_u32(max_xf, width - 1));
    let (min_y, max_y) = (clamp_u32(min_yf, height - 1), clamp_u32(max_yf, height - 1));
    let (bbox_w, bbox_h, w_usize, h_usize) = (
        (max_x - min_x + 1) as usize,
        (max_y - min_y + 1) as usize,
        width as usize,
        height as usize,
    );

    // 3층: 3~16가닥 분기 갈필 필라멘트 사전 계산
    let bristle_n = params
        .bristle_count
        .clamp(MIN_BRISTLE_COUNT, MAX_BRISTLE_COUNT) as usize;
    let split_drive = clamp01(dryness * 0.55 + params.speed.min(2.0) * 0.28 + tilt_mag * 0.22);
    let spacing = 1.72 / (bristle_n as f32);
    let sigma = (spacing * (0.95 - 0.74 * split_drive)).max(0.025);
    let inv_two_sigma_sq = 1.0 / (2.0 * sigma * sigma);
    let mut lanes = [BristleLane::default(); MAX_BRISTLE_COUNT as usize];
    for (i, lane) in lanes.iter_mut().take(bristle_n).enumerate() {
        let jitter = (hash_u32(i as u32, 11, params.seed) - 0.5) * spacing * 0.28;
        *lane = BristleLane {
            pos: (-0.86 + (i as f32 + 0.5) * spacing + jitter).clamp(-0.92, 0.92),
            load: 0.72 + 0.28 * hash_u32(i as u32, 29, params.seed),
            phase: hash_u32(i as u32, 53, params.seed),
        };
    }

    let (cos_dir, sin_dir, inv_rx, inv_ry, inv_255) = (
        params.direction_rad.cos(),
        params.direction_rad.sin(),
        1.0 / rx,
        1.0 / ry,
        1.0_f32 / 255.0,
    );
    let base_alpha = f32::from(params.color_rgba[3]) * inv_255;
    let src_rgb = [
        f32::from(params.color_rgba[0]) * inv_255,
        f32::from(params.color_rgba[1]) * inv_255,
        f32::from(params.color_rgba[2]) * inv_255,
    ];
    let wetness = wet_edge_strength * (1.0 - 0.7 * dryness);
    let valley_floor = (1.0 - pressure) * (1.0 - pressure).sqrt() * (0.68 + 0.32 * dryness);
    let inv_paper_scale = 1.0 / params.paper_scale.max(1e-4);
    let eff_alpha_scale = base_alpha * (0.30 + 0.70 * pressure);
    let impasto_scale = impasto_h * (0.35 + 0.65 * pressure);
    let core_edge1 = 0.76 + 0.16 * wetness;
    let core_inv_span = 1.0 / (core_edge1 - 1.0);
    let tooth_lo = valley_floor - 0.16 - pressure * 0.45;
    const INV_TOOTH_SPAN: f32 = 1.0 / 0.46;

    let (rgba_px, _) = rgba.as_chunks_mut::<4>();
    let has_impasto = impasto_h > 0.0;
    let mut dab_weights = if has_impasto {
        vec![0.0_f32; bbox_w * bbox_h]
    } else {
        Vec::new()
    };
    let (mut touched_pixels, mut cov_sum, mut peak_height) = (0usize, 0.0_f64, 0.0_f32);
    let min_xu = min_x as usize;
    let max_xu = max_x as usize;

    for y in min_y..=max_y {
        let dy = (y as f32 + 0.5) - params.cy;
        let row_base = (y as usize) * w_usize;
        let local_row = (y - min_y) as usize * bbox_w;
        for x in min_xu..=max_xu {
            let dx = (x as f32 + 0.5) - params.cx;
            let (u_n, v_n) = (
                (dx * cos_dir + dy * sin_dir) * inv_rx,
                (-dx * sin_dir + dy * cos_dir) * inv_ry,
            );
            let r_sq = u_n * u_n + v_n * v_n;
            if r_sq >= 1.0 {
                continue;
            }
            let r_norm = r_sq.sqrt();
            let core_mask = smoothstep_inv(r_norm - 1.0, core_inv_span);
            let paper_h =
                paper_lut.sample_bilinear_wrapped_inv(x as f32, y as f32, inv_paper_scale);
            let tooth_factor = (1.0 - tooth_strength)
                + tooth_strength * smoothstep_inv(paper_h - tooth_lo, INV_TOOTH_SPAN);

            let mut bristle_peak = 0.0_f32;
            for lane in lanes.iter().take(bristle_n) {
                let dv = v_n - lane.pos;
                let q = dv * dv * inv_two_sigma_sq;
                if q < 8.0 {
                    let ph = u_n * 0.72 + lane.phase;
                    let along = 1.0 - (2.0 * (ph - ph.floor()) - 1.0).abs();
                    bristle_peak = bristle_peak.max(
                        rational_bell(q)
                            * lane.load
                            * (1.0 - split_drive * 0.42 * (1.0 - paper_h) * (1.0 - along)),
                    );
                }
            }
            let bristle_factor = (1.0 - split_drive) + split_drive * bristle_peak;
            let rim_band = rational_bell(((r_norm - 0.84) * (1.0 / 0.11)).powi(2));
            let capillary = (1.0 - 0.36 * wetness * (1.0 - r_norm)) + 0.62 * wetness * rim_band;
            let eff_a =
                clamp01(eff_alpha_scale * core_mask * tooth_factor * bristle_factor * capillary);
            if eff_a <= 1e-4 {
                continue;
            }

            let rim_darken = 1.0 - 0.20 * wetness * rim_band;
            let px_idx = row_base + x;
            if let Some(px) = rgba_px.get_mut(px_idx) {
                blend_pigment_over(px, src_rgb, rim_darken, eff_a);
            }
            if has_impasto {
                if let Some(h_slot) = height_buffer.get_mut(px_idx) {
                    let prev_h = finite_or_zero(*h_slot);
                    let deposit = eff_a
                        * impasto_scale
                        * (0.42
                            + 0.38 * (1.0 - r_sq).max(0.0)
                            + 0.20 * bristle_peak
                            + 0.16 * wetness * rim_band);
                    let next_h = (prev_h + deposit).min(8.0);
                    *h_slot = next_h;
                    peak_height = peak_height.max(next_h);
                }
                if let Some(w_slot) = dab_weights.get_mut(local_row + (x - min_xu)) {
                    *w_slot = eff_a;
                }
            }
            touched_pixels += 1;
            cov_sum += f64::from(eff_a);
        }
    }

    let peak_specular = if impasto_h > 0.0 && touched_pixels > 0 {
        apply_impasto_relief_pass(
            rgba_px,
            height_buffer,
            &dab_weights,
            w_usize,
            h_usize,
            [min_x, min_y, max_x, max_y],
            paper_lut,
            tooth_strength,
            params.paper_scale,
            impasto_h,
        )
    } else {
        0.0
    };

    Ok(TactileStampStats {
        touched_pixels,
        avg_coverage: if touched_pixels > 0 {
            (cov_sum / touched_pixels as f64) as f32
        } else {
            0.0
        },
        peak_height,
        peak_specular,
        dirty_min_x: min_x,
        dirty_min_y: min_y,
        dirty_max_x: max_x,
        dirty_max_y: max_y,
    })
}

#[cfg(test)]
mod tests;
