import { Activity, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "./AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

export type SurfaceTelemetryTone = "good" | "accent" | "cool" | "warn" | "muted";

export interface SurfaceTelemetrySegment {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly unit?: string;
  readonly tone?: SurfaceTelemetryTone;
}

export interface SurfaceTelemetryAudioHudProps {
  readonly title: string;
  readonly segments: readonly SurfaceTelemetrySegment[];
  readonly locale?: "ko" | "en";
  readonly summaryBadge?: string;
  readonly speechText?: string;
  readonly ariaLabel?: string;
  readonly briefLabel?: string;
  readonly stopLabel?: string;
  readonly testId?: string;
  readonly audioButtonTestId?: string;
  readonly className?: string;
}

const TONE_FILL: Readonly<Record<SurfaceTelemetryTone, string>> = {
  good: "var(--color-good)",
  accent: "var(--color-accent)",
  cool: "var(--color-cool, var(--color-accent))",
  warn: "var(--color-warn)",
  muted: "var(--color-fg-3)",
};

const TONE_DOT: Readonly<Record<SurfaceTelemetryTone, string>> = {
  good: "bg-good",
  accent: "bg-accent",
  cool: "bg-[var(--color-cool,var(--color-accent))]",
  warn: "bg-warn",
  muted: "bg-fg-3",
};

function safeMetric(raw: number): number {
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
}

function playTelemetryChord(hasWarn: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasWarn ? [440, 554.37, 659.25] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.042, now + idx * 0.06 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.155);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.175);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 440);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function SurfaceTelemetryAudioHud({
  title,
  segments,
  locale = "ko",
  summaryBadge,
  speechText,
  ariaLabel,
  briefLabel,
  stopLabel,
  testId = "surface-telemetry-audio-hud",
  audioButtonTestId = "surface-telemetry-audio-btn",
  className,
}: SurfaceTelemetryAudioHudProps) {
  const ko = locale === "ko";
  const [speaking, setSpeaking] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const normalized = segments.map((seg) => ({
    ...seg,
    tone: seg.tone ?? "accent",
    safeValue: safeMetric(seg.value),
  }));

  const totalValue = normalized.reduce((acc, item) => acc + item.safeValue, 0);
  const hasWarn = normalized.some((item) => item.tone === "warn" && item.safeValue > 0);

  const handleAudioBrief = () => {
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

    playTelemetryChord(hasWarn);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const breakdown = normalized
      .map((item) => `${item.label} ${item.safeValue.toLocaleString()}${item.unit ?? ""}`)
      .join(", ");
    const script =
      speechText ??
      (ko
        ? `${title}${summaryBadge ? ` (${summaryBadge})` : ""}: ${breakdown}.`
        : `${title}${summaryBadge ? ` (${summaryBadge})` : ""}: ${breakdown}.`);

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = ko ? "ko-KR" : "en-US";
        utter.rate = 1.04;
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4600);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1100);
  };

  let cursorX = 0;

  return (
    <div
      role="group"
      data-own-control-size=""
      data-testid={testId}
      aria-label={ariaLabel ?? title}
      className={cn("rounded-2xl border border-line bg-card/85 px-3.5 py-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex flex-wrap items-center gap-1.5 text-xs font-bold text-fg tabular-nums [word-break:keep-all]">
          <Activity size={14} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{title}</span>
          {summaryBadge ? (
            <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-fg-2">
              {summaryBadge}
            </span>
          ) : null}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={118}
          />
          <button
            type="button"
            data-testid={audioButtonTestId}
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (stopLabel ?? (ko ? "브리핑 정지" : "Stop brief"))
              : (briefLabel ?? (ko ? "음성 브리핑" : "Audio brief"))}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {totalValue <= 0 ? (
          <rect x={0} y={0} width={360} height={10} fill="var(--color-line)" />
        ) : (
          normalized.map((item) => {
            if (item.safeValue <= 0) return null;
            const width = (item.safeValue / totalValue) * 360;
            const x = cursorX;
            cursorX += width;
            return (
              <rect
                key={item.id}
                x={x}
                y={0}
                width={Math.max(3, width)}
                height={10}
                fill={TONE_FILL[item.tone]}
              />
            );
          })
        )}
      </svg>

      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {normalized.map((item) => (
          <span key={item.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", TONE_DOT[item.tone])} />
            <span>{item.label}</span>
            <strong className="text-fg">
              {item.safeValue.toLocaleString()}
              {item.unit ?? ""}
            </strong>
          </span>
        ))}
      </div>
    </div>
  );
}
