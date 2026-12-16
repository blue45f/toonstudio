#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="${APP_ROOT:-/app}"
export NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-$APP_ROOT/deploy/trust/supabase-prod-ca-2021.crt}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=320}"
export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"

ROLE="${API_RUNTIME_ROLE:-full}"
NEST_ENTRY="$APP_ROOT/apps/api/dist/apps/api/src/main.js"
CORE_API_BIN="${CORE_API_BIN:-/usr/local/bin/toonstudio-core-api-server}"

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
  stop_pid "$RUST_PID"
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

env \
  PORT="$PUBLIC_PORT" \
  CORE_API_HOST="0.0.0.0" \
  LEGACY_API_UPSTREAM_URL="http://127.0.0.1:${INTERNAL_PORT}" \
  "$CORE_API_BIN" &
RUST_PID=$!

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
