import { Scale, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  BENCHMARK_STATUS_COVERAGE_SCORE,
  BENCHMARK_TOOLS,
  type BenchmarkAxis,
} from "./competitor-benchmark-data";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

export interface BenchmarkAdvantageVisualHudProps {
  readonly axes: readonly BenchmarkAxis[];
  readonly locale: "ko" | "en";
  readonly personaLabel?: string;
  readonly className?: string;
}

function playBenchmarkChord(hasRivalLead: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasRivalLead ? [440, 554.37, 659.25] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.065 + 0.016);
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

export function BenchmarkAdvantageVisualHud({
  axes,
  locale,
  personaLabel,
  className,
}: BenchmarkAdvantageVisualHudProps) {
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

  let liveCount = 0;
  let rivalLeadCount = 0;
  let expandingCount = 0;

  for (const axis of axes) {
    const ownStatus = axis.cells.toonstudio.status;
    const ownScore = BENCHMARK_STATUS_COVERAGE_SCORE[ownStatus];
    const rivalAhead = BENCHMARK_TOOLS.some(
      (tool) =>
        tool.id !== "toonstudio" &&
        BENCHMARK_STATUS_COVERAGE_SCORE[axis.cells[tool.id].status] > ownScore,
    );
    if (ownStatus === "current" && !rivalAhead) {
      liveCount += 1;
    } else if (rivalAhead) {
      rivalLeadCount += 1;
    } else {
      expandingCount += 1;
    }
  }

  const totalCount = Math.max(1, axes.length);
  const segments = [
    {
      id: "live",
      label: ko ? "현재 구현 우위" : "Live Studio lead",
      count: liveCount,
      fill: "var(--color-good)",
      dot: "bg-good",
    },
    {
      id: "expanding",
      label: ko ? "확장·전환 축" : "Expanding axis",
      count: expandingCount,
      fill: "var(--color-accent)",
      dot: "bg-accent",
    },
    {
      id: "rival",
      label: ko ? "타사 강점 인정" : "Candid rival lead",
      count: rivalLeadCount,
      fill: "var(--color-warn)",
      dot: "bg-warn",
    },
  ] as const;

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

    playBenchmarkChord(rivalLeadCount > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const scopePrefix = personaLabel ? `${personaLabel}: ` : "";
    const script = ko
      ? `${scopePrefix}비교 축 ${axes.length}개 중 현재 구현 우위 ${liveCount}개, 확장 전환 ${expandingCount}개, 타사 네이티브 강점 인정 ${rivalLeadCount}개예요.`
      : `${scopePrefix}Across ${axes.length} axes: ${liveCount} live ToonStudio leads, ${expandingCount} expanding, and ${rivalLeadCount} candid rival leads.`;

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
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1100);
  };

  let cursorX = 0;

  return (
    <div
      data-testid="benchmark-advantage-visual-hud"
      aria-label={ko ? "비교 축 우위·타사 강점 분포 시각화" : "Benchmark axis advantage spectrum"}
      className={cn("rounded-2xl border border-line bg-card/85 px-3.5 py-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Scale size={14} className="text-accent" aria-hidden="true" />
          {ko
            ? `${personaLabel ? `${personaLabel} · ` : ""}우위·강점 분포 (${liveCount}/${axes.length} 현재 우위)`
            : `${personaLabel ? `${personaLabel} · ` : ""}Axis balance (${liveCount}/${axes.length} live lead)`}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={116}
          />
          <button
            type="button"
            data-testid="benchmark-advantage-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "브리핑 정지" : "Stop brief")
              : (ko ? "비교 브리핑" : "Compare brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {axes.length === 0 ? (
          <rect x={0} y={0} width={360} height={10} fill="var(--color-line)" />
        ) : (
          segments.map((seg) => {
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
          })
        )}
      </svg>

      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <span key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
