// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizePageGrade } from "../../project/page-grade";
import { createStudioMutationAuthorityTestHarness } from "../../studio-cuttoon-editor/runtime/studio-mutation-authority.test-helper";
import { resetStudioFreeLayerEditSessionForTest } from "../studio-free-image-layer-edit-session";
import { useStudioAiDrawingLayer, type StudioAiDrawingLayerModel } from "./useStudioAiDrawingLayer";
import type { StudioAiCanvasCaptureProvider } from "../assist/assist-canvas-ai-capture";
import type { StudioAiGeneratedAssetProvenance } from "../studio-ai-generated-asset-model";
import type { StudioAiDrawingLayerResult } from "./studio-ai-drawing-layer-runtime";

const capture = vi.hoisted(() => vi.fn<StudioAiCanvasCaptureProvider>());
vi.mock("../assist/assist-canvas-ai-capture", () => ({ getStudioAiCanvasCapture: () => capture }));
const runtime = vi.hoisted(() => vi.fn<typeof import("./studio-ai-drawing-layer-runtime")["generateStudioAiDrawingLayer"]>());
vi.mock("./studio-ai-drawing-layer-runtime", () => ({ generateStudioAiDrawingLayer: runtime }));
const server = vi.hoisted(() => {
  type Status = ReturnType<typeof import("../../workspace/server-ai-client")["useStudioServerFreeImageStatus"]>;
  type Quota = ReturnType<typeof import("../../workspace/server-ai-client")["useStudioServerFreeImageQuota"]>;
  return { status: null as Status, quota: null as Quota, getStatus: vi.fn(async () => undefined) };
});
vi.mock("../../workspace/server-ai-client", () => ({
  useStudioServerFreeImageStatus: () => server.status,
  useStudioServerFreeImageQuota: () => server.quota,
  getStudioServerAiStatus: server.getStatus,
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ status: "authenticated" }),
}));
const SRC = "data:image/png;base64,AQID";
const OUTPUT = "data:image/png;base64,BAUG";
const provenance: StudioAiGeneratedAssetProvenance = {
  action: "generated", provider: "cloudflare", model: "actual-response-model",
  transport: "server", promptVersion: 1, createdAt: "2026-12-09T00:00:00.000Z",
};
const success: StudioAiDrawingLayerResult = { ok: true, src: OUTPUT, provenance };
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function harness() {
  const commit = vi.fn<StudioAiDrawingLayerModel["commit"]>(() => true);
  const authority = createStudioMutationAuthorityTestHarness();
  const model: StudioAiDrawingLayerModel = {
    ...authority.handlers,
    currentPageId: "page-a",
    elements: [{ id: "art", type: "image", src: SRC, x: 20, y: 30, width: 100, height: 200, rotation: 30, opacity: 0.4, maskSrc: "mask.png", maskEnabled: true }],
    groups: [], selected: null, masterEditMode: false, activeSurfaceReviewLocked: false,
    collaborationDocumentLocked: false, localHiddenElementIds: new Set<string>(), soloLayerId: null,
    canvasH: 1280, pageGrade: normalizePageGrade(undefined), webtoonTheme: "classic",
    commit, setSelectedId: vi.fn(), resetPixelSelectionState: vi.fn(),
  };
  model.selected = model.elements[0] ?? null;
  return { model, commit };
}
async function ready(model: StudioAiDrawingLayerModel, mode: "lineart" | "shadow" = "lineart") {
  const rendered = renderHook(({ value }) => useStudioAiDrawingLayer(value, mode), { initialProps: { value: model } });
  await waitFor(() => expect(rendered.result.current.source).not.toBeNull());
  return rendered;
}
beforeEach(() => {
  resetStudioFreeLayerEditSessionForTest();
  server.status = { configured: true, model: "default", width: 1024, height: 1024, userDailyLimit: 20,
    references: { configured: true, model: "reference-alias", maxReferences: 1, maxEdge: 512 } };
  server.quota = null;
  capture.mockReset();
  capture.mockResolvedValue({ dataUrl: SRC, width: 360, height: 640, documentWidth: 720, documentHeight: 1280, isCurrent: () => true });
  runtime.mockReset();
  runtime.mockResolvedValue(success);
});
afterEach(() => { resetStudioFreeLayerEditSessionForTest(); vi.clearAllMocks(); });

describe("선화 방식 변경과 정본 비동기 소유권", () => {
  it("기본 미리보기에서 원본 보존으로 바꾸면 이전 결과를 폐기하고 새 요청만 단일 적용한다", async () => {
    const { model, commit } = harness();
    const rendered = await ready(model);
    expect(rendered.result.current.lineartStyle).toBe("basic");
    act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    expect(rendered.result.current.result).toEqual(success);
    expect(runtime.mock.calls[0]?.[0].lineartStyle).toBe("basic");
    act(() => rendered.result.current.setLineartStyle("preserve"));
    await waitFor(() => {
      expect(capture).toHaveBeenCalledTimes(2);
      expect(rendered.result.current.source).not.toBeNull();
    });
    expect(rendered.result.current.result).toBeNull();
    expect(rendered.result.current.rights).toBe(false);
    act(() => rendered.result.current.apply());
    expect(commit).not.toHaveBeenCalled();
    act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    expect(runtime.mock.calls[1]?.[0].lineartStyle).toBe("preserve");
    act(() => rendered.result.current.apply());
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("진행 중 방식을 바꾸면 이전 요청을 취소하고 늦은 성공을 적용하지 않는다", async () => {
    const { model, commit } = harness();
    const pendingResult = deferred<StudioAiDrawingLayerResult>();
    runtime.mockReturnValueOnce(pendingResult.promise);
    const rendered = await ready(model);
    act(() => rendered.result.current.setRights(true));
    let pending = Promise.resolve();
    act(() => { pending = rendered.result.current.generate(); });
    await waitFor(() => expect(runtime).toHaveBeenCalledTimes(1));
    const oldSignal = runtime.mock.calls[0]?.[0].signal;
    act(() => rendered.result.current.setLineartStyle("preserve"));
    expect(oldSignal?.aborted).toBe(true);
    await waitFor(() => {
      expect(capture).toHaveBeenCalledTimes(2);
      expect(rendered.result.current.source).not.toBeNull();
    });
    await act(async () => { pendingResult.resolve(success); await pending; });
    expect(rendered.result.current.result).toBeNull();
    expect(rendered.result.current.lineartStyle).toBe("preserve");
    act(() => rendered.result.current.apply());
    expect(commit).not.toHaveBeenCalled();
  });

  it("그림자 모드에서는 숨겨진 선화 설정 변경이 입력이나 미리보기를 무효화하지 않는다", async () => {
    const { model } = harness();
    const rendered = await ready(model, "shadow");
    act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    const source = rendered.result.current.source;
    act(() => rendered.result.current.setLineartStyle("preserve"));
    expect(capture).toHaveBeenCalledTimes(1);
    expect(rendered.result.current.source).toBe(source);
    expect(rendered.result.current.result).toEqual(success);
    expect(runtime.mock.calls[0]?.[0].lineartStyle).toBe("basic");
  });
});
