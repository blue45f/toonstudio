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

// CI는 캐시 복원 후 실제 workspace tsc -b를 한 번 실행한다. 그 직후에는
// 같은 컴파일을 반복하지 않고 이미 만들어진 선언·buildinfo를 검증한다.
function buildReferences(config) {
  if (process.env.TOONSTUDIO_VERIFY_EXISTING_TS_REFS === "1") return;
  const tscBin = join(ROOT, "node_modules", "typescript", "bin", "tsc");
  const result = spawnSync(process.execPath, [tscBin, "-b", config], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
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
  buildReferences("tsconfig.packages.json");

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

function countDeclarationFiles(dir) {
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) count += countDeclarationFiles(full);
    else if (full.endsWith(".d.ts")) count += 1;
  }
  return count;
}

test("tsc -b tsconfig.workspace-packages.json 빌드가 성공하고 TS 패키지별 .d.ts 선언 캐시를 생성한다", () => {
  buildReferences("tsconfig.workspace-packages.json");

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

test("web-prod와 모든 web-tests-* 버킷은 동일한 web-refs 확장 및 10개 워크스페이스 references를 선언한다", () => {
  const workspace = readJson("tsconfig.workspace-packages.json");
  const webRefs = readJson("tsconfig.web-refs.json");
  const excluded = new Set(["./packages/studio-engine-skia", "./packages/toonstudio-cli"]);
  const expectedRefs = workspace.references.map((ref) => ref.path).filter((p) => !excluded.has(p));

  assert.equal(webRefs.extends, "./tsconfig.json");
  assert.equal(webRefs.compilerOptions?.disableSourceOfProjectReferenceRedirect, true);
  assert.equal(expectedRefs.length, 10, `expected 10 workspace refs, got ${expectedRefs.length}`);

  const configs = [
    "tsconfig.web-prod.json",
    "tsconfig.web-tests-3d.json",
    "tsconfig.web-tests-drawing.json",
    "tsconfig.web-tests-creator.json",
    "tsconfig.web-tests-other.json",
  ];
  for (const configPath of configs) {
    const cfg = readJson(configPath);
    assert.equal(cfg.extends, "./tsconfig.web-refs.json", `${configPath}: extends는 ./tsconfig.web-refs.json이어야 함`);
    assert.deepEqual(
      (cfg.references ?? []).map((ref) => ref.path),
      expectedRefs,
      `${configPath}: references 목록이 tsconfig.web-prod.json 및 워크스페이스 선언 참조와 일치해야 함`,
    );
  }
  const otherCfg = readJson("tsconfig.web-tests-other.json");
  assert.notEqual(
    otherCfg.compilerOptions?.allowJs,
    false,
    "tsconfig.web-tests-other.json은 allowJs=false로 덮어쓰지 않아야 함",
  );
});

test("필수 CI는 캐시를 복원한 뒤 workspace 선언을 한 번 빌드하고 그 출력만 검증한다", () => {
  const workflow = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  const restore = workflow.indexOf("      - name: Restore TypeScript incremental state\n");
  const build = workflow.indexOf("      - name: Build workspace project reference declarations\n");
  const verify = workflow.indexOf("      - name: Verify built workspace reference declarations and contracts\n");
  assert.ok(restore >= 0 && restore < build && build < verify);
  assert.match(workflow.slice(build, verify),
    /\n {8}run: node node_modules\/typescript\/bin\/tsc -b tsconfig\.workspace-packages\.json\n/u);
  assert.match(workflow.slice(verify),
    /^ {6}- name: Verify built workspace reference declarations and contracts\n {8}env:\n {10}TOONSTUDIO_VERIFY_EXISTING_TS_REFS: '1'\n {8}run: node --test scripts\/tsconfig-packages-references\.test\.mjs\n/mu);
  assert.equal([...workflow.matchAll(/scripts\/tsconfig-packages-references\.test\.mjs/gu)].length, 1);
  const leaf = readJson("tsconfig.packages.json").references.map((ref) => ref.path);
  const workspace = new Set(readJson("tsconfig.workspace-packages.json").references.map((ref) => ref.path));
  assert.ok(leaf.every((ref) => workspace.has(ref)), "한 번의 workspace 빌드에 모든 리프가 포함되어야 합니다.");
});

test("프로젝트 참조 복합 패키지 5개의 단독 typecheck는 tsc -b로 선행 선언(.d.ts)을 자동 빌드한다", () => {
  const compositePackages = [
    "packages/studio-brush-platform",
    "packages/studio-engine-registry",
    "packages/studio-engine-skia",
    "packages/studio-engine-vello",
    "packages/studio-format-gateway",
  ];
  for (const pkgRel of compositePackages) {
    const pkgManifest = readJson(`${pkgRel}/package.json`);
    const typecheckScript = pkgManifest.scripts?.typecheck ?? "";
    assert.match(
      typecheckScript,
      /\btsc\s+-b\b/u,
      `${pkgRel}: 단독 typecheck는 TS6305 방지를 위해 tsc -b를 사용해야 합니다 (현재: ${typecheckScript})`,
    );
    assert.doesNotMatch(
      typecheckScript,
      /\btsc\s+-p\b/u,
      `${pkgRel}: 단독 typecheck는 tsc -p를 사용하지 않아야 합니다 (현재: ${typecheckScript})`,
    );
  }
});
