import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { GrowthExperiment, GrowthExperimentAssessment } from "./engagement-model";

export interface GrowthVariantVisualCompareProps {
  readonly experiment: GrowthExperiment;
  readonly assessment: GrowthExperimentAssessment;
  readonly metricLabel: string;
}

function playVerdictChime(state: GrowthExperimentAssessment["state"]): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs =
      state === "directional"
        ? [440, 554.37, 659.25]
        : state === "collecting"
          ? [392, 440]
          : [349.23, 329.63];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.065, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 520);
  } catch {
    // Web Audio 미지원 환경에서는 음성 합성 또는 시각 미터로 폴백한다.
  }
}

function primaryRateForResult(
  metric: GrowthExperiment["primaryMetric"],
  result: GrowthExperimentAssessment["results"][number],
): number {
  if (metric === "open-rate") return result.openRate;
  if (metric === "start-rate") return result.startRate;
  if (metric === "completion-rate") return result.completionRate;
  return result.subscribeRate;
}

export function GrowthVariantVisualCompare({
  experiment,
  assessment,
  metricLabel,
}: GrowthVariantVisualCompareProps) {
  const bt = useBilingual("GrowthVariantVisualCompare");
  const lang = useI18n((s) => s.lang);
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

  const [first, second] = assessment.results;
  if (!first || !second) return null;

  const rateA = primaryRateForResult(experiment.primaryMetric, first);
  const rateB = primaryRateForResult(experiment.primaryMetric, second);
  const maxRate = Math.max(0.01, rateA, rateB);
  const deltaPctPoint = (rateB - rateA) * 100;
  const minSample = Math.max(1, experiment.minimumSample);
  const samplePctA = Math.min(100, Math.round((first.sample / minSample) * 100));
  const samplePctB = Math.min(100, Math.round((second.sample / minSample) * 100));

  const handleToggleSpeech = () => {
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

    playVerdictChime(assessment.state);
    setPulseKey((prev) => prev + 1);

    const pctFmt = (v: number) => `${(v * 100).toFixed(1)}%`;
    const summaryText = lang.startsWith("en")
      ? `${experiment.name}. ${first.label} ${pctFmt(rateA)}, ${second.label} ${pctFmt(rateB)}. Sample progress ${samplePctA}% and ${samplePctB}%.`
      : `${experiment.name}. ${first.label} ${pctFmt(rateA)}, ${second.label} ${pctFmt(rateB)}. 최소 표본 충족률 ${samplePctA}% 대 ${samplePctB}%.`;

    if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(summaryText);
        utterance.lang = lang.startsWith("en") ? "en-US" : "ko-KR";
        utterance.rate = 1.04;
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utterance);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 6500);
        return;
      } catch {
        // 음성 합성 실패 시 짧은 스펙트럼 버스트만 재생한다.
      }
    }

    setSpeaking(true);
    timerRef.current = window.setTimeout(() => setSpeaking(false), 650);
  };

  return (
    <div
      data-testid={`growth-variant-visual-compare-${experiment.id}`}
      role="region"
      aria-label={bt("A/B 변형 격차 및 표본 충족 시각화", "A/B variant delta and sample sufficiency chart")}
      className="mt-4 rounded-2xl border border-line bg-panel p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-fg">{bt(`${metricLabel} 맞비교`, `${metricLabel} head-to-head`)}</span>
          <span
            className={cn(
              "rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums",
              Math.abs(deltaPctPoint) < 0.05
                ? "border-line bg-card text-fg-3"
                : "border-accent/35 bg-accent-soft text-accent",
            )}
          >
            {deltaPctPoint > 0 ? `+${deltaPctPoint.toFixed(1)}%p (${second.label})` : deltaPctPoint < 0 ? `+${Math.abs(deltaPctPoint).toFixed(1)}%p (${first.label})` : "0.0%p"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            bpm={112}
            bars={7}
            mode="speech"
            size="compact"
          />
          <button
            type="button"
            data-testid={`growth-verdict-voice-btn-${experiment.id}`}
            aria-pressed={speaking}
            onClick={handleToggleSpeech}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3 py-1.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {speaking ? bt("브리핑 정지", "Stop brief") : bt("판정 음성 브리핑", "Verdict voice brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 460 74"
        role="img"
        aria-label={bt("변형별 전환율 막대와 최소 표본 기준선 도식", "Variant conversion bars and minimum sample threshold diagram")}
        className="mt-3 h-auto w-full rounded-xl border border-line bg-card p-2.5"
      >
        {[
          { row: first, rate: rateA, samplePct: samplePctA, y: 10, isLeader: assessment.leaderId === first.variantId },
          { row: second, rate: rateB, samplePct: samplePctB, y: 42, isLeader: assessment.leaderId === second.variantId },
        ].map(({ row, rate, samplePct, y, isLeader }) => {
          const barWidth = Math.max(6, Math.round((rate / maxRate) * 210));
          const sampleWidth = Math.max(4, Math.round((samplePct / 100) * 92));
          return (
            <g key={row.variantId}>
              <text x="8" y={y + 15} fill="var(--color-fg)" fontSize="11" fontWeight="700">
                {row.label.slice(0, 10)}
              </text>
              <rect x="84" y={y + 3} width="214" height="16" rx="8" fill="var(--color-panel)" />
              <rect
                x="84"
                y={y + 3}
                width={barWidth}
                height="16"
                rx="8"
                fill={isLeader ? "var(--color-good)" : "var(--color-accent)"}
                fillOpacity={isLeader ? 0.9 : 0.72}
              />
              <text x="306" y={y + 15} fill="var(--color-fg)" fontSize="10.5" fontWeight="700">
                {`${(rate * 100).toFixed(1)}%`}
              </text>
              <rect x="356" y={y + 5} width="92" height="12" rx="6" fill="var(--color-panel)" />
              <rect
                x="356"
                y={y + 5}
                width={sampleWidth}
                height="12"
                rx="6"
                fill={samplePct >= 100 ? "var(--color-good)" : "var(--color-cool)"}
              />
              <line x1="448" y1={y + 2} x2="448" y2={y + 20} stroke="var(--color-fg-2)" strokeWidth="1.4" strokeDasharray="2 2" />
            </g>
          );
        })}
      </svg>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-3">
        <span>
          {bt(
            `표본 충족률 · ${first.label} ${samplePctA}% (${first.sample}/${minSample}) · ${second.label} ${samplePctB}% (${second.sample}/${minSample})`,
            `Sample target · ${first.label} ${samplePctA}% (${first.sample}/${minSample}) · ${second.label} ${samplePctB}% (${second.sample}/${minSample})`,
          )}
        </span>
        <span>{bt("익명 집계 · 수동 시뮬레이션", "Anonymous aggregate · simulation")}</span>
      </div>
    </div>
  );
}
