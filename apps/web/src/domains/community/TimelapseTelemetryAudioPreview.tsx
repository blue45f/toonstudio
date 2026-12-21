import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface TimelapseTelemetryAudioPreviewProps {
  readonly replaySpeed: "1x" | "4x" | "16x";
  readonly totalStrokes: number;
  readonly totalSeconds: number;
}

function playBrushFoleyPreview(speed: "1x" | "4x" | "16x"): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const stepGap = speed === "16x" ? 0.045 : speed === "4x" ? 0.075 : 0.11;
    const pitches = speed === "16x" ? [660, 784, 880, 1046.5, 987.7] : [440, 523.25, 587.33, 659.25];
    pitches.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * stepGap);
      gain.gain.setValueAtTime(0.0001, now + idx * stepGap);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * stepGap + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * stepGap + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * stepGap);
      osc.stop(now + idx * stepGap + 0.11);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 520);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function TimelapseTelemetryAudioPreview({
  replaySpeed,
  totalStrokes,
  totalSeconds,
}: TimelapseTelemetryAudioPreviewProps) {
  const b = useBilingual("TimelapseTelemetryAudioPreview");
  const [sounding, setSounding] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const bpm = replaySpeed === "16x" ? 156 : replaySpeed === "4x" ? 126 : 96;

  const handlePlayFoley = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    playBrushFoleyPreview(replaySpeed);
    setPulseKey((prev) => prev + 1);
    setSounding(true);
    timerRef.current = window.setTimeout(() => {
      setSounding(false);
      timerRef.current = null;
    }, 480);
  };

  const strokesPerSec = totalSeconds > 0 ? Math.max(1, Math.round((totalStrokes / totalSeconds) * 10) / 10) : 0;

  return (
    <div
      data-testid="timelapse-telemetry-audio-preview"
      className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line bg-card/85 px-3.5 py-2.5"
    >
      <div className="flex items-center gap-2.5 text-xs">
        <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono font-bold tabular-nums text-accent">
          {replaySpeed}
        </span>
        <span className="text-fg-2">
          {strokesPerSec > 0
            ? b(`평균 초당 ${strokesPerSec}획 작화 리듬`, `Avg ${strokesPerSec} strokes/sec rhythm`)
            : b("배속 연동 작화 리듬 프리뷰", "Speed-synced stroke rhythm preview")}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <AudioSpectrumMeter
          active={sounding}
          pulseKey={pulseKey}
          bpm={bpm}
          bars={6}
          mode="sfx"
          size="compact"
        />
        <button
          type="button"
          data-testid="timelapse-foley-preview-btn"
          aria-pressed={sounding}
          onClick={handlePlayFoley}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line-strong bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <Volume2 size={14} aria-hidden="true" />
          {b("펜 리듬음 듣기", "Stroke rhythm cue")}
        </button>
      </div>
    </div>
  );
}
