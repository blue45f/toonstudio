import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  assertLoopbackDisposableDatabaseUrl,
  assertSafeCallerEnvironment,
  buildExecutionPlan,
  buildIsolatedPostgresTestEnv,
  buildSmokeStageCaptureOptions,
  CONTRACT_GATE_SPECS,
  DEFAULT_EXHAUSTIVE_DB_PORT,
  formatKoreanReport,
  parseLocalExhaustiveArgs,
  resolveSelectedSuites,
  SafetyBoundaryError,
  SMOKE_STAGE_TERMINATE_GRACE_MS,
  UsageError,
} from "./run-local-exhaustive-suite.mjs";
import { POSTGRES_INTEGRATION_SUITES } from "./run-postgres-integration-tests.mjs";

const { describe, it } = process.env.VITEST
  ? await import("vitest")
  : await import("node:test");

const CLI_PATH = fileURLToPath(new URL("./run-local-exhaustive-suite.mjs", import.meta.url));
const HEALTH_SUITE = "apps/api/src/modules/health/health-readiness.repository.integration.test.ts";
const AI_ADMISSION_SUITE = "apps/api/src/modules/studio-ai/studio-ai-admission.repository.integration.test.ts";

// secretlint-disable-next-line @secretlint/secretlint-rule-database-connection-string -- synthetic disposable loopback fixture
const LOOPBACK_URL = "postgresql://postgres:toonstudio-local-test@127.0.0.1:55450/postgres";
// secretlint-disable-next-line @secretlint/secretlint-rule-database-connection-string -- synthetic remote rejection fixture
const REMOTE_NEON_URL = "postgresql://produser:topsecret-pw-123@ep-cool-db.neon.tech/neondb?sslmode=require";
// secretlint-disable-next-line @secretlint/secretlint-rule-database-connection-string -- synthetic remote rejection fixture
const REMOTE_ONPOD_URL = "postgresql://app:prod-secret-999@db.onpod.ai:5432/toonstudio";
// secretlint-disable-next-line @secretlint/secretlint-rule-database-connection-string -- synthetic host-override rejection fixture
const HOST_OVERRIDE_URL = "postgresql://postgres:local-pw@127.0.0.1:55450/postgres?host=db.onpod.ai";

describe("run-local-exhaustive-suite CLI argument parsing", () => {
  it("기본 모드는 all이며 선행 -- 구분자와 주요 플래그를 정확히 파싱한다", () => {
    assert.deepEqual(parseLocalExhaustiveArgs([]), {
      mode: "all",
      dryRun: false,
      json: false,
      help: false,
      skipWeb: false,
      suites: [],
      dbPort: null,
      timeoutMs: null,
    });

    const parsed = parseLocalExhaustiveArgs([
      "--postgres-only",
      "--",
      "--dry-run",
      "--json",
      "--db-port=55461",
      `--suites=${HEALTH_SUITE},${AI_ADMISSION_SUITE}`,
    ]);
    assert.equal(parsed.mode, "postgres-only");
    assert.equal(parsed.dryRun, true);
    assert.equal(parsed.json, true);
    assert.equal(parsed.dbPort, 55461);
    assert.deepEqual(parsed.suites, [HEALTH_SUITE, AI_ADMISSION_SUITE]);
  });

  it("모드 플래그 없이 --suites만 지정하면 자동으로 postgres-only 모드를 선택하고 중복을 제거한다", () => {
    const parsed = parseLocalExhaustiveArgs([
      "--suites",
      `${HEALTH_SUITE}, ${AI_ADMISSION_SUITE}`,
      "--suites",
      HEALTH_SUITE,
    ]);
    assert.equal(parsed.mode, "postgres-only");
    assert.deepEqual(parsed.suites, [HEALTH_SUITE, AI_ADMISSION_SUITE]);
  });

  it("상충 모드·잘못된 옵션·범위 밖 포트 및 타임아웃을 UsageError로 거부한다", () => {
    assert.throws(() => parseLocalExhaustiveArgs(["--check", "--smoke-only"]), UsageError);
    assert.throws(() => parseLocalExhaustiveArgs(["--all", "--postgres-only"]), UsageError);
    assert.throws(() => parseLocalExhaustiveArgs(["--check", "--suites", HEALTH_SUITE]), UsageError);
    assert.throws(() => parseLocalExhaustiveArgs(["--smoke-only", "--suites", HEALTH_SUITE]), UsageError);
    assert.throws(() => parseLocalExhaustiveArgs(["--postgres-only", "--skip-web"]), UsageError);
    assert.throws(() => parseLocalExhaustiveArgs(["--suites", `${HEALTH_SUITE},`]), UsageError);
    assert.throws(() => parseLocalExhaustiveArgs(["--db-port", "70000"]), UsageError);
    assert.throws(() => parseLocalExhaustiveArgs(["--timeout-ms=500"]), UsageError);
    assert.throws(() => parseLocalExhaustiveArgs(["--unknown-flag"]), UsageError);
  });
});

describe("run-local-exhaustive-suite fail-closed DB safety guards", () => {
  it("127.0.0.1 일회용 URL만 허용하고 원격·호스트 우회·비표준·운영 런타임을 즉시 차단한다", () => {
    const valid = assertLoopbackDisposableDatabaseUrl(LOOPBACK_URL);
    assert.equal(valid.loopback, true);
    assert.equal(valid.databaseName, "postgres");
    assert.ok(!valid.redactedUrl.includes("toonstudio-local-test"));

    assert.throws(() => assertLoopbackDisposableDatabaseUrl(""), SafetyBoundaryError);
    assert.throws(() => assertLoopbackDisposableDatabaseUrl(REMOTE_NEON_URL), SafetyBoundaryError);
    assert.throws(() => assertLoopbackDisposableDatabaseUrl(REMOTE_ONPOD_URL), SafetyBoundaryError);
    assert.throws(() => assertLoopbackDisposableDatabaseUrl(HOST_OVERRIDE_URL), SafetyBoundaryError);
    assert.throws(
      () => assertLoopbackDisposableDatabaseUrl("postgresql://postgres:local@localhost:55450/postgres"), // secretlint-disable-line @secretlint/secretlint-rule-database-connection-string
      /127\.0\.0\.1만 허용/u,
    );
    assert.throws(
      () => assertLoopbackDisposableDatabaseUrl(LOOPBACK_URL, { environment: { NODE_ENV: "production" } }),
      SafetyBoundaryError,
    );
    assert.throws(
      () => assertLoopbackDisposableDatabaseUrl(LOOPBACK_URL, { environment: { RENDER_SERVICE_ID: "srv-1" } }),
      SafetyBoundaryError,
    );
  });

  it("호출자 셸에 원격 DATABASE_URL·외부 TEST_DATABASE_URL이 있으면 실행 전에 fail-closed 차단한다", () => {
    assert.deepEqual(assertSafeCallerEnvironment({ PATH: "/usr/bin" }), { ok: true });

    assert.throws(
      () => assertSafeCallerEnvironment({ DATABASE_URL: REMOTE_ONPOD_URL }),
      (error) => error instanceof SafetyBoundaryError && !error.message.includes("prod-secret-999"),
    );
    assert.throws(
      () => assertSafeCallerEnvironment({ TEST_DATABASE_URL: REMOTE_NEON_URL }),
      (error) => error instanceof SafetyBoundaryError && !error.message.includes("topsecret-pw-123"),
    );
    assert.throws(
      () => assertSafeCallerEnvironment({ TEST_DATABASE_URL: LOOPBACK_URL }),
      /외부 TEST_DATABASE_URL/u,
    );
    assert.throws(
      () => assertSafeCallerEnvironment({ MIGRATION_DATABASE_URL: LOOPBACK_URL }),
      /외부 MIGRATION_DATABASE_URL/u,
    );
    assert.throws(
      () => assertSafeCallerEnvironment({ NODE_ENV: "production" }),
      SafetyBoundaryError,
    );
  });

  it("CLI 실실행에서 원격 DATABASE_URL 주입 시 DB를 띄우지 않고 즉시 종료 코드 1로 차단한다", () => {
    const res = spawnSync(process.execPath, [CLI_PATH, "--postgres-only"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "", DATABASE_URL: REMOTE_ONPOD_URL },
    });
    assert.equal(res.status, 1);
    assert.match(res.stderr, /원격 DATABASE_URL/u);
    assert.ok(!res.stderr.includes("prod-secret-999"), "비밀번호가 stderr에 노출되면 안 된다");
  });
});

describe("run-local-exhaustive-suite loopback env isolation & suite filtering", () => {
  it("격리 테스트 환경은 운영 비밀값을 제거하고 일회용 127.0.0.1 DB만 주입한다", () => {
    const isolated = buildIsolatedPostgresTestEnv({
      baseEnv: {
        PATH: "/usr/bin:/bin",
        HOME: "/Users/example",
        DATABASE_URL: REMOTE_ONPOD_URL,
        TEST_DATABASE_URL: REMOTE_NEON_URL,
        ONPOD_TOKEN: "must-strip-onpod",
        OPENAI_API_KEY: "must-strip-openai",
        CLOUDFLARE_API_TOKEN: "must-strip-cf",
        R2_OBJECT_STORAGE_SECRET_ACCESS_KEY: "must-strip-r2",
      },
      databaseUrl: LOOPBACK_URL,
      postgresBinDir: "/opt/homebrew/opt/postgresql@17/bin",
    });

    assert.equal(isolated.NODE_ENV, "test");
    assert.equal(isolated.API_LOCAL_ENV_FILE_ENABLED, "false");
    assert.equal(isolated.DATABASE_URL, LOOPBACK_URL);
    assert.equal(isolated.TEST_DATABASE_URL, LOOPBACK_URL);
    assert.equal(isolated.STUDIO_LIVE_POSTGRES_INTEGRATION_URL, LOOPBACK_URL);
    assert.equal(isolated.STUDIO_TEAM_COMMENT_POSTGRES_INTEGRATION_URL, LOOPBACK_URL);
    assert.equal(isolated.TEST_RUNTIME_DATABASE_ROLE, "toonstudio_runtime");
    assert.equal(isolated.STUDIO_LIVE_POSTGRES_RUNTIME_ROLE, "toonstudio_runtime");
    assert.equal(isolated.ADMIN_WORKSPACE_TEST_RUNTIME_ROLE, "toonstudio_runtime");
    assert.equal(isolated.TOONSPECTRUM_VITEST_REMOTE_DATABASE_VALIDATED, "false");
    assert.ok(isolated.PATH.startsWith("/opt/homebrew/opt/postgresql@17/bin:"));
    assert.equal(isolated.ONPOD_TOKEN, undefined);
    assert.equal(isolated.OPENAI_API_KEY, undefined);
    assert.equal(isolated.CLOUDFLARE_API_TOKEN, undefined);
    assert.equal(isolated.R2_OBJECT_STORAGE_SECRET_ACCESS_KEY, undefined);

    assert.throws(
      () => buildIsolatedPostgresTestEnv({ baseEnv: {}, databaseUrl: REMOTE_ONPOD_URL }),
      SafetyBoundaryError,
    );
  });

  it("기본 선택은 등록 순서대로 모든 스위트를 포함하고 직접 지정한 상대 경로를 검증한다", () => {
    const all = resolveSelectedSuites([]);
    assert.deepEqual(all, { filtered: false, suites: POSTGRES_INTEGRATION_SUITES, unregistered: [] });

    // 직접 지정하면 실제 파일을 확인하고 중복을 제거하므로 누락·중복 등록도 드러난다.
    const explicit = resolveSelectedSuites(POSTGRES_INTEGRATION_SUITES);
    assert.deepEqual(explicit.suites, all.suites);

    const subset = resolveSelectedSuites([`./${HEALTH_SUITE}`, AI_ADMISSION_SUITE]);
    assert.equal(subset.filtered, true);
    assert.deepEqual(subset.suites, [HEALTH_SUITE, AI_ADMISSION_SUITE]);
    assert.deepEqual(subset.unregistered, []);

    assert.throws(() => resolveSelectedSuites(["/etc/passwd"]), UsageError);
    assert.throws(() => resolveSelectedSuites(["../outside.test.ts"]), UsageError);
    assert.throws(() => resolveSelectedSuites(["apps/api/does-not-exist.integration.test.ts"]), UsageError);
  });
});

describe("run-local-exhaustive-suite dry-run plan and CLI help", () => {
  it("--all 및 --postgres-only --suites dry-run 계획이 정확한 단계·안전 경계를 담는다", () => {
    const allPlan = buildExecutionPlan(parseLocalExhaustiveArgs(["--all", "--dry-run"]), {
      postgresBinDir: "/opt/homebrew/opt/postgresql@17/bin",
    });
    assert.equal(allPlan.ok, true);
    assert.equal(allPlan.dryRun, true);
    assert.equal(allPlan.loopbackOnly, true);
    assert.equal(allPlan.zeroRemoteDatabaseTouch, true);
    assert.deepEqual(
      allPlan.stages.map((stage) => stage.id),
      ["environment_check", "local_fullstack_smoke", "postgres_integration", "contract_gates"],
    );
    const pgStage = allPlan.stages.find((stage) => stage.id === "postgres_integration");
    assert.equal(pgStage.filtered, false);
    assert.equal(pgStage.command, "node scripts/run-postgres-integration-tests.mjs");
    assert.equal(pgStage.suiteCount, POSTGRES_INTEGRATION_SUITES.length);
    assert.deepEqual(pgStage.suites, POSTGRES_INTEGRATION_SUITES);
    assert.equal(pgStage.dbPortPreference, DEFAULT_EXHAUSTIVE_DB_PORT);
    const gateStage = allPlan.stages.find((stage) => stage.id === "contract_gates");
    assert.equal(gateStage.gates.length, CONTRACT_GATE_SPECS.length);
    assert.match(formatKoreanReport(allPlan), /로컬 전수 검증 실행 계획/u);

    const cliDryRun = spawnSync(
      process.execPath,
      [CLI_PATH, "--postgres-only", "--dry-run", "--json", "--suites", `${HEALTH_SUITE},${AI_ADMISSION_SUITE}`],
      { encoding: "utf8" },
    );
    assert.equal(cliDryRun.status, 0, cliDryRun.stderr);
    const jsonPlan = JSON.parse(cliDryRun.stdout);
    assert.equal(jsonPlan.mode, "postgres-only");
    assert.equal(jsonPlan.dryRun, true);
    assert.equal(jsonPlan.stages.length, 1);
    assert.equal(jsonPlan.stages[0].suiteCount, 2);
    assert.deepEqual(jsonPlan.stages[0].suites, [HEALTH_SUITE, AI_ADMISSION_SUITE]);
    assert.equal(jsonPlan.stages[0].filtered, true);
  });

  it("--help는 종료 코드 0으로 한글 도움말을 출력한다", () => {
    const res = spawnSync(process.execPath, [CLI_PATH, "--help"], { encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /--postgres-only/u);
    assert.match(res.stdout, /--smoke-only/u);
    assert.match(res.stdout, /--dry-run/u);
    assert.match(res.stdout, /--timeout-ms.*SIGTERM/u);
  });

  it("스모크 단계 캡처 옵션은 시간 초과 시 graceful SIGTERM 유예 기간을 지정한다", () => {
    const opts = buildSmokeStageCaptureOptions({
      environment: { PATH: "/usr/bin" },
      postgresBinDir: null,
      timeoutMs: 120_000,
    });
    assert.equal(opts.timeoutMs, 360_000);
    assert.equal(opts.terminateGraceMs, SMOKE_STAGE_TERMINATE_GRACE_MS);
    assert.ok(opts.terminateGraceMs >= 5_000);
  });
});
