import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resolveFullWebNativeCommand } from "./typecheck-native-command.mjs";
import { runTsgoTypecheck } from "./typecheck-tsgo-engine.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const pinnedCi = { CI: "true", GITHUB_ACTIONS: "true", TOONSTUDIO_TSGO_PINNED_STABLE: "1" };

test("기본 CI, 변경 범위, 별도 프로젝트와 명시적 도구 지정은 기존 경로를 유지한다", () => {
  const resolvePreview = () => "/test/tsgo";
  for (const [scope, env] of [
    ["changed-only", {}], ["full", { CI: "true" }], ["full", { GITHUB_ACTIONS: "true" }],
    ["full", { TOONSTUDIO_TSGO_BIN: "/another/tsgo" }],
    ["changed-only", pinnedCi], ["full", { ...pinnedCi, TOONSTUDIO_TSGO_PINNED_STABLE: "0" }],
  ]) {
    assert.deepEqual(resolveFullWebNativeCommand({ scope, env, resolvePreview }), { executable: "/test/tsgo" });
  }
  assert.deepEqual(resolveFullWebNativeCommand({
    scope: "full", project: "/custom/tsconfig.json", env: {}, resolvePreview,
  }), { executable: "/test/tsgo" });
  assert.deepEqual(resolveFullWebNativeCommand({
    scope: "full", project: "/custom/tsconfig.json", env: pinnedCi, resolvePreview,
  }), { executable: "/test/tsgo" });
  assert.throws(() => resolveFullWebNativeCommand({
    scope: "full", env: { ...pinnedCi, TOONSTUDIO_TSGO_BIN: "/another/tsgo" }, resolvePreview,
  }), /동시에 지정/u);
  assert.throws(() => resolveFullWebNativeCommand({
    scope: "full", env: { TOONSTUDIO_TSGO_BIN: "" }, resolvePreview: () => null,
  }), /tsgo 실행 파일/u);
});

test("고정 버전 누락·불일치는 차단하고 새 버전은 보고서에서 구분한다", (context) => {
  const repositoryRoot = mkdtempSync(join(tmpdir(), "toon-native-command-"));
  (context.onTestFinished ?? context.after).call(context, () => rmSync(repositoryRoot, { recursive: true, force: true }));
  const workspace = join(repositoryRoot, "tools/typescript-native");
  const packageRoot = join(workspace, "node_modules/typescript");
  const entrypoint = join(packageRoot, "bin/tsc");
  const resolveCommand = (env = {}) => resolveFullWebNativeCommand({ scope: "full", env, repositoryRoot });
  assert.throws(resolveCommand, /찾을 수 없습니다/u);
  assert.throws(() => resolveCommand(pinnedCi), /찾을 수 없습니다/u);
  mkdirSync(join(packageRoot, "bin"), { recursive: true });
  writeFileSync(entrypoint, "");
  const writePin = (version) => writeFileSync(
    join(workspace, "package.json"), JSON.stringify({ devDependencies: { typescript: version } }),
  );
  const writeInstalled = (version) => writeFileSync(
    join(packageRoot, "package.json"), JSON.stringify({ name: "typescript", version }),
  );
  writePin("7.1.2");
  writeInstalled("7.0.0-dev.0");
  assert.throws(resolveCommand, /다릅니다/u);
  assert.throws(() => resolveCommand(pinnedCi), /다릅니다/u);
  const testVersion = (version) => {
    writePin(version);
    writeInstalled(version);
    const command = resolveCommand();
    assert.deepEqual(resolveCommand(pinnedCi), command);
    return runTsgoTypecheck({ project: join(repositoryRoot, "tsconfig.json") }, {
      ...command,
      spawnSyncFn: (exe, argv) => {
        assert.equal(exe, process.execPath);
        assert.equal(argv[0], entrypoint);
        assert.ok(argv.includes("--noEmit"));
        assert.ok(argv.includes("--singleThreaded") || argv.includes("--checkers"));
        return { status: 0 };
      },
    }).compiler;
  };
  assert.deepEqual(testVersion("7.1.2"), { kind: "native-stable", version: "7.1.2" });
  assert.deepEqual(testVersion("7.1.3"), { kind: "native-stable", version: "7.1.3" });

  const project = join(repositoryRoot, "tsconfig.json");
  const report = runTsgoTypecheck({ project }, {
    ...resolveCommand(pinnedCi), env: pinnedCi,
    spawnSyncFn: (_exe, args) => {
      assert.deepEqual(args.slice(0, 4), [entrypoint, "--project", project, "--noEmit"]);
      return { status: 1, stdout: "scene.ts(1,1): error TS2322: Type mismatch" };
    },
  });
  assert.equal(report.scope, "full");
  assert.equal(report.complete, false);
  assert.deepEqual(report.diagnostics.map(({ code }) => code), [2322]);
});
