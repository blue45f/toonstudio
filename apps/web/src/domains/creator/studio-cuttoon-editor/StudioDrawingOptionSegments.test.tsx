// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioDrawingQuickErgonomicsBar, type StudioDrawingErgonomicsSession } from "./StudioDrawingQuickErgonomicsBar";

afterEach(cleanup);

const session: StudioDrawingErgonomicsSession = {
  uiDensityMode: "simple", activeSurfaceReviewLocked: false, pageEditLocked: false, canvasInteractionBlocked: false, scopedCanvasDrawingAvailable: false,
  tool: "draw", drawMode: "pen", activatePrimaryCanvasTool: vi.fn(), strokeWidth: 8, setStrokeWidth: vi.fn(), stabilizer: 1, setStabilizer: vi.fn(),
  showWebtoonGuides: false, setShowWebtoonGuides: vi.fn(), effScale: 1.5, setZoom: vi.fn(), zoomLocked: false, viewTransformSuppressed: false,
  bg3dOpen: false, studioLeftToolRailHandlers: { toggleBg3dEditor: vi.fn() }, exportMenuOpen: false, setExportMenuOpen: vi.fn(),
  canvasFlipH: true, quickShapeActive: true, symmetryType: "none", changeStudioSymmetryType: vi.fn(), proDrawPrefs: { sizeLocked: false },
  studioOptionsBarsHandlers: { toggleSizeLock: vi.fn(), toggleCanvasFlip: vi.fn(), openBrushStudio: vi.fn() },
  studioToolBeltContentHandlers: { setActualPixelView: vi.fn() },
};

describe("`옵션` 팝오버의 그림 단추와 더보기", () => {
  it("보정·필압·대칭을 먼저 보여 주고 접힌 도구의 종류와 켜진 개수를 알린다", () => {
    render(<StudioDrawingQuickErgonomicsBar session={session} />);
    const options = screen.getByRole("button", { name: /^옵션 · / });
    fireEvent.click(options);
    const popover = screen.getByRole("group", { name: "그리기 옵션" });
    const more = popover.querySelector<HTMLDetailsElement>("details[data-studio-option-more]");
    if (!more) throw new Error("더보기 접기 누락");
    expect(more.open).toBe(false);
    expect(more.querySelector("summary")?.getAttribute("aria-label")).toMatch(/^필기음·펜촉·재질/u);
    expect(more.querySelector("summary")?.textContent).toContain("필기음·펜촉·재질");
    const front = [...popover.querySelectorAll("button,summary,input")].filter((control) => control === more.querySelector("summary") || !more.contains(control));
    expect(front.length).toBeLessThanOrEqual(18);
    expect([...popover.querySelectorAll("[data-studio-option-segments]")].filter((row) => !more.contains(row)).map((row) => row.getAttribute("data-studio-option-segments")))
      .toEqual(["stabilizer", "pressure", "symmetry"]);
    // 접힌 줄의 개수 + 보이는 줄에서 켠 개수(보정 1) = `옵션 · N개 켜짐`.
    const total = Number(/(\d+)개 켜짐/u.exec(options.textContent ?? "")?.[1]);
    expect(Number(more.querySelector("[data-studio-option-more-count]")?.textContent)).toBe(total - 1);
    for (const radio of popover.querySelectorAll('[role="radio"]')) {
      expect(radio.querySelector("svg[data-studio-option-glyph]")?.childElementCount, radio.textContent ?? "").toBeGreaterThan(0);
      expect(radio.querySelector("span")?.className).toBe("sr-only");
    }
    expect(popover.querySelector('[data-studio-option-value="stabilizer"]')?.textContent).toBe("약함");
    expect(within(popover).getByRole("button", { name: "도형 스냅" }).querySelector(".studio-drawing-option-check")?.getAttribute("data-on")).toBe("true");
    expect(within(popover).getByRole("button", { name: "크기 고정" }).querySelector(".studio-drawing-option-check svg")).toBeNull();
  });
});
