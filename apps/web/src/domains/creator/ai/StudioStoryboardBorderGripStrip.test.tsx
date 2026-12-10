// @vitest-environment jsdom
/**
 * 마스터 카드 연출 코칭 띠(컷 테두리·여백 / 손가락 관절·파지법)를 실제로 그려서 확인한다(REA 12 후속).
 * - 모델을 부르지 않은 기본 템플릿은 예전 고정 점수(95점·97점)·'고정' 표기 대신 점검 목록 제목을 보인다.
 * - 점수는 AI 감수 결과일 때만 'AI 점수'로 밝혀 보인다. 제목은 사전 문구라 화면 언어를 따른다.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildDeterministicHandPropGripLock,
  buildDeterministicPanelBorderGutterLock,
} from "./assist/ai-webtoon-storyboard-assist";
import { StudioStoryboardBorderGripStrip } from "./StudioStoryboardBorderGripStrip";

import { useI18n } from "@/shared/lib/i18n";

const previousLanguage = useI18n.getState().lang;
/** 예전 기본 템플릿이 모델 호출 없이 내세우던 점수·보장 표기("… 연속성 (95점):", "… 파지법 고정 (97점):"). */
const OLD_TEMPLATE_CLAIMS = /\(\d+점\)|파지법 고정/u;

const templateBorder = buildDeterministicPanelBorderGutterLock({ sceneSummaryKo: "클라이맥스 결투 컷" });
const templateGrip = buildDeterministicHandPropGripLock({ characterName: "서진", propNameKo: "청류검(장검)" });

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: previousLanguage });
});

describe("StudioStoryboardBorderGripStrip", () => {
  it("기본 템플릿은 고정 점수 없이 점검 목록 제목과 템플릿 값을 보인다", () => {
    useI18n.setState({ lang: "ko" });
    render(<StudioStoryboardBorderGripStrip borderGutterLock={templateBorder} handPropGripLock={templateGrip} />);

    expect(screen.getByTestId("storyboard-border-heading").textContent).toBe(
      "컷 테두리·여백 점검 목록 (기본 템플릿 · 점수 없음):",
    );
    expect(screen.getByTestId("storyboard-grip-heading").textContent).toBe(
      "손가락 관절·파지법 점검 목록 (기본 템플릿 · 점수 없음):",
    );
    const strip = screen.getByTestId("storyboard-border-grip-consistency-strip").textContent ?? "";
    expect(strip).toContain("컷#2 diagonal-slash-cut (-14°) · 여백 260px (#111318→#050608)");
    expect(strip).toContain("서진 (right-hand) · 청류검(장검) (sword-saber-hammer-grip)");
    expect(strip).not.toMatch(OLD_TEMPLATE_CLAIMS);
  });

  it("영어 화면에서는 점검 목록 제목을 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioStoryboardBorderGripStrip borderGutterLock={templateBorder} handPropGripLock={templateGrip} />);

    expect(screen.getByTestId("storyboard-border-heading").textContent).toBe(
      "Panel border and gutter checklist (basic template · no score):",
    );
    expect(screen.getByTestId("storyboard-grip-heading").textContent).toBe(
      "Finger joint and grip checklist (basic template · no score):",
    );
  });

  it("점수는 AI 감수 결과일 때만 'AI 점수'로 밝혀 보인다", () => {
    useI18n.setState({ lang: "ko" });
    render(
      <StudioStoryboardBorderGripStrip
        borderGutterLock={{ ...templateBorder, source: "claude-live", overallTensionCurveScore: 88 }}
        handPropGripLock={{ ...templateGrip, source: "claude-live", anatomyConsistencyScore: 91 }}
      />,
    );

    expect(screen.getByTestId("storyboard-border-heading").textContent).toBe("컷 테두리·여백 연속성 (AI 점수 88점):");
    expect(screen.getByTestId("storyboard-grip-heading").textContent).toBe("손가락 관절·파지법 연속성 (AI 점수 91점):");
  });
});
