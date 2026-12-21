import { CheckCircle2, Mail, UsersRound, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface VirtualSpaceTeamVisualBarProps {
  readonly workspaceName: string;
  readonly memberCount: number;
  readonly projectCount: number;
  readonly inviteCount: number;
  readonly attached: boolean;
  readonly className?: string;
}

function playLobbySyncChime(attached: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = attached ? [523.25, 659.25, 783.99] : [440.0, 554.37];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.075);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.075 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.075 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.2);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 500);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function VirtualSpaceTeamVisualBar({
  workspaceName,
  memberCount,
  projectCount,
  inviteCount,
  attached,
  className,
}: VirtualSpaceTeamVisualBarProps) {
  const bt = useBilingual("VirtualSpaceTeamVisualBar");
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

  const totalUnits = Math.max(1, memberCount + projectCount + inviteCount);
  const memberWidth = (memberCount / totalUnits) * 300;
  const projectWidth = (projectCount / totalUnits) * 300;
  const inviteWidth = (inviteCount / totalUnits) * 300;

  const handleAudioCheck = () => {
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

    playLobbySyncChime(attached);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${workspaceName}: ${memberCount} members, ${projectCount} linked projects, ${inviteCount} pending invites.`
      : `${workspaceName} 그룹에 팀원 ${memberCount}명, 연결 프로젝트 ${projectCount}개, 대기 초대 ${inviteCount}건이 있습니다.`;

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
      data-testid="virtual-space-team-visual-bar"
      aria-label={bt("제작 그룹 정원 및 연결 상태 시각화", "Production group roster and project link visual")}
      className={cn("my-2.5 rounded-xl border border-line bg-panel/80 p-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-fg tabular-nums">
            <UsersRound size={13} className="text-accent" aria-hidden="true" />
            {bt(`팀원 ${memberCount}`, `${memberCount} members`)}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
              attached ? "bg-good/15 text-good" : "bg-card text-fg-2",
            )}
          >
            <CheckCircle2 size={12} aria-hidden="true" />
            {attached
              ? bt("현재 작품 연결됨", "Work linked")
              : bt(`프로젝트 ${projectCount}`, `${projectCount} projects`)}
          </span>
          {inviteCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-2 py-0.5 text-xs font-medium text-warn tabular-nums">
              <Mail size={11} aria-hidden="true" />
              {bt(`초대 ${inviteCount}`, `${inviteCount} invites`)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={106}
          />
          <button
            type="button"
            data-testid="virtual-space-team-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioCheck}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("정지", "Stop") : bt("로비 브리핑", "Lobby brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 300 10"
        aria-hidden="true"
        className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-card"
      >
        {memberCount > 0 ? (
          <rect x={0} y={0} width={Math.max(4, memberWidth)} height={10} fill="var(--color-accent)" />
        ) : null}
        {projectCount > 0 ? (
          <rect
            x={memberWidth}
            y={0}
            width={Math.max(4, projectWidth)}
            height={10}
            fill="var(--color-good)"
          />
        ) : null}
        {inviteCount > 0 ? (
          <rect
            x={memberWidth + projectWidth}
            y={0}
            width={Math.max(4, inviteWidth)}
            height={10}
            fill="var(--color-warn)"
          />
        ) : null}
      </svg>
    </div>
  );
}
