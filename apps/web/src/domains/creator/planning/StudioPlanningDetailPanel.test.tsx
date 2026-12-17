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

  it("같은 기획 패널에서 손그림 콘티, 씬 태그·리듬, 컷 영상, 화풍·채색을 제공한다", () => {
    const onSceneTagsChange = vi.fn();
    const onBatchPlanChange = vi.fn();
    render(
      <StudioPlanningDetailPanel
        workId="work-1"
        onSceneTagsChange={onSceneTagsChange}
        onBatchPlanChange={onBatchPlanChange}
      />,
    );

    expect(screen.getByLabelText("손그림 콘티 이미지")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "대본" }), {
      target: { value: "장면 1 교실\n[컷 1]\n햇살 아래 웃는다. 기쁘게 미소 짓는다." },
    });
    expect(screen.getByRole("heading", { name: "씬 태그·리듬" })).toBeTruthy();
    expect(screen.getByLabelText("장면별 감정 강도 그래프")).toBeTruthy();
    expect(screen.getByRole("region", { name: "컷 영상" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "화풍과 채색" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("S#1 샷 태그"), { target: { value: "wide" } });
    expect(onSceneTagsChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ sceneNumber: 1, tags: expect.objectContaining({ shot: "wide", source: "manual" }) }),
    ]);
    expect(onBatchPlanChange).toHaveBeenLastCalledWith(expect.objectContaining({ totalUnits: 1 }));
    expect(screen.getByLabelText("손그림 콘티 이미지")).toBeTruthy();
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
    expect(screen.getByText(/장면 8개 · 목표·갈등·전환/)).toBeTruthy();
    expect(screen.getByText("S#1")).toBeTruthy();
    expect(screen.getByRole("button", { name: /민서 · 대사 1/ })).toBeTruthy();
  });
});
