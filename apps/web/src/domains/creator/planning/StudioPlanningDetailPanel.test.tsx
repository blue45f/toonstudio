// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioPlanningDetailPanel } from "./StudioPlanningDetailPanel";

afterEach(cleanup);

describe("StudioPlanningDetailPanel", () => {
  it("단계 초안→검토→승인이 다음 단계를 연다", () => {
    const onPipelineChange = vi.fn();
    render(<StudioPlanningDetailPanel workId="work-1" onPipelineChange={onPipelineChange} />);
    const textarea = screen.getByLabelText("키워드");
    fireEvent.change(textarea, { target: { value: "복수, 학원" } });
    fireEvent.click(screen.getByRole("button", { name: "초안 저장" }));
    fireEvent.click(screen.getByRole("button", { name: "검토 올리기" }));
    fireEvent.click(screen.getByRole("button", { name: "승인" }));
    expect(screen.getByText(/승인 1\/5단계/)).toBeTruthy();
    expect(onPipelineChange).toHaveBeenCalled();
  });

  it("템플릿으로 장면 카드를 만들고 대본 통계를 보여준다", () => {
    render(
      <StudioPlanningDetailPanel
        workId="work-1"
        characters={[{ id: "minseo", name: "민서" }]}
        initialScript={"장면 1 교실\n[컷 1]\n민서: 왔어?"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /기승전결/ }));
    fireEvent.click(screen.getByRole("button", { name: "장면 카드 만들기" }));
    expect(screen.getByText(/장면 8개/)).toBeTruthy();
    expect(screen.getByText("S#1")).toBeTruthy();
    expect(screen.getByRole("button", { name: /민서 · 대사 1/ })).toBeTruthy();
  });
});
