// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { CreateStartGrandAtelierSection } from "./CreateStartGrandAtelierSection";
import { CreateStartLearningTools } from "./CreateStartLearningTools";

vi.mock("@/shared/components/site-experience/WorkflowIllustration", () => ({
  WorkflowIllustration: () => <span aria-hidden="true" />,
}));
vi.mock("./StudioStageHandoffBar", () => ({ StudioStageHandoffBar: () => null }));
vi.mock("./beginner-quickstart/BeginnerInstantComicWizard", () => ({
  BeginnerInstantComicWizard: () => null,
}));
vi.mock("./StudioInteractiveMotionStage", () => ({
  StudioInteractiveMotionStage: ({ active }: { readonly active: boolean }) => <input aria-label="모션 예시 메모" data-active={active} defaultValue="" />,
}));
vi.mock("../pro-drawing-ppt-suite/StudioPptProDrawingPanel", () => ({
  StudioPptProDrawingPanel: () => <input aria-label="고급 도구 입력" defaultValue="" />,
}));

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});
afterEach(cleanup);

describe("CreateStart의 지연 도구 상태 보존", () => {
  it("모션 예시는 처음 요청할 때 마운트하고 접고 다시 열어도 같은 상태를 유지한다", async () => {
    const view = render(<MemoryRouter><CreateStartLearningTools locale="ko"><p>제작 흐름</p></CreateStartLearningTools></MemoryRouter>);
    const details = screen.getByTestId("create-motion-disclosure");
    if (!(details instanceof HTMLDetailsElement)) throw new Error("모션 예시 펼침이 없습니다.");
    const summary = details.querySelector(":scope > summary");
    if (!summary) throw new Error("모션 예시 제목이 없습니다.");
    expect(screen.queryByLabelText("모션 예시 메모")).toBeNull();
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    const input = await screen.findByLabelText("모션 예시 메모");
    fireEvent.change(input, { target: { value: "선택한 장면" } });
    expect(input.getAttribute("data-active")).toBe("true");
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(false);
    expect(input.getAttribute("data-active")).toBe("false");
    expect(screen.getByLabelText("모션 예시 메모")).toBe(input);
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(true);
    expect(screen.getByDisplayValue("선택한 장면")).toBe(input);
    expect(input.getAttribute("data-active")).toBe("true");
    view.rerender(<MemoryRouter><CreateStartLearningTools locale="ko" active={false}><p>제작 흐름</p></CreateStartLearningTools></MemoryRouter>);
    expect(screen.getByDisplayValue("선택한 장면")).toBe(input);
    expect(input.getAttribute("data-active")).toBe("false");
    view.rerender(<MemoryRouter><CreateStartLearningTools locale="ko" active><p>제작 흐름</p></CreateStartLearningTools></MemoryRouter>);
    expect(screen.getByDisplayValue("선택한 장면")).toBe(input);
    expect(input.getAttribute("data-active")).toBe("true");
  });

  it("고급 도구의 접근성 대상은 항상 존재하고 숨겨도 작성 내용을 초기화하지 않는다", async () => {
    render(<MemoryRouter><CreateStartGrandAtelierSection storyHref="/create?intent=my-story" /></MemoryRouter>);
    const button = screen.getByRole("button", { name: "고급 도구 더 보기", exact: true });
    const targetId = button.getAttribute("aria-controls");
    if (!targetId) throw new Error("고급 도구 연결 대상이 없습니다.");
    const panel = document.getElementById(targetId);
    expect(panel?.hidden).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("고급 도구 입력")).toBeNull();
    fireEvent.click(button);
    const input = await screen.findByLabelText("고급 도구 입력");
    fireEvent.change(input, { target: { value: "도구를 옮겨도 남는 내용" } });
    fireEvent.click(button);
    expect(panel?.hidden).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByLabelText("고급 도구 입력")).toBe(input);
    fireEvent.click(button);
    expect(panel?.hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByDisplayValue("도구를 옮겨도 남는 내용")).toBe(input);
  });
});
