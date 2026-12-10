// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UnderlineTabs } from "./segmented";
import { underlineTabTriggerClass } from "./segmented-underline-style";

afterEach(cleanup);

describe("밑줄 탭 정본 하나", () => {
  it("개수·이름·탭/패널 연결을 정본이 그린다", () => {
    render(
      <UnderlineTabs
        ariaLabel="상태"
        items={[{ value: "live", label: "진행 중", count: 3 }, { value: "soon", label: "예정", count: 0 }]}
        value="live"
        onChange={vi.fn()}
        getTabId={(value) => `t-${value}`}
        getPanelId={(value) => `p-${value}`}
      />,
    );
    const list = screen.getByRole("tablist", { name: "상태" });
    expect(list.hasAttribute("data-underline-track")).toBe(true);
    const live = screen.getByRole("tab", { name: "진행 중3" });
    expect(live.id).toBe("t-live");
    expect(live.getAttribute("aria-controls")).toBe("p-live");
    expect(live.querySelector('[data-slot="tabs-indicator"]')).not.toBeNull();
    expect(screen.getByRole("tab", { name: "예정0" }).querySelector('[data-slot="tabs-indicator"]')).toBeNull();
  });

  it("group 모드는 tablist 대신 눌림 단추 묶음이다", () => {
    const change = vi.fn();
    render(<UnderlineTabs mode="group" ariaLabel="구역" items={[{ value: "a", label: "A" }, { value: "b", label: "B" }]} value="a" onChange={change} />);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("group", { name: "구역" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "A" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "B" }));
    expect(change).toHaveBeenCalledWith("b");
  });

  it("현재 항목과 나머지 항목의 모양은 한 함수가 정한다(도메인 탭은 각자 시험에서 이 값과 견준다)", () => {
    render(<UnderlineTabs ariaLabel="상태" items={[{ value: "live", label: "진행 중" }, { value: "soon", label: "예정" }]} value="live" onChange={vi.fn()} />);
    expect(screen.getByRole("tab", { name: "진행 중" }).className).toBe(underlineTabTriggerClass(true));
    expect(screen.getByRole("tab", { name: "예정" }).className).toBe(underlineTabTriggerClass(false));
  });
});
