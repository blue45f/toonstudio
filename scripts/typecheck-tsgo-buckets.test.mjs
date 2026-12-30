import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import ts from "typescript";

import {
  resolveTsgoFullBucketProjects,
  runTsgoBucketedTypecheck,
  shouldUseBucketedTsgoFull,
  TSGO_FULL_BUCKET_CONFIGS,
} from "./lib/typecheck-tsgo-buckets.mjs";
import { parseArguments } from "./typecheck-shards.mjs";
import { REPOSITORY_ROOT } from "./lib/typecheck-shards-checkpoint.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const GIB = 1024 ** 3;

function createBucketFixture(t) {
  const root = mkdtempSync(join(tmpdir(), "toonstudio-tsgo-buckets-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "tsconfig.json"), "{}\n");
  for (const entry of TSGO_FULL_BUCKET_CONFIGS) {
    writeFileSync(join(root, entry.config), "{}\n");
  }
  return root;
}

test("shouldUseBucketedTsgoFull는 로컬 32GiB 이하 전체 검사에서만 기본 활성화되고 CLI가 env보다 우선한다", (t) => {
  const root = createBucketFixture(t);
  const project = join(root, "tsconfig.json");
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project, repositoryRoot: root, isCi: false, totalMemoryBytes: 32 * GIB, env: {} }), true);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project, repositoryRoot: root, isCi: false, totalMemoryBytes: 64 * GIB, env: {} }), false);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project, repositoryRoot: root, isCi: true, totalMemoryBytes: 16 * GIB, env: {} }), false);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project, repositoryRoot: root, isCi: false, totalMemoryBytes: 32 * GIB, env: {}, explicitBucketed: false }), false);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project, repositoryRoot: root, isCi: true, totalMemoryBytes: 64 * GIB, env: {}, explicitBucketed: true }), true);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project, repositoryRoot: root, isCi: false, totalMemoryBytes: 32 * GIB, env: { TOONSTUDIO_TSGO_BUCKETED: "0" }, explicitBucketed: true }), true);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project, repositoryRoot: root, isCi: false, totalMemoryBytes: 32 * GIB, env: { TOONSTUDIO_TSGO_BUCKETED: "1" }, explicitBucketed: false }), false);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project, repositoryRoot: root, isCi: false, totalMemoryBytes: 32 * GIB, env: { TOONSTUDIO_TSGO_BUCKETED: "0" } }), false);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "changed-only", project, repositoryRoot: root, isCi: false, totalMemoryBytes: 32 * GIB, env: {} }), false);
  assert.equal(shouldUseBucketedTsgoFull({ scope: "full", project: join(root, "tsconfig.type-coverage.json"), repositoryRoot: root, isCi: false, totalMemoryBytes: 32 * GIB, env: {} }), false);
});

test("parseArguments는 --bucketed / --no-bucketed 플래그를 파싱한다", () => {
  assert.equal(parseArguments(["--bucketed"], { env: {} }).explicitBucketed, true);
  assert.equal(parseArguments(["--no-bucketed"], { env: {} }).explicitBucketed, false);
  assert.equal(parseArguments([], { env: {} }).explicitBucketed, undefined);
});

test("runTsgoBucketedTypecheck는 6개 버킷을 순차 실행하고 중복 진단을 제거한다", (t) => {
  const root = createBucketFixture(t);
  const buckets = resolveTsgoFullBucketProjects(root);
  assert.equal(buckets?.length, 6);
  const calls = [];
  const report = runTsgoBucketedTypecheck(
    { repositoryRoot: root, buckets },
    {
      executable: "/bin/echo",
      useLock: false,
      spawnSyncFn: (_cmd, args) => {
        const project = args[args.indexOf("--project") + 1];
        calls.push(project);
        if (project.endsWith("web-prod.json")) {
          return { status: 0, stdout: "", stderr: "" };
        }
        return {
          status: 1,
          stdout: "apps/web/src/a.ts(10,5): error TS2322: bad\n",
          stderr: "",
        };
      },
    },
  );
  assert.equal(calls.length, 6);
  assert.equal(report.mode, "bucketed-full");
  assert.equal(report.complete, false);
  assert.equal(report.diagnostics.length, 1);
  assert.equal(report.buckets.length, 6);
  assert.equal(report.buckets[0].complete, true);
  assert.equal(report.buckets[1].diagnosticCount, 1);
  assert.equal(report.buckets[5].diagnosticCount, 1);
});

test("runTsgoBucketedTypecheck는 tsconfig.workspace-packages.json이 있으면 버킷 실행 전에 tsc -b를 선행하고 실패 시 중단한다", (t) => {
  const root = createBucketFixture(t);
  writeFileSync(join(root, "tsconfig.workspace-packages.json"), '{"files":[],"references":[]}\n');
  const buckets = resolveTsgoFullBucketProjects(root);
  const steps = [];
  const report = runTsgoBucketedTypecheck(
    { repositoryRoot: root, buckets },
    {
      executable: "/bin/echo",
      useLock: false,
      spawnSyncFn: (_cmd, args) => {
        if (args.includes("-b")) {
          steps.push("tsc-b");
          return { status: 0, stdout: "", stderr: "" };
        }
        steps.push(args[args.indexOf("--project") + 1].split("/").at(-1));
        return { status: 0, stdout: "", stderr: "" };
      },
    },
  );
  assert.equal(steps[0], "tsc-b");
  assert.equal(steps[1], "tsconfig.web-prod.json");
  assert.equal(steps.length, 7);
  assert.equal(report.complete, true);

  assert.throws(
    () => runTsgoBucketedTypecheck(
      { repositoryRoot: root, buckets },
      {
        executable: "/bin/echo",
        useLock: false,
        spawnSyncFn: (_cmd, args) => (
          args.includes("-b")
            ? { status: 2, stdout: "error TS2550: boom\n", stderr: "" }
            : { status: 0, stdout: "", stderr: "" }
        ),
      },
    ),
    /워크스페이스 프로젝트 참조 빌드[\s\S]*TS2550/u,
  );
});


// Use the tracked tree and TypeScript's own include/exclude matcher, not six
// compiler programs or a scan of build caches/untracked worktrees. This proves
// root-file partitioning only: the local buckets' allowJs/types options and
// transitive program graphs differ. CI retains the monolithic root check.
function bucketRootPartition(tracked, readConfig) {
  const root = "/toonstudio-tracked-config";
  const files = new Set(tracked.map(file => `${root}/${file}`));
  const directories = new Map();
  const directory = name => {
    if (!directories.has(name)) directories.set(name, { files: [], directories: new Set() });
    return directories.get(name);
  };
  for (const file of files) {
    let parent = posix.dirname(file);
    directory(parent).files.push(posix.basename(file));
    while (parent !== root) {
      const upper = posix.dirname(parent);
      directory(upper).directories.add(posix.basename(parent));
      parent = upper;
    }
  }
  const host = {
    useCaseSensitiveFileNames: true,
    readDirectory: (name, extensions, excludes, includes, depth) => ts.matchFiles(
      name, extensions, excludes, includes, true, root, depth,
      path => {
        const entry = directories.get(path);
        return entry ? { files: entry.files, directories: [...entry.directories] } : { files: [], directories: [] };
      },
      path => path,
    ),
    fileExists: name => files.has(name),
    directoryExists: name => directories.has(name),
    readFile: name => name.startsWith(`${root}/`) && files.has(name) ? readConfig(name.slice(root.length + 1)) : undefined,
    getCurrentDirectory: () => root,
  };
  const configPaths = ["tsconfig.json", ...TSGO_FULL_BUCKET_CONFIGS.map(entry => entry.config)];
  const programs = configPaths.map(name => {
    const configPath = `${root}/${name}`;
    const config = ts.readConfigFile(configPath, host.readFile);
    assert.equal(config.error, undefined, name);
    const parsed = ts.parseJsonConfigFileContent(config.config, host, root, undefined, configPath);
    assert.equal(parsed.errors.length, 0, `${name}: ${parsed.errors.map(error => ts.flattenDiagnosticMessageText(error.messageText, "\n")).join("; ")}`);
    return new Set(parsed.fileNames);
  });
  const [full, ...buckets] = programs;
  const union = new Set(buckets.flatMap(bucket => [...bucket]));
  return {
    rootCount: full.size,
    unionCount: union.size,
    missing: [...full].filter(file => !union.has(file)),
    extra: [...union].filter(file => !full.has(file)),
    duplicates: [...union].filter(file => !/\.d\.[cm]?ts$/u.test(file)
      && buckets.filter(bucket => bucket.has(file)).length > 1),
  };
}

test("tracked TSGo bucket root files exactly partition the monolithic config", () => {
  const tracked = execFileSync("git", ["ls-files", "--cached", "-z"], {
    cwd: REPOSITORY_ROOT, maxBuffer: 32 * 1024 * 1024,
  }).toString("utf8").split("\0").filter(Boolean);
  const partition = bucketRootPartition(tracked, name => readFileSync(join(REPOSITORY_ROOT, name), "utf8"));
  assert.ok(partition.rootCount > 0, "root program must have tracked source files");
  assert.deepEqual(partition.missing, [], "root files absent from bucket configs");
  assert.deepEqual(partition.extra, [], "bucket-only root files");
  assert.deepEqual(partition.duplicates, [], "only declarations may appear in several buckets");
  assert.equal(partition.unionCount, partition.rootCount);
});

// The Core preflight already runs this file. Keep this structural drift guard here,
// separate from the actual workspace declaration build, so it adds no compiler run.
test("web-prod project references and paths exactly match current workspace exports", () => {
  const readJson = path => JSON.parse(readFileSync(join(REPOSITORY_ROOT, path), "utf8"));
  const rootTs = readJson("tsconfig.json");
  const workspace = readJson("tsconfig.workspace-packages.json");
  const webRefs = readJson("tsconfig.web-refs.json");
  const webProd = readJson("tsconfig.web-prod.json");
  // These remain on the root's shim/direct-source path or are CLI-only.
  const excluded = new Set(["./packages/studio-engine-skia", "./packages/toonstudio-cli"]);
  const expectedRefs = workspace.references.map(ref => ref.path).filter(path => !excluded.has(path));

  assert.equal(webRefs.extends, "./tsconfig.json");
  assert.equal(webRefs.compilerOptions?.disableSourceOfProjectReferenceRedirect, true);
  assert.equal(webProd.extends, "./tsconfig.web-refs.json");
  assert.deepEqual((webProd.references ?? []).map(ref => ref.path), expectedRefs);
  const expectedPaths = { ...rootTs.compilerOptions.paths };

  for (const pkgPath of expectedRefs) {
    const relativePkg = pkgPath.replace(/^\.\//u, "");
    const manifest = readJson(`${relativePkg}/package.json`);
    const config = readJson(`${relativePkg}/tsconfig.json`).compilerOptions;
    assert.equal(config.composite, true, pkgPath);
    assert.equal(config.declaration, true, pkgPath);
    assert.equal(config.emitDeclarationOnly, true, pkgPath);
    assert.notEqual(config.noEmit, true, pkgPath);
    for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
      if (subpath === "./package.json") continue;
      const rawTarget = typeof target === "string" ? target : (target.types ?? target.import ?? target.default);
      assert.equal(typeof rawTarget, "string", `${pkgPath}: ${subpath}`);
      const alias = subpath === "." ? manifest.name : `${manifest.name}/${subpath.slice(2)}`;
      const expectedTarget = `${pkgPath}/${rawTarget.replace(/^\.\//u, "")}`;
      assert.ok(existsSync(join(REPOSITORY_ROOT, expectedTarget)), `missing export target: ${expectedTarget}`);
      assert.ok(!Object.hasOwn(expectedPaths, alias), `duplicate alias: ${alias}`);
      expectedPaths[alias] = [expectedTarget];
    }
  }
  // Exact equality rejects stale aliases for removed exports as well as missing or
  // redirected aliases; matching only expected entries would silently allow old names.
  assert.deepEqual(webRefs.compilerOptions?.paths, expectedPaths);
});
