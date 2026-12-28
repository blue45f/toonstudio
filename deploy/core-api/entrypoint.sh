#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="${APP_ROOT:-/app}"
export NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-$APP_ROOT/deploy/trust/supabase-prod-ca-2021.crt}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=320}"
export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"

if [[ -r "$APP_ROOT/RELEASE_SHA" ]]; then
  RELEASE_SHA="$(<"$APP_ROOT/RELEASE_SHA")"
  export RELEASE_SHA
fi

ROLE="${API_RUNTIME_ROLE:-full}"
RUNTIME_MODE="${CORE_API_RUNTIME_MODE:-mixed}"
NEST_ENTRY="$APP_ROOT/apps/api/dist/apps/api/src/main.js"
CORE_API_BIN="${CORE_API_BIN:-/usr/local/bin/toonstudio-core-api-server}"

case "$RUNTIME_MODE" in
  mixed|rust-standalone|rust-pg17-runtime)
    ;;
  *)
    echo "error: unsupported CORE_API_RUNTIME_MODE='$RUNTIME_MODE' (expected 'mixed', 'rust-standalone', or 'rust-pg17-runtime')" >&2
    exit 1
    ;;
esac

RUST_EOF_OPEN=0

open_rust_shutdown_fifo() {
  local shutdown_dir shutdown_fifo
  shutdown_dir="$(mktemp -d "${TMPDIR:-/tmp}/core-api-shutdown.XXXXXX")"
  shutdown_fifo="$shutdown_dir/eof.fifo"
  mkfifo "$shutdown_fifo"
  exec 3<>"$shutdown_fifo"
  exec 4<"$shutdown_fifo"
  exec 5>"$shutdown_fifo"
  exec 3>&-
  rm -rf "$shutdown_dir"
  RUST_EOF_OPEN=1
}

close_rust_shutdown_fifo() {
  if [ "$RUST_EOF_OPEN" -eq 1 ]; then
    RUST_EOF_OPEN=0
    exec 5>&-
  fi
}

run_rust_only_mode() {
  unset LEGACY_API_UPSTREAM_URL
  export PORT="${PORT:-3000}"
  export CORE_API_HOST="${CORE_API_HOST:-0.0.0.0}"

  open_rust_shutdown_fifo
  RUST_PID=""
  SIGNAL_FIRED=0
  on_standalone_signal() {
    SIGNAL_FIRED=1
    close_rust_shutdown_fifo
  }
  trap on_standalone_signal TERM INT

  CORE_API_SHUTDOWN_ON_STDIN_EOF=1 "$CORE_API_BIN" <&4 4<&- 5>&- &
  RUST_PID=$!
  exec 4<&-

  EXIT_CODE=0
  while true; do
    SIGNAL_FIRED=0
    EXIT_CODE=0
    wait "$RUST_PID" || EXIT_CODE=$?
    if [ "$SIGNAL_FIRED" -eq 1 ]; then
      continue
    fi
    break
  done
  close_rust_shutdown_fifo
  exit "$EXIT_CODE"
}

if [ "$RUNTIME_MODE" = "rust-pg17-runtime" ]; then
  if [ ! -x "$CORE_API_BIN" ]; then
    echo "error: toonstudio-core-api-server binary not executable: $CORE_API_BIN" >&2
    exit 1
  fi
  db_url_check="${DATABASE_URL:-}"
  if [ -z "${db_url_check//[[:space:]]/}" ]; then
    echo "error: DATABASE_URL is required in rust-pg17-runtime mode" >&2
    exit 1
  fi
  write_dsn_check="${RUST_PG_WRITE_DSN:-}"
  if [ -n "${write_dsn_check//[[:space:]]/}" ]; then
    echo "error: RUST_PG_WRITE_DSN is forbidden in rust-pg17-runtime mode (split-brain guard)" >&2
    exit 1
  fi
  if [ -n "${TOONSTUDIO_RUST_DB_PATH:-}" ]; then
    echo "error: TOONSTUDIO_RUST_DB_PATH must not be set in rust-pg17-runtime mode (split-brain guard)" >&2
    exit 1
  fi
  if [ -n "${TOONSTUDIO_RUST_DB_R2_ENDPOINT:-}" ] \
    || [ -n "${TOONSTUDIO_RUST_DB_R2_BUCKET:-}" ] \
    || [ -n "${TOONSTUDIO_RUST_DB_R2_ACCESS_KEY_ID:-}" ] \
    || [ -n "${TOONSTUDIO_RUST_DB_R2_SECRET_ACCESS_KEY:-}" ]; then
    echo "error: TOONSTUDIO_RUST_DB_R2_* must not be set in rust-pg17-runtime mode (split-brain guard)" >&2
    exit 1
  fi
  run_rust_only_mode
fi

if [ "$RUNTIME_MODE" = "rust-standalone" ]; then
  if [ ! -x "$CORE_API_BIN" ]; then
    echo "error: toonstudio-core-api-server binary not executable: $CORE_API_BIN" >&2
    exit 1
  fi
  if [ -n "${DATABASE_URL:-}" ] && [ -n "${TOONSTUDIO_RUST_DB_PATH:-}" ]; then
    echo "error: TOONSTUDIO_RUST_DB_PATH must not be set alongside DATABASE_URL (split-brain guard)" >&2
    exit 1
  fi
  if [ -n "${TOONSTUDIO_RUST_DB_PATH:-}" ]; then
    DB_PARENT_DIR="$(dirname "$TOONSTUDIO_RUST_DB_PATH")"
    if [ -n "$DB_PARENT_DIR" ] && [ "$DB_PARENT_DIR" != "." ]; then
      mkdir -p "$DB_PARENT_DIR"
    fi
  fi
  run_rust_only_mode
fi

if [ ! -f "$NEST_ENTRY" ]; then
  echo "error: NestJS runtime entry not found: $NEST_ENTRY" >&2
  exit 1
fi

if [ "$ROLE" = "capability-worker" ]; then
  export PORT="${PORT:-3000}"
  exec node "$NEST_ENTRY"
fi

if [ ! -x "$CORE_API_BIN" ]; then
  echo "error: toonstudio-core-api-server binary not executable: $CORE_API_BIN" >&2
  exit 1
fi

if [ -n "${DATABASE_URL:-}" ] && [ -n "${TOONSTUDIO_RUST_DB_PATH:-}" ]; then
  echo "error: TOONSTUDIO_RUST_DB_PATH must not be set alongside DATABASE_URL (split-brain guard)" >&2
  exit 1
fi

PUBLIC_PORT="${PORT:-3000}"
INTERNAL_PORT="${LEGACY_API_INTERNAL_PORT:-3001}"
if [ "$INTERNAL_PORT" = "$PUBLIC_PORT" ]; then
  echo "error: LEGACY_API_INTERNAL_PORT($INTERNAL_PORT) must not equal PORT($PUBLIC_PORT)" >&2
  exit 1
fi
NEST_PID=""
RUST_PID=""
SHUTDOWN_REQUESTED=0

stop_pid() {
  local pid="$1"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    kill -TERM "$pid" 2>/dev/null || true
  fi
}

cleanup() {
  if [ "$RUST_EOF_OPEN" -eq 1 ]; then
    close_rust_shutdown_fifo
  else
    stop_pid "$RUST_PID"
  fi
  stop_pid "$NEST_PID"
  local i
  for i in $(seq 1 40); do
    if { [ -z "$RUST_PID" ] || ! kill -0 "$RUST_PID" 2>/dev/null; } \
      && { [ -z "$NEST_PID" ] || ! kill -0 "$NEST_PID" 2>/dev/null; }; then
      break
    fi
    sleep 0.25
  done
  if [ -n "$RUST_PID" ] && kill -0 "$RUST_PID" 2>/dev/null; then
    kill -KILL "$RUST_PID" 2>/dev/null || true
  fi
  if [ -n "$NEST_PID" ] && kill -0 "$NEST_PID" 2>/dev/null; then
    kill -KILL "$NEST_PID" 2>/dev/null || true
  fi
  [ -n "$RUST_PID" ] && wait "$RUST_PID" 2>/dev/null || true
  [ -n "$NEST_PID" ] && wait "$NEST_PID" 2>/dev/null || true
}

on_signal() {
  SHUTDOWN_REQUESTED=1
  cleanup
  exit 0
}

trap on_signal TERM INT
env \
  PORT="$INTERNAL_PORT" \
  NEST_API_PORT="$INTERNAL_PORT" \
  NEST_API_HOST="127.0.0.1" \
  node "$NEST_ENTRY" &
NEST_PID=$!

WAIT_STEPS="${LEGACY_API_WAIT_STEPS:-90}"
READY=0
for _ in $(seq 1 "$WAIT_STEPS"); do
  if ! kill -0 "$NEST_PID" 2>/dev/null; then
    wait "$NEST_PID" || rc=$?
    rc="${rc:-1}"
    [ "$rc" -eq 0 ] && rc=1
    echo "error: NestJS upstream exited before becoming ready (exit=$rc)" >&2
    exit "$rc"
  fi
  if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:${INTERNAL_PORT}/api/health/ready" 2>/dev/null; then
    READY=1
    break
  fi
  sleep 0.5
done

if [ "$READY" -ne 1 ]; then
  echo "error: timed out waiting for NestJS upstream at 127.0.0.1:${INTERNAL_PORT}/api/health/ready" >&2
  cleanup
  exit 1
fi

open_rust_shutdown_fifo
env \
  PORT="$PUBLIC_PORT" \
  CORE_API_HOST="0.0.0.0" \
  CORE_API_SHUTDOWN_ON_STDIN_EOF=1 \
  LEGACY_API_UPSTREAM_URL="http://127.0.0.1:${INTERNAL_PORT}" \
  "$CORE_API_BIN" <&4 4<&- 5>&- &
RUST_PID=$!
exec 4<&-

if [ "${BASH_VERSINFO[0]:-0}" -ge 5 ]; then
  wait -n "$NEST_PID" "$RUST_PID" || true
else
  while kill -0 "$NEST_PID" 2>/dev/null && kill -0 "$RUST_PID" 2>/dev/null; do
    sleep 0.25 &
    wait $! || break
  done
fi

if [ "$SHUTDOWN_REQUESTED" -eq 1 ]; then
  exit 0
fi

EXIT_CODE=1
if ! kill -0 "$RUST_PID" 2>/dev/null; then
  wait "$RUST_PID" || EXIT_CODE=$?
  echo "error: toonstudio-core-api-server exited unexpectedly (exit=$EXIT_CODE)" >&2
elif ! kill -0 "$NEST_PID" 2>/dev/null; then
  wait "$NEST_PID" || EXIT_CODE=$?
  echo "error: NestJS upstream exited unexpectedly (exit=$EXIT_CODE)" >&2
fi
[ "$EXIT_CODE" -eq 0 ] && EXIT_CODE=1
cleanup
exit "$EXIT_CODE"
