import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const hook = fileURLToPath(new URL("../.husky/pre-push", import.meta.url));
const harness = fileURLToPath(new URL("./agent-harness.mjs", import.meta.url));

function runHook({ failure = "", baseMissing = false, changedAuditPath = "", heapOverride = "", fullTypecheck = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "toonstudio-push-order-"));
  try {
    const log = join(directory, "calls");
    const record = 'printf "%s\\n" "$*" >> "$CALLS"';
    const fail = 'if [ -n "$FAIL_AT" ]; then case "$*" in *"$FAIL_AT"*) exit 17;; esac; fi';
    const mock = (name, lines) => writeFileSync(join(directory, name),
      ["#!/bin/sh", record, ...lines].join("\n") + "\n", { mode: 0o755 });
    mock("pnpm", [
      'if [ "$*" = "run harness:verify --pre-push" ]; then exec "$REAL_NODE" "$HARNESS" verify --pre-push; fi',
      'if [ "$*" = "run typecheck" ] && [ "$NODE_OPTIONS" != "--max-old-space-size=12288" ]; then exit 23; fi',
      'if [ "$1 $2" = "run typecheck:web" ] && [ "$TOONSTUDIO_TYPECHECK_AUTO_TUNE" != "0" ]; then exit 24; fi',
      fail,
    ]);
    mock("node", [fail]);
    mock("git", [
      'if [ "$1" = "rev-parse" ]; then exit "$BASE_MISSING"; fi',
      'if [ "$1" = "diff" ] && [ -n "$AUDIT_PATH" ]; then printf "%s\\n" "$AUDIT_PATH"; fi',
    ]);
    const result = spawnSync("sh", [hook], {
      cwd: directory,
      env: {
        ...process.env, PATH: `${directory}:${process.env.PATH}`,
        CALLS: log, REAL_NODE: process.execPath, HARNESS: harness, FAIL_AT: failure,
        PRE_PUSH_BASE: "refs/heads/comparison", BASE_MISSING: baseMissing ? "1" : "0", AUDIT_PATH: changedAuditPath,
        TOONSTUDIO_TYPECHECK_HEAP_MB: heapOverride,
        TOONSTUDIO_PRE_PUSH_FULL_TYPECHECK: fullTypecheck ? "1" : "0",
      },
      encoding: "utf8",
    });
    const calls = readFileSync(log, "utf8").trim().split("\n");
    assert.deepEqual(calls.filter((call) => call.includes("harness:verify")), ["run harness:verify --pre-push"]);
    return { status: result.status, calls, diagnostic: result.stdout + result.stderr };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

for (const failure of ["validate:architecture", "lint-changed.mjs", "secretlint-files.mjs", "typecheck-shards.mjs --changed-only", ""]) {
  test(`푸시 훅의 실행 순서와 종료 코드 · ${failure || "전체 성공"}`, () => {
    const result = runHook({ failure });
    assert.equal(result.status, failure ? 17 : 0, result.diagnostic);
    const { calls } = result;
    const preflight = "--test scripts/agent-harness.test.mjs scripts/check-security-regressions.test.mjs scripts/verify-ui-ux-contracts.test.mjs scripts/run-changed-unit-tests.test.mjs";
    const preflightIndex = calls.indexOf(preflight);
    assert.ok(preflightIndex >= 1, `preflight가 harness:verify 이후에 실행되어야 합니다: ${JSON.stringify(calls)}`);
    assert.deepEqual(calls.slice(preflightIndex, preflightIndex + 4), [preflight, "scripts/verify-pnpm-lockfile.mjs", "scripts/check-security-regressions.mjs --all", "rev-parse --verify --quiet refs/heads/comparison"]);
    const webChanged = "scripts/typecheck-shards.mjs --changed-only --base=refs/heads/comparison";
    const count = calls.filter((call) => call === webChanged).length;
    if (failure && failure !== "typecheck-shards.mjs --changed-only") {
      assert.equal(count, 0);
    } else {
      assert.equal(count, 1);
      for (const check of ["validate:architecture", "lint-changed.mjs", "secretlint-files.mjs"]) {
        const index = calls.findIndex((call) => call.includes(check));
        assert.ok(index >= 0 && index < calls.indexOf(webChanged));
      }
      assert.ok(calls.indexOf("scripts/verify-workspace-package-links.mjs") < calls.indexOf(webChanged));
    }
    assert.equal(calls.includes("scripts/run-changed-unit-tests.mjs --base=refs/heads/comparison"), !failure);
    assert.ok(!calls.includes("run audit:security") && !calls.includes("run audit:licenses"));
  });
}

test("TOONSTUDIO_PRE_PUSH_FULL_TYPECHECK=1 지정 시 전체 typecheck를 12288MB 상한으로 실행한다", () => {
  const result = runHook({ fullTypecheck: true });
  assert.equal(result.status, 0, result.diagnostic);
  assert.equal(result.calls.filter((call) => call === "run typecheck").length, 1);
  assert.equal(result.calls.some((call) => call.includes("--changed-only")), false);
});

test("기준 ref가 없으면 전체 시크릿을 검사하고 구조·타입·변경 단위 검사를 유지한다", () => {
  const { calls, status, diagnostic } = runHook({ baseMissing: true });
  assert.equal(status, 0, diagnostic);
  for (const call of ["run validate:architecture", "scripts/lint-changed.mjs", "run quality:secrets", "run typecheck", "scripts/run-changed-unit-tests.mjs"]) {
    assert.equal(calls.filter((entry) => entry === call).length, 1);
  }
  assert.ok(!calls.some((call) => call.includes("--base=")));
});

test("커밋 범위의 의존성·WASM 변경은 타입·단위 검사 뒤 보안·라이선스 감사를 거친다", () => {
  const result = runHook({ changedAuditPath: "packages/studio-hokusai-wasm/src/lib.rs" });
  assert.equal(result.status, 0, result.diagnostic);
  assert.deepEqual(result.calls.slice(-4), [
    "scripts/run-changed-unit-tests.mjs --base=refs/heads/comparison",
    "diff --name-only refs/heads/comparison...HEAD -- package.json pnpm-lock.yaml packages/studio-hokusai-wasm",
    "run audit:security", "run audit:licenses",
  ]);
});

test("문서 전용 푸시는 구조·린트·시크릿 검사를 유지하되 불필요한 전체 typecheck를 생략한다", () => {
  const result = runHook({ changedAuditPath: "docs/operations/agent-harness.md" });
  assert.equal(result.status, 0, result.diagnostic);
  assert.ok(result.calls.includes("run validate:architecture"));
  assert.ok(result.calls.includes("scripts/lint-changed.mjs --base=refs/heads/comparison"));
  assert.ok(result.calls.includes("scripts/secretlint-files.mjs --base=refs/heads/comparison"));
  assert.equal(result.calls.includes("run typecheck"), false);
  assert.equal(result.calls.some((call) => call.includes("--changed-only")), false);
  assert.match(result.diagnostic, /문서 전용 푸시로 전체 typecheck를 생략/u);

  // tsconfig.json에 포함되는 .mts 파일은 docs 아래에 있더라도 타입 검사를 유지한다.
  const mtsResult = runHook({ changedAuditPath: "docs/tool.mts" });
  assert.equal(mtsResult.status, 0, mtsResult.diagnostic);
  assert.equal(mtsResult.calls.includes("scripts/typecheck-shards.mjs --changed-only --base=refs/heads/comparison"), true);
});

test("API 무관 프런트엔드 전용 푸시는 변경 범위 웹 타입 검사만 유지하고 API 타입 검사를 생략한다", () => {
  const webOnly = runHook({ changedAuditPath: "apps/web/src/domains/creator/sample.ts" });
  assert.equal(webOnly.status, 0, webOnly.diagnostic);
  assert.equal(webOnly.calls.includes("scripts/typecheck-shards.mjs --changed-only --base=refs/heads/comparison"), true);
  assert.equal(webOnly.calls.includes("--filter @webtoon-nest/api run typecheck"), false);
  assert.match(webOnly.diagnostic, /@webtoon-nest\/api 타입 검사를 생략/u);

  for (const apiPath of ["apps/api/src/main.ts", "packages/contracts/src/index.ts", "scripts/admin-database-contract.mjs", "tsconfig.json", "crates/tooling/helper.ts", "crates/tooling/Widget.jsx", "crates/tooling/HELPER.TS", "crates/tooling/config.JSON"]) {
    const result = runHook({ changedAuditPath: apiPath });
    assert.equal(result.status, 0, `${apiPath}: ${result.diagnostic}`);
    assert.equal(result.calls.includes("--filter @webtoon-nest/api run typecheck"), true, apiPath);
  }

  for (const nonApiPath of ["crates/toonstudio-core-api/src/main.rs", "deploy/core-api/Dockerfile", "deploy/core-api/entrypoint.sh"]) {
    const result = runHook({ changedAuditPath: nonApiPath });
    assert.equal(result.status, 0, `${nonApiPath}: ${result.diagnostic}`);
    assert.equal(result.calls.includes("--filter @webtoon-nest/api run typecheck"), false, nonApiPath);
    assert.match(result.diagnostic, /@webtoon-nest\/api 타입 검사를 생략/u, nonApiPath);
  }
});

for (const failure of ["", "run typecheck:web", "@webtoon-nest/api run typecheck"]) {
  test(`명시 힙을 전달해도 전체 Web/API 검사 순서와 실패 차단을 유지한다 · ${failure || "전체 성공"}`, () => {
    const result = runHook({ heapOverride: "16384", failure });
    assert.equal(result.status, failure ? 17 : 0, result.diagnostic);
    const { calls } = result;
    const links = "scripts/verify-workspace-package-links.mjs";
    const web = "run typecheck:web --heap-mb 16384 --worker-concurrency 1";
    const api = "--filter @webtoon-nest/api run typecheck";
    const unit = "scripts/run-changed-unit-tests.mjs --base=refs/heads/comparison";
    assert.equal(calls.filter((call) => call === links).length, 1);
    assert.equal(calls.filter((call) => call === web).length, 1);
    assert.equal(calls.includes("run typecheck"), false);
    for (const quick of ["validate:architecture", "lint-changed.mjs", "secretlint-files.mjs"]) {
      assert.ok(calls.findIndex((call) => call.includes(quick)) < calls.indexOf(links));
    }
    assert.ok(calls.indexOf(links) < calls.indexOf(web));
    if (failure === "run typecheck:web") {
      assert.equal(calls.includes(api), false);
    } else {
      assert.equal(calls.filter((call) => call === api).length, 1);
      assert.ok(calls.indexOf(web) < calls.indexOf(api));
    }
    assert.equal(calls.includes(unit), !failure);
    if (!failure) assert.ok(calls.indexOf(api) < calls.indexOf(unit));
  });
}
