#!/usr/bin/env node

/**
 * 로컬 일회용 PostgreSQL 기반 전수 검증 하네스 (`pnpm test:postgres:local`, `pnpm test:local:exhaustive`).
 *
 * 안전 규칙 (FAIL-CLOSED):
 * - `.env.local` 및 `.env.infrastructure.local`을 절대 수정·출력하지 않는다.
 * - 원격 DATABASE_URL·TEST_DATABASE_URL·MIGRATION_DATABASE_URL을 즉시 차단한다.
 * - 직접 생성한 127.0.0.1 일회용 PostgreSQL 클러스터에만 부트스트랩·테스트를 실행하고,
 *   종료 시(성공·실패·시그널) 클러스터 중지·임시 디렉터리 삭제·포트 해제를 반드시 검증한다.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  bootstrapFreshDatabase, buildIsolatedLocalEnv, findAvailablePort, isRemoteDatabaseUrl, isTcpPortFree,
  LOCAL_TEST_RUNTIME_PASSWORD, LOCAL_TEST_RUNTIME_ROLE, redactDatabaseUrl, resolvePostgresBinary,
  resolvePostgresBinaryDir, runCapture, startLocalPostgresCluster, stopLocalPostgresCluster,
  terminateChildProcess, waitFor,
} from "./local-test-stack.mjs";
import {
  createPostgresIntegrationEnvironment, POSTGRES_INTEGRATION_SUITES, validatePostgresIntegrationUrl,
} from "./run-postgres-integration-tests.mjs";
import {
  SMOKE_DEFAULT_API_PORT, SMOKE_DEFAULT_DB_PORT, SMOKE_DEFAULT_STORAGE_PORT, SMOKE_DEFAULT_WEB_PORT,
} from "./verify-local-full-stack.mjs";

export const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

export const DEFAULT_EXHAUSTIVE_DB_PORT = 55450;
export const DEFAULT_DOCTOR_PROBE_PORTS = Object.freeze({ db: 55450, api: 4029, web: 5199, storage: 59029 });
export const SMOKE_STAGE_TERMINATE_GRACE_MS = 15_000;
export const EXHAUSTIVE_MODES = Object.freeze(["all", "check", "smoke-only", "postgres-only"]);
export const PROTECTED_ENV_FILES = Object.freeze([".env.local", ".env.infrastructure.local"]);
const POSTGRES_SUITE_SET = new Set(POSTGRES_INTEGRATION_SUITES);

export const CONTRACT_GATE_SPECS = Object.freeze([
  { id: "agent_harness", label: "에이전트 하네스 무결성", command: "node", args: ["scripts/agent-harness.mjs", "check"] },
  {
    id: "local_stack_and_catalog_tests", label: "로컬 스택·카탈로그 단위 테스트", command: "node",
    args: [
      "--test", "scripts/local-test-stack.test.mjs", "scripts/verify-local-full-stack.test.mjs",
      "scripts/run-local-exhaustive-suite.test.mjs", "scripts/check-package-scripts-catalog.test.mjs",
    ],
  },
  { id: "source_file_size", label: "소스 파일 크기 래칫", command: "node", args: ["scripts/check-source-file-size.mjs"] },
  { id: "naming_hygiene", label: "네이밍 위생 래칫", command: "node", args: ["scripts/check-naming-hygiene.mjs", "--all"] },
  { id: "api_typecheck", label: "API 타입 검사", command: "pnpm", args: ["--filter", "@webtoon-nest/api", "run", "typecheck"] },
  { id: "cli_contract_tests", label: "CLI 계약 테스트", command: "pnpm", args: ["--filter", "@toonstudio/cli", "run", "test"] },
]);

export class UsageError extends Error {}
export class SafetyBoundaryError extends Error {}

function parseBoundedInt(rawValue, flagLabel, min, max, unitLabel) {
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new UsageError(`${flagLabel}에는 ${min}-${max}${unitLabel} 정수를 지정하세요.`);
  }
  return parsed;
}

function parseSuiteListValue(rawValue, flagLabel) {
  if (typeof rawValue !== "string" || rawValue.trim().length === 0) {
    throw new UsageError(`${flagLabel}에는 쉼표로 구분된 테스트 파일 경로가 필요합니다.`);
  }
  const items = rawValue.split(",").map((item) => item.trim());
  if (items.some((item) => item.length === 0)) throw new UsageError(`${flagLabel}에 빈 항목이 포함되어 있습니다.`);
  return items;
}

export function parseLocalExhaustiveArgs(argv) {
  let explicitMode = null;
  let dryRun = false;
  let json = false;
  let help = false;
  let skipWeb = false;
  let dbPort = null;
  let timeoutMs = null;
  const rawSuites = [];

  const selectMode = (nextMode) => {
    if (explicitMode && explicitMode !== nextMode) {
      throw new UsageError(`--${explicitMode}와 --${nextMode}는 함께 사용할 수 없습니다.`);
    }
    explicitMode = nextMode;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--all") selectMode("all");
    else if (arg === "--check") selectMode("check");
    else if (arg === "--smoke-only") selectMode("smoke-only");
    else if (arg === "--postgres-only") selectMode("postgres-only");
    else if (arg === "--dry-run") dryRun = true;
    else if (arg === "--json") json = true;
    else if (arg === "--skip-web") skipWeb = true;
    else if (arg === "--suites") { rawSuites.push(...parseSuiteListValue(argv[index + 1], "--suites")); index += 1; }
    else if (arg.startsWith("--suites=")) rawSuites.push(...parseSuiteListValue(arg.slice("--suites=".length), "--suites="));
    else if (arg === "--db-port") { dbPort = parseBoundedInt(argv[index + 1], "--db-port", 1, 65535, " 포트"); index += 1; }
    else if (arg.startsWith("--db-port=")) dbPort = parseBoundedInt(arg.slice("--db-port=".length), "--db-port=", 1, 65535, " 포트");
    else if (arg === "--timeout-ms") { timeoutMs = parseBoundedInt(argv[index + 1], "--timeout-ms", 1000, 900_000, "(ms)"); index += 1; }
    else if (arg.startsWith("--timeout-ms=")) timeoutMs = parseBoundedInt(arg.slice("--timeout-ms=".length), "--timeout-ms=", 1000, 900_000, "(ms)");
    else throw new UsageError(`알 수 없는 옵션입니다: ${arg} (--help 참조)`);
  }

  const suites = [...new Set(rawSuites)];
  const mode = explicitMode ?? (suites.length > 0 ? "postgres-only" : "all");
  if (suites.length > 0 && mode !== "postgres-only" && mode !== "all") {
    throw new UsageError(`--suites 옵션은 --postgres-only 또는 --all 모드에서만 사용할 수 있습니다(현재 --${mode}).`);
  }
  if (skipWeb && mode !== "smoke-only" && mode !== "all") {
    throw new UsageError(`--skip-web 옵션은 --smoke-only 또는 --all 모드에서만 사용할 수 있습니다(현재 --${mode}).`);
  }
  return Object.freeze({ mode, dryRun, json, help, skipWeb, suites: Object.freeze(suites), dbPort, timeoutMs });
}

function isProductionEnvironment(environment = {}) {
  return (
    environment.NODE_ENV?.trim().toLowerCase() === "production"
    || environment.CONTEXT?.trim().toLowerCase() === "production"
    || Boolean(environment.RENDER_SERVICE_ID?.trim())
  );
}

/** 일회용 127.0.0.1 PostgreSQL URL만 허용하는 fail-closed 검증기. */
export function assertLoopbackDisposableDatabaseUrl(rawUrl, { label = "DATABASE_URL", environment = {} } = {}) {
  if (isProductionEnvironment(environment)) {
    throw new SafetyBoundaryError("운영 환경(NODE_ENV=production 등)에서는 로컬 일회용 DB 하네스를 실행할 수 없습니다.");
  }
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) throw new SafetyBoundaryError(`${label}이 비어 있습니다. 127.0.0.1 일회용 DB URL만 허용합니다.`);
  if (isRemoteDatabaseUrl(trimmed)) {
    throw new SafetyBoundaryError(
      `원격 또는 비정상 ${label}을 차단했습니다 (${redactDatabaseUrl(trimmed)}). `
      + "이 하네스는 직접 생성한 127.0.0.1 일회용 PostgreSQL만 사용합니다.",
    );
  }
  let parsed;
  try { parsed = new URL(trimmed); } catch { throw new SafetyBoundaryError(`${label} 형식이 올바르지 않습니다.`); }
  if (parsed.hostname !== "127.0.0.1") {
    throw new SafetyBoundaryError(`${label} 호스트는 127.0.0.1만 허용합니다(감지됨: ${parsed.hostname}, ${redactDatabaseUrl(trimmed)}).`);
  }
  const validated = validatePostgresIntegrationUrl(trimmed, { allowRemoteTestDatabase: false, environment });
  return Object.freeze({ url: trimmed, redactedUrl: redactDatabaseUrl(trimmed), databaseName: validated.databaseName, loopback: true });
}

/** 호출자 셸에 원격 DB·외부 테스트 DB URL이 주입돼 있으면 fail-closed로 차단한다. */
export function assertSafeCallerEnvironment(environment = process.env) {
  if (isProductionEnvironment(environment)) {
    throw new SafetyBoundaryError("운영 런타임 환경에서는 로컬 전수 테스트 하네스를 실행할 수 없습니다.");
  }
  for (const key of ["DATABASE_URL", "TEST_DATABASE_URL", "MIGRATION_DATABASE_URL"]) {
    const rawValue = environment[key]?.trim();
    if (!rawValue) continue;
    if (isRemoteDatabaseUrl(rawValue)) {
      throw new SafetyBoundaryError(
        `원격 ${key}가 셸 환경에 설정되어 있어 실행을 차단했습니다 (${redactDatabaseUrl(rawValue)}). `
        + `안전 실행: env -u ${key} node scripts/run-local-exhaustive-suite.mjs`,
      );
    }
    if (key === "TEST_DATABASE_URL" || key === "MIGRATION_DATABASE_URL") {
      throw new SafetyBoundaryError(
        `외부 ${key}(${redactDatabaseUrl(rawValue)})가 이미 설정되어 있습니다. `
        + `이 하네스는 자체 일회용 127.0.0.1 DB만 사용하므로 \`env -u ${key}\` 후 실행하세요.`,
      );
    }
  }
  return Object.freeze({ ok: true });
}

/** 운영 비밀값을 제거하고 일회용 127.0.0.1 DB만 가리키는 격리 테스트 환경을 조립한다. */
export function buildIsolatedPostgresTestEnv({
  baseEnv = process.env, databaseUrl, runtimeRole = LOCAL_TEST_RUNTIME_ROLE,
  postgresBinDir = resolvePostgresBinaryDir({ env: baseEnv }),
} = {}) {
  const verified = assertLoopbackDisposableDatabaseUrl(databaseUrl, { label: "일회용 DATABASE_URL", environment: { NODE_ENV: "test" } });
  const isolatedHost = buildIsolatedLocalEnv(
    baseEnv,
    { API_LOCAL_ENV_FILE_ENABLED: "false", TEST_RUNTIME_DATABASE_ROLE: runtimeRole },
    { postgresBinDir },
  );
  return createPostgresIntegrationEnvironment(verified.url, isolatedHost, {
    runtimeDatabaseRole: runtimeRole,
    validatedRemoteDatabase: false,
  });
}

export function resolveSelectedSuites(
  rawSuites = [],
  { root = REPOSITORY_ROOT, exists = existsSync, isFile = (target) => statSync(target).isFile() } = {},
) {
  if (!Array.isArray(rawSuites) || rawSuites.length === 0) {
    return Object.freeze({ filtered: false, suites: Object.freeze([...POSTGRES_INTEGRATION_SUITES]), unregistered: Object.freeze([]) });
  }
  const normalized = [];
  const unregistered = [];
  for (const raw of rawSuites) {
    if (typeof raw !== "string" || !raw.trim()) throw new UsageError("스위트 경로가 비어 있습니다.");
    const trimmed = raw.trim();
    if (trimmed.includes("\\") || trimmed.startsWith("/")) throw new UsageError(`상대 POSIX 경로만 허용합니다: ${trimmed}`);
    const clean = posix.normalize(trimmed.replace(/^\.\//u, ""));
    if (!clean || clean === "." || clean === ".." || clean.startsWith("../")) {
      throw new UsageError(`저장소 루트 밖 경로는 허용하지 않습니다: ${trimmed}`);
    }
    const absPath = resolve(root, clean);
    if (!exists(absPath) || !isFile(absPath)) throw new UsageError(`지정한 통합 테스트 파일을 찾을 수 없습니다: ${clean}`);
    normalized.push(clean);
    if (!POSTGRES_SUITE_SET.has(clean)) unregistered.push(clean);
  }
  return Object.freeze({ filtered: true, suites: Object.freeze([...new Set(normalized)]), unregistered: Object.freeze(unregistered) });
}

function resolveInstalledEntrypoint(specifier, suffix = "") {
  try {
    const resolved = require.resolve(specifier);
    return suffix ? resolve(dirname(resolved), suffix) : resolved;
  } catch { return null; }
}

export function buildExecutionPlan(
  options,
  { root = REPOSITORY_ROOT, postgresBinDir = resolvePostgresBinaryDir(), exists = existsSync } = {},
) {
  const selected = resolveSelectedSuites(options.suites, { root, exists });
  const stages = [];
  if (options.mode === "check" || options.mode === "all") {
    stages.push({ id: "environment_check", title: "로컬 환경·PostgreSQL·포트·격리 점검", command: "node scripts/run-local-exhaustive-suite.mjs --check" });
  }
  if (options.mode === "smoke-only" || options.mode === "all") {
    const smokeArgs = ["scripts/verify-local-full-stack.mjs", "--json"];
    if (options.skipWeb) smokeArgs.push("--skip-web");
    if (options.timeoutMs !== null) smokeArgs.push("--timeout-ms", String(options.timeoutMs));
    stages.push({ id: "local_fullstack_smoke", title: "일회용 DB·스토리지·NestJS API·Vite Web 풀스택 스모크", command: `node ${smokeArgs.join(" ")}` });
  }
  if (options.mode === "postgres-only" || options.mode === "all") {
    stages.push({
      id: "postgres_integration",
      title: selected.filtered
        ? `일회용 PostgreSQL 통합 테스트 (${selected.suites.length}개 선택 스위트)`
        : `일회용 PostgreSQL 전체 통합 테스트 (${selected.suites.length}개 스위트 + 마켓플레이스 검증)`,
      command: selected.filtered ? `vitest run --no-file-parallelism ${selected.suites.join(" ")}` : "node scripts/run-postgres-integration-tests.mjs",
      dbPortPreference: options.dbPort ?? DEFAULT_EXHAUSTIVE_DB_PORT,
      suiteCount: selected.suites.length,
      filtered: selected.filtered,
      suites: selected.suites,
      runtimeRole: LOCAL_TEST_RUNTIME_ROLE,
    });
  }
  if (options.mode === "all") {
    stages.push({
      id: "contract_gates",
      title: "API·CLI·하네스·래칫 계약 게이트",
      gates: CONTRACT_GATE_SPECS.map((gate) => ({ id: gate.id, label: gate.label, command: `${gate.command} ${gate.args.join(" ")}` })),
    });
  }
  return Object.freeze({
    ok: true, dryRun: options.dryRun, mode: options.mode, loopbackOnly: true,
    zeroRemoteDatabaseTouch: true, envFilesNeverModified: PROTECTED_ENV_FILES, postgresBinDir, stages,
  });
}

function runStreamingCommand(command, args, { env, cwd = REPOSITORY_ROOT, captureOnly = false, timeoutMs = 900_000 } = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const started = Date.now();
    const timer = timeoutMs > 0
      ? setTimeout(() => { timedOut = true; void terminateChildProcess(child, { graceMs: 3000 }); }, timeoutMs)
      : null;
    child.stdout.on("data", (chunk) => { const text = chunk.toString(); stdout += text; if (!captureOnly) process.stdout.write(text); });
    child.stderr.on("data", (chunk) => { const text = chunk.toString(); stderr += text; if (!captureOnly) process.stderr.write(text); });
    child.on("error", (error) => {
      if (timer) clearTimeout(timer);
      resolvePromise({ ok: false, code: null, durationMs: Date.now() - started, stdout, stderr: String(error) });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      const durationMs = Date.now() - started;
      resolvePromise(timedOut
        ? { ok: false, code, durationMs, stdout, stderr: `${stderr}\n(시간 초과: ${timeoutMs}ms)` }
        : { ok: code === 0, code, durationMs, stdout, stderr });
    });
  });
}

function summarizeCallerEnvSafety(environment = process.env) {
  const inspected = {};
  const issues = [];
  for (const key of ["DATABASE_URL", "TEST_DATABASE_URL", "MIGRATION_DATABASE_URL"]) {
    const value = environment[key]?.trim() || "";
    const remote = value ? isRemoteDatabaseUrl(value) : false;
    inspected[key] = { present: Boolean(value), remote, redacted: value ? redactDatabaseUrl(value) : null };
    if (value && remote) issues.push(`${key}에 원격 DB URL이 설정되어 있습니다 (${redactDatabaseUrl(value)}).`);
    else if (value && (key === "TEST_DATABASE_URL" || key === "MIGRATION_DATABASE_URL")) {
      issues.push(`${key}가 외부 값으로 설정되어 있습니다 (${redactDatabaseUrl(value)}).`);
    }
  }
  const prodRuntime = isProductionEnvironment(environment);
  if (prodRuntime) issues.push("운영 환경 변수(NODE_ENV=production 등)가 설정되어 있습니다.");

  const sampleProbe = buildIsolatedLocalEnv(
    { PATH: environment.PATH ?? "", DATABASE_URL: "postgresql://synthetic@db.example.invalid/prod", ONPOD_TOKEN: "synthetic-token" },
    { API_LOCAL_ENV_FILE_ENABLED: "false" },
    { postgresBinDir: null },
  );
  const isolatedStripsSecrets = sampleProbe.DATABASE_URL === undefined && sampleProbe.ONPOD_TOKEN === undefined;
  const protectedFiles = Object.fromEntries(
    PROTECTED_ENV_FILES.map((file) => [file, { exists: existsSync(resolve(REPOSITORY_ROOT, file)), willModify: false }]),
  );
  return { safe: issues.length === 0 && isolatedStripsSecrets, productionRuntime: prodRuntime, isolatedStripsSecrets, callerVariables: inspected, protectedFiles, issues };
}

export async function runEnvironmentCheck({ environment = process.env } = {}) {
  const started = Date.now();
  const postgresBinDir = resolvePostgresBinaryDir({ env: environment });
  let postgresVersion = null;
  let initdbVersion = null;
  if (postgresBinDir) {
    const pgEnv = buildIsolatedLocalEnv(environment, { LC_ALL: "C", LANG: "C" }, { postgresBinDir });
    const [pgRes, initRes] = await Promise.all([
      runCapture(resolvePostgresBinary("postgres", { postgresBinDir }), ["--version"], { env: pgEnv, timeoutMs: 10_000 }),
      runCapture(resolvePostgresBinary("initdb", { postgresBinDir }), ["--version"], { env: pgEnv, timeoutMs: 10_000 }),
    ]);
    if (pgRes.ok) postgresVersion = pgRes.stdout.trim();
    if (initRes.ok) initdbVersion = initRes.stdout.trim();
  }
  const pnpmRes = await runCapture("pnpm", ["--version"], { env: buildIsolatedLocalEnv(environment, {}, { postgresBinDir }), timeoutMs: 10_000 });
  const tsxEntrypoint = resolveInstalledEntrypoint("tsx/cli");
  const vitestEntrypoint = resolveInstalledEntrypoint("vitest/package.json", "vitest.mjs");

  const reserved = new Set();
  const findDistinct = async (preferred) => { const port = await findAvailablePort(preferred, { exclude: reserved }); reserved.add(port); return port; };
  const availablePorts = {
    db: await findDistinct(DEFAULT_DOCTOR_PROBE_PORTS.db),
    api: await findDistinct(DEFAULT_DOCTOR_PROBE_PORTS.api),
    web: await findDistinct(DEFAULT_DOCTOR_PROBE_PORTS.web),
    storage: await findDistinct(DEFAULT_DOCTOR_PROBE_PORTS.storage),
  };
  const [dbFree, apiFree, webFree, storageFree] = await Promise.all([
    isTcpPortFree(SMOKE_DEFAULT_DB_PORT), isTcpPortFree(SMOKE_DEFAULT_API_PORT),
    isTcpPortFree(SMOKE_DEFAULT_WEB_PORT), isTcpPortFree(SMOKE_DEFAULT_STORAGE_PORT),
  ]);
  const envIsolation = summarizeCallerEnvSafety(environment);
  const toolchain = { node: process.version, pnpm: pnpmRes.ok ? pnpmRes.stdout.trim() : null, tsx: Boolean(tsxEntrypoint), vitest: Boolean(vitestEntrypoint), ok: pnpmRes.ok && Boolean(tsxEntrypoint) && Boolean(vitestEntrypoint) };
  const postgres = { available: Boolean(postgresBinDir && postgresVersion && initdbVersion), binDir: postgresBinDir, version: postgresVersion, initdbVersion };
  return {
    id: "environment_check", ok: postgres.available && toolchain.ok && envIsolation.safe, durationMs: Date.now() - started,
    postgres, toolchain, loopbackPorts: { available: availablePorts, smokeDefaultsFree: { db: dbFree, api: apiFree, web: webFree, storage: storageFree } }, envIsolation,
  };
}

export function buildSmokeStageCaptureOptions({ environment = process.env, postgresBinDir, timeoutMs = null } = {}) {
  return {
    cwd: REPOSITORY_ROOT,
    env: buildIsolatedLocalEnv(environment, { API_LOCAL_ENV_FILE_ENABLED: "false" }, { postgresBinDir }),
    timeoutMs: (timeoutMs ?? 180_000) * 3,
    terminateGraceMs: SMOKE_STAGE_TERMINATE_GRACE_MS,
  };
}

async function runSmokeStage(options, { environment, postgresBinDir, log }) {
  const started = Date.now();
  const args = [resolve(REPOSITORY_ROOT, "scripts/verify-local-full-stack.mjs"), "--json"];
  if (options.skipWeb) args.push("--skip-web");
  if (options.timeoutMs !== null) args.push("--timeout-ms", String(options.timeoutMs));
  log("[smoke] 일회용 로컬 PostgreSQL·오브젝트 스토리지·NestJS API·Vite Web 풀스택 스모크 실행 중…");
  const result = await runCapture(
    process.execPath,
    args,
    buildSmokeStageCaptureOptions({ environment, postgresBinDir, timeoutMs: options.timeoutMs }),
  );
  let parsed;
  try { parsed = JSON.parse(result.stdout.trim()); } catch { parsed = null; }
  const ok = result.ok && Boolean(parsed?.ok);
  return {
    id: "local_fullstack_smoke", ok, durationMs: Date.now() - started, exitCode: result.code, report: parsed,
    ...(ok ? {} : { error: parsed?.error ?? (result.stderr || result.stdout).slice(-1500) }),
  };
}

async function preflightDisposableCluster(databaseUrl, runtimeRole, postgresBinDir) {
  const psqlBin = resolvePostgresBinary("psql", { postgresBinDir });
  const env = buildIsolatedLocalEnv(process.env, { PSQLRC: "/dev/null", LC_ALL: "C", LANG: "C" }, { postgresBinDir });
  const sql = `SELECT json_build_object(
    'databaseName', current_database(), 'transactionReadOnly', current_setting('transaction_read_only'),
    'canSetRuntimeRole', EXISTS (SELECT 1 FROM pg_catalog.pg_roles AS r WHERE r.rolname = '${runtimeRole}' AND pg_catalog.pg_has_role(current_user, r.oid, 'SET')),
    'version', split_part(version(), ',', 1),
    'publicTableCount', (SELECT count(*)::integer FROM pg_catalog.pg_tables WHERE schemaname = 'public')
  )::text;`;
  const res = await runCapture(psqlBin, [databaseUrl, "-X", "-Atq", "-v", "ON_ERROR_STOP=1", "-c", sql], { env, timeoutMs: 20_000 });
  if (!res.ok) throw new Error(`일회용 PostgreSQL 사전 점검(psql) 실패: ${res.stderr.slice(0, 600)}`);
  const info = JSON.parse(res.stdout.trim().split(/\r?\n/u).at(-1) ?? "{}");
  if (info.transactionReadOnly !== "off" || info.canSetRuntimeRole !== true) {
    throw new Error(`일회용 PostgreSQL 권한 검증 실패: readOnly=${String(info.transactionReadOnly)}, canSetRuntimeRole=${String(info.canSetRuntimeRole)}`);
  }
  return info;
}

async function runPostgresStage(options, { environment, postgresBinDir, log }) {
  const started = Date.now();
  if (!postgresBinDir) throw new Error("로컬 PostgreSQL 바이너리를 찾지 못했습니다. macOS에서는 `brew install postgresql@17`을 확인하세요.");
  const selected = resolveSelectedSuites(options.suites);
  const vitestEntrypoint = resolveInstalledEntrypoint("vitest/package.json", "vitest.mjs");
  if (!vitestEntrypoint) throw new Error("vitest 실행 파일을 찾지 못했습니다. `pnpm install` 상태를 확인하세요.");

  const dbPort = options.dbPort !== null
    ? (await isTcpPortFree(options.dbPort) ? options.dbPort : (() => { throw new Error(`지정한 로컬 DB 포트 ${options.dbPort}가 이미 사용 중입니다.`); })())
    : await findAvailablePort(DEFAULT_EXHAUSTIVE_DB_PORT);

  const tempRoot = mkdtempSync(join(tmpdir(), "ts-pg-ex-"));
  const clusterDir = join(tempRoot, "pg");
  let cleanedUp = false;
  let preflightInfo = null;
  let bootstrapInfo = null;
  let testExecution = null;
  let stageError = null;

  const cleanup = async () => {
    if (cleanedUp) return null;
    cleanedUp = true;
    log(`[postgres] 일회용 PostgreSQL 클러스터 정리 중 (127.0.0.1:${dbPort})…`);
    await stopLocalPostgresCluster({ clusterDir, postgresBinDir, removeDir: true });
    rmSync(tempRoot, { recursive: true, force: true });
    const portReleased = await waitFor(`pg-port-${dbPort}`, () => isTcpPortFree(dbPort), { timeoutMs: 5_000, intervalMs: 200 });
    return { clusterRemoved: !existsSync(tempRoot), portReleased };
  };
  const onSignal = (signal) => {
    process.stderr.write(`\n[exhaustive] ${signal} 수신 — 일회용 PostgreSQL 클러스터 정리 중…\n`);
    cleanup().finally(() => process.exit(130));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  let cleanupSummary;
  const previousCwd = process.cwd();
  try {
    const cluster = await startLocalPostgresCluster({ clusterDir, dbPort, postgresBinDir, log, ephemeral: true });
    const verifiedOwner = assertLoopbackDisposableDatabaseUrl(cluster.databaseUrl, { label: "일회용 owner URL" });
    assertLoopbackDisposableDatabaseUrl(cluster.runtimeDatabaseUrl, { label: "일회용 runtime URL" });
    if (previousCwd !== REPOSITORY_ROOT) process.chdir(REPOSITORY_ROOT);
    bootstrapInfo = await bootstrapFreshDatabase(verifiedOwner.url, { runtimePassword: LOCAL_TEST_RUNTIME_PASSWORD, postgresBinDir, log });
    preflightInfo = await preflightDisposableCluster(verifiedOwner.url, LOCAL_TEST_RUNTIME_ROLE, postgresBinDir);

    const testEnv = buildIsolatedPostgresTestEnv({
      baseEnv: environment, databaseUrl: verifiedOwner.url, runtimeRole: LOCAL_TEST_RUNTIME_ROLE, postgresBinDir,
    });
    const commandArgs = selected.filtered
      ? [vitestEntrypoint, "run", "--no-file-parallelism", ...selected.suites]
      : [resolve(REPOSITORY_ROOT, "scripts/run-postgres-integration-tests.mjs")];

    log(selected.filtered
      ? `[postgres] 선택된 ${selected.suites.length}개 PostgreSQL 통합 스위트 실행 중 (${verifiedOwner.redactedUrl})…`
      : `[postgres] 전체 ${selected.suites.length}개 PostgreSQL 통합 스위트 + 마켓플레이스 검증 실행 중 (${verifiedOwner.redactedUrl})…`);
    testExecution = await runStreamingCommand(process.execPath, commandArgs, {
      cwd: REPOSITORY_ROOT, env: testEnv, captureOnly: options.json, timeoutMs: 1_200_000,
    });
    if (!testExecution.ok) stageError = `PostgreSQL 통합 테스트 실패 (exit=${String(testExecution.code)})`;
  } catch (error) {
    stageError = error instanceof Error ? error.message : String(error);
  } finally {
    if (process.cwd() !== previousCwd) { try { process.chdir(previousCwd); } catch { /* 복구 생략 */ } }
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    cleanupSummary = await cleanup();
  }

  const cleanupOk = Boolean(cleanupSummary?.clusterRemoved && cleanupSummary?.portReleased);
  return {
    id: "postgres_integration", ok: stageError === null && Boolean(testExecution?.ok) && cleanupOk,
    durationMs: Date.now() - started, dbPort, loopbackOnly: true, runtimeRole: LOCAL_TEST_RUNTIME_ROLE,
    filtered: selected.filtered, suiteCount: selected.suites.length, suites: selected.suites,
    bootstrapSha: bootstrapInfo?.sha ?? null, postgres: preflightInfo, exitCode: testExecution?.code ?? null,
    cleanup: cleanupSummary,
    ...(stageError ? { error: stageError } : {}),
    ...(options.json && testExecution && !testExecution.ok ? { outputTail: `${testExecution.stdout}\n${testExecution.stderr}`.slice(-2000) } : {}),
  };
}

async function runContractGatesStage({ environment, postgresBinDir, json, log }) {
  const started = Date.now();
  const isolatedEnv = buildIsolatedLocalEnv(environment, { API_LOCAL_ENV_FILE_ENABLED: "false" }, { postgresBinDir });
  const gates = [];
  for (const spec of CONTRACT_GATE_SPECS) {
    const gateStarted = Date.now();
    log(`[gates] ${spec.label} 실행 중 (${spec.command} ${spec.args.join(" ")})…`);
    const res = await runCapture(spec.command, spec.args, { cwd: REPOSITORY_ROOT, env: isolatedEnv, timeoutMs: 300_000 });
    const record = {
      id: spec.id, label: spec.label, ok: res.ok, exitCode: res.code, durationMs: Date.now() - gateStarted,
      ...(res.ok ? {} : { errorTail: `${res.stdout}\n${res.stderr}`.slice(-1200) }),
    };
    gates.push(record);
    if (!json && !res.ok) process.stderr.write(`[gates] 실패(${spec.id}):\n${record.errorTail}\n`);
  }
  return {
    id: "contract_gates", ok: gates.every((gate) => gate.ok), durationMs: Date.now() - started,
    passedCount: gates.filter((gate) => gate.ok).length, totalCount: gates.length, gates,
  };
}

export function formatKoreanReport(report) {
  if (report.dryRun) {
    const lines = [
      `로컬 전수 검증 실행 계획 (dry-run · 모드=${report.mode})`,
      "  안전 경계: 127.0.0.1 일회용 PostgreSQL 전용 · 원격 DB 무접촉 · .env 무변경",
      `  탐지된 PostgreSQL: ${report.postgresBinDir ?? "(미탐지 — brew install postgresql@17 필요)"}`,
      "  예정 단계:",
    ];
    for (const [idx, stage] of report.stages.entries()) {
      lines.push(`    ${idx + 1}. ${stage.title}`);
      if (stage.command) lines.push(`       명령: ${stage.command}`);
      if (Array.isArray(stage.gates)) {
        for (const gate of stage.gates) lines.push(`       - ${gate.label}: ${gate.command}`);
      }
    }
    return `${lines.join("\n")}\n`;
  }
  const lines = [
    `로컬 전수 검증 ${report.ok ? "통과" : "실패"} (모드=${report.mode} · ${report.durationMs}ms)`,
    "  안전 경계: 127.0.0.1 일회용 DB 전용 · 원격 DB 무접촉 · .env 무변경",
  ];
  for (const stage of report.stages ?? []) {
    lines.push(`  ${stage.ok ? "✓" : "✗"} [${stage.id}] ${stage.ok ? "통과" : "실패"} (${stage.durationMs}ms)`);
    if (stage.id === "environment_check") {
      lines.push(`     PostgreSQL: ${stage.postgres?.version ?? "미탐지"} (${stage.postgres?.binDir ?? "없음"})`);
      lines.push(`     도구체인: node ${stage.toolchain?.node}, pnpm ${stage.toolchain?.pnpm ?? "없음"}, tsx=${stage.toolchain?.tsx}, vitest=${stage.toolchain?.vitest}`);
      lines.push(`     환경 격리: ${stage.envIsolation?.safe ? "안전" : stage.envIsolation?.issues?.join("; ")}`);
    } else if (stage.id === "local_fullstack_smoke" && stage.report) {
      const passedChecks = (stage.report.checks ?? []).filter((c) => c.ok).length;
      lines.push(`     스모크 검증: ${passedChecks}/${stage.report.checks?.length ?? 0} 통과 · public 테이블 ${stage.report.database?.publicTableCount ?? 0}개 · 정리=${stage.report.cleanup?.clusterRemoved ? "완료" : "미완료"}`);
    } else if (stage.id === "postgres_integration") {
      lines.push(`     일회용 DB: 127.0.0.1:${stage.dbPort} · ${stage.postgres?.version ?? "미기동"} · 스위트 ${stage.suiteCount}개 · 정리=${stage.cleanup?.clusterRemoved && stage.cleanup?.portReleased ? "완료" : "미완료"}`);
    } else if (stage.id === "contract_gates") {
      lines.push(`     계약 게이트: ${stage.passedCount}/${stage.totalCount} 통과`);
    }
    if (stage.error) lines.push(`     오류: ${stage.error}`);
  }
  return `${lines.join("\n")}\n`;
}

function printHelp() {
  process.stdout.write([
    "사용법: node scripts/run-local-exhaustive-suite.mjs [모드] [옵션]", "",
    "모드:",
    "  --all                  환경 점검 → 풀스택 스모크 → 일회용 PostgreSQL 통합 → 계약 게이트 (기본값)",
    "  --check                Homebrew PostgreSQL·포트·도구체인·격리 환경만 읽기 전용 점검",
    "  --smoke-only           일회용 DB·오브젝트 스토리지·NestJS API·Vite Web 풀스택 스모크만 실행",
    "  --postgres-only        일회용 PostgreSQL 클러스터 부트스트랩 + 통합 테스트 실행 후 즉시 정리", "",
    "옵션:",
    "  --suites <a,b,...>     실행할 PostgreSQL 통합 테스트 파일 목록(쉼표 구분)",
    "  --db-port <N>          일회용 PostgreSQL 포트 고정 (미지정 시 55450부터 빈 포트 자동 선택)",
    "  --timeout-ms <N>       스모크 서버 기동 대기 시간(ms, 전체 스모크 단계 상한 3×N · 초과 시 SIGTERM 정리 · 기본 180000)",
    "  --skip-web             스모크 단계에서 Vite Web 기동 생략",
    "  --dry-run              프로세스를 띄우지 않고 실행 계획만 출력",
    "  --json                 구조화된 JSON 리포트를 stdout에 출력",
    "  --help, -h             이 도움말 출력", "",
  ].join("\n"));
}

export async function runLocalExhaustiveSuite(argv, environment = process.env) {
  const options = parseLocalExhaustiveArgs(argv);
  if (options.help) { printHelp(); return { code: 0, report: null }; }

  const postgresBinDir = resolvePostgresBinaryDir({ env: environment });
  if (options.dryRun) {
    const plan = buildExecutionPlan(options, { root: REPOSITORY_ROOT, postgresBinDir });
    process.stdout.write(options.json ? `${JSON.stringify(plan, null, 2)}\n` : formatKoreanReport(plan));
    return { code: 0, report: plan };
  }
  if (options.mode !== "check") assertSafeCallerEnvironment(environment);

  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const log = (message) => { if (!options.json) process.stderr.write(`${message}\n`); };
  const stages = [];

  if (options.mode === "check" || options.mode === "all") {
    const checkStage = await runEnvironmentCheck({ environment });
    stages.push(checkStage);
    if (!checkStage.ok && options.mode === "all") {
      const report = { ok: false, mode: options.mode, startedAt, finishedAt: new Date().toISOString(), durationMs: Date.now() - startedMs, loopbackOnly: true, zeroRemoteDatabaseTouch: true, stages };
      process.stdout.write(options.json ? `${JSON.stringify(report, null, 2)}\n` : formatKoreanReport(report));
      return { code: 1, report };
    }
  }
  if (options.mode === "smoke-only" || options.mode === "all") stages.push(await runSmokeStage(options, { environment, postgresBinDir, log }));
  if (options.mode === "postgres-only" || options.mode === "all") stages.push(await runPostgresStage(options, { environment, postgresBinDir, log }));
  if (options.mode === "all") stages.push(await runContractGatesStage({ environment, postgresBinDir, json: options.json, log }));

  const report = {
    ok: stages.length > 0 && stages.every((stage) => stage.ok), mode: options.mode, startedAt,
    finishedAt: new Date().toISOString(), durationMs: Date.now() - startedMs,
    loopbackOnly: true, zeroRemoteDatabaseTouch: true, stages,
  };
  process.stdout.write(options.json ? `${JSON.stringify(report, null, 2)}\n` : formatKoreanReport(report));
  return { code: report.ok ? 0 : 1, report };
}

function isMainEntrypoint() {
  if (!process.argv[1]) return false;
  try { return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1])); }
  catch { return resolve(process.argv[1]) === fileURLToPath(import.meta.url); }
}

if (isMainEntrypoint()) {
  runLocalExhaustiveSuite(process.argv.slice(2)).then(
    ({ code }) => { process.exitCode = code; },
    (error) => {
      process.stderr.write(`[local-exhaustive] ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = error instanceof UsageError ? 2 : 1;
    },
  );
}
