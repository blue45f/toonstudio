// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CreateWorkAudioVisualHero } from "./CreateWorkAudioVisualHero";

afterEach(() => {
  useI18n.getState().setLang("ko");
  cleanup();
});

describe("CreateWorkAudioVisualHero", () => {
  it("작품 히어로를 렌더링하고 클릭 시에만 preload='none' 오디오·비디오를 마운트한다", () => {
    const { container } = render(
      <CreateWorkAudioVisualHero
        title="별빛 정거장"
        pageCount={8}
        hasMotionFx
        remixAllowed
        description="첫 번째 단편 소개"
      />,
    );

    const hero = screen.getByTestId("hero-create-work");
    expect(hero.querySelector("img")?.getAttribute("src")).toBe(
      "/brand/atelier-page-heroes/hero-create-work.webp",
    );
    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("video")).toBeNull();

    const audioBtn = screen.getByTestId("work-audition-audio-btn");
    expect(audioBtn.className).toContain("min-h-11");
    fireEvent.click(audioBtn);
    const audioEl = screen.getByTestId("work-audition-audio");
    expect(audioEl.getAttribute("preload")).toBe("none");
    expect(audioEl.hasAttribute("controls")).toBe(true);

    const videoBtn = screen.getByTestId("work-audition-video-btn");
    fireEvent.click(videoBtn);
    const videoEl = screen.getByTestId("work-audition-video");
    expect(videoEl.getAttribute("preload")).toBe("none");
    expect(videoEl.hasAttribute("playsinline")).toBe(true);
  });

  it("영문 로케일에서 한글 없이 렌더링한다", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <CreateWorkAudioVisualHero
        title="Starlight Station"
        pageCount={8}
        hasMotionFx={false}
        remixAllowed={false}
        description="Short story synopsis"
      />,
    );

    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
