// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { GeneratedVideoProviderHttpError, type GeneratedVideoProviderInput } from "./generated-video-provider";
import { createGeneratedVideoProviderManager } from "./generated-video-provider-manager";
import { createGeneratedVideoProviderRepository } from "./generated-video-provider-store";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

const client = vi.hoisted(() => ({ submit: vi.fn(), poll: vi.fn(), cancel: vi.fn(), download: vi.fn() }));
vi.mock("./generated-video-provider", async (importOriginal) => ({ ...await importOriginal<typeof import("./generated-video-provider")>(), submitGeneratedVideoProvider: client.submit, pollGeneratedVideoProvider: client.poll, cancelGeneratedVideoProvider: client.cancel, downloadGeneratedVideoProvider: client.download }));
const scope = JSON.stringify(["owner", "project", "fal:unit-key-fingerprint"]);
const input: GeneratedVideoProviderInput = { engine: "veo", image: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=", prompt: "천천히 이동", durationSec: 6, generateAudio: false, aspect: "16:9", costConfirmed: true };
function video(): Blob { return new Blob([Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4])], { type: "video/webm" }); }
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
async function unlocked<T>(_name: string, task: () => Promise<T>): Promise<T> { return task(); }
function harness() {
  const values = new Map<string, string>(); const set = vi.fn(async (key: string, value: string) => { values.set(key, value); });
  const kv = { get: async (key: string) => values.get(key) ?? null, set, delete: async (key: string) => { values.delete(key); } };
  const fs = createStudioOpfsMemoryFileSystem(); const cas = createStudioOpfsAssetStore({ fs });
  const repository = createGeneratedVideoProviderRepository({ acquireMetadata: async () => kv, acquireAssets: async () => cas });
  const probe = vi.fn(async () => ({ durationSec: 6, width: 320, height: 180, mimeType: "video/webm" as const }));
  const options = { scope, apiKey: "unit-key-not-real", isCurrent: () => true, repository, withSubmissionLock: unlocked, probe };
  return { values, set, cas, fs, repository, probe, options, manager: createGeneratedVideoProviderManager(options) };
}
async function onlyJob(h: ReturnType<typeof harness>) { const [job] = await h.repository.list(scope); if (!job) throw new Error("fixture 누락"); return job; }
beforeEach(() => { client.submit.mockReset().mockResolvedValue("request-one"); client.poll.mockReset().mockResolvedValue("queued"); client.cancel.mockReset().mockResolvedValue("cancel-requested"); client.download.mockReset().mockResolvedValue(video()); });
afterEach(() => { vi.restoreAllMocks(); setGenerativeAiOn(true); });

describe("영상 공급자 접수·취소·실제 원본의 경합", () => {
  it("접수 전 원장 저장 실패는 POST를 하지 않는다", async () => {
    const h = harness(); h.set.mockRejectedValueOnce(new Error("기기 저장 실패")); await h.manager.start(input);
    expect(client.submit).not.toHaveBeenCalled(); expect(h.manager.getSnapshot().error).toContain("기기 저장 실패");
  });

  it("단일 생성도 원본 CAS·원장·지문을 읽어 검증한 뒤에만 POST하며 재진입과 원본 저장 후에도 이미지를 보존한다", async () => {
    const h = harness(); client.submit.mockImplementationOnce(async () => {
      const job = await onlyJob(h); expect(job.state).toBe("submission-unknown");
      expect(job.sourceImage).toBeDefined(); expect(await h.repository.loadSourceImage(job)).toBe(input.image);
      expect(await h.cas.ownerRefs(`studio-generated-video-jobs:${scope}:${job.id}`)).toContain(job.sourceImage?.hash);
      return "source-preserved-request";
    });
    await h.manager.start(input); const restored = createGeneratedVideoProviderManager(h.options); await restored.initialize();
    const job = await onlyJob(h); expect(await h.repository.loadSourceImage(job)).toBe(input.image);
    client.poll.mockResolvedValueOnce("completed"); await restored.refresh(job.id);
    const completed = await onlyJob(h); await h.cas.sweep({ graceMs: 0 });
    expect(await h.repository.loadSourceImage(completed)).toBe(input.image); expect(await restored.original(job.id)).not.toBeNull();
    expect(client.submit).toHaveBeenCalledOnce();
  });

  it("단일 생성의 CAS 쓰기·원본 readback 실패는 유료 요청을 막는다", async () => {
    const quota = harness(); vi.spyOn(quota.repository, "saveSourceImage").mockRejectedValueOnce(new Error("source quota"));
    await quota.manager.start(input); expect(await quota.repository.list(scope)).toEqual([]); expect(quota.manager.getSnapshot().error).toContain("source quota");
    const readback = harness(); vi.spyOn(readback.repository, "loadSourceImage").mockRejectedValueOnce(new Error("source readback"));
    await readback.manager.start(input); expect((await onlyJob(readback)).state).toBe("prepared");
    expect(readback.manager.getSnapshot().error).toContain("source readback"); expect(client.submit).not.toHaveBeenCalled();
  });

  it("모호한 접수와 새 manager 복원은 자동 재접수하지 않고 요청 ID로 복구한다", async () => {
    const h = harness(); client.submit.mockRejectedValueOnce(new TypeError("network lost")); await h.manager.start(input);
    expect((await onlyJob(h)).state).toBe("submission-unknown"); expect(h.manager.getSnapshot().error).toContain("자동 재접수");
    const restored = createGeneratedVideoProviderManager(h.options); await restored.initialize(); await restored.start(input);
    expect(client.submit).toHaveBeenCalledTimes(1);
    const job = await onlyJob(h); await restored.recover(job.id, job.engine, "recovered-request");
    expect((await onlyJob(h)).providerRequestId).toBe("recovered-request"); expect((await onlyJob(h)).state).toBe("queued");
    expect([...h.values.values()].join("")).not.toContain(h.options.apiKey);
  });

  it("동시 탭 접수 lock과 중복 fingerprint가 두 번째 유료 제출을 막는다", async () => {
    const h = harness(); const accepted = deferred<string>(); client.submit.mockReturnValueOnce(accepted.promise); let held = false;
    async function exclusive<T>(_name: string, task: () => Promise<T>): Promise<T> { if (held) throw new Error("another tab"); held = true; try { return await task(); } finally { held = false; } }
    const first = createGeneratedVideoProviderManager({ ...h.options, withSubmissionLock: exclusive }); const second = createGeneratedVideoProviderManager({ ...h.options, withSubmissionLock: exclusive });
    const pending = first.start(input); await vi.waitFor(() => expect(client.submit).toHaveBeenCalledOnce()); await second.start(input);
    accepted.resolve("request-one"); await pending; await second.start(input);
    expect(client.submit).toHaveBeenCalledOnce(); expect(await h.repository.list(scope)).toHaveLength(1);
  });

  it("계정 전환·dispose 뒤 도착한 접수 ID는 원래 원장에만 남기고 새 화면에는 공개하지 않는다", async () => {
    const h = harness(); const accepted = deferred<string>(); client.submit.mockReturnValueOnce(accepted.promise); let current = true;
    const manager = createGeneratedVideoProviderManager({ ...h.options, isCurrent: () => current });
    const pending = manager.start(input); await vi.waitFor(() => expect(client.submit).toHaveBeenCalledOnce());
    const snapshot = manager.getSnapshot(); current = false; manager.dispose(); accepted.resolve("late-request"); await pending;
    expect((await onlyJob(h)).providerRequestId).toBe("late-request"); expect(manager.getSnapshot()).toBe(snapshot);
    const otherScope = JSON.stringify(["other-owner", "project", "fal:other-key"]);
    const other = createGeneratedVideoProviderManager({ ...h.options, scope: otherScope }); await other.initialize(); expect(other.getSnapshot().jobs).toEqual([]);
  });

  it("공급자의 확정 거절은 failed로 남기고 모호한 408 응답은 다시 접수하지 않는다", async () => {
    const denied = harness(); client.submit.mockRejectedValueOnce(new GeneratedVideoProviderHttpError(401)); await denied.manager.start(input);
    expect((await onlyJob(denied)).state).toBe("failed");
    const timeout = harness(); client.submit.mockRejectedValueOnce(new GeneratedVideoProviderHttpError(408)); await timeout.manager.start(input);
    expect((await onlyJob(timeout)).state).toBe("submission-unknown"); const count = client.submit.mock.calls.length; await timeout.manager.start(input); expect(client.submit).toHaveBeenCalledTimes(count);
  });

  it("취소 요청 ACK와 확정 CANCELLED를 구분하고 확정 취소 뒤 새 제출을 허용한다", async () => {
    const h = harness(); await h.manager.start(input); const queued = await onlyJob(h);
    await h.manager.cancel(queued.id); expect((await onlyJob(h)).state).toBe("cancel-requested");
    client.cancel.mockResolvedValueOnce("cancelled"); await h.manager.cancel(queued.id); expect((await onlyJob(h)).state).toBe("cancelled");
    await h.manager.start({ ...input, prompt: "다른 영상" }); expect(client.submit).toHaveBeenCalledTimes(2);
  });

  it("상태 조회의 확정 취소는 다운로드 없이 종료한다", async () => {
    const h = harness(); await h.manager.start(input); const queued = await onlyJob(h); client.poll.mockResolvedValueOnce("cancelled");
    await h.manager.refresh(queued.id); expect((await onlyJob(h)).state).toBe("cancelled"); expect(client.download).not.toHaveBeenCalled(); expect(h.probe).not.toHaveBeenCalled();
  });

  it("공급자의 확정 실패는 원본 다운로드 없이 종료하며 새 입력을 막지 않는다", async () => {
    const h = harness(); await h.manager.start(input); const queued = await onlyJob(h); client.poll.mockResolvedValueOnce("failed");
    await h.manager.refresh(queued.id); expect((await onlyJob(h)).state).toBe("failed"); expect(client.download).not.toHaveBeenCalled();
    await h.manager.start({ ...input, prompt: "수정한 입력" }); expect(client.submit).toHaveBeenCalledTimes(2);
  });

  it("이미 시작한 유료 POST는 화면 대기 중단 뒤에도 원래 범위에 접수 ID를 보존한다", async () => {
    const h = harness(); const accepted = deferred<string>(); client.submit.mockReturnValueOnce(accepted.promise);
    const pending = h.manager.start(input); await vi.waitFor(() => expect(client.submit).toHaveBeenCalledOnce());
    const deps: { signal: AbortSignal } = client.submit.mock.calls[0]?.[2];
    h.manager.stopWaiting(); expect(deps.signal.aborted).toBe(false);
    accepted.resolve("late-accepted"); await pending;
    expect((await onlyJob(h)).providerRequestId).toBe("late-accepted");
    await h.manager.start(input); expect(client.submit).toHaveBeenCalledOnce();
  });

  it("실제 해독 또는 CAS 검증 실패를 completed로 바꾸지 않고 검증 성공 후에만 원본을 반환한다", async () => {
    const h = harness(); await h.manager.start(input); const queued = await onlyJob(h); client.poll.mockResolvedValue("completed");
    h.probe.mockRejectedValueOnce(new Error("지원하지 않는 영상")); await h.manager.refresh(queued.id);
    expect((await onlyJob(h)).state).toBe("queued"); expect(await h.cas.list()).toHaveLength(1);
    expect(await h.repository.loadSourceImage(await onlyJob(h))).toBe(input.image);
    const saveArtifact = vi.spyOn(h.repository, "saveArtifact").mockRejectedValueOnce(new Error("CAS 용량 부족")); await h.manager.refresh(queued.id);
    expect((await onlyJob(h)).artifact).toBeUndefined(); expect(h.manager.getSnapshot().error).toBe("CAS 용량 부족"); saveArtifact.mockRestore();
    await h.manager.refresh(queued.id); expect((await onlyJob(h)).state).toBe("completed"); const original = await h.manager.original(queued.id);
    if (!original) throw new Error("완료 원본 누락"); expect(new Uint8Array(await original.blob.arrayBuffer())).toEqual(new Uint8Array(await video().arrayBuffer()));
  });

  it("다운로드 대기 중 취소한 뒤 도착한 영상은 저장하거나 완료로 표시하지 않는다", async () => {
    const h = harness(); await h.manager.start(input); const queued = await onlyJob(h); client.poll.mockResolvedValueOnce("completed");
    const download = deferred<Blob>(); client.download.mockReturnValueOnce(download.promise); const saveArtifact = vi.spyOn(h.repository, "saveArtifact");
    const pending = h.manager.refresh(queued.id); await vi.waitFor(() => expect(client.download).toHaveBeenCalledOnce()); h.manager.stopWaiting(); download.resolve(video()); await pending;
    expect(saveArtifact).not.toHaveBeenCalled(); expect((await onlyJob(h)).state).toBe("queued"); expect(h.manager.getSnapshot().busy).toBe(false);
  });

  it("완료 원본 인계 도중 프로젝트가 바뀌면 늦은 원본을 반환하지 않는다", async () => {
    const h = harness(); await h.manager.start(input); const queued = await onlyJob(h); client.poll.mockResolvedValueOnce("completed"); await h.manager.refresh(queued.id);
    const loaded = deferred<Blob>(); vi.spyOn(h.repository, "loadArtifact").mockReturnValueOnce(loaded.promise); let current = true;
    const manager = createGeneratedVideoProviderManager({ ...h.options, isCurrent: () => current }); const pending = manager.original(queued.id);
    await vi.waitFor(() => expect(h.repository.loadArtifact).toHaveBeenCalledOnce()); current = false; loaded.resolve(video()); expect(await pending).toBeNull();
  });
});

describe("생성형 AI를 꺼 두었을 때의 영상 하나", () => {
  it("기록도 원본도 남기지 않고 접수하지 않으며, 다시 켜면 시작한다", async () => {
    const h = harness(); setGenerativeAiOn(false); await h.manager.start(input);
    expect(client.submit).not.toHaveBeenCalled(); expect(await h.repository.list(scope)).toEqual([]); expect(await h.cas.list()).toEqual([]);
    expect(h.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true); await h.manager.start(input); expect((await onlyJob(h)).state).toBe("queued");
  });

  it("기록한 뒤 보내기 직전에 끄거나 보내는 길에서 막히면 «미확정»으로 남기지 않는다", async () => {
    const h = harness(); const upsert = h.repository.upsert;
    const spy = vi.spyOn(h.repository, "upsert").mockImplementation(async (selectedScope, job) => {
      await upsert(selectedScope, job); if (job.state === "submission-unknown") setGenerativeAiOn(false);
    });
    await h.manager.start(input); expect(client.submit).not.toHaveBeenCalled();
    expect((await onlyJob(h)).state).toBe("failed"); expect(h.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    spy.mockRestore(); setGenerativeAiOn(true);
    const blocked = harness(); client.submit.mockImplementationOnce(async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); });
    await blocked.manager.start(input); expect((await onlyJob(blocked)).state).toBe("failed");
    expect(blocked.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true); await blocked.manager.start(input);
    expect((await blocked.repository.list(scope)).map((job) => job.state).sort()).toEqual(["failed", "queued"]);
  });

  it("이미 접수한 영상은 꺼도 받아 오고 취소할 수 있다", async () => {
    const h = harness(); await h.manager.start(input); const accepted = await onlyJob(h); setGenerativeAiOn(false);
    await h.manager.cancel(accepted.id); expect(client.cancel).toHaveBeenCalledOnce();
    client.poll.mockResolvedValueOnce("completed"); await h.manager.refresh(accepted.id);
    expect((await onlyJob(h)).state).toBe("completed"); expect(await h.manager.original(accepted.id)).not.toBeNull();
    expect(h.manager.getSnapshot().error).toBe("");
  });
});
