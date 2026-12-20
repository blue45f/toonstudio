import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { resolveFullWebNativeCommand } from "./typecheck-native-command.mjs";
import { runTsgoTypecheck } from "./typecheck-tsgo-engine.mjs";

test("로컬 전체 검사만 안정판을 사용하며 다른 검사와 명시적 도구 지정은 유지한다", () => {
  const resolvePreview = () => "/test/tsgo";
  for (const [scope, env] of [
    ["changed-only", {}], ["full", { CI: "true" }], ["full", { GITHUB_ACTIONS: "true" }],
    ["full", { TOONSTUDIO_TSGO_BIN: "/another/tsgo" }],
  ]) {
    assert.deepEqual(resolveFullWebNativeCommand({ scope, env, resolvePreview }), { executable: "/test/tsgo" });
  }
  assert.deepEqual(resolveFullWebNativeCommand({
    scope: "full", project: "/custom/tsconfig.json", env: {}, resolvePreview,
  }), { executable: "/test/tsgo" });
  assert.throws(() => resolveFullWebNativeCommand({
    scope: "full", env: { TOONSTUDIO_TSGO_BIN: "" }, resolvePreview: () => null,
  }), /tsgo 실행 파일/u);
});

test("고정 버전 누락·불일치는 차단하고 새 버전은 보고서에서 구분한다", (context) => {
  const repositoryRoot = mkdtempSync(join(tmpdir(), "toon-native-command-"));
  context.after(() => rmSync(repositoryRoot, { recursive: true, force: true }));
  const workspace = join(repositoryRoot, "tools/typescript-native");
  const packageRoot = join(workspace, "node_modules/typescript");
  const entrypoint = join(packageRoot, "bin/tsc");
  const resolveCommand = () => resolveFullWebNativeCommand({ scope: "full", env: {}, repositoryRoot });
  assert.throws(resolveCommand, /찾을 수 없습니다/u);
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
  const testVersion = (version) => {
    writePin(version);
    writeInstalled(version);
    const command = resolveCommand();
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
});
