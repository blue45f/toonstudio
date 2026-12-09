import { describe, expect, it, vi } from "vitest";

import { getStudioAiCanvasCapture, installStudioAiCanvasCapture } from "./assist-canvas-ai-capture";

import type { StudioAiCanvasCapture, StudioAiCanvasCaptureRequest } from "./assist-canvas-ai-capture";

function request(): StudioAiCanvasCaptureRequest {
  return { pageId: "page", elements: [], excludedIds: new Set(), scope: "visible",
    background: "transparent", frameTheme: "classic", maxEdge: 1024, signal: new AbortController().signal };
}
const result: StudioAiCanvasCapture = { dataUrl: "data:image/png;base64,AAAA", width: 2, height: 2, documentWidth: 720, documentHeight: 720, isCurrent: () => true };

describe("AI 원고 캡처 소유권", () => {
  it("교체 전 해제 함수가 새 편집기의 캡처를 지우지 않는다", async () => {
    const stopA = installStudioAiCanvasCapture(async () => result);
    const a = getStudioAiCanvasCapture();
    if (!a) throw new Error("캡처가 설치되지 않음");
    const captured = await a(request());
    const stopB = installStudioAiCanvasCapture(async () => result);
    stopA();
    expect(getStudioAiCanvasCapture()).not.toBeNull();
    expect(captured.isCurrent()).toBe(false);
    await expect(a(request())).rejects.toMatchObject({ name: "AbortError" });
    stopB();
    expect(getStudioAiCanvasCapture()).toBeNull();
  });
  it("지연 완료 전에 편집기가 닫혔으면 입력을 반환하지 않는다", async () => {
    let finish: (value: StudioAiCanvasCapture) => void = () => { throw new Error("캡처 시작 실패"); };
    const stop = installStudioAiCanvasCapture(() => new Promise((resolve) => { finish = resolve; }));
    const provider = getStudioAiCanvasCapture();
    if (!provider) throw new Error("캡처가 설치되지 않음");
    const pending = provider(request());
    stop();
    finish(result);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
  it("취소한 입력은 렌더러를 호출하지 않는다", async () => {
    const capture = vi.fn(async () => result);
    const stop = installStudioAiCanvasCapture(capture);
    const provider = getStudioAiCanvasCapture();
    if (!provider) throw new Error("캡처가 설치되지 않음");
    const controller = new AbortController(); controller.abort();
    await expect(provider({ ...request(), signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(capture).not.toHaveBeenCalled();
    stop();
  });
});
