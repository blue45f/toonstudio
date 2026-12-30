use super::{
    operations_and_creators::{call, with_restart},
    *,
};
use toonstudio_core_api::crypto::random_uuid_v4;
const PLAN: &str = "/api/admin/business-plan";
const ACCESS: &str = "/api/admin/business-plan/access";
const CLAIM: &str = "/api/admin/business-plan/claim";
const SAVE: &str = "/api/admin/business-plan/save";
const EXPORT: &str = "/api/admin/business-plan/export";
fn request() -> Value {
    let approvals: Vec<_> = ["코드 수정", "외부 제출", "계정 설정 변경", "외부 배포"]
        .iter()
        .enumerate()
        .map(|(i, k)| json!({"type":k,"id":format!("a{i}"),"status":"승인 대기"}))
        .collect();
    json!({"expectedRevision":0,"mutationId":"11111111-2222-4333-8444-555555555555","board":{"schemaVersion":1,"project":{"title":"사업계획","deadlines":[{"id":"d","label":"제출","at":"2027-05-01T12:30+09:00","verified":false}]},"approvals":approvals,"claims":[],"checks":[],"tasks":[{"id":"t","title":"매출 전망","status":"초안","assignedWork":"조사"}],"mentor":[],"activity":[],"documents":[{"id":"doc","title":"계획","updatedAt":"2024-02-29","workingText":"  초안\n","previousText":"","history":[],"submission":null}],"extra":{"key":"원문"}}})
}
#[test]
fn claim_grant_revision_replay_and_revoke_after_restart() {
    with_restart(|c, db, admin, op, restart| {
        let first = request();
        let grant = json!({"mutationId":"aaaa1111-2222-4333-8444-555555555555","userId":"operator","canRead":true,"canWrite":true,"canExport":false});
        if restart {
            assert_eq!(
                call(c, admin, "GET", EXPORT, Value::Null, 200)["revision"],
                2
            );
            let old = call(c, op, "POST", SAVE, first.clone(), 200);
            assert_eq!(old["revision"], 1);
            assert_eq!(old["board"]["documents"][0]["workingText"], "  초안\n");
            assert_eq!(call(c, admin, "POST", ACCESS, grant, 200)["replayed"], true);
            call(
                c,
                admin,
                "POST",
                ACCESS,
                json!({"mutationId":random_uuid_v4(),"userId":"operator","canRead":false,"canWrite":false,"canExport":false}),
                200,
            );
            call(c, op, "POST", SAVE, first, 403);
            call(c, op, "GET", PLAN, Value::Null, 403);
            assert_eq!(
                call(c, admin, "GET", ACCESS, Value::Null, 200)["grants"],
                json!([])
            );
            return;
        }
        assert_eq!(
            c.send("GET", PLAN, &[("x-user-id", "admin")], &[]).status,
            403
        );
        seed_role_user(db, "normal", "normal@plan.test", "user");
        let user = login_cookie(c, "normal@plan.test");
        call(c, &user, "GET", PLAN, Value::Null, 403);
        let res = c.send("GET", PLAN, &[("Cookie", admin)], &[]);
        assert_eq!(res.header("cache-control"), Some("private, no-store"));
        assert_eq!(res.header("pragma"), Some("no-cache"));
        assert_eq!(res.json()["access"]["canClaimOwnership"], true);
        call(c, admin, "POST", SAVE, first.clone(), 403);
        let claim = json!({"mutationId":random_uuid_v4()});
        call(c, op, "POST", CLAIM, claim.clone(), 403);
        call(c, admin, "POST", CLAIM, json!({"mutationId":"wrong"}), 400);
        for _ in 0..2 {
            assert_eq!(
                call(c, admin, "POST", CLAIM, claim.clone(), 200)["access"]["canManageAccess"],
                true
            )
        }
        call(c, op, "GET", PLAN, Value::Null, 403);
        let mut invalid = grant.clone();
        invalid["userId"] = json!("normal");
        call(c, admin, "POST", ACCESS, invalid, 403);
        call(c, admin, "POST", ACCESS, grant.clone(), 200);
        let mut reused = grant;
        reused["canExport"] = json!(true);
        call(c, admin, "POST", ACCESS, reused, 409);
        call(c, op, "GET", EXPORT, Value::Null, 403);
        call(c, op, "GET", ACCESS, Value::Null, 403);
        db.set_fail_next_writes(1);
        call(c, op, "POST", SAVE, first.clone(), 503);
        assert_eq!(call(c, admin, "GET", PLAN, Value::Null, 200)["revision"], 0);
        let saved = call(c, op, "POST", SAVE, first.clone(), 200);
        assert_eq!(saved["board"]["tasks"][0]["assignment"], "조사");
        assert_eq!(saved["board"]["extra"]["key"], "원문");
        let mut next = first;
        next["board"]["documents"][0]["workingText"] = json!("수정");
        assert_eq!(
            call(c, op, "POST", SAVE, next.clone(), 409)["code"],
            "business_plan_mutation_reused"
        );
        next["mutationId"] = json!(random_uuid_v4());
        assert_eq!(
            call(c, admin, "POST", SAVE, next.clone(), 409)["currentRevision"],
            1
        );
        next["expectedRevision"] = json!(1);
        call(c, admin, "POST", SAVE, next, 200);
    });
}
#[test]
fn plan_requires_distinct_evidence_valid_dates_and_pending_approvals() {
    let (app, handle) = spawn_server(base_config());
    seed_role_user(
        app.state().storage.as_ref(),
        "staff",
        "staff@plan.test",
        "admin",
    );
    let mut c = KeepAliveClient::connect(handle.addr());
    let admin = login_cookie(&mut c, "staff@plan.test");
    call(
        &mut c,
        &admin,
        "POST",
        CLAIM,
        json!({"mutationId":random_uuid_v4()}),
        200,
    );
    let mut body = request();
    body["board"]["claims"] = json!([{"id":"c","taskId":"t","kind":"매출 전망","title":"근거","factStatus":"근거 확인","text":"","value":"0","unit":"원","period":"2024","scope":"국내","sourceUrl":"https://example.org/doc?utm_source=a","sourceTitle":"자료","publisher":"기관","publishedAt":"2024-01-01","sourceLocation":"p1","originalExcerpt":"자료","crossSourceUrl":"https://other.org/doc","crossSourceTitle":"자료2","crossNotes":"검토","verifiedAt":"2024-02-29","reviewer":"담당자","notes":"","assumptions":"조건","formula":"산식","reviewDays":30,"updatedAt":"2024-02-29"}]);
    for (pointer, value) in [
        ("/board/approvals/0/status", "승인"),
        ("/board/claims/0/taskId", "unknown"),
        ("/board/claims/0/verifiedAt", "2025-02-29"),
        ("/board/claims/0/formula", "확인 필요"),
        (
            "/board/claims/0/crossSourceUrl",
            "https://example.org/doc/#ref",
        ),
        ("/board/claims/0/sourceUrl", "https://user@host.test"),
    ] {
        let mut invalid = body.clone();
        *invalid.pointer_mut(pointer).expect("필드") = json!(value);
        assert_eq!(
            call(&mut c, &admin, "POST", SAVE, invalid, 400)["code"],
            "business_plan_invalid_board"
        );
    }
    call(&mut c, &admin, "POST", SAVE, body, 200);
    handle.shutdown();
}
