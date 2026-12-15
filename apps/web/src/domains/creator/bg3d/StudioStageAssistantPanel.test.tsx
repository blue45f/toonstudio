// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageAssistantPanel } from "./StudioStageAssistantPanel";
import { useStageToolAnchor } from "./useStageToolAnchor";

afterEach(cleanup);

function Hands() {
  const anchor = useStageToolAnchor("hands");
  const [expanded, setExpanded] = useState(false);
  return <div {...anchor}>
    <button type="button" data-stage-disclosure aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>손 모양</button>
    {expanded && <button type="button">주먹</button>}
  </div>;
}

function Pose() {
  return <section {...useStageToolAnchor("pose")} tabIndex={-1} aria-label="연기">대화</section>;
}

function Fixture({ ready = true, arrange = true, onDetail = vi.fn() }) {
  return <StrictMode>
    <StudioStageAssistantPanel arrange={arrange} title="배치·포즈" handle={null} detail="장면 템플릿" onDetail={onDetail}>
      <div className="scene-assistant__panel-scroll">
        <Pose />
        {ready && <Hands />}
      </div>
    </StudioStageAssistantPanel>
  </StrictMode>;
}

const bar = () => screen.getByRole("group", { name: "선택 인물 바로 가기" });
describe("선택한 인물의 편집 도구로 이동", () => {
  it("패널만 움직이고 같은 바로 가기를 다시 눌러도 접지 않는다", () => {
    const { container } = render(<Fixture />);
    const scroll = container.querySelector<HTMLElement>(".scene-assistant__panel-scroll");
    if (!scroll) throw new Error("편집 영역이 없어요.");
    const hands = within(bar()).getByRole("button", { name: "손 바로 가기" });
    const toggle = screen.getByRole("button", { name: "손 모양" });
    const target = document.getElementById(hands.getAttribute("aria-controls") ?? "");
    if (!target) throw new Error("손 조절 영역이 없어요.");
    vi.spyOn(target, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 300 - scroll.scrollTop, 290, 600));
    vi.spyOn(scroll, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 300, 180));
    fireEvent.click(hands);
    fireEvent.click(hands);
    expect(scroll.scrollTop).toBe(198);
    expect(window.scrollY).toBe(0);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(toggle);
    const fist = screen.getByRole("button", { name: "주먹" });
    fist.focus();
    fireEvent.keyDown(fist, { key: "Escape", isComposing: true });
    expect(document.activeElement).toBe(fist);
    fireEvent.keyDown(fist, { key: "Escape" });
    expect(document.activeElement).toBe(hands);
  });

  it("단계 전환과 양손 점유에 맞춰 이동 가능한 영역만 표시하고 정밀 편집을 유지한다", () => {
    const onDetail = vi.fn();
    const { rerender } = render(<Fixture onDetail={onDetail} />);
    expect(within(bar()).getAllByRole("button")).toHaveLength(2);
    const button = within(bar()).getByRole("button", { name: "포즈 바로 가기" });
    fireEvent.click(button);
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "연기" }));
    fireEvent.click(screen.getByRole("button", { name: "장면 템플릿" }));
    expect(onDetail).toHaveBeenCalledOnce();
    rerender(<Fixture ready={false} />);
    expect(screen.queryByRole("group")).toBeNull();
    rerender(<Fixture arrange={false} />);
    expect(screen.queryByRole("group")).toBeNull();
    rerender(<Fixture />);
    expect(within(bar()).getAllByRole("button")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "손 모양" }).getAttribute("aria-expanded")).toBe("false");
  });
});
