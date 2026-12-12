//! ToonStudio 64-bit Native 통합 실시간 데이터 플레인 실행 데몬 (`studio-realtime-data-plane-daemon`).

#![deny(unsafe_code)]

use std::env;
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;
use studio_realtime_data_plane::{handle_data_plane_connection, RealtimeDataPlaneState};

fn env_non_empty(key: &str) -> Option<String> {
    env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn main() {
    let bind_addr =
        env_non_empty("STUDIO_DATA_PLANE_RS_BIND").unwrap_or_else(|| "127.0.0.1:8095".to_string());
    let Some(auth_token) = env_non_empty("STUDIO_DATA_PLANE_RS_TOKEN")
        .or_else(|| env_non_empty("STUDIO_AI_RS_GATEWAY_TOKEN"))
    else {
        eprintln!(
            "[studio-realtime-data-plane-daemon] STUDIO_DATA_PLANE_RS_TOKEN이 설정되지 않아 fail-closed로 종료합니다."
        );
        std::process::exit(1);
    };
    let sq8_dim = env_non_empty("STUDIO_SQ8_EMBEDDING_DIM")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(1024);

    let state = match RealtimeDataPlaneState::new(auth_token, sq8_dim) {
        Ok(s) => Arc::new(s),
        Err(err) => {
            eprintln!("[studio-realtime-data-plane-daemon] 초기화 실패: {err}");
            std::process::exit(1);
        }
    };

    let listener = match TcpListener::bind(&bind_addr) {
        Ok(l) => l,
        Err(err) => {
            eprintln!("[studio-realtime-data-plane-daemon] 바인딩 실패({bind_addr}): {err}");
            std::process::exit(1);
        }
    };

    eprintln!(
        "[studio-realtime-data-plane-daemon] 64-bit native Rust data plane listening on {} (arch={}, bits={})",
        bind_addr,
        env::consts::ARCH,
        usize::BITS
    );

    for incoming in listener.incoming() {
        let Ok(stream) = incoming else {
            continue;
        };
        let shared = Arc::clone(&state);
        thread::spawn(move || {
            handle_data_plane_connection(stream, &shared);
        });
    }
}
