// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PoserLightingVisualStrip } from "./PoserLightingVisualStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("PoserLightingVisualStrip", () => {
  it("초기 마운트에는 audio와 role=status가 없고 조명 전환·클릭 시 preload='none' 오디오를 마운트한다", () => {
    const onSelectLightingMood = vi.fn();
    render(
      <PoserLightingVisualStrip
        activeLensMm={35}
        activeSolverLabel="무게중심"
        lightingMoodId="morning-sun"
        onSelectLightingMood={onSelectLightingMood}
      />,
    );

    expect(screen.getByTestId("hero-studio-poser")).toBeTruthy();
    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(screen.queryByRole("status")).toBeNull();

    const sunsetBtn = screen.getByTestId("poser-hero-lighting-sunset-backlight");
    expect(sunsetBtn.className).toContain("min-h-11");
    fireEvent.click(sunsetBtn);
    expect(onSelectLightingMood).toHaveBeenCalledExactlyOnceWith("sunset-backlight");

    const audioBtn = screen.getByTestId("poser-audio-briefing-toggle");
    expect(audioBtn.className).toContain("min-h-11");
    fireEvent.click(audioBtn);

    const audio = screen.getByTestId("poser-audio-briefing-player") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-3d-poser-lift3d.mp3");
    expect(audio.querySelector("track")?.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-3d-poser-lift3d.vtt",
    );

    fireEvent.click(audioBtn);
    expect(document.querySelectorAll("audio")).toHaveLength(0);

    const walkthroughFold = screen.getByTestId("poser-vids-walkthrough-fold") as HTMLDetailsElement;
    expect(walkthroughFold.open).toBe(false);
    expect(screen.getByTestId("google-vids-walkthrough-dock-vids-3d-pose-to-ink")).toBeTruthy();
  });

  it("EN 모드에서는 초기 렌더와 오디오 마운트 후 모두 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <PoserLightingVisualStrip
        activeLensMm={85}
        activeSolverLabel="Balance"
        lightingMoodId="night-neon"
        onSelectLightingMood={() => undefined}
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    for (const img of container.querySelectorAll("img")) {
      expect(HANGUL.test(img.getAttribute("alt") ?? "")).toBe(false);
    }

    act(() => {
      fireEvent.click(screen.getByTestId("poser-audio-briefing-toggle"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    const audio = screen.getByTestId("poser-audio-briefing-player");
    expect(HANGUL.test(audio.getAttribute("aria-label") ?? "")).toBe(false);
    expect(HANGUL.test(audio.querySelector("track")?.getAttribute("label") ?? "")).toBe(false);
  });
});
