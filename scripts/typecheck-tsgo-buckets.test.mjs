import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  resolveTsgoFullBucketProjects,
  runTsgoBucketedTypecheck,
  shouldUseBucketedTsgoFull,
  TSGO_FULL_BUCKET_CONFIGS,
} from "./lib/typecheck-tsgo-buckets.mjs";
import { parseArguments } from "./typecheck-shards.mjs";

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
