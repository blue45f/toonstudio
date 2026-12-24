import { afterEach, describe, expect, it, vi } from "vitest";

import {
  compressDialogueForMobileBalloon,
  probeChromeGeminiNanoCapabilities,
  summarizeEpisodeLoglineOnDevice,
  translateBalloonOnDevice,
} from "./chrome-builtin-gemini-nano";
import { generativeAiOffRuleNotice, setGenerativeAiOn } from "./generative-ai-switch";

const MANAGED_GLOBALS = ["LanguageModel", "Translator", "Summarizer", "Rewriter", "ai"] as const;

function setChromeGlobal(key: (typeof MANAGED_GLOBALS)[number], value: unknown): void {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}

function clearChromeGlobals(): void {
  for (const key of MANAGED_GLOBALS) {
    Reflect.deleteProperty(globalThis, key);
  }
}

afterEach(() => {
  clearChromeGlobals();
  vi.restoreAllMocks();
});

describe("chrome-builtin-gemini-nano", () => {
  it("Chrome Built-in AI 전역이 없을 때 예외 없이 unavailable을 반환하고 fetch·저장소 호출 0건을 지킨다", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const caps = await probeChromeGeminiNanoCapabilities();

    expect(caps.prompt).toBe("unavailable");
    expect(caps.translator).toBe("unavailable");
    expect(caps.summarizer).toBe("unavailable");
    expect(caps.rewriter).toBe("unavailable");
    expect(caps.overallStatus).toBe("unavailable");
    expect(caps.zeroCostOffline).toBe(true);
    expect(caps.legacyAiFallbackDetected).toBe(false);
    expect(caps.browserHintKo).toContain("₩0");
    expect(caps.browserHintEn).toContain("zero cost");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("Chrome 138+ 전역과 레거시 globalThis.ai.languageModel 가용성을 정확히 감지한다", async () => {
    setChromeGlobal("LanguageModel", { availability: vi.fn(async () => "available") });
    setChromeGlobal("Translator", { availability: vi.fn(async () => "downloadable") });
    setChromeGlobal("Summarizer", { availability: vi.fn(async () => "downloading") });
    setChromeGlobal("Rewriter", { availability: vi.fn(async () => "unavailable") });

    const modern = await probeChromeGeminiNanoCapabilities();
    expect(modern.prompt).toBe("available");
    expect(modern.translator).toBe("downloadable");
    expect(modern.summarizer).toBe("downloading");
    expect(modern.rewriter).toBe("unavailable");
    expect(modern.overallStatus).toBe("available");
    expect(modern.legacyAiFallbackDetected).toBe(false);

    clearChromeGlobals();
    setChromeGlobal("ai", {
      languageModel: { capabilities: vi.fn(async () => ({ available: "readily" })) },
    });

    const legacy = await probeChromeGeminiNanoCapabilities();
    expect(legacy.prompt).toBe("available");
    expect(legacy.overallStatus).toBe("available");
    expect(legacy.legacyAiFallbackDetected).toBe(true);
  });

  it("compressDialogueForMobileBalloon은 LanguageModel(responseConstraint)과 진행률·세션 해제를 처리한다", async () => {
    const destroy = vi.fn();
    const prompt = vi.fn(async (_input: string, opts?: { responseConstraint?: unknown }) => {
      expect(opts?.responseConstraint).toBeTruthy();
      return JSON.stringify({
        shortBreath: "지금 열쇠 찾아야 해!",
        naturalDialogue: "옥상 문 잠기기 전에\n열쇠를 꼭 되찾아야 해.",
        emotionalBeat: "늦으면 끝이야…\n당장 열쇠 찾아!",
      });
    });

    setChromeGlobal("LanguageModel", {
      availability: vi.fn(async () => "downloadable"),
      create: vi.fn(async (opts?: { monitor?: (target: { addEventListener: (t: string, fn: (e: { loaded: number; total: number }) => void) => void }) => void }) => {
        opts?.monitor?.({
          addEventListener: (_type, listener) => {
            listener({ loaded: 50, total: 100 });
            listener({ loaded: 100, total: 100 });
          },
        });
        return { prompt, destroy };
      }),
    });

    const progress: number[] = [];
    const result = await compressDialogueForMobileBalloon(
      "지금 옥상 문이 잠기기 전에 열쇠를 되찾지 못하면 아무도 못 나가!",
      { onDownloadProgress: (percent) => progress.push(percent) },
    );

    expect(result.ok).toBe(true);
    expect(result.engineUsed).toBe("chrome-gemini-nano");
    expect(result.variants.map((v) => v.labelKo)).toEqual(["짧은 호흡 18자", "자연스러운 대화 28자", "감정 강조"]);
    expect(result.variants[0].text).toBe("지금 열쇠 찾아야 해!");
    expect(progress).toEqual([50, 100]);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("compressDialogueForMobileBalloon은 Rewriter와 결정론 폴백에서도 세션을 정리하고 3톤을 반환한다", async () => {
    const rewriterDestroy = vi.fn();
    setChromeGlobal("Rewriter", {
      availability: vi.fn(async () => "available"),
      create: vi.fn(async () => ({
        rewrite: vi.fn(async () => "문 잠기기 전에 열쇠부터 찾아야 해!"),
        destroy: rewriterDestroy,
      })),
    });

    const viaRewriter = await compressDialogueForMobileBalloon("지금 옥상 문이 잠기기 전에 열쇠를 되찾아야 해.");
    expect(viaRewriter.engineUsed).toBe("chrome-gemini-nano");
    expect(rewriterDestroy).toHaveBeenCalledTimes(1);

    // LanguageModel prompt 예외 시에도 destroy가 호출되고 결정론 폴백으로 전환된다.
    clearChromeGlobals();
    const brokenDestroy = vi.fn();
    setChromeGlobal("LanguageModel", {
      availability: vi.fn(async () => "available"),
      create: vi.fn(async () => ({
        prompt: vi.fn(async () => {
          throw new Error("nano-runtime-failed");
        }),
        destroy: brokenDestroy,
      })),
    });

    const fallback = await compressDialogueForMobileBalloon(
      "지금 옥상 문이 잠기기 전에 열쇠를 되찾지 못하면, 내일 아침까지 건물에서 빠져나갈 수 없어!",
    );
    expect(brokenDestroy).toHaveBeenCalledTimes(1);
    expect(fallback.engineUsed).toBe("local-deterministic-fallback");
    expect(fallback.variants).toHaveLength(3);
    expect(fallback.variants[0].charCount).toBeLessThanOrEqual(18);
    expect(fallback.variants[1].charCount).toBeLessThanOrEqual(28);
  });

  it("translateBalloonOnDevice는 Translator 사용 시 번역하고 미지원 시 translatedText=null로 정직하게 폴백한다", async () => {
    const fallback = await translateBalloonOnDevice("해원: \"옥상 문이 잠겼어! '블랙 린넨' 열쇠를 찾아야 해.\"", "en");
    expect(fallback.ok).toBe(true);
    expect(fallback.engineUsed).toBe("local-deterministic-fallback");
    expect(fallback.translatedText).toBeNull();
    expect(fallback.machineTranslated).toBe(false);
    expect(fallback.glossaryCandidates.length).toBeGreaterThan(0);
    expect(fallback.letteringPrepNotes.length).toBeGreaterThanOrEqual(2);
    expect(fallback.noticeKo).toContain("기계 번역은 실행하지 않았어요");

    const destroy = vi.fn();
    const create = vi.fn(async () => ({
      translate: vi.fn(async () => "The rooftop door is locked! We need the Black Linen key."),
      destroy,
    }));
    setChromeGlobal("Translator", {
      availability: vi.fn(async () => "available"),
      create,
    });

    const translated = await translateBalloonOnDevice("옥상 문이 잠겼어!", "en");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ sourceLanguage: "ko", targetLanguage: "en" }));
    expect(translated.engineUsed).toBe("chrome-gemini-nano");
    expect(translated.machineTranslated).toBe(true);
    expect(translated.translatedText).toBe("The rooftop door is locked! We need the Black Linen key.");
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("summarizeEpisodeLoglineOnDevice는 Summarizer·폴백·AbortSignal 취소를 올바르게 처리한다", async () => {
    const sampleScript = [
      "[1컷] 비 내리는 옥상 비상계단. 해원이 젖은 열쇠고리를 움켜쥔다.",
      "해원: 자정이 지나면 봉인이 닫혀. 이번엔 도망치지 않겠어.",
      "서진: 지하 보관실 기록을 확인했어. 열쇠를 바꾼 건 관리인이 아니야.",
    ].join("\n");

    const fallback = await summarizeEpisodeLoglineOnDevice(sampleScript);
    expect(fallback.engineUsed).toBe("local-deterministic-fallback");
    expect(fallback.logline.length).toBeGreaterThan(5);
    expect(fallback.keywords).toHaveLength(3);
    expect(fallback.sourceLineCount).toBe(3);

    const destroy = vi.fn();
    setChromeGlobal("Summarizer", {
      availability: vi.fn(async () => "available"),
      create: vi.fn(async () => ({
        summarize: vi.fn(async () => "자정 봉인 전 옥상 열쇠의 진짜 범인을 추적하는 해원과 서진."),
        destroy,
      })),
    });

    const viaSummarizer = await summarizeEpisodeLoglineOnDevice(sampleScript);
    expect(viaSummarizer.engineUsed).toBe("chrome-gemini-nano");
    expect(viaSummarizer.logline).toContain("옥상 열쇠");
    expect(viaSummarizer.keywords).toHaveLength(3);
    expect(destroy).toHaveBeenCalledTimes(1);

    const controller = new AbortController();
    controller.abort();
    await expect(summarizeEpisodeLoglineOnDevice(sampleScript, { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("생성형 AI를 꺼 두었을 때의 브라우저 내장 AI", () => {
  const session = { prompt: vi.fn(), rewrite: vi.fn(), translate: vi.fn(), summarize: vi.fn(), destroy: vi.fn() };
  const create = vi.fn(async (_options?: { signal?: AbortSignal }) => session);
  const useAll = () => { for (const key of ["LanguageModel", "Translator", "Summarizer", "Rewriter"] as const) setChromeGlobal(key, { availability: async () => "available", create }); };
  afterEach(() => { setGenerativeAiOn(true); create.mockClear(); });

  it("모델을 열지 않고 정해진 규칙으로 답하며, 이유를 «꺼 두어서»라고 말한다", async () => {
    useAll(); setGenerativeAiOn(false);
    const results = [
      await compressDialogueForMobileBalloon("옥상 문이 잠기기 전에 열쇠를 되찾아야 해"),
      await translateBalloonOnDevice("지금 갈게", "en"),
      await summarizeEpisodeLoglineOnDevice("주은: 문을 열어 줘."),
    ];
    expect(create).not.toHaveBeenCalled();
    for (const result of results) expect(result.engineUsed).toBe("local-deterministic-fallback");
    expect([results[0]?.noticeKo, results[2]?.noticeKo]).toEqual([generativeAiOffRuleNotice(), generativeAiOffRuleNotice()]);
    expect(results[1]).toMatchObject({ translatedText: null, machineTranslated: false, noticeKo: "생성형 AI를 꺼 두어서 번역하지 않고 식자와 용어집 준비 메모만 정리했어요." });
  });

  it("쓰는 중에 끄면 답을 기다리지 않고 규칙으로 답한다", async () => {
    useAll();
    create.mockImplementation(async (options) => ({ ...session, translate: vi.fn(() => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => { reject(options.signal?.reason); });
    })) }));
    const waiting = translateBalloonOnDevice("지금 갈게", "en");
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    setGenerativeAiOn(false);
    expect(await waiting).toMatchObject({ engineUsed: "local-deterministic-fallback", translatedText: null, noticeKo: expect.stringContaining("꺼 두어서") });
  });
});
