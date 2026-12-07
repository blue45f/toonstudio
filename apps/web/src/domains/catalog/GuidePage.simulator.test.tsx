// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { GuidePage } from "./GuidePage";

const initial = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initial);
});

describe("GuidePage 대화형 보정 점수 검산기 및 랭킹 축 브리지", () => {
  it("평가 수·데이터 출처 전환에 따라 베이지안 보정 점수를 재계산하고 영어 로케일에서 한글이 누수되지 않는다", () => {
    render(
      <MemoryRouter>
        <GuidePage />
      </MemoryRouter>,
    );

    const out = screen.getByTestId("guide-sim-output");
    expect(out.textContent).toContain("베이지안 4.40점");

    // 평가 수 10개 선택 시 사전 평균(4.0) 쪽으로 강하게 수축
    fireEvent.click(screen.getByTestId("guide-sim-votes-10"));
    expect(out.textContent).toContain("베이지안 4.01점");

    // 추정 데이터(×0.79) 전환 시 보정 지수 하락 확인
    const beforeText = out.textContent;
    fireEvent.click(screen.getByTestId("guide-sim-prov-estimated"));
    expect(out.textContent).not.toBe(beforeText);

    // 랭킹 축 바로가기 링크 확인
    const ratingAxisLink = screen.getByTestId("guide-axis-link-rating");
    expect(ratingAxisLink.className).toContain("min-h-11");
    expect(ratingAxisLink.getAttribute("href")).toBe("/ranking?axis=rating");

    // 영어 로케일 전환 시 검산기·매뉴얼 버튼 한글 누수 0건 검증
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(screen.getByTestId("guide-score-simulator").textContent).not.toMatch(/[가-힣]/u);
  });
});
