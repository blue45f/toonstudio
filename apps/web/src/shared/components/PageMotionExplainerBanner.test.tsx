// @vitest-environment jsdom
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PAGE_INTRO_GUIDE_DURATION_FRAMES,
  PAGE_INTRO_GUIDE_FPS,
  PAGE_INTRO_GUIDE_HEIGHT,
  PAGE_INTRO_GUIDE_PRESET_LIST,
  PAGE_INTRO_GUIDE_WIDTH,
} from "@toonstudio/product-tour-film";

import {
  PageMotionExplainerBanner,
  type PageMotionExplainerBannerProps,
} from "./PageMotionExplainerBanner";

type ObserverCallback = (entries: Array<{ isIntersecting: boolean }>) => void;

const SAMPLE_PROPS: PageMotionExplainerBannerProps = {
  id: "test-guide",
  locale: "ko",
  domain: "3d",
  heading: "MCP와 로컬 GPU를 3단계로 연결하세요",
  summary: "클라이언트 설정 복사부터 로컬 추론과 파일 왕복까지 한 화면에서 확인합니다.",
  steps: [
    { id: "copy", label: "설정 복사", detail: "AI 클라이언트 설정을 버튼 한 번으로 복사합니다.", previewTimeSec: 0 },
    { id: "gpu", label: "로컬 GPU", detail: "내 PC 유휴 GPU와 Ollama를 연결합니다.", previewTimeSec: 1.4 },
    { id: "files", label: "파일 왕복", detail: "PSD와 GLB 원본 구조를 유지한 채 가져옵니다.", previewTimeSec: 2.8 },
  ],
  cta: { label: "연동 설정 바로 보기", href: "/integrations" },
  videoSrc: "/brand/page-guides/integrations-mcp.mp4",
  posterSrc: "/brand/atelier-editorial/pipeline-three-stage-transform.webp",
  posterAlt: "연동 단계 모션 가이드 미리보기",
};

let observerCallback: ObserverCallback | null = null;
const observeMock = vi.fn();
const disconnectMock = vi.fn();
let reducedMotionMatches = false;

function installBrowserMocks() {
  observerCallback = null;
  observeMock.mockReset();
  disconnectMock.mockReset();

  class MockIntersectionObserver {
    constructor(callback: ObserverCallback) {
      observerCallback = callback;
    }
    observe = observeMock;
    disconnect = disconnectMock;
    unobserve = vi.fn();
  }

  Object.defineProperty(globalThis, "IntersectionObserver", {
    value: MockIntersectionObserver,
    configurable: true,
    writable: true,
  });

  Object.defineProperty(window, "matchMedia", {
    value: vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reducedMotionMatches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  reducedMotionMatches = false;
  installBrowserMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PageMotionExplainerBanner", () => {
  it("renders preload=none + poster video, defers playback until viewport entry, and pauses on exit", () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <PageMotionExplainerBanner {...SAMPLE_PROPS} />
      </MemoryRouter>,
    );

    const video = screen.getByTestId("pme-guide-video") as HTMLVideoElement;
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.getAttribute("poster")).toBe(SAMPLE_PROPS.posterSrc);
    expect(video.getAttribute("src")).toBe(SAMPLE_PROPS.videoSrc);
    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.playsInline).toBe(true);

    // 초기 마운트 시 뷰포트 진입 전에는 자동 재생하지 않는다.
    expect(observeMock).toHaveBeenCalledTimes(1);
    expect(playSpy).not.toHaveBeenCalled();

    // 뷰포트에 진입하면 자동 재생 시작
    act(() => {
      observerCallback?.([{ isIntersecting: true }]);
    });
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("pme-state-pill").textContent).toContain("재생 중");

    // 44px 재생/일시정지 토글로 수동 일시정지 가능
    const toggleBtn = screen.getByTestId("pme-play-toggle");
    expect(toggleBtn.className).toContain("min-h-11");
    expect(toggleBtn.className).toContain("min-w-11");
    expect(toggleBtn.getAttribute("aria-label")).toBe("안내 영상 일시정지");
    fireEvent.click(toggleBtn);
    expect(pauseSpy).toHaveBeenCalled();
    expect(toggleBtn.getAttribute("aria-label")).toBe("안내 영상 재생");

    // 다시 재생 누른 뒤 뷰포트 이탈 시 자동 일시정지
    fireEvent.click(toggleBtn);
    expect(playSpy).toHaveBeenCalledTimes(2);
    const pauseCountBeforeExit = pauseSpy.mock.calls.length;
    act(() => {
      observerCallback?.([{ isIntersecting: false }]);
    });
    expect(screen.getByTestId("pme-play-toggle").getAttribute("aria-pressed")).toBe("false");
    expect(pauseSpy.mock.calls.length).toBeGreaterThan(pauseCountBeforeExit);
  });

  it("switches to static poster mode under prefers-reduced-motion and still allows manual opt-in playback", () => {
    reducedMotionMatches = true;
    installBrowserMocks();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <PageMotionExplainerBanner {...SAMPLE_PROPS} />
      </MemoryRouter>,
    );

    act(() => {
      observerCallback?.([{ isIntersecting: true }]);
    });

    expect(screen.queryByTestId("pme-guide-video")).toBeNull();
    const poster = screen.getByTestId("pme-static-poster");
    expect(poster.getAttribute("src")).toBe(SAMPLE_PROPS.posterSrc);
    expect(screen.getByTestId("pme-state-pill").textContent).toBe("정지 포스터 모드");
    expect(playSpy).not.toHaveBeenCalled();

    // 사용자가 명시적으로 재생 버튼을 누르면 영상으로 전환해 재생
    fireEvent.click(screen.getByTestId("pme-play-toggle"));
    expect(screen.getByTestId("pme-guide-video")).toBeTruthy();
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("syncs 3 visual step chips, timeline scrub buttons, and video currentTime", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <PageMotionExplainerBanner {...SAMPLE_PROPS} />
      </MemoryRouter>,
    );

    const video = screen.getByTestId("pme-guide-video") as HTMLVideoElement;
    expect(screen.getByTestId("pme-active-step-detail").textContent).toContain("설정 복사");

    // 2단계 칩 클릭 → 상세 설명 & 영상 시점 동기화
    fireEvent.click(screen.getByRole("button", { name: /02.*로컬 GPU/u }));
    expect(screen.getByTestId("pme-active-step-detail").textContent).toContain("Ollama");
    expect(video.currentTime).toBeCloseTo(1.4, 2);

    // 3단계 타임라인 스크럽 클릭 → 2.8초로 이동
    fireEvent.click(screen.getByRole("button", { name: /3단계 파일 왕복/u }));
    expect(screen.getByTestId("pme-active-step-detail").textContent).toContain("PSD와 GLB");
    expect(video.currentTime).toBeCloseTo(2.8, 2);
  });

  it("renders cleanly without Router context and leaks zero Hangul in English locale", () => {
    const { container } = render(
      <PageMotionExplainerBanner
        {...SAMPLE_PROPS}
        locale="en"
        heading="Connect MCP and local GPU in 3 steps"
        summary="Copy client config, link local Ollama inference, and check roundtrip specs."
        steps={[
          { id: "copy", label: "Copy config", detail: "Copy one-click AI client snippets.", previewTimeSec: 0 },
          { id: "gpu", label: "Local GPU", detail: "Attach your idle PC GPU with Ollama.", previewTimeSec: 1.4 },
          { id: "files", label: "Roundtrip", detail: "Keep PSD and GLB layers intact.", previewTimeSec: 2.8 },
        ]}
        cta={{ label: "Jump to tabs", href: "#integrations-tabs-heading" }}
        posterAlt="Integration workflow visual preview"
      />,
    );

    expect(container.textContent).not.toMatch(/[가-힣]/u);
    const link = screen.getByRole("link", { name: "Jump to tabs" });
    expect(link.getAttribute("href")).toBe("#integrations-tabs-heading");
    expect(link.className).toContain("min-h-11");
  });

  it("falls back to static poster when video fails to load instead of faking playing state", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <PageMotionExplainerBanner {...SAMPLE_PROPS} />
      </MemoryRouter>,
    );

    act(() => {
      observerCallback?.([{ isIntersecting: true }]);
    });
    const video = screen.getByTestId("pme-guide-video");
    fireEvent.error(video);

    expect(screen.queryByTestId("pme-guide-video")).toBeNull();
    expect(screen.getByTestId("pme-static-poster").getAttribute("src")).toBe(SAMPLE_PROPS.posterSrc);
    expect(screen.getByTestId("pme-state-pill").textContent).toBe("정적 가이드 미리보기");
    expect(screen.getByTestId("pme-state-pill").textContent).not.toContain("재생 중");
    expect(screen.queryByTestId("pme-play-toggle")).toBeNull();
  });

  it("supports a compact collapsed disclosure mode for hub and tool pages", () => {
    const { container } = render(
      <MemoryRouter>
        <PageMotionExplainerBanner {...SAMPLE_PROPS} defaultCollapsed />
      </MemoryRouter>,
    );

    const disclosure = container.querySelector<HTMLDetailsElement>('[data-page-motion-explainer-disclosure="true"]');
    expect(disclosure).not.toBeNull();
    expect(disclosure?.open).toBe(false);
    const summary = disclosure?.querySelector("summary");
    expect(summary?.textContent).toContain("가이드 펼치기");
    fireEvent.click(summary!);
    expect(disclosure?.open).toBe(true);
  });

  it("verifies Remotion PageIntroGuideClip presets and <400KB web page-guide MP4 assets exist", () => {
    expect(PAGE_INTRO_GUIDE_WIDTH).toBe(960);
    expect(PAGE_INTRO_GUIDE_HEIGHT).toBe(540);
    expect(PAGE_INTRO_GUIDE_FPS).toBe(30);
    expect(PAGE_INTRO_GUIDE_DURATION_FRAMES).toBe(120);
    expect(PAGE_INTRO_GUIDE_PRESET_LIST).toHaveLength(8);

    const publicDir = join(process.cwd(), "apps/web/public");
    for (const preset of PAGE_INTRO_GUIDE_PRESET_LIST) {
      expect(preset.steps).toHaveLength(3);
      expect(existsSync(join(publicDir, preset.imageSrc)), preset.imageSrc).toBe(true);
    }

    const shippedHubClips = [
      "brand/page-guides/integrations-mcp.mp4",
      "brand/page-guides/multi-device-watch.mp4",
      "brand/page-guides/studio-manual.mp4",
      "brand/page-guides/benchmarks-verify.mp4",
      "brand/page-guides/bg3d-staging.mp4",
      "brand/page-guides/story-discover.mp4",
      "brand/page-guides/market-browse.mp4",
      "brand/page-guides/ranking-charts.mp4",
    ];
    for (const relPath of shippedHubClips) {
      const fullPath = join(publicDir, relPath);
      expect(existsSync(fullPath), relPath).toBe(true);
      expect(statSync(fullPath).size, relPath).toBeLessThan(400 * 1024);
    }
  });
});
