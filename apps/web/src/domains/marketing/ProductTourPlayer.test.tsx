// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProductTourPlayer } from "./ProductTourPlayer";
import { PRODUCT_TOUR, productTourChapterById } from "./product-tour-content";

const playerHarness = vi.hoisted(() => {
  type Listener = (event: { readonly detail: unknown }) => void;
  const listeners = new Map<string, Set<Listener>>();
  const harness = {
    lastProps: null as Record<string, unknown> | null,
    currentFrame: 0,
    volume: 1,
    muted: false,
    playing: false,
    play: vi.fn(() => { harness.playing = true; }),
    pause: vi.fn(() => { harness.playing = false; }),
    seekTo: vi.fn((frame: number) => { harness.currentFrame = frame; }),
    getCurrentFrame: vi.fn(() => harness.currentFrame),
    setVolume: vi.fn((volume: number) => { harness.volume = volume; }),
    getVolume: vi.fn(() => harness.volume),
    isMuted: vi.fn(() => harness.muted),
    isPlaying: vi.fn(() => harness.playing),
    mute: vi.fn(() => { harness.muted = true; }),
    unmute: vi.fn(() => { harness.muted = false; }),
    getContainerNode: vi.fn(() => null),
    getScale: vi.fn(() => 1),
    requestFullscreen: vi.fn(),
    exitFullscreen: vi.fn(),
    isFullscreen: vi.fn(() => false),
    toggle: vi.fn(),
    pauseAndReturnToPlayStart: vi.fn(),
    addEventListener: vi.fn((name: string, listener: Listener) => {
      const bucket = listeners.get(name) ?? new Set<Listener>();
      bucket.add(listener);
      listeners.set(name, bucket);
    }),
    removeEventListener: vi.fn((name: string, listener: Listener) => {
      listeners.get(name)?.delete(listener);
    }),
    emit(name: string, detail: unknown) {
      for (const listener of listeners.get(name) ?? []) listener({ detail });
    },
    reset() {
      listeners.clear();
      harness.lastProps = null;
      harness.currentFrame = 0;
      harness.volume = 1;
      harness.muted = false;
      harness.playing = false;
      for (const value of Object.values(harness)) {
        if (typeof value === "function" && "mockReset" in value) {
          (value as ReturnType<typeof vi.fn>).mockReset();
        }
      }
      harness.play.mockImplementation(() => { harness.playing = true; });
      harness.pause.mockImplementation(() => { harness.playing = false; });
      harness.seekTo.mockImplementation((frame: number) => { harness.currentFrame = frame; });
      harness.getCurrentFrame.mockImplementation(() => harness.currentFrame);
      harness.setVolume.mockImplementation((volume: number) => { harness.volume = volume; });
      harness.getVolume.mockImplementation(() => harness.volume);
      harness.isMuted.mockImplementation(() => harness.muted);
      harness.isPlaying.mockImplementation(() => harness.playing);
      harness.unmute.mockImplementation(() => { harness.muted = false; });
    },
  };
  return harness;
});

vi.mock("./use-seekable-media-asset", () => ({
  useSeekableMediaAsset: (source: string | null) => ({ source, url: source, error: null, loading: false }),
}));

vi.mock("@remotion/player", async () => {
  const React = await import("react");
  const Player = React.forwardRef<unknown, Record<string, unknown>>((props, ref) => {
    React.useEffect(() => {
      playerHarness.lastProps = props;
    }, [props]);
    React.useImperativeHandle(ref, () => playerHarness);
    return React.createElement("div", {
      "data-testid": "remotion-player",
      "data-controls": String(props.controls),
    });
  });
  Player.displayName = "MockRemotionPlayer";
  return { Player };
});

const { suspendBgmForContext, resumeBgmForContext } = vi.hoisted(() => ({
  suspendBgmForContext: vi.fn(),
  resumeBgmForContext: vi.fn(),
}));

vi.mock("@toonstudio/core/fx", () => ({
  suspendBgmForContext,
  resumeBgmForContext,
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/product-tour");
  playerHarness.reset();
  suspendBgmForContext.mockReset();
  resumeBgmForContext.mockReset();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderPlayer(locale: "ko" | "en" = "ko") {
  return render(
    <MemoryRouter initialEntries={["/product-tour"]}>
      <ProductTourPlayer locale={locale} />
    </MemoryRouter>,
  );
}

function inputProps() {
  return playerHarness.lastProps?.inputProps as {
    readonly narrationEnabled: boolean;
    readonly bgmEnabled: boolean;
    readonly captionsEnabled: boolean;
    readonly onAudioIssue?: (issue: {
      channel: "narration" | "bgm";
      message: string;
    }) => void;
  };
}

describe("ProductTourPlayer Remotion runtime", () => {
  it("mounts Remotion lazily and starts audibly inside the direct user gesture", () => {
    const { container, getByTestId, queryByTestId } = renderPlayer("ko");
    expect(queryByTestId("remotion-player")).toBeNull();
    expect(container.querySelector("video")).toBeNull();

    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);

    expect(getByTestId("remotion-player")).not.toBeNull();
    expect(playerHarness.lastProps).toMatchObject({
      initiallyMuted: false,
      initialVolume: 1,
      numberOfSharedAudioTags: 2,
      sampleRate: 48_000,
    });
    expect(playerHarness.seekTo).toHaveBeenCalledWith(0);
    expect(playerHarness.setVolume).toHaveBeenCalledWith(1);
    expect(playerHarness.unmute).toHaveBeenCalledOnce();
    expect(playerHarness.play).toHaveBeenCalledOnce();
    expect(getByTestId("remotion-player").getAttribute("data-controls")).toBe("true");
  });

  it("keeps narration, BGM and captions independently controllable", async () => {
    const { container, getByRole } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    expect(inputProps()).toMatchObject({
      narrationEnabled: true,
      bgmEnabled: true,
      captionsEnabled: true,
    });

    fireEvent.click(getByRole("button", { name: "내레이션" }));
    await waitFor(() => expect(inputProps().narrationEnabled).toBe(false));

    fireEvent.click(getByRole("button", { name: "BGM" }));
    await waitFor(() => expect(inputProps().bgmEnabled).toBe(false));

    fireEvent.click(getByRole("button", { name: "자막" }));
    await waitFor(() => expect(inputProps().captionsEnabled).toBe(false));
  });

  it("suspends site BGM during Remotion playback and restores it when paused", () => {
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);

    act(() => playerHarness.emit("play", undefined));
    expect(suspendBgmForContext).toHaveBeenCalledWith("product-tour-video");

    act(() => playerHarness.emit("pause", undefined));
    expect(resumeBgmForContext).toHaveBeenCalledWith("product-tour-video");
  });

  it("seeks chapters in frames and keeps playback inside the click gesture", () => {
    const threeD = productTourChapterById("three-d");
    const { getByRole } = renderPlayer("ko");

    fireEvent.click(getByRole("button", { name: (name) => name.startsWith(threeD.ko) }));
    expect(playerHarness.seekTo).toHaveBeenCalledWith(threeD.start * PRODUCT_TOUR.fps);
    expect(playerHarness.play).toHaveBeenCalledOnce();
  });

  it("offers an explicit sound recovery action when the browser mutes playback", () => {
    const { container, getByRole } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);

    act(() => playerHarness.emit("mutechange", { isMuted: true }));
    const recovery = getByRole("button", { name: /소리가 꺼져 있습니다/u });
    fireEvent.click(recovery);

    expect(playerHarness.setVolume).toHaveBeenLastCalledWith(1);
    expect(playerHarness.unmute).toHaveBeenCalledTimes(2);
  });

  it("falls back to the resilient MP4 player at the current position after a fatal error", async () => {
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    playerHarness.currentFrame = 119 * 30;

    act(() => playerHarness.emit("error", { error: new Error("runtime audio failed") }));

    await waitFor(() => {
      expect(container.querySelector('[data-testid="remotion-player"]')).toBeNull();
      expect(container.querySelector(".product-tour-player__fallback-notice")).not.toBeNull();
      expect(container.querySelector("video")).not.toBeNull();
    });
    expect(container.textContent).toContain("호환 MP4");
  });

  it("falls back to MP4 when the composition render itself fails", async () => {
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    playerHarness.currentFrame = 100 * 30;

    const errorFallback = playerHarness.lastProps?.errorFallback as
      | ((info: { readonly error: Error }) => ReactNode)
      | undefined;
    expect(typeof errorFallback).toBe("function");
    // Player 내부 에러 경계가 렌더 오류를 이 fallback으로 교체한다. 앱은 기본 ⚠️ 화면을
    // 남기지 않고 그 보고를 받아 호환 MP4로 전환해야 한다.
    render(errorFallback!({
      error: new Error("useCurrentFrame can only be called inside a component that was passed to <Player>"),
    }));

    await waitFor(() => {
      expect(container.querySelector('[data-testid="remotion-player"]')).toBeNull();
      expect(container.querySelector("video")).not.toBeNull();
    });
  });

  it("falls back to MP4 when a runtime audio element fails", async () => {
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    playerHarness.currentFrame = 100 * 30;

    act(() => inputProps().onAudioIssue?.({
      channel: "narration",
      message: "html5 audio failed",
    }));

    await waitFor(() => expect(container.querySelector("video")).not.toBeNull());
  });

  it("최초 딥링크와 연속 탐색은 초기 프레임·마지막 요청을 유지한다", () => {
    const threeD = productTourChapterById("three-d");
    const drawing = productTourChapterById("draw");
    const initialFrame = threeD.start * PRODUCT_TOUR.fps;
    window.history.replaceState(null, "", `/product-tour?t=${threeD.start}`);
    const { container, getByRole } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    expect(playerHarness.lastProps?.initialFrame).toBe(initialFrame);
    expect(playerHarness.seekTo).toHaveBeenLastCalledWith(initialFrame);
    const drawingButton = getByRole("button", { name: (name) => name.startsWith(drawing.ko) });
    fireEvent.click(drawingButton);
    expect(playerHarness.seekTo).toHaveBeenLastCalledWith(drawing.start * PRODUCT_TOUR.fps);
    // 이전 3D 챕터의 늦은 재생 이벤트가 마지막 드로잉 탐색을 되돌리지 않아야 한다.
    act(() => playerHarness.emit("timeupdate", { frame: initialFrame + PRODUCT_TOUR.fps }));
    expect(drawingButton.getAttribute("aria-current")).toBe("step");
    expect(playerHarness.pause.mock.invocationCallOrder[0]).toBeLessThan(playerHarness.seekTo.mock.invocationCallOrder[0]);
    expect(playerHarness.seekTo.mock.invocationCallOrder[1]).toBeLessThan(playerHarness.play.mock.invocationCallOrder[1]);
  });

  it("현재 챕터 패널이 영상 속 기능과 관련 기능으로 바로 연결한다", () => {
    const threeD = productTourChapterById("three-d");
    const virtualStudio = productTourChapterById("space");
    const { container, getByRole } = renderPlayer("ko");
    fireEvent.click(getByRole("button", { name: (name) => name.startsWith(threeD.ko) }));
    act(() => playerHarness.emit("timeupdate", {
      frame: threeD.start * PRODUCT_TOUR.fps + Math.floor(PRODUCT_TOUR.fps / 2),
    }));

    const panel = container.querySelector(".product-tour-player__now")!;
    expect(panel.textContent).toContain("캐릭터·포즈·3D 장면");
    expect(panel.querySelector("a.mk-button")?.getAttribute("href")).toBe("/studio/bg3d");
    expect(Array.from(panel.querySelectorAll(".product-tour-player__related a")).map((link) => link.getAttribute("href")))
      .toEqual(["/studio/assets/characters/new", "/studio/poser"]);

    fireEvent.click(getByRole("button", { name: /다음 장면/u }));
    expect(playerHarness.seekTo).toHaveBeenLastCalledWith(virtualStudio.start * PRODUCT_TOUR.fps);
  });

  it("키보드로 챕터 이동·자막·전체화면을 조작하되 음량 슬라이더 입력은 가로채지 않는다", async () => {
    const planning = productTourChapterById("plan");
    const { container, getByRole } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    // 단축키는 재생기 안의 조작 요소(예: 챕터 버튼)에 초점이 있을 때 올라온 키 입력으로 동작한다.
    const chapterButton = container.querySelector<HTMLElement>("#product-tour-video .mk-key-scope button")!;

    fireEvent.keyDown(chapterButton, { key: "ArrowRight" });
    expect(playerHarness.seekTo).toHaveBeenLastCalledWith(planning.start * PRODUCT_TOUR.fps);
    fireEvent.keyDown(chapterButton, { key: "ArrowLeft" });
    expect(playerHarness.seekTo).toHaveBeenLastCalledWith(0);

    fireEvent.keyDown(chapterButton, { key: "c" });
    await waitFor(() => expect(inputProps().captionsEnabled).toBe(false));
    expect(getByRole("button", { name: "자막" }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.keyDown(chapterButton, { key: "f" });
    expect(playerHarness.requestFullscreen).toHaveBeenCalledOnce();

    const seekCalls = playerHarness.seekTo.mock.calls.length;
    fireEvent.keyDown(container.querySelector<HTMLInputElement>('input[type="range"]')!, { key: "ArrowRight" });
    expect(playerHarness.seekTo.mock.calls.length).toBe(seekCalls);
  });

  it("페이지 제어기로 사용자 클릭 안에서 원하는 장면을 재생한다", () => {
    const controller = { current: null as { playFrom: (seconds: number) => void } | null };
    render(
      <MemoryRouter initialEntries={["/product-tour"]}>
        <ProductTourPlayer locale="ko" controllerRef={controller} />
      </MemoryRouter>,
    );
    act(() => controller.current?.playFrom(178));
    expect(playerHarness.seekTo).toHaveBeenLastCalledWith(178 * 30);
    expect(playerHarness.play).toHaveBeenCalledOnce();
  });

  it("Space로 재생·정지를 토글하되 시작 전·버튼 위·화면 밖에서는 가로채지 않는다", () => {
    const { container } = renderPlayer("ko");
    const screen = container.querySelector<HTMLElement>(".product-tour-player__screen")!;
    const rectSpy = vi.spyOn(screen, "getBoundingClientRect")
      .mockReturnValue({ x: 0, y: 0, top: 0, left: 0, bottom: 400, right: 800, width: 800, height: 400, toJSON: () => ({}) } as DOMRect);

    // 시작 전에는 Space를 페이지 기본 동작에 맡긴다.
    fireEvent.keyDown(document.body, { key: " " });
    expect(playerHarness.toggle).not.toHaveBeenCalled();
    expect(playerHarness.play).not.toHaveBeenCalled();

    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    expect(playerHarness.play).toHaveBeenCalledOnce();

    // 재생이 시작된 뒤 본문 위 Space는 재생기 자체 토글로 이어진다.
    fireEvent.keyDown(document.body, { key: " " });
    expect(playerHarness.toggle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: " " });
    expect(playerHarness.toggle).toHaveBeenCalledTimes(2);

    // 버튼에 초점이 있으면 Space 기본 동작(버튼 활성화)에 맡긴다.
    fireEvent.keyDown(container.querySelector<HTMLElement>(".product-tour-player__chapter > button")!, { key: " " });
    expect(playerHarness.toggle).toHaveBeenCalledTimes(2);

    // 영상 화면이 뷰포트를 벗어나면 Space를 스크롤에 양보한다.
    rectSpy.mockReturnValue({ x: 0, y: 900, top: 900, left: 0, bottom: 1300, right: 800, width: 800, height: 400, toJSON: () => ({}) } as DOMRect);
    fireEvent.keyDown(document.body, { key: " " });
    expect(playerHarness.toggle).toHaveBeenCalledTimes(2);
  });

  it("재생 전이라도 재생기 영역을 눌러 둔 뒤의 Space는 현재 위치에서 시작한다", () => {
    const { container } = renderPlayer("ko");
    const screen = container.querySelector<HTMLElement>(".product-tour-player__screen")!;
    vi.spyOn(screen, "getBoundingClientRect")
      .mockReturnValue({ x: 0, y: 0, top: 0, left: 0, bottom: 400, right: 800, width: 800, height: 400, toJSON: () => ({}) } as DOMRect);

    fireEvent.pointerDown(container.querySelector<HTMLElement>("#product-tour-video")!);
    fireEvent.keyDown(document.body, { key: " " });

    expect(playerHarness.seekTo).toHaveBeenCalledWith(0);
    expect(playerHarness.play).toHaveBeenCalledOnce();
  });

  it("일시정지 상태에서 호환 모드로 바꾸면 임의로 재생하지 않는다", async () => {
    const { container, getByRole } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    playerHarness.playing = false;
    act(() => playerHarness.emit("pause", undefined));
    fireEvent.click(getByRole("button", { name: "호환 재생" }));
    await waitFor(() => expect(container.querySelector('[data-player-engine="mp4"]')).not.toBeNull());
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector(".product-tour-player__poster")).not.toBeNull();
  });

});
