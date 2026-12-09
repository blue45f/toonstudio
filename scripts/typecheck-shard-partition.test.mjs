import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { partitionFiles, repartitionFailedTypecheckShard, typecheckFileCost } from "./lib/typecheck-shard-partition.mjs";
import { assertCompleteCoverage, mergeDiagnostics, verifyInShards, verifyInShardsAsync } from "./typecheck-shards.mjs";
import { createPersistentWorkerSession, loadFullProgram, serializeDiagnostic } from "./typecheck-shards-worker.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const file = (path, bytes = 10, declaration = false) => ({ path, bytes, declaration, defaultLibrary: false });
function recordingWorker(identity, fail) {
  const attempts = [];
  return {
    attempts,
    run(job) {
      if (job.phase === "inventory") return { identity, fingerprint: "same" };
      if (job.phase === "preflight") return { fingerprint: "same", semanticAllowed: true, diagnostics: [] };
      attempts.push(job.files);
      if (fail(job.files)) return { failed: true, memoryFailure: true, exit: 134 };
      return { checked: job.files, fingerprint: "same", diagnostics: [], elapsedMs: 1, peakRssBytes: 1 };
    },
  };
}

test("선언 비용은 원래 컴파일러 옵션을 따르며 비용 0도 모든 그룹에 한 번 포함한다", () => {
  const files = [file("a.ts"), file("types.d.ts", 1_000, true), file("b.ts")];
  const checked = { options: { skipLibCheck: false }, files };
  const skipped = { options: { skipLibCheck: true }, files };
  assert.equal(typecheckFileCost(checked.options, files[1]), 1_000);
  assert.equal(typecheckFileCost(skipped.options, files[1]), 0);
  assert.deepEqual(partitionFiles(checked, 20), [["a.ts"], ["types.d.ts"], ["b.ts"]]);
  assert.deepEqual(partitionFiles(skipped, 20), [["a.ts", "types.d.ts", "b.ts"]]);
  for (const identity of [checked, skipped]) assertCompleteCoverage(files.map((entry) => entry.path), partitionFiles(identity, 20));
});

test("OOM 뒤 1,000개 선언을 count 상한으로 쪼개지 않고 원래 순서·coverage를 유지한다", () => {
  const files = [..."abcdefgh"].map((path) => file(`${path}.ts`));
  files.push(...Array.from({ length: 1_000 }, (_, i) => file(`types-${i}.d.ts`, 100, true)));
  const identity = { version: "fixture", options: { skipLibCheck: true }, files };
  const metadata = new Map(files.map((entry) => [entry.path, entry]));
  const worker = recordingWorker(identity, (paths) => paths.reduce((sum, path) => sum + typecheckFileCost(identity.options, metadata.get(path)), 0) > 20);
  const report = verifyInShards({ maxBytes: 40 }, worker.run);
  assert.equal(report.complete, true);
  assert.equal(report.workers.filter((entry) => entry.retry === "bisect").length, 1);
  assert.deepEqual(worker.attempts.map((group) => group.length), [4, 2, 2, 2, 1_002]);
  assert.equal(report.phases.semantic.checkedFiles, 1_008);
  const checked = report.workers.filter((entry) => !entry.retry).map((entry) => entry.files);
  assert.deepEqual(checked.flat(), files.map((entry) => entry.path));
  assertCompleteCoverage(files.map((entry) => entry.path), checked);
});

test("skipLibCheck false에서는 선언 비용을 제외하지 않고 실제 OOM 기준까지 나눈다", () => {
  const files = Array.from({ length: 12 }, (_, index) => file(`type-${index}.d.ts`, 10, true));
  const identity = { version: "fixture", options: { skipLibCheck: false }, files };
  const worker = recordingWorker(identity, (paths) => paths.length > 2);
  const report = verifyInShards({ maxBytes: 40 }, worker.run);
  assert.equal(report.complete, true);
  assert.deepEqual(worker.attempts.map((group) => group.length), [4, 2, 2, 2, 2, 2, 2]);
  assert.equal(report.phases.semantic.checkedFiles, 12);
});

test("서로 다른 파일 크기는 누적 비용으로 나누며 큐의 바이트 상한은 증가하지 않는다", () => {
  const files = [file("large.ts", 80), file("a.ts", 5), file("b.ts", 5), file("c.ts", 5), file("d.ts", 5), file("later.ts", 10)];
  const identity = { options: {}, files };
  const split = repartitionFailedTypecheckShard(identity, files.slice(0, 5).map((entry) => entry.path), [["later.ts"]], 100);
  assert.deepEqual(split.left, ["large.ts"]);
  assert.deepEqual(split.right, ["a.ts", "b.ts", "c.ts", "d.ts"]);
  assert.equal(split.maxBytes, 50);
  const tighter = repartitionFailedTypecheckShard(identity, split.right, [["later.ts"]], 8);
  assert.equal(tighter.maxBytes, 8);
  assertCompleteCoverage(files.map((entry) => entry.path), split.pending);
  assert.throws(() => repartitionFailedTypecheckShard(identity, ["a.ts", "missing.ts"], [], 8), /전체 프로그램/u);
});

test("비용 0인 그룹도 반복 OOM이면 한 파일까지 줄이며 단일 실패는 완료로 숨기지 않는다", async () => {
  const files = Array.from({ length: 9 }, (_, index) => file(`type-${index}.d.ts`, 100, true));
  const identity = { version: "fixture", options: { skipLibCheck: true }, files };
  for (const asynchronous of [false, true]) {
    const worker = recordingWorker(identity, (paths) => paths.length > 1);
    const report = asynchronous
      ? await verifyInShardsAsync({ maxBytes: 20 }, async (job) => worker.run(job))
      : verifyInShards({ maxBytes: 20 }, worker.run);
    assert.equal(report.complete, true);
    assert.equal(report.phases.semantic.checkedFiles, 9);
    assert.equal(report.workers.filter((entry) => !entry.retry).length, 9);
    assert.equal(report.workers.filter((entry) => entry.retry).length, 8);
    assertCompleteCoverage(files.map((entry) => entry.path), report.workers.filter((entry) => !entry.retry).map((entry) => entry.files));
  }
  const failing = recordingWorker(identity, () => true);
  const report = verifyInShards({ maxBytes: 20 }, failing.run);
  assert.equal(report.complete, false);
  assert.equal(report.failure.files.length, 1);
  assert.equal(report.failure.memoryFailure, true);
});

test("비동기 병렬 OOM 재분할도 이미 실행 중인 파일과 중복하거나 coverage를 빠뜨리지 않는다", async () => {
  const files = [..."abcdefghijklmnop"].map((path) => file(path));
  files.push(...Array.from({ length: 50 }, (_, index) => file(`type-${index}.d.ts`, 1, true)));
  const identity = { version: "fixture", options: { skipLibCheck: true }, files };
  const byPath = new Map(files.map((entry) => [entry.path, entry]));
  const worker = recordingWorker(identity, (paths) => paths.filter((path) => !byPath.get(path).declaration).length > 2);
  const report = await verifyInShardsAsync({ maxBytes: 40, workerConcurrency: 2 }, async (job) => {
    await Promise.resolve();
    return worker.run(job);
  });
  assert.equal(report.complete, true);
  assert.equal(report.phases.semantic.checkedFiles, files.length);
  assertCompleteCoverage(files.map((entry) => entry.path), report.workers.filter((entry) => !entry.retry).map((entry) => entry.files));
});

test("실제 TypeScript 진단·global 문맥·fingerprint가 OOM 재분할 전후 동일하다", async () => {
  const ts = (await import("typescript")).default;
  for (const skipLibCheck of [true, false]) {
    const root = mkdtempSync(join(tmpdir(), "toonstudio-typecheck-partition-"));
    const project = join(root, "tsconfig.json");
    writeFileSync(project, JSON.stringify({ compilerOptions: { strict: true, noEmit: true, skipLibCheck, types: [], target: "ES2020" }, files: ["entry.ts", "ambient.d.ts"] }));
    writeFileSync(join(root, "entry.ts"), 'import { value } from "./library"; const invalid: number = value; const globalValue: string = (null as unknown as Window).title; export { invalid, globalValue };');
    writeFileSync(join(root, "library.ts"), 'export const value: string = 9;');
    writeFileSync(join(root, "ambient.d.ts"), 'export {}; declare global { interface Window { title: string }; const missing: MissingType; }');
    const session = createPersistentWorkerSession();
    try {
      const mono = loadFullProgram(project, root);
      const expected = mergeDiagnostics([ts.getPreEmitDiagnostics(mono.program).map(serializeDiagnostic)]);
      let failed = false;
      const report = await verifyInShardsAsync({ maxBytes: 100_000_000, fastPhases: true }, async (job) => {
        if (job.phase === "semantic" && !failed && job.files.length > 1) {
          failed = true;
          return { failed: true, memoryFailure: true, exit: 134 };
        }
        return session.runJob({ project, cwd: root, ...job });
      });
      assert.equal(failed, true);
      assert.equal(report.complete, true);
      assert.deepEqual(report.diagnostics, expected);
      assert.equal(report.fingerprint, mono.fingerprint);
      assert.equal(report.phases.semantic.checkedFiles, mono.identity.files.length);
      assert.equal(report.phases.finalSnapshot.fingerprint, mono.fingerprint);
      assert.equal(report.diagnostics.some((entry) => entry.code === 2304), !skipLibCheck);
      assert.ok(report.diagnostics.some((entry) => entry.code === 2322));
    } finally { session.dispose(); rmSync(root, { recursive: true, force: true }); }
  }
});
