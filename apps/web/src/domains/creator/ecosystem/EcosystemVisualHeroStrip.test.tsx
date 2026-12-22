// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { EcosystemVisualHeroStrip } from "./EcosystemVisualHeroStrip";

const HANGUL_RE = /[가-힣]/u;

function collectAccessibleCopy(root: HTMLElement): string {
  const attrs = [...root.querySelectorAll("img, button, a, audio, track, section, ul")]
    .flatMap((el) => [
      el.getAttribute("alt"),
      el.getAttribute("aria-label"),
      el.getAttribute("label"),
    ])
    .filter((value): value is string => Boolean(value));
  return `${root.textContent ?? ""} ${attrs.join(" ")}`;
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("EcosystemVisualHeroStrip", () => {
  it("renders hero + market fit craft art with 0 inputs, click-to-mount preload='none' audio, and 0 Hangul in EN", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<EcosystemVisualHeroStrip />);

    const hero = screen.getByTestId("ecosystem-visual-hero-strip");
    expect(hero.querySelector('img[src="/brand/atelier-page-heroes/hero-studio-manual.webp"]')).toBeTruthy();
    expect(hero.querySelector('img[src="/brand/gemini-ultra-studio-craft/craft-market-fit-atelier.webp"]')).toBeTruthy();
    expect(container.querySelectorAll("input, textarea")).toHaveLength(0);
    expect(container.querySelectorAll("audio")).toHaveLength(0);

    const toggle = screen.getByTestId("ecosystem-audio-guide-toggle");
    expect(toggle.className).toContain("min-h-11");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    const audio = container.querySelector("audio");
    expect(audio).toBeTruthy();
    expect(audio?.getAttribute("preload")).toBe("none");
    expect(audio?.hasAttribute("controls")).toBe(true);
    expect(audio?.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-market-fit-collab.mp3");
    expect(audio?.querySelector('track[kind="captions"]')).toBeTruthy();
    expect(HANGUL_RE.test(collectAccessibleCopy(container))).toBe(false);

    fireEvent.click(toggle);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
  });
});
