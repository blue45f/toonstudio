// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { TimelapseTelemetryAudioPreview } from "./TimelapseTelemetryAudioPreview";

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("TimelapseTelemetryAudioPreview", () => {
  it("배속 배지·초당 작화 리듬 지표와 44px 펜 리듬음 버튼을 렌더링한다", () => {
    render(
      <TimelapseTelemetryAudioPreview
        replaySpeed="16x"
        totalStrokes={1_800}
        totalSeconds={120}
      />,
    );

    const preview = screen.getByTestId("timelapse-telemetry-audio-preview");
    expect(preview.textContent).toContain("16x");
    expect(preview.textContent).toContain("15획");

    const btn = screen.getByTestId("timelapse-foley-preview-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });

  it("영어(en) 로케일에서 한글 없이 렌더링된다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <TimelapseTelemetryAudioPreview
        replaySpeed="4x"
        totalStrokes={600}
        totalSeconds={60}
      />,
    );

    const preview = screen.getByTestId("timelapse-telemetry-audio-preview");
    expect(preview.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("timelapse-foley-preview-btn").textContent).toContain("Stroke rhythm cue");
  });
});
