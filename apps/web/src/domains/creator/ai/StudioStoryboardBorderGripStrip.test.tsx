// @vitest-environment jsdom
/**
 * 마스터 카드 연출 코칭 띠(컷 테두리·여백 / 손에 쥐는 물건)를 실제로 그려서 확인한다.
 * AI가 답하기 전에는 비어 있고, 답은 화면 언어의 쉬운 말로 보이며, 점수는 없다.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { AssistHandPropGripLockView, AssistPanelBorderGutterLockView } from "./assist/ai-webtoon-storyboard-assist";
import { StudioStoryboardBorderGripStrip } from "./StudioStoryboardBorderGripStrip";

import { useI18n } from "@/shared/lib/i18n";

const previousLanguage = useI18n.getState().lang;

const BORDER: AssistPanelBorderGutterLockView = {
  panelBorderSpecs: [
    { cutNumber: 7, frameStyle: "diagonal-slash-cut", borderThicknessPx: 4, diagonalTiltDeg: -14, popOutBreakthroughElementKo: "fork", gutterHeightPx: 260, gutterGradientFromHex: "#111318", gutterGradientToHex: "#050608" },
    { cutNumber: 8, frameStyle: "frameless-full-bleed", borderThicknessPx: 0, diagonalTiltDeg: 0, popOutBreakthroughElementKo: "", gutterHeightPx: 160, gutterGradientFromHex: "#FFFFFF", gutterGradientToHex: "#FFFFFF" },
  ],
};
const GRIP: AssistHandPropGripLockView = {
  characterName: "Minji",
  propNameKo: "fork",
  cutGripDirectives: [{ cutNumber: 7, activeHand: "two-handed", thumbAndIndexArticulationKo: "Pinch it lightly." }],
};

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: previousLanguage });
});

describe("StudioStoryboardBorderGripStrip", () => {
  it("AI 답이 없으면 아무것도 보이지 않는다", () => {
    const { container } = render(<StudioStoryboardBorderGripStrip borderGutterLock={null} handPropGripLock={null} />);
    expect(container.textContent).toBe("");
  });

  it("답한 컷마다 테두리와 쥐는 법을 쉬운 말로 보이고 점수는 두지 않는다", () => {
    useI18n.setState({ lang: "ko" });
    render(<StudioStoryboardBorderGripStrip borderGutterLock={BORDER} handPropGripLock={GRIP} />);
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "컷 7 · 비스듬한 컷 · 기울기 -14° · 테두리 4px · 아래 여백 260px · #111318 → #050608 · 컷 밖으로 fork",
      "컷 8 · 테두리 없이 화면 가득 · 기울기 0° · 테두리 0px · 아래 여백 160px · #FFFFFF → #FFFFFF",
      "컷 7 · 두 손 · Pinch it lightly.",
    ]);
    expect(screen.getByTestId("storyboard-border-grip-consistency-strip").textContent).not.toMatch(/점수|\d점/u);
  });

  it("영어 화면에서는 한글 없이 보인다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioStoryboardBorderGripStrip borderGutterLock={BORDER} handPropGripLock={GRIP} />);
    const text = screen.getByTestId("storyboard-border-grip-consistency-strip").textContent ?? "";
    expect(text).toContain("Cut 7 · slanted panel · tilt -14° · border 4px · gutter below 260px");
    expect(text).toContain("Cut 7 · both hands · Pinch it lightly.");
    expect(text).not.toMatch(/[가-힣]/u);
  });

  it("대본에 손에 쥐는 물건이 없으면 지어내지 않고 없다고 알린다", () => {
    useI18n.setState({ lang: "ko" });
    render(<StudioStoryboardBorderGripStrip borderGutterLock={null} handPropGripLock={{ ...GRIP, propNameKo: "", cutGripDirectives: [] }} />);
    const strip = screen.getByTestId("storyboard-border-grip-consistency-strip");
    expect(strip.textContent).toBe("손에 쥐는 물건대본에 손에 쥐는 물건이 나오지 않아요.");
  });
});
