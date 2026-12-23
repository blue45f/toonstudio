import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useBilingual } from "../lib/i18n-bilingual-copy";
import { cn } from "../lib/utils";

export interface AdminPulseSegment {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly tone: "good" | "warn" | "bad" | "muted";
}

export interface AdminOperationsPulseBarProps {
  readonly title: string;
  readonly segments: readonly AdminPulseSegment[];
  readonly alertActive?: boolean;
  readonly className?: string;
  readonly testId?: string;
  readonly buttonTestId?: string;
}

const TONE_FILL: Readonly<Record<AdminPulseSegment["tone"], string>> = {
  good: "var(--color-good)",
  warn: "var(--color-warn)",
  bad: "var(--color-bad)",
  muted: "var(--color-fg-3)",
};

const TONE_DOT: Readonly<Record<AdminPulseSegment["tone"], string>> = {
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  muted: "bg-fg-3",
};

function playOpsPulseTone(alertActive: boolean): void {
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

export function AdminOperationsPulseBar({
  title,
  segments,
  alertActive = false,
  className,
  testId = "admin-operations-pulse-bar",
  buttonTestId = "admin-operations-pulse-btn",
}: AdminOperationsPulseBarProps) {
  const bt = useBilingual("AdminOperationsPulseBar");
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

  const totalCount = segments.reduce((sum, seg) => sum + Math.max(0, seg.count), 0);
  const denom = Math.max(1, totalCount);

  const handleOpsAudio = () => {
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

    playOpsPulseTone(alertActive);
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
      data-testid={testId}
      className={cn("rounded-2xl border border-line bg-card/80 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-fg">{title}</span>
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-flex h-4 items-end gap-0.5">
            {[5, 11, 15, 9, 13].map((h, idx) => (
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
            data-testid={buttonTestId}
            aria-pressed={speaking}
            onClick={handleOpsAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? bt("브리핑 정지", "Stop brief")
              : bt("운영 브리핑", "Ops brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        preserveAspectRatio="none"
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
