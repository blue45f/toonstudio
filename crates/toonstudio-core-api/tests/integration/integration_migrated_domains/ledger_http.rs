use super::*;
use toonstudio_core_api::{
    config::ServerConfig, crypto::random_uuid_v4, http_server::start_server,
    outbound_http::OutboundHttpClient, routes::CoreState,
};
pub(super) fn call(
    c: &mut KeepAliveClient,
    cookie: &str,
    method: &str,
    path: &str,
    body: Value,
    status: u16,
) -> Value {
    let headers = [
        ("Cookie", cookie),
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let body = if body.is_null() {
        String::new()
    } else {
        body.to_string()
    };
    let r = c.send(method, path, &headers, body.as_bytes());
    assert_eq!(r.status, status, "{method} {path}: {}", r.text());
    if status < 400 {
        assert!(r
            .header("cache-control")
            .is_some_and(|s| s.contains("no-store")));
    }
    r.json()
}

pub(super) fn restart(
    config: ServerConfig,
    outbound: Arc<dyn OutboundHttpClient>,
    mut test: impl FnMut(&mut KeepAliveClient, &RustDbStorage, &str, &str, bool),
) {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../target")
        .join(random_uuid_v4());
    fs::create_dir_all(&dir).expect("WAL dir");
    for restart in [false, true] {
        let db = Arc::new(RustDbStorage::open_file(dir.join("api.db")).expect("WAL open"));
        if !restart {
            seed_role_user(db.as_ref(), "admin", "admin@ledger.test", "admin");
            seed_role_user(db.as_ref(), "op", "op@ledger.test", "operator");
        }
        let state = CoreState::try_with_storage(config.clone(), db.clone(), db.backend_label())
            .expect("hydrate")
            .with_outbound(outbound.clone())
            .with_trusted_upstream_outbound(outbound.clone());
        let server = start_server("127.0.0.1:0", Arc::new(state)).expect("listen");
        let mut c = KeepAliveClient::connect(server.addr());
        let admin = login_cookie(&mut c, "admin@ledger.test");
        let op = login_cookie(&mut c, "op@ledger.test");
        test(&mut c, &db, &admin, &op, restart);
        drop(c);
        server.shutdown();
    }
    fs::remove_dir_all(dir).expect("clean WAL");
}

#[test]
fn wave_three_controller_routes_have_exactly_one_authority() {
    use toonstudio_core_api::routes::{
        health::{MIGRATED_RUST_MODULES, REMAINING_NEST_MODULES},
        strangler_proxy::identify_remaining_module_with_mode,
    };
    let out = std::process::Command::new("node")
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .args(["../../scripts/replay-api-contract-diff.mjs", "--inventory"])
        .output()
        .expect("controller inventory");
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let routes: Vec<Value> = serde_json::from_slice(&out.stdout).expect("inventory JSON");
    for (name, count) in [
        ("studio-virtual-space-access", 4),
        ("studio-virtual-space-decoration", 5),
        ("incident-alerts", 5),
        ("supporter-payment", 13),
        ("team-subscription-billing", 7),
        ("marketplace-settlement", 14),
    ] {
        assert_eq!(
            MIGRATED_RUST_MODULES
                .iter()
                .filter(|(m, _)| *m == name)
                .count(),
            1
        );
        assert!(!REMAINING_NEST_MODULES.iter().any(|(m, _)| *m == name));
        let rows: Vec<_> = routes.iter().filter(|r| r["module"] == name).collect();
        assert_eq!(rows.len(), count, "{name}");
        for row in rows {
            let path = row["route"]
                .as_str()
                .expect("HTTP path")
                .to_ascii_lowercase();
            assert_eq!(
                identify_remaining_module_with_mode(&path, true),
                None,
                "{path}"
            );
            assert_eq!(
                identify_remaining_module_with_mode(&path, false),
                Some(name),
                "{path}"
            );
        }
    }
}
