// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MultiDeviceSetupVisualStrip } from "./MultiDeviceSetupVisualStrip";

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

describe("MultiDeviceSetupVisualStrip", () => {
  it("renders router-less with hero + craft artwork, click-to-mount preload='none' audio, and 0 Hangul in EN", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<MultiDeviceSetupVisualStrip />);

    const hero = screen.getByTestId("multi-device-setup-visual-strip");
    expect(hero.querySelector('img[src="/brand/ink-tide/scenes/screens.webp"]')).toBeTruthy();
    expect(hero.querySelector('img[src="/brand/gemini-ultra-studio-craft/craft-multidevice-pen-display.webp"]')).toBeTruthy();
    expect(container.querySelectorAll("audio")).toHaveLength(0);

    const toggle = screen.getByTestId("multi-device-audio-toggle");
    expect(toggle.className).toContain("min-h-11");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    const audio = container.querySelector("audio");
    expect(audio).toBeTruthy();
    expect(audio?.getAttribute("preload")).toBe("none");
    expect(audio?.hasAttribute("controls")).toBe(true);
    expect(audio?.getAttribute("src")).toBe("/audio/flow-radio/ink-lineart-lofi.mp3");
    expect(HANGUL_RE.test(collectAccessibleCopy(container))).toBe(false);

    fireEvent.click(toggle);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
  });

  it("renders Korean copy by default without mounting audio until clicked", () => {
    useI18n.setState({ lang: "ko" });
    const { container } = render(<MultiDeviceSetupVisualStrip />);

    expect(screen.getByText("펜을 든 채로 발과 왼손을 쓰세요")).toBeTruthy();
    // 편집기에 연결되지 않는 기기를 연결된다고 하지 않는다.
    expect(collectAccessibleCopy(container)).not.toMatch(/폰 팔레트|5종/u);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
  });
});
