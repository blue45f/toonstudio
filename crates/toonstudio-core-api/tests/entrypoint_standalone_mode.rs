#![forbid(unsafe_code)]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn entrypoint_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../deploy/core-api/entrypoint.sh")
        .canonicalize()
        .expect("resolve deploy/core-api/entrypoint.sh")
}

fn scratch_dir(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "toonstudio_entrypoint_{tag}_{}_{nanos}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("create test dir");
    dir
}

fn write_executable_stub(path: &Path, script: &str) {
    fs::write(path, script).expect("write stub");
    let mut perms = fs::metadata(path).expect("stub metadata").permissions();
    perms.set_mode(0o755);
    fs::set_permissions(path, perms).expect("chmod stub");
}

#[test]
fn rust_standalone_mode_execs_rust_binary_without_node_and_clears_legacy_upstream() {
    let dir = scratch_dir("standalone_ok");
    let stub_bin_dir = dir.join("bin");
    fs::create_dir_all(&stub_bin_dir).expect("create bin dir");

    let rust_marker = dir.join("rust-invoked.env");
    let node_marker = dir.join("node-invoked.marker");
    let db_path = dir.join("nested/data/core.db");

    let rust_stub = stub_bin_dir.join("toonstudio-core-api-server");
    write_executable_stub(
        &rust_stub,
        &format!(
            "#!/bin/sh\nprintf 'UPSTREAM=%s\\nPORT=%s\\nHOST=%s\\nDB=%s\\n' \"${{LEGACY_API_UPSTREAM_URL:-}}\" \"${{PORT:-}}\" \"${{CORE_API_HOST:-}}\" \"${{TOONSTUDIO_RUST_DB_PATH:-}}\" > \"{}\"\nexit 0\n",
            rust_marker.display()
        ),
    );

    let node_stub = stub_bin_dir.join("node");
    write_executable_stub(
        &node_stub,
        &format!(
            "#!/bin/sh\necho 'node-must-not-run' > \"{}\"\nexit 99\n",
            node_marker.display()
        ),
    );

    let sys_path = std::env::var("PATH").unwrap_or_default();
    let merged_path = format!("{}:{sys_path}", stub_bin_dir.display());

    let output = Command::new("bash")
        .arg(entrypoint_path())
        .env("PATH", merged_path)
        .env("APP_ROOT", dir.join("nonexistent-app-root"))
        .env("CORE_API_RUNTIME_MODE", "rust-standalone")
        .env("CORE_API_BIN", &rust_stub)
        .env("LEGACY_API_UPSTREAM_URL", "http://127.0.0.1:9999")
        .env("TOONSTUDIO_RUST_DB_PATH", &db_path)
        .env("PORT", "4123")
        .env_remove("DATABASE_URL")
        .output()
        .expect("run entrypoint.sh");

    assert!(
        output.status.success(),
        "entrypoint failed: stderr={}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(rust_marker.exists(), "Rust stub binary must be invoked");
    assert!(!node_marker.exists(), "node must NOT be invoked");
    assert!(
        db_path.parent().expect("db parent").is_dir(),
        "TOONSTUDIO_RUST_DB_PATH parent directory must be created"
    );

    let recorded = fs::read_to_string(&rust_marker).expect("read rust marker");
    assert!(
        recorded.contains("UPSTREAM=\n"),
        "LEGACY_API_UPSTREAM_URL must be cleared, got:\n{recorded}"
    );
    assert!(recorded.contains("PORT=4123\n"));
    assert!(recorded.contains("HOST=0.0.0.0\n"));

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn invalid_runtime_mode_fails_closed_with_nonzero_exit() {
    let dir = scratch_dir("invalid_mode");
    let rust_stub = dir.join("toonstudio-core-api-server");
    let rust_marker = dir.join("rust-invoked.marker");
    write_executable_stub(
        &rust_stub,
        &format!("#!/bin/sh\ntouch \"{}\"\n", rust_marker.display()),
    );

    let output = Command::new("bash")
        .arg(entrypoint_path())
        .env("CORE_API_RUNTIME_MODE", "bogus")
        .env("CORE_API_BIN", &rust_stub)
        .env_remove("DATABASE_URL")
        .env_remove("TOONSTUDIO_RUST_DB_PATH")
        .output()
        .expect("run entrypoint.sh with invalid mode");

    assert!(
        !output.status.success(),
        "invalid CORE_API_RUNTIME_MODE must fail closed"
    );
    assert!(
        !rust_marker.exists(),
        "Rust binary must not execute on invalid runtime mode"
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains("CORE_API_RUNTIME_MODE"),
        "stderr must mention CORE_API_RUNTIME_MODE, got: {stderr}"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn rust_standalone_enforces_split_brain_guard_against_database_url() {
    let dir = scratch_dir("split_brain");
    let rust_stub = dir.join("toonstudio-core-api-server");
    write_executable_stub(&rust_stub, "#!/bin/sh\nexit 0\n");

    let output = Command::new("bash")
        .arg(entrypoint_path())
        .env("CORE_API_RUNTIME_MODE", "rust-standalone")
        .env("CORE_API_BIN", &rust_stub)
        .env("DATABASE_URL", "postgres://user:pass@127.0.0.1:5432/db")
        .env("TOONSTUDIO_RUST_DB_PATH", dir.join("core.db"))
        .output()
        .expect("run entrypoint.sh with split-brain env");

    assert!(
        !output.status.success(),
        "split-brain env must fail closed in rust-standalone mode"
    );
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains("split-brain"),
        "stderr must mention split-brain guard, got: {stderr}"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn rust_standalone_sigterm_delivers_stdin_eof_and_waits_for_clean_exit() {
    let dir = scratch_dir("sigterm_eof");
    let ready_marker = dir.join("rust-ready.marker");
    let shutdown_marker = dir.join("rust-shutdown.marker");
    let rust_stub = dir.join("toonstudio-core-api-server");
    write_executable_stub(
        &rust_stub,
        &format!(
            "#!/bin/sh\nif [ \"${{CORE_API_SHUTDOWN_ON_STDIN_EOF:-}}\" != \"1\" ]; then\n  echo 'missing CORE_API_SHUTDOWN_ON_STDIN_EOF=1' >&2\n  exit 2\nfi\necho ready > \"{}\"\ncat >/dev/null\necho shutdown_complete > \"{}\"\nexit 0\n",
            ready_marker.display(),
            shutdown_marker.display(),
        ),
    );

    let child = Command::new("bash")
        .arg(entrypoint_path())
        .env("CORE_API_RUNTIME_MODE", "rust-standalone")
        .env("CORE_API_BIN", &rust_stub)
        .env_remove("DATABASE_URL")
        .env_remove("TOONSTUDIO_RUST_DB_PATH")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn entrypoint.sh");

    let deadline = Instant::now() + Duration::from_secs(5);
    while !ready_marker.exists() && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(20));
    }
    assert!(
        ready_marker.exists(),
        "stub Rust binary did not become ready before timeout"
    );

    let kill_status = Command::new("kill")
        .args(["-TERM", &child.id().to_string()])
        .status()
        .expect("send SIGTERM to entrypoint.sh");
    assert!(kill_status.success(), "kill -TERM must succeed");

    let output = child.wait_with_output().expect("wait for entrypoint.sh");
    assert!(
        output.status.success(),
        "entrypoint.sh must exit 0 after graceful Rust drain, status={:?}, stderr={}",
        output.status,
        String::from_utf8_lossy(&output.stderr)
    );
    let recorded = fs::read_to_string(&shutdown_marker).expect("read shutdown marker");
    assert_eq!(recorded.trim(), "shutdown_complete");

    let _ = fs::remove_dir_all(&dir);
}
