// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { EasyComicVisualHeroStrip } from "./EasyComicVisualHeroStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("EasyComicVisualHeroStrip", () => {
  it("초기 마운트에는 audio와 role=status가 없고 클릭 시 preload='none' 집중 피아노 오디오를 마운트한다", () => {
    render(
      <EasyComicVisualHeroStrip
        formatId="vertical-scroll"
        genre="romance"
        panelCount={6}
        maxPanels={8}
      />,
    );

    expect(screen.getByTestId("hero-easy-comic")).toBeTruthy();
    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(screen.queryByRole("status")).toBeNull();

    const toggle = screen.getByTestId("easy-comic-focus-audio-toggle");
    expect(toggle.className).toContain("min-h-11");
    fireEvent.click(toggle);

    const audio = screen.getByTestId("easy-comic-focus-audio-player") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("src")).toBe("/audio/flow-radio/storyboard-rain-piano.mp3");
  });

  it("EN 모드에서는 초기 렌더와 오디오 마운트 후 모두 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <EasyComicVisualHeroStrip
        formatId="four-cut-grid"
        genre="daily"
        panelCount={4}
        maxPanels={4}
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    for (const img of container.querySelectorAll("img")) {
      expect(HANGUL.test(img.getAttribute("alt") ?? "")).toBe(false);
    }

    act(() => {
      fireEvent.click(screen.getByTestId("easy-comic-focus-audio-toggle"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });
});
