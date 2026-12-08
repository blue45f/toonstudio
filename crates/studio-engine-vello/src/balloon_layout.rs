//! 웹툰 말풍선 배치(Batch) 레이아웃 · 가로/세로 타이포그래피 세이프존 계산 ·
//! 외곽 꼬리 앵커 투영 · SVG 안전 검증 및 결정적 스냅샷 해시 모듈.

use std::collections::HashSet;
use std::fmt::Write as _;

use serde::{Deserialize, Serialize};

use crate::render::RenderError;
use crate::text::shape_text;
use crate::text_vertical::shape_text_vertical;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BalloonShapeKind {
    #[default]
    Ellipse,
    Rectangle,
    Thought,
    Shout,
    SelfTalk,
    Squircle,
    Caption,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BalloonWritingMode {
    #[default]
    Horizontal,
    Vertical,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BalloonLayoutItemInput {
    pub id: String,
    #[serde(default)]
    pub shape: BalloonShapeKind,
    #[serde(default = "default_emotion")]
    pub emotion: String,
    #[serde(default)]
    pub writing_mode: BalloonWritingMode,
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    #[serde(default = "default_font_size")]
    pub font_size: f32,
    #[serde(default = "default_min_font_size")]
    pub min_font_size: f32,
    #[serde(default = "default_max_font_size")]
    pub max_font_size: f32,
    #[serde(default = "default_padding")]
    pub padding_px: f32,
    #[serde(default = "default_tail_thickness")]
    pub tail_thickness: f32,
    #[serde(default)]
    pub tail_target: Option<[f32; 2]>,
    #[serde(default = "default_spike_depth")]
    pub spike_depth_px: f32,
    #[serde(default = "default_squircle_exp")]
    pub squircle_exponent: f32,
    #[serde(default = "default_num_points")]
    pub num_points: u32,
}

fn default_emotion() -> String {
    "general".to_string()
}
fn default_font_size() -> f32 {
    18.0
}
fn default_min_font_size() -> f32 {
    10.0
}
fn default_max_font_size() -> f32 {
    48.0
}
fn default_padding() -> f32 {
    14.0
}
fn default_tail_thickness() -> f32 {
    30.0
}
fn default_spike_depth() -> f32 {
    16.0
}
fn default_squircle_exp() -> f32 {
    4.0
}
fn default_num_points() -> u32 {
    24
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BalloonSafeZone {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub inset_x: f32,
    pub inset_y: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BalloonTailAnchor {
    pub contour_anchor: [f32; 2],
    pub base_left: [f32; 2],
    pub base_right: [f32; 2],
    pub tip: [f32; 2],
    pub svg_path_d: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BalloonLineBox {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BalloonLayoutItemResult {
    pub id: String,
    pub shape: BalloonShapeKind,
    pub writing_mode: BalloonWritingMode,
    pub safe_zone: BalloonSafeZone,
    pub fitted_font_size: f32,
    pub line_count: usize,
    pub column_count: usize,
    pub glyph_count: usize,
    pub measured_width: f32,
    pub measured_height: f32,
    pub overflowed: bool,
    pub lines: Vec<BalloonLineBox>,
    pub tail_anchor: Option<BalloonTailAnchor>,
    pub body_svg_path_d: String,
    pub item_snapshot_hash_hex: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchProfileMetrics {
    pub total_items: usize,
    pub horizontal_count: usize,
    pub vertical_count: usize,
    pub overflowed_count: usize,
    pub total_lines: usize,
    pub total_glyphs: usize,
    pub elapsed_us: u64,
    pub used_font_shaper: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchBalloonLayoutResult {
    pub items: Vec<BalloonLayoutItemResult>,
    pub profile: BatchProfileMetrics,
    pub batch_snapshot_hash_hex: String,
}

pub use crate::svg_safety::{verify_svg_safety, SvgSafetyAuditReport};

pub fn fnv1a_64_hex(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

pub fn compute_balloon_safe_zone(input: &BalloonLayoutItemInput) -> BalloonSafeZone {
    let w = input.width.max(32.0);
    let h = input.height.max(32.0);
    let pad = input.padding_px.clamp(4.0, 48.0);

    let (ratio_x, ratio_y, extra_inset) = match input.shape {
        BalloonShapeKind::Rectangle | BalloonShapeKind::Caption => (1.0, 1.0, 0.0),
        BalloonShapeKind::Ellipse => (0.76, 0.72, 0.0),
        BalloonShapeKind::Squircle => {
            let n = input.squircle_exponent.clamp(2.0, 10.0);
            let fill = 0.76 + 0.14 * ((n - 2.0) / 8.0);
            (fill, fill, 0.0)
        }
        BalloonShapeKind::Thought => (0.70, 0.66, h.min(w) * 0.06),
        BalloonShapeKind::SelfTalk => (0.68, 0.66, input.spike_depth_px.clamp(0.0, 32.0) * 0.5),
        BalloonShapeKind::Shout => (0.64, 0.60, input.spike_depth_px.clamp(4.0, 48.0) * 0.75),
    };

    let mut inset_x = ((w * (1.0 - ratio_x)) * 0.5 + pad + extra_inset).min(w * 0.38);
    let mut inset_y = ((h * (1.0 - ratio_y)) * 0.5 + pad + extra_inset).min(h * 0.38);
    inset_x = inset_x.max(4.0);
    inset_y = inset_y.max(4.0);

    BalloonSafeZone {
        x: input.x + inset_x,
        y: input.y + inset_y,
        width: (w - inset_x * 2.0).max(16.0),
        height: (h - inset_y * 2.0).max(16.0),
        inset_x,
        inset_y,
    }
}

/// 말풍선 중심에서 `tail_target` 방향 광선이 외곽 윤곽과 만나는 앵커와 꼬리 삼각 경로를 계산한다.
pub fn compute_balloon_tail_anchor(
    input: &BalloonLayoutItemInput,
    tip: [f32; 2],
) -> BalloonTailAnchor {
    let w = input.width.max(32.0);
    let h = input.height.max(32.0);
    let rx = w * 0.5;
    let ry = h * 0.5;
    let cx = input.x + rx;
    let cy = input.y + ry;

    let mut dx = tip[0] - cx;
    let mut dy = tip[1] - cy;
    let dist = (dx * dx + dy * dy).sqrt();
    if !dist.is_finite() || dist < 1e-4 {
        dx = 0.0;
        dy = 1.0;
    } else {
        dx /= dist;
        dy /= dist;
    }

    let (anchor_x, anchor_y) = match input.shape {
        BalloonShapeKind::Rectangle | BalloonShapeKind::Caption => {
            let tx = if dx.abs() > 1e-5 {
                rx / dx.abs()
            } else {
                f32::INFINITY
            };
            let ty = if dy.abs() > 1e-5 {
                ry / dy.abs()
            } else {
                f32::INFINITY
            };
            let t = tx.min(ty);
            (cx + dx * t, cy + dy * t)
        }
        BalloonShapeKind::Squircle => {
            let n = input.squircle_exponent.clamp(2.0, 10.0);
            let norm = ((dx.abs() / rx.max(1.0)).powf(n) + (dy.abs() / ry.max(1.0)).powf(n))
                .powf(1.0 / n)
                .max(1e-5);
            let t = 1.0 / norm;
            (cx + dx * t, cy + dy * t)
        }
        BalloonShapeKind::Shout => {
            let inset = input.spike_depth_px.clamp(4.0, 48.0) * 0.45;
            let eff_rx = (rx - inset).max(12.0);
            let eff_ry = (ry - inset).max(12.0);
            let theta = dy.atan2(dx);
            (cx + eff_rx * theta.cos(), cy + eff_ry * theta.sin())
        }
        BalloonShapeKind::Ellipse | BalloonShapeKind::Thought | BalloonShapeKind::SelfTalk => {
            let scale = 1.0 / ((dx / rx).powi(2) + (dy / ry).powi(2)).sqrt();
            (cx + dx * scale, cy + dy * scale)
        }
    };

    // 외곽선 법선에 수직인 접선 방향으로 tailThickness(10..100)에 비례하는 꼬리 밑변 계산
    let thickness = input.tail_thickness.clamp(10.0, 100.0);
    let half_base = (thickness * 0.28).min(w.min(h) * 0.22);
    let tx_vec = -dy;
    let ty_vec = dx;
    // 꼬리 밑변이 외곽선 안쪽으로 살짝 맞물려 틈새가 생기지 않게 안쪽으로 2px 보정
    let root_x = anchor_x - dx * 2.0;
    let root_y = anchor_y - dy * 2.0;

    let base_left = [root_x + tx_vec * half_base, root_y + ty_vec * half_base];
    let base_right = [root_x - tx_vec * half_base, root_y - ty_vec * half_base];
    let svg_path_d = format!(
        "M {:.1} {:.1} L {:.1} {:.1} L {:.1} {:.1} Z",
        base_left[0], base_left[1], tip[0], tip[1], base_right[0], base_right[1]
    );

    BalloonTailAnchor {
        contour_anchor: [anchor_x, anchor_y],
        base_left,
        base_right,
        tip,
        svg_path_d,
    }
}

pub fn build_balloon_body_svg_path(input: &BalloonLayoutItemInput) -> String {
    let w = input.width.max(32.0);
    let h = input.height.max(32.0);
    let rx = w * 0.5;
    let ry = h * 0.5;
    let cx = input.x + rx;
    let cy = input.y + ry;

    match input.shape {
        BalloonShapeKind::Rectangle | BalloonShapeKind::Caption => {
            let r = 8.0f32.min(rx * 0.4).min(ry * 0.4);
            format!(
                "M {:.1} {:.1} H {:.1} Q {:.1} {:.1} {:.1} {:.1} V {:.1} Q {:.1} {:.1} {:.1} {:.1} H {:.1} Q {:.1} {:.1} {:.1} {:.1} V {:.1} Q {:.1} {:.1} {:.1} {:.1} Z",
                input.x + r, input.y,
                input.x + w - r,
                input.x + w, input.y, input.x + w, input.y + r,
                input.y + h - r,
                input.x + w, input.y + h, input.x + w - r, input.y + h,
                input.x + r,
                input.x, input.y + h, input.x, input.y + h - r,
                input.y + r,
                input.x, input.y, input.x + r, input.y
            )
        }
        BalloonShapeKind::Squircle => {
            let n = input.squircle_exponent.clamp(2.0, 10.0);
            let steps = 40usize;
            let mut out = String::with_capacity(steps * 16);
            for i in 0..steps {
                let theta = (i as f32 / steps as f32) * core::f32::consts::TAU;
                let ct = theta.cos();
                let st = theta.sin();
                let px = cx + rx * ct.signum() * ct.abs().powf(2.0 / n);
                let py = cy + ry * st.signum() * st.abs().powf(2.0 / n);
                let cmd = if i == 0 { 'M' } else { 'L' };
                let _ = write!(out, "{cmd} {px:.1} {py:.1} ");
            }
            out.push('Z');
            out
        }
        BalloonShapeKind::Shout => {
            let count = input.num_points.clamp(8, 60) as usize;
            let inset = input.spike_depth_px.clamp(4.0, 48.0);
            let inner_rx = (rx - inset).max(rx * 0.45);
            let inner_ry = (ry - inset).max(ry * 0.45);
            let mut out = String::with_capacity(count * 24);
            for i in 0..(count * 2) {
                let theta = (i as f32 / (count * 2) as f32) * core::f32::consts::TAU;
                let (rad_x, rad_y) = if i % 2 == 0 {
                    (rx, ry)
                } else {
                    (inner_rx, inner_ry)
                };
                let px = cx + rad_x * theta.cos();
                let py = cy + rad_y * theta.sin();
                let cmd = if i == 0 { 'M' } else { 'L' };
                let _ = write!(out, "{cmd} {px:.1} {py:.1} ");
            }
            out.push('Z');
            out
        }
        BalloonShapeKind::Thought => {
            let lobes = input.num_points.clamp(8, 28) as usize;
            let base_rx = rx * 0.84;
            let base_ry = ry * 0.84;
            let ctrl_rx = rx * 1.03;
            let ctrl_ry = ry * 1.03;
            let mut out = String::with_capacity(lobes * 32);
            for i in 0..lobes {
                let a1 = (i as f32 / lobes as f32) * core::f32::consts::TAU;
                let a2 = ((i + 1) as f32 / lobes as f32) * core::f32::consts::TAU;
                let a_mid = (a1 + a2) * 0.5;
                let x1 = cx + base_rx * a1.cos();
                let y1 = cy + base_ry * a1.sin();
                let ctrl_x = cx + ctrl_rx * a_mid.cos();
                let ctrl_y = cy + ctrl_ry * a_mid.sin();
                let x2 = cx + base_rx * a2.cos();
                let y2 = cy + base_ry * a2.sin();
                if i == 0 {
                    let _ = write!(out, "M {x1:.1} {y1:.1} ");
                }
                let _ = write!(out, "Q {ctrl_x:.1} {ctrl_y:.1} {x2:.1} {y2:.1} ");
            }
            out.push('Z');
            out
        }
        BalloonShapeKind::Ellipse | BalloonShapeKind::SelfTalk => {
            format!(
                "M {:.1} {:.1} A {rx:.1} {ry:.1} 0 1 0 {:.1} {:.1} A {rx:.1} {ry:.1} 0 1 0 {:.1} {:.1} Z",
                cx - rx, cy, cx + rx, cy, cx - rx, cy
            )
        }
    }
}

fn char_advance_px(ch: char, font_size: f32) -> f32 {
    if ch == ' ' || ch == '\t' {
        font_size * 0.34
    } else if ch.is_ascii_alphanumeric() {
        font_size * 0.58
    } else if ch.is_ascii() {
        font_size * 0.48
    } else {
        // 한글·한자·가나 전각 기준선
        font_size * 0.96
    }
}

fn fallback_wrap_horizontal(
    text: &str,
    safe_zone: &BalloonSafeZone,
    font_size: f32,
) -> (Vec<BalloonLineBox>, f32, f32, bool) {
    let line_height = (font_size * 1.32).max(1.0);
    let max_width = safe_zone.width.max(12.0);
    let mut raw_lines: Vec<(String, f32)> = Vec::new();

    for paragraph in text.split('\n') {
        if paragraph.is_empty() {
            raw_lines.push((String::new(), 0.0));
            continue;
        }
        let mut current = String::new();
        let mut current_w = 0.0f32;
        for ch in paragraph.chars() {
            let cw = char_advance_px(ch, font_size);
            if !current.is_empty() && current_w + cw > max_width {
                raw_lines.push((current.trim_end().to_string(), current_w));
                current = String::new();
                current_w = 0.0;
                if ch == ' ' {
                    continue;
                }
            }
            current.push(ch);
            current_w += cw;
        }
        if !current.is_empty() || raw_lines.is_empty() {
            raw_lines.push((current.trim_end().to_string(), current_w));
        }
    }

    let total_h = raw_lines.len() as f32 * line_height;
    let measured_w = raw_lines.iter().map(|(_, w)| *w).fold(0.0f32, f32::max);
    let start_y = safe_zone.y + ((safe_zone.height - total_h).max(0.0)) * 0.5;
    let boxes = raw_lines
        .into_iter()
        .enumerate()
        .map(|(idx, (line_text, lw))| BalloonLineBox {
            text: line_text,
            x: safe_zone.x + ((safe_zone.width - lw).max(0.0)) * 0.5,
            y: start_y + idx as f32 * line_height,
            width: lw,
            height: line_height,
        })
        .collect();
    let overflowed = total_h > safe_zone.height + 0.5 || measured_w > safe_zone.width + 0.5;
    (boxes, measured_w, total_h, overflowed)
}

fn fallback_wrap_vertical(
    text: &str,
    safe_zone: &BalloonSafeZone,
    font_size: f32,
) -> (Vec<BalloonLineBox>, usize, f32, f32, bool) {
    let cell_h = (font_size * 1.08).max(1.0);
    let col_w = (font_size * 1.35).max(1.0);
    let max_rows = ((safe_zone.height / cell_h).floor() as usize).max(1);
    let mut columns: Vec<String> = Vec::new();

    for paragraph in text.split('\n') {
        let mut col = String::new();
        let mut rows = 0usize;
        for ch in paragraph.chars() {
            if rows >= max_rows {
                columns.push(col);
                col = String::new();
                rows = 0;
            }
            col.push(ch);
            rows += 1;
        }
        columns.push(col);
    }

    let col_count = columns.len().max(1);
    let total_w = col_count as f32 * col_w;
    let max_col_chars = columns.iter().map(|c| c.chars().count()).max().unwrap_or(0);
    let measured_h = max_col_chars as f32 * cell_h;
    // 세로쓰기는 우측 칼럼에서 좌측으로 진행
    let right_edge = safe_zone.x + safe_zone.width - ((safe_zone.width - total_w).max(0.0)) * 0.5;
    let boxes = columns
        .into_iter()
        .enumerate()
        .map(|(col_idx, col_text)| {
            let h = col_text.chars().count() as f32 * cell_h;
            BalloonLineBox {
                text: col_text,
                x: right_edge - (col_idx as f32 + 1.0) * col_w,
                y: safe_zone.y,
                width: col_w,
                height: h,
            }
        })
        .collect();
    let overflowed = total_w > safe_zone.width + 0.5 || measured_h > safe_zone.height + 0.5;
    (boxes, col_count, total_w, measured_h, overflowed)
}

fn layout_single_balloon(
    input: &BalloonLayoutItemInput,
    font_bytes: Option<&[u8]>,
) -> Result<(BalloonLayoutItemResult, bool), RenderError> {
    let safe_zone = compute_balloon_safe_zone(input);
    let min_fs = input.min_font_size.clamp(6.0, 48.0);
    let max_fs = input.max_font_size.clamp(min_fs, 96.0);
    let initial_fs = input.font_size.clamp(min_fs, max_fs);

    let mut fitted_fs = initial_fs;
    let lines;
    let mut line_count;
    let mut column_count;
    let mut glyph_count = input.text.chars().filter(|c| !c.is_whitespace()).count();
    let mut measured_w;
    let mut measured_h;
    let mut overflowed;
    let mut used_font_shaper = false;

    if let Some(font) =
        font_bytes.filter(|bytes| !bytes.is_empty() && !input.text.trim().is_empty())
    {
        used_font_shaper = true;
        loop {
            match input.writing_mode {
                BalloonWritingMode::Horizontal => {
                    let shaped = shape_text(&input.text, font, fitted_fs, safe_zone.width)?;
                    measured_w = shaped.width;
                    measured_h = shaped.height;
                    line_count = shaped.line_count.max(1);
                    column_count = 1;
                    glyph_count = shaped.glyphs.len();
                    overflowed = shaped.height > safe_zone.height + 0.5
                        || shaped.width > safe_zone.width + 0.5;
                }
                BalloonWritingMode::Vertical => {
                    let shaped =
                        shape_text_vertical(&input.text, font, fitted_fs, safe_zone.height)?;
                    measured_w = shaped.width;
                    measured_h = shaped.height;
                    column_count = shaped.column_count.max(1);
                    line_count = column_count;
                    glyph_count = shaped.glyphs.len();
                    overflowed = shaped.width > safe_zone.width + 0.5
                        || shaped.height > safe_zone.height + 0.5;
                }
            }
            if !overflowed || fitted_fs <= min_fs + 0.25 {
                break;
            }
            fitted_fs = (fitted_fs - 1.5).max(min_fs);
        }
        // 실측 바운딩 기반 시각 라인/칼럼 박스 생성
        if input.writing_mode == BalloonWritingMode::Horizontal {
            let (fallback_lines, _, _, _) =
                fallback_wrap_horizontal(&input.text, &safe_zone, fitted_fs);
            lines = fallback_lines;
        } else {
            let (fallback_cols, _, _, _, _) =
                fallback_wrap_vertical(&input.text, &safe_zone, fitted_fs);
            lines = fallback_cols;
        }
    } else {
        loop {
            let next_lines = match input.writing_mode {
                BalloonWritingMode::Horizontal => {
                    let (b, mw, mh, ov) =
                        fallback_wrap_horizontal(&input.text, &safe_zone, fitted_fs);
                    line_count = b.len().max(1);
                    column_count = 1;
                    measured_w = mw;
                    measured_h = mh;
                    overflowed = ov;
                    b
                }
                BalloonWritingMode::Vertical => {
                    let (b, cols, mw, mh, ov) =
                        fallback_wrap_vertical(&input.text, &safe_zone, fitted_fs);
                    column_count = cols;
                    line_count = cols;
                    measured_w = mw;
                    measured_h = mh;
                    overflowed = ov;
                    b
                }
            };
            if !overflowed || fitted_fs <= min_fs + 0.25 {
                lines = next_lines;
                break;
            }
            fitted_fs = (fitted_fs - 1.0).max(min_fs);
        }
    }

    let body_svg_path_d = build_balloon_body_svg_path(input);
    let tail_anchor = input
        .tail_target
        .map(|tip| compute_balloon_tail_anchor(input, tip));

    let item_digest_input = serde_json::to_string(&(
        input,
        &safe_zone,
        fitted_fs,
        &lines,
        measured_w,
        measured_h,
        overflowed,
        &tail_anchor,
        &body_svg_path_d,
    ))
    .map_err(|error| RenderError::InvalidScene(format!("balloon snapshot: {error}")))?;
    let item_snapshot_hash_hex = fnv1a_64_hex(item_digest_input.as_bytes());

    Ok((
        BalloonLayoutItemResult {
            id: input.id.clone(),
            shape: input.shape,
            writing_mode: input.writing_mode,
            safe_zone,
            fitted_font_size: fitted_fs,
            line_count,
            column_count,
            glyph_count,
            measured_width: measured_w,
            measured_height: measured_h,
            overflowed,
            lines,
            tail_anchor,
            body_svg_path_d,
            item_snapshot_hash_hex,
        },
        used_font_shaper,
    ))
}

fn validate_balloon_inputs(inputs: &[BalloonLayoutItemInput]) -> Result<(), RenderError> {
    if inputs.len() > 1024 {
        return Err(RenderError::InvalidScene(
            "balloon batch exceeds 1024 items".into(),
        ));
    }
    let mut ids = HashSet::new();
    for item in inputs {
        let numbers = [
            item.x,
            item.y,
            item.width,
            item.height,
            item.font_size,
            item.min_font_size,
            item.max_font_size,
            item.padding_px,
            item.tail_thickness,
            item.spike_depth_px,
            item.squircle_exponent,
        ];
        if item.id.trim().is_empty()
            || !ids.insert(item.id.as_str())
            || item.text.chars().count() > 8192
            || numbers.iter().any(|value| !value.is_finite())
            || item.width <= 0.0
            || item.height <= 0.0
            || item.width > 65536.0
            || item.height > 65536.0
            || item.x.abs() > 10_000_000.0
            || item.y.abs() > 10_000_000.0
            || item.tail_target.is_some_and(|tip| {
                tip.iter()
                    .any(|value| !value.is_finite() || value.abs() > 10_000_000.0)
            })
        {
            return Err(RenderError::InvalidScene(
                "invalid balloon id, text, or geometry".into(),
            ));
        }
    }
    Ok(())
}

/// 여러 말풍선을 한 번의 배치 호출로 레이아웃·자동 줄바꿈·외곽 꼬리 투영·스냅샷 해시 계산까지 수행한다.
pub fn layout_balloon_batch(
    inputs: &[BalloonLayoutItemInput],
    font_bytes: Option<&[u8]>,
) -> Result<BatchBalloonLayoutResult, RenderError> {
    validate_balloon_inputs(inputs)?;
    #[cfg(not(target_arch = "wasm32"))]
    let started = std::time::Instant::now();

    let mut items = Vec::with_capacity(inputs.len());
    let mut horizontal_count = 0usize;
    let mut vertical_count = 0usize;
    let mut overflowed_count = 0usize;
    let mut total_lines = 0usize;
    let mut total_glyphs = 0usize;
    let mut used_font_shaper = false;
    let mut batch_digest_buf = String::with_capacity(inputs.len() * 24);

    for item in inputs {
        let (res, shaper_used) = layout_single_balloon(item, font_bytes)?;
        used_font_shaper |= shaper_used;
        match res.writing_mode {
            BalloonWritingMode::Horizontal => horizontal_count += 1,
            BalloonWritingMode::Vertical => vertical_count += 1,
        }
        if res.overflowed {
            overflowed_count += 1;
        }
        total_lines += res.line_count;
        total_glyphs += res.glyph_count;
        let _ = write!(batch_digest_buf, "{}|", res.item_snapshot_hash_hex);
        items.push(res);
    }

    #[cfg(not(target_arch = "wasm32"))]
    let elapsed_us = started.elapsed().as_micros() as u64;
    #[cfg(target_arch = "wasm32")]
    let elapsed_us = 0u64;

    let batch_snapshot_hash_hex = fnv1a_64_hex(batch_digest_buf.as_bytes());
    let profile = BatchProfileMetrics {
        total_items: items.len(),
        horizontal_count,
        vertical_count,
        overflowed_count,
        total_lines,
        total_glyphs,
        elapsed_us,
        used_font_shaper,
    };

    Ok(BatchBalloonLayoutResult {
        items,
        profile,
        batch_snapshot_hash_hex,
    })
}
