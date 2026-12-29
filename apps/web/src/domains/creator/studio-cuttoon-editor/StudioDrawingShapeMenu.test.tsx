// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioDrawingShapeMenu } from "./StudioDrawingShapeMenu";

afterEach(cleanup);

function fixture() {
  return {
    active: false, drawShape: "ellipse" as const, shapeFill: false, setDrawShape: vi.fn(), setShapeFill: vi.fn(),
    activatePrimaryCanvasTool: vi.fn(), disabled: false, color: "tomato", strokeWidth: 8, brushOpacity: 0.8, viewScale: 1,
  };
}

describe("펜 옆 도형 고르기", () => {
  it("기존 모양에 초점을 두고, 확인 전에는 도구와 원고를 바꾸지 않는다", async () => {
    const props = fixture();
    render(<StudioDrawingShapeMenu {...props} />);
    const button = screen.getByRole("button", { name: "도형 그리기" });
    fireEvent.click(button);
    const ellipse = await screen.findByRole("option", { name: "타원" });
    await waitFor(() => expect(document.activeElement).toBe(ellipse));
    fireEvent.keyDown(ellipse, { key: "ArrowRight" });
    const star = screen.getByRole("option", { name: "별" });
    expect(document.activeElement).toBe(star);
    expect(props.activatePrimaryCanvasTool).not.toHaveBeenCalled();
    expect(props.setDrawShape).not.toHaveBeenCalled();
    fireEvent.keyDown(star, { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
    expect(props.setDrawShape).not.toHaveBeenCalled();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole("option", { name: "별" }));
    expect(props.activatePrimaryCanvasTool).toHaveBeenCalledExactlyOnceWith("draw", "shape");
    expect(props.setDrawShape).toHaveBeenCalledExactlyOnceWith("star");
    expect(document.activeElement).toBe(button);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("작업 중인 도형 이름을 표시하고 잠긴 동안에는 메뉴를 열지 않는다", () => {
    const props = fixture();
    render(<><span id="locked">검수 중</span><StudioDrawingShapeMenu {...props} active disabled disabledReasonId="locked" /></>);
    const button = screen.getByRole("button", { name: "도형 그리기 · 타원" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe("locked");
    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(props.activatePrimaryCanvasTool).not.toHaveBeenCalled();
  });
});
