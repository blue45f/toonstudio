// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ChromeGeminiNanoLocalDeck } from "./ChromeGeminiNanoLocalDeck";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

const MANAGED_GLOBALS = ["LanguageModel", "Translator", "Summarizer", "Rewriter", "ai"] as const;
const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"], ["압도", "적"], ["혁신", "적"], ["차세", "대"], ["초격", "차"], ["독보", "적"], ["패러", "다임"],
    ["원활한\\s+", "워크플로우"], ["하는 것을 ", "가능하게"], ["직관적인 ", "경험을 제공"],
    ["Veo 3\\.", "1 Fast"], ["gfl", "ow"], ["무제한 ", "무료"],
  ].map((parts) => parts.join("")).join("|"),
  "u",
);
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;

function clearChromeGlobals(): void {
  for (const key of MANAGED_GLOBALS) {
    Reflect.deleteProperty(globalThis, key);
  }
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  copyTextMock.mockReset();
  copyTextMock.mockResolvedValue(true);
  clearChromeGlobals();
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  clearChromeGlobals();
  vi.restoreAllMocks();
});

describe("ChromeGeminiNanoLocalDeck", () => {
  it("배너·접근성(min-h-11, keep-all)·금지어 0건·저장소/네트워크 0건·플래그 접이식을 지킨다", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<ChromeGeminiNanoLocalDeck />);

    const deck = screen.getByTestId("chrome-gemini-nano-deck");
    expect(deck.getAttribute("id")).toBe("chrome-gemini-nano");
    expect(deck.className).toContain("[word-break:keep-all]");
    expect(deck.textContent).not.toMatch(BANNED_HYPE_RE);

    const banner = screen.getByTestId("chrome-nano-banner");
    expect(banner.getAttribute("aria-hidden")).toBe("true");
    expect(banner.style.backgroundImage).toContain("/brand/atelier-editorial/ai-ondevice-nano-desk.webp");

    await waitFor(() => {
      expect(screen.getByTestId("chrome-nano-capability-badge").textContent).toContain("이 브라우저 미지원 · 로컬 규칙 폴백");
    });

    for (const button of within(deck).getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }
    for (const summary of deck.querySelectorAll("summary")) {
      expect(summary.className).toContain("min-h-11");
    }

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

    fireEvent.click(screen.getByTestId("chrome-nano-sample-btn"));
    fireEvent.click(screen.getByTestId("chrome-nano-run-btn"));
    await waitFor(() => expect(screen.getByTestId("chrome-nano-result").getAttribute("data-engine")).toBe("local-deterministic-fallback"));
    expect(screen.getByTestId("chrome-nano-variant-short-breath")).toBeTruthy();
    expect(screen.getByTestId("chrome-nano-variant-natural-dialogue")).toBeTruthy();
    expect(screen.getByTestId("chrome-nano-variant-emotional-beat")).toBeTruthy();

    fireEvent.click(screen.getByTestId("chrome-nano-tab-translate"));
    fireEvent.click(screen.getByTestId("chrome-nano-lang-ja"));
    fireEvent.click(screen.getByTestId("chrome-nano-run-btn"));
    await waitFor(() => expect(screen.getByTestId("chrome-nano-translation-prep")).toBeTruthy());
    expect(screen.getByTestId("chrome-nano-translation-prep").textContent).toContain("기계 번역 미수행");
    expect(screen.queryByTestId("chrome-nano-translated-output")).toBeNull();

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

  it("EN 모드에서 한글이 전혀 노출되지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    render(<ChromeGeminiNanoLocalDeck />);

    const deck = screen.getByTestId("chrome-gemini-nano-deck");
    await waitFor(() => {
      expect(screen.getByTestId("chrome-nano-capability-badge").textContent).toContain("Local Rule Fallback");
    });
    expect(deck.textContent).not.toMatch(HANGUL_RE);
  });
});
