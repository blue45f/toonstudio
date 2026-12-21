// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReaderMoodChimeButton, ReaderMoodWaveformSvg } from "./ReaderMoodAudioPreview";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ReaderMoodAudioPreview", () => {
  it("무드 파형 SVG를 렌더링하고 미리듣기 차임 버튼의 pressed 상태를 전환한다", () => {
    render(
      <>
        <ReaderMoodWaveformSvg moodId="tension" />
        <ReaderMoodChimeButton moodId="tension" moodLabel="Tension" />
      </>,
    );

    expect(screen.getByTestId("reader-mood-wave-tension")).toBeTruthy();

    const chimeBtn = screen.getByTestId("reader-mood-chime-btn");
    fireEvent.click(chimeBtn);
    expect(chimeBtn.getAttribute("aria-pressed")).toBe("true");
  });
});
