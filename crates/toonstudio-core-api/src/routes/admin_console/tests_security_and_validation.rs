#![forbid(unsafe_code)]
//! 관리자 콘솔·세션 무효화·역할 단일 권위·입력 검증·영수증 상한 회귀 테스트.

use std::collections::BTreeSet;
use std::sync::Arc;

use bytes::Bytes;
use serde_json::json;

use super::tests::{body_json, call, call_err, make_fixture, seed_user};
use super::types::{
    AiOperationsReceipt, CloudWorkboardReceipt, OwnerCloudWorkboardState, MAX_AI_OPS_RECEIPTS,
    MAX_WORKBOARD_RECEIPTS,
};
use super::{handle, is_session_valid_for_epoch};
use crate::aes_gcm::{sign_session_jwt, VerifiedSession};
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::routes::domain_store::Ledger;
use crate::routes::{dispatch_request, CoreState};
use crate::rust_db_adapter::RustDbStorage;
use crate::security_middleware::RequestContext;
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

fn raw_body_req(method: HttpMethod, target: &str, body: &'static [u8]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![],
        body: Bytes::from_static(body),
    }
}

fn authed_get(target: &str, jwt: &str) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method: HttpMethod::Get,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![("x-user-id".into(), jwt.into())],
        body: Bytes::new(),
    }
}

fn user_fixture(id: &str, role: &str) -> UserRecord {
    UserRecord {
        id: id.into(),
        email: format!("{id}@example.test"),
        name: Some(format!("사용자 {id}")),
        image: None,
        avatar: String::new(),
        role: role.into(),
        status: "active".into(),
        password_hash: None,
        email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
        session_version: 1,
        linked_providers: BTreeSet::from(["google".to_string()]),
        created_at: "2026-01-01T00:00:00.000Z".into(),
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    }
}

#[test]
fn h1_global_revoke_blocks_old_and_demo_tokens_while_new_users_stay_valid() {
    let storage = Arc::new(InMemoryStorage::new());
    let cfg = ServerConfig::from_env_map(|_| None).expect("config");
    let state = CoreState::with_storage(
        cfg,
        Arc::clone(&storage) as Arc<dyn CoreStorage>,
        "in-memory",
    );
    seed_user(
        &storage,
        &state.admin_console,
        "admin-1",
        "admin",
        "active",
        "2026-01-01T00:00:00.000Z",
    );
    seed_user(
        &storage,
        &state.admin_console,
        "member-1",
        "user",
        "active",
        "2026-01-02T00:00:00.000Z",
    );

    assert!(state.storage.is_session_allowed("demo-guest", 1));
    let now_ms = unix_timestamp_ms();
    let old_member_jwt = sign_session_jwt("member-1", 1, &state.config.auth_session_secret, now_ms);
    let demo_jwt = sign_session_jwt("demo-guest", 1, &state.config.auth_session_secret, now_ms);

    let revoked = call(
        &state,
        &state.admin_console,
        HttpMethod::Post,
        "/api/admin/system/revoke-sessions",
        Some("admin-1"),
        None,
    )
    .expect("revoke all");
    assert_eq!(revoked.status, 201);
    assert_eq!(state.admin_console.lock().expect("lock").system_session_epoch, 1);

    // 기존 토큰과 demo 토큰은 즉시 차단되어야 한다.
    assert!(!state.storage.is_session_allowed("member-1", 1));
    assert!(!state.storage.is_session_allowed("demo-guest", 1));
    let old_res = dispatch_request(&authed_get("/api/auth/session", &old_member_jwt), &state);
    assert_eq!(body_json(&old_res)["authenticated"], false);
    let demo_res = dispatch_request(&authed_get("/api/auth/session", &demo_jwt), &state);
    assert_eq!(body_json(&demo_res)["authenticated"], false);

    // 전역 무효화 이후 신규 가입 사용자는 floor(epoch + 1 = 2) 이상의 session_version을 부여받아 정상 이용 가능해야 한다.
    let new_user = user_fixture("fresh-user", "user");
    assert!(state.storage.create_user(new_user).expect("create fresh"));
    let stored_fresh = state.storage.find_user_by_id("fresh-user").expect("stored");
    assert!(stored_fresh.session_version >= 2);
    assert!(state
        .storage
        .is_session_allowed("fresh-user", stored_fresh.session_version));
    assert!(is_session_valid_for_epoch(
        &state.admin_console.lock().expect("lock"),
        "fresh-user",
        stored_fresh.session_version
    ));
    let fresh_jwt = sign_session_jwt(
        "fresh-user",
        stored_fresh.session_version,
        &state.config.auth_session_secret,
        now_ms,
    );
    let fresh_res = dispatch_request(&authed_get("/api/auth/session", &fresh_jwt), &state);
    assert_eq!(body_json(&fresh_res)["authenticated"], true);
    assert_eq!(body_json(&fresh_res)["user"]["id"], "fresh-user");

    // RustDbStorage 파일 재오픈 후에도 min_session_version 및 admin_set_user_role/status가 수화되어야 한다.
    let dir = std::env::temp_dir().join(format!("toon-h1-{}", random_uuid_v4()));
    std::fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("auth.db");
    {
        let db = RustDbStorage::open_file(&db_path).expect("open db");
        assert!(db.create_user(user_fixture("u-before", "admin")).expect("u-before"));
        assert!(db.admin_set_user_role("u-before", "user").expect("set role"));
        assert!(db
            .admin_set_user_status("u-before", "deleted", "2026-02-01T00:00:00.000Z")
            .expect("delete status"));
        assert!(db
            .admin_set_user_status("u-before", "active", "2026-02-02T00:00:00.000Z")
            .expect("restore status"));
        let count = db.revoke_all_user_sessions(4).expect("revoke all db");
        assert_eq!(count, 1);
        assert!(!db.is_session_allowed("u-before", 1));
        assert!(!db.is_session_allowed("demo-1", 1));
    }
    {
        let reopened = RustDbStorage::open_file(&db_path).expect("reopen db");
        let restored = reopened.find_user_by_id("u-before").expect("u-before");
        assert_eq!(restored.role, "user");
        assert_eq!(restored.status, "active");
        assert!(restored.deleted_at.is_none());
        assert!(restored.session_version >= 4);
        assert!(!reopened.is_session_allowed("u-before", 1));
        assert!(!reopened.is_session_allowed("demo-1", 1));
        assert!(reopened
            .create_user(user_fixture("u-after", "user"))
            .expect("u-after"));
        let after = reopened.find_user_by_id("u-after").expect("after");
        assert!(after.session_version >= 4);
        assert!(reopened.is_session_allowed("u-after", after.session_version));
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn h2_demoted_admin_rejected_by_domain_actor_and_restored_user_clears_deleted_at() {
    let storage = Arc::new(InMemoryStorage::new());
    let cfg = ServerConfig::from_env_map(|_| None).expect("config");
    let state = CoreState::with_storage(
        cfg,
        Arc::clone(&storage) as Arc<dyn CoreStorage>,
        "in-memory",
    );
    seed_user(
        &storage,
        &state.admin_console,
        "admin-1",
        "admin",
        "active",
        "2026-01-01T00:00:00.000Z",
    );
    seed_user(
        &storage,
        &state.admin_console,
        "admin-2",
        "admin",
        "active",
        "2026-01-02T00:00:00.000Z",
    );
    seed_user(
        &storage,
        &state.admin_console,
        "member-1",
        "user",
        "active",
        "2026-01-03T00:00:00.000Z",
    );

    // admin-2를 일반 user로 강등 -> CoreStorage 역할 변경 + session_version 증가
    let res = call(
        &state,
        &state.admin_console,
        HttpMethod::Post,
        "/api/admin/users/admin-2/role",
        Some("admin-1"),
        Some(json!({ "role": "user" })),
    )
    .expect("demote");
    assert_eq!(res.status, 201);
    let stored = state.storage.find_user_by_id("admin-2").expect("admin-2");
    assert_eq!(stored.role, "user");
    assert_eq!(stored.session_version, 2);

    // 이전 세션(v1)은 domain_actor에서 403 차단
    let old_ctx = RequestContext {
        request_id: "req-h2-old".into(),
        auth_user: Some(VerifiedSession {
            user_id: "admin-2".into(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 60_000,
        }),
        auth_source: None,
    };
    assert_eq!(state.domain_actor(&old_ctx).err().expect("403").status, 403);

    // 새 세션(v2)으로 재로그인해도 domain_actor는 강등된 user 역할 반환 (staff == false)
    let new_ctx = RequestContext {
        request_id: "req-h2-new".into(),
        auth_user: Some(VerifiedSession {
            user_id: "admin-2".into(),
            session_version: 2,
            expires_at_ms: unix_timestamp_ms() + 60_000,
        }),
        auth_source: None,
    };
    let actor = state.domain_actor(&new_ctx).expect("actor").expect("some");
    assert_eq!(actor.role, "user");
    assert!(!actor.staff());

    // overlay-only 정지 상태도 domain_actor에서 403 차단 + domain_profiles.active == false
    {
        let mut g = state.admin_console.lock().expect("lock");
        let ov = g.user_overlays.get_mut("admin-2").expect("ov");
        ov.status = Some("suspended".into());
    }
    assert_eq!(state.domain_actor(&new_ctx).err().expect("403").status, 403);
    let profs = state
        .domain_profiles(["admin-2"], false)
        .expect("profiles");
    let p = profs.get("admin-2").expect("prof");
    assert_eq!(p.role, "user");
    assert!(!p.active);

    // soft-delete 후 active 복구 시 CoreStorage.deleted_at도 None으로 정리되어야 한다.
    let del = call(
        &state,
        &state.admin_console,
        HttpMethod::Delete,
        "/api/admin/users/member-1",
        Some("admin-1"),
        Some(json!({ "reason": "삭제 테스트" })),
    )
    .expect("soft delete");
    assert_eq!(del.status, 200);
    assert!(state
        .storage
        .find_user_by_id("member-1")
        .expect("member-1")
        .deleted_at
        .is_some());

    let restored = call(
        &state,
        &state.admin_console,
        HttpMethod::Post,
        "/api/admin/users/member-1/status",
        Some("admin-1"),
        Some(json!({ "status": "active" })),
    )
    .expect("restore");
    assert_eq!(restored.status, 201);
    let restored_user = state.storage.find_user_by_id("member-1").expect("member-1");
    assert_eq!(restored_user.status, "active");
    assert!(restored_user.deleted_at.is_none());
}

#[test]
fn h3_and_m4_anonymous_reports_and_visibility_return_403_before_body_parse() {
    let (state, ledger) = make_fixture();
    let anon_ctx = RequestContext {
        request_id: "req-anon".into(),
        auth_user: None,
        auth_source: None,
    };

    // 익명 GET /api/admin/reports -> 403 즉시 반환
    let err_list = call_err(&state, &ledger, HttpMethod::Get, "/api/admin/reports", None, None);
    assert_eq!(err_list.status, 403);

    // 익명 POST with 깨진 JSON -> JSON 파싱(400)보다 인증(403)이 먼저 실행되어야 한다.
    let bad_resolve = raw_body_req(
        HttpMethod::Post,
        "/api/admin/reports/rep-1/resolve",
        b"{not-valid-json",
    );
    let err_resolve = handle(&state, &ledger, &bad_resolve, &anon_ctx)
        .err()
        .expect("403");
    assert_eq!(err_resolve.status, 403);

    let bad_vis = raw_body_req(
        HttpMethod::Post,
        "/api/admin/content/review/rev-1/visibility",
        b"{not-valid-json",
    );
    let err_vis = handle(&state, &ledger, &bad_vis, &anon_ctx)
        .err()
        .expect("403");
    assert_eq!(err_vis.status, 403);

    // 잘못된 report_id / content_type은 400 반환
    let bad_fanpost = call_err(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/reports/fanpost:missingcolon/resolve",
        Some("op-1"),
        Some(json!({ "action": "resolve" })),
    );
    assert_eq!(bad_fanpost.status, 400);

    let bad_type = call_err(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/content/unsupported_kind/item-1/visibility",
        Some("op-1"),
        Some(json!({ "hidden": true })),
    );
    assert_eq!(bad_type.status, 400);
}

#[test]
fn m8_promo_bounds_used_count_preservation_duplicate_code_and_workboard_merge_sha() {
    let (state, ledger) = make_fixture();

    for bad in [
        json!({ "code": "OVER100", "discountType": "percent", "discountValue": 101 }),
        json!({ "code": "ZERO", "discountType": "percent", "discountValue": 0 }),
        json!({ "code": "NEG", "discountType": "percent", "discountValue": -5 }),
        json!({ "code": "NANV", "discountType": "percent", "discountValue": "NaN" }),
        json!({ "code": "INFV", "discountType": "fixed", "discountValue": "Infinity" }),
        json!({ "code": "BIGFIX", "discountType": "fixed", "discountValue": 10_000_001 }),
        json!({ "code": "BADTYPE", "discountType": "coupon", "discountValue": 10 }),
    ] {
        assert_eq!(
            call_err(
                &state,
                &ledger,
                HttpMethod::Post,
                "/api/admin/promos",
                Some("admin-1"),
                Some(bad),
            )
            .status,
            400
        );
    }

    let created = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/promos",
        Some("admin-1"),
        Some(json!({ "id": "promo-1", "code": "SPRING20", "discountType": "percent", "discountValue": 20 })),
    )
    .expect("create promo-1");
    assert_eq!(created.status, 201);
    let orig_created_at = "2026-01-05T00:00:00.000Z".to_string();
    {
        let mut g = ledger.lock().expect("lock");
        let rec = g.promos.get_mut("promo-1").expect("promo-1");
        rec.used_count = 7;
        rec.created_at = orig_created_at.clone();
    }

    // id 기준 업데이트 시 used_count와 created_at이 초기화되지 않고 보존되어야 한다.
    let updated = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/promos",
        Some("admin-1"),
        Some(json!({ "id": "promo-1", "code": "SPRING25", "discountType": "percent", "discountValue": 25 })),
    )
    .expect("update promo-1");
    assert_eq!(updated.status, 201);
    {
        let g = ledger.lock().expect("lock");
        let rec = g.promos.get("promo-1").expect("promo-1");
        assert_eq!(rec.code, "SPRING25");
        assert_eq!(rec.discount_value, 25);
        assert_eq!(rec.used_count, 7);
        assert_eq!(rec.created_at, orig_created_at);
    }

    // 다른 ID로 대소문자 무관 중복 코드 등록 시 409 거부
    let dup = call_err(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/promos",
        Some("admin-1"),
        Some(json!({ "id": "promo-2", "code": "spring25", "discountType": "percent", "discountValue": 15 })),
    );
    assert_eq!(dup.status, 409);

    // Workboard mergeSha 40-hex 검증
    let make_cw_payload = |merge_sha: &str, mutation_id: &str| {
        json!({
            "expectedRevision": 0,
            "mutationId": mutation_id,
            "board": {
                "schemaVersion": 1,
                "snapshotAt": "",
                "tasks": [{
                    "id": "task-1",
                    "project": "toonstudio",
                    "title": "병합 검증",
                    "stage": "미확인",
                    "action": "조사·검토",
                    "priority": "보통",
                    "prState": "미확인",
                    "mainInclusion": "미확인",
                    "ciStatus": "미확인",
                    "deployStatus": "미확인",
                    "migrationStatus": "미확인",
                    "accountStatus": "미확인",
                    "infraStatus": "미확인",
                    "repo": "",
                    "pr": "",
                    "comparisonLink": "",
                    "ciLink": "",
                    "deployLink": "",
                    "localSha": "",
                    "remoteSha": "",
                    "mainSha": "",
                    "mergeSha": merge_sha,
                    "ciSha": "",
                    "deploySha": "",
                    "verifiedAt": "",
                    "updatedAt": "",
                    "mergedAt": "",
                    "risks": {
                        "conflict": "미확인",
                        "regression": "미확인",
                        "ciFailure": "미확인",
                        "deployBlock": "미확인"
                    },
                    "evidence": []
                }],
                "audit": []
            }
        })
    };
    let bad_sha = call_err(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/cloud-workboard",
        Some("admin-1"),
        Some(make_cw_payload("short-sha", "11111111-1111-4111-8111-111111111111")),
    );
    assert_eq!(bad_sha.status, 400);

    let good_sha = "a".repeat(40);
    let ok_sha = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/cloud-workboard",
        Some("admin-1"),
        Some(make_cw_payload(&good_sha, "22222222-2222-4222-8222-222222222222")),
    )
    .expect("valid mergeSha");
    assert_eq!(ok_sha.status, 201);
}

#[test]
fn m9b_receipts_stay_bounded_at_1000_entries() {
    let (state, ledger) = make_fixture();
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    {
        let mut g = ledger.lock().expect("lock");
        let wb = g
            .cloud_workboards
            .entry("admin-1".into())
            .or_insert_with(|| OwnerCloudWorkboardState {
                board: json!({ "schemaVersion": 1, "snapshotAt": "", "tasks": [], "audit": [] }),
                revision: MAX_WORKBOARD_RECEIPTS as u64,
                stored_at: Some(now_iso.clone()),
                audits: Vec::new(),
                receipts: Default::default(),
            });
        for i in 1..=(MAX_WORKBOARD_RECEIPTS as u64) {
            wb.receipts.insert(
                format!("seed-wb-{i:04}"),
                CloudWorkboardReceipt {
                    request_digest: format!("d-{i}"),
                    accepted_revision: i,
                },
            );
        }
        g.ai_operations.snapshot = Some(json!({
            "meta": {
                "title": "운영 보드",
                "snapshotAt": "",
                "mainSha": "",
                "mainCommitUrl": "",
                "deadline": "",
                "noticeUrl": "",
                "caveats": []
            },
            "items": [],
            "sources": []
        }));
        g.ai_operations.revision = MAX_AI_OPS_RECEIPTS as u64;
        g.ai_operations.updated_at = Some(now_iso);
        for i in 1..=(MAX_AI_OPS_RECEIPTS as u64) {
            g.ai_operations.receipts.insert(
                ("admin-1".into(), format!("seed-ai-{i:04}")),
                AiOperationsReceipt {
                    request_digest: format!("a-{i}"),
                    accepted_revision: i,
                },
            );
        }
    }

    let cw_mut = "33333333-3333-4333-8333-333333333333";
    let cw_res = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/cloud-workboard",
        Some("admin-1"),
        Some(json!({
            "expectedRevision": MAX_WORKBOARD_RECEIPTS as u64,
            "mutationId": cw_mut,
            "board": { "schemaVersion": 1, "snapshotAt": "", "tasks": [], "audit": [] }
        })),
    )
    .expect("cw capped save");
    assert_eq!(cw_res.status, 201);

    let ai_mut = "44444444-4444-4444-8444-444444444444";
    let ai_res = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/ai-operations",
        Some("admin-1"),
        Some(json!({
            "expectedRevision": MAX_AI_OPS_RECEIPTS as u64,
            "mutationId": ai_mut,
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
    )
    .expect("ai capped save");
    assert_eq!(ai_res.status, 201);

    let g = ledger.lock().expect("lock");
    let wb_receipts = &g.cloud_workboards["admin-1"].receipts;
    assert_eq!(wb_receipts.len(), MAX_WORKBOARD_RECEIPTS);
    assert!(!wb_receipts.contains_key("seed-wb-0001"));
    assert!(wb_receipts.contains_key(cw_mut));

    let ai_receipts = &g.ai_operations.receipts;
    assert_eq!(ai_receipts.len(), MAX_AI_OPS_RECEIPTS);
    assert!(!ai_receipts.contains_key(&("admin-1".into(), "seed-ai-0001".into())));
    assert!(ai_receipts.contains_key(&("admin-1".into(), ai_mut.into())));
    assert!(g.valid());
}

#[test]
fn l3_and_l4_ipv6_canonicalization_zero_cidr_reject_and_operator_permissions() {
    let (state, ledger) = make_fixture();

    // L-3: /0 CIDR 차단
    for zero_cidr in ["0.0.0.0/0", "::/0"] {
        assert_eq!(
            call_err(
                &state,
                &ledger,
                HttpMethod::Post,
                "/api/admin/security/ip-rules",
                Some("admin-1"),
                Some(json!({ "ipAddress": zero_cidr })),
            )
            .status,
            400
        );
    }

    // L-3: IPv6 정규화 및 중복 병합
    let first = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/security/ip-rules",
        Some("admin-1"),
        Some(json!({ "ipAddress": "2001:0db8:0000:0000:0000:0000:0000:0001" })),
    )
    .expect("expanded ipv6");
    let first_j = body_json(&first);
    assert_eq!(first_j["ipAddress"], "2001:db8::1");

    let second = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/security/ip-rules",
        Some("admin-1"),
        Some(json!({ "ipAddress": "2001:db8::1" })),
    )
    .expect("compressed ipv6");
    assert_eq!(body_json(&second)["id"], first_j["id"]);
    assert_eq!(ledger.lock().expect("lock").ip_rules.len(), 1);

    let cidr = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/admin/security/ip-rules",
        Some("admin-1"),
        Some(json!({ "ipAddress": "2001:0db8:0000::/32" })),
    )
    .expect("ipv6 cidr");
    assert_eq!(body_json(&cidr)["ipAddress"], "2001:db8::/32");

    // L-4: /api/admin/me 권한 스코프(operator vs admin)
    let op_me = call(&state, &ledger, HttpMethod::Get, "/api/admin/me", Some("op-1"), None)
        .expect("op me");
    let op_j = body_json(&op_me);
    assert_eq!(op_j["permissions"]["scope"], "moderation");
    assert_eq!(op_j["permissions"]["canManageMonetization"], false);
    assert_eq!(op_j["permissions"]["canManageCommunity"], true);

    let admin_me = call(
        &state,
        &ledger,
        HttpMethod::Get,
        "/api/admin/me",
        Some("admin-1"),
        None,
    )
    .expect("admin me");
    let admin_j = body_json(&admin_me);
    assert_eq!(admin_j["permissions"]["scope"], "full");
    assert_eq!(admin_j["permissions"]["canManageMonetization"], true);
    assert_eq!(admin_j["permissions"]["canManageCommunity"], true);
}
