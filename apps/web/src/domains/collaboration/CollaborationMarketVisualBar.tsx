import { BriefcaseBusiness, Globe2, UsersRound, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { CollaborationPost } from "@toonstudio/contracts/collaboration";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface CollaborationMarketVisualBarProps {
  readonly posts: readonly CollaborationPost[];
  readonly className?: string;
}

function playCollaborationPulseTone(hasPaid: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasPaid ? [440.0, 554.37, 659.25] : [392.0, 493.88, 587.33];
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

export function CollaborationMarketVisualBar({
  posts,
  className,
}: CollaborationMarketVisualBarProps) {
  const bt = useBilingual("CollaborationMarketVisualBar");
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

  const metrics = useMemo(() => {
    let teamCount = 0;
    let commissionCount = 0;
    let availableCount = 0;
    let paidCount = 0;
    let remoteCount = 0;
    let openCount = 0;
    for (const post of posts) {
      if (post.type === "team") teamCount += 1;
      else if (post.type === "commission") commissionCount += 1;
      else availableCount += 1;

      if (post.payType === "paid" || post.payType === "negotiable") paidCount += 1;
      if (post.workMode === "remote") remoteCount += 1;
      if (!post.hidden && !post.expired && post.status === "open") openCount += 1;
    }
    const total = Math.max(1, posts.length);
    return {
      total,
      teamCount,
      commissionCount,
      availableCount,
      paidCount,
      remoteCount,
      openCount,
      remotePct: Math.round((remoteCount / total) * 100),
      paidPct: Math.round((paidCount / total) * 100),
    };
  }, [posts]);

  const segments = [
    {
      id: "team",
      label: bt("팀원 모집", "Team hiring"),
      count: metrics.teamCount,
      fill: "var(--color-accent)",
      dot: "bg-accent",
    },
    {
      id: "commission",
      label: bt("작업 의뢰", "Commissions"),
      count: metrics.commissionCount,
      fill: "var(--color-good)",
      dot: "bg-good",
    },
    {
      id: "available",
      label: bt("작업자 홍보", "Available creators"),
      count: metrics.availableCount,
      fill: "var(--color-cool)",
      dot: "bg-cool",
    },
  ] as const;

  const handleAudioPulse = () => {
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

    playCollaborationPulseTone(metrics.paidCount > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${posts.length} listings loaded: ${metrics.openCount} open now, ${metrics.paidPct} percent paid or negotiable, ${metrics.remotePct} percent remote.`
      : `불러온 공고 ${posts.length}건 중 모집 중 ${metrics.openCount}건, 유급·협의 ${metrics.paidPct}%, 원격 가능 ${metrics.remotePct}%입니다.`;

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
      data-testid="collaboration-market-visual-bar"
      aria-label={bt("공고 구성 및 협업 조건 분포 시각화", "Listing mix and collaboration terms visual")}
      className={cn("mb-4 rounded-2xl border border-line bg-card p-3.5 sm:p-4 [word-break:keep-all]", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg tabular-nums">
            <UsersRound size={14} className="text-accent" aria-hidden="true" />
            {bt(`모집 중 ${metrics.openCount}/${posts.length}`, `Open ${metrics.openCount}/${posts.length}`)}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-panel px-2.5 py-0.5 font-medium text-fg-2 tabular-nums">
            <BriefcaseBusiness size={12} className="text-good" aria-hidden="true" />
            {bt(`유급·협의 ${metrics.paidPct}%`, `Paid/Neg ${metrics.paidPct}%`)}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-panel px-2.5 py-0.5 font-medium text-fg-2 tabular-nums">
            <Globe2 size={12} className="text-cool" aria-hidden="true" />
            {bt(`원격 ${metrics.remotePct}%`, `Remote ${metrics.remotePct}%`)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={7}
            bpm={116}
          />
          <button
            type="button"
            data-testid="collaboration-market-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioPulse}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-[border-color,color,background-color] duration-150 hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
          >
            <Volume2 size={14} aria-hidden="true" />
            {speaking ? bt("브리핑 정지", "Stop brief") : bt("공고 요약 듣기", "Listen mix")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) return null;
          const width = (seg.count / metrics.total) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={seg.id}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={12}
              fill={seg.fill}
            />
          );
        })}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <li key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="font-semibold text-fg tabular-nums">{seg.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
