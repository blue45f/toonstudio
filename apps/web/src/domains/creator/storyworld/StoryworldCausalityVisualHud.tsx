import { ArrowUpRight, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StoryworldSummaryTarget = "scene" | "fact" | "character" | "issues";

export interface StoryworldCausalityVisualHudProps {
  readonly sceneCount: number;
  readonly characterCount: number;
  readonly factCount: number;
  readonly issueCount: number;
  readonly onOpen: (target: StoryworldSummaryTarget) => void;
}

function StoryworldBrief({ script, locale }: { readonly script: string; readonly locale: string }) {
  const t = useBilingual("storyworld");
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  const [state, setState] = useState<"idle" | "starting" | "playing" | "unavailable">("idle");
  const active = state === "starting" || state === "playing";

  useEffect(() => () => {
    if (current.current) {
      current.current = null;
      window.speechSynthesis.cancel();
    }
  }, []);

  function toggle() {
    const synth = window.speechSynthesis;
    if (current.current) {
      current.current = null;
      synth.cancel();
      setState("idle");
      return;
    }
    if (!synth || typeof SpeechSynthesisUtterance === "undefined" || synth.speaking || synth.pending) {
      setState("unavailable");
      return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(script);
      current.current = utterance;
      utterance.lang = locale;
      utterance.onstart = () => {
        if (current.current === utterance) setState("playing");
      };
      function finish(next: "idle" | "unavailable") {
        if (current.current !== utterance) return;
        current.current = null;
        setState(next);
      }
      utterance.onend = () => finish("idle");
      utterance.onerror = () => finish("unavailable");
      setState("starting");
      synth.speak(utterance);
    } catch {
      current.current = null;
      setState("unavailable");
    }
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      {state === "playing" && <AudioSpectrumMeter active mode="speech" size="compact" bars={7} bpm={118} />}
      <button
        type="button"
        data-testid="storyworld-causality-audio-btn"
        aria-pressed={active}
        onClick={toggle}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-sm font-semibold text-fg hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {active ? <Square size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
        {active ? t("듣기 중지", "Stop audio") : t("요약 듣기", "Listen")}
      </button>
      {state === "unavailable" && (
        <p role="status" className="m-0 basis-full text-sm leading-relaxed text-fg-2">
          {t("지금은 음성으로 읽을 수 없어요.", "Audio is unavailable right now.")} {script}
        </p>
      )}
    </div>
  );
}

export function StoryworldCausalityVisualHud({ sceneCount, characterCount, factCount, issueCount, onOpen }: StoryworldCausalityVisualHudProps) {
  const t = useBilingual("storyworld");
  const script = t(
    `장면은 ${sceneCount}개, 세계관 설정은 ${factCount}개, 등장인물은 ${characterCount}명이에요. 확인할 점은 ${issueCount}건이에요.`,
    `This story has ${sceneCount} scenes, ${factCount} facts and ${characterCount} characters. Items to review: ${issueCount}.`,
  );
  const locale = t("ko-KR", "en-US");
  const items = [
    { id: "scene", art: "story", label: t("장면", "Scenes"), count: sceneCount },
    { id: "fact", art: "popup", label: t("세계관 설정", "Facts"), count: factCount },
    { id: "character", art: "figure", label: t("등장인물", "Cast"), count: characterCount },
    { id: "issues", art: "seek", label: t("확인할 점", "To review"), count: issueCount },
  ] as const;

  return (
    <section
      data-testid="storyworld-causality-visual-hud"
      data-own-control-size=""
      aria-label={t("세계관 요약", "Story overview")}
      className="mb-4 grid min-w-0 gap-2 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-base font-semibold text-fg">{t("세계관 요약", "Story overview")}</h2>
        <StoryworldBrief key={script} script={script} locale={locale} />
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {items.map(({ id, art, label, count }) => (
          <button
            key={id}
            type="button"
            aria-label={`${label} ${count} · ${id === "issues" ? t("목록 열기", "View list") : t("편집", "Edit")}`}
            onClick={() => onOpen(id)}
            className="group min-h-11 min-w-0 overflow-hidden rounded-xl border border-line bg-panel text-left text-fg transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ScenePanel scene={art} ratio="wide" playback="hover" decorative className="w-full" />
            <span className="flex min-h-11 flex-wrap items-center gap-1.5 p-2 text-sm font-medium sm:px-3">
              <span>{label}</span>
              <strong className="text-base tabular-nums">{count}</strong>
              <ArrowUpRight size={16} aria-hidden="true" className="ml-auto shrink-0 text-fg-2 group-hover:text-accent" />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
