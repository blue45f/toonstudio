import { sliceRunnerShardGroups } from "./lib/typecheck-runner-shards.mjs";
import assert from "node:assert/strict";
import "./typecheck-shards-worker-memory.test.mjs";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  mergeRunnerShardReports,
  parseArguments,
  parseDarwinVmStatAvailableBytes,
  parseTsgoOutput,
  partitionFiles,
  resolveAdaptiveTypecheckLimits,
  resolveRuntimeExecutionBudget,
  resolveTsgoExecutable,
  resolveTsgoRuntimeBudget,
  runTsgoTypecheck,
  SUPPORTED_TYPECHECK_ENGINES,
  verifyInShards,
  verifyInShardsAsync,
  withTsgoHostLock,
} from "./typecheck-shards.mjs";
import { runGuardedTsgoCli } from "./run-tsgo-guarded.mjs";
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
      "--engine=tsc", "--project", context.project, "--report", reportPath, "--heap-mb", "1024"], { encoding: "utf8" });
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
    heapMb: 6144, maxBytes: 4 * 1024 * 1024, tier: "local-24g", totalMemoryGiB: 24,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 32 * GiB, isCi: false }), {
    heapMb: 8192, maxBytes: 8 * 1024 * 1024, tier: "local-32g", totalMemoryGiB: 32,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 64 * GiB, isCi: false }), {
    heapMb: 12288, maxBytes: 16 * 1024 * 1024, tier: "local-48g+", totalMemoryGiB: 64,
  });

  // 명시 --heap-mb 미지정 시 로컬 32GB는 안전 8192MB·8MiB, CI는 안전 8192MB·4MiB 유지
  const localDefault = parseArguments([], { totalMemoryBytes: 32 * GiB, isCi: false, env: {} });
  assert.equal(localDefault.heapMb, 8192);
  assert.equal(localDefault.maxBytes, 8 * 1024 * 1024);
  assert.equal(localDefault.tuningTier, "local-32g");

  const ciDefault = parseArguments([], { totalMemoryBytes: 16 * GiB, isCi: true, env: { CI: "1" } });
  assert.equal(ciDefault.heapMb, 8192);
  assert.equal(ciDefault.tuningTier, "ci-safe");

  // 명시 --heap-mb 1024 단독 지정은 그대로 존중하고, --auto-tune 지정 시 로컬만 확장·CI는 8192MB 상한
  const explicit = parseArguments(["--heap-mb", "1024"], { totalMemoryBytes: 32 * GiB, isCi: false, env: {} });
  assert.equal(explicit.heapMb, 1024);
  assert.equal(explicit.tuningTier, "explicit");

  const localAuto32g = parseArguments(["--heap-mb", "4096", "--max-source-bytes", "4194304", "--auto-tune"], {
    totalMemoryBytes: 32 * GiB, isCi: false, env: {},
  });
  assert.equal(localAuto32g.heapMb, 8192);
  assert.equal(localAuto32g.maxBytes, 8 * 1024 * 1024);

  const localAuto64g = parseArguments(["--heap-mb", "8192", "--max-source-bytes", "12582912", "--auto-tune"], {
    totalMemoryBytes: 64 * GiB, isCi: false, env: {},
  });
  assert.equal(localAuto64g.heapMb, 12288);
  assert.equal(localAuto64g.maxBytes, 16 * 1024 * 1024);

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
    const cold = spawnSync(process.execPath, [scriptPath, "--engine=tsc", "--project", context.project, "--report", reportPath, "--heap-mb", "1024"], {
      encoding: "utf8",
    });
    assert.equal(cold.status, 0, cold.stderr);
    const coldReport = JSON.parse(readFileSync(reportPath, "utf8"));
    assert.equal(coldReport.complete, true);
    assert.equal(coldReport.cacheReuse, undefined);

    const warm = spawnSync(process.execPath, [scriptPath, "--engine=tsc", "--project", context.project, "--report", reportPath, "--heap-mb", "1024"], {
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
  const args = ["--heap-mb", "4096", "--max-source-bytes", String(3 * MIB), "--auto-tune"];
  const parsed = parseArguments(args, runtime);
  assert.equal(parsed.heapMb, 6144);
  assert.equal(parsed.maxBytes, 4 * MIB);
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
    "eslint.config.mjs",
    "postcss.config.mjs",
    "apps/web/src/app/main.tsx",
    "apps/web/public/assets/3d/environments/refined-v6/manifest.json",
    "packages/contracts/src/index.ts",
    "crates/studio-engine-vello/pkg/studio_engine_vello.d.ts",
    "config/studio-production-toolchain.json",
    "scripts/verify-studio-menus.mts",
    "scripts/foo.mts",
    "scripts/studio-gpu-committed-parity-browser.ts",
    "scripts/studio-bg3d-webgpu-engine-browser.ts",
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
    "e2e/smoke.spec.ts",
    "e2e/helper.mts",
    "crates/toonstudio-core-api/Cargo.toml",
    "crates/toonstudio-core-api/package.json",
    "deploy/core-api/Dockerfile",
    "deploy/core-api/meta.json",
    "openwiki/manifest.json",
    "scripts/ci-core-gate.mjs",
    "scripts/typecheck-shards.mjs",
    "scripts/typecheck-shards.test.mjs",
    "scripts/helper.ts",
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
  assert.equal(clamped.unclampedHeapMb, 8192);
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

  // --auto-tune도 여유 메모리가 부족할 때는 8GiB/12GiB로 무리하게 올리지 않고 클램프한다
  const autoTight = parseArguments(["--heap-mb", "8192", "--auto-tune"], {
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 3.5 * GiB,
    isCi: false,
    env: {},
  });
  assert.equal(autoTight.memoryGuard?.clamped, true);
  assert.ok(autoTight.heapMb < 4096);

  // 가용 메모리가 12GiB인 64GiB 머신에서 --heap-mb 8192 --auto-tune은 8192에 묶이지 않고 안전 상한(~9.5GiB)까지 확장한다
  const autoModerate = parseArguments(["--heap-mb", "8192", "--auto-tune"], {
    totalMemoryBytes: 64 * GiB,
    freeMemoryBytes: 12 * GiB,
    isCi: false,
    env: {},
  });
  assert.equal(autoModerate.memoryGuard?.clamped, true);
  assert.ok(autoModerate.heapMb > 8192 && autoModerate.heapMb < 12288, `예상 범위(8193~12287): ${autoModerate.heapMb}`);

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

test("--runner-shard, --merge-runner-shards, --shard-count 인자 파싱과 상호 배타를 엄격 검증한다", () => {
  const spaceParsed = parseArguments(["--runner-shard", "1/4"]);
  assert.deepEqual(spaceParsed.runnerShard, { index: 1, count: 4 });
  const eqParsed = parseArguments(["--runner-shard=3/4"]);
  assert.deepEqual(eqParsed.runnerShard, { index: 3, count: 4 });

  for (const bad of ["0/4", "5/4", "1/1", "-1/4", "1.5/4", "abc/4", "1/2/3", "1/"]) {
    assert.throws(() => parseArguments(["--runner-shard", bad]), /--runner-shard/u, bad);
    assert.throws(() => parseArguments([`--runner-shard=${bad}`]), /--runner-shard/u, bad);
  }
  assert.throws(() => parseArguments(["--runner-shard"]), /지정/u);
  assert.throws(() => parseArguments(["--runner-shard="]), /지정/u);
  assert.throws(() => parseArguments(["--runner-shard", "1/4", "--changed-only"], { isCi: false, env: {} }), /--changed-only/u);
  assert.throws(() => parseArguments(["--runner-shard", "1/4", "--changed-only"], { isCi: true, env: { CI: "1" } }), /--changed-only/u);

  const mergeSpace = parseArguments(["--merge-runner-shards", "artifacts/shards", "--shard-count", "4"]);
  assert.ok(mergeSpace.mergeRunnerShards.endsWith("/artifacts/shards"));
  assert.equal(mergeSpace.shardCount, 4);
  const mergeEq = parseArguments(["--merge-runner-shards=artifacts/shards", "--shard-count=4"]);
  assert.equal(mergeEq.mergeRunnerShards, mergeSpace.mergeRunnerShards);
  assert.equal(mergeEq.shardCount, 4);

  for (const badCount of ["0", "1", "-2", "2.5", "NaN"]) {
    assert.throws(() => parseArguments(["--merge-runner-shards", "dir", "--shard-count", badCount]), /--shard-count/u, badCount);
    assert.throws(() => parseArguments(["--merge-runner-shards", "dir", `--shard-count=${badCount}`]), /--shard-count/u, badCount);
  }
  assert.throws(() => parseArguments(["--merge-runner-shards", "dir"]), /--shard-count/u);
  assert.throws(() => parseArguments(["--merge-runner-shards"]), /지정/u);
  assert.throws(() => parseArguments(["--merge-runner-shards="]), /지정/u);
  assert.throws(() => parseArguments(["--shard-count"]), /지정/u);
  assert.throws(() => parseArguments(["--shard-count="]), /지정/u);
  assert.throws(
    () => parseArguments(["--merge-runner-shards", "dir", "--shard-count", "4", "--runner-shard", "1/4"]),
    /--runner-shard/u,
  );
  assert.throws(
    () => parseArguments(["--merge-runner-shards", "dir", "--shard-count", "4", "--changed-only"], { isCi: false, env: {} }),
    /--changed-only/u,
  );
  assert.throws(
    () => parseArguments(["--merge-runner-shards", "dir", "--shard-count", "4", "--changed-only"], { isCi: true, env: { CI: "1" } }),
    /--changed-only/u,
  );
});

test("러너 간 선언 파일을 고르게 분배하고 활성 파일은 누락 없이 기존 순서를 유지한다", () => {
  const files = Array.from({ length: 960 }, (_, index) => ({
    path: `module-${index}.d.ts`, declaration: true, bytes: 10,
  }));
  const active = Array.from({ length: 24 }, (_, index) => ({ path: `app-${index}.ts`, bytes: 1000 }));
  const identity = { options: { skipLibCheck: true }, files: [...files, ...active] };
  const groups = partitionFiles(identity, 1000, 1);
  const shards = Array.from({ length: 12 }, (_, index) => sliceRunnerShardGroups(groups, { index: index + 1, count: 12 }, identity));
  const paths = shards.flat(2);
  assert.equal(paths.length, identity.files.length);
  assert.deepEqual(new Set(paths), new Set(identity.files.map((file) => file.path)));
  for (const groupsForRunner of shards) {
    assert.equal(groupsForRunner.length, 2);
    assert.ok(groupsForRunner.every((group) => group.length === 41 && group[0].endsWith(".ts") && !group[0].endsWith(".d.ts")));
  }
  const withoutSkip = { ...identity, options: { skipLibCheck: false } };
  assert.equal(sliceRunnerShardGroups(partitionFiles(withoutSkip, 1000, 1), { index: 1, count: 12 }, withoutSkip).length, 82);
});

test("runnerShard 라운드로빈 슬라이싱과 빈 할당(0그룹) 엣지 케이스 및 complete 캐시 재사용을 처리한다", async () => {
  const identity = {
    version: "5.8.0",
    jsDocParsingMode: 2,
    options: { skipLibCheck: true },
    files: ["a.ts", "b.ts", "c.ts", "d.ts"].map((path) => ({ path, bytes: 10 })),
  };
  const makeRunner = (calls) => (job) => {
    calls.push(job);
    if (job.phase === "inventory-preflight") {
      return { identity, fingerprint: "fp-rr", semanticAllowed: true, diagnostics: [], elapsedMs: 1, peakRssBytes: 1 };
    }
    if (job.phase === "verify-snapshot") {
      return { matched: true, identity, fingerprint: "fp-rr", elapsedMs: 1, peakRssBytes: 1 };
    }
    return { checked: job.files, fingerprint: "fp-rr", diagnostics: [], elapsedMs: 1, peakRssBytes: 1 };
  };

  // 4개 그룹을 3개 샤드로 라운드로빈 분할: 1번=[a,d], 2번=[b], 3번=[c]
  const shardCalls = [[], [], []];
  const reports = await Promise.all([1, 2, 3].map((index) => verifyInShardsAsync(
    {
      project: "/repo/tsconfig.json",
      heapMb: 2048,
      maxBytes: 10,
      fastPhases: true,
      runnerShard: { index, count: 3 },
    },
    makeRunner(shardCalls[index - 1]),
  )));
  assert.deepEqual(reports[0].workers.map((w) => w.files), [["a.ts"], ["d.ts"]]);
  assert.deepEqual(reports[1].workers.map((w) => w.files), [["b.ts"]]);
  assert.deepEqual(reports[2].workers.map((w) => w.files), [["c.ts"]]);
  for (let idx = 0; idx < 3; idx += 1) {
    const report = reports[idx];
    assert.equal(report.scope, "runner-shard");
    assert.equal(report.complete, false);
    assert.equal(report.runnerShard.index, idx + 1);
    assert.equal(report.runnerShard.count, 3);
    assert.equal(report.runnerShard.totalGroups, 4);
    assert.equal(report.phases.semantic.checkedFiles, report.runnerShard.assignedFileCount);
    assert.equal(report.phases.semantic.expectedFiles, report.runnerShard.assignedFileCount);
    assert.equal(report.phases.finalSnapshot.fastVerified, true);
  }

  // 할당 그룹이 0개인 극단 케이스(전체 1그룹, 3/3 샤드)도 verify-snapshot 후 안전 완료
  const emptyCalls = [];
  const emptyReport = verifyInShards(
    {
      project: "/repo/tsconfig.json",
      heapMb: 2048,
      maxBytes: 1000,
      fastPhases: true,
      runnerShard: { index: 3, count: 3 },
    },
    makeRunner(emptyCalls),
  );
  assert.deepEqual(emptyCalls.map((c) => c.phase), ["inventory-preflight", "verify-snapshot"]);
  assert.equal(emptyReport.scope, "runner-shard");
  assert.equal(emptyReport.complete, false);
  assert.deepEqual(emptyReport.runnerShard, { index: 3, count: 3, totalGroups: 1, assignedFileCount: 0 });
  assert.deepEqual(emptyReport.phases.semantic, { checkedFiles: 0, expectedFiles: 0 });
  assert.deepEqual(emptyReport.workers, []);
});

test("분산 러너 CLI 실행·하위 디렉터리 병합·extractReusableCheckpoint 재사용·진단 실패 및 reusedComplete를 검증한다", () => {
  const context = fixture({
    "entry.ts": 'import { a } from "./a"; import { b } from "./b"; import { c } from "./c"; export const total = a + b + c;',
    "a.ts": "export const a = 1;",
    "b.ts": "export const b = 2;",
    "c.ts": "export const c = 3;",
  }, { skipLibCheck: true });
  try {
    const scriptPath = fileURLToPath(new URL("./typecheck-shards.mjs", import.meta.url));
    const shardsDir = join(context.root, "downloaded-shards");
    const runShardCli = (index, count, extra = []) => {
      const outPath = join(shardsDir, `core-typecheck-shard-${index}-100-1`, `typecheck-shard-${index}.json`);
      return {
        outPath,
        res: spawnSync(
          process.execPath,
          [
            scriptPath,
            "--project", context.project,
            "--report", outPath,
            "--heap-mb", "1024",
            "--max-source-bytes", "30",
            "--runner-shard", `${index}/${count}`,
            ...extra,
          ],
          { encoding: "utf8", env: { ...process.env, CI: "", GITHUB_ACTIONS: "" } },
        ),
      };
    };

    // 1) 3개 러너 샤드 실행 및 하위 디렉터리에서 병합
    for (const index of [1, 2, 3]) {
      const { outPath, res } = runShardCli(index, 3);
      assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
      const shardReport = JSON.parse(readFileSync(outPath, "utf8"));
      assert.equal(shardReport.scope, "runner-shard");
      assert.equal(shardReport.complete, false);
      assert.equal(shardReport.runnerShard.index, index);
      assert.equal(shardReport.runnerShard.count, 3);
    }

    const mergedPath = join(context.root, "merged-report.json");
    const mergeShards = (dir, count, report) => spawnSync(process.execPath, [
      scriptPath, "--project", context.project, "--merge-runner-shards", dir,
      "--shard-count", String(count), "--report", report,
    ], { encoding: "utf8" });
    const mergeCli = mergeShards(shardsDir, 3, mergedPath);
    assert.equal(mergeCli.status, 0, `${mergeCli.stdout}\n${mergeCli.stderr}`);
    const mergedReport = JSON.parse(readFileSync(mergedPath, "utf8"));
    assert.equal(mergedReport.scope, "full");
    assert.equal(mergedReport.complete, true);
    assert.deepEqual(mergedReport.diagnostics, []);
    assert.equal(mergedReport.phases.semantic.checkedFiles, mergedReport.identity.files.length);
    assert.equal(mergedReport.phases.semantic.expectedFiles, mergedReport.identity.files.length);
    assert.equal(
      extractReusableCheckpoint(mergedReport, {
        project: context.project,
        identity: mergedReport.identity,
        fingerprint: mergedReport.fingerprint,
      }).mode,
      "complete",
    );

    // Legacy TSC shard checkpoints remain a standalone diagnostic contract.
    const standalone = { TOONSTUDIO_TYPECHECK_ENGINE: "tsc" };
    const webArgs = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts["typecheck:web"].split(/\s+/u).slice(2);
    assert.equal(parseArguments(webArgs, standalone).engine, "tsc");
    const resumed = spawnSync(process.execPath, [scriptPath, ...webArgs, "--project", context.project, "--report", mergedPath], {
      encoding: "utf8", env: { ...process.env, CI: "true", ...standalone },
    });
    assert.equal(resumed.status, 0, `${resumed.stdout}\n${resumed.stderr}`);
    assert.equal(JSON.parse(readFileSync(mergedPath, "utf8")).cacheReuse?.mode, "complete");

    // 2) complete 캐시 HIT 상태에서 runnerShard 실행 시 reusedComplete: true 기록 및 즉시 종료
    const cachedDir = join(context.root, "cached-shards");
    for (const index of [1, 2]) {
      const shardDir = join(cachedDir, `core-typecheck-shard-${index}-101-1`);
      mkdirSync(shardDir, { recursive: true });
      writeFileSync(join(shardDir, "report.json"), readFileSync(mergedPath, "utf8"));
      const shardOut = join(shardDir, `typecheck-shard-${index}.json`);
      const hitRun = spawnSync(
        process.execPath,
        [
          scriptPath,
          "--project", context.project,
          "--report", shardOut,
          "--heap-mb", "1024",
          "--runner-shard", `${index}/2`,
        ],
        { encoding: "utf8", env: { ...process.env, CI: "", GITHUB_ACTIONS: "" } },
      );
      assert.equal(hitRun.status, 0, `${hitRun.stdout}\n${hitRun.stderr}`);
      assert.match(hitRun.stdout, /완료 체크포인트 재사용/u);
      const hitReport = JSON.parse(readFileSync(shardOut, "utf8"));
      assert.equal(hitReport.reusedComplete, true);
      assert.equal(hitReport.complete, true);
    }

    const reusedMergedPath = join(context.root, "reused-merged.json");
    const reusedMergeCli = mergeShards(cachedDir, 2, reusedMergedPath);
    assert.equal(reusedMergeCli.status, 0, `${reusedMergeCli.stdout}\n${reusedMergeCli.stderr}`);
    const reusedMerged = JSON.parse(readFileSync(reusedMergedPath, "utf8"));
    assert.equal(reusedMerged.reusedComplete, undefined);
    assert.equal(reusedMerged.scope, "full");
    assert.equal(reusedMerged.complete, true);
    assert.equal(
      extractReusableCheckpoint(reusedMerged, {
        project: context.project,
        identity: reusedMerged.identity,
        fingerprint: reusedMerged.fingerprint,
      }).mode,
      "complete",
    );

    // 3) 진단 오류가 포함된 샤드는 exit 1, 병합 후에도 exit 1 및 complete: false 기록
    writeFileSync(join(context.root, "b.ts"), 'export const b: number = "broken";');
    const errShardsDir = join(context.root, "err-shards");
    const statuses = [];
    for (const index of [1, 2]) {
      const shardOut = join(errShardsDir, `typecheck-shard-${index}.json`);
      const res = spawnSync(
        process.execPath,
        [
          scriptPath,
          "--project", context.project,
          "--report", shardOut,
          "--heap-mb", "1024",
          "--max-source-bytes", "30",
          "--runner-shard", `${index}/2`,
        ],
        { encoding: "utf8", env: { ...process.env, CI: "", GITHUB_ACTIONS: "" } },
      );
      statuses.push(res.status);
    }
    assert.ok(statuses.includes(1), `진단 오류 샤드가 exit 1을 반환해야 합니다: ${JSON.stringify(statuses)}`);
    const errMergedPath = join(context.root, "err-merged.json");
    const errMergeCli = mergeShards(errShardsDir, 2, errMergedPath);
    assert.equal(errMergeCli.status, 1, `${errMergeCli.stdout}\n${errMergeCli.stderr}`);
    const errMerged = JSON.parse(readFileSync(errMergedPath, "utf8"));
    assert.equal(errMerged.scope, "full");
    assert.equal(errMerged.complete, false);
    assert.ok(errMerged.diagnostics.some((item) => item.code === 2322));
  } finally {
    context.dispose();
  }
});

test("mergeRunnerShardReports는 누락·중복·불일치·변조·preflight 실패를 fail-closed로 거부한다", () => {
  const root = mkdtempSync(join(tmpdir(), "toonstudio-merge-fail-closed-"));
  const baseIdentity = {
    version: "5.8.0",
    jsDocParsingMode: 2,
    options: { skipLibCheck: true },
    files: [
      { path: "/repo/a.ts", bytes: 10 },
      { path: "/repo/b.ts", bytes: 10 },
    ],
  };
  const makeShard = (index, files, diagnostics = []) => ({
    schemaVersion: 1,
    scope: "runner-shard",
    complete: false,
    project: "/repo/tsconfig.json",
    typescriptVersion: "5.8.0",
    fingerprint: "fp-1",
    identity: structuredClone(baseIdentity),
    runnerShard: { index, count: 2, totalGroups: 2, assignedFileCount: files.length },
    phases: {
      preflight: { fingerprint: "fp-1", semanticAllowed: true, diagnostics: [] },
      semantic: { checkedFiles: files.length, expectedFiles: files.length },
      finalSnapshot: { fingerprint: "fp-1", fastVerified: true },
    },
    workers: [
      { files, checked: files.length, fingerprint: "fp-1", diagnostics, elapsedMs: 1, peakRssBytes: 1 },
    ],
    diagnostics,
  });

  const writeScenario = (name, filesMap) => {
    const dir = join(root, name);
    mkdirSync(dir, { recursive: true });
    for (const [relPath, content] of Object.entries(filesMap)) {
      const fullPath = join(dir, relPath);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, typeof content === "string" ? content : JSON.stringify(content, null, 2));
    }
    return dir;
  };

  try {
    // 0) 정상 기준선 확인 (CI 아티팩트 하위 디렉터리 형식)
    const okDir = writeScenario("ok", {
      "core-typecheck-shard-1-100-1/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-100-1/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    const okMerged = mergeRunnerShardReports({
      dir: okDir,
      shardCount: 2,
      reportPath: join(root, "ok-out.json"),
      project: "/repo/tsconfig.json",
    });
    assert.equal(okMerged.complete, true);
    assert.equal(
      extractReusableCheckpoint(okMerged, {
        project: "/repo/tsconfig.json",
        identity: baseIdentity,
        fingerprint: "fp-1",
      }).mode,
      "complete",
    );

    // 1) 누락 샤드 거부
    const missingDir = writeScenario("missing", {
      "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: missingDir, shardCount: 2 }), /불완전|누락/u);

    // 2) 동일 runId·동일 attempt 중복 샤드 인덱스 거부 및 비정상 하위 디렉터리명 거부
    const dupIdxDir = writeScenario("dup-idx", {
      "core-typecheck-shard-1-777-1/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-01-777-1/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-1/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: dupIdxDir, shardCount: 2 }), /중복/u);

    const invalidSubdirName = writeScenario("invalid-subdir-name", {
      "s1/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "s2/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: invalidSubdirName, shardCount: 2 }), /아티팩트 디렉터리/u);

    // 3) 범위 밖 샤드 인덱스 거부
    const extraDir = writeScenario("extra", {
      "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
      "typecheck-shard-3.json": makeShard(3, []),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: extraDir, shardCount: 2 }), /범위/u);

    // 4) 파일 coverage 중복 거부
    const dupFileDir = writeScenario("dup-file", {
      "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "typecheck-shard-2.json": makeShard(2, ["/repo/a.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: dupFileDir, shardCount: 2 }), /중복|알 수 없는/u);

    // 5) 파일 coverage 누락 거부
    const missingFileShard2 = makeShard(2, []);
    const missingFileDir = writeScenario("missing-file", {
      "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "typecheck-shard-2.json": { ...missingFileShard2, workers: [] },
    });
    assert.throws(() => mergeRunnerShardReports({ dir: missingFileDir, shardCount: 2 }), /끝나지/u);

    // 6) fingerprint 불일치 거부
    const fpMismatch2 = makeShard(2, ["/repo/b.ts"]);
    fpMismatch2.fingerprint = "fp-other";
    const fpMismatchDir = writeScenario("fp-mismatch", {
      "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "typecheck-shard-2.json": fpMismatch2,
    });
    assert.throws(() => mergeRunnerShardReports({ dir: fpMismatchDir, shardCount: 2 }), /fingerprint/u);

    // 7) identity.files / typescriptVersion / jsdocMode 불일치 거부
    const badIdFiles = makeShard(2, ["/repo/b.ts"]);
    badIdFiles.identity.files = [{ path: "/repo/a.ts", bytes: 10 }, { path: "/repo/c.ts", bytes: 10 }];
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("bad-files", { "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]), "typecheck-shard-2.json": badIdFiles }),
      shardCount: 2,
    }), /identity\.files/u);

    const badTsVer = makeShard(2, ["/repo/b.ts"]);
    badTsVer.typescriptVersion = "5.7.0";
    badTsVer.identity.version = "5.7.0";
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("bad-ts", { "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]), "typecheck-shard-2.json": badTsVer }),
      shardCount: 2,
    }), /TypeScript 버전/u);

    const badJsdoc = makeShard(2, ["/repo/b.ts"]);
    badJsdoc.identity.jsDocParsingMode = 0;
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("bad-jsdoc", { "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]), "typecheck-shard-2.json": badJsdoc }),
      shardCount: 2,
    }), /JSDoc/u);

    // 8) preflight 불허·진단 오류 거부
    const blockedPreflight = makeShard(2, ["/repo/b.ts"]);
    blockedPreflight.phases.preflight.semanticAllowed = false;
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("blocked-preflight", { "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]), "typecheck-shard-2.json": blockedPreflight }),
      shardCount: 2,
    }), /preflight/u);

    const preflightDiag = makeShard(2, ["/repo/b.ts"]);
    preflightDiag.phases.preflight.diagnostics = [{ code: 1005, category: 1, message: "syntax" }];
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("preflight-diag", { "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]), "typecheck-shard-2.json": preflightDiag }),
      shardCount: 2,
    }), /preflight/u);

    // 9) finalSnapshot fingerprint / fastVerified 불일치 거부
    const badSnapshot = makeShard(2, ["/repo/b.ts"]);
    badSnapshot.phases.finalSnapshot.fastVerified = undefined;
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("bad-snapshot", { "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]), "typecheck-shard-2.json": badSnapshot }),
      shardCount: 2,
    }), /finalSnapshot/u);

    // 10) 진단 변조 거부
    const tamperedDiag = makeShard(2, ["/repo/b.ts"], [{ code: 2322, category: 1, message: "err", file: "/repo/b.ts" }]);
    tamperedDiag.diagnostics = [];
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("tampered-diag", { "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]), "typecheck-shard-2.json": tamperedDiag }),
      shardCount: 2,
    }), /diagnostics/u);

    // 11) scope / complete / failure / mixed reusedComplete 거부
    const wrongComplete = makeShard(2, ["/repo/b.ts"]);
    wrongComplete.complete = true;
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("wrong-complete", { "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]), "typecheck-shard-2.json": wrongComplete }),
      shardCount: 2,
    }), /runner-shard/u);

    const mixedShard1 = { ...okMerged, reusedComplete: true };
    assert.throws(() => mergeRunnerShardReports({
      dir: writeScenario("mixed-reused", { "typecheck-shard-1.json": mixedShard1, "typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]) }),
      shardCount: 2,
    }), /reusedComplete/u);

    // 12) 단일 runId 내에서만 다중 시도(-<attempt>) 최대값을 선택하고, 서로 다른 runId·디렉터리 불일치·중첩 경로·평면 혼합·중복을 거부한다
    const staleShard1 = makeShard(1, ["/repo/a.ts"]);
    staleShard1.fingerprint = "fp-stale-attempt";
    const multiAttemptDir = writeScenario("multi-attempt", {
      "core-typecheck-shard-1-777-1/typecheck-shard-1.json": staleShard1,
      "core-typecheck-shard-1-777-2/typecheck-shard-1.json": staleShard1,
      "core-typecheck-shard-1-777-10/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-1/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    const multiMerged = mergeRunnerShardReports({
      dir: multiAttemptDir,
      shardCount: 2,
      reportPath: join(root, "multi-attempt-out.json"),
      project: "/repo/tsconfig.json",
    });
    assert.equal(multiMerged.complete, true);
    assert.equal(multiMerged.phases.semantic.checkedFiles, 2);

    // 서로 다른 runId의 동일/다른 시도 번호 혼합 거부
    const mixedRunSameAttempt = writeScenario("mixed-run-same-attempt", {
      "core-typecheck-shard-1-777-2/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-1-888-2/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-2/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: mixedRunSameAttempt, shardCount: 2 }), /runId/u);

    const mixedRunDiffAttemptSameShard = writeScenario("mixed-run-diff-attempt-same-shard", {
      "core-typecheck-shard-1-777-1/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-1-888-2/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-1/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: mixedRunDiffAttemptSameShard, shardCount: 2 }), /runId/u);

    const mixedRunAcrossShards = writeScenario("mixed-run-across-shards", {
      "core-typecheck-shard-1-888-1/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-2/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: mixedRunAcrossShards, shardCount: 2 }), /runId/u);

    // 동일 runId, 동일 (index, attempt) 중복 거부
    const sameRunDupAttempt = writeScenario("same-run-dup-attempt", {
      "core-typecheck-shard-1-777-2/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-1-777-02/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-2/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: sameRunDupAttempt, shardCount: 2 }), /중복/u);

    // 디렉터리 샤드 번호와 파일 인덱스 불일치 거부
    const dirIndexMismatch = writeScenario("dir-index-mismatch", {
      "core-typecheck-shard-2-777-1/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-1/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: dirIndexMismatch, shardCount: 2 }), /샤드 번호/u);

    // 중첩 하위 디렉터리·시도 0·평면 파일과 아티팩트 디렉터리 혼합 거부
    const nestedSubdir = writeScenario("nested-subdir", {
      "core-typecheck-shard-1-777-2/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-1-777-2/nested/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-2/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: nestedSubdir, shardCount: 2 }), /아티팩트 하위 디렉터리/u);

    const zeroAttemptDir = writeScenario("zero-attempt", {
      "core-typecheck-shard-1-777-0/typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-1/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: zeroAttemptDir, shardCount: 2 }), /시도 번호/u);

    const mixedFlatAndDir = writeScenario("mixed-flat-and-dir", {
      "typecheck-shard-1.json": makeShard(1, ["/repo/a.ts"]),
      "core-typecheck-shard-2-777-1/typecheck-shard-2.json": makeShard(2, ["/repo/b.ts"]),
    });
    assert.throws(() => mergeRunnerShardReports({ dir: mixedFlatAndDir, shardCount: 2 }), /평면 샤드 리포트/u);

    // 동일 runId 부분 재실행(shard 1..11 attempt 1 + shard 12 attempt 1·2) 정상 병합 확인
    const identity12 = {
      ...baseIdentity,
      files: Array.from({ length: 12 }, (_, idx) => ({ path: `/repo/f${idx + 1}.ts`, bytes: 10 })),
    };
    const makeShard12 = (index, fingerprint = "fp-12") => ({
      schemaVersion: 1,
      scope: "runner-shard",
      complete: false,
      project: "/repo/tsconfig.json",
      typescriptVersion: "5.8.0",
      fingerprint,
      identity: structuredClone(identity12),
      runnerShard: { index, count: 12, totalGroups: 12, assignedFileCount: 1 },
      phases: {
        preflight: { fingerprint, semanticAllowed: true, diagnostics: [] },
        semantic: { checkedFiles: 1, expectedFiles: 1 },
        finalSnapshot: { fingerprint, fastVerified: true },
      },
      workers: [
        { files: [`/repo/f${index}.ts`], checked: 1, fingerprint, diagnostics: [], elapsedMs: 1, peakRssBytes: 1 },
      ],
      diagnostics: [],
    });
    const partialRerunEntries = {};
    for (let shard = 1; shard <= 11; shard += 1) {
      partialRerunEntries[`core-typecheck-shard-${shard}-9001-1/typecheck-shard-${shard}.json`] = makeShard12(shard);
    }
    partialRerunEntries["core-typecheck-shard-12-9001-1/typecheck-shard-12.json"] = makeShard12(12, "fp-stale-attempt");
    partialRerunEntries["core-typecheck-shard-12-9001-2/typecheck-shard-12.json"] = makeShard12(12);
    const partialRerunDir = writeScenario("partial-rerun-12", partialRerunEntries);
    const partialRerunMerged = mergeRunnerShardReports({
      dir: partialRerunDir,
      shardCount: 12,
      reportPath: join(root, "partial-rerun-12-out.json"),
      project: "/repo/tsconfig.json",
    });
    assert.equal(partialRerunMerged.complete, true);
    assert.equal(partialRerunMerged.phases.semantic.checkedFiles, 12);
    assert.equal(partialRerunMerged.workers.length, 12);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("--max-active-files와 TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES는 1 이상 정수만 허용하며 호스트 freemem에 의해 변하지 않는다", () => {
  assert.equal(parseArguments([], {}).maxActiveFiles, Infinity);
  assert.equal(parseArguments(["--max-active-files", "45"], {}).maxActiveFiles, 45);
  assert.equal(parseArguments(["--max-active-files=60"], {}).maxActiveFiles, 60);
  assert.equal(
    parseArguments(["--max-active-files", "60"], { TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES: "30" }).maxActiveFiles,
    30,
  );
  for (const bad of ["", "0", "-1", "2.5", "NaN", "Infinity", "9007199254740992"]) {
    assert.throws(() => parseArguments(["--max-active-files", bad], {}), /--max-active-files/u);
    assert.throws(() => parseArguments([`--max-active-files=${bad}`], {}), /--max-active-files/u);
    assert.throws(
      () => parseArguments([], { TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES: bad }),
      /TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES/u,
    );
  }
  assert.throws(() => parseArguments(["--max-active-files"], {}), /지정/u);

  const shardA = resolveRuntimeExecutionBudget(
    parseArguments(["--max-active-files", "40", "--runner-shard", "1/12"], {
      env: { CI: "1" }, isCi: true, totalMemoryBytes: 16 * GIB, freeMemoryBytes: 14 * GIB,
    }),
    { env: { CI: "1" }, isCi: true, totalMemoryBytes: 16 * GIB, freeMemoryBytes: 3 * GIB },
  );
  const shardB = resolveRuntimeExecutionBudget(
    parseArguments(["--max-active-files", "40", "--runner-shard", "2/12"], {
      env: { CI: "1" }, isCi: true, totalMemoryBytes: 16 * GIB, freeMemoryBytes: 14 * GIB,
    }),
    { env: { CI: "1" }, isCi: true, totalMemoryBytes: 16 * GIB, freeMemoryBytes: 14 * GIB },
  );
  assert.equal(shardA.maxActiveFiles, 40);
  assert.equal(shardB.maxActiveFiles, 40);
});

test("--engine 및 TOONSTUDIO_TYPECHECK_ENGINE 인자 검증과 tsgo fail-closed 실행을 검증한다", () => {
  assert.deepEqual(SUPPORTED_TYPECHECK_ENGINES, ["tsc", "tsgo"]);
  const installed = { isTsgoExecutable: () => true };
  assert.equal(parseArguments([], installed).engine, "tsgo");
  assert.equal(parseArguments([], { isTsgoExecutable: () => false }).engine, "tsgo");
  assert.equal(parseArguments(["--runner-shard", "1/2"], installed).engine, "tsc");
  assert.equal(parseArguments(["--engine=tsc"], installed).engine, "tsc");
  assert.equal(parseArguments(["--changed-only"], { isTsgoExecutable: () => true }).engine, "tsgo");
  assert.equal(parseArguments(["--changed-only"], { isTsgoExecutable: () => false }).engine, "tsgo");
  assert.equal(
    parseArguments(["--changed-only"], { TOONSTUDIO_TYPECHECK_ENGINE: "tsc", isTsgoExecutable: () => true }).engine,
    "tsc",
  );
  assert.equal(
    parseArguments(["--changed-only", "--engine=tsc"], { isTsgoExecutable: () => true }).engine,
    "tsc",
  );
  assert.equal(parseArguments(["--changed-only", "--list"], { isTsgoExecutable: () => true }).engine, "tsc");
  assert.equal(parseArguments(["--engine=tsgo"], {}).engine, "tsgo");
  assert.equal(parseArguments(["--engine", "tsgo"], {}).engine, "tsgo");
  assert.equal(parseArguments(["--engine=tsc"], { TOONSTUDIO_TYPECHECK_ENGINE: "tsgo" }).engine, "tsc");
  assert.equal(parseArguments([], { TOONSTUDIO_TYPECHECK_ENGINE: "tsgo" }).engine, "tsgo");
  assert.equal(
    parseArguments([], { env: { TOONSTUDIO_TYPECHECK_ENGINE: "tsgo" }, isCi: false, totalMemoryBytes: 16 * GIB }).engine,
    "tsgo",
  );

  for (const bad of ["swc", "babel", "TSGO", ""]) {
    assert.throws(() => parseArguments([`--engine=${bad}`], {}), /--engine/u);
    assert.throws(() => parseArguments(["--engine", bad], {}), /--engine/u);
    assert.throws(
      () => parseArguments([], { TOONSTUDIO_TYPECHECK_ENGINE: bad }),
      /TOONSTUDIO_TYPECHECK_ENGINE/u,
    );
  }
  assert.throws(() => parseArguments(["--engine"], {}), /--engine/u);
  assert.throws(() => parseArguments(["--engine", "--list"], {}), /--engine/u);
  assert.throws(
    () => parseArguments(["--engine=tsc"], { TOONSTUDIO_TYPECHECK_ENGINE: "invalid" }),
    /TOONSTUDIO_TYPECHECK_ENGINE/u,
  );
  assert.throws(() => parseArguments(["--engine=bad", "--engine=tsc"], {}), /--engine/u);

  const root = mkdtempSync(join(tmpdir(), "toonstudio-tsgo-engine-"));
  try {
    const missingLocal = join(root, "no-such-bin", "tsgo");
    const binDir = join(root, "bin");
    mkdirSync(binDir, { recursive: true });
    assert.equal(resolveTsgoExecutable({ env: { PATH: binDir }, localBin: missingLocal }), null);

    const tsgoBin = join(binDir, "tsgo");
    writeFileSync(
      tsgoBin,
      [
        "#!/usr/bin/env node",
        'const fs = require("node:fs");',
        'const path = require("node:path");',
        'const args = process.argv.slice(2);',
        'const idx = args.indexOf("--project");',
        'const cfg = JSON.parse(fs.readFileSync(args[idx + 1], "utf8"));',
        'const entry = path.join(path.dirname(args[idx + 1]), cfg.files[0]);',
        'const src = fs.readFileSync(entry, "utf8");',
        'if (src.includes("BROKEN")) {',
        '  process.stdout.write(`${entry}(1,7): error TS2322: Type \'string\' is not assignable to type \'number\'.\\n`);',
        '  process.exit(2);',
        '}',
        'process.exit(0);',
      ].join("\n"),
    );
    if (process.platform !== "win32") {
      chmodSync(tsgoBin, 0o644);
      assert.equal(resolveTsgoExecutable({ env: { PATH: binDir }, localBin: missingLocal }), null);
      chmodSync(tsgoBin, 0o755);
    }
    assert.equal(resolveTsgoExecutable({ env: { PATH: binDir }, localBin: missingLocal }), tsgoBin);

    const parsedDiag = parseTsgoOutput(
      "entry.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.\n  Detail line.\nerror TS6046: Invalid option.\n",
      root,
    );
    assert.equal(parsedDiag.length, 2);
    assert.deepEqual(parsedDiag[0], {
      code: 2322,
      category: 1,
      message: "Type 'string' is not assignable to type 'number'.\nDetail line.",
      file: join(root, "entry.ts"),
      line: 3,
      column: 5,
    });
    assert.deepEqual(parsedDiag[1], {
      code: 6046,
      category: 1,
      message: "Invalid option.",
    });

    assert.throws(
      () => runTsgoTypecheck({ project: join(root, "tsconfig.json") }, { executable: null }),
      /tsgo 실행 파일/u,
    );
    assert.throws(
      () => runTsgoTypecheck(
        { project: join(root, "tsconfig.json") },
        { executable: tsgoBin, spawnSyncFn: () => ({ status: 1, signal: null, stdout: "", stderr: "boom" }) },
      ),
      /비정상 종료/u,
    );
    assert.throws(
      () => runTsgoTypecheck(
        { project: join(root, "tsconfig.json") },
        { executable: tsgoBin, spawnSyncFn: () => ({ status: null, signal: "SIGKILL", stdout: "", stderr: "" }) },
      ),
      /SIGKILL/u,
    );

    const context = fixture({ "entry.ts": "export const ok: number = 1;" }, { skipLibCheck: true });
    try {
      const scriptPath = fileURLToPath(new URL("./typecheck-shards.mjs", import.meta.url));
      const missingReport = join(context.root, "tsgo-missing.json");
      const missingRes = spawnSync(
        process.execPath,
        [scriptPath, "--engine=tsgo", "--project", context.project, "--report", missingReport],
        { encoding: "utf8", env: { ...process.env, TOONSTUDIO_TSGO_BIN: "", PATH: join(root, "empty-path") } },
      );
      assert.equal(missingRes.status, 2, `${missingRes.stdout}\n${missingRes.stderr}`);
      assert.match(missingRes.stderr, /tsgo 실행 파일/u);
      assert.equal(JSON.parse(readFileSync(missingReport, "utf8")).complete, false);

      const shardConflict = spawnSync(
        process.execPath,
        [scriptPath, "--engine=tsgo", "--runner-shard", "1/2", "--project", context.project, "--report", missingReport],
        { encoding: "utf8", env: { ...process.env, TOONSTUDIO_TSGO_BIN: "", PATH: binDir } },
      );
      assert.equal(shardConflict.status, 2);

      const okReportPath = join(context.root, "tsgo-ok.json");
      const testLockDir = join(context.root, "tsgo-test.lock");
      const okRes = spawnSync(
        process.execPath,
        [scriptPath, "--engine=tsgo", "--project", context.project, "--report", okReportPath],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            TOONSTUDIO_TSGO_BIN: "",
            TOONSTUDIO_TSGO_LOCK_DIR: testLockDir,
            PATH: `${binDir}:${process.env.PATH ?? ""}`,
          },
        },
      );
      assert.equal(okRes.status, 0, `${okRes.stdout}\n${okRes.stderr}`);
      const okReport = JSON.parse(readFileSync(okReportPath, "utf8"));
      assert.equal(okReport.engine, "tsgo");
      assert.equal(okReport.complete, true);
      assert.deepEqual(okReport.diagnostics, []);
      assert.equal(typeof okReport.budget?.gomemlimit, "string");

      writeFileSync(join(context.root, "entry.ts"), 'export const BROKEN: number = "oops";');
      const errReportPath = join(context.root, "tsgo-err.json");
      const errRes = spawnSync(
        process.execPath,
        [scriptPath, "--project", context.project, "--report", errReportPath],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            TOONSTUDIO_TYPECHECK_ENGINE: "tsgo",
            TOONSTUDIO_TSGO_BIN: "",
            TOONSTUDIO_TSGO_LOCK_DIR: testLockDir,
            PATH: `${binDir}:${process.env.PATH ?? ""}`,
          },
        },
      );
      assert.equal(errRes.status, 1, `${errRes.stdout}\n${errRes.stderr}`);
      const errReport = JSON.parse(readFileSync(errReportPath, "utf8"));
      assert.equal(errReport.engine, "tsgo");
      assert.equal(errReport.complete, false);
      assert.equal(errReport.diagnostics.length, 1);
      assert.equal(errReport.diagnostics[0].code, 2322);
    } finally {
      context.dispose();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("16GiB CI의 tsgo는 상속한 Go 설정과 무관하게 단일 체커와 가용 메모리 상한을 적용한다", () => {
  const runner = { isCi: true, totalMemoryBytes: 16 * GIB, availableMemoryBytes: 14.3 * GIB, env: {} };
  const budget = resolveTsgoRuntimeBudget(runner);
  assert.equal(budget.gomemlimit, "3072MiB");
  assert.equal(budget.checkers, 1);
  assert.equal(budget.singleThreaded, true);
  assert.equal(resolveTsgoRuntimeBudget({ ...runner, availableMemoryBytes: 2 * GIB }).gomemlimit, "921MiB");
  assert.equal(resolveTsgoRuntimeBudget({ ...runner, totalMemoryBytes: 18 * GIB }).singleThreaded, true);
  assert.equal(resolveTsgoRuntimeBudget({ ...runner, totalMemoryBytes: 32 * GIB }).checkers, 2);

  const env = { CI: "true", GOMEMLIMIT: "6144MiB", GOGC: "75", GOMAXPROCS: "4", TOONSTUDIO_TSGO_CHECKERS: "2" };
  const inherited = resolveTsgoRuntimeBudget({ ...runner, env });
  assert.deepEqual(inherited, budget);
  runTsgoTypecheck({ project: "/tmp/example/tsconfig.json" }, {
    executable: "/tmp/fake-tsgo", env, budget: inherited,
    spawnSyncFn: (_exe, args, opts) => {
      assert.ok(args.includes("--singleThreaded") && !args.includes("--checkers"));
      assert.deepEqual(opts.env, { ...env, GOMEMLIMIT: "3072MiB", GOGC: "50", GOMAXPROCS: "2" });
      return { status: 0 };
    },
  });
});

test("32GiB 로컬 tsgo의 상속 Go 환경을 안전한 예산으로 제한하고 더 작은 값은 유지한다", () => {
  const inherited = { GOMEMLIMIT: "8GiB", GOGC: "75", GOMAXPROCS: "4" };
  const local = { env: inherited, isCi: false, totalMemoryBytes: 32 * GIB, availableMemoryBytes: 12 * GIB, cpuCount: 12 };
  const budget = resolveTsgoRuntimeBudget(local);
  assert.equal(budget.gomemlimit, "4608MiB");
  assert.equal(budget.gogc, "50");
  assert.equal(budget.gomaxprocs, "2");
  assert.equal(budget.singleThreaded, true);
  assert.equal(resolveTsgoRuntimeBudget({ ...local, scope: "changed-only" }).gomemlimit, "2048MiB");
  assert.equal(resolveTsgoRuntimeBudget({ ...local, availableMemoryBytes: 3 * GIB }).gomemlimit, "1382MiB");

  for (const value of ["2GiB", "2048MiB", "2097152KiB", "2147483648B", "2147483648"]) {
    const lower = resolveTsgoRuntimeBudget({ ...local, env: { GOMEMLIMIT: value, GOGC: "25", GOMAXPROCS: "1" } });
    assert.equal(lower.gomemlimit, value);
    assert.equal(lower.gogc, "25");
    assert.equal(lower.gomaxprocs, "1");
  }
  for (const value of ["8GB", "8.5GiB", "off", "1TiB", "999999999999999999999999TiB"]) {
    const invalid = resolveTsgoRuntimeBudget({ ...local, env: { GOMEMLIMIT: value, GOGC: "off", GOMAXPROCS: "0" } });
    assert.equal(invalid.gomemlimit, "4608MiB");
    assert.equal(invalid.gogc, "50");
    assert.equal(invalid.gomaxprocs, "2");
  }

  const optedIn = resolveTsgoRuntimeBudget({ ...local, env: { ...inherited, TOONSTUDIO_TSGO_CHECKERS: "2" } });
  assert.equal(optedIn.gomemlimit, "4608MiB");
  assert.equal(optedIn.checkers, 2);
  assert.equal(optedIn.singleThreaded, false);
  assert.equal(optedIn.gogc, "75");
  assert.equal(optedIn.gomaxprocs, "4");

  for (const context of [{ ...local, totalMemoryBytes: 64 * GIB }, { ...local, isCi: true }]) {
    const unchanged = resolveTsgoRuntimeBudget(context);
    assert.equal(unchanged.gomemlimit, inherited.GOMEMLIMIT);
    assert.equal(unchanged.gogc, inherited.GOGC);
    assert.equal(unchanged.gomaxprocs, inherited.GOMAXPROCS);
  }
  runTsgoTypecheck({ project: "/tmp/example/tsconfig.json" }, {
    executable: "/tmp/fake-tsgo", env: inherited, budget,
    spawnSyncFn: (_exe, args, opts) => {
      assert.ok(args.includes("--singleThreaded"));
      assert.deepEqual(opts.env, { GOMEMLIMIT: "4608MiB", GOGC: "50", GOMAXPROCS: "2" });
      return { status: 0 };
    },
  });
  assert.deepEqual(inherited, { GOMEMLIMIT: "8GiB", GOGC: "75", GOMAXPROCS: "4" });
});

test("tsgo Go 메모리 상한·체커 제한·워크트리 전역 락 및 run-tsgo-guarded CLI 래퍼를 검증한다", () => {
  const local = { env: {}, isCi: false, totalMemoryBytes: 32 * GIB, availableMemoryBytes: 12 * GIB, cpuCount: 12 };
  const fullLocal = resolveTsgoRuntimeBudget({ ...local, scope: "full" });
  assert.deepEqual(fullLocal, {
    gomemlimit: "4608MiB", gogc: "50", gomaxprocs: "2", checkers: 1, singleThreaded: true,
    totalMb: 32 * 1024, availableMb: 12 * 1024,
  });

  const changedLocal = resolveTsgoRuntimeBudget({ ...local, scope: "changed-only" });
  assert.equal(changedLocal.gomemlimit, "2048MiB");
  assert.equal(changedLocal.singleThreaded, true);

  const tightLocal = resolveTsgoRuntimeBudget({
    env: {},
    isCi: false,
    totalMemoryBytes: 16 * GIB,
    availableMemoryBytes: 3 * GIB,
    cpuCount: 8,
    scope: "full",
  });
  assert.equal(tightLocal.gomemlimit, "1382MiB");
  assert.equal(tightLocal.singleThreaded, true);

  const customEnvBudget = resolveTsgoRuntimeBudget({
    env: { GOMEMLIMIT: "4096MiB", GOGC: "80", GOMAXPROCS: "3", TOONSTUDIO_TSGO_CHECKERS: "2" },
    isCi: false,
    totalMemoryBytes: 32 * GIB,
    availableMemoryBytes: 16 * GIB,
    cpuCount: 12,
    scope: "full",
  });
  assert.equal(customEnvBudget.gomemlimit, "4096MiB");
  assert.equal(customEnvBudget.gogc, "80");
  assert.equal(customEnvBudget.gomaxprocs, "3");
  assert.equal(customEnvBudget.checkers, 2);
  assert.equal(customEnvBudget.singleThreaded, false);
  const workstation = resolveTsgoRuntimeBudget({ ...local, totalMemoryBytes: 64 * GIB, availableMemoryBytes: 24 * GIB });
  assert.equal(workstation.checkers, 2);
  assert.equal(workstation.singleThreaded, false);
  assert.equal(workstation.gomaxprocs, "4");

  let capturedCall = null;
  runTsgoTypecheck(
    { project: "/tmp/example/tsconfig.json", scope: "changed-only" },
    {
      executable: "/tmp/fake-tsgo",
      env: {},
      budget: changedLocal,
      spawnSyncFn: (exe, args, opts) => {
        capturedCall = { exe, args, opts };
        return { status: 0, signal: null, stdout: "", stderr: "" };
      },
    },
  );
  assert.equal(capturedCall.exe, "/tmp/fake-tsgo");
  assert.ok(capturedCall.args.includes("--singleThreaded"));
  assert.equal(capturedCall.args.includes("--checkers"), false);
  assert.equal(capturedCall.opts.env.GOMEMLIMIT, "2048MiB");
  assert.equal(capturedCall.opts.env.GOGC, "50");
  assert.equal(capturedCall.opts.env.GOMAXPROCS, "2");

  const cliCalls = [];
  const exitDefault = runGuardedTsgoCli(["-p", "tsconfig.json", "--noEmit"], {
    executable: "/tmp/fake-tsgo",
    env: {},
    budget: fullLocal,
    spawnSyncFn: (exe, args, opts) => {
      cliCalls.push({ exe, args, opts });
      return { status: 0, signal: null };
    },
  });
  assert.equal(exitDefault, 0);
  assert.deepEqual(cliCalls[0].args, ["-p", "tsconfig.json", "--noEmit", "--singleThreaded"]);
  assert.equal(cliCalls[0].opts.env.GOMEMLIMIT, "4608MiB");

  runGuardedTsgoCli(["-p", "tsconfig.json", "--singleThreaded", "--noEmit"], {
    executable: "/tmp/fake-tsgo",
    env: {},
    budget: fullLocal,
    spawnSyncFn: (exe, args, opts) => {
      cliCalls.push({ exe, args, opts });
      return { status: 0, signal: null };
    },
  });
  assert.deepEqual(cliCalls[1].args, ["-p", "tsconfig.json", "--singleThreaded", "--noEmit"]);

  runGuardedTsgoCli(["--help"], {
    executable: "/tmp/fake-tsgo",
    env: {},
    budget: fullLocal,
    spawnSyncFn: (exe, args, opts) => {
      cliCalls.push({ exe, args, opts });
      return { status: 0, signal: null };
    },
  });
  assert.deepEqual(cliCalls[2].args, ["--help"]);

  const lockRoot = mkdtempSync(join(tmpdir(), "toonstudio-tsgo-lock-test-"));
  const lockDir = join(lockRoot, "host.lock");
  try {
    mkdirSync(lockDir, { recursive: true });
    writeFileSync(join(lockDir, "owner.json"), JSON.stringify({ pid: 99999999 }), "utf8");
    const reclaimedResult = withTsgoHostLock(
      (ctx) => {
        const owner = JSON.parse(readFileSync(join(lockDir, "owner.json"), "utf8"));
        assert.equal(owner.pid, process.pid);
        assert.equal(ctx.bypassed, false);
        return "reclaimed-ok";
      },
      { lockDir, isAliveFn: (pid) => pid === process.pid },
    );
    assert.equal(reclaimedResult, "reclaimed-ok");

    assert.throws(
      () => withTsgoHostLock(() => {
        throw new Error("inner-fail");
      }, { lockDir }),
      /inner-fail/u,
    );
    mkdirSync(lockDir, { recursive: false });
    writeFileSync(join(lockDir, "owner.json"), JSON.stringify({ pid: 424242 }), "utf8");
    assert.throws(
      () => withTsgoHostLock(() => "never", {
        lockDir,
        timeoutMs: 25,
        pollMs: 5,
        isAliveFn: () => true,
      }),
      /락.*초과/u,
    );

    const bypassed = withTsgoHostLock((ctx) => ctx.bypassed, {
      env: { TOONSTUDIO_TSGO_NO_LOCK: "1" },
      lockDir,
    });
    assert.equal(bypassed, true);
  } finally {
    rmSync(lockRoot, { recursive: true, force: true });
  }
});
