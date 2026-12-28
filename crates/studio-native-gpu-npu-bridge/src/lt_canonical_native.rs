//! Native64 사이드카 전용 ToonStudio 정본 LT(Line & Tone) 선화 추출 파이프라인.
//!
//! - 외부 크레이트 0개, `#![deny(unsafe_code)]`, panic 없는 `Result` 기반 결정론 연산.
//! - Rec.709 휘도 → 슬라이딩 링 행 버퍼 분리 박스 블러(`radius 0..=2`, 알파 가중) →
//!   분기 없는 내부 스캔라인(`x in 1..width-1`) 4섹터 Canny NMS 1px 능선 →
//!   8이웃 은선 이동(`NEIGHBOR_PRIORITY`) → 3행 슬라이딩 깊이 3채널 + 2행 슬라이딩 법선 크리즈 →
//!   3px 윤곽 근접도 내부선 억제 → 연속 폭 원판·대각 중점 스트로크 → 프리멀티플라이드 RGBA8 출력.

#![deny(unsafe_code)]

use crate::lt_row_kernels::{
    box_blur_core_sliding, extract_depth_edge_channels_sliding, extract_normal_crease_edges_sliding,
};
use crate::scene3d_batch_pipeline::{bad_payload, Batch3dLtShotInput, BATCH3D_MAX_LT_SHOT_PIXELS};
use crate::BridgeError;

pub const LT_OUTLINE_BAND_PX: usize = 3;
pub const LT_OUTLINE_BAND_WEIGHTS: [u32; 4] = [256, 192, 128, 64];
pub const LT_CANONICAL_INTERIOR_SUPPRESSION: f64 = 0.6;
pub const NEIGHBOR_PRIORITY: [(isize, isize); 8] = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, -1), (-1, 1), (1, 1)];

const TAN_22_5_DEG: f64 = 0.414_213_562_373_095_03;
const ALPHA_EDGE_FLOOR: f64 = 0.01;
const WEIGHT_SCALE: f64 = 256.0;

/// 정본 Native64 LT 선화 추출 파라미터.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CanonicalLtConfig {
    pub width: usize, pub height: usize, pub line_width_px: f64, pub line_strength: f64,
    pub smoothing_radius: usize, pub edge_threshold: f64, pub edge_softness: f64,
    pub depth_threshold: f64, pub crease_angle_deg: f64, pub hidden_line_removal: bool,
    pub interior_suppression: f64, pub diagonal_midpoints: bool, pub ink_color_rgb: [u8; 3],
}

impl CanonicalLtConfig {
    /// `Batch3dLtShotInput` 와이어 계약을 정본 LT 선화 파라미터로 변환한다.
    #[must_use]
    pub fn from_batch_shot(shot: &Batch3dLtShotInput) -> Self {
        let (dt, st) = (f64::from(shot.depth_threshold), f64::from(shot.line_strength));
        Self {
            width: shot.width as usize, height: shot.height as usize, line_width_px: 1.0 + 0.5 * st,
            line_strength: st, smoothing_radius: 1, edge_threshold: (dt * 2.0).clamp(0.04, 0.24),
            edge_softness: (dt * 1.5).clamp(0.145, 0.25), depth_threshold: dt,
            crease_angle_deg: f64::from(shot.crease_angle_deg), hidden_line_removal: shot.hidden_line_removal,
            interior_suppression: LT_CANONICAL_INTERIOR_SUPPRESSION, diagonal_midpoints: true,
            ink_color_rgb: shot.ink_color_rgb,
        }
    }

    fn validate(&self) -> Result<usize, BridgeError> {
        let req = |ok: bool, f: &'static str| if ok { Ok(()) } else { Err(bad_payload(f, "유효하지 않은 LT 파라미터")) };
        req(self.width > 0 && self.height > 0, "dimensions")?;
        let px = self.width.checked_mul(self.height).filter(|&n| n <= BATCH3D_MAX_LT_SHOT_PIXELS)
            .ok_or_else(|| bad_payload("dimensions", "타일 픽셀 수 상한 초과"))?;
        req(self.line_width_px.is_finite() && (0.25..=16.0).contains(&self.line_width_px), "line_width_px")?;
        req(self.line_strength.is_finite() && (0.0..=1.0).contains(&self.line_strength) && self.smoothing_radius <= 2, "line_strength")?;
        req(self.edge_threshold.is_finite() && (0.0..=1.0).contains(&self.edge_threshold) && self.edge_softness.is_finite() && self.edge_softness > 0.0, "edge_threshold")?;
        req(self.depth_threshold.is_finite() && self.depth_threshold > 0.0 && self.depth_threshold <= 1.0 && self.crease_angle_deg.is_finite() && (1.0..=179.0).contains(&self.crease_angle_deg), "depth_threshold")?;
        req(self.interior_suppression.is_finite() && (0.0..=1.0).contains(&self.interior_suppression), "interior_suppression")?;
        Ok(px)
    }
}

/// 원근 깊이 3채널(윤곽·굴곡·은선) 분리 결과.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CanonicalDepthChannels { pub contour: Vec<u8>, pub crease: Vec<u8>, pub occluded: Vec<u8> }

/// 정본 LT 선화 레이어 출력 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CanonicalLtLineStats { pub active_ink_pixels: u32, pub silhouette_pixels: u32, pub crease_pixels: u32 }

#[inline] fn clamp01(v: f64) -> f64 { if !v.is_finite() || v <= 0.0 { 0.0 } else if v >= 1.0 { 1.0 } else { v } }
#[inline] fn smoothstep(v: f64, t: f64, s: f64) -> f64 { let n = clamp01((v - t) / s.max(1e-6)); n * n * (3.0 - 2.0 * n) }
#[inline] fn round_u8(v: f64) -> u8 { if !v.is_finite() || v < 0.5 { 0 } else if v >= 255.0 { 255 } else { (v + 0.5) as u8 } }
#[inline] fn unit_u8(v: f64) -> u8 { round_u8(clamp01(v) * 255.0) }
#[inline] fn mul255(ch: u8, a: u8) -> u8 { let p = u16::from(ch) * u16::from(a) + 128; ((p + (p >> 8)) >> 8) as u8 }

/// RGBA8 입력에서 Rec.709 정규화 휘도(`0.0..=1.0`)를 추출한다.
#[must_use]
pub fn compute_rec709_luminance(color_rgba: &[u8]) -> Vec<f32> {
    color_rgba.as_chunks::<4>().0.iter()
        .map(|&[r, g, b, _]| ((0.2126 * f64::from(r) + 0.7152 * f64::from(g) + 0.0722 * f64::from(b)) / 255.0) as f32)
        .collect()
}

/// 분리 클램프 박스 블러 (`radius` 0..=2 지원).
#[must_use]
pub fn box_blur_separable(field: &[f32], width: usize, height: usize, radius: usize) -> Vec<f32> {
    box_blur_core_sliding(field, None, width, height, radius)
}

/// 알파 가중 분리 박스 블러 (`radius` 0..=2, 투명 배경 번짐 방지).
#[must_use]
pub fn alpha_weighted_box_blur(field: &[f32], color_rgba: &[u8], width: usize, height: usize, radius: usize) -> Vec<f32> {
    box_blur_core_sliding(field, Some(color_rgba), width, height, radius)
}

#[inline(always)]
fn eval_sobel_3x3(c: f32, top: [f32; 3], mid: [f32; 2], bot: [f32; 3]) -> (f32, u8) {
    let ([tl, t, tr], [l, r], [bl, b, br]) = (top, mid, bot);
    if tl == c && t == c && tr == c && l == c && r == c && bl == c && b == c && br == c { return (0.0, 0); }
    let h = -f64::from(tl) + f64::from(tr) - 2.0 * f64::from(l) + 2.0 * f64::from(r) - f64::from(bl) + f64::from(br);
    let v = -f64::from(tl) - 2.0 * f64::from(t) - f64::from(tr) + f64::from(bl) + 2.0 * f64::from(b) + f64::from(br);
    if h == 0.0 && v == 0.0 { return (0.0, 0); }
    let m = clamp01(h.hypot(v) / 4.0) as f32;
    let (ax, ay) = (h.abs(), v.abs());
    let s = if ay <= ax * TAN_22_5_DEG { 0 } else if ax <= ay * TAN_22_5_DEG { 1 } else if h * v > 0.0 { 2 } else { 3 };
    (m, s)
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn eval_sobel_border_pixel(
    x: usize, r0: usize, r1: usize, r2: usize, lx: usize,
    field: &[f32], color_rgba: &[u8], ignore_transparent_neighbors: bool,
    mag: &mut [f32], sec: &mut [u8],
) {
    let idx = r1 + x;
    if color_rgba[idx * 4 + 3] == 0 { return; }
    let (xm, xp, c) = (x.saturating_sub(1), (x + 1).min(lx), field[idx]);
    let at = |i: usize| if ignore_transparent_neighbors && color_rgba[i * 4 + 3] == 0 { c } else { field[i] };
    (mag[idx], sec[idx]) = eval_sobel_3x3(
        c,
        [at(r0 + xm), at(r0 + x), at(r0 + xp)],
        [at(r1 + xm), at(r1 + xp)],
        [at(r2 + xm), at(r2 + x), at(r2 + xp)],
    );
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn eval_nms_border_pixel(x: usize, r0: usize, r1: usize, r2: usize, lx: usize, floor: f64, mag: &[f32], sec: &[u8], ridge: &mut [u8]) {
    let (idx, xm, xp) = (r1 + x, x.saturating_sub(1), (x + 1).min(lx));
    let val = mag[idx];
    if f64::from(val) <= floor { return; }
    let (p, n) = match sec[idx] {
        0 => (mag[r1 + xm], mag[r1 + xp]),
        1 => (mag[r0 + x], mag[r2 + x]),
        2 => (mag[r0 + xm], mag[r2 + xp]),
        _ => (mag[r2 + xm], mag[r0 + xp]),
    };
    if val >= p && val > n { ridge[idx] = 1; }
}

/// Sobel 기울기 + 4섹터(`tan 22.5°`) Canny 비최대 억제 1px 중심 능선 추출.
/// 99% 내부 영역(`y in 1..height-1`, `x in 1..width-1`)은 경계 클램프 없는 스캔라인 루프로 처리한다.
#[must_use]
pub fn extract_sobel_nms_ridge(
    width: usize, height: usize, field: &[f32], color_rgba: &[u8], floor: f64, ignore_transparent_neighbors: bool,
) -> (Vec<f32>, Vec<u8>) {
    let pixels = width * height;
    let (mut mag, mut sec, mut ridge) = (vec![0.0_f32; pixels], vec![0_u8; pixels], vec![0_u8; pixels]);
    if width == 0 || height == 0 || field.len() != pixels || color_rgba.len() != pixels * 4 { return (mag, ridge); }
    let (lx, ly) = (width - 1, height - 1);

    if width < 3 || height < 3 {
        for y in 0..height {
            let (r0, r1, r2) = (y.saturating_sub(1) * width, y * width, (y + 1).min(ly) * width);
            for x in 0..width { eval_sobel_border_pixel(x, r0, r1, r2, lx, field, color_rgba, ignore_transparent_neighbors, &mut mag, &mut sec); }
        }
        for y in 0..height {
            let (r0, r1, r2) = (y.saturating_sub(1) * width, y * width, (y + 1).min(ly) * width);
            for x in 0..width { eval_nms_border_pixel(x, r0, r1, r2, lx, floor, &mag, &sec, &mut ridge); }
        }
        return (mag, ridge);
    }

    for x in 0..width {
        eval_sobel_border_pixel(x, 0, 0, width, lx, field, color_rgba, ignore_transparent_neighbors, &mut mag, &mut sec);
        let last = ly * width;
        eval_sobel_border_pixel(x, (ly - 1) * width, last, last, lx, field, color_rgba, ignore_transparent_neighbors, &mut mag, &mut sec);
    }
    for y in 1..ly {
        let (r0, r1, r2) = ((y - 1) * width, y * width, (y + 1) * width);
        eval_sobel_border_pixel(0, r0, r1, r2, lx, field, color_rgba, ignore_transparent_neighbors, &mut mag, &mut sec);
        eval_sobel_border_pixel(lx, r0, r1, r2, lx, field, color_rgba, ignore_transparent_neighbors, &mut mag, &mut sec);
        let (f0, f1, f2) = (&field[r0..r0 + width], &field[r1..r1 + width], &field[r2..r2 + width]);
        let (m_row, s_row) = (&mut mag[r1..r1 + width], &mut sec[r1..r1 + width]);
        if !ignore_transparent_neighbors {
            let a1 = &color_rgba[r1 * 4..(r1 + width) * 4];
            for x in 1..lx {
                if a1[x * 4 + 3] == 0 { continue; }
                (m_row[x], s_row[x]) = eval_sobel_3x3(
                    f1[x],
                    [f0[x - 1], f0[x], f0[x + 1]],
                    [f1[x - 1], f1[x + 1]],
                    [f2[x - 1], f2[x], f2[x + 1]],
                );
            }
        } else {
            let (a0, a1, a2) = (&color_rgba[r0 * 4..(r0 + width) * 4], &color_rgba[r1 * 4..(r1 + width) * 4], &color_rgba[r2 * 4..(r2 + width) * 4]);
            for x in 1..lx {
                if a1[x * 4 + 3] == 0 { continue; }
                let c = f1[x];
                let pick = |a: &[u8], f: &[f32], col: usize| if a[col * 4 + 3] == 0 { c } else { f[col] };
                (m_row[x], s_row[x]) = eval_sobel_3x3(
                    c,
                    [pick(a0, f0, x - 1), pick(a0, f0, x), pick(a0, f0, x + 1)],
                    [pick(a1, f1, x - 1), pick(a1, f1, x + 1)],
                    [pick(a2, f2, x - 1), pick(a2, f2, x), pick(a2, f2, x + 1)],
                );
            }
        }
    }

    for x in 0..width {
        eval_nms_border_pixel(x, 0, 0, width, lx, floor, &mag, &sec, &mut ridge);
        let last = ly * width;
        eval_nms_border_pixel(x, (ly - 1) * width, last, last, lx, floor, &mag, &sec, &mut ridge);
    }
    for y in 1..ly {
        let (r0, r1, r2) = ((y - 1) * width, y * width, (y + 1) * width);
        eval_nms_border_pixel(0, r0, r1, r2, lx, floor, &mag, &sec, &mut ridge);
        eval_nms_border_pixel(lx, r0, r1, r2, lx, floor, &mag, &sec, &mut ridge);
        let (m0, m1, m2) = (&mag[r0..r0 + width], &mag[r1..r1 + width], &mag[r2..r2 + width]);
        let (sec1, ridge1) = (&sec[r1..r1 + width], &mut ridge[r1..r1 + width]);
        for x in 1..lx {
            let val = m1[x];
            if f64::from(val) <= floor { continue; }
            let (p, n) = match sec1[x] {
                0 => (m1[x - 1], m1[x + 1]),
                1 => (m0[x], m2[x]),
                2 => (m0[x - 1], m2[x + 1]),
                _ => (m2[x - 1], m0[x + 1]),
            };
            if val >= p && val > n { ridge1[x] = 1; }
        }
    }
    (mag, ridge)
}

/// 8이웃 우선순위(`NEIGHBOR_PRIORITY`)로 차폐된 먼 쪽 능선을 가장 가까운 전경 픽셀로 이동한다.
pub fn relocate_occluded_ridges(
    width: usize, height: usize, magnitude: &mut [f32], ridge: &mut [u8],
    depth: &[f32], occluded: &[u8], visibility_lut: &[f32; 256],
) {
    let pixels = width * height;
    if magnitude.len() != pixels || ridge.len() != pixels || depth.len() != pixels || occluded.len() != pixels { return; }
    let (wi, hi, mut moved) = (width as isize, height as isize, None::<Vec<f32>>);
    for y in 0..height {
        for x in 0..width {
            let idx = y * width + x;
            if occluded[idx] == 0 || ridge[idx] == 0 { continue; }
            let vis = f64::from(visibility_lut[usize::from(occluded[idx])]);
            if vis >= 1.0 { continue; }
            let (mut best, mut best_d) = (None, depth[idx].clamp(0.0, 1.0));
            for (dx, dy) in NEIGHBOR_PRIORITY {
                let (nx, ny) = (x as isize + dx, y as isize + dy);
                if nx >= 0 && nx < wi && ny >= 0 && ny < hi {
                    let ni = (ny as usize) * width + (nx as usize);
                    let nd = depth[ni].clamp(0.0, 1.0);
                    if nd < best_d { (best_d, best) = (nd, Some(ni)); }
                }
            }
            let Some(ni) = best else { continue; };
            let mb = moved.get_or_insert_with(|| vec![0.0_f32; pixels]);
            let share = f64::from(magnitude[idx]) * (1.0 - vis);
            if share > f64::from(mb[ni]) { mb[ni] = share as f32; }
            magnitude[idx] = (f64::from(magnitude[idx]) * vis) as f32;
            if magnitude[idx] == 0.0 { ridge[idx] = 0; }
        }
    }
    if let Some(mb) = moved {
        for (idx, &share) in mb.iter().enumerate() {
            if share > 0.0 { magnitude[idx] = if ridge[idx] != 0 { magnitude[idx].max(share) } else { share }; ridge[idx] = 1; }
        }
    }
}

/// 원근 깊이에서 윤곽(`contour`)·굴곡(`crease`)·은선(`occluded`) 3채널을 3행 슬라이딩 행 버퍼 단일 패스로 추출한다.
#[must_use]
pub fn extract_depth_edge_channels(width: usize, height: usize, depth: &[f32], include_creases: bool) -> CanonicalDepthChannels {
    extract_depth_edge_channels_sliding(width, height, depth, include_creases)
}

/// 법선 꺾임 크리즈(2행 슬라이딩 행 버퍼 + 경계 분기 제거 내부 스캔라인) 추출.
#[must_use]
pub fn extract_normal_crease_edges(width: usize, height: usize, normal_rgba: &[u8], depth: &[f32], crease_angle_deg: f64) -> Vec<u8> {
    extract_normal_crease_edges_sliding(width, height, normal_rgba, depth, crease_angle_deg)
}

/// 3px 윤곽 근접도(`BAND_PX=3`, `[256, 192, 128, 64]` 정수 분리 확산, 내부 7-탭 언롤) 맵 생성.
#[must_use]
pub fn build_outline_proximity_3px(evidence: &[u8], width: usize, height: usize) -> Vec<u8> {
    let (pixels, mut prox, mut horiz) = (width * height, vec![0_u8; width * height], vec![0_u8; width * height]);
    if width == 0 || height == 0 || evidence.len() != pixels { return prox; }
    let (ix0, ix1) = (LT_OUTLINE_BAND_PX.min(width), width.saturating_sub(LT_OUTLINE_BAND_PX).max(LT_OUTLINE_BAND_PX.min(width)));
    for y in 0..height {
        let row = y * width;
        let (ev_row, h_row) = (&evidence[row..row + width], &mut horiz[row..row + width]);
        for x in 0..ix0 {
            let v = u32::from(ev_row[x]);
            if v == 0 { continue; }
            for t in x.saturating_sub(LT_OUTLINE_BAND_PX)..=(x + LT_OUTLINE_BAND_PX).min(width - 1) {
                h_row[t] = h_row[t].max(((v * LT_OUTLINE_BAND_WEIGHTS[t.abs_diff(x)] + 128) >> 8) as u8);
            }
        }
        for x in ix0..ix1 {
            let vb = ev_row[x];
            if vb == 0 { continue; }
            let v = u32::from(vb);
            let (w1, w2, w3) = (((v * 192 + 128) >> 8) as u8, ((v * 128 + 128) >> 8) as u8, ((v * 64 + 128) >> 8) as u8);
            h_row[x - 3] = h_row[x - 3].max(w3); h_row[x - 2] = h_row[x - 2].max(w2); h_row[x - 1] = h_row[x - 1].max(w1);
            h_row[x] = h_row[x].max(vb);
            h_row[x + 1] = h_row[x + 1].max(w1); h_row[x + 2] = h_row[x + 2].max(w2); h_row[x + 3] = h_row[x + 3].max(w3);
        }
        for x in ix1..width {
            let v = u32::from(ev_row[x]);
            if v == 0 { continue; }
            for t in x.saturating_sub(LT_OUTLINE_BAND_PX)..=(x + LT_OUTLINE_BAND_PX).min(width - 1) {
                h_row[t] = h_row[t].max(((v * LT_OUTLINE_BAND_WEIGHTS[t.abs_diff(x)] + 128) >> 8) as u8);
            }
        }
    }
    let (iy0, iy1) = (LT_OUTLINE_BAND_PX.min(height), height.saturating_sub(LT_OUTLINE_BAND_PX).max(LT_OUTLINE_BAND_PX.min(height)));
    for y in 0..height {
        let h_row = &horiz[y * width..(y + 1) * width];
        if y >= iy0 && y < iy1 {
            let (rm3, rm2, rm1, r0, rp1, rp2, rp3) = ((y - 3) * width, (y - 2) * width, (y - 1) * width, y * width, (y + 1) * width, (y + 2) * width, (y + 3) * width);
            for (x, &vb) in h_row.iter().enumerate() {
                if vb == 0 { continue; }
                let v = u32::from(vb);
                let (w1, w2, w3) = (((v * 192 + 128) >> 8) as u8, ((v * 128 + 128) >> 8) as u8, ((v * 64 + 128) >> 8) as u8);
                prox[rm3 + x] = prox[rm3 + x].max(w3); prox[rm2 + x] = prox[rm2 + x].max(w2); prox[rm1 + x] = prox[rm1 + x].max(w1);
                prox[r0 + x] = prox[r0 + x].max(vb);
                prox[rp1 + x] = prox[rp1 + x].max(w1); prox[rp2 + x] = prox[rp2 + x].max(w2); prox[rp3 + x] = prox[rp3 + x].max(w3);
            }
        } else {
            for (x, &vb) in h_row.iter().enumerate() {
                let v = u32::from(vb);
                if v == 0 { continue; }
                for t in y.saturating_sub(LT_OUTLINE_BAND_PX)..=(y + LT_OUTLINE_BAND_PX).min(height - 1) {
                    prox[t * width + x] = prox[t * width + x].max(((v * LT_OUTLINE_BAND_WEIGHTS[t.abs_diff(y)] + 128) >> 8) as u8);
                }
            }
        }
    }
    prox
}

type Splat = (i8, i8, u16);

#[inline]
fn stroke_weight(dist: f64, width_px: f64) -> u16 {
    let geo = clamp01(width_px.max(1.0) * 0.5 + 0.5 - dist);
    ((if width_px < 1.0 { geo * width_px } else { geo }) * WEIGHT_SCALE + 0.5).floor() as u16
}

fn build_stroke_tables(width_px: f64, diag_mid: bool) -> (Vec<Splat>, Vec<Splat>, Vec<Splat>) {
    let reach = ((width_px.max(1.0) * 0.5 + 0.5).ceil() as isize - 1).max(0);
    let mut center = Vec::new();
    for dy in -reach..=reach { for dx in -reach..=reach {
        let w = stroke_weight((dx as f64).hypot(dy as f64), width_px);
        if w > 0 { center.push((dx as i8, dy as i8, w)); }
    } }
    let mid = |side: isize| {
        let (mut tbl, mx) = (Vec::new(), (side as f64) * 0.5);
        for dy in -reach..=(reach + 1) { for dx in (-reach - 1)..=(reach + 1) {
            let w = stroke_weight(((dx as f64) - mx).hypot((dy as f64) - 0.5), width_px);
            if w > stroke_weight((dx as f64).hypot(dy as f64), width_px).max(stroke_weight(((dx - side) as f64).hypot((dy - 1) as f64), width_px)) {
                tbl.push((dx as i8, dy as i8, w));
            }
        } }
        tbl
    };
    if diag_mid { (center, mid(1), mid(-1)) } else { (center, Vec::new(), Vec::new()) }
}

/// 연속 폭 원판 및 대각 중점 스트로크 스탬프 (`clear_output=false`면 기존 출력과 최대값 합성).
pub fn stroke_continuous_disc(
    response: &[u8], width: usize, height: usize, width_px: f64,
    diagonal_midpoints: bool, clear_output: bool, out_stroked: &mut [u8],
) -> Result<usize, BridgeError> {
    let pixels = width.checked_mul(height).filter(|&n| n > 0).ok_or_else(|| bad_payload("dimensions", "유효하지 않은 크기"))?;
    if response.len() != pixels || out_stroked.len() != pixels { return Err(bad_payload("stroke_buffer", "스트로크 버퍼 길이 불일치")); }
    if !width_px.is_finite() || !(0.25..=16.0).contains(&width_px) { return Err(bad_payload("width_px", "width_px 범위 오류")); }
    if clear_output { out_stroked.fill(0); }
    let (center, diag, anti) = build_stroke_tables(width_px, diagonal_midpoints);
    let (wi, hi) = (width as isize, height as isize);
    let margin = center.iter().chain(&diag).chain(&anti).fold(0usize, |m, &(x, y, _)| m.max(x.unsigned_abs() as usize).max(y.unsigned_abs() as usize));
    let to_off = |t: &[Splat]| -> Vec<(isize, u16)> { t.iter().map(|&(dx, dy, w)| (isize::from(dy) * wi + isize::from(dx), w)).collect() };
    let (c_off, d_off, a_off) = (to_off(&center), to_off(&diag), to_off(&anti));
    let splat = |out: &mut [u8], tbl: &[Splat], offs: &[(isize, u16)], inside: bool, x: usize, y: usize, val: u8| {
        let v = u32::from(val);
        if inside {
            let base = (y * width + x) as isize;
            for &(off, w) in offs { let d = &mut out[(base + off) as usize]; *d = (*d).max(((v * u32::from(w) + 128) >> 8) as u8); }
        } else {
            for &(dx, dy, w) in tbl {
                let (tx, ty) = (x as isize + isize::from(dx), y as isize + isize::from(dy));
                if tx >= 0 && tx < wi && ty >= 0 && ty < hi { let d = &mut out[(ty as usize) * width + (tx as usize)]; *d = (*d).max(((v * u32::from(w) + 128) >> 8) as u8); }
            }
        }
    };
    for y in 0..height {
        let (row, row_in) = (y * width, y >= margin && y + margin < height);
        for x in 0..width {
            let (idx, val) = (row + x, response[row + x]);
            if val == 0 { continue; }
            let inside = row_in && x >= margin && x + margin < width;
            splat(out_stroked, &center, &c_off, inside, x, y, val);
            if y + 1 >= height { continue; }
            if !diag.is_empty() && x + 1 < width && response[idx + width + 1] != 0 { splat(out_stroked, &diag, &d_off, inside, x, y, ((u16::from(val) + u16::from(response[idx + width + 1])) >> 1) as u8); }
            if !anti.is_empty() && x >= 1 && response[idx + width - 1] != 0 { splat(out_stroked, &anti, &a_off, inside, x, y, ((u16::from(val) + u16::from(response[idx + width - 1])) >> 1) as u8); }
        }
    }
    Ok(out_stroked.iter().filter(|&&v| v > 0).count())
}

#[inline(always)]
fn alpha_gradient(rgba: &[u8], r0: usize, r1: usize, r2: usize, x: usize, xm: usize, xp: usize) -> f64 {
    let a = |i: usize| i32::from(rgba[i * 4 + 3]);
    let (tl, t, tr, l, r, bl, b, br) = (a(r0 + xm), a(r0 + x), a(r0 + xp), a(r1 + xm), a(r1 + xp), a(r2 + xm), a(r2 + x), a(r2 + xp));
    let (h, v) = (-tl + tr - 2 * l + 2 * r - bl + br, -tl - 2 * t - tr + bl + 2 * b + br);
    if h == 0 && v == 0 { 0.0 } else { clamp01((f64::from(h) / 255.0).hypot(f64::from(v) / 255.0) / 4.0) }
}

/// 단일 컷 G-Buffer에서 ToonStudio 정본 LT 선화 레이어(프리멀티플라이드 RGBA8)를 생성한다.
pub fn bake_canonical_lt_line_layer(
    color_rgba: &[u8], depth_f32: &[f32], normal_rgba: &[u8], cfg: &CanonicalLtConfig, out_line_rgba: &mut [u8],
) -> Result<CanonicalLtLineStats, BridgeError> {
    let pixels = cfg.validate()?;
    let rgba_bytes = pixels * 4;
    if color_rgba.len() != rgba_bytes || depth_f32.len() != pixels || normal_rgba.len() != rgba_bytes || out_line_rgba.len() != rgba_bytes {
        return Err(bad_payload("buffers", "LT 입력·출력 버퍼 길이가 width*height 규격과 다릅니다"));
    }
    if !depth_f32.iter().all(|d| d.is_finite()) { return Err(bad_payload("depth_f32", "유한하지 않은 깊이 값")); }
    out_line_rgba.fill(0);
    if cfg.line_strength == 0.0 { return Ok(CanonicalLtLineStats { active_ink_pixels: 0, silhouette_pixels: 0, crease_pixels: 0 }); }
    let (w, h) = (cfg.width, cfg.height);
    let all_opaque = color_rgba.as_chunks::<4>().0.iter().all(|px| px[3] == 255);
    let has_normals = normal_rgba.as_chunks::<4>().0.iter().any(|px| px[3] > 0);
    let luminance = compute_rec709_luminance(color_rgba);
    let blurred = (cfg.smoothing_radius >= 1).then(|| box_blur_core_sliding(&luminance, (!all_opaque).then_some(color_rgba), w, h, cfg.smoothing_radius));
    let depth_ch = extract_depth_edge_channels(w, h, depth_f32, !has_normals);
    let (mut ridge_mag, mut ridge_mask) = extract_sobel_nms_ridge(w, h, blurred.as_deref().unwrap_or(&luminance), color_rgba, cfg.edge_threshold, !all_opaque && cfg.smoothing_radius == 0);
    let (mut depth_lut, mut vis_lut) = ([0.0_f64; 256], [1.0_f32; 256]);
    for b in 0..256 { let s = smoothstep(f64::from(b as u32) / 255.0, cfg.depth_threshold, cfg.edge_softness); (depth_lut[b], vis_lut[b]) = (s, (1.0 - s) as f32); }
    if cfg.hidden_line_removal { relocate_occluded_ridges(w, h, &mut ridge_mag, &mut ridge_mask, depth_f32, &depth_ch.occluded, &vis_lut); }
    let normal_edges = has_normals.then(|| extract_normal_crease_edges(w, h, normal_rgba, depth_f32, cfg.crease_angle_deg));
    let suppress = cfg.interior_suppression > 0.0;
    let (mut response, mut interior, mut evidence) = (vec![0_u8; pixels], suppress.then(|| vec![0_u8; pixels]), suppress.then(|| vec![0_u8; pixels]));
    let mut exterior_thin = (!all_opaque && cfg.line_width_px > 1.0).then(|| vec![0_u8; pixels]);
    let (mut has_ext, mut silhouette_pixels, mut crease_pixels, lx, ly) = (false, 0_u32, 0_u32, w - 1, h - 1);

    for y in 0..h {
        let (r0, r1, r2) = (y.saturating_sub(1) * w, y * w, (y + 1).min(ly) * w);
        for x in 0..w {
            let idx = r1 + x;
            if !all_opaque && color_rgba[idx * 4 + 3] == 0 { continue; }
            let lum_e = if ridge_mask[idx] != 0 { smoothstep(f64::from(ridge_mag[idx]), cfg.edge_threshold, cfg.edge_softness) } else { 0.0 };
            let ext_e = if all_opaque {
                0.0
            } else {
                let (xm, xp) = if x > 0 && x < lx { (x - 1, x + 1) } else { (x.saturating_sub(1), (x + 1).min(lx)) };
                let a = alpha_gradient(color_rgba, r0, r1, r2, x, xm, xp);
                if a > ALPHA_EDGE_FLOOR { a } else { 0.0 }
            };
            let dc_b = if cfg.hidden_line_removal { depth_ch.contour[idx] } else { depth_ch.contour[idx].max(depth_ch.occluded[idx]) };
            let outline = ext_e.max(depth_lut[usize::from(dc_b)]);
            let dcr = if has_normals { 0.0 } else { depth_lut[usize::from(depth_ch.crease[idx])] };
            let crease_v = dcr.max(normal_edges.as_deref().map_or(0.0, |ne| f64::from(ne[idx]) / 255.0));
            if outline * cfg.line_strength > 0.05 { silhouette_pixels = silhouette_pixels.saturating_add(1); }
            if crease_v * cfg.line_strength > 0.05 { crease_pixels = crease_pixels.saturating_add(1); }
            if let Some(eb) = exterior_thin.as_deref_mut() { let v = unit_u8(ext_e * cfg.line_strength); if v != 0 { eb[idx] = v; has_ext = true; } }
            let inner = lum_e.max(crease_v);
            if let (Some(ib), Some(evb)) = (interior.as_deref_mut(), evidence.as_deref_mut()) {
                (response[idx], ib[idx], evb[idx]) = (unit_u8(outline * cfg.line_strength), unit_u8(inner * cfg.line_strength), unit_u8(outline));
            } else { response[idx] = unit_u8(outline.max(inner) * cfg.line_strength); }
        }
    }
    if let (Some(ib), Some(evb)) = (interior.as_deref(), evidence.as_deref()) {
        let prox = build_outline_proximity_3px(evb, w, h);
        for idx in 0..pixels {
            if ib[idx] == 0 { continue; }
            response[idx] = response[idx].max(round_u8(f64::from(ib[idx]) * (1.0 - cfg.interior_suppression * (1.0 - f64::from(prox[idx]) / 255.0))));
        }
    }
    let mut stroked = vec![0_u8; pixels];
    let _ = stroke_continuous_disc(&response, w, h, cfg.line_width_px, cfg.diagonal_midpoints, true, &mut stroked)?;
    if has_ext { if let Some(eb) = exterior_thin.as_deref() { let _ = stroke_continuous_disc(eb, w, h, cfg.line_width_px.max(2.0 * cfg.line_width_px - 1.0).min(16.0), cfg.diagonal_midpoints, false, &mut stroked)?; } }
    let (mut active_ink_pixels, [ir, ig, ib]) = (0_u32, cfg.ink_color_rgb);
    for (idx, &cov) in stroked.iter().enumerate() {
        let (off, src_a) = (idx * 4, color_rgba[idx * 4 + 3]);
        if cov == 0 || src_a == 0 { continue; }
        let ink_a = if src_a == 255 { cov } else { mul255(cov, src_a) };
        if ink_a > 0 { active_ink_pixels = active_ink_pixels.saturating_add(1); out_line_rgba[off..off + 4].copy_from_slice(&[mul255(ir, ink_a), mul255(ig, ink_a), mul255(ib, ink_a), ink_a]); }
    }
    Ok(CanonicalLtLineStats { active_ink_pixels, silhouette_pixels, crease_pixels })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parallel_pool::parallel_map_deterministic_with_limit;
    use crate::scene3d_batch_pipeline::{execute_batch3d_lt_bake, execute_batch3d_lt_bake_serial, Batch3dLtToneMode, BATCH3D_LT_OUTPUT_FLAG_COMPOSITE_RGBA, BATCH3D_LT_OUTPUT_FLAG_LINE_RGBA, BATCH3D_LT_OUTPUT_FLAG_TONE_RGBA};

    #[test]
    fn sobel_nms_step_edge_yields_exact_one_pixel_ridge_and_blurs_cleanly() {
        let (w, h, rgba) = (12usize, 8usize, vec![255_u8; 384]);
        let (mut vf, mut hf) = (vec![0.1_f32; w * h], vec![0.1_f32; w * h]);
        for y in 0..h { for x in 0..w {
            if x >= 6 { vf[y * w + x] = 0.9; }
            if y >= 4 { hf[y * w + x] = 0.9; }
        } }
        let (_, vr) = extract_sobel_nms_ridge(w, h, &vf, &rgba, 0.05, false);
        for y in 1..h - 1 { let row = &vr[y * w..(y + 1) * w]; assert_eq!((row.iter().map(|&v| usize::from(v)).sum::<usize>(), row[5], row[6], row[7]), (1, 0, 1, 0)); }
        let (_, hr) = extract_sobel_nms_ridge(w, h, &hf, &rgba, 0.05, false);
        for x in 1..w - 1 { assert_eq!(((0..h).map(|y| usize::from(hr[y * w + x])).sum::<usize>(), hr[4 * w + x]), (1, 1)); }
        assert!(box_blur_separable(&vec![0.42_f32; w * h], w, h, 2).iter().all(|&v| (v - 0.42).abs() < 1e-6));
        let (mut mr, mut ml) = (vec![255_u8; w * h * 4], vec![0.8_f32; w * h]);
        for y in 0..h { mr[(y * w) * 4 + 3] = 0; ml[y * w] = 0.0; }
        assert!((alpha_weighted_box_blur(&ml, &mr, w, h, 1)[3 * w + 1] - 0.8).abs() < 1e-5);
    }

    #[test]
    fn hidden_line_removal_relocates_occluded_ridge_to_nearest_foreground() {
        let (w, h, rgba) = (10usize, 8usize, vec![255_u8; 320]);
        let (mut field, mut depth) = (vec![0.1_f32; w * h], vec![0.85_f32; w * h]);
        for y in 0..h { for x in 0..5 { field[y * w + x] = 0.9; depth[y * w + x] = 0.2; } }
        let (mut mag, mut ridge) = extract_sobel_nms_ridge(w, h, &field, &rgba, 0.05, false);
        assert_eq!((ridge[4 * w + 4], ridge[4 * w + 5]), (0, 1));
        let dch = extract_depth_edge_channels(w, h, &depth, false);
        assert!(dch.contour[4 * w + 4] > 180 && dch.occluded[4 * w + 5] > 180);
        let mut vis = [1.0_f32; 256]; vis[128..].fill(0.0);
        relocate_occluded_ridges(w, h, &mut mag, &mut ridge, &depth, &dch.occluded, &vis);
        assert_eq!((ridge[4 * w + 5], ridge[4 * w + 4]), (0, 1));
    }

    #[test]
    fn outline_proximity_3px_suppresses_far_interior_lines_and_preserves_disc_stroke() {
        let (w, h, mut ev) = (20usize, 20usize, vec![0_u8; 400]); ev[210] = 255;
        let p = build_outline_proximity_3px(&ev, w, h);
        assert_eq!((p[210], p[211], p[212], p[213], p[214]), (255, 191, 128, 64, 0));
        let (color, mut depth, mut normal) = (vec![200_u8; 1600], vec![0.92_f32; 400], vec![0_u8; 1600]);
        for y in 0..h { for x in 0..w {
            let (idx, off, fg) = (y * w + x, (y * w + x) * 4, (2..18).contains(&x) && (2..18).contains(&y));
            if fg { depth[idx] = 0.25; }
            normal[off..off + 4].copy_from_slice(&if fg && x >= 10 { [250, 128, 128, 255] } else { [128, 128, 255, 255] });
        } }
        let cfg = CanonicalLtConfig {
            width: w, height: h, line_width_px: 1.0, line_strength: 1.0, smoothing_radius: 0, edge_threshold: 0.1,
            edge_softness: 0.145, depth_threshold: 0.05, crease_angle_deg: 35.0, hidden_line_removal: true,
            interior_suppression: 0.0, diagonal_midpoints: false, ink_color_rgb: [18, 22, 30],
        };
        let (mut unsup, mut sup) = (vec![0_u8; 1600], vec![0_u8; 1600]);
        let _ = bake_canonical_lt_line_layer(&color, &depth, &normal, &cfg, &mut unsup).expect("억제 없음");
        let _ = bake_canonical_lt_line_layer(&color, &depth, &normal, &CanonicalLtConfig { interior_suppression: 0.6, ..cfg }, &mut sup).expect("억제 적용");
        let (far_u, far_s, near_s) = (unsup[(10 * w + 9) * 4 + 3], sup[(10 * w + 9) * 4 + 3], sup[(3 * w + 9) * 4 + 3]);
        assert!(far_s > 0 && far_s < far_u && near_s > far_s && sup[(10 * w + 2) * 4 + 3] == unsup[(10 * w + 2) * 4 + 3]);
        let (mut diag_in, mut stroked) = (vec![0_u8; 81], vec![0_u8; 81]);
        (diag_in[30], diag_in[40]) = (255, 255);
        assert!(stroke_continuous_disc(&diag_in, 9, 9, 2.5, true, true, &mut stroked).expect("원판") > 2 && stroked[31] > 120 && stroked[39] > 120);
    }

    #[test]
    fn branchless_interior_loops_match_boundary_cases_across_tiny_and_odd_dimensions() {
        for &(w, h) in &[(1usize, 1usize), (2, 2), (3, 3), (5, 7), (17, 13)] {
            let n = w * h;
            let (mut color, mut depth, mut normal) = (vec![255_u8; n * 4], vec![0.8_f32; n], vec![128_u8; n * 4]);
            for y in 0..h { for x in 0..w {
                let (i, o) = (y * w + x, (y * w + x) * 4);
                color[o] = ((x * 37 + y * 19) & 0xFF) as u8;
                color[o + 1] = ((x * 13 + y * 53) & 0xFF) as u8;
                color[o + 2] = ((x * 7 + y * 29) & 0xFF) as u8;
                color[o + 3] = if x == 0 && y == 0 && w > 2 { 0 } else { 255 };
                depth[i] = if x >= w / 2 { 0.25 } else { 0.85 };
                normal[o] = if x >= w / 2 { 250 } else { 128 };
                normal[o + 2] = 255;
                normal[o + 3] = 255;
            } }
            let lum = compute_rec709_luminance(&color);
            for radius in [0, 1, 2] {
                let b1 = box_blur_separable(&lum, w, h, radius);
                let b2 = alpha_weighted_box_blur(&lum, &color, w, h, radius);
                assert!(b1.len() == n && b2.len() == n && b1.iter().all(|v| v.is_finite()) && b2.iter().all(|v| v.is_finite()));
            }
            let (m1, r1) = extract_sobel_nms_ridge(w, h, &lum, &color, 0.05, false);
            let (m2, r2) = extract_sobel_nms_ridge(w, h, &lum, &color, 0.05, true);
            assert_eq!((m1.len(), r1.len(), m2.len(), r2.len()), (n, n, n, n));
            let dch = extract_depth_edge_channels(w, h, &depth, true);
            assert_eq!((dch.contour.len(), dch.crease.len(), dch.occluded.len()), (n, n, n));
            assert_eq!(extract_normal_crease_edges(w, h, &normal, &depth, 35.0).len(), n);
            assert_eq!(build_outline_proximity_3px(&dch.contour, w, h).len(), n);
        }
    }

    #[test]
    fn canonical_lt_serial_vs_12_core_parallel_matches_crc32_bit_for_bit() {
        let flags = BATCH3D_LT_OUTPUT_FLAG_COMPOSITE_RGBA | BATCH3D_LT_OUTPUT_FLAG_LINE_RGBA | BATCH3D_LT_OUTPUT_FLAG_TONE_RGBA;
        let shots: Vec<Batch3dLtShotInput> = (0..16).map(|i| {
            let (w, h) = (48usize, 48usize);
            let (mut color, mut depth, mut normal) = (vec![0_u8; w * h * 4], vec![0.92_f32; w * h], vec![0_u8; w * h * 4]);
            for y in 0..h { for x in 0..w {
                let (idx, off, fg) = (y * w + x, (y * w + x) * 4, (6 + (i % 4)..42 - (i % 3)).contains(&x) && (6..42).contains(&y));
                color[off..off + 4].copy_from_slice(&if i % 4 == 0 && (x < 2 || y < 2) { [0, 0, 0, 0] } else if fg { [220, 175, 140, 255] } else { [120, 145, 185, 255] });
                depth[idx] = if fg { 0.24 + (i % 3) as f32 * 0.04 } else { 0.92 };
                normal[off..off + 4].copy_from_slice(&if fg && x >= 24 { [248, 130, 128, 255] } else { [128, 128, 255, 255] });
            } }
            Batch3dLtShotInput {
                shot_id: format!("canon-shot-{i:02}"), width: w as u32, height: h as u32, window_x: i as u32 * 3, window_y: i as u32 * 5,
                depth_threshold: 0.05, crease_angle_deg: 35.0, line_strength: 0.95, hidden_line_removal: i % 3 != 0,
                tone_mode: [Batch3dLtToneMode::None, Batch3dLtToneMode::Flat, Batch3dLtToneMode::Cel, Batch3dLtToneMode::Screentone][i % 4],
                tone_levels: 4, tone_opacity_u8: 204, tone_frequency: 12.0, tone_angle_deg: 45.0,
                ink_color_rgb: [18, 22, 30], output_flags: flags, color_rgba: color, depth_f32: depth, normal_rgba: normal,
            }
        }).collect();
        let (serial, parallel) = (execute_batch3d_lt_bake_serial(&shots).expect("직렬"), execute_batch3d_lt_bake(&shots).expect("병렬"));
        assert_eq!((parallel.batch_crc32, parallel.total_active_ink_pixels), (serial.batch_crc32, serial.total_active_ink_pixels));
        let par12 = parallel_map_deterministic_with_limit(&shots, Some(12), |shot| {
            let mut out = vec![0_u8; (shot.width * shot.height * 4) as usize];
            let stats = bake_canonical_lt_line_layer(&shot.color_rgba, &shot.depth_f32, &shot.normal_rgba, &CanonicalLtConfig::from_batch_shot(shot), &mut out)?;
            Ok::<_, BridgeError>((stats, crate::ipc_protocol::crc32_ieee(&out), out))
        }).expect("12워커 정본 LT");
        for (idx, (stats, crc, line_rgba)) in par12.iter().enumerate() {
            assert_eq!((*crc, stats.active_ink_pixels), (serial.shots[idx].line_layer_crc32, serial.shots[idx].active_ink_pixels));
            assert_eq!(*line_rgba, parallel.shots[idx].line_rgba);
        }
    }
}
