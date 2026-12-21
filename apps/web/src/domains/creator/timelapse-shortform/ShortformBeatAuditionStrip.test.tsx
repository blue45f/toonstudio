// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ShortformBeatAuditionStrip } from "./ShortformBeatAuditionStrip";
import { StudioTimelapseShortformPlanner } from "./StudioTimelapseShortformPlanner";

const initialLang = useI18n.getState().lang;
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ShortformBeatAuditionStrip", () => {
  it("mounts zero audio/video on load and lazily mounts preload='none' audio + playsInline video on click", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(
      <ShortformBeatAuditionStrip
        aspectPreset="9:16"
        fps={30}
        targetDurationSec={30}
        isEn={false}
      />,
    );

    const strip = screen.getByTestId("shortform-beat-visual-strip");
    expect(strip.querySelector("img")?.getAttribute("src")).toBe(
      "/brand/gemini-ultra-audiovisual/av-shortform-beat.webp",
    );
    expect(container.querySelectorAll("audio")).toHaveLength(0);
    expect(container.querySelectorAll("video")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("shortform-av-audio-toggle"));
    const audio = screen.getByTestId("shortform-av-audio") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.volume).toBeCloseTo(1.0, 2);

    fireEvent.click(screen.getByTestId("shortform-av-duck-toggle"));
    expect(audio.volume).toBeCloseTo(0.35, 2);

    fireEvent.click(screen.getByTestId("shortform-av-video-toggle"));
    const video = screen.getByTestId("shortform-av-video") as HTMLVideoElement;
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.querySelector("track")?.getAttribute("kind")).toBe("captions");
  });

  it("renders zero Hangul across StudioTimelapseShortformPlanner when locale is en", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <StudioTimelapseShortformPlanner
        title="Episode 01"
        pageId="page-1"
        history={[]}
        steps={[]}
      />,
    );
    fireEvent.click(screen.getByTestId("shortform-av-audio-toggle"));
    fireEvent.click(screen.getByTestId("shortform-av-video-toggle"));
    expect(container.textContent ?? "").not.toMatch(HANGUL_RE);
  });
});
