use super::*;

/// Shapes `text` into vertical (top-to-bottom, right-to-left column) glyph
/// PathIR at `font_size` px, wrapping columns at `max_height_px`.
pub fn shape_text_vertical(
    text: &str,
    font_bytes: &[u8],
    font_size: f32,
    max_height_px: f32,
) -> Result<VerticalShapedText, RenderError> {
    if text.is_empty() {
        return Err(RenderError::InvalidScene("empty text".into()));
    }
    if !(font_size.is_finite() && font_size > 0.0) {
        return Err(RenderError::InvalidScene(format!(
            "font_size must be finite and positive, got {font_size}"
        )));
    }
    if !(max_height_px.is_finite() && max_height_px > 0.0) {
        return Err(RenderError::InvalidScene(format!(
            "max_height_px must be finite and positive, got {max_height_px}"
        )));
    }

    let font_ref = FontRef::from_index(font_bytes, 0)
        .map_err(|error| RenderError::InvalidScene(format!("font parse: {error}")))?;
    let (font_has_vert, font_has_vrt2) = vertical_feature_presence(&font_ref);
    let upem = font_ref
        .head()
        .map_err(|error| RenderError::InvalidScene(format!("font head: {error}")))?
        .units_per_em();
    if upem == 0 {
        return Err(RenderError::InvalidScene("font unitsPerEm is 0".into()));
    }
    let scale = font_size / f32::from(upem);
    let charmap = font_ref.charmap();

    let mut warnings = Warnings::new();

    // Vertical metrics: measured vhea/vmtx when present, 1em fallback else.
    let vertical_tables = match (font_ref.vhea(), font_ref.vmtx()) {
        (Ok(vhea), Ok(vmtx)) => Some((vhea, vmtx)),
        _ => None,
    };
    let metrics_source = if vertical_tables.is_some() {
        VerticalMetricsSource::Vmtx
    } else {
        warnings.push(
            "font has no vhea/vmtx vertical metrics — upright cell advance falls back to \
             1em (font_size, upem-based)"
                .into(),
        );
        VerticalMetricsSource::Fallback1Em
    };
    let column_advance = match &vertical_tables {
        Some((vhea, _)) => {
            let units = f32::from(vhea.ascender().to_i16()) - f32::from(vhea.descender().to_i16())
                + f32::from(vhea.line_gap().to_i16());
            if units > 0.0 {
                units * scale
            } else {
                font_size
            }
        }
        None => font_size,
    };
    let cell_advance = |c: char| -> f32 {
        match (&vertical_tables, charmap.map(c)) {
            (Some((_, vmtx)), Some(glyph_id)) => vmtx
                .advance(glyph_id)
                .map(|units| f32::from(units) * scale)
                .unwrap_or(font_size),
            _ => font_size,
        }
    };
    let warn_uncovered = |warnings: &mut Warnings, c: char| {
        if !c.is_whitespace() && charmap.map(c).is_none() {
            warnings.push(format!(
                "'{c}' (U+{:04X}) is not covered by the supplied font — shaped through the \
                 .notdef/fallback lane, not dropped",
                u32::from(c)
            ));
        }
    };

    // Column-local placement; the right-to-left column x flip is baked after
    // the total column count is known.
    struct Placed {
        glyph_id: u32,
        column: usize,
        rotated: bool,
        tate_chu_yoko: bool,
        vertical_alternate: bool,
        vertical_fallback: Option<VerticalFallback>,
        local_x: f32,
        y: f32,
        local_verbs: Vec<serde_json::Value>,
    }
    let mut placed: Vec<Placed> = Vec::new();
    let mut column = 0usize;
    let mut cursor_y = 0f32;
    let mut applied_vertical_alternate_glyphs = 0usize;
    let mut geometric_fallback_glyphs = 0usize;
    let mut column_heights: Vec<f32> = vec![0.0];
    fn ensure_column(column_heights: &mut Vec<f32>, column: usize) {
        while column_heights.len() <= column {
            column_heights.push(0.0);
        }
    }

    let segments = segment_text(text);
    // AAT가 있는 큰 폰트를 글자마다 복사하고 분석하지 않는다. 세로 대체형이
    // 필요한 호출에서만 셰이퍼를 만들고, 모든 upright 조각에 같은 폰트를 쓴다.
    let vertical_font =
        if segments
            .iter()
            .any(|segment| matches!(segment, Segment::Upright(_)))
        {
            Some(Font::new(font_bytes.to_vec(), 0).ok_or_else(|| {
                RenderError::InvalidScene("harfrust font parse: invalid font".into())
            })?)
        } else {
            None
        };
    let vertical_shaper = vertical_font
        .as_ref()
        .map(|font| ShaperFont::new(font).with_scale((font_size * 64.0).round() as i32));
    let mut horizontal_shaper: Option<TextShaper> = None;
    let mut shape_horizontal = |text: &str| -> Result<ShapedText, RenderError> {
        let shaper = match &mut horizontal_shaper {
            Some(shaper) => shaper,
            slot @ None => slot.insert(TextShaper::new(font_bytes)?),
        };
        shaper.shape(text, font_size, UNBOUNDED_WIDTH)
    };

    for segment in segments {
        match segment {
            Segment::ColumnBreak => {
                column += 1;
                cursor_y = 0.0;
                ensure_column(&mut column_heights, column);
            }
            Segment::Upright(original) => {
                warn_uncovered(&mut warnings, original);
                let advance = cell_advance(original);
                if cursor_y > 0.0 && cursor_y + advance > max_height_px {
                    column += 1;
                    cursor_y = 0.0;
                }
                ensure_column(&mut column_heights, column);
                let source = original.to_string();
                let base_mini = shape_horizontal(source.as_str())?;
                let shaper = vertical_shaper.as_ref().ok_or_else(|| {
                    RenderError::InvalidScene("upright segment has no vertical shaper".into())
                })?;
                let featured_ids =
                    shape_top_to_bottom_glyph_ids(source.as_str(), shaper, font_size)?;
                let featured_mini =
                    shaped_text_for_glyph_ids(&featured_ids, font_bytes, font_size)?;
                if base_mini.glyphs.len() != featured_mini.glyphs.len() {
                    warnings.push(format!(
                        "OpenType vert/vrt2 changed the glyph count for '{original}' \
                         (U+{:04X}) from {} to {} — ignoring the unsafe alternate to preserve \
                         source coverage",
                        u32::from(original),
                        base_mini.glyphs.len(),
                        featured_mini.glyphs.len()
                    ));
                }
                let vertical_alternate = base_mini.glyphs.len() == featured_mini.glyphs.len()
                    && base_mini
                        .glyphs
                        .iter()
                        .zip(&featured_mini.glyphs)
                        .any(|(base, vertical)| base.glyph_id != vertical.glyph_id);
                let role = punctuation_role(original);
                let vertical_fallback = (!vertical_alternate)
                    .then(|| fallback_for_role(role))
                    .flatten();
                if let Some(fallback) = vertical_fallback {
                    warnings.push(format!(
                        "OpenType vert/vrt2 produced no glyph alternate for '{original}' \
                         (U+{:04X}) — using explicit {} geometric fallback",
                        u32::from(original),
                        fallback.as_str()
                    ));
                }
                let mini = if vertical_alternate {
                    &featured_mini
                } else {
                    &base_mini
                };
                let bounds = verb_bounds(mini.glyphs.iter().flat_map(|glyph| glyph.verbs.iter()))
                    .unwrap_or((
                        0.0,
                        0.0,
                        f64::from(mini.width.max(1.0)),
                        f64::from(mini.height.max(1.0)),
                    ));
                let ink_width = (bounds.2 - bounds.0).max(f64::EPSILON);
                let ink_height = (bounds.3 - bounds.1).max(f64::EPSILON);
                for glyph in &mini.glyphs {
                    let (local_x, glyph_y, local_verbs, rotated) = match vertical_fallback {
                        Some(VerticalFallback::Rotate) => {
                            let fitted_scale = (f64::from(column_advance) / ink_height)
                                .min(f64::from(advance) / ink_width)
                                .min(1.0);
                            let center_x = f64::from(column_advance) / 2.0;
                            let center_y = f64::from(cursor_y + advance / 2.0);
                            let source_center_x = (bounds.0 + bounds.2) / 2.0;
                            let source_center_y = (bounds.1 + bounds.3) / 2.0;
                            let rotate = |x: f64, y: f64| {
                                (
                                    center_x - (y - source_center_y) * fitted_scale,
                                    center_y + (x - source_center_x) * fitted_scale,
                                )
                            };
                            let (origin_x, origin_y) =
                                rotate(f64::from(glyph.x), f64::from(glyph.y));
                            (
                                origin_x as f32,
                                origin_y as f32,
                                map_verbs(&glyph.verbs, &rotate),
                                true,
                            )
                        }
                        fallback => {
                            let fitted_scale = (f64::from(column_advance) / ink_width)
                                .min(f64::from(advance) / ink_height)
                                .min(1.0);
                            let scaled_width = ink_width * fitted_scale;
                            let scaled_height = ink_height * fitted_scale;
                            let (target_left, target_top) = match (fallback, role) {
                                (Some(VerticalFallback::Offset), VerticalPunctuationRole::Stop) => {
                                    (
                                        f64::from(column_advance)
                                            - scaled_width
                                            - f64::from(column_advance) * 0.05,
                                        f64::from(cursor_y) + f64::from(advance) * 0.05,
                                    )
                                }
                                (
                                    Some(VerticalFallback::Offset),
                                    VerticalPunctuationRole::Small,
                                ) => (
                                    f64::from(column_advance)
                                        - scaled_width
                                        - f64::from(column_advance) * 0.1,
                                    f64::from(cursor_y) + f64::from(advance) * 0.1,
                                ),
                                _ => (
                                    (f64::from(column_advance) - scaled_width) / 2.0,
                                    f64::from(cursor_y)
                                        + (f64::from(advance) - scaled_height) / 2.0,
                                ),
                            };
                            let place = |x: f64, y: f64| {
                                (
                                    (x - bounds.0) * fitted_scale + target_left,
                                    (y - bounds.1) * fitted_scale + target_top,
                                )
                            };
                            let (origin_x, origin_y) =
                                place(f64::from(glyph.x), f64::from(glyph.y));
                            (
                                origin_x as f32,
                                origin_y as f32,
                                map_verbs(&glyph.verbs, &place),
                                false,
                            )
                        }
                    };
                    if vertical_alternate {
                        applied_vertical_alternate_glyphs += 1;
                    }
                    if vertical_fallback.is_some() {
                        geometric_fallback_glyphs += 1;
                    }
                    placed.push(Placed {
                        glyph_id: glyph.glyph_id,
                        column,
                        rotated,
                        tate_chu_yoko: false,
                        vertical_alternate,
                        vertical_fallback,
                        local_x,
                        y: glyph_y,
                        local_verbs,
                    });
                }
                cursor_y += advance;
                column_heights[column] = column_heights[column].max(cursor_y);
            }
            Segment::TateChuYoko(run) => {
                for c in run.chars() {
                    warn_uncovered(&mut warnings, c);
                }
                let mini = shape_horizontal(run.as_str())?;
                // A tate-chu-yoko run consumes exactly one vertical digit
                // cell. Real vmtx is honored when available; otherwise this
                // is the same deterministic 1em fallback as upright cells.
                let advance = run.chars().next().map(&cell_advance).unwrap_or(font_size);
                if cursor_y > 0.0 && cursor_y + advance > max_height_px {
                    column += 1;
                    cursor_y = 0.0;
                }
                ensure_column(&mut column_heights, column);

                let bounds = verb_bounds(mini.glyphs.iter().flat_map(|glyph| glyph.verbs.iter()))
                    .unwrap_or((
                        0.0,
                        0.0,
                        f64::from(mini.width.max(1.0)),
                        f64::from(mini.height.max(1.0)),
                    ));
                let ink_width = (bounds.2 - bounds.0).max(f64::EPSILON);
                let ink_height = (bounds.3 - bounds.1).max(f64::EPSILON);
                let fitted_scale = (f64::from(column_advance) / ink_width)
                    .min(f64::from(advance) / ink_height)
                    .min(1.0);
                let dx = (f64::from(column_advance) - ink_width * fitted_scale) / 2.0
                    - bounds.0 * fitted_scale;
                let dy = f64::from(cursor_y)
                    + (f64::from(advance) - ink_height * fitted_scale) / 2.0
                    - bounds.1 * fitted_scale;
                for glyph in &mini.glyphs {
                    let local_verbs = map_verbs(&glyph.verbs, &|x, y| {
                        (x * fitted_scale + dx, y * fitted_scale + dy)
                    });
                    placed.push(Placed {
                        glyph_id: glyph.glyph_id,
                        column,
                        rotated: false,
                        tate_chu_yoko: true,
                        vertical_alternate: false,
                        vertical_fallback: None,
                        local_x: (f64::from(glyph.x) * fitted_scale + dx) as f32,
                        y: (f64::from(glyph.y) * fitted_scale + dy) as f32,
                        local_verbs,
                    });
                }
                cursor_y += advance;
                column_heights[column] = column_heights[column].max(cursor_y);
            }
            Segment::Rotated(run) => {
                for c in run.chars() {
                    warn_uncovered(&mut warnings, c);
                }
                let mini = shape_horizontal(run.as_str())?;
                let advance = mini.full_width;
                if cursor_y > 0.0 && cursor_y + advance > max_height_px {
                    column += 1;
                    cursor_y = 0.0;
                }
                ensure_column(&mut column_heights, column);
                // 90° clockwise in y-down space: (x, y) → (-y, x), then the
                // rotated line box (thickness = mini.height) is centered in
                // the column and pushed down to the cursor.
                let rotated_x0 = column_advance / 2.0 + mini.height / 2.0;
                let dy = cursor_y;
                for glyph in &mini.glyphs {
                    let local_verbs = map_verbs(&glyph.verbs, &|x, y| {
                        (f64::from(rotated_x0) - y, f64::from(dy) + x)
                    });
                    placed.push(Placed {
                        glyph_id: glyph.glyph_id,
                        column,
                        rotated: true,
                        tate_chu_yoko: false,
                        vertical_alternate: false,
                        vertical_fallback: None,
                        local_x: rotated_x0 - glyph.y,
                        y: dy + glyph.x,
                        local_verbs,
                    });
                }
                cursor_y += advance;
                column_heights[column] = column_heights[column].max(cursor_y);
            }
        }
    }

    // Bake the right-to-left column progression: column 0 is rightmost.
    let column_count = column_heights.len();
    let column_left = |index: usize| -> f32 { (column_count - 1 - index) as f32 * column_advance };
    let glyphs = placed
        .into_iter()
        .map(|glyph| {
            let left = column_left(glyph.column);
            VerticalGlyph {
                glyph_id: glyph.glyph_id,
                x: left + glyph.local_x,
                y: glyph.y,
                column: glyph.column,
                rotated: glyph.rotated,
                tate_chu_yoko: glyph.tate_chu_yoko,
                vertical_alternate: glyph.vertical_alternate,
                vertical_fallback: glyph.vertical_fallback,
                verbs: map_verbs(&glyph.local_verbs, &|x, y| (x + f64::from(left), y)),
            }
        })
        .collect();
    let columns = column_heights
        .iter()
        .enumerate()
        .map(|(index, height)| VerticalColumn {
            index,
            x: column_left(index),
            height: *height,
        })
        .collect();
    let height = column_heights.iter().copied().fold(0f32, f32::max);
    let vertical_feature_strategy = match (
        applied_vertical_alternate_glyphs > 0,
        geometric_fallback_glyphs > 0,
    ) {
        (true, true) => VerticalFeatureStrategy::Mixed,
        (true, false) => VerticalFeatureStrategy::OpenTypeVertVrt2,
        (false, true) => VerticalFeatureStrategy::GeometricFallback,
        (false, false) => VerticalFeatureStrategy::NotApplicable,
    };
    let vertical_feature_application = if applied_vertical_alternate_glyphs > 0 {
        VerticalFeatureApplication::Applied
    } else if font_has_vert || font_has_vrt2 {
        VerticalFeatureApplication::AvailableNoSubstitution
    } else {
        VerticalFeatureApplication::AbsentInFont
    };

    Ok(VerticalShapedText {
        width: column_count as f32 * column_advance,
        height,
        column_count,
        column_advance,
        metrics_source,
        vertical_features: VerticalFeatureEvidence {
            font_has_vert,
            font_has_vrt2,
            application: vertical_feature_application,
            applied_glyphs: applied_vertical_alternate_glyphs,
            geometric_fallback_glyphs,
            strategy: vertical_feature_strategy,
        },
        glyphs,
        columns,
        warnings: warnings.ordered,
    })
}
