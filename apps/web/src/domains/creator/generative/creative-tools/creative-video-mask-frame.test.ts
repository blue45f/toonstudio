// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { seekCreativeVideoMaskFrame } from "./creative-video-mask-frame";

function videoFixture() {
  const video = document.createElement("video");
  let onPresentation: (() => void) | undefined;
  const request = vi.fn((callback: () => void) => {
    onPresentation = callback;
    return 1;
  });
  const cancel = vi.fn(() => { onPresentation = undefined; });
  Object.defineProperties(video, {
    duration: { value: 3 },
    readyState: { value: HTMLMediaElement.HAVE_CURRENT_DATA },
    requestVideoFrameCallback: { value: request },
    cancelVideoFrameCallback: { value: cancel },
  });
  return { video, request, cancel, present: () => onPresentation?.() };
}

afterEach(() => vi.useRealTimers());

describe("영상 마스크 캔버스의 탐색 프레임", () => {
  it("seeked만으로 픽셀을 읽지 않고 새 프레임이 제출될 때까지 기다린다", async () => {
    const { video, cancel, present } = videoFixture();
    let pixels = "이전 위치";
    const sample = vi.fn(() => pixels);
    const read = seekCreativeVideoMaskFrame(video, 1.125, new AbortController().signal).then(sample);
    expect(video.currentTime).toBe(1.125);
    video.dispatchEvent(new Event("seeked"));
    await Promise.resolve();
    await Promise.resolve();
    expect(sample).not.toHaveBeenCalled();
    pixels = "요청한 위치";
    present();
    await expect(read).resolves.toBe("요청한 위치");
    expect(cancel).toHaveBeenCalledWith(1);
  });

  it("seeked 전에 제출된 프레임은 다시 기다리지 않는다", async () => {
    const { video, cancel, present } = videoFixture();
    const seek = seekCreativeVideoMaskFrame(video, 1, new AbortController().signal);
    present();
    video.dispatchEvent(new Event("seeked"));
    await seek;
    expect(cancel).toHaveBeenCalledWith(1);
  });

  it("이미 준비된 같은 시각이나 프레임 알림이 오지 않는 탐색은 끝난다", async () => {
    vi.useFakeTimers();
    const { video, request, cancel } = videoFixture();
    const signal = new AbortController().signal;
    await seekCreativeVideoMaskFrame(video, 0, signal);
    expect(request).not.toHaveBeenCalled();

    const seek = seekCreativeVideoMaskFrame(video, 1, signal);
    video.dispatchEvent(new Event("seeked"));
    await vi.runAllTimersAsync();
    await seek;
    expect(cancel).toHaveBeenCalledWith(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("프레임 제출을 기다리다 취소하면 캔버스를 읽지 않고 콜백과 타이머를 정리한다", async () => {
    vi.useFakeTimers();
    const { video, cancel } = videoFixture();
    const controller = new AbortController();
    const sample = vi.fn();
    const result = expect(seekCreativeVideoMaskFrame(video, 1, controller.signal).then(sample)).rejects.toMatchObject({ name: "AbortError" });
    video.dispatchEvent(new Event("seeked"));
    await Promise.resolve();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(1);
    controller.abort();
    await result;
    expect(sample).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledWith(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
