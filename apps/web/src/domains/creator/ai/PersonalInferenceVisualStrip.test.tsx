// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PersonalInferenceVisualStrip } from "./PersonalInferenceVisualStrip";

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

describe("PersonalInferenceVisualStrip", () => {
  it("renders the verified hero and craft workbench art, mounting audio preload=none only on click", () => {
    const { container } = render(<PersonalInferenceVisualStrip />);

    expect(
      container.querySelector('img[src="/brand/atelier-page-heroes/personal-inference-deck-hero.webp"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('img[src="/brand/toonstudio-premium-icons/guide.webp"]'),
    ).toBeTruthy();
    expect(screen.getByTestId("jewel-media-dock-personal-inference-deck")).toBeTruthy();
    expect(
      container.querySelector('img[src="/brand/gemini-ultra-studio-craft/craft-local-ai-workbench.webp"]'),
    ).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("video")).toBeNull();
    // KO 모드에서 영문 eyebrow가 누출되지 않아야 한다.
    expect(screen.queryByText("Local-First · Key Boundary")).toBeNull();
    expect(screen.getByText("로컬 우선 · 키 경계")).toBeTruthy();

    const btn = screen.getByTestId("personal-inference-audio-btn");
    expect(btn.className).toContain("min-h-11");

    fireEvent.click(btn);
    const audio = screen.getByTestId("personal-inference-mounted-audio");
    expect(audio.tagName).toBe("AUDIO");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.hasAttribute("autoplay")).toBe(false);
    expect(audio.getAttribute("src")).toBe("/audio/flow-radio/storyboard-rain-piano.mp3");

    fireEvent.click(btn);
    expect(container.querySelector("audio")).toBeNull();
  });

  it("renders zero Hangul in EN mode before and after opening disclosure and audio", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<PersonalInferenceVisualStrip />);

    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);

    const summary = container.querySelector("details > summary");
    if (summary) fireEvent.click(summary);
    fireEvent.click(screen.getByTestId("personal-inference-audio-btn"));
    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);
  });
});
