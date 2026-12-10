// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProductTourMp4Player } from "./ProductTourMp4Player";
import { PRODUCT_TOUR } from "./product-tour-content";

const { suspendBgmForContext, resumeBgmForContext } = vi.hoisted(() => ({
  suspendBgmForContext: vi.fn(),
  resumeBgmForContext: vi.fn(),
}));

vi.mock("./use-seekable-media-asset", () => ({
  useSeekableMediaAsset: (source: string | null) => ({ source, url: source, error: null, loading: false }),
}));

vi.mock("@toonstudio/core/fx", () => ({
  suspendBgmForContext,
  resumeBgmForContext,
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/product-tour");
  suspendBgmForContext.mockReset();
  resumeBgmForContext.mockReset();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(1);
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(PRODUCT_TOUR.duration);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderPlayer(locale: "ko" | "en" = "ko") {
  return render(
    <MemoryRouter initialEntries={["/product-tour"]}>
      <ProductTourMp4Player locale={locale} />
    </MemoryRouter>,
  );
}

describe("ProductTourMp4Player", () => {
  it("loads the versioned narrated film on demand with both caption languages", () => {
    const { container } = renderPlayer("ko");
    expect(container.querySelector("video")).toBeNull();

    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    const video = container.querySelector<HTMLVideoElement>("video")!;
    expect(video.getAttribute("src")).toMatch(
      /^\/brand\/toonstudio-product-tour\.mp4\?v=[a-f0-9]{16}$/u,
    );

    const tracks = Array.from(video.querySelectorAll("track"));
    expect(tracks).toHaveLength(2);
    expect(tracks.map((track) => track.srclang)).toEqual(["ko", "en"]);
    expect(tracks[0]?.default).toBe(true);
    expect(tracks[1]?.default).toBe(false);

    fireEvent.loadedMetadata(video);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  });

  it("Space로 재생·정지를 토글하고 버튼 위에서는 가로채지 않는다", () => {
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    const video = container.querySelector<HTMLVideoElement>("video")!;
    const screen = container.querySelector<HTMLElement>(".product-tour-player__screen")!;
    vi.spyOn(screen, "getBoundingClientRect")
      .mockReturnValue({ x: 0, y: 0, top: 0, left: 0, bottom: 400, right: 800, width: 800, height: 400, toJSON: () => ({}) } as DOMRect);
    fireEvent.loadedMetadata(video);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();

    // jsdom은 재생 상태를 스스로 바꾸지 않으므로 paused를 고정해 양방향 토글을 확인한다.
    const paused = vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockReturnValue(false);
    fireEvent.keyDown(document.body, { key: " " });
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledOnce();

    paused.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: " " });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);

    // 음성 안내 버튼 위의 Space는 버튼 기본 동작에 맡긴다.
    fireEvent.keyDown(container.querySelector<HTMLElement>(".product-tour-player__mix-button")!, { key: " " });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledOnce();
  });

  it("suspends site BGM while playing and restores it on pause", () => {
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    const video = container.querySelector<HTMLVideoElement>("video")!;

    fireEvent.play(video);
    expect(suspendBgmForContext).toHaveBeenCalledWith("product-tour-video");
    fireEvent.pause(video);
    expect(resumeBgmForContext).toHaveBeenCalledWith("product-tour-video");
  });

  it("recovers twice from media errors at the same position before exposing retry", async () => {
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);

    let video = container.querySelector<HTMLVideoElement>("video")!;
    fireEvent.loadedMetadata(video);
    video.currentTime = 213;
    fireEvent.error(video);

    await waitFor(() => {
      expect(container.querySelector("video")?.getAttribute("src")).toContain("recovery=1");
    });
    video = container.querySelector<HTMLVideoElement>("video")!;
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(213);
    fireEvent.error(video);

    await waitFor(() => {
      expect(container.querySelector("video")?.getAttribute("src")).toContain("recovery=2");
    });
    video = container.querySelector<HTMLVideoElement>("video")!;
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(213);
    fireEvent.error(video);

    await waitFor(() => {
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("현재 위치에서 다시 시도");
  });
  it.each([0, 8])("더 긴 호환 MP4는 정본 투어 끝을 %s초 넘긴 시점에 멈춘다", (overshoot) => {
    // 오래된 긴 MP4를 명시적으로 재현한다. 정본 영상 길이와 같은 기본 fixture로는
    // 타임라인 초과 방어 분기를 실행할 수 없다.
    vi.spyOn(HTMLMediaElement.prototype, "duration", "get")
      .mockReturnValue(PRODUCT_TOUR.duration + 30);
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    const video = container.querySelector<HTMLVideoElement>("video")!;
    fireEvent.loadedMetadata(video);
    // 포스터 클릭은 자동 재생으로 시작하므로 loadedMetadata 직후에는 멈추지 않는다.
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();

    video.currentTime = PRODUCT_TOUR.duration - 1 / PRODUCT_TOUR.fps;
    fireEvent.timeUpdate(video);
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();

    video.currentTime = PRODUCT_TOUR.duration + overshoot;
    fireEvent.timeUpdate(video);
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(1);
    fireEvent.pause(video);
    expect(resumeBgmForContext).toHaveBeenCalledWith("product-tour-video");
  });

  it("정본 길이와 같은 MP4는 브라우저의 자연 종료에 맡긴다", () => {
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    const video = container.querySelector<HTMLVideoElement>("video")!;
    fireEvent.loadedMetadata(video);
    video.currentTime = PRODUCT_TOUR.duration;
    fireEvent.timeUpdate(video);
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();
    fireEvent.ended(video);
    expect(resumeBgmForContext).toHaveBeenCalledWith("product-tour-video");
  });

  it("이전 play 요청의 늦은 실패는 새로운 탐색을 되돌리지 않는다", async () => {
    let rejectPrevious: (reason: Error) => void = () => { throw new Error("play request not initialized"); };
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectPrevious = reject; }));
    const { container } = renderPlayer("ko");
    fireEvent.click(container.querySelector<HTMLButtonElement>(".product-tour-player__poster")!);
    const video = container.querySelector<HTMLVideoElement>("video")!;
    fireEvent.loadedMetadata(video);
    fireEvent.click(container.querySelectorAll<HTMLButtonElement>(".product-tour-player__chapter > button")[2]!);
    expect(video.currentTime).toBe(108);
    await act(async () => { rejectPrevious(new Error("old decode failure")); });
    expect(container.querySelector("video")).toBe(video);
    expect(video.getAttribute("src")).not.toContain("recovery=");
    expect(video.currentTime).toBe(108);
  });

});
