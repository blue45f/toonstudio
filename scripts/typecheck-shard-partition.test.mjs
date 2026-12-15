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
  assert.equal(report.workers.filter((entry) => entry.retry === "bisect").length, 2);
  assert.deepEqual(worker.attempts.map((group) => group.length), [4, 2, 2, 1_004, 2, 1_002]);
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
  assert.deepEqual(worker.attempts.map((group) => group.length), [4, 2, 2, 4, 2, 2, 4, 2, 2]);
  assert.equal(report.workers.filter((entry) => entry.retry === "bisect").length, 3);
  assert.equal(report.phases.semantic.checkedFiles, 12);
  assertCompleteCoverage(files.map((entry) => entry.path), report.workers.filter((entry) => !entry.retry).map((entry) => entry.files));
});

test("서로 다른 파일 크기는 누적 비용으로 나누며 나머지 큐와 바이트 예산은 보존한다", () => {
  const files = [file("large.ts", 80), file("a.ts", 5), file("b.ts", 5), file("c.ts", 5), file("d.ts", 5), file("later.ts", 10)];
  const identity = { options: {}, files };
  const pending = [["later.ts"]];
  const split = repartitionFailedTypecheckShard(identity, files.slice(0, 5).map((entry) => entry.path), pending, 100);
  assert.deepEqual(split.left, ["large.ts"]);
  assert.deepEqual(split.right, ["a.ts", "b.ts", "c.ts", "d.ts"]);
  assert.equal(split.maxBytes, 100);
  assert.equal(split.pending[2], pending[0]);
  assert.deepEqual(pending, [["later.ts"]]);
  const tighter = repartitionFailedTypecheckShard(identity, split.right, [["later.ts"]], 8);
  assert.equal(tighter.maxBytes, 8);
  assertCompleteCoverage(files.map((entry) => entry.path), split.pending);
  assert.throws(() => repartitionFailedTypecheckShard(identity, ["a.ts", "missing.ts"], [], 8), /전체 프로그램/u);
  assert.throws(() => repartitionFailedTypecheckShard(identity, ["a.ts", "b.ts"], [["missing.ts"]], 8), /전체 프로그램/u);
});

test("중첩 실패도 형제 그룹과 뒤의 정상 8MiB 그룹을 원래 크기로 검사한다", async () => {
  const MiB = 1024 ** 2;
  const files = [..."abcdefghijklmnop"].map((path) => file(path, MiB));
  const identity = { version: "fixture", options: {}, files };
  for (const asynchronous of [false, true]) {
    const worker = recordingWorker(identity, (paths) => paths.includes("a") && paths.length > 1);
    const report = asynchronous
      ? await verifyInShardsAsync({ maxBytes: 8 * MiB }, async (job) => worker.run(job))
      : verifyInShards({ maxBytes: 8 * MiB }, worker.run);
    assert.equal(report.complete, true);
    assert.deepEqual(worker.attempts, [
      [..."abcdefgh"], [..."abcd"], [..."ab"], ["a"], ["b"], [..."cd"], [..."efgh"], [..."ijklmnop"],
    ]);
    assert.equal(report.workers.filter((entry) => entry.retry === "bisect").length, 3);
    assert.equal(report.phases.semantic.checkedFiles, files.length);
    assertCompleteCoverage(files.map((entry) => entry.path), report.workers.filter((entry) => !entry.retry).map((entry) => entry.files));
  }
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

test("병렬 중첩 실패도 실행 중·완료한 파일을 재등록하지 않고 대기 그룹 크기와 전체 coverage를 보존한다", async () => {
  const files = Array.from({ length: 32 }, (_, index) => file(`source-${String(index).padStart(2, "0")}.ts`));
  files.push(...Array.from({ length: 50 }, (_, index) => file(`type-${index}.d.ts`, 1, true)));
  const identity = { version: "fixture", options: { skipLibCheck: true }, files };
  const byPath = new Map(files.map((entry) => [entry.path, entry]));
  const worker = recordingWorker(identity, (paths) => paths.filter((path) => !byPath.get(path).declaration).length > 2);
  const active = new Set();
  const completed = new Set();
  let inFlight = 0;
  let peakInFlight = 0;
  const report = await verifyInShardsAsync({ maxBytes: 80, workerConcurrency: 2 }, async (job) => {
    if (job.phase !== "semantic") return worker.run(job);
    for (const path of job.files) {
      assert.equal(active.has(path), false, `이미 실행 중인 파일: ${path}`);
      assert.equal(completed.has(path), false, `이미 완료한 파일: ${path}`);
      active.add(path);
    }
    peakInFlight = Math.max(peakInFlight, ++inFlight);
    await Promise.resolve();
    const result = worker.run(job);
    for (const path of job.files) {
      active.delete(path);
      if (!result.failed) completed.add(path);
    }
    inFlight -= 1;
    return result;
  });
  assert.equal(report.complete, true);
  assert.equal(peakInFlight, 2);
  assert.equal(active.size, 0);
  assert.equal(completed.size, files.length);
  assert.equal(report.workers.filter((entry) => entry.retry === "bisect").length, 12);
  for (const original of partitionFiles(identity, 80)) {
    assert.equal(worker.attempts.filter((group) => JSON.stringify(group) === JSON.stringify(original)).length, 1);
  }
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
      const failures = [];
      const report = await verifyInShardsAsync({ maxBytes: 100_000_000, fastPhases: true }, async (job) => {
        if (job.phase === "semantic" && job.files.includes(join(root, "entry.ts")) && job.files.length > 1) {
          failures.push(job.files);
          return { failed: true, memoryFailure: true, exit: 134 };
        }
        return session.runJob({ project, cwd: root, ...job });
      });
      assert.ok(failures.length >= 2);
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

test("maxActiveFiles 상한은 cost>0 밀집 파일만 분할하고 cost=0 .d.ts 1,000개 불변식과 coverage를 보존한다", () => {
  const dense = [
    file("a.ts", 10),
    file("b.ts", 10),
    ...Array.from({ length: 1_000 }, (_, i) => file(`decl-${i}.d.ts`, 50, true)),
    file("c.ts", 10),
    file("d.ts", 10),
    file("e.ts", 10),
  ];
  const skipped = { options: { skipLibCheck: true }, files: dense };
  const capped = partitionFiles(skipped, 10_000, 2);
  assert.equal(capped.length, 3);
  assert.equal(capped[0].length, 1_002); // a.ts, b.ts, and all 1,000 cost=0 .d.ts files
  assert.deepEqual(capped[1], ["c.ts", "d.ts"]);
  assert.deepEqual(capped[2], ["e.ts"]);
  assertCompleteCoverage(dense.map((entry) => entry.path), capped);

  const worker = recordingWorker(skipped, (paths) => paths.filter((p) => !p.endsWith(".d.ts")).length > 2);
  const report = verifyInShards({ maxBytes: 10_000, maxActiveFiles: 2 }, worker.run);
  assert.equal(report.complete, true);
  assert.equal(report.workers.filter((entry) => entry.retry === "bisect").length, 0);
  assert.equal(report.phases.semantic.checkedFiles, 1_005);
});
