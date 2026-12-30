// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { createNeuralLipSyncManager } from "./neural-lip-sync-manager";
import { createNeuralLipSyncRepository } from "./neural-lip-sync-repository";
import { NeuralLipSyncHttpError } from "./neural-lip-sync-provider";
import { pendingNeuralLipSyncReceipts, releaseNeuralLipSyncReceipt, reserveNeuralLipSyncReceipt } from "./neural-lip-sync-receipts";
import { neuralTestGate, neuralTestInput, neuralTestVideo, prepareNeuralTestInput } from "./neural-lip-sync-test-fixtures";

const client = vi.hoisted(() => ({ submit: vi.fn(), poll: vi.fn(), cancel: vi.fn(), download: vi.fn() }));
vi.mock("./neural-lip-sync-provider", async (original) => ({ ...await original<typeof import("./neural-lip-sync-provider")>(), submitNeuralLipSync: client.submit, pollNeuralLipSync: client.poll, cancelNeuralLipSync: client.cancel, downloadNeuralLipSync: client.download }));
async function unlocked<T>(_scope: string, task: () => Promise<T>): Promise<T> { return task(); }
const scope = "neural-owner:project";
function harness() {
  const values = new Map<string, string>(); const set = vi.fn(async (key: string, value: string) => { values.set(key, value); });
  const kv = { get: async (key: string) => values.get(key) ?? null, set, delete: async (key: string) => { values.delete(key); } };
  const cas = createStudioOpfsAssetStore({ fs: createStudioOpfsMemoryFileSystem() });
  const repository = createNeuralLipSyncRepository({ acquireMetadata: async () => kv, acquireAssets: async () => cas });
  const probe = vi.fn(async () => ({ durationSec: 0.1, width: 320, height: 180, mimeType: "video/webm" as const }));
  const readAudio = vi.fn(async (blob: Blob) => ({ blob, sampleRate: 48000, channels: [new Float32Array(4800)], durationSec: 0.1, timelineStartSec: 0 }));
  const options = { scope, apiKey: "not-a-real-key", isCurrent: () => true, repository, probe, readAudio, prepare: prepareNeuralTestInput, lock: unlocked };
  return { values, set, cas, repository, options, probe, readAudio, manager: createNeuralLipSyncManager(options) };
}
async function onlyJob(h: ReturnType<typeof harness>) { const [job] = await h.repository.list(scope); if (!job) throw new Error("작업 fixture가 없습니다."); return job; }
beforeEach(() => { client.submit.mockReset().mockResolvedValue("request-one"); client.poll.mockReset().mockResolvedValue("queued"); client.cancel.mockReset().mockResolvedValue("cancel-requested"); client.download.mockReset().mockResolvedValue(neuralTestVideo()); });
afterEach(() => { for (const entry of pendingNeuralLipSyncReceipts(scope)) releaseNeuralLipSyncReceipt(entry.reservation); vi.restoreAllMocks(); setGenerativeAiOn(true); });

describe("AI 립싱크 유료 접수·원본 보관의 실제 경합", () => {
  it("입력 세 원본과 미확정 원장 저장 후에만 한 번 POST한다", async () => {
    const h = harness();
    client.submit.mockImplementationOnce(async () => {
      const job = await onlyJob(h); expect(job.state).toBe("submission-unknown");
      for (const ref of Object.values(job.inputs)) expect((await h.cas.get(ref.hash, { verify: true }))?.length).toBe(ref.bytes);
      return "request-one";
    });
    await h.manager.start(neuralTestInput()); expect(client.submit).toHaveBeenCalledOnce(); expect((await onlyJob(h)).state).toBe("queued");
    await h.manager.start(neuralTestInput()); expect(client.submit).toHaveBeenCalledOnce();
    expect([...h.values.values()].join("")).not.toContain(h.options.apiKey);
  });
  it("원장 실패·준비 도중 입력 변경은 POST를 막고 기존 입력을 보존한다", async () => {
    const h = harness(); h.set.mockRejectedValueOnce(new Error("quota full")); await h.manager.start(neuralTestInput());
    expect(client.submit).not.toHaveBeenCalled(); expect(h.manager.getSnapshot().error).toBe("quota full");
    let inputCurrent = true; const put = h.repository.prepare.bind(h.repository);
    vi.spyOn(h.repository, "prepare").mockImplementation(async (...args) => { const job = await put(...args); inputCurrent = false; return job; });
    await h.manager.start(neuralTestInput(), () => inputCurrent);
    expect(client.submit).not.toHaveBeenCalled(); expect((await onlyJob(h)).state).toBe("failed");
    expect(h.manager.getSnapshot().error).toContain("그림·음성");
  });
  it("미확정 접수는 새 manager에서도 자동 재요청하지 않고 명시 ID 복구만 허용한다", async () => {
    const h = harness(); client.submit.mockRejectedValueOnce(new TypeError("network lost")); await h.manager.start(neuralTestInput());
    const job = await onlyJob(h); expect(job.state).toBe("submission-unknown");
    const next = createNeuralLipSyncManager(h.options); await next.initialize(); await next.start(neuralTestInput()); expect(client.submit).toHaveBeenCalledOnce();
    await next.recover(job.id, "recovered-request"); expect((await onlyJob(h)).providerRequestId).toBe("recovered-request"); expect(client.submit).toHaveBeenCalledOnce();
  });
  it("명확한 401 거절과 결과가 모호한 408을 구별한다", async () => {
    const denied = harness(); client.submit.mockRejectedValueOnce(new NeuralLipSyncHttpError(401)); await denied.manager.start(neuralTestInput()); expect((await onlyJob(denied)).state).toBe("failed");
    const timeout = harness(); client.submit.mockRejectedValueOnce(new NeuralLipSyncHttpError(408)); await timeout.manager.start(neuralTestInput()); expect((await onlyJob(timeout)).state).toBe("submission-unknown");
  });
  it("dispose·계정 전환 뒤 늦은 ID도 원래 범위에만 저장한다", async () => {
    const h = harness(); let current = true; const gate = neuralTestGate<string>(); client.submit.mockReturnValueOnce(gate.promise);
    const manager = createNeuralLipSyncManager({ ...h.options, isCurrent: () => current }); const pending = manager.start(neuralTestInput());
    await vi.waitFor(() => expect(client.submit).toHaveBeenCalledOnce()); const before = manager.getSnapshot();
    current = false; manager.dispose(); gate.resolve("late-request"); await pending;
    expect((await onlyJob(h)).providerRequestId).toBe("late-request"); expect(manager.getSnapshot()).toBe(before);
    expect(await h.repository.list("different-owner:project")).toEqual([]);
  });
  it("유효 ID의 SQLite 실패를 메모리 영수증으로 보존하고 재진입에서 저장만 재시도한다", async () => {
    const h = harness(); const gate = neuralTestGate<string>(); client.submit.mockReturnValueOnce(gate.promise);
    const pending = h.manager.start(neuralTestInput()); await vi.waitFor(() => expect(client.submit).toHaveBeenCalledOnce());
    h.set.mockRejectedValue(new Error("disk full")); gate.resolve("received-but-unsaved"); await pending;
    const job = await onlyJob(h); expect(job.state).toBe("submission-unknown"); expect(h.manager.getSnapshot().unsavedReceipts).toEqual([{ id: job.id, requestId: "received-but-unsaved" }]);
    const unload = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(unload); expect(unload.defaultPrevented).toBe(true);
    const polls = client.poll.mock.calls.length; await h.manager.recover(job.id, "wrong-request"); expect(client.poll).toHaveBeenCalledTimes(polls);
    h.manager.dispose(); h.set.mockImplementation(async (key, value) => { h.values.set(key, value); });
    const next = createNeuralLipSyncManager(h.options); await next.initialize();
    expect((await onlyJob(h)).providerRequestId).toBe("received-but-unsaved"); expect(next.getSnapshot().unsavedReceipts).toEqual([]); expect(client.submit).toHaveBeenCalledOnce();
  });
  it("대기 중지 뒤 접수 미확정 취소 의사를 기록하고 늦은 ID에 실제 취소를 요청한다", async () => {
    const h = harness(); const gate = neuralTestGate<string>(); client.submit.mockReturnValueOnce(gate.promise);
    const pending = h.manager.start(neuralTestInput()); await vi.waitFor(() => expect(client.submit).toHaveBeenCalledOnce());
    const deps: { signal: AbortSignal } = client.submit.mock.calls[0]?.[2]; h.manager.stopWaiting(); expect(deps.signal.aborted).toBe(false);
    const job = await onlyJob(h); await h.manager.cancel(job.id); expect((await onlyJob(h)).cancelIntent).toBe(true);
    gate.resolve("late-request"); await pending; expect(client.cancel).toHaveBeenCalledOnce(); expect((await onlyJob(h)).state).toBe("cancel-requested");
    client.poll.mockResolvedValueOnce("cancelled"); await h.manager.refresh(job.id); expect((await onlyJob(h)).state).toBe("cancelled"); expect(client.download).not.toHaveBeenCalled();
  });
  it("실제 음성·길이 검증 실패를 완료로 바꾸지 않고 CAS 검증 이후에만 원본을 연다", async () => {
    const h = harness(); await h.manager.start(neuralTestInput()); const job = await onlyJob(h); client.poll.mockResolvedValue("completed");
    h.readAudio.mockRejectedValueOnce(new Error("no audio")); await h.manager.refresh(job.id); expect((await onlyJob(h)).artifact).toBeUndefined();
    h.probe.mockResolvedValueOnce({ durationSec: 5, width: 320, height: 180, mimeType: "video/webm" }); await h.manager.refresh(job.id); expect((await onlyJob(h)).state).toBe("queued");
    const complete = vi.spyOn(h.repository, "complete").mockRejectedValueOnce(new Error("CAS quota")); await h.manager.refresh(job.id); expect((await onlyJob(h)).artifact).toBeUndefined(); complete.mockRestore();
    await h.manager.refresh(job.id); expect((await onlyJob(h)).state).toBe("completed");
    const original = await h.manager.original(job.id); expect(original?.blob.size).toBe(neuralTestVideo().size); expect(original?.name).toContain(".webm");
    expect(original?.provenance).toMatchObject({ schemaVersion: 1, origin: "ai-generated", provider: "fal", model: "fal-ai/kling-video/ai-avatar/v2/standard", inputFingerprint: job.fingerprint, sourceSha256: (await onlyJob(h)).artifact?.hash.slice(7) });
    expect(original?.provenance.generatedAtIso).toBeUndefined();
  });
  it("다운로드 대기 중 화면을 중단하면 늦은 원본을 채택하지 않는다", async () => {
    const h = harness(); await h.manager.start(neuralTestInput()); const job = await onlyJob(h); client.poll.mockResolvedValueOnce("completed");
    const gate = neuralTestGate<Blob>(); client.download.mockReturnValueOnce(gate.promise); const complete = vi.spyOn(h.repository, "complete");
    const pending = h.manager.refresh(job.id); await vi.waitFor(() => expect(client.download).toHaveBeenCalledOnce()); h.manager.stopWaiting(); gate.resolve(neuralTestVideo()); await pending;
    expect(complete).not.toHaveBeenCalled(); expect((await onlyJob(h)).artifact).toBeUndefined();
  });
  it("영수증 64개 예약 한도와 token 경계는 미저장 기록을 퇴거시키지 않는다", () => {
    const reservations = Array.from({ length: 64 }, (_, index) => reserveNeuralLipSyncReceipt("bounded", "job-" + index));
    try {
      expect(() => reserveNeuralLipSyncReceipt("bounded", "overflow")).toThrow("저장 대기");
      const first = reservations[0]; if (!first) throw new Error("예약 fixture가 없습니다.");
      releaseNeuralLipSyncReceipt({ key: first.key, token: Symbol() }); expect(() => reserveNeuralLipSyncReceipt("bounded", "overflow")).toThrow();
    } finally { for (const reservation of reservations) releaseNeuralLipSyncReceipt(reservation); }
    const fresh = reserveNeuralLipSyncReceipt("bounded", "fresh"); releaseNeuralLipSyncReceipt(fresh);
  });
});

describe("생성형 AI를 꺼 두었을 때의 AI 립싱크", () => {
  it("입력을 준비하거나 기록하지 않고 접수하지 않으며, 다시 켜면 시작한다", async () => {
    const h = harness(); const prepare = vi.fn(prepareNeuralTestInput); const manager = createNeuralLipSyncManager({ ...h.options, prepare });
    setGenerativeAiOn(false); await manager.start(neuralTestInput());
    expect(prepare).not.toHaveBeenCalled(); expect(client.submit).not.toHaveBeenCalled(); expect(await h.repository.list(scope)).toEqual([]);
    expect(manager.getSnapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true); await manager.start(neuralTestInput()); expect((await onlyJob(h)).state).toBe("queued");
  });
  it("기록한 뒤 보내기 직전에 끄거나 보내는 길에서 막히면 «미확정»으로 남기지 않는다", async () => {
    const h = harness(); const upsert = h.repository.upsert.bind(h.repository);
    vi.spyOn(h.repository, "upsert").mockImplementation(async (job) => { const saved = await upsert(job); if (job.state === "submission-unknown") setGenerativeAiOn(false); return saved; });
    await h.manager.start(neuralTestInput()); expect(client.submit).not.toHaveBeenCalled(); expect((await onlyJob(h)).state).toBe("failed");
    expect(h.manager.getSnapshot().error).toBe(generativeAiOffMessage()); setGenerativeAiOn(true);
    const blocked = harness(); client.submit.mockImplementationOnce(async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); });
    await blocked.manager.start(neuralTestInput()); expect((await onlyJob(blocked)).state).toBe("failed"); expect(blocked.manager.getSnapshot().error).toBe(generativeAiOffMessage());
  });
  it("이미 접수한 작업은 꺼도 조회하고 취소할 수 있다", async () => {
    const h = harness(); await h.manager.start(neuralTestInput()); const job = await onlyJob(h); setGenerativeAiOn(false);
    await h.manager.cancel(job.id); expect(client.cancel).toHaveBeenCalledOnce();
    client.poll.mockResolvedValueOnce("completed"); await h.manager.refresh(job.id); expect((await onlyJob(h)).state).toBe("completed");
  });
});
