#![forbid(unsafe_code)]

use std::net::TcpListener;
use std::sync::Arc;

use bytes::Bytes;
use serde_json::{json, Value};

use super::pg17::{
    request_pin, LoadedCaptureContext, LOCK_ACTOR_STATUS_FOR_SHARE_SQL,
    LOCK_COLLABORATOR_FOR_SHARE_SQL, LOCK_DRAFT_ROOM_FOR_SHARE_SQL,
    LOCK_PRODUCTION_PROJECT_FOR_SHARE_SQL, LOCK_WORK_FOR_SHARE_SQL, SELECT_REVIEW_STATUS_SQL,
};
use super::{evaluate_writer_room_capture, handle, matches_path, parse_capture_request};
use crate::aes_gcm::VerifiedSession;
use crate::config::{CoreRuntimeMode, ServerConfig};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::pg_read::PgReadSettings;
use crate::pg_rw::studio_project_graph::capture_attestation::VerifiedCaptureRow;
use crate::pg_rw::studio_project_graph::{assert_no_runtime_ddl, assert_sequential_placeholders};
use crate::pg_rw::PgRwPool;
use crate::pg_tls::PgConnectionMode;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::InMemoryStorage;

fn sample_script() -> Value {
    let panels: Vec<Value> = (0..60)
        .map(|i| {
            json!({
                "id": format!("panel-{i}"),
                "order": i,
                "sceneId": "scene",
                "shot": "중경",
                "action": format!("동작 {i}\n마지막 문단 {i}"),
                "characterIds": []
            })
        })
        .collect();
    json!({
        "version": 1,
        "stages": {
            "premise": { "text": "기획 첫 문단\n\n기획 마지막 문단", "characterIds": ["character"] },
            "synopsis": { "text": "시놉시스\n마지막 줄", "characterIds": [] },
            "episode-outline": { "title": "첫 회차", "summary": "회차 개요\n두 번째 문단", "characterIds": [] },
            "beats": { "items": [{ "id": "beat", "order": 0, "title": "비트", "summary": "비트 본문", "characterIds": [] }] },
            "scenes": { "items": [{ "id": "scene", "order": 0, "beatIds": ["beat"], "heading": "장면", "summary": "장면 본문", "location": "방", "time": "아침", "characterIds": [] }] },
            "panel-plan": { "items": panels },
            "dialogue-sfx": {
                "dialogue": [{ "id": "dialogue", "order": 0, "panelId": "panel-0", "characterId": "character", "text": "대사\n마지막 대사" }],
                "sfx": [{ "id": "sfx", "order": 0, "panelId": "panel-0", "presetId": null, "customText": "효과음", "style": { "emphasis": "normal", "scale": "medium" } }]
            }
        },
        "completion": {
            "premise": true,
            "synopsis": true,
            "episode-outline": true,
            "beats": true,
            "scenes": true,
            "panel-plan": true,
            "dialogue-sfx": false
        },
        "suggestions": []
    })
}

fn valid_query() -> String {
    let hash = "a".repeat(64);
    format!("productionProjectId=prod-1&submissionId=sub-1&projectId=proj-1&artifactId=art-1&revisionId=rev-1&rootGraphHash={hash}")
}

fn make_req(target: &str) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method: HttpMethod::Get,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![],
        body: Bytes::new(),
    }
}

fn ctx_user(id: &str) -> RequestContext {
    RequestContext {
        request_id: "req-wrc".into(),
        auth_user: Some(VerifiedSession {
            user_id: id.into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        }),
        auth_source: None,
    }
}

fn ctx_anon() -> RequestContext {
    RequestContext {
        request_id: "req-wrc".into(),
        auth_user: None,
        auth_source: None,
    }
}

fn assert_headers(headers: &[(String, String)]) {
    assert!(headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"));
    assert!(headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("referrer-policy") && v == "no-referrer"));
}

fn sample_loaded(writer_room: Option<Value>, with_evidence: bool) -> LoadedCaptureContext {
    let hash = "a".repeat(64);
    let subject = json!({
        "schemaVersion": 1,
        "workId": "work-1",
        "projectId": "proj-1",
        "artifactId": "art-1",
        "reviewId": "review-1",
        "revisionId": "rev-1",
        "rootGraphHash": hash,
    });
    let scope = json!({ "kind": "project", "id": "prod-1", "ancestors": [] });
    let mut sub = json!({
        "id": "sub-1",
        "projectId": "prod-1",
        "deliverableId": "deliv-1",
        "revisionRef": {
            "id": "rev-1",
            "digest": format!("sha256:{hash}"),
            "lineage": "narrative",
            "revision": 3,
            "createdAt": "2026-01-01T00:00:00.000Z"
        }
    });
    if with_evidence {
        sub.as_object_mut().unwrap().insert(
            "sourceEvidence".into(),
            json!({
                "documentRole": "story",
                "kind": "studio-review-capture",
                "version": 1,
                "taskId": "task-1",
                "sourceServerRevision": 3,
                "captureSequence": 7,
                "subject": subject,
                "scope": scope,
            }),
        );
    }
    let agg = json!({
        "modelVersion": 2,
        "projectId": "prod-1",
        "workId": "work-1",
        "revision": 5,
        "submissions": [sub],
        "deliverables": [{
            "id": "deliv-1",
            "projectId": "prod-1",
            "scope": scope,
        }],
        "tasks": [{
            "id": "task-1",
            "projectId": "prod-1",
            "outputDeliverableIds": ["deliv-1"]
        }]
    });
    let mut snapshot = json!({ "pagesList": [] });
    if let Some(wr) = writer_room {
        snapshot.as_object_mut().unwrap().insert("writerRoom".into(), wr);
    }
    let parsed_req = parse_capture_request(
        &make_req(&format!("/api/creator/works/work-1/writer-room-captures/review-1?{}", valid_query())),
        "work-1",
        "review-1",
    )
    .unwrap();
    LoadedCaptureContext {
        work_revision: 3,
        can_view: true,
        production_row: Some(("prod-1".into(), "work-1".into(), 5, agg)),
        captures: vec![VerifiedCaptureRow {
            subject: request_pin(&parsed_req),
            submission_id: "review-submission-1".into(),
            source_server_revision: 3,
            sequence: 7,
            source_snapshot: snapshot,
            page_rasters: Vec::new(),
            operation: json!({}),
            receipt: json!({}),
        }],
        review_statuses: vec!["open".into()],
    }
}

#[test]
fn validates_path_and_strict_query_rejecting_forbidden_or_duplicate_keys() {
    assert!(matches_path("/api/creator/works/work-1/writer-room-captures/review-1"));
    assert!(matches_path("/API//creator//works/Work_1//WRITER-ROOM-CAPTURES/Rev_1"));
    assert!(!matches_path("/api/creator/works/work-1/writer-room-captures"));

    let q = valid_query();
    assert!(parse_capture_request(
        &make_req(&format!("/api/creator/works/work-1/writer-room-captures/review-1?{q}")),
        "work-1",
        "review-1",
    )
    .is_ok());

    for bad_extra in ["schemaVersion=1", "workId=work-1", "reviewId=review-1", "extra=1"] {
        let err = parse_capture_request(
            &make_req(&format!(
                "/api/creator/works/work-1/writer-room-captures/review-1?{q}&{bad_extra}"
            )),
            "work-1",
            "review-1",
        )
        .unwrap_err();
        assert_eq!(err.status, 400, "must reject {bad_extra}");
        assert_headers(&err.headers);
    }
    let dup = parse_capture_request(
        &make_req(&format!(
            "/api/creator/works/work-1/writer-room-captures/review-1?{q}&submissionId=sub-2"
        )),
        "work-1",
        "review-1",
    )
    .unwrap_err();
    assert_eq!(dup.status, 400);
}

#[test]
fn enforces_403_auth_and_503_fail_closed_without_pg17() {
    let q = valid_query();
    let req = make_req(&format!("/api/creator/works/work-1/writer-room-captures/review-1?{q}"));
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test");

    let Err(err_403) = handle(&state, &req, &ctx_anon()) else {
        panic!("expected 403");
    };
    assert_eq!(err_403.status, 403);
    assert_headers(&err_403.headers);

    let Err(err_503) = handle(&state, &req, &ctx_user("u1")) else {
        panic!("expected 503");
    };
    assert_eq!(err_503.status, 503);
    assert_eq!(err_503.body["code"], "DATABASE_UNAVAILABLE");
    assert_headers(&err_503.headers);

    // Unreachable PG pool fails closed 503 without leaking DSN password.
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let dsn = format!(
        "{}://wrc_u:TopSecretWrcPw@127.0.0.1:{port}/toonstudio?sslmode=disable",
        "postgres"
    );
    let pool = Arc::new(
        PgRwPool::from_settings(&PgReadSettings {
            dsn,
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap(),
    );
    let cfg2 = ServerConfig::from_env_map(|_| None).unwrap();
    let mut pg_state = CoreState::with_storage(cfg2, Arc::new(InMemoryStorage::new()), "pg17-direct");
    pg_state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    pg_state.pg_rw = Some(pool);
    let Err(err_unreach) = handle(&pg_state, &req, &ctx_user("u1")) else {
        panic!("expected 503 on unreachable pg");
    };
    assert_eq!(err_unreach.status, 503);
    assert!(!err_unreach.body.to_string().contains("TopSecretWrcPw"));
    assert_headers(&err_unreach.headers);
}

#[test]
fn evaluates_available_unbound_missing_invalid_403_404_and_409_states() {
    let q = valid_query();
    let parsed = parse_capture_request(
        &make_req(&format!("/api/creator/works/work-1/writer-room-captures/review-1?{q}")),
        "work-1",
        "review-1",
    )
    .unwrap();
    let pin = request_pin(&parsed);

    // 1) available (7 stages + 60 panels)
    let ok = evaluate_writer_room_capture(&parsed, &sample_loaded(Some(sample_script()), true), &pin).unwrap();
    assert_eq!(ok["contract"], "studio-writer-room-capture-v1");
    assert_eq!(ok["status"], "available");
    assert_eq!(ok["sourceServerRevision"], 3);
    assert_eq!(ok["captureSequence"], 7);
    assert_eq!(ok["reviewStatus"], "open");
    assert_eq!(
        ok["writerRoom"]["stages"]["panel-plan"]["items"][59]["action"],
        "동작 59\n마지막 문단 59"
    );

    // 2) unbound
    let unbound = evaluate_writer_room_capture(&parsed, &sample_loaded(Some(sample_script()), false), &pin).unwrap();
    assert_eq!(unbound["status"], "unbound");
    assert!(unbound.get("writerRoom").is_none());

    // 3) missing
    let missing = evaluate_writer_room_capture(&parsed, &sample_loaded(None, true), &pin).unwrap();
    assert_eq!(missing["status"], "missing");

    // 4) invalid: bad version, extra field, duplicate ID
    let mut bad_ver = sample_script();
    bad_ver["version"] = json!(99);
    let mut extra_field = sample_script();
    extra_field.as_object_mut().unwrap().insert("extra".into(), json!("bad"));
    let mut dup_beat = sample_script();
    let beat = dup_beat["stages"]["beats"]["items"][0].clone();
    dup_beat["stages"]["beats"]["items"].as_array_mut().unwrap().push(beat);
    for invalid_doc in [bad_ver, extra_field, dup_beat] {
        let res = evaluate_writer_room_capture(&parsed, &sample_loaded(Some(invalid_doc), true), &pin).unwrap();
        assert_eq!(res["status"], "invalid");
        assert_eq!(res["reason"], "invalid-document");
        assert!(res.get("writerRoom").is_none());
    }

    // 5) invalid: byte-budget-exceeded
    let mut huge = sample_script();
    let big_items: Vec<Value> = (0..200)
        .map(|i| {
            json!({
                "id": format!("panel-big-{i}"),
                "order": i,
                "sceneId": "scene",
                "shot": "중경",
                "action": "가".repeat(4_000),
                "characterIds": []
            })
        })
        .collect();
    huge["stages"]["panel-plan"]["items"] = Value::Array(big_items);
    let res_huge = evaluate_writer_room_capture(&parsed, &sample_loaded(Some(huge), true), &pin).unwrap();
    assert_eq!(res_huge["status"], "invalid");
    assert_eq!(res_huge["reason"], "byte-budget-exceeded");

    // 6) 403 revoked view
    let mut revoked = sample_loaded(Some(sample_script()), true);
    revoked.can_view = false;
    assert_eq!(evaluate_writer_room_capture(&parsed, &revoked, &pin).unwrap_err().status, 403);

    // 7) 404 wrong hash or capture revision ahead of work revision
    let mut wrong_pin = pin.clone();
    wrong_pin.root_graph_hash = "f".repeat(64);
    assert_eq!(
        evaluate_writer_room_capture(&parsed, &sample_loaded(Some(sample_script()), true), &wrong_pin)
            .unwrap_err()
            .status,
        404
    );
    let mut ahead = sample_loaded(Some(sample_script()), true);
    ahead.work_revision = 2;
    assert_eq!(evaluate_writer_room_capture(&parsed, &ahead, &pin).unwrap_err().status, 404);

    // 8) 409 submission revision mismatch
    let mut mismatch = sample_loaded(Some(sample_script()), true);
    mismatch.production_row.as_mut().unwrap().3["submissions"][0]["revisionRef"]["revision"] = json!(99);
    let err_409 = evaluate_writer_room_capture(&parsed, &mismatch, &pin).unwrap_err();
    assert_eq!(err_409.status, 409);
    assert_eq!(err_409.body["code"], "studio_writer_room_submission_mismatch");
    assert_headers(&err_409.headers);
}

#[test]
fn enforces_pg17_sql_hygiene() {
    for (sql, n) in [
        (LOCK_WORK_FOR_SHARE_SQL, 1),
        (LOCK_COLLABORATOR_FOR_SHARE_SQL, 2),
        (LOCK_DRAFT_ROOM_FOR_SHARE_SQL, 1),
        (LOCK_ACTOR_STATUS_FOR_SHARE_SQL, 1),
        (LOCK_PRODUCTION_PROJECT_FOR_SHARE_SQL, 2),
        (SELECT_REVIEW_STATUS_SQL, 3),
    ] {
        assert_no_runtime_ddl(sql);
        assert_sequential_placeholders(sql, n);
    }
}
