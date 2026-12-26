// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CreateChallengesAudioVisualHero } from "./CreateChallengesAudioVisualHero";

afterEach(() => {
  useI18n.getState().setLang("ko");
  cleanup();
});

describe("CreateChallengesAudioVisualHero", () => {
  it("챌린지 히어로를 표시하고 클릭 시에만 preload='none' 오디오·비디오를 마운트한다", () => {
    const { container } = render(
      <CreateChallengesAudioVisualHero
        ongoingCount={2}
        totalEntries={17}
        activeChallengeTitle="가을밤 산책"
      />,
    );

    const hero = screen.getByTestId("hero-create-challenges");
    expect(hero.querySelector("img")?.getAttribute("src")).toBe(
      "/brand/atelier-page-heroes/create-challenges-stage-hero.webp",
    );
    expect(
      hero.querySelector('img[src="/brand/toonstudio-premium-icons/ranking.webp"]'),
    ).toBeTruthy();
    expect(screen.getByTestId("jewel-media-dock-create-challenges-stage")).toBeTruthy();
    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("video")).toBeNull();

    const audioBtn = screen.getByTestId("challenges-audition-audio-btn");
    expect(audioBtn.className).toContain("min-h-11");
    fireEvent.click(audioBtn);
    const audioEl = screen.getByTestId("challenges-audition-audio");
    expect(audioEl.getAttribute("preload")).toBe("none");
    expect(audioEl.hasAttribute("controls")).toBe(true);

    const videoBtn = screen.getByTestId("challenges-audition-video-btn");
    fireEvent.click(videoBtn);
    const videoEl = screen.getByTestId("challenges-audition-video");
    expect(videoEl.getAttribute("preload")).toBe("none");
    expect(videoEl.hasAttribute("playsinline")).toBe(true);

    fireEvent.click(screen.getByTestId("challenges-mood-preset-preset-lighting-dusk"));
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("video")).toBeNull();
  });

  it("영문 로케일에서 한글 없이 렌더링한다", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <CreateChallengesAudioVisualHero
        ongoingCount={2}
        totalEntries={17}
        activeChallengeTitle="Autumn Walk"
      />,
    );

    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
