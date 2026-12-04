// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoryLabPlotCoachCard } from "./StoryLabPlotCoachCard";

function ProbeUrl() {
  const loc = useLocation();
  return <output data-testid="probe-href">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("StoryLabPlotCoachCard 서사 진단 및 스튜디오 핸드오프", () => {
  it("서사 완성도를 계산하고 빠진 서사 축 채우기 및 6컷 콘티 프로젝트 전환을 수행한다", () => {
    const onFill = vi.fn();
    render(
      <MemoryRouter initialEntries={["/story-lab"]}>
        <StoryLabPlotCoachCard
          story={{
            title: "심야 던전 카페",
            protagonist: "은퇴한 S급 헌터 주인장",
            desire: "조용히 에스프레소를 내리며 평화로운 일상을 지키고 싶다",
          }}
          locale="ko"
          onFillSuggestedBeat={onFill}
        />
        <ProbeUrl />
      </MemoryRouter>,
    );

    const card = screen.getByTestId("story-lab-plot-coach-card");
    expect(card.textContent).toContain("구조 완성도 25%");

    fireEvent.click(screen.getByTestId("story-lab-fill-missing-pillar-btn"));
    expect(onFill).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByTestId("story-lab-open-conti-studio-btn"));
    expect(screen.getByTestId("probe-href").textContent).toMatch(
      /^\/studio\/p\/[^/]+\/story\?view=script&uiMode=simple$/u,
    );
    expect(window.localStorage.length).toBeGreaterThan(0);
  });
});
