use studio_engine_vello::{
    compute_balloon_safe_zone, compute_balloon_tail_anchor, layout_balloon_batch,
    verify_svg_safety, BalloonLayoutItemInput, BalloonShapeKind, BalloonWritingMode,
};

fn make_item(
    id: &str,
    shape: BalloonShapeKind,
    writing_mode: BalloonWritingMode,
    text: &str,
) -> BalloonLayoutItemInput {
    BalloonLayoutItemInput {
        id: id.to_string(),
        shape,
        emotion: "action".to_string(),
        writing_mode,
        text: text.to_string(),
        x: 40.0,
        y: 60.0,
        width: 220.0,
        height: 150.0,
        font_size: 20.0,
        min_font_size: 10.0,
        max_font_size: 36.0,
        padding_px: 12.0,
        tail_thickness: 40.0,
        tail_target: Some([150.0, 290.0]),
        spike_depth_px: 18.0,
        squircle_exponent: 4.0,
        num_points: 20,
    }
}

#[test]
fn safe_zone_insets_account_for_shout_spikes_vs_rectangle() {
    let rect = make_item(
        "r",
        BalloonShapeKind::Rectangle,
        BalloonWritingMode::Horizontal,
        "테스트",
    );
    let shout = make_item(
        "s",
        BalloonShapeKind::Shout,
        BalloonWritingMode::Horizontal,
        "크아악!",
    );
    let rz = compute_balloon_safe_zone(&rect);
    let sz = compute_balloon_safe_zone(&shout);
    assert!(
        sz.width < rz.width,
        "외침 말풍선 가시 여백 때문에 세이프존 너비가 더 좁아야 함"
    );
    assert!(sz.height < rz.height);
    assert!(sz.inset_x > rz.inset_x);
}

#[test]
fn tail_anchor_projects_onto_outer_contour_across_shapes() {
    for shape in [
        BalloonShapeKind::Ellipse,
        BalloonShapeKind::Rectangle,
        BalloonShapeKind::Squircle,
        BalloonShapeKind::Shout,
        BalloonShapeKind::Thought,
        BalloonShapeKind::SelfTalk,
    ] {
        let item = make_item("b1", shape, BalloonWritingMode::Horizontal, "안녕!");
        let anchor = compute_balloon_tail_anchor(&item, [150.0, 310.0]);
        assert!(anchor.svg_path_d.starts_with("M "));
        assert!(anchor.svg_path_d.ends_with(" Z"));
        assert!((anchor.tip[0] - 150.0).abs() < 1e-4);
        assert!((anchor.tip[1] - 310.0).abs() < 1e-4);
        // 말풍선 중심 y = 60 + 75 = 135; 아래쪽 꼬리(y=310) 투영점은 중심 아래에 위치해야 함
        assert!(
            anchor.contour_anchor[1] > 135.0 && anchor.contour_anchor[1] <= 210.5,
            "shape {shape:?} anchor y={}",
            anchor.contour_anchor[1]
        );
    }
}

#[test]
fn batch_layout_fits_korean_horizontal_and_vertical_and_is_deterministic() {
    let inputs = vec![
        make_item(
            "h-long",
            BalloonShapeKind::Squircle,
            BalloonWritingMode::Horizontal,
            "이것은 웹툰 세이프존 안에서 자동으로 줄바꿈되고 필요 시 글자 크기도 안전하게 맞춰지는 긴 한국어 대사입니다.",
        ),
        make_item(
            "v-short",
            BalloonShapeKind::Ellipse,
            BalloonWritingMode::Vertical,
            "세로쓰기 대사\n두번째줄",
        ),
    ];

    let r1 = layout_balloon_batch(&inputs, None).expect("배치 레이아웃 성공");
    let r2 = layout_balloon_batch(&inputs, None).expect("재실행 결정적 성공");

    assert_eq!(r1.profile.total_items, 2);
    assert_eq!(r1.profile.horizontal_count, 1);
    assert_eq!(r1.profile.vertical_count, 1);
    assert!(r1.profile.total_lines >= 4);
    assert_eq!(r1.batch_snapshot_hash_hex, r2.batch_snapshot_hash_hex);
    assert!(r1.items[0].fitted_font_size <= 20.0);
    assert!(r1.items[1].column_count >= 2);
    assert!(r1.items[0].body_svg_path_d.starts_with("M "));
    assert!(r1.items[0].tail_anchor.is_some());
}

#[test]
fn verify_svg_safety_rejects_scripts_and_recognizes_transparent_svg() {
    let clean = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 150"><path d="M 10 10 L 200 10 L 110 140 Z" fill="#ffffff" stroke="#111827" stroke-width="2"/></svg>"##;
    let ok = verify_svg_safety(clean);
    assert!(ok.safe, "clean svg rejected: {:?}", ok);
    assert!(ok.has_transparent_background);
    assert_eq!(ok.snapshot_hash_hex.len(), 16);

    let xss = r##"<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>"##;
    let blocked = verify_svg_safety(xss);
    assert!(!blocked.safe);
    assert!(!blocked.issues.is_empty());
}

#[test]
fn batch_layout_uses_real_parley_and_harfrust_shaper_when_font_supplied() {
    let font_path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/corpus/text/fonts/Roboto-Regular.ttf"
    );
    let font = std::fs::read(font_path).expect("Roboto test font present");
    let inputs = vec![
        make_item(
            "parley-h",
            BalloonShapeKind::Ellipse,
            BalloonWritingMode::Horizontal,
            "Hello ToonStudio batch layout with auto safe zone shrink fitting!",
        ),
        make_item(
            "harfrust-v",
            BalloonShapeKind::Rectangle,
            BalloonWritingMode::Vertical,
            "AB 12\nCD",
        ),
    ];

    let out = layout_balloon_batch(&inputs, Some(&font)).expect("real font batch shaping succeeds");
    assert!(out.profile.used_font_shaper);
    assert_eq!(out.profile.total_items, 2);
    assert!(out.profile.total_glyphs >= 10);
    assert!(out.items[0].measured_width > 0.0);
    assert!(out.items[0].fitted_font_size <= 20.0);
    assert!(out.items[1].glyph_count >= 4);
}

#[test]
fn batch_rejects_non_finite_geometry_and_duplicate_ids() {
    let mut item = make_item(
        "one",
        BalloonShapeKind::Ellipse,
        BalloonWritingMode::Horizontal,
        "안녕",
    );
    item.width = f32::NAN;
    assert!(layout_balloon_batch(&[item.clone()], None).is_err());
    item.width = 220.0;
    assert!(layout_balloon_batch(&[item.clone(), item.clone()], None).is_err());
    item.tail_target = Some([f32::INFINITY, 1.0]);
    assert!(layout_balloon_batch(&[item], None).is_err());
}

#[test]
fn ellipse_tail_uses_the_target_ray_and_tail_changes_snapshot() {
    let mut item = make_item(
        "one",
        BalloonShapeKind::Ellipse,
        BalloonWritingMode::Horizontal,
        "안녕",
    );
    let tip = [400.0, 200.0];
    let anchor = compute_balloon_tail_anchor(&item, tip);
    let center = [150.0, 135.0];
    let ax = anchor.contour_anchor[0] - center[0];
    let ay = anchor.contour_anchor[1] - center[1];
    assert!((ax * (tip[1] - center[1]) - ay * (tip[0] - center[0])).abs() < 0.01);
    assert!(((ax / 110.0).powi(2) + (ay / 75.0).powi(2) - 1.0).abs() < 1e-5);
    let first = layout_balloon_batch(&[item.clone()], None).unwrap();
    item.tail_target = Some(tip);
    let second = layout_balloon_batch(&[item], None).unwrap();
    assert_ne!(
        first.batch_snapshot_hash_hex,
        second.batch_snapshot_hash_hex
    );
}
