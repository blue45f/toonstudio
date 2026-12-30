import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function readJson(relativePath) {
  return JSON.parse(readFileSync(join(ROOT, relativePath), "utf8"));
}

test("tsconfig.packages.json이 독립 리프 패키지 5개를 프로젝트 참조로 구성한다", () => {
  const solution = readJson("tsconfig.packages.json");
  assert.deepEqual(solution.files, []);
  assert.ok(Array.isArray(solution.references) && solution.references.length >= 5);

  const expectedLeafPaths = [
    "./packages/play-core",
    "./packages/product-tour-film",
    "./packages/studio-command-registry",
    "./packages/studio-engine-thorvg",
    "./packages/studio-project-model",
  ];
  const actualPaths = solution.references.map((ref) => ref.path);
  for (const expected of expectedLeafPaths) {
    assert.ok(actualPaths.includes(expected), `누락된 리프 패키지 참조: ${expected}`);
  }
});

test("참조된 모든 리프 패키지는 composite·declaration·emitDeclarationOnly·incremental과 격리 캐시 출력 경로를 지킨다", () => {
  const solution = readJson("tsconfig.packages.json");

  for (const ref of solution.references) {
    const pkgRel = ref.path.replace(/^\.\//u, "");
    const pkgName = pkgRel.split("/").at(-1);
    const tsConfig = readJson(`${pkgRel}/tsconfig.json`);
    const pkgManifest = readJson(`${pkgRel}/package.json`);
    const opts = tsConfig.compilerOptions ?? {};

    assert.equal(opts.composite, true, `${pkgRel}: composite=true 필요`);
    assert.equal(opts.declaration, true, `${pkgRel}: declaration=true 필요`);
    assert.equal(opts.emitDeclarationOnly, true, `${pkgRel}: emitDeclarationOnly=true 필요`);
    assert.equal(opts.incremental, true, `${pkgRel}: incremental=true 필요`);
    assert.notEqual(opts.noEmit, true, `${pkgRel}: composite 프로젝트는 noEmit=true 금지`);
    assert.equal(opts.rootDir, "src", `${pkgRel}: rootDir은 src여야 함`);
    assert.equal(
      opts.outDir,
      `../../node_modules/.cache/ts-project-refs/${pkgName}`,
      `${pkgRel}: outDir은 소스 트리를 오염시키지 않는 node_modules/.cache 하위여야 함`,
    );
    assert.equal(
      opts.tsBuildInfoFile,
      `../../node_modules/.cache/ts-project-refs/${pkgName}/tsconfig.tsbuildinfo`,
      `${pkgRel}: tsBuildInfoFile은 격리 캐시 하위여야 함`,
    );

    // 독립 리프 패키지는 다른 @toonstudio/* 워크스페이스 의존성이 없어야 한다.
    const deps = {
      ...(pkgManifest.dependencies ?? {}),
      ...(pkgManifest.peerDependencies ?? {}),
    };
    const workspaceDeps = Object.entries(deps).filter(
      ([name, version]) => name.startsWith("@toonstudio/") || String(version).startsWith("workspace:"),
    );
    assert.deepEqual(
      workspaceDeps,
      [],
      `${pkgRel}: 독립 리프 패키지에 워크스페이스 의존성이 존재함: ${JSON.stringify(workspaceDeps)}`,
    );
  }
});

test("루트 tsconfig.json은 typecheck-shards 호환을 위해 noEmit=true·incremental=false 계약을 유지한다", () => {
  const rootTs = readJson("tsconfig.json");
  assert.equal(rootTs.compilerOptions?.noEmit, true);
  assert.equal(rootTs.compilerOptions?.incremental, false);
  assert.notEqual(rootTs.compilerOptions?.composite, true);
});

test("tsc -b tsconfig.packages.json 증분 빌드가 정상 종료하고 리프 패키지 tsbuildinfo 캐시를 생성한다", () => {
  const tscBin = join(ROOT, "node_modules", "typescript", "bin", "tsc");
  const result = spawnSync(process.execPath, [tscBin, "-b", "tsconfig.packages.json"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  const solution = readJson("tsconfig.packages.json");
  for (const ref of solution.references) {
    const pkgName = ref.path.replace(/^\.\//u, "").split("/").at(-1);
    const buildInfoPath = join(
      ROOT,
      "node_modules",
      ".cache",
      "ts-project-refs",
      pkgName,
      "tsconfig.tsbuildinfo",
    );
    assert.ok(existsSync(buildInfoPath), `tsbuildinfo 누락: ${buildInfoPath}`);
  }
});

const EXCLUDED_WEB_REF_PACKAGES = new Set([
  "./packages/studio-engine-skia",
  "./packages/toonstudio-cli",
]);

function countDeclarationFiles(dir) {
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) count += countDeclarationFiles(full);
    else if (full.endsWith(".d.ts")) count += 1;
  }
  return count;
}

test("tsconfig.web-refs.json과 tsconfig.web-prod.json은 Pattern A(.d.ts 참조 + 전체 exports paths) 계약을 유지한다", () => {
  const rootTs = readJson("tsconfig.json");
  const workspaceSolution = readJson("tsconfig.workspace-packages.json");
  const webRefs = readJson("tsconfig.web-refs.json");
  const webProd = readJson("tsconfig.web-prod.json");

  const expectedRefs = workspaceSolution.references
    .map((ref) => ref.path)
    .filter((pkgPath) => !EXCLUDED_WEB_REF_PACKAGES.has(pkgPath));

  assert.equal(webRefs.extends, "./tsconfig.json");
  assert.equal(webRefs.compilerOptions?.disableSourceOfProjectReferenceRedirect, true);
  assert.equal(webProd.extends, "./tsconfig.web-refs.json");
  assert.deepEqual(
    (webProd.references ?? []).map((ref) => ref.path),
    expectedRefs,
  );

  const actualPaths = webRefs.compilerOptions?.paths ?? {};
  for (const [alias, targets] of Object.entries(rootTs.compilerOptions?.paths ?? {})) {
    assert.deepEqual(actualPaths[alias], targets, `루트 paths 보존 누락: ${alias}`);
  }

  for (const pkgPath of expectedRefs) {
    const manifest = readJson(`${pkgPath.replace(/^\.\//u, "")}/package.json`);
    for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
      if (subpath === "./package.json") continue;
      const rawTarget = typeof target === "string" ? target : (target.types ?? target.import ?? target.default);
      const alias = subpath === "." ? manifest.name : `${manifest.name}/${subpath.slice(2)}`;
      const expectedTarget = `${pkgPath}/${rawTarget.replace(/^\.\//u, "")}`;
      assert.deepEqual(actualPaths[alias], [expectedTarget], `Pattern A paths 누락/불일치: ${alias}`);
    }
  }
});

test("tsc -b tsconfig.workspace-packages.json 빌드가 성공하고 TS 패키지별 .d.ts 선언 캐시를 생성한다", () => {
  const tscBin = join(ROOT, "node_modules", "typescript", "bin", "tsc");
  const result = spawnSync(process.execPath, [tscBin, "-b", "tsconfig.workspace-packages.json"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  const workspaceSolution = readJson("tsconfig.workspace-packages.json");
  for (const ref of workspaceSolution.references) {
    const pkgName = ref.path.replace(/^\.\//u, "").split("/").at(-1);
    const cacheDir = join(ROOT, "node_modules", ".cache", "ts-project-refs", pkgName);
    assert.ok(existsSync(join(cacheDir, "tsconfig.tsbuildinfo")), `tsbuildinfo 누락: ${pkgName}`);
    if (ref.path !== "./packages/toonstudio-cli") {
      assert.ok(countDeclarationFiles(cacheDir) > 0, `.d.ts 선언 누락: ${pkgName}`);
    }
  }
});
