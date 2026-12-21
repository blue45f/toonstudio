// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { Title } from "@/shared/lib/types";

import { AuthorPortfolioVisualHud } from "./AuthorPortfolioVisualHud";

afterEach(() => {
  cleanup();
});

const SAMPLE_WORKS = [
  {
    id: "w1",
    slug: "work-1",
    title: "달빛 공방",
    type: "webtoon",
    stats: { ratingAvg: 4.8, views: 120_000 },
  },
  {
    id: "w2",
    slug: "work-2",
    title: "별빛 기록",
    type: "webnovel",
    stats: { ratingAvg: 4.5, views: 80_000 },
  },
] as unknown as readonly Title[];

describe("AuthorPortfolioVisualHud", () => {
  it("매체 비중·평점 스파크라인 SVG와 44px 필모그래피 음성 요약 버튼을 렌더링한다", () => {
    render(
      <AuthorPortfolioVisualHud
        author="한별"
        works={SAMPLE_WORKS}
        avgRating={4.65}
        totalViews={200_000}
        genres={["판타지"]}
        isKo={true}
      />,
    );

    const hud = screen.getByTestId("author-portfolio-visual-hud");
    expect(hud.querySelector("svg[viewBox='0 0 420 44']")).not.toBeNull();
    expect(hud.textContent).toContain("웹툰 1편");

    const btn = screen.getByTestId("author-folio-voice-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영어(en) 모드에서 한글이 노출되지 않고 빈 작품 배열에서는 렌더링하지 않는다", () => {
    const { rerender, container } = render(
      <AuthorPortfolioVisualHud
        author="Han"
        works={SAMPLE_WORKS}
        avgRating={4.7}
        totalViews={200_000}
        genres={["Fantasy"]}
        isKo={false}
      />,
    );

    expect(screen.getByTestId("author-portfolio-visual-hud").textContent).not.toMatch(/[가-힣]/u);

    rerender(
      <AuthorPortfolioVisualHud
        author="Han"
        works={[]}
        avgRating={0}
        totalViews={0}
        genres={[]}
        isKo={false}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});
