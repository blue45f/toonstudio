// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCreativeJobManager, creativeJobScope } from "./creative-job-manager";
import { createCreativeJobStore } from "./creative-job-store";
import { creativeJobStorageFixture } from "./test-fixtures/creative-job-storage";
import type { CreativeArtifact, CreativeRequest } from "./creative-provider-schema";
import { cancelCreativeTool, creativeRequestFingerprint, type downloadCreativeTool, type pollCreativeTool, type submitCreativeTool } from "./creative-provider";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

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
async function harness(checked = true) {
  const number = ++sequence;
  let key = "unit-test-key-" + number;
  let submissions = 0;
  const ownerId = "owner-" + number;
  const projectId = "project";
  const storage = creativeJobStorageFixture();
  const storeOptions = storage.options;
  const store = createCreativeJobStore(storeOptions);
  if (checked) { await store.importLegacy(creativeJobScope(ownerId, projectId, key)); storage.readLegacy.mockClear(); storage.kv.compareAndSet.mockClear(); }
  const submit = vi.fn<typeof submitCreativeTool>(async () => "remote-request-" + number + "-" + ++submissions);
  const poll = vi.fn<typeof pollCreativeTool>(async () => "running");
  const cancelProvider = vi.fn<typeof cancelCreativeTool>(async () => "cancel-requested");
  const download = vi.fn<typeof downloadCreativeTool>(async () => [artifact()]);
  const manager = createCreativeJobManager({
    ownerId, projectId, key: () => key, store, submit, poll, cancelProvider, download,
    newId: () => "00000000-0000-4000-8000-" + String(++sequence).padStart(12, "0"),
  });
  return { manager, store, storeOptions, storage, submit, poll, cancelProvider, download, ownerId, projectId,
    key: () => key, scope: () => creativeJobScope(ownerId, projectId, key), setKey(value: string) { key = value; } };
}
function firstId(h: Awaited<ReturnType<typeof harness>>) {
  const job = h.manager.getSnapshot().jobs[0];
  if (!job) throw new Error("fixture 작업 누락");
  return job.id;
}
function secondManager(h: Awaited<ReturnType<typeof harness>>) {
  const store = createCreativeJobStore(h.storeOptions);
  return { store, manager: createCreativeJobManager({ ownerId: h.ownerId, projectId: h.projectId, key: h.key,
    store, submit: h.submit, poll: h.poll, cancelProvider: h.cancelProvider, download: h.download }) };
}
afterEach(() => { vi.restoreAllMocks(); setGenerativeAiOn(true); });

describe("창작 작업 접수와 복구", () => {
  it("가져오기는 미확정 상태를 보존하며 생성·조회·취소 요청을 자동으로 보내지 않는다", async () => {
    const h = await harness(false); const request = { ...input(), costConfirmed: false };
    const job = { id: "00000000-0000-4000-8000-999999999999", operation: request.operation, prompt: request.prompt, request,
      state: "submission-unknown", artifactCount: 0, createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
    h.storage.readLegacy.mockResolvedValue([{ version: 1, key: JSON.stringify([h.scope(), job.id]), scope: h.scope(), job, artifacts: [], fingerprint: creativeRequestFingerprint(request) }]);
    await h.manager.initialize(); expect(h.storage.readLegacy).not.toHaveBeenCalled();
    expect(await h.manager.importLegacy()).toBe(1); expect(h.manager.getSnapshot().jobs[0]?.state).toBe("submission-unknown");
    expect(h.manager.getSnapshot().legacyImportAvailable).toBe(false);
    for (const network of [h.submit, h.poll, h.cancelProvider, h.download]) expect(network).not.toHaveBeenCalled();
    h.manager.dispose();
  });

  it("상태 새로고침은 입력 원본을 다시 복원하지 않고 유료 접수 전에는 fingerprint를 대조한다", async () => {
    const h = await harness(); await h.manager.initialize(); await h.manager.start(input()); const jobId = firstId(h);
    const originalGet = h.store.get.bind(h.store);
    const get = vi.spyOn(h.store, "get"); const bytes = vi.spyOn(h.storage.cas, "get");
    await h.manager.refresh(jobId); expect(get).not.toHaveBeenCalled(); expect(bytes).not.toHaveBeenCalled();
    await h.store.update(h.scope(), jobId, { state: "failed", updatedAt: "2026-12-10T00:00:00.000Z" });
    get.mockImplementation(async (...args) => { const saved = await originalGet(...args); return { ...saved, request: { ...saved.request, prompt: "변경된 입력" } }; });
    expect(await h.manager.start(input())).toBeNull(); expect(h.submit).toHaveBeenCalledTimes(1);
    expect(h.manager.getSnapshot().error).toContain("보관한 원본 입력이 달라"); h.manager.dispose();
  });

  it("가져오기 도중 키를 바꾸면 어느 범위에도 이전 기록을 확정하지 않는다", async () => {
    const h = await harness(false); const delayed = deferred<unknown[] | null>(); h.storage.readLegacy.mockReturnValue(delayed.promise);
    await h.manager.initialize(); const oldScope = h.scope(); const importing = h.manager.importLegacy();
    const rejected = expect(importing).rejects.toThrow();
    await vi.waitFor(() => expect(h.storage.readLegacy).toHaveBeenCalledOnce());
    h.setKey("different-import-key"); await h.manager.initialize(); delayed.resolve([]); await rejected;
    expect(await h.store.isLegacyImportAvailable(oldScope)).toBe(true); expect(await h.store.list(h.scope())).toEqual([]);
    expect(h.submit).not.toHaveBeenCalled(); h.manager.dispose();
  });

  it("원본·미확정 상태를 저장한 뒤 단 한 번 접수하고 비용 동의는 원장에 남기지 않는다", async () => {
    const h = await harness(); await h.manager.initialize();
    h.submit.mockImplementation(async (submitted) => {
      const [saved] = await h.store.list(h.scope());
      expect(saved?.state).toBe("submission-unknown");
      if (!saved) throw new Error("fixture 누락");
      expect((await h.store.get(h.scope(), saved.id)).request.costConfirmed).toBe(false);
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
    if (!jobId) throw new Error("fixture 누락");
    expect((await h.store.get(h.scope(), jobId)).request.costConfirmed).toBe(false);
    expect(records[0]).not.toHaveProperty("request");
    h.manager.dispose(); await h.store.close();
  });

  it("비용 미확인·접수 전 저장 실패에서는 공급자를 호출하지 않는다", async () => {
    const h = await harness(); await h.manager.initialize();
    expect(await h.manager.start({ ...input(), costConfirmed: false })).toBeNull();
    expect(h.submit).not.toHaveBeenCalled();
    h.storage.kv.compareAndSet.mockRejectedValueOnce(new DOMException("quota", "QuotaExceededError"));
    expect(await h.manager.start(input())).toBeNull();
    expect(h.submit).not.toHaveBeenCalled();
    expect(h.manager.getSnapshot().error).toContain("quota");
    expect(await h.store.list(h.scope())).toEqual([]);
    h.manager.dispose(); await h.store.close();
  });

  it("미확정 원장을 기록하지 못해도 유료 POST를 보내지 않는다", async () => {
    const h = await harness(); await h.manager.initialize();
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

  it("미확정 head CAS 직후 화면이 닫히면 저장 기록은 남기고 유료 접수는 시작하지 않는다", async () => {
    const h = await harness(); await h.manager.initialize(); const scope = h.scope();
    const write = h.storage.kv.compareAndSet.getMockImplementation(); if (!write) throw new Error("fixture 누락");
    let commits = 0; let committedHead: string | null = null;
    h.storage.kv.compareAndSet.mockImplementation(async (key, expected, next) => {
      const committed = await write(key, expected, next);
      if (key === h.storage.currentKey(scope) && committed && ++commits === 2) {
        committedHead = next; h.manager.dispose();
      }
      return committed;
    });
    expect(await h.manager.start(input())).toBeNull(); expect(commits).toBe(2);
    expect(committedHead).not.toBeNull(); expect(h.storage.values.get(h.storage.currentKey(scope))).toBe(committedHead);
    const [saved] = await h.store.list(scope);
    expect(saved?.state).toBe("submission-unknown"); expect(saved?.providerRequestId).toBeUndefined();
    expect(h.submit).not.toHaveBeenCalled(); expect(h.poll).not.toHaveBeenCalled();
    await h.store.close();
  });

  it("접수 응답 유실을 재제출하지 않고 수동 요청 ID로만 복구한다", async () => {
    const h = await harness(); await h.manager.initialize();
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
    const h = await harness(); await h.manager.initialize();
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
    const h = await harness(); await h.manager.initialize();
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
    const h = await harness(); await h.manager.initialize();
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

  it("두 관리자가 동시에 같은 입력을 시작해도 한 번만 유료 접수한다", async () => {
    const h = await harness(); const second = secondManager(h);
    await Promise.all([h.manager.initialize(), second.manager.initialize()]);
    const outcomes = await Promise.all([h.manager.start(input()), second.manager.start(input())]);
    expect(outcomes.filter((id) => id !== null)).toHaveLength(1);
    expect(h.submit).toHaveBeenCalledTimes(1);
    expect(await h.store.list(h.scope())).toHaveLength(1);
    h.manager.dispose(); second.manager.dispose(); await h.store.close(); await second.store.close();
  });

  it("다른 탭의 준비 취소가 미확정 원장보다 먼저 저장되면 접수하지 않는다", async () => {
    const h = await harness(); const second = secondManager(h);
    await Promise.all([h.manager.initialize(), second.manager.initialize()]);
    const waiting = deferred<void>(); const release = deferred<void>();
    const original = h.store.update.bind(h.store);
    vi.spyOn(h.store, "update").mockImplementation(async (scope, id, patch, guard) => {
      if (patch.state === "submission-unknown") { waiting.resolve(undefined); await release.promise; }
      return original(scope, id, patch, guard);
    });
    const starting = h.manager.start(input()); await waiting.promise;
    const jobId = firstId(h); await second.manager.cancel(jobId);
    expect((await second.store.get(h.scope(), jobId)).state).toBe("cancelled");
    release.resolve(undefined); expect(await starting).toBeNull();
    expect(h.submit).not.toHaveBeenCalled();
    expect(h.cancelProvider).not.toHaveBeenCalled();
    h.manager.dispose(); second.manager.dispose(); await h.store.close(); await second.store.close();
  });

  it("준비 화면에서 누른 취소가 접수 뒤 저장되면 공급자 확인 전까지 취소를 확정하지 않는다", async () => {
    const h = await harness(); const second = secondManager(h);
    await Promise.all([h.manager.initialize(), second.manager.initialize()]);
    const beforeSubmit = deferred<void>(); const submitRelease = deferred<void>();
    const originalUpdate = h.store.update.bind(h.store);
    vi.spyOn(h.store, "update").mockImplementation(async (scope, id, patch, guard) => {
      if (patch.state === "submission-unknown") { beforeSubmit.resolve(undefined); await submitRelease.promise; }
      return originalUpdate(scope, id, patch, guard);
    });
    const cancelEntered = deferred<void>(); const cancelRelease = deferred<void>();
    const originalCancel = second.store.cancelIntent.bind(second.store);
    vi.spyOn(second.store, "cancelIntent").mockImplementation(async (scope, id, guard) => {
      cancelEntered.resolve(undefined); await cancelRelease.promise;
      return originalCancel(scope, id, guard);
    });
    const receipt = deferred<string>(); h.submit.mockReturnValueOnce(receipt.promise);
    h.cancelProvider.mockResolvedValue("cancelled");
    const starting = h.manager.start(input()); await beforeSubmit.promise;
    const jobId = firstId(h); const cancelling = second.manager.cancel(jobId); await cancelEntered.promise;
    submitRelease.resolve(undefined); await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(1));
    cancelRelease.resolve(undefined); await cancelling;
    expect((await h.store.get(h.scope(), jobId)).state).toBe("cancel-requested");
    expect(h.cancelProvider).not.toHaveBeenCalled();
    expect(await second.manager.remove(jobId)).toBe(false);
    receipt.resolve("interleaved-request"); await starting;
    expect(h.cancelProvider).toHaveBeenCalledTimes(1);
    expect(h.cancelProvider.mock.calls[0]?.[1]).toBe("interleaved-request");
    expect((await h.store.get(h.scope(), jobId)).state).toBe("cancelled");
    expect((await h.store.get(h.scope(), jobId)).providerRequestId).toBe("interleaved-request");
    h.manager.dispose(); second.manager.dispose(); await h.store.close(); await second.store.close();
  });

  it("공급자가 취소 요청만 수신했으면 취소 완료로 표시하지 않는다", async () => {
    const h = await harness(); await h.manager.initialize(); await h.manager.start(input());
    const jobId = firstId(h); await h.manager.cancel(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancel-requested");
    await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancel-requested");
    h.poll.mockResolvedValue("cancelled"); await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancelled");
    expect(h.download).not.toHaveBeenCalled();
    h.manager.dispose(); await h.store.close();
  });

  it("취소가 ALREADY_COMPLETED로 거절돼도 다시 조회하면 실제 완료 원본을 회수한다", async () => {
    const h = await harness(); await h.manager.initialize(); await h.manager.start(input());
    const jobId = firstId(h);
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ status: "ALREADY_COMPLETED" }), {
      status: 400, headers: { "content-type": "application/json" },
    }));
    h.cancelProvider.mockImplementation((operation, id, key, deps) => cancelCreativeTool(operation, id, key, { ...deps, fetch: fetchMock }));
    await h.manager.cancel(jobId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("PUT");
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancel-requested");
    expect(h.manager.getSnapshot().error).not.toBe("");
    h.poll.mockResolvedValue("completed"); await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("completed");
    expect(await h.manager.getArtifacts(jobId)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });

  it("취소 요청 뒤 공급자가 실패를 확정하면 취소 재시도 없이 실패 상태를 저장한다", async () => {
    const h = await harness(); await h.manager.initialize(); await h.manager.start(input());
    const jobId = firstId(h); await h.manager.cancel(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("cancel-requested");
    h.poll.mockResolvedValue("failed"); await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("failed");
    expect(h.manager.getSnapshot().jobs[0]?.error).not.toBe("");
    expect((await h.store.get(h.scope(), firstId(h))).request.costConfirmed).toBe(false);
    expect(h.cancelProvider).toHaveBeenCalledTimes(1);
    expect(h.download).not.toHaveBeenCalled();
    expect(await h.manager.start(input())).not.toBeNull();
    expect(h.submit).toHaveBeenCalledTimes(2);
    h.manager.dispose(); await h.store.close();
  });

  it("키 변경 뒤 늦게 도착한 응답은 어느 원장에도 쓰지 않고 원래 키로 돌아왔을 때 복구한다", async () => {
    const h = await harness(); await h.manager.initialize();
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
    expect((await h.store.get(h.scope(), firstId(h))).request.costConfirmed).toBe(false);
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });

  it("출력 저장 실패는 queued 상태와 원본을 유지하고 재조회는 유료 접수를 늘리지 않는다", async () => {
    const h = await harness(); await h.manager.initialize(); await h.manager.start(input());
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
    const h = await harness(); await h.manager.initialize(); await h.manager.start(input());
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
    const h = await harness(); await h.manager.initialize();
    h.manager.dispose(); await h.manager.initialize();
    expect(h.manager.getSnapshot().ready).toBe(true);
    expect(await h.manager.start(input())).toBe(firstId(h));
    expect(h.submit).toHaveBeenCalledTimes(1);
    h.manager.dispose(); await h.store.close();
  });

  it("초기화 완료 알림에서 시작한 작업의 처리 중 표시를 초기화 종료가 덮지 않는다", async () => {
    const h = await harness(); const receipt = deferred<string>(); h.submit.mockReturnValueOnce(receipt.promise);
    let didStart = false; let starting: Promise<string | null> | undefined;
    const unsubscribe = h.manager.subscribe(() => {
      if (h.manager.getSnapshot().ready && !didStart) {
        didStart = true; starting = h.manager.start(input());
      }
    });
    await h.manager.initialize();
    expect(h.manager.getSnapshot().busy).toBe(true);
    await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(1));
    receipt.resolve("ready-subscriber-request");
    if (!starting) throw new Error("초기화 알림의 작업이 시작되지 않았어요.");
    await starting;
    expect(h.manager.getSnapshot().busy).toBe(false);
    unsubscribe(); h.manager.dispose(); await h.store.close();
  });

  it("공급자 오류에 섞인 키를 화면과 원장에 남기지 않는다", async () => {
    const h = await harness(); await h.manager.initialize();
    h.submit.mockRejectedValueOnce(new Error("request failed: " + h.key()));
    await h.manager.start(input());
    expect(h.manager.getSnapshot().error).not.toContain(h.key());
    expect(JSON.stringify(await h.store.list(h.scope()))).not.toContain(h.key());
    h.manager.dispose(); await h.store.close();
  });

  it("진행 작업 삭제는 거부하고 확정 종료 뒤 원본까지 명시 삭제한다", async () => {
    const h = await harness(); await h.manager.initialize(); await h.manager.start(input());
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

describe("생성형 AI를 꺼 두었을 때의 창작 작업", () => {
  it("새 생성은 기록도 접수도 하지 않고, 다시 켜면 같은 입력으로 시작한다", async () => {
    const h = await harness(); await h.manager.initialize(); setGenerativeAiOn(false);
    expect(await h.manager.start(input())).toBeNull();
    expect(h.submit).not.toHaveBeenCalled(); expect(await h.store.list(h.scope())).toEqual([]);
    expect(h.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true);
    expect(await h.manager.start(input())).not.toBeNull();
    expect(h.submit).toHaveBeenCalledOnce(); expect(h.manager.getSnapshot().jobs[0]?.state).toBe("queued");
    h.manager.dispose(); await h.store.close();
  });

  it("기록한 뒤 보내기 직전에 끄면 «미확정»이 아니라 보내지 않은 작업으로 닫아 다시 시작할 수 있다", async () => {
    const h = await harness(); await h.manager.initialize();
    const original = h.store.update.bind(h.store);
    const spy = vi.spyOn(h.store, "update").mockImplementation(async (scope, id, patch, guard) => {
      const saved = await original(scope, id, patch, guard);
      if (patch.state === "submission-unknown") setGenerativeAiOn(false);
      return saved;
    });
    expect(await h.manager.start(input())).toBeNull();
    expect(h.submit).not.toHaveBeenCalled();
    const [closed] = await h.store.list(h.scope());
    expect(closed).toMatchObject({ state: "failed", error: generativeAiOffMessage() });
    expect(h.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    spy.mockRestore(); setGenerativeAiOn(true);
    expect(await h.manager.start(input())).not.toBeNull(); expect(h.submit).toHaveBeenCalledOnce();
    h.manager.dispose(); await h.store.close();
  });

  it("보내는 길에서 막힌 요청도 접수되지 않은 것으로 닫는다", async () => {
    const h = await harness(); await h.manager.initialize();
    h.submit.mockImplementationOnce(async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); });
    expect(await h.manager.start(input())).toBeNull();
    expect((await h.store.list(h.scope()))[0]).toMatchObject({ state: "failed", error: generativeAiOffMessage() });
    h.manager.dispose(); await h.store.close();
  });

  it("이미 접수한 작업은 꺼도 조회하고 내려받고 취소할 수 있다", async () => {
    const h = await harness(); await h.manager.initialize(); await h.manager.start(input()); const jobId = firstId(h);
    setGenerativeAiOn(false);
    await h.manager.cancel(jobId); expect(h.cancelProvider).toHaveBeenCalledOnce();
    h.poll.mockResolvedValue("completed"); await h.manager.refresh(jobId);
    expect(h.manager.getSnapshot().jobs[0]?.state).toBe("completed"); expect(await h.manager.getArtifacts(jobId)).toHaveLength(1);
    h.manager.dispose(); await h.store.close();
  });

  it("그림을 읽기만 하는 배경 지우기는 꺼도 접수한다", async () => {
    const h = await harness(); await h.manager.initialize(); setGenerativeAiOn(false);
    const source = { id: "source", name: "cut.png", kind: "image" as const, role: "source" as const, dataUrl: "data:image/png;base64," + png };
    expect(await h.manager.start({ operation: "image-remove-background", prompt: "", references: [source], costConfirmed: true })).not.toBeNull();
    expect(h.submit).toHaveBeenCalledOnce();
    h.manager.dispose(); await h.store.close();
  });
});
