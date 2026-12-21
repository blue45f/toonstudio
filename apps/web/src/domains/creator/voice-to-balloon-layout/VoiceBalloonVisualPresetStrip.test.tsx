// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VoiceBalloonVisualPresetStrip } from "./VoiceBalloonVisualPresetStrip";
import { VOICE_BALLOON_PRESETS, layoutVoiceToBalloons } from "./voice-to-balloon-engine";

const HANGUL = /[가-힣]/u;

afterEach(cleanup);

describe("VoiceBalloonVisualPresetStrip", () => {
  it("초기 마운트에 audio 요소 0건, 프리셋 전환 및 클릭 기반 preload='none' -9 dB 더킹 청음을 제공한다", () => {
    const first = VOICE_BALLOON_PRESETS[0]!;
    const layout = layoutVoiceToBalloons(first.cues);
    const onSelectPreset = vi.fn();

    render(
      <VoiceBalloonVisualPresetStrip
        isEn={false}
        presets={VOICE_BALLOON_PRESETS}
        activePresetId={first.id}
        balloons={layout.balloons}
        onSelectPreset={onSelectPreset}
      />,
    );

    expect(document.querySelectorAll("audio")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "로맨스 속삭임" }));
    expect(onSelectPreset).toHaveBeenCalledExactlyOnceWith("romance-whisper");

    fireEvent.click(screen.getByTestId("voice-balloon-audition-toggle"));
    const audio = screen.getByTestId("voice-balloon-audition-audio") as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.volume).toBeCloseTo(0.35, 2);

    fireEvent.click(screen.getByTestId("voice-balloon-ducking-toggle"));
    expect(audio.volume).toBeCloseTo(0.9, 2);
  });

  it("EN 모드에서는 시각 프리셋과 청음 컨트롤에 한글이 0자다", () => {
    const first = VOICE_BALLOON_PRESETS[0]!;
    const layout = layoutVoiceToBalloons(first.cues);
    const { container } = render(
      <VoiceBalloonVisualPresetStrip
        isEn
        presets={VOICE_BALLOON_PRESETS}
        activePresetId={first.id}
        balloons={layout.balloons}
        onSelectPreset={() => undefined}
      />,
    );

    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    fireEvent.click(screen.getByTestId("voice-balloon-audition-toggle"));
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });
});
