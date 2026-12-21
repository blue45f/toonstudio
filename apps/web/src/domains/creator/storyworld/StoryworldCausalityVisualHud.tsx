import { AlertTriangle, CheckCircle2, Network, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export interface StoryworldCausalityVisualHudProps {
  readonly sceneCount: number;
  readonly characterCount: number;
  readonly factCount: number;
  readonly issueCount: number;
  readonly className?: string;
}

function playCausalityScanPing(hasIssues: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasIssues ? [440, 349.23] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = hasIssues ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 500);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function StoryworldCausalityVisualHud({
  sceneCount,
  characterCount,
  factCount,
  issueCount,
  className,
}: StoryworldCausalityVisualHudProps) {
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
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

  const hasIssues = issueCount > 0;

  const handleScanBrief = () => {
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

    playCausalityScanPing(hasIssues);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isKo
      ? `장면 ${sceneCount}개, 사실 ${factCount}개, 캐릭터 ${characterCount}명 인과 그래프에서 점검 항목 ${issueCount}건이 감지되었습니다.`
      : `Causality graph across ${sceneCount} scenes, ${factCount} facts, and ${characterCount} characters detected ${issueCount} issues.`;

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
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4500);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1200);
  };

  const nodes = [
    { x: 64, label: pick("장면", "Scenes"), count: sceneCount, color: "var(--color-accent)" },
    { x: 196, label: pick("세계 사실", "Facts"), count: factCount, color: "var(--color-cool)" },
    { x: 328, label: pick("인물", "Cast"), count: characterCount, color: "var(--color-good)" },
    {
      x: 460,
      label: pick("역설·모순", "Paradoxes"),
      count: issueCount,
      color: hasIssues ? "var(--color-warn)" : "var(--color-good)",
    },
  ] as const;

  return (
    <section
      data-testid="storyworld-causality-visual-hud"
      data-own-control-size=""
      aria-label={pick("인과관계 파이프라인 시각화", "Causality pipeline visual")}
      className={cn("mb-5 rounded-2xl border border-line bg-card/90 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
            <Network size={14} className="text-accent" aria-hidden="true" />
            {pick("인과 흐름 파이프라인", "Causality Flow Pipeline")}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold tabular-nums",
              hasIssues ? "bg-warn/15 text-warn" : "bg-good/15 text-good",
            )}
          >
            {hasIssues ? (
              <AlertTriangle size={12} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={12} aria-hidden="true" />
            )}
            {hasIssues
              ? pick(`점검 필요 ${issueCount}`, `${issueCount} to review`)
              : pick("역설 없음", "No paradoxes")}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="speech"
            size="compact"
            bars={7}
            bpm={118}
          />
          <button
            type="button"
            data-testid="storyworld-causality-audio-btn"
            aria-pressed={speaking}
            onClick={handleScanBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {speaking ? pick("브리핑 정지", "Stop brief") : pick("인과 브리핑", "Audio scan")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 524 62"
        aria-hidden="true"
        className="mt-2.5 h-auto w-full"
      >
        <line
          x1="64"
          y1="26"
          x2="460"
          y2="26"
          stroke="var(--color-line)"
          strokeWidth="2.5"
          strokeDasharray="5 4"
        />
        {nodes.map((node) => (
          <g key={node.x} transform={`translate(${node.x}, 0)`}>
            <circle
              cx={0}
              cy={26}
              r={15}
              fill="var(--color-panel)"
              stroke={node.color}
              strokeWidth="2.2"
            />
            <text
              x={0}
              y={30}
              textAnchor="middle"
              fill="var(--color-fg)"
              fontSize="11"
              fontWeight="700"
            >
              {node.count}
            </text>
            <text
              x={0}
              y={56}
              textAnchor="middle"
              fill="var(--color-fg-2)"
              fontSize="10.5"
              fontWeight="600"
            >
              {node.label}
            </text>
          </g>
        ))}
      </svg>
    </section>
  );
}
