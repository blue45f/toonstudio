import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import type { ClassroomAssignment, ClassroomWeek } from "./learning-classroom";

export interface ClassroomProgressVisualHudProps {
  readonly weeks: readonly ClassroomWeek[];
  readonly assignments: readonly ClassroomAssignment[];
  readonly templateTitle: string;
}

const RING_R = 17;
const RING_CIRC = 2 * Math.PI * RING_R;

function playClassroomChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.065 + 0.02);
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
    // Web Audio 미지원 환경 무시
  }
}

export function ClassroomProgressVisualHud({
  weeks,
  assignments,
  templateTitle,
}: ClassroomProgressVisualHudProps) {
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

  const doneCount = assignments.filter((a) => a.completed).length;
  const totalAssignments = assignments.length;
  const completionRatio =
    totalAssignments > 0
      ? doneCount / totalAssignments
      : weeks.length > 0
        ? weeks.filter((w) => w.lessonIds.length + w.resourceIds.length > 0).length / weeks.length
        : 0;
  const pct = Math.round(completionRatio * 100);
  const ringOffset = RING_CIRC * (1 - completionRatio);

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

    playClassroomChime();
    setPulseKey((prev) => prev + 1);

    const script = `${templateTitle}, 총 ${weeks.length}주 커리큘럼, 실습 과제 ${totalAssignments}개 중 ${doneCount}개 완료, 진척률 ${pct}퍼센트.`;
    if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(script);
        utterance.lang = "ko-KR";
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

  const shownWeeks = weeks.slice(0, 12);
  const cellW = Math.floor(380 / Math.max(1, shownWeeks.length));

  return (
    <div
      data-testid="classroom-progress-visual-hud"
      className="my-4 rounded-2xl border border-line bg-card/85 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3">
          <div className="relative grid size-11 shrink-0 place-items-center">
            <svg viewBox="0 0 42 42" className="size-11 -rotate-90" aria-hidden="true">
              <circle cx="21" cy="21" r={RING_R} fill="none" stroke="var(--color-line)" strokeWidth="3.8" />
              <circle
                cx="21"
                cy="21"
                r={RING_R}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeDasharray={RING_CIRC}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="absolute font-mono text-[10px] font-bold tabular-nums text-fg">
              {`${pct}%`}
            </span>
          </div>
          <div>
            <p className="text-xs font-bold text-fg">
              주차별 커리큘럼 밀도 · 실습 과제 달성 맵
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-fg-2">
              {`${weeks.length}주 구성 · 과제 완료 ${doneCount}/${totalAssignments}`}
            </p>
          </div>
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
            data-testid="classroom-voice-brief-btn"
            aria-pressed={speaking}
            onClick={handleToggleBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-panel px-3.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {speaking ? "브리핑 정지" : "수업 진도 음성 브리핑"}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 410 42"
        aria-hidden="true"
        className="mt-2.5 h-auto w-full rounded-xl border border-line bg-panel/70 p-1.5"
      >
        {shownWeeks.map((item, idx) => {
          const itemCount = item.lessonIds.length + item.resourceIds.length;
          const x = 12 + idx * cellW;
          const boxW = Math.max(18, cellW - 6);
          return (
            <g key={item.week}>
              <rect
                x={x}
                y="6"
                width={boxW}
                height="20"
                rx="5"
                fill={itemCount > 0 ? "var(--color-accent)" : "var(--color-line-strong)"}
                fillOpacity={itemCount > 0 ? Math.min(0.9, 0.35 + itemCount * 0.18) : 0.3}
              />
              <text
                x={x + boxW / 2}
                y="36"
                textAnchor="middle"
                fill="var(--color-fg-2)"
                fontSize="8.5"
                fontWeight="700"
              >
                {`W${item.week}`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
