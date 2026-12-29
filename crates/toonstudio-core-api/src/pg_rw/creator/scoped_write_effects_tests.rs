#![forbid(unsafe_code)]
use super::{
    admit_scoped_write_effects, project_scoped_authoring_document, scoped_entity_identity,
    scoped_entity_key, ParsedScopedTarget, ScopedEntityDecl, ScopedWriteContextData,
    ScopedWriteDeniedCode,
};
use std::collections::BTreeMap;
use super::*;
use serde_json::json;

fn sample_target(id: &str, page_id: &str, layer_id: Option<&str>, frame_id: Option<&str>) -> ParsedScopedTarget {
    ParsedScopedTarget {
        id: id.into(),
        page_id: page_id.into(),
        frame_id: frame_id.map(str::to_string),
        layer_id: layer_id.map(str::to_string),
        entities: vec![],
    }
}

fn doc_with(elements: Value, groups: Value) -> Value {
    json!({
        "title": "제목",
        "pagesList": [{
            "id": "p1",
            "bg": "#ffffff",
            "canvasH": 1200,
            "groups": groups,
            "elements": elements
        }]
    })
}

#[test]
fn group_key_round_trips_and_rejects_malformed() {
    let key = scoped_entity_key("group", "layer-1", Some("page:a")).expect("group key");
    assert_eq!(key, "group:6:page:a7:layer-1");
    let parsed = scoped_entity_identity(&key).expect("parse group");
    assert_eq!(parsed.kind, "group");
    assert_eq!(parsed.page_id.as_deref(), Some("page:a"));
    assert_eq!(parsed.id, "layer-1");
    assert!(scoped_entity_identity("group:6:page:a9:page-root").is_none());
    assert!(scoped_entity_identity("stroke:bad id").is_none());
}

#[test]
fn scoped_edit_allows_owned_change_and_creation_and_blocks_outside_or_render_leak() {
    let before = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "s1", "type": "draw", "groupId": "g1", "points": [10, 10, 20, 20] },
            { "id": "e2", "type": "text", "x": 0, "y": 0, "width": 100, "fontSize": 16 }
        ]),
        json!([{ "id": "g1", "name": "선화" }]),
    ))
    .expect("before");
    let after_ok = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "s1", "type": "draw", "groupId": "g1", "points": [10, 10, 30, 30] },
            { "id": "s2", "type": "draw", "groupId": "g1", "points": [12, 12, 18, 18] },
            { "id": "e2", "type": "text", "x": 0, "y": 0, "width": 100, "fontSize": 16 }
        ]),
        json!([{ "id": "g1", "name": "선화" }]),
    ))
    .expect("after ok");
    let target = sample_target("t1", "p1", Some("g1"), None);
    let ownership = BTreeMap::from([("stroke:s1".into(), "t1".into())]);
    let ctx = ScopedWriteContextData {
        policy_version: 1,
        grant_ids: vec!["gr1".into()],
        creations: vec![ScopedEntityDecl {
            kind: "stroke".into(),
            id: "s2".into(),
            target_id: "t1".into(),
        }],
        restorations: vec![],
    };
    let admitted = admit_scoped_write_effects(&before, &after_ok, &ctx, std::slice::from_ref(&target), &ownership, None)
        .expect("allowed creation + edit");
    assert_eq!(admitted.created.len(), 1);
    assert_eq!(admitted.target_ids, vec!["t1"]);

    // e2(소유 밖)가 변경되면 Scope 거부.
    let after_outside = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "s1", "type": "draw", "groupId": "g1", "points": [10, 10, 20, 20] },
            { "id": "e2", "type": "text", "x": 5, "y": 0, "width": 100, "fontSize": 16 }
        ]),
        json!([{ "id": "g1", "name": "선화" }]),
    ))
    .expect("after outside");
    let empty_ctx = ScopedWriteContextData {
        policy_version: 1,
        grant_ids: vec!["gr1".into()],
        creations: vec![],
        restorations: vec![],
    };
    assert_eq!(
        admit_scoped_write_effects(&before, &after_outside, &empty_ctx, std::slice::from_ref(&target), &ownership, None),
        Err(ScopedWriteDeniedCode::Scope)
    );

    // 같은 그룹의 클리핑 소비자를 건드리면 Ambiguous 거부.
    let before_clip = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "s1", "type": "draw", "groupId": "g1", "points": [10, 10, 20, 20] },
            { "id": "e2", "type": "text", "groupId": "g1", "x": 0, "y": 0, "width": 100, "fontSize": 16, "clipBelow": true }
        ]),
        json!([{ "id": "g1", "name": "선화" }]),
    ))
    .expect("before clip");
    let after_clip = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "s1", "type": "draw", "groupId": "g1", "points": [10, 10, 25, 25] },
            { "id": "e2", "type": "text", "groupId": "g1", "x": 0, "y": 0, "width": 100, "fontSize": 16, "clipBelow": true }
        ]),
        json!([{ "id": "g1", "name": "선화" }]),
    ))
    .expect("after clip");
    assert_eq!(
        admit_scoped_write_effects(&before_clip, &after_clip, &empty_ctx, &[target], &ownership, None),
        Err(ScopedWriteDeniedCode::Ambiguous)
    );
}

#[test]
fn mapped_full_allows_metadata_only_and_blocks_controlled_target_edit() {
    let before = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "s1", "type": "draw", "groupId": "g1", "points": [10, 10, 20, 20] },
            { "id": "s_free", "type": "draw", "points": [0, 0, 5, 5] }
        ]),
        json!([{ "id": "g1", "name": "선화" }]),
    ))
    .expect("before");
    let mut meta_doc = doc_with(
        json!([
            { "id": "s1", "type": "draw", "groupId": "g1", "points": [10, 10, 20, 20] },
            { "id": "s_free", "type": "draw", "points": [0, 0, 9, 9] }
        ]),
        json!([{ "id": "g1", "name": "선화" }]),
    );
    meta_doc["title"] = json!("바뀐 제목");
    let after_ok = project_scoped_authoring_document(&meta_doc).expect("after ok");
    let controlled = vec![sample_target("t1", "p1", Some("g1"), None)];
    let ownership = BTreeMap::from([("stroke:s1".into(), "t1".into())]);
    let ctx = ScopedWriteContextData {
        policy_version: 1,
        grant_ids: vec![],
        creations: vec![],
        restorations: vec![],
    };
    assert!(admit_scoped_write_effects(
        &before,
        &after_ok,
        &ctx,
        &[],
        &ownership,
        Some(&controlled)
    )
    .is_ok());

    let after_bad = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "s1", "type": "draw", "groupId": "g1", "points": [10, 10, 99, 99] },
            { "id": "s_free", "type": "draw", "points": [0, 0, 5, 5] }
        ]),
        json!([{ "id": "g1", "name": "선화" }]),
    ))
    .expect("after bad");
    assert_eq!(
        admit_scoped_write_effects(
            &before,
            &after_bad,
            &ctx,
            &[],
            &ownership,
            Some(&controlled)
        ),
        Err(ScopedWriteDeniedCode::Scope)
    );
}

#[test]
fn restoration_entity_order_and_anchor_frame_guards_match_contract() {
    let mut before = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "f1", "type": "frame", "x": 0, "y": 0, "width": 400, "height": 400 },
            { "id": "s1", "type": "draw", "groupId": "g1", "frameClipId": "f1", "points": [10, 10, 30, 30] },
            { "id": "s_out", "type": "draw", "points": [1, 1, 2, 2] }
        ]),
        json!([{ "id": "g1", "name": "컷1" }]),
    ))
    .expect("before");
    before.entities.get_mut("stroke:s1").expect("s1").deleted = true;
    let after_restore = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "f1", "type": "frame", "x": 0, "y": 0, "width": 400, "height": 400 },
            { "id": "s1", "type": "draw", "groupId": "g1", "frameClipId": "f1", "points": [10, 10, 30, 30] },
            { "id": "s_out", "type": "draw", "points": [1, 1, 2, 2] }
        ]),
        json!([{ "id": "g1", "name": "컷1" }]),
    ))
    .expect("after restore");
    let target = sample_target("t1", "p1", Some("g1"), Some("f1"));
    let ownership = BTreeMap::from([("stroke:s1".into(), "t1".into())]);
    let empty_ctx = ScopedWriteContextData {
        policy_version: 1,
        grant_ids: vec!["gr1".into()],
        creations: vec![],
        restorations: vec![],
    };
    assert_eq!(
        admit_scoped_write_effects(&before, &after_restore, &empty_ctx, std::slice::from_ref(&target), &ownership, None),
        Err(ScopedWriteDeniedCode::Context)
    );
    let restore_ctx = ScopedWriteContextData {
        restorations: vec![ScopedEntityDecl {
            kind: "stroke".into(),
            id: "s1".into(),
            target_id: "t1".into(),
        }],
        ..empty_ctx.clone()
    };
    assert!(admit_scoped_write_effects(
        &before,
        &after_restore,
        &restore_ctx,
        std::slice::from_ref(&target),
        &ownership,
        None
    )
    .is_ok());

    // 앵커 프레임(f1) 이동·크기 변경은 Ambiguous(mapped_full) / Scope로 거부.
    let after_frame_move = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "f1", "type": "frame", "x": 10, "y": 0, "width": 400, "height": 400 },
            { "id": "s1", "type": "draw", "groupId": "g1", "frameClipId": "f1", "points": [10, 10, 30, 30] },
            { "id": "s_out", "type": "draw", "points": [1, 1, 2, 2] }
        ]),
        json!([{ "id": "g1", "name": "컷1" }]),
    ))
    .expect("after frame move");
    assert_eq!(
        admit_scoped_write_effects(
            &after_restore,
            &after_frame_move,
            &empty_ctx,
            &[],
            &ownership,
            Some(std::slice::from_ref(&target))
        ),
        Err(ScopedWriteDeniedCode::Ambiguous)
    );

    // 외부 요소(f1, s_out)의 상대 순서 뒤집기는 Scope 거부.
    let after_reorder = project_scoped_authoring_document(&doc_with(
        json!([
            { "id": "s_out", "type": "draw", "points": [1, 1, 2, 2] },
            { "id": "f1", "type": "frame", "x": 0, "y": 0, "width": 400, "height": 400 },
            { "id": "s1", "type": "draw", "groupId": "g1", "frameClipId": "f1", "points": [10, 10, 30, 30] }
        ]),
        json!([{ "id": "g1", "name": "컷1" }]),
    ))
    .expect("after reorder");
    assert_eq!(
        admit_scoped_write_effects(
            &after_restore,
            &after_reorder,
            &empty_ctx,
            &[target],
            &ownership,
            None
        ),
        Err(ScopedWriteDeniedCode::Scope)
    );
}
