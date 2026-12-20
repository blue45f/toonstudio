import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { evaluateWorkerMemoryHeadroom, readHostAvailableMemoryBytes } from "./lib/typecheck-memory-budget.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
const RAW_FREE_BYTES = 256 * MIB;
const DARWIN_VM_STAT = [
  "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
  "Pages free: 16384.",
  "Pages inactive: 131072.",
  "Pages speculative: 32768.",
  "Pages purgeable: 16384.",
].join("\n");

test("호스트 가용량은 Darwin의 회수 가능 페이지를 반영하고 raw free보다 작아지지 않는다", () => {
  const options = { platform: "darwin", freememFn: () => RAW_FREE_BYTES, execFileFn: () => DARWIN_VM_STAT };
  assert.equal(readHostAvailableMemoryBytes(options), 3 * GIB);
  assert.equal(readHostAvailableMemoryBytes({ ...options, freememFn: () => 4 * GIB }), 4 * GIB);
});

test("호스트 조회 실패·파싱 불가와 다른 운영체제에서는 raw free를 유지한다", () => {
  const options = { platform: "darwin", freememFn: () => RAW_FREE_BYTES };
  for (const execFileFn of [
    () => { throw new Error("vm_stat 실행 실패"); },
    () => "지원하지 않는 출력",
    () => "Mach Virtual Memory Statistics: (page size of 0 bytes)\nPages free: 123.",
  ]) assert.equal(readHostAvailableMemoryBytes({ ...options, execFileFn }), RAW_FREE_BYTES);
  let calls = 0;
  for (const platform of ["linux", "win32"]) {
    assert.equal(readHostAvailableMemoryBytes({ ...options, platform, execFileFn: () => { calls += 1; return DARWIN_VM_STAT; } }), RAW_FREE_BYTES);
  }
  assert.equal(calls, 0);
});

function sampleWorkerHostMemory({ failVmStat = false, processAvailableBytes = 4 * GIB } = {}) {
  // OS 경계만 별도 프로세스에서 제어한다. 워커의 기본 GC·메모리 조회·재사용 판정은 그대로 실행한다.
  const source = `
    import os from "node:os";
    import childProcess from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
    Object.defineProperty(process, "platform", { value: "darwin" });
    os.freemem = () => ${RAW_FREE_BYTES};
    os.totalmem = () => ${16 * GIB};
    process.availableMemory = () => ${processAvailableBytes};
    process.constrainedMemory = () => 0;
    const originalExecFileSync = childProcess.execFileSync;
    let vmStatCalls = 0;
    childProcess.execFileSync = (command, args, options) => {
      if (command !== "vm_stat") return originalExecFileSync(command, args, options);
      vmStatCalls += 1;
      if (${failVmStat}) throw new Error("vm_stat 실행 실패");
      return ${JSON.stringify(DARWIN_VM_STAT)};
    };
    syncBuiltinESMExports();
    const { createPersistentWorkerSession } = await import(${JSON.stringify(new URL("./typecheck-shards-worker.mjs", import.meta.url).href)});
    const session = createPersistentWorkerSession({ verifySnapshot: () => ({ matched: true }) });
    const result = session.runJob({ phase: "verify-snapshot", project: "/fixture/tsconfig.json", cwd: "/fixture",
      recycleThresholds: { maxRssBytes: 1, maxHeapUsedBytes: 1 } });
    process.stdout.write(JSON.stringify({ vmStatCalls, result }));
  `;
  const child = spawnSync(process.execPath, ["--max-old-space-size=2048", "--expose-gc", "--input-type=module", "-e", source], {
    encoding: "utf8", timeout: 10000,
  });
  assert.equal(child.status, 0, `${child.error?.message ?? ""}\n${child.stderr}`);
  return JSON.parse(child.stdout);
}

for (const [name, options, expectedHostBytes, expectedReuse] of [
  ["회수 가능한 호스트 여유", {}, 3 * GIB, true],
  ["호스트 조회 실패", { failVmStat: true }, RAW_FREE_BYTES, false],
  ["프로세스 여유 부족", { processAvailableBytes: GIB }, 3 * GIB, false],
]) {
  test("실제 워커의 기본 조회: " + name, () => {
    const { vmStatCalls, result } = sampleWorkerHostMemory(options);
    assert.equal(vmStatCalls, 1);
    assert.equal(result.memoryCollection.status, "collected");
    assert.deepEqual(result.memoryUsage, result.memoryCollection.after);
    assert.equal(result.memoryResources.hostAvailableBytes, expectedHostBytes);
    const decision = evaluateWorkerMemoryHeadroom({ memoryUsage: result.memoryUsage,
      resources: result.memoryResources, collection: result.memoryCollection });
    assert.equal(decision.reuse, expectedReuse, decision.reason);
    if (!expectedReuse) assert.equal(decision.reason, "프로세스·호스트 여유 부족");
  });
}
