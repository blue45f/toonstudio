// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MotionWebtoonVisualHeroStrip } from "./MotionWebtoonVisualHeroStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("MotionWebtoonVisualHeroStrip", () => {
  it("초기 마운트에는 video/audio를 생성하지 않고 클릭 시 preload='none' playsInline으로 마운트한다", () => {
    const onSelectScrollRig = vi.fn();
    render(
      <MotionWebtoonVisualHeroStrip
        aspectRatio="9:16"
        scrollRig="zdepth-5layer-parallax"
        cutCount={4}
        onSelectScrollRig={onSelectScrollRig}
      />,
    );

    expect(screen.getByTestId("hero-motion-webtoon")).toBeTruthy();
    expect(document.querySelectorAll("video")).toHaveLength(0);
    expect(document.querySelectorAll("audio")).toHaveLength(0);

    fireEvent.click(screen.getByTestId("motion-hero-rig-spring-balloon-physics"));
    expect(onSelectScrollRig).toHaveBeenCalledExactlyOnceWith("spring-balloon-physics");

    fireEvent.click(screen.getByTestId("motion-veo-toggle-dolly"));
    const video = screen.getByTestId("motion-veo-video-dolly") as HTMLVideoElement;
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.hasAttribute("controls")).toBe(true);

    fireEvent.click(screen.getByTestId("motion-cue-toggle-dolly"));
    const audio = screen.getByTestId("motion-cue-audio-dolly") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
  });

  it("EN 모드에서는 히어로와 Veo 모션 스터디 UI에 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MotionWebtoonVisualHeroStrip
        aspectRatio="3:4"
        scrollRig="zdepth-5layer-parallax"
        cutCount={2}
        onSelectScrollRig={() => undefined}
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    act(() => {
      fireEvent.click(screen.getByTestId("motion-veo-toggle-lighting"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });
});
