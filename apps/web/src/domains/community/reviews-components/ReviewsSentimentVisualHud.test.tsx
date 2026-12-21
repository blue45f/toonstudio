// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ReviewsSentimentVisualHud } from "./ReviewsSentimentVisualHud";

import type { ReviewFeedItem, Title } from "@/shared/lib/types";

import { useI18n } from "@/shared/lib/i18n";

const STUB_TITLE = {
  id: "title-1",
  slug: "title-one",
  type: "webtoon",
  title: "Sample Story",
} as unknown as Title;

function makeReview(id: string, rating: number, spoiler = false): ReviewFeedItem {
  return {
    id,
    titleId: "title-1",
    author: `reader-${id}`,
    avatar: "#111111",
    rating,
    text: "Great story pacing",
    tags: [],
    spoiler,
    likes: 3,
    createdAt: "2026-10-01T00:00:00.000Z",
    title: STUB_TITLE,
  };
}

afterEach(() => {
  act(() => {
    useI18n.setState({ lang: "ko" });
  });
  cleanup();
});

describe("ReviewsSentimentVisualHud", () => {
  it("renders the 5-star histogram SVG, spoiler-free ratio, 44px audio brief toggle, and clean English copy", () => {
    const reviews = [
      makeReview("1", 5, false),
      makeReview("2", 4, false),
      makeReview("3", 5, true),
      makeReview("4", 3, false),
    ];

    const { container } = render(
      <ReviewsSentimentVisualHud reviews={reviews} totalCount={42} spoilerHidden={false} />,
    );

    const hud = screen.getByTestId("reviews-sentiment-visual-hud");
    expect(hud.textContent).toContain("4.3");
    expect(hud.textContent).toContain("75%");
    expect(container.querySelector("svg[viewBox='0 0 360 44']")).not.toBeNull();
    expect(screen.getByTestId("audio-spectrum-meter")).toBeTruthy();

    const btn = screen.getByTestId("reviews-sentiment-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(hud.textContent).toContain("Sample 4 / Total 42");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
  });
});
