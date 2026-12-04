// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("switches 3D diorama stages interactively via stage tabs", () => {
    mockReducedMotion(false);
    render(<StudioInteractiveMotionStage locale="ko" />);

    const stage = screen.getByTestId("studio-interactive-motion-stage");
    expect(stage.getAttribute("data-active-stage")).toBe("draw");
    expect(stage.getAttribute("data-motion-mode")).toBe("diorama-3d");
    expect(screen.getByText("필압 펜·말풍선으로 바로 첫 컷")).toBeTruthy();

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(3);

    fireEvent.click(tabs[1]!);
    expect(stage.getAttribute("data-active-stage")).toBe("stage3d");
    expect(screen.getByText("3D 공간 돌리고 1초 선화 추출")).toBeTruthy();

    fireEvent.click(tabs[2]!);
    expect(stage.getAttribute("data-active-stage")).toBe("publish");
    expect(screen.getByText("모바일 가독성 확인 후 바로 출고")).toBeTruthy();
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

  it("mounts 3D tilt persona cards and lazy Remotion motion stage inside CreateStartPage", async () => {
    mockReducedMotion(false);
    const { container } = render(
      <MemoryRouter initialEntries={["/create"]}>
        <CreateStartPage />
      </MemoryRouter>,
    );
    expect(container.querySelector('[data-spectrum-domain="draw"]')).not.toBeNull();
    expect(container.querySelector('[data-spectrum-domain="character"]')).not.toBeNull();
    await waitFor(() => {
      expect(screen.getByTestId("studio-interactive-motion-stage")).toBeTruthy();
    });
  });
});
