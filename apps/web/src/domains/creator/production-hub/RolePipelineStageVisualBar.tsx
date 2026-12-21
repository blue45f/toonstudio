import { Lock, ShieldCheck, Unlock, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface RolePipelineStageVisualBarProps {
  readonly enabled: boolean;
  readonly activeStageIndex: number;
  readonly frozenCount: number;
  readonly bindingCount: number;
  readonly mappedGroupCount: number;
  readonly stageTaskCount: number;
  readonly approved: boolean;
  readonly className?: string;
}

function playRoleLockTone(enabled: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = enabled ? [523.25, 659.25, 783.99] : [392.0, 440.0];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.07 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 480);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function RolePipelineStageVisualBar({
  enabled,
  activeStageIndex,
  frozenCount,
  bindingCount,
  mappedGroupCount,
  stageTaskCount,
  approved,
  className,
}: RolePipelineStageVisualBarProps) {
  const bt = useBilingual("RolePipelineStageVisualBar");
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

  const handleLockBrief = () => {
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

    playRoleLockTone(enabled);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `Role protection ${enabled ? "enabled" : "disabled"}: ${bindingCount} role bindings, ${mappedGroupCount} layer groups, ${stageTaskCount} of 8 stage tasks linked.`
      : `직군 보호 ${enabled ? "활성" : "비활성"} 상태: 직군 연결 ${bindingCount}건, 레이어 그룹 ${mappedGroupCount}개, 8단계 공정 작업 ${stageTaskCount}개 설정됨.`;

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
      data-testid="role-pipeline-stage-visual-bar"
      aria-label={bt("8단계 직군 보호 공정 시각화", "8-stage role protection pipeline visual")}
      className={cn("rounded-xl border border-line bg-card/85 p-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold",
              approved
                ? "bg-good/15 text-good"
                : enabled
                  ? "bg-accent-soft text-accent"
                  : "bg-panel text-fg-2",
            )}
          >
            {enabled ? <Lock size={12} aria-hidden="true" /> : <Unlock size={12} aria-hidden="true" />}
            {approved
              ? bt("최종 승인 잠금", "Final lock")
              : enabled
                ? bt(`인계 잠금 ${frozenCount}/8`, `Locked ${frozenCount}/8`)
                : bt("보호 대기", "Standby")}
          </span>
          <span className="inline-flex items-center gap-1 text-fg-2 tabular-nums">
            <ShieldCheck size={13} className="text-accent" aria-hidden="true" />
            {bt(
              `직군 ${bindingCount} · 그룹 ${mappedGroupCount}/18 · 공정 ${stageTaskCount}/8`,
              `Roles ${bindingCount} · Groups ${mappedGroupCount}/18 · Stages ${stageTaskCount}/8`,
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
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
            data-testid="role-pipeline-audio-btn"
            aria-pressed={speaking}
            onClick={handleLockBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-2.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("정지", "Stop") : bt("보호 브리핑", "Lock brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 440 34"
        aria-hidden="true"
        className="mt-2 h-auto w-full"
      >
        <line
          x1="28"
          y1="17"
          x2="413"
          y2="17"
          stroke="var(--color-line)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {Array.from({ length: 8 }, (_, idx) => {
          const x = 28 + idx * 55;
          const isFrozen = idx < frozenCount || approved;
          const isActive = enabled && !approved && idx === activeStageIndex;
          const stroke = isFrozen
            ? "var(--color-good)"
            : isActive
              ? "var(--color-accent)"
              : "var(--color-fg-3)";
          return (
            <g key={idx} transform={`translate(${x}, 0)`}>
              <circle
                cx={0}
                cy={17}
                r={10}
                fill={isActive ? "var(--color-accent)" : "var(--color-panel)"}
                fillOpacity={isActive ? 0.18 : 1}
                stroke={stroke}
                strokeWidth="2"
              />
              <text
                x={0}
                y={20.5}
                textAnchor="middle"
                fill="var(--color-fg)"
                fontSize="9.5"
                fontWeight="700"
              >
                {idx + 1}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
