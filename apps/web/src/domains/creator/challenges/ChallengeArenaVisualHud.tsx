import { Flame, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { challengeDday, type ChallengeSummary } from "@/platform/creator-client";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn, formatCount } from "@/shared/lib/utils";

export interface ChallengeArenaVisualHudProps {
  readonly challenges: readonly ChallengeSummary[];
  readonly className?: string;
}

function playChallengeFanfare(hasUrgent: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = hasUrgent ? [523.25, 659.25, 783.99, 1046.5] : [440.0, 554.37, 659.25];
    notes.forEach((freq, idx) => {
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

export function ChallengeArenaVisualHud({
  challenges,
  className,
}: ChallengeArenaVisualHudProps) {
  const bt = useBilingual("ChallengeArenaVisualHud");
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

  const stats = useMemo(() => {
    let activeRegular = 0;
    let urgent = 0;
    let ended = 0;
    let totalEntries = 0;
    for (const item of challenges) {
      totalEntries += Math.max(0, item.entries);
      if (item.state === "ended") {
        ended += 1;
      } else {
        const dday = challengeDday(item.endsAt);
        if (dday !== null && dday >= 0 && dday <= 3) urgent += 1;
        else activeRegular += 1;
      }
    }
    return { activeRegular, urgent, ended, totalEntries };
  }, [challenges]);

  const segments = [
    { id: "active", label: bt("진행 여유", "Open"), count: stats.activeRegular, fill: "var(--color-good)", dot: "bg-good" },
    { id: "urgent", label: bt("마감 임박", "Closing soon"), count: stats.urgent, fill: "var(--color-warn)", dot: "bg-warn" },
    { id: "ended", label: bt("종료됨", "Past"), count: stats.ended, fill: "var(--color-fg-3)", dot: "bg-fg-3" },
  ] as const;

  const totalCount = Math.max(1, challenges.length);

  const handleChallengeAudio = () => {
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

    playChallengeFanfare(stats.urgent > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const openTotal = stats.activeRegular + stats.urgent;
    const script = isEn
      ? `${openTotal} active challenges (${stats.urgent} closing soon), ${stats.ended} past challenges, and ${stats.totalEntries} total entries.`
      : `진행 중 챌린지 ${openTotal}개(마감 임박 ${stats.urgent}개), 지난 챌린지 ${stats.ended}개, 누적 참여작 ${stats.totalEntries}편입니다.`;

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

  let cursorX = 0;

  return (
    <div
      data-testid="challenge-arena-visual-hud"
      aria-label={bt("챌린지 진행 및 참여작 분포 시각화", "Challenge status and entries mix visual")}
      className={cn("mb-5 rounded-2xl border border-line bg-card/80 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Flame size={14} className="text-accent" aria-hidden="true" />
          {bt(
            `열린 주제 ${stats.activeRegular + stats.urgent}개 · 누적 참여작 ${formatCount(stats.totalEntries)}편`,
            `${stats.activeRegular + stats.urgent} open · ${formatCount(stats.totalEntries)} total entries`,
          )}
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
            data-testid="challenge-arena-audio-btn"
            aria-pressed={speaking}
            onClick={handleChallengeAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("브리핑 정지", "Stop brief") : bt("챌린지 현황 듣기", "Challenge brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) return null;
          const width = (seg.count / totalCount) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={seg.id}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={10}
              fill={seg.fill}
            />
          );
        })}
      </svg>

      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <span key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
