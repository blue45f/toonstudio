#![forbid(unsafe_code)]
//! 스튜디오 생태계 실시간 SSE 스트림 프레이밍·리플레이·연결 상한·즉시 해지 단위 테스트.

use std::time::Duration;

use serde_json::json;

use super::super::handle;
use super::super::sse_runtime::{
    STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR, StudioEcosystemRuntime,
};
use super::{body_json, header_val, make_ctx, make_harness, make_req};
use crate::http_types::{HttpMethod, ResponseBody};

#[test]
fn sse_stream_framing_replay_filter_limits_and_shutdown() {
    let (state, ledger, runtime) = make_harness();

    // 비인증 SSE 401.
    let unauth = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Get,
            "/api/studio-ecosystem/events/stream",
            vec![],
            None,
        ),
        &make_ctx(None),
    )
    .map(|_| ())
    .expect_err("unauth sse");
    assert_eq!(unauth.status, 401);

    let e1 = runtime.emit(
        "plaza.message_posted",
        json!({ "partyId": null, "text": "첫째" }),
    );
    let _private_party_msg = runtime.emit(
        "plaza.message_posted",
        json!({ "partyId": "party-secret", "text": "비공개" }),
    );
    let _other_rbac = runtime.emit(
        "rbac.role_assigned",
        json!({ "targetUserId": "user-2", "roleId": "line_assistant" }),
    );
    let e2 = runtime.emit(
        "rbac.role_assigned",
        json!({ "targetUserId": "user-1", "roleId": "color_assistant" }),
    );
    let _blocked_type = runtime.emit("plaza.slot_assigned", json!({ "partyId": "p1" }));

    // Last-Event-ID 리플레이: e1 이후 user-1 수신 가능 이벤트(e2)만 리플레이 후 초기 하트비트.
    let stream_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Get,
            "/api/studio-ecosystem/events/stream",
            vec![("last-event-id", &e1.id)],
            None,
        ),
        &make_ctx(Some("user-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(stream_res.status, 200);
    assert_eq!(
        header_val(&stream_res, "content-type"),
        Some("text/event-stream; charset=utf-8")
    );
    assert_eq!(
        header_val(&stream_res, "cache-control"),
        Some("no-store, max-age=0")
    );
    assert_eq!(header_val(&stream_res, "x-accel-buffering"), Some("no"));
    assert_eq!(header_val(&stream_res, "connection"), Some("close"));

    let ResponseBody::SseChannel(rx, sse_guard) = stream_res.body else {
        panic!("expected SseChannel");
    };
    let replay_frame = rx
        .recv_timeout(Duration::from_secs(1))
        .expect("replay frame");
    assert!(replay_frame.starts_with(&format!("id: {}\ndata: ", e2.id)));
    assert!(!replay_frame.contains("event:"));

    let hb_frame = rx
        .recv_timeout(Duration::from_secs(1))
        .expect("initial heartbeat");
    assert!(hb_frame.starts_with("event: heartbeat\ndata: "));
    assert!(!hb_frame.contains("id:"));

    // 라이브 이벤트 전달 확인.
    let e3 = runtime.emit("plaza.emote_triggered", json!({ "emoteId": "wave" }));
    let live_frame = rx.recv_timeout(Duration::from_secs(1)).expect("live frame");
    assert!(live_frame.starts_with(&format!("id: {}\ndata: ", e3.id)));

    // recent 엔드포인트도 actor 권한 필터 적용.
    let recent = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Get,
            "/api/studio-ecosystem/events/recent",
            vec![],
            None,
        ),
        &make_ctx(Some("user-1")),
    )
    .expect("ok")
    .expect("res");
    let recent_ids: Vec<String> = body_json(&recent)["items"]
        .as_array()
        .expect("array")
        .iter()
        .filter_map(|v| v["id"].as_str().map(str::to_string))
        .collect();
    assert_eq!(recent_ids, vec![e3.id.clone(), e2.id.clone(), e1.id.clone()]);

    // 액터당 5연결 상한 (이미 1개 열려 있으므로 4개 추가 후 6번째는 503).
    let mut guards = vec![rx];
    for _ in 1..STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR {
        let (_, r) = runtime
            .open_stream("user-1", None)
            .expect("within per-actor cap");
        guards.push(r);
    }
    let cap_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Get,
            "/api/studio-ecosystem/events/stream",
            vec![],
            None,
        ),
        &make_ctx(Some("user-1")),
    )
    .map(|_| ())
    .expect_err("6th connection rejected");
    assert_eq!(cap_err.status, 503);

    // 다른 액터는 정상 구독 가능.
    let other_stream = runtime.open_stream("user-2", None);
    assert!(other_stream.is_some());

    runtime.shutdown();
    assert_eq!(runtime.subscriber_count(), 0);
    drop((guards, sse_guard));
}

#[test]
fn sse_stream_guard_drop_unsubscribes_immediately_without_heartbeat_wait() {
    let (state, ledger, _fast_rt) = make_harness();
    let runtime = StudioEcosystemRuntime::default();
    let req = make_req(
        HttpMethod::Get,
        "/api/studio-ecosystem/events/stream",
        vec![],
        None,
    );
    let ctx = make_ctx(Some("user-seq"));

    // 25초 하트비트를 기다리지 않고 드롭 즉시 슬롯이 회수되어 6회 연속 연결 모두 성공해야 한다.
    for _ in 0..6 {
        let res = handle(&state, &ledger, &runtime, &req, &ctx)
            .expect("sequential sse ok")
            .expect("handled");
        assert_eq!(res.status, 200);
        assert_eq!(runtime.subscriber_count(), 1);
        drop(res);
        assert_eq!(runtime.subscriber_count(), 0);
    }

    // 동시 5연결 포화 -> 6번째 503 -> 1개 드롭 즉시 4개로 감소 -> 재연결 200 성공.
    let mut open = Vec::new();
    for _ in 0..STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR {
        open.push(
            handle(&state, &ledger, &runtime, &req, &ctx)
                .expect("within cap")
                .expect("handled"),
        );
    }
    assert_eq!(
        runtime.subscriber_count(),
        STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR
    );
    assert_eq!(
        handle(&state, &ledger, &runtime, &req, &ctx)
            .map(|_| ())
            .expect_err("6th concurrent 503")
            .status,
        503
    );
    drop(open.pop());
    assert_eq!(
        runtime.subscriber_count(),
        STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR - 1
    );
    let reopened = handle(&state, &ledger, &runtime, &req, &ctx)
        .expect("reopen immediately after drop")
        .expect("handled");
    assert_eq!(reopened.status, 200);
    drop(reopened);
    drop(open);
    assert_eq!(runtime.subscriber_count(), 0);
    runtime.shutdown();
}
