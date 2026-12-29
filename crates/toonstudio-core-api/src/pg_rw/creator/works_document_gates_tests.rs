#![forbid(unsafe_code)]

use std::collections::BTreeSet;

use serde_json::{json, Value};

use super::{
    assert_legacy_pigment_archive_transition, CHECK_RELEASE_TABLE_SQL,
    LEGACY_ARCHIVE_INVALID_CODE, NEXT_EPISODE_NO_SQL, SELECT_AUTHOR_FOR_RELEASE_SQL,
    SELECT_CHALLENGE_JOIN_SQL, SELECT_EXISTING_RELEASE_SQL, SELECT_NEXT_RELEASE_NO_SQL,
    SELECT_OWNED_SERIES_FOR_UPDATE_SQL, SELECT_PUB_RELEASE_ID_SQL, TOUCH_SERIES_SQL,
    INSERT_WORK_RELEASE_SQL,
};
use crate::pg_rw::creator::works_and_revisions::{
    merge_patch_into_locked_payload, LockedWorkRow, WorkUpdatePatch, PRUNE_OLD_REVISIONS_SQL,
};
use crate::pg_rw::creator::works_bg3d_linked_gates::{
    extract_linked_3d_pass_requirements, is_bg3d_image_blend_mode, parse_bg3d_artifact_source_uri,
    retained_bg3d_manifest_hashes, walk_bg3d_document_positions, NativeMainLineAdmission,
    BG3D_REF_INVALID_CODE, CHECK_BG3D_TABLE_SQL, COUNT_BG3D_ARTIFACTS_SQL,
    LINKED_3D_ASSET_INVALID_CODE, SELECT_BG3D_REV_SQL, SELECT_BG3D_VERSIONS_SQL,
    SELECT_LINKED_3D_ASSETS_SQL,
};
use crate::pg_rw::creator::works_public_draft_guard::{
    assert_public_draft_save_boundary, build_legacy_release_manifest, sanitize_release_doc,
    AUTHORING_READER_UPGRADE_REQUIRED_CODE, PUBLIC_DRAFT_PROJECTION_CAPABILITY,
    PUBLIC_DRAFT_PROJECTION_REQUIRED_CODE,
};
use crate::pg_rw::creator::{
    assert_naive_utc_sql, assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
    assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
};
use crate::pg_rw::PgRwError;

fn conflict_code(err: PgRwError) -> Option<String> {
    match err {
        PgRwError::Conflict { code, .. } => code,
        other => panic!("expected Conflict, got {other:?}"),
    }
}

fn mixbox_stroke(id: &str, extra: Value) -> Value {
    let mut base = json!({
        "id": id, "type": "draw", "kind": "freehand", "mode": "pen",
        "brushEnginePrograms": { "material": { "version": 1, "slots": { "pigment": "pigment-mixbox" } } }
    });
    if let (Some(bo), Some(eo)) = (base.as_object_mut(), extra.as_object()) {
        for (k, v) in eo { bo.insert(k.clone(), v.clone()); }
    }
    base
}

fn linked_v2_doc(page_id: &str, bundle_id: &str, el_id: &str, sha: &str, bs: u64, w: u64, h: u64) -> Value {
    let loc = format!("studio-opfs-cas:sha256:{sha}");
    let ch = format!("sha256:{sha}");
    json!({
        "pagesList": [{
            "id": page_id,
            "elements": [{ "id": el_id, "type": "image", "src": loc }],
            "linked3dRender": {
                "kind": "toonstudio.studio-linked-3d-render",
                "version": 2,
                "authority": "studio-project-linked-3d-pass-index",
                "links": [{
                    "bundleId": bundle_id, "shotId": "shot-1", "sourceShotId": null, "stageSourceHash": ch,
                    "layers": [{ "elementId": el_id, "role": "main-line" }], "corrections": [],
                    "passRevision": {
                        "revision": 1, "sourceHash": ch, "sceneHash": ch, "cameraHash": ch,
                        "baseGeometryHash": ch, "topologyHash": ch, "objectIdentityHash": ch,
                        "objectStableIds": ["obj/wall-1"], "passRootHash": ch,
                        "artifact": { "pass": "line", "role": "main-line", "contentHash": ch, "byteSize": bs, "mime": "image/png", "width": w, "height": h, "locator": loc }
                    }
                }]
            }
        }]
    })
}

#[test]
fn gate_series_challenge_and_release_sql_obey_pg17_hygiene() {
    let all = [
        (CHECK_BG3D_TABLE_SQL, 0), (SELECT_BG3D_VERSIONS_SQL, 1), (SELECT_BG3D_REV_SQL, 3),
        (COUNT_BG3D_ARTIFACTS_SQL, 3), (SELECT_LINKED_3D_ASSETS_SQL, 2),
        (SELECT_OWNED_SERIES_FOR_UPDATE_SQL, 1), (NEXT_EPISODE_NO_SQL, 1), (TOUCH_SERIES_SQL, 1),
        (SELECT_CHALLENGE_JOIN_SQL, 1), (CHECK_RELEASE_TABLE_SQL, 0),
        (SELECT_AUTHOR_FOR_RELEASE_SQL, 1), (SELECT_PUB_RELEASE_ID_SQL, 1),
        (SELECT_EXISTING_RELEASE_SQL, 3), (SELECT_NEXT_RELEASE_NO_SQL, 1),
        (INSERT_WORK_RELEASE_SQL, 7), (PRUNE_OLD_REVISIONS_SQL, 2),
    ];
    for (sql, params) in all {
        assert_no_runtime_ddl(sql);
        assert_no_bare_for_update_on_join(sql);
        assert_no_secret_or_object_path_projection(sql);
        assert_sequential_placeholders(sql, params);
    }
    assert!(SELECT_CHALLENGE_JOIN_SQL.contains(r#"COALESCE((timezone('UTC', now()) < "startsAt"), false)"#));
    assert!(SELECT_CHALLENGE_JOIN_SQL.contains(r#"COALESCE((timezone('UTC', now()) > "endsAt"), false)"#));
    assert!(NEXT_EPISODE_NO_SQL.contains(r#"MAX("episodeNo")::int8"#));
    assert_naive_utc_sql(TOUCH_SERIES_SQL);
    assert!(PRUNE_OLD_REVISIONS_SQL.contains("NOT EXISTS"));
    assert!(PRUNE_OLD_REVISIONS_SQL.contains(r#"public."creator_work_release""#));
}

#[test]
fn merge_patch_preserves_locked_row_fields_and_clears_explicit_nulls() {
    let locked = LockedWorkRow {
        title_id: Some("tid-locked".into()), title: "잠긴 제목".into(), description: "잠긴 설명".into(),
        cover: "cover-locked".into(), tags: json!(["a"]), format: "cuttoon".into(), pages: json!(["p0"]),
        doc: json!({ "pagesList": [{ "id": "p0", "elements": [] }] }), status: "published".into(),
        hidden: false, series_id: Some("s-locked".into()), episode_no: Some(5),
        challenge_id: Some("c-locked".into()), remix_from_id: Some("r-locked".into()),
    };
    let patch = WorkUpdatePatch {
        title: Some("새 제목".into()), series_id: Some(None), challenge_id: Some(Some("c-next".into())),
        reader_capabilities: vec!["cap-1".into()], ..Default::default()
    };
    let (merged, flags, caps) = merge_patch_into_locked_payload(&locked, patch);
    assert_eq!(merged.title, "새 제목");
    assert_eq!(merged.series_id, None);
    assert_eq!(merged.episode_no, Some(5));
    assert_eq!(merged.challenge_id.as_deref(), Some("c-next"));
    assert!(!flags.doc_provided && !flags.pages_provided && !flags.status_provided);
    assert!(flags.series_provided && flags.challenge_provided);
    assert_eq!(caps, vec!["cap-1".to_string()]);
}

#[test]
fn public_draft_save_boundary_raster_only_and_base64_checks() {
    let cap = vec![PUBLIC_DRAFT_PROJECTION_CAPABILITY.to_string()];
    let doc_with_proj = json!({
        "pagesList": [{ "id": "p1", "elements": [{ "id": "e1", "type": "stroke", "layerRole": "rough" }] }],
        "publicDraftProjection": { "version": 1, "choice": "exclude", "pages": [{ "pageId": "p1", "excludedElementIds": ["e1"] }], "masterExcludedElementIds": [] }
    });
    let doc_raster_ok = json!({
        "pagesList": [{ "id": "p1", "elements": [{ "id": "e1", "type": "stroke", "layerRole": "rough" }] }],
        "publicDraftProjection": { "version": 1, "choice": "exclude", "rasterOnly": true, "pages": [{ "pageId": "p1", "excludedElementIds": ["e1"] }], "masterExcludedElementIds": [] }
    });
    let doc_raster_stale = json!({
        "pagesList": [{ "id": "p1", "elements": [{ "id": "e1", "type": "stroke", "layerRole": "rough" }] }],
        "publicDraftProjection": { "version": 1, "choice": "exclude", "rasterOnly": true, "pages": [], "masterExcludedElementIds": [] }
    });
    // MAJOR/MINOR #6: rasterOnly라도 canonical snapshot 불일치 시 거부
    let sha = "a".repeat(64);
    let media_page = json!([format!("/api/creator/works/w1/media/pages/0/{sha}")]);
    let err = assert_public_draft_save_boundary("w1", &doc_raster_stale, &doc_raster_stale, &media_page, true, true, "published", "draft", &cap, true).unwrap_err();
    assert_eq!(conflict_code(err).as_deref(), Some(PUBLIC_DRAFT_PROJECTION_REQUIRED_CODE));
    // MINOR #7: 잘못된 base64 data URL 거부, 정상 base64 허용
    assert!(assert_public_draft_save_boundary("w1", &doc_raster_ok, &doc_raster_ok, &json!(["data:image/png;base64,!!!"]), true, true, "published", "draft", &cap, true).is_err());
    assert!(assert_public_draft_save_boundary("w1", &doc_raster_ok, &doc_raster_ok, &json!(["data:image/png;base64,AAEC"]), true, true, "published", "draft", &cap, true).is_ok());
    assert!(assert_public_draft_save_boundary("w1", &doc_raster_ok, &doc_raster_ok, &media_page, true, true, "published", "draft", &cap, true).is_ok());
    // capability 누락 / 위조 / 외부 URL
    let err = assert_public_draft_save_boundary("w1", &doc_with_proj, &doc_with_proj, &json!(["p0"]), true, true, "draft", "draft", &[], true).unwrap_err();
    assert_eq!(conflict_code(err).as_deref(), Some(AUTHORING_READER_UPGRADE_REQUIRED_CODE));
    let forged = json!({ "publicDraftRasterOnly": true, "pagesList": [] });
    assert_eq!(conflict_code(assert_public_draft_save_boundary("w1", &json!({}), &forged, &json!([]), false, true, "draft", "draft", &cap, true).unwrap_err()).as_deref(), Some(PUBLIC_DRAFT_PROJECTION_REQUIRED_CODE));
    assert!(assert_public_draft_save_boundary("w1", &doc_with_proj, &doc_with_proj, &json!(["https://evil.example/a.png"]), true, true, "published", "draft", &cap, true).is_err());
}

#[test]
fn release_manifest_projects_excluded_drafts_and_allowlists_fields() {
    let raw_exclude = json!({
        "comments": ["private"], "characterBible": { "secret": true }, "apiKey": "must-strip",
        "publishPack": { "profile": "webtoon", "aiUsage": "none", "disclosure": "none", "extra": "drop" },
        "aiProvenance": { "version": 1, "mode": "human", "rawPrompt": "drop", "unknownField": "drop" },
        "pagesList": [{
            "id": "p1", "review": { "assignee": "u2" }, "privateNotes": "secret",
            "elements": [{ "id": "rough-1", "type": "draw", "layerRole": "rough" }, { "id": "ink-1", "type": "draw", "layerRole": "line" }]
        }],
        "publicDraftProjection": { "version": 1, "choice": "exclude", "pages": [{ "pageId": "p1", "excludedElementIds": ["rough-1"] }], "masterExcludedElementIds": [] }
    });
    let clean = sanitize_release_doc(&raw_exclude).unwrap();
    assert!(clean.get("publicDraftProjection").is_none() && clean.get("comments").is_none() && clean.get("apiKey").is_none());
    let els = clean["pagesList"][0]["elements"].as_array().unwrap();
    assert_eq!(els.len(), 1);
    assert_eq!(els[0]["id"], "ink-1");
    assert!(clean["publishPack"].get("extra").is_none() && clean["aiProvenance"].get("unknownField").is_none() && clean["aiProvenance"].get("rawPrompt").is_none());

    let raw_raster = json!({
        "pagesList": [{ "id": "p1", "elements": [{ "id": "rough-1", "type": "draw", "layerRole": "rough" }] }],
        "community": { "kind": "webtoon", "extra": "drop" }, "extraTop": "drop",
        "publicDraftProjection": { "version": 1, "choice": "exclude", "rasterOnly": true, "pages": [{ "pageId": "p1", "excludedElementIds": ["rough-1"] }], "masterExcludedElementIds": [] }
    });
    let clean_r = sanitize_release_doc(&raw_raster).unwrap();
    assert_eq!(clean_r["publicDraftRasterOnly"], true);
    assert!(clean_r.get("pagesList").is_none() && clean_r.get("extraTop").is_none());

    let manifest = build_legacy_release_manifest("w1", "u1", "작가", "#000", 7, &json!({
        "title": "작품", "description": "설명", "cover": "", "tags": ["t"], "format": "cuttoon", "pages": ["p0"], "doc": raw_exclude
    }), "2026-12-30T00:00:00.000Z").unwrap();
    assert_eq!(manifest["version"], 1);
    assert_eq!(manifest["doc"]["pagesList"][0]["elements"].as_array().unwrap().len(), 1);
}

#[test]
fn legacy_pigment_archive_transition_validates_group_hidden_and_id_reuse() {
    let empty = BTreeSet::new();
    let before = json!({ "pagesList": [{ "id": "p1", "elements": [mixbox_stroke("s1", json!({}))], "groups": [] }] });
    let good_after = json!({
        "pagesList": [{
            "id": "p1",
            "groups": [{ "id": "g-arch", "hidden": true, "locked": true }],
            "elements": [
                mixbox_stroke("s1", json!({})),
                mixbox_stroke("a1", json!({ "hidden": true, "groupId": "g-arch", "legacyPigmentArchive": { "version": 1, "sourceElementId": "s1", "sourceIndex": 0 } }))
            ]
        }]
    });
    assert!(assert_legacy_pigment_archive_transition(&before, &good_after, &empty).is_ok());

    // hidden != true / unlock group / mixed non-archive in group / ID reuse 거부
    for bad in [
        json!({ "pagesList": [{ "id": "p1", "groups": [{ "id": "g-arch", "hidden": true, "locked": true }], "elements": [mixbox_stroke("s1", json!({})), mixbox_stroke("a1", json!({ "hidden": false, "groupId": "g-arch", "legacyPigmentArchive": { "version": 1, "sourceElementId": "s1", "sourceIndex": 0 } }))] }] }),
        json!({ "pagesList": [{ "id": "p1", "groups": [{ "id": "g-arch", "hidden": true, "locked": false }], "elements": [mixbox_stroke("s1", json!({})), mixbox_stroke("a1", json!({ "hidden": true, "groupId": "g-arch", "legacyPigmentArchive": { "version": 1, "sourceElementId": "s1", "sourceIndex": 0 } }))] }] }),
        json!({ "pagesList": [{ "id": "p1", "groups": [{ "id": "g-arch", "hidden": true, "locked": true }], "elements": [mixbox_stroke("s1", json!({ "groupId": "g-arch" })), mixbox_stroke("a1", json!({ "hidden": true, "groupId": "g-arch", "legacyPigmentArchive": { "version": 1, "sourceElementId": "s1", "sourceIndex": 0 } }))] }] }),
        json!({ "pagesList": [{ "id": "p1", "groups": [{ "id": "g-arch", "hidden": true, "locked": true }], "elements": [mixbox_stroke("s1", json!({ "hidden": true, "groupId": "g-arch", "legacyPigmentArchive": { "version": 1, "sourceElementId": "s1", "sourceIndex": 0 } }))] }] }),
    ] {
        let err = assert_legacy_pigment_archive_transition(&before, &bad, &empty).unwrap_err();
        assert_eq!(conflict_code(err).as_deref(), Some(LEGACY_ARCHIVE_INVALID_CODE));
    }
    // 변조/복원 정보 제거 차단
    let dropped_meta = json!({ "pagesList": [{ "id": "p1", "groups": [{ "id": "g-arch", "hidden": true, "locked": true }], "elements": [mixbox_stroke("s1", json!({})), mixbox_stroke("a1", json!({ "hidden": true, "groupId": "g-arch" }))] }] });
    assert_eq!(conflict_code(assert_legacy_pigment_archive_transition(&good_after, &dropped_meta, &empty).unwrap_err()).as_deref(), Some(LEGACY_ARCHIVE_INVALID_CODE));
}

#[test]
fn bg3d_recursive_walk_and_linked_3d_exact_receipt_binding() {
    let sha = "a".repeat(64);
    assert!(is_bg3d_image_blend_mode("normal") && is_bg3d_image_blend_mode("multiply") && !is_bg3d_image_blend_mode("bogus"));
    assert_eq!(parse_bg3d_artifact_source_uri(&format!("bg3d-lt-artifact://sha256/{sha}")).as_deref(), Some(format!("sha256:{sha}").as_str()));
    assert!(parse_bg3d_artifact_source_uri("bg3d-lt-artifact://sha256/bad").is_none());

    // MAJOR #4: pagesList 외부의 bg3dLtBundles, bare artifact URI, 잘못된 blendMode 모두 차단
    for bad_doc in [
        json!({ "orphan": { "bg3dLtBundles": { "bundles": [] } }, "pagesList": [] }),
        json!({ "pagesList": [{ "id": "p1", "elements": [{ "id": "x", "type": "image", "src": format!("bg3d-lt-artifact://sha256/{sha}") }] }] }),
        json!({ "pagesList": [{ "id": "p1", "elements": [{ "id": "i1", "type": "image", "blendMode": "invalid", "bg3dLtBundleId": "b1", "bg3dLtRole": "color", "bg3dLtRenderMode": "separated", "src": format!("bg3d-lt-artifact://sha256/{sha}"), "bg3dLtBundleReference": { "kind": "bg3d-sixpass-bundle", "bundleId": "b1", "renderRevisionId": "r1", "role": "color", "elementId": "i1", "manifestHash": format!("sha256:{sha}") } }] }] }),
    ] {
        assert_eq!(conflict_code(walk_bg3d_document_positions(&bad_doc).unwrap_err()).as_deref(), Some(BG3D_REF_INVALID_CODE));
    }
    assert!(retained_bg3d_manifest_hashes(&json!({ "pagesList": [] })).is_empty());

    // MAJOR #5: v2 영수증 쌍 검증 + unbound cover locator 차단 + (pageId,bundleId,elementId) 정확 바인딩 예외
    let doc = linked_v2_doc("p1", "b1", "el1", &sha, 1024, 64, 64);
    let reqs = extract_linked_3d_pass_requirements(&json!(""), &json!([]), &doc, &[]).unwrap();
    assert_eq!(reqs.len(), 1);
    assert_eq!(reqs[0].decoded_rgba_bytes, 64 * 64 * 4);
    // cover에 동일 해시의 고아 locator가 섞여 있으면 nativeAdmitted가 있어도 거부!
    let native = vec![NativeMainLineAdmission {
        page_id: "p1".into(), bundle_id: "b1".into(), element_id: "el1".into(),
        content_hash: format!("sha256:{sha}"), byte_size: 1024, width: 64, height: 64,
    }];
    assert!(extract_linked_3d_pass_requirements(&json!(""), &json!([]), &doc, &native).unwrap().is_empty());
    let orphan_err = extract_linked_3d_pass_requirements(&json!(format!("studio-opfs-cas:sha256:{sha}")), &json!([]), &doc, &native).unwrap_err();
    assert_eq!(conflict_code(orphan_err).as_deref(), Some(LINKED_3D_ASSET_INVALID_CODE));
    // 다른 bundleId 또는 byteSize 불일치 시 native exemption 금지
    let wrong_native = vec![NativeMainLineAdmission { bundle_id: "other".into(), ..native[0].clone() }];
    assert_eq!(extract_linked_3d_pass_requirements(&json!(""), &json!([]), &doc, &wrong_native).unwrap().len(), 1);
    let bad_size_native = vec![NativeMainLineAdmission { byte_size: 999, ..native[0].clone() }];
    assert_eq!(conflict_code(extract_linked_3d_pass_requirements(&json!(""), &json!([]), &doc, &bad_size_native).unwrap_err()).as_deref(), Some(LINKED_3D_ASSET_INVALID_CODE));
}
