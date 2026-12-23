#![forbid(unsafe_code)]
//! 교육 도메인 Canvas 연동·포트폴리오 ZIP·교실 대화 공유·원장 직렬화 단위 테스트.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::json;

use super::canvas_client::{
    decrypt_canvas_token, encrypt_canvas_token, format_canvas_feedback_comment,
    resolve_canvas_encryption_key_with_env,
};
use super::canvas_integration::{connect_canvas_with_env, send_canvas_feedback_with_env};
use super::model::RubricScores;
use super::policy::{create_invite_code, is_canvas_base_url};
use super::portfolio_archive::{
    build_education_portfolio_zip, is_allowed_portfolio_zip_path, PortfolioZipEntry,
};
use super::tests::{
    body_json, call, ctx_for, header_val, join_member, make_state, req, setup_class, INSTRUCTOR,
    OWNER, STUDENT_1, STUDENT_2,
};
use super::EducationLedger;
use crate::crypto::{base64_encode, random_uuid_v4, sha256_hex};
use crate::http_types::{HttpMethod, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::routes::domain_store::Ledger;

struct StubCanvasOutbound {
    calls: AtomicUsize,
    fail_first_status: Option<u16>,
    network_error: bool,
    last_body: Mutex<String>,
}

impl StubCanvasOutbound {
    fn ok() -> Self {
        Self {
            calls: AtomicUsize::new(0),
            fail_first_status: None,
            network_error: false,
            last_body: Mutex::new(String::new()),
        }
    }

    fn fail_first(status: u16) -> Self {
        Self {
            calls: AtomicUsize::new(0),
            fail_first_status: Some(status),
            network_error: false,
            last_body: Mutex::new(String::new()),
        }
    }

    fn unreachable() -> Self {
        Self {
            calls: AtomicUsize::new(0),
            fail_first_status: None,
            network_error: true,
            last_body: Mutex::new(String::new()),
        }
    }
}

impl OutboundHttpClient for StubCanvasOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let idx = self.calls.fetch_add(1, Ordering::SeqCst);
        if let Some(ref b) = req.body {
            if let Ok(mut guard) = self.last_body.lock() {
                *guard = String::from_utf8_lossy(b).into_owned();
            }
        }
        if self.network_error {
            return Err(OutboundError::Network);
        }
        if idx == 0 {
            if let Some(status) = self.fail_first_status {
                return Ok(OutboundResponse {
                    status,
                    headers: vec![],
                    body: Bytes::from_static(br#"{"message":"nope"}"#),
                });
            }
        }
        Ok(OutboundResponse {
            status: 200,
            headers: vec![("content-type".into(), "application/json".into())],
            body: Bytes::from_static(
                br#"{"id":56,"submission_comments":[{"id":789,"comment":"ok"}]}"#,
            ),
        })
    }
}

#[test]
fn canvas_crypto_url_guard_and_three_phase_feedback_delivery_work() {
    let key_b64 = base64_encode(&[7_u8; 32]);
    let env_ok = |k: &str| {
        if k == "EDUCATION_CANVAS_ENCRYPTION_KEY" {
            Some(key_b64.clone())
        } else {
            None
        }
    };
    let key = resolve_canvas_encryption_key_with_env(&env_ok).unwrap();
    let sealed = encrypt_canvas_token("secret-canvas-token", &key).unwrap();
    assert!(sealed.starts_with("v1."));
    assert!(!sealed.contains("secret-canvas-token"));
    assert_eq!(
        decrypt_canvas_token(&sealed, &key).unwrap(),
        "secret-canvas-token"
    );
    assert!(decrypt_canvas_token(&sealed, &[9_u8; 32]).is_err());

    assert!(is_canvas_base_url("https://school.instructure.com"));
    assert!(!is_canvas_base_url("http://school.instructure.com"));
    assert!(!is_canvas_base_url("https://localhost"));
    assert!(!is_canvas_base_url("https://169.254.169.254"));
    assert!(!is_canvas_base_url("https://school.instructure.com:8443"));
    assert!(!is_canvas_base_url("https://school.instructure.com/path"));

    let scores = RubricScores {
        direction_composition: 4,
        perspective_anatomy: 4,
        lineart_pressure: 5,
        balloon_readability: 4,
        finish_polish: 4,
    };
    let comment = format_canvas_feedback_comment(&scores, 21, "A", "여백을 넓혀 보세요.");
    assert!(comment.contains("[ToonStudio 피드백] 등급 A · 합계 21/25점"));

    let stub = Arc::new(StubCanvasOutbound::fail_first(404));
    let (state, ledger) = make_state(Some(Arc::clone(&stub) as Arc<dyn OutboundHttpClient>));
    let (inst_id, class_id) = setup_class(&state, &ledger);
    let _ = join_member(&state, &ledger, &class_id, INSTRUCTOR, "instructor");
    let _ = join_member(&state, &ledger, &class_id, STUDENT_1, "student");
    let assign_id = body_json(
        &call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/education/classes/{class_id}/assignments"),
            Some(INSTRUCTOR),
            Some(json!({ "title": "1주차", "week": 1 })),
        )
        .unwrap(),
    )["assignment"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let sub_id = body_json(
        &call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/education/assignments/{assign_id}/submissions"),
            Some(STUDENT_1),
            Some(json!({ "contentRef": "https://toonstudio.cloud/w/1" })),
        )
        .unwrap(),
    )["submission"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/submissions/{sub_id}/grades"),
        Some(INSTRUCTOR),
        Some(json!({ "scores": scores, "feedback": "좋아요" })),
    )
    .unwrap();

    let missing_env = |_: &str| -> Option<String> { None };
    let err_503 = connect_canvas_with_env(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/education/institutions/{inst_id}/canvas-connection"),
            Some(json!({ "canvasBaseUrl": "https://school.instructure.com", "apiToken": "tok-1" })),
        ),
        &ctx_for(Some(OWNER)),
        &inst_id,
        &missing_env,
    )
    .err().expect("expected error");
    assert_eq!(err_503.status, 503);

    let conn = connect_canvas_with_env(
        &state,
        &ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/education/institutions/{inst_id}/canvas-connection"),
            Some(json!({ "canvasBaseUrl": "https://school.instructure.com", "apiToken": "tok-1" })),
        ),
        &ctx_for(Some(OWNER)),
        &inst_id,
        &env_ok,
    )
    .unwrap();
    assert_eq!(conn.status, 201);
    assert!(!serde_json::to_string(&body_json(&conn))
        .unwrap()
        .contains("tok-1"));

    let mapped = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/institutions/{inst_id}/canvas-rubric-mappings"),
        Some(OWNER),
        Some(json!({
            "canvasCourseId": "12",
            "canvasAssignmentId": "34",
            "mappings": [{ "axis": "direction-composition", "criterionId": "crit-1", "pointsPossible": 10 }]
        })),
    )
    .unwrap();
    assert_eq!(mapped.status, 201);

    let send_req = req(
        HttpMethod::Post,
        &format!("/api/education/submissions/{sub_id}/canvas-feedback"),
        Some(json!({ "canvasCourseId": "12", "canvasAssignmentId": "34", "canvasUserId": "56" })),
    );
    let fail_err = send_canvas_feedback_with_env(
        &state,
        &ledger,
        &send_req,
        &ctx_for(Some(INSTRUCTOR)),
        &sub_id,
        &env_ok,
    )
    .err().expect("expected error");
    assert_eq!(fail_err.status, 400);

    let ok_res = send_canvas_feedback_with_env(
        &state,
        &ledger,
        &send_req,
        &ctx_for(Some(INSTRUCTOR)),
        &sub_id,
        &env_ok,
    )
    .unwrap();
    assert_eq!(body_json(&ok_res)["delivery"]["status"], json!("sent"));
    assert_eq!(
        body_json(&ok_res)["delivery"]["canvasCommentId"],
        json!("789")
    );
    assert!(stub
        .last_body
        .lock()
        .unwrap()
        .contains("rubric_assessment%5Bcrit-1%5D%5Bpoints%5D=8"));

    let dup_err = send_canvas_feedback_with_env(
        &state,
        &ledger,
        &send_req,
        &ctx_for(Some(INSTRUCTOR)),
        &sub_id,
        &env_ok,
    )
    .err().expect("expected error");
    assert_eq!(dup_err.status, 409);

    let deliveries = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/submissions/{sub_id}/canvas-feedback"),
        Some(INSTRUCTOR),
        None,
    )
    .unwrap();
    assert_eq!(body_json(&deliveries)["items"].as_array().unwrap().len(), 2);

    let (net_state, net_ledger) = make_state(Some(
        Arc::new(StubCanvasOutbound::unreachable()) as Arc<dyn OutboundHttpClient>
    ));
    let (ni, nc) = setup_class(&net_state, &net_ledger);
    let _ = join_member(&net_state, &net_ledger, &nc, STUDENT_1, "student");
    let na = body_json(
        &call(
            &net_state,
            &net_ledger,
            HttpMethod::Post,
            &format!("/api/education/classes/{nc}/assignments"),
            Some(OWNER),
            Some(json!({ "title": "과제", "week": 1 })),
        )
        .unwrap(),
    )["assignment"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let ns = body_json(
        &call(
            &net_state,
            &net_ledger,
            HttpMethod::Post,
            &format!("/api/education/assignments/{na}/submissions"),
            Some(STUDENT_1),
            Some(json!({ "contentRef": "ref" })),
        )
        .unwrap(),
    )["submission"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    call(
        &net_state,
        &net_ledger,
        HttpMethod::Post,
        &format!("/api/education/submissions/{ns}/grades"),
        Some(OWNER),
        Some(json!({ "scores": scores })),
    )
    .unwrap();
    connect_canvas_with_env(
        &net_state,
        &net_ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/education/institutions/{ni}/canvas-connection"),
            Some(json!({ "canvasBaseUrl": "https://school.instructure.com", "apiToken": "tok-2" })),
        ),
        &ctx_for(Some(OWNER)),
        &ni,
        &env_ok,
    )
    .unwrap();
    let unreach_err = send_canvas_feedback_with_env(
        &net_state,
        &net_ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/education/submissions/{ns}/canvas-feedback"),
            Some(json!({ "canvasCourseId": "12", "canvasAssignmentId": "34", "canvasUserId": "56" })),
        ),
        &ctx_for(Some(OWNER)),
        &ns,
        &env_ok,
    )
    .err().expect("expected error");
    assert_eq!(unreach_err.status, 503);
}

#[test]
fn portfolio_stored_zip_download_and_lazy_expiry_410_work() {
    assert!(is_allowed_portfolio_zip_path("portfolio.json"));
    assert!(is_allowed_portfolio_zip_path(&format!(
        "students/{STUDENT_1}/portfolio.md"
    )));
    assert!(!is_allowed_portfolio_zip_path("../etc/passwd"));
    assert!(!is_allowed_portfolio_zip_path(
        "students/not-uuid/portfolio.json"
    ));

    let zip = build_education_portfolio_zip(&[
        PortfolioZipEntry {
            path: "portfolio.json".into(),
            bytes: br#"{"version":1}"#.to_vec(),
        },
        PortfolioZipEntry {
            path: "portfolio.md".into(),
            bytes: b"# test\n".to_vec(),
        },
    ])
    .unwrap();
    assert_eq!(&zip.bytes[0..4], &[0x50, 0x4b, 0x03, 0x04]);
    assert_eq!(zip.sha256, sha256_hex(&zip.bytes));

    let (state, ledger) = make_state(Some(
        Arc::new(StubCanvasOutbound::ok()) as Arc<dyn OutboundHttpClient>
    ));
    let (_, class_id) = setup_class(&state, &ledger);
    let _ = join_member(&state, &ledger, &class_id, INSTRUCTOR, "instructor");
    let _ = join_member(&state, &ledger, &class_id, STUDENT_1, "student");
    let _ = join_member(&state, &ledger, &class_id, STUDENT_2, "student");

    let personal = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/portfolio-exports"),
        Some(STUDENT_1),
        Some(json!({ "kind": "personal" })),
    )
    .unwrap();
    assert_eq!(personal.status, 202);
    let export_id = body_json(&personal)["export"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(body_json(&personal)["export"]["status"], json!("ready"));

    let dl = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/portfolio-exports/{export_id}/download"),
        Some(STUDENT_1),
        None,
    )
    .unwrap();
    assert_eq!(dl.status, 200);
    assert_eq!(header_val(&dl, "content-type"), Some("application/zip"));
    assert!(header_val(&dl, "content-disposition")
        .unwrap()
        .starts_with("attachment; filename=\"toonstudio-portfolio-personal-"));
    let ResponseBody::Bytes(ref zip_bytes) = dl.body else {
        panic!("expected bytes");
    };
    assert_eq!(&zip_bytes[0..4], &[0x50, 0x4b, 0x03, 0x04]);

    let class_exp = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/portfolio-exports"),
        Some(INSTRUCTOR),
        Some(json!({ "kind": "class" })),
    )
    .unwrap();
    assert_eq!(class_exp.status, 202);
    let class_exp_id = body_json(&class_exp)["export"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    ledger
        .lock()
        .unwrap()
        .portfolio_exports
        .get_mut(&class_exp_id)
        .unwrap()
        .expires_at_ms = Some(1);
    let gone_err = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/portfolio-exports/{class_exp_id}/download"),
        Some(INSTRUCTOR),
        None,
    )
    .err().expect("expected error");
    assert_eq!(gone_err.status, 410);
    let after = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/portfolio-exports/{class_exp_id}"),
        Some(INSTRUCTOR),
        None,
    )
    .unwrap();
    assert_eq!(body_json(&after)["export"]["status"], json!("expired"));
}

#[test]
fn conversations_consent_generation_pagination_review_and_revoke_work() {
    let (state, ledger) = make_state(None);
    let (inst_id, class_id) = setup_class(&state, &ledger);
    let _ = join_member(&state, &ledger, &class_id, INSTRUCTOR, "instructor");
    let (student_code, member1) = join_member(&state, &ledger, &class_id, STUDENT_1, "student");
    let _ = join_member(&state, &ledger, &class_id, STUDENT_2, "student");

    let req_id = random_uuid_v4();
    let payload = json!({
        "requestId": req_id,
        "title": "장면 구성 질문",
        "consent": true,
        "consentVersion": 1,
        "messages": [
            { "id": "m-1", "role": "user", "speaker": "나", "content": "이 컷 구도 어떤가요?" },
            { "id": "m-2", "role": "assistant", "speaker": "튜터", "content": "시점을 낮춰 보세요." }
        ]
    });

    let c1 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/conversations"),
        Some(STUDENT_1),
        Some(payload.clone()),
    )
    .unwrap();
    assert_eq!(c1.status, 201);
    let conv_id = body_json(&c1)["conversation"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let c2 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/conversations"),
        Some(STUDENT_1),
        Some(payload),
    )
    .unwrap();
    assert_eq!(body_json(&c2)["conversation"]["id"], json!(conv_id));
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/education/classes/{class_id}/conversations"),
            Some(STUDENT_1),
            Some(json!({
                "requestId": req_id,
                "title": "바뀐 제목",
                "consent": true,
                "consentVersion": 1,
                "messages": [{ "id": "m-1", "role": "user", "speaker": "나", "content": "다른 내용" }]
            })),
        )
        .err().expect("expected error")
        .status,
        409
    );

    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Get,
            &format!("/api/education/classes/{class_id}/conversations/{conv_id}"),
            Some(STUDENT_2),
            None,
        )
        .err().expect("expected error")
        .status,
        404
    );
    let rev1 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/conversations/{conv_id}/review"),
        Some(INSTRUCTOR),
        Some(json!({ "revision": 1, "status": "approved", "reason": "명확해요." })),
    )
    .unwrap();
    assert_eq!(body_json(&rev1)["conversation"]["revision"], json!(2));
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/education/classes/{class_id}/conversations/{conv_id}/review"),
            Some(OWNER),
            Some(json!({ "revision": 1, "status": "rejected", "reason": "오래된 검토" })),
        )
        .err().expect("expected error")
        .status,
        409
    );

    for idx in 0..50 {
        call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/education/classes/{class_id}/conversations"),
            Some(STUDENT_1),
            Some(json!({
                "requestId": random_uuid_v4(),
                "title": format!("대화 {idx:02}"),
                "consent": true,
                "consentVersion": 1,
                "messages": [{ "id": "m-1", "role": "user", "speaker": "나", "content": "본문" }]
            })),
        )
        .unwrap();
    }
    let page1 = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/classes/{class_id}/conversations"),
        Some(STUDENT_1),
        None,
    )
    .unwrap();
    let p1_json = body_json(&page1);
    assert_eq!(p1_json["items"].as_array().unwrap().len(), 50);
    let cursor = p1_json["nextCursor"].as_str().unwrap();
    let page2 = call(
        &state,
        &ledger,
        HttpMethod::Get,
        &format!("/api/education/classes/{class_id}/conversations?cursor={cursor}"),
        Some(STUDENT_1),
        None,
    )
    .unwrap();
    assert_eq!(body_json(&page2)["items"].as_array().unwrap().len(), 1);
    assert!(body_json(&page2)["nextCursor"].is_null());

    let member_id = member1["id"].as_str().unwrap();
    let joined_at = member1["joinedAt"].as_str().unwrap();
    call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/members/{member_id}/remove"),
        Some(OWNER),
        Some(json!({ "studentId": STUDENT_1, "joinedAt": joined_at })),
    )
    .unwrap();
    call(
        &state,
        &ledger,
        HttpMethod::Post,
        "/api/education/classes/join",
        Some(STUDENT_1),
        Some(json!({ "code": student_code })),
    )
    .unwrap();
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Get,
            &format!("/api/education/classes/{class_id}/conversations/{conv_id}"),
            Some(INSTRUCTOR),
            None,
        )
        .err().expect("expected error")
        .status,
        404
    );

    ledger
        .lock()
        .unwrap()
        .institutions
        .get_mut(&inst_id)
        .unwrap()
        .status = "suspended".into();
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Post,
            &format!("/api/education/classes/{class_id}/conversations/{conv_id}/revoke"),
            Some(STUDENT_1),
            Some(json!({ "studentId": STUDENT_1 })),
        )
        .err().expect("expected error")
        .status,
        400
    );
    let revoked1 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/conversations/{conv_id}/revoke"),
        Some(STUDENT_1),
        Some(json!({})),
    )
    .unwrap();
    let revoked2 = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/conversations/{conv_id}/revoke"),
        Some(STUDENT_1),
        Some(json!({})),
    )
    .unwrap();
    assert_eq!(
        body_json(&revoked1)["conversation"]["status"],
        json!("revoked")
    );
    assert_eq!(
        body_json(&revoked1)["conversation"]["revision"],
        body_json(&revoked2)["conversation"]["revision"]
    );

    assert_eq!(create_invite_code().len(), 12);
    let snap = serde_json::to_value(&*ledger.lock().unwrap()).unwrap();
    let restored: EducationLedger = serde_json::from_value(snap).unwrap();
    assert!(restored.valid());
    assert_eq!(restored, *ledger.lock().unwrap());
}

#[test]
fn portfolio_zip_path_allowlist_accepts_pg_and_standalone_user_uuids_only() {
    use super::portfolio_archive::is_allowed_portfolio_zip_path;
    assert!(is_allowed_portfolio_zip_path(
        "students/11111111-2222-3333-4444-555555555555/portfolio.json"
    ));
    assert!(is_allowed_portfolio_zip_path(
        "students/usr_11111111-2222-3333-4444-555555555555/portfolio.md"
    ));
    assert!(!is_allowed_portfolio_zip_path(
        "students/usr_not-a-uuid/portfolio.json"
    ));
    assert!(!is_allowed_portfolio_zip_path("../etc/passwd"));
}
