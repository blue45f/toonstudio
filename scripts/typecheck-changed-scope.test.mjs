import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildScopedTsconfig, collectChangedTypecheckTargets } from "./lib/typecheck-changed-scope.mjs";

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

test("실제 CanvasKit 타입으로 짠 Skia 엔진 패키지는 웹 변경 범위 검사에서 빼고 다른 패키지는 남긴다", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "typecheck-scope-skia-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(cwd, { recursive: true, force: true }));
  const files = ["packages/studio-engine-skia/src/render.ts", "packages/studio-engine-registry/src/index.ts"];
  for (const file of files) {
    mkdirSync(join(cwd, file, ".."), { recursive: true });
    writeFileSync(join(cwd, file), "export const ok = 1;\n");
  }
  const mixed = collectChangedTypecheckTargets({ cwd, explicitFiles: files });
  assert.deepEqual(mixed.files, [join(cwd, files[1])]);
  assert.equal(collectChangedTypecheckTargets({ cwd, explicitFiles: [files[0]] }).mode, "empty");
});

test("buildScopedTsconfig는 node 타입이 설치돼 있으면 넣고, 원본이 types를 정했으면 그대로 둔다", (t) => {
  const root = mkdtempSync(join(tmpdir(), "typecheck-scope-node-types-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(root, { recursive: true, force: true }));
  const build = (name, compilerOptions, withNodeTypes) => {
    const projectDir = join(root, name);
    const scratchDir = join(root, `${name}-scratch`);
    mkdirSync(join(projectDir, "node_modules/@types", withNodeTypes ? "node" : "estree"), { recursive: true });
    mkdirSync(scratchDir, { recursive: true });
    const project = join(projectDir, "tsconfig.json");
    writeFileSync(project, JSON.stringify({ compilerOptions, include: ["src/**/*.ts"] }));
    const scoped = buildScopedTsconfig({ project, files: [join(projectDir, "src/a.ts")], scratchDir });
    return JSON.parse(readFileSync(scoped, "utf8")).compilerOptions?.types;
  };
  assert.deepEqual(build("installed", {}, true), ["node"]);
  assert.equal(build("missing", {}, false), undefined);
  assert.equal(build("explicit", { types: ["vite/client"] }, true), undefined);
});

test("buildScopedTsconfig는 임시 디렉터리에서 실행해도 원본 프로젝트의 node_modules/@types를 typeRoots로 보존한다", (t) => {
  const projectDir = mkdtempSync(join(tmpdir(), "toonstudio-typecheck-proj-"));
  const scratchDir = mkdtempSync(join(tmpdir(), "toonstudio-typecheck-scratch-"));
  (t.onTestFinished ?? t.after.bind(t))(() => {
    rmSync(projectDir, { recursive: true, force: true });
    rmSync(scratchDir, { recursive: true, force: true });
  });
  mkdirSync(join(projectDir, "node_modules/@types"), { recursive: true });
  writeFileSync(join(projectDir, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true } }));

  const scopedPath = buildScopedTsconfig({
    project: join(projectDir, "tsconfig.json"),
    files: [join(projectDir, "spec.ts")],
    scratchDir,
  });
  const parsed = JSON.parse(readFileSync(scopedPath, "utf8"));
  assert.deepEqual(parsed.compilerOptions?.typeRoots, [join(projectDir, "node_modules/@types")]);

  const e2eOnly = collectChangedTypecheckTargets({
    cwd: projectDir,
    explicitFiles: ["e2e/studio-openpose-reference.spec.ts"],
  });
  assert.equal(e2eOnly.mode, "empty");

  const e2eMts = collectChangedTypecheckTargets({
    cwd: projectDir,
    explicitFiles: ["e2e/studio-qa-interactions.spec.mts"],
  });
  assert.equal(e2eMts.mode, "empty"); // does not exist on disk in temp dir; create and verify scoped
  mkdirSync(join(projectDir, "e2e"), { recursive: true });
  writeFileSync(join(projectDir, "e2e/studio-qa-interactions.spec.mts"), "export const ok = 1;\n");
  const e2eMtsExists = collectChangedTypecheckTargets({
    cwd: projectDir,
    explicitFiles: ["e2e/studio-qa-interactions.spec.mts"],
  });
  assert.equal(e2eMtsExists.mode, "scoped");
});
