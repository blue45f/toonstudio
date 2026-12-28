#![forbid(unsafe_code)]
//! `RealtimeHub` 음향 바인딩 검증·단일 대상 무효화·다중 인스턴스 fail-closed·오류 매핑·요청 검증 테스트.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};

use super::pg17_world_acoustic::{
    map_acoustic_pg_err, parse_positive_revision_str, verify_live_binding,
};
use super::pg17_world_conversation::{
    ensure_single_instance, parse_change, parse_propose, parse_read, parse_renew,
};
use super::CACHE_PRIVATE_NO_STORE;
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{base64url_encode, hmac_sha256, parse_iso8601_ms, unix_timestamp_ms};
use crate::pg_rw::PgRwError;
use crate::realtime::sio::acoustic_binding::{
    verify_studio_live_admission_ticket, STUDIO_ACOUSTIC_CONVERSATION_EVENT,
};
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::server::RealtimeHub;
use crate::realtime::sio::sink::ClientSink;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

const TEST_SECRET: &str = "acoustic-binding-unit-test-secret-32bytes!!";
const CONV_UUID: &str = "11111111-1111-4111-8111-111111111111";
const EPOCH_A: &str = "22222222-2222-4222-8222-222222222222";
const EPOCH_B: &str = "33333333-3333-4333-8333-333333333333";

fn sign_ticket(secret: &str, user_id: &str, sv: u64, iat_s: u64, exp_s: u64, sexp_s: u64) -> String {
    let hdr = base64url_encode(br#"{"alg":"HS256","typ":"JWT"}"#);
    let claims = json!({
        "sub": user_id,
        "sv": sv,
        "iss": "toonstudio",
        "aud": "toonstudio-studio-live",
        "iat": iat_s,
        "exp": exp_s,
        "sexp": sexp_s,
        "jti": "44444444-4444-4444-8444-444444444444",
    });
    let body = base64url_encode(claims.to_string().as_bytes());
    let signing = format!("{hdr}.{body}");
    let sig = base64url_encode(&hmac_sha256(secret.as_bytes(), signing.as_bytes()));
    format!("{signing}.{sig}")
}

fn connect_sid(hub: &RealtimeHub, eio_sid: &str) -> String {
    let payload = hub.drain_polling_payload(eio_sid).expect("connect payload");
    let start = payload.find('{').expect("connect json");
    let val: Value = serde_json::from_str(&payload[start..]).expect("connect json value");
    val["sid"].as_str().expect("sid").to_string()
}

fn err_cc(err: &ApiError) -> Option<&str> {
    err.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
        .map(|(_, v)| v.as_str())
}

#[test]
fn realtime_hub_verify_acoustic_binding_requires_verified_session_and_exact_identity() {
    let hub = RealtimeHub::new();
    hub.set_auth_session_secret(TEST_SECRET);
    let now_s = unix_timestamp_ms() / 1_000;
    let ticket = sign_ticket(TEST_SECRET, "u-alice", 3, now_s, now_s + 50, now_s + 300);
    let verified = verify_studio_live_admission_ticket(&ticket, TEST_SECRET, now_s * 1_000)
        .expect("valid ticket");
    assert_eq!(verified.user_id, "u-alice");
    assert_eq!(verified.session_version, 3);

    // 1. 서명된 티켓으로 접속 + studio:join(clientInstanceId) -> 정확히 일치
    let eio_a = "eio-bind-alice";
    hub.open_eio_session(eio_a, ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.handle_sio_packet(
        eio_a,
        SioPacket::connect("/studio-live", Some(json!({ "sessionToken": ticket }))),
        &[],
    );
    let conn_a = connect_sid(&hub, eio_a);
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 3, &conn_a, "tab-a").is_none());

    hub.handle_sio_packet(
        eio_a,
        SioPacket::event(
            "/studio-live",
            None,
            "studio:join",
            vec![json!({ "workId": "w1", "clientInstanceId": "tab-a" })],
        ),
        &[],
    );
    let binding = hub
        .verify_acoustic_binding("w1", "u-alice", 3, &conn_a, "tab-a")
        .expect("expected live acoustic binding");
    assert_eq!(binding.connection_id, conn_a);
    assert_eq!(binding.client_instance_id, "tab-a");
    assert!(parse_iso8601_ms(&binding.joined_at).is_some());

    // 2. 불일치 거부(work_id / user_id / session_version / client_instance_id / conn_id)
    assert!(hub.verify_acoustic_binding("w2", "u-alice", 3, &conn_a, "tab-a").is_none());
    assert!(hub.verify_acoustic_binding("w1", "u-bob", 3, &conn_a, "tab-a").is_none());
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 2, &conn_a, "tab-a").is_none());
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 3, &conn_a, "tab-other").is_none());
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 3, "sio_other", "tab-a").is_none());
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 0, &conn_a, "tab-a").is_none());

    // 3. 평문 sessionVersion 스푸핑 및 잘못된 sessionToken(쿠키 폴백 금지) 거부
    let eio_spoof = "eio-bind-spoof";
    hub.open_eio_session(eio_spoof, ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.handle_sio_packet(
        eio_spoof,
        SioPacket::connect(
            "/studio-live",
            Some(json!({ "userId": "u-alice", "sessionVersion": 3 })),
        ),
        &[],
    );
    let conn_spoof = connect_sid(&hub, eio_spoof);
    hub.handle_sio_packet(
        eio_spoof,
        SioPacket::event(
            "/studio-live",
            None,
            "studio:join",
            vec![json!({ "workId": "w1", "clientInstanceId": "tab-a" })],
        ),
        &[],
    );
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 3, &conn_spoof, "tab-a").is_none());

    let eio_bad_tok = "eio-bind-bad-tok";
    hub.open_eio_session_with_auth(
        eio_bad_tok,
        ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))),
        Some(VerifiedSession {
            user_id: "u-alice".into(),
            session_version: 3,
            expires_at_ms: unix_timestamp_ms() + 60_000,
        }),
    );
    hub.handle_sio_packet(
        eio_bad_tok,
        SioPacket::connect("/studio-live", Some(json!({ "sessionToken": "invalid.jwt.sig" }))),
        &[],
    );
    let conn_bad_tok = connect_sid(&hub, eio_bad_tok);
    hub.handle_sio_packet(
        eio_bad_tok,
        SioPacket::event(
            "/studio-live",
            None,
            "studio:join",
            vec![json!({ "workId": "w1", "clientInstanceId": "tab-a" })],
        ),
        &[],
    );
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 3, &conn_bad_tok, "tab-a").is_none());

    // 4. 퇴장·연결 해제 후 바인딩 소실
    hub.handle_sio_packet(
        eio_a,
        SioPacket::event("/studio-live", None, "studio:leave", vec![json!({ "workId": "w1" })]),
        &[],
    );
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 3, &conn_a, "tab-a").is_none());

    hub.handle_sio_packet(
        eio_a,
        SioPacket::event(
            "/studio-live",
            None,
            "studio:join",
            vec![json!({ "workId": "w1", "clientInstanceId": "tab-a" })],
        ),
        &[],
    );
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 3, &conn_a, "tab-a").is_some());
    hub.close_eio_session(eio_a);
    assert!(hub.verify_acoustic_binding("w1", "u-alice", 3, &conn_a, "tab-a").is_none());
}

#[test]
fn realtime_hub_cookie_session_works_and_expired_session_fails_closed() {
    let hub = RealtimeHub::new();
    let eio_ok = "eio-cookie-ok";
    hub.open_eio_session_with_auth(
        eio_ok,
        ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))),
        Some(VerifiedSession {
            user_id: "u-cookie".into(),
            session_version: 5,
            expires_at_ms: unix_timestamp_ms() + 60_000,
        }),
    );
    hub.handle_sio_packet(eio_ok, SioPacket::connect("/studio-live", None), &[]);
    let conn_ok = connect_sid(&hub, eio_ok);
    hub.handle_sio_packet(
        eio_ok,
        SioPacket::event(
            "/studio-live",
            None,
            "studio:join",
            vec![json!({ "workId": "w9", "clientInstanceId": "tab-cookie" })],
        ),
        &[],
    );
    assert!(hub.verify_acoustic_binding("w9", "u-cookie", 5, &conn_ok, "tab-cookie").is_some());

    let eio_exp = "eio-cookie-exp";
    hub.open_eio_session_with_auth(
        eio_exp,
        ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))),
        Some(VerifiedSession {
            user_id: "u-cookie".into(),
            session_version: 5,
            expires_at_ms: unix_timestamp_ms().saturating_sub(1_000),
        }),
    );
    hub.handle_sio_packet(eio_exp, SioPacket::connect("/studio-live", None), &[]);
    let conn_exp = connect_sid(&hub, eio_exp);
    hub.handle_sio_packet(
        eio_exp,
        SioPacket::event(
            "/studio-live",
            None,
            "studio:join",
            vec![json!({ "workId": "w9", "clientInstanceId": "tab-exp" })],
        ),
        &[],
    );
    assert!(hub.verify_acoustic_binding("w9", "u-cookie", 5, &conn_exp, "tab-exp").is_none());
}

#[test]
fn notify_acoustic_invalidation_targets_single_connection_and_never_broadcasts() {
    let hub = RealtimeHub::new();
    let eio_a = "eio-inv-a";
    let eio_b = "eio-inv-b";
    hub.open_eio_session(eio_a, ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.open_eio_session(eio_b, ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new()))));
    hub.handle_sio_packet(eio_a, SioPacket::connect("/studio-live", Some(json!({ "userId": "ua" }))), &[]);
    hub.handle_sio_packet(eio_b, SioPacket::connect("/studio-live", Some(json!({ "userId": "ub" }))), &[]);
    let conn_a = connect_sid(&hub, eio_a);
    let _conn_b = connect_sid(&hub, eio_b);
    for eio in [eio_a, eio_b] {
        hub.handle_sio_packet(
            eio,
            SioPacket::event("/studio-live", None, "studio:join", vec![json!({ "workId": "w-room" })]),
            &[],
        );
    }
    let _ = hub.drain_polling_payload(eio_a);
    let _ = hub.drain_polling_payload(eio_b);

    let payload = json!({
        "version": 1,
        "workId": "w-room",
        "conversationId": CONV_UUID,
        "selfSessionEpoch": EPOCH_A,
    });
    assert!(hub.notify_acoustic_conversation_invalidation(&conn_a, &payload));
    let recv_a = hub.drain_polling_payload(eio_a).expect("target payload");
    let recv_b = hub.drain_polling_payload(eio_b).expect("b noop");
    assert!(recv_a.contains(STUDIO_ACOUSTIC_CONVERSATION_EVENT), "got {recv_a}");
    assert!(recv_a.contains(EPOCH_A), "got {recv_a}");
    assert!(!recv_b.contains(STUDIO_ACOUSTIC_CONVERSATION_EVENT), "leaked broadcast to peer: {recv_b}");

    // 잘못된 페이로드/미연결 대상 거부
    assert!(!hub.notify_acoustic_conversation_invalidation(&conn_a, &json!({ "version": 2 })));
    assert!(!hub.notify_acoustic_conversation_invalidation(&conn_a, &json!({
        "version": 1, "workId": "w-room", "conversationId": "not-uuid", "selfSessionEpoch": EPOCH_A
    })));
    assert!(!hub.notify_acoustic_conversation_invalidation("sio_missing", &payload));
}

#[test]
fn multi_instance_config_and_acoustic_error_mapping_fail_closed() {
    let single_cfg = ServerConfig::from_env_map(|_| None).expect("single cfg");
    assert!(!single_cfg.studio_live_multi_instance);
    let mem_cfg = ServerConfig::from_env_map(|k| {
        if k == "STUDIO_LIVE_CLUSTER_ADAPTER" { Some("memory".into()) } else { None }
    })
    .expect("mem cfg");
    assert!(!mem_cfg.studio_live_multi_instance);
    let missing_url_err = ServerConfig::from_env_map(|k| {
        if k == "STUDIO_LIVE_CLUSTER_ADAPTER" { Some("postgres".into()) } else { None }
    })
    .unwrap_err();
    assert_eq!(missing_url_err.code(), "INVALID_STUDIO_LIVE_ADAPTER");

    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let closed_port = listener.local_addr().expect("addr").port();
    drop(listener);
    let closed_dsn = format!(
        "{}://app:{}@127.0.0.1:{closed_port}/toonstudio",
        "postgres", "secretPw"
    );
    let multi_cfg = ServerConfig::from_env_map(|k| match k {
        "STUDIO_LIVE_CLUSTER_ADAPTER" => Some("postgres".into()),
        "STUDIO_LIVE_POSTGRES_URL" => Some(closed_dsn.clone()),
        _ => None,
    })
    .expect("multi cfg");
    assert!(multi_cfg.studio_live_multi_instance);

    let single_state = CoreState::new(single_cfg);
    assert!(ensure_single_instance(&single_state).is_ok());
    let missing = verify_live_binding(&single_state, "w1", "u1", 1, "sio_missing", "tab-1")
        .expect_err("missing binding must 503");
    assert_eq!(missing.status, 503);
    assert_eq!(missing.body["code"], json!("studio_acoustic_binding"));
    assert_eq!(err_cc(&missing), Some(CACHE_PRIVATE_NO_STORE));

    let init_err = CoreState::try_with_storage(
        multi_cfg.clone(),
        Arc::new(crate::storage::InMemoryStorage::new()),
        "test",
    )
    .err()
    .expect("unreachable postgres pubsub must fail closed at startup");
    assert!(!init_err.contains("secretPw"));

    let mut unattached_state = CoreState::new(mem_cfg);
    unattached_state.config.studio_live_cluster_adapter = multi_cfg.studio_live_cluster_adapter;
    unattached_state.config.studio_live_multi_instance = true;
    assert!(!unattached_state.realtime_hub.is_pg_pubsub_ready());
    let multi_err = ensure_single_instance(&unattached_state).expect_err("multi-instance must 503");
    assert_eq!(multi_err.status, 503);
    assert_eq!(multi_err.body["code"], json!("studio_acoustic_binding_unavailable"));
    assert_eq!(err_cc(&multi_err), Some(CACHE_PRIVATE_NO_STORE));
    let multi_bind = verify_live_binding(&unattached_state, "w1", "u1", 1, "sio_any", "tab-1")
        .expect_err("multi-instance bind must 503");
    assert_eq!(multi_bind.status, 503);
    assert_eq!(multi_bind.body["code"], json!("studio_acoustic_binding_unavailable"));

    for (code, expected_status) in [
        ("studio_acoustic_binding", 503),
        ("studio_acoustic_closed", 403),
        ("studio_acoustic_session", 403),
        ("studio_acoustic_stale", 409),
        ("studio_acoustic_limit", 409),
        ("studio_acoustic_proof", 422),
    ] {
        let mapped = map_acoustic_pg_err(PgRwError::Conflict {
            code: Some(code.into()),
            message: code.into(),
            details: None,
        });
        assert_eq!(mapped.status, expected_status, "{code}");
        assert_eq!(mapped.body["code"], json!(code));
        assert_eq!(err_cc(&mapped), Some(CACHE_PRIVATE_NO_STORE));
    }
}

#[test]
fn conversation_and_revision_parsers_enforce_strict_contract() {
    assert_eq!(parse_positive_revision_str(Some(&json!("1")), "rev").unwrap(), "1");
    assert!(parse_positive_revision_str(Some(&json!("0")), "rev").is_err());
    assert!(parse_positive_revision_str(Some(&json!("01")), "rev").is_err());
    assert!(parse_positive_revision_str(Some(&json!(1)), "rev").is_err());

    let propose_ok = json!({
        "conversationId": CONV_UUID,
        "selfSessionEpoch": EPOCH_A,
        "memberSessionEpochs": [EPOCH_A, EPOCH_B],
        "expectedMembers": [
            { "sessionEpoch": EPOCH_A, "clientInstanceId": "c-a" },
            { "sessionEpoch": EPOCH_B, "clientInstanceId": "c-b" }
        ]
    });
    assert!(parse_propose(propose_ok.as_object().unwrap()).is_ok());

    let propose_extra = json!({
        "conversationId": CONV_UUID,
        "selfSessionEpoch": EPOCH_A,
        "memberSessionEpochs": [EPOCH_A, EPOCH_B],
        "extra": true
    });
    assert!(parse_propose(propose_extra.as_object().unwrap()).is_err());

    let read_ok = json!({ "conversationId": CONV_UUID, "selfSessionEpoch": EPOCH_A });
    assert!(parse_read(read_ok.as_object().unwrap()).is_ok());

    let block_no_target = json!({
        "conversationId": CONV_UUID,
        "selfSessionEpoch": EPOCH_A,
        "expectedRevisionId": "rev-1",
        "action": "block"
    });
    assert!(parse_change(block_no_target.as_object().unwrap()).is_err());

    let block_self = json!({
        "conversationId": CONV_UUID,
        "selfSessionEpoch": EPOCH_A,
        "expectedRevisionId": "rev-1",
        "action": "block",
        "targetSessionEpoch": EPOCH_A
    });
    assert!(parse_change(block_self.as_object().unwrap()).is_err());

    let block_ok = json!({
        "conversationId": CONV_UUID,
        "selfSessionEpoch": EPOCH_A,
        "expectedRevisionId": "rev-1",
        "action": "block",
        "targetSessionEpoch": EPOCH_B
    });
    assert!(parse_change(block_ok.as_object().unwrap()).is_ok());

    let accept_with_target = json!({
        "conversationId": CONV_UUID,
        "selfSessionEpoch": EPOCH_A,
        "expectedRevisionId": "rev-1",
        "action": "accept",
        "targetSessionEpoch": EPOCH_B
    });
    assert!(parse_change(accept_with_target.as_object().unwrap()).is_err());

    let renew_ok = json!({
        "conversationId": CONV_UUID,
        "selfSessionEpoch": EPOCH_A,
        "expectedRevisionId": "rev-1",
        "expectedLeaseRevision": "12"
    });
    assert!(parse_renew(renew_ok.as_object().unwrap()).is_ok());
}
