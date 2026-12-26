// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as searchClient from "@/platform/search-client";
import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";
import {
  resetStudioCommandSearchBridgeForTests,
  subscribeStudioCommandExecutionFromPalette,
} from "@/shared/lib/studio-command-search-bridge";

import { CommandPalette } from "./command-palette";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const mockPush = vi.fn();
vi.mock("@/shared/navigation/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@/shared/fx", () => ({
  playSfx: vi.fn(),
  getAudioState: () => ({
    sfxEnabled: true,
    bgmEnabled: false,
    muted: false,
    volume: 0.55,
    bgmVolume: 0.48,
  }),
  setSfxEnabled: vi.fn(),
  setBgmEnabled: vi.fn(),
}));

describe("한 줄 자연어·온디바이스 음성 실행 바 (CommandPalette)", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    mockPush.mockReset();
    resetStudioCommandSearchBridgeForTests();
    useI18n.setState({ lang: "ko" });
    useApp.setState({ recentSearches: ["기존 검색"], recentlyViewed: [] });
    window.history.replaceState({}, "", "/");
    vi.spyOn(searchClient, "fetchSearchResponse").mockResolvedValue({
      items: [],
      typeCount: { webtoon: 0, webnovel: 0 },
      topTags: [],
    });
  });

  afterEach(() => {
    cleanup();
    resetStudioCommandSearchBridgeForTests();
    useI18n.setState({ lang: "ko" });
    useApp.setState({ recentSearches: [], recentlyViewed: [] });
    window.history.replaceState({}, "", "/");
    Reflect.deleteProperty(globalThis, "SpeechRecognition");
    Reflect.deleteProperty(globalThis, "webkitSpeechRecognition");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ["인스타 4컷 정사각형 새 원고", "new-sns-4cut-square", "/studio/new?format=cuttoon&template=cuttoon-square-4"],
    ["instagram 4-panel square", "new-sns-4cut-square", "/studio/new?format=cuttoon&template=cuttoon-square-4"],
    ["세로 스크롤 미리보기 열어줘", "vertical-scroll-preview", "/studio/comic"],
    ["외부 소재 출처 점검해줘", "rights-bom-audit", "/studio/publish"],
    ["네이버 투고 규격으로 분할 저장", "naver-webtoon-slice-export", "/studio/publish"],
    ["3D 포즈 하이앵글", "poser-high-angle", "/studio/poser?preset=high-angle"],
  ])("'%s' 입력 후 Enter를 누르면 %s(%s)로 즉시 실행된다", async (query, expectedId, expectedHref) => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);

    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.change(input, { target: { value: query } });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`command-palette-ai-intent-${expectedId}`).getAttribute("aria-selected")).toBe("true");
    });

    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(expectedHref);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it.each([
    ["세로 스크롤 미리보기 열어줘", "vertical-scroll-preview", "comic.scroll-preview"],
    ["외부 소재 출처 점검해줘", "rights-bom-audit", "file.rights-manifest"],
    ["네이버 투고 규격으로 분할 저장", "naver-webtoon-slice-export", "file.export"],
    ["집중 캔버스", "studio-focus-canvas", "window.density-focus"],
    ["모든 도구 보기", "studio-show-all-tools", "window.all-tools"],
  ])("열린 스튜디오에서 '%s' 입력 후 Enter를 누르면 페이지 이탈 없이 '%s'(%s) 명령을 직접 실행한다", async (query, expectedId, expectedCommandId) => {
    const onOpenChange = vi.fn();
    const executed: string[] = [];
    const unsubscribe = subscribeStudioCommandExecutionFromPalette({
      inspect: (req) => ({ status: "executable", label: req.label }),
      execute: (req) => {
        executed.push(req.commandId);
        return true;
      },
    });
    window.history.replaceState({}, "", "/studio/work/demo");

    try {
      render(<CommandPalette open onOpenChange={onOpenChange} />);
      const input = screen.getByRole("combobox");
      await act(async () => {
        fireEvent.change(input, { target: { value: query } });
      });

      await waitFor(() => {
        expect(screen.getByTestId(`command-palette-ai-intent-${expectedId}`).getAttribute("aria-selected")).toBe("true");
      });

      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });

      await waitFor(() => {
        expect(executed).toEqual([expectedCommandId]);
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
      expect(mockPush).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it("파괴적 명령은 Enter로 절대 자동 실행되지 않고, listbox 바깥 확인 버튼을 눌러야만 진행된다", async () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);

    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.change(input, { target: { value: "최근 검색 기록 전부 비우기" } });
    });

    await waitFor(() => {
      const guarded = screen.getByTestId("command-palette-ai-intent-guarded-clear-search-history");
      expect(guarded.getAttribute("data-intent-safety")).toBe("confirm-required");
      expect(guarded.getAttribute("aria-selected")).toBe("true");
    });

    // Enter는 자동 실행하지 않고 확인 배너만 연다.
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    expect(useApp.getState().recentSearches).toEqual(["기존 검색"]);
    expect(mockPush).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    const confirmBanner = screen.getByTestId("command-palette-destructive-confirm");
    expect(screen.getByRole("listbox").contains(confirmBanner)).toBe(false);

    const confirmBtn = screen.getByTestId("command-palette-confirm-destructive");
    expect(confirmBtn.className).toContain("min-h-11");
    await act(async () => {
      fireEvent.click(confirmBtn);
    });

    expect(useApp.getState().recentSearches).toEqual([]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("원고 삭제·초기화 문장은 Enter 시 이동이나 삭제 없이 안전 확인 안내만 표시한다", async () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);

    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.change(input, { target: { value: "reset canvas now" } });
    });

    await waitFor(() => {
      expect(screen.getByTestId("command-palette-ai-intent-guarded-destructive-block")).toBeTruthy();
    });

    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByTestId("command-palette-destructive-confirm")).toBeTruthy();
    expect(screen.queryByTestId("command-palette-confirm-destructive")).toBeNull();
  });

  it("영어 모드에서 자연어 실행 바의 후보와 미리보기에 한글이 노출되지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.change(input, { target: { value: "instagram 4-panel square" } });
    });

    await waitFor(() => {
      expect(screen.getByTestId("command-palette-ai-intent-new-sns-4cut-square")).toBeTruthy();
    });

    expect(screen.getByTestId("command-palette-ai-intent-heading").textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("command-palette-ai-intent-new-sns-4cut-square").textContent).not.toMatch(/[가-힣]/u);
  });

  it("클라우드 전용 Web Speech(processLocally 미지원)나 미지원 브라우저에서는 마이크 버튼을 완전히 숨긴다", async () => {
    class CloudOnlySpeechRecognition {
      lang = "";
      start() {}
      stop() {}
      abort() {}
    }
    Object.defineProperty(globalThis, "webkitSpeechRecognition", {
      configurable: true,
      writable: true,
      value: CloudOnlySpeechRecognition,
    });

    render(<CommandPalette open onOpenChange={vi.fn()} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.queryByTestId("command-palette-voice-mic")).toBeNull();
  });

  it("온디바이스 processLocally 음성 인식이 available일 때만 44px 마이크 버튼을 표시하고 로컬 전용으로 입력을 채운다", async () => {
    const createdInstances: FakeLocalSpeechRecognition[] = [];
    class FakeLocalSpeechRecognition {
      static available = vi.fn(async (opts: { langs: readonly string[]; processLocally: true }) => {
        expect(opts.processLocally).toBe(true);
        return "available";
      });
      processLocally = false;
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null = null;
      onerror: ((event: { error?: string }) => void) | null = null;
      onend: (() => void) | null = null;
      started = false;
      start() {
        expect(this.processLocally).toBe(true);
        this.started = true;
      }
      stop() {}
      abort() {}
      constructor() {
        createdInstances.push(this);
      }
    }
    // prototype에도 processLocally 존재를 명시한다(W3C Web Speech on-device 계약).
    Object.defineProperty(FakeLocalSpeechRecognition.prototype, "processLocally", {
      configurable: true,
      writable: true,
      value: false,
    });
    Object.defineProperty(globalThis, "SpeechRecognition", {
      configurable: true,
      writable: true,
      value: FakeLocalSpeechRecognition,
    });

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    const micBtn = await screen.findByTestId("command-palette-voice-mic");
    expect(micBtn.className).toContain("min-h-11");
    expect(micBtn.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      fireEvent.click(micBtn);
    });

    const lastInstance = createdInstances.at(-1);
    expect(lastInstance?.started).toBe(true);
    expect(lastInstance?.processLocally).toBe(true);
    expect(micBtn.getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      lastInstance?.onresult?.({
        results: [{ isFinal: true, 0: { transcript: "세로 스크롤 미리보기 열어줘" } }],
      });
    });

    expect(screen.getByRole("combobox").getAttribute("value")).toBe("세로 스크롤 미리보기 열어줘");
    await waitFor(() => {
      expect(screen.getByTestId("command-palette-ai-intent-vertical-scroll-preview")).toBeTruthy();
    });
  });

  it("자동화·HeadlessChrome 환경에서는 SpeechRecognition.available()을 호출하지 않고 마이크 버튼을 숨긴다", async () => {
    const availableSpy = vi.fn(async () => "available");
    class HeadlessSpeechRecognition {
      static available = availableSpy;
      processLocally = false;
      start() {}
      stop() {}
      abort() {}
    }
    Object.defineProperty(HeadlessSpeechRecognition.prototype, "processLocally", {
      configurable: true,
      writable: true,
      value: false,
    });
    Object.defineProperty(globalThis, "SpeechRecognition", {
      configurable: true,
      writable: true,
      value: HeadlessSpeechRecognition,
    });
    const originalWebdriver = Object.getOwnPropertyDescriptor(window.navigator, "webdriver");
    Object.defineProperty(window.navigator, "webdriver", {
      configurable: true,
      get: () => true,
    });

    try {
      render(<CommandPalette open onOpenChange={vi.fn()} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(availableSpy).not.toHaveBeenCalled();
      expect(screen.queryByTestId("command-palette-voice-mic")).toBeNull();
    } finally {
      if (originalWebdriver) {
        Object.defineProperty(window.navigator, "webdriver", originalWebdriver);
      } else {
        Reflect.deleteProperty(window.navigator, "webdriver");
      }
    }
  });
});
