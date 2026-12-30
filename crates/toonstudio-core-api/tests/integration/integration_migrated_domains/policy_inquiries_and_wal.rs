use super::*;

#[test]
fn operation_policy_and_business_inquiry_workflows_and_rbac() {
    let (app, handle) = spawn_server(base_config());
    seed_role_user(
        app.state().storage.as_ref(),
        "usr_admin_op",
        "adm_op@toonstudio.test",
        "admin",
    );
    seed_role_user(
        app.state().storage.as_ref(),
        "usr_op_op",
        "op_op@toonstudio.test",
        "operator",
    );
    let mut client = KeepAliveClient::connect(handle.addr());
    let (user_cookie, _) = signup_and_login(&mut client, "user_op@toonstudio.test");
    let adm_cookie = login_cookie(&mut client, "adm_op@toonstudio.test");
    let op_cookie = login_cookie(&mut client, "op_op@toonstudio.test");
    let adm_csrf = [
        ("Cookie", adm_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let op_csrf = [
        ("Cookie", op_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];

    assert_eq!(
        client
            .send("GET", "/api/production/operation-policy", &[], &[])
            .status,
        403
    );
    let pub_pol = client.send(
        "GET",
        "/api/production/operation-policy",
        &[("Cookie", &user_cookie)],
        &[],
    );
    assert_eq!(pub_pol.status, 200);
    assert_eq!(pub_pol.json()["mode"], json!("free"));
    assert!(pub_pol.json().get("releaseReview").is_none());

    // Operator cannot manage operation policy (admin only)
    assert_eq!(
        client
            .send(
                "GET",
                "/api/admin/production/operation-policy",
                &[("Cookie", &op_cookie)],
                &[]
            )
            .status,
        403
    );
    let adm_view = client.send(
        "GET",
        "/api/admin/production/operation-policy",
        &[("Cookie", &adm_cookie)],
        &[],
    );
    assert_eq!(adm_view.status, 200);
    let mut draft = adm_view.json()["policy"]["draft"].clone();

    // Paid switch without fingerprint/evidence fails closed with 409
    let mut paid_draft = draft.clone();
    paid_draft["mode"] = json!("paid");
    let prev_paid = client.send(
        "POST",
        "/api/admin/production/operation-policy/preview",
        &adm_csrf,
        json!({ "expectedRevision": 0, "draft": paid_draft })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(prev_paid.status, 201);
    let paid_digest = prev_paid.json()["digest"].as_str().unwrap().to_string();
    assert!(!prev_paid.json()["blockedReasons"]
        .as_array()
        .unwrap()
        .is_empty());
    assert_eq!(
        client
            .send(
                "POST",
                "/api/admin/production/operation-policy/apply",
                &adm_csrf,
                json!({
                    "expectedRevision": 0, "draft": paid_draft,
                    "mutationId": "33333333-4444-4555-8666-777777777777",
                    "previewDigest": paid_digest, "reason": "유료 전환 시도"
                })
                .to_string()
                .as_bytes()
            )
            .status,
        409
    );

    // Valid free profile limit update + idempotent replay
    draft["profiles"]["free"]["limits"]["ownedWorkspaces"] = json!(5);
    let prev_ok = client.send(
        "POST",
        "/api/admin/production/operation-policy/preview",
        &adm_csrf,
        json!({ "expectedRevision": 0, "draft": draft })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(prev_ok.status, 201);
    let digest = prev_ok.json()["digest"].as_str().unwrap().to_string();
    let apply_body = json!({
        "expectedRevision": 0,
        "draft": draft,
        "mutationId": "33333333-4444-4555-8666-777777777788",
        "previewDigest": digest,
        "reason": "무료 한도 상향 조정"
    })
    .to_string();
    let app1 = client.send(
        "POST",
        "/api/admin/production/operation-policy/apply",
        &adm_csrf,
        apply_body.as_bytes(),
    );
    assert_eq!(app1.status, 201);
    assert_eq!(app1.json()["acceptedRevision"], json!(1));
    let app_replay = client.send(
        "POST",
        "/api/admin/production/operation-policy/apply",
        &adm_csrf,
        apply_body.as_bytes(),
    );
    assert_eq!(app_replay.status, 201);
    assert_eq!(app_replay.json()["acceptedRevision"], json!(1));

    // Business inquiry honeypot + deduplication + admin operator status transition
    let spam = json!({
        "type": "partnership", "organization": "스팸", "contactName": "봇봇",
        "email": "bot@example.com", "website": "", "message": "자동 스팸 테스트 문구입니다.",
        "sourcePath": "/business", "consentAccepted": true, "faxNumber": "123-456"
    })
    .to_string();
    assert_eq!(
        client
            .send("POST", "/api/business/inquiries", &[], spam.as_bytes())
            .status,
        201
    );
    let real_inq = json!({
        "type": "investment", "organization": "벤처스", "contactName": "홍길동",
        "email": "ir@ventures.example", "website": "https://ventures.example",
        "message": "ToonStudio 시리즈 A 투자 미팅을 요청합니다.",
        "sourcePath": "/business", "consentAccepted": true
    })
    .to_string();
    assert_eq!(
        client
            .send("POST", "/api/business/inquiries", &[], real_inq.as_bytes())
            .status,
        201
    );
    assert_eq!(
        client
            .send("POST", "/api/business/inquiries", &[], real_inq.as_bytes())
            .status,
        201
    );

    assert_eq!(
        client
            .send(
                "GET",
                "/api/admin/business-inquiries",
                &[("Cookie", &user_cookie)],
                &[]
            )
            .status,
        403
    );
    let inq_list = client
        .send(
            "GET",
            "/api/admin/business-inquiries",
            &[("Cookie", &op_cookie)],
            &[],
        )
        .json();
    assert_eq!(inq_list["total"], json!(1));
    let inq_id = inq_list["items"][0]["id"].as_str().unwrap();
    let updated = client.send(
        "POST",
        &format!("/api/admin/business-inquiries/{inq_id}/status"),
        &op_csrf,
        br#"{"status":"reviewing"}"#,
    );
    assert_eq!(updated.status, 201);
    assert_eq!(updated.json()["status"], json!("reviewing"));
    handle.shutdown();
}

#[test]
fn rust_db_wal_recovery_and_failure_isolation_for_expanded_domains() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_domains_wal_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("temp dir");
    let db_path = dir.join("domains.db");
    let cookie_saved: String;
    let feedback_id: String;

    {
        let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open db"));
        let app = Arc::new(CoreApiApp::with_storage(
            base_config(),
            Arc::clone(&db) as _,
            db.backend_label(),
        ));
        let handle = app.spawn_ephemeral().expect("spawn server");
        let mut client = KeepAliveClient::connect(handle.addr());
        let (cookie, _) = signup_and_login(&mut client, "wal@toonstudio.test");
        cookie_saved = cookie.clone();
        let csrf = [
            ("Cookie", cookie.as_str()),
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ];

        // Injected DB failure isolates cache on collection & feedback post
        db.set_fail_next_writes(1);
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/me/collection",
                    &csrf,
                    r#"{"action":"create","name":"실패롤백"}"#.as_bytes()
                )
                .status,
            503
        );
        assert_eq!(
            client
                .send("GET", "/api/me", &[("Cookie", &cookie)], &[])
                .json()["collections"],
            json!([])
        );

        // Successful writes persisted to WAL + SQL tables
        assert_eq!(
            client.send("POST", "/api/me/collection", &csrf, r#"{"action":"create","id":"44444444-5555-4666-8777-888888888888","name":"영속컬렉션","emoji":"📌"}"#.as_bytes()).status,
            201
        );
        let fb = client.send(
            "POST",
            "/api/feedback/posts",
            &csrf,
            r#"{"category":"idea","title":"WAL 지속성 테스트","text":"서버 재시작 후에도 유지되어야 합니다."}"#.as_bytes(),
        );
        assert_eq!(fb.status, 201);
        feedback_id = fb.json()["id"].as_str().unwrap().to_string();
        assert_eq!(
            client.send(
                "POST",
                "/api/business/inquiries",
                &[],
                r#"{"type":"partnership","organization":"WAL랩","contactName":"김철수","email":"wal@corp.test","website":"https://wal.example","message":"WAL 복구 검증 문의입니다.","sourcePath":"/contact","consentAccepted":true}"#.as_bytes(),
            ).status,
            201
        );
        handle.shutdown();
    }

    // Reopen file-backed RustDB from disk -> verify WAL hydration + relational SQL tables
    let reopened = Arc::new(RustDbStorage::open_file(&db_path).expect("reopen db"));
    let col_rows = reopened
        .execute_sql("SELECT name FROM me_collection", &[])
        .expect("sql me_collection");
    assert_eq!(col_rows.rows.len(), 1);
    let inq_rows = reopened
        .execute_sql("SELECT organization FROM business_inquiry", &[])
        .expect("sql business_inquiry");
    assert_eq!(inq_rows.rows.len(), 1);

    let app2 = Arc::new(CoreApiApp::with_storage(
        base_config(),
        Arc::clone(&reopened) as _,
        reopened.backend_label(),
    ));
    let handle2 = app2.spawn_ephemeral().expect("respawn server");
    let mut client2 = KeepAliveClient::connect(handle2.addr());
    assert_eq!(
        client2
            .send("GET", "/api/me", &[("Cookie", &cookie_saved)], &[])
            .json()["collections"][0]["name"],
        json!("영속컬렉션")
    );
    assert_eq!(
        client2
            .send(
                "GET",
                &format!("/api/feedback/posts/{feedback_id}"),
                &[],
                &[]
            )
            .json()["title"],
        json!("WAL 지속성 테스트")
    );
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn expired_participation_replacement_persists_across_wal_restart() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_part_exp_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("temp dir");
    let db_path = dir.join("part_exp.db");
    let sub_id = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";
    let tok = "b".repeat(64);
    let admin_cookie: String;
    {
        let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open db"));
        seed_role_user(
            db.as_ref(),
            "part_admin",
            "part_admin@toonstudio.test",
            "admin",
        );
        assert!(db.accept_participation(ParticipationRecord {
            receipt_id: sub_id.into(),
            role: "creator".into(),
            age_group: "18-29".into(),
            request_hash: "0".repeat(64),
            withdrawal_hash: "1".repeat(64),
            payload: json!({ "role": "creator", "ageGroup": "18-29", "answers": { "teamSize": "2-3" } }),
            created_at: "2020-01-01T00:00:00Z".into(),
            created_at_ms: 0,
            expires_at: "2020-01-01T00:00:01Z".into(),
            expires_at_ms: 1,
        }).expect("seed expired"));
        let app = Arc::new(CoreApiApp::with_storage(
            base_config(),
            Arc::clone(&db) as _,
            db.backend_label(),
        ));
        let handle = app.spawn_ephemeral().expect("spawn");
        let mut client = KeepAliveClient::connect(handle.addr());
        admin_cookie = login_cookie(&mut client, "part_admin@toonstudio.test");
        let csrf = [
            ("Origin", "http://localhost:5173"),
            ("x-toonstudio-csrf", "1"),
        ];
        let body = |team: &str| {
            json!({
            "role": "creator", "ageGroup": "18-29",
            "consent": { "storage": true, "contact": false, "version": "2026-12-09" },
            "answers": { "teamSize": team, "collaborationTools": ["chat"], "collaborationPain": "none", "handoffWait": "same-day", "collaborationIntent": "yes" },
            "submissionId": sub_id, "withdrawalToken": tok
        }).to_string()
        };
        let res = client.send(
            "POST",
            "/api/community/participation",
            &csrf,
            body("7-10").as_bytes(),
        );
        assert_eq!(res.status, 200);
        assert_eq!(res.json(), json!({ "accepted": true, "receiptId": sub_id }));
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/community/participation",
                    &csrf,
                    body("7-10").as_bytes()
                )
                .status,
            200
        );
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/community/participation",
                    &csrf,
                    body("4-6").as_bytes()
                )
                .status,
            409
        );
        handle.shutdown();
    }
    let reopened = Arc::new(RustDbStorage::open_file(&db_path).expect("reopen"));
    let sql = reopened.execute_sql(
        "SELECT payloadJson, expiresAt FROM community_participation_receipt WHERE receiptId = $1",
        &[DbValue::Text(sub_id.into())],
    ).expect("sql part");
    assert_eq!(sql.rows.len(), 1);
    let stored: Value =
        serde_json::from_str(sql.rows[0].first().and_then(DbValue::as_str).unwrap()).unwrap();
    assert_eq!(stored["answers"]["teamSize"], json!("7-10"));
    assert_ne!(
        sql.rows[0].get(1).and_then(DbValue::as_str),
        Some("2020-01-01T00:00:01Z")
    );
    let app2 = Arc::new(CoreApiApp::with_storage(
        base_config(),
        Arc::clone(&reopened) as _,
        reopened.backend_label(),
    ));
    let handle2 = app2.spawn_ephemeral().expect("respawn");
    let mut client2 = KeepAliveClient::connect(handle2.addr());
    let list = client2.send(
        "GET",
        "/api/admin/community-participation?limit=10",
        &[("Cookie", &admin_cookie)],
        &[],
    );
    assert_eq!(list.status, 200);
    let found = list.json()["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["receiptId"] == sub_id)
        .cloned()
        .expect("hydrated");
    assert_eq!(found["payload"]["answers"]["teamSize"], json!("7-10"));
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn me_review_validation_enforces_types_and_lengths() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    let (cookie, _) = signup_and_login(&mut client, "me_review_val@toonstudio.test");
    let csrf = [
        ("Cookie", cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let bad_payloads = vec![
        json!({ "titleId": 123, "rating": 4.5, "text": "ok" }),
        json!({ "titleId": "t".repeat(161), "rating": 4.5, "text": "ok" }),
        json!({ "titleId": "t1", "rating": 4.5, "text": 999 }),
        json!({ "titleId": "t1", "rating": 4.5, "text": { "nested": true } }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "가".repeat(2001) }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "ok", "tags": "tag" }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "ok", "tags": ["1", "2", "3", "4", "5", "6"] }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "ok", "tags": [42] }),
        json!({ "titleId": "t1", "rating": 4.5, "text": "ok", "tags": ["z".repeat(33)] }),
    ];
    for bad in bad_payloads {
        assert_eq!(
            client
                .send("POST", "/api/me/review", &csrf, bad.to_string().as_bytes())
                .status,
            400
        );
    }
    let max_title = "a".repeat(160);
    let max_text = "한".repeat(2000);
    let max_tag = "x".repeat(32);
    let ok = client.send(
        "POST",
        "/api/me/review",
        &csrf,
        json!({ "titleId": max_title, "rating": 5.0, "text": max_text, "tags": [max_tag, "2", "3", "4", "5"] }).to_string().as_bytes(),
    );
    assert_eq!(ok.status, 201);
    let me = client
        .send("GET", "/api/me", &[("Cookie", &cookie)], &[])
        .json();
    assert_eq!(me["reviews"][&max_title]["text"], json!(max_text));
    assert_eq!(me["reviews"][&max_title]["tags"][0], json!(max_tag));
    handle.shutdown();
}

#[test]
fn business_inquiry_csrf_and_case_insensitive_routes() {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_case_csrf_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("temp dir");
    let db_path = dir.join("case_csrf.db");
    {
        let db0 = RustDbStorage::open_file(&db_path).expect("open db0");
        let post = FeedbackPostRecord {
            id: "CasePost_Mixed_1".into(),
            user_id: "fb_user".into(),
            category: "idea".into(),
            title: "MixedCase Post".into(),
            text: "Case preserved post body".into(),
            tags: vec![],
            hidden: false,
            progress: "received".into(),
            metadata: json!({}),
            status: "open".into(),
            answered_at: None,
            created_at: "2026-12-01T00:00:00Z".into(),
        };
        let inq = BusinessInquiryRecord {
            id: "CaseInq_Mixed_9".into(),
            inquiry_type: "partnership".into(),
            organization: "CaseOrg".into(),
            contact_name: "홍길동".into(),
            email: "case@corp.test".into(),
            website: "".into(),
            message: "Mixed case inquiry id check".into(),
            source_path: "/contact".into(),
            consent_version: "2026-12-09".into(),
            fingerprint: "f".repeat(64),
            status: "new".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            created_at_ms: 1_700_000_000_000,
            updated_at: "2026-12-01T00:00:00Z".into(),
        };
        db0.execute_sql(
            "INSERT OR REPLACE INTO core_state_kv (ns, k, payload_json) VALUES ($1, $2, $3)",
            &[
                DbValue::Text("feedback_post".into()),
                DbValue::Text(post.id.clone()),
                DbValue::Text(serde_json::to_string(&post).unwrap()),
            ],
        )
        .unwrap();
        db0.execute_sql(
            "INSERT OR REPLACE INTO core_state_kv (ns, k, payload_json) VALUES ($1, $2, $3)",
            &[
                DbValue::Text("business_inquiry".into()),
                DbValue::Text(inq.id.clone()),
                DbValue::Text(serde_json::to_string(&inq).unwrap()),
            ],
        )
        .unwrap();
    }
    let db = Arc::new(RustDbStorage::open_file(&db_path).expect("open db"));
    seed_role_user(db.as_ref(), "fb_admin", "case_adm@toonstudio.test", "admin");
    seed_role_user(db.as_ref(), "fb_user", "case_usr@toonstudio.test", "user");
    let app = Arc::new(CoreApiApp::with_storage(
        base_config(),
        Arc::clone(&db) as _,
        db.backend_label(),
    ));
    let handle = app.spawn_ephemeral().expect("spawn");
    let mut client = KeepAliveClient::connect(handle.addr());
    let admin_cookie = login_cookie(&mut client, "case_adm@toonstudio.test");
    let user_cookie = login_cookie(&mut client, "case_usr@toonstudio.test");
    let user_csrf = [
        ("Cookie", user_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let admin_csrf = [
        ("Cookie", admin_cookie.as_str()),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let mk_inq = |mail: &str| {
        json!({
            "type": "partnership", "organization": "Lab", "contactName": "홍길동",
            "email": mail, "message": "CSRF parity inquiry message body.", "consentAccepted": true
        })
        .to_string()
    };
    assert_eq!(
        client
            .send(
                "POST",
                "/api/business/inquiries",
                &[],
                mk_inq("anon@corp.test").as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/business/inquiries",
                &[("Cookie", &user_cookie)],
                mk_inq("no-csrf@corp.test").as_bytes()
            )
            .status,
        403
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/business/inquiries",
                &user_csrf,
                mk_inq("with-csrf@corp.test").as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send("GET", "/API/Legal/Policies/terms-of-service", &[], &[])
            .status,
        200
    );
    assert_eq!(
        client
            .send("GET", "/API/Legal/Policies/Terms-Of-Service", &[], &[])
            .status,
        404
    );
    assert_eq!(
        client
            .send("GET", "/API/Feedback/Posts/CasePost_Mixed_1", &[], &[])
            .status,
        200
    );
    assert_eq!(
        client
            .send("GET", "/API/Feedback/Posts/casepost_mixed_1", &[], &[])
            .status,
        404
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/API/Feedback/Posts/CasePost_Mixed_1/VOTE",
                &user_csrf,
                br#"{"voted":true}"#
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/API/Feedback/Posts/CasePost_Mixed_1/REPLIES",
                &user_csrf,
                r#"{"text":"대소문자 답변 테스트"}"#.as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "GET",
                "/API/Feedback/Posts/CasePost_Mixed_1/REPLIES",
                &[],
                &[]
            )
            .json()
            .as_array()
            .map(|a| a.len()),
        Some(1)
    );
    let upd = client.send(
        "POST",
        "/API/Admin/Business-Inquiries/CaseInq_Mixed_9/STATUS",
        &admin_csrf,
        br#"{"status":"reviewing"}"#,
    );
    assert_eq!(upd.status, 201);
    assert_eq!(upd.json()["status"], json!("reviewing"));
    assert_eq!(
        client
            .send(
                "POST",
                "/API/Admin/Business-Inquiries/caseinq_mixed_9/STATUS",
                &admin_csrf,
                br#"{"status":"reviewing"}"#
            )
            .status,
        404
    );
    handle.shutdown();
    let _ = fs::remove_dir_all(&dir);
}
