import { Coffee, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface CafeActivityVisualStripProps {
  readonly cafeName: string;
  readonly memberCount: number;
  readonly postCount: number;
  readonly ruleCount: number;
  readonly canPost: boolean;
  readonly className?: string;
}

function playCafeWelcomeChime(canPost: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = canPost ? [523.25, 659.25, 783.99] : [440.0, 523.25];
    notes.forEach((freq, idx) => {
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

export function CafeActivityVisualStrip({
  cafeName,
  memberCount,
  postCount,
  ruleCount,
  canPost,
  className,
}: CafeActivityVisualStripProps) {
  const bt = useBilingual("CafeActivityVisualStrip");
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

  const totalPool = Math.max(1, memberCount + postCount + Math.max(1, ruleCount));
  const memberW = (memberCount / totalPool) * 360;
  const postW = (postCount / totalPool) * 360;
  const ruleW = Math.max(6, 360 - memberW - postW);

  const handleCafeAudio = () => {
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

    playCafeWelcomeChime(canPost);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${cafeName}: ${memberCount} members, ${postCount} posts, ${ruleCount} community rules. ${canPost ? "Posting unlocked." : "Read-only or membership required."}`
      : `${cafeName}: 멤버 ${memberCount}명, 게시글 ${postCount}개, 운영 규칙 ${ruleCount}개입니다. ${canPost ? "바로 글을 작성할 수 있습니다." : "가입 후 글쓰기가 열립니다."}`;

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
      data-testid="cafe-activity-visual-strip"
      aria-label={bt("카페 활동 밀도 시각화", "Cafe activity density visual")}
      className={cn("mt-4 rounded-2xl border border-line bg-card/75 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg tabular-nums">
            <Coffee size={14} className="text-accent" aria-hidden="true" />
            {bt(
              `활동 밀도 ${(postCount / Math.max(1, memberCount)).toFixed(1)}글/인`,
              `${(postCount / Math.max(1, memberCount)).toFixed(1)} posts/member`,
            )}
          </span>
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 font-semibold",
              canPost ? "bg-good/15 text-good" : "bg-panel text-fg-2",
            )}
          >
            {canPost ? bt("작성 열림", "Write open") : bt("가입 후 작성", "Join to post")}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="speech"
            size="compact"
            bars={6}
            bpm={112}
          />
          <button
            type="button"
            data-testid="cafe-activity-audio-btn"
            aria-pressed={speaking}
            onClick={handleCafeAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("안내 정지", "Stop brief") : bt("카페 요약 듣기", "Cafe brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {memberCount > 0 ? <rect x={0} y={0} width={Math.max(6, memberW)} height={10} fill="var(--color-accent)" /> : null}
        {postCount > 0 ? <rect x={memberW} y={0} width={Math.max(6, postW)} height={10} fill="var(--color-good)" /> : null}
        <rect x={memberW + postW} y={0} width={ruleW} height={10} fill="var(--color-cool)" fillOpacity="0.55" />
      </svg>
    </div>
  );
}
