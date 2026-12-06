// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { analyzeBlueprintScrollConti } from "./ai-quick-blueprint-diagnostics";
import { buildAiQuickBlueprint } from "./ai-quick-blueprint-engine";
import { ProContiRhythmVisualizer } from "./ProContiRhythmVisualizer";

describe("ProContiRhythmVisualizer", () => {
  it("renders all 5 canonical framing silhouettes, emotion curve SVG, vertical scroll breathing density, and interactive cut cards", () => {
    const blueprint = buildAiQuickBlueprint({
      idea: "비 오는 골목 헌책방에서 내일의 나를 만나는 미스터리 단편",
      formatId: "webtoon-6",
      toneId: "mystery",
      locale: "ko",
    });
    const angles = [
      "풀샷 거리 전경",
      "바스트 샷 인물 대화",
      "클로즈업 눈빛 표정",
      "하이 앵글 골목 부감",
      "로우 앵글 반전 샷",
      "바스트 샷 여운 정리",
    ];
    const nextBlueprint = {
      ...blueprint,
      cuts: blueprint.cuts.map((cut, index) => ({ ...cut, shotAngle: angles[index] ?? cut.shotAngle })),
    };
    const audit = analyzeBlueprintScrollConti(nextBlueprint);

    const onSelectCut = vi.fn();
    const { container } = render(
      <ProContiRhythmVisualizer
        cuts={nextBlueprint.cuts}
        audit={audit}
        locale="ko"
        onSelectCut={onSelectCut}
      />,
    );

    expect(container.querySelector('[data-conti-rhythm-visualizer="true"]')).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "회차 컷별 감정 및 긴장도 SVG 곡선 차트" }),
    ).toBeTruthy();
    const densityPanel = container.querySelector('[data-conti-density-panel="true"]');
    expect(densityPanel).toBeTruthy();
    expect(densityPanel!.textContent).toMatch(/px/u);
    expect(container.querySelector("[data-conti-density-tier]")).toBeTruthy();

    expect(container.querySelector('[data-conti-framing="full-shot"]')).toBeTruthy();
    expect(container.querySelector('[data-conti-framing="bust-shot"]')).toBeTruthy();
    expect(container.querySelector('[data-conti-framing="close-up"]')).toBeTruthy();
    expect(container.querySelector('[data-conti-framing="high-angle"]')).toBeTruthy();
    expect(container.querySelector('[data-conti-framing="low-angle"]')).toBeTruthy();

    const thirdCut = nextBlueprint.cuts[2];
    const thirdBtn = container.querySelector(`[data-conti-cut-card="${thirdCut.id}"]`) as HTMLButtonElement;
    expect(thirdBtn).toBeTruthy();
    expect(thirdBtn.className).toContain("min-h-11");
    fireEvent.click(thirdBtn);
    expect(onSelectCut).toHaveBeenCalledWith(thirdCut.id);
    expect(
      container.querySelector(`[data-conti-selected-cut-detail="${thirdCut.id}"]`),
    ).toBeTruthy();
  });

  it("renders clean English copy with zero stray Korean characters in en locale", () => {
    const blueprint = buildAiQuickBlueprint({
      idea: "Midnight rooftop courier discovers a memory cassette",
      formatId: "instatoon-4",
      toneId: "romance",
      locale: "en",
    });
    const audit = analyzeBlueprintScrollConti(blueprint);
    const { container } = render(
      <ProContiRhythmVisualizer cuts={blueprint.cuts} audit={audit} locale="en" />,
    );
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
