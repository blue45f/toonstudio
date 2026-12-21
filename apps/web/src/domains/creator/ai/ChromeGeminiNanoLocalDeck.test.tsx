// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChromeGeminiNanoLocalDeck } from "./ChromeGeminiNanoLocalDeck";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

const MANAGED_GLOBALS = ["LanguageModel", "Translator", "Summarizer", "Rewriter", "ai"] as const;
const BANNED_HYPE_RE = /혁신적|압도적|완벽한|마법 같은|초격차|무제한 무료|극대화|차세대|독보적|패러다임|하는 것을 가능하게|직관적인 경험을 제공|원활한 워크플로우/u;

function clearChromeGlobals(): void {
  for (const key of MANAGED_GLOBALS) {
    Reflect.deleteProperty(globalThis, key);
  }
}

beforeEach(() => {
  copyTextMock.mockReset();
  copyTextMock.mockResolvedValue(true);
  clearChromeGlobals();
});

afterEach(() => {
  cleanup();
  clearChromeGlobals();
  vi.restoreAllMocks();
});

describe("ChromeGeminiNanoLocalDeck", () => {
  it("Calm 토큰·접근성(min-h-11, keep-all)·금지어 0건·저장소/네트워크 0건·이미지 오류 숨김을 지킨다", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<ChromeGeminiNanoLocalDeck />);

    const deck = screen.getByTestId("chrome-gemini-nano-deck");
    expect(deck.getAttribute("id")).toBe("chrome-gemini-nano");
    expect(deck.className).toContain("[word-break:keep-all]");
    expect(deck.textContent).not.toMatch(BANNED_HYPE_RE);

    await waitFor(() => {
      expect(screen.getByTestId("chrome-nano-capability-badge").textContent).toContain("이 브라우저 미지원 · 로컬 규칙 폴백");
    });

    for (const button of within(deck).getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }

    // 에디토리얼 썸네일 로딩 실패 시 깨진 이미지를 숨긴다.
    const thumb = screen.getByTestId("chrome-nano-editorial-thumb");
    fireEvent.error(thumb);
    expect(screen.queryByTestId("chrome-nano-editorial-thumb")).toBeNull();

    // 플래그 가이드는 기본 접힘 상태이며, 펼친 뒤 복사 버튼이 동작한다.
    const flagsGuide = screen.getByTestId("chrome-nano-flags-guide");
    expect(flagsGuide.hasAttribute("open")).toBe(false);
    flagsGuide.setAttribute("open", "");
    fireEvent.click(screen.getByTestId("chrome-nano-copy-flag-optimization-guide"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledWith("chrome://flags/#optimization-guide-on-device-model"));

    fireEvent.click(screen.getByTestId("chrome-nano-copy-flag-prompt-api"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledWith("chrome://flags/#prompt-api-for-gemini-nano"));

    expect(setItemSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("미지원 환경에서 3개 탭 실행 시 로컬 규칙 폴백을 정직하게 표시하고 기계 번역을 꾸미지 않는다", async () => {
    render(<ChromeGeminiNanoLocalDeck />);

    // 1) 말풍선 3톤 압축
    fireEvent.click(screen.getByTestId("chrome-nano-sample-btn"));
    fireEvent.click(screen.getByTestId("chrome-nano-run-btn"));
    await waitFor(() => expect(screen.getByTestId("chrome-nano-result").getAttribute("data-engine")).toBe("local-deterministic-fallback"));
    expect(screen.getByTestId("chrome-nano-variant-short-breath")).toBeTruthy();
    expect(screen.getByTestId("chrome-nano-variant-natural-dialogue")).toBeTruthy();
    expect(screen.getByTestId("chrome-nano-variant-emotional-beat")).toBeTruthy();

    // 2) 온디바이스 식자 번역 -> 기계 번역 미수행 안내
    fireEvent.click(screen.getByTestId("chrome-nano-tab-translate"));
    fireEvent.click(screen.getByTestId("chrome-nano-lang-ja"));
    fireEvent.click(screen.getByTestId("chrome-nano-run-btn"));
    await waitFor(() => expect(screen.getByTestId("chrome-nano-translation-prep")).toBeTruthy());
    expect(screen.getByTestId("chrome-nano-translation-prep").textContent).toContain("기계 번역 미수행");
    expect(screen.queryByTestId("chrome-nano-translated-output")).toBeNull();

    // 3) 회차 한 줄 예고 요약
    fireEvent.click(screen.getByTestId("chrome-nano-tab-logline"));
    fireEvent.click(screen.getByTestId("chrome-nano-run-btn"));
    await waitFor(() => expect(screen.getByTestId("chrome-nano-logline-output")).toBeTruthy());
    expect(screen.getByTestId("chrome-nano-result").getAttribute("data-engine")).toBe("local-deterministic-fallback");
  });

  it("Chrome Built-in AI 전역이 감지되면 온디바이스 Gemini Nano 배지와 실제 실행 결과를 표시한다", async () => {
    const destroyPrompt = vi.fn();
    const destroyTranslator = vi.fn();
    Object.defineProperty(globalThis, "LanguageModel", {
      configurable: true,
      writable: true,
      value: {
        availability: vi.fn(async () => "available"),
        create: vi.fn(async () => ({
          prompt: vi.fn(async () =>
            JSON.stringify({
              shortBreath: "지금 열쇠 찾아!",
              naturalDialogue: "옥상 문 잠기기 전에\n열쇠를 되찾아야 해.",
              emotionalBeat: "늦기 전에…\n열쇠부터 찾아!",
            }),
          ),
          destroy: destroyPrompt,
        })),
      },
    });
    Object.defineProperty(globalThis, "Translator", {
      configurable: true,
      writable: true,
      value: {
        availability: vi.fn(async () => "available"),
        create: vi.fn(async () => ({
          translate: vi.fn(async () => "The rooftop door is locked!"),
          destroy: destroyTranslator,
        })),
      },
    });

    render(<ChromeGeminiNanoLocalDeck />);

    await waitFor(() => {
      expect(screen.getByTestId("chrome-nano-capability-badge").textContent).toContain("온디바이스 Gemini Nano 사용 가능 · ₩0");
    });

    fireEvent.click(screen.getByTestId("chrome-nano-run-btn"));
    await waitFor(() => expect(screen.getByTestId("chrome-nano-result").getAttribute("data-engine")).toBe("chrome-gemini-nano"));
    expect(screen.getByTestId("chrome-nano-variant-short-breath").textContent).toContain("지금 열쇠 찾아!");
    expect(destroyPrompt).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("chrome-nano-tab-translate"));
    fireEvent.click(screen.getByTestId("chrome-nano-run-btn"));
    await waitFor(() => expect(screen.getByTestId("chrome-nano-translated-output")).toBeTruthy());
    expect(screen.getByTestId("chrome-nano-translated-output").textContent).toContain("The rooftop door is locked!");
    expect(destroyTranslator).toHaveBeenCalledTimes(1);
  });
});
