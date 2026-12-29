// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioMobileSelectionBar } from "./StudioMobileSelectionBar";

afterEach(cleanup);

function openBar() {
  const deselect = vi.fn();
  render(
    <>
      <StudioMobileSelectionBar
        bottom="1rem"
        selection="교실"
        more={<button type="button">복제</button>}
        onDeselect={deselect}
      >
        <button type="button">속성</button>
      </StudioMobileSelectionBar>
      <button type="button">원고</button>
    </>,
  );
  const more = screen.getByRole("button", { name: "더보기" });
  return { more, deselect };
}

describe("모바일 선택 도구", () => {
  it("첫 줄에서 바로 선택을 풀고, 펼친 도구만 Esc로 접고 초점을 복구한다", () => {
    const { more, deselect } = openBar();
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "복제" })).toBeNull();
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    const duplicate = screen.getByRole("button", { name: "복제" });
    duplicate.focus();
    fireEvent.keyDown(duplicate, { key: "Escape", isComposing: true });
    expect(more.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(duplicate, { key: "Escape" });
    expect(document.activeElement).toBe(more);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(deselect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
    expect(deselect).toHaveBeenCalledTimes(1);
  });

  it("막대 안의 조작을 유지하고 바깥을 누르거나 탭으로 이동하면 접는다", () => {
    const { more } = openBar();
    const outside = screen.getByRole("button", { name: "원고" });
    fireEvent.click(more);
    fireEvent.pointerDown(screen.getByRole("button", { name: "복제" }));
    expect(more.getAttribute("aria-expanded")).toBe("true");
    fireEvent.pointerDown(outside);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    fireEvent.focusIn(outside);
    expect(more.getAttribute("aria-expanded")).toBe("false");
  });
});
