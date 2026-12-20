// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ATELIER_FLOW_STAGES,
  ATELIER_FLOW_TOTAL_FRAMES,
  atelierFlowStageIndexAtFrame,
} from "@toonstudio/product-tour-film";

import { CreateStartPage } from "../CreateStartPage";
import { StudioInteractiveMotionStage } from "./StudioInteractiveMotionStage";

const originalMatchMedia = window.matchMedia;

function mockReducedMotion(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? matches : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: originalMatchMedia,
  });
});

describe("StudioInteractiveMotionStage & CreateStartPage integration", () => {
  it("maps frames deterministically across the 3 creation stages", () => {
    expect(ATELIER_FLOW_TOTAL_FRAMES).toBe(270);
    expect(ATELIER_FLOW_STAGES).toHaveLength(3);
    expect(atelierFlowStageIndexAtFrame(-10)).toBe(0);
    expect(atelierFlowStageIndexAtFrame(0)).toBe(0);
    expect(atelierFlowStageIndexAtFrame(89)).toBe(0);
    expect(atelierFlowStageIndexAtFrame(90)).toBe(1);
    expect(atelierFlowStageIndexAtFrame(179)).toBe(1);
    expect(atelierFlowStageIndexAtFrame(180)).toBe(2);
    expect(atelierFlowStageIndexAtFrame(269)).toBe(2);
    expect(atelierFlowStageIndexAtFrame(999)).toBe(2);
  });

  it("switches 3D diorama stages via click and roving Arrow/Home/End keyboard navigation", () => {
    mockReducedMotion(false);
    const { container } = render(<StudioInteractiveMotionStage locale="ko" />);

    const stage = screen.getByTestId("studio-interactive-motion-stage");
    expect(stage.getAttribute("data-active-stage")).toBe("draw");
    expect(stage.getAttribute("data-motion-mode")).toBe("diorama-3d");
    expect(screen.getByText("필압 펜·말풍선으로 바로 첫 컷")).toBeTruthy();

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);

    const panel = screen.getByRole("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]?.id);

    // 키보드 방향키(ArrowRight / End / Home)로 로빙 포커스 및 스테이지 프로그레스 세그먼트가 즉시 동기화된다.
    tabs[0]!.focus();
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(stage.getAttribute("data-active-stage")).toBe("stage3d");
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
    expect(screen.getByText("3D 공간 돌리고 1초 선화 추출")).toBeTruthy();

    fireEvent.keyDown(tabs[1]!, { key: "End" });
    expect(stage.getAttribute("data-active-stage")).toBe("publish");
    expect(document.activeElement).toBe(tabs[2]);
    expect(screen.getByText("모바일 가독성 확인 후 바로 출고")).toBeTruthy();

    const segments = [...container.querySelectorAll(".sims-progress-segment")].map((el) =>
      el.getAttribute("data-segment-state"),
    );
    expect(segments).toEqual(["done", "done", "active"]);

    fireEvent.keyDown(tabs[2]!, { key: "Home" });
    expect(stage.getAttribute("data-active-stage")).toBe("draw");
    expect(document.activeElement).toBe(tabs[0]);
  });

  it("renders English locale with zero Korean characters", () => {
    mockReducedMotion(false);
    const { container } = render(<StudioInteractiveMotionStage locale="en" />);
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
  });

  it("disables live playback trigger and keeps safe static 3D fallback under prefers-reduced-motion", () => {
    mockReducedMotion(true);
    render(<StudioInteractiveMotionStage locale="ko" />);

    const stage = screen.getByTestId("studio-interactive-motion-stage");
    expect(stage.getAttribute("data-motion-mode")).toBe("diorama-3d");
    expect(screen.queryByRole("button", { name: /Remotion|모션 릴/iu })).toBeNull();
  });

  it("keeps the motion stage deferred until tools and its preview are opened", async () => {
    mockReducedMotion(false);
    const { container } = render(
      <MemoryRouter initialEntries={["/create"]}>
        <CreateStartPage />
      </MemoryRouter>,
    );
    expect(container.querySelector('[data-spectrum-domain="draw"]')).not.toBeNull();
    expect(container.querySelector('[data-spectrum-domain="character"]')).not.toBeNull();
    expect(screen.queryByTestId("studio-interactive-motion-stage")).toBeNull();
    const toolbox = screen.getByTestId("create-start-toolbox");
    expect(within(toolbox).queryByTestId("create-motion-disclosure")).toBeNull();
    fireEvent.click(within(toolbox).getByLabelText("다른 도구로 시작", { selector: "summary" }));
    fireEvent(toolbox, new Event("toggle"));
    expect(toolbox.hasAttribute("open")).toBe(true);
    expect(screen.queryByTestId("studio-interactive-motion-stage")).toBeNull();
    const preview = within(toolbox).getByTestId("create-motion-disclosure");
    expect(preview.hasAttribute("open")).toBe(false);
    fireEvent.click(within(preview).getByText("움직이는 예시"));
    fireEvent(preview, new Event("toggle"));
    expect(preview.hasAttribute("open")).toBe(true);
    await waitFor(() => {
      expect(within(preview).getByTestId("studio-interactive-motion-stage")).toBeTruthy();
    });
  });
});
