import { Languages, Square } from "lucide-react";
import { useId, type ReactElement } from "react";

import { glyphWidth } from "../lettering/studio-text-box-wrap";
import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { TEXT_FIELD_CLASS } from "./studio-ai-super-suite-options";
import { CONTI_TRANSLATION_LANGUAGES, type ContiTranslation, type ContiTranslationLocale } from "./use-conti-translation";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const LOCALES = Object.keys(CONTI_TRANSLATION_LANGUAGES) as ContiTranslationLocale[];

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50",
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
);

/** 콘티 대사 번역 칸 — 언어를 고르고 단추를 누르면 모든 컷의 대사와 나레이션을 번역한다. */
export function StudioContiDialogueTranslator({ translation }: { readonly translation: ContiTranslation }): ReactElement {
  const bt = useBilingual("StudioContiDialogueTranslator");
  const titleId = useId();
  const noteId = useId();
  const { locale, run, lineCount, pendingCount, requestCount } = translation;
  const running = run.phase === "running";

  function statusText(): string {
    switch (run.phase) {
      case "running":
        return bt("번역하는 중이에요… {total}줄 가운데 {done}줄을 끝냈어요.", "Translating… {done} of {total} lines done.")
          .replace("{total}", String(run.total)).replace("{done}", String(run.done));
      case "stopped":
        return bt("번역을 멈췄어요.", "Stopped translating.");
      case "failed":
        return run.received > 0
          ? bt("{received}줄은 번역했고, {missing}줄은 번역하지 못했어요.", "Translated {received} lines. {missing} lines are not translated.")
              .replace("{received}", String(run.received)).replace("{missing}", String(run.missing))
          : bt("번역하지 못했어요. 대본은 그대로예요.", "Nothing was translated. The script is unchanged.");
      case "finished":
        return [
          bt("{received}줄을 {language}로 번역했어요.", "Translated {received} lines into {language}.")
            .replace("{received}", String(run.received)).replace("{language}", bt(...CONTI_TRANSLATION_LANGUAGES[run.locale])),
          run.missing > 0
            ? bt("{missing}줄은 AI 답에 없었어요. 다시 누르면 그 줄만 보내요.", "The AI reply left out {missing}. Press again to send only those lines.").replace("{missing}", String(run.missing))
            : "",
        ].filter(Boolean).join(" ");
      default:
        return "";
    }
  }

  function failureText(failed: Extract<ContiTranslation["run"], { phase: "failed" }>): string {
    // 소셜 로그인은 화면을 새로 연다. 콘티 대본은 메모리에만 있어서 그때 사라진다.
    if (failed.code === "login_required") {
      return bt(
        "로그인하면 무료 AI로 번역할 수 있어요. 로그인하면서 화면이 새로 열리면 콘티 대본이 사라지니, 대본을 먼저 복사해 두세요.",
        "Sign in to translate with the free AI. Signing in can reload the page and clear this script, so copy it first.",
      );
    }
    if (failed.error) return failed.error;
    return failed.code === "parse_error"
      ? bt("AI 답에서 번역문을 찾지 못했어요. 다시 시도해 주세요.", "The AI reply had no translation in it. Try again.")
      : bt("AI에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.", "Could not reach the AI. Check your internet connection and try again.");
  }

  const buttonText = (
    pendingCount === 0 && lineCount > 0
      ? bt("{count}줄 다시 번역하기", "Translate {count} lines again")
      : pendingCount < lineCount
        ? bt("남은 {count}줄 번역하기", "Translate the other {count} lines")
        : lineCount === 0
          ? bt("대사 번역하기", "Translate")
          : bt("대사 {count}줄 번역하기", "Translate {count} lines")
  ).replace("{count}", String(pendingCount || lineCount));

  const note = lineCount === 0
    ? bt(
        "번역할 대사나 나레이션이 없어요. 대본에 민지: \"약속은 지켜.\"처럼 적어 주세요.",
        "There is no dialogue or narration to translate. Write a line such as Minji: \"I keep my promises.\"",
      )
    : [
        bt(
          "누르면 모든 컷의 대사와 나레이션을 AI 서비스로 보내요. 번역문은 각 컷 아래와 콘티 연출표에 들어가고, 대본은 바뀌지 않아요.",
          "Pressing the button sends the dialogue and narration of every cut to an AI service. Translations appear under each cut and in the conti sheet. The script stays as it is.",
        ),
        requestCount > 1
          ? bt("줄이 많아서 {count}번에 나눠 보내요.", "There are many lines, so they go in {count} requests.").replace("{count}", String(requestCount))
          : "",
      ].filter(Boolean).join(" ");

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1.5 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]">
      <h4 id={titleId} className="flex items-center gap-1.5 font-bold text-fg">
        <Languages size={13} className="shrink-0 text-accent" aria-hidden />
        {bt("대사 번역", "Translate dialogue")}
      </h4>
      <p id={noteId} className="leading-relaxed text-fg-2">{note}</p>
      <div className="flex flex-wrap gap-1.5">
        <select
          aria-label={bt("번역할 언어", "Translate into")}
          value={locale}
          disabled={running}
          onChange={(event) => translation.setLocale(event.target.value as ContiTranslationLocale)}
          className={cn(TEXT_FIELD_CLASS, "min-h-11 w-auto")}
        >
          {LOCALES.map((id) => <option key={id} value={id}>{bt(...CONTI_TRANSLATION_LANGUAGES[id])}</option>)}
        </select>
        <button
          type="button"
          disabled={running || lineCount === 0}
          aria-describedby={noteId}
          onClick={translation.start}
          className={cn(BUTTON, "border-accent bg-accent-soft text-accent hover:bg-raised")}
        >
          {buttonText}
        </button>
        {running ? (
          <button type="button" onClick={translation.stop} className={cn(BUTTON, "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}>
            <Square size={12} aria-hidden />
            {bt("번역 멈추기", "Stop translating")}
          </button>
        ) : null}
      </div>
      <p role="status" className="min-h-4 text-fg-2">{statusText()}</p>
      {run.phase === "failed" ? (
        <AiRecoveryNotice compact code={run.code} message={failureText(run)} onRetry={translation.start} />
      ) : null}
    </section>
  );
}

const textWidth = (text: string) => [...text].reduce((width, char) => width + glyphWidth(char, 1, 0), 0);

/** 컷의 대사나 나레이션 아래에 붙는 번역문. 번역해 두지 않은 줄이면 아무것도 보이지 않는다. */
export function ContiLineTranslation({ source, translation }: {
  readonly source: string;
  readonly translation: ContiTranslation;
}): ReactElement | null {
  const bt = useBilingual("StudioContiDialogueTranslator");
  const text = translation.translated.get(source);
  if (!text) return null;
  const growth = textWidth(text) / textWidth(source);
  return (
    <p className="border-l-2 border-line pl-2 text-fg-2">
      <span className="font-semibold">{bt(...CONTI_TRANSLATION_LANGUAGES[translation.locale])}: </span>
      <span lang={translation.locale}>{text}</span>
      {growth >= 1.2 ? (
        <span className="ml-1.5 inline-block tabular-nums text-fg-3">
          {bt("원문보다 약 {times}배 길어요", "about {times}× longer than the original").replace("{times}", growth.toFixed(1))}
        </span>
      ) : null}
    </p>
  );
}
