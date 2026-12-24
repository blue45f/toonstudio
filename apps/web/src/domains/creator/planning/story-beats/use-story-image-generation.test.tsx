// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { useStoryImageGeneration } from "./use-story-image-generation";
import type { StoryImageGenerator, StoryImageRequest } from "./story-image-generation";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const output = (request: StoryImageRequest): StoryCutImage => ({ dataUrl: png, width: 1, height: 1, model: "mock-provider", prompt: request.prompt, inputFingerprint: request.inputFingerprint, createdAtIso: "2026-12-09T00:00:00.000Z" });
function fixture(count = 2, assets = false): PlotrDocumentState {
  const doc = createPlotrDocumentFromTemplate("p", "rofan"); const first = doc.cuts[0]; if (!first) throw new Error("fixture");
  return { ...doc, assets: assets ? doc.assets : [], cuts: Array.from({ length: count }, (_, i) => ({ ...first, id: `c${i}`, orderIndex: i, referencedAssetIds: assets ? first.referencedAssetIds : [] })) };
}
function sceneFixture(): PlotrDocumentState {
  const document = fixture(4);
  const station = { id: "station", boardId: document.spatialBoard.rootBoardId, kind: "scene-card" as const,
    titleKo: "기차역", bodyKo: "", x: 0, y: 0, width: 160, height: 100, tags: [] };
  return { ...document,
    spatialBoard: { ...document.spatialBoard, nodes: [station, { ...station, id: "square" }] },
    cuts: document.cuts.map((cut, idx) => ({ ...cut, productionSceneId: idx < 2 ? "station" : "square" })),
  };
}
function harness(document: PlotrDocumentState, engine?: StoryImageGenerator) {
  const generate = vi.fn(async (request: StoryImageRequest) => output(request));
  const generator = engine ?? { configurationKey: () => "test-config", generate };
  const hook = renderHook(() => {
    const [doc, setDoc] = useState(document); const [readOnly, setReadOnly] = useState(false);
    return { doc, setDoc, setReadOnly, ...useStoryImageGeneration({ document: doc, onChange: (next) => setDoc(next), generator, readOnly }) };
  });
  return { ...hook, generate };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("not initialized"); };
  const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve };
}
afterEach(() => { cleanup(); act(() => { setGenerativeAiOn(true); }); });

describe("컷 생성의 완료·취소·편집 보존", () => {
  it("24개의 빈 컷을 생성하고 다음 배치는 남은 컷만 이어 처리한다", async () => {
    const doc = fixture(27); const first = doc.cuts[0]; if (!first) throw new Error("fixture");
    const existing = { ...output({ kind: "cut", targetId: first.id, projectId: "p", prompt: "saved", references: [], inputFingerprint: "saved" }), dataUrl: png };
    const hook = harness({ ...doc, cuts: doc.cuts.map((cut, i) => i === 0 ? { ...cut, renderReady: false, generatedImage: existing } : cut) });
    await act(() => hook.result.current.generateAll());
    expect(hook.generate).toHaveBeenCalledTimes(24); expect(hook.result.current.doc.cuts.filter((cut) => cut.generatedImage)).toHaveLength(25);
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toEqual(existing);
    await act(() => hook.result.current.generateAll()); expect(hook.generate).toHaveBeenCalledTimes(26);
    expect(hook.result.current.doc.cuts.every((cut) => cut.generatedImage)).toBe(true);
  });
  it("선택된 빈 컷만 문서 순서로 처리하고 다른 컷과 이미지를 보존한다", async () => {
    const doc = fixture(5);
    const original = output({ kind: "cut", targetId: "c1", projectId: "p", prompt: "사용자 원본", references: [], inputFingerprint: "source" });
    const hook = harness({
      ...doc, artStyle: { ...doc.artStyle, referenceImages: [png] },
      cuts: doc.cuts.map((cut) => cut.id === "c1" ? { ...cut, generatedImage: original } : cut),
    });
    await act(() => hook.result.current.generateEmptyCuts(["c4", "missing", "c2", "c2", "c1"]));
    expect(hook.generate.mock.calls.map(([request]) => request.targetId)).toEqual(["c2", "c4"]);
    for (const [request] of hook.generate.mock.calls) {
      expect(request.references.filter((reference) => reference.role === "style")).toEqual([
        expect.objectContaining({ referenceId: "style-0", dataUrl: png }),
      ]);
    }
    expect(hook.result.current.doc.cuts[1]?.generatedImage).toEqual(original);
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeUndefined();
    expect(hook.result.current.doc.cuts[3]?.generatedImage).toBeUndefined();
  });

  it("실패 뒤 사용자가 채운 컷은 재시도로 덮어쓰지 않는다", async () => {
    const generate = vi.fn(async (_request: StoryImageRequest): Promise<StoryCutImage> => {
      throw new Error("Provider unavailable");
    });
    const hook = harness(fixture(), { configurationKey: () => "config", generate });
    await act(() => hook.result.current.generateEmptyCuts(["c0"]));
    const original = output({ kind: "cut", targetId: "c0", projectId: "p", prompt: "사용자 원본", references: [], inputFingerprint: "source" });
    act(() => hook.result.current.setDoc((doc) => ({
      ...doc, cuts: doc.cuts.map((cut) => cut.id === "c0" ? { ...cut, generatedImage: original } : cut),
    })));
    await act(() => hook.result.current.retryFailed());
    expect(generate).toHaveBeenCalledTimes(1);
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toEqual(original);
  });

  it("장면 배치가 해당 장면의 빈 컷에만 작업을 만들고 다른 장면은 보존한다", async () => {
    const hook = harness(sceneFixture());
    await act(() => hook.result.current.generateScene("station"));
    expect(hook.generate.mock.calls.map(([request]) => request.targetId)).toEqual(["c0", "c1"]);
    expect(hook.result.current.doc.cuts.filter((cut) => cut.generatedImage).map((cut) => cut.id)).toEqual(["c0", "c1"]);
    await act(() => hook.result.current.generateScene("unknown"));
    expect(hook.generate).toHaveBeenCalledTimes(2);
  });

  it("장면 연결이 바뀌면 늦게 도착한 컷을 붙이지 않고 재시도도 하지 않는다", async () => {
    const old = deferred<StoryCutImage>();
    let pending: StoryImageRequest | undefined;
    const generate = vi.fn(async (request: StoryImageRequest) => {
      if (request.targetId === "c0") { pending = request; return old.promise; }
      return output(request);
    });
    const hook = harness(sceneFixture(), { configurationKey: () => "config", generate });
    let playing = Promise.resolve();
    act(() => { playing = hook.result.current.generateScene("station"); });
    await waitFor(() => expect(pending).toBeDefined());
    act(() => hook.result.current.setDoc((doc) => ({
      ...doc, cuts: doc.cuts.map((cut) => cut.id === "c0" ? { ...cut, productionSceneId: "square" } : cut),
    })));
    const request = pending;
    if (!request) throw new Error("missing request");
    await act(async () => { old.resolve(output(request)); await playing; });
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeUndefined();
    expect(hook.result.current.status.jobs.find((job) => job.id === "c0")?.state).toBe("failed");
    await act(() => hook.result.current.retryFailed());
    expect(generate.mock.calls.filter(([argument]) => argument.targetId === "c0")).toHaveLength(1);
  });

  it("한 번에 최대3개의 공급자 요청을 보내고 동시 결과를 잃지 않는다", async () => {
    let inFlight = 0; let maximum = 0;
    const releases: (() => void)[] = [];
    const generator: StoryImageGenerator = { configurationKey: () => "config", generate: async (request) => {
      inFlight++; maximum = Math.max(maximum, inFlight);
      await new Promise<void>((resolve) => { releases.push(resolve); }); inFlight--; return output(request);
    } };
    const hook = harness(fixture(5), generator); let running = Promise.resolve();
    act(() => { running = hook.result.current.generateAll(); });
    await waitFor(() => expect(releases).toHaveLength(3));
    await act(async () => { for (const release of releases.splice(0)) release(); await Promise.resolve(); });
    await waitFor(() => expect(releases).toHaveLength(2));
    await act(async () => { for (const release of releases.splice(0)) release(); await running; });
    expect(maximum).toBe(3); expect(hook.result.current.doc.cuts.filter((cut) => cut.generatedImage)).toHaveLength(5);
  });
  it("실패한 컷만 재시도하고 공급자 실패를 renderReady 성공으로 표시하지 않는다", async () => {
    let fail = true;
    const generate = vi.fn(async (request: StoryImageRequest) => { if (request.targetId === "c1" && fail) throw new Error("Provider unavailable"); return output(request); });
    const hook = harness(fixture(), { configurationKey: () => "config", generate });
    await act(() => hook.result.current.generateAll());
    expect(hook.result.current.doc.cuts[1]?.generatedImage).toBeUndefined(); expect(hook.result.current.status.jobs.find((job) => job.id === "c1")?.state).toBe("failed");
    fail = false; await act(() => hook.result.current.retryFailed()); expect(generate).toHaveBeenCalledTimes(3);
    expect(hook.result.current.doc.cuts.every((cut) => cut.generatedImage)).toBe(true);
  });
  it("다른 프로젝트에서 같은 컷 ID를 사용해도 이전 프로젝트 실패를 재시도하지 않는다", async () => {
    const generate = vi.fn(async (_request: StoryImageRequest): Promise<StoryCutImage> => {
      throw new Error("Previous project provider error");
    });
    const hook = harness(fixture(1), { configurationKey: () => "config", generate });
    await act(() => hook.result.current.generateAll());
    expect(hook.result.current.status.jobs[0]?.state).toBe("failed");
    const staleRetry = hook.result.current.retryFailed;
    act(() => hook.result.current.setDoc({ ...fixture(1), projectId: "another-project" }));
    expect(hook.result.current.status).toEqual({ phase: "idle", jobs: [], message: null });
    await act(staleRetry);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeUndefined();
  });

  it("화면 렌더보다 원고 권위가 먼저 바뀌어도 이전 실패는 보내지 않는다", async () => {
    const shown = fixture(1);
    let authoritative = shown;
    const generate = vi.fn(async (_request: StoryImageRequest): Promise<StoryCutImage> => {
      throw new Error("Previous provider error");
    });
    const generator = { configurationKey: () => "config", generate };
    const hook = renderHook(() => useStoryImageGeneration({
      document: shown, readCurrent: () => authoritative, onChange: vi.fn(), generator,
    }));
    await act(() => hook.result.current.generateAll());
    expect(hook.result.current.status.jobs[0]?.state).toBe("failed");
    authoritative = { ...shown, projectId: "another-project" };
    await act(() => hook.result.current.retryFailed());
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("생성 연결이 바뀌면 이전 실패는 새 연결로 보내지 않고 새 실행을 기다린다", async () => {
    let configurationKey = "first-connection";
    const generate = vi.fn(async (request: StoryImageRequest): Promise<StoryCutImage> => {
      if (configurationKey === "first-connection") throw new Error("Provider unavailable");
      return output(request);
    });
    const hook = harness(fixture(1), { configurationKey: () => configurationKey, generate });
    await act(() => hook.result.current.generateAll());
    expect(hook.result.current.status.jobs[0]?.state).toBe("failed");
    configurationKey = "second-connection";
    await act(() => hook.result.current.retryFailed());
    expect(generate).toHaveBeenCalledTimes(1);
    expect(hook.result.current.status.jobs).toEqual([]);
    expect(hook.result.current.status.message).toContain("AI 연결이 바뀌었어요");
    await act(() => hook.result.current.generateAll());
    expect(generate).toHaveBeenCalledTimes(2);
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeDefined();
  });

  it("컷 수정 중 도착한 오래된 결과는 적용하지 않고 다른 컷과 제목 편집을 보존한다", async () => {
    const result = deferred<StoryCutImage>(); let request: StoryImageRequest | undefined;
    const hook = harness(fixture(), { configurationKey: () => "config", generate: (input) => { request = input; return result.promise; } });
    let running = Promise.resolve(); act(() => { running = hook.result.current.generateCut("c0"); });
    await waitFor(() => expect(request).toBeDefined());
    act(() => hook.result.current.setDoc((doc) => ({ ...doc, title: "사용자 제목", cuts: doc.cuts.map((cut) => cut.id === "c0" ? { ...cut, actionSummary: "새 행동" } : cut) })));
    const receivedRequest = request;
    if (!receivedRequest) throw new Error("missing request"); await act(async () => { result.resolve(output(receivedRequest)); await running; });
    expect(hook.result.current.doc.title).toBe("사용자 제목"); expect(hook.result.current.doc.cuts[0]?.actionSummary).toBe("새 행동");
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeUndefined(); expect(hook.result.current.status.jobs[0]?.state).toBe("failed");
  });
  it("Esc 취소 뒤 늦은 성공을 버리고 새 요청의 결과를 유지한다", async () => {
    const old = deferred<StoryCutImage>(); let oldRequest: StoryImageRequest | undefined; let calls = 0;
    const hook = harness(fixture(), { configurationKey: () => "config", generate: async (request) => {
      calls++; if (calls === 1) { oldRequest = request; return old.promise; } return output(request);
    } });
    let first = Promise.resolve(); act(() => { first = hook.result.current.generateCut("c0"); });
    await waitFor(() => expect(oldRequest).toBeDefined());
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    await act(() => hook.result.current.generateCut("c1"));
    const receivedRequest = oldRequest;
    if (!receivedRequest) throw new Error("missing request"); await act(async () => { old.resolve(output(receivedRequest)); await first; });
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeUndefined(); expect(hook.result.current.doc.cuts[1]?.generatedImage).toBeDefined();
    expect(hook.result.current.status.jobs[0]?.id).toBe("c1"); expect(hook.result.current.busy).toBe(false);
  });
  it("프로젝트 전환·읽기 권한으로 바뀌면 이전 결과를 적용하지 않는다", async () => {
    const done = deferred<StoryCutImage>(); let request: StoryImageRequest | undefined;
    const hook = harness(fixture(1), { configurationKey: () => "config", generate: (input) => { request = input; return done.promise; } });
    let running = Promise.resolve(); act(() => { running = hook.result.current.generateAll(); });
    await waitFor(() => expect(request).toBeDefined());
    act(() => { hook.result.current.setDoc({ ...fixture(1), projectId: "other" }); hook.result.current.setReadOnly(true); });
    const receivedRequest = request;
    if (!receivedRequest) throw new Error("missing request"); await act(async () => { done.resolve(output(receivedRequest)); await running; });
    expect(hook.result.current.doc.projectId).toBe("other"); expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeUndefined();
  });
  it("소재를 먼저 생성하며 실제 참조 이미지가 갖춰져야 컷을 보낸다", async () => {
    const hook = harness(fixture(1, true)); await act(() => hook.result.current.generateAll());
    const requests = hook.generate.mock.calls.map(([request]) => request);
    const cutIndex = requests.findIndex((request) => request.kind === "cut");
    expect(cutIndex).toBeGreaterThan(0); expect(requests.slice(0, cutIndex).every((request) => request.kind === "asset")).toBe(true);
    expect(requests[cutIndex]?.references.length).toBeGreaterThan(0);
  });
  it("명시적 소재 재생성은 원본 스냅샷을 보존하고 컷 편집은 이전 원본을 보관한다", async () => {
    const doc = fixture(1, true); const first = doc.assets[0]; const cut = doc.cuts[0]; if (!first || !cut) throw new Error("fixture");
    const saved = output({ kind: "cut", targetId: cut.id, projectId: doc.projectId, prompt: "old", references: [], inputFingerprint: "old" });
    const hook = harness({ ...doc, assets: doc.assets.map((asset) => ({ ...asset, referenceImageDataUrl: png })), cuts: [{ ...cut, generatedImage: saved }] });
    await act(() => hook.result.current.generateAsset(first.id)); expect(hook.result.current.doc.assets[0]?.originalVisualSnapshot?.referenceImageDataUrl).toBe(png);
    await act(() => hook.result.current.generateCut(cut.id, { mode: "edit", instruction: "Change the sky" }));
    expect(hook.result.current.doc.cuts[0]?.sourceImages).toEqual([saved]); expect(hook.result.current.doc.cuts[0]?.generatedImage?.prompt).toContain("Change the sky");
  });
});

type StoryImageCommit = Parameters<typeof useStoryImageGeneration>[0]["onChange"];

describe("이미지 생성 결과의 비동기 원본 보관·반영", () => {
  it("보관 Promise가 false이면 기존 원본을 유지하고 실패로 남기며 void 성공 재시도는 기다린다", async () => {
    const base = fixture(1); const cut = base.cuts[0]; if (!cut) throw new Error("원본 컷 fixture가 필요해요.");
    const originalImage = output({ kind: "cut", targetId: cut.id, projectId: base.projectId, prompt: "보관할 기존 원본", references: [], inputFingerprint: "original-image" });
    const original = { ...base, cuts: [{ ...cut, generatedImage: originalImage, renderReady: false }] };
    let current: PlotrDocumentState = original;
    const archive = deferred<boolean>();
    const onChange = vi.fn<StoryImageCommit>(async (next, guard) => {
      const accepted = await archive.promise;
      if (!accepted || guard?.() === false) return false;
      current = next; return true;
    });
    const generate = vi.fn<StoryImageGenerator["generate"]>(async (request) => output(request));
    const generator: StoryImageGenerator = { configurationKey: () => "async-archive-fixture", generate };
    const hook = renderHook(() => useStoryImageGeneration({ document: original, readCurrent: () => current, onChange, generator }));
    let running = Promise.resolve(); act(() => { running = hook.result.current.generateCut(cut.id, { mode: "edit", instruction: "배경을 수정해 주세요" }); });
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    expect(hook.result.current.busy).toBe(true); expect(hook.result.current.status.jobs[0]?.state).toBe("running");
    expect(current).toBe(original); expect(onChange.mock.calls[0]?.[0].cuts[0]?.sourceImages).toEqual([originalImage]);
    await act(async () => { archive.resolve(false); await running; });
    expect(current).toBe(original); expect(current.cuts[0]?.generatedImage).toBe(originalImage); expect(current.cuts[0]?.renderReady).toBe(false);
    expect(hook.result.current.status.jobs[0]).toMatchObject({ state: "failed" });
    expect(hook.result.current.status.jobs[0]?.error).toContain("보관"); expect(hook.result.current.busy).toBe(false);
    const retry = deferred<void>();
    onChange.mockImplementation(async (next, guard) => { await retry.promise; if (guard?.() === false) return false; current = next; });
    act(() => { running = hook.result.current.retryFailed(); });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(current).toBe(original); expect(hook.result.current.status.jobs[0]?.state).toBe("running");
    await act(async () => { retry.resolve(undefined); await running; });
    expect(generate).toHaveBeenCalledTimes(2); expect(current.cuts[0]?.generatedImage).not.toBe(originalImage);
    expect(current.cuts[0]?.sourceImages).toEqual([originalImage]); expect(current.cuts[0]?.renderReady).toBe(true);
    expect(hook.result.current.status.jobs[0]?.state).toBe("completed");
  });

  it("세 공급자 결과가 동시에 도착해도 보관 commit을 직렬화하고 최신 권위 ref에 모두 합친다", async () => {
    const original = fixture(3); let current = original; let completedProviders = 0;
    const providers = new Map<string, { request: StoryImageRequest; gate: ReturnType<typeof deferred<StoryCutImage>> }>();
    const generate = vi.fn<StoryImageGenerator["generate"]>(async (request) => {
      const gate = deferred<StoryCutImage>(); providers.set(request.targetId, { request, gate });
      const image = await gate.promise; completedProviders++; return image;
    });
    const generator: StoryImageGenerator = { configurationKey: () => "parallel-provider-fixture", generate };
    const archives: { next: PlotrDocumentState; gate: ReturnType<typeof deferred<void>> }[] = [];
    let activeArchives = 0; let maximumArchives = 0;
    const onChange = vi.fn<StoryImageCommit>(async (next, guard) => {
      activeArchives++; maximumArchives = Math.max(maximumArchives, activeArchives);
      const gate = deferred<void>(); archives.push({ next, gate });
      try { await gate.promise; if (guard?.() === false) return false; current = next; return true; }
      finally { activeArchives--; }
    });
    // props는 이전 문서 그대로 둔다. 저장소 권위 ref만 업데이트되는 실제 commit 경계를 재현한다.
    const hook = renderHook(() => useStoryImageGeneration({ document: original, readCurrent: () => current, generator, onChange }));
    let running = Promise.resolve(); act(() => { running = hook.result.current.generateAll(); });
    await waitFor(() => expect(providers.size).toBe(3));
    current = { ...current, title: "React props보다 최신인 제목" };
    await act(async () => {
      for (const id of ["c2", "c0", "c1"]) { const pending = providers.get(id); if (!pending) throw new Error("공급자 요청 fixture가 필요해요."); pending.gate.resolve(output(pending.request)); }
      await Promise.resolve();
    });
    await waitFor(() => expect(completedProviders).toBe(3));
    expect(onChange).toHaveBeenCalledOnce(); expect(archives).toHaveLength(1); expect(current.cuts.every((entry) => !entry.generatedImage)).toBe(true);
    for (let index = 0; index < 3; index++) {
      const archive = archives[index]; if (!archive) throw new Error("순차 보관 fixture가 필요해요.");
      expect(archive.next.title).toBe("React props보다 최신인 제목");
      expect(archive.next.cuts.filter((entry) => entry.generatedImage)).toHaveLength(index + 1);
      await act(async () => { archive.gate.resolve(undefined); if (index === 2) await running; else await Promise.resolve(); });
      if (index < 2) await waitFor(() => expect(archives).toHaveLength(index + 2));
    }
    expect(maximumArchives).toBe(1); expect(generate).toHaveBeenCalledTimes(3); expect(onChange).toHaveBeenCalledTimes(3);
    expect(current.cuts.filter((entry) => entry.generatedImage)).toHaveLength(3); expect(current.title).toBe("React props보다 최신인 제목");
    expect(original.cuts.every((entry) => !entry.generatedImage)).toBe(true); expect(current.rawScript).toBe(original.rawScript);
    expect(hook.result.current.status.jobs.every((entry) => entry.state === "completed")).toBe(true); expect(hook.result.current.busy).toBe(false);
  });

  it("첫 보관 실패가 같은 배치의 다른 컷 반영을 막거나 성공으로 표시하지 않는다", async () => {
    const original = fixture(3); let current = original; let attempts = 0;
    const onChange = vi.fn<StoryImageCommit>(async (next, guard) => {
      const attempt = ++attempts; await Promise.resolve();
      if (attempt === 1 || guard?.() === false) return false; current = next; return true;
    });
    const generator: StoryImageGenerator = { configurationKey: () => "partial-archive-fixture", generate: async (request) => output(request) };
    const hook = renderHook(() => useStoryImageGeneration({ document: original, readCurrent: () => current, onChange, generator }));
    await act(() => hook.result.current.generateAll());
    expect(onChange).toHaveBeenCalledTimes(3); expect(current.cuts[0]?.generatedImage).toBeUndefined();
    expect(current.cuts.slice(1).every((entry) => entry.generatedImage)).toBe(true);
    expect(hook.result.current.status.jobs.map((entry) => entry.state)).toEqual(["failed", "completed", "completed"]);
  });

  it.each(["cancel", "project", "configuration", "read-only", "unmount"])("보관 await 중 %s로 범위가 끝나면 guard가 늦은 반영을 거부한다", async (change) => {
    const original = fixture(1); let current = original; let configuration = "original-owner";
    const gate = deferred<void>(); const decisions: boolean[] = [];
    const onChange = vi.fn<StoryImageCommit>(async (next, guard) => {
      await gate.promise; const accepted = guard?.() !== false; decisions.push(accepted);
      if (!accepted) return false; current = next; return true;
    });
    const generator: StoryImageGenerator = { configurationKey: () => configuration, generate: async (request) => output(request) };
    const hook = renderHook(({ document, readOnly }: { document: PlotrDocumentState; readOnly: boolean }) => useStoryImageGeneration({ document, readOnly, readCurrent: () => current, onChange, generator }), { initialProps: { document: original, readOnly: false } });
    let running = Promise.resolve(); act(() => { running = hook.result.current.generateCut("c0"); });
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    const guard = onChange.mock.calls[0]?.[1]; expect(guard).toBeTypeOf("function"); expect(guard?.()).toBe(true);
    act(() => {
      if (change === "cancel") hook.result.current.cancel();
      else if (change === "project") { current = { ...current, projectId: "another-project" }; hook.rerender({ document: current, readOnly: false }); }
      else if (change === "configuration") { configuration = "another-owner"; hook.rerender({ document: original, readOnly: false }); }
      else if (change === "read-only") hook.rerender({ document: original, readOnly: true });
      else hook.unmount();
    });
    const afterChange = current; expect(guard?.()).toBe(false);
    await act(async () => { gate.resolve(undefined); await running; });
    expect(decisions).toEqual([false]); expect(current).toBe(afterChange); expect(current.cuts[0]?.generatedImage).toBeUndefined();
    if (change !== "unmount") {
      expect(hook.result.current.busy).toBe(false);
      if (change === "project") expect(hook.result.current.status.jobs).toEqual([]);
      else expect(hook.result.current.status.jobs[0]?.state).toBe("cancelled");
    }
  });
});

describe("생성형 AI를 꺼 두었을 때의 컷 생성", () => {
  it("꺼져 있으면 하나도 요청하지 않고 이유를 말한다", async () => {
    const hook = harness(fixture()); act(() => { setGenerativeAiOn(false); }); await act(() => hook.result.current.generateAll());
    expect(hook.generate).not.toHaveBeenCalled(); expect(hook.result.current.busy).toBe(false);
    expect(hook.result.current.status).toMatchObject({ phase: "cancelled", message: expect.stringContaining("생성형 AI를 꺼 두어서") });
    act(() => { setGenerativeAiOn(true); }); await act(() => hook.result.current.generateAll()); expect(hook.result.current.doc.cuts.every((cut) => cut.generatedImage)).toBe(true);
  });
  it("도중에 끄면 끝난 이미지는 남기고 늦게 온 결과와 남은 컷은 계정이 바뀌었다고 하지 않고 멈춘다", async () => {
    const late = deferred<StoryCutImage>(); let pending: StoryImageRequest | undefined;
    const generate = vi.fn(async (request: StoryImageRequest) => { if (request.targetId === "c1") { pending = request; return late.promise; } return output(request); });
    const hook = harness(fixture(6), { configurationKey: () => "config", generate }); let running = Promise.resolve();
    act(() => { running = hook.result.current.generateEmptyCuts(["c0", "c1"]); });
    await waitFor(() => { expect(pending).toBeDefined(); expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeDefined(); });
    act(() => { setGenerativeAiOn(false); }); const request = pending; if (!request) throw new Error("missing request");
    await act(async () => { late.resolve(output(request)); await running; });
    expect(hook.result.current.doc.cuts.map((cut) => Boolean(cut.generatedImage))).toEqual([true, false, false, false, false, false]);
    expect(hook.result.current.status.jobs.map((item) => item.state)).toEqual(["completed", "cancelled"]);
    expect(hook.result.current.status.message).toContain("이미 만든 이미지는 그대로");
  });
});
