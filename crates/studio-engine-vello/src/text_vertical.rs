//! Vertical writing (縦書き / 세로쓰기) extension of the Parley text lane —
//! ToonStudio V12 gate matrix Text row, webtoon CJK vertical dialogue and
//! sound-effect workload.
//!
//! Parley 0.11 has no native vertical writing mode, so this module does the
//! industry-standard manual vertical composition on top of the horizontal
//! shaping lane (`crate::text::shape_text`):
//!
//! - Upright CJK characters are shaped one cell at a time and stacked top to
//!   bottom. The cell advance comes from real font vertical metrics
//!   (`vhea`/`vmtx`) when the font carries them; otherwise a deterministic
//!   1em (`font_size`) fallback is used and reported through `warnings`.
//! - Contiguous Latin/digit/other-rotating runs are shaped horizontally as
//!   one run and rotated 90° clockwise, with the rotation baked into the
//!   PathIR coordinates (renderer-neutral — no transform node needed).
//! - Upright characters are shaped through HarfRust with
//!   `Direction::TopToBottom` and OpenType `vert`/`vrt2` enabled. The selected
//!   glyph id is outlined through Skrifa. This module never hand-codes Unicode
//!   presentation-form substitutions. Fonts without an alternate use an
//!   explicit geometric rotate/offset/center fallback with a warning.
//! - Columns wrap when `max_height_px` is exceeded and progress right→left,
//!   matching CJK vertical composition. `\n` forces a column break.
//! - Tate-chu-yoko (縦中横, horizontal-in-vertical) composes one-to-four ASCII
//!   digits horizontally inside one vertical cell. Their outlines are scaled
//!   uniformly to the cell's measured ink bounds and never rotated.
//!
//! No silent loss: characters the supplied font cannot map are still shaped
//! (parley .notdef / fallback lane) and reported through `warnings`.

use std::collections::BTreeSet;

use harfrust::{shape, Buffer, Direction, Feature, Font, Language, ShapeOptions, ShaperFont};
use skrifa::raw::TableProvider;
use skrifa::{FontRef, MetadataProvider, Tag};
use wasm_bindgen::prelude::*;

use crate::render::RenderError;
use crate::text::{outline_glyph, ShapedGlyph, ShapedText, TextShaper};

/// Effectively unbounded line width for the per-segment horizontal shaping
/// passes — every segment must stay a single parley line.
const UNBOUNDED_WIDTH: f32 = 1_000_000.0;

/// Maximum ASCII digit-run length composed as one tate-chu-yoko cell.
const TATE_CHU_YOKO_MAX_DIGITS: usize = 4;

/// One glyph placed in vertical composition. Coordinates are absolute scene
/// space (y-down); rotation for sideways runs is already baked into both the
/// origin and the PathIR verbs.
pub struct VerticalGlyph {
    pub glyph_id: u32,
    pub x: f32,
    pub y: f32,
    pub column: usize,
    pub rotated: bool,
    pub tate_chu_yoko: bool,
    /// True only when `vert`/`vrt2` changed the shaped glyph id relative to
    /// the same character shaped with the default horizontal feature set.
    pub vertical_alternate: bool,
    /// Explicit geometric fallback used when a punctuation alternate was not
    /// supplied by the font. Expected Latin rotation is not a fallback.
    pub vertical_fallback: Option<VerticalFallback>,
    pub verbs: Vec<serde_json::Value>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum VerticalFallback {
    Rotate,
    Offset,
    UprightCenter,
}

impl VerticalFallback {
    fn as_str(self) -> &'static str {
        match self {
            Self::Rotate => "rotate",
            Self::Offset => "offset",
            Self::UprightCenter => "upright-center",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum VerticalFeatureStrategy {
    OpenTypeVertVrt2,
    Mixed,
    GeometricFallback,
    NotApplicable,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum VerticalFeatureApplication {
    Applied,
    AvailableNoSubstitution,
    AbsentInFont,
}

impl VerticalFeatureApplication {
    fn as_str(self) -> &'static str {
        match self {
            Self::Applied => "applied",
            Self::AvailableNoSubstitution => "available-no-substitution",
            Self::AbsentInFont => "absent-in-font",
        }
    }
}

/// Shapes a single upright source character with a real top-to-bottom
/// HarfRust buffer. The function returns selected glyph ids only; Skrifa owns
/// outline extraction so all renderer paths continue to consume canonical
/// PathIR. `vert` and `vrt2` are explicit as well as direction-implied, making
/// the intended feature set reviewable and deterministic.
fn shape_top_to_bottom_glyph_ids(
    text: &str,
    shaper: &ShaperFont<'_, '_>,
    font_size: f32,
) -> Result<Vec<u32>, RenderError> {
    let mut buffer = Buffer::new();
    buffer.push_str(text);
    shape_vertical_buffer(shaper, &mut buffer, font_size)
}

fn shape_vertical_buffer(
    shaper: &ShaperFont<'_, '_>,
    buffer: &mut Buffer,
    font_size: f32,
) -> Result<Vec<u32>, RenderError> {
    buffer.guess_segment_properties();
    buffer.set_direction(Direction::TopToBottom);
    buffer.set_language(Language::new("ja"));
    let features = [
        Feature::new(harfrust::Tag::new(b"vert"), 1, ..),
        Feature::new(harfrust::Tag::new(b"vrt2"), 1, ..),
    ];
    shape(
        shaper,
        buffer,
        ShapeOptions::new()
            .features(&features)
            .point_size(Some(font_size)),
    )
    .map_err(|error| RenderError::InvalidScene(format!("harfrust shape: {error}")))?;
    // shape()의 Ok는 버퍼 할당과 셰이핑 작업 한도 검사를 대신하지 않는다.
    // 실패한 버퍼의 불완전한 결과를 정상 글리프로 내보내지 않는다.
    if !buffer.allocation_successful() {
        return Err(RenderError::InvalidScene(
            "harfrust shape: buffer allocation or shaping limit exceeded".into(),
        ));
    }
    Ok(buffer
        .glyph_infos()
        .iter()
        .map(|info| info.glyph_id)
        .collect())
}

fn shaped_text_for_glyph_ids(
    glyph_ids: &[u32],
    font_bytes: &[u8],
    font_size: f32,
) -> Result<ShapedText, RenderError> {
    let mut glyphs = Vec::with_capacity(glyph_ids.len());
    for &glyph_id in glyph_ids {
        glyphs.push(ShapedGlyph {
            glyph_id,
            x: 0.0,
            y: 0.0,
            verbs: outline_glyph(font_bytes, glyph_id, font_size, 0.0, 0.0)?,
        });
    }
    Ok(ShapedText {
        width: font_size,
        height: font_size,
        full_width: font_size,
        line_count: 1,
        glyphs,
    })
}

impl VerticalFeatureStrategy {
    fn as_str(self) -> &'static str {
        match self {
            Self::OpenTypeVertVrt2 => "opentype-vert-vrt2",
            Self::Mixed => "mixed",
            Self::GeometricFallback => "geometric-fallback",
            Self::NotApplicable => "not-applicable",
        }
    }
}

pub struct VerticalFeatureEvidence {
    pub font_has_vert: bool,
    pub font_has_vrt2: bool,
    pub application: VerticalFeatureApplication,
    pub applied_glyphs: usize,
    pub geometric_fallback_glyphs: usize,
    pub strategy: VerticalFeatureStrategy,
}

fn vertical_feature_presence(font_ref: &FontRef<'_>) -> (bool, bool) {
    let Ok(gsub) = font_ref.gsub() else {
        return (false, false);
    };
    let Ok(features) = gsub.feature_list() else {
        return (false, false);
    };
    let mut has_vert = false;
    let mut has_vrt2 = false;
    for record in features.feature_records() {
        match record.feature_tag() {
            tag if tag == Tag::new(b"vert") => has_vert = true,
            tag if tag == Tag::new(b"vrt2") => has_vrt2 = true,
            _ => {}
        }
    }
    (has_vert, has_vrt2)
}

/// One vertical column (line). `index` 0 is the rightmost column; `x` is the
/// final left edge, `height` the used vertical extent.
pub struct VerticalColumn {
    pub index: usize,
    pub x: f32,
    pub height: f32,
}

/// Where the per-cell vertical advance came from.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum VerticalMetricsSource {
    /// Real `vhea`/`vmtx` tables in the supplied font.
    Vmtx,
    /// Font has no vertical metrics — deterministic 1em (`font_size`)
    /// advance per upright cell (also surfaced in `warnings`).
    Fallback1Em,
}

impl VerticalMetricsSource {
    fn as_str(self) -> &'static str {
        match self {
            Self::Vmtx => "vmtx",
            Self::Fallback1Em => "fallback-1em",
        }
    }
}

pub struct VerticalShapedText {
    pub width: f32,
    pub height: f32,
    pub column_count: usize,
    pub column_advance: f32,
    pub metrics_source: VerticalMetricsSource,
    pub vertical_features: VerticalFeatureEvidence,
    pub glyphs: Vec<VerticalGlyph>,
    pub columns: Vec<VerticalColumn>,
    pub warnings: Vec<String>,
}

/// Ordered warning sink with deduplication — repeated characters warn once.
struct Warnings {
    ordered: Vec<String>,
    seen: BTreeSet<String>,
}

impl Warnings {
    fn new() -> Self {
        Self {
            ordered: Vec::new(),
            seen: BTreeSet::new(),
        }
    }

    fn push(&mut self, warning: String) {
        if self.seen.insert(warning.clone()) {
            self.ordered.push(warning);
        }
    }
}

/// Characters composed upright (one cell per character) in vertical writing:
/// CJK ideographs, kana, hangul, CJK punctuation and fullwidth forms.
/// Everything else (Latin, digits, ASCII punctuation, …) rotates 90° CW as
/// contiguous runs, which matches UAX #50's default `vo=R` classification.
fn is_upright(c: char) -> bool {
    matches!(
        u32::from(c),
        0x1100..=0x11FF        // Hangul Jamo
        | 0x2E80..=0x2FDF      // CJK Radicals Supplement, Kangxi Radicals
        | 0x3000..=0x303F      // CJK Symbols and Punctuation
        | 0x3040..=0x30FF      // Hiragana, Katakana
        | 0x3130..=0x318F      // Hangul Compatibility Jamo
        | 0x31F0..=0x31FF      // Katakana Phonetic Extensions
        | 0x3200..=0x32FF      // Enclosed CJK Letters and Months
        | 0x3400..=0x4DBF      // CJK Unified Ideographs Extension A
        | 0x4E00..=0x9FFF      // CJK Unified Ideographs
        | 0xA960..=0xA97F      // Hangul Jamo Extended-A
        | 0xAC00..=0xD7A3      // Hangul Syllables
        | 0xD7B0..=0xD7FF      // Hangul Jamo Extended-B
        | 0xF900..=0xFAFF      // CJK Compatibility Ideographs
        | 0xFE10..=0xFE19      // Vertical Forms
        | 0xFE30..=0xFE4F      // CJK Compatibility Forms
        | 0xFF00..=0xFF60      // Fullwidth Forms
        | 0xFFE0..=0xFFE6      // Fullwidth Signs
        | 0x20000..=0x2FA1F    // CJK Unified Ideographs Extension B..F + Compat Supplement
    )
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum VerticalPunctuationRole {
    None,
    Opening,
    Closing,
    Stop,
    Small,
    Centered,
    Stroke,
}

/// Bounded Unicode/JIS punctuation roles used only for geometry and warning
/// policy. Glyph substitution itself is always delegated to OpenType GSUB.
fn punctuation_role(c: char) -> VerticalPunctuationRole {
    match c {
        '、' | '。' | '，' | '．' | '｡' | '､' => VerticalPunctuationRole::Stop,
        'ぁ' | 'ぃ' | 'ぅ' | 'ぇ' | 'ぉ' | 'っ' | 'ゃ' | 'ゅ' | 'ょ' | 'ゎ' | 'ゕ' | 'ゖ'
        | 'ァ' | 'ィ' | 'ゥ' | 'ェ' | 'ォ' | 'ッ' | 'ャ' | 'ュ' | 'ョ' | 'ヮ' | 'ヵ' | 'ヶ' => {
            VerticalPunctuationRole::Small
        }
        '(' | '[' | '{' | '（' | '［' | '｛' | '｟' | '〈' | '《' | '「' | '『' | '【' | '〔'
        | '〖' | '〘' | '〚' | '“' | '‘' | '〝' => VerticalPunctuationRole::Opening,
        ')' | ']' | '}' | '）' | '］' | '｝' | '｠' | '〉' | '》' | '」' | '』' | '】' | '〕'
        | '〗' | '〙' | '〛' | '”' | '’' | '〞' => VerticalPunctuationRole::Closing,
        '！' | '？' | '：' | '；' | '・' | '･' | '!' | '?' | ':' | ';' => {
            VerticalPunctuationRole::Centered
        }
        'ー' | '〜' | '～' | '‐' | '‑' | '‒' | '–' | '—' | '―' | '─' | '－' | '-' | '_' | '＿'
        | '￣' | '…' | '‥' | '∥' | '＝' | '=' => VerticalPunctuationRole::Stroke,
        _ => VerticalPunctuationRole::None,
    }
}

fn fallback_for_role(role: VerticalPunctuationRole) -> Option<VerticalFallback> {
    match role {
        VerticalPunctuationRole::Opening
        | VerticalPunctuationRole::Closing
        | VerticalPunctuationRole::Stroke => Some(VerticalFallback::Rotate),
        VerticalPunctuationRole::Stop | VerticalPunctuationRole::Small => {
            Some(VerticalFallback::Offset)
        }
        VerticalPunctuationRole::Centered => Some(VerticalFallback::UprightCenter),
        VerticalPunctuationRole::None => None,
    }
}

enum Segment {
    /// Explicit `\n` column break.
    ColumnBreak,
    /// One upright CJK cell.
    Upright(char),
    /// One-to-four ASCII digits composed horizontally inside one vertical
    /// cell (縦中横). Trailing whitespace remains a separate rotating run so
    /// the original inter-word advance is preserved.
    TateChuYoko(String),
    /// Contiguous rotating run (word plus its trailing whitespace, so column
    /// wrap can break between words but never inside one).
    Rotated(String),
}

fn push_rotated_or_tate_chu_yoko(segments: &mut Vec<Segment>, run: String) {
    let trimmed = run.trim();
    let is_tate_chu_yoko = !trimmed.is_empty()
        && trimmed.chars().count() <= TATE_CHU_YOKO_MAX_DIGITS
        && trimmed.chars().all(|c| c.is_ascii_digit());
    if !is_tate_chu_yoko {
        segments.push(Segment::Rotated(run));
        return;
    }

    let start = run.find(trimmed).unwrap_or(0);
    let end = start + trimmed.len();
    if start > 0 {
        segments.push(Segment::Rotated(run[..start].to_owned()));
    }
    segments.push(Segment::TateChuYoko(trimmed.to_owned()));
    if end < run.len() {
        segments.push(Segment::Rotated(run[end..].to_owned()));
    }
}

fn segment_text(text: &str) -> Vec<Segment> {
    let mut segments = Vec::new();
    let mut run = String::new();
    for c in text.chars() {
        if c == '\n' {
            if !run.is_empty() {
                push_rotated_or_tate_chu_yoko(&mut segments, std::mem::take(&mut run));
            }
            segments.push(Segment::ColumnBreak);
        } else if is_upright(c) {
            if !run.is_empty() {
                push_rotated_or_tate_chu_yoko(&mut segments, std::mem::take(&mut run));
            }
            segments.push(Segment::Upright(c));
        } else if matches!(
            punctuation_role(c),
            VerticalPunctuationRole::Opening
                | VerticalPunctuationRole::Closing
                | VerticalPunctuationRole::Centered
        ) {
            // Opposite punctuation roles (notably `)(` / `][`) must remain
            // independently placeable instead of becoming one rotated word.
            if !run.is_empty() {
                push_rotated_or_tate_chu_yoko(&mut segments, std::mem::take(&mut run));
            }
            segments.push(Segment::Rotated(c.to_string()));
        } else {
            // Close `word␣` groups: a non-space after trailing whitespace
            // starts the next wrappable unit.
            if !run.is_empty()
                && run.ends_with(|prev: char| prev.is_whitespace())
                && !c.is_whitespace()
            {
                push_rotated_or_tate_chu_yoko(&mut segments, std::mem::take(&mut run));
            }
            run.push(c);
        }
    }
    if !run.is_empty() {
        push_rotated_or_tate_chu_yoko(&mut segments, run);
    }
    segments
}

fn verb_bounds<'a>(
    verbs: impl Iterator<Item = &'a serde_json::Value>,
) -> Option<(f64, f64, f64, f64)> {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut saw_point = false;
    for verb in verbs {
        let kind = verb.get("v").and_then(|value| value.as_str()).unwrap_or("");
        let pairs: &[(&str, &str)] = match kind {
            "M" | "L" => &[("x", "y")],
            "Q" => &[("cx", "cy"), ("x", "y")],
            "C" => &[("c1x", "c1y"), ("c2x", "c2y"), ("x", "y")],
            _ => &[],
        };
        for (key_x, key_y) in pairs {
            let Some(x) = verb.get(*key_x).and_then(|value| value.as_f64()) else {
                continue;
            };
            let Some(y) = verb.get(*key_y).and_then(|value| value.as_f64()) else {
                continue;
            };
            if x.is_finite() && y.is_finite() {
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x);
                max_y = max_y.max(y);
                saw_point = true;
            }
        }
    }
    saw_point.then_some((min_x, min_y, max_x, max_y))
}

/// Rebuilds PathIR verbs through an affine point map, preserving verb kinds.
fn map_verbs(
    verbs: &[serde_json::Value],
    point_map: &dyn Fn(f64, f64) -> (f64, f64),
) -> Vec<serde_json::Value> {
    verbs
        .iter()
        .map(|verb| {
            let kind = verb.get("v").and_then(|value| value.as_str()).unwrap_or("");
            let pairs: &[(&str, &str)] = match kind {
                "M" | "L" => &[("x", "y")],
                "Q" => &[("cx", "cy"), ("x", "y")],
                "C" => &[("c1x", "c1y"), ("c2x", "c2y"), ("x", "y")],
                _ => &[],
            };
            let mut mapped = serde_json::Map::new();
            mapped.insert("v".into(), serde_json::json!(kind));
            for (key_x, key_y) in pairs {
                let x = verb
                    .get(*key_x)
                    .and_then(|value| value.as_f64())
                    .unwrap_or(0.0);
                let y = verb
                    .get(*key_y)
                    .and_then(|value| value.as_f64())
                    .unwrap_or(0.0);
                let (nx, ny) = point_map(x, y);
                mapped.insert((*key_x).into(), serde_json::json!(nx));
                mapped.insert((*key_y).into(), serde_json::json!(ny));
            }
            serde_json::Value::Object(mapped)
        })
        .collect()
}

mod column_layout;
pub use column_layout::*;
pub fn shaped_text_vertical_to_json(shaped: &VerticalShapedText) -> String {
    let glyphs: Vec<serde_json::Value> = shaped
        .glyphs
        .iter()
        .map(|glyph| {
            serde_json::json!({
                "id": glyph.glyph_id,
                "x": glyph.x,
                "y": glyph.y,
                "column": glyph.column,
                "rotated": glyph.rotated,
                "tateChuYoko": glyph.tate_chu_yoko,
                "verticalAlternate": glyph.vertical_alternate,
                "verticalFallback": glyph.vertical_fallback.map(VerticalFallback::as_str),
                "path": { "verbs": glyph.verbs },
            })
        })
        .collect();
    let columns: Vec<serde_json::Value> = shaped
        .columns
        .iter()
        .map(|column| {
            serde_json::json!({
                "index": column.index,
                "x": column.x,
                "height": column.height,
            })
        })
        .collect();
    serde_json::json!({
        "width": shaped.width,
        "height": shaped.height,
        "columnCount": shaped.column_count,
        "columnAdvance": shaped.column_advance,
        "verticalMetricsSource": shaped.metrics_source.as_str(),
        "verticalFeatures": {
            "requested": ["vert", "vrt2"],
            "fontHasVert": shaped.vertical_features.font_has_vert,
            "fontHasVrt2": shaped.vertical_features.font_has_vrt2,
            "application": shaped.vertical_features.application.as_str(),
            "appliedGlyphs": shaped.vertical_features.applied_glyphs,
            "geometricFallbackGlyphs": shaped.vertical_features.geometric_fallback_glyphs,
            "strategy": shaped.vertical_features.strategy.as_str(),
        },
        "glyphs": glyphs,
        "columns": columns,
        "warnings": shaped.warnings,
    })
    .to_string()
}

/// Shapes text into vertical-writing positioned glyph PathIR JSON (manual
/// vertical composition over the Parley lane — V12 Text row, 세로쓰기 확장).
#[wasm_bindgen]
pub fn shape_text_vertical_json(
    text: &str,
    font_bytes: &[u8],
    font_size: f32,
    max_height_px: f32,
) -> Result<String, JsError> {
    let shaped = shape_text_vertical(text, font_bytes, font_size, max_height_px)
        .map_err(|error| JsError::new(&error.to_string()))?;
    Ok(shaped_text_vertical_to_json(&shaped))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_failed_buffer_instead_of_returning_partial_glyphs() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/corpus/text/fonts/Roboto-Regular.ttf"
        );
        let font =
            Font::new(std::fs::read(path).expect("test font present"), 0).expect("valid test font");
        let shaper = ShaperFont::new(&font).with_scale(24 * 64);
        let mut buffer = Buffer::new();
        buffer.push_str("A");

        // 최대 길이 검사에서 즉시 거부되므로 큰 메모리를 할당하지 않는다.
        // 실제 HarfRust 실패 플래그를 사용해 shape()가 Ok를 반환하는 경로를 검사한다.
        assert!(!buffer.reserve(usize::MAX));
        assert!(!buffer.allocation_successful());

        let error = shape_vertical_buffer(&shaper, &mut buffer, 24.0)
            .expect_err("failed buffers must not expose glyphs");
        assert!(matches!(
            error,
            RenderError::InvalidScene(message)
                if message == "harfrust shape: buffer allocation or shaping limit exceeded"
        ));
    }
}
