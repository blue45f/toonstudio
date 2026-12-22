// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { McpAutomationVisualStrip } from "./McpAutomationVisualStrip";
import { ToolchainVisualHeroStrip } from "./ToolchainVisualHeroStrip";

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

describe("ToolchainVisualHeroStrip & McpAutomationVisualStrip", () => {
  it("renders ToolchainVisualHeroStrip with click-to-mount audio preload='none' and 0 Hangul in EN", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<ToolchainVisualHeroStrip />);

    const hero = screen.getByTestId("toolchain-visual-hero-strip");
    expect(hero.querySelector('img[src="/brand/atelier-page-heroes/hero-studio-toolchain.webp"]')).toBeTruthy();
    expect(hero.querySelector('img[src="/brand/gemini-ultra-studio-craft/craft-mcp-automation-loom.webp"]')).toBeTruthy();
    expect(container.querySelectorAll("audio")).toHaveLength(0);

    const toggle = screen.getByTestId("toolchain-audio-briefing-toggle");
    expect(toggle.className).toContain("min-h-11");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    const audio = container.querySelector("audio");
    expect(audio).toBeTruthy();
    expect(audio?.getAttribute("preload")).toBe("none");
    expect(audio?.hasAttribute("controls")).toBe(true);
    expect(audio?.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-mcp-print-preflight.mp3");
    expect(HANGUL_RE.test(collectAccessibleCopy(container))).toBe(false);

    fireEvent.click(toggle);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
  });

  it("renders McpAutomationVisualStrip with craft artwork, click-to-mount MCP audio, and 0 Hangul in EN", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<McpAutomationVisualStrip />);

    const hero = screen.getByTestId("mcp-automation-visual-strip");
    expect(hero.querySelector('img[src="/brand/atelier-page-heroes/hero-studio-mcp.webp"]')).toBeTruthy();
    expect(hero.querySelector('img[src="/brand/gemini-ultra-studio-craft/craft-mcp-automation-loom.webp"]')).toBeTruthy();
    expect(container.querySelectorAll("audio")).toHaveLength(0);

    const toggle = screen.getByTestId("mcp-audio-guide-toggle");
    expect(toggle.className).toContain("min-h-11");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    const audio = container.querySelector("audio");
    expect(audio).toBeTruthy();
    expect(audio?.getAttribute("preload")).toBe("none");
    expect(audio?.hasAttribute("controls")).toBe(true);
    expect(audio?.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-mcp-print-preflight.mp3");
    expect(audio?.querySelector('track[kind="captions"]')).toBeTruthy();
    expect(HANGUL_RE.test(collectAccessibleCopy(container))).toBe(false);

    fireEvent.click(toggle);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
  });
});
