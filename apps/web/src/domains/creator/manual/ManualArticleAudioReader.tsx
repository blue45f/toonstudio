import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { ManualArticle } from "./studio-manual-data";

export interface ManualArticleAudioReaderProps {
  readonly article: ManualArticle;
  readonly completedStepCount: number;
  readonly totalSteps: number;
  readonly doneSteps: Readonly<Record<string, boolean>>;
  readonly minutes: number;
}

const RING_R = 16;
const RING_CIRC = 2 * Math.PI * RING_R;

function playGuideCueTone(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 450);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

function nextPendingStepText(
  article: ManualArticle,
  doneSteps: Readonly<Record<string, boolean>>,
): string | null {
  for (const section of article.sections) {
    const steps = section.steps ?? [];
    for (let idx = 0; idx < steps.length; idx += 1) {
      if (!doneSteps[`${section.id}:${idx}`]) {
        return `${section.title}, ${idx + 1}. ${steps[idx]}`;
      }
    }
  }
  return null;
}

export function ManualArticleAudioReader({
  article,
  completedStepCount,
  totalSteps,
  doneSteps,
  minutes,
}: ManualArticleAudioReaderProps) {
  const bt = useBilingual("ManualArticleAudioReader");
  const lang = useI18n((s) => s.lang);
  const [reading, setReading] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setReading(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, [article.id]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const progressRatio = totalSteps > 0 ? Math.min(1, Math.max(0, completedStepCount / totalSteps)) : 0;
  const ringOffset = RING_CIRC * (1 - progressRatio);
  const pctLabel = totalSteps > 0 ? `${Math.round(progressRatio * 100)}%` : `${minutes}m`;

  const handleToggleVoice = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (reading) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setReading(false);
      return;
    }

    playGuideCueTone();
    setPulseKey((prev) => prev + 1);

    const pendingStep = nextPendingStepText(article, doneSteps);
    const script = pendingStep
      ? `${article.title}. ${article.summary} ${pendingStep}`
      : `${article.title}. ${article.summary}`;

    if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(script);
        utterance.lang = "ko-KR";
        utterance.rate = 1.03;
        utterance.onend = () => setReading(false);
        utterance.onerror = () => setReading(false);
        setReading(true);
        window.speechSynthesis.speak(utterance);
        timerRef.current = window.setTimeout(() => setReading(false), 9000);
        return;
      } catch {
        // 폴백
      }
    }

    setReading(true);
    timerRef.current = window.setTimeout(() => setReading(false), 650);
  };

  return (
    <div
      data-testid="manual-article-audio-reader"
      className="manual-no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-3.5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="relative grid size-11 shrink-0 place-items-center">
          <svg
            viewBox="0 0 40 40"
            className="size-11 -rotate-90"
            role="img"
            aria-label={bt(`단계 완료율 ${pctLabel}`, `Step completion ${pctLabel}`)}
          >
            <circle cx="20" cy="20" r={RING_R} fill="none" stroke="var(--color-line)" strokeWidth="3.5" />
            <circle
              cx="20"
              cy="20"
              r={RING_R}
              fill="none"
              stroke={progressRatio >= 1 ? "var(--color-good)" : "var(--color-accent)"}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={RING_CIRC}
              strokeDashoffset={totalSteps > 0 ? ringOffset : RING_CIRC * 0.65}
            />
          </svg>
          <span className="absolute font-mono text-[11px] font-bold tabular-nums text-fg">
            {pctLabel}
          </span>
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-fg">
            {totalSteps > 0
              ? bt(`실습 진행도 · ${completedStepCount}/${totalSteps} 완료`, `Hands-on progress · ${completedStepCount}/${totalSteps} done`)
              : bt(`핵심 요약 · 약 ${minutes}분 분량`, `Quick walkthrough · ${minutes} min`)}
          </p>
          <p className="mt-0.5 truncate text-xs text-fg-3">
            {lang.startsWith("en")
              ? "Listen hands-free while drawing on your canvas."
              : "캔버스에서 손을 떼지 않고 다음 단계를 음성으로 들을 수 있어요."}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <AudioSpectrumMeter
          active={reading}
          pulseKey={pulseKey}
          bpm={110}
          bars={7}
          mode="speech"
          size="compact"
        />
        <button
          type="button"
          data-testid="manual-article-voice-btn"
          aria-pressed={reading}
          onClick={handleToggleVoice}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          {reading ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
          {reading
            ? bt("낭독 정지", "Stop guide")
            : bt("음성으로 따라하기", "Hands-free voice guide")}
        </button>
      </div>
    </div>
  );
}
