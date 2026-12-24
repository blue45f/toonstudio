// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { createStoryDurableImageManager, storyDurableClient } from "./story-durable-image-manager";
import { buildStoryDurablePlan } from "./story-durable-image-plan";
import { applyStoryDurableResults } from "./story-durable-image-results";
import { createStoryDurableStorage, type StoryDurableReceipt, type StoryDurableStorage } from "./story-durable-image-storage";
import { PersonalInferenceError, type PersonalInferenceJob } from "../../ai/personal-inference-client";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";

const disk = vi.hoisted(() => ({ data: new Map<string, string>(), fail: false }));
vi.mock("../studio-planning-document-store", () => ({ withPlanningDocument: async (_namespace: string, key: string, update: (store: { get: (name: string) => Promise<string | null>; set: (name: string, raw: string) => Promise<void> }, raw: string | null) => unknown) => update({ get: async (name) => disk.data.get(name) ?? null, set: async (name, raw) => { if (disk.fail) throw new Error("disk full"); disk.data.set(name, raw); } }, disk.data.get(key) ?? null) }));
const SCOPE = "a".repeat(64);
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";
const image: StoryCutImage = { dataUrl: PNG, width: 1, height: 1, model: "test-raster", prompt: "fixture", createdAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: "test" };
function job(state: PersonalInferenceJob["state"] = "queued"): PersonalInferenceJob { return { id: "b".repeat(32), mode: "storyboard-images", state, progress: state === "succeeded" ? 100 : 0, stage: state, error: null, artifacts: [] }; }
function fixture(storage: StoryDurableStorage = createStoryDurableStorage(SCOPE, "p")) {
  let current = createPlotrDocumentFromTemplate("p", "rofan"); let ownerMatches = true;
  const client: typeof storyDurableClient = { ...storyDurableClient,
    capabilities: vi.fn(async () => ({ enabled: true, engines: { "storyboard-images": { configured: true, model: "test adapter", validation: "fixture only" } } })),
    upload: vi.fn(async () => "c".repeat(32)), submit: vi.fn(async () => job()), lookup: vi.fn(async () => job()), cancel: vi.fn(async () => job("cancelled")),
    results: vi.fn<typeof storyDurableClient.results>(async (receipt) => ({ images: new Map<string, StoryCutImage>(receipt.targets.map((target) => [target.id, { ...image, provider: "personal-runtime", inputFingerprint: receipt.inputKey }])), files: {} })),
  };
  const apply = vi.fn<(next: PlotrDocumentState, guard?: () => boolean) => boolean | void | Promise<boolean | void>>((next) => { current = next; });
  const create = () => createStoryDurableImageManager({ scope: SCOPE, projectId: "p", storage, current: () => ownerMatches, read: () => current, apply, client });
  return { client, apply, storage, create, manager: create(), read: () => current, edit: () => { current = { ...current, title: "새로운 편집" }; }, ownerChanged: () => { ownerMatches = false; } };
}
beforeEach(() => { disk.data.clear(); disk.fail = false; localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { setGenerativeAiOn(true); });

describe("서버 이미지 생성 요청과 재접속 복구", () => {
  it("24컷 다음 배치와 소재 선행·모든 참조를 보존하며 초과 참조는 거절한다", () => {
    const document = createPlotrDocumentFromTemplate("p", "rofan");
    const many = { ...document, cuts: Array.from({ length: 26 }, (_, index) => ({ ...document.cuts[0], id: `cut-${index}`, orderIndex: index })) };
    const first = buildStoryDurablePlan(many, 42);
    expect(first.targets.filter((target) => target.kind === "cut")).toHaveLength(24);
    const lastAsset = first.request.items.findLastIndex((item) => item.kind === "asset");
    expect(first.request.items.slice(0, lastAsset + 1).every((item) => item.kind === "asset")).toBe(true);
    const next = buildStoryDurablePlan({ ...many, cuts: many.cuts.map((cut, index) => index < 24 ? { ...cut, generatedImage: image } : cut) }, 42);
    expect(next.targets.filter((target) => target.kind === "cut").map((target) => target.targetId)).toEqual(["cut-24", "cut-25"]);
    const assets = Array.from({ length: 9 }, (_, index) => ({ ...document.assets[0], id: `a-${index}`, referenceImageDataUrl: PNG }));
    expect(() => buildStoryDurablePlan({ ...document, assets, cuts: [{ ...document.cuts[0], referencedAssetIds: assets.map((asset) => asset.id) }] })).toThrow("참조 8장");
  });
  it("기기 기록 실패 시 GPU 제출을 하지 않으며 빠른 중복 클릭도 한 번만 접수한다", async () => {
    const f = fixture(); disk.fail = true;
    await f.manager.submit(); expect(f.client.submit).not.toHaveBeenCalled();
    expect(f.manager.getSnapshot().error).toContain("disk full");
    disk.fail = false;
    await Promise.all([f.manager.submit(), f.manager.submit()]);
    expect(f.client.submit).toHaveBeenCalledTimes(1);
    const saved = await f.storage.read(); expect(saved).toHaveLength(1); expect(saved[0].job?.id).toBe(job().id);
  });
  it("응답이 끊겨도 저장된 같은 키로 조회해 복원하며 재마운트가 생성하지 않는다", async () => {
    const f = fixture(); vi.mocked(f.client.submit).mockRejectedValueOnce(new TypeError("response lost"));
    await f.manager.submit();
    const receipt = (await f.storage.read())[0]; expect(receipt.job).toBeNull();
    f.manager.dispose(); const reopened = f.create(); await reopened.load();
    await reopened.refresh(receipt.id);
    expect(reopened.getSnapshot().receipts[0].job?.id).toBe(job().id);
    expect(f.client.submit).toHaveBeenCalledTimes(1);
    expect(f.client.lookup).toHaveBeenCalledWith(receipt.id, expect.any(AbortSignal), SCOPE);
  });
  it("명시적 재전송도 기존 작업부터 조회하고 저장한 payload와 key를 재사용한다", async () => {
    const f = fixture(); vi.mocked(f.client.submit).mockRejectedValueOnce(new TypeError("lost"));
    vi.mocked(f.client.lookup).mockResolvedValue(null);
    await f.manager.submit(); const receipt = (await f.storage.read())[0];
    await f.manager.retrySubmission(receipt.id);
    const calls = vi.mocked(f.client.submit).mock.calls;
    expect(calls).toHaveLength(2); expect(calls[0][0]).toEqual(calls[1][0]); expect(calls[0][1]).toBe(calls[1][1]);
    await f.manager.retrySubmission(receipt.id); expect(f.client.submit).toHaveBeenCalledTimes(2);
  });
  it("서버의 명시적 거절은 미확인 접수와 구분하고 실패 기록을 안전하게 지울 수 있다", async () => {
    const f = fixture(); vi.mocked(f.client.submit).mockRejectedValueOnce(new PersonalInferenceError("request_rejected", "queue full", { httpStatus: 429, admissionRejected: true }));
    await f.manager.submit(); const receipt = (await f.storage.read())[0];
    expect(receipt.submission).toBe("rejected");
    await f.manager.forget(receipt.id); expect(await f.storage.read()).toEqual([]);
  });
  it("서버 작업 취소를 실제 응답으로 확인하고 미확인 작업을 취소 완료로 바꾸지 않는다", async () => {
    const f = fixture(); await f.manager.submit(); const receipt = (await f.storage.read())[0];
    vi.mocked(f.client.lookup).mockResolvedValueOnce(null);
    await f.manager.cancel(receipt.id); expect(f.client.cancel).not.toHaveBeenCalled(); expect((await f.storage.read())[0].job?.state).toBe("queued");
    await f.manager.cancel(receipt.id); expect((await f.storage.read())[0].job?.state).toBe("cancelled");
  });
  it("생성 중 원고가 바뀌면 자동 덮어쓰지 않고 원본 결과를 남긴다", async () => {
    const f = fixture(); await f.manager.submit(); const receipt = (await f.storage.read())[0];
    vi.mocked(f.client.lookup).mockResolvedValueOnce(job("succeeded")); await f.manager.refresh(receipt.id);
    f.edit(); await f.manager.apply(receipt.id);
    expect(f.apply).not.toHaveBeenCalled(); expect(f.manager.getSnapshot().error).toContain("원고가 바뀌었어요");
    expect((await f.storage.read())[0].job?.state).toBe("succeeded");
  });
  it("계정 변경과 취소·재활성화 뒤 늦게 온 결과는 원고에 적용하지 않는다", async () => {
    const f = fixture(); await f.manager.submit(); const receipt = (await f.storage.read())[0];
    let release: (value: Awaited<ReturnType<typeof storyDurableClient.results>>) => void = () => {};
    vi.mocked(f.client.results).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = f.manager.apply(receipt.id); f.manager.dispose(); f.manager.activate();
    release({ images: new Map(receipt.targets.map((target) => [target.id, image])), files: {} }); await pending;
    expect(f.apply).not.toHaveBeenCalled();
    f.ownerChanged(); await f.manager.apply(receipt.id); expect(f.apply).not.toHaveBeenCalled();
  });
  it("완료 이미지가 누락되면 원고 전체를 보존하고 정상 결과는 대상에만 적용한다", async () => {
    const f = fixture(); await f.manager.submit(); const receipt = (await f.storage.read())[0];
    expect(() => applyStoryDurableResults(f.read(), receipt, { images: new Map(), files: {} })).toThrow();
    const source = f.read(); const result = applyStoryDurableResults(source, receipt, { images: new Map(receipt.targets.map((target) => [target.id, image])), files: {} });
    expect(source.cuts[0].generatedImage).toBeUndefined(); expect(result.cuts.every((cut) => cut.generatedImage === image)).toBe(true);
    expect(result.rawScript).toBe(source.rawScript); expect(result.cuts[0].dialogues).toEqual(source.cuts[0].dialogues);
  });

  it("프록시 503은 확정 거절로 처리하지 않고 같은 요청 복구 기록을 유지한다", async () => {
    const f = fixture(); vi.mocked(f.client.submit).mockRejectedValueOnce(new PersonalInferenceError("request_rejected", "gateway unavailable", { httpStatus: 503 }));
    await f.manager.submit(); const receipt = (await f.storage.read())[0];
    expect(receipt.submission).toBe("prepared"); await f.manager.forget(receipt.id); expect(await f.storage.read()).toHaveLength(1);
    await f.manager.submit(); expect(f.client.submit).toHaveBeenCalledTimes(1);
  });
  it("반영 기록이 있어도 원고 저장이 유실되면 원본으로 다시 적용할 수 있다", async () => {
    const f = fixture(); await f.manager.submit(); const receipt = (await f.storage.read())[0];
    await f.storage.write({ ...receipt, job: job("succeeded"), applied: true });
    const reopened = f.create(); await reopened.load(); await reopened.apply(receipt.id);
    expect(f.apply).toHaveBeenCalledTimes(1); expect(f.read().cuts.every((cut) => cut.generatedImage)).toBe(true);
  });
  it("응답 없는 취소 연결도 즉시 중지하고 늦은 결과를 버린다", async () => {
    const f = fixture(); await f.manager.submit(); const receipt = (await f.storage.read())[0];
    let release: (value: PersonalInferenceJob) => void = () => {};
    vi.mocked(f.client.cancel).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = f.manager.cancel(receipt.id);
    await vi.waitFor(() => expect(f.client.cancel).toHaveBeenCalledTimes(1));
    f.manager.stopTransfer(); expect(f.manager.getSnapshot().busy).toBe(false);
    release(job("cancelled")); await pending;
    expect((await f.storage.read())[0].job?.state).toBe("queued");
  });
  it("손상되거나 다른 계정의 저장 기록은 덮어쓰지 않는다", async () => {
    const f = fixture(); await f.manager.submit(); const [key, raw] = [...disk.data.entries()][0];
    const entries: StoryDurableReceipt[] = JSON.parse(raw); entries[0].scope = "d".repeat(64); const damaged = JSON.stringify(entries); disk.data.set(key, damaged);
    await expect(f.storage.read()).rejects.toThrow();
    await expect(f.storage.write(entries[0])).rejects.toThrow(); expect(disk.data.get(key)).toBe(damaged);
  });
});

function delayedStoryApply<Value>() {
  let resolve: (value: Value) => void = () => { throw new Error("반영 Promise가 준비되지 않았어요."); };
  const promise = new Promise<Value>((accept) => { resolve = accept; }); return { promise, resolve };
}
async function completedStoryReceipt(value: ReturnType<typeof fixture>): Promise<StoryDurableReceipt> {
  await value.manager.submit(); const pending = (await value.storage.read())[0]; if (!pending) throw new Error("접수 기록 fixture가 필요해요.");
  vi.mocked(value.client.lookup).mockResolvedValueOnce(job("succeeded")); await value.manager.refresh(pending.id);
  const complete = (await value.storage.read()).find((entry) => entry.id === pending.id); if (!complete) throw new Error("완료 기록 fixture가 필요해요."); return complete;
}

describe("서버 이미지 반영의 비동기 원본 보관 경계", () => {
  it.each(["false", "throw"])("archive의 async %s는 현재 원본과 완료 결과를 보존하고 applied:false를 유지한다", async (failure) => {
    const f = fixture(); const receipt = await completedStoryReceipt(f); const original = f.read();
    const gate = delayedStoryApply<boolean>();
    f.apply.mockImplementationOnce(async (_next, guard) => {
      await gate.promise; expect(guard?.()).toBe(true);
      if (failure === "throw") throw new Error("archive quota fixture"); return false;
    });
    const pending = f.manager.apply(receipt.id);
    await vi.waitFor(() => expect(f.apply).toHaveBeenCalledOnce());
    expect(f.manager.getSnapshot().busy).toBe(true); expect((await f.storage.read())[0]?.applied).toBe(false);
    expect(f.read()).toBe(original); expect(f.manager.getSnapshot().message).not.toContain("반영했어요");
    gate.resolve(false); expect(await pending).toBeNull();
    expect(f.read()).toBe(original); expect((await f.storage.read())[0]).toEqual(receipt);
    expect((await f.storage.read())[0]?.job?.state).toBe("succeeded"); expect(f.manager.getSnapshot().busy).toBe(false);
    expect(f.manager.getSnapshot().error).toContain(failure === "throw" ? "archive quota fixture" : "보관하지 못해");
  });

  it("Promise<void> 반영도 완료까지 기다린 뒤에만 원고와 applied 영수증을 갱신한다", async () => {
    const f = fixture(); const receipt = await completedStoryReceipt(f); const original = f.read();
    const applyNow = f.apply.getMockImplementation(); if (!applyNow) throw new Error("원고 commit fixture가 필요해요.");
    const gate = delayedStoryApply<void>();
    f.apply.mockImplementationOnce(async (next, guard) => { await gate.promise; if (guard?.() === false) return false; await applyNow(next, guard); });
    const pending = f.manager.apply(receipt.id); await vi.waitFor(() => expect(f.apply).toHaveBeenCalledOnce());
    expect(f.read()).toBe(original); expect((await f.storage.read())[0]?.applied).toBe(false); expect(f.manager.getSnapshot().busy).toBe(true);
    gate.resolve(undefined); await pending;
    expect(f.read().cuts.every((cut) => cut.generatedImage)).toBe(true); expect((await f.storage.read())[0]?.applied).toBe(true);
    expect(f.manager.getSnapshot().busy).toBe(false); expect(f.manager.getSnapshot().error).toBeNull(); expect(f.manager.getSnapshot().message).toContain("반영했어요");
  });

  it.each(["stop-transfer", "dispose-activate", "owner"])("archive await 중 %s 뒤 guard는 false이며 원고·applied 기록을 바꾸지 않는다", async (change) => {
    const f = fixture(); const receipt = await completedStoryReceipt(f); const original = f.read();
    const applyNow = f.apply.getMockImplementation(); if (!applyNow) throw new Error("원고 commit fixture가 필요해요.");
    const gate = delayedStoryApply<void>(); const decisions: boolean[] = [];
    f.apply.mockImplementationOnce(async (next, guard) => {
      await gate.promise; const allowed = guard?.() !== false; decisions.push(allowed);
      if (!allowed) return false; await applyNow(next, guard); return true;
    });
    const pending = f.manager.apply(receipt.id); await vi.waitFor(() => expect(f.apply).toHaveBeenCalledOnce());
    const guard = f.apply.mock.calls[0]?.[1]; expect(guard).toBeTypeOf("function"); expect(guard?.()).toBe(true);
    if (change === "stop-transfer") f.manager.stopTransfer();
    else if (change === "dispose-activate") { f.manager.dispose(); f.manager.activate(); }
    else f.ownerChanged();
    expect(guard?.()).toBe(false); gate.resolve(undefined); expect(await pending).toBeNull();
    expect(decisions).toEqual([false]); expect(f.read()).toBe(original); expect((await f.storage.read())[0]).toEqual(receipt);
    expect(f.manager.getSnapshot().error).toBeNull();
    if (change !== "owner") expect(f.manager.getSnapshot().busy).toBe(false);
  });
});

describe("생성형 AI를 꺼 두었을 때의 서버 이미지 생성", () => {
  it("참조를 올리지도 기록하지도 않고, 다시 켜면 시작한다", async () => {
    const f = fixture(); setGenerativeAiOn(false); await f.manager.submit();
    expect(f.client.capabilities).not.toHaveBeenCalled(); expect(f.client.upload).not.toHaveBeenCalled(); expect(f.client.submit).not.toHaveBeenCalled();
    expect(await f.storage.read()).toEqual([]); expect(f.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true); await f.manager.submit(); expect((await f.storage.read())[0]?.submission).toBe("accepted");
  });
  it("기록한 뒤 보내기 전에 끄거나 보내는 길에서 막히면 새 작업을 막는 «준비» 기록으로 남기지 않는다", async () => {
    const storage = createStoryDurableStorage(SCOPE, "p");
    const f = fixture({ ...storage, write: async (receipt) => { const saved = await storage.write(receipt); if (receipt.submission === "prepared") setGenerativeAiOn(false); return saved; } });
    await f.manager.submit(); expect(f.client.submit).not.toHaveBeenCalled(); expect((await storage.read())[0]?.submission).toBe("rejected");
    expect(f.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    disk.data.clear(); setGenerativeAiOn(true); const blocked = fixture();
    vi.mocked(blocked.client.submit).mockImplementationOnce(async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); });
    await blocked.manager.submit(); expect((await blocked.storage.read())[0]?.submission).toBe("rejected");
    setGenerativeAiOn(true); await blocked.manager.submit(); expect(blocked.client.submit).toHaveBeenCalledTimes(2);
  });
  it("재전송은 막고, 접수된 작업의 확인·취소·내려받기는 꺼도 된다", async () => {
    const f = fixture(); vi.mocked(f.client.submit).mockRejectedValueOnce(new TypeError("lost")); await f.manager.submit(); const receipt = (await f.storage.read())[0];
    if (!receipt) throw new Error("fixture"); setGenerativeAiOn(false); vi.mocked(f.client.lookup).mockResolvedValueOnce(null);
    await f.manager.retrySubmission(receipt.id); expect(f.client.submit).toHaveBeenCalledOnce(); expect((await f.storage.read())[0]).toEqual(receipt);
    await f.manager.refresh(receipt.id); expect((await f.storage.read())[0]?.job?.id).toBe(job().id);
    await f.manager.cancel(receipt.id); expect(f.client.cancel).toHaveBeenCalledOnce();
  });
});
