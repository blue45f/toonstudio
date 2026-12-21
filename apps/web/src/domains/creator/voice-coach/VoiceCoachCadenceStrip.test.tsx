// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { VoiceCoachCadenceStrip } from "./VoiceCoachCadenceStrip";

const HANGUL = /[가-힣]/u;

afterEach(cleanup);

describe("VoiceCoachCadenceStrip", () => {
  it("초기 마운트에 audio 요소 0건을 유지하고 클릭 시 preload='none' 청음과 -9 dB 더킹 토글을 지원한다", () => {
    render(
      <VoiceCoachCadenceStrip
        locale="ko"
        selectedTone="warm-guide"
        playing={false}
        totalPauseMs={640}
        averagePitch={1.04}
      />,
    );

    expect(document.querySelectorAll("audio")).toHaveLength(0);

    fireEvent.click(screen.getByTestId("vc-cadence-audition-ducking"));
    const audio = screen.getByTestId("vc-cadence-audition-audio") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.volume).toBeCloseTo(0.35, 2);

    fireEvent.click(screen.getByTestId("vc-cadence-ducking-toggle"));
    expect(audio.volume).toBeCloseTo(0.9, 2);

    fireEvent.click(screen.getByTestId("vc-cadence-audition-ducking"));
    expect(document.querySelectorAll("audio")).toHaveLength(0);
  });

  it("EN 모드에서는 모든 텍스트와 속성에 한글이 0자다", () => {
    const { container } = render(
      <VoiceCoachCadenceStrip
        locale="en"
        selectedTone="calm-focus"
        playing
        totalPauseMs={420}
        averagePitch={0.98}
      />,
    );
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    fireEvent.click(screen.getByTestId("vc-cadence-audition-cadence"));
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });
});
