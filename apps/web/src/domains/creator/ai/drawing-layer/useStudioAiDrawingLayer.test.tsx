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
const auth = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ status: auth.signedIn ? "authenticated" : "unauthenticated" }),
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
  return { model, commit, authority };
}
async function ready(model: StudioAiDrawingLayerModel) {
  const rendered = renderHook(({ value }) => useStudioAiDrawingLayer(value, "shadow"), { initialProps: { value: model } });
  await waitFor(() => expect(rendered.result.current.source).not.toBeNull());
  return rendered;
}
beforeEach(() => {
  resetStudioFreeLayerEditSessionForTest();
  auth.signedIn = true;
  server.status = { configured: true, model: "default", width: 1024, height: 1024, userDailyLimit: 20,
    references: { configured: true, model: "reference-alias", maxReferences: 1, maxEdge: 512 } };
  server.quota = null;
  capture.mockReset();
  capture.mockResolvedValue({ dataUrl: SRC, width: 360, height: 640, documentWidth: 720, documentHeight: 1280, isCurrent: () => true });
  runtime.mockReset(); runtime.mockResolvedValue(success);
});
afterEach(() => { resetStudioFreeLayerEditSessionForTest(); vi.clearAllMocks(); });

describe("AI 선화·그림자 요청과 한 번의 수동 적용", () => {
  it("StrictMode에서 첫 입력 준비를 재실행해도 캡처 잠금을 중복 요청하지 않는다", async () => {
    const { model } = harness();
    let capturing = false;
    capture.mockImplementation(async ({ signal }) => {
      if (capturing) throw new Error("다른 내보내기 작업이 끝난 뒤 다시 시도해 주세요.");
      capturing = true;
      try {
        await Promise.resolve();
        signal.throwIfAborted();
        return { dataUrl: SRC, width: 360, height: 640, documentWidth: 720, documentHeight: 1280, isCurrent: () => true };
      } finally {
        capturing = false;
      }
    });
    const rendered = renderHook(() => useStudioAiDrawingLayer(model, "shadow"), { reactStrictMode: true });
    await waitFor(() => expect(rendered.result.current.source?.capture.dataUrl).toBe(SRC));
    expect(capture).toHaveBeenCalledTimes(1);
    expect(rendered.result.current.notice).toBeNull();
    expect(runtime).not.toHaveBeenCalled();
  });
  it("열기·입력 준비만으로 AI를 호출하지 않고 권리 확인 전에는 보내지 않는다", async () => {
    const { model, commit } = harness(); const rendered = await ready(model);
    expect(runtime).not.toHaveBeenCalled();
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ scope: { imageId: "art" }, background: "transparent" }));
    await act(async () => { await rendered.result.current.generate(); });
    expect(rendered.result.current.notice).toEqual({ key: "rightsRequired" });
    expect(runtime).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
    act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    expect(runtime).toHaveBeenCalledWith(expect.objectContaining({ sourceDataUrl: SRC, mode: "shadow", referenceModel: "reference-alias" }));
    expect(rendered.result.current.result).toEqual(success);
    expect(commit).not.toHaveBeenCalled();
  });
  it("마지막 무료 장수를 쓴 뒤에도 미리보기를 한 commit으로 넣고 원본·알파를 다시 합성하지 않는다", async () => {
    const { model, commit } = harness(); const rendered = await ready(model);
    act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    server.quota = { userRemaining: 0, userDailyLimit: 20, utcDate: "2026-12-09" };
    rendered.rerender({ value: model });
    expect(rendered.result.current.lock).toBe("quota");
    expect(rendered.result.current.applyBlocked).toBe(false);
    act(() => { rendered.result.current.apply(); rendered.result.current.apply(); });
    expect(commit).toHaveBeenCalledTimes(1);
    const call = commit.mock.calls[0];
    if (!call) throw new Error("원자 적용 호출이 없어요.");
    expect(call[1]).toBeUndefined(); expect(call[2]).toBe("page-a");
    expect(call[0]).toHaveLength(2); expect(call[0][0]).toBe(model.elements[0]);
    const layer = call[0][1];
    expect(layer).toMatchObject({ type: "image", src: OUTPUT, x: 0, y: 0, width: 720, height: 1280, rotation: 0, opacity: 1, blendMode: "source-over", aiProvenance: provenance });
    expect(layer).not.toHaveProperty("maskSrc"); expect(layer).not.toHaveProperty("groupId");
    expect(model.resetPixelSelectionState).toHaveBeenCalledWith(null);
  });
  it("문서가 다른 곳으로 갔다가 돌아오는 동안 끝난 요청도 적용하지 않는다", async () => {
    const { model, commit } = harness(); const pending = deferred<StudioAiDrawingLayerResult>();
    runtime.mockReturnValue(pending.promise);
    const rendered = await ready(model); act(() => rendered.result.current.setRights(true));
    let running = Promise.resolve();
    act(() => { running = rendered.result.current.generate(); });
    await waitFor(() => expect(runtime).toHaveBeenCalledTimes(1));
    const request = runtime.mock.calls[0]?.[0];
    rendered.rerender({ value: { ...model, currentPageId: "page-b", elements: [...model.elements] } });
    rendered.rerender({ value: model });
    expect(request?.signal.aborted).toBe(true);
    await act(async () => { pending.resolve(success); await running; });
    expect(rendered.result.current.result).toBeNull(); expect(commit).not.toHaveBeenCalled();
  });
  it.each(["cancel", "unmount"] as const)("%s 뒤의 응답은 미리보기나 원고에 남기지 않는다", async (operation) => {
    const { model, commit } = harness(); const pending = deferred<StudioAiDrawingLayerResult>();
    runtime.mockReturnValue(pending.promise);
    const rendered = await ready(model); act(() => rendered.result.current.setRights(true));
    let running = Promise.resolve();
    act(() => { running = rendered.result.current.generate(); });
    await waitFor(() => expect(runtime).toHaveBeenCalledTimes(1));
    const request = runtime.mock.calls[0]?.[0];
    if (operation === "cancel") act(() => rendered.result.current.cancel()); else rendered.unmount();
    expect(request?.signal.aborted).toBe(true);
    await act(async () => { pending.resolve(success); await running; });
    expect(commit).not.toHaveBeenCalled();
    if (operation === "cancel") expect(rendered.result.current.result).toBeNull();
  });
  it("입력 캡처가 대기하는 동안 권한이 철회됐다 복구되면 옛 입력을 버리고 새 준비만 허용한다", async () => {
    const { model, commit, authority } = harness();
    const pending = deferred<Awaited<ReturnType<StudioAiCanvasCaptureProvider>>>();
    capture.mockReturnValueOnce(pending.promise);
    const rendered = renderHook(({ value }) => useStudioAiDrawingLayer(value, "shadow"), { initialProps: { value: model } });
    await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
    authority.setLocked(true); authority.setLocked(false);
    await act(async () => {
      pending.resolve({ dataUrl: SRC, width: 360, height: 640, documentWidth: 720, documentHeight: 1280, isCurrent: () => true });
      await pending.promise;
    });
    await waitFor(() => expect(rendered.result.current.preparing).toBe(false));
    expect(rendered.result.current.source).toBeNull();
    expect(runtime).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
    act(() => rendered.result.current.prepare());
    await waitFor(() => expect(rendered.result.current.source).not.toBeNull());
    expect(capture).toHaveBeenCalledTimes(2);
    expect(authority.captureCount).toBe(2);
  });
  it("AI 응답 대기 중 edit→view→edit는 이전 결과를 거절하며 새 준비 뒤의 요청은 적용할 수 있다", async () => {
    const { model, commit, authority } = harness();
    const pending = deferred<StudioAiDrawingLayerResult>();
    runtime.mockReturnValueOnce(pending.promise);
    const rendered = await ready(model);
    act(() => rendered.result.current.setRights(true));
    let running = Promise.resolve();
    act(() => { running = rendered.result.current.generate(); });
    await waitFor(() => expect(runtime).toHaveBeenCalledTimes(1));
    authority.setLocked(true); authority.setLocked(false);
    await act(async () => { pending.resolve(success); await running; });
    expect(rendered.result.current.result).toBeNull();
    act(() => rendered.result.current.apply());
    expect(commit).not.toHaveBeenCalled();
    act(() => rendered.result.current.prepare());
    await waitFor(() => expect(authority.captureCount).toBe(2));
    await waitFor(() => expect(rendered.result.current.source).not.toBeNull());
    act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    act(() => rendered.result.current.apply());
    expect(runtime).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenCalledTimes(1);
  });
  it("완료된 미리보기도 권한 세대가 바뀐 뒤에는 수동 적용할 수 없다", async () => {
    const { model, commit, authority } = harness();
    const rendered = await ready(model);
    act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    expect(rendered.result.current.result).toEqual(success);
    authority.setLocked(true); authority.setLocked(false);
    act(() => rendered.result.current.apply());
    expect(commit).not.toHaveBeenCalled();
    expect(rendered.result.current.notice).toEqual({ key: "changed" });
  });
  it("로그인·문서 잠금 경계를 우회하지 않는다", async () => {
    const { model, commit } = harness(); auth.signedIn = false;
    const rendered = await ready(model); act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    expect(rendered.result.current.lock).toBe("signedOut"); expect(runtime).not.toHaveBeenCalled();
    auth.signedIn = true; rendered.rerender({ value: { ...model, activeSurfaceReviewLocked: true } });
    await act(async () => { await rendered.result.current.generate(); rendered.result.current.apply(); });
    expect(runtime).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  });
  it("선택 없이 실제 보이는 원고를 준비하며 재캡처 실패 뒤 이전 입력으로 보내지 않는다", async () => {
    const { model, commit } = harness(); const rendered = await ready({ ...model, selected: null });
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ scope: "visible" }));
    capture.mockRejectedValueOnce(Object.assign(new Error("unsupported"), { code: "unsupported" }));
    act(() => rendered.result.current.prepare());
    await waitFor(() => expect(rendered.result.current.notice).toEqual({ key: "unsupported" }));
    expect(rendered.result.current.source).toBeNull();
    act(() => rendered.result.current.setRights(true));
    await act(async () => { await rendered.result.current.generate(); });
    expect(runtime).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  });
});
