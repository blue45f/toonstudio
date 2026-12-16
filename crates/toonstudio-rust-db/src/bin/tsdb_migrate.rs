#![forbid(unsafe_code)]
//! PostgreSQL -> ToonDb 온라인 스트리밍 이관 바이너리 (`tsdb-migrate`).

use serde_json::json;
use std::path::PathBuf;
use toonstudio_rust_db::parity_verifier::verify_pg_parity;
use toonstudio_rust_db::pg_table_stream::migrate_pg_to_toondb;
use toonstudio_rust_db::pg_tls_client::{
    connect_pg_client, parse_cert_sha256_pin, redact_pg_dsn_secret, PgConnectOptions,
};
use toonstudio_rust_db::{ToonDb, ToonDbConfig};

struct CliArgs {
    pg_dsn: String,
    db_path: PathBuf,
    batch_rows: usize,
    extra_ca: Vec<String>,
    cert_sha256: Option<String>,
    skip_verify: bool,
}

fn parse_args() -> Result<CliArgs, String> {
    let mut pg_dsn = std::env::var("DATABASE_URL").unwrap_or_default();
    let mut db_path = std::env::var("TOONDB_PATH").unwrap_or_else(|_| "toonstudio.db".into());
    let mut batch_rows: usize = 500;
    let mut extra_ca = Vec::new();
    let mut cert_sha256 = std::env::var("RUST_PG_TLS_CERT_SHA256").ok();
    let mut skip_verify = false;

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--pg-dsn" => pg_dsn = args.next().ok_or("--pg-dsn 값 필요")?,
            "--db-path" => db_path = args.next().ok_or("--db-path 값 필요")?,
            "--batch-rows" => {
                let raw = args.next().ok_or("--batch-rows 값 필요")?;
                batch_rows = raw
                    .parse::<usize>()
                    .map_err(|_| "--batch-rows 정수 파싱 실패")?;
            }
            "--extra-ca" => extra_ca.push(args.next().ok_or("--extra-ca 값 필요")?),
            "--cert-sha256" => cert_sha256 = Some(args.next().ok_or("--cert-sha256 값 필요")?),
            "--skip-verify" => skip_verify = true,
            other => return Err(format!("알 수 없는 옵션: {other}")),
        }
    }
    if pg_dsn.trim().is_empty() {
        return Err("--pg-dsn 또는 DATABASE_URL 환경변수가 필요합니다".into());
    }
    Ok(CliArgs {
        pg_dsn,
        db_path: PathBuf::from(db_path),
        batch_rows: batch_rows.max(1),
        extra_ca,
        cert_sha256,
        skip_verify,
    })
}

fn main() {
    let cfg = match parse_args() {
        Ok(c) => c,
        Err(msg) => {
            eprintln!("tsdb-migrate 설정 오류: {msg}");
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
        let report = match migrate_pg_to_toondb(&client, &mut db, cfg.batch_rows).await {
            Ok(r) => r,
            Err(e) => {
                eprintln!(
                    "이관 실패: {}",
                    redact_pg_dsn_secret(&e.to_string(), &cfg.pg_dsn)
                );
                return 1;
            }
        };
        let parity = if cfg.skip_verify {
            None
        } else {
            match verify_pg_parity(&client, &mut db).await {
                Ok(p) => Some(p),
                Err(e) => {
                    eprintln!(
                        "패리티 검증 실패: {}",
                        redact_pg_dsn_secret(&e.to_string(), &cfg.pg_dsn)
                    );
                    return 1;
                }
            }
        };
        let passed = parity.as_ref().is_none_or(|p| p.all_matched);
        println!(
            "{}",
            json!({
                "ok": passed,
                "tablesMigrated": report.tables.len(),
                "totalRows": report.total_rows,
                "checkpointSeq": report.checkpoint_seq,
                "parity": parity,
            })
        );
        if passed {
            0
        } else {
            1
        }
    });
    std::process::exit(code);
}
