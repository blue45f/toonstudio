// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

  it("SVG 이미지는 래스터 손그림 콘티로 받지 않고 안내 문구를 표시한다", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL");
    try {
      render(<StudioSketchStoryboardPanel onSceneCards={vi.fn()} />);
      const input = screen.getByLabelText("손그림 콘티 이미지");
      const svgFile = new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "sketch.svg", {
        type: "image/svg+xml",
      });
      fireEvent.change(input, { target: { files: [svgFile] } });
      expect(screen.getByRole("status").textContent).toBe("이미지 파일만 올릴 수 있어요.");
      expect(createObjectUrlSpy).not.toHaveBeenCalled();
    } finally {
      createObjectUrlSpy.mockRestore();
    }
  });
});
