import { Square, Volume2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { buttonClass } from "@/shared/components/ui/button-utils";

const LANG_TO_BCP47: Readonly<Record<string, string>> = {
  ko: "ko-KR",
  en: "en-US",
  ja: "ja-JP",
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  es: "es-ES",
  fr: "fr-FR",
  de: "de-DE",
};

export function StoryToolEmptyVisualPipeline({ isKo }: { readonly isKo: boolean }) {
  const steps = isKo
    ? ["1. 도구 · 언어", "2. 줄거리 입력", "3. 대본 · 컷 변환"]
    : ["1. Tool & Lang", "2. Brief Input", "3. Script & Panels"];

  return (
    <div
      data-testid="story-tool-empty-visual-pipeline"
      aria-hidden="true"
      className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-raised/55 p-3"
    >
      <svg viewBox="0 0 132 32" fill="none" className="h-8 w-32 shrink-0 text-fg">
        <rect x="3" y="6" width="28" height="20" rx="5" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
        <line x1="8" y1="13" x2="25" y2="13" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.3" strokeLinecap="round" />
        <line x1="8" y1="19" x2="20" y2="19" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.3" strokeLinecap="round" />
        <path d="M 36 16 H 47 M 44 13 L 48 16 L 44 19" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="64" cy="16" r="10" fill="var(--color-accent)" fillOpacity="0.14" stroke="var(--color-accent)" strokeWidth="1.4" />
        <circle cx="64" cy="16" r="3" fill="var(--color-accent)" />
        <path d="M 79 16 H 90 M 87 13 L 91 16 L 87 19" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="96" y="5" width="14" height="22" rx="2.5" fill="var(--color-accent)" fillOpacity="0.16" stroke="var(--color-accent)" strokeWidth="1.3" />
        <rect x="114" y="5" width="14" height="22" rx="2.5" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
      </svg>
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-fg-2">
        {steps.map((step, index) => (
          <span key={step} className="inline-flex items-center gap-1.5">
            {index > 0 ? <span className="text-fg-3">→</span> : null}
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5">{step}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function StoryDraftVisualMeter({
  text,
  limit,
  isKo,
}: {
  readonly text: string;
  readonly limit: number;
  readonly isKo: boolean;
}) {
  const stats = useMemo(() => {
    const lines = text
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean);
    let dialogueLines = 0;
    let panelBreaks = 0;
    for (const line of lines) {
      if (/^(?:page|panel|cut|scene|컷|장면|페이지)\s*\d+/iu.test(line) || /^\[.*\]$/u.test(line)) {
        panelBreaks += 1;
      } else if (/[:：]/u.test(line) || /["“”'‘’「」『』]/u.test(line)) {
        dialogueLines += 1;
      }
    }
    const narrativeLines = Math.max(0, lines.length - dialogueLines - panelBreaks);
    const totalContent = Math.max(1, dialogueLines + narrativeLines);
    const dialoguePct = Math.round((dialogueLines / totalContent) * 100);
    const budgetPct = Math.min(100, Math.round((text.length / Math.max(1, limit)) * 100));
    return { dialogueLines, narrativeLines, panelBreaks, dialoguePct, budgetPct };
  }, [limit, text]);

  return (
    <div
      data-testid="story-draft-visual-meter"
      aria-hidden="true"
      className="space-y-2 rounded-xl bg-raised/60 px-3 py-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-semibold text-fg-2">
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-accent" />
            {isKo ? `대사 ${stats.dialoguePct}%` : `Dialogue ${stats.dialoguePct}%`}
          </span>
          <span className="inline-flex items-center gap-1 text-fg-3">
            <span className="size-2 rounded-full bg-fg-3/50" />
            {isKo ? `지문 ${100 - stats.dialoguePct}%` : `Direction ${100 - stats.dialoguePct}%`}
          </span>
          {stats.panelBreaks > 0 ? (
            <span className="rounded-full bg-card px-2 py-0.5 font-mono text-[11px] text-accent">
              {isKo ? `컷·장면 ${stats.panelBreaks}` : `${stats.panelBreaks} panels`}
            </span>
          ) : null}
        </div>
        <span className="numeral font-mono text-[11px] text-fg-3">
          {text.length.toLocaleString()} / {limit.toLocaleString()} ({stats.budgetPct}%)
        </span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-line/70">
        <div
          style={{ width: `${stats.dialoguePct}%` }}
          className="h-full bg-accent transition-[width] duration-200 motion-reduce:transition-none"
        />
      </div>
    </div>
  );
}

export function StoryDraftVoiceAuditionButton({
  text,
  language,
  disabled,
  isKo,
}: {
  readonly text: string;
  readonly language: string;
  readonly disabled: boolean;
  readonly isKo: boolean;
}) {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const toggleSpeak = () => {
    if (speaking) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setSpeaking(false);
      return;
    }
    const sample = text.trim().slice(0, 420);
    if (!sample) return;
    if (
      typeof window === "undefined"
      || !("speechSynthesis" in window)
      || typeof SpeechSynthesisUtterance === "undefined"
    ) {
      setSpeaking(true);
      window.setTimeout(() => setSpeaking(false), 800);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(sample);
    utterance.lang = LANG_TO_BCP47[language] ?? (isKo ? "ko-KR" : "en-US");
    utterance.rate = 0.98;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <button
      type="button"
      data-testid="story-draft-voice-audition-btn"
      disabled={disabled || !text.trim()}
      aria-pressed={speaking}
      onClick={toggleSpeak}
      className={buttonClass({
        variant: "outline",
        className: "h-auto min-h-11 gap-2 whitespace-normal px-3 py-2",
      })}
    >
      {speaking ? <Square size={14} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
      <span>{isKo ? (speaking ? "낭독 정지" : "대본 음성 리허설") : (speaking ? "Stop reading" : "Table-read audio")}</span>
      {speaking ? <AudioSpectrumMeter active bpm={112} bars={5} mode="speech" size="compact" /> : null}
    </button>
  );
}
