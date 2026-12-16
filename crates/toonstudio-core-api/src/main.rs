//! `toonstudio-core-api-server` 실행 바이너리 진입점.

#![forbid(unsafe_code)]

use serde_json::json;
use std::net::TcpListener;
use std::sync::Arc;
use toonstudio_core_api::config::ServerConfig;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::CoreApiApp;

fn main() {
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
    let edge_auth = config.edge_origin_auth_status();
    let env_name = config.node_env.clone();
    let role = config.runtime_role.as_str();
    let workers = config.worker_threads;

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
    let db_label = rust_db.backend_label().to_string();
    let app = match CoreApiApp::try_with_storage(config, Arc::new(rust_db), db_label) {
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
    println!(
        "{}",
        json!({
            "level": "info",
            "event": "toonstudio_core_api_listening",
            "addr": local_addr,
            "nodeEnv": env_name,
            "runtimeRole": role,
            "edgeOriginAuth": edge_auth,
            "rustDbBackend": app.state().rust_db_backend,
            "workerThreads": workers,
        })
    );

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
