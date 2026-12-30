use super::{
    operations_and_creators::{call, with_restart},
    *,
};
const PREF: &str = "/api/creator-ecosystem/collaboration/me/preferences";
const DIRECTORY: &str = "/api/creator-ecosystem/collaboration/creators";
const PROFILE: &str = "/api/creator-ecosystem/collaboration/me/business-profile";
const REVIEW: &str = "/api/admin/creator-ecosystem/business-verifications";
const SEND: &str = "/api/creator-ecosystem/collaboration/proposals";
const SENT: &str = "/api/creator-ecosystem/collaboration/me/sent";
const INBOX: &str = "/api/creator-ecosystem/collaboration/me/inbox";
const BOOKS: &str = "/api/creator-ecosystem/library/me";
#[test]
fn verification_permissions_proposal_transitions_and_restart() {
    with_restart(|c, db, admin, op, restart| {
        if !restart {
            seed_role_user(db, "CorpX", "corp@boards.test", "user");
        }
        let user = login_cookie(c, "corp@boards.test");
        let mut profile = json!({"organization":"Lab   Co","website":"https://lab.test","contactEmail":"Sales@lab.test","consentAccepted":true,"evidenceNote":"사업자 등록 확인"});
        let proposal = json!({"targetCreatorId":"operator","type":"goods","title":"전시 제안","summary":"시리즈 캐릭터를 활용한 굿즈 전시 협업을 제안합니다.","consentAccepted":true,"budgetMaxWon":"10000","territories":["KR","KR"]});
        if restart {
            let sent = call(c, &user, "GET", SENT, Value::Null, 200);
            assert_eq!(sent["items"][4]["status"], "accepted");
            assert_eq!(sent["items"][4]["targetCreator"]["id"], "operator");
            assert_eq!(
                call(c, op, "GET", INBOX, Value::Null, 200)["items"][4]["sender"]["id"],
                "CorpX"
            );
            call(c, &user, "POST", SEND, proposal, 429);
            assert_eq!(
                call(c, &user, "PUT", PROFILE, profile.clone(), 200)["item"]["verificationStatus"],
                "verified"
            );
            profile["organization"] = json!("다른 기업");
            let changed = call(c, &user, "PUT", PROFILE, profile, 200);
            assert_eq!(changed["item"]["verificationStatus"], "draft");
            assert!(changed["item"]["reviewedBy"].is_null());
            return;
        }
        assert_eq!(
            c.send("GET", PREF, &[("x-user-id", "admin")], &[]).status,
            403
        );
        assert_eq!(c.send("PUT", PREF, &[("Cookie", op)], b"{}").status, 403);
        assert_eq!(
            call(c, op, "GET", PREF, Value::Null, 200)["item"]["discoverable"],
            false
        );
        call(
            c,
            op,
            "PUT",
            PREF,
            json!({"acceptedTypes":["goods","goods","invalid"],"discoverable":true}),
            200,
        );
        let dir = call(c, "", "GET", DIRECTORY, Value::Null, 200);
        assert_eq!(dir["items"][0]["acceptedTypes"], json!(["goods"]));
        assert!(dir["items"][0].get("email").is_none());
        call(
            c,
            &user,
            "PUT",
            PROFILE,
            json!({"verificationStatus":"verified"}),
            400,
        );
        let p = call(c, &user, "PUT", PROFILE, profile, 200);
        assert_eq!(p["item"]["contactEmail"], "sales@lab.test");
        assert_eq!(p["item"]["organization"], "Lab Co");
        call(c, &user, "POST", SEND, proposal.clone(), 403);
        call(
            c,
            &user,
            "POST",
            &format!("{PROFILE}/submit-verification"),
            Value::Null,
            201,
        );
        call(c, &user, "GET", REVIEW, Value::Null, 403);
        assert_eq!(
            call(
                c,
                op,
                "GET",
                &format!("{REVIEW}?status=pending"),
                Value::Null,
                200
            )["items"][0]["userEmail"],
            "corp@boards.test"
        );
        let path = format!("{REVIEW}/CorpX");
        let result = json!({"status":"verified"});
        call(c, &user, "PATCH", &path, result.clone(), 403);
        db.set_fail_next_writes(1);
        call(c, admin, "PATCH", &path, result.clone(), 503);
        assert_eq!(
            call(c, &user, "GET", PROFILE, Value::Null, 200)["item"]["verificationStatus"],
            "pending"
        );
        call(c, op, "PATCH", &path, result, 200);
        let p = call(c, &user, "POST", SEND, proposal.clone(), 201);
        assert_eq!(p["item"]["budgetMaxWon"], 10000);
        assert_eq!(p["item"]["territories"], json!(["KR"]));
        let path = format!("{SEND}/{}/status", p["item"]["id"].as_str().expect("제안"));
        for (actor, status, expected) in [
            (admin, "accepted", 403),
            (&user, "accepted", 403),
            (op, "reviewing", 200),
            (op, "accepted", 200),
            (&user, "withdrawn", 403),
            (op, "declined", 403),
        ] {
            call(c, actor, "PATCH", &path, json!({"status":status}), expected);
        }
        for _ in 0..4 {
            call(c, &user, "POST", SEND, proposal.clone(), 201);
        }
    });
}
#[test]
fn private_library_crud_and_quota() {
    with_restart(|c, _, admin, op, restart| {
        let path = format!("{BOOKS}/items");
        if restart {
            let items = call(c, op, "GET", BOOKS, Value::Null, 200);
            assert_eq!(items["items"][0]["readStatus"], "read");
            let id = items["items"][0]["id"].as_str().expect("책");
            let book = format!("{path}/{id}");
            call(c, admin, "DELETE", &book, Value::Null, 404);
            call(c, op, "DELETE", &book, Value::Null, 200);
            assert_eq!(
                call(c, op, "GET", BOOKS, Value::Null, 200)["items"],
                json!([])
            );
            return;
        }
        let book = json!({"title":"웹툰","isbn13":"978-1234567890","volumeLabel":"1권"});
        call(
            c,
            op,
            "POST",
            &path,
            json!({"title":"책","sourceUrl":"http://book.test"}),
            400,
        );
        let saved = call(c, op, "POST", &path, book.clone(), 201);
        call(c, op, "POST", &path, book, 400);
        let path = format!("{path}/{}", saved["item"]["id"].as_str().expect("책"));
        call(c, admin, "PATCH", &path, json!({"notes":"x"}), 404);
        let r = call(
            c,
            op,
            "PATCH",
            &path,
            json!({"readStatus":"read","userId":"admin"}),
            200,
        );
        assert_eq!(r["item"]["userId"], "operator");
        let holdings = "/api/creator-ecosystem/library/holdings";
        let res = c.send(
            "GET",
            &format!("{holdings}?isbn=9781234567890&region=11"),
            &[],
            &[],
        );
        assert_eq!(res.status, 200);
        assert_eq!(res.header("cache-control"), Some("private, max-age=300"));
        assert_eq!(res.json()["sourceUrl"], "https://www.data4library.kr/");
        for i in 1..=20 {
            let res = c.send(
                "GET",
                holdings,
                &[("x-forwarded-for", &format!("192.0.2.{i}"))],
                &[],
            );
            assert_eq!(res.status, if i < 20 { 400 } else { 429 });
        }
    });
}
