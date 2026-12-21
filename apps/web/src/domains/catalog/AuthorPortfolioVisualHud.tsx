import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import type { Title } from "@/shared/lib/types";
import { formatCount } from "@/shared/lib/utils";

export interface AuthorPortfolioVisualHudProps {
  readonly author: string;
  readonly works: readonly Title[];
  readonly avgRating: number;
  readonly totalViews: number;
  readonly genres: readonly string[];
  readonly isKo: boolean;
}

function playAuthorFolioChord(): void {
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
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.2);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 520);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function AuthorPortfolioVisualHud({
  author,
  works,
  avgRating,
  totalViews,
  genres,
  isKo,
}: AuthorPortfolioVisualHudProps) {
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

  if (works.length === 0) return null;

  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const webtoonCount = works.filter((w) => w.type === "webtoon").length;
  const webnovelCount = works.length - webtoonCount;
  const wtBarW = Math.round((webtoonCount / works.length) * 180);
  const wnBarW = Math.max(0, 180 - wtBarW);

  const ratingBars = works.slice(0, 6).map((w) => ({
    id: w.id,
    rating: Math.max(0, Math.min(5, w.stats?.ratingAvg ?? avgRating)),
  }));

  const handleToggleBrief = () => {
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

    playAuthorFolioChord();
    setPulseKey((prev) => prev + 1);

    const topGenre = genres[0] ?? "";
    const script = isKo
      ? `${author} 작가 참여작 ${works.length}편, 웹툰 ${webtoonCount}편, 웹소설 ${webnovelCount}편, 평균 별점 ${avgRating.toFixed(1)}점, 누적 조회 ${formatCount(totalViews)}${topGenre ? `, 대표 장르 ${topGenre}` : ""}.`
      : `${author}, ${works.length} works (${webtoonCount} webtoons, ${webnovelCount} webnovels), average rating ${avgRating.toFixed(1)}, cumulative views ${formatCount(totalViews)}.`;

    if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(script);
        utterance.lang = isKo ? "ko-KR" : "en-US";
        utterance.rate = 1.04;
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utterance);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 6000);
        return;
      } catch {
        // 폴백
      }
    }

    setSpeaking(true);
    timerRef.current = window.setTimeout(() => setSpeaking(false), 600);
  };

  return (
    <div
      data-testid="author-portfolio-visual-hud"
      className="mb-6 rounded-2xl border border-line bg-panel/60 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <p className="text-xs font-bold text-fg">
            {pick("매체 비중 · 대표작 평점 스파크라인", "Medium mix & work rating sparkline")}
          </p>
          <p className="mt-0.5 text-xs tabular-nums text-fg-2">
            {pick(
              `웹툰 ${webtoonCount}편 · 웹소설 ${webnovelCount}편 · 평균 ★ ${avgRating.toFixed(1)}`,
              `Webtoon ${webtoonCount} · Webnovel ${webnovelCount} · Avg ★ ${avgRating.toFixed(1)}`,
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            bpm={110}
            bars={6}
            mode="speech"
            size="compact"
          />
          <button
            type="button"
            data-testid="author-folio-voice-btn"
            aria-pressed={speaking}
            onClick={handleToggleBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {speaking
              ? pick("브리핑 정지", "Stop brief")
              : pick("필모그래피 음성 요약", "Portfolio audio brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 420 44"
        aria-hidden="true"
        className="mt-2.5 h-auto w-full rounded-xl border border-line bg-card p-2"
      >
        <text x="8" y="26" fill="var(--color-fg-2)" fontSize="9.5" fontWeight="700">
          {pick("매체", "Mix")}
        </text>
        <rect x="44" y="14" width="180" height="16" rx="8" fill="var(--color-panel)" />
        {wtBarW > 0 ? <rect x="44" y="14" width={wtBarW} height="16" rx="8" fill="var(--color-cool)" fillOpacity="0.85" /> : null}
        {wnBarW > 0 ? <rect x={44 + wtBarW} y="14" width={wnBarW} height="16" rx="6" fill="var(--color-accent)" fillOpacity="0.75" /> : null}

        <text x="244" y="26" fill="var(--color-fg-2)" fontSize="9.5" fontWeight="700">
          ★
        </text>
        {ratingBars.map((item, idx) => {
          const h = Math.max(6, Math.round((item.rating / 5) * 26));
          return (
            <rect
              key={item.id}
              x={262 + idx * 24}
              y={35 - h}
              width="16"
              height={h}
              rx="3"
              fill="var(--color-accent)"
              fillOpacity="0.82"
            />
          );
        })}
      </svg>
    </div>
  );
}
