// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { DrawingClarityContext, type DrawingClarityState } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import { setStudioWorkspaceArranging } from "../project/workspace-arrangement";
import { StudioShellFloatingLayoutManager } from "./StudioShellFloatingLayoutManager";
import { StudioShellFloatingLayoutContext, useStudioShellFloatingLayout } from "./studio-shell-floating-layout-context";
import { requestStudioShellFloatingLayoutManagerOpen } from "./studio-shell-floating-layout-events";
import { subscribeStudioMobileDeviceGuide } from "./mobile-device-guide-channel";

vi.mock("@/shared/hooks/use-media-query", () => ({ useMediaQuery: () => false }));
vi.mock("./StudioShellFloatingTarget", () => ({ StudioShellFloatingTarget: ({ children }: { children: ReactNode }) => children }));
const clarity: DrawingClarityState = { active: true, available: true, panel: null, open: vi.fn(), reveal: vi.fn(), close: vi.fn(), chooseSimple: vi.fn(), showSavedLayout: vi.fn() };
afterEach(() => { cleanup(); setStudioWorkspaceArranging(false); });
function Surface({ active = true, failure = false }: { readonly active?: boolean; readonly failure?: boolean }) {
  const runtime = useStudioShellFloatingLayout();
  return <DrawingClarityContext.Provider value={{ ...clarity, active }}><StudioShellFloatingLayoutContext.Provider value={{ ...runtime, failure: failure ? "storage-unavailable" : null }}>
    <div data-studio-editor="true"><button data-studio-clarity-more-trigger="true" onClick={event => requestStudioShellFloatingLayoutManagerOpen(event.currentTarget)}>더보기</button><StudioShellFloatingLayoutManager /></div>
  </StudioShellFloatingLayoutContext.Provider></DrawingClarityContext.Provider>;
}
describe("화면과 작업 환경의 목적별 진입", () => {
  it("정상 기본 화면의 상시 보기 설정을 접고 같은 More에서 열어 Escape 뒤 실제 진입점으로 복귀한다", () => {
    render(<Surface />); const trigger = screen.getByRole("button", { name: "더보기" });
    expect(document.querySelector("[data-studio-shell-view-options]")?.hasAttribute("hidden")).toBe(true);
    fireEvent.click(trigger);
    expect(screen.getByRole("heading", { name: "화면과 작업 환경" })).toBeTruthy();
    const close = screen.getByRole("button", { name: "보기 설정 닫기" }); expect(document.activeElement).toBe(close);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull(); expect(document.activeElement).toBe(trigger);
  });
  it("실제 document host처럼 Provider 밖에 있어도 연결된 상단으로 기본 화면을 알고 More 진입·복귀를 유지한다", async () => {
    function SiblingHost({ simple }: { readonly simple: boolean }) { return <>
      <div data-studio-editor="true"><header key={simple ? "drawing" : "legacy"} id="studio-menubar" data-studio-drawing-clarity-header={simple ? "true" : undefined}>
        <button data-studio-clarity-more-trigger="true" onClick={event => requestStudioShellFloatingLayoutManagerOpen(event.currentTarget)}>동일 화면 더보기</button>
      </header></div><StudioShellFloatingLayoutManager />
    </>; }
    const view = render(<SiblingHost simple />), trigger = screen.getByRole("button", { name: "동일 화면 더보기" });
    await waitFor(() => expect(document.querySelector("[data-studio-shell-view-options]")?.hasAttribute("hidden")).toBe(true));
    fireEvent.click(trigger); expect(screen.getByRole("heading", { name: "화면과 작업 환경" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" }); expect(document.activeElement).toBe(trigger);
    expect(document.querySelector("[data-studio-shell-view-options]")?.hasAttribute("hidden")).toBe(true);
    view.rerender(<SiblingHost simple={false} />);
    await waitFor(() => expect(document.querySelector("[data-studio-shell-view-options]")?.hasAttribute("hidden")).toBe(false));
    expect(screen.getByRole("button", { name: /보기 설정/ })).toBeTruthy();
  });
  it("기존 무인수 요청과 비Clarity launcher는 그대로 지원한다", () => {
    render(<Surface active={false} />); expect(screen.getByRole("button", { name: /보기 설정/ })).toBeTruthy();
    act(() => requestStudioShellFloatingLayoutManagerOpen()); expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "보기 설정 닫기" }));
    expect(screen.getByRole("button", { name: /보기 설정/ })).toBe(document.activeElement);
  });
  it("기기 안내 표면이 있으면 화면과 작업 환경에서 '이 기기에서 할 수 있는 작업'을 연다(태블릿 쉬는 화면의 알약 대신)", () => {
    const guide = document.createElement("aside");
    guide.setAttribute("data-studio-device-guide-surface", "studio-editor-canvas");
    document.body.append(guide);
    const opened = vi.fn();
    const unsubscribe = subscribeStudioMobileDeviceGuide("studio-editor-canvas", opened);
    try {
      render(<Surface />);
      fireEvent.click(screen.getByRole("button", { name: "더보기" }));
      const entry = screen.getByRole("button", { name: "이 기기에서 할 수 있는 작업" });
      fireEvent.click(entry);
      expect(opened).toHaveBeenCalledWith(entry);
    } finally {
      unsubscribe();
      guide.remove();
    }
  });
  it("기기 안내 표면이 없으면(데스크톱) 그 항목을 두지 않는다", () => {
    render(<Surface />);
    fireEvent.click(screen.getByRole("button", { name: "더보기" }));
    expect(screen.queryByRole("button", { name: "이 기기에서 할 수 있는 작업" })).toBeNull();
  });
  it("배치 편집 중이거나 설정 저장 실패이면 원래 즉시 접근을 유지한다", () => {
    const view = render(<Surface failure />);
    expect(document.querySelector("[data-studio-shell-view-options]")?.hasAttribute("hidden")).toBe(false);
    view.rerender(<Surface />); act(() => setStudioWorkspaceArranging(true));
    expect(document.querySelector("[data-studio-shell-view-options]")?.hasAttribute("hidden")).toBe(false);
    expect(screen.getByRole("button", { name: /배치 편집 중/ })).toBeTruthy();
  });
});
