#![forbid(unsafe_code)]
//! `studio-project-graph` PG17 fail-closed · `//` 슬래시 정규화 · `scrypt` · `0083` 쿼럼 · `0116` 획 검증 테스트.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::pg17::handle as pg17_handle;
use super::pg17_compat_policy::evaluate_pg_policy_json;
use super::{handle_pg17_core, matches_path, CACHE_PRIVATE_NO_STORE};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::pg_rw::auth::password::{
    hash_password as scrypt_hash_password, verify_password as scrypt_verify_password,
};
use crate::pg_rw::studio_project_graph::reviews_and_policy::{
    validate_review_comment_strokes, StudioReviewPolicyRecord, StudioReviewPolicyVote,
};
use crate::pg_rw::studio_project_graph::world_and_sessions::OpenAcousticSessionInput;
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::server::RealtimeHub;
use crate::realtime::sio::sink::ClientSink;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, AuthSource, RequestContext};

fn test_state() -> CoreState {
    CoreState::new(ServerConfig::from_env_map(|_| None).expect("default config"))
}

fn ctx_with(uid: Option<&str>, src: Option<AuthSource>) -> RequestContext {
    RequestContext {
        request_id: "req-pg17-test".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: src,
    }
}

fn make_req(method: HttpMethod, target: &str, headers: &[(&str, &str)], body: Value) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let bytes = if body.is_null() {
        Bytes::new()
    } else {
        Bytes::from(serde_json::to_vec(&body).expect("json body"))
    };
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), (*v).into()))
            .collect(),
        body: bytes,
    }
}

fn err_cache_control(err: &ApiError) -> Option<&str> {
    err.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
        .map(|(_, v)| v.as_str())
}

#[test]
fn matches_path_collapses_double_slashes_and_preserves_case_insensitive_keywords() {
    for p in [
        "//api//Studio-Project-Graph//projects/Proj_1/compatibility-reports",
        "/api/STUDIO-PROJECT-GRAPH/reviews/Rev_1/policy/commands",
        "//api/studio-project-graph//version-shares/TokAbC_0123456789",
        "/api/studio-project-graph//works/Work_1/acoustic/zones/Zone_1/door",
        "//api//studio-project-graph//works/Work_1/acoustic/conversations/propose",
    ] {
        assert!(matches_path(p), "expected match for {p}");
    }
    for p in [
        "/api/studio-project-graph/projects/p1",
        "//api//studio-project-graph//artifacts/a1/revisions",
        "/api/studio-project-graph/reviews/rv1",
    ] {
        assert!(!matches_path(p), "must not match {p}");
    }
}

#[test]
fn pg17_fails_closed_503_with_no_store_when_pg_rw_is_absent() {
    let state = test_state();
    assert!(state.pg_rw.is_none());
    let u1_cookie = ctx_with(Some("u1"), Some(AuthSource::Cookie));

    for (method, path) in [
        (HttpMethod::Get, "/api/studio-project-graph/projects/p1/compatibility-reports"),
        (HttpMethod::Post, "//api//STUDIO-PROJECT-GRAPH//projects/p1/compatibility-reports"),
        (HttpMethod::Get, "/api/studio-project-graph/reviews/rv1/policy"),
        (HttpMethod::Post, "/api/studio-project-graph/artifacts/a1/manuscript-snapshots"),
        (HttpMethod::Get, "//api//studio-project-graph//version-shares/shareToken_0123456789"),
        (HttpMethod::Get, "/api/studio-project-graph/works/w1/space-poll?world=main"),
        (HttpMethod::Post, "/api/studio-project-graph/works/w1/world/publish"),
        (HttpMethod::Get, "/api/studio-project-graph/works/w1/acoustic/zones/z1/door"),
        (HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/door"),
        (HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/sessions/open"),
        (HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/sessions/close"),
        (HttpMethod::Post, "/api/studio-project-graph/works/w1/acoustic/conversations/propose"),
    ] {
        let Err(err) = pg17_handle(&state, &make_req(method, path, &[], Value::Null), &u1_cookie, None) else {
            panic!("expected 503 ApiError for {path}");
        };
        assert_eq!(err.status, 503, "expected 503 for {path}");
        assert_eq!(err.body["code"], json!("DATABASE_UNAVAILABLE"));
        assert_eq!(err_cache_control(&err), Some(CACHE_PRIVATE_NO_STORE));
    }
}

#[test]
fn pg17_core_fails_closed_503_with_no_store_when_pg_rw_is_absent() {
    let disabled_state = test_state();
    let u1_cookie = ctx_with(Some("u1"), Some(AuthSource::Cookie));
    assert!(matches!(
        handle_pg17_core(
            &disabled_state,
            &make_req(HttpMethod::Get, "/api/studio-project-graph/projects/p1", &[], Value::Null),
            &u1_cookie,
        ),
        Ok(None)
    ));

    let mut cfg = ServerConfig::from_env_map(|_| None).expect("default config");
    cfg.rust_pg17_domains.insert("studio-project-graph".into());
    let state = CoreState::new(cfg);
    assert!(state.pg_rw.is_none());

    for (method, path) in [
        (HttpMethod::Post, "/api/studio-project-graph/projects"),
        (HttpMethod::Get, "/api/studio-project-graph/projects/p1"),
        (HttpMethod::Get, "/api/studio-project-graph/works/w1/project"),
        (HttpMethod::Post, "/api/studio-project-graph/projects/p1/artifacts"),
        (HttpMethod::Post, "/api/studio-project-graph/projects/p1/blobs"),
        (HttpMethod::Get, "/api/studio-project-graph/artifacts/a1/revisions"),
        (HttpMethod::Post, "/api/studio-project-graph/artifacts/a1/revisions"),
        (HttpMethod::Get, "/api/studio-project-graph/artifacts/a1/conflicts"),
        (HttpMethod::Post, "/api/studio-project-graph/artifacts/a1/conflict-copies"),
        (HttpMethod::Post, "/api/studio-project-graph/artifacts/a1/revisions/r1/restore"),
        (HttpMethod::Get, "/api/studio-project-graph/artifacts/a1/reviews"),
        (HttpMethod::Post, "/api/studio-project-graph/artifacts/a1/reviews"),
        (HttpMethod::Get, "/api/studio-project-graph/reviews/rv1"),
        (HttpMethod::Post, "/api/studio-project-graph/reviews/rv1/decision"),
        (HttpMethod::Post, "/api/studio-project-graph/reviews/rv1/reviewers"),
        (HttpMethod::Post, "/api/studio-project-graph/reviews/rv1/comments"),
        (HttpMethod::Post, "/api/studio-project-graph/review-comments/c1/resolve"),
        (HttpMethod::Post, "/api/studio-project-graph/review-comments/c1/reopen"),
    ] {
        let Err(err) = handle_pg17_core(&state, &make_req(method, path, &[], Value::Null), &u1_cookie) else {
            panic!("expected 503 ApiError for {path}");
        };
        assert_eq!(err.status, 503, "expected 503 for {path}");
        assert_eq!(err.body["code"], json!("DATABASE_UNAVAILABLE"));
        assert_eq!(err_cache_control(&err), Some(CACHE_PRIVATE_NO_STORE));
    }
    assert!(matches!(
        handle_pg17_core(&state, &make_req(HttpMethod::Get, "/api/other/x", &[], Value::Null), &u1_cookie),
        Ok(None)
    ));
}

#[test]
fn scrypt_version_share_password_roundtrip_and_zero_plaintext_match() {
    let pw = crate::crypto::hex_encode(&crate::crypto::random_bytes(16).expect("entropy"));
    let wrong_pw = format!("{pw}-wrong");
    let encoded = scrypt_hash_password(&pw).expect("scrypt hash");
    assert!(encoded.starts_with("scrypt$v2$"));
    assert!(!encoded.contains(&pw));
    assert!(scrypt_verify_password(&pw, Some(&encoded)).valid);
    assert!(!scrypt_verify_password(&wrong_pw, Some(&encoded)).valid);
    assert!(!scrypt_verify_password(&pw, Some("hmac-sha256$bad$format")).valid);
}

#[test]
fn review_policy_0083_quorum_enforces_sequential_order_and_access_current() {
    let make_record = |votes: Vec<StudioReviewPolicyVote>| StudioReviewPolicyRecord {
        review_id: "rv-1".into(),
        artifact_id: "a-1".into(),
        revision_id: "rev-1".into(),
        root_graph_hash: "a".repeat(64),
        policy_version: 1,
        state_version: 5,
        definition: json!({
            "mode": "sequential",
            "groups": [
                { "id": "g1", "label": "1차", "reviewerIds": ["u1"], "requiredApprovals": 1 },
                { "id": "g2", "label": "2차", "reviewerIds": ["u2"], "requiredApprovals": 1 }
            ]
        }),
        configured_by: "owner".into(),
        configured_at: "2026-12-01T00:00:00.000Z".into(),
        votes,
    };

    // 2차 승인이 1차보다 stateVersion이 낮으면 stale로 취급되어 satisfied=false.
    let stale_rec = make_record(vec![
        StudioReviewPolicyVote {
            actor_id: "u1".into(),
            state_version: 3,
            payload: json!({ "groupId": "g1", "decision": "approve", "note": "ok" }),
            created_at: "2026-12-01T00:01:00.000Z".into(),
            access_current: true,
        },
        StudioReviewPolicyVote {
            actor_id: "u2".into(),
            state_version: 2,
            payload: json!({ "groupId": "g2", "decision": "approve", "note": "early" }),
            created_at: "2026-12-01T00:00:30.000Z".into(),
            access_current: true,
        },
    ]);
    let ev1 = evaluate_pg_policy_json(&stale_rec).expect("evaluated");
    assert_eq!(ev1["satisfied"], json!(false));
    assert_eq!(ev1["groups"][1]["staleVoterIds"], json!(["u2"]));

    // 권한 회수된 투표(access_current=false)는 정족수에 포함되지 않는다.
    let revoked_rec = make_record(vec![
        StudioReviewPolicyVote {
            actor_id: "u1".into(),
            state_version: 3,
            payload: json!({ "groupId": "g1", "decision": "approve", "note": "ok" }),
            created_at: "2026-12-01T00:01:00.000Z".into(),
            access_current: false,
        },
        StudioReviewPolicyVote {
            actor_id: "u2".into(),
            state_version: 4,
            payload: json!({ "groupId": "g2", "decision": "approve", "note": "ok" }),
            created_at: "2026-12-01T00:02:00.000Z".into(),
            access_current: true,
        },
    ]);
    let ev2 = evaluate_pg_policy_json(&revoked_rec).expect("evaluated");
    assert_eq!(ev2["satisfied"], json!(false));
    assert_eq!(ev2["groups"][0]["satisfied"], json!(false));
    assert_eq!(ev2["groups"][1]["ready"], json!(false));

    // 순차 조건과 현재 권한이 모두 충족되면 satisfied=true.
    let ok_rec = make_record(vec![
        StudioReviewPolicyVote {
            actor_id: "u1".into(),
            state_version: 3,
            payload: json!({ "groupId": "g1", "decision": "approve", "note": "ok" }),
            created_at: "2026-12-01T00:01:00.000Z".into(),
            access_current: true,
        },
        StudioReviewPolicyVote {
            actor_id: "u2".into(),
            state_version: 4,
            payload: json!({ "groupId": "g2", "decision": "approve", "note": "ok" }),
            created_at: "2026-12-01T00:02:00.000Z".into(),
            access_current: true,
        },
    ]);
    let ev3 = evaluate_pg_policy_json(&ok_rec).expect("evaluated");
    assert_eq!(ev3["satisfied"], json!(true));
}

#[test]
fn review_comment_0116_stroke_validation_remains_strict() {
    let region = json!({
        "artifactId": "a1",
        "revisionId": "r1",
        "scope": {},
        "kind": "region",
        "source": { "page": 1 }
    });
    let valid = json!([
        { "id": "s-1", "color": "#1F4435", "width": 2.0, "points": [{ "x": 1.0, "y": 2.0 }, { "x": 3.0, "y": 4.0 }] }
    ]);
    assert!(validate_review_comment_strokes(&region, &valid).is_ok());
    let non_region = json!({ "artifactId": "a1", "revisionId": "r1", "scope": {}, "kind": "artifact" });
    assert!(validate_review_comment_strokes(&non_region, &valid).is_err());
    let dup = json!([
        { "id": "s-1", "color": "#1F4435", "width": 2.0, "points": [{ "x": 0, "y": 0 }, { "x": 1, "y": 1 }] },
        { "id": "s-1", "color": "#000000", "width": 1.0, "points": [{ "x": 0, "y": 0 }, { "x": 1, "y": 1 }] }
    ]);
    assert!(validate_review_comment_strokes(&region, &dup).is_err());
}

#[test]
fn realtime_hub_has_room_member_connection_checks_exact_work_user_and_conn_id() {
    let hub = RealtimeHub::new();
    let eio_sid = "eio-acoustic-test-1";
    hub.open_eio_session(eio_sid, ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.handle_sio_packet(
        eio_sid,
        SioPacket::connect("/studio-live", Some(json!({ "userId": "u1" }))),
        &[],
    );
    let payload = hub.drain_polling_payload(eio_sid).expect("connect payload");
    let json_start = payload.find('{').expect("connect json");
    let connect_json: Value = serde_json::from_str(&payload[json_start..]).expect("parse connect");
    let conn_id = connect_json["sid"].as_str().expect("sid").to_string();

    assert!(!hub.has_room_member_connection("w1", "u1", &conn_id));

    hub.handle_sio_packet(
        eio_sid,
        SioPacket::event("/studio-live", None, "studio:join", vec![json!({ "workId": "w1" })]),
        &[],
    );
    assert!(hub.has_room_member_connection("w1", "u1", &conn_id));
    assert!(!hub.has_room_member_connection("w2", "u1", &conn_id));
    assert!(!hub.has_room_member_connection("w1", "u2", &conn_id));
    assert!(!hub.has_room_member_connection("w1", "u1", "sio_wrong"));
    assert!(!hub.has_room_member_connection("", "u1", &conn_id));
    assert!(!hub.has_room_member_connection("w1", "   ", &conn_id));
    assert!(!hub.has_room_member_connection("w1", "u1", ""));

    hub.close_eio_session(eio_sid);
    assert!(!hub.has_room_member_connection("w1", "u1", &conn_id));
}

#[test]
fn open_acoustic_session_input_carries_expected_session_epoch() {
    let ep = "12345678-1234-4234-8234-1234567890ab".to_string();
    let input = OpenAcousticSessionInput {
        work_id: "w1".into(),
        expected_world_id: "world-1".into(),
        expected_world_revision_id: "rev-1".into(),
        expected_world_content_hash: "a".repeat(64),
        zone_id: "z1".into(),
        expected_door_epoch: ep.clone(),
        expected_session_epoch: Some(ep.clone()),
        session_epoch: "87654321-1234-4234-8234-1234567890ab".into(),
        resource_id: "studio-acoustic:session:u1:test".into(),
        receipt_key_hash: "b".repeat(64),
        request_hash: "c".repeat(64),
        result_revision_id: "rev-1".into(),
        connection_id: "sio_test".into(),
        descriptor: json!({ "kind": "acoustic-session-lease-only" }),
        ttl_ms: 60_000,
    };
    assert_eq!(input.expected_session_epoch.as_deref(), Some(ep.as_str()));
}
