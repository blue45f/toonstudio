import { Activity, ShieldAlert, Star, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ReviewFeedItem } from "@/shared/lib/types";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface ReviewsSentimentVisualHudProps {
  readonly reviews: readonly ReviewFeedItem[];
  readonly totalCount: number;
  readonly spoilerHidden: boolean;
  readonly className?: string;
}

const STAR_BUCKETS = [5, 4, 3, 2, 1] as const;

function playReviewPulseChord(avgRating: number): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = avgRating >= 4 ? [523.25, 659.25, 783.99] : [440, 523.25, 659.25];
    notes.forEach((freq, idx) => {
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

export function ReviewsSentimentVisualHud({
  reviews,
  totalCount,
  spoilerHidden,
  className,
}: ReviewsSentimentVisualHudProps) {
  const t = useBilingual("ReviewsSentimentVisualHud");
  const uiLocale = getCurrentUiLocale();
  const isEn = uiLocale.toLowerCase().startsWith("en");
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

  const metrics = useMemo(() => {
    const sampleSize = reviews.length;
    const buckets: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let ratingSum = 0;
    let spoilerCount = 0;
    for (const item of reviews) {
      const clamped = Math.max(1, Math.min(5, Math.round(item.rating))) as 1 | 2 | 3 | 4 | 5;
      buckets[clamped] += 1;
      ratingSum += item.rating;
      if (item.spoiler) spoilerCount += 1;
    }
    const avgRating = sampleSize > 0 ? Number((ratingSum / sampleSize).toFixed(1)) : 0;
    const spoilerSafeCount = Math.max(0, sampleSize - spoilerCount);
    const safeRatio = sampleSize > 0 ? Math.round((spoilerSafeCount / sampleSize) * 100) : 100;
    const maxBucket = Math.max(1, ...Object.values(buckets));
    return { sampleSize, buckets, avgRating, spoilerCount, safeRatio, maxBucket };
  }, [reviews]);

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

    playReviewPulseChord(metrics.avgRating);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${metrics.sampleSize} loaded reviews, average rating ${metrics.avgRating} stars, ${metrics.safeRatio} percent spoiler-safe.`
      : `불러온 리뷰 ${metrics.sampleSize}건 평균 ${metrics.avgRating}점, 스포일러 안심 비율 ${metrics.safeRatio}%입니다.`;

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
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4500);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1200);
  };

  return (
    <section
      data-testid="reviews-sentiment-visual-hud"
      aria-label={t("리뷰 별점 분포 및 스포일러 안심 시각화", "Review rating distribution and spoiler safety visual")}
      className={cn("mb-4 rounded-2xl border border-line bg-card/85 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent tabular-nums">
            <Star size={13} aria-hidden="true" />
            {metrics.avgRating.toFixed(1)}
          </span>
          <span className="text-xs font-semibold text-fg tabular-nums">
            {t(
              `표본 ${metrics.sampleSize.toLocaleString(uiLocale)} / 전체 ${totalCount.toLocaleString(uiLocale)}`,
              `Sample ${metrics.sampleSize.toLocaleString(uiLocale)} / Total ${totalCount.toLocaleString(uiLocale)}`,
            )}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums",
              spoilerHidden
                ? "border-good/40 bg-good/10 text-good"
                : "border-line bg-panel text-fg-2",
            )}
          >
            {spoilerHidden ? (
              <Activity size={12} aria-hidden="true" />
            ) : (
              <ShieldAlert size={12} aria-hidden="true" />
            )}
            {spoilerHidden
              ? t("스포일러 숨김 활성", "Spoilers hidden")
              : t(`안심 ${metrics.safeRatio}%`, `Safe ${metrics.safeRatio}%`)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="speech"
            size="compact"
            bars={7}
            bpm={114}
          />
          <button
            type="button"
            data-testid="reviews-sentiment-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {speaking ? t("브리핑 정지", "Stop brief") : t("감상 요약 듣기", "Listen pulse")}
          </button>
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px] sm:items-center">
        <svg
          viewBox="0 0 360 44"
          aria-hidden="true"
          className="h-11 w-full overflow-visible"
        >
          {STAR_BUCKETS.map((star, idx) => {
            const count = metrics.buckets[star];
            const barWidth = Math.round((count / metrics.maxBucket) * 52);
            const groupX = idx * 72;
            return (
              <g key={star} transform={`translate(${groupX}, 0)`}>
                <text
                  x={0}
                  y={14}
                  fill="var(--color-fg-2)"
                  fontSize="10"
                  fontWeight="700"
                >
                  ★{star}
                </text>
                <rect
                  x={0}
                  y={20}
                  width={56}
                  height={10}
                  rx={5}
                  fill="var(--color-panel)"
                />
                {count > 0 ? (
                  <rect
                    x={0}
                    y={20}
                    width={Math.max(6, barWidth)}
                    height={10}
                    rx={5}
                    fill={star >= 4 ? "var(--color-accent)" : star === 3 ? "var(--color-cool)" : "var(--color-warn)"}
                  />
                ) : null}
                <text
                  x={56}
                  y={14}
                  textAnchor="end"
                  fill="var(--color-fg-3)"
                  fontSize="10"
                >
                  {count}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="rounded-xl border border-line bg-panel/75 px-3 py-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-fg-2">{t("무스포 감상", "Spoiler-free")}</span>
            <strong className="tabular-nums text-fg">{metrics.safeRatio}%</strong>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
            <div
              className="h-full rounded-full bg-good transition-[width] duration-200 motion-reduce:transition-none"
              style={{ width: `${metrics.safeRatio}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
