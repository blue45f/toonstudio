// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import type { GeneratedVideoBatchItem } from "./generated-video-batch";
import { GeneratedVideoProviderHttpError } from "./generated-video-provider";
import { createGeneratedVideoProviderManager } from "./generated-video-provider-manager";
import { createGeneratedVideoProviderRepository } from "./generated-video-provider-store";
import { pendingGeneratedVideoReceipts, releaseGeneratedVideoReceipt } from "./generated-video-submission-receipts";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

const client = vi.hoisted(() => ({ submit: vi.fn(), poll: vi.fn(), cancel: vi.fn(), download: vi.fn() }));
vi.mock("./generated-video-provider", async (importOriginal) => ({ ...await importOriginal<typeof import("./generated-video-provider")>(), submitGeneratedVideoProvider: client.submit, pollGeneratedVideoProvider: client.poll, cancelGeneratedVideoProvider: client.cancel, downloadGeneratedVideoProvider: client.download }));
const scope = JSON.stringify(["batch-owner", "story-project", "fal:batch-key-fingerprint"]);
const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
function items(count = 5): GeneratedVideoBatchItem[] { return Array.from({ length: count }, (_, index) => ({ sourceCutId: `cut-${index}`, sourceLabel: `${index + 1}. 원고 컷`, input: {
  engine: "veo", image, prompt: `카메라 이동 ${index}`, durationSec: 6, generateAudio: false, aspect: "16:9", resolution: "1080p", costConfirmed: true,
} })); }
function video() { return new Blob([Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4])], { type: "video/webm" }); }
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
async function unlocked<T>(_name: string, task: () => Promise<T>): Promise<T> { return task(); }
function harness() {
  const values = new Map<string, string>(); const set = vi.fn(async (key: string, value: string) => { values.set(key, value); });
  const kv = { get: async (key: string) => values.get(key) ?? null, set, delete: async (key: string) => { values.delete(key); } };
  const fs = createStudioOpfsMemoryFileSystem(); const cas = createStudioOpfsAssetStore({ fs });
  const repository = createGeneratedVideoProviderRepository({ acquireMetadata: async () => kv, acquireAssets: async () => cas });
  const options = { scope, apiKey: "batch-unit-key-not-real", isCurrent: () => true, repository, withSubmissionLock: unlocked,
    probe: vi.fn(async () => ({ durationSec: 6, width: 320, height: 180, mimeType: "video/webm" as const })) };
  return { values, set, cas, fs, repository, options, manager: createGeneratedVideoProviderManager(options) };
}
async function jobs(h: ReturnType<typeof harness>) { return h.repository.list(scope); }
async function batchId(h: ReturnType<typeof harness>) { const id = (await jobs(h))[0]?.batch?.id; if (!id) throw new Error("배치 fixture 누락"); return id; }
beforeEach(() => {
  let sequence = 0; client.submit.mockReset().mockImplementation(async () => `batch-request-${++sequence}`);
  client.poll.mockReset().mockResolvedValue("queued"); client.cancel.mockReset().mockResolvedValue("cancel-requested"); client.download.mockReset().mockResolvedValue(video());
});
afterEach(() => { for (const receipt of pendingGeneratedVideoReceipts(scope)) releaseGeneratedVideoReceipt(receipt.reservation); vi.restoreAllMocks(); setGenerativeAiOn(true); });

describe("일괄 영상의 보관·제한·중단·복원", () => {
  it("모든5컷 원본을 보관한 뒤 첫 POST를 하고3개만 진행하며 완료 원본 검증 뒤 다음 컷을 접수한다", async () => {
    const h = harness(); client.submit.mockImplementation(async () => {
      const recorded = await jobs(h); expect(recorded).toHaveLength(5);
      for (const job of recorded) expect(await h.repository.loadSourceImage(job)).toBe(image);
      return `accepted-${client.submit.mock.calls.length}`;
    });
    await h.manager.startBatch(items());
    expect(client.submit).toHaveBeenCalledTimes(3); expect((await jobs(h)).map((job) => job.state)).toEqual(["queued", "queued", "queued", "prepared", "prepared"]);
    const first = (await jobs(h))[0]; if (!first) throw new Error("fixture 누락");
    client.poll.mockResolvedValueOnce("completed"); await h.manager.refresh(first.id);
    expect(client.submit).toHaveBeenCalledTimes(4); expect((await jobs(h))[0]?.state).toBe("completed");
    const completed = (await jobs(h))[0]; if (!completed) throw new Error("fixture 누락");
    await h.cas.sweep({ graceMs: 0 }); expect(new Uint8Array(await (await h.repository.loadArtifact(completed)).arrayBuffer())).toEqual(new Uint8Array(await video().arrayBuffer()));
    expect(await h.repository.loadSourceImage(completed)).toBe(image);
    expect([...h.values.values()].join("")).not.toContain(h.options.apiKey);
  });
  it("입력 오류·CAS quota·원장 quota·준비 중 선택 변경은 유료 POST를0회로 유지한다", async () => {
    const invalid = harness(); const bad = items(); const first = bad[0]; if (!first) throw new Error("fixture 누락");
    bad[4] = { sourceCutId: "bad", sourceLabel: "bad", input: { ...first.input, image: "data:image/svg+xml;base64,PHN2Zz4=" } };
    await invalid.manager.startBatch(bad); expect(await jobs(invalid)).toEqual([]);
    const source = harness(); vi.spyOn(source.repository, "saveSourceImage").mockRejectedValueOnce(new DOMException("CAS quota", "QuotaExceededError")); await source.manager.startBatch(items()); expect(await jobs(source)).toEqual([]);
    const metadata = harness(); metadata.set.mockRejectedValueOnce(new Error("SQLite quota")); await metadata.manager.startBatch(items()); expect(await jobs(metadata)).toEqual([]);
    const changed = harness(); let current = true;
    const save = changed.repository.saveSourceImage; vi.spyOn(changed.repository, "saveSourceImage").mockImplementation(async (...args) => { const ref = await save(...args); current = false; return ref; });
    await changed.manager.startBatch(items(), () => current); expect(await jobs(changed)).toEqual([]);
    expect(client.submit).not.toHaveBeenCalled();
  });
  it("첫 POST 직전 unknown 원장 readback 중 입력이 바뀌면 모든 준비 원본을 유지하고 접수하지 않는다", async () => {
    const h = harness(); let current = true; const upsert = h.repository.upsert;
    vi.spyOn(h.repository, "upsert").mockImplementation(async (selectedScope, job) => {
      await upsert(selectedScope, job);
      if (job.state === "submission-unknown") current = false;
    });
    await h.manager.startBatch(items(), () => current);
    expect(client.submit).not.toHaveBeenCalled();
    expect((await jobs(h)).map((job) => job.state)).toEqual(Array(5).fill("prepared"));
    for (const job of await jobs(h)) expect(await h.repository.loadSourceImage(job)).toBe(image);
    expect(h.manager.getSnapshot().activeBatchId).toBeNull();
    expect(h.manager.getSnapshot().error).toContain("접수 직전");
  });
  it("첫 유료 접수 뒤 입력 수정은 이미 동의한 불변 배치의 원본과 후속 접수를 바꾸지 않는다", async () => {
    const h = harness(); let current = true;
    client.submit.mockImplementation(async () => { current = false; return `immutable-${client.submit.mock.calls.length}`; });
    await h.manager.startBatch(items(), () => current);
    expect(client.submit).toHaveBeenCalledTimes(3);
    expect(client.submit.mock.calls.map(call => call[0].prompt)).toEqual(["카메라 이동 0", "카메라 이동 1", "카메라 이동 2"]);
    expect((await jobs(h)).map((job) => job.state)).toEqual(["queued", "queued", "queued", "prepared", "prepared"]);
  });
  it("접수 불명과 공급자 거절에서는 후속 컷을 멈추며 재진입·동일 입력은 재결제하지 않는다", async () => {
    const h = harness(); client.submit.mockRejectedValueOnce(new TypeError("connection lost")); await h.manager.startBatch(items());
    expect((await jobs(h)).map((job) => job.state)).toEqual(["submission-unknown", "prepared", "prepared", "prepared", "prepared"]);
    const restored = createGeneratedVideoProviderManager(h.options); await restored.initialize(); await restored.startBatch(items()); await restored.resumeBatch(await batchId(h), true);
    expect(client.submit).toHaveBeenCalledTimes(1); expect(restored.getSnapshot().error).toContain("자동 재접수");
    const rejected = harness(); client.submit.mockRejectedValueOnce(new GeneratedVideoProviderHttpError(429)); await rejected.manager.startBatch(items());
    expect((await jobs(rejected)).map((job) => job.state)).toEqual(["failed", "prepared", "prepared", "prepared", "prepared"]);
    expect(client.submit).toHaveBeenCalledTimes(2);
  });
  it("dispose 뒤 늦은 ID는 원래 원장에만 기록하고 다음 manager는 명시 재개 전까지 POST하지 않는다", async () => {
    const h = harness(); const accepted = deferred<string>(); client.submit.mockReturnValueOnce(accepted.promise);
    const pending = h.manager.startBatch(items()); await vi.waitFor(() => expect(client.submit).toHaveBeenCalledOnce());
    h.manager.dispose(); accepted.resolve("late-valid-id"); await pending;
    expect((await jobs(h))[0]?.providerRequestId).toBe("late-valid-id"); expect(client.submit).toHaveBeenCalledOnce();
    const restored = createGeneratedVideoProviderManager(h.options); await restored.initialize(); expect(client.submit).toHaveBeenCalledOnce();
    await restored.resumeBatch(await batchId(h), false); expect(client.submit).toHaveBeenCalledOnce();
    await restored.resumeBatch(await batchId(h), true); expect(client.submit).toHaveBeenCalledTimes(3);
    expect(await h.repository.list(JSON.stringify(["other-owner", "story-project", "fal:batch-key-fingerprint"]))).toEqual([]);
  });
  it("미접수 원본 하나가 손상되면 재개에서 다른 정상 컷도 새로 접수하지 않는다", async () => {
    const h = harness(); await h.manager.startBatch(items()); h.manager.dispose();
    const [stored] = await h.cas.list(); if (!stored) throw new Error("fixture 누락"); await h.fs.remove(stored.path);
    const restored = createGeneratedVideoProviderManager(h.options); await restored.initialize(); await restored.resumeBatch(await batchId(h), true);
    expect(client.submit).toHaveBeenCalledTimes(3); expect(restored.getSnapshot().error).toMatch(/손상|원본/);
  });
  it("접수 도중 배치 취소는 미접수부터 중단하고 뒤늦은 유효 ID를 보존한 뒤 취소한다", async () => {
    const h = harness(); const accepted = deferred<string>(); client.submit.mockReturnValueOnce(accepted.promise); client.cancel.mockResolvedValueOnce("cancelled");
    const pending = h.manager.startBatch(items()); await vi.waitFor(() => expect(client.submit).toHaveBeenCalledOnce());
    await h.manager.cancelBatch(await batchId(h)); expect((await jobs(h)).slice(1).every((job) => job.state === "cancelled")).toBe(true);
    accepted.resolve("late-to-cancel"); await pending;
    expect(client.submit).toHaveBeenCalledOnce(); expect(client.cancel).toHaveBeenCalledOnce();
    expect((await jobs(h))[0]).toMatchObject({ providerRequestId: "late-to-cancel", state: "cancelled" });
  });
  it("완료 원본은 배치 취소에서도 유지하고 취소 ACK는 확정 취소로 표시하지 않는다", async () => {
    const h = harness(); await h.manager.startBatch(items(3)); const first = (await jobs(h))[0]; if (!first) throw new Error("fixture 누락");
    client.poll.mockResolvedValueOnce("completed"); await h.manager.refresh(first.id); await h.manager.cancelBatch(await batchId(h));
    expect((await jobs(h)).map((job) => job.state)).toEqual(["completed", "cancel-requested", "cancel-requested"]);
    expect(client.cancel).toHaveBeenCalledTimes(2); expect(await h.manager.original(first.id)).not.toBeNull();
  });
  it("유효 ID 뒤 저장 실패 영수증은 현재 탭에 보관하고 동일 scope 재진입의 저장만 재시도한다", async () => {
    const h = harness(); const upsert = h.repository.upsert; let fail = true;
    vi.spyOn(h.repository, "upsert").mockImplementation(async (selectedScope, job) => { if (fail && job.providerRequestId) throw new Error("receipt quota"); return upsert(selectedScope, job); });
    await h.manager.startBatch(items()); expect(client.submit).toHaveBeenCalledOnce();
    expect(h.manager.getSnapshot().error).toContain("batch-request-1"); expect(pendingGeneratedVideoReceipts(scope)).toHaveLength(1);
    expect(pendingGeneratedVideoReceipts("other-scope")).toEqual([]);
    const recorded = (await jobs(h))[0]; if (!recorded) throw new Error("fixture 누락");
    await h.manager.recover(recorded.id, "veo", "different-receipt");
    expect(client.poll).not.toHaveBeenCalled(); expect(pendingGeneratedVideoReceipts(scope)[0]?.job.providerRequestId).toBe("batch-request-1");
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); expect(event.defaultPrevented).toBe(true);
    h.manager.dispose(); fail = false; const restored = createGeneratedVideoProviderManager(h.options); await restored.initialize();
    expect((await jobs(h))[0]?.providerRequestId).toBe("batch-request-1"); expect(pendingGeneratedVideoReceipts(scope)).toEqual([]); expect(client.submit).toHaveBeenCalledOnce();
  });
});

describe("생성형 AI를 꺼 두었을 때의 일괄 영상", () => {
  it("꺼져 있으면 준비 기록부터 만들지 않는다", async () => {
    const h = harness(); setGenerativeAiOn(false); await h.manager.startBatch(items());
    expect(client.submit).not.toHaveBeenCalled(); expect(await jobs(h)).toEqual([]); expect(await h.cas.list()).toEqual([]);
    expect(h.manager.getSnapshot()).toMatchObject({ activeBatchId: null, error: generativeAiOffMessage() });
  });
  it("접수하던 도중에 끄면 보내던 컷은 영수증까지 남기고 나머지는 준비 상태로 두었다가 다시 켠 뒤 이어서 접수한다", async () => {
    const h = harness();
    client.submit.mockImplementationOnce(async () => { setGenerativeAiOn(false); return "sent-before-off"; });
    await h.manager.startBatch(items());
    expect(client.submit).toHaveBeenCalledOnce();
    expect((await jobs(h)).map((job) => job.state)).toEqual(["queued", "prepared", "prepared", "prepared", "prepared"]);
    expect((await jobs(h))[0]?.providerRequestId).toBe("sent-before-off");
    expect(h.manager.getSnapshot().activeBatchId).toBeNull(); expect(h.manager.getSnapshot().error).toMatch(/꺼 두어서 남은 컷/u);

    await h.manager.resumeBatch(await batchId(h), true);
    expect(client.submit).toHaveBeenCalledOnce(); expect(h.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true); await h.manager.resumeBatch(await batchId(h), true);
    expect(client.submit).toHaveBeenCalledTimes(3);
    expect((await jobs(h)).map((job) => job.state)).toEqual(["queued", "queued", "queued", "prepared", "prepared"]);
  });
  it("보내는 길에서 막힌 컷도 준비 상태로 되돌린다", async () => {
    const h = harness();
    client.submit.mockImplementationOnce(async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); });
    await h.manager.startBatch(items());
    expect((await jobs(h)).map((job) => job.state)).toEqual(Array(5).fill("prepared"));
    expect(h.manager.getSnapshot().error).not.toContain("자동 재접수");
  });
  it("꺼져 있어도 끝난 컷의 원본은 받아 두고 다음 컷만 접수하지 않는다", async () => {
    const h = harness(); await h.manager.startBatch(items()); const first = (await jobs(h))[0]; if (!first) throw new Error("fixture 누락");
    setGenerativeAiOn(false); client.poll.mockResolvedValueOnce("completed"); await h.manager.refresh(first.id);
    expect((await jobs(h)).map((job) => job.state)).toEqual(["completed", "queued", "queued", "prepared", "prepared"]);
    expect(client.submit).toHaveBeenCalledTimes(3); expect(h.manager.getSnapshot().error).toMatch(/꺼 두어서 남은 컷/u);
    await h.manager.cancelBatch(await batchId(h)); expect(client.cancel).toHaveBeenCalledTimes(2);
  });
});
