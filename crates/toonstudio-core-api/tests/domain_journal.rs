//! HTTP-level rollback and restart test using the real WAL, not a mock store.
#![forbid(unsafe_code)]
mod common;
use common::{base_config, signup_and_login, KeepAliveClient};
use serde_json::json;
use std::collections::BTreeSet;
use std::{fs, sync::Arc};
use toonstudio_core_api::crypto::{hash_password, hex_encode, random_bytes, random_uuid_v4};
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_types::{AppConfigRecord, UserRecord};
use toonstudio_core_api::CoreApiApp;

#[test]
fn extended_auth_order_and_creator_data_survive_wal_reopen() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../target")
        .join(random_uuid_v4());
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("journal.db");
    let email = "domain@example.com";
    let new_pw = "writer-updated-pass-33";
    let order_path = "/api/commerce/market/episode-1/orders";
    let headers = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let order_id;
    {
        let db = Arc::new(RustDbStorage::open_file(&path).unwrap());
        db.set_app_config(AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..Default::default()
        })
        .unwrap();
        let app = CoreApiApp::with_storage(base_config(), db.clone(), db.backend_label());
        let handle = app.spawn_ephemeral().unwrap();
        let mut client = KeepAliveClient::connect(handle.addr());
        let (cookie, _) = signup_and_login(&mut client, email);
        let admin_pw = hex_encode(&random_bytes(16).unwrap());
        db.create_user(UserRecord {
            id: "journal-adm".into(),
            email: "journal-admin@example.com".into(),
            name: Some("Admin".into()),
            image: None,
            avatar: "#1f4435".into(),
            role: "admin".into(),
            password_hash: Some(hash_password(&admin_pw).unwrap()),
            email_verified_at: Some("2026-12-01T00:00:00Z".into()),
            status: "active".into(),
            session_version: 1,
            linked_providers: BTreeSet::new(),
            created_at: "2026-12-01T00:00:00Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .unwrap();
        let adm_login = client.send(
            "POST",
            "/api/auth/login",
            &headers,
            json!({"email":"journal-admin@example.com","password":admin_pw})
                .to_string()
                .as_bytes(),
        );
        assert_eq!(adm_login.status, 200);
        let adm_cookie = adm_login.session_cookie_pair().unwrap();
        let adm_hdr = [headers[0], headers[1], ("Cookie", adm_cookie.as_str())];
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/admin/commerce/market/episode-1/price",
                    &adm_hdr,
                    br#"{"priceKrw":1000}"#,
                )
                .status,
            200
        );
        let hdr = [
            headers[0],
            headers[1],
            ("Cookie", cookie.as_str()),
            ("Idempotency-Key", "one-order"),
        ];
        db.set_fail_next_writes(1);
        let failed = client.send(
            "POST",
            "/api/creator/series",
            &hdr,
            br#"{"title":"discard"}"#,
        );
        assert_eq!(failed.status, 503);
        assert_eq!(
            client.send("GET", "/api/creator/series", &hdr, &[]).json()["series"],
            json!([])
        );
        assert_eq!(
            client
                .send(
                    "POST",
                    "/api/creator/series",
                    &hdr,
                    br#"{"title":"persist"}"#
                )
                .status,
            201
        );
        let order = client.send("POST", order_path, &hdr, b"{}");
        assert_eq!(order.status, 201);
        order_id = order.json()["orderId"].as_str().unwrap().to_owned();
        let request = client.send(
            "POST",
            "/api/auth/password/reset/request",
            &headers,
            json!({"email":email}).to_string().as_bytes(),
        );
        assert_eq!(request.status, 200);
        let token = app
            .state()
            .auth_extended
            .take_dispatched_token("reset-password", email)
            .unwrap();
        let confirm = client.send(
            "POST",
            "/api/auth/password/reset/confirm",
            &headers,
            json!({"token":token,"password":new_pw})
                .to_string()
                .as_bytes(),
        );
        assert_eq!(confirm.status, 200);
        handle.shutdown();
    }
    {
        let db = Arc::new(RustDbStorage::open_file(&path).unwrap());
        let mut wrong = base_config();
        wrong.auth_session_secret.push('x');
        assert!(CoreApiApp::try_with_storage(wrong, db.clone(), db.backend_label()).is_err());
        let app = CoreApiApp::with_storage(base_config(), db.clone(), db.backend_label());
        let handle = app.spawn_ephemeral().unwrap();
        let mut client = KeepAliveClient::connect(handle.addr());
        let login = client.send(
            "POST",
            "/api/auth/login",
            &headers,
            json!({"email":email,"password":new_pw})
                .to_string()
                .as_bytes(),
        );
        assert_eq!(login.status, 200);
        let cookie = login.session_cookie_pair().unwrap();
        let hdr = [
            headers[0],
            headers[1],
            ("Cookie", cookie.as_str()),
            ("Idempotency-Key", "one-order"),
        ];
        assert_eq!(
            client.send("POST", order_path, &hdr, b"{}").json()["orderId"],
            order_id
        );
        let listing = client.send("GET", "/api/creator/series", &hdr, &[]).json();
        assert_eq!(listing["series"].as_array().unwrap().len(), 1);
        assert_eq!(listing["series"][0]["title"], "persist");
        handle.shutdown();
    }
    fs::remove_dir_all(dir).unwrap();
}
