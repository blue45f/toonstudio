// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { captureStudioAiInput } from "../../render/studio-ai-input-capture";
import { createStudioAiCanvasCaptureIntent, runStudioRasterExportExclusive } from "../../render/useStudioRasterExportOrchestration";

import type { StudioExportStageLike } from "../../canvas/studio-stage-handle-types";
import type { StudioAiInputCaptureHost } from "../../render/studio-ai-input-capture";
import type { PageState } from "../../project/page-state";
import type { StudioAiCanvasCapture, StudioAiCanvasCaptureRequest } from "./assist-canvas-ai-capture";

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function fixture() {
  const page: PageState = { id: "page", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 100 };
  const input: StudioAiInputCaptureHost = {
    activePage: page, currentPageId: page.id, masterElements: [], masterEditMode: false,
    ensureSharedDocumentAvailableForExport: () => true, preserveStudioViewBeforeCapture: vi.fn(),
    captureReadyStageForPage: vi.fn(async () => ({}) as StudioExportStageLike), setIsExporting: vi.fn(),
  };
  const request: StudioAiCanvasCaptureRequest = {
    pageId: page.id, elements: page.elements, excludedIds: new Set(), scope: "visible",
    background: "white", frameTheme: "classic", maxEdge: 1024, signal: new AbortController().signal,
  };
  return { input, request };
}
const captured: StudioAiCanvasCapture = {
  dataUrl: "data:image/png;base64,AQID", width: 720, height: 100,
  documentWidth: 720, documentHeight: 100, isCurrent: () => true,
};

describe("원고 AI 캡처의 정본 export 잠금", () => {
  it("도구 지연 로드부터 같은 export 잠금을 잡고 다른 캡처를 실행하지 않는다", async () => {
    const { input, request } = fixture(); const lock = { current: false };
    const pending = deferred<{ captureStudioAiInput: typeof captureStudioAiInput }>();
    const capture = vi.fn<typeof captureStudioAiInput>(async () => captured);
    const intent = createStudioAiCanvasCaptureIntent(() => input, lock, () => pending.promise);
    const result = intent(request);
    expect(lock.current).toBe(true);
    const competingExport = vi.fn(async () => undefined);
    await expect(runStudioRasterExportExclusive(lock, competingExport)).rejects.toThrow("다른 내보내기");
    expect(competingExport).not.toHaveBeenCalled(); expect(capture).not.toHaveBeenCalled();
    pending.resolve({ captureStudioAiInput: capture });
    expect(await result).toBe(captured); expect(lock.current).toBe(false);
    await runStudioRasterExportExclusive(lock, competingExport);
    expect(competingExport).toHaveBeenCalledTimes(1);
  });
  it("기다리던 요청의 취소는 즉시 처리하고 잠금이 풀리면 최신 원고 입력만 준비한다", async () => {
    const { input, request } = fixture(); const lock = { current: false };
    const pending = deferred<{ captureStudioAiInput: typeof captureStudioAiInput }>();
    const abandoned = new AbortController();
    const superseded = new AbortController();
    const capture = vi.fn<typeof captureStudioAiInput>(async (_input, next) => {
      if (next.signal.aborted) throw new DOMException("Capture cancelled", "AbortError");
      return captured;
    });
    const intent = createStudioAiCanvasCaptureIntent(() => input, lock, () => pending.promise);
    const first = intent({ ...request, signal: abandoned.signal });
    const firstCancelled = expect(first).rejects.toMatchObject({ name: "AbortError" });
    abandoned.abort();
    const second = intent({ ...request, signal: superseded.signal });
    const secondCancelled = expect(second).rejects.toMatchObject({ name: "AbortError" });
    superseded.abort();
    await secondCancelled;
    const latest = intent(request);
    expect(lock.current).toBe(true);
    expect(capture).not.toHaveBeenCalled();
    pending.resolve({ captureStudioAiInput: capture });
    await firstCancelled;
    expect(await latest).toBe(captured);
    expect(capture.mock.calls.map(([, value]) => value.signal)).toEqual([abandoned.signal, request.signal]);
    expect(lock.current).toBe(false);
  });
  it("지연 모듈 실패도 잠금을 풀고 대체 캡처는 하지 않는다", async () => {
    const { input, request } = fixture(); const lock = { current: false };
    const loader = vi.fn(async () => { throw new Error("chunk unavailable"); });
    await expect(createStudioAiCanvasCaptureIntent(() => input, lock, loader)(request)).rejects.toThrow("chunk unavailable");
    expect(loader).toHaveBeenCalledTimes(1); expect(lock.current).toBe(false);
    expect(input.captureReadyStageForPage).not.toHaveBeenCalled();
  });
  it.each(["document", "cancel"] as const)("모듈을 기다리는 동안 %s가 바뀌면 실제 readiness에 도달하지 않는다", async (change) => {
    const { input, request } = fixture(); let current = input; const lock = { current: false };
    const pending = deferred<{ captureStudioAiInput: typeof captureStudioAiInput }>();
    const controller = new AbortController();
    const result = createStudioAiCanvasCaptureIntent(() => current, lock, () => pending.promise)({ ...request, signal: controller.signal });
    if (change === "document") current = { ...input, activePage: { ...input.activePage, id: "new" }, currentPageId: "new" };
    else controller.abort();
    pending.resolve({ captureStudioAiInput });
    await expect(result).rejects.toMatchObject(change === "document" ? { code: "changed" } : { name: "AbortError" });
    expect(input.captureReadyStageForPage).not.toHaveBeenCalled();
    expect(input.setIsExporting).not.toHaveBeenCalled(); expect(lock.current).toBe(false);
  });
});
