//! ToonStudio V11 Vello CPU adapter (matrix E04, ADR 0004).
//!
//! Role: deterministic CPU reference renderer for cross-renderer visual diff,
//! golden images and GPU-failure recovery. The canonical SceneIR schema lives
//! in `packages/studio-project-model`; this crate consumes its JSON form.

pub mod balloon_layout;
pub mod geometry;
#[cfg(feature = "gpu")]
pub mod gpu_scene;
#[cfg(all(target_arch = "wasm32", feature = "gpu"))]
pub mod gpu_web;
#[cfg(feature = "hybrid")]
pub mod hybrid_scene;
#[cfg(feature = "lottie")]
pub mod lottie;
pub mod render;
pub mod scene;
#[cfg(feature = "svg")]
pub mod svg;
pub mod svg_safety;
pub mod text;
pub mod text_vertical;

pub use balloon_layout::{
    build_balloon_body_svg_path, compute_balloon_safe_zone, compute_balloon_tail_anchor,
    layout_balloon_batch, verify_svg_safety, BalloonLayoutItemInput, BalloonLayoutItemResult,
    BalloonSafeZone, BalloonShapeKind, BalloonTailAnchor, BalloonWritingMode,
    BatchBalloonLayoutResult, BatchProfileMetrics, SvgSafetyAuditReport,
};
pub use geometry::{bez_path_to_path_ir_json, fit_polyline, segment_count};
pub use render::{parse_scene, render_scene, RenderError};
pub use scene::SceneIR;
pub use text::{shape_text, shaped_text_to_json, ShapedText};
pub use text_vertical::{
    shape_text_vertical, shaped_text_vertical_to_json, VerticalMetricsSource, VerticalShapedText,
};

use wasm_bindgen::prelude::*;

/// Renders SceneIR JSON to straight RGBA8 bytes (width * height * 4).
#[wasm_bindgen]
pub fn render_scene_json(scene_json: &str) -> Result<Vec<u8>, JsError> {
    let scene = parse_scene(scene_json).map_err(|error| JsError::new(&error.to_string()))?;
    render_scene(&scene).map_err(|error| JsError::new(&error.to_string()))
}

/// Fits a flat x,y polyline into editable cubic PathIR JSON (Kurbo E05 lane).
#[wasm_bindgen]
pub fn fit_polyline_json(points: &[f64], closed: bool, accuracy: f64) -> Result<String, JsError> {
    let path =
        fit_polyline(points, closed, accuracy).map_err(|error| JsError::new(&error.to_string()))?;
    Ok(bez_path_to_path_ir_json(&path))
}

/// Shapes text with the given font bytes into positioned glyph PathIR JSON
/// (Parley/harfrust/ICU4X lane, matrix E07).
#[wasm_bindgen]
pub fn shape_text_json(
    text: &str,
    font_bytes: &[u8],
    font_size: f32,
    max_width: f32,
) -> Result<String, JsError> {
    let shaped = shape_text(text, font_bytes, font_size, max_width)
        .map_err(|error| JsError::new(&error.to_string()))?;
    Ok(shaped_text_to_json(&shaped))
}

/// Batch-lays out horizontal and vertical webtoon speech balloons, auto safe-zone
/// margins, outer-contour tail anchors, and deterministic snapshot digests.
#[wasm_bindgen]
pub fn layout_balloon_batch_json(
    items_json: &str,
    font_bytes: Option<Vec<u8>>,
) -> Result<String, JsError> {
    let inputs: Vec<BalloonLayoutItemInput> = serde_json::from_str(items_json)
        .map_err(|error| JsError::new(&format!("invalid balloon batch json: {error}")))?;
    let result = layout_balloon_batch(&inputs, font_bytes.as_deref())
        .map_err(|error| JsError::new(&error.to_string()))?;
    serde_json::to_string(&result)
        .map_err(|error| JsError::new(&format!("serialize balloon batch: {error}")))
}

/// Audits an authored SVG document for webtoon balloon/SFX export safety and
/// transparent background status, returning JSON `SvgSafetyAuditReport`.
#[wasm_bindgen]
pub fn verify_svg_safety_json(svg_source: &str) -> Result<String, JsError> {
    let report = verify_svg_safety(svg_source);
    serde_json::to_string(&report)
        .map_err(|error| JsError::new(&format!("serialize svg audit: {error}")))
}

/// Provider identity string surfaced in descriptors and benchmark reports.
#[wasm_bindgen]
pub fn adapter_version() -> String {
    format!(
        "studio-engine-vello {} (vello_cpu 0.4.0)",
        env!("CARGO_PKG_VERSION")
    )
}
