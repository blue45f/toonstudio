// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioSketchStoryboardPanel } from "./StudioSketchStoryboardPanel";

afterEach(cleanup);

describe("StudioSketchStoryboardPanel", () => {
  it("업로드 진입점과 기기 내 분석 안내를 보여준다", () => {
    render(<StudioSketchStoryboardPanel onSceneCards={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "손그림 콘티" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "콘티 이미지 올리기" }),
    ).toBeTruthy();
    expect(screen.getByLabelText("손그림 콘티 이미지")).toBeTruthy();
    expect(screen.getByText(/이 기기에서만 분석해요/)).toBeTruthy();
  });
});
