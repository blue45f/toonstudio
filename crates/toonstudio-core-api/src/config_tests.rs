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

    assert_eq!(
        ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "DATABASE_URL" => Some(dsn.into()),
            _ => None,
        })
        .unwrap_err()
        .code(),
        "INVALID_CORE_RUNTIME_MODE"
    );
    assert_eq!(
        ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
            _ => None,
        })
        .unwrap_err()
        .code(),
        "INVALID_DATABASE_URL"
    );
    assert_eq!(
        ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("rust-pg17-runtime".into()),
            "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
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
            "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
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
                "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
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
            "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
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
        "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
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
        "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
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
        "TOONSTUDIO_ALLOW_PARTIAL_PG17_RUNTIME" => Some("1".into()),
        "DATABASE_URL" => Some(dsn.into()),
        "RUST_PG_RW_POOL_MAX" => Some("not-a-num".into()),
        _ => None,
    })
    .unwrap_err();
    assert_eq!(bad_rw_max.code(), "INVALID_DATABASE_URL");
    assert!(bad_rw_max.to_string().contains("RUST_PG_RW_POOL_MAX"));
}
