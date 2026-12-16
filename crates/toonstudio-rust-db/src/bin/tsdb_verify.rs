#![forbid(unsafe_code)]
//! PostgreSQL <-> ToonDb 행 수·다이제스트·FK 동등성 검증 바이너리 (`tsdb-verify`).

use std::path::PathBuf;
use toonstudio_rust_db::parity_verifier::verify_pg_parity;
use toonstudio_rust_db::pg_tls_client::{
    connect_pg_client, parse_cert_sha256_pin, redact_pg_dsn_secret, PgConnectOptions,
};
use toonstudio_rust_db::{ToonDb, ToonDbConfig};

struct VerifyArgs {
    pg_dsn: String,
    db_path: PathBuf,
    extra_ca: Vec<String>,
    cert_sha256: Option<String>,
}

fn parse_args() -> Result<VerifyArgs, String> {
    let mut pg_dsn = std::env::var("DATABASE_URL").unwrap_or_default();
    let mut db_path = std::env::var("TOONDB_PATH").unwrap_or_else(|_| "toonstudio.db".into());
    let mut extra_ca = Vec::new();
    let mut cert_sha256 = std::env::var("RUST_PG_TLS_CERT_SHA256").ok();

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--pg-dsn" => pg_dsn = args.next().ok_or("--pg-dsn 값 필요")?,
            "--db-path" => db_path = args.next().ok_or("--db-path 값 필요")?,
            "--extra-ca" => extra_ca.push(args.next().ok_or("--extra-ca 값 필요")?),
            "--cert-sha256" => cert_sha256 = Some(args.next().ok_or("--cert-sha256 값 필요")?),
            other => return Err(format!("알 수 없는 옵션: {other}")),
        }
    }
    if pg_dsn.trim().is_empty() {
        return Err("--pg-dsn 또는 DATABASE_URL 환경변수가 필요합니다".into());
    }
    Ok(VerifyArgs {
        pg_dsn,
        db_path: PathBuf::from(db_path),
        extra_ca,
        cert_sha256,
    })
}

fn main() {
    let cfg = match parse_args() {
        Ok(c) => c,
        Err(msg) => {
            eprintln!("tsdb-verify 설정 오류: {msg}");
            std::process::exit(2);
        }
    };
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("tokio runtime 초기화 실패");
    let code = rt.block_on(async move {
        let pin = match parse_cert_sha256_pin(cfg.cert_sha256.as_deref()) {
            Ok(p) => p,
            Err(e) => {
                eprintln!("TLS 핀 오류: {e}");
                return 2;
            }
        };
        let opts = PgConnectOptions {
            dsn: cfg.pg_dsn.clone(),
            extra_ca_paths: cfg.extra_ca,
            cert_sha256_pin: pin,
        };
        let client = match connect_pg_client(&opts).await {
            Ok(c) => c,
            Err(e) => {
                eprintln!(
                    "PG 연결 실패: {}",
                    redact_pg_dsn_secret(&e.to_string(), &cfg.pg_dsn)
                );
                return 1;
            }
        };
        let mut db = match ToonDb::open_with_config(
            &cfg.db_path,
            ToonDbConfig {
                bootstrap_core_schema: false,
                ..ToonDbConfig::default()
            },
        ) {
            Ok(d) => d,
            Err(e) => {
                eprintln!("ToonDb 열기 실패: {e}");
                return 1;
            }
        };
        let report = match verify_pg_parity(&client, &mut db).await {
            Ok(r) => r,
            Err(e) => {
                eprintln!(
                    "검증 실패: {}",
                    redact_pg_dsn_secret(&e.to_string(), &cfg.pg_dsn)
                );
                return 1;
            }
        };
        println!(
            "{}",
            serde_json::to_string_pretty(&report).unwrap_or_default()
        );
        if report.all_matched {
            0
        } else {
            1
        }
    });
    std::process::exit(code);
}
