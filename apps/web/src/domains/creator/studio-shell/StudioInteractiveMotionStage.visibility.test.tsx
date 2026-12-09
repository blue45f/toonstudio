// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioInteractiveMotionStage } from "./StudioInteractiveMotionStage";

const playback = vi.hoisted(() => {
  const play = vi.fn();
  const pause = vi.fn();
  const seek = vi.fn();
  let onPlay: (() => void) | undefined;
  return {
    play, pause, seek, mount: vi.fn(),
    emitPlay: () => onPlay?.(),
    attachPlay: (listener: () => void) => {
      onPlay = listener;
      return () => { if (onPlay === listener) onPlay = undefined; };
    },
    createPlayer: (setFrame: (frame: number) => void) => {
      let playing = false;
      const listeners = new Map<string, Set<() => void>>();
      return {
        startAutomatically: () => { playing = true; play(); },
        emitPlay: () => {
          playing = true;
          listeners.get("play")?.forEach((listener) => listener());
        },
        play: () => {
          playing = true; play();
          listeners.get("play")?.forEach((listener) => listener());
        },
        pause: () => {
          playing = false; pause();
          listeners.get("pause")?.forEach((listener) => listener());
        },
        isPlaying: () => playing,
        seekTo: (frame: number) => { setFrame(frame); seek(frame); },
        addEventListener: (type: string, listener: () => void) => {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)?.add(listener);
        },
        removeEventListener: (type: string, listener: () => void) => { listeners.get(type)?.delete(listener); },
      };
    },
  };
});
vi.mock("@remotion/player", async () => {
  const { forwardRef, useEffect, useImperativeHandle, useRef, useState } = await import("react");
  type PlayerHandle = {
    play: () => void;
    pause: () => void;
    isPlaying: () => boolean;
    seekTo: (frame: number) => void;
    addEventListener: (type: string, listener: () => void) => void;
    removeEventListener: (type: string, listener: () => void) => void;
  };
  return {
    Player: forwardRef<PlayerHandle, { readonly autoPlay?: boolean; readonly initialFrame: number }>(function Player({ autoPlay, initialFrame }, ref) {
      const [frame, setFrame] = useState(initialFrame);
      const [player] = useState(() => playback.createPlayer(setFrame));
      // 실제 Player는 autoPlay를 mount 시 내부 shouldAutoplay 상태로 한 번만 받는다.
      const autoplayOnMount = useRef(Boolean(autoPlay));
      useEffect(() => {
        playback.mount();
        const detachPlay = playback.attachPlay(player.emitPlay);
        if (autoplayOnMount.current) player.startAutomatically();
        return detachPlay;
      }, [player]);
      useImperativeHandle(ref, () => player, [player]);
      return <output data-testid="motion-player-frame">{frame}</output>;
    }),
  };
});

const originalMatchMedia = window.matchMedia;
type MotionPreferenceEvent = { readonly matches: boolean; readonly media: string };
const preferenceListeners = new Set<(event: MotionPreferenceEvent) => void>();
let reducedMotion = false;
function changeMotionPreference(value: boolean) {
  act(() => {
    reducedMotion = value;
    preferenceListeners.forEach((listener) => listener({ matches: value, media: "(prefers-reduced-motion: reduce)" }));
  });
}
beforeEach(() => {
  reducedMotion = false;
  preferenceListeners.clear();
  playback.play.mockClear();
  playback.pause.mockClear();
  playback.seek.mockClear();
  playback.mount.mockClear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((media: string) => ({
      get matches() { return media.includes("prefers-reduced-motion") && reducedMotion; },
      media, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: (type: string, listener: (event: MotionPreferenceEvent) => void) => {
        if (type === "change" && media.includes("prefers-reduced-motion")) preferenceListeners.add(listener);
      },
      removeEventListener: (type: string, listener: (event: MotionPreferenceEvent) => void) => {
        if (type === "change") preferenceListeners.delete(listener);
      },
      dispatchEvent: vi.fn(),
    })),
  });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: originalMatchMedia });
});

describe("StudioInteractiveMotionStage 숨김 재생 제어", () => {
  it("기본 재생 동작을 유지하고 접을 때만 멈추며 다시 열어도 선택과 프레임을 초기화하지 않는다", () => {
    const view = render(<StudioInteractiveMotionStage locale="ko" />);
    const tabs = screen.getAllByRole("tab");
    const selectedTab = tabs[1];
    if (!selectedTab) throw new Error("두 번째 모션 단계가 없습니다.");
    fireEvent.click(selectedTab);
    fireEvent.click(screen.getByRole("button", { name: "Remotion 모션 릴 재생" }));
    const frame = screen.getByTestId("motion-player-frame");
    const selectedFrame = frame.textContent;
    expect(playback.play).toHaveBeenCalledTimes(1);
    expect(playback.mount).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("studio-interactive-motion-stage").getAttribute("data-active-stage")).toBe("stage3d");

    view.rerender(<StudioInteractiveMotionStage locale="ko" active={false} />);
    expect(playback.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("motion-player-frame")).toBe(frame);
    expect(frame.textContent).toBe(selectedFrame);
    expect(screen.getByRole("button", { name: "Remotion 모션 릴 재생" }).getAttribute("aria-pressed")).toBe("false");

    view.rerender(<StudioInteractiveMotionStage locale="ko" active />);
    expect(playback.play).toHaveBeenCalledTimes(1);
    expect(playback.mount).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("motion-player-frame")).toBe(frame);
    expect(frame.textContent).toBe(selectedFrame);
    expect(selectedTab.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Remotion 모션 릴 재생" }));
    expect(playback.play).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "모션 릴 일시정지" }));
    view.rerender(<StudioInteractiveMotionStage locale="ko" active={false} />);
    view.rerender(<StudioInteractiveMotionStage locale="ko" active />);
    expect(playback.play).toHaveBeenCalledTimes(2);
    expect(frame.textContent).toBe(selectedFrame);
  });

  it("비활성 상태에서 처음 마운트된 예시는 플레이어를 만들거나 재생을 시작하지 않는다", () => {
    const view = render(<StudioInteractiveMotionStage locale="ko" active={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Remotion 모션 릴 재생" }));
    expect(screen.queryByTestId("motion-player-frame")).toBeNull();
    expect(playback.play).not.toHaveBeenCalled();
    expect(playback.mount).not.toHaveBeenCalled();
    view.rerender(<StudioInteractiveMotionStage locale="ko" active />);
    fireEvent.click(screen.getByRole("button", { name: "Remotion 모션 릴 재생" }));
    expect(screen.getByTestId("motion-player-frame")).toBeTruthy();
    expect(playback.play).toHaveBeenCalledTimes(1);
  });
  it("도구가 닫힌 채 reduced-motion을 켰다 꺼도 새 Player가 재생하지 않고 새 ref에 재생 가드를 연결한다", () => {
    const view = render(<StudioInteractiveMotionStage locale="ko" />);
    fireEvent.click(screen.getByRole("button", { name: "Remotion 모션 릴 재생" }));
    expect(playback.play).toHaveBeenCalledTimes(1);
    view.rerender(<StudioInteractiveMotionStage locale="ko" active={false} />);
    changeMotionPreference(true);
    expect(screen.queryByTestId("motion-player-frame")).toBeNull();
    changeMotionPreference(false);
    expect(screen.getByTestId("motion-player-frame")).toBeTruthy();
    expect(playback.mount).toHaveBeenCalledTimes(2);
    expect(playback.play).toHaveBeenCalledTimes(1);
    const pauses = playback.pause.mock.calls.length;
    act(() => playback.emitPlay());
    expect(playback.pause).toHaveBeenCalledTimes(pauses + 1);
    view.rerender(<StudioInteractiveMotionStage locale="ko" active />);
    expect(playback.play).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Remotion 모션 릴 재생" }).getAttribute("aria-pressed")).toBe("false");
  });

});
