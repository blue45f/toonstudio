import { CheckCircle2, ShieldCheck, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { MarketComparisonSummary } from "../models/market-comparison";
import type { MarketProductionFitEvaluation } from "../models/market-production-fit";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface MarketCompareEvaluationItem {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly evaluation: MarketProductionFitEvaluation;
  readonly ratioPercent: number;
}

export interface MarketCompareReadinessVisualHudProps {
  readonly evaluations: readonly MarketCompareEvaluationItem[];
  readonly summary: MarketComparisonSummary;
  readonly className?: string;
}

function playCompareVerdictTone(allReady: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = allReady ? [523.25, 659.25, 783.99] : [440, 554.37, 659.25];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.07 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.2);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 520);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function MarketCompareReadinessVisualHud({
  evaluations,
  summary,
  className,
}: MarketCompareReadinessVisualHudProps) {
  const t = useBilingual("MarketCompareReadinessVisualHud");
  const isEn = getCurrentUiLocale().toLowerCase().startsWith("en");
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

  const readyCount = evaluations.filter((item) => item.evaluation.status === "ready").length;
  const totalItems = Math.max(1, summary.itemCount);
  const commercialPct = Math.round((summary.commercialReadyCount / totalItems) * 100);
  const noAiPct = Math.round((summary.noAiCount / totalItems) * 100);

  const handleVerdictAudio = () => {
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

    playCompareVerdictTone(readyCount === evaluations.length);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `Comparing ${summary.itemCount} assets: ${readyCount} match your profile, ${summary.commercialReadyCount} commercial-ready, ${summary.noAiCount} No-AI verified.`
      : `비교 소재 ${summary.itemCount}개 중 프로필 적합 ${readyCount}개, 상업 연재 가능 ${summary.commercialReadyCount}개, No-AI 공개 ${summary.noAiCount}개입니다.`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = isEn ? "en-US" : "ko-KR";
        utter.rate = 1.04;
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4600);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1200);
  };

  return (
    <section
      data-testid="market-compare-readiness-visual-hud"
      aria-label={t("소재 적합성 및 권리 시각 대조판", "Asset fit and rights visual comparison board")}
      className={cn("mt-5 rounded-[14px] border border-line bg-card p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
            <ShieldCheck className="size-4 text-good" aria-hidden="true" />
            {t("적합성 · 권리 한눈 비교", "Fit & rights snapshot")}
          </span>
          <span className="rounded-full bg-good/15 px-2.5 py-0.5 font-semibold text-good tabular-nums">
            {t(`적합 ${readyCount}/${summary.itemCount}`, `Ready ${readyCount}/${summary.itemCount}`)}
          </span>
          <span className="rounded-full bg-panel px-2.5 py-0.5 font-medium text-fg-2 tabular-nums">
            {t(`상업 가능 ${commercialPct}%`, `Commercial ${commercialPct}%`)}
          </span>
          <span className="rounded-full bg-panel px-2.5 py-0.5 font-medium text-fg-2 tabular-nums">
            No-AI {noAiPct}%
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="speech"
            size="compact"
            bars={7}
            bpm={116}
          />
          <button
            type="button"
            data-testid="market-compare-verdict-audio-btn"
            aria-pressed={speaking}
            onClick={handleVerdictAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[8px] border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 className="size-3.5" aria-hidden="true" />
            {speaking ? t("브리핑 정지", "Stop brief") : t("비교 판정 듣기", "Listen verdict")}
          </button>
        </div>
      </div>

      <svg
        viewBox={`0 0 420 ${Math.max(28, evaluations.length * 24)}`}
        aria-hidden="true"
        className="mt-3 w-full"
        style={{ height: `${Math.max(28, evaluations.length * 24)}px` }}
      >
        {evaluations.map(({ record, evaluation, ratioPercent }, idx) => {
          const y = idx * 24;
          const barW = Math.round((Math.max(4, ratioPercent) / 100) * 230);
          const fill =
            evaluation.status === "ready"
              ? "var(--color-good)"
              : evaluation.status === "review"
                ? "var(--color-warn)"
                : "var(--color-bad)";
          const shortName =
            record.name.length > 16 ? `${record.name.slice(0, 15)}…` : record.name;
          return (
            <g key={record.id} transform={`translate(0, ${y})`}>
              <text
                x={0}
                y={14}
                fill="var(--color-fg-2)"
                fontSize="11"
                fontWeight="600"
              >
                {shortName}
              </text>
              <rect
                x={140}
                y={4}
                width={230}
                height={12}
                rx={6}
                fill="var(--color-panel)"
              />
              <rect
                x={140}
                y={4}
                width={barW}
                height={12}
                rx={6}
                fill={fill}
              />
              <text
                x={416}
                y={14}
                textAnchor="end"
                fill="var(--color-fg)"
                fontSize="11"
                fontWeight="700"
              >
                {ratioPercent}%
              </text>
            </g>
          );
        })}
      </svg>

      {summary.commonEngines.length > 0 ? (
        <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-fg-2">
          <CheckCircle2 className="size-3.5 text-good" aria-hidden="true" />
          <span>{t("공통 엔진:", "Common engines:")}</span>
          <strong className="text-fg">{summary.commonEngines.join(" · ")}</strong>
        </p>
      ) : null}
    </section>
  );
}
