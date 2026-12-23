// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import * as legacyPigment from "../brush/stroke-sandbox/brush-studio-legacy-pigment";
import { captureStudioAiInput, planStudioAiInputPage, type StudioAiInputCaptureHost } from "./studio-ai-input-capture";

import type { StudioAiCanvasCaptureRequest } from "../ai/assist/assist-canvas-ai-capture";
import type { StudioExportStageLike } from "../canvas/studio-stage-handle-types";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { captureStudioSkiaDocumentForExport } from "./studio-skia-document-export";

const image: El = { id: "visible", type: "image", src: "image.png", x: 12, y: 24, width: 80, height: 60, rotation: 30, maskSrc: "mask.png", maskEnabled: true, opacity: 0.5 };
function page(): PageState {
  return { id: "page", canvasH: 100, bg: "#f00000", bgGrad: ["#f00000", "#0000ff"],
    elements: [image, { ...image, id: "hidden", hidden: true }, { ...image, id: "local" }, { ...image, id: "grouped", groupId: "hidden-group" }],
    groups: [{ id: "hidden-group", name: "숨김", hidden: true }] };
}
function request(value: PageState): StudioAiCanvasCaptureRequest {
  return { pageId: value.id, elements: value.elements, excludedIds: new Set(["local"]), scope: "visible",
    background: "transparent", frameTheme: "soft", maxEdge: 1024, signal: new AbortController().signal };
}
/** GPU가 그리는 원고에서는 무대를 보지 않는다. */
const stage = {} as StudioExportStageLike;
function host(value: PageState): StudioAiInputCaptureHost {
  return { activePage: value, currentPageId: value.id, masterElements: [], masterEditMode: false,
    ensureSharedDocumentAvailableForExport: () => true,
    captureReadyStageForPage: vi.fn<StudioAiInputCaptureHost["captureReadyStageForPage"]>(async (ready, onReady) => { onReady?.(ready); return stage; }),
    preserveStudioViewBeforeCapture: vi.fn(), setIsExporting: vi.fn(), getDocumentGeneration: () => 1 };
}
function surface() {
  const canvas = document.createElement("canvas"); canvas.width = 720; canvas.height = 100;
  const fills: Array<{ operation: string; color: string }> = [];
  const context = {
    globalCompositeOperation: "source-over", fillStyle: "",
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0]) })),
    save: vi.fn(), restore: vi.fn(),
    fillRect: () => { fills.push({ operation: context.globalCompositeOperation, color: context.fillStyle }); },
  };
  Object.defineProperty(canvas, "getContext", { value: () => context });
  Object.defineProperty(canvas, "toDataURL", { value: vi.fn(() => "data:image/png;base64,AQID") });
  return { canvas, fills, context };
}

describe("AI 원고 입력의 정본 캡처", () => {
  it("문서 숨김·그룹 숨김·로컬 숨김을 빼고 변형·마스크 객체를 그대로 렌더러에 보낸다", () => {
    const original = page();
    const master = { ...image, id: "master" };
    const planned = planStudioAiInputPage(original, [master], request(original));
    expect(planned.page.elements).toEqual([image]);
    expect(planned.page.elements[0]).toBe(image);
    expect(planned.master).toEqual([master]);
    expect(original.elements).toHaveLength(4);
    expect(planStudioAiInputPage({ ...original, hideMaster: true }, [master], request(original)).master).toEqual([]);
  });
  it("선택 이미지는 같은 문서 기하를 쓰되 하위 레이어 의존 클리핑은 거절한다", () => {
    const original = page();
    const planned = planStudioAiInputPage(original, [], { ...request(original), scope: { imageId: image.id } });
    expect(planned.page.elements[0]).toMatchObject({ x: 12, y: 24, rotation: 30, maskSrc: "mask.png", opacity: 0.5 });
    expect(planned.page.hideMaster).toBe(true);
    const clipped = { ...original, elements: [{ ...image, clipBelow: true }] };
    expect(() => planStudioAiInputPage(clipped, [], { ...request(clipped), scope: { imageId: image.id } })).toThrow("unsupported");
  });
  it("너비를 정한 페이지도 그 크기 그대로 보낸다", async () => {
    const wide = { ...page(), canvasW: 1200, canvasH: 600 }; const s = surface();
    s.canvas.width = 1024; s.canvas.height = 512;
    const capture = vi.fn<typeof captureStudioSkiaDocumentForExport>(async () => ({ status: "captured", canvas: s.canvas, ownedDocumentIds: [image.id] }));
    const result = await captureStudioAiInput(host(wide), request(wide), () => true, { capture });
    expect(capture.mock.calls[0]?.[0].exportScale).toBeCloseTo(1024 / 1200, 6);
    expect(result).toMatchObject({ width: 1024, height: 512, documentWidth: 1200, documentHeight: 600 });
  });
  it.each(["white", "transparent"] as const)("배경 %s는 detached export 이후 명시 처리하고 선택을 바꾸지 않는다", async (background) => {
    const original = page(); const input = host(original); const s = surface();
    const capture = vi.fn<typeof captureStudioSkiaDocumentForExport>(async () => ({ status: "captured", canvas: s.canvas, ownedDocumentIds: [image.id] }));
    const result = await captureStudioAiInput(input, { ...request(original), background }, () => true, { capture });
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({
      transparent: true, frameTheme: "soft", signal: expect.any(AbortSignal),
      page: expect.objectContaining({ elements: [image] }),
    }));
    expect(result).toMatchObject({ width: 720, height: 100, documentWidth: 720, documentHeight: 100 });
    expect(s.fills).toEqual(background === "white" ? [{ operation: "destination-over", color: "#ffffff" }] : []);
    expect(input.setIsExporting).toHaveBeenNthCalledWith(1, true);
    expect(input.setIsExporting).toHaveBeenLastCalledWith(false);
    expect(original.elements[0]).toBe(image);
    expect(s.canvas.width).toBe(1);
  });
  it("기존 Mixbox 마이그레이션 경계도 정본 판정으로 거절한다", async () => {
    const original = page(); const capture = vi.fn<typeof captureStudioSkiaDocumentForExport>();
    const migration = vi.spyOn(legacyPigment, "hasVisibleLegacyMixboxStrokes").mockReturnValueOnce(true);
    try {
      await expect(captureStudioAiInput(host(original), request(original), () => true, { capture })).rejects.toMatchObject({ code: "unsupported", detail: "legacy-pigment" });
      expect(migration).toHaveBeenCalledWith([image], original.groups);
      expect(capture).not.toHaveBeenCalled();
    } finally { migration.mockRestore(); }
  });
  it("이미지 하나만 보낼 때 GPU가 거절하면 무대로 대신하지 않는다", async () => {
    const original = page(); const input = host(original);
    const capture = vi.fn<typeof captureStudioSkiaDocumentForExport>(async () => ({ status: "unsupported", reason: "unsupported-element" }));
    await expect(captureStudioAiInput(input, { ...request(original), scope: { imageId: image.id } }, () => true, { capture })).rejects.toMatchObject({ code: "unsupported", detail: "unsupported-element" });
    expect(capture).toHaveBeenCalledTimes(1);
    expect(input.setIsExporting).toHaveBeenLastCalledWith(false);
  });
  it("지연 렌더 뒤 문서가 바뀌면 표면을 해제하고 결과를 거절한다", async () => {
    const original = page(); const s = surface(); let current = true;
    const capture = vi.fn<typeof captureStudioSkiaDocumentForExport>(async () => {
      current = false;
      return { status: "captured", canvas: s.canvas, ownedDocumentIds: [image.id] };
    });
    await expect(captureStudioAiInput(host(original), request(original), () => current, { capture })).rejects.toMatchObject({ code: "changed" });
    expect(s.canvas.width).toBe(1);
  });
  it("readiness 도중 취소·마스터 변경은 생성용 렌더 전에 멈춘다", async () => {
    const original = page(); const controller = new AbortController(); const capture = vi.fn<typeof captureStudioSkiaDocumentForExport>();
    const input = host(original);
    await expect(captureStudioAiInput({ ...input, captureReadyStageForPage: async () => { controller.abort(); return stage; } },
      { ...request(original), signal: controller.signal }, () => true, { capture })).rejects.toMatchObject({ name: "AbortError" });
    let master: readonly El[] = [];
    await expect(captureStudioAiInput({ ...input, getMasterElements: () => master, captureReadyStageForPage: async () => { master = []; return stage; } },
      request(original), () => true, { capture })).rejects.toMatchObject({ code: "changed" });
    expect(capture).not.toHaveBeenCalled();
  });
});
