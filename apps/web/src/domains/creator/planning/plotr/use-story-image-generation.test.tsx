// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./plotr-device-store";
import { useStoryImageGeneration } from "./use-story-image-generation";
import type { StoryImageGenerator, StoryImageRequest } from "./story-image-generation";
import type { PlotrDocumentState, StoryCutImage } from "./plotr-types";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const output = (request: StoryImageRequest): StoryCutImage => ({ dataUrl: png, width: 1, height: 1, model: "mock-provider", prompt: request.prompt, inputFingerprint: request.inputFingerprint, createdAtIso: "2026-12-09T00:00:00.000Z" });
function fixture(count = 2, assets = false): PlotrDocumentState {
  const doc = createPlotrDocumentFromTemplate("p", "rofan"); const first = doc.cuts[0]; if (!first) throw new Error("fixture");
  return { ...doc, assets: assets ? doc.assets : [], cuts: Array.from({ length: count }, (_, i) => ({ ...first, id: `c${i}`, orderIndex: i, referencedAssetIds: assets ? first.referencedAssetIds : [] })) };
}
function harness(document: PlotrDocumentState, engine?: StoryImageGenerator) {
  const generate = vi.fn(async (request: StoryImageRequest) => output(request));
  const generator = engine ?? { configurationKey: () => "test-config", generate };
  const hook = renderHook(() => {
    const [doc, setDoc] = useState(document); const [readOnly, setReadOnly] = useState(false);
    return { doc, setDoc, setReadOnly, ...useStoryImageGeneration({ document: doc, onChange: setDoc, generator, readOnly }) };
  });
  return { ...hook, generate };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("not initialized"); };
  const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve };
}
afterEach(cleanup);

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
  it("컷 수정 중 도착한 오래된 결과는 적용하지 않고 다른 컷과 제목 편집을 보존한다", async () => {
    const result = deferred<StoryCutImage>(); let request: StoryImageRequest | undefined;
    const hook = harness(fixture(), { configurationKey: () => "config", generate: (input) => { request = input; return result.promise; } });
    let running = Promise.resolve(); act(() => { running = hook.result.current.generateCut("c0"); });
    await waitFor(() => expect(request).toBeDefined());
    act(() => hook.result.current.setDoc((doc) => ({ ...doc, title: "사용자 제목", cuts: doc.cuts.map((cut) => cut.id === "c0" ? { ...cut, actionSummary: "새 행동" } : cut) })));
    const completedRequest = request;
    if (!completedRequest) throw new Error("missing request"); await act(async () => { result.resolve(output(completedRequest)); await running; });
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
    const completedRequest = oldRequest;
    if (!completedRequest) throw new Error("missing request"); await act(async () => { old.resolve(output(completedRequest)); await first; });
    expect(hook.result.current.doc.cuts[0]?.generatedImage).toBeUndefined(); expect(hook.result.current.doc.cuts[1]?.generatedImage).toBeDefined();
    expect(hook.result.current.status.jobs[0]?.id).toBe("c1"); expect(hook.result.current.busy).toBe(false);
  });
  it("프로젝트 전환·읽기 권한으로 바뀌면 이전 결과를 적용하지 않는다", async () => {
    const done = deferred<StoryCutImage>(); let request: StoryImageRequest | undefined;
    const hook = harness(fixture(1), { configurationKey: () => "config", generate: (input) => { request = input; return done.promise; } });
    let running = Promise.resolve(); act(() => { running = hook.result.current.generateAll(); });
    await waitFor(() => expect(request).toBeDefined());
    act(() => { hook.result.current.setDoc({ ...fixture(1), projectId: "other" }); hook.result.current.setReadOnly(true); });
    const completedRequest = request;
    if (!completedRequest) throw new Error("missing request"); await act(async () => { done.resolve(output(completedRequest)); await running; });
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
