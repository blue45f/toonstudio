// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MarketTurntableSource } from "../models/market-turntable-source";
import { useI18n } from "@/shared/lib/i18n";

import Market3dTurntablePreviewCard from "./Market3dTurntablePreviewCard";

const stage = { setView: vi.fn(), resize: vi.fn(), dispose: vi.fn() };
const createStage = vi.fn(async () => stage);
vi.mock("../models/market-turntable-renderer", () => ({ createMarketTurntable: () => createStage() }));

const SHAPES: MarketTurntableSource = { kind: "shapes", recipeId: "market-procedural/space/scifi-corridor" };
const MODEL: MarketTurntableSource = { kind: "glb", url: "/chair.glb", poster: "/chair.png", bytes: 10 };

function renderStage(source: MarketTurntableSource = SHAPES) {
  return render(<Market3dTurntablePreviewCard name="SF 코리도어 베이" source={source} fallback={<img src="/chair.png" alt="의자" />} />);
}
const openPanel = () => fireEvent.click(screen.getByRole("button", { name: "각도·빛·선 조절" }));

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Market3dTurntablePreviewCard (T-046)", () => {
  it("솔리드·와이어프레임·웹툰 툰라인 모드를 전환하고 각도/키보드 회전·초기화를 처리한다", async () => {
    renderStage();
    openPanel();

    const card = screen.getByTestId("market-3d-turntable-card");
    await waitFor(() => expect(card.getAttribute("data-stage")).toBe("ready"));
    expect(card.getAttribute("data-preview-mode")).toBe("solid");
    expect(screen.getByTestId("market-3d-angle-readout").textContent).toContain("수평 35°");

    fireEvent.click(screen.getByTestId("market-3d-mode-wireframe"));
    expect(card.getAttribute("data-preview-mode")).toBe("wireframe");
    expect(stage.setView).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "wireframe" }));

    fireEvent.click(screen.getByTestId("market-3d-mode-toon-line"));
    expect(card.getAttribute("data-preview-mode")).toBe("toon-line");
    expect(stage.setView).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "toon-line" }));

    const viewport = screen.getByTestId("market-3d-turntable-viewport");
    fireEvent.keyDown(viewport, { key: "ArrowRight" });
    expect(screen.getByTestId("market-3d-angle-readout").textContent).toContain("수평 50°");

    fireEvent.change(screen.getByTestId("market-3d-yaw-slider"), { target: { value: "180" } });
    expect(screen.getByTestId("market-3d-angle-readout").textContent).toContain("수평 180°");

    fireEvent.click(screen.getByTestId("market-3d-reset-btn"));
    expect(screen.getByTestId("market-3d-angle-readout").textContent).toContain("수평 35°");
    expect(card.getAttribute("data-preview-mode")).toBe("solid");
  });

  it("prefers-reduced-motion: reduce 환경에서는 360도 자동 회전 버튼을 안전하게 비활성화한다", () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addListener: () => undefined,
          removeListener: () => undefined,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    });

    try {
      renderStage();
    openPanel();
      const spinBtn = screen.getByTestId("market-3d-autospin-btn") as HTMLButtonElement;
      expect(spinBtn.disabled).toBe(true);
      expect(spinBtn.getAttribute("aria-label")).toContain("움직임 줄이기");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("처음에는 그림과 조절 단추 하나만 보이고 Esc로 조절 판을 닫는다", () => {
    renderStage();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    openPanel();
    expect(screen.getByRole("group", { name: "빛" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "빛" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "각도·빛·선 조절" }));
  });

  it("그림을 끌면 돌아가고, 큰 모델은 그때 처음 받는다", async () => {
    renderStage(MODEL);
    expect(createStage).not.toHaveBeenCalled();
    const viewport = screen.getByTestId("market-3d-turntable-viewport");
    fireEvent.pointerDown(viewport, { clientX: 200, clientY: 100 });
    fireEvent.pointerMove(viewport, { clientX: 100, clientY: 100 });
    fireEvent.pointerUp(viewport);
    expect(viewport.getAttribute("aria-valuenow")).toBe("95");
    await waitFor(() => expect(stage.setView).toHaveBeenCalledWith(expect.objectContaining({ yaw: 95 })));
  });

  it("3D를 그릴 수 없으면 소재 그림과 재시도 버튼을 보이고 쓸 수 없는 조절은 감춘다", async () => {
    createStage.mockRejectedValueOnce(new Error("WebGL 없음"));
    const { container } = renderStage();
    await waitFor(() => expect(screen.getByTestId("market-3d-turntable-card").getAttribute("data-stage")).toBe("failed"));
    expect(container.querySelector('img[src="/chair.png"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "각도·빛·선 조절" })).toBeNull();
    fireEvent.click(screen.getByTestId("market-3d-retry-btn"));
    await waitFor(() => expect(screen.getByTestId("market-3d-turntable-card").getAttribute("data-stage")).toBe("ready"));
  });
});
