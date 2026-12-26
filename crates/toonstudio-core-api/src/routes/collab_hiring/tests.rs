#![forbid(unsafe_code)]
//! 기존 협업·채용(회의실·팀·경력·상대방 확인) 테스트 보존 및 공용 테스트 하네스.

use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

use super::model::{
    admission_key, member_key, public_confirmation_digest, CareerContent, CareerRecord,
    CareerVersionRecord, ConfirmationRecord, HiringWorkspace, RoomAdmissionRecord, RoomRecord,
    TeamMemberRecord, TeamRecord, CONFIRMATION_TTL_MS,
};
use super::{handle, matches_path};

pub(super) fn build_state(users: &[(&str, &str)]) -> (CoreState, Mutex<HiringWorkspace>) {
    let storage = Arc::new(InMemoryStorage::new());
    for &(uid, role) in users {
        storage
            .create_user(UserRecord {
                id: uid.into(),
                email: format!("{uid}@example.test"),
                name: Some(format!("작가-{uid}")),
                image: None,
                avatar: String::new(),
                role: role.into(),
                status: "active".into(),
                password_hash: None,
                email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
                session_version: 1,
                linked_providers: Default::default(),
                created_at: "2026-01-01T00:00:00.000Z".into(),
                bio: None,
                creator_role_profile: None,
                region_settings: None,
                deleted_at: None,
            })
            .expect("seed user");
    }
    let state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        storage,
        "in-memory",
    );
    (state, Mutex::new(HiringWorkspace::default()))
}

pub(super) fn mk_req(method: HttpMethod, target: &str, body: Vec<u8>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![],
        body: Bytes::from(body),
    }
}

pub(super) fn mk_ctx(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "r".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: 9_999_999_999_999,
        }),
        auth_source: None,
    }
}

pub(super) fn body_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).expect("valid json body")
}

pub(super) fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_ref())
}

pub(super) fn sample_post_body() -> Value {
    json!({
        "type": "team",
        "role": "ink",
        "title": "웹툰 선화 작업자를 모집합니다",
        "payType": "paid",
        "workMode": "remote",
        "details": {
            "description": "주간 연재 웹툰의 선화를 함께 완성할 작가님을 찾고 있습니다. 작업 일정과 분량을 협의합니다.",
            "deliverables": "주 10컷 PSD 납품",
            "terms": "저작권 및 크레딧 협의",
            "compensation": "납품 후 7일 이내 지급",
            "budgetMin": 150000,
            "budgetMax": 300000,
            "budgetUnit": "episode",
            "deadline": "",
            "location": "",
            "genre": "판타지",
            "tools": ["Clip Studio Paint"],
            "portfolioUrl": "https://example.com/sample"
        }
    })
}

pub(super) fn sample_slot_terms(starts_ms: u64, due_ms: u64) -> Value {
    json!({
        "model": "freelance-task",
        "role": "lineart",
        "publicScope": "선화 10컷 작업",
        "quantity": 10,
        "quantityUnit": "cut",
        "startsAt": format_iso8601_utc(starts_ms),
        "dueAt": format_iso8601_utc(due_ms),
        "timeZone": "Asia/Seoul",
        "compensation": "paid",
        "currency": "KRW",
        "minRate": 10000,
        "maxRate": 20000,
        "rateUnit": "cut",
        "tools": ["Clip Studio Paint"],
        "formats": ["PSD"],
        "revisionRounds": 2,
        "acceptanceCriteria": "선화 검수 후 정산",
        "ndaRequired": false,
        "creditPolicy": "필명 표기",
        "portfolioPolicy": "approval-required",
        "aiPolicy": "prohibited"
    })
}

fn sample_content(visibility: &str) -> CareerContent {
    CareerContent {
        title: "연재 선화 작업".into(),
        role: "lineart".into(),
        start_month: "2026-01".into(),
        end_month: Some("2026-06".into()),
        episode_from: Some(1),
        episode_to: Some(5),
        scope: "5회 선화 범위".into(),
        contribution: "선화 직접 제작".into(),
        portfolio_url: "https://example.com/private-evidence".into(),
        cover_image_url: None,
        rights: "owned".into(),
        visibility: visibility.into(),
    }
}

#[test]
fn matches_all_collaboration_and_hiring_prefixes() {
    assert!(matches_path("/api/collaborations"));
    assert!(matches_path("/api/collaborations/posts"));
    assert!(matches_path("/api/collaborations/posts/123"));
    assert!(matches_path("/api/collaborations/reports"));
    assert!(matches_path("/api/collaborations/hiring/positions"));
    assert!(matches_path("/api/collaborations/hiring/resumes"));
    assert!(matches_path("/api/collaborations/rooms"));
    assert!(matches_path("/api/collaborations/rooms/123"));
    assert!(matches_path("/api/collaborations/teams/invitations"));
    assert!(matches_path("/api/collaborations/career/gallery"));
    assert!(matches_path("/api/collaborations/career-confirmations/public-summaries"));
    assert!(!matches_path("/api/collaboration"));
    assert!(!matches_path("/api/collaborations2"));
}

#[test]
fn atomic_redaction_and_member_room_revocation_invariants() {
    let mut ws = HiringWorkspace::default();
    let (team_id, career_id, ver_id, room_id, conf_id) = (
        random_uuid_v4(),
        random_uuid_v4(),
        random_uuid_v4(),
        random_uuid_v4(),
        random_uuid_v4(),
    );
    let now = 1_760_000_000_000u64;
    ws.teams.insert(
        team_id.clone(),
        TeamRecord { id: team_id.clone(), name: "선화팀".into(), owner_id: "author".into(), revision: 1, created_at_ms: now },
    );
    for uid in ["author", "target"] {
        ws.team_members.insert(
            member_key(&team_id, uid),
            TeamMemberRecord { team_id: team_id.clone(), user_id: uid.into(), status: "active".into(), invite_expires_at_ms: None, invite_revision: 1 },
        );
    }
    ws.rooms.insert(
        room_id.clone(),
        RoomRecord {
            id: room_id.clone(), title: "주간 회의".into(), kind: "meeting".into(), host_id: "author".into(),
            team_id: Some(team_id.clone()), application_id: None, starts_at_ms: now, ends_at_ms: now + 3_600_000,
            status: "live".into(), epoch: 1, created_at_ms: now,
        },
    );
    ws.room_admissions.insert(
        admission_key(&room_id, "target"),
        RoomAdmissionRecord { room_id: room_id.clone(), user_id: "target".into(), status: "admitted".into(), epoch: 1 },
    );
    let content = sample_content("public");
    ws.careers.insert(
        career_id.clone(),
        CareerRecord {
            id: career_id.clone(), user_id: "author".into(), revision: 1, rights: "owned".into(),
            visibility: "public".into(), content: content.clone(), updated_at_ms: now, current_version_id: ver_id.clone(),
        },
    );
    ws.confirmations.insert(
        conf_id.clone(),
        ConfirmationRecord {
            id: conf_id.clone(), requester_id: "author".into(), target_id: "target".into(),
            career_id: career_id.clone(), version_id: ver_id, version_revision: 1, team_id: team_id.clone(),
            requester_membership_revision: 1, target_membership_revision: 1, snapshot: Some(content.clone()),
            source_digest: sha256_hex(b"src"), consent: "exact-version-2026-09-20".into(),
            state: "confirmed".into(), revision: 2, created_at_ms: now, expires_at_ms: now + CONFIRMATION_TTL_MS,
            confirmed_at_ms: Some(now + 1000), redacted_at_ms: None, redaction_reason: None,
        },
    );
    assert_eq!(public_confirmation_digest(&content).len(), 64);
    ws.revoke_member_rooms(&team_id, "target");
    ws.redact_confirmations(
        |c| c.team_id == team_id && (c.requester_id == "target" || c.target_id == "target"),
        "relationship-ended",
        now + 5000,
    );
    assert_eq!(ws.rooms[&room_id].epoch, 2);
    assert_eq!(ws.room_admissions[&admission_key(&room_id, "target")].status, "removed");
    assert!(ws.confirmations[&conf_id].snapshot.is_none());
    assert_eq!(ws.confirmations[&conf_id].state, "revoked");
    assert_eq!(ws.confirmations[&conf_id].redaction_reason.as_deref(), Some("relationship-ended"));
    assert!(ws.valid());
}

#[test]
fn http_contract_auth_public_revoke_expiry_media_503_and_participant_isolation() {
    let (state, ledger) = build_state(&[("host", "user"), ("guest1", "user"), ("guest2", "user")]);
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/rooms", vec![]), &mk_ctx(None))
            .err().expect("401").status,
        401
    );
    let gallery = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/career/gallery", vec![]), &mk_ctx(None))
        .unwrap().unwrap();
    assert_eq!(gallery.status, 200);

    let now = unix_timestamp_ms();
    let (team_id, career_id, ver_id, conf_id, room_id) = (
        random_uuid_v4(), random_uuid_v4(), random_uuid_v4(), random_uuid_v4(), random_uuid_v4(),
    );
    let content = sample_content("public");
    {
        let mut ws = ledger.lock().unwrap();
        ws.teams.insert(team_id.clone(), TeamRecord { id: team_id.clone(), name: "선화팀".into(), owner_id: "host".into(), revision: 1, created_at_ms: now });
        for uid in ["host", "guest1", "guest2"] {
            ws.team_members.insert(member_key(&team_id, uid), TeamMemberRecord { team_id: team_id.clone(), user_id: uid.into(), status: "active".into(), invite_expires_at_ms: None, invite_revision: 1 });
        }
        ws.careers.insert(career_id.clone(), CareerRecord { id: career_id.clone(), user_id: "host".into(), revision: 100, rights: "owned".into(), visibility: "public".into(), content: content.clone(), updated_at_ms: now, current_version_id: ver_id.clone() });
        ws.career_versions.insert(ver_id.clone(), CareerVersionRecord { id: ver_id.clone(), career_id: career_id.clone(), revision: 100, content: content.clone(), created_at_ms: now });
        ws.confirmations.insert(conf_id.clone(), ConfirmationRecord {
            id: conf_id.clone(), requester_id: "host".into(), target_id: "guest1".into(),
            career_id: career_id.clone(), version_id: ver_id.clone(), version_revision: 100,
            team_id: team_id.clone(), requester_membership_revision: 1, target_membership_revision: 1,
            snapshot: Some(content.clone()), source_digest: public_confirmation_digest(&content),
            consent: "exact-version-2026-09-20".into(), state: "confirmed".into(), revision: 2,
            created_at_ms: now, expires_at_ms: now + CONFIRMATION_TTL_MS, confirmed_at_ms: Some(now),
            redacted_at_ms: None, redaction_reason: None,
        });
        ws.rooms.insert(room_id.clone(), RoomRecord { id: room_id.clone(), title: "회의".into(), kind: "meeting".into(), host_id: "host".into(), team_id: Some(team_id.clone()), application_id: None, starts_at_ms: now - 1000, ends_at_ms: now + 3_600_000, status: "live".into(), epoch: 1, created_at_ms: now - 2000 });
        for uid in ["host", "guest1", "guest2"] {
            ws.room_admissions.insert(admission_key(&room_id, uid), RoomAdmissionRecord { room_id: room_id.clone(), user_id: uid.into(), status: "admitted".into(), epoch: 1 });
        }
    }
    let pub_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/collaborations/career-confirmations/public-summaries", serde_json::to_vec(&json!({ "careerIds": [career_id] })).unwrap()), &mk_ctx(None)).unwrap().unwrap();
    assert_eq!(pub_res.status, 201);
    let pub_body = body_json(&pub_res);
    assert_eq!(pub_body.as_array().unwrap().len(), 1);
    assert!(pub_body[0].get("portfolioUrl").is_none() && pub_body[0].get("snapshot").is_none());

    let room_res = handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/rooms/{room_id}"), vec![]), &mk_ctx(Some("guest1"))).unwrap().unwrap();
    let room_body = body_json(&room_res);
    let p_ids: Vec<&str> = room_body["participants"].as_array().unwrap().iter().map(|v| v["userId"].as_str().unwrap()).collect();
    assert_eq!(p_ids.len(), 2);
    assert!(!p_ids.contains(&"guest2"));
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/rooms/{room_id}/media"), serde_json::to_vec(&json!({ "expectedEpoch": 1 })).unwrap()), &mk_ctx(Some("host"))).err().unwrap().status, 503);

    let exp_conf = random_uuid_v4();
    ledger.lock().unwrap().confirmations.insert(exp_conf.clone(), ConfirmationRecord {
        id: exp_conf.clone(), requester_id: "host".into(), target_id: "guest1".into(),
        career_id: career_id.clone(), version_id: ver_id, version_revision: 100,
        team_id, requester_membership_revision: 1, target_membership_revision: 1,
        snapshot: Some(content.clone()), source_digest: public_confirmation_digest(&content),
        consent: "exact-version-2026-09-20".into(), state: "requested".into(), revision: 1,
        created_at_ms: now - CONFIRMATION_TTL_MS - 2000, expires_at_ms: now - 1000,
        confirmed_at_ms: None, redacted_at_ms: None, redaction_reason: None,
    });
    let exp_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/career-confirmations/requests/{exp_conf}/actions"), serde_json::to_vec(&json!({ "action": "declined", "expectedRevision": 1, "mutationId": random_uuid_v4() })).unwrap()), &mk_ctx(Some("guest1"))).unwrap().unwrap();
    assert_eq!(exp_res.status, 201);
    assert_eq!(body_json(&exp_res)["state"], "expired");

    let rev_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/career/{career_id}/revoke"), vec![]), &mk_ctx(Some("host"))).unwrap().unwrap();
    assert_eq!(rev_res.status, 201);
    assert_eq!(body_json(&rev_res)["revision"], 101);

    state.storage.soft_delete_user("guest2", "2026-06-01T00:00:00Z").expect("deactivate guest2");
    ledger.lock().unwrap().room_admissions.get_mut(&admission_key(&room_id, "guest2")).unwrap().status = "waiting".into();
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/rooms/{room_id}/host"), serde_json::to_vec(&json!({ "expectedEpoch": 1, "action": "admit", "targetAccountId": "guest2" })).unwrap()), &mk_ctx(Some("guest1"))).err().unwrap().status, 403);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/rooms/{room_id}/host"), serde_json::to_vec(&json!({ "expectedEpoch": 1, "action": "admit", "targetAccountId": "guest2" })).unwrap()), &mk_ctx(Some("host"))).err().unwrap().status, 403);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/rooms/{room_id}/host"), serde_json::to_vec(&json!({ "expectedEpoch": 1, "action": "remove", "targetAccountId": "guest2" })).unwrap()), &mk_ctx(Some("host"))).unwrap().unwrap().status, 201);
}

#[test]
fn write_rate_gate_keeps_order_bounded_and_preserves_active_buckets() {
    use super::records::WriteRateGate;
    let mut gate = WriteRateGate::default();
    let base = 1_760_000_000_000u64;

    // Repeated writes to the same key must never push duplicate entries into `order`.
    for i in 0..20u64 {
        assert!(gate.check_and_record("active-u", "post", 25, base + i * 1_000));
        assert_eq!(gate.debug_lens(), (1, 1));
    }
    assert!(!gate.check_and_record("zero-u", "post", 0, base));
    assert_eq!(gate.debug_lens(), (1, 1));

    // Fill up to MAX_KEYS total keys while repeatedly hitting a fresh key; `order.len()` must stay == `buckets.len()`.
    assert!(gate.check_and_record("keep-me", "post", 10, base));
    for _ in 0..8 {
        assert!(gate.check_and_record("keep-me", "post", 10, base + 100));
    }
    for i in 0..(WriteRateGate::MAX_KEYS - 2) {
        assert!(gate.check_and_record(&format!("fill-{i}"), "post", 5, base));
    }
    assert_eq!(gate.debug_lens(), (WriteRateGate::MAX_KEYS, WriteRateGate::MAX_KEYS));

    // Evicting `active-u` (oldest) must NOT evict `keep-me`, and `keep-me`'s 9/10 count must remain intact.
    assert!(gate.check_and_record("extra-1", "post", 5, base));
    assert_eq!(gate.debug_lens(), (WriteRateGate::MAX_KEYS, WriteRateGate::MAX_KEYS));
    assert!(gate.check_and_record("keep-me", "post", 10, base + 200));
    assert!(!gate.check_and_record("keep-me", "post", 10, base + 300));
    assert_eq!(gate.debug_lens(), (WriteRateGate::MAX_KEYS, WriteRateGate::MAX_KEYS));
}

#[test]
fn moderate_post_checks_staff_before_write_gate_and_body_parsing() {
    let (state, ledger) = build_state(&[("member", "user")]);
    let err = handle(
        &state,
        &ledger,
        &mk_req(HttpMethod::Patch, "/api/collaborations/posts/not-a-uuid/visibility", b"{bad".to_vec()),
        &mk_ctx(Some("member")),
    )
    .err()
    .unwrap();
    assert_eq!(err.status, 403);
    assert_eq!(ledger.lock().unwrap().write_rate_gates.debug_lens(), (0, 0));
}
