#![forbid(unsafe_code)]
//! 관리자 콘솔 모더레이션·신고·프로모션·공지·IP규칙·트래픽/CWV·클라우드 워크보드·AI 운영 보드 단위 테스트.

use serde_json::json;

use super::tests::{body_json, call, call_err, header_val, make_fixture};
use super::{
    record_community_post, record_content_report, record_fan_post_report,
    record_moderation_comment, record_moderation_review, AdminConsoleLedger, CommunityPostRecord,
    ContentReportRecord, FanPostReportRecord, ModerationCommentRecord, ModerationReviewRecord,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::HttpMethod;
use crate::routes::domain_store::Ledger;
use crate::routes::messaging::MessageReportRecord;
use crate::storage_types::TrafficEventRecord;

#[test]
fn moderation_content_visibility_banned_words_and_three_source_reports() {
    let (state, ledger) = make_fixture();
    let now_ms = unix_timestamp_ms();
    let now_iso = format_iso8601_utc(now_ms);

    {
        let mut g = ledger.lock().expect("lock");
        record_community_post(
            &mut g,
            CommunityPostRecord {
                id: "post-1".into(),
                scope: "title".into(),
                target_id: "title-1".into(),
                target_label: "테스트 작품".into(),
                kind: "general".into(),
                title: "커뮤니티 글".into(),
                text: "본문 내용".into(),
                images: vec!["img-1.png".into(), "img-2.png".into()],
                hidden: false,
                user_id: "member-1".into(),
                reply_count: 1,
                created_at: now_iso.clone(),
            },
        );
        record_moderation_comment(
            &mut g,
            ModerationCommentRecord {
                id: "cmt-1".into(),
                post_id: "post-1".into(),
                user_id: "member-1".into(),
                text: "댓글 내용".into(),
                created_at: now_iso.clone(),
            },
        );
        record_moderation_review(
            &mut g,
            ModerationReviewRecord {
                id: "rev-1".into(),
                title_id: "title-1".into(),
                user_id: "member-1".into(),
                text: "리뷰 내용".into(),
                hidden: false,
                created_at: now_iso.clone(),
            },
        );
        record_content_report(
            &mut g,
            ContentReportRecord {
                id: "rep-1".into(),
                reporter_id: "member-1".into(),
                target_type: "review".into(),
                target_id: "rev-1".into(),
                reason: "스팸".into(),
                status: "pending".into(),
                resolution_note: None,
                resolved_by: None,
                resolved_at: None,
                created_at: now_iso.clone(),
            },
        );
        record_fan_post_report(
            &mut g,
            FanPostReportRecord {
                post_id: "post-1".into(),
                reporter_id: "creator-1".into(),
                reason: "욕설".into(),
                status: "pending".into(),
                resolution_note: None,
                resolved_by: None,
                resolved_at: None,
                created_at: now_iso.clone(),
            },
        );
    }
    state
        .messaging
        .lock()
        .expect("msg lock")
        .reports
        .push(MessageReportRecord {
            id: "mrep-1".into(),
            reporter_id: "member-1".into(),
            reported_user_id: "creator-1".into(),
            message_id: "msg-1".into(),
            reason: "harassment".into(),
            details: "신고 상세".into(),
            evidence_snapshot: json!({}),
            status: "open".into(),
            created_at_ms: now_ms,
        });

    // 콘텐츠 가시성: 엄격 boolean 검증 및 지원 타입 확인
    assert_eq!(
        call_err(&state, &ledger, HttpMethod::Post, "/api/admin/content/review/rev-1/visibility", Some("op-1"), Some(json!({ "hidden": "true" }))).status,
        400
    );
    let vis = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/content/review/rev-1/visibility",
        Some("op-1"),
        Some(json!({ "hidden": true })),
    )
    .expect("hide review");
    assert_eq!(vis.status, 201);
    assert_eq!(body_json(&vis)["hidden"], true);

    // 커뮤니티 게시글 목록/첨부초기화/삭제
    let posts = call(&state, &ledger, HttpMethod::Get, "/api/admin/community/posts", Some("op-1"), None)
        .expect("posts");
    assert_eq!(body_json(&posts)["items"][0]["imageCount"], 2);
    let cleared = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/community/posts/post-1/attachments/clear",
        Some("op-1"),
        None,
    )
    .expect("clear attachments");
    assert_eq!(cleared.status, 201);
    assert_eq!(body_json(&cleared)["imageCount"], 0);

    // 금칙어 CRUD + 테스트
    let bw = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/moderation/banned-words",
        Some("op-1"),
        Some(json!({ "word": "금칙단어", "category": "abuse" })),
    )
    .expect("add banned word");
    let bw_id = body_json(&bw)["id"].as_str().expect("bw id").to_string();
    let tested = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/moderation/banned-words/test",
        Some("op-1"),
        Some(json!({ "text": "여기에 금칙단어 포함" })),
    )
    .expect("test banned words");
    assert_eq!(body_json(&tested)["containsBannedWords"], true);
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Delete,
            &format!("/api/admin/moderation/banned-words/{bw_id}"),
            Some("op-1"),
            None,
        )
        .expect("delete banned word")
        .status,
        200
    );

    // 3종 통합 신고 조회 + 처리 + 중복 처리 409 Conflict
    let reps = call(&state, &ledger, HttpMethod::Get, "/api/admin/reports?status=pending", Some("op-1"), None)
        .expect("reports");
    assert_eq!(body_json(&reps)["items"].as_array().expect("arr").len(), 3);

    for rid in ["rep-1", "fanpost:post-1:creator-1", "message:mrep-1"] {
        let resolved = call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/admin/reports/{rid}/resolve"),
            Some("op-1"),
            Some(json!({ "action": "resolve", "note": "처리 완료" })),
        )
        .expect("resolve report");
        assert_eq!(resolved.status, 201);
        assert_eq!(body_json(&resolved)["status"], "resolved");

        let again = call_err(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/admin/reports/{rid}/resolve"),
            Some("op-1"),
            Some(json!({ "action": "dismiss" })),
        );
        assert_eq!(again.status, 409);
        assert_eq!(again.body["code"], "report_already_processed");
    }

    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Delete,
            "/api/admin/community/posts/post-1",
            Some("op-1"),
            None,
        )
        .expect("delete post")
        .status,
        200
    );
}

#[test]
fn promos_announcements_ip_rules_health_benchmark_and_revoke_sessions() {
    let (state, ledger) = make_fixture();

    // 프로모션 upsert/toggle/delete
    let promo = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/promos",
        Some("admin-1"),
        Some(json!({ "code": "launch20", "discountType": "percent", "discountValue": 20 })),
    )
    .expect("upsert promo");
    let pid = body_json(&promo)["id"].as_str().expect("pid").to_string();
    assert_eq!(body_json(&promo)["code"], "LAUNCH20");
    assert_eq!(
        call(&state, &ledger, HttpMethod::Post, &format!("/api/admin/promos/{pid}/toggle"), Some("admin-1"), None)
            .expect("toggle promo")
            .status,
        201
    );
    assert_eq!(
        call(&state, &ledger, HttpMethod::Delete, &format!("/api/admin/promos/{pid}"), Some("admin-1"), None)
            .expect("delete promo")
            .status,
        200
    );

    // 공지사항 검증/upsert/toggle/delete
    assert_eq!(
        call_err(
            &state,
            &ledger,
            HttpMethod::Post,
            "/api/admin/announcements",
            Some("admin-1"),
            Some(json!({
                "title": "점검 공지",
                "startsAt": "2026-06-02T00:00:00.000Z",
                "endsAt": "2026-06-01T00:00:00.000Z"
            })),
        ).status,
        400
    );
    let ann = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/announcements",
        Some("admin-1"),
        Some(json!({ "title": "점검 안내", "level": "warning", "placement": "top_banner" })),
    )
    .expect("upsert ann");
    let aid = body_json(&ann)["id"].as_str().expect("aid").to_string();
    let toggled = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/admin/announcements/{aid}/toggle"),
        Some("admin-1"),
        None,
    )
    .expect("toggle ann");
    assert_eq!(body_json(&toggled)["isActive"], false);
    assert_eq!(
        call(&state, &ledger, HttpMethod::Delete, &format!("/api/admin/announcements/{aid}"), Some("admin-1"), None)
            .expect("delete ann")
            .status,
        200
    );

    // IP/CIDR 엄격 검증
    for bad_ip in ["not-an-ip", "10.0.0.1/33", "10.0.0.1/24oops", "2001:db8::1/129", ""] {
        assert_eq!(
            call_err(
                &state,
                &ledger,
                HttpMethod::Post,
                "/api/admin/security/ip-rules",
                Some("admin-1"),
                Some(json!({ "ipAddress": bad_ip })),
            ).status,
            400
        );
    }
    let ip4 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/security/ip-rules",
        Some("admin-1"),
        Some(json!({ "ipAddress": "192.0.2.0/24", "reason": "자동화 차단" })),
    )
    .expect("add ipv4 cidr");
    assert_eq!(body_json(&ip4)["ipAddress"], "192.0.2.0/24");
    let ip6 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/security/ip-rules",
        Some("admin-1"),
        Some(json!({ "ipAddress": "2001:db8::/32" })),
    )
    .expect("add ipv6 cidr");
    let ip6_id = body_json(&ip6)["id"].as_str().expect("ip6 id").to_string();
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Delete,
            &format!("/api/admin/security/ip-rules/{ip6_id}"),
            Some("admin-1"),
            None,
        )
        .expect("delete ip rule")
        .status,
        200
    );

    // 대시보드 · 헬스 · 벤치마크 · 전역 세션 무효화
    let dash = call(&state, &ledger, HttpMethod::Get, "/api/admin/dashboard?days=7", Some("op-1"), None)
        .expect("dashboard");
    assert_eq!(body_json(&dash)["monetization"]["periodDays"], 7);
    let health = call(&state, &ledger, HttpMethod::Get, "/api/admin/system/health", Some("op-1"), None)
        .expect("health");
    assert_eq!(body_json(&health)["status"], "healthy");
    let bench = call(
        &state,
        &ledger,
        HttpMethod::Get,
        "/api/admin/benchmark?iterations=99&warmup=1",
        Some("admin-1"),
        None,
    )
    .expect("benchmark");
    assert_eq!(body_json(&bench)["metadata"]["iterations"], 10);
    assert_eq!(body_json(&bench)["metadata"]["sampleCount"], 12);

    let revoked = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/system/revoke-sessions",
        Some("admin-1"),
        None,
    )
    .expect("revoke all sessions");
    assert_eq!(revoked.status, 201);
    assert_eq!(ledger.lock().expect("lock").system_session_epoch, 1);
    // 무효화 직후 기존 session_version=1 토큰은 즉시 403 차단
    assert_eq!(
        call_err(&state, &ledger, HttpMethod::Get, "/api/admin/me", Some("admin-1"), None).status,
        403
    );
}

#[test]
fn traffic_overview_web_vitals_regression_and_pulse_aggregate_live_events() {
    let (state, ledger) = make_fixture();
    let now_ms = unix_timestamp_ms();
    let day_ms = 24 * 60 * 60 * 1_000_u64;

    state
        .storage
        .record_traffic_event(TrafficEventRecord {
            kind: "page-view".into(),
            path: "/".into(),
            visitor_hash: "v-1".into(),
            session_hash: "s-1".into(),
            occurred_at: format_iso8601_utc(now_ms - 60_000),
            metadata: json!({ "source": "direct", "deviceType": "mobile", "browser": "Safari", "loadTimeMs": 900 }),
        })
        .expect("record pv");

    // 30개 직전 윈도우 good(1200ms) + 30개 현재 윈도우 poor(4500ms) -> critical 회귀 경보
    for i in 0..30_u64 {
        state
            .storage
            .record_traffic_event(TrafficEventRecord {
                kind: "web-vitals".into(),
                path: "/".into(),
                visitor_hash: format!("vp-{i}"),
                session_hash: format!("sp-{i}"),
                occurred_at: format_iso8601_utc(now_ms - 9 * day_ms + i * 1_000),
                metadata: json!({ "deviceType": "mobile", "lcpMs": 1200, "cls": 0.04, "inpMs": 80 }),
            })
            .expect("prev wv");
        state
            .storage
            .record_traffic_event(TrafficEventRecord {
                kind: "web-vitals".into(),
                path: "/".into(),
                visitor_hash: format!("vc-{i}"),
                session_hash: format!("sc-{i}"),
                occurred_at: format_iso8601_utc(now_ms - 2 * day_ms + i * 1_000),
                metadata: json!({ "deviceType": "mobile", "lcpMs": 4500, "cls": 0.04, "inpMs": 80 }),
            })
            .expect("cur wv");
    }

    let ov = call(&state, &ledger, HttpMethod::Get, "/api/admin/traffic?days=10", Some("op-1"), None)
        .expect("traffic overview");
    assert_eq!(header_val(&ov, "cache-control"), Some("private, no-store, max-age=0"));
    let ovj = body_json(&ov);
    assert_eq!(ovj["rangeDays"], 7);
    assert_eq!(ovj["status"], "live");
    assert_eq!(ovj["totals"]["pageViews"], 1);

    // 잘못된 deviceType 400
    assert_eq!(
        call_err(
            &state,
            &ledger,
            HttpMethod::Get,
            "/api/admin/traffic/web-vitals?days=7&deviceType=phone",
            Some("op-1"),
            None,
        ).status,
        400
    );

    let wv = call(
        &state,
        &ledger,
        HttpMethod::Get,
        "/api/admin/traffic/web-vitals?days=7&deviceType=mobile",
        Some("op-1"),
        None,
    )
    .expect("web vitals");
    let wvj = body_json(&wv);
    assert_eq!(wvj["status"], "regressed");
    assert_eq!(wvj["alerts"][0]["kind"], "rating-regression");
    assert_eq!(wvj["alerts"][0]["severity"], "critical");
    assert_eq!(wvj["alerts"][0]["metric"], "LCP");

    let pulse = call(&state, &ledger, HttpMethod::Get, "/api/admin/traffic/pulse", Some("op-1"), None)
        .expect("pulse");
    assert_eq!(body_json(&pulse)["pageViews5m"], 1);
    assert_eq!(body_json(&pulse)["series"].as_array().expect("arr").len(), 30);
}

#[test]
fn cloud_workboard_and_ai_operations_idempotency_optimistic_lock_and_ledger_roundtrip() {
    let (state, ledger) = make_fixture();
    let mut_id_1 = "11111111-1111-4111-8111-111111111111";
    let mut_id_2 = "22222222-2222-4222-8222-222222222222";

    // Cloud Workboard 최초 조회 -> 행 생성 없이 revision 0
    let cw0 = call(&state, &ledger, HttpMethod::Get, "/api/admin/cloud-workboard", Some("admin-1"), None)
        .expect("cw read 0");
    assert_eq!(body_json(&cw0)["revision"], 0);
    assert!(ledger.lock().expect("lock").cloud_workboards.is_empty());

    let cw_body = json!({
        "expectedRevision": 0,
        "mutationId": mut_id_1,
        "board": {
            "schemaVersion": 1,
            "snapshotAt": "",
            "tasks": [],
            "audit": []
        }
    });
    let cw1 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/cloud-workboard",
        Some("admin-1"),
        Some(cw_body.clone()),
    )
    .expect("cw save 1");
    assert_eq!(cw1.status, 201);
    assert_eq!(body_json(&cw1)["revision"], 1);

    // 동일 mutationId + 동일 다이제스트 재생 -> 201, revision 유지
    let cw_replay = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/cloud-workboard",
        Some("admin-1"),
        Some(cw_body),
    )
    .expect("cw replay");
    assert_eq!(cw_replay.status, 201);
    assert_eq!(body_json(&cw_replay)["revision"], 1);

    // 동일 mutationId + 다른 내용 -> 409
    let cw_diff = call_err(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/cloud-workboard",
        Some("admin-1"),
        Some(json!({
            "expectedRevision": 0,
            "mutationId": mut_id_1,
            "board": { "schemaVersion": 1, "snapshotAt": "2026-01-01T00:00:00.000Z", "tasks": [], "audit": [] }
        })),
    );
    assert_eq!(cw_diff.status, 409);

    // 낙관적 락 충돌 -> 409 + currentRevision
    let cw_stale = call_err(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/cloud-workboard",
        Some("admin-1"),
        Some(json!({
            "expectedRevision": 0,
            "mutationId": mut_id_2,
            "board": { "schemaVersion": 1, "snapshotAt": "", "tasks": [], "audit": [] }
        })),
    );
    assert_eq!(cw_stale.status, 409);
    assert_eq!(cw_stale.body["currentRevision"], 1);

    // 소유자 격리: admin-2는 여전히 revision 0
    let cw_other = call(&state, &ledger, HttpMethod::Get, "/api/admin/cloud-workboard", Some("admin-2"), None)
        .expect("admin-2 isolated");
    assert_eq!(body_json(&cw_other)["revision"], 0);

    // AI Operations: 싱글톤 저장, 멱등 재생, 충돌, 직렬화 왕복 검증
    let ai_snap = json!({
        "meta": {
            "title": "운영 보드",
            "snapshotAt": "2026-01-01T00:00:00.000Z",
            "mainSha": "",
            "mainCommitUrl": "",
            "deadline": "2026-12-31",
            "noticeUrl": "",
            "caveats": []
        },
        "items": [],
        "sources": []
    });
    let ai_req = json!({
        "expectedRevision": 0,
        "mutationId": mut_id_1,
        "snapshot": ai_snap
    });
    let ai1 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/ai-operations",
        Some("admin-1"),
        Some(ai_req.clone()),
    )
    .expect("ai save 1");
    assert_eq!(ai1.status, 201);
    assert_eq!(body_json(&ai1)["revision"], 1);
    assert_eq!(body_json(&ai1)["canEdit"], true);

    let ai_replay = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/ai-operations",
        Some("admin-1"),
        Some(ai_req),
    )
    .expect("ai replay");
    assert_eq!(ai_replay.status, 201);
    assert_eq!(body_json(&ai_replay)["revision"], 1);

    let ai_stale = call_err(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/ai-operations",
        Some("admin-2"),
        Some(json!({
            "expectedRevision": 0,
            "mutationId": mut_id_2,
            "snapshot": {
                "meta": {
                    "title": "운영 보드 2",
                    "snapshotAt": "",
                    "mainSha": "",
                    "mainCommitUrl": "",
                    "deadline": "",
                    "noticeUrl": "",
                    "caveats": []
                },
                "items": [],
                "sources": []
            }
        })),
    );
    assert_eq!(ai_stale.status, 409);
    assert_eq!(ai_stale.body["code"], "ai_operations_revision_conflict");
    assert_eq!(ai_stale.body["currentRevision"], 1);

    // AdminConsoleLedger JSON 직렬화·역직렬화·valid() 왕복 검증
    let encoded = serde_json::to_value(&*ledger.lock().expect("lock")).expect("serialize ledger");
    let decoded: AdminConsoleLedger = serde_json::from_value(encoded).expect("deserialize ledger");
    assert!(decoded.valid());
    assert_eq!(decoded.ai_operations.revision, 1);
}
