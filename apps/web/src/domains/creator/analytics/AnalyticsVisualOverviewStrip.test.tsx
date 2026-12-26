// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AnalyticsVisualOverviewStrip } from "./AnalyticsVisualOverviewStrip";

const HANGUL_RE = /[가-힣]/u;

function collectAccessibleText(root: HTMLElement): string {
  const attrs: string[] = [];
  for (const el of root.querySelectorAll("[alt], [aria-label], track[label]")) {
    for (const name of ["alt", "aria-label", "label"]) {
      const value = el.getAttribute(name);
      if (value) attrs.push(value);
    }
  }
  return `${root.textContent ?? ""} ${attrs.join(" ")}`;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("AnalyticsVisualOverviewStrip", () => {
  it("renders verified analytics hero without KPI articles or sample notes, and mounts audio only on click", () => {
    const { container } = render(<AnalyticsVisualOverviewStrip />);

    expect(
      container.querySelector('img[src="/brand/atelier-page-heroes/creator-analytics-folio-hero.webp"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('img[src="/brand/toonstudio-premium-icons/analytics.webp"]'),
    ).toBeTruthy();
    expect(screen.getByTestId("jewel-media-dock-creator-analytics-folio")).toBeTruthy();
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByText("예시 데이터로 보는 중")).toBeNull();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("video")).toBeNull();

    const btn = screen.getByTestId("analytics-briefing-audio-btn");
    expect(btn.className).toContain("min-h-11");

    fireEvent.click(btn);
    const audio = screen.getByTestId("analytics-mounted-audio");
    expect(audio.tagName).toBe("AUDIO");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.hasAttribute("autoplay")).toBe(false);
    expect(audio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-market-fit-collab.mp3");

    fireEvent.click(btn);
    expect(container.querySelector("audio")).toBeNull();
  });

  it("renders zero Hangul in EN mode across hero, disclosure, and mounted audio", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<AnalyticsVisualOverviewStrip />);

    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);

    const summary = container.querySelector("details > summary");
    if (summary) fireEvent.click(summary);
    fireEvent.click(screen.getByTestId("analytics-briefing-audio-btn"));
    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);
  });
});
