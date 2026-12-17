// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioSceneTaggingRhythmPanel } from "./StudioSceneTaggingRhythmPanel";

afterEach(cleanup);

const SCRIPT = [
  "장면 1 교실",
  "[컷 1]",
  "햇살 아래 웃는다. 기쁘게 미소 짓는다.",
  "장면 2 골목",
  "[컷 2]",
  "밤 골목, 긴장한 채 숨죽인다. 추격이 시작된다!",
  "[컷 3]",
  "민서: 뛰자!",
].join("\n");

describe("StudioSceneTaggingRhythmPanel", () => {
  it("대본 장면마다 태그와 리듬 막대를 보여준다", () => {
    render(
      <StudioSceneTaggingRhythmPanel
        script={SCRIPT}
        characters={[{ id: "minseo", name: "민서" }]}
      />,
    );
    expect(screen.getByText("씬 태그·리듬")).toBeTruthy();
    expect(
      (screen.getByLabelText("S#1 감정 태그") as HTMLSelectElement).value,
    ).toBe("joy");
    expect(
      (screen.getByLabelText("S#2 감정 태그") as HTMLSelectElement).value,
    ).toBe("tension");
    expect(screen.getByRole("button", { name: /S#2 .*강조점/ })).toBeTruthy();
    expect(screen.getByText(/총 3단위/)).toBeTruthy();
  });

  it("태그를 고치면 수동으로 표시되고 콜백으로 올라간다", () => {
    const onTagsChange = vi.fn();
    const onBatchPlanChange = vi.fn();
    render(
      <StudioSceneTaggingRhythmPanel
        script={SCRIPT}
        batchUnitCredit={30}
        onTagsChange={onTagsChange}
        onBatchPlanChange={onBatchPlanChange}
      />,
    );
    fireEvent.change(screen.getByLabelText("S#1 샷 태그"), {
      target: { value: "wide" },
    });
    expect(screen.getByText("직접 고침")).toBeTruthy();
    expect(onTagsChange).toHaveBeenCalled();
    const plan = onBatchPlanChange.mock.calls.at(-1)?.[0];
    expect(plan.totalUnits).toBe(3);
    expect(plan.totalCredit).toBe(90);
    expect(plan.byShot.wide).toBe(1);
  });

  it("대본도 카드도 없으면 안내만 보여준다", () => {
    render(<StudioSceneTaggingRhythmPanel />);
    expect(screen.getByText(/대본을 적거나 장면 카드를 만들면/)).toBeTruthy();
  });
});
