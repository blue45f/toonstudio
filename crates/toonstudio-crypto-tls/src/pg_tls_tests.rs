use super::*;
use super::config::{ring_crypto_provider, PinnedServerCertVerifier};
use crate::crypto::sha256;
use rustls::client::danger::ServerCertVerifier;
use rustls_pki_types::{CertificateDer, ServerName, UnixTime};
use std::sync::{Arc, Mutex};

    #[test]
    fn validates_schemes_duplicate_sslmode_and_neon_policies() {
        assert!(parse_pg_dsn("mysql://u:p@host/db", PgConnectionMode::Auto).is_err());
        assert!(parse_pg_dsn(
            "postgres://u:p@host/db?sslmode=require&sslmode=disable",
            PgConnectionMode::Auto,
        )
        .is_err());
        assert!(parse_pg_dsn(
            "postgres://u:p@ep-cool-123.neon.tech/neondb?sslmode=disable",
            PgConnectionMode::Auto,
        )
        .is_err());
        assert!(parse_pg_dsn(
            "postgres://u:p@ep-cool-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=no-verify",
            PgConnectionMode::Auto,
        )
        .is_err());
        for mode in ["prefer", "require", "verify-ca", "verify-full"] {
            let parsed = parse_pg_dsn(
                &format!("postgresql://u:p@ep-cool-pooler.neon.tech/neondb?sslmode={mode}"),
                PgConnectionMode::Auto,
            )
            .unwrap();
            assert_eq!(parsed.tls_mode, PgTlsMode::VerifyFull);
            assert!(parsed.is_neon);
            assert!(parsed.is_neon_pooler);
            assert!(parsed.uses_transaction_pooler);
        }
        let neon_direct = parse_pg_dsn(
            "postgres://u:p@ep-cool.neon.tech/neondb",
            PgConnectionMode::Direct,
        )
        .unwrap();
        assert_eq!(neon_direct.tls_mode, PgTlsMode::VerifyFull);
        assert!(!neon_direct.uses_transaction_pooler);
    }

    #[test]
    fn supports_onpod_no_verify_and_localhost_disable_and_percent_decoding() {
        let onpod = parse_pg_dsn(
            concat!(
                "postgres://appuser",
                ":sec%40ret",
                "@toonstudio-db.db.onpod.local:5432/toonstudio?sslmode=no-verify",
            ),
            PgConnectionMode::Auto,
        )
        .unwrap();
        assert_eq!(onpod.tls_mode, PgTlsMode::NoVerify);
        assert_eq!(onpod.password.as_deref(), Some("sec@ret"));
        assert!(!onpod.uses_transaction_pooler);
        assert!(build_tls_client_config(PgTlsMode::NoVerify, &[], None)
            .unwrap()
            .is_some());

        let local = parse_pg_dsn(
            "postgres://dev:pw@127.0.0.1:5432/dev",
            PgConnectionMode::Auto,
        )
        .unwrap();
        assert_eq!(local.tls_mode, PgTlsMode::Disable);
        assert!(build_tls_client_config(PgTlsMode::Disable, &[], None)
            .unwrap()
            .is_none());

        let dbg = format!("{onpod:?}");
        assert!(!dbg.contains("sec@ret"));
        assert!(dbg.contains("[REDACTED]"));
    }

    #[test]
    fn redacts_percent_encoded_credentials_and_verifies_pin_and_ca_errors() {
        let dsn = concat!(
            "postgres://admin",
            ":p%40ssword123",
            "@db.internal:5432/app"
        );
        let raw = format!("connect error for {dsn} using p@ssword123\nnewline");
        let sanitized = redact_pg_error_text(&raw, dsn);
        assert!(!sanitized.contains("p%40ssword123"));
        assert!(!sanitized.contains("p@ssword123"));
        assert!(!sanitized.contains("admin"));
        assert!(!sanitized.contains('\n'));
        assert!(sanitized.contains("[REDACTED]"));

        assert!(parse_cert_sha256_pin(Some("not-hex")).is_err());
        let cert = CertificateDer::from(b"dummy-cert-der-bytes".to_vec());
        let actual_hex = crate::crypto::hex_encode(&sha256(cert.as_ref()));
        let parsed_pin = parse_cert_sha256_pin(Some(&format!("sha256:{actual_hex}")))
            .unwrap()
            .unwrap();
        let wrong_pin = [0xff_u8; 32];
        let algs = ring_crypto_provider().signature_verification_algorithms;
        let server_name = ServerName::try_from("db.internal").unwrap();
        let verifier_ok = PinnedServerCertVerifier {
            inner: None,
            webpki_probe: None,
            observer: Some(Arc::new(Mutex::new(TlsPeerObservation::default()))),
            pin: Some(parsed_pin),
            algs,
        };
        assert!(verifier_ok
            .verify_server_cert(&cert, &[], &server_name, &[], UnixTime::now())
            .is_ok());
        assert_eq!(
            verifier_ok
                .observer
                .as_ref()
                .unwrap()
                .lock()
                .unwrap()
                .peer_fingerprint_sha256
                .as_deref(),
            Some(actual_hex.as_str())
        );
        let verifier_bad = PinnedServerCertVerifier {
            inner: None,
            webpki_probe: None,
            observer: None,
            pin: Some(wrong_pin),
            algs,
        };
        assert!(verifier_bad
            .verify_server_cert(&cert, &[], &server_name, &[], UnixTime::now())
            .is_err());

        assert!(!load_root_cert_store(&[]).unwrap().is_empty());
        assert!(load_root_cert_store(&["/nonexistent/pg-ca-missing.pem"]).is_err());
    }

    #[test]
    fn rejects_cert_sha256_pin_when_tls_disabled() {
        let err = build_tls_client_config(PgTlsMode::Disable, &[], Some([0x11; 32])).unwrap_err();
        assert!(err.contains("RUST_PG_TLS_CERT_SHA256"));
        assert!(err.contains("sslmode=disable"));
    }

    #[test]
    fn loads_pem_ca_bundle_and_rejects_empty_or_malformed_pem() {
        let baseline = load_root_cert_store(&[]).unwrap().len();
        let ca_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../deploy/trust/supabase-prod-ca-2021.crt");
        let ca_str = ca_path.to_string_lossy().to_string();
        let with_ca = load_root_cert_store(&[ca_str.as_str()]).unwrap();
        assert_eq!(with_ca.len(), baseline + 1);

        let pid = std::process::id();
        let empty_path = std::env::temp_dir().join(format!("toonstudio-pg-tls-empty-{pid}.pem"));
        let bad_path = std::env::temp_dir().join(format!("toonstudio-pg-tls-bad-{pid}.pem"));
        std::fs::write(&empty_path, b"not a pem certificate\n").unwrap();
        std::fs::write(
            &bad_path,
            b"-----BEGIN CERTIFICATE-----\n@@@invalid@@@\n-----END CERTIFICATE-----\n",
        )
        .unwrap();

        let empty_err = load_root_cert_store(&[empty_path.to_str().unwrap()]).unwrap_err();
        let bad_err = load_root_cert_store(&[bad_path.to_str().unwrap()]).unwrap_err();
        let _ = std::fs::remove_file(&empty_path);
        let _ = std::fs::remove_file(&bad_path);

        assert!(empty_err.contains("contains no PEM certificates"));
        assert!(bad_err.contains("failed to parse PEM certificate"));
    }
