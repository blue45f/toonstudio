// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import { buildThreeCutStoryboardSeedPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import {
  clearPendingMotionTimelineSeed,
  stagePendingMotionTimelineSeed,
} from "../editorial-remix/storyboard/motion-timeline-bridge";
import { createAnimFrame } from "../timeline/frame-animation";
import { StudioFrameSoundtrackBar } from "./StudioFrameSoundtrackBar";
import { createFrameSoundtrack } from "./studio-frame-soundtrack";

const soundtrack = createFrameSoundtrack({
  label: "발소리",
  mimeType: "audio/mpeg",
  durationMs: 1000,
  dataUrl: "data:audio/mpeg;base64,SUQz",
});

describe("StudioFrameSoundtrackBar", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    clearPendingMotionTimelineSeed();
  });
  afterEach(() => cleanup());

  it("붙은 소리를 끄거나 뺄 수 있다", () => {
    expect(soundtrack.ok).toBe(true);
    if (!soundtrack.ok) return;
    const onSoundtrackChange = vi.fn();
    render(
      <StudioFrameSoundtrackBar
        frames={[createAnimFrame("data:a", "a")]}
        fps={12}
        loop
        soundtrack={soundtrack.soundtrack}
        onSoundtrackChange={onSoundtrackChange}
        onActiveFrameChange={() => undefined}
      />,
    );
    expect(screen.getByTestId("frame-soundtrack-bar").textContent).toContain("발소리");
    fireEvent.click(screen.getByRole("button", { name: "소리 끄기" }));
    expect(onSoundtrackChange).toHaveBeenCalledWith({ ...soundtrack.soundtrack, muted: true });
    fireEvent.click(screen.getByRole("button", { name: "소리 빼기" }));
    expect(onSoundtrackChange).toHaveBeenCalledWith(null);
  });

  it("예약된 5-Lens 모션 시드가 있고 사운드트랙이 붙어 있으면 박자 홀드 제안과 실시간 ontimeupdate 볼륨 덕킹을 수행한다", async () => {
    expect(soundtrack.ok).toBe(true);
    if (!soundtrack.ok) return;

    const bundle = ingestFreshIdeasSources([
      {
        id: "cel-src",
        title: "셀 애니메이션 박자 테스트",
        kind: "article",
        content: "1.35px 선굵기와 3컷 호흡으로 짧은 1초 사운드트랙에 맞춰 셀 홀드 시간을 배분한다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const packet = buildThreeCutStoryboardSeedPacket({
      lens: lenses[0]!,
      sourceTitle: "셀 애니메이션 박자 테스트",
      cutCountOption: 3,
    });
    stagePendingMotionTimelineSeed(packet, undefined, {
      autoPanelSlantGutter: true,
      autoGutterTransition: true,
      gutterTransitionByCut: { 1: "flash-white", 3: "fade-black" },
    });

    const fakeAudio = {
      src: "",
      loop: false,
      muted: false,
      volume: 1,
      currentTime: 0,
      ontimeupdate: null as (() => void) | null,
      play: vi.fn(async () => undefined),
      pause: vi.fn(),
    } as unknown as HTMLAudioElement;

    const onApplyFrameDurations = vi.fn();
    const onActiveFrameChange = vi.fn();
    render(
      <StudioFrameSoundtrackBar
        frames={[
          createAnimFrame("data:a", "f-1"),
          createAnimFrame("data:b", "f-2"),
          createAnimFrame("data:c", "f-3"),
        ]}
        fps={12}
        loop
        soundtrack={soundtrack.soundtrack}
        onSoundtrackChange={() => undefined}
        onActiveFrameChange={onActiveFrameChange}
        onApplyFrameDurations={onApplyFrameDurations}
        audioFactory={() => fakeAudio}
      />,
    );

    const chip = screen.getByTestId("frame-soundtrack-5lens-beat-chip");
    expect(chip.textContent).toContain("5-Lens 오디오 박자 홀드");
    expect(screen.getByTestId("frame-soundtrack-transition-cues").textContent).toContain(
      "백색 플래시(-3dB·impact)",
    );

    fireEvent.click(screen.getByTestId("frame-soundtrack-apply-beat-btn"));
    expect(onApplyFrameDurations).toHaveBeenCalledTimes(1);
    const durations = onApplyFrameDurations.mock.calls[0]![0] as readonly number[];
    expect(durations).toHaveLength(3);
    expect(durations.reduce((a, b) => a + b, 0)).toBe(1000);

    fireEvent.click(screen.getByTestId("frame-soundtrack-play-btn"));
    await act(async () => {
      await Promise.resolve();
      fakeAudio.currentTime = 0.12;
      fakeAudio.ontimeupdate?.(new Event("timeupdate"));
    });

    expect(fakeAudio.volume).toBeLessThan(0.8);
    expect(screen.getByTestId("frame-soundtrack-live-duck-badge").textContent).toContain(
      "실시간 덕킹 -3dB",
    );
  });
});
