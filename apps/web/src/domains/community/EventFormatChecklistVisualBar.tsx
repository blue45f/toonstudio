import { CalendarCheck2, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface EventFormatChecklistVisualBarProps {
  readonly formatId: "all" | "exhibition" | "meetup" | "online-ama";
  readonly formatLabel: string;
  readonly fieldCount: number;
  readonly className?: string;
}

function playEventStageChord(isOnline: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = isOnline ? [523.25, 659.25, 880.0] : [440.0, 554.37, 659.25];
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
    }, 460);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function EventFormatChecklistVisualBar({
  formatId,
  formatLabel,
  fieldCount,
  className,
}: EventFormatChecklistVisualBarProps) {
  const bt = useBilingual("EventFormatChecklistVisualBar");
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

  const checkpoints = [
    { id: "date", x: 52, label: bt("일시", "Date") },
    {
      id: "venue",
      x: 164,
      label: formatId === "online-ama" ? bt("방송 채널", "Channel") : bt("장소·부스", "Venue"),
    },
    { id: "deadline", x: 276, label: bt("신청 마감", "Deadline") },
    { id: "link", x: 388, label: bt("공식 URL", "Official URL") },
  ] as const;

  const handleEventAudio = () => {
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

    playEventStageChord(formatId === "online-ama");
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${formatLabel} template ready with ${fieldCount} required checkpoints: date, venue or channel, deadline, and official link.`
      : `${formatLabel} 필수 체크포인트 ${fieldCount}항목: 일시, 장소 또는 채널, 신청 마감일, 공식 안내 링크를 확인합니다.`;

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
      data-testid="event-format-checklist-visual-bar"
      aria-label={bt("행사 공지 필수 체크포인트 시각화", "Event post required checkpoints visual")}
      className={cn("mt-3 rounded-2xl border border-line bg-card/85 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
          <CalendarCheck2 size={14} className="text-accent" aria-hidden="true" />
          {bt(`${formatLabel} · 필수 항목 ${fieldCount}단계`, `${formatLabel} · ${fieldCount} required steps`)}
        </span>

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
            data-testid="event-format-audio-btn"
            aria-pressed={speaking}
            onClick={handleEventAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("안내 정지", "Stop guide") : bt("양식 안내 듣기", "Format guide")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 440 50"
        aria-hidden="true"
        className="mt-2 h-auto w-full"
      >
        <line
          x1="52"
          y1="18"
          x2="388"
          y2="18"
          stroke="var(--color-accent)"
          strokeOpacity="0.45"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {checkpoints.map((cp, idx) => (
          <g key={cp.id} transform={`translate(${cp.x}, 0)`}>
            <circle
              cx={0}
              cy={18}
              r={11}
              fill="var(--color-panel)"
              stroke="var(--color-accent)"
              strokeWidth="2"
            />
            <text
              x={0}
              y={22}
              textAnchor="middle"
              fill="var(--color-fg)"
              fontSize="9.5"
              fontWeight="700"
            >
              {idx + 1}
            </text>
            <text
              x={0}
              y={43}
              textAnchor="middle"
              fill="var(--color-fg-2)"
              fontSize="10"
              fontWeight="600"
            >
              {cp.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
