// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveStudioInspectorSelectionLayoutMetrics } from "../inspector/inspector-multi-selection";
import { resetStudioInspectorSectionStateCache } from "../inspector/inspector-section-state";
import { StudioFigmaDesignPanel } from "../StudioAutolayoutDesignPanel";

import type { El, ImageEl } from "../studio-element-model";

beforeEach(() => {
  globalThis.localStorage?.clear();
  resetStudioInspectorSectionStateCache();
});
afterEach(cleanup);

function image(id: string, x: number, y: number): ImageEl {
  return {
    id,
    type: "image",
    src: "data:image/png;base64,AA==",
    x,
    y,
    width: 40,
    height: 20,
    rotation: 0,
  } as ImageEl;
}

function openGeometry(): void {
  fireEvent.click(screen.getByRole("button", { name: /^변형/u }));
}

function renderPanel(elements: readonly El[], onChange = vi.fn()) {
  render(
    <StudioFigmaDesignPanel
      pageWidth={720}
      metrics={resolveStudioInspectorSelectionLayoutMetrics(elements)}
      onChange={onChange}
    />,
  );
  return onChange;
}

describe("StudioFigmaDesignPanel production multi-selection", () => {
  it("레이어를 통째로 골랐으면 레이어의 이름과, 불투명도가 어디에 걸리는지 말한다", () => {
    const metrics = resolveStudioInspectorSelectionLayoutMetrics([image("a", 10, 20), image("b", 90, 60)])!;
    const { rerender } = render(<StudioFigmaDesignPanel pageWidth={720} metrics={{ ...metrics, opacity: 0.3 }} layerName="밑그림" onChange={vi.fn()} />);
    expect(screen.getByText("밑그림 · 모두 2개")).toBeTruthy();
    expect(screen.getByText("불투명도는 레이어 전체에 걸려요")).toBeTruthy();
    expect((screen.getByLabelText("불투명도") as HTMLInputElement).value).toBe("30");
    rerender(<StudioFigmaDesignPanel pageWidth={720} metrics={metrics} onChange={vi.fn()} />);
    expect(screen.getByText("2개 선택 · 공통 속성")).toBeTruthy();
    expect(screen.queryByText("불투명도는 레이어 전체에 걸려요")).toBeNull();
  });

  it("opens total W/H and relative rotation instead of sending the artist back to canvas", () => {
    renderPanel([image("a", 10, 20), image("b", 90, 60)]);
    openGeometry();

    const width = screen.getByLabelText("전체 너비 W") as HTMLInputElement;
    const height = screen.getByLabelText("전체 높이 H") as HTMLInputElement;
    const rotation = screen.getByLabelText("회전(상대)") as HTMLInputElement;
    expect(width.disabled).toBe(false);
    expect(height.disabled).toBe(false);
    expect(rotation.disabled).toBe(false);
    // A marquee stores no shared angle, so the box is an increment that reads 0.
    expect(rotation.value).toBe("0");
    expect(screen.getByText(/지금 비율을 지키면서/u)).toBeTruthy();
    expect(screen.getByText(/선택 중심을 기준/u)).toBeTruthy();
  });

  it("commits one completed total-size or rotation number, never intermediate keystrokes", () => {
    const onChange = renderPanel([image("a", 10, 20), image("b", 90, 60)]);
    openGeometry();

    const width = screen.getByLabelText("전체 너비 W") as HTMLInputElement;
    fireEvent.change(width, { target: { value: "2" } });
    fireEvent.change(width, { target: { value: "20" } });
    fireEvent.change(width, { target: { value: "220" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(width, { key: "Enter" });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ width: 220, resizeAnchor: "top-left" });

    const height = screen.getByLabelText("전체 높이 H") as HTMLInputElement;
    fireEvent.change(height, { target: { value: "120" } });
    fireEvent.keyDown(height, { key: "Enter" });
    // phase-180 attaches the resize anchor to size commits (its pivot feature);
    // the guarantee here is still one completed number per commit.
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ height: 120 }));

    const rotation = screen.getByLabelText("회전(상대)") as HTMLInputElement;
    fireEvent.change(rotation, { target: { value: "15" } });
    fireEvent.blur(rotation);
    expect(onChange).toHaveBeenLastCalledWith({ rotation: 15 });
  });

  it("keeps rotation disabled with a concrete explanation when one member cannot rotate", () => {
    const panel = {
      id: "frame",
      type: "frame",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    } as El;
    renderPanel([panel, image("image", 140, 0)]);
    openGeometry();

    const width = screen.getByLabelText("전체 너비 W") as HTMLInputElement;
    const rotation = screen.getByLabelText("회전(상대)") as HTMLInputElement;
    expect(width.disabled).toBe(false);
    expect(rotation.disabled).toBe(true);
    expect(rotation.title).toContain("회전할 수 없는 요소");
    expect(screen.getByText(/회전할 수 없는 요소/u)).toBeTruthy();
  });
});
