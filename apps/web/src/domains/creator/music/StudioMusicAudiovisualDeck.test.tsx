// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_AUDIOVISUAL_PRESETS_6 } from "@/shared/audio/studio-audiovisual-packs";
import { useI18n } from "@/shared/lib/i18n";

import {
  StudioMusicAudiovisualDeck,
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

describe("StudioMusicAudiovisualDeck", () => {
  it("renders AtelierPageVisualHero with hero-studio-music.webp and folded toolkit disclosure", () => {
    const { container } = render(<StudioMusicVisualHero starterCount={7} />);
    const hero = screen.getByTestId("studio-music-visual-hero");
    const img = hero.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/brand/atelier-page-heroes/hero-studio-music.webp");
    expect(hero.querySelector("h1")).toBeNull();
    expect(hero.querySelector("h2")?.textContent).toContain("오리지널 OST");
    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(hero.textContent ?? "").not.toMatch(BANNED_HYPE_RE);
  });

  it("mounts zero audio/video tags on initial load, performs zero fetches/storage writes, and toggles -9 dB ducking on click", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(<StudioMusicAudiovisualDeck />);
    const deck = screen.getByTestId("studio-music-audiovisual-deck");

    expect(container.querySelectorAll("audio")).toHaveLength(0);
    expect(container.querySelectorAll("video")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(deck.textContent ?? "").not.toMatch(BANNED_HYPE_RE);

    for (const preset of STUDIO_AUDIOVISUAL_PRESETS_6) {
      expect(screen.getByTestId(`music-av-preset-${preset.id}`).className).toContain("min-h-11");
    }

    // Click to mount <audio preload="none">
    const auditionToggle = screen.getByTestId("music-av-audition-toggle");
    fireEvent.click(auditionToggle);
    const audio = screen.getByTestId("music-av-audition-audio") as HTMLAudioElement;
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.getAttribute("src")).toBe(STUDIO_AUDIOVISUAL_PRESETS_6[0]?.audioSrc);
    expect(audio.volume).toBeCloseTo(1.0, 2);
    expect(audio.querySelector("track")?.getAttribute("kind")).toBe("captions");

    // Toggle -9 dB ducking -> 35% volume
    const duckToggle = screen.getByTestId("music-av-duck-toggle");
    fireEvent.click(duckToggle);
    expect(duckToggle.getAttribute("aria-pressed")).toBe("true");
    expect(audio.volume).toBeCloseTo(0.35, 2);
    expect(screen.getByTestId("music-av-duck-readout").textContent).toContain("-9 dB");

    // Switch to a video-enabled preset and click to mount <video preload="none" playsInline>
    fireEvent.click(screen.getByTestId("music-av-preset-preset-camera-dolly"));
    expect(container.querySelectorAll("video")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("music-av-video-toggle"));
    const video = screen.getByTestId("music-av-audition-video") as HTMLVideoElement;
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.querySelector("track")?.getAttribute("kind")).toBe("captions");

    // Close audition cleanly
    fireEvent.click(auditionToggle);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("renders strictly Hangul-free copy in EN mode across hero, audiovisual deck, and tempo preview", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <>
        <StudioMusicVisualHero starterCount={7} />
        <StudioMusicAudiovisualDeck />
        <StudioMusicTempoArcPreview bpm={138} seconds={30} arc="build" busy={false} />
      </>,
    );
    fireEvent.click(screen.getByTestId("music-av-audition-toggle"));
    fireEvent.click(screen.getByTestId("music-av-preset-preset-shortform-hook"));
    fireEvent.click(screen.getByTestId("music-av-video-toggle"));

    expect(container.textContent ?? "").not.toMatch(HANGUL_RE);
    for (const el of container.querySelectorAll("[aria-label], img[alt], track")) {
      expect(el.getAttribute("aria-label") ?? "").not.toMatch(HANGUL_RE);
      expect(el.getAttribute("alt") ?? "").not.toMatch(HANGUL_RE);
      expect(el.getAttribute("label") ?? "").not.toMatch(HANGUL_RE);
    }
  });
});
