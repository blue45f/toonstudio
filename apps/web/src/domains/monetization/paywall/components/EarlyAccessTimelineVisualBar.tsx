import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getLang } from "@/shared/lib/i18n";

import {
  DEFAULT_PREVIEW_CUT_COUNT,
  EARLY_ACCESS_DAYS_MAX,
  PREVIEW_CUT_COUNT_MAX,
} from "../models/paywall-model";

export interface EarlyAccessTimelineVisualBarProps {
  readonly daysRaw: string;
  readonly previewCutsRaw: string;
}

function playCutGateChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [587.33, 440.0, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.065 + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.16);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 450);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function EarlyAccessTimelineVisualBar({
  daysRaw,
  previewCutsRaw,
}: EarlyAccessTimelineVisualBarProps) {
  const isKo = getLang().startsWith("ko");
  const [sounding, setSounding] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const parsedDays = Math.max(1, Math.min(EARLY_ACCESS_DAYS_MAX, Number(daysRaw.replace(/[^0-9]/g, "")) || 14));
  const parsedCuts = Math.max(
    1,
    Math.min(PREVIEW_CUT_COUNT_MAX, Number(previewCutsRaw.trim()) || DEFAULT_PREVIEW_CUT_COUNT),
  );

  const freeTrackWidth = Math.max(48, Math.round((parsedCuts / PREVIEW_CUT_COUNT_MAX) * 150));
  const holdbackWidth = Math.max(66, Math.round((parsedDays / 30) * 165));
  const clampedHoldback = Math.min(200, holdbackWidth);

  const handleChime = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    playCutGateChime();
    setPulseKey((prev) => prev + 1);
    setSounding(true);
    timerRef.current = window.setTimeout(() => {
      setSounding(false);
      timerRef.current = null;
    }, 430);
  };

  return (
    <div
      data-testid="early-access-timeline-visual-bar"
      className="mt-4 rounded-xl border border-line bg-panel/60 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-fg">
          {isKo
            ? `실시간 공개 타임라인 · 1~${parsedCuts}컷 무료 → ${parsedDays}일 후 전체 전환`
            : `Live release gate · Cuts 1–${parsedCuts} free → Full unlock after ${parsedDays}d`}
        </span>
        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={sounding}
            pulseKey={pulseKey}
            bpm={124}
            bars={6}
            mode="sfx"
            size="compact"
          />
          <button
            type="button"
            data-testid="eap-cut-gate-chime-btn"
            aria-pressed={sounding}
            onClick={handleChime}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {isKo ? "구분선 신호음" : "Cut-gate chime"}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 430 48"
        aria-hidden="true"
        className="mt-2.5 h-auto w-full rounded-lg border border-line bg-card p-1.5"
      >
        <rect x="8" y="12" width={freeTrackWidth} height="24" rx="6" fill="var(--color-good)" fillOpacity="0.22" stroke="var(--color-good)" strokeWidth="1.4" />
        <text x={8 + freeTrackWidth / 2} y="28" textAnchor="middle" fill="var(--color-fg)" fontSize="9.5" fontWeight="700">
          {isKo ? `무료 1~${parsedCuts}컷` : `Free 1–${parsedCuts}`}
        </text>

        <line
          x1={14 + freeTrackWidth}
          y1="6"
          x2={14 + freeTrackWidth}
          y2="42"
          stroke="var(--color-accent)"
          strokeWidth="2"
          strokeDasharray="3 2"
        />

        <rect
          x={20 + freeTrackWidth}
          y="12"
          width={clampedHoldback}
          height="24"
          rx="6"
          fill="var(--color-accent-soft)"
          stroke="var(--color-accent)"
          strokeWidth="1.5"
        />
        <text
          x={20 + freeTrackWidth + clampedHoldback / 2}
          y="28"
          textAnchor="middle"
          fill="var(--color-fg)"
          fontSize="9.5"
          fontWeight="700"
        >
          {isKo ? `서포터 선공개 D+${parsedDays}` : `Supporters D+${parsedDays}`}
        </text>

        <text
          x={Math.min(416, 30 + freeTrackWidth + clampedHoldback)}
          y="28"
          fill="var(--color-fg-2)"
          fontSize="9"
          fontWeight="700"
        >
          {isKo ? "→ 무료" : "→ Free"}
        </text>
      </svg>
    </div>
  );
}
