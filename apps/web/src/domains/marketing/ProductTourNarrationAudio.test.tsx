// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProductTourNarrationAudio } from "./ProductTourNarrationAudio";

const frameState = vi.hoisted(() => ({ frame: 0 }));

vi.mock("remotion", () => ({
  useCurrentFrame: () => frameState.frame,
  useVideoConfig: () => ({ fps: 30 }),
}));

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

  it("프레임이 전진하면 지도로 맞춘 시각에서 재생한다", () => {
    frameState.frame = 30;
    const { container, rerender } = renderNarration();
    const audio = container.querySelector<HTMLAudioElement>("audio")!;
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
    // 31프레임(1.033초)은 1번 큐 구간이다. 미디어 시각은 0.8 + 0.033초이다.
    expect(audio.currentTime).toBeCloseTo(0.833, 2);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it("사용자 탐색에서는 지도로 바로 이동한다", () => {
    frameState.frame = 30;
    const { container, rerender } = renderNarration();
    const audio = container.querySelector<HTMLAudioElement>("audio")!;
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
    frameState.frame = 234;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    // 234프레임(7.8초)은 2번 큐 구간이다. 미디어 시각은 12.2 + 0.032초이다.
    expect(audio.currentTime).toBeCloseTo(12.232, 2);
  });

  it("무음 구간에서는 탐색하지 않고 다음 큐 시작에서 맞춘다", () => {
    frameState.frame = 180;
    const { container, rerender } = renderNarration();
    const audio = container.querySelector<HTMLAudioElement>("audio")!;
    audio.currentTime = 5;
    frameState.frame = 181;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    // 181프레임(6.033초)은 1번 큐와 2번 큐 사이 무음 구간이다. 탐색하지 않는다.
    expect(audio.currentTime).toBe(5);
    frameState.frame = 234;
    rerender(
      <ProductTourNarrationAudio
        src="blob:toonstudio-product-tour-narration"
        enabled
        volume={1}
        onError={() => {}}
      />,
    );
    runRaf();
    expect(audio.currentTime).toBeCloseTo(12.232, 2);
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
