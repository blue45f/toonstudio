#![forbid(unsafe_code)]
//! 교육 LTI 1.3 전체 런치·딥 링킹·AGS 흐름, 계정 탈취 방어, 동의 세대 전진, 스냅샷 호환성 통합 단위 테스트.

use std::collections::BTreeSet;
use std::sync::atomic::Ordering;
use std::sync::Arc;

use serde_json::{json, Map, Value};
use url::Url;

use super::lti_handlers::{
    create_deep_linking_response_with_env, get_deep_linking_launch_with_env, launch_with_env,
    post_submission_score_with_env, register_platform_with_env, start_login_with_env,
};
use super::lti_launch_and_ags::{
    build_lti_tool_jwks, load_lti_tool_key_with_env, verify_lti_id_token, VerifyIdTokenOptions,
};
use super::lti_launch_flow::complete_launch_core;
use super::lti_state_and_policy::issue_lti_state;
use super::lti_tests::{
    base_launch_payload, form_post_req, lti_env, sign_platform_jwt, MockLtiOutbound,
    AUTH_LOGIN_URL, CLIENT_ID, DEPLOYMENT_ID, ISSUER, LINEITEM_URL, NOW_MS, TEST_STATE_SECRET,
    TOKEN_URL, TOOL_BASE,
};
use super::rsa_rs256::rs256_verify;
use super::tests::{
    body_json, call, ctx_for, header_val, make_state, req, setup_class, OWNER, STRANGER,
};
use super::EducationLedger;
use crate::aes_gcm::{decrypt_session_cookie_token, verify_session_token};
use crate::crypto::{base64url_decode, random_uuid_v4};
use crate::http_types::HttpMethod;
use crate::outbound_http::OutboundHttpClient;
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::storage_types::UserRecord;

fn register_canvas_platform<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &std::sync::Mutex<EducationLedger>,
    inst_id: &str,
    jwks_url: &str,
    env: &F,
) -> String {
    let created = register_platform_with_env(
        state,
        ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/education/institutions/{inst_id}/lti-platforms"),
            Some(json!({
                "name": "Canvas",
                "issuer": ISSUER,
                "clientId": CLIENT_ID,
                "authLoginUrl": AUTH_LOGIN_URL,
                "authTokenUrl": TOKEN_URL,
                "keySetUrl": jwks_url,
                "deploymentId": DEPLOYMENT_ID,
            })),
        ),
        &ctx_for(Some(OWNER)),
        inst_id,
        env,
    )
    .unwrap();
    body_json(&created)["platform"]["id"]
        .as_str()
        .unwrap()
        .to_string()
}

#[test]
fn lti_full_login_launch_deep_linking_and_ags_flow() {
    let jwks_url = format!(
        "https://canvas.example.edu/api/lti/security/jwks?fixture={}",
        random_uuid_v4()
    );
    let mock = Arc::new(MockLtiOutbound::new(jwks_url.clone(), 200));
    let (state, ledger) = make_state(Some(Arc::clone(&mock) as Arc<dyn OutboundHttpClient>));
    let (inst_id, _) = setup_class(&state, &ledger);
    let env_ok = lti_env(true);

    let plat_id = register_canvas_platform(&state, &ledger, &inst_id, &jwks_url, &env_ok);

    // 학생이 강사보다 먼저 런치하면 실패하되 고아 사용자를 남기지 않아야 한다.
    let early_st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let early_jwt = sign_platform_jwt(base_launch_payload(&early_st.nonce, json!({})));
    assert_eq!(
        complete_launch_core(&state, &ledger, &early_jwt, &early_st.state, &env_ok, NOW_MS)
            .err()
            .unwrap()
            .status,
        400
    );
    assert!(state.storage.find_user_by_email("student@example.edu").is_none());

    // Route 5: login redirect
    let login_res = start_login_with_env(
        &state,
        &ledger,
        &req(
            HttpMethod::Get,
            &format!("/api/education/lti/platforms/{plat_id}/login?login_hint=teacher@example.edu"),
            None,
        ),
        &plat_id,
        &env_ok,
        NOW_MS,
    )
    .unwrap();
    assert_eq!(login_res.status, 302);
    let auth_loc = Url::parse(header_val(&login_res, "location").unwrap()).unwrap();
    let qp: Map<String, Value> = auth_loc
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), json!(v.into_owned())))
        .collect();
    assert_eq!(qp["response_type"], json!("id_token"));
    assert_eq!(qp["response_mode"], json!("form_post"));
    assert_eq!(qp["login_hint"], json!("teacher@example.edu"));
    let login_state = qp["state"].as_str().unwrap().to_string();
    let login_nonce = qp["nonce"].as_str().unwrap().to_string();

    // Route 6: Instructor form_post launch -> class + assignment + encrypted session cookie
    let teacher_jwt = sign_platform_jwt(base_launch_payload(
        &login_nonce,
        json!({
            "sub": "lms-teacher-1",
            "email": "teacher@example.edu",
            "name": "강사",
            "https://purl.imsglobal.org/spec/lti/claim/roles": [
                "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"
            ]
        }),
    ));
    let launch_res = launch_with_env(
        &state,
        &ledger,
        &form_post_req(
            "/api/education/lti/launch",
            &[("id_token", &teacher_jwt), ("state", &login_state)],
        ),
        &env_ok,
        NOW_MS,
    )
    .unwrap();
    assert_eq!(launch_res.status, 302);
    assert!(header_val(&launch_res, "location")
        .unwrap()
        .starts_with("https://www.toonstudio.cloud/learn/classroom?classId="));
    let cookie_val = header_val(&launch_res, "set-cookie")
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .split_once('=')
        .unwrap()
        .1;
    let raw_jwt =
        decrypt_session_cookie_token(cookie_val, &state.config.auth_session_secret).unwrap();
    let teacher_uid = verify_session_token(&raw_jwt, &state.config.auth_session_secret, NOW_MS)
        .unwrap()
        .user_id;

    // 이제 학생 재런치가 정상 성공하고 JWKS 캐시 히트(총 1회 조회) 유지
    let student_st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let student_jwt = sign_platform_jwt(base_launch_payload(&student_st.nonce, json!({})));
    let student_done = complete_launch_core(
        &state,
        &ledger,
        &student_jwt,
        &student_st.state,
        &env_ok,
        NOW_MS,
    )
    .unwrap();
    assert_eq!(mock.jwks_calls.load(Ordering::SeqCst), 1);
    let student_uid = student_done.user_id;
    let assignment_id = student_done.assignment_id.unwrap();
    let class_id = student_done.class_id;

    // 제출 -> 미채점 409 -> 채점 -> 학생 403 -> 강사 AGS 전송 201
    let sub_res = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/assignments/{assignment_id}/submissions"),
        Some(&student_uid),
        Some(json!({ "contentRef": "https://toonstudio.cloud/work/1" })),
    )
    .unwrap();
    let sub_id = body_json(&sub_res)["submission"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    assert_eq!(
        post_submission_score_with_env(
            &state,
            &ledger,
            &ctx_for(Some(&teacher_uid)),
            &sub_id,
            &env_ok,
            NOW_MS,
        )
        .err()
        .unwrap()
        .status,
        409
    );

    call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/submissions/{sub_id}/grades"),
        Some(&teacher_uid),
        Some(json!({
            "scores": {
                "direction-composition": 4,
                "perspective-anatomy": 4,
                "lineart-pressure": 4,
                "balloon-readability": 4,
                "finish-polish": 4
            },
            "feedback": "구도 좋아요."
        })),
    )
    .unwrap();

    assert_eq!(
        post_submission_score_with_env(
            &state,
            &ledger,
            &ctx_for(Some(&student_uid)),
            &sub_id,
            &env_ok,
            NOW_MS,
        )
        .err()
        .unwrap()
        .status,
        403
    );

    let ags_res = post_submission_score_with_env(
        &state,
        &ledger,
        &ctx_for(Some(&teacher_uid)),
        &sub_id,
        &env_ok,
        NOW_MS,
    )
    .unwrap();
    assert_eq!(ags_res.status, 201);
    assert_eq!(body_json(&ags_res)["scoreGiven"], json!(80));
    assert_eq!(body_json(&ags_res)["scoreMaximum"], json!(100));
    assert_eq!(body_json(&ags_res)["lineitemUrl"], json!(LINEITEM_URL));

    let posts = mock.ags_posts.lock().unwrap();
    assert_eq!(posts.len(), 1);
    assert_eq!(posts[0].url, LINEITEM_URL);
    assert_eq!(posts[0].content_type, "application/vnd.ims.lis.v2.score+json");
    let posted_json: Value = serde_json::from_str(&posts[0].body).unwrap();
    assert_eq!(posted_json["userId"], json!("lms-student-42"));
    assert_eq!(posted_json["scoreGiven"], json!(80));
    assert_eq!(posted_json["comment"], json!("구도 좋아요."));

    // 도구 client_assertion JWT RS256 서명 검증
    let assertion = mock.token_assertions.lock().unwrap()[0].clone();
    let tool_jwks = build_lti_tool_jwks(&load_lti_tool_key_with_env(&env_ok).unwrap().unwrap());
    let tool_n = base64url_decode(tool_jwks["keys"][0]["n"].as_str().unwrap()).unwrap();
    let tool_e = base64url_decode(tool_jwks["keys"][0]["e"].as_str().unwrap()).unwrap();
    let ap: Vec<&str> = assertion.split('.').collect();
    assert!(rs256_verify(
        &tool_n,
        &tool_e,
        format!("{}.{}", ap[0], ap[1]).as_bytes(),
        &base64url_decode(ap[2]).unwrap(),
    ));

    // Routes 7 & 8: Deep Linking launch + settings + response + ?assignment= binding
    let dl_st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let dl_jwt = sign_platform_jwt(base_launch_payload(
        &dl_st.nonce,
        json!({
            "sub": "lms-teacher-1",
            "email": "teacher@example.edu",
            "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiDeepLinkingRequest",
            "https://purl.imsglobal.org/spec/lti/claim/roles": [
                "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"
            ],
            "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings": {
                "deep_link_return_url": "https://canvas.example.edu/courses/7/deep_linking",
                "data": "round-trip-data",
                "accept_types": ["ltiResourceLink"],
                "accept_multiple": false
            }
        }),
    ));
    let dl_done =
        complete_launch_core(&state, &ledger, &dl_jwt, &dl_st.state, &env_ok, NOW_MS).unwrap();
    assert_eq!(dl_done.message_type, "deep-linking");
    assert!(dl_done.redirect_url.contains("/learn/lti/deep-linking?launch="));

    let dl_get = get_deep_linking_launch_with_env(
        &state,
        &ledger,
        &ctx_for(Some(&teacher_uid)),
        &dl_done.launch_id,
        &env_ok,
    )
    .unwrap();
    assert_eq!(dl_get.status, 200);
    assert_eq!(body_json(&dl_get)["launch"]["data"], json!("round-trip-data"));
    assert_eq!(
        get_deep_linking_launch_with_env(
            &state,
            &ledger,
            &ctx_for(Some(STRANGER)),
            &dl_done.launch_id,
            &env_ok,
        )
        .err()
        .unwrap()
        .status,
        403
    );

    let hinted_assign = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{class_id}/assignments"),
        Some(&teacher_uid),
        Some(json!({ "title": "딥링킹 선택 과제", "week": 2 })),
    )
    .unwrap();
    let hinted_id = body_json(&hinted_assign)["assignment"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let post_dl = |title: &str, url: &str| {
        create_deep_linking_response_with_env(
            &state,
            &ledger,
            &req(
                HttpMethod::Post,
                &format!("/api/education/lti/launches/{}/deep-linking/response", dl_done.launch_id),
                Some(json!({ "contentItems": [{ "type": "ltiResourceLink", "title": title, "url": url }] })),
            ),
            &ctx_for(Some(&teacher_uid)),
            &dl_done.launch_id,
            &env_ok,
            NOW_MS,
        )
    };
    for bad_url in [
        "https://evil.example/x".to_string(),
        format!("{TOOL_BASE}/api/education/lti/platforms/{plat_id}/login-evil"),
        format!("{TOOL_BASE}/api/education/lti/platforms/{plat_id}/login/../other"),
        format!("https://user:pass@toonstudio-api.example/api/education/lti/platforms/{plat_id}/login?assignment=a1"),
    ] {
        assert_eq!(post_dl("악성", &bad_url).err().unwrap().status, 400);
    }
    let ok_query_url = format!("{TOOL_BASE}/api/education/lti/platforms/{plat_id}/login?assignment=a1");
    assert_eq!(post_dl("과제", &ok_query_url).unwrap().status, 201);

    let item_url =
        format!("{TOOL_BASE}/api/education/lti/platforms/{plat_id}/login?assignment={hinted_id}");
    let dl_post = post_dl("딥링킹 선택 과제", &item_url).unwrap();
    assert_eq!(dl_post.status, 201);
    let dl_jwt_out = body_json(&dl_post)["jwt"].as_str().unwrap().to_string();
    let dp: Vec<&str> = dl_jwt_out.split('.').collect();
    assert!(rs256_verify(
        &tool_n,
        &tool_e,
        format!("{}.{}", dp[0], dp[1]).as_bytes(),
        &base64url_decode(dp[2]).unwrap(),
    ));

    // ?assignment=<id> Deep Linking 바인딩 검증
    let bind_st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let bind_jwt = sign_platform_jwt(base_launch_payload(
        &bind_st.nonce,
        json!({
            "https://purl.imsglobal.org/spec/lti/claim/resource_link": { "id": "link-dl-99", "title": "선택 과제" },
            "https://purl.imsglobal.org/spec/lti/claim/target_link_uri": item_url,
        }),
    ));
    let bound =
        complete_launch_core(&state, &ledger, &bind_jwt, &bind_st.state, &env_ok, NOW_MS).unwrap();
    assert_eq!(bound.assignment_id.as_deref(), Some(hinted_id.as_str()));

    // Cascade delete 검증
    let del = call(
        &state,
        &ledger,
        HttpMethod::Delete,
        &format!("/api/education/lti-platforms/{plat_id}"),
        Some(OWNER),
        None,
    )
    .unwrap();
    assert_eq!(del.status, 200);
    let guard = ledger.lock().unwrap();
    assert!(guard.lti_platforms.is_empty());
    assert!(guard.lti_contexts.is_empty());
    assert!(guard.lti_resource_links.is_empty());
    assert!(guard.lti_launches.is_empty());
    assert!(guard.lti_account_links.is_empty());
    assert!(guard.lti_used_nonces.is_empty());
    assert!(guard.valid());
}

#[test]
fn lti_anti_account_takeover_consent_generation_and_fallback() {
    let jwks_url = format!(
        "https://canvas.example.edu/api/lti/security/jwks?fixture={}",
        random_uuid_v4()
    );
    let mock = Arc::new(MockLtiOutbound::new(jwks_url.clone(), 500));
    let (state, ledger) = make_state(Some(Arc::clone(&mock) as Arc<dyn OutboundHttpClient>));
    let (inst_id, _) = setup_class(&state, &ledger);
    let env_ok = lti_env(true);

    state
        .storage
        .create_user(UserRecord {
            id: "victim-user-1".into(),
            email: "victim@example.edu".into(),
            name: Some("피해자".into()),
            image: None,
            avatar: String::new(),
            role: "user".into(),
            password_hash: None,
            email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
            status: "active".into(),
            session_version: 1,
            linked_providers: BTreeSet::new(),
            created_at: "2026-01-01T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .unwrap();

    let plat_id = register_canvas_platform(&state, &ledger, &inst_id, &jwks_url, &env_ok);

    // Anti-account-takeover: 기관 소유자가 아닌 기존 이메일 충돌 거부
    let atk_st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let atk_jwt = sign_platform_jwt(base_launch_payload(
        &atk_st.nonce,
        json!({
            "sub": "lms-attacker-1",
            "email": "victim@example.edu",
            "https://purl.imsglobal.org/spec/lti/claim/roles": [
                "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"
            ]
        }),
    ));
    let takeover_err =
        complete_launch_core(&state, &ledger, &atk_jwt, &atk_st.state, &env_ok, NOW_MS)
            .err()
            .unwrap();
    assert_eq!(takeover_err.status, 403);
    let fail_res = launch_with_env(
        &state,
        &ledger,
        &form_post_req(
            "/api/education/lti/launch",
            &[("id_token", &atk_jwt), ("state", &atk_st.state)],
        ),
        &env_ok,
        NOW_MS,
    )
    .unwrap();
    assert_eq!(fail_res.status, 302);
    assert_eq!(
        header_val(&fail_res, "location"),
        Some("https://www.toonstudio.cloud/learn/classroom?lti=failed")
    );

    // 기관 소유자 본인 이메일은 기존 계정에 정상 연결
    let owner_st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let owner_jwt = sign_platform_jwt(base_launch_payload(
        &owner_st.nonce,
        json!({
            "sub": "lms-owner-sub",
            "email": format!("{OWNER}@example.test"),
            "https://purl.imsglobal.org/spec/lti/claim/roles": [
                "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"
            ]
        }),
    ));
    let owner_launch =
        complete_launch_core(&state, &ledger, &owner_jwt, &owner_st.state, &env_ok, NOW_MS)
            .unwrap();
    assert_eq!(owner_launch.user_id, OWNER);

    // 학생 런치 -> 교실 대화 공유 -> 같은 역할 재런치 유지 -> 역할 왕복 시 동의 세대 만료
    let stu_st1 = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let stu_jwt1 = sign_platform_jwt(base_launch_payload(
        &stu_st1.nonce,
        json!({ "sub": "lms-stu-gen", "email": "stu-gen@example.edu" }),
    ));
    let stu =
        complete_launch_core(&state, &ledger, &stu_jwt1, &stu_st1.state, &env_ok, NOW_MS).unwrap();
    let conv_res = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/classes/{}/conversations", stu.class_id),
        Some(&stu.user_id),
        Some(json!({
            "requestId": random_uuid_v4(),
            "title": "LTI 공유 대화",
            "consent": true,
            "consentVersion": 1,
            "messages": [{ "id": "m1", "role": "user", "speaker": "나", "content": "구도 질문" }]
        })),
    )
    .unwrap();
    let conv_id = body_json(&conv_res)["conversation"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let joined_initial = ledger
        .lock()
        .unwrap()
        .find_class_member(&stu.class_id, &stu.user_id)
        .unwrap()
        .joined_at_ms;

    // 같은 역할 재런치: joined_at_ms 유지 및 공유 대화 계속 열람 가능
    let stu_st_same = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let stu_jwt_same = sign_platform_jwt(base_launch_payload(
        &stu_st_same.nonce,
        json!({ "sub": "lms-stu-gen", "email": "stu-gen@example.edu" }),
    ));
    complete_launch_core(&state, &ledger, &stu_jwt_same, &stu_st_same.state, &env_ok, NOW_MS)
        .unwrap();
    assert_eq!(
        ledger
            .lock()
            .unwrap()
            .find_class_member(&stu.class_id, &stu.user_id)
            .unwrap()
            .joined_at_ms,
        joined_initial
    );
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Get,
            &format!("/api/education/classes/{}/conversations/{conv_id}", stu.class_id),
            Some(OWNER),
            None,
        )
        .unwrap()
        .status,
        200
    );

    // 학생 -> 강사 -> 학생 역할 왕복(동일 NOW_MS): joined_at_ms 전진 및 이전 공유 대화 404 차단
    let promo_st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let promo_jwt = sign_platform_jwt(base_launch_payload(
        &promo_st.nonce,
        json!({
            "sub": "lms-stu-gen",
            "email": "stu-gen@example.edu",
            "https://purl.imsglobal.org/spec/lti/claim/roles": [
                "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"
            ]
        }),
    ));
    complete_launch_core(&state, &ledger, &promo_jwt, &promo_st.state, &env_ok, NOW_MS).unwrap();
    let joined_promoted = ledger
        .lock()
        .unwrap()
        .find_class_member(&stu.class_id, &stu.user_id)
        .unwrap()
        .joined_at_ms;
    assert!(joined_promoted > joined_initial);

    let ret_st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let ret_jwt = sign_platform_jwt(base_launch_payload(
        &ret_st.nonce,
        json!({ "sub": "lms-stu-gen", "email": "stu-gen@example.edu" }),
    ));
    complete_launch_core(&state, &ledger, &ret_jwt, &ret_st.state, &env_ok, NOW_MS).unwrap();
    let joined_returned = ledger
        .lock()
        .unwrap()
        .find_class_member(&stu.class_id, &stu.user_id)
        .unwrap()
        .joined_at_ms;
    assert!(joined_returned > joined_promoted);
    assert_eq!(
        call(
            &state,
            &ledger,
            HttpMethod::Get,
            &format!("/api/education/classes/{}/conversations/{conv_id}", stu.class_id),
            Some(OWNER),
            None,
        )
        .err()
        .unwrap()
        .status,
        404
    );

    // SSRF ags.lineitem 필터링 + GET lineitem 실패 시 scoreMaximum = 25 폴백
    let ssrf_nonce = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS).nonce;
    let ssrf_jwt = sign_platform_jwt(base_launch_payload(
        &ssrf_nonce,
        json!({
            "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint": {
                "scope": ["https://purl.imsglobal.org/spec/lti-ags/scope/score"],
                "lineitem": "https://169.254.169.254/latest/meta-data"
            }
        }),
    ));
    let claims = verify_lti_id_token(
        &ssrf_jwt,
        &VerifyIdTokenOptions {
            issuer: ISSUER,
            audience: CLIENT_ID,
            deployment_id: DEPLOYMENT_ID,
            nonce: &ssrf_nonce,
            key_set_url: &jwks_url,
            now_ms: NOW_MS,
        },
        mock.as_ref(),
    )
    .unwrap();
    assert_eq!(claims.ags.unwrap().lineitem, None);

    let sub_res = call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/assignments/{}/submissions", stu.assignment_id.unwrap()),
        Some(&stu.user_id),
        Some(json!({ "contentRef": "ref" })),
    )
    .unwrap();
    let sub_id = body_json(&sub_res)["submission"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    call(
        &state,
        &ledger,
        HttpMethod::Post,
        &format!("/api/education/submissions/{sub_id}/grades"),
        Some(OWNER),
        Some(json!({
            "scores": {
                "direction-composition": 4,
                "perspective-anatomy": 4,
                "lineart-pressure": 4,
                "balloon-readability": 4,
                "finish-polish": 4
            },
            "feedback": ""
        })),
    )
    .unwrap();
    let fallback_ags = post_submission_score_with_env(
        &state,
        &ledger,
        &ctx_for(Some(OWNER)),
        &sub_id,
        &env_ok,
        NOW_MS,
    )
    .unwrap();
    assert_eq!(body_json(&fallback_ags)["scoreMaximum"], json!(25));
    assert_eq!(body_json(&fallback_ags)["scoreGiven"], json!(20));

    // 기존 스냅샷 하위 호환성(lti_* 누락 JSON 역직렬화) + 전체 원장 왕복 검증
    let legacy_restored: EducationLedger = serde_json::from_value(json!({})).unwrap();
    assert!(legacy_restored.valid());
    let snap = serde_json::to_value(&*ledger.lock().unwrap()).unwrap();
    let restored: EducationLedger = serde_json::from_value(snap).unwrap();
    assert!(restored.valid());
    assert_eq!(restored, *ledger.lock().unwrap());
}

#[test]
fn lti_launch_nonce_replay_is_rejected_without_second_session_cookie() {
    let jwks_url = format!("https://canvas.example.edu/jwks?replay={}", random_uuid_v4());
    let mock = Arc::new(MockLtiOutbound::new(jwks_url.clone(), 200));
    let (state, ledger) = make_state(Some(Arc::clone(&mock) as Arc<dyn OutboundHttpClient>));
    let (inst_id, _) = setup_class(&state, &ledger);
    let env_ok = lti_env(true);
    let plat_id = register_canvas_platform(&state, &ledger, &inst_id, &jwks_url, &env_ok);

    let st = issue_lti_state(&plat_id, TEST_STATE_SECRET, NOW_MS);
    let id_token = sign_platform_jwt(base_launch_payload(
        &st.nonce,
        json!({
            "sub": "lms-replay-teacher",
            "email": "replay-teacher@example.edu",
            "https://purl.imsglobal.org/spec/lti/claim/roles": [
                "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"
            ]
        }),
    ));
    let launch_req = || {
        form_post_req(
            "/api/education/lti/launch",
            &[("id_token", &id_token), ("state", &st.state)],
        )
    };

    let first = launch_with_env(&state, &ledger, &launch_req(), &env_ok, NOW_MS).unwrap();
    assert_eq!(first.status, 302);
    assert!(header_val(&first, "location")
        .unwrap()
        .starts_with("https://www.toonstudio.cloud/learn/classroom?classId="));
    assert!(header_val(&first, "set-cookie").is_some());
    let launches_after_first = ledger.lock().unwrap().lti_launches.len();

    let replay = launch_with_env(&state, &ledger, &launch_req(), &env_ok, NOW_MS).unwrap();
    assert_eq!(replay.status, 302);
    assert_eq!(
        header_val(&replay, "location"),
        Some("https://www.toonstudio.cloud/learn/classroom?lti=failed")
    );
    assert!(header_val(&replay, "set-cookie").is_none());
    assert_eq!(ledger.lock().unwrap().lti_launches.len(), launches_after_first);

    let err = complete_launch_core(&state, &ledger, &id_token, &st.state, &env_ok, NOW_MS)
        .err()
        .unwrap();
    assert_eq!(err.status, 400);

    let mut invalid = EducationLedger::default();
    invalid.lti_used_nonces.insert(String::new(), 1);
    assert!(!invalid.valid());
    invalid.lti_used_nonces.clear();
    invalid.lti_used_nonces.insert("p:n".into(), 0);
    assert!(!invalid.valid());
}
