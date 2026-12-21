import { CheckCircle2, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export interface PublishReadinessGate {
  readonly id: string;
  readonly shortKo: string;
  readonly shortEn: string;
  readonly done: boolean;
}

export interface PublishReadinessVisualHudProps {
  readonly gates: readonly PublishReadinessGate[];
  readonly className?: string;
}

function playPublishGateChord(allReady: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = allReady ? [523.25, 659.25, 783.99, 1046.5] : [440.0, 554.37];
    freqs.forEach((freq, idx) => {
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
    }, 480);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function PublishReadinessVisualHud({
  gates,
  className,
}: PublishReadinessVisualHudProps) {
  const lang = useI18n((state) => state.lang);
  const ko = lang.toLowerCase().startsWith("ko");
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

  const doneCount = gates.filter((g) => g.done).length;
  const totalCount = Math.max(1, gates.length);
  const pct = Math.round((doneCount / totalCount) * 100);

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

    playPublishGateChord(doneCount === totalCount);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = ko
      ? `게시 준비도 ${totalCount}단계 중 ${doneCount}단계 완료(${pct}%). ${doneCount === totalCount ? "지금 JSON 게시 정보 파일을 생성할 수 있습니다." : "미완료 항목을 먼저 채워 주세요."}`
      : `Publication readiness ${doneCount} of ${totalCount} steps complete (${pct} percent).`;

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

  return (
    <div
      data-testid="publish-readiness-visual-hud"
      aria-label={ko ? "게시 정보 준비 게이트 시각화" : "Publication readiness gates visual"}
      className={cn("mt-3 rounded-xl border border-line bg-card/85 p-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <CheckCircle2 size={13} className={doneCount === totalCount ? "text-good" : "text-accent"} aria-hidden="true" />
          {ko ? `진척률 ${pct}%` : `${pct}% complete`}
        </span>

        <div className="flex items-center gap-1.5">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="sfx"
            size="compact"
            bars={5}
            bpm={116}
          />
          <button
            type="button"
            data-testid="publish-readiness-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-2.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? (ko ? "정지" : "Stop") : (ko ? "준비 브리핑" : "Readiness")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 320 48"
        aria-hidden="true"
        className="mt-2 h-auto w-full"
      >
        <line
          x1="38"
          y1="17"
          x2="282"
          y2="17"
          stroke="var(--color-line)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {gates.map((gate, idx) => {
          const x = 38 + idx * 81;
          return (
            <g key={gate.id} transform={`translate(${x}, 0)`}>
              <circle
                cx={0}
                cy={17}
                r={10}
                fill={gate.done ? "var(--color-good)" : "var(--color-panel)"}
                fillOpacity={gate.done ? 0.18 : 1}
                stroke={gate.done ? "var(--color-good)" : "var(--color-fg-3)"}
                strokeWidth="2"
              />
              <circle
                cx={0}
                cy={17}
                r={3.5}
                fill={gate.done ? "var(--color-good)" : "var(--color-fg-3)"}
              />
              <text
                x={0}
                y={41}
                textAnchor="middle"
                fill="var(--color-fg-2)"
                fontSize="9.5"
                fontWeight="700"
              >
                {ko ? gate.shortKo : gate.shortEn}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
