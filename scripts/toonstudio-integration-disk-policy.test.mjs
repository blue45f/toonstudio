import { suiteSource } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const read = (name) => suiteSource(name);
const integration = parse(read("toonstudio-integration"));
const core = parse(read("ci"));
const title = "체크아웃 전 미사용 SDK 정리와 디스크 여유 확인";

test("통합 작업은 검증된 Core SDK 정리의 안전 경계를 그대로 사용한다", () => {
  const job = integration.jobs.validate;
  assert.equal(job["runs-on"], "ubuntu-24.04");
  const index = job.steps.findIndex((s) => s.name === title);
  const checkout = job.steps.findIndex((s) => s.uses?.startsWith("actions/checkout@"));
  assert(index >= 0 && index < checkout);
  const cleanup = job.steps[index];
  const approved = core.jobs.build.steps.find((s) => s.name === title);
  assert.deepEqual(cleanup, approved, "기존 shell·환경 가드·삭제 경로·20GiB 경계를 모두 유지합니다.");
  assert.match(cleanup.run, /available_bytes < 21474836480/u);
});

test("디스크 정리는 통합 입력·시험·캐시·시간 제한을 축소하지 않는다", () => {
  const job = integration.jobs.validate;
  assert.equal(job["timeout-minutes"], 24);
  assert.equal(job.strategy["fail-fast"], false);
  const checkout = job.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
  assert(checkout.with["sparse-checkout"].split("\n").includes("apps/web/public"));
  assert.equal(checkout.with["persist-credentials"], false);
  const node = job.steps.find((s) => s.uses?.startsWith("actions/setup-node@"));
  assert.equal(node.with.cache, "pnpm");
  assert(job.steps.some((s) => s.run === "pnpm install --frozen-lockfile --prefer-offline"));
  assert(job.steps.some((s) => s.run === 'bash scripts/verify-toonstudio-integration.sh "${{ matrix.track }}"'));
  assert.doesNotMatch(read("toonstudio-integration"), /continue-on-error/u);
  assert.doesNotMatch(readFileSync(new URL("./verify-toonstudio-integration.sh", import.meta.url), "utf8"), /android|dotnet|sdkmanager|gradlew/iu);
});


test("브러시 build·browser는 Core와 같은 SDK 정리·20 GiB 게이트를 체크아웃 전에 사용한다", () => {
  const brush = parse(read("studio-brush-filter-stability"));
  const approved = core.jobs.build.steps.find((step) => step.name === title);
  for (const id of ["build", "browser"]) {
    const job = brush.jobs[id];
    assert.equal(job["runs-on"], "ubuntu-24.04");
    const cleanup = job.steps.findIndex((step) => step.name === title);
    const checkout = job.steps.findIndex((step) => step.uses?.startsWith("actions/checkout@"));
    assert(cleanup >= 0 && cleanup < checkout);
    assert.deepEqual(job.steps[cleanup], approved, `${id}: 기존 SDK 환경·경로·여유 검사를 보존합니다.`);
  }
});

test("브러시 디스크 보완은 전체 입력·산출물·matrix·검증을 유지하고 전후 측정만 더한다", () => {
  const source = read("studio-brush-filter-stability");
  const brush = parse(source), job = brush.jobs.browser;
  assert.deepEqual(job.strategy.matrix.suite, ["filters", "desktop", "long", "shapes", "mobile", "durability", "source"]);
  assert.equal(job.strategy["fail-fast"], false);
  assert.equal(job["timeout-minutes"], 100);
  assert.equal(brush.jobs.build["timeout-minutes"], 25);
  for (const id of ["build", "browser"]) {
    const checkout = brush.jobs[id].steps.find((step) => step.uses?.startsWith("actions/checkout@"));
    assert.equal(checkout.with?.["sparse-checkout"], undefined, "전체 원본·public 입력을 유지합니다.");
  }
  const download = job.steps.findIndex((step) => step.uses?.startsWith("actions/download-artifact@"));
  assert.deepEqual(job.steps[download].with, { name: "studio-stability-dist", path: "dist" });
  for (const offset of [-1, 1]) {
    const measurement = job.steps[download + offset];
    assert.match(measurement.name, /전체 빌드 산출물 수신 (?:전|후) 디스크·inode 사용량 기록/u);
    for (const command of ["df -P -B1", "df -Pi", "du -s -B1", "apps/web/public", "node_modules", "$RUNNER_TEMP"]) assert(measurement.run.includes(command));
    assert.doesNotMatch(measurement.run, /\brm\b|\bsudo\b|\bfind\b|\btruncate\b/u);
  }
  const artifact = brush.jobs.build.steps.find((step) => step.with?.name === "studio-stability-dist");
  assert.deepEqual(artifact.with, { name: "studio-stability-dist", path: "dist", "include-hidden-files": true, "retention-days": 1 });
  assert(job.steps.some(
    (step) => typeof step.run === "string"
      && step.run.includes("steps.playwright-cache.outputs.cache-hit")
      && step.run.includes("pnpm exec playwright install-deps chromium")
      && step.run.includes("pnpm exec playwright install --with-deps chromium"),
  ));
  assert(job.steps.some((step) => step.run === "pnpm run verify:studio-brushes"));
  assert(job.steps.some((step) => step.run === "test -s dist/.vite/manifest.json"));
  assert.doesNotMatch(source, /continue-on-error|[|][|] true/u);
});

test("UI 자산·셸 검사만 동일 설정으로 네이티브를 호출하고 실패를 전파한다", (context) => {
  const job = integration.jobs.validate;
  const checkout = job.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  assert(checkout.with["sparse-checkout"].split("\n").includes("tools/typescript-native"));
  const cache = job.steps.find((step) => step.id === "analysis-cache");
  for (const path of ["scripts/verify-toonstudio-integration.sh", "scripts/run-native-standalone-typecheck.mjs", "scripts/run-tsgo-guarded.mjs", "scripts/lib/typecheck-tsgo-engine.mjs", "tools/typescript-native/package.json", "pnpm-lock.yaml"]) {
    assert(cache.with.key.includes(path));
    assert(cache.with["restore-keys"].includes(path));
  }

  const scratch = mkdtempSync(join(tmpdir(), "toon-integration-typecheck-"));
  (context.onTestFinished ?? context.after).call(context, () => rmSync(scratch, { recursive: true, force: true }));
  mkdirSync(join(scratch, "scripts"));
  const receipt = join(scratch, "calls.jsonl");
  const record = String.raw`
    import { appendFileSync, readFileSync } from "node:fs";
    const args = process.argv.slice(2);
    const native = process.argv[1].endsWith("run-native-standalone-typecheck.mjs");
    const config = native ? args[0] : args[0] === "exec" && args[1] === "tsc" ? args[3] : null;
    appendFileSync(process.env.TYPECHECK_RECEIPT, JSON.stringify({
      native, args, config: config ? JSON.parse(readFileSync(config, "utf8")) : null,
      nodeOptions: process.env.NODE_OPTIONS,
    }) + "\n");
    if (native && args[0] === process.env.FAIL_TYPECHECK_CONFIG) process.exitCode = 17;
  `;
  // These fixtures only record the actual shell command/config; the standalone
  // compiler's separate test exercises real diagnostics and incremental cache.
  writeFileSync(join(scratch, "scripts/run-native-standalone-typecheck.mjs"), record);
  writeFileSync(join(scratch, "pnpm"), "#!/usr/bin/env node\n" + record, { mode: 0o755 });
  writeFileSync(join(scratch, "package.json"), '{"type":"module"}');
  const run = (track, fail = "") => {
    writeFileSync(receipt, "");
    const result = spawnSync("bash", [fileURLToPath(new URL("./verify-toonstudio-integration.sh", import.meta.url)), track], {
      cwd: scratch, encoding: "utf8", env: {
        ...process.env,
        PATH: scratch + ":" + process.env.PATH,
        TYPECHECK_RECEIPT: receipt, FAIL_TYPECHECK_CONFIG: fail,
      },
    });
    const calls = readFileSync(receipt, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
    assert(!readdirSync(scratch).some((name) => name.startsWith(".toonstudio-tsconfig-")));
    return { result, calls };
  };

  const { result, calls } = run("ui");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const native = calls.filter((call) => call.native);
  const expectedNative = [
    ["assets", [
      "apps/web/src/domains/creator/studio-shell/StudioAssetHubPage.tsx",
      "apps/web/src/domains/creator/studio-shell/StudioSeriesKitPanel.tsx",
    ]],
    ["shell", [
      "apps/web/src/domains/creator/studio-shell/StudioProjectIntegratedPage.tsx",
      "apps/web/src/domains/creator/studio-shell/StudioProjectShellPage.tsx",
      "apps/web/src/domains/creator/studio-shell/useStudioProjectWorkspace.ts",
    ]],
  ];
  assert.equal(native.length, expectedNative.length);
  for (const [index, [label, files]] of expectedNative.entries()) {
    assert.deepEqual(native[index].args, [`.toonstudio-tsconfig-ui-${label}.json`]);
    assert.deepEqual(native[index].config, {
      extends: "./tsconfig.json",
      compilerOptions: {
        allowJs: false, checkJs: false, incremental: true, noEmit: true, skipLibCheck: true,
        tsBuildInfoFile: `.cache/ci/toonstudio/ui-${label}.native.tsbuildinfo`,
      },
      include: ["apps/web/src/**/*.d.ts"], exclude: [],
      files: ["apps/web/src/vite-env.d.ts", ...files],
    });
  }
  const js = calls.filter((call) => !call.native && call.config);
  assert.equal(js.length, 6);
  assert(js.every((call) => call.nodeOptions === "--max-old-space-size=6144"
    && call.args[4] === "--pretty" && call.args[5] === "false"
    && !call.config.compilerOptions.tsBuildInfoFile.includes(".native.")));
  const coreRun = run("core");
  assert.equal(coreRun.result.status, 0, coreRun.result.stdout + coreRun.result.stderr);
  assert.deepEqual(coreRun.calls.filter((call) => call.native), []);
  assert.equal(coreRun.calls.filter((call) => call.config).length, 10);
  for (const [label, callCount] of [["assets", 2], ["shell", 6]]) {
    const config = `.toonstudio-tsconfig-ui-${label}.json`;
    const failed = run("ui", config);
    assert.equal(failed.result.status, 17);
    assert.equal(failed.calls.length, callCount, "native 실패 후 대체 검사나 lint/test를 실행하지 않습니다.");
    assert.equal(failed.calls.at(-1).native, true);
    assert.deepEqual(failed.calls.at(-1).args, [config]);
  }
});
