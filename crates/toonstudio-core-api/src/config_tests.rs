use super::*;

#[test]
fn edge_origin_secret_fails_closed_on_padding_or_short_bytes() {
    assert_eq!(resolve_edge_origin_secret(None).unwrap(), None);
    assert_eq!(resolve_edge_origin_secret(Some("")).unwrap(), None);
    assert_eq!(
        resolve_edge_origin_secret(Some("short")).unwrap_err(),
        ConfigError::InvalidEdgeOriginSecret
    );
    let valid = "edge-origin-secret-with-at-least-32-bytes";
    assert_eq!(
        resolve_edge_origin_secret(Some(&format!("{valid} "))).unwrap_err(),
        ConfigError::InvalidEdgeOriginSecret
    );
    assert_eq!(
        resolve_edge_origin_secret(Some(valid)).unwrap().as_deref(),
        Some(valid.as_bytes())
    );
}

#[test]
fn production_cors_excludes_local_and_http_origins() {
    let origins = build_cors_origins(
        Some("http://insecure.example,https://app.toonstudio.example/"),
        true,
    );
    assert!(origins.contains("https://www.toonstudio.cloud"));
    assert!(origins.contains("https://toonstudio.cloud"));
    assert!(origins.contains("https://app.toonstudio.example"));
    assert!(!origins.contains("http://insecure.example"));
    assert!(!origins.contains("http://localhost:5173"));
}

#[test]
fn ipv6_and_authority_ports_validate_strictly() {
    assert_eq!(
        normalize_origin("http://[::1]:4001"),
        Some("http://[::1]:4001".into())
    );
    assert_eq!(
        normalize_origin("https://[::1]"),
        Some("https://[::1]".into())
    );
    assert_eq!(normalize_origin("http://[::1]:0"), None);
    assert_eq!(normalize_origin("http://[::1]:abc"), None);
    assert_eq!(normalize_origin("http://example.com:"), None);
    assert_eq!(normalize_origin("http://::1:4001"), None);
}

#[test]
fn fails_closed_on_insecure_or_malformed_database_url() {
    let err = ServerConfig::from_env_map(|k| match k {
        "DATABASE_URL" => Some(
            concat!(
                "postgres://app",
                ":superS3cret",
                "@ep-demo.neon.tech/neondb?sslmode=disable"
            )
            .into(),
        ),
        _ => None,
    })
    .unwrap_err();
    assert_eq!(err.code(), "INVALID_DATABASE_URL");
    assert!(!err.to_string().contains("superS3cret"));

    let ok = ServerConfig::from_env_map(|k| match k {
        "DATABASE_URL" => Some(
            concat!(
                "postgres://app",
                ":s3cret%40pw",
                "@toonstudio-db.db.onpod.local:5432/app?sslmode=no-verify",
            )
            .into(),
        ),
        "RUST_PG_READ_POOL_MAX" => Some("4".into()),
        _ => None,
    })
    .unwrap();
    let pg = ok.pg_read_settings.as_ref().unwrap();
    assert_eq!(pg.max_size, 4);
    assert!(!format!("{ok:?}").contains("s3cret"));
}

#[test]
fn parses_core_runtime_mode_pg17_domains_and_fail_closed_guards() {
    let dsn = "postgres://app:pw@127.0.0.1:5432/toonstudio?sslmode=disable";
    assert_eq!(CoreRuntimeMode::parse(None).unwrap(), CoreRuntimeMode::Mixed);
    assert_eq!(
        CoreRuntimeMode::parse(Some("rust-standalone")).unwrap(),
        CoreRuntimeMode::RustStandalone
    );
    assert_eq!(
        CoreRuntimeMode::parse(Some("rust-pg17-runtime")).unwrap(),
        CoreRuntimeMode::RustPg17Runtime
    );
    assert_eq!(
        CoreRuntimeMode::parse(Some("unknown")).unwrap_err().code(),
        "INVALID_CORE_RUNTIME_MODE"
    );

    assert!(ServerConfig::from_env_map(|k| match k {
        "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
        "DATABASE_URL" => Some(dsn.into()),
        _ => None,
    })
    .is_ok());
    assert_eq!(
        ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            _ => None,
        })
        .unwrap_err()
        .code(),
        "INVALID_DATABASE_URL"
    );
    assert_eq!(
        ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "DATABASE_URL" => Some(dsn.into()),
            "LEGACY_API_UPSTREAM_URL" => Some("http://127.0.0.1:3001".into()),
            _ => None,
        })
        .unwrap_err()
        .code(),
        "INVALID_LEGACY_UPSTREAM_URL"
    );
    assert_eq!(
        ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "DATABASE_URL" => Some(dsn.into()),
            "TOONSTUDIO_RUST_DB_PATH" => Some("/tmp/wal.db".into()),
            _ => None,
        })
        .unwrap_err()
        .code(),
        "INVALID_DATABASE_URL"
    );
    for r2_key in ["TOONSTUDIO_RUST_DB_R2_BUCKET", "TOONSTUDIO_RUST_DB_R2_PREFIX"] {
        assert_eq!(
            ServerConfig::from_env_map(|k| match k {
                "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
                "DATABASE_URL" => Some(dsn.into()),
                key if key == r2_key => Some("r2-val".into()),
                _ => None,
            })
            .unwrap_err()
            .code(),
            "INVALID_DATABASE_URL",
            "must reject {r2_key}"
        );
    }
    assert_eq!(
        ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "DATABASE_URL" => Some(dsn.into()),
            "RUST_PG_WRITE_DSN" => Some(dsn.into()),
            _ => None,
        })
        .unwrap_err()
        .code(),
        "INVALID_DATABASE_URL"
    );
    {
        let bad_domain = "business-inquiry,all,not-a-domain";
        assert_eq!(
            ServerConfig::from_env_map(|k| match k {
                "RUST_PG17_DOMAINS" => Some(bad_domain.into()),
                "DATABASE_URL" => Some(dsn.into()),
                _ => None,
            })
            .unwrap_err()
            .code(),
            "INVALID_PG17_DOMAIN",
            "must reject {bad_domain}"
        );
    }
    assert_eq!(
        ServerConfig::from_env_map(|k| {
            (k == "RUST_PG17_DOMAINS").then(|| "business-inquiry".into())
        })
        .unwrap_err()
        .code(),
        "INVALID_DATABASE_URL"
    );

    let mixed_canary = ServerConfig::from_env_map(|k| match k {
        "CORE_API_RUNTIME_MODE" => Some("mixed".into()),
        "RUST_PG17_DOMAINS" => Some("business-inquiry".into()),
        "DATABASE_URL" => Some(dsn.into()),
        "LEGACY_API_UPSTREAM_URL" => Some("http://127.0.0.1:3001".into()),
        "RUST_PG_RW_POOL_MAX" => Some("5".into()),
        _ => None,
    })
    .unwrap();
    assert_eq!(mixed_canary.runtime_mode, CoreRuntimeMode::Mixed);
    assert!(mixed_canary.is_pg17_domain_enabled("business-inquiry"));
    assert!(!mixed_canary.is_pg17_domain_enabled("commerce"));
    assert_eq!(mixed_canary.pg_rw_settings.as_ref().unwrap().max_size, 5);
    assert_eq!(mixed_canary.pg_read_settings.as_ref().unwrap().max_size, 2);
    assert!(mixed_canary.legacy_api_upstream_url.is_some());

    let pg17_all = ServerConfig::from_env_map(|k| match k {
        "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
        "DATABASE_URL" => Some(dsn.into()),
        "RUST_PG17_DOMAINS" => Some("all".into()),
        _ => None,
    })
    .unwrap();
    assert!(pg17_all.is_pg17_domain_enabled("business-inquiry"));
    assert!(pg17_all.is_pg17_domain_enabled("commerce"));
    assert!(pg17_all.is_pg17_domain_enabled("admin"));
    assert_eq!(
        pg17_all.effective_pg17_domains(),
        crate::pg_rw::PG17_DIRECT_READY_DOMAINS
    );

    let pg17_default = ServerConfig::from_env_map(|k| match k {
        "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
        "DATABASE_URL" => Some(dsn.into()),
        _ => None,
    })
    .unwrap();
    assert!(pg17_default.is_pg17_domain_enabled("business-inquiry"));
    assert!(pg17_default.is_pg17_domain_enabled("commerce"));
    assert!(pg17_default.is_pg17_domain_enabled("admin"));
    assert_eq!(pg17_default.pg_rw_settings.as_ref().unwrap().max_size, 6);
    assert_eq!(pg17_default.pg_read_settings.as_ref().unwrap().max_size, 2);
    assert_eq!(
        pg17_default.effective_pg17_domains(),
        crate::pg_rw::PG17_DIRECT_READY_DOMAINS
    );

    assert_eq!(parse_rw_pool_max(None).unwrap(), 6);
    assert_eq!(parse_rw_pool_max(Some("   ")).unwrap(), 6);
    assert_eq!(parse_rw_pool_max(Some("0")).unwrap(), 1);
    assert_eq!(parse_rw_pool_max(Some("8")).unwrap(), 8);
    assert_eq!(parse_rw_pool_max(Some("12")).unwrap(), 10);
    assert_eq!(parse_rw_pool_max(Some("32")).unwrap(), 10);
    assert!(parse_rw_pool_max(Some("bad")).is_err());

    let bad_rw_max = ServerConfig::from_env_map(|k| match k {
        "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
        "DATABASE_URL" => Some(dsn.into()),
        "RUST_PG_RW_POOL_MAX" => Some("not-a-num".into()),
        _ => None,
    })
    .unwrap_err();
    assert_eq!(bad_rw_max.code(), "INVALID_DATABASE_URL");
    assert!(bad_rw_max.to_string().contains("RUST_PG_RW_POOL_MAX"));
}

#[test]
fn demo_session_bypass_is_disabled_in_production_across_pg_and_storage() {
    use crate::aes_gcm::sign_session_jwt;
    use crate::crypto::unix_timestamp_ms;
    use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
    use crate::pg_read_queries::demo_session_profile_for_env;
    use crate::security_middleware::authenticate_session_with_pg;
    use crate::storage::{CoreStorage, InMemoryStorage};
    use crate::storage_types::UserRecord;
    use bytes::Bytes;

    for id in ["demo-google", "demo-kakao", "demo-naver"] {
        assert!(demo_session_profile_for_env(id, 1, false).is_some());
        assert!(demo_session_profile_for_env(id, 1, true).is_none());
    }

    let storage = InMemoryStorage::new();
    assert!(storage.is_session_allowed_for_env("demo-google", 1, false));
    assert!(!storage.is_session_allowed_for_env("demo-google", 1, true));

    let dev_cfg = ServerConfig::from_env_map(|_| None).unwrap();
    let prod_cfg = ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" => Some("production".into()),
        "AUTH_SESSION_SECRET" => Some("prod-demo-guard-secret-0123456789abcdef".into()),
        _ => None,
    })
    .unwrap();
    assert!(prod_cfg.is_production());

    let make_req = |secret: &str, now_ms: u64| {
        let token = sign_session_jwt("demo-google", 1, secret, now_ms);
        let (path, normalized_lower_path, raw_query, query) = parse_request_target("/api/me");
        HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api/me".into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![("x-user-id".into(), token)],
            body: Bytes::new(),
        }
    };
    let now_ms = unix_timestamp_ms();
    let dev_res = authenticate_session_with_pg(
        &make_req(&dev_cfg.auth_session_secret, now_ms),
        &dev_cfg,
        &storage,
        None,
        now_ms,
        true,
    )
    .unwrap();
    assert!(dev_res.session.is_some());

    let prod_unseeded = authenticate_session_with_pg(
        &make_req(&prod_cfg.auth_session_secret, now_ms),
        &prod_cfg,
        &storage,
        None,
        now_ms,
        true,
    )
    .unwrap();
    assert!(prod_unseeded.session.is_none());

    storage
        .create_user(UserRecord {
            id: "demo-google".into(),
            email: "demo.google@webdex.local".into(),
            name: Some("구글 데모".into()),
            image: None,
            avatar: "#7c5cfc".into(),
            role: "user".into(),
            password_hash: None,
            email_verified_at: None,
            status: "active".into(),
            session_version: 1,
            linked_providers: BTreeSet::new(),
            created_at: "2027-01-02T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .unwrap();
    assert!(storage.is_session_allowed_for_env("demo-google", 1, true));
    let prod_active = authenticate_session_with_pg(
        &make_req(&prod_cfg.auth_session_secret, now_ms),
        &prod_cfg,
        &storage,
        None,
        now_ms,
        true,
    )
    .unwrap();
    assert!(prod_active.session.is_some());

    assert!(storage
        .admin_set_user_status("demo-google", "suspended", "2027-01-02T00:01:00.000Z")
        .unwrap());
    assert!(!storage.is_session_allowed_for_env("demo-google", 1, true));
    let prod_suspended = authenticate_session_with_pg(
        &make_req(&prod_cfg.auth_session_secret, now_ms),
        &prod_cfg,
        &storage,
        None,
        now_ms,
        true,
    )
    .unwrap();
    assert!(prod_suspended.session.is_none());
}

#[test]
fn ephemeral_dev_session_secret_is_consistent_and_prod_fails_closed() {
    let dev_a = ServerConfig::from_env_map(|_| None).unwrap();
    let dev_b = ServerConfig::from_env_map(|_| None).unwrap();
    assert_eq!(dev_a.auth_session_secret, dev_b.auth_session_secret);
    assert!(dev_a.auth_session_secret.len() >= SESSION_SECRET_MIN_BYTES);
    let hex_part = dev_a
        .auth_session_secret
        .strip_prefix("dev-ephemeral-")
        .expect("dev fallback must use dev-ephemeral- prefix");
    assert_eq!(hex_part.len(), 64);
    assert!(hex_part
        .bytes()
        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
    assert!(is_ephemeral_dev_session_secret(&dev_a.auth_session_secret));
    assert!(!is_ephemeral_dev_session_secret(""));
    assert!(!is_ephemeral_dev_session_secret(
        "dev-ephemeral-0000000000000000000000000000000000000000000000000000000000000000"
    ));

    let explicit_dev = ServerConfig::from_env_map(|k| match k {
        "AUTH_SESSION_SECRET" => Some("explicit-dev-session-secret-0123456789".into()),
        _ => None,
    })
    .unwrap();
    assert_eq!(
        explicit_dev.auth_session_secret,
        "explicit-dev-session-secret-0123456789"
    );
    assert!(!is_ephemeral_dev_session_secret(
        &explicit_dev.auth_session_secret
    ));

    let prod_missing = ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" => Some("production".into()),
        _ => None,
    })
    .unwrap_err();
    assert_eq!(prod_missing.code(), "INVALID_AUTH_SESSION_SECRET");

    let prod_short = ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" => Some("production".into()),
        "AUTH_SESSION_SECRET" => Some("too-short-secret".into()),
        _ => None,
    })
    .unwrap_err();
    assert_eq!(prod_short.code(), "INVALID_AUTH_SESSION_SECRET");

    let prod_padded = ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" => Some("production".into()),
        "AUTH_SESSION_SECRET" => Some(" valid-length-but-padded-secret-0123456789".into()),
        _ => None,
    })
    .unwrap_err();
    assert_eq!(prod_padded.code(), "INVALID_AUTH_SESSION_SECRET");

    let prod_valid = ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" => Some("production".into()),
        "AUTH_SESSION_SECRET" => Some("prod-valid-session-secret-0123456789abcdef".into()),
        _ => None,
    })
    .unwrap();
    assert!(!is_ephemeral_dev_session_secret(
        &prod_valid.auth_session_secret
    ));
}

