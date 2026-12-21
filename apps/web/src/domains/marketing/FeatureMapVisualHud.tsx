import { LayoutGrid, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { FeatureOverviewCategory } from "./features-overview-data";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

export interface FeatureMapVisualHudProps {
  readonly locale: "ko" | "en";
  readonly visibleCategories: readonly FeatureOverviewCategory[];
  readonly totalCategoryCount: number;
  readonly matchedFeatureCount: number;
  readonly totalFeatureCount: number;
  readonly className?: string;
}

const SEGMENT_FILLS = [
  "var(--color-accent)",
  "var(--color-good)",
  "var(--color-warn)",
  "var(--color-cool, var(--color-accent))",
  "var(--color-fg-2)",
] as const;

function playFeatureAtlasChord(): void {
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
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.06 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 450);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function FeatureMapVisualHud({
  locale,
  visibleCategories,
  totalCategoryCount,
  matchedFeatureCount,
  totalFeatureCount,
  className,
}: FeatureMapVisualHudProps) {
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

  const denom = Math.max(1, matchedFeatureCount);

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

    playFeatureAtlasChord();
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = ko
      ? `전체 ${totalCategoryCount}개 영역 ${totalFeatureCount}개 기능 중 현재 ${visibleCategories.length}개 영역 ${matchedFeatureCount}개 기능이 표시돼요.`
      : `Showing ${matchedFeatureCount} of ${totalFeatureCount} features across ${visibleCategories.length} of ${totalCategoryCount} areas.`;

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
      data-testid="feature-map-visual-hud"
      className={cn("rounded-2xl border border-line bg-card/85 px-4 py-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <LayoutGrid size={14} className="text-accent" aria-hidden="true" />
          {ko
            ? `영역 분포 ${visibleCategories.length}/${totalCategoryCount} · 기능 ${matchedFeatureCount}/${totalFeatureCount}`
            : `Areas ${visibleCategories.length}/${totalCategoryCount} · Features ${matchedFeatureCount}/${totalFeatureCount}`}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={114}
          />
          <button
            type="button"
            data-testid="feature-map-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "브리핑 정지" : "Stop brief")
              : (ko ? "기능 지도 브리핑" : "Map brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {matchedFeatureCount === 0 ? (
          <rect x={0} y={0} width={360} height={10} fill="var(--color-line)" />
        ) : (
          visibleCategories.map((cat, idx) => {
            if (cat.items.length <= 0) return null;
            const width = (cat.items.length / denom) * 360;
            const x = cursorX;
            cursorX += width;
            return (
              <rect
                key={cat.id}
                x={x}
                y={0}
                width={Math.max(4, width)}
                height={10}
                fill={SEGMENT_FILLS[idx % SEGMENT_FILLS.length]}
              />
            );
          })
        )}
      </svg>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-2">
        {visibleCategories.slice(0, 6).map((cat) => (
          <span key={cat.id} className="inline-flex items-center gap-1 tabular-nums">
            <span>{ko ? cat.title.ko : cat.title.en}</span>
            <strong className="text-fg">{cat.items.length}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
