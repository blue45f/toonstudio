//! Parley text lane contracts: shaping, line breaking, outline extraction,
//! determinism, and the full Parley→PathIR→vello_cpu render integration.

use studio_engine_vello::{
    parse_scene, render_scene, shape_text, shape_text_vertical, shaped_text_to_json,
    shaped_text_vertical_to_json, VerticalMetricsSource,
};

fn roboto() -> Vec<u8> {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/corpus/text/fonts/Roboto-Regular.ttf"
    );
    std::fs::read(path).expect("test font present in tests/corpus/text/fonts")
}

fn noto_sans_kr() -> Vec<u8> {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/corpus/text/fonts/NotoSansKR-Regular.otf"
    );
    std::fs::read(path).expect(
        "한글 검증 폰트가 필요합니다. 저장소 루트에서 node scripts/prepare-vello-text-font.mjs 실행",
    )
}

#[test]
fn korean_glyphs_use_supplied_font_and_nonempty_outlines() {
    use skrifa::MetadataProvider as _;

    let font = noto_sans_kr();
    let font_ref = skrifa::FontRef::from_index(&font, 0).unwrap();
    let text = "말풍선한글";
    let shaped = shape_text(text, &font, 32.0, 800.0).unwrap();
    assert_eq!(shaped.line_count, 1);
    assert_eq!(shaped.glyphs.len(), text.chars().count());
    for (character, glyph) in text.chars().zip(&shaped.glyphs) {
        let expected = font_ref.charmap().map(character).expect("폰트의 한글 범위");
        assert_ne!(glyph.glyph_id, 0, "{character}가 .notdef로 대체됨");
        assert_eq!(
            glyph.glyph_id,
            expected.to_u32(),
            "{character}의 폰트가 바뀜"
        );
        assert!(!glyph.verbs.is_empty(), "{character}의 윤곽이 없음");
        assert!(glyph.x.is_finite() && glyph.y.is_finite());
    }
}

#[test]
fn korean_wrap_boundary_preserves_syllables_and_explicit_newline() {
    let font = noto_sans_kr();
    let text = "말풍선한글";
    let wide = shape_text(text, &font, 32.0, 800.0).unwrap();
    let two_syllables = shape_text("말풍", &font, 32.0, 800.0).unwrap();
    let max_width = two_syllables.width + 0.5;
    let wrapped = shape_text(text, &font, 32.0, max_width).unwrap();
    assert_eq!(wide.line_count, 1);
    assert_eq!(
        wrapped.line_count, 3,
        "두 음절 폭에서 2/2/1 배치가 보존되어야 함"
    );
    assert!(wrapped.width <= max_width + 0.5);
    assert_eq!(wrapped.glyphs.len(), wide.glyphs.len());
    assert_eq!(
        wrapped
            .glyphs
            .iter()
            .map(|glyph| glyph.glyph_id)
            .collect::<Vec<_>>(),
        wide.glyphs
            .iter()
            .map(|glyph| glyph.glyph_id)
            .collect::<Vec<_>>()
    );
    assert!(wrapped.glyphs.iter().all(|glyph| !glyph.verbs.is_empty()));

    let mixed = shape_text(
        "말풍선 ToonStudio 2026\n한글과 ABC 123!",
        &font,
        24.0,
        800.0,
    )
    .unwrap();
    assert_eq!(mixed.line_count, 2, "사용자가 입력한 개행은 보존되어야 함");
    assert!(mixed.glyphs.iter().all(|glyph| glyph.glyph_id != 0));
    assert!(mixed.width.is_finite() && mixed.height.is_finite());
}

#[test]
fn korean_outline_scene_roundtrip_keeps_cpu_pixels() {
    let shaped = shape_text("한글 말풍선", &noto_sans_kr(), 32.0, 240.0).unwrap();
    let nodes: Vec<_> = shaped
        .glyphs
        .iter()
        .filter(|glyph| !glyph.verbs.is_empty())
        .enumerate()
        .map(|(index, glyph)| {
            serde_json::json!({
                "id": format!("glyph-{index}"), "kind": "fill-path",
                "path": { "verbs": glyph.verbs },
                "paint": { "kind": "solid", "color": { "r": 0, "g": 0, "b": 0, "a": 1 } },
                "opacity": 1, "blend": "src-over", "fillRule": "nonzero"
            })
        })
        .collect();
    let scene_json = serde_json::json!({
        "version": 11, "width": 256, "height": 96,
        "background": { "r": 1, "g": 1, "b": 1, "a": 1 }, "nodes": nodes
    });
    let before = render_scene(&parse_scene(&scene_json.to_string()).unwrap()).unwrap();
    let serialized = serde_json::to_string(&scene_json).unwrap();
    let restored: serde_json::Value = serde_json::from_str(&serialized).unwrap();
    let after = render_scene(&parse_scene(&restored.to_string()).unwrap()).unwrap();
    assert_eq!(before, after, "글리프 PathIR 직렬화 후 픽셀이 바뀜");
    assert!(
        before
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|pixel| pixel[0] < 200 && pixel[3] == 255)
            .count()
            > 300
    );
}

#[test]
fn shapes_latin_text_with_outlines() {
    let shaped = shape_text("Hello Parley PoC", &roboto(), 32.0, 800.0).unwrap();
    assert_eq!(shaped.line_count, 1);
    assert!(shaped.width > 100.0);
    // Every non-space glyph must carry a non-empty outline.
    let outlined = shaped
        .glyphs
        .iter()
        .filter(|glyph| !glyph.verbs.is_empty())
        .count();
    assert!(outlined >= 10, "outlined glyphs: {outlined}");
}

#[test]
fn breaks_lines_at_max_width() {
    let narrow = shape_text("Hello Parley PoC line breaking", &roboto(), 32.0, 120.0).unwrap();
    assert!(narrow.line_count >= 3, "lines: {}", narrow.line_count);
    let wide = shape_text("Hello Parley PoC line breaking", &roboto(), 32.0, 4000.0).unwrap();
    assert_eq!(wide.line_count, 1);
}

#[test]
fn shaping_is_deterministic() {
    let a = shaped_text_to_json(&shape_text("determinism", &roboto(), 24.0, 500.0).unwrap());
    let b = shaped_text_to_json(&shape_text("determinism", &roboto(), 24.0, 500.0).unwrap());
    assert_eq!(a, b);
}

#[test]
fn glyph_paths_render_through_vello_cpu() {
    // Parley glyph outlines become ordinary fill-path nodes: the text island
    // renders through the same deterministic lane as every other vector.
    let shaped = shape_text("Ink", &roboto(), 48.0, 400.0).unwrap();
    let nodes: Vec<String> = shaped
        .glyphs
        .iter()
        .filter(|glyph| !glyph.verbs.is_empty())
        .enumerate()
        .map(|(index, glyph)| {
            format!(
                r#"{{"id":"g{index}","kind":"fill-path","path":{{"verbs":{}}},"paint":{{"kind":"solid","color":{{"r":0,"g":0,"b":0,"a":1}}}},"opacity":1,"blend":"src-over","fillRule":"nonzero"}}"#,
                serde_json::to_string(&glyph.verbs).unwrap()
            )
        })
        .collect();
    let scene_json = format!(
        r#"{{"version":11,"width":128,"height":72,"background":{{"r":1,"g":1,"b":1,"a":1}},"nodes":[{}]}}"#,
        nodes.join(",")
    );
    let scene = parse_scene(&scene_json).unwrap();
    let pixels = render_scene(&scene).unwrap();
    let inked = pixels
        .as_chunks::<4>()
        .0
        .iter()
        .filter(|px| px[0] < 200 && px[3] == 255)
        .count();
    assert!(
        inked > 150,
        "expected visible glyph coverage, got {inked} dark pixels"
    );
}

#[test]
fn missing_glyphs_do_not_crash_korean_needs_cjk_font() {
    // Roboto has no Hangul coverage: shaping must survive and report glyphs
    // (possibly .notdef/empty outlines) instead of erroring. The CJK lane is
    // gated on adding a Korean font asset (documented in the text-layout
    // capability survey).
    let shaped = shape_text("말풍선", &roboto(), 24.0, 500.0).unwrap();
    assert!(!shaped.glyphs.is_empty());
}

#[test]
fn rejects_empty_text_and_bad_size() {
    assert!(shape_text("", &roboto(), 24.0, 500.0).is_err());
    assert!(shape_text("x", &roboto(), 0.0, 500.0).is_err());
    assert!(shape_text("x", &[1, 2, 3], 24.0, 500.0).is_err());
}

// ---------------------------------------------------------------------------
// Vertical writing lane (세로쓰기) — manual vertical composition over Parley.
// ---------------------------------------------------------------------------

#[test]
fn vertical_latin_run_rotates_clockwise_and_stacks_downward() {
    // Roboto has no vhea/vmtx, so column width is exactly 1em = font_size.
    let font_size = 32.0f32;
    let shaped = shape_text_vertical("AB", &roboto(), font_size, 4000.0).unwrap();
    assert_eq!(shaped.column_count, 1);
    assert_eq!(shaped.metrics_source, VerticalMetricsSource::Fallback1Em);
    assert_eq!(shaped.width, font_size);
    assert_eq!(shaped.glyphs.len(), 2);
    assert!(shaped.glyphs.iter().all(|glyph| glyph.rotated));
    let (a, b) = (&shaped.glyphs[0], &shaped.glyphs[1]);
    // The run advances vertically: 'B' sits below 'A' by exactly the
    // horizontal advance of 'A' (the 90° rotation maps x-advance to y).
    assert!(b.y > a.y, "B({}) must stack below A({})", b.y, a.y);
    let horizontal = shape_text("AB", &roboto(), font_size, 4000.0).unwrap();
    let advance_a = horizontal.glyphs[1].x - horizontal.glyphs[0].x;
    assert!(
        (b.y - a.y - advance_a).abs() < 1e-3,
        "vertical stacking delta {} must equal horizontal advance {}",
        b.y - a.y,
        advance_a
    );
    // Total used height equals the run's horizontal advance width.
    assert!((shaped.height - horizontal.width).abs() < 1e-3);
    // Rotation is baked into the verbs: every glyph outline point must stay
    // inside the column band (column thickness = line height, centered on
    // the 1em column, so allow the (lineHeight - 1em) / 2 overhang).
    let overhang = (horizontal.height - font_size) / 2.0 + 1e-3;
    for glyph in &shaped.glyphs {
        for verb in &glyph.verbs {
            if let Some(x) = verb.get("x").and_then(|value| value.as_f64()) {
                assert!(
                    x >= f64::from(-overhang) && x <= f64::from(font_size + overhang),
                    "rotated outline x {x} escaped the column band"
                );
            }
        }
    }
}

#[test]
fn vertical_columns_wrap_and_progress_right_to_left() {
    // Three words; max_height fits one word per column, so the layout must
    // produce three columns whose x positions decrease (right→left).
    let shaped = shape_text_vertical("aaa bbb ccc", &roboto(), 32.0, 60.0).unwrap();
    assert_eq!(shaped.column_count, 3);
    assert_eq!(shaped.columns.len(), 3);
    assert!(shaped.columns[0].x > shaped.columns[1].x);
    assert!(shaped.columns[1].x > shaped.columns[2].x);
    assert_eq!(shaped.columns[0].x, 2.0 * shaped.column_advance);
    assert_eq!(shaped.columns[2].x, 0.0);
    // Every column actually received glyphs and each restarts at its top.
    for column in &shaped.columns {
        let first_y = shaped
            .glyphs
            .iter()
            .filter(|glyph| glyph.column == column.index)
            .map(|glyph| glyph.y)
            .fold(f32::INFINITY, f32::min);
        assert!(
            first_y < 8.0,
            "column {} must restart near its top, first glyph y = {first_y}",
            column.index
        );
        assert!(column.height > 0.0);
    }
}

#[test]
fn vertical_newline_forces_column_break() {
    let shaped = shape_text_vertical("ab\ncd", &roboto(), 24.0, 4000.0).unwrap();
    assert_eq!(shaped.column_count, 2);
    let first: Vec<_> = shaped.glyphs.iter().filter(|g| g.column == 0).collect();
    let second: Vec<_> = shaped.glyphs.iter().filter(|g| g.column == 1).collect();
    assert_eq!(first.len(), 2);
    assert_eq!(second.len(), 2);
    // Column 0 (the first written column) is the rightmost.
    assert!(shaped.columns[0].x > shaped.columns[1].x);
    assert!(first
        .iter()
        .all(|g| g.x > second.iter().map(|s| s.x).fold(f32::MIN, f32::max)));

    let empty_columns = shape_text_vertical("\n\n", &roboto(), 24.0, 4000.0).unwrap();
    assert_eq!(empty_columns.column_count, 3);
    assert!(empty_columns.glyphs.is_empty());
}

#[test]
fn vertical_upright_cells_advance_by_1em_fallback_with_warning() {
    // Hiragana cells with a vmtx-less font: the cell advance contract is
    // exactly 1em (font_size) per upright character, reported in warnings.
    let font_size = 30.0f32;
    let shaped = shape_text_vertical("あい", &roboto(), font_size, 4000.0).unwrap();
    assert_eq!(shaped.metrics_source, VerticalMetricsSource::Fallback1Em);
    assert!(shaped
        .warnings
        .iter()
        .any(|warning| warning.contains("vhea/vmtx") && warning.contains("1em")));
    assert_eq!(shaped.column_count, 1);
    assert!((shaped.height - 2.0 * font_size).abs() < 1e-3);
    assert!(shaped.glyphs.iter().all(|glyph| !glyph.rotated));
    // Per-font vertical alternates/fallback centering may change each glyph's
    // local origin, but source order must still progress downward and the
    // authoritative column height remains exactly two 1em cells.
    let cell0_y = shaped.glyphs.first().map(|glyph| glyph.y).unwrap();
    let cell1_y = shaped.glyphs.last().map(|glyph| glyph.y).unwrap();
    assert!(cell1_y > cell0_y);
}

#[test]
fn vertical_shaping_is_deterministic() {
    let a = shaped_text_vertical_to_json(
        &shape_text_vertical("세로 vertical 123\n다음", &roboto(), 24.0, 90.0).unwrap(),
    );
    let b = shaped_text_vertical_to_json(
        &shape_text_vertical("세로 vertical 123\n다음", &roboto(), 24.0, 90.0).unwrap(),
    );
    assert_eq!(a, b);
}

#[test]
fn vertical_repeated_segments_keep_glyphs_and_cell_positions() {
    let font = noto_sans_kr();
    let block = "한2026글AB";
    let single = shape_text_vertical(block, &font, 32.0, 4000.0).unwrap();
    let repeated = shape_text_vertical(&block.repeat(2), &font, 32.0, 4000.0).unwrap();
    assert_eq!(single.glyphs.len(), block.chars().count());
    assert_eq!(repeated.glyphs.len(), single.glyphs.len() * 2);
    assert_eq!(repeated.column_count, 1);
    assert!((repeated.height - single.height * 2.0).abs() < 1e-3);
    for (index, glyph) in repeated.glyphs.iter().enumerate() {
        let expected = &single.glyphs[index % single.glyphs.len()];
        let offset = if index < single.glyphs.len() {
            0.0
        } else {
            single.height
        };
        assert_eq!(glyph.glyph_id, expected.glyph_id);
        assert_ne!(glyph.glyph_id, 0);
        assert_eq!(glyph.rotated, expected.rotated);
        assert_eq!(glyph.tate_chu_yoko, expected.tate_chu_yoko);
        assert_eq!(glyph.vertical_alternate, expected.vertical_alternate);
        assert_eq!(glyph.vertical_fallback, expected.vertical_fallback);
        assert!(!glyph.verbs.is_empty());
        assert!((glyph.x - expected.x).abs() < 1e-3);
        assert!((glyph.y - expected.y - offset).abs() < 1e-3);
    }
}

#[test]
fn vertical_font_and_size_state_stays_within_each_call() {
    use skrifa::MetadataProvider as _;

    let noto = noto_sans_kr();
    let latin = roboto();
    let text = "AB\n2026";
    let capture = |font: &[u8], size| {
        let shaped = shape_text_vertical(text, font, size, 96.0).unwrap();
        let font_ref = skrifa::FontRef::from_index(font, 0).unwrap();
        let letters: Vec<_> = "AB"
            .chars()
            .map(|character| font_ref.charmap().map(character).unwrap().to_u32())
            .collect();
        let actual: Vec<_> = shaped.glyphs.iter().map(|glyph| glyph.glyph_id).collect();
        assert_eq!(&actual[..2], letters.as_slice());
        // Noto의 숫자 대체형도 유지해야 하므로 각 조각을 독립적으로 셰이핑한 결과와 비교한다.
        let expected: Vec<_> = ["AB", "2026"]
            .into_iter()
            .flat_map(|segment| {
                shape_text(segment, font, size, 4000.0)
                    .unwrap()
                    .glyphs
                    .into_iter()
                    .map(|glyph| glyph.glyph_id)
            })
            .collect();
        assert_eq!(actual, expected,);
        shaped_text_vertical_to_json(&shaped)
    };
    let noto_before = capture(&noto, 32.0);
    let latin_before = capture(&latin, 19.0);
    assert_ne!(noto_before, latin_before);
    shape_text_vertical("한12글AB한2026글", &noto, 48.0, 110.0).unwrap();
    assert_eq!(capture(&latin, 19.0), latin_before);
    assert_eq!(capture(&noto, 32.0), noto_before);
}

#[test]
fn vertical_rejects_empty_text_and_bad_inputs() {
    assert!(shape_text_vertical("", &roboto(), 24.0, 500.0).is_err());
    assert!(shape_text_vertical("x", &roboto(), 0.0, 500.0).is_err());
    assert!(shape_text_vertical("x", &roboto(), 24.0, 0.0).is_err());
    assert!(shape_text_vertical("x", &roboto(), 24.0, f32::NAN).is_err());
    assert!(shape_text_vertical("x", &[1, 2, 3], 24.0, 500.0).is_err());
}

#[test]
fn vertical_hangul_without_cjk_font_warns_instead_of_silent_loss() {
    // Roboto has no Hangul coverage: shaping must survive (notdef/fallback
    // lane) and every uncovered character must surface in warnings.
    // 실제 한글 윤곽과 세로 메트릭은 별도의 고정 Noto Sans KR 폰트로 검사한다.
    let shaped = shape_text_vertical("말풍선", &roboto(), 24.0, 4000.0).unwrap();
    assert!(!shaped.glyphs.is_empty());
    for (c, code) in [('말', "U+B9D0"), ('풍', "U+D48D"), ('선', "U+C120")] {
        assert!(
            shaped
                .warnings
                .iter()
                .any(|warning| warning.contains(code) && warning.contains("not covered")),
            "expected a coverage warning for {c} ({code}), got {:?}",
            shaped.warnings
        );
    }
    // Upright cells still advance deterministically (1em fallback).
    assert!((shaped.height - 3.0 * 24.0).abs() < 1e-3);
}

#[test]
fn vertical_punctuation_uses_opentype_or_explicit_geometric_fallback() {
    // The lane must never hand-map to U+FE presentation-form code points.
    // Depending on available Fontique fallback fonts, HarfRust either applies
    // the actual GSUB alternate or the module records a geometric fallback.
    let shaped = shape_text_vertical("「あ」", &roboto(), 24.0, 4000.0).unwrap();
    assert!(!shaped.glyphs.is_empty());
    assert!(!shaped
        .warnings
        .iter()
        .any(|warning| warning.contains("vertical form U+FE")));
    let first = shaped.glyphs.first().unwrap();
    let last = shaped.glyphs.last().unwrap();
    assert!(first.vertical_alternate || first.vertical_fallback.is_some());
    assert!(last.vertical_alternate || last.vertical_fallback.is_some());
    assert_eq!(
        shaped.vertical_features.applied_glyphs
            + shaped.vertical_features.geometric_fallback_glyphs,
        shaped
            .glyphs
            .iter()
            .filter(|glyph| glyph.vertical_alternate || glyph.vertical_fallback.is_some())
            .count()
    );
}

#[test]
fn noto_sans_kr_applies_real_top_to_bottom_gsub_and_keeps_fallback_explicit() {
    let font = noto_sans_kr();
    let shaped = shape_text_vertical("「」、。！？", &font, 32.0, 4000.0).unwrap();
    assert_eq!(shaped.metrics_source, VerticalMetricsSource::Vmtx);
    assert!(shaped
        .glyphs
        .iter()
        .all(|glyph| glyph.glyph_id != 0 && !glyph.verbs.is_empty()));
    assert!(!shaped
        .warnings
        .iter()
        .any(|warning| warning.contains("not covered")));
    let font_ref = skrifa::FontRef::from_index(&font, 0).unwrap();
    use skrifa::raw::TableProvider as _;
    let raw_feature_tags: Vec<String> = font_ref
        .gsub()
        .ok()
        .and_then(|gsub| gsub.feature_list().ok())
        .map(|features| {
            features
                .feature_records()
                .iter()
                .map(|record| record.feature_tag().to_string())
                .collect()
        })
        .unwrap_or_default();
    assert_eq!(shaped.glyphs.len(), 6);
    let evidence: Vec<_> = shaped
        .glyphs
        .iter()
        .map(|glyph| {
            (
                glyph.glyph_id,
                glyph.vertical_alternate,
                glyph.vertical_fallback,
            )
        })
        .collect();
    assert!(
        shaped.vertical_features.font_has_vert || shaped.vertical_features.font_has_vrt2,
        "Noto Sans KR must advertise a vertical GSUB feature: tags={raw_feature_tags:?}, \
         glyphs={evidence:?}"
    );
    assert!(
        shaped.vertical_features.applied_glyphs > 0,
        "expected HarfRust TTB vert/vrt2 substitutions, glyphs={evidence:?}, warnings={:?}",
        shaped.warnings
    );
    assert!(shaped
        .glyphs
        .iter()
        .all(|glyph| glyph.vertical_alternate || glyph.vertical_fallback.is_some()));
    assert_eq!(
        shaped.vertical_features.applied_glyphs
            + shaped.vertical_features.geometric_fallback_glyphs,
        6
    );
    assert!(!shaped
        .warnings
        .iter()
        .any(|warning| warning.contains("U+FE")));
    let json = shaped_text_vertical_to_json(&shaped);
    assert!(json.contains(r#""requested":["vert","vrt2"]"#));
    assert!(json.contains(r#""application":"applied""#));
    assert!(
        json.contains(r#""strategy":"mixed""#)
            || json.contains(r#""strategy":"opentype-vert-vrt2""#)
    );
}

#[test]
fn adjacent_japanese_closing_opening_brackets_keep_two_ttb_cells() {
    let font = noto_sans_kr();
    let shaped = shape_text_vertical("」「", &font, 32.0, 4000.0).unwrap();
    assert_eq!(shaped.glyphs.len(), 2);
    assert!((shaped.height - 64.0).abs() < 1e-3);
    assert!(shaped.glyphs[1].y > shaped.glyphs[0].y);
    assert!(shaped.glyphs.iter().all(|glyph| glyph.vertical_alternate));
    assert!(shaped
        .glyphs
        .iter()
        .all(|glyph| glyph.vertical_fallback.is_none() && !glyph.rotated));
}

#[test]
fn vertical_short_digit_runs_compose_tate_chu_yoko_in_one_cell() {
    let shaped = shape_text_vertical("2026", &roboto(), 24.0, 4000.0).unwrap();
    assert!(!shaped
        .warnings
        .iter()
        .any(|warning| warning.contains("tate-chu-yoko")));
    assert_eq!(shaped.glyphs.len(), 4);
    assert!(shaped.glyphs.iter().all(|glyph| !glyph.rotated));
    assert!(shaped.glyphs.iter().all(|glyph| glyph.tate_chu_yoko));
    assert!((shaped.height - 24.0).abs() < 1e-3);
    for glyph in &shaped.glyphs {
        for verb in &glyph.verbs {
            for (x_key, y_key) in [("x", "y"), ("cx", "cy"), ("c1x", "c1y"), ("c2x", "c2y")] {
                let (Some(x), Some(y)) = (
                    verb.get(x_key).and_then(|value| value.as_f64()),
                    verb.get(y_key).and_then(|value| value.as_f64()),
                ) else {
                    continue;
                };
                assert!((-1e-3..=24.0 + 1e-3).contains(&x));
                assert!((-1e-3..=24.0 + 1e-3).contains(&y));
            }
        }
    }
}

#[test]
fn vertical_five_digit_run_stays_rotated_not_tate_chu_yoko() {
    let shaped = shape_text_vertical("12345", &roboto(), 24.0, 4000.0).unwrap();
    assert_eq!(shaped.glyphs.len(), 5);
    assert!(shaped.glyphs.iter().all(|glyph| glyph.rotated));
    assert!(shaped.glyphs.iter().all(|glyph| !glyph.tate_chu_yoko));
}

#[test]
fn vertical_glyph_paths_render_through_vello_cpu() {
    // Vertical composition stays renderer-neutral: the rotated/stacked PathIR
    // fills draw through the same deterministic vello_cpu lane.
    let shaped = shape_text_vertical("Ink", &roboto(), 48.0, 400.0).unwrap();
    let nodes: Vec<String> = shaped
        .glyphs
        .iter()
        .filter(|glyph| !glyph.verbs.is_empty())
        .enumerate()
        .map(|(index, glyph)| {
            format!(
                r#"{{"id":"g{index}","kind":"fill-path","path":{{"verbs":{}}},"paint":{{"kind":"solid","color":{{"r":0,"g":0,"b":0,"a":1}}}},"opacity":1,"blend":"src-over","fillRule":"nonzero"}}"#,
                serde_json::to_string(&glyph.verbs).unwrap()
            )
        })
        .collect();
    let scene_json = format!(
        r#"{{"version":11,"width":72,"height":128,"background":{{"r":1,"g":1,"b":1,"a":1}},"nodes":[{}]}}"#,
        nodes.join(",")
    );
    let scene = parse_scene(&scene_json).unwrap();
    let pixels = render_scene(&scene).unwrap();
    let inked = pixels
        .as_chunks::<4>()
        .0
        .iter()
        .filter(|px| px[0] < 200 && px[3] == 255)
        .count();
    assert!(
        inked > 150,
        "expected visible vertical glyph coverage, got {inked} dark pixels"
    );
}
