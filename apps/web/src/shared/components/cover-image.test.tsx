// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  COVER_LOAD_TIMEOUT_MS,
  COVER_TRANSIENT_RETRY_DELAY_MS,
  CoverImage,
} from "./cover-image";
import { COVER_GRID_SIZES, coverGridPriority, resolveCoverSizes } from "./cover-image-sizing";

const config = vi.hoisted(() => ({ showCovers: true, loading: false, offlineFallback: false }));
vi.mock("@/platform/environment/use-app-config", () => ({
  useAppConfig: () => config,
}));

const SRC = "https://example.com/cover.jpg";

function renderCover() {
  return render(
    <CoverImage src={SRC} alt="테스트 표지" fallback={<span>폴백 표지</span>} />,
  );
}

function mockImageState(state: { complete: boolean; naturalWidth: number }) {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(state.complete);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(state.naturalWidth);
}

afterEach(() => {
  cleanup();
  config.loading = false;
  config.offlineFallback = false;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("CoverImage (F-B13-1)", () => {
  it("설정이 준비되기 전과 로컬 대체 화면에서는 표지 중계 요청을 하지 않는다", () => {
    mockImageState({ complete: false, naturalWidth: 0 });
    config.loading = true;
    const src = "https://image-comic.pstatic.net/webtoon/1/cover.jpg";
    const poster = <CoverImage src={src} priority alt="원본" fallback={<span>작품 이름</span>} />;
    const view = render(poster);
    expect(screen.getByText("작품 이름")).toBeTruthy();
    expect(view.container.querySelector("img")).toBeNull();
    config.loading = false;
    config.offlineFallback = true;
    view.rerender(<CoverImage src={src} priority alt="원본" fallback={<span>작품 이름</span>} />);
    expect(screen.getByText("작품 이름")).toBeTruthy();
    expect(view.container.querySelector("img")).toBeNull();
    view.rerender(<CoverImage src="/brand/ink-tide/courier-small.jpg" alt="원화" />);
    expect(screen.getByAltText("원화").getAttribute("src")).toBe("/brand/ink-tide/courier-small.jpg");
    config.offlineFallback = false;
    view.rerender(poster);
    expect(screen.getByAltText("원본").getAttribute("src")).toMatch(/^\/api\/cover\?u=/u);
  });

  it("로드 오류가 나면 깨진 이미지 대신 폴백으로 전환한다", () => {
    mockImageState({ complete: false, naturalWidth: 0 });
    renderCover();
    const img = screen.getByAltText("테스트 표지");
    fireEvent.error(img);
    expect(screen.queryByAltText("테스트 표지")).toBeNull();
    expect(screen.getByText("폴백 표지")).toBeTruthy();
  });

  it("핸들러 부착 전에 이미 실패로 끝난 이미지(complete인데 naturalWidth=0)는 마운트 즉시 폴백으로 보낸다", () => {
    mockImageState({ complete: true, naturalWidth: 0 });
    renderCover();
    expect(screen.queryByAltText("테스트 표지")).toBeNull();
    expect(screen.getByText("폴백 표지")).toBeTruthy();
  });

  it("핸들러 부착 전에 이미 성공으로 끝난 이미지는 즉시 표시한다(투명 고착 방지)", () => {
    mockImageState({ complete: true, naturalWidth: 320 });
    renderCover();
    const img = screen.getByAltText("테스트 표지");
    expect(img.className).not.toContain("opacity-0");
  });

  it("로드가 끝나지 않았어도 폴백은 첫 페인트부터 즉시 보인다(S3-16: 빈 타일 구간 없음)", () => {
    mockImageState({ complete: false, naturalWidth: 0 });
    renderCover();
    const img = screen.getByAltText("테스트 표지");
    // 이미지는 아직 투명(페이드-인 대기)이지만, 그 아래 폴백이 이미 서 있다 —
    // 실패 판정(12초)을 기다렸다가 폴백으로 "전환"하는 구 계약과 다르다.
    expect(img.className).toContain("opacity-0");
    expect(screen.getByText("폴백 표지")).toBeTruthy();
  });

  it("priority 표지도 로드 전에는 폴백이 보이고, 이미지는 투명으로 기다리지 않는다", () => {
    mockImageState({ complete: false, naturalWidth: 0 });
    render(
      <CoverImage src={SRC} alt="테스트 표지" fallback={<span>폴백 표지</span>} priority />
    );
    const img = screen.getByAltText("테스트 표지");
    expect(img.className).not.toContain("opacity-0");
    expect(img.getAttribute("loading")).toBe("eager");
    expect(screen.getByText("폴백 표지")).toBeTruthy();
  });

  it("로드가 끝나면 이미지를 표시한다", () => {
    mockImageState({ complete: false, naturalWidth: 0 });
    renderCover();
    const img = screen.getByAltText("테스트 표지");
    fireEvent.load(img);
    expect(img.className).not.toContain("opacity-0");
    expect(screen.queryByText("폴백 표지")).toBeNull();
  });

  it("srcSet만 주면 그리드 표준 sizes가 자동 부여되고, 명시 sizes는 존중한다(S3-16)", () => {
    mockImageState({ complete: false, naturalWidth: 0 });
    const srcSet = "https://example.com/cover-480.jpg 480w, https://example.com/cover-960.jpg 960w";
    const { unmount } = render(
      <CoverImage src={SRC} alt="테스트 표지" fallback={<span>폴백 표지</span>} srcSet={srcSet} />
    );
    expect(screen.getByAltText("테스트 표지").getAttribute("sizes")).toBe(COVER_GRID_SIZES);
    unmount();
    render(
      <CoverImage
        src={SRC}
        alt="테스트 표지"
        fallback={<span>폴백 표지</span>}
        srcSet={srcSet}
        sizes="100vw"
      />
    );
    expect(screen.getByAltText("테스트 표지").getAttribute("sizes")).toBe("100vw");
    expect(resolveCoverSizes(undefined, undefined)).toBeUndefined();
    expect(resolveCoverSizes(undefined, srcSet)).toBe(COVER_GRID_SIZES);
  });

  it("상한 시간 안에 load도 error도 없으면(프록시 멈춤) 폴백으로 전환한다", () => {
    vi.useFakeTimers();
    mockImageState({ complete: false, naturalWidth: 0 });
    renderCover();
    expect(screen.getByAltText("테스트 표지")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(COVER_LOAD_TIMEOUT_MS + 1);
    });
    expect(screen.queryByAltText("테스트 표지")).toBeNull();
    expect(screen.getByText("폴백 표지")).toBeTruthy();
  });

  it("영구 만료된 KMAS 첨부 URL은 <img>를 마운트하지 않고 즉시 폴백을 표시한다", () => {
    mockImageState({ complete: false, naturalWidth: 0 });
    render(
      <CoverImage
        src="https://www.kmas.or.kr/common/file/atchmnflDownload.ajax?fileImageId=58ff2761"
        alt="KMAS 표지"
        fallback={<span>에디토리얼 폴백</span>}
      />,
    );
    expect(screen.queryByAltText("KMAS 표지")).toBeNull();
    expect(screen.getByText("에디토리얼 폴백")).toBeTruthy();
  });

  it("프록시 표지(/api/cover)가 일시 503으로 실패하면 off-DOM Image 프로브로 1회 백오프 재시도 후 onload 성공 시에만 live <img>를 마운트한다", () => {
    vi.useFakeTimers();
    mockImageState({ complete: false, naturalWidth: 0 });
    const probes: {
      src: string;
      srcset: string;
      sizes: string;
      decoding: string;
      complete: boolean;
      naturalWidth: number;
      onload: (() => void) | null;
      onerror: (() => void) | null;
    }[] = [];
    class MockProbeImage {
      src = "";
      srcset = "";
      sizes = "";
      decoding = "";
      complete = false;
      naturalWidth = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        probes.push(this);
      }
    }
    vi.stubGlobal("Image", MockProbeImage);
    try {
      const proxyOriginSrc = "https://image-comic.pstatic.net/webtoon/1/cover.jpg";
      render(
        <CoverImage
          src={proxyOriginSrc}
          srcSet={`${proxyOriginSrc} 320w`}
          alt="프록시 표지"
          fallback={<span>폴백 표지</span>}
        />,
      );

      const firstImg = screen.getByAltText("프록시 표지");
      expect(firstImg.getAttribute("src")).toBe(
        "/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fwebtoon%2F1%2Fcover.jpg",
      );

      // 1차 실패: 백오프 대기 중 깨진 <img>를 DOM에서 제거하고 폴백만 표시한다.
      fireEvent.error(firstImg);
      expect(screen.queryByAltText("프록시 표지")).toBeNull();
      expect(screen.getByText("폴백 표지")).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(COVER_TRANSIENT_RETRY_DELAY_MS);
      });

      // 재시도 중에도 DOM에는 <img>가 없어야 하고, off-DOM 프로브만 &retry=1을 요청한다.
      expect(screen.queryByAltText("프록시 표지")).toBeNull();
      expect(probes).toHaveLength(1);
      expect(probes[0]?.src).toBe(
        "/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fwebtoon%2F1%2Fcover.jpg&retry=1",
      );
      expect(probes[0]?.srcset).toContain("&retry=1 320w");

      // 프로브 onload(naturalWidth > 0) 성공 시에만 live <img>로 전환한다.
      act(() => {
        if (probes[0]) {
          probes[0].complete = true;
          probes[0].naturalWidth = 320;
          probes[0].onload?.();
        }
      });

      const retriedImg = screen.getByAltText("프록시 표지");
      expect(retriedImg.getAttribute("src")).toBe(
        "/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fwebtoon%2F1%2Fcover.jpg&retry=1",
      );
      expect(retriedImg.getAttribute("srcset")).toContain("&retry=1 320w");
      expect(retriedImg.className).not.toContain("opacity-0");
      expect(screen.queryByText("폴백 표지")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("프록시 표지 1회 off-DOM 재시도도 실패하거나 0폭 응답이면 깨진 <img>를 DOM에 마운트하지 않고 영구 폴백을 유지한다", () => {
    vi.useFakeTimers();
    mockImageState({ complete: false, naturalWidth: 0 });
    const probes: {
      src: string;
      complete: boolean;
      naturalWidth: number;
      onload: (() => void) | null;
      onerror: (() => void) | null;
    }[] = [];
    class MockProbeImage {
      src = "";
      srcset = "";
      sizes = "";
      decoding = "";
      complete = false;
      naturalWidth = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        probes.push(this);
      }
    }
    vi.stubGlobal("Image", MockProbeImage);
    try {
      render(
        <CoverImage
          src="https://image-comic.pstatic.net/webtoon/2/cover.jpg"
          alt="프록시 재실패"
          fallback={<span>폴백 표지</span>}
        />,
      );

      fireEvent.error(screen.getByAltText("프록시 재실패"));
      act(() => {
        vi.advanceTimersByTime(COVER_TRANSIENT_RETRY_DELAY_MS);
      });

      expect(screen.queryByAltText("프록시 재실패")).toBeNull();
      expect(probes).toHaveLength(1);
      act(() => {
        probes[0]?.onerror?.();
      });
      expect(screen.queryByAltText("프록시 재실패")).toBeNull();

      act(() => {
        vi.advanceTimersByTime(COVER_TRANSIENT_RETRY_DELAY_MS * 3);
      });
      expect(probes).toHaveLength(1);
      expect(screen.queryByAltText("프록시 재실패")).toBeNull();
      expect(screen.getByText("폴백 표지")).toBeTruthy();

      // 0폭(complete=true, naturalWidth=0) onload도 깨진 <img>로 승격하지 않는다.
      cleanup();
      probes.length = 0;
      render(
        <CoverImage
          src="https://image-comic.pstatic.net/webtoon/3/cover.jpg"
          alt="프록시 0폭"
          fallback={<span>0폭 폴백</span>}
        />,
      );
      fireEvent.error(screen.getByAltText("프록시 0폭"));
      act(() => {
        vi.advanceTimersByTime(COVER_TRANSIENT_RETRY_DELAY_MS);
      });
      act(() => {
        if (probes[0]) {
          probes[0].complete = true;
          probes[0].naturalWidth = 0;
          probes[0].onload?.();
        }
      });
      expect(screen.queryByAltText("프록시 0폭")).toBeNull();
      expect(screen.getByText("0폭 폴백")).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("lazy 표지는 뷰포트 진입(IntersectionObserver) 전에는 12초 상한으로 영구 실패하지 않는다", () => {
    vi.useFakeTimers();
    mockImageState({ complete: false, naturalWidth: 0 });
    let intersectionCallback: IntersectionObserverCallback | null = null;
    const observe = vi.fn();
    const disconnect = vi.fn();
    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = "300px 0px";
      readonly scrollMargin = "0px";
      readonly thresholds = [0];
      constructor(callback: IntersectionObserverCallback) {
        intersectionCallback = callback;
      }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
      takeRecords = () => [];
    }
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    try {
      renderCover();
      expect(observe).toHaveBeenCalledTimes(1);

      // 뷰포트 밖에서 30초가 지나도 lazy <img>가 제거되지 않는다.
      act(() => {
        vi.advanceTimersByTime(COVER_LOAD_TIMEOUT_MS * 3);
      });
      expect(screen.getByAltText("테스트 표지")).toBeTruthy();

      // 뷰포트에 들어온 뒤 상한 시간이 지나면 그제야 실패로 전환한다.
      act(() => {
        intersectionCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      act(() => {
        vi.advanceTimersByTime(COVER_LOAD_TIMEOUT_MS + 1);
      });
      expect(screen.queryByAltText("테스트 표지")).toBeNull();
      expect(screen.getByText("폴백 표지")).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("상한 만료 시점에 이미지가 이미 디코딩 완료됐으면 실패 대신 성공으로 확정한다", () => {
    vi.useFakeTimers();
    let complete = false;
    let naturalWidth = 0;
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockImplementation(() => complete);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockImplementation(() => naturalWidth);

    renderCover();
    complete = true;
    naturalWidth = 320;
    act(() => {
      vi.advanceTimersByTime(COVER_LOAD_TIMEOUT_MS + 1);
    });
    const img = screen.getByAltText("테스트 표지");
    expect(img.className).not.toContain("opacity-0");
    expect(screen.queryByText("폴백 표지")).toBeNull();
  });

  it("src가 바뀌면 이전 실패·로드 상태를 초기화하고 새 표지를 다시 로드한다", () => {
    mockImageState({ complete: false, naturalWidth: 0 });
    const { rerender } = render(
      <CoverImage src="https://example.com/first.jpg" alt="표지" fallback={<span>폴백</span>} />,
    );
    fireEvent.error(screen.getByAltText("표지"));
    expect(screen.queryByAltText("표지")).toBeNull();

    rerender(
      <CoverImage src="https://example.com/second.jpg" alt="표지" fallback={<span>폴백</span>} />,
    );
    const nextImg = screen.getByAltText("표지");
    expect(nextImg.getAttribute("src")).toBe("https://example.com/second.jpg");
    fireEvent.load(nextImg);
    expect(screen.queryByText("폴백")).toBeNull();
  });
});

describe("coverGridPriority (S3-16: 첫 행 priority는 그리드 책임)", () => {
  it("첫 행(가장 넓은 5열 기준 index 0~4)만 priority다", () => {
    expect([0, 1, 2, 3, 4].map(coverGridPriority)).toEqual([true, true, true, true, true]);
    expect([5, 6, 20].map(coverGridPriority)).toEqual([false, false, false]);
  });

  it("음수·비정수 index는 priority가 아니다", () => {
    expect(coverGridPriority(-1)).toBe(false);
    expect(coverGridPriority(1.5)).toBe(false);
  });
});
