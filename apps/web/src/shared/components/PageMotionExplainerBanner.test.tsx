// @vitest-environment jsdom
/// <reference types="node" />
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
import { pageMotionStoryboardSource } from "./page-motion-storyboard-source";
import { resetFootageCoordinator } from "./manuscript/footage/footage-coordinator";
import { resetGlobalNoticeBudgetForTest } from "./site-experience/global-notice-budget";

type ObserverCallback = (entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void;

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
  // 실제 화면 안내 영상(생성형 추정 셋이 아닌 것) — 영상 경로를 시험한다.
  videoSrc: "/brand/page-guides/story-discover.mp4",
  posterSrc: "/brand/atelier-editorial/pipeline-three-stage-transform.webp",
  posterAlt: "연동 단계 모션 가이드 미리보기",
};

let observerCallbacks: ObserverCallback[] = [];
const observeMock = vi.fn();
const disconnectMock = vi.fn();
let reducedMotionMatches = false;

function installBrowserMocks() {
  observerCallbacks = [];
  observeMock.mockReset();
  disconnectMock.mockReset();

  class MockIntersectionObserver {
    constructor(callback: ObserverCallback) {
      observerCallbacks.push(callback);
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

/** 지금 살아 있는 관찰자 모두에게 화면 진입·이탈을 알린다. */
function setInView(visible: boolean) {
  for (const callback of observerCallbacks) callback([{ isIntersecting: visible, intersectionRatio: visible ? 1 : 0 }]);
}

const STILL_PROPS: PageMotionExplainerBannerProps = { ...SAMPLE_PROPS, videoSrc: "/brand/page-guides/integrations-mcp.mp4" };
const PRESS_PROPS: PageMotionExplainerBannerProps = { ...SAMPLE_PROPS, videoSrc: "/brand/page-guides/bg3d-staging.mp4" };

async function renderBanner(props: PageMotionExplainerBannerProps = SAMPLE_PROPS) {
  const view = render(<MemoryRouter><PageMotionExplainerBanner {...props} /></MemoryRouter>);
  // 지연 청크(녹화 부품)가 붙을 때까지 기다린다.
  const toggle = await screen.findByRole("button", { name: /영상 보기|녹화|Watch|recording/u }, { timeout: LAZY_TIMEOUT_MS });
  return { ...view, toggle };
}

/** 지연 청크 첫 import 는 부하가 큰 기계에서 1초를 넘기도 한다. */
const LAZY_TIMEOUT_MS = 20_000;

const videoOf = (container: HTMLElement) => container.querySelector("video");

beforeEach(() => {
  reducedMotionMatches = false;
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetGlobalNoticeBudgetForTest();
  resetFootageCoordinator();
  installBrowserMocks();
});

afterEach(() => {
  cleanup();
  resetGlobalNoticeBudgetForTest();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("PageMotionExplainerBanner", () => {
  it("붙이기 전 <video> 0 · 화면에 들면 반복 없이 한 번 재생 · 나가면 멈춤", async () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const { container, toggle } = await renderBanner();

    expect(videoOf(container)).toBeNull();
    expect(playSpy).not.toHaveBeenCalled();
    expect(toggle.className).toContain("min-h-11");
    expect(toggle.className).toContain("min-w-11");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    act(() => setInView(true));
    const video = videoOf(container)!;
    expect(video).not.toBeNull();
    expect(video.hasAttribute("loop")).toBe(false);
    expect(video.hasAttribute("autoplay")).toBe(false);
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.getAttribute("src")).toBe(SAMPLE_PROPS.videoSrc);
    expect(video.getAttribute("poster")).toBe(SAMPLE_PROPS.posterSrc);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.getAttribute("aria-label")).toBe("녹화 멈춤");

    act(() => setInView(false));
    expect(pauseSpy).toHaveBeenCalled();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    // 끝나면 끝 프레임에 멈추고 다시 보기 단추가 된다(스스로 다시 돌지 않는다).
    fireEvent.ended(video);
    expect(toggle.getAttribute("aria-label")).toBe("녹화 다시 보기");
    act(() => setInView(true));
    expect(playSpy).toHaveBeenCalledTimes(2);
  });

  it("박자 <ol> 이 접근 트리에 있고 단계 이름과 시점이 같다", async () => {
    const { container } = await renderBanner();
    const items = [...container.querySelectorAll("figcaption ol li")].map((item) => item.textContent);
    expect(items).toEqual(["0.0 설정 복사", "1.4 로컬 GPU", "2.8 파일 왕복"]);
  });

  it("모션 감소면 화면에 들어도 <video> 0, 누르면 그때 붙여 재생", async () => {
    reducedMotionMatches = true;
    installBrowserMocks();
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container, toggle } = await renderBanner();
    act(() => setInView(true));
    expect(videoOf(container)).toBeNull();
    expect(toggle.getAttribute("aria-label")).toBe("영상 보기 4.0초");
    expect(screen.getByRole("img", { name: SAMPLE_PROPS.posterAlt + " · 설정 복사" }).getAttribute("data-storyboard-frame")).toBe("0");
    fireEvent.click(toggle);
    expect(videoOf(container)).not.toBeNull();
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("데이터 절약이면 화면에 들어도 <video> 0", async () => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    try {
      const { container } = await renderBanner();
      act(() => setInView(true));
      expect(videoOf(container)).toBeNull();
    } finally {
      Reflect.deleteProperty(navigator, "connection");
    }
  });

  it("생성형 추정 안내는 영상 없이 정지 그림과 단계만 남는다", () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container } = render(<PageMotionExplainerBanner {...STILL_PROPS} />);
    act(() => setInView(true));
    expect(videoOf(container)).toBeNull();
    expect(screen.queryByRole("button", { name: /영상 보기|녹화/u })).toBeNull();
    expect(screen.getByTestId("pme-state-pill").textContent).toBe("정지 그림 안내");
    fireEvent.click(screen.getByRole("button", { name: /3단계 파일 왕복/u }));
    expect(screen.getByRole("img", { name: SAMPLE_PROPS.posterAlt + " · 파일 왕복" }).getAttribute("data-storyboard-frame")).toBe("2");
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("편집기 안 안내(bg3d)는 화면에 들어도 스스로 재생하지 않고 누를 때만", async () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container, toggle } = await renderBanner(PRESS_PROPS);
    act(() => setInView(true));
    expect(videoOf(container)).toBeNull();
    expect(playSpy).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(videoOf(container)).not.toBeNull();
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("동시에 재생하는 영상은 하나", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    render(<MemoryRouter><PageMotionExplainerBanner {...SAMPLE_PROPS} id="a" /><PageMotionExplainerBanner {...SAMPLE_PROPS} id="b" /></MemoryRouter>);
    const toggles = await screen.findAllByRole("button", { name: /영상 보기/u }, { timeout: LAZY_TIMEOUT_MS });
    expect(toggles).toHaveLength(2);
    act(() => setInView(true));
    expect(pauseSpy).toHaveBeenCalled();
    const pressed = toggles.filter((toggle) => toggle.getAttribute("aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
  });

  it("단계 선택이 설명과 영상 시점을 함께 바꾼다", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container, toggle } = await renderBanner();
    expect(screen.getByTestId("pme-active-step-detail").textContent).toContain("설정 복사");
    const steps = screen.getByRole("group", { name: "영상 단계 선택" });
    expect(within(steps).getAllByRole("button")).toHaveLength(3);
    fireEvent.click(screen.getByText("설명"));
    expect(screen.getByText("설명").closest("details")?.hasAttribute("open")).toBe(true);
    fireEvent.click(within(steps).getByRole("button", { name: /2단계 로컬 GPU/u }));
    expect(screen.getByTestId("pme-active-step-detail").textContent).toContain("Ollama");
    fireEvent.click(toggle);
    const video = videoOf(container)!;
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBeCloseTo(1.4, 2);
    fireEvent.click(screen.getByRole("button", { name: /3단계 파일 왕복/u }));
    expect(screen.getByTestId("pme-active-step-detail").textContent).toContain("PSD와 GLB");
  });

  it("라우터 없이도 그리고 영어면 한글이 새지 않는다", async () => {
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
    await screen.findByRole("button", { name: /Watch/u }, { timeout: LAZY_TIMEOUT_MS });
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    const link = screen.getByRole("link", { name: "Jump to tabs" });
    expect(link.getAttribute("href")).toBe("#integrations-tabs-heading");
    expect(link.className).toContain("min-h-11");
  });

  it("영상을 못 불러오면 <video> 를 내리고 정지 그림을 남긴다(재생 중인 척하지 않는다)", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container } = await renderBanner();
    act(() => setInView(true));
    fireEvent.error(videoOf(container)!);
    expect(videoOf(container)).toBeNull();
    expect(screen.getByRole("img", { name: SAMPLE_PROPS.posterAlt + " · 설정 복사" })).toBeTruthy();
    expect(container.querySelector("[data-footage-toggle]")).toBeNull();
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
    // 접혀 있는 동안에는 녹화 부품을 붙이지 않는다.
    expect(container.querySelector("video")).toBeNull();
    const summary = disclosure?.querySelector("summary");
    expect(summary?.textContent).toContain("보기");
    fireEvent.click(summary!);
    expect(disclosure?.open).toBe(true);
    expect(container.querySelector("details details")).toBeNull();
    const notesButton = screen.getByRole("button", { name: "설명" });
    expect(notesButton.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(notesButton);
    expect(notesButton.getAttribute("aria-expanded")).toBe("true");
    expect(disclosure?.open).toBe(true);
    expect(screen.getByTestId("pme-active-step-detail").textContent).toContain("설정 복사");
  });

  it("keeps step controls available if still frames and the original poster both fail", () => {
    const { container } = render(<PageMotionExplainerBanner {...STILL_PROPS} />);
    const still = container.querySelector(".pme-media-frame .pme-storyboard img");
    expect(still).not.toBeNull();
    if (!still) throw new Error("정지 프레임을 찾지 못했습니다.");
    fireEvent.error(still);
    const poster = screen.getByTestId("pme-static-poster");
    fireEvent.error(poster);
    expect(screen.getByText("미리보기 없음")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /3단계 파일 왕복/u }));
    fireEvent.click(screen.getByText("설명"));
    expect(screen.getByText("설명").closest("details")?.hasAttribute("open")).toBe(true);
    expect(screen.getByTestId("pme-active-step-detail").textContent).toContain("PSD와 GLB");
  });

  it("숨은 탭이 되면 멈춘다", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const { toggle } = await renderBanner();
    act(() => setInView(true));
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    visibility.mockReturnValue("hidden");
    act(() => { fireEvent(document, new Event("visibilitychange")); });
    expect(pauseSpy).toHaveBeenCalled();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  it("브라우저가 자동 재생을 막으면 멈춤 상태로 돌아간다", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(new DOMException("Blocked", "NotAllowedError"));
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const { toggle } = await renderBanner();
    await act(async () => { setInView(true); });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  it("사용자가 다시 누른 뒤에는 지난 재생 시도의 거절을 무시한다", async () => {
    let rejectPrevious: (reason: DOMException) => void = () => {};
    const previousAttempt = new Promise<void>((_resolve, reject) => { rejectPrevious = reject; });
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play")
      .mockReturnValueOnce(previousAttempt).mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const { toggle } = await renderBanner();
    act(() => setInView(true));
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(playSpy).toHaveBeenCalledTimes(2);
    await act(async () => { rejectPrevious(new DOMException("Interrupted", "AbortError")); });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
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
      const storyboard = pageMotionStoryboardSource(`/${relPath}`);
      expect(storyboard, relPath).not.toBeNull();
      if (!storyboard) throw new Error(`정지 프레임 경로 누락: ${relPath}`);
      expect(existsSync(join(publicDir, storyboard)), storyboard).toBe(true);
      // 큰 미리보기가 흐려지지 않도록 영상 원본 960px 셀 세 장을 유지한다.
      expect(statSync(join(publicDir, storyboard)).size, storyboard).toBeLessThan(256 * 1024);
    }
    expect(pageMotionStoryboardSource("/brand/page-guides/unknown.mp4")).toBeNull();
    expect(pageMotionStoryboardSource("https://example.com/brand/page-guides/bg3d-staging.mp4")).toBeNull();
  });
});
