// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { SpatialReaderAmbientStrip } from "./SpatialReaderAmbientStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("SpatialReaderAmbientStrip", () => {
  it("초기 마운트에는 audio와 role=status가 없고 공간음·브리핑 버튼 클릭 시 preload='none'으로 마운트한다", () => {
    render(
      <SpatialReaderAmbientStrip
        curvatureLabel="90° 원통"
        gazeLabel="가리키는 컷 강조"
        panelCount={3}
      />,
    );

    expect(screen.getByTestId("hero-spatial-reader")).toBeTruthy();
    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(screen.queryByRole("status")).toBeNull();

    const ambientBtn = screen.getByTestId("spatial-ambient-audio-toggle");
    const guideBtn = screen.getByTestId("spatial-guide-audio-toggle");
    expect(ambientBtn.className).toContain("min-h-11");
    expect(guideBtn.className).toContain("min-h-11");

    fireEvent.click(ambientBtn);
    const ambientAudio = screen.getByTestId("spatial-ambient-audio-player") as HTMLAudioElement;
    expect(ambientAudio.getAttribute("preload")).toBe("none");
    expect(ambientAudio.hasAttribute("controls")).toBe(true);
    expect(ambientAudio.getAttribute("src")).toBe("/audio/flow-radio/background-3d-ambient.mp3");

    fireEvent.click(guideBtn);
    expect(screen.queryByTestId("spatial-ambient-audio-player")).toBeNull();
    const guideAudio = screen.getByTestId("spatial-guide-audio-player") as HTMLAudioElement;
    expect(guideAudio.getAttribute("preload")).toBe("none");
    expect(guideAudio.hasAttribute("controls")).toBe(true);
    expect(guideAudio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-3d-poser-lift3d.mp3");
    expect(guideAudio.querySelector("track")?.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-3d-poser-lift3d.vtt",
    );

    fireEvent.click(guideBtn);
    expect(document.querySelectorAll("audio")).toHaveLength(0);
  });

  it("EN 모드에서는 초기 렌더와 두 오디오 트랙 마운트 후 모두 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <SpatialReaderAmbientStrip
        curvatureLabel="120° Dome"
        gazeLabel="Current Panel"
        panelCount={0}
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    for (const img of container.querySelectorAll("img")) {
      expect(HANGUL.test(img.getAttribute("alt") ?? "")).toBe(false);
    }

    act(() => {
      fireEvent.click(screen.getByTestId("spatial-ambient-audio-toggle"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);

    act(() => {
      fireEvent.click(screen.getByTestId("spatial-guide-audio-toggle"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
