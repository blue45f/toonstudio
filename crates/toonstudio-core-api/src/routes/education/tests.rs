#![forbid(unsafe_code)]
//! 교육 도메인 핵심 라우트(LTI 제외·기관·반·초대·구성원·과제·채점·수업 계획·이용권) 단위 테스트.

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::policy::{grade_rubric_scores, validate_lesson_plan_document};
use super::{handle, is_education_lti_path, matches_path, EducationLedger};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::OutboundHttpClient;
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

pub(super) const OWNER: &str = "44444444-4444-4444-8444-444444444444";
pub(super) const INSTRUCTOR: &str = "33333333-3333-4333-8333-333333333333";
pub(super) const STUDENT_1: &str = "11111111-1111-4111-8111-111111111111";
pub(super) const STUDENT_2: &str = "22222222-2222-4222-8222-222222222222";
pub(super) const STRANGER: &str = "55555555-5555-4555-8555-555555555555";
pub(super) const ADMIN: &str = "99999999-9999-4999-8999-999999999999";

fn seed_user(storage: &InMemoryStorage, id: &str, role: &str) {
    storage
        .create_user(UserRecord {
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
            linked_providers: BTreeSet::new(),
            created_at: "2026-01-01T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user");
}

pub(super) fn make_state(
    outbound: Option<Arc<dyn OutboundHttpClient>>,
) -> (CoreState, Mutex<EducationLedger>) {
    let storage = Arc::new(InMemoryStorage::new());
    for (uid, role) in [
        (OWNER, "user"),
        (INSTRUCTOR, "user"),
        (STUDENT_1, "user"),
        (STUDENT_2, "user"),
        (STRANGER, "user"),
        (ADMIN, "admin"),
    ] {
        seed_user(&storage, uid, role);
    }
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    let mut state = CoreState::with_storage(cfg, storage, "in-memory");
    if let Some(client) = outbound {
        state = state.with_outbound(client);
    }
    (state, Mutex::new(EducationLedger::default()))
}

pub(super) fn ctx_for(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-edu".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: None,
    }
}

pub(super) fn req(method: HttpMethod, target: &str, body: Option<Value>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let bytes = body
        .map(|v| Bytes::from(serde_json::to_vec(&v).unwrap()))
        .unwrap_or_default();
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![],
        body: bytes,
    }
}

pub(super) fn call(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    method: HttpMethod,
    target: &str,
    uid: Option<&str>,
    body: Option<Value>,
) -> Result<HttpResponse, ApiError> {
    handle(state, ledger, &req(method, target, body), &ctx_for(uid))
        .map(|opt| opt.expect("route must match"))
}

pub(super) fn body_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).expect("json body")
}

pub(super) fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

pub(super) fn setup_class(state: &CoreState, ledger: &Mutex<EducationLedger>) -> (String, String) {
    let inst_res = call(
        state,
        ledger,
        HttpMethod::Post,
        "/api/education/institutions",
        Some(OWNER),
        Some(json!({
            "name": "서울 만화 학원",
            "kind": "academy",
            "region": "서울",
            "contactEmail": "academy@example.kr"
        })),
    )
    .expect("create institution");
    assert_eq!(inst_res.status, 201);
    let inst_id = body_json(&inst_res)["institution"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let class_res = call(
        state,
        ledger,
        HttpMethod::Post,
        &format!("/api/education/institutions/{inst_id}/classes"),
        Some(OWNER),
        Some(json!({ "name": "웹툰 기초 1반", "templateId": "webtoon-foundation" })),
    )
    .expect("create class");
    assert_eq!(class_res.status, 201);
    let class_id = body_json(&class_res)["class"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    (inst_id, class_id)
}

pub(super) fn join_member(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    class_id: &str,
    user_id: &str,
    role: &str,
) -> (String, Value) {
    let inv = call(
        state,
        ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/invites"),
        Some(OWNER),
        Some(json!({ "role": role })),
    )
    .expect("create invite");
    assert_eq!(inv.status, 201);
    let code = body_json(&inv)["code"].as_str().unwrap().to_string();
    let joined = call(
        state,
        ledger,
        HttpMethod::Post,
        "/api/education/classes/join",
        Some(user_id),
        Some(json!({ "code": code })),
    )
    .expect("join class");
    assert_eq!(joined.status, 200);
    (code, body_json(&joined)["member"].clone())
}

#[test]
fn lti_and_education_path_matching_work() {
    for lti in [
        "/api/education/lti",
        "/api/education/lti/",
        "/api/education/lti/jwks",
        "/api/education/lti/launch",
        "/api/education/lti/platforms/p1/login",
        "/api/education/lti/launches/l1/deep-linking",
        "/api/education/lti/launches/l1/deep-linking/response",
        "/api/education/lti-platforms",
        "/api/education/lti-platforms/p1",
        "/api/education/institutions/inst-1/lti-platforms",
        "/api/education/institutions/inst-1/lti-platforms/",
        "/api/education/submissions/sub-1/lti-score",
        "/api/education/submissions/sub-1/lti-score/",
    ] {
        assert!(is_education_lti_path(lti), "expected LTI path: {lti}");
        assert!(matches_path(lti), "LTI path must now match education router: {lti}");
    }
    for native in [
        "/api/education/institutions",
        "/api/education/classes/me",
        "/api/education/classes/c1/conversations",
        "/api/admin/education/licenses",
    ] {
        assert!(!is_education_lti_path(native));
        assert!(matches_path(native));
    }
    assert!(!matches_path("/api/other/education"));
}

#[test]
fn unauthenticated_returns_403_and_institution_class_invite_member_lifecycle() {
    let (state, ledger) = make_state(None);
    let unauth = call(
        &state,
        &ledger,
        HttpMethod::Get,
        "/api/education/institutions",
        None,
        None,
    )
    .err().expect("expected error");
    assert_eq!(unauth.status, 403);
    assert_eq!(unauth.body["message"], json!("로그인이 필요해요."));

    let (inst_id, class_id) = setup_class(&state, &ledger);
    let inst_list = call(
        &state,
        &ledger,
        HttpMethod::Get,
        "/api/education/institutions",
        Some(OWNER),
        None,
    )
    .unwrap();
    assert_eq!(
        header_val(&inst_list, "cache-control"),
        Some("private, no-store, max-age=0")
    );
    assert_eq!(body_json(&inst_list)["items"].as_array().unwrap().len(), 1);

    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/education/classes/{class_id}/invites/students"),
            Some(OWNER),
            Some(json!({ "count": 1, "role": "instructor" })),
        )
        .err().expect("expected error")
        .status,
        400
    );
    let bulk = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/invites/students"),
        Some(OWNER),
        Some(json!({ "count": 2 })),
    )
    .unwrap();
    assert_eq!(bulk.status, 201);
    let bulk_items = body_json(&bulk)["items"].as_array().unwrap().clone();
    assert_eq!(bulk_items.len(), 2);
    let first_id = bulk_items[0]["invite"]["id"].as_str().unwrap();
    let first_code = bulk_items[0]["code"].as_str().unwrap();
    let rev = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/invites/{first_id}/revoke"),
        Some(OWNER),
        None,
    )
    .unwrap();
    assert!(body_json(&rev)["invite"]["revokedAt"].is_string());
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Post,
            "/api/education/classes/join",
            Some(STUDENT_1),
            Some(json!({ "code": first_code })),
        )
        .err().expect("expected error")
        .status,
        409
    );

    let (student_code, member1) = join_member(&state, &ledger, &class_id, STUDENT_1, "student");
    let _ = join_member(&state, &ledger, &class_id, INSTRUCTOR, "instructor");
    let padded_lower = format!("  {}  ", student_code.to_lowercase());
    let rejoin_same = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/education/classes/join",
        Some(STUDENT_1),
        Some(json!({ "code": padded_lower })),
    )
    .unwrap();
    assert_eq!(body_json(&rejoin_same)["member"]["id"], member1["id"]);

    let members_mgr = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/classes/{class_id}/members"),
        Some(INSTRUCTOR),
        None,
    )
    .unwrap();
    let mgr_items = body_json(&members_mgr)["items"].as_array().unwrap().clone();
    let removable: Vec<&str> = mgr_items
        .iter()
        .filter(|m| m["canRemove"] == json!(true))
        .filter_map(|m| m["id"].as_str())
        .collect();
    assert_eq!(removable, vec![member1["id"].as_str().unwrap()]);

    let member_id = member1["id"].as_str().unwrap();
    let joined_at = member1["joinedAt"].as_str().unwrap();
    let removed = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/members/{member_id}/remove"),
        Some(INSTRUCTOR),
        Some(json!({ "studentId": STUDENT_1, "joinedAt": joined_at })),
    )
    .unwrap();
    assert_eq!(body_json(&removed)["member"]["status"], json!("removed"));
    let removed_joined = body_json(&removed)["member"]["joinedAt"]
        .as_str()
        .unwrap()
        .to_string();
    assert_ne!(removed_joined, joined_at);

    let reactivated = call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/education/classes/join",
        Some(STUDENT_1),
        Some(json!({ "code": student_code })),
    )
    .unwrap();
    assert_ne!(
        body_json(&reactivated)["member"]["joinedAt"].as_str().unwrap(),
        removed_joined
    );
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/education/classes/{class_id}/members/{member_id}/remove"),
            Some(OWNER),
            Some(json!({ "studentId": STUDENT_1, "joinedAt": joined_at })),
        )
        .err().expect("expected error")
        .status,
        409
    );

    let enroll = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/institutions/{inst_id}/enrollment"),
        Some(OWNER),
        None,
    )
    .unwrap();
    assert_eq!(body_json(&enroll)["students"], json!(1));
    assert_eq!(body_json(&enroll)["memberships"], json!(1));
    assert!(ledger.lock().unwrap().valid());
}

#[test]
fn assignments_rubric_lesson_plans_and_admin_licenses_work() {
    let (state, ledger) = make_state(None);
    let (inst_id, class_id) = setup_class(&state, &ledger);
    let _ = join_member(&state, &ledger, &class_id, INSTRUCTOR, "instructor");
    let _ = join_member(&state, &ledger, &class_id, STUDENT_1, "student");

    assert_eq!(
        grade_rubric_scores(Some(&json!({
            "direction-composition": 5, "perspective-anatomy": 5,
            "lineart-pressure": 5, "balloon-readability": 4, "finish-polish": 4
        })))
        .unwrap()
        .grade,
        "S"
    );
    assert_eq!(
        grade_rubric_scores(Some(&json!({
            "direction-composition": 3, "perspective-anatomy": 3,
            "lineart-pressure": 3, "balloon-readability": 3, "finish-polish": 2
        })))
        .unwrap()
        .grade,
        "C"
    );
    assert!(grade_rubric_scores(Some(&json!({ "direction-composition": 5 }))).is_none());

    let assign_res = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/assignments"),
        Some(INSTRUCTOR),
        Some(json!({ "title": "3컷 콘티 완성", "week": 1, "dueDate": "2026-12-20" })),
    )
    .unwrap();
    assert_eq!(assign_res.status, 201);
    let assign_id = body_json(&assign_res)["assignment"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let subs_before = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/assignments/{assign_id}/submissions"),
        Some(OWNER),
        None,
    )
    .unwrap();
    assert_eq!(
        body_json(&subs_before)["items"][0]["status"],
        json!("assigned")
    );

    let sub_res = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/assignments/{assign_id}/submissions"),
        Some(STUDENT_1),
        Some(json!({ "contentRef": "https://toonstudio.cloud/studio/w1" })),
    )
    .unwrap();
    let sub_id = body_json(&sub_res)["submission"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let graded = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/submissions/{sub_id}/grades"),
        Some(INSTRUCTOR),
        Some(json!({
            "scores": {
                "direction-composition": 5, "perspective-anatomy": 5,
                "lineart-pressure": 5, "balloon-readability": 5, "finish-polish": 4
            },
            "feedback": "좋아요."
        })),
    )
    .unwrap();
    assert_eq!(
        body_json(&graded)["submission"]["status"],
        json!("critiqued")
    );
    assert_eq!(body_json(&graded)["submission"]["grade"]["grade"], json!("S"));

    let passed = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/submissions/{sub_id}/pass"),
        Some(INSTRUCTOR),
        None,
    )
    .unwrap();
    assert_eq!(body_json(&passed)["submission"]["status"], json!("passed"));

    let plan_doc = json!({
        "version": 1,
        "name": "웹툰 기초반",
        "templateId": "webtoon-foundation",
        "weeks": [{ "week": 1, "title": "콘티", "summary": "기초", "lessonIds": [], "resourceIds": [] }],
        "assignments": [],
        "updatedAt": "2026-12-01T12:00:00.000Z"
    });
    assert!(validate_lesson_plan_document(&plan_doc).is_ok());
    let p1 = call(
        &state,
        &ledger,
        HttpMethod::Put,
        &format!("/api/education/classes/{class_id}/lesson-plan"),
        Some(INSTRUCTOR),
        Some(json!({ "document": plan_doc })),
    )
    .unwrap();
    assert_eq!(body_json(&p1)["plan"]["revision"], json!(1));
    let p2 = call(
        &state,
        &ledger,
        HttpMethod::Put,
        &format!("/api/education/classes/{class_id}/lesson-plan"),
        Some(INSTRUCTOR),
        Some(json!({ "document": plan_doc })),
    )
    .unwrap();
    assert_eq!(body_json(&p2)["plan"]["revision"], json!(2));

    let lic = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/institutions/{inst_id}/licenses"),
        Some(OWNER),
        Some(json!({ "seats": 30, "amountKrw": 990_000, "note": "장부" })),
    )
    .unwrap();
    assert_eq!(lic.status, 201);
    let lic_id = body_json(&lic)["license"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let non_admin = call(
        &state,
        &ledger,
        HttpMethod::Get,
        "/api/admin/education/licenses?limit=10",
        Some(OWNER),
        None,
    )
    .err().expect("expected error");
    assert_eq!(non_admin.status, 403);
    assert_eq!(non_admin.body["message"], json!("관리자만 볼 수 있어요."));

    let admin_ok = call(
        &state,
        &ledger,
        HttpMethod::Get,
        "/api/admin/education/licenses?limit=10",
        Some(ADMIN),
        None,
    )
    .unwrap();
    assert_eq!(body_json(&admin_ok)["items"].as_array().unwrap().len(), 1);

    let voided = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/institutions/{inst_id}/licenses/{lic_id}/void"),
        Some(OWNER),
        None,
    )
    .unwrap();
    assert_eq!(body_json(&voided)["license"]["status"], json!("voided"));
    assert!(ledger.lock().unwrap().valid());
}
