import { afterEach, describe, expect, it, vi } from "vitest";

import {
  InMemoryStudio3dGenerationJobStore,
  Studio3dGenerationJobLedger,
  type Studio3dGenerationJobRecord,
} from "./studio-3d-generation-job-ledger";
import type { Studio3dGenerationArtifactStore, Studio3dGenerationStoredArtifact } from "./studio-3d-generation-postgres-store";
import { Studio3dModelExport } from "./studio-3d-model-export";

function modelBytes() {
  const bytes = new Uint8Array(28);
  const header = new DataView(bytes.buffer);
  [0x46546c67, 2, 28, 8, 0x4e4f534a].forEach((value, i) => header.setUint32(i * 4, value, true));
  bytes.set(new TextEncoder().encode('{"a":1} '), 20);
  return bytes;
}

async function fixture() {
  const jobs = new InMemoryStudio3dGenerationJobStore();
  const newLedger = () => new Studio3dGenerationJobLedger(jobs, async () => ({
    maxConcurrentJobs: 2, dailyCreditBudget: 10, monthlyCreditBudget: 100,
  }));
  const ledger = newLedger();
  let record = (await ledger.create({
    userId: "creator", idempotencyKey: "receipt-restart", estimatedCredits: 1,
    request: { mode: "image-to-3d", inputContentHashes: ["a".repeat(64)],
      provider: "varco-3d", model: "test", tier: "test", transport: "byok" },
  })).record;
  record = await ledger.transition({ jobId: record.id, expectedGeneration: record.generation, state: "uploading" });
  record = await ledger.recordProviderIdentity({ jobId: record.id, expectedGeneration: record.generation, subscriptionKey: "local-test", taskId: "local-task" });
  record = await ledger.transition({ jobId: record.id, expectedGeneration: record.generation, state: "generating-geometry" });
  const files = new Map<string, Studio3dGenerationStoredArtifact>();
  const store = {
    putArtifact: vi.fn<Studio3dGenerationArtifactStore["putArtifact"]>(async file => { files.set(file.revision.id, file); }),
    getArtifact: vi.fn<Studio3dGenerationArtifactStore["getArtifact"]>(async id => files.get(id)),
  } satisfies Studio3dGenerationArtifactStore;
  const onTerminal = vi.fn(async (_record: Studio3dGenerationJobRecord) => undefined);
  const download = vi.fn(async () => ({ bytes: modelBytes(), mimeType: "model/gltf-binary" }));
  const newExporter = () => new Studio3dModelExport(newLedger(), store, onTerminal);
  return { jobs, ledger, record, files, store, onTerminal, download, newExporter };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("3D 모델 내보내기의 수신 보관 복구", () => {
  it("영속 보관 전에 중단된 별도 인스턴스는 한 번의 전송을 만료하고 확인 불가 사유를 남긴다", async () => {
    vi.useFakeTimers();
    const { ledger, record, files, store, onTerminal, download, newExporter } = await fixture();
    store.putArtifact.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(newExporter().start(record, new AbortController().signal, download)).rejects.toMatchObject({ status: 503 });
    const downloading = await ledger.require(record.id);
    expect(downloading.state).toBe("downloading");
    expect(files.size).toBe(0);
    // 원래 프로세스의 임시 메모리 영수증이 없는 새 인스턴스만 복구한다.
    const restarted = newExporter();
    expect((await restarted.resume(downloading)).state).toBe("downloading");
    vi.setSystemTime(downloading.deadlineAtMs + 60_001);
    const terminal = await restarted.resume(downloading);
    expect(terminal).toMatchObject({ state: "expired", providerTaskId: "local-task" });
    expect(terminal.terminalReason).toContain("차감 여부");
    expect(terminal.terminalReason).toContain("자동 재요청하지 않아요");
    expect(terminal.artifactRevision).toBeUndefined();
    expect(files.size).toBe(0);
    expect(await restarted.start(terminal, new AbortController().signal, download)).toEqual(terminal);
    expect(download).toHaveBeenCalledTimes(1);
    expect(onTerminal).toHaveBeenCalledTimes(1);
    expect(onTerminal).toHaveBeenCalledWith(terminal);
  });

  it("영속 영수증 저장 후 원장 확정 중 중단되면 새 인스턴스가 받은 바이트 그대로 복구한다", async () => {
    const { jobs, ledger, record, files, store, onTerminal, download, newExporter } = await fixture();
    const put = jobs.put.bind(jobs);
    const write = vi.spyOn(jobs, "put").mockImplementation(async next => {
      if (next.state === "ready") throw new Error("ledger unavailable");
      return put(next);
    });
    await expect(newExporter().start(record, new AbortController().signal, download)).rejects.toThrow("ledger unavailable");
    const pending = await ledger.require(record.id);
    expect(pending.state).toBe("importing");
    const [saved] = [...files.values()];
    expect(saved.bytes).toEqual(modelBytes());
    write.mockImplementation(put);
    const restarted = newExporter();
    const ready = await restarted.resume(pending);
    expect(ready.state).toBe("ready");
    expect(ready.artifactRevision).toEqual(saved.revision);
    expect((await restarted.read(record.userId, saved.revision.id)).bytes).toEqual(modelBytes());
    expect(download).toHaveBeenCalledTimes(1);
    expect(store.putArtifact).toHaveBeenCalledTimes(1);
    expect(onTerminal).toHaveBeenCalledTimes(1);
  });
});
