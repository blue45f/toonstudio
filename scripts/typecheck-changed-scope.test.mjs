import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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

test("웹 검사 제외 경로(apps/api, apps/admin-web, deploy 등)의 package.json·tsconfig 변경은 전체 샤드로 승격하지 않는다", (t) => {
  const cwd = createTempRepoFixture({ name: "fixture", type: "module" });
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(cwd, { recursive: true, force: true }));

  const excludedOnly = collectChangedTypecheckTargets({
    cwd,
    base: "origin/main",
    explicitFiles: [
      "apps/api/package.json",
      "apps/admin-web/tsconfig.json",
      "apps/brush-lab/package.json",
      "deploy/cloudflare-static/package.json",
      ".github/package.json",
    ],
    run: () => {
      throw new Error("excluded paths must not invoke git show");
    },
  });
  assert.equal(excludedOnly.mode, "empty");

  const withWebSource = collectChangedTypecheckTargets({
    cwd,
    base: "origin/main",
    explicitFiles: ["apps/api/package.json", "apps/admin-web/tsconfig.build.json", "sample.ts"],
    run: () => {
      throw new Error("excluded paths must not invoke git show");
    },
  });
  assert.equal(withWebSource.mode, "scoped");
  assert.deepEqual(withWebSource.files, [join(cwd, "sample.ts")]);

  const webConfigChanged = collectChangedTypecheckTargets({
    cwd,
    base: "origin/main",
    explicitFiles: ["apps/web/package.json"],
    run: () => {
      throw new Error("git unavailable");
    },
  });
  assert.equal(webConfigChanged.mode, "fallback-full");
});

const SKIA_PACKAGE = "packages/studio-engine-skia";

function createSkiaPackageFixture(t, source) {
  const cwd = mkdtempSync(join(tmpdir(), "typecheck-scope-skia-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of [SKIA_PACKAGE, "packages/studio-engine-registry"]) mkdirSync(join(cwd, dir, "src"), { recursive: true });
  writeFileSync(join(cwd, "tsconfig.json"), "{}\n");
  writeFileSync(join(cwd, SKIA_PACKAGE, "tsconfig.json"), JSON.stringify({
    compilerOptions: { composite: true, strict: true, rootDir: "src", outDir: "../../out", types: [] }, include: ["src"],
  }));
  writeFileSync(join(cwd, SKIA_PACKAGE, "src/render.ts"), source);
  writeFileSync(join(cwd, "packages/studio-engine-registry/src/index.ts"), "export const ok = 1;\n");
  return cwd;
}

test("웹 설정으로 검사할 수 없는 Skia 엔진 패키지는 웹 대상에서 빼는 만큼 자기 설정 검사 대상이 된다", (t) => {
  const cwd = createSkiaPackageFixture(t, "export const ok = 1;\n");
  const skiaFile = `${SKIA_PACKAGE}/src/render.ts`;
  const otherFile = "packages/studio-engine-registry/src/index.ts";
  const mixed = collectChangedTypecheckTargets({ cwd, explicitFiles: [skiaFile, otherFile] });
  assert.deepEqual([mixed.files, mixed.ownProjects], [[join(cwd, otherFile)], [SKIA_PACKAGE]]);
  const alone = collectChangedTypecheckTargets({ cwd, explicitFiles: [skiaFile] });
  assert.deepEqual([alone.mode, alone.ownProjects], ["empty", [SKIA_PACKAGE]]);
  const config = collectChangedTypecheckTargets({ cwd, explicitFiles: [`${SKIA_PACKAGE}/tsconfig.json`] });
  assert.deepEqual([config.mode, config.ownProjects], ["fallback-full", [SKIA_PACKAGE]]);
  assert.deepEqual(collectChangedTypecheckTargets({ cwd, explicitFiles: [otherFile] }).ownProjects, []);
});

test("변경 범위 검사 명령은 Skia 엔진 패키지만 바뀌어도 그 패키지의 타입 오류에서 실패한다", (t) => {
  const check = (source) => {
    const cwd = createSkiaPackageFixture(t, source);
    return spawnSync(process.execPath, [
      fileURLToPath(new URL("./typecheck-shards.mjs", import.meta.url)),
      "--changed-only", "--project", join(cwd, "tsconfig.json"), `--changed-files=${SKIA_PACKAGE}/src/render.ts`,
    ], { cwd, encoding: "utf8", env: { ...process.env, CI: "", GITHUB_ACTIONS: "" } });
  };
  const passed = check("export const radius: number = 1;\n");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.match(passed.stdout, /packages\/studio-engine-skia/u);
  const failed = check('export const radius: number = "굵게";\n');
  assert.notEqual(failed.status, 0);
  assert.match(failed.stdout, /render\.ts.*TS2322/u);
});

const API_WEB_TEST = "tests/integration/api-web/room.test.ts";

/** 서버처럼 매개변수 장식자와 BigInt를 쓰는 시험 하나와 웹 파일 하나. 전이 import 오류도 검사한다. */
function createApiWebFixture(t, limit = "5n", serverPort = '"8080"') {
  const cwd = mkdtempSync(join(tmpdir(), "toonstudio-typecheck-api-web-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "tests/integration/api-web"), { recursive: true });
  mkdirSync(join(cwd, "apps/web/src"), { recursive: true });
  mkdirSync(join(cwd, "apps/api/src"), { recursive: true });
  writeFileSync(join(cwd, "apps/api/src/server.ts"), `export const port: string = ${serverPort};\n`);
  writeFileSync(join(cwd, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2017", lib: ["esnext"], module: "esnext", moduleResolution: "bundler", strict: true, verbatimModuleSyntax: true, types: [], noEmit: true },
    include: ["apps/web/src/**/*.ts"],
  }));
  writeFileSync(join(cwd, "apps/web/src/page.ts"), "export const width: number = 720;\n");
  writeFileSync(join(cwd, API_WEB_TEST), `export { port } from "../../../apps/api/src/server";
function inject(_target: unknown, _key: unknown, _index: number) {}
export class Room { constructor(@inject readonly limit: bigint = ${limit}) {} }
`);
  return cwd;
}

test("서버와 웹을 함께 부르는 시험은 웹 대상에서 빼는 만큼 따로 검사할 목록에 든다", (t) => {
  const cwd = createApiWebFixture(t);
  const web = "apps/web/src/page.ts";
  const mixed = collectChangedTypecheckTargets({ cwd, explicitFiles: [API_WEB_TEST, web] });
  assert.deepEqual([mixed.mode, mixed.files, mixed.apiWebFiles], ["scoped", [join(cwd, web)], [join(cwd, API_WEB_TEST)]]);
  const alone = collectChangedTypecheckTargets({ cwd, explicitFiles: [API_WEB_TEST] });
  assert.deepEqual([alone.mode, alone.apiWebFiles], ["empty", [join(cwd, API_WEB_TEST)]]);
  const config = collectChangedTypecheckTargets({ cwd, explicitFiles: ["tsconfig.json", API_WEB_TEST] });
  assert.deepEqual([config.mode, config.apiWebFiles], ["fallback-full", [join(cwd, API_WEB_TEST)]]);
  assert.deepEqual(collectChangedTypecheckTargets({ cwd, explicitFiles: [web] }).apiWebFiles, []);
});

test("변경 범위 검사 명령은 서버와 웹을 함께 부르는 시험을 서버에 맞춘 설정으로 읽고, 타입 오류에서는 실패한다", (t) => {
  const check = (limit, serverPort) => {
    const cwd = createApiWebFixture(t, limit, serverPort);
    return spawnSync(process.execPath, [
      fileURLToPath(new URL("./typecheck-shards.mjs", import.meta.url)),
      "--changed-only", "--project", join(cwd, "tsconfig.json"), `--changed-files=${API_WEB_TEST}`,
    ], { cwd, encoding: "utf8", env: { ...process.env, CI: "", GITHUB_ACTIONS: "" } });
  };
  const passed = check("5n");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.match(passed.stdout, /서버와 웹을 함께 부르는 시험 1개/u);
  const failed = check('"다섯"');
  assert.notEqual(failed.status, 0);
  assert.match(failed.stdout, /room\.test\.ts.*TS2322/u);
  const importedFailure = check("5n", "8080");
  assert.notEqual(importedFailure.status, 0);
  assert.match(importedFailure.stdout, /server\.ts.*TS2322/u);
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

test("API↔웹 통합 변경 범위는 Nest 데코레이터 규약을 보존하되 웹 단독 설정은 바꾸지 않는다", (t) => {
  const projectDir = mkdtempSync(join(tmpdir(), "toonstudio-api-web-scope-"));
  const scratchDir = mkdtempSync(join(tmpdir(), "toonstudio-api-web-scratch-"));
  (t.onTestFinished ?? t.after.bind(t))(() => {
    rmSync(projectDir, { recursive: true, force: true });
    rmSync(scratchDir, { recursive: true, force: true });
  });
  const project = join(projectDir, "tsconfig.json");
  writeFileSync(project, JSON.stringify({ compilerOptions: { strict: true } }));
  const web = join(projectDir, "apps/web/src/editor.ts");
  const integration = join(projectDir, "tests/integration/api-web/api/modules/creator/creator.service.test.ts");
  const config = (files) => JSON.parse(readFileSync(buildScopedTsconfig({ project, files, scratchDir }), "utf8"));
  assert.equal(config([web]).compilerOptions?.experimentalDecorators, undefined);
  const mixed = config([web, integration]);
  assert.equal(mixed.compilerOptions?.experimentalDecorators, true);
  assert.deepEqual(mixed.files, [web, integration]);
});
