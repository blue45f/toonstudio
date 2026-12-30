// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioEraserVectorControl } from "../workspace/StudioEraserQuickPicker";

afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("교점까지 지우기", () => {
  it("부모가 실제 설정을 바꾸면 그림과 안내가 바뀌고 포커스는 유지된다", () => {
    showStudioIn("ko");
    const toggle = vi.fn();
    const view = render(<StudioEraserVectorControl active={false} onToggle={toggle} />);
    const button = screen.getByRole("button", { name: "교점까지 지우기", pressed: false });
    const shape = () => button.querySelector("[data-visual-glyph]")?.getAttribute("data-visual-glyph");
    const description = () => document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent;
    expect(button.getAttribute("type")).toBe("button");
    expect(button.className).toContain("min-h-12");
    expect(button.className).toContain("min-w-11");
    expect(button.className).toContain("focus-visible:outline");
    expect(button.querySelector("svg[data-visual-glyph]")?.getAttribute("aria-hidden")).toBe("true");
    expect(shape()).toBe("vector-eraser-touched");
    expect(description()).toContain("닿은 부분만");
    button.focus();
    fireEvent.click(button);
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(shape()).toBe("vector-eraser-touched");
    view.rerender(<StudioEraserVectorControl active onToggle={toggle} />);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(shape()).toBe("vector-eraser-intersection");
    expect(description()).toContain("교점이 없으면 한 획이 모두 지워져요");
    fireEvent.click(button);
    expect(toggle).toHaveBeenCalledTimes(2);
    view.rerender(<StudioEraserVectorControl active={false} onToggle={toggle} />);
    expect(shape()).toBe("vector-eraser-touched");
    expect(description()).not.toContain("한 획이 모두");
  });

  it("영어로도 닿은 부분과 교점이 없는 선의 지우기 결과를 구분한다", () => {
    showStudioIn("en");
    const view = render(<StudioEraserVectorControl active={false} onToggle={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Erase up to intersection", pressed: false }).textContent)
      .toContain("Off. Erase only where the eraser touches.");
    expect(hangulOnScreen(view.container)).toEqual([]);
    view.rerender(<StudioEraserVectorControl active onToggle={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Erase up to intersection", pressed: true }).textContent)
      .toContain("A stroke with no crossings is erased in full.");
    expect(hangulOnScreen(view.container)).toEqual([]);
  });
});
