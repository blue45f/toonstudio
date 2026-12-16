//! Exercise the real replay CLI with disposable HTTP peers. Smoke is never
//! permission to remove the proxy: full mode requires fresh PG17 fixtures.
#![forbid(unsafe_code)]
mod common;

use common::{base_config, spawn_server};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener};
use std::process::{Command, Stdio};

fn replay(left: SocketAddr, right: SocketAddr) -> (i32, Value) {
    let mut child = Command::new("node")
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .args([
            "../../scripts/replay-api-contract-diff.mjs",
            "--smoke",
            "--nest",
            &format!("http://{left}"),
            "--rust",
            &format!("http://{right}"),
            "--cases",
            "-",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let cases = json!([{"module":"health","method":"GET","route":"/api/health/live","path":"/api/health/live","expectedStatus":200}]);
    serde_json::to_writer(child.stdin.take().unwrap(), &cases).unwrap();
    let out = child.wait_with_output().unwrap();
    let report = serde_json::from_slice(&out.stdout)
        .unwrap_or_else(|_| panic!("{}", String::from_utf8_lossy(&out.stderr)));
    (out.status.code().unwrap(), report)
}

#[test]
fn matching_contract_smoke_does_not_authorize_cutover() {
    let (_a, left) = spawn_server(base_config());
    let (_b, right) = spawn_server(base_config());
    let (exit, report) = replay(left.addr(), right.addr());
    assert_eq!(exit, 0);
    assert_eq!(
        report,
        json!({"scope":"smoke","cases":1,"diffs":0,"cutoverReady":false})
    );
}

#[test]
fn added_field_breaks_contract_even_with_http_200() {
    let peer = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = peer.local_addr().unwrap();
    let (_app, right) = spawn_server(base_config());
    let task = std::thread::spawn(move || {
        let (mut stream, _) = peer.accept().unwrap();
        let mut buf = [0; 2048];
        assert!(stream.read(&mut buf).unwrap() > 0);
        let body = r#"{"status":"ok","extra":true}"#;
        write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store, max-age=0\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body).unwrap();
    });
    let (exit, report) = replay(addr, right.addr());
    assert_eq!(exit, 1);
    assert_eq!(report["diffs"], 1);
    task.join().unwrap();
}

#[test]
fn every_unmigrated_nest_controller_keeps_its_fallback() {
    use toonstudio_core_api::routes::{
        health::REMAINING_NEST_MODULES, strangler_proxy::identify_remaining_module,
    };
    let out = Command::new("node")
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .args(["../../scripts/replay-api-contract-diff.mjs", "--inventory"])
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let inventory: Vec<Value> = serde_json::from_slice(&out.stdout).unwrap();
    for (domain, _) in REMAINING_NEST_MODULES {
        let routes: Vec<_> = inventory
            .iter()
            .filter(|row| row["module"] == domain)
            .collect();
        assert!(!routes.is_empty(), "untracked module {domain}");
        for row in routes {
            let path = row["route"].as_str().unwrap().to_lowercase();
            assert_eq!(identify_remaining_module(&path), Some(domain), "{path}");
        }
    }
}
