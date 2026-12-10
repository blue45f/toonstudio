// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getStudioFreeLayerEditRequestSnapshot, requestStudioFreeLayerEdit, takeStudioFreeLayerEditRequest,
} from "../ai/studio-free-image-layer-edit-request";
import {
  getStudioImageFillToolRequestSnapshot, requestStudioImageFillToolOpen,
  STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS, takeStudioImageFillToolRequest,
} from "../ai/studio-image-fill-tools-open-request";
import {
  getStudioShadingAssistRequestSnapshot, requestStudioShadingAssistOpen, takeStudioShadingAssistRequest,
} from "../shading/studio-shading-assist-open-request";
import {
  useStudioInspectorImageToolRequests, type StudioInspectorImageToolRequestOptions,
} from "./useStudioInspectorImageToolRequests";

import type { El } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

const IMAGE: Extract<El, { type: "image" }> = {
  id: "art", type: "image", src: "data:image/png;base64,AAAA",
  x: 0, y: 0, width: 100, height: 80, rotation: 0,
};

function options(overrides: Partial<StudioInspectorImageToolRequestOptions> = {}): StudioInspectorImageToolRequestOptions {
  return {
    selected: IMAGE, masterEditMode: false, groups: [], reviewLocked: false, collaborationLocked: false,
    readable: true, workAssetReason: null, filterAvailable: true, drawing: true, panelOpen: false,
    layout: { primary: "layers", image: "fill", document: "canvas" },
    setTool: vi.fn(), setRightPanelOpen: vi.fn(), changeInspectorLayout: vi.fn(), onAnnounce: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => { useI18n.setState({ lang: "ko" }); });
afterEach(() => {
  cleanup();
  takeStudioImageFillToolRequest("line-cleanup");
  takeStudioImageFillToolRequest("auto-color");
  takeStudioImageFillToolRequest("reference-palette");
  takeStudioShadingAssistRequest();
  takeStudioFreeLayerEditRequest();
});

describe("그림 도구 요청과 실제 속성 패널 연결", () => {
  it("마운트된 패널은 동기 요청에 답하고 선택 도구와 채우기 탭으로 이동한다", () => {
    const handlers = options();
    renderHook(() => useStudioInspectorImageToolRequests(handlers));
    act(() => {
      expect(requestStudioImageFillToolOpen("auto-color")).toEqual({ outcome: "opened" });
    });
    expect(handlers.setTool).toHaveBeenCalledWith("select");
    expect(handlers.setRightPanelOpen).toHaveBeenCalledWith(true);
    expect(handlers.changeInspectorLayout).toHaveBeenCalledWith({
      primary: "properties", image: "fill", document: "canvas",
    });
    expect(handlers.onAnnounce).not.toHaveBeenCalled();
  });

  it("닫힌 패널이 마운트되면 참조 팔레트 요청을 TTL 갱신 없이 한 번 다시 판단한다", () => {
    const at = Date.now() - 15_000;
    expect(requestStudioImageFillToolOpen("reference-palette", at)).toEqual({ outcome: "unhandled" });
    const pending = getStudioImageFillToolRequestSnapshot();
    const handlers = options();
    const { rerender } = renderHook(
      (current) => useStudioInspectorImageToolRequests(current),
      { initialProps: handlers },
    );
    expect(handlers.changeInspectorLayout).toHaveBeenCalledWith({
      primary: "properties", image: "quick", document: "canvas",
    });
    expect(handlers.onAnnounce).toHaveBeenCalledWith("선택한 그림 레이어의 참조 색상 채색을 열었어요.");
    expect(getStudioImageFillToolRequestSnapshot()).toBe(pending);
    expect(getStudioImageFillToolRequestSnapshot()?.at).toBe(at);
    rerender({ ...handlers, panelOpen: true });
    expect(handlers.changeInspectorLayout).toHaveBeenCalledTimes(1);
    expect(handlers.onAnnounce).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["노멀맵", () => requestStudioShadingAssistOpen("normal-map"), getStudioShadingAssistRequestSnapshot],
    ["그림 편집", () => requestStudioFreeLayerEdit("remove"), getStudioFreeLayerEditRequestSnapshot],
  ] as const)("%s 요청도 늦게 마운트된 빠른 수정 탭으로 이어진다", (_name, request, snapshot) => {
    expect(request()).toEqual({ outcome: "unhandled" });
    const handlers = options();
    renderHook(() => useStudioInspectorImageToolRequests(handlers));
    expect(handlers.setTool).toHaveBeenCalledWith("select");
    expect(handlers.setRightPanelOpen).toHaveBeenCalledWith(true);
    expect(handlers.changeInspectorLayout).toHaveBeenCalledWith({
      primary: "properties", image: "quick", document: "canvas",
    });
    expect(handlers.onAnnounce).toHaveBeenCalledTimes(1);
    expect(snapshot()).not.toBeNull();
  });

  it("60초가 지난 세 종류의 요청은 패널을 다시 열지 않고 버린다", () => {
    const expired = Date.now() - STUDIO_IMAGE_FILL_TOOL_REQUEST_TTL_MS - 1;
    requestStudioImageFillToolOpen("reference-palette", expired);
    requestStudioShadingAssistOpen("normal-map", expired);
    requestStudioFreeLayerEdit("remove", expired);
    const handlers = options();
    renderHook(() => useStudioInspectorImageToolRequests(handlers));
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
    expect(getStudioShadingAssistRequestSnapshot()).toBeNull();
    expect(getStudioFreeLayerEditRequestSnapshot()).toBeNull();
    expect(handlers.changeInspectorLayout).not.toHaveBeenCalled();
    expect(handlers.setRightPanelOpen).not.toHaveBeenCalled();
    expect(handlers.onAnnounce).not.toHaveBeenCalled();
  });

  it("현재보다 미래에 기록된 잘못된 요청도 재생하지 않는다", () => {
    requestStudioFreeLayerEdit("remove", Date.now() + 60_000);
    const handlers = options();
    renderHook(() => useStudioInspectorImageToolRequests(handlers));
    expect(getStudioFreeLayerEditRequestSnapshot()).toBeNull();
    expect(handlers.changeInspectorLayout).not.toHaveBeenCalled();
  });

  it("뒤늦게 마운트하면 최신 요청의 잠금 안내만 남기고 잠금 해제 뒤 다시 열지 않는다", () => {
    requestStudioImageFillToolOpen("reference-palette");
    requestStudioShadingAssistOpen("normal-map");
    requestStudioFreeLayerEdit("remove");
    const handlers = options({ reviewLocked: true });
    const { rerender } = renderHook(
      (current) => useStudioInspectorImageToolRequests(current),
      { initialProps: handlers },
    );
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
    expect(getStudioShadingAssistRequestSnapshot()).toBeNull();
    expect(getStudioFreeLayerEditRequestSnapshot()).toBeNull();
    expect(handlers.changeInspectorLayout).not.toHaveBeenCalled();
    expect(handlers.setRightPanelOpen).not.toHaveBeenCalled();
    expect(handlers.onAnnounce).toHaveBeenCalledTimes(1);
    expect(handlers.onAnnounce).toHaveBeenCalledWith(expect.stringContaining("검토 잠금"));
    rerender({ ...handlers, reviewLocked: false });
    expect(handlers.changeInspectorLayout).not.toHaveBeenCalled();
  });

  it("같은 도구를 다시 누른 새 요청은 처리하고 재렌더 때문에 중복 실행하지 않는다", () => {
    requestStudioImageFillToolOpen("reference-palette");
    const handlers = options();
    const { rerender } = renderHook(
      (current) => useStudioInspectorImageToolRequests(current),
      { initialProps: handlers },
    );
    act(() => { requestStudioImageFillToolOpen("reference-palette"); });
    rerender({ ...handlers, panelOpen: true });
    expect(handlers.changeInspectorLayout).toHaveBeenCalledTimes(2);
    expect(handlers.onAnnounce).toHaveBeenCalledTimes(1);
  });

  it("이미지가 없으면 대상 안내를 남기고 이후 이미지 선택을 위한 요청을 보존한다", () => {
    requestStudioImageFillToolOpen("reference-palette");
    const handlers = options({ selected: null });
    renderHook(() => useStudioInspectorImageToolRequests(handlers));
    expect(handlers.setRightPanelOpen).toHaveBeenCalledWith(true);
    expect(handlers.setTool).not.toHaveBeenCalled();
    expect(getStudioImageFillToolRequestSnapshot()?.tool).toBe("reference-palette");
    expect(handlers.onAnnounce).toHaveBeenCalledWith(expect.stringContaining("그림 레이어를 먼저"));
  });

  it("같은 밀리초의 여러 요청 중 마지막 도구만 남기고 이전 도구를 버린다", () => {
    requestStudioImageFillToolOpen("reference-palette");
    requestStudioShadingAssistOpen("normal-map");
    requestStudioFreeLayerEdit("expand");
    const handlers = options();
    renderHook(() => useStudioInspectorImageToolRequests(handlers));
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
    expect(getStudioShadingAssistRequestSnapshot()).toBeNull();
    expect(getStudioFreeLayerEditRequestSnapshot()?.mode).toBe("expand");
    expect(handlers.changeInspectorLayout).toHaveBeenCalledTimes(1);
    expect(handlers.onAnnounce).toHaveBeenCalledTimes(1);
  });

  it("마운트 해제 뒤에는 이벤트를 처리하지 않는다", () => {
    const handlers = options();
    const { unmount } = renderHook(() => useStudioInspectorImageToolRequests(handlers));
    unmount();
    expect(requestStudioImageFillToolOpen("auto-color")).toEqual({ outcome: "unhandled" });
    expect(handlers.changeInspectorLayout).not.toHaveBeenCalled();
  });
});
