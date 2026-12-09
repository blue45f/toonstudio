// @vitest-environment node
import { IDBFactory, IDBObjectStore as MemoryObjectStore } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCreativeJobManager, creativeJobScope } from "./creative-job-manager";
import { createCreativeJobStore } from "./creative-job-store";
import type { CreativeArtifact, CreativeRequest } from "./creative-provider-schema";
import type { cancelCreativeTool, downloadCreativeTool, pollCreativeTool, submitCreativeTool } from "./creative-provider";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO3+X2kAAAAASUVORK5CYII=";
let sequence = 0;
function input(): CreativeRequest {
  return { operation: "image-generate", prompt: "밝은 웹툰 배경", references: [], costConfirmed: true };
}
function artifact(): CreativeArtifact {
  return { blob: new Blob([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], { type: "image/png" }), name: "result.png", kind: "image" };
}
function deferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve(value: T) { if (!resolve) throw new Error("fixture 누락"); resolve(value); } };
}
function harness() {
  const number = ++sequence;
  let key = "unit-test-key-" + number;
  let submissions = 0;
  const ownerId = "owner-" + number;
  const projectId = "project";
  const store = createCreativeJobStore({ indexedDB: new IDBFactory(), databaseName: "creative-manager-test-" + number });
  const submit = vi.fn<typeof submitCreativeTool>(async () => "remote-request-" + number + "-" + ++submissions);
  const poll = vi.fn<typeof pollCreativeTool>(async () => "running");
  const cancelProvider = vi.fn<typeof cancelCreativeTool>(async () => "cancel-requested");
  const download = vi.fn<typeof downloadCreativeTool>(async () => [artifact()]);
  const manager = createCreativeJobManager({
    ownerId, projectId, key: () => key, store, submit, poll, cancelProvider, download,
    newId: () => "00000000-0000-4000-8000-" + String(++sequence).padStart(12, "0"),
  });
  return { manager, store, submit, poll, cancelProvider, download, ownerId, projectId,
    key: () => key, scope: () => creativeJobScope(ownerId, projectId, key), setKey(value: string) { key = value; } };
}
function firstId(h: ReturnType<typeof harness>) {
  const job = h.manager.getSnapshot().jobs[0];
  if (!job) throw new Error("fixture 작업 누락");
  return job.id;
}
afterEach(() => { vi.restoreAllMocks(); });

describe("창작 작업 접수와 복구", () => {
  it("원본·미확정 상태를 저장한 뒤 단 한 번 접수하고 비용 동의는 원장에 남기지 않는다", async () => {
    const h = harness(); await h.manager.initialize();
    h.submit.mockImplementation(async (submitted) => {
      const [saved] = await h.store.list(h.scope());
      expect(saved?.state).toBe("submission-unknown");
      expect(saved?.request.costConfirmed).toBe(false);
      expect(submitted.costConfirmed).toBe(true);
      return "accepted-request";
    });
    const jobId = await h.manager.start(input());
    expect(jobId).toBe(firstId(h));
    expect(h.submit).toHaveBeenCalledTimes(1);
    const records = await h.store.list(h.scope());
    expect(records[0]?.state).toBe("queued");
    expect(records[0]?.providerRequestId).toBe("accepted-request");
    expect(JSON.stringify(records)).not.toContain(h.key());
    expect(records[0]?.request.costConfirmed).toBe(false);
    h.manager.dispose(); await h.store.close();
  });

  it("비용 미확인·접수 전 저장 실패에서는 공급자를 호출하지 않는다", async () => {
    const h = harness(); await h.manager.initialize();
    expect(await h.manager.start({ ...input(), costConfirmed: false })).toBeNull();
    expect(h.submit).not.toHaveBeenCalled();
    vi.spyOn(MemoryObjectStore.prototype, "put").mockImplementationOnce(() => { throw new DOMException("quota", "QuotaExceededError"); });
    expect(await h.manager.start(input())).toBeNull();
    expect(h.submit).not.toHaveBeenCalled();
    expect(h.manager.getSnapshot().error).toContain("quota");
    expect(await h.store.list(h.scope())).toEqual([]);
    h.manager.dispose(); await h.store.close();
  });

  it("미확정 원장을 기록하지 못해도 유료 POST를 보내지 않는다", async () => {
    const h = harness(); await h.manager.initialize();
    const original = h.store.update.bind(h.store);
    vi.spyOn(h.store, "update").mockImplementation(async (scope, id, patch, guard) => {
      if (patch.state === "submission-unknown") throw new Error("ledger write failed");
      return original(scope, id, patch, guard);
    });
    expect(await h.manager.start(input())).toBeNull();
    expect(h.submit).not.toHaveBeenCalled();
    expect((await h.store.list(h.scope()))[0]?.state).toBe("prepared");
    h.manager.dispose(); await h.store.close();
  });

  it("접수 응답 유실을 재제출하지 않고 수동 요청 ID로만 복구한다", async () => {
    const h = harness(); await h.manager.initialize();
    h.submit.mockRejectedValueOnce(new Error("network disconnected"));
    expect(await h.manager.start(input())).toBeNull();
    const jobId = firstId(h);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("submission-unknown");
    expect(h.manager.getSnapshot().jobs[0]?.error).toContain("network disconnected");
    expect(await h.manager.start(input())).toBeNull();
    await h.manager.refresh(jobId);
    expect(h.submit).toHaveBeenCalledTimes(1);
    expect(h.poll).not.toHaveBeenCalled();
    h.poll.mockResolvedValue("completed");
    await h.manager.recover(jobId, "recovered-request");
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("completed");
    expect(await h.manager.getArtifacts(jobId)).toHaveLength(1);
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });

  it("진행 중 같은 입력은 차단하고 완료 뒤 새로운 비용 확인으로만 다시 생성한다", async () => {
    const h = harness(); await h.manager.initialize();
    await h.manager.start(input()); await h.manager.start(input());
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.poll.mockResolvedValue("completed"); await h.manager.refresh(firstId(h));
    await h.manager.start({ ...input(), costConfirmed: false });
    expect(h.submit).toHaveBeenCalledTimes(1);
    expect(await h.manager.start(input())).not.toBeNull();
    expect(h.submit).toHaveBeenCalledTimes(2);
    expect(h.manager.getSnapshot().jobs).toHaveLength(2);
    h.manager.dispose(); await h.store.close();
  });

  it("받은 요청 ID의 저장이 실패하면 같은 탭에서 영수증만 재저장한다", async () => {
    const h = harness(); await h.manager.initialize();
    const original = h.store.update.bind(h.store);
    const spy = vi.spyOn(h.store, "update").mockImplementation(async (scope, id, patch, guard) => {
      if (patch.providerRequestId) throw new Error("receipt quota");
      return original(scope, id, patch, guard);
    });
    expect(await h.manager.start(input())).toBeNull();
    expect(h.manager.getSnapshot().error).toContain("remote-request");
    expect((await h.store.list(h.scope()))[0]?.state).toBe("submission-unknown");
    spy.mockRestore(); await h.manager.initialize();
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("queued");
    expect(h.manager.getSnapshot().jobs[0]?.providerRequestId).toContain("remote-request");
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });

  it("접수 대기 중 취소 의도를 보관하고 늦게 받은 요청 ID에 취소를 적용한다", async () => {
    const h = harness(); await h.manager.initialize();
    const receipt = deferred<string>(); h.submit.mockReturnValueOnce(receipt.promise);
    h.cancelProvider.mockResolvedValue("cancelled");
    const starting = h.manager.start(input());
    await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(1));
    const jobId = firstId(h); await h.manager.cancel(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancel-requested");
    expect(h.cancelProvider).not.toHaveBeenCalled();
    receipt.resolve("late-request"); await starting;
    expect(h.cancelProvider).toHaveBeenCalledTimes(1);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancelled");
    expect(h.manager.getSnapshot().jobs[0]?.providerRequestId).toBe("late-request");
    h.manager.dispose(); await h.store.close();
  });

  it("공급자가 취소 요청만 수신했으면 취소 완료로 표시하지 않는다", async () => {
    const h = harness(); await h.manager.initialize(); await h.manager.start(input());
    const jobId = firstId(h); await h.manager.cancel(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancel-requested");
    await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancel-requested");
    h.poll.mockResolvedValue("cancelled"); await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancelled");
    expect(h.download).not.toHaveBeenCalled();
    h.manager.dispose(); await h.store.close();
  });

  it("키 변경 뒤 늦게 도착한 응답은 어느 원장에도 쓰지 않고 원래 키로 돌아왔을 때 복구한다", async () => {
    const h = harness(); await h.manager.initialize();
    const firstKey = h.key(); const firstScope = h.scope();
    const receipt = deferred<string>(); h.submit.mockReturnValueOnce(receipt.promise);
    const starting = h.manager.start(input());
    await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(1));
    h.setKey("changed-unit-key"); await h.manager.initialize();
    receipt.resolve("old-scope-request"); await starting;
    expect((await h.store.list(firstScope))[0]?.state).toBe("submission-unknown");
    expect(await h.store.list(h.scope())).toEqual([]);
    expect(h.manager.getSnapshot().jobs).toEqual([]);
    h.setKey(firstKey); await h.manager.initialize();
    expect(h.manager.getSnapshot().jobs[0]?.providerRequestId).toBe("old-scope-request");
    expect(h.manager.getSnapshot().jobs[0]?.request.costConfirmed).toBe(false);
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });

  it("출력 저장 실패는 queued 상태와 원본을 유지하고 재조회는 유료 접수를 늘리지 않는다", async () => {
    const h = harness(); await h.manager.initialize(); await h.manager.start(input());
    const jobId = firstId(h); h.poll.mockResolvedValue("completed");
    vi.spyOn(h.store, "complete").mockRejectedValueOnce(new Error("output quota"));
    await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("queued");
    expect(h.manager.getSnapshot().error).toContain("output quota");
    await expect(h.store.getArtifacts(h.scope(), jobId)).rejects.toThrow();
    await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("completed");
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });

  it("화면을 닫은 뒤 도착한 파일은 저장하지 않는다", async () => {
    const h = harness(); await h.manager.initialize(); await h.manager.start(input());
    const jobId = firstId(h); h.poll.mockResolvedValue("completed");
    const output = deferred<CreativeArtifact[]>(); h.download.mockReturnValueOnce(output.promise);
    const refreshing = h.manager.refresh(jobId);
    await vi.waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
    h.manager.dispose(); output.resolve([artifact()]); await refreshing;
    expect((await h.store.get(h.scope(), jobId)).state).toBe("queued");
    await expect(h.store.getArtifacts(h.scope(), jobId)).rejects.toThrow();
    await h.store.close();
  });

  it("StrictMode 초기화·해제·초기화에서도 새 세대만 접수한다", async () => {
    const h = harness(); await h.manager.initialize();
    h.manager.dispose(); await h.manager.initialize();
    expect(h.manager.getSnapshot().ready).toBe(true);
    expect(await h.manager.start(input())).toBe(firstId(h));
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });

  it("공급자 오류에 섞인 키를 화면과 원장에 남기지 않는다", async () => {
    const h = harness(); await h.manager.initialize();
    h.submit.mockRejectedValueOnce(new Error("request failed: " + h.key()));
    await h.manager.start(input());
    expect(h.manager.getSnapshot().error).not.toContain(h.key());
    expect(JSON.stringify(await h.store.list(h.scope()))).not.toContain(h.key());
    h.manager.dispose(); await h.store.close();
  });

  it("진행 작업 삭제는 거부하고 확정 종료 뒤 원본까지 명시 삭제한다", async () => {
    const h = harness(); await h.manager.initialize(); await h.manager.start(input());
    const jobId = firstId(h);
    expect(await h.manager.remove(jobId)).toBe(false);
    expect(h.manager.getSnapshot().jobs).toHaveLength(1);
    h.poll.mockResolvedValue("completed"); await h.manager.refresh(jobId);
    expect(await h.manager.remove(jobId)).toBe(true);
    expect(h.manager.getSnapshot().jobs).toEqual([]);
    await expect(h.manager.getArtifacts(jobId)).rejects.toThrow();
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });
});
