import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "../../../shared/lib/i18n-bilingual-copy";
import { cn } from "../../../shared/lib/utils";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AdminConsoleVisualHud", ko, en);

export interface AdminVisualSegment {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly tone: "good" | "warn" | "bad" | "muted";
}

export interface AdminConsoleVisualHudProps {
  readonly title: string;
  readonly segments: readonly AdminVisualSegment[];
  readonly alertActive?: boolean;
  readonly className?: string;
}

const TONE_FILL: Readonly<Record<AdminVisualSegment["tone"], string>> = {
  good: "var(--color-good)",
  warn: "var(--color-warn)",
  bad: "var(--color-bad)",
  muted: "var(--color-fg-3)",
};

const TONE_DOT: Readonly<Record<AdminVisualSegment["tone"], string>> = {
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  muted: "bg-fg-3",
};

function playAdminDiagnosticTone(alertActive: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = alertActive ? [392.0, 311.13] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = alertActive ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.17);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 480);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function AdminConsoleVisualHud({
  title,
  segments,
  alertActive = false,
  className,
}: AdminConsoleVisualHudProps) {
  useBilingualI18nRevision();
  const [pinging, setPinging] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const total = Math.max(
    1,
    segments.reduce((sum, seg) => sum + Math.max(0, seg.count), 0),
  );

  const handlePing = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    playAdminDiagnosticTone(alertActive);
    setPinging(true);
    timerRef.current = window.setTimeout(() => {
      setPinging(false);
      timerRef.current = null;
    }, 460);
  };

  let cursorX = 0;

  return (
    <div
      data-testid="admin-console-visual-hud"
      className={cn("rounded-2xl border border-line bg-card/80 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-fg">{title}</span>
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-flex h-4 items-end gap-0.5"
          >
            {[5, 11, 15, 9, 13].map((h, idx) => (
              <span
                key={idx}
                className={cn(
                  "w-1 rounded-full transition-colors motion-reduce:transition-none",
                  pinging ? (alertActive ? "bg-warn" : "bg-good") : "bg-fg-3/45",
                )}
                style={{ height: `${pinging ? h : Math.max(4, Math.round(h * 0.55))}px` }}
              />
            ))}
          </span>
          <button
            type="button"
            data-testid="admin-console-diagnostic-ping"
            aria-pressed={pinging}
            onClick={handlePing}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {bi("상태 진단음", "Diagnostic tone")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 14"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) return null;
          const w = (seg.count / total) * 360;
          const x = cursorX;
          cursorX += w;
          return (
            <rect
              key={seg.id}
              x={x}
              y={0}
              width={Math.max(3, w)}
              height={14}
              fill={TONE_FILL[seg.tone]}
            />
          );
        })}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <li key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", TONE_DOT[seg.tone])} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
