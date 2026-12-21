// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CreateSeriesAudioVisualHero } from "./CreateSeriesAudioVisualHero";

afterEach(() => {
  useI18n.getState().setLang("ko");
  cleanup();
});

describe("CreateSeriesAudioVisualHero", () => {
  it("시리즈 히어로를 렌더링하고 클릭 시에만 preload='none' 사운드·영상을 마운트한다", () => {
    const { container } = render(
      <CreateSeriesAudioVisualHero
        seriesTitle="새벽의 궤도"
        episodeCount={3}
        views={600}
        likes={60}
        disclosureCount={2}
        disclosureBody={<p className="m-0">시리즈 소개 문단</p>}
      />,
    );

    const hero = screen.getByTestId("hero-create-series");
    expect(hero.querySelector("img")?.getAttribute("src")).toBe(
      "/brand/atelier-page-heroes/hero-create-series.webp",
    );
    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("video")).toBeNull();

    const audioBtn = screen.getByTestId("series-audition-audio-btn");
    expect(audioBtn.className).toContain("min-h-11");
    fireEvent.click(audioBtn);
    const audioEl = screen.getByTestId("series-audition-audio");
    expect(audioEl.getAttribute("preload")).toBe("none");
    expect(audioEl.hasAttribute("controls")).toBe(true);

    const videoBtn = screen.getByTestId("series-audition-video-btn");
    fireEvent.click(videoBtn);
    const videoEl = screen.getByTestId("series-audition-video");
    expect(videoEl.getAttribute("preload")).toBe("none");
    expect(videoEl.hasAttribute("playsinline")).toBe(true);
  });

  it("영문 로케일에서 한글 없이 렌더링한다", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <CreateSeriesAudioVisualHero
        seriesTitle="Orbit at Dawn"
        episodeCount={3}
        views={600}
        likes={60}
        disclosureCount={1}
        disclosureBody={<p className="m-0">Orbital station mystery</p>}
      />,
    );

    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
