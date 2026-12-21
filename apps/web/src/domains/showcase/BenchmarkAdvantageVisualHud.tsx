import { Scale, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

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

function playBenchmarkChord(hasRivalLead: boolean): (() => void) | undefined {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  let context: AudioContext | undefined;
  try {
    const ctx = new AudioCtx();
    context = ctx;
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
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      window.clearTimeout(timer);
      void ctx.close().catch(() => undefined);
    };
    const timer = window.setTimeout(close, 460);
    return close;
  } catch {
    void context?.close().catch(() => undefined);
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
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const stopChordRef = useRef<(() => void) | undefined>(undefined);
  const timerRef = useRef<number | null>(null);

  const clearAudio = useCallback((cancelSpeech: boolean) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    stopChordRef.current?.();
    stopChordRef.current = undefined;
    const utterance = utteranceRef.current;
    if (!utterance) return;
    utteranceRef.current = null;
    utterance.onend = null;
    utterance.onerror = null;
    if (cancelSpeech) window.speechSynthesis.cancel();
  }, []);

  useEffect(() => () => clearAudio(true), [clearAudio]);

  const counts = { studio: 0, parity: 0, expanding: 0, rival: 0 };
  for (const axis of axes) {
    const ownStatus = axis.cells.toonstudio.status;
    const ownScore = BENCHMARK_STATUS_COVERAGE_SCORE[ownStatus];
    const rivalScore = Math.max(
      ...BENCHMARK_TOOLS.filter(({ id }) => id !== "toonstudio").map(
        ({ id }) => BENCHMARK_STATUS_COVERAGE_SCORE[axis.cells[id].status],
      ),
    );
    if (rivalScore > ownScore) {
      counts.rival += 1;
    } else if (ownStatus !== "current") {
      counts.expanding += 1;
    } else if (rivalScore === ownScore) {
      counts.parity += 1;
    } else {
      counts.studio += 1;
    }
  }

  const segments = [
    {
      id: "studio",
      label: ko ? "툰스튜디오 지원 범위 우위" : "ToonStudio coverage lead",
      count: counts.studio,
      fill: "var(--color-good)",
      dot: "bg-good",
    },
    {
      id: "parity",
      label: ko ? "동일 지원 등급" : "Equal coverage rating",
      count: counts.parity,
      fill: "var(--color-fg-3)",
      dot: "bg-fg-3",
    },
    {
      id: "expanding",
      label: ko ? "확장·전환 축" : "Expanding axis",
      count: counts.expanding,
      fill: "var(--color-accent)",
      dot: "bg-accent",
    },
    {
      id: "rival",
      label: ko ? "타사 지원 범위 우위" : "Rival coverage lead",
      count: counts.rival,
      fill: "var(--color-warn)",
      dot: "bg-warn",
    },
  ] as const;
  const methodology = ko
    ? "공개 문서의 기능 지원 등급 기준이며, 속도·품질 실측이 아니에요."
    : "Ratings reflect documented feature coverage, not measured speed or quality.";

  const handleAudioBrief = () => {
    if (speaking) {
      clearAudio(true);
      setSpeaking(false);
      return;
    }

    stopChordRef.current = playBenchmarkChord(counts.rival > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const scopePrefix = personaLabel ? `${personaLabel}: ` : "";
    const summary = segments
      .filter(({ count }) => count > 0)
      .map(({ label, count }) => ko ? `${label} ${count}개` : `${count} ${label.toLowerCase()}`)
      .join(", ");
    const script = ko
      ? `${scopePrefix}${axes.length ? `비교 축 ${axes.length}개: ${summary}.` : "비교할 항목이 없어요."} ${methodology}`
      : `${scopePrefix}${axes.length ? `Across ${axes.length} axes: ${summary}.` : "No axes to compare."} ${methodology}`;

    if ("speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        const utterance = new SpeechSynthesisUtterance(script);
        utterance.lang = ko ? "ko-KR" : "en-US";
        utterance.rate = 1.04;
        const finish = () => {
          if (utteranceRef.current !== utterance) return;
          clearAudio(false);
          setSpeaking(false);
        };
        utterance.onend = finish;
        utterance.onerror = finish;
        utteranceRef.current = utterance;
        window.speechSynthesis.speak(utterance);
        return;
      } catch {
        utteranceRef.current = null;
      }
    }
    timerRef.current = window.setTimeout(() => {
      clearAudio(false);
      setSpeaking(false);
    }, 460);
  };

  let cursorX = 0;

  return (
    <div
      data-testid="benchmark-advantage-visual-hud"
      role="group"
      aria-label={ko ? "기능 지원 범위 비교" : "Feature coverage comparison"}
      className={cn("rounded-2xl border border-line bg-card/85 px-3.5 py-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Scale size={14} className="text-accent" aria-hidden="true" />
          {ko
            ? `${personaLabel ? `${personaLabel} · ` : ""}기능 지원 범위 (비교 축 ${axes.length}개)`
            : `${personaLabel ? `${personaLabel} · ` : ""}Feature coverage (${axes.length} axes)`}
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
            const width = (seg.count / axes.length) * 360;
            const x = cursorX;
            cursorX += width;
            return (
              <rect
                key={seg.id}
                x={x}
                y={0}
                width={width}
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
      <p className="mb-0 mt-2 text-xs text-fg-2">{methodology}</p>
    </div>
  );
}
