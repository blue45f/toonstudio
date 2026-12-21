import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "../../shared/lib/i18n-bilingual-copy";
import { cn } from "../../shared/lib/utils";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SubmissionAuditVisualBar", ko, en);

export interface SubmissionAuditSegment {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly tone: "good" | "warn" | "bad" | "muted";
}

export interface SubmissionAuditVisualBarProps {
  readonly title: string;
  readonly segments: readonly SubmissionAuditSegment[];
  readonly alertActive?: boolean;
  readonly className?: string;
}

const TONE_FILL: Readonly<Record<SubmissionAuditSegment["tone"], string>> = {
  good: "var(--color-good)",
  warn: "var(--color-warn)",
  bad: "var(--color-bad)",
  muted: "var(--color-fg-3)",
};

const TONE_DOT: Readonly<Record<SubmissionAuditSegment["tone"], string>> = {
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  muted: "bg-fg-3",
};

function playAuditVerificationTone(alertActive: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = alertActive ? [392.0, 329.63] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = alertActive ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.075);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.075 + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.075 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 460);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

/**
 * Pure div + SVG + procedural audio/speech verification strip.
 * Avoids <ul>/<li>, <img>, <h1>/<h2>, and role="status" so strict host board
 * structural queries remain 100% isolated.
 */
export function SubmissionAuditVisualBar({
  title,
  segments,
  alertActive = false,
  className,
}: SubmissionAuditVisualBarProps) {
  useBilingualI18nRevision();
  const [speaking, setSpeaking] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const totalCount = segments.reduce((acc, item) => acc + Math.max(0, item.count), 0);
  const denom = Math.max(1, totalCount);

  const handleAuditAudio = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (speaking) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setSpeaking(false);
      return;
    }

    playAuditVerificationTone(alertActive);
    setSpeaking(true);

    const summaryLine = segments.map((s) => `${s.label} ${s.count}`).join(", ");
    const script = `${title}: ${summaryLine}`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.rate = 1.04;
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4200);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 900);
  };

  let cursorX = 0;

  return (
    <div
      data-testid="submission-audit-visual-bar"
      className={cn("my-3 rounded-2xl border border-line bg-card/85 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-fg">{title}</span>
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-flex h-4 items-end gap-0.5">
            {[5, 12, 16, 10, 14].map((h, idx) => (
              <span
                key={idx}
                className={cn(
                  "w-1 rounded-full transition-colors motion-reduce:transition-none",
                  speaking ? (alertActive ? "bg-warn" : "bg-good") : "bg-fg-3/45",
                )}
                style={{ height: `${speaking ? h : Math.max(4, Math.round(h * 0.55))}px` }}
              />
            ))}
          </span>
          <button
            type="button"
            data-testid="submission-audit-audio-btn"
            aria-pressed={speaking}
            onClick={handleAuditAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? bi("브리핑 정지", "Stop brief")
              : bi("점검 요약 듣기", "Audit brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {totalCount === 0 ? (
          <rect x={0} y={0} width={360} height={12} fill="var(--color-line)" />
        ) : (
          segments.map((seg) => {
            if (seg.count <= 0) return null;
            const width = (seg.count / denom) * 360;
            const x = cursorX;
            cursorX += width;
            return (
              <rect
                key={seg.id}
                x={x}
                y={0}
                width={Math.max(4, width)}
                height={12}
                fill={TONE_FILL[seg.tone]}
              />
            );
          })
        )}
      </svg>

      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <span key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", TONE_DOT[seg.tone])} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
