import { BarChart3, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn, formatCount } from "@/shared/lib/utils";

export interface CreatorWorkEngagementVisualBarProps {
  readonly title: string;
  readonly pageCount: number;
  readonly likes: number;
  readonly bookmarks: number;
  readonly views: number;
  readonly remixAllowed: boolean;
  readonly className?: string;
}

function playWorkReactionChime(hasReactions: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasReactions ? [523.25, 659.25, 783.99] : [440.0, 554.37];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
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
    }, 460);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function CreatorWorkEngagementVisualBar({
  title,
  pageCount,
  likes,
  bookmarks,
  views,
  remixAllowed,
  className,
}: CreatorWorkEngagementVisualBarProps) {
  const bt = useBilingual("CreatorWorkEngagementVisualBar");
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

  const engagementRate = views > 0 ? Math.min(100, Math.round(((likes + bookmarks) / views) * 100)) : 0;
  const reactionTotal = Math.max(1, likes + bookmarks + Math.max(1, Math.round(views * 0.15)));
  const likeW = (likes / reactionTotal) * 360;
  const bookmarkW = (bookmarks / reactionTotal) * 360;
  const viewBaseW = Math.max(8, 360 - likeW - bookmarkW);

  const handleWorkAudio = () => {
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

    playWorkReactionChime(likes + bookmarks > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${title}: ${pageCount} panels, ${views} views, ${likes} likes, ${bookmarks} bookmarks (${engagementRate} percent reaction rate).`
      : `${title}: 총 ${pageCount}컷 구성, 조회 ${views}회, 좋아요 ${likes}개, 북마크 ${bookmarks}개, 반응률 ${engagementRate}%입니다.`;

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
    <div
      data-testid="creator-work-engagement-visual-bar"
      aria-label={bt("작품 컷 구성 및 독자 반응 시각화", "Work panel count and reader engagement visual")}
      className={cn("mt-4 rounded-2xl border border-line bg-card/80 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-fg tabular-nums">
            <BarChart3 size={14} className="text-accent" aria-hidden="true" />
            {bt(`${pageCount}컷 · 반응률 ${engagementRate}%`, `${pageCount} cuts · ${engagementRate}% reaction`)}
          </span>
          <span className="rounded-full bg-panel px-2.5 py-0.5 font-medium text-fg-2">
            {remixAllowed ? bt("리믹스 허용", "Remix open") : bt("원작 보호", "Original protected")}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={114}
          />
          <button
            type="button"
            data-testid="creator-work-audio-btn"
            aria-pressed={speaking}
            onClick={handleWorkAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("브리핑 정지", "Stop brief") : bt("작품 요약 듣기", "Work brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {likes > 0 ? <rect x={0} y={0} width={Math.max(4, likeW)} height={10} fill="var(--color-accent)" /> : null}
        {bookmarks > 0 ? (
          <rect x={likeW} y={0} width={Math.max(4, bookmarkW)} height={10} fill="var(--color-good)" />
        ) : null}
        <rect x={likeW + bookmarkW} y={0} width={viewBaseW} height={10} fill="var(--color-cool)" fillOpacity="0.45" />
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        <li className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
          <span>{bt("좋아요", "Likes")}</span>
          <strong className="text-fg">{formatCount(likes)}</strong>
        </li>
        <li className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="size-2 rounded-full bg-good" />
          <span>{bt("북마크", "Bookmarks")}</span>
          <strong className="text-fg">{formatCount(bookmarks)}</strong>
        </li>
        <li className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="size-2 rounded-full bg-cool" />
          <span>{bt("열람", "Views")}</span>
          <strong className="text-fg">{formatCount(views)}</strong>
        </li>
      </ul>
    </div>
  );
}
