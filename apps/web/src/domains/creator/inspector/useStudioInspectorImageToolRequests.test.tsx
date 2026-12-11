// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requestStudioFreeLayerEdit, takeStudioFreeLayerEditRequest } from "../ai/studio-free-image-layer-edit-request";
import { getStudioImageFillToolRequestSnapshot, requestStudioImageFillToolOpen, takeStudioImageFillToolRequest } from "../ai/studio-image-fill-tools-open-request";
import { StudioProductionWorkflowPanel } from "../ai/StudioProductionWorkflowPanel";
import { useStudioImageFillToolFocus } from "../ai/useStudioImageFillToolFocus";
import { getStudioShadingAssistRequestSnapshot, requestStudioShadingAssistOpen, takeStudioShadingAssistRequest } from "../shading/studio-shading-assist-open-request";
import { DEFAULT_STUDIO_INSPECTOR_LAYOUT } from "../studio-inspector-layout";
import { useStudioImageToolInspectorWake } from "./useStudioImageToolInspectorWake";
import { useStudioInspectorImageToolRequests, type StudioInspectorImageToolRequestOptions } from "./useStudioInspectorImageToolRequests";

import type { ImageEl } from "../studio-element-model";
import type { StudioInspectorRoute } from "../studio-inspector-layout";

import { useI18n } from "@/shared/lib/i18n";

const target: ImageEl = { id: "art", type: "image", src: "data:original", x: 0, y: 0, width: 100, height: 100, rotation: 0 };
function options(overrides: Partial<StudioInspectorImageToolRequestOptions> = {}): StudioInspectorImageToolRequestOptions {
  return { selected: target, masterEditMode: false, groups: [], reviewLocked: false, collaborationLocked: false,
    readable: true, workAssetReason: null, drawing: false, panelOpen: true, filterAvailable: true,
    layout: DEFAULT_STUDIO_INSPECTOR_LAYOUT, setTool: vi.fn(), setRightPanelOpen: vi.fn(), changeInspectorLayout: vi.fn(), onAnnounce: vi.fn(), ...overrides };
}
function FocusTarget() {
  const ref = useStudioImageFillToolFocus<HTMLDivElement>("reference-palette");
  return <div ref={ref}><button type="button" data-studio-fill-tool-focus>참조 그림 선택</button></div>;
}
function Inspector({ input }: { input: StudioInspectorImageToolRequestOptions }) {
  useStudioInspectorImageToolRequests(input);
  return input.layout.primary === "properties" && input.layout.image === "quick" ? <FocusTarget /> : null;
}
beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals();
  const fill = getStudioImageFillToolRequestSnapshot(); if (fill) takeStudioImageFillToolRequest(fill.tool);
  takeStudioShadingAssistRequest(); takeStudioFreeLayerEditRequest();
});

describe("닫힌 이미지 도구 인스펙터 깨우기", () => {
  it("속성을 미리 열지 않은 제작 단계에서 호스트를 깨우고 검사를 거쳐 참조 도구에 초점을 준다", async () => {
    const wake = vi.fn<(route: StudioInspectorRoute) => void>(), announce = vi.fn(), leave = vi.fn();
    function ClosedHost() {
      const [open, setOpen] = useState(false);
      const [layout, setLayout] = useState(DEFAULT_STUDIO_INSPECTOR_LAYOUT);
      useStudioImageToolInspectorWake((route) => { wake(route); setLayout((value) => ({ ...value, ...route })); setOpen(true); });
      return <>
        <StudioProductionWorkflowPanel planningDisabled={false} hasSelectedImage={true} onOpenImageInspector={(image) => { const route: StudioInspectorRoute = { primary: "properties", image }; wake(route); setLayout((value) => ({ ...value, ...route })); setOpen(true); }} onOpenScenario={vi.fn()} onOpenComposition={vi.fn()}
          onOpenPose={vi.fn()} onOpenLayerEdit={vi.fn()} onOpenShadingDepth={vi.fn()} onLeavePopover={leave} onAnnounce={announce} />
        {open ? <Inspector input={options({ layout, changeInspectorLayout: setLayout, onAnnounce: announce })} /> : null}
      </>;
    }
    render(<ClosedHost />);
    expect(screen.queryByRole("button", { name: "참조 그림 선택" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /채색$/ }));
    fireEvent.click(screen.getByRole("button", { name: "참조 팔레트로 채색" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "참조 그림 선택" })));
    expect(wake).toHaveBeenCalledExactlyOnceWith({ primary: "properties", image: "quick" });
    expect(leave).toHaveBeenCalledTimes(1);
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
    expect(announce).toHaveBeenCalledWith(expect.stringContaining("그림 도구 패널을 여는 중"));
    expect(announce).toHaveBeenCalledWith(expect.stringContaining("참조 색상 채색을 열었어요"));
  });
  it.each([
    ["master", { masterEditMode: true }],
    ["hidden", { selected: { ...target, hidden: true } }],
    ["review", { reviewLocked: true }],
    ["collaboration", { collaborationLocked: true }],
    ["unreadable", { readable: false }],
    ["team asset", { workAssetReason: "원본 읽기 전용" }],
  ] satisfies ReadonlyArray<readonly [string, Partial<StudioInspectorImageToolRequestOptions>]>)("lazy mount 시 현재 %s 조건으로 거절하며 잠금 해제 뒤 자동 재실행하지 않는다", (_name, patch) => {
    expect(requestStudioImageFillToolOpen("reference-palette").outcome).toBe("unhandled");
    const input = options(patch);
    const view = renderHook(({ value }) => useStudioInspectorImageToolRequests(value), { initialProps: { value: input } });
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
    expect(input.changeInspectorLayout).not.toHaveBeenCalled();
    expect(input.onAnnounce).toHaveBeenCalledWith(expect.stringContaining("쓸 수 없어요"));
    view.rerender({ value: options({ changeInspectorLayout: input.changeInspectorLayout }) });
    expect(input.changeInspectorLayout).not.toHaveBeenCalled();
  });
  it("그림이 없는 요청은 알림만 남기고 이후 실제 선택을 다시 검사한다", () => {
    requestStudioImageFillToolOpen("auto-color");
    const input = options({ selected: null });
    const view = renderHook(({ value }) => useStudioInspectorImageToolRequests(value), { initialProps: { value: input } });
    expect(getStudioImageFillToolRequestSnapshot()?.tool).toBe("auto-color");
    expect(input.onAnnounce).toHaveBeenCalledWith(expect.stringContaining("그림 레이어를 먼저"));
    view.rerender({ value: { ...input, selected: target } });
    expect(input.changeInspectorLayout).toHaveBeenLastCalledWith(expect.objectContaining({ primary: "properties", image: "fill" }));
  });
  it("깊이·노멀·영역 보완도 같은 정본 wake 경로를 사용하고 자동 생성하지 않는다", () => {
    const wake = vi.fn<(route: StudioInspectorRoute) => void>();
    renderHook(() => useStudioImageToolInspectorWake(wake));
    act(() => {
      expect(requestStudioShadingAssistOpen("depth").outcome).toBe("opening");
      expect(requestStudioShadingAssistOpen("normal-map").outcome).toBe("opening");
      expect(requestStudioFreeLayerEdit("remove").outcome).toBe("opening");
    });
    expect(wake).toHaveBeenCalledTimes(3);
    expect(wake).toHaveBeenCalledWith({ primary: "layers" });
    expect(getStudioShadingAssistRequestSnapshot()?.geometry).toBe("normal-map");
  });
  it("동기 검사를 통과한 기존 호스트는 승인된 탭으로 깨우고 거절된 요청은 깨우지 않는다", () => {
    const wake = vi.fn<(route: StudioInspectorRoute) => void>();
    const input = options();
    const view = renderHook(({ value }) => { useStudioImageToolInspectorWake(wake); useStudioInspectorImageToolRequests(value); }, { initialProps: { value: input } });
    act(() => { expect(requestStudioImageFillToolOpen("line-cleanup").outcome).toBe("opened"); });
    expect(wake).toHaveBeenLastCalledWith({ primary: "properties", image: "fill" });
    wake.mockClear();
    view.rerender({ value: { ...input, reviewLocked: true } });
    act(() => { expect(requestStudioShadingAssistOpen("normal-map").outcome).toBe("unsupported"); });
    expect(wake).not.toHaveBeenCalled();
    expect(getStudioShadingAssistRequestSnapshot()).toBeNull();
  });
  it("유효 시간이 지난 요청은 도구로 보내지 않는다", () => {
    requestStudioImageFillToolOpen("reference-palette", Date.now() - 60_001);
    const input = options();
    renderHook(() => useStudioInspectorImageToolRequests(input));
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
    expect(input.changeInspectorLayout).not.toHaveBeenCalled();
  });
});
