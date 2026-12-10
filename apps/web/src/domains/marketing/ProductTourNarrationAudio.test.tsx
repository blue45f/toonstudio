// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProductTourNarrationAudio } from "./ProductTourNarrationAudio";
import { PRODUCT_TOUR_RUNTIME_AUDIO } from "./product-tour-audio.generated";
import { PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS } from "./product-tour-narration-timeline";

const frameState = vi.hoisted(() => ({ frame: 0, fps: 30 }));

vi.mock("remotion", () => ({
  useCurrentFrame: () => frameState.frame,
  useVideoConfig: () => ({ fps: frameState.fps }),
}));

const cues = PRODUCT_TOUR_RUNTIME_AUDIO.cues;

function cueTimingAt(index: number) {
  const cue = cues[index];
  const mediaStart = PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS[index];
  if (cue === undefined || mediaStart === undefined) {
    throw new Error(`Missing canonical narration cue or media anchor at index ${index}`);
  }
  return { cue, mediaStart };
}

function firstFrameInsideCue(index: number) {
  return Math.floor(cueTimingAt(index).cue.start * frameState.fps) + 1;
}

function expectedTimeInsideCue(index: number, frame: number) {
  // 큐 내부는 녹음의 자연 속도다. 실제 시간 지도 함수를 기대값 계산에 재사용하지 않는다.
  const { cue, mediaStart } = cueTimingAt(index);
  return mediaStart + frame / frameState.fps - cue.start;
}

const rafCallbacks: FrameRequestCallback[] = [];
let nowValue = 1000;
let pausedValue = true;

function runRaf() {
  const callbacks = rafCallbacks.splice(0, rafCallbacks.length);
  for (const callback of callbacks) callback(nowValue);
}

function renderNarration(props: { enabled?: boolean; volume?: number; onError?: (error: Error) => void } = {}) {
  const onError = props.onError ?? vi.fn();
  const result = render(
    <ProductTourNarrationAudio
      src="blob:toonstudio-product-tour-narration"
      enabled={props.enabled ?? true}
      volume={props.volume ?? 1}
      onError={onError}
    />,
  );
  return { ...result, onError };
}

beforeEach(() => {
  frameState.frame = 0;
  nowValue = 1000;
  pausedValue = true;
  rafCallbacks.length = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    rafCallbacks.push(callback);
    return rafCallbacks.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  vi.spyOn(performance, "now").mockImplementation(() => nowValue);
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(4);
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => pausedValue);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => {
    pausedValue = false;
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {
    pausedValue = true;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ProductTourNarrationAudio", () => {
  it("src가 없으면 오디오 요소를 만들지 않는다", () => {
    const { container } = render(
      <ProductTourNarrationAudio src={null} enabled volume={1} onError={() => {}} />,
    );
    expect(container.querySelector("audio")).toBeNull();
  });

  it.each([0, cues.length - 1])("%s번 큐에서 프레임이 전진하면 자연 속도 시각으로 맞춰 재생한다", (cueIndex) => {
    const { cue } = cueTimingAt(cueIndex);
    const frame = firstFrameInsideCue(cueIndex);
    frameState.frame = frame - 1;
    const { container, rerender } = renderNarration();
    const audio = container.querySelector<HTMLAudioElement>("audio")!;
    frameState.frame = frame;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    expect(frame / frameState.fps).toBeGreaterThan(cue.start);
    expect(frame / frameState.fps).toBeLessThan(cue.start + cue.duration);
    expect(audio.currentTime).toBeCloseTo(expectedTimeInsideCue(cueIndex, frame), 6);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it("사용자 탐색에서는 지도로 바로 이동한다", () => {
    const firstFrame = firstFrameInsideCue(0);
    const nextFrame = firstFrameInsideCue(1);
    expect(nextFrame - firstFrame).toBeGreaterThan(frameState.fps / 2);
    frameState.frame = firstFrame - 1;
    const { container, rerender } = renderNarration();
    const audio = container.querySelector<HTMLAudioElement>("audio")!;
    frameState.frame = firstFrame;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    frameState.frame = nextFrame;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    expect(audio.currentTime).toBeCloseTo(expectedTimeInsideCue(1, nextFrame), 6);
  });

  it("무음 구간에서는 탐색하지 않고 다음 큐 시작에서 맞춘다", () => {
    const { cue: firstCue, mediaStart: firstMediaStart } = cueTimingAt(0);
    const { cue: nextCue } = cueTimingAt(1);
    const firstCueEnd = firstCue.start + firstCue.duration;
    const nextFrame = Math.ceil(nextCue.start * frameState.fps);
    const gapFrame = Math.ceil(firstCueEnd * frameState.fps);
    expect(gapFrame + 1).toBeLessThan(nextFrame);
    frameState.frame = gapFrame;
    const { container, rerender } = renderNarration();
    const audio = container.querySelector<HTMLAudioElement>("audio")!;
    const heldTime = firstMediaStart + firstCue.duration / 2;
    audio.currentTime = heldTime;
    // 매번 한 프레임만 전진한다. 크게 점프해 사용자 탐색 분기가 이 검사를 대신
    // 통과시키지 못하게 하고, 무음 전체에서 불필요한 재탐색이 없는지 확인한다.
    for (let frame = gapFrame + 1; frame < nextFrame; frame += 1) {
      frameState.frame = frame;
      rerender(
        <ProductTourNarrationAudio
          src="blob:toonstudio-product-tour-narration"
          enabled
          volume={1}
          onError={() => {}}
        />,
      );
      runRaf();
      expect(audio.currentTime).toBe(heldTime);
    }
    frameState.frame = nextFrame;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    expect(audio.currentTime).toBeCloseTo(expectedTimeInsideCue(1, nextFrame), 6);
  });

  it("프레임이 멈추면 오디오를 멈춘다", () => {
    frameState.frame = 30;
    const { rerender } = renderNarration();
    frameState.frame = 31;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();
    nowValue += 300;
    runRaf();
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it("내레이션을 끄면 음소거하고 재생을 시작하지 않는다", () => {
    const { container, rerender } = renderNarration({ enabled: false });
    const audio = container.querySelector<HTMLAudioElement>("audio")!;
    expect(audio.muted).toBe(true);
    frameState.frame = 31;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled={false}
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it("요소 오류를 onError로 전달한다", () => {
    const onError = vi.fn();
    const { container } = renderNarration({ onError });
    const audio = container.querySelector<HTMLAudioElement>("audio")!;
    fireEvent.error(audio);
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });
});
