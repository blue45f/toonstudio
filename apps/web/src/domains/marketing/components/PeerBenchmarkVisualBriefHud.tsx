import { Scale, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

export interface PeerVisualSegment {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly tone: "good" | "warn" | "accent" | "muted";
}

export interface PeerBenchmarkVisualBriefHudProps {
  readonly locale: "ko" | "en";
  readonly title: string;
  readonly segments: readonly PeerVisualSegment[];
  readonly testId?: string;
  readonly buttonTestId?: string;
  readonly className?: string;
}

const TONE_FILL: Readonly<Record<PeerVisualSegment["tone"], string>> = {
  good: "var(--color-good)",
  warn: "var(--color-warn)",
  accent: "var(--color-accent)",
  muted: "var(--color-fg-3)",
};

const TONE_DOT: Readonly<Record<PeerVisualSegment["tone"], string>> = {
  good: "bg-good",
  warn: "bg-warn",
  accent: "bg-accent",
  muted: "bg-fg-3",
};

function playPeerBriefChord(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 460);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function PeerBenchmarkVisualBriefHud({
  locale,
  title,
  segments,
  testId = "peer-benchmark-visual-hud",
  buttonTestId = "peer-benchmark-audio-btn",
  className,
}: PeerBenchmarkVisualBriefHudProps) {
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

  const totalCount = segments.reduce((sum, seg) => sum + Math.max(0, seg.count), 0);
  const denom = Math.max(1, totalCount);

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

    playPeerBriefChord();
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = `${title}: ${segments.map((s) => `${s.label} ${s.count}`).join(", ")}`;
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
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4300);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1000);
  };

  let cursorX = 0;

  return (
    <div
      data-testid={testId}
      className={cn("rounded-2xl border border-line bg-card/85 px-4 py-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Scale size={14} className="text-accent" aria-hidden="true" />
          <span>{title}</span>
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={115}
          />
          <button
            type="button"
            data-testid={buttonTestId}
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "브리핑 정지" : "Stop brief")
              : (ko ? "비교 요약 듣기" : "Audio brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {totalCount === 0 ? (
          <rect x={0} y={0} width={360} height={10} fill="var(--color-line)" />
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
                height={10}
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
