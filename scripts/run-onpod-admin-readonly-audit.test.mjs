import { suiteSource } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { ADMIN_BOARD_RELATIONS, ONPOD_ADMIN_DB_AUDIT_PREFIX } from "./onpod-admin-db-audit-payload.mjs";
import {
  formatAuditSummary, inspectCloudflareMetadata, parseOnpodAuditResult,
  parseOnpodAuditStatus, readAuditManifest, runOnpodAdminReadonlyAudit,
} from "./run-onpod-admin-readonly-audit.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const releaseSha = "a".repeat(40);
const secretFixture = "opk_unit_test_fixture_only";
const manifest = readAuditManifest();
const environment = (overrides = {}) => ({
  GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/main", GITHUB_SHA: releaseSha,
  RELEASE_SHA: releaseSha, ONPOD_DEPLOY_TOKEN: secretFixture, PATH: "/usr/bin", HOME: "/tmp",
  ...overrides,
});
const appStatus = (overrides = {}) => ({
  name: "toonstudio-api", state: "running", plan: "cpu_micro", free_tier: true,
  image: `ghcr.io/blue45f/toonspectrum-core-api:${releaseSha}`,
  previous_image: `onpod://toonspectrum-core-api:${"b".repeat(40)}`, ...overrides,
});
const paidAppStatus = (overrides = {}) => appStatus({
  plan: "pro", free_tier: false, shape: "single", always_on: true, sleeps_when_idle: false, ...overrides,
});
function dbReport(overrides = {}) {
  return {
    schemaVersion: 1, mode: "read-only", status: "ok", reason: null, runtime: { imageSha: releaseSha },
    database: { hostMatched: true, readOnly: true, rolledBack: true, connectionClosed: true, tls: null, role: null },
    migrations: {
      ledgerExists: true, entries: [], unknownRowsCount: 0, truncated: false, orderValid: true, integrity: "verified",
      comparisons: manifest.map(({ id }) => ({ id, status: Number(id.slice(0, 4)) <= 121 ? "applied" : "pending" })),
    },
    durableLockCount: 0, catalog: ADMIN_BOARD_RELATIONS.map((name) => ({ name, present: false })), ownership: [],
    ...overrides,
  };
}
const sentinel = (report = dbReport()) => `${ONPOD_ADMIN_DB_AUDIT_PREFIX}${JSON.stringify(report)}\n`;
function transport({ status = appStatus(), stdout = sentinel(), exitCode = 0, onCall } = {}) {
  return (executable, args, options) => {
    onCall?.(executable, args, options);
    if (executable === "git" && args[0] === "rev-parse") return { status: 0, stdout: `${releaseSha}\n` };
    if (executable === "git" && args[0] === "status") return { status: 0, stdout: "" };
    if (executable === "onpod" && args[0] === "app") return { status: 0, stdout: JSON.stringify(status) };
    if (executable === "onpod" && args[0] === "exec") return { status: exitCode, stdout, stderr: secretFixture };
    assert.fail("허용하지 않은 실행 명령");
  };
}

test("정본 전체 manifest의 순서·파일 집합·SQL 체크섬을 읽고 0122~0128을 포함한다", () => {
  assert.ok(manifest.length >= 128);
  assert.equal(manifest[121].id, "0122_admin_workspace");
  assert.equal(manifest[127].id, "0128_admin_business_plan_access");
  for (const [index, entry] of manifest.entries()) {
    assert.equal(Number(entry.id.slice(0, 4)), index + (index >= 178 ? 2 : 1));
    assert.match(entry.checksum, /^[a-f0-9]{64}$/u);
  }
  const root = mkdtempSync(resolve(tmpdir(), "admin-audit-manifest-"));
  try {
    mkdirSync(resolve(root, "scripts"));
    mkdirSync(resolve(root, "apps/api/src/platform/database/migrations"), { recursive: true });
    const paths = Array.from({ length: 128 }, (_, index) => `apps/api/src/platform/database/migrations/${String(index + 1).padStart(4, "0")}_fixture.sql`);
    for (const path of paths) writeFileSync(resolve(root, path), "SELECT 1;\n");
    const manifestPath = resolve(root, "scripts/production-database-migrations.manifest");
    writeFileSync(manifestPath, paths.join("\n"));
    const before = readAuditManifest(root);
    writeFileSync(resolve(root, paths[127]), "SELECT 2;\n");
    assert.notEqual(readAuditManifest(root)[127].checksum, before[127].checksum);
    for (const invalid of [[...paths].reverse(), [paths[0], ...paths.slice(0, -1)], [...paths.slice(0, -1), "../../unexpected.sql"]]) {
      writeFileSync(manifestPath, invalid.join("\n"));
      assert.throws(() => readAuditManifest(root), /MANIFEST_INVALID/u);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("앱 상태에서 고정 대상과 허용 값만 출력하고 문자열 false를 무료로 취급하지 않는다", () => {
  const result = parseOnpodAuditStatus(JSON.stringify(appStatus({
    free_tier: "false", privateValue: secretFixture, image: secretFixture, state: secretFixture,
  })));
  assert.equal(result.freeTier, null);
  assert.equal(result.image, null);
  assert.equal(result.state, "unknown");
  assert.ok(!JSON.stringify(result).includes(secretFixture));
  assert.throws(() => parseOnpodAuditStatus(JSON.stringify(appStatus({ name: "another-app" }))), /APP_STATUS_INVALID/u);
});

test("유료 플랜은 모델 별칭을 추측하지 않고 무료 필드 생략과 명시 null을 구분한다", () => {
  const status = paidAppStatus({ gpu_model: "cpu_medium" });
  delete status.free_tier;
  const absent = parseOnpodAuditStatus(JSON.stringify(status));
  assert.equal(absent.plan, "pro");
  assert.equal(absent.freeTier, null);
  assert.equal(absent.freeTierPresent, false);
  const explicitNull = parseOnpodAuditStatus(JSON.stringify({ ...status, free_tier: null }));
  assert.equal(explicitNull.freeTier, null);
  assert.equal(explicitNull.freeTierPresent, true);
  const unknown = parseOnpodAuditStatus(JSON.stringify({ ...status, plan: "cpu_medium" }));
  assert.equal(unknown.plan, "unknown");
});

test("sentinel 하나만 허용하며 원문·추가 필드·오류 텍스트를 버린다", () => {
  const report = dbReport({ privateValue: secretFixture });
  report.runtime.databaseUrl = secretFixture;
  const parsed = parseOnpodAuditResult(`CLI banner ${secretFixture}\n${sentinel(report)}${secretFixture}\n`, manifest);
  assert.equal(parsed.runtime.imageSha, releaseSha);
  assert.ok(!JSON.stringify(parsed).includes(secretFixture));
  assert.equal(parsed.migrations.comparisons[121].status, "pending");
  assert.equal(parsed.migrations.comparisons[120].status, "applied");
  assert.equal(parsed.migrations.orderValid, true);
  for (const invalid of [sentinel() + sentinel(), secretFixture, `${ONPOD_ADMIN_DB_AUDIT_PREFIX}{`, "x".repeat(1024 * 1024 + 1)]) {
    assert.throws(() => parseOnpodAuditResult(invalid, manifest), /EXEC_RESULT_INVALID/u);
  }
  for (const change of [
    { mode: "write" }, { reason: secretFixture }, { database: { ...report.database, readOnly: false } },
    { database: { ...report.database, rolledBack: false } },
    { catalog: [{ name: secretFixture, present: true }] },
    { ownership: [{ name: secretFixture, status: "observed", rowCount: 1 }] },
    { migrations: { ...report.migrations, comparisons: [{ id: secretFixture, status: "applied" }] } },
  ]) assert.throws(() => parseOnpodAuditResult(sentinel(dbReport(change)), manifest), /EXEC_RESULT_INVALID/u);
});

test("catalog와 원장·TLS·role 값은 고정 필드·타입으로 다시 투영한다", () => {
  const report = dbReport();
  report.database.tls = {
    enabled: true, authorized: false, hostnameMatches: false, configuredMode: "no-verify", protocol: "TLSv1.3",
    peerFingerprintSha256: "c".repeat(64), validFrom: "2026-01-01T00:00:00.000Z", validTo: secretFixture,
    channelBindingEnforced: true, migrationTransportVerified: true, limitation: secretFixture,
  };
  report.database.role = { ownsDatabase: true, superuser: false, configuredMode: "single-owner", username: secretFixture };
  report.catalog = [{
    name: "admin_workspace", present: true, kind: "r", rls: false, forceRls: false,
    ownedByCurrentRole: true, effectivePrivileges: { select: true, insert: true, extra: secretFixture },
    columns: [{ name: "id", present: true, type: "text", defaultExpression: secretFixture }],
    constraints: { count: 1, unvalidatedCount: 0, typeCounts: { c: 1 }, required: [{ name: "admin_workspace_state_check", present: true, validated: true, expression: secretFixture }] },
    triggers: { count: 0, unknownCount: 0, required: [] },
  }];
  report.migrations.entries = [{ id: manifest[0].id, checksum: "c".repeat(64), state: "applied", provenance: "adopted", releaseSha, appliedAt: "2026-01-01T00:00:00.000Z", error: secretFixture }];
  const parsed = parseOnpodAuditResult(sentinel(report), manifest);
  assert.equal(parsed.database.tls.migrationTransportVerified, false);
  assert.equal(parsed.database.tls.channelBindingEnforced, false);
  assert.equal(parsed.database.role.ownsDatabase, true);
  assert.equal(parsed.catalog[0].columns[0].type, "text");
  assert.ok(!JSON.stringify(parsed).includes(secretFixture));
  report.catalog[0].columns.push({ name: secretFixture, present: true });
  assert.throws(() => parseOnpodAuditResult(sentinel(report), manifest), /EXEC_RESULT_INVALID/u);
});

test("수동 main·동일 SHA·무인자·깨끗한 checkout 조건을 통과하기 전에는 운영 호출하지 않는다", async () => {
  for (const overrides of [
    { GITHUB_EVENT_NAME: "push" }, { GITHUB_REF: "refs/heads/feature" },
    { RELEASE_SHA: "short" }, { GITHUB_SHA: "b".repeat(40) },
  ]) {
    const result = await runOnpodAdminReadonlyAudit({ env: environment(overrides), argv: [], spawnImpl: () => assert.fail("명령 실행 금지") });
    assert.equal(result.status, "blocked");
  }
  const argumentsResult = await runOnpodAdminReadonlyAudit({ env: environment(), argv: ["--sql", "SELECT 1"], spawnImpl: () => assert.fail("명령 실행 금지") });
  assert.equal(argumentsResult.reason, "MANUAL_MAIN_ONLY");
  const dirtyResult = await runOnpodAdminReadonlyAudit({ env: environment(), argv: [], spawnImpl: (executable, args) => ({ status: 0, stdout: args[0] === "rev-parse" ? releaseSha : " M file" }) });
  assert.equal(dirtyResult.reason, "DIRTY_CHECKOUT");
});

test("무료이며 실행 중인 앱에만 고정 stdin payload를 한 번 보내고 자식에 필요한 앱 토큰만 전달한다", async () => {
  const calls = [];
  const result = await runOnpodAdminReadonlyAudit({
    env: environment({ DATABASE_URL: secretFixture, ONPOD_API_ENV_JSON: secretFixture, UNRELATED_SECRET: secretFixture }), argv: [],
    spawnImpl: transport({ onCall: (executable, args, options) => calls.push({ executable, args, options }) }),
    fetchImpl: () => assert.fail("토큰 없는 CF 조회 금지"),
  });
  assert.equal(result.status, "ok");
  assert.equal(result.allowPaidRunningApp, false);
  assert.equal(result.cloudflare.status, "not-configured");
  const executions = calls.filter(({ args }) => args[0] === "exec");
  assert.equal(executions.length, 1);
  assert.deepEqual(executions[0].args, ["exec", "toonstudio-api", "--stdin", "--timeout", "40", "--", "node", "--max-old-space-size=64", "-"]);
  assert.match(executions[0].options.input, /BEGIN READ ONLY/u);
  assert.ok(!executions[0].options.input.includes(secretFixture));
  assert.equal(executions[0].options.timeout, 60_000);
  assert.equal(executions[0].options.shell, false);
  assert.equal(executions[0].options.env.ONPOD_TOKEN, secretFixture);
  for (const { executable, options } of calls) {
    for (const key of ["DATABASE_URL", "ONPOD_API_ENV_JSON", "UNRELATED_SECRET", "CLOUDFLARE_API_TOKEN", "ONPOD_DEPLOY_TOKEN"]) assert.ok(!(key in options.env));
    if (executable === "git") assert.ok(!("ONPOD_TOKEN" in options.env));
  }
  assert.ok(!formatAuditSummary(result).includes(secretFixture));
});

test("무료 여부 미확인·유료·절전 앱에는 exec을 보내지 않는다", async () => {
  for (const [status, reason] of [
    [appStatus({ free_tier: false }), "FREE_TIER_UNVERIFIED"],
    [appStatus({ free_tier: "true" }), "FREE_TIER_UNVERIFIED"],
    [appStatus({ free_tier: null }), "FREE_TIER_UNVERIFIED"],
    [appStatus({ state: "sleeping" }), "APP_NOT_RUNNING"],
  ]) {
    const result = await runOnpodAdminReadonlyAudit({ env: environment(), argv: [], spawnImpl: transport({ status, onCall: (_, args) => assert.notEqual(args[0], "exec") }) });
    assert.equal(result.reason, reason);
  }
  const missing = await runOnpodAdminReadonlyAudit({ env: environment({ ONPOD_DEPLOY_TOKEN: "" }), argv: [], spawnImpl: transport({ onCall: (executable) => assert.notEqual(executable, "onpod") }) });
  assert.equal(missing.reason, "APP_TOKEN_UNAVAILABLE");
});

test("유료 진단 opt-in은 정확한 문자열 true만 허용하고 기본 무료 경계를 유지한다", async () => {
  for (const optIn of [undefined, "false", "TRUE", " true", "true ", "1", "yes", true, 1, null]) {
    for (const freeTierPresent of [false, true]) {
      const status = paidAppStatus();
      if (!freeTierPresent) delete status.free_tier;
      const result = await runOnpodAdminReadonlyAudit({
        env: environment({ ONPOD_AUDIT_ALLOW_PAID_RUNNING_APP: optIn }), argv: [],
        spawnImpl: transport({ status, onCall: (_, args) => assert.notEqual(args[0], "exec") }),
      });
      assert.equal(result.status, "blocked");
      assert.equal(result.reason, "FREE_TIER_UNVERIFIED");
      assert.equal(result.allowPaidRunningApp, false);
    }
  }
});

test("명시 허용한 실행 중 유료 앱은 고정 읽기 전용 진단만 한 번 실행한다", async () => {
  for (const plan of ["hobby", "standard", "pro", "business"]) {
    for (const freeTierPresent of [false, true]) {
      const calls = [];
      const status = paidAppStatus({ plan });
      if (!freeTierPresent) delete status.free_tier;
      const result = await runOnpodAdminReadonlyAudit({
        env: environment({ ONPOD_AUDIT_ALLOW_PAID_RUNNING_APP: "true", DATABASE_URL: secretFixture }), argv: [],
        spawnImpl: transport({ status, onCall: (executable, args, options) => calls.push({ executable, args, options }) }),
        fetchImpl: () => assert.fail("토큰 없는 CF 조회 금지"),
      });
      assert.equal(result.status, "ok");
      assert.equal(result.allowPaidRunningApp, true);
      assert.equal(result.app.plan, plan);
      assert.equal(result.app.freeTier, freeTierPresent ? false : null);
      assert.equal(result.app.freeTierPresent, freeTierPresent);
      assert.equal(result.app.shape, "single");
      assert.equal(result.app.alwaysOn, true);
      assert.equal(result.app.sleepsWhenIdle, false);
      assert.deepEqual(calls.filter(({ executable }) => executable === "onpod").map(({ args }) => args), [
        ["app", "status", "toonstudio-api", "--json"],
        ["exec", "toonstudio-api", "--stdin", "--timeout", "40", "--", "node", "--max-old-space-size=64", "-"],
      ]);
      const execution = calls.find(({ args }) => args[0] === "exec");
      assert.match(execution.options.input, /BEGIN READ ONLY/u);
      assert.ok(!execution.options.input.includes(secretFixture));
      assert.equal(execution.options.timeout, 60_000);
      assert.equal(execution.options.shell, false);
      assert.equal(execution.options.env.ONPOD_TOKEN, secretFixture);
      for (const { options } of calls) {
        assert.ok(!("ONPOD_AUDIT_ALLOW_PAID_RUNNING_APP" in options.env));
        assert.ok(!("DATABASE_URL" in options.env));
      }
      assert.ok(!formatAuditSummary(result).includes(secretFixture));
    }
  }
});

test("유료 opt-in도 미확인 플랜·명시된 비정상 무료 필드·모순된 무료 상태를 허용하지 않는다", async () => {
  const statuses = [
    ...[null, "false", "true", true, 0, 1, {}, []].map((free_tier) => paidAppStatus({ free_tier })),
    ...["unknown", "future-paid", "cpu_medium", undefined].map((plan) => paidAppStatus({ plan })),
    appStatus({ plan: "unknown", free_tier: true }),
    appStatus({ plan: "cpu_micro", free_tier: false }),
    appStatus({ plan: "free", free_tier: null }),
  ];
  for (const status of statuses) {
    const result = await runOnpodAdminReadonlyAudit({
      env: environment({ ONPOD_AUDIT_ALLOW_PAID_RUNNING_APP: "true" }), argv: [],
      spawnImpl: transport({ status, onCall: (_, args) => assert.notEqual(args[0], "exec") }),
    });
    assert.equal(result.status, "blocked");
    assert.equal(result.reason, "APP_PLAN_UNVERIFIED");
    assert.equal(result.audit, null);
  }
});

test("유료 opt-in은 단일 상시 가동 설정이 엄격히 확인된 경우에만 실행한다", async () => {
  const overrides = [
    ...["multi", "autoscale", "unknown", undefined, null].map((shape) => ({ shape })),
    ...[false, "true", "false", undefined, null, 1].map((always_on) => ({ always_on })),
    ...[true, "false", "true", undefined, null, 0].map((sleeps_when_idle) => ({ sleeps_when_idle })),
  ];
  for (const override of overrides) {
    const result = await runOnpodAdminReadonlyAudit({
      env: environment({ ONPOD_AUDIT_ALLOW_PAID_RUNNING_APP: "true" }), argv: [],
      spawnImpl: transport({ status: paidAppStatus(override), onCall: (_, args) => assert.notEqual(args[0], "exec") }),
    });
    assert.equal(result.status, "blocked");
    assert.equal(result.reason, "APP_PLAN_UNVERIFIED");
    assert.equal(result.audit, null);
  }
});

test("유료 opt-in은 절전·중지·기동 중 앱을 깨우거나 실행하지 않는다", async () => {
  for (const state of ["sleeping", "stopped", "starting", "pending", "deploying", "failed", "error", "unknown"]) {
    const status = paidAppStatus({ state });
    delete status.free_tier;
    const result = await runOnpodAdminReadonlyAudit({
      env: environment({ ONPOD_AUDIT_ALLOW_PAID_RUNNING_APP: "true" }), argv: [],
      spawnImpl: transport({ status, onCall: (_, args) => assert.notEqual(args[0], "exec") }),
    });
    assert.equal(result.status, "blocked");
    assert.equal(result.reason, "APP_NOT_RUNNING");
  }
});

test("앱 상태 명령 실패는 허용된 종료 메타데이터만 남기고 DB 실행을 막는다", async () => {
  const cases = [
    ...["ENOENT", "EACCES", "EPERM", "ETIMEDOUT", "ENOBUFS"].map((code) => [
      { status: null, error: Object.assign(new Error(secretFixture), { code }) },
      { exitCode: null, signal: null, spawnErrorCode: code },
    ]),
    [{ status: 2 }, { exitCode: 2, signal: null, spawnErrorCode: null }],
    [{ status: null, signal: "SIGTERM" }, { exitCode: null, signal: "SIGTERM", spawnErrorCode: null }],
    [{ status: -1, signal: secretFixture, error: { code: secretFixture } }, { exitCode: null, signal: "unknown", spawnErrorCode: "unknown" }],
  ];
  for (const [failed, expected] of cases) {
    const result = await runOnpodAdminReadonlyAudit({ env: environment(), argv: [], spawnImpl: (executable, args, options) => {
      assert.notEqual(args[0], "exec");
      if (executable === "onpod") return { ...failed, stdout: secretFixture, stderr: secretFixture };
      return transport()(executable, args, options);
    } });
    assert.equal(result.reason, "APP_STATUS_UNAVAILABLE");
    assert.deepEqual(result.appStatusFailure, expected);
    assert.equal(result.app, null);
    assert.equal(result.audit, null);
    assert.ok(!formatAuditSummary(result).includes(secretFixture));
  }
  const thrown = await runOnpodAdminReadonlyAudit({ env: environment(), argv: [], spawnImpl: (executable, args, options) => {
    if (executable === "onpod") throw Object.assign(new Error(secretFixture), { code: "ENOENT" });
    return transport()(executable, args, options);
  } });
  assert.deepEqual(thrown.appStatusFailure, { exitCode: null, signal: null, spawnErrorCode: "ENOENT" });
  assert.ok(!formatAuditSummary(thrown).includes(secretFixture));
});

test("실패한 exec·예외·부분 결과의 원문 오류를 노출하거나 성공으로 보고하지 않는다", async () => {
  for (const spawnImpl of [
    transport({ stdout: secretFixture, exitCode: 1 }),
    transport({ exitCode: 1 }),
    transport({ stdout: sentinel({ schemaVersion: 1, mode: "read-only", status: "error", reason: "AUDIT_PAYLOAD_FAILED" }), exitCode: 1 }),
    (executable, args, options) => { if (executable === "onpod") throw new Error(secretFixture); return transport()(executable, args, options); },
  ]) {
    const result = await runOnpodAdminReadonlyAudit({ env: environment(), argv: [], spawnImpl });
    assert.notEqual(result.status, "ok");
    assert.ok(!formatAuditSummary(result).includes(secretFixture));
    if (result.audit?.migrations) {
      assert.notEqual(result.audit.status, "ok");
      assert.equal(result.audit.migrations.integrity, "unknown");
      assert.equal(result.audit.migrations.orderValid, null);
      assert.ok(result.audit.migrations.comparisons.every(({ status }) => status === "unknown"));
    }
  }
  const partial = parseOnpodAuditResult(sentinel(dbReport({ status: "error", reason: "ROLLBACK_UNCONFIRMED" })), manifest);
  assert.equal(partial.migrations.integrity, "unknown");
  assert.equal(partial.migrations.orderValid, null);
  assert.ok(partial.migrations.comparisons.every(({ status }) => status === "unknown"));
});

test("Cloudflare 토큰이 없으면 호출하지 않고 있으면 고정된 Worker GET 메타데이터만 읽는다", async () => {
  const absent = await inspectCloudflareMetadata({}, () => assert.fail("토큰 없는 조회 금지"));
  assert.equal(absent.tokenConfigured, false);
  const accountId = "d".repeat(32);
  const uuid = "12345678-1234-1234-1234-123456789abc";
  const calls = [];
  const observed = await inspectCloudflareMetadata({ CLOUDFLARE_API_TOKEN: secretFixture, CLOUDFLARE_ACCOUNT_ID: accountId }, async (url, options) => {
    calls.push({ url, options });
    return { ok: true, text: async () => JSON.stringify({ success: true, result: url.endsWith("deployments")
      ? { deployments: [{ id: uuid, versions: [{ version_id: uuid }], private: secretFixture }] }
      : { bindings: [{ name: "RELEASE_SHA", type: "plain_text", text: releaseSha }, { name: "SECRET", text: secretFixture }] } }) };
  });
  assert.equal(observed.releaseSha, releaseSha);
  assert.deepEqual(observed.versionIds, [uuid]);
  assert.ok(!JSON.stringify(observed).includes(secretFixture));
  assert.deepEqual(calls.map(({ url }) => url), ["deployments", "settings"].map((suffix) => `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/toonspectrum-web/${suffix}`));
  for (const { options } of calls) { assert.equal(options.method, "GET"); assert.equal(options.redirect, "error"); assert.ok(!("body" in options)); }
  for (const fetchImpl of [async () => ({ ok: false, status: 403 }), async () => { throw new Error(secretFixture); }]) {
    const failure = await inspectCloudflareMetadata({ CLOUDFLARE_API_TOKEN: secretFixture, CLOUDFLARE_ACCOUNT_ID: accountId }, fetchImpl);
    assert.ok(["denied", "unavailable"].includes(failure.status));
    assert.ok(!JSON.stringify(failure).includes(secretFixture));
  }
});

test("workflow는 main 수동 실행·무료 표준 runner·단계별 secret 주입만 허용한다", () => {
  const source = suiteSource("onpod-admin-readonly-audit");
  const trigger = source.split("on:\n")[1].split("\npermissions:")[0];
  assert.match(trigger, /^ {2}workflow_dispatch:/mu);
  assert.doesNotMatch(trigger, /^ {2}(?:push|pull_request|pull_request_target|workflow_run|schedule):/mu);
  // 통합 operations 워크플로의 수동 입력은 스위트 공용 `target`·`url`·`phase_minutes`와 이 감사의 두 입력뿐이다.
  assert.deepEqual([...trigger.matchAll(/^ {6}([a-z_]+):$/gmu)].map((match) => match[1]),
    ["target", "url", "phase_minutes", "release_sha", "allow_paid_running_app"]);
  assert.match(trigger, /^ {10}- onpod-admin-readonly-audit$/mu);
  assert.match(trigger, /allow_paid_running_app:\n {8}description: "?[^"\n]+"?\n {8}required: false\n {8}type: boolean\n {8}default: false/u);
  assert.match(source, /if: \$\{\{ contains\(fromJSON\(needs\.select\.outputs\.jobs\), 'onpod-admin-readonly-audit'\) && \(github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'\) \}\}/u);
  assert.match(source, /permissions:\n {2}contents: read\n/u);
  assert.match(source, /runs-on: ubuntu-24\.04\n/u);
  assert.match(source, /timeout-minutes: 10\n/u);
  assert.match(source, /environment: production-deploy\n/u);
  assert.match(source, /persist-credentials: false/u);
  assert.match(source, /fetch-depth: 1\n/u);
  assert.match(source, /filter: blob:none\n/u);
  assert.match(source, /sparse-checkout-cone-mode: false\n/u);
  const checkoutPaths = [];
  for (const line of source.split("          sparse-checkout: |\n")[1].split("\n")) {
    if (!line.trim().startsWith("/")) break;
    checkoutPaths.push(line.trim());
  }
  assert.deepEqual(checkoutPaths, [
    "/.github/workflows/operations.yml",
    "/.github/ci/operations.suites.json",
    "/scripts/lib/ci-suite-source.mjs",
    "/scripts/run-onpod-admin-readonly-audit.mjs",
    "/scripts/run-onpod-admin-readonly-audit.test.mjs",
    "/scripts/onpod-admin-db-audit-payload.mjs",
    "/scripts/onpod-admin-db-audit-payload.test.mjs",
    "/scripts/production-database-migrations.manifest",
    "/apps/api/src/platform/database/migrations/",
  ]);
  assert.match(source, /package-manager-cache: false/u);
  assert.match(source, /node --test scripts\/onpod-admin-db-audit-payload\.test\.mjs scripts\/run-onpod-admin-readonly-audit\.test\.mjs/u);
  assert.match(source, /git fetch --no-tags --depth=1 --filter=blob:none origin main/u);
  assert.match(source, /git rev-parse FETCH_HEAD/u);
  const steps = source.split(/^ {6}- /mu);
  const cliInstall = steps.find((step) => step.includes("Install pinned official onpod CLI without production secrets"));
  assert.ok(cliInstall);
  assert.match(cliInstall, /timeout-minutes: 2/u);
  assert.match(cliInstall, /\[\[ "\$\(uname -s\)" != "Linux" \|\| "\$\(uname -m\)" != "x86_64" \]\]/u);
  assert.match(cliInstall, /https:\/\/github\.com\/onpod\/homebrew-onpod\/releases\/download\/v0\.7\.159\/onpod-linux-amd64/u);
  assert.match(cliInstall, /2467eadf9c7d7309a2cec9d4031c635a7b5261e5928e14282e11f7b3737e5153/u);
  assert.match(cliInstall, /curl --fail --silent --show-error --location/u);
  assert.match(cliInstall, /--proto '=https' --proto-redir '=https'/u);
  assert.match(cliInstall, /--connect-timeout 10 --max-time 45/u);
  assert.match(cliInstall, /--retry 1 --retry-delay 2 --retry-max-time 90/u);
  assert.match(cliInstall, /trap 'rm -f "\$cli_download"' EXIT/u);
  assert.match(cliInstall, /if ! curl [\s\S]*?onpod-linux-amd64'; then\n[\s\S]*?exit 1\n {10}fi/u);
  assert.match(cliInstall, /if ! printf .*sha256sum --check --status; then\n[\s\S]*?exit 1\n {10}fi/u);
  assert.ok(cliInstall.indexOf("sha256sum --check --status") < cliInstall.indexOf('chmod 0755 "$cli_download"'));
  assert.ok(cliInstall.indexOf('chmod 0755 "$cli_download"') < cliInstall.indexOf('mv "$cli_download" "$cli_dir/onpod"'));
  assert.ok(cliInstall.indexOf('mv "$cli_download" "$cli_dir/onpod"') < cliInstall.indexOf('echo "$cli_dir" >> "$GITHUB_PATH"'));
  assert.doesNotMatch(cliInstall, /npm install|--insecure|secrets\.|ONPOD_TOKEN|ONPOD_DEPLOY_TOKEN/u);
  const cliPreflight = steps.find((step) => step.includes("Verify pinned CLI before production credentials"));
  assert.ok(cliPreflight);
  assert.match(cliPreflight, /timeout-minutes: 1/u);
  assert.match(cliPreflight, /version="\$\(onpod --version\)"/u);
  assert.match(cliPreflight, /\[\[ "\$version" == "onpod 0\.7\.159" \]\]/u);
  assert.match(cliPreflight, /onpod app status --help >\/dev\/null/u);
  assert.match(cliPreflight, /onpod exec --help >\/dev\/null/u);
  assert.doesNotMatch(cliPreflight, /secrets\.|ONPOD_TOKEN|ONPOD_DEPLOY_TOKEN/u);
  assert.ok(steps.indexOf(cliInstall) < steps.indexOf(cliPreflight));
  const secretSteps = steps.filter((step) => /\$\{\{ secrets\./u.test(step));
  assert.equal(secretSteps.length, 1);
  assert.ok(steps.indexOf(cliPreflight) < steps.indexOf(secretSteps[0]));
  assert.match(secretSteps[0], /run: node scripts\/run-onpod-admin-readonly-audit\.mjs/u);
  assert.match(secretSteps[0], /ONPOD_AUDIT_ALLOW_PAID_RUNNING_APP: \$\{\{ inputs\.allow_paid_running_app \}\}/u);
  assert.deepEqual([...secretSteps[0].matchAll(/secrets\.([A-Z_]+)/gu)].map((match) => match[1]), ["ONPOD_DEPLOY_TOKEN", "CLOUDFLARE_API_TOKEN"]);
  assert.doesNotMatch(source, /actions\/(?:cache|upload-artifact|download-artifact)|pnpm install|ONPOD_API_ENV_JSON|DATABASE_URL|\b(?:app update|app rollback|db create|attach-db)\b/u);
});

test("TOONSTUDIO_ONPOD_DB_OPS_RUNNER=rust는 순수 JSON stdin과 Rust db-ops subcommand로 실행하고 잘못된 값은 차단한다", async () => {
  const calls = [];
  const rustReport = dbReport();
  rustReport.database.tls = {
    enabled: true, authorized: false, protocol: null, peerFingerprintSha256: "d".repeat(64),
    validFrom: null, validTo: null, hostnameMatches: null, configuredMode: "no-verify",
    channelBindingEnforced: false, migrationTransportVerified: false,
    limitation: "EXISTING_RUNTIME_CONNECTION_ONLY_NOT_MIGRATION_TLS_PROOF",
    certObservation: "rustls-unverified-peer",
  };
  const ok = await runOnpodAdminReadonlyAudit({
    env: environment({ TOONSTUDIO_ONPOD_DB_OPS_RUNNER: "rust" }), argv: [],
    spawnImpl: transport({ stdout: sentinel(rustReport), onCall: (exe, args, options) => calls.push({ exe, args, options }) }),
    fetchImpl: () => assert.fail("토큰 없는 CF 조회 금지"),
  });
  assert.equal(ok.status, "ok");
  assert.equal(ok.audit.database.tls.peerFingerprintSha256, "d".repeat(64));
  const execution = calls.find(({ args }) => args[0] === "exec");
  assert.deepEqual(execution.args, [
    "exec", "toonstudio-api", "--stdin", "--timeout", "40", "--",
    "/usr/local/bin/toonstudio-core-api-server", "db-ops", "admin-readonly-audit",
  ]);
  const parsedInput = JSON.parse(execution.options.input);
  assert.equal(parsedInput.expectedMigrations.length, manifest.length);
  assert.deepEqual(parsedInput.expectedRelations, ADMIN_BOARD_RELATIONS);
  assert.ok(!("TOONSTUDIO_ONPOD_DB_OPS_RUNNER" in execution.options.env));

  const bad = await runOnpodAdminReadonlyAudit({
    env: environment({ TOONSTUDIO_ONPOD_DB_OPS_RUNNER: "invalid" }), argv: [],
    spawnImpl: transport({ onCall: (_, args) => assert.notEqual(args[0], "exec") }),
  });
  assert.equal(bad.status, "blocked");
  assert.equal(bad.reason, "PAYLOAD_INVALID");
});
