//! `toonstudio-core-api-server` 실행 바이너리 진입점.

#![forbid(unsafe_code)]

use serde_json::json;
use std::io::Read;
use std::net::TcpListener;
use std::sync::Arc;
use toonstudio_core_api::config::{CoreRuntimeMode, ServerConfig};
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::{CoreStorage, InMemoryStorage};
use toonstudio_core_api::CoreApiApp;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("db-ops") {
        std::process::exit(toonstudio_core_api::db_ops::run_cli(&args[2..]));
    }

    let config = match ServerConfig::from_env() {
        Ok(cfg) => cfg,
        Err(err) => {
            let payload = json!({
                "level": "error",
                "event": "config_validation_failed",
                "code": err.code(),
                "message": err.to_string(),
            });
            eprintln!("{payload}");
            std::process::exit(1);
        }
    };

    let bind_addr = format!("{}:{}", config.host, config.port);
    let edge_auth = config.edge_origin_auth_status();
    let env_name = config.node_env.clone();
    let role = config.runtime_role.as_str();
    let runtime_mode = config.runtime_mode;
    let pg17_domains: Vec<String> = config
        .effective_pg17_domains()
        .into_iter()
        .map(str::to_string)
        .collect();
    let workers = config.worker_threads;

    let (storage, db_label): (Arc<dyn CoreStorage>, String) =
        if runtime_mode == CoreRuntimeMode::RustPg17Runtime {
            (Arc::new(InMemoryStorage::new()), "pg17-direct".to_string())
        } else {
            let rust_db = match RustDbStorage::open_from_env() {
                Ok(db) => db,
                Err(err) => {
                    eprintln!(
                        "{}",
                        json!({
                            "level": "error",
                            "event": "rust_db_open_failed",
                            "message": err.to_string(),
                        })
                    );
                    std::process::exit(1);
                }
            };
            let label = rust_db.backend_label().to_string();
            (Arc::new(rust_db), label)
        };
    let app = match CoreApiApp::try_with_storage(config, storage, db_label) {
        Ok(app) => app,
        Err(err) => {
            eprintln!(
                "{}",
                json!({
                    "level": "error",
                    "event": "pg_read_pool_init_failed",
                    "message": err,
                })
            );
            std::process::exit(1);
        }
    };
    let listener = match TcpListener::bind(&bind_addr) {
        Ok(l) => l,
        Err(err) => {
            eprintln!(
                "{}",
                json!({
                    "level": "error",
                    "event": "bind_failed",
                    "addr": bind_addr,
                    "message": err.to_string(),
                })
            );
            std::process::exit(1);
        }
    };
    let local_addr = listener
        .local_addr()
        .map(|a| a.to_string())
        .unwrap_or(bind_addr);
    println!(
        "{}",
        json!({
            "level": "info",
            "event": "toonstudio_core_api_listening",
            "addr": local_addr,
            "nodeEnv": env_name,
            "runtimeRole": role,
            "runtimeMode": runtime_mode.as_str(),
            "pg17Domains": pg17_domains,
            "edgeOriginAuth": edge_auth,
            "rustDbBackend": app.state().rust_db_backend,
            "workerThreads": workers,
        })
    );

    let _metrics = toonstudio_core_api::http_metrics::start();
    let shutdown_on_stdin_eof =
        std::env::var("CORE_API_SHUTDOWN_ON_STDIN_EOF").as_deref() == Ok("1");
    if shutdown_on_stdin_eof {
        let server_handle = match toonstudio_core_api::http_server::start_with_listener(
            listener,
            Arc::clone(app.state()),
        ) {
            Ok(handle) => handle,
            Err(err) => {
                eprintln!(
                    "{}",
                    json!({
                        "level": "error",
                        "event": "server_exit_error",
                        "message": err.to_string(),
                    })
                );
                std::process::exit(1);
            }
        };
        let mut buf = [0u8; 1];
        let mut stdin = std::io::stdin();
        loop {
            match stdin.read(&mut buf) {
                Ok(0) => break,
                Ok(_) => continue,
                Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        server_handle.shutdown();
        println!(
            "{}",
            json!({
                "level": "info",
                "event": "toonstudio_core_api_shutdown_complete",
            })
        );
        return;
    }

    if let Err(err) = app.serve_listener(listener) {
        eprintln!(
            "{}",
            json!({
                "level": "error",
                "event": "server_exit_error",
                "message": err.to_string(),
            })
        );
        std::process::exit(1);
    }
}
