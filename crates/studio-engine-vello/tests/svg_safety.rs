use studio_engine_vello::verify_svg_safety;

#[test]
fn xml_audit_rejects_event_spacing_external_resources_and_malformed_documents() {
    for source in [
        r#"<svg onload = "alert(1)"></svg>"#,
        r#"<svg><path onclick="alert(1)" /></svg>"#,
        r#"<svg><image href="https://example.invalid/image.png" /></svg>"#,
        r#"<svg><path fill="url(https://example.invalid/a.svg#x)" /></svg>"#,
        r#"<svg><path style="fill:url(https://example.invalid/a.svg#x)" /></svg>"#,
        r#"<svg><g></svg>"#,
        r#"<svg xmlns="https://example.invalid"></svg>"#,
        r#"<?xml-stylesheet href="https://example.invalid/a.css"?><svg/>"#,
        r#"<!DOCTYPE svg><svg/>"#,
    ] {
        let report = verify_svg_safety(source);
        assert!(!report.safe, "unsafe SVG accepted: {source}");
        assert!(!report.issues.is_empty());
    }
}

#[test]
fn static_text_and_local_paints_are_parsed_and_background_is_structural() {
    let source = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -4 120 80"><defs><linearGradient id="paint"><stop offset="0" stop-color="#fff" /></linearGradient></defs><rect x="-2" y="-4" width="120" height="80" fill="url(#paint)"/><text x="2" y="12">한글🙂</text></svg>"##;
    let report = verify_svg_safety(source);
    assert!(report.safe, "{:?}", report.issues);
    assert_eq!(report.element_count, 6);
    assert_eq!(report.max_depth, 4);
    assert_eq!(report.local_reference_count, 1);
    assert!(!report.has_transparent_background);
    assert!(verify_svg_safety("<svg><text>한글🙂</text></svg>").safe);
}
