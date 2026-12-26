// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MarketFitVisualHeroStrip } from "./MarketFitVisualHeroStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("MarketFitVisualHeroStrip", () => {
  it("renders router-less fit-lab hero and mounts <audio preload='none'> only after click", () => {
    const { container } = render(
      <MarketFitVisualHeroStrip variant="fit-lab" totalCount={12} readyCount={8} />,
    );

    expect(screen.getByTestId("market-fit-visual-hero-strip")).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();

    const img = screen.getByTestId("hero-market-fit-lab").querySelector("img");
    expect(img?.getAttribute("src")).toBe("/brand/atelier-page-heroes/market-fit-workbench-atelier-hero.webp");

    const toggle = screen.getByTestId("market-fit-audio-toggle");
    expect(toggle.className).toContain("min-h-11");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    const audio = screen.getByTestId("market-fit-audio-player");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-market-fit-collab.mp3");

    fireEvent.click(toggle);
    expect(container.querySelector("audio")).toBeNull();
  });

  it("renders seller variant with craft-market-fit-atelier artwork and zero Hangul in EN mode", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MarketFitVisualHeroStrip variant="seller" totalCount={4} openCampaignCount={2} />,
    );

    const hero = screen.getByTestId("hero-market-seller");
    const img = hero.querySelector("img");
    expect(img?.getAttribute("src")).toBe(
      "/brand/gemini-ultra-studio-craft/craft-market-fit-atelier.webp",
    );

    const summary = container.querySelector("summary");
    if (summary) fireEvent.click(summary);
    fireEvent.click(screen.getByTestId("market-fit-audio-toggle"));

    expect(container.textContent).not.toMatch(HANGUL);
    for (const element of container.querySelectorAll("[aria-label], img[alt], track[label]")) {
      const value =
        element.getAttribute("aria-label") ??
        element.getAttribute("alt") ??
        element.getAttribute("label") ??
        "";
      expect(value).not.toMatch(HANGUL);
    }
  });

  it("renders fit-lab variant with zero Hangul in EN mode after opening audio and disclosure", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MarketFitVisualHeroStrip variant="fit-lab" totalCount={5} readyCount={3} />,
    );

    const summary = container.querySelector("summary");
    if (summary) fireEvent.click(summary);
    fireEvent.click(screen.getByTestId("market-fit-audio-toggle"));

    expect(container.textContent).not.toMatch(HANGUL);
    for (const element of container.querySelectorAll("[aria-label], img[alt], track[label]")) {
      const value =
        element.getAttribute("aria-label") ??
        element.getAttribute("alt") ??
        element.getAttribute("label") ??
        "";
      expect(value).not.toMatch(HANGUL);
    }
  });
});
