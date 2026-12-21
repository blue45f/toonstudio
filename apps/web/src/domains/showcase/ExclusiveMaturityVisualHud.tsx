import { Layers, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

export interface ExclusiveMaturityVisualHudProps {
  readonly locale: "ko" | "en";
  readonly currentCount: number;
  readonly progressCount: number;
  readonly targetCount: number;
  readonly filteredCount: number;
  readonly className?: string;
}

function playMaturityChord(): void {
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

export function ExclusiveMaturityVisualHud({
  locale,
  currentCount,
  progressCount,
  targetCount,
  filteredCount,
  className,
}: ExclusiveMaturityVisualHudProps) {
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

  const totalCount = Math.max(1, currentCount + progressCount + targetCount);
  const segments = [
    { id: "current", label: ko ? "현재 구현" : "Current", count: currentCount, fill: "var(--color-good)", dot: "bg-good" },
    { id: "progress", label: ko ? "전환·확장" : "In progress", count: progressCount, fill: "var(--color-warn)", dot: "bg-warn" },
    { id: "target", label: ko ? "향후 목표" : "Target", count: targetCount, fill: "var(--color-accent)", dot: "bg-accent" },
  ] as const;

  const handleMaturityAudio = () => {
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

    playMaturityChord();
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = ko
      ? `독자 기술 ${totalCount}개 중 현재 구현 ${currentCount}개, 확장 중 ${progressCount}개, 향후 목표 ${targetCount}개이며 현재 ${filteredCount}개가 표시됩니다.`
      : `${currentCount} current, ${progressCount} in progress, and ${targetCount} target capabilities (${filteredCount} shown).`;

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
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4500);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1200);
  };

  let cursorX = 0;

  return (
    <div
      data-testid="exclusive-maturity-visual-hud"
      aria-label={ko ? "독자 기술 성숙도 3단계 분포 시각화" : "Exclusive capability maturity spectrum visual"}
      className={cn("eb-card rounded-2xl p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold eb-ink tabular-nums">
          <Layers size={14} className="eb-eyebrow" aria-hidden="true" />
          {ko
            ? `현재 구현 비율 ${Math.round((currentCount / totalCount) * 100)}% (${filteredCount}/${totalCount})`
            : `${Math.round((currentCount / totalCount) * 100)}% live (${filteredCount}/${totalCount} shown)`}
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
            data-testid="exclusive-maturity-audio-btn"
            aria-pressed={speaking}
            onClick={handleMaturityAudio}
            className="eb-outline-btn eb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "브리핑 정지" : "Stop brief")
              : (ko ? "성숙도 요약 듣기" : "Maturity brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) return null;
          const width = (seg.count / totalCount) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={seg.id}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={10}
              fill={seg.fill}
            />
          );
        })}
      </svg>

      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs eb-muted">
        {segments.map((seg) => (
          <span key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="eb-ink">{seg.count}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
