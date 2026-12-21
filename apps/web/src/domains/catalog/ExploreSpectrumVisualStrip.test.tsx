// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ExploreSpectrumVisualStrip } from "./ExploreSpectrumVisualStrip";

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("ExploreSpectrumVisualStrip", () => {
  it("OKLCH 스펙트럼 그라디언트 바, 3컷 연출 SVG, 48px 장르 무드음 버튼을 렌더링한다", () => {
    render(
      <MemoryRouter>
        <ExploreSpectrumVisualStrip
          selectedGenres={["판타지", "액션"]}
          fallbackGenres={["로맨스"]}
          resultCount={42}
          loading={false}
          createHref="/create?genre=fantasy"
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("explore-spectrum-visual-strip")).not.toBeNull();
    expect(screen.getByTestId("explore-spectrum-gradient-bar")).not.toBeNull();
    expect(screen.getByTestId("explore-three-cut-bridge-svg")).not.toBeNull();

    const moodBtn = screen.getByTestId("explore-mood-chord-btn");
    expect(moodBtn.className).toContain("min-h-12");
    expect(moodBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(moodBtn);
    expect(moodBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("영어(en) 로케일에서 무드음 및 안내 라벨이 영어로 표시된다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <ExploreSpectrumVisualStrip
          selectedGenres={[]}
          fallbackGenres={["Fantasy"]}
          resultCount={18}
          loading={false}
          createHref="/create"
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("explore-mood-chord-btn").textContent).toContain("Mood chord");
    expect(screen.getByTestId("explore-spectrum-visual-strip").textContent).not.toMatch(/[가-힣]/u);
  });
});
