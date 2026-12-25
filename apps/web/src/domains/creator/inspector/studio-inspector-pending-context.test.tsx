// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getStudioImageFillToolRequestSnapshot, requestStudioImageFillToolOpen, takeStudioImageFillToolRequest } from "../ai/studio-image-fill-tools-open-request";
import { takeStudioFreeLayerEditRequest } from "../ai/studio-free-image-layer-edit-request";
import { useStudioImageFillToolFocus } from "../ai/useStudioImageFillToolFocus";
import { takeStudioShadingAssistRequest } from "../shading/studio-shading-assist-open-request";
import { DEFAULT_STUDIO_INSPECTOR_LAYOUT } from "../studio-inspector-layout";
import { StudioInspectorContextRouteSync } from "../StudioInspectorContextRouteSync";
import { useStudioInspectorImageToolRequests, type StudioInspectorImageToolRequestOptions } from "./useStudioInspectorImageToolRequests";

import type { StudioInspectorLayout } from "../studio-inspector-layout";

import { useI18n } from "@/shared/lib/i18n";

type FillTool = "auto-color" | "line-cleanup";
function FocusTarget({ tool }: { tool: FillTool }) {
  const ref = useStudioImageFillToolFocus<HTMLDivElement>(tool);
  return <div ref={ref}><button type="button" data-studio-fill-tool-focus>요청한 채우기 도구</button></div>;
}
function Inspector({ tool, layout, onChange }: { tool: FillTool; layout: StudioInspectorLayout; onChange: (layout: StudioInspectorLayout) => void }) {
  const options: StudioInspectorImageToolRequestOptions = {
    selected: { id: "art", type: "image", src: "data:original", x: 0, y: 0, width: 64, height: 64, rotation: 0 },
    masterEditMode: false, groups: [], reviewLocked: false, collaborationLocked: false,
    readable: true, workAssetReason: null, filterAvailable: true, drawing: false, panelOpen: true,
    layout, changeInspectorLayout: onChange, setTool: vi.fn(), setRightPanelOpen: vi.fn(), onAnnounce: vi.fn(),
  };
  const requestedImageTool = useStudioInspectorImageToolRequests(options);
  return <>
    <StudioInspectorContextRouteSync contentMode="selection" selectedType="image" layout={layout} activeImageTool={requestedImageTool} onChange={onChange} />
    <output data-testid="active-image-section">{layout.image}</output>
    {layout.image === "fill" ? <FocusTarget tool={tool} /> : null}
  </>;
}
function ClosedInspector({ tool }: { tool: FillTool }) {
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState<StudioInspectorLayout>(DEFAULT_STUDIO_INSPECTOR_LAYOUT);
  return <>
    <button type="button" onClick={() => {
      requestStudioImageFillToolOpen(tool, Date.now(), { wakeInspector: false });
      setLayout(current => ({ ...current, primary: "properties", image: "fill" })); setOpen(true);
    }}>채우기 도구 열기</button>
    {open ? <Inspector tool={tool} layout={layout} onChange={setLayout} /> : null}
  </>;
}
beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals();
  const request = getStudioImageFillToolRequestSnapshot(); if (request) takeStudioImageFillToolRequest(request.tool);
  takeStudioShadingAssistRequest(); takeStudioFreeLayerEditRequest();
});

describe("닫힌 Inspector의 명시 요청과 새 선택 문맥", () => {
  it.each(["auto-color", "line-cleanup"] as const)("%s 요청이 초기 Quick 정리에 덮이지 않고 실제 도구에 초점을 준다", async tool => {
    render(<ClosedInspector tool={tool} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "채우기 도구 열기" })); });
    await waitFor(() => expect(screen.getByTestId("active-image-section").textContent).toBe("fill"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "요청한 채우기 도구" }));
    expect(getStudioImageFillToolRequestSnapshot()).toBeNull();
  });
});

describe("칠하는 동안 여는 레이어 목록", () => {
  const sheet = (primary: StudioInspectorLayout["primary"]): StudioInspectorLayout => ({ ...DEFAULT_STUDIO_INSPECTOR_LAYOUT, primary, image: "fill" });
  const draw = (layout: StudioInspectorLayout, onChange: (layout: StudioInspectorLayout) => void, selectedType = "draw", activeImageTool: "fill" | null = "fill") => (
    <StudioInspectorContextRouteSync contentMode="selection" selectedType={selectedType} layout={layout} activeImageTool={activeImageTool} onChange={onChange} />
  );

  it("채우기를 든 채 레이어 목록을 열거나 레이어를 골라 선택이 바뀌어도 목록이 닫히지 않는다", () => {
    const onChange = vi.fn();
    const opened = render(draw(sheet("layers"), onChange));
    opened.rerender(draw(sheet("layers"), onChange, "image"));
    opened.rerender(draw(sheet("properties"), onChange, "image"));
    opened.rerender(draw(sheet("layers"), onChange, "image"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("레이어 목록을 보다가 채우기를 들면 채우기 칸을 연다", () => {
    const onChange = vi.fn();
    const opened = render(draw(sheet("layers"), onChange, "draw", null));
    onChange.mockClear();
    opened.rerender(draw(sheet("layers"), onChange));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(sheet("properties"));
  });
});
