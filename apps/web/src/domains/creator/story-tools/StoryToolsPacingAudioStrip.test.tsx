// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StoryToolsPacingAudioStrip } from "./StoryToolsPacingAudioStrip";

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

describe("StoryToolsPacingAudioStrip", () => {
  it("renders the verified story tools hero and mounts audio preload=none only on click", () => {
    const { container } = render(<StoryToolsPacingAudioStrip />);

    const heroImg = container.querySelector('img[src="/brand/atelier-page-heroes/story-tools-pacing-atelier-hero.webp"]');
    expect(heroImg).toBeTruthy();
    expect(container.querySelector('img[src="/brand/toonstudio-premium-icons/workflow.webp"]')).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();

    const ambientBtn = screen.getByTestId("story-tools-ambient-audio-btn");
    const briefingBtn = screen.getByTestId("story-tools-briefing-audio-btn");
    expect(ambientBtn.className).toContain("min-h-11");
    expect(briefingBtn.className).toContain("min-h-11");

    fireEvent.click(ambientBtn);
    const ambientAudio = screen.getByTestId("story-tools-mounted-audio");
    expect(ambientAudio.tagName).toBe("AUDIO");
    expect(ambientAudio.getAttribute("preload")).toBe("none");
    expect(ambientAudio.hasAttribute("controls")).toBe(true);
    expect(ambientAudio.hasAttribute("autoplay")).toBe(false);
    expect(ambientAudio.getAttribute("src")).toBe("/audio/flow-radio/storyboard-rain-piano.mp3");

    fireEvent.click(briefingBtn);
    const briefingAudio = screen.getByTestId("story-tools-mounted-audio");
    expect(briefingAudio.getAttribute("preload")).toBe("none");
    expect(briefingAudio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-storyboard-pacing.mp3");
    const track = briefingAudio.querySelector("track");
    expect(track?.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-storyboard-pacing.vtt");

    fireEvent.click(briefingBtn);
    expect(container.querySelector("audio")).toBeNull();
  });

  it("contains zero Hangul in EN mode before and after mounting audio and expanding disclosure", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<StoryToolsPacingAudioStrip />);

    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);

    const summary = container.querySelector("details > summary");
    if (summary) fireEvent.click(summary);
    fireEvent.click(screen.getByTestId("story-tools-ambient-audio-btn"));
    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);

    fireEvent.click(screen.getByTestId("story-tools-briefing-audio-btn"));
    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);
  });
});
