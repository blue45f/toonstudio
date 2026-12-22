// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { Lift3dMaquetteHeroStrip } from "./Lift3dMaquetteHeroStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("Lift3dMaquetteHeroStrip", () => {
  it("초기 마운트에는 audio와 role=status가 없고 클릭 시 preload='none' 오디오를 마운트한다", () => {
    render(
      <Lift3dMaquetteHeroStrip
        subject="background"
        resolution={128}
        geometryMode="relief"
      />,
    );

    expect(screen.getByTestId("hero-studio-lift3d")).toBeTruthy();
    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("레이어")).toBeNull();

    const toggle = screen.getByTestId("lift3d-audio-briefing-toggle");
    expect(toggle.className).toContain("min-h-11");
    fireEvent.click(toggle);

    const audio = screen.getByTestId("lift3d-audio-briefing-player") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-3d-poser-lift3d.mp3");
    expect(audio.querySelector("track")?.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-3d-poser-lift3d.vtt",
    );
  });

  it("EN 모드에서는 초기 렌더와 오디오 마운트 후 모두 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <Lift3dMaquetteHeroStrip
        subject="character"
        resolution={160}
        geometryMode="inflate"
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    for (const img of container.querySelectorAll("img")) {
      expect(HANGUL.test(img.getAttribute("alt") ?? "")).toBe(false);
    }

    act(() => {
      fireEvent.click(screen.getByTestId("lift3d-audio-briefing-toggle"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
