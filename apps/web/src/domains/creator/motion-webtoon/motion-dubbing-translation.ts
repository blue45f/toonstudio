import { assertGenerativeAiOn, generativeAiOffSignal } from "@/shared/ai/generative-ai-switch";

import type { BrowserBuiltInAiGlobal } from "../free-ai-edge-optimizer/browser-ondevice-ai-probe";
import type { DubbingLocale } from "./motion-interactive-catalog";

export type DubbingTarget = Exclude<DubbingLocale, "ko">;
export interface TranslatedLine {
  readonly cueId: string;
  readonly sourceText: string;
  readonly text: string;
}
export type DubbingTranslations = Partial<Record<DubbingTarget, readonly TranslatedLine[]>>;

// WebVTT와 SRT에는 한 큐당 한 줄의 일반 텍스트만 전달한다.
export function checkedDubbingLine(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 4096
      || /[\p{Cc}\u2028\u2029<>]/u.test(value)) {
    throw new Error("자막으로 사용할 수 없는 번역문이에요.");
  }
  return value.trim();
}

/** 사용자 동작 안에서 언어팩을 열고 한국어 원문만 순차 번역한다. 부분 결과는 반환하지 않는다. */
export async function translateDubbingCues(
  cues: readonly Pick<TranslatedLine, "cueId" | "sourceText">[], targetLanguage: DubbingTarget, caller: AbortSignal,
): Promise<readonly TranslatedLine[]> {
  caller.throwIfAborted();
  assertGenerativeAiOn();
  const signal = generativeAiOffSignal(caller);
  const { Translator } = globalThis as BrowserBuiltInAiGlobal;
  if (typeof Translator?.create !== "function" || cues.length === 0) {
    throw new Error("기기 번역을 시작할 수 없어요.");
  }
  const session = await Translator.create({ sourceLanguage: "ko", targetLanguage, signal });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    session.destroy?.();
  };
  signal.addEventListener("abort", close, { once: true });
  try {
    const lines: TranslatedLine[] = [];
    for (const { cueId, sourceText } of cues) {
      signal.throwIfAborted();
      const text = await session.translate(sourceText, { signal });
      signal.throwIfAborted();
      lines.push({ cueId, sourceText, text: checkedDubbingLine(text) });
    }
    return lines;
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
}
