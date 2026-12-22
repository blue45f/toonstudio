/**
 * 콘티 대사 번역 — 단추를 누를 때 모든 컷의 대사와 나레이션을 실제 AI로 번역한다.
 *
 * - 번역문을 원문 글자에 묶어 기억한다. 대본을 고치면 그 줄 번역만 사라지고, 컷 순서를 바꿔도 번역이 따라간다.
 *   다시 누르면 아직 번역하지 않은 줄만 보낸다.
 * - 대본에는 쓰지 않는다. 화면과 콘티 연출표에만 보여 준다.
 * - 번역하지 못한 줄은 비워 두고 이유를 알린다. 번역문을 지어내지 않는다.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { createOpenDocumentState } from "./open-document-state";

import type { EasyComicDialogueTranslation } from "../easy-comic/easy-comic-dialogue-translation";
import type { StoryboardCutPlan } from "./studio-ai-storyboard-director";
import type { AiRecoveryCode } from "@/shared/ai/ai-recovery-code";

export type ContiTranslationLocale = "en" | "ja" | "es";

export const CONTI_TRANSLATION_LANGUAGES: Readonly<Record<ContiTranslationLocale, readonly [ko: string, en: string]>> = {
  en: ["영어", "English"],
  ja: ["일본어", "Japanese"],
  es: ["스페인어", "Spanish"],
};

export type ContiTranslationRun =
  | { readonly phase: "idle" | "stopped" }
  | { readonly phase: "running"; readonly done: number; readonly total: number }
  /** `missing`은 AI 답에 없던 줄 수. */
  | { readonly phase: "finished"; readonly locale: ContiTranslationLocale; readonly received: number; readonly missing: number }
  | { readonly phase: "failed"; readonly received: number; readonly missing: number; readonly code: AiRecoveryCode; readonly error?: string };

export interface ContiTranslation {
  readonly locale: ContiTranslationLocale;
  readonly setLocale: (next: ContiTranslationLocale) => void;
  readonly run: ContiTranslationRun;
  readonly lineCount: number;
  /** 고른 언어로 아직 번역하지 않은 줄 수. */
  readonly pendingCount: number;
  /** 단추를 누르면 보낼 요청 수. */
  readonly requestCount: number;
  readonly start: () => void;
  readonly stop: () => void;
  /** 고른 언어로 번역해 둔 글. 원문 → 번역문. */
  readonly translated: ReadonlyMap<string, string>;
}

type SavedTranslations = Readonly<Record<ContiTranslationLocale, ReadonlyMap<string, string>>>;
const useSavedTranslations = createOpenDocumentState<SavedTranslations>();

/** 답이 출력 한도에서 잘리지 않게 한 요청에 담는 양. 원고 번역과 같은 한도다. */
const MAX_LINES = 40;
const MAX_CHARS = 6_000;

function splitIntoRequests(lines: readonly string[]): readonly (readonly string[])[] {
  const requests: string[][] = [];
  let chars = 0;
  for (const line of lines) {
    const last = requests.at(-1);
    if (last && last.length < MAX_LINES && chars + line.length <= MAX_CHARS) {
      last.push(line);
      chars += line.length;
    } else {
      requests.push([line]);
      chars = line.length;
    }
  }
  return requests;
}

async function translateLines(lines: readonly string[], locale: ContiTranslationLocale, signal: AbortSignal): Promise<EasyComicDialogueTranslation> {
  try {
    const { translateEasyComicDialogue } = await import("../easy-comic/easy-comic-dialogue-translation");
    return await translateEasyComicDialogue(lines.map((text) => ({ id: text, text })), locale, { signal });
  } catch {
    return { ok: false, code: "network_error" };
  }
}

export function useContiTranslation(cuts: readonly StoryboardCutPlan[], serialLocale: "ko" | ContiTranslationLocale): ContiTranslation {
  const [saved, update] = useSavedTranslations(() => ({ en: new Map(), ja: new Map(), es: new Map() }));
  const [chosen, setChosen] = useState<ContiTranslationLocale | null>(null);
  const [run, setRun] = useState<ContiTranslationRun>({ phase: "idle" });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const locale = chosen ?? (serialLocale === "ko" ? "en" : serialLocale);
  const translated = saved[locale];
  // 같은 문장이 여러 컷에 나오면 한 번만 보낸다.
  const lines = useMemo(
    () => [...new Set(cuts.flatMap((cut) => [cut.dialogue, cut.narration]).filter((text): text is string => Boolean(text?.trim())))],
    [cuts],
  );
  const pending = lines.filter((line) => !translated.has(line));
  const requested = pending.length > 0 ? pending : lines;
  const requests = splitIntoRequests(requested);

  async function start() {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    let done = 0;
    let received = 0;
    for (const request of requests) {
      setRun({ phase: "running", done, total: requested.length });
      const result = await translateLines(request, locale, current.signal);
      // 멈췄거나 창이 닫혔거나 새로 시작했으면 늦게 온 답은 버린다. 앞서 받은 묶음은 이미 남겨 두었다.
      if (current.signal.aborted) return;
      if (!result.ok) {
        if (result.code === "cancelled") return;
        setRun({ phase: "failed", received, missing: requested.length - received, code: result.code, ...(result.error ? { error: result.error } : {}) });
        return;
      }
      done += request.length;
      received += result.texts.size;
      update((previous) => ({ ...previous, [locale]: new Map([...previous[locale], ...result.texts]) }));
    }
    setRun({ phase: "finished", locale, received, missing: requested.length - received });
  }

  return {
    locale,
    setLocale: (next) => { setChosen(next); setRun({ phase: "idle" }); },
    run,
    lineCount: lines.length,
    pendingCount: pending.length,
    requestCount: requests.length,
    start: () => { void start(); },
    stop: () => { controller.current?.abort(); setRun({ phase: "stopped" }); },
    translated,
  };
}
