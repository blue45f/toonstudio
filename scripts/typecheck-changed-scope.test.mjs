import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { collectChangedTypecheckTargets } from "./lib/typecheck-changed-scope.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

function createTempRepoFixture(currentPackageJson) {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-typecheck-scope-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify(currentPackageJson, null, 2));
  writeFileSync(join(dir, "sample.ts"), "export const ok = 1;\n");
  return dir;
}

test("package.json의 scripts만 바뀐 경우 로컬 --changed-only는 전체 샤드 승격 없이 scoped를 유지한다", (t) => {
  const basePkg = {
    name: "fixture",
    type: "module",
    scripts: { build: "vite build" },
    dependencies: { react: "^19.0.0" },
  };
  const currentPkg = {
    ...basePkg,
    scripts: { ...basePkg.scripts, "typecheck:app": "node scripts/typecheck-shards.mjs" },
  };
  const cwd = createTempRepoFixture(currentPkg);
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(cwd, { recursive: true, force: true }));

  const result = collectChangedTypecheckTargets({
    cwd,
    base: "origin/main",
    explicitFiles: ["package.json", "sample.ts"],
    run: (_cmd, args) => {
      if (args[0] === "show" && args[1] === "origin/main:package.json") {
        return JSON.stringify(basePkg);
      }
      throw new Error(`unexpected git args: ${args.join(" ")}`);
    },
  });
  assert.equal(result.mode, "scoped");
  assert.deepEqual(result.files, [join(cwd, "sample.ts")]);
});

test("package.json의 dependencies/exports/type 변경 또는 git show 실패는 fail-closed로 fallback-full 승격한다", (t) => {
  const basePkg = {
    name: "fixture",
    type: "module",
    scripts: { build: "vite build" },
    dependencies: { react: "^19.0.0" },
  };
  const depChangedPkg = {
    ...basePkg,
    dependencies: { react: "^19.1.0" },
  };
  const cwd = createTempRepoFixture(depChangedPkg);
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(cwd, { recursive: true, force: true }));

  const depResult = collectChangedTypecheckTargets({
    cwd,
    base: "origin/main",
    explicitFiles: ["package.json", "sample.ts"],
    run: (_cmd, args) => {
      if (args[0] === "show" && args[1] === "origin/main:package.json") {
        return JSON.stringify(basePkg);
      }
      throw new Error("missing");
    },
  });
  assert.equal(depResult.mode, "fallback-full");

  const errorResult = collectChangedTypecheckTargets({
    cwd,
    base: "origin/main",
    explicitFiles: ["package.json", "sample.ts"],
    run: () => {
      throw new Error("git unavailable");
    },
  });
  assert.equal(errorResult.mode, "fallback-full");
});
