/**
 * 쉬운 웹툰 제작실 "말풍선 대사 번역" 칸 — 고른 컷 또는 모든 컷의 대사를 실제 AI로 번역해 원고에 넣는다.
 *
 * - "바꿨어요"는 원고가 실제로 받아 준 컷(onApply가 돌려준 번호)에 대해서만 말한다.
 * - 번역하지 못하면 원고를 건드리지 않고 이유와 다음 행동을 보여 준다.
 * - 번역 모듈과 서버 AI 클라이언트는 버튼을 누를 때 불러온다.
 */
import { ChevronDown, Globe, Languages, Square } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import type { EasyComicPanel } from "./easy-comic-catalog";
import type { EasyComicDialogueTranslation, EasyComicDialogueTranslator as TranslateDialogue } from "./easy-comic-dialogue-translation";
import type {
  EasyComicBubbleLocale,
  EasyComicTranslatedLine,
  EasyComicTranslationReceipt,
} from "./easy-comic-localization-and-cast-lock";

import type { AiRecoveryCode } from "@/shared/ai/ai-recovery-code";
import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface EasyComicDialogueTranslatorProps {
  readonly panels: readonly EasyComicPanel[];
  readonly selectedIndex: number;
  /** 번역문을 지금 원고에 넣고, 실제로 바뀐 컷 번호를 돌려준다. */
  readonly onApply: (lines: readonly EasyComicTranslatedLine[]) => EasyComicTranslationReceipt;
  /** 시험 주입용. 없으면 버튼을 누를 때 번역 모듈을 불러와 쓴다. */
  readonly translate?: TranslateDialogue;
}

type TranslatorState =
  | { readonly phase: "idle" | "running" | "stopped" | "same" | "stale" }
  | { readonly phase: "done"; readonly locale: EasyComicBubbleLocale; readonly receipt: EasyComicTranslationReceipt; readonly kept: number }
  | { readonly phase: "failed"; readonly panelIds: readonly string[]; readonly code: AiRecoveryCode; readonly error?: string };

const translateWithServer: TranslateDialogue = async (lines, locale, signal) =>
  (await import("./easy-comic-dialogue-translation")).translateEasyComicDialogue(lines, locale, { signal });

const BUTTON = "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg transition-colors hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none";

export function EasyComicDialogueTranslator({
  panels, selectedIndex, onApply, translate = translateWithServer,
}: EasyComicDialogueTranslatorProps) {
  const bt = useBilingual("EasyComicDialogueTranslator");
  const statusId = useId();
  const [locale, setLocale] = useState<EasyComicBubbleLocale>("en");
  const [state, setState] = useState<TranslatorState>({ phase: "idle" });
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const languages: Readonly<Record<EasyComicBubbleLocale, string>> = {
    en: bt("영어", "English"), ja: bt("일본어", "Japanese"), es: bt("스페인어", "Spanish"), ko: bt("한국어", "Korean"),
  };
  const spokenIds = panels.filter((panel) => panel.bubble.text.trim()).map((panel) => panel.id);
  const selectedId = panels[selectedIndex]?.id;
  const selectedSpoken = selectedId !== undefined && spokenIds.includes(selectedId);
  const running = state.phase === "running";

  async function run(panelIds: readonly string[]) {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ phase: "running" });
    const requested = panels.filter((panel) => panelIds.includes(panel.id) && panel.bubble.text.trim())
      .map((panel) => ({ id: panel.id, text: panel.bubble.text }));
    const result = await translate(requested, locale, controller.signal)
      .catch((): EasyComicDialogueTranslation => ({ ok: false, code: "network_error" }));
    // 멈췄거나 새 요청이 시작됐거나 칸이 닫혔으면 늦게 온 번역문은 버린다.
    if (controller.signal.aborted || controllerRef.current !== controller) return;
    controllerRef.current = null;
    if (!result.ok) {
      setState(result.code === "cancelled"
        ? { phase: "stopped" }
        : { phase: "failed", panelIds, code: result.code, ...(result.error ? { error: result.error } : {}) });
      return;
    }
    const lines = requested.flatMap((line) => {
      const translatedText = result.texts.get(line.id);
      return translatedText && translatedText !== line.text ? [{ panelId: line.id, sourceText: line.text, translatedText }] : [];
    });
    if (lines.length === 0) { setState({ phase: "same" }); return; }
    const receipt = onApply(lines);
    setState(receipt.replaced.length === 0
      ? { phase: "stale" }
      : { phase: "done", locale, receipt, kept: requested.length - receipt.replaced.length });
  }

  function stop() {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setState({ phase: "stopped" });
  }

  function doneText(done: Extract<TranslatorState, { phase: "done" }>): string {
    const { replaced, truncated } = done.receipt;
    const changed = replaced.length === 1
      ? bt("{cut}번 컷 대사를 {language}로 바꿨어요.", "Translated the dialogue in cut {cut} into {language}.").replace("{cut}", String(replaced[0]))
      : bt("{count}컷의 대사를 {language}로 바꿨어요.", "Translated the dialogue in {count} cuts into {language}.").replace("{count}", String(replaced.length));
    return [
      changed.replace("{language}", languages[done.locale]),
      bt("실행 취소를 누르면 원래 대사로 돌아가요.", "Press Undo to bring the original dialogue back."),
      done.kept > 0
        ? bt("나머지 {count}컷은 번역문이 없거나 지금 대사와 같거나 그사이 바뀌어서 그대로 뒀어요.", "Left as they were: {count}. The translation was missing or identical, or the dialogue had changed.").replace("{count}", String(done.kept))
        : "",
      truncated.length > 0
        ? bt("{cuts}번 컷은 번역문이 길어 그림에서 뒷부분이 잘려요. 대사를 줄이거나 컷을 나눠 주세요.", "Too long for the bubble: cut {cuts}. The end is cut off in the picture, so shorten the dialogue or split the cut.").replace("{cuts}", truncated.join(", "))
        : "",
    ].filter(Boolean).join(" ");
  }

  function statusText(): string {
    switch (state.phase) {
      case "running": return bt("대사를 번역하는 중이에요…", "Translating the dialogue…");
      case "stopped": return bt("번역을 멈췄어요. 대사는 그대로예요.", "Stopped translating. The dialogue is unchanged.");
      case "same": return bt("번역문이 지금 대사와 같아서 바꾸지 않았어요.", "The translation matches the current dialogue, so nothing was changed.");
      case "stale": return bt("번역하는 동안 원고가 바뀌어서 번역문을 넣지 않았어요. 지금 대사로 다시 번역해 주세요.", "The comic changed while translating, so the translation was not inserted. Translate the current dialogue again.");
      case "failed": return bt("번역하지 못했어요. 대사는 그대로예요.", "The dialogue was not translated and is unchanged.");
      case "done": return doneText(state);
      default: return "";
    }
  }

  function failureMessage(code: AiRecoveryCode, error: string | undefined): string {
    // 계정마다 보관함이 따로라, 손님이 로그인하면 지금 작품이 화면에서 사라진 것처럼 보인다. 옮기는 방법을 먼저 알린다.
    if (code === "login_required") return bt("로그인하면 무료 AI로 번역할 수 있어요. 계정마다 보관함이 달라 로그인한 뒤에는 이 작품이 안 보일 수 있어요. 먼저 JSON 저장으로 사본을 받고, 로그인한 다음 JSON 가져오기로 여세요.", "Sign in to translate with the free AI. Each account has its own library, so this comic may not appear after you sign in. Save a JSON copy first, then open it with Import JSON once you are signed in.");
    if (error) return error;
    if (code === "parse_error") return bt("AI 답에서 번역문을 찾지 못했어요. 다시 시도해 주세요.", "The AI reply had no translation in it. Try again.");
    if (code === "invalid_input") return bt("번역할 대사가 없어요. 컷에 대사를 먼저 적어 주세요.", "There is no dialogue to translate. Write some in the cut first.");
    return bt("AI에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.", "Could not reach the AI. Check your internet connection and try again.");
  }

  return (
    <details className="group/localize mt-2.5 border-t border-line/60 pt-2 [word-break:keep-all]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1.5">
          <Globe size={13} aria-hidden="true" className="text-accent" />
          <span>{bt("말풍선 대사 번역", "Translate dialogue")}</span>
        </span>
        <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open/localize:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="mt-1 space-y-2">
        <p className="text-xs leading-5 text-fg-2">
          {bt("누르면 대사를 AI 서비스로 보내요. 번역문이 원래 대사 자리에 들어가고, 실행 취소로 되돌릴 수 있어요.", "Pressing a button sends the dialogue to an AI service. The translation replaces the original line, and Undo brings it back.")}
        </p>
        <select
          aria-label={bt("번역할 언어", "Translate into")}
          value={locale}
          disabled={running}
          onChange={(event) => setLocale(event.target.value as EasyComicBubbleLocale)}
          className="min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs font-medium text-fg"
        >
          {(["en", "ja", "es", "ko"] as const).map((id) => <option key={id} value={id}>{languages[id]}</option>)}
        </select>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="easy-comic-localize-bubble-btn"
            disabled={running || !selectedSpoken}
            aria-describedby={statusId}
            onClick={() => { if (selectedId !== undefined) void run([selectedId]); }}
            className={BUTTON}
          >
            <Languages size={13} aria-hidden="true" />
            {bt("이 컷 번역", "Translate this cut")}
          </button>
          <button
            type="button"
            data-testid="easy-comic-translate-all-btn"
            disabled={running || spokenIds.length === 0}
            aria-describedby={statusId}
            onClick={() => void run(spokenIds)}
            className={BUTTON}
          >
            {bt("모든 컷 번역", "Translate all cuts")}
          </button>
          {running ? (
            <button type="button" onClick={stop} className={BUTTON}>
              <Square size={12} aria-hidden="true" />
              {bt("번역 멈추기", "Stop translating")}
            </button>
          ) : null}
        </div>
        <p id={statusId} role="status" data-testid="easy-comic-translate-status" className="min-h-4 text-xs leading-5 text-fg-2">
          {statusText()}
        </p>
        {state.phase === "failed" ? (
          <AiRecoveryNotice compact code={state.code} message={failureMessage(state.code, state.error)} onRetry={() => void run(state.panelIds)} />
        ) : null}
      </div>
    </details>
  );
}
