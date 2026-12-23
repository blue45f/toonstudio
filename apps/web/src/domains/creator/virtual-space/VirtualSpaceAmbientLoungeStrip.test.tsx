// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { VirtualSpaceAmbientLoungeStrip } from "./VirtualSpaceAmbientLoungeStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("VirtualSpaceAmbientLoungeStrip", () => {
  it("초기에는 audio를 마운트하지 않고 분위기 전환·집중 라디오 클릭 청음(preload='none')이 동작한다", () => {
    const onChangeAtmosphere = vi.fn();
    const onOpenAudioSettings = vi.fn();
    render(
      <VirtualSpaceAmbientLoungeStrip
        atmosphere="balanced"
        onChangeAtmosphere={onChangeAtmosphere}
        onOpenAudioSettings={onOpenAudioSettings}
      />,
    );

    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(screen.getByTestId("virtual-space-ambient-lounge-strip")).toBeTruthy();

    fireEvent.click(screen.getByTestId("space-lounge-atmosphere-focus"));
    expect(onChangeAtmosphere).toHaveBeenCalledExactlyOnceWith("focus");

    fireEvent.click(screen.getByTestId("space-lounge-open-settings"));
    expect(onOpenAudioSettings).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByTestId("space-lounge-radio-rain-piano"));
    const audio = screen.getByTestId("space-lounge-radio-audio") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.getAttribute("src")).toBe("/audio/flow-radio/storyboard-rain-piano.mp3");
    expect(audio.querySelector('track[kind="captions"]')).toBeTruthy();

    fireEvent.click(screen.getByTestId("space-lounge-radio-rain-piano"));
    expect(document.querySelectorAll("audio")).toHaveLength(0);
  });

  it("EN 모드에서는 라운지 프리뷰와 오디오 컨트롤에 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <VirtualSpaceAmbientLoungeStrip
        compact
        atmosphere="focus"
        onChangeAtmosphere={() => undefined}
        onOpenAudioSettings={() => undefined}
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    fireEvent.click(screen.getByTestId("space-lounge-radio-lineart-lofi"));
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });

  it("hideAtmosphereControls가 켜지면 중복 분위기 버튼을 숨기고 집중 라디오만 유지한다", () => {
    render(
      <VirtualSpaceAmbientLoungeStrip
        atmosphere="balanced"
        onChangeAtmosphere={() => undefined}
        hideAtmosphereControls
      />,
    );

    expect(screen.queryByTestId("space-lounge-atmosphere-focus")).toBeNull();
    expect(screen.queryByTestId("space-lounge-atmosphere-balanced")).toBeNull();
    fireEvent.click(screen.getByTestId("space-lounge-radio-rain-piano"));
    expect(screen.getByTestId("space-lounge-radio-audio")).toBeTruthy();
  });
});
