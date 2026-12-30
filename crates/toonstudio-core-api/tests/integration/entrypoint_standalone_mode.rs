#![forbid(unsafe_code)]

use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::os::unix::fs::{symlink, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn entrypoint_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../deploy/core-api/entrypoint.sh")
        .canonicalize()
        .expect("resolve deploy/core-api/entrypoint.sh")
}

fn dockerfile_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../deploy/core-api/Dockerfile")
        .canonicalize()
        .expect("resolve deploy/core-api/Dockerfile")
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

#[derive(Debug)]
struct DockerStage {
    from_line: String,
    image_ref: String,
    alias: Option<String>,
    instructions: Vec<String>,
}

fn parse_dockerfile_instructions(source: &str) -> Vec<String> {
    let mut instructions = Vec::new();
    let mut current = String::new();
    let mut continuing = false;

    for raw_line in source.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let has_continuation = trimmed.ends_with('\\');
        let piece = if has_continuation {
            trimmed.trim_end_matches('\\').trim_end()
        } else {
            trimmed
        };
        if continuing {
            if !piece.is_empty() {
                if !current.is_empty() {
                    current.push(' ');
                }
                current.push_str(piece);
            }
        } else {
            current.clear();
            current.push_str(piece);
        }
        if has_continuation {
            continuing = true;
        } else {
            continuing = false;
            if !current.is_empty() {
                instructions.push(std::mem::take(&mut current));
            }
        }
    }
    if !current.is_empty() {
        instructions.push(current);
    }
    instructions
}

fn parse_dockerfile_stages(source: &str) -> Vec<DockerStage> {
    let mut stages: Vec<DockerStage> = Vec::new();
    for instruction in parse_dockerfile_instructions(source) {
        let tokens: Vec<&str> = instruction.split_whitespace().collect();
        let Some(keyword) = tokens.first() else {
            continue;
        };
        if keyword.eq_ignore_ascii_case("FROM") {
            let mut idx = 1;
            while idx < tokens.len() && tokens[idx].starts_with("--") {
                idx += 1;
            }
            let image_ref = tokens
                .get(idx)
                .copied()
                .expect("FROM directive must include image reference")
                .to_string();
            let alias = tokens
                .get(idx + 1)
                .filter(|tok| tok.eq_ignore_ascii_case("AS"))
                .and_then(|_| tokens.get(idx + 2))
                .map(|tok| (*tok).to_string());
            stages.push(DockerStage {
                from_line: instruction,
                image_ref,
                alias,
                instructions: Vec::new(),
            });
        } else if let Some(stage) = stages.last_mut() {
            stage.instructions.push(instruction);
        }
    }
    stages
}

fn is_sha256_pinned(image_ref: &str) -> bool {
    let Some((repo, digest)) = image_ref.split_once("@sha256:") else {
        return false;
    };
    !repo.is_empty()
        && digest.len() == 64
        && digest
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}

fn resolve_host_binary(name: &str) -> PathBuf {
    let mut candidates: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|raw| std::env::split_paths(&raw).collect())
        .unwrap_or_default();
    for fallback in ["/bin", "/usr/bin", "/usr/local/bin"] {
        candidates.push(PathBuf::from(fallback));
    }
    for dir in candidates {
        let path = dir.join(name);
        if let Ok(meta) = fs::metadata(&path) {
            if meta.is_file() && (meta.permissions().mode() & 0o111 != 0) {
                return path;
            }
        }
    }
    panic!("required host tool not found in PATH or standard bin dirs: {name}");
}

fn create_node_free_minimal_path(root: &Path) -> PathBuf {
    let minimal_bin = root.join("minimal-bin");
    fs::create_dir_all(&minimal_bin).expect("create minimal-bin dir");
    for tool in [
        "bash", "mktemp", "mkfifo", "dirname", "mkdir", "rm", "sleep", "kill",
    ] {
        let target = resolve_host_binary(tool);
        symlink(&target, minimal_bin.join(tool)).unwrap_or_else(|err| {
            panic!(
                "symlink {} -> {} failed: {err}",
                minimal_bin.join(tool).display(),
                target.display()
            )
        });
    }
    minimal_bin
}

struct ChildCleanup(Option<Child>);

impl ChildCleanup {
    fn new(child: Child) -> Self {
        Self(Some(child))
    }

    fn as_mut(&mut self) -> &mut Child {
        self.0.as_mut().expect("child still owned")
    }

    fn take(&mut self) -> Child {
        self.0.take().expect("child still owned")
    }
}

impl Drop for ChildCleanup {
    fn drop(&mut self) {
        if let Some(mut child) = self.0.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn probe_health_live(port: u16) -> Option<(u16, String)> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
    stream
        .write_all(b"GET /api/health/live HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
        .ok()?;
    let mut raw = String::new();
    stream.read_to_string(&mut raw).ok()?;
    let status_line = raw.lines().next()?;
    let status = status_line.split_whitespace().nth(1)?.parse::<u16>().ok()?;
    Some((status, raw))
}

#[test]
fn dockerfile_pins_every_from_directive_with_sha256_digest() {
    let source = fs::read_to_string(dockerfile_path()).expect("read deploy/core-api/Dockerfile");
    let stages = parse_dockerfile_stages(&source);
    assert!(
        stages.len() >= 3,
        "expected builder, rust-standalone-runtime, and runtime stages, found {}",
        stages.len()
    );
    for stage in &stages {
        assert!(
            is_sha256_pinned(&stage.image_ref),
            "FROM directive must pin image by @sha256:<64-hex>, got: {}",
            stage.from_line
        );
    }
    assert!(
        !source.contains("@toonstudio/core") && !source.contains("packages/core"),
        "Dockerfile must not reference removed core workspace"
    );
}

#[test]
fn dockerfile_defines_node_free_rust_standalone_runtime_before_final_runtime() {
    let source = fs::read_to_string(dockerfile_path()).expect("read deploy/core-api/Dockerfile");
    let stages = parse_dockerfile_stages(&source);

    let standalone_idx = stages
        .iter()
        .position(|s| s.alias.as_deref() == Some("rust-standalone-runtime"))
        .expect("deploy/core-api/Dockerfile must define AS rust-standalone-runtime");
    let runtime_idx = stages
        .iter()
        .position(|s| s.alias.as_deref() == Some("runtime"))
        .expect("deploy/core-api/Dockerfile must define AS runtime");

    assert_eq!(
        runtime_idx,
        stages.len() - 1,
        "AS runtime must remain the final stage for default docker build backward compatibility"
    );
    assert!(
        standalone_idx < runtime_idx,
        "AS rust-standalone-runtime (index {standalone_idx}) must appear BEFORE final AS runtime (index {runtime_idx})"
    );

    let standalone = &stages[standalone_idx];
    assert!(
        standalone
            .image_ref
            .starts_with("debian:bookworm-slim@sha256:"),
        "rust-standalone-runtime must use debian:bookworm-slim base, got: {}",
        standalone.image_ref
    );

    let env_joined = standalone
        .instructions
        .iter()
        .filter(|line| {
            line.split_whitespace()
                .next()
                .is_some_and(|kw| kw.eq_ignore_ascii_case("ENV"))
        })
        .cloned()
        .collect::<Vec<_>>()
        .join(" ");
    for required_env in [
        "NODE_ENV=production",
        "CORE_API_RUNTIME_MODE=rust-standalone",
        "CORE_API_SHUTDOWN_ON_STDIN_EOF=1",
        "MALLOC_ARENA_MAX=2",
        "SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt",
        "WEBDEX_CATALOG_FILE=/app/catalog-data/catalog.json.gz",
        "WEBDEX_EPISODES_FILE=/app/catalog-data/title-episodes.json",
        "PORT=3000",
        "CORE_API_HOST=0.0.0.0",
    ] {
        assert!(
            env_joined.contains(required_env),
            "rust-standalone-runtime ENV missing '{required_env}', got: {env_joined}"
        );
    }

    let user_line = standalone
        .instructions
        .iter()
        .rev()
        .find(|line| {
            line.split_whitespace()
                .next()
                .is_some_and(|kw| kw.eq_ignore_ascii_case("USER"))
        })
        .expect("rust-standalone-runtime must set non-root USER");
    let user_name = user_line
        .split_whitespace()
        .nth(1)
        .expect("USER directive must specify user");
    assert!(
        !user_name.eq_ignore_ascii_case("root") && user_name != "0" && !user_name.starts_with("0:"),
        "rust-standalone-runtime USER must be non-root, got: {user_line}"
    );

    let copy_lines: Vec<&String> = standalone
        .instructions
        .iter()
        .filter(|line| {
            line.split_whitespace()
                .next()
                .is_some_and(|kw| kw.eq_ignore_ascii_case("COPY"))
        })
        .collect();
    assert!(
        !copy_lines.is_empty(),
        "rust-standalone-runtime must copy required runtime artifacts"
    );
    for line in &copy_lines {
        for forbidden in [
            "apps/api/node_modules",
            "apps/api/dist",
            "apps/api/package.json",
            "apps/api/",
        ] {
            assert!(
                !line.contains(forbidden),
                "rust-standalone-runtime COPY must not include '{forbidden}', got: {line}"
            );
        }
    }
    let copy_joined = copy_lines
        .iter()
        .map(|s| s.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    for required_copy in [
        "/usr/local/bin/toonstudio-core-api-server",
        "/app/catalog-data",
        "deploy/trust",
        "deploy/core-api/entrypoint.sh",
        "RELEASE_SHA",
    ] {
        assert!(
            copy_joined.contains(required_copy),
            "rust-standalone-runtime COPY missing '{required_copy}', got:\n{copy_joined}"
        );
    }

    assert!(
        standalone.instructions.iter().any(|line| {
            line.trim() == r#"ENTRYPOINT ["/app/deploy/core-api/entrypoint.sh"]"#
        }),
        "rust-standalone-runtime must configure ENTRYPOINT [\"/app/deploy/core-api/entrypoint.sh\"]"
    );
}

#[test]
fn rust_standalone_boots_real_server_under_node_free_minimal_path_and_exits_cleanly_on_sigterm() {
    let dir = scratch_dir("node_free_real_server");
    let minimal_bin = create_node_free_minimal_path(&dir);
    let tmp_dir = dir.join("tmp");
    fs::create_dir_all(&tmp_dir).expect("create tmp dir");

    // Explicitly verify `command -v node` fails under the Node-free minimal PATH.
    let node_probe = Command::new(minimal_bin.join("bash"))
        .args(["-c", "command -v node"])
        .env_clear()
        .env("PATH", &minimal_bin)
        .output()
        .expect("probe node absence in minimal PATH");
    assert!(
        !node_probe.status.success(),
        "node must NOT exist in minimal PATH, stdout={}",
        String::from_utf8_lossy(&node_probe.stdout)
    );

    let app_root = dir.join("nonexistent-app-root");
    assert!(
        !app_root.join("apps/api/dist/apps/api/src/main.js").exists(),
        "NEST_ENTRY must not exist for standalone test"
    );
    let db_path = dir.join("data/core.db");

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
    let port = listener.local_addr().expect("ephemeral local addr").port();
    drop(listener);

    let child = Command::new(minimal_bin.join("bash"))
        .arg(entrypoint_path())
        .env_clear()
        .env("PATH", &minimal_bin)
        .env("TMPDIR", &tmp_dir)
        .env("APP_ROOT", &app_root)
        .env("CORE_API_RUNTIME_MODE", "rust-standalone")
        .env(
            "CORE_API_BIN",
            env!("CARGO_BIN_EXE_toonstudio-core-api-server"),
        )
        .env("CORE_API_HOST", "127.0.0.1")
        .env("PORT", port.to_string())
        .env("TOONSTUDIO_RUST_DB_PATH", &db_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn entrypoint.sh in rust-standalone mode");
    let mut guard = ChildCleanup::new(child);

    let boot_deadline = Instant::now() + Duration::from_secs(10);
    let mut health_response: Option<(u16, String)> = None;
    while Instant::now() < boot_deadline {
        if let Some(status) = guard.as_mut().try_wait().expect("poll entrypoint child") {
            let output = guard.take().wait_with_output().expect("collect early exit");
            panic!(
                "entrypoint.sh exited before serving /api/health/live: status={status:?}\nstdout={}\nstderr={}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
        }
        if let Some(resp) = probe_health_live(port) {
            health_response = Some(resp);
            break;
        }
        thread::sleep(Duration::from_millis(50));
    }

    let (status_code, body) = health_response.unwrap_or_else(|| {
        let _ = guard.as_mut().kill();
        let output = guard
            .take()
            .wait_with_output()
            .expect("collect timeout output");
        panic!(
            "timed out waiting for /api/health/live on 127.0.0.1:{port}\nstdout={}\nstderr={}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    });
    assert_eq!(
        status_code, 200,
        "expected HTTP 200 from /api/health/live, got {status_code}:\n{body}"
    );
    assert!(
        body.contains("\"status\":\"ok\""),
        "expected ok JSON body from /api/health/live, got:\n{body}"
    );
    assert!(
        db_path.parent().expect("db parent").is_dir(),
        "TOONSTUDIO_RUST_DB_PATH parent directory must be created under minimal PATH"
    );

    let child_pid = guard.as_mut().id();
    let kill_status = Command::new(minimal_bin.join("kill"))
        .args(["-TERM", &child_pid.to_string()])
        .env_clear()
        .env("PATH", &minimal_bin)
        .status()
        .expect("send SIGTERM to entrypoint.sh");
    assert!(kill_status.success(), "kill -TERM must succeed");

    let stop_deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < stop_deadline {
        if guard.as_mut().try_wait().expect("poll shutdown").is_some() {
            break;
        }
        thread::sleep(Duration::from_millis(25));
    }
    if guard
        .as_mut()
        .try_wait()
        .expect("final shutdown poll")
        .is_none()
    {
        let _ = guard.as_mut().kill();
        let output = guard
            .take()
            .wait_with_output()
            .expect("collect hung output");
        panic!(
            "entrypoint.sh did not exit within 10s after SIGTERM\nstdout={}\nstderr={}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }

    let output = guard
        .take()
        .wait_with_output()
        .expect("wait for entrypoint.sh");
    assert_eq!(
        output.status.code(),
        Some(0),
        "entrypoint.sh must exit with code 0 on SIGTERM, status={:?}\nstdout={}\nstderr={}",
        output.status,
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        stdout.contains("toonstudio_core_api_shutdown_complete"),
        "expected graceful shutdown log from Rust server, got stdout:\n{stdout}"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn rust_pg17_runtime_mode_enforces_database_url_forbids_wal_and_clears_upstream() {
    let dir = scratch_dir("pg17_mode");
    let marker = dir.join("rust-pg17.env");
    let rust_stub = dir.join("toonstudio-core-api-server");
    write_executable_stub(
        &rust_stub,
        &format!(
            "#!/bin/sh\nprintf 'UPSTREAM=%s\\nMODE=%s\\n' \"${{LEGACY_API_UPSTREAM_URL:-}}\" \"${{CORE_API_RUNTIME_MODE:-}}\" > \"{}\"\nexit 0\n",
            marker.display()
        ),
    );
    let dsn = "postgres://app:pw@127.0.0.1:5432/app?sslmode=disable";
    let run = |extra: &[(&str, &str)]| {
        let mut cmd = Command::new("bash");
        cmd.arg(entrypoint_path())
            .env("APP_ROOT", dir.join("nonexistent-app-root"))
            .env("CORE_API_RUNTIME_MODE", "rust-pg17-runtime")
            .env("CORE_API_BIN", &rust_stub)
            .env_remove("DATABASE_URL")
            .env_remove("RUST_PG_WRITE_DSN")
            .env_remove("TOONSTUDIO_RUST_DB_PATH")
            .env_remove("TOONSTUDIO_RUST_DB_R2_ENDPOINT")
            .env_remove("TOONSTUDIO_RUST_DB_R2_BUCKET")
            .env_remove("TOONSTUDIO_RUST_DB_R2_ACCESS_KEY_ID")
            .env_remove("TOONSTUDIO_RUST_DB_R2_SECRET_ACCESS_KEY");
        for (k, v) in extra {
            cmd.env(k, v);
        }
        cmd.output().expect("run entrypoint.sh")
    };

    assert!(!run(&[]).status.success(), "missing DATABASE_URL must fail");
    assert!(!run(&[("DATABASE_URL", "   ")]).status.success());
    assert!(!run(&[("DATABASE_URL", dsn), ("RUST_PG_WRITE_DSN", dsn)]).status.success());
    assert!(!run(&[("DATABASE_URL", dsn), ("TOONSTUDIO_RUST_DB_PATH", "/tmp/x.db")]).status.success());
    assert!(!run(&[("DATABASE_URL", dsn), ("TOONSTUDIO_RUST_DB_R2_BUCKET", "b")]).status.success());
    let ok = run(&[
        ("DATABASE_URL", dsn),
        ("LEGACY_API_UPSTREAM_URL", "http://127.0.0.1:9999"),
    ]);
    assert!(ok.status.success(), "{}", String::from_utf8_lossy(&ok.stderr));
    let recorded = fs::read_to_string(&marker).expect("read pg17 marker");
    assert!(recorded.contains("UPSTREAM=\n"), "got:\n{recorded}");
    assert!(recorded.contains("MODE=rust-pg17-runtime\n"), "got:\n{recorded}");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn dockerfile_defines_node_free_rust_pg17_runtime_between_standalone_and_final_runtime() {
    let source = fs::read_to_string(dockerfile_path()).expect("read deploy/core-api/Dockerfile");
    let stages = parse_dockerfile_stages(&source);
    let pos = |name: &str| stages.iter().position(|s| s.alias.as_deref() == Some(name)).expect(name);
    let (standalone_idx, pg17_idx, runtime_idx) = (pos("rust-standalone-runtime"), pos("rust-pg17-runtime"), pos("runtime"));
    assert!(standalone_idx < pg17_idx && pg17_idx < runtime_idx && runtime_idx == stages.len() - 1);
    let pg17 = &stages[pg17_idx];
    assert!(pg17.image_ref.starts_with("debian:bookworm-slim@sha256:"));
    let joined = |kw: &str| pg17.instructions.iter().filter(|l| l.split_whitespace().next().is_some_and(|k| k.eq_ignore_ascii_case(kw))).cloned().collect::<Vec<_>>().join("\n");
    let (env, copy) = (joined("ENV"), joined("COPY"));
    for req in ["CORE_API_RUNTIME_MODE=rust-pg17-runtime", "NODE_ENV=production", "PORT=3000"] {
        assert!(env.contains(req), "missing ENV {req}:\n{env}");
    }
    for req in ["/usr/local/bin/toonstudio-core-api-server", "/app/catalog-data", "deploy/trust", "deploy/core-api/entrypoint.sh", "RELEASE_SHA"] {
        assert!(copy.contains(req), "missing COPY {req}:\n{copy}");
    }
    assert!(!copy.contains("apps/api/"), "rust-pg17-runtime must not copy apps/api/: {copy}");
    let user = pg17.instructions.iter().rev().find(|l| l.split_whitespace().next().is_some_and(|k| k.eq_ignore_ascii_case("USER"))).expect("USER");
    assert!(!matches!(user.split_whitespace().nth(1), Some("root" | "0") | None));
    assert!(pg17.instructions.iter().any(|l| l.trim() == r#"ENTRYPOINT ["/app/deploy/core-api/entrypoint.sh"]"#));
}
