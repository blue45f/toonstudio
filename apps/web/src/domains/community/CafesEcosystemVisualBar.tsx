import { Coffee, Lock, MessageSquareText, Users, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { CommunityCafe, CommunityCafeKind } from "@/shared/lib/types";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

export interface CafesEcosystemVisualBarProps {
  readonly cafes: readonly CommunityCafe[];
  readonly isEnglish: boolean;
  readonly className?: string;
}

const KIND_PALETTE: Readonly<
  Record<CommunityCafeKind, { readonly fill: string; readonly ko: string; readonly en: string }>
> = {
  work: { fill: "var(--color-accent)", ko: "작품", en: "Works" },
  creator: { fill: "var(--spectrum-pigment-character, var(--color-accent))", ko: "창작자", en: "Creators" },
  genre: { fill: "var(--spectrum-pigment-collab, var(--color-cool))", ko: "장르", en: "Genres" },
  project: { fill: "var(--color-good)", ko: "프로젝트", en: "Projects" },
  study: { fill: "var(--color-cool)", ko: "스터디", en: "Study" },
  social: { fill: "var(--color-fg-3)", ko: "친목", en: "Social" },
};

const KIND_ORDER: readonly CommunityCafeKind[] = [
  "work",
  "creator",
  "genre",
  "project",
  "study",
  "social",
];

function playCafeChord(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [392.0, 493.88, 587.33].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.19);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.21);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 520);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function CafesEcosystemVisualBar({
  cafes,
  isEnglish,
  className,
}: CafesEcosystemVisualBarProps) {
  const [speaking, setSpeaking] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);
  const pick = (ko: string, en: string) => (isEnglish ? en : ko);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const summary = useMemo(() => {
    const counts: Record<CommunityCafeKind, number> = {
      work: 0,
      creator: 0,
      genre: 0,
      project: 0,
      study: 0,
      social: 0,
    };
    let totalMembers = 0;
    let totalPosts = 0;
    let publicCount = 0;
    for (const cafe of cafes) {
      if (cafe.kind in counts) counts[cafe.kind] += 1;
      totalMembers += Math.max(0, cafe.memberCount);
      totalPosts += Math.max(0, cafe.postCount);
      if (cafe.visibility === "public") publicCount += 1;
    }
    const total = Math.max(1, cafes.length);
    return { counts, total, totalMembers, totalPosts, publicCount, privateCount: cafes.length - publicCount };
  }, [cafes]);

  const handleVoiceSummary = () => {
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

    playCafeChord();
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEnglish
      ? `${cafes.length} member cafes active with ${summary.totalMembers} members and ${summary.totalPosts} posts.`
      : `활성 카페 ${cafes.length}개, 누적 멤버 ${summary.totalMembers}명, 게시글 ${summary.totalPosts}건입니다.`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = isEnglish ? "en-US" : "ko-KR";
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
      data-testid="cafes-ecosystem-visual-bar"
      aria-label={pick("카페 생태계 분포 시각화", "Cafe ecosystem distribution visual")}
      className={cn("mb-5 rounded-2xl border border-line bg-card/85 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs text-fg-2 tabular-nums">
          <span className="inline-flex items-center gap-1 font-semibold text-fg">
            <Users size={13} className="text-accent" aria-hidden="true" />
            {pick("멤버", "Members")} <strong>{summary.totalMembers.toLocaleString(isEnglish ? "en-US" : "ko-KR")}</strong>
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageSquareText size={13} className="text-fg-3" aria-hidden="true" />
            {pick("글", "Posts")} <strong className="text-fg">{summary.totalPosts.toLocaleString(isEnglish ? "en-US" : "ko-KR")}</strong>
          </span>
          <span className="inline-flex items-center gap-1">
            <Coffee size={13} className="text-good" aria-hidden="true" />
            {pick("공개", "Public")} <strong className="text-fg">{summary.publicCount}</strong>
          </span>
          {summary.privateCount > 0 ? (
            <span className="inline-flex items-center gap-1">
              <Lock size={12} className="text-fg-3" aria-hidden="true" />
              {pick("제한·비공개", "Restricted")} <strong className="text-fg">{summary.privateCount}</strong>
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={7}
            bpm={108}
          />
          <button
            type="button"
            data-testid="cafes-ecosystem-audio-btn"
            aria-pressed={speaking}
            onClick={handleVoiceSummary}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {speaking ? pick("안내 정지", "Stop brief") : pick("생태계 브리핑", "Audio pulse")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 14"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {KIND_ORDER.map((kindKey) => {
          const count = summary.counts[kindKey];
          if (count <= 0) return null;
          const width = (count / summary.total) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={kindKey}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={14}
              fill={KIND_PALETTE[kindKey].fill}
            />
          );
        })}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {KIND_ORDER.map((kindKey) => {
          const count = summary.counts[kindKey];
          if (count <= 0) return null;
          const meta = KIND_PALETTE[kindKey];
          return (
            <li key={kindKey} className="inline-flex items-center gap-1.5 tabular-nums">
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: meta.fill }}
              />
              <span>{isEnglish ? meta.en : meta.ko}</span>
              <strong className="text-fg">{count}</strong>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
