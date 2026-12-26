#![forbid(unsafe_code)]

use std::collections::BTreeSet;
use std::net::IpAddr;
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::handle;
use super::types::{CommunityAttachmentRuntime, CommunityLedger};
use crate::aes_gcm::VerifiedSession;
use crate::catalog_store::{CatalogTitle, TitleStats};
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::CoreState;
use crate::security_middleware::{AuthSource, RequestContext};
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

pub(super) fn make_state() -> CoreState {
    let cfg = ServerConfig::from_env_map(|_| None).expect("default test config");
    let storage = Arc::new(InMemoryStorage::new());
    for (id, name) in [
        ("u-owner", "방장"),
        ("u-mod", "운영자"),
        ("u-member", "일반회원"),
        ("u-outsider", "외부인"),
        ("u-blocked", "차단회원"),
    ] {
        let _ = storage.create_user(UserRecord {
            id: id.to_string(),
            email: format!("{id}@example.invalid"),
            name: Some(name.to_string()),
            avatar: "#336699".to_string(),
            image: None,
            bio: None,
            password_hash: None,
            email_verified_at: None,
            role: "user".to_string(),
            status: "active".to_string(),
            session_version: 1,
            created_at: "2026-01-01T00:00:00.000Z".to_string(),
            deleted_at: None,
            linked_providers: BTreeSet::new(),
            creator_role_profile: None,
            region_settings: None,
        });
    }
    let state = CoreState::with_storage(cfg, storage, "in-memory");
    state.catalog.seed_for_test(vec![
        CatalogTitle {
            id: "t-1".into(),
            slug: "t-1".into(),
            work_type: "webtoon".into(),
            title: "첫 번째 작품".into(),
            author: "작가A".into(),
            artist: None,
            genres: vec!["판타지".into()],
            tags: vec!["성장".into()],
            synopsis: "소개".into(),
            cover: None,
            cover_image: None,
            status: "ongoing".into(),
            age_rating: "all".into(),
            release_year: 2025,
            update_days: vec!["월".into()],
            availability: vec![],
            stats: TitleStats::default(),
            featured: false,
            adapted_from: None,
            total_episodes: None,
        },
        CatalogTitle {
            id: "t-2".into(),
            slug: "t-2".into(),
            work_type: "webnovel".into(),
            title: "두 번째 작품".into(),
            author: "작가B".into(),
            artist: None,
            genres: vec!["로맨스".into()],
            tags: vec![],
            synopsis: "소개2".into(),
            cover: None,
            cover_image: None,
            status: "completed".into(),
            age_rating: "all".into(),
            release_year: 2024,
            update_days: vec![],
            availability: vec![],
            stats: TitleStats::default(),
            featured: false,
            adapted_from: None,
            total_episodes: None,
        },
    ]);
    state
}

pub(super) fn ctx_for(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-test".to_string(),
        auth_user: uid.map(|id| VerifiedSession {
            user_id: id.to_string(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: uid.map(|_| AuthSource::Header),
    }
}

pub(super) fn req_json(
    method: HttpMethod,
    target: &str,
    headers: &[(&str, &str)],
    body: Option<Value>,
) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let raw_body = body
        .map(|v| Bytes::from(serde_json::to_vec(&v).unwrap_or_default()))
        .unwrap_or_default();
    HttpRequest {
        method,
        raw_target: target.to_string(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), (*v).to_string()))
            .collect(),
        body: raw_body,
    }
}

pub(super) fn resp_json(res: &HttpResponse) -> Value {
    match &res.body {
        ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap_or(Value::Null),
        _ => Value::Null,
    }
}

pub(super) fn resp_header<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_ref())
}

#[test]
fn cafe_governance_full_lifecycle_and_constraints() {
    let state = make_state();
    let ledger = Mutex::new(CommunityLedger::default());
    let runtime = CommunityAttachmentRuntime::default();
    let peer: Option<IpAddr> = Some("198.51.100.7".parse().expect("ip"));

    // 익명 mine=1 -> 401
    let err = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Get, "/api/community/cafes?mine=1", &[], None),
        &ctx_for(None),
        peer,
    )
    .map(|_| ())
    .expect_err("mine anon 401");
    assert_eq!(err.status, 401);

    // 비공개+초대 전용 카페 생성
    let created = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes",
            &[],
            Some(json!({
                "name": "작가 스터디",
                "slug": "writer-study",
                "description": "비공개 초대 스터디",
                "visibility": "private",
                "joinPolicy": "invite",
                "rules": [{ "title": "존중", "description": "서로 배려해요" }]
            })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("create cafe")
    .expect("matched");
    assert_eq!(created.status, 201);

    // 비공개 카페 비회원 GET -> 메타 반환 + viewerCanViewContent: false
    let guest_view = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Get, "/api/community/cafes/writer-study", &[], None),
        &ctx_for(Some("u-outsider")),
        peer,
    )
    .expect("get cafe")
    .expect("matched");
    assert_eq!(guest_view.status, 200);
    assert_eq!(resp_json(&guest_view)["viewerCanViewContent"], false);

    // 초대 코드 없이 가입 시도 -> 403
    let no_code = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/writer-study/membership",
            &[],
            Some(json!({})),
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .map(|_| ())
    .expect_err("invite required 403");
    assert_eq!(no_code.status, 403);

    // 초대 코드 생성 -> POST 201 1회 원문 반환, GET 목록에는 code/codeHash 비노출
    let inv_res = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/writer-study/invites",
            &[],
            Some(json!({ "maxUses": 2, "expiresInDays": 7 })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("create invite")
    .expect("matched");
    assert_eq!(inv_res.status, 201);
    let inv_json = resp_json(&inv_res);
    let code = inv_json["code"].as_str().expect("plaintext code once").to_string();
    let inv_id = inv_json["id"].as_str().expect("invite id").to_string();

    let inv_list = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Get, "/api/community/cafes/writer-study/invites", &[], None),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("list invites")
    .expect("matched");
    assert!(resp_json(&inv_list)[0].get("code").is_none());
    assert!(resp_json(&inv_list)[0].get("codeHash").is_none());

    // 초대 코드로 가입 -> 201
    let joined = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/writer-study/membership",
            &[],
            Some(json!({ "inviteCode": code })),
        ),
        &ctx_for(Some("u-member")),
        peer,
    )
    .expect("join by invite")
    .expect("matched");
    assert_eq!(joined.status, 201);
    assert_eq!(resp_json(&joined)["viewerIsMember"], true);

    // u-mod도 가입 후 역할 변경 검사
    let _ = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/writer-study/membership",
            &[],
            Some(json!({ "inviteCode": code })),
        ),
        &ctx_for(Some("u-mod")),
        peer,
    )
    .expect("join u-mod");

    // 자기 역할 변경 409, role=owner 400
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Patch,
                "/api/community/cafes/writer-study/members/u-owner",
                &[],
                Some(json!({ "role": "admin" })),
            ),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("self role 409")
        .status,
        409
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Patch,
                "/api/community/cafes/writer-study/members/u-mod",
                &[],
                Some(json!({ "role": "owner" })),
            ),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("role owner 400")
        .status,
        400
    );

    // u-mod를 admin으로 승격 -> admin이 owner 역할 변경 시도 403 -> owner 탈퇴 시도 409
    let promoted = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Patch,
            "/api/community/cafes/writer-study/members/u-mod",
            &[],
            Some(json!({ "role": "admin" })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("promote admin")
    .expect("matched");
    assert_eq!(resp_json(&promoted)["role"], "admin");

    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Patch,
                "/api/community/cafes/writer-study/members/u-owner",
                &[],
                Some(json!({ "role": "member" })),
            ),
            &ctx_for(Some("u-mod")),
            peer,
        )
        .map(|_| ())
        .expect_err("admin demote owner 403")
        .status,
        403
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(HttpMethod::Delete, "/api/community/cafes/writer-study/membership", &[], None),
            &ctx_for(Some("u-owner")),
            peer,
        )
        .map(|_| ())
        .expect_err("owner leave 409")
        .status,
        409
    );

    // 차단 검사: 자기 차단 409, 소유자 차단 403, 일반 회원 차단 201 -> 해제 200
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                "/api/community/cafes/writer-study/bans",
                &[],
                Some(json!({ "userId": "u-mod", "reason": "테스트 사유" })),
            ),
            &ctx_for(Some("u-mod")),
            peer,
        )
        .map(|_| ())
        .expect_err("self ban 409")
        .status,
        409
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &req_json(
                HttpMethod::Post,
                "/api/community/cafes/writer-study/bans",
                &[],
                Some(json!({ "userId": "u-owner", "reason": "테스트 사유" })),
            ),
            &ctx_for(Some("u-mod")),
            peer,
        )
        .map(|_| ())
        .expect_err("ban owner 403")
        .status,
        403
    );
    let banned = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/writer-study/bans",
            &[],
            Some(json!({ "userId": "u-member", "reason": "규칙 반복 위반" })),
        ),
        &ctx_for(Some("u-mod")),
        peer,
    )
    .expect("ban member")
    .expect("matched");
    assert_eq!(banned.status, 201);

    let unbanned = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Delete, "/api/community/cafes/writer-study/bans/u-member", &[], None),
        &ctx_for(Some("u-mod")),
        peer,
    )
    .expect("unban")
    .expect("matched");
    assert_eq!(resp_json(&unbanned)["removed"], true);

    // 초대 취소 + 가입 정책 approval 전환 + 가입 신청 승인 + 소유권 이전 + 보관
    let rev = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Delete,
            &format!("/api/community/cafes/writer-study/invites/{inv_id}"),
            &[],
            None,
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("revoke invite")
    .expect("matched");
    assert_eq!(resp_json(&rev)["revoked"], true);

    let _ = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Patch,
            "/api/community/cafes/writer-study",
            &[],
            Some(json!({ "joinPolicy": "approval" })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("patch approval");

    let pending_join = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/writer-study/membership",
            &[],
            Some(json!({ "message": "가입 신청합니다." })),
        ),
        &ctx_for(Some("u-outsider")),
        peer,
    )
    .expect("pending join")
    .expect("matched");
    let req_id = resp_json(&pending_join)["viewerJoinRequestId"]
        .as_str()
        .expect("pending req id")
        .to_string();

    let approved = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Patch,
            &format!("/api/community/cafes/writer-study/join-requests/{req_id}"),
            &[],
            Some(json!({ "decision": "approve" })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("approve join")
    .expect("matched");
    assert_eq!(resp_json(&approved)["status"], "approved");

    let transferred = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes/writer-study/ownership",
            &[],
            Some(json!({ "userId": "u-mod" })),
        ),
        &ctx_for(Some("u-owner")),
        peer,
    )
    .expect("transfer ownership")
    .expect("matched");
    assert_eq!(transferred.status, 201);
    assert_eq!(resp_json(&transferred)["createdBy"], "u-mod");

    let archived = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Delete, "/api/community/cafes/writer-study", &[], None),
        &ctx_for(Some("u-mod")),
        peer,
    )
    .expect("archive cafe")
    .expect("matched");
    assert_eq!(resp_json(&archived)["status"], "archived");

    // 모더레이션 로그 확인
    let logs = handle(
        &state,
        &ledger,
        &runtime,
        &req_json(HttpMethod::Get, "/api/community/cafes/writer-study/moderation-logs", &[], None),
        &ctx_for(Some("u-mod")),
        peer,
    )
    .expect("logs")
    .expect("matched");
    assert!(!resp_json(&logs).as_array().cloned().unwrap_or_default().is_empty());

    // 소유 카페 5개 제한(409) 검증 — 별도 런타임으로 RL 분리
    let rt2 = CommunityAttachmentRuntime::default();
    let led2 = Mutex::new(CommunityLedger::default());
    for i in 0..5 {
        let p_ip: Option<IpAddr> = Some(format!("198.51.100.{}", 10 + i).parse().expect("ip"));
        let res = handle(
            &state,
            &led2,
            &rt2,
            &req_json(
                HttpMethod::Post,
                "/api/community/cafes",
                &[],
                Some(json!({ "name": format!("모임 {i}"), "description": "활성 모임 설명" })),
            ),
            &ctx_for(Some("u-owner")),
            p_ip,
        )
        .expect("create up to 5")
        .expect("matched");
        assert_eq!(res.status, 201);
    }
    let sixth = handle(
        &state,
        &led2,
        &rt2,
        &req_json(
            HttpMethod::Post,
            "/api/community/cafes",
            &[],
            Some(json!({ "name": "여섯째 모임", "description": "초과 모임 설명" })),
        ),
        &ctx_for(Some("u-owner")),
        Some("198.51.100.99".parse().expect("ip")),
    )
    .map(|_| ())
    .expect_err("6th cafe 409");
    assert_eq!(sixth.status, 409);
}
