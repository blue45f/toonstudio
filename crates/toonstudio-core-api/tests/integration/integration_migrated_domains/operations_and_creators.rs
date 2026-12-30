use super::*;
use toonstudio_core_api::crypto::random_uuid_v4;

const QUALITY: &str = "/api/admin/quality/nestjs";
const SUBMISSION: &str = "/api/admin/final-submission";
const SAVE: &str = "/api/admin/final-submission/save";
const EXPORT: &str = "/api/admin/final-submission/export";

fn request(
    c: &mut KeepAliveClient,
    cookie: &str,
    path: &str,
    input: Option<&Value>,
    expected: u16,
) -> Value {
    let headers = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", cookie),
    ];
    let body = input.map(Value::to_string).unwrap_or_default();
    let res = c.send(
        if input.is_some() { "POST" } else { "GET" },
        path,
        &headers,
        body.as_bytes(),
    );
    assert_eq!(
        res.status,
        expected,
        "{path}: {}",
        res.text().chars().take(400).collect::<String>()
    );
    if expected == 200 {
        assert_eq!(res.header("cache-control"), Some("private, no-store"));
    }
    res.json()
}
pub(super) fn with_restart(test: impl Fn(&mut KeepAliveClient, &RustDbStorage, &str, &str, bool)) {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../target")
        .join(random_uuid_v4());
    fs::create_dir_all(&dir).expect("WAL 경로");
    for restart in [false, true] {
        let db = Arc::new(RustDbStorage::open_file(dir.join("boards.db")).expect("WAL 열기"));
        if !restart {
            seed_role_user(db.as_ref(), "admin", "admin@boards.test", "admin");
            seed_role_user(db.as_ref(), "operator", "operator@boards.test", "operator");
        }
        let app = CoreApiApp::try_with_storage(base_config(), db.clone(), db.backend_label())
            .expect("API 초기화");
        let handle = app.spawn_ephemeral().expect("HTTP 서버");
        let mut c = KeepAliveClient::connect(handle.addr());
        let admin = login_cookie(&mut c, "admin@boards.test");
        let op = login_cookie(&mut c, "operator@boards.test");
        test(&mut c, &db, &admin, &op, restart);
        handle.shutdown();
    }
    fs::remove_dir_all(dir).expect("WAL 정리");
}
#[test]
fn quality_role_gate_and_immutable_revision_history() {
    with_restart(|c, db, admin, op, restart| {
        let view = request(c, admin, QUALITY, None, 200);
        assert_eq!(view["canEdit"], true);
        assert_eq!(view["document"]["repository"], "blue45f/toonstudio");
        assert_eq!(request(c, op, QUALITY, None, 200)["canEdit"], false);
        let detail = format!("{QUALITY}/history/1");
        if restart {
            assert_eq!(view["revision"], 2);
            let history = request(c, op, &detail, None, 200);
            assert_eq!(history["actorId"], "admin");
            assert_ne!(history["before"], history["after"]);
            assert_eq!(history["after"]["tasks"][0]["notes"], "first");
            assert_eq!(view["document"]["tasks"][0]["notes"], "second");
            return;
        }
        request(c, "", QUALITY, None, 401);
        request(c, op, QUALITY, Some(&json!({})), 403);
        request(c, admin, &format!("{QUALITY}/history/01"), None, 400);
        request(c, admin, &detail, None, 404);
        assert_eq!(view["revision"], 0);
        let mut input = json!({"mutationId":"quality-001","reason":"update","document":view["document"],"expectedRevision":0});
        input["document"]["tasks"][0]["notes"] = json!("first");
        input["document"]["tasks"][0]["revision"] = json!(999);
        let mut bad = input.clone();
        bad["document"]["tasks"][0]["checkedAt"] = json!("2025-02-29");
        request(c, admin, QUALITY, Some(&bad), 400);
        db.set_fail_next_writes(1);
        request(c, admin, QUALITY, Some(&input), 503);
        assert_eq!(request(c, admin, QUALITY, None, 200), view);
        let saved = request(c, admin, QUALITY, Some(&input), 200);
        assert_eq!(saved["revision"], 1);
        assert_eq!(
            saved["history"][0]["changedTaskIds"],
            json!([view["document"]["tasks"][0]["id"]])
        );
        assert_eq!(
            saved["document"]["tasks"][0]["updatedAt"],
            saved["updatedAt"]
        );
        assert_ne!(saved["document"]["tasks"][0]["revision"], 999);
        let mut update = input.clone();
        update["document"]["tasks"][0]["notes"] = json!("second");
        request(c, admin, QUALITY, Some(&update), 409);
        update["mutationId"] = json!("quality-002");
        request(c, admin, QUALITY, Some(&update), 409);
        update["expectedRevision"] = json!(1);
        let latest = request(c, admin, QUALITY, Some(&update), 200);
        assert_eq!(request(c, admin, QUALITY, Some(&input), 200), latest);
    });
}
#[test]
fn submission_owner_isolation_conflict_and_export() {
    let board: Value =
        serde_json::from_str(include_str!("../../fixtures/final_submission.json")).unwrap();
    let first = json!({"board":board,"mutationId":random_uuid_v4(),"expectedRevision":0,"summary":"initial"});
    with_restart(|c, db, admin, op, restart| {
        let view = request(c, op, SUBMISSION, None, 200);
        assert_eq!(view["ownerUserId"], "operator");
        assert_eq!(
            request(c, admin, EXPORT, None, 200),
            json!({"ownerUserId":"admin","board":null,"revision":0,"updatedAt":null,"history":[]})
        );
        if restart {
            assert_eq!(view["revision"], 2);
            assert_eq!(view["history"][1]["id"], first["mutationId"]);
            assert_eq!(request(c, op, EXPORT, None, 200), view);
            assert_eq!(request(c, op, SAVE, Some(&first), 200), view);
            return;
        }
        request(c, "", EXPORT, None, 403);
        let (cookie, _) = signup_and_login(c, "viewer@boards.test");
        request(c, &cookie, SUBMISSION, None, 403);
        request(c, &cookie, SAVE, Some(&first), 403);
        let mut bad = first.clone();
        bad["ownerUserId"] = json!("admin");
        request(c, op, SAVE, Some(&bad), 400);
        let mut bad = first.clone();
        bad["board"]["tasks"].as_array_mut().unwrap().pop();
        request(c, op, SAVE, Some(&bad), 400);
        db.set_fail_next_writes(1);
        request(c, op, SAVE, Some(&first), 503);
        assert_eq!(request(c, op, EXPORT, None, 200), view);
        let saved = request(c, op, SAVE, Some(&first), 200);
        assert_eq!(saved["revision"], 1);
        assert_eq!(
            saved["board"]["updatedAt"],
            saved["history"][0]["changedAt"]
        );
        let mut next = first.clone();
        next["summary"] = json!("next");
        request(c, op, SAVE, Some(&next), 409);
        next["mutationId"] = json!(random_uuid_v4());
        request(c, op, SAVE, Some(&next), 409);
        next["expectedRevision"] = json!(1);
        next["board"] = saved["board"].clone();
        next["board"]["documents"][0]["fileName"] = json!("report.pdf");
        next["board"]["documents"][0]["lastConfirmedAt"] = json!("2026-01-01");
        request(c, op, SAVE, Some(&next), 400);
        next["board"]["documents"][0]["lastConfirmedAt"] = json!("");
        let latest = request(c, op, SAVE, Some(&next), 200);
        assert_eq!(latest["board"]["tasks"], saved["board"]["tasks"]);
    });
}
pub(super) fn call(
    c: &mut KeepAliveClient,
    cookie: &str,
    method: &str,
    path: &str,
    data: Value,
    status: u16,
) -> Value {
    let headers = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", cookie),
    ];
    let body = if data.is_null() {
        String::new()
    } else {
        data.to_string()
    };
    let res = c.send(method, path, &headers, body.as_bytes());
    assert_eq!(res.status, status, "{method} {path}: {}", res.text());
    res.json()
}
const APPLICATIONS: &str = "/api/creator-support/applications";
const REVIEW: &str = "/api/admin/creator-support/applications";
const MINE: &str = "/api/creator-support/me/application";
const PROJECTS: &str = "/api/creator-support/projects";
const INBOX: &str = "/api/creator-support/me/offers";
#[test]
fn support_review_resubmission_public_projection_and_private_offers() {
    let application = json!({
        "category": "student",
        "ageBand": "youth_14_18",
        "title": "My project",
        "story": "This is a long introduction to the project.",
        "intendedUse": "Develop a storyboard",
        "guardianConfirmed": true,
        "consentAccepted": true,
        "supportNeeds": ["mentorship","mentorship","unknown"],
        "portfolioUrl": "https://example.org",
        "estimatedBudgetWon": "5000",
        "status": "approved"
    });
    with_restart(|c, db, admin, op, restart| {
        let creator = admin;
        if restart {
            let list = call(c, "", "GET", PROJECTS, Value::Null, 200);
            assert_eq!(list["items"][0]["title"], "My project");
            assert_eq!(list["items"][0]["monetarySupportEnabled"], false);
            assert_eq!(list["items"].as_array().unwrap().len(), 1);
            let inbox = call(c, creator, "GET", INBOX, Value::Null, 200);
            assert_eq!(inbox["items"].as_array().unwrap().len(), 5);
            assert_eq!(inbox["items"][0]["contactEmail"], "mentor@example.org");
            assert_eq!(
                call(c, op, "GET", INBOX, Value::Null, 200)["items"],
                json!([])
            );
            return;
        }
        call(c, "", "GET", MINE, Value::Null, 403);
        let (user, _) = signup_and_login(c, "reader@boards.test");
        call(c, &user, "GET", REVIEW, Value::Null, 403);
        let mut bad = application.clone();
        bad["guardianConfirmed"] = json!(false);
        call(c, creator, "POST", APPLICATIONS, bad, 400);
        db.set_fail_next_writes(1);
        call(c, creator, "POST", APPLICATIONS, application.clone(), 503);
        assert_eq!(
            call(c, creator, "GET", MINE, Value::Null, 200),
            json!({"item":null})
        );
        let first = call(c, creator, "POST", APPLICATIONS, application.clone(), 201);
        assert_eq!(first["updated"], false);
        assert_eq!(first["item"]["status"], "submitted");
        assert_eq!(first["item"]["supportNeeds"], json!(["mentorship"]));
        let id = first["item"]["id"].as_str().unwrap();
        let review = format!("{REVIEW}/{id}/review");
        let project = format!("{PROJECTS}/{id}");
        call(c, "", "GET", &project, Value::Null, 404);
        call(c, &user, "POST", &review, json!({"status":"approved"}), 403);
        call(
            c,
            op,
            "POST",
            &review,
            json!({"status":"on_hold","reviewNote":"revise"}),
            201,
        );
        let resubmitted = call(c, creator, "POST", APPLICATIONS, application.clone(), 201);
        assert_eq!(resubmitted["item"]["id"], id);
        assert_eq!(resubmitted["item"]["reviewedBy"], Value::Null);
        assert_eq!(resubmitted["updated"], true);
        call(
            c,
            op,
            "POST",
            &review,
            json!({"status":"approved","monetarySupportEnabled":true}),
            503,
        );
        call(
            c,
            op,
            "POST",
            &review,
            json!({"status":"approved","reviewNote":"private"}),
            201,
        );
        let row = call(
            c,
            op,
            "GET",
            &format!("{REVIEW}?status=approved"),
            Value::Null,
            200,
        );
        assert_eq!(row["items"][0]["creatorEmail"], "admin@boards.test");
        assert_eq!(row["items"][0]["reviewedBy"], "operator");
        let public = call(c, "", "GET", &project, Value::Null, 200);
        for key in [
            "ageBand",
            "guardianConfirmed",
            "creatorEmail",
            "reviewNote",
            "reviewedBy",
        ] {
            assert!(public.get(key).is_none());
        }
        call(c, creator, "POST", APPLICATIONS, application.clone(), 400);
        let offer = format!("{project}/offers");
        let message = json!({"type":"mentorship","message":"I can offer feedback.","contactEmail":"Mentor@Example.org","consentAccepted":true});
        call(c, creator, "POST", &offer, message.clone(), 400);
        call(c, &user, "POST", &offer, json!({"website":"spam"}), 201);
        for _ in 0..5 {
            assert_eq!(
                call(c, &user, "POST", &offer, message.clone(), 201),
                json!({"received":true})
            );
        }
        call(c, &user, "POST", &offer, message, 429);
    });
}
const POSTS: &str = "/api/promotions/posts";
const REPORTS: &str = "/api/promotions/reports";
#[test]
fn promotion_visibility_version_bookmark_reports_and_comment_tree() {
    let post = json!({
        "kind": "trailer",
        "stage": "debut",
        "genre": "SF",
        "title": "Episode one",
        "seriesTitle": "Space",
        "description": "My new series about outer space",
        "tags": ["#space","space"],
        "rightsConfirmed": true,
        "cover": "",
        "videoUrl": "https://youtu.be/abcdefghijk"
    });
    with_restart(|c, db, admin, op, restart| {
        if restart {
            let list = call(
                c,
                admin,
                "GET",
                &format!("{POSTS}?mine=true"),
                Value::Null,
                200,
            );
            let item = &list["items"][0];
            assert_eq!(item["version"], 4);
            assert_eq!(item["hidden"], true);
            let path = format!("{POSTS}/{}", item["id"].as_str().unwrap());
            call(c, "", "GET", &path, Value::Null, 404);
            let detail = call(c, op, "GET", &path, Value::Null, 200);
            assert_eq!(detail["canManage"], false);
            assert_eq!(detail["canModerate"], true);
            assert_eq!(detail["post"]["saved"], true);
            assert_eq!(detail["comments"], json!([]));
            assert_eq!(
                call(c, op, "GET", REPORTS, Value::Null, 200)[0]["hidden"],
                true
            );
            return;
        }
        let (reader, _) = signup_and_login(c, "fan@boards.test");
        call(c, "", "POST", POSTS, post.clone(), 401);
        call(
            c,
            "",
            "GET",
            &format!("{POSTS}?saved=true"),
            Value::Null,
            401,
        );
        call(c, &reader, "GET", REPORTS, Value::Null, 403);
        let mut bad = post.clone();
        bad["readingUrl"] = json!("https://127.0.0.1/private");
        call(c, admin, "POST", POSTS, bad, 400);
        db.set_fail_next_writes(1);
        call(c, admin, "POST", POSTS, post.clone(), 503);
        assert_eq!(
            call(c, "", "GET", POSTS, Value::Null, 200)["items"],
            json!([])
        );
        let created = call(c, admin, "POST", POSTS, post.clone(), 201);
        let path = format!("{POSTS}/{}", created["id"].as_str().unwrap());
        let detail = call(c, "", "GET", &path, Value::Null, 200);
        assert_eq!(detail["post"]["version"], 1);
        assert_eq!(detail["post"]["tags"], json!(["space"]));
        assert_eq!(
            detail["post"]["videoUrl"],
            "https://www.youtube.com/watch?v=abcdefghijk"
        );
        let mut edit = post.clone();
        edit["version"] = json!(1);
        edit["title"] = json!("Episode two");
        call(c, &reader, "PATCH", &path, edit.clone(), 409);
        call(c, admin, "PATCH", &path, edit.clone(), 200);
        call(c, admin, "PATCH", &path, edit, 409);
        call(
            c,
            op,
            "POST",
            &format!("{path}/bookmark"),
            json!({"saved":true}),
            201,
        );
        let saved = call(
            c,
            op,
            "GET",
            &format!("{POSTS}?saved=true&q=two"),
            Value::Null,
            200,
        );
        assert_eq!(saved["items"][0]["saved"], true);
        let comments = format!("{path}/comments");
        let root = call(c, op, "POST", &comments, json!({"text":"hello"}), 201);
        let comment = format!("{comments}/{}", root["id"].as_str().unwrap());
        call(c, op, "PATCH", &comment, json!({"text":"updated"}), 200);
        let liked = call(
            c,
            &reader,
            "POST",
            &format!("{comment}/like"),
            Value::Null,
            201,
        );
        assert_eq!(liked, json!({"liked":true,"likes":1}));
        let reply = call(
            c,
            &reader,
            "POST",
            &comments,
            json!({"text":"reply","parentId":root["id"]}),
            201,
        );
        call(c, &reader, "DELETE", &comment, Value::Null, 403);
        assert_eq!(
            call(c, op, "DELETE", &comment, Value::Null, 200)["soft"],
            true
        );
        let child = format!("{comments}/{}", reply["id"].as_str().unwrap());
        assert_eq!(
            call(c, &reader, "DELETE", &child, Value::Null, 200)["removedIds"],
            json!([reply["id"], root["id"]])
        );
        call(
            c,
            &reader,
            "POST",
            &format!("{path}/reports"),
            json!({"reason":"Needs moderator review"}),
            201,
        );
        let visibility = format!("{path}/visibility");
        call(
            c,
            &reader,
            "PATCH",
            &visibility,
            json!({"hidden":true}),
            403,
        );
        call(
            c,
            admin,
            "PATCH",
            &format!("{path}/archive"),
            json!({"version":2,"archived":true}),
            200,
        );
        call(
            c,
            op,
            "POST",
            &comments,
            json!({"text":"after archive"}),
            409,
        );
        call(c, op, "PATCH", &visibility, json!({"hidden":true}), 200);
    });
}
#[test]
fn trash_detaches_and_restores_work_and_purges_only_expired_items() {
    const TRASH: &str = "/api/creator/trash";
    const WORKS: &str = "/api/creator/works";
    const PURGE: &str = "/api/admin/trash/purge-expired";
    with_restart(|c, db, admin, owner, restart| {
        let list = call(c, owner, "GET", TRASH, Value::Null, 200);
        assert_eq!(list["retentionDays"], 30);
        if restart {
            let items = list["items"].as_array().unwrap();
            assert_eq!(items.len(), 2);
            assert_eq!(items[0]["daysLeft"], 30);
            assert_eq!(items[1]["daysLeft"], 0);
            let purged = call(c, admin, "POST", PURGE, Value::Null, 201);
            assert_eq!(
                purged,
                json!({"purgedCount":1,"purgedWorkIds":[items[1]["workId"]],"failedWorkIds":[]})
            );
            let path = format!("{WORKS}/{}", items[0]["workId"].as_str().unwrap());
            let restored = call(
                c,
                owner,
                "POST",
                &format!("{path}/restore"),
                Value::Null,
                201,
            );
            assert_eq!(restored["restored"], true);
            assert_eq!(
                call(c, owner, "GET", &path, Value::Null, 200)["work"]["title"],
                "recent"
            );
            call(
                c,
                owner,
                "POST",
                &format!("{path}/restore"),
                Value::Null,
                409,
            );
            call(c, owner, "POST", &format!("{path}/trash"), Value::Null, 201);
            call(
                c,
                admin,
                "DELETE",
                &format!("{path}/permanent"),
                Value::Null,
                403,
            );
            assert_eq!(
                call(
                    c,
                    owner,
                    "DELETE",
                    &format!("{path}/permanent"),
                    Value::Null,
                    200
                )["deleted"],
                true
            );
            call(
                c,
                owner,
                "POST",
                &format!("{path}/restore"),
                Value::Null,
                404,
            );
            assert_eq!(
                call(c, owner, "GET", TRASH, Value::Null, 200)["items"],
                json!([])
            );
            return;
        }
        call(c, "", "GET", TRASH, Value::Null, 403);
        call(c, owner, "POST", PURGE, Value::Null, 403);
        for title in ["expired", "recent"] {
            let created = call(c, owner, "POST", WORKS, json!({"title":title}), 201);
            let path = format!("{WORKS}/{}", created["work"]["id"].as_str().unwrap());
            let trash = format!("{path}/trash");
            call(c, admin, "POST", &trash, Value::Null, 403);
            call(
                c,
                owner,
                "DELETE",
                &format!("{path}/permanent"),
                Value::Null,
                409,
            );
            db.set_fail_next_writes(1);
            call(c, owner, "POST", &trash, Value::Null, 503);
            call(c, owner, "GET", &path, Value::Null, 200);
            let item = call(c, owner, "POST", &trash, Value::Null, 201);
            assert_eq!(item["deletedBy"], "operator");
            assert_eq!(item["daysLeft"], 30);
            call(c, owner, "POST", &trash, Value::Null, 409);
            call(c, owner, "GET", &path, Value::Null, 404);
        }
        assert_eq!(
            call(c, owner, "GET", WORKS, Value::Null, 200)["works"],
            json!([])
        );
        assert_eq!(
            call(c, admin, "GET", TRASH, Value::Null, 200)["items"],
            json!([])
        );
        // Simulate the retention boundary on disk, not via a client-controlled clock.
        let store = db.domain_store().unwrap();
        let name = "creator_studio_store";
        let mut snapshot = store.load(name).unwrap().unwrap();
        let expired = snapshot.payload["trash"]
            .as_object_mut()
            .unwrap()
            .values_mut()
            .find(|v| v["work"]["title"] == "expired")
            .unwrap();
        expired["deleted_ms"] = json!(0);
        snapshot.revision += 1;
        store.save(name, &snapshot).unwrap();
    });
}

#[test]
fn submission_coordination_evidence_must_be_reconfirmed_after_source_change() {
    let (app, handle) = spawn_server(base_config());
    seed_role_user(
        app.state().storage.as_ref(),
        "reviewer",
        "reviewer@boards.test",
        "operator",
    );
    let mut c = KeepAliveClient::connect(handle.addr());
    let cookie = login_cookie(&mut c, "reviewer@boards.test");
    let mut board: Value =
        serde_json::from_str(include_str!("../../fixtures/final_submission.json")).unwrap();
    board["coordination"] = json!([{
        "id":"proof", "title":"Release check", "project":"web", "status":"최종 확인",
        "priority":2, "blocking":false, "sourceTaskId":"DOC-01", "operationId":"",
        "file":"", "version":"", "approvedVersion":"", "digest":"", "repo":"", "branch":"",
        "pr":"", "commit":"", "merge":"", "ci":"", "ciCommit":"", "deployment":"",
        "deployCommit":"", "smoke":"", "migration":"", "platform":"", "mentor":"", "owner":"reviewer",
        "next":"", "evidenceAt":"2026-01-01", "checkedAt":"2026-01-02", "latestVerified":true,
        "action":"", "refs":[{"label":"proof","url":"https://example.org/evidence"}],
        "attachments":[], "candidate":false
    }]);
    let mut body = json!({"mutationId":random_uuid_v4(),"expectedRevision":0,"summary":"evidence","board":board});
    body["board"]["coordination"][0]["checkedAt"] = json!("2025-01-01");
    request(&mut c, &cookie, SAVE, Some(&body), 400);
    body["board"]["coordination"][0]["checkedAt"] = json!("2026-01-02");
    let saved = request(&mut c, &cookie, SAVE, Some(&body), 200);
    body["board"] = saved["board"].clone();
    body["expectedRevision"] = json!(1);
    body["mutationId"] = json!(random_uuid_v4());
    // Legacy clients that omit the ledger cannot silently drop prior approvals.
    body["board"]
        .as_object_mut()
        .unwrap()
        .remove("coordination");
    body["board"]["tasks"][0]["nextAction"] = json!("recheck");
    assert_eq!(
        request(&mut c, &cookie, SAVE, Some(&body), 400)["code"],
        "final_submission_invalid_transition"
    );
    body["board"]["tasks"][0]["nextAction"] = json!("");
    let retained = request(&mut c, &cookie, SAVE, Some(&body), 200);
    assert_eq!(
        retained["board"]["coordination"],
        saved["board"]["coordination"]
    );
    handle.shutdown();
}
