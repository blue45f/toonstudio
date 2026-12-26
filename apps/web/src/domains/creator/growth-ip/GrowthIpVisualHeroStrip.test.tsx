// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { GrowthIpVisualHeroStrip } from "./GrowthIpVisualHeroStrip";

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

describe("GrowthIpVisualHeroStrip", () => {
  it.each(["growth-ip", "environment"] as const)(
    "%s 변형은 region 랜드마크를 추가하지 않고 클릭 시에만 audio preload=none을 마운트한다",
    (variant) => {
      const { container } = render(<GrowthIpVisualHeroStrip variant={variant} />);

      expect(
        container.querySelector('img[src="/brand/atelier-page-heroes/creator-growth-ip-hero.webp"]'),
      ).toBeTruthy();
      expect(
        container.querySelector('img[src="/brand/toonstudio-premium-icons/learn.webp"]'),
      ).toBeTruthy();
      expect(screen.getByTestId("jewel-media-dock-creator-growth-ip")).toBeTruthy();
      expect(screen.queryAllByRole("region")).toHaveLength(0);
      expect(container.querySelector("audio")).toBeNull();
      expect(container.querySelector("video")).toBeNull();

      const btn = screen.getByTestId(`growth-ip-audio-btn-${variant}`);
      expect(btn.className).toContain("min-h-11");

      fireEvent.click(btn);
      const audio = screen.getByTestId(`growth-ip-mounted-audio-${variant}`);
      expect(audio.tagName).toBe("AUDIO");
      expect(audio.getAttribute("preload")).toBe("none");
      expect(audio.hasAttribute("controls")).toBe(true);
      expect(audio.hasAttribute("autoplay")).toBe(false);

      fireEvent.click(btn);
      expect(container.querySelector("audio")).toBeNull();
    },
  );

  it("renders distinct framing/copy between growth-ip and environment variants and zero Hangul in EN", () => {
    useI18n.setState({ lang: "en" });

    const first = render(<GrowthIpVisualHeroStrip variant="growth-ip" />);
    const growthHeading = screen.getByRole("heading", { level: 2 }).textContent;
    expect(HANGUL_RE.test(collectAccessibleText(first.container))).toBe(false);
    fireEvent.click(screen.getByTestId("growth-ip-audio-btn-growth-ip"));
    expect(HANGUL_RE.test(collectAccessibleText(first.container))).toBe(false);
    first.unmount();

    const second = render(<GrowthIpVisualHeroStrip variant="environment" />);
    const envHeading = screen.getByRole("heading", { level: 2 }).textContent;
    expect(envHeading).not.toBe(growthHeading);
    expect(HANGUL_RE.test(collectAccessibleText(second.container))).toBe(false);
    fireEvent.click(screen.getByTestId("growth-ip-audio-btn-environment"));
    expect(HANGUL_RE.test(collectAccessibleText(second.container))).toBe(false);
  });
});
