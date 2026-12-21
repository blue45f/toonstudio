import { Radio, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export interface PencafeSessionVisualStageProps {
  readonly tierLabel: string;
  readonly liveLabel: string;
  readonly isPatron: boolean;
  readonly className?: string;
}

function playWatchPartyStageCue(isPatron: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = isPatron ? [523.25, 659.25, 783.99, 1046.5] : [440.0, 554.37, 659.25];
    freqs.forEach((freq, idx) => {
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
    }, 480);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function PencafeSessionVisualStage({
  tierLabel,
  liveLabel,
  isPatron,
  className,
}: PencafeSessionVisualStageProps) {
  const lang = useI18n((state) => state.lang);
  const isKo = lang.toLowerCase().startsWith("ko");
  const pick = (ko: string, en: string) => (isKo ? ko : en);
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

  const nodes = [
    { id: "tier", x: 64, label: tierLabel, stroke: "var(--color-accent)" },
    { id: "sync", x: 210, label: pick("실시간 타임코드 동기화", "Live timecode sync"), stroke: "var(--color-cool)" },
    { id: "stage", x: 356, label: liveLabel, stroke: "var(--color-good)" },
  ] as const;

  const handleStageAudio = () => {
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

    playWatchPartyStageCue(isPatron);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isKo
      ? `팬카페 세션 구성: ${tierLabel} 대상 ${liveLabel} 스테이지가 활성화되었습니다.`
      : `Fan cafe stage active: ${tierLabel} paired with ${liveLabel}.`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = isKo ? "ko-KR" : "en-US";
        utter.rate = 1.04;
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4400);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1200);
  };

  return (
    <div
      data-testid="pencafe-session-visual-stage"
      className={cn("mt-3 rounded-xl border border-line bg-card/85 p-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
          <Radio size={13} className="text-good" aria-hidden="true" />
          {pick("세션 흐름 토폴로지", "Session flow topology")}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={118}
          />
          <button
            type="button"
            data-testid="pencafe-session-audio-btn"
            aria-pressed={speaking}
            onClick={handleStageAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? pick("미리듣기 정지", "Stop cue") : pick("스테이지 미리듣기", "Stage cue")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 420 48"
        aria-hidden="true"
        className="mt-2 h-auto w-full"
      >
        <line
          x1="64"
          y1="17"
          x2="356"
          y2="17"
          stroke="var(--color-line)"
          strokeWidth="2.2"
          strokeDasharray="5 3"
        />
        {nodes.map((node, idx) => (
          <g key={node.id} transform={`translate(${node.x}, 0)`}>
            <circle
              cx={0}
              cy={17}
              r={10}
              fill="var(--color-panel)"
              stroke={node.stroke}
              strokeWidth="2"
            />
            <text
              x={0}
              y={20.5}
              textAnchor="middle"
              fill="var(--color-fg)"
              fontSize="9"
              fontWeight="700"
            >
              {idx + 1}
            </text>
            <text
              x={0}
              y={41}
              textAnchor="middle"
              fill="var(--color-fg-2)"
              fontSize="9.5"
              fontWeight="600"
            >
              {node.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
