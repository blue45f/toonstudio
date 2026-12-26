// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { GenerativeStageVisualStrip } from "./GenerativeStageVisualStrip";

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

describe("GenerativeStageVisualStrip", () => {
  it("renders the verified generative hero and mounts audio preload=none only after user click", () => {
    const { container } = render(<GenerativeStageVisualStrip />);

    expect(
      container.querySelector('img[src="/brand/atelier-page-heroes/studio-generative-atelier-hero.webp"]'),
    ).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();

    const btn = screen.getByTestId("generative-stage-audio-btn");
    expect(btn.className).toContain("min-h-11");

    fireEvent.click(btn);
    const audio = screen.getByTestId("generative-stage-mounted-audio");
    expect(audio.tagName).toBe("AUDIO");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.hasAttribute("autoplay")).toBe(false);
    expect(audio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-3d-poser-lift3d.mp3");

    fireEvent.click(btn);
    expect(container.querySelector("audio")).toBeNull();
  });

  it("renders zero Hangul in EN mode across hero, disclosure artwork, and mounted audio", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<GenerativeStageVisualStrip />);

    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);

    const summary = container.querySelector("details > summary");
    if (summary) fireEvent.click(summary);
    fireEvent.click(screen.getByTestId("generative-stage-audio-btn"));
    expect(HANGUL_RE.test(collectAccessibleText(container))).toBe(false);
  });
});
