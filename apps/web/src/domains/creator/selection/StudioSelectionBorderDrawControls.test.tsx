// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_SELECTION_BORDER_DRAW_I18N_EN, STUDIO_SELECTION_BORDER_DRAW_I18N_KO } from "./studio-selection-border-draw-i18n";

import { StudioSelectionWorkbenchPanel } from "../StudioSelectionWorkbenchPanel";
import { emptyPixelSelection, rectSelectionPolygon, type PixelSelection } from "../studio-selection-tools";

import type { StudioSelectionBorderDrawOutcome } from "./studio-selection-border-draw-apply";

afterEach(cleanup);

const selection: PixelSelection = {
  ...emptyPixelSelection(),
  subpaths: [{ mode: "add", points: rectSelectionPolygon({ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }) }],
};
const base = {
  selection,
  operation: "replace" as const,
  imageSource: "data:image/png;base64,AAA",
  scopeKey: "image",
  storage: null,
  displayWidth: 320,
  displayHeight: 160,
  onCommitSelection: vi.fn(),
};
const drawButton = () => screen.getByRole("button", { name: "선택 테두리를 현재 색 #7c5cfc로 그리기" });

describe("선택 테두리 그리기 컨트롤", () => {
  it("처리기와 색이 연결된 호출부에서만 보이고, 고른 위치·두께·가장자리 설정으로 그린 뒤 결과를 알린다", async () => {
    const { rerender } = render(<StudioSelectionWorkbenchPanel {...base} />);
    expect(screen.queryByText("현재 색으로 테두리 그리기")).toBeNull();

    let finish: (outcome: StudioSelectionBorderDrawOutcome) => void = () => undefined;
    const onDrawBorder = vi.fn((_request: unknown, _signal: AbortSignal) => new Promise<StudioSelectionBorderDrawOutcome>((resolve) => {
      finish = resolve;
    }));
    rerender(<StudioSelectionWorkbenchPanel {...base} onDrawBorder={onDrawBorder} drawColor="#7c5cfc" />);
    fireEvent.click(screen.getByRole("button", { name: "선택 테두리 바깥쪽" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "캔버스 가장자리에도 그리기" }));
    fireEvent.click(drawButton());
    expect(onDrawBorder).toHaveBeenCalledWith({ widthPx: 8, placement: "outside", canvasEdge: false, color: "#7c5cfc" }, expect.any(AbortSignal));
    expect(screen.getByText("현재 색으로 선택 테두리를 그리고 있어요.")).toBeTruthy();
    // 그리는 동안 테두리 선택과 다른 선택 작업도 잠근다.
    expect((screen.getByRole("button", { name: "선택 영역을 테두리로 바꾸기" }) as HTMLButtonElement).disabled).toBe(true);
    expect((drawButton() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish("applied"));
    expect(screen.getByText("바깥쪽 테두리 8px를 현재 색으로 그렸어요. 실행 취소로 되돌릴 수 있어요.")).toBeTruthy();
    expect((drawButton() as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(drawButton());
    await act(async () => finish("empty"));
    expect(screen.getByText("그릴 테두리가 없어요. 위치나 캔버스 가장자리 설정을 바꿔 보세요.")).toBeTruthy();
  });

  it("선택이 바뀌면 진행 중인 그리기를 취소하고 알림을 남기지 않는다", async () => {
    let signal: AbortSignal | null = null;
    let finish: (outcome: StudioSelectionBorderDrawOutcome) => void = () => undefined;
    const onDrawBorder = vi.fn((_request: unknown, next: AbortSignal) => {
      signal = next;
      return new Promise<StudioSelectionBorderDrawOutcome>((resolve) => {
        finish = resolve;
      });
    });
    const { rerender } = render(<StudioSelectionWorkbenchPanel {...base} onDrawBorder={onDrawBorder} drawColor="#7c5cfc" />);
    fireEvent.click(drawButton());
    rerender(<StudioSelectionWorkbenchPanel {...base} selection={{ ...selection }} onDrawBorder={onDrawBorder} drawColor="#7c5cfc" />);
    expect(signal!.aborted).toBe(true);
    await act(async () => finish("cancelled"));
    expect(screen.queryByText(/그렸어요/)).toBeNull();
    expect((drawButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("쓸 선택이 없으면 잠그고, 두 로케일의 문구 키가 같다", () => {
    render(<StudioSelectionWorkbenchPanel {...base} selection={null} onDrawBorder={vi.fn()} drawColor="#7c5cfc" />);
    expect((drawButton() as HTMLButtonElement).disabled).toBe(true);
    expect(Object.keys(STUDIO_SELECTION_BORDER_DRAW_I18N_EN).sort()).toEqual(Object.keys(STUDIO_SELECTION_BORDER_DRAW_I18N_KO).sort());
  });
});
