import { ShieldCheck, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export interface CafeModerationVisualHudProps {
  readonly staffCount: number;
  readonly regularMemberCount: number;
  readonly pendingRequestCount: number;
  readonly activeInviteCount: number;
  readonly banCount: number;
  readonly className?: string;
}

function playModerationPulse(hasPendingOrBans: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasPendingOrBans ? [440.0, 587.33, 659.25] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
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
    }, 460);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function CafeModerationVisualHud({
  staffCount,
  regularMemberCount,
  pendingRequestCount,
  activeInviteCount,
  banCount,
  className,
}: CafeModerationVisualHudProps) {
  const language = useI18n((state) => state.lang);
  const isEn = (normalizeLocaleCode(language) ?? "").startsWith("en");
  const pick = (ko: string, en: string) => (isEn ? en : ko);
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

  const segments = [
    { id: "staff", label: pick("운영진", "Staff"), count: staffCount, fill: "var(--color-accent)", dot: "bg-accent" },
    { id: "members", label: pick("일반 회원", "Members"), count: regularMemberCount, fill: "var(--color-good)", dot: "bg-good" },
    { id: "requests", label: pick("가입 대기", "Pending"), count: pendingRequestCount, fill: "var(--color-warn)", dot: "bg-warn" },
    { id: "invites", label: pick("활성 초대", "Invites"), count: activeInviteCount, fill: "var(--color-cool)", dot: "bg-cool" },
    { id: "bans", label: pick("차단", "Banned"), count: banCount, fill: "var(--color-bad)", dot: "bg-bad" },
  ] as const;

  const totalCount = segments.reduce((acc, seg) => acc + Math.max(0, seg.count), 0);
  const denom = Math.max(1, totalCount);

  const handleModerationAudio = () => {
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

    playModerationPulse(pendingRequestCount > 0 || banCount > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `Moderation snapshot: ${staffCount} staff, ${regularMemberCount} members, ${pendingRequestCount} pending requests, ${activeInviteCount} active invites, ${banCount} banned.`
      : `운영 현황: 운영진 ${staffCount}명, 일반 회원 ${regularMemberCount}명, 가입 대기 ${pendingRequestCount}건, 활성 초대 ${activeInviteCount}건, 차단 ${banCount}명입니다.`;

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
      data-testid="cafe-moderation-visual-hud"
      aria-label={pick("카페 운영 현황 분포 시각화", "Cafe moderation overview visual")}
      className={cn("mb-5 rounded-2xl border border-line bg-card/80 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <ShieldCheck size={14} className="text-accent" aria-hidden="true" />
          {pick(
            `회원 ${staffCount + regularMemberCount}명 · 대기 요청 ${pendingRequestCount}건`,
            `${staffCount + regularMemberCount} members · ${pendingRequestCount} pending`,
          )}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="sfx"
            size="compact"
            bars={6}
            bpm={115}
          />
          <button
            type="button"
            data-testid="cafe-moderation-audio-btn"
            aria-pressed={speaking}
            onClick={handleModerationAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? pick("브리핑 정지", "Stop brief") : pick("운영 요약 듣기", "Ops brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {totalCount === 0 ? (
          <rect x={0} y={0} width={360} height={12} fill="var(--color-line)" />
        ) : (
          segments.map((seg) => {
            if (seg.count <= 0) return null;
            const width = (seg.count / denom) * 360;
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
          })
        )}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <li key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
