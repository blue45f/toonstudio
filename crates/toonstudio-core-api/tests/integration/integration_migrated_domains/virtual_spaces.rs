use super::{
    ledger_http::{call, restart},
    *,
};
use toonstudio_core_api::{
    crypto::{sha256_hex, unix_timestamp_ms},
    outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse},
    routes::{
        domain_store::{DomainStore, Snapshot},
        space_decoration::Storage,
    },
};
const ISSUE: &str = "/api/studio/space/access/entry-codes";
const VERIFY: &str = "/api/studio/space/access/entry-codes/verify";
const INVITE: &str = "/api/studio/space/access/invite/verify";
const FURNITURE: &str = "/api/studio/space/furniture";
const LAYOUT: &str = "/api/studio/space/decoration/Scope%252FA/sky-port";
#[test]
fn guest_credentials_are_not_consumed_or_recorded_in_plaintext_and_locks_survive_restart() {
    let mut issued = Value::Null;
    restart(
        base_config(),
        Arc::new(Objects),
        |c, db, admin, op, again| {
            let post = |c: &mut KeepAliveClient, cookie: &str, path: &str, body, status| {
                call(c, cookie, "POST", path, body, status)
            };
            let token = "a".repeat(43);
            let mut directory = json!({"members":{"w":{"op":"admin"}},"projects":{"project":{"ownerUserId":"admin","workspaces":["w"]},"restricted":{"ownerUserId":"admin","workspaces":[]}},"invites":{(sha256_hex(token.as_bytes())):{"workspaceId":"w","role":"editor","expiresAt":unix_timestamp_ms()+600000,"revoked":false,"accepted":false}}});
            if !again {
                db.save(
                    "production_teams",
                    &Snapshot {
                        revision: 1,
                        payload: directory.clone(),
                    },
                )
                .expect("team import");
            }
            let invite =
                json!({"token":token,"context":{"kind":"project-space","projectId":"project"}});
            let guest = post(c, "", INVITE, invite.clone(), 201);
            assert_eq!(guest["workspaceId"], "w");
            assert!(guest.get("email").is_none());
            if again {
                assert_eq!(
                    post(
                        c,
                        "",
                        VERIFY,
                        json!({"spaceId":"project","code":issued["code"]}),
                        201
                    )["reason"],
                    "locked"
                );
                directory["invites"][sha256_hex(token.as_bytes())]["accepted"] = json!(true);
                db.save(
                    "production_teams",
                    &Snapshot {
                        revision: 2,
                        payload: directory,
                    },
                )
                .expect("accept");
                assert_eq!(post(c, "", INVITE, invite, 201)["reason"], "consumed");
                return;
            }
            let mut mismatch = invite;
            mismatch["context"]["projectId"] = json!("other");
            assert_eq!(
                post(c, "", INVITE, mismatch, 201)["reason"],
                "space-mismatch"
            );
            post(c, "", ISSUE, json!({"spaceId":"s"}), 403);
            post(c, op, ISSUE, json!({"spaceId":"restricted"}), 403);
            post(c, op, ISSUE, json!({"spaceId":"project","ttlDays":91}), 400);
            post(
                c,
                op,
                ISSUE,
                json!({"spaceId":"project","role":"owner"}),
                400,
            );
            let personal = post(c, admin, ISSUE, json!({"spaceId":"personal"}), 201);
            let revoke = format!("{ISSUE}/{}/revoke", personal["id"].as_str().expect("id"));
            post(c, op, &revoke, Value::Null, 403);
            for _ in 0..2 {
                post(c, admin, &revoke, Value::Null, 201);
            }
            assert_eq!(
                post(
                    c,
                    "",
                    VERIFY,
                    json!({"spaceId":"personal","code":personal["code"]}),
                    201
                )["reason"],
                "revoked"
            );
            issued = post(
                c,
                op,
                ISSUE,
                json!({"spaceId":"project","spaceName":" Room "}),
                201,
            );
            let code = issued["code"].as_str().expect("code");
            assert_eq!(code.len(), 6);
            let wal = db
                .load("space_access")
                .expect("read")
                .expect("snapshot")
                .payload
                .to_string();
            assert!(wal.contains(&sha256_hex(code.as_bytes())));
            assert!(!wal.contains(&format!(r#""{code}""#)));
            let good = json!({"spaceId":"project","code":code.to_lowercase()});
            let wrong =
                json!({"spaceId":"project","code":if code=="ABCDEF"{"222222"}else{"ABCDEF"}});
            post(c, "", VERIFY, wrong.clone(), 201);
            assert_eq!(post(c, "", VERIFY, good.clone(), 201)["spaceName"], "Room");
            db.set_fail_next_writes(1);
            post(c, "", VERIFY, wrong.clone(), 503);
            for n in (1..=4).rev() {
                assert_eq!(
                    post(c, "", VERIFY, wrong.clone(), 201)["attemptsRemaining"],
                    n
                );
            }
            assert_eq!(post(c, "", VERIFY, wrong, 201)["retryAfterSeconds"], 900);
            assert_eq!(post(c, "", VERIFY, good, 201)["reason"], "locked");
        },
    );
}

struct Objects;
impl OutboundHttpClient for Objects {
    fn execute(&self, r: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let path = r
            .url
            .strip_prefix("https://objects.example.org/storage/v1")
            .expect("private origin");
        let body = r.body.as_ref().expect("body");
        let reply = if path.starts_with("/object/sign/") {
            assert_eq!(&body[..], br#"{"expiresIn":900}"#);
            json!({"signedURL":format!("{path}?token=0123456789abcdef")})
        } else {
            let digest = sha256_hex(body);
            let key = format!("private/sha256/{}/{digest}", &digest[..2]);
            assert_eq!(path, format!("/object/{key}"));
            assert!(body.starts_with(b"\x89PNG"));
            assert!(r
                .headers
                .iter()
                .any(|(k, v)| k == "x-upsert" && v == "false"));
            json!({"Key":key})
        };
        Ok(OutboundResponse {
            status: 200,
            headers: vec![],
            body: reply.to_string().into_bytes().into(),
        })
    }
}

#[test]
fn decoration_cas_owner_isolation_and_private_furniture_registry() {
    let mut config = base_config();
    config.furniture_storage = Storage::from_env(|key| {
        Some(
            match key.strip_prefix("SUPABASE_OBJECT_STORAGE_")? {
                "ENABLED" => "true",
                "URL" => "https://objects.example.org",
                "SOURCE_BUCKET" => "private",
                "DERIVED_BUCKET" => "derived",
                "EXPORT_BUCKET" => "export",
                "SECRET_KEY" => "sb_secret_0123456789abcdef0123456789abcdef",
                _ => return None,
            }
            .into(),
        )
    });
    let mut id = String::new();
    restart(config, Arc::new(Objects), |c, db, admin, op, again| {
        let get = |c: &mut KeepAliveClient, user: &str, path: &str, status| {
            call(c, user, "GET", path, Value::Null, status)
        };
        get(c, "", LAYOUT, 403);
        assert_eq!(get(c, op, LAYOUT, 200)["revision"], 0);
        let current = get(c, admin, LAYOUT, 200);
        assert_eq!(current["scopeKey"], "Scope/A");
        if again {
            assert_eq!(current["revision"], 2);
            assert_eq!(current["placements"][0]["assetId"], id);
            let list = get(c, admin, FURNITURE, 200);
            assert_eq!(list[0]["name"], "test chair");
            assert!(list[0].get("digest").is_none());
            assert_eq!(get(c, op, FURNITURE, 200), json!([]));
            let read = format!("{FURNITURE}/{id}/read-url");
            get(c, op, &read, 404);
            let signed = get(c, admin, &read, 200);
            assert_eq!(signed["expiresInSeconds"], 900);
            assert!(signed["url"]
                .as_str()
                .is_some_and(|s| s.ends_with("token=0123456789abcdef")));
            return;
        }
        let mut upload = json!({"name":"test\nchair","declaredMime":"image/webp","dataBase64":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="});
        call(c, admin, "POST", FURNITURE, upload.clone(), 400);
        // 512×128 단색 WebP를 PNG로 바꾸고 종횡비를 보존한다.
        let wide = call(
            c,
            admin,
            "POST",
            FURNITURE,
            json!({"name":"wide","declaredMime":"image/webp","dataBase64":"UklGRiQAAABXRUJQVlA4TBcAAAAv/8EfAAcQ9Y/+BwAU6f9/iuh/6n//AQA="}),
            201,
        );
        assert_eq!(wide["width"], 256);
        assert_eq!(wide["height"], 64);
        upload["declaredMime"] = json!("image/png");
        let asset = call(c, admin, "POST", FURNITURE, upload, 201);
        id = asset["id"].as_str().expect("id").into();
        let mut b = json!({"scopeKey":"Scope/A","districtKey":"sky-port","presetKey":"creator-garden","presentationMode":"decorated","expectedRevision":0,"placements":[{"id":"c","type":"custom","assetId":id,"x":10,"y":10,"scale":1,"rotation":90}]});
        let save = |c: &mut KeepAliveClient, user: &str, v: &Value, status| {
            call(c, user, "PUT", LAYOUT, v.clone(), status)
        };
        save(c, admin, &b, 409);
        b["assetIds"] = json!([id]);
        save(c, op, &b, 409);
        db.set_fail_next_writes(1);
        save(c, admin, &b, 503);
        assert_eq!(save(c, admin, &b, 200)["revision"], 1);
        save(c, admin, &b, 409);
        b["expectedRevision"] = json!(1);
        let next = save(c, admin, &b, 200);
        assert_eq!(save(c, admin, &b, 409)["current"], next);
    });
}
