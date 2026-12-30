use super::{
    operations_and_creators::{call, with_restart},
    *,
};
use toonstudio_core_api::{crypto::unix_timestamp_ms, http_types::percent_encode_component};
const ROOT: &str = "/api/studio/space";
fn slot(id: &str, start: u64) -> Value {
    json!({"id":id,"spaceId":"RoomA","spaceName":" 스튜디오 ","bookerNames":["담당자"," 담당자 ",""],"capacity":1,"equipmentTags":[" HDMI ","HDMI"],"startsAt":start,"endsAt":start+60000,"note":" 예약 ","createdByUserId":"other"})
}
#[test]
fn shared_booking_promotion_permissions_and_gallery_recovery() {
    let work = OnceLock::new();
    let start = unix_timestamp_ms() + 3600000;
    with_restart(|c, db, owner, other, restart| {
        let id = work.get_or_init(|| {
            call(
                c,
                owner,
                "POST",
                "/api/creator/works",
                json!({"title":"팀 작업실"}),
                201,
            )["work"]["id"]
                .as_str()
                .expect("작품")
                .to_owned()
        });
        let scope = json!([id, "World/Seoul"]).to_string();
        let key = percent_encode_component(&scope);
        let bookings = format!("{ROOT}/bookings/{key}");
        let wait = format!("{ROOT}/waitlist/{key}");
        let gallery = format!("{ROOT}/gallery-likes/{key}");
        let toggle = format!("{gallery}/toggle");
        let frame = json!({"frameId":"frameA"});
        let cancel = format!("{bookings}/MySlot/cancel");
        if restart {
            let data = call(c, other, "GET", &bookings, Value::Null, 200);
            assert_eq!(data["scopeKey"], scope);
            assert_eq!(data["bookings"][0]["status"], "cancelled");
            assert_eq!(data["bookings"][1]["id"], "early");
            assert_eq!(data["bookings"][1]["createdByUserId"], "operator");
            assert_eq!(data["waitlist"][0]["id"], "late");
            assert_eq!(
                call(c, other, "GET", &gallery, Value::Null, 200)["frames"]["frameA"]["likedBy"],
                json!(["admin", "operator"])
            );
            assert_eq!(call(c, other, "POST", &toggle, frame, 201)["likes"], 1);
            call(c, owner, "POST", &cancel, Value::Null, 201);
            call(
                c,
                owner,
                "POST",
                &format!("{bookings}/early/cancel"),
                Value::Null,
                403,
            );
            call(
                c,
                other,
                "DELETE",
                &format!("{wait}/late"),
                Value::Null,
                403,
            );
            assert_eq!(
                call(
                    c,
                    owner,
                    "DELETE",
                    &format!("{wait}/late"),
                    Value::Null,
                    200
                )["waitlist"],
                json!([])
            );
            return;
        }
        assert_eq!(
            c.send("GET", &bookings, &[("x-user-id", "admin")], &[])
                .status,
            403
        );
        call(c, other, "GET", &gallery, Value::Null, 403);
        let team = format!("/api/creator/works/{id}/team");
        call(
            c,
            owner,
            "POST",
            &team,
            json!({"userId":"operator","role":"viewer"}),
            201,
        );
        call(c, other, "GET", &bookings, Value::Null, 403);
        call(
            c,
            other,
            "POST",
            &format!("{team}/invitations/respond"),
            json!({"decision":"accept"}),
            200,
        );
        let first = slot("MySlot", start);
        call(c, owner, "POST", &bookings, first.clone(), 201);
        let result = call(c, owner, "POST", &bookings, first.clone(), 201);
        assert_eq!(result["bookings"][0]["createdByUserId"], "admin");
        assert_eq!(result["bookings"][0]["equipmentTags"], json!(["HDMI"]));
        call(c, other, "POST", &bookings, first, 409);
        call(c, other, "POST", &bookings, slot("overlap", start + 1), 409);
        call(
            c,
            other,
            "POST",
            &bookings,
            slot("adjacent", start + 60000),
            201,
        );
        call(c, other, "POST", &cancel, Value::Null, 403);
        for (name, actor, order) in [("late", owner, 2), ("early", other, 1)] {
            let mut s = slot(name, start);
            s["requestedAt"] = json!(order);
            call(c, actor, "POST", &wait, s, 201);
        }
        db.set_fail_next_writes(1);
        call(c, owner, "POST", &cancel, Value::Null, 503);
        let data = call(c, other, "GET", &bookings, Value::Null, 200);
        assert_eq!(data["bookings"][0]["status"], "confirmed");
        assert_eq!(data["waitlist"][0]["id"], "early");
        call(c, owner, "POST", &cancel, Value::Null, 201);
        call(c, other, "POST", &wait, slot("early", start), 201);
        for actor in [owner, other] {
            call(c, actor, "POST", &toggle, frame.clone(), 201);
        }
    });
}
#[test]
fn private_scopes_are_never_shared_and_input_is_bounded() {
    with_restart(|c, _, owner, other, restart| {
        for (i, key) in [
            "not-a-work",
            r#"["virtual-demo:personal-home","home"]"#,
            r#"["missing","lobby"]"#,
        ]
        .into_iter()
        .enumerate()
        {
            let path = format!("{ROOT}/bookings/{}", percent_encode_component(key));
            if restart {
                assert_eq!(
                    call(c, other, "GET", &path, Value::Null, 200)["bookings"],
                    json!([])
                );
                assert_eq!(
                    call(c, owner, "GET", &path, Value::Null, 200)["bookings"][0]["id"],
                    format!("slot{i}")
                );
                continue;
            }
            let valid = slot(&format!("slot{i}"), unix_timestamp_ms());
            for (field, v) in [
                ("capacity", json!(0)),
                ("bookerNames", json!(["a", "b"])),
                ("note", json!("가".repeat(201))),
                ("startsAt", json!(0)),
                ("endsAt", json!(0)),
            ] {
                let mut broken = valid.clone();
                broken[field] = v;
                call(c, owner, "POST", &path, broken, 400);
            }
            call(c, owner, "POST", &path, valid, 201);
        }
    });
}
