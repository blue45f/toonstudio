import assert from "node:assert/strict";
import "./typecheck-shards-worker-memory.test.mjs";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import ts from "typescript";

import {
  assertCompleteCoverage,
  buildScopedTsconfig,
  clampHeapToFreeMemory,
  collectChangedTypecheckTargets,
  computeTypecheckShardsCacheKey,
  extractReusableCheckpoint,
  isTypecheckShardsCacheInputPath,
  mergeDiagnostics,
  parseArguments,
  parseDarwinVmStatAvailableBytes,
  partitionFiles,
  resolveAdaptiveTypecheckLimits,
  resolveRuntimeExecutionBudget,
  verifyInShards,
} from "./typecheck-shards.mjs";
import {
  loadFullProgram,
  runWorker,
  serializeDiagnostic,
  verifyProgramInputsSnapshot,
} from "./typecheck-shards-worker.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

function fixture(files, options = {}) {
  const root = mkdtempSync(join(tmpdir(), "toonstudio-full-typecheck-"));
  const config = { compilerOptions: { strict: true, noEmit: true, skipLibCheck: true, types: [], target: "ES2020", ...options }, files: ["entry.ts", "ambient.d.ts"] };
  for (const [path, text] of Object.entries({ "tsconfig.json": JSON.stringify(config), "entry.ts": "export {};", "ambient.d.ts": "export {};", ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return { root, project: join(root, "tsconfig.json"), dispose: () => rmSync(root, { recursive: true, force: true }) };
}

function fixtureRunner(context) {
  return (job) => runWorker({ ...context, cwd: context.root, ...job });
}

function optionsFor(context) {
  return { project: context.project, heapMb: 1024, maxBytes: 1024 * 1024 };
}

test("전체 문맥을 유지한 샤드는 imported 비root 오류·global/module augmentation·related diagnostics를 모두 보존한다", () => {
  const context = fixture({
    "entry.ts": 'import { value } from "./library"; const n: number = value; const a: string = (null as unknown as Window).title; const b: Augmented = { base: 1, extra: "ok" }; export {a,b,n};\n// @ts-expect-error\nconst fine = 1;\n',
    "ambient.d.ts": 'export {}; declare global { interface Window { title: string } interface Augmented { base: number } } declare module "./library" { interface Detail { extra: string } }',
    "library.ts": 'export const value: string = 9; export interface Detail { base: number } export const detail: Detail = { base: 1, extra: "ok" }; declare global { interface Augmented { extra: string } }',
  });
  try {
    const monolithic = loadFullProgram(context.project, context.root);
    const expected = mergeDiagnostics([ts.getPreEmitDiagnostics(monolithic.program).map(serializeDiagnostic)]);
    const report = verifyInShards({ ...optionsFor(context), maxBytes: 80 }, fixtureRunner(context));
    assert.equal(report.complete, true);
    assert.deepEqual(report.diagnostics, expected);
    assert.ok(report.identity.files.some((file) => file.path === join(context.root, "library.ts")));
    assert.equal(report.phases.semantic.checkedFiles, report.identity.files.length);
    assert.ok(report.workers.length > 1);
    const larger = verifyInShards(optionsFor(context), fixtureRunner(context));
    assert.notEqual(report.workers.length, larger.workers.length);
    assert.equal(larger.complete, true);
    assert.deepEqual(larger.diagnostics, report.diagnostics);
    assert.deepEqual(larger.phases.semantic, report.phases.semantic);
    assert.equal(larger.fingerprint, report.fingerprint);
    assert.equal(larger.phases.finalSnapshot.fingerprint, report.fingerprint);
    assert.equal(report.phases.finalSnapshot.fingerprint, report.fingerprint);
    assert.ok(report.diagnostics.some((item) => item.file === join(context.root, "library.ts") && item.code === 2322));
    assert.ok(report.diagnostics.some((item) => item.code === 2578));
  } finally { context.dispose(); }
});

test("skipLibCheck의 원래 의미를 변경하지 않고 declaration 파일도 coverage에 포함한다", () => {
  for (const skipLibCheck of [false, true]) {
    const context = fixture({ "ambient.d.ts": "declare const invalid: MissingType;" }, { skipLibCheck });
    try {
      const report = verifyInShards(optionsFor(context), fixtureRunner(context));
      const mono = loadFullProgram(context.project, context.root);
      assert.deepEqual(report.diagnostics, mergeDiagnostics([ts.getPreEmitDiagnostics(mono.program).map(serializeDiagnostic)]));
      assert.equal(report.diagnostics.some((item) => item.code === 2304), !skipLibCheck);
      assert.equal(report.complete, true);
    } finally { context.dispose(); }
  }
});

test("구문·전역·config/options 오류를 성공이나 완전한 의미 검사로 기록하지 않는다", () => {
  for (const [files, options, code] of [
    [{ "entry.ts": "const broken: = ; const other: string = 1;" }, {}, 1110],
    [{}, { noLib: true }, 2318],
    [{}, { target: "not-a-target" }, 6046],
    [{}, { module: "NodeNext", moduleResolution: "Classic" }, 5109],
  ]) {
    const context = fixture(files, options);
    try {
      const report = verifyInShards(optionsFor(context), fixtureRunner(context));
      assert.ok(report.diagnostics.some((item) => item.code === code), JSON.stringify(report.diagnostics));
      if (code !== 6046) assert.equal(report.complete, false);
    } finally { context.dispose(); }
  }
});

test("미검사·중복·범위 밖 coverage를 거부한다", () => {
  assert.throws(() => assertCompleteCoverage(["a", "b"], [["a"]]), /끝나지/u);
  assert.throws(() => assertCompleteCoverage(["a", "b"], [["a", "a", "b"]]), /중복/u);
  assert.throws(() => assertCompleteCoverage(["a"], [["a", "x"]]), /알 수 없는/u);
});

test("메모리 실패만 작은 그룹으로 재시도하고 단일 파일 실패를 통과로 처리하지 않는다", () => {
  const identity = { version: "fixture", options: {}, files: ["a", "b", "c"].map((path) => ({ path, bytes: 1 })) };
  const calls = [];
  const worker = (job) => {
    calls.push(job);
    if (job.phase === "inventory") return { identity, fingerprint: "same" };
    if (job.phase === "preflight") return { fingerprint: "same", semanticAllowed: true, diagnostics: [] };
    if (job.files.length > 1) return { failed: true, memoryFailure: true, exit: 134 };
    return { checked: job.files, fingerprint: "same", diagnostics: [], elapsedMs: 1, peakRssBytes: 1 };
  };
  const report = verifyInShards({ maxBytes: 100 }, worker);
  assert.equal(report.complete, true);
  assert.equal(report.phases.semantic.checkedFiles, 3);
  assert.ok(report.workers.some((item) => item.retry === "bisect"));
  const failed = verifyInShards({ maxBytes: 1 }, (job) => job.phase === "semantic" ? { failed: true, memoryFailure: true } : worker(job));
  assert.equal(failed.complete, false);
  assert.ok(failed.failure);
});

test("stderr 없는 worker 중단도 단계·종료 코드·signal을 보존한다", () => {
  const identity = { version: "fixture", options: {}, files: [{ path: "a", bytes: 1 }] };
  for (const failedPhase of ["inventory", "preflight", "finalSnapshot"]) {
    let inventoryCount = 0;
    assert.throws(() => verifyInShards({ maxBytes: 100 }, (job) => {
      const phase = job.phase === "inventory" && inventoryCount++ > 0 ? "finalSnapshot" : job.phase;
      if (phase === failedPhase) return { failed: true, memoryFailure: true, exit: null, signal: "SIGKILL", message: "" };
      if (job.phase === "inventory") return { identity, fingerprint: "same" };
      if (job.phase === "preflight") return { fingerprint: "same", semanticAllowed: true, diagnostics: [] };
      return { checked: job.files, fingerprint: "same", diagnostics: [], elapsedMs: 1, peakRssBytes: 1 };
    }), /exit=null.*signal=SIGKILL/u, failedPhase);
  }
});

test("샤드 응답 누락과 worker snapshot 불일치를 거부한다", () => {
  const identity = { version: "fixture", options: {}, files: [{ path: "a", bytes: 1 }] };
  for (const response of [{ fingerprint: "different", checked: ["a"] }, { fingerprint: "same", checked: [] }]) {
    assert.throws(() => verifyInShards({ maxBytes: 10 }, (job) => {
      if (job.phase === "inventory") return { identity, fingerprint: "same" };
      if (job.phase === "preflight") return { fingerprint: "same", semanticAllowed: true, diagnostics: [] };
      return response;
    }), /fingerprint|끝나지/u);
  }
});

test("내용이 바뀌면 같은 파일 목록이어도 worker가 stale 검사 증거를 거부한다", () => {
  const context = fixture({});
  try {
    const before = runWorker({ ...context, cwd: context.root, phase: "inventory" });
    writeFileSync(join(context.root, "entry.ts"), "export const changed = 1;");
    assert.throws(() => runWorker({ ...context, cwd: context.root, phase: "semantic", fingerprint: before.fingerprint, files: [join(context.root, "entry.ts")] }), /바뀌/u);
  } finally { context.dispose(); }
});

test("emit·incremental 프로젝트를 조용히 약화해 검사하지 않는다", () => {
  for (const option of [{ noEmit: false }, { declaration: true }, { incremental: true }, { composite: true }]) {
    const context = fixture({}, option);
    try { assert.throws(() => runWorker({ ...context, cwd: context.root, phase: "inventory" }), /전용/u); }
    finally { context.dispose(); }
  }
});

test("CLI는 독립 프로세스로 검사해 manifest와 진단 실패 종료 코드를 남긴다", () => {
  const context = fixture({ "entry.ts": "const n: string = 1; export {n};" }, { skipLibCheck: true });
  try {
    const reportPath = join(context.root, "report.json");
    const result = spawnSync(process.execPath, [fileURLToPath(new URL("./typecheck-shards.mjs", import.meta.url)),
      "--project", context.project, "--report", reportPath, "--heap-mb", "1024"], { encoding: "utf8" });
    assert.equal(result.status, 1, result.stderr);
    const report = JSON.parse(readFileSync(reportPath));
    assert.equal(report.complete, true);
    assert.ok(report.diagnostics.some((item) => item.code === 2322));
    assert.equal(report.phases.semantic.checkedFiles, report.identity.files.length);
    const cli = spawnSync(process.execPath, [fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url)),
      "--project", context.project, "--pretty", "false"], { encoding: "utf8", cwd: context.root });
    assert.equal(cli.status, 2);
    const cliCodes = [...`${cli.stdout}${cli.stderr}`.matchAll(/error TS(\d+):/gu)].map((match) => Number(match[1])).sort();
    assert.deepEqual(report.diagnostics.map((item) => item.code).sort(), cliCodes);
  } finally { context.dispose(); }
});

test("CLI 인자와 바이트 예산은 검증하고 모든 파일을 한 번씩 분할한다", () => {
  assert.throws(() => parseArguments(["--heap-mb", "0"]), /1024/u);
  assert.throws(() => parseArguments(["--project"]), /지정/u);
  assert.throws(() => parseArguments(["--skip-errors"]), /알 수 없는/u);
  const identity = { options: { skipLibCheck: true }, files: [{ path: "lib", declaration: true, bytes: 1000 }, { path: "a", bytes: 4 }, { path: "b", bytes: 4 }] };
  const groups = partitionFiles(identity, 4);
  assert.deepEqual(groups, [["lib", "a"], ["b"]]);
  assertCompleteCoverage(identity.files.map((item) => item.path), groups);
});

test("호스트 메모리 적응형 튜닝은 CI 7~16GB 러너를 8192MB로 보호하고 32GB+ 로컬 머신의 OOM 분할을 줄인다", () => {
  const GiB = 1024 ** 3;
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 7 * GiB, isCi: true }), {
    heapMb: 8192, maxBytes: 4 * 1024 * 1024, tier: "ci-safe", totalMemoryGiB: 7,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 16 * GiB, isCi: true }), {
    heapMb: 8192, maxBytes: 4 * 1024 * 1024, tier: "ci-safe", totalMemoryGiB: 16,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 32 * GiB, isCi: true }), {
    heapMb: 8192, maxBytes: 4 * 1024 * 1024, tier: "ci-safe", totalMemoryGiB: 32,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 24 * GiB, isCi: false }), {
    heapMb: 12288, maxBytes: 16 * 1024 * 1024, tier: "local-24g", totalMemoryGiB: 24,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 32 * GiB, isCi: false }), {
    heapMb: 16384, maxBytes: 32 * 1024 * 1024, tier: "local-32g", totalMemoryGiB: 32,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 64 * GiB, isCi: false }), {
    heapMb: 24576, maxBytes: 64 * 1024 * 1024, tier: "local-48g+", totalMemoryGiB: 64,
  });

  // 명시 --heap-mb 미지정 시 로컬 32GB는 자동 확장, CI는 안전 8192MB 유지
  const localDefault = parseArguments([], { totalMemoryBytes: 32 * GiB, isCi: false, env: {} });
  assert.equal(localDefault.heapMb, 16384);
  assert.equal(localDefault.maxBytes, 32 * 1024 * 1024);
  assert.equal(localDefault.tuningTier, "local-32g");

  const ciDefault = parseArguments([], { totalMemoryBytes: 16 * GiB, isCi: true, env: { CI: "1" } });
  assert.equal(ciDefault.heapMb, 8192);
  assert.equal(ciDefault.tuningTier, "ci-safe");

  // 명시 --heap-mb 1024 단독 지정은 그대로 존중하고, --auto-tune 지정 시 로컬만 확장·CI는 8192MB 상한
  const explicit = parseArguments(["--heap-mb", "1024"], { totalMemoryBytes: 32 * GiB, isCi: false, env: {} });
  assert.equal(explicit.heapMb, 1024);
  assert.equal(explicit.tuningTier, "explicit");

  const localAuto = parseArguments(["--heap-mb", "8192", "--max-source-bytes", "12582912", "--auto-tune"], {
    totalMemoryBytes: 32 * GiB, isCi: false, env: {},
  });
  assert.equal(localAuto.heapMb, 16384);
  assert.equal(localAuto.maxBytes, 32 * 1024 * 1024);

  const ciAuto = parseArguments(["--heap-mb", "16384", "--auto-tune"], {
    totalMemoryBytes: 32 * GiB, isCi: true, env: { CI: "1" },
  });
  assert.equal(ciAuto.heapMb, 8192);
  assert.equal(ciAuto.tuningTier, "ci-safe");
});

test("동일 fingerprint 완료 체크포인트는 의미 워커 재실행 없이 재사용하고 1바이트 변경이나 --no-cache 시 즉시 무효화한다", () => {
  const context = fixture({ "entry.ts": "export const broken: number = 'oops';" }, { skipLibCheck: true });
  try {
    const firstCalls = [];
    const trackingRunner = (calls) => (job) => {
      calls.push(job.phase);
      return fixtureRunner(context)(job);
    };
    const first = verifyInShards({ ...optionsFor(context), maxBytes: 40 }, trackingRunner(firstCalls));
    assert.equal(first.complete, true);
    assert.ok(first.diagnostics.some((item) => item.code === 2322));
    assert.ok(firstCalls.includes("semantic"));

    // 1) 동일 fingerprint 재실행: inventory 1회만으로 완료 체크포인트 재사용 + 실패 진단 100% 보존
    const reuseCalls = [];
    const reused = verifyInShards(
      { ...optionsFor(context), maxBytes: 40, resumeCheckpoint: first },
      trackingRunner(reuseCalls),
    );
    assert.deepEqual(reuseCalls, ["inventory"]);
    assert.equal(reused.complete, true);
    assert.equal(reused.cacheReuse?.mode, "complete");
    assert.deepEqual(reused.diagnostics, first.diagnostics);

    // 2) --no-cache 지정 시 체크포인트를 우회해 전체 재검사
    const freshCalls = [];
    const fresh = verifyInShards(
      { ...optionsFor(context), maxBytes: 40, resumeCheckpoint: first, noCache: true },
      trackingRunner(freshCalls),
    );
    assert.ok(freshCalls.includes("preflight"));
    assert.ok(freshCalls.includes("semantic"));
    assert.equal(fresh.cacheReuse, undefined);

    // 3) 1바이트 수정 시 fingerprint가 달라져 캐시 즉시 무효화 및 정상 통과 확인
    writeFileSync(join(context.root, "entry.ts"), "export const fixed: number = 42;");
    const afterEditCalls = [];
    const afterEdit = verifyInShards(
      { ...optionsFor(context), maxBytes: 40, resumeCheckpoint: first },
      trackingRunner(afterEditCalls),
    );
    assert.ok(afterEditCalls.includes("preflight"));
    assert.ok(afterEditCalls.includes("semantic"));
    assert.equal(afterEdit.complete, true);
    assert.deepEqual(afterEdit.diagnostics, []);
  } finally { context.dispose(); }
});

test("중단된 동일 fingerprint 부분 체크포인트는 이미 검증한 샤드를 건너뛰고 남은 파일만 이어 검사한다", () => {
  const identity = {
    version: "fixture-ts",
    options: { skipLibCheck: true },
    files: [
      { path: "a.ts", bytes: 10 },
      { path: "b.ts", bytes: 10 },
      { path: "c.ts", bytes: 10 },
    ],
  };
  const partialCheckpoint = {
    schemaVersion: 1,
    project: "/repo/tsconfig.json",
    typescriptVersion: "fixture-ts",
    fingerprint: "fp-same",
    complete: false,
    phases: {
      preflight: { fingerprint: "fp-same", semanticAllowed: true, diagnostics: [] },
      semantic: { checkedFiles: 1, expectedFiles: 3 },
    },
    workers: [
      {
        files: ["a.ts"],
        checked: 1,
        fingerprint: "fp-same",
        diagnostics: [{ code: 2322, category: 1, message: "from-a", file: "a.ts" }],
        elapsedMs: 5,
        peakRssBytes: 1024,
      },
      { files: ["b.ts"], failed: true, memoryFailure: true, exit: 137 },
    ],
    diagnostics: [{ code: 2322, category: 1, message: "from-a", file: "a.ts" }],
  };

  const semanticCalls = [];
  const phases = [];
  const worker = (job) => {
    phases.push(job.phase);
    if (job.phase === "inventory") return { identity, fingerprint: "fp-same" };
    if (job.phase === "preflight") throw new Error("부분 재사용 시 preflight를 중복 실행하면 안 됩니다.");
    semanticCalls.push(job.files);
    return {
      fingerprint: "fp-same",
      checked: job.files,
      diagnostics: job.files.includes("c.ts") ? [{ code: 2304, category: 1, message: "from-c", file: "c.ts" }] : [],
      elapsedMs: 2,
      peakRssBytes: 2048,
    };
  };

  const report = verifyInShards(
    { project: "/repo/tsconfig.json", heapMb: 8192, maxBytes: 10, resumeCheckpoint: partialCheckpoint },
    worker,
  );
  assert.equal(report.complete, true);
  assert.equal(report.cacheReuse?.mode, "partial");
  assert.equal(report.cacheReuse?.reusedFiles, 1);
  assert.deepEqual(semanticCalls, [["b.ts"], ["c.ts"]]);
  assert.deepEqual(phases, ["inventory", "semantic", "semantic", "inventory"]);
  assert.equal(report.phases.semantic.checkedFiles, 3);
  assert.deepEqual(report.diagnostics.map((d) => d.code).sort(), [2304, 2322]);

  // 메모리에 맞춰 그룹 크기가 바뀌어도 성공한 파일과 진단, 전체 입력 지문은 같다.
  semanticCalls.length = 0;
  const larger = verifyInShards(
    { project: "/repo/tsconfig.json", heapMb: 12800, maxBytes: 20, resumeCheckpoint: partialCheckpoint }, worker,
  );
  assert.deepEqual(semanticCalls, [["b.ts", "c.ts"]]);
  assert.equal(larger.complete, true);
  assert.equal(larger.fingerprint, report.fingerprint);
  assert.deepEqual(larger.diagnostics, report.diagnostics);
  assert.deepEqual(larger.phases.semantic, report.phases.semantic);

  // 프로젝트·fingerprint 불일치 체크포인트는 거부한다
  assert.equal(
    extractReusableCheckpoint(partialCheckpoint, { project: "/other/tsconfig.json", identity, fingerprint: "fp-same" }).mode,
    "none",
  );
  assert.equal(
    extractReusableCheckpoint(partialCheckpoint, { project: "/repo/tsconfig.json", identity, fingerprint: "fp-other" }).mode,
    "none",
  );
});

test("CLI 연속 실행은 동일 fingerprint 완료 리포트를 재사용하고 종료 코드를 보존한다", () => {
  const context = fixture({ "entry.ts": "export const ok: number = 123;" }, { skipLibCheck: true });
  try {
    const reportPath = join(context.root, "report.json");
    const scriptPath = fileURLToPath(new URL("./typecheck-shards.mjs", import.meta.url));
    const cold = spawnSync(process.execPath, [scriptPath, "--project", context.project, "--report", reportPath, "--heap-mb", "1024"], {
      encoding: "utf8",
    });
    assert.equal(cold.status, 0, cold.stderr);
    const coldReport = JSON.parse(readFileSync(reportPath, "utf8"));
    assert.equal(coldReport.complete, true);
    assert.equal(coldReport.cacheReuse, undefined);

    const warm = spawnSync(process.execPath, [scriptPath, "--project", context.project, "--report", reportPath, "--heap-mb", "1024"], {
      encoding: "utf8",
    });
    assert.equal(warm.status, 0, warm.stderr);
    assert.match(warm.stdout, /완료 체크포인트 재사용/u);
    const warmReport = JSON.parse(readFileSync(reportPath, "utf8"));
    assert.equal(warmReport.complete, true);
    assert.equal(warmReport.cacheReuse?.mode, "complete");
  } finally { context.dispose(); }
});

test("CI의 명시 3MiB 환경 상한은 parse부터 실제 힙 확장과 전체 파일 분할까지 유지한다", () => {
  const runtime = { env: { CI: "1", NODE_OPTIONS: "--max-old-space-size=12288", TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: String(3 * MIB) },
    totalMemoryBytes: 16 * GIB, isCi: true };
  const parsed = parseArguments(["--heap-mb", "8192", "--max-source-bytes", String(12 * MIB)], runtime);
  const resolved = resolveRuntimeExecutionBudget(parsed, runtime);
  assert.equal(parsed.maxBytes, 3 * MIB);
  assert.equal(resolved.heapMb, Math.floor(16 * 1024 * 0.72));
  assert.equal(resolved.maxBytes, 3 * MIB);
  const environmentOnly = parseArguments(["--heap-mb", "8192"], runtime);
  assert.equal(resolveRuntimeExecutionBudget(environmentOnly, runtime).maxBytes, 3 * MIB);
  const identity = { options: { skipLibCheck: true }, files: [
    { path: "first.ts", bytes: 2 * MIB }, { path: "ambient.d.ts", bytes: 20 * MIB, declaration: true },
    { path: "second.ts", bytes: 2 * MIB }, { path: "last.ts", bytes: MIB },
  ] };
  const groups = partitionFiles(identity, resolved.maxBytes);
  assert.deepEqual(groups, partitionFiles(identity, parsed.maxBytes));
  assert.deepEqual(groups, [["first.ts", "ambient.d.ts"], ["second.ts", "last.ts"]]);
  assertCompleteCoverage(identity.files.map((file) => file.path), groups);
});

test("명시 CLI 바이트 상한은 CI·로컬의 runtime 힙 증가 뒤에도 유지한다", () => {
  for (const [isCi, totalGiB, heapMb, maxBytes] of [[true, 16, 12288, 3 * MIB], [false, 32, 16384, 6 * MIB], [false, 64, 24576, 1]]) {
    const runtime = { env: { NODE_OPTIONS: `--max-old-space-size=${heapMb}` }, isCi,
      totalMemoryBytes: totalGiB * GIB, freeMemoryBytes: totalGiB * GIB * 0.75 };
    const parsed = parseArguments(["--heap-mb", "8192", "--max-source-bytes", String(maxBytes)], runtime);
    const resolved = resolveRuntimeExecutionBudget(parsed, runtime);
    assert(resolved.heapMb > parsed.heapMb);
    assert.equal(resolved.maxBytes, maxBytes);
  }
});

test("CLI auto-tune의 기존 parse 확대는 보존하되 결정된 상한을 runtime에서 다시 올리지 않는다", () => {
  const runtime = { env: { NODE_OPTIONS: "--max-old-space-size=16384" }, totalMemoryBytes: 24 * GIB,
    freeMemoryBytes: 20 * GIB, isCi: false };
  const args = ["--heap-mb", "8192", "--max-source-bytes", String(3 * MIB), "--auto-tune"];
  const parsed = parseArguments(args, runtime);
  assert.equal(parsed.heapMb, 12288);
  assert.equal(parsed.maxBytes, 16 * MIB);
  const resolved = resolveRuntimeExecutionBudget(parsed, runtime);
  assert.equal(resolved.heapMb, 16384);
  assert.equal(resolved.maxBytes, parsed.maxBytes);
  const explicitEnvironment = { ...runtime, env: { ...runtime.env, TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: String(3 * MIB) } };
  assert.equal(resolveRuntimeExecutionBudget(parseArguments(args, explicitEnvironment), explicitEnvironment).maxBytes, 3 * MIB);
});

test("명시 바이트 상한이 없는 실행은 기존 adaptive 확장과 낮은 메모리 축소를 유지한다", () => {
  for (const [totalGiB, nodeHeapMb, expectedBytes] of [[16, 12288, 8 * MIB], [32, 16384, 32 * MIB]]) {
    const runtime = { env: { CI: "1", NODE_OPTIONS: `--max-old-space-size=${nodeHeapMb}` }, totalMemoryBytes: totalGiB * GIB, isCi: true };
    const parsed = parseArguments(["--heap-mb", "8192"], runtime);
    assert.equal(resolveRuntimeExecutionBudget(parsed, runtime).maxBytes, expectedBytes);
  }
  const lowMemory = { env: {}, totalMemoryBytes: 32 * GIB, freeMemoryBytes: 3 * GIB, isCi: false };
  const parsed = parseArguments(["--max-source-bytes", String(6 * MIB)], { ...lowMemory, freeMemoryBytes: 24 * GIB });
  const resolved = resolveRuntimeExecutionBudget(parsed, lowMemory);
  assert.equal(resolved.maxBytes, 2 * MIB);
});

test("호스팅 CI의 초기 바이트 예산은 명시된 경우에만 기본 CLI 값을 덮어쓴다", () => {
  const args = ["--heap-mb", "8192", "--max-source-bytes", "12582912"];
  const local = parseArguments(args, {});
  assert.equal(local.maxBytes, 12582912);
  for (const maxBytes of [3145728, 6291456]) {
    const hosted = parseArguments(args, { TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: String(maxBytes) });
    assert.deepEqual(hosted, { ...local, maxBytes });
  }
  assert.equal(parseArguments([], {}).maxBytes, 4 * 1024 * 1024);
  for (const value of ["", "0", "-1", "2.5", "NaN", "Infinity", "9007199254740992"]) {
    assert.throws(() => parseArguments(args, { TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: value }),
      /TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES/u);
  }
  assert.throws(() => parseArguments(["--max-source-bytes", "0"], { TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: "6291456" }),
    /--max-source-bytes/u);
});

test("명시 바이트 상한이 없으면 NODE_OPTIONS에 따라 16GiB CI의 예산은 8MiB로, 32GiB 로컬의 예산은 32MiB로 확장한다", () => {
  const base = parseArguments(
    ["--heap-mb", "8192"],
    { CI: "1" },
  );
  const runner16g = resolveRuntimeExecutionBudget(base, {
    env: { NODE_OPTIONS: "--max-old-space-size=12288" },
    totalMemoryBytes: 16 * 1024 ** 3,
  });
  assert.equal(runner16g.heapMb, Math.floor(16 * 1024 * 0.72));
  assert.equal(runner16g.maxBytes, 8 * 1024 * 1024);

  const local32g = resolveRuntimeExecutionBudget(base, {
    env: { NODE_OPTIONS: "--max-old-space-size=16384" },
    totalMemoryBytes: 32 * 1024 ** 3,
  });
  assert.equal(local32g.heapMb, 16384);
  assert.equal(local32g.maxBytes, 32 * 1024 * 1024);

  // 7GiB 러너나 NODE_OPTIONS 상향이 없는 경우는 기존 8192MB·4MiB 예산을 유지한다.
  const runner7g = resolveRuntimeExecutionBudget(base, {
    env: { NODE_OPTIONS: "--max-old-space-size=12288" },
    totalMemoryBytes: 7 * 1024 ** 3,
  });
  assert.deepEqual(runner7g, base);

  const unchanged = resolveRuntimeExecutionBudget(base, {
    env: { NODE_OPTIONS: "--max-old-space-size=8192" },
    totalMemoryBytes: 16 * 1024 ** 3,
  });
  assert.deepEqual(unchanged, base);
});

test("같은 크기에서 반복 실패하는 그룹도 각각 이분해 전체 coverage를 완료한다", () => {
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"].map((path) => ({ path, bytes: 10 }));
  const identity = { version: "fixture", options: {}, files };
  const semanticBatches = [];
  const worker = (job) => {
    if (job.phase === "inventory") return { identity, fingerprint: "same" };
    if (job.phase === "preflight") return { fingerprint: "same", semanticAllowed: true, diagnostics: [] };
    semanticBatches.push(job.files);
    if (job.files.length > 2) return { failed: true, memoryFailure: true, exit: 134 };
    return { checked: job.files, fingerprint: "same", diagnostics: [], elapsedMs: 1, peakRssBytes: 1 };
  };
  const report = verifyInShards({ maxBytes: 40 }, worker);
  assert.equal(report.complete, true);
  assert.equal(report.phases.semantic.checkedFiles, 8);
  // 두 번째 그룹은 원래 크기로 확인하고 실제 실패한 뒤에만 나눠 빠짐없이 검사한다.
  const oomRetries = report.workers.filter((item) => item.retry === "bisect");
  assert.equal(oomRetries.length, 2);
  assert.deepEqual(semanticBatches, [
    ["a", "b", "c", "d"], ["a", "b"], ["c", "d"],
    ["e", "f", "g", "h"], ["e", "f"], ["g", "h"],
  ]);
  assertCompleteCoverage(files.map((file) => file.path), report.workers.filter((item) => !item.retry).map((item) => item.files));
});

test("CI의 명시 3MiB 바이트 상한은 16GiB 러너에서 힙이 11796MB로 커져도 유지하고 7GiB에서도 유지한다", () => {
  const ciBase = parseArguments(
    ["--heap-mb", "8192", "--max-source-bytes", "12582912"],
    { CI: "1", TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: "3145728" },
  );
  assert.equal(ciBase.heapMb, 8192);
  assert.equal(ciBase.maxBytes, 3145728);

  const runner16g = resolveRuntimeExecutionBudget(ciBase, {
    env: { NODE_OPTIONS: "--max-old-space-size=12288" },
    totalMemoryBytes: 16 * 1024 ** 3,
  });
  assert.equal(runner16g.heapMb, Math.floor(16 * 1024 * 0.72));
  assert.equal(runner16g.maxBytes, 3 * 1024 * 1024);

  const runner7g = resolveRuntimeExecutionBudget(ciBase, {
    env: { NODE_OPTIONS: "--max-old-space-size=12288" },
    totalMemoryBytes: 7 * 1024 ** 3,
  });
  assert.deepEqual(runner7g, ciBase);
});

test("fastPhases는 inventory-preflight 결합과 SHA-256 verify-snapshot으로 불필요한 전체 프로그램 재로드를 제거하면서도 1바이트 변경·신규 파일·변조를 fail-closed로 탐지한다", () => {
  const context = fixture({
    "entry.ts": 'import { ok } from "./lib"; export const n: number = ok;',
    "lib.ts": "export const ok: number = 1;",
  }, { skipLibCheck: true });
  try {
    const coldPhases = [];
    const cold = verifyInShards(
      { ...optionsFor(context), maxBytes: 40, fastPhases: true },
      (job) => {
        coldPhases.push(job.phase);
        return fixtureRunner(context)(job);
      },
    );
    assert.equal(cold.complete, true);
    assert.deepEqual(cold.diagnostics, []);
    assert.equal(coldPhases[0], "inventory-preflight");
    assert.equal(coldPhases.at(-1), "verify-snapshot");
    assert.ok(!coldPhases.includes("inventory"));
    assert.ok(!coldPhases.includes("preflight"));
    assert.equal(cold.phases.finalSnapshot.fastVerified, true);

    // 1) 동일 입력 재실행은 전체 ts.createProgram 없이 verify-snapshot 1회만으로 완료 체크포인트 재사용
    const warmPhases = [];
    const warm = verifyInShards(
      { ...optionsFor(context), maxBytes: 40, fastPhases: true, resumeCheckpoint: cold },
      (job) => {
        warmPhases.push(job.phase);
        return fixtureRunner(context)(job);
      },
    );
    assert.deepEqual(warmPhases, ["verify-snapshot"]);
    assert.equal(warm.complete, true);
    assert.equal(warm.cacheReuse?.mode, "complete");

    // 2) 체크포인트 fingerprint 변조는 즉시 거부(matched: false)
    assert.equal(
      verifyProgramInputsSnapshot(context.project, context.root, cold.identity, "0".repeat(64)).matched,
      false,
    );

    // 3) 1바이트 소스 변경 시 verify-snapshot이 즉시 불일치를 보고하고 전체 재검사로 전환
    writeFileSync(join(context.root, "lib.ts"), 'export const ok: string = "broken";');
    assert.equal(
      verifyProgramInputsSnapshot(context.project, context.root, cold.identity, cold.fingerprint).matched,
      false,
    );
    const afterEditPhases = [];
    const afterEdit = verifyInShards(
      { ...optionsFor(context), maxBytes: 40, fastPhases: true, resumeCheckpoint: cold },
      (job) => {
        afterEditPhases.push(job.phase);
        return fixtureRunner(context)(job);
      },
    );
    assert.equal(afterEditPhases[0], "verify-snapshot");
    assert.equal(afterEditPhases[1], "inventory-preflight");
    assert.equal(afterEdit.complete, true);
    assert.ok(afterEdit.diagnostics.some((item) => item.code === 2322));
  } finally {
    context.dispose();
  }
});

test("완료 체크포인트 재사용은 워커 coverage 누락·진단 변조·preflight 불허를 fail-closed로 거부한다", () => {
  const identity = {
    version: "fixture-ts",
    options: { skipLibCheck: true },
    files: [{ path: "a.ts", bytes: 10 }, { path: "b.ts", bytes: 10 }],
  };
  const validComplete = {
    schemaVersion: 1,
    project: "/repo/tsconfig.json",
    typescriptVersion: "fixture-ts",
    fingerprint: "fp-same",
    complete: true,
    phases: {
      preflight: { fingerprint: "fp-same", semanticAllowed: true, diagnostics: [] },
      semantic: { checkedFiles: 2, expectedFiles: 2 },
      finalSnapshot: { fingerprint: "fp-same" },
    },
    workers: [
      { files: ["a.ts"], checked: 1, fingerprint: "fp-same", diagnostics: [] },
      { files: ["b.ts"], checked: 1, fingerprint: "fp-same", diagnostics: [{ code: 2322, category: 1, message: "err", file: "b.ts" }] },
    ],
    diagnostics: [{ code: 2322, category: 1, message: "err", file: "b.ts" }],
  };
  assert.equal(extractReusableCheckpoint(validComplete, { project: "/repo/tsconfig.json", identity, fingerprint: "fp-same" }).mode, "complete");

  // 1) 최상위 diagnostics를 빈 배열로 변조해 워커 오류를 숨기면 완료 재사용 거부
  const hiddenError = structuredClone(validComplete);
  hiddenError.diagnostics = [];
  assert.notEqual(extractReusableCheckpoint(hiddenError, { project: "/repo/tsconfig.json", identity, fingerprint: "fp-same" }).mode, "complete");

  // 2) 워커 목록에서 b.ts가 빠졌는데 checkedFiles만 2로 기록된 손상 리포트는 완료 재사용 거부
  const missingWorker = structuredClone(validComplete);
  missingWorker.workers = [validComplete.workers[0]];
  missingWorker.diagnostics = [];
  assert.notEqual(extractReusableCheckpoint(missingWorker, { project: "/repo/tsconfig.json", identity, fingerprint: "fp-same" }).mode, "complete");

  // 3) preflight semanticAllowed가 false이면 완전 폐기
  const blockedPreflight = structuredClone(validComplete);
  blockedPreflight.phases.preflight.semanticAllowed = false;
  assert.equal(extractReusableCheckpoint(blockedPreflight, { project: "/repo/tsconfig.json", identity, fingerprint: "fp-same" }).mode, "none");
});

test("typecheck-shards 캐시 키는 비웹·문서 변경에 불변이고 웹·패키지·설정·mts 변경에 즉시 달라진다", () => {
  for (const included of [
    "pnpm-lock.yaml",
    "tsconfig.json",
    "package.json",
    "apps/web/src/app/main.tsx",
    "apps/web/public/assets/3d/environments/refined-v6/manifest.json",
    "packages/core/src/index.ts",
    "crates/studio-engine-vello/pkg/studio_engine_vello.d.ts",
    "config/studio-production-toolchain.json",
    "scripts/verify-studio-menus.mts",
    "scripts/typecheck-shards.mjs",
    "docs/example.mts",
  ]) {
    assert.equal(isTypecheckShardsCacheInputPath(included), true, included);
  }
  for (const excluded of [
    ".github/workflows/ci.yml",
    "docs/operations/ai-deployment-quickstart.md",
    "apps/api/src/main.ts",
    "apps/api/scripts/tool.mts",
    "apps/admin-web/src/App.tsx",
    "apps/brush-lab/src/main.ts",
    "apps/web/public/assets/3d/model.glb",
    "apps/web/src/styles/app.css",
  ]) {
    assert.equal(isTypecheckShardsCacheInputPath(excluded), false, excluded);
  }

  const baseTree = [
    "100644 blob 1111111111111111111111111111111111111111\tpnpm-lock.yaml",
    "100644 blob 2222222222222222222222222222222222222222\tapps/web/src/app/main.tsx",
    "100644 blob 3333333333333333333333333333333333333333\tdocs/README.md",
    "100644 blob 4444444444444444444444444444444444444444\t.github/workflows/ci.yml",
  ];
  const digest = (entries) => computeTypecheckShardsCacheKey({
    run: (_cmd, args, opts) => {
      assert.deepEqual(args, ["ls-tree", "-r", "-z", "HEAD"]);
      assert.equal(opts.env.GIT_NO_LAZY_FETCH, "1");
      return `${entries.join("\0")}\0`;
    },
  });
  const initial = digest(baseTree);
  assert.match(initial, /^[a-f0-9]{64}$/u);
  // 문서·워크플로만 바뀌면 캐시 키 동일
  const docAndWorkflowChanged = digest([
    baseTree[0],
    baseTree[1],
    "100644 blob aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\tdocs/README.md",
    "100644 blob bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\t.github/workflows/ci.yml",
  ]);
  assert.equal(docAndWorkflowChanged, initial);
  // 웹 소스 변경 시 즉시 달라짐
  const webChanged = digest([
    baseTree[0],
    "100644 blob cccccccccccccccccccccccccccccccccccccccc\tapps/web/src/app/main.tsx",
    baseTree[2],
    baseTree[3],
  ]);
  assert.notEqual(webChanged, initial);

  // 실제 CLI --print-cache-key 동작 확인
  const cli = spawnSync(process.execPath, [
    fileURLToPath(new URL("./typecheck-shards.mjs", import.meta.url)),
    "--print-cache-key",
  ], { encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout.trim(), /^[a-f0-9]{64}$/u);
});

test("가용 메모리(freemem)가 부족한 로컬 환경에서는 --heap-mb 미지정 시 안전 상한으로 자동 클램프하고 CI는 영향받지 않는다", () => {
  const GiB = 1024 ** 3;
  // 32GiB 로컬 머신이지만 병렬 워크트리로 여유 RAM이 3.5GiB뿐인 상황
  const clamped = resolveAdaptiveTypecheckLimits({
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 3.5 * GiB,
    isCi: false,
  });
  assert.equal(clamped.memoryClamped, true);
  assert.equal(clamped.freeMemoryGiB, 3.5);
  assert.equal(clamped.unclampedHeapMb, 16384);
  assert.ok(clamped.heapMb >= 1024 && clamped.heapMb <= 3072, `예상 클램프 힙 범위 초과: ${clamped.heapMb}`);
  assert.equal(clamped.maxBytes, 2 * 1024 * 1024);
  assert.equal(clamped.tier, "local-32g+free-clamped");

  // --heap-mb 미지정 parseArguments는 가용 메모리 가드 메타데이터와 안전한 힙을 반영한다
  const parsed = parseArguments([], {
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 3.0 * GiB,
    isCi: false,
    env: {},
  });
  assert.equal(parsed.explicitHeap, false);
  assert.equal(parsed.memoryGuard?.clamped, true);
  assert.ok(parsed.heapMb <= 2560, `3GiB 가용 메모리에서 힙이 안전 상한 이하여야 함: ${parsed.heapMb}`);

  // --auto-tune도 여유 메모리가 부족할 때는 16GiB로 무리하게 올리지 않고 클램프한다
  const autoTight = parseArguments(["--heap-mb", "8192", "--auto-tune"], {
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 3.5 * GiB,
    isCi: false,
    env: {},
  });
  assert.equal(autoTight.memoryGuard?.clamped, true);
  assert.ok(autoTight.heapMb < 4096);

  // 가용 메모리가 15GiB이면 --heap-mb 8192 --auto-tune은 8192에 묶이지 않고 안전 상한(~12GiB)까지 확장한다
  const autoModerate = parseArguments(["--heap-mb", "8192", "--auto-tune"], {
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 15 * GiB,
    isCi: false,
    env: {},
  });
  assert.equal(autoModerate.memoryGuard?.clamped, true);
  assert.ok(autoModerate.heapMb >= 12000 && autoModerate.heapMb < 16384, `예상 범위(12000~16383): ${autoModerate.heapMb}`);

  // NODE_OPTIONS 상향도 가용 메모리 상한을 넘지 못한다
  const runtimeCapped = resolveRuntimeExecutionBudget(parsed, {
    env: { NODE_OPTIONS: "--max-old-space-size=16384" },
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 3.0 * GiB,
    isCi: false,
  });
  assert.ok(runtimeCapped.heapMb <= 2560);

  // 명시 --heap-mb 8192는 값을 강제 변경하지 않고 경고 메시지를 남긴다
  const explicit = parseArguments(["--heap-mb", "8192"], {
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 3.0 * GiB,
    isCi: false,
    env: {},
  });
  assert.equal(explicit.explicitHeap, true);
  assert.equal(explicit.heapMb, 8192);
  const explicitRuntime = resolveRuntimeExecutionBudget(explicit, {
    env: {},
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 3.0 * GiB,
    isCi: false,
  });
  assert.equal(explicitRuntime.heapMb, 8192);
  assert.match(explicitRuntime.memoryWarning ?? "", /가용 메모리/u);

  // CI 환경은 기존 ci-safe(8192MB) 동작을 그대로 유지한다
  const ciUnchanged = resolveAdaptiveTypecheckLimits({
    totalMemoryBytes: 16 * GiB,
    freeMemoryBytes: 2.0 * GiB,
    isCi: true,
  });
  assert.deepEqual(ciUnchanged, {
    heapMb: 8192,
    maxBytes: 4 * 1024 * 1024,
    tier: "ci-safe",
    totalMemoryGiB: 16,
  });

  // clampHeapToFreeMemory는 비정상 입력(0/NaN)에 대해 원본을 유지한다
  assert.equal(clampHeapToFreeMemory(8192, 4 * 1024 * 1024, 0).clamped, false);

  // macOS vm_stat 출력은 free+inactive+speculative+purgeable 회수 가능 페이지를 합산한다
  const sampleVmStat = [
    "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
    "Pages free:                                   200000.",
    "Pages active:                                 500000.",
    "Pages inactive:                               400000.",
    "Pages speculative:                             50000.",
    "Pages purgeable:                               20000.",
  ].join("\n");
  assert.equal(parseDarwinVmStatAvailableBytes(sampleVmStat), (200000 + 400000 + 50000 + 20000) * 16384);
});

test("로컬 --changed-only는 변경 파일과 전이 의존성만 스코프 검사하고, CI·전역 설정 변경은 전체 샤드로 유지한다", () => {
  const GiB = 1024 ** 3;
  // CI에서는 --changed-only를 자동 해제해 전체 샤드 검증을 100% 유지한다
  const ciChanged = parseArguments(["--changed-only"], {
    totalMemoryBytes: 16 * GiB,
    isCi: true,
    env: { CI: "1" },
  });
  assert.equal(ciChanged.changedOnly, false);
  assert.equal(ciChanged.changedOnlyBypassedForCi, true);

  // 로컬에서는 --changed-only가 별도 리포트 경로를 사용해 전체 체크포인트 캐시를 오염시키지 않는다
  const localChanged = parseArguments(["--changed-only", "--base=origin/main"], {
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 16 * GiB,
    isCi: false,
    env: {},
  });
  assert.equal(localChanged.changedOnly, true);
  assert.match(localChanged.report, /report\.changed-only\.json$/u);

  // changed-only 스코프 리포트는 전체 체크포인트 재사용 대상에서 fail-closed로 제외된다
  assert.equal(
    extractReusableCheckpoint(
      {
        schemaVersion: 1,
        scope: "changed-only",
        project: "/repo/tsconfig.json",
        typescriptVersion: "fixture-ts",
        fingerprint: "fp",
        complete: true,
        diagnostics: [],
        phases: { preflight: { fingerprint: "fp", semanticAllowed: true, diagnostics: [] } },
        workers: [],
      },
      { project: "/repo/tsconfig.json", identity: { version: "fixture-ts", files: [] }, fingerprint: "fp" },
    ).mode,
    "none",
  );

  // 전역 설정/선언 변경 시 fallback-full 반환 확인
  const fallbackConfig = collectChangedTypecheckTargets({
    cwd: "/repo",
    explicitFiles: ["tsconfig.json", "apps/web/src/app/main.tsx"],
  });
  assert.equal(fallbackConfig.mode, "fallback-full");
  const fallbackDts = collectChangedTypecheckTargets({
    cwd: "/repo",
    explicitFiles: ["apps/web/src/shared/types/global.d.ts"],
  });
  assert.equal(fallbackDts.mode, "fallback-full");

  // 실제 픽스처에서 변경된 파일(broken.ts)의 타입 오류만 빠르게 잡아내고 정상 파일(good.ts)은 통과시킨다
  const context = fixture({
    "ambient.d.ts": "export {}; declare global { interface ScopedGlobal { ok: string } }",
    "good.ts": 'import { helper } from "./helper"; export const answer: number = helper(1); export const g: ScopedGlobal = { ok: "yes" };',
    "helper.ts": "export function helper(n: number): number { return n + 1; }",
    "broken.ts": 'export const mismatch: number = "not-a-number";',
  }, { skipLibCheck: true });
  try {
    const scriptPath = fileURLToPath(new URL("./typecheck-shards.mjs", import.meta.url));
    const goodReport = join(context.root, "good.report.json");
    const goodRun = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--project", context.project,
        "--report", goodReport,
        "--changed-only",
        "--changed-files", join(context.root, "good.ts"),
      ],
      { encoding: "utf8", env: { ...process.env, CI: "", GITHUB_ACTIONS: "" } },
    );
    assert.equal(goodRun.status, 0, `${goodRun.stdout}\n${goodRun.stderr}`);
    const parsedGood = JSON.parse(readFileSync(goodReport, "utf8"));
    assert.equal(parsedGood.scope, "changed-only");
    assert.equal(parsedGood.complete, true);

    const badReport = join(context.root, "bad.report.json");
    const badRun = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--project", context.project,
        "--report", badReport,
        "--changed-only",
        "--changed-files", join(context.root, "broken.ts"),
      ],
      { encoding: "utf8", env: { ...process.env, CI: "", GITHUB_ACTIONS: "" } },
    );
    assert.equal(badRun.status, 1, `${badRun.stdout}\n${badRun.stderr}`);
    const parsedBad = JSON.parse(readFileSync(badReport, "utf8"));
    assert.equal(parsedBad.scope, "changed-only");
    assert.ok(parsedBad.diagnostics.some((item) => item.code === 2322));

    // buildScopedTsconfig가 ambient .d.ts를 보존하는지 직접 확인
    const scopedPath = buildScopedTsconfig({
      project: context.project,
      files: [join(context.root, "good.ts")],
      scratchDir: context.root,
    });
    const scopedJson = JSON.parse(readFileSync(scopedPath, "utf8"));
    assert.ok(scopedJson.files.some((item) => item.endsWith("ambient.d.ts")));
    assert.ok(scopedJson.files.some((item) => item.endsWith("good.ts")));
  } finally {
    context.dispose();
  }
});
