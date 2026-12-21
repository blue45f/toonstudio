import { TrendingUp, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { WorkSummary } from "@/platform/creator-client";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn, formatCount } from "@/shared/lib/utils";

export interface SeriesEpisodeCadenceVisualHudProps {
  readonly seriesTitle: string;
  readonly episodes: readonly WorkSummary[];
  readonly className?: string;
}

function playSeriesArcChord(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [440.0, 554.37, 659.25, 880.0].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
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

export function SeriesEpisodeCadenceVisualHud({
  seriesTitle,
  episodes,
  className,
}: SeriesEpisodeCadenceVisualHudProps) {
  const bt = useBilingual("SeriesEpisodeCadenceVisualHud");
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

  const summary = useMemo(() => {
    const sample = episodes.slice(0, 12);
    const maxViews = Math.max(1, ...sample.map((ep) => ep.views));
    const publishedCount = episodes.filter((ep) => ep.status === "published").length;
    const draftCount = episodes.length - publishedCount;
    const totalViews = episodes.reduce((acc, ep) => acc + ep.views, 0);
    const avgViews = episodes.length > 0 ? Math.round(totalViews / episodes.length) : 0;
    return { sample, maxViews, publishedCount, draftCount, avgViews };
  }, [episodes]);

  const handleSeriesAudio = () => {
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

    playSeriesArcChord();
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${seriesTitle}: ${summary.publishedCount} published episodes, ${summary.draftCount} drafts, averaging ${summary.avgViews} views per episode.`
      : `${seriesTitle}: 공개 회차 ${summary.publishedCount}화, 초안 ${summary.draftCount}화, 회차당 평균 조회 ${summary.avgViews}회입니다.`;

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

  const barCount = Math.max(1, summary.sample.length);
  const slotW = 360 / barCount;

  return (
    <div
      data-testid="series-episode-cadence-visual-hud"
      aria-label={bt("시리즈 회차별 열람 추이 시각화", "Series per-episode view trajectory visual")}
      className={cn("mt-3 rounded-2xl border border-line bg-card/80 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-fg tabular-nums">
            <TrendingUp size={14} className="text-accent" aria-hidden="true" />
            {bt(
              `공개 ${summary.publishedCount}화 · 평균 ${formatCount(summary.avgViews)} 조회`,
              `${summary.publishedCount} published · avg ${formatCount(summary.avgViews)} views`,
            )}
          </span>
          {summary.draftCount > 0 ? (
            <span className="rounded-full bg-warn/15 px-2.5 py-0.5 font-semibold text-warn tabular-nums">
              {bt(`초안 ${summary.draftCount}`, `${summary.draftCount} drafts`)}
            </span>
          ) : null}
        </div>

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
            data-testid="series-cadence-audio-btn"
            aria-pressed={speaking}
            onClick={handleSeriesAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("추이 정지", "Stop brief") : bt("회차 추이 듣기", "Arc brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 36"
        aria-hidden="true"
        className="mt-2.5 h-9 w-full overflow-hidden rounded-xl bg-panel px-1"
      >
        {summary.sample.map((ep, idx) => {
          const h = Math.max(5, Math.round((ep.views / summary.maxViews) * 28));
          const bw = Math.max(6, Math.min(28, slotW - 6));
          const x = idx * slotW + (slotW - bw) / 2;
          return (
            <rect
              key={ep.id}
              x={x}
              y={32 - h}
              width={bw}
              height={h}
              rx={3}
              fill={ep.status === "draft" ? "var(--color-warn)" : "var(--color-accent)"}
              fillOpacity={ep.status === "draft" ? 0.7 : 0.85}
            />
          );
        })}
      </svg>
    </div>
  );
}
