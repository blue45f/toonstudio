// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioRetentionDuckingStrip } from "./StudioRetentionDuckingStrip";

const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("StudioRetentionDuckingStrip", () => {
  it("mounts zero audio on load, renders av-ducking-stage, and toggles preload='none' audio with -9 dB ducking", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(
      <StudioRetentionDuckingStrip
        isKo={true}
        scrollY={4535}
        focalY={4985}
        crossfadeActive={true}
        averageRetentionScore={82}
        paidWallReadinessScore={78}
      />,
    );

    const strip = screen.getByTestId("retention-ducking-visual-strip");
    expect(strip.querySelector("img")?.getAttribute("src")).toBe(
      "/brand/gemini-ultra-audiovisual/av-ducking-stage.webp",
    );
    expect(container.querySelectorAll("audio")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("retention-av-audition-toggle"));
    const audio = screen.getByTestId("retention-av-audition-audio") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.volume).toBeCloseTo(0.35, 2);
    expect(audio.querySelector("track")?.getAttribute("kind")).toBe("captions");

    fireEvent.click(screen.getByTestId("retention-av-duck-toggle"));
    expect(audio.volume).toBeCloseTo(1.0, 2);

    fireEvent.click(screen.getByTestId("retention-av-preset-preset-foley-turn"));
    expect(screen.getByTestId("retention-av-audition-audio").getAttribute("src")).toBe(
      "/audio/flow-cues/atelier-focus.mp3",
    );
  });

  it("renders zero Hangul when isKo is false", () => {
    const { container } = render(
      <StudioRetentionDuckingStrip
        isKo={false}
        scrollY={4535}
        focalY={4985}
        crossfadeActive={false}
        averageRetentionScore={80}
        paidWallReadinessScore={76}
      />,
    );
    fireEvent.click(screen.getByTestId("retention-av-audition-toggle"));
    expect(container.textContent ?? "").not.toMatch(HANGUL_RE);
  });
});
