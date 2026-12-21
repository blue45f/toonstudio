import { CheckCircle2, UsersRound, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ApplicationStatus } from "@toonstudio/contracts/collaboration";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface RecruitingFunnelCardInput {
  readonly id: string;
  readonly status: ApplicationStatus;
}

export interface RecruitingFunnelVisualHudProps {
  readonly cards: readonly RecruitingFunnelCardInput[];
  readonly className?: string;
}

function playRecruitingFunnelChime(joinedCount: number): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = joinedCount > 0 ? [523.25, 659.25, 783.99] : [440.0, 523.25, 659.25];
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
    }, 520);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function RecruitingFunnelVisualHud({
  cards,
  className,
}: RecruitingFunnelVisualHudProps) {
  const bt = useBilingual("RecruitingFunnelVisualHud");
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

  const counts = useMemo(() => {
    const map: Record<ApplicationStatus, number> = {
      submitted: 0,
      shortlisted: 0,
      selected: 0,
      declined: 0,
      withdrawn: 0,
    };
    for (const card of cards) {
      if (card.status in map) map[card.status] += 1;
    }
    return map;
  }, [cards]);

  const stages = [
    { id: "submitted", x: 52, label: bt("지원", "Applied"), count: counts.submitted, stroke: "var(--color-accent)" },
    { id: "shortlisted", x: 172, label: bt("협의 중", "Talking"), count: counts.shortlisted, stroke: "var(--color-cool)" },
    { id: "selected", x: 292, label: bt("합류", "Joined"), count: counts.selected, stroke: "var(--color-good)" },
    {
      id: "closed",
      x: 412,
      label: bt("마감·철회", "Closed"),
      count: counts.declined + counts.withdrawn,
      stroke: "var(--color-fg-3)",
    },
  ] as const;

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

    playRecruitingFunnelChime(counts.selected);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${cards.length} total applications: ${counts.submitted} applied, ${counts.shortlisted} in talks, ${counts.selected} joined.`
      : `전체 지원 ${cards.length}건 중 신규 ${counts.submitted}건, 협의 중 ${counts.shortlisted}건, 합류 확정 ${counts.selected}건입니다.`;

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
      data-testid="recruiting-funnel-visual-hud"
      aria-label={bt("지원 진행 퍼널 시각화", "Application pipeline funnel visual")}
      className={cn("mb-4 rounded-2xl border border-line bg-card/85 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg tabular-nums">
            <UsersRound size={14} className="text-accent" aria-hidden="true" />
            {bt(`총 지원 ${cards.length}`, `${cards.length} applications`)}
          </span>
          {counts.selected > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-good/15 px-2.5 py-0.5 font-semibold text-good tabular-nums">
              <CheckCircle2 size={12} aria-hidden="true" />
              {bt(`합류 ${counts.selected}`, `${counts.selected} joined`)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="speech"
            size="compact"
            bars={7}
            bpm={112}
          />
          <button
            type="button"
            data-testid="recruiting-funnel-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {speaking ? bt("브리핑 정지", "Stop brief") : bt("채용 퍼널 듣기", "Pipeline brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 464 58"
        aria-hidden="true"
        className="mt-2 h-auto w-full"
      >
        <line
          x1="52"
          y1="22"
          x2="412"
          y2="22"
          stroke="var(--color-line)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {stages.map((stage) => (
          <g key={stage.id} transform={`translate(${stage.x}, 0)`}>
            <circle
              cx={0}
              cy={22}
              r={14}
              fill="var(--color-panel)"
              stroke={stage.stroke}
              strokeWidth="2.2"
            />
            <text
              x={0}
              y={26}
              textAnchor="middle"
              fill="var(--color-fg)"
              fontSize="11"
              fontWeight="700"
            >
              {stage.count}
            </text>
            <text
              x={0}
              y={51}
              textAnchor="middle"
              fill="var(--color-fg-2)"
              fontSize="10.5"
              fontWeight="600"
            >
              {stage.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
