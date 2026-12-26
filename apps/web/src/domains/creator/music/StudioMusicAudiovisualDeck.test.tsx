// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  StudioMusicTempoArcPreview,
  StudioMusicVisualHero,
} from "./StudioMusicAudiovisualDeck";

const initialLang = useI18n.getState().lang;
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;
const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"],
    ["압도", "적"],
    ["혁신", "적"],
    ["차세", "대"],
    ["초격", "차"],
    ["독보", "적"],
    ["패러", "다임"],
    ["원활한\\s+", "워크플로우"],
    ["하는 것을 ", "가능하게"],
    ["직관적인 ", "경험을 제공"],
  ]
    .map((parts) => parts.join(""))
    .join("|"),
  "u",
);

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("StudioMusicVisualHero", () => {
  it("renders AtelierPageVisualHero with studio-music-room-hero.webp and folded toolkit disclosure", () => {
    const { container } = render(<StudioMusicVisualHero starterCount={7} />);
    const hero = screen.getByTestId("studio-music-visual-hero");
    const img = hero.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/brand/atelier-page-heroes/studio-music-room-hero.webp");
    expect(hero.querySelector("h1")).toBeNull();
    expect(hero.querySelector("h2")?.textContent).toContain("오리지널 OST");
    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(hero.textContent ?? "").not.toMatch(BANNED_HYPE_RE);
  });

  it("renders strictly Hangul-free copy in EN mode across hero and tempo preview", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <>
        <StudioMusicVisualHero starterCount={7} />
        <StudioMusicTempoArcPreview bpm={138} seconds={30} arc="build" busy={false} />
      </>,
    );
    expect(container.textContent ?? "").not.toMatch(HANGUL_RE);
    for (const el of container.querySelectorAll("[aria-label], img[alt], track")) {
      expect(el.getAttribute("aria-label") ?? "").not.toMatch(HANGUL_RE);
      expect(el.getAttribute("alt") ?? "").not.toMatch(HANGUL_RE);
      expect(el.getAttribute("label") ?? "").not.toMatch(HANGUL_RE);
    }
  });
});
