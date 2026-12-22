// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import { StudioPanelPaperBackdrops } from "./StudioPanelPaperBackdrops";

import type { El } from "../studio-element-model";

vi.mock("react-konva/lib/ReactKonvaCore", () => ({
  Line: () => <i data-testid="paper" />,
  Rect: () => <i data-testid="paper" />,
}));

const PANEL: El = {
  id: "panel", type: "frame", x: 10, y: 10, width: 200, height: 160, bgColor: "#FAF8F3", stroke: "#111111", strokeWidth: 2,
};

afterEach(() => {
  act(() => setStudioTransparentColorActive(false));
  cleanup();
});

describe("StudioPanelPaperBackdrops", () => {
  it("투명색으로 칠하는 동안에도 지우개처럼 색지 패널을 뒤에 받쳐 둔다", () => {
    const view = render(<StudioPanelPaperBackdrops elements={[PANEL]} groups={[]} activeEraserTool={false} />);
    const papers = () => view.queryAllByTestId("paper").length;
    expect(papers()).toBe(0);
    act(() => setStudioTransparentColorActive(true));
    expect(papers()).toBe(1);
    act(() => setStudioTransparentColorActive(false));
    expect(papers()).toBe(0);
  });
});
