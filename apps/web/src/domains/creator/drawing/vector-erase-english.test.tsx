// @vitest-environment jsdom

/** 영어 화면의 «교점까지 지우기»와 선 굵기 칸에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioLineWidthAdjustmentPanel } from "../brush/StudioLineWidthAdjustmentPanel";
import { runStudioVectorEraseToIntersectionAt } from "../cuttoon-edit/studio-host-raster-edit-and-shape-helpers";

import { loadStudioVectorErase } from "./vector-erase-loader";

import type { El } from "../studio-element-model";

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 «교점까지 지우기»와 선 굵기", () => {
  it("선 굵기 칸은 고르는 이름과 안내까지 영어다", () => {
    const { container } = render(<StudioLineWidthAdjustmentPanel hasSelectedVectorStroke selectedVectorStrokeWidth={6} canRestoreOriginalWidth onRestoreOriginalWidth={vi.fn()} onToggleEraseToIntersection={vi.fn()} onApply={vi.fn()} />);
    expect(container.textContent).toContain("Erase up to intersection");
    fireEvent.click(screen.getByRole("button", { name: "Middle" }));
    fireEvent.click(screen.getByRole("button", { name: "Scale (×)" }));
    expect(container.textContent).toContain("Middle only");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("지운 결과와 기다려 달라는 알림도 영어로 말한다", async () => {
    const line = (id: string, points: number[]) => ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke: "#000", strokeWidth: 2, x: 0, y: 0 }) as unknown as El;
    const announce = vi.fn();
    const press = () => runStudioVectorEraseToIntersectionAt({
      x: 70, y: 50, elements: [line("across", [0, 50, 100, 50]), line("down", [40, 0, 40, 100])], groups: [], allocateId: () => "new", commit: () => true, setError: vi.fn(), announceDrawingShortcut: announce,
    });
    press();
    await loadStudioVectorErase();
    press();
    expect(announce.mock.calls.map(([text]) => text)).toEqual(["Getting “Erase up to intersection” ready. Tap again in a moment.", "Erase up to intersection · Part removed"]);
  });
});
